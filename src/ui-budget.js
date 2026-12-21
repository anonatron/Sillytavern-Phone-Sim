// Unified Cost Center, compact drawer strip, live prompt inspector, dry-run queue,
// per-tier model routing, and pre-flight token/cost estimate badges.
import { esc } from './engine.js';
import {
    AI_TIERS, TIER_META, MAX_RETRY_429, MAX_BACKOFF_MS, DEFAULT_BACKOFF_MS,
    defaultTierConfig, resolveAiRoute, resolveTierPricing, calcCost, calcUsageCost,
    hasAnyTierPricing, formatTokens, formatCost,
} from './budget.js';
import { DEFAULT_POV_HANDOFF, POV_HANDOFF_LIMITS, normalizePovHandoffSettings } from './narrative-handoff.js';
import { captureUiState, restoreUiState, getByPath, tip, advGroup } from './ui-helpers.js';
import { confirmDialog, redactForAuthor, hiddenMysteryIds, arcHiddenMysteryIds, parseJump, hostAliveGuard } from './ui-studio.js';
import { renderApiMixPanelHtml, bindApiMixPanel, makeAlive } from './ui-propose.js';

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const badNum = t => !!(t && t.validity && t.validity.badInput) || String(t.value ?? '').trim() === '' || !Number.isFinite(Number(t.value));
const isBlank = v => v === null || v === undefined || typeof v === 'boolean' || (typeof v === 'string' && v.trim() === '');
const USAGE_TIER_KEYS = [...AI_TIERS, 'override'];

const fmtT = n => formatTokens(n);
const fmtC = (c, isFree = false) => { const s = formatCost(c); if (s) return `≈${s}`; return isFree ? '≈$0' : ''; };
const every = p => Number(p) === 1 ? 'every msg' : `every ${Number(p) || 1} msgs`;
const tierIsFree = (b, s, tier) => {
    if (!tier || tier === 'vision' || tier === 'vision settings') return false;
    if (b && b.tierPricing && hasOwn(b.tierPricing, tier) && b.tierPricing[tier]) return !!b.tierPricing[tier].isFree;
    return s ? !!resolveTierPricing(s, tier).isFree : false;
};
const tierBucketIsFree = (s, tier) => {
    if (!s || !tier || tier === 'override' || tier === 'vision' || tier === 'vision settings') return false;
    return AI_TIERS.includes(tier) && !!resolveTierPricing(s, tier).isFree;
};
const kindStatIsFree = (kind, st, s) => {
    if (!st || typeof st !== 'object' || !s) return false;
    if (kind === 'vision' || kind === 'vision settings') return false;
    const totalCalls = Math.max(0, Number(st.calls) || 0);
    const totalIn = Math.max(0, Number(st.inTok) || 0);
    const totalOut = Math.max(0, Number(st.outTok) || 0);
    if (!totalCalls && !totalIn && !totalOut) return false;
    const bt = st.byTier && typeof st.byTier === 'object' ? st.byTier : null;
    if (!bt) return false;
    let seenCalls = 0, seenIn = 0, seenOut = 0;
    for (const t of USAGE_TIER_KEYS) {
        if (!hasOwn(bt, t) || !bt[t] || typeof bt[t] !== 'object') continue;
        const c = Math.max(0, Number(bt[t].calls) || 0);
        const bi = Math.max(0, Number(bt[t].inTok) || 0);
        const bo = Math.max(0, Number(bt[t].outTok) || 0);
        if (!c && !bi && !bo) continue;
        if (!tierBucketIsFree(s, t)) return false;
        seenCalls += c; seenIn += bi; seenOut += bo;
    }
    if (!seenCalls && !seenIn && !seenOut) return false;
    return seenCalls >= totalCalls && seenIn >= totalIn && seenOut >= totalOut;
};
const usageIsFree = (u, s) => {
    if (!u || !s || !(Number(u.calls) > 0) || !hasAnyTierPricing(s)) return false;
    if (Number(u.visionCalls) > 0 || Number(u.images) > 0) return false;
    const bk = u.byKind && typeof u.byKind === 'object' ? u.byKind : null;
    if (bk && hasOwn(bk, 'vision') && bk.vision && (Number(bk.vision.calls) > 0 || Number(bk.vision.inTok) > 0 || Number(bk.vision.outTok) > 0)) return false;
    return kindStatIsFree('total', u, s);
};
function aboutForAuto(m, kind, id, extraIds = []) {
    if (!m) return [];
    const ids = Array.isArray(extraIds) ? extraIds.slice() : [extraIds];
    const k = String(kind || '');
    const key = String(id || '');
    if (k === 'cadence' || k === 'newsletter') {
        const c = (m.appCadence || []).find(x => x && x.id === key);
        if (c) ids.push(c.target, c.owner, c.who, c.source && c.source.owner);
    } else if (k === 'event' || k === 'events') {
        const ev = (m.events || []).find(x => x && x.id === key);
        if (ev) ids.push(...(ev.targets || []), ev.source && ev.source.owner);
    } else if (k === 'rule' || k === 'rules') {
        const r = (m.rules || []).find(x => x && x.id === key);
        if (r) ids.push(r.scope && r.scope.kind === 'profile' ? r.scope.id : '', r.source && r.source.owner);
    } else if (k === 'outreach' || k === 'mystery') {
        ids.push(key);
    } else if (k === 'quest' || k === 'quests') {
        const q = (m.quests || []).find(x => x && x.id === key);
        if (q) ids.push(...arcHiddenMysteryIds(m, q));
    }
    return hiddenMysteryIds(m, ids);
}
function aboutForRowKey(m, rowKey) {
    if (!m || !rowKey) return [];
    const s = String(rowKey);
    const i = s.indexOf(':');
    return i < 0 ? [] : aboutForAuto(m, s.slice(0, i), s.slice(i + 1));
}
const ccFld = (id, caption, control, extras = '', cls = '') => {
    const ctrl = String(control).replace(/^(\s*<(?:input|select|textarea)\b)/i, `$1 id="${esc(id)}"`);
    return `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><label for="${esc(id)}">${caption}</label>${extras ? ' ' + extras : ''}</div>${ctrl}</div>`;
};
const profileOptionsHtml = (profiles, curId, emptyLabel = '(pick a profile)') => {
    const cur = String(curId || '');
    const hasSaved = !cur || profiles.some(p => p && p.id === cur);
    return [
        `<option value="">${esc(emptyLabel)}</option>`,
        ...(!hasSaved ? [`<option value="${esc(cur)}" selected>${esc(cur)}</option>`] : []),
        ...profiles.filter(p => p && p.id).map(p => `<option value="${esc(p.id)}" ${p.id === cur ? 'selected' : ''}>${esc(p.name || p.id)}</option>`),
    ].join('');
};
const routeSummary = (rt, profiles) => {
    if (!rt) return 'default';
    if (rt.source === 'profile') {
        const hit = profiles.find(p => p && p.id === rt.profileId);
        return rt.profileId ? `profile: ${hit ? (hit.name || hit.id) : rt.profileId}` : 'profile (unset)';
    }
    if (rt.source === 'custom') return rt.customModel ? `custom: ${rt.customModel}` : 'custom endpoint';
    return 'same as chat';
};
const codingInheritHtml = (rt, profiles) => rt.inheritedFrom === 'strong'
    ? `Inheriting from <b>strong</b> tier (${esc(routeSummary(rt, profiles))}).`
    : `Inheriting from <b>default Phone AI</b> (${esc(routeSummary(rt, profiles))}) because strong is also set to inherit.`;
const tierAdvChangedCount = cfg => {
    let n = 0;
    if (!isBlank(cfg.maxContextChars) && Number(cfg.maxContextChars) > 0) n++;
    if (!isBlank(cfg.maxPromptChars) && Number(cfg.maxPromptChars) > 0) n++;
    for (const k of ['inPrice', 'outPrice', 'cachedPrice']) {
        if (!isBlank(cfg[k]) && Number.isFinite(Number(cfg[k])) && Number(cfg[k]) >= 0) n++;
    }
    if ((Number(cfg.retry429) || 0) > 0) n++;
    if (!isBlank(cfg.backoffMs) && Number.isFinite(Number(cfg.backoffMs)) && Number(cfg.backoffMs) !== DEFAULT_BACKOFF_MS) n++;
    if (String(cfg.fallbackTier || '').trim()) n++;
    if (String(cfg.fallbackProfileId || '').trim()) n++;
    return n;
};
const fmtTime = at => {
    const d = new Date(Number(at) || 0);
    return Number.isFinite(d.getTime()) && at ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
};

const SUB_TABS = [
    ['overview', '📊 Overview & Budget'],
    ['caps', '🎚 Calls & Caps'],
    ['inject', '💉 Narrator Injections'],
    ['inspect', '🔍 Prompt Inspector'],
    ['queue', '⏳ Dry-Run & Queue'],
    ['routing', '🔀 Routing & Pricing'],
];

function srcBadge(src) {
    const s = String(src || 'est');
    if (s === 'actual') return '<span class="phx-badge phx-badge-act" title="Reported by the API">actual</span>';
    if (s === 'tokenizer') return '<span class="phx-badge phx-badge-act" title="Counted by SillyTavern tokenizer">tokenizer</span>';
    if (s === 'avg') return '<span class="phx-badge phx-badge-act" title="Average of API-reported calls in this chat">avg</span>';
    if (s === 'image') return '<span class="phx-badge phx-badge-est">image</span>';
    return '<span class="phx-badge phx-badge-est" title="Estimated (~chars / 4)">est</span>';
}

export function connectionProfiles() {
    try {
        const c = typeof SillyTavern !== 'undefined' && SillyTavern.getContext ? SillyTavern.getContext() : null;
        const list = c && c.extensionSettings && c.extensionSettings.connectionManager && c.extensionSettings.connectionManager.profiles;
        return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
}

/** Pre-flight tooltip text for an AI-triggering button. */
export function estTitle(api, kind, opts = {}) {
    if (!api || typeof api.estimateCall !== 'function') return '';
    try {
        const e = api.estimateCall(kind, opts);
        if (!e || !e.badge) return '';
        return [e.badge, `tier: ${e.tier}`, e.source === 'avg' ? 'prompt from chat avg' : 'estimated prompt', e.multiCallNote || ''].filter(Boolean).join(' · ');
    } catch (err) { return ''; }
}

/** Pre-flight estimate chip HTML (all values escaped). */
export function estBadge(api, kind, opts = {}) {
    if (!api || typeof api.estimateCall !== 'function') return '';
    try {
        const e = api.estimateCall(kind, opts);
        if (!e || !e.badge) return '';
        const tip = [e.label, `tier: ${e.tier}`, e.source === 'avg' ? 'prompt from chat avg' : 'estimated prompt', e.multiCallNote || ''].filter(Boolean).join(' · ');
        const extra = opts.showMulti && e.multiCallNote ? ` · ${e.multiCallNote}` : '';
        const dataAttr = opts.liveKey ? ` data-est="${esc(opts.liveKey)}"` : '';
        return `<span class="phx-est"${dataAttr} title="${esc(tip)}">${esc(e.badge + extra)}</span>`;
    } catch (err) { return ''; }
}

/** Compact live strip rendered inside the Extensions drawer. */
export function budgetStripHtml(api) {
    let b;
    try { b = api.budgetModel(); } catch (e) {
        return `<div class="phx-strip"><small>Open a chat to see the Cost Center. (${esc((e && e.message) || e)})</small></div>`;
    }
    const sp = b.spend || {};
    const u = b.usage || {};
    const L = b.limit || 0;
    const worstBg = (b.worstBg && b.worstBg.bgTotal != null) ? b.worstBg.bgTotal : ((b.worst && b.worst.bgTotal != null) ? b.worst.bgTotal : ((b.worst && b.worst.total) || 0));
    const over = !!(L && worstBg > L);
    const bgUsed = (Number(sp.bgTokens) || 0) + (Number(sp.bgReserved) || 0);
    const userUsed = Number(sp.userTokens) || 0;
    const s = typeof api.S === 'function' ? api.S() : null;
    const uCostVal = u.cost != null ? u.cost : (s ? calcUsageCost(u, s) : 0);
    const uCost = fmtC(uCostVal, uCostVal === 0 && usageIsFree(u, s));
    const uTotal = (Number(u.inTok) || 0) + (Number(u.outTok) || 0);
    const ceilBits = [L ? `${fmtT(L)} tok` : 'no tok cap', b.maxCallsPerTurn ? `${b.maxCallsPerTurn} bg calls` : ''].filter(Boolean).join(' · ');
    return `<div class="phx-strip${b.paused ? ' is-paused' : ''}${over ? ' is-over' : ''}">
      <label class="checkbox_label" title="Pauses background automations, watcher, feeds, memories, outreach, and off-screen AI calls. Automatic &lt;phone&gt; tag expansion stays controlled by its own toggle under Phone AI, and manual clicks still run.">
        <input type="checkbox" data-budpause="1" ${b.paused ? 'checked' : ''}>
        <span>Pause all background AI</span>
      </label>
      <small class="phx-dim">&lt;phone&gt; tag expansion stays controlled by <i>Run it automatically on new &lt;phone&gt; tags</i>.</small>
      <div class="phx-strip-stats">
        <span title="Background spend this turn (plus in-flight reservations)">bg <b>${esc(fmtT(bgUsed))}</b> (${esc(sp.bgCalls || 0)})</span>
        <span title="Your manual/on-request spend this turn (never blocks background ceiling)">user <b>${esc(fmtT(userUsed))}</b> (${esc(sp.userCalls || 0)})</span>
        <span title="Per-message background ceiling">cap <b>${esc(ceilBits)}</b></span>
        <span title="Narrator prompt tokens injected each turn">narrator <b>~${esc(fmtT(b.injected))}</b></span>
        ${b.deferredCount ? `<button class="phx-badge phx-badge-warn" type="button" data-bud="open" data-sub="queue" title="Open deferred queue">${esc(b.deferredCount)} deferred</button>` : ''}
        ${over ? `<span class="phx-badge phx-badge-warn" title="Busiest projected background message exceeds your ceiling">worst bg ~${esc(fmtT(worstBg))}</span>` : ''}
      </div>
      <div class="phx-strip-stats">
        <small>Chat total: <b>${esc(u.calls || 0)}</b> calls · ${u.calls && u.actualCalls === u.calls ? '' : '~'}${esc(fmtT(uTotal))} tok${u.images ? ` · ${esc(u.images)} img` : ''}${uCost ? ` · <b>${esc(uCost)}</b>` : ''}</small>
      </div>
      <div class="phx-row">
        <button class="menu_button" type="button" data-bud="open" data-sub="overview">💰 Open Cost Center</button>
        <button class="menu_button phx-mini" type="button" data-bud="refresh" title="Refresh">↻</button>
      </div>
    </div>`;
}

export function mountBudgetStrip(host, api, { onOpen } = {}) {
    if (!host) return null;
    const draw = () => { host.innerHTML = budgetStripHtml(api); };
    host.onclick = e => {
        const btn = e.target.closest('[data-bud]'); if (!btn) return;
        e.preventDefault();
        const act = btn.dataset.bud;
        if (act === 'open') {
            const sub = btn.dataset.sub || 'overview';
            if (typeof onOpen === 'function') onOpen(sub);
            else if (api && typeof api.openManager === 'function') api.openManager(null, { tab: 'costs', costSub: sub });
            return;
        }
        if (act === 'refresh') draw();
    };
    host.onchange = e => {
        const t = e.target;
        if (!t || !t.dataset.budpause) return;
        e.stopPropagation();
        if (typeof api.setDashboard === 'function') {
            api.setDashboard('ai.pauseBackground', !!t.checked);
        } else {
            api.S().ai.pauseBackground = !!t.checked;
            api.saveSettings();
        }
        draw();
    };
    draw();
    return draw;
}
export const mountBudget = mountBudgetStrip;

function renderAppAutomations(api, b, { showEmpty = false } = {}) {
    const list = Array.isArray(b && b.appAutomations) ? b.appAutomations : [];
    if (!list.length && !showEmpty) return '';
    const s = api.S();
    const m = api && api.state && api.state.memory ? api.state.memory.mem : null;
    const kindLabels = Object.assign(Object.create(null), { newsletter: '📬 newsletter', cadence: '🔁 cadence', event: '📣 event', rule: '⚡ rule' });
    const rows = list.map(a => {
        const isSub = a.kind === 'newsletter';
        const autoKind = (isSub || a.kind === 'cadence') ? 'cadence' : (a.kind === 'rule' ? 'rule' : 'event');
        const raw = !m ? null
            : autoKind === 'cadence' ? (m.appCadence || []).find(x => x && x.id === a.id)
            : autoKind === 'rule' ? (m.rules || []).find(x => x && x.id === a.id)
            : (m.events || []).find(x => x && x.id === a.id);
        const about = m && raw
            ? hiddenMysteryIds(m, autoKind === 'cadence' ? [raw.target, raw.owner, raw.who, raw.source && raw.source.owner]
                : autoKind === 'event' ? [...(raw.targets || []), raw.source && raw.source.owner]
                : [raw.scope && raw.scope.kind === 'profile' ? raw.scope.id : '', raw.source && raw.source.owner])
            : [];
        const safeLabel = m ? redactForAuthor(m, a.label || a.id, { aboutId: about, includeSecretNames: true }) : String(a.label || a.id || '');
        const safeAppId = m ? redactForAuthor(m, a.appId || '', { aboutId: about, includeSecretNames: true }) : String(a.appId || '');
        const isItemPaused = a.itemPaused !== undefined ? !!a.itemPaused : !!(raw && raw.paused);
        const isBgPaused = a.bgPaused !== undefined ? !!a.bgPaused : !!(b.paused || (a.paused && !isItemPaused));
        const itemOn = raw
            ? (autoKind === 'cadence' ? (!!raw.enabled && !isItemPaused) : autoKind === 'rule' ? (raw.enabled !== false && !isItemPaused) : (!!raw.enabled && !isItemPaused))
            : (!!a.enabled && !isItemPaused);
        const statusBadge = !itemOn
            ? '<span class="phx-badge phx-badge-warn">paused</span>'
            : (b.paused || isBgPaused)
                ? '<span class="phx-badge phx-badge-warn" title="Held while Pause all background AI is on">bg paused</span>'
                : !a.enabled
                    ? '<span class="phx-badge phx-badge-est" title="Master switch for this kind is off or suggest-only">inactive</span>'
                    : '<span class="phx-badge phx-badge-act">active</span>';
        const isDay = !!(raw && (raw.unit === 'days' || raw.unit === 'day' || raw.unit === 'storyDays'));
        const periodTxt = autoKind === 'cadence'
            ? (isDay ? `every ${Number(raw.every) || 1} day${Number(raw.every) === 1 ? '' : 's'}` : (a.period > 0 ? every(a.period) : '—'))
            : 'on trigger';
        const capTxt = a.maxTokens > 0
            ? `≤${fmtT(a.maxTokens)}${a.outCap && a.outCap !== a.maxTokens ? ` (eff ${fmtT(a.outCap)})` : ''}`
            : (a.outCap ? fmtT(a.outCap) : '—');
        const costTxt = fmtC(a.cost, tierIsFree(b, s, a.tier)) || '—';
        const evJump = autoKind === 'event' ? a.id : autoKind === 'rule' ? 'rule:' + a.id : '__cadence';
        return `<tr class="${itemOn ? '' : 'is-off'}" data-cc-aa-row="${esc(autoKind + '|' + a.id)}">
          <td><b>${esc(safeLabel)}</b> <span class="phx-badge phx-badge-app">${esc(hasOwn(kindLabels, a.kind) ? kindLabels[a.kind] : a.kind)}</span><br><small class="phx-dim">source: <code>${esc(safeAppId)}</code> · ${esc(periodTxt)}</small></td>
          <td>${statusBadge}</td>
          <td><small>${esc(a.tier || '')}</small></td>
          <td><small title="Hard token cap">${esc(capTxt)}</small></td>
          <td>${esc(costTxt)}</td>
          <td><div class="phx-row" style="gap:4px">
            <button class="menu_button phx-mini" type="button" data-cc-aa-toggle="${esc(autoKind + '|' + a.id)}" data-cc-aa-sub="${isSub ? '1' : '0'}" data-cc-aa-on="${itemOn ? '0' : '1'}">${itemOn ? '⏸ Pause' : '▶ Resume'}</button>
            ${isSub ? `<button class="menu_button phx-mini phx-red" type="button" data-cc-aa-unsub="${esc(a.id)}">Unsubscribe</button>` : ''}
            ${a.appId && safeAppId === String(a.appId) ? `<button class="menu_button phx-mini" type="button" data-jump="apps:apps:${esc(a.appId)}" title="Open owning app">📲 App</button>` : ''}
            <button class="menu_button phx-mini" type="button" data-jump="plot:events:${esc(evJump)}" title="Open in Automations">⚡ Edit</button>
          </div></td>
        </tr>`;
    }).join('');
    return `<div data-cc-appautos>
      <h4>📲 App-created automations &amp; newsletters (${esc(list.length)})</h4>
      <small class="phx-dim">Recurring newsletters, cadences, events, and AI rules created by custom apps carry a hard token cap and count toward projections above.</small>
      <div class="phx-table-wrap"><table class="phx-dash">
        <tr><th>Item / App</th><th>Status</th><th>Tier</th><th>Max tok</th><th>≈$ / run</th><th>Actions</th></tr>
        ${rows || '<tr><td colspan="6"><small>No custom-app automations or newsletters in this chat.</small></td></tr>'}
      </table></div>
    </div>`;
}

function renderByTierUsage(u, s) {
    const bt = u && u.byTier && typeof u.byTier === 'object' ? u.byTier : null;
    if (!bt) return '';
    const bits = [];
    for (const t of USAGE_TIER_KEYS) {
        if (!hasOwn(bt, t) || !bt[t]) continue;
        const st = bt[t];
        const calls = Number(st.calls) || 0;
        const inTok = Number(st.inTok) || 0;
        const outTok = Number(st.outTok) || 0;
        const cachedTok = Number(st.cachedTok) || 0;
        if (!calls && !inTok && !outTok) continue;
        const isOv = t === 'override';
        const pr = isOv ? resolveTierPricing(s, 'standard', { useGlobalPricing: true }) : resolveTierPricing(s, t);
        const c = calcCost({ inTok, outTok, cachedTok }, pr);
        const cs = fmtC(c, !isOv && pr.isFree && c === 0);
        const title = isOv ? ' title="One-off connection profile override (priced at global rates)"' : '';
        bits.push(`<span class="phx-badge phx-badge-est"${title}><b>${esc(t)}</b>: ${esc(calls)} · ${esc(fmtT(inTok + outTok))} tok${cs ? ` (${esc(cs)})` : ''}</span>`);
    }
    return bits.length ? `<div class="phx-row" style="margin-top:6px;gap:6px" data-cc-bytier><small class="phx-dim">By tier:</small>${bits.join('')}</div>` : '';
}

function renderOverview(api, b, view) {
    const s = api.S();
    const bCfg = s.budget || {};
    const ai = s.ai || {};
    const auto = s.automations || {};
    const L = b.limit || 0;
    const max = Math.max(L || 0, ...(b.perTurn || []).map(t => t.total), 1);
    const worstBg = b.worstBg || b.worst || { t: 0, bgTotal: 0, total: 0 };
    const worstBgTok = worstBg.bgTotal != null ? worstBg.bgTotal : (worstBg.total || 0);
    const after1BgTok = b.after1Bg != null ? b.after1Bg : (b.after1 || 0);
    const over = !!(L && worstBgTok > L);
    const nextOver = !!(L && after1BgTok > L);
    const bars = (b.perTurn || []).map(t => {
        const tc = fmtC(t.cost);
        const bgT = t.bgTotal != null ? t.bgTotal : t.total;
        const tip = `Message +${t.t}: ~${t.total} tok (${bgT !== t.total ? `bg ~${bgT}, ` : ''}${t.inT} in + ≤${t.outT} out, ${t.calls} call${t.calls === 1 ? '' : 's'}${t.combined ? `, combined saved ~${t.combinedSaved}` : ''}${tc ? `, ${tc}` : ''})`;
        return `<div class="phx-bud-bar${L && bgT > L ? ' is-over' : ''}" title="${esc(tip)}" style="height:${Math.max(3, Math.round((t.total / max) * 60))}px"></div>`;
    }).join('');
    const sp = b.spend || {};
    const u = b.usage || {};
    const m = api && api.state && api.state.memory ? api.state.memory.mem : null;
    const redLbl = (txt, rowKey = '') => (m ? redactForAuthor(m, txt || '', { aboutId: aboutForRowKey(m, rowKey), includeSecretNames: true }) : String(txt || ''));
    const plan = view.plan || null;
    const planHtml = plan ? `<div class="phx-note phx-adj-preview">
      <div class="phx-row">
        <b>Adjust preview:</b>
        <span class="phx-badge ${plan.fits ? 'phx-badge-act' : 'phx-badge-warn'}">${plan.fits ? '✓ Fits ceiling' : plan.ok ? '⚠ Partial fit' : '✕ Cannot fit'}</span>
        <span>~${esc(fmtT(plan.beforeWorst))} → <b>~${esc(fmtT(plan.afterWorst))}</b> tok (worst msg)</span>
      </div>
      <small>${esc(plan.reason || '')}</small>
      ${(plan.spacingChanges || []).length ? `<table class="phx-dash"><tr><th>Cadence</th><th>From</th><th>To</th></tr>${plan.spacingChanges.map(sc => `<tr><td>${esc(redLbl(sc.label, sc.key || sc.path))}</td><td>every ${esc(sc.from)} turn${sc.from === 1 ? '' : 's'}</td><td>every <b>${esc(sc.to)}</b> turn${sc.to === 1 ? '' : 's'}${sc.scale > 1 ? ` <small>(${esc(sc.toValue)} chat msgs)</small>` : ''}</td></tr>`).join('')}</table>` : ''}
      ${(plan.changes || []).length ? `<table class="phx-dash"><tr><th>Call cap</th><th>From</th><th>To</th></tr>${plan.changes.map(ch => `<tr><td>${esc(redLbl(ch.label, ch.key))}</td><td>${esc(ch.from)}</td><td><b>${esc(ch.to)}</b></td></tr>`).join('')}</table>` : ''}
      <div class="phx-row">
        <button class="menu_button" type="button" data-cc="apply-adj" ${plan.ok && ((plan.changes || []).length || (plan.spacingChanges || []).length) ? '' : 'disabled'}>✓ Apply changes</button>
        <button class="menu_button phx-mini" type="button" data-cc="clear-adj">Dismiss</button>
      </div>
    </div>` : '';
    const logRows = (b.log || []).map(l => {
        const flags = [
            l.waited ? `<span class="phx-badge phx-badge-warn">waited${l.reason ? ': ' + esc(l.reason) : ''}</span>` : '',
            l.failed ? `<span class="phx-badge phx-badge-warn" title="${esc(l.error || '')}">failed</span>` : '',
            l.retry ? '<span class="phx-badge phx-badge-warn">retry</span>' : '',
            l.oversize ? '<span class="phx-badge phx-badge-warn">oversize</span>' : '',
            l.image ? '<span class="phx-badge phx-badge-est">image</span>' : '',
            l.manual ? '<span class="phx-badge phx-badge-est">manual</span>' : '',
        ].filter(Boolean).join(' ');
        const extraTok = [
            l.cached ? `${fmtT(l.cached)} cached` : '',
            l.reasoning ? `${fmtT(l.reasoning)} reasoning` : '',
        ].filter(Boolean).join(' · ');
        const pre = l.src === 'actual' || l.src === 'tokenizer' ? '' : '~';
        const promptCell = l.waited ? '<i>waited</i>' : l.image && !l.in ? '—' : `${pre}${esc(fmtT(l.in))}`;
        const replyCell = l.waited ? `~${esc(fmtT(l.est))} est.` : l.image && !l.out ? `${esc(l.images || 1)} img` : `${pre}${esc(fmtT(l.out))}${l.cap ? ` / ${esc(fmtT(l.cap))}` : ''}`;
        return `<tr>
          <td><small>msg ${esc(l.turn)} · ${esc(fmtTime(l.at))}</small></td>
          <td><b>${esc(l.kind)}</b>${l.label ? ` <small>${esc(String(l.label).slice(0, 48))}</small>` : ''}${l.tier ? ` <small class="phx-dim">[${esc(l.tier)}]</small>` : ''}${flags ? ` ${flags}` : ''}${l.error ? `<br><small class="phx-warn">${esc(String(l.error).slice(0, 120))}</small>` : ''}</td>
          <td>${promptCell}</td>
          <td>${replyCell}</td>
          <td>${l.waited ? '—' : srcBadge(l.image && !l.src ? 'image' : l.src)}${extraTok ? `<br><small class="phx-dim">${esc(extraTok)}</small>` : ''}</td>
        </tr>`;
    }).join('');
    return `
      ${b.paused ? `<div class="phx-note">⏸ <b>Background AI is paused</b> (${esc(b.pausedCount)} scheduled background row${b.pausedCount === 1 ? '' : 's'} held). No-AI rules and manual clicks still run; &lt;phone&gt; tag expansion follows its own toggle.</div>` : ''}
      <div class="phx-bud-sum${over ? ' is-over' : ''}">
        <div class="${nextOver ? 'is-over' : ''}"><b>~${esc(fmtT(b.after1))}</b><small>Next message${fmtC(b.after1Cost) ? ' · ' + esc(fmtC(b.after1Cost)) : ''}</small></div>
        <div class="${over ? 'is-over' : ''}"><b>~${esc(fmtT(b.worst.total))}</b><small>Busiest (worst${b.worst.t ? ' #' + esc(b.worst.t) : ''})${fmtC(b.worstCost) ? ' · ' + esc(fmtC(b.worstCost)) : ''}</small></div>
        <div><b>~${esc(fmtT(b.total))}</b><small>Over ${esc(b.horizon)} msgs (avg ${esc(fmtT(b.avg))})${fmtC(b.totalCost) ? ' · ' + esc(fmtC(b.totalCost)) : ''}</small></div>
        <div><b>${L ? esc(fmtT(L)) : 'none'}</b><small>Ceiling${b.maxCallsPerTurn ? ` · max ${esc(b.maxCallsPerTurn)} bg calls` : ' · no call cap'}</small></div>
      </div>
      <div class="phx-bud-chart" title="Projected worst-case phone AI tokens for each upcoming message (phase-aware)."><div class="phx-bud-track">${bars}${L ? `<div class="phx-bud-line" style="bottom:${Math.round((L / max) * 60)}px" title="ceiling: ${esc(L)} tok"></div>` : ''}</div></div>
      <small>${over ? `⚠ Busiest background message (#${esc(worstBg.t)}) could use ~${esc(worstBgTok)} bg tokens, above your ${esc(L)}-token background ceiling.` : L ? '✓ Every projected message fits your background ceiling at worst case (on-request &lt;phone&gt; tag expansion is not gated by it).' : 'No token ceiling set: every due background call runs.'}
        Narrator prompt carries ~${esc(fmtT(b.injected))} tok/turn${fmtC(b.injectedCost) ? ` (${esc(fmtC(b.injectedCost))})` : ''} (billed to your main model).
        This turn: bg <b>${esc(fmtT(sp.bgTokens || 0))}</b> tok (${esc(sp.bgCalls || 0)} call${sp.bgCalls === 1 ? '' : 's'}${sp.bgReserved ? `, +${esc(fmtT(sp.bgReserved))} reserved` : ''}) · user <b>${esc(fmtT(sp.userTokens || 0))}</b> tok (${esc(sp.userCalls || 0)} call${sp.userCalls === 1 ? '' : 's'})${b.deferredCount ? ` · <b>${esc(b.deferredCount)}</b> deferred` : ''}.</small>
      ${b.combine ? `<small class="phx-dim" style="display:block">Batching on: compatible automations due together share one combined call (cap ${b.combinedMax ? esc(fmtT(b.combinedMax)) : 'sum of parts'}).</small>` : ''}
      ${(b.beyondHorizon || []).length ? `<small class="phx-dim" style="display:block">Beyond the ${esc(b.horizon)}-message window: ${b.beyondHorizon.map(r => `${esc(redLbl(r.label, r.key))} (every ${esc(r.period)}, next in ${esc(r.nextDueIn)})`).join(' · ')}.</small>` : ''}
      <h4>Budget &amp; scheduler levers</h4>
      <div class="phx-grid2">
        <label>Ceiling per message <small>(tokens; 0 = none)</small><input class="text_pole" type="number" min="0" max="2000000" step="500" data-cc-set="budget.perMessage" value="${esc(bCfg.perMessage ?? 0)}"></label>
        <label>Max background calls per turn <small>(0 = none)</small><input class="text_pole" type="number" min="0" max="50" step="1" data-cc-set="budget.maxCallsPerTurn" value="${esc(bCfg.maxCallsPerTurn ?? 0)}"></label>
        <label>When a message would go over <select class="text_pole" data-cc-set="budget.overflow">
          <option value="defer" ${(bCfg.overflow || 'defer') === 'defer' ? 'selected' : ''}>Extra calls wait for the next message</option>
          <option value="allow" ${bCfg.overflow === 'allow' ? 'selected' : ''}>Run anyway, just warn me</option>
        </select></label>
        <label>Project over (messages, 1–60) <input class="text_pole" type="number" min="1" max="60" step="1" data-cc-set="budget.horizon" value="${esc(bCfg.horizon ?? 12)}"></label>
        <label>A story day is about (messages) <input class="text_pole" type="number" min="1" max="100" step="1" data-cc-set="budget.dayTurns" value="${esc(bCfg.dayTurns ?? 10)}"></label>
        <label>Max story context chars <small>(0 = unlimited)</small><input class="text_pole" type="number" min="0" max="500000" step="1000" data-cc-set="ai.maxContextChars" value="${esc(ai.maxContextChars ?? 24000)}"></label>
        <label>Max total prompt chars <small>(0 = unlimited)</small><input class="text_pole" type="number" min="0" max="500000" step="1000" data-cc-set="ai.maxPromptChars" value="${esc(ai.maxPromptChars ?? 0)}"></label>
      </div>
      <div class="phx-grid2">
        <label class="checkbox_label"><input type="checkbox" data-cc-set="ai.pauseBackground" ${ai.pauseBackground ? 'checked' : ''}> Pause all background AI</label>
        <label class="checkbox_label" title="Moves off-screen life, character memories, and shared feeds until after the narrator reply arrives, cutting send-time wait."><input type="checkbox" data-cc-set="automations.afterReply" ${auto.afterReply ? 'checked' : ''}> Run heavy background jobs after the reply</label>
        <label class="checkbox_label"><input type="checkbox" data-cc-set="budget.retryInBudget" ${bCfg.retryInBudget !== false ? 'checked' : ''}> Count JSON retries against the turn ceiling</label>
      </div>
      <div class="phx-row">
        <button class="menu_button" type="button" data-cc="preview-adj" ${L ? '' : 'disabled title="Set a ceiling per message first"'}>⚖ Preview proportional adjust</button>
        <label class="checkbox_label"><input type="checkbox" data-cc-space="1" ${view.allowSpacing ? 'checked' : ''}> Also space out cadences</label>
        <button class="menu_button phx-mini" type="button" data-cc="refresh">↻ Refresh</button>
      </div>
      ${planHtml}
      <h4>Chat usage meter</h4>
      <div class="phx-note">
        <div class="phx-row" style="flex-wrap:wrap;gap:10px">
          <span><b>${esc(u.calls || 0)}</b> calls (${esc(u.actualCalls || 0)} actual / ${esc(Math.max(0, (Number(u.calls) || 0) - (Number(u.actualCalls) || 0)))} est)</span>
          <span>In: <b>${esc(fmtT(u.inTok || 0))}</b> · Out: <b>${esc(fmtT(u.outTok || 0))}</b></span>
          <span>Cached: <b>${esc(fmtT(u.cachedTok || 0))}</b> · Reasoning: <b>${esc(fmtT(u.reasoningTok || 0))}</b></span>
          <span>Retries: <b>${esc(u.retries || 0)}</b> · Failed: <b>${esc(u.failedCalls || 0)}</b></span>
          <span>Bg: <b>${esc(u.bgCalls || 0)}</b> (${esc(fmtT((u.bgInTok || 0) + (u.bgOutTok || 0)))}) · User: <b>${esc(u.userCalls || 0)}</b> (${esc(fmtT((u.userInTok || 0) + (u.userOutTok || 0)))})</span>
          <span>Vision: <b>${esc(u.visionCalls || 0)}</b> · Images: <b>${esc(u.images || 0)}</b></span>
          ${(() => {
              const uCostVal = u.cost != null ? u.cost : calcUsageCost(u, s);
              const uCostStr = fmtC(uCostVal, uCostVal === 0 && usageIsFree(u, s));
              return uCostStr ? `<span>Total: <b>${esc(uCostStr)}</b></span>` : '<small class="phx-dim">Set prices in Routing &amp; Pricing to see $.</small>';
          })()}
          <button class="menu_button phx-mini" type="button" data-cc="reset-usage">Reset meter</button>
        </div>
        ${renderByTierUsage(u, s)}
      </div>
      ${renderAppAutomations(api, b, { showEmpty: false })}
      <h4 data-cc-log>Recent calls (${esc((b.log || []).length)})</h4>
      <div class="phx-table-wrap"><table class="phx-dash">
        <tr><th>When</th><th>Call</th><th>Prompt</th><th>Reply</th><th>Source</th></tr>
        ${logRows || '<tr><td colspan="5"><small>No calls logged in this chat yet.</small></td></tr>'}
      </table></div>`;
}

function renderCaps(api, b) {
    const s = api.S();
    const m = api && api.state && api.state.memory ? api.state.memory.mem : null;
    const byKind = (b.usage && b.usage.byKind && typeof b.usage.byKind === 'object') ? b.usage.byKind : {};
    const tierSel = (key, cur) => key === 'vision'
        ? '<small class="phx-dim" title="Configured under Picture reading (vision) settings">vision settings</small>'
        : `<select class="text_pole" data-cc-tier="${esc(key)}" style="width:auto">${AI_TIERS.map(t => `<option value="${esc(t)}" ${cur === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    const schedRows = (b.rows || []).map(r => {
        const cad = m && String(r.key || '').startsWith('cadence:')
            ? (m.appCadence || []).find(x => x && x.id === String(r.key).slice(8))
            : null;
        const about = m && cad ? hiddenMysteryIds(m, [cad.target, cad.owner, cad.who, cad.source && cad.source.owner]) : [];
        const safeLabel = m ? redactForAuthor(m, r.label || '', { aboutId: about, includeSecretNames: true }) : r.label;
        const safeNote = r.note ? (m ? redactForAuthor(m, r.note, { aboutId: about, includeSecretNames: true }) : r.note) : '';
        const hardMax = Number(r.maxTokens) > 0 ? Math.min(200000, Math.round(Number(r.maxTokens))) : 0;
        const capMax = hardMax > 0 ? hardMax : 200000;
        const capMin = hardMax > 0 ? Math.min(50, hardMax) : 50;
        const capTitle = r.key === 'copilot:auto'
            ? 'Shares the actions reply cap'
            : (hardMax > 0 ? `Hard cap ≤${hardMax} tok (set by owning app / automation)` : '');
        return `<tr class="${r.paused ? 'is-off' : ''}">
      <td><b>${esc(safeLabel)}</b>${r.count > 1 ? ` <small>×${esc(r.count)}</small>` : ''}${r.paused ? ' <span class="phx-badge phx-badge-warn">paused</span>' : ''}${safeNote ? `<br><small class="phx-dim">${esc(safeNote)}</small>` : ''}</td>
      <td>in ${esc(r.nextDueIn)}<br><small class="phx-dim">${esc(every(r.period))}</small></td>
      <td><small>${esc(r.tier)}</small></td>
      <td>~${esc(fmtT(r.inTok))} ${srcBadge(r.inSource)}</td>
      <td><input class="text_pole" type="number" min="${capMin}" max="${capMax}" step="50" data-cc-cap="${esc(r.key)}" value="${esc(r.outCap)}" style="width:84px"${capTitle ? ` title="${esc(capTitle)}"` : ''}></td>
      <td>~${esc(fmtT(r.worst))}</td>
      <td>${esc(fmtC(r.cost, !!(r.isFree || tierIsFree(b, s, r.tier))) || '—')}</td>
    </tr>`;
    }).join('');
    const allRows = (b.allKindRows || []).map(r => {
        const kStat = hasOwn(byKind, r.key) ? byKind[r.key] : null;
        const kBt = kStat && kStat.byTier && typeof kStat.byTier === 'object'
            ? USAGE_TIER_KEYS.filter(t => hasOwn(kStat.byTier, t) && kStat.byTier[t] && Number(kStat.byTier[t].calls) > 0)
            : [];
        const btNote = (kBt.length > 1 || (kBt.length === 1 && kBt[0] !== r.tier))
            ? `<br><small class="phx-dim">${kBt.map(t => `${esc(t)}:${esc(kStat.byTier[t].calls)}`).join(' · ')}</small>`
            : '';
        const isFree = r.key !== 'vision' && !!(r.isFree || tierIsFree(b, s, r.tier));
        const rowCostFree = Number(r.runs) > 0 && kindStatIsFree(r.key, kStat, s);
        return `<tr data-cc-kind-row="${esc(r.key)}">
      <td><b>${esc(r.label)}</b> <small class="phx-dim">(${esc(r.key)})</small> <span class="phx-badge phx-badge-est">${r.isBackground ? 'bg' : 'user'}</span>${isFree ? ' <span class="phx-badge phx-badge-act" title="Effective tier price is $0">free</span>' : ''}
        ${r.desc ? `<br><small class="phx-dim">${esc(r.desc)}</small>` : ''}
        ${r.multiCallNote ? `<br><small class="phx-warn">⚠ ${esc(r.multiCallNote)}</small>` : ''}</td>
      <td>${tierSel(r.key, r.tier)}</td>
      <td><span class="phx-row" style="gap:4px;flex-wrap:nowrap"><input class="text_pole" type="number" min="${r.key === 'combined' ? 0 : 50}" max="200000" step="50" data-cc-cap="${esc(r.key)}" value="${esc(r.cap)}" placeholder="${esc(r.defaultCap)}" ${r.key === 'combined' ? 'title="0 = sum of parts (no cap); blank resets to default"' : ''} style="width:84px">${r.hasOverride ? `<button class="menu_button phx-mini" type="button" data-cc-resetcap="${esc(r.key)}" title="Reset to default (${esc(r.defaultCap)})">↺</button>` : ''}</span></td>
      <td><small>${esc(r.defaultCap)}</small></td>
      <td>${esc(r.runs)}${r.runs ? `<br><small class="phx-dim">${esc(r.actualCalls)} act / ${esc(Math.max(0, (Number(r.runs) || 0) - (Number(r.actualCalls) || 0)))} est${r.failedCalls ? ` · ${esc(r.failedCalls)} fail` : ''}${r.retries ? ` · ${esc(r.retries)} retry` : ''}</small>` : ''}${btNote}</td>
      <td>~${esc(fmtT(r.avgIn))} / ${r.runs ? esc(fmtT(r.avgOut)) : '—'}</td>
      <td>${esc(fmtC(r.cost, rowCostFree) || '—')}</td>
    </tr>`;
    }).join('');
    return `
      <h4>Scheduled &amp; active turn calls (${esc((b.rows || []).length)})</h4>
      <small>Each reply cap writes straight to its single canonical setting (including feeds, app activity, and character memories). On-request calls never wait for the background ceiling.</small>
      <div class="phx-table-wrap"><table class="phx-dash">
        <tr><th>Call</th><th>Next / Period</th><th>Tier</th><th>Prompt</th><th>Max reply</th><th>Worst</th><th>≈$</th></tr>
        ${schedRows || '<tr><td colspan="7"><small>No scheduled calls are active.</small></td></tr>'}
      </table></div>
      ${renderAppAutomations(api, b, { showEmpty: true })}
      <h4>All call kinds, caps &amp; tiers (${esc((b.allKindRows || []).length)})</h4>
      <small>Assign each call kind to a model tier (configured under Routing &amp; Pricing) and tune its max reply tokens. Blank resets to the default.</small>
      <div class="phx-table-wrap"><table class="phx-dash">
        <tr><th>Kind</th><th>Tier</th><th>Max reply</th><th>Default</th><th>Runs</th><th>Avg in / out</th><th>≈$</th></tr>
        ${allRows}
      </table></div>`;
}

function renderInject(api, b) {
    const s = api.S();
    const rows = (api.contextDashboard ? api.contextDashboard() : []).filter(r => r.kind === 'inject');
    const presets = api.CONTEXT_PRESETS || {};
    const scope = (s.context && s.context.castScope) || 'scene';
    return `
      <div class="phx-dash-top">
        <div><b>≈ ${esc(fmtT(b.injected))} tokens</b> injected into the narrator prompt each turn${fmtC(b.injectedCost) ? ` (${esc(fmtC(b.injectedCost))})` : ''}.</div>
        <div class="phx-row">${Object.entries(presets).map(([key, p]) => `<button class="menu_button" type="button" data-cc-preset="${esc(key)}" title="${esc(p.about || '')}">${esc(p.label)}</button>`).join('')}</div>
      </div>
      <div class="phx-grid2">
        <label>People in each phone AI call <select class="text_pole" data-cc-set="context.castScope">
          <option value="scene" ${scope === 'scene' ? 'selected' : ''}>Only who the call needs (scene, POV, named lately, event people)</option>
          <option value="all" ${scope === 'all' ? 'selected' : ''}>Everyone in the cast, with all their links</option>
        </select></label>
        <label class="checkbox_label"><input type="checkbox" data-cc-set="narrator.tiered" ${(s.narrator || {}).tiered !== false ? 'checked' : ''}> Tiered injection depths (static / world / now)</label>
      </div>
      <div class="phx-table-wrap"><table class="phx-dash">
        <tr><th></th><th>Block</th><th>Budget</th><th>Tier</th><th>Depth</th><th>≈ tok</th></tr>
        ${rows.map(r => {
          const isPhToggle = r.toggle === 'narrator.povHandoff.enabled';
          const isPhBudget = !!(r.budget && r.budget.path === 'narrator.povHandoff.maxTokens');
          const normPh = (isPhToggle || isPhBudget) ? normalizePovHandoffSettings(s && s.narrator ? s.narrator.povHandoff : undefined) : null;
          const rowOn = isPhToggle ? normPh.enabled : r.on;
          const budVal = isPhBudget ? normPh.maxTokens : (r.budget ? (r.budget.value ?? '') : '');
          return `<tr class="${rowOn ? '' : 'is-off'}">
          <td>${r.toggle ? `<input type="checkbox" data-cc-set="${esc(r.toggle)}" ${rowOn ? 'checked' : ''}>` : '<span title="Controlled elsewhere or always active">•</span>'}</td>
          <td><b>${esc(r.label)}</b><br><small class="phx-dim">${esc(r.when || '')}${r.note ? ' · ' + esc(r.note) : ''}</small></td>
          <td>${r.budget ? `<input class="text_pole" type="number" min="${esc(r.budget.min)}" max="${esc(r.budget.max)}" step="${esc(r.budget.step)}" data-cc-set="${esc(r.budget.path)}" value="${esc(budVal)}" style="width:76px"> <small>${esc(r.budget.label)}</small>` : '—'}</td>
          <td><small>${esc(r.tier || 'now')}</small></td>
          <td><small>@${esc(r.depth ?? 1)}</small></td>
          <td>≈ ${esc(fmtT(r.tokens || 0))}</td>
        </tr>`;
        }).join('')}
      </table></div>`;
}

function renderInspect(api, view) {
    const rawBlocks = (api.state && Array.isArray(api.state.injectionBlocks)) ? api.state.injectionBlocks : [];
    const inj = view.inj || {
        blocks: rawBlocks,
        totalTokens: rawBlocks.reduce((a, x) => a + (Number(x.tokens) || 0), 0),
        source: rawBlocks.length && rawBlocks.every(x => x.source === 'tokenizer') ? 'tokenizer' : 'est',
        tiered: (api.S().narrator || {}).tiered !== false,
    };
    const logs = typeof api.promptLog === 'function' ? api.promptLog() : [];
    return `
      <div class="phx-row">
        <h4 style="margin:0;flex:1">Injected narrator blocks (${esc((inj.blocks || []).length)}) · ${esc(fmtT(inj.totalTokens || 0))} tok ${srcBadge(inj.source)}</h4>
        <button class="menu_button" type="button" data-cc="inspect-inj">🔢 Count exact tokens</button>
      </div>
      <small class="phx-dim">Dry-run refresh: does not advance NPC cooldowns or save memory. Prompt logs stay in memory only and clear on chat switch.</small>
      ${(inj.blocks || []).map(bl => `<details class="phx-autosec" data-dkey="cc-inj-${esc(bl.key)}">
        <summary><b>${esc(bl.key)}</b>${bl.key === 'narrative' ? ' <small class="phx-dim">(Narrative voice &amp; POV handoff)</small>' : ''} <small>${esc(bl.tier || 'now')} @ depth ${esc(bl.depth ?? 1)} · ${esc(bl.tokens || 0)} tok</small> ${srcBadge(bl.source)}${bl.redacted ? ' <span class="phx-badge phx-badge-warn">redacted</span>' : ''}</summary>
        <pre class="phx-inspect-pre">${esc(bl.redacted ? '[redacted — contains a hidden mystery]' : (bl.text || ''))}</pre>
      </details>`).join('') || '<p><small>No narrator blocks currently injected. Click “Count exact tokens” to refresh.</small></p>'}
      <h4>Recent phone AI calls (last ${esc(logs.length)} of 15, in memory)</h4>
      ${logs.map(l => {
        const badges = [
            srcBadge(l.tokSource),
            l.cachedTok ? `<span class="phx-badge phx-badge-est">${esc(fmtT(l.cachedTok))} cached</span>` : '',
            l.reasoningTok ? `<span class="phx-badge phx-badge-est">${esc(fmtT(l.reasoningTok))} reasoning</span>` : '',
            l.finishReason ? `<span class="phx-badge phx-badge-est">finish: ${esc(l.finishReason)}</span>` : '',
            l.retry ? '<span class="phx-badge phx-badge-warn">retry</span>' : '',
            l.failed ? '<span class="phx-badge phx-badge-warn">failed</span>' : '',
            l.oversize ? '<span class="phx-badge phx-badge-warn">oversize</span>' : '',
            l.redacted ? '<span class="phx-badge phx-badge-warn">redacted</span>' : '',
        ].filter(Boolean).join(' ');
        return `<details class="phx-autosec" data-dkey="cc-plog-${esc(l.at || '')}-${esc(l.kind)}">
          <summary><b>${esc(l.kind)}</b>${l.label ? ` ${esc(l.label)}` : ''} <small>msg ${esc(l.turn)} · ${esc(l.tier || '')}${l.model ? ' · ' + esc(l.model) : ''} · ${esc(fmtT(l.inTok))} in / ${esc(fmtT(l.outTok))} out${l.cap ? ' (cap ' + esc(fmtT(l.cap)) + ')' : ''}</small> ${badges}</summary>
          ${l.error ? `<div class="phx-warn"><small>Error: ${esc(l.error)}</small></div>` : ''}
          <small><b>System</b></small><pre class="phx-inspect-pre">${esc(l.system || '')}</pre>
          <small><b>User</b></small><pre class="phx-inspect-pre">${esc(l.user || '')}</pre>
          <small><b>Response</b></small><pre class="phx-inspect-pre">${esc(l.out || '')}</pre>
        </details>`;
      }).join('') || '<p><small>No phone AI calls made in this session yet.</small></p>'}`;
}

function trigListHtml(tr, redFn = x => String(x ?? '')) {
    if (!tr || !Array.isArray(tr.items) || !tr.items.length) return '';
    return `<div class="phx-dim"><small>match ${esc(tr.mode || 'all')}: ${tr.items.map(it => `<span class="${it.ok ? 'phx-ok' : 'phx-warn'}">${it.ok ? '✓' : '✕'} ${esc(redFn(it.text || it.type))}</span>`).join(' · ')}</small></div>`;
}

function renderQueue(api, b, view) {
    const q = typeof api.deferredQueue === 'function' ? api.deferredQueue() : [];
    const m = api.state && api.state.memory ? api.state.memory.mem : null;
    const redQ = (txt, about = []) => (m ? redactForAuthor(m, txt || '', { aboutId: about, includeSecretNames: true }) : String(txt || ''));
    const events = (m && Array.isArray(m.events)) ? m.events : [];
    const selEv = view.evId || (events[0] && events[0].id) || '';
    const dry = view.dry || null;
    const evPrev = view.evPreview || null;
    const qRows = q.map(it => {
        const oversize = !!(b.limit && Number(it.est) > b.limit);
        const pl = (it && it.payload && typeof it.payload === 'object') ? it.payload : {};
        const extra = [
            it.charId, pl.charId, pl.id,
            ...(Array.isArray(pl.ids) ? pl.ids : []),
            ...(pl.ev && Array.isArray(pl.ev.targets) ? pl.ev.targets : []),
            pl.ev && pl.ev.source && pl.ev.source.owner,
        ];
        const about = m ? [...new Set([...aboutForRowKey(m, it.dedupeKey || ''), ...aboutForAuto(m, it.type || it.kind, pl.evId || pl.id || '', extra)])] : [];
        return `<tr>
          <td><b>${esc(redQ(it.label || it.kind, about))}</b> <small class="phx-dim">(${esc(it.kind)})</small>
            ${it.approvedPrompt != null ? ' <span class="phx-badge phx-badge-act">approved</span>' : ''}
            ${oversize ? ' <span class="phx-badge phx-badge-warn" title="Exceeds ceiling; runs once on an empty background turn so it does not stall">oversize</span>' : ''}</td>
          <td><small>p${esc(it.priority ?? 50)}</small></td>
          <td><small>${esc(it.attempts || 1)}×</small></td>
          <td><small>~${esc(fmtT(it.est || 0))}</small></td>
          <td><div class="phx-row" style="gap:4px"><button class="menu_button phx-mini" type="button" data-cc-run="${esc(it.id)}">▶ Run now</button><button class="menu_button phx-mini" type="button" data-cc-drop="${esc(it.id)}">✕ Drop</button></div></td>
        </tr>`;
    }).join('');
    const drySec = (title, items, okKey, extraFn, itemKind = '') => items.length ? `<details class="phx-autosec" data-dkey="cc-dry-${esc(title)}" open><summary><b>${esc(title)}</b> <small>(${items.length})</small></summary>
      <div class="phx-table-wrap"><table class="phx-dash">${items.map(x => {
        const about = aboutForAuto(m, itemKind, x.id);
        return `<tr>
        <td>${x[okKey] ? '✓' : '✕'} <b>${esc(redQ(x.name, about))}</b>${x.deferred ? ' <span class="phx-badge phx-badge-warn">deferred</span>' : ''}${extraFn ? extraFn(x) : ''}${trigListHtml(x.triggers, txt => redQ(txt, about))}</td>
        <td><small>${esc(redQ(x.why || '', about))}</small></td>
      </tr>`;
      }).join('')}</table></div></details>` : '';
    return `
      <div class="phx-row">
        <h4 style="margin:0;flex:1">Deferred background queue (${esc(q.length)})</h4>
        ${q.length ? '<button class="menu_button phx-mini" type="button" data-cc="clear-q">🗑 Clear all</button>' : ''}
      </div>
      <small class="phx-dim">Jobs held by the per-message ceiling replay automatically in priority order on later turns. Approved prompts are kept without asking again.</small>
      <div class="phx-table-wrap"><table class="phx-dash">
        <tr><th>Job</th><th>Priority</th><th>Waited</th><th>Est.</th><th>Actions</th></tr>
        ${qRows || '<tr><td colspan="5"><small>Nothing waiting in the queue.</small></td></tr>'}
      </table></div>
      <h4>Zero-cost trigger test</h4>
      <div class="phx-row"><button class="menu_button" type="button" data-cc="dry-auto">🧪 Test triggers now (0 tokens)</button></div>
      ${dry ? `<div class="phx-note"><small>Turn <b>${esc(dry.turn)}</b> · story events fired today: <b>${esc(dry.firedToday)}</b>${dry.perDay ? ` / ${esc(dry.perDay)}` : ''} · background AI: <b>${dry.paused ? 'paused' : 'active'}</b></small></div>
        ${drySec('Events', dry.events || [], 'due', x => ` <small class="phx-dim">[${esc(x.mode || '')}]</small>`, 'event')}
        ${drySec('Rules', dry.rules || [], 'ok', x => x.usesAi ? '' : ' <span class="phx-badge phx-badge-est">no AI</span>', 'rule')}
        ${drySec('Outreach', dry.outreach || [], 'due', null, 'outreach')}
        ${drySec('App activity', dry.cadences || [], 'due', null, 'cadence')}
        ${drySec('Plot arc beats', dry.quests || [], 'ready', x => ` <small class="phx-dim">beat ${esc(x.stage)}/${esc(x.totalStages)}${x.status ? ' · ' + esc(x.status) : ''}${x.advanceMode ? ' · ' + esc(x.advanceMode) : ''}</small>`, 'quest')}
        ${!(dry.events.length || dry.rules.length || dry.outreach.length || dry.cadences.length || dry.quests.length) ? '<small>No automations configured in this chat.</small>' : ''}` : ''}
      <h4>Preview an event prompt (0 tokens)</h4>
      <div class="phx-row">
        <select class="text_pole" data-cc-evsel style="flex:1">${events.map(ev => `<option value="${esc(ev.id)}" ${ev.id === selEv ? 'selected' : ''}>${esc(redQ(ev.name || ev.id, aboutForAuto(m, 'event', ev.id)))}</option>`).join('') || '<option value="">(no events)</option>'}</select>
        <button class="menu_button" type="button" data-cc="dry-ev" ${events.length ? '' : 'disabled'}>🔍 Preview event prompt</button>
      </div>
      ${evPrev ? `<div class="phx-autosec">
        <div class="phx-row"><span class="phx-est">~${esc(fmtT(evPrev.estIn))} in / ≤${esc(fmtT(evPrev.outCap))} out tok${fmtC(evPrev.cost) ? ` (${esc(fmtC(evPrev.cost))})` : ''}</span>
          <small>tier: <b>${esc(evPrev.tier || '')}</b> · ${esc(evPrev.model || evPrev.source || '')}</small>
          ${evPrev.redacted ? '<span class="phx-badge phx-badge-warn">redacted</span>' : ''}</div>
        <small><b>System</b></small><pre class="phx-inspect-pre">${esc(evPrev.system || '')}</pre>
        <small><b>User</b></small><pre class="phx-inspect-pre">${esc(evPrev.user || '')}</pre>
      </div>` : ''}`;
}

function renderRouting(api, view = {}) {
    const s = api.S();
    const tiers = (s.ai && s.ai.tiers) || {};
    const u = s.usage || {};
    const profiles = connectionProfiles();
    const sfx = String(view.idSuffix || '');
    const priceVal = v => (isBlank(v) ? '' : String(v));
    const intVal = v => (!isBlank(v) && Number(v) > 0 ? String(Math.round(Number(v))) : '');
    const cards = AI_TIERS.map(t => {
        const meta = TIER_META[t] || { label: t, desc: '' };
        const cfg = Object.assign(defaultTierConfig(), hasOwn(tiers, t) && tiers[t] ? tiers[t] : {});
        const rt = resolveAiRoute(s, t === 'coding' ? 'apps' : 'expand', { tierOverride: t });
        const pr = rt.pricing || resolveTierPricing(s, t);
        const pOpts = profileOptionsHtml(profiles, cfg.profileId, '(pick a profile)');
        const fbPOpts = profileOptionsHtml(profiles, cfg.fallbackProfileId, '(none)');
        const inheritLabel = t === 'coding' ? 'Inherit Strong (or default Phone AI)' : 'Inherit default Phone AI';
        const inheritNote = cfg.source === 'inherit'
            ? `<small class="phx-dim" style="display:block;margin-top:2px" data-cc-inherit="${esc(t)}">${t === 'coding'
                ? codingInheritHtml(rt, profiles)
                : `Inheriting from default Phone AI (${esc(routeSummary(rt, profiles))}).`}</small>`
            : '';
        const priceChip = pr.isFree
            ? ' <span class="phx-badge phx-badge-act">$0 free tier</span>'
            : pr.hasOverride
                ? ` <span class="phx-badge phx-badge-est">$${esc(pr.inPrice)} / $${esc(pr.outPrice)} per 1M</span>`
                : '';
        const idOf = k => `phx-cc${sfx}-${t}-${k}`;
        const advBody = `
          <small class="phx-dim">Optional overrides for mixing free/low-context APIs with paid models. Blank pricing inherits global pricing; enter <b>0</b> explicitly for a <b>$0</b> free tier.</small>
          <div class="phx-grid2">
            ${ccFld(idOf('maxCtx'), 'Max context chars <small>(blank = inherit)</small>',
                `<input class="text_pole" type="number" min="1" max="2000000" step="1" data-cc-optint="ai.tiers.${esc(t)}.maxContextChars" value="${esc(intVal(cfg.maxContextChars))}" placeholder="inherit">`,
                tip('Trims story context sent to this tier. Leave blank to inherit the global (or Strong, for coding) cap.', { example: '8000 for a small free fast model' }))}
            ${ccFld(idOf('maxPrm'), 'Max prompt chars <small>(blank = inherit)</small>',
                `<input class="text_pole" type="number" min="1" max="2000000" step="1" data-cc-optint="ai.tiers.${esc(t)}.maxPromptChars" value="${esc(intVal(cfg.maxPromptChars))}" placeholder="inherit / unlimited">`,
                tip('Hard total prompt character cap for this tier (system + user). Leave blank to inherit the global cap (or stay unlimited when no global cap is set).'))}
            ${ccFld(idOf('inP'), '$ / 1M input <small>(blank = inherit, 0 = free)</small>',
                `<input class="text_pole" type="number" min="0" step="0.01" data-cc-optprice="ai.tiers.${esc(t)}.inPrice" value="${esc(priceVal(cfg.inPrice))}" placeholder="inherit (0 = $0)">`,
                tip('Overrides global input token price for this tier. Blank inherits global pricing; explicit 0 marks input as $0 free.'))}
            ${ccFld(idOf('outP'), '$ / 1M output <small>(blank = inherit, 0 = free)</small>',
                `<input class="text_pole" type="number" min="0" step="0.01" data-cc-optprice="ai.tiers.${esc(t)}.outPrice" value="${esc(priceVal(cfg.outPrice))}" placeholder="inherit (0 = $0)">`,
                tip('Overrides global output token price for this tier. Blank inherits global pricing; explicit 0 marks output as $0 free.'))}
            ${ccFld(idOf('cacP'), '$ / 1M cached input <small>(blank = inherit, 0 = free)</small>',
                `<input class="text_pole" type="number" min="0" step="0.01" data-cc-optprice="ai.tiers.${esc(t)}.cachedPrice" value="${esc(priceVal(cfg.cachedPrice))}" placeholder="inherit (0 = $0)">`,
                tip('Overrides cached prompt token price. Blank inherits global or Strong (capped at this tier’s input price, or $0 when input price is 0).'))}
            ${ccFld(idOf('r429'), `429 retries <small>(0–${MAX_RETRY_429})</small>`,
                `<input class="text_pole" type="number" min="0" max="${MAX_RETRY_429}" step="1" data-cc-set="ai.tiers.${esc(t)}.retry429" value="${esc(cfg.retry429 ?? 0)}">`,
                tip('Retries with exponential backoff when a flaky or free endpoint returns HTTP 429 / rate limit.'))}
            ${ccFld(idOf('boMs'), 'Initial backoff (ms)',
                `<input class="text_pole" type="number" min="0" max="${MAX_BACKOFF_MS}" step="250" data-cc-set="ai.tiers.${esc(t)}.backoffMs" value="${esc(cfg.backoffMs ?? DEFAULT_BACKOFF_MS)}">`,
                tip(`Delay before the first 429 retry (0–${MAX_BACKOFF_MS} ms; doubles per retry).`))}
            ${ccFld(idOf('fbTier'), 'Fallback tier <small>(on 429)</small>',
                `<select class="text_pole" data-cc-set="ai.tiers.${esc(t)}.fallbackTier"><option value="">(none)</option>${AI_TIERS.filter(x => x !== t).map(x => `<option value="${esc(x)}" ${cfg.fallbackTier === x ? 'selected' : ''}>${esc((TIER_META[x] && TIER_META[x].label) || x)} (${esc(x)})</option>`).join('')}</select>`,
                tip('Optional backup tier tried once if this tier stays rate-limited after retries.'))}
            ${ccFld(idOf('fbProf'), 'Fallback connection profile',
                `<select class="text_pole" data-cc-set="ai.tiers.${esc(t)}.fallbackProfileId" data-tier-profile="ai.tiers.${esc(t)}.fallbackProfileId">${fbPOpts}</select>`,
                tip('Optional Connection Manager profile tried as a backup on rate-limit errors.'), 'phx-span2')}
          </div>`;
        return `<div class="phx-autosec" data-cc-tier-card="${esc(t)}">
          <b>${esc(meta.label)}</b> <small class="phx-dim">(${esc(t)}) — ${esc(meta.desc)}</small>${priceChip}
          ${inheritNote}
          <div class="phx-grid2" style="margin-top:6px">
            <label>Source <select class="text_pole" data-cc-set="ai.tiers.${esc(t)}.source">
              ${[['inherit', inheritLabel], ['main', 'Same as chat (current API)'], ['profile', 'Connection profile'], ['custom', 'Custom OpenAI-compatible endpoint']].map(([v, l]) => `<option value="${v}" ${cfg.source === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}
            </select></label>
            <label>Temperature <small>(blank = inherit)</small><input class="text_pole" type="number" min="0" max="2" step="0.05" data-cc-temp="ai.tiers.${esc(t)}.temperature" value="${esc(cfg.temperature === '' || cfg.temperature == null ? '' : cfg.temperature)}" placeholder="inherit"></label>
            ${cfg.source === 'profile' ? `<label>Connection profile <select class="text_pole" data-cc-set="ai.tiers.${esc(t)}.profileId" data-tier-profile="ai.tiers.${esc(t)}.profileId">${pOpts}</select></label>
              <label class="checkbox_label"><input type="checkbox" data-cc-set="ai.tiers.${esc(t)}.usePreset" ${cfg.usePreset ? 'checked' : ''}> Use profile's sampler preset</label>` : ''}
            ${cfg.source === 'custom' ? `<label>Endpoint URL <input class="text_pole" data-cc-set="ai.tiers.${esc(t)}.customUrl" value="${esc(cfg.customUrl || '')}" placeholder="https://openrouter.ai/api/v1"></label>
              <label>Model <input class="text_pole" data-cc-set="ai.tiers.${esc(t)}.customModel" value="${esc(cfg.customModel || '')}" placeholder="e.g. openai/gpt-4o-mini"></label>
              <label class="phx-span2">API key <input class="text_pole" type="password" data-cc-set="ai.tiers.${esc(t)}.customKey" value="${esc(cfg.customKey || '')}" autocomplete="off"></label>` : ''}
          </div>
          ${advGroup(`cc-tier-adv:${t}`, 'Context caps, pricing & 429 fallback', advBody, { changed: tierAdvChangedCount(cfg), open: false, openMap: view.openMap || null, simple: false })}
        </div>`;
    }).join('');
    const amx = view.amx || { selected: 'hybrid', tierProfiles: {}, lastUndoId: '' };
    let lastUndoId = amx.lastUndoId || '';
    if (lastUndoId) {
        let uList = null;
        try {
            if (api && typeof api.proposalUndoList === 'function') uList = api.proposalUndoList() || [];
            else if (api && api.propose && typeof api.propose.undoList === 'function') uList = api.propose.undoList() || [];
        } catch (_e) { uList = []; }
        if (Array.isArray(uList) && !uList.some(e => e && String(e.id) === String(lastUndoId))) {
            lastUndoId = '';
            if (view.amx) view.amx.lastUndoId = '';
        }
    }
    return `
      ${renderApiMixPanelHtml(api, { prefix: `phx-cc${sfx}-amx`, selected: amx.selected, tierProfiles: amx.tierProfiles, lastUndoId })}
      <h4>Per-tier model routing</h4>
      <small>Send cheap background checks and <code>app-ai</code> calls to <b>fast</b>, mystery/world planning to <b>strong</b>, and custom app builds/edits (<code>apps</code>, <code>app-edit</code>) to <b>coding</b>. Custom URLs and API keys stay in global settings and are stripped from chat overrides and memory exports. Assign individual call kinds to tiers in <b>Calls &amp; Caps</b>.</small>
      ${cards}
      <h4>Pricing (optional, for ≈$ estimates)</h4>
      <small>Global fallback rates (0 hides global $). Per-tier overrides above inherit these when blank, and an explicit <b>0</b> on a tier shows <b>≈$0</b>. When cached-input price is above 0, cached prompt tokens are billed at the discounted rate.</small>
      <div class="phx-grid2">
        <label>$ per 1M input tokens <input class="text_pole" type="number" min="0" step="0.01" data-cc-set="usage.inPrice" value="${esc(u.inPrice ?? 0)}"></label>
        <label>$ per 1M output tokens <input class="text_pole" type="number" min="0" step="0.01" data-cc-set="usage.outPrice" value="${esc(u.outPrice ?? 0)}"></label>
        <label>$ per 1M cached input tokens <input class="text_pole" type="number" min="0" step="0.01" data-cc-set="usage.cachedPrice" value="${esc(u.cachedPrice ?? 0)}"></label>
        <label>$ per picture <input class="text_pole" type="number" min="0" step="0.001" data-cc-set="usage.imagePrice" value="${esc(u.imagePrice ?? 0)}"></label>
      </div>`;
}

/** Pure HTML renderer for the 6-tab Cost Center (exported for tests). */
export function costCenterHtml(api, view = {}) {
    let b;
    try { b = api.budgetModel(); } catch (e) {
        return `<small>Open a chat to see the Cost Center. (${esc((e && e.message) || e)})</small>`;
    }
    const sub = SUB_TABS.some(([k]) => k === view.sub) ? view.sub : 'overview';
    const nav = `<div class="phx-cost-tabs">${SUB_TABS.map(([k, l]) => `<button class="menu_button ${sub === k ? 'is-on' : ''}" type="button" data-cc-sub="${k}">${l}${k === 'queue' && b.deferredCount ? ` <span class="phx-badge phx-badge-warn">${esc(b.deferredCount)}</span>` : ''}</button>`).join('')}</div>`;
    const body = sub === 'caps' ? renderCaps(api, b)
        : sub === 'inject' ? renderInject(api, b)
        : sub === 'inspect' ? renderInspect(api, view)
        : sub === 'queue' ? renderQueue(api, b, view)
        : sub === 'routing' ? renderRouting(api, view)
        : renderOverview(api, b, view);
    return `<div class="phx-bud phx-cost">${nav}<div class="phx-cost-body">${body}</div></div>`;
}

export function budgetHtml(api) {
    return costCenterHtml(api, { sub: 'overview' });
}

export function renderCostCenterTab(host, api, ui = {}) {
    const alive = makeAlive(api, hostAliveGuard(host, ui));
    const syncBadges = () => {
        if (api && typeof api.updateBadge === 'function') { try { api.updateBadge(); } catch (e) { /* */ } }
        if (ui && typeof ui.refreshBadges === 'function') { try { ui.refreshBadges(); } catch (e) { /* */ } }
    };
    const restoreCcNum = t => {
        const path = t.dataset.ccSet || t.dataset.ccTemp || t.dataset.ccOptprice || t.dataset.ccOptint;
        if (!path) return;
        const cur = getByPath(api.S(), path);
        if (t.dataset.ccOptprice) { t.value = isBlank(cur) ? '' : String(cur); return; }
        if (t.dataset.ccOptint) { t.value = (!isBlank(cur) && Number(cur) > 0) ? String(Math.round(Number(cur))) : ''; return; }
        if (path.startsWith('narrator.povHandoff.')) {
            const pk = path.slice('narrator.povHandoff.'.length);
            const sCur = api.S();
            const norm = normalizePovHandoffSettings(sCur && sCur.narrator ? sCur.narrator.povHandoff : undefined);
            t.value = hasOwn(norm, pk) ? norm[pk] : (getByPath(DEFAULT_POV_HANDOFF, pk) ?? '');
            return;
        }
        t.value = cur ?? getByPath(api.DEFAULTS || {}, path) ?? '';
    };
    const wantLog = ui.costSub === 'log';
    const view = {
        sub: wantLog ? 'overview' : (ui.costSub || 'overview'),
        allowSpacing: false,
        plan: null,
        inj: null,
        dry: null,
        evId: '',
        evPreview: null,
        openMap: ui.openMap || null,
        idSuffix: ui.idSuffix || '',
        amx: ui.amxState || (ui.amxState = { selected: 'hybrid', tierProfiles: {}, lastUndoId: '' }),
    };
    const markOv = () => {
        if (ui && typeof ui.markOverrides === 'function') { try { ui.markOverrides(host); } catch (e) { /* */ } }
    };
    const clearOptField = path => {
        const hasChat = !!(api && api.state && api.state.memory && api.state.memory.mem);
        const inChat = hasChat && api.state.settingsScope === 'chat' && typeof api.ovClear === 'function';
        if (inChat) {
            const rawS = typeof api.rawSettings === 'function' ? api.rawSettings() : null;
            const gVal = rawS ? getByPath(rawS, path) : undefined;
            if (isBlank(gVal)) { api.ovClear(path.split('.')); return; }
        }
        api.setDashboard(path, null);
    };
    const updateCodingInheritNote = () => {
        const note = typeof host.querySelector === 'function' ? host.querySelector('[data-cc-inherit="coding"]') : null;
        if (!note) return;
        const rt = resolveAiRoute(api.S(), 'apps', { tierOverride: 'coding' });
        note.innerHTML = codingInheritHtml(rt, connectionProfiles());
    };
    const draw = () => {
        if (!alive()) return;
        const snap = captureUiState(host);
        host.innerHTML = costCenterHtml(api, view);
        markOv();
        restoreUiState(host, snap);
        try { api.redrawBudget && api.redrawBudget(); } catch (e) { /* */ }
    };
    if (ui && typeof ui === 'object') {
        ui.redrawCosts = () => { view.plan = null; view.inj = null; draw(); };
    }
    if (typeof host.addEventListener === 'function') {
        host.addEventListener('focusout', e => {
            const t = e && e.target;
            if (!t || !t.dataset || t.type !== 'number' || !alive()) return;
            if (t.validity && t.validity.badInput) { restoreCcNum(t); return; }
            const raw = String(t.value ?? '').trim();
            if (t.dataset.ccSet && badNum(t)) restoreCcNum(t);
            else if (t.dataset.ccTemp && raw !== '' && !Number.isFinite(Number(raw))) restoreCcNum(t);
            else if (t.dataset.ccOptprice && raw !== '' && (!Number.isFinite(Number(raw)) || Number(raw) < 0)) restoreCcNum(t);
            else if (t.dataset.ccOptint && raw !== '' && (!Number.isFinite(Number(raw)) || Number(raw) < 1)) restoreCcNum(t);
        });
    }
    host.onchange = e => {
        e.stopPropagation();
        if (!alive()) return;
        const t = e.target; if (!t || !t.dataset) return;
        if (t.dataset.ccSpace) { view.allowSpacing = !!t.checked; view.plan = null; draw(); return; }
        if (t.dataset.ccEvsel !== undefined) { view.evId = t.value; return; }
        if (t.dataset.ccCap) {
            if (t.validity && t.validity.badInput) { draw(); return; }
            api.setKindCap(t.dataset.ccCap, t.value); view.plan = null; draw(); return;
        }
        if (t.dataset.ccTier) { api.setDashboard(`ai.tierByKind.${t.dataset.ccTier}`, t.value); draw(); return; }
        if (t.dataset.ccTemp) {
            if (t.validity && t.validity.badInput) { restoreCcNum(t); return; }
            const raw = String(t.value ?? '').trim();
            if (raw !== '' && !Number.isFinite(Number(raw))) { restoreCcNum(t); return; }
            api.setDashboard(t.dataset.ccTemp, raw === '' ? '' : Number(raw));
            markOv();
            return;
        }
        if (t.dataset.ccOptprice) {
            if (t.validity && t.validity.badInput) { restoreCcNum(t); return; }
            const raw = String(t.value ?? '').trim();
            if (raw === '') { clearOptField(t.dataset.ccOptprice); view.plan = null; draw(); return; }
            const n = Number(raw);
            if (!Number.isFinite(n) || n < 0) { restoreCcNum(t); return; }
            api.setDashboard(t.dataset.ccOptprice, n === 0 ? 0 : n);
            view.plan = null; draw(); return;
        }
        if (t.dataset.ccOptint) {
            if (t.validity && t.validity.badInput) { restoreCcNum(t); return; }
            const raw = String(t.value ?? '').trim();
            if (raw === '') { clearOptField(t.dataset.ccOptint); view.plan = null; draw(); return; }
            const n = Number(raw);
            if (!Number.isFinite(n) || n < 1) { restoreCcNum(t); return; }
            api.setDashboard(t.dataset.ccOptint, Math.min(2000000, Math.round(n)));
            view.plan = null; draw(); return;
        }
        if (t.dataset.ccSet) {
            const path = t.dataset.ccSet;
            if (t.type === 'number' && badNum(t)) { restoreCcNum(t); return; }
            let val = t.type === 'checkbox' ? !!t.checked : t.type === 'number' ? Number(t.value) : t.value;
            if (/^ai\.tiers\.[^.]+\.retry429$/.test(path)) val = Math.max(0, Math.min(MAX_RETRY_429, Math.floor(Number(val) || 0)));
            else if (/^ai\.tiers\.[^.]+\.backoffMs$/.test(path)) val = Math.max(0, Math.min(MAX_BACKOFF_MS, Math.round(Number(val) || 0)));
            else if (path.startsWith('narrator.povHandoff.')) {
                const pk = path.slice('narrator.povHandoff.'.length);
                if (hasOwn(POV_HANDOFF_LIMITS, pk)) {
                    if (badNum(t)) { restoreCcNum(t); return; }
                    const { min, max } = POV_HANDOFF_LIMITS[pk];
                    val = Math.max(min, Math.min(max, Math.round(Number(val))));
                    if (val === 0) val = 0;
                    t.value = String(val);
                }
            } else {
                const fm = /^ai\.tiers\.([^.]+)\.fallbackTier$/.exec(path);
                if (fm && (val === fm[1] || (val && !AI_TIERS.includes(val)))) val = '';
            }
            api.setDashboard(path, val);
            if (path.startsWith('narrator.povHandoff.') || path === 'narrator.tiered') view.inj = null;
            view.plan = null;
            if (/^ai\.tiers\.[^.]+\.(customUrl|customModel|customKey|profileId)$/.test(path)) {
                if (path === 'ai.tiers.strong.profileId' || path === 'ai.tiers.strong.customModel') updateCodingInheritNote();
                markOv();
                return;
            }
            draw();
        }
    };
    host.onclick = async e => {
        if (!alive()) return;
        const jp = e.target.closest('[data-jump]');
        if (jp) {
            e.preventDefault(); e.stopPropagation();
            if (ui && typeof ui.jump === 'function') ui.jump(jp.dataset.jump);
            else if (typeof api.openManager === 'function') api.openManager(null, parseJump(jp.dataset.jump));
            return;
        }
        const aaTog = e.target.closest('[data-cc-aa-toggle]');
        if (aaTog) {
            e.stopPropagation();
            const key = String(aaTog.dataset.ccAaToggle || '');
            const sep = key.indexOf('|');
            const kind = sep < 0 ? '' : key.slice(0, sep);
            const id = sep < 0 ? '' : key.slice(sep + 1);
            const nextOn = aaTog.dataset.ccAaOn === '1';
            const isSub = aaTog.dataset.ccAaSub === '1';
            if (isSub && !nextOn && typeof api.unsubscribeApp === 'function') api.unsubscribeApp(id, { pause: true });
            else if (kind && id && typeof api.setAutomationOn === 'function') api.setAutomationOn(`${kind}|${id}`, nextOn);
            if (api.redrawAutos) { try { api.redrawAutos(); } catch (_e) { /* */ } }
            view.plan = null; syncBadges(); draw();
            return;
        }
        const aaUnsub = e.target.closest('[data-cc-aa-unsub]');
        if (aaUnsub) {
            e.stopPropagation();
            const id = String(aaUnsub.dataset.ccAaUnsub || '');
            if (!id) return;
            if (!(await confirmDialog('Unsubscribe and remove this app newsletter? (You can undo this in the app’s Activity Log.)', { okButton: 'Unsubscribe', cancelButton: 'Cancel' })) || !alive()) return;
            if (typeof api.unsubscribeApp === 'function') api.unsubscribeApp(id);
            if (api.redrawAutos) { try { api.redrawAutos(); } catch (_e) { /* */ } }
            view.plan = null; syncBadges(); draw();
            return;
        }
        const subBtn = e.target.closest('[data-cc-sub]');
        if (subBtn) { e.stopPropagation(); view.sub = ui.costSub = subBtn.dataset.ccSub; draw(); return; }
        const pr = e.target.closest('[data-cc-preset]');
        if (pr) {
            e.stopPropagation();
            const k = pr.dataset.ccPreset;
            api.applyContextPreset(k);
            view.inj = null;
            if (api.CONTEXT_PRESETS && api.CONTEXT_PRESETS[k]) toastr.success(`${api.CONTEXT_PRESETS[k].label} preset applied.`, 'Phone Sim', { escapeHtml: true });
            draw(); return;
        }
        const rc = e.target.closest('[data-cc-resetcap]');
        if (rc) { e.stopPropagation(); api.setKindCap(rc.dataset.ccResetcap, ''); view.plan = null; draw(); return; }
        const rn = e.target.closest('[data-cc-run]');
        if (rn) {
            e.stopPropagation(); rn.disabled = true;
            try { await api.runDeferredNow(rn.dataset.ccRun); }
            catch (err) { try { toastr.warning(String((err && err.message) || err), 'Phone Sim', { escapeHtml: true }); } catch (_e) { /* */ } }
            finally { if (alive()) { syncBadges(); draw(); } }
            return;
        }
        const dr = e.target.closest('[data-cc-drop]');
        if (dr) { e.stopPropagation(); api.dropDeferred(dr.dataset.ccDrop); syncBadges(); draw(); return; }
        const btn = e.target.closest('[data-cc]');
        if (!btn) return;
        e.stopPropagation();
        const act = btn.dataset.cc;
        if (act === 'refresh') { draw(); return; }
        if (act === 'preview-adj') { view.plan = api.adjustBudget({ preview: true, allowSpacing: view.allowSpacing }); draw(); return; }
        if (act === 'clear-adj') { view.plan = null; draw(); return; }
        if (act === 'apply-adj') {
            try {
                const res = api.adjustBudget({ preview: false, allowSpacing: view.allowSpacing });
                view.plan = null;
                toastr.success(res.reason || 'Budget updated.', 'Phone Sim budget', { escapeHtml: true });
            } catch (err) {
                toastr.warning(String((err && err.message) || err), 'Phone Sim budget', { escapeHtml: true });
            }
            draw(); return;
        }
        if (act === 'reset-usage') {
            if (!(await confirmDialog('Reset the usage meter for this chat?')) || !alive()) return;
            api.resetUsage(); toastr.info('Usage meter reset for this chat.', 'Phone Sim'); draw(); return;
        }
        if (act === 'inspect-inj') {
            btn.disabled = true;
            try { view.inj = await api.inspectInjection({ refresh: true }); }
            catch (err) { try { toastr.warning(String((err && err.message) || err), 'Phone Sim', { escapeHtml: true }); } catch (_e) { /* */ } }
            finally { draw(); }
            return;
        }
        if (act === 'clear-q') {
            if (!(await confirmDialog('Clear all deferred background AI jobs?')) || !alive()) return;
            api.clearDeferred(); syncBadges(); draw(); return;
        }
        if (act === 'dry-auto') { view.dry = api.dryRunAutomations(); draw(); return; }
        if (act === 'dry-ev') {
            const sel = host.querySelector('[data-cc-evsel]');
            const id = (sel && sel.value) || view.evId;
            if (!id) return;
            view.evId = id;
            btn.disabled = true;
            try { view.evPreview = await api.dryRunEvent(id); }
            catch (err) { try { toastr.warning(String((err && err.message) || err), 'Phone Sim', { escapeHtml: true }); } catch (_e) { /* */ } }
            finally { draw(); }
        }
    };
    const unbindAmx = bindApiMixPanel(host, api, {
        state: view.amx,
        alive,
        prefix: `phx-cc${view.idSuffix}-amx`,
        onApplied: () => { syncBadges(); draw(); },
        onUndo: () => { syncBadges(); draw(); },
    });
    if (ui && typeof ui.setCleanup === 'function') ui.setCleanup(unbindAmx);
    draw();
    if (wantLog) {
        ui.costSub = 'overview';
        const scrollLog = () => {
            const lg = typeof host.querySelector === 'function' ? host.querySelector('[data-cc-log]') : null;
            if (lg && typeof lg.scrollIntoView === 'function') { try { lg.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { /* */ } }
        };
        if (host.isConnected !== false) scrollLog();
        else {
            const tm = setTimeout(() => { if (host.isConnected !== false && alive()) scrollLog(); }, 0);
            if (tm && typeof tm.unref === 'function') tm.unref();
        }
    }
}

// Manager tabs for the World sheet and Events.
import { esc } from './engine.js';
import { WORLD_SECTIONS, WORLD_USES, mergePulled } from './world.js';
import { EVENT_PLACES, EVENT_TYPES, EVENT_OUTPUTS, EVENT_MODES, TIMING_KINDS, EVERY_UNITS, EVENT_TEMPLATES, EVENT_ALERT_KINDS, EVENT_ALERT_SEVERITIES, normalizeEventAlert, newEvent } from './events.js';
import { triggersBlock, bindTriggers, triggerOptions } from './ui-triggers.js';
import { renderRulesTab, suggestRulesFlow, recentPhotoSharesHtml } from './ui-rules.js';
import { newRule } from './rules.js';
import { isSubscriptionCadence, appSourceIdOf, MIN_AUTOMATION_TOKENS, MAX_AUTOMATION_TOKENS, MIN_SUB_TURNS, MIN_SUB_DAYS } from './app-bridge.js';
import { estBadge, estTitle } from './ui-budget.js';
import { captureUiState, restoreUiState } from './ui-helpers.js';
import { explainAutomation, explainAutomationHtml, confirmDialog, parseJump, redactForAuthor, containsHiddenSpoiler, hiddenMysteryIds, hostAliveGuard } from './ui-studio.js';
import { safeOwnerRef } from './ui-app-preview.js';
import { openAiPropose, makeAlive, safeToast } from './ui-propose.js';

const ctx = () => SillyTavern.getContext();
const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CF_FIELDS = new Set(['enabled', 'maxTokens', 'every', 'unit', 'name', 'space', 'who', 'tokens', 'prompt']);
const EALERT_FIELDS = new Set(['enabled', 'kind', 'severity', 'title', 'body', 'issuer', 'area', 'expiresMin', 'showOnLock', 'pinned', 'sound', 'hideFromMe']);
const EALERT_SCOPE_KEYS = ['targets', 'sendToNet', 'never', 'neverNet'];
const EALERT_KIND_LABELS = Object.assign(Object.create(null), { wea: 'WEA / Emergency', curfew: 'Curfew', storm: 'Storm / Weather', decree: 'Decree / Notice', lockdown: 'Lockdown', amber: 'Missing / Amber', custom: 'Custom' });
const isPlainObj = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const hasEventAlertCustom = al => !!(al && (
    al.title || al.body || al.issuer || al.area
    || al.kind !== 'wea' || al.severity !== 'warning'
    || al.showOnLock === false || al.pinned === true || al.sound === false
    || al.expiresMin != null || al.hideFromMe === true
));
const hasEventAlertScope = raw => isPlainObj(raw) && EALERT_SCOPE_KEYS.some(sk => {
    if (!Object.prototype.hasOwnProperty.call(raw, sk)) return false;
    const v = raw[sk];
    return (sk === 'targets' || sk === 'never') ? (Array.isArray(v) && v.length > 0) : (typeof v === 'string' && v.trim().length > 0);
});
const copyEventAlertScope = (src, dst) => {
    if (!isPlainObj(src) || !dst) return;
    for (const sk of EALERT_SCOPE_KEYS) {
        if (!Object.prototype.hasOwnProperty.call(src, sk)) continue;
        const v = src[sk];
        if (sk === 'targets' || sk === 'never') {
            if (Array.isArray(v) && v.length > 0) dst[sk] = v.slice();
        } else if (typeof v === 'string' && v.trim().length > 0) {
            dst[sk] = v;
        }
    }
};
const readEventAlert = raw => {
    const norm = normalizeEventAlert(raw);
    if (norm) return norm;
    if (!isPlainObj(raw) || raw.enabled !== false) return null;
    const draft = normalizeEventAlert(Object.assign({}, raw, { enabled: true }));
    if (!draft) return null;
    draft.enabled = false;
    return (hasEventAlertCustom(draft) || hasEventAlertScope(raw)) ? draft : null;
};
const REDACTED_TEXT = '[Hidden — spoiler-safe mystery]';
const badNum = t => !!(t && t.validity && t.validity.badInput) || String(t.value ?? '').trim() === '' || !Number.isFinite(Number(t.value));
const isDayUnit = u => u === 'days' || u === 'day' || u === 'storyDays';
const appBadgeHtml = (appId, isSub = false, maxTokens = 0, m = null, about = []) => {
    const safeApp = (m && appId) ? redactForAuthor(m, appId, { aboutId: about, includeSecretNames: true }) : appId;
    return [
        isSub ? '<span class="phx-badge phx-badge-app" data-sub-badge>📬 newsletter</span>' : '',
        appId ? `<span class="phx-badge phx-badge-app" data-app-badge="${esc(safeApp)}" title="Created by custom app ${esc(safeApp)}">📲 ${esc(safeApp)}</span>` : '',
        Number(maxTokens) > 0 ? `<span class="phx-badge phx-badge-est" title="Hard token cap">≤${esc(Math.round(Number(maxTokens)))} tok</span>` : '',
    ].filter(Boolean).join(' ');
};

/* ------------------------------------------------------------------ World */
export function renderWorldTab(host, api, ui) {
    const M = api.state.memory;
    const alive = makeAlive(api, hostAliveGuard(host, ui));
    const sfx = String((ui && ui.idSuffix) || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const sheet = api.worldSheet(); const src = sheet.sources;
    let preview = ui.worldPreview || null;
    const books = (() => { try { return ctx().getWorldInfoNames() || []; } catch (e) { return []; } })();
    const active = new Set([ctx().chatMetadata && ctx().chatMetadata.world_info, (() => { try { const c = ctx(); return c.characters[c.characterId].data.extensions.world; } catch (e) { return null; } })()].filter(Boolean));
    if (!src.lore.length && active.size && !src._init) { src.lore = [...active]; src._init = true; }
    const draw = () => {
        const rawSec = !!(api.S().web || {}).rawSecrets;
        host.innerHTML = `<small>The world sheet makes every phone generation fit your setting. Pull it with AI from the sources you pick, then edit, hide or lock each section. <b>Hidden</b> sections send only their <b>safe brief</b> unless “Send raw secrets” is on (<b>Off-limits</b> is always hidden and omitted from public calls).</small>
      <details class="phx-wsrc" data-dkey="world-src" ${sheet.updated ? '' : 'open'}><summary><b>Sources for "Pull world details"</b></summary>
        <div class="phx-chipsrow">${[['description', 'Card description'], ['personality', 'Personality'], ['scenario', 'Scenario'], ['persona', 'Your persona'], ['notes', "Creator's notes"], ['authorsNote', "Author's note"], ['phoneMemory', 'Phone memory']].map(([k, l]) => `<label class="checkbox_label"><input type="checkbox" data-wsrc="${k}" ${src[k] ? 'checked' : ''}>${l}</label>`).join('')}</div>
        <label>Story messages to read <input class="text_pole" type="number" min="0" max="200" data-wsrc="messages" value="${esc(src.messages)}" style="width:80px"></label>
        <div><small>Lorebooks:</small><div class="phx-chipsrow">${books.map(b => `<label class="checkbox_label"><input type="checkbox" data-wlore="${esc(b)}" ${src.lore.includes(b) ? 'checked' : ''}>${esc(b)}${active.has(b) ? ' <small>(active)</small>' : ''}</label>`).join('') || '<small>none</small>'}</div></div>
      </details>
      <div class="phx-row"><button class="menu_button" data-w="pull" title="${esc(estTitle(api, 'world'))}">🌍 Pull world details</button><button class="menu_button" data-w="refresh" title="${esc(estTitle(api, 'world'))}">➕ Refresh (only add new facts)</button>${estBadge(api, 'world')}<button type="button" class="menu_button phx-mini" data-jump="plot:hotlines">📞 Hotlines</button><button type="button" class="menu_button phx-mini" data-jump="plot:immersion">🕵️ Immersion</button><button type="button" class="menu_button phx-mini" data-jump="settings:weather:weather-pins${esc(sfx)}">🌤 Weather pins</button><button type="button" class="menu_button phx-mini" data-jump="settings:library">📖 Carry forward</button></div>
      ${preview ? `<div class="phx-wprev"><b>Preview</b> <small>tick what to keep</small>${WORLD_SECTIONS.filter(([k]) => preview[k]).map(([k, l]) => `<label class="checkbox_label"><input type="checkbox" data-wkeep="${k}" ${sheet.sections[k].locked ? 'disabled' : 'checked'}><span><b>${esc(l)}</b>${sheet.sections[k].locked ? ' <small>(locked)</small>' : ''}<br><small>${esc(Array.isArray(preview[k]) ? preview[k].join('; ') : preview[k])}</small></span></label>`).join('')}
        <div class="phx-row"><button class="menu_button" data-w="accept">✔ Accept ticked</button><button class="menu_button" data-w="discard">✕ Discard</button></div></div>` : ''}
      ${WORLD_SECTIONS.map(([k, l]) => { const sec = sheet.sections[k]; const isOff = k === 'offlimits'; const isHid = isOff || !!sec.hidden; return `<div class="phx-wsec ${isHid ? 'is-hidden' : ''}">
        <div class="phx-row"><b>${esc(l)}</b><label class="checkbox_label"><input type="checkbox" data-wsec="${k}" data-wf="hidden" ${isHid ? 'checked' : ''} ${isOff ? 'disabled title="Always hidden"' : ''}>hidden</label><label class="checkbox_label"><input type="checkbox" data-wsec="${k}" data-wf="locked" ${sec.locked ? 'checked' : ''}>🔒 lock</label></div>
        <textarea class="text_pole" rows="2" data-wsec="${k}" data-wf="text" placeholder="(empty)">${esc(sec.text)}</textarea>
        ${isHid ? `<label><small>Safe brief (non-spoiler, sent when “Send raw secrets” is off)</small><textarea class="text_pole" rows="2" data-wsec="${k}" data-wf="brief" placeholder="Non-spoiler cue or boundary (no secret details)">${esc(sec.brief || '')}</textarea></label>${sec.text && !sec.brief && !rawSec ? '<small class="phx-warn">Currently withheld until you add a safe brief or enable “Send raw secrets”.</small>' : ''}` : ''}
        <div class="phx-uses"><small>Used by:</small>${WORLD_USES.map(([u, ul]) => `<label><input type="checkbox" data-wsec="${k}" data-wuse="${u}" ${sec.uses.includes(u) ? 'checked' : ''}>${esc(ul)}</label>`).join('')}</div></div>`; }).join('')}`;
    };
    host.onclick = async e => {
        const t = e && e.target;
        if (!t || typeof t.closest !== 'function') return;
        const jp = t.closest('[data-jump]');
        if (jp) {
            e.preventDefault(); e.stopPropagation();
            const spec = jp.dataset.jump;
            if (ui && typeof ui.jump === 'function') ui.jump(spec);
            else if (api && typeof api.openManager === 'function') api.openManager(null, parseJump(spec));
            return;
        }
        const b = t.closest('[data-w]'); if (!b) return;
        const a = b.dataset.w;
        if (a === 'pull' || a === 'refresh') { const j = await api.pullWorld({ preview: true }); if (!alive()) return; if (j) { preview = ui.worldPreview = Object.assign(j, { _refresh: a === 'refresh' }); draw(); } }
        if (a === 'accept' && preview) { const only = [...host.querySelectorAll('[data-wkeep]:checked')].map(x => x.dataset.wkeep); mergePulled(sheet, preview, { refresh: !!preview._refresh, only }); preview = ui.worldPreview = null; M.save(); draw(); toastr.success('World sheet updated.', 'Phone Sim'); api.draftLore('world', api.worldLoreFacts(only), { knowers: ['public'], ref: 'world' }); }
        if (a === 'discard') { preview = ui.worldPreview = null; draw(); }
    };
    host.onchange = host.oninput = e => {
        const t = e.target;
        if (t.dataset.wsrc) {
            if (t.type !== 'checkbox' && badNum(t)) { if (e.type === 'change') t.value = src[t.dataset.wsrc] ?? 0; return; }
            src[t.dataset.wsrc] = t.type === 'checkbox' ? t.checked : Number(t.value); M.save(); return;
        }
        if (t.dataset.wlore) { const n = t.dataset.wlore; src.lore = t.checked ? [...new Set([...src.lore, n])] : src.lore.filter(x => x !== n); M.save(); return; }
        if (t.dataset.wsec) {
            const sec = sheet.sections[t.dataset.wsec];
            if (t.dataset.wuse) sec.uses = t.checked ? [...new Set([...sec.uses, t.dataset.wuse])] : sec.uses.filter(x => x !== t.dataset.wuse);
            else if (t.dataset.wf === 'text') { sec.text = t.value; if (e.type === 'change') sec.locked = sec.locked || false; }
            else if (t.dataset.wf === 'brief') { sec.brief = t.value; }
            else if (t.dataset.wf === 'hidden' && t.dataset.wsec === 'offlimits') { sec.hidden = true; t.checked = true; }
            else { sec[t.dataset.wf] = t.checked; if (t.dataset.wf === 'hidden' && e.type === 'change') { sheet.updated = Date.now(); M.save(); draw(); return; } t.closest('.phx-wsec').classList.toggle('is-hidden', !!sec.hidden); }
            sheet.updated = Date.now(); M.save();
        }
    };
    if (typeof host.addEventListener === 'function') {
        host.addEventListener('focusout', e => {
            const t = e && e.target;
            if (t && t.dataset && t.dataset.wsrc && t.type === 'number' && alive() && badNum(t)) t.value = src[t.dataset.wsrc] ?? 0;
        });
    }
    draw();
}

/* ------------------------------------------------------------------ Events */
export function renderEventsTab(host, api, ui) {
    const M = api.state.memory; const m = M.mem; const e = api.E(); const s = api.S();
    const alive = makeAlive(api, hostAliveGuard(host, ui));
    let sel = ui.eventSel || (m.events[0] && m.events[0].id) || null;
    const chars = () => e.CHARACTERS.filter(c => !e.SYSTEM_IDS.has(c.id) && (m.cast[c.id] || api.scene().ranked.some(r => r.id === c.id)));
    // v4.31: people grouped (main characters with a phone, other characters, NPCs, entities), plus networks and group chats
    const pickGroups = (withSets) => {
        const all = chars(); const kind = c => (m.cast[c.id] || {}).kind || c.kind || 'character'; const phone = c => ((m.cast[c.id] || {}).hasPhone ?? c.hasPhone) !== false;
        const g = [['⭐ Main characters (with a phone)', all.filter(c => kind(c) === 'character' && phone(c)).map(c => [c.id, c.name])],
            ['👤 Characters without a phone', all.filter(c => kind(c) === 'character' && !phone(c)).map(c => [c.id, c.name])],
            ['🙂 NPCs', all.filter(c => kind(c) === 'npc').map(c => [c.id, c.name])],
            ['🏢 Entities', all.filter(c => kind(c) === 'entity').map(c => [c.id, c.name])],
            ['🎭 Mysteries', all.filter(c => kind(c) === 'mystery').map(c => [c.id, c.name])]];
        if (withSets) { g.push(['🕸 Networks', (m.networks || []).map(n => ['net:' + n.id, n.name])]); g.push(['💬 Group chats', (e.GROUPS || []).map(x => ['grp:' + x.name, x.name])]); }
        return g.filter(([, l]) => l.length);
    };
    const picker = (attr, chosen, withSets) => pickGroups(withSets).map(([title, list]) => `<div class="phx-pickgroup"><small class="phx-dim">${title}</small><div class="phx-chipsrow">${list.map(([id, name]) => `<label class="checkbox_label"><input type="checkbox" ${attr}="${esc(id)}" ${chosen.includes(id) ? 'checked' : ''}>${esc(name)}</label>`).join('')}</div></div>`).join('');
    const appList = () => { let base = []; try { base = (api.buildStory().apps || []).filter(a => !['chats', 'contacts', 'camera'].includes(a.type)); } catch (x) { /* */ } let mine = []; try { mine = (api.storyApps ? api.storyApps() : []).filter(a => !base.some(b => b.id === a.id)).map(a => Object.assign({}, a, { label: a.label + ' (story app)' })); } catch (x) { /* */ } return [...base, ...mine]; };
    const photoList = () => { try { return [...api.state.media.byId.values()].filter(it => !it.hidden && it.kind !== 'profile' && it.kind !== 'wallpaper' && it.kind !== 'ignore').slice(0, 400); } catch (x) { return []; } };
    const sec = (key, title, body, openDef = false) => { const o = ui.evOpen && key in ui.evOpen ? ui.evOpen[key] : openDef; return `<details class="phx-sec phx-autosec" data-sec="${key}" ${o ? 'open' : ''}><summary><b>${title}</b></summary>${body}</details>`; };
    const draw = () => {
        if (!alive()) return;
        const snap = captureUiState(host);
        const ev = m.events.find(x => x.id === sel);
        const env = api.eventEnv(); const rows = api.automationRows(); const A = s.automations || {};
        const group = (kind, title, sub) => {
            const list = rows.filter(r => r.kind === kind);
            if (!list.length) return '';
            return `<div class="phx-autogrp"><small class="phx-dim">${title}${sub ? ' · ' + sub : ''}</small>${list.map(r => {
                const key = kind === 'event' ? r.id : kind + ':' + r.id;
                const raw = kind === 'event' ? (m.events || []).find(x => x && x.id === r.id)
                    : kind === 'rule' ? (m.rules || []).find(x => x && x.id === r.id)
                    : null;
                const srcApp = r.sourceAppId || appSourceIdOf(raw);
                const maxTok = Number(r.maxTokens) || (raw ? (Number(raw.maxTokens) || 0) : 0);
                const about = raw && srcApp ? hiddenMysteryIds(m, kind === 'event' ? [...(raw.targets || []), raw.source && raw.source.owner] : [raw.scope && raw.scope.kind === 'profile' ? raw.scope.id : '', raw.source && raw.source.owner]) : [];
                const dispName = srcApp ? redactForAuthor(m, r.name, { aboutId: about, includeSecretNames: true }) : r.name;
                const dispWhen = srcApp ? redactForAuthor(m, r.when, { aboutId: about, includeSecretNames: true }) : r.when;
                const badges = srcApp ? `<span class="phx-row" style="gap:3px;margin-top:2px">${appBadgeHtml(srcApp, false, maxTok, m, about)}</span>` : '';
                return `<div class="phx-cast-item ${key === sel ? 'is-on' : ''} ${r.on ? '' : 'is-off'}" data-evsel="${esc(key)}"><span class="phx-gico">${esc(r.icon)}</span><span>${esc(dispName)}${badges}<small>${esc(dispWhen)}</small><small class="phx-dim">${esc(r.on ? r.status : 'off')}${r.runs ? ` · ran ${esc(r.runs)}×` : ''}</small></span></div>`;
            }).join('')}</div>`;
        };
        const cadAll = api.cadenceList();
        const cadOn = cadAll.filter(c => c && c.enabled && !c.paused).length;
        const subCount = cadAll.filter(isSubscriptionCadence).length;
        host.innerHTML = `<div class="phx-cast">
      <div class="phx-cast-list">
        <div class="phx-row"><button class="menu_button" data-ev="new">＋ New</button><select class="text_pole" data-evtpl style="flex:1"><option value="">From a template…</option>${EVENT_TEMPLATES.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('')}</select></div>
        <div class="phx-row"><input class="text_pole" data-ideadir placeholder="Ideas about… (optional)" style="flex:1"><button class="menu_button" data-ev="ideas" title="${esc(estTitle(api, 'suggest'))}">✨ Ideas</button></div>
        ${ui.hideCombineBox ? '' : `<details class="phx-sec" data-dkey="ev-combine"><summary><small>⚙️ One call per message</small></summary>
          <label class="checkbox_label"><input type="checkbox" data-auto="combine" ${A.combine !== false ? 'checked' : ''}> Automations due on the same message share one call</label>
          <label>Max tokens for a shared call <small>(0 = their total)</small><input class="text_pole" type="number" min="0" step="100" data-auto="combinedMax" value="${esc(A.combinedMax ?? 2400)}"></label>
          <small class="phx-dim">Picture-sharing rules always run on their own. The Cost Center counts the shared call as "combined".</small></details>`}
        ${group('event', '📣 Events', 'story moments with their own triggers')}
        ${group('rule', '⚡ Rules', 'small routine beats, photo shares, flags')}
        <div class="phx-row"><button type="button" class="menu_button phx-mini" data-ev="newrule">＋ New rule</button><button type="button" class="menu_button phx-mini" data-ev="suggestrules" title="${esc(estTitle(api, 'suggest'))}">✨ Suggest rules</button></div>
        <div class="phx-row"><button type="button" class="menu_button phx-mini" data-ev="suggestfeeds">✨ Suggest shared feeds</button><button type="button" class="menu_button phx-mini" data-ev="suggestact">✨ Suggest app activity</button></div>
        <div class="phx-autogrp"><small class="phx-dim">🔁 App activity · keeps apps and group chats alive</small><div class="phx-cast-item ${sel === '__cadence' ? 'is-on' : ''}" data-evsel="__cadence"><span class="phx-gico">🔁</span><span>App activity<small>${cadOn} on${subCount ? ` · ${subCount} newsletter${subCount === 1 ? '' : 's'}` : ''} · networks / groups every N messages</small></span></div></div>
        ${group('outreach', '📤 Outreach', 'includes disabled · edit on profile')}
        ${recentPhotoSharesHtml(m)}
        ${(m.eventLog || []).length ? `<details data-dkey="ev-fired"><summary>Fired (${m.eventLog.length})</summary>${m.eventLog.slice(-15).reverse().map(l => `<div class="phx-evlog"><b>${esc(l.name)}</b> <small>turn ${esc(l.turn)}</small><br><small>${esc(l.summary)}</small> <button class="menu_button phx-mini" data-evundo="${esc(l.id)}">↶ Undo</button></div>`).join('')}</details>` : ''}
      </div>
      <div class="phx-cast-edit">${sel === '__cadence' ? cadForm() : String(sel || '').startsWith('rule:') ? '<div data-rulehost></div>' : String(sel || '').startsWith('outreach:') ? outForm(sel.slice(9)) : ev ? evForm(ev, env) : '<small>Pick an automation on the left, start from a template, or ask for ideas. Every automation has the same parts: <b>When</b> (triggers), <b>Who</b>, <b>Where</b>, <b>Pictures</b> and <b>How often</b>, with call settings tucked under Advanced.</small>'}</div></div>`;
        const rh = host.querySelector('[data-rulehost]'); if (rh) { ui.onlyRule = sel.slice(5); ui.afterRule = k => { sel = ui.eventSel = k; draw(); }; renderRulesTab(rh, api, ui); } else ui.onlyRule = null;
        restoreUiState(host, snap);
    };
    const outForm = cid => {
        const c = m.cast && Object.prototype.hasOwnProperty.call(m.cast, cid) ? m.cast[cid] : null;
        if (!c || !c.outreach) return '<small>Outreach profile not found.</small>';
        const o = c.outreach;
        return `<div class="phx-row"><h4 style="margin:0;flex:1">📤 ${esc(c.name || c.id)} — Outreach</h4>
          <label class="checkbox_label"><input type="checkbox" data-outon="${esc(cid)}" ${o.enabled ? 'checked' : ''}> On</label></div>
          <small class="phx-evstat">${esc(o.enabled ? api.outreachStatus(cid) : 'Off (disabled — switch on here or on the profile).')}</small>
          <div class="phx-sec"><small>Channels: <b>${esc((o.channels || []).join(', ') || 'none')}</b> · Schedule: <b>${esc(o.schedule === 'every' ? `every ${o.every} turns` : `${o.chance}% per turn (cooldown ${o.cooldownTurns})`)}</b> · Target: <b>${esc(o.target || 'networks')}</b> · Sent: <b>${esc((o.state && o.state.runs) || 0)}×</b></small></div>
          <div class="phx-row">
            <button type="button" class="menu_button" data-ev="outprof" data-id="${esc(cid)}">👤 Edit on profile</button>
            <button type="button" class="menu_button" data-ev="outsend" data-id="${esc(cid)}">📤 Send one now</button>
            <button type="button" class="menu_button phx-mini" data-ev="why" data-wk="outreach" data-wid="${esc(cid)}">❓ Why didn’t this fire?</button>
            <button type="button" class="menu_button phx-mini" data-jump="settings:costs:caps">💰 Cap</button>
            <button type="button" class="menu_button phx-mini" data-jump="settings:costs:log">📜 Call log</button>
          </div>
          <div data-evwhy></div>`;
    };
    const cadForm = () => {
        const L = api.cadenceList(); const apps = appList();
        const spaces = [...apps.map(a => [a.id, `${a.icon || ''} ${a.label}`]), ...(e.GROUPS || []).map(g => ['grp:' + g.name, '💬 ' + g.name])];
        const whos = [['ai', '✨ AI picks who (every N turns)'], ...(m.networks || []).map(n => ['net:' + n.id, '🕸 ' + n.name]), ...(e.GROUPS || []).map(g => ['grp:' + g.name, '💬 ' + g.name])];
        return `<h4>🔁 App activity &amp; newsletters</h4><small>Keep apps and group chats alive without writing events: every N of your messages, a network, a group chat's members, or whoever the AI picks engage in one place (post, reply, react) about what is happening now. App-created newsletter subscriptions also appear here with their hard token cap. Counting starts at the next message after you add a row.</small>
        ${L.map(c => {
            const isSub = isSubscriptionCadence(c);
            const srcApp = appSourceIdOf(c);
            const on = !!c.enabled && !c.paused;
            const isDay = isDayUnit(c.unit);
            const about = hiddenMysteryIds(m, [c.target, c.owner, c.who, c.source && c.source.owner]);
            const canJumpApp = !!(srcApp && !containsHiddenSpoiler(m, srcApp, { aboutId: about, includeSecretNames: true }));
            if (isSub) {
                const rawName = String(c.name || c.label || c.id || 'Newsletter');
                const nameHid = containsHiddenSpoiler(m, rawName, { aboutId: about, includeSecretNames: true });
                const safeName = nameHid ? REDACTED_TEXT : rawName;
                const rawPrompt = String(c.prompt || '');
                const promptHid = containsHiddenSpoiler(m, rawPrompt, { aboutId: about, includeSecretNames: true });
                const safePrompt = promptHid ? REDACTED_TEXT : rawPrompt;
                const whoLabel = safeOwnerRef(m, c.target || c.owner || c.who);
                const hardCap = Number(c.maxTokens) || Number(c.tokens) || 600;
                const minEvery = isDay ? MIN_SUB_DAYS : MIN_SUB_TURNS;
                return `<div class="phx-cadrow phx-cadrow-sub${on ? '' : ' is-off'}" data-cad="${esc(c.id)}" data-cad-sub="1">
                  <div class="phx-row" style="margin-bottom:4px">
                    <b style="flex:1">${esc(safeName)}</b>
                    ${appBadgeHtml(srcApp, true, hardCap, m, about)}
                    <span class="phx-badge ${on ? 'phx-badge-act' : 'phx-badge-warn'}">${on ? 'active' : 'paused'}</span>
                    ${canJumpApp ? `<button type="button" class="menu_button phx-mini" data-jump="apps:apps:${esc(srcApp)}">📲 App</button>` : ''}
                  </div>
                  <small class="phx-dim">${whoLabel ? `Subscriber: <b>${esc(whoLabel)}</b> · ` : ''}Channel: <b>${esc(c.channel || c.space || 'mail')}</b> · every ${esc(c.every)} ${isDay ? (Number(c.every) === 1 ? 'story day' : 'story days') : 'messages'}</small>
                  <div class="phx-grid2" style="margin-top:4px">
                    <label>Name <input class="text_pole" data-cf="name"${nameHid ? ' data-cf-redacted="1"' : ''} value="${esc(safeName)}"></label>
                    <label>Max tokens <small>(hard cap, ${MIN_AUTOMATION_TOKENS}–${MAX_AUTOMATION_TOKENS})</small><input class="text_pole" type="number" min="${MIN_AUTOMATION_TOKENS}" max="${MAX_AUTOMATION_TOKENS}" step="50" data-cf="maxTokens" value="${esc(hardCap)}"></label>
                    <label>Every <input class="text_pole" type="number" min="${minEvery}" max="200" data-cf="every" value="${esc(c.every)}"></label>
                    <label>Interval unit <select class="text_pole" data-cf="unit">${opt('turns', isDay ? 'days' : 'turns', `messages (min ${MIN_SUB_TURNS})`)}${opt('days', isDay ? 'days' : 'turns', `story days (min ${MIN_SUB_DAYS})`)}</select></label>
                    <label class="phx-span2">Newsletter prompt <input class="text_pole" data-cf="prompt"${promptHid ? ' data-cf-redacted="1"' : ''} value="${esc(safePrompt)}" placeholder="What each issue covers"></label>
                  </div>
                  <details class="phx-sec" data-dkey="cad-trig-${esc(c.id)}" ${(c.triggers || []).length ? 'open' : ''}><summary><small>⏰ Only when… (${(c.triggers || []).length} triggers)</small></summary>${triggersBlock('cad:' + c.id, c, Object.assign(triggerOptions(api), { hint: 'Optional. When set, the newsletter only runs on its interval if these also hold.' }))}</details>
                  <div class="phx-row">
                    <button type="button" class="menu_button phx-mini" data-ev="subtoggle" data-id="${esc(c.id)}" data-on="${on ? '0' : '1'}">${on ? '⏸ Pause' : '▶ Resume'}</button>
                    <button type="button" class="menu_button phx-mini" data-ev="cadrun" data-id="${esc(c.id)}">▶ Run now</button>
                    <button type="button" class="menu_button phx-mini" data-ev="why" data-wk="cadence" data-wid="${esc(c.id)}">❓ Why?</button>
                    <button type="button" class="menu_button phx-mini phx-red" data-ev="subunsub" data-id="${esc(c.id)}">Unsubscribe</button>
                  </div>
                  <div data-evwhy></div>
                </div>`;
            }
            const cadHardMax = Number(c.maxTokens) > 0 ? Math.min(200000, Math.round(Number(c.maxTokens))) : 0;
            const cadMax = cadHardMax > 0 ? cadHardMax : 200000;
            const cadMin = cadHardMax > 0 ? Math.min(MIN_AUTOMATION_TOKENS, cadHardMax) : MIN_AUTOMATION_TOKENS;
            const rawCadPrompt = String(c.prompt || '');
            const cadPromptHid = !!srcApp && containsHiddenSpoiler(m, rawCadPrompt, { aboutId: about, includeSecretNames: true });
            const safeCadPrompt = cadPromptHid ? REDACTED_TEXT : rawCadPrompt;
            const srcHead = srcApp ? `<div class="phx-row" style="margin-bottom:4px">${appBadgeHtml(srcApp, false, c.maxTokens, m, about)}<span class="phx-badge ${on ? 'phx-badge-act' : 'phx-badge-warn'}">${on ? 'active' : 'paused'}</span><span style="flex:1"></span>${canJumpApp ? `<button type="button" class="menu_button phx-mini" data-jump="apps:apps:${esc(srcApp)}">📲 App</button>` : ''}</div>` : '';
            return `<div class="phx-cadrow" data-cad="${esc(c.id)}">
          ${srcHead}
          <div class="phx-grid2"><label>Where <select class="text_pole" data-cf="space">${spaces.map(([v, l]) => opt(v, c.space, l)).join('')}</select></label>
          <label>Who <select class="text_pole" data-cf="who">${whos.map(([v, l]) => opt(v, c.who, l)).join('')}</select></label>
          <label>Every <span class="phx-row"><input class="text_pole" type="number" min="1" max="200" data-cf="every" value="${esc(c.every)}" style="width:70px"> messages</span></label>
          <label>Max tokens${cadHardMax > 0 ? ` <small>(hard cap ≤${esc(cadHardMax)})</small>` : ''} <input class="text_pole" type="number" min="${cadMin}" max="${cadMax}" step="50" data-cf="tokens" value="${esc(c.tokens)}"></label>
          <label class="phx-span2">Focus <small>(optional)</small><input class="text_pole" data-cf="prompt"${cadPromptHid ? ' data-cf-redacted="1"' : ''} value="${esc(safeCadPrompt)}" placeholder="e.g. hype for Saturday's match"></label></div>
          <details class="phx-sec" data-dkey="cad-trig-${esc(c.id)}" ${(c.triggers || []).length ? 'open' : ''}><summary><small>⏰ Only when… (${(c.triggers || []).length} triggers)</small></summary>${triggersBlock('cad:' + c.id, c, Object.assign(triggerOptions(api), { hint: 'Optional. When set, the row only runs on its every-N message if these also hold.' }))}</details>
          <div class="phx-row"><label class="checkbox_label"><input type="checkbox" data-cf="enabled" ${on ? 'checked' : ''}> On</label><button class="menu_button phx-mini" data-ev="cadrun" data-id="${esc(c.id)}">▶ Run now</button><button type="button" class="menu_button phx-mini" data-ev="why" data-wk="cadence" data-wid="${esc(c.id)}">❓ Why?</button><button class="menu_button phx-mini phx-red" data-ev="caddel" data-id="${esc(c.id)}">✕ Remove</button></div>
          <div data-evwhy></div></div>`;
        }).join('')}
        <div class="phx-row"><button type="button" class="menu_button" data-ev="cadnew">＋ Add app activity</button><button type="button" class="menu_button phx-mini" data-ev="suggestact">✨ Suggest app activity</button><button type="button" class="menu_button phx-mini" data-ev="suggestfeeds">✨ Suggest shared feeds</button></div>`;
    };
    const evForm = (ev, env) => {
        const c = ev.conditions, t = ev.timing;
        const evSrcApp = appSourceIdOf(ev);
        const evAbout = evSrcApp ? hiddenMysteryIds(m, [...(ev.targets || []), ev.source && ev.source.owner]) : [];
        const evCanJumpApp = !!(evSrcApp && !containsHiddenSpoiler(m, evSrcApp, { aboutId: evAbout, includeSecretNames: true }));
        const evNameHid = !!evSrcApp && containsHiddenSpoiler(m, ev.name || '', { aboutId: evAbout, includeSecretNames: true });
        const evSafeName = evNameHid ? REDACTED_TEXT : (ev.name || '');
        const evPromptHid = !!evSrcApp && containsHiddenSpoiler(m, ev.prompt || '', { aboutId: evAbout, includeSecretNames: true });
        const evSafePrompt = evPromptHid ? REDACTED_TEXT : (ev.prompt || '');
        const evSafeWhy = ev.why ? (evSrcApp ? redactForAuthor(m, ev.why, { aboutId: evAbout, includeSecretNames: true }) : ev.why) : '';
        let due = ''; try { due = isDueText(ev, env); } catch (x) { /* ignore */ }
        const legacy = !!(c.keywords || c.location || c.weather || c.requires || (c.chars || []).length);
        const what = `<label>Tell the AI what you want <small>(plain words; it fills every section below, and you can edit anything after)</small><textarea class="text_pole" rows="2" data-evdir placeholder="e.g. when it storms and Alex isn't in the scene, the hero network's group chat gets nervous about the gate">${esc(ui.evDir || '')}</textarea></label>
      <div class="phx-row"><button class="menu_button" data-ev="fill">✨ Fill from my direction</button></div>
      <label>What happens <small>({{target}} = who it's about, {{pov}} = the current phone)</small><textarea class="text_pole" rows="3" data-e="prompt"${evPromptHid ? ' data-e-redacted="1"' : ''}>${esc(evSafePrompt)}</textarea></label>
      <label>Linked plot arc <small>(optional; groups this event on the Plot Arcs board)</small><select class="text_pole" data-e="arcId"><option value="">(none)</option>${(m.quests || []).map(q => opt(q.id, ev.arcId || '', q.name || q.id)).join('')}</select></label>`;
        const when = `${triggersBlock('ev:' + ev.id, ev, Object.assign(triggerOptions(api), { hint: 'Triggers are checked before each of your messages. With none, the timing below decides.' }))}
      <div class="phx-grid2">
        <label>Timing <select class="text_pole" data-t="kind">${TIMING_KINDS.map(([v, l]) => opt(v, t.kind, l)).join('')}</select></label>
        ${t.kind === 'timeOfDay' ? `<label>Between <span class="phx-row"><input class="text_pole" type="time" data-t="from" value="${esc(t.from)}"> and <input class="text_pole" type="time" data-t="to" value="${esc(t.to)}"></span></label>` : ''}
        ${t.kind === 'date' ? `<label>Day or date <input class="text_pole" data-t="when" value="${esc(t.when)}" placeholder="Day 1 · 2026-11-22 · Feb 14 · 02-14"></label>` : ''}
        ${t.kind === 'every' ? `<label>Every <span class="phx-row"><input class="text_pole" type="number" min="1" data-t="everyN" value="${esc(t.everyN)}" style="width:70px"><select class="text_pole" data-t="everyUnit">${EVERY_UNITS.map(([v, l]) => opt(v, t.everyUnit, l)).join('')}</select></span></label>` : ''}
        ${t.kind === 'random' ? `<label>Sometime in the next <span class="phx-row"><input class="text_pole" type="number" min="1" data-t="randMin" value="${esc(t.randMin)}" style="width:60px"> to <input class="text_pole" type="number" min="1" data-t="randMax" value="${esc(t.randMax)}" style="width:60px"> messages</span></label>` : ''}
      </div>
      <details class="phx-sec" ${legacy ? 'open' : ''}><summary><small>Older word-based conditions${legacy ? ' (in use)' : ''}</small></summary>
      <div class="phx-grid2">
        <label>Keywords in the story <small>(comma; /regex/ ok)</small><input class="text_pole" data-c="keywords" value="${esc(c.keywords)}" placeholder="storm, blackout, /power ?cut/"></label>
        <label>Keyword match <select class="text_pole" data-c="keywordMode">${opt('any', c.keywordMode, 'any of them')}${opt('all', c.keywordMode, 'all of them')}</select></label>
        <label>Location words <input class="text_pole" data-c="location" value="${esc(c.location)}"></label>
        <label>Weather words <input class="text_pole" data-c="weather" value="${esc(c.weather)}"></label>
        <label>Characters <select class="text_pole" data-c="charMode">${opt('present', c.charMode, 'are in the scene')}${opt('top', c.charMode, 'are among the most prominent')}${opt('absent', c.charMode, 'are NOT in the scene')}</select></label>
        <label>Match <select class="text_pole" data-c="match">${opt('all', c.match, 'all conditions')}${opt('any', c.match, 'any condition')}</select></label>
        <label>Needs flags <small>(comma)</small><input class="text_pole" data-c="requires" value="${esc(c.requires)}"></label>
      </div>${picker('data-cchar', c.chars, false)}</details>`;
        const who = `<small>Leave empty and the AI picks from the event and the scene. Networks and group chats count all their members.</small>${picker('data-etarget', ev.targets, true)}`;
        const where = `<label>Reach <select class="text_pole" data-e="reach">${[['public', 'Public: every phone'], ['private', 'Private: only the phones involved'], ['mixed', 'Mixed: public headline + private reactions']].map(([v, l]) => opt(v, ev.reach, l)).join('')}</select></label>
      <label>Kinds of communication</label><div class="phx-chipsrow">${EVENT_OUTPUTS.map(([v, l]) => `<label class="checkbox_label"><input type="checkbox" data-eout="${v}" ${ev.outputs.includes(v) ? 'checked' : ''}>${esc(l)}</label>`).join('')}</div>
      ${ev.outputs.includes('app') ? `<label>Which apps <small>(none ticked = the AI picks)</small></label><div class="phx-chipsrow">${appList().map(a => `<label class="checkbox_label"><input type="checkbox" data-eapp="${esc(a.id)}" ${(ev.apps || []).includes(a.id) ? 'checked' : ''}>${esc(a.icon || '')} ${esc(a.label)}</label>`).join('')}</div>` : ''}`;
        const pics = `<div class="phx-grid2">
        <label class="checkbox_label"><input type="checkbox" data-emedia="generate" ${ev.media && ev.media.generate ? 'checked' : ''}> 🎨 Generate one new picture with this event</label>
        ${ev.media && ev.media.generate ? `<label>Where it goes <select class="text_pole" data-emedia="where">${EVENT_PLACES.map(([v, l]) => opt(v, ev.media.where, l)).join('')}</select></label>
        <label class="phx-span2">What it shows <small>(blank = the AI decides)</small><input class="text_pole" data-emedia="prompt" value="${esc(ev.media.prompt || '')}"></label>
        ${api.S().images && api.S().images.enabled ? '' : '<small class="phx-warn phx-span2">Pictures are off (Pictures tab), so no image will be made until you turn them on.</small>'}` : ''}
      </div>
      <div class="phx-evphotos">${(ev.photos || []).map((p, i) => `<div class="phx-row phx-evphoto"><select class="text_pole" data-ephoto="${i}" data-k="id"><option value="">(pick a photo)</option>${photoList().map(it => opt(it.id, p.id, `${it.id} · ${(it.desc || '').slice(0, 50)}`)).join('')}</select>
        <input class="text_pole" data-ephoto="${i}" data-k="desc" value="${esc(p.desc || '')}" placeholder="what it shows, for the AI">
        <select class="text_pole" data-ephoto="${i}" data-k="where">${EVENT_PLACES.map(([v, l]) => opt(v, p.where || 'ai', l)).join('')}</select>
        <button class="menu_button phx-mini" data-ev="photodel" data-i="${i}">✕</button></div>`).join('')}
      <button class="menu_button phx-mini" data-ev="photoadd">＋ Use an existing photo</button></div>`;
        const how = `<div class="phx-grid2">
        <label>Mode <select class="text_pole" data-e="mode">${EVENT_MODES.map(([v, l]) => opt(v, ev.mode, l)).join('')}</select></label>
        ${t.kind !== 'random' ? `<label>Chance when due (%) <input class="text_pole" type="number" min="1" max="100" data-e="chance" value="${esc(ev.chance)}"></label>
        <label>+% each time it misses <input class="text_pole" type="number" min="0" max="100" data-e="chanceStep" value="${esc(ev.chanceStep)}"></label>` : ''}
        <label>Cooldown (messages) <input class="text_pole" type="number" min="0" max="200" data-e="cooldownTurns" value="${esc(ev.cooldownTurns)}"></label>
        <label class="checkbox_label"><input type="checkbox" data-e="recurring" ${ev.recurring ? 'checked' : ''}> Recurring (otherwise it switches off)</label>
        <label>Stop after N runs <small>(0 = never)</small><input class="text_pole" type="number" min="0" data-e="maxRuns" value="${esc(ev.maxRuns)}"></label>
        <label class="checkbox_label"><input type="checkbox" data-e="escalate" ${ev.escalate ? 'checked' : ''}> Escalate each time</label>
        <label>Sets flags when it fires <input class="text_pole" data-c="sets" value="${esc(c.sets)}"></label>
        <label>Then arm <select class="text_pole" data-ch="eventId"><option value="">(nothing)</option>${m.events.filter(x => x.id !== ev.id).map(x => opt(x.id, ev.chain.eventId, x.name)).join('')}</select></label>
        ${ev.chain.eventId ? `<label>…in <span class="phx-row"><input class="text_pole" type="number" min="1" data-ch="minTurns" value="${esc(ev.chain.minTurns)}" style="width:60px"> to <input class="text_pole" type="number" min="1" data-ch="maxTurns" value="${esc(ev.chain.maxTurns)}" style="width:60px"> messages</span></label>` : ''}
      </div>`;
        const adv = `<div class="phx-grid2">
        <label>Max tokens for this call <input class="text_pole" type="number" min="200" max="200000" step="100" data-e="tokens" value="${esc(ev.tokens)}"></label>
        <label>Story messages it reads <small>(blank = the global setting, ${esc(s.ai.contextMessages)})</small><input class="text_pole" type="number" min="0" max="60" data-e="contextMessages" value="${esc(ev.contextMessages ?? '')}"></label>
        <label>Type <select class="text_pole" data-e="type">${EVENT_TYPES.map(([v, l]) => opt(v, ev.type, l)).join('')}</select></label>
      </div><small class="phx-dim">When this comes due on the same message as other automations, they share one call (see "One call per message" on the left).</small>`;
        const al = readEventAlert(ev.alert);
        const alRevSet = (ui && ui.evAlertRevealed instanceof Set) ? ui.evAlertRevealed : null;
        const evHid = ev.hideFromMe === true;
        const alHidden = !!((al && al.hideFromMe) || evHid);
        const alLocked = !!(alHidden && !(alRevSet && alRevSet.has(ev.id)));
        const alDis = evSrcApp ? ' disabled' : '';
        const alField = raw => {
            const str = raw || '';
            const hid = !!evSrcApp && !!str && containsHiddenSpoiler(m, str, { aboutId: evAbout, includeSecretNames: true });
            return { val: hid ? REDACTED_TEXT : str, attr: hid ? ' data-e-redacted="1"' : '' };
        };
        const alTitle = alField(al && al.title);
        const alBody = alField(al && al.body);
        const alIssuer = alField(al && al.issuer);
        const alArea = alField(al && al.area);
        const alSummary = alLocked ? 'hidden' : (al && al.enabled ? `${al.severity} · ${al.kind}` : 'off · 0 tokens');
        const alertSec = alLocked
            ? `<div class="phx-note" data-ealert-locked="1"><small class="phx-dim">🔒 This event’s broadcast alert has “Hide from me” enabled.</small> <button type="button" class="menu_button phx-mini" data-ev="alertreveal">👁 Reveal</button></div>`
            : `<div data-ealert-box${alHidden ? ' data-ealert-hidden="1"' : ''}>
        <small class="phx-dim">Optional zero-token broadcast banner sent when this event fires. To scope an alert to specific phones, set <b>Reach</b> to <code>private</code> and pick recipients under <b>Who</b> (<code>ev.targets</code>); if <b>Reach</b> is <code>private</code> with empty <code>ev.targets</code>, it fails closed and sends no alert. Otherwise it broadcasts to all phones (unless alert-level targeting is set).</small>
        ${evSrcApp ? '<small class="phx-warn" style="display:block">App-owned events cannot trigger broadcast alerts.</small>' : ''}
        <div class="phx-row" style="margin:6px 0">
          <label class="checkbox_label"><input type="checkbox" data-ealert="enabled" ${(al && al.enabled) ? 'checked' : ''}${alDis}> Send a broadcast alert when this event fires</label>
          ${alHidden ? '<button type="button" class="menu_button phx-mini" data-ev="alertreveal">🙈 Hide</button>' : ''}
        </div>
        <div class="phx-grid2">
          <label>Kind <select class="text_pole" data-ealert="kind"${alDis}>${EVENT_ALERT_KINDS.map(k => opt(k, (al && al.kind) || 'wea', EALERT_KIND_LABELS[k] || k)).join('')}</select></label>
          <label>Severity <select class="text_pole" data-ealert="severity"${alDis}>${EVENT_ALERT_SEVERITIES.map(k => opt(k, (al && al.severity) || 'warning', k.charAt(0).toUpperCase() + k.slice(1))).join('')}</select></label>
          <label class="phx-span2">Title <small>(blank = event name)</small><input class="text_pole" maxlength="120" data-ealert="title"${alTitle.attr} value="${esc(alTitle.val)}" placeholder="e.g. Severe Storm Warning"${alDis}></label>
          <label class="phx-span2">Body <textarea class="text_pole" rows="2" maxlength="600" data-ealert="body"${alBody.attr} placeholder="Optional alert message…"${alDis}>${esc(alBody.val)}</textarea></label>
          <label>Issuer <small>(optional)</small><input class="text_pole" maxlength="80" data-ealert="issuer"${alIssuer.attr} value="${esc(alIssuer.val)}" placeholder="Emergency Alert"${alDis}></label>
          <label>Area <small>(blank = all areas)</small><input class="text_pole" maxlength="80" data-ealert="area"${alArea.attr} value="${esc(alArea.val)}" placeholder="e.g. Harbor District"${alDis}></label>
          <label>Expires after (story min) <small>(blank = until cleared)</small><input class="text_pole" type="number" min="1" max="525600" data-ealert="expiresMin" value="${esc((al && al.expiresMin != null) ? al.expiresMin : '')}" placeholder="No expiry"${alDis}></label>
        </div>
        <div class="phx-hl-flags" style="margin-top:4px">
          <label class="checkbox_label"><input type="checkbox" data-ealert="showOnLock" ${(!al || al.showOnLock !== false) ? 'checked' : ''}${alDis}> Show on lock screen</label>
          <label class="checkbox_label"><input type="checkbox" data-ealert="pinned" ${(al && al.pinned) ? 'checked' : ''}${alDis}> Pinned</label>
          <label class="checkbox_label"><input type="checkbox" data-ealert="sound" ${(!al || al.sound !== false) ? 'checked' : ''}${alDis}> Alert tone</label>
          <label class="checkbox_label"><input type="checkbox" data-ealert="hideFromMe" ${alHidden ? 'checked' : ''}${(evSrcApp || evHid) ? ' disabled' : ''}> Hide from me${evHid ? ' <small>(from event)</small>' : ''}</label>
        </div>
      </div>`;
        const summ = (ev.triggers || []).length ? (ev.triggers || []).length + ' triggers' : (TIMING_KINDS.find(x => x[0] === t.kind) || ['', ''])[1];
        return `
      ${evSrcApp ? `<div class="phx-row" style="margin-bottom:4px">${appBadgeHtml(evSrcApp, false, ev.maxTokens, m, evAbout)}<small class="phx-dim" style="flex:1">Created by custom app</small>${evCanJumpApp ? `<button type="button" class="menu_button phx-mini" data-jump="apps:apps:${esc(evSrcApp)}">📲 Open app</button>` : ''}</div>` : ''}
      <div class="phx-row"><label style="flex:1">Name <input class="text_pole" data-e="name"${evNameHid ? ' data-e-redacted="1"' : ''} value="${esc(evSafeName)}"></label><label class="checkbox_label"><input type="checkbox" data-e="enabled" ${ev.enabled ? 'checked' : ''}> On</label></div>
      <small class="phx-evstat">${esc(due)}</small>${evSafeWhy ? `<small class="phx-dim"> · idea: ${esc(evSafeWhy)}</small>` : ''}
      ${sec('what', '✏️ What happens', what, true)}
      ${sec('when', `⏰ When <small>(${esc(summ)})</small>`, when, true)}
      ${sec('who', `👥 Who <small>(${(ev.targets || []).length ? ev.targets.length + ' picked' : 'AI picks'})</small>`, who)}
      ${sec('where', `📍 Where <small>(${esc(ev.reach)} · ${esc(ev.outputs.join(', '))})</small>`, where)}
      ${sec('alert', `🚨 Broadcast alert <small>(${esc(alSummary)})</small>`, alertSec, false)}
      ${sec('pics', `🖼 Pictures <small>(${ev.media && ev.media.generate ? 'generate one' : 'none new'}${(ev.photos || []).length ? ' · ' + ev.photos.length + ' pinned' : ''})</small>`, pics)}
      ${sec('how', `🔁 How often <small>(${esc((EVENT_MODES.find(x => x[0] === ev.mode) || ['', ''])[1])})</small>`, how)}
      ${sec('adv', `⚙️ Advanced call <small>(${esc(ev.tokens)} tokens)</small>`, adv)}
      <div class="phx-row"><button class="menu_button" data-ev="fire">⚡ Fire now</button>${estBadge(api, 'events', { fallbackCap: ev.tokens, preferFallback: true })}<button type="button" class="menu_button phx-mini" data-ev="why" data-wk="event" data-wid="${esc(ev.id)}" title="Zero-cost trigger check (0 tokens)">❓ Why didn’t this fire?</button><button class="menu_button" data-ev="dryrun" title="Inspect the exact prompt and token estimate without calling the AI">🔍 Dry-run prompt</button><button class="menu_button" data-ev="test">🧪 Test (preview, nothing saved)</button><button type="button" class="menu_button phx-mini" data-jump="settings:costs:caps">💰 Cap</button><button type="button" class="menu_button phx-mini" data-jump="settings:costs:log">📜 Call log</button><button class="menu_button" data-ev="dup">⧉ Duplicate</button><button class="menu_button phx-red" data-ev="del">Delete</button></div>
      <div data-evwhy></div>
      <small>Id: <code>${esc(ev.id)}</code> · fired ${ev.runs || 0}×</small>`;
    };
    const isDueText = (ev, env) => { const d = api.isDue(ev, env); if (!ev.enabled) return 'Off.'; if (d.due) return `Eligible now: ${ev.timing.kind === 'random' ? 'fires at the next turn' : 'rolls ' + Math.min(100, ev.chance + (ev.state.bonus || 0)) + '% at the next turn'}.`; return 'Waiting: ' + (d.why || ''); };
    const cur = () => m.events.find(x => x.id === sel);
    const save = () => { M.save(); };
    host.onclick = async ev0 => {
        if (!alive()) return;
        const t = ev0.target;
        const jp = t.closest('[data-jump]'); if (jp && ui && typeof ui.jump === 'function') { ev0.preventDefault(); ui.jump(jp.dataset.jump); return; }
        const ua = t.closest('[data-ra="undoac"]'); if (ua && !ua.closest('[data-rulehost]')) { ev0.preventDefault(); ua.disabled = true; try { await api.undoActivity(ua.dataset.ac); } finally { ua.disabled = false; } if (!alive()) return; draw(); return; }
        const si = t.closest('[data-evsel]'); if (si) { const k = si.dataset.evsel; sel = ui.eventSel = k.startsWith('cadence:') ? '__cadence' : k; draw(); return; }
        const un = t.closest('[data-evundo]'); if (un) { if ((await ctx().callGenericPopup('Undo this event? Its phone screens and public posts are removed.', ctx().POPUP_TYPE.CONFIRM)) && alive()) { api.undoEvent(un.dataset.evundo); draw(); } return; }
        const b = t.closest('[data-ev]'); if (!b) return; const a = b.dataset.ev; const ev = cur();
        if (a === 'why') { const slot = (b.closest('.phx-cadrow, .phx-cast-edit') || host).querySelector('[data-evwhy]'); if (slot) slot.innerHTML = explainAutomationHtml(explainAutomation(api, b.dataset.wk, b.dataset.wid)); return; }
        if (a === 'outprof') { if (ui.openProfile) ui.openProfile(b.dataset.id, { charTab: 'autonomy' }); return; }
        if (a === 'outsend') { b.disabled = true; try { await api.sendOutreach(b.dataset.id, { manual: true }); } finally { b.disabled = false; } if (!alive()) return; draw(); return; }
        if (a === 'suggestrules') {
            if (b.disabled) return;
            const beforeSig = (m.rules || []).map(x => (x && x.id) || '').join('\0');
            let undone = false;
            b.disabled = true;
            try {
                const added = await suggestRulesFlow(api, (host.querySelector('[data-ideadir]') || {}).value || '', {
                    onDone: r0 => { if (r0 && r0.undone) undone = true; },
                });
                if (!alive()) return;
                const afterSig = (m.rules || []).map(x => (x && x.id) || '').join('\0');
                if (added.length && added[0] && (m.rules || []).some(x => x && x.id === added[0].id)) {
                    sel = ui.eventSel = 'rule:' + added[0].id;
                }
                if (added.length || undone || afterSig !== beforeSig) draw();
                if (typeof ui.refreshBadges === 'function') ui.refreshBadges();
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api);
            } finally { b.disabled = false; }
            return;
        }
        if (a === 'suggestfeeds' || a === 'suggestact') {
            if (b.disabled) return;
            b.disabled = true;
            try {
                const isFeeds = a === 'suggestfeeds';
                const pOpts = {
                    title: isFeeds ? '✨ Suggest shared feeds' : '✨ Suggest app activity',
                    direction: (host.querySelector('[data-ideadir]') || {}).value || '',
                };
                if (isFeeds) {
                    pOpts.subtitle = 'Proposes schedules and focus angles for shared feeds (OFF until enabled).';
                    pOpts.forceOff = true;
                }
                const res = await openAiPropose(api, isFeeds ? 'sharedFeeds' : 'appActivity', pOpts);
                if (alive() && res && (res.applied || res.undone)) {
                    if (typeof ui.refreshBadges === 'function') ui.refreshBadges();
                    if (typeof api.redrawBudget === 'function') { try { api.redrawBudget(); } catch (_e) { /* */ } }
                    draw();
                }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api);
            } finally { b.disabled = false; }
            return;
        }
        if (a === 'cadnew') { api.newCadence(); draw(); return; }
        if (a === 'newrule') { const r = newRule({ state: { armedTurn: m.turn || 0 } }); m.rules = m.rules || []; m.rules.push(r); sel = ui.eventSel = 'rule:' + r.id; save(); draw(); return; }
        if (a === 'ideas') { const out = await api.automationIdeas((host.querySelector('[data-ideadir]') || {}).value || ''); if (!alive()) return; if (out.length) sel = ui.eventSel = out[0].id; draw(); return; }
        if (a === 'subtoggle') {
            const id = String(b.dataset.id || '');
            const nextOn = b.dataset.on === '1';
            if (!id) return;
            if (!nextOn && typeof api.unsubscribeApp === 'function') api.unsubscribeApp(id, { pause: true });
            else if (typeof api.setAutomationOn === 'function') api.setAutomationOn('cadence|' + id, nextOn);
            else {
                const c = api.cadenceList().find(x => x && x.id === id);
                if (c) { c.enabled = nextOn; c.paused = !nextOn; save(); }
            }
            if (api.redrawAutos) api.redrawAutos();
            if (api.redrawBudget) api.redrawBudget();
            draw(); return;
        }
        if (a === 'subunsub') {
            const id = String(b.dataset.id || '');
            if (!id) return;
            if (!(await confirmDialog('Unsubscribe and remove this newsletter subscription? (Undoable in the app’s Activity Log.)', { okButton: 'Unsubscribe', cancelButton: 'Cancel' })) || !alive()) return;
            if (typeof api.unsubscribeApp === 'function') api.unsubscribeApp(id);
            if (api.redrawAutos) api.redrawAutos();
            if (api.redrawBudget) api.redrawBudget();
            draw(); return;
        }
        if (a === 'caddel') { if (!(await confirmDialog('Remove this app activity row?')) || !alive()) return; const L = api.cadenceList(); const i = L.findIndex(x => x.id === b.dataset.id); if (i >= 0) L.splice(i, 1); save(); draw(); return; }
        if (a === 'cadrun') { await api.runCadenceNow(b.dataset.id); if (!alive()) return; draw(); return; }
        if (a === 'new') { const n = newEvent({ mode: s.events.mode, tokens: s.events.tokens, chance: s.events.chance, chanceStep: s.events.chanceStep, state: { armedTurn: m.turn || 0 } }); m.events.push(n); sel = ui.eventSel = n.id; save(); draw(); return; }
        if (a === 'suggest') { const out = await api.suggestEvents(); if (!alive()) return; if (out.length) sel = ui.eventSel = out[0].id; draw(); return; }
        if (!ev) return;
        if (a === 'fill') { const dir = (host.querySelector('[data-evdir]') || {}).value || ''; if (!dir.trim()) { toastr.info('Write what you want first.', 'Phone Sim'); return; } ui.evDir = dir; const ok = await api.fillAutomation(ev, dir); if (!alive()) return; if (ok) { ui.evOpen = Object.assign({}, ui.evOpen, { when: true, who: true, where: true }); draw(); } return; }
        if (a === 'photoadd') { ev.photos = [...(ev.photos || []), { id: '', desc: '', where: 'ai' }]; save(); draw(); return; }
        if (a === 'alertreveal') {
            if (!(ui.evAlertRevealed instanceof Set)) ui.evAlertRevealed = new Set();
            if (ui.evAlertRevealed.has(ev.id)) { ui.evAlertRevealed.delete(ev.id); draw(); return; }
            const ok = await confirmDialog('Reveal this hidden event broadcast alert in Studio until you hide it again or switch chats?', { okButton: 'Reveal', cancelButton: 'Keep hidden' });
            if (!ok || !alive()) return;
            ui.evAlertRevealed.add(ev.id);
            draw();
            return;
        }
        if (a === 'photodel') { ev.photos = (ev.photos || []).filter((_, i) => i !== +b.dataset.i); save(); draw(); return; }
        if (a === 'fire') { await api.fireEvent(ev, { prompt: ev.prompt, manual: true }); if (!alive()) return; draw(); return; }
        if (a === 'dryrun') {
            const r = await api.dryRunEvent(ev.id);
            if (!alive()) return;
            if (r) {
                const box = document.createElement('div');
                box.innerHTML = `<h3>Dry-run prompt: ${esc(ev.name)}</h3><div class="phx-row"><span class="phx-est">~${esc(r.estIn)} in / ≤${esc(r.outCap)} out tok</span><small>tier: ${esc(r.tier || '')} · ${esc(r.model || r.source || '')} · 0 tokens spent</small></div><h4>System</h4><pre class="phx-inspect-pre">${esc(r.system || '')}</pre><h4>User</h4><pre class="phx-inspect-pre">${esc(r.user || '')}</pre>`;
                await ctx().callGenericPopup(box, ctx().POPUP_TYPE.TEXT, '', { wide: true, large: true, allowVerticalScrolling: true });
            }
            return;
        }
        if (a === 'test') {
            const r = await api.fireEvent(ev, { prompt: ev.prompt, preview: true, manual: true });
            if (!alive()) return;
            if (r && r.scripts) {
                const box = document.createElement('div'); box.innerHTML = `<h3>Preview: ${esc(ev.name)}</h3><small>${esc((r.j && r.j.summary) || '')}</small>${r.scripts.map(sc => `<pre class="phx-pre">${esc(sc)}</pre>`).join('')}${((r.j && r.j.public) || []).map(p => `<pre class="phx-pre">[public ${esc(p.app)}] ${esc(JSON.stringify(p.items, null, 1))}</pre>`).join('')}`;
                await ctx().callGenericPopup(box, ctx().POPUP_TYPE.TEXT, '', { wide: true, large: true, allowVerticalScrolling: true });
            }
            return;
        }
        if (a === 'dup') { const n = newEvent(Object.assign({}, JSON.parse(JSON.stringify(ev)), { id: undefined, name: ev.name + ' (copy)', runs: 0, state: { armedTurn: m.turn || 0 } })); delete n.id; const nn = newEvent(n); m.events.push(nn); sel = ui.eventSel = nn.id; save(); draw(); return; }
        if (a === 'del') { if ((await ctx().callGenericPopup(`Delete the event "${esc(ev.name)}"?`, ctx().POPUP_TYPE.CONFIRM)) && alive()) { const dead = ev.id; m.events = m.events.filter(x => x.id !== dead); (m.quests || []).forEach(q => { if (!q) return; if (Array.isArray(q.linkedEvents)) q.linkedEvents = q.linkedEvents.filter(x => x !== dead); (q.stages || []).forEach(st => { if (st && st.linkedEventId === dead) st.linkedEventId = ''; }); }); sel = ui.eventSel = m.events[0] ? m.events[0].id : null; save(); draw(); } }
    };
    const restoreEvNum = t => {
        if (!t || !t.dataset || t.type !== 'number') return false;
        if (t.dataset.auto) { t.value = (s.automations && s.automations[t.dataset.auto]) ?? 2400; return true; }
        if (t.dataset.cf) {
            const row = t.closest('[data-cad]');
            const c = row && api.cadenceList().find(x => x.id === row.dataset.cad);
            if (c && CF_FIELDS.has(t.dataset.cf)) {
                t.value = t.dataset.cf === 'maxTokens'
                    ? (Number(c.maxTokens) || Number(c.tokens) || 600)
                    : (c[t.dataset.cf] ?? '');
            }
            return true;
        }
        const ev = cur(); if (!ev) return false;
        if (t.dataset.e === 'contextMessages') {
            if (String(t.value ?? '').trim() === '') return false;
            t.value = ev.contextMessages ?? '';
            return true;
        }
        if (t.dataset.ealert === 'expiresMin') {
            if (String(t.value ?? '').trim() === '' && !(t.validity && t.validity.badInput)) return false;
            const curAl = readEventAlert(ev.alert);
            t.value = (curAl && curAl.expiresMin != null) ? curAl.expiresMin : '';
            return true;
        }
        if (t.dataset.e) { t.value = ev[t.dataset.e] ?? ''; return true; }
        if (t.dataset.t) { t.value = (ev.timing && ev.timing[t.dataset.t]) ?? ''; return true; }
        if (t.dataset.c) { t.value = (ev.conditions && ev.conditions[t.dataset.c]) ?? ''; return true; }
        if (t.dataset.ch) { t.value = (ev.chain && ev.chain[t.dataset.ch]) ?? ''; return true; }
        return false;
    };
    if (typeof host.addEventListener === 'function') {
        host.addEventListener('focusout', ev0 => {
            const t = ev0 && ev0.target;
            if (!t || !alive() || t.type !== 'number' || !badNum(t)) return;
            restoreEvNum(t);
        });
    }
    host.onchange = ev0 => {
        if (!alive()) return;
        const t = ev0.target;
        if (t.dataset.outon) { api.setAutomationOn('outreach|' + t.dataset.outon, !!t.checked); if (api.redrawAutos) api.redrawAutos(); draw(); return; }
        if (t.dataset.evtpl !== undefined) { if (t.value !== '') { const n = api.addEventFromTemplate(+t.value); if (n) sel = ui.eventSel = n.id; draw(); } return; }
        if (t.dataset.auto) {
            if (t.type !== 'checkbox' && badNum(t)) { restoreEvNum(t); return; }
            s.automations = s.automations || {}; s.automations[t.dataset.auto] = t.type === 'checkbox' ? t.checked : Number(t.value); api.saveSettings(); return;
        }
        if (t.dataset.evdir !== undefined) { ui.evDir = t.value; return; }
        if (t.dataset.cf) {
            const row = t.closest('[data-cad]'); const c = row && api.cadenceList().find(x => x.id === row.dataset.cad);
            if (c) {
                const f = t.dataset.cf;
                if (!CF_FIELDS.has(f)) return;
                if (t.dataset.cfRedacted === '1' && t.value === REDACTED_TEXT) return;
                if (t.type === 'number' && badNum(t)) { restoreEvNum(t); return; }
                const isSub = isSubscriptionCadence(c);
                let needDraw = false;
                if (f === 'enabled') {
                    c.enabled = !!t.checked;
                    if (c.enabled) c.paused = false;
                    else if (isSub) c.paused = true;
                    needDraw = true;
                } else if (f === 'maxTokens') {
                    const v = Math.max(MIN_AUTOMATION_TOKENS, Math.min(MAX_AUTOMATION_TOKENS, Math.round(Number(t.value))));
                    c.maxTokens = v; c.tokens = v; t.value = String(v);
                    needDraw = true;
                } else if (f === 'tokens') {
                    const hardMax = Number(c.maxTokens) > 0 ? Math.min(200000, Math.round(Number(c.maxTokens))) : 0;
                    const hi = hardMax > 0 ? hardMax : 200000;
                    const lo = hardMax > 0 ? Math.min(MIN_AUTOMATION_TOKENS, hardMax) : MIN_AUTOMATION_TOKENS;
                    const v = Math.max(lo, Math.min(hi, Math.round(Number(t.value))));
                    c.tokens = v; t.value = String(v);
                } else if (f === 'every') {
                    const minE = isSub ? (isDayUnit(c.unit) ? MIN_SUB_DAYS : MIN_SUB_TURNS) : 1;
                    const v = Math.max(minE, Math.min(200, Math.round(Number(t.value))));
                    c.every = v; t.value = String(v);
                    if (isSub) needDraw = true;
                } else if (f === 'unit') {
                    c.unit = t.value === 'days' ? 'days' : 'turns';
                    if (isSub && c.unit === 'turns' && (Number(c.every) || 0) < MIN_SUB_TURNS) c.every = MIN_SUB_TURNS;
                    needDraw = true;
                } else if (f === 'name') {
                    c.name = t.value; c.label = t.value;
                    delete t.dataset.cfRedacted;
                    needDraw = true;
                } else {
                    c[f] = String(t.value ?? '');
                    if (f === 'prompt') delete t.dataset.cfRedacted;
                }
                save();
                if (api.redrawAutos) api.redrawAutos();
                if (['maxTokens', 'tokens', 'every', 'unit', 'enabled'].includes(f) && api.redrawBudget) api.redrawBudget();
                if (needDraw) draw();
            }
            return;
        }
        const ev = cur(); if (!ev) return;
        if (t.dataset.eRedacted === '1' && t.value === REDACTED_TEXT) return;
        if (t.dataset.e === 'contextMessages' && String(t.value ?? '').trim() === '') {
            delete ev.contextMessages;
            if (appSourceIdOf(ev)) ev.userEdited = true;
            save(); return;
        }
        if (t.dataset.ealert) {
            const k = t.dataset.ealert;
            if (!EALERT_FIELDS.has(k)) return;
            const rawPrev = ev.alert;
            const prevAl = readEventAlert(rawPrev);
            if (appSourceIdOf(ev) || (k === 'hideFromMe' && ev.hideFromMe === true)) {
                if (t.dataset.eRedacted === '1') t.value = REDACTED_TEXT;
                else if (t.type === 'checkbox') {
                    t.checked = k === 'hideFromMe' ? !!((prevAl && prevAl.hideFromMe) || ev.hideFromMe === true)
                        : (k === 'showOnLock' || k === 'sound') ? (!prevAl || prevAl[k] !== false)
                        : !!(prevAl && prevAl[k]);
                } else if (k === 'expiresMin') t.value = (prevAl && prevAl.expiresMin != null) ? String(prevAl.expiresMin) : '';
                else if (k === 'kind') t.value = (prevAl && prevAl.kind) || 'wea';
                else if (k === 'severity') t.value = (prevAl && prevAl.severity) || 'warning';
                else t.value = (prevAl && prevAl[k]) || '';
                return;
            }
            const next = Object.assign({
                kind: 'wea', severity: 'warning', title: '', body: '',
                issuer: '', area: '', showOnLock: true, pinned: false, sound: true,
                expiresMin: null, hideFromMe: false,
            }, prevAl || {});
            if (prevAl) next.enabled = prevAl.enabled;
            if (k === 'expiresMin') {
                const raw = String(t.value ?? '').trim();
                if (raw === '' && !(t.validity && t.validity.badInput)) next.expiresMin = null;
                else if (badNum(t) || Number(raw) < 1) { restoreEvNum(t); return; }
                else { next.expiresMin = Math.min(525600, Math.round(Number(raw))); t.value = String(next.expiresMin); }
            } else if (t.type === 'checkbox') {
                next[k] = !!t.checked;
            } else {
                next[k] = String(t.value ?? '');
            }
            if (!prevAl && k !== 'enabled') {
                const isMeaningful = (k === 'title' || k === 'body' || k === 'issuer' || k === 'area')
                    ? String(next[k] || '').trim().length > 0
                    : k === 'expiresMin' ? next.expiresMin != null
                    : k === 'kind' ? (EVENT_ALERT_KINDS.includes(String(next.kind).toLowerCase()) && String(next.kind).toLowerCase() !== 'wea')
                    : k === 'severity' ? (EVENT_ALERT_SEVERITIES.includes(String(next.severity).toLowerCase()) && String(next.severity).toLowerCase() !== 'warning')
                    : k === 'pinned' ? next.pinned === true
                    : false;
                next.enabled = isMeaningful;
            }
            let normAl = normalizeEventAlert(next);
            const keepScope = hasEventAlertScope(rawPrev);
            if (!normAl && next.enabled === false) {
                const draft = normalizeEventAlert(Object.assign({}, next, { enabled: true }));
                if (draft && (hasEventAlertCustom(draft) || keepScope)) {
                    draft.enabled = false;
                    normAl = draft;
                }
            }
            if (!normAl && !isPlainObj(rawPrev)) return;
            if (normAl) {
                copyEventAlertScope(rawPrev, normAl);
                ev.alert = normAl;
            } else {
                delete ev.alert;
            }
            if (k === 'hideFromMe' && next.hideFromMe && ui.evAlertRevealed instanceof Set) ui.evAlertRevealed.delete(ev.id);
            save();
            const enabledChanged = !!(prevAl && prevAl.enabled) !== !!(normAl && normAl.enabled);
            if (enabledChanged || k === 'enabled' || k === 'hideFromMe' || t.tagName === 'SELECT') {
                const alDet = host.querySelector('details[data-sec="alert"]');
                if (alDet) ui.evOpen = Object.assign({}, ui.evOpen, { alert: !!alDet.open });
                draw();
            }
            return;
        }
        if (t.type === 'number' && badNum(t)) { restoreEvNum(t); return; }
        const val = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
        let redraw = false;
        let touched = false;
        if (t.dataset.e && !BAD_KEYS.has(t.dataset.e)) {
            if (t.dataset.e === 'arcId') {
                const prev = ev.arcId || '';
                if (prev && prev !== val) { const pq = (m.quests || []).find(q => q && q.id === prev); if (pq && Array.isArray(pq.linkedEvents)) pq.linkedEvents = pq.linkedEvents.filter(x => x !== ev.id); }
                if (val) { const nq = (m.quests || []).find(q => q && q.id === val); if (nq) nq.linkedEvents = [...new Set([...(nq.linkedEvents || []), ev.id])]; }
            }
            ev[t.dataset.e] = val;
            delete t.dataset.eRedacted;
            touched = true;
            if (t.dataset.e === 'enabled' && val) ev.state.delayedUntil = null;
            redraw = ['name', 'enabled', 'mode', 'recurring', 'type'].includes(t.dataset.e);
        }
        if (t.dataset.t && !BAD_KEYS.has(t.dataset.t)) { ev.timing[t.dataset.t] = val; touched = true; if (t.dataset.t === 'kind') { ev.state.nextDue = null; redraw = true; } }
        if (t.dataset.c && !BAD_KEYS.has(t.dataset.c)) { ev.conditions[t.dataset.c] = val; touched = true; }
        if (t.dataset.ch && !BAD_KEYS.has(t.dataset.ch)) { ev.chain[t.dataset.ch] = val; touched = true; redraw = t.dataset.ch === 'eventId'; }
        if (t.dataset.etarget) { ev.targets = t.checked ? [...new Set([...ev.targets, t.dataset.etarget])] : ev.targets.filter(x => x !== t.dataset.etarget); touched = true; }
        if (t.dataset.eout) { ev.outputs = t.checked ? [...new Set([...ev.outputs, t.dataset.eout])] : ev.outputs.filter(x => x !== t.dataset.eout); touched = true; }
        if (t.dataset.eapp) { ev.apps = t.checked ? [...new Set([...(ev.apps || []), t.dataset.eapp])] : (ev.apps || []).filter(x => x !== t.dataset.eapp); touched = true; }
        if (t.dataset.emedia && !BAD_KEYS.has(t.dataset.emedia)) { ev.media = Object.assign({ generate: false, where: 'ai', prompt: '' }, ev.media || {}); ev.media[t.dataset.emedia] = val; touched = true; redraw = t.dataset.emedia === 'generate'; }
        if (t.dataset.ephoto !== undefined && t.dataset.k && !BAD_KEYS.has(t.dataset.k)) { const p = (ev.photos || [])[+t.dataset.ephoto]; if (p) { p[t.dataset.k] = val; touched = true; if (t.dataset.k === 'id' && !p.desc) { const it = api.state.media.byId.get(val); if (it) { p.desc = it.desc || ''; redraw = true; } } } }
        if (t.dataset.eout === 'app') redraw = true;
        if (t.dataset.cchar) { ev.conditions.chars = t.checked ? [...new Set([...ev.conditions.chars, t.dataset.cchar])] : ev.conditions.chars.filter(x => x !== t.dataset.cchar); touched = true; }
        if (!touched) return;
        if (appSourceIdOf(ev)) ev.userEdited = true;
        save();
        if (['enabled', 'mode', 'tokens'].includes(t.dataset.e) && api.redrawBudget) api.redrawBudget();
        if (redraw) draw(); else { const st = host.querySelector('.phx-evstat'); if (st) st.textContent = isDueText(ev, api.eventEnv()); }
    };
    host.addEventListener('toggle', e0 => { const d = e0.target; if (d.matches && d.matches('details[data-sec]')) ui.evOpen = Object.assign({}, ui.evOpen, { [d.dataset.sec]: d.open }); }, true);
    bindTriggers(host, key => {
        const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
        const holder = kind === 'ev' ? m.events.find(x => x.id === id) : kind === 'rule' ? (m.rules || []).find(x => x.id === id) : kind === 'cad' ? api.cadenceList().find(x => x.id === id) : null;
        return { holder, save: () => { if (holder && (kind === 'ev' || kind === 'rule') && appSourceIdOf(holder)) holder.userEdited = true; save(); }, redraw: () => { const y = host.scrollTop; draw(); host.scrollTop = y; } };
    });
    if (ui.ruleScope) { const r = newRule({ name: 'New rule', scope: ui.ruleScope, state: { armedTurn: m.turn || 0 } }); m.rules = m.rules || []; m.rules.push(r); ui.ruleScope = null; sel = ui.eventSel = 'rule:' + r.id; save(); }
    if (ui.focusEvent !== undefined) { if (ui.focusEvent) sel = ui.eventSel = ui.focusEvent; ui.focusEvent = undefined; }
    ui.redrawEvents = draw;
    draw();
}

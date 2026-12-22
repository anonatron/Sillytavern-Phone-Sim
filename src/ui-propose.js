// Shared aiPropose() UI: configure & live 0-call estimate, typed review/diff/apply,
// 1-click undo bar, card-theme status, and zero-token API-mix & budget preset panel.
import { esc } from './engine.js';
import {
    PROPOSE_SOURCES, API_MIX_PRESETS, API_MIX_PRESET_KEYS,
    isSafeKey, isProposalAbort, scrubCredentials, scrubProseCredentials,
    sliceGraphemes, graphemeCount, computeTextDiff,
    hasItemChanged, summarizeValue, normalizeProposal, getThemeProposeProvider,
} from './ai-propose.js';
import { SEALED_PLACEHOLDER, APP_LABEL_MAX } from './ai-generators.js';
import { AI_TIERS, TIER_META, formatTokens, formatCost } from './budget.js';
import { FILL_FIELDS, ALL_FILL_FIELDS, NARRATIVE_FIELD_KEYS, HINT_LEVELS } from './profiles.js';
import { isNarrativeMasked, NARRATIVE_FILL_DEFAULT_SOURCES } from './narrative-handoff.js';
import { bindTooltips, bindDetailsMemory, tip } from './ui-helpers.js';
import { confirmDialog, isHiddenMystery } from './ui-studio.js';
import {
    REDACTED_TEXT, hasOwn, isPlain, cloneClean,
    metaAboutIds, proposalAboutIds, itemAboutIds, allowedSecretCharId,
    hasTextSpoiler, hasValueSpoiler, safeText, maskHiddenIdsForSummary,
    createFieldContext, resetFieldContextTokens, tokValue, untokValue,
    cloneDraftItem, isItemSealed, prepareItemForApply,
    renderProposalField, applyFieldChange, applyFieldAction,
} from './ui-propose-fields.js';

const stCtx = () => (typeof SillyTavern !== 'undefined' && SillyTavern.getContext ? SillyTavern.getContext() : null);
const KEEP_PROFILE = '__keep__';
const CORE_FILL_KEYS = new Set(['name', 'handle', 'bio', 'texting', 'look', 'emoji', 'role', 'places', 'area']);
const NARRATIVE_FILL_SET = new Set(NARRATIVE_FIELD_KEYS);
const ENABLE_TICKED_KINDS = new Set(['rules', 'sharedFeeds', 'arcIdeas', 'appActivity', 'setup:apps']);
const SAFE_DATA_ATTR_RE = /^data-[a-z][a-z0-9-]*(?:="[a-zA-Z0-9_-]*")?$/;
const RESERVED_PROVIDER_OPT_KEYS = new Set([
    'sources', 'defaultSources', 'collectedSources', 'caps', 'tokenCaps', 'maxSourceChars',
    'maxSourceTokens', 'maxMessages', 'loreBooks', 'maxTokens', 'tier', 'tierOverride',
    'profileId', 'profileIdOverride', 'estimateOnly', 'dryRun', 'inspectAll', 'publicOnly',
    'redactLog', 'includeSecrets', 'includeHiddenMystery', 'signal', 'sleep', 'target',
    'includeDesign', 'direction', 'prompt', 'note', 'force', 'scope', 'enableTicked',
    'providerOpts', 'apply', 'ignoreEpoch', 'allowNoMem', 'recordUndo', 'items',
    'chatEpoch', 'chatId', 'setupStep', 'source',
]);
const TOKEN_MAP_LIMIT = 128;
const _undoTokByBar = new Map();
const _amxTokByPanel = new Map();
let _instSeq = 0;
let _undoMapSeq = 0;
let _amxMapSeq = 0;
const nextPrefix = tag => `phx-${tag}${++_instSeq}`;

function putBounded(map, key, val, max = TOKEN_MAP_LIMIT) {
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    while (map.size > max) {
        const oldest = map.keys().next().value;
        map.delete(oldest);
    }
}

function safeShallowMerge(...objs) {
    const out = {};
    for (const o of objs) {
        if (!isPlain(o)) continue;
        for (const k of Object.keys(o)) {
            if (isSafeKey(k)) out[k] = o[k];
        }
    }
    return out;
}

function resolveUndoFn(api) {
    if (api && typeof api.undoProposal === 'function') return id => api.undoProposal(id);
    if (api && api.propose && typeof api.propose.undo === 'function') return id => api.propose.undo(id);
    return null;
}

function makeBinderAlive(host, api, outerAlive = null) {
    let destroyed = false;
    let wasConnected = !!(host && host.isConnected === true);
    const base = outerAlive || makeAlive(api);
    const isBaseAlive = () => !destroyed && base();
    const isAlive = () => {
        if (destroyed) return false;
        if (host && host.isConnected === true) wasConnected = true;
        else if (wasConnected && host && host.isConnected === false) return false;
        return base();
    };
    return { isAlive, isBaseAlive, markDestroyed: () => { destroyed = true; } };
}

/** Read SillyTavern Connection Manager profiles without importing `ui-budget.js`. */
export function listConnectionProfiles() {
    try {
        const c = stCtx();
        const list = c && c.extensionSettings && c.extensionSettings.connectionManager && c.extensionSettings.connectionManager.profiles;
        return Array.isArray(list) ? list.filter(p => p && typeof p === 'object' && p.id != null && String(p.id) !== '') : [];
    } catch (_e) { return []; }
}

/** True when a wrapped API object overrides a legacy method without overriding `propose`. */
export function hasOverriddenApiMethod(api, methodName) {
    if (!api || typeof api !== 'object' || !isSafeKey(methodName) || typeof api[methodName] !== 'function') return false;
    let base = null;
    let p = Object.getPrototypeOf(api);
    while (p && p !== Object.prototype) {
        if (hasOwn(p, 'propose')) {
            if (p.propose !== api.propose) break;
            base = p;
        }
        p = Object.getPrototypeOf(p);
    }
    if (!base || typeof base[methodName] !== 'function') return false;
    if (hasOwn(Object.prototype, methodName) && base[methodName] === Object.prototype[methodName]) return false;
    return api[methodName] !== base[methodName];
}

export function readMem(api) {
    return api && api.state && api.state.memory ? api.state.memory.mem : null;
}

export function readSettings(api) {
    try { return api && typeof api.S === 'function' ? api.S() : null; } catch (_e) { return null; }
}

export function makeAlive(api, extra = null) {
    const M = api && api.state ? api.state.memory : null;
    const m = M ? M.mem : null;
    const epoch = api && api.state ? api.state.chatEpoch : 0;
    return () => {
        if (extra && !extra()) return false;
        const curM = api && api.state ? api.state.memory : null;
        const curMem = curM ? curM.mem : null;
        const curEpoch = api && api.state ? api.state.chatEpoch : 0;
        return curMem === m && curEpoch === epoch;
    };
}

/** Scrub credentials strictly (for errors/stack-like text) and redact hidden-mystery/secret-name spoilers. */
export function safeErrorText(m, text, settings = null, { aboutIds = null } = {}) {
    if (text == null || text === '') return '';
    return safeText(m, scrubCredentials(String(text), settings), { aboutIds, includeSecretNames: true });
}

/** Scrub credentials in a prose-safe way (for labels/profile names/warnings/notes) and redact spoilers. */
export function safeProseText(m, text, settings = null, { aboutIds = null } = {}) {
    if (text == null || text === '') return '';
    return safeText(m, scrubProseCredentials(String(text), settings), { aboutIds, includeSecretNames: true });
}

/** Show a credential-scrubbed, spoiler-redacted, HTML-escaped toast. */
export function safeToast(level, msg, apiOrMem = null, { aboutIds = null, timeOut = undefined, isError = false } = {}) {
    if (typeof toastr === 'undefined' || !toastr || typeof toastr[level] !== 'function') return;
    const isApi = apiOrMem && typeof apiOrMem === 'object' && ('state' in apiOrMem || typeof apiOrMem.S === 'function');
    const m = isApi ? readMem(apiOrMem) : apiOrMem;
    const s = isApi ? readSettings(apiOrMem) : null;
    const clean = (level === 'error' || isError)
        ? safeErrorText(m, msg ?? '', s, { aboutIds })
        : safeProseText(m, msg ?? '', s, { aboutIds });
    const opts = timeOut != null ? { escapeHtml: true, timeOut } : { escapeHtml: true };
    toastr[level](clean, 'Phone Sim', opts);
}

/** Render a `computeTextDiff` / `api.conflictDiff` result (or `(before, after, opts)`) as escaped, spoiler-safe HTML. */
export function renderTextDiffHtml(diffOrBefore, afterOrOpts = undefined, maybeOpts = undefined) {
    let diff = null;
    let opts = {};
    let rawBefore = null;
    let rawAfter = null;
    if (isPlain(diffOrBefore) && Array.isArray(diffOrBefore.ops)) {
        diff = diffOrBefore;
        opts = isPlain(afterOrOpts) ? afterOrOpts : {};
        if (opts.rawBefore != null) rawBefore = String(opts.rawBefore);
        else if (opts.before != null) rawBefore = String(opts.before);
        if (opts.rawAfter != null) rawAfter = String(opts.rawAfter);
        else if (opts.after != null) rawAfter = String(opts.after);
    } else if (diffOrBefore == null && (afterOrOpts === undefined || (isPlain(afterOrOpts) && maybeOpts === undefined))) {
        return '';
    } else {
        opts = isPlain(maybeOpts) ? maybeOpts : {};
        rawBefore = String(diffOrBefore ?? '');
        rawAfter = String(afterOrOpts ?? '');
    }
    const m = opts.m || null;
    const spOpts = {
        aboutIds: opts.aboutIds || null,
        includeSecretNames: opts.includeSecretNames !== false,
        allowSecretCharId: opts.allowSecretCharId || '',
    };
    const redactedHtml = `<div class="phx-diff-text is-redacted" data-diff-redacted="1"><small class="phx-dim">${esc(REDACTED_TEXT)}</small></div>`;
    if (m && ((rawBefore !== null && hasTextSpoiler(m, rawBefore, spOpts)) || (rawAfter !== null && hasTextSpoiler(m, rawAfter, spOpts)))) {
        return redactedHtml;
    }
    if (!diff) diff = computeTextDiff(rawBefore, rawAfter, opts);
    const ops = Array.isArray(diff.ops) ? diff.ops : [];
    if (m) {
        const opsBefore = ops.filter(o => o && o.type !== 'add').map(o => o.text || '').join('');
        const opsAfter = ops.filter(o => o && o.type !== 'del').map(o => o.text || '').join('');
        const combined = ops.map(o => (o && o.text) || '').join('');
        const combinedSpaced = ops.map(o => (o && o.text) || '').join(' ');
        const samples = [opsBefore, opsAfter, combined];
        if (combinedSpaced !== combined) samples.push(combinedSpaced);
        if (diff.before != null) samples.push(String(diff.before));
        if (diff.after != null) samples.push(String(diff.after));
        if (samples.some(s => s && hasTextSpoiler(m, s, spOpts))) return redactedHtml;
    }
    const hasDelta = ops.some(o => o && (o.type === 'add' || o.type === 'del'));
    if (!ops.length || (!hasDelta && opts.emptyText !== false)) {
        return `<div class="phx-diff-text is-empty"><small class="phx-dim">${esc(opts.emptyText || '(no text change)')}</small></div>`;
    }
    const spans = ops.map(o => {
        if (!o) return '';
        const t = esc(String(o.text ?? ''));
        if (o.type === 'add') return `<ins class="phx-diff-add">${t}</ins>`;
        if (o.type === 'del') return `<del class="phx-diff-del">${t}</del>`;
        return `<span class="phx-diff-eq">${t}</span>`;
    }).join('');
    const meta = opts.showMeta !== false
        ? `<div class="phx-diff-meta"><span class="phx-diff-stat-add">+${esc(Number(diff.added) || 0)}</span> <span class="phx-diff-stat-del">−${esc(Number(diff.removed) || 0)}</span>${diff.truncated ? ' <small class="phx-warn">(diff truncated)</small>' : ''}</div>`
        : '';
    return `<div class="phx-diff-wrap">${meta}<div class="phx-diff-text">${spans}</div></div>`;
}

/** Render source picker checkboxes with availability, item count, and per-source token count. */
export function renderSourcePickerHtml(sources, selectedIds, { prefix = 'phx-src', disabled = false, loading = false } = {}) {
    const byId = new Map();
    for (const row of Array.isArray(sources) ? sources : []) {
        if (row && row.id) byId.set(row.id, row);
    }
    const selSet = selectedIds instanceof Set ? selectedIds : (Array.isArray(selectedIds) ? new Set(selectedIds) : null);
    const items = PROPOSE_SOURCES.map(def => {
        const row = byId.get(def.id);
        const avail = row ? !!row.available : false;
        const checked = selSet ? selSet.has(def.id) : !!(row && row.selected);
        const count = row && Number.isFinite(Number(row.count)) ? Number(row.count) : 0;
        const toks = row && Number.isFinite(Number(row.tokens)) ? Number(row.tokens) : 0;
        const id = `${prefix}-${def.id}`;
        const metaBits = [];
        if (!row && loading) metaBits.push('…');
        else if (!avail) metaBits.push('empty');
        else {
            if (count > 0) metaBits.push(`${count} item${count === 1 ? '' : 's'}`);
            metaBits.push(`~${formatTokens(toks)} tok`);
        }
        if (row && row.redacted) metaBits.push('🔒');
        return `<label class="checkbox_label phx-prop-src${avail ? '' : ' is-empty'}" for="${esc(id)}" title="${esc(def.desc)}">
          <input type="checkbox" id="${esc(id)}" data-prop-src="${esc(def.id)}" ${checked ? 'checked' : ''} ${disabled || (row && !avail) ? 'disabled' : ''}>
          <span class="phx-prop-src-name">${esc(row?.label || def.label)}</span>
          <small class="phx-dim phx-prop-src-meta">${esc(metaBits.join(' · '))}</small>
        </label>`;
    }).join('');
    return `<div class="phx-prop-sources" data-prop-src-grid>${items}</div>`;
}

/** Render a live 0-call token/cost/tier/context estimate bar. */
export function renderEstimateHtml(est, { loading = false, error = '', note = '', m = null, settings = null, aboutIds = null } = {}) {
    if (error) return `<div class="phx-prop-est is-err"><small class="phx-warn">⚠ ${esc(safeErrorText(m, error, settings, { aboutIds }))}</small></div>`;
    if (note) return `<div class="phx-prop-est"><small class="phx-dim">${esc(safeProseText(m, note, settings, { aboutIds }))}</small></div>`;
    if (!est) return `<div class="phx-prop-est"><small class="phx-dim">${loading ? '⏳ Estimating tokens (0 AI calls)…' : 'Estimate unavailable.'}</small></div>`;
    const inT = Number(est.inputTokens) || 0;
    const outT = Number(est.outputTokens) || 0;
    const totT = Number(est.totalTokens) || (inT + outT);
    const calls = Math.max(1, Number(est.calls) || 1);
    const tierKey = String(est.tier || '');
    const tierLbl = (hasOwn(TIER_META, tierKey) && TIER_META[tierKey].label) || tierKey;
    const prof = String(est.profile || est.source || '').trim();
    const costStr = formatCost(est.cost);
    const costBadge = est.isFree
        ? '<span class="phx-badge phx-badge-act" data-prop-est-cost>$0 free</span>'
        : (costStr ? `<span class="phx-badge phx-badge-est" data-prop-est-cost>≈${esc(costStr)}</span>` : '');
    const callBadge = calls > 1
        ? `<span class="phx-badge phx-badge-app" data-prop-est-calls>${esc(calls)} AI calls</span>`
        : '<span class="phx-badge phx-badge-est" data-prop-est-calls>1 call</span>';
    const warnText = est.warning || (est.overContext ? 'Prompt exceeds the configured context limit and may be trimmed.' : '');
    return `<div class="phx-prop-est${est.overContext ? ' is-over' : ''}" data-prop-est-box>
      <div class="phx-row">
        <span class="phx-est" data-prop-est-tok>~${esc(formatTokens(inT))} in · ~${esc(formatTokens(outT))} out · <b>~${esc(formatTokens(totT))} total</b></span>
        ${callBadge}
        ${tierLbl ? `<span class="phx-badge phx-badge-est" data-prop-est-tier>${esc(safeProseText(m, tierLbl, settings, { aboutIds }))}</span>` : ''}
        ${prof ? `<small class="phx-dim" data-prop-est-profile>${esc(safeProseText(m, prof, settings, { aboutIds }))}</small>` : ''}
        ${costBadge}
        ${loading ? '<small class="phx-dim">⏳</small>' : '<small class="phx-dim">0 AI calls yet</small>'}
      </div>
      ${(est.overContext || warnText) ? `<div class="phx-prop-warn" data-prop-overctx><small class="phx-warn">⚠ ${esc(safeProseText(m, warnText, settings, { aboutIds }))}</small></div>` : ''}
    </div>`;
}

/** Render a compact status line for `api.cardThemeInfo()`. */
export function renderCardThemeInfoHtml(info, { m = null, settings = null, aboutIds = null } = {}) {
    if (!info || typeof info !== 'object') return '';
    const kindLbl = info.kind === 'group' ? 'group' : 'card';
    if (!info.available) {
        return `<small class="phx-dim" data-card-theme-info="unavailable">Card/group theme unavailable (open a character card or group chat to save per-card).</small>`;
    }
    if (info.unsupportedSchema) {
        const msg = safeErrorText(m, info.error || `Saved ${kindLbl} theme uses an unsupported schema version.`, settings, { aboutIds });
        return `<span class="phx-badge phx-badge-warn" data-card-theme-info="unsupported" title="${esc(msg)}">⚠ ${esc(kindLbl)} theme unsupported schema</span>`;
    }
    if (info.corrupt || info.error) {
        const msg = safeErrorText(m, info.error || `Saved ${kindLbl} theme file is corrupt or unreadable.`, settings, { aboutIds });
        const tag = info.corrupt ? 'corrupt' : 'error';
        return `<span class="phx-badge phx-badge-warn" data-card-theme-info="${tag}" title="${esc(msg)}">⚠ ${esc(kindLbl)} theme ${tag}</span>`;
    }
    if (info.hasTheme) {
        const n = Number(info.appSkinCount) || 0;
        const lbl = safeProseText(m, info.label || kindLbl, settings, { aboutIds });
        return `<span class="phx-badge phx-badge-act" data-card-theme-info="loaded">🎴 ${esc(lbl)} theme loaded${n ? ` (${esc(n)} app${n === 1 ? '' : 's'})` : ''}</span>`;
    }
    return `<small class="phx-dim" data-card-theme-info="empty">No saved ${esc(kindLbl)} theme yet.</small>`;
}

/** Render a `This chat` vs `This card`/`This group` target selector. */
export function renderThemeTargetHtml(info, target = 'chat', { id = 'phx-theme-target', attr = 'data-prop-target', m = null, settings = null, aboutIds = null, label = 'Save theme to' } = {}) {
    const avail = !!(info && info.available);
    const kindLbl = info && info.kind === 'group' ? 'This group' : 'This card';
    const cur = (target === 'card' && avail) ? 'card' : 'chat';
    const rawAttr = String(attr || '').trim();
    const safeAttr = SAFE_DATA_ATTR_RE.test(rawAttr) ? rawAttr : 'data-prop-target';
    return `<div class="phx-fld">
      <div class="phx-fld-head"><label for="${esc(id)}">${esc(label)}</label>${tip('This chat saves inside the current chat only. This card/group writes a shared theme file reused across chats for that card or group.')}</div>
      <div class="phx-row">
        <select class="text_pole" id="${esc(id)}" ${safeAttr} data-no-assist="1" style="max-width:220px">
          <option value="chat" ${cur === 'chat' ? 'selected' : ''}>This chat</option>
          <option value="card" ${cur === 'card' ? 'selected' : ''} ${avail ? '' : 'disabled'}>${esc(kindLbl)}${avail ? '' : ' (unavailable)'}</option>
        </select>
        ${renderCardThemeInfoHtml(info, { m, settings, aboutIds })}
      </div>
    </div>`;
}

function readThemeProvider(api) {
    return (api && typeof api.getThemeProposeProvider === 'function' ? api.getThemeProposeProvider() : null) || getThemeProposeProvider();
}

/** Return allowlisted, non-reserved config fields declared by the active theme-propose provider. */
export function allowedThemeProviderFields(api) {
    const out = new Map();
    const prov = readThemeProvider(api);
    if (!prov || typeof prov !== 'object') return out;
    const fields = Array.isArray(prov.fields) ? prov.fields : (Array.isArray(prov.configFields) ? prov.configFields : []);
    for (const f of fields) {
        if (isPlain(f) && isSafeKey(f.key) && !RESERVED_PROVIDER_OPT_KEYS.has(f.key)) out.set(f.key, f);
    }
    return out;
}

/** Clone and filter `raw` provider options to declared, non-reserved theme-provider field keys. */
export function sanitizeThemeProviderOpts(api, raw) {
    if (!isPlain(raw)) return {};
    const allowed = allowedThemeProviderFields(api);
    const out = {};
    for (const [k, f] of allowed.entries()) {
        if (!hasOwn(raw, k)) continue;
        const v = cloneClean(raw[k]);
        if (v === undefined) continue;
        out[k] = f.type === 'boolean' ? !!v : v;
    }
    return out;
}

export function renderThemeProviderNoteHtml(api, providerOpts = {}, { prefix = 'phx-tp', aboutIds = null } = {}) {
    const prov = readThemeProvider(api);
    if (!prov) return '';
    const m = readMem(api);
    const s = readSettings(api);
    const name = safeProseText(m, prov.label || prov.name || 'Theme extension', s, { aboutIds });
    const fields = [...allowedThemeProviderFields(api).values()];
    const fHtml = fields.map((f, i) => {
        const id = `${prefix}-${i}`;
        const val = hasOwn(providerOpts, f.key) ? providerOpts[f.key] : f.default;
        const lbl = esc(safeProseText(m, f.label || f.key, s, { aboutIds }));
        if (f.type === 'boolean') {
            return `<label class="checkbox_label" for="${esc(id)}"><input type="checkbox" id="${esc(id)}" data-prop-tp="${esc(f.key)}" ${val ? 'checked' : ''}> ${lbl}</label>`;
        }
        if (f.type === 'select' && Array.isArray(f.options)) {
            return `<div class="phx-fld"><div class="phx-fld-head"><label for="${esc(id)}">${lbl}</label></div><select class="text_pole" id="${esc(id)}" data-prop-tp="${esc(f.key)}" data-no-assist="1">${f.options.map(o => {
                const ov = Array.isArray(o) ? o[0] : (isPlain(o) ? o.value : o);
                const ol = Array.isArray(o) ? o[1] : (isPlain(o) ? o.label : o);
                return `<option value="${esc(ov)}" ${String(val ?? '') === String(ov) ? 'selected' : ''}>${esc(safeProseText(m, ol, s))}</option>`;
            }).join('')}</select></div>`;
        }
        return `<div class="phx-fld"><div class="phx-fld-head"><label for="${esc(id)}">${lbl}</label></div><input class="text_pole" type="text" id="${esc(id)}" data-prop-tp="${esc(f.key)}" data-no-assist="1" value="${esc(val ?? '')}"></div>`;
    }).join('');
    return `<div class="phx-note phx-prop-tp" data-prop-theme-provider><small>🎨 <b>${esc(name)}</b> hook active — extra theme fields will be proposed alongside app names.</small>${fHtml ? `<div class="phx-grid2" style="margin-top:6px">${fHtml}</div>` : ''}</div>`;
}

/* ------------------------------------------------------------------ Undo strip / menu */

function readUndoList(api) {
    try {
        if (api && typeof api.proposalUndoList === 'function') return api.proposalUndoList() || [];
        if (api && api.propose && typeof api.propose.undoList === 'function') return api.propose.undoList() || [];
    } catch (_e) { /* */ }
    return [];
}

/** Render a compact `↶ Undo AI` / `Recent AI changes` menu when undo entries exist. */
export function renderUndoBarHtml(api, { dkey = 'prop-undo', compact = false, limit = 8, showEmpty = false, label = '', aboutIds = null } = {}) {
    const list = readUndoList(api);
    if (!list.length && !showEmpty) return '';
    if (!list.length) return '<div class="phx-undo-bar is-empty" data-undo-bar><small class="phx-dim">No recent AI changes to undo.</small></div>';
    const m = readMem(api);
    const s = readSettings(api);
    const shown = list.slice(0, Math.max(1, limit));
    const head = label || (compact ? `↶ Undo AI (${list.length})` : `↶ Recent AI changes (${list.length})`);
    const mapId = `ub${++_undoMapSeq}`;
    const tokMap = new Map();
    const rows = shown.map((e, i) => {
        if (!e || typeof e !== 'object') return '';
        const eAbout = [...new Set([...(Array.isArray(aboutIds) ? aboutIds : []), ...metaAboutIds(m, e.meta)])];
        const lbl = safeProseText(m, e.label || e.kind || 'AI change', s, { aboutIds: eAbout });
        const rawId = e.id != null ? String(e.id) : '';
        const tok = rawId ? `__ut_${i + 1}` : '';
        if (tok) tokMap.set(tok, rawId);
        return `<div class="phx-undo-row"><span class="phx-undo-lbl">${esc(lbl)}</span><button type="button" class="menu_button phx-mini" data-prop-undo="${esc(tok)}"${tok ? '' : ' disabled'}>↶ Undo</button></div>`;
    }).join('');
    putBounded(_undoTokByBar, mapId, tokMap);
    return `<details class="phx-undo-bar${compact ? ' is-compact' : ''}" data-undo-bar data-undo-map="${esc(mapId)}" data-dkey="${esc(dkey)}"><summary class="menu_button phx-mini phx-undo-sum">${esc(head)}</summary><div class="phx-undo-menu">${rows}</div></details>`;
}

/** Bind click handling for `[data-prop-undo]` buttons inside `host`. Returns a cleanup function. */
export function bindUndoBar(host, api, { alive = null, beforeUndo = null, onUndo = null, aboutIds = null } = {}) {
    if (!host || typeof host.addEventListener !== 'function') return () => {};
    if (host._phxUndoCleanup) { try { host._phxUndoCleanup(); } catch (_e) { /* */ } }
    const { isAlive, markDestroyed } = makeBinderAlive(host, api, alive);
    const getAbout = entry => {
        const base = typeof aboutIds === 'function' ? aboutIds() : aboutIds;
        return [...new Set([...(Array.isArray(base) ? base : []), ...metaAboutIds(readMem(api), entry && entry.meta)])];
    };
    const onClick = async ev => {
        const t = ev && ev.target;
        const btn = t && typeof t.closest === 'function' ? t.closest('[data-prop-undo]') : null;
        if (!btn || btn.disabled) return;
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        const clickAlive = makeAlive(api, isAlive);
        if (!clickAlive()) return;
        const undoFn = resolveUndoFn(api);
        if (!undoFn) return;
        const tok = String(btn.dataset.propUndo || '').trim();
        const bar = btn.closest('[data-undo-map]');
        const mapId = bar && bar.dataset ? String(bar.dataset.undoMap || '') : '';
        const tokMap = mapId ? _undoTokByBar.get(mapId) : null;
        const id = (tok && tokMap && tokMap.has(tok)) ? tokMap.get(tok) : '';
        if (!id) return;
        const entry = readUndoList(api).find(e => e && String(e.id) === id) || { id };
        const eAbout = getAbout(entry);
        btn.disabled = true;
        try {
            if (typeof beforeUndo === 'function') {
                const proceed = await beforeUndo(entry);
                if (!clickAlive() || proceed === false) return;
            }
            const res = await undoFn(id);
            if (!clickAlive()) return;
            if (res && res.ok) {
                safeToast('info', `Undid: ${res.label || 'AI change'}.`, api, { aboutIds: eAbout, timeOut: 2500 });
                if (typeof onUndo === 'function') await onUndo(res);
            } else if (res && !res.aborted && !res.cancelled) {
                safeToast('warning', res.error || 'Could not undo that change.', api, { aboutIds: eAbout, isError: true });
            }
        } catch (err) {
            if (clickAlive() && !isProposalAbort(err)) safeToast('error', (err && err.message) || err, api, { aboutIds: eAbout });
        } finally {
            if (isAlive()) btn.disabled = false;
        }
    };
    host.addEventListener('click', onClick);
    const cleanup = () => {
        markDestroyed();
        if (typeof host.removeEventListener === 'function') host.removeEventListener('click', onClick);
        if (host._phxUndoCleanup === cleanup) host._phxUndoCleanup = null;
    };
    host._phxUndoCleanup = cleanup;
    return cleanup;
}

/* ------------------------------------------------------------------ Review panel */

function buildReviewContext(state, api) {
    const m = readMem(api);
    const p = state.proposal;
    const aboutIds = proposalAboutIds(m, p, state.extraAboutIds);
    return createFieldContext(api, {
        prefix: state.prefix,
        dkeyPrefix: state.dkeyPrefix,
        aboutIds,
        proposalKind: p && p.kind ? p.kind : '',
        proposalMeta: p && isPlain(p.meta) ? p.meta : null,
    });
}

/** Rebuild a cached review state's field context (people/catalogs/aboutIds/token maps) against current memory. */
export function refreshReviewContext(state, api) {
    if (!state) return;
    state.ctx = buildReviewContext(state, api);
}

function reviewAboutIds(state, m) {
    const pMeta = state.proposal && isPlain(state.proposal.meta) ? state.proposal.meta : null;
    const ids = [...(state.ctx ? state.ctx.baseAbout : [])];
    for (const d of state.drafts) ids.push(...itemAboutIds(m, d, pMeta));
    return [...new Set(ids)];
}

export function isCadenceItem(item) {
    return !!(item && item.type === 'appActivity' && ((isPlain(item.meta) && item.meta.kind === 'cadence') || (isPlain(item.proposed) && hasOwn(item.proposed, 'space'))));
}

function isStarterOffItem(draft) {
    if (!draft || !isPlain(draft.proposed)) return false;
    if (draft.type === 'feed') return !draft.proposed.enabled || draft.proposed.mode === 'off';
    if (draft.type === 'rule' || draft.type === 'event' || draft.type === 'arc' || isCadenceItem(draft)) {
        return !draft.proposed.enabled;
    }
    return false;
}

function isSealedApplyBlocked(state) {
    if (!state || !state.sealedConsumed) return false;
    if (!(state.consumedSealedIdxs instanceof Set) || !state.consumedSealedIdxs.size) return true;
    return state.drafts.some((d, i) => d && d.checked && !d.disabled && state.consumedSealedIdxs.has(i));
}

export function createReviewState(proposal, api, opts = {}) {
    const norm = isPlain(proposal) && Array.isArray(proposal.items) ? proposal : normalizeProposal(isPlain(proposal) ? proposal : {});
    const prefix = opts.prefix || nextPrefix('pr');
    const dkeyPrefix = opts.dkeyPrefix || prefix;
    const origItems = (norm.items || []).filter(isPlain);
    const drafts = origItems.map(it => cloneDraftItem(it));
    const state = {
        proposal: norm,
        origItems,
        drafts,
        extraAboutIds: Array.isArray(opts.aboutIds) ? opts.aboutIds.slice() : [],
        ctx: null,
        prefix,
        dkeyPrefix,
        busy: false,
        busyMode: '',
        lastUndoId: '',
        lastApply: null,
        lastAppliedCount: 0,
        applied: false,
        undone: false,
        sealedConsumed: false,
        consumedSealedIdxs: new Set(),
        enableTicked: !!opts.enableTicked,
        showEnableTicked: opts.showEnableTicked != null ? !!opts.showEnableTicked : ENABLE_TICKED_KINDS.has(norm.kind),
        target: opts.target || norm.target || 'chat',
        showTarget: !!opts.showTarget,
        canRerun: !!opts.canRerun,
        canConfigure: !!opts.canConfigure,
        showUndoBar: opts.showUndoBar !== false,
        applyLabel: opts.applyLabel || 'Apply ticked',
        starterNote: opts.starterNote || '',
    };
    state.ctx = buildReviewContext(state, api);
    return state;
}

function summarizeSealedMystery(draft, val, m, about) {
    if (!isPlain(val)) return SEALED_PLACEHOLDER;
    const y = isPlain(val.mystery) ? val.mystery : val;
    const pub = {
        name: typeof val.name === 'string' ? val.name : '',
        mystery: {
            hideFromMe: true,
            hints: typeof y.hints === 'string' ? y.hints : '',
            voice: typeof y.voice === 'string' ? y.voice : '',
        },
    };
    const spOpts = { aboutIds: about, includeSecretNames: true };
    if (hasValueSpoiler(m, pub, spOpts)) return REDACTED_TEXT;
    const stub = { type: 'mystery', meta: { sealed: true, hideFromMe: true } };
    return safeText(m, summarizeValue(stub, pub), spOpts);
}

function itemDiffHtml(draft, idx, ctx) {
    const m = ctx.m;
    const about = [...new Set([...ctx.baseAbout, ...itemAboutIds(m, draft, ctx.proposalMeta)])];
    const allowSecId = allowedSecretCharId(m, draft, ctx.proposalMeta);
    const spOpts = { aboutIds: about, includeSecretNames: true, allowSecretCharId: allowSecId };
    const sealed = isItemSealed(draft);
    const hasNow = draft.now !== null && draft.now !== undefined && draft.now !== '';
    let nowRaw = '';
    let propRaw = '';
    let nowText = '';
    let propText = '';

    if (sealed) {
        nowText = hasNow ? SEALED_PLACEHOLDER : '';
        propText = draft.type === 'mystery'
            ? summarizeSealedMystery(draft, draft.proposed, m, about)
            : SEALED_PLACEHOLDER;
    } else {
        if (hasNow) {
            if (draft.redacted || hasValueSpoiler(m, draft.now, spOpts)) {
                nowText = REDACTED_TEXT;
            } else {
                nowRaw = summarizeValue(draft, maskHiddenIdsForSummary(m, draft, draft.now));
                nowText = safeText(m, nowRaw, spOpts);
            }
        }
        if (draft.redacted && draft.type !== 'mystery' && draft.proposed !== SEALED_PLACEHOLDER) {
            propText = (draft.proposed == null || draft.proposed === '') ? '' : REDACTED_TEXT;
        } else if (hasValueSpoiler(m, draft.proposed, spOpts)) {
            propText = REDACTED_TEXT;
        } else {
            propRaw = summarizeValue(draft, maskHiddenIdsForSummary(m, draft, draft.proposed));
            propText = propRaw === SEALED_PLACEHOLDER ? SEALED_PLACEHOLDER : safeText(m, propRaw, spOpts);
        }
    }

    const changed = hasItemChanged(draft);
    const isThemePalette = draft.type === 'text' && isPlain(draft.meta) && !!draft.meta.themeProvider
        && typeof draft.meta.themePath === 'string' && draft.meta.themePath.startsWith('palette.');
    const isTextLike = (draft.type === 'text' && !isThemePalette) || draft.type === 'textarea' || (draft.type === 'work' && typeof draft.proposed === 'string');
    const longDiff = (nowText.length > 60 || propText.length > 60) && (typeof draft.now === 'string' || typeof draft.proposed === 'string' || isTextLike);
    let diffBlock = '';
    if (!sealed && !draft.redacted && changed && (isTextLike || longDiff) && (nowText || propText) && nowText !== REDACTED_TEXT && propText !== REDACTED_TEXT) {
        const bStr = typeof draft.now === 'string' ? draft.now : nowRaw;
        const aStr = typeof draft.proposed === 'string' ? draft.proposed : propRaw;
        const dHtml = renderTextDiffHtml(bStr, aStr, { m, aboutIds: about, includeSecretNames: true, allowSecretCharId: allowSecId });
        if ((bStr.length + aStr.length) > 280) {
            diffBlock = `<details class="phx-prop-diffdet" data-dkey="${esc(ctx.dkeyPrefix)}-${idx}-diff"><summary><small>View text diff</small></summary>${dHtml}</details>`;
        } else {
            diffBlock = dHtml;
        }
    }
    return `<div class="phx-prop-nowrow">
      <span class="phx-prop-now"><b>Now:</b> ${esc(nowText || '(empty)')}</span>
      <span class="phx-prop-arrow">→</span>
      <span class="phx-prop-next"><b>Proposed:</b> ${esc(propText || '(empty)')}</span>
    </div>${diffBlock}`;
}

function renderItemBadgesHtml(draft, idx) {
    const changed = hasItemChanged(draft);
    const sealed = isItemSealed(draft);
    const isStarterOff = isStarterOffItem(draft);
    return `<span class="phx-badge ${changed ? 'phx-badge-app' : 'phx-badge-est'}" data-prop-chg="${idx}">${changed ? 'changed' : 'unchanged'}</span>`
        + (draft.guess ? '<span class="phx-badge phx-badge-warn" data-prop-guess>(a guess)</span>' : '')
        + (sealed ? '<span class="phx-badge phx-prop-sealed">🔒 sealed</span>' : '')
        + (isStarterOff ? '<span class="phx-badge phx-badge-est" data-prop-off>OFF</span>' : '')
        + (draft.disabled ? '<span class="phx-badge phx-badge-est">read-only</span>' : '');
}

function renderItemCard(draft, idx, state, settings = null) {
    const ctx = state.ctx;
    const m = ctx.m;
    const about = [...new Set([...ctx.baseAbout, ...itemAboutIds(m, draft, ctx.proposalMeta)])];
    const changed = hasItemChanged(draft);
    const lbl = safeProseText(m, draft.label || draft.key || `Item ${idx + 1}`, settings, { aboutIds: about });
    const reason = draft.reason ? safeProseText(m, draft.reason, settings, { aboutIds: about }) : '';
    const leak = draft.meta && draft.meta.leakWarning ? safeProseText(m, draft.meta.leakWarning, settings, { aboutIds: about }) : '';
    const chkId = `${state.prefix}-chk-${idx}`;
    return `<div class="phx-prop-item${changed ? ' is-changed' : ' is-same'}${draft.checked ? ' is-checked' : ''}${draft.disabled ? ' is-disabled' : ''}" data-pi="${idx}">
      <div class="phx-prop-ihead">
        <label class="checkbox_label phx-prop-ilbl" for="${esc(chkId)}">
          <input type="checkbox" id="${esc(chkId)}" data-prop-chk="${idx}" ${draft.checked && !draft.disabled ? 'checked' : ''} ${draft.disabled ? 'disabled' : ''}>
          <b>${esc(lbl)}</b>
        </label>
        <span class="phx-prop-badges" data-prop-badges="${idx}">${renderItemBadgesHtml(draft, idx)}</span>
      </div>
      ${leak ? `<div class="phx-prop-leak" data-prop-leak="1">⚠ <b>Possible leak:</b> ${esc(leak)}</div>` : ''}
      ${reason ? `<div class="phx-prop-reason"><small class="phx-dim">${esc(reason)}</small></div>` : ''}
      <div class="phx-prop-diff" data-prop-diff="${idx}">${itemDiffHtml(draft, idx, ctx)}</div>
      <div class="phx-prop-body" data-prop-body="${idx}">${renderProposalField(draft, idx, ctx)}</div>
    </div>`;
}

function countTicked(state) {
    return state.drafts.filter(d => d && d.checked && !d.disabled).length;
}

/** Render the Phase B typed proposal review HTML. Pass `opts.state` (from `createReviewState`) to share state with `bindProposalReview`. */
export function renderProposalReview(proposal, api, opts = {}) {
    const state = opts.state || createReviewState(proposal, api, opts);
    resetFieldContextTokens(state.ctx);
    const m = state.ctx.m;
    const s = readSettings(api);
    const p = state.proposal;
    const pAbout = reviewAboutIds(state, m);
    const ticked = countTicked(state);
    const total = state.drafts.length;
    const sealedBlocked = isSealedApplyBlocked(state);
    const why = p.why ? safeProseText(m, p.why, s, { aboutIds: pAbout }) : '';
    const warns = (Array.isArray(p.warnings) ? p.warnings : []).map(w => safeProseText(m, w, s, { aboutIds: pAbout })).filter(Boolean);

    const groups = new Map();
    state.drafts.forEach((d, i) => {
        const gAbout = [...new Set([...state.ctx.baseAbout, ...itemAboutIds(m, d, state.ctx.proposalMeta)])];
        const g = d.group ? safeProseText(m, d.group, s, { aboutIds: gAbout }) : '';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push([d, i]);
    });
    const listHtml = total
        ? [...groups.entries()].map(([g, rows]) => `${g ? `<h4 class="phx-prop-group">${esc(g)} <small>(${rows.length})</small></h4>` : ''}${rows.map(([d, i]) => renderItemCard(d, i, state, s)).join('')}`).join('')
        : '<div class="phx-note"><small>No proposal items were returned. Try adjusting your sources or direction and re-running.</small></div>';

    const enId = `${state.prefix}-en`;
    const enableHtml = state.showEnableTicked
        ? `<label class="checkbox_label" for="${esc(enId)}"><input type="checkbox" id="${esc(enId)}" data-prop-enable ${state.enableTicked ? 'checked' : ''}> Enable ticked starters on apply</label>`
        : '';
    let cardInfo = null;
    if (state.showTarget && api) {
        try {
            cardInfo = typeof api.cardThemeInfo === 'function'
                ? (api.cardThemeInfo() || null)
                : (typeof api.getThemeModel === 'function' ? (api.getThemeModel('')?.cardInfo || null) : null);
        } catch (_e) { cardInfo = null; }
    }
    const targetHtml = state.showTarget
        ? renderThemeTargetHtml(cardInfo, state.target, { id: `${state.prefix}-tgt`, attr: 'data-prop-rev-target', m, settings: s, aboutIds: pAbout })
        : '';
    const undoBtn = state.lastUndoId
        ? `<button type="button" class="menu_button phx-mini" data-prop-act="undo-last"${state.busy ? ' disabled' : ''}>↶ Undo</button>`
        : '';
    const undoBar = state.showUndoBar ? `<div data-prop-undobar>${renderUndoBarHtml(api, { dkey: `${state.dkeyPrefix}-undo`, aboutIds: pAbout })}</div>` : '';
    const sealedNote = state.sealedConsumed
        ? `<div class="phx-note phx-prop-sealed-consumed" data-prop-sealed-consumed><small>🔒 ${state.undone ? 'This sealed mystery was undone and its one-time sealed token was already consumed, so it cannot be re-applied. Click <b>Re-run</b> to generate a new sealed proposal.' : 'This proposal’s one-time sealed token has been consumed and cannot be re-applied. Click <b>Re-run</b> to generate a new sealed proposal.'}</small></div>`
        : '';
    const appliedN = state.lastApply && state.lastApply.ok ? (state.lastApply.appliedCount ?? state.lastAppliedCount ?? 0) : 0;
    const statusHtml = (state.lastApply && state.lastApply.ok && !state.undone)
        ? `<small class="phx-ok">✓ Applied ${esc(appliedN)} item${appliedN === 1 ? '' : 's'}.</small>`
        : (state.undone ? '<small class="phx-dim">↶ Last change undone.</small>' : '');

    return `<div class="phx-prop-review" data-prop-review>
      ${why ? `<div class="phx-note phx-prop-why"><small>${esc(why)}</small></div>` : ''}
      ${state.starterNote ? `<div class="phx-note"><small>${esc(state.starterNote)}</small></div>` : ''}
      ${sealedNote}
      ${warns.length ? `<div class="phx-prop-warn" data-prop-warnings>${warns.map(w => `<div><small class="phx-warn">⚠ ${esc(w)}</small></div>`).join('')}</div>` : ''}
      ${targetHtml}
      <div class="phx-row phx-prop-toolbar">
        <button type="button" class="menu_button phx-mini" data-prop-act="all"${state.busy || !total ? ' disabled' : ''}>Select all</button>
        <button type="button" class="menu_button phx-mini" data-prop-act="changed"${state.busy || !total ? ' disabled' : ''}>Changed only</button>
        <button type="button" class="menu_button phx-mini" data-prop-act="clear"${state.busy || !total ? ' disabled' : ''}>Clear</button>
        <span style="flex:1"></span>
        ${state.canConfigure ? `<button type="button" class="menu_button phx-mini" data-prop-act="config"${state.busy ? ' disabled' : ''}>⚙ Configure</button>` : ''}
        ${state.canRerun ? `<button type="button" class="menu_button phx-mini" data-prop-act="rerun"${state.busy ? ' disabled' : ''}>↻ Re-run</button>` : ''}
        <button type="button" class="menu_button phx-prop-apply" data-prop-act="apply"${state.busy || !ticked || sealedBlocked ? ' disabled' : ''}>${esc(state.applyLabel)} (${ticked})</button>
        ${undoBtn}
      </div>
      ${enableHtml ? `<div class="phx-row">${enableHtml}</div>` : ''}
      <div class="phx-prop-status" data-prop-status>${statusHtml}</div>
      <div class="phx-prop-items">${listHtml}</div>
      ${undoBar}
    </div>`;
}

/** Bind interactions for a rendered proposal review inside `host`. Returns `{ state, applyTicked, getSelectedItems, destroy }`. */
export function bindProposalReview(host, api, proposalOrState, opts = {}) {
    if (host && host._phxRevCleanup) { try { host._phxRevCleanup(); } catch (_e) { /* */ } }
    const isState = isPlain(proposalOrState) && Array.isArray(proposalOrState.drafts) && proposalOrState.ctx;
    const state = isState ? proposalOrState : createReviewState(proposalOrState, api, opts);
    if (!host.querySelector || !host.querySelector('[data-prop-review]') || !isState) {
        host.innerHTML = renderProposalReview(state.proposal, api, Object.assign({}, opts, { state }));
    }
    const { isAlive, isBaseAlive, markDestroyed } = makeBinderAlive(host, api, opts.alive || null);
    const openMap = opts.openMap || null;
    const revAbout = () => reviewAboutIds(state, readMem(api));
    const readOpen = (store, k) => {
        if (!store || !k) return undefined;
        if (store instanceof Map) return store.has(k) ? store.get(k) : undefined;
        return isSafeKey(k) && hasOwn(store, k) ? store[k] : undefined;
    };
    const snapshotOpen = container => {
        const snap = new Map();
        if (!container || typeof container.querySelectorAll !== 'function') return snap;
        for (const det of container.querySelectorAll('details[data-dkey]')) {
            const k = det.dataset && det.dataset.dkey;
            if (k) snap.set(k, !!det.open);
        }
        return snap;
    };
    const applyOpen = (container, fallbackSnap = null) => {
        if (!container || typeof container.querySelectorAll !== 'function') return;
        for (const det of container.querySelectorAll('details[data-dkey]')) {
            const k = det.dataset && det.dataset.dkey;
            if (!k) continue;
            const saved = readOpen(openMap, k);
            if (saved !== undefined) det.open = !!saved;
            else if (fallbackSnap && fallbackSnap.has(k)) det.open = !!fallbackSnap.get(k);
        }
    };

    const getSelectedEntries = () => {
        const out = [];
        state.drafts.forEach((d, i) => {
            if (d && d.checked && !d.disabled) out.push({ idx: i, item: prepareItemForApply(d, state.origItems[i]) });
        });
        return out;
    };
    const getSelectedItems = () => getSelectedEntries().map(x => x.item);

    const syncControls = () => {
        const n = countTicked(state);
        const sealedBlocked = isSealedApplyBlocked(state);
        const applyBtn = host.querySelector('[data-prop-act="apply"]');
        if (applyBtn) {
            applyBtn.disabled = state.busy || n === 0 || sealedBlocked;
            applyBtn.textContent = (state.busy && state.busyMode === 'apply') ? '⏳ Applying…' : `${state.applyLabel} (${n})`;
        }
        for (const el of host.querySelectorAll('[data-prop-act]')) {
            const a = el.dataset.propAct;
            if (a === 'apply') continue;
            if (a === 'all' || a === 'changed' || a === 'clear') el.disabled = state.busy || !state.drafts.length;
            else el.disabled = state.busy;
        }
    };
    const setStatus = (html) => {
        const s = host.querySelector('[data-prop-status]');
        if (s) s.innerHTML = html;
    };
    const refreshUndoSlot = () => {
        const slot = host.querySelector('[data-prop-undobar]');
        if (slot) slot.innerHTML = renderUndoBarHtml(api, { dkey: `${state.dkeyPrefix}-undo`, aboutIds: revAbout() });
    };
    const refreshItemMeta = (idx) => {
        const d = state.drafts[idx];
        if (!d) return;
        const chg = hasItemChanged(d);
        const card = host.querySelector(`[data-pi="${idx}"]`);
        if (card && card.classList) {
            card.classList.toggle('is-changed', chg);
            card.classList.toggle('is-same', !chg);
            card.classList.toggle('is-checked', !!d.checked);
        }
        const badges = host.querySelector(`[data-prop-badges="${idx}"]`);
        if (badges) {
            badges.innerHTML = renderItemBadgesHtml(d, idx);
        } else {
            const badge = host.querySelector(`[data-prop-chg="${idx}"]`);
            if (badge) {
                badge.textContent = chg ? 'changed' : 'unchanged';
                if (badge.classList) {
                    badge.classList.toggle('phx-badge-app', chg);
                    badge.classList.toggle('phx-badge-est', !chg);
                }
            }
        }
        const diffEl = host.querySelector(`[data-prop-diff="${idx}"]`);
        if (diffEl) {
            const prevOpen = snapshotOpen(diffEl);
            diffEl.innerHTML = itemDiffHtml(d, idx, state.ctx);
            applyOpen(diffEl, prevOpen);
        }
    };
    const rerenderItemBody = (idx) => {
        const d = state.drafts[idx];
        const body = host.querySelector(`[data-prop-body="${idx}"]`);
        if (d && body) {
            const prevOpen = snapshotOpen(body);
            body.innerHTML = renderProposalField(d, idx, state.ctx);
            applyOpen(body, prevOpen);
        }
        refreshItemMeta(idx);
    };
    let revDetailsCtrl = openMap ? bindDetailsMemory(host, openMap, { apply: true }) : null;
    const fullRedraw = () => {
        if (!isAlive()) return;
        const prevOpen = snapshotOpen(host);
        refreshReviewContext(state, api);
        host.innerHTML = renderProposalReview(state.proposal, api, Object.assign({}, opts, { state }));
        if (openMap) {
            if (revDetailsCtrl && typeof revDetailsCtrl.destroy === 'function') revDetailsCtrl.destroy();
            revDetailsCtrl = bindDetailsMemory(host, openMap, { apply: true });
        }
        applyOpen(host, prevOpen);
    };

    const runApply = async ({ allowDetached = false } = {}) => {
        const opAlive = allowDetached ? isBaseAlive : isAlive;
        if (state.busy || !opAlive()) return { ok: false, aborted: true };
        if (isSealedApplyBlocked(state)) {
            return { ok: false, appliedCount: 0, error: 'This sealed mystery token was already consumed. Click Re-run to generate a new proposal.' };
        }
        const entries = getSelectedEntries();
        const items = entries.map(x => x.item);
        if (!items.length) return { ok: false, appliedCount: 0, error: 'Nothing ticked.' };
        const applyOpts = safeShallowMerge(isPlain(opts.applyOpts) ? opts.applyOpts : {});
        if (!readMem(api) && (state.proposal?.meta?.allowNoMem || opts.allowNoMem)) {
            applyOpts.allowNoMem = true;
        }
        if (state.showEnableTicked) applyOpts.enableTicked = !!state.enableTicked;
        if (state.showTarget) applyOpts.target = state.target;
        state.busy = true;
        state.busyMode = 'apply';
        if (isAlive()) syncControls();
        let res = null;
        try {
            const invoke = async ao => {
                if (typeof opts.apply === 'function') return opts.apply({ proposal: state.proposal, items, opts: ao });
                if (api && typeof api.applyProposal === 'function') return api.applyProposal(state.proposal, items, ao);
                if (api && api.propose && typeof api.propose.apply === 'function') return api.propose.apply(state.proposal, items, ao);
                return { ok: false, error: 'Apply API unavailable.' };
            };
            res = await invoke(applyOpts);
            if (!opAlive()) return { ok: false, aborted: true };
            const effTarget = applyOpts.target || state.proposal.target || '';
            const statusNum = Number(res && res.status);
            const isServerErr = Number.isFinite(statusNum) && statusNum >= 500 && statusNum < 600;
            const canForceRetry = !!(res && res.needsForce !== false && !isServerErr && (
                res.needsForce === true || res.corrupt === true || res.unsupportedSchema === true
            ));
            if (res && !res.ok && !res.aborted && !res.cancelled && effTarget === 'card' && !applyOpts.force && canForceRetry) {
                const fbMsg = res.unsupportedSchema
                    ? 'The saved card/group theme file uses an unsupported schema version.'
                    : 'The saved card/group theme file is corrupt.';
                const msg = safeErrorText(readMem(api), res.error || fbMsg, readSettings(api), { aboutIds: revAbout() });
                const ok = await confirmDialog(`<p>${esc(msg)}</p><p>Overwrite the saved card/group theme file anyway?</p>`, { okButton: 'Overwrite', cancelButton: 'Cancel' });
                if (!opAlive()) return { ok: false, aborted: true };
                if (!ok) return Object.assign({}, res, { aborted: true, cancelled: true });
                res = await invoke(Object.assign({}, applyOpts, { target: 'card', force: true }));
                if (!opAlive()) return { ok: false, aborted: true };
            }
            const about = revAbout();
            if (res && res.ok) {
                const appliedN = res.appliedCount ?? items.length;
                state.applied = true;
                state.undone = false;
                state.lastApply = res;
                state.lastAppliedCount = appliedN;
                state.lastUndoId = res.undoId || '';
                if (appliedN > 0) {
                    for (const e of entries) {
                        if (e.item && e.item.meta && e.item.meta.sealedToken) {
                            state.consumedSealedIdxs.add(e.idx);
                            state.sealedConsumed = true;
                        }
                    }
                }
                const warns = Array.isArray(res.warnings) ? res.warnings : [];
                for (const w of warns) safeToast('warning', w, api, { aboutIds: about });
                safeToast('success', `Applied ${appliedN} change${appliedN === 1 ? '' : 's'}.`, api, { aboutIds: about, timeOut: 2500 });
                if (typeof opts.onApplied === 'function') await opts.onApplied(res, state.proposal, items);
                if (isAlive()) fullRedraw();
            } else if (res && !res.aborted && !res.cancelled) {
                const err = res.error || 'Could not apply proposal.';
                if (isAlive()) setStatus(`<small class="phx-warn">⚠ ${esc(safeErrorText(readMem(api), err, readSettings(api), { aboutIds: about }))}</small>`);
                safeToast('error', err, api, { aboutIds: about });
            }
        } catch (err) {
            if (isProposalAbort(err)) return { ok: false, aborted: true, cancelled: true };
            if (opAlive()) {
                const about = revAbout();
                const msg = (err && err.message) || String(err);
                if (isAlive()) setStatus(`<small class="phx-warn">⚠ ${esc(safeErrorText(readMem(api), msg, readSettings(api), { aboutIds: about }))}</small>`);
                safeToast('error', msg, api, { aboutIds: about });
            }
            res = { ok: false, error: scrubCredentials(String((err && err.message) || err), readSettings(api)) };
        } finally {
            state.busy = false;
            state.busyMode = '';
            if (isAlive()) syncControls();
        }
        return res;
    };

    const handleField = (ev, commit) => {
        if (!isAlive()) return;
        const t = ev && ev.target;
        if (!t || !t.dataset || typeof t.closest !== 'function') return;
        if (t.dataset.propChk !== undefined) {
            if (!commit) return;
            const i = Number(t.dataset.propChk);
            const d = state.drafts[i];
            if (!d || d.disabled) return;
            d.checked = !!t.checked;
            const card = host.querySelector(`[data-pi="${i}"]`);
            if (card && card.classList) card.classList.toggle('is-checked', d.checked);
            syncControls();
            return;
        }
        if (t.dataset.propEnable !== undefined) {
            state.enableTicked = !!t.checked;
            if (typeof opts.onEnableChange === 'function') opts.onEnableChange(state.enableTicked);
            return;
        }
        if (t.dataset.propRevTarget !== undefined) {
            state.target = t.value === 'card' ? 'card' : 'chat';
            if (typeof opts.onTargetChange === 'function') opts.onTargetChange(state.target);
            return;
        }
        if (!t.dataset.pfKind) return;
        if (t.dataset.pfKind === 'num' || t.dataset.pfKind === 'int') {
            if (commit) delete t.dataset.pfDirty;
            else t.dataset.pfDirty = '1';
        }
        const card = t.closest('[data-pi]');
        if (!card) return;
        const idx = Number(card.dataset.pi);
        const d = state.drafts[idx];
        if (!d) return;
        const r = applyFieldChange(d, t, state.ctx, { commit });
        if (!r.handled) return;
        if (r.warning) safeToast('warning', r.warning, api, { aboutIds: revAbout() });
        if (t.type === 'range') {
            const wrap = t.closest('.phx-prop-range');
            const rv = wrap && wrap.querySelector('[data-pf-rval]');
            if (rv) rv.textContent = String(t.value);
        }
        if (t.dataset.pfKind === 'icon') {
            const skin = t.closest('.phx-prop-skin');
            const ic = skin && skin.querySelector('[data-pf-icon-prev]');
            if (ic) ic.textContent = sliceGraphemes(String(t.value || '').trim(), 1) || '📱';
        }
        if (d.type === 'appSkin' && isPlain(d.proposed) && t.dataset.pfKind === 'str') {
            const gc = card.querySelector('[data-pf-gcount]');
            if (gc) gc.textContent = `(${graphemeCount(String(d.proposed.label || ''))}/${APP_LABEL_MAX})`;
        }
        if (r.rerender) rerenderItemBody(idx);
        else if (r.changed && commit) refreshItemMeta(idx);
    };

    const onInput = ev => handleField(ev, false);
    const onChange = ev => handleField(ev, true);
    const onFocusOut = ev => {
        if (!isAlive()) return;
        const t = ev && ev.target;
        if (!t || !t.dataset || (t.dataset.pfKind !== 'num' && t.dataset.pfKind !== 'int')) return;
        const bad = !!(t.validity && t.validity.badInput);
        const cur = String(t.value ?? '').trim();
        const orig = t.dataset.pfOrig !== undefined ? String(t.dataset.pfOrig).trim() : null;
        if (!bad && t.dataset.pfDirty !== '1' && orig !== null && cur === orig) return;
        handleField(ev, true);
    };
    const onClick = async ev => {
        if (!isAlive()) return;
        const t = ev && ev.target;
        if (!t || typeof t.closest !== 'function') return;
        const pfBtn = t.closest('[data-pf-act]');
        if (pfBtn) {
            if (typeof ev.preventDefault === 'function') ev.preventDefault();
            const card = pfBtn.closest('[data-pi]');
            if (!card) return;
            const idx = Number(card.dataset.pi);
            const r = applyFieldAction(state.drafts[idx], pfBtn, state.ctx);
            if (r.warning) safeToast('warning', r.warning, api, { aboutIds: revAbout() });
            if (r.rerender) rerenderItemBody(idx);
            return;
        }
        const actBtn = t.closest('[data-prop-act]');
        if (!actBtn || actBtn.disabled) return;
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        const a = actBtn.dataset.propAct;
        if (a === 'all' || a === 'changed' || a === 'clear') {
            if (state.busy) return;
            state.drafts.forEach((d, i) => {
                if (!d || d.disabled) return;
                d.checked = a === 'all' ? true : (a === 'changed' ? hasItemChanged(d) : false);
                const cb = host.querySelector(`[data-prop-chk="${i}"]`);
                if (cb) cb.checked = d.checked;
                const card = host.querySelector(`[data-pi="${i}"]`);
                if (card && card.classList) card.classList.toggle('is-checked', d.checked);
            });
            syncControls();
            return;
        }
        if (a === 'apply') { await runApply(); return; }
        if (a === 'rerun' && typeof opts.onRerun === 'function') {
            if (state.busy || !isAlive()) return;
            state.busy = true;
            state.busyMode = 'rerun';
            syncControls();
            try {
                await opts.onRerun();
            } finally {
                state.busy = false;
                state.busyMode = '';
                if (isAlive()) syncControls();
            }
            return;
        }
        if (a === 'config' && typeof opts.onConfigure === 'function') {
            if (state.busy || !isAlive()) return;
            opts.onConfigure();
            return;
        }
        if (a === 'undo-last' && state.lastUndoId) {
            if (state.busy || !isAlive()) return;
            const undoFn = resolveUndoFn(api);
            if (!undoFn) return;
            const targetUid = state.lastUndoId;
            state.busy = true;
            state.busyMode = 'undo';
            syncControls();
            try {
                const res = await undoFn(targetUid);
                if (!isAlive()) return;
                const about = revAbout();
                if (res && res.ok) {
                    state.lastUndoId = '';
                    state.lastApply = null;
                    state.lastAppliedCount = 0;
                    state.undone = true;
                    safeToast('info', `Undid: ${res.label || 'AI change'}.`, api, { aboutIds: about, timeOut: 2500 });
                    if (typeof opts.onUndo === 'function') await opts.onUndo(res);
                    if (isAlive()) { fullRedraw(); setStatus('<small class="phx-dim">↶ Last change undone.</small>'); }
                } else if (res && !res.aborted && !res.cancelled) {
                    safeToast('warning', res.error || 'Could not undo.', api, { aboutIds: about, isError: true });
                }
            } catch (err) {
                if (isAlive() && !isProposalAbort(err)) safeToast('error', (err && err.message) || err, api, { aboutIds: revAbout() });
            } finally {
                state.busy = false;
                state.busyMode = '';
                if (isAlive()) syncControls();
            }
        }
    };

    host.addEventListener('input', onInput);
    host.addEventListener('change', onChange);
    host.addEventListener('focusout', onFocusOut);
    host.addEventListener('click', onClick);
    const unbindUndo = state.showUndoBar ? bindUndoBar(host, api, {
        alive: isAlive,
        aboutIds: revAbout,
        onUndo: async res => {
            const matched = !!(res && state.lastUndoId && res.id === state.lastUndoId);
            if (matched) {
                state.lastUndoId = '';
                state.lastApply = null;
                state.lastAppliedCount = 0;
                state.undone = true;
            }
            if (typeof opts.onUndo === 'function') await opts.onUndo(res);
            if (isAlive()) {
                if (matched) { fullRedraw(); setStatus('<small class="phx-dim">↶ Last change undone.</small>'); }
                else refreshUndoSlot();
            }
        },
    }) : () => {};

    const destroy = () => {
        markDestroyed();
        if (typeof host.removeEventListener === 'function') {
            host.removeEventListener('input', onInput);
            host.removeEventListener('change', onChange);
            host.removeEventListener('focusout', onFocusOut);
            host.removeEventListener('click', onClick);
        }
        if (revDetailsCtrl && typeof revDetailsCtrl.destroy === 'function') { revDetailsCtrl.destroy(); revDetailsCtrl = null; }
        unbindUndo();
        if (host._phxRevCleanup === destroy) host._phxRevCleanup = null;
    };
    host._phxRevCleanup = destroy;
    return { state, applyTicked: runApply, getSelectedItems, redraw: fullRedraw, destroy };
}

/* ------------------------------------------------------------------ API-mix & Budget presets */

/** Render the zero-token API-mix & Budget preset card (`free` / `hybrid` / `full` + tier profiles). */
export function renderApiMixPanelHtml(api, { prefix = 'phx-amx', selected = 'hybrid', tierProfiles = null, lastUndoId = '', compact = false } = {}) {
    const presets = (api && isPlain(api.API_MIX_PRESETS)) ? api.API_MIX_PRESETS : API_MIX_PRESETS;
    const rawKeys = (api && Array.isArray(api.API_MIX_PRESET_KEYS)) ? api.API_MIX_PRESET_KEYS : API_MIX_PRESET_KEYS;
    const keys = rawKeys.filter(k => isSafeKey(k) && hasOwn(presets, k) && presets[k]);
    const profiles = listConnectionProfiles();
    const curKey = keys.includes(selected) ? selected : (keys[0] || 'free');
    const tp = isPlain(tierProfiles) ? tierProfiles : {};
    const m = readMem(api);
    const s = readSettings(api);
    const mapId = `am${++_amxMapSeq}`;
    const profMap = new Map();
    const profRows = profiles.map((pr, i) => {
        const rawId = String(pr.id);
        const tok = `__ap_${i + 1}`;
        profMap.set(tok, rawId);
        return { tok, rawId, label: safeProseText(m, pr.name || rawId, s) };
    });
    const rawUndoId = lastUndoId ? String(lastUndoId) : '';
    const undoTok = rawUndoId ? '__au_1' : '';
    putBounded(_amxTokByPanel, mapId, { profiles: profMap, undoTok, undoId: rawUndoId });

    const cards = keys.map(k => {
        const p = presets[k];
        const id = `${prefix}-p-${k}`;
        return `<label class="phx-prop-preset${curKey === k ? ' is-on' : ''}" for="${esc(id)}">
          <input type="radio" id="${esc(id)}" name="${esc(prefix)}-preset" data-amx-preset value="${esc(k)}" ${curKey === k ? 'checked' : ''}>
          <span><b>${esc(p.label)}</b><small class="phx-dim">${esc(p.about || '')}</small></span>
        </label>`;
    }).join('');
    const tierRows = AI_TIERS.map(t => {
        const meta = TIER_META[t] || { label: t };
        const id = `${prefix}-t-${t}`;
        const cur = hasOwn(tp, t) && tp[t] !== undefined ? String(tp[t] || 'inherit') : KEEP_PROFILE;
        return `<div class="phx-fld"><div class="phx-fld-head"><label for="${esc(id)}">${esc(meta.label || t)} tier profile</label></div>
          <select class="text_pole" id="${esc(id)}" data-amx-tier="${esc(t)}" data-no-assist="1">
            <option value="${KEEP_PROFILE}" ${cur === KEEP_PROFILE ? 'selected' : ''}>(keep current)</option>
            <option value="inherit" ${cur === 'inherit' ? 'selected' : ''}>Inherit default</option>
            ${profRows.map(pr => `<option value="${esc(pr.tok)}" ${cur === pr.rawId ? 'selected' : ''}>${esc(pr.label)}</option>`).join('')}
          </select></div>`;
    }).join('');
    const scopeNote = m ? 'in the active settings scope' : 'in global settings (no chat open)';
    return `<div class="phx-sec phx-prop-apimix${compact ? ' is-compact' : ''}" data-apimix-panel data-amx-map="${esc(mapId)}">
      <div class="phx-row"><b style="flex:1">🎛 API-mix &amp; Budget presets</b><span class="phx-badge phx-badge-act">0 AI tokens</span></div>
      <small class="phx-dim">Sets context caps, background cadence, budget limits, and call-kind tier routing ${scopeNote}. API keys and custom URLs are never touched.</small>
      <div class="phx-prop-presets">${cards}</div>
      <details data-dkey="${esc(prefix)}-tiers"><summary><small>Optional per-tier Connection Manager profiles</small></summary><div class="phx-grid2" style="margin-top:6px">${tierRows}</div></details>
      <div class="phx-row">
        <button type="button" class="menu_button phx-mini" data-amx-act="preview">👁 Preview changes</button>
        <button type="button" class="menu_button" data-amx-act="apply">✓ Apply preset</button>
        ${undoTok ? `<button type="button" class="menu_button phx-mini" data-amx-act="undo" data-amx-uid="${esc(undoTok)}">↶ Undo preset</button>` : ''}
      </div>
      <div data-amx-preview></div>
    </div>`;
}

/** Bind `[data-apimix-panel]` inside `host` (works with or without an open chat). Returns cleanup fn. */
export function bindApiMixPanel(host, api, { state = null, alive = null, onApplied = null, onUndo = null, prefix = 'phx-amx' } = {}) {
    if (!host || typeof host.addEventListener !== 'function') return () => {};
    if (host._phxAmxCleanup) { try { host._phxAmxCleanup(); } catch (_e) { /* */ } }
    const st = state || { selected: 'hybrid', tierProfiles: {}, lastUndoId: '' };
    const { isAlive, markDestroyed } = makeBinderAlive(host, api, alive);
    let revCtrl = null;
    const readPresets = () => {
        const presets = (api && isPlain(api.API_MIX_PRESETS)) ? api.API_MIX_PRESETS : API_MIX_PRESETS;
        const rawKeys = (api && Array.isArray(api.API_MIX_PRESET_KEYS)) ? api.API_MIX_PRESET_KEYS : API_MIX_PRESET_KEYS;
        const keys = rawKeys.filter(k => isSafeKey(k) && hasOwn(presets, k) && presets[k]);
        return { presets, keys };
    };
    const readPanelMap = panel => {
        const mapId = panel && panel.dataset ? String(panel.dataset.amxMap || '') : '';
        return mapId ? (_amxTokByPanel.get(mapId) || null) : null;
    };
    const clearPreview = panel => {
        if (revCtrl) { revCtrl.destroy(); revCtrl = null; }
        const slot = panel && typeof panel.querySelector === 'function' ? panel.querySelector('[data-amx-preview]') : null;
        if (slot) slot.innerHTML = '';
    };
    const readSelection = panel => {
        const { presets, keys } = readPresets();
        const isValidKey = k => isSafeKey(k) && hasOwn(presets, k) && keys.includes(k);
        const checked = panel.querySelector('[data-amx-preset]:checked');
        if (checked && isValidKey(checked.value)) st.selected = checked.value;
        const key = isValidKey(st.selected) ? st.selected : (keys[0] || '');
        if (key) st.selected = key;
        const entry = readPanelMap(panel);
        const tp = {};
        for (const sel of panel.querySelectorAll('[data-amx-tier]')) {
            const tier = sel.dataset.amxTier;
            if (!AI_TIERS.includes(tier)) continue;
            const v = String(sel.value || '');
            if (!v || v === KEEP_PROFILE) continue;
            if (v === 'inherit') { tp[tier] = 'inherit'; continue; }
            if (entry && entry.profiles.has(v)) tp[tier] = entry.profiles.get(v);
        }
        st.tierProfiles = tp;
        return { key, tierProfiles: tp, presets };
    };
    const withScope = opts => {
        const out = Object.assign({}, opts);
        if (!readMem(api) && !out.scope) out.scope = 'global';
        return out;
    };
    const applyFn = (key, opts) => {
        const ao = withScope(opts);
        if (api && typeof api.applyApiMixPreset === 'function') return api.applyApiMixPreset(key, ao);
        if (api && api.propose && typeof api.propose.applyPreset === 'function') return api.propose.applyPreset(key, ao);
        return { ok: false, error: 'Preset API unavailable.' };
    };
    const previewFn = (key, opts) => {
        const po = withScope(opts);
        if (api && typeof api.previewApiMixPreset === 'function') return api.previewApiMixPreset(key, po);
        if (api && api.propose && typeof api.propose.previewPreset === 'function') return api.propose.previewPreset(key, po);
        return [];
    };
    const onChange = ev => {
        if (!isAlive()) return;
        const t = ev && ev.target;
        const panel = t && typeof t.closest === 'function' ? t.closest('[data-apimix-panel]') : null;
        if (!panel || !t.dataset) return;
        if (t.dataset.amxPreset !== undefined || t.dataset.amxTier !== undefined) {
            readSelection(panel);
            clearPreview(panel);
            for (const lbl of panel.querySelectorAll('.phx-prop-preset')) {
                const r = lbl.querySelector('[data-amx-preset]');
                if (lbl.classList && r) lbl.classList.toggle('is-on', !!r.checked);
            }
        }
    };
    const onClick = async ev => {
        if (!isAlive()) return;
        const t = ev && ev.target;
        const btn = t && typeof t.closest === 'function' ? t.closest('[data-amx-act]') : null;
        if (!btn || btn.disabled) return;
        const panel = btn.closest('[data-apimix-panel]');
        if (!panel || !isAlive()) return;
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        const act = btn.dataset.amxAct;
        if (act === 'undo') {
            const entry = readPanelMap(panel);
            const rawAttr = String(btn.dataset.amxUid || '').trim();
            const uid = (rawAttr && entry && rawAttr === entry.undoTok) ? entry.undoId : (!rawAttr ? String(st.lastUndoId || '') : '');
            const undoFn = resolveUndoFn(api);
            if (!uid || !undoFn) return;
            btn.disabled = true;
            try {
                const res = await undoFn(uid);
                if (!isAlive()) return;
                if (res && res.ok) {
                    if (!res.id || res.id === st.lastUndoId || uid === st.lastUndoId) st.lastUndoId = '';
                    safeToast('info', `Undid: ${res.label || 'preset'}.`, api, { timeOut: 2500 });
                    if (typeof onUndo === 'function') await onUndo(res);
                } else if (res && !res.aborted && !res.cancelled) {
                    safeToast('warning', res.error || 'Could not undo preset.', api, { isError: true });
                }
            } catch (err) {
                if (isAlive() && !isProposalAbort(err)) safeToast('error', (err && err.message) || err, api);
            } finally {
                if (isAlive()) btn.disabled = false;
            }
            return;
        }
        const { key, tierProfiles, presets } = readSelection(panel);
        if (!isSafeKey(key) || !hasOwn(presets, key)) return;
        const pLabel = (presets[key] && presets[key].label) || key;
        if (act === 'preview') {
            const slot = panel.querySelector('[data-amx-preview]');
            if (!slot) return;
            if (revCtrl) { revCtrl.destroy(); revCtrl = null; }
            const items = previewFn(key, { tierProfiles });
            const prop = normalizeProposal({ kind: 'apiMixPreset', title: `Preset: ${pLabel}`, items });
            const rState = createReviewState(prop, api, { prefix: `${prefix}-rv`, dkeyPrefix: `${prefix}-rv`, showUndoBar: false, applyLabel: 'Apply ticked preset' });
            slot.innerHTML = renderProposalReview(prop, api, { state: rState });
            revCtrl = bindProposalReview(slot, api, rState, {
                alive: isAlive,
                allowNoMem: true,
                apply: async ({ items: chosen }) => applyFn(key, { items: chosen, tierProfiles }),
                onApplied: async res => {
                    if (res && res.undoId) st.lastUndoId = res.undoId;
                    if (typeof onApplied === 'function') await onApplied(res);
                },
                onUndo: async res => {
                    if (!res || !res.id || res.id === st.lastUndoId) st.lastUndoId = '';
                    if (typeof onUndo === 'function') await onUndo(res);
                },
            });
            return;
        }
        if (act === 'apply') {
            btn.disabled = true;
            try {
                const res = await applyFn(key, { tierProfiles });
                if (!isAlive()) return;
                if (res && res.ok) {
                    st.lastUndoId = res.undoId || '';
                    safeToast('success', `Applied preset: ${pLabel} (${res.appliedCount ?? 0} setting${(res.appliedCount ?? 0) === 1 ? '' : 's'}).`, api, { timeOut: 2500 });
                    if (typeof onApplied === 'function') await onApplied(res);
                } else if (!res || (!res.aborted && !res.cancelled)) {
                    safeToast('error', (res && res.error) || 'Could not apply preset.', api);
                }
            } catch (err) {
                if (isAlive() && !isProposalAbort(err)) safeToast('error', (err && err.message) || err, api);
            } finally {
                if (isAlive()) btn.disabled = false;
            }
        }
    };
    host.addEventListener('change', onChange);
    host.addEventListener('click', onClick);
    const cleanup = () => {
        markDestroyed();
        if (revCtrl) { revCtrl.destroy(); revCtrl = null; }
        if (typeof host.removeEventListener === 'function') {
            host.removeEventListener('change', onChange);
            host.removeEventListener('click', onClick);
        }
        if (host._phxAmxCleanup === cleanup) host._phxAmxCleanup = null;
    };
    host._phxAmxCleanup = cleanup;
    return cleanup;
}

/* ------------------------------------------------------------------ Shared openAiPropose modal */

/** True when a cast profile is hidden from the author (`hideFromMe` or `mystery.hideFromMe`). */
export function isHiddenProfile(c) {
    return !!(c && typeof c === 'object' && (c.hideFromMe === true || (c.mystery && c.mystery.hideFromMe === true)));
}

const getCastEntry = (m, id) => (
    m && m.cast && typeof m.cast === 'object' && isSafeKey(id) && hasOwn(m.cast, id)
    && m.cast[id] && typeof m.cast[id] === 'object' && !Array.isArray(m.cast[id])
) ? m.cast[id] : null;

/** Default source IDs for narrative AI fills; omits `tags` when BunnyMo is disabled or excluded from prompts. */
export function defaultNarrativeFillSources(apiOrSettings = null) {
    const s = (apiOrSettings && typeof apiOrSettings === 'object' && typeof apiOrSettings.S === 'function')
        ? readSettings(apiOrSettings)
        : (apiOrSettings && typeof apiOrSettings === 'object' ? apiOrSettings : null);
    const bm = s && s.integrations && s.integrations.bunnymo;
    const bmOn = !bm || (bm.enabled !== false && bm.useInPrompts !== false);
    return bmOn
        ? [...NARRATIVE_FILL_DEFAULT_SOURCES]
        : NARRATIVE_FILL_DEFAULT_SOURCES.filter(k => k !== 'tags');
}

/** True when a narrative or `texting` profile-fill field must be blocked for `c` (fails closed when `c` is missing). */
export function isProfileFillFieldBlocked(c, id, key, { narrativeMode = false, allowNarrative = true, allowEntityTexting = false } = {}) {
    if (typeof key !== 'string' || !key) return false;
    const isNarr = NARRATIVE_FILL_SET.has(key);
    const isTxt = key === 'texting';
    if (!isNarr && !isTxt) return false;
    if (!c || typeof c !== 'object' || Array.isArray(c)) return true;
    if (isNarr) return !allowNarrative || isNarrativeMasked(c, { id });
    if (isHiddenProfile(c) || isHiddenMystery(c)) return true;
    if (narrativeMode && isNarrativeMasked(c, { id })) {
        if (allowEntityTexting && String(c.kind || 'character').trim().toLowerCase() === 'entity') {
            return isNarrativeMasked(Object.assign(Object.create(null), c, { kind: 'character' }), { id });
        }
        return true;
    }
    return false;
}

/** Filter masked narrative/`texting` items out of a `profileFill` or `batchProfiles` proposal item list. */
export function filterProfileFillItems(items, m, { kind = 'profileFill', targetId = '', narrativeMode = false, allowNarrative = true, allowEntityTexting = false } = {}) {
    if (!Array.isArray(items)) return [];
    const tid = typeof targetId === 'string' ? targetId.trim() : '';
    const tc = (kind === 'profileFill' && tid) ? getCastEntry(m, tid) : null;
    const opts = { narrativeMode, allowNarrative, allowEntityTexting };
    return items.filter(it => {
        if (!it || typeof it !== 'object') return false;
        const meta = isPlain(it.meta) ? it.meta : null;
        const rawKey = typeof it.key === 'string' ? it.key : '';
        const metaField = meta && typeof meta.field === 'string' ? meta.field : '';
        const keys = [];
        if (rawKey) keys.push(rawKey);
        if (metaField && metaField !== rawKey) keys.push(metaField);
        if (!keys.some(k => NARRATIVE_FILL_SET.has(k) || k === 'texting')) return true;
        const itemCid = meta && typeof meta.charId === 'string' ? meta.charId.trim() : '';
        const blockedFor = (c, id) => keys.some(k => isProfileFillFieldBlocked(c, id, k, opts));
        if (kind === 'profileFill') {
            if (blockedFor(tc, tid)) return false;
            if (itemCid && itemCid !== tid && blockedFor(getCastEntry(m, itemCid), itemCid)) return false;
            return true;
        }
        if (!itemCid) return false;
        return !blockedFor(getCastEntry(m, itemCid), itemCid);
    });
}

export function visibleCastList(api) {
    const m = readMem(api);
    if (!m || !isPlain(m.cast)) return [];
    let sys = new Set();
    try { const e = api && typeof api.E === 'function' ? api.E() : null; if (e && e.SYSTEM_IDS) sys = e.SYSTEM_IDS; } catch (_e) { /* */ }
    return Object.keys(m.cast)
        .filter(id => isSafeKey(id) && !sys.has(id) && m.cast[id] && !isHiddenMystery(m.cast[id]) && !isHiddenProfile(m.cast[id]))
        .map(id => [id, safeText(m, m.cast[id].name || id)])
        .sort((a, b) => a[1].localeCompare(b[1]));
}

export function renderFillFieldsPickerHtml(selectedFields, { prefix = 'phx-ff', includeNarrative = true, includeTexting = true } = {}) {
    const base = includeNarrative ? ALL_FILL_FIELDS : FILL_FIELDS;
    const list = includeTexting ? base : base.filter(([k]) => k !== 'texting');
    const set = new Set(Array.isArray(selectedFields) ? selectedFields : []);
    const selCount = list.reduce((n, [k]) => n + (set.has(k) ? 1 : 0), 0);
    return `<div class="phx-fld">
      <div class="phx-fld-head">
        <span>Fields to propose (${selCount}/${list.length})</span>
        <button type="button" class="menu_button phx-mini" data-prop-ff="all">All</button>
        <button type="button" class="menu_button phx-mini" data-prop-ff="core">Core</button>
        ${includeNarrative ? '<button type="button" class="menu_button phx-mini" data-prop-ff="narrative">Narrative</button>' : ''}
        <button type="button" class="menu_button phx-mini" data-prop-ff="none">None</button>
      </div>
      <div class="phx-chips phx-prop-ffgrid">${list.map(([k, l]) => {
          const id = `${prefix}-${k}`;
          return `<label class="checkbox_label" for="${esc(id)}"><input type="checkbox" id="${esc(id)}" data-prop-field="${esc(k)}" ${set.has(k) ? 'checked' : ''}> ${esc(l)}</label>`;
      }).join('')}</div>
    </div>`;
}

export function coreFillFields() {
    return FILL_FIELDS.filter(([k]) => CORE_FILL_KEYS.has(k)).map(([k]) => k);
}

export function narrativeFillFields() {
    return ['texting', ...NARRATIVE_FIELD_KEYS];
}

export function hasNarrativeFillField(fields) {
    return Array.isArray(fields) && fields.some(k => NARRATIVE_FILL_SET.has(k));
}

/**
 * Open the shared `aiPropose()` modal (Phase A configure & 0-call estimate -> Phase B typed review/diff/apply).
 * Returns `{ ok, applied, appliedCount, undoId, result, proposal, lastApply, undone }`.
 */
export async function openAiPropose(api, spec, opts = {}) {
    const specObj = typeof spec === 'string' ? { kind: spec } : (isPlain(spec) ? spec : {});
    const optsObj = isPlain(opts) ? opts : {};
    const cfg = safeShallowMerge(specObj, optsObj);
    const params = safeShallowMerge(specObj.params, optsObj.params);
    const abortedResult = (proposal = cfg.proposal || null) => ({
        ok: false, aborted: true, applied: false, appliedCount: 0, undoId: '', result: null, proposal, lastApply: null, undone: false,
    });
    const doc = typeof document !== 'undefined' ? document : null;
    const c0 = stCtx();
    if (!doc || typeof doc.createElement !== 'function' || !c0 || typeof c0.callGenericPopup !== 'function' || !c0.POPUP_TYPE) {
        return abortedResult();
    }
    const kind = String(cfg.kind || (cfg.proposal && cfg.proposal.kind) || '').trim();
    const prefix = nextPrefix('ap');
    const openMap = new Map();
    const abortCtrl = typeof AbortController === 'function' ? new AbortController() : null;
    let cast = visibleCastList(api);
    const filterToCast = ids => {
        const allowed = new Set(cast.map(([id]) => id));
        return [...new Set((Array.isArray(ids) ? ids : []).filter(id => allowed.has(id)))];
    };
    let tokCtx = createFieldContext(api, { prefix: `${prefix}-tk`, dkeyPrefix: prefix });

    let closed = false;
    let estTimer = null;
    let estSeq = 0;
    let revCtrl = null;
    let unbindCfgUndo = null;
    let detailsCtrl = null;
    let unbindTips = null;
    const alive = makeAlive(api, () => !closed);

    const runFn = (api && api.propose && typeof api.propose.run === 'function')
        ? (k, o) => api.propose.run(k, o)
        : null;
    const hasThemeTarget = kind === 'appTheme' || kind === 'setup:apps';
    const readCardInfo = () => ((hasThemeTarget && api && typeof api.cardThemeInfo === 'function') ? api.cardThemeInfo() : null);
    let cardInfo = readCardInfo();

    const rawIds = Array.isArray(cfg.ids) ? cfg.ids : (Array.isArray(params.ids) ? params.ids : null);
    const rawProvOpts = isPlain(cfg.providerOpts) ? cfg.providerOpts : params.providerOpts;
    const isFillKind = kind === 'profileFill' || kind === 'batchProfiles';
    const targetId = kind === 'profileFill' ? String(cfg.charId ?? cfg.id ?? params.charId ?? params.id ?? '').trim() : '';
    const narrativeMode = isFillKind && (
        cfg.narrativeMode === true
        || params.narrativeMode === true
        || !!(cfg.proposal && isPlain(cfg.proposal.meta) && cfg.proposal.meta.narrativeMode === true)
    );
    const readFillFlags = () => {
        if (kind !== 'profileFill') {
            return { includeNarrative: cfg.includeNarrative !== false, includeTexting: true, validTarget: true };
        }
        const tc = targetId ? getCastEntry(readMem(api), targetId) : null;
        if (!tc) return { includeNarrative: false, includeTexting: false, validTarget: false };
        const narrOk = cfg.includeNarrative !== false && !isNarrativeMasked(tc, { id: targetId });
        const txtOk = !isHiddenProfile(tc) && !isHiddenMystery(tc) && !(narrativeMode && !narrOk);
        return { includeNarrative: narrOk, includeTexting: txtOk, validTarget: true };
    };
    const filterAllowedFields = (fields, flags = readFillFlags()) => {
        if (!isFillKind) return Array.isArray(fields) ? fields.slice() : [];
        return (Array.isArray(fields) ? fields : []).filter(k => (flags.includeNarrative || !NARRATIVE_FILL_SET.has(k)) && (flags.includeTexting || k !== 'texting'));
    };
    const usesNarrativeSources = fields => isFillKind && Array.isArray(fields) && (
        hasNarrativeFillField(fields)
        || (narrativeMode && fields.length > 0 && fields.every(k => k === 'texting' || NARRATIVE_FILL_SET.has(k)))
    );
    const sanitizeFillProposal = (prop, extraWarnings = null) => {
        if (!prop || typeof prop !== 'object' || !isFillKind) return prop;
        const flags = readFillFlags();
        const propNarrMode = narrativeMode || !!(isPlain(prop.meta) && prop.meta.narrativeMode === true);
        const origItems = Array.isArray(prop.items) ? prop.items : [];
        const nextItems = filterProfileFillItems(origItems, readMem(api), {
            kind,
            targetId,
            narrativeMode: propNarrMode,
            allowNarrative: flags.includeNarrative,
            allowEntityTexting: kind === 'batchProfiles',
        });
        const curWarns = Array.isArray(prop.warnings) ? prop.warnings : [];
        const addWarns = Array.isArray(extraWarnings)
            ? extraWarnings.filter(w => typeof w === 'string' && w.trim() && !curWarns.includes(w))
            : [];
        const mergedWarns = addWarns.length ? [...curWarns, ...addWarns] : curWarns;
        if (Array.isArray(prop.items) && nextItems.length === origItems.length && mergedWarns === curWarns) return prop;
        return Object.assign({}, prop, { items: nextItems, warnings: mergedWarns });
    };
    const initFlags = readFillFlags();
    if (kind === 'profileFill' && narrativeMode && !initFlags.includeNarrative) {
        safeToast('info', 'Narrative voice fields are unavailable for this profile.', api);
        return abortedResult(null);
    }
    const rawInitFields = Array.isArray(cfg.fields || params.fields)
        ? (cfg.fields || params.fields).slice()
        : (kind === 'batchProfiles' ? coreFillFields() : FILL_FIELDS.map(([k]) => k));
    const initFields = isFillKind ? filterAllowedFields(rawInitFields, initFlags) : rawInitFields;
    const explicitSources = Array.isArray(cfg.sources) ? cfg.sources.slice() : (Array.isArray(params.sources) ? params.sources.slice() : null);
    const initProposal = cfg.proposal ? sanitizeFillProposal(cfg.proposal) : null;
    const st = {
        phase: initProposal ? 'review' : 'config',
        proposal: initProposal,
        rState: null,
        sources: null,
        selectedSources: explicitSources || (usesNarrativeSources(initFields) ? defaultNarrativeFillSources(api) : null),
        baseSelectedSources: null,
        sourcesTouched: explicitSources !== null,
        fieldsTouched: false,
        estimate: null,
        estLoading: false,
        estError: '',
        estNote: '',
        runBusy: false,
        runError: '',
        direction: String(cfg.direction ?? params.direction ?? ''),
        fields: initFields,
        ids: rawIds ? filterToCast(rawIds) : cast.map(([id]) => id),
        batchMode: (cfg.mode || params.mode) === 'compact' ? 'compact' : 'per-char',
        target: ((cfg.target || params.target) === 'card' && cardInfo && cardInfo.available) ? 'card' : 'chat',
        includeDesign: !!(cfg.includeDesign ?? params.includeDesign),
        providerOpts: sanitizeThemeProviderOpts(api, rawProvOpts),
        hideFromMe: cfg.hideFromMe !== undefined ? !!cfg.hideFromMe : (params.hideFromMe !== undefined ? !!params.hideFromMe : true),
        decide: (cfg.decide || params.decide) === 'me' ? 'me' : 'ai',
        hints: String(cfg.hints || params.hints || 'subtle'),
        webA: String(cfg.a ?? params.a ?? cfg.charId ?? params.charId ?? ''),
        webB: String(cfg.b ?? params.b ?? ''),
        includeFeelings: (cfg.includeFeelings ?? params.includeFeelings) !== false,
        includeKnows: (cfg.includeKnows ?? params.includeKnows) !== false,
        includeThreads: (cfg.includeThreads ?? params.includeThreads) !== false,
        arcMode: ['upcoming', 'append', 'all'].includes(cfg.mode || params.mode) ? (cfg.mode || params.mode) : 'upcoming',
        includeWeb: (cfg.includeWeb ?? params.includeWeb) !== false,
        enableTicked: !!(cfg.enableTicked ?? params.enableTicked),
        applied: false,
        appliedCount: 0,
        undoId: '',
        result: null,
        lastApply: null,
        undone: false,
    };

    const modalAboutIds = () => {
        const cm = readMem(api);
        const extra = [
            ...(Array.isArray(cfg.aboutIds) ? cfg.aboutIds : []),
            ...metaAboutIds(cm, cfg),
            ...metaAboutIds(cm, params),
        ];
        return proposalAboutIds(cm, st.proposal, extra);
    };

    const buildRunOpts = (estimateOnly = false) => {
        const o = safeShallowMerge(params);
        for (const k of [
            'charId', 'id', 'arcId', 'arc', 'ruleId', 'rule', 'appId', 'idOrKey', 'photoId', 'key',
            'request', 'vibe', 'installOn', 'ownerId', 'raw', 'section', 'field',
            'tierOverride', 'profileIdOverride', 'redactLog', 'includeCadence', 'target',
            'forceOff', 'defaultChecked', 'defaultEnabled', 'allowEditCompleted',
            'maxMessages', 'loreBooks', 'maxTokens', 'scope',
        ]) {
            if (cfg[k] !== undefined && o[k] === undefined) o[k] = cfg[k];
        }
        if (st.direction.trim()) o.direction = st.direction.trim();
        else delete o.direction;
        if (st.sourcesTouched && Array.isArray(st.selectedSources)) {
            if (kind === 'secretBrief' && !st.selectedSources.length) delete o.sources;
            else o.sources = st.selectedSources.slice();
        } else if (usesNarrativeSources(st.fields)) {
            o.sources = defaultNarrativeFillSources(api);
        }
        if (kind === 'profileFill') {
            o.fields = filterAllowedFields(st.fields);
            if (narrativeMode && (usesNarrativeSources(o.fields) || !st.fieldsTouched)) o.narrativeMode = true;
            else delete o.narrativeMode;
        }
        if (kind === 'batchProfiles') {
            cast = visibleCastList(api);
            o.ids = filterToCast(st.ids);
            o.fields = filterAllowedFields(st.fields);
            o.mode = st.batchMode;
            if (narrativeMode && (usesNarrativeSources(o.fields) || !st.fieldsTouched)) o.narrativeMode = true;
            else delete o.narrativeMode;
        }
        if (kind === 'secretBrief' && Array.isArray(cfg.fields) && o.fields === undefined) o.fields = cfg.fields.slice();
        if (kind === 'appActivity' && cfg.mode !== undefined && o.mode === undefined) o.mode = cfg.mode;
        if (hasThemeTarget) {
            o.target = st.target;
            if (kind === 'appTheme') o.includeDesign = st.includeDesign;
            const po = sanitizeThemeProviderOpts(api, st.providerOpts);
            if (Object.keys(po).length) o.providerOpts = po;
            else delete o.providerOpts;
        }
        if (kind === 'mystery') { o.hideFromMe = st.hideFromMe; o.decide = st.decide; o.hints = st.hints; }
        if (kind === 'webSeed') {
            delete o.a; delete o.b; delete o.charId;
            if (st.webA && st.webB) { o.a = st.webA; o.b = st.webB; }
            else if (st.webA) o.charId = st.webA;
            else if (st.webB) o.charId = st.webB;
            o.includeFeelings = st.includeFeelings;
            o.includeKnows = st.includeKnows;
            o.includeThreads = st.includeThreads;
        }
        if (kind === 'arcStages') o.mode = st.arcMode;
        if (kind === 'castScan') o.includeWeb = st.includeWeb;
        if (abortCtrl) {
            if (!o.signal) o.signal = abortCtrl.signal;
            else if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
                o.signal = AbortSignal.any([o.signal, abortCtrl.signal]);
            }
        }
        if (estimateOnly) o.estimateOnly = true;
        return o;
    };

    const invokeRun = ro => {
        if (typeof cfg.run === 'function') return cfg.run(ro);
        if (runFn && kind) return runFn(kind, ro);
        return Promise.resolve({ ok: false, error: 'Proposal engine is unavailable.' });
    };

    const runBlockedReason = () => {
        if (typeof cfg.run !== 'function' && !(runFn && kind)) return 'Proposal engine is unavailable.';
        if (kind === 'batchProfiles') {
            cast = visibleCastList(api);
            if (!filterToCast(st.ids).length) return 'Select at least one character.';
        }
        if (kind === 'profileFill') {
            const flags = readFillFlags();
            if (narrativeMode && !flags.includeNarrative) return 'Narrative voice fields are unavailable for this profile.';
            if (!filterAllowedFields(st.fields, flags).length) return 'Select at least one field.';
        } else if (kind === 'batchProfiles' && !filterAllowedFields(st.fields).length) {
            return 'Select at least one field.';
        }
        if (kind === 'webSeed' && !st.includeFeelings && !st.includeKnows && !st.includeThreads) {
            return 'Select at least one of feelings, knowledge, or open threads.';
        }
        return '';
    };

    const clearPendingEstimate = () => {
        if (estTimer) { clearTimeout(estTimer); estTimer = null; }
        ++estSeq;
        st.estLoading = false;
    };

    const box = doc.createElement('div');
    box.className = 'phx-prop-modal';

    const updateEstSlots = () => {
        const cm = readMem(api);
        const s = readSettings(api);
        const about = modalAboutIds();
        const srcSlot = box.querySelector('[data-prop-sources]');
        if (srcSlot) srcSlot.innerHTML = renderSourcePickerHtml(st.sources, st.selectedSources, { prefix: `${prefix}-s`, disabled: st.runBusy, loading: st.estLoading });
        const estSlot = box.querySelector('[data-prop-est]');
        if (estSlot) estSlot.innerHTML = renderEstimateHtml(st.estimate, { loading: st.estLoading, error: st.estError, note: st.estNote, m: cm, settings: s, aboutIds: about });
        const goBtn = box.querySelector('[data-prop-go]');
        if (goBtn) goBtn.disabled = st.runBusy || !!runBlockedReason();
    };

    const refreshEstimate = async () => {
        if (!alive() || st.phase !== 'config') return;
        const mySeq = ++estSeq;
        const blocked = runBlockedReason();
        if (blocked) {
            st.estimate = null; st.estError = ''; st.estNote = blocked; st.estLoading = false;
            updateEstSlots();
            return;
        }
        st.estLoading = true; st.estError = ''; st.estNote = '';
        updateEstSlots();
        try {
            const ro = buildRunOpts(true);
            let res = null;
            if (typeof cfg.run === 'function' || (runFn && kind)) res = await invokeRun(ro);
            else if (api && typeof api.estimateProposalTokens === 'function') res = { ok: true, estimate: api.estimateProposalTokens(ro) };
            if (!alive() || mySeq !== estSeq || st.phase !== 'config') return;
            if (res && res.ok !== false) {
                if (Array.isArray(res.sources) && res.sources.length) {
                    st.sources = res.sources;
                    if (st.selectedSources === null) {
                        const picked = res.sources.filter(s => s && s.selected).map(s => s.id);
                        st.selectedSources = picked;
                        if (!st.sourcesTouched && !usesNarrativeSources(st.fields)) st.baseSelectedSources = picked.slice();
                    }
                } else if (!st.sources && (typeof api?.collectProposalSources === 'function' || typeof api?.propose?.sources === 'function')) {
                    const col = await (typeof api.collectProposalSources === 'function'
                        ? api.collectProposalSources({ selectedOnly: false })
                        : api.propose.sources({ selectedOnly: false }));
                    if (!alive() || mySeq !== estSeq || st.phase !== 'config' || (col && col.aborted)) return;
                    const rows = Array.isArray(col) ? col : (col && Array.isArray(col.sources) ? col.sources : null);
                    if (rows) {
                        st.sources = rows;
                        if (st.selectedSources === null) {
                            const picked = kind === 'secretBrief' ? [] : rows.filter(s => s && s.selected).map(s => s.id);
                            st.selectedSources = picked;
                            if (!st.sourcesTouched && !usesNarrativeSources(st.fields)) st.baseSelectedSources = picked.slice();
                        }
                    }
                }
                st.estimate = res.estimate || null;
            } else if (res && !res.aborted && !res.cancelled) {
                st.estError = res.error || 'Could not estimate tokens.';
            }
        } catch (err) {
            if (alive() && mySeq === estSeq && !isProposalAbort(err) && !(abortCtrl && abortCtrl.signal.aborted)) {
                st.estError = (err && err.message) || String(err);
            }
        } finally {
            if (alive() && mySeq === estSeq) {
                st.estLoading = false;
                if (st.phase === 'config') updateEstSlots();
            }
        }
    };

    const scheduleEstimate = () => {
        if (estTimer) { clearTimeout(estTimer); estTimer = null; }
        ++estSeq;
        if (runBlockedReason()) { refreshEstimate(); return; }
        const goBtn = box.querySelector('[data-prop-go]');
        if (goBtn) goBtn.disabled = st.runBusy;
        estTimer = setTimeout(() => { estTimer = null; refreshEstimate(); }, 180);
        if (estTimer && typeof estTimer.unref === 'function') estTimer.unref();
    };

    const scopeHtml = () => {
        resetFieldContextTokens(tokCtx);
        const cm = readMem(api);
        const s = readSettings(api);
        const about = modalAboutIds();
        const parts = [];
        if (kind === 'batchProfiles') {
            st.ids = filterToCast(st.ids);
            const idSet = new Set(st.ids);
            const bmId = `${prefix}-bm`;
            parts.push(`<div class="phx-fld">
              <div class="phx-fld-head"><span>Characters (${idSet.size}/${cast.length})</span>
                <button type="button" class="menu_button phx-mini" data-prop-ids="all">All</button>
                <button type="button" class="menu_button phx-mini" data-prop-ids="none">None</button>
              </div>
              <div class="phx-chips">${cast.map(([id, lbl], i) => `<label class="checkbox_label" for="${prefix}-ci-${i}"><input type="checkbox" id="${prefix}-ci-${i}" data-prop-cid="${esc(tokValue(tokCtx, id, { force: true }))}" ${idSet.has(id) ? 'checked' : ''}> ${esc(lbl)}</label>`).join('') || '<small class="phx-dim">No characters yet.</small>'}</div>
            </div>
            <div class="phx-fld"><div class="phx-fld-head"><label for="${bmId}">Batch mode</label></div>
              <select class="text_pole" id="${bmId}" data-prop-bmode data-no-assist="1" style="max-width:280px">
                <option value="per-char" ${st.batchMode === 'per-char' ? 'selected' : ''}>One call per character (deeper, multi-call)</option>
                <option value="compact" ${st.batchMode === 'compact' ? 'selected' : ''}>Single compact call (cheaper)</option>
              </select></div>`);
        }
        if (kind === 'profileFill' || kind === 'batchProfiles') {
            const flags = readFillFlags();
            parts.push(renderFillFieldsPickerHtml(st.fields, { prefix: `${prefix}-ff`, includeNarrative: flags.includeNarrative, includeTexting: flags.includeTexting }));
        }
        if (hasThemeTarget) {
            parts.push(renderThemeTargetHtml(cardInfo, st.target, { id: `${prefix}-tgt`, m: cm, settings: s, aboutIds: about }));
            if (kind === 'appTheme') {
                parts.push(`<label class="checkbox_label" for="${prefix}-wd"><input type="checkbox" id="${prefix}-wd" data-prop-design ${st.includeDesign ? 'checked' : ''}> Also propose World Design Brief tokens</label>`);
            }
            const tp = renderThemeProviderNoteHtml(api, st.providerOpts, { prefix: `${prefix}-tp`, aboutIds: about });
            if (tp) parts.push(tp);
        }
        if (kind === 'mystery') {
            parts.push(`<div class="phx-prop-stack">
              <label class="checkbox_label" for="${prefix}-hfm"><input type="checkbox" id="${prefix}-hfm" data-prop-hfm ${st.hideFromMe ? 'checked' : ''}> 🔒 Keep it a mystery to me too (seal identity, truth, motive &amp; endgame)</label>
              <div class="phx-grid2">
                <div class="phx-fld"><div class="phx-fld-head"><label for="${prefix}-dec">Who decides</label></div><select class="text_pole" id="${prefix}-dec" data-prop-dec data-no-assist="1"><option value="ai" ${st.decide === 'ai' ? 'selected' : ''}>AI-developed</option><option value="me" ${st.decide === 'me' ? 'selected' : ''}>Author-written</option></select></div>
                <div class="phx-fld"><div class="phx-fld-head"><label for="${prefix}-hnt">Hint level</label></div><select class="text_pole" id="${prefix}-hnt" data-prop-hnt data-no-assist="1">${HINT_LEVELS.map(([k, l]) => `<option value="${esc(k)}" ${st.hints === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
              </div>
            </div>`);
        }
        if (kind === 'webSeed') {
            const pOpts = cur => `<option value="">(whole cast / any)</option>${cast.map(([id, lbl]) => `<option value="${esc(tokValue(tokCtx, id, { force: true }))}" ${cur === id ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}`;
            parts.push(`<div class="phx-grid2">
              <div class="phx-fld"><div class="phx-fld-head"><label for="${prefix}-wa">Focus character A</label></div><select class="text_pole" id="${prefix}-wa" data-prop-wa data-no-assist="1">${pOpts(st.webA)}</select></div>
              <div class="phx-fld"><div class="phx-fld-head"><label for="${prefix}-wb">Pair with B <small>(optional)</small></label></div><select class="text_pole" id="${prefix}-wb" data-prop-wb data-no-assist="1">${pOpts(st.webB)}</select></div>
            </div>
            <div class="phx-row">
              <label class="checkbox_label" for="${prefix}-wf"><input type="checkbox" id="${prefix}-wf" data-prop-wf ${st.includeFeelings ? 'checked' : ''}> Feelings</label>
              <label class="checkbox_label" for="${prefix}-wk"><input type="checkbox" id="${prefix}-wk" data-prop-wk ${st.includeKnows ? 'checked' : ''}> Knowledge</label>
              <label class="checkbox_label" for="${prefix}-wt"><input type="checkbox" id="${prefix}-wt" data-prop-wt ${st.includeThreads ? 'checked' : ''}> Open threads</label>
            </div>`);
        }
        if (kind === 'arcStages') {
            parts.push(`<div class="phx-note"><small>🛡 <b>Non-destructive:</b> your current stage position, completed stages, journal, and pinned clues are preserved. In “current &amp; upcoming” mode, the current stage’s text can be refined if you tick it.</small></div>
              <div class="phx-fld"><div class="phx-fld-head"><label for="${prefix}-am">Stage mode</label></div><select class="text_pole" id="${prefix}-am" data-prop-amode data-no-assist="1" style="max-width:280px">
                <option value="upcoming" ${st.arcMode === 'upcoming' ? 'selected' : ''}>Replace/refine current &amp; upcoming stages</option>
                <option value="append" ${st.arcMode === 'append' ? 'selected' : ''}>Append new stages at the end</option>
                <option value="all" ${st.arcMode === 'all' ? 'selected' : ''}>Preview full arc (keeps completed safe)</option>
              </select></div>`);
        }
        if (kind === 'castScan') {
            parts.push(`<label class="checkbox_label" for="${prefix}-iw"><input type="checkbox" id="${prefix}-iw" data-prop-iweb ${st.includeWeb ? 'checked' : ''}> Also suggest initial Web feelings &amp; links</label>`);
        }
        return parts.join('');
    };

    const runNow = async () => {
        if (st.runBusy || !alive()) return;
        const blocked = runBlockedReason();
        if (blocked) { safeToast('warning', blocked, api, { aboutIds: modalAboutIds() }); return; }
        clearPendingEstimate();
        st.runBusy = true; st.runError = '';
        if (st.phase === 'config') updateEstSlots();
        const goBtn = box.querySelector('[data-prop-go]');
        if (goBtn) { goBtn.disabled = true; goBtn.textContent = '⏳ Proposing…'; }
        try {
            const ro = buildRunOpts(false);
            const res = await invokeRun(ro);
            if (!alive()) return;
            if (res && res.ok && res.proposal) {
                clearPendingEstimate();
                if (kind === 'profileFill' && narrativeMode && !readFillFlags().includeNarrative) {
                    st.runError = 'Narrative voice fields are unavailable for this profile.';
                    st.runBusy = false;
                    safeToast('info', st.runError, api, { aboutIds: modalAboutIds() });
                    if (st.phase === 'config') render();
                    return;
                }
                st.proposal = sanitizeFillProposal(res.proposal, res.warnings);
                st.rState = null;
                st.phase = 'review';
                st.runBusy = false;
                render();
            } else if (res && !res.aborted && !res.cancelled) {
                st.runError = res.error || 'No proposal returned.';
                st.runBusy = false;
                safeToast('error', st.runError, api, { aboutIds: modalAboutIds() });
                if (st.phase === 'config') render();
            }
        } catch (err) {
            if (alive() && !isProposalAbort(err) && !(abortCtrl && abortCtrl.signal.aborted)) {
                st.runError = (err && err.message) || String(err);
                st.runBusy = false;
                safeToast('error', st.runError, api, { aboutIds: modalAboutIds() });
                if (st.phase === 'config') render();
            }
        } finally {
            st.runBusy = false;
            if (alive()) {
                if (st.phase === 'config') updateEstSlots();
                const gb = box.querySelector('[data-prop-go]');
                if (gb) { gb.disabled = !!runBlockedReason(); gb.textContent = '✨ Propose'; }
            }
        }
    };

    const defaultStarterNote = () => {
        if (!ENABLE_TICKED_KINDS.has(kind)) return '';
        if (kind === 'sharedFeeds') {
            const forceOff = !!(cfg.forceOff ?? params.forceOff);
            return forceOff
                ? 'Proposed shared feeds start OFF unless you enable a feed or tick “Enable ticked starters on apply”.'
                : 'Proposed shared feeds keep their suggested schedule mode (unchecked by default). Tick “Enable ticked starters on apply” to also turn on any ticked feed set to OFF.';
        }
        return 'Starter automations, feeds, and arcs start OFF unless you tick “Enable ticked starters on apply”.';
    };

    const handleMatchedUndo = res => {
        if (!res || !st.undoId || res.id !== st.undoId) return false;
        st.undone = true;
        st.result = null;
        st.undoId = '';
        if (st.rState && st.rState.lastUndoId === res.id) {
            st.rState.lastUndoId = '';
            st.rState.lastApply = null;
            st.rState.lastAppliedCount = 0;
            st.rState.undone = true;
        }
        return true;
    };

    const canRun = !!(kind && runFn) || typeof cfg.run === 'function';
    const render = () => {
        if (revCtrl) { revCtrl.destroy(); revCtrl = null; }
        if (unbindCfgUndo) { unbindCfgUndo(); unbindCfgUndo = null; }
        const cm = readMem(api);
        const s = readSettings(api);
        const curAbout = modalAboutIds();
        cardInfo = readCardInfo();
        cast = visibleCastList(api);
        tokCtx = createFieldContext(api, { prefix: `${prefix}-tk`, dkeyPrefix: prefix });
        const title = safeProseText(cm, cfg.title || (st.proposal && st.proposal.title) || (kind ? `✨ ${kind}` : '✨ AI proposal'), s, { aboutIds: curAbout });
        const subtitle = cfg.subtitle ? safeProseText(cm, cfg.subtitle, s, { aboutIds: curAbout }) : '';
        if (st.phase === 'config') {
            const blocked = runBlockedReason();
            box.innerHTML = `<div class="phx-prop-head"><h3>${esc(title)}</h3>${subtitle ? `<small class="phx-dim">${esc(subtitle)}</small>` : ''}</div>
              <div class="phx-prop-config" data-prop-config>
                <div class="phx-fld"><div class="phx-fld-head"><span>Sources to read</span><small class="phx-dim">Nothing is sent until you click Propose.</small></div>
                  <div data-prop-sources>${renderSourcePickerHtml(st.sources, st.selectedSources, { prefix: `${prefix}-s`, disabled: st.runBusy, loading: st.estLoading })}</div>
                </div>
                <div data-prop-scope>${scopeHtml()}</div>
                <div class="phx-fld"><div class="phx-fld-head"><label for="${prefix}-dir">Direction <small>(optional)</small></label></div>
                  <input class="text_pole" type="text" id="${prefix}-dir" data-prop-dir data-no-assist="1" value="${esc(st.direction)}" placeholder="${esc(cfg.directionPlaceholder || 'e.g. keep it grounded, focus on the harbor rivalry')}">
                </div>
                <div data-prop-est>${renderEstimateHtml(st.estimate, { loading: st.estLoading, error: st.estError, note: st.estNote || blocked, m: cm, settings: s, aboutIds: curAbout })}</div>
                ${st.runError ? `<div class="phx-prop-warn"><small class="phx-warn">⚠ ${esc(safeErrorText(cm, st.runError, s, { aboutIds: curAbout }))}</small></div>` : ''}
                <div class="phx-row">
                  <button type="button" class="menu_button phx-prop-go" data-prop-go ${st.runBusy || blocked ? 'disabled' : ''}>${st.runBusy ? '⏳ Proposing…' : '✨ Propose'}</button>
                  ${st.proposal ? '<button type="button" class="menu_button phx-mini" data-prop-back>← Back to review</button>' : ''}
                </div>
                <div data-prop-cfg-undo>${renderUndoBarHtml(api, { dkey: `${prefix}-cundo`, aboutIds: curAbout })}</div>
              </div>`;
            const uSlot = box.querySelector('[data-prop-cfg-undo]');
            if (uSlot) unbindCfgUndo = bindUndoBar(uSlot, api, {
                alive,
                aboutIds: modalAboutIds,
                onUndo: async res => {
                    handleMatchedUndo(res);
                    uSlot.innerHTML = renderUndoBarHtml(api, { dkey: `${prefix}-cundo`, aboutIds: modalAboutIds() });
                    if (typeof cfg.onUndo === 'function') await cfg.onUndo(res);
                },
            });
        } else {
            let rState = (st.rState && st.rState.proposal === st.proposal) ? st.rState : null;
            if (rState) {
                rState.extraAboutIds = curAbout;
                rState.enableTicked = st.enableTicked;
                rState.target = st.target;
                refreshReviewContext(rState, api);
            } else {
                rState = createReviewState(st.proposal, api, {
                    prefix: `${prefix}-rv`,
                    dkeyPrefix: `${prefix}-rv`,
                    aboutIds: curAbout,
                    enableTicked: st.enableTicked,
                    showEnableTicked: cfg.showEnableTicked != null ? !!cfg.showEnableTicked : ENABLE_TICKED_KINDS.has(kind),
                    target: st.target,
                    showTarget: hasThemeTarget,
                    canRerun: cfg.canRerun != null ? !!cfg.canRerun : (canRun && !cfg.noRerun),
                    canConfigure: canRun && !cfg.noRerun,
                    applyLabel: cfg.applyLabel || 'Apply ticked',
                    starterNote: cfg.starterNote || defaultStarterNote(),
                });
                st.rState = rState;
            }
            const allowNoMem = !!(cfg.allowNoMem || (!cm && st.proposal && isPlain(st.proposal.meta) && st.proposal.meta.allowNoMem));
            const mergedApplyOpts = safeShallowMerge({ allowNoMem }, cfg.applyOpts);
            if (!cm && allowNoMem) mergedApplyOpts.allowNoMem = true;
            if (narrativeMode && mergedApplyOpts.narrativeMode === undefined) mergedApplyOpts.narrativeMode = true;
            const applyHandler = isFillKind ? async ({ proposal: p, items: chosen, opts: ao }) => {
                const flagsNow = readFillFlags();
                const propNarrMode = narrativeMode || !!(p && isPlain(p.meta) && p.meta.narrativeMode === true);
                const safeItems = filterProfileFillItems(chosen, readMem(api), {
                    kind,
                    targetId,
                    narrativeMode: propNarrMode,
                    allowNarrative: flagsNow.includeNarrative,
                    allowEntityTexting: kind === 'batchProfiles',
                });
                if (!safeItems.length) {
                    return { ok: false, appliedCount: 0, error: 'Selected fields are no longer available for this profile.' };
                }
                if (typeof cfg.apply === 'function') return cfg.apply({ proposal: p, items: safeItems, opts: ao });
                if (api && typeof api.applyProposal === 'function') return api.applyProposal(p, safeItems, ao);
                if (api && api.propose && typeof api.propose.apply === 'function') return api.propose.apply(p, safeItems, ao);
                return { ok: false, error: 'Apply API unavailable.' };
            } : cfg.apply;
            box.innerHTML = `<div class="phx-prop-head"><h3>${esc(title)}</h3>${subtitle ? `<small class="phx-dim">${esc(subtitle)}</small>` : ''}</div><div data-prop-rev-host>${renderProposalReview(st.proposal, api, { state: rState })}</div>`;
            const rHost = box.querySelector('[data-prop-rev-host]');
            revCtrl = bindProposalReview(rHost, api, rState, {
                alive,
                openMap,
                allowNoMem,
                apply: applyHandler,
                applyOpts: mergedApplyOpts,
                onEnableChange: v => { st.enableTicked = v; },
                onTargetChange: v => { st.target = v; },
                onRerun: () => runNow(),
                onConfigure: () => { clearPendingEstimate(); st.phase = 'config'; render(); refreshEstimate(); },
                onApplied: async (res, prop, items) => {
                    st.applied = true;
                    st.undone = false;
                    st.appliedCount = res.appliedCount ?? items.length;
                    st.undoId = res.undoId || '';
                    st.result = res.result ?? null;
                    st.lastApply = res;
                    if (typeof cfg.onApplied === 'function') await cfg.onApplied(res, prop, items);
                },
                onUndo: async res => {
                    handleMatchedUndo(res);
                    if (typeof cfg.onUndo === 'function') await cfg.onUndo(res);
                },
            });
        }
        if (detailsCtrl && typeof detailsCtrl.destroy === 'function') detailsCtrl.destroy();
        detailsCtrl = bindDetailsMemory(box, openMap, { apply: true });
    };

    const syncNarrativeSources = (prevFields, nextFields) => {
        if (!isFillKind || st.sourcesTouched) return;
        const had = usesNarrativeSources(prevFields);
        const has = usesNarrativeSources(nextFields);
        if (had === has) return;
        if (has) {
            if (Array.isArray(st.selectedSources)) {
                st.baseSelectedSources = st.selectedSources.slice();
            } else if (Array.isArray(st.sources)) {
                st.baseSelectedSources = st.sources.filter(r => r && r.selected).map(r => r.id);
            }
            st.selectedSources = defaultNarrativeFillSources(api);
        } else {
            st.selectedSources = Array.isArray(st.baseSelectedSources) ? st.baseSelectedSources.slice() : null;
        }
        const srcSlot = box.querySelector('[data-prop-sources]');
        if (srcSlot) srcSlot.innerHTML = renderSourcePickerHtml(st.sources, st.selectedSources, { prefix: `${prefix}-s`, disabled: st.runBusy, loading: st.estLoading });
    };
    const onCfgInput = ev => {
        const t = ev && ev.target;
        if (st.phase !== 'config' || !t || !t.dataset) return;
        if (t.dataset.propDir !== undefined) { st.direction = String(t.value ?? ''); scheduleEstimate(); }
    };
    const onCfgChange = ev => {
        const t = ev && ev.target;
        if (st.phase !== 'config' || !t || !t.dataset) return;
        if (t.dataset.propSrc !== undefined) {
            let seed;
            if (Array.isArray(st.selectedSources)) {
                seed = st.selectedSources;
            } else {
                const allEls = typeof box.querySelectorAll === 'function' ? [...box.querySelectorAll('[data-prop-sources] [data-prop-src]')] : [];
                seed = allEls.length
                    ? allEls.filter(x => x.checked).map(x => x.dataset && x.dataset.propSrc).filter(Boolean)
                    : (Array.isArray(st.sources) ? st.sources.filter(r => r && r.selected).map(r => r.id) : []);
            }
            const set = new Set(seed);
            if (t.checked) set.add(t.dataset.propSrc); else set.delete(t.dataset.propSrc);
            st.selectedSources = [...set];
            st.sourcesTouched = true;
            scheduleEstimate();
        } else if (t.dataset.propField !== undefined) {
            const flags = readFillFlags();
            if (!flags.includeNarrative && NARRATIVE_FILL_SET.has(t.dataset.propField)) return;
            if (!flags.includeTexting && t.dataset.propField === 'texting') return;
            const prev = st.fields;
            const set = new Set(st.fields);
            if (t.checked) set.add(t.dataset.propField); else set.delete(t.dataset.propField);
            st.fields = filterAllowedFields([...set], flags);
            st.fieldsTouched = true;
            syncNarrativeSources(prev, st.fields);
            const sc = box.querySelector('[data-prop-scope]');
            if (sc) sc.innerHTML = scopeHtml();
            scheduleEstimate();
        } else if (t.dataset.propCid !== undefined) {
            const cid = untokValue(tokCtx, t.dataset.propCid);
            if (cid === undefined) return;
            const set = new Set(st.ids);
            if (t.checked) set.add(cid); else set.delete(cid);
            st.ids = filterToCast([...set]);
            const sc = box.querySelector('[data-prop-scope]');
            if (sc) sc.innerHTML = scopeHtml();
            scheduleEstimate();
        } else if (t.dataset.propBmode !== undefined) { st.batchMode = t.value === 'compact' ? 'compact' : 'per-char'; scheduleEstimate(); }
        else if (t.dataset.propTarget !== undefined) { st.target = (t.value === 'card' && cardInfo && cardInfo.available) ? 'card' : 'chat'; scheduleEstimate(); }
        else if (t.dataset.propDesign !== undefined) { st.includeDesign = !!t.checked; scheduleEstimate(); }
        else if (t.dataset.propTp !== undefined) {
            const pk = t.dataset.propTp;
            const f = allowedThemeProviderFields(api).get(pk);
            if (!f) return;
            st.providerOpts[pk] = (f.type === 'boolean' || t.type === 'checkbox') ? !!t.checked : String(t.value ?? '');
            scheduleEstimate();
        }
        else if (t.dataset.propHfm !== undefined) { st.hideFromMe = !!t.checked; scheduleEstimate(); }
        else if (t.dataset.propDec !== undefined) { st.decide = t.value === 'me' ? 'me' : 'ai'; scheduleEstimate(); }
        else if (t.dataset.propHnt !== undefined) { st.hints = t.value; scheduleEstimate(); }
        else if (t.dataset.propWa !== undefined) { const v = untokValue(tokCtx, t.value); if (v === undefined) return; st.webA = String(v); scheduleEstimate(); }
        else if (t.dataset.propWb !== undefined) { const v = untokValue(tokCtx, t.value); if (v === undefined) return; st.webB = String(v); scheduleEstimate(); }
        else if (t.dataset.propWf !== undefined) { st.includeFeelings = !!t.checked; scheduleEstimate(); }
        else if (t.dataset.propWk !== undefined) { st.includeKnows = !!t.checked; scheduleEstimate(); }
        else if (t.dataset.propWt !== undefined) { st.includeThreads = !!t.checked; scheduleEstimate(); }
        else if (t.dataset.propAmode !== undefined) { st.arcMode = t.value; scheduleEstimate(); }
        else if (t.dataset.propIweb !== undefined) { st.includeWeb = !!t.checked; scheduleEstimate(); }
    };
    const onCfgClick = async ev => {
        const t = ev && ev.target;
        if (st.phase !== 'config' || !t || typeof t.closest !== 'function') return;
        const ff = t.closest('[data-prop-ff]');
        if (ff) {
            const mode = ff.dataset.propFf;
            const flags = readFillFlags();
            if (mode === 'narrative' && !flags.includeNarrative) return;
            if (mode !== 'all' && mode !== 'core' && mode !== 'narrative' && mode !== 'none') return;
            const prev = st.fields;
            const allList = flags.includeNarrative ? ALL_FILL_FIELDS : FILL_FIELDS;
            const rawNext = mode === 'all' ? allList.map(([k]) => k)
                : mode === 'core' ? coreFillFields()
                : mode === 'narrative' ? narrativeFillFields()
                : [];
            st.fields = filterAllowedFields(rawNext, flags);
            st.fieldsTouched = true;
            syncNarrativeSources(prev, st.fields);
            const sc = box.querySelector('[data-prop-scope]');
            if (sc) sc.innerHTML = scopeHtml();
            scheduleEstimate();
            return;
        }
        const idsBtn = t.closest('[data-prop-ids]');
        if (idsBtn) {
            st.ids = idsBtn.dataset.propIds === 'all' ? cast.map(([id]) => id) : [];
            const sc = box.querySelector('[data-prop-scope]');
            if (sc) sc.innerHTML = scopeHtml();
            scheduleEstimate();
            return;
        }
        if (t.closest('[data-prop-back]') && st.proposal) { clearPendingEstimate(); st.phase = 'review'; render(); return; }
        const go = t.closest('[data-prop-go]');
        if (go && !go.disabled) await runNow();
    };

    let cleaned = false;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        closed = true;
        if (abortCtrl && !abortCtrl.signal.aborted) { try { abortCtrl.abort(); } catch (_e) { /* */ } }
        if (estTimer) { clearTimeout(estTimer); estTimer = null; }
        if (revCtrl) { revCtrl.destroy(); revCtrl = null; }
        if (unbindCfgUndo) { unbindCfgUndo(); unbindCfgUndo = null; }
        if (detailsCtrl && typeof detailsCtrl.destroy === 'function') { try { detailsCtrl.destroy(); } catch (_e) { /* */ } detailsCtrl = null; }
        if (unbindTips && typeof unbindTips.destroy === 'function') { try { unbindTips.destroy(); } catch (_e) { /* */ } }
        else if (typeof unbindTips === 'function') { try { unbindTips(); } catch (_e) { /* */ } }
        if (typeof box.removeEventListener === 'function') {
            box.removeEventListener('input', onCfgInput);
            box.removeEventListener('change', onCfgChange);
            box.removeEventListener('click', onCfgClick);
        }
    };

    try {
        box.addEventListener('input', onCfgInput);
        box.addEventListener('change', onCfgChange);
        box.addEventListener('click', onCfgClick);
        unbindTips = bindTooltips(box);

        render();
        if (st.phase === 'config') {
            if (cfg.skipConfig) {
                await runNow();
                if (!alive()) return abortedResult(st.proposal);
            } else {
                refreshEstimate();
            }
        }

        const c = stCtx();
        if (!alive() || !c || typeof c.callGenericPopup !== 'function' || !c.POPUP_TYPE) {
            return abortedResult(st.proposal);
        }
        const useConfirm = !!(cfg.confirmOnOk && st.phase === 'review');
        const popupType = useConfirm ? c.POPUP_TYPE.CONFIRM : c.POPUP_TYPE.TEXT;
        const popupOpts = useConfirm
            ? { okButton: cfg.applyLabel || 'Apply ticked', cancelButton: 'Cancel', wide: true, large: true, allowVerticalScrolling: true, onClosing: () => true }
            : { okButton: 'Close', wide: true, large: true, allowVerticalScrolling: true, onClosing: () => { cleanup(); return true; } };
        const ok = await c.callGenericPopup(box, popupType, '', popupOpts);
        if (useConfirm && ok && (!st.applied || st.undone) && revCtrl && alive()) {
            await revCtrl.applyTicked({ allowDetached: true });
        }
    } finally {
        cleanup();
    }
    const isApplied = st.applied && !st.undone;
    return {
        ok: true,
        applied: isApplied,
        appliedCount: isApplied ? st.appliedCount : 0,
        undoId: isApplied ? st.undoId : '',
        result: isApplied ? st.result : null,
        proposal: st.proposal,
        lastApply: st.lastApply,
        undone: st.undone,
    };
}

export { cloneClean, safeText, hasTextSpoiler, REDACTED_TEXT };

// Manager tab for Lorebook automation (settings per source/character + editable Lore inbox WI levers).
// Plot Arcs (formerly Quests) lives in ui-arcs.js and is re-exported here for compatibility.
import { esc } from './engine.js';
import {
    LORE_SOURCES, STRATEGIES, POSITIONS, LOGICS, RECURSION, LORE_ROLES, LORE_LEVER_FIELDS,
    defaultLoreSettings, readLoreDraftLevers, applyLoreDraftPatch,
} from './lore.js';
import { isSafeKey } from './ai-propose.js';
import { advGroup, captureUiState, restoreUiState } from './ui-helpers.js';
import { isHiddenMystery, hiddenMysteryIds, hostAliveGuard } from './ui-studio.js';
import { parseNumericInput, isHiddenCharId, hasOwn } from './ui-propose-fields.js';
import { hasOverriddenApiMethod, makeAlive, readMem, safeToast, safeText, hasTextSpoiler, REDACTED_TEXT } from './ui-propose.js';
const LORE_OP_LABEL = { patch: '✏️ Patch', prepend: '⤴ Prepend to', append: '⤵ Append to', edit: '📝 Rewrite', delete: '🗑 Delete' };
const loreOpNote = (it, red = x => x) => { const op = it && it.op; if (!op || !op.action || op.action === 'add') return ''; return `${LORE_OP_LABEL[op.action] || op.action} existing entry #${op.uid}${op.title ? ` “${red(String(op.title).slice(0, 60))}”` : ''}${op.anchor ? ` · anchor “${red(op.anchor)}”` : ''}${op.canon ? ' · ⚓ CANON' : ''}`; };
export { renderQuestsTab } from './ui-arcs.js';

const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
const CHAR_LORE_BASE = { on: undefined, book: '', autoApprove: undefined, strategy: 'inherit', position: 'inherit', depth: '', order: '', recursion: 'inherit', sticky: '', cooldown: '', delay: '', probability: '', scanDepth: '', wholeWords: 'inherit', caseSensitive: 'inherit', secondary: 'inherit', logic: 'inherit' };
const LORE_ADV_KEYS = ['depth', 'order', 'recursion', 'sticky', 'cooldown', 'delay', 'probability', 'scanDepth', 'wholeWords', 'caseSensitive', 'secondary', 'logic'];
const LEVER_SET = new Set(LORE_LEVER_FIELDS);
const NUM_BOUNDS = Object.assign(Object.create(null), {
    depth: [0, 999, false],
    order: [-10000, 100000, false],
    probability: [0, 100, false],
    sticky: [0, 9999, false],
    cooldown: [0, 9999, false],
    delay: [0, 9999, false],
    scanDepth: [0, 9999, true],
});
const NONE_WARN = 'No knowers selected — defaulted to nobody (__none__) so this entry stays gated.';
const triOf = v => (v === true || v === 'yes' ? 'yes' : (v === false || v === 'no' ? 'no' : 'auto'));
const triToVal = v => (v === 'yes' ? true : (v === 'no' ? false : null));
const loreAbout = (m, it) => (m && it ? hiddenMysteryIds(m, [it.charId, ...(Array.isArray(it.knowers) ? it.knowers : [])]) : []);
const normKnowers = arr => [...new Set((Array.isArray(arr) ? arr : []).map(String).filter(x => x && x !== '__none__'))].sort();
const sameKnowers = (a, b) => {
    const na = normKnowers(a);
    const nb = normKnowers(b);
    return na.length === nb.length && na.every((v, i) => v === nb[i]);
};

function getLevers(api, it) {
    try {
        if (api && typeof api.readLoreDraftLevers === 'function') return api.readLoreDraftLevers(it);
    } catch (_e) { /* */ }
    return readLoreDraftLevers(it);
}

function visibleLoreCast(api, m) {
    if (!m || !m.cast || typeof m.cast !== 'object') return [];
    let sys = new Set();
    try { const e = api && typeof api.E === 'function' ? api.E() : null; if (e && e.SYSTEM_IDS) sys = e.SYSTEM_IDS; } catch (_e) { /* */ }
    return Object.keys(m.cast)
        .filter(id => isSafeKey(id) && !sys.has(id) && m.cast[id] && !isHiddenMystery(m.cast[id]) && !hasTextSpoiler(m, id))
        .map(id => [id, safeText(m, m.cast[id].name || id)])
        .sort((a, b) => a[1].localeCompare(b[1]));
}

function hiddenKnowersOf(m, knowers) {
    return (Array.isArray(knowers) ? knowers : []).filter(k => k !== 'public' && k !== 'narrator' && k !== '__none__' && (isHiddenCharId(m, k) || hasTextSpoiler(m, k)));
}

/** Render editable World Info levers for a pending lore-inbox draft. */
export function loreDraftLeversHtml(it, api, { dkeyPrefix = 'lore-wi', idPrefix = 'phx-lw', warnings = [] } = {}) {
    if (!it) return '';
    const m = readMem(api);
    const lv = getLevers(api, it);
    const slug = String(it.id || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const pfx = `${idPrefix}-${slug}`;
    const fld = (k, label, ctrl, cls = '') => `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><label for="${esc(pfx)}-${k}">${label}</label></div>${ctrl}</div>`;
    const about = loreAbout(m, it);
    const txtVal = raw => {
        const s = String(raw ?? '');
        const hid = hasTextSpoiler(m, s, { aboutIds: about, includeSecretNames: true });
        return { shown: hid ? REDACTED_TEXT : s, hid };
    };
    const cm = txtVal(lv.comment);
    const bk = txtVal(lv.book);
    const ct = txtVal(lv.content);
    const ks = txtVal((lv.keys || []).join(', '));
    const sk = txtVal((lv.secondaryKeys || []).join(', '));
    const knowers = Array.isArray(lv.knowers) ? lv.knowers : [];
    const hidKn = hiddenKnowersOf(m, knowers);
    const cast = visibleLoreCast(api, m);
    const knOpts = [['public', '🌍 Public'], ['narrator', '👁 Narrator only'], ...cast];
    const allWarns = [...(Array.isArray(warnings) ? warnings : [])];
    if (knowers.includes('__none__') && !allWarns.some(w => /__none__|nobody/i.test(String(w)))) allWarns.push(NONE_WARN);
    const strats = STRATEGIES.filter(([v]) => v !== 'auto');
    const posList = POSITIONS.filter(([v]) => v !== 'auto');
    const logics = LOGICS.filter(([v]) => v !== 'auto');
    const recs = RECURSION.filter(([v]) => v !== 'auto');
    const roles = (api && Array.isArray(api.LORE_ROLES)) ? api.LORE_ROLES : LORE_ROLES;
    const numIn = (k, val, ph = '') => {
        const [mn, mx] = NUM_BOUNDS[k];
        const shown = val === null || val === undefined || val === '' ? '' : String(val);
        return `<input class="text_pole" type="number" id="${esc(pfx)}-${k}" data-le="${k}" min="${mn}" max="${mx}" step="1" value="${esc(shown)}" placeholder="${esc(ph)}" data-no-assist="1">`;
    };
    const triSel = (k, val) => `<select class="text_pole" id="${esc(pfx)}-${k}" data-le="${k}" data-no-assist="1">${[['auto', 'Auto (default)'], ['yes', 'Yes'], ['no', 'No']].map(([v, l]) => opt(v, triOf(val), l)).join('')}</select>`;
    return `<div class="phx-lore-wi" data-lore-wi>
      <div class="phx-grid2">
        ${fld('comment', 'Title / comment', `<input class="text_pole" type="text" id="${esc(pfx)}-comment" data-le="comment"${cm.hid ? ' data-le-redacted="1"' : ''} value="${esc(cm.shown)}" data-no-assist="1">`)}
        ${fld('book', 'Lorebook', `<input class="text_pole" type="text" id="${esc(pfx)}-book" data-le="book"${bk.hid ? ' data-le-redacted="1"' : ''} value="${esc(bk.shown)}" data-no-assist="1">`)}
      </div>
      ${fld('content', 'Entry content', `<textarea class="text_pole" rows="3" id="${esc(pfx)}-content" data-le="content"${ct.hid ? ' data-le-redacted="1"' : ''} data-no-assist="1">${esc(ct.shown)}</textarea>`)}
      <div class="phx-grid2">
        ${fld('keys', 'Keywords <small>(comma-separated)</small>', `<input class="text_pole" type="text" id="${esc(pfx)}-keys" data-le="keys"${ks.hid ? ' data-le-redacted="1"' : ''} value="${esc(ks.shown)}" data-no-assist="1">`)}
        ${fld('secondaryKeys', 'Secondary keywords', `<input class="text_pole" type="text" id="${esc(pfx)}-secondaryKeys" data-le="secondaryKeys"${sk.hid ? ' data-le-redacted="1"' : ''} value="${esc(sk.shown)}" placeholder="(none)" data-no-assist="1">`)}
        ${fld('strategy', 'Strategy', `<select class="text_pole" id="${esc(pfx)}-strategy" data-le="strategy" data-no-assist="1">${strats.map(([v, l]) => opt(v, lv.strategy, l)).join('')}</select>`)}
        ${fld('position', 'Position', `<select class="text_pole" id="${esc(pfx)}-position" data-le="position" data-no-assist="1">${posList.map(([v, l]) => opt(v, lv.position, l)).join('')}</select>`)}
      </div>
      <div class="phx-row">
        <label class="checkbox_label" for="${esc(pfx)}-enabled"><input type="checkbox" id="${esc(pfx)}-enabled" data-le="enabled" ${lv.enabled !== false ? 'checked' : ''}> Enabled</label>
      </div>
      <div class="phx-fld">
        <div class="phx-fld-head"><span>Knowers <small>(knowledge gate)</small></span>${hidKn.length ? `<span class="phx-badge phx-badge-est" data-le-hidden-kn>+${hidKn.length} hidden mystery preserved</span>` : ''}</div>
        <div class="phx-chips">${knOpts.map(([v, l], i) => `<label class="checkbox_label" for="${esc(pfx)}-kn-${i}"><input type="checkbox" id="${esc(pfx)}-kn-${i}" data-le-kn="${esc(v)}" ${knowers.includes(v) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>
      </div>
      <div class="phx-lore-wi-warn" data-lore-warn>${allWarns.map(w => `<div><small class="phx-warn">⚠ ${esc(safeText(m, w, { aboutIds: about, includeSecretNames: true }))}</small></div>`).join('')}</div>
      <details class="phx-lore-wi-adv" data-dkey="${esc(dkeyPrefix)}-${esc(it.id)}">
        <summary><small>Advanced World Info levers (depth, role, order, logic, recursion, timing)</small></summary>
        <div class="phx-grid2" style="margin-top:6px">
          ${fld('depth', 'Depth', numIn('depth', lv.depth))}
          ${fld('role', 'Role (at depth)', `<select class="text_pole" id="${esc(pfx)}-role" data-le="role" data-no-assist="1">${roles.map(([v, l]) => opt(v, lv.role ?? 0, l)).join('')}</select>`)}
          ${fld('order', 'Order', numIn('order', lv.order))}
          ${fld('logic', 'Secondary logic', `<select class="text_pole" id="${esc(pfx)}-logic" data-le="logic" data-no-assist="1">${logics.map(([v, l]) => opt(v, lv.logic, l)).join('')}</select>`)}
          ${fld('recursion', 'Recursion', `<select class="text_pole" id="${esc(pfx)}-recursion" data-le="recursion" data-no-assist="1">${recs.map(([v, l]) => opt(v, lv.recursion, l)).join('')}</select>`)}
          ${fld('probability', 'Probability %', numIn('probability', lv.probability))}
          ${fld('sticky', 'Sticky', numIn('sticky', lv.sticky))}
          ${fld('cooldown', 'Cooldown', numIn('cooldown', lv.cooldown))}
          ${fld('delay', 'Delay', numIn('delay', lv.delay))}
          ${fld('scanDepth', 'Scan depth <small>(blank = default)</small>', numIn('scanDepth', lv.scanDepth, 'default'))}
          ${fld('wholeWords', 'Whole words', triSel('wholeWords', lv.wholeWords))}
          ${fld('caseSensitive', 'Case-sensitive', triSel('caseSensitive', lv.caseSensitive))}
        </div>
      </details>
    </div>`;
}

function readSingleLever(el, lv) {
    const k = el.dataset && el.dataset.le;
    if (!isSafeKey(k) || !LEVER_SET.has(k)) return { ok: false };
    if (k === 'enabled') return { ok: true, key: k, value: !!el.checked };
    if (hasOwn(NUM_BOUNDS, k)) {
        const [min, max, allowBlank] = NUM_BOUNDS[k];
        const p = parseNumericInput(el, { allowBlank, integer: true, min, max });
        if (!p.ok) {
            el.value = (lv[k] === null || lv[k] === undefined) ? '' : String(lv[k]);
            return { ok: false };
        }
        if (p.value !== null && String(el.value).trim() !== String(p.value)) el.value = String(p.value);
        return { ok: true, key: k, value: p.value };
    }
    if (k === 'role') {
        const raw = String(el.value ?? '').trim();
        const n = raw === '' ? NaN : Number(raw);
        if (![0, 1, 2].includes(n)) {
            el.value = String(lv.role ?? 0);
            return { ok: false };
        }
        return { ok: true, key: k, value: n };
    }
    if (k === 'wholeWords' || k === 'caseSensitive') return { ok: true, key: k, value: triToVal(el.value) };
    const raw = String(el.value ?? '');
    if (el.dataset.leRedacted === '1' && raw.trim() === REDACTED_TEXT) return { ok: false };
    if (k === 'keys' || k === 'secondaryKeys') {
        return { ok: true, key: k, value: raw.split(',').map(x => x.trim()).filter(Boolean), raw };
    }
    return { ok: true, key: k, value: raw };
}

function isLeverChanged(r, lv) {
    const k = r.key;
    if (k === 'enabled') return r.value !== (lv.enabled !== false);
    if (hasOwn(NUM_BOUNDS, k)) {
        const prev = (lv[k] === null || lv[k] === undefined || lv[k] === '') ? null : Number(lv[k]);
        return r.value !== prev;
    }
    if (k === 'role') return r.value !== (lv.role ?? 0);
    if (k === 'wholeWords' || k === 'caseSensitive') {
        const prev = lv[k] === true ? true : (lv[k] === false ? false : null);
        return r.value !== prev;
    }
    if (k === 'keys' || k === 'secondaryKeys') {
        const prevRaw = (Array.isArray(lv[k]) ? lv[k] : []).join(', ');
        return r.raw !== prevRaw;
    }
    return r.value !== String(lv[k] ?? '');
}

/** Restore a numeric `[data-le]` input on `focusout` when blank (non-nullable) or `validity.badInput`. */
export function restoreLoreDraftInput(target, it, api) {
    if (!target || !it || !target.dataset) return false;
    const k = target.dataset.le;
    if (!isSafeKey(k) || !hasOwn(NUM_BOUNDS, k)) return false;
    const [min, max, allowBlank] = NUM_BOUNDS[k];
    const p = parseNumericInput(target, { allowBlank, integer: true, min, max });
    if (p.ok) return false;
    const lv = getLevers(api, it);
    target.value = (lv[k] === null || lv[k] === undefined) ? '' : String(lv[k]);
    return true;
}

function readKnowersFromCard(card, it, m, lv = null) {
    const boxes = card.querySelectorAll('[data-le-kn]');
    if (!boxes.length) return undefined;
    const picked = [];
    for (const cb of boxes) {
        const v = cb.dataset.leKn;
        if (cb.checked && isSafeKey(v)) picked.push(v);
    }
    const hid = hiddenKnowersOf(m, lv ? lv.knowers : it.knowers);
    return [...new Set([...picked, ...hid])];
}

/** Collect a validated WI lever patch containing only levers changed from `it` (unless `onlyChanged: false`). */
export function readLoreDraftPatchFromDom(card, it, api, { onlyChanged = true } = {}) {
    const patch = {};
    if (!card || !it || typeof card.querySelectorAll !== 'function') return patch;
    const lv = getLevers(api, it);
    for (const el of card.querySelectorAll('[data-le]')) {
        const r = readSingleLever(el, lv);
        if (r.ok && (!onlyChanged || isLeverChanged(r, lv))) patch[r.key] = r.value;
    }
    const kn = readKnowersFromCard(card, it, readMem(api), lv);
    if (kn !== undefined && (!onlyChanged || !sameKnowers(kn, lv.knowers))) patch.knowers = kn;
    return patch;
}

function renderWarnSlot(card, m, warnings, levers, about = null) {
    const slot = card && typeof card.querySelector === 'function' ? card.querySelector('[data-lore-warn]') : null;
    if (!slot) return;
    const list = [...(Array.isArray(warnings) ? warnings : [])];
    if (levers && Array.isArray(levers.knowers) && levers.knowers.includes('__none__') && !list.some(w => /__none__|nobody/i.test(String(w)))) {
        list.push(NONE_WARN);
    }
    slot.innerHTML = list.map(w => `<div><small class="phx-warn">⚠ ${esc(safeText(m, w, { aboutIds: about, includeSecretNames: true }))}</small></div>`).join('');
}

/** Apply a single `change` event from `[data-le]` or `[data-le-kn]` onto a pending lore draft. */
export function applyLoreDraftInput(card, target, it, api) {
    if (!card || !target || !it || !target.dataset) return { handled: false };
    if (target.dataset.le === undefined && target.dataset.leKn === undefined) return { handled: false };
    const m = readMem(api);
    const about = loreAbout(m, it);
    const lv = getLevers(api, it);
    const patch = {};
    if (target.dataset.leKn !== undefined) {
        const kn = readKnowersFromCard(card, it, m, lv);
        if (kn !== undefined) patch.knowers = kn;
    } else {
        const r = readSingleLever(target, lv);
        if (!r.ok) return { handled: true, ok: false, warnings: [] };
        if (target.dataset.leRedacted === '1') delete target.dataset.leRedacted;
        patch[r.key] = r.value;
    }
    let res = null;
    if (api && typeof api.updateLoreDraft === 'function') {
        res = api.updateLoreDraft(it.id, patch);
    } else {
        res = applyLoreDraftPatch(it, patch, { cast: m && m.cast });
        if (res && res.ok && api?.state?.memory?.save) api.state.memory.save();
    }
    const warns = (res && Array.isArray(res.warnings)) ? res.warnings : [];
    renderWarnSlot(card, m, warns, (res && res.levers) || getLevers(api, it), about);
    if (res && res.ok === false && res.error) safeToast('warning', res.error, api, { aboutIds: about, isError: true });
    return { handled: true, ok: !!(res && res.ok), warnings: warns, res };
}

/** Approve a pending lore draft with dirty DOM WI lever edits, surfacing returned warnings. */
export async function approveLoreDraftFromCard(card, it, api, { alive = null } = {}) {
    const isAlive = alive || makeAlive(api);
    if (!isAlive() || !it) return { ok: false, aborted: true };
    const m = readMem(api);
    const about = loreAbout(m, it);
    const lv = getLevers(api, it);
    const patch = readLoreDraftPatchFromDom(card, it, api, { onlyChanged: true });
    const hasPatch = Object.keys(patch).length > 0;
    const useLegacy = !api || typeof api.approveLore !== 'function'
        || (hasOverriddenApiMethod(api, 'writeLore') && !hasOverriddenApiMethod(api, 'approveLore'));
    let warns = [];
    let res = null;
    if (useLegacy) {
        if (hasPatch) {
            let up = null;
            if (api && typeof api.updateLoreDraft === 'function') {
                up = api.updateLoreDraft(it.id, patch);
            } else {
                up = applyLoreDraftPatch(it, patch, { cast: m && m.cast });
                if (up && up.ok && api?.state?.memory?.save) api.state.memory.save();
            }
            if (up && Array.isArray(up.warnings)) warns = [...up.warnings];
            renderWarnSlot(card, m, warns, (up && up.levers) || getLevers(api, it), about);
            if (up && up.ok === false) {
                safeToast('error', up.error || 'Invalid lore entry settings.', api, { aboutIds: about });
                return up;
            }
        }
        await api.writeLore(it);
        res = { ok: true, book: it.book, warnings: warns };
    } else {
        res = await api.approveLore(it.id, hasPatch ? patch : undefined);
        if (res && Array.isArray(res.warnings)) warns = [...res.warnings];
    }
    if (!isAlive()) return { ok: false, aborted: true };
    if (res && res.ok === false) {
        if (warns.length) renderWarnSlot(card, m, warns, (res && res.levers) || lv, about);
        if (res.reason === 'busy') {
            safeToast('info', res.error || 'Lore draft is already being written.', api, { aboutIds: about, isError: true });
        } else if (!res.aborted) {
            safeToast('error', res.error || 'Could not write lore entry.', api, { aboutIds: about });
        }
        return res;
    }
    const effKnowers = hasOwn(patch, 'knowers') ? patch.knowers : lv.knowers;
    if (Array.isArray(effKnowers) && (!effKnowers.length || effKnowers.includes('__none__')) && !warns.some(w => /__none__|nobody/i.test(String(w)))) {
        warns.push(NONE_WARN);
    }
    for (const w of warns) safeToast('warning', w, api, { aboutIds: about });
    safeToast('success', `Written to ${(res && res.book) || it.book}.`, api, { aboutIds: about, timeOut: 2500 });
    return Object.assign({ ok: true }, res || {}, { warnings: warns });
}

/* ------------------------------------------------------------------ Lorebooks */
export function renderLoreTab(host, api, ui) {
    const M = api.state.memory; const m = M.mem; const s = api.S(); const e = api.E();
    const alive = makeAlive(api, hostAliveGuard(host, ui));
    const idSuffix = (ui && ui.idSuffix) || '';
    const warnMap = new Map();
    const syncBadges = () => {
        if (typeof api.updateBadge === 'function') { try { api.updateBadge(); } catch (err) { /* */ } }
        if (ui && typeof ui.refreshBadges === 'function') { try { ui.refreshBadges(); } catch (err) { /* */ } }
    };
    let src = ui.loreSrc || 'world';
    const cfgAndDef = () => {
        const isChar = src.startsWith('char:'); const cid = isChar ? src.slice(5) : null;
        const cObj = isChar && isSafeKey(cid) && hasOwn(m.cast, cid) ? m.cast[cid] : null;
        const srcMap = (s.lore && s.lore.sources) || {};
        const defSources = (api.DEFAULTS && api.DEFAULTS.lore && api.DEFAULTS.lore.sources) || defaultLoreSettings().sources;
        const fallbackDef = defaultLoreSettings().sources.world;
        const cfg = isChar
            ? Object.assign({}, CHAR_LORE_BASE, (cObj && cObj.lore) || {})
            : ((isSafeKey(src) && hasOwn(srcMap, src) && srcMap[src]) || fallbackDef);
        const def = isChar ? CHAR_LORE_BASE : ((isSafeKey(src) && hasOwn(defSources, src) && defSources[src]) || fallbackDef);
        return { isChar, cid, cfg, def };
    };
    const countLoreAdv = (cfg, def) => LORE_ADV_KEYS.filter(k => String(cfg[k] ?? '') !== String(def[k] ?? '')).length;
    const draw = () => {
        if (!alive()) return;
        const snap = captureUiState(host);
        const { isChar, cid, cfg, def } = cfgAndDef();
        const triBoolVal = v => v === true || v === 'yes' ? 'yes' : v === false || v === 'no' ? 'no' : 'inherit';
        const triBoolSel = (k, baseOn) => `<select class="text_pole" data-lc="${k}">${opt('inherit', triBoolVal(cfg[k]), `Inherit (👤 Characters: ${baseOn ? 'on' : 'off'})`)}${opt('yes', triBoolVal(cfg[k]), 'Yes')}${opt('no', triBoolVal(cfg[k]), 'No')}</select>`;
        const baseChars = (s.lore && s.lore.sources && s.lore.sources.characters) || {};
        const inh = isChar ? [['inherit', 'Same as 👤 Characters']] : [];
        const sel = (k, list) => `<select class="text_pole" data-lc="${k}">${[...inh, ...list].map(([v, l]) => opt(v, cfg[k], l)).join('')}</select>`;
        const tri = k => sel(k, [['auto', 'Auto'], ['yes', 'Yes'], ['no', 'No']]);
        const numIn = (k, ph) => `<input class="text_pole" type="number" data-lc="${k}" value="${esc(cfg[k])}" placeholder="${esc(ph || 'auto')}">`;
        const inbox = m.loreInbox || [];
        const knLabel = (lv, about) => {
            const ks = Array.isArray(lv && lv.knowers) ? lv.knowers : [];
            if (ks.includes('public')) return 'public';
            if (!ks.length || ks.includes('__none__')) return 'nobody (__none__)';
            return 'known to ' + ks.map(k => k === 'narrator' ? 'narrator only' : (isHiddenCharId(m, k) ? 'Hidden mystery' : safeText(m, e.charById(k).name, { aboutIds: about, includeSecretNames: true }))).join(', ');
        };
        host.innerHTML = `<small>Confirmed phone facts can be written into SillyTavern lorebooks so the narrator keeps them even outside the phone. Each source writes to its own book, and a <b>knowledge gate</b> hides an entry unless someone who knows it is the POV or in the scene. Settings left on <b>Auto</b> are chosen by the AI for that kind of lore.</small>
      <label class="checkbox_label"><input type="checkbox" data-lg="gate" ${s.lore.gate ? 'checked' : ''}> Knowledge gate (recommended)</label>
      <div class="phx-row"><label>Source <select class="text_pole" data-lsrc>${LORE_SOURCES.map(([v, l]) => opt(v, src, l)).join('')}<optgroup label="Per character">${Object.keys(m.cast).filter(id => !e.SYSTEM_IDS.has(id)).map(id => opt('char:' + id, src, '👤 ' + e.charById(id).name)).join('')}</optgroup></select></label></div>
      <div class="phx-wsec">
        <div class="phx-grid2">
          ${isChar
              ? `<label>Write lore for ${esc(e.charById(cid).name)} ${triBoolSel('on', !!baseChars.on)}</label>
                 <label>Auto-approve (skip the inbox) ${triBoolSel('autoApprove', !!baseChars.autoApprove)}</label>`
              : `<label class="checkbox_label"><input type="checkbox" data-lc="on" ${cfg.on === true ? 'checked' : ''}> Write lore for this source</label>
                 <label class="checkbox_label"><input type="checkbox" data-lc="autoApprove" ${cfg.autoApprove === true ? 'checked' : ''}> Auto-approve (skip the inbox)</label>`}
          <label>Book <input class="text_pole" data-lc="book" value="${esc(cfg.book)}" placeholder="${esc(api.loreBookFor(isChar ? 'characters' : src, cid))}"></label>
          <label>Strategy ${sel('strategy', STRATEGIES)}</label>
          <label>Position ${sel('position', POSITIONS)}</label>
        </div>
        ${advGroup('lore-adv', 'Advanced World Info entry levers', `<div class="phx-grid2">
          <label>Depth ${numIn('depth')}</label>
          <label>Order ${numIn('order')}</label>
          <label>Recursion ${sel('recursion', RECURSION)}</label>
          <label>Sticky ${numIn('sticky')}</label><label>Cooldown ${numIn('cooldown')}</label><label>Delay ${numIn('delay')}</label>
          <label>Probability % ${numIn('probability')}</label><label>Scan depth ${numIn('scanDepth')}</label>
          <label>Whole words ${tri('wholeWords')}</label><label>Case-sensitive ${tri('caseSensitive')}</label>
          <label>Secondary keywords ${isChar ? sel('secondary', [['true', 'On'], ['false', 'Off']]) : `<select class="text_pole" data-lc="secondary">${opt('false', String(cfg.secondary), 'Off')}${opt('true', String(cfg.secondary), 'On')}</select>`}</label>
          <label>Secondary logic ${sel('logic', LOGICS)}</label>
        </div>`, { changed: countLoreAdv(cfg, def), openMap: ui && ui.openMap, simple: !!(ui && ui.simple) })}
        <div class="phx-row">${src === 'world' ? '<button type="button" class="menu_button" data-lo="world">📚 Draft entries from the World sheet</button>' : ''}${isChar ? `<button type="button" class="menu_button" data-lo="char">📚 Draft entries for ${esc(e.charById(cid).name)}</button>` : ''}</div>
        ${src === 'events' ? '<small>Fired public events are drafted automatically when this is on. Private events go to the character book of the first person who knows.</small>' : ''}${src === 'quests' ? '<small>Off unless you send stage briefs from a quest. Only the vague briefs are written, never the premise.</small>' : ''}
      </div>
      <h4>Lore inbox ${inbox.length ? `(${inbox.length})` : ''}</h4>
      ${inbox.map((it, idx) => {
        const about = loreAbout(m, it);
        const lv = getLevers(api, it);
        const red = v => safeText(m, v, { aboutIds: about, includeSecretNames: true });
        return `<div class="phx-wsec" data-li="${esc(it.id)}">
        <div class="phx-row"><b>${esc(red(String((it.entry && it.entry.comment) || '').replace('[PhoneSim] ', '')))}</b><small>→ ${esc(red(it.book))} · ${esc(knLabel(lv, about))}</small></div>
        ${loreOpNote(it, red) ? `<small>${esc(loreOpNote(it, red))}</small>` : ''}${it.why ? `<small class="phx-dim">💬 ${esc(red(it.why))}</small>` : ''}
        ${loreDraftLeversHtml(it, api, { dkeyPrefix: 'lore-wi', idPrefix: `phx-lw${idSuffix}-${idx}`, warnings: [...(warnMap.get(it.id) || []), ...(Array.isArray(it.warnings) ? it.warnings : [])] })}
        <div class="phx-row"><button type="button" class="menu_button" data-lo="approve">✔ Approve &amp; write</button><button type="button" class="menu_button" data-lo="reject">✕ Reject</button></div></div>`;
      }).join('') || '<small>Nothing waiting.</small>'}
      ${Object.keys(m.loreMap || {}).length ? `<details data-dkey="lore-written"><summary>Written by Phone Sim (${Object.keys(m.loreMap).length})</summary><pre class="phx-pre">${esc(Object.entries(m.loreMap).map(([k, v]) => {
        const vKn = Array.isArray(v?.knowers) ? v.knowers : [];
        const vAbout = hiddenMysteryIds(m, [v?.charId, ...vKn]);
        const vRed = x => safeText(m, x, { aboutIds: vAbout, includeSecretNames: true });
        return `${vRed(k)}  [${vKn.map(x => isHiddenCharId(m, x) ? 'Hidden mystery' : vRed(x)).join(', ')}]`;
      }).join('\n'))}</pre></details>` : ''}`;
        restoreUiState(host, snap);
    };
    if (host._phxLoreFoCleanup) { try { host._phxLoreFoCleanup(); } catch (_e) { /* */ } }
    if (typeof host.addEventListener === 'function') {
        const onFo = e2 => {
            if (!alive()) return;
            const t = e2 && e2.target;
            if (!t || !t.dataset || t.dataset.le === undefined || typeof t.closest !== 'function') return;
            const li = t.closest('[data-li]');
            const it = li && (m.loreInbox || []).find(x => x && x.id === li.dataset.li);
            if (it) restoreLoreDraftInput(t, it, api);
        };
        host.addEventListener('focusout', onFo);
        const cleanupFo = () => {
            if (typeof host.removeEventListener === 'function') host.removeEventListener('focusout', onFo);
            if (host._phxLoreFoCleanup === cleanupFo) host._phxLoreFoCleanup = null;
        };
        host._phxLoreFoCleanup = cleanupFo;
        if (ui && typeof ui.setCleanup === 'function') ui.setCleanup(cleanupFo);
    }
    host.onchange = e2 => {
        if (!alive()) return;
        const t = e2.target;
        if (!t || !t.dataset) return;
        if (t.dataset.lsrc !== undefined) {
            const next = String(t.value || '');
            const ok = next.startsWith('char:')
                ? (isSafeKey(next.slice(5)) && hasOwn(m.cast, next.slice(5)))
                : (isSafeKey(next) && hasOwn(s.lore && s.lore.sources, next));
            if (!ok) return;
            src = ui.loreSrc = next; draw(); return;
        }
        if (t.dataset.lg) { s.lore.gate = t.checked; api.saveSettings(); return; }
        if (t.dataset.lc) {
            const isChar = src.startsWith('char:'); const k = t.dataset.lc;
            if (!isSafeKey(k)) return;
            let v = t.type === 'checkbox' ? t.checked : t.value;
            if (k === 'secondary' && (v === 'true' || v === 'false')) v = v === 'true';
            if (isChar) {
                const cid = src.slice(5);
                if (!isSafeKey(cid) || !hasOwn(m.cast, cid)) return;
                const c = m.cast[cid]; if (!c) return;
                c.lore = c.lore || {};
                if (k === 'on' || k === 'autoApprove') {
                    if (v === 'yes' || v === true) c.lore[k] = true;
                    else if (v === 'no' || v === false) c.lore[k] = false;
                    else delete c.lore[k];
                } else {
                    c.lore[k] = v;
                }
                M.save();
            } else {
                if (!isSafeKey(src) || !hasOwn(s.lore && s.lore.sources, src) || !s.lore.sources[src]) return;
                s.lore.sources[src][k] = v; api.saveSettings();
            }
            if (LORE_ADV_KEYS.includes(k)) {
                const det = host.querySelector('details[data-dkey="lore-adv"]');
                if (det && det.classList) {
                    const { cfg, def } = cfgAndDef();
                    const n = countLoreAdv(cfg, def);
                    det.classList.toggle('has-changed', n > 0);
                    const sm = Array.from(det.children || []).find(ch => String(ch.tagName || '').toUpperCase() === 'SUMMARY');
                    if (sm) {
                        let badge = Array.from(sm.children || []).find(ch => ch.classList && ch.classList.contains('phx-adv-badge'));
                        if (n > 0) {
                            const doc = host.ownerDocument || (typeof document !== 'undefined' ? document : null);
                            if (!badge && doc && typeof doc.createElement === 'function') {
                                badge = doc.createElement('span');
                                badge.className = 'phx-adv-badge';
                                sm.appendChild(badge);
                            }
                            if (badge) { badge.dataset.advChanged = String(n); badge.textContent = `· ${n} changed`; }
                        } else if (badge && typeof badge.remove === 'function') {
                            badge.remove();
                        }
                    }
                }
            }
            return;
        }
        const li = t.closest('[data-li]');
        if (li && (t.dataset.le !== undefined || t.dataset.leKn !== undefined)) {
            const it = (m.loreInbox || []).find(x => x.id === li.dataset.li);
            if (!it) return;
            const out = applyLoreDraftInput(li, t, it, api);
            if (out.handled) warnMap.set(it.id, out.warnings || []);
        }
    };
    host.onclick = async e2 => {
        if (!alive()) return;
        const b = e2.target.closest('[data-lo]'); if (!b || b.disabled) return; const a = b.dataset.lo;
        if (a === 'world') { b.disabled = true; try { await api.draftLore('world', api.worldLoreFacts(), { knowers: ['public'], ref: 'world', force: true, manual: true }); } finally { b.disabled = false; } if (!alive()) return; syncBadges(); draw(); return; }
        if (a === 'char') { const id = src.slice(5); b.disabled = true; try { await api.draftLore('characters', api.charLoreFacts(id), { charId: id, knowers: [id], ref: 'char:' + id, force: true, manual: true }); } finally { b.disabled = false; } if (!alive()) return; syncBadges(); draw(); return; }
        const li = b.closest('[data-li]'); const it = li && (m.loreInbox || []).find(x => x.id === li.dataset.li);
        if (a === 'approve' && it) {
            const about = loreAbout(m, it);
            b.disabled = true;
            let res = null;
            try { res = await approveLoreDraftFromCard(li, it, api, { alive }); }
            catch (err) { if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about }); return; }
            finally { b.disabled = false; }
            if (!alive() || (res && res.ok === false)) return;
            warnMap.delete(it.id);
            syncBadges(); draw();
        }
        if (a === 'reject' && it) { m.loreInbox = m.loreInbox.filter(x => x.id !== it.id); warnMap.delete(it.id); M.save(); syncBadges(); draw(); }
    };
    draw();
}

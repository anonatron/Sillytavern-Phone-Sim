// v4.34 one "When" builder for every automation (events, rules, app activity) and quest stages.
// The holder object keeps .triggers (list) and .trigMatch ('all' | 'any').
import { esc } from './engine.js';
import { TRIGGER_TYPES, SEASONS, EXTRA_PHONE_ACTS, ALL_PHONE_ACTS, REL_FIELDS, newTrigger, triggerText, normalizeDialNumber } from './events.js';
import { condCatalog } from './weather.js';
import { JOB_STATUSES, hasOwn, isPlain, isBadKey, isSafeKey, safeCopy, safeOwnerId } from './phone-interactions.js';
import { containsPathSpoiler, isHiddenMystery, hiddenMysteryIds } from './ui-studio.js';

const REDACTED_TEXT = '[Hidden — spoiler-safe mystery]';
const HIDDEN_MYSTERY_LABEL = 'Hidden mystery';
const TG_KEEP = '__tg_keep__';
const TG_FIELDS = new Set([
    'n', 'when', 'op', 'from', 'to', 'season', 'deg', 'unit', 'words', 'mode',
    'a', 'b', 'field', 'value', 'change', 'net', 'id', 'flag', 'not', 'quest',
    'stage', 'who', 'what', 'app', 'number', 'status', 'target', 'hotlineId',
]);
const TG_ARR_FIELDS = new Set(['days', 'conds', 'ids']);
export const PHONE_NUMBER_MAX = 64;
export const PHONE_HOTLINE_ID_MAX = 64;
export const PHONE_TARGET_MAX = 120;
export const PHOTO_OPS = Object.freeze(['snap', 'view', 'upload']);
export const PHOTO_OP_OPTIONS = Object.freeze([
    ['', 'any photo action'],
    ['snap', 'Snap (take photo)'],
    ['view', 'View photo'],
    ['upload', 'Upload photo'],
]);
const JOB_STATUS_LABELS = Object.assign(Object.create(null), {
    saved: 'Saved',
    applied: 'Applied',
    accepted: 'Accepted',
    in_progress: 'In progress',
    done: 'Done',
    paid: 'Paid',
});
export const JOB_STATUS_OPTIONS = Object.freeze([
    ['', 'any status'],
    ...JOB_STATUSES.map(k => [k, JOB_STATUS_LABELS[k] || k]),
]);
export const PHONE_TARGET_ACTS = new Set([
    'dial', 'job', 'like', 'follow', 'save', 'vote', 'share', 'mail',
    'comment', 'forum', 'bookmark', 'note', 'photo', 'block', 'transfer',
    'voicemail', 'calendar',
]);
export const EXTRA_PHONE_TARGET_ACTS = new Set(EXTRA_PHONE_ACTS.map(([k]) => k));
export const ALL_PHONE_TARGET_ACTS = new Set([...PHONE_TARGET_ACTS, ...EXTRA_PHONE_TARGET_ACTS]);
const PHONE_TARGET_PLACEHOLDERS = Object.assign(Object.create(null), {
    dial: 'target ID (optional)',
    job: 'job ID (optional)',
    checkin: 'place (optional)',
    alarm: 'alarm ID (optional)',
    voicememo: 'memo ID (optional)',
    clue: 'clue ID (optional)',
    snoop: 'target phone ID (optional)',
    alert: 'alert ID (optional)',
});
export const phoneTargetPlaceholder = what => (
    (typeof what === 'string' && hasOwn(PHONE_TARGET_PLACEHOLDERS, what))
        ? PHONE_TARGET_PLACEHOLDERS[what]
        : 'target ID (optional)'
);

const isPhoneShapedRef = s => !s.includes('_') && !/^hl_/i.test(s)
    && /^[+(*#\d][0-9A-Za-z\s().+*#-]{0,63}$/.test(s) && /[0-9]/.test(s);

/** True when `value` matches a `hideFromMe` hotline's ID or normalized dial number. */
export function isHiddenHotlineRef(m, value, { isNumber = false } = {}) {
    if (!m || !Array.isArray(m.hotlines)) return false;
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return false;
    const wantNum = (isNumber || isPhoneShapedRef(raw)) ? normalizeDialNumber(raw) : '';
    for (const h of m.hotlines) {
        if (!isPlain(h) || !h.hideFromMe) continue;
        if (!isNumber && h.id && String(h.id) === raw) return true;
        if (wantNum) {
            const hn = String(h.normNumber || normalizeDialNumber(h.number || ''));
            if (hn && hn === wantNum) return true;
        }
    }
    return false;
}

const isHiddenCastEntry = c => !!(c && typeof c === 'object' && (
    isHiddenMystery(c)
    || c.hideFromMe === true
    || !!(c.mystery && c.mystery.hideFromMe && !c.mystery.revealed)
));

/** True when `id` (exact or slugged, e.g. `shadow9` for `shadow_9`) matches a `hideFromMe` cast entry. */
export function isHiddenPhoneChar(m, id) {
    if (!m || !isPlain(m.cast) || typeof id !== 'string') return false;
    const raw = id.trim();
    if (!raw || isBadKey(raw)) return false;
    if (isSafeKey(raw) && hasOwn(m.cast, raw) && isHiddenCastEntry(m.cast[raw])) return true;
    const want = safeOwnerId(raw);
    if (!want) return false;
    for (const [ck, cv] of Object.entries(m.cast)) {
        if (!isSafeKey(ck) || !isHiddenCastEntry(cv)) continue;
        if (safeOwnerId(ck) === want || (typeof cv.id === 'string' && safeOwnerId(cv.id) === want)) return true;
    }
    return false;
}

/** True when `value` matches a `hideFromMe` broadcast alert, clue, or voice memo ID. */
export function isHiddenPhoneItemRef(m, value) {
    if (!m || (typeof value !== 'string' && typeof value !== 'number')) return false;
    const raw = String(value).trim();
    if (!raw) return false;
    if (Array.isArray(m.alerts)) {
        for (const a of m.alerts) {
            if (isPlain(a) && a.hideFromMe && typeof a.id === 'string' && a.id.trim() === raw) return true;
        }
    }
    if (Array.isArray(m.clues)) {
        for (const cl of m.clues) {
            if (!isPlain(cl) || typeof cl.id !== 'string' || cl.id.trim() !== raw) continue;
            if (cl.hideFromMe || (typeof cl.ownerId === 'string' && isHiddenPhoneChar(m, cl.ownerId))) return true;
        }
    }
    if (isPlain(m.extraApps)) {
        for (const [ok, ea] of Object.entries(m.extraApps)) {
            if (!isSafeKey(ok) || !isPlain(ea) || !isPlain(ea.voicememos) || !Array.isArray(ea.voicememos.items)) continue;
            const ownerHid = isHiddenPhoneChar(m, ok);
            for (const vm of ea.voicememos.items) {
                if (!isPlain(vm) || typeof vm.id !== 'string' || vm.id.trim() !== raw) continue;
                if (ownerHid || vm.hideFromMe || (typeof vm.speaker === 'string' && isHiddenPhoneChar(m, vm.speaker))) return true;
            }
        }
    }
    return false;
}

/** Return a shallow copy of a `phone` trigger with hidden-mystery targets and `hideFromMe` hotline/item refs masked. */
export function maskPhoneTriggerForDisplay(m, t, {
    isHiddenChar = null,
    hiddenCharLabel = HIDDEN_MYSTERY_LABEL,
    redactedText = REDACTED_TEXT,
} = {}) {
    if (!isPlain(t) || t.type !== 'phone' || !m) return t;
    const c = safeCopy(t);
    const isHidChar = id => (typeof isHiddenChar === 'function' && isHiddenChar(id)) || isHiddenPhoneChar(m, id);
    if (c.number && isHiddenHotlineRef(m, c.number, { isNumber: true })) c.number = redactedText;
    if (c.hotlineId && isHiddenHotlineRef(m, c.hotlineId)) c.hotlineId = redactedText;
    if (c.target) {
        if (isHidChar(c.target)) c.target = hiddenCharLabel;
        else if (isHiddenHotlineRef(m, c.target) || isHiddenPhoneItemRef(m, c.target)) c.target = redactedText;
    }
    if ((c.what === 'dial' || c.what === 'snoop') && c.to) {
        if (isHidChar(c.to)) c.to = hiddenCharLabel;
        else if (isHiddenHotlineRef(m, c.to)) c.to = redactedText;
    }
    return c;
}

const isHiddenCastChar = isHiddenPhoneChar;

const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
const sel = (i, f, list, cur, extra = '') => `<select class="text_pole" data-tgi="${i}" data-tgf="${f}"${extra ? ' ' + extra : ''}>${list.map(([v, l]) => opt(v, cur, l)).join('')}</select>`;
const inp = (i, f, v, ph = '', type = 'text', w = '', extra = '') => `<input class="text_pole" type="${type}" data-tgi="${i}" data-tgf="${f}" value="${esc(v ?? '')}" placeholder="${esc(ph)}" ${w ? `style="width:${w}"` : ''}${extra ? ' ' + extra : ''}>`;
const chips = (i, f, list, cur) => `<span class="phx-chips">${list.map(([v, l]) => `<label><input type="checkbox" data-tgi="${i}" data-tgarr="${f}" value="${esc(v)}" ${(cur || []).includes(v) ? 'checked' : ''}>${esc(l)}</label>`).join('')}</span>`;
const DAYS = [['sun', 'Sun'], ['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat']];

/**
 * o = { people: [[id, name]], networks: [[id, name]], automations: [[id, name]], quests: [[id, name]], apps: [[id, name]], names: {id: name}, m, customConditions, hint }
 */
export function triggersBlock(key, holder, o = {}) {
    const list = (holder && Array.isArray(holder.triggers)) ? holder.triggers : [];
    const m = (o && o.m && typeof o.m === 'object') ? o.m : null;
    const customConds = Array.isArray(o.customConditions)
        ? o.customConditions
        : (m && isPlain(m.weather) && Array.isArray(m.weather.customConditions) ? m.weather.customConditions : []);
    // Omit aboutIds on picker option labels to avoid a linkedTo elimination oracle.
    const conds = [];
    for (const [k, v] of Object.entries(condCatalog(customConds))) {
        if (!v || isBadKey(k)) continue;
        if (v.custom && m && containsPathSpoiler(m, k, { includeSecretNames: true })) continue;
        const ic = (v.custom && m && containsPathSpoiler(m, v.icon, { includeSecretNames: true })) ? '🌦' : v.icon;
        const lbl = (v.custom && m && containsPathSpoiler(m, v.label, { includeSecretNames: true })) ? REDACTED_TEXT : v.label;
        conds.push([k, `${ic} ${lbl}`]);
    }
    const wxSel = (i, f, blank, cur) => {
        const isHid = !!(cur && m && !conds.some(([k]) => k === cur) && containsPathSpoiler(m, cur, { includeSecretNames: true }));
        const opts = [['', blank], ...(isHid ? [[TG_KEEP, REDACTED_TEXT]] : []), ...conds];
        return sel(i, f, opts, isHid ? TG_KEEP : cur);
    };
    const people = o.people || []; const p0 = [['', '(pick)'], ...people];
    const names = Object.assign(Object.create(null), o.names || {}); [...people, ...(o.networks || []), ...(o.automations || []), ...(o.quests || [])].forEach(([id, n]) => { if (id && !isBadKey(String(id))) names[id] = n; });
    const phoneInp = (i, f, rawVal, ph, w, extra, { isNumber = false, checkChar = false, about = [] } = {}) => {
        const raw = rawVal == null ? '' : String(rawVal);
        const hidChar = !!(checkChar && raw && isHiddenCastChar(m, raw));
        const hid = !!(m && raw && (
            hidChar
            || isHiddenHotlineRef(m, raw, { isNumber })
            || (!isNumber && isHiddenPhoneItemRef(m, raw))
            || containsPathSpoiler(m, raw, { includeSecretNames: true, aboutIds: about })
        ));
        const shown = hid ? '' : raw;
        const shownPh = hid ? (hidChar ? HIDDEN_MYSTERY_LABEL : REDACTED_TEXT) : ph;
        return inp(i, f, shown, shownPh, 'text', w, `${extra}${hid ? ' data-tg-redacted="1"' : ''}`);
    };
    const field = (t, i, tAbout) => {
        switch (t.type) {
            case 'every': return `every ${inp(i, 'n', t.n, '', 'number', '70px')} messages`;
            case 'weekday': return chips(i, 'days', DAYS, t.days);
            case 'date': return inp(i, 'when', t.when, '02-14 · Feb 14 · Day 3');
            case 'storyDay': return `${sel(i, 'op', [['gte', 'from day'], ['eq', 'on day'], ['lte', 'up to day']], t.op)} ${inp(i, 'n', t.n, '', 'number', '70px')}`;
            case 'time': return `${inp(i, 'from', t.from, '', 'time')} to ${inp(i, 'to', t.to, '', 'time')}`;
            case 'weather': return chips(i, 'conds', conds, t.conds);
            case 'weatherChange': return `from ${wxSel(i, 'from', 'anything', t.from)} to ${wxSel(i, 'to', 'anything else', t.to)}`;
            case 'season': return sel(i, 'season', SEASONS, t.season);
            case 'temp': return `${sel(i, 'op', [['above', 'above'], ['below', 'below']], t.op)} ${inp(i, 'deg', t.deg ?? t.f, '', 'number', '70px')} ${sel(i, 'unit', [['C', '°C'], ['F', '°F']], t.deg != null ? t.unit || 'C' : 'F')}`;
            case 'location': return inp(i, 'words', t.words, 'the station, downtown');
            case 'present': return `${sel(i, 'mode', [['any', 'any of'], ['all', 'all of']], t.mode)} ${chips(i, 'ids', people, t.ids)}`;
            case 'absent': return chips(i, 'ids', people, t.ids);
            case 'keywords': return `${inp(i, 'words', t.words, 'storm, /power ?cut/')} ${sel(i, 'mode', [['any', 'any'], ['all', 'all']], t.mode)}`;
            case 'rel': {
                const isType = t.field === 'type';
                const ops = isType ? [['is', 'is'], ['changes', 'changes']] : [['above', 'goes above'], ['below', 'drops below'], ['crosses', 'crosses'], ['changes', 'changes at all']];
                return `${sel(i, 'a', p0, t.a)} feels about ${sel(i, 'b', p0, t.b)}: ${sel(i, 'field', REL_FIELDS, t.field)} ${sel(i, 'op', ops, t.op)} ${t.op === 'changes' ? '' : isType ? inp(i, 'value', t.value, 'rivals') : inp(i, 'value', t.value, '', 'number', '70px')}`;
            }
            case 'knows': return `${sel(i, 'a', p0, t.a)} learns something about ${sel(i, 'b', [['', 'anyone'], ...people], t.b)} ${inp(i, 'words', t.words, 'words (optional)')}`;
            case 'network': return `${sel(i, 'a', p0, t.a)} ${sel(i, 'change', [['joins', 'joins'], ['leaves', 'leaves'], ['member', 'is a member of']], t.change)} ${sel(i, 'net', [['', '(network)'], ...(o.networks || [])], t.net)}`;
            case 'fired': return sel(i, 'id', [['', '(pick an automation)'], ...(o.automations || [])], t.id);
            case 'flag': return `${inp(i, 'flag', t.flag, 'flag name')} <label class="checkbox_label"><input type="checkbox" data-tgi="${i}" data-tgf="not" ${t.not ? 'checked' : ''}> is NOT set</label>`;
            case 'quest': return `${sel(i, 'quest', [['', '(quest)'], ...(o.quests || [])], t.quest)} reaches stage ${inp(i, 'stage', t.stage, '', 'number', '60px')}`;
            case 'phone': {
                const what = t.what || 'text';
                const parts = [
                    sel(i, 'who', [['', 'anyone'], ...people], t.who),
                    sel(i, 'what', ALL_PHONE_ACTS, what),
                ];
                if (what === 'text' || what === 'call') parts.push('to ' + sel(i, 'to', [['', 'anyone'], ...people], t.to));
                if (what === 'app' || what === 'post') parts.push('in ' + sel(i, 'app', [['', 'any app'], ...(o.apps || [])], t.app));
                if (what === 'dial') {
                    parts.push(phoneInp(i, 'number', t.number || '', 'number (e.g. 555-0199)', '150px', `maxlength="${PHONE_NUMBER_MAX}" autocomplete="off" data-no-assist="1" aria-label="Phone number"`, { isNumber: true, about: tAbout }));
                    parts.push(phoneInp(i, 'hotlineId', t.hotlineId || '', 'hotline ID (optional)', '140px', `maxlength="${PHONE_HOTLINE_ID_MAX}" autocomplete="off" data-no-assist="1" aria-label="Hotline ID"`, { about: tAbout }));
                    if (t.to) {
                        parts.push(phoneInp(i, 'to', t.to, 'legacy recipient (optional)', '140px', `maxlength="${PHONE_TARGET_MAX}" autocomplete="off" data-no-assist="1" aria-label="Legacy dial recipient"`, { checkChar: true, about: tAbout }));
                    }
                }
                if (what === 'snoop' && t.to) {
                    parts.push(phoneInp(i, 'to', t.to, 'target recipient (optional)', '140px', `maxlength="${PHONE_TARGET_MAX}" autocomplete="off" data-no-assist="1" aria-label="Snoop target recipient"`, { checkChar: true, about: tAbout }));
                }
                if (what === 'job') parts.push(sel(i, 'status', JOB_STATUS_OPTIONS, t.status || '', 'aria-label="Job status"'));
                if (what === 'photo') parts.push(sel(i, 'op', PHOTO_OP_OPTIONS, t.op || '', 'aria-label="Photo action"'));
                if (ALL_PHONE_TARGET_ACTS.has(what)) parts.push(phoneInp(i, 'target', t.target || '', phoneTargetPlaceholder(what), '150px', `maxlength="${PHONE_TARGET_MAX}" autocomplete="off" data-no-assist="1" aria-label="Target ID"`, { checkChar: true, about: tAbout }));
                return parts.join(' ');
            }
        }
        return '';
    };
    const validCount = list.filter(t => t && typeof t === 'object' && !Array.isArray(t)).length;
    const trigMatch = (holder && holder.trigMatch) || 'all';
    return `<div class="phx-trig" data-tgk="${esc(key)}">
      ${validCount > 1 ? `<div class="phx-row"><small>Fire when</small>${`<select class="text_pole" data-tgmode>${opt('all', trigMatch, 'ALL of these hold')}${opt('any', holder && holder.trigMatch, 'ANY of these holds')}</select>`}</div>` : ''}
      ${list.map((t, i) => {
          if (!t || typeof t !== 'object' || Array.isArray(t)) return '';
          const tRefs = m ? [
              ['rel', 'knows', 'network'].includes(t.type) ? t.a : '',
              ['rel', 'knows'].includes(t.type) ? t.b : '',
              t.type === 'phone' ? t.who : '',
              t.type === 'phone' ? t.to : '',
              t.type === 'phone' ? t.target : '',
              ...(['present', 'absent'].includes(t.type) && Array.isArray(t.ids) ? t.ids : []),
          ].filter(Boolean) : [];
          const tAbout = m ? hiddenMysteryIds(m, tRefs) : [];
          const dispT = maskPhoneTriggerForDisplay(m, t, {
              isHiddenChar: id => isHiddenCastChar(m, id),
              hiddenCharLabel: HIDDEN_MYSTERY_LABEL,
              redactedText: REDACTED_TEXT,
          });
          const rawSum = triggerText(dispT, id => (isHiddenCastChar(m, id) ? HIDDEN_MYSTERY_LABEL : (names[id] || id)));
          const sum = (m && containsPathSpoiler(m, rawSum, { includeSecretNames: true, aboutIds: tAbout })) ? REDACTED_TEXT : rawSum;
          return `<div class="phx-trow"><span class="phx-tlab">${esc((TRIGGER_TYPES.find(x => x[0] === t.type) || ['', t.type])[1])}</span><span class="phx-tf">${field(t, i, tAbout)}</span><button class="menu_button phx-mini" data-tgdel="${i}" title="Remove">✕</button><small class="phx-dim phx-tsum">${esc(sum)}</small></div>`;
      }).join('')}
      <select class="text_pole" data-tgadd><option value="">＋ Add a trigger…</option>${TRIGGER_TYPES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select>
      ${o.hint ? `<small class="phx-dim">${o.hint}</small>` : ''}
    </div>`;
}

/** Hook the builder on a host once. resolve(key) -> { holder, save(), redraw() }. */
export function bindTriggers(host, resolve) {
    host._tgResolve = resolve; if (host._tgBound) return; host._tgBound = true;
    const find = el => { const k = el.closest('[data-tgk]'); if (!k) return null; const r = host._tgResolve(k.dataset.tgk); return r && r.holder ? r : null; };
    host.addEventListener('change', e => {
        const t = e.target; if (!t.closest || !t.closest('[data-tgk]')) return;
        e.stopPropagation(); const r = find(t); if (!r) return; const h = r.holder; h.triggers = Array.isArray(h.triggers) ? h.triggers : [];
        if (t.dataset.tgadd !== undefined) { if (t.value) h.triggers.push(newTrigger(t.value)); r.save(); r.redraw(); return; }
        if (t.dataset.tgmode !== undefined) { h.trigMatch = t.value; r.save(); return; }
        const tr = h.triggers[+t.dataset.tgi];
        if (!tr || typeof tr !== 'object' || Array.isArray(tr)) return;
        let forceRedraw = false;
        if (t.dataset.tgarr) {
            const af = t.dataset.tgarr;
            if (!TG_ARR_FIELDS.has(af) || isBadKey(af)) return;
            const s = new Set(Array.isArray(tr[af]) ? tr[af] : []); t.checked ? s.add(t.value) : s.delete(t.value); tr[af] = [...s];
        } else if (t.dataset.tgf) {
            const f = t.dataset.tgf;
            if (!TG_FIELDS.has(f) || isBadKey(f)) return;
            if (tr.type === 'weatherChange' && (f === 'from' || f === 'to') && t.value === TG_KEEP) return;
            if (tr.type === 'phone' && f === 'status') {
                const v = String(t.value || '');
                if (v && !JOB_STATUSES.includes(v)) {
                    t.value = (tr.status && JOB_STATUSES.includes(tr.status)) ? tr.status : '';
                    return;
                }
                if (v) tr.status = v; else delete tr.status;
            } else if (tr.type === 'phone' && f === 'op') {
                const v = String(t.value || '');
                if (v && !PHOTO_OPS.includes(v)) {
                    t.value = (tr.op && PHOTO_OPS.includes(tr.op)) ? tr.op : '';
                    return;
                }
                if (v) tr.op = v; else delete tr.op;
            } else if (tr.type === 'phone' && (f === 'number' || f === 'target' || f === 'hotlineId' || (f === 'to' && (tr.what === 'dial' || tr.what === 'snoop')))) {
                const wasRed = t.dataset.tgRedacted === '1';
                const rawTrim = String(t.value || '').trim();
                if (wasRed && (!rawTrim || rawTrim === REDACTED_TEXT || rawTrim === HIDDEN_MYSTERY_LABEL)) {
                    t.value = '';
                    return;
                }
                const max = f === 'number' ? PHONE_NUMBER_MAX : f === 'hotlineId' ? PHONE_HOTLINE_ID_MAX : PHONE_TARGET_MAX;
                const v = rawTrim.slice(0, max);
                if (f !== 'number' && v && (!isSafeKey(rawTrim, Math.max(max, rawTrim.length)) || !isSafeKey(v, max))) {
                    t.value = wasRed ? '' : String(tr[f] || '');
                    return;
                }
                if (f === 'to') tr.to = v;
                else if (v) tr[f] = v;
                else delete tr[f];
                t.value = v;
                forceRedraw = true;
            } else {
                tr[f] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
            }
            if (tr.type === 'phone' && f === 'what') {
                const what = String(tr.what || 'text');
                if (what !== 'text' && what !== 'call') tr.to = '';
                if (what !== 'app' && what !== 'post') tr.app = '';
                if (what !== 'dial') { delete tr.number; delete tr.hotlineId; }
                if (what !== 'job') delete tr.status;
                if (what !== 'photo') delete tr.op;
                if (!ALL_PHONE_TARGET_ACTS.has(what)) delete tr.target;
            }
        }
        r.save();
        if (t.tagName === 'SELECT' || forceRedraw) r.redraw();
    }, true);
    host.addEventListener('input', e => { if (e.target.closest && e.target.closest('[data-tgk]')) e.stopPropagation(); }, true);
    host.addEventListener('click', e => {
        const b = e.target.closest && e.target.closest('[data-tgdel]'); if (!b) return;
        e.stopPropagation(); e.preventDefault(); const r = find(b); if (!r) return;
        r.holder.triggers.splice(+b.dataset.tgdel, 1); r.save(); r.redraw();
    }, true);
}

/** Option lists for the builder, from the manager api. */
export function triggerOptions(api) {
    const m = api.state.memory.mem || {}; const e = api.E();
    const people = Object.values(m.cast || {}).filter(c => !e.SYSTEM_IDS.has(c.id)).map(c => [c.id, c.name || c.id]).sort((a, b) => a[1].localeCompare(b[1]));
    const automations = [...(m.events || []).map(x => [x.id, '📣 ' + x.name]), ...(m.rules || []).map(r => ['rule:' + r.id, '⚡ ' + r.name]), ...((m.appCadence || []).map(c => ['cad:' + c.id, '🔁 App activity ' + c.space]))];
    let apps = []; try { apps = (api.buildStory().apps || []).map(a => [a.id, a.label]); } catch (x) { /* */ }
    try { (api.storyApps ? api.storyApps() : []).forEach(a => { if (!apps.some(b => b[0] === a.id)) apps.push([a.id, a.label + ' (story app)']); }); } catch (x) { /* */ }
    const customConditions = (isPlain(m.weather) && Array.isArray(m.weather.customConditions)) ? m.weather.customConditions : [];
    return { people, networks: (m.networks || []).map(n => [n.id, n.name]), automations, quests: (m.quests || []).map(q => [q.id, q.name]), apps, customConditions, m };
}

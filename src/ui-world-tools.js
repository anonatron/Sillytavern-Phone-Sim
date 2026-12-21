// Studio panels for chat-scoped Weather day pins/overrides, custom genre
// weather conditions, and dialable Hotlines & secret plot numbers.
import { esc } from './engine.js';
import {
    CONDS, GENRE_CONDS, MAX_CUSTOM_CONDITIONS, MAX_WEATHER_AREAS,
    sanitizeCustomConditions, condCatalog, condMeta,
    parseIso, toF, fmtTemp, buildWeatherModel,
} from './weather.js';
import { normalizeDialNumber } from './events.js';
import { STORE_CAPS, hasOwn, isPlain, isSafeKey, cleanLine, safeCopy, isHiddenChar } from './phone-interactions.js';
import { PHONE_NUMBER_MAX } from './ui-triggers.js';
import { tip, captureUiState, restoreUiState } from './ui-helpers.js';
import { confirmDialog, containsPathSpoiler, parseJump, hostAliveGuard } from './ui-studio.js';
import { makeAlive, readMem, readSettings, safeProseText, safeToast } from './ui-propose.js';

export const REDACTED_TEXT = '[Hidden — spoiler-safe mystery]';
export const WEATHER_SEVERITIES = Object.freeze([
    ['', 'None'],
    ['advisory', 'Advisory'],
    ['watch', 'Watch'],
    ['warning', 'Warning'],
]);
export const HOTLINE_CATEGORIES = Object.freeze([
    'service', 'emergency', 'info', 'transit', 'business', 'guild', 'mystery', 'plot', 'other',
]);

const MAX_HOTLINES = (STORE_CAPS && Number(STORE_CAPS.hotlines)) || 100;
const HIDDEN_EVENT_KEEP = '__hl_keep_ev__';
const HL_TOK_PREFIX = '__hl_';
const EV_TOK_PREFIX = '__hle_';
const WX_AREA_TOK_PREFIX = '__wxa_';
const WXC_TOK_PREFIX = '__wxc_';
const SEVERITY_SET = new Set(WEATHER_SEVERITIES.map(([k]) => k));
const WX_FIELDS = new Set(['date', 'area', 'cond', 'units', 'hi', 'lo', 'now', 'note', 'advisory']);
const WX_RED_FIELDS = new Set(['area', 'note', 'advisory']);
const WXC_FIELDS = new Set(['id', 'label', 'icon', 'nightIcon', 'nightLabel', 'genre', 'severe', 'bad', 'sky', 'advisory']);
const WXC_RED_FIELDS = new Set(['id', 'label', 'icon', 'nightIcon', 'nightLabel', 'genre', 'sky', 'advisory']);
const HL_FIELDS = new Set(['number', 'label', 'category', 'secret', 'unlisted', 'enabled', 'once', 'hideFromMe', 'response', 'setFlag', 'eventId']);
const HL_RED_FIELDS = new Set(['number', 'label', 'category', 'setFlag', 'response']);
const REDACTED_SENTINEL_ERR = 'Replace the hidden placeholder with real text, leave it blank to keep the existing value, or click Clear.';

const numOrNull = v => {
    if (v == null || v === '' || typeof v === 'boolean' || typeof v === 'object') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};
const validateCleanKey = (raw, max = 80) => {
    const rawStr = String(raw ?? '');
    const trimmed = rawStr.trim();
    if (!trimmed) return { ok: true, value: '' };
    if (/[\u0000-\u001f\u007f]/.test(rawStr)) return { ok: false, value: '' };
    const cleaned = cleanLine(rawStr, max);
    if (!cleaned || !isSafeKey(trimmed, Math.max(max, trimmed.length)) || !isSafeKey(cleaned, max) || !isSafeKey(cleaned.toLowerCase(), max)) {
        return { ok: false, value: '' };
    }
    return { ok: true, value: cleaned };
};
const cleanSuffix = ui => String((ui && ui.idSuffix) || '').replace(/[^a-zA-Z0-9_-]/g, '');
const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(cur ?? '') === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
const fToUnitStr = (f, units) => {
    if (f == null || f === '' || !Number.isFinite(Number(f))) return '';
    const n = Number(f);
    return String(units).toUpperCase() === 'C' ? String(Math.round((n - 32) * 5 / 9)) : String(Math.round(n));
};
const isOpenInMap = (openMap, key, fallback = false) => {
    if (!key || !openMap) return !!fallback;
    if (openMap instanceof Map) return openMap.has(key) ? !!openMap.get(key) : !!fallback;
    if (typeof openMap === 'object' && isSafeKey(key) && hasOwn(openMap, key)) return !!openMap[key];
    return !!fallback;
};
const setOpenInMap = (openMap, key, val) => {
    if (!key || !openMap) return;
    if (openMap instanceof Map) openMap.set(key, !!val);
    else if (typeof openMap === 'object' && isSafeKey(key)) openMap[key] = !!val;
};

const wtFld = (id, caption, control, extras = '', { cls = '', after = '' } = {}) => {
    const ctrl = String(control).replace(/^(\s*<(?:input|select|textarea)\b)/i, `$1 id="${esc(id)}"`);
    return `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><label for="${esc(id)}">${caption}</label>${extras ? ' ' + extras : ''}</div>${ctrl}${after}</div>`;
};
const wtChk = (input, caption, extras = '', { cls = '' } = {}) =>
    `<div class="phx-chk${cls ? ' ' + cls : ''}"><label class="checkbox_label">${input} ${caption}</label>${extras ? ' ' + extras : ''}</div>`;

const msgHtml = (attr, msg) => {
    if (!msg || !msg.text) return `<div class="phx-wt-msg" ${attr} role="status" aria-live="polite" hidden></div>`;
    const isErr = msg.tone === 'error';
    const tone = isErr ? 'is-error' : msg.tone === 'warn' ? 'is-warn' : 'is-ok';
    const role = isErr ? 'alert' : 'status';
    const live = isErr ? 'assertive' : 'polite';
    return `<div class="phx-wt-msg ${tone}" ${attr} role="${role}" aria-live="${live}">${esc(msg.text)}</div>`;
};

const hasSpoiler = (m, text) => {
    const raw = String(text == null ? '' : text);
    if (!raw || !m) return false;
    return containsPathSpoiler(m, raw, { includeSecretNames: true });
};

/** Display-safe text without `aboutIds` (avoids `linkedTo` oracle). */
const displayText = (m, text, s) => {
    const raw = String(text == null ? '' : text);
    if (!raw) return '';
    if (hasSpoiler(m, raw)) return REDACTED_TEXT;
    return safeProseText(m, raw, s);
};

/** Build a form-field projection that keeps redacted inputs blank (`placeholder=REDACTED_TEXT`) and preserves originals. */
function maskField(m, s, rawVal, redactedMap, key) {
    const raw = String(rawVal == null ? '' : rawVal);
    if (!raw) return '';
    const shown = displayText(m, raw, s);
    if (shown !== raw) {
        redactedMap[key] = { orig: raw, cleared: false };
        return '';
    }
    return raw;
}

function unmaskField(draft, key, fallback = '') {
    const cur = String(draft[key] == null ? fallback : draft[key]);
    const rec = draft.redacted && hasOwn(draft.redacted, key) ? draft.redacted[key] : null;
    if (rec && !rec.cleared && !cur.trim()) return rec.orig;
    return cur;
}

const isFieldRedacted = (draft, key) => !!(draft && draft.redacted && hasOwn(draft.redacted, key) && !draft.redacted[key].cleared);

function clearRedactedField(draft, key) {
    if (!draft || !draft.redacted || !hasOwn(draft.redacted, key)) return false;
    draft.redacted[key].cleared = true;
    draft[key] = '';
    return true;
}

const hasRedactedSentinel = (draft, keys) => {
    for (const k of keys) {
        if (String(draft[k] ?? '').trim() === REDACTED_TEXT) return true;
    }
    return false;
};

const redClearBtn = (attr, key, label, disabled = false) =>
    `<button type="button" class="menu_button phx-mini" ${attr}="${esc(key)}" title="Clear hidden ${esc(label)}" aria-label="Clear hidden ${esc(label)}"${disabled ? ' disabled' : ''}>Clear</button>`;

/** Per-mount uniform bidirectional tokenizer with a monotonic counter (never reset on redraw). */
function createTokenizer(prefix) {
    const toTok = new Map();
    const toRaw = new Map();
    let seq = 0;
    return {
        tok(raw) {
            const s = String(raw ?? '');
            if (!s) return '';
            if (toTok.has(s)) return toTok.get(s);
            const t = `${prefix}${seq++}`;
            toTok.set(s, t);
            toRaw.set(t, s);
            return t;
        },
        untok(tok) {
            const s = String(tok ?? '');
            if (!s) return '';
            return toRaw.has(s) ? toRaw.get(s) : null;
        },
        clear() {
            toTok.clear();
            toRaw.clear();
        },
    };
}

// Spaces and hyphens normalize to underscores to match sanitizeCustomConditions.
const slugCondId = raw => String(raw || '').trim().toLowerCase()
    .replace(/[\s-]+/g, '_').replace(/[^a-z0-9_]+/g, '').slice(0, 32);

const makeHotlineId = existingIds => {
    for (let i = 0; i < 20; i++) {
        const id = `hl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}${i ? i : ''}`;
        if (!existingIds.has(id)) return id;
    }
    return `hl_${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;
};

async function resolveMaybeAsync(val) {
    return (val && typeof val.then === 'function') ? await val : val;
}

const _hostCleanups = new WeakMap();

/* ================================================================== Weather Tools */

function freshPinDraft(today = '', units = 'C') {
    return {
        date: parseIso(today) ? today : '',
        dateTouched: false,
        area: '',
        cond: 'sunny',
        units: String(units).toUpperCase() === 'F' ? 'F' : 'C',
        hi: '',
        lo: '',
        now: '',
        note: '',
        advisory: '',
        editing: false,
        origKey: '',
        origF: null,
        origShown: null,
        redacted: Object.create(null),
    };
}

function projectPinDraft(m, s, date, area, rec, units, { editing = false } = {}) {
    const u = String(units).toUpperCase() === 'F' ? 'F' : 'C';
    const r = isPlain(rec) ? rec : {};
    const red = Object.create(null);
    const hiF = numOrNull(r.hi);
    const loF = numOrNull(r.lo);
    const nowF = numOrNull(r.now);
    const hiStr = fToUnitStr(hiF, u);
    const loStr = fToUnitStr(loF, u);
    const nowStr = fToUnitStr(nowF, u);
    const areaStr = String(area || '');
    return {
        date: String(date || ''),
        dateTouched: false,
        area: maskField(m, s, areaStr, red, 'area'),
        cond: String(r.cond || 'sunny'),
        units: u,
        hi: hiStr,
        lo: loStr,
        now: nowStr,
        note: maskField(m, s, r.note || '', red, 'note'),
        advisory: maskField(m, s, r.advisory || '', red, 'advisory'),
        editing: !!editing,
        origKey: `${String(date || '')}|${areaStr.trim().toLowerCase()}`,
        origF: { hi: hiF, lo: loF, now: nowF },
        origShown: { units: u, hi: hiStr, lo: loStr, now: nowStr },
        redacted: red,
    };
}

function freshCondDraft() {
    return {
        origId: '',
        id: '',
        label: '',
        icon: '🌀',
        nightIcon: '',
        nightLabel: '',
        genre: 'custom',
        severe: '',
        bad: false,
        sky: '',
        advisory: '',
        redacted: Object.create(null),
    };
}

function loadWeatherModel(api, m, s) {
    const sw = (s && s.weather) || {};
    let model = null;
    if (api && typeof api.getWeatherModel === 'function') {
        try { model = api.getWeatherModel({}); } catch (_e) { model = null; }
    }
    if (model && typeof model === 'object') return model;
    const w = (m && isPlain(m.weather)) ? m.weather : {};
    const clk = (m && isPlain(m.clock)) ? m.clock : {};
    const today = (typeof clk.date === 'string' && parseIso(clk.date)) ? clk.date
        : ((typeof w.today === 'string' && parseIso(w.today)) ? w.today : '');
    const climate = (sw.climate && sw.climate !== 'auto') ? sw.climate : (w.climate || 'temperate');
    const primaryLoc = cleanLine(
        (api && api.state && api.state.des && api.state.des.location)
            || (typeof w.location === 'string' ? w.location : ''),
        80,
    );
    const areas = [];
    const pushArea = raw => {
        const a = cleanLine(raw, 80);
        if (!a || !isSafeKey(a, 80) || hasSpoiler(m, a)) return;
        areas.push(a);
    };
    if (primaryLoc) pushArea(primaryLoc);
    let lib = null;
    if (api && typeof api.library === 'function') {
        try { lib = api.library(); } catch (_e) { lib = null; }
    }
    const worldLocs = (m && isPlain(m.world) && Array.isArray(m.world.locations))
        ? m.world.locations
        : (lib && isPlain(lib.world) && Array.isArray(lib.world.locations) ? lib.world.locations : []);
    for (const loc of worldLocs) {
        if (isPlain(loc) && loc.label) pushArea(loc.label);
    }
    if (m && isPlain(m.cast)) {
        for (const c of Object.values(m.cast)) {
            if (!isPlain(c) || c.pending || isHiddenChar(c) || !c.area) continue;
            pushArea(c.area);
        }
    }
    if (isPlain(w.areaDays)) {
        for (const ak of Object.keys(w.areaDays)) {
            if (isSafeKey(ak)) pushArea(ak);
        }
    }
    return buildWeatherModel(w, {
        today,
        time: clk.time || '',
        units: sw.units || 'C',
        climate,
        hemisphere: sw.hemisphere || 'north',
        multiDayStorms: !!sw.multiDayStorms,
        location: primaryLoc,
        areas: areas.slice(0, MAX_WEATHER_AREAS),
        seed: (m && m.chatId) || '',
    });
}

function findAreaBucket(w, area) {
    const ak = String(area || '').trim().toLowerCase();
    if (!ak || !isSafeKey(ak) || !isPlain(w) || !isPlain(w.areaDays)) return null;
    if (hasOwn(w.areaDays, ak) && isPlain(w.areaDays[ak])) return w.areaDays[ak];
    for (const k of Object.keys(w.areaDays)) {
        if (isSafeKey(k) && hasOwn(w.areaDays, k) && k.trim().toLowerCase() === ak && isPlain(w.areaDays[k])) {
            return w.areaDays[k];
        }
    }
    return null;
}

function findStoredDay(m, date, area) {
    const w = (m && isPlain(m.weather)) ? m.weather : null;
    if (!w || !parseIso(date)) return null;
    const ak = String(area || '').trim();
    if (ak) {
        const bucket = findAreaBucket(w, ak);
        return (bucket && hasOwn(bucket, date) && isPlain(bucket[date])) ? bucket[date] : null;
    }
    return (isPlain(w.days) && hasOwn(w.days, date) && isPlain(w.days[date])) ? w.days[date] : null;
}

function findDayRecord(m, model, date, area) {
    const stored = findStoredDay(m, date, area);
    if (stored) return stored;
    if (String(area || '').trim()) return null;
    if (!model) return null;
    return [...(model.week || []), ...(model.next || [])].find(d => d && d.date === date) || null;
}

function collectPinnedRows(m, model) {
    const w = (m && isPlain(m.weather)) ? m.weather : {};
    const rows = [];
    const seen = new Set();
    const areaPinnedDates = new Set();
    const pushRow = (date, area, rec) => {
        if (!parseIso(date) || !isPlain(rec) || rec.src !== 'user') return;
        const ak = String(area || '').trim();
        if (ak && !isSafeKey(ak)) return;
        const key = `${ak.toLowerCase()}|${date}`;
        if (seen.has(key)) return;
        seen.add(key);
        if (ak) areaPinnedDates.add(date);
        rows.push({
            date,
            area: ak,
            cond: String(rec.cond || ''),
            hi: rec.hi,
            lo: rec.lo,
            now: rec.now,
            src: 'user',
            note: rec.note || '',
            advisory: rec.advisory || '',
        });
    };
    if (isPlain(w.days)) {
        for (const d of Object.keys(w.days)) {
            if (isSafeKey(d) && hasOwn(w.days, d)) pushRow(d, '', w.days[d]);
        }
    }
    if (isPlain(w.areaDays)) {
        for (const ak of Object.keys(w.areaDays)) {
            if (!isSafeKey(ak) || !hasOwn(w.areaDays, ak) || !isPlain(w.areaDays[ak])) continue;
            const bucket = w.areaDays[ak];
            for (const d of Object.keys(bucket)) {
                if (isSafeKey(d) && hasOwn(bucket, d)) pushRow(d, ak, bucket[d]);
            }
        }
    }
    if (model) {
        const hasEntries = Array.isArray(model.pinnedEntries);
        const modelGlobal = new Set();
        const modelAreaDates = new Set(areaPinnedDates);
        if (isPlain(model.pinnedAreaDates)) {
            for (const ak of Object.keys(model.pinnedAreaDates)) {
                if (!isSafeKey(ak) || !Array.isArray(model.pinnedAreaDates[ak])) continue;
                for (const d of model.pinnedAreaDates[ak]) {
                    if (parseIso(d)) modelAreaDates.add(d);
                }
            }
        }
        if (hasEntries) {
            for (const ent of model.pinnedEntries) {
                if (!isPlain(ent) || !parseIso(ent.date)) continue;
                const ak = String(ent.area || '').trim();
                if (!ak) modelGlobal.add(ent.date);
                else if (isSafeKey(ak)) modelAreaDates.add(ent.date);
            }
        }
        // Only treat week/next rows as global pins when confirmed global (never an area-only pin).
        if (!model.area) {
            for (const d of [...(model.week || []), ...(model.next || [])]) {
                if (!d || d.src !== 'user' || !parseIso(d.date)) continue;
                const isGlobal = hasEntries
                    ? modelGlobal.has(d.date)
                    : (!modelAreaDates.has(d.date) && !(isPlain(w.days) && hasOwn(w.days, d.date) && (!isPlain(w.days[d.date]) || w.days[d.date].src !== 'user')));
                if (isGlobal) pushRow(d.date, '', d);
            }
        }
        if (hasEntries) {
            for (const ent of model.pinnedEntries) {
                if (!isPlain(ent) || !parseIso(ent.date)) continue;
                const ak = String(ent.area || '').trim();
                if (ak && !isSafeKey(ak)) continue;
                const key = `${ak.toLowerCase()}|${ent.date}`;
                if (seen.has(key)) continue;
                const rec = findDayRecord(m, ak ? null : model, ent.date, ak);
                pushRow(ent.date, ak, (rec && rec.src === 'user') ? rec : { cond: '', src: 'user' });
            }
        }
    }
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.area.localeCompare(b.area));
    return rows;
}

function condOptionsHtml(cur, customList, m, s, tokCond = id => id) {
    const selected = String(cur || 'sunny');
    const stdOpts = Object.entries(CONDS).map(([id, v]) => opt(id, selected, `${v.icon} ${v.label}`)).join('');
    const genreOpts = Object.entries(GENRE_CONDS).map(([id, v]) => opt(id, selected, `${v.icon} ${v.label}`)).join('');
    const custOpts = customList.map(c => {
        const tok = tokCond(c.id);
        return opt(tok, c.id === selected ? tok : '', `${displayText(m, c.icon, s)} ${displayText(m, c.label, s)}`);
    }).join('');
    const known = hasOwn(CONDS, selected) || hasOwn(GENRE_CONDS, selected) || customList.some(c => c.id === selected);
    const fbTok = (!known && selected) ? tokCond(selected) : '';
    const fallback = (!known && selected)
        ? `<optgroup label="Current">${opt(fbTok, fbTok, `${displayText(m, selected, s)} (missing)`)}</optgroup>`
        : '';
    return `${fallback}<optgroup label="Standard">${stdOpts}</optgroup>`
        + `<optgroup label="Genre">${genreOpts}</optgroup>`
        + (custOpts ? `<optgroup label="Custom">${custOpts}</optgroup>` : '');
}

/**
 * Mount the chat-scoped Weather pin/override and custom genre conditions panels.
 * Returns `{ refresh, destroy }`.
 */
export function renderWeatherTools(host, api, ui = {}) {
    if (!host) return { refresh() {}, destroy() {} };
    const prev = _hostCleanups.get(host);
    if (typeof prev === 'function') prev();

    const sfx = cleanSuffix(ui);
    const pfx = `phx-wx${sfx}`;
    const pinsDkey = `weather-pins${sfx}`;
    const customDkey = `weather-custom${sfx}`;
    const openMap = (ui && ui.openMap) || null;
    const isHostAlive = hostAliveGuard(host, ui);
    const alive = makeAlive(api, isHostAlive);
    const initMem = readMem(api);
    const initEpoch = api && api.state ? api.state.chatEpoch : 0;

    if (!initMem) {
        host.innerHTML = '<div class="phx-note phx-wt-empty" data-wx-pins data-wx-custom><small class="phx-dim">Open a chat to pin forecast days or add custom genre weather conditions.</small></div>';
        return { refresh() {}, destroy() {} };
    }

    const initS = readSettings(api) || {};
    const initModel = loadWeatherModel(api, initMem, initS);
    let st = (ui && ui.wxState && ui.wxState.mem === initMem && ui.wxState.epoch === initEpoch)
        ? ui.wxState
        : null;
    if (!st) {
        st = {
            mem: initMem,
            epoch: initEpoch,
            pin: freshPinDraft(initModel.today, initModel.units),
            cond: freshCondDraft(),
            pinMsg: null,
            condMsg: null,
        };
        if (ui && typeof ui === 'object') ui.wxState = st;
    } else {
        if (!st.pin) st.pin = freshPinDraft(initModel.today, initModel.units);
        if (!st.cond) st.cond = freshCondDraft();
    }

    let initForceOpen = null;
    if (ui && isPlain(ui.wxFocus)) {
        const focus = ui.wxFocus;
        ui.wxFocus = null;
        const fDate = String(focus.date || '');
        const fArea = String(focus.area || '').trim();
        if (parseIso(fDate) && (!fArea || isSafeKey(fArea))) {
            const fRec = findDayRecord(initMem, initModel, fDate, fArea) || { cond: 'sunny' };
            st.pin = projectPinDraft(initMem, initS, fDate, fArea, fRec, initModel.units, { editing: fRec.src === 'user' });
            st.pinMsg = null;
            setOpenInMap(openMap, pinsDkey, true);
            initForceOpen = pinsDkey;
        }
    }

    const areaTok = createTokenizer(WX_AREA_TOK_PREFIX);
    const condTok = createTokenizer(WXC_TOK_PREFIX);
    let pinBusy = false;
    let condBusy = false;
    let pinRev = 0;
    let condRev = 0;
    let destroyed = false;
    const canAct = () => !destroyed && alive();
    const markDirty = (k, on) => { if (ui && typeof ui.setDirty === 'function') ui.setDirty(k, !!on); };

    const resolvePinCond = raw => {
        const s = String(raw || '');
        if (!s) return '';
        if (hasOwn(CONDS, s) || hasOwn(GENRE_CONDS, s)) return s;
        return condTok.untok(s);
    };

    const readPinInputs = () => {
        if (typeof host.querySelectorAll !== 'function') return;
        for (const el of host.querySelectorAll('[data-wx-f]')) {
            const k = el.dataset && el.dataset.wxF;
            if (!k || !WX_FIELDS.has(k)) continue;
            if (k === 'cond') {
                const resolved = resolvePinCond(el.value);
                if (resolved !== null) st.pin.cond = resolved;
            } else {
                const next = String(el.value ?? '');
                if (k === 'date' && next !== st.pin.date) st.pin.dateTouched = true;
                st.pin[k] = next;
            }
        }
    };
    const readCondInputs = () => {
        if (typeof host.querySelectorAll !== 'function') return;
        for (const el of host.querySelectorAll('[data-wxc-f]')) {
            const k = el.dataset && el.dataset.wxcF;
            if (!k || !WXC_FIELDS.has(k)) continue;
            st.cond[k] = el.type === 'checkbox' ? !!el.checked : String(el.value ?? '');
        }
    };

    const draw = ({ keepFocus = true, forceOpen = null } = {}) => {
        if (!canAct()) return;
        const m = readMem(api);
        if (!m) return;
        const s = readSettings(api) || {};
        const sw = s.weather || {};
        const snap = keepFocus && host.innerHTML ? captureUiState(host) : null;

        const model = loadWeatherModel(api, m, s);
        const dispUnits = model.units === 'F' ? 'F' : 'C';
        const customRaw = (isPlain(m.weather) && Array.isArray(m.weather.customConditions))
            ? m.weather.customConditions
            : (model.customConditions || []);
        const custom = sanitizeCustomConditions(customRaw);
        const cat = condCatalog(custom);
        const pinned = collectPinnedRows(m, model);

        const upcoming = [];
        const seenUp = new Set();
        for (const d of [...(model.week || []), ...(model.next || [])]) {
            if (!d || !parseIso(d.date) || d.past || seenUp.has(d.date)) continue;
            seenUp.add(d.date);
            upcoming.push(d);
        }

        const primaryLow = String(model.primaryLocation || '').trim().toLowerCase();
        const areaOpts = [];
        const seenArea = new Set();
        const addAreaOpt = raw => {
            const a = String(raw || '').trim();
            const low = a.toLowerCase();
            if (!a || !isSafeKey(low) || low === primaryLow || seenArea.has(low)) return;
            if (hasSpoiler(m, a)) return;
            const safe = safeProseText(m, a, s);
            if (safe !== a) return;
            seenArea.add(low);
            areaOpts.push(a);
        };
        for (const a of (model.areas || [])) addAreaOpt(a);
        if (isPlain(m.weather) && isPlain(m.weather.areaDays)) {
            for (const ak of Object.keys(m.weather.areaDays)) addAreaOpt(ak);
        }

        const globalPinnedDates = new Set();
        const areaPinsByDate = new Map();
        for (const pr of pinned) {
            if (!pr.area) globalPinnedDates.add(pr.date);
            else areaPinsByDate.set(pr.date, (areaPinsByDate.get(pr.date) || 0) + 1);
        }
        const pinDis = pinBusy ? ' disabled' : '';
        const condDis = condBusy ? ' disabled' : '';

        const renderDayRow = (row, { showArea = false } = {}) => {
            const isPinned = showArea ? row.src === 'user' : globalPinnedDates.has(row.date);
            const areaPinCount = showArea ? 0 : (areaPinsByDate.get(row.date) || 0);
            const meta = row.cond ? condMeta(row.cond, { catalog: cat, night: false }) : null;
            const icon = meta ? displayText(m, meta.icon, s) : '🌤️';
            const label = meta ? displayText(m, meta.label, s) : 'Unset';
            const temps = row.hi != null
                ? `${fmtTemp(row.hi, dispUnits)}${row.lo != null ? ' / ' + fmtTemp(row.lo, dispUnits) : ''}${row.now != null ? ` · now ${fmtTemp(row.now, dispUnits)}` : ''}`
                : '—';
            const areaRaw = showArea ? String(row.area || '') : '';
            const aTok = areaTok.tok(areaRaw);
            const rowKey = `${row.date}|${aTok}`;
            const areaLabel = areaRaw ? displayText(m, areaRaw, s) : '';
            const noteTxt = row.note ? displayText(m, row.note, s) : '';
            const advTxt = row.advisory ? displayText(m, row.advisory, s) : '';
            const badges = [
                row.today ? '<span class="phx-badge phx-badge-act">Today</span>' : '',
                isPinned ? '<span class="phx-badge phx-badge-pin" data-wx-pinned-badge>Pinned</span>' : '',
                areaPinCount > 0 ? `<span class="phx-badge phx-badge-app" data-wx-area-pin-badge title="Has area-only pinned override(s)">📍 ${areaPinCount} area pin${areaPinCount === 1 ? '' : 's'}</span>` : '',
                row.src === 'des' ? '<span class="phx-badge phx-badge-est">DES</span>' : '',
                (showArea && areaLabel) ? `<span class="phx-badge phx-badge-app" title="Area override">📍 ${esc(areaLabel)}</span>` : '',
            ].filter(Boolean).join(' ');
            const subBits = [
                noteTxt ? `Note: ${noteTxt}` : '',
                advTxt ? `Advisory: ${advTxt}` : '',
            ].filter(Boolean).join(' · ');
            return `<div class="phx-wx-row${isPinned ? ' is-pinned' : ''}${row.today ? ' is-today' : ''}" data-wx-row="${esc(rowKey)}">
              <div class="phx-wx-row-main">
                <div class="phx-wx-row-top">
                  <b class="phx-wx-date">${esc(row.date)}</b>
                  ${row.day ? `<small class="phx-dim">${esc(String(row.day).slice(0, 3))}</small>` : ''}
                  <span>${esc(icon)} ${esc(label)}</span>
                  <span class="phx-wx-temps">${esc(temps)}</span>
                  ${badges}
                </div>
                ${subBits ? `<small class="phx-dim phx-wx-sub">${esc(subBits)}</small>` : ''}
              </div>
              <div class="phx-wx-row-acts">
                <button type="button" class="menu_button phx-mini" data-wx-edit="${esc(rowKey)}" data-wx-date="${esc(row.date)}" data-wx-area="${esc(aTok)}"${pinDis}>${isPinned ? 'Edit' : 'Pin'}</button>
                ${isPinned ? `<button type="button" class="menu_button phx-mini" data-wx-unpin="${esc(rowKey)}" data-wx-date="${esc(row.date)}" data-wx-area="${esc(aTok)}" title="Remove author pin and restore model forecast"${pinDis}>Unpin</button>` : ''}
              </div>
            </div>`;
        };

        if (!st.pin) st.pin = freshPinDraft(model.today, model.units);
        if (!st.cond) st.cond = freshCondDraft();
        const pd = st.pin;
        if (!pd.date && !pd.dateTouched && model.today && !pd.editing) pd.date = model.today;
        const pAreaRed = isFieldRedacted(pd, 'area');
        const pNoteRed = isFieldRedacted(pd, 'note');
        const pAdvRed = isFieldRedacted(pd, 'advisory');
        const pClr = (k, lbl) => isFieldRedacted(pd, k) ? redClearBtn('data-wx-clr', k, lbl, pinBusy) : '';
        const pinsOpen = isOpenInMap(openMap, pinsDkey, false);
        const customOpen = isOpenInMap(openMap, customDkey, false);
        const disabledNote = sw.enabled === false
            ? '<div class="phx-wt-msg is-warn"><small>Weather app is currently turned off. Pinned days and custom conditions are still saved for this chat.</small></div>'
            : '';

        const cd = st.cond;
        const isEditingCond = !!cd.origId;
        const atCap = custom.length >= MAX_CUSTOM_CONDITIONS && !isEditingCond;
        const genreNote = Object.values(GENRE_CONDS).map(c => `${esc(c.icon)} ${esc(c.label)}`).join(' · ');
        const cRedAttr = k => isFieldRedacted(cd, k) ? ' data-wx-redacted="1"' : '';
        const cPh = (k, fb) => isFieldRedacted(cd, k) ? REDACTED_TEXT : fb;
        const cClr = (k, lbl) => isFieldRedacted(cd, k) ? redClearBtn('data-wxc-clr', k, lbl, condBusy) : '';

        host.innerHTML = `<div class="phx-wt-panel" data-weather-tools>
          <details class="phx-sec phx-wt-sec" data-dkey="${esc(pinsDkey)}" data-wx-pins${pinsOpen ? ' open' : ''}>
            <summary><b>📌 Pin &amp; override forecast days</b> <span class="phx-badge phx-badge-est" data-wx-pin-count>${pinned.length} pinned</span> <small class="phx-dim">0 tokens · this chat</small></summary>
            <div class="phx-wt-body">
              ${disabledNote}
              <small class="phx-dim">Pinned days (<code>src: user</code>) stay locked across forecast refreshes, climate changes, and DES tracker updates, and appear on the Plot Timeline.</small>
              ${msgHtml('data-wx-msg', st.pinMsg)}
              <div class="phx-wt-form" data-wx-form>
                <div class="phx-grid2">
                  ${wtFld(`${pfx}-date`, 'Date <small>(YYYY-MM-DD)</small>', `<input class="text_pole" type="date" data-wx-f="date" data-no-assist="1" placeholder="YYYY-MM-DD" value="${esc(pd.date)}">`)}
                  ${wtFld(`${pfx}-area`, 'Area <small>(optional)</small>', `<input class="text_pole" type="text" list="${esc(pfx)}-areas" data-wx-f="area" data-no-assist="1"${pAreaRed ? ' data-wx-redacted="1"' : ''} maxlength="80" placeholder="${esc(pAreaRed ? REDACTED_TEXT : 'Primary location (blank)')}" value="${esc(pd.area)}">`, [tip(`Leave blank to pin the primary forecast. Pick or type a secondary area name (matching a character area, up to ${MAX_WEATHER_AREAS} areas) for a local override.`), pClr('area', 'area')].filter(Boolean).join(' '), { after: `<datalist id="${esc(pfx)}-areas">${areaOpts.map(a => `<option value="${esc(a)}"></option>`).join('')}</datalist>` })}
                  ${wtFld(`${pfx}-cond`, 'Condition', `<select class="text_pole" data-wx-f="cond">${condOptionsHtml(pd.cond, custom, m, s, id => condTok.tok(id))}</select>`)}
                  ${wtFld(`${pfx}-units`, 'Input units', `<select class="text_pole" data-wx-f="units">${opt('C', pd.units, '°C')}${opt('F', pd.units, '°F')}</select>`, tip('Temperatures are converted and stored consistently; changing this only affects the numbers entered in this form.'))}
                </div>
                <div class="phx-wx-temps-grid">
                  ${wtFld(`${pfx}-hi`, `High (°${esc(pd.units)})`, `<input class="text_pole" type="number" step="1" data-wx-f="hi" placeholder="keep / auto" value="${esc(pd.hi)}">`)}
                  ${wtFld(`${pfx}-lo`, `Low (°${esc(pd.units)})`, `<input class="text_pole" type="number" step="1" data-wx-f="lo" placeholder="keep / auto" value="${esc(pd.lo)}">`)}
                  ${wtFld(`${pfx}-now`, `Now (°${esc(pd.units)})`, `<input class="text_pole" type="number" step="1" data-wx-f="now" placeholder="optional" value="${esc(pd.now)}">`, tip('Leave blank to clear a pinned current temperature and follow the deterministic hourly curve.'))}
                </div>
                <div class="phx-grid2">
                  ${wtFld(`${pfx}-note`, 'Note <small>(optional)</small>', `<input class="text_pole" type="text" data-wx-f="note"${pNoteRed ? ' data-wx-redacted="1"' : ''} maxlength="160" placeholder="${esc(pNoteRed ? REDACTED_TEXT : 'e.g. Festival parade afternoon')}" value="${esc(pd.note)}">`, pClr('note', 'note'))}
                  ${wtFld(`${pfx}-advisory`, 'Advisory <small>(optional)</small>', `<input class="text_pole" type="text" data-wx-f="advisory"${pAdvRed ? ' data-wx-redacted="1"' : ''} maxlength="180" placeholder="${esc(pAdvRed ? REDACTED_TEXT : 'Custom alert text (overrides default)')}" value="${esc(pd.advisory)}">`, pClr('advisory', 'advisory'))}
                </div>
                <div class="phx-row phx-wt-acts">
                  <button type="button" class="menu_button" data-wx-act="save"${pinDis}>📌 ${pd.editing ? 'Update pinned day' : 'Pin day'}</button>
                  <button type="button" class="menu_button phx-mini" data-wx-act="clear"${pinDis}>Clear form</button>
                </div>
              </div>
              <div class="phx-wt-subsec" data-wx-pinned-list>
                <div class="phx-wt-subhead"><b>Pinned overrides</b> <small class="phx-dim">(${pinned.length})</small></div>
                ${pinned.length
                    ? `<div class="phx-wx-list">${pinned.map(r => renderDayRow(r, { showArea: true })).join('')}</div>`
                    : '<small class="phx-dim">No pinned days yet. Pick a date above or click Pin on an upcoming day.</small>'}
              </div>
              <div class="phx-wt-subsec" data-wx-upcoming-list>
                <div class="phx-wt-subhead"><b>Upcoming forecast</b> <small class="phx-dim">${model.today ? `from ${esc(model.today)}` : 'set a story start date to preview'}</small></div>
                ${upcoming.length
                    ? `<div class="phx-wx-list">${upcoming.map(r => renderDayRow(r)).join('')}</div>`
                    : '<small class="phx-dim">No upcoming forecast dates yet. You can still pin any YYYY-MM-DD date above.</small>'}
              </div>
            </div>
          </details>

          <details class="phx-sec phx-wt-sec" data-dkey="${esc(customDkey)}" data-wx-custom${customOpen ? ' open' : ''}>
            <summary><b>🌀 Custom genre conditions</b> <span class="phx-badge phx-badge-est" data-wxc-count>${custom.length} / ${MAX_CUSTOM_CONDITIONS}</span> <small class="phx-dim">0 tokens · this chat</small></summary>
            <div class="phx-wt-body">
              <div class="phx-note phx-wx-genre-note" data-wxc-builtins><small><b>Built-in genre conditions (${Object.keys(GENRE_CONDS).length}):</b> ${genreNote}. Add custom world conditions below (usable in pins and DES weather matching).</small></div>
              ${msgHtml('data-wxc-msg', st.condMsg)}
              ${custom.length ? `<div class="phx-wx-list" data-wxc-list>${custom.map(c => {
                  const cLabel = displayText(m, c.label, s);
                  const cIcon = displayText(m, c.icon, s);
                  const cGenre = displayText(m, c.genre || 'custom', s);
                  const cAdv = c.advisory ? displayText(m, c.advisory, s) : '';
                  const cNight = (c.nightIcon !== c.icon || c.nightLabel !== c.label)
                      ? `Night: ${displayText(m, c.nightIcon, s)} ${displayText(m, c.nightLabel, s)}`
                      : '';
                  const cIdDisp = displayText(m, c.id, s);
                  const cTok = condTok.tok(c.id);
                  const sub = [cNight, cAdv].filter(Boolean).join(' · ');
                  return `<div class="phx-wx-row" data-wxc-row="${esc(cTok)}">
                    <div class="phx-wx-row-main">
                      <div class="phx-wx-row-top">
                        <span>${esc(cIcon)} <b>${esc(cLabel)}</b></span>
                        <code class="phx-wt-code">${esc(cIdDisp)}</code>
                        <span class="phx-badge phx-badge-est">${esc(cGenre)}</span>
                        ${c.bad ? '<span class="phx-badge phx-badge-warn">inclement</span>' : ''}
                        ${c.severe ? `<span class="phx-badge phx-badge-app">${esc(c.severe)}</span>` : ''}
                      </div>
                      ${sub ? `<small class="phx-dim phx-wx-sub">${esc(sub)}</small>` : ''}
                    </div>
                    <div class="phx-wx-row-acts">
                      <button type="button" class="menu_button phx-mini" data-wxc-edit="${esc(cTok)}"${condDis}>Edit</button>
                      <button type="button" class="menu_button phx-mini phx-red" data-wxc-del="${esc(cTok)}"${condDis}>Remove</button>
                    </div>
                  </div>`;
              }).join('')}</div>` : '<small class="phx-dim">No custom conditions yet.</small>'}
              <div class="phx-wt-form" data-wxc-form>
                <div class="phx-wt-subhead"><b>${isEditingCond ? `Edit condition (${esc(displayText(m, cd.origId, s))})` : 'Add custom condition'}</b>${atCap ? ` <small class="phx-warn">Limit reached (${MAX_CUSTOM_CONDITIONS} / ${MAX_CUSTOM_CONDITIONS}). Remove one to add another.</small>` : ''}</div>
                <div class="phx-grid2">
                  ${wtFld(`${pfx}-cid`, 'ID <small>(slug, optional)</small>', `<input class="text_pole" type="text" data-wxc-f="id" data-no-assist="1"${cRedAttr('id')} maxlength="32" autocomplete="off" placeholder="${esc(cPh('id', 'e.g. ember_fall'))}" value="${esc(cd.id)}">`, [tip('Lowercase letters, digits, underscores, or hyphens (max 32; spaces and hyphens convert to _). Blank derives from the label. Built-in standard and genre IDs cannot be reused.'), cClr('id', 'condition ID')].filter(Boolean).join(' '))}
                  ${wtFld(`${pfx}-clabel`, 'Label', `<input class="text_pole" type="text" data-wxc-f="label"${cRedAttr('label')} maxlength="40" placeholder="${esc(cPh('label', 'e.g. Ember fall'))}" value="${esc(cd.label)}">`, cClr('label', 'label'))}
                  ${wtFld(`${pfx}-cicon`, 'Icon', `<input class="text_pole" type="text" data-wxc-f="icon" data-no-assist="1"${cRedAttr('icon')} maxlength="12" placeholder="${esc(cPh('icon', '🌀'))}" value="${esc(cd.icon)}">`, cClr('icon', 'icon'))}
                  ${wtFld(`${pfx}-cgenre`, 'Genre tag', `<input class="text_pole" type="text" data-wxc-f="genre" data-no-assist="1"${cRedAttr('genre')} maxlength="24" placeholder="${esc(cPh('genre', 'custom'))}" value="${esc(cd.genre)}">`, cClr('genre', 'genre tag'))}
                  ${wtFld(`${pfx}-cnicon`, 'Night icon <small>(optional)</small>', `<input class="text_pole" type="text" data-wxc-f="nightIcon" data-no-assist="1"${cRedAttr('nightIcon')} maxlength="12" placeholder="${esc(cPh('nightIcon', 'Same as day'))}" value="${esc(cd.nightIcon)}">`, cClr('nightIcon', 'night icon'))}
                  ${wtFld(`${pfx}-cnlabel`, 'Night label <small>(optional)</small>', `<input class="text_pole" type="text" data-wxc-f="nightLabel"${cRedAttr('nightLabel')} maxlength="40" placeholder="${esc(cPh('nightLabel', 'Same as day'))}" value="${esc(cd.nightLabel)}">`, cClr('nightLabel', 'night label'))}
                  ${wtFld(`${pfx}-csev`, 'Severity', `<select class="text_pole" data-wxc-f="severe">${WEATHER_SEVERITIES.map(([v, l]) => opt(v, cd.severe, l)).join('')}</select>`)}
                  ${wtFld(`${pfx}-csky`, 'Sky hint <small>(optional)</small>', `<input class="text_pole" type="text" data-wxc-f="sky" data-no-assist="1"${cRedAttr('sky')} maxlength="24" placeholder="${esc(cPh('sky', 'e.g. storm, dusk'))}" value="${esc(cd.sky)}">`, cClr('sky', 'sky hint'))}
                  ${wtChk(`<input type="checkbox" data-wxc-f="bad" ${cd.bad ? 'checked' : ''}>`, 'Inclement weather', tip('Counts as bad weather for consecutive-day limits and multi-day storm streaks.'), { cls: 'phx-span2' })}
                  ${wtFld(`${pfx}-cadv`, 'Default advisory <small>(optional)</small>', `<input class="text_pole" type="text" data-wxc-f="advisory"${cRedAttr('advisory')} maxlength="180" placeholder="${esc(cPh('advisory', 'Shown when severity is set'))}" value="${esc(cd.advisory)}">`, cClr('advisory', 'default advisory'), { cls: 'phx-span2' })}
                </div>
                <div class="phx-row phx-wt-acts">
                  <button type="button" class="menu_button" data-wxc-act="save"${(atCap || condBusy) ? ' disabled' : ''}>${isEditingCond ? '💾 Save condition' : '＋ Add condition'}</button>
                  <button type="button" class="menu_button phx-mini" data-wxc-act="clear"${isEditingCond ? '' : ' hidden'}${condDis}>Cancel edit</button>
                </div>
              </div>
            </div>
          </details>
        </div>`;

        if (snap) restoreUiState(host, snap);
        if (forceOpen && typeof host.querySelectorAll === 'function') {
            const keys = Array.isArray(forceOpen) ? forceOpen : [forceOpen];
            for (const det of host.querySelectorAll('details[data-dkey]')) {
                if (det.dataset && keys.includes(det.dataset.dkey)) det.open = true;
            }
        }
    };

    const onInputOrChange = e => {
        if (!canAct()) return;
        const t = e && e.target;
        if (!t || !t.dataset) return;
        if (t.dataset.wxF && WX_FIELDS.has(t.dataset.wxF)) {
            const k = t.dataset.wxF;
            if (k === 'units') {
                if (e.type !== 'change') return;
                const prevUnits = st.pin.units === 'F' ? 'F' : 'C';
                readPinInputs();
                readCondInputs();
                const nextUnits = st.pin.units === 'F' ? 'F' : 'C';
                st.pin.units = nextUnits;
                if (prevUnits !== nextUnits) {
                    const hasOrig = !!(st.pin.origF && st.pin.origShown && st.pin.origShown.units === prevUnits);
                    for (const tk of ['hi', 'lo', 'now']) {
                        const raw = String(st.pin[tk] ?? '').trim();
                        if (!raw) {
                            if (hasOrig && st.pin.origShown[tk] !== '') st.pin.origShown[tk] = null;
                            continue;
                        }
                        const n = Number(raw);
                        if (!Number.isFinite(n)) {
                            if (hasOrig) st.pin.origShown[tk] = null;
                            continue;
                        }
                        if (hasOrig && st.pin.origShown[tk] !== null && raw === st.pin.origShown[tk] && st.pin.origF[tk] != null) {
                            const conv = fToUnitStr(st.pin.origF[tk], nextUnits);
                            st.pin[tk] = conv;
                            st.pin.origShown[tk] = conv;
                        } else {
                            const f = prevUnits === 'C' ? (n * 9 / 5 + 32) : n;
                            st.pin[tk] = fToUnitStr(f, nextUnits);
                            if (hasOrig) st.pin.origShown[tk] = null;
                        }
                    }
                    if (hasOrig) st.pin.origShown.units = nextUnits;
                }
                pinRev++;
                draw();
                return;
            }
            if (k === 'cond') {
                const resolved = resolvePinCond(t.value);
                if (resolved !== null) st.pin.cond = resolved;
            } else {
                if (k === 'date') st.pin.dateTouched = true;
                st.pin[k] = String(t.value ?? '');
            }
            pinRev++;
            markDirty('weather-pin', true);
            return;
        }
        if (t.dataset.wxcF && WXC_FIELDS.has(t.dataset.wxcF)) {
            const k = t.dataset.wxcF;
            st.cond[k] = t.type === 'checkbox' ? !!t.checked : String(t.value ?? '');
            condRev++;
            markDirty('weather-cond', true);
        }
    };

    const onToggle = e => {
        const d = e && e.target;
        if (!d || !d.dataset || !d.dataset.dkey) return;
        if (d.dataset.dkey === pinsDkey || d.dataset.dkey === customDkey) {
            setOpenInMap(openMap, d.dataset.dkey, !!d.open);
        }
    };

    const onClick = async e => {
        if (!canAct()) return;
        const t = e && e.target;
        if (!t || typeof t.closest !== 'function') return;
        const editBtn = t.closest('[data-wx-edit]');
        const unpinBtn = t.closest('[data-wx-unpin]');
        const wxActBtn = t.closest('[data-wx-act]');
        const wxClrBtn = t.closest('[data-wx-clr]');
        const cEditBtn = t.closest('[data-wxc-edit]');
        const cDelBtn = t.closest('[data-wxc-del]');
        const cActBtn = t.closest('[data-wxc-act]');
        const cClrBtn = t.closest('[data-wxc-clr]');
        if (!editBtn && !unpinBtn && !wxActBtn && !wxClrBtn && !cEditBtn && !cDelBtn && !cActBtn && !cClrBtn) return;

        const m = readMem(api);
        const s = readSettings(api) || {};
        if (!m) return;

        if (wxClrBtn) {
            if (pinBusy || wxClrBtn.disabled) return;
            const k = wxClrBtn.dataset.wxClr;
            if (!WX_RED_FIELDS.has(k)) return;
            readPinInputs();
            readCondInputs();
            if (clearRedactedField(st.pin, k)) {
                pinRev++;
                markDirty('weather-pin', true);
                draw();
            }
            return;
        }

        if (cClrBtn) {
            if (condBusy || cClrBtn.disabled) return;
            const k = cClrBtn.dataset.wxcClr;
            if (!WXC_RED_FIELDS.has(k)) return;
            readPinInputs();
            readCondInputs();
            if (clearRedactedField(st.cond, k)) {
                condRev++;
                markDirty('weather-cond', true);
                draw();
            }
            return;
        }

        if (editBtn) {
            if (pinBusy || editBtn.disabled) return;
            const date = String(editBtn.dataset.wxDate || '');
            const area = areaTok.untok(editBtn.dataset.wxArea || '');
            if (!parseIso(date) || area === null) return;
            readCondInputs();
            const model = loadWeatherModel(api, m, s);
            const rec = findDayRecord(m, model, date, area) || { cond: 'sunny' };
            const units = model.units === 'F' ? 'F' : 'C';
            st.pin = projectPinDraft(m, s, date, area, rec, units, { editing: rec.src === 'user' });
            st.pinMsg = null;
            pinRev++;
            markDirty('weather-pin', false);
            setOpenInMap(openMap, pinsDkey, true);
            draw({ forceOpen: pinsDkey });
            return;
        }

        if (unpinBtn) {
            if (pinBusy || unpinBtn.disabled) return;
            const date = String(unpinBtn.dataset.wxDate || '');
            const area = areaTok.untok(unpinBtn.dataset.wxArea || '');
            if (!parseIso(date) || area === null) return;
            if (typeof api.clearWeatherDay !== 'function') return;
            readPinInputs();
            readCondInputs();
            pinBusy = true;
            draw();
            let ok = false;
            let caught = null;
            try {
                ok = !!(await resolveMaybeAsync(api.clearWeatherDay(date, { area })));
            } catch (err) {
                caught = err || new Error('Could not unpin weather day.');
            } finally {
                pinBusy = false;
            }
            if (!canAct()) return;
            if (caught) {
                st.pinMsg = { tone: 'error', text: 'Could not unpin weather day.' };
                safeToast('error', (caught && caught.message) || 'Could not unpin weather day.', api);
                draw();
                return;
            }
            if (ok) {
                const msg = area ? `Unpinned ${date} (${displayText(m, area, s)}).` : `Unpinned ${date}.`;
                st.pinMsg = { tone: 'ok', text: msg };
                if (st.pin.editing && st.pin.date === date && unmaskField(st.pin, 'area').trim().toLowerCase() === area.trim().toLowerCase()) {
                    st.pin.editing = false;
                }
                safeToast('success', msg, api);
            } else {
                st.pinMsg = { tone: 'warn', text: `No pinned override found for ${date}.` };
            }
            draw();
            return;
        }

        if (wxActBtn) {
            const act = wxActBtn.dataset.wxAct;
            if (act === 'clear') {
                if (pinBusy || wxActBtn.disabled) return;
                readCondInputs();
                const model = loadWeatherModel(api, m, s);
                st.pin = freshPinDraft(model.today, model.units);
                st.pinMsg = null;
                pinRev++;
                markDirty('weather-pin', false);
                draw();
                return;
            }
            if (act === 'save') {
                if (pinBusy || wxActBtn.disabled || typeof api.setWeatherDay !== 'function') return;
                readPinInputs();
                readCondInputs();
                if (hasRedactedSentinel(st.pin, WX_RED_FIELDS)) {
                    st.pinMsg = { tone: 'error', text: REDACTED_SENTINEL_ERR };
                    safeToast('warning', st.pinMsg.text, api);
                    draw();
                    return;
                }
                const date = String(st.pin.date || '').trim();
                if (!parseIso(date)) {
                    st.pinMsg = { tone: 'error', text: 'Enter a valid date in YYYY-MM-DD format.' };
                    safeToast('warning', st.pinMsg.text, api);
                    draw();
                    return;
                }
                const readNumField = k => {
                    const el = typeof host.querySelector === 'function' ? host.querySelector(`[data-wx-f="${k}"]`) : null;
                    if (el && el.validity && el.validity.badInput) return { bad: true };
                    const raw = String(st.pin[k] ?? '').trim();
                    if (!raw) return { empty: true };
                    const n = Number(raw);
                    return Number.isFinite(n) ? { value: n } : { bad: true };
                };
                const hiR = readNumField('hi');
                const loR = readNumField('lo');
                const nowR = readNumField('now');
                if (hiR.bad || loR.bad || nowR.bad) {
                    st.pinMsg = { tone: 'error', text: 'High, low, and now temperatures must be valid numbers (or blank).' };
                    safeToast('warning', st.pinMsg.text, api);
                    draw();
                    return;
                }
                if (!hiR.empty && !loR.empty && hiR.value < loR.value) {
                    st.pinMsg = { tone: 'error', text: 'High temperature cannot be lower than low temperature.' };
                    safeToast('warning', st.pinMsg.text, api);
                    draw();
                    return;
                }
                const areaChk = validateCleanKey(unmaskField(st.pin, 'area'), 80);
                if (!areaChk.ok) {
                    st.pinMsg = { tone: 'error', text: 'Enter a different area name.' };
                    safeToast('warning', st.pinMsg.text, api);
                    draw();
                    return;
                }
                const modelNow = loadWeatherModel(api, m, s);
                const primLow = cleanLine(modelNow.primaryLocation || '', 80).toLowerCase();
                const area = (areaChk.value && primLow && areaChk.value.toLowerCase() === primLow) ? '' : areaChk.value;
                if (area && isPlain(m.weather) && isPlain(m.weather.areaDays)) {
                    const akLow = area.toLowerCase();
                    const keys = Object.keys(m.weather.areaDays).filter(k => isSafeKey(k));
                    if (!keys.some(k => k.trim().toLowerCase() === akLow) && keys.length >= MAX_WEATHER_AREAS) {
                        st.pinMsg = { tone: 'error', text: `Maximum of ${MAX_WEATHER_AREAS} pinned weather areas reached. Unpin an existing area first.` };
                        safeToast('warning', st.pinMsg.text, api);
                        draw();
                        return;
                    }
                }
                const units = st.pin.units === 'F' ? 'F' : 'C';
                const hasStoredBase = !!findStoredDay(m, date, area);
                const sameTarget = hasStoredBase
                    && st.pin.origKey === `${date}|${area.toLowerCase()}`
                    && !!(st.pin.origShown && st.pin.origShown.units === units);
                const unchanged = tk => sameTarget
                    && st.pin.origShown[tk] !== null
                    && String(st.pin[tk] ?? '').trim() === st.pin.origShown[tk];
                const patch = {
                    cond: String(st.pin.cond || 'sunny').trim(),
                    units,
                    note: unmaskField(st.pin, 'note'),
                    advisory: unmaskField(st.pin, 'advisory'),
                };
                if (nowR.empty) patch.now = '';
                else if (!unchanged('now')) patch.now = nowR.value;
                if (!hiR.empty && !unchanged('hi')) patch.hi = hiR.value;
                if (!loR.empty && !unchanged('lo')) patch.lo = loR.value;
                if (area) patch.area = area;
                const startPin = st.pin;
                const startRev = pinRev;
                pinBusy = true;
                draw();
                let saved = null;
                let caught = null;
                try {
                    saved = await resolveMaybeAsync(api.setWeatherDay(date, patch));
                } catch (err) {
                    caught = err || new Error('Could not pin weather day.');
                } finally {
                    pinBusy = false;
                }
                if (!canAct()) return;
                if (caught) {
                    st.pinMsg = { tone: 'error', text: 'Could not pin weather day.' };
                    safeToast('error', (caught && caught.message) || 'Could not pin weather day.', api);
                    draw();
                    return;
                }
                if (!saved) {
                    st.pinMsg = { tone: 'error', text: 'Could not pin weather day. Check the YYYY-MM-DD date, area limit, and condition.' };
                    safeToast('warning', st.pinMsg.text, api);
                } else {
                    const curM = readMem(api);
                    const curS = readSettings(api) || {};
                    const savedRec = isPlain(saved) ? saved : (findStoredDay(curM, date, area) || {
                        cond: patch.cond,
                        hi: hasOwn(patch, 'hi') ? toF(patch.hi, units) : (startPin.origF ? startPin.origF.hi : null),
                        lo: hasOwn(patch, 'lo') ? toF(patch.lo, units) : (startPin.origF ? startPin.origF.lo : null),
                        now: nowR.empty ? null : (hasOwn(patch, 'now') ? toF(patch.now, units) : (startPin.origF ? startPin.origF.now : null)),
                        note: patch.note,
                        advisory: patch.advisory,
                    });
                    const adjusted = isPlain(saved) && (
                        (hasOwn(patch, 'hi') && numOrNull(saved.hi) != null && toF(patch.hi, units) !== saved.hi)
                        || (hasOwn(patch, 'lo') && numOrNull(saved.lo) != null && toF(patch.lo, units) !== saved.lo)
                        || (hasOwn(patch, 'now') && patch.now !== '' && numOrNull(saved.now) != null && toF(patch.now, units) !== saved.now)
                    );
                    const baseMsg = area ? `Pinned weather for ${date} (${displayText(curM, area, curS)}).` : `Pinned weather for ${date}.`;
                    const msg = adjusted ? `${baseMsg} Temperatures were adjusted to the valid range.` : baseMsg;
                    st.pinMsg = { tone: adjusted ? 'warn' : 'ok', text: msg };
                    if (st.pin === startPin && pinRev === startRev) {
                        st.pin = projectPinDraft(curM, curS, date, area, savedRec, units, { editing: true });
                        markDirty('weather-pin', false);
                    }
                    safeToast(adjusted ? 'warning' : 'success', msg, api);
                }
                draw();
            }
            return;
        }

        const curCustom = () => {
            const raw = (isPlain(m.weather) && Array.isArray(m.weather.customConditions))
                ? m.weather.customConditions
                : (loadWeatherModel(api, m, s).customConditions || []);
            return sanitizeCustomConditions(raw);
        };

        if (cEditBtn) {
            if (condBusy || cEditBtn.disabled) return;
            const id = condTok.untok(cEditBtn.dataset.wxcEdit || '');
            if (!id) return;
            const found = curCustom().find(c => c.id === id);
            if (!found) return;
            readPinInputs();
            const red = Object.create(null);
            st.cond = {
                origId: found.id,
                id: maskField(m, s, found.id, red, 'id'),
                label: maskField(m, s, found.label, red, 'label'),
                icon: maskField(m, s, found.icon || '🌀', red, 'icon'),
                nightIcon: (found.nightIcon && found.nightIcon !== found.icon) ? maskField(m, s, found.nightIcon, red, 'nightIcon') : '',
                nightLabel: (found.nightLabel && found.nightLabel !== found.label) ? maskField(m, s, found.nightLabel, red, 'nightLabel') : '',
                genre: maskField(m, s, found.genre || 'custom', red, 'genre'),
                severe: SEVERITY_SET.has(found.severe) ? found.severe : '',
                bad: !!found.bad,
                sky: maskField(m, s, found.sky || '', red, 'sky'),
                advisory: maskField(m, s, found.advisory || '', red, 'advisory'),
                redacted: red,
            };
            st.condMsg = null;
            condRev++;
            markDirty('weather-cond', false);
            setOpenInMap(openMap, customDkey, true);
            draw({ forceOpen: customDkey });
            return;
        }

        if (cDelBtn) {
            if (condBusy || cDelBtn.disabled || typeof api.setWeatherCustomConditions !== 'function') return;
            const id = condTok.untok(cDelBtn.dataset.wxcDel || '');
            if (!id) return;
            const list = curCustom();
            const target = list.find(c => c.id === id);
            if (!target) return;
            const next = list.filter(c => c.id !== id);
            readPinInputs();
            readCondInputs();
            condBusy = true;
            draw();
            let res = undefined;
            let caught = null;
            try {
                res = await resolveMaybeAsync(api.setWeatherCustomConditions(next));
            } catch (err) {
                caught = err || new Error('Could not remove custom condition.');
            } finally {
                condBusy = false;
            }
            if (!canAct()) return;
            if (caught) {
                st.condMsg = { tone: 'error', text: 'Could not remove custom condition.' };
                safeToast('error', (caught && caught.message) || 'Could not remove custom condition.', api);
                draw();
                return;
            }
            if (res === null || res === false || (Array.isArray(res) && res.some(c => c && c.id === id))) {
                st.condMsg = { tone: 'error', text: 'Could not remove custom condition.' };
                safeToast('warning', st.condMsg.text, api);
                draw();
                return;
            }
            if (st.cond.origId === id) {
                st.cond = freshCondDraft();
                markDirty('weather-cond', false);
            }
            const msg = `Removed custom condition "${displayText(m, target.label, s)}".`;
            st.condMsg = { tone: 'ok', text: msg };
            safeToast('info', msg, api);
            draw();
            return;
        }

        if (cActBtn) {
            const act = cActBtn.dataset.wxcAct;
            if (act === 'clear') {
                if (condBusy || cActBtn.disabled) return;
                readPinInputs();
                st.cond = freshCondDraft();
                st.condMsg = null;
                condRev++;
                markDirty('weather-cond', false);
                draw();
                return;
            }
            if (act === 'save') {
                if (condBusy || cActBtn.disabled || typeof api.setWeatherCustomConditions !== 'function') return;
                readPinInputs();
                readCondInputs();
                if (hasRedactedSentinel(st.cond, WXC_RED_FIELDS)) {
                    st.condMsg = { tone: 'error', text: REDACTED_SENTINEL_ERR };
                    safeToast('warning', st.condMsg.text, api);
                    draw();
                    return;
                }
                const list = curCustom();
                const origId = String(st.cond.origId || '');
                const idx = origId ? list.findIndex(c => c.id === origId) : -1;
                if (idx < 0 && list.length >= MAX_CUSTOM_CONDITIONS) {
                    st.condMsg = { tone: 'error', text: `Maximum of ${MAX_CUSTOM_CONDITIONS} custom conditions reached.` };
                    safeToast('warning', st.condMsg.text, api);
                    draw();
                    return;
                }
                const label = unmaskField(st.cond, 'label').trim();
                const rawIdInput = unmaskField(st.cond, 'id').trim();
                if (!label || !label.replace(/<[^>]*>/g, '').trim()) {
                    st.condMsg = { tone: 'error', text: 'Enter a condition label (HTML tags are stripped).' };
                    safeToast('warning', st.condMsg.text, api);
                    draw();
                    return;
                }
                if (rawIdInput && !isSafeKey(rawIdInput, Math.max(32, rawIdInput.length))) {
                    st.condMsg = { tone: 'error', text: 'That condition ID is reserved. Choose another ID.' };
                    safeToast('warning', st.condMsg.text, api);
                    draw();
                    return;
                }
                const candId = rawIdInput ? slugCondId(rawIdInput) : slugCondId(label);
                if (!candId) {
                    st.condMsg = { tone: 'error', text: 'Enter a valid ID starting with a letter or digit (a–z, 0–9, _, or -; hyphens convert to _).' };
                    safeToast('warning', st.condMsg.text, api);
                    draw();
                    return;
                }
                if (!isSafeKey(candId, 32)) {
                    st.condMsg = { tone: 'error', text: 'That condition ID is reserved. Choose another ID.' };
                    safeToast('warning', st.condMsg.text, api);
                    draw();
                    return;
                }
                if (hasOwn(CONDS, candId) || hasOwn(GENRE_CONDS, candId)) {
                    st.condMsg = { tone: 'error', text: `"${displayText(m, candId, s)}" is a built-in weather condition ID and cannot be overridden. Choose another ID.` };
                    safeToast('warning', st.condMsg.text, api);
                    draw();
                    return;
                }
                const cleaned = sanitizeCustomConditions([{
                    id: candId,
                    label,
                    icon: unmaskField(st.cond, 'icon').trim() || '🌀',
                    nightIcon: unmaskField(st.cond, 'nightIcon').trim(),
                    nightLabel: unmaskField(st.cond, 'nightLabel').trim(),
                    genre: unmaskField(st.cond, 'genre').trim() || 'custom',
                    severe: SEVERITY_SET.has(st.cond.severe) ? st.cond.severe : '',
                    bad: !!st.cond.bad,
                    sky: unmaskField(st.cond, 'sky').trim(),
                    advisory: unmaskField(st.cond, 'advisory').trim(),
                }])[0];
                if (!cleaned) {
                    st.condMsg = { tone: 'error', text: 'Enter a valid ID starting with a letter or digit (a–z, 0–9, _, or -; hyphens convert to _).' };
                    safeToast('warning', st.condMsg.text, api);
                    draw();
                    return;
                }
                if (list.some((c, i) => i !== idx && c.id === cleaned.id)) {
                    st.condMsg = { tone: 'error', text: `A custom condition with ID "${displayText(m, cleaned.id, s)}" already exists.` };
                    safeToast('warning', st.condMsg.text, api);
                    draw();
                    return;
                }
                const next = list.slice();
                if (idx >= 0) next[idx] = cleaned;
                else next.push(cleaned);
                const startCond = st.cond;
                const startRev = condRev;
                condBusy = true;
                draw();
                let res = undefined;
                let caught = null;
                try {
                    res = await resolveMaybeAsync(api.setWeatherCustomConditions(next));
                } catch (err) {
                    caught = err || new Error('Could not save custom condition.');
                } finally {
                    condBusy = false;
                }
                if (!canAct()) return;
                if (caught) {
                    st.condMsg = { tone: 'error', text: 'Could not save custom condition.' };
                    safeToast('error', (caught && caught.message) || 'Could not save custom condition.', api);
                    draw();
                    return;
                }
                if (res === null || res === false || (Array.isArray(res) && !res.some(c => c && c.id === cleaned.id))) {
                    st.condMsg = { tone: 'error', text: 'Could not save custom condition (rejected by weather store).' };
                    safeToast('warning', st.condMsg.text, api);
                    draw();
                    return;
                }
                if (st.cond === startCond && condRev === startRev) {
                    st.cond = freshCondDraft();
                    markDirty('weather-cond', false);
                }
                const msg = `${idx >= 0 ? 'Updated' : 'Added'} custom condition "${displayText(m, cleaned.label, s)}".`;
                st.condMsg = { tone: 'ok', text: msg };
                safeToast('success', msg, api);
                draw();
            }
        }
    };

    if (typeof host.addEventListener === 'function') {
        host.addEventListener('input', onInputOrChange);
        host.addEventListener('change', onInputOrChange);
        host.addEventListener('click', onClick);
        host.addEventListener('toggle', onToggle, true);
    }

    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        areaTok.clear();
        condTok.clear();
        markDirty('weather-pin', false);
        markDirty('weather-cond', false);
        if (typeof host.removeEventListener === 'function') {
            host.removeEventListener('input', onInputOrChange);
            host.removeEventListener('change', onInputOrChange);
            host.removeEventListener('click', onClick);
            host.removeEventListener('toggle', onToggle, true);
        }
        if (_hostCleanups.get(host) === destroy) _hostCleanups.delete(host);
    };
    _hostCleanups.set(host, destroy);
    draw({ keepFocus: false, forceOpen: initForceOpen });
    return {
        refresh: () => { if (canAct()) { readPinInputs(); readCondInputs(); draw({ keepFocus: true }); } },
        destroy,
    };
}

/* ================================================================== Hotlines Panel */

function freshHotlineDraft() {
    return {
        id: '',
        number: '',
        label: '',
        category: 'service',
        secret: false,
        unlisted: false,
        enabled: true,
        once: false,
        hideFromMe: false,
        response: '',
        setFlag: '',
        eventId: '',
        origEventId: '',
        rotatingCount: 0,
        redacted: Object.create(null),
    };
}

function readHotlines(api, m, sessionHidden = null) {
    let rawList = [];
    if (api && typeof api.getHotlines === 'function') {
        try {
            const res = api.getHotlines();
            rawList = Array.isArray(res) ? res : [];
        } catch (_e) { rawList = []; }
    } else if (m && Array.isArray(m.hotlines)) {
        rawList = m.hotlines;
    }
    // Fail closed: also honor `hideFromMe` directly on raw `m.hotlines` entries in case
    // a caller's `getHotlines()` normalizer omits the flag.
    const rawHiddenIds = new Set();
    const rawHiddenNums = new Set();
    if (m && Array.isArray(m.hotlines)) {
        for (const r of m.hotlines) {
            if (!isPlain(r) || !r.hideFromMe) continue;
            if (r.id) rawHiddenIds.add(String(r.id));
            const nn = normalizeDialNumber(r.number || r.normNumber || '');
            if (nn) rawHiddenNums.add(nn);
        }
    }
    const out = [];
    for (const h of rawList) {
        if (!isPlain(h) || !h.id) continue;
        const id = String(h.id);
        if (!isSafeKey(id)) continue;
        const normNumber = String(h.normNumber || normalizeDialNumber(h.number || ''));
        const rawHidden = rawHiddenIds.has(id) || (!!normNumber && rawHiddenNums.has(normNumber));
        if (!h.hideFromMe && rawHidden && sessionHidden) sessionHidden.add(id);
        const hideFromMe = !!h.hideFromMe || rawHidden || !!(sessionHidden && sessionHidden.has(id));
        out.push(Object.assign(safeCopy(h), {
            id,
            number: String(h.number || ''),
            normNumber,
            label: String(h.label || h.number || ''),
            category: String(h.category || 'service'),
            response: String(h.response || ''),
            responses: Array.isArray(h.responses) ? h.responses.slice() : [],
            secret: !!h.secret,
            unlisted: !!h.unlisted,
            enabled: h.enabled !== false,
            once: !!h.once,
            hideFromMe,
            setFlag: String(h.setFlag || ''),
            eventId: String(h.eventId || ''),
            dialedCount: Math.max(0, Math.round(Number(h.dialedCount) || 0)),
        }));
    }
    return out;
}

function draftFromHotline(h, m, s) {
    const red = Object.create(null);
    return {
        id: h.id,
        number: maskField(m, s, h.number, red, 'number'),
        label: maskField(m, s, h.label, red, 'label'),
        category: maskField(m, s, h.category || 'service', red, 'category'),
        secret: !!h.secret,
        unlisted: !!h.unlisted,
        enabled: h.enabled !== false,
        once: !!h.once,
        hideFromMe: !!h.hideFromMe,
        response: maskField(m, s, h.response, red, 'response'),
        setFlag: maskField(m, s, h.setFlag, red, 'setFlag'),
        eventId: h.eventId || '',
        origEventId: h.eventId || '',
        rotatingCount: Array.isArray(h.responses) ? h.responses.length : 0,
        redacted: red,
    };
}

/**
 * Mount the chat-scoped Dialable Hotlines & Secret Plot Numbers editor.
 * Returns `{ refresh, destroy }`.
 */
export function renderHotlinesPanel(host, api, ui = {}) {
    if (!host) return { refresh() {}, destroy() {} };
    const prev = _hostCleanups.get(host);
    if (typeof prev === 'function') prev();

    const sfx = cleanSuffix(ui);
    const pfx = `phx-hl${sfx}`;
    const isHostAlive = hostAliveGuard(host, ui);
    const alive = makeAlive(api, isHostAlive);
    const initMem = readMem(api);
    const initEpoch = api && api.state ? api.state.chatEpoch : 0;

    if (!initMem) {
        host.innerHTML = '<div class="phx-hl-panel" data-hotlines-panel><div class="phx-note"><small class="phx-dim">Open a chat to manage dialable hotlines and secret plot numbers.</small></div></div>';
        return { refresh() {}, destroy() {} };
    }

    let st = (ui && ui.hlState && ui.hlState.mem === initMem && ui.hlState.epoch === initEpoch)
        ? ui.hlState
        : null;
    if (!st) {
        st = {
            mem: initMem,
            epoch: initEpoch,
            selId: '',
            draft: freshHotlineDraft(),
            revealed: new Set(),
            sessionHidden: new Set(),
            msg: null,
        };
        if (ui && typeof ui === 'object') ui.hlState = st;
    } else {
        if (!st.draft) st.draft = freshHotlineDraft();
        if (!(st.revealed instanceof Set)) st.revealed = new Set();
        if (!(st.sessionHidden instanceof Set)) st.sessionHidden = new Set();
    }

    const hlTok = createTokenizer(HL_TOK_PREFIX);
    const evTok = createTokenizer(EV_TOK_PREFIX);
    let keptHiddenEvId = '';
    let hlBusy = false;
    let hlRev = 0;
    let destroyed = false;
    const canAct = () => !destroyed && alive();
    const markDirty = on => { if (ui && typeof ui.setDirty === 'function') ui.setDirty('hotline', !!on); };

    const untokHotline = raw => {
        const id = hlTok.untok(raw);
        if (id === null || id === '') return id;
        return isSafeKey(id) ? id : null;
    };
    const untokEvent = raw => {
        const s = String(raw || '');
        if (!s) return '';
        if (s === HIDDEN_EVENT_KEEP) return keptHiddenEvId;
        const id = evTok.untok(s);
        if (id === null) return null;
        return isSafeKey(id) ? id : null;
    };

    const readDraftInputs = () => {
        if (typeof host.querySelectorAll !== 'function') return;
        for (const el of host.querySelectorAll('[data-hl-f]')) {
            const k = el.dataset && el.dataset.hlF;
            if (!k || !HL_FIELDS.has(k)) continue;
            if (el.type === 'checkbox') st.draft[k] = !!el.checked;
            else if (k === 'eventId') {
                const resolved = untokEvent(el.value);
                if (resolved !== null) st.draft.eventId = resolved;
            } else {
                st.draft[k] = String(el.value ?? '');
            }
        }
    };

    const draw = ({ keepFocus = true } = {}) => {
        if (!canAct()) return;
        const m = readMem(api);
        if (!m) return;
        const s = readSettings(api) || {};
        const snap = keepFocus && host.innerHTML ? captureUiState(host) : null;
        if (!st.draft) st.draft = freshHotlineDraft();
        const hlDis = hlBusy ? ' disabled' : '';

        const list = readHotlines(api, m, st.sessionHidden);
        const sel = st.selId ? (list.find(h => h.id === st.selId) || null) : null;
        if (st.selId && !sel) {
            st.selId = '';
            st.draft = freshHotlineDraft();
        }
        const selLocked = !!(sel && sel.hideFromMe && !st.revealed.has(sel.id));
        const atCap = list.length >= MAX_HOTLINES;

        // Build non-hidden event picker options; labels are redacted WITHOUT aboutIds.
        const allEvents = Array.isArray(m.events) ? m.events.filter(ev => isPlain(ev) && ev.id && isSafeKey(String(ev.id))) : [];
        const visibleEvents = allEvents.filter(ev => !ev.hideFromMe && !ev.hidden);
        const eventOpts = [];
        let curEvTok = '';
        keptHiddenEvId = '';
        const curEvId = String(st.draft.eventId || '');
        for (const ev of visibleEvents) {
            const eid = String(ev.id);
            const tok = evTok.tok(eid);
            if (eid === curEvId) curEvTok = tok;
            const lbl = displayText(m, ev.name || eid, s) || 'Untitled event';
            eventOpts.push([tok, lbl]);
        }
        if (curEvId && !curEvTok) {
            const isHiddenEv = allEvents.some(ev => String(ev.id) === curEvId && (ev.hideFromMe || ev.hidden));
            keptHiddenEvId = curEvId;
            curEvTok = HIDDEN_EVENT_KEEP;
            eventOpts.unshift([HIDDEN_EVENT_KEEP, isHiddenEv ? '(linked hidden event — kept)' : '(missing event — kept)']);
        }

        const listHtml = list.length ? list.map(h => {
            const locked = h.hideFromMe && !st.revealed.has(h.id);
            const tok = hlTok.tok(h.id);
            const isSel = !!(sel && sel.id === h.id);
            const badges = locked
                ? [
                    '<span class="phx-badge phx-badge-warn">Hidden</span>',
                    !h.enabled ? '<span class="phx-badge phx-badge-est">Off</span>' : '',
                ].filter(Boolean).join(' ')
                : [
                    h.hideFromMe ? '<span class="phx-badge phx-badge-warn">Hidden</span>' : '',
                    h.secret ? '<span class="phx-badge phx-badge-app">Secret</span>' : '',
                    h.unlisted ? '<span class="phx-badge phx-badge-est">Unlisted</span>' : '',
                    !h.enabled ? '<span class="phx-badge phx-badge-est">Off</span>' : '',
                    h.dialedCount > 0 ? `<span class="phx-badge phx-badge-est">dialed ${esc(h.dialedCount)}×</span>` : '',
                ].filter(Boolean).join(' ');
            if (locked) {
                return `<div class="phx-hl-item is-locked${isSel ? ' is-on' : ''}${h.enabled ? '' : ' is-off'}" data-hl-row="${esc(tok)}" data-hl-locked="1">
                  <div class="phx-hl-item-main">
                    <button type="button" class="phx-hl-pick" data-hl-sel="${esc(tok)}" aria-pressed="${isSel ? 'true' : 'false'}"${hlDis}>
                      <b>🔒 Hidden hotline</b>
                      <small class="phx-dim">Spoiler-safe — number &amp; script masked</small>
                    </button>
                    <div class="phx-hl-badges">${badges}</div>
                  </div>
                  <div class="phx-hl-item-acts">
                    <button type="button" class="menu_button phx-mini" data-hl-toggle="${esc(tok)}" title="${h.enabled ? 'Disable without revealing' : 'Enable without revealing'}"${hlDis}>${h.enabled ? 'Disable' : 'Enable'}</button>
                    <button type="button" class="menu_button phx-mini" data-hl-reveal="${esc(tok)}"${hlDis}>👁 Reveal</button>
                    <button type="button" class="menu_button phx-mini phx-red" data-hl-del="${esc(tok)}" title="Delete hidden hotline" aria-label="Delete hidden hotline"${hlDis}>🗑</button>
                  </div>
                </div>`;
            }
            const lbl = displayText(m, h.label, s);
            const num = displayText(m, h.number, s);
            const cat = displayText(m, h.category || 'service', s);
            const idSafe = (!hasSpoiler(m, h.id) && displayText(m, h.id, s) === h.id) ? h.id : '';
            return `<div class="phx-hl-item${isSel ? ' is-on' : ''}${h.enabled ? '' : ' is-off'}" data-hl-row="${esc(tok)}">
              <div class="phx-hl-item-main">
                <button type="button" class="phx-hl-pick" data-hl-sel="${esc(tok)}" aria-pressed="${isSel ? 'true' : 'false'}"${hlDis}>
                  <b>${esc(lbl)}</b>
                  <small class="phx-dim">${esc(num)} · ${esc(cat)}${idSafe ? ` · <code>${esc(idSafe)}</code>` : ''}</small>
                </button>
                ${badges ? `<div class="phx-hl-badges">${badges}</div>` : ''}
              </div>
              <div class="phx-hl-item-acts">
                ${h.hideFromMe ? `<button type="button" class="menu_button phx-mini" data-hl-reveal="${esc(tok)}" title="Mask again in Studio"${hlDis}>🙈 Hide</button>` : ''}
                <button type="button" class="menu_button phx-mini phx-red" data-hl-del="${esc(tok)}" title="Delete ${esc(lbl)}" aria-label="Delete ${esc(lbl)}"${hlDis}>🗑</button>
              </div>
            </div>`;
        }).join('') : '<small class="phx-dim">No hotlines yet. Add a service line, tip line, or secret plot number on the right.</small>';

        let editorHtml = '';
        if (sel && selLocked) {
            const selTok = hlTok.tok(sel.id);
            editorHtml = `<div class="phx-hl-locked" data-hl-locked-card data-hl-hidden="1">
              <h4>🔒 Hidden hotline (spoiler-safe)</h4>
              <small class="phx-dim">This hotline has <b>Hide from me</b> enabled. Its number, label, category, scripted response, flag, and linked event stay masked so you are not spoiled and cannot accidentally overwrite them.</small>
              <div class="phx-row phx-wt-acts">
                <button type="button" class="menu_button phx-mini" data-hl-toggle="${esc(selTok)}"${hlDis}>${sel.enabled ? '⏸ Disable hotline' : '▶ Enable hotline'}</button>
                <button type="button" class="menu_button" data-hl-reveal="${esc(selTok)}"${hlDis}>👁 Reveal to edit</button>
                <button type="button" class="menu_button phx-red" data-hl-del="${esc(selTok)}"${hlDis}>🗑 Delete</button>
              </div>
            </div>`;
        } else {
            const d = st.draft;
            const isEdit = !!(sel && d.id === sel.id);
            const isSec = !!d.secret;
            const isHid = !!d.hideFromMe;
            const privAttrs = `${isSec ? ' data-hl-secret="1"' : ''}${isHid ? ' data-hl-hidden="1"' : ''}${(isSec || isHid) ? ' data-no-assist="1"' : ''}`;
            const noAssist = ' data-no-assist="1"';
            const privNoAssist = `${isSec ? ' data-hl-secret="1"' : ''}${isHid ? ' data-hl-hidden="1"' : ''}${noAssist}`;
            const redAttr = k => isFieldRedacted(d, k) ? ' data-hl-redacted="1"' : '';
            const hPh = (k, fb) => isFieldRedacted(d, k) ? REDACTED_TEXT : fb;
            const hClr = (k, lbl) => isFieldRedacted(d, k) ? redClearBtn('data-hl-clr', k, lbl, hlBusy) : '';
            const selTok = isEdit ? hlTok.tok(sel.id) : '';
            const idHint = (isEdit && !hasSpoiler(m, sel.id) && displayText(m, sel.id, s) === sel.id)
                ? `<small class="phx-dim">ID: <code class="phx-wt-code">${esc(sel.id)}</code></small>`
                : '';
            const saveDisabled = !isEdit && atCap;
            const newDisabled = hlBusy || (isEdit && atCap);
            editorHtml = `<div class="phx-hl-editor" data-hl-form${isSec ? ' data-hl-secret="1"' : ''}${isHid ? ' data-hl-hidden="1"' : ''}>
              <div class="phx-row phx-hl-ed-head">
                <h4 style="margin:0;flex:1">${isEdit ? 'Edit hotline' : 'New hotline'}</h4>
                ${idHint}
                ${(isEdit && sel.hideFromMe) ? `<button type="button" class="menu_button phx-mini" data-hl-reveal="${esc(selTok)}"${hlDis}>🙈 Hide</button>` : ''}
              </div>
              <div class="phx-grid2">
                ${wtFld(`${pfx}-num`, 'Phone number', `<input class="text_pole" type="text" data-hl-f="number"${privNoAssist}${redAttr('number')} maxlength="${PHONE_NUMBER_MAX}" autocomplete="off" placeholder="${esc(hPh('number', 'e.g. 555-0199 or 1-800-GUILD'))}" value="${esc(d.number)}">`, [tip('Digits, leading +, *, #, and keypad letters (A–Z) are normalized when dialed (max 64 chars). Must be unique in this chat.'), hClr('number', 'phone number')].filter(Boolean).join(' '))}
                ${wtFld(`${pfx}-label`, 'Label', `<input class="text_pole" type="text" data-hl-f="label"${privAttrs}${redAttr('label')} maxlength="80" placeholder="${esc(hPh('label', 'e.g. Harbor Dispatch'))}" value="${esc(d.label)}">`, hClr('label', 'label'))}
                ${wtFld(`${pfx}-cat`, 'Category', `<input class="text_pole" type="text" list="${esc(pfx)}-cats" data-hl-f="category"${privNoAssist}${redAttr('category')} maxlength="32" placeholder="${esc(hPh('category', 'service'))}" value="${esc(d.category)}">`, hClr('category', 'category'), { after: `<datalist id="${esc(pfx)}-cats">${HOTLINE_CATEGORIES.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist>` })}
                ${wtFld(`${pfx}-flag`, 'Set story flag <small>(optional)</small>', `<input class="text_pole" type="text" data-hl-f="setFlag"${privNoAssist}${redAttr('setFlag')} maxlength="80" autocomplete="off" placeholder="${esc(hPh('setFlag', 'e.g. called_harbor_tip'))}" value="${esc(d.setFlag)}">`, [tip('Added to this chat’s story flags when dialed (0 tokens).'), hClr('setFlag', 'story flag')].filter(Boolean).join(' '))}
                ${wtFld(`${pfx}-event`, 'Linked event <small>(optional)</small>', `<select class="text_pole" data-hl-f="eventId"${privAttrs}>${opt('', curEvTok, '(none)')}${eventOpts.map(([v, l]) => opt(v, curEvTok, l)).join('')}</select>`, tip('Suggest-only events queue a suggestion (0 tokens). Other events fire when Phone AI is enabled, or arm for the current turn when off.'), { cls: 'phx-span2' })}
                ${wtFld(`${pfx}-resp`, 'Scripted response <small>(0 tokens)</small>', `<textarea class="text_pole" rows="4" data-hl-f="response"${privAttrs}${redAttr('response')} maxlength="2000" placeholder="${esc(hPh('response', 'What the caller hears when dialing this number…'))}">${esc(d.response)}</textarea>`, hClr('response', 'scripted response'), { cls: 'phx-span2', after: d.rotatingCount > 0 ? `<small class="phx-dim">${esc(d.rotatingCount)} rotating responses are stored on this hotline, kept on save, and override the single scripted response above when dialed.</small>` : '' })}
              </div>
              <div class="phx-hl-flags">
                ${wtChk(`<input type="checkbox" data-hl-f="enabled"${privAttrs} ${d.enabled ? 'checked' : ''}>`, 'Enabled')}
                ${wtChk(`<input type="checkbox" data-hl-f="secret"${privAttrs} ${d.secret ? 'checked' : ''}>`, 'Secret', tip('Hidden from the phone directory until dialed, and excluded from AI assist prompts.'))}
                ${wtChk(`<input type="checkbox" data-hl-f="unlisted"${privAttrs} ${d.unlisted ? 'checked' : ''}>`, 'Unlisted', tip('Omitted from the public phone directory until a character dials and discovers it.'))}
                ${wtChk(`<input type="checkbox" data-hl-f="once"${privAttrs} ${d.once ? 'checked' : ''}>`, 'Flag/event once per caller', tip('The scripted response still plays on repeat calls, while the flag and linked event trigger only on each caller’s first dial.'))}
                ${wtChk(`<input type="checkbox" data-hl-f="hideFromMe"${privAttrs} ${d.hideFromMe ? 'checked' : ''}>`, 'Hide from me', tip('Masks this hotline inside Studio until you explicitly click Reveal, and excludes it from AI assist.'))}
              </div>
              <div class="phx-row phx-wt-acts">
                <button type="button" class="menu_button" data-hl-act="save"${(saveDisabled || hlBusy) ? ' disabled' : ''}>💾 ${isEdit ? 'Save hotline' : 'Add hotline'}</button>
                <button type="button" class="menu_button phx-mini" data-hl-act="new"${newDisabled ? ' disabled' : ''}>${isEdit ? '＋ New instead' : 'Clear'}</button>
                ${isEdit ? `<button type="button" class="menu_button phx-red" data-hl-del="${esc(selTok)}"${hlDis}>🗑 Delete</button>` : ''}
              </div>
              ${saveDisabled ? `<small class="phx-warn">Limit reached (${MAX_HOTLINES} / ${MAX_HOTLINES}). Delete a hotline to add another.</small>` : ''}
            </div>`;
        }

        host.innerHTML = `<div class="phx-hl-panel" data-hotlines-panel>
          <div class="phx-dash-top">
            <div>
              <b>📞 Hotlines &amp; secret plot numbers</b>
              <span class="phx-badge phx-badge-est" data-hl-count>${list.length} / ${MAX_HOTLINES}</span>
              <span class="phx-badge phx-badge-act">0 tokens</span>
              <br><small class="phx-dim">Dialable in-world numbers answered locally from the Phone app keypad with no AI call (unless a linked AI event fires).</small>
            </div>
            <div class="phx-row">
              <button type="button" class="menu_button" data-hl-act="new"${(atCap || hlBusy) ? ' disabled' : ''}>＋ New hotline</button>
              <button type="button" class="menu_button phx-mini" data-jump="plot:events">⚡ Automations</button>
            </div>
          </div>
          <div class="phx-note phx-hl-tip" data-hl-tip>
            <small><b>Trigger tip (0 tokens):</b> In any event, rule, or arc stage, add a <b>phone → dial</b> trigger (<i>Something happens on a phone → dials a number</i>) and match either the dialed <b>number</b> (e.g. <code>555-0199</code>) or the <b>target</b> (<code>hotlineId</code>, e.g. <code>hl_…</code>). Secret and unlisted numbers stay hidden from each phone’s directory until dialed.</small>
          </div>
          ${msgHtml('data-hl-msg', st.msg)}
          <div class="phx-hl-layout">
            <div class="phx-hl-list" data-hl-list data-scroll-key="hl-list${esc(sfx)}">${listHtml}</div>
            <div class="phx-hl-main">${editorHtml}</div>
          </div>
        </div>`;

        if (snap) restoreUiState(host, snap);
    };

    const onInputOrChange = e => {
        if (!canAct()) return;
        const t = e && e.target;
        if (!t || !t.dataset || !t.dataset.hlF) return;
        const k = t.dataset.hlF;
        if (!HL_FIELDS.has(k)) return;
        if (t.type === 'checkbox') {
            st.draft[k] = !!t.checked;
            hlRev++;
            markDirty(true);
            if (e.type === 'change' && (k === 'secret' || k === 'hideFromMe')) {
                // Redraw immediately so data-hl-secret / data-hl-hidden and AI-assist bars stay in sync.
                readDraftInputs();
                draw();
            }
        } else if (k === 'eventId') {
            const resolved = untokEvent(t.value);
            if (resolved !== null) {
                st.draft.eventId = resolved;
                hlRev++;
                markDirty(true);
            }
        } else {
            st.draft[k] = String(t.value ?? '');
            hlRev++;
            markDirty(true);
        }
    };

    const onClick = async e => {
        if (!canAct()) return;
        const t = e && e.target;
        if (!t || typeof t.closest !== 'function') return;
        // Capture all targets and dataset tokens synchronously before any await.
        const jp = t.closest('[data-jump]');
        if (jp) {
            e.preventDefault(); e.stopPropagation();
            const spec = jp.dataset.jump;
            if (ui && typeof ui.jump === 'function') ui.jump(spec);
            else if (api && typeof api.openManager === 'function') api.openManager(null, parseJump(spec));
            return;
        }
        const selBtn = t.closest('[data-hl-sel]');
        const toggleBtn = t.closest('[data-hl-toggle]');
        const revealBtn = t.closest('[data-hl-reveal]');
        const delBtn = t.closest('[data-hl-del]');
        const actBtn = t.closest('[data-hl-act]');
        const clrBtn = t.closest('[data-hl-clr]');
        if (!selBtn && !toggleBtn && !revealBtn && !delBtn && !actBtn && !clrBtn) return;

        const m = readMem(api);
        const s = readSettings(api) || {};
        if (!m) return;

        if (clrBtn) {
            if (hlBusy || clrBtn.disabled) return;
            const k = clrBtn.dataset.hlClr;
            if (!HL_RED_FIELDS.has(k)) return;
            readDraftInputs();
            if (clearRedactedField(st.draft, k)) {
                hlRev++;
                markDirty(true);
                draw();
            }
            return;
        }

        const list = readHotlines(api, m, st.sessionHidden);

        if (selBtn) {
            if (hlBusy || selBtn.disabled) return;
            const id = untokHotline(selBtn.dataset.hlSel);
            if (!id) return;
            const found = list.find(h => h.id === id);
            if (!found) return;
            st.selId = found.id;
            st.draft = (found.hideFromMe && !st.revealed.has(found.id))
                ? freshHotlineDraft()
                : draftFromHotline(found, m, s);
            st.msg = null;
            hlRev++;
            markDirty(false);
            draw();
            return;
        }

        if (toggleBtn) {
            if (hlBusy || toggleBtn.disabled || typeof api.saveHotline !== 'function') return;
            const id = untokHotline(toggleBtn.dataset.hlToggle);
            if (!id) return;
            const found = list.find(h => h.id === id);
            if (!found) return;
            const nextEnabled = !found.enabled;
            // Preserve every stored field verbatim so toggling a masked hotline never overwrites it.
            const payload = {
                id: found.id,
                number: found.number,
                label: found.label,
                category: found.category,
                response: found.response,
                responses: found.responses.slice(),
                secret: found.secret,
                unlisted: found.unlisted,
                once: found.once,
                setFlag: found.setFlag,
                eventId: found.eventId,
                enabled: nextEnabled,
                hideFromMe: !!found.hideFromMe,
            };
            readDraftInputs();
            hlBusy = true;
            draw();
            let saved = null;
            let caught = null;
            try {
                saved = await resolveMaybeAsync(api.saveHotline(payload));
            } catch (err) {
                caught = err || new Error('Could not update hotline status.');
            } finally {
                hlBusy = false;
            }
            if (!canAct()) return;
            if (caught) {
                const errMsg = found.hideFromMe
                    ? 'Could not update hotline status.'
                    : ((caught && caught.message) || 'Could not update hotline status.');
                st.msg = { tone: 'error', text: 'Could not update hotline status.' };
                safeToast('error', errMsg, api);
                draw();
                return;
            }
            if (!saved) {
                st.msg = { tone: 'error', text: 'Could not update hotline status.' };
                safeToast('warning', st.msg.text, api);
            } else if (found.hideFromMe && !saved.hideFromMe) {
                st.sessionHidden.add(found.id);
                st.msg = { tone: 'warn', text: `Hotline ${nextEnabled ? 'enabled' : 'disabled'} (kept masked this session, but hideFromMe was not retained by the hotline store).` };
                safeToast('warning', st.msg.text, api);
            } else {
                const msg = `Hidden hotline ${nextEnabled ? 'enabled' : 'disabled'}.`;
                st.msg = { tone: 'ok', text: msg };
                safeToast('success', msg, api);
            }
            draw();
            return;
        }

        if (revealBtn) {
            if (hlBusy || revealBtn.disabled) return;
            const id = untokHotline(revealBtn.dataset.hlReveal);
            if (!id) return;
            const found = list.find(h => h.id === id);
            if (!found || !found.hideFromMe) return;
            if (st.revealed.has(id)) {
                st.revealed.delete(id);
                if (st.selId === id) {
                    st.draft = freshHotlineDraft();
                    hlRev++;
                    markDirty(false);
                }
                st.msg = null;
                draw();
                return;
            }
            readDraftInputs();
            hlBusy = true;
            draw();
            let ok = false;
            try {
                ok = await confirmDialog(
                    'Reveal this hidden hotline? Its number, label, and scripted response will be visible in Studio until you hide it again or switch chats.',
                    { okButton: 'Reveal', cancelButton: 'Keep hidden' },
                );
            } finally {
                hlBusy = false;
            }
            if (!canAct()) return;
            if (!ok) { draw(); return; }
            const curM = readMem(api);
            const curS = readSettings(api) || {};
            const fresh = readHotlines(api, curM, st.sessionHidden).find(h => h.id === id);
            if (!fresh) { draw(); return; }
            st.revealed.add(id);
            st.selId = id;
            st.draft = draftFromHotline(fresh, curM, curS);
            st.msg = null;
            hlRev++;
            markDirty(false);
            draw();
            return;
        }

        if (delBtn) {
            if (hlBusy || delBtn.disabled || typeof api.deleteHotline !== 'function') return;
            const id = untokHotline(delBtn.dataset.hlDel);
            if (!id) return;
            const found = list.find(h => h.id === id);
            if (!found) return;
            const locked = found.hideFromMe && !st.revealed.has(id);
            const what = locked
                ? 'this hidden hotline'
                : `hotline “${esc(displayText(m, found.label, s))}” (${esc(displayText(m, found.number, s))})`;
            readDraftInputs();
            hlBusy = true;
            draw();
            let ok = false;
            let removed = false;
            let caught = null;
            try {
                ok = await confirmDialog(`Delete ${what}? This cannot be undone from this panel.`, { okButton: 'Delete', cancelButton: 'Cancel' });
                if (ok && canAct()) {
                    removed = !!(await resolveMaybeAsync(api.deleteHotline(id)));
                }
            } catch (err) {
                caught = err || new Error('Could not delete hotline.');
            } finally {
                hlBusy = false;
            }
            if (!canAct()) return;
            if (caught) {
                const errMsg = (locked || found.hideFromMe)
                    ? 'Could not delete hotline.'
                    : ((caught && caught.message) || 'Could not delete hotline.');
                st.msg = { tone: 'error', text: 'Could not delete hotline.' };
                safeToast('error', errMsg, api);
                draw();
                return;
            }
            if (!ok) { draw(); return; }
            if (removed) {
                st.revealed.delete(id);
                st.sessionHidden.delete(id);
                if (st.selId === id) {
                    st.selId = '';
                    st.draft = freshHotlineDraft();
                    hlRev++;
                    markDirty(false);
                }
                const msg = locked ? 'Hidden hotline deleted.' : `Deleted hotline "${displayText(m, found.label, s)}".`;
                st.msg = { tone: 'ok', text: msg };
                safeToast('info', msg, api);
            } else {
                st.msg = { tone: 'warn', text: 'Hotline was already removed.' };
            }
            draw();
            return;
        }

        if (actBtn) {
            const act = actBtn.dataset.hlAct;
            if (act === 'new') {
                if (hlBusy || actBtn.disabled) return;
                st.selId = '';
                st.draft = freshHotlineDraft();
                st.msg = null;
                hlRev++;
                markDirty(false);
                draw();
                return;
            }
            if (act === 'save') {
                if (hlBusy || actBtn.disabled || typeof api.saveHotline !== 'function') return;
                readDraftInputs();
                const d = st.draft;
                const isEdit = !!(st.selId && d.id === st.selId);
                const existing = isEdit ? list.find(h => h.id === d.id) : null;
                if (isEdit && !existing) {
                    st.selId = '';
                    st.draft.id = '';
                    st.msg = { tone: 'warn', text: 'This hotline was removed elsewhere. Click Add hotline to save your draft as a new entry.' };
                    safeToast('warning', st.msg.text, api);
                    draw();
                    return;
                }
                if (isEdit && existing && existing.hideFromMe && !st.revealed.has(existing.id)) return;
                if (hasRedactedSentinel(d, HL_RED_FIELDS)) {
                    st.msg = { tone: 'error', text: REDACTED_SENTINEL_ERR };
                    safeToast('warning', st.msg.text, api);
                    draw();
                    return;
                }
                const number = unmaskField(d, 'number').trim().slice(0, PHONE_NUMBER_MAX);
                if (!number) {
                    st.msg = { tone: 'error', text: 'Enter a valid dialable phone number (digits, +, *, #, or keypad letters).' };
                    safeToast('warning', st.msg.text, api);
                    draw();
                    return;
                }
                const flagChk = validateCleanKey(unmaskField(d, 'setFlag'), 80);
                if (!flagChk.ok) {
                    st.msg = { tone: 'error', text: 'That story flag name is reserved. Choose another name.' };
                    safeToast('warning', st.msg.text, api);
                    draw();
                    return;
                }
                const setFlag = flagChk.value;
                if (!isEdit && list.length >= MAX_HOTLINES) {
                    st.msg = { tone: 'error', text: `Maximum of ${MAX_HOTLINES} hotlines reached.` };
                    safeToast('warning', st.msg.text, api);
                    draw();
                    return;
                }
                const existingIds = new Set(list.map(h => h.id));
                const payload = {
                    // Always supply a fresh ID on create so saveHotline rejects duplicate numbers instead of overwriting.
                    id: isEdit ? d.id : makeHotlineId(existingIds),
                    number,
                    label: unmaskField(d, 'label').trim() || number,
                    category: unmaskField(d, 'category').trim() || 'service',
                    secret: !!d.secret,
                    unlisted: !!d.unlisted,
                    enabled: !!d.enabled,
                    once: !!d.once,
                    hideFromMe: !!d.hideFromMe,
                    response: unmaskField(d, 'response'),
                    setFlag,
                    eventId: String(d.eventId || ''),
                };
                if (existing && Array.isArray(existing.responses) && existing.responses.length) {
                    payload.responses = existing.responses.slice();
                }
                const startSel = st.selId;
                const startDraft = st.draft;
                const startRev = hlRev;
                const isPriv = !!(payload.hideFromMe || (existing && existing.hideFromMe));
                hlBusy = true;
                draw();
                let saved = null;
                let caught = null;
                try {
                    saved = await resolveMaybeAsync(api.saveHotline(payload));
                } catch (err) {
                    caught = err || new Error('Could not save hotline.');
                } finally {
                    hlBusy = false;
                }
                if (!canAct()) return;
                if (caught) {
                    const errMsg = isPriv
                        ? 'Could not save hotline.'
                        : ((caught && caught.message) || 'Could not save hotline.');
                    st.msg = { tone: 'error', text: 'Could not save hotline.' };
                    safeToast('error', errMsg, api);
                    draw();
                    return;
                }
                if (!saved) {
                    const msg = !normalizeDialNumber(number)
                        ? 'Could not save hotline: invalid phone number. Use digits, +, *, #, or keypad letters.'
                        : 'Could not save hotline (invalid or duplicate number).';
                    st.msg = { tone: 'error', text: msg };
                    safeToast('warning', msg, api);
                    draw();
                    return;
                }
                const curM = readMem(api);
                const curS = readSettings(api) || {};
                const savedId = String(saved.id || payload.id);
                const stored = readHotlines(api, curM).find(h => h.id === savedId);
                const fresh = stored || Object.assign(safeCopy(payload), safeCopy(saved), { id: savedId, hideFromMe: !!saved.hideFromMe });
                const sameSel = st.selId === startSel && st.draft === startDraft;
                const sameEdit = sameSel && hlRev === startRev;
                if (!payload.hideFromMe) {
                    st.sessionHidden.delete(savedId);
                    st.revealed.delete(savedId);
                }
                if (payload.hideFromMe && !saved.hideFromMe && !fresh.hideFromMe) {
                    st.sessionHidden.add(savedId);
                    st.revealed.delete(savedId);
                    if (sameSel) {
                        st.selId = savedId;
                        st.draft = freshHotlineDraft();
                        markDirty(false);
                    }
                    st.msg = { tone: 'warn', text: 'Hotline saved and masked for this session, but hideFromMe was not retained by the current hotline store.' };
                    safeToast('warning', st.msg.text, api);
                } else if (fresh.hideFromMe) {
                    st.revealed.delete(fresh.id);
                    if (sameSel) {
                        st.selId = fresh.id;
                        st.draft = freshHotlineDraft();
                        markDirty(false);
                    }
                    const msg = isEdit ? 'Hidden hotline saved and masked.' : 'Hidden hotline added and masked.';
                    st.msg = { tone: 'ok', text: msg };
                    safeToast('success', msg, api);
                } else {
                    if (sameEdit) {
                        st.selId = fresh.id;
                        st.draft = draftFromHotline(fresh, curM, curS);
                        markDirty(false);
                    }
                    const msg = `${isEdit ? 'Saved' : 'Added'} hotline "${displayText(curM, fresh.label, curS)}".`;
                    st.msg = { tone: 'ok', text: msg };
                    safeToast('success', msg, api);
                }
                draw();
            }
        }
    };

    if (typeof host.addEventListener === 'function') {
        host.addEventListener('input', onInputOrChange);
        host.addEventListener('change', onInputOrChange);
        host.addEventListener('click', onClick);
    }

    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        hlTok.clear();
        evTok.clear();
        markDirty(false);
        if (typeof host.removeEventListener === 'function') {
            host.removeEventListener('input', onInputOrChange);
            host.removeEventListener('change', onInputOrChange);
            host.removeEventListener('click', onClick);
        }
        if (_hostCleanups.get(host) === destroy) _hostCleanups.delete(host);
    };
    _hostCleanups.set(host, destroy);
    draw({ keepFocus: false });
    return {
        refresh: () => { if (canAct()) { readDraftInputs(); draw({ keepFocus: true }); } },
        destroy,
    };
}

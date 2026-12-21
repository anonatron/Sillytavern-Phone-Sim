// Weather: deterministic, zero-token shared Weather app and 14-day forecast (Sunday to Saturday).
// Today follows the DES tracker when present unless pinned by the author (src: 'user');
// remaining days drift smoothly along the climate profile and hemisphere season.
//
// m.weather = {
//   climate, hemisphere?, multiDayStorms?, customConditions?,
//   days: { 'YYYY-MM-DD': { cond, hi, lo, now?, src: 'des'|'model'|'user', note?, advisory? } },
//   areaDays?: { [areaKey]: { 'YYYY-MM-DD': { ... } } },
//   lastTurn, today,
// }

import { parseTimeMin } from './events.js';
import { sliceGraphemes } from './world-design.js';

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)
    && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const BAD_KEYS = new Set([
    '__proto__', 'constructor', 'prototype', 'toString', 'valueOf',
    'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString',
    '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);
const BAD_KEYS_LOWER = new Set([...BAD_KEYS].map(k => k.toLowerCase()));
const isSafeKey = k => {
    if (typeof k !== 'string') return false;
    const t = k.trim();
    return t.length > 0 && !BAD_KEYS.has(t) && !BAD_KEYS_LOWER.has(t.toLowerCase()) && !(t in Object.prototype);
};
const safeCopy = src => {
    const out = {};
    if (!isPlain(src)) return out;
    for (const [k, v] of Object.entries(src)) {
        if (isSafeKey(k)) out[k] = v;
    }
    return out;
};
const numOrNull = v => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string') {
        const s = v.trim();
        if (!s) return null;
        const n = Number(s);
        return Number.isFinite(n) ? n : null;
    }
    return null;
};
const isScalarText = v => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));
const stripTags = s => String(s || '').replace(/<[^>]*>/g, '');
const cleanText = (v, max) => (isScalarText(v)
    ? String(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
    : '');
const cleanPlainText = (v, max) => (isScalarText(v) ? cleanText(stripTags(String(v)), max) : '');
const cleanIcon = (v, maxGraphemes = 12) => {
    if (!isScalarText(v)) return '';
    const s = stripTags(String(v)).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    const g = sliceGraphemes(s, maxGraphemes).trim();
    if (g.length <= 64) return g;
    const g4 = sliceGraphemes(s, 4).trim();
    if (g4.length <= 64) return g4;
    const g1 = sliceGraphemes(s, 1).trim();
    return g1.length <= 64 ? g1 : '';
};
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const COND_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const SKY_RE = /^[a-z0-9_-]{0,24}$/;
const SEVERITIES = new Set(['', 'advisory', 'watch', 'warning']);
const DAY_SRCS = new Set(['des', 'model', 'user']);
export const MAX_CUSTOM_CONDITIONS = 24;
export const MAX_STORM_STREAK = 4;
export const MAX_WEATHER_AREAS = 24;
export const MAX_AREA_DAYS = 120;
const MAX_STORE_DAYS = 400;

export const CONDS = {
    sunny: { label: 'Sunny', icon: '☀️', nightLabel: 'Clear', nightIcon: '🌙' },
    partly: { label: 'Partly cloudy', icon: '⛅', nightLabel: 'Partly cloudy', nightIcon: '☁️' },
    cloudy: { label: 'Cloudy', icon: '☁️' },
    fog: { label: 'Foggy', icon: '🌫️' },
    windy: { label: 'Windy', icon: '🌬️' },
    drizzle: { label: 'Drizzle', icon: '🌦️', nightLabel: 'Drizzle', nightIcon: '🌧️' },
    rain: { label: 'Rain', icon: '🌧️', bad: true },
    storm: { label: 'Thunderstorms', icon: '⛈️', bad: true, severe: 'warning', advisory: 'Thunderstorm warning. Lightning, heavy downpours, and gusty winds expected.' },
    snow: { label: 'Snow', icon: '🌨️', bad: true },
    sleet: { label: 'Sleet', icon: '🌨️', bad: true, severe: 'advisory', advisory: 'Winter weather advisory. Slick roads and icy surfaces likely.' },
    hail: { label: 'Hail', icon: '🧊', bad: true, severe: 'warning', advisory: 'Hail warning. Seek cover and avoid exposed travel.' },
    heat: { label: 'Hot', icon: '🥵', severe: 'advisory', advisory: 'Heat advisory. Stay hydrated and limit prolonged sun exposure.' },
    cold: { label: 'Bitter cold', icon: '🥶', severe: 'advisory', advisory: 'Cold weather advisory. Bundle up and watch for frostbite.' },
};

export const GENRE_CONDS = Object.freeze({
    acid_rain: Object.freeze({ id: 'acid_rain', label: 'Acid rain', icon: '☣️', nightIcon: '☣️', bad: true, severe: 'warning', advisory: 'Corrosive precipitation. Seek covered shelter and protect exposed gear.', genre: 'sci-fi' }),
    ashfall: Object.freeze({ id: 'ashfall', label: 'Ashfall', icon: '🌋', nightIcon: '🌋', bad: true, severe: 'warning', advisory: 'Heavy airborne ash. Low visibility and poor air quality.', genre: 'apocalyptic' }),
    mana_storm: Object.freeze({ id: 'mana_storm', label: 'Mana storm', icon: '🔮', nightIcon: '🔮', bad: true, severe: 'warning', advisory: 'Volatile arcane surges. Sensitive wards and devices may flicker.', genre: 'fantasy' }),
    eclipse: Object.freeze({ id: 'eclipse', label: 'Eclipse', icon: '🌑', nightIcon: '🌑', bad: false, severe: 'watch', advisory: 'Eclipse in progress. Expect sudden dimming and cooler air.', genre: 'fantasy' }),
    blood_moon: Object.freeze({ id: 'blood_moon', label: 'Blood moon', icon: '🩸', nightIcon: '🩸', bad: false, severe: 'watch', advisory: 'Blood moon overhead. Heightened nighttime watch in effect.', genre: 'fantasy' }),
    dust_storm: Object.freeze({ id: 'dust_storm', label: 'Dust storm', icon: '🏜️', nightIcon: '🏜️', bad: true, severe: 'warning', advisory: 'Dense blowing dust. Near-zero visibility outdoors.', genre: 'sci-fi' }),
    aurora: Object.freeze({ id: 'aurora', label: 'Aurora', icon: '🌌', nightIcon: '🌌', bad: false, severe: '', advisory: '', genre: 'scenic' }),
    aether_fog: Object.freeze({ id: 'aether_fog', label: 'Aether fog', icon: '✨', nightIcon: '✨', bad: false, severe: 'advisory', advisory: 'Luminous drifting fog. Reduced visibility and muffled signals.', genre: 'fantasy' }),
});

export const CLIMATES = {
    temperate: { label: 'Temperate', lat: 42, hi: [42, 45, 54, 64, 73, 81, 86, 84, 77, 66, 55, 45], swing: 14, wet: [.3, .3, .35, .35, .32, .28, .26, .25, .25, .27, .3, .3], snowBelow: 40, baseHum: 58 },
    coastal: { label: 'Coastal / mild', lat: 36, hi: [58, 60, 62, 65, 68, 72, 75, 76, 75, 71, 64, 58], swing: 10, wet: [.38, .36, .32, .22, .12, .06, .03, .04, .08, .18, .3, .36], snowBelow: 30, fog: .18, baseHum: 70 },
    continental: { label: 'Continental (cold winters)', lat: 46, hi: [28, 33, 45, 59, 71, 80, 84, 82, 74, 60, 45, 32], swing: 16, wet: [.28, .26, .3, .33, .35, .33, .3, .28, .27, .27, .28, .28], snowBelow: 36, baseHum: 54 },
    desert: { label: 'Desert', lat: 28, hi: [66, 70, 77, 85, 94, 104, 106, 104, 99, 88, 75, 66], swing: 24, wet: [.08, .08, .07, .04, .02, .02, .1, .12, .06, .05, .05, .08], snowBelow: 30, baseHum: 24 },
    tropical: { label: 'Tropical', lat: 12, hi: [84, 85, 86, 87, 88, 89, 89, 89, 88, 87, 85, 84], swing: 10, wet: [.3, .25, .25, .3, .45, .55, .55, .55, .55, .5, .4, .35], snowBelow: -99, baseHum: 78 },
    subarctic: { label: 'Subarctic', lat: 62, hi: [12, 18, 30, 44, 57, 67, 71, 67, 56, 40, 24, 14], swing: 14, wet: [.3, .28, .28, .25, .27, .33, .35, .37, .37, .35, .32, .3], snowBelow: 36, baseHum: 62 },
};

const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WEEKDAYS = WEEK;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const MOON_PHASES = Object.freeze([
    { id: 'new', label: 'New moon', icon: '🌑' },
    { id: 'waxing_crescent', label: 'Waxing crescent', icon: '🌒' },
    { id: 'first_quarter', label: 'First quarter', icon: '🌓' },
    { id: 'waxing_gibbous', label: 'Waxing gibbous', icon: '🌔' },
    { id: 'full', label: 'Full moon', icon: '🌕' },
    { id: 'waning_gibbous', label: 'Waning gibbous', icon: '🌖' },
    { id: 'last_quarter', label: 'Last quarter', icon: '🌗' },
    { id: 'waning_crescent', label: 'Waning crescent', icon: '🌘' },
]);

const iso = d => `${String(d.getUTCFullYear()).padStart(4, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
export const parseIso = s => {
    if (typeof s !== 'string') return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return null;
    const y = +m[1], mo = +m[2], da = +m[3];
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
    const d = new Date(0);
    d.setUTCFullYear(y, mo - 1, da);
    d.setUTCHours(0, 0, 0, 0);
    return d.getUTCFullYear() === y && d.getUTCMonth() === mo - 1 && d.getUTCDate() === da ? d : null;
};
export const addDays = (s, n) => { const d = parseIso(s); if (!d) return s; d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const weekdayOf = s => { const d = parseIso(s); return d ? WEEK[d.getUTCDay()] : ''; };
const seeded = str => {
    let h = 2166136261;
    for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
};
const normHemi = h => String(h || '').trim().toLowerCase() === 'south' ? 'south' : 'north';
const climateOf = id => (typeof id === 'string' && hasOwn(CLIMATES, id)) ? CLIMATES[id] : CLIMATES.temperate;
const fmtMin = mins => {
    const m = ((Math.round(mins) % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const dayOfYear = d => {
    const start = new Date(0);
    start.setUTCFullYear(d.getUTCFullYear(), 0, 1);
    start.setUTCHours(0, 0, 0, 0);
    return Math.floor((d.getTime() - start.getTime()) / 86400000) + 1;
};
const areaKeyOf = raw => {
    if (!isScalarText(raw)) return '';
    const trimmed = cleanText(raw, 80);
    if (!trimmed || !isSafeKey(trimmed)) return '';
    const s = trimmed.toLowerCase();
    return isSafeKey(s) ? s : '';
};
const parseAreaArg = raw => {
    if (raw == null || raw === '') return { ok: true, key: '' };
    if (!isScalarText(raw)) return { ok: false, key: '' };
    if (!String(raw).trim()) return { ok: true, key: '' };
    const key = areaKeyOf(raw);
    return key ? { ok: true, key } : { ok: false, key: '' };
};

/** Sanitize author-configured custom weather conditions (max 24, prototype-safe, cannot override built-ins). */
export function sanitizeCustomConditions(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    for (const raw of list) {
        if (out.length >= MAX_CUSTOM_CONDITIONS) break;
        if (!isPlain(raw) || !isScalarText(raw.id)) continue;
        const rawId = String(raw.id).trim();
        if (!isSafeKey(rawId)) continue;
        const id = rawId.toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_-]+/g, '').slice(0, 32);
        if (!id || !COND_ID_RE.test(id) || !isSafeKey(id) || hasOwn(CONDS, id) || hasOwn(GENRE_CONDS, id) || seen.has(id)) continue;
        const label = cleanPlainText(raw.label, 40) || cleanPlainText(id.replace(/[_-]+/g, ' '), 40);
        if (!label) continue;
        const icon = cleanIcon(raw.icon) || '🌀';
        const nightIcon = cleanIcon(raw.nightIcon) || icon;
        const nightLabel = cleanPlainText(raw.nightLabel, 40) || label;
        const sevRaw = cleanText(raw.severe, 16).toLowerCase();
        const severe = SEVERITIES.has(sevRaw) ? sevRaw : '';
        const advisory = cleanPlainText(raw.advisory, 180);
        const genre = cleanPlainText(raw.genre, 24) || 'custom';
        const skyTrim = typeof raw.sky === 'string' ? raw.sky.trim().toLowerCase() : '';
        const sky = SKY_RE.test(skyTrim) ? skyTrim : '';
        seen.add(id);
        out.push({ id, label, icon, nightIcon, nightLabel, bad: !!raw.bad, severe, advisory, genre, sky, custom: true });
    }
    return out;
}

function sanitizeDayRec(raw) {
    if (!isPlain(raw)) return null;
    const out = safeCopy(raw);
    if (hasOwn(out, 'cond')) {
        const c = cleanText(out.cond, 40);
        out.cond = (c && isSafeKey(c)) ? c : '';
    }
    if (hasOwn(out, 'hi')) out.hi = numOrNull(out.hi);
    if (hasOwn(out, 'lo')) out.lo = numOrNull(out.lo);
    if (hasOwn(out, 'now')) {
        const nv = numOrNull(out.now);
        if (nv == null) delete out.now; else out.now = nv;
    }
    if (hasOwn(out, 'src')) out.src = DAY_SRCS.has(out.src) ? out.src : 'model';
    if (hasOwn(out, 'note')) {
        const n = cleanText(out.note, 160);
        if (n) out.note = n; else delete out.note;
    }
    if (hasOwn(out, 'advisory')) {
        const a = cleanText(out.advisory, 180);
        if (a) out.advisory = a; else delete out.advisory;
    }
    return out;
}

function sanitizeWeatherDays(raw, max = MAX_STORE_DAYS) {
    const out = {};
    if (!isPlain(raw)) return out;
    const keys = Object.keys(raw).filter(k => isSafeKey(k) && !!parseIso(k) && isPlain(raw[k]));
    const kept = keys.length > max ? keys.sort().slice(-max) : keys;
    for (const k of kept) {
        const rec = sanitizeDayRec(raw[k]);
        if (rec) out[k] = rec;
    }
    return out;
}

function sanitizeWeatherAreaDays(raw) {
    const out = {};
    if (!isPlain(raw)) return out;
    let count = 0;
    for (const [k, v] of Object.entries(raw)) {
        if (!isPlain(v)) continue;
        const ak = areaKeyOf(k);
        if (!ak) continue;
        const exists = hasOwn(out, ak);
        if (!exists && count >= MAX_WEATHER_AREAS) continue;
        const days = sanitizeWeatherDays(v, MAX_AREA_DAYS);
        if (!Object.keys(days).length) continue;
        out[ak] = exists ? sanitizeWeatherDays(Object.assign({}, out[ak], days), MAX_AREA_DAYS) : days;
        if (!exists) count++;
    }
    return out;
}

/** Sanitize a persisted or imported `m.weather` object (prototype-safe, ISO-date-validated). */
export function sanitizeWeatherStore(raw) {
    if (!isPlain(raw)) return null;
    const out = safeCopy(raw);
    if (hasOwn(raw, 'days')) out.days = sanitizeWeatherDays(raw.days, MAX_STORE_DAYS);
    if (hasOwn(raw, 'areaDays')) out.areaDays = sanitizeWeatherAreaDays(raw.areaDays);
    if (hasOwn(raw, 'customConditions')) out.customConditions = sanitizeCustomConditions(raw.customConditions);
    if (hasOwn(raw, 'hemisphere')) {
        if (raw.hemisphere === undefined) delete out.hemisphere;
        else out.hemisphere = normHemi(raw.hemisphere);
    }
    if (hasOwn(raw, 'multiDayStorms')) {
        if (raw.multiDayStorms === undefined) delete out.multiDayStorms;
        else out.multiDayStorms = !!raw.multiDayStorms;
    }
    if (hasOwn(raw, 'today') && !parseIso(raw.today)) delete out.today;
    if (hasOwn(raw, 'climate') && (typeof raw.climate !== 'string' || !hasOwn(CLIMATES, raw.climate))) delete out.climate;
    return out;
}

/** Build a null-prototype condition catalog combining base, genre, and custom conditions. */
export function condCatalog(customList = []) {
    const cat = Object.create(null);
    for (const [id, v] of Object.entries(CONDS)) {
        cat[id] = Object.assign({ id, nightIcon: v.icon, nightLabel: v.label, bad: false, severe: '', advisory: '', genre: 'standard', custom: false }, v);
    }
    for (const [id, v] of Object.entries(GENRE_CONDS)) {
        cat[id] = Object.assign({ nightLabel: v.label, custom: false }, v);
    }
    for (const c of sanitizeCustomConditions(customList)) {
        if (hasOwn(CONDS, c.id) || hasOwn(GENRE_CONDS, c.id)) continue;
        cat[c.id] = c;
    }
    return cat;
}

/** Safe lookup for a condition's display metadata, honoring night-sky overrides. */
export function condMeta(cond, { custom = [], night = false, catalog = null } = {}) {
    const id = typeof cond === 'string' ? cond.trim() : '';
    const cat = catalog || condCatalog(custom);
    if (id && isSafeKey(id) && hasOwn(cat, id)) {
        const c = cat[id];
        return {
            id,
            label: night && c.nightLabel ? c.nightLabel : c.label,
            icon: night && c.nightIcon ? c.nightIcon : c.icon,
            dayLabel: c.label,
            dayIcon: c.icon,
            nightLabel: c.nightLabel || c.label,
            nightIcon: c.nightIcon || c.icon,
            bad: !!c.bad,
            severe: c.severe || '',
            advisory: c.advisory || '',
            genre: c.genre || 'standard',
            sky: c.sky || '',
            custom: !!c.custom,
            isNight: !!night,
        };
    }
    const safeLabel = cleanText(id, 40) || 'Clear';
    return {
        id: isSafeKey(id) ? id : '',
        label: safeLabel,
        icon: night ? '🌙' : '🌤️',
        dayLabel: safeLabel,
        dayIcon: '🌤️',
        nightLabel: safeLabel,
        nightIcon: '🌙',
        bad: false, severe: '', advisory: '', genre: 'standard', sky: '', custom: false, isNight: !!night,
    };
}

/** A year in which MM-DD falls on that weekday (closest to `near`). */
export function yearFor(mmdd, weekday, near = new Date().getUTCFullYear()) {
    const m = /^(\d{1,2})-(\d{1,2})$/.exec(String(mmdd || '').trim()); if (!m) return near;
    const want = WEEK.findIndex(w => w.toLowerCase().startsWith(String(weekday || '').toLowerCase().slice(0, 3))); if (want < 0) return near;
    const mo = +m[1], da = +m[2];
    for (let k = 0; k < 29; k++) for (const y of [near + k, near - k]) { const d = new Date(Date.UTC(y, mo - 1, da)); if (d.getUTCMonth() === mo - 1 && d.getUTCDate() === da && d.getUTCDay() === want) return y; }
    return near;
}

const GENRE_RULES = [
    ['acid_rain', /acid[\s_-]?rain|corrosive rain/],
    ['ashfall', /ash[\s_-]?fall|volcanic ash|falling ash/],
    ['mana_storm', /mana[\s_-]?storm|arcane storm/],
    ['blood_moon', /blood[\s_-]?moon|crimson moon/],
    ['dust_storm', /dust[\s_-]?storm|sand[\s_-]?storm|haboob/],
    ['aether_fog', /aether[\s_-]?fog|ether[\s_-]?fog/],
    ['eclipse', /\beclipse\b/],
    ['aurora', /\baurora\b|northern lights|southern lights/],
];

const hasWordTerm = (hay, term) => {
    const q = String(term || '').trim().toLowerCase();
    if (!q) return false;
    const escRe = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(`(?<![\\p{L}\\p{N}_])${escRe}(?![\\p{L}\\p{N}_])`, 'iu').test(hay);
};

/** DES / free text -> condition id (checks custom and genre conditions before standard rules). */
export function parseCond(text, custom = []) {
    if (typeof text !== 'string') return '';
    const t = text.toLowerCase(); if (!t.trim()) return '';
    if (Array.isArray(custom) && custom.length) {
        for (const c of sanitizeCustomConditions(custom)) {
            const idSp = c.id.replace(/[_-]+/g, ' ');
            if (hasWordTerm(t, c.label) || hasWordTerm(t, c.id) || hasWordTerm(t, idSp)) return c.id;
        }
    }
    for (const [id, re] of GENRE_RULES) if (re.test(t)) return id;
    const rules = [['hail', /hail/], ['storm', /thunder|lightning|⛈|storm/], ['sleet', /sleet|freezing rain|ice pellet/], ['snow', /snow|blizzard|flurr|❄|🌨/], ['drizzle', /drizzle|sprinkl|light rain|🌦/], ['rain', /rain|shower|downpour|pour|🌧/],
        ['fog', /fog|mist|haze|🌫/], ['windy', /wind|gust|breez|🌬/], ['heat', /heat ?wave|scorch|swelter|hot\b/], ['cold', /bitter|frigid|freez/], ['cloudy', /overcast|cloud|gray|grey|☁/], ['partly', /partly|scattered|⛅|🌤/], ['sunny', /sun|clear|bright|☀/]];
    for (const [id, re] of rules) if (re.test(t)) return id === 'cloudy' && /partly|scattered/.test(t) ? 'partly' : id;
    return '';
}

/** "54°F", "12 °C", "12C" -> °F number. */
export function parseTempF(text) {
    const m = /(-?\d+(?:\.\d+)?)\s*°?\s*([cf])?/i.exec(String(text || '')); if (!m) return null;
    const v = +m[1]; return /c/i.test(m[2] || '') ? Math.round(v * 9 / 5 + 32) : Math.round(v);
}
export const toF = (val, units = 'F') => {
    const n = numOrNull(val);
    if (n == null) return null;
    return String(units).toUpperCase() === 'C' ? Math.round(n * 9 / 5 + 32) : Math.round(n);
};
export const fmtTemp = (f, units) => {
    const n = numOrNull(f);
    return n == null ? '' : units === 'C' ? `${Math.round((n - 32) * 5 / 9)}°C` : `${Math.round(n)}°F`;
};

/** Location words -> climate id ('' = no clue). */
export function guessClimate(text) {
    const t = String(text || '').toLowerCase();
    if (/desert|arizona|phoenix|vegas|dubai|cairo|sahara|riyadh/.test(t)) return 'desert';
    if (/tropic|island|hawaii|miami|singapore|bangkok|manila|jungle|caribbean/.test(t)) return 'tropical';
    if (/alaska|siberia|arctic|tundra|yukon|reykjavik|lapland/.test(t)) return 'subarctic';
    if (/chicago|minneapolis|moscow|mountain|montana|winnipeg|beijing|sapporo/.test(t)) return 'continental';
    if (/coast|beach|harbor|harbour|seaside|bay|san francisco|seattle|los angeles|lisbon|port\b/.test(t)) return 'coastal';
    return '';
}

const monthOf = s => { const d = parseIso(s); return d ? d.getUTCMonth() : 5; };
/** Seasonal month index (0..11), shifted by 6 months for the southern hemisphere. */
export const effectiveMonth = (date, hemisphere = 'north') => {
    const mo = monthOf(date);
    return normHemi(hemisphere) === 'south' ? (mo + 6) % 12 : mo;
};
/** Meteorological season ('spring'|'summer'|'autumn'|'winter'|'') honoring hemisphere. */
export function seasonOf(date, hemisphere = 'north') {
    const d = parseIso(date);
    if (!d) return '';
    const mo = effectiveMonth(date, hemisphere); // 0 = Jan-equivalent (winter)
    if (mo === 11 || mo <= 1) return 'winter';
    if (mo <= 4) return 'spring';
    if (mo <= 7) return 'summer';
    return 'autumn';
}
const normalHi = (cl, mo, dayOfMonth) => { const a = cl.hi[mo], b = cl.hi[(mo + 1) % 12]; return a + (b - a) * (dayOfMonth / 31); };

/** Deterministic sunrise/sunset calculation from date, climate latitude, and hemisphere. */
export function sunTimes(date, { hemisphere = 'north', climate = 'temperate' } = {}) {
    const d = parseIso(date);
    if (!d) return { sunrise: '06:30', sunset: '18:30', sunriseMin: 390, sunsetMin: 1110, dayLengthMin: 720 };
    const cl = climateOf(climate);
    const latDeg = (cl.lat || 42) * (normHemi(hemisphere) === 'south' ? -1 : 1);
    const n = dayOfYear(d);
    const rad = Math.PI / 180;
    const decl = 23.44 * Math.sin(rad * (360 / 365) * (n - 81));
    const cosH = -Math.tan(latDeg * rad) * Math.tan(decl * rad);
    let halfDayMin;
    if (cosH <= -1) halfDayMin = 705; // near-midnight sun
    else if (cosH >= 1) halfDayMin = 60; // near-polar night
    else halfDayMin = (Math.acos(cosH) / rad) * 4;
    halfDayMin = clamp(Math.round(halfDayMin), 60, 705);
    const sunriseMin = clamp(720 - halfDayMin, 0, 1439);
    const sunsetMin = clamp(720 + halfDayMin, 0, 1439);
    return {
        sunrise: fmtMin(sunriseMin),
        sunset: fmtMin(sunsetMin),
        sunriseMin,
        sunsetMin,
        dayLengthMin: Math.max(0, sunsetMin - sunriseMin),
    };
}

/** True when `time` (HH:MM) falls before sunrise or at/after sunset. */
export function isNight(time, { date = '', hemisphere = 'north', climate = 'temperate', dayStartHour = 7, nightStartHour = 18 } = {}) {
    const mins = parseTimeMin(time);
    if (mins == null) return false;
    if (date && parseIso(date)) {
        const sun = sunTimes(date, { hemisphere, climate });
        return mins < sun.sunriseMin || mins >= sun.sunsetMin;
    }
    const startH = numOrNull(dayStartHour);
    const endH = numOrNull(nightStartHour);
    const start = clamp(startH != null ? startH : 7, 0, 23) * 60;
    const end = clamp(endH != null ? endH : 18, 0, 23) * 60;
    return start < end ? (mins < start || mins >= end) : (mins < start && mins >= end);
}

/** Deterministic lunar phase from UTC date (synodic month anchored at 2000-01-06T18:14Z). */
export function moonPhase(date) {
    const d = parseIso(date);
    if (!d) return { phase: 0, index: 0, id: 'new', label: 'New moon', icon: '🌑', illumination: 0 };
    const ref = Date.UTC(2000, 0, 6, 18, 14, 0);
    const synodic = 29.530588853;
    const noon = new Date(0);
    noon.setUTCFullYear(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    noon.setUTCHours(12, 0, 0, 0);
    const days = (noon.getTime() - ref) / 86400000;
    const phase = ((days / synodic) % 1 + 1) % 1;
    const index = Math.floor((phase + 1 / 16) * 8) % 8;
    const illumination = Math.round(((1 - Math.cos(phase * 2 * Math.PI)) / 2) * 100);
    const meta = MOON_PHASES[index];
    const rounded = Math.round(phase * 1000) / 1000;
    return { phase: rounded >= 1 ? 0 : rounded, index, id: meta.id, label: meta.label, icon: meta.icon, illumination };
}

/** Deterministic wind speed, gusts, and direction for a date and condition. */
export function windFor(date, cond, { climate = 'temperate', seed = '', area = '' } = {}) {
    const rnd = seeded(`wind|${seed}|${date}|${climate}|${areaKeyOf(area)}|${cond || ''}`);
    const baseMap = {
        storm: [18, 34], mana_storm: [20, 38], dust_storm: [22, 40], windy: [16, 28],
        hail: [14, 26], rain: [9, 19], acid_rain: [8, 18], snow: [8, 20], sleet: [10, 20],
        ashfall: [6, 15], fog: [2, 6], aether_fog: [1, 5], drizzle: [5, 12],
    };
    const [lo, hi] = hasOwn(baseMap, cond) ? baseMap[cond] : [4, 13];
    const coastBonus = climate === 'coastal' ? 3 : 0;
    const mph = Math.round(lo + rnd() * (hi - lo) + coastBonus);
    const gustMph = Math.round(mph * (1.3 + rnd() * 0.35));
    const dirIdx = Math.floor(rnd() * COMPASS.length) % COMPASS.length;
    return {
        mph,
        kph: Math.round(mph * 1.60934),
        gustMph,
        gustKph: Math.round(gustMph * 1.60934),
        dir: COMPASS[dirIdx],
        deg: dirIdx * 45,
    };
}

/** Deterministic relative humidity percentage (10..98). */
export function humidityFor(date, cond, { climate = 'temperate', seed = '', area = '' } = {}) {
    const cl = climateOf(climate);
    const rnd = seeded(`hum|${seed}|${date}|${climate}|${areaKeyOf(area)}|${cond || ''}`);
    const deltaMap = {
        rain: 28, storm: 30, drizzle: 22, fog: 32, aether_fog: 28, acid_rain: 24,
        snow: 18, sleet: 22, hail: 20, cloudy: 10, partly: 2, sunny: -8,
        heat: -12, dust_storm: -18, ashfall: -10, windy: -6,
    };
    const delta = hasOwn(deltaMap, cond) ? deltaMap[cond] : 0;
    return clamp(Math.round((cl.baseHum || 55) + delta + (rnd() - 0.5) * 12), 10, 98);
}

/** Apparent temperature in °F using NWS wind chill and Rothfusz heat index. */
export function feelsLikeF(tempF, { windMph = 0, humidity = 50 } = {}) {
    const t = numOrNull(tempF);
    if (t == null) return null;
    const vRaw = numOrNull(windMph);
    const v = vRaw == null ? 0 : Math.max(0, vRaw);
    const rhRaw = numOrNull(humidity);
    const rh = clamp(rhRaw == null ? 50 : rhRaw, 0, 100);
    if (t <= 50 && v >= 3) {
        const vp = Math.pow(v, 0.16);
        const wc = 35.74 + 0.6215 * t - 35.75 * vp + 0.4275 * t * vp;
        return Number.isFinite(wc) ? Math.round(wc) : Math.round(t);
    }
    if (t >= 80 && rh >= 40) {
        const hi = -42.379 + 2.04901523 * t + 10.14333127 * rh
            - 0.22475541 * t * rh - 0.00683783 * t * t - 0.05481717 * rh * rh
            + 0.00122874 * t * t * rh + 0.00085282 * t * rh * rh - 0.00000199 * t * t * rh * rh;
        return Number.isFinite(hi) ? Math.round(Math.max(t, hi)) : Math.round(t);
    }
    return Math.round(t);
}

const PRECIP_BASE = {
    storm: 85, rain: 75, acid_rain: 75, hail: 70, snow: 70, sleet: 70,
    drizzle: 45, mana_storm: 55, ashfall: 60, cloudy: 18, fog: 15,
    aether_fog: 15, partly: 10, windy: 8, sunny: 0, heat: 0, cold: 5,
};

/** Deterministic 24-hour curve (00:00..23:00) anchored to a day's low and high. */
export function hourlyCurve(day, date, { hemisphere = 'north', climate = 'temperate', seed = '', area = '', custom = [], catalog = null } = {}) {
    if (!day || !isPlain(day) || !parseIso(date)) return [];
    const cat = catalog || condCatalog(custom);
    const hiRaw = numOrNull(day.hi);
    const loRaw = numOrNull(day.lo);
    const hi = hiRaw != null ? hiRaw : (loRaw != null ? loRaw + 12 : 68);
    const lo = loRaw != null ? Math.min(hi, loRaw) : hi - 12;
    const sun = sunTimes(date, { hemisphere, climate });
    const baseWind = windFor(date, day.cond, { climate, seed, area });
    const hum = humidityFor(date, day.cond, { climate, seed, area });
    const troughH = sun.sunriseMin / 60;
    const peakH = 15;
    const pBase = hasOwn(PRECIP_BASE, day.cond) ? PRECIP_BASE[day.cond] : 10;
    const rnd = seeded(`hr|${seed}|${date}|${areaKeyOf(area)}|${day.cond || ''}`);
    const out = [];
    for (let h = 0; h < 24; h++) {
        let frac;
        if (h >= troughH && h <= peakH) {
            frac = 0.5 - 0.5 * Math.cos(Math.PI * (h - troughH) / Math.max(1, peakH - troughH));
        } else {
            const span = 24 - (peakH - troughH);
            const dist = h > peakH ? (h - peakH) : (24 - peakH + h);
            frac = 0.5 + 0.5 * Math.cos(Math.PI * dist / Math.max(1, span));
        }
        const f = clamp(Math.round(lo + (hi - lo) * clamp(frac, 0, 1)), lo, hi);
        const time = `${String(h).padStart(2, '0')}:00`;
        const night = h * 60 < sun.sunriseMin || h * 60 >= sun.sunsetMin;
        const wFactor = night ? 0.8 : 1.05;
        const windMph = Math.max(0, Math.round(baseWind.mph * wFactor + (rnd() - 0.5) * 3));
        const meta = condMeta(day.cond || 'sunny', { catalog: cat, night });
        const precipPct = pBase === 0 ? 0 : clamp(Math.round(pBase + (rnd() - 0.5) * 20), 0, 100);
        out.push({
            hour: h,
            time,
            f,
            feelsLikeF: feelsLikeF(f, { windMph, humidity: hum }),
            cond: meta.id || 'sunny',
            icon: meta.icon,
            label: meta.label,
            isNight: night,
            precipPct,
            windMph,
            windKph: Math.round(windMph * 1.60934),
        });
    }
    return out;
}

/** Deterministic severe-weather advisories for a day. */
export function advisoriesFor(day, { wind = null, custom = [], catalog = null, date = '' } = {}) {
    if (!day || !isPlain(day)) return [];
    const cat = catalog || condCatalog(custom);
    const meta = condMeta(day.cond || '', { catalog: cat, night: false });
    const out = [];
    const customAdv = cleanText(day.advisory, 180);
    if (customAdv) {
        out.push({ id: `custom:${date || 'day'}`, severity: meta.severe || 'advisory', title: `${meta.label} advisory`, text: customAdv, cond: meta.id, date });
    } else if (meta.severe && meta.advisory) {
        out.push({ id: `cond:${meta.id}:${date || 'day'}`, severity: meta.severe, title: `${meta.label} ${meta.severe}`, text: meta.advisory, cond: meta.id, date });
    }
    const hi = numOrNull(day.hi), lo = numOrNull(day.lo);
    if (hi != null && hi >= 100 && meta.id !== 'heat') {
        out.push({ id: `heat:${date || 'day'}`, severity: hi >= 108 ? 'warning' : 'advisory', title: 'Excessive heat', text: 'Extreme daytime temperatures expected. Limit outdoor exertion.', cond: meta.id, date });
    }
    if (lo != null && lo <= 10 && meta.id !== 'cold') {
        out.push({ id: `cold:${date || 'day'}`, severity: lo <= 0 ? 'warning' : 'advisory', title: 'Extreme cold', text: 'Dangerously low overnight temperatures expected.', cond: meta.id, date });
    }
    const mph = wind ? (numOrNull(wind.mph) ?? 0) : 0;
    if (meta.id === 'snow' && mph >= 18) {
        out.push({ id: `blizzard:${date || 'day'}`, severity: 'warning', title: 'Blowing snow warning', text: 'Snow paired with brisk winds may sharply reduce visibility.', cond: meta.id, date });
    } else if (mph >= 30 && !['storm', 'mana_storm', 'dust_storm'].includes(meta.id)) {
        out.push({ id: `wind:${date || 'day'}`, severity: 'advisory', title: 'High wind advisory', text: 'Strong sustained winds and higher gusts expected.', cond: meta.id, date });
    }
    return out;
}

const areaOverrideOf = (w, ak, date) => {
    if (!ak || !isSafeKey(date) || !isPlain(w) || !isPlain(w.areaDays) || !hasOwn(w.areaDays, ak)) return null;
    const bucket = w.areaDays[ak];
    if (!isPlain(bucket) || !hasOwn(bucket, date) || !isPlain(bucket[date])) return null;
    return safeCopy(bucket[date]);
};

/** Deterministic microclimate adjustment for a secondary area (honors per-area user overrides). */
export function areaDay(day, date, area, { w = null, baseClimate = 'temperate', seed = '', custom = [], catalog = null } = {}) {
    const ak = areaKeyOf(area);
    if (!ak) return isPlain(day) ? safeCopy(day) : null;
    const ov = areaOverrideOf(w, ak, date);
    if (ov) return ov;
    if (!isPlain(day)) return null;
    const cat = catalog || condCatalog(custom);
    const rnd = seeded(`area|${seed}|${ak}`);
    const hinted = guessClimate(area);
    let offset = Math.round((rnd() - 0.5) * 6); // -3..+3°F
    if (hinted && hinted !== baseClimate) {
        if (hinted === 'desert') offset += 5;
        else if (hinted === 'tropical') offset += 4;
        else if (hinted === 'subarctic') offset -= 8;
        else if (hinted === 'continental') offset -= 3;
        else if (hinted === 'coastal') offset -= 2;
    }
    const out = safeCopy(day);
    const wasUser = out.src === 'user';
    const hi = numOrNull(out.hi);
    const lo = numOrNull(out.lo);
    const now = numOrNull(out.now);
    if (hi != null) out.hi = Math.round(hi + offset);
    if (lo != null) out.lo = Math.round(lo + offset);
    if (now != null) out.now = Math.round(now + offset);
    const dayRnd = seeded(`areaday|${seed}|${ak}|${date}`);
    if (!wasUser && dayRnd() < 0.22 && isSafeKey(out.cond) && hasOwn(cat, out.cond) && !cat[out.cond].custom && cat[out.cond].genre === 'standard') {
        if (hinted === 'coastal' && out.cond === 'cloudy') out.cond = 'fog';
        else if (out.cond === 'sunny') out.cond = 'partly';
        else if (out.cond === 'partly') out.cond = dayRnd() < 0.5 ? 'sunny' : 'cloudy';
    }
    if (wasUser) out.src = 'model';
    return out;
}

const isBadCond = (cond, cat) => !!(cond && isSafeKey(cond) && hasOwn(cat, cond) && cat[cond].bad);

/** One day after `prev`, for date `date`, honoring hemisphere and optional multi-day storms. */
function nextDay(prev, date, cl, rnd, { hemisphere = 'north', multiDayStorms = false, streak = 0, catalog = null } = {}) {
    const cat = catalog || condCatalog();
    const mo = effectiveMonth(date, hemisphere);
    const pd = parseIso(date);
    const dom = pd ? pd.getUTCDate() : 15;
    const nh = normalHi(cl, mo, dom);
    const prevHi = isPlain(prev) ? numOrNull(prev.hi) : null;
    const pHi = prevHi != null ? prevHi : nh;
    let hi = Math.round(pHi + (nh - pHi) * 0.35 + (rnd() - 0.5) * 8);
    let cond;
    const wet = cl.wet[mo];
    const r = rnd();
    const prevBad = !!(prev && isBadCond(prev.cond, cat));
    const effStreak = prevBad ? Math.max(1, streak) : 0;
    const allowRepeatBad = !!multiDayStorms && effStreak < MAX_STORM_STREAK;
    if (prevBad) {
        const persist = allowRepeatBad ? Math.min(0.75, Math.max(0.4, wet * 1.45)) : 0;
        if (allowRepeatBad && r < persist) {
            cond = 'rain';
        } else {
            const rb = allowRepeatBad && persist < 1 ? (r - persist) / (1 - persist) : r;
            cond = rb < .5 ? 'cloudy' : rb < .82 ? 'partly' : rb < .9 ? (cl.fog ? 'fog' : 'windy') : 'drizzle';
        }
    } else if (prev && (prev.cond === 'cloudy' || prev.cond === 'drizzle') && r < wet * 1.3) {
        cond = 'rain';
    } else if (r < wet * 0.55) {
        cond = prev && prev.cond === 'sunny' ? 'cloudy' : 'rain';
    } else if (r < wet * 0.75) {
        cond = 'drizzle';
    } else {
        const r2 = rnd();
        cond = r2 < .4 ? 'sunny' : r2 < .7 ? 'partly' : r2 < .92 ? 'cloudy' : r2 < .96 && cl.fog ? 'fog' : 'windy';
    }
    if (cond === 'rain') {
        const r3 = rnd();
        if (hi <= cl.snowBelow) cond = r3 < .7 ? 'snow' : 'sleet';
        else if (r3 < .04 && mo >= 3 && mo <= 7) cond = 'hail';
        else if (mo >= 4 && mo <= 8 && r3 < .3) cond = 'storm';
    }
    if (cond === 'drizzle' && hi <= cl.snowBelow - 4) cond = 'snow';
    if ((cond === 'sunny' || cond === 'partly') && hi >= nh + 12 && hi >= 90) cond = 'heat';
    if ((cond === 'sunny' || cond === 'partly' || cond === 'cloudy') && hi <= 15) cond = 'cold';
    if (isBadCond(cond, cat) && prevBad && !allowRepeatBad) cond = 'cloudy';
    if (cond === 'rain' || cond === 'storm' || cond === 'snow') hi -= 3;
    const lo = Math.round(hi - cl.swing * (cond === 'cloudy' || cond === 'rain' || cond === 'fog' ? 0.6 : 1) + (rnd() - 0.5) * 4);
    return { cond, hi, lo, src: 'model' };
}

function badStreakEndingAt(days, date, cat) {
    let n = 0;
    let cur = date;
    for (let i = 0; i < MAX_STORM_STREAK + 1; i++) {
        const rec = hasOwn(days, cur) ? days[cur] : null;
        if (!rec || !isBadCond(rec.cond, cat)) break;
        n++;
        cur = addDays(cur, -1);
    }
    return n;
}

/**
 * Bring the weather store up to date for `today` (YYYY-MM-DD). des = { weather, temperature } or null.
 * Author-pinned days (`src: 'user'`) are always preserved, including `today`.
 */
export function updateWeather(w, today, { des = null, climate = 'temperate', seed = '', hemisphere = 'north', multiDayStorms = false, customConditions = null } = {}) {
    if (!isPlain(w)) return w;
    w.days = sanitizeWeatherDays(w.days, MAX_STORE_DAYS);
    const todayDate = parseIso(today); if (!todayDate) return w;
    const hemi = normHemi(hemisphere);
    const storms = !!multiDayStorms;
    const custom = Array.isArray(customConditions) ? sanitizeCustomConditions(customConditions) : sanitizeCustomConditions(w.customConditions);
    const cat = condCatalog(custom);
    const clKey = hasOwn(CLIMATES, climate) ? climate : 'temperate';
    const cl = CLIMATES[clKey];
    const rndFor = d => seeded(seed + '|' + d + '|' + clKey + (hemi === 'south' ? '|south' : '') + (storms ? '|mds' : ''));
    const hasExistingDays = Object.keys(w.days).length > 0;
    const prevHemi = w.hemisphere !== undefined ? w.hemisphere : (hasExistingDays ? 'north' : hemi);
    const prevStorms = w.multiDayStorms !== undefined ? !!w.multiDayStorms : (hasExistingDays ? false : storms);
    const cfgChanged = prevHemi !== hemi || prevStorms !== storms;
    let changed = cfgChanged;
    const dc = des ? parseCond(des.weather, custom) : '';
    const dt = des ? parseTempF(des.temperature) : null;
    const gen = d => {
        const prevDate = addDays(d, -1);
        const prev = hasOwn(w.days, prevDate) && isPlain(w.days[prevDate]) ? w.days[prevDate] : null;
        const streak = badStreakEndingAt(w.days, prevDate, cat);
        return nextDay(prev, d, cl, rndFor(d), { hemisphere: hemi, multiDayStorms: storms, streak, catalog: cat });
    };
    const wkStart = addDays(today, -todayDate.getUTCDay());
    for (let d = wkStart, g = 0; d < today && g < 14; d = addDays(d, 1), g++) {
        const ex = hasOwn(w.days, d) && isPlain(w.days[d]) ? w.days[d] : null;
        if (!ex || (cfgChanged && ex.src === 'model')) w.days[d] = gen(d);
    }
    const cur = hasOwn(w.days, today) && isPlain(w.days[today]) ? w.days[today] : null;
    if (!cur || (cfgChanged && cur.src === 'model')) { w.days[today] = gen(today); changed = true; }
    const t = w.days[today];
    if (t.src !== 'user') {
        if (dc && t.cond !== dc) { t.cond = dc; t.src = 'des'; changed = true; }
        if (dt != null) {
            t.now = dt;
            const tHi = numOrNull(t.hi);
            const tLo = numOrNull(t.lo);
            if (tHi == null || dt > tHi) t.hi = dt;
            if (tLo == null || dt < tLo) t.lo = tLo == null ? dt : Math.min(dt, tLo);
            t.src = 'des';
        }
    }
    const end = addDays(wkStart, 13);
    for (let d = addDays(today, 1), g = 0; d <= end && g < 21; d = addDays(d, 1), g++) {
        const ex = hasOwn(w.days, d) && isPlain(w.days[d]) ? w.days[d] : null;
        if (!ex || (changed && ex.src === 'model')) w.days[d] = gen(d);
    }
    const keep = addDays(today, -31);
    for (const k of Object.keys(w.days)) {
        if (!isSafeKey(k) || !parseIso(k) || !isPlain(w.days[k]) || k < keep) delete w.days[k];
    }
    if (isPlain(w.areaDays)) {
        const cleanAreas = sanitizeWeatherAreaDays(w.areaDays);
        for (const ak of Object.keys(cleanAreas)) {
            for (const k of Object.keys(cleanAreas[ak])) {
                if (!isSafeKey(k) || !parseIso(k) || !isPlain(cleanAreas[ak][k]) || k < keep) delete cleanAreas[ak][k];
            }
            if (!Object.keys(cleanAreas[ak]).length) delete cleanAreas[ak];
        }
        w.areaDays = cleanAreas;
    } else if (hasOwn(w, 'areaDays')) {
        delete w.areaDays;
    }
    w.hemisphere = hemi;
    w.multiDayStorms = storms;
    w.today = today;
    return w;
}

/** Pin or override a single forecast day (`src: 'user'`). Temperatures are stored in °F. */
export function setWeatherDay(w, date, patch = {}, { custom = null, area = '', primaryLocation = '' } = {}) {
    if (!isPlain(w) || !parseIso(date) || !isPlain(patch)) return null;
    const rawArea = (area != null && area !== '') ? area : (hasOwn(patch, 'area') ? patch.area : '');
    const parsedArea = parseAreaArg(rawArea);
    if (!parsedArea.ok) return null;
    const primKey = areaKeyOf(primaryLocation || (typeof w.location === 'string' ? w.location : ''));
    const ak = (parsedArea.key && primKey && parsedArea.key === primKey) ? '' : parsedArea.key;
    const customList = Array.isArray(custom) ? custom : w.customConditions;
    const cat = condCatalog(customList);
    if (ak && isPlain(w.areaDays) && !hasOwn(w.areaDays, ak) && Object.keys(w.areaDays).length >= MAX_WEATHER_AREAS) {
        return null;
    }
    const existingBucket = ak
        ? (isPlain(w.areaDays) && hasOwn(w.areaDays, ak) && isPlain(w.areaDays[ak]) ? w.areaDays[ak] : null)
        : (isPlain(w.days) ? w.days : null);
    const base = (existingBucket && hasOwn(existingBucket, date) && isPlain(existingBucket[date]))
        ? existingBucket[date]
        : (isPlain(w.days) && hasOwn(w.days, date) && isPlain(w.days[date]) ? w.days[date] : { cond: 'sunny', hi: 68, lo: 54 });
    const units = String(patch.units || 'F').toUpperCase() === 'C' ? 'C' : 'F';
    const next = safeCopy(base);
    next.hi = numOrNull(next.hi);
    next.lo = numOrNull(next.lo);
    if (hasOwn(next, 'now')) {
        const nv = numOrNull(next.now);
        if (nv == null) delete next.now; else next.now = nv;
    }
    if (hasOwn(patch, 'cond') && patch.cond !== undefined) {
        if (typeof patch.cond !== 'string') return null;
        const rawC = patch.cond.trim().toLowerCase();
        if (isSafeKey(rawC) && hasOwn(cat, rawC)) next.cond = rawC;
        else {
            const parsed = parseCond(rawC, customList);
            if (parsed && hasOwn(cat, parsed)) next.cond = parsed;
            else return null;
        }
    }
    if (hasOwn(patch, 'hi') && patch.hi !== undefined) {
        const v = toF(patch.hi, units);
        if (v != null) next.hi = clamp(v, -150, 200);
    }
    if (hasOwn(patch, 'lo') && patch.lo !== undefined) {
        const v = toF(patch.lo, units);
        if (v != null) next.lo = clamp(v, -150, 200);
    }
    if (hasOwn(patch, 'now')) {
        if (patch.now === null || patch.now === '') delete next.now;
        else {
            const v = toF(patch.now, units);
            if (v != null) next.now = clamp(v, -150, 200);
        }
    }
    if (hasOwn(patch, 'note')) {
        const n = cleanText(patch.note, 160);
        if (n) next.note = n; else delete next.note;
    }
    if (hasOwn(patch, 'advisory')) {
        const a = cleanText(patch.advisory, 180);
        if (a) next.advisory = a; else delete next.advisory;
    }
    next.cond = (typeof next.cond === 'string' && isSafeKey(next.cond) && next.cond) ? next.cond : 'sunny';
    if (next.hi == null) next.hi = 68;
    if (next.lo == null) next.lo = next.hi - 12;
    if (next.lo > next.hi) {
        const tmp = next.hi; next.hi = next.lo; next.lo = tmp;
    }
    next.src = 'user';
    let bucket;
    if (ak) {
        w.areaDays = isPlain(w.areaDays) ? w.areaDays : {};
        bucket = hasOwn(w.areaDays, ak) && isPlain(w.areaDays[ak]) ? w.areaDays[ak] : (w.areaDays[ak] = {});
        bucket[date] = next;
        const bKeys = Object.keys(bucket);
        if (bKeys.length > MAX_AREA_DAYS) {
            const sorted = bKeys.sort();
            for (const dropK of sorted.slice(0, bKeys.length - MAX_AREA_DAYS)) {
                if (dropK !== date) delete bucket[dropK];
            }
        }
    } else {
        bucket = w.days = isPlain(w.days) ? w.days : {};
        bucket[date] = next;
        if (primKey && isPlain(w.areaDays) && hasOwn(w.areaDays, primKey) && isPlain(w.areaDays[primKey]) && hasOwn(w.areaDays[primKey], date)) {
            delete w.areaDays[primKey][date];
            if (!Object.keys(w.areaDays[primKey]).length) delete w.areaDays[primKey];
        }
    }
    return Object.assign({ date }, safeCopy(next));
}

/** Clear an author-pinned day override (caller may re-run `updateWeather` to regenerate). */
export function clearWeatherDay(w, date, { area = '', primaryLocation = '' } = {}) {
    if (!isPlain(w) || !parseIso(date)) return false;
    const parsedArea = parseAreaArg(area);
    if (!parsedArea.ok) return false;
    const ak = parsedArea.key;
    const primKey = areaKeyOf(primaryLocation || (typeof w.location === 'string' ? w.location : ''));
    if (ak) {
        if (isPlain(w.areaDays) && hasOwn(w.areaDays, ak) && isPlain(w.areaDays[ak]) && hasOwn(w.areaDays[ak], date)) {
            delete w.areaDays[ak][date];
            if (!Object.keys(w.areaDays[ak]).length) delete w.areaDays[ak];
            return true;
        }
        if (!(primKey && ak === primKey)) return false;
    }
    if (!isPlain(w.days) || !hasOwn(w.days, date)) return false;
    delete w.days[date];
    return true;
}

/** The week (Sunday..Saturday) containing today, for the app. */
export function weekView(w, today, offset = 0, { area = '', primaryArea = '', climate = 'temperate', seed = '', custom = null, night = false, catalog = null } = {}) {
    const td = parseIso(today);
    if (!isPlain(w) || !td || !isPlain(w.days)) return [];
    const cat = catalog || condCatalog(Array.isArray(custom) ? custom : w.customConditions);
    const primKey = area ? '' : areaKeyOf(primaryArea);
    const start = addDays(today, -td.getUTCDay() + 7 * offset);
    return Array.from({ length: 7 }, (_, i) => {
        const d = addDays(start, i);
        const raw = hasOwn(w.days, d) && isPlain(w.days[d]) ? w.days[d] : null;
        const x = (area
            ? areaDay(raw, d, area, { w, baseClimate: climate, seed, catalog: cat })
            : ((primKey && areaOverrideOf(w, primKey, d)) || raw)) || {};
        const isToday = d === today;
        const meta = x.cond ? condMeta(x.cond, { catalog: cat, night: isToday && night }) : null;
        const row = {
            date: d,
            day: WEEK[i],
            cond: x.cond || '',
            hi: x.hi,
            lo: x.lo,
            now: x.now,
            past: d < today,
            today: isToday,
            src: x.src || '',
            icon: meta ? meta.icon : '',
            label: meta ? meta.label : '',
        };
        if (x.note) row.note = x.note;
        if (x.advisory) row.advisory = x.advisory;
        return row;
    });
}

/** Build the complete deterministic weather view model for the Weather app, widgets, and Studio. */
export function buildWeatherModel(w, {
    today = '', time = '', units = 'C', climate = 'temperate', hemisphere = 'north',
    multiDayStorms = false, location = '', area = '', areas = [], seed = '',
    customConditions = null, dayStartHour = 7, nightStartHour = 18,
} = {}) {
    const store = isPlain(w) ? w : {};
    const clId = hasOwn(CLIMATES, climate) ? climate : (hasOwn(CLIMATES, store.climate) ? store.climate : 'temperate');
    const hemi = normHemi(hemisphere);
    const custom = sanitizeCustomConditions(Array.isArray(customConditions) ? customConditions : store.customConditions);
    const cat = condCatalog(custom);
    const validToday = parseIso(today) ? today : '';
    const night = isNight(time, { date: validToday, hemisphere: hemi, climate: clId, dayStartHour, nightStartHour });
    const cleanLoc = cleanText(location, 80);
    const rawCleanArea = cleanText(area, 80);
    const cleanArea = (rawCleanArea && isSafeKey(rawCleanArea)) ? rawCleanArea : '';
    const primKey = areaKeyOf(cleanLoc);
    const areaKey = areaKeyOf(cleanArea);
    const effArea = (areaKey && areaKey !== primKey) ? cleanArea : '';
    const primaryArea = !effArea ? primKey : '';
    const areaList = [];
    const seenArea = new Set();
    for (const raw of [cleanLoc, ...(Array.isArray(areas) ? areas : []), cleanArea]) {
        const a = cleanText(raw, 80);
        if (!a || !isSafeKey(a)) continue;
        const k = a.toLowerCase();
        if (seenArea.has(k)) continue;
        seenArea.add(k);
        areaList.push(a);
        if (areaList.length >= MAX_WEATHER_AREAS) break;
    }
    const week = validToday ? weekView(store, validToday, 0, { area: effArea, primaryArea, climate: clId, seed, night, catalog: cat }) : [];
    const next = validToday ? weekView(store, validToday, 1, { area: effArea, primaryArea, climate: clId, seed, night: false, catalog: cat }) : [];
    const rawToday = (validToday && isPlain(store.days) && hasOwn(store.days, validToday) && isPlain(store.days[validToday])) ? store.days[validToday] : null;
    const todayRec = validToday
        ? (effArea
            ? areaDay(rawToday, validToday, effArea, { w: store, baseClimate: clId, seed, catalog: cat })
            : ((primaryArea && areaOverrideOf(store, primaryArea, validToday)) || rawToday))
        : null;
    const sun = validToday ? sunTimes(validToday, { hemisphere: hemi, climate: clId }) : null;
    const moon = validToday ? moonPhase(validToday) : null;
    const hourly = (validToday && todayRec) ? hourlyCurve(todayRec, validToday, { hemisphere: hemi, climate: clId, seed, area: effArea, catalog: cat }) : [];
    const wind = (validToday && todayRec) ? windFor(validToday, todayRec.cond, { climate: clId, seed, area: effArea }) : null;
    const humidity = (validToday && todayRec) ? humidityFor(validToday, todayRec.cond, { climate: clId, seed, area: effArea }) : null;
    const tMin = parseTimeMin(time);
    const curHour = tMin != null ? hourly[Math.floor(tMin / 60)] : null;
    const todayNow = todayRec ? numOrNull(todayRec.now) : null;
    const curTemp = todayRec
        ? (todayNow != null ? todayNow : (curHour ? curHour.f : numOrNull(todayRec.hi)))
        : null;
    const feelsLike = (curTemp != null && wind) ? feelsLikeF(curTemp, { windMph: wind.mph, humidity: humidity ?? 50 }) : null;
    const advisories = (validToday && todayRec) ? advisoriesFor(todayRec, { wind, catalog: cat, date: validToday }) : [];
    const curMeta = todayRec && todayRec.cond ? condMeta(todayRec.cond, { catalog: cat, night }) : null;
    const conditions = {};
    for (const [k, v] of Object.entries(cat)) {
        if (!isSafeKey(k)) continue;
        conditions[k] = {
            id: k, label: v.label, icon: v.icon,
            nightLabel: v.nightLabel || v.label, nightIcon: v.nightIcon || v.icon,
            bad: !!v.bad, severe: v.severe || '', genre: v.genre || 'standard',
        };
    }
    const pinnedSet = new Set();
    const pinnedAreaDates = {};
    const pinnedEntries = [];
    if (isPlain(store.days)) {
        for (const d of Object.keys(store.days)) {
            if (isSafeKey(d) && parseIso(d) && isPlain(store.days[d]) && store.days[d].src === 'user') {
                pinnedSet.add(d);
                pinnedEntries.push({ date: d, area: '' });
            }
        }
    }
    if (isPlain(store.areaDays)) {
        for (const [rawAk, bucket] of Object.entries(store.areaDays)) {
            const ak = areaKeyOf(rawAk);
            if (!ak || !isPlain(bucket)) continue;
            const dates = Object.keys(bucket).filter(d => isSafeKey(d) && parseIso(d) && isPlain(bucket[d]) && bucket[d].src === 'user');
            if (!dates.length) continue;
            const prev = hasOwn(pinnedAreaDates, ak) ? pinnedAreaDates[ak] : [];
            const merged = [...new Set([...prev, ...dates])].sort();
            pinnedAreaDates[ak] = merged;
            for (const d of dates) pinnedSet.add(d);
        }
        for (const [ak, dates] of Object.entries(pinnedAreaDates)) {
            for (const d of dates) pinnedEntries.push({ date: d, area: ak });
        }
    }
    const pinnedDates = [...pinnedSet].sort();
    pinnedEntries.sort((a, b) => a.date.localeCompare(b.date) || a.area.localeCompare(b.area));
    const effUnits = String(units).toUpperCase() === 'F' ? 'F' : 'C';
    return {
        today: validToday,
        units: effUnits,
        climate: CLIMATES[clId].label,
        climateId: clId,
        hemisphere: hemi,
        multiDayStorms: !!multiDayStorms,
        season: validToday ? seasonOf(validToday, hemi) : '',
        location: cleanArea || cleanLoc,
        primaryLocation: cleanLoc,
        area: cleanArea,
        areas: areaList,
        week,
        next,
        time: cleanText(time, 16),
        isNight: night,
        current: todayRec ? {
            date: validToday,
            cond: todayRec.cond || '',
            label: curMeta ? curMeta.label : '',
            icon: curMeta ? curMeta.icon : '',
            f: curTemp,
            hi: todayRec.hi,
            lo: todayRec.lo,
            feelsLikeF: feelsLike,
            humidity,
            wind,
            src: todayRec.src || '',
            note: todayRec.note || '',
            isNight: night,
        } : null,
        hourly,
        sun,
        moon,
        wind,
        humidity,
        feelsLike,
        advisories,
        conditions,
        customConditions: custom,
        genreConditions: Object.values(GENRE_CONDS).map(c => Object.assign({}, c)),
        pinnedDates,
        pinnedAreaDates,
        pinnedEntries,
    };
}

/** One line for the narrator: today plus the next few days. */
export function weatherNote(w, today, units = 'F', ahead = 3) {
    const t = isPlain(w) && isPlain(w.days) && hasOwn(w.days, today) && isPlain(w.days[today]) ? w.days[today] : null;
    if (!t || !parseIso(today)) return '';
    const cat = condCatalog(w.customConditions);
    const lab = c => (typeof c === 'string' && isSafeKey(c) && hasOwn(cat, c) ? cat[c].label : (cleanText(c, 40) || 'clear')).toLowerCase();
    const aheadN = numOrNull(ahead);
    const count = Math.max(0, Math.min(14, aheadN != null ? Math.round(aheadN) : 3));
    const nx = Array.from({ length: count }, (_, i) => {
        const d = addDays(today, i + 1);
        const x = hasOwn(w.days, d) && isPlain(w.days[d]) ? w.days[d] : null;
        const pd = parseIso(d);
        return x && pd ? `${WEEK[pd.getUTCDay()].slice(0, 3)} ${lab(x.cond)} ${fmtTemp(x.hi, units)}` : '';
    }).filter(Boolean);
    return `[Weather (keep the story consistent with it; weather changes gradually, not back and forth): today, ${weekdayOf(today)}: ${lab(t.cond)}${numOrNull(t.now) != null ? ', ' + fmtTemp(t.now, units) + ' now' : ''}, high ${fmtTemp(t.hi, units)}, low ${fmtTemp(t.lo, units)}.${nx.length ? ' Coming days: ' + nx.join('; ') + '.' : ''}]`;
}

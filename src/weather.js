// Weather (v4.32): a shared Weather app and a 7-day forecast (Sunday to Saturday) made without any AI call.
// Today comes from the DES tracker when there is one; the rest follows a climate profile: small day-to-day shifts,
// seasonal temperatures, and inclement weather (rain, storms, snow, sleet, hail) never two days in a row.
//
// m.weather = { climate, days: { 'YYYY-MM-DD': { cond, hi, lo, now?, src: 'des'|'model'|'user' } }, lastTurn }

export const CONDS = {
    sunny: { label: 'Sunny', icon: '☀️' }, partly: { label: 'Partly cloudy', icon: '⛅' }, cloudy: { label: 'Cloudy', icon: '☁️' },
    fog: { label: 'Foggy', icon: '🌫️' }, windy: { label: 'Windy', icon: '🌬️' }, drizzle: { label: 'Drizzle', icon: '🌦️' },
    rain: { label: 'Rain', icon: '🌧️', bad: true }, storm: { label: 'Thunderstorms', icon: '⛈️', bad: true },
    snow: { label: 'Snow', icon: '🌨️', bad: true }, sleet: { label: 'Sleet', icon: '🌨️', bad: true }, hail: { label: 'Hail', icon: '🧊', bad: true },
    heat: { label: 'Hot', icon: '🥵' }, cold: { label: 'Bitter cold', icon: '🥶' },
};
export const CLIMATES = {
    temperate: { label: 'Temperate', hi: [42, 45, 54, 64, 73, 81, 86, 84, 77, 66, 55, 45], swing: 14, wet: [.3, .3, .35, .35, .32, .28, .26, .25, .25, .27, .3, .3], snowBelow: 40 },
    coastal: { label: 'Coastal / mild', hi: [58, 60, 62, 65, 68, 72, 75, 76, 75, 71, 64, 58], swing: 10, wet: [.38, .36, .32, .22, .12, .06, .03, .04, .08, .18, .3, .36], snowBelow: 30, fog: .18 },
    continental: { label: 'Continental (cold winters)', hi: [28, 33, 45, 59, 71, 80, 84, 82, 74, 60, 45, 32], swing: 16, wet: [.28, .26, .3, .33, .35, .33, .3, .28, .27, .27, .28, .28], snowBelow: 36 },
    desert: { label: 'Desert', hi: [66, 70, 77, 85, 94, 104, 106, 104, 99, 88, 75, 66], swing: 24, wet: [.08, .08, .07, .04, .02, .02, .1, .12, .06, .05, .05, .08], snowBelow: 30 },
    tropical: { label: 'Tropical', hi: [84, 85, 86, 87, 88, 89, 89, 89, 88, 87, 85, 84], swing: 10, wet: [.3, .25, .25, .3, .45, .55, .55, .55, .55, .5, .4, .35], snowBelow: -99 },
    subarctic: { label: 'Subarctic', hi: [12, 18, 30, 44, 57, 67, 71, 67, 56, 40, 24, 14], swing: 14, wet: [.3, .28, .28, .25, .27, .33, .35, .37, .37, .35, .32, .3], snowBelow: 36 },
};
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WEEKDAYS = WEEK;
const iso = d => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
export const parseIso = s => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); if (!m) return null;
    const y = +m[1], mo = +m[2], da = +m[3];
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
    const d = new Date(Date.UTC(y, mo - 1, da));
    return d.getUTCFullYear() === y && d.getUTCMonth() === mo - 1 && d.getUTCDate() === da ? d : null;
};
export const addDays = (s, n) => { const d = parseIso(s); if (!d) return s; d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const weekdayOf = s => { const d = parseIso(s); return d ? WEEK[d.getUTCDay()] : ''; };
const seeded = str => { let h = 2166136261; for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; }; };

/** A year in which MM-DD falls on that weekday (closest to `near`). */
export function yearFor(mmdd, weekday, near = new Date().getUTCFullYear()) {
    const m = /^(\d{1,2})-(\d{1,2})$/.exec(String(mmdd || '').trim()); if (!m) return near;
    const want = WEEK.findIndex(w => w.toLowerCase().startsWith(String(weekday || '').toLowerCase().slice(0, 3))); if (want < 0) return near;
    const mo = +m[1], da = +m[2];
    for (let k = 0; k < 29; k++) for (const y of [near + k, near - k]) { const d = new Date(Date.UTC(y, mo - 1, da)); if (d.getUTCMonth() === mo - 1 && d.getUTCDate() === da && d.getUTCDay() === want) return y; }
    return near;
}
/** DES / free text -> condition id. */
export function parseCond(text) {
    const t = String(text || '').toLowerCase(); if (!t.trim()) return '';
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
export const fmtTemp = (f, units) => f == null ? '' : units === 'C' ? `${Math.round((f - 32) * 5 / 9)}°C` : `${Math.round(f)}°F`;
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
const normalHi = (cl, mo, dayOfMonth) => { const a = cl.hi[mo], b = cl.hi[(mo + 1) % 12]; return a + (b - a) * (dayOfMonth / 31); };

/** One day after `prev`, for date `date`. */
function nextDay(prev, date, cl, rnd) {
    const mo = monthOf(date); const dom = (parseIso(date) || new Date()).getUTCDate(); const nh = normalHi(cl, mo, dom);
    // temperature: drift toward the seasonal normal, a few degrees a day
    const pHi = prev && prev.hi != null ? prev.hi : nh;
    let hi = Math.round(pHi + (nh - pHi) * 0.35 + (rnd() - 0.5) * 8);
    let cond;
    const wet = cl.wet[mo]; const r = rnd();
    if (prev && CONDS[prev.cond] && CONDS[prev.cond].bad) cond = r < .5 ? 'cloudy' : r < .82 ? 'partly' : r < .9 ? (cl.fog ? 'fog' : 'windy') : 'drizzle'; // never two inclement days in a row
    else if (prev && (prev.cond === 'cloudy' || prev.cond === 'drizzle') && r < wet * 1.3) cond = 'rain';
    else if (r < wet * 0.55) cond = prev && prev.cond === 'sunny' ? 'cloudy' : 'rain'; // weather changes in steps: sun -> clouds -> rain
    else if (r < wet * 0.75) cond = 'drizzle';
    else { const r2 = rnd(); cond = r2 < .4 ? 'sunny' : r2 < .7 ? 'partly' : r2 < .92 ? 'cloudy' : r2 < .96 && cl.fog ? 'fog' : 'windy'; }
    if (cond === 'rain') { const r3 = rnd(); if (hi <= cl.snowBelow) cond = r3 < .7 ? 'snow' : 'sleet'; else if (r3 < .04 && mo >= 3 && mo <= 7) cond = 'hail'; else if (mo >= 4 && mo <= 8 && r3 < .3) cond = 'storm'; }
    if (cond === 'drizzle' && hi <= cl.snowBelow - 4) cond = 'snow';
    if ((cond === 'sunny' || cond === 'partly') && hi >= nh + 12 && hi >= 90) cond = 'heat';
    if ((cond === 'sunny' || cond === 'partly' || cond === 'cloudy') && hi <= 15) cond = 'cold';
    if (CONDS[cond].bad && prev && CONDS[prev.cond] && CONDS[prev.cond].bad) cond = 'cloudy';
    if (cond === 'rain' || cond === 'storm' || cond === 'snow') hi -= 3;
    const lo = Math.round(hi - cl.swing * (cond === 'cloudy' || cond === 'rain' || cond === 'fog' ? 0.6 : 1) + (rnd() - 0.5) * 4);
    return { cond, hi, lo, src: 'model' };
}

/**
 * Bring the weather store up to date for `today` (YYYY-MM-DD). des = { weather, temperature } or null.
 * Days already stored stay as they are (a forecast doesn't change every turn), except today, which follows DES,
 * and the days after a changed today, which are recomputed from it.
 */
export function updateWeather(w, today, { des = null, climate = 'temperate', seed = '' } = {}) {
    w.days = w.days || {};
    const todayDate = parseIso(today); if (!todayDate) return w;
    const cl = CLIMATES[climate] || CLIMATES.temperate;
    const rndFor = d => seeded(seed + '|' + d + '|' + climate);
    let changed = false;
    // today from the tracker
    const dc = des ? parseCond(des.weather) : ''; const dt = des ? parseTempF(des.temperature) : null;
    // the start of this week, if nothing was recorded yet (so the forecast reads Sunday to Saturday)
    const wkStart = addDays(today, -todayDate.getUTCDay());
    for (let d = wkStart, g = 0; d < today && g < 14; d = addDays(d, 1), g++) if (!w.days[d]) w.days[d] = nextDay(w.days[addDays(d, -1)], d, cl, rndFor(d));
    const cur = w.days[today];
    if (!cur) { const prev = w.days[addDays(today, -1)]; w.days[today] = nextDay(prev, today, cl, rndFor(today)); changed = true; }
    const t = w.days[today];
    if (dc && t.cond !== dc) { t.cond = dc; t.src = 'des'; changed = true; }
    if (dt != null) { t.now = dt; if (t.hi == null || dt > t.hi) t.hi = dt; if (t.lo == null || dt < t.lo) t.lo = t.lo == null ? dt : Math.min(dt, t.lo); t.src = 'des'; }
    // the rest of this week and the next 6 days at least
    const start = wkStart; const end = addDays(start, 13);
    for (let d = addDays(today, 1), g = 0; d <= end && g < 21; d = addDays(d, 1), g++) {
        const prev = w.days[addDays(d, -1)];
        if (!w.days[d] || changed && w.days[d].src === 'model') { w.days[d] = nextDay(prev, d, cl, rndFor(d)); }
    }
    // keep a month
    const keep = addDays(today, -31); for (const k of Object.keys(w.days)) if (k < keep) delete w.days[k];
    w.today = today;
    return w;
}
/** The week (Sunday..Saturday) containing today, for the app. */
export function weekView(w, today, offset = 0) {
    const td = parseIso(today);
    if (!w || !td || !w.days) return [];
    const start = addDays(today, -td.getUTCDay() + 7 * offset);
    return Array.from({ length: 7 }, (_, i) => { const d = addDays(start, i); const x = w.days[d] || {}; return { date: d, day: WEEK[i], cond: x.cond || '', hi: x.hi, lo: x.lo, now: x.now, past: d < today, today: d === today }; });
}
/** One line for the narrator: today plus the next few days. */
export function weatherNote(w, today, units = 'F', ahead = 3) {
    const t = w && w.days && w.days[today]; if (!t || !parseIso(today)) return '';
    const lab = c => ((CONDS[c] && CONDS[c].label) || String(c || 'clear')).toLowerCase();
    const count = Math.max(0, Math.min(14, Number.isFinite(Number(ahead)) ? Math.round(Number(ahead)) : 3));
    const nx = Array.from({ length: count }, (_, i) => { const d = addDays(today, i + 1); const x = w.days[d]; const pd = parseIso(d); return x && pd ? `${WEEK[pd.getUTCDay()].slice(0, 3)} ${lab(x.cond)} ${fmtTemp(x.hi, units)}` : ''; }).filter(Boolean);
    return `[Weather (keep the story consistent with it; weather changes gradually, not back and forth): today, ${weekdayOf(today)}: ${lab(t.cond)}${t.now != null ? ', ' + fmtTemp(t.now, units) + ' now' : ''}, high ${fmtTemp(t.hi, units)}, low ${fmtTemp(t.lo, units)}.${nx.length ? ' Coming days: ' + nx.join('; ') + '.' : ''}]`;
}

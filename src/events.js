// Events: rules that fire phone happenings (alerts, news, searches, group chatter, DMs) when their timing and
// conditions are met and a chance roll passes. Pure logic here; the wiring and the AI call live in index.js.

export const EVENT_TYPES = [['character', '👤 Character'], ['location', '📍 Location'], ['weather', '🌧 Weather'], ['time', '🕰 Time'], ['world', '🌍 World'], ['social', '📣 Social'], ['random', '🎲 Random']];
export const EVENT_OUTPUTS = [['alert', 'Alerts / push'], ['news', 'News article'], ['search', 'Search history'], ['social', 'Social posts'], ['group', 'Group chat commentary'], ['dm', 'Private DMs'], ['call', 'Missed calls / voicemail'], ['app', 'App updates']];
/** Where an event's picture goes (v4.31). */
export const EVENT_PLACES = [['ai', 'Wherever fits (AI picks)'], ['news', 'News article image'], ['social', 'Social post'], ['dm', 'Chat image (private text)'], ['group', 'Group chat image'], ['forum', 'Forum post media'], ['mail', 'Email attachment']];
export const EVENT_MODES = [['approve', 'Activate with approval'], ['surprise', 'Surprise me (silent)'], ['suggest', 'Suggest only (Plot app)']];
export const TIMING_KINDS = [['none', 'Whenever conditions are met'], ['timeOfDay', 'Time of day (any day)'], ['date', 'Specific day or date'], ['every', 'Every N…'], ['random', 'Random interval']];
export const EVERY_UNITS = [['turns', 'chat turns'], ['storyHours', 'story hours'], ['storyDays', 'story days'], ['realHours', 'real hours'], ['realDays', 'real days']];

export function newEvent(p = {}) {
    const ev = Object.assign({
        id: 'ev' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: 'New event', type: 'world', enabled: true, recurring: false, maxRuns: 0, runs: 0,
        mode: 'approve', prompt: '', reach: 'mixed', targets: [], outputs: ['alert', 'news', 'group'], tokens: 1200, apps: [], media: { generate: false, where: 'ai', prompt: '' }, photos: [],
        conditions: { keywords: '', keywordMode: 'any', chars: [], charMode: 'present', location: '', weather: '', requires: '', sets: '', match: 'all' },
        timing: { kind: 'none', from: '07:00', to: '09:00', when: '', everyN: 2, everyUnit: 'storyDays', randMin: 5, randMax: 15 },
        chance: 25, chanceStep: 10, cooldownTurns: 3, escalate: false, chain: { eventId: '', minTurns: 2, maxTurns: 4 },
        state: { bonus: 0, lastTurn: null, lastAt: null, lastStoryMin: null, nextDue: null, armedTurn: null, delayedUntil: null, level: 0 },
        created: Date.now(),
    }, JSON.parse(JSON.stringify(p)));
    ev.conditions = Object.assign(newEvent.blankCond(), ev.conditions || {});
    ev.timing = Object.assign(newEvent.blankTiming(), ev.timing || {});
    ev.apps = Array.isArray(ev.apps) ? ev.apps : []; ev.photos = Array.isArray(ev.photos) ? ev.photos : []; ev.media = Object.assign({ generate: false, where: 'ai', prompt: '' }, ev.media || {});
    ev.state = Object.assign({ bonus: 0, lastTurn: null, lastAt: null, lastStoryMin: null, nextDue: null, armedTurn: null, delayedUntil: null, level: 0 }, ev.state || {});
    if (Object.prototype.hasOwnProperty.call(ev, 'alert')) ev.alert = normalizeEventAlert(ev.alert);
    return ev;
}
export const EVENT_ALERT_KINDS = Object.freeze(['wea', 'curfew', 'storm', 'decree', 'lockdown', 'amber', 'custom']);
export const EVENT_ALERT_SEVERITIES = Object.freeze(['info', 'advisory', 'watch', 'warning', 'extreme']);
const ALERT_BAD_KEYS = new Set([
    '__proto__', 'constructor', 'prototype', 'tostring', 'valueof',
    'hasownproperty', 'isprototypeof', 'propertyisenumerable', 'tolocalestring',
    '__definegetter__', '__definesetter__', '__lookupgetter__', '__lookupsetter__',
]);
const isAlertScalar = v => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));
const cleanAlertStr = (v, max) => !isAlertScalar(v) ? '' : String(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanAlertId = v => {
    if (typeof v !== 'string') return '';
    const s = cleanAlertStr(v, 64);
    if (!s || ALERT_BAD_KEYS.has(s.toLowerCase()) || (s in Object.prototype)) return '';
    return s;
};
const cleanAlertIdList = arr => {
    const out = [];
    const seen = new Set();
    for (const x of arr) {
        const id = cleanAlertId(x);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push(id);
        if (out.length >= 100) break;
    }
    return out;
};
/** Normalize an optional zero-token broadcast alert spec attached to an event (`ev.alert`). */
export function normalizeEventAlert(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const proto = Object.getPrototypeOf(raw);
    if (proto !== Object.prototype && proto !== null) return null;
    const hasOwn = k => Object.prototype.hasOwnProperty.call(raw, k);
    const title = cleanAlertStr(raw.title, 120);
    const body = !isAlertScalar(raw.body) ? '' : String(raw.body).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim().slice(0, 600);
    let enabled = raw.enabled !== undefined ? !!raw.enabled : !!(title || body);
    if (!enabled && !title && !body) return null;
    const kindRaw = cleanAlertStr(raw.kind, 24).toLowerCase();
    const sevRaw = cleanAlertStr(raw.severity, 24).toLowerCase();
    const expRaw = (typeof raw.expiresMin === 'number' && Number.isFinite(raw.expiresMin))
        ? raw.expiresMin
        : (typeof raw.expiresMin === 'string' && raw.expiresMin.trim() !== '' ? Number(raw.expiresMin.trim()) : NaN);
    const out = {
        enabled,
        kind: EVENT_ALERT_KINDS.includes(kindRaw) ? kindRaw : 'wea',
        severity: EVENT_ALERT_SEVERITIES.includes(sevRaw) ? sevRaw : 'warning',
        title,
        body,
        issuer: cleanAlertStr(raw.issuer, 80),
        area: cleanAlertStr(raw.area, 80),
        showOnLock: raw.showOnLock !== false,
        pinned: !!raw.pinned,
        sound: raw.sound !== false,
        expiresMin: Number.isFinite(expRaw) && expRaw > 0 ? Math.max(1, Math.min(525600, Math.round(expRaw))) : null,
        hideFromMe: !!raw.hideFromMe,
    };
    let hadScope = false;
    let keptScope = false;
    if (hasOwn('targets') && raw.targets != null) {
        if (Array.isArray(raw.targets)) {
            if (raw.targets.length > 0) hadScope = true;
            out.targets = cleanAlertIdList(raw.targets);
            if (out.targets.length > 0) keptScope = true;
        } else {
            hadScope = true;
            out.targets = [];
        }
    }
    if (hasOwn('sendToNet') && raw.sendToNet != null) {
        if (typeof raw.sendToNet === 'string') {
            if (raw.sendToNet.trim()) hadScope = true;
            out.sendToNet = cleanAlertId(raw.sendToNet);
            if (out.sendToNet) keptScope = true;
        } else {
            hadScope = true;
            out.sendToNet = '';
        }
    }
    if (hadScope && !keptScope) out.enabled = false;
    if (hasOwn('never') && Array.isArray(raw.never)) out.never = cleanAlertIdList(raw.never);
    if (hasOwn('neverNet') && typeof raw.neverNet === 'string') out.neverNet = cleanAlertId(raw.neverNet);
    return out;
}
newEvent.blankCond = () => ({ keywords: '', keywordMode: 'any', chars: [], charMode: 'present', location: '', weather: '', requires: '', sets: '', match: 'all' });
newEvent.blankTiming = () => ({ kind: 'none', from: '07:00', to: '09:00', when: '', everyN: 2, everyUnit: 'storyDays', randMin: 5, randMax: 15 });

export const EVENT_TEMPLATES = [
    { name: 'Breaking news', type: 'world', reach: 'public', outputs: ['alert', 'news', 'group', 'search'], chance: 15, recurring: true, cooldownTurns: 8, prompt: 'A breaking news story that matters to the current plot hits every phone. Group chats react in their own voices; someone searches for more.' },
    { name: 'Holiday', type: 'time', reach: 'mixed', outputs: ['alert', 'social', 'group', 'dm'], chance: 100, timing: { kind: 'date', when: '02-14' }, conditions: { keywords: "valentine, valentine's, feb 14, february 14" }, prompt: 'It is the holiday. Feeds fill with posts, group chats tease each other, and someone sends a private message they have been working up the nerve to send.' },
    { name: 'Viral post', type: 'social', reach: 'public', outputs: ['social', 'group', 'search'], chance: 20, cooldownTurns: 6, prompt: 'A post involving someone in the scene goes viral. Comments pile up, friends screenshot it into group chats, strangers search for it.' },
    { name: 'Storm warning', type: 'weather', reach: 'public', outputs: ['alert', 'news', 'group'], chance: 35, conditions: { keywords: 'storm, thunder, typhoon, rain', weather: '' }, prompt: 'An official severe weather alert goes out. People check on each other.' },
    { name: 'Birthday', type: 'character', reach: 'mixed', outputs: ['social', 'group', 'dm', 'call'], chance: 100, timing: { kind: 'date', when: '' }, prompt: "It's {{target}}'s birthday. Friends post, the group chat plans something, and one person gets it a little wrong." },
    { name: 'Leak', type: 'world', reach: 'mixed', outputs: ['news', 'social', 'group', 'dm'], chance: 10, escalate: true, recurring: true, maxRuns: 3, cooldownTurns: 10, prompt: 'Something private starts leaking. Each time this fires it escalates: rumour, then a blurry photo, then a named source.' },
    { name: 'Ranking update', type: 'world', reach: 'public', outputs: ['alert', 'news', 'social', 'group'], chance: 100, timing: { kind: 'every', everyN: 30, everyUnit: 'storyDays' }, recurring: true, prompt: 'The official rankings update. Fans argue, the ranked react, rivals text each other.' },
    { name: 'Mystery number', type: 'random', reach: 'private', outputs: ['dm', 'call'], chance: 100, timing: { kind: 'random', randMin: 6, randMax: 18 }, prompt: 'An unknown number texts someone in the scene something cryptic that fits the plot. No explanation.' },
    { name: 'Morning group chat', type: 'time', reach: 'private', outputs: ['group'], chance: 40, timing: { kind: 'timeOfDay', from: '06:30', to: '09:30' }, recurring: true, cooldownTurns: 6, prompt: 'Morning chatter in a group chat the POV is in: plans, complaints, memes, one detail that matters to today.' },
];

/** Parse strict 24h ("14:30", "9:05") or 12h ("2:30 PM", "12:00am") time strings into minutes 0..1439. */
export function parseTimeMin(t) {
    if (typeof t !== 'string') return null;
    const s = t.trim();
    if (!s) return null;
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\.?\s*m\.?)?$/i.exec(s);
    if (!m) return null;
    let hh = +m[1];
    const mm = +m[2];
    const ss = m[3] != null ? +m[3] : 0;
    if (mm < 0 || mm > 59 || ss < 0 || ss > 59) return null;
    const ap = m[4] ? m[4].toLowerCase() : '';
    if (ap) {
        if (hh < 1 || hh > 12) return null;
        hh = ap === 'a' ? (hh === 12 ? 0 : hh) : (hh === 12 ? 12 : hh + 12);
    } else if (hh < 0 || hh > 23) {
        return null;
    }
    return hh * 60 + mm;
}
const toMin = parseTimeMin;
export const storyMinutes = clock => {
    if (!clock || typeof clock !== 'object') return null;
    const rawDay = clock.day;
    if (typeof rawDay !== 'number' && typeof rawDay !== 'string') return null;
    if (typeof rawDay === 'string' && !rawDay.trim()) return null;
    const day = Number(rawDay);
    if (!Number.isFinite(day) || day < 1) return null;
    return (day - 1) * 1440 + (parseTimeMin(clock.time) ?? 0);
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTHS_FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export function splitKeywords(list) {
    const s = String(list || ''); const out = []; let cur = '';
    let inRe = false, inClass = false, escNext = false;
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (inRe) {
            cur += ch;
            if (escNext) { escNext = false; continue; }
            if (ch === '\\') { escNext = true; continue; }
            if (ch === '[') { inClass = true; continue; }
            if (ch === ']' && inClass) { inClass = false; continue; }
            if (ch === '/' && !inClass) inRe = false;
            continue;
        }
        if (ch === '/' && !cur.trim()) {
            let hasClose = false, ec = false, ic = false;
            for (let j = i + 1; j < s.length; j++) {
                const cj = s[j];
                if (ec) { ec = false; continue; }
                if (cj === '\\') { ec = true; continue; }
                if (cj === '[') { ic = true; continue; }
                if (cj === ']' && ic) { ic = false; continue; }
                if (cj === '/' && !ic) { hasClose = true; break; }
            }
            if (hasClose) inRe = true;
            cur += ch;
            continue;
        }
        if (ch === ',') { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
        cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}

/** "a, b, /re+gex/i" -> matcher; mode any|all */
export function matchKeywords(list, text, mode = 'any') {
    const items = splitKeywords(list);
    if (!items.length) return true;
    const hay = String(text || '');
    const test = k => {
        const re = /^\/(.+)\/([a-z]*)$/.exec(k);
        if (re) {
            const rawFlags = re[2].replace(/[gy]/g, '');
            const flags = [...new Set((rawFlags.includes('i') ? rawFlags : rawFlags + 'i').split(''))].join('');
            try { return new RegExp(re[1], flags).test(hay); } catch (e) { return false; }
        }
        return new RegExp('(?<![\\p{L}\\p{N}_])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '(?![\\p{L}\\p{N}_])', 'iu').test(hay);
    };
    return mode === 'all' ? items.every(test) : items.some(test);
}

/** Does a date spec ("Day 3", "2026-11-22", "11-22", "Nov 22", "Feb 14") match the clock or the story text? */
export function dateMatches(when, clock, text) {
    const w = String(when || '').trim(); if (!w) return false;
    const dm = /^day\s*(\d+)$/i.exec(w); if (dm) return !!(clock && clock.day === +dm[1]);
    let mo = null, d = null, y = null;
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(w); if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    if (!m && (m = /^(\d{1,2})-(\d{1,2})$/.exec(w))) { mo = +m[1]; d = +m[2]; }
    if (!m && (m = /^([a-z]+)\.?\s+(\d{1,2})(?:,?\s*(\d{4}))?$/i.exec(w))) {
        const nm = m[1].toLowerCase();
        const i = nm === 'sept' ? 8 : MONTHS.findIndex((ab, idx) => nm === ab || nm === MONTHS_FULL[idx]);
        if (i >= 0) { mo = i + 1; d = +m[2]; y = m[3] ? +m[3] : null; }
    }
    if (!mo || mo < 1 || mo > 12 || !d || d < 1 || d > 31) return false;
    const checkYear = y || 2024;
    const dt = new Date(Date.UTC(checkYear, mo - 1, d));
    if (dt.getUTCFullYear() !== checkYear || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return false;
    if (clock && clock.date) { const c = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clock.date); if (c) return +c[2] === mo && +c[3] === d && (!y || +c[1] === y); }
    // no calendar date known: look for the date in the story text ("February 14", "Feb. 14th", "14th of Feb.", "2/14")
    const mn = `(?:${MONTHS_FULL[mo - 1]}|${MONTHS[mo - 1]}\\b\\.?)`;
    const re = new RegExp(`(?:\\b${mn}\\s+${d}(?:st|nd|rd|th)?\\b|\\b${d}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${mn}(?!\\w)|\\b${mo}/${d}\\b)`, 'i');
    return re.test(String(text || ''));
}

/**
 * Is the event due this turn (timing + conditions + cooldown), before the chance roll?
 * env: { turn, clock, now, text, sceneTop:[], sceneAll:[], flags:Set, firedToday:number, perDay:number, location, weatherTags:[] }
 */
export function isDue(ev, env) {
    if (!ev.enabled) return { due: false, why: 'disabled' };
    const st = ev.state || {};
    if (ev.maxRuns && ev.runs >= ev.maxRuns) return { due: false, why: 'max runs reached' };
    if (st.delayedUntil != null && env.turn < st.delayedUntil) return { due: false, why: 'delayed' };
    if (st.lastTurn != null && env.turn - st.lastTurn < (Number(ev.cooldownTurns) || 0)) return { due: false, why: 'cooldown' };
    if (st.armedTurn != null && env.turn < st.armedTurn) return { due: false, why: 'chained, not yet' };
    const t = ev.timing || {};
    let sure = false;
    if (t.kind === 'random') {
        if (st.nextDue == null) return { due: false, why: 'arming', arm: true };
        if (env.turn < st.nextDue) return { due: false, why: `due in ${st.nextDue - env.turn} turns` };
        sure = true;
    }
    if (t.kind === 'timeOfDay') {
        const now = toMin(env.clock && env.clock.time), a = toMin(t.from), b = toMin(t.to);
        if (now == null || a == null || b == null) return { due: false, why: 'story time unknown' };
        const inside = a <= b ? now >= a && now <= b : now >= a || now <= b;
        if (!inside) return { due: false, why: 'outside time window' };
        if (st.lastStoryDay != null && env.clock && st.lastStoryDay === env.clock.day) return { due: false, why: 'already today' };
    }
    if (t.kind === 'date') {
        // the date can come from the story clock, the story text, or the event's keywords ("valentine's")
        const kw = ev.conditions && ev.conditions.keywords;
        if (!dateMatches(t.when, env.clock, env.text) && !(kw && matchKeywords(kw, env.text, 'any'))) return { due: false, why: 'not the date' };
        if (st.lastStoryDay != null && env.clock && st.lastStoryDay === env.clock.day) return { due: false, why: 'already today' };
    }
    if (t.kind === 'every') {
        const n = Math.max(1, Number(t.everyN) || 1);
        const u = t.everyUnit;
        if (u === 'turns') {
            const base = st.lastTurn != null ? st.lastTurn : (st.armedTurn != null ? st.armedTurn : 0);
            if (!(env.turn > 0 && env.turn - base >= n)) return { due: false, why: 'interval' };
        }
        if ((u === 'storyDays' || u === 'storyHours') && st.lastStoryMin != null) {
            const nowMin = storyMinutes(env.clock); if (nowMin == null) return { due: false, why: 'story time unknown' };
            if (nowMin - st.lastStoryMin < n * (u === 'storyDays' ? 1440 : 60)) return { due: false, why: 'interval' };
        }
        if ((u === 'realDays' || u === 'realHours') && st.lastAt != null && env.now - st.lastAt < n * (u === 'realDays' ? 864e5 : 36e5)) return { due: false, why: 'interval' };
    }
    if (env.perDay && env.firedToday >= env.perDay) return { due: false, why: 'daily cap' };
    // conditions
    const c = ev.conditions || {}; const checks = [];
    if (c.keywords && t.kind !== 'date') checks.push(matchKeywords(c.keywords, env.text, c.keywordMode));
    if ((c.chars || []).length) {
        const pool = c.charMode === 'top' ? env.sceneTop : env.sceneAll;
        const present = c.chars.some(id => pool.includes(id));
        checks.push(c.charMode === 'absent' ? !c.chars.some(id => env.sceneAll.includes(id)) : present);
    }
    if (c.location) checks.push(matchKeywords(c.location, env.text + '\n' + (env.location || ''), 'any'));
    if (c.weather) checks.push(matchKeywords(c.weather, env.text + '\n' + (env.weatherTags || []).join(' '), 'any'));
    if (c.requires) checks.push(String(c.requires).split(',').map(x => x.trim()).filter(Boolean).every(f => env.flags.has(f)));
    const ok = !checks.length || (c.match === 'any' ? checks.some(Boolean) : checks.every(Boolean));
    if (!ok) return { due: false, why: 'conditions not met' };
    if ((ev.triggers || []).length && !triggersHold(ev.triggers, ev.trigMatch, env, st)) return { due: false, why: 'triggers not met' };
    return sure ? { due: true, sure: true } : { due: true };
}

/** Chance roll; a miss raises the next chance by chanceStep. Bonus resets only in afterFire on success. */
export function roll(ev, rnd = Math.random) {
    ev.state = ev.state || {};
    const p = Math.min(100, (Number(ev.chance) || 0) + (ev.state.bonus || 0));
    const hit = rnd() * 100 < p;
    if (!hit) ev.state.bonus = (ev.state.bonus || 0) + (Number(ev.chanceStep) || 0);
    return hit;
}
export function armRandom(ev, turn, rnd = Math.random) {
    ev.state = ev.state || {};
    const a = Math.max(1, Number(ev.timing.randMin) || 1), b = Math.max(a, Number(ev.timing.randMax) || a);
    ev.state.nextDue = turn + a + Math.floor(rnd() * (b - a + 1));
}
/** Bookkeeping after an event fires. Returns the flags it sets. */
export function afterFire(ev, env) {
    ev.state = ev.state || {};
    const timing = ev.timing || {};
    const cond = ev.conditions || {};
    ev.runs = (ev.runs || 0) + 1;
    Object.assign(ev.state, { lastTurn: env.turn, lastAt: env.now, lastStoryMin: storyMinutes(env.clock), lastStoryDay: env.clock ? env.clock.day : null, bonus: 0, delayedUntil: null, armedTurn: null });
    if (ev.escalate) ev.state.level = (ev.state.level || 0) + 1;
    if (timing.kind === 'random') { ev.state.nextDue = null; }
    if (!ev.recurring || (ev.maxRuns && ev.runs >= ev.maxRuns)) ev.enabled = false;
    return ['fired:' + ev.id, ...String(cond.sets || '').split(',').map(x => x.trim()).filter(Boolean)];
}

/* ---------- v4.34 universal triggers: one catalog shared by automations (events, rules, app activity) and quests */
export const TRIGGER_TYPES = [
    ['every', '🔁 Every N messages'],
    ['weekday', '📅 Day of the week'],
    ['date', '📅 Date (MM-DD)'],
    ['storyDay', '📅 Story day number'],
    ['time', '🕰 Time of day'],
    ['weather', '🌦 Weather is'],
    ['weatherChange', '🌦 Weather changes'],
    ['season', '🍂 Season is'],
    ['temp', '🌡 Temperature'],
    ['location', '📍 Location contains'],
    ['present', '👥 Characters present'],
    ['absent', '🚪 Characters absent'],
    ['keywords', '🔤 Words in the story'],
    ['rel', '🔗 Relationship between A and B'],
    ['knows', '🧠 Someone learns something'],
    ['network', '🕸 Network membership changes'],
    ['fired', '⚡ Another automation fired'],
    ['flag', '🚩 Flag is set / not set'],
    ['quest', '🧩 Quest reaches a stage'],
    ['phone', '📱 Something happens on a phone'],
];
export const SEASONS = [['spring', 'Spring'], ['summer', 'Summer'], ['autumn', 'Autumn'], ['winter', 'Winter']];
export const newTrigger = type => {
    const defs = {
        every: { n: 5 }, weekday: { days: [] }, date: { when: '' }, storyDay: { op: 'gte', n: 1 }, time: { from: '07:00', to: '09:00' },
        weather: { conds: [] }, weatherChange: { from: '', to: '' }, season: { season: 'summer' }, temp: { op: 'above', deg: 25, unit: 'C' },
        location: { words: '' }, present: { ids: [], mode: 'any' }, absent: { ids: [] }, keywords: { words: '', mode: 'any' },
        rel: { a: '', b: '', field: 'trust', op: 'above', value: 50 }, knows: { a: '', b: '', words: '' }, network: { a: '', net: '', change: 'joins' },
        fired: { id: '' }, flag: { flag: '', not: false }, quest: { quest: '', stage: 1 },
        phone: { what: 'text', who: '', to: '', app: '', number: '', target: '', status: '', hotlineId: '', op: '' },
    };
    const extra = typeof type === 'string' && Object.prototype.hasOwnProperty.call(defs, type) ? defs[type] : {};
    return Object.assign({ type, id: 't' + Math.random().toString(36).slice(2, 7) }, extra);
};
const seasonOf = (dateIso, lat = 1) => { const mo = Number(String(dateIso || '').slice(5, 7)); if (!mo) return ''; const s = mo <= 2 || mo === 12 ? 'winter' : mo <= 5 ? 'spring' : mo <= 8 ? 'summer' : 'autumn'; return lat < 0 ? { winter: 'summer', summer: 'winter', spring: 'autumn', autumn: 'spring' }[s] : s; };
const DOW = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/**
 * Does one trigger hold now? env adds to the event env: weather { cond, prev, f }, cast, prev (last turn's snapshot:
 * { feel, rel, nets, knows }), quests, acts (phone activity since the last message), fired:Set.
 */
const FEEL_DEFAULT = { trust: 50, warmth: 50, tension: 0 };
const knowKey = k => String((k && typeof k === 'object' ? k.text : k) || '').trim().toLowerCase();
export function triggerHolds(t, env, st = {}) {
    const c = env.clock || {}; const low = x => String(x || '').toLowerCase();
    switch (t.type) {
        case 'every': {
            const n = Math.max(1, Number(t.n) || 1);
            const base = st && st.lastTurn != null ? Number(st.lastTurn) : (st && st.armedTurn != null ? Number(st.armedTurn) : 0);
            const turn = Number(env.turn) || 0;
            return turn > 0 && turn - base >= n;
        }
        case 'weekday': { const d = c.date ? DOW[new Date(c.date + 'T12:00:00Z').getUTCDay()] : ''; return !!d && (t.days || []).map(low).some(x => d.startsWith(x.slice(0, 3))); }
        case 'date': return dateMatches(t.when, c, env.text);
        case 'storyDay': { const n = Number(t.n) || 0; const d = Number(c.day) || 0; return t.op === 'eq' ? d === n : t.op === 'lte' ? d <= n : d >= n; }
        case 'time': { const now = toMin(c.time), a = toMin(t.from), b = toMin(t.to); if (now == null || a == null || b == null) return false; return a <= b ? now >= a && now <= b : now >= a || now <= b; }
        case 'weather': return !!(env.weather && (t.conds || []).includes(env.weather.cond));
        case 'weatherChange': return !!(env.weather && env.weather.prev && env.weather.prev !== env.weather.cond && (!t.from || t.from === env.weather.prev) && (!t.to || t.to === env.weather.cond));
        case 'season': {
            const lat = env.hemisphere === 'south' || (env.weather && (env.weather.hemisphere === 'south' || Number(env.weather.lat) < 0)) ? -1 : 1;
            return seasonOf(c.date, lat) === t.season;
        }
        case 'temp': {
            const rawF = env.weather && (env.weather.now != null ? env.weather.now : env.weather.f);
            const f = rawF == null || rawF === '' ? NaN : Number(rawF);
            if (!Number.isFinite(f)) return false;
            const hasDeg = t.deg != null && t.deg !== '';
            const lim = hasDeg ? (t.unit === 'F' ? Number(t.deg) : Number(t.deg) * 9 / 5 + 32) : (t.f != null && t.f !== '' ? Number(t.f) : NaN);
            if (!Number.isFinite(lim)) return false;
            return t.op === 'below' ? f < lim : f > lim;
        }
        case 'location': {
            const words = String(t.words || '').trim(); if (!words) return false;
            const loc = String(env.location || '').trim();
            return matchKeywords(words, loc || (env.text || ''), 'any');
        }
        case 'present': { const ids = t.ids || []; if (!ids.length) return false; return t.mode === 'all' ? ids.every(id => env.sceneAll.includes(id)) : ids.some(id => env.sceneAll.includes(id)); }
        case 'absent': return (t.ids || []).length > 0 && !(t.ids || []).some(id => env.sceneAll.includes(id));
        case 'keywords': return !!String(t.words || '').trim() && matchKeywords(t.words, env.text, t.mode || 'any');
        case 'rel': {
            const A = (env.cast || {})[t.a]; if (!A || !t.b) return false;
            if (t.field === 'type') { const now = (A.rel || {})[t.b] || ''; const was = (((env.prev || {}).rel || {})[t.a] || {})[t.b] || ''; return t.op === 'changes' ? !!env.prev && now !== was : low(now) === low(t.value); }
            const f = ((A.feel || {})[t.b] || {})[t.field]; if (f == null) return false;
            const was = ((((env.prev || {}).feel || {})[t.a] || {})[t.b] || {})[t.field];
            const baseVal = Object.prototype.hasOwnProperty.call(FEEL_DEFAULT, t.field) ? FEEL_DEFAULT[t.field] : 50;
            if (t.op === 'changes') return !!env.prev && (was == null ? f !== baseVal : was !== f);
            const lim = t.value === '' || t.value == null ? NaN : Number(t.value);
            if (!Number.isFinite(lim)) return false;
            if (t.op === 'crosses') { if (!env.prev) return false; const prevVal = was != null ? was : baseVal; return (prevVal <= lim) !== (f <= lim); }
            return t.op === 'below' ? f < lim : f > lim;
        }
        case 'knows': {
            const A = (env.cast || {})[t.a]; if (!A || !env.prev) return false;
            const keys = t.b ? [t.b] : Object.keys(A.knows || {});
            const prevSeenA = env.prev.knowsSeen && typeof env.prev.knowsSeen === 'object' ? (env.prev.knowsSeen[t.a] || {}) : null;
            const pk = (env.prev.knows || {})[t.a] || {};
            const added = [];
            for (const b of keys) {
                const l = (A.knows || {})[b] || [];
                if (prevSeenA) {
                    const seen = new Set(prevSeenA[b] || []);
                    for (const k of l) { const kk = knowKey(k); if (kk && !seen.has(kk)) added.push(k); }
                } else {
                    const wasB = Number(pk[b]) || 0;
                    if (l.length > wasB) added.push(...l.slice(wasB));
                }
            }
            return added.length > 0 && (!t.words || added.some(k => matchKeywords(t.words, (k && typeof k === 'object' ? k.text : k) || '', 'any')));
        }
        case 'network': { const A = (env.cast || {})[t.a]; if (!A || !t.net) return false; if (!env.prev && t.change !== 'member') return false; const now = !!(A.networks || {})[t.net]; const was = !!((((env.prev || {}).nets || {})[t.a] || {})[t.net]); return t.change === 'member' ? now : t.change === 'leaves' ? was && !now : !was && now; }
        case 'fired': return !!t.id && env.flags.has('fired:' + t.id);
        case 'flag': return !!t.flag && (t.not ? !env.flags.has(t.flag) : env.flags.has(t.flag));
        case 'quest': { const q = (env.quests || []).find(x => x.id === t.quest); return !!q && (Number(q.stage) || 0) + 1 >= (Number(t.stage) || 1); }
        case 'phone': {
            if (!t.what || typeof t.what !== 'string') return false;
            return (env.acts || []).some(a => {
                if (!a || typeof a !== 'object' || a.what !== t.what) return false;
                if (t.who && a.who !== t.who) return false;
                if (t.app && String(a.app || '').toLowerCase() !== String(t.app).toLowerCase()) return false;
                if (t.hotlineId && String(a.hotlineId || '') !== String(t.hotlineId)) return false;
                if (t.op && String(a.op || '') !== String(t.op)) return false;
                const toList = Array.isArray(a.to) ? a.to : (a.to ? [a.to] : []);
                const isDial = t.what === 'dial';
                const actNum = isDial ? normalizeDialNumber(a.number || '') : '';
                if (t.to) {
                    const wantTo = String(t.to);
                    const direct = toList.includes(wantTo) || (isDial && !!a.hotlineId && a.hotlineId === wantTo);
                    const wantNum = (isDial && isPhoneShaped(wantTo)) ? normalizeDialNumber(wantTo) : '';
                    const numHit = !!(isDial && wantNum && (actNum ? actNum === wantNum : toList.some(x => isPhoneShaped(x) && normalizeDialNumber(x) === wantNum)));
                    if (!direct && !numHit) return false;
                }
                if (t.number) {
                    const wantNum = normalizeDialNumber(t.number);
                    const aNum = normalizeDialNumber(a.number || '');
                    const numMatch = aNum ? aNum === wantNum : (isDial && toList.some(x => isPhoneShaped(x) && normalizeDialNumber(x) === wantNum));
                    if (!wantNum || !numMatch) return false;
                }
                if (t.target) {
                    const want = String(t.target);
                    const wantNum = (isDial && isPhoneShaped(want)) ? normalizeDialNumber(want) : '';
                    const hit = a.target === want || a.hotlineId === want || toList.includes(want) || !!(isDial && wantNum && actNum && actNum === wantNum);
                    if (!hit) return false;
                }
                if (t.status && String(a.status || '') !== String(t.status)) return false;
                return true;
            });
        }
    }
    return false;
}
/** All / any of an automation's triggers. No triggers = true. */
export function triggersHold(list, mode, env, st) {
    const ts = (list || []).filter(t => t && t.type); if (!ts.length) return true;
    return mode === 'any' ? ts.some(t => triggerHolds(t, env, st)) : ts.every(t => triggerHolds(t, env, st));
}
/** Zero-cost per-trigger breakdown for dry-run inspection. */
export function explainTriggers(list, mode, env, st = {}, nameFn = x => x) {
    const ts = (list || []).filter(t => t && t.type);
    const items = ts.map(t => ({ id: t.id || '', type: t.type, text: triggerText(t, nameFn), ok: !!triggerHolds(t, env, st) }));
    const m = mode === 'any' ? 'any' : 'all';
    const ok = !items.length || (m === 'any' ? items.some(x => x.ok) : items.every(x => x.ok));
    return { ok, mode: m, items };
}

const DIAL_LETTERS = { a: '2', b: '2', c: '2', d: '3', e: '3', f: '3', g: '4', h: '4', i: '4', j: '5', k: '5', l: '5', m: '6', n: '6', o: '6', p: '7', q: '7', r: '7', s: '7', t: '8', u: '8', v: '8', w: '9', x: '9', y: '9', z: '9' };
/** True when a value looks like a dialed phone number (not an alpha char ID or `hl_*` identifier). */
function isPhoneShaped(raw) {
    if (typeof raw === 'number') return Number.isFinite(raw) && !/e/i.test(String(raw));
    if (typeof raw !== 'string') return false;
    const s = raw.trim();
    if (!s || s.includes('_') || /^hl_/i.test(s)) return false;
    if (!/^[+(*#\d][0-9A-Za-z\s().+*#-]{0,63}$/.test(s)) return false;
    return /[0-9]/.test(s);
}
/** Normalize a dialed phone number (keeps leading +, digits, *, #; maps A-Z via keypad; requires at least one digit). */
export function normalizeDialNumber(raw) {
    if (typeof raw === 'number') {
        if (!Number.isFinite(raw) || /e/i.test(String(raw))) return '';
    } else if (typeof raw !== 'string') {
        return '';
    }
    const s = String(raw).trim().slice(0, 64);
    let out = '';
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (ch === '+' && !out) { out += '+'; continue; }
        if ((ch >= '0' && ch <= '9') || ch === '*' || ch === '#') { out += ch; continue; }
        const low = ch.toLowerCase();
        if (Object.prototype.hasOwnProperty.call(DIAL_LETTERS, low)) out += DIAL_LETTERS[low];
    }
    const res = out.slice(0, 32);
    return /[0-9]/.test(res) ? res : '';
}

export const PHONE_ACTS = [
    ['text', 'sends a text'],
    ['call', 'makes a call'],
    ['post', 'posts on social'],
    ['search', 'searches the web'],
    ['photo', 'takes or views a photo'],
    ['app', 'uses an app'],
    ['like', 'likes a post'],
    ['follow', 'follows an account'],
    ['save', 'saves an item'],
    ['vote', 'votes on a thread'],
    ['job', 'updates a job'],
    ['block', 'blocks or unblocks a contact'],
    ['mail', 'sends an email'],
    ['bookmark', 'bookmarks a page'],
    ['note', 'edits a note'],
    ['share', 'shares an item'],
    ['dial', 'dials a number'],
    ['transfer', 'makes a transfer'],
    ['comment', 'posts a comment'],
    ['forum', 'posts on the forum'],
    ['voicemail', 'leaves a voicemail'],
    ['calendar', 'updates the calendar'],
];
/** Additional phone activity keys emitted by opt-in apps and immersion mechanics. */
export const EXTRA_PHONE_ACTS = Object.freeze([
    Object.freeze(['checkin', 'checks in at a place']),
    Object.freeze(['alarm', 'triggers an alarm']),
    Object.freeze(['voicememo', 'plays or records a voice memo']),
    Object.freeze(['clue', 'pins a clue']),
    Object.freeze(['snoop', 'snoops on a phone']),
    Object.freeze(['alert', 'dismisses a broadcast alert']),
]);
export const ALL_PHONE_ACTS = Object.freeze([...PHONE_ACTS, ...EXTRA_PHONE_ACTS]);
const PHONE_ACT_LABELS = Object.assign(Object.create(null), Object.fromEntries(ALL_PHONE_ACTS));
export const REL_FIELDS = [['trust', 'Trust'], ['warmth', 'Warmth'], ['tension', 'Tension'], ['type', 'Relationship type']];
/** Snapshot of the things "change" triggers compare against (taken after each message's automations). */
export function triggerSnapshot(cast, weatherCond) {
    const feel = {}, rel = {}, nets = {}, knows = {}, knowsSeen = {};
    for (const [id, c] of Object.entries(cast || {})) {
        if (!c) continue;
        if (c.feel) feel[id] = JSON.parse(JSON.stringify(c.feel)); if (c.rel) rel[id] = Object.assign({}, c.rel);
        if (c.networks) nets[id] = Object.fromEntries(Object.entries(c.networks).filter(([, v]) => !!v).map(([k]) => [k, true]));
        if (c.knows) {
            const k = {}; const ks = {}; let all = 0;
            for (const [b, l] of Object.entries(c.knows)) {
                const arr = Array.isArray(l) ? l : [];
                k[b] = arr.length; all += arr.length;
                ks[b] = arr.map(knowKey).filter(Boolean);
            }
            k['*'] = all; knows[id] = k; knowsSeen[id] = ks;
        }
    }
    return { feel, rel, nets, knows, knowsSeen, weather: weatherCond || '', at: Date.now() };
}
/** Plain-words line for a trigger (lists and the AI prompt). n = id -> name. */
export function triggerText(t, n = x => x) {
    const L = Object.fromEntries(TRIGGER_TYPES);
    switch (t.type) {
        case 'every': return `every ${t.n} messages`;
        case 'weekday': return `on ${(t.days || []).join('/') || '(pick days)'}`;
        case 'date': return `on ${t.when || '(date)'}`;
        case 'storyDay': return `story day ${{ eq: '=', lte: '≤', gte: '≥' }[t.op] || '≥'} ${t.n}`;
        case 'time': return `between ${t.from} and ${t.to}`;
        case 'weather': return `weather is ${(t.conds || []).join(' or ') || '(pick)'}`;
        case 'weatherChange': return `weather turns ${t.from ? 'from ' + t.from + ' ' : ''}${t.to ? 'to ' + t.to : '(any change)'}`;
        case 'season': return `in ${t.season}`;
        case 'temp': return `temperature ${t.op} ${t.deg ?? t.f}°${t.deg != null ? t.unit || 'C' : 'F'}`;
        case 'location': return `at ${t.words || '(place)'}`;
        case 'present': return `${(t.ids || []).map(n).join(t.mode === 'all' ? ' and ' : ' or ') || '(pick)'} in the scene`;
        case 'absent': return `${(t.ids || []).map(n).join(', ') || '(pick)'} not in the scene`;
        case 'keywords': return `story mentions ${t.words || '(words)'}`;
        case 'rel': return `${n(t.a) || 'A'} → ${n(t.b) || 'B'}: ${t.field} ${t.op}${['changes'].includes(t.op) ? '' : ' ' + t.value}`;
        case 'knows': return `${n(t.a) || 'someone'} learns something${t.b ? ' about ' + n(t.b) : ''}${t.words ? ' (' + t.words + ')' : ''}`;
        case 'network': return `${n(t.a) || 'someone'} ${t.change === 'member' ? 'is in' : t.change === 'leaves' ? 'leaves' : 'joins'} ${n(t.net) || 'a network'}`;
        case 'fired': return `after “${n(t.id) || 'an automation'}” fires`;
        case 'flag': return `flag ${t.not ? 'not ' : ''}set: ${t.flag || '?'}`;
        case 'quest': return `quest ${n(t.quest) || '?'} reaches stage ${t.stage}`;
        case 'phone': {
            const what = typeof t.what === 'string' ? t.what.trim() : '';
            const actLabel = what
                ? (Object.prototype.hasOwnProperty.call(PHONE_ACT_LABELS, what) ? PHONE_ACT_LABELS[what] : what)
                : 'does something on a phone';
            const details = [];
            if (t.number) details.push(String(t.number));
            if (t.target) details.push(String(t.target));
            if (t.hotlineId && String(t.hotlineId) !== String(t.target || '')) details.push(`hotline: ${t.hotlineId}`);
            if (t.status) details.push(`status: ${t.status}`);
            if (t.op) details.push(`op: ${t.op}`);
            const extra = details.length ? ` (${details.join(', ')})` : '';
            return `${n(t.who) || 'anyone'} ${actLabel}${t.to ? ' to ' + n(t.to) : ''}${t.app ? ' in ' + t.app : ''}${extra}`;
        }
    }
    return L[t.type] || t.type;
}

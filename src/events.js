// Events: rules that fire phone happenings (alerts, news, searches, group chatter, DMs) when their timing and
// conditions are met and a chance roll passes. Pure logic here; the wiring and the AI call live in index.js.

export const EVENT_TYPES = [['character', '👤 Character'], ['location', '📍 Location'], ['weather', '🌧 Weather'], ['time', '🕰 Time'], ['world', '🌍 World'], ['social', '📣 Social'], ['random', '🎲 Random']];
export const EVENT_OUTPUTS = [['alert', 'Alerts / push'], ['news', 'News article'], ['search', 'Search history'], ['social', 'Social posts'], ['group', 'Group chat commentary'], ['dm', 'Private DMs'], ['call', 'Missed calls / voicemail'], ['app', 'App updates']];
/** Where an event's picture goes (v4.31). */
export const EVENT_PLACES = [['ai', 'Wherever fits (AI picks)'], ['news', 'News article image'], ['social', 'Social post'], ['dm', 'Chat image (private text)'], ['group', 'Group chat image'], ['forum', 'Forum post media'], ['mail', 'Email attachment']];
export const EVENT_MODES = [['approve', 'Activate with approval'], ['surprise', 'Surprise me (silent)'], ['suggest', 'Suggest only (Plot app)']];
export const TIMING_KINDS = [['none', 'Whenever conditions are met'], ['timeOfDay', 'Time of day (any day)'], ['date', 'Specific day or date'], ['every', 'Every N…'], ['random', 'Random (no conditions)']];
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
    return ev;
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

const toMin = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
export const storyMinutes = clock => (clock && clock.day ? (clock.day - 1) * 1440 + (toMin(clock.time) || 0) : null);
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTHS_FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** "a, b, /re+gex/i" -> matcher; mode any|all */
export function matchKeywords(list, text, mode = 'any') {
    const items = String(list || '').split(/,(?![^/]*\/[a-z]*$)/).map(x => x.trim()).filter(Boolean);
    if (!items.length) return true;
    const hay = String(text || '');
    const test = k => {
        const re = /^\/(.+)\/([a-z]*)$/.exec(k);
        if (re) { try { return new RegExp(re[1], re[2].includes('i') ? re[2] : re[2] + 'i').test(hay); } catch (e) { return false; } }
        return new RegExp('(?<![\\w])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '(?![\\w])', 'i').test(hay);
    };
    return mode === 'all' ? items.every(test) : items.some(test);
}

/** Does a date spec ("Day 3", "2026-11-22", "11-22", "Nov 22", "Feb 14") match the clock or the story text? */
export function dateMatches(when, clock, text) {
    const w = String(when || '').trim(); if (!w) return false;
    const dm = /^day\s*(\d+)$/i.exec(w); if (dm) return clock && clock.day === +dm[1];
    let mo = null, d = null, y = null;
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(w); if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    if (!m && (m = /^(\d{1,2})-(\d{1,2})$/.exec(w))) { mo = +m[1]; d = +m[2]; }
    if (!mo && (m = /^([a-z]+)\.?\s+(\d{1,2})(?:,?\s*(\d{4}))?$/i.exec(w))) { const i = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); if (i >= 0) { mo = i + 1; d = +m[2]; y = m[3] ? +m[3] : null; } }
    if (!mo) return false;
    if (clock && clock.date) { const c = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clock.date); if (c) return +c[2] === mo && +c[3] === d && (!y || +c[1] === y); }
    // no calendar date known: look for the date in the story text ("February 14", "Feb 14th", "14th of February", "2/14")
    const mn = `(?:${MONTHS_FULL[mo - 1]}|${MONTHS[mo - 1]}\\.?)`;
    const re = new RegExp(`\\b(?:${mn}\\s+${d}(?:st|nd|rd|th)?\\b|${d}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${mn}\\b|\\b${mo}/${d}\\b)`, 'i');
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
    if (t.kind === 'random') {
        if (st.nextDue == null) return { due: false, why: 'arming', arm: true };
        return env.turn >= st.nextDue ? { due: true, sure: true } : { due: false, why: `due in ${st.nextDue - env.turn} turns` };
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
        if (u === 'turns' && st.lastTurn != null && env.turn - st.lastTurn < n) return { due: false, why: 'interval' };
        if ((u === 'storyDays' || u === 'storyHours') && st.lastStoryMin != null) {
            const nowMin = storyMinutes(env.clock); if (nowMin == null) return { due: false, why: 'story time unknown' };
            if (nowMin - st.lastStoryMin < n * (u === 'storyDays' ? 1440 : 60)) return { due: false, why: 'interval' };
        }
        if ((u === 'realDays' || u === 'realHours') && st.lastAt != null && env.now - st.lastAt < n * (u === 'realDays' ? 864e5 : 36e5)) return { due: false, why: 'interval' };
    }
    if (env.perDay && env.firedToday >= env.perDay && t.kind !== 'random') return { due: false, why: 'daily cap' };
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
    return ok ? { due: true } : { due: false, why: 'conditions not met' };
}

/** Chance roll; a miss raises the next chance by chanceStep. */
export function roll(ev, rnd = Math.random) {
    const p = Math.min(100, (Number(ev.chance) || 0) + (ev.state.bonus || 0));
    const hit = rnd() * 100 < p;
    ev.state.bonus = hit ? 0 : (ev.state.bonus || 0) + (Number(ev.chanceStep) || 0);
    return hit;
}
export function armRandom(ev, turn, rnd = Math.random) {
    const a = Math.max(1, Number(ev.timing.randMin) || 1), b = Math.max(a, Number(ev.timing.randMax) || a);
    ev.state.nextDue = turn + a + Math.floor(rnd() * (b - a + 1));
}
/** Bookkeeping after an event fires. Returns the flags it sets. */
export function afterFire(ev, env) {
    ev.runs = (ev.runs || 0) + 1;
    Object.assign(ev.state, { lastTurn: env.turn, lastAt: env.now, lastStoryMin: storyMinutes(env.clock), lastStoryDay: env.clock ? env.clock.day : null, bonus: 0, delayedUntil: null, armedTurn: null });
    if (ev.escalate) ev.state.level = (ev.state.level || 0) + 1;
    if (ev.timing.kind === 'random') { ev.state.nextDue = null; }
    if (!ev.recurring || (ev.maxRuns && ev.runs >= ev.maxRuns)) ev.enabled = false;
    return ['fired:' + ev.id, ...String(ev.conditions.sets || '').split(',').map(x => x.trim()).filter(Boolean)];
}

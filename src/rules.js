// Rules (v4.10): IF … THEN … HOW OFTEN. A general way to say when, how and how often profiles, networks and apps
// show up in shared spaces, plus content that belongs to no character (ads, system alerts, app updates).
// Pure logic here; the actions run in index.js.
import { matchKeywords, dateMatches, storyMinutes, triggersHold } from './events.js';

export const RULE_ACTIONS = [
    ['group', '👥 Join or start a group chat message', true],
    ['social', '📸 Post or comment in a social app', true],
    ['outreach', '📤 Send outreach (uses the profile\'s channels)', true],
    ['react', '💬 React to the latest texts or posts', true],
    ['content', '📰 Non-character content (ads, system alerts, app updates, trending)', true],
    ['photo', '📷 Share a photo (a picture you pick)', true],
    ['event', '📣 Fire an event', true],
    ['notify', '🔔 Show a notification (no AI call)', false],
    ['alert', '🚨 Broadcast alert (no AI call)', false],
    ['flag', '🚩 Set or clear a flag (no AI call)', false],
];
/** Whether executing this rule's THEN action can trigger a phone AI call. */
export function ruleUsesAi(r) {
    const t = (r && r.then) || {};
    if (!t.action || t.action === 'flag' || t.action === 'notify' || t.action === 'alert') return false;
    if (t.action === 'photo' && t.where === 'roll') return false;
    return true;
}
export const PHOTO_WHERE = [['dm', '💬 Direct message', 'by DM'], ['group', '👥 Group chat', 'in a group chat'], ['social', '📸 Social post', 'as a social post'], ['news', '📰 News article', 'in the news'], ['email', '✉️ Email', 'by email'], ['roll', '📷 Camera roll only (taken, not sent)', 'to their camera roll']];
export const OFTEN_MODES = [['always', 'Every time the conditions hold'], ['once', 'Once'], ['everyN', 'At most every N turns'], ['perDay', 'At most N per story day']];
export const SCOPES = [['chat', 'This whole chat'], ['profile', 'A profile'], ['network', 'A network'], ['app', 'An app']];
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export function newRule(p = {}) {
    const r = Object.assign({
        id: 'ru' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: 'New rule', enabled: true, mode: '',
        scope: { kind: 'chat', id: '' },
        when: { keywords: '', keywordMode: 'any', present: [], presentMode: 'any', network: '', kind: '', timeFrom: '', timeTo: '', weekdays: [], date: '', location: '', weather: '', flag: '', notFlag: '', quest: '', event: '', app: '', chance: 100 },
        then: { action: 'group', who: 'scope', whoIds: [], group: '', eventId: '', flag: '', unset: false, app: 'Phone', text: '', prompt: '', photo: '', photoLabel: '', where: 'dm', sendTo: [], sendToNet: '', never: [], neverNet: '', alertKind: 'wea', alertSeverity: 'warning', alertTitle: '', alertIssuer: '', alertArea: '', alertShowOnLock: true, alertPinned: false, alertSound: true, alertExpiresMin: null },
        often: { mode: 'everyN', n: 4 },
        state: { runs: 0, lastTurn: null, day: null, today: 0, delayedUntil: null }, created: Date.now(),
    }, JSON.parse(JSON.stringify(p)));
    const d = newRule.blank();
    r.when = Object.assign(d.when, r.when || {}); r.then = Object.assign(d.then, r.then || {}); r.often = Object.assign(d.often, r.often || {});
    r.scope = Object.assign({ kind: 'chat', id: '' }, r.scope || {}); r.state = Object.assign({ runs: 0, lastTurn: null, day: null, today: 0, delayedUntil: null }, r.state || {});
    return r;
}
newRule.blank = () => ({
    when: { keywords: '', keywordMode: 'any', present: [], presentMode: 'any', network: '', kind: '', timeFrom: '', timeTo: '', weekdays: [], date: '', location: '', weather: '', flag: '', notFlag: '', quest: '', event: '', app: '', chance: 100 },
    then: { action: 'group', who: 'scope', whoIds: [], group: '', eventId: '', flag: '', unset: false, app: 'Phone', text: '', prompt: '', photo: '', photoLabel: '', where: 'dm', sendTo: [], sendToNet: '', never: [], neverNet: '', alertKind: 'wea', alertSeverity: 'warning', alertTitle: '', alertIssuer: '', alertArea: '', alertShowOnLock: true, alertPinned: false, alertSound: true, alertExpiresMin: null },
    often: { mode: 'everyN', n: 4 },
});

const toMin = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };

/** Profiles the rule is about (scope): ids. */
export function scopeIds(r, cast) {
    const s = r.scope || {};
    if (s.kind === 'profile') return cast[s.id] ? [s.id] : [];
    if (s.kind === 'network') return Object.values(cast).filter(c => c.networks && c.networks[s.id]).map(c => c.id);
    return [];
}

/**
 * Do the conditions hold now? env = { turn, clock, text, sceneAll, sceneTop, flags:Set, activeQuests:Set, firedEvents:Set, location, weatherTags, app, cast }
 * Returns { ok, why }.
 */
const UTC_WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export function ruleHolds(r, env) {
    if (!r.enabled) return { ok: false, why: 'off' };
    const w = r.when || {}; const st = r.state || {};
    if (st.delayedUntil != null && env.turn < st.delayedUntil) return { ok: false, why: 'delayed' };
    // how often (strictly read-only; markRule updates state after a successful run)
    const day = env.clock && env.clock.day != null ? env.clock.day : 'real-' + new Date().toDateString();
    const today = st.day === day ? (st.today || 0) : 0;
    const o = r.often || {};
    if (o.mode === 'once' && (st.runs || 0) > 0) return { ok: false, why: 'already ran once' };
    if (o.mode === 'everyN' && st.lastTurn != null && env.turn - st.lastTurn < Math.max(1, Number(o.n) || 1)) return { ok: false, why: 'waiting between runs' };
    if (o.mode === 'perDay' && today >= Math.max(1, Number(o.n) || 1)) return { ok: false, why: 'daily limit reached' };
    if (o.mode === 'perDay' && st.lastTurn != null) {
        const isAppAi = !!(r.source && typeof r.source === 'object' && (r.source.appId || r.source.app) && ruleUsesAi(r));
        const minGap = Math.max(Number(o.minTurns) > 1 ? Math.round(Number(o.minTurns)) : 0, isAppAi ? 2 : 0);
        if (minGap > 1 && env.turn - st.lastTurn < minGap) return { ok: false, why: 'waiting between runs' };
    }
    if (st.lastTurn === env.turn) return { ok: false, why: 'already ran this turn' };
    // conditions
    if (w.keywords && !matchKeywords(w.keywords, env.text, w.keywordMode)) return { ok: false, why: 'keywords not in the scene' };
    if ((w.present || []).length) {
        const pool = new Set(env.sceneAll || []);
        const hit = w.presentMode === 'all' ? w.present.every(id => pool.has(id)) : w.present.some(id => pool.has(id));
        if (!hit) return { ok: false, why: 'the right people are not in the scene' };
    }
    if (w.network) { const any = (env.sceneAll || []).some(id => env.cast[id] && env.cast[id].networks && env.cast[id].networks[w.network]); if (!any) return { ok: false, why: 'no network member in the scene' }; }
    if (w.kind) { const any = (env.sceneAll || []).some(id => env.cast[id] && (env.cast[id].kind || 'character') === w.kind); if (!any) return { ok: false, why: `no ${w.kind} in the scene` }; }
    if (w.timeFrom && w.timeTo) {
        const now = toMin(env.clock && env.clock.time), a = toMin(w.timeFrom), b = toMin(w.timeTo);
        if (now == null) return { ok: false, why: 'story time unknown' };
        const inside = a <= b ? now >= a && now <= b : now >= a || now <= b; if (!inside) return { ok: false, why: 'outside the time window' };
    }
    if ((w.weekdays || []).length) {
        let wd = null;
        const iso = env.clock && typeof env.clock.date === 'string' ? env.clock.date.trim() : '';
        if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
            const dt = new Date(iso + 'T12:00:00Z');
            if (!Number.isNaN(dt.getTime())) wd = UTC_WEEKDAYS[dt.getUTCDay()];
        }
        if (!wd) {
            const sm = storyMinutes(env.clock);
            wd = sm == null ? null : WEEKDAYS[(Math.floor(sm / 1440) + (Number(env.startWeekday) || 0)) % 7];
        }
        if (!wd || !w.weekdays.includes(wd)) return { ok: false, why: 'not the right weekday' };
    }
    if (w.date && !dateMatches(w.date, env.clock, env.text)) return { ok: false, why: 'not the date' };
    if (w.location && !matchKeywords(w.location, (env.location || '') + '\n' + env.text, 'any')) return { ok: false, why: 'not the location' };
    if (w.weather && !matchKeywords(w.weather, (env.weatherTags || []).join(' ') + '\n' + env.text, 'any')) return { ok: false, why: 'not the weather' };
    if (w.flag && !env.flags.has(w.flag)) return { ok: false, why: `flag "${w.flag}" not set` };
    if (w.notFlag && env.flags.has(w.notFlag)) return { ok: false, why: `flag "${w.notFlag}" is set` };
    if (w.quest && !env.activeQuests.has(w.quest)) return { ok: false, why: 'quest not active' };
    if (w.event && !env.firedEvents.has(w.event)) return { ok: false, why: 'event has not fired' };
    if (w.app && w.app !== (env.app || '')) return { ok: false, why: env.app ? 'different app open' : 'app not open' };
    if (r.scope && r.scope.kind === 'app' && r.scope.id && env.disabledApps && env.disabledApps.has(r.scope.id)) return { ok: false, why: 'app is disabled' };
    if ((r.triggers || []).length && !triggersHold(r.triggers, r.trigMatch, env, st)) return { ok: false, why: 'triggers not met' };
    return { ok: true, why: '' };
}
export function markRule(r, env) {
    const st = r.state || (r.state = { runs: 0, lastTurn: null, day: null, today: 0, delayedUntil: null });
    const day = env.clock && env.clock.day != null ? env.clock.day : 'real-' + new Date().toDateString();
    if (st.day !== day) { st.day = day; st.today = 0; }
    st.runs = (st.runs || 0) + 1; st.lastTurn = env.turn; st.today = (st.today || 0) + 1; st.lastAt = Date.now(); st.delayedUntil = null;
}

/** One readable line: "IF … THEN … (how often)". */
export function ruleSummary(r, names = {}) {
    const w = r.when || {}, t = r.then || {}; const n = id => names[id] || id; const bits = [];
    if (w.keywords) bits.push(`the scene mentions ${w.keywords}`);
    if ((w.present || []).length) bits.push(`${w.present.map(n).join(w.presentMode === 'all' ? ' and ' : ' or ')} ${w.present.length > 1 && w.presentMode === 'all' ? 'are' : 'is'} in the scene`);
    if (w.network) bits.push(`a ${n(w.network)} member is in the scene`);
    if (w.kind) bits.push(`an ${w.kind} is in the scene`);
    if (w.timeFrom && w.timeTo) bits.push(`it's ${w.timeFrom}–${w.timeTo}`);
    if ((w.weekdays || []).length) bits.push(`on ${w.weekdays.join('/')}`);
    if (w.date) bits.push(`on ${w.date}`);
    if (w.location) bits.push(`at ${w.location}`);
    if (w.weather) bits.push(`weather: ${w.weather}`);
    if (w.flag) bits.push(`flag ${w.flag}`);
    if (w.notFlag) bits.push(`not flag ${w.notFlag}`);
    if (w.quest) bits.push('a quest is active');
    if (w.event) bits.push('after an event');
    if (Number(w.chance) < 100) bits.push(`${w.chance}% chance`);
    if (t.action === 'photo') {
        const sender = t.who === 'picked' ? (t.whoIds || []).map(n).join(', ') || 'someone' : t.who === 'scene' ? 'someone in the scene' : 'its owner';
        const to = [...(t.sendTo || []).map(n), ...(t.sendToNet ? [n(t.sendToNet)] : [])].join(', ') || 'the main character';
        const where = PHOTO_WHERE.find(x => x[0] === t.where); const nv = [...(t.never || []).map(n), ...(t.neverNet ? [n(t.neverNet)] : [])];
        const often = { always: 'every time', once: 'once', everyN: `at most every ${r.often.n} turns`, perDay: `at most ${r.often.n}× a day` }[r.often.mode] || '';
        return `IF ${bits.join(', ') || 'any turn'} THEN ${sender} shares “${t.photoLabel || 'a photo'}” ${where ? where[2] : ''}${['dm', 'group', 'email'].includes(t.where) ? ' to ' + to : ''}${nv.length ? ' · never ' + nv.join(', ') : ''} · ${often}`;
    }
    const act = (RULE_ACTIONS.find(a => a[0] === t.action) || [, t.action])[1].replace(/^\S+\s/, '').replace(/\s*\(.*\)$/, '').toLowerCase();
    const who = t.who === 'scope' ? (r.scope.kind === 'chat' ? 'someone fitting' : n(r.scope.id)) : t.who === 'scene' ? 'someone in the scene' : (t.whoIds || []).map(n).join(', ') || 'someone';
    const often = { always: 'every time', once: 'once', everyN: `at most every ${r.often.n} turns`, perDay: `at most ${r.often.n}× a day` }[r.often.mode] || '';
    return `IF ${bits.join(', ') || 'any turn'} THEN ${['flag', 'notify', 'alert', 'event', 'content'].includes(t.action) ? '' : who + ': '}${act}${t.action === 'alert' && t.alertTitle ? ` “${t.alertTitle}”` : ''}${t.group ? ` in “${t.group}”` : ''} · ${often}`;
}

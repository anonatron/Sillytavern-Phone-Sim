// Profiles (v4.9): every person or thing in the phone world is a profile with a kind, network memberships,
// activity levels and optional outreach rules. Pure logic here; the AI calls and wiring live in index.js.
import { contrastInk } from './ui-helpers.js';
import { normalizeNarrativeProfile, NARRATIVE_FIELDS, NARRATIVE_FIELD_KEYS } from './narrative-handoff.js';

export const KINDS = [
    ['character', '👤 Character', 'A main or recurring person with their own phone.'],
    ['npc', '🧍 NPC', 'A minor person. May have a phone; usually just texts, posts or comments.'],
    ['entity', '🏢 Entity', 'A business, guild, agency, brand, bot or group account. No phone screen, but it can text, email, post and send newsletters.'],
    ['mystery', '🎭 Mystery', 'An unknown sender or hidden agent. Who they really are can be decided by you or develop over time, and they can be linked as an alter ego to another profile once known.'],
];
/** v4.38: how much a mystery sender lets slip. */
export const HINT_LEVELS = [
    ['none', 'No hints', 'Nothing points to who they are.'],
    ['faint', 'Faint', 'Very rarely, one tiny detail that only makes sense in hindsight.'],
    ['subtle', 'Subtle', 'Now and then one small indirect detail (a habit, a word choice, timing, something they should not know) that fits the truth but never gives it away.'],
    ['noticeable', 'Noticeable', 'Regular small clues a careful reader could connect, still never a direct reveal.'],
    ['closing', 'Closing in', 'Clues are strong enough that a reveal could come soon; they may slip once, but never confirm it.'],
];
export function defaultMystery() {
    return { linkedTo: '', revealed: false, decide: 'ai', truth: '', motive: '', endgame: '', knows: '', voice: '', hints: 'subtle', clues: '', hideFromMe: false, developEvery: 8, sent: 0, log: [] };
}
export const NETWORK_TYPES = ['family', 'friends', 'guild', 'team', 'school', 'company', 'agency', 'club', 'fandom', 'neighbourhood', 'online', 'other'];
export const CHANNELS = [['text', '💬 Texts'], ['group', '👥 Group chats'], ['email', '✉️ Email'], ['newsletter', '📨 Newsletter'], ['social', '📸 Social posts'], ['call', '📞 Calls'], ['alert', '🔔 App alerts'], ['forum', '🗨️ Forum posts'], ['news', '📰 News articles'], ['appupdate', '📲 App updates']];
/** v4.37: what an entity is, with the channels and voice that suit it. */
export const ENTITY_TYPES = [
    ['admin', '🛡️ Admin / system', ['alert', 'email'], 'Official notices, warnings, account or policy messages. Formal, terse, no personality.'],
    ['news', '📰 News outlet', ['news', 'social'], 'Reports on the world: headlines, articles, breaking updates. Neutral press voice.'],
    ['forum', '🗨️ Forum / community', ['forum', 'social'], 'Threads, rumours, hot takes and replies from a community board.'],
    ['app', '📲 App / developer', ['appupdate', 'alert'], 'Updates its app: new content, changelogs, push notifications.'],
    ['service', '🔧 Service', ['text', 'email', 'alert'], 'Reminders, confirmations, deliveries, appointments.'],
    ['business', '🏪 Business / brand', ['social', 'newsletter', 'email'], 'Offers, announcements, promotions.'],
    ['org', '🏛️ Organisation / guild', ['group', 'email', 'newsletter'], 'Briefings, assignments, internal memos to members.'],
    ['bot', '🤖 Bot / automated', ['text', 'alert'], 'Automated messages with a fixed format.'],
    ['other', '✳️ Other', ['text'], ''],
];
export const PUBLIC_CHANNELS = new Set(['social', 'forum', 'news', 'appupdate']);
export const TARGET_MODES = [['networks', 'Members of its networks'], ['pov', 'The POV character'], ['scene', 'Whoever is in the scene'], ['picked', 'People I pick']];

/** v4.65: a Background NPC is an NPC (kind 'npc') flagged background: a face in the crowd. It only appears in public spaces,
 *  as a recurring voice the World voice can speak through; no phone screen, memories, psychology, off-screen life or narrator direction. */
export const BG_NPC = ['bgnpc', '🫥 Background NPC', 'A face in the crowd: a recurring public voice (a reporter handle, a regular poster, a guild clerk). Appears only in public spaces, where the World voice can speak as them. No phone screen, memories or narrator direction.'];
export const isBackgroundNpc = c => !!(c && c.kind === 'npc' && c.background === true);
/** The Kind menu: KINDS with Background NPC after NPC. */
export const KIND_CHOICES = [...KINDS.slice(0, 2), BG_NPC, ...KINDS.slice(2)];
/** Set a profile's kind from a Kind menu value (handles 'bgnpc'). */
export function setKindChoice(c, v) {
    if (!c) return;
    if (v === 'bgnpc') { c.kind = 'npc'; c.background = true; c.hasPhone = false; if (c.memories) c.memories.on = false; c.offLifeOff = true; return; }
    delete c.background; c.kind = v;
}
export const kindChoiceOf = c => (isBackgroundNpc(c) ? 'bgnpc' : kindOf(c));
export const kindOf = c => (c && KINDS.some(k => k[0] === c.kind) ? c.kind : 'character');
export const kindIcon = c => (isBackgroundNpc(c) ? '🫥' : ({ character: '👤', npc: '🧍', entity: '🏢', mystery: '🎭' })[kindOf(c)]);

export function defaultOutreach() {
    return {
        enabled: false, chance: 20, cooldownTurns: 4, perDay: 2, quietFrom: '23:00', quietTo: '07:00',
        channels: ['text'], target: 'networks', nets: [], picked: [], prompt: '',
        requireKeywords: '', requireFlag: '', requireQuest: '', requireEvent: '', mode: '',
        schedule: 'chance', every: 6, images: false, tokens: 0, app: '',
        state: { lastTurn: null, day: null, today: 0, runs: 0 },
    };
}
export function defaultActivity() { return { groups: 50, social: 50, reacts: 50 }; }

/** Fill in missing profile fields after load (older memory files). */
export function normalizeProfile(c) {
    if (!c) return c;
    if (!c.kind) c.kind = 'character';
    if (!c.networks || typeof c.networks !== 'object' || Array.isArray(c.networks)) c.networks = {};
    if (c.outreach) { c.outreach = Object.assign(defaultOutreach(), c.outreach); c.outreach.state = Object.assign(defaultOutreach().state, c.outreach.state || {}); }
    if (c.activity) c.activity = Object.assign(defaultActivity(), c.activity);
    if (c.kind === 'mystery') c.mystery = Object.assign(defaultMystery(), c.mystery || {});
    if (Object.prototype.hasOwnProperty.call(c, 'narrative') && c.narrative !== undefined) {
        if (c.kind === 'entity') {
            delete c.narrative;
        } else {
            const nn = normalizeNarrativeProfile(c.narrative);
            if (nn) c.narrative = nn;
            else delete c.narrative;
        }
    }
    return c;
}

export function newNetwork(p = {}) {
    const id = slugify(p.id || p.name || 'network');
    return Object.assign({ id, name: p.name || id, type: 'other', about: '', color: '#8b5cf6', group: '' }, p, { id });
}
export const slugify = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** ids of cast members in a network */
export function networkMembers(cast, netId) {
    return Object.values(cast || {}).filter(c => c.networks && c.networks[netId]).map(c => c.id);
}
/** People who share a network with this profile: [{ id, nets:[netId] }] */
export function sharedNetworks(cast, id) {
    const me = cast[id]; if (!me) return [];
    const mine = Object.keys(me.networks || {}); const out = [];
    for (const c of Object.values(cast)) {
        if (c.id === id) continue;
        const nets = mine.filter(n => c.networks && c.networks[n]);
        if (nets.length) out.push({ id: c.id, nets });
    }
    return out;
}

/** One line per network for the phone AI. */
export function networksSheet(networks, cast, only = null) {
    const keep = only ? new Set(only) : null;
    return (networks || []).filter(n => !keep || Object.values(cast || {}).some(c => keep.has(c.id) && c.networks && c.networks[n.id])).map(n => {
        const mem = Object.values(cast || {}).filter(c => c.networks && c.networks[n.id] && (!keep || keep.has(c.id))).map(c => `${c.id}${c.networks[n.id].role ? ' (' + c.networks[n.id].role + ')' : ''}`);
        return `- ${n.id}: ${n.name} [${n.type}]${n.about ? ' – ' + n.about : ''}${mem.length ? ' · members: ' + mem.join(', ') : ''}`;
    }).join('\n');
}

const toMin = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
/** Is the story clock inside [from, to) (wraps past midnight)? */
export function inQuiet(o, clock) {
    const now = toMin(clock && clock.time), a = toMin(o.quietFrom), b = toMin(o.quietTo);
    if (now == null || a == null || b == null || a === b) return false;
    return a < b ? now >= a && now < b : now >= a || now < b;
}

/**
 * Should this profile reach out this turn? env = { turn, clock, text, flags:Set, activeQuests:Set, firedEvents:Set }
 * Returns { due, why } (why explains a no, for the UI's "test" button).
 */
export function outreachDue(c, env, matchKeywords) {
    const o = c && c.outreach; if (!o || !o.enabled) return { due: false, why: 'off' };
    const st = o.state || defaultOutreach().state;
    if (st.delayedUntil != null && env.turn < st.delayedUntil) return { due: false, why: 'delayed' };
    const day = env.clock && env.clock.day != null ? env.clock.day : 'real-' + new Date().toDateString();
    const today = st.day === day ? (st.today || 0) : 0;
    if (Number(o.perDay) > 0 && today >= Number(o.perDay)) return { due: false, why: 'daily limit reached' };
    if (o.schedule === 'every') { const n = Math.max(1, Number(o.every) || 6); if (st.lastTurn != null && env.turn - st.lastTurn < n) return { due: false, why: `next in ${n - (env.turn - st.lastTurn)} turn${n - (env.turn - st.lastTurn) === 1 ? '' : 's'}` }; }
    else if (st.lastTurn != null && env.turn - st.lastTurn < (Number(o.cooldownTurns) || 0)) return { due: false, why: 'cooling down' };
    if (inQuiet(o, env.clock)) return { due: false, why: 'quiet hours' };
    if (o.requireKeywords && !matchKeywords(o.requireKeywords, env.text, 'any')) return { due: false, why: 'keywords not in the scene' };
    if (o.requireFlag && !env.flags.has(o.requireFlag)) return { due: false, why: `flag "${o.requireFlag}" not set` };
    if (o.requireQuest && !env.activeQuests.has(o.requireQuest)) return { due: false, why: 'linked quest not active' };
    if (o.requireEvent && !env.firedEvents.has(o.requireEvent)) return { due: false, why: 'linked event has not fired' };
    return { due: true, why: '' };
}
export function markOutreach(c, env) {
    const st = c.outreach.state || (c.outreach.state = defaultOutreach().state);
    const day = env.clock && env.clock.day != null ? env.clock.day : 'real-' + new Date().toDateString();
    if (st.day !== day) { st.day = day; st.today = 0; }
    st.lastTurn = env.turn; st.today = (st.today || 0) + 1; st.runs = (st.runs || 0) + 1; st.lastAt = Date.now(); st.delayedUntil = null;
}

/** Who an outreach goes to. */
export function outreachTargets(c, cast, { pov, scene }) {
    const o = c.outreach; let ids = [];
    if (o.target === 'pov') ids = [pov];
    else if (o.target === 'scene') ids = scene || [];
    else if (o.target === 'picked') ids = o.picked || [];
    else {
        const nets = (o.nets && o.nets.length ? o.nets : Object.keys(c.networks || {}));
        ids = Object.values(cast).filter(x => x.id !== c.id && nets.some(n => x.networks && x.networks[n])).map(x => x.id);
    }
    // only people who have a phone can receive anything; a mystery profile never texts its own alter ego
    const selfLink = kindOf(c) === 'mystery' && c.mystery && c.mystery.linkedTo ? c.mystery.linkedTo : '';
    return [...new Set(ids)].filter(id => id && id !== c.id && id !== selfLink && cast[id] && cast[id].hasPhone !== false && !['entity', 'mystery'].includes(kindOf(cast[id])));
}

/** Short activity hint for the cast sheet. */
export function activityHint(c) {
    const a = c.activity; if (!a) return '';
    const lvl = v => (v >= 80 ? 'very active' : v >= 55 ? 'active' : v >= 30 ? 'occasional' : v > 0 ? 'rare' : 'never');
    return `group chats: ${lvl(a.groups)}, social: ${lvl(a.social)}, reactions: ${lvl(a.reacts)}`;
}

/** Fields the AI can fill per profile (key, label, kind of value) */
export const FILL_FIELDS = [
    ['name', 'Name'], ['handle', 'Chat handle'], ['aliases', 'Other names'], ['kind', 'Kind'], ['bio', 'Who they are'], ['texting', 'Txt Voice (how they text)'],
    ['look', 'Look (for pictures)'], ['emoji', 'Icon emoji'], ['rel', 'Relationships (what each person is to them)'], ['num', 'Has their number'], ['nick', 'Saved in their phone as'], ['networks', 'Networks'],
    ['activity', 'Activity levels'], ['outreach', 'Outreach (entities and NPCs)'], ['tags', 'BunnyMo tags'], ['bubbles', 'Bubble colours'],
    ['outer', '🧠 Outer persona'], ['inner', '🧠 Inner world'], ['secrets', '🧠 Secrets'], ['beliefs', '🧠 Beliefs'],
    ['role', 'Role'], ['places', 'Hangs out at (places)'], ['area', 'Lives in / based in (area)'], ['work', 'Secure work portal'],
    ['entity', '🏢 Entity details'], ['secret', '🔒 Secret real name(s)'], ['memories', '🧠 Character memories'], ['offLifeOff', '🌒 Exclude from off-screen life'],
];
export const NARRATIVE_FILL_FIELDS = NARRATIVE_FIELDS.map(f => [f.key, f.label]);
export { NARRATIVE_FIELD_KEYS };
export const ALL_FILL_FIELDS = [...FILL_FIELDS, ...NARRATIVE_FILL_FIELDS];
export const PSYCH_FIELDS = ['outer', 'inner', 'secrets', 'beliefs'];
export const FILL_SOURCES = [['messages', 'Recent story messages (this chat)'], ['card', 'Character card'], ['lore', 'Lorebook entries about them'], ['world', 'World sheet'], ['phone', 'Phone history (their texts)'], ['tags', 'BunnyMo tags found in lore and chat']];

/** Text bubble colours: "own" = this character's sent texts, "theirs" = texts others send them (on this character's phone). */
const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
export function hexColor(v) { const m = HEX_RE.exec(String(v || '').trim()); if (!m) return ''; let h = m[1]; if (h.length === 3) h = h.split('').map(x => x + x).join(''); return '#' + h.toLowerCase(); }
const rgbaOf = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
export function paletteFrom(l, r) {
    const lh = hexColor(l) || '#5aa9ff';
    const rh = hexColor(r) || '#f070d2';
    return {
        leftBg: rgbaOf(lh, .55),
        leftBorder: lh,
        leftText: contrastInk(lh, { light: '#fafdff', dark: '#111827' }),
        rightBg: rgbaOf(rh, .6),
        rightBorder: rh,
        rightText: contrastInk(rh, { light: '#fff8fd', dark: '#111827' }),
    };
}
export function bubblesOf(c) { return c && c.colors && c.colors.leftBorder ? { own: c.colors.rightBorder, theirs: c.colors.leftBorder } : null; }

/* ---------- people & contacts (v4.18) ---------- */
export const REL_TYPES = ['close', 'friend', 'family', 'parent', 'child', 'partner', 'crush', 'ex', 'work', 'classmate', 'neighbour', 'rival', 'teacher', 'student', 'mentor', 'mentee', 'boss', 'employee', 'enemy', 'acquaintance'];
export const REL_REVERSE = Object.assign(Object.create(null), { teacher: 'student', student: 'teacher', boss: 'employee', employee: 'boss', parent: 'child', child: 'parent', mentor: 'mentee', mentee: 'mentor', guardian: 'ward', ward: 'guardian' });
/** One-sided relationship labels that must not be automatically mirrored onto the other person's profile. */
export const REL_ONE_WAY = new Set(['crush', 'enemy', 'stalker', 'admirer', 'idol', 'suspect', 'nemesis', 'threat']);
export function mirrorRel(type) {
    const t = String(type || '').trim().toLowerCase();
    if (!t) return '';
    if (Object.hasOwn(REL_REVERSE, t)) return REL_REVERSE[t];
    if (REL_ONE_WAY.has(t)) return '';
    return t;
}
/** v4.36: c.rel[other] = what other is TO c, from c's side ("Leo is Maya's teacher" = maya.rel.leo = 'teacher'). */
export const relOf = (c, other, otherProfile) => (c.rel || {})[other] || (otherProfile ? mirrorRel((otherProfile.rel || {})[c.id]) : '') || '';
/** Relationship types where people usually do NOT swap numbers (new rows start with "has their number" off). */
export const REL_NO_NUMBER = ['enemy', 'rival', 'acquaintance'];
/** Does `c` have `otherId`'s number? Explicit switch first; older profiles (before v4.18) treated every relationship and nickname as a contact. */
export function hasNumber(c, otherId) {
    if (!c || !otherId) return false;
    if (c.num && Object.prototype.hasOwnProperty.call(c.num, otherId)) return !!c.num[otherId];
    return !!((c.nick || {})[otherId] || (c.rel || {})[otherId]);
}
/** Relationship types for the pickers: built-in, then this chat's custom ones, then custom ones saved for all chats. */
export function relTypes(mem, settings) {
    return [...new Set([...REL_TYPES, ...((mem && mem.relTypes) || []), ...((settings && settings.relTypes) || [])].map(x => String(x).trim().toLowerCase()).filter(Boolean))];
}
/** One row per person this character has a relationship with, a number for, or a nickname for. */
export function peopleRows(c) {
    const ids = [...new Set([...Object.keys(c.rel || {}), ...Object.keys(c.nick || {}), ...Object.keys(c.num || {})])];
    const nets = Object.entries(c.netRel || {}).map(([nid, v]) => ({ id: 'net:' + nid, net: nid, type: (v && v.type) || '', number: !!(v && v.number), savedAs: '' }));
    return [...nets, ...ids.map(id => ({ id, type: (c.rel || {})[id] || '', number: hasNumber(c, id), savedAs: (c.nick || {})[id] || '' }))];
}
/**
 * Relationships and numbers as the phones see them: a network row ("everyone in Hero Agency: colleague, has numbers")
 * fills in every member of that network; a row for one person always wins over the network row.
 * Returns { rel, num, via } where via[id] = network id that supplied the link.
 */
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export function effectiveLinks(c, cast) {
    const rel = Object.assign({}, c.rel || {}); const num = Object.assign({}, c.num || {}); const via = {};
    const own = new Set([...Object.keys(c.rel || {}), ...Object.keys(c.num || {}), ...Object.keys(c.nick || {})]);
    for (const [nid, v] of Object.entries(c.netRel || {})) {
        if (!nid || BAD_KEYS.has(nid)) continue;
        for (const o of Object.values(cast || {})) {
            if (!o || !o.id || BAD_KEYS.has(String(o.id)) || o.id === c.id || !o.networks || !Object.hasOwn(o.networks, nid) || !o.networks[nid] || own.has(o.id) || Object.hasOwn(via, o.id)) continue;
            if (v && v.type) rel[o.id] = v.type;
            num[o.id] = !!(v && v.number); via[o.id] = nid;
        }
    }
    return { rel, num, via };
}
/** Write the rows back to rel / nick / num on the profile. */
export function setPeopleRows(c, rows) {
    c.rel = {}; c.nick = {}; c.num = {}; c.netRel = {};
    for (const r of rows || []) {
        if (!r || !r.id) continue;
        const rid = String(r.id);
        if (rid === c.id || rid === '__new' || rid.startsWith('grp:') || BAD_KEYS.has(rid)) continue;
        if (rid.startsWith('net:')) {
            const nid = rid.slice(4);
            if (!nid || BAD_KEYS.has(nid)) continue;
            c.netRel[nid] = { type: String(r.type || '').trim().toLowerCase(), number: !!r.number };
            continue;
        }
        if (r.type) c.rel[rid] = String(r.type).trim().toLowerCase();
        c.num[rid] = !!r.number;
        if (r.number && r.savedAs && String(r.savedAs).trim()) c.nick[rid] = String(r.savedAs).trim();
    }
}

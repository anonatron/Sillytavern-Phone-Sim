/**
 * Canon and conflicts (v4.28). Pure helpers: index.js does the AI calls and the lorebook writes.
 * - Source ranking: which source wins when two disagree (you can reorder it).
 * - Canon block: a short list of current facts about the people in the scene, for the narrator.
 * - Conflict candidates: cheap text matching picks the few lorebook / card / tracker texts that might
 *   disagree with a fact the story just changed, so the AI check only runs where a conflict is likely.
 */
export const SOURCES = [
    ['story', 'What happened in the story (Story updates)'],
    ['phonesim', 'Phone Sim world and profiles for this chat'],
    ['des', 'DES tracker (time, place, weather, status)'],
    ['lore', 'Lorebooks (Memory Books entries are never treated as wrong)'],
    ['card', 'Character card'],
];
export const CANON_DEFAULTS = { block: false, tokens: 250, ranking: SOURCES.map(s => s[0]), check: true, books: {}, desAuto: false };

export function canonSettings(s) {
    if (!s.canon) s.canon = JSON.parse(JSON.stringify(CANON_DEFAULTS));
    const c = s.canon; for (const [k, v] of Object.entries(CANON_DEFAULTS)) if (c[k] === undefined) c[k] = JSON.parse(JSON.stringify(v));
    const known = SOURCES.map(x => x[0]);
    const r = [...new Set([...(c.ranking || []).filter(k => known.includes(k)), ...known])]; if (JSON.stringify(r) !== JSON.stringify(c.ranking)) c.ranking = r;
    return c;
}
/** Lower number = higher rank. */
export const rankOf = (c, src) => { const i = c.ranking.indexOf(src); return i < 0 ? 99 : i; };
export const winner = (c, a, b) => rankOf(c, a) <= rankOf(c, b) ? a : b;

const tok = t => Math.ceil(String(t || '').length / 4);
const low = t => String(t || '').toLowerCase();
const STOP = new Set(['the', 'and', 'with', 'from', 'that', 'this', 'their', 'they', 'them', 'have', 'has', 'was', 'were', 'is', 'are', 'now', 'not', 'for', 'about', 'who', 'what', 'into', 'been', 'being', 'very', 'just', 'still']);
export const words = t => low(t).split(/[^a-z0-9']+/).filter(w => w.length > 3 && !STOP.has(w));

/** Topic words for a fact the watcher recorded (what a matching lorebook line would talk about). */
const REL_WORDS = { partner: ['partner', 'dating', 'boyfriend', 'girlfriend', 'married', 'wife', 'husband', 'lover', 'together', 'relationship'], ex: ['broke', 'breakup', 'dating', 'boyfriend', 'girlfriend', 'partner', 'together', 'relationship'], crush: ['crush', 'likes', 'feelings', 'love'], enemy: ['enemy', 'hates', 'rival', 'feud'], rival: ['rival', 'compete', 'rivalry'], family: ['sister', 'brother', 'mother', 'father', 'family', 'cousin', 'parent'], friend: ['friend', 'friends', 'friendship'], close: ['best', 'close', 'friend'], work: ['works', 'colleague', 'coworker', 'boss', 'team', 'partner'], boss: ['boss', 'manager', 'works'], employee: ['works', 'employee', 'boss'], teacher: ['teacher', 'mentor', 'student'], student: ['student', 'teacher', 'mentor'] };
export function topicWords(e) {
    if (e.kind === 'rel') return [...(REL_WORDS[e.value] || []), ...words(e.value), ...(e.before && e.before[0] && e.before[0].had ? REL_WORDS[e.before[0].val] || [] : [])];
    if (e.kind === 'detail') return [...words(e.value), ...({ bio: ['works', 'job', 'lives', 'role'], look: ['hair', 'eyes', 'wears', 'tall', 'scar'], kind: [], texting: [], aliases: [], emoji: [] }[e.field] || [])];
    if (e.kind === 'network') return words(e.net).concat(['member', 'joined', 'left', 'quit']);
    if (e.kind === 'know' || e.kind === 'thread') return words(e.value);
    return [];
}
/** Is this lorebook entry probably a Memory Books summary (history that stays true)? */
export function isMemoryEntry(book, e) {
    return /memory|memories|summary|recap|chronicle/i.test(String(book || '')) || /^\s*(\[?\s*(memory|summary|recap)\b)/i.test(String((e && e.comment) || '')) || !!(e && e.extensions && (e.extensions.memoryBooks || e.extensions.memory_books || e.extensions.stmb));
}
const mentions = (text, names) => { const t = ' ' + low(text).replace(/[^a-z0-9']+/g, ' ') + ' '; return names.some(n => n && n.length > 1 && t.includes(' ' + low(n).replace(/[^a-z0-9']+/g, ' ').trim() + ' ')); };

/**
 * Pairs worth one AI check: each changed fact against each text that names the same person(s) and shares a topic word.
 * facts: [{ id, text, a, b, kind, topic: [...] }], texts: [{ src: 'lore'|'card'|'des', book, uid, comment, content }]
 */
export function candidatePairs(facts, texts, namesOf, max = 6) {
    const out = [];
    for (const f of facts) {
        const na = namesOf(f.a), nb = f.b ? namesOf(f.b) : [];
        for (const t of texts) {
            if (out.length >= max) return out;
            const body = String(t.content || '');
            if (!mentions(body + ' ' + (t.comment || ''), na)) continue;
            if (nb.length && !mentions(body, nb)) continue;
            const tw = new Set(words(body)); if (f.topic.length && !f.topic.some(w => tw.has(w))) continue;
            out.push({ id: 'p' + out.length, fact: f, text: Object.assign({}, t, { excerpt: excerpt(body, [...na, ...nb]) }) });
        }
    }
    return out;
}
function excerpt(body, names) {
    const b = String(body); const i = Math.max(0, Math.min(...names.map(n => { const k = low(b).indexOf(low(n)); return k < 0 ? Infinity : k; }).concat([0]).filter(Number.isFinite)) - 200);
    return b.slice(i, i + 700);
}

/** A logged change is only canon while the profile still says the same (a later change or undo replaces it). */
function stillTrue(m, e) {
    const c = (m.cast || {})[e.a]; if (!c) return false;
    if (e.kind === 'rel') return (c.rel || {})[e.b] === e.value;
    if (e.kind === 'num') return !!((c.num || {})[e.b]) === !!e.value;
    if (e.kind === 'detail') return e.field === 'look' && c.look === e.value;
    if (e.kind === 'network') return !!((c.networks || {})[e.net]) === (e.value === 'join');
    if (e.kind === 'thread') return e.action === 'open' && (m.threads || []).some(t => t.open && t.text === e.value);
    return false;
}
/** The Canon block: current facts about the people in the scene (only what they know), trimmed to the token cap. */
export function canonBlock(m, ids, nameOf, cap = 250, w = null, describe = null) {
    const set = new Set(ids); if (set.size === 0) return '';
    const lines = [];
    const cast = m.cast || {};
    // what the story just changed comes first (it is the most likely to disagree with older notes)
    for (const e of ((w && w.log) || []).slice().reverse()) {
        if (e.how !== 'auto' && e.how !== 'you') continue;
        if (!set.has(e.a) || (e.b && !set.has(e.b))) continue;
        if (!['rel', 'detail', 'network', 'num', 'thread'].includes(e.kind) || !stillTrue(m, e)) continue;
        const t = describe ? describe(e) : ''; if (t && !lines.includes(t)) lines.push(t);
        if (lines.length >= 8) break;
    }
    for (const a of set) {
        const c = cast[a]; if (!c) continue;
        for (const [b, type] of Object.entries(c.rel || {})) if (set.has(b) && type) { const t = `${nameOf(a)} is ${type} to ${nameOf(b)}`; if (!lines.some(x => x.startsWith(`${nameOf(a)} is `) && x.endsWith(` to ${nameOf(b)}`))) lines.push(t); }
        if (c.status) lines.push(`${nameOf(a)}: ${c.status}`);
    }
    const head = '[Canon: current facts for this scene. Where lorebook entries or the card say otherwise, these are the current truth. Older history (what happened before) still stands.';
    const out = []; let used = tok(head) + 2;
    for (const l of lines) { const n = tok(l) + 1; if (used + n > cap) break; out.push('- ' + l); used += n; }
    return out.length ? head + '\n' + out.join('\n') + ']' : '';
}

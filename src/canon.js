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
const STOP = new Set(['the', 'and', 'with', 'from', 'that', 'this', 'their', 'they', 'them', 'have', 'has', 'had', 'was', 'were', 'are', 'now', 'not', 'for', 'but', 'can', 'did', 'get', 'got', 'her', 'him', 'his', 'its', 'let', 'may', 'new', 'old', 'one', 'our', 'out', 'own', 'put', 'say', 'see', 'she', 'too', 'two', 'use', 'way', 'why', 'yet', 'you', 'all', 'any', 'how', 'about', 'who', 'what', 'into', 'been', 'being', 'very', 'just', 'still']);
export const words = t => low(t).split(/[^a-z0-9']+/).filter(w => w.length >= 3 && !STOP.has(w));

/** Topic words for a fact the watcher recorded (what a matching lorebook line would talk about). */
const REL_WORDS = { partner: ['partner', 'dating', 'boyfriend', 'girlfriend', 'married', 'wife', 'husband', 'lover', 'together', 'relationship'], ex: ['broke', 'breakup', 'dating', 'boyfriend', 'girlfriend', 'partner', 'together', 'relationship'], crush: ['crush', 'likes', 'feelings', 'love'], enemy: ['enemy', 'hates', 'rival', 'feud'], rival: ['rival', 'compete', 'rivalry'], family: ['sister', 'brother', 'mother', 'father', 'family', 'cousin', 'parent'], friend: ['friend', 'friends', 'friendship'], close: ['best', 'close', 'friend'], work: ['works', 'colleague', 'coworker', 'boss', 'team', 'partner'], boss: ['boss', 'manager', 'works'], employee: ['works', 'employee', 'boss'], teacher: ['teacher', 'mentor', 'student'], student: ['student', 'teacher', 'mentor'] };
export function topicWords(e) {
    if (e.kind === 'rel') return [...(REL_WORDS[e.value] || []), ...words(e.value), ...(e.before && e.before[0] && e.before[0].had ? REL_WORDS[e.before[0].val] || [] : [])];
    if (e.kind === 'detail') return [...words(e.value), ...({ bio: ['works', 'job', 'lives', 'role'], look: ['hair', 'eyes', 'wears', 'tall', 'scar'], kind: [], texting: [], aliases: [], emoji: [] }[e.field] || [])];
    if (e.kind === 'network') return words(e.net).concat(['member', 'joined', 'left', 'quit']);
    if (e.kind === 'know' || e.kind === 'thread') return words(e.value);
    return [];
}
/** Is this lorebook entry a Memory Books summary or a Phone Sim character memory (history/perspective, never edited as a factual conflict)? */
export function isMemoryEntry(book, e) {
    const comment = String((e && e.comment) || '');
    return /memory|memories|summary|recap|chronicle/i.test(String(book || ''))
        || /^\s*(\[?\s*(memory|summary|recap)\b)/i.test(comment)
        || /^\s*(?:\d{4}-\d{2}-\d{2}|Day\s+\d+)(?:\s+\d{1,2}:\d{2})?:\s+.+\s+remembers\s+/i.test(comment)
        || !!(e && e.extensions && (e.extensions.memoryBooks || e.extensions.memory_books || e.extensions.stmb));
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
            const sp = excerptSpan(body, [...na, ...nb]);
            out.push({ id: 'p' + out.length, fact: f, text: Object.assign({}, t, { excerpt: sp.text, excerptStart: sp.start, excerptEnd: sp.end, excerptFull: sp.full }) });
        }
    }
    return out;
}
/** Return a 700-char excerpt centered near the first mentioned name, plus its span in `body` so edits never truncate longer entries. */
export function excerptSpan(body, names, size = 700) {
    const b = String(body || '');
    if (b.length <= size) return { text: b, start: 0, end: b.length, full: true };
    const lb = low(b);
    const hits = (names || []).map(n => { const q = low(n).trim(); if (!q) return Infinity; const k = lb.indexOf(q); return k < 0 ? Infinity : k; }).filter(Number.isFinite);
    const pos = hits.length ? Math.min(...hits) : 0;
    const start = Math.max(0, Math.min(pos - Math.min(200, Math.floor(size / 3)), b.length - size));
    const end = Math.min(b.length, start + size);
    return { text: b.slice(start, end), start, end, full: false };
}

/** A logged change is only canon while the profile still says the same (a later change or undo replaces it). */
function stillTrue(m, e) {
    const c = (m.cast || {})[e.a]; if (!c) return false;
    if (e.kind === 'rel') return (c.rel || {})[e.b] === e.value;
    if (e.kind === 'num') return !!((c.num || {})[e.b]) === !!e.value;
    if (e.kind === 'detail') {
        if (e.field === 'aliases') return Array.isArray(c.aliases) && c.aliases.includes(e.value);
        return ['look', 'bio', 'texting', 'kind', 'emoji'].includes(e.field) && c[e.field] === e.value;
    }
    if (e.kind === 'network') return !!((c.networks || {})[e.net]) === (e.value === 'join');
    if (e.kind === 'thread') return e.action === 'open' && (m.threads || []).some(t => t.open && t.text === e.value);
    return false;
}
/** The Canon block: current facts about the people in the scene (only what they know), trimmed to the token cap. */
export function canonBlock(m, ids, nameOf, cap = 250, w = null, describe = null, opt = {}) {
    const set = new Set(ids); if (set.size === 0) return '';
    const lines = [];
    const cast = m.cast || {};
    const pov = opt && opt.pov && cast[opt.pov] ? opt.pov : '';
    const canSee = opt && typeof opt.canSee === 'function' ? opt.canSee : null;
    const ks = opt && opt.knowers ? (opt.knowers instanceof Set ? opt.knowers : new Set(opt.knowers)) : null;
    const okKnowers = k => {
        if (!Array.isArray(k) || !k.length) return canSee ? canSee([]) : true;
        if (k.includes('__none__')) return false;
        if (canSee) return canSee(k);
        if (ks) return k.includes('public') || k.some(id => ks.has(id));
        if (pov) return k.includes('public') || k.includes(pov);
        return true;
    };
    const secretNets = new Set((m.networks || []).filter(n => n && (n.secret || n.vibe === 'secret')).map(n => n.id));
    // what the story just changed comes first (it is the most likely to disagree with older notes)
    for (const e of ((w && w.log) || []).slice().reverse()) {
        if (e.how !== 'auto' && e.how !== 'you') continue;
        if (!set.has(e.a) || (e.b && !set.has(e.b))) continue;
        if (cast[e.a] && cast[e.a].kind === 'mystery' && e.a !== pov) continue;
        if (!['rel', 'detail', 'network', 'num', 'thread'].includes(e.kind) || !stillTrue(m, e)) continue;
        if (!okKnowers(e.knowers)) continue;
        if (pov) {
            if ((e.kind === 'rel' || e.kind === 'num') && e.a !== pov) continue;
            if (e.kind === 'thread' && e.a !== pov && e.b !== pov) continue;
            if (e.kind === 'detail' && e.a !== pov && ['bio', 'texting', 'kind'].includes(e.field)) continue;
            if (e.kind === 'network' && e.a !== pov && secretNets.has(e.net || e.b || e.field || e.value)) continue;
        }
        const t = describe ? describe(e) : ''; if (t && !lines.includes(t)) lines.push(t);
        if (lines.length >= 8) break;
    }
    for (const a of set) {
        const c = cast[a]; if (!c) continue;
        if (c.kind === 'mystery' && a !== pov) continue;
        if (!pov || a === pov) {
            for (const [b, type] of Object.entries(c.rel || {})) if (set.has(b) && type) {
                const na = nameOf(a), nb = nameOf(b);
                const t = `${nb} is ${na}'s ${type}`;
                if (!lines.some(x => x.startsWith(`${nb} is ${na}'s `) || x.startsWith(`${nb} is now ${na}'s `))) lines.push(t);
            }
        }
        if (c.status) lines.push(`${nameOf(a)}: ${c.status}`);
    }
    const head = '[Canon: current facts for this scene. Where lorebook entries or the card say otherwise, these are the current truth. Older history (what happened before) still stands.';
    const out = []; let used = tok(head) + 2;
    for (const l of lines) { const n = tok(l) + 1; if (used + n > cap) break; out.push('- ' + l); used += n; }
    return out.length ? head + '\n' + out.join('\n') + ']' : '';
}

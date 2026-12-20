/**
 * Relationship web (v4.25): per-direction link state on top of c.rel / c.nick / c.num.
 *   c.feel[b]     = { trust, warmth, tension }   0..100 (what A feels toward B)
 *   c.knows[b]    = [{ text, with:[ids], mesId, day }]  what A knows about B (and who else knows it)
 *   c.lastSeen[b] = { day, place, mesId }
 *   m.threads     = [{ id, a, b, parties, knowers, locked, lockLabel, arcId, text, open, since, closed, mesId }]  unresolved threads (2+ people)
 *   c.persona     = { outer, inner }             psychology layer
 *   c.beliefs     = [{ text, about, wrong, mesId, day }]  what A believes (wrong = a misunderstanding)
 */
import { threadParties, threadVisibleTo } from './arcs.js';
export const FEELS = ['trust', 'warmth', 'tension'];
export const FEEL_STEP = 15; // the most one update can move a feeling
const clamp = n => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
export const FEEL_BASE = { trust: 50, warmth: 50, tension: 0 };

export const feelOf = (c, b) => ((c && c.feel) || {})[b] || null;
export const openThreads = (m, a, b) => (!a || !b || a === b ? [] : (m.threads || []).filter(t => {
    if (!t || !t.open) return false;
    const ps = threadParties(t);
    return ps.includes(a) && ps.includes(b);
}));
export function applyFeel(cur, delta) {
    const out = Object.assign({}, FEEL_BASE, cur || {});
    for (const k of FEELS) if (delta[k] != null && Number.isFinite(Number(delta[k]))) out[k] = clamp(out[k] + Math.max(-FEEL_STEP, Math.min(FEEL_STEP, Number(delta[k]))));
    return out;
}
const word = f => {
    if (!f) return '';
    const w = [];
    if (f.tension >= 70) w.push('tense'); else if (f.tension >= 45) w.push('strained');
    if (f.trust <= 25) w.push('distrustful'); else if (f.trust >= 80) w.push('trusting');
    if (f.warmth >= 80) w.push('fond'); else if (f.warmth <= 25) w.push('cold');
    return w.join(', ');
};
const pairScore = (m, A, B) => {
    const f = feelOf(A, B.id) || {}; let n = 0;
    if (f.tension != null) n += f.tension; if (f.warmth != null) n += Math.abs(f.warmth - 50); if (f.trust != null) n += Math.abs(f.trust - 50) / 2;
    n += openThreads(m, A.id, B.id).length * 40; if (((A.rel || {})[B.id])) n += 10;
    return n;
};

/** One line per pair (A → B) for the characters present. When opt.pov is set, only POV → B, B's outer persona, and facts shared with POV are emitted. */
export function dynamicsLines(m, ids, nameOf, opt = {}) {
    const day = (m.clock || {}).day || 0; const out = []; const shown = new Set();
    const pov = opt.pov && m.cast[opt.pov] ? opt.pov : '';
    const present = [...new Set(ids.filter(id => m.cast[id]))];
    for (const a of present) for (const b of present) {
        if (a === b) continue; const A = m.cast[a], B = m.cast[b];
        if (pov && a !== pov) {
            if (opt.knowledge !== false) {
                const shared = ((A.knows || {})[b] || []).filter(k => k && Array.isArray(k.with) && k.with.includes(pov)).slice(-2);
                const knownTh = b !== pov ? openThreads(m, a, b).filter(t => !shown.has(t.id || t) && !threadParties(t).includes(pov) && threadVisibleTo(t, pov, { present })) : [];
                knownTh.forEach(t => shown.add(t.id || t));
                const sbits = [];
                if (shared.length) sbits.push(`shared with ${nameOf(pov)}: ${shared.map(k => k.text).join('; ')}`);
                knownTh.slice(0, 2).forEach(t => {
                    const others = threadParties(t).filter(id => id !== a && id !== b).map(nameOf);
                    sbits.push(`${others.length ? `open (also with ${others.join(', ')})` : 'open'}: ${t.text}${t.since ? ` (day ${t.since})` : ''}${t.locked ? ' [keep open]' : ''}`);
                });
                if (sbits.length) out.push({ score: 15, text: `${nameOf(a)} → ${nameOf(b)}: ${sbits.join('; ')}` });
            }
            continue;
        }
        const f = feelOf(A, b); const th = openThreads(m, a, b).filter(t => !shown.has(t.id || t) && threadVisibleTo(t, pov, { present })); th.forEach(t => shown.add(t.id || t));
        const rel = (A.rel || {})[b]; const ls = (A.lastSeen || {})[b]; const kn = ((A.knows || {})[b] || []).slice(-2);
        const outer = pov && B.persona && B.persona.outer ? String(B.persona.outer).trim() : '';
        if (!f && !th.length && !kn.length && !outer) continue;
        const bits = [];
        if (rel) bits.push(`sees ${nameOf(b)} as their ${rel}`);
        if (f) bits.push(`${word(f) || 'steady'} (trust ${f.trust}, warmth ${f.warmth}, tension ${f.tension})`);
        if (outer) bits.push(`appears outwardly: ${outer}`);
        th.slice(0, 2).forEach(t => {
            const others = threadParties(t).filter(id => id !== a && id !== b).map(nameOf);
            const head = others.length ? `open (also with ${others.join(', ')})` : 'open';
            const tkn = !pov && Array.isArray(t.knowers) && t.knowers.length && !t.knowers.includes('public') ? t.knowers : null;
            const knTxt = tkn ? ` (known to: ${tkn.map(nameOf).join(', ')})` : '';
            bits.push(`${head}: ${t.text}${knTxt}${t.since ? ` (day ${t.since})` : ''}${t.locked ? ' [keep open]' : ''}`);
        });
        if (kn.length && opt.knowledge !== false) bits.push(`${nameOf(a)} knows: ${kn.map(k => k.text).join('; ')}`);
        if (ls && ls.day && day && day - ls.day >= 2) bits.push(`last together day ${ls.day}${ls.place ? ' at ' + ls.place : ''}`);
        out.push({ score: pairScore(m, A, B), text: `${nameOf(a)} → ${nameOf(b)}: ${bits.join('; ')}` });
    }
    return out.sort((x, y) => y.score - x.score);
}
/** The narrator's scene dynamics hint, cut to a token budget (≈4 chars per token). */
export function dynamicsHint(m, ids, nameOf, tokens = 150, opt = {}) {
    const lines = dynamicsLines(m, ids, nameOf, opt); if (!lines.length) return '';
    const head = '[Relationship dynamics between the characters present (background for consistency, not instructions; let it show only through behaviour, and change it only as the story earns it):\n';
    const cap = Math.max(80, Math.max(40, tokens) * 4 - head.length); const keep = []; let n = 0;
    for (const l of lines) {
        if (n + l.text.length <= cap) { keep.push(l.text); n += l.text.length + 1; }
    }
    if (!keep.length && lines.length) keep.push(lines[0].text.slice(0, Math.max(40, cap - 1)) + '…');
    if (!keep.length) return '';
    return `${head}${keep.join('\n')}]`;
}
/** Beliefs of one POV, for the narrator when the style allows (Unreliable / Omniscient). */
export function beliefsHint(m, pov, nameOf, mode) {
    const c = m.cast[pov]; const list = ((c && c.beliefs) || []).slice(-5); if (!list.length) return '';
    if (mode === 'limited') return `[${nameOf(pov)} believes: ${list.map(b => b.text).join('; ')}]`;
    return `[${nameOf(pov)} believes: ${list.map(b => b.text + (b.wrong ? ' (mistaken; keep the misunderstanding alive, never correct it in narration unless the story shows them learning it)' : '')).join('; ')}]`;
}
/** Compact current state of the links among these people, for the watcher prompt. */
export function linksSheet(m, ids, nameOf) {
    const rows = []; const shown = new Set();
    for (const a of ids) for (const b of ids) {
        if (a === b || !m.cast[a] || !m.cast[b]) continue; const A = m.cast[a]; const f = feelOf(A, b);
        const th = openThreads(m, a, b).filter(t => !shown.has(t.id || t)); th.forEach(t => shown.add(t.id || t));
        const kn = ((A.knows || {})[b] || []).slice(-3);
        if (!f && !th.length && !kn.length) continue;
        const fmtTh = t => {
            const others = threadParties(t).filter(id => id !== a && id !== b);
            const tkn = Array.isArray(t.knowers) && t.knowers.length ? t.knowers : null;
            const knTxt = tkn ? ` (known to: ${tkn.includes('__none__') ? 'nobody' : tkn.join(', ')})` : '';
            return `"${t.text}"${others.length ? ` (also with ${others.join(', ')})` : ''}${knTxt}${t.locked ? ' [locked]' : ''}`;
        };
        rows.push(`${a} → ${b}: ${f ? `trust ${f.trust}, warmth ${f.warmth}, tension ${f.tension}` : 'feelings not set'}${th.length ? `; open threads: ${th.map(fmtTh).join(', ')}` : ''}${kn.length ? `; knows: ${kn.map(k => k.text).join('; ')}` : ''}`);
    }
    const bel = ids.filter(id => m.cast[id] && (m.cast[id].beliefs || []).length).map(id => `${id} believes: ${m.cast[id].beliefs.slice(-4).map(b => b.text).join('; ')}`);
    return [...rows, ...bel].join('\n');
}
/** Pairs for the web view: [{ a, b, typeAB, typeBA, tension, open }] (one per unordered pair that has a type, feelings or a thread). */
export function webEdges(m) {
    const cast = m.cast || {}; const seen = new Set(); const out = [];
    const add = (a, b) => {
        if (!cast[a] || !cast[b] || a === b) return; const k = [a, b].sort().join('|'); if (seen.has(k)) return; seen.add(k);
        const A = cast[a], B = cast[b]; const fa = feelOf(A, b) || {}, fb = feelOf(B, a) || {};
        out.push({ a, b, typeAB: (A.rel || {})[b] || '', typeBA: (B.rel || {})[a] || '', tension: Math.max(fa.tension || 0, fb.tension || 0), open: openThreads(m, a, b).length });
    };
    for (const a of Object.keys(cast)) for (const b of new Set([...Object.keys(cast[a].rel || {}), ...Object.keys(cast[a].feel || {})])) add(a, b);
    for (const t of m.threads || []) if (t && t.open) {
        const ps = threadParties(t);
        for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) add(ps[i], ps[j]);
    }
    return out;
}
/** A colour family for a relationship type. */
export function typeFamily(t) {
    const x = String(t || '').toLowerCase();
    if (!x) return 'none';
    if (/\b(business|work|law|lab|crime|research|training)\s+partner\b|partner at/.test(x)) return 'work';
    if (/rival|enemy|nemesis|foe|\bex-(?:friend|ally|bestie|bff)s?\b|stalker|threat/.test(x)) return 'conflict';
    if (/partner|spouse|wife|husband|lover|girlfriend|boyfriend|crush|date|\bex\b(?!-)|fianc|romance/.test(x)) return 'love';
    if (/mother|father|parent|sister|brother|sibling|cousin|aunt|uncle|son|daughter|family|grand/.test(x)) return 'family';
    if (/boss|colleague|coworker|co-worker|employee|employer|client|mentor|mentee|student|teacher|team|work|agent|handler|manager|teammate/.test(x)) return 'work';
    if (/friend|best|bff|buddy|roommate|neighbo/.test(x)) return 'friend';
    return 'other';
}

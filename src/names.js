// Secret names (v4.30): a character is known by one name (their profile name, e.g. a codename or alias) while their
// real name is a secret. The secret names still find the right person internally (story text, tags, picture files),
// but they never appear in the cast lists the AIs read, and both AIs are told not to use or hint at them.
//
//   c.secret = { names: ['real name', ...], knownBy: [ids], revealed: false, knowersMayUse: false }
//
// knownBy is who knows the secret (story-wise). revealed = it is out: the names become normal other names.

import { slug } from './engine.js';

export function secretOf(c) {
    const s = c && c.secret; if (!s || s.revealed) return null;
    const names = (Array.isArray(s.names) ? s.names : String(s.names || '').split(',')).map(x => String(x).trim()).filter(Boolean);
    return names.length ? { names, knownBy: Array.isArray(s.knownBy) ? s.knownBy : [], knowersMayUse: !!s.knowersMayUse } : null;
}
/** Secret names count as other names once revealed. */
export function revealedNames(c) {
    const s = c && c.secret; if (!s || !s.revealed) return [];
    return (Array.isArray(s.names) ? s.names : String(s.names || '').split(',')).map(x => String(x).trim()).filter(Boolean);
}
const PART_STOP = new Set(['the', 'and', 'von', 'van', 'del', 'der', 'den', 'de', 'la', 'le', 'du', 'of', 'mr', 'mrs', 'ms', 'mx', 'dr', 'sir', 'lady', 'lord', 'jr', 'sr', 'ii', 'iii', 'iv']);
const escRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordTokens = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
const hasWordPhrase = (hay, phrase) => {
    const p = String(phrase || '').trim(); if (!p) return false;
    return new RegExp(`(?<![\\p{L}\\p{N}])${escRe(p).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'iu').test(hay);
};
/** Full unrevealed secret names and distinctive partial tokens (excluding words in c's public name/handle/id). */
export function secretTokens(c) {
    const sec = secretOf(c); if (!sec) return { full: [], parts: [] };
    const pub = new Set([c.id, c.name, c.handle].flatMap(wordTokens));
    const parts = new Set();
    for (const nm of sec.names) {
        const toks = wordTokens(nm);
        if (toks.length > 1) for (const t of toks) if (t.length >= 3 && !PART_STOP.has(t) && !pub.has(t)) parts.add(t);
    }
    return { full: sec.names.slice(), parts: [...parts] };
}
/** Is raw one of c's secret names (case, spaces, punctuation ignored)? */
export function isSecretName(c, raw) { const sec = secretOf(c); const n = slug(raw); return !!(sec && n && sec.names.some(x => slug(x) === n)); }
/** Does text contain one of c's unrevealed secret names (or a distinctive token of a multi-word secret name)? Returns matched term or ''. */
export function containsSecretName(c, raw, { partial = true } = {}) {
    const text = String(raw || ''); if (!text.trim()) return '';
    const { full, parts } = secretTokens(c); if (!full.length) return '';
    const n = slug(text);
    for (const nm of full) {
        if ((n && slug(nm) === n) || hasWordPhrase(text, nm)) return nm;
    }
    if (partial && parts.length) {
        const normText = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
        for (const pt of parts) if (hasWordPhrase(normText, pt)) return pt;
    }
    return '';
}
/** The cast id whose secret name this is, or ''. */
export function secretOwner(cast, raw) { const n = slug(raw); if (!n) return ''; for (const c of Object.values(cast || {})) { const sec = secretOf(c); if (sec && sec.names.some(x => slug(x) === n)) return c.id; } return ''; }
/** Keep secret names out of the shared name lists (aliases end up in AI prompts and custom apps). */
export function scrubAliases(c) {
    const sec = secretOf(c); if (!sec || !Array.isArray(c.aliases)) return false;
    const before = c.aliases.length;
    c.aliases = c.aliases.filter(a => !isSecretName(c, a) && !containsSecretName(c, a));
    return c.aliases.length !== before;
}
/** Everyone with a secret name, for notes. ids: limit to these (null = all). */
function secretPeople(m, ids) {
    const out = [];
    for (const c of Object.values((m && m.cast) || {})) { if (ids && !ids.includes(c.id)) continue; const sec = secretOf(c); if (sec) out.push({ c, sec }); }
    return out;
}
/**
 * Rule for the narrator (and the phone AI). It names the secret so the model knows which name to avoid: a lorebook or
 * the card may still use it. tellReal=false leaves the real name out and only says to use the known name.
 */
export function namesNote(m, nameOf, { ids = null, tellReal = true, phone = false, showKnowers = true } = {}) {
    const ppl = secretPeople(m, ids); if (!ppl.length) return '';
    const lines = ppl.map(({ c, sec }) => {
        const known = c.name || nameOf(c.id);
        const who = sec.knownBy.filter(id => m.cast[id]).map(nameOf);
        let t = `${known} is known to everyone only as "${known}". Always call them "${known}" in ${phone ? 'texts, posts, contacts and app content' : 'narration, dialogue and thoughts'}.`;
        if (tellReal) t += ` Their real name (${sec.names.join(' / ')}) is a secret: never write it, hint at it, or let it slip, even if notes or lore use it.`;
        else t += ' Their real name is a secret: never invent or hint at one.';
        if (showKnowers) t += who.length ? ` Only ${who.join(', ')} know${who.length === 1 ? 's' : ''} it${sec.knowersMayUse ? ' and may use it, only when alone with them' : ', and they still never say it'}.` : ' Nobody in the story knows it yet.';
        return t;
    });
    return `[Names (secret identities): ${lines.join(' ')} Do not reveal or confirm a secret identity unless the user's own message does.]`;
}

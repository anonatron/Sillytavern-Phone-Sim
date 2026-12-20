// Story awareness: who is in the current scene (and how much), who knows what, and the Story Queue hand-off
// that tells the narrator about phone activity without making anyone omniscient.

import { stripHiddenText, scenePresence } from './epistemic.js';
import { secretTokens } from './names.js';

const STOP = new Set(('The A An And But Or If Then When While After Before Because So Yet For Nor Of In On At To From By With Without Into Onto Over Under ' +
    'He She They We You I It His Her Their Our Your My Its Him Them Us Me This That These Those There Here What Who Whom Whose Which Why How ' +
    'Yes No Not Okay Ok Oh Ah Hey Hi Hello Well Maybe Just Still Even Only Also Too Very Really Then Now Later Today Tonight Tomorrow Yesterday ' +
    'Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December ' +
    'Suddenly Finally Instead Meanwhile However Still Once Somehow Slowly Quickly Again Maybe Perhaps Something Someone Everyone Nothing Nobody Everything Anyway Whatever Sure Fine Good Great Thanks Thank Sorry Please Wait Look Listen Come Stop Right Wow Damn Shit Fuck Hell Okay Alright Yeah Nah Nope Hmm Huh Uh Um ' +
    'Mr Mrs Ms Dr Sir Miss God Phone Text Message Messages Chat Social News Notification Unknown Sender Day Night Morning Evening').split(/\s+/));

const reEsc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SPEECH_VERBS = 'said|says|asked|asks|replied|replies|whispered|whispers|muttered|mutters|shouted|shouts|snapped|snaps|called|calls|added|adds|murmured|murmurs|laughed|laughs|sighed|sighs|growled|growls|texted|texts';

function namesFor(c) {
    const out = new Set();
    [c.name, c.handle, ...(c.aliases || [])].forEach(n => {
        n = String(n || '').trim(); if (n.length < 3) return;
        out.add(n);
        const first = n.split(/\s+/)[0]; if (first.length > 3 && first !== n && !STOP.has(first)) out.add(first);
    });
    return [...out];
}
function charRegex(c) {
    const names = namesFor(c); if (!names.length) return null;
    return new RegExp('(?<![\\w@])(?:' + names.map(reEsc).sort((a, b) => b.length - a.length).join('|') + ')(?![\\w])', 'gi');
}

/**
 * Rank the characters in the current scene.
 * @param {object} o { messages:[{name, mes, is_user, is_system}], characters:[{id,name,handle,aliases}], window, topK, povIds:[], persona, pins:[], excludes:[], skipIds:Set }
 * @returns {{ ranked:[{id, score, mentions, spoke}], top:string[], candidates:string[] }}
 */
export function rankScene(o) {
    const msgs = (o.messages || []).filter(m => m && !m.is_system).slice(-(o.window || 6));
    const N = msgs.length || 1; const scores = new Map();
    const chars = (o.characters || []).filter(c => c && c.id && !(o.skipIds && o.skipIds.has(c.id)));
    const known = new Set(); const secretWords = new Set();
    chars.forEach(c => namesFor(c).forEach(n => known.add(n.toLowerCase())));
    (o.characters || []).forEach(c => {
        if (!c) return;
        const st = secretTokens(c);
        st.full.forEach(n => { const l = n.toLowerCase(); known.add(l); secretWords.add(l); });
        st.parts.forEach(p => { const l = p.toLowerCase(); known.add(l); secretWords.add(l); });
    });
    const capCount = new Map();
    msgs.forEach((m, i) => {
        const w = (i + 1) / N; // newest weighs most
        const text = stripHiddenText(m.mes || '', { stripPhone: true });
        for (const c of chars) {
            const re = charRegex(c); if (!re) continue;
            const hits = (text.match(re) || []).length;
            const isSpeaker = m.name && namesFor(c).some(n => n.toLowerCase() === String(m.name).toLowerCase());
            const spoke = isSpeaker || new RegExp('(?:' + namesFor(c).map(reEsc).join('|') + ')\\s+(?:' + SPEECH_VERBS + ')\\b|["”]\\s*,?\\s*(?:' + SPEECH_VERBS + ')\\s+(?:' + namesFor(c).map(reEsc).join('|') + ')\\b', 'i').test(text);
            if (!hits && !isSpeaker) continue;
            const s = scores.get(c.id) || { id: c.id, score: 0, mentions: 0, spoke: false };
            s.mentions += hits; s.score += Math.min(hits, 6) * w + (spoke ? 2 * w : 0) + (isSpeaker ? 1 : 0); s.spoke = s.spoke || spoke;
            scores.set(c.id, s);
        }
        // capitalised words that match nobody we know: possible new characters
        text.replace(/<[^>]+>/g, ' ').split(/(?<=[.!?…"”])\s+/).forEach(sent => {
            const words = sent.match(/\b[A-Z][a-z]{2,}(?:\s[A-Z][a-z]{2,})?\b/g) || [];
            words.forEach(wd => {
                const wl = wd.toLowerCase();
                if (STOP.has(wd.split(' ')[0]) || known.has(wl) || wl.split(/\s+/).some(t => secretWords.has(t))) return;
                capCount.set(wd, (capCount.get(wd) || 0) + 1);
            });
        });
    });
    (o.povIds || []).forEach(id => { const s = scores.get(id) || { id, score: 0, mentions: 0, spoke: false }; s.score += 3; scores.set(id, s); });
    if (o.persona) { const s = scores.get(o.persona) || { id: o.persona, score: 0, mentions: 0, spoke: false }; s.score += 1.5; scores.set(o.persona, s); }
    (o.pins || []).forEach(id => { const s = scores.get(id) || { id, score: 0, mentions: 0, spoke: false }; s.score += 100; s.pinned = true; scores.set(id, s); });
    const ex = new Set(o.excludes || []);
    const ranked = [...scores.values()].filter(s => !ex.has(s.id) && s.score > 0).sort((a, b) => b.score - a.score).map(s => Object.assign(s, { score: Math.round(s.score * 100) / 100 }));
    const candidates = [...capCount.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(([w]) => w).slice(0, 8);
    const topK = o.topK || 5;
    const { present, mentioned } = scenePresence({ ranked, desIds: o.desIds, pins: o.pins, excludes: o.excludes, activePov: o.activePov, desStrict: !!o.desStrict, topK });
    const top = (o.desStrict && (o.desIds || []).length) ? present : ranked.slice(0, topK).map(s => s.id);
    return { ranked, top, present, mentioned, candidates };
}

/**
 * Choose which Story Queue items go to the narrator this turn.
 * Manual items first, then an even round-robin over the most prominent characters (newest first), up to budget.
 * Items about nobody in the scene still go in when there is room (unless holdOffScene); the rest wait for a later turn.
 */
export function selectHandoff(items, rankedIds, budget, opt = {}) {
    const pick = items.filter(q => q.checked || q.status === 'retract');
    const ks = opt.knowers ? (opt.knowers instanceof Set ? opt.knowers : new Set(opt.knowers)) : null;
    const ps = opt.present ? (opt.present instanceof Set ? opt.present : new Set(opt.present)) : new Set(rankedIds || []);
    const eligible = pick.filter(q => {
        if (q.status === 'retract') return true;
        const qk = Array.isArray(q.knowers) ? q.knowers : [];
        if (qk.length) {
            if (typeof opt.canSee === 'function' && !opt.canSee(qk)) return false;
            if (ks && !qk.includes('public') && !qk.some(id => ks.has(id))) return false;
        }
        if (opt.holdOffScene && q.kind !== 'manual' && ps.size && !qk.includes('public')) {
            const qc = Array.isArray(q.chars) ? q.chars : [];
            if (qc.length && !qc.some(id => ps.has(id))) return false;
        }
        return true;
    });
    const rank = id => { const i = rankedIds.indexOf(id); return i < 0 ? 99 : i; };
    const lead = q => (q.chars || []).reduce((best, id) => Math.min(best, rank(id)), 99);
    const manual = eligible.filter(q => q.kind === 'manual' || q.status === 'retract');
    const rest = eligible.filter(q => !manual.includes(q));
    const buckets = new Map();
    rest.forEach(q => { const k = lead(q); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(q); });
    const order = [...buckets.keys()].sort((a, b) => a - b);
    order.forEach(k => buckets.get(k).sort((a, b) => b.at - a.at));
    const cap = Math.max(0, Number.isFinite(Number(budget)) ? Number(budget) : 0);
    if (cap <= 0) return { chosen: [], deferred: pick };
    const chosen = [...manual.slice(-cap)];
    let more = true;
    while (chosen.length < cap && more) {
        more = false;
        for (const k of order) { const b = buckets.get(k); if (b.length && chosen.length < cap) { chosen.push(b.shift()); more = true; } }
    }
    const ids = new Set(chosen.map(q => q.id));
    return { chosen: chosen.sort((a, b) => a.at - b.at), deferred: pick.filter(q => !ids.has(q.id)) };
}

/** Plain-language "who knows this" for the narrator. */
export function knowersText(q, nameOf) {
    if (!q.knowers || !q.knowers.length || q.knowers.includes('public')) return '';
    const names = q.knowers.filter(k => k !== 'narrator').map(nameOf);
    if (!names.length) return ' (nobody in the story knows this yet)';
    return names.length === 1 ? ` (only ${names[0]} knows)` : ` (known only to ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]})`;
}

export function compactHandoff(items, nameOf) {
    if (!items.length) return '';
    return items.map(q => q.status === 'retract' ? `- Correction: this did NOT happen after all: ${q.text}` : `- ${q.text}${knowersText(q, nameOf)}`).join('\n');
}

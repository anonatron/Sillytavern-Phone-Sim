// Quests: long-term plot hooks that the phones only ever HINT at, for the reader's enjoyment.
// The premise is never sent with phone content; only the current stage's vague seed brief is, and at most one seed per call.

import { stripHiddenText } from './epistemic.js';

export const SEED_KINDS = [['ad', 'Ads / sponsored posts'], ['spam', 'Spam & wrong-number texts'], ['trending', 'Trending tags'], ['news', 'Background news blurbs'], ['search', 'Search autocomplete / history'], ['glitch', 'App glitches'], ['groupjoke', 'Offhand group chat jokes'], ['stranger', 'Strangers in open groups'], ['notification', 'Odd notifications']];
export const OBVIOUSNESS = [['faint', 'Faint (easy to miss)'], ['noticeable', 'Noticeable'], ['pointed', 'Pointed (still unexplained)']];

export function newQuest(p = {}) {
    const q = Object.assign({
        id: 'qu' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: 'New quest', enabled: true, premise: '',
        seeds: ['ad', 'news', 'search', 'groupjoke', 'stranger'], stages: [{ name: 'Rumours', brief: '', every: 8, obviousness: 'faint', advance: '' }], stage: 0,
        pace: 6, perDay: 1, narratorHint: false, journalHidden: false, journal: [], lastSeedTurn: null, lastHintStage: null, created: Date.now(),
    }, JSON.parse(JSON.stringify(p)));
    q.stages = (q.stages || []).map(s => Object.assign({ name: '', brief: '', every: 8, obviousness: 'faint', advance: '' }, s));
    if (!q.stages.length) q.stages.push({ name: 'Stage 1', brief: '', every: 8, obviousness: 'faint', advance: '' });
    return q;
}

/** Pick at most one quest that may plant a seed in this call. */
export function pickSeed(quests, { turn, day, kind, rnd = Math.random }) {
    const ok = (quests || []).filter(q => {
        if (!q.enabled) return false; const st = q.stages[q.stage]; if (!st || !String(st.brief || '').trim()) return false;
        const gap = Math.max(Number(q.pace) || 1, Number(st.every) || 1);
        if (q.lastSeedTurn != null && turn - q.lastSeedTurn < gap) return false;
        if (q.perDay && day != null) { const today = (q.journal || []).filter(j => j.day === day).length; if (today >= q.perDay) return false; }
        if (kind && !q.seeds.some(s => SEED_FIT[kind] ? SEED_FIT[kind].includes(s) : true)) return false;
        return true;
    });
    if (!ok.length) return null;
    // seeds stay rare: even when allowed, only ~half the eligible calls carry one
    if (rnd() > 0.55) return null;
    return ok[Math.floor(rnd() * ok.length)];
}
// which seed kinds fit which phone call
const SEED_FIT = {
    expand: ['spam', 'groupjoke', 'notification', 'glitch', 'trending'], event: ['news', 'trending', 'stranger', 'groupjoke', 'ad'], apps: ['ad', 'news', 'trending', 'stranger', 'glitch'],
    search: ['search', 'ad', 'news'], director: ['spam', 'groupjoke', 'notification', 'glitch', 'trending'],
};

export function seedBlock(q, kind) {
    const st = q.stages[q.stage];
    const kinds = q.seeds.filter(s => !SEED_FIT[kind] || SEED_FIT[kind].includes(s));
    const lab = Object.fromEntries(SEED_KINDS);
    return `READER-ONLY SEED (optional; skip it if it does not fit naturally):
Somewhere in the ordinary content you are writing, include ONE ${st.obviousness || 'faint'} background detail that hints at: "${st.brief}".
Allowed forms: ${(kinds.length ? kinds : q.seeds).map(k => lab[k] || k).join(', ')}.
Hard rules: it must look mundane and unremarkable; no character notices it, comments on it knowingly, or connects dots; never explain or name what it hints at; no reveals; it must not contradict what anyone knows.
Add to your JSON: "seed": { "where": "which app/chat it is in", "text": "the exact text you used" } (or "seed": null if you skipped it).`;
}

export function recordSeed(q, seed, { turn, day, kind, mesId = null }) {
    if (!q || !seed || !seed.text) return false;
    q.journal = [...(q.journal || []), { at: Date.now(), turn, day, kind, stage: q.stage, mesId, where: String(seed.where || kind || ''), text: String(seed.text).slice(0, 300) }].slice(-100);
    q.lastSeedTurn = turn;
    return true;
}

/** Stage advances only by the user's hand, or when the story itself contains the stage's advance keywords. */
export function checkAdvance(q, storyText, matchKeywords, { mesId = null, turn = null } = {}) {
    const st = q.stages[q.stage]; if (!st || !st.advance || q.stage >= q.stages.length - 1) return false;
    const visible = stripHiddenText(storyText);
    if (matchKeywords(st.advance, visible, 'any')) {
        const from = q.stage; const fromTurn = q.stageTurn ?? null; q.stage++;
        if (turn != null) q.stageTurn = turn;
        q.stageHistory = [...(q.stageHistory || []), { from, to: q.stage, fromTurn, mesId, at: Date.now() }].slice(-40);
        return true;
    }
    return false;
}

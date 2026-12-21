// Unified Plot Arcs, planned beats, extensible peripheral seed-surface registry,
// multi-party thread helpers, mystery pacing, lock-label directives, and the
// unified Story Timeline. Pure ES module (no DOM or SillyTavern globals).
//
// Invariant: an arc's hidden `premise` (and any stage's author-only `note`) is
// never emitted by seedBlock, formatNarratorHint, formatRevealDirective, or
// unifiedLockDirective.

import { stripHiddenText, wordMatch, parseLockedThread } from './epistemic.js';
import { dateMatches, matchKeywords as defaultMatchKeywords, triggersHold } from './events.js';

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const clone = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
const randId = prefix => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const cleanList = v => {
    const raw = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/[,;\n]/) : []);
    return [...new Set(raw.map(x => String(x || '').trim()).filter(Boolean))];
};
const numOrNull = v => {
    if (v === '' || v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};
const posIntOrNull = v => {
    const n = numOrNull(v);
    return n != null && n >= 1 ? Math.floor(n) : null;
};

/* ------------------------------------------------------------------ constants */

export const SEED_KINDS = [
    ['ad', 'Ads / sponsored posts'],
    ['spam', 'Spam & wrong-number texts'],
    ['trending', 'Trending tags'],
    ['news', 'Background news blurbs'],
    ['search', 'Search autocomplete / history'],
    ['glitch', 'App glitches'],
    ['groupjoke', 'Offhand group chat jokes'],
    ['stranger', 'Strangers in open groups'],
    ['notification', 'Odd notifications'],
    ['listing', 'Listings, postings & notices'],
];

export const OBVIOUSNESS = [
    ['faint', 'Faint (easy to miss)'],
    ['noticeable', 'Noticeable'],
    ['pointed', 'Pointed (still unexplained)'],
];
const OBVIOUS_KEYS = new Set(OBVIOUSNESS.map(x => x[0]));

export const ARC_STATUSES = [
    ['dormant', 'Dormant', 'Paused. No seeds, hints, or auto-advance; lock label still protects it when locked.'],
    ['seeding', 'Seeding', 'Rare, faint peripheral clues in ordinary content.'],
    ['breadcrumbing', 'Breadcrumbing', 'Steadier background clues; still never explained or resolved.'],
    ['active', 'Active', 'In-play arc with active beats and paced hints; stays locked until unlocked.'],
    ['climax', 'Climax / Reveal', 'Author-unlocked reveal stage; optionally scoped to specific characters.'],
    ['resolved', 'Resolved', 'Finished. No further seeds, hints, auto-advance, or lock protection.'],
];
const ARC_STATUS_KEYS = new Set(ARC_STATUSES.map(x => x[0]));
const STATUS_SEED_CHANCE = { seeding: 0.55, breadcrumbing: 0.65, active: 0.7, climax: 0.7 };

export const BEAT_KINDS = [
    ['both', 'Phone + narrative'],
    ['phone', 'Phone only'],
    ['narrative', 'Narrative only'],
];
const BEAT_KIND_KEYS = new Set(BEAT_KINDS.map(x => x[0]));

export const STAGE_PHASES = [
    ['', '(keep arc status)'],
    ['seeding', 'Seeding'],
    ['breadcrumbing', 'Breadcrumbing'],
    ['active', 'Active'],
    ['climax', 'Climax / Reveal (needs unlock)'],
];
const STAGE_PHASE_KEYS = new Set(STAGE_PHASES.map(x => x[0]));

export const ADVANCE_MODES = [
    ['manual', 'Manual only'],
    ['ask', 'Ask me first'],
    ['auto', 'Auto (one beat/turn)'],
];
const ADVANCE_MODE_KEYS = new Set(ADVANCE_MODES.map(x => x[0]));

const HINT_ORDER = ['none', 'faint', 'subtle', 'noticeable', 'closing'];
const STATUS_TO_MYSTERY_HINT = {
    dormant: 'none',
    seeding: 'faint',
    breadcrumbing: 'subtle',
    active: 'noticeable',
    climax: 'closing',
};

/* ------------------------------------------------------------------ extensible seed-surface registry */

const BUILTIN_SURFACES = {
    expand: { label: 'Phone tag expansion', fits: ['spam', 'groupjoke', 'notification', 'glitch', 'trending'], isPublic: false, hint: 'inside a text, notification, or background line' },
    event: { label: 'Events & automations', fits: ['news', 'trending', 'stranger', 'groupjoke', 'ad', 'notification'], isPublic: false, hint: 'inside an event post, alert, or side message' },
    director: { label: 'Director / co-pilot', fits: ['spam', 'groupjoke', 'notification', 'glitch', 'trending'], isPublic: false, hint: 'inside an ordinary background phone moment' },
    apps: { label: 'App content fills', fits: ['ad', 'news', 'trending', 'stranger', 'glitch', 'listing'], isPublic: false, hint: 'inside one ordinary app item' },
    search: { label: 'Browser search', fits: ['search', 'ad', 'news'], isPublic: true, hint: 'as one minor search result, autocomplete hint, or sponsored link' },
    news: { label: 'News feed', fits: ['news', 'ad', 'trending', 'listing'], isPublic: true, hint: 'as one brief mundane article, side blurb, or advertorial (never the main headline)' },
    forum: { label: 'Forum feed', fits: ['stranger', 'trending', 'groupjoke', 'news', 'ad', 'glitch'], isPublic: true, hint: 'as one low-key thread or throwaway comment by a stranger' },
    social: { label: 'Social feed', fits: ['ad', 'trending', 'stranger', 'groupjoke', 'news'], isPublic: true, hint: 'as one casual post, sponsored post, trending tag, or passing comment' },
    calendar: { label: 'Calendar feed', fits: ['news', 'ad', 'notification', 'listing'], isPublic: true, hint: 'as one mundane public listing, maintenance window, meeting, or deadline' },
    jobs: { label: 'Jobs / postings feed', fits: ['ad', 'stranger', 'news', 'listing'], isPublic: true, hint: 'as one unremarkable job listing, odd gig, or contractor posting' },
};

/** Reserved surface keys for later phases (registered via registerSeedSurface when those apps ship). */
export const PLANNED_SEED_SURFACES = Object.freeze([
    { key: 'mail', label: 'Mail & newsletters', isPublic: false },
    { key: 'browser', label: 'Browser reader pages', isPublic: true },
    { key: 'radio', label: 'Radio & podcast transcripts', isPublic: true },
    { key: 'wallet', label: 'Wallet receipts & charges', isPublic: false },
]);

const SURFACE_ALIASES = {
    'feed:social': 'social',
    'feed:calendar': 'calendar',
    'feed:jobs': 'jobs',
    'feed:news': 'news',
    'feed:forum': 'forum',
    board: 'jobs',
    appfill: 'apps',
    'kit:forum': 'forum',
    'kit:shop': 'apps',
    music: 'radio',
};

const surfaceRegistry = new Map();
for (const [key, spec] of Object.entries(BUILTIN_SURFACES)) {
    surfaceRegistry.set(key, Object.freeze(Object.assign({ key, enabled: true, builtin: true, chance: null }, spec, { fits: Object.freeze(spec.fits.slice()) })));
}

/** Resolve a call/feed kind or alias to its canonical surface key. */
export function resolveSurfaceKey(kind) {
    const raw = String(kind || '').trim().toLowerCase();
    if (!raw || BAD_KEYS.has(raw)) return '';
    return Object.prototype.hasOwnProperty.call(SURFACE_ALIASES, raw) ? SURFACE_ALIASES[raw] : raw;
}

/** Register (or replace) a peripheral seeding surface. Returns the frozen descriptor or null. */
export function registerSeedSurface(key, spec = {}) {
    const k = resolveSurfaceKey(key);
    if (!k || !spec || typeof spec !== 'object') return null;
    const prev = surfaceRegistry.get(k);
    const fits = Array.isArray(spec.fits) ? cleanList(spec.fits) : (prev ? [...prev.fits] : []);
    const chance = spec.chance == null ? null : Math.max(0, Math.min(1, Number(spec.chance)));
    const entry = Object.freeze({
        key: k,
        label: String(spec.label || (prev && prev.label) || k).trim(),
        fits: Object.freeze(fits),
        isPublic: spec.isPublic != null ? !!spec.isPublic : !!(prev && prev.isPublic),
        hint: String(spec.hint != null ? spec.hint : (prev && prev.hint) || '').trim(),
        enabled: spec.enabled !== false,
        chance: Number.isFinite(chance) ? chance : null,
        builtin: !!(prev && prev.builtin),
    });
    surfaceRegistry.set(k, entry);
    return entry;
}

/** Remove a custom-registered surface, or restore a built-in surface to its default. */
export function unregisterSeedSurface(key) {
    const k = resolveSurfaceKey(key);
    if (!k || !surfaceRegistry.has(k)) return false;
    if (Object.prototype.hasOwnProperty.call(BUILTIN_SURFACES, k)) {
        const spec = BUILTIN_SURFACES[k];
        surfaceRegistry.set(k, Object.freeze(Object.assign({ key: k, enabled: true, builtin: true, chance: null }, spec, { fits: Object.freeze(spec.fits.slice()) })));
        return true;
    }
    return surfaceRegistry.delete(k);
}

export function getSeedSurface(kind) {
    const k = resolveSurfaceKey(kind);
    return k ? (surfaceRegistry.get(k) || null) : null;
}

export function listSeedSurfaces({ includeDisabled = false } = {}) {
    return [...surfaceRegistry.values()].filter(s => includeDisabled || s.enabled !== false);
}

/** Map an app profile (kit or library app) to a seed surface key, or '' if unseedable. */
export function surfaceForApp(profile) {
    if (!profile || typeof profile !== 'object') return '';
    if (profile.kit) {
        if (profile.kit === 'game') return '';
        const k = resolveSurfaceKey('kit:' + profile.kit);
        return k && surfaceRegistry.has(k) ? k : 'apps';
    }
    const kind = String(profile.kind || profile.type || '').trim().toLowerCase();
    if (['camera', 'weather', 'phone', 'settings', 'plot', 'contacts', 'chats', 'clock'].includes(kind)) return '';
    if (kind === 'browser') return surfaceRegistry.has('browser') ? 'browser' : 'search';
    if (kind === 'feed') return 'news';
    if (surfaceRegistry.has(resolveSurfaceKey(kind))) return resolveSurfaceKey(kind);
    return 'apps';
}

/* ------------------------------------------------------------------ arc & stage schema */

function makeStableStageId(arcId, index, used) {
    const base = `${String(arcId || 'arc').replace(/[^a-zA-Z0-9_-]/g, '') || 'arc'}_s${index + 1}`;
    if (!used.has(base)) return base;
    let id = randId('st');
    while (used.has(id)) id = randId('st');
    return id;
}

/** Create a new planned beat/stage with a fresh unique ID. */
export function newStage(p = {}) {
    const raw = Object.assign({ id: randId('st'), name: '', brief: '', every: 8, obviousness: 'faint', advance: '' }, clone(p || {}));
    return normalizeStage(raw, { arcId: 'arc', index: 0, usedIds: new Set() });
}

/** Normalize a stage/beat in place (or from a copy) with a stable ID. */
export function normalizeStage(s, { arcId = 'arc', index = 0, usedIds = new Set() } = {}) {
    const src = s && typeof s === 'object' ? s : {};
    let id = String(src.id || '').trim();
    if (!id || usedIds.has(id)) id = makeStableStageId(arcId, index, usedIds);
    usedIds.add(id);
    const targetDay = posIntOrNull(src.targetDay);
    let windowEnd = posIntOrNull(src.windowEnd);
    if (targetDay != null && windowEnd != null && windowEnd < targetDay) windowEnd = targetDay;
    const every = Math.max(1, Math.round(Number(src.every) || 8));
    const maxSeeds = Math.max(0, Math.floor(Number(src.maxSeeds) || 0));
    const minTurns = Math.max(0, Math.floor(Number(src.minTurns) || 0));
    return Object.assign({}, src, {
        id,
        name: String(src.name || ''),
        brief: String(src.brief || ''),
        kind: BEAT_KIND_KEYS.has(src.kind) ? src.kind : 'both',
        phase: STAGE_PHASE_KEYS.has(src.phase) ? src.phase : '',
        targetDay,
        windowEnd,
        targetDate: String(src.targetDate || '').trim(),
        enforceWindow: src.enforceWindow !== false,
        targets: cleanList(src.targets),
        places: cleanList(src.places),
        pov: String(src.pov || '').trim(),
        every,
        obviousness: OBVIOUS_KEYS.has(src.obviousness) ? src.obviousness : 'faint',
        maxSeeds,
        minTurns,
        advanceMode: ADVANCE_MODE_KEYS.has(src.advanceMode) ? src.advanceMode : 'auto',
        advance: String(src.advance || ''),
        advanceMatch: src.advanceMatch === 'all' ? 'all' : 'any',
        advanceCombine: src.advanceCombine === 'all' ? 'all' : 'any',
        triggers: Array.isArray(src.triggers) ? src.triggers.filter(t => t && typeof t === 'object') : [],
        trigMatch: src.trigMatch === 'any' ? 'any' : 'all',
        linkedEventId: String(src.linkedEventId || '').trim(),
        note: String(src.note || ''),
    });
}

/** Normalize a clue attached to an arc (never holds or exposes premise). */
export function normalizeClue(c = {}) {
    const src = c && typeof c === 'object' ? c : { text: String(c || '') };
    const text = String(src.text || '').trim().slice(0, 500);
    const title = String(src.title || '').trim().slice(0, 120);
    if (!text && !title) return null;
    return {
        id: String(src.id || '').trim() || randId('cl'),
        title: title || text.slice(0, 60),
        text,
        source: String(src.source || 'manual').trim().slice(0, 40),
        appId: String(src.appId || '').trim().slice(0, 60),
        refId: String(src.refId || '').trim().slice(0, 120),
        stageId: String(src.stageId || '').trim(),
        pinnedBy: String(src.pinnedBy || '').trim(),
        knowers: Array.isArray(src.knowers) ? cleanList(src.knowers) : [],
        day: posIntOrNull(src.day),
        turn: numOrNull(src.turn),
        mesId: numOrNull(src.mesId),
        at: Number(src.at) || Date.now(),
    };
}

/** Return the effective lifecycle status of an arc (safe on un-normalized legacy objects). */
export function arcStatus(q) {
    if (!q || typeof q !== 'object') return 'dormant';
    if (ARC_STATUS_KEYS.has(q.status)) return q.status;
    return q.enabled === false ? 'dormant' : 'seeding';
}

/** True when an arc is switched on and in a live (non-dormant, non-resolved) lifecycle state. */
export function isArcLive(q) {
    if (!q || typeof q !== 'object' || q.enabled === false) return false;
    const st = arcStatus(q);
    return st !== 'dormant' && st !== 'resolved';
}

/** Transition an arc's lifecycle status while keeping `enabled` in sync. `climax` requires author unlock. */
export function setArcStatus(q, next, { unlock = false } = {}) {
    if (!q || !ARC_STATUS_KEYS.has(next)) return { ok: false, reason: 'invalid' };
    if (next === 'climax' && !q.revealUnlocked && !unlock) return { ok: false, reason: 'locked' };
    if (unlock) q.revealUnlocked = true;
    q.status = next;
    q.enabled = next !== 'dormant' && next !== 'resolved';
    if (next === 'resolved') { q.pendingAdvance = null; }
    return { ok: true, status: next };
}

/** Idempotently normalize an existing or newly created Plot Arc / quest object. */
export function normalizeArc(p = {}) {
    const src = p && typeof p === 'object' ? clone(p) : {};
    const id = String(src.id || '').trim() || randId('qu');
    const hasStatus = ARC_STATUS_KEYS.has(src.status);
    let status = hasStatus ? src.status : (src.enabled !== false ? 'seeding' : 'dormant');
    if (hasStatus && src.enabled === false && status !== 'resolved') status = 'dormant';
    const enabled = status !== 'dormant' && status !== 'resolved';
    const rawStages = Array.isArray(src.stages) && src.stages.length
        ? src.stages
        : [{ name: src.stages ? 'Stage 1' : 'Rumours', brief: '', every: 8, obviousness: 'faint', advance: '' }];
    const reservedIds = new Set(rawStages.map(st => (st && typeof st === 'object' ? String(st.id || '').trim() : '')).filter(Boolean));
    const usedIds = new Set();
    const stages = rawStages.map((st, i) => {
        const explicit = st && typeof st === 'object' ? String(st.id || '').trim() : '';
        if (explicit && !usedIds.has(explicit)) return normalizeStage(st, { arcId: id, index: i, usedIds });
        const pool = new Set([...reservedIds, ...usedIds]);
        const fresh = makeStableStageId(id, i, pool);
        return normalizeStage(Object.assign({}, st && typeof st === 'object' ? st : {}, { id: fresh }), { arcId: id, index: i, usedIds });
    });
    const stage = Math.max(0, Math.min(stages.length - 1, Math.floor(Number(src.stage) || 0)));
    const seeds = Array.isArray(src.seeds) ? cleanList(src.seeds) : ['ad', 'news', 'search', 'groupjoke', 'stranger'];
    const perDayRaw = numOrNull(src.perDay);
    const clues = (Array.isArray(src.clues) ? src.clues : []).map(normalizeClue).filter(Boolean).slice(-100);
    return Object.assign({}, src, {
        id,
        name: String(src.name != null && src.name !== '' ? src.name : 'New quest'),
        enabled,
        status,
        premise: String(src.premise || ''),
        lockLabel: String(src.lockLabel || '').trim(),
        locked: !!src.locked,
        revealUnlocked: !!src.revealUnlocked,
        revealTo: cleanList(src.revealTo),
        revealBrief: String(src.revealBrief || '').trim(),
        seeds,
        surfaces: [...new Set(cleanList(src.surfaces).map(resolveSurfaceKey).filter(Boolean))],
        targets: cleanList(src.targets),
        places: cleanList(src.places),
        pov: String(src.pov || '').trim(),
        stages,
        stage,
        stageTurn: numOrNull(src.stageTurn),
        lastAdvanceTurn: numOrNull(src.lastAdvanceTurn),
        stageHistory: Array.isArray(src.stageHistory) ? src.stageHistory.slice(-40) : [],
        pendingAdvance: src.pendingAdvance && typeof src.pendingAdvance === 'object' ? src.pendingAdvance : null,
        dismissedAdvance: src.dismissedAdvance && typeof src.dismissedAdvance === 'object' ? src.dismissedAdvance : null,
        pace: Math.max(1, Math.round(Number(src.pace) || 6)),
        perDay: perDayRaw == null ? 1 : Math.max(0, Math.floor(perDayRaw)),
        narratorHint: !!src.narratorHint,
        hintEvery: Math.max(0, Math.floor(Number(src.hintEvery) || 0)),
        lastHintStage: numOrNull(src.lastHintStage),
        lastHintTurn: numOrNull(src.lastHintTurn),
        hintHistory: Array.isArray(src.hintHistory) ? src.hintHistory.slice(-20) : [],
        linkedEvents: cleanList(src.linkedEvents),
        linkedMysteries: cleanList(src.linkedMysteries),
        syncMysteryPace: !!src.syncMysteryPace,
        clues,
        journalHidden: !!src.journalHidden,
        journal: Array.isArray(src.journal) ? src.journal.slice(-100) : [],
        lastSeedTurn: numOrNull(src.lastSeedTurn),
        created: Number(src.created) || Date.now(),
    });
}

/** Create a new Plot Arc (alias for legacy `newQuest`). */
export function newArc(p = {}) { return normalizeArc(p); }

/** Attach a clue to an arc (target for Phase 6B Pin as Clue). Deduplicates by refId or normalized text. */
export function addArcClue(q, clue) {
    if (!q || typeof q !== 'object') return null;
    const st = (q.stages || [])[q.stage];
    const row = normalizeClue(Object.assign({ stageId: st && st.id ? st.id : '' }, clue || {}));
    if (!row) return null;
    const list = Array.isArray(q.clues) ? q.clues : (q.clues = []);
    const key = normalizeClueText(row.text || row.title);
    const dup = list.find(x => (row.refId && x.refId && x.refId === row.refId && x.appId === row.appId) || (key && normalizeClueText(x.text || x.title) === key));
    if (dup) return null;
    q.clues = [...list, row].slice(-100);
    return row;
}

export function removeArcClue(q, clueId) {
    if (!q || !Array.isArray(q.clues) || !clueId) return false;
    const before = q.clues.length;
    q.clues = q.clues.filter(c => c && c.id !== clueId);
    return q.clues.length < before;
}

/* ------------------------------------------------------------------ multi-party threads */

/** Return deduplicated participant IDs for a 2-party or multi-party thread. */
export function threadParties(t) {
    if (!t || typeof t !== 'object') return [];
    const raw = Array.isArray(t.parties) && t.parties.length ? [...t.parties, t.a, t.b] : [t.a, t.b];
    return [...new Set(raw.map(x => String(x || '').trim()).filter(Boolean))];
}

/** Normalize a thread while keeping legacy `a` and `b` fields populated. */
export function normalizeThread(t = {}) {
    const src = t && typeof t === 'object' ? t : {};
    const parties = threadParties(src);
    const knowers = Array.isArray(src.knowers) ? cleanList(src.knowers) : null;
    return Object.assign({}, src, {
        id: String(src.id || '').trim() || randId('t'),
        a: parties[0] || '',
        b: parties[1] || '',
        parties,
        text: String(src.text || '').trim().slice(0, 240),
        open: src.open !== false,
        locked: !!src.locked,
        lockLabel: String(src.lockLabel || '').trim().slice(0, 120),
        knowers: knowers && knowers.length ? knowers : null,
        arcId: String(src.arcId || '').trim(),
    });
}

/** Check whether a thread is visible to a viewer (single ID) or a list of present IDs. */
export function threadVisibleTo(t, viewer = '', { present = null } = {}) {
    if (!t || typeof t !== 'object') return false;
    const kn = Array.isArray(t.knowers) && t.knowers.length ? t.knowers : null;
    if (kn && kn.includes('__none__')) return false;
    if (kn && kn.includes('public')) return true;
    const parties = threadParties(t);
    if (viewer) return kn ? kn.includes(viewer) : parties.includes(viewer);
    if (Array.isArray(present) && present.length && kn) return present.some(id => kn.includes(id));
    return true;
}

/* ------------------------------------------------------------------ linking & mystery pacing */

export function arcLinkedEvents(m, arc) {
    if (!m || !arc) return [];
    const set = new Set(arc.linkedEvents || []);
    const stageEvs = new Set((arc.stages || []).map(s => s && s.linkedEventId).filter(Boolean));
    return (m.events || []).filter(ev => ev && (ev.arcId === arc.id || set.has(ev.id) || stageEvs.has(ev.id)));
}

export function arcLinkedThreads(m, arc) {
    if (!m || !arc) return [];
    return (m.threads || []).filter(t => t && t.arcId === arc.id);
}

export function arcLinkedMysteries(m, arc) {
    if (!m || !arc) return [];
    const set = new Set(arc.linkedMysteries || []);
    return Object.values(m.cast || {}).filter(c => c && c.kind === 'mystery' && (set.has(c.id) || (c.mystery && c.mystery.arcId === arc.id)));
}

export function arcsForMystery(m, charId) {
    if (!m || !charId) return [];
    const c = (m.cast || {})[charId];
    const direct = c && c.mystery && c.mystery.arcId;
    return (m.quests || []).filter(q => q && (q.id === direct || (Array.isArray(q.linkedMysteries) && q.linkedMysteries.includes(charId))));
}

/**
 * Effective hint level for a mystery profile. When linked to an arc with
 * `syncMysteryPace: true`, the arc's lifecycle sets the hint level (unless the
 * author explicitly muted the mystery to `'none'`). Multiple synced arcs take
 * the most conservative level.
 */
export function effectiveMysteryHints(m, c) {
    const own = (c && c.mystery && HINT_ORDER.includes(c.mystery.hints)) ? c.mystery.hints : 'subtle';
    if (!m || !c || !c.id || own === 'none') return own;
    const synced = arcsForMystery(m, c.id).filter(q => q.syncMysteryPace && arcStatus(q) !== 'resolved');
    if (!synced.length) return own;
    let bestIdx = HINT_ORDER.length - 1;
    for (const q of synced) {
        const st = isArcLive(q) ? arcStatus(q) : 'dormant';
        const lvl = st === 'climax' ? (q.revealUnlocked ? 'closing' : 'noticeable') : (STATUS_TO_MYSTERY_HINT[st] || 'subtle');
        const idx = HINT_ORDER.indexOf(lvl);
        if (idx >= 0 && idx < bestIdx) bestIdx = idx;
    }
    return HINT_ORDER[bestIdx];
}

/* ------------------------------------------------------------------ unified lock labels & reveal gate */

export function toggleArcLock(q, locked = null) {
    if (!q || typeof q !== 'object') return false;
    q.locked = locked == null ? !q.locked : !!locked;
    return q.locked;
}

export function setLockedThreadLock(m, index, locked = null) {
    if (!m || !Array.isArray(m.lockedThreads)) return null;
    const parsed = parseLockedThread(m.lockedThreads[index]);
    if (!parsed) return null;
    parsed.locked = locked == null ? !parsed.locked : !!locked;
    m.lockedThreads[index] = parsed;
    return parsed;
}

/** Promote a standalone `m.lockedThreads[index]` entry into a locked Plot Arc. */
export function promoteLockedThreadToArc(m, index, { status = 'dormant', turn = 0 } = {}) {
    if (!m || !Array.isArray(m.lockedThreads)) return null;
    const parsed = parseLockedThread(m.lockedThreads[index]);
    if (!parsed) return null;
    const arc = newArc({
        name: parsed.label,
        lockLabel: parsed.label,
        premise: parsed.premise || '',
        locked: parsed.locked !== false,
        status: ARC_STATUS_KEYS.has(status) && status !== 'climax' ? status : 'dormant',
        stageTurn: Number(turn) || 0,
        stages: [newStage({ name: 'Opening beat', brief: parsed.brief || '', advanceMode: 'ask' })],
    });
    m.quests = Array.isArray(m.quests) ? m.quests : [];
    m.quests.push(arc);
    m.lockedThreads.splice(index, 1);
    return arc;
}

/**
 * Collect deduplicated non-spoiler lock entries across `m.lockedThreads`,
 * locked `m.quests` arcs, and locked open `m.threads`.
 * Never includes `arc.premise`. Standalone `m.lockedThreads` premises are only
 * included when `rawSecrets` is true on non-public, non-isolated, non-watcher calls.
 * `viewers`/`viewer` controls knower visibility; `audience` controls recipient
 * scope for `revealTo` lock release.
 */
export function collectLockLabels(m, { rawSecrets = false, isPublic = false, mayPublish = false, isolated = false, audience = null, viewer = '', viewers = undefined, requireAllViewers = false, forWatcher = false, forPreview = false, nameOf = id => id } = {}) {
    if (!m || typeof m !== 'object') return [];
    const toList = v => (v == null ? [] : (Array.isArray(v) ? v : [v])).map(x => String(x || '').trim()).filter(Boolean);
    const hasExplicitViewer = viewers !== undefined || (Array.isArray(viewer) ? viewer.length > 0 : !!viewer);
    const rawVw = viewers !== undefined ? toList(viewers) : toList(viewer);
    const aud = [...new Set((audience != null ? toList(audience) : rawVw))];
    const vw = [...new Set(hasExplicitViewer ? rawVw : aud)];
    const showAll = !!(forWatcher || forPreview);
    const seen = new Set();
    const out = [];
    const push = (source, id, label, text) => {
        const key = String(label || text || '').trim().toLowerCase();
        if (!key || seen.has(key)) return;
        seen.add(key);
        out.push({ source, id, label: String(label || text).trim(), text: String(text || label).trim() });
    };

    // 1. Standalone locked plot lines (story-wide)
    (Array.isArray(m.lockedThreads) ? m.lockedThreads : []).forEach((item, i) => {
        const p = parseLockedThread(item);
        if (!p || !p.locked) return;
        const text = (rawSecrets && !isPublic && !isolated && !showAll && p.premise)
            ? `${p.label} (${p.premise})`
            : (p.brief ? `${p.label} (${p.brief})` : p.label);
        push('lockedThread', `lt:${i}`, p.label, text);
    });

    // 2. Locked Plot Arcs (premise is NEVER emitted)
    for (const q of Array.isArray(m.quests) ? m.quests : []) {
        if (!q || !q.locked) continue;
        const status = arcStatus(q);
        if (status === 'resolved') continue;
        const label = String(q.lockLabel || q.name || '').trim();
        if (!label) continue;
        const st = (q.stages || [])[q.stage] || {};
        const baseTargets = cleanList(q.targets);
        const targets = baseTargets.length ? cleanList([...baseTargets, ...(st.targets || [])]) : [];
        if (isolated && !showAll && targets.length && !vw.some(id => targets.includes(id))) continue;
        if (status === 'climax' && q.revealUnlocked) {
            const revTo = cleanList(q.revealTo);
            if (!revTo.length) continue; // author unlocked for everyone
            if (!isPublic && !mayPublish && !showAll && aud.length && aud.every(id => revTo.includes(id))) continue;
            const canNameRev = !isPublic && !isolated && (
                showAll
                || (!aud.length && !hasExplicitViewer)
                || (aud.some(id => revTo.includes(id)) && (!hasExplicitViewer || vw.some(id => revTo.includes(id))))
            );
            if (canNameRev) {
                push('arc', q.id, label, `${label} (keep hidden from everyone except ${revTo.map(nameOf).join(', ')})`);
            } else {
                push('arc', q.id, label, label);
            }
            continue;
        }
        push('arc', q.id, label, label);
    }

    // 3. Locked open relationship/multi-party threads
    for (const t of Array.isArray(m.threads) ? m.threads : []) {
        if (!t || t.open === false || !t.locked) continue;
        const explicit = String(t.lockLabel || '').trim();
        const label = explicit || String(t.text || '').trim();
        if (!label) continue;
        const kn = Array.isArray(t.knowers) && t.knowers.length ? t.knowers : null;
        const isNone = !!(kn && kn.includes('__none__'));
        const isPubThread = !isNone && !!(kn && kn.includes('public'));
        if (isPublic && !isPubThread && !explicit) continue;
        if (isolated && !showAll && !isPubThread) {
            if (isNone) continue;
            const allowed = kn || threadParties(t);
            if (!vw.length || !vw.some(id => allowed.includes(id))) continue;
        }
        if (!showAll && !explicit && !isPubThread) {
            if (!rawSecrets) {
                if (isNone || !vw.length) continue;
                const vis = requireAllViewers
                    ? vw.every(id => threadVisibleTo(t, id))
                    : vw.some(id => threadVisibleTo(t, id));
                if (!vis) continue;
            } else if (hasExplicitViewer && (!vw.length || !vw.every(id => threadVisibleTo(t, id)))) {
                continue;
            }
        }
        push('thread', t.id || label, label, label);
    }
    return out;
}

/** Render the unified non-spoiler lock-label directive string (empty if none). */
export function unifiedLockDirective(m, opts = {}) {
    const rows = collectLockLabels(m, opts);
    return rows.length ? rows.map(r => r.text).join('; ') : '';
}

/** Render an explicit author-unlocked reveal directive for climax arcs (never emits raw premise). */
export function formatRevealDirective(quests, { pov = '', present = [], isLimited = false, strictPov = false, isImpersonate = false, nameOf = id => id } = {}) {
    if (isImpersonate) return '';
    const who = [...new Set([...(present || []), ...(pov ? [pov] : [])].filter(Boolean))];
    const lines = [];
    for (const q of Array.isArray(quests) ? quests : []) {
        if (!isArcLive(q) || arcStatus(q) !== 'climax' || !q.revealUnlocked) continue;
        const revTo = cleanList(q.revealTo);
        if (revTo.length) {
            if (strictPov && !pov) continue;
            if (isLimited && pov && !revTo.includes(pov)) continue;
            if (!who.some(id => revTo.includes(id))) continue;
        }
        const st = (q.stages || [])[q.stage] || {};
        const label = String(q.lockLabel || q.name || 'Plot arc').trim();
        const cue = String(q.revealBrief || st.brief || '').trim();
        const scope = revTo.length ? ` (only to ${revTo.map(nameOf).join(', ')}; keep hidden from others)` : '';
        lines.push(`${label}${scope}${cue ? `: ${cue}` : ''}`);
    }
    if (!lines.length) return '';
    return `[Author-unlocked plot reveal${lines.length > 1 ? 's' : ''} (may surface naturally if the scene earns it; never rush): ${lines.join(' | ')}]`;
}

/* ------------------------------------------------------------------ seed dedup, scoping & selection */

const STOP_WORDS = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'was', 'were', 'are', 'but', 'not', 'you', 'your', 'has', 'had', 'have', 'its', 'about', 'into', 'over', 'just', 'one', 'out', 'all']);

export function normalizeClueText(text) {
    return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function clueTokens(norm) {
    return new Set(String(norm || '').split(' ').filter(w => w.length >= 3 && !STOP_WORDS.has(w)));
}

/** True when `text` repeats or very closely paraphrases a recent journal entry. */
export function isDuplicateSeed(journal, text, { window = 30, threshold = 0.8 } = {}) {
    const norm = normalizeClueText(text);
    if (!norm) return true;
    const recent = (Array.isArray(journal) ? journal : []).slice(-window);
    const a = clueTokens(norm);
    for (const j of recent) {
        const jn = normalizeClueText(j && j.text);
        if (!jn) continue;
        if (jn === norm) return true;
        if (a.size >= 4) {
            const b = clueTokens(jn);
            if (b.size >= 4) {
                let inter = 0;
                for (const w of a) if (b.has(w)) inter++;
                const union = a.size + b.size - inter;
                if (union > 0 && inter / union >= threshold) return true;
            }
        }
    }
    return false;
}

/** Count journal entries recorded for a given stage index (preferring stable stageId). */
export function stageSeedCount(q, stageIndex = q && q.stage) {
    if (!q || !Array.isArray(q.journal)) return 0;
    const st = (q.stages || [])[stageIndex];
    const sid = st && st.id ? st.id : '';
    return q.journal.filter(j => {
        if (!j) return false;
        if (sid && j.stageId) return j.stageId === sid;
        return j.stage === stageIndex;
    }).length;
}

function inStageWindow(st, day) {
    if (!st || st.enforceWindow === false || day == null) return true;
    const d = Number(day);
    if (!Number.isFinite(d)) return true;
    const lo = posIntOrNull(st.targetDay);
    const hi = posIntOrNull(st.windowEnd);
    if (lo != null && d < lo) return false;
    if (hi != null && d > hi) return false;
    return true;
}

function effectiveScope(q, st) {
    const stTargets = cleanList(st && st.targets);
    const stPlaces = cleanList(st && st.places);
    return {
        targets: stTargets.length ? stTargets : cleanList(q && q.targets),
        places: stPlaces.length ? stPlaces : cleanList(q && q.places),
        pov: String((st && st.pov) || (q && q.pov) || '').trim(),
    };
}

function matchesPlace(arcPlaces, placeText) {
    if (!arcPlaces.length) return true;
    if (!placeText) return false;
    return arcPlaces.some(pl => wordMatch(placeText, pl));
}

/** Deterministic PRNG from a string seed (used by Co-pilot so redraws do not reroll ideas). */
export function seededRng(seedStr) {
    const s = String(seedStr || '0');
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return () => {
        h = (h + 0x6d2b79f5) >>> 0;
        let t = Math.imul(h ^ (h >>> 15), 1 | h);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Return all arcs eligible to plant a peripheral seed in this call (no RNG roll). */
export function eligibleSeeds(quests, opts = {}) {
    const {
        turn = 0, day = null, kind = '', surface = '',
        targets = [], pov = '', places = [], location = '',
        isolated = false, isPublic = null, arcId = '',
    } = opts || {};
    const surfKey = resolveSurfaceKey(surface || kind);
    const surf = surfKey ? getSeedSurface(surfKey) : null;
    if (surf && surf.enabled === false) return [];
    const callIsPublic = isPublic != null ? !!isPublic : !!(surf && surf.isPublic);
    const callTargets = cleanList([...(Array.isArray(targets) ? targets : [targets]), pov]);
    const callPlaceText = [...(Array.isArray(places) ? places : [places]), location].map(x => String(x || '').trim()).filter(Boolean).join('\n');

    return (quests || []).filter(q => {
        if (!isArcLive(q)) return false;
        if (arcId && q.id !== arcId) return false;
        const st = (q.stages || [])[q.stage];
        if (!st || !String(st.brief || '').trim()) return false;
        if (st.kind === 'narrative') return false;
        if (!inStageWindow(st, day)) return false;
        const maxSeeds = Math.max(0, Math.floor(Number(st.maxSeeds) || 0));
        if (maxSeeds > 0 && stageSeedCount(q, q.stage) >= maxSeeds) return false;
        const gap = Math.max(Number(q.pace) || 1, Number(st.every) || 1);
        if (q.lastSeedTurn != null && turn - q.lastSeedTurn < gap) return false;
        const perDay = Number(q.perDay) || 0;
        if (perDay > 0 && day != null) {
            const today = (q.journal || []).filter(j => j && j.day === day).length;
            if (today >= perDay) return false;
        }
        const allowedSurfs = Array.isArray(q.surfaces) ? q.surfaces.map(resolveSurfaceKey).filter(Boolean) : [];
        if (surfKey && allowedSurfs.length && !allowedSurfs.includes(surfKey)) return false;
        const qSeeds = Array.isArray(q.seeds) ? q.seeds : [];
        if (!qSeeds.length) return false;
        if (surf && surf.fits.length && !qSeeds.some(s => surf.fits.includes(s))) return false;

        const sc = effectiveScope(q, st);
        if (isolated) {
            // Isolated calls never receive unrelated or unscoped main-scene arcs.
            if (!sc.targets.length && !sc.pov && !sc.places.length) return false;
            if (sc.targets.length && !callTargets.some(id => sc.targets.includes(id))) return false;
            if (sc.pov && !(pov ? pov === sc.pov : callTargets.includes(sc.pov))) return false;
            if (sc.places.length && !matchesPlace(sc.places, callPlaceText)) return false;
            return true;
        }
        if (sc.targets.length) {
            if (callTargets.length) {
                if (!callTargets.some(id => sc.targets.includes(id))) return false;
            } else if (!(callIsPublic && surfKey && allowedSurfs.includes(surfKey))) {
                return false;
            }
        }
        if (sc.pov) {
            if (pov) { if (pov !== sc.pov) return false; }
            else if (!callTargets.includes(sc.pov)) return false;
        }
        if (sc.places.length && !matchesPlace(sc.places, callPlaceText)) return false;
        return true;
    });
}

/** Pick at most one arc that may plant a seed in this call. */
export function pickSeed(quests, opts = {}) {
    const { kind = '', surface = '', force = false, rnd = Math.random } = opts || {};
    const ok = eligibleSeeds(quests, opts);
    if (!ok.length) return null;
    if (!force) {
        const surf = getSeedSurface(surface || kind);
        const baseChance = surf && surf.chance != null
            ? surf.chance
            : Math.max(...ok.map(q => STATUS_SEED_CHANCE[arcStatus(q)] ?? 0.55));
        if (rnd() >= baseChance) return null;
    }
    return ok[Math.floor(rnd() * ok.length) % ok.length];
}

const OBVIOUS_SEED_RULE = {
    faint: 'it must look mundane, tiny, and easily missed; no character notices it or comments on it knowingly',
    noticeable: 'it should be noticeable to an attentive reader yet still ordinary on its face; a character may note it casually, never knowingly',
    pointed: 'it may feel slightly pointed or recurring to an attentive reader, yet still completely unexplained and deniable; no character connects the dots',
};

/** Build the optional reader-only seed prompt block (never includes `q.premise`). */
export function seedBlock(q, kind) {
    const st = q.stages[q.stage];
    const surf = getSeedSurface(kind);
    const qSeeds = Array.isArray(q.seeds) ? q.seeds : [];
    const kinds = qSeeds.filter(s => !surf || !surf.fits.length || surf.fits.includes(s));
    const lab = Object.assign(Object.create(null), Object.fromEntries(SEED_KINDS));
    const obv = OBVIOUS_KEYS.has(st.obviousness) ? st.obviousness : 'faint';
    const recent = (Array.isArray(q.journal) ? q.journal : [])
        .map(j => String((j && j.text) || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(-5)
        .map(t => `"${t.slice(0, 100)}"`);
    const whereHint = surf && surf.hint ? ` (${surf.hint})` : '';
    const dedupLine = recent.length ? `\nAlready planted (DO NOT repeat or closely rephrase; pick a fresh angle): ${recent.join('; ')}.` : '';
    return `READER-ONLY SEED (optional; skip it if it does not fit naturally):
Somewhere in the ordinary content you are writing${whereHint}, include ONE ${obv} background detail that hints at: "${st.brief}".
Allowed forms: ${(kinds.length ? kinds : qSeeds).map(k => lab[k] || k).join(', ')}.${dedupLine}
Hard rules: ${OBVIOUS_SEED_RULE[obv]}; never explain or name what it hints at; no reveals; it must not contradict what anyone knows.
Add to your JSON: "seed": { "where": "which app/chat it is in", "text": "the exact text you used" } (or "seed": null if you skipped it).`;
}

/** Record a planted seed with duplicate rejection and stable `stageId`. */
export function recordSeed(q, seed, { turn, day, kind, mesId = null, stage = null, stageId = null } = {}) {
    if (!q || !seed || typeof seed !== 'object') return false;
    const text = String(seed.text || '').trim().slice(0, 300);
    if (!text) return false;
    if (isDuplicateSeed(q.journal, text)) return false;
    const stIdx = stage != null && Number.isFinite(Number(stage)) ? Number(stage) : q.stage;
    const st = (q.stages || [])[stIdx];
    const resolvedStageId = stageId != null ? stageId : ((st && st.id) || null);
    const surface = resolveSurfaceKey(kind) || String(kind || '');
    q.journal = [...(q.journal || []), {
        at: Date.now(), turn, day, kind, surface,
        stage: stIdx, stageId: resolvedStageId, mesId,
        where: String(seed.where || surface || kind || '').slice(0, 80),
        text,
    }].slice(-100);
    q.lastSeedTurn = turn;
    return true;
}

/* ------------------------------------------------------------------ stage advancement */

/** Read-only check of whether an arc's current stage meets its advance criteria. */
export function evaluateAdvance(q, { storyText = null, matchKeywords = defaultMatchKeywords, env = null, turn = null } = {}) {
    if (!isArcLive(q)) return { ready: false, why: 'not live' };
    const stages = q.stages || [];
    const idx = Number(q.stage) || 0;
    const st = stages[idx];
    if (!st || idx >= stages.length - 1) return { ready: false, why: 'final stage' };
    const mode = ADVANCE_MODE_KEYS.has(st.advanceMode) ? st.advanceMode : 'auto';
    if (mode === 'manual') return { ready: false, why: 'manual only', mode };
    if (turn != null && q.lastAdvanceTurn != null && Number(q.lastAdvanceTurn) === Number(turn)) {
        return { ready: false, why: 'already advanced this turn', mode };
    }
    const minTurns = Math.max(0, Math.floor(Number(st.minTurns) || 0));
    if (minTurns > 0 && turn != null) {
        const base = q.stageTurn != null ? Number(q.stageTurn) : 0;
        const left = minTurns - (Number(turn) - base);
        if (left > 0) return { ready: false, why: `wait ${left} more turn${left === 1 ? '' : 's'}`, mode };
    }
    const hasKw = String(st.advance || '').replace(/[\s,]+/g, '').length > 0;
    const hasTr = Array.isArray(st.triggers) && st.triggers.some(t => t && t.type);
    if (!hasKw && !hasTr) return { ready: false, why: 'no advance rule', mode };
    const kwMode = st.advanceMatch === 'all' ? 'all' : 'any';
    const kwOk = hasKw && storyText != null && !!matchKeywords(st.advance, stripHiddenText(storyText), kwMode);
    const trOk = hasTr && !!env && !!triggersHold(st.triggers, st.trigMatch, env, { lastTurn: q.stageTurn ?? 0 });
    const combine = st.advanceCombine === 'all' && hasKw && hasTr ? 'all' : 'any';
    const ready = combine === 'all' ? (kwOk && trOk) : (kwOk || trOk);
    if (!ready) {
        const why = combine === 'all' ? 'waiting on keywords and triggers' : (hasTr && !hasKw ? 'waiting on triggers' : 'waiting on keywords/triggers');
        return { ready: false, why, mode, kwOk, trOk };
    }
    const nextSt = stages[idx + 1];
    const needsUnlock = !!(nextSt && nextSt.phase === 'climax' && !q.revealUnlocked);
    const source = kwOk && trOk ? 'keywords+triggers' : (kwOk ? 'keywords' : 'triggers');
    const reason = source === 'keywords+triggers' ? 'story keywords and triggers matched' : (source === 'keywords' ? `story matched ${kwMode} keyword (${st.advance.slice(0, 60)})` : 'stage triggers matched');
    return { ready: true, mode, needsUnlock, source, reason, kwOk, trOk, from: idx, to: idx + 1 };
}

/** Advance an arc to `toIndex` (default `q.stage + 1`) and record rollback history. */
export function applyAdvance(q, { to = null, mesId = null, turn = null, unlock = false, manual = false } = {}) {
    if (!q || !Array.isArray(q.stages) || !q.stages.length) return false;
    const from = Number(q.stage) || 0;
    const target = to == null ? from + 1 : Math.max(0, Math.min(q.stages.length - 1, Math.floor(Number(to))));
    if (target === from || target < 0 || target >= q.stages.length) return false;
    const fromSt = q.stages[from];
    const nextSt = q.stages[target];
    if (nextSt && nextSt.phase === 'climax' && !q.revealUnlocked && !unlock) return false;
    if (unlock) q.revealUnlocked = true;
    const fromTurn = q.stageTurn ?? null;
    const fromLastAdvanceTurn = q.lastAdvanceTurn ?? null;
    const fromStatus = q.status;
    q.stage = target;
    if (turn != null) {
        q.stageTurn = turn;
        if (!manual) q.lastAdvanceTurn = turn;
    }
    if (nextSt && nextSt.phase && ARC_STATUS_KEYS.has(nextSt.phase) && (nextSt.phase !== 'climax' || q.revealUnlocked)) {
        q.status = nextSt.phase;
        q.enabled = q.status !== 'dormant' && q.status !== 'resolved';
    }
    q.pendingAdvance = null;
    q.dismissedAdvance = null;
    q.stageHistory = [...(q.stageHistory || []), {
        from, to: target,
        fromStageId: (fromSt && fromSt.id) || null,
        toStageId: (nextSt && nextSt.id) || null,
        fromTurn, fromLastAdvanceTurn, fromStatus,
        mesId, at: Date.now(),
    }].slice(-40);
    return true;
}

/**
 * Evaluate and execute one stage-advance step (never cascades past 1 stage/turn).
 * Returns `{ action: 'none' | 'ask' | 'advanced', pending?, created?, why? }`.
 */
export function stepArcAdvance(q, { storyText = null, matchKeywords = defaultMatchKeywords, env = null, mesId = null, turn = null } = {}) {
    const ev = evaluateAdvance(q, { storyText, matchKeywords, env, turn });
    if (!ev.ready) return { action: 'none', why: ev.why };
    if (ev.mode === 'ask' || ev.needsUnlock) {
        if (q.pendingAdvance && q.pendingAdvance.from === ev.from && q.pendingAdvance.to === ev.to) {
            const updated = q.pendingAdvance.needsUnlock !== ev.needsUnlock;
            q.pendingAdvance.needsUnlock = ev.needsUnlock;
            return { action: 'ask', pending: q.pendingAdvance, created: false, updated };
        }
        if (q.dismissedAdvance && q.dismissedAdvance.from === ev.from && turn != null && q.dismissedAdvance.untilTurn != null && turn < q.dismissedAdvance.untilTurn) {
            return { action: 'none', why: 'dismissed recently' };
        }
        const fromSt = q.stages[ev.from]; const toSt = q.stages[ev.to];
        q.pendingAdvance = {
            from: ev.from, to: ev.to,
            fromStageId: (fromSt && fromSt.id) || null,
            toStageId: (toSt && toSt.id) || null,
            reason: ev.reason, source: ev.source,
            needsUnlock: ev.needsUnlock, mesId, turn, at: Date.now(),
        };
        return { action: 'ask', pending: q.pendingAdvance, created: true };
    }
    const ok = applyAdvance(q, { to: ev.to, mesId, turn, manual: false });
    return ok ? { action: 'advanced', from: ev.from, to: ev.to, reason: ev.reason } : { action: 'none', why: 'blocked' };
}

/** Backward-compatible boolean wrapper for `quests.js` callers. */
export function checkAdvance(q, storyText, matchKeywords = defaultMatchKeywords, { mesId = null, turn = null, env = null } = {}) {
    return stepArcAdvance(q, { storyText, matchKeywords, env, mesId, turn }).action === 'advanced';
}

export function approvePendingAdvance(q, { turn = null, unlock = false } = {}) {
    if (!q || !q.pendingAdvance) return false;
    const p = q.pendingAdvance;
    if (p.from !== q.stage) { q.pendingAdvance = null; return false; }
    return applyAdvance(q, { to: p.to, turn, unlock, manual: true });
}

export function dismissPendingAdvance(q, { turn = null, snoozeTurns = 3 } = {}) {
    if (!q || !q.pendingAdvance) return false;
    const from = q.pendingAdvance.from;
    q.pendingAdvance = null;
    q.dismissedAdvance = { from, untilTurn: turn != null ? Number(turn) + Math.max(1, Number(snoozeTurns) || 3) : null };
    return true;
}

/* ------------------------------------------------------------------ paced narrator hints & rollback */

/** Select arcs whose current stage should emit a paced narrator background hint. */
export function pickNarratorHints(quests, { turn = null, day = null, pov = '', present = [], location = '', max = 2 } = {}) {
    const who = cleanList([...(Array.isArray(present) ? present : []), pov]);
    const loc = String(location || '').trim();
    const out = [];
    for (const q of Array.isArray(quests) ? quests : []) {
        if (!isArcLive(q) || !q.narratorHint) continue;
        const st = (q.stages || [])[q.stage];
        if (!st || !String(st.brief || '').trim()) continue;
        if (st.kind === 'phone') continue;
        if (!inStageWindow(st, day)) continue;
        const sc = effectiveScope(q, st);
        if (sc.targets.length && !who.some(id => sc.targets.includes(id))) continue;
        if (sc.pov && pov !== sc.pov) continue;
        if (sc.places.length && !matchesPlace(sc.places, loc)) continue;
        const every = Math.max(0, Math.floor(Number(q.hintEvery) || 0));
        const sameStage = q.lastHintStage === q.stage;
        if (every > 0) {
            if (sameStage) {
                if (turn == null || (q.lastHintTurn != null && Number(turn) - Number(q.lastHintTurn) < every)) continue;
            } else if (turn != null && q.lastHintTurn != null && Number(turn) - Number(q.lastHintTurn) < 1) {
                continue;
            }
        } else {
            if (sameStage) continue;
            if (turn != null && q.lastHintTurn != null && Number(turn) - Number(q.lastHintTurn) < 1) continue;
        }
        out.push(q);
    }
    return out.slice(0, Math.max(1, Number(max) || 2));
}

const OBVIOUS_HINT_TEXT = {
    faint: brief => `ONE faint, easily missed incidental detail suggesting "${brief}" (no character notices its meaning)`,
    noticeable: brief => `ONE noticeable but ordinary-seeming detail suggesting "${brief}" (a character may glance at it, never explain it or connect dots)`,
    pointed: brief => `ONE pointed, lingering detail suggesting "${brief}" (keep it unexplained and deniable; no character solves or confirms it)`,
};

/** Format paced narrator hints honoring each stage's `obviousness` (never emits `premise`). */
export function formatNarratorHint(hints) {
    const list = (Array.isArray(hints) ? hints : []).filter(q => q && q.stages && q.stages[q.stage] && String(q.stages[q.stage].brief || '').trim());
    if (!list.length) return '';
    const parts = list.map(q => {
        const st = q.stages[q.stage];
        const obv = OBVIOUS_KEYS.has(st.obviousness) ? st.obviousness : 'faint';
        const avoid = (Array.isArray(q.journal) ? q.journal : []).slice(-2).map(j => String((j && j.text) || '').replace(/\s+/g, ' ').trim().slice(0, 70)).filter(Boolean);
        return OBVIOUS_HINT_TEXT[obv](String(st.brief).trim()) + (avoid.length ? `; avoid repeating: ${avoid.map(x => `"${x}"`).join(', ')}` : '');
    });
    return `[Background texture, never explain or resolve it: somewhere natural in the scene, include ${parts.join(' / ')}.]`;
}

/** Record that a narrator hint was delivered on a finished reply (supports rollback). */
export function markNarratorHintShown(q, { turn = null, mesId = null } = {}) {
    if (!q) return false;
    const nextTurn = turn != null ? Number(turn) : null;
    if (q.lastHintStage === q.stage && q.lastHintTurn === nextTurn) return false;
    q.hintHistory = [...(q.hintHistory || []), {
        fromStage: q.lastHintStage ?? null,
        fromTurn: q.lastHintTurn ?? null,
        mesId, at: Date.now(),
    }].slice(-20);
    q.lastHintStage = q.stage;
    if (nextTurn != null) q.lastHintTurn = nextTurn;
    return true;
}

/** Roll back an arc's journal, stage advances, pending advances, and hint markers from `mesId` onward. */
export function rollbackArcFrom(q, mesId) {
    if (!q || !Number.isFinite(mesId)) return false;
    let changed = false;
    if (Array.isArray(q.journal)) {
        const kept = q.journal.filter(j => !(j && j.mesId != null && j.mesId >= mesId));
        if (kept.length !== q.journal.length) {
            q.journal = kept;
            q.lastSeedTurn = kept.length ? Math.max(...kept.map(j => Number(j.turn) || 0)) : null;
            changed = true;
        }
    }
    if (Array.isArray(q.stageHistory)) {
        const undone = q.stageHistory.filter(h => h && h.mesId != null && h.mesId >= mesId);
        if (undone.length) {
            q.stageHistory = q.stageHistory.filter(h => !(h && h.mesId != null && h.mesId >= mesId));
            const maxIdx = Math.max(0, (Array.isArray(q.stages) ? q.stages.length : 1) - 1);
            q.stage = Math.max(0, Math.min(maxIdx, Number(undone[0].from) || 0));
            if ('fromTurn' in undone[0]) q.stageTurn = undone[0].fromTurn;
            if ('fromLastAdvanceTurn' in undone[0]) q.lastAdvanceTurn = undone[0].fromLastAdvanceTurn;
            if (undone[0].fromStatus && ARC_STATUS_KEYS.has(undone[0].fromStatus)) {
                q.status = undone[0].fromStatus;
                q.enabled = q.status !== 'dormant' && q.status !== 'resolved';
            }
            if (q.lastHintStage != null && q.lastHintStage > q.stage) q.lastHintStage = q.stage;
            changed = true;
        }
    }
    if (Array.isArray(q.hintHistory)) {
        const undoneH = q.hintHistory.filter(h => h && h.mesId != null && h.mesId >= mesId);
        if (undoneH.length) {
            q.hintHistory = q.hintHistory.filter(h => !(h && h.mesId != null && h.mesId >= mesId));
            q.lastHintStage = undoneH[0].fromStage ?? null;
            q.lastHintTurn = undoneH[0].fromTurn ?? null;
            changed = true;
        }
    }
    if (q.pendingAdvance && ((q.pendingAdvance.mesId != null && q.pendingAdvance.mesId >= mesId) || q.pendingAdvance.from !== q.stage)) {
        q.pendingAdvance = null;
        changed = true;
    }
    return changed;
}

/* ------------------------------------------------------------------ unified story timeline */

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MM_DD_RE = /^(\d{1,2})[-/](\d{1,2})$/;
const MONTHS = Object.assign(Object.create(null), {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
    sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
});
const MONTH_NAME_RE = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/i;
function makeUtcDate(y, mo, d) {
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return dt;
}
function parseIsoUtc(iso) {
    const m = ISO_RE.exec(String(iso || '').trim());
    return m ? makeUtcDate(+m[1], +m[2], +m[3]) : null;
}
function parseMonthDay(spec) {
    const w = String(spec || '').trim();
    const md = MM_DD_RE.exec(w);
    if (md) {
        const mo = +md[1], d = +md[2];
        return makeUtcDate(2024, mo, d) ? { mo, d, year: null } : null;
    }
    const mn = MONTH_NAME_RE.exec(w);
    if (mn && MONTHS[mn[1].toLowerCase()]) {
        const mo = MONTHS[mn[1].toLowerCase()], d = +mn[2], year = mn[3] ? +mn[3] : null;
        return makeUtcDate(year ?? 2024, mo, d) ? { mo, d, year } : null;
    }
    return null;
}
function fmtIsoUtc(dt) {
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}
function fmtDayLabel(iso, day) {
    const dt = parseIsoUtc(iso);
    if (!dt) return `Day ${day}`;
    return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
function resolveSpecDay(spec, today, baseDt, { minDt = null } = {}) {
    const w = String(spec || '').trim();
    if (!w) return null;
    const dm = /^day\s*(\d+)$/i.exec(w);
    if (dm) return +dm[1];
    const dt = parseIsoUtc(w);
    if (dt && baseDt) return today + Math.round((dt.getTime() - baseDt.getTime()) / 864e5);
    const md = parseMonthDay(w);
    if (md && baseDt) {
        if (md.year != null) {
            const exact = makeUtcDate(md.year, md.mo, md.d);
            return exact ? today + Math.round((exact.getTime() - baseDt.getTime()) / 864e5) : null;
        }
        const anchor = minDt || baseDt;
        const y0 = anchor.getUTCFullYear();
        for (let dy = 0; dy <= 4; dy++) {
            const cand = makeUtcDate(y0 + dy, md.mo, md.d);
            if (cand && cand.getTime() >= anchor.getTime()) return today + Math.round((cand.getTime() - baseDt.getTime()) / 864e5);
        }
    }
    return null;
}

export const TIMELINE_LAYERS = [
    ['beat', '🧩 Beats'],
    ['event', '⏳ Events'],
    ['trigger', '⏰ Triggers'],
    ['calendar', '🗓️ Calendar'],
    ['booking', '📌 Bookings'],
    ['weather', '🌦 Pinned weather'],
    ['photo', '🖼 Armed photos'],
    ['history', '📜 History'],
];

/**
 * Build the unified author Story Timeline combining:
 * - `timing.kind === 'date'` events (deduped against `m.appSchedule` bookings)
 * - `date` and `storyDay` triggers (events, rules, app activity, arc stages)
 * - `publicFeeds.calendar` world dates
 * - `m.appSchedule` / `PHX.schedule` bookings
 * - planned Plot Arc beats (target day/window/date)
 * - author-pinned weather days (`m.weather.days[iso]` with `src === 'user'`)
 * - trigger-armed visual-narrative photos (`armedPhotos`, Phase 4C slot)
 * - history markers (`eventLog`, planted `journal` clues, generated `images`)
 */
export function buildStoryTimeline(m, opts = {}) {
    const {
        back = 6, ahead = 21, includeDisabled = false, includeUnscheduled = true,
        armedPhotos = [], worldCalendarNote = '', nameOf = id => id,
        weatherConds = null, weatherUnit = 'C', calendarAppId = 'calendar',
    } = opts || {};
    const c = (m && m.clock) || {};
    const today = Math.max(1, Math.floor(Number(c.day) || 1));
    const baseDt = parseIsoUtc(c.date);
    const todayDate = baseDt ? fmtIsoUtc(baseDt) : null;
    const startDay = Math.max(1, today - Math.max(0, Math.floor(Number(back) || 0)));
    const endDay = today + Math.max(0, Math.floor(Number(ahead) || 0));
    const dateOf = d => (baseDt ? fmtIsoUtc(new Date(baseDt.getTime() + (d - today) * 864e5)) : null);
    const wxDays = (m && m.weather && m.weather.days) || {};
    const hasOwn = (o, k) => !!(o && k != null && Object.prototype.hasOwnProperty.call(o, k));
    const startDt = baseDt ? new Date(baseDt.getTime() + (startDay - today) * 864e5) : null;
    const fmtTemp = f => {
        if (f == null || f === '' || !Number.isFinite(Number(f))) return '';
        return weatherUnit === 'C' ? `${Math.round((Number(f) - 32) * 5 / 9)}°C` : `${Math.round(Number(f))}°F`;
    };

    const dayMap = new Map();
    const days = [];
    for (let d = startDay; d <= endDay; d++) {
        const date = dateOf(d);
        const rawWx = date && hasOwn(wxDays, date) ? wxDays[date] : null;
        const wc = rawWx && hasOwn(weatherConds, rawWx.cond) ? weatherConds[rawWx.cond] : null;
        const weather = rawWx ? {
            cond: rawWx.cond || '',
            icon: (wc && wc.icon) || '🌦',
            label: (wc && wc.label) || rawWx.cond || '',
            hi: rawWx.hi ?? null,
            lo: rawWx.lo ?? null,
            tempText: rawWx.hi != null ? `${fmtTemp(rawWx.hi)}${rawWx.lo != null ? '/' + fmtTemp(rawWx.lo) : ''}` : '',
            src: rawWx.src || 'model',
            pinned: rawWx.src === 'user',
        } : null;
        const row = { day: d, date, today: d === today, past: d < today, label: fmtDayLabel(date, d), weather, items: [] };
        days.push(row);
        dayMap.set(d, row);
    }

    const beyond = [];
    const unscheduled = [];
    const seen = new Set();
    const counts = Object.fromEntries(TIMELINE_LAYERS.map(([k]) => [k, 0]));
    const placeItem = (dayNum, item, { dateHint = '', allowPast = true } = {}) => {
        const key = `${item.layer}|${item.refKey || item.id || item.title}|${dayNum ?? dateHint}`;
        if (seen.has(key)) return;
        seen.add(key);
        if (dayNum != null && dayMap.has(dayNum)) {
            if (!allowPast && dayNum < today) return;
            dayMap.get(dayNum).items.push(item);
            counts[item.layer] = (counts[item.layer] || 0) + 1;
        } else if (dayNum != null && dayNum > endDay) {
            beyond.push(Object.assign({}, item, { day: dayNum, date: dateOf(dayNum) || dateHint || null }));
            counts[item.layer] = (counts[item.layer] || 0) + 1;
        } else if (dayNum == null && dateHint) {
            beyond.push(Object.assign({}, item, { day: null, date: dateHint }));
            counts[item.layer] = (counts[item.layer] || 0) + 1;
        }
    };
    const placeBySpec = (spec, item, { allowPast = false } = {}) => {
        const w = String(spec || '').trim();
        if (!w) return false;
        const exact = resolveSpecDay(w, today, baseDt, { minDt: allowPast ? startDt : baseDt });
        if (exact != null) {
            placeItem(exact, item, { dateHint: parseIsoUtc(w) ? w : '', allowPast });
            return true;
        }
        let hit = false;
        for (const row of days) {
            if (!allowPast && row.day < today) continue;
            if (dateMatches(w, { day: row.day, date: row.date }, '')) {
                placeItem(row.day, item, { allowPast });
                hit = true;
            }
        }
        if (!hit && !baseDt && (parseIsoUtc(w) || parseMonthDay(w))) {
            placeItem(null, item, { dateHint: w, allowPast });
            return true;
        }
        return hit;
    };

    if (!m || typeof m !== 'object') {
        return { today, todayDate, startDay, endDay, days, beyond, unscheduled, recurring: [], note: '', counts };
    }

    // 1. Pinned weather days (src === 'user'), including per-area overrides
    for (const [iso, rawWx] of Object.entries(wxDays)) {
        if (!rawWx || rawWx.src !== 'user') continue;
        const wc = hasOwn(weatherConds, rawWx.cond) ? weatherConds[rawWx.cond] : null;
        const label = (wc && wc.label) || rawWx.cond || 'Pinned weather';
        const icon = (wc && wc.icon) || '🌦';
        const temps = rawWx.hi != null ? ` (${fmtTemp(rawWx.hi)}${rawWx.lo != null ? '/' + fmtTemp(rawWx.lo) : ''})` : '';
        placeBySpec(iso, {
            layer: 'weather', k: 'weather', icon: '📌', refKey: `wx:${iso}`,
            title: `${icon} ${label}${temps}`, t: `📌 ${icon} ${label}${temps}`,
            sub: 'Author-pinned weather', status: 'pinned',
        }, { allowPast: true });
    }
    const wxAreaDays = (m.weather && m.weather.areaDays && typeof m.weather.areaDays === 'object' && !Array.isArray(m.weather.areaDays)) ? m.weather.areaDays : null;
    if (wxAreaDays) {
        const badArea = new Set([
            '__proto__', 'constructor', 'prototype', 'tostring', 'valueof',
            'hasownproperty', 'isprototypeof', 'propertyisenumerable', 'tolocalestring',
            '__definegetter__', '__definesetter__', '__lookupgetter__', '__lookupsetter__',
        ]);
        for (const [areaKey, bucket] of Object.entries(wxAreaDays)) {
            const ak = String(areaKey || '').trim();
            if (!ak || badArea.has(ak.toLowerCase()) || (ak in Object.prototype)) continue;
            if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) continue;
            for (const [iso, rawWx] of Object.entries(bucket)) {
                if (!rawWx || typeof rawWx !== 'object' || Array.isArray(rawWx) || rawWx.src !== 'user' || !parseIsoUtc(iso)) continue;
                const wc = hasOwn(weatherConds, rawWx.cond) ? weatherConds[rawWx.cond] : null;
                const label = (wc && wc.label) || rawWx.cond || 'Pinned weather';
                const icon = (wc && wc.icon) || '🌦';
                const temps = rawWx.hi != null ? ` (${fmtTemp(rawWx.hi)}${rawWx.lo != null ? '/' + fmtTemp(rawWx.lo) : ''})` : '';
                placeBySpec(iso, {
                    layer: 'weather', k: 'weather', icon: '📌', refKey: `wx:${ak}:${iso}`,
                    title: `${icon} ${label}${temps}`, t: `📌 ${icon} ${label}${temps} · ${ak}`,
                    sub: `Author-pinned weather · ${ak}`, status: 'pinned', area: ak, date: iso,
                }, { allowPast: true });
            }
        }
    }

    // 2. PHX.schedule / m.appSchedule bookings (track evIds to dedupe backing events)
    const bookingEvIds = new Set();
    for (const b of Array.isArray(m.appSchedule) ? m.appSchedule : []) {
        if (!b) continue;
        if (b.status === 'cancelled' && !includeDisabled) continue;
        if (b.evId) bookingEvIds.add(b.evId);
        const who = [b.owner, ...(b.with || [])].filter(Boolean).map(nameOf).join(', ');
        const title = String(b.title || 'Booking');
        const sub = [b.time || '', who, b.appId ? String(b.appId).replace(/^x-/, '') : '', b.status === 'cancelled' ? 'cancelled' : ''].filter(Boolean).join(' · ');
        const item = {
            layer: 'booking', k: 'booking', icon: '📌', refKey: `bk:${b.evId || b.id || title}`,
            title, t: `📌 ${title}${b.time ? ' ' + b.time : ''}`, sub,
            status: b.status || 'booked', eventId: b.evId || '', disabled: b.status === 'cancelled',
        };
        if (posIntOrNull(b.day) != null) placeItem(posIntOrNull(b.day), item, { dateHint: b.date || '', allowPast: true });
        else if (b.date) placeBySpec(b.date, item, { allowPast: true });
    }

    // 3. Dated events (timing.kind === 'date')
    const datedEvDays = new Set();
    for (const ev of Array.isArray(m.events) ? m.events : []) {
        if (!ev || bookingEvIds.has(ev.id)) continue;
        if (!ev.enabled && !includeDisabled) continue;
        if (!ev.timing || ev.timing.kind !== 'date' || !ev.timing.when) continue;
        const specs = String(ev.timing.when).split(/;|,(?!\s*\d{4}\b)/).map(x => x.trim()).filter(Boolean);
        for (const sp of specs) {
            const dNum = resolveSpecDay(sp, today, baseDt);
            if (dNum != null) datedEvDays.add(`${ev.id}|${dNum}`);
            placeBySpec(sp, {
                layer: 'event', k: 'soon', icon: '⏳', refKey: `ev:${ev.id}`,
                title: ev.name || ev.id, t: `⏳ ${ev.name || ev.id}`,
                sub: [ev.mode || '', ev.reach || '', ev.enabled ? '' : 'off'].filter(Boolean).join(' · '),
                status: ev.enabled ? 'armed' : 'off', disabled: !ev.enabled,
                eventId: ev.id, arcId: ev.arcId || '',
            }, { allowPast: false });
        }
    }

    // 4. Shared date / storyDay triggers across events, rules, appCadence, and arc stages
    const collectTriggers = (holderType, holderId, holderName, triggers, enabled, extra = {}) => {
        if (!enabled && !includeDisabled) return;
        for (const tr of Array.isArray(triggers) ? triggers : []) {
            if (!tr || (tr.type !== 'date' && tr.type !== 'storyDay')) continue;
            if (tr.type === 'date' && tr.when) {
                const dNum = resolveSpecDay(tr.when, today, baseDt);
                if (holderType === 'event' && dNum != null && datedEvDays.has(`${holderId}|${dNum}`)) continue;
                placeBySpec(tr.when, Object.assign({
                    layer: 'trigger', k: 'trig', icon: '⏰', refKey: `tr:${holderType}:${holderId}:${tr.id || tr.when}`,
                    title: holderName, t: `⏰ ${holderName} (${tr.when})`,
                    sub: `${holderType} trigger · on ${tr.when}${enabled ? '' : ' · off'}`,
                    status: enabled ? 'armed' : 'off', disabled: !enabled,
                }, extra), { allowPast: false });
            } else if (tr.type === 'storyDay') {
                const n = posIntOrNull(tr.n);
                if (n == null) continue;
                if (holderType === 'event' && datedEvDays.has(`${holderId}|${n}`)) continue;
                const opText = tr.op === 'eq' ? `on Day ${n}` : tr.op === 'lte' ? `until Day ${n}` : `from Day ${n}`;
                placeItem(n, Object.assign({
                    layer: 'trigger', k: 'trig', icon: '⏰', refKey: `tr:${holderType}:${holderId}:${tr.id || (tr.op + n)}`,
                    title: holderName, t: `⏰ ${holderName} (${opText})`,
                    sub: `${holderType} trigger · ${opText}${enabled ? '' : ' · off'}`,
                    status: enabled ? 'armed' : 'off', disabled: !enabled,
                }, extra), { allowPast: false });
            }
        }
    };
    for (const ev of Array.isArray(m.events) ? m.events : []) {
        if (!ev || bookingEvIds.has(ev.id)) continue;
        collectTriggers('event', ev.id, ev.name || ev.id, ev.triggers, !!ev.enabled, { eventId: ev.id, arcId: ev.arcId || '' });
    }
    for (const r of Array.isArray(m.rules) ? m.rules : []) {
        if (!r) continue;
        const rTrigs = [...((r.when && Array.isArray(r.when.triggers)) ? r.when.triggers : []), ...(Array.isArray(r.triggers) ? r.triggers : [])];
        collectTriggers('rule', r.id, r.name || r.id, rTrigs, r.enabled !== false, { ruleId: r.id });
    }
    for (const cd of Array.isArray(m.appCadence) ? m.appCadence : []) {
        if (!cd) continue;
        collectTriggers('cadence', cd.id, `App activity: ${cd.space || cd.id}`, cd.triggers, !!cd.enabled, { cadenceId: cd.id });
    }

    // 5. Public world calendar (publicFeeds[calendarAppId])
    const calKey = String(calendarAppId || 'calendar');
    const calItems = (m.publicFeeds && hasOwn(m.publicFeeds, calKey) && Array.isArray(m.publicFeeds[calKey])) ? m.publicFeeds[calKey] : [];
    calItems.forEach((it, i) => {
        if (!it || typeof it !== 'object') return;
        const title = String(it.title || it.text || '').trim();
        if (!title) return;
        const item = {
            layer: 'calendar', k: 'cal', icon: '🗓️', refKey: `cal:${it._id || (title + '|' + (it.date || it.day || i))}`,
            title, t: `🗓️ ${title}`,
            sub: [it.kind || '', it.body || ''].filter(Boolean).join(' · ').slice(0, 140),
            status: 'public',
        };
        if (it.date) placeBySpec(it.date, item, { allowPast: true });
        else if (posIntOrNull(it.day) != null) placeItem(posIntOrNull(it.day), item, { allowPast: true });
    });

    // 6. Planned Plot Arc beats + stage triggers + planted clue history
    for (const q of Array.isArray(m.quests) ? m.quests : []) {
        if (!q) continue;
        const aStatus = arcStatus(q);
        const live = isArcLive(q);
        const curIdx = Number(q.stage) || 0;
        (q.stages || []).forEach((st, i) => {
            if (!st) return;
            const beatLabel = `${q.name}: ${st.name || `Beat ${i + 1}`}`;
            if (i >= curIdx && i < q.stages.length - 1) {
                collectTriggers('beat', `${q.id}:${st.id || i}`, `${beatLabel} (advance)`, st.triggers, live, { arcId: q.id, stageId: st.id || '', stageIndex: i });
            }
            const td = posIntOrNull(st.targetDay);
            const we = posIntOrNull(st.windowEnd);
            const tDate = String(st.targetDate || '').trim();
            const isDone = aStatus === 'resolved' || i < curIdx;
            const isCur = !isDone && i === curIdx;
            const kindIcon = st.kind === 'narrative' ? '📖' : st.kind === 'phone' ? '📱' : '🧩';
            const sc = effectiveScope(q, st);
            const winText = td != null && we != null && we > td ? `Days ${td}–${we}` : '';
            const resolvedDay = td != null ? td : (tDate ? resolveSpecDay(tDate, today, baseDt) : null);
            const endRef = we != null ? we : resolvedDay;
            let bStatus = isDone ? 'done' : (!live ? aStatus : (isCur ? 'current' : 'upcoming'));
            if (isCur && live && endRef != null && today > endRef) bStatus = 'overdue';
            const sub = [
                winText, bStatus,
                st.phase === 'climax' && !q.revealUnlocked ? '🔒 unlock needed' : '',
                sc.pov ? `POV ${nameOf(sc.pov)}` : '',
                sc.targets.length ? sc.targets.map(nameOf).join(', ') : '',
                sc.places.length ? sc.places.join(', ') : '',
            ].filter(Boolean).join(' · ');
            const item = {
                layer: 'beat', k: 'beat', icon: kindIcon, refKey: `beat:${q.id}:${st.id || i}`,
                title: beatLabel, t: `${kindIcon} ${beatLabel}${winText ? ` (${winText})` : ''}`,
                sub, status: bStatus, disabled: !live,
                arcId: q.id, stageId: st.id || '', stageIndex: i,
                windowEnd: we, beatKind: st.kind || 'both',
            };
            if (td != null || tDate) {
                if (!live && aStatus === 'resolved' && !includeDisabled) return;
                if (isCur && live && resolvedDay != null && resolvedDay < startDay && (bStatus === 'overdue' || (we != null && we >= startDay))) {
                    const note = winText ? '' : `target Day ${resolvedDay}`;
                    const pinned = Object.assign({}, item, {
                        origDay: resolvedDay,
                        pinnedFromPast: true,
                        sub: [note, item.sub].filter(Boolean).join(' · '),
                    });
                    placeItem(today, pinned, { dateHint: tDate, allowPast: true });
                } else if (td != null) placeItem(td, item, { dateHint: tDate, allowPast: true });
                else placeBySpec(tDate, item, { allowPast: true });
            } else if (includeUnscheduled && live && i >= curIdx) {
                unscheduled.push(item);
            }
        });
        if (!q.journalHidden) {
            (q.journal || []).forEach((j, i) => {
                const jd = posIntOrNull(j && j.day);
                if (jd == null) return;
                placeItem(jd, {
                    layer: 'history', k: 'clue', icon: '🧩', refKey: `clue:${q.id}:${j.at || i}:${j.turn || 0}:${i}`,
                    title: `Clue (${q.name})`, t: `🧩 clue (${q.name})`,
                    sub: [j.where || '', String(j.text || '').slice(0, 80)].filter(Boolean).join(' · '),
                    status: 'planted', arcId: q.id,
                }, { allowPast: true });
            });
        }
    }

    // 7. Trigger-armed visual-narrative photos (shared TRIGGER_TYPES contract)
    for (const ph of Array.isArray(armedPhotos) ? armedPhotos : []) {
        if (!ph || typeof ph !== 'object') continue;
        if (ph.revealState === 'released' && !includeDisabled) continue;
        if (ph.triggerFired && ph.triggerOnce !== false && !includeDisabled) continue;
        const label = String(ph.title || ph.desc || ph.id || 'Armed photo').slice(0, 80);
        const stageNum = Number.isInteger(ph.stage) && ph.stage >= 0 ? ph.stage : null;
        const evIds = Array.isArray(ph.eventIds) ? ph.eventIds.filter(Boolean).map(String) : [];
        const arc = ph.arcId && Array.isArray(m.quests) ? m.quests.find(q => q && q.id === ph.arcId) : null;
        const arcStage = arc && Array.isArray(arc.stages)
            ? (ph.stageId ? arc.stages.find(s => s && s.id === ph.stageId) : (stageNum != null ? arc.stages[stageNum] : null))
            : null;
        // ph.stage is 0-based (matching arc.stages[stageNum] and q.stage); display 1-based like Beat i + 1.
        const arcLabel = ph.arcName || (arc ? arc.name : ph.arcId);
        const arcSub = ph.arcId ? `${arcLabel}${stageNum != null ? ` · stage ${stageNum + 1}` : ''}` : '';
        const mk = (suffix, extraSub) => ({
            layer: 'photo', k: 'photo', icon: '🖼', refKey: `ph:${ph.assetId || ph.id || label}:${suffix}`,
            title: label, t: `🖼 ${label}`,
            sub: [ph.triggerAction || 'armed', extraSub, arcSub, ph.revealState || ''].filter(Boolean).join(' · '),
            status: ph.triggerFired ? 'fired' : (ph.revealState || 'armed'),
            photoId: ph.id || '', assetId: ph.assetId || '',
            arcId: ph.arcId || '', stage: stageNum, stageId: ph.stageId || (arcStage && arcStage.id) || '',
            eventIds: evIds,
        });
        let hasDateSpec = false;
        const d0 = posIntOrNull(ph.day ?? ph.notBefore);
        if (d0 != null) { hasDateSpec = true; placeItem(d0, mk('day', `from Day ${d0}`), { allowPast: false }); }
        if (ph.date) { hasDateSpec = true; placeBySpec(ph.date, mk('date', `on ${ph.date}`), { allowPast: false }); }
        const trs = Array.isArray(ph.triggers) ? ph.triggers.filter(Boolean) : [];
        for (const tr of trs) {
            if (tr.type === 'date' && tr.when) { hasDateSpec = true; placeBySpec(tr.when, mk(tr.id || tr.when, `on ${tr.when}`), { allowPast: false }); }
            else if (tr.type === 'storyDay' && posIntOrNull(tr.n) != null) {
                hasDateSpec = true;
                const n = posIntOrNull(tr.n);
                const opText = tr.op === 'eq' ? `on Day ${n}` : tr.op === 'lte' ? `until Day ${n}` : `from Day ${n}`;
                placeItem(n, mk(tr.id || (tr.op + n), opText), { allowPast: false });
            }
        }
        if (!hasDateSpec && arcStage) {
            const std = posIntOrNull(arcStage.targetDay);
            if (std != null) { hasDateSpec = true; placeItem(std, mk('arc', `beat Day ${std}`), { allowPast: false }); }
            else if (arcStage.targetDate) { hasDateSpec = true; placeBySpec(arcStage.targetDate, mk('arc', `beat ${arcStage.targetDate}`), { allowPast: false }); }
        }
        if (!hasDateSpec && includeUnscheduled && trs.length) {
            const condSummary = trs.map(t => t.type).slice(0, 3).join(ph.triggerMatch === 'any' ? ' or ' : ' + ');
            unscheduled.push(mk('cond', condSummary));
            counts.photo = (counts.photo || 0) + 1;
        }
    }

    // 8. Fired events & generated image counts (history)
    for (const l of Array.isArray(m.eventLog) ? m.eventLog : []) {
        const ld = posIntOrNull(l && l.day);
        if (ld == null) continue;
        placeItem(ld, {
            layer: 'history', k: 'fired', icon: '📣', refKey: `log:${l.id || (l.name + l.at)}`,
            title: l.name || 'Event', t: `📣 ${l.name || 'Event'}`,
            sub: String(l.summary || '').slice(0, 120), status: 'fired', eventId: l.eventId || '',
        }, { allowPast: true });
    }
    const picsByDay = new Map();
    for (const v of Object.values(m.images || {})) {
        const pd = posIntOrNull(v && v.day);
        if (pd != null) picsByDay.set(pd, (picsByDay.get(pd) || 0) + 1);
    }
    for (const [pd, n] of picsByDay) {
        placeItem(pd, {
            layer: 'history', k: 'pic', icon: '🎨', refKey: `pics:${pd}`,
            title: `${n} picture${n > 1 ? 's' : ''}`, t: `🎨 ${n} picture${n > 1 ? 's' : ''}`,
            sub: 'Generated image(s)', status: 'done',
        }, { allowPast: true });
    }

    const LAYER_RANK = { weather: 0, beat: 1, booking: 2, event: 3, trigger: 4, calendar: 5, photo: 6, history: 7 };
    const cmp = (a, b) => (LAYER_RANK[a.layer] ?? 9) - (LAYER_RANK[b.layer] ?? 9) || String(a.title).localeCompare(String(b.title));
    for (const row of days) row.items.sort(cmp);
    beyond.sort((a, b) => (a.day ?? 1e9) - (b.day ?? 1e9) || String(a.date || '').localeCompare(String(b.date || '')) || cmp(a, b));

    const recurring = (m.events || [])
        .filter(ev => ev && ev.enabled && ev.timing && ['every', 'timeOfDay', 'random'].includes(ev.timing.kind))
        .map(ev => ev.name);
    const note = worldCalendarNote ? 'World calendar: ' + String(worldCalendarNote).slice(0, 200) : '';
    return { today, todayDate, startDay, endDay, days, beyond, unscheduled, recurring, note, counts };
}

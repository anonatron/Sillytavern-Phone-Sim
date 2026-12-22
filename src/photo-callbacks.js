// Living-world Photo-Bank Callbacks (zero extra AI calls):
// cooldown store & lifecycle, shared-with-them helpers, privacy/epistemic-gated
// eligibility & weighting, randomized prompt nudges, O(n) [CALLBACK] DSL parser,
// script resolver, and Social feed callback validator.
// Imported helpers are called strictly inside functions (no top-level cycle).

import {
    REVEAL_STATES,
    getPhotoState,
    resolveAssetOwner,
    resolveAssetSubjects,
    resolveCharRef,
    effectiveHolderIds,
    effectiveNeverRefs,
    photoStateKey,
} from './asset-manifest.js';
import { detectSecretLeaks, stripHiddenText } from './epistemic.js';
import {
    parseCallbackToken,
    findCallbackTokens,
    extractCallbackIds,
    formatCallbackToken,
} from './callback-dsl.js';

export { parseCallbackToken, findCallbackTokens, extractCallbackIds, formatCallbackToken };

const BAD_KEYS = new Set([
    '__proto__', 'constructor', 'prototype', 'toString', 'valueOf',
    'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString',
    '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);
const BAD_KEYS_LOWER = new Set([...BAD_KEYS].map(k => k.toLowerCase()));
const SYSTEM_SENDERS = new Set(['shared', 'unknown', 'public', 'system', 'narrator', '__none__']);
const EVENT_LINE_TAGS = new Set([
    'DAY', 'CALL', 'ALERT', 'BLOCK', 'BLOCKED', 'UNSENT', 'DRAFT', 'LOC', 'CRACK',
    'WEATHER', 'FX', 'APP', 'NEWS', 'SEARCH', 'WORK', 'NOTE', 'POST', 'JOBS', 'GUILD',
    'TXTT', 'TYPING', 'SOCEVT', 'STATUS', 'EVENT', 'CALLBACK', 'QUOTE', 'SHARE', 'VOICE',
]);
const PUBLIC_EVENT_TAGS = new Set(['POST', 'NEWS', 'JOBS', 'GUILD']);
const PUBLIC_APP_IDS = new Set(['social', 'news', 'forum', 'jobs', 'guild', 'calendar']);
const SAFE_NEW_IMG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const DIRECT_SURFACE_PREFIXES = new Set(['d', 'dm', 'offlife', 'outreach', 'phone', 'social', 'expand', 'reply', 'chat']);
const GROUP_SURFACE_PREFIXES = new Set(['g', 'group']);

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)
    && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
function isBadKey(raw) {
    if (typeof raw !== 'string') return true;
    const t = raw.trim();
    if (!t) return true;
    if (BAD_KEYS.has(t) || BAD_KEYS_LOWER.has(t.toLowerCase())) return true;
    return t in Object.prototype;
}
function safeCopyPlain(src) {
    const out = {};
    if (!isPlain(src)) return out;
    for (const k of Object.keys(src)) {
        if (!isBadKey(k)) out[k] = src[k];
    }
    return out;
}
const safeStr = v => (typeof v === 'string' ? v : (typeof v === 'number' ? String(v) : ''));
function sliceSafe(str, maxLen) {
    const s = typeof str === 'string' ? str : safeStr(str);
    let n = Math.max(0, Math.floor(maxLen));
    if (s.length <= n) return s;
    if (n > 0) {
        const hi = s.charCodeAt(n - 1);
        const lo = s.charCodeAt(n);
        if (hi >= 0xD800 && hi <= 0xDBFF && lo >= 0xDC00 && lo <= 0xDFFF) n -= 1;
    }
    return s.slice(0, n);
}
function toList(val) {
    if (Array.isArray(val)) return val;
    if (val instanceof Set) return [...val];
    return (val !== undefined && val !== null && val !== '') ? [val] : [];
}
function fnv8(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
}
const slugId = s => safeStr(s).toLowerCase().replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 40);
const normEv = s => safeStr(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
const normGroup = s => safeStr(s).toUpperCase().replace(/[^A-Z0-9]+/g, '');
const stripOuterQuotes = s => safeStr(s).trim().replace(/^["“”']+|["“”']+$/g, '');
const isQuote = ch => ch === '"' || ch === '\u201C' || ch === '\u201D';
const isHws = ch => ch === ' ' || ch === '\t';

export const CALLBACK_BASE_KINDS = Object.freeze(['photo', 'selfie', 'post', 'news', 'scene']);
export const CALLBACK_MEME_KINDS = Object.freeze(['meme', 'reaction']);
export const CALLBACK_SHAREABLE_KINDS = Object.freeze([...CALLBACK_BASE_KINDS, ...CALLBACK_MEME_KINDS]);
const BASE_KIND_SET = new Set(CALLBACK_BASE_KINDS);
const MEME_KIND_SET = new Set(CALLBACK_MEME_KINDS);

export const DEFAULT_PHOTO_CALLBACKS = Object.freeze({
    enabled: true,
    groupChance: 0.25,
    dmChance: 0.15,
    socialChance: 0.30,
    cooldownTurns: 4,
    maxPicks: 2,
    includeShared: true,
    includeMemes: true,
    minAgeTurns: 1,
    allowUnusedBank: true,
    badge: true,
});

export const PHOTO_CALLBACK_CAPS = Object.freeze({
    byPhoto: 500,
    bySurface: 200,
    history: 120,
});

const MAX_REF_LEN = 120;
const MAX_STAMP_LEN = 48;
const MAX_CAPTION_LEN = 200;
const MAX_MEME_LEN = 160;
const MAX_SURFACE_LEN = 120;

/* ------------------------------------------------------------------ Settings */

function strictNum(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    if (typeof val === 'string') {
        const s = val.trim();
        if (!s) return null;
        const n = Number(s);
        return Number.isFinite(n) ? n : null;
    }
    return null;
}

function clampFloat(val, min, max, fallback) {
    const n = strictNum(val);
    if (n === null) return fallback;
    return Math.max(min, Math.min(max, n));
}

function clampInt(val, min, max, fallback) {
    const n = strictNum(val);
    if (n === null) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
}

function nonNegIntOrNull(val) {
    const n = strictNum(val);
    if (n === null || n < 0) return null;
    return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(n));
}

/** Normalize and strictly clamp `DEFAULTS.photos.callbacks` (accepts callbacks obj or full settings). */
export function normalizeCallbackSettings(raw) {
    let src = isPlain(raw) ? raw : null;
    if (src && isPlain(src.photos) && !hasOwn(src, 'groupChance')) {
        src = isPlain(src.photos.callbacks) ? src.photos.callbacks : null;
    } else if (src && isPlain(src.photos) && isPlain(src.photos.callbacks)) {
        src = src.photos.callbacks;
    } else if (src && hasOwn(src, 'callbacks') && !hasOwn(src, 'groupChance')) {
        src = isPlain(src.callbacks) ? src.callbacks : null;
    }
    const d = DEFAULT_PHOTO_CALLBACKS;
    if (!src) return Object.assign({}, d);
    const bool = (k, fb) => (hasOwn(src, k) && typeof src[k] === 'boolean' ? src[k] : fb);
    return {
        enabled: bool('enabled', d.enabled),
        groupChance: clampFloat(src.groupChance, 0, 1, d.groupChance),
        dmChance: clampFloat(src.dmChance, 0, 1, d.dmChance),
        socialChance: clampFloat(src.socialChance, 0, 1, d.socialChance),
        cooldownTurns: clampInt(src.cooldownTurns, 0, 50, d.cooldownTurns),
        maxPicks: clampInt(src.maxPicks, 1, 3, d.maxPicks),
        includeShared: bool('includeShared', d.includeShared),
        includeMemes: bool('includeMemes', d.includeMemes),
        minAgeTurns: clampInt(src.minAgeTurns, 0, 50, d.minAgeTurns),
        allowUnusedBank: bool('allowUnusedBank', d.allowUnusedBank),
        badge: bool('badge', d.badge),
    };
}

/* ------------------------------------------------------------------ Store & Lifecycle */

function cleanPhotoKey(raw) {
    if (typeof raw !== 'string' && typeof raw !== 'number') return '';
    const s = sliceSafe(String(raw).replace(/[\u0000-\u001f\u007f]+/g, '').trim().toLowerCase(), 160).trim();
    return (!s || isBadKey(s)) ? '' : s;
}

function cleanSurfaceKey(raw) {
    if (typeof raw !== 'string' && typeof raw !== 'number') return '';
    const full = String(raw).replace(/[\u0000-\u001f\u007f]+/g, '').trim();
    if (!full || isBadKey(full)) return '';
    let s = full;
    if (full.length > MAX_SURFACE_LEN) {
        const lastColon = full.lastIndexOf(':');
        let truncatedOnPlus = false;
        if (lastColon > 0 && full.indexOf('+', lastColon + 1) > lastColon) {
            const prevColon = full.lastIndexOf(':', lastColon - 1);
            const seg = full.slice(prevColon + 1, lastColon).toLowerCase();
            if (DIRECT_SURFACE_PREFIXES.has(seg) || GROUP_SURFACE_PREFIXES.has(seg)) {
                const suffix = `+~${fnv8(full)}`;
                const budget = MAX_SURFACE_LEN - suffix.length;
                if (budget > lastColon + 1) {
                    const head = sliceSafe(full, budget);
                    const cutAt = full[head.length] === '+' ? head.length : head.lastIndexOf('+');
                    if (cutAt > lastColon + 1) {
                        s = full.slice(0, cutAt) + suffix;
                        truncatedOnPlus = true;
                    }
                }
            }
        }
        if (!truncatedOnPlus) s = sliceSafe(full, MAX_SURFACE_LEN).trim();
    }
    return (!s || isBadKey(s)) ? '' : s;
}

function cleanCharKey(raw) {
    if (typeof raw !== 'string' && typeof raw !== 'number') return '';
    const s = sliceSafe(String(raw).replace(/[\u0000-\u001f\u007f]+/g, '').trim(), 64).trim();
    return (!s || isBadKey(s)) ? '' : s;
}

function capTurnMap(mapObj, max) {
    const entries = Object.entries(mapObj);
    if (entries.length <= max) return mapObj;
    const indexed = entries.map(([k, v], i) => ({ k, v, i }));
    indexed.sort((a, b) => (a.v - b.v) || (a.i - b.i));
    const kept = indexed.slice(-max);
    kept.sort((a, b) => a.i - b.i);
    const out = {};
    for (const row of kept) {
        if (!isBadKey(row.k)) out[row.k] = row.v;
    }
    return out;
}

/** Return a fresh empty `m.photoCallbacks` cooldown store. */
export function emptyPhotoCallbacks() {
    return { lastTurn: null, byPhoto: {}, bySurface: {}, history: [] };
}

/** Non-mutating, capped, `BAD_KEYS`-safe normalizer for `m.photoCallbacks`. */
export function normalizePhotoCallbacks(raw) {
    const out = emptyPhotoCallbacks();
    if (!isPlain(raw)) return out;
    out.lastTurn = nonNegIntOrNull(raw.lastTurn);
    if (isPlain(raw.byPhoto)) {
        const bp = {};
        for (const k of Object.keys(raw.byPhoto)) {
            if (isBadKey(k)) continue;
            const ck = cleanPhotoKey(k);
            if (!ck) continue;
            const t = nonNegIntOrNull(raw.byPhoto[k]);
            if (t === null) continue;
            bp[ck] = hasOwn(bp, ck) ? Math.max(bp[ck], t) : t;
        }
        out.byPhoto = capTurnMap(bp, PHOTO_CALLBACK_CAPS.byPhoto);
    }
    if (isPlain(raw.bySurface)) {
        const bs = {};
        for (const k of Object.keys(raw.bySurface)) {
            if (isBadKey(k)) continue;
            const ck = cleanSurfaceKey(k);
            if (!ck) continue;
            const t = nonNegIntOrNull(raw.bySurface[k]);
            if (t === null) continue;
            bs[ck] = hasOwn(bs, ck) ? Math.max(bs[ck], t) : t;
        }
        out.bySurface = capTurnMap(bs, PHOTO_CALLBACK_CAPS.bySurface);
    }
    if (Array.isArray(raw.history)) {
        const hist = [];
        for (let i = raw.history.length - 1; i >= 0 && hist.length < PHOTO_CALLBACK_CAPS.history; i--) {
            const h = raw.history[i];
            if (!isPlain(h)) continue;
            const id = cleanPhotoKey(h.id);
            if (!id) continue;
            const by = cleanCharKey(h.by);
            const surface = cleanSurfaceKey(h.surface);
            const turn = nonNegIntOrNull(h.turn) ?? 0;
            const at = nonNegIntOrNull(h.at) ?? 0;
            hist.push({ id, by, surface, turn, at });
        }
        hist.reverse();
        out.history = hist;
    }
    return out;
}

/** Read-only normalized snapshot of `m.photoCallbacks` (never mutates `m`). */
export function getPhotoCallbacks(m) {
    if (!m || typeof m !== 'object' || !hasOwn(m, 'photoCallbacks') || !isPlain(m.photoCallbacks)) {
        return emptyPhotoCallbacks();
    }
    return normalizePhotoCallbacks(m.photoCallbacks);
}

/** True when a `photoCallbacks` store contains any recorded cooldown or history entry. */
export function isMeaningfulPhotoCallbacks(raw) {
    if (!isPlain(raw)) return false;
    if (nonNegIntOrNull(raw.lastTurn) !== null) return true;
    if (isPlain(raw.byPhoto) && Object.keys(raw.byPhoto).some(k => !isBadKey(k) && cleanPhotoKey(k) && nonNegIntOrNull(raw.byPhoto[k]) !== null)) return true;
    if (isPlain(raw.bySurface) && Object.keys(raw.bySurface).some(k => !isBadKey(k) && cleanSurfaceKey(k) && nonNegIntOrNull(raw.bySurface[k]) !== null)) return true;
    if (Array.isArray(raw.history) && raw.history.some(h => isPlain(h) && !!cleanPhotoKey(h.id))) return true;
    return false;
}

function hasNestedSurface(rest) {
    const colon = rest.indexOf(':');
    if (colon <= 0) return false;
    const p = rest.slice(0, colon).toLowerCase();
    return p === 'c' || GROUP_SURFACE_PREFIXES.has(p) || DIRECT_SURFACE_PREFIXES.has(p);
}

function rewritePair(rest, oldId, newId, minParts = 1) {
    const parts = rest.split('+').filter(Boolean);
    if (!parts.includes(oldId)) return rest;
    const next = [...new Set(parts.map(x => (x === oldId ? newId : x)))].sort();
    if (next.length < minParts) return '';
    return next.join('+');
}

function rewriteSurfaceKey(key, oldId, newId, depth = 0) {
    if (typeof key !== 'string' || !key || depth > 3) return key;
    const colon = key.indexOf(':');
    if (colon < 0) return key;
    const pre = key.slice(0, colon);
    const low = pre.toLowerCase();
    const rest = key.slice(colon + 1);
    if (low === 'c') {
        const sub = rewriteSurfaceKey(rest, oldId, newId, depth + 1);
        return sub ? `${pre}:${sub}` : '';
    }
    if (GROUP_SURFACE_PREFIXES.has(low)) {
        if (hasNestedSurface(rest)) {
            const sub = rewriteSurfaceKey(rest, oldId, newId, depth + 1);
            return sub ? `${pre}:${sub}` : '';
        }
        if (rest.includes('+')) {
            const joined = rewritePair(rest, oldId, newId, 2);
            return joined ? `${pre}:${joined}` : '';
        }
        return key;
    }
    if (DIRECT_SURFACE_PREFIXES.has(low)) {
        if (hasNestedSurface(rest)) {
            const sub = rewriteSurfaceKey(rest, oldId, newId, depth + 1);
            return sub ? `${pre}:${sub}` : '';
        }
        if (rest === oldId) return `${pre}:${newId}`;
        if (rest.includes('+')) {
            const joined = rewritePair(rest, oldId, newId, 1);
            return joined ? `${pre}:${joined}` : '';
        }
    }
    return key;
}

/** Returns `{ action: 'keep' | 'drop' | 'rewrite', key }` when pruning/resetting a character. */
function classifySurfaceForChar(key, charId, { shrinkGroups = true, depth = 0 } = {}) {
    if (typeof key !== 'string' || !key || depth > 3) return { action: 'keep', key };
    const colon = key.indexOf(':');
    if (colon < 0) return { action: 'keep', key };
    const pre = key.slice(0, colon);
    const low = pre.toLowerCase();
    const rest = key.slice(colon + 1);
    if (low === 'c') {
        const sub = classifySurfaceForChar(rest, charId, { shrinkGroups, depth: depth + 1 });
        return sub.action === 'rewrite' ? { action: 'rewrite', key: `${pre}:${sub.key}` } : (sub.action === 'drop' ? { action: 'drop', key: '' } : { action: 'keep', key });
    }
    if (GROUP_SURFACE_PREFIXES.has(low)) {
        if (hasNestedSurface(rest)) {
            const sub = classifySurfaceForChar(rest, charId, { shrinkGroups, depth: depth + 1 });
            return sub.action === 'rewrite' ? { action: 'rewrite', key: `${pre}:${sub.key}` } : (sub.action === 'drop' ? { action: 'drop', key: '' } : { action: 'keep', key });
        }
        if (rest.includes('+')) {
            const parts = rest.split('+').filter(Boolean);
            if (!parts.includes(charId)) return { action: 'keep', key };
            if (!shrinkGroups) return { action: 'drop', key: '' };
            const rem = [...new Set(parts.filter(x => x !== charId))].sort();
            if (rem.length < 2) return { action: 'drop', key: '' };
            return { action: 'rewrite', key: `${pre}:${rem.join('+')}` };
        }
        return { action: 'keep', key };
    }
    if (DIRECT_SURFACE_PREFIXES.has(low)) {
        if (hasNestedSurface(rest)) {
            const sub = classifySurfaceForChar(rest, charId, { shrinkGroups, depth: depth + 1 });
            return sub.action === 'rewrite' ? { action: 'rewrite', key: `${pre}:${sub.key}` } : (sub.action === 'drop' ? { action: 'drop', key: '' } : { action: 'keep', key });
        }
        if (rest === charId) return { action: 'drop', key: '' };
        if (rest.includes('+') && rest.split('+').includes(charId)) return { action: 'drop', key: '' };
    }
    return { action: 'keep', key };
}

function recomputeLastTurn(store) {
    let max = null;
    const bump = v => { if (typeof v === 'number' && Number.isFinite(v) && (max === null || v > max)) max = v; };
    for (const v of Object.values(store.byPhoto)) bump(v);
    for (const v of Object.values(store.bySurface)) bump(v);
    for (const h of store.history) bump(h.turn);
    return max;
}

/** Rewrite character ID references inside `m.photoCallbacks` (for rename/merge). */
export function rewritePhotoCallbacksCharId(m, oldId, newId) {
    if (!m || typeof m !== 'object' || !isPlain(m.photoCallbacks)) return false;
    const from = cleanCharKey(oldId);
    const to = cleanCharKey(newId);
    if (!from || !to || from === to) return false;
    const store = normalizePhotoCallbacks(m.photoCallbacks);
    let changed = false;
    let droppedSurf = false;
    const nextSurf = {};
    for (const [k, v] of Object.entries(store.bySurface)) {
        const nk = cleanSurfaceKey(rewriteSurfaceKey(k, from, to));
        if (!nk) { changed = true; droppedSurf = true; continue; }
        if (nk !== k) changed = true;
        nextSurf[nk] = hasOwn(nextSurf, nk) ? Math.max(nextSurf[nk], v) : v;
    }
    store.bySurface = capTurnMap(nextSurf, PHOTO_CALLBACK_CAPS.bySurface);
    for (const h of store.history) {
        if (h.by === from) { h.by = to; changed = true; }
        const ns = cleanSurfaceKey(rewriteSurfaceKey(h.surface, from, to));
        if (ns !== h.surface) { h.surface = ns; changed = true; }
    }
    if (changed) {
        if (droppedSurf) store.lastTurn = recomputeLastTurn(store);
        m.photoCallbacks = store;
    }
    return changed;
}

function bumpMax(map, key, val) {
    if (!key) return;
    if (map[key] === undefined || val > map[key]) map[key] = val;
}

function removeCharCallbacks(m, charId, { shrinkGroups }) {
    if (!m || typeof m !== 'object' || !isPlain(m.photoCallbacks)) return false;
    const cid = cleanCharKey(charId);
    if (!cid) return false;
    const store = normalizePhotoCallbacks(m.photoCallbacks);
    let changed = false;
    const nextSurf = {};
    for (const [k, v] of Object.entries(store.bySurface)) {
        const res = classifySurfaceForChar(k, cid, { shrinkGroups });
        if (res.action === 'drop') { changed = true; continue; }
        const nk = res.action === 'rewrite' ? cleanSurfaceKey(res.key) : k;
        if (!nk) { changed = true; continue; }
        if (nk !== k) changed = true;
        nextSurf[nk] = hasOwn(nextSurf, nk) ? Math.max(nextSurf[nk], v) : v;
    }
    store.bySurface = nextSurf;
    const removedPhotoMax = Object.create(null);
    const remainingPhotoMax = Object.create(null);
    const removedSurfMax = Object.create(null);
    const remainingSurfMax = Object.create(null);
    const nextHist = [];
    for (const h of store.history) {
        const res = classifySurfaceForChar(h.surface, cid, { shrinkGroups });
        if (h.by === cid || res.action === 'drop') {
            bumpMax(removedPhotoMax, h.id, h.turn);
            if (res.action === 'keep' && h.surface) bumpMax(removedSurfMax, h.surface, h.turn);
            else if (res.action === 'rewrite') bumpMax(removedSurfMax, cleanSurfaceKey(res.key), h.turn);
            changed = true;
            continue;
        }
        if (res.action === 'rewrite') {
            h.surface = cleanSurfaceKey(res.key);
            changed = true;
        }
        nextHist.push(h);
        bumpMax(remainingPhotoMax, h.id, h.turn);
        if (h.surface) bumpMax(remainingSurfMax, h.surface, h.turn);
    }
    store.history = nextHist;
    for (const pid of Object.keys(removedPhotoMax)) {
        if (!hasOwn(store.byPhoto, pid)) continue;
        if (removedPhotoMax[pid] < store.byPhoto[pid]) continue;
        if (remainingPhotoMax[pid] !== undefined) store.byPhoto[pid] = remainingPhotoMax[pid];
        else delete store.byPhoto[pid];
    }
    for (const sk of Object.keys(removedSurfMax)) {
        if (!hasOwn(store.bySurface, sk)) continue;
        if (removedSurfMax[sk] < store.bySurface[sk]) continue;
        if (remainingSurfMax[sk] !== undefined) store.bySurface[sk] = remainingSurfMax[sk];
        else delete store.bySurface[sk];
    }
    if (changed) {
        store.lastTurn = recomputeLastTurn(store);
        m.photoCallbacks = store;
    }
    return changed;
}

/** Remove a deleted character's callback history and direct surface cooldowns (shrinking `+` group keys). */
export function prunePhotoCallbacksChar(m, charId) {
    return removeCharCallbacks(m, charId, { shrinkGroups: true });
}

/**
 * Reset a character's callback cooldowns/history on `resetChar` (`mode`: `'all'|'history'|'phone'`).
 * Other modes such as `'apps'` and `'profile'` are intentional no-ops (matching `memory.js`).
 */
export function resetPhotoCallbacksChar(m, charId, mode = 'all') {
    if (mode !== undefined && mode !== null && typeof mode !== 'string') return false;
    const md = (mode == null || mode === '' ? 'all' : mode).trim().toLowerCase();
    if (md !== 'all' && md !== 'history' && md !== 'phone') return false;
    return removeCharCallbacks(m, charId, { shrinkGroups: false });
}

/** Record callback cooldowns and history ONLY on actual emitted use. Returns count recorded. */
export function recordCallbackUse(m, entries, opts = {}) {
    if (!m || typeof m !== 'object') return 0;
    const o = isPlain(opts) ? opts : {};
    const list = Array.isArray(entries) ? entries : (entries ? [entries] : []);
    if (!list.length) return 0;
    const valid = [];
    const curTurn = nonNegIntOrNull(o.turn) ?? nonNegIntOrNull(m.turn) ?? 0;
    const ts = nonNegIntOrNull(o.now) ?? Date.now();
    for (const entry of list) {
        const obj = typeof entry === 'string' ? { id: entry } : (isPlain(entry) ? entry : null);
        if (!obj) continue;
        const id = cleanPhotoKey(obj.id);
        if (!id) continue;
        const by = cleanCharKey(obj.by);
        const surface = cleanSurfaceKey(obj.surface);
        const eTurn = nonNegIntOrNull(obj.turn) ?? curTurn;
        const eAt = nonNegIntOrNull(obj.at) ?? ts;
        valid.push({ id, by, surface, turn: eTurn, at: eAt });
    }
    if (!valid.length) return 0;
    const store = getPhotoCallbacks(m);
    const seenPhoto = new Set();
    const seenSurf = new Set();
    let seenLast = false;
    for (const v of valid) {
        if (!hasOwn(store.byPhoto, v.id) || (!seenPhoto.has(v.id) && store.byPhoto[v.id] > curTurn)) {
            store.byPhoto[v.id] = v.turn;
        } else {
            store.byPhoto[v.id] = Math.max(store.byPhoto[v.id], v.turn);
        }
        seenPhoto.add(v.id);
        if (v.surface) {
            if (!hasOwn(store.bySurface, v.surface) || (!seenSurf.has(v.surface) && store.bySurface[v.surface] > curTurn)) {
                store.bySurface[v.surface] = v.turn;
            } else {
                store.bySurface[v.surface] = Math.max(store.bySurface[v.surface], v.turn);
            }
            seenSurf.add(v.surface);
        }
        if (store.lastTurn === null || (!seenLast && store.lastTurn > curTurn)) {
            store.lastTurn = v.turn;
        } else {
            store.lastTurn = Math.max(store.lastTurn, v.turn);
        }
        seenLast = true;
        store.history.push(v);
    }
    store.byPhoto = capTurnMap(store.byPhoto, PHOTO_CALLBACK_CAPS.byPhoto);
    store.bySurface = capTurnMap(store.bySurface, PHOTO_CALLBACK_CAPS.bySurface);
    store.history = store.history.slice(-PHOTO_CALLBACK_CAPS.history);
    m.photoCallbacks = store;
    return valid.length;
}

/* ------------------------------------------------------------------ Shared-with-them Helpers */

function itemLookupKeys(it) {
    if (!isPlain(it)) return [];
    const out = [];
    const seen = new Set();
    const add = v => {
        if (typeof v !== 'string' && typeof v !== 'number') return;
        const k = String(v).trim().toLowerCase();
        if (!k || isBadKey(k) || seen.has(k)) return;
        seen.add(k);
        out.push(k);
    };
    add(it.id);
    add(it.key);
    add(it.assetId);
    if (Array.isArray(it.aliases)) for (const a of it.aliases) add(a);
    return out;
}

function usesForItem(it, uses) {
    if (!uses || !isPlain(it)) return [];
    const keys = itemLookupKeys(it);
    if (!keys.length) return [];
    const isMap = uses instanceof Map;
    if (!isMap && !isPlain(uses)) return [];
    const seen = new Set();
    const out = [];
    for (const k of keys) {
        const list = isMap ? uses.get(k) : (hasOwn(uses, k) ? uses[k] : null);
        if (!Array.isArray(list)) continue;
        for (const u of list) {
            if (!u || typeof u !== 'object' || seen.has(u)) continue;
            seen.add(u);
            out.push(u);
        }
    }
    return out;
}

function normChar(m, raw) {
    if (typeof raw !== 'string' && typeof raw !== 'number') return '';
    const s = String(raw).trim();
    if (!s || isBadKey(s)) return '';
    if (s === 'shared') return 'shared';
    const resolved = m ? resolveCharRef(m, s) : '';
    const out = resolved || s;
    return isBadKey(out) ? '' : out;
}

function isUseHiddenFor(m, cid, u) {
    if (!m || !isPlain(m.hiddenChats) || !hasOwn(m.hiddenChats, cid)) return false;
    if (u.how !== 'sent' || !u.ckey) return false;
    const hid = m.hiddenChats[cid];
    if (!isPlain(hid) || !hasOwn(hid, u.ckey) || hid[u.ckey] == null) return false;
    const ord = strictNum(u.order);
    const cutoff = strictNum(hid[u.ckey]);
    return ord !== null && cutoff !== null && ord <= cutoff;
}

function canTrustUseBy(m, u, by) {
    const how = typeof u.how === 'string' ? u.how.trim().toLowerCase() : '';
    if (how === 'app' || how === 'news') return false;
    if (how === 'posted') {
        const uOwner = normChar(m, u.owner);
        return !!(uOwner && by === uOwner);
    }
    if (how === 'taken') {
        const uOwner = normChar(m, u.owner);
        return !uOwner || by === uOwner;
    }
    return how === 'sent' || how === '';
}

function isShareablePrivateUse(u) {
    if (!u || typeof u !== 'object' || u.pub === true) return false;
    const how = typeof u.how === 'string' ? u.how.trim().toLowerCase() : '';
    return how !== 'app' && how !== 'news';
}

function useIncludesChar(m, u, cid) {
    if (!isShareablePrivateUse(u)) return false;
    const by = normChar(m, u.by);
    if (by && by === cid && canTrustUseBy(m, u, by)) return true;
    return Array.isArray(u.members) && u.members.some(x => normChar(m, x) === cid);
}

/** Return the set of character IDs who hold `it` or share a non-public `photoUses` entry for it. */
export function sharedWithIds(it, { m = null, ps = undefined, uses = null } = {}) {
    const out = new Set();
    if (!isPlain(it)) return out;
    const state = ps === undefined ? getPhotoState(m, it) : ps;
    for (const hid of effectiveHolderIds(it, m, state)) {
        if (hid && !SYSTEM_SENDERS.has(hid) && !isBadKey(hid)) out.add(hid);
    }
    for (const u of usesForItem(it, uses)) {
        if (!isShareablePrivateUse(u)) continue;
        const by = normChar(m, u.by);
        if (by && !SYSTEM_SENDERS.has(by) && canTrustUseBy(m, u, by) && !isUseHiddenFor(m, by, u)) out.add(by);
        if (Array.isArray(u.members)) {
            for (const mem of u.members) {
                const mid = normChar(m, mem);
                if (mid && !SYSTEM_SENDERS.has(mid) && !isUseHiddenFor(m, mid, u)) out.add(mid);
            }
        }
    }
    return out;
}

/**
 * True when `charId` holds `it` (`effectiveHolderIds`) or appears as a trusted `u.by` / in `u.members`
 * on a non-public `photoUses` entry (not deleted on that phone). Optionally matches `owner === 'shared'`.
 */
export function isSharedWithChar(it, charId, { m = null, ps = undefined, uses = null, includeOwnerShared = false } = {}) {
    if (!isPlain(it)) return false;
    const cid = normChar(m, charId);
    if (!cid || SYSTEM_SENDERS.has(cid) || isBadKey(cid)) return false;
    const state = ps === undefined ? getPhotoState(m, it) : ps;
    const holders = effectiveHolderIds(it, m, state);
    if (holders.has(cid)) return true;
    if (includeOwnerShared && resolveAssetOwner(it, m) === 'shared') return true;
    for (const u of usesForItem(it, uses)) {
        if (!isShareablePrivateUse(u)) continue;
        if (isUseHiddenFor(m, cid, u)) continue;
        if (useIncludesChar(m, u, cid)) return true;
    }
    return false;
}

/** Helper for `photoSheet`: true when `it` is owned by `near`, `owner === 'shared'`, or shared with anyone in `near`. */
export function photoSheetMatchesNear(it, near, { m = null, ps = undefined, uses = null, owner = undefined, includeShared = true } = {}) {
    if (!isPlain(it)) return false;
    const nearSet = near instanceof Set ? near : new Set(Array.isArray(near) ? near.filter(Boolean) : (near ? [near] : []));
    const normNear = new Set();
    for (const cid of nearSet) {
        const nc = normChar(m, cid);
        if (nc) normNear.add(nc);
    }
    const ow = owner !== undefined ? owner : resolveAssetOwner(it, m);
    const normOw = ow ? normChar(m, ow) : '';
    if (ow && (nearSet.has(ow) || normNear.has(ow) || (normOw && normNear.has(normOw)))) return true;
    if (!includeShared) return false;
    if (ow === 'shared') return true;
    if (!normNear.size) return false;
    const state = ps === undefined ? getPhotoState(m, it) : ps;
    const shared = sharedWithIds(it, { m, ps: state, uses });
    if (!shared.size) return false;
    for (const cid of normNear) {
        if (shared.has(cid)) return true;
    }
    return false;
}

/* ------------------------------------------------------------------ Eligibility & Weighting */

function defaultContainsArcPremise(m, text) {
    if (!m || !text) return false;
    const hay = String(text).replace(/\s+/g, ' ').trim().toLowerCase();
    if (!hay) return false;
    const check = raw => {
        const p = String(raw || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (p.length >= 4 && hay.includes(p)) return true;
        for (const seg of String(raw || '').split(/[.;\n]+/)) {
            const s = seg.replace(/\s+/g, ' ').trim().toLowerCase();
            if (s.length >= 8 && hay.includes(s)) return true;
        }
        return false;
    };
    for (const q of Array.isArray(m.quests) ? m.quests : []) {
        if (q && q.premise && check(q.premise)) return true;
    }
    for (const t of Array.isArray(m.lockedThreads) ? m.lockedThreads : []) {
        if (typeof t === 'string') {
            const idx = t.indexOf('::');
            if (idx >= 0 && check(t.slice(idx + 2))) return true;
        } else if (t && typeof t === 'object' && t.premise && check(t.premise)) {
            return true;
        }
    }
    for (const t of Array.isArray(m.threads) ? m.threads : []) {
        if (!t || typeof t !== 'object' || !t.locked) continue;
        if (t.premise && check(t.premise)) return true;
        if (t.text && check(t.text)) return true;
    }
    return false;
}

const FILTER_TAG_RE = /<filter\b[^>]*\/>|<filter\b[^>]*>[\s\S]*?(?:<\/filter>|$)/gi;

function stripAllHidden(str) {
    let cur = safeStr(str);
    for (let pass = 0; pass < 4; pass++) {
        const next = stripHiddenText(cur).replace(FILTER_TAG_RE, '');
        if (next === cur) break;
        cur = next;
    }
    return cur;
}

function flattenHiddenMarkers(str) {
    return safeStr(str)
        .replace(/<\/?\s*(?:think|filter)\b[^>]*>?/gi, ' ')
        .replace(/[<>]/g, ' ')
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function splitIdentifierWords(str) {
    return safeStr(str)
        .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
        .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
        .replace(/(\p{L})(\p{N})/gu, '$1 $2')
        .replace(/(\p{N})(\p{L})/gu, '$1 $2')
        .replace(/[_/.\-]+/g, ' ');
}

function cleanPromptText(str, maxLen) {
    const cleaned = stripAllHidden(str)
        .replace(/[\u0000-\u001f\u007f\r\n]+/g, ' ')
        .replace(/[\[\]|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return sliceSafe(cleaned, maxLen).trim();
}

function cleanStampText(str) {
    return cleanTokenText(str, MAX_STAMP_LEN);
}

function cleanTokenText(str, maxLen) {
    const cleaned = stripAllHidden(str)
        .replace(/[\u0000-\u001f\u007f|\[\]"“”\r\n]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return sliceSafe(cleaned, maxLen).trim();
}

function textHasLeak(raw, { m, it = null, leakAud, isPublic, hasSpoiler, premiseFn }) {
    const s = safeStr(raw);
    if (!s.trim()) return false;
    const stripped = stripAllHidden(s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    const flat = flattenHiddenMarkers(s);
    const sampleSet = new Set();
    const addSample = v => { if (v) sampleSet.add(v); };
    addSample(stripped);
    addSample(flat);
    if (flat && /[\[\]|]/.test(flat)) {
        addSample(flat.replace(/[\[\]|]+/g, ' ').replace(/\s+/g, ' ').trim());
    }
    if (s.includes('<')) {
        addSample(
            s.replace(/<\/?\s*(?:think|filter)\b/gi, ' ')
                .replace(/[<>]/g, ' ')
                .replace(/[\u0000-\u001f\u007f]+/g, ' ')
                .replace(/\s+/g, ' ')
                .trim(),
        );
    }
    const cast = (m && isPlain(m.cast)) ? m.cast : null;
    for (const sample of sampleSet) {
        if (typeof hasSpoiler === 'function') {
            try { if (hasSpoiler(sample, it)) return true; }
            catch (_e) { return true; }
        }
        try { if (premiseFn(m, sample)) return true; }
        catch (_e) { return true; }
        if (cast && detectSecretLeaks(sample, cast, { audience: leakAud, isPublic }).length > 0) return true;
    }
    return false;
}

function textHasLeakPair(raw, cleaned, leakCtx) {
    if (raw && textHasLeak(raw, leakCtx)) return true;
    if (cleaned && cleaned !== raw && textHasLeak(cleaned, leakCtx)) return true;
    return false;
}

function hasBadRefChar(s) {
    for (let i = 0; i < s.length; i++) {
        const code = s.charCodeAt(i);
        if (code < 0x20 || code === 0x7f) return true;
        const ch = s[i];
        if (ch === '[' || ch === ']' || ch === '|' || isQuote(ch)) return true;
    }
    return false;
}

function isWithinWindow(curTurn, lastTurn, limit) {
    if (!(limit > 0) || lastTurn === null || lastTurn === undefined) return false;
    const age = curTurn - lastTurn;
    return age >= 0 && age < limit;
}

function isHiddenCharObj(c) {
    if (!c || typeof c !== 'object') return false;
    if (c.hideFromMe === true) return true;
    if (c.mystery && typeof c.mystery === 'object' && c.mystery.hideFromMe && !c.mystery.revealed) return true;
    return false;
}

function isHiddenCharRef(m, raw) {
    if (!m || !isPlain(m.cast) || typeof raw !== 'string') return false;
    const s = raw.trim();
    if (!s || s === 'shared' || isBadKey(s)) return false;
    const id = normChar(m, s);
    if (id && hasOwn(m.cast, id) && isHiddenCharObj(m.cast[id])) return true;
    if (hasOwn(m.cast, s) && isHiddenCharObj(m.cast[s])) return true;
    for (const c of Object.values(m.cast)) {
        if (c && typeof c === 'object' && (c.uid === s || (Array.isArray(c.mergedUids) && c.mergedUids.includes(s))) && isHiddenCharObj(c)) {
            return true;
        }
    }
    return false;
}

function isExcludedPhotoFlags(obj) {
    if (!obj || typeof obj !== 'object') return false;
    if (obj.hidden || obj.userHidden || obj.locked || obj.deleted || obj.purged || obj.hideFromMe || obj.ignore) return true;
    if (obj.deletedAt != null) return true;
    const status = safeStr(obj.status).trim().toLowerCase();
    if (status === 'deleted' || status === 'inbox') return true;
    const album = safeStr(obj.album).trim().toLowerCase();
    if (album === 'deleted' || album === 'hidden') return true;
    const role = safeStr(obj.role).trim().toLowerCase();
    if (role === 'ignore' || role === 'hidden') return true;
    if (safeStr(obj.revealState).trim().toLowerCase() === 'hidden') return true;
    if (safeStr(obj.defaultRevealState).trim().toLowerCase() === 'hidden') return true;
    return false;
}

function senderPhotoExclusions(m, senderId) {
    const excluded = new Set();
    let captions = null;
    if (!m || !isPlain(m.appState) || !hasOwn(m.appState, senderId)) return { excluded, captions };
    const st = m.appState[senderId];
    if (!isPlain(st) || !isPlain(st.photos)) return { excluded, captions };
    const ph = st.photos;
    const addEx = v => {
        const k = safeStr(v).trim().toLowerCase();
        if (k && !isBadKey(k)) excluded.add(k);
    };
    for (const field of ['hidden', 'deleted', 'purged']) {
        const arr = ph[field];
        if (!Array.isArray(arr)) continue;
        for (const entry of arr) {
            if (typeof entry === 'string' || typeof entry === 'number') {
                addEx(entry);
            } else if (isPlain(entry)) {
                for (const fk of ['img', 'id', 'key', 'assetId']) {
                    if (hasOwn(entry, fk)) addEx(entry[fk]);
                }
            }
        }
    }
    if (isPlain(ph.captions)) {
        captions = new Map();
        for (const k of Object.keys(ph.captions)) {
            if (isBadKey(k) || typeof ph.captions[k] !== 'string') continue;
            const lk = k.trim().toLowerCase();
            if (!lk || isBadKey(lk)) continue;
            const list = captions.get(lk);
            if (list) list.push(ph.captions[k]);
            else captions.set(lk, [ph.captions[k]]);
        }
    }
    return { excluded, captions };
}

function checkSender(m, rawSender, { mode, noPhoneContent, ignoreActivity, allowEntity = false }) {
    const sid = normChar(m, rawSender);
    if (!sid || SYSTEM_SENDERS.has(sid) || isBadKey(sid)) return { ok: false, id: '', weight: 0 };
    if (!m || !isPlain(m.cast) || !hasOwn(m.cast, sid) || !isPlain(m.cast[sid])) return { ok: false, id: sid, weight: 0 };
    const c = m.cast[sid];
    if (c.pending === true || c.kind === 'mystery' || c.noPhoneContent === true || isHiddenCharObj(c)) {
        return { ok: false, id: sid, weight: 0 };
    }
    const isAllowedEntity = allowEntity === true && c.kind === 'entity';
    if (!isAllowedEntity) {
        if (typeof noPhoneContent === 'function') {
            try { if (noPhoneContent(sid)) return { ok: false, id: sid, weight: 0 }; }
            catch (_e) { return { ok: false, id: sid, weight: 0 }; }
        } else if (c.kind === 'npc' || c.kind === 'entity' || c.hasPhone === false) {
            return { ok: false, id: sid, weight: 0 };
        }
    }
    if (mode === 'group' || mode === 'social') {
        const field = mode === 'group' ? 'groups' : 'social';
        const rawAct = (isPlain(c.activity) && hasOwn(c.activity, field)) ? strictNum(c.activity[field]) : null;
        const act = rawAct !== null ? Math.max(0, Math.min(100, rawAct)) : 50;
        if (!ignoreActivity && act === 0) return { ok: false, id: sid, weight: 0 };
        return { ok: true, id: sid, weight: 0.25 + (act / 100) * 1.75 };
    }
    return { ok: true, id: sid, weight: 1 };
}

function collectItems(items) {
    if (!items || typeof items === 'string') return [];
    if (Array.isArray(items)) return items;
    if (items instanceof Map) return [...items.values()];
    if (typeof items[Symbol.iterator] === 'function') return Array.from(items);
    return [];
}

function tokenizeWords(val, minLen = 2) {
    const src = Array.isArray(val) ? val.map(safeStr).join(' ') : safeStr(val);
    return src.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= minLen);
}

function buildNormalizedNeverMap(neverMap, m, { includeRules = false } = {}) {
    const out = new Map();
    const add = (rawKey, vals) => {
        const k = safeStr(rawKey).trim().toLowerCase();
        if (!k || isBadKey(k)) return;
        const arr = Array.isArray(vals) ? vals : (vals instanceof Set ? [...vals] : null);
        if (!arr || !arr.length) return;
        let list = out.get(k);
        if (!list) { list = []; out.set(k, list); }
        for (const v of arr) list.push(v);
    };
    if (neverMap instanceof Map) {
        for (const [k, v] of neverMap.entries()) add(k, v);
    } else if (isPlain(neverMap)) {
        for (const k of Object.keys(neverMap)) {
            if (!isBadKey(k)) add(k, neverMap[k]);
        }
    }
    if (includeRules && m && Array.isArray(m.rules)) {
        const castEntries = isPlain(m.cast) ? Object.entries(m.cast) : [];
        for (const r of m.rules) {
            if (!isPlain(r) || !isPlain(r.then)) continue;
            const t = r.then;
            if (t.action !== 'photo' || typeof t.photo !== 'string' || !t.photo.trim()) continue;
            const ids = [];
            if (Array.isArray(t.never)) for (const v of t.never) ids.push(v);
            const netId = typeof t.neverNet === 'string' ? t.neverNet.trim() : '';
            if (netId && !isBadKey(netId)) {
                for (const [cid, c] of castEntries) {
                    if (!isPlain(c) || !isPlain(c.networks)) continue;
                    if (hasOwn(c.networks, netId) && c.networks[netId]) ids.push(c.id || cid);
                }
            }
            if (ids.length) add(t.photo, ids);
        }
    }
    return out;
}

function effectiveNeverList(it, m, ps, normNeverMap) {
    const keys = new Set(itemLookupKeys(it));
    const psk = photoStateKey(it);
    if (psk) {
        const low = safeStr(psk).trim().toLowerCase();
        if (low && !isBadKey(low)) keys.add(low);
    }
    const raw = [];
    if (normNeverMap && normNeverMap.size) {
        for (const k of keys) {
            const list = normNeverMap.get(k);
            if (list) for (const v of list) raw.push(v);
        }
    }
    for (const v of effectiveNeverRefs(it, m, ps)) raw.push(v);
    const out = [];
    const seen = new Set();
    for (const v of raw) {
        const id = normChar(m, v);
        if (id && !seen.has(id)) { seen.add(id); out.push(id); }
    }
    return out;
}

function builtinReleaseAllowed(it, m, ps, nowEvSet) {
    if (safeStr(it.revealState).trim().toLowerCase() === 'hidden') return false;
    if (ps && safeStr(ps.revealState).trim().toLowerCase() === 'hidden') return false;
    const explicitState = (ps && REVEAL_STATES.includes(ps.revealState))
        ? ps.revealState
        : (REVEAL_STATES.includes(it.revealState) ? it.revealState : (REVEAL_STATES.includes(it.defaultRevealState) ? it.defaultRevealState : ''));
    if (explicitState === 'locked') return false;
    const isReleased = explicitState === 'released' || (!explicitState && !!it.released);
    if (isReleased) return true;
    const offeredToAi = !!((ps && ps.offeredToAi) || it.offeredToAi);
    if (offeredToAi) return true;
    const evList = [...new Set([...(Array.isArray(it.eventIds) ? it.eventIds : []), it.eventId].map(normEv).filter(Boolean))];
    const isNow = evList.some(ev => nowEvSet.has(ev));
    if (isNow) return true;
    const hasTriggers = Array.isArray(it.triggers) && it.triggers.length > 0;
    const psExplicitHeld = !!(ps && ps.revealState === 'held');
    if (evList.length) {
        const log = (m && Array.isArray(m.eventLog)) ? m.eventLog : [];
        const fired = evList.some(ev => log.some(l => l && (normEv(l.eventId) === ev || (Array.isArray(l.eventIds) && l.eventIds.some(x => normEv(x) === ev)))));
        if (!fired) return false;
        if (psExplicitHeld || ((!explicitState || explicitState === 'held') && hasTriggers && !(ps && ps.triggerFired))) return false;
        return true;
    }
    if (it.role === 'event') return false;
    if (explicitState === 'held' || (!explicitState && hasTriggers)) return false;
    return true;
}

function gateOk(res) {
    if (res && typeof res === 'object') return res.ok === true;
    return res === true;
}

function inferMode(mode, isPublic, audIds, senderIds) {
    if (isPublic || mode === 'social') return 'social';
    if (mode === 'group' || mode === 'dm') return mode;
    const combined = new Set([...senderIds, ...audIds]);
    return combined.size > 2 ? 'group' : 'dm';
}

function defaultSurfaceKey(mode, senderIds, audIds) {
    if (mode === 'social') return 'social';
    const ids = [...new Set([...senderIds, ...audIds])].filter(Boolean).sort();
    return ids.length ? `${mode}:${ids.join('+')}` : mode;
}

function formatUseWhere(u, senderId, nameOf, m) {
    if (!u || typeof u !== 'object' || u.how === 'taken') return '';
    if (u.group || u.how !== 'sent') return safeStr(u.title).trim();
    const seen = new Set();
    const others = [];
    for (const x of Array.isArray(u.members) ? u.members : []) {
        const id = normChar(m, x);
        if (id && id !== senderId && !seen.has(id)) { seen.add(id); others.push(id); }
    }
    if (!others.length) return '';
    const label = id => {
        if (typeof nameOf !== 'function') return String(id);
        try { return safeStr(nameOf(id)) || String(id); }
        catch (_e) { return String(id); }
    };
    return others.map(label).join(' & ');
}

function eventLabelsFor(it, eventNameByNorm) {
    const out = [];
    if (it.eventLabel) out.push(safeStr(it.eventLabel));
    const raw = [...(Array.isArray(it.eventIds) ? it.eventIds : []), it.eventId].filter(Boolean);
    for (const ev of raw) {
        const s = safeStr(ev);
        if (!s) continue;
        out.push(s, s.replace(/[_/.-]+/g, ' '), splitIdentifierWords(s));
        const nm = eventNameByNorm.get(normEv(s));
        if (nm) out.push(nm);
    }
    return out;
}

/**
 * Compute eligible, privacy/epistemic-gated, weighted Photo-Bank callback candidates.
 * Never mutates `m` and never exposes `narrativeNote` or `prompt`.
 * Pass `allowSelf: true` only for explicit Notes-to-self threads (otherwise empty or
 * self-only `audience` fails closed on `private`, `never`, and secret names).
 */
export function eligibleCallbackPool(opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const m = o.m;
    if (!m || typeof m !== 'object') return [];
    const cfg = normalizeCallbackSettings(o.settings);
    const hasGate = typeof o.pictureGate === 'function';
    if (o.requireGate && !hasGate) return [];

    const rawSenders = toList(o.senders != null ? o.senders : o.sender);
    const normSenderIds = [...new Set(rawSenders.map(x => normChar(m, x)).filter(x => x && !SYSTEM_SENDERS.has(x)))];
    const audRaw = toList(o.audience);
    const baseAudIds = [...new Set(audRaw.map(x => normChar(m, x)).filter(x => x && x !== 'shared'))];
    const pub = o.isPublic === true || o.mode === 'social';
    const mode = inferMode(o.mode, pub, baseAudIds, normSenderIds);
    const allowSelf = o.allowSelf === true;
    const unknownAudience = o.unknownAudience === true;
    const audIds = (!pub && mode === 'group') ? [...new Set([...baseAudIds, ...normSenderIds])] : baseAudIds;
    const surfaceKey = cleanSurfaceKey(o.surface);
    const curTurn = nonNegIntOrNull(o.turn) ?? nonNegIntOrNull(m.turn) ?? 0;
    const store = getPhotoCallbacks(m);

    if (!o.ignoreCooldown && !o.ignoreSurfaceCooldown && cfg.cooldownTurns > 0 && surfaceKey && hasOwn(store.bySurface, surfaceKey)) {
        if (isWithinWindow(curTurn, store.bySurface[surfaceKey], cfg.cooldownTurns)) return [];
    }

    const validSenders = [];
    const seenSenders = new Set();
    for (const rs of rawSenders) {
        const chk = checkSender(m, rs, {
            mode,
            noPhoneContent: o.noPhoneContent,
            ignoreActivity: !!o.ignoreActivity,
            allowEntity: o.allowEntity === true,
        });
        if (!chk.ok || seenSenders.has(chk.id)) continue;
        seenSenders.add(chk.id);
        validSenders.push(Object.assign(chk, senderPhotoExclusions(m, chk.id)));
    }
    if (!validSenders.length) return [];

    const rawItems = collectItems(o.items);
    if (!rawItems.length) return [];

    const evIdsRaw = [o.eventId, ...toList(o.eventIds)].map(safeStr).filter(Boolean);
    const nowEvSet = new Set(evIdsRaw.map(normEv).filter(Boolean));
    const eventNameByNorm = new Map();
    const hiddenEventSet = new Set();
    if (Array.isArray(m.events)) {
        for (const ev of m.events) {
            if (!isPlain(ev) || !ev.id) continue;
            const nk = normEv(ev.id);
            if (!nk) continue;
            if (ev.hideFromMe === true || (isPlain(ev.alert) && ev.alert.hideFromMe === true)) hiddenEventSet.add(nk);
            const label = safeStr(ev.name || ev.label).trim();
            if (label) eventNameByNorm.set(nk, label);
        }
    }
    if (Array.isArray(m.eventLog)) {
        for (const l of m.eventLog) {
            if (!isPlain(l)) continue;
            if (!(l.hideFromMe === true || (isPlain(l.alert) && l.alert.hideFromMe === true))) continue;
            const k0 = normEv(l.eventId);
            if (k0) hiddenEventSet.add(k0);
            if (Array.isArray(l.eventIds)) {
                for (const x of l.eventIds) {
                    const kx = normEv(x);
                    if (kx) hiddenEventSet.add(kx);
                }
            }
        }
    }
    const hiddenArcSet = new Set();
    if (Array.isArray(m.quests)) {
        for (const q of m.quests) {
            if (!isPlain(q) || !q.id || q.hideFromMe !== true) continue;
            const ak = normEv(q.id);
            if (ak) hiddenArcSet.add(ak);
            const al = safeStr(q.id).trim().toLowerCase();
            if (al) hiddenArcSet.add(al);
        }
    }

    const normNeverMap = buildNormalizedNeverMap(o.neverMap, m, { includeRules: !o.neverMap && !hasGate });
    const queryWords = new Set([...tokenizeWords(o.tags, 2), ...tokenizeWords(o.query, 2)]);
    const premiseFn = typeof o.containsArcPremise === 'function' ? o.containsArcPremise : defaultContainsArcPremise;
    const curDay = strictNum(m.clock && m.clock.day) ?? 0;
    const gateOpts = { audience: audIds, isPublic: pub, neverMap: o.neverMap || undefined, eventId: o.eventId || '', eventIds: evIdsRaw };

    const out = [];
    const seenItemById = new Set();
    for (const it of rawItems) {
        if (!isPlain(it) || it.dupOf) continue;
        const idRaw = typeof it.id === 'string' ? it.id.trim() : '';
        const idLow = cleanPhotoKey(idRaw);
        if (!idRaw || !idLow) continue;
        if (it.src === 'sprite' || it.hidden) continue;
        if (seenItemById.has(idLow)) continue;
        seenItemById.add(idLow);
        if (idRaw.length > MAX_REF_LEN || hasBadRefChar(idRaw) || /\s/.test(idRaw) || isBadKey(idRaw)) continue;
        if (it.circuit === 'other' || it.circuit === 'inbox' || it.notHere === true) continue;
        const kind = safeStr(it.kind).trim().toLowerCase();
        if (!BASE_KIND_SET.has(kind) && !(cfg.includeMemes && MEME_KIND_SET.has(kind))) continue;
        if (isExcludedPhotoFlags(it)) continue;

        const ps = getPhotoState(m, it);
        if (ps && isExcludedPhotoFlags(ps)) continue;
        const explicitState = (ps && REVEAL_STATES.includes(ps.revealState))
            ? ps.revealState
            : (REVEAL_STATES.includes(it.revealState) ? it.revealState : (REVEAL_STATES.includes(it.defaultRevealState) ? it.defaultRevealState : ''));
        if (explicitState === 'locked') continue;

        const itemEvs = [...new Set([...(Array.isArray(it.eventIds) ? it.eventIds : []), it.eventId].map(normEv).filter(Boolean))];
        if (hiddenEventSet.size && itemEvs.some(ev => hiddenEventSet.has(ev))) continue;
        const arcRaw = safeStr(it.arcId).trim();
        if (hiddenArcSet.size && arcRaw && (hiddenArcSet.has(normEv(arcRaw)) || hiddenArcSet.has(arcRaw.toLowerCase()))) continue;

        const nb = strictNum(it.notBefore) ?? 0;
        if (nb > 0 && !(curDay >= nb)) continue;

        const share = safeStr(it.share).trim().toLowerCase();
        if (pub) {
            if (share !== 'public') continue;
        } else if (share !== 'public' && share !== 'friends' && share !== 'private') {
            continue;
        }

        const nv = effectiveNeverList(it, m, ps, normNeverMap);
        if (pub && nv.length > 0) continue;
        if (!pub && audIds.some(a => nv.includes(a))) continue;

        if (!builtinReleaseAllowed(it, m, ps, nowEvSet)) continue;

        const lookupKeys = itemLookupKeys(it);
        if (!o.ignoreCooldown && cfg.cooldownTurns > 0) {
            let onCd = false;
            for (const lk of lookupKeys) {
                if (hasOwn(store.byPhoto, lk) && isWithinWindow(curTurn, store.byPhoto[lk], cfg.cooldownTurns)) {
                    onCd = true;
                    break;
                }
            }
            if (onCd) continue;
        }

        const ow = resolveAssetOwner(it, m);
        if (isHiddenCharRef(m, ow) || isHiddenCharRef(m, it.owner) || isHiddenCharRef(m, it.ownerUid)) continue;
        const subjects = resolveAssetSubjects(it, m);
        const rawSubjRefs = [
            ...subjects,
            ...(Array.isArray(it.subjects) ? it.subjects : []),
            ...(Array.isArray(it.subjectIds) ? it.subjectIds : []),
        ];
        if (rawSubjRefs.some(ref => isHiddenCharRef(m, ref))) continue;

        const holderIds = effectiveHolderIds(it, m, ps);
        const holdsOrOwns = id => !!id && !SYSTEM_SENDERS.has(id) && (id === ow || holderIds.has(id));
        if (!pub && share === 'private') {
            if (unknownAudience || (!audIds.length && !allowSelf) || !audIds.every(holdsOrOwns)) continue;
        }

        if (hasGate) {
            let audOk = true;
            for (const aid of audIds) {
                try { if (!gateOk(o.pictureGate(it, aid, 'ai', gateOpts))) { audOk = false; break; } }
                catch (_e) { audOk = false; break; }
            }
            if (!audOk) continue;
        }

        const itemUses = usesForItem(it, o.uses);
        const sharedSet = sharedWithIds(it, { m, ps, uses: o.uses });
        const evMatch = itemEvs.some(ev => nowEvSet.has(ev));
        const evLabels = eventLabelsFor(it, eventNameByNorm);
        const rawTags = Array.isArray(it.tags) ? it.tags : (typeof it.tags === 'string' ? [it.tags] : []);
        const rawSit = Array.isArray(it.situation) ? it.situation : (typeof it.situation === 'string' ? [it.situation] : []);
        const tagsClean = (Array.isArray(it.tags) ? it.tags : [])
            .map(t => cleanPromptText(t, 60).toLowerCase())
            .filter(Boolean)
            .slice(0, 24);
        const sitClean = (Array.isArray(it.situation) ? it.situation : [])
            .map(t => cleanPromptText(t, 60).toLowerCase())
            .filter(Boolean)
            .slice(0, 16);
        const descClean = cleanPromptText(it.desc || it.caption || idRaw.replace(/[_-]+/g, ' '), 90);
        const tagWordSet = new Set([...tokenizeWords(tagsClean, 2), ...tokenizeWords(sitClean, 2), kind]);
        const descWordSet = new Set(tokenizeWords(descClean, 2));
        let tagHits = 0;
        let descHits = 0;
        if (queryWords.size) {
            for (const qw of queryWords) {
                if (tagWordSet.has(qw)) tagHits++;
                else if (descWordSet.has(qw)) descHits++;
            }
        }
        const scanParts = [
            safeStr(it.desc),
            safeStr(it.caption),
            safeStr(it.label),
            safeStr(it.title),
            descClean,
            idRaw,
            idRaw.replace(/[_/.-]+/g, ' '),
            splitIdentifierWords(idRaw),
            arcRaw,
            arcRaw ? splitIdentifierWords(arcRaw) : '',
            ...evLabels,
        ];
        for (const tv of [...rawTags, ...rawSit]) {
            const ts = safeStr(tv);
            if (!ts) continue;
            scanParts.push(ts, ts.replace(/[_/.-]+/g, ' '), splitIdentifierWords(ts));
        }
        for (const tc of tagsClean) scanParts.push(tc);
        for (const sc of sitClean) scanParts.push(sc);
        const baseScanText = scanParts.filter(Boolean).join('\n');

        let storeLastTurn = null;
        let storeLastPastTurn = null;
        for (const lk of lookupKeys) {
            if (!hasOwn(store.byPhoto, lk)) continue;
            const bt = store.byPhoto[lk];
            if (storeLastTurn === null || bt > storeLastTurn) storeLastTurn = bt;
            if (bt <= curTurn && (storeLastPastTurn === null || bt > storeLastPastTurn)) storeLastPastTurn = bt;
        }

        for (const snd of validSenders) {
            const sid = snd.id;
            if (nv.includes(sid)) continue;
            if (lookupKeys.some(lk => snd.excluded.has(lk))) continue;

            const otherAud = audIds.filter(a => a !== sid);
            const baseOtherAud = baseAudIds.filter(a => a !== sid);
            const hasUnknownMember = otherAud.some(a => SYSTEM_SENDERS.has(a));
            const hasKnownAud = !pub && !unknownAudience && !hasUnknownMember
                && (baseOtherAud.length > 0 || (allowSelf && otherAud.length === 0));

            if (!pub && nv.length > 0 && !hasKnownAud) continue;

            const isOwner = ow === sid;
            const isShared = !isOwner && (ow === 'shared' || sharedSet.has(sid));
            if (!isOwner && (!cfg.includeShared || !isShared)) continue;
            if (!pub && share === 'private' && (!hasKnownAud || !holdsOrOwns(sid) || !otherAud.every(holdsOrOwns))) continue;

            const senderUses = itemUses.filter(u => {
                if (u.pub === true) return true;
                if (isUseHiddenFor(m, sid, u)) return false;
                return useIncludesChar(m, u, sid);
            }).sort((a, b) => (strictNum(a.order) ?? 0) - (strictNum(b.order) ?? 0));
            const usedCount = senderUses.length;
            if (usedCount === 0 && !o.ignoreUnused && !cfg.allowUnusedBank) continue;

            let lastUsedTurn = null;
            let lastPastTurn = null;
            for (const u of senderUses) {
                const ut = nonNegIntOrNull(u.turn);
                if (ut === null) continue;
                if (lastUsedTurn === null || ut > lastUsedTurn) lastUsedTurn = ut;
                if (ut <= curTurn && (lastPastTurn === null || ut > lastPastTurn)) lastPastTurn = ut;
            }
            if (lastUsedTurn === null && usedCount > 0) {
                const itTurn = nonNegIntOrNull(it.lastUsedTurn);
                if (itTurn !== null) {
                    lastUsedTurn = itTurn;
                    if (itTurn <= curTurn) lastPastTurn = itTurn;
                }
            }
            if (storeLastTurn !== null && (lastUsedTurn === null || storeLastTurn > lastUsedTurn)) {
                lastUsedTurn = storeLastTurn;
            }
            if (storeLastPastTurn !== null && (lastPastTurn === null || storeLastPastTurn > lastPastTurn)) {
                lastPastTurn = storeLastPastTurn;
            }
            if (usedCount > 0 && !o.ignoreMinAge && cfg.minAgeTurns > 0 && lastPastTurn !== null) {
                if (isWithinWindow(curTurn, lastPastTurn, cfg.minAgeTurns)) continue;
            }

            if (hasGate && !audIds.includes(sid)) {
                let sOk = false;
                try { sOk = gateOk(o.pictureGate(it, sid, 'ai', gateOpts)); }
                catch (_e) { sOk = false; }
                if (!sOk) continue;
            }

            const customCaps = [];
            if (snd.captions) {
                for (const lk of lookupKeys) {
                    const list = snd.captions.get(lk);
                    if (list) for (const cap of list) if (cap) customCaps.push(cap);
                }
            }
            const leakAud = hasKnownAud ? [...new Set([sid, ...otherAud])] : [];
            const scanText = customCaps.length ? `${baseScanText}\n${customCaps.join('\n')}` : baseScanText;
            const leakCtx = { m, it, leakAud, isPublic: pub, hasSpoiler: o.hasSpoiler, premiseFn };
            if (textHasLeak(scanText, leakCtx)) continue;

            // Earliest audience-safe use (or sender's own 'taken' use) supplies throwback stamp/where.
            const visibleUses = pub ? senderUses.filter(u => u.pub === true) : senderUses;
            let stamp = '';
            let where = '';
            if (visibleUses.length) {
                const isWhereSafe = u => {
                    if (u.pub === true) return true;
                    if (pub || !hasKnownAud) return false;
                    const uMems = Array.isArray(u.members) ? u.members.map(x => normChar(m, x)).filter(Boolean) : [];
                    if (otherAud.length > 0) return otherAud.every(a => uMems.includes(a));
                    return allowSelf && uMems.length > 0 && uMems.every(a => a === sid);
                };
                const safeUse = visibleUses.find(u => isWhereSafe(u) || u.how === 'taken') || null;
                if (safeUse) {
                    const dayNum = strictNum(safeUse.day);
                    const rawStamp = safeStr(safeUse.stamp) || (dayNum !== null && dayNum > 0 ? `Day ${Math.floor(dayNum)}` : '');
                    const cStamp = cleanStampText(rawStamp);
                    if (cStamp && !textHasLeakPair(rawStamp, cStamp, leakCtx)) stamp = cStamp;
                    if (isWhereSafe(safeUse)) {
                        const rawWhere = formatUseWhere(safeUse, sid, o.nameOf, m);
                        const cWhere = cleanPromptText(rawWhere, 40);
                        if (cWhere && !textHasLeakPair(rawWhere, cWhere, leakCtx)) where = cWhere;
                    }
                }
            }

            let weight = 1.0;
            if (usedCount > 0) {
                weight += 1.5 + Math.min(1.5, (usedCount - 1) * 0.4);
                if (otherAud.length && visibleUses.some(u => Array.isArray(u.members) && u.members.some(x => otherAud.includes(normChar(m, x))))) {
                    weight += 2.0;
                }
            }
            if (isShared) weight += 0.75;
            if (subjects.length) {
                const audSubj = otherAud.filter(a => subjects.includes(a)).length;
                if (audSubj) weight += Math.min(4.5, audSubj * 1.5);
                if (subjects.includes(sid)) weight += 0.5;
            }
            if (otherAud.length && sharedSet.size) {
                const audShared = otherAud.filter(a => sharedSet.has(a)).length;
                if (audShared) weight += Math.min(3.0, audShared * 1.0);
            }
            if (evMatch) weight += 3.0;
            if (tagHits) weight += Math.min(5.0, tagHits * 1.25);
            if (descHits) weight += Math.min(2.0, descHits * 0.5);
            weight *= snd.weight;

            out.push({
                id: idRaw,
                assetId: typeof it.assetId === 'string' ? it.assetId : '',
                by: sid,
                kind,
                desc: descClean,
                stamp,
                where,
                shared: isShared,
                share,
                weight,
                used: usedCount,
                lastUsedTurn,
                tags: tagsClean,
                situation: sitClean,
                subjects: subjects.slice(),
            });
        }
    }

    out.sort((a, b) => (b.weight - a.weight) || a.id.localeCompare(b.id) || a.by.localeCompare(b.by));
    return out;
}

/* ------------------------------------------------------------------ Weighted Sampling & Prompt Nudge */

function nextRand(rng) {
    const fn = typeof rng === 'function' ? rng : Math.random;
    const raw = fn();
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return 0;
    return raw >= 1 ? 0.999999999999 : raw;
}

function pickWeighted(candidates, rng) {
    if (!candidates.length) return null;
    if (candidates.length === 1) return candidates[0];
    let total = 0;
    for (const c of candidates) total += (c.weight > 0 ? c.weight : 0);
    if (!(total > 0)) return candidates[0];
    let target = nextRand(rng) * total;
    for (const c of candidates) {
        const w = c.weight > 0 ? c.weight : 0;
        target -= w;
        if (target < 0) return c;
    }
    return candidates[candidates.length - 1];
}

function toPick(c) {
    return {
        id: c.id,
        by: c.by,
        kind: c.kind,
        desc: c.desc,
        stamp: c.stamp,
        where: c.where,
        shared: !!c.shared,
    };
}

/** Sample distinct photos by max per-photo weight first, then pick a sender (avoids N× shared-photo skew). */
function samplePicksFromPool(pool, maxPicks, rng) {
    if (!pool.length || !(maxPicks > 0)) return [];
    const byId = new Map();
    for (const c of pool) {
        const key = c.id.toLowerCase();
        const w = c.weight > 0 ? c.weight : 0;
        let grp = byId.get(key);
        if (!grp) {
            grp = { key, weight: w, rows: [c] };
            byId.set(key, grp);
        } else {
            if (w > grp.weight) grp.weight = w;
            grp.rows.push(c);
        }
    }
    let groups = [...byId.values()];
    const picks = [];
    while (picks.length < maxPicks && groups.length) {
        const grp = pickWeighted(groups, rng);
        if (!grp) break;
        const chosen = pickWeighted(grp.rows, rng);
        if (chosen) picks.push(toPick(chosen));
        groups = groups.filter(g => g.key !== grp.key);
    }
    return picks;
}

function formatCallbackNudge(picks, mode) {
    const lines = picks.map(p => {
        const safeId = cleanPromptText(p.id, MAX_REF_LEN).replace(/\s+/g, '-');
        const safeBy = cleanPromptText(p.by, 64);
        const safeKind = cleanPromptText(p.kind, 24);
        const safeDesc = cleanPromptText(p.desc, 90);
        const shortDesc = safeDesc.length > 70 ? sliceSafe(safeDesc, 69).trim() + '…' : safeDesc;
        const metaParts = [cleanStampText(p.stamp), cleanPromptText(p.where, 40)].filter(Boolean);
        const meta = metaParts.length ? ` — ${metaParts.join(' · ')}` : '';
        return `- ${safeId} (${safeBy}${p.shared ? ', shared' : ''}, ${safeKind}): ${shortDesc}${meta}`;
    });
    if (mode === 'social') {
        return `\n\nOPTIONAL THROWBACK PHOTO (only if it fits naturally; skip otherwise — add "img": "<id>", "callback": true, "throwback": "<optional stamp>"):\n${lines.join('\n')}`;
    }
    return `\n\nOPTIONAL THROWBACK PHOTO (only if it fits naturally as a throwback, inside joke, or reaction; skip otherwise — write [CALLBACK:<id>] or [CALLBACK:<id>] "caption"):\n${lines.join('\n')}`;
}

function resolveRollContext(o) {
    const m = o.m;
    const cfg = normalizeCallbackSettings(o.settings);
    const rawSenders = toList(o.senders != null ? o.senders : o.sender);
    const senderIds = [...new Set(rawSenders.map(x => normChar(m, x)).filter(x => x && !SYSTEM_SENDERS.has(x)))];
    const audRaw = toList(o.audience);
    const audIds = [...new Set(audRaw.map(x => normChar(m, x)).filter(x => x && x !== 'shared'))];
    const pub = o.isPublic === true || o.mode === 'social';
    const mode = inferMode(o.mode, pub, audIds, senderIds);
    const surface = cleanSurfaceKey(o.surface) || cleanSurfaceKey(defaultSurfaceKey(mode, senderIds, audIds));
    const curTurn = nonNegIntOrNull(o.turn) ?? nonNegIntOrNull(m && m.turn) ?? 0;
    const rng = typeof o.rng === 'function' ? o.rng : Math.random;
    return { m, cfg, senderIds, audIds, pub, mode, surface, curTurn, rng };
}

/**
 * Roll a randomized Photo-Bank callback prompt nudge (0 tokens / `''` when disabled, on cooldown,
 * roll misses, or pool is empty). Never records cooldown on roll alone; call `record(usedIds)`
 * only after an actual callback is emitted.
 */
export function rollCallbackPrompt(opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const { m, cfg, senderIds, pub, mode, surface, curTurn, rng } = resolveRollContext(o);
    const force = o.force === true;
    const empty = { text: '', picks: [], surface, record: () => 0 };

    if (!m || typeof m !== 'object') return empty;
    if (!force) {
        if (!cfg.enabled) return empty;
        const chance = mode === 'social' ? cfg.socialChance : (mode === 'group' ? cfg.groupChance : cfg.dmChance);
        if (!(chance > 0)) return empty;
        if (!o.ignoreCooldown && !o.ignoreSurfaceCooldown && cfg.cooldownTurns > 0 && surface) {
            const store = getPhotoCallbacks(m);
            if (hasOwn(store.bySurface, surface) && isWithinWindow(curTurn, store.bySurface[surface], cfg.cooldownTurns)) return empty;
        }
        const rawRoll = rng();
        if (typeof rawRoll !== 'number' || !Number.isFinite(rawRoll) || !(rawRoll >= 0 && rawRoll < chance)) return empty;
    }

    const pool = eligibleCallbackPool(Object.assign(safeCopyPlain(o), {
        mode,
        isPublic: pub,
        surface,
        turn: curTurn,
        ignoreSurfaceCooldown: force ? (o.ignoreSurfaceCooldown !== false) : !!o.ignoreSurfaceCooldown,
    }));
    const picks = samplePicksFromPool(pool, cfg.maxPicks, rng);
    if (!picks.length) return empty;

    const pickById = new Map(picks.map(p => [p.id.toLowerCase(), p]));
    const record = (usedIds, recOpts = {}) => {
        const arr = Array.isArray(usedIds) ? usedIds : (usedIds ? [usedIds] : []);
        const entries = [];
        for (const u of arr) {
            if (typeof u === 'string') {
                const k = cleanPhotoKey(u);
                if (!k) continue;
                const hit = pickById.get(k);
                entries.push({ id: k, by: hit ? hit.by : (senderIds[0] || ''), surface });
            } else if (isPlain(u)) {
                const k = cleanPhotoKey(u.id);
                if (!k) continue;
                const hit = pickById.get(k);
                entries.push({ id: k, by: u.by || (hit ? hit.by : ''), surface: u.surface || surface, turn: u.turn });
            }
        }
        if (!entries.length) return 0;
        const ro = isPlain(recOpts) ? recOpts : {};
        return recordCallbackUse(m, entries, { turn: ro.turn ?? curTurn, now: ro.now });
    };

    return { text: formatCallbackNudge(picks, mode), picks, surface, record };
}

/** Non-mutating forced preview of callback candidates for Studio UI & tests. */
export function previewCallbackCandidates(opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const { m, cfg, pub, mode, surface, curTurn, rng } = resolveRollContext(o);
    const ignoreSurf = o.ignoreSurfaceCooldown !== false;
    if (!m || typeof m !== 'object') {
        return { text: '', picks: [], surface, pool: [], total: 0, record: () => 0 };
    }
    const pool = eligibleCallbackPool(Object.assign(safeCopyPlain(o), {
        mode,
        isPublic: pub,
        surface,
        turn: curTurn,
        ignoreSurfaceCooldown: ignoreSurf,
    }));
    const picks = samplePicksFromPool(pool, cfg.maxPicks, rng);
    const text = picks.length ? formatCallbackNudge(picks, mode) : '';
    const uniqueIds = new Set(pool.map(c => c.id.toLowerCase()));
    return { text, picks, surface, pool, total: uniqueIds.size, record: () => 0 };
}

/* ------------------------------------------------------------------ Script & Social Resolvers */

function skipQuotePrefix(str) {
    const n = str.length;
    let i = 0;
    while (i < n && isHws(str[i])) i++;
    if (i + 7 > n || str[i] !== '[') return null;
    if (str.slice(i, i + 7).toUpperCase() !== '[QUOTE:') return null;
    let pipe = -1;
    let close = -1;
    const limit = Math.min(n, i + 1024);
    for (let j = i + 7; j < limit; j++) {
        const ch = str[j];
        if (ch === '\r' || ch === '\n') return null;
        if (ch === '|' && pipe < 0) { pipe = j; continue; }
        if (ch === ']') { close = j; break; }
    }
    if (pipe < 0 || close < 0) return null;
    let end = close + 1;
    while (end < n && isHws(str[end])) end++;
    return {
        prefix: str.slice(0, end),
        rest: str.slice(end),
    };
}

/** Extract un-truncated, unescaped quoted argument strings from a parsed token's `raw` slice. */
function rawQuoteSlices(tokRaw) {
    if (typeof tokRaw !== 'string') return [];
    const closeIdx = tokRaw.indexOf(']');
    if (closeIdx < 0) return [];
    const out = [];
    let p = closeIdx + 1;
    const n = tokRaw.length;
    while (p < n && out.length < 2) {
        while (p < n && isHws(tokRaw[p])) p++;
        if (p >= n) break;
        const open = tokRaw[p];
        const close = open === '"' ? '"' : (open === '\u201C' ? '\u201D' : '');
        if (!close) break;
        let val = '';
        let closed = false;
        for (let j = p + 1; j < n; j++) {
            const ch = tokRaw[j];
            if (ch === '\\' && j + 1 < n && (tokRaw[j + 1] === close || tokRaw[j + 1] === '\\')) {
                val += tokRaw[j + 1];
                j++;
                continue;
            }
            if (ch === close) {
                out.push(val.trim());
                p = j + 1;
                closed = true;
                break;
            }
            val += ch;
        }
        if (!closed) break;
    }
    return out;
}

function buildKnownItemIndex(items) {
    const knownIds = new Set();
    const itemById = new Map();
    const itemByAlias = new Map();
    const itemsSet = new Set();
    const addPathRef = raw => {
        if (typeof raw !== 'string') return;
        const s = raw.trim().toLowerCase();
        if (!s || isBadKey(s)) return;
        knownIds.add(s);
        const noHash = s.split('#')[0].trim();
        if (noHash && !isBadKey(noHash)) knownIds.add(noHash);
        const noQuery = noHash.split('?')[0].trim();
        const isThumb = noHash.includes('?') && /^\/?thumbnail$/i.test(noQuery);
        const base = isThumb ? noHash : noQuery;
        if (base && !isBadKey(base)) {
            knownIds.add(base);
            const noLead = base.replace(/^\/+/, '');
            if (noLead && !isBadKey(noLead)) knownIds.add(noLead);
            const rel = noLead.replace(/^.*?user\/images\//i, '');
            if (rel && rel !== noLead && !isBadKey(rel)) knownIds.add(rel);
        }
    };
    for (const it of collectItems(items)) {
        if (!isPlain(it)) continue;
        itemsSet.add(it);
        const lks = itemLookupKeys(it);
        for (const k of lks) knownIds.add(k);
        addPathRef(it.key);
        addPathRef(it.url);
        addPathRef(it.path);
        addPathRef(it.full);
        if (it.dupOf) continue;
        for (const k of lks) {
            if (!itemByAlias.has(k)) itemByAlias.set(k, it);
        }
        if (it.src === 'sprite' || it.hidden) continue;
        const idLow = typeof it.id === 'string' ? cleanPhotoKey(it.id.trim()) : '';
        if (idLow && !itemById.has(idLow)) itemById.set(idLow, it);
    }
    return { knownIds, itemById, itemByAlias, itemsSet };
}

function callResolveAsset(resolveAsset, ref) {
    if (!ref || typeof resolveAsset !== 'function') return { hit: null, failed: false };
    try {
        return { hit: resolveAsset(ref) || null, failed: false };
    } catch (_e) {
        return { hit: null, failed: true };
    }
}

function findExactCandidate(exactPool, ref, knownIndex, { resolvedHit = null, isPublic = false } = {}) {
    const matchByKey = rawKey => {
        const refLow = safeStr(rawKey).trim().toLowerCase();
        if (!refLow || isBadKey(refLow)) return null;
        const direct = exactPool.find(c => c.id.toLowerCase() === refLow || (c.assetId && c.assetId.toLowerCase() === refLow));
        if (direct) return direct;
        const mapped = knownIndex.itemByAlias.get(refLow);
        if (!mapped) return null;
        const mappedId = typeof mapped.id === 'string' ? cleanPhotoKey(mapped.id.trim()) : '';
        if (!mappedId || knownIndex.itemById.get(mappedId) !== mapped) return null;
        return exactPool.find(c => c.id.toLowerCase() === mappedId) || null;
    };
    const hit = matchByKey(ref);
    if (hit) return hit;
    if (!resolvedHit) return null;
    if (typeof resolvedHit === 'string') return matchByKey(resolvedHit);
    if (isPlain(resolvedHit)) {
        if (knownIndex.itemsSet.has(resolvedHit)) {
            const rid = typeof resolvedHit.id === 'string' ? cleanPhotoKey(resolvedHit.id.trim()) : '';
            if (!rid || knownIndex.itemById.get(rid) !== resolvedHit) return null;
            return exactPool.find(c => c.id.toLowerCase() === rid) || null;
        }
        if (isExcludedPhotoFlags(resolvedHit)) return null;
        if (isPublic && typeof resolvedHit.share === 'string' && resolvedHit.share.trim().toLowerCase() !== 'public') return null;
        const rKey = safeStr(resolvedHit.id).trim() || safeStr(resolvedHit.assetId).trim() || safeStr(resolvedHit.key).trim();
        return rKey ? matchByKey(rKey) : null;
    }
    return null;
}

function candidateMatchesTag(cand, refLow) {
    if (!refLow) return false;
    if (cand.kind === refLow) return true;
    if (cand.tags.some(t => t === refLow)) return true;
    if (cand.situation.some(s => s === refLow)) return true;
    const qWords = tokenizeWords(refLow, 2);
    if (!qWords.length) return false;
    const words = new Set([
        cand.kind,
        ...tokenizeWords(cand.tags, 2),
        ...tokenizeWords(cand.situation, 2),
        ...tokenizeWords(cand.desc, 2),
    ]);
    return qWords.every(w => words.has(w));
}

function resolveOneToken(tok, { exactPool, pickPool, knownIndex, resolveAsset, isPublic, usedIds, rng }) {
    if (!tok.bare) {
        const refLow = tok.ref.toLowerCase();
        if (isBadKey(refLow)) return null;
        const direct = findExactCandidate(exactPool, refLow, knownIndex, { isPublic });
        if (direct) return direct;
        const ra = callResolveAsset(resolveAsset, tok.ref);
        if (ra.failed) return null;
        if (ra.hit) {
            return findExactCandidate(exactPool, refLow, knownIndex, { resolvedHit: ra.hit, isPublic });
        }
        const refBase = refLow.split('#')[0].split('?')[0].trim();
        if (knownIndex.knownIds.has(refLow) || (refBase && knownIndex.knownIds.has(refBase))) {
            return null; // Known asset failed eligibility — never fall through to tag match.
        }
        const matched = pickPool.filter(c => candidateMatchesTag(c, refLow));
        if (!matched.length) return null; // Unmatched specific tag/id drops cleanly.
        const fresh = matched.filter(c => !usedIds.has(c.id.toLowerCase()));
        return pickWeighted(fresh.length ? fresh : matched, rng);
    }
    if (!pickPool.length) return null;
    const fresh = pickPool.filter(c => !usedIds.has(c.id.toLowerCase()));
    return pickWeighted(fresh.length ? fresh : pickPool, rng);
}

const HEADER_LINE_RE = /^\s*(?:\[\[\s*PHONE\s*:([^\]]+)\]\]|\[phone:([^\]]+)\])\s*$/i;
const HEADER_PREFIX_RE = /^(\s*(?:\[\[\s*PHONE\s*:([^\]]+)\]\]|\[phone:([^\]]+)\]))([\s\S]*)$/i;
const PACKED_SPEAKER_RE = /(?<=\S)[ \t]*(\[[^\[\]\r\n]{1,40}\]\s*\d{1,2}:\d{2}(?::\d{1,3})?\s*\*\*)/g;
const TIMED_LINE_RE = /^(\s*\[([^\[\]\r\n]{1,40})\]\s*\d{1,2}:\d{2}(?::\d{1,3})?\s*\*\*\s*)([\s\S]*)$/;
const PLAIN_SPEAKER_RE = /^(\s*\[([^\[\]\r\n]{1,40})\]\s*)([\s\S]*)$/;
const EVENT_BODY_RE = /^(\s*\[(DAY|CALL|ALERT|BLOCK|BLOCKED|UNSENT|DRAFT|LOC|CRACK|WEATHER|FX|APP|NEWS|SEARCH|WORK|NOTE|POST|JOBS|GUILD)\s*:\s*)([\s\S]*)(\]\s*)$/i;
const BR_RE = /<br\s*\/?>/gi;
const FONT_TAG_RE = /<\/?font\b[^>]*>/gi;

function findTopLevelPipe(str, start = 0) {
    let depth = 0;
    for (let i = start; i < str.length; i++) {
        const ch = str[i];
        if (ch === '[') depth++;
        else if (ch === ']' && depth > 0) depth--;
        else if (ch === '|' && depth === 0) return i;
    }
    return -1;
}

function splitScriptSegments(line, { stripFont = false } = {}) {
    const src = stripFont ? line.replace(FONT_TAG_RE, '') : line;
    const out = [];
    for (const part of src.split(BR_RE)) {
        const hm = HEADER_PREFIX_RE.exec(part);
        const chunks = (hm && hm[4].trim()) ? [hm[1], hm[4].replace(/^[ \t]+/, '')] : [part];
        for (const ch of chunks) {
            PACKED_SPEAKER_RE.lastIndex = 0;
            if (PACKED_SPEAKER_RE.test(ch)) {
                PACKED_SPEAKER_RE.lastIndex = 0;
                for (const sub of ch.replace(PACKED_SPEAKER_RE, '\n$1').split('\n')) out.push(sub);
            } else {
                out.push(ch);
            }
            PACKED_SPEAKER_RE.lastIndex = 0;
        }
    }
    return out;
}

function resolveSpeakerId(raw, m, customResolve) {
    if (typeof raw !== 'string' && typeof raw !== 'number') return '';
    const s = String(raw).trim();
    if (!s || isBadKey(s)) return '';
    if (typeof customResolve === 'function') {
        try {
            const r = customResolve(s);
            if (typeof r === 'string' || typeof r === 'number') {
                const rt = String(r).trim();
                if (rt && !isBadKey(rt)) return rt;
            }
        } catch (_e) { /* fall through to built-in resolution */ }
    }
    const byRef = m ? resolveCharRef(m, s) : '';
    if (byRef && !isBadKey(byRef) && m && isPlain(m.cast) && hasOwn(m.cast, byRef)) return byRef;
    const sl = slugId(s);
    if (sl && !isBadKey(sl) && m && isPlain(m.cast) && hasOwn(m.cast, sl)) return sl;
    const fb = byRef || sl || s.toLowerCase();
    return isBadKey(fb) ? '' : fb;
}

function normalizeGroups(m, extraGroups, customResolve) {
    const raw = [
        ...(m && Array.isArray(m.groups) ? m.groups : []),
        ...(Array.isArray(extraGroups) ? extraGroups : []),
    ];
    const out = [];
    for (const g of raw) {
        if (!isPlain(g)) continue;
        const key = normGroup(g.name);
        if (!key) continue;
        const members = [];
        const set = new Set();
        if (Array.isArray(g.members)) {
            for (const mem of g.members) {
                const id = resolveSpeakerId(mem, m, customResolve);
                if (id && !SYSTEM_SENDERS.has(id) && !set.has(id)) {
                    set.add(id);
                    members.push(id);
                }
            }
        }
        out.push({ key, members, set });
    }
    return out;
}

function parseScriptHeader(headerRaw, m, customResolve, normGroups) {
    let h = safeStr(headerRaw);
    if (!h.includes(':') && h.includes('-')) h = h.split('-').map(s => s.trim()).filter(Boolean).join(':');
    const parts = h.split(':').map(s => s.trim()).filter(Boolean);
    const pov = parts[0] ? resolveSpeakerId(parts[0], m, customResolve) : '';
    const withIds = [];
    let groupName = '';
    for (const part of parts.slice(1)) {
        const eq = part.indexOf('=');
        if (eq <= 0) continue;
        const k = part.slice(0, eq).trim().toUpperCase();
        const v = part.slice(eq + 1).trim();
        if (k === 'WITH') {
            for (const x of v.split(/[,+]/)) {
                const id = resolveSpeakerId(x, m, customResolve);
                if (id && !SYSTEM_SENDERS.has(id)) withIds.push(id);
            }
        } else if (k === 'GROUP' || k === 'CHAT') {
            groupName = v;
        }
    }
    let groupMembers = [];
    let groupResolved = false;
    if (groupName) {
        const gKey = normGroup(groupName);
        const grp = gKey ? normGroups.find(g => g.key === gKey) : null;
        if (grp) {
            groupResolved = true;
            groupMembers = grp.members.slice();
        }
    }
    return { pov, withIds, groupName, groupMembers, groupResolved };
}

function expandSupersetGroup(people, normGroups) {
    if (people.length <= 2 || !normGroups.length) return people;
    let exact = null;
    let best = null;
    for (const gr of normGroups) {
        if (!people.every(p => gr.set.has(p))) continue;
        if (gr.members.length === people.length) { exact = exact || gr; continue; }
        if (!best || gr.members.length < best.members.length) best = gr;
    }
    const chosen = exact || best;
    return chosen ? [...new Set([...people, ...chosen.members])] : people;
}

function parseSpeakerPrefix(seg, m, customResolve) {
    const tm = TIMED_LINE_RE.exec(seg);
    if (tm) {
        return { prefix: tm[1], body: tm[3], speaker: resolveSpeakerId(tm[2], m, customResolve), matched: true };
    }
    const sm = PLAIN_SPEAKER_RE.exec(seg);
    if (sm) {
        const tagHead = sm[2].trim().split(/[:\-]/)[0].toUpperCase();
        if (!EVENT_LINE_TAGS.has(tagHead) && !tagHead.startsWith('+')) {
            const candId = resolveSpeakerId(sm[2], m, customResolve);
            if (candId && m && isPlain(m.cast) && hasOwn(m.cast, candId)) {
                return { prefix: sm[1], body: sm[3], speaker: candId, matched: true };
            }
        }
    }
    return { prefix: '', body: seg, speaker: '', matched: false };
}

function replaceInlineTokens(text, resolveFn) {
    const tokens = findCallbackTokens(text);
    if (!tokens.length) return { text, changed: false };
    let out = '';
    let cursor = 0;
    for (const tok of tokens) {
        out += text.slice(cursor, tok.start);
        const rep = resolveFn(tok);
        if (rep !== null) out += rep;
        cursor = tok.end;
    }
    out += text.slice(cursor);
    return { text: out.replace(/[ \t]{2,}/g, ' ').trim(), changed: true };
}

/**
 * Resolve and pin `[CALLBACK...]` tokens inside a phone script line by line.
 * - Exact ID/alias/key matches validate against `eligibleCallbackPool` (ignoring cooldown/minAge/unused).
 * - Bare `[CALLBACK]` and tag/kind/mood `[CALLBACK:tag]` pick from the sender's eligible pool
 *   and pin to `[CALLBACK:<concreteId>]` (dropped when `settings.enabled === false` unless
 *   `opts.allowWhenDisabled === true`). Unmatched tags or disallowed IDs drop cleanly
 *   (removing the entire line when the callback was the whole message).
 * - Optional `opts.defaultSender` sets the fallback speaker when a script has no header POV;
 *   optional `opts.groups` supplies extra group definitions (e.g. library groups) for `GROUP=` lookup;
 *   optional `opts.resolveAsset` resolves persistent aliases/redirects before tag matching.
 */
export function resolveScriptCallbacks(script, opts = {}) {
    if (typeof script !== 'string' || !script) return { script: '', used: [], dropped: 0 };
    if (!/\[callback/i.test(script)) return { script, used: [], dropped: 0 };
    const o = isPlain(opts) ? opts : {};
    const m = o.m;
    const cfg = normalizeCallbackSettings(o.settings);
    const allowAutoPick = cfg.enabled || o.allowWhenDisabled === true;
    const rng = typeof o.rng === 'function' ? o.rng : Math.random;
    const premiseFn = typeof o.containsArcPremise === 'function' ? o.containsArcPremise : defaultContainsArcPremise;
    const itemsList = collectItems(o.items);
    const knownIndex = buildKnownItemIndex(itemsList);
    const normGroups = normalizeGroups(m, o.groups, o.resolveId);

    // Split <br>, packed headers, and packed speakers on lines containing [CALLBACK for per-sender rewriting.
    const rawLines = [];
    for (const ln of script.split(/\r?\n/)) {
        if (/\[callback/i.test(ln)) {
            for (const sub of splitScriptSegments(ln)) rawLines.push(sub);
        } else {
            rawLines.push(ln);
        }
    }

    let header = { pov: '', withIds: [], groupName: '', groupMembers: [], groupResolved: false };
    let sawHeader = false;
    let unresolvedGroup = false;
    const scriptSenders = [];
    const addSender = id => { if (id && !SYSTEM_SENDERS.has(id)) scriptSenders.push(id); };
    for (const ln of rawLines) {
        for (const seg of splitScriptSegments(ln, { stripFont: true })) {
            const hm = HEADER_LINE_RE.exec(seg);
            if (hm) {
                const parsed = parseScriptHeader(hm[1] || hm[2], m, o.resolveId, normGroups);
                if (!sawHeader) {
                    header = parsed;
                    sawHeader = true;
                } else {
                    addSender(parsed.pov);
                    for (const id of parsed.withIds) addSender(id);
                    for (const id of parsed.groupMembers) addSender(id);
                    if (parsed.groupName && !header.groupName) header.groupName = parsed.groupName;
                }
                if (parsed.groupName && !parsed.groupResolved) unresolvedGroup = true;
                continue;
            }
            const sp = parseSpeakerPrefix(seg, m, o.resolveId);
            if (sp.speaker) addSender(sp.speaker);
            const em = EVENT_BODY_RE.exec(sp.body);
            if (em && em[2].toUpperCase() === 'CALL') {
                const arg0 = stripOuterQuotes(em[3].split('|')[0]);
                const who = arg0.split(':')[0].trim();
                if (who) addSender(resolveSpeakerId(who, m, o.resolveId));
            }
        }
    }

    const explicitAud = [...new Set(toList(o.audience).map(x => resolveSpeakerId(x, m, o.resolveId)).filter(x => x && x !== 'shared'))];
    const baseInferred = [...new Set([header.pov, ...header.withIds, ...header.groupMembers, ...scriptSenders])].filter(x => x && !SYSTEM_SENDERS.has(x));
    const inferredAll = header.groupName ? baseInferred : expandSupersetGroup(baseInferred, normGroups);
    const unionRaw = [...new Set([...explicitAud, ...inferredAll])].filter(x => x && x !== 'shared');
    const unionRegulars = unionRaw.filter(x => !SYSTEM_SENDERS.has(x));
    const expandedRegulars = header.groupName ? unionRegulars : expandSupersetGroup(unionRegulars, normGroups);
    const combinedAll = [...new Set([...unionRaw, ...expandedRegulars])];

    const basePub = o.isPublic === true || o.mode === 'social';
    const baseMode = o.mode || (basePub ? 'social' : (header.groupName || combinedAll.length > 2 ? 'group' : 'dm'));
    const baseSurface = cleanSurfaceKey(o.surface) || cleanSurfaceKey(defaultSurfaceKey(baseMode, combinedAll, []));
    const baseOpts = safeCopyPlain(o);

    const poolCache = new Map();
    const getPools = (senderId, isPub) => {
        const mode = isPub ? 'social' : baseMode;
        const aud = isPub ? [] : combinedAll.filter(x => x !== senderId);
        const unknownAud = !isPub && unresolvedGroup;
        const ck = `${isPub ? '1' : '0'}|${unknownAud ? '1' : '0'}|${senderId}|${aud.join(',')}`;
        if (poolCache.has(ck)) return poolCache.get(ck);
        const exactPool = eligibleCallbackPool(Object.assign({}, baseOpts, {
            items: itemsList,
            sender: senderId,
            senders: null,
            audience: aud,
            unknownAudience: unknownAud || baseOpts.unknownAudience === true,
            isPublic: isPub,
            mode,
            surface: isPub ? 'social' : baseSurface,
            ignoreCooldown: true,
            ignoreSurfaceCooldown: true,
            ignoreMinAge: true,
            ignoreUnused: true,
        }));
        const pickPool = allowAutoPick
            ? eligibleCallbackPool(Object.assign({}, baseOpts, {
                items: itemsList,
                sender: senderId,
                senders: null,
                audience: aud,
                unknownAudience: unknownAud || baseOpts.unknownAudience === true,
                isPublic: isPub,
                mode,
                surface: isPub ? 'social' : baseSurface,
                ignoreCooldown: !!o.ignoreCooldown,
                ignoreSurfaceCooldown: o.ignoreSurfaceCooldown !== false,
            }))
            : [];
        const entry = { exactPool, pickPool, aud, unknownAud: unknownAud || baseOpts.unknownAudience === true };
        poolCache.set(ck, entry);
        return entry;
    };

    const used = [];
    const usedIds = new Set();
    let dropped = 0;

    const resolveAndFormat = (tok, senderId, isPub, { inEvent = false } = {}) => {
        if (!senderId) { dropped++; return null; }
        const { exactPool, pickPool, aud, unknownAud } = getPools(senderId, isPub);
        const cand = resolveOneToken(tok, {
            exactPool,
            pickPool,
            knownIndex,
            resolveAsset: o.resolveAsset,
            isPublic: isPub,
            usedIds,
            rng,
        });
        if (!cand) { dropped++; return null; }

        let stamp = '';
        let caption = '';
        let top = '';
        let bottom = '';
        if (!inEvent) {
            const otherAud = aud.filter(a => a !== cand.by);
            const hasUnknownMember = otherAud.some(a => SYSTEM_SENDERS.has(a));
            const hasKnownAud = !isPub && !unknownAud && !hasUnknownMember
                && (otherAud.length > 0 || (o.allowSelf === true && otherAud.length === 0));
            const leakAud = hasKnownAud ? [...new Set([cand.by, ...otherAud])] : [];
            const matchedItem = knownIndex.itemById.get(cand.id.toLowerCase()) || null;
            const leakCtx = { m, it: matchedItem, leakAud, isPublic: isPub, hasSpoiler: o.hasSpoiler, premiseFn };

            if (tok.stamp) {
                const cStamp = cleanStampText(tok.stamp);
                if (cStamp && !textHasLeakPair(tok.stamp, cStamp, leakCtx)) stamp = cStamp;
            }
            if (!stamp && o.attachStamp && cand.stamp) stamp = cand.stamp;

            const rawQs = (tok.mode === 'caption' || tok.mode === 'meme') ? rawQuoteSlices(tok.raw) : [];
            if (tok.mode === 'caption') {
                const rawCap = rawQs[0] !== undefined ? rawQs[0] : tok.caption;
                const cCap = cleanTokenText(rawCap, MAX_CAPTION_LEN);
                if (cCap && !textHasLeakPair(rawCap, cCap, leakCtx)) caption = cCap;
            } else if (tok.mode === 'meme') {
                const rawTop = rawQs[0] !== undefined ? rawQs[0] : tok.top;
                const rawBot = rawQs[1] !== undefined ? rawQs[1] : tok.bottom;
                const cTop = cleanTokenText(rawTop, MAX_MEME_LEN);
                const cBot = cleanTokenText(rawBot, MAX_MEME_LEN);
                const topLeak = !!(rawTop && textHasLeakPair(rawTop, cTop, leakCtx));
                const botLeak = !!(rawBot && textHasLeakPair(rawBot, cBot, leakCtx));
                if (cTop && !topLeak) top = cTop;
                if (cBot && !botLeak) bottom = cBot;
                if (top && bottom && textHasLeakPair(`${rawTop} ${rawBot}`, `${top} ${bottom}`, leakCtx)) {
                    top = '';
                    bottom = '';
                }
            }
        }

        const formatted = formatCallbackToken({ id: cand.id, top, bottom, caption, stamp });
        if (!formatted) { dropped++; return null; }
        const surface = isPub ? 'social' : baseSurface;
        used.push({ id: cand.id, by: cand.by, surface });
        usedIds.add(cand.id.toLowerCase());
        return formatted;
    };

    const isEmptyEventPayload = s => !s.replace(/["“”'|\s]+/g, '');
    let lastSpeaker = header.pov || (o.defaultSender ? resolveSpeakerId(o.defaultSender, m, o.resolveId) : '');
    const outLines = [];
    for (const ln of rawLines) {
        if (!/\[callback/i.test(ln)) {
            for (const seg of splitScriptSegments(ln, { stripFont: true })) {
                const hm = HEADER_LINE_RE.exec(seg);
                if (hm) {
                    const h = parseScriptHeader(hm[1] || hm[2], m, o.resolveId, normGroups);
                    if (h.pov) lastSpeaker = h.pov;
                    continue;
                }
                const sp = parseSpeakerPrefix(seg, m, o.resolveId);
                if (sp.matched) lastSpeaker = sp.speaker;
            }
            outLines.push(ln);
            continue;
        }

        const hm = HEADER_LINE_RE.exec(ln);
        if (hm) {
            const h = parseScriptHeader(hm[1] || hm[2], m, o.resolveId, normGroups);
            if (h.pov) lastSpeaker = h.pov;
            outLines.push(ln);
            continue;
        }

        const sp = parseSpeakerPrefix(ln, m, o.resolveId);
        const linePrefix = sp.prefix;
        const body = sp.body;
        if (sp.matched) lastSpeaker = sp.speaker;

        if (!/\[callback/i.test(body)) {
            outLines.push(ln);
            continue;
        }

        const em = EVENT_BODY_RE.exec(body);
        if (em) {
            const evHead = em[1];
            const evType = em[2].toUpperCase();
            const evInner = em[3];
            const evTail = em[4];
            if (evType === 'POST') {
                const pipe = findTopLevelPipe(evInner);
                if (pipe >= 0) {
                    const authorRaw = evInner.slice(0, pipe);
                    const contentRaw = evInner.slice(pipe + 1);
                    const authorHasCb = /\[callback/i.test(authorRaw);
                    const authorRes = authorHasCb
                        ? replaceInlineTokens(authorRaw, () => { dropped++; return null; })
                        : { text: authorRaw, changed: false };
                    const postBy = authorHasCb ? '' : resolveSpeakerId(stripOuterQuotes(authorRaw), m, o.resolveId);
                    const res = replaceInlineTokens(contentRaw, tok => resolveAndFormat(tok, postBy, true, { inEvent: true }));
                    if (!authorRes.changed && !res.changed) { outLines.push(ln); continue; }
                    if (!stripOuterQuotes(authorRes.text).trim() || isEmptyEventPayload(res.text)) continue;
                    outLines.push(`${linePrefix}${evHead}${authorRes.text}|${res.text}${evTail}`);
                } else {
                    const res = replaceInlineTokens(evInner, tok => resolveAndFormat(tok, lastSpeaker, true, { inEvent: true }));
                    if (!res.changed) { outLines.push(ln); continue; }
                    if (isEmptyEventPayload(res.text)) continue;
                    outLines.push(`${linePrefix}${evHead}${res.text}${evTail}`);
                }
                continue;
            }
            if (evType === 'APP') {
                const pipe = findTopLevelPipe(evInner);
                if (pipe >= 0) {
                    const appRaw = evInner.slice(0, pipe);
                    const restRaw = evInner.slice(pipe + 1);
                    const appHasCb = /\[callback/i.test(appRaw);
                    const appRes = appHasCb
                        ? replaceInlineTokens(appRaw, () => { dropped++; return null; })
                        : { text: appRaw, changed: false };
                    const appId = slugId(stripOuterQuotes(appRes.text));
                    const evPub = appHasCb || basePub || PUBLIC_APP_IDS.has(appId);
                    let appSender = lastSpeaker;
                    if (appId === 'social') {
                        const pipe2 = findTopLevelPipe(restRaw);
                        if (pipe2 >= 0) {
                            const maybeBy = resolveSpeakerId(stripOuterQuotes(restRaw.slice(0, pipe2)), m, o.resolveId);
                            if (maybeBy && m && isPlain(m.cast) && hasOwn(m.cast, maybeBy)) appSender = maybeBy;
                        }
                    }
                    const res = replaceInlineTokens(restRaw, tok => resolveAndFormat(tok, appSender, evPub, { inEvent: true }));
                    if (!appRes.changed && !res.changed) { outLines.push(ln); continue; }
                    if (!appId || isEmptyEventPayload(res.text)) continue;
                    outLines.push(`${linePrefix}${evHead}${appRes.text}|${res.text}${evTail}`);
                } else {
                    const res = replaceInlineTokens(evInner, tok => resolveAndFormat(tok, lastSpeaker, true, { inEvent: true }));
                    if (!res.changed) { outLines.push(ln); continue; }
                    if (isEmptyEventPayload(res.text)) continue;
                    outLines.push(`${linePrefix}${evHead}${res.text}${evTail}`);
                }
                continue;
            }
            const evPub = basePub || PUBLIC_EVENT_TAGS.has(evType);
            const res = replaceInlineTokens(evInner, tok => resolveAndFormat(tok, lastSpeaker, evPub, { inEvent: true }));
            if (!res.changed) { outLines.push(ln); continue; }
            if (isEmptyEventPayload(res.text)) continue;
            outLines.push(`${linePrefix}${evHead}${res.text}${evTail}`);
            continue;
        }

        const qp = skipQuotePrefix(body);
        let quotePrefix = qp ? qp.prefix : '';
        let quoteChanged = false;
        const rest = qp ? qp.rest : body;
        if (quotePrefix && /\[callback/i.test(quotePrefix)) {
            const trimmedPrefix = quotePrefix.trimEnd();
            const trailWs = quotePrefix.slice(trimmedPrefix.length);
            const qRes = replaceInlineTokens(trimmedPrefix, () => { dropped++; return null; });
            if (qRes.changed) {
                quotePrefix = qRes.text + trailWs;
                quoteChanged = true;
            }
        }
        const whole = parseCallbackToken(rest, { allowQuotePrefix: false });
        if (whole) {
            const formatted = resolveAndFormat(whole, lastSpeaker, basePub);
            if (formatted === null) continue; // Drop entire line (no orphan quote or broken image).
            outLines.push(`${linePrefix}${quotePrefix}${formatted}`);
            continue;
        }

        const res = replaceInlineTokens(rest, tok => resolveAndFormat(tok, lastSpeaker, basePub));
        if (!res.changed && !quoteChanged) {
            outLines.push(ln);
            continue;
        }
        if (!res.text || (quoteChanged && rest.startsWith(']') && res.text.trim() === ']')) continue;
        outLines.push(`${linePrefix}${quotePrefix}${res.text}`);
    }

    return { script: outLines.join('\n'), used, dropped };
}

/**
 * Validate a Social feed item's `img` + `callback`/`throwback` (also lifting `[CALLBACK:...]`
 * from `text`/`body`/`caption`/`snippet`). Strips `img`/`callback`/`throwback` if disallowed,
 * attaches a safe `throwback` stamp when valid (preferring `cand.stamp` when present), and returns
 * `{ item, usedId, valid }`. Never mutates `item`.
 * When `settings.enabled === false`, callback items (`callback: true`, `throwback`, or lifted
 * `[CALLBACK...]`) are stripped unless `opts.allowWhenDisabled === true`; non-callback `img`
 * validation still runs. Pass `opts.resolveAsset` to check persistent aliases/redirects/`m.images`.
 */
export function validateSocialCallback(item, opts = {}) {
    if (!isPlain(item)) return { item, usedId: '', valid: false };
    const o = isPlain(opts) ? opts : {};
    const m = o.m;
    const cfg = normalizeCallbackSettings(o.settings);
    const rng = typeof o.rng === 'function' ? o.rng : Math.random;
    const premiseFn = typeof o.containsArcPremise === 'function' ? o.containsArcPremise : defaultContainsArcPremise;
    const out = safeCopyPlain(item);

    const strip = () => {
        delete out.img;
        delete out.callback;
        delete out.throwback;
        return { item: out, usedId: '', valid: false };
    };

    let lifted = null;
    for (const field of ['text', 'body', 'caption', 'snippet']) {
        if (typeof out[field] !== 'string' || !/\[callback/i.test(out[field])) continue;
        const res = replaceInlineTokens(out[field], tok => {
            if (!lifted) lifted = tok;
            return null;
        });
        if (res.changed) out[field] = res.text;
    }

    const hasImg = hasOwn(out, 'img') && out.img !== undefined && out.img !== null;
    if (hasImg && typeof out.img !== 'string') return strip();
    const rawImg = hasImg ? out.img.trim() : '';
    if (!rawImg && hasOwn(out, 'img')) delete out.img;

    const hasCb = hasOwn(out, 'callback') && out.callback !== undefined && out.callback !== null;
    if (hasCb && typeof out.callback !== 'boolean') return strip();

    const hasTb = hasOwn(out, 'throwback') && out.throwback !== undefined && out.throwback !== null;
    if (hasTb && typeof out.throwback !== 'string') return strip();
    const rawTb = hasTb ? out.throwback.trim() : '';

    const isCallback = out.callback === true || !!rawTb || !!lifted;

    if (!isCallback && !rawImg) {
        delete out.img;
        delete out.callback;
        delete out.throwback;
        return { item: out, usedId: '', valid: true };
    }

    if (isCallback && !cfg.enabled && o.allowWhenDisabled !== true) {
        return strip();
    }

    const itemsList = collectItems(o.items);
    const knownIndex = buildKnownItemIndex(itemsList);
    let resolvedHit = null;
    if (rawImg) {
        const ra = callResolveAsset(o.resolveAsset, rawImg);
        if (ra.failed) return strip();
        resolvedHit = ra.hit;
    }
    const rawImgLow = rawImg.toLowerCase();
    const rawImgBase = rawImgLow ? rawImgLow.split('#')[0].split('?')[0].trim() : '';
    const isKnownImg = !!(rawImg && (
        knownIndex.knownIds.has(rawImgLow)
        || (rawImgBase && knownIndex.knownIds.has(rawImgBase))
        || resolvedHit
    ));

    if (!isCallback && rawImg && !isKnownImg) {
        if (o.allowNewImg === true && SAFE_NEW_IMG_RE.test(rawImg) && !isBadKey(rawImg)) {
            out.img = rawImg;
            delete out.callback;
            delete out.throwback;
            return { item: out, usedId: '', valid: true };
        }
        return strip();
    }

    const sender = resolveSpeakerId(o.sender || out.by || '', m, o.resolveId);
    if (!sender) return strip();

    const baseOpts = safeCopyPlain(o);
    const surface = cleanSurfaceKey(o.surface) || 'social';
    const exactPool = eligibleCallbackPool(Object.assign({}, baseOpts, {
        items: itemsList,
        sender,
        senders: null,
        audience: [],
        isPublic: true,
        mode: 'social',
        surface,
        ignoreCooldown: true,
        ignoreSurfaceCooldown: true,
        ignoreMinAge: true,
        ignoreUnused: true,
    }, !isCallback ? {
        ignoreActivity: true,
        allowEntity: true,
        settings: Object.assign({}, cfg, { includeShared: true, includeMemes: true }),
    } : null));

    if (!isCallback) {
        const hit = findExactCandidate(exactPool, rawImgLow, knownIndex, { resolvedHit, isPublic: true });
        if (!hit) return strip();
        out.img = hit.id;
        delete out.callback;
        delete out.throwback;
        return { item: out, usedId: '', valid: true };
    }

    let cand = null;
    let usedLifted = false;
    if (rawImg) {
        cand = findExactCandidate(exactPool, rawImgLow, knownIndex, { resolvedHit, isPublic: true });
    } else if (lifted) {
        const pickPool = eligibleCallbackPool(Object.assign({}, baseOpts, {
            items: itemsList,
            sender,
            senders: null,
            audience: [],
            isPublic: true,
            mode: 'social',
            surface,
            ignoreCooldown: !!o.ignoreCooldown,
            ignoreSurfaceCooldown: o.ignoreSurfaceCooldown !== false,
        }));
        cand = resolveOneToken(lifted, {
            exactPool,
            pickPool,
            knownIndex,
            resolveAsset: o.resolveAsset,
            isPublic: true,
            usedIds: new Set(),
            rng,
        });
        usedLifted = !!cand;
    }
    if (!cand) return strip();

    const matchedItem = knownIndex.itemById.get(cand.id.toLowerCase()) || null;
    const leakCtx = { m, it: matchedItem, leakAud: [], isPublic: true, hasSpoiler: o.hasSpoiler, premiseFn };

    if (usedLifted && lifted.caption && (out.text == null || (typeof out.text === 'string' && !out.text.trim()))) {
        const rawQs = rawQuoteSlices(lifted.raw);
        const rawCap = rawQs[0] !== undefined ? rawQs[0] : lifted.caption;
        const cCap = cleanTokenText(rawCap, MAX_CAPTION_LEN);
        if (cCap && !textHasLeakPair(rawCap, cCap, leakCtx)) out.text = cCap;
    }

    out.img = cand.id;
    out.callback = true;
    if (cand.stamp) {
        out.throwback = cand.stamp;
    } else {
        const rawStamp = rawTb || (usedLifted ? lifted.stamp : '') || '';
        const cStamp = cleanStampText(rawStamp);
        if (cStamp && !textHasLeakPair(rawStamp, cStamp, leakCtx)) out.throwback = cStamp;
        else delete out.throwback;
    }

    return { item: out, usedId: cand.id, valid: true };
}

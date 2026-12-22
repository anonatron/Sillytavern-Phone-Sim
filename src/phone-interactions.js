// Shared per-phone interaction store, deterministic IDs, hotlines, ephemeral social stories,
// zero-token local web search, and POV-safe view-model builders for the 15 base apps.
// Zero circular imports: depends only on events, world, weather, and world-design.

import { normalizeDialNumber, storyMinutes, parseTimeMin, ALL_PHONE_ACTS } from './events.js';
import { WORLD_SECTIONS } from './world.js';
import { sanitizeWeatherStore, condCatalog, condMeta, parseIso } from './weather.js';
import { sliceGraphemes, safeDesignColor } from './world-design.js';

export const BAD_KEYS = new Set([
    '__proto__', 'constructor', 'prototype', 'toString', 'valueOf',
    'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString',
    '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);
const BAD_KEYS_LOWER = new Set([...BAD_KEYS].map(k => k.toLowerCase()));

export const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
export const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)
    && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

export function isBadKey(raw) {
    if (typeof raw !== 'string') return true;
    const t = raw.trim();
    if (!t) return true;
    if (BAD_KEYS.has(t) || BAD_KEYS_LOWER.has(t.toLowerCase())) return true;
    return t in Object.prototype;
}

export function isSafeKey(k, max = 128) {
    if (typeof k !== 'string') return false;
    if (!k.length || k.length > max) return false;
    if (/[\u0000-\u001f\u007f]/.test(k)) return false;
    return !isBadKey(k);
}

export const slugId = s => String(s || '').toLowerCase().replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 40);

/** Validate an owner/character ID, rejecting prototype keys BEFORE and AFTER slugging. */
export function safeOwnerId(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 120 || isBadKey(trimmed)) return '';
    const id = slugId(trimmed);
    if (!id || isBadKey(id)) return '';
    return id;
}

export function hash32(str) {
    const s = String(str == null ? '' : str);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
}

export function cleanLine(v, max = 160) {
    if (v == null || typeof v === 'object') return '';
    return String(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function cleanText(v, max = 4000) {
    if (v == null || typeof v === 'object') return '';
    return String(v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim().slice(0, max);
}

export function cleanId(v, max = 96) {
    if (typeof v !== 'string' && typeof v !== 'number') return '';
    const s = String(v).replace(/[\u0000-\u001f\u007f]+/g, '').trim().slice(0, max);
    if (!s || isBadKey(s)) return '';
    return s;
}

export function safeCopy(src) {
    const out = {};
    if (!isPlain(src)) return out;
    for (const [k, v] of Object.entries(src)) {
        if (!isBadKey(k)) out[k] = v;
    }
    return out;
}

const cleanNum = (v, fb = null) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : fb;
    if (typeof v === 'string') {
        const s = v.trim();
        if (!s) return fb;
        const n = Number(s);
        return Number.isFinite(n) ? n : fb;
    }
    return fb;
};

/** Sanitize a browser/attachment URL, rejecting `javascript:`, `data:`, `vbscript:`, and other non-http(s) schemes. */
export function cleanSafeUrl(v, max = 240) {
    if (typeof v !== 'string') return '';
    const s = v.replace(/[\u0000-\u001f\u007f]+/g, '').trim().slice(0, max);
    if (!s || s.startsWith('//') || s.includes('\\')) return '';
    const compact = s.replace(/\s+/g, '');
    if (/^[a-z][a-z0-9+.-]*:/i.test(compact) && !/^https?:/i.test(compact)) return '';
    return s;
}

const cleanEmoji = (v, maxGraphemes = 16) => {
    if (typeof v !== 'string') return '';
    const s = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    const g = sliceGraphemes(s, maxGraphemes).trim();
    if (g.length <= 64) return g;
    const g4 = sliceGraphemes(s, 4).trim();
    if (g4.length <= 64) return g4;
    const g1 = sliceGraphemes(s, 1).trim();
    return g1.length <= 64 ? g1 : '';
};

export const makeUid = (prefix = 'id') => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export { normalizeDialNumber };
export const normalizePhoneNumber = normalizeDialNumber;

/* ------------------------------------------------------------------ Constants & Pagination */

export const FEED_PAGE_SIZE = 20;
export const PUBLIC_FEED_CAP = 60;
export const FORUM_FEED_CAP = 120;
export const STORY_TTL_MINUTES = 24 * 60;
export const STORY_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_LIVE_CALL_TURNS = 12;
export const MAX_UPLOAD_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_ACTS = 80;

export const JOB_STATUSES = Object.freeze(['saved', 'applied', 'accepted', 'in_progress', 'done', 'paid']);
export const MAIL_FOLDERS = Object.freeze(['inbox', 'archive', 'spam', 'trash', 'sent', 'drafts']);
export const NOTE_TINTS = Object.freeze(['', 'amber', 'rose', 'sage', 'sky', 'violet', 'slate']);
export const CAMERA_MODES = Object.freeze(['photo', 'selfie', 'portrait', 'scene', 'scan', 'candid']);
export const CAMERA_FACINGS = Object.freeze(['rear', 'front']);
export const RASTER_MIMES = Object.freeze(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp']);

export const STORE_CAPS = Object.freeze({
    owners: 200,
    scoped: 500,
    read: 1000,
    mutedAuthors: 200,
    pinnedPosts: 50,
    reportedPosts: 100,
    ownAnonIds: 200,
    jobs: 200,
    paidJobs: 500,
    chats: 300,
    reactions: 500,
    reactionsPerMsg: 24,
    contacts: 300,
    customContacts: 150,
    mailMeta: 500,
    mailDrafts: 50,
    mailSent: 100,
    mailReplyTo: 300,
    mailUnsub: 100,
    bookmarks: 100,
    tabs: 12,
    history: 100,
    workTasks: 100,
    workTaskDone: 300,
    workShifts: 100,
    notes: 200,
    notesDeleted: 60,
    notesPurged: 200,
    checklist: 60,
    tags: 12,
    photos: 500,
    photosDeleted: 200,
    voicemails: 100,
    deletedVoicemails: 200,
    callLogs: 100,
    callTurns: 30,
    discoveredHotlines: 200,
    hotlines: 100,
    socialStories: 120,
});

const PHONE_ACT_SET = new Set(ALL_PHONE_ACTS.map(x => x[0]));

/** Zero-token pagination helper (default 20 items per page, supports `Load more` beyond 20). */
export function paginateItems(list, { page = null, offset = 0, limit = FEED_PAGE_SIZE } = {}) {
    const arr = Array.isArray(list) ? list : [];
    const limRaw = cleanNum(limit, null);
    const lim = limRaw != null && limRaw > 0 ? Math.min(200, Math.max(1, Math.floor(limRaw))) : FEED_PAGE_SIZE;
    const total = arr.length;
    const pageCount = Math.max(1, Math.ceil(total / lim));
    const pageRaw = cleanNum(page, null);
    let off;
    if (pageRaw != null && pageRaw >= 1) {
        const cand = (Math.floor(pageRaw) - 1) * lim;
        off = Number.isSafeInteger(cand) ? cand : total;
    } else {
        const offRaw = cleanNum(offset, 0);
        const cand = Math.max(0, Math.floor(offRaw));
        off = Number.isSafeInteger(cand) ? cand : total;
    }
    const items = arr.slice(off, off + lim);
    const nextOffset = off + items.length;
    return {
        items,
        total,
        offset: off,
        limit: lim,
        hasMore: nextOffset < total,
        nextOffset: nextOffset < total ? nextOffset : null,
        page: Math.floor(off / lim) + 1,
        pageCount,
    };
}

/** Deterministic content-based ID when `item.id` is absent (never uses an array index). */
export function stableItemId(kind, item, fallback = '') {
    const k = slugId(kind || 'item') || 'item';
    const cleanPart = v => {
        if (v == null) return '';
        if (Array.isArray(v)) return v.map(x => (x == null || typeof x === 'object') ? '' : String(x).replace(/\u001f/g, '').trim()).join(',');
        if (typeof v === 'object') return '';
        return String(v).replace(/\u001f/g, '').trim();
    };
    if (item && typeof item === 'object' && !Array.isArray(item)) {
        for (const field of ['id', '_id', 'postId']) {
            if (hasOwn(item, field) && (typeof item[field] === 'string' || (typeof item[field] === 'number' && Number.isFinite(item[field])))) {
                const full = String(item[field]).replace(/[\u0000-\u001f\u007f]+/g, '').trim();
                if (!full) continue;
                if (isBadKey(full)) return `${k}_${hash32(full)}`;
                if (full.length > 96) return `${full.slice(0, 87)}_${hash32(full)}`;
                return full;
            }
        }
        const parts = [
            k,
            item.title, item.subject, item.text, item.body, item.q,
            item.from, item.by, item.source, item.community,
            item.date, item.day, item.time, item.img, item.where,
            item.reward, item.url, item.number, item.transcript,
            fallback,
        ].map(cleanPart);
        const extra = [
            item.start, item.end, item.location,
            item.with, item.status, item.at, item.to, item.payout,
        ].map(cleanPart);
        if (extra.some(Boolean)) parts.push(...extra);
        return `${k}_${hash32(parts.join('\u001f'))}`;
    }
    if (Array.isArray(item)) {
        return `${k}_${hash32([k, ...item.map(v => String(v == null ? '' : v).replace(/\u001f/g, '')), String(fallback || '').replace(/\u001f/g, '')].join('\u001f'))}`;
    }
    return `${k}_${hash32(`${k}\u001f${String(item == null ? '' : item).replace(/\u001f/g, '')}\u001f${String(fallback || '').replace(/\u001f/g, '')}`)}`;
}

/** Legacy Notes hash used by older pop-out saves (`hash32(title + '|' + body)`). */
export function legacyNoteKey(n) {
    const title = (n && typeof n === 'object' && !Array.isArray(n) ? n.title : (Array.isArray(n) ? n[0] : '')) || '';
    const body = (n && typeof n === 'object' && !Array.isArray(n) ? n.body : (Array.isArray(n) ? n[1] : (typeof n === 'string' ? n : ''))) || '';
    return hash32(String(title) + '|' + String(body));
}

/** Build a safe `${kind}:${id}` key for scoped interaction maps. */
export function scopedKey(kind, id) {
    const rawK = typeof kind === 'string' ? kind.trim() : '';
    if (!rawK || isBadKey(rawK)) return '';
    const k = slugId(rawK);
    const cid = cleanId(id, 96);
    if (!k || !cid || isBadKey(k)) return '';
    return `${k}:${cid}`;
}

/** Build a deterministic message-reaction key prefixed with `ckey` (and rewrite-safe sender tag) for ID-rewrite safety. */
export function messageReactionKey(ckey, { id = '', who = '', time = '', raw = '' } = {}) {
    if (typeof ckey !== 'string' && typeof ckey !== 'number') return '';
    const ck = cleanId(String(ckey).replace(/\|/g, '%7C'), 96);
    if (!ck) return '';
    const cid = cleanId(id, 80);
    if (cid) return `${ck}|${cid.replace(/\|/g, '%7C')}`;
    const w = safeOwnerId(who);
    const h = hash32(JSON.stringify([String(time || '').trim(), String(raw || '').trim()]));
    return w ? `${ck}|u:${w}:${h}` : `${ck}|m_${h}`;
}

/* ------------------------------------------------------------------ Story Clock & Ordering */

const toMin = parseTimeMin;
const STORY_SORT_BAND = 1e14;

/** Capture current story-clock fields for a newly created item. */
export function clockMeta(clock, now = Date.now()) {
    const c = isPlain(clock) ? clock : {};
    const day = cleanNum(c.day, null);
    const date = typeof c.date === 'string' && parseIso(c.date) ? c.date : '';
    const time = toMin(c.time) != null ? cleanLine(c.time, 12) : '';
    const sMin = storyMinutes(c);
    return { day, date, time, storyMin: sMin, at: now };
}

/** Format a deterministic story-clock timestamp and relative label (no fake random AGO strings). */
export function storyClockTimestamp(item, clock = null) {
    const it = isPlain(item) ? item : {};
    const ck = isPlain(clock) ? clock : {};
    const day = cleanNum(it.day, null);
    const date = typeof it.date === 'string' && parseIso(it.date) ? it.date : '';
    const time = cleanLine(it.time || '', 24);
    const tMin = toMin(time);
    const itemMin = cleanNum(it.storyMin, (day != null && day >= 1) ? (day - 1) * 1440 + (tMin ?? 0) : null);
    const curMin = storyMinutes(ck);
    const curDay = cleanNum(ck.day, null);
    let relative = '';
    if (itemMin != null && curMin != null && tMin != null && toMin(ck.time) != null) {
        const diff = curMin - itemMin;
        if (diff <= 0 && diff > -5) relative = 'Just now';
        else if (diff > 0 && diff < 60) relative = `${diff}m ago`;
        else if (diff >= 60 && diff < 1440 && (day == null || curDay == null || day === curDay)) relative = `${Math.floor(diff / 60)}h ago`;
        else if (diff >= 1440) {
            const d = Math.floor(diff / 1440);
            relative = d === 1 ? 'Yesterday' : `${d}d ago`;
        } else if (diff > 0) relative = 'Yesterday';
    } else if (day != null && curDay != null) {
        const dd = curDay - day;
        if (dd === 0) relative = time && tMin != null ? `Today, ${time}` : 'Today';
        else if (dd === 1) relative = 'Yesterday';
        else if (dd > 1) relative = `${dd}d ago`;
        else relative = `Day ${day}`;
    }
    const parts = [];
    if (day != null) parts.push(`Day ${day}`);
    else if (date) parts.push(date);
    if (time) parts.push(time);
    const label = relative || parts.join(' · ') || cleanLine(it.stamp || '', 40) || '';
    const atVal = Math.max(0, cleanNum(it.at, 0) || 0);
    const sortKey = itemMin != null
        ? STORY_SORT_BAND + Math.max(0, itemMin) * 1e6 + Math.min(999999, Math.log1p(atVal) * 1e4)
        : Math.min(STORY_SORT_BAND - 1, atVal);
    return { label, relative, full: parts.join(' · ') || label, day, date, time, storyMin: itemMin, sortKey };
}

/**
 * Sort feed items chronologically (oldest -> newest) using a strict weak ordering:
 * tier 0 (unstamped) < tier 1 (wall-clock `at` only) < tier 2 (story-clock `storyMin`/`day`).
 */
export function sortFeedChronological(items) {
    if (!Array.isArray(items) || items.length <= 1) return Array.isArray(items) ? items.slice() : [];
    const decorated = items.map((it, idx) => {
        const o = isPlain(it) ? it : {};
        const day = cleanNum(o.day, null);
        const tMin = toMin(o.time);
        const sMin = cleanNum(o.storyMin, (day != null && day >= 1) ? (day - 1) * 1440 + (tMin ?? 0) : null);
        const at = cleanNum(o.at, null);
        const tier = sMin != null ? 2 : (at != null ? 1 : 0);
        return { it, idx, tier, sMin, at };
    });
    decorated.sort((a, b) => {
        if (a.tier !== b.tier) return a.tier - b.tier;
        if (a.tier === 2 && a.sMin !== b.sMin) return a.sMin - b.sMin;
        if (a.tier >= 1) {
            const aAt = a.at != null ? a.at : -Infinity;
            const bAt = b.at != null ? b.at : -Infinity;
            if (aAt !== bAt) return aAt < bAt ? -1 : 1;
        }
        return a.idx - b.idx;
    });
    return decorated.map(d => d.it);
}

/* ------------------------------------------------------------------ Record Order / deleteChat Cutoff */

/**
 * Compute a strictly monotonic user-record order within the current chat-message slot
 * (or above a higher `hiddenChats` cutoff after ST message deletion/shrink) so a message
 * sent immediately after `deleteChat` stays strictly above the cutoff.
 */
export function nextUserRecordOrder(m, chatLen, ckey = '') {
    let slot = Math.max(0, Math.floor(cleanNum(chatLen, 0) || 0) - 1);
    let maxCutoff = -Infinity;
    if (m && isPlain(m.hiddenChats) && ckey) {
        for (const map of Object.values(m.hiddenChats)) {
            if (!isPlain(map) || !hasOwn(map, ckey)) continue;
            const c = cleanNum(map[ckey], null);
            if (c != null && c > maxCutoff) maxCutoff = c;
        }
    }
    if (maxCutoff >= slot + 1) {
        slot = Math.floor(maxCutoff);
    }
    const base = slot + 0.9;
    const ceil = slot + 1;
    let maxInSlot = -Infinity;
    const consider = v => {
        const n = cleanNum(v, null);
        if (n != null && n >= base && n < ceil && n > maxInSlot) maxInSlot = n;
    };
    if (m && isPlain(m.blocks)) {
        for (const r of Object.values(m.blocks)) {
            if (r && r.order != null) consider(r.order);
        }
    }
    if (maxCutoff > -Infinity) consider(maxCutoff);
    if (maxInSlot < base) return base;
    const step = maxInSlot + 1e-6;
    if (step < ceil - 1e-9) return step;
    const mid = maxInSlot + (ceil - maxInSlot) / 2;
    return mid > maxInSlot ? mid : maxInSlot + 1e-6;
}

/** Compute the new `hiddenChats` cutoff for `deleteChat`, preserving any higher prior cutoff. */
export function computeDeleteChatCutoff(recs, prevCutoff = null, chatLen = 0) {
    let maxOrd = -Infinity;
    for (const r of Array.isArray(recs) ? recs : []) {
        if (!r || typeof r !== 'object') continue;
        const n = cleanNum(r._order, null) ?? cleanNum(r.order, null);
        if (n != null && n > maxOrd) maxOrd = n;
    }
    const prev = cleanNum(prevCutoff, null);
    if (prev != null && prev > maxOrd) maxOrd = prev;
    if (!Number.isFinite(maxOrd)) {
        return Math.max(0, (cleanNum(chatLen, 0) || 0) - 1);
    }
    return maxOrd;
}

/* ------------------------------------------------------------------ Blocked Contacts SSOT */

/** Read-only check against `m.deviceState[ownerId].blocked` (never `m.blocked` or `m.appState`). */
export function isContactBlocked(m, ownerId, targetId) {
    const oid = safeOwnerId(ownerId);
    const tid = safeOwnerId(targetId);
    if (!m || !oid || !tid || oid === tid) return false;
    if (!isPlain(m.deviceState) || !hasOwn(m.deviceState, oid)) return false;
    const ds = m.deviceState[oid];
    if (!isPlain(ds) || !Array.isArray(ds.blocked)) return false;
    return ds.blocked.some(x => safeOwnerId(x) === tid);
}

export function isBlockedEitherWay(m, a, b) {
    return isContactBlocked(m, a, b) || isContactBlocked(m, b, a);
}

/** Return `''`, `'you_blocked'`, or `'blocked_by'` for `fromId` trying to contact `toId`. */
export function blockReason(m, fromId, toId) {
    if (isContactBlocked(m, fromId, toId)) return 'you_blocked';
    if (isContactBlocked(m, toId, fromId)) return 'blocked_by';
    return '';
}

/* ------------------------------------------------------------------ Wallet Payout Hook (6C) */

let _walletPayoutHook = null;
const _inFlightByMem = new WeakMap();
const _inFlightGlobal = new Map();
const _inFlightByJob = new WeakMap();

const payoutKeyOf = (oid, jid) => (oid && jid) ? `${oid}\u001f${jid}` : '';
function getInFlightMap(memObj, create = false) {
    if (!memObj || typeof memObj !== 'object') return _inFlightGlobal;
    let map = _inFlightByMem.get(memObj);
    if (!map && create) {
        map = new Map();
        _inFlightByMem.set(memObj, map);
    }
    return map || null;
}

/** Read-only check for whether a wallet payout is currently awaiting settlement. */
export function isJobPayoutInFlight(m, ownerId, jobId) {
    const key = payoutKeyOf(safeOwnerId(ownerId), cleanId(jobId, 96));
    if (!key) return false;
    const map = getInFlightMap(m, false);
    return !!(map && map.has(key));
}

/** Read-only lookup of a job's paid timestamp from `paidJobs` tombstones or `jobs[jobId].paidAt`. */
export function getPaidJobTimestamp(m, ownerId, jobId) {
    const oid = safeOwnerId(ownerId);
    const jid = cleanId(jobId, 96);
    if (!m || !oid || !jid || !isPlain(m.appState) || !hasOwn(m.appState, oid)) return null;
    const st = m.appState[oid];
    if (!isPlain(st)) return null;
    let best = null;
    if (isPlain(st.paidJobs) && hasOwn(st.paidJobs, jid)) {
        const t = cleanNum(st.paidJobs[jid], null);
        if (t != null && t >= 0) best = t > 0 ? t : 1;
    }
    if (isPlain(st.jobs) && hasOwn(st.jobs, jid) && isPlain(st.jobs[jid])) {
        const t = cleanNum(st.jobs[jid].paidAt, null);
        if (t != null && t >= 0) {
            const pos = t > 0 ? t : 1;
            best = best == null ? pos : Math.min(best, pos);
        }
    }
    return best;
}

/** Read-only check for whether a job has already been paid (including removed-job tombstones). */
export const isJobPaid = (m, ownerId, jobId) => getPaidJobTimestamp(m, ownerId, jobId) != null;

/** Record a persistent paid-job tombstone (preserving the earliest positive timestamp). */
export function recordPaidJob(m, ownerId, jobId, paidAt = Date.now()) {
    const oid = safeOwnerId(ownerId);
    const jid = cleanId(jobId, 96);
    if (!m || typeof m !== 'object' || !oid || !jid) return null;
    const st = ensureOwnerAppState(m, oid);
    if (!st) return null;
    const rawTs = cleanNum(paidAt, null);
    const ts = (rawTs != null && rawTs > 0) ? rawTs : Math.max(1, Date.now());
    if (!isPlain(st.paidJobs)) st.paidJobs = {};
    const prev = hasOwn(st.paidJobs, jid) ? cleanNum(st.paidJobs[jid], null) : null;
    const eff = (prev != null && prev > 0) ? Math.min(prev, ts) : ts;
    st.paidJobs[jid] = eff;
    st.paidJobs = capObjectTail(st.paidJobs, STORE_CAPS.paidJobs);
    return eff;
}

/** Register (or clear with `null`) the Phase 6C Wallet payout hook. Returns an unregister callback. */
export function registerWalletPayoutHook(fn) {
    if (fn === null || fn === undefined) {
        _walletPayoutHook = null;
        return () => {};
    }
    if (typeof fn !== 'function') throw new TypeError('Wallet payout hook must be a function or null.');
    _walletPayoutHook = fn;
    return () => { if (_walletPayoutHook === fn) _walletPayoutHook = null; };
}

export const getWalletPayoutHook = () => _walletPayoutHook;

/** Parse a human payout string (e.g. "$250", "1,200 cr", 500) into `{ amount, currency }`. Negative values clamp to 0. */
export function parsePayoutAmount(payout) {
    if (typeof payout === 'number') {
        if (!Number.isFinite(payout)) return { amount: null, currency: '' };
        return { amount: Math.max(0, Math.round(payout * 100) / 100), currency: '' };
    }
    const s = cleanLine(payout, 64);
    if (!s) return { amount: null, currency: '' };
    const m = /([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)/.exec(s);
    if (!m) return { amount: null, currency: '' };
    const amount = Number(m[1].replace(/,/g, ''));
    if (!Number.isFinite(amount)) return { amount: null, currency: '' };
    const before = s.slice(0, m.index).trim();
    const isNeg = /^[-−]/.test(before) || /(?:^|[\s($€£¥₹₩])[-−]\s*[$€£¥₹₩A-Za-z]{0,4}\s*$/.test(before);
    const rest = s.replace(m[0], '');
    const currency = (isNeg ? rest.replace(/[-−]/, '') : rest).replace(/\s+/g, ' ').trim().slice(0, 16);
    return { amount: isNeg ? 0 : Math.max(0, Math.round(amount * 100) / 100), currency };
}

const resolveLiveJob = (memObj, oid, jid) => {
    if (!memObj || !oid || !jid || !isPlain(memObj.appState) || !hasOwn(memObj.appState, oid)) return null;
    const st = memObj.appState[oid];
    if (!isPlain(st) || !isPlain(st.jobs) || !hasOwn(st.jobs, jid) || !isPlain(st.jobs[jid])) return null;
    return st.jobs[jid];
};

/**
 * Invoke the registered Wallet payout hook idempotently on `job.paidAt` and `m.appState[ownerId].paidJobs`.
 * Concurrent calls for the same payout await the in-flight promise instead of returning early or double-paying.
 * Re-resolves `m.appState[ownerId].jobs[jobId]` on settlement and rolls back cleanly on rejection or `{ ok: false }`.
 */
export async function triggerWalletPayout(job, { m = null, mem = null, ownerId, jobId, now = Date.now() } = {}) {
    if (!isPlain(job)) return { ok: false, paid: false, alreadyPaid: false, error: 'Invalid job.' };
    const memObj = (m && typeof m === 'object') ? m : ((mem && typeof mem === 'object') ? mem : null);
    const oid = safeOwnerId(ownerId);
    const jid = cleanId(jobId || job.id || '', 96);
    const fKey = payoutKeyOf(oid, jid);
    const existingMap = fKey ? getInFlightMap(memObj, false) : null;
    const pending = (existingMap && existingMap.get(fKey)) || _inFlightByJob.get(job) || null;
    if (pending) {
        const settled = await pending;
        if (settled && settled.ok) {
            return {
                ok: true, paid: false, hooked: !!settled.hooked, alreadyPaid: true, inFlight: true,
                paidAt: settled.paidAt, paidVia: settled.paidVia || '', payoutCredited: !!settled.payoutCredited,
            };
        }
        return {
            ok: false, paid: false, hooked: !!(settled && settled.hooked), alreadyPaid: false, inFlight: true,
            error: (settled && settled.error) || 'Wallet payout failed.',
        };
    }

    const jobPaid = cleanNum(job.paidAt, null);
    const tombPaid = (memObj && oid && jid) ? getPaidJobTimestamp(memObj, oid, jid) : null;
    const existingPaid = (jobPaid != null && jobPaid >= 0)
        ? (tombPaid != null ? Math.min(jobPaid > 0 ? jobPaid : 1, tombPaid) : (jobPaid > 0 ? jobPaid : 1))
        : tombPaid;
    if (existingPaid != null) {
        job.paidAt = existingPaid;
        const live = resolveLiveJob(memObj, oid, jid);
        if (live && live !== job && live.paidAt == null) live.paidAt = existingPaid;
        if (memObj && oid && jid) recordPaidJob(memObj, oid, jid, existingPaid);
        return {
            ok: true, paid: false, alreadyPaid: true, paidAt: existingPaid,
            paidVia: job.paidVia || (live && live.paidVia) || '',
            payoutCredited: !!(job.payoutCredited || (live && live.payoutCredited)),
        };
    }

    const nowN = cleanNum(now, null);
    const ts = (nowN != null && nowN > 0) ? nowN : Math.max(1, Date.now());
    const stampPaid = (via, credited) => {
        job.paidAt = ts;
        job.paidVia = via;
        job.payoutCredited = credited;
        const live = resolveLiveJob(memObj, oid, jid);
        if (live && live !== job) {
            live.paidAt = ts;
            live.paidVia = via;
            live.payoutCredited = credited;
        }
        if (memObj && oid && jid) recordPaidJob(memObj, oid, jid, ts);
    };
    const clearPaid = () => {
        job.paidAt = null;
        job.paidVia = '';
        job.payoutCredited = false;
        const live = resolveLiveJob(memObj, oid, jid);
        if (live && live !== job) {
            live.paidAt = null;
            live.paidVia = '';
            live.payoutCredited = false;
        }
    };

    const hook = _walletPayoutHook;
    if (typeof hook !== 'function') {
        stampPaid('unlinked', false);
        return { ok: true, paid: false, hooked: false, alreadyPaid: false, paidAt: ts, paidVia: 'unlinked', payoutCredited: false };
    }
    const { amount, currency } = parsePayoutAmount(job.payout);
    const payload = {
        ownerId: oid,
        jobId: jid || String(jobId || job.id || ''),
        title: String(job.title || ''),
        payout: job.payout,
        amount,
        currency,
        paidAt: ts,
        job: Object.assign(safeCopy(job), { paidAt: ts }),
    };
    const run = (async () => {
        try {
            await Promise.resolve();
            const res = await hook(payload, { m: memObj });
            if (res === false || (res && typeof res === 'object' && res.ok === false)) {
                clearPaid();
                return { ok: false, paid: false, hooked: true, alreadyPaid: false, paidVia: '', payoutCredited: false, error: cleanLine((res && res.error) || 'Wallet payout declined.', 160) };
            }
            if (res && typeof res === 'object' && res.paid === false) {
                const rawVia = typeof res.paidVia === 'string' ? res.paidVia.trim().toLowerCase() : '';
                if (!rawVia || rawVia === 'unlinked') {
                    stampPaid('unlinked', false);
                    return { ok: true, paid: false, hooked: false, alreadyPaid: false, paidAt: ts, paidVia: 'unlinked', payoutCredited: false, result: res };
                }
                clearPaid();
                return { ok: true, paid: false, hooked: true, alreadyPaid: false, paidVia: '', payoutCredited: false, result: res };
            }
            stampPaid('wallet', true);
            return { ok: true, paid: true, hooked: true, alreadyPaid: false, paidAt: ts, paidVia: 'wallet', payoutCredited: true, result: res };
        } catch (err) {
            clearPaid();
            return { ok: false, paid: false, hooked: true, alreadyPaid: false, paidVia: '', payoutCredited: false, error: cleanLine((err && err.message) || 'Wallet payout failed.', 160) };
        }
    })();
    const map = fKey ? getInFlightMap(memObj, true) : null;
    if (map) map.set(fKey, run);
    _inFlightByJob.set(job, run);
    try {
        return await run;
    } finally {
        if (map && map.get(fKey) === run) map.delete(fKey);
        if (_inFlightByJob.get(job) === run) _inFlightByJob.delete(job);
    }
}

/* ------------------------------------------------------------------ Phone Activity (m.acts) */

/** Append a normalized phone action to `m.acts` for `TRIGGER_TYPES` (`phone`) matching. */
export function recordAct(m, { what, who, to = [], app = '', target = '', number = '', hotlineId = '', status = '', op = '', at = Date.now() } = {}) {
    if (!m || typeof m !== 'object' || !PHONE_ACT_SET.has(what)) return null;
    const oid = safeOwnerId(who);
    if (!oid) return null;
    const toRaw = Array.isArray(to) ? to : (to ? [to] : []);
    const toClean = [...new Set(toRaw.map(x => cleanLine(x, 64)).filter(x => x && !isBadKey(x)))].slice(0, 12);
    const entry = {
        turn: Number(m.turn) || 0,
        at: Number.isFinite(Number(at)) ? Number(at) : Date.now(),
        what,
        who: oid,
        to: toClean,
        app: cleanLine(app, 48),
    };
    const tgt = cleanLine(target, 96);
    if (tgt && !isBadKey(tgt)) entry.target = tgt;
    const num = number ? normalizeDialNumber(number) : '';
    if (num) entry.number = num;
    const hid = cleanId(hotlineId, 64);
    if (hid) entry.hotlineId = hid;
    const st = cleanLine(status, 32);
    if (st) entry.status = st;
    const opC = cleanLine(op, 32);
    if (opC) entry.op = opC;
    const prev = Array.isArray(m.acts) ? m.acts : [];
    m.acts = [...prev, entry].slice(-MAX_ACTS);
    return entry;
}

/* ------------------------------------------------------------------ Store Normalization */

function capObjectTail(obj, max) {
    const keys = Object.keys(obj);
    if (keys.length <= max) return obj;
    const out = {};
    for (const k of keys.slice(-max)) out[k] = obj[k];
    return out;
}

function normStrList(raw, max, itemMax = 96) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const v of raw) {
        const s = cleanId(v, itemMax);
        if (!s || seen.has(s)) continue;
        seen.add(s);
        out.push(s);
    }
    return out.slice(-max);
}

const KNOWN_SCOPES = new Set([
    'social', 'news', 'forum', 'mail', 'work', 'voicemail', 'jobs', 'board',
    'calendar', 'notes', 'browser', 'gallery', 'photo', 'camera', 'chats',
    'chat', 'phone', 'contacts', 'weather',
    'wallet', 'maps', 'voicememos', 'music', 'clock',
]);
const splitScoped = (str, defaultKind) => {
    const idx = str.indexOf(':');
    if (idx > 0) {
        const prefix = str.slice(0, idx);
        if (prefix === defaultKind || KNOWN_SCOPES.has(prefix)) {
            return [prefix, str.slice(idx + 1)];
        }
    }
    return [defaultKind, str];
};

function normScopedBoolMap(raw, defaultKind, max) {
    const out = {};
    const put = (k, id) => {
        const sk = scopedKey(k, id);
        if (sk) out[sk] = true;
    };
    if (Array.isArray(raw)) {
        for (const v of raw) {
            if (typeof v !== 'string') continue;
            const [k, id] = splitScoped(v, defaultKind);
            put(k, id);
        }
    } else if (isPlain(raw)) {
        for (const [k, v] of Object.entries(raw)) {
            if (isBadKey(k)) continue;
            if (Array.isArray(v)) {
                for (const id of v) put(k, id);
            } else if (isPlain(v)) {
                for (const [id, on] of Object.entries(v)) if (on) put(k, id);
            } else if (v) {
                const [sk, id] = splitScoped(k, defaultKind);
                put(sk, id);
            }
        }
    }
    return capObjectTail(out, max);
}

function normVotes(raw) {
    const out = {};
    if (!isPlain(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
        if (isBadKey(k)) continue;
        const n = cleanNum(v, null);
        if (n !== 1 && n !== -1) continue;
        const [kind, id] = splitScoped(k, 'forum');
        const sk = scopedKey(kind, id);
        if (sk) out[sk] = n;
    }
    return capObjectTail(out, STORE_CAPS.scoped);
}

function normJob(id, raw) {
    if (!isPlain(raw)) return null;
    const status = JOB_STATUSES.includes(raw.status) ? raw.status : 'saved';
    const payout = typeof raw.payout === 'number' && Number.isFinite(raw.payout)
        ? Math.max(0, Math.round(raw.payout * 100) / 100)
        : cleanLine(raw.payout, 64);
    const rawPaid = cleanNum(raw.paidAt, null);
    const paidAt = (rawPaid != null && rawPaid >= 0) ? (rawPaid > 0 ? rawPaid : 1) : null;
    const paidVia = (raw.paidVia === 'wallet' || raw.paidVia === 'unlinked') ? raw.paidVia : '';
    const payoutCredited = paidAt != null && (raw.payoutCredited === true || paidVia === 'wallet');
    return {
        id,
        status,
        updatedAt: cleanNum(raw.updatedAt, 0) || 0,
        deadline: cleanLine(raw.deadline, 32),
        payout,
        title: cleanLine(raw.title, 140),
        paidAt,
        paidVia: paidAt != null ? paidVia : '',
        payoutCredited,
        calId: cleanId(raw.calId, 160),
        note: cleanText(raw.note, 400),
    };
}

function normPaidJobs(raw, jobs = null) {
    const out = {};
    const put = (k, v) => {
        const id = cleanId(k, 96);
        const n = cleanNum(v, null);
        if (!id || n == null || n < 0) return;
        const ts = n > 0 ? n : 1;
        out[id] = hasOwn(out, id) ? Math.min(out[id], ts) : ts;
    };
    if (isPlain(raw)) {
        for (const [k, v] of Object.entries(raw)) put(k, v);
    }
    if (isPlain(jobs)) {
        for (const [k, j] of Object.entries(jobs)) {
            if (isPlain(j) && j.paidAt != null) put(k, j.paidAt);
        }
    }
    return capObjectTail(out, STORE_CAPS.paidJobs);
}

function normContactMeta(raw) {
    if (!isPlain(raw)) return null;
    return {
        fav: !!raw.fav,
        savedAs: cleanLine(raw.savedAs, 60),
        note: cleanText(raw.note, 1000),
        number: cleanLine(raw.number, 40),
        birthday: cleanLine(raw.birthday, 24),
        role: cleanLine(raw.role, 80),
        address: cleanLine(raw.address, 160),
        email: cleanLine(raw.email, 120),
    };
}

function normCustomContact(raw) {
    if (!isPlain(raw)) return null;
    const name = cleanLine(raw.name || raw.savedAs || raw.number, 60);
    const number = cleanLine(raw.number, 40);
    const email = cleanLine(raw.email, 120);
    if (!name && !number && !email) return null;
    const id = cleanId(raw.id, 64) || `cc_${hash32(`${name}|${number}|${email}`)}`;
    return {
        id,
        name: name || number || email,
        savedAs: cleanLine(raw.savedAs, 60),
        number,
        email,
        birthday: cleanLine(raw.birthday, 24),
        role: cleanLine(raw.role, 80),
        address: cleanLine(raw.address, 160),
        note: cleanText(raw.note, 1000),
        fav: !!raw.fav,
        createdAt: cleanNum(raw.createdAt, 0) || 0,
        updatedAt: cleanNum(raw.updatedAt, 0) || 0,
    };
}

export function normAttachments(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const a of raw.slice(0, 8)) {
        if (typeof a === 'string') {
            const img = cleanId(a, 160);
            if (img) out.push({ kind: 'image', img, name: img });
            continue;
        }
        if (!isPlain(a)) continue;
        const kind = ['image', 'link', 'note', 'file', 'share'].includes(a.kind) ? a.kind : (a.img ? 'image' : 'file');
        const img = cleanId(a.img, 160);
        const name = cleanLine(a.name || a.title || img || 'Attachment', 100);
        const url = cleanSafeUrl(a.url, 240);
        const snippet = cleanLine(a.snippet || a.text, 200);
        if (!img && !name && !url) continue;
        out.push({ kind, name, img, url, snippet });
    }
    return out;
}

function scrubAttachments(list, canSeeImg, oid) {
    const out = [];
    for (const a of Array.isArray(list) ? list : []) {
        if (!isPlain(a)) continue;
        if (!a.img || typeof canSeeImg !== 'function' || canSeeImg(a.img, oid)) {
            out.push(safeCopy(a));
            continue;
        }
        if (a.kind === 'image' && !a.url && !a.snippet) continue;
        const cp = safeCopy(a);
        if (!cp.name || cp.name === a.img || cp.name === cleanLine(a.img, 100)) cp.name = 'Attachment';
        cp.img = '';
        out.push(cp);
    }
    return out;
}

function normMail(raw) {
    const out = { meta: {}, drafts: [], sent: [], replyTo: {}, unsubscribed: [] };
    if (!isPlain(raw)) return out;
    const metaSrc = isPlain(raw.meta) ? raw.meta : {};
    const putMeta = (k, v, overwrite = false) => {
        const id = cleanId(k, 96);
        if (!id || !isPlain(v)) return;
        const folder = MAIL_FOLDERS.includes(v.folder) ? v.folder : 'inbox';
        const starred = !!v.starred;
        if (starred || folder !== 'inbox') out.meta[id] = { starred, folder };
        else if (overwrite && hasOwn(out.meta, id)) delete out.meta[id];
    };
    for (const [k, v] of Object.entries(raw)) {
        if (['meta', 'drafts', 'sent', 'replyTo', 'unsubscribed'].includes(k)) continue;
        if (isPlain(v) && (hasOwn(v, 'starred') || hasOwn(v, 'folder'))) putMeta(k, v, false);
    }
    for (const [k, v] of Object.entries(metaSrc)) putMeta(k, v, true);
    out.meta = capObjectTail(out.meta, STORE_CAPS.mailMeta);
    if (Array.isArray(raw.drafts)) {
        for (const d of raw.drafts.slice(-STORE_CAPS.mailDrafts)) {
            if (!isPlain(d)) continue;
            const id = cleanId(d.id, 64) || stableItemId('draft', d);
            out.drafts.push({
                id,
                to: cleanLine(d.to, 120),
                subject: cleanLine(d.subject, 160),
                body: cleanText(d.body, 6000),
                replyTo: cleanId(d.replyTo, 96),
                img: cleanId(d.img, 160),
                attachments: normAttachments(d.attachments),
                updatedAt: cleanNum(d.updatedAt, 0) || 0,
            });
        }
    }
    if (Array.isArray(raw.sent)) {
        for (const s of raw.sent.slice(-STORE_CAPS.mailSent)) {
            if (!isPlain(s)) continue;
            const id = cleanId(s.id, 64) || stableItemId('mail', s);
            const sentRow = {
                id,
                to: cleanLine(s.to, 120),
                toName: cleanLine(s.toName, 80),
                from: cleanLine(s.from, 120),
                subject: cleanLine(s.subject, 160),
                body: cleanText(s.body, 6000),
                replyTo: cleanId(s.replyTo, 96),
                img: cleanId(s.img, 160),
                attachments: normAttachments(s.attachments),
                time: cleanLine(s.time, 24),
                day: cleanNum(s.day, null),
                date: typeof s.date === 'string' && parseIso(s.date) ? s.date : '',
                at: cleanNum(s.at, 0) || 0,
            };
            if (s.anon === true) sentRow.anon = true;
            if (s.burner === true) sentRow.burner = true;
            out.sent.push(sentRow);
        }
    }
    if (isPlain(raw.replyTo)) {
        for (const [k, v] of Object.entries(raw.replyTo)) {
            const id = cleanId(k, 96), parent = cleanId(v, 96);
            if (id && parent) out.replyTo[id] = parent;
        }
        out.replyTo = capObjectTail(out.replyTo, STORE_CAPS.mailReplyTo);
    }
    out.unsubscribed = normStrList(raw.unsubscribed, STORE_CAPS.mailUnsub, 120);
    return out;
}

function normBrowser(raw) {
    const out = { bookmarks: [], tabs: [], history: [], incognito: false };
    if (!isPlain(raw)) return out;
    out.incognito = !!raw.incognito;
    if (Array.isArray(raw.bookmarks)) {
        const seen = new Set();
        for (const b of raw.bookmarks.slice(-STORE_CAPS.bookmarks)) {
            if (!isPlain(b)) continue;
            const url = cleanSafeUrl(b.url, 240);
            const title = cleanLine(b.title || url, 120);
            if (!title && !url) continue;
            const id = cleanId(b.id, 64) || stableItemId('bm', { title, url });
            if (seen.has(id)) continue;
            seen.add(id);
            out.bookmarks.push({
                id, title: title || url, url,
                snippet: cleanLine(b.snippet, 220),
                kind: cleanLine(b.kind, 24),
                refId: cleanId(b.refId, 96),
                at: cleanNum(b.at, 0) || 0,
            });
        }
    }
    if (Array.isArray(raw.tabs)) {
        const tabCounts = new Map();
        for (const t of raw.tabs.slice(-STORE_CAPS.tabs)) {
            if (!isPlain(t)) continue;
            const url = cleanSafeUrl(t.url, 240);
            const query = cleanLine(t.query, 160);
            const title = cleanLine(t.title || query || url || 'New tab', 80);
            const at = cleanNum(t.at, 0) || 0;
            const sig = `${title}\u001f${url}\u001f${query}\u001f${at}`;
            const occ = (tabCounts.get(sig) || 0) + 1;
            tabCounts.set(sig, occ);
            const id = cleanId(t.id, 64) || stableItemId('tab', { title, url, q: query, at }, occ === 1 ? '' : String(occ));
            out.tabs.push({
                id,
                title,
                url,
                query,
                kind: cleanLine(t.kind, 24),
                refId: cleanId(t.refId, 96),
                active: !!t.active,
                at,
            });
        }
    }
    if (Array.isArray(raw.history)) {
        for (const h of raw.history.slice(-STORE_CAPS.history)) {
            if (!isPlain(h)) continue;
            const q = cleanLine(h.q, 160);
            const url = cleanSafeUrl(h.url, 240);
            const title = cleanLine(h.title || q || url, 120);
            if (!q && !title && !url) continue;
            out.history.push({
                id: cleanId(h.id, 64) || stableItemId('bh', { q, title, url, time: h.at }),
                q, title, url,
                kind: cleanLine(h.kind, 24),
                refId: cleanId(h.refId, 96),
                at: cleanNum(h.at, 0) || 0,
            });
        }
    }
    return out;
}

function normWork(raw) {
    const out = { signedIn: false, signedInAt: null, tasks: [], taskDone: {}, shifts: [] };
    if (!isPlain(raw)) return out;
    out.signedIn = !!raw.signedIn;
    out.signedInAt = cleanNum(raw.signedInAt, null);
    if (Array.isArray(raw.tasks)) {
        for (const t of raw.tasks.slice(-STORE_CAPS.workTasks)) {
            if (!isPlain(t)) continue;
            const title = cleanLine(t.title, 140);
            if (!title) continue;
            const id = cleanId(t.id, 64) || stableItemId('task', t);
            const pri = ['low', 'normal', 'high', 'urgent'].includes(t.priority) ? t.priority : 'normal';
            out.tasks.push({
                id, title,
                body: cleanText(t.body, 600),
                due: cleanLine(t.due, 32),
                priority: pri,
                done: !!t.done,
                assignedBy: cleanLine(t.assignedBy, 60),
                at: cleanNum(t.at, 0) || 0,
            });
        }
    }
    if (isPlain(raw.taskDone)) {
        for (const [k, v] of Object.entries(raw.taskDone)) {
            const id = cleanId(k, 96);
            if (id && v) out.taskDone[id] = true;
        }
        out.taskDone = capObjectTail(out.taskDone, STORE_CAPS.workTaskDone);
    }
    if (Array.isArray(raw.shifts)) {
        for (const s of raw.shifts.slice(-STORE_CAPS.workShifts)) {
            if (!isPlain(s)) continue;
            const title = cleanLine(s.title || 'Shift', 100);
            const id = cleanId(s.id, 64) || stableItemId('shift', s);
            out.shifts.push({
                id, title,
                date: typeof s.date === 'string' && parseIso(s.date) ? s.date : '',
                day: cleanNum(s.day, null),
                start: cleanLine(s.start, 16),
                end: cleanLine(s.end, 16),
                location: cleanLine(s.location, 100),
                note: cleanLine(s.note, 200),
                at: cleanNum(s.at, 0) || 0,
            });
        }
    }
    return out;
}

export function normalizeNote(raw, { allowDeleted = false } = {}) {
    if (typeof raw === 'string') {
        const body = cleanText(raw, 8000);
        const title = cleanLine(body.split('\n')[0], 120) || 'Note';
        const lk = legacyNoteKey(raw);
        return {
            id: `nt_${lk}`, legacyKey: lk, title, body, pinned: false,
            checklist: [], tags: [], folder: '', tint: '', locked: false, pin: '',
            img: '', createdAt: 0, updatedAt: 0, day: null, date: '', time: '',
        };
    }
    if (Array.isArray(raw)) {
        const title = cleanLine(raw[0], 120) || 'Note';
        const body = cleanText(raw[1], 8000);
        const lk = legacyNoteKey(raw);
        return {
            id: `nt_${lk}`, legacyKey: lk, title, body, pinned: false,
            checklist: [], tags: [], folder: '', tint: '', locked: false, pin: '',
            img: '', createdAt: 0, updatedAt: 0, day: null, date: '', time: '',
        };
    }
    if (!isPlain(raw)) return null;
    const locked = !!raw.locked;
    const body = cleanText(raw.body, 8000);
    const rawTitle = cleanLine(raw.title, 120);
    const title = rawTitle || (locked ? 'Locked note' : (cleanLine(body.split('\n')[0], 60) || 'Note'));
    const lk = cleanId(raw.legacyKey, 32) || legacyNoteKey(raw);
    const id = cleanId(raw.id, 64) || `nt_${lk}`;
    const checklist = [];
    if (Array.isArray(raw.checklist)) {
        const ckCounts = new Map();
        for (const ci of raw.checklist.slice(0, STORE_CAPS.checklist)) {
            if (!isPlain(ci)) continue;
            const text = cleanLine(ci.text, 240);
            if (!text) continue;
            const occ = (ckCounts.get(text) || 0) + 1;
            ckCounts.set(text, occ);
            const cid = cleanId(ci.id, 48) || `ck_${hash32(occ === 1 ? text : `${text}\u001f${occ}`)}`;
            checklist.push({ id: cid, text, done: !!ci.done });
        }
    }
    const tags = [];
    const seenTag = new Set();
    if (Array.isArray(raw.tags)) {
        for (const t of raw.tags) {
            if (typeof t !== 'string' && (typeof t !== 'number' || !Number.isFinite(t))) continue;
            const c = cleanLine(String(t).replace(/^#+/, ''), 28);
            const low = c.toLowerCase();
            if (!c || seenTag.has(low)) continue;
            seenTag.add(low);
            tags.push(c);
            if (tags.length >= STORE_CAPS.tags) break;
        }
    }
    const tintRaw = cleanLine(raw.tint, 16).toLowerCase();
    const tint = NOTE_TINTS.includes(tintRaw) ? tintRaw : '';
    const pin = typeof raw.pin === 'string' || typeof raw.pin === 'number'
        ? String(raw.pin).replace(/[\u0000-\u001f\u007f]+/g, '').trim().slice(0, 32)
        : '';
    const out = {
        id,
        legacyKey: lk,
        title,
        body,
        pinned: !!raw.pinned,
        checklist,
        tags,
        folder: cleanLine(raw.folder, 40),
        tint,
        locked,
        pin,
        img: cleanId(raw.img, 160),
        createdAt: cleanNum(raw.createdAt, 0) || 0,
        updatedAt: cleanNum(raw.updatedAt, 0) || 0,
        day: cleanNum(raw.day, null),
        date: typeof raw.date === 'string' && parseIso(raw.date) ? raw.date : '',
        time: cleanLine(raw.time, 16),
    };
    if (allowDeleted) out.deletedAt = cleanNum(raw.deletedAt, 0) || 0;
    return out;
}

const lockedNoteTitleOf = (n, snooping = false) => {
    if (snooping || !n || !n.title) return 'Locked note';
    const first = n.body ? String(n.body).split('\n')[0] : '';
    if (first && (n.title === cleanLine(first, 60) || n.title === cleanLine(first, 30))) return 'Locked note';
    return n.title;
};

function normNotes(raw) {
    const out = { items: [], deleted: [], purged: [] };
    if (isPlain(raw)) out.purged = normStrList(raw.purged, STORE_CAPS.notesPurged, 64);
    const purgedSet = new Set(out.purged);
    const isPurged = n => purgedSet.has(n.id) || !!(n.legacyKey && purgedSet.has(n.legacyKey));
    const srcItems = Array.isArray(raw) ? raw : (isPlain(raw) && Array.isArray(raw.items) ? raw.items : []);
    const seen = new Set();
    for (const r of srcItems) {
        if (isPlain(r) && r.hideFromMe) continue;
        const n = normalizeNote(r);
        if (!n || seen.has(n.id) || isPurged(n)) continue;
        seen.add(n.id);
        out.items.push(n);
    }
    out.items = out.items.slice(-STORE_CAPS.notes);
    if (isPlain(raw) && Array.isArray(raw.deleted)) {
        const dSeen = new Set();
        for (const r of raw.deleted) {
            if (isPlain(r) && r.hideFromMe) continue;
            const n = normalizeNote(r, { allowDeleted: true });
            if (!n || dSeen.has(n.id) || seen.has(n.id) || isPurged(n)) continue;
            dSeen.add(n.id);
            out.deleted.push(n);
        }
        out.deleted = out.deleted.slice(-STORE_CAPS.notesDeleted);
    }
    return out;
}

function normPhotos(raw) {
    const out = { favorites: [], hidden: [], deleted: [], purged: [], captions: {} };
    if (!isPlain(raw)) return out;
    out.purged = normStrList(raw.purged, STORE_CAPS.photos, 160);
    const purgedSet = new Set(out.purged.map(x => x.toLowerCase()));
    const notPurged = id => !purgedSet.has(id.toLowerCase());
    out.favorites = normStrList(raw.favorites, STORE_CAPS.photos, 160).filter(notPurged);
    out.hidden = normStrList(raw.hidden, STORE_CAPS.photos, 160).filter(notPurged);
    if (Array.isArray(raw.deleted)) {
        const seen = new Set();
        for (const d of raw.deleted.slice(-STORE_CAPS.photosDeleted)) {
            const id = typeof d === 'string' ? cleanId(d, 160) : (isPlain(d) ? cleanId(d.id, 160) : '');
            if (!id || seen.has(id) || !notPurged(id)) continue;
            seen.add(id);
            out.deleted.push({ id, deletedAt: isPlain(d) ? (cleanNum(d.deletedAt, 0) || 0) : 0 });
        }
    }
    if (isPlain(raw.captions)) {
        for (const [k, v] of Object.entries(raw.captions)) {
            const id = cleanId(k, 160);
            const cap = cleanLine(v, 280);
            if (id && cap && notPurged(id)) out.captions[id] = cap;
        }
        out.captions = capObjectTail(out.captions, STORE_CAPS.photos);
    }
    return out;
}

/** Normalize a voicemail transcript identically to thread-line dedupe (quote-stripping and 400-char DSL cap). */
export function normalizeVoicemailTranscript(raw) {
    if (typeof raw !== 'string' && !(typeof raw === 'number' && Number.isFinite(raw))) return '';
    return String(raw)
        .replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400)
        .replace(/[|\[\]"“”'‘’]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

const cleanVmPeer = raw => cleanLine(raw, 64).replace(/\|+/g, '').trim();

/** Deterministic, non-plaintext tombstone key for matching a deleted voicemail against thread-line `ev_*` items. */
export function voicemailTombstoneKey(peer, transcript) {
    const nTx = normalizeVoicemailTranscript(transcript);
    if (!nTx) return '';
    const p = cleanVmPeer(peer);
    return `vmt:${hash32(`${p}|${hash32(nTx)}`)}`;
}

/** Build internal tombstone entries (ID plus rewritable `vm:<peer>|<txHash>`, never plaintext transcript). */
export function voicemailTombstoneEntries(vm, id = '') {
    const out = [];
    const push = v => { const s = cleanId(v, 96); if (s && !out.includes(s)) out.push(s); };
    if (id) {
        const sid = cleanId(id, 96);
        if (sid && !sid.startsWith('vm:')) push(sid);
    }
    if (isPlain(vm)) {
        if (vm.id) {
            const vid = cleanId(vm.id, 96);
            if (vid && !vid.startsWith('vm:')) push(vid);
        }
        const nTx = normalizeVoicemailTranscript(vm.transcript || vm.text || '');
        if (nTx) {
            const txHash = hash32(nTx);
            const who = cleanVmPeer(vm.direction === 'out' ? (vm.to || '') : (vm.from || ''));
            const num = cleanVmPeer(vm.number || '');
            if (who && !isBadKey(who)) push(`vm:${who}|${txHash}`);
            if (num && num !== who && !isBadKey(num)) push(`vm:${num}|${txHash}`);
            if (!who && !num) push(`vm:|${txHash}`);
        }
    }
    return out;
}

const VM_TOMB_RE = /^vm:([^|]{0,64})\|([0-9a-f]{8})$/;

function normVoicemail(raw) {
    if (!isPlain(raw)) return null;
    const transcript = cleanText(raw.transcript || raw.text, 2000);
    if (!transcript) return null;
    const id = cleanId(raw.id, 64) || stableItemId('vm', raw);
    const words = transcript.split(/\s+/).filter(Boolean).length;
    const dur = cleanNum(raw.durationSec, null);
    return {
        id,
        from: cleanLine(raw.from, 64),
        fromName: cleanLine(raw.fromName, 80),
        to: cleanLine(raw.to, 64),
        number: cleanLine(raw.number, 40),
        transcript,
        durationSec: dur != null ? Math.max(1, Math.min(600, Math.round(dur))) : Math.max(3, Math.min(180, Math.round(words / 2.2))),
        direction: raw.direction === 'out' ? 'out' : 'in',
        read: !!raw.read,
        time: cleanLine(raw.time, 24),
        day: cleanNum(raw.day, null),
        date: typeof raw.date === 'string' && parseIso(raw.date) ? raw.date : '',
        at: cleanNum(raw.at, 0) || 0,
    };
}

function normCallLog(raw) {
    if (!isPlain(raw)) return null;
    const id = cleanId(raw.id, 64) || stableItemId('call', raw);
    const turns = [];
    if (Array.isArray(raw.turns)) {
        for (const t of raw.turns.slice(-STORE_CAPS.callTurns)) {
            if (!isPlain(t)) continue;
            const text = cleanText(t.text, 1000);
            if (!text) continue;
            turns.push({ by: cleanLine(t.by, 64), text, at: cleanNum(t.at, 0) || 0 });
        }
    }
    return {
        id,
        with: cleanLine(raw.with, 64),
        withName: cleanLine(raw.withName, 80),
        number: cleanLine(raw.number, 40),
        hotlineId: cleanId(raw.hotlineId, 64),
        direction: raw.direction === 'in' ? 'in' : 'out',
        status: ['answered', 'missed', 'no_answer', 'hotline', 'blocked', 'voicemail', 'ended'].includes(raw.status) ? raw.status : 'ended',
        turns,
        transcript: cleanText(raw.transcript, 4000),
        durationSec: Math.max(0, Math.min(7200, Math.round(cleanNum(raw.durationSec, 0) || 0))),
        time: cleanLine(raw.time, 24),
        day: cleanNum(raw.day, null),
        date: typeof raw.date === 'string' && parseIso(raw.date) ? raw.date : '',
        at: cleanNum(raw.at, 0) || 0,
    };
}

export function emptyOwnerAppState() {
    return {
        likes: {},
        follows: {},
        saves: {},
        mutedAuthors: [],
        pinnedPosts: [],
        reportedPosts: [],
        ownAnonIds: [],
        votes: {},
        jobs: {},
        paidJobs: {},
        read: {},
        chats: {},
        reactions: {},
        contacts: {},
        customContacts: [],
        mail: { meta: {}, drafts: [], sent: [], replyTo: {}, unsubscribed: [] },
        browser: { bookmarks: [], tabs: [], history: [], incognito: false },
        work: { signedIn: false, signedInAt: null, tasks: [], taskDone: {}, shifts: [] },
        notes: { items: [], deleted: [], purged: [] },
        photos: { favorites: [], hidden: [], deleted: [], purged: [], captions: {} },
        voicemails: [],
        deletedVoicemails: [],
        callLogs: [],
        discoveredHotlines: [],
        weatherUnit: '',
        weatherArea: '',
    };
}

export function normalizeOwnerAppState(raw, ownerId = '') {
    const out = emptyOwnerAppState();
    if (!isPlain(raw)) return out;
    const oid = ownerId ? safeOwnerId(ownerId) : '';
    out.likes = normScopedBoolMap(raw.likes, 'social', STORE_CAPS.scoped);
    out.follows = normScopedBoolMap(raw.follows, 'social', STORE_CAPS.scoped);
    out.saves = normScopedBoolMap(raw.saves, 'social', STORE_CAPS.scoped);
    out.mutedAuthors = normStrList(raw.mutedAuthors, STORE_CAPS.mutedAuthors, 64);
    out.pinnedPosts = normStrList(raw.pinnedPosts, STORE_CAPS.pinnedPosts, 96);
    if (Array.isArray(raw.reportedPosts)) {
        for (const r of raw.reportedPosts.slice(-STORE_CAPS.reportedPosts)) {
            if (typeof r === 'string') {
                const id = cleanId(r, 96);
                if (id) out.reportedPosts.push({ id, reason: '', at: 0 });
            } else if (isPlain(r)) {
                const id = cleanId(r.id, 96);
                if (id) out.reportedPosts.push({ id, reason: cleanLine(r.reason, 160), at: cleanNum(r.at, 0) || 0 });
            }
        }
    }
    out.ownAnonIds = normStrList(raw.ownAnonIds, STORE_CAPS.ownAnonIds, 96);
    out.votes = normVotes(raw.votes);
    if (isPlain(raw.jobs)) {
        for (const [k, v] of Object.entries(raw.jobs)) {
            const id = cleanId(k, 96);
            if (!id) continue;
            const j = normJob(id, v);
            if (j) out.jobs[id] = j;
        }
        out.paidJobs = normPaidJobs(raw.paidJobs, out.jobs);
        out.jobs = capObjectTail(out.jobs, STORE_CAPS.jobs);
    } else {
        out.paidJobs = normPaidJobs(raw.paidJobs, null);
    }
    out.read = normScopedBoolMap(raw.read, 'mail', STORE_CAPS.read);
    if (isPlain(raw.chats)) {
        for (const [k, v] of Object.entries(raw.chats)) {
            const ck = cleanId(k, 96);
            if (!ck || !isPlain(v)) continue;
            const entry = {
                pinned: !!v.pinned,
                muted: !!v.muted,
                archived: !!v.archived,
                draft: cleanText(v.draft, 2000),
            };
            if (entry.pinned || entry.muted || entry.archived || entry.draft) out.chats[ck] = entry;
        }
        out.chats = capObjectTail(out.chats, STORE_CAPS.chats);
    }
    if (isPlain(raw.reactions)) {
        for (const [k, v] of Object.entries(raw.reactions)) {
            const mk = cleanId(k, 180);
            if (!mk || !Array.isArray(v)) continue;
            const list = [];
            const seen = new Set();
            for (const r of v) {
                if (!isPlain(r)) continue;
                const emoji = cleanEmoji(r.emoji, 16);
                const by = safeOwnerId(r.by) || cleanLine(r.by, 40);
                if (!emoji || !by || isBadKey(by)) continue;
                const sig = `${emoji}\u001f${by}`;
                if (seen.has(sig)) continue;
                seen.add(sig);
                list.push({ emoji, by });
                if (list.length >= STORE_CAPS.reactionsPerMsg) break;
            }
            if (list.length) out.reactions[mk] = list;
        }
        out.reactions = capObjectTail(out.reactions, STORE_CAPS.reactions);
    }
    if (isPlain(raw.contacts)) {
        for (const [k, v] of Object.entries(raw.contacts)) {
            const tid = safeOwnerId(k);
            if (!tid || (oid && tid === oid)) continue;
            const cm = normContactMeta(v);
            if (cm) out.contacts[tid] = cm;
        }
        out.contacts = capObjectTail(out.contacts, STORE_CAPS.contacts);
    }
    if (Array.isArray(raw.customContacts)) {
        const seen = new Set();
        for (const c of raw.customContacts.slice(-STORE_CAPS.customContacts)) {
            const cc = normCustomContact(c);
            if (!cc || seen.has(cc.id)) continue;
            seen.add(cc.id);
            out.customContacts.push(cc);
        }
    }
    out.mail = normMail(raw.mail);
    out.browser = normBrowser(raw.browser);
    out.work = normWork(raw.work);
    out.notes = normNotes(raw.notes);
    out.photos = normPhotos(raw.photos);
    if (Array.isArray(raw.voicemails)) {
        for (const v of raw.voicemails.slice(-STORE_CAPS.voicemails)) {
            const vm = normVoicemail(v);
            if (vm) out.voicemails.push(vm);
        }
    }
    out.deletedVoicemails = normStrList(raw.deletedVoicemails, STORE_CAPS.deletedVoicemails, 96);
    if (Array.isArray(raw.callLogs)) {
        for (const c of raw.callLogs.slice(-STORE_CAPS.callLogs)) {
            const cl = normCallLog(c);
            if (cl) out.callLogs.push(cl);
        }
    }
    out.discoveredHotlines = normStrList(raw.discoveredHotlines, STORE_CAPS.discoveredHotlines, 64);
    const wu = String(raw.weatherUnit || '').trim().toUpperCase();
    out.weatherUnit = (wu === 'C' || wu === 'F') ? wu : '';
    out.weatherArea = cleanLine(raw.weatherArea, 80);
    return out;
}

export function normalizeAppStateMap(raw) {
    const out = {};
    if (!isPlain(raw)) return out;
    let count = 0;
    for (const [k, v] of Object.entries(raw)) {
        const oid = safeOwnerId(k);
        if (!oid || !isPlain(v)) continue;
        if (hasOwn(out, oid)) {
            out[oid] = mergeOwnerAppState(out[oid], normalizeOwnerAppState(v, oid), oid);
        } else {
            if (count >= STORE_CAPS.owners) continue;
            out[oid] = normalizeOwnerAppState(v, oid);
            count++;
        }
    }
    return out;
}

/** Read-only getter: never mutates `m.appState` when an owner has no stored interactions. */
export function getOwnerAppState(m, ownerId) {
    const oid = safeOwnerId(ownerId);
    if (!m || !oid || !isPlain(m.appState) || !hasOwn(m.appState, oid)) return emptyOwnerAppState();
    return normalizeOwnerAppState(m.appState[oid], oid);
}

/** Mutating getter: ensures `m.appState[oid]` exists and is normalized in place (preserving `st` and `jobs[id]` identity). */
export function ensureOwnerAppState(m, ownerId) {
    const oid = safeOwnerId(ownerId);
    if (!m || typeof m !== 'object' || !oid) return null;
    if (!isPlain(m.appState)) m.appState = {};
    const hasCur = hasOwn(m.appState, oid);
    if (!hasCur && Object.keys(m.appState).length >= STORE_CAPS.owners) return null;
    const cur = hasCur && isPlain(m.appState[oid]) ? m.appState[oid] : null;
    const norm = normalizeOwnerAppState(cur, oid);
    if (!cur || Object.getPrototypeOf(cur) !== Object.prototype) {
        m.appState[oid] = norm;
        return norm;
    }
    if (isPlain(cur.jobs) && Object.getPrototypeOf(cur.jobs) === Object.prototype) {
        for (const jk of Object.keys(cur.jobs)) {
            if (!hasOwn(norm.jobs, jk)) delete cur.jobs[jk];
        }
        for (const [jk, jv] of Object.entries(norm.jobs)) {
            if (hasOwn(cur.jobs, jk) && isPlain(cur.jobs[jk]) && Object.getPrototypeOf(cur.jobs[jk]) === Object.prototype) {
                const tgt = cur.jobs[jk];
                for (const fk of Object.keys(tgt)) if (!hasOwn(jv, fk)) delete tgt[fk];
                Object.assign(tgt, jv);
            } else {
                cur.jobs[jk] = jv;
            }
        }
        norm.jobs = cur.jobs;
    }
    for (const k of Object.keys(cur)) {
        if (!hasOwn(norm, k)) delete cur[k];
    }
    Object.assign(cur, norm);
    return cur;
}

export const isLiked = (st, kind, id) => { const k = scopedKey(kind, id); return !!(k && st && hasOwn(st.likes, k) && st.likes[k]); };
export const isFollowing = (st, kind, id) => { const k = scopedKey(kind, id); return !!(k && st && hasOwn(st.follows, k) && st.follows[k]); };
export const isSaved = (st, kind, id) => { const k = scopedKey(kind, id); return !!(k && st && hasOwn(st.saves, k) && st.saves[k]); };
export const isRead = (st, kind, id) => { const k = scopedKey(kind, id); return !!(k && st && hasOwn(st.read, k) && st.read[k]); };
export const getVote = (st, id, kind = 'forum') => { const k = scopedKey(kind, id); return (k && st && hasOwn(st.votes, k)) ? st.votes[k] : 0; };

/* ------------------------------------------------------------------ Hotlines */

export function normalizeHotline(raw) {
    if (!isPlain(raw)) return null;
    const number = cleanLine(raw.number, 64);
    const normNumber = normalizeDialNumber(number);
    if (!normNumber) return null;
    const label = cleanLine(raw.label || raw.name || number, 80) || number;
    const id = cleanId(raw.id, 64) || `hl_${hash32(normNumber + '|' + label)}`;
    const response = cleanText(raw.response || raw.transcript || '', 2000);
    const responses = Array.isArray(raw.responses)
        ? raw.responses.map(x => cleanText(x, 2000)).filter(Boolean).slice(0, 12)
        : [];
    const dialedBy = Array.isArray(raw.dialedBy)
        ? [...new Set(raw.dialedBy.map(safeOwnerId).filter(Boolean))].slice(0, 200)
        : [];
    const setFlag = cleanLine(raw.setFlag, 80);
    return {
        id,
        number,
        normNumber,
        label,
        response: response || responses[0] || 'You have reached an automated line. No one is available to take your call.',
        responses,
        category: cleanLine(raw.category || 'service', 32) || 'service',
        secret: !!raw.secret,
        unlisted: !!raw.unlisted,
        hideFromMe: !!raw.hideFromMe,
        enabled: raw.enabled !== false,
        once: !!raw.once,
        setFlag: isBadKey(setFlag) ? '' : setFlag,
        eventId: cleanId(raw.eventId, 96),
        dialedBy,
        dialedCount: Math.max(0, Math.round(cleanNum(raw.dialedCount, 0) || 0)),
        createdAt: cleanNum(raw.createdAt, 0) || 0,
        updatedAt: cleanNum(raw.updatedAt, 0) || 0,
    };
}

export function normalizeHotlines(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seenId = new Set();
    const seenNum = new Set();
    for (const r of raw) {
        if (out.length >= STORE_CAPS.hotlines) break;
        const h = normalizeHotline(r);
        if (!h || seenId.has(h.id) || seenNum.has(h.normNumber)) continue;
        seenId.add(h.id);
        seenNum.add(h.normNumber);
        out.push(h);
    }
    return out;
}

/**
 * POV-safe hotline directory for `srcdoc`.
 * `hideFromMe` hotlines are always omitted (fail-closed, matching other `hideFromMe` records).
 * Secret and unlisted hotlines are strictly omitted until discovered/dialed by `ownerId`.
 * Never exposes `hideFromMe`, `setFlag`, `eventId`, `dialedBy`, or scripted `response`.
 */
export function publicHotlinesFor(m, ownerId, { hasSpoiler = null, snooping = false } = {}) {
    const oid = safeOwnerId(ownerId);
    const list = m && Array.isArray(m.hotlines) ? normalizeHotlines(m.hotlines) : [];
    const st = oid ? getOwnerAppState(m, oid) : emptyOwnerAppState();
    const disc = new Set(st.discoveredHotlines);
    const out = [];
    for (const h of list) {
        if (!h || !h.enabled || h.hideFromMe) continue;
        const discovered = !!(oid && (disc.has(h.id) || h.dialedBy.includes(oid)));
        if ((h.secret || h.unlisted) && !discovered) continue;
        const checkText = `${h.label} ${h.category} ${h.number}`;
        if (containsArcPremise(m, checkText)) continue;
        if (typeof hasSpoiler === 'function' && hasSpoiler(checkText)) continue;
        out.push({
            id: h.id,
            number: h.number,
            normNumber: h.normNumber,
            label: h.label,
            category: h.category,
            discovered,
        });
    }
    return out;
}

/* ------------------------------------------------------------------ Ephemeral Social Stories */

export function normalizeSocialStory(raw) {
    if (!isPlain(raw)) return null;
    const isAnon = raw.anon === true || raw.burner === true;
    let by = '';
    if (isAnon) {
        const h = typeof raw.by === 'string' ? cleanLine(raw.by, 48) : '';
        const hs = slugId(h);
        if (h && !isBadKey(h) && (!hs || !isBadKey(hs))) by = h;
    } else {
        by = safeOwnerId(raw.by);
    }
    const text = cleanText(raw.text, 500);
    const img = cleanId(raw.img, 160);
    if (!by || (!text && !img)) return null;
    const rawCreated = cleanNum(raw.createdAt, null);
    const createdAt = (rawCreated != null && rawCreated > 0) ? rawCreated : 0;
    const sMin = cleanNum(raw.storyMin, null);
    const expiresStoryMin = cleanNum(raw.expiresStoryMin, sMin != null ? sMin + STORY_TTL_MINUTES : null);
    const expiresAt = cleanNum(raw.expiresAt, createdAt > 0 ? createdAt + STORY_TTL_MS : null);
    const viewedBy = Array.isArray(raw.viewedBy)
        ? [...new Set(raw.viewedBy.map(safeOwnerId).filter(v => v && (isAnon || v !== by)))].slice(0, 200)
        : [];
    const out = {
        id: cleanId(raw.id, 64) || stableItemId('st', { by, text, img, time: createdAt }),
        by,
        text,
        img,
        bg: safeDesignColor(raw.bg, ''),
        createdAt,
        storyMin: sMin,
        day: cleanNum(raw.day, null),
        date: typeof raw.date === 'string' && parseIso(raw.date) ? raw.date : '',
        time: cleanLine(raw.time, 16),
        expiresStoryMin,
        expiresAt,
        viewedBy,
        hideFromMe: !!raw.hideFromMe,
    };
    if (raw.anon === true) out.anon = true;
    if (raw.burner === true) out.burner = true;
    return out;
}

export function normalizeSocialStories(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const r of raw.slice(-STORE_CAPS.socialStories)) {
        const s = normalizeSocialStory(r);
        if (!s || seen.has(s.id)) continue;
        seen.add(s.id);
        out.push(s);
    }
    return out;
}

/** True when an ephemeral story is still inside its 24-hour story-time (or wall-clock fallback) window. */
export function isStoryActive(story, clock = null, now = Date.now()) {
    if (!isPlain(story)) return false;
    const curMin = storyMinutes(clock);
    const expMin = cleanNum(story.expiresStoryMin, null);
    const startMin = cleanNum(story.storyMin, null);
    if (curMin != null && expMin != null) {
        if (startMin != null && curMin < startMin) return false;
        return curMin < expMin;
    }
    if (clock && typeof clock === 'object' && typeof clock.date === 'string' && typeof story.date === 'string') {
        const curDt = parseIso(clock.date);
        const stDt = parseIso(story.date);
        if (curDt && stDt) {
            const curDateMin = Math.floor(curDt.getTime() / 60000) + (parseTimeMin(clock.time) ?? 0);
            const stDateMin = Math.floor(stDt.getTime() / 60000) + (parseTimeMin(story.time) ?? 0);
            if (curDateMin < stDateMin) return false;
            return (curDateMin - stDateMin) < STORY_TTL_MINUTES;
        }
    }
    const nowMs = cleanNum(now, null);
    const expAt = cleanNum(story.expiresAt, null);
    if (expAt == null || nowMs == null) return false;
    const createdAt = cleanNum(story.createdAt, 0) || 0;
    if (createdAt > 0 && nowMs < createdAt) return false;
    return nowMs < expAt;
}

/** POV-safe active social stories (applies `pictureGate`, hidden/blocked/spoiler filters, and `snooping` gate). */
export function publicStoriesFor(m, ownerId, { clock = null, now = Date.now(), canSeeImg = null, hasSpoiler = null, snooping = false } = {}) {
    const oid = safeOwnerId(ownerId);
    if (!m || !oid || !Array.isArray(m.socialStories)) return [];
    const cast = isPlain(m.cast) ? m.cast : {};
    const st = getOwnerAppState(m, oid);
    const muted = new Set(st.mutedAuthors.map(x => safeOwnerId(x) || String(x || '').toLowerCase()).filter(Boolean));
    const ck = clock || m.clock || {};
    const wrapped = [];
    for (const raw of m.socialStories) {
        const s = normalizeSocialStory(raw);
        if (!s || s.hideFromMe || !isStoryActive(s, ck, now)) continue;
        const isAnon = s.anon === true || s.burner === true;
        const isMine = !isAnon && s.by === oid;
        if (!isMine) {
            const bySlug = safeOwnerId(s.by);
            if ((!isAnon && isBlockedEitherWay(m, oid, s.by)) || muted.has(s.by) || muted.has(s.by.toLowerCase()) || (bySlug && muted.has(bySlug))) continue;
            if (!isAnon && hasOwn(cast, s.by) && isHiddenChar(cast[s.by])) continue;
            if (isAnon && (containsArcPremise(m, s.by) || (typeof hasSpoiler === 'function' && hasSpoiler(s.by)))) continue;
        }
        let img = s.img;
        if (img && typeof canSeeImg === 'function' && !canSeeImg(img, oid, { isPublic: !isMine, by: s.by })) img = '';
        if (!img && !s.text) continue;
        if (s.text && (containsArcPremise(m, s.text) || (typeof hasSpoiler === 'function' && hasSpoiler(s.text)))) continue;
        const showViewers = isMine && !snooping;
        const safeViewers = showViewers
            ? s.viewedBy.filter(v => !(hasOwn(cast, v) && isHiddenChar(cast[v])))
            : [];
        wrapped.push({
            day: s.day,
            time: s.time,
            storyMin: s.storyMin,
            at: s.createdAt > 0 ? s.createdAt : null,
            _row: Object.assign({
                id: s.id,
                by: s.by,
                text: s.text,
                img,
                bg: s.bg,
                day: s.day,
                date: s.date,
                time: s.time,
                createdAt: s.createdAt,
                expiresStoryMin: s.expiresStoryMin,
                viewed: isMine || s.viewedBy.includes(oid),
                viewCount: showViewers ? safeViewers.length : undefined,
                viewedBy: showViewers ? safeViewers : undefined,
                stamp: storyClockTimestamp(s, ck).label,
            }, s.anon ? { anon: true } : {}, s.burner ? { burner: true } : {}),
        });
    }
    return sortFeedChronological(wrapped).map(x => x._row);
}

/* ------------------------------------------------------------------ Notes Helpers & PIN Safety */

/** Constant-time-style equality check for diegetic note PINs (fails closed when locked with an empty PIN). */
export function verifyNotePin(note, candidate) {
    if (!isPlain(note)) return false;
    if (!note.locked) return true;
    const want = String(note.pin || '').replace(/[\u0000-\u001f\u007f]+/g, '').trim();
    if (!want) return false;
    if (typeof candidate !== 'string' && typeof candidate !== 'number') return false;
    const got = String(candidate).replace(/[\u0000-\u001f\u007f]+/g, '').trim();
    if (got.length !== want.length) return false;
    let diff = 0;
    for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
    return diff === 0;
}

/** Merge legacy `feeds.notes` into `st.notes.items` idempotently (never resurrects deleted/purged notes). */
export function mergeLegacyNotes(st, legacyList) {
    if (!st || !isPlain(st.notes) || !Array.isArray(legacyList) || !legacyList.length) return false;
    const knownIds = new Set([
        ...st.notes.items.map(n => n.id),
        ...st.notes.deleted.map(n => n.id),
        ...st.notes.purged,
    ]);
    const knownLegacy = new Set([
        ...st.notes.items.map(n => n.legacyKey).filter(Boolean),
        ...st.notes.deleted.map(n => n.legacyKey).filter(Boolean),
        ...st.notes.purged,
    ]);
    let changed = false;
    for (const raw of legacyList) {
        if (!raw) continue;
        if (isPlain(raw) && (raw.deleted || raw.deletedAt != null || raw.hideFromMe)) continue;
        const n = normalizeNote(raw);
        if (!n) continue;
        if (knownIds.has(n.id) || (n.legacyKey && knownLegacy.has(n.legacyKey))) continue;
        knownIds.add(n.id);
        if (n.legacyKey) knownLegacy.add(n.legacyKey);
        st.notes.items.push(n);
        changed = true;
    }
    if (st.notes.items.length > STORE_CAPS.notes) st.notes.items = st.notes.items.slice(-STORE_CAPS.notes);
    return changed;
}

/** Project a note for `srcdoc`: NEVER includes `pin`; redacts body/checklist/img/tags/folder while locked out. */
export function publicNoteFor(note, { unlocked = false, canSeeImg = null, ownerId = '', isDeleted = false, snooping = false, snoopUnlocked = false } = {}) {
    if (isPlain(note) && note.hideFromMe) return null;
    const n = normalizeNote(note, { allowDeleted: isDeleted });
    if (!n) return null;
    const hasPin = !!n.pin;
    const effUnlocked = snooping ? !!snoopUnlocked : !!unlocked;
    const isLockedOut = n.locked && !effUnlocked;
    if (isDeleted && isLockedOut && snooping) return null;
    let img = isLockedOut ? '' : n.img;
    if (img && typeof canSeeImg === 'function' && !canSeeImg(img, ownerId)) img = '';
    const out = {
        id: n.id,
        title: isLockedOut ? lockedNoteTitleOf(n, !!snooping) : n.title,
        body: isLockedOut ? '' : n.body,
        pinned: n.pinned,
        checklist: isLockedOut ? [] : n.checklist.map(c => Object.assign({}, c)),
        tags: isLockedOut ? [] : n.tags.slice(),
        folder: isLockedOut ? '' : n.folder,
        tint: n.tint,
        locked: n.locked,
        hasPin,
        unlocked: n.locked ? effUnlocked : true,
        img,
        createdAt: n.createdAt,
        updatedAt: n.updatedAt,
        day: n.day,
        date: n.date,
        time: n.time,
    };
    if (isDeleted) {
        out.deleted = true;
        out.deletedAt = n.deletedAt;
    }
    return out;
}

/** Sync `ph.feeds[notesKey]` from `st.notes.items` with zero plaintext PINs, redacted locked metadata, and preserved `hideFromMe` rows. */
export function syncNotesFeed(ph, notesKey, st) {
    if (!ph || typeof ph !== 'object' || !isSafeKey(notesKey, 48) || !st || !isPlain(st.notes)) return [];
    if (!isPlain(ph.feeds)) ph.feeds = {};
    const prev = Array.isArray(ph.feeds[notesKey]) ? ph.feeds[notesKey] : [];
    const preservedHidden = prev.filter(p => isPlain(p) && p.hideFromMe);
    const seqById = new Map();
    for (const p of prev) {
        if (isPlain(p) && Number.isFinite(p._seq)) {
            if (p.id) seqById.set(String(p.id), p._seq);
            seqById.set('lk:' + legacyNoteKey(p), p._seq);
        }
    }
    const items = Array.isArray(st.notes.items) ? st.notes.items : [];
    const next = [];
    for (const n of items) {
        if (!isPlain(n) || n.hideFromMe) continue;
        const locked = !!n.locked;
        const row = {
            id: n.id,
            title: locked ? lockedNoteTitleOf(n, false) : n.title,
            body: locked ? '' : n.body,
            pinned: !!n.pinned,
            locked,
            hasPin: !!n.pin,
            folder: locked ? '' : (n.folder || ''),
            tint: n.tint || '',
            updatedAt: n.updatedAt || 0,
        };
        if (!locked && n.img) row.img = n.img;
        const seq = seqById.has(n.id) ? seqById.get(n.id) : seqById.get('lk:' + n.legacyKey);
        if (Number.isFinite(seq)) row._seq = seq;
        next.push(row);
    }
    const combined = preservedHidden.length ? [...preservedHidden, ...next] : next;
    ph.feeds[notesKey] = combined;
    return combined;
}

/** Project an owner's `appState` safely for `srcdoc` (never includes `pin`, `ownAnonIds`, `paidJobs`, or `*.purged`). */
export function publicAppStateFor(m, ownerId, { unlockedNotes = null, canSeeImg = null, legacyNotes = null, snooping = false, snoopSession = null } = {}) {
    const oid = safeOwnerId(ownerId);
    const st = getOwnerAppState(m, oid);
    if (Array.isArray(legacyNotes) && legacyNotes.length) mergeLegacyNotes(st, legacyNotes);
    const uSet = unlockedNotes instanceof Set ? unlockedNotes : new Set(Array.isArray(unlockedNotes) ? unlockedNotes : []);
    const cast = (m && isPlain(m.cast)) ? m.cast : {};
    const isHiddenId = raw => {
        const id = safeOwnerId(raw);
        return !!(id && id !== oid && hasOwn(cast, id) && isHiddenChar(cast[id]));
    };
    const imgOk = id => !!(id && (typeof canSeeImg !== 'function' || canSeeImg(id, oid)));
    const scrubMailRow = row => {
        const cp = Object.assign({}, row, { attachments: scrubAttachments(row.attachments, canSeeImg, oid) });
        if (cp.img && !imgOk(cp.img)) cp.img = '';
        return cp;
    };
    const out = Object.assign({}, st);
    delete out.ownAnonIds;
    delete out.paidJobs;

    const pubFollows = {};
    for (const [fk, v] of Object.entries(st.follows)) {
        if (!v) continue;
        const idx = fk.indexOf(':');
        if (idx > 0 && isHiddenId(fk.slice(idx + 1))) continue;
        pubFollows[fk] = true;
    }
    out.follows = pubFollows;
    out.mutedAuthors = st.mutedAuthors.filter(x => !isHiddenId(x));

    const pubContacts = {};
    for (const [tid, cm] of Object.entries(st.contacts)) {
        if (!isHiddenId(tid)) pubContacts[tid] = cm;
    }
    out.contacts = pubContacts;

    const pubReactions = {};
    for (const [mk, list] of Object.entries(st.reactions)) {
        const bar = mk.indexOf('|');
        const ck = bar > 0 ? mk.slice(0, bar) : '';
        if (/^(?:c:)?D:/.test(ck) && ck.replace(/^(?:c:)?D:/, '').split('+').some(isHiddenId)) continue;
        const rest = bar > 0 ? mk.slice(bar + 1) : '';
        if (rest.startsWith('u:') && isHiddenId(rest.slice(2).split(':')[0])) continue;
        const filtered = list.filter(r => r && !isHiddenId(r.by));
        if (filtered.length) pubReactions[mk] = filtered;
    }
    out.reactions = pubReactions;

    out.voicemails = st.voicemails.filter(v => v && !isHiddenId(v.from) && !isHiddenId(v.to));
    const pubVmDel = [];
    const pubVmSeen = new Set();
    for (const entry of st.deletedVoicemails) {
        if (typeof entry !== 'string') continue;
        const mm = VM_TOMB_RE.exec(entry);
        let key = entry;
        if (mm) {
            if (mm[1] && isHiddenId(mm[1])) continue;
            key = `vmt:${hash32(`${mm[1]}|${mm[2]}`)}`;
        } else if (entry.startsWith('vm:')) {
            continue;
        }
        if (key && !pubVmSeen.has(key)) { pubVmSeen.add(key); pubVmDel.push(key); }
    }
    out.deletedVoicemails = pubVmDel;
    out.callLogs = st.callLogs
        .filter(c => c && !isHiddenId(c.with))
        .map(c => Object.assign({}, c, { turns: c.turns.filter(t => t && !isHiddenId(t.by)) }));

    const activeSnoop = !!(snooping && oid && isPlain(snoopSession) && safeOwnerId(snoopSession.targetId) === oid);
    const snoopNoteSet = activeSnoop && Array.isArray(snoopSession.unlockedNotes) ? new Set(snoopSession.unlockedNotes.map(String)) : null;
    const snoopAllowHidden = !!(activeSnoop && snoopSession.unlockedHidden === true);
    const snoopAllowDeleted = !!(activeSnoop && snoopSession.allowDeleted === true);
    const hiddenPhotoSet = new Set(st.photos.hidden.map(x => x.toLowerCase()));
    const deletedPhotoSet = new Set(st.photos.deleted.map(d => d.id.toLowerCase()));
    const snoopBlocked = id => {
        if (!snooping) return false;
        const low = id.toLowerCase();
        if (!snoopAllowHidden && hiddenPhotoSet.has(low)) return true;
        if (!snoopAllowDeleted && deletedPhotoSet.has(low)) return true;
        return false;
    };
    const pubCaptions = {};
    for (const [k, v] of Object.entries(st.photos.captions)) {
        if (imgOk(k) && !snoopBlocked(k)) pubCaptions[k] = v;
    }
    const showHiddenPhotos = !snooping || snoopAllowHidden;
    const showDeletedPhotos = !snooping || snoopAllowDeleted;
    out.photos = {
        favorites: st.photos.favorites.filter(id => imgOk(id) && !snoopBlocked(id)),
        hidden: showHiddenPhotos ? st.photos.hidden.filter(imgOk) : [],
        deleted: showDeletedPhotos
            ? st.photos.deleted
                .filter(d => imgOk(d.id) && (showHiddenPhotos || !hiddenPhotoSet.has(d.id.toLowerCase())))
                .map(d => ({ id: d.id, deletedAt: d.deletedAt }))
            : [],
        captions: pubCaptions,
    };

    out.mail = Object.assign({}, st.mail, {
        drafts: st.mail.drafts.map(scrubMailRow),
        sent: st.mail.sent.map(scrubMailRow),
    });
    const showDeletedNotes = !activeSnoop || snoopAllowDeleted;
    out.notes = {
        items: st.notes.items.map(n => publicNoteFor(n, { unlocked: !snooping && uSet.has(n.id), snoopUnlocked: !!(snoopNoteSet && snoopNoteSet.has(n.id)), canSeeImg, ownerId: oid, snooping })).filter(Boolean),
        deleted: showDeletedNotes
            ? st.notes.deleted.map(n => publicNoteFor(n, { unlocked: !snooping && uSet.has(n.id), snoopUnlocked: !!(snoopNoteSet && snoopNoteSet.has(n.id)), canSeeImg, ownerId: oid, isDeleted: true, snooping })).filter(Boolean)
            : [],
    };
    return out;
}

/* ------------------------------------------------------------------ Memory Lifecycle (merge/rewrite/prune/reset/import) */

function mergeMapKeepLast(keepObj, dropObj, max, combine = null) {
    const out = {};
    const k = isPlain(keepObj) ? keepObj : {};
    const d = isPlain(dropObj) ? dropObj : {};
    for (const [key, val] of Object.entries(d)) {
        if (isBadKey(key) || hasOwn(k, key)) continue;
        out[key] = val;
    }
    for (const [key, val] of Object.entries(k)) {
        if (isBadKey(key)) continue;
        out[key] = (combine && hasOwn(d, key)) ? combine(val, d[key], key) : val;
    }
    return max ? capObjectTail(out, max) : out;
}

function mergeListKeepLast(keepArr, dropArr, max) {
    const k = Array.isArray(keepArr) ? keepArr : [];
    const d = Array.isArray(dropArr) ? dropArr : [];
    const kSet = new Set(k);
    const out = [...new Set(d.filter(x => !kSet.has(x))), ...kSet];
    return max ? out.slice(-max) : out;
}

function mergeById(keepArr, dropArr, max) {
    const kList = Array.isArray(keepArr) ? keepArr : [];
    const dList = Array.isArray(dropArr) ? dropArr : [];
    const keepMap = new Map();
    for (const it of kList) {
        if (!isPlain(it) || !it.id) continue;
        if (keepMap.has(it.id)) keepMap.delete(it.id);
        keepMap.set(it.id, it);
    }
    const dropMap = new Map();
    for (const it of dList) {
        if (!isPlain(it) || !it.id || keepMap.has(it.id)) continue;
        if (dropMap.has(it.id)) dropMap.delete(it.id);
        dropMap.set(it.id, it);
    }
    return [...dropMap.values(), ...keepMap.values()].slice(-max);
}

export function mergeOwnerAppState(keepRaw, dropRaw, ownerId = '') {
    const k = normalizeOwnerAppState(keepRaw, ownerId);
    const d = normalizeOwnerAppState(dropRaw, ownerId);
    const merged = emptyOwnerAppState();
    merged.likes = mergeMapKeepLast(k.likes, d.likes, STORE_CAPS.scoped);
    merged.follows = mergeMapKeepLast(k.follows, d.follows, STORE_CAPS.scoped);
    merged.saves = mergeMapKeepLast(k.saves, d.saves, STORE_CAPS.scoped);
    merged.mutedAuthors = mergeListKeepLast(k.mutedAuthors, d.mutedAuthors, STORE_CAPS.mutedAuthors);
    merged.pinnedPosts = mergeListKeepLast(k.pinnedPosts, d.pinnedPosts, STORE_CAPS.pinnedPosts);
    merged.reportedPosts = mergeById(k.reportedPosts, d.reportedPosts, STORE_CAPS.reportedPosts);
    merged.ownAnonIds = mergeListKeepLast(k.ownAnonIds, d.ownAnonIds, STORE_CAPS.ownAnonIds);
    merged.votes = mergeMapKeepLast(k.votes, d.votes, STORE_CAPS.scoped);
    merged.paidJobs = mergeMapKeepLast(k.paidJobs, d.paidJobs, STORE_CAPS.paidJobs, (kt, dt) => Math.min(kt, dt));
    merged.jobs = mergeMapKeepLast(k.jobs, d.jobs, STORE_CAPS.jobs, (kj, dj) => {
        const paidAt = kj.paidAt ?? dj.paidAt ?? null;
        const payoutCredited = paidAt != null && !!(kj.payoutCredited || dj.payoutCredited);
        const paidVia = paidAt != null
            ? ((kj.paidVia === 'wallet' || dj.paidVia === 'wallet') ? 'wallet' : (kj.paidVia || dj.paidVia || ''))
            : '';
        return Object.assign({}, kj, { paidAt, paidVia, payoutCredited });
    });
    merged.read = mergeMapKeepLast(k.read, d.read, STORE_CAPS.read);
    merged.chats = mergeMapKeepLast(k.chats, d.chats, STORE_CAPS.chats, (v, prev) => ({
        pinned: prev.pinned || v.pinned,
        muted: prev.muted || v.muted,
        archived: prev.archived && v.archived,
        draft: v.draft || prev.draft,
    }));
    // Outer map is tail-capped (keep last); inner per-message list is head-capped (keep first).
    merged.reactions = mergeMapKeepLast(k.reactions, d.reactions, STORE_CAPS.reactions, (kList, dList) => [...kList, ...dList]);
    merged.contacts = mergeMapKeepLast(k.contacts, d.contacts, STORE_CAPS.contacts, (v, prev) => ({
        fav: v.fav || prev.fav,
        savedAs: v.savedAs || prev.savedAs,
        note: v.note || prev.note,
        number: v.number || prev.number,
        birthday: v.birthday || prev.birthday,
        role: v.role || prev.role,
        address: v.address || prev.address,
        email: v.email || prev.email,
    }));
    merged.customContacts = mergeById(k.customContacts, d.customContacts, STORE_CAPS.customContacts);
    merged.mail = {
        meta: mergeMapKeepLast(k.mail.meta, d.mail.meta, STORE_CAPS.mailMeta),
        drafts: mergeById(k.mail.drafts, d.mail.drafts, STORE_CAPS.mailDrafts),
        sent: mergeById(k.mail.sent, d.mail.sent, STORE_CAPS.mailSent),
        replyTo: mergeMapKeepLast(k.mail.replyTo, d.mail.replyTo, STORE_CAPS.mailReplyTo),
        unsubscribed: mergeListKeepLast(k.mail.unsubscribed, d.mail.unsubscribed, STORE_CAPS.mailUnsub),
    };
    merged.browser = {
        bookmarks: mergeById(k.browser.bookmarks, d.browser.bookmarks, STORE_CAPS.bookmarks),
        tabs: mergeById(k.browser.tabs, d.browser.tabs, STORE_CAPS.tabs),
        history: mergeById(k.browser.history, d.browser.history, STORE_CAPS.history),
        incognito: k.browser.incognito,
    };
    merged.work = {
        signedIn: k.work.signedIn || d.work.signedIn,
        signedInAt: k.work.signedInAt ?? d.work.signedInAt,
        tasks: mergeById(k.work.tasks, d.work.tasks, STORE_CAPS.workTasks),
        taskDone: mergeMapKeepLast(k.work.taskDone, d.work.taskDone, STORE_CAPS.workTaskDone),
        shifts: mergeById(k.work.shifts, d.work.shifts, STORE_CAPS.workShifts),
    };
    const kNoteItems = new Set(k.notes.items.flatMap(n => [n.id, n.legacyKey].filter(Boolean)));
    const kNoteDeleted = new Set(k.notes.deleted.flatMap(n => [n.id, n.legacyKey].filter(Boolean)));
    const dNotePurged = d.notes.purged.filter(id => !kNoteItems.has(id) && !kNoteDeleted.has(id));
    const notePurged = mergeListKeepLast(k.notes.purged, dNotePurged, STORE_CAPS.notesPurged);
    const notePurgedSet = new Set(notePurged);
    const inNoteSet = (set, n) => set.has(n.id) || !!(n.legacyKey && set.has(n.legacyKey));
    const dNoteItems = d.notes.items.filter(n => !inNoteSet(kNoteDeleted, n) && !inNoteSet(notePurgedSet, n));
    const dNoteDeleted = d.notes.deleted.filter(n => !inNoteSet(kNoteItems, n) && !inNoteSet(notePurgedSet, n));
    merged.notes = {
        items: mergeById(k.notes.items, dNoteItems, STORE_CAPS.notes),
        deleted: mergeById(k.notes.deleted, dNoteDeleted, STORE_CAPS.notesDeleted),
        purged: notePurged,
    };
    const kPhotoActive = new Set([
        ...k.photos.favorites,
        ...k.photos.hidden,
        ...k.photos.deleted.map(x => x.id),
        ...Object.keys(k.photos.captions),
    ].map(x => x.toLowerCase()));
    const dPhotoPurged = d.photos.purged.filter(id => !kPhotoActive.has(id.toLowerCase()));
    const photoPurged = mergeListKeepLast(k.photos.purged, dPhotoPurged, STORE_CAPS.photos);
    const photoPurgedSet = new Set(photoPurged.map(x => x.toLowerCase()));
    const keepPhoto = id => !photoPurgedSet.has(id.toLowerCase());
    const dCaptions = {};
    for (const [pk, pv] of Object.entries(d.photos.captions)) if (keepPhoto(pk)) dCaptions[pk] = pv;
    merged.photos = {
        favorites: mergeListKeepLast(k.photos.favorites, d.photos.favorites.filter(keepPhoto), STORE_CAPS.photos),
        hidden: mergeListKeepLast(k.photos.hidden, d.photos.hidden.filter(keepPhoto), STORE_CAPS.photos),
        deleted: mergeById(k.photos.deleted, d.photos.deleted.filter(x => keepPhoto(x.id)), STORE_CAPS.photosDeleted),
        purged: photoPurged,
        captions: mergeMapKeepLast(k.photos.captions, dCaptions, STORE_CAPS.photos),
    };
    const kVmActive = new Set(k.voicemails.flatMap(v => voicemailTombstoneEntries(v, v.id)));
    const dVmDel = d.deletedVoicemails.filter(x => !kVmActive.has(x));
    const vmDeleted = mergeListKeepLast(k.deletedVoicemails, dVmDel, STORE_CAPS.deletedVoicemails);
    const vmDeletedSet = new Set(vmDeleted);
    const dVms = d.voicemails.filter(v => {
        if (!v || !v.id) return false;
        if (vmDeletedSet.has(v.id)) return false;
        if (v.id.startsWith('ev_')) return !voicemailTombstoneEntries(v, v.id).some(x => vmDeletedSet.has(x));
        return true;
    });
    merged.voicemails = mergeById(k.voicemails, dVms, STORE_CAPS.voicemails);
    merged.deletedVoicemails = vmDeleted;
    merged.callLogs = mergeById(k.callLogs, d.callLogs, STORE_CAPS.callLogs);
    merged.discoveredHotlines = mergeListKeepLast(k.discoveredHotlines, d.discoveredHotlines, STORE_CAPS.discoveredHotlines);
    merged.weatherUnit = k.weatherUnit || d.weatherUnit;
    merged.weatherArea = k.weatherArea || d.weatherArea;
    return normalizeOwnerAppState(merged, ownerId);
}

function rewriteCkeyStr(k, oldId, newId) {
    if (typeof k !== 'string') return k;
    const mm = /^(c:)?([DG]):(.*)$/.exec(k);
    if (!mm) return k;
    const [, cp = '', typ, rest] = mm;
    const swPair = s => {
        const parts = s.split('+');
        return parts.includes(oldId) ? [...new Set(parts.map(x => (x === oldId ? newId : x)))].sort().join('+') : s;
    };
    if (typ === 'D') return rest === oldId ? `${cp}D:${newId}` : (rest.includes('+') ? `${cp}D:${swPair(rest)}` : k);
    if (typ === 'G' && rest.includes('+')) return `${cp}G:${swPair(rest)}`;
    return k;
}

const isSelfDmCkey = (ck, oid) => {
    if (typeof ck !== 'string' || !oid) return false;
    const mm = /^(?:c:)?D:(.+)$/.exec(ck);
    if (!mm) return false;
    const parts = mm[1].split('+').filter(Boolean);
    return parts.length > 0 && parts.every(p => p === oid);
};

/** Rewrite a renamed/merged character ID across `m.appState`, `m.hotlines`, and `m.socialStories`. */
export function rewriteInteractionsCharId(m, oldId, newId) {
    if (!m || typeof m !== 'object' || isBadKey(oldId) || isBadKey(newId) || oldId === newId) return;
    const sw = x => (x === oldId ? newId : x);
    const swPair = s => {
        const parts = String(s).split('+');
        return parts.includes(oldId) ? [...new Set(parts.map(sw))].sort().join('+') : s;
    };
    const oldSlug = slugId(oldId), newSlug = slugId(newId);
    const swCalId = s => {
        if (typeof s !== 'string' || !oldSlug || !newSlug || oldSlug === newSlug) return s;
        const mm = /^(app|sub)-([a-z0-9]+)-([a-z0-9]+)-(.+)$/.exec(s);
        return (mm && mm[3] === oldSlug) ? `${mm[1]}-${mm[2]}-${newSlug}-${mm[4]}` : s;
    };
    const swEventId = s => {
        if (typeof s !== 'string' || !s) return s;
        if (s.startsWith('fired:')) return 'fired:' + swEventId(s.slice(6));
        if (s.startsWith('outreach:')) return 'outreach:' + sw(s.slice(9));
        if (s.startsWith('offlife:')) return 'offlife:' + swPair(s.slice(8));
        if (s.startsWith('batch:')) return 'batch:' + s.slice(6).split('+').map(swEventId).join('+');
        return swCalId(s);
    };
    const swRxLine = lineId => {
        const mm = /^u:([^:]+):(.+)$/.exec(lineId);
        if (!mm) return lineId;
        if (mm[1] === oldId) return `u:${newId}:${mm[2]}`;
        if (oldSlug && newSlug && mm[1] === oldSlug) return `u:${newSlug}:${mm[2]}`;
        return lineId;
    };
    let mergedOwner = false;
    if (isPlain(m.appState)) {
        if (hasOwn(m.appState, oldId)) {
            const drop = m.appState[oldId];
            delete m.appState[oldId];
            if (hasOwn(m.appState, newId)) {
                m.appState[newId] = mergeOwnerAppState(m.appState[newId], drop, newId);
                mergedOwner = true;
            } else {
                m.appState[newId] = drop;
            }
        }
        for (const [oid, raw] of Object.entries(m.appState)) {
            if (isBadKey(oid) || !isPlain(raw)) continue;
            const st = normalizeOwnerAppState(raw, oid);
            const oidSlug = safeOwnerId(oid) || oid;
            const nextFollows = {};
            for (const [fk, v] of Object.entries(st.follows)) {
                if (!v) continue;
                const idx = fk.indexOf(':');
                if (idx > 0) {
                    const tgt = sw(fk.slice(idx + 1));
                    if (tgt === oid || tgt === oidSlug) continue;
                    nextFollows[`${fk.slice(0, idx)}:${tgt}`] = true;
                } else {
                    nextFollows[fk] = true;
                }
            }
            st.follows = nextFollows;
            st.mutedAuthors = [...new Set(st.mutedAuthors.map(sw))].filter(x => x !== oid && x !== oidSlug && safeOwnerId(x) !== oidSlug);
            const nextChats = {};
            for (const [ck, v] of Object.entries(st.chats)) {
                const nk = rewriteCkeyStr(ck, oldId, newId);
                if (isBadKey(nk) || isSelfDmCkey(nk, oid) || isSelfDmCkey(nk, oidSlug)) continue;
                if (hasOwn(nextChats, nk)) {
                    const p = nextChats[nk];
                    const isKeep = ck === nk;
                    nextChats[nk] = {
                        pinned: p.pinned || v.pinned,
                        muted: p.muted || v.muted,
                        archived: p.archived && v.archived,
                        draft: isKeep ? (v.draft || p.draft) : (p.draft || v.draft),
                    };
                } else nextChats[nk] = v;
            }
            st.chats = nextChats;
            const nextRx = {};
            for (const [mk, list] of Object.entries(st.reactions)) {
                const bar = mk.indexOf('|');
                const nck = bar > 0 ? rewriteCkeyStr(mk.slice(0, bar), oldId, newId) : '';
                if (nck && (isSelfDmCkey(nck, oid) || isSelfDmCkey(nck, oidSlug))) continue;
                const nmk = bar > 0 ? `${nck}|${swRxLine(mk.slice(bar + 1))}` : mk;
                if (isBadKey(nmk)) continue;
                const mapped = list.map(r => ({ emoji: r.emoji, by: sw(r.by) }));
                if (hasOwn(nextRx, nmk)) {
                    nextRx[nmk] = mk === nmk ? [...mapped, ...nextRx[nmk]] : [...nextRx[nmk], ...mapped];
                } else {
                    nextRx[nmk] = mapped;
                }
            }
            st.reactions = nextRx;
            if (hasOwn(st.contacts, oldId)) {
                const dropC = st.contacts[oldId];
                delete st.contacts[oldId];
                if (newId !== oid && newId !== oidSlug && !isBadKey(newId)) {
                    const keepC = hasOwn(st.contacts, newId) ? st.contacts[newId] : null;
                    st.contacts[newId] = keepC ? {
                        fav: keepC.fav || dropC.fav,
                        savedAs: keepC.savedAs || dropC.savedAs,
                        note: keepC.note || dropC.note,
                        number: keepC.number || dropC.number,
                        birthday: keepC.birthday || dropC.birthday,
                        role: keepC.role || dropC.role,
                        address: keepC.address || dropC.address,
                        email: keepC.email || dropC.email,
                    } : dropC;
                }
            }
            for (const d of st.mail.drafts) { if (d.to === oldId) d.to = newId; }
            for (const s of st.mail.sent) { if (s.to === oldId) s.to = newId; if (s.from === oldId) s.from = newId; }
            st.mail.unsubscribed = [...new Set(st.mail.unsubscribed.map(swCalId))];
            for (const list of [st.browser.bookmarks, st.browser.tabs, st.browser.history]) {
                for (const row of list) {
                    if (row && row.kind === 'entity' && row.refId === oldId) row.refId = newId;
                }
            }
            for (const t of st.work.tasks) { if (t.assignedBy === oldId) t.assignedBy = newId; }
            for (const j of Object.values(st.jobs)) { if (j.calId) j.calId = swCalId(j.calId); }
            for (const vm of st.voicemails) { if (vm.from === oldId) vm.from = newId; if (vm.to === oldId) vm.to = newId; }
            if (Array.isArray(st.deletedVoicemails) && st.deletedVoicemails.length) {
                st.deletedVoicemails = [...new Set(st.deletedVoicemails.map(entry => {
                    const mm = VM_TOMB_RE.exec(entry);
                    return (mm && mm[1] === oldId) ? `vm:${newId}|${mm[2]}` : entry;
                }))].slice(-STORE_CAPS.deletedVoicemails);
            }
            for (const cl of st.callLogs) {
                if (cl.with === oldId) cl.with = newId;
                for (const tr of cl.turns) { if (tr.by === oldId) tr.by = newId; }
            }
            m.appState[oid] = normalizeOwnerAppState(st, oid);
        }
        if (mergedOwner && hasOwn(m.appState, newId) && isPlain(m.phones) && hasOwn(m.phones, newId)) {
            const ph = m.phones[newId];
            const stNew = m.appState[newId];
            if (isPlain(ph) && isPlain(ph.feeds) && Array.isArray(ph.feeds.notes)
                && (stNew.notes.items.length || stNew.notes.deleted.length || stNew.notes.purged.length)) {
                mergeLegacyNotes(stNew, ph.feeds.notes);
                syncNotesFeed(ph, 'notes', stNew);
            }
        }
    }
    if (Array.isArray(m.hotlines)) {
        for (const h of m.hotlines) {
            if (!isPlain(h)) continue;
            if (Array.isArray(h.dialedBy)) h.dialedBy = [...new Set(h.dialedBy.map(sw))];
            if (typeof h.eventId === 'string' && h.eventId) h.eventId = swEventId(h.eventId);
            if (typeof h.setFlag === 'string' && h.setFlag) h.setFlag = swEventId(h.setFlag);
        }
    }
    if (Array.isArray(m.socialStories)) {
        for (const s of m.socialStories) {
            if (!isPlain(s)) continue;
            if (s.by === oldId) s.by = newId;
            if (Array.isArray(s.viewedBy)) s.viewedBy = [...new Set(s.viewedBy.map(sw))].filter(x => x !== s.by);
        }
    }
}

const isDmCkeyWith = (ck, id) => typeof ck === 'string' && /^(?:c:)?D:/.test(ck) && ck.replace(/^(?:c:)?D:/, '').split('+').includes(id);

/** Remove a deleted character from `m.appState`, `m.hotlines`, and `m.socialStories`. */
export function pruneInteractionsChar(m, id) {
    if (!m || typeof m !== 'object' || isBadKey(id)) return;
    if (isPlain(m.appState)) {
        if (hasOwn(m.appState, id)) delete m.appState[id];
        for (const st of Object.values(m.appState)) {
            if (!isPlain(st)) continue;
            if (isPlain(st.follows)) {
                for (const fk of Object.keys(st.follows)) {
                    const idx = fk.indexOf(':');
                    if (idx > 0 && fk.slice(idx + 1) === id) delete st.follows[fk];
                }
            }
            if (Array.isArray(st.mutedAuthors)) st.mutedAuthors = st.mutedAuthors.filter(x => x !== id);
            if (isPlain(st.chats)) {
                for (const ck of Object.keys(st.chats)) if (isDmCkeyWith(ck, id)) delete st.chats[ck];
            }
            if (isPlain(st.reactions)) {
                for (const mk of Object.keys(st.reactions)) {
                    const bar = mk.indexOf('|');
                    const ck = bar > 0 ? mk.slice(0, bar) : '';
                    if (isDmCkeyWith(ck, id)) { delete st.reactions[mk]; continue; }
                    if (Array.isArray(st.reactions[mk])) {
                        st.reactions[mk] = st.reactions[mk].filter(r => r && r.by !== id);
                        if (!st.reactions[mk].length) delete st.reactions[mk];
                    }
                }
            }
            if (isPlain(st.contacts) && hasOwn(st.contacts, id)) delete st.contacts[id];
            if (isPlain(st.mail)) {
                if (Array.isArray(st.mail.drafts)) st.mail.drafts = st.mail.drafts.filter(d => !(d && d.to === id));
                if (Array.isArray(st.mail.sent)) st.mail.sent = st.mail.sent.filter(s => !(s && (s.to === id || s.from === id)));
            }
            if (Array.isArray(st.voicemails)) st.voicemails = st.voicemails.filter(v => !(v && (v.from === id || v.to === id)));
            if (Array.isArray(st.deletedVoicemails)) {
                st.deletedVoicemails = st.deletedVoicemails.filter(entry => {
                    const mm = typeof entry === 'string' ? VM_TOMB_RE.exec(entry) : null;
                    return !(mm && mm[1] === id);
                });
            }
            if (Array.isArray(st.callLogs)) {
                st.callLogs = st.callLogs.filter(c => !(c && c.with === id));
                for (const c of st.callLogs) {
                    if (isPlain(c) && Array.isArray(c.turns)) c.turns = c.turns.filter(t => !(t && t.by === id));
                }
            }
            if (isPlain(st.work) && Array.isArray(st.work.tasks)) {
                for (const t of st.work.tasks) if (t && t.assignedBy === id) t.assignedBy = '';
            }
        }
    }
    if (Array.isArray(m.hotlines)) {
        for (const h of m.hotlines) {
            if (isPlain(h) && Array.isArray(h.dialedBy)) h.dialedBy = h.dialedBy.filter(x => x !== id);
        }
    }
    if (Array.isArray(m.socialStories)) {
        m.socialStories = m.socialStories.filter(s => s && s.by !== id);
        for (const s of m.socialStories) {
            if (isPlain(s) && Array.isArray(s.viewedBy)) s.viewedBy = s.viewedBy.filter(x => x !== id);
        }
    }
}

function cancelOwnerJobSchedules(m, id) {
    const evIds = new Set();
    if (Array.isArray(m.appSchedule)) {
        for (const it of m.appSchedule) {
            if (!isPlain(it) || it.owner !== id) continue;
            const isJobs = it.appId === 'jobs' || (isPlain(it.source) && it.source.appId === 'jobs');
            if (!isJobs) continue;
            it.status = 'cancelled';
            if (typeof it.evId === 'string' && it.evId) evIds.add(it.evId);
        }
    }
    if (Array.isArray(m.events)) {
        m.events = m.events.filter(ev => {
            if (!ev || typeof ev !== 'object' || ev.runs) return true;
            if (ev.id && evIds.has(ev.id)) return false;
            if (isPlain(ev.source) && ev.source.appId === 'jobs' && ev.source.owner === id) return false;
            return true;
        });
    }
}

/** Reset a character's interaction store for `resetChar` (`'history'`, `'apps'`, or `'all'`). */
export function resetInteractionsChar(m, id, mode, { shouldDropCkey = null } = {}) {
    if (!m || typeof m !== 'object' || isBadKey(id)) return;
    if (mode === 'all') {
        cancelOwnerJobSchedules(m, id);
        if (isPlain(m.appState) && hasOwn(m.appState, id)) delete m.appState[id];
        if (Array.isArray(m.hotlines)) {
            for (const h of m.hotlines) {
                if (isPlain(h) && Array.isArray(h.dialedBy)) h.dialedBy = h.dialedBy.filter(x => x !== id);
            }
        }
        if (Array.isArray(m.socialStories)) {
            m.socialStories = m.socialStories.filter(s => s && s.by !== id);
            for (const s of m.socialStories) {
                if (isPlain(s) && Array.isArray(s.viewedBy)) s.viewedBy = s.viewedBy.filter(x => x !== id);
            }
        }
        return;
    }
    if (mode === 'history') {
        if (Array.isArray(m.hotlines)) {
            for (const h of m.hotlines) {
                if (isPlain(h) && Array.isArray(h.dialedBy)) h.dialedBy = h.dialedBy.filter(x => x !== id);
            }
        }
        if (Array.isArray(m.socialStories)) {
            m.socialStories = m.socialStories.filter(s => s && s.by !== id);
            for (const s of m.socialStories) {
                if (isPlain(s) && Array.isArray(s.viewedBy)) s.viewedBy = s.viewedBy.filter(x => x !== id);
            }
        }
        if (!isPlain(m.appState) || !hasOwn(m.appState, id) || !isPlain(m.appState[id])) return;
        const st = normalizeOwnerAppState(m.appState[id], id);
        const dropCk = typeof shouldDropCkey === 'function' ? shouldDropCkey : () => true;
        for (const ck of Object.keys(st.chats)) if (dropCk(ck)) delete st.chats[ck];
        for (const mk of Object.keys(st.reactions)) {
            const bar = mk.indexOf('|');
            const ck = bar > 0 ? mk.slice(0, bar) : '';
            if (!ck || dropCk(ck)) delete st.reactions[mk];
        }
        const ph = (isPlain(m.phones) && hasOwn(m.phones, id) && isPlain(m.phones[id])) ? m.phones[id] : null;
        const survivingMail = (ph && isPlain(ph.feeds) && Array.isArray(ph.feeds.mail)) ? ph.feeds.mail : [];
        const survivingMailIds = new Set(survivingMail.filter(Boolean).map(it => stableItemId('mail', it)));
        const nextMailMeta = {};
        const nextRead = {};
        for (const mid of survivingMailIds) {
            if (hasOwn(st.mail.meta, mid)) nextMailMeta[mid] = st.mail.meta[mid];
            const rk = scopedKey('mail', mid);
            if (rk && hasOwn(st.read, rk) && st.read[rk]) nextRead[rk] = true;
        }
        st.voicemails = [];
        st.deletedVoicemails = [];
        st.callLogs = [];
        st.discoveredHotlines = [];
        st.browser.history = [];
        st.browser.tabs = [];
        st.mail.sent = [];
        st.mail.drafts = [];
        st.mail.meta = nextMailMeta;
        st.mail.replyTo = {};
        st.read = nextRead;
        m.appState[id] = st;
        return;
    }
    if (mode === 'apps') {
        cancelOwnerJobSchedules(m, id);
        if (!isPlain(m.appState) || !hasOwn(m.appState, id) || !isPlain(m.appState[id])) return;
        const st = normalizeOwnerAppState(m.appState[id], id);
        const fresh = emptyOwnerAppState();
        st.likes = fresh.likes;
        st.follows = fresh.follows;
        st.saves = fresh.saves;
        st.mutedAuthors = fresh.mutedAuthors;
        st.pinnedPosts = fresh.pinnedPosts;
        st.reportedPosts = fresh.reportedPosts;
        st.ownAnonIds = fresh.ownAnonIds;
        st.votes = fresh.votes;
        st.jobs = fresh.jobs;
        st.paidJobs = fresh.paidJobs;
        st.read = fresh.read;
        st.mail = fresh.mail;
        st.browser = fresh.browser;
        st.work = fresh.work;
        st.notes = fresh.notes;
        st.photos = fresh.photos;
        st.discoveredHotlines = fresh.discoveredHotlines;
        st.weatherUnit = fresh.weatherUnit;
        st.weatherArea = fresh.weatherArea;
        m.appState[id] = st;
    }
}

/** Reset missing and normalize imported `appState`, `hotlines`, `socialStories`, and `weather`. */
export function normalizeImportedInteractions(target, imported) {
    if (!target || typeof target !== 'object') return target;
    const src = isPlain(imported) ? imported : {};
    target.appState = hasOwn(src, 'appState') && isPlain(src.appState) ? normalizeAppStateMap(src.appState) : {};
    target.hotlines = hasOwn(src, 'hotlines') && Array.isArray(src.hotlines) ? normalizeHotlines(src.hotlines) : [];
    target.socialStories = hasOwn(src, 'socialStories') && Array.isArray(src.socialStories) ? normalizeSocialStories(src.socialStories) : [];
    if (hasOwn(src, 'weather')) {
        const sw = sanitizeWeatherStore(src.weather);
        if (sw) target.weather = sw;
        else delete target.weather;
    } else if (isPlain(target.weather)) {
        const sw = sanitizeWeatherStore(target.weather);
        if (sw) {
            delete sw.customConditions;
            delete sw.areaDays;
            target.weather = sw;
        } else {
            delete target.weather;
        }
    } else if (hasOwn(target, 'weather')) {
        delete target.weather;
    }
    return target;
}

/* ------------------------------------------------------------------ Epistemic & Spoiler Helpers */

export const isHiddenChar = c => !!(c && typeof c === 'object' && (
    c.hideFromMe === true
    || (c.kind === 'mystery' && !(c.mystery && c.mystery.revealed))
    || (c.mystery && c.mystery.hideFromMe && !c.mystery.revealed)
));

/** True if `text` contains any hidden arc or locked-thread `premise` substring (fail-closed). */
export function containsArcPremise(m, text) {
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

/** Non-spoiler list of Plot Arcs for the Share Sheet `Pin as Clue` picker (never includes `premise`). */
export function buildShareArcs(m, { hasSpoiler = null, excludeHidden = false } = {}) {
    if (!m || !Array.isArray(m.quests)) return [];
    const unsafe = txt => !!txt && (containsArcPremise(m, txt) || (typeof hasSpoiler === 'function' && !!hasSpoiler(txt)));
    const out = [];
    for (const q of m.quests) {
        if (!isPlain(q) || !q.id) continue;
        if (excludeHidden && q.hideFromMe === true) continue;
        const id = cleanId(q.id, 64);
        if (!id) continue;
        if (q.status === 'archived' || q.status === 'done' || q.status === 'resolved' || q.status === 'dormant' || q.enabled === false) continue;
        if (unsafe(id) || unsafe(id.replace(/[_-]+/g, ' '))) continue;
        const locked = !!(q.locked || q.hideFromMe || q.status === 'locked' || q.lockLabel);
        const rawLabel = locked ? (q.lockLabel || 'Active arc') : (q.lockLabel || q.name || q.title || 'Arc');
        const label = cleanLine(rawLabel, 90);
        if (!label || unsafe(label)) continue;
        out.push({ id, label, locked: !!(q.locked || q.hideFromMe || q.status === 'locked') });
    }
    return out;
}

/* ------------------------------------------------------------------ Zero-Token Local Web Search */

function cleanTld(raw) {
    const t = String(raw || 'com').trim().replace(/^\.+/, '').toLowerCase().replace(/[^a-z0-9-]+/g, '').slice(0, 16);
    return t || 'com';
}

function scoreMatch(tokens, qLow, title, body, extra = '') {
    const tLow = String(title || '').toLowerCase();
    const bLow = String(body || '').toLowerCase();
    const eLow = String(extra || '').toLowerCase();
    const all = `${tLow} ${eLow} ${bLow}`;
    let score = 0;
    if (tLow.includes(qLow)) score += 10;
    else if (eLow.includes(qLow)) score += 6;
    else if (bLow.includes(qLow)) score += 4;
    let hits = 0;
    for (const tok of tokens) {
        if (tLow.includes(tok)) { score += 4; hits++; }
        else if (eLow.includes(tok)) { score += 2; hits++; }
        else if (bLow.includes(tok)) { score += 1; hits++; }
    }
    if (!score || (!all.includes(qLow) && hits === 0)) return 0;
    if (tokens.length > 1 && hits === tokens.length) score += 3;
    return score;
}

function makeSnippet(text, qLow, max = 180) {
    const s = cleanLine(text, 2000);
    if (s.length <= max) return s;
    const idx = s.toLowerCase().indexOf(qLow);
    if (idx <= 40) return s.slice(0, max - 1).trim() + '…';
    const start = Math.max(0, idx - 40);
    return '…' + s.slice(start, start + max - 2).trim() + '…';
}

const GLOBAL_AREA_RE = /^(global|world|national|everywhere)$/;
export const isNearArea = (item, area) => {
    const own = String(area || '').toLowerCase().trim();
    const a = String((item && typeof item === 'object' && item.area) || '').toLowerCase().trim();
    return !a || !own || GLOBAL_AREA_RE.test(a) || a.includes(own) || own.includes(a);
};
const isDeletedItem = it => !!(isPlain(it) && (it.deleted === true || it.deletedAt != null || it.status === 'deleted' || it.purged === true));
const isSecretNetwork = n => !!(n && typeof n === 'object' && (n.secret || n.vibe === 'secret' || n.hideFromMe || n.hidden));
const isVisibleNetMembership = v => !!(v && !(typeof v === 'object' && (v.secret || v.hidden || v.hideFromMe)));
const NON_WORK_NET_TYPES = new Set(['family', 'friends', 'fandom', 'neighbourhood', 'online', 'club']);

/**
 * Collect POV-allowed local web documents (0-token, fail-closed on secrets/mysteries/premises/loreMap).
 * Unmapped `activeLore` entries are excluded because their epistemic audience is unknown.
 */
export function collectLocalWebDocs(m, ownerId, {
    worldSheet = null, loreEntries = [], newsAppId = 'news', forumAppId = 'forum',
    tld = 'com', hasSpoiler = null, loreChatAllowed = null, chatId = '',
} = {}) {
    const oid = safeOwnerId(ownerId);
    if (!m || !oid) return [];
    const ext = cleanTld(tld);
    const docs = [];
    const isUnsafe = txt => {
        if (!txt) return false;
        if (containsArcPremise(m, txt)) return true;
        return typeof hasSpoiler === 'function' ? !!hasSpoiler(txt) : false;
    };
    const cast = isPlain(m.cast) ? m.cast : {};
    const ownerArea = (hasOwn(cast, oid) && isPlain(cast[oid]) && typeof cast[oid].area === 'string') ? cast[oid].area : '';
    const pf = isPlain(m.publicFeeds) ? m.publicFeeds : {};
    const newsList = hasOwn(pf, newsAppId) && Array.isArray(pf[newsAppId]) ? pf[newsAppId] : [];
    for (const it of newsList) {
        if (!it || (isPlain(it) && (it.hideFromMe || it.hidden || it.locked || isDeletedItem(it)))) continue;
        if (!isNearArea(it, ownerArea)) continue;
        const title = cleanLine(isPlain(it) ? (it.title || it.text) : it, 160);
        const body = cleanText(isPlain(it) ? (it.body || it.text || '') : it, 4000);
        const source = cleanLine(isPlain(it) ? (it.source || 'News') : 'News', 60);
        const author = isPlain(it) ? cleanLine(it.by || '', 60) : '';
        const extra = isPlain(it) ? [it.tag, it.area, source].filter(Boolean).join(' ') : '';
        if (!title || isUnsafe(`${title}\n${body}\n${extra}\n${author}`)) continue;
        const refId = stableItemId('news', it);
        const host = slugId(source) || 'news';
        docs.push({ id: `news:${refId}`, kind: 'news', refId, title, body, source, extra, url: `https://${host}.${ext}/article/${encodeURIComponent(refId)}`, day: isPlain(it) ? it.day : null, date: isPlain(it) ? it.date : '' });
    }
    const forumList = hasOwn(pf, forumAppId) && Array.isArray(pf[forumAppId]) ? pf[forumAppId] : [];
    for (const it of forumList) {
        if (!isPlain(it) || it.hideFromMe || it.hidden || it.locked || isDeletedItem(it)) continue;
        if (!isNearArea(it, ownerArea)) continue;
        const title = cleanLine(it.title, 160);
        const comm = cleanLine(it.community || 'general', 60);
        const flair = cleanLine(it.flair || '', 60);
        const author = cleanLine(it.by || '', 60);
        const comments = Array.isArray(it.comments) ? it.comments.filter(c => isPlain(c) && c.text && !c.hideFromMe).slice(0, 12) : [];
        const cText = comments.map(c => `${cleanLine(c.by || 'anon', 40)}: ${cleanLine(c.text, 240)}`).join('\n');
        const body = cleanText([it.body || '', cText].filter(Boolean).join('\n\n'), 4000);
        if (!title || isUnsafe(`${title}\n${body}\n${comm}\n${flair}\n${author}`)) continue;
        const refId = stableItemId('forum', it);
        docs.push({ id: `forum:${refId}`, kind: 'forum', refId, title, body, source: `r/${comm}`, extra: `${comm} ${flair}`.trim(), url: `https://forum.${ext}/${slugId(comm) || 'b'}/${encodeURIComponent(refId)}`, day: it.day, date: it.date });
    }
    for (const [cid, c] of Object.entries(cast)) {
        if (!isPlain(c) || c.kind !== 'entity' || c.pending || isHiddenChar(c)) continue;
        const id = safeOwnerId(c.id || cid);
        if (!id) continue;
        const title = cleanLine(c.name || c.handle || id, 100);
        const ent = isPlain(c.entity) ? c.entity : {};
        const body = cleanText([c.publicBio || '', ent.topics ? `Topics: ${ent.topics}` : '', ent.reach ? `Reach: ${ent.reach}` : ''].filter(Boolean).join('\n'), 2000);
        const extra = cleanLine([c.handle, ent.type, c.area].filter(Boolean).join(' '), 160);
        if (!title || isUnsafe(`${title}\n${body}\n${extra}`)) continue;
        docs.push({ id: `entity:${id}`, kind: 'entity', refId: id, title, body: body || `${title} — public directory listing.`, source: 'Directory', extra, url: `https://${encodeURIComponent(id)}.${ext}/` });
    }
    const ws = isPlain(worldSheet) ? worldSheet : (isPlain(m.worldSheet) ? m.worldSheet : null);
    if (ws && isPlain(ws.sections)) {
        for (const [k, label] of WORLD_SECTIONS) {
            if (k === 'offlimits' || !hasOwn(ws.sections, k)) continue;
            const sec = ws.sections[k];
            if (!isPlain(sec) || sec.hidden || sec.hideFromMe) continue;
            if (!Array.isArray(sec.uses) || !sec.uses.includes('search')) continue;
            const body = cleanText(sec.text, 4000);
            if (!body || isUnsafe(`${label}\n${body}`)) continue;
            docs.push({ id: `world:${k}`, kind: 'world', refId: k, title: label, body, source: 'World Reference', extra: k, url: `https://wiki.${ext}/${encodeURIComponent(k)}` });
        }
    }
    const loreMap = isPlain(m.loreMap) ? m.loreMap : {};
    const curCid = chatId || m.chatId || '';
    for (const entry of Array.isArray(loreEntries) ? loreEntries : []) {
        if (!isPlain(entry) || entry.disable || entry.hideFromMe) continue;
        const book = String(entry.world || '').trim();
        const uid = entry.uid;
        if (!book || uid == null) continue;
        const mapKey = `${book}::${uid}`;
        if (!hasOwn(loreMap, mapKey) || !isPlain(loreMap[mapKey])) continue; // fail closed on unmapped lore
        const info = loreMap[mapKey];
        if (info.rolledBack || info.hideFromMe) continue;
        if (typeof loreChatAllowed === 'function' && !loreChatAllowed(m, info, curCid)) continue;
        if (info.chatId && (!curCid || (info.chatId !== curCid && !(Array.isArray(m.ancestorChatIds) && m.ancestorChatIds.includes(info.chatId))))) continue;
        const knowers = Array.isArray(info.knowers) ? info.knowers.map(x => String(x || '').trim()) : [];
        if (!knowers.length || knowers.includes('__none__')) continue;
        const allowed = knowers.includes('public') || knowers.some(k => safeOwnerId(k) === oid);
        if (!allowed) continue;
        const title = cleanLine(entry.comment || entry.title || `Entry ${uid}`, 140);
        const body = cleanText(entry.content || '', 4000);
        if (!body || isUnsafe(`${title}\n${body}\n${book}`)) continue;
        const refId = `lr_${hash32(mapKey)}`;
        docs.push({ id: `lore:${refId}`, kind: 'lore', refId, title, body, source: knowers.includes('public') ? 'Archive' : 'Known Reference', extra: cleanLine(book, 60), url: `https://archive.${ext}/${encodeURIComponent(refId)}` });
    }
    return docs;
}

/** Zero-token ranked local web search over public news, forum, entities, world sheet, and POV-allowed lore. */
export function searchLocalWebDocs(m, ownerId, query, opts = {}) {
    const q = cleanLine(query, 160);
    if (!q) return [];
    const qLow = q.toLowerCase();
    const tokens = [...new Set(qLow.split(/[^a-z0-9\p{L}\p{N}]+/u).filter(t => t.length >= 2))].slice(0, 12);
    if (!tokens.length && qLow.length < 1) return [];
    const limit = Math.max(1, Math.min(50, Number(opts.limit) || 20));
    const docs = collectLocalWebDocs(m, ownerId, opts);
    const hits = [];
    for (const d of docs) {
        const score = scoreMatch(tokens.length ? tokens : [qLow], qLow, d.title, d.body, d.extra);
        if (score <= 0) continue;
        hits.push({
            id: d.id,
            kind: d.kind,
            refId: d.refId,
            title: d.title,
            url: d.url,
            source: d.source,
            snippet: makeSnippet(d.body, qLow),
            body: d.body,
            score,
            local: true,
        });
    }
    hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    return hits.slice(0, limit);
}

/* ------------------------------------------------------------------ View-Model Builders */

function parseBirthdayIso(raw, year) {
    const s = cleanLine(raw, 24);
    if (!s) return '';
    let mm = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (mm) {
        const cand = `${year}-${String(+mm[2]).padStart(2, '0')}-${String(+mm[3]).padStart(2, '0')}`;
        return parseIso(cand) ? cand : '';
    }
    mm = /^(\d{1,2})[-/](\d{1,2})$/.exec(s);
    if (mm) {
        const cand = `${year}-${String(+mm[1]).padStart(2, '0')}-${String(+mm[2]).padStart(2, '0')}`;
        return parseIso(cand) ? cand : '';
    }
    return '';
}

/** Merge `feeds.calendar`, POV-scoped `m.appSchedule`, job deadlines, shifts, birthdays, and weather icons. */
export function buildCalendarItems(m, ownerId, {
    extraFeeds = {}, calendarAppId = 'calendar', weatherModel = null, hasSpoiler = null,
} = {}) {
    const oid = safeOwnerId(ownerId);
    if (!m || !oid) return [];
    const st = getOwnerAppState(m, oid);
    const ck = isPlain(m.clock) ? m.clock : {};
    const year = (typeof ck.date === 'string' && /^\d{4}-/.test(ck.date)) ? Number(ck.date.slice(0, 4)) : 2026;
    const safe = t => !t || (!containsArcPremise(m, t) && !(typeof hasSpoiler === 'function' && hasSpoiler(t)));
    const wxByDate = Object.create(null);
    const wStore = isPlain(m.weather) ? m.weather : {};
    const cat = condCatalog(wStore.customConditions);
    if (isPlain(weatherModel)) {
        for (const row of [...(weatherModel.week || []), ...(weatherModel.next || [])]) {
            if (row && row.date && row.cond) wxByDate[row.date] = { cond: row.cond, icon: row.icon || condMeta(row.cond, { catalog: cat }).icon, label: row.label || condMeta(row.cond, { catalog: cat }).label };
        }
    } else if (isPlain(wStore.days)) {
        for (const [d, rec] of Object.entries(wStore.days)) {
            if (parseIso(d) && isPlain(rec) && rec.cond) {
                const meta = condMeta(rec.cond, { catalog: cat });
                wxByDate[d] = { cond: rec.cond, icon: meta.icon, label: meta.label };
            }
        }
    }
    const cast = isPlain(m.cast) ? m.cast : {};
    const isHiddenId = id => !!(id && id !== oid && hasOwn(cast, id) && isHiddenChar(cast[id]));
    const out = [];
    const seen = new Set();
    const push = row => {
        if (!row || !row.title || !safe(`${row.title} ${row.body || ''} ${row.where || ''}`)) return;
        const key = `${row.layer}:${row.evId || row.id}`;
        if (seen.has(key)) return;
        seen.add(key);
        const wx = row.date && hasOwn(wxByDate, row.date) ? wxByDate[row.date] : null;
        out.push(Object.assign({}, row, { remind: !!row.remind, weather: wx, weatherIcon: wx ? wx.icon : '' }));
    };

    const calFeed = isPlain(extraFeeds) && hasOwn(extraFeeds, calendarAppId) && Array.isArray(extraFeeds[calendarAppId]) ? extraFeeds[calendarAppId] : [];
    for (const it of calFeed) {
        if (!isPlain(it) || it.hideFromMe || it.hidden || it.locked || isDeletedItem(it)) continue;
        if (it.owner && safeOwnerId(it.owner) !== oid) continue;
        const id = stableItemId('cal', it);
        push({
            id, layer: 'world', kind: cleanLine(it.kind || 'local', 24) || 'local',
            title: cleanLine(it.title || 'Event', 140),
            body: cleanText(it.body || '', 600),
            date: typeof it.date === 'string' && parseIso(it.date) ? it.date : '',
            day: cleanNum(it.day, null),
            time: cleanLine(it.time, 16),
            where: cleanLine(it.where, 100),
            editable: false,
            _seq: Number.isFinite(it._seq) ? it._seq : null,
        });
    }

    const remindEvIds = new Set();
    for (const ev of Array.isArray(m.events) ? m.events : []) {
        if (isPlain(ev) && ev.id && !ev.runs && ev.enabled !== false) remindEvIds.add(String(ev.id));
    }
    const schedJobIds = new Set();
    for (const b of Array.isArray(m.appSchedule) ? m.appSchedule : []) {
        if (!isPlain(b) || b.status === 'cancelled' || b.hideFromMe || b.hidden || b.locked || isDeletedItem(b)) continue;
        const bOwner = safeOwnerId(b.owner);
        const isOwner = bOwner === oid;
        const inWith = Array.isArray(b.with) && b.with.some(x => safeOwnerId(x) === oid);
        const inKnowers = Array.isArray(b.knowers) && !b.knowers.includes('__none__')
            && (b.knowers.includes('public') || b.knowers.some(x => safeOwnerId(x) === oid));
        const isGuest = !isOwner && inWith && inKnowers && !isHiddenId(bOwner) && !(bOwner && isBlockedEitherWay(m, oid, bOwner));
        if (!isOwner && !isGuest) continue;
        if (b.appId === 'jobs' && b.evId) schedJobIds.add(b.evId);
        if (b.appId === 'jobs' && b.id) schedJobIds.add(b.id);
        push({
            id: cleanId(b.id || b.evId, 160) || stableItemId('sched', b),
            evId: cleanId(b.evId, 160),
            appId: cleanLine(b.appId, 48),
            layer: b.appId === 'jobs' ? 'jobs' : (b.appId === 'calendar' ? 'personal' : 'apps'),
            kind: cleanLine(b.kind || (b.appId === 'jobs' ? 'deadline' : 'personal'), 24),
            title: cleanLine(b.title || 'Event', 140),
            body: cleanText(b.details || '', 600),
            date: typeof b.date === 'string' && parseIso(b.date) ? b.date : '',
            day: cleanNum(b.day, null),
            time: cleanLine(b.time, 16),
            where: cleanLine(b.where, 100),
            with: Array.isArray(b.with) ? b.with.map(safeOwnerId).filter(x => x && !isHiddenId(x)) : [],
            remind: isOwner && b.appId === 'calendar'
                ? (typeof b.remind === 'boolean' ? b.remind : !!(b.evId && remindEvIds.has(String(b.evId))))
                : false,
            editable: isOwner && b.appId === 'calendar',
        });
    }

    for (const j of Object.values(st.jobs)) {
        if (!j || !j.deadline || j.status === 'done' || j.status === 'paid') continue;
        if (j.calId && schedJobIds.has(j.calId)) continue;
        if (schedJobIds.has(`job-${j.id}`) || schedJobIds.has(`job-${oid}-${j.id}`)) continue;
        const dm = /^day\s*(\d+)$/i.exec(j.deadline);
        const date = parseIso(j.deadline) ? j.deadline : '';
        const day = dm ? +dm[1] : null;
        if (!date && day == null) continue;
        push({
            id: `job-${j.id}`, layer: 'jobs', kind: 'deadline', jobId: j.id,
            title: `Due: ${j.title || j.id}`, body: j.payout ? `Payout: ${j.payout}` : '',
            date, day, time: '', where: '', editable: false,
        });
    }

    for (const sh of st.work.shifts) {
        if (!sh.date && sh.day == null) continue;
        push({
            id: `shift-${sh.id}`, layer: 'work', kind: 'work',
            title: sh.title || 'Shift',
            body: [sh.start && sh.end ? `${sh.start}–${sh.end}` : sh.start, sh.note].filter(Boolean).join(' · '),
            date: sh.date, day: sh.day, time: sh.start, where: sh.location, editable: false,
        });
    }

    const ownerChar = hasOwn(cast, oid) && isPlain(cast[oid]) ? cast[oid] : {};
    const knownSet = new Set([
        ...Object.keys(st.contacts),
        ...Object.keys(isPlain(ownerChar.rel) ? ownerChar.rel : {}),
        ...Object.keys(isPlain(ownerChar.num) ? ownerChar.num : {}).filter(k => ownerChar.num[k]),
    ]);
    // Anyone who shares a network with the owner, or who lists the owner in their own relationships.
    const ownNets = Object.keys(isPlain(ownerChar.networks) ? ownerChar.networks : {});
    for (const [cid, ch] of Object.entries(cast)) {
        if (!isPlain(ch) || cid === oid || !ch.birthday) continue;
        if ((isPlain(ch.rel) && hasOwn(ch.rel, oid)) || (ownNets.length && isPlain(ch.networks) && ownNets.some(n => hasOwn(ch.networks, n)))) knownSet.add(cid);
    }
    for (const cid of knownSet) {
        const tid = safeOwnerId(cid);
        if (!tid || tid === oid) continue;
        const c = hasOwn(cast, tid) ? cast[tid] : null;
        if (c && isHiddenChar(c)) continue;
        const cm = hasOwn(st.contacts, tid) ? st.contacts[tid] : null;
        const bday = (cm && cm.birthday) || (c && c.birthday) || '';
        const isoDate = parseBirthdayIso(bday, year);
        if (!isoDate) continue;
        const label = (cm && cm.savedAs) || (c && (c.name || c.handle)) || tid;
        push({ id: `bday-${tid}`, layer: 'birthdays', kind: 'birthday', cid: tid, title: `${label}'s birthday`, body: '', date: isoDate, day: null, time: '', where: '', editable: false });
    }
    for (const cc of st.customContacts) {
        const isoDate = parseBirthdayIso(cc.birthday, year);
        if (!isoDate) continue;
        push({ id: `bday-${cc.id}`, layer: 'birthdays', kind: 'birthday', title: `${cc.savedAs || cc.name}'s birthday`, body: '', date: isoDate, day: null, time: '', where: '', editable: false });
    }

    const sortKey = r => {
        const tm = toMin(r.time);
        const tStr = tm != null ? String(tm).padStart(4, '0') : '9999';
        if (r.date) return `0:${r.date}:${tStr}`;
        if (r.day != null) return `1:${String(r.day).padStart(6, '0')}:${tStr}`;
        return `2:${r.title}`;
    };
    out.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    return out;
}

/** Build POV-safe Work portal model with real KPIs (`null` / `'—'` when empty, never fake random). */
export function buildWorkModel(m, ownerId, { extraFeeds = {}, workAppId = 'work', defaultWork = 'Work Portal', hasSpoiler = null, canSeeImg = null } = {}) {
    const oid = safeOwnerId(ownerId);
    if (!m || !oid) return null;
    const st = getOwnerAppState(m, oid);
    const cast = isPlain(m.cast) ? m.cast : {};
    const me = hasOwn(cast, oid) && isPlain(cast[oid]) ? cast[oid] : {};
    const safe = t => !t || (!containsArcPremise(m, t) && !(typeof hasSpoiler === 'function' && hasSpoiler(t)));
    const rawMemos = isPlain(extraFeeds) && hasOwn(extraFeeds, workAppId) && Array.isArray(extraFeeds[workAppId]) ? extraFeeds[workAppId] : [];
    const memos = [];
    for (const it of rawMemos) {
        if (!it || (isPlain(it) && (it.hideFromMe || it.hidden || it.locked || isDeletedItem(it)))) continue;
        const id = stableItemId('work', it);
        const title = cleanLine(isPlain(it) ? (it.title || it.subject || it.text) : it, 140) || 'Notice';
        const body = cleanText(isPlain(it) ? (it.body || it.text || '') : it, 4000);
        const from = cleanLine(isPlain(it) ? (it.from || it.by || '') : '', 80);
        const tag = cleanLine(isPlain(it) ? (it.tag || '') : '', 32);
        if (!safe(`${title} ${body} ${from} ${tag}`)) continue;
        let img = isPlain(it) ? cleanId(it.img, 160) : '';
        if (img && typeof canSeeImg === 'function' && !canSeeImg(img, oid)) img = '';
        memos.push({
            id, title, body,
            from,
            tag,
            img,
            read: isRead(st, 'work', id),
            stamp: storyClockTimestamp(it, m.clock).label,
        });
    }
    const tasks = st.work.tasks.map(t => Object.assign({}, t, { done: !!(t.done || (hasOwn(st.work.taskDone, t.id) && st.work.taskDone[t.id])) }));
    const openTasks = tasks.length ? tasks.filter(t => !t.done).length : null;
    const totalTasks = tasks.length ? tasks.length : null;
    const unreadMemos = memos.length ? memos.filter(x => !x.read).length : null;
    const upcomingShifts = st.work.shifts.length ? st.work.shifts.length : null;
    const clearanceRaw = cleanLine(me.clearance || '', 32);
    const clearance = (clearanceRaw && safe(clearanceRaw)) ? clearanceRaw : null;

    const myWork = cleanLine(me.work || '', 80).toLowerCase();
    const netList = Array.isArray(m.networks) ? m.networks : [];
    const excludedNets = new Set(netList.filter(n => n && (isSecretNetwork(n) || NON_WORK_NET_TYPES.has(String(n.type || '').trim().toLowerCase()))).map(n => n.id));
    const myNets = new Set(Object.entries(isPlain(me.networks) ? me.networks : {}).filter(([k, v]) => isVisibleNetMembership(v) && !excludedNets.has(k)).map(([k]) => k));
    const directory = [];
    for (const [cid, c] of Object.entries(cast)) {
        const tid = safeOwnerId(c && c.id ? c.id : cid);
        if (!tid || tid === oid || !isPlain(c) || c.pending || isHiddenChar(c)) continue;
        const sameWork = !!(myWork && cleanLine(c.work || '', 80).toLowerCase() === myWork);
        const sharedNet = Object.entries(isPlain(c.networks) ? c.networks : {}).some(([k, v]) => isVisibleNetMembership(v) && myNets.has(k));
        if (!sameWork && !sharedNet) continue;
        const name = cleanLine(c.name || c.handle || tid, 80);
        const handle = cleanLine(c.handle || '', 60);
        const role = cleanLine(c.role || c.job || '', 80);
        const work = cleanLine(c.work || '', 80);
        const pubBio = cleanLine(c.publicBio || '', 200);
        if (!safe(`${name} ${handle} ${role} ${work} ${pubBio}`)) continue;
        directory.push({ id: tid, name, handle, role, work, publicBio: pubBio });
    }
    const fmt = v => (v == null || v === '') ? '—' : String(v);
    return {
        signedIn: st.work.signedIn,
        signedInAt: st.work.signedInAt,
        portalName: cleanLine(me.work || defaultWork, 80) || 'Work Portal',
        badge: {
            id: oid,
            name: cleanLine(me.name || oid, 80),
            role: cleanLine(me.role || me.job || '', 80) || '—',
            org: cleanLine(me.work || defaultWork, 80),
            clearance: fmt(clearance),
        },
        memos,
        tasks,
        taskDone: Object.assign({}, st.work.taskDone),
        shifts: st.work.shifts.slice(),
        directory,
        kpis: {
            openTasks,
            totalTasks,
            unreadMemos,
            upcomingShifts,
            clearance,
            display: {
                openTasks: fmt(openTasks),
                totalTasks: fmt(totalTasks),
                unreadMemos: fmt(unreadMemos),
                upcomingShifts: fmt(upcomingShifts),
                clearance: fmt(clearance),
            },
        },
    };
}

/** Build POV-scoped Contacts model (POV-known contacts and `publicBio` only — never private `c.bio` or unrevealed `mystery`). */
export function buildContactsModel(m, ownerId, { groups = [], photoRoll = [], hasSpoiler = null, knownIds = [] } = {}) {
    const oid = safeOwnerId(ownerId);
    if (!m || !oid) return { items: [], custom: [], blocked: [] };
    const st = getOwnerAppState(m, oid);
    const cast = isPlain(m.cast) ? m.cast : {};
    const me = hasOwn(cast, oid) && isPlain(cast[oid]) ? cast[oid] : {};
    const myNicks = isPlain(me.nick) ? me.nick : {};
    const myRel = isPlain(me.rel) ? me.rel : {};
    const myNum = isPlain(me.num) ? me.num : {};
    const hasNum = tid => (hasOwn(myNum, tid)
        ? !!myNum[tid]
        : !!((hasOwn(myNicks, tid) && myNicks[tid]) || (hasOwn(myRel, tid) && myRel[tid])));
    const safe = t => !t || (!containsArcPremise(m, t) && !(typeof hasSpoiler === 'function' && hasSpoiler(t)));
    const safeOr = t => (safe(t) ? t : '');
    const secretNets = new Set((Array.isArray(m.networks) ? m.networks : []).filter(isSecretNetwork).map(n => n.id));
    const myNets = new Set(Object.entries(isPlain(me.networks) ? me.networks : {}).filter(([k, v]) => isVisibleNetMembership(v) && !secretNets.has(k)).map(([k]) => k));
    const myGroups = (Array.isArray(groups) ? groups : []).filter(g => isPlain(g) && !g.hideFromMe && !g.hidden && Array.isArray(g.members) && g.members.some(x => safeOwnerId(x) === oid));
    const chatPeers = new Set();
    const addDmPeers = ck => {
        if (typeof ck !== 'string' || !/^(?:c:)?D:/.test(ck)) return;
        const parts = ck.replace(/^(?:c:)?D:/, '').split('+').map(safeOwnerId).filter(Boolean);
        if (parts.includes(oid)) for (const p of parts) if (p !== oid) chatPeers.add(p);
    };
    if (isPlain(m.blocks)) {
        for (const r of Object.values(m.blocks)) {
            if (r && !r.cleared && r.ckey) addDmPeers(r.ckey);
        }
    }
    for (const ck of Object.keys(st.chats)) addDmPeers(ck);
    for (const cl of st.callLogs) { const w = safeOwnerId(cl.with); if (w && w !== oid) chatPeers.add(w); }
    for (const vm of st.voicemails) {
        const f = safeOwnerId(vm.from), t = safeOwnerId(vm.to);
        if (f && f !== oid) chatPeers.add(f);
        if (t && t !== oid) chatPeers.add(t);
    }
    if (Array.isArray(knownIds)) {
        for (const x of knownIds) { const k = safeOwnerId(x); if (k && k !== oid) chatPeers.add(k); }
    }
    const roll = Array.isArray(photoRoll) ? photoRoll.filter(p => p && !p.hidden && !p.userHidden && !p.deleted && p.deletedAt == null && p.status !== 'deleted' && !p.purged) : [];
    const items = [];
    for (const [cid, c] of Object.entries(cast)) {
        const tid = safeOwnerId(c && c.id ? c.id : cid);
        if (!tid || tid === oid || !isPlain(c) || c.pending || isHiddenChar(c)) continue;
        const hasMetaEntry = hasOwn(st.contacts, tid);
        const meta = hasMetaEntry ? st.contacts[tid] : normContactMeta({});
        const hasSavedMeta = hasMetaEntry && !!(meta.fav || meta.savedAs || meta.note || meta.number || meta.email || meta.birthday || meta.role || meta.address);
        const networks = Object.entries(isPlain(c.networks) ? c.networks : {})
            .filter(([k, v]) => isVisibleNetMembership(v) && !secretNets.has(k))
            .map(([k]) => k);
        const sharesNet = networks.some(k => myNets.has(k));
        const matchingGroups = myGroups.filter(g => g.members.some(x => safeOwnerId(x) === tid));
        const isBlocked = isContactBlocked(m, oid, tid);
        const ownsNum = hasNum(tid);
        const isKnown = ownsNum || hasSavedMeta || isBlocked || sharesNet || matchingGroups.length > 0 || chatPeers.has(tid);
        if (!isKnown) continue;
        const name = cleanLine(c.name || c.handle || tid, 80);
        const savedAs = meta.savedAs || cleanLine(hasOwn(myNicks, tid) ? myNicks[tid] : '', 60);
        const publicBio = cleanLine(c.publicBio || '', 280);
        if (!safe(`${name} ${savedAs}`)) continue;
        const sharedGroups = matchingGroups
            .map(g => ({ name: cleanLine(g.name, 80), vibe: cleanLine(g.vibe || '', 32), count: g.members.length }))
            .filter(g => g.name && safe(g.name));
        const sharedPhotos = roll
            .filter(p => p.by === tid || (Array.isArray(p.subjectIds) && p.subjectIds.includes(tid)) || (Array.isArray(p.sharedWith) && p.sharedWith.includes(tid)))
            .slice(0, 12)
            .map(p => ({ img: p.img, caption: safeOr(p.caption || ''), tag: p.tag || '' }));
        const recentCalls = st.callLogs.filter(cl => cl.with === tid).slice(-10).reverse();
        const canSeeCastNum = hasOwn(myNum, tid) ? !!myNum[tid] : (ownsNum || chatPeers.has(tid));
        const rawNumber = meta.number || (canSeeCastNum ? cleanLine(c.number || c.phone || '', 40) : '');
        items.push({
            id: tid,
            name,
            handle: safeOr(cleanLine(c.handle || '', 60)),
            kind: cleanLine(c.kind || 'character', 24),
            publicBio: safeOr(publicBio),
            blocked: isBlocked,
            fav: !!meta.fav,
            savedAs,
            note: safeOr(meta.note),
            number: safeOr(rawNumber),
            birthday: meta.birthday || cleanLine(c.birthday || '', 24),
            role: safeOr(meta.role || cleanLine(c.role || c.job || '', 80)),
            address: safeOr(meta.address || cleanLine(c.address || c.area || '', 160)),
            email: safeOr(meta.email || cleanLine(c.email || '', 120)),
            networks,
            sharedGroups,
            sharedPhotos,
            recentCalls,
        });
    }
    const custom = st.customContacts
        .filter(cc => cc && safe(`${cc.name} ${cc.savedAs}`))
        .map(cc => Object.assign({}, cc, {
            number: safeOr(cc.number),
            email: safeOr(cc.email),
            role: safeOr(cc.role),
            address: safeOr(cc.address),
            note: safeOr(cc.note),
        }));
    const ds = (isPlain(m.deviceState) && hasOwn(m.deviceState, oid) && isPlain(m.deviceState[oid])) ? m.deviceState[oid] : null;
    const blocked = (ds && Array.isArray(ds.blocked))
        ? ds.blocked.map(safeOwnerId).filter(id => id && !(hasOwn(cast, id) && isHiddenChar(cast[id])))
        : [];
    return { items, custom, blocked };
}

/** Build POV-safe Mail model with subscription metadata, spoiler filtering, and `pictureGate`-scrubbed attachments. */
export function buildMailModel(m, ownerId, { extraFeeds = {}, mailAppId = 'mail', subscriptions = [], canSeeImg = null, hasSpoiler = null, snooping = false } = {}) {
    const oid = safeOwnerId(ownerId);
    if (!m || !oid) return { items: [], drafts: [], sent: [], subscriptions: [], unsubscribed: [] };
    const st = getOwnerAppState(m, oid);
    const safe = t => !t || (!containsArcPremise(m, t) && !(typeof hasSpoiler === 'function' && hasSpoiler(t)));
    const subById = new Map();
    const subList = [];
    for (const s of Array.isArray(subscriptions) ? subscriptions : []) {
        if (!isPlain(s) || s.hideFromMe || s.hidden) continue;
        const label = cleanLine(s.name || s.label || s.id, 80);
        if (!safe(label)) continue;
        const row = {
            subId: cleanId(s.id || s.subId, 96),
            altId: cleanId(s.subId, 96),
            label,
            appId: cleanLine((isPlain(s.source) && s.source.appId) || s.appId || '', 48),
            active: s.enabled !== false && !s.paused,
            paused: !!s.paused,
        };
        if (row.subId) subById.set(row.subId, row);
        if (row.altId) subById.set(row.altId, row);
        subList.push(row);
    }
    const unsubSet = new Set(st.mail.unsubscribed);
    const scrubImg = ref => {
        const id = cleanId(ref, 160);
        if (!id) return '';
        return (typeof canSeeImg === 'function' && !canSeeImg(id, oid)) ? '' : id;
    };
    const raw = isPlain(extraFeeds) && hasOwn(extraFeeds, mailAppId) && Array.isArray(extraFeeds[mailAppId]) ? extraFeeds[mailAppId] : [];
    const items = [];
    for (const it of raw) {
        if (!isPlain(it) || it.hideFromMe || it.hidden || it.locked || isDeletedItem(it)) continue;
        const from = cleanLine(it.from || it.by || '', 80);
        const subject = cleanLine(it.subject || it.title || '(no subject)', 160);
        const body = cleanText(it.body || it.text || '', 6000);
        if (!safe(`${from} ${subject} ${body}`)) continue;
        const id = stableItemId('mail', it);
        const meta = hasOwn(st.mail.meta, id) ? st.mail.meta[id] : { starred: false, folder: 'inbox' };
        const subKey = cleanId(it.subId, 96);
        const matchedSub = subKey ? subById.get(subKey) : null;
        const isNewsletter = !!(subKey || matchedSub || it.kind === 'newsletter' || it.tag === 'newsletter');
        const listKey = subKey || (isNewsletter ? `list:${slugId(it.from || it.by || 'newsletter')}` : '');
        const subLive = !!(matchedSub && (matchedSub.active || matchedSub.paused));
        const subscription = isNewsletter ? {
            subId: subKey || listKey,
            label: (matchedSub && matchedSub.label) || cleanLine(it.from || it.by || 'Mailing list', 80),
            appId: (matchedSub && matchedSub.appId) || cleanLine(isPlain(it.source) && it.source.appId, 48),
            active: matchedSub ? matchedSub.active : !unsubSet.has(listKey),
            paused: matchedSub ? matchedSub.paused : false,
            unsubscribed: subLive ? false : (unsubSet.has(listKey) || (subKey ? !matchedSub : false)),
            canUnsubscribe: subLive ? true : (!subKey && !unsubSet.has(listKey)),
        } : null;
        const attachments = scrubAttachments(normAttachments(it.attachments), canSeeImg, oid);
        items.push({
            id,
            from,
            fromId: safeOwnerId(it.fromId || it.by || ''),
            to: cleanLine(it.to || oid, 120),
            subject,
            body,
            kind: cleanLine(it.kind || it.tag || 'mail', 24),
            img: scrubImg(it.img),
            attachments,
            replyTo: cleanId(it.replyTo || (hasOwn(st.mail.replyTo, id) ? st.mail.replyTo[id] : ''), 96),
            read: isRead(st, 'mail', id),
            starred: !!meta.starred,
            folder: meta.folder || 'inbox',
            subscription,
            stamp: storyClockTimestamp(it, m.clock).label,
            at: cleanNum(it.at, 0) || 0,
        });
    }
    const pub = publicAppStateFor(m, oid, { canSeeImg, snooping });
    return {
        items,
        drafts: pub.mail.drafts,
        sent: pub.mail.sent,
        subscriptions: subList,
        unsubscribed: st.mail.unsubscribed.slice(),
    };
}

/** Group an enriched `photoRoll` (including hidden/deleted flags) into spoiler-safe albums. */
export function buildPhotoAlbums(allPhotos) {
    const list = Array.isArray(allPhotos) ? allPhotos : [];
    const visible = [];
    const sharedWithThem = [];
    const favorites = [];
    const hidden = [];
    const deleted = [];
    const peopleMap = new Map();
    const eventMap = new Map();
    for (const p of list) {
        if (!p || p.purged) continue;
        if (p.deleted) { deleted.push(p); continue; }
        if (p.hidden || p.userHidden || p.locked) { hidden.push(p); continue; }
        visible.push(p);
        if (p.tag === 'Shared with them' || p.shared) sharedWithThem.push(p);
        if (p.favorite) favorites.push(p);
        for (const subj of Array.isArray(p.people) ? p.people : []) {
            if (!subj || !subj.id) continue;
            if (!peopleMap.has(subj.id)) peopleMap.set(subj.id, { id: subj.id, label: subj.label, items: [] });
            peopleMap.get(subj.id).items.push(p);
        }
        for (const ev of Array.isArray(p.events) ? p.events : []) {
            if (!ev || !ev.id) continue;
            if (!eventMap.has(ev.id)) eventMap.set(ev.id, { id: ev.id, label: ev.label, items: [] });
            eventMap.get(ev.id).items.push(p);
        }
    }
    return {
        all: visible,
        sharedWithThem,
        favorites,
        hidden,
        deleted,
        people: [...peopleMap.values()],
        events: [...eventMap.values()],
        counts: {
            all: visible.length,
            sharedWithThem: sharedWithThem.length,
            favorites: favorites.length,
            hidden: hidden.length,
            deleted: deleted.length,
            people: peopleMap.size,
            events: eventMap.size,
        },
    };
}

/* ------------------------------------------------------------------ Camera & Upload Helpers */

const MODE_GUIDANCE = Object.freeze({
    photo: 'Standard handheld smartphone photograph, natural framing and lighting matching the scene.',
    selfie: 'Arm-length phone selfie framing with the photographer clearly in the shot (alone or with companions present).',
    portrait: 'Portrait-mode photograph with a crisp subject, shallow depth of field, and softly blurred background.',
    scene: 'Wide environmental shot capturing the location, atmosphere, architecture, and lighting; no close-up pose.',
    scan: 'Flat, well-lit, straight-on document/object scan framing (clear paper, screen, sign, receipt, or clue surface).',
    candid: 'Unposed, in-the-moment candid snapshot with slight natural motion and authentic framing.',
});

/** Normalize camera mode/facing and build the prompt-shaping request + media kind. */
export function shapeCameraPrompt({ name = 'Someone', hint = '', mode = 'photo', facing = '' } = {}) {
    const mRaw = cleanLine(mode, 16).toLowerCase();
    const effMode = CAMERA_MODES.includes(mRaw) ? mRaw : 'photo';
    const fRaw = cleanLine(facing, 16).toLowerCase();
    const effFacing = CAMERA_FACINGS.includes(fRaw) ? fRaw : (effMode === 'selfie' ? 'front' : 'rear');
    const cleanHint = cleanLine(hint, 300);
    const lensLine = effFacing === 'front'
        ? `Camera facing: FRONT (selfie lens) — ${name} is facing the camera lens.`
        : `Camera facing: REAR (main lens) — looking outward from ${name}'s point of view.`;
    const kind = (effMode === 'selfie' || (effFacing === 'front' && effMode === 'photo')) ? 'selfie' : (effMode === 'scene' ? 'scene' : 'photo');
    const request = `${name} takes a photo with their phone camera right now, in this exact moment of the story.${cleanHint ? ` They want to photograph: ${cleanHint}.` : ''} Mode: ${effMode.toUpperCase()} — ${MODE_GUIDANCE[effMode]} ${lensLine} Pick what fits their personality, mood, and the scene. Use "selfie" as type only if ${name} is in the shot, "scene" for a wide place shot, otherwise "social". Keep it private unless clearly meant to be shared.`;
    return { mode: effMode, facing: effFacing, kind, request, includeOwnerSubject: effFacing === 'front' || effMode === 'selfie' };
}

/** Sanitize an uploaded filename stem so it contains NO dots, slashes, or prototype keys. */
export function sanitizeUploadStem(rawName) {
    const base = String(rawName || 'photo').split(/[\\/]/).pop() || 'photo';
    const noExt = base.replace(/\.(?:png|jpe?g|gif|webp|avif|bmp)$/i, '');
    const stem = noExt.replace(/\.+/g, '_').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^[_-]+|[_-]+$/g, '').slice(0, 64);
    if (!stem || isBadKey(stem)) return 'photo';
    return stem;
}

/** Detect raster MIME type from leading magic bytes (strictly rejects SVG/XML/HTML). */
export function detectRasterBytesMime(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 4) return '';
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) return 'image/gif';
    if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
    if (bytes.length >= 26 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
        const reservedZero = bytes[6] === 0 && bytes[7] === 0 && bytes[8] === 0 && bytes[9] === 0;
        const pixelOffset = (bytes[10] | (bytes[11] << 8) | (bytes[12] << 16) | (bytes[13] << 24)) >>> 0;
        if (reservedZero && pixelOffset >= 14 && pixelOffset <= bytes.length) return 'image/bmp';
    }
    if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
        const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
        if (brand === 'avif' || brand === 'avis' || brand === 'mif1') return 'image/avif';
    }
    return '';
}

/** Decode and validate a raster `data:image/...;base64,...` string (no SVG, size-capped, magic-byte checked). */
export function decodeRasterDataUrl(dataUrl, maxBytes = MAX_UPLOAD_PHOTO_BYTES) {
    if (typeof dataUrl !== 'string') return { ok: false, error: 'Missing image data.' };
    if (dataUrl.length > Math.ceil(maxBytes * 4 / 3) + 128) return { ok: false, error: 'Image exceeds the maximum upload size.' };
    const mm = /^data:(image\/(?:png|jpe?g|gif|webp|avif|bmp));base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl.trim());
    if (!mm) return { ok: false, error: 'Only raster images (PNG, JPEG, GIF, WebP, AVIF, BMP) are allowed.' };
    const declared = mm[1].toLowerCase().replace('image/jpg', 'image/jpeg');
    const b64 = mm[2];
    if (!b64 || b64.length % 4 !== 0) return { ok: false, error: 'Invalid base64 image payload.' };
    const pad = b64.endsWith('==') ? 2 : (b64.endsWith('=') ? 1 : 0);
    const estBytes = (b64.length / 4) * 3 - pad;
    if (estBytes <= 0 || estBytes > maxBytes) return { ok: false, error: 'Image exceeds the maximum upload size.' };
    let bin;
    try { bin = atob(b64); } catch (e) { return { ok: false, error: 'Invalid base64 image payload.' }; }
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const detected = detectRasterBytesMime(bytes);
    if (!detected || detected !== declared) return { ok: false, error: 'Image header does not match a supported raster format.' };
    const ext = detected.split('/')[1].replace('jpeg', 'jpg');
    return { ok: true, mime: detected, ext, bytes, size: bytes.length };
}

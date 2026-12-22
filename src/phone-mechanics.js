// Cross-cutting opt-in immersion mechanics (zero-token-first):
//   1. Snooping / Borrowed-Phone Mode (with leave-no-trace vs. audit-log risk and confirmed epistemic recording)
//   2. Burner / Dual-SIM / Alt-Account Handles (zero ownership leakage to non-knowers and public feeds)
//   3. Emergency / Broadcast Alerts (author, event, rule, and opt-in severe weather advisories)
//   4. In-World Clue / Evidence Collection (POV-scoped case folder and author tray, never exposing arc premise)

import {
    hasOwn, isPlain, isBadKey, slugId, safeOwnerId,
    cleanLine, cleanText, cleanId, cleanSafeUrl, safeCopy, makeUid,
    normalizeDialNumber, clockMeta, recordAct, isHiddenChar,
    containsArcPremise, buildShareArcs, getOwnerAppState, mergeLegacyNotes,
    publicNoteFor, verifyNotePin, isNearArea,
} from './phone-interactions.js';
import {
    storyMinutes, parseTimeMin, EVENT_ALERT_KINDS, EVENT_ALERT_SEVERITIES, normalizeEventAlert,
} from './events.js';
import { parseIso } from './weather.js';
import {
    getDeviceStateWith, verifyDevicePasscode, normalizeDeviceState,
    deviceFxTokens, hasLockTag, isPopLockedWith,
} from './phone-shell.js';
import { addArcClue, removeArcClue, normalizeClueText } from './arcs.js';
import { stripHiddenText, detectSecretLeaks, wordMatch } from './epistemic.js';

export const MECHANICS_CAPS = Object.freeze({
    burners: 60,
    burnersPerOwner: 12,
    alerts: 80,
    clues: 200,
    snoopLog: 200,
    snoopSeen: 120,
    snoopUnlocked: 100,
    alertTargets: 100,
    alertDismissed: 200,
    burnerKnowers: 60,
    clueTags: 12,
    knowsText: 200,
    knowsMax: 20,
});

export const SNOOP_MODES = Object.freeze(['snoop', 'borrowed']);
export const SNOOP_LOG_KINDS = Object.freeze([
    'start', 'unlock_device', 'unlock_fail', 'unlock_app', 'unlock_note',
    'unlock_hidden', 'unlock_memo', 'view', 'read', 'discovery', 'alert_dismiss', 'trace_off', 'end',
]);
export const SNOOP_RISKS = Object.freeze(['none', 'low', 'medium', 'high']);
export const BURNER_CHANNELS = Object.freeze(['chats', 'phone', 'social', 'forum', 'mail']);
export const ALERT_KINDS = EVENT_ALERT_KINDS;
export const ALERT_SEVERITIES = EVENT_ALERT_SEVERITIES;
export const ALERT_SOURCES = Object.freeze(['author', 'event', 'rule', 'weather']);
export const CLUE_SCOPES = Object.freeze(['pov', 'author']);
export const CLUE_STATUSES = Object.freeze(['open', 'linked', 'resolved']);

const makeReadonlySet = values => {
    const inner = Object.freeze(new Set(values));
    const deny = () => { throw new TypeError('MECHANICS_PHX is read-only.'); };
    return new Proxy(inner, {
        get(target, prop) {
            if (prop === 'add' || prop === 'delete' || prop === 'clear') return deny;
            if (prop === 'size') return target.size;
            const val = Reflect.get(target, prop, target);
            return typeof val === 'function' ? val.bind(target) : val;
        },
        set: () => false,
        deleteProperty: () => false,
        defineProperty: () => false,
        setPrototypeOf: () => false,
    });
};
export const MECHANICS_PHX = makeReadonlySet(['snoop', 'burner', 'alert', 'clue']);

const APP_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/i;
const SVG_IMG_RE = /\.svgz?(?:$|[?#&/])|image\/svg/i;
const ENCODED_TRAV_RE = /%(?:2e|2f|5c|00)/i;
const RAW_SCAN_MAX = 4096;
const SNOOP_PIN_MAX_FAILS = 5;
const SNOOP_PIN_COOLDOWN_MS = 30000;
const SNOOP_MAX_CONSEC_FAIL_LOGS = 5;
const BURNER_FAIL_WINDOW_MS = 30000;
const BURNER_FAIL_MAX = 25;
const GENERIC_BURNER_UNAVAILABLE = 'That burner identity is unavailable.';
const BURNER_STRIP_FIELDS = Object.freeze([
    'ownerId', 'realBy', 'authorId', 'linkedMysteryId', 'secretName', 'knowers', 'hideFromMe',
    'burnerId', 'from', 'fromId', 'fromName', 'owner', 'sender', 'senderId',
    'author', 'who', 'byName', 'byId', 'avatar',
]);
const SNOOP_BURNER_LOCK_APPS = Object.freeze(['burners', 'phone', 'settings', 'phxsettings']);
const NAME_TOKEN_STOP = new Set([
    'the', 'and', 'von', 'van', 'del', 'der', 'den', 'de', 'la', 'le', 'du', 'of',
    'mr', 'mrs', 'ms', 'mx', 'dr', 'sir', 'lady', 'lord', 'jr', 'sr', 'ii', 'iii', 'iv',
]);
const SPECIAL_KNOWERS = new Set(['public', 'narrator', '__none__']);
const RESOLVED_ARC_STATUSES = new Set(['resolved', 'done', 'archived']);
const BYPASS_KINDS = new Set(['device', 'hidden', 'app', 'note', 'memo', 'all']);
const burnerFailBuckets = new WeakMap();
const SEVERITY_RANK = Object.assign(Object.create(null), {
    info: 0, advisory: 1, watch: 2, warning: 3, extreme: 4,
});
const SNOOP_KIND_SET = new Set(SNOOP_LOG_KINDS);
const SNOOP_RISK_SET = new Set(SNOOP_RISKS);
const BURNER_CH_SET = new Set(BURNER_CHANNELS);
const ALERT_KIND_SET = new Set(ALERT_KINDS);
const ALERT_SEV_SET = new Set(ALERT_SEVERITIES);
const ALERT_SRC_SET = new Set(ALERT_SOURCES);
const CLUE_STATUS_SET = new Set(CLUE_STATUSES);

const isScalar = v => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));

const scalarStr = (v, max = RAW_SCAN_MAX) => {
    if (typeof v === 'string') return v.length > max ? v.slice(0, max) : v;
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    return '';
};

const hasNonEmptyRaw = v => {
    if (v == null || v === false) return false;
    if (typeof v === 'string') return v.trim().length > 0;
    return true;
};

const safeId = (v, max = 96) => (isScalar(v) ? cleanId(v, max) : '');
const safeSlug = v => slugId(scalarStr(v, 256));

const safeCopyDefined = src => {
    const out = {};
    if (!isPlain(src)) return out;
    for (const [k, v] of Object.entries(src)) {
        if (!isBadKey(k) && v !== undefined) out[k] = v;
    }
    return out;
};

const stripHidden = (v, max = RAW_SCAN_MAX) => {
    let s = scalarStr(v, max);
    if (!s) return '';
    for (let i = 0; i < 4; i++) {
        const next = stripHiddenText(s);
        if (next === s) break;
        s = next;
    }
    return s;
};

const unwrapHiddenTags = s => {
    let out = s;
    for (let i = 0; i < 4; i++) {
        const next = out.replace(/<\/?(?:think|filter)\b[^>]*>/gi, ' ');
        if (next === out) break;
        out = next;
    }
    return out;
};

const cleanSafeImgRef = (v, max = 160) => {
    if (typeof v !== 'string') return '';
    if (/[\u0000-\u001f\u007f\\]/.test(v)) return '';
    const s = v.trim();
    if (!s || s.length > max || isBadKey(s)) return '';
    if (s.startsWith('//') || s.includes('\\') || s.includes('..')) return '';
    const compact = s.replace(/\s+/g, '');
    if (/^[a-z][a-z0-9+.-]*:/i.test(compact) && !/^https?:\/\//i.test(compact)) return '';
    if (SVG_IMG_RE.test(s) || ENCODED_TRAV_RE.test(s)) return '';
    let dec = s;
    try { dec = decodeURIComponent(s); } catch (_e) { return ''; }
    if (/[\u0000-\u001f\u007f\\]/.test(dec) || dec.startsWith('//') || dec.includes('..')) return '';
    if (SVG_IMG_RE.test(dec) || ENCODED_TRAV_RE.test(dec)) return '';
    return s;
};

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

const cleanIso = v => (typeof v === 'string' && parseIso(v.trim()) ? v.trim() : '');

const cleanOwnerList = (raw, max, exclude = '', { fromTail = false } = {}) => {
    if (!Array.isArray(raw) || max <= 0) return [];
    const scanCap = Math.max(max * 4, 64);
    const slice = fromTail ? raw.slice(-scanCap) : raw.slice(0, scanCap);
    const out = [];
    const seen = new Set();
    if (fromTail) {
        for (let i = slice.length - 1; i >= 0; i--) {
            const id = safeOwnerId(slice[i]);
            if (!id || (exclude && id === exclude) || seen.has(id)) continue;
            seen.add(id);
            out.push(id);
            if (out.length >= max) break;
        }
        return out.reverse();
    }
    for (const x of slice) {
        const id = safeOwnerId(x);
        if (!id || (exclude && id === exclude) || seen.has(id)) continue;
        seen.add(id);
        out.push(id);
        if (out.length >= max) break;
    }
    return out;
};

const cleanTagList = (raw, max = MECHANICS_CAPS.clueTags) => {
    const scanCap = Math.max(max * 4, 64);
    const src = Array.isArray(raw)
        ? raw.slice(0, scanCap)
        : (typeof raw === 'string' ? raw.slice(0, 1024).split(',', scanCap) : []);
    const out = [];
    const seen = new Set();
    for (const x of src) {
        if (!isScalar(x)) continue;
        const t = cleanLine(stripHidden(x, 256).replace(/^#+/, ''), 32);
        if (!t || isBadKey(t)) continue;
        const low = t.toLowerCase();
        if (seen.has(low)) continue;
        seen.add(low);
        out.push(t);
        if (out.length >= max) break;
    }
    return out;
};

const rawTagsSample = raw => {
    if (typeof raw === 'string') return scalarStr(raw, 1024);
    if (!Array.isArray(raw)) return '';
    return raw.slice(0, 64).map(x => scalarStr(x, 256)).filter(Boolean).join(' ');
};

const cleanPin = v => {
    if (typeof v === 'number') {
        // Match verifyNotePin, which treats numeric 0 and NaN as empty via `note.pin || ''`.
        if (!Number.isFinite(v) || v === 0) return '';
        return String(v).slice(0, 32);
    }
    if (typeof v !== 'string') return '';
    return v.replace(/[\u0000-\u001f\u007f]+/g, '').trim().slice(0, 32);
};

const hostMem = host => (host && typeof host.mem === 'function' ? host.mem() : null);
const hostSave = host => { if (host && typeof host.saveMemory === 'function') host.saveMemory(); };
const hostRefresh = host => { if (host && typeof host.refreshPopout === 'function') host.refreshPopout(); };
const hostName = (host, m, id) => {
    if (host && typeof host.nameOf === 'function') {
        const n = cleanLine(stripHidden(host.nameOf(id), 256), 80);
        if (n) return n;
    }
    const c = m && isPlain(m.cast) && hasOwn(m.cast, id) ? m.cast[id] : null;
    return cleanLine(stripHidden(c && c.name, 256), 80) || id;
};

const deviceFor = (host, m, ownerId) => {
    const oid = safeOwnerId(ownerId);
    if (!oid) return normalizeDeviceState(null, '');
    if (host && typeof host.shellHost === 'function') {
        return getDeviceStateWith(host.shellHost(), oid);
    }
    const raw = (m && isPlain(m.deviceState) && hasOwn(m.deviceState, oid)) ? m.deviceState[oid] : null;
    return normalizeDeviceState(raw, oid);
};

const hasTargetLockOverlay = (m, targetId) => {
    const tid = safeOwnerId(targetId);
    const c = (tid && m && isPlain(m.cast) && hasOwn(m.cast, tid) && isPlain(m.cast[tid])) ? m.cast[tid] : null;
    if (!c || !Array.isArray(c.overlays)) return false;
    return hasLockTag(c.overlays.slice(0, 64).filter(x => typeof x === 'string'));
};

const isUnsafeText = (m, text, hasSpoiler = null) => {
    const s = scalarStr(text, RAW_SCAN_MAX * 2);
    if (!s.trim()) return false;
    const checkOne = cand => {
        if (!cand || !cand.trim()) return false;
        if (containsArcPremise(m, cand)) return true;
        return typeof hasSpoiler === 'function' && !!hasSpoiler(cand);
    };
    if (checkOne(s)) return true;
    const stripped = stripHidden(s, RAW_SCAN_MAX * 2);
    if (stripped !== s) {
        if (checkOne(stripped)) return true;
        if (checkOne(unwrapHiddenTags(s))) return true;
    }
    return false;
};

const defaultViewerSpoiler = (host, m, viewerId) => t => {
    if (host && typeof host.containsHiddenSpoiler === 'function'
        && host.containsHiddenSpoiler(m, t, { includeSecretNames: true })) {
        return true;
    }
    const vid = safeOwnerId(viewerId);
    const aud = vid ? [vid] : [];
    return isPlain(m && m.cast) && detectSecretLeaks(t, m.cast, { audience: aud, isPublic: false }).length > 0;
};

const postReply = (host, ctx, msg) => {
    if (ctx && typeof ctx.post === 'function') return ctx.post(msg);
    if (host && typeof host.postToPop === 'function') return host.postToPop(msg);
    return false;
};

const secretNamesList = (c, { includeRevealed = false } = {}) => {
    const s = c && isPlain(c.secret) ? c.secret : null;
    if (!s || (s.revealed && !includeRevealed)) return [];
    const arr = Array.isArray(s.names)
        ? s.names.slice(0, 64)
        : (typeof s.names === 'string' ? s.names.slice(0, 1024).split(',', 64) : []);
    return arr.filter(isScalar).map(x => cleanLine(String(x), 60)).filter(Boolean);
};

const isHiddenSpeaker = (m, ownerId, speaker) => {
    if (!m || !isPlain(m.cast) || typeof speaker !== 'string') return false;
    const trimmed = speaker.trim();
    if (!trimmed) return false;
    const sid = safeOwnerId(trimmed);
    if (sid && sid !== ownerId && hasOwn(m.cast, sid) && isHiddenChar(m.cast[sid])) return true;
    const low = trimmed.toLowerCase();
    for (const [k, c] of Object.entries(m.cast)) {
        if (!isPlain(c) || !isHiddenChar(c)) continue;
        const cid = safeOwnerId(c.id || k);
        if (cid && cid === ownerId) continue;
        if ((typeof c.name === 'string' && c.name.trim().toLowerCase() === low)
            || (typeof c.handle === 'string' && c.handle.trim().toLowerCase() === low)) {
            return true;
        }
    }
    return false;
};

/** True when `text` copies a distinctive segment of `target`'s private `c.bio` absent from `c.publicBio`. */
function leaksPrivateBio(target, text) {
    if (!isPlain(target) || typeof target.bio !== 'string') return false;
    const raw = scalarStr(text, RAW_SCAN_MAX);
    if (!raw) return false;
    const rawBio = target.bio.slice(0, RAW_SCAN_MAX * 2);
    const bio = rawBio.replace(/\s+/g, ' ').trim().toLowerCase();
    if (bio.length < 12) return false;
    const pub = typeof target.publicBio === 'string'
        ? target.publicBio.slice(0, RAW_SCAN_MAX * 2).replace(/\s+/g, ' ').trim().toLowerCase()
        : '';
    const checkHay = input => {
        const hay = input.replace(/\s+/g, ' ').trim().toLowerCase();
        if (!hay) return false;
        if (!pub.includes(bio) && hay.includes(bio)) return true;
        if (hay.length >= 20 && bio.includes(hay) && !pub.includes(hay)) return true;
        for (const seg of rawBio.split(/[,;:!?\n.]+/)) {
            const s = seg.replace(/\s+/g, ' ').trim().toLowerCase();
            if (s.length >= 16 && !pub.includes(s) && hay.includes(s)) return true;
        }
        if (hay.length >= 32 && bio.length >= 32) {
            for (let i = 0; i <= hay.length - 32; i += 16) {
                const chunk = hay.slice(i, i + 32);
                if (bio.includes(chunk) && !pub.includes(chunk)) return true;
            }
            const tail = hay.slice(-32);
            if (bio.includes(tail) && !pub.includes(tail)) return true;
        }
        return false;
    };
    if (checkHay(raw)) return true;
    const stripped = stripHidden(raw);
    if (stripped !== raw) {
        if (checkHay(stripped)) return true;
        if (checkHay(unwrapHiddenTags(raw))) return true;
    }
    return false;
}

/**
 * Append a sanitized, deduplicated entry to `m.cast[viewerId].knows[aboutId]`.
 * Matches the memory `knows` schema (`{ text, with, from, mesId, day }`, 200-char cap, tail 20, no `depth`).
 */
export function appendKnowsEntry(m, viewerId, aboutId, rawText, {
    from = 'phone', withIds = [], day = undefined, mesId = null, hasSpoiler = null,
} = {}) {
    const vid = safeOwnerId(viewerId);
    const aid = safeOwnerId(aboutId);
    if (!m || !isPlain(m.cast) || !vid || !aid || vid === aid) {
        return { ok: false, added: false, error: 'Invalid viewer or subject character.' };
    }
    if (!hasOwn(m.cast, vid) || !isPlain(m.cast[vid]) || !hasOwn(m.cast, aid) || !isPlain(m.cast[aid])) {
        return { ok: false, added: false, error: 'Character not found.' };
    }
    const boundedRaw = scalarStr(rawText, RAW_SCAN_MAX);
    const text = cleanLine(stripHidden(boundedRaw), MECHANICS_CAPS.knowsText);
    if (!text) return { ok: false, added: false, error: 'Discovery text is required.' };
    if (isUnsafeText(m, boundedRaw, hasSpoiler) || isUnsafeText(m, text, hasSpoiler)) {
        return { ok: false, added: false, error: 'Text contains restricted or spoiler content.' };
    }
    const viewer = m.cast[vid];
    if (!isPlain(viewer.knows)) viewer.knows = {};
    const list = (hasOwn(viewer.knows, aid) && Array.isArray(viewer.knows[aid]))
        ? viewer.knows[aid]
        : (viewer.knows[aid] = []);
    const norm = text.toLowerCase();
    const existing = list.find(k => {
        const rawK = (k && typeof k === 'object') ? k.text : k;
        return isScalar(rawK) && String(rawK).trim().toLowerCase() === norm;
    });
    if (existing) return { ok: true, added: false, duplicate: true, entry: existing };
    const cleanWith = cleanOwnerList(withIds, 12, vid).filter(id => hasOwn(m.cast, id));
    const effDay = day !== undefined ? cleanNum(day, null) : cleanNum(m.clock && m.clock.day, null);
    const rawFrom = scalarStr(from, 256);
    const cleanFrom = cleanLine(stripHidden(rawFrom, 256), 80);
    const safeFrom = (cleanFrom && !isUnsafeText(m, rawFrom, hasSpoiler) && !isUnsafeText(m, cleanFrom, hasSpoiler))
        ? cleanFrom
        : 'phone';
    const entry = {
        text,
        with: cleanWith,
        from: safeFrom,
        mesId: cleanNum(mesId, null),
        day: effDay,
    };
    list.push(entry);
    if (list.length > MECHANICS_CAPS.knowsMax) {
        viewer.knows[aid] = list.slice(-MECHANICS_CAPS.knowsMax);
    }
    return { ok: true, added: true, duplicate: false, entry };
}

/* ================================================================== 1. Snooping / Borrowed-Phone Mode */

/** Return the active 6C snoop session object on `state.pop`, or `null` (including bare 6B `snooping: true`). */
export function getSnoopSession(state, targetId = '') {
    const pop = state && typeof state === 'object' ? state.pop : null;
    if (!pop || pop.snooping !== true || !isPlain(pop.snoop)) return null;
    if (hasOwn(pop.snoop, 'chatEpoch') && pop.snoop.chatEpoch !== null && pop.snoop.chatEpoch !== undefined) {
        if (state.chatEpoch !== pop.snoop.chatEpoch) return null;
    }
    if (typeof pop.snoop.storeChatId === 'string' && pop.snoop.storeChatId) {
        const curStoreId = (state.store && typeof state.store.chatId === 'string') ? state.store.chatId : '';
        if (curStoreId !== pop.snoop.storeChatId) return null;
    }
    const vid = safeOwnerId(pop.snoop.viewerId);
    const tid = safeOwnerId(pop.snoop.targetId);
    if (!vid || !tid || vid === tid) return null;
    if (hasNonEmptyRaw(targetId)) {
        const want = safeOwnerId(targetId);
        if (!want || want !== tid) return null;
    }
    return pop.snoop;
}

/** True when snooping must leave zero trace (always true for bare 6B `state.pop.snooping === true`). */
export function isSnoopLeaveNoTrace(state, targetId = '') {
    const pop = state && typeof state === 'object' ? state.pop : null;
    if (!pop || pop.snooping !== true) return false;
    const snoop = getSnoopSession(state, targetId);
    return !(snoop && snoop.leaveTrace === true);
}

/** True only when an explicit 6C snoop session is active with `leaveTrace: true`. */
export function isSnoopLeaveTrace(state, targetId = '') {
    const snoop = getSnoopSession(state, targetId);
    return !!(snoop && snoop.leaveTrace === true);
}

/** True when `appId` is currently locked against the active snoop session (or bare 6B `snooping: true`). */
export function isAppLockedForSnoop(m, state, targetId, appId, { device = null } = {}) {
    const aid = typeof appId === 'string' ? appId.trim() : '';
    if (!aid) return false;
    const snoop = getSnoopSession(state, targetId);
    if (snoop) {
        const tid = safeOwnerId(snoop.targetId);
        const dev = device ? normalizeDeviceState(device, tid) : deviceFor(null, m, tid);
        if (!dev.lockedApps.includes(aid)) return false;
        return !(Array.isArray(snoop.unlockedApps) && snoop.unlockedApps.includes(aid));
    }
    const pop = state && typeof state === 'object' ? state.pop : null;
    if (!pop || pop.snooping !== true) return false;
    const popPov = safeOwnerId(pop.pov);
    const tid = hasNonEmptyRaw(targetId) ? safeOwnerId(targetId) : popPov;
    if (!tid) return false;
    if (popPov && popPov !== tid) return false;
    const dev = device ? normalizeDeviceState(device, tid) : deviceFor(null, m, tid);
    return dev.lockedApps.includes(aid);
}

export function normalizeSnoopLogEntry(raw) {
    if (!isPlain(raw)) return null;
    const targetId = safeOwnerId(raw.targetId);
    const viewerId = safeOwnerId(raw.viewerId);
    if (!targetId || !viewerId || targetId === viewerId) return null;
    const kindRaw = cleanLine(raw.kind, 24).toLowerCase();
    const riskRaw = cleanLine(raw.caughtRisk, 16).toLowerCase();
    return {
        id: safeId(raw.id, 64) || makeUid('sn'),
        targetId,
        viewerId,
        kind: SNOOP_KIND_SET.has(kindRaw) ? kindRaw : 'view',
        detail: cleanLine(stripHidden(raw.detail, 1024), 200),
        at: cleanNum(raw.at, 0) || 0,
        day: cleanNum(raw.day, null),
        date: cleanIso(raw.date),
        time: cleanLine(raw.time, 16),
        caughtRisk: SNOOP_RISK_SET.has(riskRaw) ? riskRaw : 'low',
        caught: raw.caught === true,
    };
}

export function normalizeSnoopLog(raw) {
    if (!Array.isArray(raw)) return [];
    const slice = raw.slice(-MECHANICS_CAPS.snoopLog * 2);
    const out = [];
    const seen = new Set();
    for (let i = slice.length - 1; i >= 0; i--) {
        const e = normalizeSnoopLogEntry(slice[i]);
        if (!e || seen.has(e.id)) continue;
        seen.add(e.id);
        out.push(e);
        if (out.length >= MECHANICS_CAPS.snoopLog) break;
    }
    return out.reverse();
}

/** Append an audit-log entry to `m.snoopLog` (callers must check `leaveTrace === true`). */
export function recordSnoopLog(m, raw, { clock = null, now = Date.now() } = {}) {
    if (!m || typeof m !== 'object' || !isPlain(raw)) return null;
    const baseNow = cleanNum(now, Date.now()) ?? Date.now();
    const cm = clockMeta(clock || m.clock, baseNow);
    const entry = normalizeSnoopLogEntry(Object.assign({
        at: cm.at, day: cm.day, date: cm.date, time: cm.time,
    }, safeCopyDefined(raw)));
    if (!entry) return null;
    const prev = Array.isArray(m.snoopLog) ? m.snoopLog : [];
    const next = [...prev, entry];
    if (next.length > MECHANICS_CAPS.snoopLog) {
        let excess = next.length - MECHANICS_CAPS.snoopLog;
        const kept = [];
        for (let i = 0; i < next.length; i++) {
            const row = next[i];
            // Preserve caught audit rows when uncaught traffic overflows the cap.
            if (excess > 0 && i < next.length - 1 && !(isPlain(row) && row.caught === true)) {
                excess--;
                continue;
            }
            kept.push(row);
        }
        m.snoopLog = kept.length > MECHANICS_CAPS.snoopLog ? kept.slice(-MECHANICS_CAPS.snoopLog) : kept;
    } else {
        m.snoopLog = next;
    }
    return entry;
}

/** Mark or unmark a snoop audit entry as `caught` (Studio/author action). */
export function markSnoopCaught(m, id, caught = true) {
    const cid = safeId(id, 64);
    if (!m || !cid || !Array.isArray(m.snoopLog)) return null;
    const hit = m.snoopLog.find(e => isPlain(e) && safeId(e.id, 64) === cid);
    if (!hit) return null;
    hit.caught = !!caught;
    return normalizeSnoopLogEntry(hit);
}

function collectViewerScrubTerms(viewerId, viewerChar, targetChar) {
    const terms = [];
    const seen = new Set();
    const add = (raw, { minLen = 2, splitTokens = false } = {}) => {
        const s = scalarStr(raw, 120).trim();
        if (s.length < minLen) return;
        const low = s.toLowerCase();
        if (!seen.has(low)) {
            seen.add(low);
            terms.push(s);
        }
        if (splitTokens) {
            const toks = s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
            if (toks.length > 1) {
                for (const tok of toks) {
                    const tLow = tok.toLowerCase();
                    if (tok.length >= 3 && !NAME_TOKEN_STOP.has(tLow) && !seen.has(tLow)) {
                        seen.add(tLow);
                        terms.push(tok);
                    }
                }
            }
        }
    };
    add(viewerId, { minLen: 1 });
    if (viewerChar) {
        add(viewerChar.name, { splitTokens: true });
        const handle = scalarStr(viewerChar.handle, 120).trim();
        if (handle) {
            add(handle);
            add(handle.replace(/^@+/, ''));
        }
        if (Array.isArray(viewerChar.aliases)) {
            for (const al of viewerChar.aliases.slice(0, 32)) {
                add(al, { splitTokens: true });
                const bare = scalarStr(al, 120).trim().replace(/^@+/, '');
                if (bare) add(bare);
            }
        }
        for (const sn of secretNamesList(viewerChar, { includeRevealed: true })) {
            add(sn, { splitTokens: true });
        }
    }
    if (targetChar && isPlain(targetChar.nick)) {
        if (hasOwn(targetChar.nick, viewerId)) add(targetChar.nick[viewerId], { splitTokens: true });
        const rawVid = viewerChar && typeof viewerChar.id === 'string' ? viewerChar.id : '';
        if (rawVid && rawVid !== viewerId && hasOwn(targetChar.nick, rawVid)) {
            add(targetChar.nick[rawVid], { splitTokens: true });
        }
    }
    return terms;
}

/**
 * Project `m.snoopLog` safely.
 * On a character's phone (`asAuthor: false`), `viewerId` is omitted unless `caught === true`
 * so the owner cannot mind-read who accessed the device.
 */
export function publicSnoopLogFor(m, targetId = '', { asAuthor = false, hasSpoiler = null } = {}) {
    if (!m || !Array.isArray(m.snoopLog) || !m.snoopLog.length) return [];
    const hasTarget = hasNonEmptyRaw(targetId);
    const tid = hasTarget ? safeOwnerId(targetId) : '';
    if (hasTarget && !tid) return [];
    if (!asAuthor && !tid) return [];
    const cast = isPlain(m.cast) ? m.cast : {};
    const termCache = new Map();
    const out = [];
    for (const raw of m.snoopLog) {
        const e = normalizeSnoopLogEntry(raw);
        if (!e) continue;
        if (tid && e.targetId !== tid) continue;
        if (asAuthor) {
            out.push(e);
            continue;
        }
        const fallbackLabel = e.kind === 'unlock_fail' ? 'Failed unlock' : 'Unknown access';
        const viewerChar = hasOwn(cast, e.viewerId) && isPlain(cast[e.viewerId]) ? cast[e.viewerId] : null;
        const targetChar = hasOwn(cast, e.targetId) && isPlain(cast[e.targetId]) ? cast[e.targetId] : null;
        const canRevealViewer = e.caught === true && !(viewerChar && isHiddenChar(viewerChar));
        let detail = e.detail;
        const rawDetail = isPlain(raw) ? scalarStr(raw.detail, RAW_SCAN_MAX) : '';
        if ((rawDetail && isUnsafeText(m, rawDetail, hasSpoiler)) || (detail && isUnsafeText(m, detail, hasSpoiler))) {
            detail = fallbackLabel;
        }
        if (detail && !canRevealViewer) {
            const ck = `${e.viewerId}\0${e.targetId}`;
            let terms = termCache.get(ck);
            if (!terms) {
                terms = collectViewerScrubTerms(e.viewerId, viewerChar, targetChar);
                termCache.set(ck, terms);
            }
            if (terms.some(term => wordMatch(detail, term))) {
                detail = fallbackLabel;
            }
        }
        const row = {
            id: e.id,
            targetId: e.targetId,
            kind: e.kind,
            actorLabel: canRevealViewer ? e.viewerId : fallbackLabel,
            detail: detail || fallbackLabel,
            at: e.at,
            day: e.day,
            date: e.date,
            time: e.time,
            caughtRisk: e.caughtRisk,
            caught: canRevealViewer,
        };
        if (canRevealViewer) row.viewerId = e.viewerId;
        out.push(row);
    }
    return out;
}

/** Project the active snoop session for `srcdoc` / UI. Never returns plaintext `passcode` or `pin`. */
export function publicSnoopState(m, state, targetId = '', { device = null, hasSpoiler = null } = {}) {
    const snoop = getSnoopSession(state, targetId);
    if (!snoop) return null;
    const vid = safeOwnerId(snoop.viewerId);
    const tid = safeOwnerId(snoop.targetId);
    const dev = device ? normalizeDeviceState(device, tid) : deviceFor(null, m, tid);
    const unlockedApps = Array.isArray(snoop.unlockedApps) ? snoop.unlockedApps.slice(0, MECHANICS_CAPS.snoopUnlocked) : [];
    const unlockedSet = new Set(unlockedApps);
    const lockedApps = dev.lockedApps.slice();
    const rawHint = dev.passcode ? scalarStr(dev.passcodeHint, 512) : '';
    const passcodeHint = (rawHint && !isUnsafeText(m, rawHint, hasSpoiler)) ? cleanLine(stripHidden(rawHint, 512), 160) : '';
    return {
        active: true,
        viewerId: vid,
        targetId: tid,
        mode: snoop.mode === 'borrowed' ? 'borrowed' : 'snoop',
        leaveTrace: snoop.leaveTrace === true,
        allowDeleted: snoop.allowDeleted === true,
        unlockedDevice: snoop.unlockedDevice === true,
        unlockedApps,
        unlockedNotes: Array.isArray(snoop.unlockedNotes) ? snoop.unlockedNotes.slice(0, MECHANICS_CAPS.snoopUnlocked) : [],
        unlockedHidden: snoop.unlockedHidden === true,
        unlockedMemos: Array.isArray(snoop.unlockedMemos) ? snoop.unlockedMemos.slice(0, MECHANICS_CAPS.snoopUnlocked) : [],
        bypassed: snoop.bypassed === true,
        startedAt: cleanNum(snoop.startedAt, 0) || 0,
        seenCount: Array.isArray(snoop.seenItems) ? snoop.seenItems.length : 0,
        hasPasscode: !!dev.passcode,
        passcodeHint,
        lockedApps,
        stillLockedApps: lockedApps.filter(id => !unlockedSet.has(id)),
    };
}

/**
 * Clear an explicit 6C snoop session when `ownerId` matches `viewerId` or `targetId` (or is empty).
 * When `preserveSession` is true, only re-locks when `ownerId` is empty or matches `targetId`.
 * Leaves bare 6B `state.pop.snooping === true` (with no `state.pop.snoop`) untouched.
 */
export function clearSnoopForState(state, ownerId = '', { preserveSession = false } = {}) {
    const pop = state && typeof state === 'object' ? state.pop : null;
    if (!pop || !isPlain(pop.snoop)) return false;
    const snoop = pop.snoop;
    if (hasNonEmptyRaw(ownerId)) {
        const oid = safeOwnerId(ownerId);
        if (!oid) return false;
        const isTarget = safeOwnerId(snoop.targetId) === oid;
        const isViewer = safeOwnerId(snoop.viewerId) === oid;
        if (preserveSession ? !isTarget : (!isViewer && !isTarget)) return false;
    }
    if (preserveSession) {
        const had = !!(snoop.unlockedDevice || snoop.unlockedHidden || snoop.bypassed || pop.bypassLock
            || (Array.isArray(snoop.unlockedApps) && snoop.unlockedApps.length)
            || (Array.isArray(snoop.unlockedNotes) && snoop.unlockedNotes.length)
            || (Array.isArray(snoop.unlockedMemos) && snoop.unlockedMemos.length));
        snoop.unlockedDevice = false;
        snoop.unlockedApps = [];
        snoop.unlockedNotes = [];
        snoop.unlockedHidden = false;
        snoop.unlockedMemos = [];
        snoop.bypassed = false;
        pop.bypassLock = false;
        pop.extLockedPov = '';
        return had;
    }
    pop.snoop = null;
    pop.snooping = false;
    pop.bypassLock = false;
    pop.extLockedPov = '';
    return true;
}

const pushUniqueCapped = (arr, val, max) => {
    const list = Array.isArray(arr) ? arr : [];
    if (!list.includes(val)) list.push(val);
    return list.length > max ? list.slice(-max) : list;
};

function getSnoopNotePool(m, targetId, { allowDeleted = false, legacyNotes = null } = {}) {
    const st = getOwnerAppState(m, targetId);
    if (Array.isArray(legacyNotes) && legacyNotes.length) mergeLegacyNotes(st, legacyNotes);
    return allowDeleted ? [...st.notes.items, ...st.notes.deleted] : st.notes.items;
}

function getSnoopMemoItems(m, targetId) {
    const ea = (isPlain(m.extraApps) && hasOwn(m.extraApps, targetId) && isPlain(m.extraApps[targetId]))
        ? m.extraApps[targetId] : null;
    return (ea && isPlain(ea.voicememos) && Array.isArray(ea.voicememos.items)) ? ea.voicememos.items : [];
}

function collectLockedNoteIds(m, targetId, opts = {}) {
    let out = [];
    for (const n of getSnoopNotePool(m, targetId, opts)) {
        if (isPlain(n) && n.locked && !n.hideFromMe) {
            const nid = safeId(n.id, 64);
            if (nid) out = pushUniqueCapped(out, nid, MECHANICS_CAPS.snoopUnlocked);
        }
    }
    return out;
}

function collectLockedMemoIds(m, targetId, { allowHidden = false } = {}) {
    let out = [];
    for (const x of getSnoopMemoItems(m, targetId)) {
        if (isPlain(x) && x.locked && !x.hideFromMe && (allowHidden || !isHiddenSpeaker(m, targetId, x.speaker))) {
            const mid = safeId(x.id, 64);
            if (mid) out = pushUniqueCapped(out, mid, MECHANICS_CAPS.snoopUnlocked);
        }
    }
    return out;
}

/** Start a snooping or borrowed-phone session (host/Studio entry point). */
export function startSnoopSession(host, opts = {}) {
    const m = hostMem(host);
    const state = host && host.state;
    if (!m || !state || typeof state !== 'object') return { ok: false, error: 'No active chat.' };
    const o = isPlain(opts) ? opts : {};
    const viewerId = safeOwnerId(o.viewerId);
    const targetId = safeOwnerId(o.targetId);
    if (!viewerId || !targetId || viewerId === targetId) {
        return { ok: false, error: 'Pick two different valid characters.' };
    }
    const cast = isPlain(m.cast) ? m.cast : {};
    if (!hasOwn(cast, viewerId) || !isPlain(cast[viewerId]) || !hasOwn(cast, targetId) || !isPlain(cast[targetId])) {
        return { ok: false, error: 'Character not found in cast.' };
    }
    const allowHidden = o.allowHidden === true;
    if (!allowHidden && (isHiddenChar(cast[viewerId]) || isHiddenChar(cast[targetId]))) {
        return { ok: false, error: 'Hidden or unrevealed characters cannot be snooped here.' };
    }
    if (!isPlain(state.pop)) state.pop = {};
    const mode = o.mode === 'borrowed' ? 'borrowed' : 'snoop';
    const leaveTrace = o.leaveTrace === true;
    const allowDeleted = o.allowDeleted === true;
    const authorBypass = o.authorBypass === true;
    const dev = deviceFor(host, m, targetId);
    const prevPov = safeOwnerId(state.pop.pov);
    const hasPopExtLock = prevPov === targetId && state.pop.extLocked === true
        && (!state.pop.extLockedPov || safeOwnerId(state.pop.extLockedPov) === targetId);
    const isDevLocked = deviceFxTokens(dev).includes('LOCK') || hasTargetLockOverlay(m, targetId) || hasPopExtLock;
    const unlockedDevice = authorBypass
        ? true
        : (typeof o.unlockedDevice === 'boolean'
            ? o.unlockedDevice
            : (mode === 'borrowed' ? !isDevLocked : (!isDevLocked && !dev.passcode)));
    const now = cleanNum(o.now, Date.now()) ?? Date.now();
    // Clear prior owner-side transient unlocks and live calls so snooping never inherits them.
    const clearIds = new Set([targetId]);
    if (o.switchPov !== false && prevPov) clearIds.add(prevPov);
    for (const cid of clearIds) {
        for (const field of ['unlockedNotes', 'unlockedHidden', 'unlockedMemos', 'activeBurners']) {
            if (state[field] && typeof state[field] === 'object' && hasOwn(state[field], cid)) {
                delete state[field][cid];
            }
        }
        if (state.liveCalls && typeof state.liveCalls === 'object') {
            if (hasOwn(state.liveCalls, cid)) delete state.liveCalls[cid];
            for (const k of Object.keys(state.liveCalls)) {
                const sess = state.liveCalls[k];
                if (sess && safeOwnerId(sess.cid) === cid) delete state.liveCalls[k];
            }
        }
    }
    if (o.switchPov !== false) {
        state.pop.pov = targetId;
    }
    state.pop.bypassLock = false;
    state.pop.extLocked = false;
    state.pop.extLockedPov = '';
    state.pop.snooping = true;
    state.pop.snoop = {
        viewerId,
        targetId,
        mode,
        leaveTrace,
        allowDeleted,
        unlockedDevice,
        unlockedApps: authorBypass ? dev.lockedApps.filter(id => id !== 'phxplot').slice(0, MECHANICS_CAPS.snoopUnlocked) : [],
        unlockedNotes: authorBypass ? collectLockedNoteIds(m, targetId, { allowDeleted, legacyNotes: o.legacyNotes }) : [],
        unlockedHidden: authorBypass,
        unlockedMemos: authorBypass ? collectLockedMemoIds(m, targetId, { allowHidden }) : [],
        bypassed: authorBypass,
        startedAt: now,
        seenItems: [],
        failedAttempts: 0,
        lockoutUntil: 0,
        consecFailLogs: 0,
        chatEpoch: (typeof state.chatEpoch === 'number' && Number.isFinite(state.chatEpoch)) ? state.chatEpoch : null,
        chatId: typeof m.chatId === 'string' ? m.chatId : '',
        storeChatId: (state.store && typeof state.store.chatId === 'string') ? state.store.chatId : '',
    };
    if (leaveTrace) {
        recordAct(m, { what: 'snoop', who: viewerId, to: [targetId], app: 'snoop', target: targetId, op: 'start', at: now });
        recordSnoopLog(m, {
            targetId, viewerId, kind: 'start',
            detail: mode === 'borrowed' ? 'Borrowed-phone session opened' : 'Device accessed',
            caughtRisk: mode === 'borrowed' ? 'low' : 'medium',
        }, { clock: m.clock, now });
        hostSave(host);
    }
    if (o.refresh === true) hostRefresh(host);
    const hasSpoiler = typeof o.hasSpoiler === 'function' ? o.hasSpoiler : defaultViewerSpoiler(host, m, viewerId);
    return { ok: true, snoop: publicSnoopState(m, state, targetId, { device: dev, hasSpoiler }) };
}

/** End the active snoop session (optionally restoring `state.pop.pov` to `viewerId`). */
export function endSnoopSession(host, opts = {}) {
    const m = hostMem(host);
    const state = host && host.state;
    const o = isPlain(opts) ? opts : {};
    const snoop = getSnoopSession(state);
    if (!snoop) {
        if (state && state.pop && isPlain(state.pop.snoop)) {
            state.pop.snoop = null;
            state.pop.snooping = false;
            state.pop.bypassLock = false;
            state.pop.extLockedPov = '';
        } else if (state && state.pop && o.clearBare === true) {
            state.pop.snooping = false;
        }
        return { ok: true, ended: false };
    }
    const viewerId = safeOwnerId(snoop.viewerId);
    const targetId = safeOwnerId(snoop.targetId);
    const leaveTrace = snoop.leaveTrace === true;
    if (leaveTrace && m) {
        recordSnoopLog(m, {
            targetId, viewerId, kind: 'end',
            detail: 'Session ended',
            caughtRisk: 'low',
        }, { clock: m.clock, now: cleanNum(o.now, Date.now()) ?? Date.now() });
        hostSave(host);
    }
    state.pop.snoop = null;
    state.pop.snooping = false;
    state.pop.bypassLock = false;
    state.pop.extLocked = false;
    state.pop.extLockedPov = '';
    if (o.restorePov === true) {
        const canRestore = !!(viewerId && (!m || !isPlain(m.cast) || hasOwn(m.cast, viewerId)));
        state.pop.pov = canRestore ? viewerId : null;
    }
    if (o.refresh === true) hostRefresh(host);
    return { ok: true, ended: true, viewerId, targetId };
}

/** Update options on the active snoop session (host/Studio entry point). */
export function setSnoopOptionsWith(host, opts = {}) {
    const m = hostMem(host);
    const snoop = getSnoopSession(host && host.state);
    if (!m || !snoop) return { ok: false, error: 'No active snoop session.' };
    const o = isPlain(opts) ? opts : {};
    const tid = safeOwnerId(snoop.targetId);
    const vid = safeOwnerId(snoop.viewerId);
    if (typeof o.leaveTrace === 'boolean') snoop.leaveTrace = o.leaveTrace;
    if (typeof o.allowDeleted === 'boolean') snoop.allowDeleted = o.allowDeleted;
    if (o.mode === 'snoop' || o.mode === 'borrowed') snoop.mode = o.mode;
    if (o.refresh === true) hostRefresh(host);
    const hasSpoiler = typeof o.hasSpoiler === 'function' ? o.hasSpoiler : defaultViewerSpoiler(host, m, vid);
    return { ok: true, snoop: publicSnoopState(m, host.state, tid, { device: deviceFor(host, m, tid), hasSpoiler }) };
}

/** Explicit author bypass for the active snoop session (host/Studio-only; never called from untrusted frame data). */
export function bypassSnoopWith(host, opts = {}) {
    const m = hostMem(host);
    const snoop = getSnoopSession(host && host.state);
    if (!m || !snoop) return { ok: false, error: 'No active snoop session.' };
    const o = isPlain(opts) ? opts : {};
    const kind = cleanLine(o.kind || 'device', 24).toLowerCase();
    if (!BYPASS_KINDS.has(kind)) {
        return { ok: false, error: 'Unknown bypass target.' };
    }
    const id = safeId(o.id, 64);
    const tid = safeOwnerId(snoop.targetId);
    const vid = safeOwnerId(snoop.viewerId);
    const dev = deviceFor(host, m, tid);
    const nextAllowDeleted = typeof o.allowDeleted === 'boolean' ? o.allowDeleted : (snoop.allowDeleted === true);
    const allowHidden = o.allowHidden === true;

    // Validate target before mutating any session field.
    let noteHitId = '';
    let memoHitId = '';
    if (kind === 'app') {
        if (!id || !APP_ID_RE.test(id) || id === 'phxplot') return { ok: false, error: 'Invalid app ID.' };
    } else if (kind === 'note') {
        if (!id) return { ok: false, error: 'Note not found.' };
        const pool = getSnoopNotePool(m, tid, { allowDeleted: nextAllowDeleted, legacyNotes: o.legacyNotes });
        const hit = pool.find(n => isPlain(n) && safeId(n.id, 64) === id && !n.hideFromMe);
        if (!hit) return { ok: false, error: 'Note not found.' };
        noteHitId = safeId(hit.id, 64);
    } else if (kind === 'memo') {
        if (!id) return { ok: false, error: 'Voice memo not found.' };
        const items = getSnoopMemoItems(m, tid);
        const hit = items.find(x => isPlain(x) && safeId(x.id, 64) === id && !x.hideFromMe && (allowHidden || !isHiddenSpeaker(m, tid, x.speaker)));
        if (!hit) return { ok: false, error: 'Voice memo not found.' };
        memoHitId = safeId(hit.id, 64);
    }

    snoop.allowDeleted = nextAllowDeleted;
    snoop.bypassed = true;
    if (kind === 'device' || kind === 'all') snoop.unlockedDevice = true;
    if (kind === 'hidden' || kind === 'all') snoop.unlockedHidden = true;
    if (kind === 'app') {
        snoop.unlockedApps = pushUniqueCapped(snoop.unlockedApps, id, MECHANICS_CAPS.snoopUnlocked);
    } else if (kind === 'all') {
        const prevApps = Array.isArray(snoop.unlockedApps) ? snoop.unlockedApps : [];
        snoop.unlockedApps = [...new Set([...prevApps, ...dev.lockedApps.filter(x => x !== 'phxplot')])].slice(-MECHANICS_CAPS.snoopUnlocked);
    }
    if (kind === 'note') {
        snoop.unlockedNotes = pushUniqueCapped(snoop.unlockedNotes, noteHitId, MECHANICS_CAPS.snoopUnlocked);
    } else if (kind === 'all') {
        for (const nid of collectLockedNoteIds(m, tid, { allowDeleted: nextAllowDeleted, legacyNotes: o.legacyNotes })) {
            snoop.unlockedNotes = pushUniqueCapped(snoop.unlockedNotes, nid, MECHANICS_CAPS.snoopUnlocked);
        }
    }
    if (kind === 'memo') {
        snoop.unlockedMemos = pushUniqueCapped(snoop.unlockedMemos, memoHitId, MECHANICS_CAPS.snoopUnlocked);
    } else if (kind === 'all') {
        for (const mid of collectLockedMemoIds(m, tid, { allowHidden })) {
            snoop.unlockedMemos = pushUniqueCapped(snoop.unlockedMemos, mid, MECHANICS_CAPS.snoopUnlocked);
        }
    }
    if (snoop.leaveTrace === true) {
        const now = cleanNum(o.now, Date.now()) ?? Date.now();
        const logKind = kind === 'hidden' ? 'unlock_hidden'
            : (kind === 'app' ? 'unlock_app'
                : (kind === 'note' ? 'unlock_note'
                    : (kind === 'memo' ? 'unlock_memo' : 'unlock_device')));
        const detail = kind === 'app' ? `Unlocked app ${id}` : (kind === 'all' ? 'Device locks unlocked' : `Unlocked ${kind}`);
        recordAct(m, { what: 'snoop', who: vid, to: [tid], app: 'snoop', target: id || tid, op: `bypass:${kind}`, at: now });
        recordSnoopLog(m, { targetId: tid, viewerId: vid, kind: logKind, detail, caughtRisk: kind === 'hidden' ? 'high' : 'medium' }, { clock: m.clock, now });
        hostSave(host);
    }
    if (o.refresh === true) hostRefresh(host);
    const hasSpoiler = typeof o.hasSpoiler === 'function' ? o.hasSpoiler : defaultViewerSpoiler(host, m, vid);
    return { ok: true, snoop: publicSnoopState(m, host.state, tid, { device: dev, hasSpoiler }) };
}

/**
 * Explicitly record a confirmed snoop discovery into `viewerId`'s `knows` ledger and optionally `queueStory`.
 * Never writes canon unless `confirmed === true`.
 */
export function recordSnoopDiscovery(host, opts = {}) {
    const m = hostMem(host);
    if (!m || !isPlain(m.cast)) return { ok: false, error: 'No active chat.' };
    const o = isPlain(opts) ? opts : {};
    if (o.confirmed !== true) {
        return { ok: false, error: 'Explicit confirmation is required to record a discovery.' };
    }
    const hasWantTarget = hasNonEmptyRaw(o.targetId);
    const wantTarget = hasWantTarget ? safeOwnerId(o.targetId) : '';
    if (hasWantTarget && !wantTarget) return { ok: false, error: 'Invalid target character.' };
    const hasWantViewer = hasNonEmptyRaw(o.viewerId);
    const wantViewer = hasWantViewer ? safeOwnerId(o.viewerId) : '';
    if (hasWantViewer && !wantViewer) return { ok: false, error: 'Invalid viewer character.' };

    const activeSnoop = getSnoopSession(host && host.state);
    let snoop = null;
    let viewerId = '';
    let targetId = '';
    if (activeSnoop
        && (!wantTarget || safeOwnerId(activeSnoop.targetId) === wantTarget)
        && (!wantViewer || safeOwnerId(activeSnoop.viewerId) === wantViewer)) {
        snoop = activeSnoop;
        viewerId = safeOwnerId(activeSnoop.viewerId);
        targetId = safeOwnerId(activeSnoop.targetId);
    } else if (o.allowDirect === true) {
        viewerId = wantViewer;
        targetId = wantTarget;
    }
    if (!viewerId || !targetId || viewerId === targetId) {
        return { ok: false, error: 'No active snoop session.' };
    }
    const allowHidden = o.allowHidden === true;
    const viewer = hasOwn(m.cast, viewerId) && isPlain(m.cast[viewerId]) ? m.cast[viewerId] : null;
    if (!viewer || (!allowHidden && isHiddenChar(viewer))) {
        return { ok: false, error: 'Viewer character is unavailable.' };
    }
    const target = hasOwn(m.cast, targetId) && isPlain(m.cast[targetId]) ? m.cast[targetId] : null;
    if (!target || (!allowHidden && isHiddenChar(target))) {
        return { ok: false, error: 'Target character is unavailable.' };
    }
    const aboutId = hasNonEmptyRaw(o.aboutId) ? safeOwnerId(o.aboutId) : targetId;
    if (!aboutId || aboutId === viewerId || !hasOwn(m.cast, aboutId) || !isPlain(m.cast[aboutId])) {
        return { ok: false, error: 'Invalid discovery subject.' };
    }
    const aboutChar = m.cast[aboutId];
    if ((!allowHidden && isHiddenChar(aboutChar)) || (aboutId !== targetId && isHiddenChar(aboutChar))) {
        return { ok: false, error: 'Subject character is unavailable.' };
    }
    const hasSpoiler = typeof o.hasSpoiler === 'function'
        ? o.hasSpoiler
        : defaultViewerSpoiler(host, m, viewerId);
    const rawText = scalarStr(o.text, RAW_SCAN_MAX);
    const text = cleanLine(stripHidden(rawText), MECHANICS_CAPS.knowsText);
    if (!text) return { ok: false, error: 'Discovery text is required.' };
    if (leaksPrivateBio(target, rawText) || leaksPrivateBio(target, text)
        || (aboutChar !== target && (leaksPrivateBio(aboutChar, rawText) || leaksPrivateBio(aboutChar, text)))) {
        return { ok: false, error: 'Discovery cannot copy a character\'s private bio.' };
    }
    if (isUnsafeText(m, rawText, hasSpoiler) || isUnsafeText(m, text, hasSpoiler)) {
        return { ok: false, error: 'Discovery contains restricted or spoiler content.' };
    }
    const rawKind = scalarStr(o.kind, 256);
    const cleanKind = cleanLine(stripHidden(rawKind, 256), 32);
    const kind = (cleanKind && !isUnsafeText(m, rawKind, hasSpoiler) && !isUnsafeText(m, cleanKind, hasSpoiler)) ? cleanKind : 'item';
    const rawRef = scalarStr(o.refId, 256);
    const cleanRef = safeId(stripHidden(rawRef, 256), 64);
    const refId = (cleanRef && !isUnsafeText(m, rawRef, hasSpoiler) && !isUnsafeText(m, cleanRef, hasSpoiler)) ? cleanRef : '';
    const defaultFrom = cleanLine(`snoop:${targetId}${refId ? ':' + refId : ''}`, 80);
    const rawFrom = scalarStr(o.from, 256);
    const cleanFrom = cleanLine(stripHidden(rawFrom, 256), 80);
    let from = (cleanFrom && !isUnsafeText(m, rawFrom, hasSpoiler) && !isUnsafeText(m, cleanFrom, hasSpoiler)) ? cleanFrom : defaultFrom;
    if (isUnsafeText(m, from, hasSpoiler)) from = 'snoop';
    const cm = clockMeta(m.clock, cleanNum(o.now, Date.now()) ?? Date.now());
    const res = appendKnowsEntry(m, viewerId, aboutId, text, {
        from, withIds: [], day: cm.day, mesId: null, hasSpoiler,
    });
    if (!res.ok) return res;

    let queued = false;
    let queueId = '';
    if (res.added) {
        if (o.queue === true && host && typeof host.queueStory === 'function') {
            const vName = hostName(host, m, viewerId);
            const tName = hostName(host, m, targetId);
            const rawQInput = hasNonEmptyRaw(o.queueText)
                ? scalarStr(o.queueText, RAW_SCAN_MAX)
                : `${vName} saw something on ${tName}'s phone: ${text}`;
            const rawQ = cleanLine(stripHidden(rawQInput), 280);
            const bioLeak = leaksPrivateBio(target, rawQInput) || leaksPrivateBio(target, rawQ)
                || (aboutChar !== target && (leaksPrivateBio(aboutChar, rawQInput) || leaksPrivateBio(aboutChar, rawQ)));
            if (rawQ && !bioLeak && !isUnsafeText(m, rawQInput, hasSpoiler) && !isUnsafeText(m, rawQ, hasSpoiler)) {
                const q = host.queueStory({ kind: 'act', text: rawQ, chars: [viewerId], knowers: [viewerId], by: viewerId });
                queued = !!q;
                queueId = (q && typeof q === 'object' && isScalar(q.id)) ? cleanLine(String(q.id), 96) : '';
            }
        }
        if (snoop && snoop.leaveTrace === true) {
            recordSnoopLog(m, {
                targetId, viewerId, kind: 'discovery',
                detail: `Opened ${kind}`,
                caughtRisk: 'medium',
            }, { clock: m.clock, now: cm.at });
        }
        hostSave(host);
    }
    const entryCopy = isPlain(res.entry)
        ? Object.assign({}, res.entry, { with: Array.isArray(res.entry.with) ? res.entry.with.slice() : [] })
        : res.entry;
    return { ok: true, added: res.added, duplicate: !!res.duplicate, entry: entryCopy, aboutId, queued, queueId };
}

/** Handle `d.phx === 'snoop'` messages from the pop-out phone (or host with `ctx.allowAuthorBypass`). */
export function handleSnoopMessage(host, d, pov, ctx = {}) {
    const m = hostMem(host);
    const op = isPlain(d) ? cleanLine(d.op, 24) : '';
    const oid = safeOwnerId(pov);
    const hasSpoiler = ctx && typeof ctx.hasSpoiler === 'function' ? ctx.hasSpoiler : null;
    const now = cleanNum(ctx && ctx.now, Date.now()) ?? Date.now();
    const reply = (res, { refresh = false } = {}) => {
        const dev = oid ? deviceFor(host, m, oid) : null;
        const snoopPub = m ? publicSnoopState(m, host && host.state, oid, { device: dev, hasSpoiler }) : null;
        const payload = Object.assign({ op }, res, { snoop: snoopPub });
        postReply(host, ctx, { phxSnoop: payload });
        if (refresh) hostRefresh(host);
        return payload;
    };
    if (!m || !oid || !isPlain(d)) return reply({ ok: false, error: 'No active phone.' });
    const state = host && host.state;
    const snoop = getSnoopSession(state, oid);
    if (!snoop) return reply({ ok: false, error: 'No active snoop session.' });
    const snoopViewerId = safeOwnerId(snoop.viewerId);
    const viewerSpoiler = (ctx && typeof ctx.hasViewerSpoiler === 'function')
        ? (t => ctx.hasViewerSpoiler(snoopViewerId, t))
        : hasSpoiler;
    const isSnoopUnsafe = txt => isUnsafeText(m, txt, hasSpoiler)
        || (viewerSpoiler !== hasSpoiler && isUnsafeText(m, txt, viewerSpoiler));
    const wantsBypass = !!d.authorBypass;
    const allowBypass = !!(ctx && ctx.allowAuthorBypass === true && d.authorBypass === true);
    if (wantsBypass && !allowBypass) {
        return reply({ ok: false, error: 'Author bypass is only available from Studio.' });
    }
    const dev = deviceFor(host, m, oid);
    const logIfTrace = (kind, detail, caughtRisk = 'low') => {
        if (snoop.leaveTrace !== true) return null;
        if (kind !== 'unlock_fail') snoop.consecFailLogs = 0;
        const row = recordSnoopLog(m, { targetId: oid, viewerId: snoopViewerId, kind, detail, caughtRisk }, { clock: m.clock, now });
        if (row) hostSave(host);
        return row;
    };
    const emitSnoopAct = (actOp, target = oid) => {
        if (snoop.leaveTrace !== true) return;
        recordAct(m, { what: 'snoop', who: snoopViewerId, to: [oid], app: 'snoop', target, op: actOp, at: now });
    };
    const checkPinLockout = () => {
        const until = cleanNum(snoop.lockoutUntil, 0) || 0;
        if (until > now) {
            return { lockedOut: true, retryAfterMs: Math.max(1, Math.ceil(until - now)), error: 'Too many failed attempts. Try again shortly.' };
        }
        if (until > 0) {
            snoop.lockoutUntil = 0;
            snoop.failedAttempts = 0;
        }
        return null;
    };
    const recordPinFail = detail => {
        const fails = (cleanNum(snoop.failedAttempts, 0) || 0) + 1;
        snoop.failedAttempts = fails;
        const extra = {};
        if (fails >= SNOOP_PIN_MAX_FAILS) {
            snoop.lockoutUntil = now + SNOOP_PIN_COOLDOWN_MS;
            extra.lockedOut = true;
            extra.retryAfterMs = SNOOP_PIN_COOLDOWN_MS;
        }
        const consec = cleanNum(snoop.consecFailLogs, 0) || 0;
        if (consec < SNOOP_MAX_CONSEC_FAIL_LOGS) {
            snoop.consecFailLogs = consec + 1;
            logIfTrace('unlock_fail', detail, 'high');
        }
        return extra;
    };
    const resetPinFails = () => {
        snoop.failedAttempts = 0;
        snoop.lockoutUntil = 0;
        snoop.consecFailLogs = 0;
    };
    const rawCand = d.code ?? d.pin ?? '';
    const cand = isScalar(rawCand) ? String(rawCand) : '';

    if (op === 'end') {
        const isAuthorCtx = !!(ctx && ctx.allowAuthorBypass === true);
        const restorePov = isAuthorCtx ? (d.restorePov === true) : true;
        const refresh = isAuthorCtx ? (d.refresh !== false) : true;
        const prevEpoch = state ? state.chatEpoch : undefined;
        const r = endSnoopSession(host, { restorePov: false, refresh: false, now });
        let payload;
        try {
            // Post before switching pov so postIfSamePop still matches the active pop-out snapshot.
            payload = reply(r, { refresh: false });
        } finally {
            if (r.ended && restorePov && state && isPlain(state.pop) && state.chatEpoch === prevEpoch && hostMem(host) === m) {
                const restoreId = safeOwnerId(r.viewerId);
                const canRestore = !!(restoreId && isPlain(m.cast) && hasOwn(m.cast, restoreId));
                state.pop.pov = canRestore ? restoreId : null;
                state.pop.bypassLock = false;
                state.pop.extLocked = false;
                state.pop.extLockedPov = '';
            }
        }
        if (refresh && (!state || state.chatEpoch === prevEpoch) && hostMem(host) === m) hostRefresh(host);
        return payload;
    }
    if (op === 'unlockDevice') {
        if (!allowBypass && dev.passcode) {
            const lo = checkPinLockout();
            if (lo) return reply(Object.assign({ ok: false, unlocked: false }, lo));
            if (!verifyDevicePasscode(dev.passcode, cand)) {
                const extra = recordPinFail('Failed passcode attempt');
                return reply(Object.assign({ ok: false, unlocked: false, error: 'Incorrect passcode.' }, extra));
            }
            resetPinFails();
        }
        const wasUnlocked = snoop.unlockedDevice === true;
        snoop.unlockedDevice = true;
        if (allowBypass) snoop.bypassed = true;
        if (!wasUnlocked) {
            emitSnoopAct('unlockDevice', oid);
            logIfTrace('unlock_device', 'Device unlocked', 'medium');
        }
        return reply({ ok: true, unlocked: true }, { refresh: d.refresh !== false });
    }
    if (snoop.unlockedDevice !== true) {
        return reply({ ok: false, error: 'Unlock the phone first.' });
    }
    if (op === 'toggleTrace') {
        if (!ctx || ctx.allowToggleTrace !== true) {
            return reply({ ok: false, error: 'Trace mode can only be changed from Studio.' });
        }
        const prev = snoop.leaveTrace === true;
        const next = typeof d.leaveTrace === 'boolean' ? d.leaveTrace : (typeof d.on === 'boolean' ? d.on : !prev);
        if (prev && !next) {
            logIfTrace('trace_off', 'Trace mode turned off', 'high');
        }
        snoop.leaveTrace = next;
        return reply({ ok: true, leaveTrace: next }, { refresh: d.refresh === true });
    }
    if (op === 'unlockApp') {
        const appId = safeId(d.appId || d.id, 48);
        if (!appId || !APP_ID_RE.test(appId) || appId === 'phxplot') {
            return reply({ ok: false, unlocked: false, error: 'Invalid app ID.' });
        }
        if (!dev.lockedApps.includes(appId)) return reply({ ok: true, appId, unlocked: true });
        if (!allowBypass) {
            if (!dev.passcode) return reply({ ok: false, appId, unlocked: false, error: 'This locked app requires author bypass.' });
            const lo = checkPinLockout();
            if (lo) return reply(Object.assign({ ok: false, appId, unlocked: false }, lo));
            if (!verifyDevicePasscode(dev.passcode, cand)) {
                const extra = recordPinFail(`Failed unlock on app ${appId}`);
                return reply(Object.assign({ ok: false, appId, unlocked: false, error: 'Incorrect passcode.' }, extra));
            }
            resetPinFails();
        } else {
            snoop.bypassed = true;
        }
        const wasUnlocked = Array.isArray(snoop.unlockedApps) && snoop.unlockedApps.includes(appId);
        snoop.unlockedApps = pushUniqueCapped(snoop.unlockedApps, appId, MECHANICS_CAPS.snoopUnlocked);
        if (!wasUnlocked) {
            emitSnoopAct('unlockApp', appId);
            logIfTrace('unlock_app', `Unlocked app ${appId}`, 'medium');
        }
        return reply({ ok: true, appId, unlocked: true }, { refresh: d.refresh !== false });
    }
    if (op === 'unlockNote') {
        const notesAppId = (ctx && safeId(ctx.notesAppId, 48)) || 'notes';
        if (!allowBypass && (isAppLockedForSnoop(m, state, oid, notesAppId, { device: dev })
            || (notesAppId !== 'notes' && isAppLockedForSnoop(m, state, oid, 'notes', { device: dev })))) {
            return reply({ ok: false, unlocked: false, locked: true, error: 'Unlock the Notes app first.' });
        }
        const id = safeId(d.id, 64);
        if (!id) return reply({ ok: false, unlocked: false, error: 'Missing note ID.' });
        // Strictly read-only copy so leave-no-trace never writes to m.appState.
        const st = getOwnerAppState(m, oid);
        const legacy = (ctx && Array.isArray(ctx.legacyNotes)) ? ctx.legacyNotes : null;
        if (legacy && legacy.length) mergeLegacyNotes(st, legacy);
        let isDeleted = false;
        let note = st.notes.items.find(n => isPlain(n) && n.id === id && !n.hideFromMe) || null;
        if (!note && snoop.allowDeleted === true) {
            note = st.notes.deleted.find(n => isPlain(n) && n.id === id && !n.hideFromMe) || null;
            if (note) isDeleted = true;
        }
        if (!note) return reply({ ok: false, unlocked: false, error: 'Note not found.' });
        const checkSample = [
            scalarStr(note.title),
            scalarStr(note.body),
            scalarStr(note.folder, 256),
            rawTagsSample(note.tags),
            Array.isArray(note.checklist) ? note.checklist.slice(0, 64).map(c => scalarStr(isPlain(c) ? c.text : c, 256)).join(' ') : '',
        ].join('\n');
        if (isSnoopUnsafe(checkSample)) {
            return reply({ ok: false, unlocked: false, error: 'Note not found.' });
        }
        if (note.locked && !allowBypass) {
            if (!cleanPin(note.pin)) {
                return reply({ ok: false, id: note.id, unlocked: false, error: 'This locked note has no PIN set.' });
            }
            const lo = checkPinLockout();
            if (lo) return reply(Object.assign({ ok: false, id: note.id, unlocked: false }, lo));
            if (!verifyNotePin(note, cand)) {
                const extra = recordPinFail('Failed locked-note PIN attempt');
                return reply(Object.assign({ ok: false, id: note.id, unlocked: false, error: 'Incorrect PIN.' }, extra));
            }
            resetPinFails();
        } else if (allowBypass) {
            snoop.bypassed = true;
        }
        if (note.locked) {
            const wasUnlocked = Array.isArray(snoop.unlockedNotes) && snoop.unlockedNotes.includes(note.id);
            snoop.unlockedNotes = pushUniqueCapped(snoop.unlockedNotes, note.id, MECHANICS_CAPS.snoopUnlocked);
            if (!wasUnlocked) {
                emitSnoopAct('unlockNote', note.id);
                logIfTrace('unlock_note', 'Unlocked a note', 'medium');
            }
        }
        const canSeeImg = ctx && typeof ctx.canSeeImg === 'function' ? ctx.canSeeImg : null;
        const pubNote = publicNoteFor(note, { snooping: true, snoopUnlocked: true, canSeeImg, ownerId: oid, isDeleted });
        if (pubNote) {
            if (typeof pubNote.title === 'string') pubNote.title = cleanLine(stripHidden(pubNote.title, 512), 160);
            if (typeof pubNote.body === 'string') pubNote.body = cleanText(stripHidden(pubNote.body, RAW_SCAN_MAX), 4000);
            pubNote.img = cleanSafeImgRef(pubNote.img, 160);
            if (pubNote.img && ctx && typeof ctx.resolveImgUrl === 'function') {
                const u = cleanSafeImgRef(ctx.resolveImgUrl(pubNote.img, oid), 500);
                if (u) pubNote.imgUrl = u;
            }
        }
        return reply(Object.assign({ ok: true, id: note.id, unlocked: true, note: pubNote }, isDeleted ? { isDeleted: true } : {}), { refresh: d.refresh !== false });
    }
    if (op === 'unlockHidden') {
        const galleryAppId = (ctx && safeId(ctx.galleryAppId, 48)) || 'gallery';
        if (!allowBypass && (isAppLockedForSnoop(m, state, oid, galleryAppId, { device: dev })
            || (galleryAppId !== 'gallery' && isAppLockedForSnoop(m, state, oid, 'gallery', { device: dev })))) {
            return reply({ ok: false, unlocked: false, locked: true, error: 'Unlock the Photos app first.' });
        }
        if (!allowBypass) {
            if (!dev.passcode) {
                return reply({ ok: false, unlocked: false, error: 'The Hidden album requires a passcode or author bypass.' });
            }
            const lo = checkPinLockout();
            if (lo) return reply(Object.assign({ ok: false, unlocked: false }, lo));
            if (!verifyDevicePasscode(dev.passcode, cand)) {
                const extra = recordPinFail('Failed hidden-album passcode attempt');
                return reply(Object.assign({ ok: false, unlocked: false, error: 'Incorrect passcode.' }, extra));
            }
            resetPinFails();
        } else {
            snoop.bypassed = true;
        }
        const wasUnlocked = snoop.unlockedHidden === true;
        snoop.unlockedHidden = true;
        if (!wasUnlocked) {
            emitSnoopAct('unlockHidden', oid);
            logIfTrace('unlock_hidden', 'Opened Hidden album', 'high');
        }
        return reply({ ok: true, unlocked: true }, { refresh: d.refresh !== false });
    }
    if (op === 'unlockMemo') {
        let vmEnabled = true;
        if (ctx && hasOwn(ctx, 'isVoiceMemosEnabled') && ctx.isVoiceMemosEnabled !== undefined) {
            vmEnabled = typeof ctx.isVoiceMemosEnabled === 'function'
                ? !!ctx.isVoiceMemosEnabled(oid)
                : ctx.isVoiceMemosEnabled !== false;
        } else if (ctx && typeof ctx.isOptInAppEnabled === 'function') {
            vmEnabled = !!ctx.isOptInAppEnabled('voicememos', oid);
        } else {
            const pMap = (isPlain(m.phoneOptInApps) && hasOwn(m.phoneOptInApps, oid) && isPlain(m.phoneOptInApps[oid]))
                ? m.phoneOptInApps[oid] : null;
            if (pMap && hasOwn(pMap, 'voicememos') && typeof pMap.voicememos === 'boolean') vmEnabled = pMap.voicememos;
            else if (isPlain(m.optInApps) && hasOwn(m.optInApps, 'voicememos') && typeof m.optInApps.voicememos === 'boolean') vmEnabled = m.optInApps.voicememos;
        }
        if (!vmEnabled) return reply({ ok: false, unlocked: false, error: 'Voice Memos is not enabled for this phone.' });
        if (!allowBypass && isAppLockedForSnoop(m, state, oid, 'voicememos', { device: dev })) {
            return reply({ ok: false, unlocked: false, locked: true, error: 'Unlock Voice Memos first.' });
        }
        const id = safeId(d.id, 64);
        if (!id) return reply({ ok: false, unlocked: false, error: 'Missing memo ID.' });
        const items = getSnoopMemoItems(m, oid);
        const memo = items.find(x => isPlain(x) && safeId(x.id, 64) === id && !x.hideFromMe) || null;
        if (!memo || isHiddenSpeaker(m, oid, memo.speaker)) {
            return reply({ ok: false, unlocked: false, error: 'Voice memo not found.' });
        }
        const memoSample = `${scalarStr(memo.title)}\n${scalarStr(memo.transcript)}\n${scalarStr(memo.speaker, 256)}\n${rawTagsSample(memo.tags)}`;
        if (isSnoopUnsafe(memoSample)) {
            return reply({ ok: false, unlocked: false, error: 'Voice memo not found.' });
        }
        if (memo.locked && !allowBypass) {
            if (!cleanPin(memo.pin)) {
                return reply({ ok: false, id, unlocked: false, error: 'This locked memo has no PIN set.' });
            }
            const lo = checkPinLockout();
            if (lo) return reply(Object.assign({ ok: false, id, unlocked: false }, lo));
            if (!verifyNotePin(memo, cand)) {
                const extra = recordPinFail('Failed voice-memo PIN attempt');
                return reply(Object.assign({ ok: false, id, unlocked: false, error: 'Incorrect PIN.' }, extra));
            }
            resetPinFails();
        } else if (allowBypass) {
            snoop.bypassed = true;
        }
        if (memo.locked) {
            const wasUnlocked = Array.isArray(snoop.unlockedMemos) && snoop.unlockedMemos.includes(id);
            snoop.unlockedMemos = pushUniqueCapped(snoop.unlockedMemos, id, MECHANICS_CAPS.snoopUnlocked);
            if (!wasUnlocked) {
                emitSnoopAct('unlockMemo', id);
                logIfTrace('unlock_memo', 'Unlocked a voice memo', 'medium');
            }
        }
        const pubMemo = ctx && typeof ctx.projectMemo === 'function' ? ctx.projectMemo(memo, true) : undefined;
        return reply(Object.assign({ ok: true, id, unlocked: true }, pubMemo ? { memo: pubMemo } : {}), { refresh: d.refresh !== false });
    }
    if (op === 'logView') {
        const rawKind = scalarStr(d.kind, 256);
        const cleanKind = cleanLine(stripHidden(rawKind, 256), 32);
        const kindUnsafe = !!(rawKind && (isSnoopUnsafe(rawKind) || isSnoopUnsafe(cleanKind)));
        const kind = (!kindUnsafe && cleanKind) ? cleanKind : 'item';
        const id = safeId(d.id ?? d.refId, 96);
        const key = `${kind}:${id}`;
        const seen = Array.isArray(snoop.seenItems) ? snoop.seenItems : (snoop.seenItems = []);
        let logged = null;
        if (!seen.some(x => x && x.key === key)) {
            seen.push({ key, kind, id, at: now });
            if (seen.length > MECHANICS_CAPS.snoopSeen) snoop.seenItems = seen.slice(-MECHANICS_CAPS.snoopSeen);
            const hasDetail = hasNonEmptyRaw(d.detail);
            const rawDetail = hasDetail ? scalarStr(d.detail, RAW_SCAN_MAX) : `Viewed ${kind}`;
            const cleanDetail = cleanLine(stripHidden(rawDetail), 120);
            const safeDetail = (!cleanDetail || isSnoopUnsafe(rawDetail) || isSnoopUnsafe(cleanDetail))
                ? 'Viewed item'
                : cleanDetail;
            logged = logIfTrace('view', safeDetail, d.sensitive === true ? 'medium' : 'low');
        }
        return reply({ ok: true, logged: !!logged });
    }
    if (op === 'recordDiscovery') {
        const r = recordSnoopDiscovery(host, {
            confirmed: d.confirmed === true,
            targetId: oid,
            text: d.text,
            aboutId: d.aboutId,
            kind: d.kind,
            refId: d.refId,
            queue: d.queue === true,
            hasSpoiler: viewerSpoiler,
            now,
        });
        return reply(r);
    }
    return reply({ ok: false, error: 'Unknown snoop operation.' });
}

/* ================================================================== 2. Burner / Dual-SIM / Alt-Account Handles */

const isBadHandle = h => {
    if (!h || isBadKey(h)) return true;
    const stripped = h.replace(/^@+/, '').trim();
    if (!stripped || isBadKey(stripped)) return true;
    const hs = safeSlug(h);
    if (hs && isBadKey(hs)) return true;
    return false;
};

const isValidMysteryLink = (m, library, linkedId) => {
    if (!linkedId) return true;
    if (m && isPlain(m.cast) && hasOwn(m.cast, linkedId)) {
        const mc = m.cast[linkedId];
        if (!isPlain(mc) || mc.kind !== 'mystery') return false;
    }
    if (library && Array.isArray(library.characters)) {
        for (const c of library.characters) {
            if (!isPlain(c)) continue;
            if (safeOwnerId(c.id) === linkedId && c.kind !== 'mystery') return false;
        }
    }
    return true;
};

const isHiddenBurnerMystery = (m, b) => {
    if (!b || !b.linkedMysteryId || !m || !isPlain(m.cast) || !hasOwn(m.cast, b.linkedMysteryId)) return false;
    const mc = m.cast[b.linkedMysteryId];
    if (!isPlain(mc)) return false;
    return mc.hideFromMe === true || !!(isPlain(mc.mystery) && mc.mystery.hideFromMe && !mc.mystery.revealed);
};

const checkBurnerRateLimit = (state, oid, now) => {
    if (!state || typeof state !== 'object' || !oid) return false;
    const byOwner = burnerFailBuckets.get(state);
    if (!byOwner || !hasOwn(byOwner, oid)) return false;
    const recent = byOwner[oid].filter(ts => now - ts < BURNER_FAIL_WINDOW_MS && ts <= now);
    byOwner[oid] = recent;
    return recent.length >= BURNER_FAIL_MAX;
};

const recordBurnerFail = (state, oid, now) => {
    if (!state || typeof state !== 'object' || !oid) return;
    let byOwner = burnerFailBuckets.get(state);
    if (!byOwner) {
        byOwner = Object.create(null);
        burnerFailBuckets.set(state, byOwner);
    }
    const prev = hasOwn(byOwner, oid) ? byOwner[oid] : [];
    const recent = prev.filter(ts => now - ts < BURNER_FAIL_WINDOW_MS && ts <= now);
    recent.push(now);
    byOwner[oid] = recent.slice(-BURNER_FAIL_MAX);
};

export function normalizeBurner(raw) {
    if (!isPlain(raw)) return null;
    const ownerId = safeOwnerId(raw.ownerId);
    if (!ownerId) return null;
    const number = cleanLine(stripHidden(raw.number, 256), 40);
    const normNumber = number ? normalizeDialNumber(number) : (raw.normNumber ? normalizeDialNumber(raw.normNumber) : '');
    const handle = cleanLine(stripHidden(raw.handle, 256), 48) || number;
    if (isBadHandle(handle)) return null;
    const email = cleanLine(stripHidden(raw.email, 256), 120);
    let channels;
    if (raw.channels == null) {
        channels = [...BURNER_CHANNELS];
    } else if (Array.isArray(raw.channels)) {
        channels = [...new Set(raw.channels.slice(0, 32).map(x => cleanLine(x, 16).toLowerCase()).filter(x => BURNER_CH_SET.has(x)))];
    } else {
        channels = [];
    }
    const linkedMysteryId = safeOwnerId(raw.linkedMysteryId);
    return {
        id: safeId(raw.id, 64) || makeUid('bn'),
        ownerId,
        label: cleanLine(stripHidden(raw.label, 256), 60) || handle,
        handle,
        number,
        normNumber,
        email: (email && !isBadKey(email)) ? email : '',
        channels,
        linkedMysteryId: linkedMysteryId && linkedMysteryId !== ownerId ? linkedMysteryId : '',
        secretName: cleanLine(stripHidden(raw.secretName, 256), 60),
        active: raw.active !== false,
        hideFromMe: raw.hideFromMe === true,
        knowers: cleanOwnerList(raw.knowers, MECHANICS_CAPS.burnerKnowers, ownerId),
        createdAt: cleanNum(raw.createdAt, 0) || 0,
    };
}

export function normalizeBurners(raw) {
    if (!Array.isArray(raw)) return [];
    const slice = raw.slice(-MECHANICS_CAPS.burners * 2);
    const out = [];
    const seenIds = new Set();
    const seenNums = new Set();
    const seenHandles = new Set();
    const seenSlugs = new Set();
    const seenEmails = new Set();
    for (let i = slice.length - 1; i >= 0; i--) {
        const b = normalizeBurner(slice[i]);
        if (!b || seenIds.has(b.id)) continue;
        const hk = b.handle.toLowerCase();
        const hs = safeSlug(b.handle);
        const ek = b.email ? b.email.toLowerCase() : '';
        if (seenHandles.has(hk)) continue;
        if (hs && seenSlugs.has(hs)) continue;
        if (b.normNumber && seenNums.has(b.normNumber)) continue;
        if (ek && seenEmails.has(ek)) continue;
        seenIds.add(b.id);
        seenHandles.add(hk);
        if (hs) seenSlugs.add(hs);
        if (b.normNumber) seenNums.add(b.normNumber);
        if (ek) seenEmails.add(ek);
        out.push(b);
        if (out.length >= MECHANICS_CAPS.burners) break;
    }
    return out.reverse();
}

/** Check whether a burner handle, number, or email collides with another burner, hotline, or real cast member. */
export function checkBurnerCollision(m, candidate, { excludeId = '', library = null, genericErrors = false } = {}) {
    if (!isPlain(candidate)) return { ok: false, error: 'Invalid burner.' };
    const number = cleanLine(stripHidden(candidate.number, 256), 40);
    const handle = cleanLine(stripHidden(candidate.handle, 256), 48) || number;
    const hLow = handle.toLowerCase();
    const hSlug = safeSlug(handle);
    const normNum = (candidate.normNumber ? normalizeDialNumber(candidate.normNumber) : '')
        || (number ? normalizeDialNumber(number) : '');
    const emailLow = cleanLine(stripHidden(candidate.email, 256), 120).toLowerCase();
    const linked = safeOwnerId(candidate.linkedMysteryId);
    const ownerId = safeOwnerId(candidate.ownerId);
    const secNameSlug = safeSlug(candidate.secretName);
    const exId = safeId(excludeId, 64);

    const fail = (field, error, hidden = false) => (
        (genericErrors || hidden)
            ? { ok: false, error: GENERIC_BURNER_UNAVAILABLE, code: 'unavailable' }
            : { ok: false, field, error, code: 'collision' }
    );

    const sameHandle = val => {
        if (typeof val !== 'string' || !val.trim() || !hLow) return false;
        const vLow = val.trim().toLowerCase();
        if (vLow === hLow) return true;
        const vSlug = safeSlug(val);
        return !!(hSlug && vSlug && vSlug === hSlug);
    };

    for (const raw of (m && Array.isArray(m.burners) ? m.burners : [])) {
        const b = normalizeBurner(raw);
        if (!b || (exId && b.id === exId)) continue;
        const hid = b.hideFromMe === true || isHiddenBurnerMystery(m, b);
        if (sameHandle(b.handle)) return fail('handle', 'Burner handle is already in use.', hid);
        if (normNum && b.normNumber && b.normNumber === normNum) return fail('number', 'Burner number is already in use.', hid);
        if (emailLow && b.email && b.email.toLowerCase() === emailLow) return fail('email', 'Burner email is already in use.', hid);
    }
    if (normNum && m && Array.isArray(m.hotlines)) {
        for (const h of m.hotlines) {
            if (!isPlain(h)) continue;
            const hn1 = normalizeDialNumber(h.normNumber);
            const hn2 = normalizeDialNumber(h.number);
            if ((hn1 && hn1 === normNum) || (hn2 && hn2 === normNum)) {
                const hid = !!(h.secret || h.unlisted || h.hideFromMe || h.hidden);
                return fail('number', 'Number is already in use by a hotline.', hid);
            }
        }
    }
    const checkChar = (k, c) => {
        const cid = safeOwnerId((isPlain(c) && c.id) || k);
        if (linked && cid && cid === linked && isPlain(c) && c.kind === 'mystery') return null;
        const hid = isPlain(c) && isHiddenChar(c);
        if (sameHandle(k)) return fail('handle', 'Handle cannot match an existing character.', hid);
        if (!isPlain(c)) return null;
        if (sameHandle(c.id) || sameHandle(c.name) || sameHandle(c.handle)) {
            return fail('handle', 'Handle cannot match an existing character.', hid);
        }
        if (Array.isArray(c.aliases) && c.aliases.slice(0, 64).some(sameHandle)) {
            return fail('handle', 'Handle cannot match an existing character.', hid);
        }
        const secRevealed = !!(isPlain(c.secret) && c.secret.revealed === true);
        for (const sn of secretNamesList(c, { includeRevealed: true })) {
            if (sameHandle(sn)) {
                const isOwnLinkedSecret = !!(cid && cid === ownerId && secNameSlug && safeSlug(sn) === secNameSlug);
                if (!isOwnLinkedSecret) return fail('handle', 'Handle is unavailable.', hid || !secRevealed);
            }
        }
        if (normNum) {
            const cn1 = normalizeDialNumber(c.number);
            const cn2 = normalizeDialNumber(c.phone);
            if ((cn1 && cn1 === normNum) || (cn2 && cn2 === normNum)) {
                return fail('number', 'Number matches an existing character.', hid);
            }
        }
        if (emailLow && typeof c.email === 'string' && c.email.trim().toLowerCase() === emailLow) {
            return fail('email', 'Email matches an existing character.', hid);
        }
        return null;
    };
    if (m && isPlain(m.cast)) {
        for (const [k, c] of Object.entries(m.cast)) {
            const hit = checkChar(k, c);
            if (hit) return hit;
        }
    }
    if (library && Array.isArray(library.characters)) {
        for (const c of library.characters) {
            if (!isPlain(c)) continue;
            const hit = checkChar(c.id, c);
            if (hit) return hit;
        }
    }
    return { ok: true };
}

/** Create or update a burner line in `m.burners`. */
export function saveBurner(m, raw, {
    library = null, hasSpoiler = null, allowOwnerChange = false, now = Date.now(),
    ownerId = '', requireExisting = false, requireVisible = false,
    genericErrors = false, maxPerOwner = 0,
} = {}) {
    if (!m || typeof m !== 'object' || !isPlain(raw)) return { ok: false, error: 'Invalid burner.' };
    const hasReqOwner = hasNonEmptyRaw(ownerId);
    const reqOid = hasReqOwner ? safeOwnerId(ownerId) : '';
    if (hasReqOwner && !reqOid) return { ok: false, error: 'Burner not found.' };
    const cp = safeCopyDefined(raw);
    const wantId = safeId(cp.id, 64);
    if (hasNonEmptyRaw(cp.id) && !wantId) return { ok: false, error: 'Invalid burner ID.' };
    if (wantId && reqOid && Array.isArray(m.burners)) {
        // Refuse to touch or normalize away a duplicate-ID row belonging to another owner (or hidden).
        const conflict = m.burners.some(b => isPlain(b) && safeId(b.id, 64) === wantId
            && (safeOwnerId(b.ownerId) !== reqOid || (requireVisible && b.hideFromMe === true)));
        if (conflict) return { ok: false, error: 'Burner not found.' };
    }
    const list = normalizeBurners(m.burners);
    const idx = wantId ? list.findIndex(b => b.id === wantId) : -1;
    const prev = idx >= 0 ? list[idx] : null;
    if (requireExisting && !prev) return { ok: false, error: 'Burner not found.' };
    if (prev && reqOid && prev.ownerId !== reqOid) return { ok: false, error: 'Burner not found.' };
    if (prev && requireVisible && (prev.hideFromMe || isHiddenBurnerMystery(m, prev))) {
        return { ok: false, error: 'Burner not found.' };
    }
    const baseNow = cleanNum(now, Date.now()) ?? Date.now();
    if (hasOwn(cp, 'channels') && cp.channels === null) {
        return { ok: false, error: 'Select at least one valid channel.' };
    }
    const merged = prev ? Object.assign({}, prev, cp) : Object.assign({ createdAt: baseNow }, cp);
    if (hasOwn(cp, 'number') && !hasOwn(cp, 'normNumber')) merged.normNumber = '';
    if (prev && !allowOwnerChange) merged.ownerId = prev.ownerId;
    if (!prev && reqOid) merged.ownerId = reqOid;
    if (prev) merged.createdAt = prev.createdAt || baseNow;
    const next = normalizeBurner(merged);
    if (!next) return { ok: false, error: 'Burner requires a valid owner and handle or number.' };
    if (!next.channels.length) return { ok: false, error: 'Select at least one valid channel.' };
    if (next.number && !next.normNumber) return { ok: false, error: 'Invalid burner phone number.' };
    if (!prev) {
        const capPerOwner = cleanNum(maxPerOwner, 0) || 0;
        if (capPerOwner > 0) {
            const ownedCount = list.filter(b => b.ownerId === next.ownerId && !b.hideFromMe).length;
            if (ownedCount >= capPerOwner) return { ok: false, error: 'Burner limit reached.' };
        }
        if (list.length >= MECHANICS_CAPS.burners) {
            return { ok: false, error: 'Burner limit reached.' };
        }
    }
    if (next.linkedMysteryId && !isValidMysteryLink(m, library, next.linkedMysteryId)) {
        return { ok: false, error: 'linkedMysteryId must reference a mystery profile.' };
    }
    if (next.secretName && isPlain(m.cast) && hasOwn(m.cast, next.ownerId)) {
        const owner = m.cast[next.ownerId];
        const allNames = secretNamesList(owner, { includeRevealed: true }).map(safeSlug).filter(Boolean);
        const wantSlug = safeSlug(next.secretName);
        if (!wantSlug || !allNames.includes(wantSlug)) {
            return { ok: false, error: 'secretName must match one of the owner\'s secret names.' };
        }
    }
    const rawSample = `${scalarStr(cp.handle)}\n${scalarStr(cp.label)}\n${scalarStr(cp.email)}\n${scalarStr(cp.number)}`;
    const nextSample = `${next.handle}\n${next.label}\n${next.email}\n${next.number}`;
    if (isUnsafeText(m, rawSample, hasSpoiler) || isUnsafeText(m, nextSample, hasSpoiler)) {
        return genericErrors
            ? { ok: false, error: GENERIC_BURNER_UNAVAILABLE, code: 'unavailable' }
            : { ok: false, error: 'Burner contains restricted content.', code: 'restricted' };
    }
    const col = checkBurnerCollision(m, next, { excludeId: prev ? prev.id : '', library, genericErrors });
    if (!col.ok) return col;
    if (idx >= 0) list[idx] = next;
    else list.push(next);
    m.burners = list.slice(-MECHANICS_CAPS.burners);
    return { ok: true, burner: Object.assign({}, next, { channels: next.channels.slice(), knowers: next.knowers.slice() }), created: !prev };
}

export const createBurner = (m, raw, opts = {}) => {
    if (!isPlain(raw)) return { ok: false, error: 'Invalid burner.' };
    const cp = safeCopyDefined(raw);
    const wantId = safeId(cp.id, 64);
    if (hasNonEmptyRaw(cp.id) && !wantId) return { ok: false, error: 'Invalid burner ID.' };
    if (wantId && Array.isArray(m && m.burners) && m.burners.some(b => isPlain(b) && safeId(b.id, 64) === wantId)) {
        return { ok: false, error: 'Burner ID already exists.' };
    }
    if (wantId) cp.id = wantId;
    return saveBurner(m, cp, opts);
};

export function updateBurner(m, id, patch, opts = {}) {
    const bid = safeId(id, 64);
    if (!m || !bid || !isPlain(patch)) return { ok: false, error: 'Invalid burner update.' };
    const o = isPlain(opts) ? opts : {};
    const hasReqOwner = hasNonEmptyRaw(o.ownerId);
    const reqOid = hasReqOwner ? safeOwnerId(o.ownerId) : '';
    if (hasReqOwner && !reqOid) return { ok: false, error: 'Burner not found.' };
    if (!Array.isArray(m.burners) || !m.burners.some(b => isPlain(b) && safeId(b.id, 64) === bid && (!reqOid || safeOwnerId(b.ownerId) === reqOid))) {
        return { ok: false, error: 'Burner not found.' };
    }
    return saveBurner(m, Object.assign(safeCopyDefined(patch), { id: bid }), Object.assign({}, o, { requireExisting: true }));
}

export function deleteBurner(m, id, { ownerId = '', excludeHidden = false } = {}) {
    const bid = safeId(id, 64);
    if (!m || !bid || !Array.isArray(m.burners)) return false;
    const hasOwner = hasNonEmptyRaw(ownerId);
    const oid = hasOwner ? safeOwnerId(ownerId) : '';
    if (hasOwner && !oid) return false;
    const before = m.burners.length;
    m.burners = m.burners.filter(b => !(isPlain(b) && safeId(b.id, 64) === bid
        && (!oid || safeOwnerId(b.ownerId) === oid)
        && (!excludeHidden || (!b.hideFromMe && !isHiddenBurnerMystery(m, normalizeBurner(b))))));
    return m.burners.length < before;
}

export function toggleBurner(m, id, on = undefined, { ownerId = '', excludeHidden = false } = {}) {
    const bid = safeId(id, 64);
    if (!m || !bid || !Array.isArray(m.burners)) return { ok: false, error: 'Burner not found.' };
    const hasOwner = hasNonEmptyRaw(ownerId);
    const oid = hasOwner ? safeOwnerId(ownerId) : '';
    if (hasOwner && !oid) return { ok: false, error: 'Burner not found.' };
    const hit = m.burners.find(b => isPlain(b) && safeId(b.id, 64) === bid
        && (!oid || safeOwnerId(b.ownerId) === oid)
        && (!excludeHidden || (!b.hideFromMe && !isHiddenBurnerMystery(m, normalizeBurner(b)))));
    if (!hit) return { ok: false, error: 'Burner not found.' };
    hit.active = typeof on === 'boolean' ? on : hit.active === false;
    return { ok: true, id: bid, active: hit.active };
}

/** True when `viewerId` is allowed to know who owns `burner` (still respects `hideFromMe` and `knowers` after mystery reveal). */
export function canKnowBurnerOwner(m, burner, viewerId) {
    const b = normalizeBurner(burner);
    const vid = safeOwnerId(viewerId);
    if (!b || !vid || b.hideFromMe) return false;
    if (b.ownerId === vid) return true;
    if (m && isPlain(m.cast)) {
        if (hasOwn(m.cast, b.ownerId) && isHiddenChar(m.cast[b.ownerId])) return false;
        if (b.linkedMysteryId && hasOwn(m.cast, b.linkedMysteryId) && isHiddenChar(m.cast[b.linkedMysteryId])) return false;
    }
    return b.knowers.includes(vid);
}

/** Strict public projection of a burner handle. Never includes `ownerId`, `linkedMysteryId`, `secretName`, `knowers`, or `hideFromMe`. */
export function publicBurnerIdentity(burner) {
    const b = normalizeBurner(burner);
    if (!b || b.hideFromMe) return null;
    return {
        id: b.id,
        handle: b.handle,
        number: b.number,
        normNumber: b.normNumber,
        email: b.email,
        channels: b.channels.slice(),
        active: b.active,
        burner: true,
    };
}

/** Owner's SIM/alias switcher projection (zero `ownerId`, `linkedMysteryId`, `secretName`, `knowers`, or `hideFromMe`). */
export function publicBurnersFor(m, pov, { snooping = false, snoopSession = null, hasSpoiler = null, activeBurnerId = '', device = null } = {}) {
    const oid = safeOwnerId(pov);
    if (!m || !oid || !Array.isArray(m.burners) || !m.burners.length) return [];
    let snoopDev = null;
    let snoopUnlocked = null;
    if (snooping) {
        if (!isPlain(snoopSession) || snoopSession.unlockedDevice !== true) return [];
        if (safeOwnerId(snoopSession.targetId) !== oid) return [];
        if (snoopSession.mode === 'borrowed') return [];
        snoopDev = device ? normalizeDeviceState(device, oid) : deviceFor(null, m, oid);
        snoopUnlocked = new Set(Array.isArray(snoopSession.unlockedApps) ? snoopSession.unlockedApps : []);
        for (const appId of SNOOP_BURNER_LOCK_APPS) {
            if (snoopDev.lockedApps.includes(appId) && !snoopUnlocked.has(appId)) return [];
        }
    }
    const ownerChar = (isPlain(m.cast) && hasOwn(m.cast, oid) && isPlain(m.cast[oid])) ? m.cast[oid] : null;
    const ownerSecretRevealed = !!(ownerChar && isPlain(ownerChar.secret) && ownerChar.secret.revealed === true);
    const sel = safeId(activeBurnerId, 64);
    const out = [];
    for (const raw of m.burners) {
        const b = normalizeBurner(raw);
        if (!b || b.ownerId !== oid || b.hideFromMe) continue;
        if (isHiddenBurnerMystery(m, b)) continue;
        if (snooping) {
            if (b.secretName && !ownerSecretRevealed) continue;
            if (b.linkedMysteryId && isPlain(m.cast) && hasOwn(m.cast, b.linkedMysteryId) && isHiddenChar(m.cast[b.linkedMysteryId])) continue;
            if (!b.channels.length || b.channels.every(ch => snoopDev.lockedApps.includes(ch) && !snoopUnlocked.has(ch))) continue;
        }
        const rawSample = isPlain(raw)
            ? `${scalarStr(raw.label)}\n${scalarStr(raw.handle)}\n${scalarStr(raw.email)}\n${scalarStr(raw.number)}`
            : '';
        const normSample = `${b.label}\n${b.handle}\n${b.email}\n${b.number}`;
        if ((rawSample && isUnsafeText(m, rawSample, hasSpoiler)) || isUnsafeText(m, normSample, hasSpoiler)) continue;
        out.push({
            id: b.id,
            label: b.label,
            handle: b.handle,
            number: b.number,
            normNumber: b.normNumber,
            email: b.email,
            channels: b.channels.slice(),
            active: b.active,
            selected: !snooping && !!sel && b.id === sel,
        });
    }
    return out;
}

/** Studio/author listing of burners (never send into phone `srcdoc` or AI prompts). */
export function getBurnersForStudio(m, { ownerId = '', includeHidden = true } = {}) {
    if (!m || !Array.isArray(m.burners)) return [];
    const hasOwner = hasNonEmptyRaw(ownerId);
    const oid = hasOwner ? safeOwnerId(ownerId) : '';
    if (hasOwner && !oid) return [];
    return normalizeBurners(m.burners).filter(b => (!oid || b.ownerId === oid) && (includeHidden || !b.hideFromMe));
}

export function getSelectedBurnerId(state, pov, m = undefined) {
    const oid = safeOwnerId(pov);
    if (!state || !oid || !state.activeBurners || !hasOwn(state.activeBurners, oid)) return '';
    const bid = safeId(state.activeBurners[oid], 64);
    if (!bid) return '';
    if (m !== undefined) {
        const snooping = !!(state.pop && state.pop.snooping === true);
        if (!burnerSendAllowed(m, oid, bid, '', { snooping }).ok) return '';
    }
    return bid;
}

export function selectBurner(state, m, pov, burnerId = '') {
    const oid = safeOwnerId(pov);
    if (!state || typeof state !== 'object' || !oid) return { ok: false, error: 'Invalid owner.' };
    if (state.pop && state.pop.snooping === true) {
        return { ok: false, error: 'Cannot change burner while snooping.' };
    }
    if (!state.activeBurners) state.activeBurners = Object.create(null);
    const hasRaw = hasNonEmptyRaw(burnerId);
    const bid = safeId(burnerId, 64);
    if (hasRaw && !bid) return { ok: false, error: 'Burner not found.' };
    if (!bid) {
        delete state.activeBurners[oid];
        return { ok: true, activeBurnerId: '' };
    }
    const chk = burnerSendAllowed(m, oid, bid, '', { snooping: false });
    if (!chk.ok) return chk;
    state.activeBurners[oid] = bid;
    return { ok: true, activeBurnerId: bid };
}

/** Validate that `pov` may send/post through `burnerId` on `channel`. */
export function burnerSendAllowed(m, pov, burnerId, channel = '', { snooping = false } = {}) {
    if (snooping) return { ok: false, error: 'Cannot send from a burner while snooping.' };
    const oid = safeOwnerId(pov);
    const bid = safeId(burnerId, 64);
    if (!m || !oid || !bid || !Array.isArray(m.burners)) return { ok: false, error: 'Burner not found.' };
    const raw = m.burners.find(x => isPlain(x) && safeId(x.id, 64) === bid);
    const b = normalizeBurner(raw);
    if (!b || b.ownerId !== oid || b.hideFromMe || isHiddenBurnerMystery(m, b)) {
        return { ok: false, error: 'Burner not found.' };
    }
    if (!b.active) return { ok: false, error: 'Burner line is turned off.' };
    if (!b.channels.length) return { ok: false, error: 'Burner has no enabled channels.' };
    if (channel !== '' && channel !== undefined && channel !== null) {
        if (typeof channel !== 'string') return { ok: false, error: 'Invalid burner channel.' };
        const ch = cleanLine(channel, 16).toLowerCase();
        if (!ch || !BURNER_CH_SET.has(ch)) return { ok: false, error: 'Invalid burner channel.' };
        if (!b.channels.includes(ch)) return { ok: false, error: `Burner is not enabled for ${ch}.` };
    }
    return { ok: true, burner: publicBurnerIdentity(b) };
}

/** Resolve a non-leaking burner sending identity for `pov`. */
export function resolveBurnerIdentity(m, pov, burnerId, { channel = '', snooping = false } = {}) {
    const chk = burnerSendAllowed(m, pov, burnerId, channel, { snooping });
    if (!chk.ok || !chk.burner) return { ok: false, error: chk.error || 'Burner unavailable.' };
    return Object.assign({ ok: true, anon: true }, chk.burner);
}

/**
 * Apply a resolved burner identity to an outgoing post/message and build a non-leaking `queueStory` payload.
 * Strips all sender-identity fields and omits `burnerId` from the projected item.
 */
export function applyBurnerToPost(post, identity, { storyText = '', knowers = undefined, kind = 'post', minor = false, setFrom = false } = {}) {
    if (!isPlain(identity) || !isScalar(identity.handle)) return null;
    const handle = cleanLine(stripHidden(identity.handle, 256), 48);
    if (isBadHandle(handle)) return null;
    const item = safeCopy(post);
    for (const k of BURNER_STRIP_FIELDS) delete item[k];
    item.by = handle;
    item.anon = true;
    item.burner = true;
    if (setFrom === true) {
        const email = cleanLine(stripHidden(identity.email, 256), 120);
        item.from = (email && !isBadKey(email)) ? email : handle;
    }
    let safeKnowers;
    if (knowers === undefined) {
        safeKnowers = ['public'];
    } else if (!Array.isArray(knowers) || !knowers.length) {
        safeKnowers = ['__none__'];
    } else {
        const cleaned = [];
        const seen = new Set();
        for (const x of knowers.slice(0, MECHANICS_CAPS.burnerKnowers * 4)) {
            if (!isScalar(x)) continue;
            const rawK = cleanLine(String(x), 40);
            const k = SPECIAL_KNOWERS.has(rawK) ? rawK : safeOwnerId(rawK);
            if (!k || seen.has(k)) continue;
            seen.add(k);
            cleaned.push(k);
            if (cleaned.length >= MECHANICS_CAPS.burnerKnowers) break;
        }
        safeKnowers = cleaned.length ? cleaned : ['__none__'];
    }
    const cleanStory = cleanLine(stripHidden(storyText, RAW_SCAN_MAX), 320);
    const story = cleanStory ? {
        kind: cleanLine(kind, 24) || 'post',
        minor: !!minor,
        text: cleanStory,
        by: null,
        chars: [],
        knowers: safeKnowers,
    } : null;
    return { item, story, act: null };
}

/** Handle `d.phx === 'burner'` messages from the pop-out phone. */
export function handleBurnerMessage(host, d, pov, ctx = {}) {
    const m = hostMem(host);
    const oid = safeOwnerId(pov);
    const op = isPlain(d) ? cleanLine(d.op, 24) : '';
    const state = host && host.state;
    const snooping = !!(state && state.pop && state.pop.snooping === true);
    const hasSpoiler = ctx && typeof ctx.hasSpoiler === 'function' ? ctx.hasSpoiler : null;
    const hasPubSpoiler = ctx && typeof ctx.hasPublicSpoiler === 'function' ? ctx.hasPublicSpoiler : hasSpoiler;
    const library = host && typeof host.library === 'function' ? host.library() : null;
    const now = cleanNum(ctx && ctx.now, Date.now()) ?? Date.now();
    const reply = (res, { refresh = false, emptyBurners = false } = {}) => {
        const activeBurnerId = (snooping || emptyBurners) ? '' : getSelectedBurnerId(state, oid, m);
        const burners = (!emptyBurners && m && oid)
            ? publicBurnersFor(m, oid, {
                snooping,
                snoopSession: getSnoopSession(state, oid),
                hasSpoiler,
                activeBurnerId,
                device: deviceFor(host, m, oid),
            })
            : [];
        const payload = Object.assign({ op }, res, { burners, activeBurnerId });
        postReply(host, ctx, { phxBurner: payload });
        if (refresh) hostRefresh(host);
        return payload;
    };
    if (!m || !oid || !isPlain(d)) return reply({ ok: false, error: 'No active phone.' }, { emptyBurners: snooping });
    if (snooping) return reply({ ok: false, error: 'Burner lines cannot be changed while snooping.' }, { emptyBurners: true });

    const collapseBurnerError = r => {
        if (r.code === 'collision' || r.code === 'restricted' || r.code === 'unavailable' || r.field) {
            recordBurnerFail(state, oid, now);
            return GENERIC_BURNER_UNAVAILABLE;
        }
        return r.error || GENERIC_BURNER_UNAVAILABLE;
    };

    if (op === 'select') {
        const rawId = (hasOwn(d, 'id') && d.id !== undefined) ? d.id : (hasOwn(d, 'burnerId') ? d.burnerId : '');
        const r = selectBurner(state, m, oid, rawId);
        return reply(r.ok ? { ok: true } : { ok: false, error: r.error }, { refresh: d.refresh === true });
    }
    if (op === 'create') {
        if (checkBurnerRateLimit(state, oid, now)) {
            return reply({ ok: false, error: 'Too many burner attempts. Try again shortly.' });
        }
        const src = isPlain(d.burner) ? d.burner : d;
        const r = createBurner(m, {
            ownerId: oid,
            label: src.label,
            handle: src.handle,
            number: src.number,
            email: src.email,
            channels: src.channels,
            active: src.active !== false,
        }, {
            library,
            hasSpoiler: hasPubSpoiler,
            ownerId: oid,
            genericErrors: true,
            maxPerOwner: MECHANICS_CAPS.burnersPerOwner,
            now,
        });
        if (!r.ok) return reply({ ok: false, error: collapseBurnerError(r) });
        hostSave(host);
        return reply({ ok: true, id: r.burner.id, burner: publicBurnerIdentity(r.burner) }, { refresh: d.refresh !== false });
    }
    if (op === 'update') {
        const bid = safeId(d.id ?? d.burnerId, 64);
        if (!bid) return reply({ ok: false, error: 'Burner not found.' });
        if (checkBurnerRateLimit(state, oid, now)) {
            return reply({ ok: false, error: 'Too many burner attempts. Try again shortly.' });
        }
        const src = isPlain(d.patch) ? d.patch : d;
        const patch = {};
        for (const k of ['label', 'handle', 'number', 'email', 'channels', 'active']) {
            if (hasOwn(src, k) && src[k] !== undefined) patch[k] = src[k];
        }
        const r = updateBurner(m, bid, patch, {
            library,
            hasSpoiler: hasPubSpoiler,
            allowOwnerChange: false,
            ownerId: oid,
            requireVisible: true,
            genericErrors: true,
            now,
        });
        if (!r.ok) return reply({ ok: false, error: collapseBurnerError(r) });
        if (!r.burner.active && getSelectedBurnerId(state, oid) === bid) selectBurner(state, m, oid, '');
        hostSave(host);
        return reply({ ok: true, id: bid, burner: publicBurnerIdentity(r.burner) }, { refresh: d.refresh !== false });
    }
    if (op === 'toggle') {
        const bid = safeId(d.id ?? d.burnerId, 64);
        if (!bid) return reply({ ok: false, error: 'Burner not found.' });
        const r = toggleBurner(m, bid, typeof d.on === 'boolean' ? d.on : undefined, { ownerId: oid, excludeHidden: true });
        if (!r.ok) return reply(r);
        if (!r.active && getSelectedBurnerId(state, oid) === bid) selectBurner(state, m, oid, '');
        hostSave(host);
        return reply(r, { refresh: d.refresh !== false });
    }
    if (op === 'delete') {
        const bid = safeId(d.id ?? d.burnerId, 64);
        if (!bid || !deleteBurner(m, bid, { ownerId: oid, excludeHidden: true })) {
            return reply({ ok: false, error: 'Burner not found.' });
        }
        if (getSelectedBurnerId(state, oid) === bid) selectBurner(state, m, oid, '');
        hostSave(host);
        return reply({ ok: true, id: bid }, { refresh: d.refresh !== false });
    }
    return reply({ ok: false, error: 'Unknown burner operation.' });
}

/* ================================================================== 3. Emergency / Broadcast Alerts */

const clockDateMinutes = clock => {
    if (!isPlain(clock) || typeof clock.date !== 'string') return null;
    const d = parseIso(clock.date.trim());
    if (!d) return null;
    const t = parseTimeMin(clock.time);
    return Math.floor(d.getTime() / 60000) + (t ?? 0);
};

const escWxKey = s => s.replace(/%/g, '%25').replace(/:/g, '%3A');

export function normalizeAlert(raw) {
    if (!isPlain(raw)) return null;
    const title = cleanLine(stripHidden(raw.title, 1024), 120);
    const body = cleanText(stripHidden(raw.body, RAW_SCAN_MAX), 600);
    if (!title && !body) return null;
    let targets = [];
    if (raw.targets != null) {
        if (!Array.isArray(raw.targets)) return null;
        targets = cleanOwnerList(raw.targets, MECHANICS_CAPS.alertTargets);
        if (raw.targets.length > 0 && !targets.length) return null;
    }
    const area = cleanLine(stripHidden(raw.area, 256), 80);
    if (area && isBadKey(area)) return null;
    const kindRaw = cleanLine(raw.kind, 24).toLowerCase();
    const sevRaw = cleanLine(raw.severity, 24).toLowerCase();
    const srcRaw = cleanLine(raw.source, 24).toLowerCase();
    const expSm = cleanNum(raw.expiresStoryMin, null);
    const expDm = cleanNum(raw.expiresDateMin, null);
    const expAt = cleanNum(raw.expiresAt, null);
    const out = {
        id: safeId(raw.id, 64) || makeUid('al'),
        kind: ALERT_KIND_SET.has(kindRaw) ? kindRaw : 'wea',
        severity: ALERT_SEV_SET.has(sevRaw) ? sevRaw : 'warning',
        title: title || body.slice(0, 80),
        body,
        issuer: cleanLine(stripHidden(raw.issuer, 256), 80) || 'Emergency Alert',
        area,
        targets,
        source: ALERT_SRC_SET.has(srcRaw) ? srcRaw : 'author',
        sourceId: safeId(raw.sourceId, 160),
        active: raw.active !== false,
        pinned: raw.pinned === true,
        showOnLock: raw.showOnLock !== false,
        sound: raw.sound !== false,
        hideFromMe: raw.hideFromMe === true,
        dismissedBy: cleanOwnerList(raw.dismissedBy, MECHANICS_CAPS.alertDismissed, '', { fromTail: true }),
        createdAt: cleanNum(raw.createdAt, 0) || 0,
        day: cleanNum(raw.day, null),
        date: cleanIso(raw.date),
        time: cleanLine(raw.time, 16),
        expiresStoryMin: expSm != null ? Math.round(expSm) : null,
        expiresAt: (expAt != null && expAt > 0) ? Math.round(expAt) : null,
    };
    if (expDm != null) out.expiresDateMin = Math.round(expDm);
    return out;
}

export function normalizeAlerts(raw) {
    if (!Array.isArray(raw)) return [];
    const slice = raw.slice(-MECHANICS_CAPS.alerts * 2);
    const out = [];
    const seen = new Set();
    for (let i = slice.length - 1; i >= 0; i--) {
        const a = normalizeAlert(slice[i]);
        if (!a || seen.has(a.id)) continue;
        seen.add(a.id);
        out.push(a);
        if (out.length >= MECHANICS_CAPS.alerts) break;
    }
    return out.reverse();
}

export function isAlertExpired(alert, { clock = null, now = Date.now() } = {}) {
    if (!isPlain(alert)) return true;
    const expSm = cleanNum(alert.expiresStoryMin, null);
    if (expSm != null) {
        if (expSm < 0) return true;
        const curSm = storyMinutes(clock);
        if (curSm != null && curSm >= expSm) return true;
    }
    const expDm = cleanNum(alert.expiresDateMin, null);
    if (expDm != null) {
        const curDm = clockDateMinutes(clock);
        if (curDm != null && curDm >= expDm) return true;
    }
    const expAt = cleanNum(alert.expiresAt, null);
    const curNow = cleanNum(now, null);
    if (expAt != null && expAt > 0 && curNow != null && curNow >= expAt) return true;
    return false;
}

/** Create and store a zero-token broadcast alert in `m.alerts`. */
export function createAlert(m, raw, { clock = null, now = Date.now(), dedupeBySourceId = false, hasSpoiler = null } = {}) {
    if (!m || typeof m !== 'object' || !isPlain(raw)) return null;
    const ck = clock || m.clock;
    const baseNow = cleanNum(now, Date.now()) ?? Date.now();
    const cm = clockMeta(ck, baseNow);
    const cp = safeCopyDefined(raw);
    if (cp.expiresStoryMin == null && cp.expiresMin != null) {
        const dur = cleanNum(cp.expiresMin, null);
        if (dur != null && dur > 0) {
            const mins = Math.min(525600, Math.max(1, Math.round(dur)));
            if (cm.storyMin != null) {
                cp.expiresStoryMin = cm.storyMin + mins;
            } else {
                const cdm = clockDateMinutes(ck);
                if (cdm != null && cp.expiresDateMin == null) {
                    cp.expiresDateMin = cdm + mins;
                } else if (cp.expiresAt == null && cp.expiresDateMin == null) {
                    cp.expiresAt = baseNow + mins * 60000;
                }
            }
        }
    }
    const alert = normalizeAlert(Object.assign({
        createdAt: cm.at, day: cm.day, date: cm.date, time: cm.time,
    }, cp));
    if (!alert) return null;
    if (typeof hasSpoiler === 'function') {
        const rawSample = `${scalarStr(cp.title)}\n${scalarStr(cp.body)}\n${scalarStr(cp.issuer, 256)}\n${scalarStr(cp.area, 256)}`;
        const normSample = `${alert.title}\n${alert.body}\n${alert.issuer}\n${alert.area}`;
        if (isUnsafeText(m, rawSample, hasSpoiler) || isUnsafeText(m, normSample, hasSpoiler)) return null;
    }
    const list = normalizeAlerts(m.alerts);
    if (dedupeBySourceId && alert.sourceId && list.some(a => a.sourceId === alert.sourceId)) {
        return null;
    }
    const idx = list.findIndex(a => a.id === alert.id);
    if (idx >= 0) list[idx] = alert;
    else list.push(alert);
    m.alerts = list.slice(-MECHANICS_CAPS.alerts);
    return alert;
}

/** Create a broadcast alert from an event's optional `ev.alert` spec (0-token helper for `fireEvent`). */
export function createAlertFromEvent(m, ev, { clock = null, now = Date.now(), targets = null, hasSpoiler = null } = {}) {
    if (!m || !isPlain(ev) || !isPlain(ev.alert)) return null;
    const spec = normalizeEventAlert(ev.alert);
    if (!spec || !spec.enabled) return null;
    const title = spec.title || cleanLine(stripHidden(ev.name, 256), 120);
    if (!title && !spec.body) return null;
    const isPriv = ev.reach === 'private';
    const hasAlertTargets = hasOwn(ev.alert, 'targets') && ev.alert.targets != null
        && (!Array.isArray(ev.alert.targets) || ev.alert.targets.length > 0);
    const hasAlertNet = hasOwn(ev.alert, 'sendToNet') && ev.alert.sendToNet != null
        && (typeof ev.alert.sendToNet !== 'string' || ev.alert.sendToNet.trim().length > 0);
    let rawTargets;
    if (targets != null) {
        if (!Array.isArray(targets)) return null;
        rawTargets = targets;
    } else if (isPriv) {
        if (!Array.isArray(ev.targets)) return null;
        rawTargets = ev.targets;
    } else if (hasAlertTargets) {
        if (!Array.isArray(ev.alert.targets)) return null;
        rawTargets = ev.alert.targets;
    } else {
        rawTargets = [];
    }
    const cleanedTargets = cleanOwnerList(rawTargets, MECHANICS_CAPS.alertTargets);
    if ((isPriv || hasAlertTargets || hasAlertNet || rawTargets.length > 0) && !cleanedTargets.length) return null;
    const eid = safeId(ev.id, 64);
    const runKey = cleanNum(ev.runs, 0) || 0;
    if (typeof hasSpoiler === 'function') {
        const rawSample = `${scalarStr(ev.alert.title || ev.name)}\n${scalarStr(ev.alert.body)}\n${scalarStr(ev.alert.issuer, 256)}\n${scalarStr(ev.alert.area, 256)}`;
        if (isUnsafeText(m, rawSample, hasSpoiler)) return null;
    }
    return createAlert(m, {
        kind: spec.kind,
        severity: spec.severity,
        title,
        body: spec.body,
        issuer: spec.issuer || 'Emergency Alert',
        area: spec.area,
        targets: cleanedTargets,
        source: 'event',
        sourceId: eid ? `ev:${eid}:${runKey}` : '',
        showOnLock: spec.showOnLock,
        pinned: spec.pinned,
        sound: spec.sound,
        expiresMin: spec.expiresMin,
        hideFromMe: spec.hideFromMe || ev.hideFromMe === true,
    }, { clock, now, dedupeBySourceId: !!eid, hasSpoiler });
}

/** Create a broadcast alert from a rule whose `then.action === 'alert'` (0-token helper for `runRule`). */
export function createAlertFromRule(m, rule, { clock = null, now = Date.now(), targets = null, hasSpoiler = null } = {}) {
    if (!m || !isPlain(rule) || !isPlain(rule.then) || rule.then.action !== 'alert') return null;
    const t = rule.then;
    const title = cleanLine(stripHidden(t.alertTitle || rule.name, 1024), 120);
    const body = cleanText(stripHidden(t.text, RAW_SCAN_MAX), 600);
    if (!title && !body) return null;
    const hasSendTo = t.sendTo != null && (!Array.isArray(t.sendTo) || t.sendTo.length > 0);
    const hasSendToNet = t.sendToNet != null && (typeof t.sendToNet !== 'string' || t.sendToNet.trim().length > 0);
    let rawTargets;
    if (targets != null) {
        if (!Array.isArray(targets)) return null;
        rawTargets = targets;
    } else if (t.sendTo != null) {
        if (!Array.isArray(t.sendTo)) return null;
        rawTargets = t.sendTo;
    } else {
        rawTargets = [];
    }
    const cleanedTargets = cleanOwnerList(rawTargets, MECHANICS_CAPS.alertTargets);
    if ((hasSendTo || hasSendToNet || rawTargets.length > 0) && !cleanedTargets.length) return null;
    const rid = safeId(rule.id, 64);
    const runKey = isPlain(rule.state) ? (cleanNum(rule.state.runs, 0) || 0) : 0;
    const issuer = cleanLine(stripHidden(t.alertIssuer, 256), 80) || 'Emergency Alert';
    if (typeof hasSpoiler === 'function') {
        const rawSample = `${scalarStr(t.alertTitle || rule.name)}\n${scalarStr(t.text)}\n${scalarStr(t.alertIssuer, 256)}\n${scalarStr(t.alertArea, 256)}`;
        if (isUnsafeText(m, rawSample, hasSpoiler)) return null;
    }
    return createAlert(m, {
        kind: t.alertKind || 'wea',
        severity: t.alertSeverity || 'warning',
        title,
        body,
        issuer,
        area: t.alertArea || '',
        targets: cleanedTargets,
        source: 'rule',
        sourceId: rid ? `ru:${rid}:${runKey}` : '',
        showOnLock: t.alertShowOnLock !== false,
        pinned: t.alertPinned === true,
        sound: t.alertSound !== false,
        expiresMin: t.alertExpiresMin,
        hideFromMe: rule.hideFromMe === true,
    }, { clock, now, dedupeBySourceId: !!rid, hasSpoiler });
}

/** Dismiss an alert for `ownerId` (no-op when snooping with `leaveTrace: false`). */
export function dismissAlert(m, id, ownerId, {
    snooping = false, leaveTrace = false,
    area = '', clock = null, now = Date.now(), isLocked = false, passLocked = false, hasSpoiler = null,
} = {}) {
    const aid = safeId(id, 64);
    const oid = safeOwnerId(ownerId);
    if (!m || !aid || !oid || !Array.isArray(m.alerts)) return { ok: false, error: 'Alert not found.' };
    const hit = m.alerts.find(a => isPlain(a) && safeId(a.id, 64) === aid && !a.hideFromMe && a.active !== false);
    if (!hit) return { ok: false, error: 'Alert not found.' };
    const vis = activeAlertsFor(m, oid, {
        area, clock, now, isLocked, passLocked, hasSpoiler, includeDismissed: true,
    });
    if (!vis.some(a => a.id === aid)) return { ok: false, error: 'Alert not found.' };
    if (snooping && !leaveTrace) {
        return { ok: true, id: aid, dismissed: false, skipped: true, snooping: true };
    }
    const dis = cleanOwnerList(hit.dismissedBy, MECHANICS_CAPS.alertDismissed, '', { fromTail: true });
    if (dis.includes(oid)) {
        return { ok: true, id: aid, dismissed: false, alreadyDismissed: true };
    }
    dis.push(oid);
    hit.dismissedBy = dis.slice(-MECHANICS_CAPS.alertDismissed);
    return { ok: true, id: aid, dismissed: true };
}

/** Dismiss every currently visible active alert for `ownerId` (no-op when snooping with `leaveTrace: false`). */
export function dismissAllAlerts(m, ownerId, opts = {}) {
    const oid = safeOwnerId(ownerId);
    if (!m || !oid) return { ok: false, error: 'Invalid owner.' };
    const o = isPlain(opts) ? opts : {};
    const vis = activeAlertsFor(m, oid, o);
    if (o.snooping && !o.leaveTrace) {
        return { ok: true, count: 0, skipped: true, snooping: true };
    }
    let count = 0;
    for (const a of vis) {
        const r = dismissAlert(m, a.id, oid, {
            snooping: !!o.snooping,
            leaveTrace: !!o.leaveTrace,
            area: o.area,
            clock: o.clock,
            now: o.now,
            isLocked: !!o.isLocked,
            passLocked: !!o.passLocked,
            hasSpoiler: o.hasSpoiler,
        });
        if (r.ok && r.dismissed) count++;
    }
    return { ok: true, count };
}

/** Deactivate (or remove when `remove: true`) a broadcast alert by ID. */
export function clearAlert(m, id, { remove = false } = {}) {
    const aid = safeId(id, 64);
    if (!m || !aid || !Array.isArray(m.alerts)) return false;
    if (remove) {
        const before = m.alerts.length;
        m.alerts = m.alerts.filter(a => !(isPlain(a) && safeId(a.id, 64) === aid));
        return m.alerts.length < before;
    }
    const hit = m.alerts.find(a => isPlain(a) && safeId(a.id, 64) === aid);
    if (!hit) return false;
    hit.active = false;
    return true;
}

/**
 * Opt-in, idempotent sync of severe Weather advisories (`warning` / `extreme`) into `m.alerts`.
 * Requires `opts.autoWeatherAlerts === true`. Deactivates stale weather alerts for the same
 * `(date, area)` while keeping `active: false` rows for deduplication.
 */
export function syncWeatherAdvisoryAlerts(m, weatherModel, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    if (o.autoWeatherAlerts !== true) {
        return { created: [], deactivated: [], skipped: 'disabled' };
    }
    if (!m || typeof m !== 'object' || !isPlain(weatherModel) || !Array.isArray(weatherModel.advisories)) {
        return { created: [], deactivated: [], skipped: 'none' };
    }
    const allowedSevs = new Set(
        Array.isArray(o.severities) && o.severities.length
            ? o.severities.slice(0, 16).map(x => cleanLine(x, 16).toLowerCase()).filter(x => ALERT_SEV_SET.has(x))
            : ['warning', 'extreme']
    );
    const ck = o.clock || m.clock;
    const now = cleanNum(o.now, Date.now()) ?? Date.now();
    const curSm = storyMinutes(ck);
    const rawArea = scalarStr(o.area, 256).trim()
        || scalarStr(weatherModel.area, 256).trim()
        || scalarStr(weatherModel.location, 256).trim()
        || '';
    const area = cleanLine(stripHidden(rawArea, 256), 80);
    if (area && isBadKey(area)) return { created: [], deactivated: [], skipped: 'invalid_area' };
    const areaKey = escWxKey(area.toLowerCase());
    const rawIssuer = scalarStr(o.issuer, 256);
    const issuer = cleanLine(stripHidden(rawIssuer, 256), 80) || 'Weather Service';
    const ckDay = isPlain(ck) ? cleanNum(ck.day, null) : null;
    const dayFallback = ckDay != null ? `d${Math.round(ckDay)}` : 'day';
    const baseDate = escWxKey(cleanLine(weatherModel.today || (isPlain(ck) && ck.date) || dayFallback, 24) || dayFallback);
    const syncedDates = new Set([baseDate]);
    const seenSourceIds = new Set();
    const created = [];
    for (const adv of weatherModel.advisories.slice(0, MECHANICS_CAPS.alerts * 2)) {
        if (!isPlain(adv)) continue;
        const sev = cleanLine(adv.severity, 16).toLowerCase();
        if (!allowedSevs.has(sev)) continue;
        const advDate = cleanLine(adv.date, 24);
        const date = advDate ? escWxKey(advDate) : baseDate;
        const rawKind = adv.kind || (typeof adv.id === 'string' && adv.id.includes(':') ? adv.id.replace(/:[^:]*$/, '') : adv.cond) || 'storm';
        const advKind = safeId(rawKind, 48) || 'storm';
        const sourceId = `wx:${date}:${areaKey}:${advKind}`.slice(0, 160);
        const rawTitle = scalarStr(adv.title, 1024);
        const rawBody = scalarStr(adv.text || adv.body, RAW_SCAN_MAX);
        const title = cleanLine(stripHidden(rawTitle, 1024), 120);
        const body = cleanText(stripHidden(rawBody, RAW_SCAN_MAX), 600);
        if (!title && !body) continue;
        if (isUnsafeText(m, `${rawTitle}\n${rawBody}\n${rawArea}\n${rawIssuer}`, o.hasSpoiler)
            || isUnsafeText(m, `${title}\n${body}\n${area}\n${issuer}`, o.hasSpoiler)) continue;
        syncedDates.add(date);
        seenSourceIds.add(sourceId);
        const row = createAlert(m, {
            kind: 'storm',
            severity: sev,
            title,
            body,
            issuer,
            area,
            targets: [],
            source: 'weather',
            sourceId,
            showOnLock: true,
            sound: true,
            expiresStoryMin: curSm != null ? curSm + 1440 : null,
            expiresMin: curSm == null ? 1440 : undefined,
        }, { clock: ck, now, dedupeBySourceId: true, hasSpoiler: o.hasSpoiler });
        if (row) created.push(row);
    }
    const deactivated = [];
    if (Array.isArray(m.alerts)) {
        for (const a of m.alerts) {
            if (!isPlain(a) || a.source !== 'weather' || a.active === false) continue;
            const sid = typeof a.sourceId === 'string' ? a.sourceId : '';
            if (!sid || seenSourceIds.has(sid)) continue;
            for (const dt of syncedDates) {
                if (sid.startsWith(`wx:${dt}:${areaKey}:`)) {
                    a.active = false;
                    deactivated.push(a.id);
                    break;
                }
            }
        }
    }
    return { created, deactivated, skipped: '' };
}

/**
 * Read-only list of active broadcast alerts visible to `ownerId`.
 * On `passLocked`, only public (`targets.length === 0`), `showOnLock`, non-spoiler alerts are returned.
 */
export function activeAlertsFor(m, ownerId, {
    area = '', clock = null, now = Date.now(), isLocked = false, passLocked = false,
    hasSpoiler = null, includeDismissed = false,
} = {}) {
    if (!m || !Array.isArray(m.alerts) || !m.alerts.length) return [];
    const hasOwner = hasNonEmptyRaw(ownerId);
    const oid = hasOwner ? safeOwnerId(ownerId) : '';
    if (hasOwner && !oid) return [];
    const ck = clock || m.clock;
    const ownerArea = cleanLine(area, 80)
        || (oid && isPlain(m.cast) && hasOwn(m.cast, oid) && isPlain(m.cast[oid]) ? cleanLine(m.cast[oid].area, 80) : '');
    const out = [];
    for (const raw of m.alerts) {
        const a = normalizeAlert(raw);
        if (!a || !a.active || a.hideFromMe) continue;
        if (isAlertExpired(a, { clock: ck, now })) continue;
        if (a.targets.length > 0 && (!oid || !a.targets.includes(oid))) continue;
        if ((isLocked || passLocked) && !a.showOnLock) continue;
        if (passLocked && a.targets.length > 0) continue;
        if (!isNearArea(a, ownerArea)) continue;
        const dismissed = !!(oid && a.dismissedBy.includes(oid));
        if (dismissed && !includeDismissed) continue;
        const rawSample = isPlain(raw)
            ? `${scalarStr(raw.title)}\n${scalarStr(raw.body)}\n${scalarStr(raw.issuer, 256)}\n${scalarStr(raw.area, 256)}`
            : '';
        if ((rawSample && isUnsafeText(m, rawSample, hasSpoiler))
            || isUnsafeText(m, `${a.title}\n${a.body}\n${a.issuer}\n${a.area}`, hasSpoiler)) continue;
        out.push({
            id: a.id,
            kind: a.kind,
            severity: a.severity,
            title: a.title,
            body: a.body,
            issuer: a.issuer,
            area: a.area,
            isTargeted: a.targets.length > 0,
            source: a.source,
            pinned: a.pinned,
            showOnLock: a.showOnLock,
            sound: a.sound,
            dismissed,
            createdAt: a.createdAt,
            day: a.day,
            date: a.date,
            time: a.time,
            expiresStoryMin: a.expiresStoryMin,
            expiresAt: a.expiresAt,
        });
    }
    out.sort((x, y) => ((y.pinned ? 1 : 0) - (x.pinned ? 1 : 0))
        || ((SEVERITY_RANK[y.severity] || 0) - (SEVERITY_RANK[x.severity] || 0))
        || ((y.createdAt || 0) - (x.createdAt || 0)));
    return out;
}

/** Handle `d.phx === 'alert'` messages from the pop-out phone. */
export function handleAlertMessage(host, d, pov, ctx = {}) {
    const m = hostMem(host);
    const oid = safeOwnerId(pov);
    const op = isPlain(d) ? cleanLine(d.op, 24) : '';
    const state = host && host.state;
    const snooping = !!(state && state.pop && state.pop.snooping === true);
    const snoop = getSnoopSession(state, oid);
    const leaveTrace = !!(snoop && snoop.leaveTrace === true);
    const hasSpoiler = ctx && typeof ctx.hasSpoiler === 'function' ? ctx.hasSpoiler : null;
    const area = (ctx && typeof ctx.area === 'string') ? ctx.area : '';
    const now = cleanNum(ctx && ctx.now, Date.now()) ?? Date.now();
    const dev = (m && oid) ? deviceFor(host, m, oid) : null;
    const derivedLocked = !!(m && oid && (
        (host && typeof host.shellHost === 'function')
            ? isPopLockedWith(host.shellHost(), oid)
            : (snoop ? snoop.unlockedDevice !== true : (deviceFxTokens(dev).includes('LOCK') || hasTargetLockOverlay(m, oid)))
    ));
    const isLocked = (ctx && typeof ctx.isLocked === 'boolean') ? ctx.isLocked : derivedLocked;
    const passLocked = (ctx && typeof ctx.passLocked === 'boolean') ? ctx.passLocked : !!(isLocked && dev && dev.passcode);
    const effSpoiler = (passLocked && ctx && typeof ctx.hasPublicSpoiler === 'function') ? ctx.hasPublicSpoiler : hasSpoiler;
    const scopeOpts = { area, clock: m && m.clock, now, isLocked, passLocked, hasSpoiler: effSpoiler };
    const reply = (res, { refresh = false } = {}) => {
        const alerts = m && oid ? activeAlertsFor(m, oid, scopeOpts) : [];
        const payload = Object.assign({ op }, res, { alerts });
        postReply(host, ctx, { phxAlert: payload });
        if (refresh) hostRefresh(host);
        return payload;
    };
    if (!m || !oid || !isPlain(d)) return reply({ ok: false, error: 'No active phone.' });

    if (op === 'dismiss' || op === 'ack') {
        const id = safeId(d.id, 64);
        const r = dismissAlert(m, id, oid, Object.assign({ snooping, leaveTrace }, scopeOpts));
        if (!r.ok) return reply(r);
        if (r.dismissed) {
            if (leaveTrace && snoop) {
                recordSnoopLog(m, { targetId: oid, viewerId: safeOwnerId(snoop.viewerId), kind: 'alert_dismiss', detail: 'Dismissed broadcast alert', caughtRisk: 'medium' }, { clock: m.clock, now });
            } else if (!snooping) {
                recordAct(m, { what: 'alert', who: oid, app: 'alerts', target: id, op, at: now });
            }
            hostSave(host);
        }
        return reply(r, { refresh: d.refresh === true && !!r.dismissed });
    }
    if (op === 'dismissAll') {
        const r = dismissAllAlerts(m, oid, Object.assign({ snooping, leaveTrace }, scopeOpts));
        if (r.ok && r.count > 0) {
            if (leaveTrace && snoop) {
                recordSnoopLog(m, { targetId: oid, viewerId: safeOwnerId(snoop.viewerId), kind: 'alert_dismiss', detail: `Dismissed ${r.count} broadcast alert(s)`, caughtRisk: 'medium' }, { clock: m.clock, now });
            } else if (!snooping) {
                recordAct(m, { what: 'alert', who: oid, app: 'alerts', op: 'dismissAll', at: now });
            }
            hostSave(host);
        }
        return reply(r, { refresh: d.refresh === true && r.count > 0 });
    }
    return reply({ ok: false, error: 'Unknown alert operation.' });
}

/* ================================================================== 4. In-World Clue / Evidence Collection */

export function normalizeEvidenceClue(raw) {
    if (!isPlain(raw)) return null;
    const scope = raw.scope === 'author' ? 'author' : 'pov';
    const ownerId = scope === 'author' ? '' : safeOwnerId(raw.ownerId);
    if (scope === 'pov' && !ownerId) return null;
    const title = cleanLine(stripHidden(raw.title, 1024), 140);
    const snippet = cleanText(stripHidden(raw.snippet || raw.text, RAW_SCAN_MAX), 500);
    const note = cleanText(stripHidden(raw.note, RAW_SCAN_MAX), 600);
    const img = cleanSafeImgRef(raw.img, 160);
    const url = cleanSafeUrl(typeof raw.url === 'string' ? stripHidden(raw.url, 1024) : '', 240);
    if (!title && !snippet && !note && !img && !url) return null;
    const arcId = safeId(raw.arcId, 64);
    const stRaw = cleanLine(raw.status, 16).toLowerCase();
    const status = CLUE_STATUS_SET.has(stRaw) ? stRaw : (arcId ? 'linked' : 'open');
    const kind = cleanLine(stripHidden(raw.kind, 256), 32) || 'item';
    return {
        id: safeId(raw.id, 64) || makeUid('cl'),
        ownerId,
        scope,
        arcId,
        kind,
        refId: safeId(stripHidden(raw.refId, 256), 120),
        title: title || (snippet || note || 'Clue').slice(0, 80),
        snippet,
        note,
        source: cleanLine(stripHidden(raw.source || raw.kind || 'manual', 256), 60) || 'manual',
        img,
        url,
        tags: cleanTagList(raw.tags),
        status,
        hideFromMe: raw.hideFromMe === true,
        createdAt: cleanNum(raw.createdAt, 0) || 0,
        day: cleanNum(raw.day, null),
        date: cleanIso(raw.date),
        time: cleanLine(raw.time, 16),
    };
}

export function normalizeClues(raw) {
    if (!Array.isArray(raw)) return [];
    const slice = raw.slice(-MECHANICS_CAPS.clues * 2);
    const out = [];
    const seen = new Set();
    for (let i = slice.length - 1; i >= 0; i--) {
        const c = normalizeEvidenceClue(slice[i]);
        if (!c || seen.has(c.id)) continue;
        seen.add(c.id);
        out.push(c);
        if (out.length >= MECHANICS_CAPS.clues) break;
    }
    return out.reverse();
}

/** Resolve a non-spoiler display label for `arcId` (never reads or exposes `q.premise`). */
export function resolveSafeArcLabel(m, arcId, { hasSpoiler = null, allowAuthor = false, shareArcs = null } = {}) {
    const aid = safeId(arcId, 64);
    if (!m || !aid) return '';
    if (isUnsafeText(m, aid, hasSpoiler) || isUnsafeText(m, aid.replace(/[_-]+/g, ' '), hasSpoiler)) return '';
    const q = Array.isArray(m.quests) ? m.quests.find(x => isPlain(x) && safeId(x.id, 64) === aid) : null;
    if (!q) return '';
    if (q.hideFromMe === true && allowAuthor !== true) return '';
    const isResolved = typeof q.status === 'string' && RESOLVED_ARC_STATUSES.has(q.status);
    const fallback = isResolved ? 'Resolved arc' : 'Active arc';
    const rawLock = scalarStr(q.lockLabel, 256);
    const lockLabel = cleanLine(stripHidden(rawLock, 256), 90);
    if (q.locked && !lockLabel && allowAuthor !== true) return fallback;
    const arcs = Array.isArray(shareArcs) ? shareArcs : buildShareArcs(m, { hasSpoiler });
    const hit = arcs.find(a => a && a.id === aid);
    if (hit && hit.label && !isUnsafeText(m, hit.label, hasSpoiler)) return hit.label;
    if (lockLabel && !isUnsafeText(m, rawLock, hasSpoiler) && !isUnsafeText(m, lockLabel, hasSpoiler)) return lockLabel;
    return fallback;
}

const cloneClue = c => Object.assign({}, c, { tags: Array.isArray(c.tags) ? c.tags.slice() : [] });

const clueSampleText = c => [
    c.title, c.snippet, c.note, c.url, c.source, c.kind, c.refId, c.img, (c.tags || []).join(' '),
].join('\n');

const rawClueSampleText = raw => {
    if (!isPlain(raw)) return '';
    return [
        scalarStr(raw.title, 1024),
        scalarStr(raw.snippet || raw.text, RAW_SCAN_MAX),
        scalarStr(raw.note, RAW_SCAN_MAX),
        scalarStr(raw.url, 1024),
        scalarStr(raw.source, 256),
        scalarStr(raw.kind, 256),
        scalarStr(raw.refId, 256),
        scalarStr(raw.img, 512),
        rawTagsSample(raw.tags),
    ].join('\n');
};

function attachToArc(m, clue, pinArcClue = null) {
    if (clue.hideFromMe === true) return { ok: true, skipped: true, row: null, id: '', duplicate: false };
    if (!clue.arcId || !m || !Array.isArray(m.quests)) return { ok: false, reason: 'missing', row: null, id: '' };
    const q = m.quests.find(x => isPlain(x) && safeId(x.id, 64) === clue.arcId) || null;
    if (!q && typeof pinArcClue !== 'function') return { ok: false, reason: 'missing', row: null, id: '' };
    const payload = {
        id: clue.id,
        title: clue.title,
        text: clue.snippet || clue.note || clue.title,
        source: clue.source || clue.kind,
        appId: clue.kind,
        refId: clue.refId,
        pinnedBy: clue.ownerId,
        knowers: (clue.scope === 'pov' && clue.ownerId) ? [clue.ownerId] : ['__none__'],
        day: clue.day,
    };
    const key = normalizeClueText(payload.text || payload.title);
    const hasExistingDup = !!(q && Array.isArray(q.clues) && q.clues.some(x => x && typeof x === 'object' && (
        (payload.refId && x.refId && x.refId === payload.refId && x.appId === payload.appId)
        || (key && normalizeClueText(scalarStr(x.text, 1024) || scalarStr(x.title, 256)) === key)
    )));
    const row = typeof pinArcClue === 'function' ? pinArcClue(clue.arcId, payload) : addArcClue(q, payload);
    if (row && typeof row === 'object') {
        return { ok: true, row, id: safeId(row.id, 64), duplicate: false };
    }
    if (hasExistingDup) {
        return { ok: true, row: null, id: '', duplicate: true };
    }
    return { ok: false, reason: q ? 'rejected' : 'missing', row: null, id: '' };
}

/** Add a clue to `m.clues` (and optionally link it into `m.quests[].clues` via `ARCS.addArcClue`). */
export function addClue(m, raw, {
    clock = null, now = Date.now(), hasSpoiler = null, canSeeImg = null,
    strictImg = false, linkToArc = true, requireVisibleArc = false, pinArcClue = null,
} = {}) {
    if (!m || typeof m !== 'object' || !isPlain(raw)) return { ok: false, error: 'Invalid clue.' };
    const hasRawImg = hasNonEmptyRaw(raw.img);
    if (strictImg && hasRawImg && (!cleanSafeImgRef(raw.img, 160) || typeof canSeeImg !== 'function')) {
        return { ok: false, error: 'That image cannot be attached as a clue.' };
    }
    const hasRawArc = hasNonEmptyRaw(raw.arcId);
    if (requireVisibleArc && hasRawArc && !safeId(raw.arcId, 64)) {
        return { ok: false, error: 'Plot arc not found.' };
    }
    const baseNow = cleanNum(now, Date.now()) ?? Date.now();
    const cm = clockMeta(clock || m.clock, baseNow);
    const cp = safeCopyDefined(raw);
    const clue = normalizeEvidenceClue(Object.assign({
        createdAt: cm.at, day: cm.day, date: cm.date, time: cm.time,
    }, cp));
    if (!clue) return { ok: false, error: 'Clue needs a title, snippet, note, image, or link.' };
    const effSpoiler = clue.scope === 'pov' ? hasSpoiler : null;
    if (isUnsafeText(m, rawClueSampleText(raw), effSpoiler) || isUnsafeText(m, clueSampleText(clue), effSpoiler)) {
        return { ok: false, error: 'Clue contains restricted or spoiler content.' };
    }
    if (strictImg && hasRawImg) {
        if (!clue.img || typeof canSeeImg !== 'function' || !canSeeImg(clue.img, clue.ownerId)) {
            return { ok: false, error: 'That image cannot be attached as a clue.' };
        }
    } else if (clue.img && typeof canSeeImg === 'function' && !canSeeImg(clue.img, clue.ownerId)) {
        clue.img = '';
        const hadOther = !!(cleanLine(stripHidden(raw.title, 1024), 140) || clue.snippet || clue.note || clue.url);
        if (!hadOther) return { ok: false, error: 'Clue needs a title, snippet, note, image, or link.' };
    }
    if (clue.arcId && requireVisibleArc) {
        const q = Array.isArray(m.quests) ? m.quests.find(x => isPlain(x) && safeId(x.id, 64) === clue.arcId) : null;
        if (!q || q.hideFromMe === true) return { ok: false, error: 'Plot arc not found.' };
        const arcs = buildShareArcs(m, { hasSpoiler });
        if (!arcs.some(a => a && a.id === clue.arcId)) return { ok: false, error: 'Plot arc not found.' };
    }
    const list = normalizeClues(m.clues);
    if (clue.refId) {
        const dup = list.find(x => x.scope === clue.scope && x.ownerId === clue.ownerId
            && x.hideFromMe === clue.hideFromMe && x.arcId === clue.arcId
            && x.kind === clue.kind && x.refId === clue.refId);
        if (dup) return { ok: true, clue: cloneClue(dup), duplicate: true };
    }
    const existingById = list.find(x => x.id === clue.id);
    if (existingById) {
        if (existingById.scope === clue.scope && existingById.ownerId === clue.ownerId
            && existingById.hideFromMe === clue.hideFromMe) {
            return { ok: true, clue: cloneClue(existingById), duplicate: true };
        }
        return { ok: false, error: 'Clue ID already exists.' };
    }
    let evictIdx = -1;
    if (list.length >= MECHANICS_CAPS.clues) {
        // Evict only within the same (scope, ownerId, hideFromMe) bucket so one POV cannot wipe others.
        evictIdx = list.findIndex(x => x.scope === clue.scope && x.ownerId === clue.ownerId && x.hideFromMe === clue.hideFromMe);
        if (evictIdx < 0) return { ok: false, error: 'Clue limit reached.' };
    }
    if (clue.arcId && linkToArc) {
        if (!Array.isArray(m.quests)) return { ok: false, error: 'Plot arc not found.' };
        const q = m.quests.find(x => isPlain(x) && safeId(x.id, 64) === clue.arcId) || null;
        if (clue.hideFromMe) {
            if (!q) return { ok: false, error: 'Plot arc not found.' };
        } else {
            if (!q && typeof pinArcClue !== 'function') return { ok: false, error: 'Plot arc not found.' };
            const att = attachToArc(m, clue, pinArcClue);
            if (!att.ok) {
                return { ok: false, error: att.reason === 'missing' ? 'Plot arc not found.' : 'Could not link clue to plot arc.' };
            }
            if (att.id && !list.some(x => x.id === att.id)) clue.id = att.id;
        }
        if (clue.status === 'open') clue.status = 'linked';
    }
    if (evictIdx >= 0) list.splice(evictIdx, 1);
    list.push(clue);
    m.clues = list;
    return { ok: true, clue: cloneClue(clue), duplicate: false };
}

function findClueFor(m, id, { ownerId = '', asAuthor = false } = {}) {
    const cid = safeId(id, 64);
    if (!m || !cid || !Array.isArray(m.clues)) return null;
    const hasOwner = hasNonEmptyRaw(ownerId);
    const oid = hasOwner ? safeOwnerId(ownerId) : '';
    if (hasOwner && !oid) return null;
    const idx = m.clues.findIndex(c => {
        if (!isPlain(c) || safeId(c.id, 64) !== cid) return false;
        if (asAuthor) return true;
        return c.scope !== 'author' && !c.hideFromMe && !!oid && safeOwnerId(c.ownerId) === oid;
    });
    return idx >= 0 ? { idx, clue: m.clues[idx] } : null;
}

export function updateClue(m, id, patch, { ownerId = '', asAuthor = false, hasSpoiler = null } = {}) {
    const hit = findClueFor(m, id, { ownerId, asAuthor });
    if (!hit || !isPlain(patch)) return { ok: false, error: 'Clue not found.' };
    const cur = normalizeEvidenceClue(hit.clue);
    if (!cur) return { ok: false, error: 'Clue not found.' };
    const wasHidden = cur.hideFromMe;
    const rawParts = [];
    if (hasOwn(patch, 'title') && patch.title !== undefined) {
        rawParts.push(scalarStr(patch.title, 1024));
        cur.title = cleanLine(stripHidden(patch.title, 1024), 140) || cur.title;
    }
    if (hasOwn(patch, 'note') && patch.note !== undefined) {
        rawParts.push(scalarStr(patch.note, RAW_SCAN_MAX));
        cur.note = cleanText(stripHidden(patch.note, RAW_SCAN_MAX), 600);
    }
    if (hasOwn(patch, 'tags') && patch.tags !== undefined) {
        rawParts.push(rawTagsSample(patch.tags));
        cur.tags = cleanTagList(patch.tags);
    }
    if (hasOwn(patch, 'status') && patch.status !== undefined) {
        const st = cleanLine(patch.status, 16).toLowerCase();
        if (CLUE_STATUS_SET.has(st)) cur.status = st;
    }
    if (asAuthor && hasOwn(patch, 'hideFromMe') && patch.hideFromMe !== undefined) {
        cur.hideFromMe = patch.hideFromMe === true;
    }
    const effSpoiler = cur.scope === 'pov' ? hasSpoiler : null;
    if ((rawParts.length && isUnsafeText(m, rawParts.join('\n'), effSpoiler))
        || isUnsafeText(m, clueSampleText(cur), effSpoiler)) {
        return { ok: false, error: 'Clue contains restricted or spoiler content.' };
    }
    if (!wasHidden && cur.hideFromMe && cur.arcId && Array.isArray(m.quests)) {
        const q = m.quests.find(x => isPlain(x) && safeId(x.id, 64) === cur.arcId);
        if (q) removeArcClue(q, cur.id);
    } else if (wasHidden && !cur.hideFromMe && cur.arcId && Array.isArray(m.quests)) {
        attachToArc(m, cur);
    }
    m.clues[hit.idx] = cur;
    return { ok: true, clue: cloneClue(cur) };
}

export function linkClueToArc(m, id, arcId, { ownerId = '', asAuthor = false, hasSpoiler = null, pinArcClue = null } = {}) {
    const hit = findClueFor(m, id, { ownerId, asAuthor });
    const aid = safeId(arcId, 64);
    if (!hit) return { ok: false, error: 'Clue not found.' };
    if (!aid) return { ok: false, error: 'Pick a plot arc.' };
    const cur = normalizeEvidenceClue(hit.clue);
    if (!cur) return { ok: false, error: 'Clue not found.' };
    const effSpoiler = cur.scope === 'pov' ? hasSpoiler : null;
    if (isUnsafeText(m, rawClueSampleText(hit.clue), effSpoiler) || isUnsafeText(m, clueSampleText(cur), effSpoiler)) {
        return { ok: false, error: 'Clue contains restricted or spoiler content.' };
    }
    const targetQ = Array.isArray(m.quests) ? m.quests.find(q => isPlain(q) && safeId(q.id, 64) === aid) : null;
    if (!asAuthor) {
        if (!targetQ || targetQ.hideFromMe === true) return { ok: false, error: 'Plot arc not found.' };
        const arcs = buildShareArcs(m, { hasSpoiler });
        if (!arcs.some(a => a && a.id === aid)) return { ok: false, error: 'Plot arc not found.' };
    } else if (!targetQ) {
        return { ok: false, error: 'Plot arc not found.' };
    }
    const prevArcId = cur.arcId;
    const prevId = cur.id;
    const next = Object.assign({}, cur, { arcId: aid });
    if (!next.hideFromMe) {
        const att = attachToArc(m, next, pinArcClue);
        if (!att.ok) {
            return { ok: false, error: att.reason === 'missing' ? 'Plot arc not found.' : 'Could not link clue to plot arc.' };
        }
        if (att.id && att.id !== prevId && !m.clues.some((x, i) => i !== hit.idx && isPlain(x) && safeId(x.id, 64) === att.id)) {
            next.id = att.id;
        }
    }
    if (prevArcId && prevArcId !== aid && Array.isArray(m.quests)) {
        const prevQ = m.quests.find(q => isPlain(q) && safeId(q.id, 64) === prevArcId);
        if (prevQ) removeArcClue(prevQ, prevId);
    }
    if (next.status === 'open') next.status = 'linked';
    m.clues[hit.idx] = next;
    return { ok: true, clue: cloneClue(next) };
}

export function unlinkClueFromArc(m, id, { ownerId = '', asAuthor = false } = {}) {
    const hit = findClueFor(m, id, { ownerId, asAuthor });
    if (!hit) return { ok: false, error: 'Clue not found.' };
    const cur = normalizeEvidenceClue(hit.clue);
    if (!cur) return { ok: false, error: 'Clue not found.' };
    if (cur.arcId && Array.isArray(m.quests)) {
        const q = m.quests.find(x => isPlain(x) && safeId(x.id, 64) === cur.arcId);
        if (q) removeArcClue(q, cur.id);
    }
    cur.arcId = '';
    if (cur.status === 'linked') cur.status = 'open';
    m.clues[hit.idx] = cur;
    return { ok: true, clue: cloneClue(cur) };
}

export function toggleClueSolved(m, id, { ownerId = '', asAuthor = false, on = undefined } = {}) {
    const hit = findClueFor(m, id, { ownerId, asAuthor });
    if (!hit) return { ok: false, error: 'Clue not found.' };
    const cur = normalizeEvidenceClue(hit.clue);
    if (!cur) return { ok: false, error: 'Clue not found.' };
    const solved = typeof on === 'boolean' ? on : cur.status !== 'resolved';
    cur.status = solved ? 'resolved' : (cur.arcId ? 'linked' : 'open');
    m.clues[hit.idx] = cur;
    return { ok: true, clue: cloneClue(cur) };
}

export function removeClue(m, id, { ownerId = '', asAuthor = false, unlinkArc = false } = {}) {
    const hit = findClueFor(m, id, { ownerId, asAuthor });
    if (!hit) return false;
    const [removed] = m.clues.splice(hit.idx, 1);
    const remArcId = removed ? safeId(removed.arcId, 64) : '';
    const remId = removed ? safeId(removed.id, 64) : '';
    if (unlinkArc && remArcId && remId && Array.isArray(m.quests)) {
        const q = m.quests.find(x => isPlain(x) && safeId(x.id, 64) === remArcId);
        if (q) removeArcClue(q, remId);
    }
    return true;
}

/** Read-only projection of clues for a POV case folder or Studio tray. Never exposes hidden arc `premise`. */
export function cluesFor(m, ownerId = '', {
    includeAuthor = false, includeHidden = false, canSeeImg = null, hasSpoiler = null, snooping = false,
} = {}) {
    if (!m || !Array.isArray(m.clues) || !m.clues.length) return [];
    const hasOwner = hasNonEmptyRaw(ownerId);
    const oid = hasOwner ? safeOwnerId(ownerId) : '';
    if (hasOwner && !oid) return [];
    const allowAuthor = includeAuthor === true && !snooping;
    const allowHidden = allowAuthor && includeHidden === true;
    if (!allowAuthor && !oid) return [];
    let cachedShareArcs = null;
    const arcLabelCache = new Map();
    const out = [];
    for (const raw of m.clues) {
        const c = normalizeEvidenceClue(raw);
        if (!c) continue;
        if (c.hideFromMe && !allowHidden) continue;
        if (c.scope === 'author') {
            if (!allowAuthor) continue;
        } else if (oid && c.ownerId !== oid) {
            continue;
        }
        const effSpoiler = c.scope === 'author' ? null : hasSpoiler;
        if (isUnsafeText(m, rawClueSampleText(raw), effSpoiler) || isUnsafeText(m, clueSampleText(c), effSpoiler)) continue;
        const viewOwner = c.ownerId || oid;
        const img = (c.img && (typeof canSeeImg !== 'function' || canSeeImg(c.img, viewOwner))) ? c.img : '';
        let arcLabel = '';
        if (c.arcId) {
            if (arcLabelCache.has(c.arcId)) {
                arcLabel = arcLabelCache.get(c.arcId);
            } else {
                if (!cachedShareArcs) cachedShareArcs = buildShareArcs(m, { hasSpoiler });
                arcLabel = resolveSafeArcLabel(m, c.arcId, { hasSpoiler, allowAuthor: allowHidden, shareArcs: cachedShareArcs });
                arcLabelCache.set(c.arcId, arcLabel);
            }
        }
        const row = {
            id: c.id,
            ownerId: c.ownerId,
            scope: c.scope,
            arcId: arcLabel ? c.arcId : '',
            arcLabel,
            kind: c.kind,
            refId: c.refId,
            title: c.title,
            snippet: c.snippet,
            note: c.note,
            source: c.source,
            img,
            url: c.url,
            tags: c.tags.slice(),
            status: c.status,
            createdAt: c.createdAt,
            day: c.day,
            date: c.date,
            time: c.time,
        };
        if (allowAuthor) row.hideFromMe = c.hideFromMe;
        out.push(row);
    }
    return out;
}

/** Handle `d.phx === 'clue'` messages from the pop-out phone. */
export function handleClueMessage(host, d, pov, ctx = {}) {
    const m = hostMem(host);
    const oid = safeOwnerId(pov);
    const op = isPlain(d) ? cleanLine(d.op, 24) : '';
    const state = host && host.state;
    const snooping = !!(state && state.pop && state.pop.snooping === true);
    const snoop = getSnoopSession(state, oid);
    const hasSpoiler = ctx && typeof ctx.hasSpoiler === 'function' ? ctx.hasSpoiler : null;
    const canSeeImg = ctx && typeof ctx.canSeeImg === 'function' ? ctx.canSeeImg : null;
    const pinArcClue = host && typeof host.pinArcClue === 'function' ? host.pinArcClue : null;
    const now = cleanNum(ctx && ctx.now, Date.now()) ?? Date.now();
    const reply = (res, { refresh = false } = {}) => {
        const dev = (m && oid && snooping) ? deviceFor(host, m, oid) : null;
        const cluesLocked = snooping && (
            (snoop && snoop.unlockedDevice !== true)
            || isAppLockedForSnoop(m, state, oid, 'clues', { device: dev })
            || isAppLockedForSnoop(m, state, oid, 'phxclues', { device: dev })
        );
        const clues = (m && oid && !cluesLocked)
            ? cluesFor(m, oid, { includeAuthor: false, canSeeImg, hasSpoiler, snooping })
            : [];
        const payload = Object.assign({ op }, res, { clues });
        postReply(host, ctx, { phxClue: payload });
        if (refresh) hostRefresh(host);
        return payload;
    };
    if (!m || !oid || !isPlain(d)) return reply({ ok: false, error: 'No active phone.' });

    if (op === 'add') {
        const src = isPlain(d.clue) ? d.clue : d;
        let targetOwner = oid;
        let effSpoiler = hasSpoiler;
        let effCanSeeImg = canSeeImg;
        if (snooping) {
            if (!snoop || d.confirmed !== true) {
                return reply({ ok: false, error: 'Clues are read-only while snooping.' });
            }
            if (snoop.unlockedDevice !== true) {
                return reply({ ok: false, error: 'Unlock the phone first.' });
            }
            targetOwner = safeOwnerId(snoop.viewerId);
            if (ctx && typeof ctx.hasViewerSpoiler === 'function') {
                effSpoiler = t => ctx.hasViewerSpoiler(targetOwner, t);
            } else if (!effSpoiler) {
                effSpoiler = defaultViewerSpoiler(host, m, targetOwner);
            }
            const targetChar = (isPlain(m.cast) && hasOwn(m.cast, oid) && isPlain(m.cast[oid])) ? m.cast[oid] : null;
            if (targetChar && leaksPrivateBio(targetChar, rawClueSampleText(src))) {
                return reply({ ok: false, error: 'Clue cannot copy a character\'s private bio.' });
            }
            effCanSeeImg = canSeeImg
                ? (ref, vid) => {
                    if (!canSeeImg(ref, vid || targetOwner) || !canSeeImg(ref, oid)) return false;
                    const tSt = getOwnerAppState(m, oid);
                    const hiddenList = (tSt && isPlain(tSt.photos) && Array.isArray(tSt.photos.hidden)) ? tSt.photos.hidden : [];
                    const delList = (tSt && isPlain(tSt.photos) && Array.isArray(tSt.photos.deleted)) ? tSt.photos.deleted : [];
                    if (hiddenList.includes(ref) && snoop.unlockedHidden !== true) return false;
                    if (delList.some(p => (typeof p === 'string' ? p : (isPlain(p) ? p.id : '')) === ref) && snoop.allowDeleted !== true) return false;
                    return true;
                }
                : null;
        }
        const r = addClue(m, {
            ownerId: targetOwner,
            scope: 'pov',
            arcId: src.arcId,
            kind: src.kind,
            refId: src.refId,
            title: src.title,
            snippet: src.snippet || src.text,
            note: src.note,
            source: src.source,
            img: src.img,
            url: src.url,
            tags: src.tags,
        }, {
            clock: m.clock,
            now,
            hasSpoiler: effSpoiler,
            canSeeImg: effCanSeeImg,
            strictImg: hasNonEmptyRaw(src.img),
            requireVisibleArc: hasNonEmptyRaw(src.arcId),
            pinArcClue,
        });
        if (!r.ok) return reply(r);
        if (!r.duplicate) {
            if (snooping && snoop && snoop.leaveTrace === true) {
                recordSnoopLog(m, { targetId: oid, viewerId: targetOwner, kind: 'discovery', detail: 'Saved a clue', caughtRisk: 'medium' }, { clock: m.clock, now });
            } else if (!snooping) {
                recordAct(m, { what: 'clue', who: targetOwner, app: 'clues', target: r.clue.id, op: 'add', at: now });
            }
            hostSave(host);
        }
        return reply({ ok: true, id: r.clue.id, duplicate: !!r.duplicate }, { refresh: d.refresh === true && !r.duplicate });
    }
    if (snooping) return reply({ ok: false, error: 'Clues are read-only while snooping.' });

    const id = safeId(d.id, 64);
    if (op === 'updateNote') {
        if (!hasOwn(d, 'note') || d.note === undefined) {
            return reply({ ok: false, error: 'Missing note.' });
        }
        const r = updateClue(m, id, { note: d.note }, { ownerId: oid, hasSpoiler });
        if (!r.ok) return reply(r);
        hostSave(host);
        return reply({ ok: true, id }, { refresh: d.refresh === true });
    }
    if (op === 'tag') {
        const hit = findClueFor(m, id, { ownerId: oid });
        if (!hit) return reply({ ok: false, error: 'Clue not found.' });
        let nextTags;
        if (Array.isArray(d.tags)) {
            nextTags = d.tags;
        } else {
            if (!isScalar(d.tag)) return reply({ ok: false, error: 'Missing tag.' });
            const rawTag = scalarStr(d.tag, 256);
            const tag = cleanLine(stripHidden(rawTag, 256).replace(/^#+/, ''), 32);
            if (!tag) return reply({ ok: false, error: 'Missing tag.' });
            if (isBadKey(tag)) return reply({ ok: false, error: 'Invalid tag.' });
            if (isUnsafeText(m, rawTag, hasSpoiler)) {
                return reply({ ok: false, error: 'Clue contains restricted or spoiler content.' });
            }
            const tagLow = tag.toLowerCase();
            const cur = Array.isArray(hit.clue.tags) ? hit.clue.tags.slice(0, 64).filter(isScalar).map(String) : [];
            const exists = cur.some(t => t.toLowerCase() === tagLow);
            const add = typeof d.on === 'boolean' ? d.on : !exists;
            nextTags = add ? [...cur, tag] : cur.filter(t => t.toLowerCase() !== tagLow);
        }
        const r = updateClue(m, id, { tags: nextTags }, { ownerId: oid, hasSpoiler });
        if (!r.ok) return reply(r);
        hostSave(host);
        return reply({ ok: true, id, tags: r.clue.tags }, { refresh: d.refresh === true });
    }
    if (op === 'linkArc') {
        const r = linkClueToArc(m, id, d.arcId, { ownerId: oid, hasSpoiler, pinArcClue });
        if (!r.ok) return reply(r);
        hostSave(host);
        return reply({ ok: true, id: r.clue.id, arcId: r.clue.arcId }, { refresh: d.refresh === true });
    }
    if (op === 'unlinkArc') {
        const r = unlinkClueFromArc(m, id, { ownerId: oid });
        if (!r.ok) return reply(r);
        hostSave(host);
        return reply({ ok: true, id }, { refresh: d.refresh === true });
    }
    if (op === 'toggleSolved') {
        const r = toggleClueSolved(m, id, { ownerId: oid, on: typeof d.on === 'boolean' ? d.on : undefined });
        if (!r.ok) return reply(r);
        hostSave(host);
        return reply({ ok: true, id, status: r.clue.status }, { refresh: d.refresh === true });
    }
    if (op === 'remove') {
        if (!removeClue(m, id, { ownerId: oid, unlinkArc: d.unlinkArc === true })) {
            return reply({ ok: false, error: 'Clue not found.' });
        }
        hostSave(host);
        return reply({ ok: true, id }, { refresh: d.refresh === true });
    }
    return reply({ ok: false, error: 'Unknown clue operation.' });
}

/** Unified dispatcher for `snoop`, `burner`, `alert`, and `clue` messages. */
export function handleMechanicsMessage(host, d, pov, ctx = {}) {
    if (!isPlain(d)) return { ok: false, error: 'Invalid message.' };
    if (d.phx === 'snoop') return handleSnoopMessage(host, d, pov, ctx);
    if (d.phx === 'burner') return handleBurnerMessage(host, d, pov, ctx);
    if (d.phx === 'alert') return handleAlertMessage(host, d, pov, ctx);
    if (d.phx === 'clue') return handleClueMessage(host, d, pov, ctx);
    return { ok: false, error: 'Unknown mechanics message.' };
}

/* ================================================================== Memory Lifecycle Helpers */

/** Idempotently normalize `m.burners`, `m.alerts`, `m.clues`, and `m.snoopLog` in place. */
export function normalizeMechanics(m) {
    if (!m || typeof m !== 'object') return m;
    m.burners = normalizeBurners(m.burners);
    m.alerts = normalizeAlerts(m.alerts);
    m.clues = normalizeClues(m.clues);
    m.snoopLog = normalizeSnoopLog(m.snoopLog);
    return m;
}

/** Rewrite a renamed or merged character ID across all mechanics arrays. */
export function rewriteMechanicsCharId(m, oldId, newId) {
    if (!m || typeof m !== 'object' || isBadKey(oldId) || isBadKey(newId) || oldId === newId) return;
    const oId = safeOwnerId(oldId);
    const nId = safeOwnerId(newId);
    if (!oId || !nId || oId === nId) return;
    const sw = x => (x === oldId || x === oId || safeOwnerId(x) === oId ? nId : x);
    if (Array.isArray(m.burners)) {
        m.burners = normalizeBurners(m.burners.map(raw => {
            if (!isPlain(raw)) return null;
            const b = safeCopy(raw);
            if (b.ownerId) b.ownerId = sw(b.ownerId);
            const ownNorm = safeOwnerId(b.ownerId);
            if (b.linkedMysteryId) {
                const lm = sw(b.linkedMysteryId);
                b.linkedMysteryId = (lm === b.ownerId || (ownNorm && safeOwnerId(lm) === ownNorm)) ? '' : lm;
            }
            if (Array.isArray(b.knowers)) {
                b.knowers = b.knowers.map(sw).filter(x => x !== b.ownerId && (!ownNorm || safeOwnerId(x) !== ownNorm));
            }
            return b;
        }));
    }
    if (Array.isArray(m.alerts)) {
        m.alerts = normalizeAlerts(m.alerts.map(raw => {
            if (!isPlain(raw)) return null;
            const a = safeCopy(raw);
            if (Array.isArray(a.targets)) a.targets = a.targets.map(sw);
            if (Array.isArray(a.dismissedBy)) a.dismissedBy = a.dismissedBy.map(sw);
            return a;
        }));
    }
    if (Array.isArray(m.clues)) {
        const rewritten = normalizeClues(m.clues.map(raw => {
            if (!isPlain(raw)) return null;
            const c = safeCopy(raw);
            if (c.scope !== 'author' && c.ownerId) c.ownerId = sw(c.ownerId);
            if (typeof c.kind === 'string' && c.kind.trim().toLowerCase() === 'entity' && c.refId) {
                c.refId = sw(c.refId);
            }
            return c;
        }));
        const seenRefs = new Set();
        m.clues = rewritten.filter(c => {
            if (!c.refId) return true;
            const rk = `${c.scope}\0${c.ownerId}\0${c.arcId}\0${c.kind}\0${c.refId}\0${c.hideFromMe ? 1 : 0}`;
            if (seenRefs.has(rk)) return false;
            seenRefs.add(rk);
            return true;
        });
    }
    if (Array.isArray(m.snoopLog)) {
        m.snoopLog = normalizeSnoopLog(m.snoopLog.map(raw => {
            if (!isPlain(raw)) return null;
            const e = safeCopy(raw);
            e.targetId = sw(e.targetId);
            e.viewerId = sw(e.viewerId);
            const tNorm = safeOwnerId(e.targetId);
            const vNorm = safeOwnerId(e.viewerId);
            return (!tNorm || !vNorm || tNorm === vNorm) ? null : e;
        }));
    }
}

/** Remove a deleted character from all mechanics arrays (dropping targeted alerts left with zero targets). */
export function pruneMechanicsChar(m, id) {
    if (!m || typeof m !== 'object' || isBadKey(id)) return;
    const cid = safeOwnerId(id);
    const isHit = x => x === id || (!!cid && (x === cid || safeOwnerId(x) === cid));
    if (Array.isArray(m.burners)) {
        m.burners = m.burners.filter(b => isPlain(b) && !isHit(b.ownerId)).map(b => {
            const cp = safeCopy(b);
            if (isHit(cp.linkedMysteryId)) cp.linkedMysteryId = '';
            if (Array.isArray(cp.knowers)) cp.knowers = cp.knowers.filter(x => !isHit(x));
            return cp;
        });
    }
    if (Array.isArray(m.alerts)) {
        const next = [];
        for (const a of m.alerts) {
            if (!isPlain(a)) continue;
            const cp = safeCopy(a);
            if (cp.targets != null) {
                if (!Array.isArray(cp.targets)) continue;
                if (cp.targets.length > 0) {
                    const cleaned = cleanOwnerList(cp.targets, MECHANICS_CAPS.alertTargets).filter(x => !isHit(x));
                    // Never widen a deleted character's private alert into a broadcast-to-all alert.
                    if (!cleaned.length) continue;
                    cp.targets = cleaned;
                }
            }
            if (Array.isArray(cp.dismissedBy)) cp.dismissedBy = cp.dismissedBy.filter(x => !isHit(x));
            next.push(cp);
        }
        m.alerts = next;
    }
    if (Array.isArray(m.clues)) {
        m.clues = m.clues.filter(c => isPlain(c) && (c.scope === 'author' || !isHit(c.ownerId)));
    }
    if (Array.isArray(m.snoopLog)) {
        m.snoopLog = m.snoopLog.filter(e => isPlain(e) && !isHit(e.targetId) && !isHit(e.viewerId));
    }
}

/** Reset a character's mechanics state for `resetChar` (`'history'`, `'apps'`, or `'all'`). */
export function resetMechanicsChar(m, id, scope = 'all') {
    if (!m || typeof m !== 'object' || isBadKey(id)) return;
    const cid = safeOwnerId(id);
    const isHit = x => x === id || (!!cid && (x === cid || safeOwnerId(x) === cid));
    const clearDismissed = () => {
        if (!Array.isArray(m.alerts)) return;
        for (const a of m.alerts) {
            if (isPlain(a) && Array.isArray(a.dismissedBy)) {
                a.dismissedBy = a.dismissedBy.filter(x => !isHit(x));
            }
        }
    };
    if (scope === 'all') {
        if (Array.isArray(m.burners)) {
            m.burners = m.burners.filter(b => isPlain(b) && !isHit(b.ownerId)).map(b => {
                if (!Array.isArray(b.knowers)) return b;
                const cp = safeCopy(b);
                cp.knowers = cp.knowers.filter(x => !isHit(x));
                return cp;
            });
        }
        if (Array.isArray(m.clues)) {
            m.clues = m.clues.filter(c => isPlain(c) && (c.scope === 'author' || !isHit(c.ownerId)));
        }
        if (Array.isArray(m.snoopLog)) {
            m.snoopLog = m.snoopLog.filter(e => isPlain(e) && !isHit(e.targetId) && !isHit(e.viewerId));
        }
        clearDismissed();
    } else if (scope === 'history') {
        if (Array.isArray(m.snoopLog)) {
            m.snoopLog = m.snoopLog.filter(e => isPlain(e) && !isHit(e.targetId) && !isHit(e.viewerId));
        }
        clearDismissed();
    } else if (scope === 'apps') {
        if (Array.isArray(m.clues)) {
            m.clues = m.clues.filter(c => isPlain(c) && (c.scope === 'author' || !isHit(c.ownerId)));
        }
        clearDismissed();
    }
}

/** Reset missing and normalize imported mechanics fields onto `target`. */
export function normalizeImportedMechanics(target, imported, { library = null } = {}) {
    if (!target || typeof target !== 'object') return target;
    const src = isPlain(imported) ? imported : {};
    const rawBurners = hasOwn(src, 'burners') && Array.isArray(src.burners) ? normalizeBurners(src.burners) : [];
    const acceptedBurners = [];
    const colView = { cast: target.cast, hotlines: target.hotlines, burners: acceptedBurners };
    for (const b of rawBurners) {
        if (b.linkedMysteryId && !isValidMysteryLink(target, library, b.linkedMysteryId)) {
            b.linkedMysteryId = '';
        }
        if (b.secretName && isPlain(target.cast) && hasOwn(target.cast, b.ownerId)) {
            const allNames = secretNamesList(target.cast[b.ownerId], { includeRevealed: true }).map(safeSlug).filter(Boolean);
            const wantSlug = safeSlug(b.secretName);
            if (!wantSlug || !allNames.includes(wantSlug)) b.secretName = '';
        }
        if (!checkBurnerCollision(colView, b, { library }).ok) continue;
        acceptedBurners.push(b);
    }
    target.burners = acceptedBurners;
    target.alerts = hasOwn(src, 'alerts') && Array.isArray(src.alerts) ? normalizeAlerts(src.alerts) : [];
    target.clues = hasOwn(src, 'clues') && Array.isArray(src.clues) ? normalizeClues(src.clues) : [];
    target.snoopLog = hasOwn(src, 'snoopLog') && Array.isArray(src.snoopLog) ? normalizeSnoopLog(src.snoopLog) : [];
    return target;
}

const MEANINGFUL_NORMALIZERS = Object.freeze([
    ['burners', normalizeBurner],
    ['alerts', normalizeAlert],
    ['clues', normalizeEvidenceClue],
    ['snoopLog', normalizeSnoopLogEntry],
]);

/** Read-only check for whether `m` carries any non-empty, valid mechanics data (for `isMeaningfulMemory`). */
export function isMeaningfulMechanics(m) {
    if (!isPlain(m)) return false;
    for (const [k, norm] of MEANINGFUL_NORMALIZERS) {
        if (!hasOwn(m, k) || !Array.isArray(m[k])) continue;
        if (m[k].some(x => isPlain(x) && norm(x) !== null)) return true;
    }
    return false;
}

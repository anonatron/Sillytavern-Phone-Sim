// Host-side action handlers, unified Share Sheet, feed refresh router, live calls,
// hotlines, weather API wrappers, camera upload/prompt shaping, and pop-out app context.

import * as PI from './phone-interactions.js';
import * as WX from './weather.js';
import * as PT from './phone-theme.js';
import * as PSH from './phone-shell.js';
import * as NOTIF from './notifications.js';
import * as EPI from './epistemic.js';
import * as AM from './asset-manifest.js';
import * as AB from './app-bridge.js';
import * as V from './vault.js';
import { newEvent } from './events.js';
import { GAME_VARIANTS, ORDER_STATUSES, canTransitionOrderStatus } from './appkits.js';

const {
    hasOwn, isPlain, isBadKey, isSafeKey, slugId, safeOwnerId, hash32,
    cleanLine, cleanText, cleanId, makeUid, normalizeDialNumber,
    stableItemId, legacyNoteKey, scopedKey, messageReactionKey,
    clockMeta, sortFeedChronological, recordAct,
    isContactBlocked, isBlockedEitherWay, blockReason,
    getOwnerAppState, ensureOwnerAppState, isHiddenChar, containsArcPremise,
    JOB_STATUSES, MAIL_FOLDERS, NOTE_TINTS, STORE_CAPS,
    PUBLIC_FEED_CAP, FORUM_FEED_CAP, MAX_LIVE_CALL_TURNS, MAX_UPLOAD_PHOTO_BYTES,
} = PI;

export const HANDLED_PHX = new Set([
    'share', 'chat', 'contact', 'phone', 'mail', 'news', 'social',
    'forum', 'job', 'browser', 'work', 'note', 'calendar', 'weather',
    'photo', 'camera', 'refreshfeed', 'search', 'snap', 'postattach',
]);

/* ------------------------------------------------------------------ Transient State & Utilities */

export function resetTransientAppState(state) {
    if (!state || typeof state !== 'object') return;
    state.unlockedNotes = Object.create(null);
    state.unlockedHidden = Object.create(null);
    state.liveCalls = Object.create(null);
}

export function clearUnlockedNotes(state, ownerId = '') {
    if (!state || typeof state !== 'object') return;
    if (!ownerId) { state.unlockedNotes = Object.create(null); return; }
    const oid = safeOwnerId(ownerId);
    if (oid && state.unlockedNotes && hasOwn(state.unlockedNotes, oid)) delete state.unlockedNotes[oid];
}

export function clearUnlockedHidden(state, ownerId = '') {
    if (!state || typeof state !== 'object') return;
    if (!ownerId) { state.unlockedHidden = Object.create(null); return; }
    const oid = safeOwnerId(ownerId);
    if (oid && state.unlockedHidden && hasOwn(state.unlockedHidden, oid)) delete state.unlockedHidden[oid];
}

export function isHiddenUnlocked(state, ownerId) {
    const oid = safeOwnerId(ownerId);
    return !!(state && oid && state.unlockedHidden && hasOwn(state.unlockedHidden, oid) && state.unlockedHidden[oid] === true);
}

function setHiddenUnlocked(state, ownerId, on) {
    const oid = safeOwnerId(ownerId);
    if (!state || !oid) return;
    if (!state.unlockedHidden) state.unlockedHidden = Object.create(null);
    if (on) state.unlockedHidden[oid] = true;
    else delete state.unlockedHidden[oid];
}

/** Clear transient unlocked notes, unlocked hidden photos, and live calls (including peer `cid`) for one POV (or all). */
export function clearTransientForPov(state, ownerId = '') {
    if (!state || typeof state !== 'object') return false;
    if (!ownerId) { resetTransientAppState(state); return false; }
    const oid = safeOwnerId(ownerId);
    if (!oid) return false;
    let hadUnlocked = false;
    if (state.unlockedNotes && hasOwn(state.unlockedNotes, oid)) {
        const v = state.unlockedNotes[oid];
        if (v instanceof Set ? v.size > 0 : (Array.isArray(v) ? v.length > 0 : !!v)) hadUnlocked = true;
        delete state.unlockedNotes[oid];
    }
    if (state.unlockedHidden && hasOwn(state.unlockedHidden, oid)) {
        if (state.unlockedHidden[oid]) hadUnlocked = true;
        delete state.unlockedHidden[oid];
    }
    if (state.liveCalls && typeof state.liveCalls === 'object') {
        if (hasOwn(state.liveCalls, oid)) delete state.liveCalls[oid];
        for (const k of Object.keys(state.liveCalls)) {
            const sess = state.liveCalls[k];
            if (sess && safeOwnerId(sess.cid) === oid) delete state.liveCalls[k];
        }
    }
    return hadUnlocked;
}

/** Clear previous POV's transient app/lock state before switching `state.pop.pov` to `nextPov`. */
export function switchPovTransient(state, nextPov) {
    if (!state || !state.pop || !state.pop.pov) return false;
    const prev = safeOwnerId(state.pop.pov);
    const next = safeOwnerId(nextPov);
    if (!prev || prev === next) return false;
    clearTransientForPov(state, prev);
    state.pop.bypassLock = false;
    state.pop.extLocked = false;
    return true;
}

function unlockedSetFor(state, ownerId, create = false) {
    const oid = safeOwnerId(ownerId);
    if (!state || !oid) return new Set();
    if (!state.unlockedNotes) {
        if (!create) return new Set();
        state.unlockedNotes = Object.create(null);
    }
    if (!hasOwn(state.unlockedNotes, oid) || !(state.unlockedNotes[oid] instanceof Set)) {
        if (!create) return new Set();
        state.unlockedNotes[oid] = new Set();
    }
    return state.unlockedNotes[oid];
}

export const isSnooping = state => !!(state && state.pop && state.pop.snooping === true);

const alive = (host, epoch, m) => epoch === host.state.chatEpoch && host.mem() === m;
export function capturePop(host, pov = '') {
    const st = (host && host.state) || {};
    return {
        epoch: st.chatEpoch,
        m: typeof host.mem === 'function' ? host.mem() : null,
        pov: safeOwnerId(pov || (st.pop && st.pop.pov) || ''),
        seq: st.popRenderSeq || 0,
    };
}
export function samePop(host, snap, { checkSeq = true } = {}) {
    if (!host || !host.state || !snap) return false;
    if (snap.epoch !== host.state.chatEpoch || host.mem() !== snap.m) return false;
    if (snap.pov && safeOwnerId((host.state.pop && host.state.pop.pov) || '') !== snap.pov) return false;
    if (checkSeq && (host.state.popRenderSeq || 0) !== snap.seq) return false;
    return true;
}
export function postIfSamePop(host, snap, msg, opts = {}) {
    if (!samePop(host, snap, opts)) return false;
    return host.postToPop(msg);
}
function hostOrigin(host) {
    if (host && typeof host.origin === 'function') {
        const o = host.origin();
        return (typeof o === 'string' && o && o !== 'null' && o !== '*') ? o : '';
    }
    return (typeof location !== 'undefined' && location.origin && location.origin !== 'null' && location.origin !== '*') ? location.origin : '';
}
function busyIdOf(d, fallback = '') {
    if (!isPlain(d)) return cleanLine(fallback, 96);
    const cand = (typeof d.busyId === 'string' && d.busyId.trim())
        ? d.busyId
        : ((typeof d.id === 'string' && d.id.trim()) ? d.id : (fallback || d.op || ''));
    return cleanLine(cand, 96);
}
const safeErr = (host, err) => {
    const raw = String((err && err.message) || err || 'Action failed');
    return typeof host.redactSecrets === 'function' ? host.redactSecrets(raw, host.S()) : raw;
};
const isAbort = err => !!(err && (err.chatChanged || err.aborted || err.name === 'AbortError'));

function toast(host, level, msg, title = 'Phone Sim', opts = {}) {
    if (typeof toastr === 'undefined' || !toastr || typeof toastr[level] !== 'function') return null;
    const text = typeof host.redactSecrets === 'function' ? host.redactSecrets(String(msg || ''), host.S()) : String(msg || '');
    return toastr[level](text, title, Object.assign({ escapeHtml: true }, opts));
}

export function postBusy(host, epoch, kind, id, ok, error = '', opts = {}) {
    const o = isPlain(opts) ? opts : {};
    if (o.snap) {
        if (!samePop(host, o.snap, { checkSeq: o.checkSeq !== false })) return;
    } else if (epoch !== host.state.chatEpoch) {
        return;
    }
    host.postToPop({
        phxBusy: false,
        kind: cleanLine(kind, 32),
        id: cleanLine(id, 96),
        op: cleanLine(o.op || '', 32),
        ok: !!ok,
        error: error ? safeErr(host, error) : '',
    });
}

export async function withBusy(host, kind, id, fn, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const snap = o.snap || capturePop(host, o.pov || '');
    let ok = false;
    let errMsg = '';
    try {
        const res = await fn();
        if (res && typeof res === 'object' && hasOwn(res, 'ok')) {
            ok = !!res.ok;
            if (!ok && res.error) errMsg = String(res.error);
        } else {
            ok = res !== false && res !== null;
        }
        return res;
    } catch (err) {
        ok = false;
        errMsg = isAbort(err) ? 'Cancelled.' : safeErr(host, err);
        throw err;
    } finally {
        postBusy(host, snap.epoch, kind, id, ok, errMsg, { op: o.op || '', snap, checkSeq: o.checkSeq !== false });
    }
}

export const publicBlockReason = reason => (reason === 'you_blocked' ? 'you_blocked' : 'unavailable');

export function blockedMessage(host, reason, targetId) {
    const nm = host.nameOf ? host.nameOf(targetId) : targetId;
    return reason === 'you_blocked'
        ? `You blocked ${nm}. Unblock them in Contacts or Settings first.`
        : `Could not reach ${nm}. They are currently unavailable.`;
}

function hasPovSpoiler(host, m, audience, text, { isPublic = false } = {}) {
    const s = String(text || '');
    if (!s.trim() || !m) return false;
    if (containsArcPremise(m, s)) return true;
    if (isPublic) {
        return typeof host.hasPublicSpoiler === 'function' ? !!host.hasPublicSpoiler(m, s) : false;
    }
    if (typeof host.containsHiddenSpoiler === 'function' && host.containsHiddenSpoiler(m, s, { includeSecretNames: true })) return true;
    const aud = (Array.isArray(audience) ? audience : [audience]).map(safeOwnerId).filter(Boolean);
    if (EPI.detectSecretLeaks(s, m.cast || {}, { audience: aud, isPublic: false }).length > 0) return true;
    return false;
}
export const hasPublicPostSpoiler = (host, m, text) => hasPovSpoiler(host, m, [], text, { isPublic: true });
export const hasAudienceSpoiler = (host, m, audience, text) => hasPovSpoiler(host, m, audience, text, { isPublic: false });

const SVG_REF_RE = /\.svgz?(?:$|[?#&/])|image\/svg/i;
const BARE_IMG_ID_RE = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
const DOUBLE_TRAV_RE = /%(?:2e|2f|5c|00)/i;

/** Canonicalize an image reference and resolve it against the active MediaLibrary (fail-closed on unsafe schemes/SVG/traversal). */
export function resolveMediaRef(host, imgRef) {
    if (typeof imgRef !== 'string') return null;
    const raw = imgRef.trim();
    if (!raw || raw.length > 500 || isBadKey(raw)) return null;
    if (/[\u0000-\u001f\u007f\\]/.test(raw) || raw.startsWith('//')) return null;
    if (SVG_REF_RE.test(raw)) return null;
    const origin = hostOrigin(host);
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
    if (hasScheme) {
        if (!/^https?:/i.test(raw) || !origin) return null;
        try {
            const u = new URL(raw);
            if (u.origin !== origin || /^\/proxy(\/|$)/i.test(u.pathname)) return null;
        } catch (e) { return null; }
    }
    const noHash0 = raw.split('#')[0].trim();
    const noOrig = (origin && noHash0.startsWith(origin + '/')) ? noHash0.slice(origin.length) : noHash0;
    const raw0 = /^\/?thumbnail\?/i.test(noOrig) ? noOrig : noOrig.split('?')[0].trim();
    if (!raw0 || isBadKey(raw0) || SVG_REF_RE.test(raw0)) return null;
    const stripImg = s => s.replace(/^.*?\/user\/images\//i, '').replace(/^user\/images\//i, '');
    const lib = host && host.state && host.state.media;
    const redirects = (lib && lib.store && isPlain(lib.store.redirects)) ? lib.store.redirects : null;
    let cur = raw0;
    let curRel = stripImg(raw0);
    let pk = V.splitKey(curRel) || V.splitKey(cur);
    let canonKey = pk ? V.keyOf(pk.folder, pk.file) : '';
    if (redirects) {
        const seen = new Set();
        for (let hop = 0; hop < 4; hop++) {
            const next = (hasOwn(redirects, cur) && redirects[cur])
                || (hasOwn(redirects, curRel) && redirects[curRel])
                || (canonKey && hasOwn(redirects, canonKey) && redirects[canonKey]);
            if (!next || typeof next !== 'string' || seen.has(next)) break;
            seen.add(next);
            if (/[\u0000-\u001f\u007f\\]/.test(next) || next.startsWith('//') || SVG_REF_RE.test(next)) return { blocked: true };
            if (/^[a-z][a-z0-9+.-]*:/i.test(next) && !/^https?:/i.test(next)) return { blocked: true };
            const nh = next.split('#')[0].trim();
            const no = (origin && nh.startsWith(origin + '/')) ? nh.slice(origin.length) : nh;
            cur = /^\/?thumbnail\?/i.test(no) ? no : no.split('?')[0].trim();
            curRel = stripImg(cur);
            pk = V.splitKey(curRel) || V.splitKey(cur);
            canonKey = pk ? V.keyOf(pk.folder, pk.file) : '';
        }
    }
    let dec = cur;
    try { dec = decodeURIComponent(cur); } catch (e) { return { blocked: true }; }
    if (/[\u0000-\u001f\u007f\\]|\.\./.test(dec) || DOUBLE_TRAV_RE.test(dec) || SVG_REF_RE.test(dec)) return { blocked: true };
    if (/(?:^|\/)\.\.(?:\/|$)/.test(cur)) return { blocked: true };
    const decRel = stripImg(dec);
    const decPk = pk || V.splitKey(decRel) || V.splitKey(dec);
    const decCanon = decPk ? V.keyOf(decPk.folder, decPk.file) : '';
    const cands = [...new Set([cur, curRel, canonKey, dec, decRel, decCanon].filter(Boolean))];
    let it = null;
    let fromStore = false;
    if (lib && lib.byKey) for (const k of cands) { it = lib.byKey.get(k); if (it) break; }
    if (!it && lib && lib.byId) {
        for (const k of cands) { it = lib.byId.get(k) || lib.byId.get(k.toLowerCase()); if (it) break; }
    }
    if (!it && lib && lib.byAssetId) {
        for (const k of cands) { it = lib.byAssetId.get(k); if (it) break; }
    }
    if (!it && lib && typeof lib.resolve === 'function') {
        for (const k of cands) { it = lib.resolve(k, { includeHidden: true }); if (it) break; }
    }
    if (!it && lib && lib.store && isPlain(lib.store.items)) {
        let st = null;
        for (const k of cands) { if (hasOwn(lib.store.items, k) && isPlain(lib.store.items[k])) { st = lib.store.items[k]; break; } }
        if (st) {
            const ck = lib.chatKey || '', lk = lib.legacyKey || '';
            const notInHere = Array.isArray(st.notIn) && ((ck && st.notIn.includes(ck)) || (lk && st.notIn.includes(lk)));
            const wrongChat = !!(st.chat && st.chat !== ck && (!lk || st.chat !== lk));
            if (st.kind === 'ignore' || st.hidden || st.notHere || notInHere || wrongChat) return { blocked: true };
            const refKey = canonKey || decCanon || curRel || cur;
            const evRole = decPk && /_events$/i.test(String(decPk.folder || '')) ? 'event' : undefined;
            it = Object.assign({ key: refKey, id: st.id || cur, circuit: typeof lib.circuitOf === 'function' ? lib.circuitOf(refKey) : undefined, role: evRole }, st);
            fromStore = true;
        }
    }
    const folder = decPk ? String(decPk.folder || '') : ((/(?:^|\/)(PhoneSim[^/]*)\//i.exec(dec) || [])[1] || '');
    const m = typeof host.mem === 'function' ? host.mem() : null;
    let mImg = null;
    if (!it && m && isPlain(m.images)) {
        for (const k of [cur, cur.toLowerCase(), dec, dec.toLowerCase()]) {
            if (hasOwn(m.images, k) && isPlain(m.images[k]) && typeof m.images[k].url === 'string') { mImg = m.images[k]; break; }
        }
    }
    return { raw, cur, dec, cands, folder, it, fromStore, mImg, origin, blocked: false };
}

function photoAliasKeys(host, imgRef, resolved = null) {
    const r = resolved || resolveMediaRef(host, imgRef);
    const it = r && r.it;
    const raw = typeof imgRef === 'string' ? imgRef.trim() : '';
    const list = [
        raw,
        ...(r && Array.isArray(r.cands) ? r.cands : []),
        it && it.id, it && it.key, it && it.assetId,
        it ? AM.photoStateKey(it) : '',
        ...(it && Array.isArray(it.aliases) ? it.aliases : []),
    ].filter(Boolean).map(x => String(x).trim().toLowerCase());
    return [...new Set(list)];
}

/**
 * Canonical image gate for Phase 6B actions and rendering.
 * Fails closed on unresolved/unsafe refs by default; enforces `'roll'`/holder ownership on `asSender`
 * for `private` items, `share === 'public'` + empty effective `never` for `isPublic`, and owner `st.photos` state.
 */
export function canViewerSeeImg(host, imgRef, viewerId, {
    isPublic = false, neverMap = null, asSender = false, isRecipient = false,
    allowHidden = false, allowDeleted = false, allowUnindexed = false,
} = {}) {
    const r = resolveMediaRef(host, imgRef);
    if (!r || r.blocked) return false;
    const m = typeof host.mem === 'function' ? host.mem() : null;
    const vid = safeOwnerId(viewerId);
    const lib = host && host.state && host.state.media;
    const nm = neverMap || (typeof host.photoNeverMap === 'function' ? host.photoNeverMap() : {});
    const aliases = photoAliasKeys(host, r.raw, r);
    const it = r.it;
    const ps = (it && m) ? AM.getPhotoState(m, it) : null;
    const nv = [...new Set([
        ...aliases.flatMap(k => (hasOwn(nm, k) && Array.isArray(nm[k])) ? nm[k] : []),
        ...(it ? AM.effectiveNeverRefs(it, m || {}, ps) : []),
        ...(it && Array.isArray(it.never) ? it.never : []),
    ].map(x => (m ? (AM.resolveCharRef(m, x) || x) : x)).filter(Boolean))];
    if (isPublic && nv.length) return false;
    if (vid && nv.includes(vid)) return false;

    if (vid && m && !isRecipient && isPlain(m.appState) && hasOwn(m.appState, vid) && isPlain(m.appState[vid])) {
        const st = getOwnerAppState(m, vid);
        const purgeSet = new Set(st.photos.purged.map(x => x.toLowerCase()));
        if (aliases.some(k => purgeSet.has(k))) return false;
        if (!allowHidden) {
            const hidSet = new Set(st.photos.hidden.map(x => x.toLowerCase()));
            if (aliases.some(k => hidSet.has(k))) return false;
        }
        if (!allowDeleted) {
            const delSet = new Set(st.photos.deleted.map(d => d.id.toLowerCase()));
            if (aliases.some(k => delSet.has(k))) return false;
        }
    }

    if (it) {
        if (it.circuit === 'other' || it.circuit === 'inbox' || it.folder === V.INBOX_FOLDER) return false;
        for (const u of [it.key, it.url, it.path]) {
            if (typeof u === 'string' && SVG_REF_RE.test(u)) return false;
        }
        const itPk = (it.key && V.splitKey(it.key)) || null;
        const itFolder = String(it.folder || (itPk && itPk.folder) || r.folder || '');
        if (itFolder.startsWith(V.CHAT_PREFIX)) {
            const curCid = (lib && lib.chatId) || '';
            if (curCid && itFolder !== V.chatFolder(curCid)) return false;
            if (!curCid && r.fromStore) return false;
        }
        if (isPublic && it.share !== 'public') return false;
        if (typeof host.pictureGate !== 'function') return false;
        if (asSender) {
            const ownerId = AM.resolveAssetOwner(it, m || {});
            if (it.share === 'private' && ownerId !== 'shared') {
                if (!vid) return false;
                const rg = host.pictureGate(it, vid, 'roll', { neverMap: nm, isPublic });
                if (!rg || !rg.ok) return false;
            }
            const sg = host.pictureGate(it, vid || [], 'render', { neverMap: nm, isPublic });
            if (!sg || !sg.ok) return false;
        }
        const g = host.pictureGate(it, isPublic ? [] : vid, 'render', { neverMap: nm, isPublic });
        return !!(g && g.ok);
    }

    if (isPublic) return false;
    if (r.folder && r.folder.startsWith(V.CHAT_PREFIX)) {
        const curCid = (lib && lib.chatId) || '';
        if (!curCid || r.folder !== V.chatFolder(curCid)) return false;
    }
    if (r.mImg) {
        const u = String(r.mImg.url || '').trim();
        if (!AB.isSafeRasterUrl(u, { origin: r.origin, allowThumbnail: true })) return false;
        if (asSender && r.mImg.owner && r.mImg.owner !== 'shared' && safeOwnerId(r.mImg.owner) !== vid) return false;
        return typeof host.pictureVisible === 'function' ? !!host.pictureVisible(u, vid) : false;
    }
    if (!allowUnindexed || asSender) return false;
    const isBare = BARE_IMG_ID_RE.test(r.raw);
    const isRaster = !isBare && AB.isSafeRasterUrl(r.raw, { origin: r.origin, allowThumbnail: true });
    if (!isBare && !isRaster) return false;
    return typeof host.pictureVisible === 'function' ? !!host.pictureVisible(r.raw, vid) : false;
}

function safePhotoUrlFor(host, rowOrRef, pov, it = null) {
    const origin = hostOrigin(host);
    const ref = isPlain(rowOrRef) ? (rowOrRef.img || rowOrRef.id || '') : String(rowOrRef || '');
    const by = isPlain(rowOrRef) && rowOrRef.by ? rowOrRef.by : pov;
    let cand = '';
    try {
        const e = typeof host.E === 'function' ? host.E() : null;
        if (e && typeof e.photoUrl === 'function' && ref) cand = e.photoUrl(ref, by, pov) || '';
    } catch (e) { /* ignore */ }
    for (const u of [cand, it && it.url, it && it.key]) {
        if (typeof u !== 'string' || !u.trim()) continue;
        if (!AB.isSafeRasterUrl(u, { origin, allowThumbnail: false })) continue;
        const sw = PSH.safeWallpaper(u);
        if (sw) return sw;
    }
    return '';
}

function isHiddenCastRef(m, raw) {
    if (!m || !isPlain(m.cast) || typeof raw !== 'string') return false;
    const trimmed = raw.trim();
    if (!trimmed || isBadKey(trimmed)) return false;
    const sid = safeOwnerId(trimmed);
    if (sid && hasOwn(m.cast, sid) && isPlain(m.cast[sid]) && isHiddenChar(m.cast[sid])) return true;
    const low = trimmed.toLowerCase();
    for (const c of Object.values(m.cast)) {
        if (!isPlain(c) || !isHiddenChar(c)) continue;
        if (String(c.email || '').toLowerCase() === low || String(c.handle || '').toLowerCase() === low || String(c.name || '').toLowerCase() === low) return true;
    }
    return false;
}

function resolveCastRecipient(m, raw) {
    if (!m || !isPlain(m.cast) || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed || isBadKey(trimmed)) return '';
    const sid = safeOwnerId(trimmed);
    if (sid && hasOwn(m.cast, sid) && isPlain(m.cast[sid])) return isHiddenChar(m.cast[sid]) ? '' : sid;
    const low = trimmed.toLowerCase();
    for (const [k, c] of Object.entries(m.cast)) {
        if (!isPlain(c) || isHiddenChar(c)) continue;
        if (String(c.email || '').toLowerCase() === low || String(c.handle || '').toLowerCase() === low || String(c.name || '').toLowerCase() === low) {
            return safeOwnerId(c.id || k);
        }
    }
    return '';
}

/** Validate a non-self, non-hidden cast (or library) peer ID. */
export function resolveValidPeer(host, m, pov, rawCid, { requireCast = true } = {}) {
    const oid = safeOwnerId(pov);
    const cid = safeOwnerId(rawCid);
    if (!cid || !oid || cid === oid) return '';
    const c = (m && isPlain(m.cast) && hasOwn(m.cast, cid)) ? m.cast[cid] : null;
    if (c) return (isPlain(c) && !isHiddenChar(c)) ? cid : '';
    if (!requireCast) return cid;
    const lib = host && typeof host.library === 'function' ? host.library() : null;
    const lc = lib && Array.isArray(lib.characters) ? lib.characters.find(x => isPlain(x) && safeOwnerId(x.id) === cid) : null;
    if (lc && !isHiddenChar(lc)) return cid;
    return '';
}

/** Check whether `pov` is a member/owner of chat `ckey`. */
export function canAccessChat(host, pov, rawCkey) {
    const oid = safeOwnerId(pov);
    if (!oid || typeof rawCkey !== 'string' || !isSafeKey(rawCkey, 96) || /[\r\n]/.test(rawCkey)) return false;
    const ck = rawCkey.trim();
    if (!ck) return false;
    if (ck.startsWith('D:')) {
        const parts = ck.slice(2).split('+').map(safeOwnerId).filter(Boolean);
        return parts.includes(oid);
    }
    if (typeof host.threadSummaries === 'function') {
        const su = host.threadSummaries().find(x => x && x.ckey === ck);
        if (su) return (Array.isArray(su.members) && su.members.map(safeOwnerId).includes(oid)) || safeOwnerId(su.owner) === oid;
    }
    const m = typeof host.mem === 'function' ? host.mem() : null;
    const lib = typeof host.library === 'function' ? host.library() : {};
    if (m && typeof host.ckeyFor === 'function') {
        const g = mergeStoryGroups(lib.groups, m.groups).find(x => host.ckeyFor(oid, [], x.name) === ck);
        if (g) return Array.isArray(g.members) && g.members.some(x => safeOwnerId(x) === oid);
    }
    return false;
}

const APP_TYPE_ALIASES = Object.assign(Object.create(null), {
    news: ['news', 'feed'],
    feed: ['feed', 'news'],
    social: ['social'],
    forum: ['forum'],
    board: ['board', 'jobs'],
    jobs: ['board', 'jobs'],
    browser: ['browser'],
    notes: ['notes'],
    mail: ['mail'],
    login: ['login', 'work'],
    work: ['login', 'work'],
    gallery: ['gallery'],
    calendar: ['calendar'],
    camera: ['camera'],
});

/** Validate an inbound `d.app` key against prototype keys, `'weather'`, and the expected built-in app type. */
export function resolveAppKey(host, rawApp, expectedType, { fallback = '' } = {}) {
    const allowed = hasOwn(APP_TYPE_ALIASES, expectedType) ? APP_TYPE_ALIASES[expectedType] : [expectedType];
    const apps = host && typeof host.builtinApps === 'function' ? host.builtinApps() : [];
    if (rawApp === undefined || rawApp === null || rawApp === '') {
        const def = appIdForType(host, expectedType, fallback || expectedType);
        return (def && isSafeKey(def, 48) && NOTIF.isSafeKey(def) && !isBadKey(def) && def !== NOTIF.WEATHER_KEY && def !== 'weather') ? def : '';
    }
    if (typeof rawApp !== 'string') return '';
    const trimmed = rawApp.trim();
    if (!trimmed || !NOTIF.isSafeKey(trimmed) || isBadKey(trimmed)) return '';
    const k = slugId(trimmed);
    if (!k || !isSafeKey(k, 48) || !NOTIF.isSafeKey(k) || isBadKey(k) || k === NOTIF.WEATHER_KEY || k === 'weather') return '';
    if (!apps.length) {
        return (allowed.includes(k) || (fallback && k === fallback)) ? k : '';
    }
    const hit = apps.find(a => isPlain(a) && slugId(a.id) === k);
    if (!hit || !allowed.includes(String(hit.type || '').toLowerCase())) return '';
    return k;
}

function validateAnonHandle(host, m, raw, { requested = false, allowAnon = true } = {}) {
    if (!requested) return { ok: true, handle: '' };
    if (!allowAnon) return { ok: false, error: 'Anonymous posting is disabled.' };
    if (typeof raw !== 'string') return { ok: false, error: 'Invalid anonymous handle.' };
    const h = cleanLine(raw, 40);
    const hSlug = slugId(h);
    if (!h || isBadKey(h) || (hSlug && isBadKey(hSlug))) return { ok: false, error: 'Invalid anonymous handle.' };
    if (hasPovSpoiler(host, m, [], h, { isPublic: true })) return { ok: false, error: 'Invalid anonymous handle.' };
    const hLow = h.toLowerCase();
    const collides = val => {
        if (typeof val !== 'string' || !val.trim()) return false;
        const vLow = val.trim().toLowerCase();
        if (vLow === hLow) return true;
        const vSlug = slugId(val);
        return !!(hSlug && vSlug && vSlug === hSlug);
    };
    const checkChar = (k, c) => {
        if (collides(k)) return true;
        if (!isPlain(c)) return false;
        if (collides(c.id) || collides(c.name) || collides(c.handle)) return true;
        return Array.isArray(c.aliases) && c.aliases.some(collides);
    };
    if (m && isPlain(m.cast)) {
        for (const [k, c] of Object.entries(m.cast)) if (checkChar(k, c)) return { ok: false, error: 'Anonymous handle cannot match a character.' };
    }
    const lib = host && typeof host.library === 'function' ? host.library() : null;
    if (lib && Array.isArray(lib.characters)) {
        for (const c of lib.characters) if (isPlain(c) && checkChar(c.id, c)) return { ok: false, error: 'Anonymous handle cannot match a character.' };
    }
    return { ok: true, handle: h };
}

function findFeedItem(m, pov, appId, kind, itemId, { includePrivate = true } = {}) {
    const id = cleanId(itemId, 96);
    if (!m || !id) return null;
    const rawK = appId || kind;
    if (isBadKey(rawK)) return null;
    const k = slugId(rawK) || kind;
    if (!k || isBadKey(k)) return null;
    const pf = isPlain(m.publicFeeds) && hasOwn(m.publicFeeds, k) && Array.isArray(m.publicFeeds[k]) ? m.publicFeeds[k] : null;
    if (pf) {
        const idx = pf.findIndex(it => isPlain(it) && stableItemId(kind, it) === id);
        if (idx >= 0) return { list: pf, idx, item: pf[idx], scope: 'public', key: k };
    }
    if (includePrivate && pov && isPlain(m.phones) && hasOwn(m.phones, pov)) {
        const f = m.phones[pov] && m.phones[pov].feeds;
        const lf = isPlain(f) && hasOwn(f, k) && Array.isArray(f[k]) ? f[k] : null;
        if (lf) {
            const idx = lf.findIndex(it => isPlain(it) && stableItemId(kind, it) === id);
            if (idx >= 0) return { list: lf, idx, item: lf[idx], scope: 'private', key: k };
        }
    }
    return null;
}

function appIdForType(host, type, fallback = '') {
    const apps = typeof host.builtinApps === 'function' ? host.builtinApps() : [];
    const hit = apps.find(a => a && a.type === type) || apps.find(a => a && slugId(a.id) === type);
    return hit ? slugId(hit.id) : (fallback || type);
}

function saveAndRefresh(host, { rebuild = false, refresh = true, inject = false, screen = '', snap = null } = {}) {
    if (screen && host.isPopoutOpen() && (!snap || samePop(host, snap))) host.state.pop.screen = screen;
    host.saveMemory();
    if (rebuild) host.rebuildEngine();
    if (inject) host.updateInjection({ skipBadge: true });
    if (refresh) host.refreshPopout();
}

function setCapped(map, key, val, cap) {
    if (!isPlain(map) || !key || isBadKey(key)) return;
    if (hasOwn(map, key)) delete map[key];
    map[key] = val;
    if (cap > 0) {
        const keys = Object.keys(map);
        if (keys.length > cap) for (const k of keys.slice(0, keys.length - cap)) delete map[k];
    }
}

function toggleScoped(map, kind, id, on, cap = STORE_CAPS.scoped) {
    const sk = scopedKey(kind, id);
    if (!sk) return { ok: false, on: false, key: '' };
    const next = typeof on === 'boolean' ? on : !hasOwn(map, sk);
    if (next) setCapped(map, sk, true, cap);
    else delete map[sk];
    return { ok: true, on: next, key: sk };
}

function toggleList(list, val, on, cap) {
    const cur = Array.isArray(list) ? list : [];
    const has = cur.includes(val);
    const nextOn = typeof on === 'boolean' ? on : !has;
    const next = nextOn ? (has ? cur : [...cur, val]).slice(-cap) : cur.filter(x => x !== val);
    return { list: next, on: nextOn };
}

/** Sanitize a field placed inside an inline phone DSL token (`[SHARE:...]`, `[QUOTE:...]`, `[CALL:...]`, `[VOICE:...]`, `[LOC:...]`). */
export function cleanDslToken(v, max = 220) {
    return cleanLine(v, max).replace(/[|\[\]"\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function safeCardLine(kind, payload) {
    const parts = [
        cleanDslToken(kind, 40),
        cleanDslToken(payload.title || '', 220),
        cleanDslToken(payload.snippet || '', 220),
        cleanDslToken(payload.url || '', 220),
        cleanDslToken(payload.img || '', 160),
        cleanDslToken(payload.source || '', 80),
    ];
    return `[SHARE:${parts.join('|')}]`;
}

function safeSingleLine(v, max = 1000) {
    return cleanText(v, max).replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

/** Enforce single-line outgoing chat text and strip unsafe/restricted embedded `[SOCIAL:...]` / `[SHARE:...]` / header tokens. */
export function sanitizeOutgoingText(host, raw, pov, recipients = [], max = 2000) {
    if (typeof raw !== 'string') return '';
    const oid = safeOwnerId(pov);
    const recips = (Array.isArray(recipients) ? recipients : []).map(safeOwnerId).filter(x => x && x !== oid);
    const imgAllowed = ref => {
        const clean = String(ref || '').trim();
        if (!clean || /[|\[\]"\r\n]/.test(clean)) return false;
        return canViewerSeeImg(host, clean, oid, { asSender: true })
            && recips.every(r => canViewerSeeImg(host, clean, r, { isRecipient: true }));
    };
    let s = safeSingleLine(raw, max).replace(/\[\[PHONE:[^\]]*\]\]/gi, '');
    s = s.replace(/\[SOCIAL:([^\]]*)\]/gi, (full, ref) => (imgAllowed(ref) ? `[SOCIAL:${String(ref).trim()}]` : ''));
    s = s.replace(/\[SHARE:([^\]]*)\]/gi, (full, inner) => {
        const parts = String(inner).split('|');
        if (parts.length >= 5 && parts[4].trim() && !imgAllowed(parts[4])) parts[4] = '';
        return `[SHARE:${parts.join('|')}]`;
    });
    return s.replace(/\s{2,}/g, ' ').trim();
}

/** Stamp story-clock metadata onto an AI/event-generated social post when missing. */
export function stampSocialClock(m, it) {
    if (!isPlain(it)) return it;
    const cm = clockMeta(m && m.clock);
    return Object.assign({}, it, {
        day: it.day != null ? it.day : cm.day,
        date: it.date || cm.date || undefined,
        time: it.time || cm.time || undefined,
        storyMin: it.storyMin != null ? it.storyMin : cm.storyMin,
        at: it.at || cm.at,
    });
}

/** Filter AI web search output through public spoiler/premise checks and safe URL sanitization. */
export function filterSearchOutput(host, m, j) {
    const src = isPlain(j) ? j : {};
    const rawAns = cleanText(src.answer || '', 2000);
    const answer = (rawAns && !hasPovSpoiler(host, m, [], rawAns, { isPublic: true })) ? rawAns : '';
    const results = (Array.isArray(src.results) ? src.results : []).slice(0, 20).map(r => {
        if (!isPlain(r)) return null;
        const sample = [r.title, r.snippet, r.body, r.url, r.source].filter(Boolean).join('\n');
        if (!sample.trim() || hasPovSpoiler(host, m, [], sample, { isPublic: true })) return null;
        const cp = Object.assign({}, r);
        if (hasOwn(cp, 'url')) cp.url = PI.cleanSafeUrl(cp.url, 240);
        return cp;
    }).filter(Boolean);
    return { answer, results };
}

/** Safely clear a saved chat draft without dereferencing malformed `m.appState[pov]` entries. */
export function clearChatDraft(m, pov, ckey) {
    const oid = safeOwnerId(pov);
    if (!m || !oid || !ckey || !isPlain(m.appState) || !hasOwn(m.appState, oid)) return;
    const st = m.appState[oid];
    if (!isPlain(st) || !isPlain(st.chats) || !hasOwn(st.chats, ckey)) return;
    const cs = st.chats[ckey];
    if (!isPlain(cs)) { delete st.chats[ckey]; return; }
    cs.draft = '';
    if (!cs.pinned && !cs.muted && !cs.archived) delete st.chats[ckey];
}

/** Handle `d.phx === 'devicestate'` with lock cleanup and verified-change-only `block` act logging. */
export function handleDeviceStateMsg(host, d) {
    const m = host.mem();
    const pov = safeOwnerId(host.state && host.state.pop && host.state.pop.pov);
    if (!m || !pov || !isPlain(d)) return null;
    const sh = host.shellHost();
    const wasLocked = PSH.isPopLockedWith(sh, pov);
    const tid = (!wasLocked && isPlain(d.block) && typeof d.block.cid === 'string') ? safeOwnerId(d.block.cid) : '';
    const wasBlocked = (tid && tid !== pov) ? isContactBlocked(m, pov, tid) : false;
    const res = PSH.handleDeviceStateMessage(sh, pov, d);
    if (isPlain(d.patch) && d.patch.locked === true) clearTransientForPov(host.state, pov);
    if (res && !wasLocked && tid && tid !== pov) {
        const nowBlocked = isContactBlocked(m, pov, tid);
        if (nowBlocked !== wasBlocked) {
            recordAct(m, { what: 'block', who: pov, to: [tid], app: 'phxsettings', status: nowBlocked ? 'blocked' : 'unblocked' });
            host.saveMemory();
        }
    }
    return res;
}

/** Handle `d.phx === 'photoview'`: leave-no-trace while snooping; log `m.acts` only after gates pass. */
export async function handlePhotoView(host, d) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const pov = safeOwnerId(host.state && host.state.pop && host.state.pop.pov);
    if (!m || !pov || !isPlain(d)) return { ok: false };
    if (isSnooping(host.state)) return { ok: true, snooping: true, skipped: true };
    const target = [d.id, d.key, d.src].find(x => typeof x === 'string' && x.trim())?.trim() || '';
    if (!target || isBadKey(target)) return { ok: false };
    if (!canViewerSeeImg(host, target, pov, { allowHidden: isHiddenUnlocked(host.state, pov), allowDeleted: true })) {
        return { ok: false, blocked: true };
    }
    const res = await host.recordPhotoViewed(target, pov);
    if (res && res.ok && alive(host, epoch, m)) {
        recordAct(m, { what: 'photo', who: pov, app: 'gallery', target, op: 'view' });
        host.saveMemory();
    }
    return res;
}

function aiResponderContext(host, targetIds, kind, members) {
    const s = host.S();
    const sc = host.scene();
    const present = sc.present || sc.top || [];
    const absent = present.length > 0 && !targetIds.some(id => present.includes(id));
    const ctxText = absent
        ? `(Not given on purpose. The responder is away from the current scene and knows only public events and their own list below.)\n\nPUBLIC EVENTS:\n${host.publicEventsSheet(6)}\n\nWHAT THEY KNOW:\n${targetIds.slice(0, 4).map(id => `${host.nameOf(id)}:\n${host.knowledgeSheet(id)}`).join('\n\n')}`
        : host.storyContext(s.ai.contextMessages, null, { viewer: targetIds, kind });
    const castText = absent
        ? host.relevantCastSheet('', { ids: members, only: true })
        : host.relevantCastSheet(ctxText + ' ' + targetIds.join(' '), { ids: members });
    return { absent, ctxText, castText };
}

/* ------------------------------------------------------------------ Story / Event / Kit Helpers */

/** Merge library and chat groups while preserving `vibe` and (for unlocked overrides) library `members`/`desc`/`rules`. */
export function mergeStoryGroups(libGroups, ownGroups) {
    const lib = Array.isArray(libGroups) ? libGroups : [];
    const own = Array.isArray(ownGroups) ? ownGroups : [];
    const libByKey = new Map();
    for (const g of lib) {
        if (isPlain(g) && g.name) libByKey.set(String(g.name).toLowerCase(), g);
    }
    const ownKeys = new Set();
    const mergedOwn = [];
    for (const g of own) {
        if (!isPlain(g) || !g.name) continue;
        const k = String(g.name).toLowerCase();
        ownKeys.add(k);
        const base = libByKey.get(k);
        const vibe = typeof g.vibe === 'string' && g.vibe ? g.vibe : (base && typeof base.vibe === 'string' ? base.vibe : '');
        const merged = Object.assign({}, base || {}, g, { vibe });
        if (base && !g.locked) {
            if (!g.desc && typeof base.desc === 'string' && base.desc) merged.desc = base.desc;
            if (!g.rules && typeof base.rules === 'string' && base.rules) merged.rules = base.rules;
            if (!g.icon && typeof base.icon === 'string' && base.icon) merged.icon = base.icon;
            if (Array.isArray(base.members) && base.members.length) {
                merged.members = [...new Set([...base.members, ...(Array.isArray(g.members) ? g.members : [])])];
            }
        }
        mergedOwn.push(merged);
    }
    const keptLib = lib
        .filter(g => isPlain(g) && g.name && !ownKeys.has(String(g.name).toLowerCase()))
        .map(g => Object.assign({}, g, { vibe: typeof g.vibe === 'string' ? g.vibe : '' }));
    return [...keptLib, ...mergedOwn];
}

const PASS_HASH_RE = /^[0-9a-f]{8}$/i;
function passHashOf(obj) {
    if (!isPlain(obj)) return '';
    const rawPass = typeof obj.passphrase === 'string' ? obj.passphrase.trim() : '';
    if (rawPass) return hash32(rawPass.toLowerCase());
    const rawHash = typeof obj.passHash === 'string' ? obj.passHash.trim().toLowerCase() : '';
    return PASS_HASH_RE.test(rawHash) ? rawHash : '';
}

/** Strip plaintext passphrases from forum kit apps before embedding into `srcdoc` (preserving trimmed FNV-1a `passHash`). */
export function sanitizeKitAppsForRender(appsRes) {
    if (!isPlain(appsRes) || !Array.isArray(appsRes.customApps)) return appsRes;
    let changed = false;
    const customApps = appsRes.customApps.map(app => {
        if (!isPlain(app) || app.kit !== 'forum') return app;
        let next = app;
        if (isPlain(app.levers) && hasOwn(app.levers, 'passphrase')) {
            const lv = Object.assign({}, app.levers);
            const trimmed = typeof app.levers.passphrase === 'string' ? app.levers.passphrase.trim() : '';
            delete lv.passphrase;
            if (trimmed) lv.passHash = hash32(trimmed.toLowerCase());
            next = Object.assign({}, next, { levers: lv });
            changed = true;
        }
        if (isPlain(app.data) && Array.isArray(app.data.boards) && app.data.boards.some(b => isPlain(b) && hasOwn(b, 'passphrase'))) {
            const boards = app.data.boards.map(b => {
                if (!isPlain(b) || !hasOwn(b, 'passphrase')) return b;
                const cp = Object.assign({}, b);
                const trimmed = typeof b.passphrase === 'string' ? b.passphrase.trim() : '';
                delete cp.passphrase;
                if (trimmed) {
                    cp.passHash = hash32(trimmed.toLowerCase());
                    cp.gated = true;
                }
                return cp;
            });
            next = Object.assign({}, next, { data: Object.assign({}, app.data, { boards }) });
            changed = true;
        }
        return next;
    });
    return changed ? Object.assign({}, appsRes, { customApps }) : appsRes;
}

/** Return prompt-safe copies of kit `levers` and `data` with passphrases, hashes, orders, and anon author fields removed. */
export function stripKitForPrompt(kit, levers, data) {
    const lv = isPlain(levers) ? Object.assign({}, levers) : {};
    delete lv.passphrase;
    delete lv.passHash;
    const dataSummary = isPlain(data) ? Object.assign({}, data) : {};
    delete dataSummary.orders;
    if (Array.isArray(dataSummary.boards)) {
        dataSummary.boards = dataSummary.boards.map(b => {
            if (!isPlain(b)) return b;
            const cp = Object.assign({}, b);
            const isGated = !!(cp.gated || passHashOf(cp));
            delete cp.passphrase;
            delete cp.passHash;
            if (isGated && kit === 'forum') cp.gated = true;
            if (Array.isArray(cp.threads)) {
                cp.threads = cp.threads.map(th => {
                    if (!isPlain(th)) return th;
                    const tc = Object.assign({}, th);
                    delete tc.realBy; delete tc.authorId; delete tc.ownerId;
                    if (Array.isArray(tc.posts)) {
                        tc.posts = tc.posts.map(po => {
                            if (!isPlain(po)) return po;
                            const pc = Object.assign({}, po);
                            delete pc.realBy; delete pc.authorId; delete pc.ownerId;
                            return pc;
                        });
                    }
                    return tc;
                });
            }
            return cp;
        });
    }
    return { lv, dataSummary };
}

const NON_DM_OUTREACH_CHANNELS = new Set(['social', 'forum', 'news', 'appupdate', 'group']);

/** True when a private direct-outreach event (or every member of `batchOf`) has all recipients blocked. */
export function isEventFullyBlocked(m, ev, expandTargets) {
    if (!m || !isPlain(ev) || !isPlain(m.deviceState)) return false;
    if (Array.isArray(ev.batchOf) && ev.batchOf.length) {
        return ev.batchOf.every(one => isEventFullyBlocked(m, one, expandTargets));
    }
    const from = ev.outreachFrom ? safeOwnerId(ev.outreachFrom) : '';
    if (!from || ev.reach === 'public') return false;
    if (Array.isArray(ev.channels) && ev.channels.length && ev.channels.every(ch => NON_DM_OUTREACH_CHANNELS.has(ch))) return false;
    const rawIds = typeof expandTargets === 'function' ? (expandTargets(ev.targets || []).ids || []) : (ev.targets || []);
    const recips = [...new Set(rawIds.map(safeOwnerId).filter(x => x && x !== from))];
    return recips.length > 0 && recips.every(tid => isBlockedEitherWay(m, from, tid));
}

/** Filter out incoming DM/call event scripts blocked by `m.deviceState[ownerId].blocked`. */
export function filterBlockedEventScripts(m, scripts, parseCached) {
    if (!m || !Array.isArray(scripts) || !isPlain(m.deviceState)) return scripts;
    return scripts.filter(sc => {
        const th = typeof parseCached === 'function' ? parseCached(sc) : null;
        if (!th || !th.owner || !th.chat || th.chat.kind !== 'dm') return true;
        const oid = safeOwnerId(th.owner.id);
        const other = (th.chat.members || []).map(safeOwnerId).find(x => x && x !== oid);
        if (!oid || !other) return true;
        return !isBlockedEitherWay(m, oid, other);
    });
}

function resolveEventItemSender(m, it) {
    if (!isPlain(it)) return '';
    for (const cand of [it.fromId, it.by, it.from]) {
        if (typeof cand !== 'string' || !cand.trim()) continue;
        const sid = safeOwnerId(cand);
        if (sid && isPlain(m.cast) && hasOwn(m.cast, sid)) return sid;
        const rec = resolveCastRecipient(m, cand);
        if (rec) return rec;
    }
    return '';
}

/** Filter out private event app items (e.g. outreach mail) sent from a blocked contact, including `batchOf` and item senders. */
export function filterBlockedEventApps(m, apps, ev) {
    if (!m || !Array.isArray(apps) || !isPlain(m.deviceState)) return apps;
    const from = ev && ev.outreachFrom ? safeOwnerId(ev.outreachFrom) : '';
    const batch = (ev && Array.isArray(ev.batchOf)) ? ev.batchOf.filter(isPlain) : [];
    const batchFroms = batch.map(x => safeOwnerId(x.outreachFrom)).filter(Boolean);
    const out = [];
    for (const a of apps) {
        if (!isPlain(a) || !a.owner) { out.push(a); continue; }
        const oid = safeOwnerId(a.owner);
        if (!oid) { out.push(a); continue; }
        if (from && from !== oid && isBlockedEitherWay(m, from, oid)) continue;
        const blockedBatchFroms = batchFroms.filter(f => f !== oid && isBlockedEitherWay(m, f, oid));
        if (batch.length && batchFroms.length === batch.length && blockedBatchFroms.length === batch.length) continue;
        if (Array.isArray(a.items) && a.items.length) {
            const kept = a.items.filter(it => {
                const sender = resolveEventItemSender(m, it);
                if (sender && sender !== oid && isBlockedEitherWay(m, sender, oid)) return false;
                if (!sender && blockedBatchFroms.length && batchFroms.length === batch.length && blockedBatchFroms.length === batchFroms.length) return false;
                return true;
            });
            if (!kept.length) continue;
            out.push(kept.length === a.items.length ? a : Object.assign({}, a, { items: kept }));
        } else {
            out.push(a);
        }
    }
    return out;
}

/** Apply Phase 6B extensions inside `onKitAction` (anon forum posts/tags/pin/gates, game variant, shop order status). */
export function applyKitActionExtra(host, pov, p, d, x, data) {
    const m = host.mem();
    if (!isPlain(p) || p.disabled) return { handled: true, ok: false };
    if (d.kind === 'order' && x.op === 'status') {
        const oid = cleanId(x.orderId || x.id, 64);
        const nextSt = cleanLine(x.status, 40).toLowerCase();
        if (!oid || !ORDER_STATUSES.includes(nextSt) || !Array.isArray(data.orders)) return { handled: true, ok: false };
        const ord = data.orders.find(o => isPlain(o) && String(o.id || '') === oid && o.by === pov);
        if (!ord || !canTransitionOrderStatus(ord.status, nextSt)) return { handled: true, ok: false };
        ord.status = nextSt;
        host.saveMemory();
        host.rebuildEngine();
        return { handled: true, ok: true };
    }
    if (d.kind === 'post') {
        const allowAnon = !(isPlain(p.levers) && p.levers.allowAnon === false);
        const wantsAnon = (hasOwn(x, 'anon') && x.anon !== false && x.anon != null)
            || (hasOwn(x, 'anonHandle') && x.anonHandle !== '' && x.anonHandle != null);
        const vr = validateAnonHandle(host, m, x.anonHandle, { requested: wantsAnon, allowAnon });
        if (!vr.ok) return { handled: true, ok: false };
        const anonHandle = vr.handle;
        const boardId = cleanLine(x.board, 64);
        if (!boardId || isBadKey(boardId)) return { handled: true, ok: false };
        const boards = Array.isArray(data.boards) ? data.boards : [];
        const bIdx = boards.findIndex(z => isPlain(z) && z.id === boardId);
        if (bIdx < 0) return { handled: true, ok: false };
        const b = boards[bIdx];
        const appKey = AB.normalizeAppId(d.appId || p.id || '');
        const appHash = passHashOf(p.levers);
        const bHash = passHashOf(b);
        const isGated = !!(appHash || bHash || b.gated);
        const bUnlockKey = bHash ? `b:${b.id != null && String(b.id) !== '' ? String(b.id) : String(bIdx)}:${bHash}` : '';
        const hasUnlocked = uid => {
            const ph = (m && isPlain(m.phones) && hasOwn(m.phones, uid)) ? m.phones[uid] : null;
            const st = (ph && isPlain(ph.appState) && appKey && hasOwn(ph.appState, appKey)) ? ph.appState[appKey] : null;
            const list = (isPlain(st) && Array.isArray(st.unlockedBoards)) ? st.unlockedBoards.map(String) : [];
            if (appHash && !list.includes(`app:${appHash}`)) return false;
            if (b.gated && !bHash) return false;
            if (bHash && !list.includes(bUnlockKey)) return false;
            return true;
        };
        if (isGated && !hasUnlocked(pov)) return { handled: true, ok: false };
        let knowers = ['public'];
        if (isGated) {
            const unlockedIds = Object.keys((m && isPlain(m.phones)) ? m.phones : {})
                .map(safeOwnerId)
                .filter(uid => uid && hasUnlocked(uid) && !(m && isPlain(m.cast) && hasOwn(m.cast, uid) && isHiddenChar(m.cast[uid])));
            if (anonHandle) {
                knowers = unlockedIds.length > 1 ? unlockedIds : ['narrator'];
            } else {
                knowers = unlockedIds.length ? [...new Set([pov, ...unlockedIds])] : [pov];
            }
        }
        const tags = Array.isArray(x.tags)
            ? [...new Set(x.tags.map(t => cleanLine(String(t || '').replace(/^#+/, ''), 20)).filter(Boolean))].slice(0, 5)
            : [];
        const sample = `${typeof x.title === 'string' ? x.title : ''}\n${typeof x.text === 'string' ? x.text : ''}\n${tags.join(' ')}`;
        const aud = isGated ? (knowers.includes('narrator') ? [pov] : knowers) : [];
        if (hasPovSpoiler(host, m, aud, sample, { isPublic: !isGated })) return { handled: true, ok: false };
        return { handled: false, anonHandle, tags, pinned: x.pinned === true, knowers, isGated };
    }
    if (d.kind === 'score') {
        if (typeof x.score !== 'number' || !Number.isFinite(x.score)) return { handled: true, ok: false };
        const g = cleanLine(x.game, 16).toLowerCase();
        return { handled: false, game: GAME_VARIANTS.includes(g) ? g : 'tap' };
    }
    if (d.kind === 'order') {
        const id = cleanId(x.id, 64) || makeUid('ord');
        if (Array.isArray(data.orders) && data.orders.some(o => isPlain(o) && String(o.id || '') === id)) {
            return { handled: true, ok: false };
        }
        const rawSt = (hasOwn(x, 'status') && x.status != null && x.status !== '') ? cleanLine(x.status, 40).toLowerCase() : 'placed';
        if (rawSt !== 'placed') return { handled: true, ok: false };
        const hasWalletCap = AB.listCapabilityNamespaces().some(c => c && c.namespace === 'wallet');
        const paidVia = (x.paidVia === 'wallet' && hasWalletCap) ? 'wallet' : (x.paidVia === 'unlinked' ? 'unlinked' : '');
        return { handled: false, id, paidVia, status: 'placed' };
    }
    return { handled: false };
}

/** Log legacy/direct `d.phx` actions into `m.acts` (called only after auth, lock, and action gates pass). */
export function logPhoneAct(host, d) {
    const m = host.mem();
    const pov = safeOwnerId(host.state && host.state.pop && host.state.pop.pov);
    if (!m || !pov || !isPlain(d)) return null;
    const map = Object.assign(Object.create(null), { send: 'text', call: 'call', post: 'post', search: 'search', snap: 'photo', app: 'app' });
    const what = hasOwn(map, d.phx) ? map[d.phx] : '';
    if (!what) return null;
    if (what === 'app') {
        if (d.kind === 'save' || d.kind === 'console') return null;
        if (d.kind === 'post' && isPlain(d.data) && (d.data.anon || (hasOwn(d.data, 'anonHandle') && d.data.anonHandle !== '' && d.data.anonHandle != null))) return null;
    }
    if (what === 'search') {
        const st = getOwnerAppState(m, pov);
        if (d.incognito === true || (st && st.browser && st.browser.incognito)) return null;
    }
    let to = [];
    if (what === 'text') {
        try {
            const th = host.currentChatInfo().th;
            to = th && th.chat ? th.chat.members.filter(x => x !== pov) : [];
        } catch (e) { /* ignore */ }
    } else if (what === 'call' && d.cid) {
        const cid = safeOwnerId(d.cid);
        if (cid) to = [cid];
    }
    const op = what === 'photo' ? 'snap' : '';
    return recordAct(m, { what, who: pov, to, app: d.app || d.appId || '', op });
}

/* ------------------------------------------------------------------ Weather API Wrappers */

function collectWeatherAreas(host, m, ownerId = '') {
    const areas = [];
    const seen = new Set();
    const push = raw => {
        const a = cleanLine(raw, 80);
        const k = a.toLowerCase();
        if (!a || isBadKey(a) || isBadKey(k) || seen.has(k)) return;
        if (hasPovSpoiler(host, m, ownerId ? [ownerId] : [], a, { isPublic: !ownerId })) return;
        seen.add(k);
        areas.push(a);
    };
    if (host.state.des && host.state.des.location) push(host.state.des.location);
    const lib = host.library ? host.library() : {};
    const world = Object.assign({}, lib.world || {}, (m && m.world) || {});
    for (const loc of Array.isArray(world.locations) ? world.locations : []) {
        if (isPlain(loc) && loc.label) push(loc.label);
    }
    for (const c of Object.values((m && isPlain(m.cast) ? m.cast : {}))) {
        if (!isPlain(c) || c.pending || isHiddenChar(c) || !c.area) continue;
        push(c.area);
    }
    if (m && isPlain(m.weather) && isPlain(m.weather.areaDays)) {
        for (const ak of Object.keys(m.weather.areaDays)) push(ak);
    }
    return areas.slice(0, 24);
}

export function getWeatherModelWith(host, opts = {}) {
    const m = host.mem();
    const s = host.S();
    if (!m || !s.weather || s.weather.enabled === false) return null;
    const o = isPlain(opts) ? opts : {};
    const oid = o.ownerId ? safeOwnerId(o.ownerId) : '';
    const st = oid ? getOwnerAppState(m, oid) : null;
    const w = isPlain(m.weather) ? m.weather : {};
    const today = (typeof o.date === 'string' && WX.parseIso(o.date)) ? o.date : host.storyDate();
    const lib = host.library ? host.library() : {};
    const world = Object.assign({}, lib.world || {}, m.world || {});
    const units = (o.units === 'C' || o.units === 'F') ? o.units : ((st && st.weatherUnit) || s.weather.units || 'C');
    const area = typeof o.area === 'string' ? o.area : ((st && st.weatherArea) || '');
    const climate = (s.weather.climate && s.weather.climate !== 'auto') ? s.weather.climate : (w.climate || 'temperate');
    const primaryLoc = (host.state.des && host.state.des.location) || '';
    return WX.buildWeatherModel(w, {
        today,
        time: typeof o.time === 'string' ? o.time : ((m.clock && m.clock.time) || ''),
        units,
        climate,
        hemisphere: s.weather.hemisphere || 'north',
        multiDayStorms: !!s.weather.multiDayStorms,
        location: primaryLoc,
        area,
        areas: collectWeatherAreas(host, m, oid),
        seed: (host.state.store && host.state.store.chatId) || m.chatId || '',
        dayStartHour: world.dayStartHour ?? 7,
        nightStartHour: world.nightStartHour ?? 18,
    });
}

export function setWeatherDayWith(host, date, patch) {
    const m = host.mem();
    if (!m || !WX.parseIso(date) || !isPlain(patch)) return null;
    const w = m.weather = isPlain(m.weather) ? m.weather : {};
    const prevSig = typeof w.sig === 'string' && w.sig ? w.sig : NOTIF.weatherSignature(w);
    const primaryLocation = (host.state.des && host.state.des.location) || '';
    const res = WX.setWeatherDay(w, date, patch, { area: patch.area || '', primaryLocation });
    if (!res) return null;
    NOTIF.syncWeatherSeq(m, { prevSig, baselineIfUnset: false });
    saveAndRefresh(host, { rebuild: true, inject: true, refresh: true });
    return res;
}

export function clearWeatherDayWith(host, date, opts = {}) {
    const m = host.mem();
    if (!m || !isPlain(m.weather) || !WX.parseIso(date)) return false;
    const o = isPlain(opts) ? opts : {};
    const prevSig = typeof m.weather.sig === 'string' && m.weather.sig ? m.weather.sig : NOTIF.weatherSignature(m.weather);
    const primaryLocation = (host.state.des && host.state.des.location) || '';
    const removed = WX.clearWeatherDay(m.weather, date, { area: o.area || '', primaryLocation });
    if (!removed) return false;
    const areaNorm = cleanLine(o.area || '', 80).toLowerCase();
    const isPrimary = !areaNorm
        || (primaryLocation && areaNorm === cleanLine(primaryLocation, 80).toLowerCase())
        || (m.weather.location && areaNorm === cleanLine(m.weather.location, 80).toLowerCase());
    if (isPrimary && typeof host.runWeather === 'function') host.runWeather(true, { silent: true });
    NOTIF.syncWeatherSeq(m, { prevSig, baselineIfUnset: false });
    saveAndRefresh(host, { rebuild: true, inject: true, refresh: true });
    return true;
}

export function setWeatherCustomConditionsWith(host, list) {
    const m = host.mem();
    if (!m || !Array.isArray(list)) return null;
    const w = m.weather = isPlain(m.weather) ? m.weather : {};
    w.customConditions = WX.sanitizeCustomConditions(list);
    saveAndRefresh(host, { rebuild: true, inject: true, refresh: true });
    return w.customConditions.map(c => Object.assign({}, c));
}

/* ------------------------------------------------------------------ Hotlines CRUD */

export function getHotlinesWith(host, opts = {}) {
    const m = host.mem();
    if (!m) return [];
    const o = isPlain(opts) ? opts : {};
    if (o.publicOnly || o.ownerId) {
        const oid = safeOwnerId(o.ownerId || '');
        const snooping = o.snooping === true || (!!oid && isSnooping(host.state));
        return PI.publicHotlinesFor(m, oid, { hasSpoiler: t => hasPovSpoiler(host, m, oid ? [oid] : [], t, { isPublic: !oid }), snooping });
    }
    return PI.normalizeHotlines(m.hotlines).map(h => Object.assign({}, h, { responses: h.responses.slice(), dialedBy: h.dialedBy.slice() }));
}

export function saveHotlineWith(host, raw) {
    const m = host.mem();
    if (!m || !isPlain(raw)) return null;
    const list = PI.normalizeHotlines(m.hotlines);
    const now = Date.now();
    const rawId = cleanId(raw.id, 64);
    const idx = rawId ? list.findIndex(h => h.id === rawId) : -1;
    const prev = idx >= 0 ? list[idx] : null;
    const merged = Object.assign({}, prev || {}, raw, {
        id: prev ? prev.id : (rawId || makeUid('hl')),
        dialedBy: prev && !Array.isArray(raw.dialedBy) ? prev.dialedBy : raw.dialedBy,
        dialedCount: prev && raw.dialedCount == null ? prev.dialedCount : raw.dialedCount,
        createdAt: prev ? (prev.createdAt || now) : now,
        updatedAt: now,
    });
    const norm = PI.normalizeHotline(merged);
    if (!norm) return null;
    const dup = list.findIndex((h, i) => i !== idx && h.normNumber === norm.normNumber);
    if (dup >= 0) return null;
    if (idx >= 0) list[idx] = norm;
    else {
        if (list.length >= STORE_CAPS.hotlines) return null;
        list.push(norm);
    }
    m.hotlines = list;
    saveAndRefresh(host, { rebuild: true, refresh: true });
    return Object.assign({}, norm, { responses: norm.responses.slice(), dialedBy: norm.dialedBy.slice() });
}

export function deleteHotlineWith(host, id) {
    const m = host.mem();
    const cid = cleanId(id, 64);
    if (!m || !cid || !Array.isArray(m.hotlines)) return false;
    const before = m.hotlines.length;
    m.hotlines = m.hotlines.filter(h => !(h && h.id === cid));
    if (m.hotlines.length === before) return false;
    saveAndRefresh(host, { rebuild: true, refresh: true });
    return true;
}

/* ------------------------------------------------------------------ Calendar Schedule (onAppSchedule) */

export function onAppScheduleWith(host, ownerId, payload, opts = {}) {
    const m = host.mem();
    const oid = safeOwnerId(ownerId);
    if (!m || !oid || !isPlain(payload)) return { ok: false, error: 'Invalid schedule request.' };
    const o = isPlain(opts) ? opts : {};
    const appId = slugId(o.appId || payload.appId || 'calendar') || 'calendar';
    if (appId !== 'calendar' && appId !== 'jobs') return { ok: false, error: 'Unsupported schedule app.' };
    m.appSchedule = Array.isArray(m.appSchedule) ? m.appSchedule : [];
    m.events = Array.isArray(m.events) ? m.events : [];
    const op = cleanLine(payload.op || (payload.cancel ? 'delete' : 'save'), 16).toLowerCase();
    if (!['create', 'update', 'save', 'delete', 'cancel'].includes(op)) return { ok: false, error: 'Unknown schedule operation.' };
    const rawId = cleanId(payload.id, 160);
    const matches = (it, q) => !!(isPlain(it) && q && (it.id === q || it.evId === q));
    const sameOwnerApp = it => isPlain(it) && it.owner === oid && (it.appId === appId || AB.appSourceIdOf(it) === appId);

    if (op === 'delete' || op === 'cancel') {
        if (!rawId) return { ok: false, error: 'Missing event ID.' };
        const mine = m.appSchedule.find(it => sameOwnerApp(it) && matches(it, rawId));
        if (!mine) {
            const other = m.appSchedule.find(it => matches(it, rawId));
            return { ok: false, error: other ? 'Cannot delete an event owned by another phone or app.' : 'Event not found.' };
        }
        mine.status = 'cancelled';
        if (mine.evId) m.events = m.events.filter(ev => !(isPlain(ev) && ev.id === mine.evId && !ev.runs && AB.appSourceIdOf(ev) === appId));
        if (o.save !== false) saveAndRefresh(host, { rebuild: true, refresh: o.refresh !== false });
        return { ok: true, id: mine.id, evId: mine.evId, status: 'cancelled' };
    }

    const title = cleanLine(payload.title, 140);
    if (!title) return { ok: false, error: 'Title is required.' };
    const date = typeof payload.date === 'string' && WX.parseIso(payload.date.trim()) ? payload.date.trim() : '';
    const dayRaw = payload.day != null && payload.day !== '' ? Number(payload.day) : NaN;
    let day = Number.isFinite(dayRaw) && dayRaw >= 1 ? Math.min(99999, Math.round(dayRaw)) : null;
    if (!date && day == null && typeof payload.date === 'string') {
        const dm = /^day\s*(\d+)$/i.exec(payload.date.trim());
        if (dm) day = Math.min(99999, Math.max(1, +dm[1]));
    }
    if (!date && day == null) return { ok: false, error: 'Provide a valid YYYY-MM-DD date or story day.' };
    const timeRaw = cleanLine(payload.time, 16);
    const tm = /^(\d{1,2}):(\d{2})$/.exec(timeRaw);
    const time = (tm && +tm[1] <= 23 && +tm[2] <= 59) ? `${tm[1].padStart(2, '0')}:${tm[2]}` : '';
    const id = rawId || makeUid('cal');
    const rawSlug = String(id).toLowerCase().replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '');
    const idPart = rawSlug.length > 40 ? `${rawSlug.slice(0, 32)}-${hash32(id)}` : (rawSlug || hash32(id));
    const evId = `app-${appId}-${oid}-${idPart}`;
    const existing = m.appSchedule.find(it => sameOwnerApp(it) && (matches(it, id) || it.evId === evId));
    if (!existing) {
        const foreign = m.appSchedule.find(it => isPlain(it) && !sameOwnerApp(it) && (it.evId === id || it.evId === evId || (appId === 'calendar' && op === 'update' && it.id === id)));
        if (foreign) return { ok: false, error: 'Cannot overwrite an event owned by another phone or app.' };
        if (op === 'update') return { ok: false, error: 'Event not found.' };
        while (m.appSchedule.length >= 200) {
            const ci = m.appSchedule.findIndex(x => !isPlain(x) || x.status === 'cancelled');
            if (ci < 0) break;
            m.appSchedule.splice(ci, 1);
        }
        if (m.appSchedule.length >= 200) return { ok: false, error: 'Calendar schedule is full (200 items max).' };
    }
    const effId = existing ? existing.id : id;
    const effEvId = existing && existing.evId ? existing.evId : evId;
    const rawWith = (hasOwn(payload, 'with') && Array.isArray(payload.with))
        ? payload.with
        : (existing && Array.isArray(existing.with) ? existing.with : []);
    const withIds = [...new Set(rawWith.map(safeOwnerId).filter(x => x && x !== oid && !isBlockedEitherWay(m, oid, x) && !(isPlain(m.cast) && hasOwn(m.cast, x) && isHiddenChar(m.cast[x]))))].slice(0, 12);
    const details = cleanText(payload.details || payload.body || '', 600);
    const where = cleanLine(payload.where || '', 100);
    const kind = (hasOwn(payload, 'kind') && payload.kind != null && String(payload.kind).trim() !== '')
        ? cleanLine(payload.kind, 24)
        : ((existing && existing.kind) || (appId === 'jobs' ? 'deadline' : 'personal'));
    const prevEv = m.events.find(x => isPlain(x) && x.id === effEvId && AB.appSourceIdOf(x) === appId);
    const prevRemind = existing
        ? (typeof existing.remind === 'boolean' ? existing.remind : !!(prevEv && !prevEv.runs && prevEv.enabled !== false))
        : false;
    const effRemind = appId === 'calendar'
        ? ((hasOwn(payload, 'remind') && typeof payload.remind === 'boolean') ? payload.remind : prevRemind)
        : false;
    const item = {
        id: effId,
        evId: effEvId,
        appId,
        owner: oid,
        title,
        day,
        date,
        time,
        with: withIds,
        where,
        details,
        kind,
        remind: effRemind,
        status: 'booked',
        source: { appId, owner: oid },
        at: Date.now(),
    };
    m.appSchedule = m.appSchedule.filter(it => isPlain(it) && !(it.evId === effEvId && it.owner === oid));
    m.appSchedule.push(item);
    while (m.appSchedule.length > 200) {
        const ci = m.appSchedule.findIndex(x => !isPlain(x) || x.status === 'cancelled');
        if (ci < 0) break;
        m.appSchedule.splice(ci, 1);
    }
    if (effRemind && appId === 'calendar' && (payload.remind === true || (prevEv && !prevEv.runs))) {
        const when = day != null ? `Day ${day}` : date;
        const who = host.nameOf(oid);
        const ev = newEvent({
            id: effEvId,
            name: `${title} (${who})`,
            type: 'time',
            reach: 'private',
            targets: [oid, ...withIds],
            outputs: ['alert'],
            mode: 'approve',
            chance: 100,
            recurring: false,
            maxRuns: 1,
            cooldownTurns: 0,
            isolated: true,
            noMediaGenerate: true,
            timing: { kind: 'date', when },
            prompt: `${who} scheduled "${title}" for ${when}${time ? ' at ' + time : ''}.${details ? ' Details: ' + details : ''} Send a brief calendar reminder.`,
            source: { appId, app: appId, owner: oid, id: effId, kind: 'schedule' },
        });
        m.events = m.events.filter(x => !(isPlain(x) && x.id === effEvId && AB.appSourceIdOf(x) === appId));
        m.events.push(ev);
    } else if (!effRemind) {
        m.events = m.events.filter(x => !(isPlain(x) && x.id === effEvId && !x.runs && AB.appSourceIdOf(x) === appId));
    }
    if (o.save !== false) saveAndRefresh(host, { rebuild: true, refresh: o.refresh !== false });
    return { ok: true, item, id: effId, evId: effEvId, updated: !!existing };
}

/* ------------------------------------------------------------------ Local Web Search */

function localWebOpts(host, m, oid, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    let tld = o.tld || '';
    if (!tld && typeof host.resolveTheme === 'function') {
        try {
            const rt = host.resolveTheme(oid);
            tld = (rt && ((rt.theme && rt.theme.tld) || rt.tld)) || '';
        } catch (e) { /* ignore */ }
    }
    return {
        worldSheet: typeof host.worldSheet === 'function' ? host.worldSheet() : m.worldSheet,
        loreEntries: Array.isArray(o.loreEntries) ? o.loreEntries : (host.state.activeLore || []),
        newsAppId: appIdForType(host, 'news', 'news'),
        forumAppId: appIdForType(host, 'forum', 'forum'),
        tld: tld || 'com',
        chatId: m.chatId || (host.state.memory && host.state.memory.chatId) || '',
        loreChatAllowed: host.loreChatAllowed || null,
        hasSpoiler: t => hasPovSpoiler(host, m, [oid], t, { isPublic: false }),
        limit: o.limit,
    };
}

export function searchLocalWebWith(host, ownerId, query, opts = {}) {
    const m = host.mem();
    const oid = safeOwnerId(ownerId);
    if (!m || !oid) return [];
    return PI.searchLocalWebDocs(m, oid, query, localWebOpts(host, m, oid, opts));
}

/* ------------------------------------------------------------------ Photos Enrichment & Pop-out Context */

export function enrichPhotoRoll(host, pov, rawEntries, opts = {}) {
    const m = host.mem();
    const oid = safeOwnerId(pov);
    if (!m || !oid) return [];
    const o = isPlain(opts) ? opts : {};
    const nm = o.neverMap || host.photoNeverMap();
    const lib = host.state.media;
    const st = getOwnerAppState(m, oid);
    const favSet = new Set(st.photos.favorites.map(x => x.toLowerCase()));
    const hidSet = new Set(st.photos.hidden.map(x => x.toLowerCase()));
    const purgeSet = new Set(st.photos.purged.map(x => x.toLowerCase()));
    const delMap = new Map(st.photos.deleted.map(d => [d.id.toLowerCase(), d.deletedAt || 0]));
    const cast = isPlain(m.cast) ? m.cast : {};
    const evById = new Map();
    const hiddenEvIds = new Set();
    for (const ev of Array.isArray(m.events) ? m.events : []) {
        if (!isPlain(ev) || !ev.id) continue;
        const eid = String(ev.id);
        if (ev.hideFromMe || ev.redactLog) hiddenEvIds.add(eid);
        else evById.set(eid, ev);
    }
    const evLogById = new Map();
    for (const lg of Array.isArray(m.eventLog) ? m.eventLog : []) {
        if (!isPlain(lg)) continue;
        if (lg.hideFromMe || lg.redactLog) {
            if (lg.eventId) hiddenEvIds.add(String(lg.eventId));
            if (Array.isArray(lg.eventIds)) for (const x of lg.eventIds) if (x) hiddenEvIds.add(String(x));
            continue;
        }
        if (lg.eventId) evLogById.set(String(lg.eventId), lg);
        if (Array.isArray(lg.eventIds)) for (const x of lg.eventIds) if (x && !evLogById.has(String(x))) evLogById.set(String(x), lg);
    }
    const seen = new Set();
    const out = [];
    const safe = t => !t || !hasPovSpoiler(host, m, [oid], t, { isPublic: false });
    const addRow = (entry, extra = {}) => {
        if (!isPlain(entry) || !entry.img) return;
        const img = String(entry.img).trim();
        if (!img) return;
        const res = resolveMediaRef(host, img);
        if (extra.checkGate && (!res || res.blocked)) return;
        const it = (res && res.it) || (lib ? ((lib.resolve && lib.resolve(img, { includeHidden: true })) || (lib.byId && lib.byId.get(img)) || (lib.byKey && lib.byKey.get(img))) : null);
        const keys = [...new Set([img, ...(res && Array.isArray(res.cands) ? res.cands : []), it && it.id, it && it.key, it && it.assetId].filter(Boolean).map(x => String(x).toLowerCase()))];
        if (keys.some(k => seen.has(k))) return;
        if (keys.some(k => purgeSet.has(k))) return;
        if (extra.checkGate) {
            if (!canViewerSeeImg(host, img, oid, { neverMap: nm, allowHidden: true, allowDeleted: true, allowUnindexed: true })) return;
        }
        keys.forEach(k => seen.add(k));
        const favorite = keys.some(k => favSet.has(k));
        const userHidden = keys.some(k => hidSet.has(k));
        const delKey = keys.find(k => delMap.has(k));
        const deleted = !!delKey;
        const deletedAt = deleted ? delMap.get(delKey) : null;
        let customCap = '';
        for (const k of [img, it && it.id, it && it.assetId, it && it.key].filter(Boolean)) {
            if (hasOwn(st.photos.captions, k)) { customCap = st.photos.captions[k]; break; }
        }
        const people = [];
        const subjectIds = [];
        const rawSubs = it ? [...(Array.isArray(it.subjects) ? it.subjects : []), ...(Array.isArray(it.subjectIds) ? it.subjectIds : [])] : [];
        const seenSub = new Set();
        for (const sr of rawSubs) {
            const cid = safeOwnerId(AM.resolveCharRef(m, sr) || sr);
            if (!cid || seenSub.has(cid)) continue;
            const c = hasOwn(cast, cid) ? cast[cid] : null;
            if (c && isHiddenChar(c)) continue;
            const label = cleanLine((c && (c.name || c.handle)) || cid, 60);
            if (!label || !safe(label)) continue;
            seenSub.add(cid);
            subjectIds.push(cid);
            people.push({ id: cid, label });
        }
        const events = [];
        const rawEvs = it ? [...(Array.isArray(it.eventIds) ? it.eventIds : []), it.eventId].filter(Boolean) : [];
        const seenEv = new Set();
        for (const er of rawEvs) {
            const eid = cleanId(er, 64);
            if (!eid || seenEv.has(eid) || hiddenEvIds.has(eid)) continue;
            const ev = evById.get(eid);
            const lg = evLogById.get(eid);
            if ((ev && (ev.redactLog || ev.hideFromMe)) || (lg && (lg.redactLog || lg.hideFromMe))) continue;
            if (lg && Array.isArray(lg.knowers) && !lg.knowers.includes('public') && !lg.knowers.map(safeOwnerId).includes(oid)) continue;
            if (ev && !lg && ev.reach === 'private' && Array.isArray(ev.targets) && ev.targets.length && !ev.targets.map(safeOwnerId).includes(oid)) continue;
            const rawLbl = (ev && ev.name) || (lg && lg.name) || '';
            if (!rawLbl || !safe(rawLbl)) continue;
            seenEv.add(eid);
            events.push({ id: eid, label: cleanLine(rawLbl, 80) });
        }
        const tags = it && Array.isArray(it.tags) ? it.tags.map(t => cleanLine(t, 32)).filter(t => t && safe(t)).slice(0, 16) : [];
        const modeTag = tags.find(t => t.startsWith('cam:'));
        const faceTag = tags.find(t => t.startsWith('facing:'));
        const loc = cleanLine(entry.location || (it && Array.isArray(it.situation) ? it.situation.join(', ') : ''), 100);
        const byId = safeOwnerId(entry.by || '');
        const byHidden = !!(byId && byId !== oid && hasOwn(cast, byId) && isHiddenChar(cast[byId]));
        const safeBy = byHidden ? '' : cleanLine(entry.by || '', 48);
        const rawCap = customCap || entry.caption || '';
        const safeCap = safe(rawCap) ? rawCap : '';
        const safeSharedWith = Array.isArray(entry.sharedWith)
            ? entry.sharedWith.map(safeOwnerId).filter(x => x && x !== oid && !(hasOwn(cast, x) && isHiddenChar(cast[x])) && safe(x))
            : undefined;
        const safeWhere = Array.isArray(entry.where)
            ? entry.where.map(w => cleanLine(w, 80)).filter(w => w && safe(w))
            : entry.where;
        const exif = {
            stamp: cleanLine(entry.stamp || '', 48),
            day: entry.day != null ? entry.day : null,
            date: cleanLine(entry.date || '', 16),
            location: safe(loc) ? loc : '',
            kind: cleanLine((it && it.kind) || 'photo', 24),
            mode: modeTag ? modeTag.slice(4) : '',
            facing: faceTag ? faceTag.slice(7) : '',
            by: safe(safeBy) ? safeBy : '',
            share: cleanLine((it && it.share) || '', 16),
            tags,
        };
        const row = Object.assign({}, entry, {
            id: (it && it.id) || img,
            key: (it && it.key) || '',
            assetId: (it && it.assetId) || '',
            by: byHidden ? '' : entry.by,
            caption: safeCap,
            where: safeWhere,
            favorite,
            shared: entry.tag === 'Shared with them' || entry.tag === 'Received',
            people,
            subjectIds,
            events,
            exif,
        });
        if (safeSharedWith !== undefined) row.sharedWith = safeSharedWith;
        if (userHidden) { row.hidden = true; row.userHidden = true; }
        if (deleted) { row.deleted = true; row.deletedAt = deletedAt; }
        delete row.narrativeNote;
        delete row.prompt;
        delete row.onViewed;
        out.push(row);
    };

    for (const r of Array.isArray(rawEntries) ? rawEntries : []) addRow(r);
    // Merge & dedupe owner's feeds.gallery entries (including string/array legacy entries).
    const ph = isPlain(m.phones) && hasOwn(m.phones, oid) ? m.phones[oid] : null;
    const galId = appIdForType(host, 'gallery', 'gallery');
    const galFeed = ph && isPlain(ph.feeds) && hasOwn(ph.feeds, galId) && Array.isArray(ph.feeds[galId]) ? ph.feeds[galId] : [];
    for (const g of galFeed) {
        if (!g) continue;
        const img = typeof g === 'string' ? g : (Array.isArray(g) ? g[0] : g.img);
        const cap = isPlain(g) ? (g.caption || g.title || '') : (Array.isArray(g) ? g[1] || '' : '');
        if (!img) continue;
        addRow({ img: String(img), by: isPlain(g) && g.by ? slugId(g.by) : oid, caption: cap, stamp: isPlain(g) ? (g.stamp || '') : '', order: -1, tag: 'Saved', where: [] }, { checkGate: true });
    }
    return out.filter(p => (o.includeDeleted || !p.deleted) && (o.includeHidden || !p.userHidden));
}

function scrubForumAnon(it) {
    if (!isPlain(it)) return it;
    const cp = Object.assign({}, it);
    delete cp.realBy; delete cp.authorId; delete cp.ownerId;
    if (Array.isArray(cp.comments)) {
        cp.comments = cp.comments.map(c => {
            if (!isPlain(c)) return c;
            const cc = Object.assign({}, c);
            delete cc.realBy; delete cc.authorId; delete cc.ownerId;
            return cc;
        });
    }
    return cp;
}

function scrubFeedItemImages(host, it, viewerId, { neverMap = null, isMediaFeed = false, dedupeKeys = null, stripAnon = false } = {}) {
    const imgOk = ref => canViewerSeeImg(host, String(ref || ''), viewerId, { neverMap, allowUnindexed: true });
    if (isMediaFeed) {
        if (!it) return null;
        if (isPlain(it) && (it.purged || it.deleted || it.deletedAt != null || it.status === 'deleted' || it.hidden || it.userHidden)) return null;
        const img = typeof it === 'string' ? it : (Array.isArray(it) ? it[0] : (isPlain(it) ? it.img : ''));
        const raw = typeof img === 'string' ? img.trim() : '';
        if (!raw) return isPlain(it) ? it : null;
        if (!imgOk(raw)) return null;
        if (dedupeKeys) {
            const aliases = photoAliasKeys(host, raw);
            if (aliases.some(k => dedupeKeys.has(k))) return null;
        }
        return it;
    }
    if (!isPlain(it)) return it;
    let cp = stripAnon ? scrubForumAnon(it) : it;
    const ensureCopy = () => { if (cp === it) cp = Object.assign({}, it); return cp; };
    if (cp.img && !imgOk(cp.img)) { ensureCopy(); delete cp.img; }
    if (isPlain(cp.shared) && cp.shared.img && !imgOk(cp.shared.img)) {
        ensureCopy();
        cp.shared = Object.assign({}, cp.shared, { img: '' });
    }
    if (Array.isArray(cp.comments) && cp.comments.some(c => isPlain(c) && c.img)) {
        let changed = false;
        const nextC = cp.comments.map(c => {
            if (!isPlain(c) || !c.img || imgOk(c.img)) return c;
            changed = true;
            const cc = Object.assign({}, c);
            delete cc.img;
            return cc;
        });
        if (changed) { ensureCopy(); cp.comments = nextC; }
    }
    if (Array.isArray(cp.attachments) && cp.attachments.some(a => isPlain(a) && a.img)) {
        let changed = false;
        const nextA = [];
        for (const a of cp.attachments) {
            if (!isPlain(a) || !a.img || imgOk(a.img)) { nextA.push(a); continue; }
            changed = true;
            if (a.kind === 'image' || a.kind === 'photo') continue;
            const ac = Object.assign({}, a, { img: '' });
            if (ac.name && String(ac.name).trim().toLowerCase() === String(a.img).trim().toLowerCase()) ac.name = '';
            nextA.push(ac);
        }
        if (changed) { ensureCopy(); cp.attachments = nextA; }
    }
    return cp;
}

function mediaFeedIds(host) {
    const galleryId = appIdForType(host, 'gallery', 'gallery');
    const cameraId = appIdForType(host, 'camera', 'camera');
    return { galleryId, cameraId, set: new Set([galleryId, cameraId, 'gallery', 'camera']) };
}

/** Merge & scrub a phone's private + public feeds (nested images, media-feed gating, forum anon fields, custom social/forum IDs). */
export function scrubPhoneFeeds(host, pov, ph, pub) {
    const m = host.mem();
    const oid = safeOwnerId(pov) || String(pov || '');
    const nv = typeof host.photoNeverMap === 'function' ? host.photoNeverMap() : {};
    const socialId = appIdForType(host, 'social', 'social');
    const forumId = appIdForType(host, 'forum', 'forum');
    const mf = mediaFeedIds(host);
    const scrubList = (k, items) => {
        if (!Array.isArray(items)) return items;
        const isMedia = mf.set.has(k);
        const stripAnon = k === forumId || k === 'forum';
        const out = [];
        for (const it of items) {
            const sc = scrubFeedItemImages(host, it, oid, { neverMap: nv, isMediaFeed: isMedia, stripAnon });
            if (isMedia && sc === null) continue;
            out.push(sc);
        }
        return out;
    };
    const feeds = {};
    for (const [k, items] of Object.entries((ph && isPlain(ph.feeds)) ? ph.feeds : {})) {
        if (isBadKey(k)) continue;
        feeds[k] = scrubList(k, items);
    }
    if (isPlain(pub) && Object.keys(pub).length) {
        const castRow = (m && isPlain(m.cast) && hasOwn(m.cast, oid) && isPlain(m.cast[oid])) ? m.cast[oid] : {};
        const area = String(castRow.area || '').toLowerCase().trim();
        const near = it => NOTIF.isNearArea(it, area);
        for (const [k, items] of Object.entries(pub)) {
            if (isBadKey(k) || !Array.isArray(items)) continue;
            const isSoc = k === socialId || k === 'social';
            const isFor = k === forumId || k === 'forum';
            const merged = [...(Array.isArray(feeds[k]) ? feeds[k] : []), ...scrubList(k, items.filter(near))];
            feeds[k] = (isSoc ? sortFeedChronological(merged) : merged).slice(isFor ? -FORUM_FEED_CAP : -PUBLIC_FEED_CAP);
        }
    }
    return feeds;
}

/** Scrub `extraFeeds` for inline chat frames (no PINs/locked note bodies, gallery dedupe, media/nested-img gating). */
export function scrubInlineFeeds(host, pov, rawFeeds, allRoll = []) {
    const m = host.mem();
    const oid = safeOwnerId(pov);
    if (!m || !oid || !isPlain(rawFeeds)) return {};
    const nm = typeof host.photoNeverMap === 'function' ? host.photoNeverMap() : {};
    const notesId = appIdForType(host, 'notes', 'notes');
    const forumId = appIdForType(host, 'forum', 'forum');
    const mf = mediaFeedIds(host);
    const rollKeys = new Set();
    for (const p of Array.isArray(allRoll) ? allRoll : []) {
        if (!p) continue;
        for (const k of [p.img, p.id, p.key, p.assetId]) if (k) rollKeys.add(String(k).toLowerCase());
    }
    const out = {};
    for (const [k, items] of Object.entries(rawFeeds)) {
        if (isBadKey(k)) continue;
        if (!Array.isArray(items)) { out[k] = items; continue; }
        const isGal = k === mf.galleryId || k === 'gallery';
        const isMedia = mf.set.has(k);
        const stripAnon = k === forumId || k === 'forum';
        const list = [];
        for (const it of items) {
            const sc = scrubFeedItemImages(host, it, oid, { neverMap: nm, isMediaFeed: isMedia, dedupeKeys: isGal ? rollKeys : null, stripAnon });
            if (isMedia && sc === null) continue;
            list.push(sc);
        }
        out[k] = list;
    }
    const canSeeImg = (ref, vid, opts) => canViewerSeeImg(host, ref, vid || oid, { neverMap: nm, isPublic: !!(opts && opts.isPublic) });
    const legacyNotes = hasOwn(rawFeeds, notesId) && Array.isArray(rawFeeds[notesId]) ? rawFeeds[notesId] : [];
    const pub = PI.publicAppStateFor(m, oid, { unlockedNotes: new Set(), canSeeImg, legacyNotes, snooping: false });
    if (pub.notes.items.length || hasOwn(out, notesId)) {
        out[notesId] = pub.notes.items.map(n => Object.assign({}, n, { body: n.locked ? '' : n.body }));
    }
    return out;
}

export function buildPopoutAppContext(host, pov, { passLocked = false, isLocked = false, ph = null, allRoll = [], povTheme = null, appList = [], th = null } = {}) {
    const m = host.mem();
    const oid = safeOwnerId(pov);
    if (isLocked) clearTransientForPov(host.state, oid);
    if (!m || !oid || passLocked) {
        return {
            extraFeeds: {},
            photoRoll: [],
            interactions: null,
            appData: null,
            calendarItems: [],
            photoAlbums: null,
            contactsModel: null,
            workModel: null,
            mailModel: null,
            notesModel: null,
            socialStories: [],
            hotlines: [],
            shareTargets: [],
            shareArcs: [],
            weatherModel: null,
            snooping: false,
            feedPageSize: PI.FEED_PAGE_SIZE,
        };
    }
    const snooping = isSnooping(host.state);
    const nm = host.photoNeverMap();
    const canSeeImg = (ref, vid, opts) => canViewerSeeImg(host, ref, vid || oid, { neverMap: nm, isPublic: !!(opts && opts.isPublic) });
    const hasSpoiler = t => hasPovSpoiler(host, m, [oid], t, { isPublic: false });
    const rawFeeds = (ph && isPlain(ph.feeds)) ? ph.feeds : {};
    const notesId = appIdForType(host, 'notes', 'notes');
    const socialId = appIdForType(host, 'social', 'social');
    const mf = mediaFeedIds(host);
    const mailId = appIdForType(host, 'mail', 'mail');
    const workId = appIdForType(host, 'login', 'work');
    const calId = appIdForType(host, 'calendar', 'calendar');
    const forumId = appIdForType(host, 'forum', 'forum');

    const rollKeys = new Set();
    for (const p of Array.isArray(allRoll) ? allRoll : []) {
        if (!p) continue;
        for (const k of [p.img, p.id, p.key, p.assetId]) if (k) rollKeys.add(String(k).toLowerCase());
    }
    const extraFeeds = {};
    for (const [k, items] of Object.entries(rawFeeds)) {
        if (isBadKey(k)) continue;
        if (!Array.isArray(items)) { extraFeeds[k] = items; continue; }
        const isGal = k === mf.galleryId || k === 'gallery';
        const isMedia = mf.set.has(k);
        const stripAnon = k === forumId || k === 'forum';
        const list = [];
        for (const it of items) {
            const sc = scrubFeedItemImages(host, it, oid, { neverMap: nm, isMediaFeed: isMedia, dedupeKeys: isGal ? rollKeys : null, stripAnon });
            if (isMedia && sc === null) continue;
            list.push(sc);
        }
        extraFeeds[k] = list;
    }

    const legacyNotes = hasOwn(rawFeeds, notesId) && Array.isArray(rawFeeds[notesId]) ? rawFeeds[notesId] : [];
    const unlocked = snooping ? new Set() : unlockedSetFor(host.state, oid, false);
    const interactions = PI.publicAppStateFor(m, oid, { unlockedNotes: unlocked, canSeeImg, legacyNotes, snooping });
    // Ensure extraFeeds.notes has no PINs, no deleted notes, and no locked bodies (even for legacy engine.js).
    if (interactions.notes.items.length || hasOwn(extraFeeds, notesId)) {
        extraFeeds[notesId] = interactions.notes.items.map(n => Object.assign({}, n, { body: n.locked && !n.unlocked ? '' : n.body }));
    }
    if (hasOwn(extraFeeds, socialId) && Array.isArray(extraFeeds[socialId])) {
        extraFeeds[socialId] = sortFeedChronological(extraFeeds[socialId]).slice(-PUBLIC_FEED_CAP);
    }
    if (hasOwn(extraFeeds, forumId) && Array.isArray(extraFeeds[forumId])) {
        extraFeeds[forumId] = extraFeeds[forumId].map(scrubForumAnon).slice(-FORUM_FEED_CAP);
    }

    const dev = typeof host.shellHost === 'function' ? PSH.getDeviceStateWith(host.shellHost(), oid) : { passcode: '' };
    const hiddenUnlocked = !snooping && !isLocked && isHiddenUnlocked(host.state, oid);
    const hiddenLocked = !hiddenUnlocked;
    const photoAlbums = PI.buildPhotoAlbums(allRoll);
    const rawHidden = photoAlbums.hidden;
    const rawHiddenCount = rawHidden.length;
    photoAlbums.hidden = hiddenUnlocked ? rawHidden : [];
    photoAlbums.hiddenLocked = hiddenLocked;
    photoAlbums.hiddenUnlocked = hiddenUnlocked;
    photoAlbums.hiddenHasPasscode = !snooping && !!dev.passcode;
    photoAlbums.counts.hidden = snooping ? 0 : rawHiddenCount;
    if (snooping) {
        photoAlbums.deleted = [];
        photoAlbums.counts.deleted = 0;
    } else if (hiddenLocked && Array.isArray(photoAlbums.deleted)) {
        photoAlbums.deleted = photoAlbums.deleted.filter(p => !(p && (p.hidden || p.userHidden || p.locked)));
        photoAlbums.counts.deleted = photoAlbums.deleted.length;
    }
    // Keep interactions.photos aligned with hiddenLocked / snooping without leaking hidden IDs or captions before unlock.
    const rawSt = getOwnerAppState(m, oid);
    const hiddenAliasSet = new Set();
    for (const h of rawSt.photos.hidden) for (const k of photoAliasKeys(host, h)) hiddenAliasSet.add(k);
    for (const p of rawHidden) for (const k of [p.img, p.id, p.key, p.assetId]) if (k) hiddenAliasSet.add(String(k).toLowerCase());
    const deletedAliasSet = new Set();
    for (const d of rawSt.photos.deleted) for (const k of photoAliasKeys(host, d.id)) deletedAliasSet.add(k);
    const isHidRef = ref => photoAliasKeys(host, ref).some(k => hiddenAliasSet.has(k));
    const isDelRef = ref => photoAliasKeys(host, ref).some(k => deletedAliasSet.has(k));
    const canSeePhotoMeta = ref => canViewerSeeImg(host, ref, oid, { neverMap: nm, allowHidden: hiddenUnlocked, allowDeleted: !snooping });
    const metaBlocked = ref => (hiddenLocked && isHidRef(ref)) || (snooping && isDelRef(ref));
    const pubCaps = {};
    for (const [k, v] of Object.entries(rawSt.photos.captions)) {
        if (!metaBlocked(k) && canSeePhotoMeta(k) && !hasSpoiler(v)) pubCaps[k] = v;
    }
    interactions.photos = {
        favorites: rawSt.photos.favorites.filter(id => !metaBlocked(id) && canSeePhotoMeta(id)),
        hidden: hiddenUnlocked ? rawSt.photos.hidden.filter(id => canViewerSeeImg(host, id, oid, { neverMap: nm, allowHidden: true })) : [],
        deleted: snooping ? [] : rawSt.photos.deleted.filter(d => !(hiddenLocked && isHidRef(d.id)) && canViewerSeeImg(host, d.id, oid, { neverMap: nm, allowHidden: hiddenUnlocked, allowDeleted: true })).map(d => ({ id: d.id, deletedAt: d.deletedAt })),
        captions: pubCaps,
    };

    const visibleRoll = photoAlbums.all;
    const weatherModel = getWeatherModelWith(host, { ownerId: oid });
    const lib = host.library ? host.library() : {};
    const groups = mergeStoryGroups(lib.groups, m.groups);
    if (th && th.chat && th.chat.kind === 'group' && !th.chat.vibe) {
        const gHit = groups.find(g => String(g.name).toLowerCase() === String(th.chat.title || '').toLowerCase());
        if (gHit && gHit.vibe) th.chat.vibe = gHit.vibe;
    }
    const knownIds = (th && th.chat && th.chat.kind === 'dm' && Array.isArray(th.chat.members))
        ? th.chat.members.map(safeOwnerId).filter(x => x && x !== oid)
        : [];
    const calendarItems = PI.buildCalendarItems(m, oid, { extraFeeds, calendarAppId: calId, weatherModel, hasSpoiler });
    const contactsModel = PI.buildContactsModel(m, oid, { groups, photoRoll: visibleRoll, hasSpoiler, knownIds });
    const workModel = PI.buildWorkModel(m, oid, { extraFeeds, workAppId: workId, defaultWork: (lib.world && lib.world.defaultWork) || 'Work Portal', hasSpoiler, canSeeImg });
    const subs = typeof host.listAppSubscriptions === 'function' ? host.listAppSubscriptions({ owner: oid }) : [];
    const mailModel = PI.buildMailModel(m, oid, { extraFeeds, mailAppId: mailId, subscriptions: subs, canSeeImg, hasSpoiler, snooping });
    const socialStories = PI.publicStoriesFor(m, oid, { clock: m.clock, canSeeImg, hasSpoiler: t => hasPovSpoiler(host, m, [], t, { isPublic: true }), snooping });
    const hotlines = PI.publicHotlinesFor(m, oid, { hasSpoiler, snooping });
    const appTargets = PT.shareSheetTargets(povTheme, appList);
    const shareArcs = PI.buildShareArcs(m, { hasSpoiler });
    const shareTargets = [
        ...appTargets,
        ...(shareArcs.length ? [{ id: 'clue', label: 'Pin as Clue', icon: '📌' }] : []),
        { id: 'queue', label: 'Story Queue', icon: '🎭' },
        { id: 'copy', label: 'Copy', icon: '📋' },
    ];
    const activeCall = (host.state.liveCalls && hasOwn(host.state.liveCalls, oid)) ? host.state.liveCalls[oid] : null;
    const appData = {
        interactions,
        calendarItems,
        photoAlbums,
        contacts: contactsModel,
        work: workModel,
        mail: mailModel,
        notes: interactions.notes,
        socialStories,
        hotlines,
        shareTargets,
        shareArcs,
        weather: weatherModel,
        activeCall: activeCall ? { callId: activeCall.callId, cid: activeCall.cid, name: activeCall.name, turns: activeCall.turns.slice(), maxTurns: MAX_LIVE_CALL_TURNS } : null,
        snooping,
        feedPageSize: PI.FEED_PAGE_SIZE,
    };
    return {
        extraFeeds,
        photoRoll: visibleRoll,
        interactions,
        appData,
        calendarItems,
        photoAlbums,
        contactsModel,
        workModel,
        mailModel,
        notesModel: interactions.notes,
        socialStories,
        hotlines,
        shareTargets,
        shareArcs,
        weatherModel,
        snooping,
        feedPageSize: PI.FEED_PAGE_SIZE,
    };
}

/* ------------------------------------------------------------------ Social Publishing & Post-Attach */

export function publishPublicSocial(host, pov, appId, item) {
    const m = host.mem();
    const oid = safeOwnerId(pov);
    if (!m || !oid || !isPlain(item)) return null;
    const k = resolveAppKey(host, appId, 'social');
    if (!k) return null;
    if (item.text && hasPovSpoiler(host, m, [], item.text, { isPublic: true })) return null;
    if (item.img && !canViewerSeeImg(host, item.img, oid, { isPublic: true, asSender: true })) return null;
    const cm = clockMeta(m.clock);
    const id = cleanId(item.id || item.postId, 64) || makeUid('soc');
    const row = Object.assign({}, item, {
        id,
        postId: cleanId(item.postId, 64) || id,
        by: oid,
        day: item.day != null ? item.day : cm.day,
        date: item.date || cm.date || undefined,
        time: item.time || cm.time || undefined,
        storyMin: item.storyMin != null ? item.storyMin : cm.storyMin,
        at: item.at || cm.at,
    });
    if (Array.isArray(row.comments)) {
        row.comments = row.comments.filter(c => isPlain(c) && c.text && !hasPovSpoiler(host, m, [], `${c.by || ''}\n${c.text}`, { isPublic: true }));
    }
    const added = host.state.memory.addPublic(k, row);
    if (!added.length && row.manual) {
        // Allow user-authored manual posts with repeated captions (e.g. two different photos).
        const pf = m.publicFeeds || (m.publicFeeds = {});
        const list = Array.isArray(pf[k]) ? pf[k] : (pf[k] = []);
        const prevLen = list.length;
        list.push(row);
        NOTIF.bumpSharedSeq(m, k, 1, { prevLen, items: [row] });
    }
    if (m.publicFeeds && Array.isArray(m.publicFeeds[k])) {
        m.publicFeeds[k] = sortFeedChronological(m.publicFeeds[k]).slice(-PUBLIC_FEED_CAP);
    }
    return row;
}

/** Post an existing public photo (or validated raster upload) to `publicFeeds` verbatim with zero AI calls. */
export async function socialPostPhotoWith(host, pov, appId, text, opts = {}) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const oid = safeOwnerId(pov);
    const k = resolveAppKey(host, appId, 'social');
    if (!m || !oid || !k) return null;
    const o = isPlain(opts) ? opts : {};
    const snap = capturePop(host, oid);
    const cap = cleanText(text || '', 2000);
    if (cap && hasPovSpoiler(host, m, [], cap, { isPublic: true })) {
        toast(host, 'warning', 'Post contains restricted content.');
        return null;
    }
    let imgId = typeof o.imgId === 'string' ? o.imgId.trim() : '';
    if (o.file) {
        const up = await uploadPhotoWith(host, oid, {
            file: o.file,
            caption: cap || 'social post',
            share: 'public',
            stayOnCamera: true,
        }, { kind: 'post', silentShot: true, addToCamera: false });
        if (!alive(host, epoch, m)) return null;
        if (!up || !up.ok || !up.id) {
            if (up && up.error) toast(host, 'warning', up.error);
            return null;
        }
        imgId = up.id;
    }
    if (!imgId) return null;
    if (!canViewerSeeImg(host, imgId, oid, { isPublic: true, asSender: true })) {
        toast(host, 'warning', 'Only public images can be posted to Social.');
        return null;
    }
    const name = host.E().charById(oid).name;
    const postId = makeUid('social');
    const item = publishPublicSocial(host, oid, k, { by: oid, text: cap, likes: 0, img: imgId, postId, manual: true });
    if (!item) return null;
    host.queueStory({ kind: 'post', text: `${name} posted a photo on social media${item.text ? `: "${item.text}"` : ''}.`, chars: [oid], knowers: ['public'], by: oid });
    saveAndRefresh(host, { rebuild: true, refresh: o.refresh !== false, screen: k, snap });
    toast(host, 'success', 'Posted.', '📸 ' + name, { timeOut: 1800 });
    return item;
}

/** Strictly zero-AI photo/caption post picker; tells the frame to clear input ONLY after confirm. */
export async function pickPostPhotoWith(host, pov, appId, text) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const oid = safeOwnerId(pov);
    const snap = capturePop(host, oid);
    if (!m || !oid) return null;
    const k = resolveAppKey(host, appId, 'social');
    if (!k) {
        postIfSamePop(host, snap, { phxPostAttach: { ok: false, clear: false, app: '', error: 'Invalid social app.' } });
        return null;
    }
    const c = host.ctx();
    const e = host.E();
    const esc = host.esc;
    const roll = host.photoRoll(oid).filter(p => p && p.img && canViewerSeeImg(host, p.img, oid, { isPublic: true, asSender: true })).slice(0, 80);
    const box = document.createElement('div');
    box.className = 'phx-postpick';
    box.innerHTML = `<h3>📎 Post a photo as ${esc(e.charById(oid).name)}</h3><small>Posted exactly as you write it. No AI call, no new picture.</small>
      <label>Caption <textarea class="text_pole" rows="2" data-pp-cap>${esc(text || '')}</textarea></label>
      <div class="phx-pp-grid">${roll.map(p => `<button class="phx-pp-cell" data-pp-img="${esc(p.img)}" title="${esc(p.caption || '')}" style="background-image:url('${esc(host.cssUrl(e.photoUrl(p.img, p.by)))}')"></button>`).join('') || '<small>No public photos on this phone yet.</small>'}</div>
      <label class="menu_button" style="display:inline-block">⬆ From my device <input type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif,image/bmp" data-pp-file hidden></label> <small data-pp-fname></small>`;
    let chosen = '', file = null;
    box.addEventListener('click', ev => {
        const b = ev.target.closest('[data-pp-img]');
        if (!b) return;
        ev.preventDefault();
        chosen = b.dataset.ppImg; file = null;
        box.querySelectorAll('.phx-pp-cell').forEach(x => x.classList.toggle('is-on', x === b));
        const fn = box.querySelector('[data-pp-fname]'); if (fn) fn.textContent = '';
    });
    box.addEventListener('change', ev => {
        if (!ev.target.matches('[data-pp-file]')) return;
        file = (ev.target.files && ev.target.files[0]) || null;
        chosen = '';
        box.querySelectorAll('.phx-pp-cell').forEach(x => x.classList.remove('is-on'));
        const fn = box.querySelector('[data-pp-fname]'); if (fn) fn.textContent = file ? file.name : '';
    });
    const ok = await c.callGenericPopup(box, c.POPUP_TYPE.CONFIRM, '', { okButton: 'Post', cancelButton: 'Cancel', wide: true, allowVerticalScrolling: true });
    if (!alive(host, epoch, m)) return null;
    if (!ok) {
        postIfSamePop(host, snap, { phxPostAttach: { ok: false, clear: false, cancelled: true, app: k } });
        return null;
    }
    const capEl = box.querySelector('[data-pp-cap]');
    const cap = cleanText(capEl ? capEl.value : (text || ''), 2000);
    if (!chosen && !file) {
        if (!cap) {
            toast(host, 'info', 'Pick a photo or write a caption first.');
            postIfSamePop(host, snap, { phxPostAttach: { ok: false, clear: false, cancelled: false, app: k, error: 'Nothing to post.' } });
            return null;
        }
        if (hasPovSpoiler(host, m, [], cap, { isPublic: true })) {
            const error = 'Post contains restricted content.';
            toast(host, 'warning', error);
            postIfSamePop(host, snap, { phxPostAttach: { ok: false, clear: false, cancelled: false, app: k, error } });
            return null;
        }
        // Strictly no-AI: publish caption verbatim to publicFeeds.
        const name = e.charById(oid).name;
        const item = publishPublicSocial(host, oid, k, { by: oid, text: cap, likes: 0, manual: true });
        if (!item) {
            postIfSamePop(host, snap, { phxPostAttach: { ok: false, clear: false, cancelled: false, app: k, error: 'Could not publish post.' } });
            return null;
        }
        host.queueStory({ kind: 'post', text: `${name} posted on social media: "${cap}".`, chars: [oid], knowers: ['public'], by: oid });
        recordAct(m, { what: 'post', who: oid, app: k, target: item.id });
        postIfSamePop(host, snap, { phxPostAttach: { ok: true, clear: true, app: k, id: item.id } });
        saveAndRefresh(host, { rebuild: true, refresh: true, screen: k, snap });
        toast(host, 'success', 'Posted.', '📸 ' + name, { timeOut: 1800 });
        return item;
    }
    try {
        const item = await host.socialPostPhoto(oid, k, cap, { imgId: chosen, file, refresh: false });
        if (!alive(host, epoch, m)) return null;
        if (item) {
            recordAct(m, { what: 'post', who: oid, app: k, target: item.id || item.postId || '' });
            postIfSamePop(host, snap, { phxPostAttach: { ok: true, clear: true, app: k, id: item.id || item.postId || '' } });
            host.saveMemory();
            host.refreshPopout();
        } else {
            postIfSamePop(host, snap, { phxPostAttach: { ok: false, clear: false, app: k, error: 'Could not attach photo.' } });
        }
        return item;
    } catch (err) {
        if (!isAbort(err) && alive(host, epoch, m)) {
            const msg = safeErr(host, err);
            toast(host, 'error', msg);
            postIfSamePop(host, snap, { phxPostAttach: { ok: false, clear: false, app: k, error: msg } });
        }
        return null;
    }
}

/* ------------------------------------------------------------------ Camera (takePhoto & uploadPhoto) */

export async function takePhotoWith(host, pov, hint = '', opts = {}) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const oid = safeOwnerId(pov);
    const o = isPlain(opts) ? opts : {};
    const snap = capturePop(host, oid);
    const bId = busyIdOf(o, '');
    let busySent = false;
    const sendBusy = (ok, err = '') => {
        if (busySent) return;
        busySent = true;
        postBusy(host, epoch, 'snap', bId, ok, err, { op: 'snap', snap });
    };
    const shaped = PI.shapeCameraPrompt({ name: oid ? host.nameOf(oid) : 'Someone', hint, mode: o.mode, facing: o.facing });
    const emitShot = payload => {
        postIfSamePop(host, snap, { phxShot: Object.assign({ ok: false, url: '', key: '', assetId: '', id: '', caption: '', mode: shaped.mode, facing: shaped.facing, error: '' }, payload) });
    };
    if (!m || !oid) {
        emitShot({ error: 'No active phone.' });
        sendBusy(false, 'No active phone.');
        return null;
    }
    const s = host.S();
    if (!s.images || !s.images.enabled || s.images.backend === 'off') {
        const err = 'Turn on “🎨 Generate pictures” in Phone Sim settings to use the camera.';
        toast(host, 'warning', err, '📷 Phone Sim');
        emitShot({ error: err });
        sendBusy(false, err);
        if (o.stayOnCamera !== true) host.refreshPopout();
        return null;
    }
    let ok = false; let errMsg = '';
    try {
        let loc = typeof host.currentLocation === 'function' ? cleanLine(host.currentLocation({ includeHidden: false }), 80) : '';
        if (loc && hasPovSpoiler(host, m, [oid], loc)) loc = '';
        const meta = {
            tags: [`cam:${shaped.mode}`, `facing:${shaped.facing}`],
            subjects: shaped.includeOwnerSubject ? [AM.uidForChar(m, oid) || oid] : undefined,
            situation: loc ? [loc] : undefined,
        };
        let customPrompt = '';
        if ((s.images.approval === 'ask' || s.images.approval === 'manual') && o.skipAsk !== true && typeof host.askImage === 'function') {
            const ans = await host.askImage({
                id: '', use: `camera (${shaped.mode})`, owner: oid,
                desc: cleanLine(hint || `${shaped.mode} (${shaped.facing})`, 120),
                prompt: '', negative: s.images.negative || '',
            }, { needsAiPrompt: true, allowAlways: true });
            if (!alive(host, epoch, m)) return null;
            if (!ans || !ans.go) { errMsg = 'Cancelled.'; emitShot({ error: errMsg }); return null; }
            const sNow = host.S();
            if (!sNow.images || !sNow.images.enabled || sNow.images.backend === 'off') {
                errMsg = 'Picture generation is turned off.';
                emitShot({ error: errMsg });
                return null;
            }
            customPrompt = cleanText(ans.prompt || '', 1500);
        }
        const skipRefresh = o.stayOnCamera === true;
        const key = customPrompt && typeof host.paintMedia === 'function'
            ? await host.paintMedia({ prompt: customPrompt, desc: cleanLine(hint || `${shaped.mode} photo`, 80), type: shaped.kind, share: 'private' }, { request: shaped.request, owner: oid, kind: shaped.kind, meta, skipRefresh })
            : await host.createMedia({ request: shaped.request, owner: oid, kind: shaped.kind, meta, skipRefresh, manual: true });
        if (!alive(host, epoch, m)) return null;
        const it = key && host.state.media.byKey.get(key);
        if (!it) { errMsg = 'No picture was created.'; emitShot({ error: errMsg }); return null; }
        const c = m.clock || {};
        const stamp = c.day ? `Day ${c.day}${c.time ? ', ' + c.time : ''}` : '';
        host.state.memory.addFeed(oid, 'camera', [{ img: it.id, caption: it.desc, by: oid, stamp, mode: shaped.mode, facing: shaped.facing, location: loc || undefined }]);
        const storeItems = host.state.media.store && isPlain(host.state.media.store.items) ? host.state.media.store.items : null;
        if (!(storeItems && hasOwn(storeItems, key) && storeItems[key] && storeItems[key].share)) {
            await host.state.media.setOverride(key, { share: 'private' });
            if (!alive(host, epoch, m)) return null;
        }
        recordAct(m, { what: 'photo', who: oid, app: 'camera', target: it.id, op: 'snap' });
        host.saveMemory();
        host.queueStory({ kind: 'act', minor: true, text: `${host.nameOf(oid)} took a ${shaped.mode} photo on their phone: ${String(it.desc || '').replace(/^[^:]*:\s*/, '')}.`, chars: [oid], knowers: [oid], by: oid });
        const url = host.E().photoUrl(it.id, oid) || it.url || '';
        ok = true;
        emitShot({ ok: true, url, key, assetId: it.assetId || '', id: it.id, caption: it.desc || '' });
        sendBusy(true, '');
        if (!skipRefresh && host.isPopoutOpen() && samePop(host, snap)) {
            host.state.pop.screen = appIdForType(host, 'gallery', 'gallery');
            host.state.pop.openPhoto = it.id;
        }
        host.rebuildEngine();
        if (!skipRefresh) host.refreshPopout();
        return it.id;
    } catch (err) {
        if (!isAbort(err) && alive(host, epoch, m)) {
            errMsg = safeErr(host, err);
            toast(host, 'error', errMsg, '📷 Phone Sim');
            emitShot({ error: errMsg });
            sendBusy(false, errMsg);
            if (o.stayOnCamera !== true) {
                if (host.isPopoutOpen() && samePop(host, snap)) host.state.pop.screen = 'camera';
                host.refreshPopout();
            }
        }
        return null;
    } finally {
        sendBusy(ok, errMsg);
    }
}

const ROLE_PREFIX_RE = /^(?:_?ui|profile|photo|post|news|meme|overlay|event|evt|char|state|when)__+/i;
function stripUploadRolePrefixes(stem) {
    let s = String(stem || '');
    for (let i = 0; i < 6 && ROLE_PREFIX_RE.test(s); i++) s = s.replace(ROLE_PREFIX_RE, '');
    return s.replace(/__+/g, '_').replace(/^_+|_+$/g, '') || 'photo';
}

export async function uploadPhotoWith(host, pov, payload = {}, internalOpts = null) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const oid = safeOwnerId(pov);
    const p = isPlain(payload) ? payload : {};
    const io = isPlain(internalOpts) ? internalOpts : {};
    const snap = capturePop(host, oid);
    const shaped = PI.shapeCameraPrompt({ name: oid ? host.nameOf(oid) : 'Someone', mode: p.mode || 'photo', facing: p.facing || 'rear' });
    const emitShot = res => {
        if (io.silentShot) return;
        postIfSamePop(host, snap, { phxShot: Object.assign({ ok: false, uploaded: true, url: '', key: '', assetId: '', id: '', caption: '', mode: shaped.mode, facing: shaped.facing, error: '' }, res) });
    };
    if (!m || !oid) { emitShot({ error: 'No active phone.' }); return { ok: false, error: 'No active phone.' }; }
    const rawName = cleanLine(p.name || (p.file && p.file.name) || 'photo', 120);
    if (/\.svgz?(?:$|\.)/i.test(rawName)) {
        const error = 'SVG images are not allowed.';
        emitShot({ error });
        return { ok: false, error };
    }
    let bytes = null; let mime = ''; let ext = ''; let fileObj = null;
    if (typeof p.dataUrl === 'string' && p.dataUrl) {
        const dec = PI.decodeRasterDataUrl(p.dataUrl, MAX_UPLOAD_PHOTO_BYTES);
        if (!dec.ok) { emitShot({ error: dec.error }); return { ok: false, error: dec.error }; }
        ({ bytes, mime, ext } = dec);
    } else if (p.file && typeof p.file === 'object' && typeof p.file.arrayBuffer === 'function') {
        const fType = String(p.file.type || '').split(';')[0].trim().toLowerCase().replace('image/jpg', 'image/jpeg');
        if (fType && (!PI.RASTER_MIMES.includes(fType) || /svg/i.test(fType))) {
            const error = 'Only raster images (PNG, JPEG, GIF, WebP, AVIF, BMP) are allowed.';
            emitShot({ error });
            return { ok: false, error };
        }
        const fSize = Number(p.file.size);
        if (!Number.isFinite(fSize) || fSize <= 0 || fSize > MAX_UPLOAD_PHOTO_BYTES) {
            const error = 'Image exceeds the maximum upload size.';
            emitShot({ error });
            return { ok: false, error };
        }
        let buf;
        try {
            buf = await p.file.arrayBuffer();
        } catch (err) {
            if (!isAbort(err) && alive(host, epoch, m)) {
                const error = 'Could not read image file.';
                emitShot({ error });
                return { ok: false, error };
            }
            return { ok: false, error: 'Cancelled.' };
        }
        if (!alive(host, epoch, m)) return { ok: false, error: 'Chat changed.' };
        bytes = new Uint8Array(buf);
        if (bytes.length <= 0 || bytes.length > MAX_UPLOAD_PHOTO_BYTES) {
            const error = 'Image exceeds the maximum upload size.';
            emitShot({ error });
            return { ok: false, error };
        }
        const detected = PI.detectRasterBytesMime(bytes);
        if (!detected || (fType && detected !== fType)) {
            const error = 'Image header does not match a supported raster format.';
            emitShot({ error });
            return { ok: false, error };
        }
        mime = detected;
        ext = mime.split('/')[1].replace('jpeg', 'jpg');
    } else {
        const error = 'Provide a raster image file or dataUrl.';
        emitShot({ error });
        return { ok: false, error };
    }
    const dotless = stripUploadRolePrefixes(PI.sanitizeUploadStem(rawName));
    const inboxClean = typeof AM.sanitizeInboxStem === 'function' ? AM.sanitizeInboxStem(dotless, { m }) : dotless;
    const safeStem = stripUploadRolePrefixes(PI.sanitizeUploadStem(inboxClean));
    const fileName = `${safeStem}.${ext}`;
    if (typeof File === 'function') fileObj = new File([bytes], fileName, { type: mime });
    else { fileObj = new Blob([bytes], { type: mime }); fileObj.name = fileName; }
    const share = ['private', 'friends', 'public'].includes(p.share) ? p.share : 'private';
    const caption = cleanLine(p.caption || p.desc || safeStem.replace(/[_-]+/g, ' '), 200);
    if (caption && hasPovSpoiler(host, m, share === 'public' ? [] : [oid], caption, { isPublic: share === 'public' })) {
        const error = 'Caption contains restricted content.';
        emitShot({ error });
        return { ok: false, error };
    }
    const effKind = io.kind === 'post' ? 'post' : shaped.kind;
    try {
        const key = await host.uploadPicture(fileObj, {
            owner: oid,
            name: safeStem,
            kind: effKind,
            desc: caption,
            share,
            released: true,
            subjects: shaped.includeOwnerSubject ? [oid] : [],
            tags: ['uploaded', `cam:${shaped.mode}`, `facing:${shaped.facing}`],
            ignoreDropIn: true,
            skipRefresh: p.stayOnCamera === true,
            role: '',
            eventId: '',
            eventIds: [],
            triggers: [],
            arcId: '',
            appId: '',
            bucket: '',
            onViewed: null,
            aliases: [],
        });
        if (!alive(host, epoch, m)) return { ok: false, error: 'Chat changed.' };
        const it = key && (host.state.media.byKey.get(key) || host.state.media.byId.get(key));
        const id = (it && it.id) || key || '';
        if (!id) { const error = 'Upload did not return a picture key.'; emitShot({ error }); return { ok: false, error }; }
        const c = m.clock || {};
        const stamp = c.day ? `Day ${c.day}${c.time ? ', ' + c.time : ''}` : '';
        if (io.addToCamera !== false) {
            host.state.memory.addFeed(oid, 'camera', [{ img: id, caption, by: oid, stamp, mode: shaped.mode, facing: shaped.facing }]);
            recordAct(m, { what: 'photo', who: oid, app: 'camera', target: id, op: 'upload' });
        }
        const url = host.E().photoUrl(id, oid) || (it && it.url) || '';
        const shot = { ok: true, uploaded: true, url, key, assetId: (it && it.assetId) || '', id, caption, mode: shaped.mode, facing: shaped.facing, error: '' };
        emitShot(shot);
        saveAndRefresh(host, { rebuild: true, refresh: p.stayOnCamera !== true, snap });
        return shot;
    } catch (err) {
        if (isAbort(err) || !alive(host, epoch, m)) return { ok: false, error: 'Cancelled.' };
        const error = safeErr(host, err);
        toast(host, 'error', error, '📷 Phone Sim');
        emitShot({ error });
        return { ok: false, error };
    }
}

/* ------------------------------------------------------------------ Feed Refresh Router */

async function refreshPrivateFeed(host, pov, kind, appId, snap = null) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const s = host.S();
    const popSnap = snap || capturePop(host, pov);
    if (!m || !s.ai.enabled) return { ok: false, error: 'Phone AI is turned off.' };
    if (host.state.memory.noPhoneContent(pov)) return { ok: false, error: 'This profile has no personal phone feeds.' };
    const busyKey = `feedBusy_${kind}_${pov}`;
    if (host.state[busyKey]) return { ok: false, error: 'Refresh already in progress.' };
    host.state[busyKey] = true;
    const t = toast(host, 'info', `Refreshing ${kind}…`, 'Phone Sim', { timeOut: 0 });
    try {
        const { absent, ctxText, castText } = aiResponderContext(host, [pov], 'appfill', [pov]);
        const spec = kind === 'mail'
            ? '2 to 4 realistic emails for this phone owner: { "from": "sender name or id", "subject": "", "body": "", "kind": "mail|newsletter" }'
            : '2 to 4 realistic work portal notices/memos for this phone owner: { "from": "sender or department", "title": "", "body": "", "tag": "memo|shift|policy|update" }';
        const sys = 'You write concise, grounded in-world phone feed items. Never invent or reveal secrets, hidden premises, or events the owner could not know. Reply with ONLY valid JSON: { "items": [ ... ] }.';
        const user = `OWNER:\n${host.charSheetFor(pov)}\n\nCLOCK: ${host.clockText()}\n\nWORLD:\n${host.worldFor('apps', { includeHidden: false })}\n\nCAST:\n${castText}\n\nCONTEXT:\n${ctxText}\n\nWrite ${spec}.`;
        const raw = await host.callPhoneAI({ system: sys, user }, s, {
            maxTokens: 900, kind: 'appfill', label: `refresh ${kind}`,
            manual: true, isolated: absent, ids: [pov], viewer: [pov], audience: [pov], pov, noPsyche: true,
        });
        if (!alive(host, epoch, m)) return { ok: false, error: 'Chat changed.' };
        const j = host.parseJsonLoose(raw);
        const cm = clockMeta(m.clock);
        const items = (Array.isArray(j && j.items) ? j.items : []).slice(0, 6).map(x => {
            if (!isPlain(x)) return null;
            const fromRaw = cleanLine(x.from || (kind === 'mail' ? 'Sender' : 'Admin'), 80);
            if (isHiddenCastRef(m, fromRaw) || isHiddenCastRef(m, x.fromId || '') || isHiddenCastRef(m, x.by || '')) return null;
            const senderId = resolveEventItemSender(m, x);
            if (senderId && senderId !== pov && isBlockedEitherWay(m, pov, senderId)) return null;
            const title = cleanLine(x.subject || x.title, 140);
            const body = cleanText(x.body || x.text, 2000);
            if (!title && !body) return null;
            if (hasPovSpoiler(host, m, [pov], `${fromRaw}\n${title}\n${body}`)) return null;
            return kind === 'mail'
                ? { id: makeUid('ml'), from: fromRaw, ...(senderId ? { fromId: senderId } : {}), subject: title || '(no subject)', title: title || '(no subject)', body, kind: x.kind === 'newsletter' ? 'newsletter' : 'mail', day: cm.day, date: cm.date, time: cm.time, at: cm.at }
                : { id: makeUid('wk'), from: fromRaw, title: title || 'Notice', body, tag: cleanLine(x.tag || 'memo', 24), day: cm.day, date: cm.date, time: cm.time, at: cm.at };
        }).filter(Boolean);
        const added = host.state.memory.addFeed(pov, appId, items);
        saveAndRefresh(host, { rebuild: true, refresh: true, screen: appId, snap: popSnap });
        toast(host, 'success', `${added.length} new in ${kind}.`);
        return { ok: true, count: added.length };
    } catch (err) {
        if (!isAbort(err) && alive(host, epoch, m)) toast(host, 'error', safeErr(host, err), `Phone Sim: ${kind} failed`);
        return { ok: false, error: safeErr(host, err) };
    } finally {
        if (epoch === host.state.chatEpoch) host.state[busyKey] = false;
        if (t && typeof toastr !== 'undefined' && toastr.clear) toastr.clear(t);
    }
}

export async function handleRefreshFeed(host, pov, d) {
    const snap = capturePop(host, pov);
    const rawKindIn = typeof d.kind === 'string' ? d.kind.trim() : '';
    const rawAppIn = typeof d.app === 'string' ? d.app.trim() : '';
    const rawKind = cleanLine(rawKindIn || rawAppIn || 'news', 40).toLowerCase();
    const fallbackId = cleanId(rawAppIn || rawKind, 48) || rawKind || 'refresh';
    return withBusy(host, 'refreshfeed', busyIdOf(d, fallbackId), async () => {
        if ((d.app != null && typeof d.app !== 'string') || (d.kind != null && typeof d.kind !== 'string')) {
            return { ok: false, error: 'Invalid app.' };
        }
        if ((rawAppIn && (isBadKey(rawAppIn) || isBadKey(slugId(rawAppIn)) || !NOTIF.isSafeKey(rawAppIn)))
            || (rawKindIn && (isBadKey(rawKindIn) || isBadKey(slugId(rawKindIn))))) {
            return { ok: false, error: 'Invalid app.' };
        }
        const app = cleanId(rawAppIn || rawKind, 48);
        const appSlug = slugId(app);
        if (!app || !appSlug || isBadKey(app) || isBadKey(appSlug) || appSlug === 'weather' || appSlug === NOTIF.WEATHER_KEY) {
            return { ok: false, error: 'Invalid app.' };
        }
        const profiles = typeof host.appProfiles === 'function' ? host.appProfiles(pov) : [];
        const povApps = typeof host.appsFor === 'function' ? host.appsFor(pov) : { customApps: [], hiddenApps: [] };
        const hiddenSet = new Set(Array.isArray(povApps.hiddenApps) ? povApps.hiddenApps : []);
        const findProfile = cand => {
            if (!cand) return null;
            const norm = AB.normalizeAppId(cand);
            const cs = slugId(cand);
            return profiles.find(p => p && (p.id === cand || (norm && p.id === norm) || (p.source !== 'custom' && slugId(p.id) === cs))) || null;
        };
        const isUsable = (targetId, { requireCustomInstalled = true } = {}) => {
            if (!targetId) return false;
            if (hiddenSet.has(targetId) || hiddenSet.has(slugId(targetId))) return false;
            if (typeof host.appEnabled === 'function' && !host.appEnabled(targetId)) return false;
            const prof = findProfile(targetId);
            if (prof) {
                if (prof.disabled) return false;
                if (requireCustomInstalled && prof.source === 'custom') {
                    const inst = Array.isArray(prof.installedOn) ? prof.installedOn.map(safeOwnerId) : [];
                    if (!inst.includes(pov)) return false;
                }
            }
            return true;
        };
        const setScreen = scr => {
            if (scr && host.isPopoutOpen() && isSafeKey(scr, 48) && samePop(host, snap)) host.state.pop.screen = scr;
        };
        const runFill = async targetId => {
            const prof = findProfile(targetId);
            if (!prof || !prof.canFill || !isUsable(prof.id)) return { ok: false, error: 'Refresh unavailable for this app.' };
            setScreen(prof.id);
            const ok = await host.fillApp(prof.id, '', { manual: true });
            return { ok: !!ok, error: ok ? '' : 'Refresh unavailable for this app.' };
        };

        const newsId = appIdForType(host, 'news', 'news');
        const normKind = (rawKind === 'board' || rawKind === 'guild') ? 'jobs'
            : (rawKind === 'login' ? 'work' : (rawKind === 'feed' ? 'news' : rawKind));
        const st = { ok: false, budget: false, busy: false };

        if (normKind === 'news') {
            const feedProf = rawAppIn ? findProfile(rawAppIn) : null;
            const distinctTarget = rawAppIn && appSlug !== newsId && appSlug !== 'news' && (appSlug !== 'feed' || !!(feedProf && feedProf.kind === 'feed'));
            if (distinctTarget) {
                if (!feedProf || (!['feed', 'news'].includes(String(feedProf.kind || '').toLowerCase()) && !feedProf.kit)) {
                    return { ok: false, error: 'Refresh unavailable for this app.' };
                }
                return runFill(feedProf.id);
            }
            if (!isUsable(newsId)) return { ok: false, error: 'News is disabled or unavailable.' };
            setScreen(newsId);
            const n = await host.refreshNews({ manual: true, _status: st });
            return { ok: !!(st.ok || n > 0), count: n, error: st.busy ? 'Busy' : (st.ok ? '' : 'Refresh failed.') };
        }
        if (normKind === 'forum') {
            const forumId = resolveAppKey(host, rawAppIn || '', 'forum');
            if (!forumId || !isUsable(forumId)) return { ok: false, error: 'Forum is disabled or unavailable.' };
            setScreen(forumId);
            const n = await host.refreshForum(pov, { manual: true, _status: st });
            return { ok: !!(st.ok || n > 0), count: n, error: st.busy ? 'Busy' : (st.ok ? '' : 'Refresh failed.') };
        }
        if (['social', 'jobs', 'calendar'].includes(normKind)) {
            const targetId = resolveAppKey(host, rawAppIn || '', normKind === 'jobs' ? 'board' : normKind, { fallback: normKind });
            if (!targetId || !isUsable(targetId)) return { ok: false, error: 'App is disabled or unavailable.' };
            setScreen(targetId);
            const outer = { ok: false, budget: false, busy: false };
            const n = await host.runSharedFeed(normKind, { manual: true, _outerStatus: outer });
            return { ok: !!(outer.ok || n > 0), count: n, error: outer.busy ? 'Busy' : (outer.ok ? '' : 'Refresh failed.') };
        }
        if (normKind === 'mail' || normKind === 'work') {
            const targetId = resolveAppKey(host, rawAppIn || '', normKind === 'work' ? 'login' : 'mail', { fallback: normKind });
            if (!targetId || !isUsable(targetId)) return { ok: false, error: 'App is disabled or unavailable.' };
            setScreen(targetId);
            return refreshPrivateFeed(host, pov, normKind, targetId, snap);
        }
        const sharedList = Array.isArray(host.SHARED_FEEDS) ? host.SHARED_FEEDS : [];
        const match = sharedList.find(x => x[0] === normKind || x[2] === normKind);
        if (match) {
            const targetId = appIdForType(host, match[2] || match[0], match[0]);
            if (!isUsable(targetId)) return { ok: false, error: 'App is disabled or unavailable.' };
            setScreen(targetId);
            const outer = { ok: false };
            const n = await host.runSharedFeed(match[0], { manual: true, _outerStatus: outer });
            return { ok: !!(outer.ok || n > 0), count: n };
        }
        return runFill(rawAppIn || app);
    }, { op: 'refreshfeed', snap });
}

/* ------------------------------------------------------------------ Unified Share Sheet */

export async function handleShare(host, pov, d) {
    const m = host.mem();
    const snap = capturePop(host, pov);
    const target = cleanLine(d.target, 24).toLowerCase();
    const rawItem = isPlain(d.item) ? d.item : {};
    const kind = cleanLine(rawItem.kind || d.sourceApp || 'link', 24) || 'link';
    const rawTitle = cleanLine(rawItem.title || rawItem.subject || rawItem.name || '', 140);
    const body = cleanText(rawItem.body || rawItem.text || rawItem.snippet || '', 2000);
    const snippet = cleanLine(rawItem.snippet || body, 200);
    const rawUrl = cleanLine(rawItem.url || '', 240);
    const url = PI.cleanSafeUrl(rawItem.url || '', 240);
    const source = cleanLine(rawItem.source || kind, 60);
    const rawImg = cleanId(rawItem.img, 160);
    const title = rawTitle || 'Shared item';
    const refId = cleanId(rawItem.id || rawItem.refId, 96) || stableItemId(kind, { title, body, url, img: rawImg });
    const reply = res => { postIfSamePop(host, snap, { phxShare: Object.assign({ target, id: refId }, res) }); return res; };
    if (!rawTitle && !body && !rawImg && !url) return reply({ ok: false, error: 'Nothing to share.' });
    if (rawImg && !canViewerSeeImg(host, rawImg, pov, { asSender: true })) return reply({ ok: false, error: 'That image cannot be shared from this phone.' });

    const allowedApps = PT.shareSheetTargets(host.resolveTheme(pov), host.homeApps(pov));
    const appAllowed = id => allowedApps.some(t => t.id === id || t.id === appIdForType(host, id, id));
    const rawNote = cleanText(d.note || '', 600);
    const combined = `${kind}\n${title}\n${body}\n${snippet}\n${source}\n${rawUrl}\n${rawNote}`;
    const who = host.nameOf(pov);

    if (target === 'copy') {
        if (hasPovSpoiler(host, m, [pov], combined)) return reply({ ok: false, error: 'Cannot copy restricted content.' });
        const copyText = [title, snippet && snippet !== title ? snippet : '', url].filter(Boolean).join(' — ');
        recordAct(m, { what: 'share', who: pov, app: kind, target: 'copy' });
        host.saveMemory();
        return reply({ ok: true, copyText });
    }

    if (target === 'dm' || target === 'group') {
        if (!appAllowed('chats')) return reply({ ok: false, error: 'Messages is disabled or hidden.' });
        let members = []; let head = ''; let ckey = ''; let label = '';
        if (target === 'dm') {
            const to = resolveValidPeer(host, m, pov, d.to || d.cid, { requireCast: true });
            if (!to) return reply({ ok: false, error: 'Pick a valid recipient.' });
            const br = blockReason(m, pov, to);
            if (br) {
                const error = blockedMessage(host, br, to);
                toast(host, 'warning', error);
                return reply({ ok: false, blocked: br === 'you_blocked', reason: publicBlockReason(br), error });
            }
            members = [pov, to];
            ckey = host.ckeyFor(pov, [to]);
            head = `[[PHONE:${pov.toUpperCase()}:WITH=${to}]]`;
            label = host.nameOf(to);
        } else {
            const gName = cleanLine(d.group || d.to, 80);
            const lib = host.library ? host.library() : {};
            const groups = mergeStoryGroups(lib.groups, m.groups);
            const g = groups.find(x => (gName && String(x.name).toLowerCase() === gName.toLowerCase()) || (!gName && d.ckey && host.ckeyFor(pov, [], x.name) === d.ckey));
            if (!g || !Array.isArray(g.members) || !g.members.some(x => safeOwnerId(x) === pov)) return reply({ ok: false, error: 'Group not found on this phone.' });
            const safeGName = String(g.name).replace(/[:\[\]\r\n]+/g, ' ').trim();
            if (!safeGName) return reply({ ok: false, error: 'Invalid group name.' });
            members = [...new Set(g.members.map(safeOwnerId).filter(Boolean))];
            ckey = host.ckeyFor(pov, [], g.name);
            head = `[[PHONE:${pov.toUpperCase()}:GROUP=${safeGName}]]`;
            label = g.name;
        }
        const recips = members.filter(x => x !== pov);
        if (hasPovSpoiler(host, m, members, combined)) return reply({ ok: false, error: 'Contains restricted information that cannot be shared here.' });
        const img = rawImg;
        if (img && !recips.every(r => canViewerSeeImg(host, img, r, { isRecipient: true }))) {
            return reply({ ok: false, error: 'That image is restricted for one or more recipients.' });
        }
        const su = host.threadSummaries().find(x => x.ckey === ckey) || { lines: [] };
        const time = host.nextTime(su.lines);
        const card = safeCardLine(kind, { title, snippet, url, img, source });
        const lines = [`[${pov}] ${time}** ${card}`];
        const noteLine = rawNote ? sanitizeOutgoingText(host, rawNote, pov, recips, 400) : '';
        if (noteLine) lines.push(`[${pov}] ${time}** ${noteLine}`);
        host.addUserRecord('user', `${head}\n${lines.join('\n')}`);
        const fact = `${who} shared "${title}"${snippet ? `: ${snippet.slice(0, 120)}` : ''} in ${label}.`;
        const q = host.queueStory({ kind: 'text', minor: true, text: fact, chars: members, knowers: members, by: pov });
        if (!q) {
            for (const r of recips) host.state.memory.learn(r, fact, `share:${ckey}:${refId}`);
        }
        recordAct(m, { what: 'share', who: pov, to: recips, app: 'chats', target: refId });
        saveAndRefresh(host, { rebuild: true, inject: true, refresh: false });
        const out = reply({ ok: true, ckey, knowers: members });
        if (d.refresh !== false) host.refreshPopout();
        return out;
    }

    if (target === 'social') {
        if (!appAllowed('social')) return reply({ ok: false, error: 'Social is disabled or hidden.' });
        if (hasPovSpoiler(host, m, [], combined, { isPublic: true })) return reply({ ok: false, error: 'Cannot share restricted content publicly.' });
        if (rawImg && !canViewerSeeImg(host, rawImg, pov, { isPublic: true, asSender: true })) return reply({ ok: false, error: 'Only public images can be shared to Social.' });
        const text = cleanText([rawNote, title, snippet && snippet !== title ? snippet : '', url].filter(Boolean).join('\n'), 1500);
        const socId = resolveAppKey(host, '', 'social');
        const post = socId ? publishPublicSocial(host, pov, socId, {
            by: pov, text, likes: 0, img: rawImg || undefined, manual: true,
            shared: { kind, id: refId, title, snippet, url, source, img: rawImg || '' },
        }) : null;
        if (!post) return reply({ ok: false, error: 'Could not publish post.' });
        host.queueStory({ kind: 'post', minor: true, text: `${who} shared "${title}" on social media.`, chars: [pov], knowers: ['public'], by: pov });
        recordAct(m, { what: 'share', who: pov, app: socId, target: post.id });
        saveAndRefresh(host, { rebuild: true, refresh: false });
        const out = reply({ ok: true, postId: post.id });
        if (d.refresh !== false) host.refreshPopout();
        return out;
    }

    if (target === 'mail') {
        if (!appAllowed('mail')) return reply({ ok: false, error: 'Mail is disabled or hidden.' });
        if (hasPovSpoiler(host, m, [pov], combined)) return reply({ ok: false, error: 'Contains restricted content.' });
        const mailBody = [rawNote, title, body, url].filter(Boolean).join('\n\n');
        const attachments = [{ kind: 'share', name: title, url, snippet, img: rawImg }];
        const res = await handleMail(host, pov, {
            op: d.send === true ? 'send' : 'saveDraft',
            to: d.to || '',
            subject: `Shared: ${title}`.slice(0, 160),
            body: mailBody,
            img: rawImg,
            attachments,
            refresh: false,
        });
        if (!alive(host, snap.epoch, m)) return { ok: false, error: 'Chat changed.' };
        if (res && res.ok) {
            recordAct(m, { what: 'share', who: pov, to: d.to ? [String(d.to)] : [], app: 'mail', target: refId });
            host.saveMemory();
        }
        const out = reply(res || { ok: false, error: 'Mail share failed.' });
        if (res && res.ok && d.refresh !== false) host.refreshPopout();
        return out;
    }

    if (target === 'notes') {
        if (!appAllowed('notes')) return reply({ ok: false, error: 'Notes is disabled or hidden.' });
        if (hasPovSpoiler(host, m, [pov], combined)) return reply({ ok: false, error: 'Cannot save restricted content.' });
        const res = handleNote(host, pov, {
            op: 'save',
            app: appIdForType(host, 'notes', 'notes'),
            title: title.slice(0, 120),
            body: [body || snippet, url, source ? `Source: ${source}` : ''].filter(Boolean).join('\n\n'),
            tags: ['clipped', kind],
            img: rawImg,
            refresh: false,
        });
        if (res && res.ok) {
            recordAct(m, { what: 'share', who: pov, app: 'notes', target: res.id });
            host.saveMemory();
        }
        const out = reply(res || { ok: false, error: 'Could not save note.' });
        if (res && res.ok && d.refresh !== false) host.refreshPopout();
        return out;
    }

    if (target === 'clue') {
        const arcId = cleanId(d.arcId, 64);
        if (!arcId) return reply({ ok: false, error: 'Pick a plot arc.' });
        const arcs = PI.buildShareArcs(m, { hasSpoiler: t => hasPovSpoiler(host, m, [pov], t) });
        if (!arcs.some(a => a.id === arcId)) return reply({ ok: false, error: 'Plot arc not found.' });
        if (hasPovSpoiler(host, m, [pov], combined)) return reply({ ok: false, error: 'Clue contains restricted content.' });
        const row = host.pinArcClue(arcId, { title, text: snippet || body || title, source: kind, appId: kind, refId, pinnedBy: pov, knowers: [pov] });
        if (!row) return reply({ ok: false, error: 'Could not pin clue.' });
        recordAct(m, { what: 'share', who: pov, app: 'arcs', target: arcId });
        host.saveMemory();
        toast(host, 'success', `Pinned "${title}" as a clue.`);
        return reply({ ok: true, clueId: row.id, arcId });
    }

    if (target === 'queue') {
        if (hasPovSpoiler(host, m, [pov], combined)) return reply({ ok: false, error: 'Cannot queue restricted content.' });
        const q = host.queueStory({ kind: 'act', text: `${who} looked at "${title}" (${source})${snippet ? `: ${snippet.slice(0, 140)}` : ''}.`, chars: [pov], knowers: [pov], by: pov });
        recordAct(m, { what: 'share', who: pov, app: 'queue', target: refId });
        host.saveMemory();
        return reply({ ok: true, queueId: q && q.id ? q.id : '' });
    }

    return reply({ ok: false, error: 'Unknown share target.' });
}

/* ------------------------------------------------------------------ Messages (chat) */

async function handleChat(host, pov, d) {
    const m = host.mem();
    const op = cleanLine(d.op, 24);
    const ckey = cleanId(d.ckey || host.state.pop.ckey, 96);

    if (op === 'quote') {
        const snap = capturePop(host, pov);
        return withBusy(host, 'send', busyIdOf(d, ckey || 'quote'), async () => {
            const q = isPlain(d.quote) ? d.quote : {};
            const qWho = cleanDslToken(q.who || d.quoteWho || '', 40);
            const qText = cleanDslToken(q.text || d.quoteText || '', 120);
            const body = typeof d.text === 'string' ? safeSingleLine(d.text, 1500) : '';
            if (!body) return { ok: false, error: 'Write a reply first.' };
            const prefix = qText ? `[QUOTE:${qWho}|${qText}] ` : '';
            const ok = await host.phoneSend(prefix + body, { useAi: d.useAi, skipBusy: true, logAct: true });
            return ok ? { ok: true } : { ok: false, error: 'Message could not be sent.' };
        }, { op: 'quote', snap });
    }

    const st = ensureOwnerAppState(m, pov);
    if (!st) return { ok: false, error: 'App state limit reached.' };

    if (op === 'pin' || op === 'mute' || op === 'archive' || op === 'draft') {
        if (!ckey) return { ok: false, error: 'Missing chat key.' };
        const cur = hasOwn(st.chats, ckey) && isPlain(st.chats[ckey]) ? Object.assign({}, st.chats[ckey]) : { pinned: false, muted: false, archived: false, draft: '' };
        if (op === 'pin') cur.pinned = typeof d.on === 'boolean' ? d.on : !cur.pinned;
        if (op === 'mute') cur.muted = typeof d.on === 'boolean' ? d.on : !cur.muted;
        if (op === 'archive') cur.archived = typeof d.on === 'boolean' ? d.on : !cur.archived;
        if (op === 'draft') cur.draft = cleanText(d.draft ?? d.text ?? '', 2000);
        if (cur.pinned || cur.muted || cur.archived || cur.draft) setCapped(st.chats, ckey, cur, STORE_CAPS.chats);
        else delete st.chats[ckey];
        saveAndRefresh(host, { refresh: op !== 'draft' && d.refresh !== false });
        return { ok: true, ckey, state: cur };
    }

    if (op === 'react') {
        const emoji = cleanLine(d.emoji, 16);
        const mk = cleanId(d.msgKey, 180) || messageReactionKey(ckey, { id: d.id, who: d.who, time: d.time, raw: d.raw });
        if (!emoji || !mk) return { ok: false, error: 'Missing emoji or message key.' };
        const key = mk.includes('|') ? mk : (ckey ? `${ckey}|${mk}` : mk);
        if (isBadKey(key)) return { ok: false, error: 'Invalid message key.' };
        const list = hasOwn(st.reactions, key) && Array.isArray(st.reactions[key]) ? st.reactions[key].slice() : [];
        const idx = list.findIndex(r => r.emoji === emoji && r.by === pov);
        const add = typeof d.on === 'boolean' ? d.on : idx < 0;
        if (add && idx < 0) list.push({ emoji, by: pov });
        else if (!add && idx >= 0) list.splice(idx, 1);
        if (list.length) setCapped(st.reactions, key, list.slice(-STORE_CAPS.reactionsPerMsg), STORE_CAPS.reactions);
        else delete st.reactions[key];
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, msgKey: key, reactions: list };
    }

    if (op === 'unsend') {
        const who = hasOwn(d, 'who') && d.who != null && d.who !== '' ? safeOwnerId(d.who) : pov;
        if (!who || who !== pov) return { ok: false, error: 'You can only unsend your own messages.' };
        const unsendCk = hasOwn(d, 'ckey') ? cleanId(d.ckey, 96) : ckey;
        if (!unsendCk) return { ok: false, error: 'Missing chat key.' };
        if (typeof d.raw !== 'string' || !d.raw.trim()) return { ok: false, error: 'Missing message text.' };
        if (!canAccessChat(host, pov, unsendCk)) return { ok: false, error: 'Chat not found on this phone.' };
        const hit = host.findLine(pov, d.raw, unsendCk);
        if (!hit) return { ok: false, error: 'Message not found in this chat.' };
        const real = (isPlain(m.blocks) && hasOwn(m.blocks, hit.r.key)) ? m.blocks[hit.r.key] : null;
        if (!real) return { ok: false, error: 'Message block missing.' };
        host.snapshot('unsend message');
        hit.lines[hit.k] = hit.lines[hit.k].replace(/(\*\*\s?)(.*?)(\s*\[\+[^\]]+\]\s*)?$/, (_, a, _b, rx) => a + '[UNSENT]' + (rx || ''));
        if (hit.f === 'script') real.script = hit.lines.join('\n');
        else real.extra[hit.i] = hit.lines.join('\n');
        host.state.scriptCache.clear();
        saveAndRefresh(host, { refresh: true });
        host.decorateAll();
        return { ok: true };
    }

    if (op === 'forward') {
        const text = cleanText(d.text || d.raw || '', 1500);
        const from = cleanLine(d.who || '', 40);
        return handleShare(host, pov, {
            target: (d.group || d.toCkey) ? 'group' : 'dm',
            to: d.to || d.cid,
            group: d.group,
            ckey: d.toCkey,
            item: { kind: 'message', title: from ? `Forwarded from ${from}` : 'Forwarded message', body: text, snippet: text.slice(0, 180), img: d.img || '', source: 'Messages' },
        });
    }

    if (op === 'attach') {
        const fail = (error, { br = '' } = {}) => {
            const isYouBlocked = br === 'you_blocked';
            const reason = br ? publicBlockReason(br) : '';
            host.postToPop(Object.assign(
                { phxStatus: br ? (isYouBlocked ? 'Blocked' : 'Unavailable') : 'Error', blocked: isYouBlocked, error },
                reason ? { reason } : {},
            ));
            return Object.assign({ ok: false, error }, br ? { blocked: true, reason } : {});
        };
        const att = isPlain(d.attach) ? d.attach : d;
        const kind = cleanLine(att.kind, 24).toLowerCase();
        const { th, su } = host.currentChatInfo();
        const others = (th && th.chat ? th.chat.members : []).filter(x => x !== pov);
        if (th && th.chat && th.chat.kind === 'dm' && others[0]) {
            const br = blockReason(m, pov, others[0]);
            if (br) { const error = blockedMessage(host, br, others[0]); toast(host, 'warning', error); return fail(error, { br }); }
        }
        let token = '';
        if (kind === 'photo') {
            const img = cleanId(att.img || att.id, 160);
            if (!img || /[|\[\]"\r\n]/.test(img) || !canViewerSeeImg(host, img, pov, { asSender: true }) || !others.every(r => canViewerSeeImg(host, img, r, { isRecipient: true }))) {
                return fail('That photo cannot be sent to this chat.');
            }
            token = `[SOCIAL:${img}]`;
        } else if (kind === 'location') {
            const place = cleanDslToken(att.place || att.label || att.text, 120);
            if (!place) return fail('Enter a location.');
            token = `[LOC:${place}]`;
        } else if (kind === 'voice') {
            const transcript = cleanDslToken(att.transcript || att.text, 600);
            if (!transcript) return fail('Enter a voice-memo transcript.');
            const dur = Math.max(1, Math.min(300, Math.round(Number(att.durationSec) || Math.max(3, transcript.split(/\s+/).length / 2.2))));
            token = `[VOICE:${dur}s|"${transcript}"]`;
        } else if (kind === 'contact') {
            const cid = safeOwnerId(att.cid || att.id);
            const c = cid && isPlain(m.cast) && hasOwn(m.cast, cid) ? m.cast[cid] : null;
            if (!c || isHiddenChar(c)) return fail('Contact unavailable.');
            const cm = hasOwn(st.contacts, cid) ? st.contacts[cid] : null;
            const num = (cm && cm.number) || cleanLine(c.number || c.phone || '', 40);
            token = safeCardLine('contact', { title: c.name || cid, snippet: [num, c.publicBio || ''].filter(Boolean).join(' · '), source: cid });
        } else if (kind === 'share') {
            const item = isPlain(att.item) ? att.item : att;
            if (item.img && (!canViewerSeeImg(host, item.img, pov, { asSender: true }) || !others.every(r => canViewerSeeImg(host, item.img, r, { isRecipient: true })))) {
                return fail('That image cannot be sent to this chat.');
            }
            const safeItem = Object.assign({}, item, { url: PI.cleanSafeUrl(item.url || '', 240) });
            token = safeCardLine(item.shareKind || 'link', safeItem);
        } else {
            return fail('Unknown attachment type.');
        }
        if (hasPovSpoiler(host, m, [pov, ...others], token)) return fail('Attachment contains restricted content.');
        const head = host.headerFor(pov, th);
        const time = host.nextTime(su.lines);
        host.addUserRecord('user', `${head}\n[${pov}] ${time}** ${token}`);
        recordAct(m, { what: 'text', who: pov, to: others, app: 'chats', op: `attach:${kind}` });
        host.queueStory({ kind: 'text', minor: true, text: `${host.nameOf(pov)} sent a ${kind} in ${th && th.chat ? th.chat.title : 'chat'}.`, chars: [pov, ...others], knowers: [pov, ...others], by: pov });
        saveAndRefresh(host, { rebuild: true, inject: true, refresh: true });
        return { ok: true, token };
    }

    if (op === 'compose') {
        const rawMembers = Array.isArray(d.members) ? d.members : (d.cid ? [d.cid] : []);
        const others = [...new Set(rawMembers.map(x => resolveValidPeer(host, m, pov, x, { requireCast: true })).filter(Boolean))].slice(0, 15);
        if (!others.length) return { ok: false, error: 'Pick at least one contact.' };
        if (others.length === 1 && !d.group) {
            const cid = others[0];
            host.state.pop.ckey = host.ckeyFor(pov, [cid]);
            host.state.pop.key = null;
            host.state.pop.fresh = 'WITH=' + cid;
            host.state.pop.screen = 'chat';
            host.renderPopout();
            return { ok: true, ckey: host.state.pop.ckey };
        }
        const gName = cleanLine(d.group || d.title || [pov, ...others].map(host.nameOf).join(', '), 60)
            .replace(/[:\[\]\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (!gName || isBadKey(gName)) return { ok: false, error: 'Enter a valid group name.' };
        const lib = host.library ? host.library() : {};
        const allGroups = mergeStoryGroups(lib.groups, m.groups);
        const existing = allGroups.find(g => isPlain(g) && String(g.name || '').trim().toLowerCase() === gName.toLowerCase());
        if (existing) {
            const isMember = Array.isArray(existing.members) && existing.members.some(x => safeOwnerId(x) === pov);
            if (!isMember) return { ok: false, error: 'A group with that name already exists.' };
            const safeExisting = String(existing.name).replace(/[:\[\]\r\n]+/g, ' ').trim();
            const ck = host.ckeyFor(pov, [], existing.name);
            host.state.pop.ckey = ck;
            host.state.pop.key = null;
            host.state.pop.fresh = 'GROUP=' + safeExisting;
            host.state.pop.screen = 'chat';
            host.renderPopout();
            return { ok: true, ckey: ck, group: existing.name, existing: true };
        }
        const blockedId = others.find(x => isBlockedEitherWay(m, pov, x));
        if (blockedId) {
            const br = blockReason(m, pov, blockedId);
            const error = blockedMessage(host, br, blockedId);
            toast(host, 'warning', error);
            return { ok: false, blocked: true, reason: publicBlockReason(br), error };
        }
        const members = [pov, ...others];
        if (hasPovSpoiler(host, m, members, gName)) return { ok: false, error: 'Group name contains restricted content.' };
        const vibe = cleanLine(d.vibe || '', 32);
        host.state.memory.addGroup({ name: gName, members, vibe });
        const ck = host.ckeyFor(pov, [], gName);
        host.state.pop.ckey = ck;
        host.state.pop.key = null;
        host.state.pop.fresh = 'GROUP=' + gName;
        host.state.pop.screen = 'chat';
        host.saveMemory();
        host.rebuildEngine();
        host.renderPopout();
        return { ok: true, ckey: ck, group: gName };
    }

    return { ok: false, error: 'Unknown chat operation.' };
}

/* ------------------------------------------------------------------ Contacts */

function handleContact(host, pov, d) {
    const m = host.mem();
    const op = cleanLine(d.op, 24);
    if (op === 'block') {
        const tid = safeOwnerId(d.cid || d.id);
        if (!tid || tid === pov) return { ok: false, error: 'Invalid contact.' };
        const was = isContactBlocked(m, pov, tid);
        const on = typeof d.on === 'boolean' ? d.on : !was;
        const res = host.setContactBlocked(pov, tid, on, { refresh: d.refresh !== false });
        if (!res) return { ok: false, error: 'Could not update block state.' };
        if (on !== was) {
            recordAct(m, { what: 'block', who: pov, to: [tid], app: 'contacts', status: on ? 'blocked' : 'unblocked' });
            host.saveMemory();
        }
        return { ok: true, cid: tid, blocked: on };
    }
    const st = ensureOwnerAppState(m, pov);
    if (!st) return { ok: false, error: 'App state limit reached.' };
    if (op === 'fav' || op === 'update') {
        const src = isPlain(d.patch) ? d.patch : d;
        const rawCustomId = cleanId(d.id || d.cid, 64);
        const isCastId = !!(d.cid && isPlain(m.cast) && hasOwn(m.cast, safeOwnerId(d.cid)));
        const ccIdx = (rawCustomId && (d.custom === true || !isCastId))
            ? st.customContacts.findIndex(c => c && c.id === rawCustomId)
            : -1;
        if (ccIdx >= 0) {
            const cc = Object.assign({}, st.customContacts[ccIdx]);
            if (op === 'fav') {
                cc.fav = typeof d.on === 'boolean' ? d.on : !cc.fav;
            } else {
                if (typeof src.fav === 'boolean') cc.fav = src.fav;
                for (const k of ['name', 'savedAs']) {
                    if (!hasOwn(src, k)) continue;
                    const v = cleanLine(src[k], 60);
                    if (v && hasPovSpoiler(host, m, [pov], v)) return { ok: false, error: 'Contact name contains restricted content.' };
                    cc[k] = v;
                }
                for (const [k, max] of [['number', 40], ['birthday', 24], ['role', 80], ['address', 160], ['email', 120]]) {
                    if (hasOwn(src, k)) cc[k] = cleanLine(src[k], max);
                }
                if (hasOwn(src, 'note')) cc.note = cleanText(src.note, 1000);
                if (!cc.name) cc.name = cc.savedAs || cc.number || cc.email || st.customContacts[ccIdx].name;
            }
            cc.updatedAt = Date.now();
            st.customContacts[ccIdx] = cc;
            saveAndRefresh(host, { refresh: d.refresh !== false });
            return { ok: true, id: cc.id, custom: true, contact: cc };
        }
        const tid = safeOwnerId(d.cid || d.id);
        if (!tid || tid === pov) return { ok: false, error: 'Invalid contact.' };
        if (isPlain(m.cast) && hasOwn(m.cast, tid) && isHiddenChar(m.cast[tid])) return { ok: false, error: 'Contact unavailable.' };
        const cur = hasOwn(st.contacts, tid) && isPlain(st.contacts[tid]) ? Object.assign({}, st.contacts[tid]) : { fav: false, savedAs: '', note: '', number: '', birthday: '', role: '', address: '', email: '' };
        if (op === 'fav') cur.fav = typeof d.on === 'boolean' ? d.on : !cur.fav;
        else {
            if (typeof src.fav === 'boolean') cur.fav = src.fav;
            if (hasOwn(src, 'savedAs')) {
                const nextSaved = cleanLine(src.savedAs, 60);
                if (nextSaved && hasPovSpoiler(host, m, [pov], nextSaved)) return { ok: false, error: 'Saved name contains restricted content.' };
                cur.savedAs = nextSaved;
            }
            for (const [k, max] of [['number', 40], ['birthday', 24], ['role', 80], ['address', 160], ['email', 120]]) {
                if (hasOwn(src, k)) cur[k] = cleanLine(src[k], max);
            }
            if (hasOwn(src, 'note')) cur.note = cleanText(src.note, 1000);
            if (hasOwn(src, 'savedAs') && isPlain(m.cast) && hasOwn(m.cast, pov) && isPlain(m.cast[pov])) {
                m.cast[pov].nick = isPlain(m.cast[pov].nick) ? m.cast[pov].nick : {};
                if (cur.savedAs) m.cast[pov].nick[tid] = cur.savedAs;
                else delete m.cast[pov].nick[tid];
            }
        }
        setCapped(st.contacts, tid, cur, STORE_CAPS.contacts);
        saveAndRefresh(host, { rebuild: hasOwn(src, 'savedAs'), refresh: d.refresh !== false });
        return { ok: true, cid: tid, contact: cur };
    }
    if (op === 'add' || op === 'addContact' || op === 'saveUnknown') {
        const src = isPlain(d.patch) ? d.patch : d;
        const now = Date.now();
        const id = cleanId(src.id, 64) || makeUid('cc');
        const idx = st.customContacts.findIndex(c => c.id === id);
        const prev = idx >= 0 ? st.customContacts[idx] : null;
        const entry = {
            id,
            name: cleanLine(src.name || src.savedAs || src.number || (prev && prev.name), 60),
            savedAs: cleanLine(hasOwn(src, 'savedAs') ? src.savedAs : (prev && prev.savedAs), 60),
            number: cleanLine(hasOwn(src, 'number') ? src.number : (prev && prev.number), 40),
            email: cleanLine(hasOwn(src, 'email') ? src.email : (prev && prev.email), 120),
            birthday: cleanLine(hasOwn(src, 'birthday') ? src.birthday : (prev && prev.birthday), 24),
            role: cleanLine(hasOwn(src, 'role') ? src.role : (prev && prev.role), 80),
            address: cleanLine(hasOwn(src, 'address') ? src.address : (prev && prev.address), 160),
            note: cleanText(hasOwn(src, 'note') ? src.note : (prev && prev.note), 1000),
            fav: typeof src.fav === 'boolean' ? src.fav : !!(prev && prev.fav),
            createdAt: prev ? prev.createdAt : now,
            updatedAt: now,
        };
        if (!entry.name && !entry.number && !entry.email) return { ok: false, error: 'Enter a name, number, or email.' };
        if (!entry.name) entry.name = entry.number || entry.email;
        if (hasPovSpoiler(host, m, [pov], `${entry.name}\n${entry.savedAs}`)) return { ok: false, error: 'Contact name contains restricted content.' };
        if (idx >= 0) st.customContacts[idx] = entry;
        else st.customContacts = [...st.customContacts, entry].slice(-STORE_CAPS.customContacts);
        const curScr = String((host.state.pop && (host.state.pop.screen || host.state.pop.activeScreen)) || '');
        const retScreen = curScr === 'contact-new' ? appIdForType(host, 'contacts', 'contacts') : '';
        saveAndRefresh(host, { refresh: d.refresh !== false, screen: retScreen });
        return { ok: true, contact: entry };
    }
    if (op === 'delete') {
        const id = cleanId(d.id, 64);
        if (!id) return { ok: false, error: 'Missing contact ID.' };
        st.customContacts = st.customContacts.filter(c => c.id !== id);
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id };
    }
    return { ok: false, error: 'Unknown contact operation.' };
}

/* ------------------------------------------------------------------ Phone / Hotlines / Live Call / Voicemail */

function lookupContactByNumber(m, pov, normNum) {
    if (!normNum) return null;
    const st = getOwnerAppState(m, pov);
    const cast = isPlain(m.cast) ? m.cast : {};
    for (const [tid, cm] of Object.entries(st.contacts)) {
        if (cm.number && normalizeDialNumber(cm.number) === normNum) {
            const c = hasOwn(cast, tid) ? cast[tid] : null;
            if (c && isHiddenChar(c)) continue;
            return { kind: 'cast', cid: tid, name: cm.savedAs || (c && c.name) || tid };
        }
    }
    for (const [cid, c] of Object.entries(cast)) {
        const tid = safeOwnerId(c && c.id ? c.id : cid);
        if (!tid || tid === pov || !isPlain(c) || c.pending || isHiddenChar(c)) continue;
        const num = c.number || c.phone || '';
        if (num && normalizeDialNumber(num) === normNum) return { kind: 'cast', cid: tid, name: c.name || tid };
    }
    for (const cc of st.customContacts) {
        if (cc.number && normalizeDialNumber(cc.number) === normNum) return { kind: 'custom', id: cc.id, name: cc.savedAs || cc.name };
    }
    return null;
}

function appendCallLog(st, entry) {
    st.callLogs = [...st.callLogs, entry].slice(-STORE_CAPS.callLogs);
}

async function handlePhone(host, pov, d) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const s = host.S();
    const snap = capturePop(host, pov);
    const op = cleanLine(d.op, 24);
    const cm = clockMeta(m.clock);

    if (op === 'callEnd') {
        const sess = host.state.liveCalls && hasOwn(host.state.liveCalls, pov) ? host.state.liveCalls[pov] : null;
        if (!sess) return { ok: false, error: 'No active call.' };
        if (d.callId != null && String(d.callId).trim() !== '') {
            if (cleanId(d.callId, 64) !== sess.callId) return { ok: false, error: 'Call ID mismatch.' };
        } else if (d.cid != null && String(d.cid).trim() !== '') {
            if (safeOwnerId(d.cid) !== sess.cid) return { ok: false, error: 'Call contact mismatch.' };
        }
        return endLiveCall(host, pov, 'user', { snap, refresh: d.refresh === true });
    }

    if (op === 'vmRead' || op === 'vmUnread' || op === 'vmDelete') {
        const st = ensureOwnerAppState(m, pov);
        if (!st) return { ok: false, error: 'App state limit reached.' };
        const id = cleanId(d.id, 64);
        if (!id) return { ok: false, error: 'Missing voicemail ID.' };
        if (op === 'vmDelete') {
            st.voicemails = st.voicemails.filter(v => v.id !== id);
            delete st.read[scopedKey('voicemail', id)];
        } else {
            const on = op === 'vmRead';
            const vm = st.voicemails.find(v => v.id === id);
            if (vm) vm.read = on;
            toggleScoped(st.read, 'voicemail', id, on, STORE_CAPS.read);
        }
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id };
    }

    if (op === 'leaveVoicemail') {
        const st = ensureOwnerAppState(m, pov);
        if (!st) return { ok: false, error: 'App state limit reached.' };
        const rawCid = d.cid || d.to;
        const number = cleanLine(d.number || '', 64);
        let cid = '';
        if (rawCid != null && String(rawCid).trim() !== '') {
            cid = resolveValidPeer(host, m, pov, rawCid, { requireCast: true });
            if (!cid) return { ok: false, error: 'Recipient unavailable.' };
        } else if (number) {
            const hit = lookupContactByNumber(m, pov, normalizeDialNumber(number));
            if (hit && hit.kind === 'cast') cid = hit.cid;
        }
        const transcript = cleanText(d.transcript || d.text, 2000);
        if (!transcript) return { ok: false, error: 'Enter a voicemail message.' };
        if (cid) {
            const br = blockReason(m, pov, cid);
            if (br) { const error = blockedMessage(host, br, cid); toast(host, 'warning', error); return { ok: false, blocked: true, reason: publicBlockReason(br), error }; }
        }
        if (hasPovSpoiler(host, m, cid ? [pov, cid] : [pov], transcript)) return { ok: false, error: 'Voicemail contains restricted content.' };
        const id = makeUid('vm');
        const words = transcript.split(/\s+/).filter(Boolean).length;
        const durationSec = Math.max(3, Math.min(180, Math.round(words / 2.2)));
        const vmOut = { id, from: pov, fromName: host.nameOf(pov), to: cid || '', number, transcript, durationSec, direction: 'out', read: true, time: cm.time, day: cm.day, date: cm.date, at: cm.at };
        st.voicemails = [...st.voicemails, vmOut].slice(-STORE_CAPS.voicemails);
        if (cid && isPlain(m.cast) && hasOwn(m.cast, cid) && cid !== pov) {
            const rSt = ensureOwnerAppState(m, cid);
            if (rSt) rSt.voicemails = [...rSt.voicemails, Object.assign({}, vmOut, { direction: 'in', read: false })].slice(-STORE_CAPS.voicemails);
            const su = host.threadSummaries().find(x => x.members.length === 2 && x.members.includes(pov) && x.members.includes(cid)) || { lines: [] };
            host.addUserRecord('user', `[[PHONE:${pov.toUpperCase()}:WITH=${cid}]]\n[${pov}] ${host.nextTime(su.lines)}** [CALL:${cid}:voicemail|"${cleanDslToken(transcript, 400)}"]`);
            host.queueStory({ kind: 'call', text: `${host.nameOf(pov)} left a voicemail for ${host.nameOf(cid)}: "${safeSingleLine(transcript, 200)}".`, chars: [pov, cid], knowers: [pov, cid], by: pov });
        }
        recordAct(m, { what: 'voicemail', who: pov, to: cid ? [cid] : (number ? [normalizeDialNumber(number)] : []), app: 'phone', target: id });
        saveAndRefresh(host, { rebuild: true, inject: true, refresh: d.refresh !== false });
        return { ok: true, voicemail: vmOut };
    }

    if (op === 'replyWithText') {
        const cid = resolveValidPeer(host, m, pov, d.cid || d.to, { requireCast: true });
        if (!cid) return { ok: false, error: 'Recipient unavailable.' };
        const text = sanitizeOutgoingText(host, d.text, pov, [cid], 1000);
        if (!text) return { ok: false, error: 'Missing recipient or text.' };
        const br = blockReason(m, pov, cid);
        if (br) { const error = blockedMessage(host, br, cid); toast(host, 'warning', error); return { ok: false, blocked: true, reason: publicBlockReason(br), error }; }
        if (hasPovSpoiler(host, m, [pov, cid], text)) return { ok: false, error: 'Message contains restricted content.' };
        const ckey = host.ckeyFor(pov, [cid]);
        const su = host.threadSummaries().find(x => x.ckey === ckey) || { lines: [] };
        host.addUserRecord('user', `[[PHONE:${pov.toUpperCase()}:WITH=${cid}]]\n[${pov}] ${host.nextTime(su.lines)}** ${text}`);
        host.queueStory({ kind: 'text', text: `${host.nameOf(pov)} texted ${host.nameOf(cid)}: "${text}".`, chars: [pov, cid], knowers: [pov, cid], by: pov });
        recordAct(m, { what: 'text', who: pov, to: [cid], app: 'phone', op: 'replyWithText' });
        saveAndRefresh(host, { rebuild: true, inject: true, refresh: d.refresh !== false });
        return { ok: true, ckey };
    }

    if (op === 'dial') {
        return withBusy(host, 'call', busyIdOf(d, 'dial'), async () => {
            const st = ensureOwnerAppState(m, pov);
            if (!st) return { ok: false, error: 'App state limit reached.' };
            const rawNum = cleanLine(d.number, 64);
            const normNum = normalizeDialNumber(rawNum);
            if (!normNum) {
                const res = { phxCall: true, kind: 'invalid', answered: false, status: 'no_answer', error: 'Enter a valid number.' };
                postIfSamePop(host, snap, res);
                return { ok: false, error: res.error };
            }
            const hotlines = PI.normalizeHotlines(m.hotlines);
            const hIdx = hotlines.findIndex(h => h.enabled && h.normNumber === normNum);
            if (hIdx >= 0) {
                const h = hotlines[hIdx];
                const firstTime = !h.dialedBy.includes(pov);
                const pool = h.responses.length ? h.responses : [h.response];
                const rawTranscript = pool[h.dialedCount % pool.length] || h.response;
                const safeLabel = (h.hideFromMe || hasPovSpoiler(host, m, [pov], h.label)) ? (h.number || 'Hotline') : h.label;
                const transcript = hasPovSpoiler(host, m, [pov], rawTranscript) ? '(The recording is unreadable.)' : rawTranscript;
                h.dialedCount += 1;
                if (firstTime) h.dialedBy.push(pov);
                m.hotlines = hotlines;
                if (!h.hideFromMe && !st.discoveredHotlines.includes(h.id)) {
                    st.discoveredHotlines = [...st.discoveredHotlines, h.id].slice(-STORE_CAPS.discoveredHotlines);
                }
                let flagSet = '';
                if (h.setFlag && (!h.once || firstTime)) {
                    const flags = new Set(Array.isArray(m.flags) ? m.flags : []);
                    flags.add(h.setFlag);
                    m.flags = [...flags];
                    flagSet = h.setFlag;
                }
                appendCallLog(st, {
                    id: makeUid('cl'), with: '', withName: safeLabel, number: h.number, hotlineId: h.hideFromMe ? '' : h.id,
                    direction: 'out', status: 'hotline', turns: [{ by: safeLabel, text: transcript, at: cm.at }],
                    transcript, durationSec: Math.max(5, Math.min(180, Math.round(transcript.length / 12))),
                    time: cm.time, day: cm.day, date: cm.date, at: cm.at,
                });
                recordAct(m, { what: 'dial', who: pov, to: [normNum, h.id], app: 'phone', number: normNum, hotlineId: h.id, target: h.id });
                host.saveMemory();
                let eventFired = false; let eventArmed = false; let evHidden = false;
                if (h.eventId && (!h.once || firstTime) && Array.isArray(m.events)) {
                    const ev = m.events.find(x => isPlain(x) && x.id === h.eventId);
                    if (ev) {
                        evHidden = !!(ev.hideFromMe || ev.mode === 'surprise');
                        const maxRuns = Number(ev.maxRuns) || 0;
                        const runs = Number(ev.runs) || 0;
                        const eligible = ev.enabled !== false && !(maxRuns > 0 && runs >= maxRuns);
                        if (eligible) {
                            if (ev.mode === 'suggest') {
                                m.suggestions = Array.isArray(m.suggestions) ? m.suggestions : [];
                                if (!m.suggestions.some(x => x && x.eventId === ev.id)) {
                                    m.suggestions.push({ id: makeUid('sg'), eventId: ev.id, name: ev.name, prompt: ev.prompt, at: Date.now(), via: `hotline:${h.id}` });
                                }
                                eventArmed = true;
                                host.saveMemory();
                            } else if (s.ai && s.ai.enabled && typeof host.fireEvent === 'function') {
                                const quiet = ev.mode === 'surprise' || !!ev.hideFromMe;
                                if (ev.mode === 'approve' && typeof host.approveEvent === 'function') {
                                    const env = typeof host.eventEnv === 'function' ? host.eventEnv() : { turn: m.turn || 0 };
                                    const ans = await host.approveEvent(ev, env);
                                    if (!alive(host, epoch, m)) return { ok: false, error: 'Chat changed.' };
                                    ev.state = isPlain(ev.state) ? ev.state : {};
                                    if (ans && ans.action === 'skip') {
                                        ev.enabled = !!ev.recurring;
                                        ev.state.lastTurn = env.turn;
                                        host.saveMemory();
                                    } else if (ans && ans.action === 'delay') {
                                        ev.state.delayedUntil = env.turn + Math.max(1, Number(ans.turns) || 1);
                                        eventArmed = true;
                                        host.saveMemory();
                                    } else if (ans && ans.action === 'allow') {
                                        const ap = ans.prompt || ev.prompt;
                                        eventFired = !!(await host.fireEvent(ev, { prompt: ap, approvedPrompt: ap, env, manual: true, quiet, noBatch: true }));
                                    }
                                } else {
                                    eventFired = !!(await host.fireEvent(ev, { manual: true, quiet, noBatch: true }));
                                }
                            } else {
                                ev.state = Object.assign({}, ev.state || {}, { armedTurn: m.turn || 0 });
                                eventArmed = true;
                                host.saveMemory();
                            }
                        }
                    }
                }
                if (!alive(host, epoch, m)) return { ok: false, error: 'Chat changed.' };
                const hideMeta = !!(h.hideFromMe || h.secret || h.unlisted);
                const payload = {
                    phxCall: true, kind: 'hotline', answered: true, status: 'hotline',
                    hotlineId: h.hideFromMe ? '' : h.id, label: safeLabel,
                    number: h.number, normNumber: normNum, transcript,
                };
                if (!hideMeta && flagSet && !hasPovSpoiler(host, m, [pov], flagSet)) payload.flagSet = flagSet;
                if (!hideMeta && !evHidden) { payload.eventFired = eventFired; payload.eventArmed = eventArmed; }
                postIfSamePop(host, snap, payload);
                if (d.refresh === true) host.refreshPopout();
                return Object.assign({ ok: true }, payload);
            }

            const hit = lookupContactByNumber(m, pov, normNum);
            if (hit && hit.kind === 'cast') {
                recordAct(m, { what: 'dial', who: pov, to: [normNum, hit.cid], app: 'phone', number: normNum, target: hit.cid });
                const br = blockReason(m, pov, hit.cid);
                if (br) {
                    const isYouBlocked = br === 'you_blocked';
                    const reason = publicBlockReason(br);
                    const error = blockedMessage(host, br, hit.cid);
                    appendCallLog(st, { id: makeUid('cl'), with: hit.cid, withName: hit.name, number: rawNum, hotlineId: '', direction: 'out', status: isYouBlocked ? 'blocked' : 'no_answer', turns: [], transcript: '', durationSec: 0, time: cm.time, day: cm.day, date: cm.date, at: cm.at });
                    host.saveMemory();
                    toast(host, 'warning', error);
                    postIfSamePop(host, snap, { phxCall: true, kind: 'contact', cid: hit.cid, name: hit.name, number: normNum, answered: false, blocked: isYouBlocked, status: isYouBlocked ? 'blocked' : 'no_answer', reason, error });
                    return { ok: false, blocked: true, reason, error };
                }
                host.saveMemory();
                if (d.useAi === true && s.ai.enabled && s.ai.calls) {
                    const ok = await host.phoneCall(hit.cid, { skipBusy: true, logAct: true });
                    return ok
                        ? { ok: true, kind: 'contact', cid: hit.cid, number: normNum }
                        : { ok: false, kind: 'contact', cid: hit.cid, number: normNum, error: 'Call could not be completed.' };
                }
                const payload = { phxCall: true, kind: 'contact', cid: hit.cid, name: hit.name, number: normNum, answered: false, status: 'no_answer', canCallAi: !!(s.ai.enabled && s.ai.calls), transcript: '' };
                postIfSamePop(host, snap, payload);
                return Object.assign({ ok: true }, payload);
            }

            // Custom contact or unknown number: immediate 0-token no-answer (no 45s hang).
            const label = hit ? hit.name : rawNum;
            const transcript = hit ? 'No answer. Leave a voicemail after the tone.' : 'The number you dialed could not be reached.';
            appendCallLog(st, { id: makeUid('cl'), with: '', withName: label, number: rawNum, hotlineId: '', direction: 'out', status: 'no_answer', turns: [], transcript, durationSec: 0, time: cm.time, day: cm.day, date: cm.date, at: cm.at });
            recordAct(m, { what: 'dial', who: pov, to: [normNum], app: 'phone', number: normNum, target: normNum });
            host.saveMemory();
            const payload = { phxCall: true, kind: hit ? 'custom' : 'unknown', name: label, number: normNum, answered: false, status: 'no_answer', transcript };
            postIfSamePop(host, snap, payload);
            return Object.assign({ ok: true }, payload);
        }, { op: 'dial', snap });
    }

    if (op === 'callStart' || op === 'callTurn') {
        return withBusy(host, 'call', busyIdOf(d, d.callId || d.cid || op), async () => {
            host.state.liveCalls = host.state.liveCalls || Object.create(null);
            let sess = op === 'callTurn' && hasOwn(host.state.liveCalls, pov) ? host.state.liveCalls[pov] : null;
            let pushedTurn = null;
            if (op === 'callStart') {
                const cid = resolveValidPeer(host, m, pov, d.cid, { requireCast: true });
                if (!cid) return { ok: false, error: 'Pick a valid contact to call.' };
                const br = blockReason(m, pov, cid);
                if (br) {
                    const isYouBlocked = br === 'you_blocked';
                    const reason = publicBlockReason(br);
                    const error = blockedMessage(host, br, cid);
                    toast(host, 'warning', error);
                    postIfSamePop(host, snap, { phxCall: true, live: true, answered: false, blocked: isYouBlocked, status: isYouBlocked ? 'blocked' : 'no_answer', reason, error });
                    return { ok: false, blocked: true, reason, error };
                }
                if (!s.ai.enabled || !s.ai.calls) {
                    const error = 'AI calls are turned off.';
                    postIfSamePop(host, snap, { phxCall: true, live: true, answered: false, status: 'no_answer', error });
                    return { ok: false, error };
                }
                sess = { callId: makeUid('lc'), cid, name: host.nameOf(cid), turns: [], startedAt: Date.now(), aiTurns: 0, busy: true };
                host.state.liveCalls[pov] = sess;
                recordAct(m, { what: 'call', who: pov, to: [cid], app: 'phone', op: 'live' });
            } else {
                if (!sess || (d.callId && sess.callId !== d.callId)) return { ok: false, error: 'No active call.' };
                if (!s.ai.enabled || !s.ai.calls) return { ok: false, error: 'AI calls are turned off.' };
                if (sess.busy) return { ok: false, error: 'Wait for the current call turn to finish.' };
                if (sess.aiTurns >= MAX_LIVE_CALL_TURNS) {
                    return endLiveCall(host, pov, 'turn_limit', { snap, refresh: d.refresh === true });
                }
                const brPre = blockReason(m, pov, sess.cid);
                if (brPre) {
                    delete host.state.liveCalls[pov];
                    const error = blockedMessage(host, brPre, sess.cid);
                    postIfSamePop(host, snap, { phxCall: true, live: true, callId: sess.callId, cid: sess.cid, answered: false, ended: true, blocked: brPre === 'you_blocked', reason: publicBlockReason(brPre), error });
                    return { ok: false, blocked: true, reason: publicBlockReason(brPre), error };
                }
                const line = cleanText(d.text, 600);
                if (!line) return { ok: false, error: 'Say something first.' };
                if (hasPovSpoiler(host, m, [pov, sess.cid], line)) return { ok: false, error: 'Message contains restricted content.' };
                sess.busy = true;
                pushedTurn = { by: pov, text: line, at: Date.now() };
                sess.turns.push(pushedTurn);
            }
            const rollbackTurn = () => {
                if (!pushedTurn) return;
                const ti = sess.turns.indexOf(pushedTurn);
                if (ti >= 0) sess.turns.splice(ti, 1);
                pushedTurn = null;
            };
            const cid = sess.cid;
            const povName = host.nameOf(pov);
            const calleeName = host.nameOf(cid);
            let j = {};
            try {
                const { absent, ctxText, castText } = aiResponderContext(host, [cid], 'calls', [pov, cid]);
                const soFar = sess.turns.map(t => `${t.by === pov ? povName : calleeName}: ${t.text}`).join('\n') || '(phone just started ringing)';
                const sys = `You play ${calleeName} on a live phone call with ${povName}. Keep each spoken turn natural and brief (1–3 sentences). Never reveal secrets or facts ${calleeName} does not know. Reply with ONLY JSON: { "answered": true, "line": "...", "ended": false }.`;
                const user = `CONTEXT:\n${ctxText}\n\nCAST:\n${castText}\n\nCALL SO FAR (turn ${sess.aiTurns + 1}/${MAX_LIVE_CALL_TURNS}):\n${soFar}\n\nWrite ${calleeName}'s next response as JSON.`;
                const raw = await host.callPhoneAI({ system: sys, user }, s, {
                    maxTokens: 350, kind: 'calls', label: `live call ${calleeName}`,
                    manual: true, isolated: absent, psycheIds: [cid], psycheOnly: true,
                    ids: [pov, cid], audience: [pov, cid], viewer: [cid], pov: cid,
                });
                if (!alive(host, epoch, m)) return { ok: false, error: 'Chat changed.' };
                if (!host.state.liveCalls || host.state.liveCalls[pov] !== sess) return { ok: false, error: 'Call ended.' };
                j = host.parseJsonLoose(raw) || {};
            } catch (err) {
                rollbackTurn();
                const stillActive = !!(host.state.liveCalls && host.state.liveCalls[pov] === sess);
                if (op === 'callStart' && stillActive) delete host.state.liveCalls[pov];
                if (!isAbort(err) && alive(host, epoch, m) && stillActive) {
                    const error = safeErr(host, err);
                    postIfSamePop(host, snap, { phxCall: true, live: true, callId: sess.callId, cid, answered: op !== 'callStart', ended: op === 'callStart', error });
                    toast(host, 'warning', error, 'Phone Sim: call failed');
                    return { ok: false, error };
                }
                return { ok: false, error: 'Cancelled.' };
            } finally {
                sess.busy = false;
            }
            const brPost = blockReason(m, pov, cid);
            if (brPost) {
                rollbackTurn();
                if (host.state.liveCalls && host.state.liveCalls[pov] === sess) delete host.state.liveCalls[pov];
                const error = blockedMessage(host, brPost, cid);
                postIfSamePop(host, snap, { phxCall: true, live: true, callId: sess.callId, cid, answered: false, ended: true, blocked: brPost === 'you_blocked', reason: publicBlockReason(brPost), error });
                return { ok: false, blocked: true, reason: publicBlockReason(brPost), error };
            }
            if (op === 'callStart' && j.answered === false) {
                delete host.state.liveCalls[pov];
                const liveSt = ensureOwnerAppState(m, pov);
                if (liveSt) {
                    appendCallLog(liveSt, { id: sess.callId, with: cid, withName: calleeName, number: '', hotlineId: '', direction: 'out', status: 'no_answer', turns: [], transcript: '(no answer)', durationSec: 0, time: cm.time, day: cm.day, date: cm.date, at: cm.at });
                    host.saveMemory();
                }
                postIfSamePop(host, snap, { phxCall: true, live: true, callId: sess.callId, cid, answered: false, ended: true, status: 'no_answer', turns: [] });
                return { ok: true, answered: false, ended: true };
            }
            const replyLine = cleanText(j.line || j.transcript || '…', 800);
            if (hasPovSpoiler(host, m, [pov, cid], replyLine)) {
                rollbackTurn();
                const error = 'Call response blocked by spoiler guard.';
                if (op === 'callStart' && host.state.liveCalls && host.state.liveCalls[pov] === sess) delete host.state.liveCalls[pov];
                postIfSamePop(host, snap, { phxCall: true, live: true, callId: sess.callId, cid, answered: op !== 'callStart', ended: op === 'callStart', error });
                return { ok: false, error };
            }
            sess.turns.push({ by: cid, text: replyLine, at: Date.now() });
            sess.aiTurns += 1;
            const shouldEnd = j.ended === true || sess.aiTurns >= MAX_LIVE_CALL_TURNS;
            if (shouldEnd) return endLiveCall(host, pov, j.ended ? 'hangup' : 'turn_limit', { snap, refresh: d.refresh === true });
            const payload = { phxCall: true, live: true, callId: sess.callId, cid, name: calleeName, answered: true, ended: false, line: replyLine, turns: sess.turns.slice(), turnsLeft: MAX_LIVE_CALL_TURNS - sess.aiTurns };
            postIfSamePop(host, snap, payload);
            return Object.assign({ ok: true }, payload);
        }, { op, snap });
    }

    return { ok: false, error: 'Unknown phone operation.' };
}

function endLiveCall(host, pov, reason = 'user', { snap = null, refresh = false } = {}) {
    const m = host.mem();
    const popSnap = snap || capturePop(host, pov);
    const sess = host.state.liveCalls && hasOwn(host.state.liveCalls, pov) ? host.state.liveCalls[pov] : null;
    if (!sess) return { ok: false, error: 'No active call.' };
    delete host.state.liveCalls[pov];
    const st = ensureOwnerAppState(m, pov);
    const cm = clockMeta(m.clock);
    const povName = host.nameOf(pov);
    const calleeName = host.nameOf(sess.cid);
    const answered = sess.turns.some(t => t.by === sess.cid);
    const transcript = sess.turns.map(t => `${t.by === pov ? povName : calleeName}: ${t.text}`).join('\n');
    const durationSec = answered ? Math.max(5, Math.min(3600, Math.round((Date.now() - sess.startedAt) / 1000) || sess.turns.length * 12)) : 0;
    if (st) {
        appendCallLog(st, {
            id: sess.callId, with: sess.cid, withName: calleeName, number: '', hotlineId: '',
            direction: 'out', status: answered ? 'answered' : 'ended',
            turns: sess.turns.slice(-STORE_CAPS.callTurns), transcript, durationSec,
            time: cm.time, day: cm.day, date: cm.date, at: cm.at,
        });
    }
    if (transcript) {
        const su = host.threadSummaries().find(x => x.members.length === 2 && x.members.includes(pov) && x.members.includes(sess.cid)) || { lines: [] };
        const short = cleanDslToken(transcript, 500);
        host.addUserRecord('user', `[[PHONE:${pov.toUpperCase()}:WITH=${sess.cid}]]\n[${pov}] ${host.nextTime(su.lines)}** [CALL:${sess.cid}:outgoing|"${short}"]`);
        host.queueStory({ kind: 'call', text: `${povName} had a phone call with ${calleeName} (${sess.turns.length} lines).`, detail: transcript.slice(0, 1200), chars: [pov, sess.cid], knowers: [pov, sess.cid], by: pov });
    }
    saveAndRefresh(host, { rebuild: true, inject: true, refresh: false });
    const payload = { phxCall: true, live: true, callId: sess.callId, cid: sess.cid, answered, ended: true, status: answered ? 'answered' : 'ended', reason, transcript, turns: sess.turns.slice() };
    postIfSamePop(host, popSnap, payload);
    if (refresh === true) host.refreshPopout();
    return Object.assign({ ok: true }, payload);
}

/* ------------------------------------------------------------------ Mail */

async function handleMail(host, pov, d) {
    const m = host.mem();
    const op = cleanLine(d.op, 24);
    const mailAppId = appIdForType(host, 'mail', 'mail');

    if (op === 'markRead' || op === 'markUnread') {
        const id = cleanId(d.id, 96);
        if (!id) return { ok: false, error: 'Missing email ID.' };
        if (op === 'markRead' && isSnooping(host.state)) return { ok: true, id, read: false, snooping: true };
        const st = ensureOwnerAppState(m, pov);
        if (!st) return { ok: false, error: 'App state limit reached.' };
        toggleScoped(st.read, 'mail', id, op === 'markRead', STORE_CAPS.read);
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, read: op === 'markRead' };
    }
    const st = ensureOwnerAppState(m, pov);
    if (!st) {
        if (['send', 'reply', 'compose', 'aiReply'].includes(op)) {
            postBusy(host, host.state.chatEpoch, 'mail', busyIdOf(d, op === 'aiReply' ? 'aiReply' : 'send'), false, 'App state limit reached.', { op, snap: capturePop(host, pov) });
        }
        return { ok: false, error: 'App state limit reached.' };
    }
    if (op === 'star' || op === 'moveFolder') {
        const id = cleanId(d.id, 96);
        if (!id) return { ok: false, error: 'Missing email ID.' };
        const cur = hasOwn(st.mail.meta, id) && isPlain(st.mail.meta[id]) ? Object.assign({}, st.mail.meta[id]) : { starred: false, folder: 'inbox' };
        if (op === 'star') cur.starred = typeof d.on === 'boolean' ? d.on : !cur.starred;
        else {
            const folder = cleanLine(d.folder, 16).toLowerCase();
            if (!MAIL_FOLDERS.includes(folder)) return { ok: false, error: 'Invalid folder.' };
            cur.folder = folder;
        }
        if (cur.starred || cur.folder !== 'inbox') setCapped(st.mail.meta, id, cur, STORE_CAPS.mailMeta);
        else delete st.mail.meta[id];
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, meta: cur };
    }
    if (op === 'saveDraft') {
        const id = cleanId(d.id, 64) || makeUid('dr');
        const img = cleanId(d.img, 160);
        if (img && !canViewerSeeImg(host, img, pov, { asSender: true })) return { ok: false, error: 'Attachment image is not accessible.' };
        const attachments = PI.normAttachments(d.attachments).filter(a => !a.img || canViewerSeeImg(host, a.img, pov, { asSender: true }));
        const draft = {
            id,
            to: cleanLine(d.to, 120),
            subject: cleanLine(d.subject, 160),
            body: cleanText(d.body, 6000),
            replyTo: cleanId(d.replyTo, 96),
            img,
            attachments,
            updatedAt: Date.now(),
        };
        const attText = attachments.map(a => `${a.name || ''} ${a.url || ''} ${a.snippet || ''}`).join('\n');
        if (hasPovSpoiler(host, m, [pov], `${draft.to}\n${draft.subject}\n${draft.body}\n${attText}`)) {
            return { ok: false, error: 'Draft contains restricted content.' };
        }
        const idx = st.mail.drafts.findIndex(x => x.id === id);
        if (idx >= 0) st.mail.drafts[idx] = draft;
        else st.mail.drafts = [...st.mail.drafts, draft].slice(-STORE_CAPS.mailDrafts);
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, draft };
    }
    if (op === 'deleteDraft') {
        const id = cleanId(d.id, 64);
        if (!id) return { ok: false, error: 'Missing draft ID.' };
        st.mail.drafts = st.mail.drafts.filter(x => x.id !== id);
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id };
    }
    if (op === 'unsubscribe') {
        const subId = cleanId(d.subId || d.id, 120);
        if (!subId) return { ok: false, error: 'Missing subscription ID.' };
        const allSubs = typeof host.listAppSubscriptions === 'function' ? host.listAppSubscriptions({}) : [];
        const matches = allSubs.filter(c => isPlain(c) && (c.id === subId || c.subId === subId));
        if (matches.length) {
            const matchMine = matches.find(c => safeOwnerId(c.target || c.owner) === pov)
                || matches.find(c => safeOwnerId(c.owner) === pov)
                || matches.find(c => !c.target && !c.owner && safeOwnerId(c.who) === pov);
            if (!matchMine) return { ok: false, error: 'Cannot unsubscribe another phone.' };
            const ok = host.unsubscribeApp(matchMine.id || subId, { pause: !!d.pause });
            if (!ok) return { ok: false, error: 'Could not unsubscribe.' };
            if (!d.pause && !st.mail.unsubscribed.includes(subId)) {
                st.mail.unsubscribed = [...st.mail.unsubscribed, subId].slice(-STORE_CAPS.mailUnsub);
            }
            saveAndRefresh(host, { refresh: d.refresh !== false });
            toast(host, 'info', d.pause ? 'Subscription paused.' : 'Unsubscribed.');
            return { ok: true, subId, paused: !!d.pause, local: false };
        }
        if (!d.pause && !st.mail.unsubscribed.includes(subId)) {
            st.mail.unsubscribed = [...st.mail.unsubscribed, subId].slice(-STORE_CAPS.mailUnsub);
        }
        saveAndRefresh(host, { refresh: d.refresh !== false });
        toast(host, 'info', d.pause ? 'Subscription paused.' : 'Unsubscribed from mailing list.');
        return { ok: true, subId, paused: !!d.pause, local: true };
    }
    if (op === 'send' || op === 'reply' || op === 'compose') {
        const snap = capturePop(host, pov);
        return withBusy(host, 'mail', busyIdOf(d, 'send'), async () => {
            const toRaw = cleanLine(d.to, 120);
            const subject = cleanLine(d.subject, 160) || '(no subject)';
            const body = cleanText(d.body, 6000);
            const replyTo = cleanId(d.replyTo, 96);
            if (!toRaw || (!body && !d.img && !(Array.isArray(d.attachments) && d.attachments.length))) {
                return { ok: false, error: 'Enter a recipient and message.' };
            }
            if (isHiddenCastRef(m, toRaw)) return { ok: false, error: 'Recipient unavailable.' };
            const recip = resolveCastRecipient(m, toRaw);
            if (recip && recip !== pov) {
                const br = blockReason(m, pov, recip);
                if (br) { const error = blockedMessage(host, br, recip); toast(host, 'warning', error); return { ok: false, blocked: true, reason: publicBlockReason(br), error }; }
            }
            const aud = recip ? [pov, recip] : [pov];
            const attachments = PI.normAttachments(d.attachments);
            const attText = attachments.map(a => `${a.name || ''} ${a.url || ''} ${a.snippet || ''}`).join('\n');
            if (hasPovSpoiler(host, m, aud, `${toRaw}\n${subject}\n${body}\n${attText}`)) return { ok: false, error: 'Email contains restricted content.' };
            const img = cleanId(d.img, 160);
            if (img && (!canViewerSeeImg(host, img, pov, { asSender: true }) || (recip && !canViewerSeeImg(host, img, recip, { isRecipient: true })))) {
                return { ok: false, error: 'Attached image is restricted for this recipient.' };
            }
            for (const a of attachments) {
                if (a.img && (!canViewerSeeImg(host, a.img, pov, { asSender: true }) || (recip && !canViewerSeeImg(host, a.img, recip, { isRecipient: true })))) {
                    return { ok: false, error: 'An attachment image is restricted for this recipient.' };
                }
            }
            const cm = clockMeta(m.clock);
            const id = makeUid('ml');
            const toName = recip ? host.nameOf(recip) : toRaw;
            const sentRow = { id, to: recip || toRaw, toName, from: pov, subject, body, replyTo, img, attachments, time: cm.time, day: cm.day, date: cm.date, at: cm.at };
            st.mail.sent = [...st.mail.sent, sentRow].slice(-STORE_CAPS.mailSent);
            if (replyTo) setCapped(st.mail.replyTo, id, replyTo, STORE_CAPS.mailReplyTo);
            const draftId = cleanId(d.draftId, 64);
            if (draftId) st.mail.drafts = st.mail.drafts.filter(x => x.id !== draftId);
            if (recip && recip !== pov) {
                host.state.memory.addFeed(recip, mailAppId, [{
                    id, from: host.nameOf(pov), fromId: pov, by: pov, to: recip,
                    subject, title: subject, body, replyTo: replyTo || undefined,
                    img: img || undefined, attachments: attachments.length ? attachments : undefined,
                    kind: 'mail', time: cm.time, day: cm.day, date: cm.date, at: cm.at,
                }]);
            }
            host.queueStory({ kind: 'act', text: `${host.nameOf(pov)} emailed ${toName} (“${subject}”).`, chars: aud, knowers: aud, by: pov });
            recordAct(m, { what: 'mail', who: pov, to: [recip || toRaw], app: mailAppId, target: id });
            const curScr = String((host.state.pop && (host.state.pop.screen || host.state.pop.activeScreen)) || '');
            const retScreen = curScr.endsWith('-compose') ? mailAppId : '';
            saveAndRefresh(host, { rebuild: true, refresh: d.refresh !== false, screen: retScreen, snap });
            let aiReply = null;
            if (d.requestReply === true && recip && recip !== pov) {
                aiReply = await generateMailReply(host, pov, recip, sentRow, mailAppId);
            }
            return { ok: true, id, sent: sentRow, deliveredTo: recip || '', aiReply };
        }, { op, snap });
    }
    if (op === 'aiReply') {
        const snap = capturePop(host, pov);
        return withBusy(host, 'mail', busyIdOf(d, 'aiReply'), async () => {
            const id = cleanId(d.id, 96);
            const sentRow = st.mail.sent.find(x => x.id === id);
            if (!sentRow) return { ok: false, error: 'Sent email not found.' };
            const recip = resolveCastRecipient(m, sentRow.to);
            if (!recip || recip === pov) return { ok: false, error: 'Recipient is not an in-cast character.' };
            return generateMailReply(host, pov, recip, sentRow, mailAppId);
        }, { op, snap });
    }
    return { ok: false, error: 'Unknown mail operation.' };
}

async function generateMailReply(host, pov, recip, sentRow, mailAppId) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const s = host.S();
    if (!s.ai.enabled) return { ok: false, error: 'Phone AI is turned off.' };
    const br = blockReason(m, pov, recip);
    if (br) return { ok: false, blocked: true, reason: publicBlockReason(br), error: blockedMessage(host, br, recip) };
    const { absent, ctxText, castText } = aiResponderContext(host, [recip], 'replies', [pov, recip]);
    const rName = host.nameOf(recip), pName = host.nameOf(pov);
    const sys = `You write an in-character email reply from ${rName} to ${pName}. Never reveal secrets or facts ${rName} does not know. Reply with ONLY JSON: { "subject": "...", "body": "..." }.`;
    const user = `CONTEXT:\n${ctxText}\n\nCAST:\n${castText}\n\nEMAIL FROM ${pName}:\nSubject: ${sentRow.subject}\n${sentRow.body}\n\nWrite the JSON reply.`;
    const raw = await host.callPhoneAI({ system: sys, user }, s, {
        maxTokens: 600, kind: 'replies', label: `email reply from ${rName}`,
        manual: true, isolated: absent, psycheIds: [recip], psycheOnly: true,
        ids: [pov, recip], audience: [pov, recip], viewer: [recip], pov: recip,
    });
    if (!alive(host, epoch, m)) return { ok: false, error: 'Chat changed.' };
    const brPost = blockReason(m, pov, recip);
    if (brPost) return { ok: false, blocked: true, reason: publicBlockReason(brPost), error: blockedMessage(host, brPost, recip) };
    const j = host.parseJsonLoose(raw) || {};
    const subject = cleanLine(j.subject || `Re: ${sentRow.subject}`, 160);
    const body = cleanText(j.body || '', 4000);
    if (!body || hasPovSpoiler(host, m, [pov, recip], `${subject}\n${body}`)) return { ok: false, error: 'Reply blocked or empty.' };
    const cm = clockMeta(m.clock);
    const reply = { id: makeUid('ml'), from: rName, fromId: recip, by: recip, to: pov, subject, title: subject, body, replyTo: sentRow.id, kind: 'mail', time: cm.time, day: cm.day, date: cm.date, at: cm.at };
    host.state.memory.addFeed(pov, mailAppId, [reply]);
    saveAndRefresh(host, { rebuild: true, refresh: true });
    return { ok: true, reply };
}

/* ------------------------------------------------------------------ News */

async function handleNews(host, pov, d) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const op = cleanLine(d.op, 24);
    const id = cleanId(d.id, 96);

    if (op === 'aiComment' || op === 'aiFollowup') {
        const snap = capturePop(host, pov);
        return withBusy(host, 'refreshfeed', busyIdOf(d, id || op), async () => {
            const newsApp = resolveAppKey(host, d.app, 'news');
            if (!newsApp) return { ok: false, error: 'Invalid news app.' };
            if (!id) return { ok: false, error: 'Missing article ID.' };
            const hit = findFeedItem(m, pov, newsApp, 'news', id);
            if (!hit) return { ok: false, error: 'Article not found.' };
            const isFollow = op === 'aiFollowup';
            if (hit.scope !== 'public') {
                return { ok: false, error: isFollow ? 'Follow-ups are only available for public articles.' : 'AI comments are only available for public articles.' };
            }
            const s = host.S();
            if (!s.ai.enabled) return { ok: false, error: 'Phone AI is turned off.' };
            const sys = isFollow
                ? 'Write a brief public follow-up news article using ONLY public knowledge. Reply with ONLY JSON: { "title": "...", "body": "...", "source": "...", "tag": "..." }.'
                : 'Write 2–3 short, realistic public reader comments on a news article using ONLY public knowledge. Reply with ONLY JSON: { "comments": [{ "by": "handle", "text": "..." }] }.';
            const user = `WORLD:\n${host.worldFor('news', { includeHidden: false })}\n\nARTICLE:\n${hit.item.title || ''}\n${hit.item.body || ''}\n\nWrite the JSON now.`;
            const raw = await host.callPhoneAI({ system: sys, user }, s, { maxTokens: 500, kind: 'news', label: isFollow ? 'news follow-up' : 'news comments', manual: true, isPublic: true, noPsyche: true });
            if (!alive(host, epoch, m)) return { ok: false, error: 'Chat changed.' };
            const j = host.parseJsonLoose(raw) || {};
            const cm = clockMeta(m.clock);
            if (isFollow) {
                const title = cleanLine(j.title, 160), body = cleanText(j.body, 2500);
                const source = cleanLine(j.source || hit.item.source || 'News', 60);
                const tag = cleanLine(j.tag || 'Follow-up', 24);
                if (!title || hasPovSpoiler(host, m, [], `${title}\n${body}\n${source}\n${tag}`, { isPublic: true })) return { ok: false, error: 'Follow-up blocked or empty.' };
                const art = { id: makeUid('nw'), title, body, source, tag, followUpTo: id, day: cm.day, date: cm.date, time: cm.time, at: cm.at };
                const added = host.state.memory.addPublic(newsApp, art);
                if (!added.length) return { ok: false, error: 'Duplicate follow-up article.' };
                saveAndRefresh(host, { rebuild: true, refresh: true });
                return { ok: true, article: art };
            }
            const added = (Array.isArray(j.comments) ? j.comments : []).slice(0, 4).map(x => {
                if (!isPlain(x)) return null;
                const by = cleanLine(x.by || 'reader', 40), text = cleanText(x.text, 400);
                if (!text || hasPovSpoiler(host, m, [], `${by}\n${text}`, { isPublic: true })) return null;
                return { id: makeUid('nc'), by, text, day: cm.day, date: cm.date, time: cm.time, at: cm.at };
            }).filter(Boolean);
            hit.item.id = hit.item.id || id;
            hit.item.comments = [...(Array.isArray(hit.item.comments) ? hit.item.comments : []), ...added].slice(-50);
            saveAndRefresh(host, { rebuild: true, refresh: true });
            return { ok: true, comments: added };
        }, { op, snap });
    }

    const newsApp = resolveAppKey(host, d.app, 'news');
    if (!newsApp) return { ok: false, error: 'Invalid news app.' };
    if (!id) return { ok: false, error: 'Missing article ID.' };
    const st = ensureOwnerAppState(m, pov);
    if (!st) return { ok: false, error: 'App state limit reached.' };

    if (op === 'save') {
        const r = toggleScoped(st.saves, 'news', id, d.on);
        if (r.on) recordAct(m, { what: 'save', who: pov, app: newsApp, target: id });
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, saved: r.on };
    }
    const hit = findFeedItem(m, pov, newsApp, 'news', id);
    if (!hit) return { ok: false, error: 'Article not found.' };
    if (op === 'comment') {
        const text = cleanText(d.text, 800);
        if (!text) return { ok: false, error: 'Write a comment first.' };
        if (hasPovSpoiler(host, m, [], text, { isPublic: true })) return { ok: false, error: 'Comment contains restricted content.' };
        const cm = clockMeta(m.clock);
        const c = { id: makeUid('nc'), by: pov, text, day: cm.day, date: cm.date, time: cm.time, at: cm.at };
        hit.item.id = hit.item.id || id;
        hit.item.comments = [...(Array.isArray(hit.item.comments) ? hit.item.comments : []), c].slice(-50);
        recordAct(m, { what: 'comment', who: pov, app: newsApp, target: id });
        saveAndRefresh(host, { rebuild: true, refresh: d.refresh !== false });
        return { ok: true, comment: c };
    }
    return { ok: false, error: 'Unknown news operation.' };
}

/* ------------------------------------------------------------------ Social */

async function handleSocial(host, pov, d) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const op = cleanLine(d.op, 24);
    const snooping = isSnooping(host.state) || d.snooping === true;

    if (op === 'aiReply') {
        const id = cleanId(d.id, 96);
        const snap = capturePop(host, pov);
        return withBusy(host, 'social', busyIdOf(d, id || op), async () => {
            const socApp = resolveAppKey(host, d.app, 'social');
            if (!socApp) return { ok: false, error: 'Invalid social app.' };
            const s = host.S();
            if (!s.ai.enabled) return { ok: false, error: 'Phone AI is turned off.' };
            const hit = findFeedItem(m, pov, socApp, 'social', id);
            if (!hit) return { ok: false, error: 'Post not found.' };
            const prev = (Array.isArray(hit.item.comments) ? hit.item.comments : []).slice(-6).map(c => `${c.by}: ${c.text}`).join('\n');
            if (hit.scope !== 'public' && hasPovSpoiler(host, m, [], `${hit.item.text || ''}\n${prev}`, { isPublic: true })) {
                return { ok: false, error: 'Post contains restricted content.' };
            }
            const sys = 'Write 1–3 short, natural public social media comments on the post using ONLY public knowledge. Reply with ONLY JSON: { "comments": [{ "by": "handle", "text": "..." }] }.';
            const user = `WORLD:\n${host.worldFor('social', { includeHidden: false })}\n\nPOST by ${hit.item.by || 'user'}:\n${hit.item.text || ''}\n\nCOMMENTS:\n${prev || '(none)'}\n\nWrite JSON.`;
            const raw = await host.callPhoneAI({ system: sys, user }, s, { maxTokens: 400, kind: 'feed:social', label: 'social replies', manual: true, isPublic: true, noPsyche: true });
            if (!alive(host, epoch, m)) return { ok: false, error: 'Chat changed.' };
            const j = host.parseJsonLoose(raw) || {};
            const cm = clockMeta(m.clock);
            const added = (Array.isArray(j.comments) ? j.comments : []).slice(0, 3).map(x => {
                if (!isPlain(x)) return null;
                const by = cleanLine(x.by || 'user', 40), text = cleanText(x.text, 400);
                if (!text || hasPovSpoiler(host, m, [], `${by}\n${text}`, { isPublic: true })) return null;
                return { id: makeUid('sc'), by, text, day: cm.day, date: cm.date, time: cm.time, at: cm.at };
            }).filter(Boolean);
            hit.item.id = hit.item.id || id;
            hit.item.comments = [...(Array.isArray(hit.item.comments) ? hit.item.comments : []), ...added].slice(-60);
            saveAndRefresh(host, { rebuild: true, refresh: true });
            return { ok: true, comments: added };
        }, { op, snap });
    }

    const socApp = resolveAppKey(host, d.app, 'social');
    if (!socApp) return { ok: false, error: 'Invalid social app.' };
    if (op === 'viewStory') {
        const id = cleanId(d.id, 64);
        const list = Array.isArray(m.socialStories) ? m.socialStories : [];
        const story = list.find(x => isPlain(x) && x.id === id);
        if (!story) return { ok: false, error: 'Story not found.' };
        const author = safeOwnerId(story.by);
        if (author && author !== pov) {
            if ((isPlain(m.cast) && hasOwn(m.cast, author) && isHiddenChar(m.cast[author])) || isBlockedEitherWay(m, pov, author)) {
                return { ok: false, blocked: true, error: 'Story unavailable.' };
            }
        }
        if (!snooping && author !== pov) {
            story.viewedBy = Array.isArray(story.viewedBy) ? story.viewedBy : [];
            if (!story.viewedBy.includes(pov)) story.viewedBy.push(pov);
            host.saveMemory();
        }
        return { ok: true, id, snooping };
    }
    const st = ensureOwnerAppState(m, pov);
    if (!st) return { ok: false, error: 'App state limit reached.' };

    if (op === 'like' || op === 'save') {
        const id = cleanId(d.id, 96);
        if (!id) return { ok: false, error: 'Missing post ID.' };
        const r = toggleScoped(op === 'like' ? st.likes : st.saves, 'social', id, d.on);
        if (r.on) recordAct(m, { what: op, who: pov, app: socApp, target: id });
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, on: r.on };
    }
    if (op === 'follow') {
        const target = cleanId(d.target || d.cid || d.id, 64);
        if (!target || target === pov) return { ok: false, error: 'Invalid account.' };
        const r = toggleScoped(st.follows, 'social', target, d.on);
        if (r.on) recordAct(m, { what: 'follow', who: pov, to: [target], app: socApp, target });
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, target, on: r.on };
    }
    if (op === 'muteAuthor') {
        const target = cleanId(d.target || d.cid || d.id, 64);
        if (!target || target === pov) return { ok: false, error: 'Invalid author.' };
        const r = toggleList(st.mutedAuthors, target, d.on, STORE_CAPS.mutedAuthors);
        st.mutedAuthors = r.list;
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, target, muted: r.on };
    }
    if (op === 'pinPost') {
        const id = cleanId(d.id, 96);
        if (!id) return { ok: false, error: 'Missing post ID.' };
        const r = toggleList(st.pinnedPosts, id, d.on, STORE_CAPS.pinnedPosts);
        st.pinnedPosts = r.list;
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, pinned: r.on };
    }
    if (op === 'reportPost') {
        const id = cleanId(d.id, 96);
        if (!id) return { ok: false, error: 'Missing post ID.' };
        const reason = cleanLine(d.reason || 'Reported', 160);
        st.reportedPosts = [...st.reportedPosts.filter(x => x.id !== id), { id, reason, at: Date.now() }].slice(-STORE_CAPS.reportedPosts);
        saveAndRefresh(host, { refresh: d.refresh !== false });
        toast(host, 'info', 'Post reported and hidden from your view.');
        return { ok: true, id };
    }
    if (op === 'deleteOwnPost') {
        const id = cleanId(d.id, 96);
        const hit = findFeedItem(m, pov, socApp, 'social', id);
        if (!hit) return { ok: false, error: 'Post not found.' };
        if (hit.item.anon || safeOwnerId(hit.item.by) !== pov) return { ok: false, error: 'You can only delete your own posts.' };
        const [removed] = hit.list.splice(hit.idx, 1);
        if (removed) {
            if (hit.scope === 'public') NOTIF.onPublicRemoved(m, hit.key, [removed], hit.list);
            else if (isPlain(m.phones) && hasOwn(m.phones, pov)) NOTIF.onPrivateRemoved(m.phones[pov], hit.key, [removed], hit.list);
        }
        st.pinnedPosts = st.pinnedPosts.filter(x => x !== id);
        saveAndRefresh(host, { rebuild: true, refresh: d.refresh !== false });
        return { ok: true, id };
    }
    if (op === 'comment') {
        const id = cleanId(d.id, 96);
        const text = cleanText(d.text, 800);
        if (!id || !text) return { ok: false, error: 'Missing post or comment.' };
        if (hasPovSpoiler(host, m, [], text, { isPublic: true })) return { ok: false, error: 'Comment contains restricted content.' };
        const hit = findFeedItem(m, pov, socApp, 'social', id);
        if (!hit) return { ok: false, error: 'Post not found.' };
        const cm = clockMeta(m.clock);
        const c = { id: makeUid('sc'), by: pov, text, day: cm.day, date: cm.date, time: cm.time, at: cm.at };
        hit.item.id = hit.item.id || id;
        hit.item.comments = [...(Array.isArray(hit.item.comments) ? hit.item.comments : []), c].slice(-60);
        recordAct(m, { what: 'comment', who: pov, to: hit.item.by ? [String(hit.item.by)] : [], app: socApp, target: id });
        saveAndRefresh(host, { rebuild: true, refresh: d.refresh !== false });
        return { ok: true, comment: c };
    }
    if (op === 'postStory') {
        const text = cleanText(d.text, 500);
        const img = cleanId(d.img, 160);
        if (!text && !img) return { ok: false, error: 'Add text or a photo.' };
        if (text && hasPovSpoiler(host, m, [], text, { isPublic: true })) return { ok: false, error: 'Story contains restricted content.' };
        if (img && !canViewerSeeImg(host, img, pov, { isPublic: true, asSender: true })) return { ok: false, error: 'Only public images can be posted to Stories.' };
        const cm = clockMeta(m.clock);
        const story = PI.normalizeSocialStory({
            id: makeUid('st'), by: pov, text, img, bg: cleanLine(d.bg, 24),
            createdAt: cm.at, storyMin: cm.storyMin, day: cm.day, date: cm.date, time: cm.time,
            expiresStoryMin: cm.storyMin != null ? cm.storyMin + PI.STORY_TTL_MINUTES : null,
            expiresAt: cm.at + PI.STORY_TTL_MS, viewedBy: [],
        });
        m.socialStories = [...PI.normalizeSocialStories(m.socialStories), story].slice(-STORE_CAPS.socialStories);
        recordAct(m, { what: 'post', who: pov, app: socApp, target: story.id, op: 'story' });
        saveAndRefresh(host, { rebuild: true, refresh: d.refresh !== false });
        return { ok: true, story };
    }
    if (op === 'deleteStory') {
        const id = cleanId(d.id, 64);
        if (!Array.isArray(m.socialStories)) return { ok: false, error: 'Story not found.' };
        const idx = m.socialStories.findIndex(x => isPlain(x) && x.id === id && safeOwnerId(x.by) === pov);
        if (idx < 0) return { ok: false, error: 'Story not found or not yours.' };
        m.socialStories.splice(idx, 1);
        saveAndRefresh(host, { rebuild: true, refresh: d.refresh !== false });
        return { ok: true, id };
    }
    return { ok: false, error: 'Unknown social operation.' };
}

/* ------------------------------------------------------------------ Forum */

async function handleForum(host, pov, d) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const op = cleanLine(d.op, 24);

    if (op === 'aiReply') {
        const id = cleanId(d.id, 96);
        const snap = capturePop(host, pov);
        return withBusy(host, 'forum', busyIdOf(d, id || op), async () => {
            const forumApp = resolveAppKey(host, d.app, 'forum');
            if (!forumApp) return { ok: false, error: 'Invalid forum app.' };
            const s = host.S();
            if (!s.ai.enabled) return { ok: false, error: 'Phone AI is turned off.' };
            const hit = findFeedItem(m, pov, forumApp, 'forum', id);
            if (!hit) return { ok: false, error: 'Thread not found.' };
            const prev = (Array.isArray(hit.item.comments) ? hit.item.comments : []).slice(-10)
                .map(c => `[${c.id || ''}] ${c.by || 'anon'}: ${c.text || ''}`).join('\n');
            if (hit.scope !== 'public' && hasPovSpoiler(host, m, [], `${hit.item.title || ''}\n${hit.item.body || ''}\n${prev}`, { isPublic: true })) {
                return { ok: false, error: 'Thread contains restricted content.' };
            }
            const sys = 'Write 1–3 realistic public forum replies using ONLY public knowledge. Never guess who is behind an anonymous handle. Reply with ONLY JSON: { "comments": [{ "by": "handle", "text": "...", "parentId": "" }] }.';
            const user = `WORLD:\n${host.worldFor('news', { includeHidden: false })}\n\nTHREAD [r/${hit.item.community || 'general'}] by ${hit.item.by || 'anon'}:\n${hit.item.title || ''}\n${hit.item.body || ''}\n\nREPLIES:\n${prev || '(none)'}\n\nWrite JSON.`;
            const raw = await host.callPhoneAI({ system: sys, user }, s, { maxTokens: 500, kind: 'forum', label: 'forum replies', manual: true, isPublic: true, noPsyche: true });
            if (!alive(host, epoch, m)) return { ok: false, error: 'Chat changed.' };
            const j = host.parseJsonLoose(raw) || {};
            const cm = clockMeta(m.clock);
            const existing = Array.isArray(hit.item.comments) ? hit.item.comments : [];
            const added = (Array.isArray(j.comments) ? j.comments : []).slice(0, 3).map(x => {
                if (!isPlain(x)) return null;
                const by = cleanLine(x.by || 'anon', 40), text = cleanText(x.text, 600);
                if (!text || hasPovSpoiler(host, m, [], `${by}\n${text}`, { isPublic: true })) return null;
                const pid = cleanId(x.parentId, 64);
                const parentId = pid && existing.some(c => c && c.id === pid) ? pid : '';
                return { id: makeUid('fc'), parentId, by, text, day: cm.day, date: cm.date, time: cm.time, at: cm.at };
            }).filter(Boolean);
            hit.item.id = hit.item.id || id;
            hit.item.comments = [...existing, ...added].slice(-100);
            saveAndRefresh(host, { rebuild: true, refresh: true });
            return { ok: true, comments: added };
        }, { op, snap });
    }

    const forumApp = resolveAppKey(host, d.app, 'forum');
    if (!forumApp) return { ok: false, error: 'Invalid forum app.' };
    const st = ensureOwnerAppState(m, pov);
    if (!st) return { ok: false, error: 'App state limit reached.' };

    if (op === 'vote') {
        const id = cleanId(d.id, 96);
        const v = Number(d.vote);
        if (!id || ![1, -1, 0].includes(v)) return { ok: false, error: 'Invalid vote.' };
        const sk = scopedKey('forum', id);
        if (v === 0 || (hasOwn(st.votes, sk) && st.votes[sk] === v && d.toggle === true)) delete st.votes[sk];
        else setCapped(st.votes, sk, v, STORE_CAPS.scoped);
        const cur = hasOwn(st.votes, sk) ? st.votes[sk] : 0;
        recordAct(m, { what: 'vote', who: pov, app: forumApp, target: id, status: String(cur) });
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, vote: cur };
    }
    if (op === 'save') {
        const id = cleanId(d.id, 96);
        if (!id) return { ok: false, error: 'Missing thread ID.' };
        const r = toggleScoped(st.saves, 'forum', id, d.on);
        if (r.on) recordAct(m, { what: 'save', who: pov, app: forumApp, target: id });
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, saved: r.on };
    }
    const resolveAnon = () => {
        const requested = (hasOwn(d, 'anon') && d.anon !== false && d.anon != null)
            || (hasOwn(d, 'anonHandle') && d.anonHandle !== '' && d.anonHandle != null);
        return validateAnonHandle(host, m, d.anonHandle, { requested, allowAnon: true });
    };
    if (op === 'newThread') {
        const title = cleanLine(d.title, 160);
        const body = cleanText(d.body || d.text || '', 4000);
        const community = cleanLine(String(d.community || 'general').replace(/^r\//i, ''), 48) || 'general';
        const flair = cleanLine(d.flair || '', 28);
        if (!title) return { ok: false, error: 'Enter a thread title.' };
        const vr = resolveAnon();
        if (!vr.ok) return { ok: false, error: vr.error };
        const anonHandle = vr.handle;
        if (hasPovSpoiler(host, m, [], `${title}\n${body}\n${community}\n${flair}`, { isPublic: true })) return { ok: false, error: 'Thread contains restricted content.' };
        const img = cleanId(d.img, 160);
        if (img && !canViewerSeeImg(host, img, pov, { isPublic: true, asSender: true })) return { ok: false, error: 'Only public images can be posted on the forum.' };
        const cm = clockMeta(m.clock);
        const id = makeUid('ft');
        const thread = {
            id, community, title, body, flair: flair || undefined,
            by: anonHandle || pov,
            anon: !!anonHandle,
            img: img || undefined,
            votes: 1,
            comments: [],
            day: cm.day, date: cm.date, time: cm.time, storyMin: cm.storyMin, at: cm.at,
        };
        const added = host.state.memory.addPublic(forumApp, thread);
        if (!added.length) return { ok: false, error: 'A matching thread already exists.' };
        const boards = m.forumBoards = Array.isArray(m.forumBoards) ? m.forumBoards : [];
        if (!boards.some(b => b && String(b.name).toLowerCase() === community.toLowerCase())) {
            boards.push({ name: community });
            m.forumBoards = boards.slice(-40);
        }
        if (anonHandle) st.ownAnonIds = [...st.ownAnonIds, id].slice(-STORE_CAPS.ownAnonIds);
        host.queueStory({
            kind: 'act', minor: true,
            by: anonHandle ? null : pov,
            text: anonHandle
                ? `An anonymous user (“${anonHandle}”) started a forum thread in r/${community}: “${title}”.`
                : `${host.nameOf(pov)} started a forum thread in r/${community}: “${title}”.`,
            chars: anonHandle ? [] : [pov],
            knowers: ['public'],
        });
        recordAct(m, { what: 'forum', who: pov, app: forumApp, target: anonHandle ? '' : id, op: 'newThread', status: anonHandle ? 'anon' : '' });
        saveAndRefresh(host, { rebuild: true, refresh: d.refresh !== false, screen: forumApp });
        return { ok: true, id, thread };
    }
    if (op === 'reply') {
        const id = cleanId(d.id, 96);
        const text = cleanText(d.text || d.body, 2000);
        if (!id || !text) return { ok: false, error: 'Missing thread or reply text.' };
        const vr = resolveAnon();
        if (!vr.ok) return { ok: false, error: vr.error };
        const anonHandle = vr.handle;
        if (hasPovSpoiler(host, m, [], text, { isPublic: true })) return { ok: false, error: 'Reply contains restricted content.' };
        const img = cleanId(d.img, 160);
        if (img && !canViewerSeeImg(host, img, pov, { isPublic: true, asSender: true })) return { ok: false, error: 'Only public images can be posted on the forum.' };
        const hit = findFeedItem(m, pov, forumApp, 'forum', id);
        if (!hit) return { ok: false, error: 'Thread not found.' };
        const comments = Array.isArray(hit.item.comments) ? hit.item.comments : (hit.item.comments = []);
        const rawParent = cleanId(d.parentId, 64);
        const parentId = (rawParent && comments.some(c => isPlain(c) && (c.id === rawParent || stableItemId('fc', c) === rawParent))) ? rawParent : '';
        const cm = clockMeta(m.clock);
        const reply = {
            id: makeUid('fc'),
            parentId,
            by: anonHandle || pov,
            anon: !!anonHandle,
            text,
            img: img || undefined,
            day: cm.day, date: cm.date, time: cm.time, at: cm.at,
        };
        hit.item.id = hit.item.id || id;
        hit.item.comments = [...comments, reply].slice(-100);
        if (anonHandle) st.ownAnonIds = [...st.ownAnonIds, reply.id].slice(-STORE_CAPS.ownAnonIds);
        recordAct(m, { what: 'forum', who: pov, app: forumApp, target: anonHandle ? '' : id, op: 'reply', status: anonHandle ? 'anon' : '' });
        saveAndRefresh(host, { rebuild: true, refresh: d.refresh !== false });
        return { ok: true, id: reply.id, reply };
    }
    return { ok: false, error: 'Unknown forum operation.' };
}

/* ------------------------------------------------------------------ Jobs */

async function handleJob(host, pov, d) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const op = cleanLine(d.op || 'status', 24);
    if (!['status', 'save', 'remove'].includes(op)) return { ok: false, error: 'Unknown job operation.' };
    const id = cleanId(d.id, 96);
    if (!id) return { ok: false, error: 'Missing job ID.' };
    const jobsApp = resolveAppKey(host, d.app, 'board', { fallback: 'jobs' });
    if (!jobsApp) return { ok: false, error: 'Invalid jobs app.' };
    const st = ensureOwnerAppState(m, pov);
    if (!st) return { ok: false, error: 'App state limit reached.' };

    if (op === 'remove') {
        if (PI.isJobPayoutInFlight(m, pov, id)) return { ok: false, error: 'Payout is in progress.' };
        const prev = hasOwn(st.jobs, id) && isPlain(st.jobs[id]) ? st.jobs[id] : null;
        if (prev && prev.paidAt != null) PI.recordPaidJob(m, pov, id, prev.paidAt);
        if (prev && prev.calId) onAppScheduleWith(host, pov, { op: 'delete', id: prev.calId }, { appId: 'jobs', save: false });
        delete st.jobs[id];
        saveAndRefresh(host, { rebuild: true, refresh: d.refresh !== false });
        return { ok: true, id };
    }
    const status = op === 'save' ? 'saved' : cleanLine(d.status, 24).toLowerCase();
    if (!JOB_STATUSES.includes(status)) return { ok: false, error: 'Invalid job status.' };
    const prev = hasOwn(st.jobs, id) && isPlain(st.jobs[id]) ? Object.assign({}, st.jobs[id]) : null;
    const prevStatus = prev ? prev.status : '';
    const feedHit = findFeedItem(m, pov, jobsApp, 'jobs', id) || findFeedItem(m, pov, jobsApp, 'board', id);
    const feedItem = (feedHit && isPlain(feedHit.item)) ? feedHit.item : null;
    const feedPayoutRaw = feedItem
        ? (feedItem.payout != null && feedItem.payout !== '' ? feedItem.payout
            : (feedItem.reward != null && feedItem.reward !== '' ? feedItem.reward
                : (feedItem.pay != null && feedItem.pay !== '' ? feedItem.pay : null)))
        : null;
    const normPayout = (raw, strict) => {
        if (typeof raw === 'number') {
            if (!Number.isFinite(raw) || raw < 0) return strict ? null : 0;
            return Math.round(raw * 100) / 100;
        }
        const s = cleanLine(raw, 64);
        if (!s) return '';
        const parsed = PI.parsePayoutAmount(s);
        if (parsed && parsed.amount === 0 && /(?:^|\s|[^\w\d])-\s*(?:[^\d\s]*\s*)?\d/.test(s)) {
            return strict ? null : 0;
        }
        return s;
    };
    let payout = prev ? prev.payout : '';
    if (feedPayoutRaw !== null) {
        payout = normPayout(feedPayoutRaw, false);
    } else if (hasOwn(d, 'payout')) {
        const np = normPayout(d.payout, true);
        if (np === null) return { ok: false, error: 'Payout must be a non-negative amount.' };
        payout = np;
    }
    const existingPaidAt = (prev && prev.paidAt != null) ? prev.paidAt : PI.getPaidJobTimestamp(m, pov, id);
    const job = {
        id,
        status,
        updatedAt: Date.now(),
        deadline: hasOwn(d, 'deadline') ? cleanLine(d.deadline, 32) : (prev ? prev.deadline : ''),
        payout,
        title: cleanLine(d.title || (prev && prev.title) || (feedItem && feedItem.title) || id, 140),
        paidAt: existingPaidAt,
        paidVia: (prev && prev.paidVia) || '',
        payoutCredited: !!(prev && prev.payoutCredited),
        calId: prev ? prev.calId : '',
        note: hasOwn(d, 'note') ? cleanText(d.note, 400) : (prev ? prev.note : ''),
    };
    setCapped(st.jobs, id, job, STORE_CAPS.jobs);
    let activeJob = job;
    let payoutRes = null;
    if (status === 'paid') {
        payoutRes = await PI.triggerWalletPayout(job, { m, ownerId: pov, jobId: id });
        if (!alive(host, epoch, m)) return { ok: false, error: 'Chat changed.' };
        const liveSt = ensureOwnerAppState(m, pov);
        if (!liveSt) return { ok: false, error: 'App state limit reached.' };
        if (!payoutRes.ok) {
            if (prevStatus && prev) {
                const target = hasOwn(liveSt.jobs, id) && isPlain(liveSt.jobs[id]) ? liveSt.jobs[id] : job;
                target.status = prevStatus;
                target.paidAt = prev.paidAt;
                target.paidVia = prev.paidVia || '';
                target.payoutCredited = !!prev.payoutCredited;
                liveSt.jobs[id] = target;
            } else {
                delete liveSt.jobs[id];
            }
            return { ok: false, error: payoutRes.error || 'Wallet payout failed.' };
        }
        activeJob = (hasOwn(liveSt.jobs, id) && isPlain(liveSt.jobs[id])) ? liveSt.jobs[id] : job;
        activeJob.status = 'paid';
        liveSt.jobs[id] = activeJob;
    }
    // Deadline -> Calendar sync (0-token).
    if (activeJob.deadline && ['applied', 'accepted', 'in_progress'].includes(activeJob.status)) {
        const sr = onAppScheduleWith(host, pov, {
            op: 'save',
            id: `job-${pov}-${id}`,
            title: `Due: ${activeJob.title}`,
            date: activeJob.deadline,
            details: activeJob.payout ? `Payout: ${activeJob.payout}` : '',
            kind: 'deadline',
        }, { appId: 'jobs', save: false });
        if (sr.ok) {
            if (activeJob.calId && activeJob.calId !== sr.evId) {
                onAppScheduleWith(host, pov, { op: 'delete', id: activeJob.calId }, { appId: 'jobs', save: false });
            }
            activeJob.calId = sr.evId;
        } else if (activeJob.calId) {
            onAppScheduleWith(host, pov, { op: 'delete', id: activeJob.calId }, { appId: 'jobs', save: false });
            activeJob.calId = '';
        }
    } else if (activeJob.calId && (activeJob.status === 'saved' || activeJob.status === 'done' || activeJob.status === 'paid' || !activeJob.deadline)) {
        onAppScheduleWith(host, pov, { op: 'delete', id: activeJob.calId }, { appId: 'jobs', save: false });
        activeJob.calId = '';
    }
    recordAct(m, { what: 'job', who: pov, app: jobsApp, target: id, status: activeJob.status });
    saveAndRefresh(host, { rebuild: true, refresh: d.refresh !== false });
    return { ok: true, job: activeJob, payout: payoutRes };
}

/* ------------------------------------------------------------------ Browser */

async function handleBrowser(host, pov, d) {
    const epoch = host.state.chatEpoch;
    const m = host.mem();
    const snap = capturePop(host, pov);
    const op = cleanLine(d.op || 'search', 24);
    const app = resolveAppKey(host, d.app, 'browser');

    if (op === 'aiRead') {
        return withBusy(host, 'search', busyIdOf(d, 'reader'), async () => {
            const failReader = error => {
                postIfSamePop(host, snap, { phxReader: { ok: false, error } });
                return { ok: false, error };
            };
            if (!app) return failReader('Invalid browser app.');
            const curSt = getOwnerAppState(m, pov);
            const incog = !!(curSt.browser.incognito || d.incognito === true);
            const s = host.S();
            if (!s.ai.enabled || !s.ai.search) return failReader('AI web search is turned off.');
            const title = cleanLine(d.title || d.q || d.url, 160);
            const url = PI.cleanSafeUrl(d.url || '', 240);
            if (!title) return failReader('Missing page title or URL.');
            const sys = 'Write a concise, readable in-world web page (2–4 short paragraphs) using ONLY public knowledge. Reply with ONLY JSON: { "title": "...", "source": "...", "body": "..." }.';
            const user = `WORLD:\n${host.worldFor('search', { includeHidden: false })}\n\nPAGE: ${title}${url ? ` (${url})` : ''}\n${d.snippet ? 'SUMMARY: ' + cleanLine(d.snippet, 240) : ''}\n\nWrite JSON.`;
            let j = {};
            try {
                const raw = await host.callPhoneAI({ system: sys, user }, s, { maxTokens: 600, kind: 'search', label: `read: ${title.slice(0, 32)}`, manual: true, isPublic: true, noPsyche: true });
                if (!alive(host, epoch, m)) return { ok: false, error: 'Chat changed.' };
                j = host.parseJsonLoose(raw) || {};
            } catch (err) {
                if (isAbort(err) || !alive(host, epoch, m)) return { ok: false, error: 'Cancelled.' };
                return failReader(safeErr(host, err));
            }
            const page = { id: makeUid('pg'), kind: 'web', title: cleanLine(j.title || title, 160), source: cleanLine(j.source || 'Web', 60), url, body: cleanText(j.body || '', 4000), local: false };
            if (!page.body || hasPovSpoiler(host, m, [], `${page.title}\n${page.source}\n${page.body}`, { isPublic: true })) {
                return failReader('Page unavailable.');
            }
            if (!incog) {
                const liveSt = ensureOwnerAppState(m, pov);
                if (liveSt) {
                    liveSt.browser.history = [...liveSt.browser.history, { id: makeUid('bh'), q: '', title: page.title, url: page.url, kind: 'web', refId: page.id, at: Date.now() }].slice(-STORE_CAPS.history);
                    host.saveMemory();
                }
            }
            postIfSamePop(host, snap, { phxReader: { ok: true, page, incognito: incog } });
            return { ok: true, page };
        }, { op, snap });
    }

    if (op === 'search') {
        return withBusy(host, 'search', busyIdOf(d, app || 'browser'), async () => {
            if (!app) return { ok: false, error: 'Invalid browser app.' };
            const curSt = getOwnerAppState(m, pov);
            const incog = !!(curSt.browser.incognito || d.incognito === true);
            const q = cleanLine(d.q || d.query, 160);
            if (!q) {
                postIfSamePop(host, snap, { phxSearch: true, app, q: '', answer: '', results: [], local: true, incognito: incog });
                return { ok: true, results: [] };
            }
            if (!incog) recordAct(m, { what: 'search', who: pov, app, target: q.slice(0, 80) });
            const local = searchLocalWebWith(host, pov, q);
            if (d.useAi === true) {
                const aiRes = await host.phoneSearch(q, app, { incognito: incog, localResults: local });
                if (!incog && alive(host, epoch, m)) {
                    const liveSt = ensureOwnerAppState(m, pov);
                    if (liveSt) {
                        liveSt.browser.history = [...liveSt.browser.history, { id: makeUid('bh'), q, title: q, url: '', kind: 'search', refId: '', at: Date.now() }].slice(-STORE_CAPS.history);
                        host.saveMemory();
                    }
                }
                return aiRes || { ok: true, results: local };
            }
            if (!incog) {
                const liveSt = ensureOwnerAppState(m, pov);
                if (liveSt) {
                    liveSt.browser.history = [...liveSt.browser.history, { id: makeUid('bh'), q, title: q, url: '', kind: 'search', refId: '', at: Date.now() }].slice(-STORE_CAPS.history);
                    host.saveMemory();
                }
            }
            const answer = local.length ? `Found ${local.length} local result${local.length === 1 ? '' : 's'}.` : 'No local matches. Use AI search to look further.';
            postIfSamePop(host, snap, { phxSearch: true, app, q, answer, results: local, local: true, incognito: incog });
            return { ok: true, results: local, local: true, incognito: incog };
        }, { op, snap });
    }

    if (!app) return { ok: false, error: 'Invalid browser app.' };
    const st = ensureOwnerAppState(m, pov);
    if (!st) return { ok: false, error: 'App state limit reached.' };
    const incog = st.browser.incognito || d.incognito === true;

    if (op === 'incognito') {
        st.browser.incognito = typeof d.on === 'boolean' ? d.on : !st.browser.incognito;
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, incognito: st.browser.incognito };
    }
    if (op === 'clearHistory') {
        st.browser.history = [];
        if (isPlain(m.phones) && hasOwn(m.phones, pov) && isPlain(m.phones[pov].feeds)) {
            m.phones[pov].feeds[app] = [];
        }
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true };
    }
    if (op === 'bookmark' || op === 'unbookmark') {
        const url = PI.cleanSafeUrl(d.url, 240);
        const title = cleanLine(d.title || url, 120);
        const id = cleanId(d.id, 64) || stableItemId('bm', { title, url });
        if (op === 'unbookmark' || d.on === false) {
            st.browser.bookmarks = st.browser.bookmarks.filter(b => b.id !== id && (!url || b.url !== url));
            saveAndRefresh(host, { refresh: d.refresh !== false });
            return { ok: true, id, bookmarked: false };
        }
        if (!title && !url) return { ok: false, error: 'Missing bookmark title or URL.' };
        const bm = { id, title: title || url, url, snippet: cleanLine(d.snippet, 220), kind: cleanLine(d.kind, 24), refId: cleanId(d.refId, 96), at: Date.now() };
        st.browser.bookmarks = [...st.browser.bookmarks.filter(b => b.id !== id), bm].slice(-STORE_CAPS.bookmarks);
        recordAct(m, { what: 'bookmark', who: pov, app, target: id });
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, bookmarked: true, bookmark: bm };
    }
    if (op === 'tabOpen' || op === 'tabClose' || op === 'tabSelect' || op === 'tabUpdate') {
        const id = cleanId(d.id, 64) || (op === 'tabOpen' ? makeUid('tab') : '');
        if (!id) return { ok: false, error: 'Missing tab ID.' };
        if (incog && (op === 'tabOpen' || op === 'tabUpdate')) {
            return { ok: true, id, incognito: true, persisted: false, tabs: st.browser.tabs };
        }
        if (op === 'tabClose') {
            const before = st.browser.tabs.length;
            st.browser.tabs = st.browser.tabs.filter(t => t.id !== id);
            if (incog && st.browser.tabs.length === before) return { ok: true, id, incognito: true, persisted: false, tabs: st.browser.tabs };
            if (st.browser.tabs.length && !st.browser.tabs.some(t => t.active)) st.browser.tabs[st.browser.tabs.length - 1].active = true;
        } else if (op === 'tabSelect') {
            if (incog && !st.browser.tabs.some(t => t.id === id)) return { ok: true, id, incognito: true, persisted: false, tabs: st.browser.tabs };
            st.browser.tabs.forEach(t => { t.active = t.id === id; });
        } else if (op === 'tabOpen') {
            const url = PI.cleanSafeUrl(d.url, 240);
            st.browser.tabs.forEach(t => { t.active = false; });
            st.browser.tabs = [...st.browser.tabs, {
                id, title: cleanLine(d.title || d.q || url || 'New tab', 80),
                url, query: cleanLine(d.q || d.query, 160),
                kind: cleanLine(d.kind, 24), refId: cleanId(d.refId, 96), active: true, at: Date.now(),
            }].slice(-STORE_CAPS.tabs);
        } else {
            const tab = st.browser.tabs.find(t => t.id === id);
            if (!tab) return { ok: false, error: 'Tab not found.' };
            if (hasOwn(d, 'title')) tab.title = cleanLine(d.title, 80) || tab.title;
            if (hasOwn(d, 'url')) tab.url = PI.cleanSafeUrl(d.url, 240);
            if (hasOwn(d, 'q') || hasOwn(d, 'query')) tab.query = cleanLine(d.q ?? d.query, 160);
            if (hasOwn(d, 'kind')) tab.kind = cleanLine(d.kind, 24);
            if (hasOwn(d, 'refId')) tab.refId = cleanId(d.refId, 96);
            tab.at = Date.now();
        }
        saveAndRefresh(host, { refresh: d.refresh === true });
        return { ok: true, id, tabs: st.browser.tabs };
    }
    if (op === 'open') {
        const docs = PI.collectLocalWebDocs(m, pov, localWebOpts(host, m, pov));
        const wantId = cleanId(d.id, 120);
        const wantRef = cleanId(d.refId, 96);
        const wantUrl = cleanLine(d.url, 240);
        const page = docs.find(x => (wantId && x.id === wantId) || (wantRef && x.refId === wantRef && (!d.kind || x.kind === d.kind)) || (wantUrl && x.url === wantUrl)) || null;
        if (!page) {
            postIfSamePop(host, snap, { phxReader: { ok: false, error: 'Page not found locally.' } });
            return { ok: false, error: 'Page not found locally.' };
        }
        if (!incog) {
            st.browser.history = [...st.browser.history, { id: makeUid('bh'), q: '', title: page.title, url: page.url, kind: page.kind, refId: page.refId, at: Date.now() }].slice(-STORE_CAPS.history);
            host.saveMemory();
        }
        postIfSamePop(host, snap, { phxReader: { ok: true, page, incognito: incog } });
        return { ok: true, page };
    }
    return { ok: false, error: 'Unknown browser operation.' };
}

/* ------------------------------------------------------------------ Work */

function handleWork(host, pov, d) {
    const m = host.mem();
    const op = cleanLine(d.op, 24);
    if (op === 'markRead' || op === 'markUnread') {
        const id = cleanId(d.id, 96);
        if (!id) return { ok: false, error: 'Missing memo ID.' };
        if (op === 'markRead' && isSnooping(host.state)) return { ok: true, id, read: false, snooping: true };
        const st = ensureOwnerAppState(m, pov);
        if (!st) return { ok: false, error: 'App state limit reached.' };
        toggleScoped(st.read, 'work', id, op === 'markRead', STORE_CAPS.read);
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, read: op === 'markRead' };
    }
    const st = ensureOwnerAppState(m, pov);
    if (!st) return { ok: false, error: 'App state limit reached.' };
    if (op === 'signIn' || op === 'signOut') {
        st.work.signedIn = op === 'signIn';
        st.work.signedInAt = op === 'signIn' ? Date.now() : null;
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, signedIn: st.work.signedIn, signedInAt: st.work.signedInAt };
    }
    if (op === 'addTask') {
        const title = cleanLine(d.title, 140);
        if (!title) return { ok: false, error: 'Enter a task title.' };
        const task = {
            id: cleanId(d.id, 64) || makeUid('tk'),
            title,
            body: cleanText(d.body, 600),
            due: cleanLine(d.due, 32),
            priority: ['low', 'normal', 'high', 'urgent'].includes(d.priority) ? d.priority : 'normal',
            done: !!d.done,
            assignedBy: cleanLine(d.assignedBy, 60),
            at: Date.now(),
        };
        st.work.tasks = [...st.work.tasks, task].slice(-STORE_CAPS.workTasks);
        if (task.done) setCapped(st.work.taskDone, task.id, true, STORE_CAPS.workTaskDone);
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, task };
    }
    if (op === 'toggleTask') {
        const id = cleanId(d.id, 96);
        if (!id) return { ok: false, error: 'Missing task ID.' };
        const task = st.work.tasks.find(t => t.id === id);
        const cur = !!(task ? task.done : hasOwn(st.work.taskDone, id));
        const next = typeof d.done === 'boolean' ? d.done : (typeof d.on === 'boolean' ? d.on : !cur);
        if (task) task.done = next;
        if (next) setCapped(st.work.taskDone, id, true, STORE_CAPS.workTaskDone); else delete st.work.taskDone[id];
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, done: next };
    }
    if (op === 'deleteTask') {
        const id = cleanId(d.id, 96);
        st.work.tasks = st.work.tasks.filter(t => t.id !== id);
        delete st.work.taskDone[id];
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id };
    }
    if (op === 'addShift') {
        const date = typeof d.date === 'string' && WX.parseIso(d.date.trim()) ? d.date.trim() : '';
        const day = d.day != null && d.day !== '' && Number.isFinite(Number(d.day)) ? Math.round(Number(d.day)) : null;
        const shift = {
            id: cleanId(d.id, 64) || makeUid('sh'),
            title: cleanLine(d.title || 'Shift', 100),
            date, day,
            start: cleanLine(d.start, 16),
            end: cleanLine(d.end, 16),
            location: cleanLine(d.location, 100),
            note: cleanLine(d.note, 200),
            at: Date.now(),
        };
        st.work.shifts = [...st.work.shifts, shift].slice(-STORE_CAPS.workShifts);
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, shift };
    }
    if (op === 'deleteShift') {
        const id = cleanId(d.id, 64);
        st.work.shifts = st.work.shifts.filter(s => s.id !== id);
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id };
    }
    return { ok: false, error: 'Unknown work operation.' };
}

/* ------------------------------------------------------------------ Notes */

const LEGACY_NOTE_KEYS = new Set(['phx', 'frameId', 'app', 'key', 'title', 'body']);
const NOTE_OPS = new Set(['save', 'setPin', 'delete', 'restore', 'purge', 'pin', 'toggleCheck', 'unlock', 'lock']);
const cleanNotePin = v => (typeof v === 'string' || typeof v === 'number')
    ? String(v).replace(/[\u0000-\u001f\u007f]+/g, '').trim().slice(0, 32)
    : '';

export function isLegacyBareNote(d) {
    if (!isPlain(d) || d.phx !== 'note') return false;
    return Object.keys(d).every(k => LEGACY_NOTE_KEYS.has(k));
}

export function handleNote(host, pov, d) {
    const m = host.mem();
    const snap = capturePop(host, pov);
    const op = cleanLine(d.op || 'save', 24);
    const reply = res => { postIfSamePop(host, snap, { phxNote: Object.assign({ op }, res) }); return res; };
    if (!NOTE_OPS.has(op)) return reply({ ok: false, error: 'Unknown note operation.' });
    const k = resolveAppKey(host, d.app, 'notes');
    if (!k) return reply({ ok: false, error: 'Invalid notes app.' });
    const st = ensureOwnerAppState(m, pov);
    if (!st) return reply({ ok: false, error: 'App state limit reached.' });
    const ph = host.state.memory.phone(pov);
    const prevFeed = (isPlain(ph.feeds) && hasOwn(ph.feeds, k) && Array.isArray(ph.feeds[k])) ? ph.feeds[k] : [];
    PI.mergeLegacyNotes(st, prevFeed);
    const snooping = isSnooping(host.state);
    const uSet = unlockedSetFor(host.state, pov, !snooping);
    const wantId = cleanId(d.id, 64);
    const wantKey = cleanId(d.key, 64);
    const canSeeImg = (ref, vid) => canViewerSeeImg(host, ref, vid || pov);
    const findIdx = list => list.findIndex(n =>
        (wantId && n.id === wantId)
        || (wantKey && (n.id === wantKey || (!n.locked && (n.legacyKey === wantKey || legacyNoteKey(n) === wantKey))))
    );
    const canAccessLocked = (n, candidatePin) => {
        if (!n || !n.locked) return true;
        if (snooping) return false;
        if (uSet.has(n.id)) return true;
        return PI.verifyNotePin(n, candidatePin);
    };
    const lockedErr = n => {
        if (snooping) return 'Locked notes are unavailable while snooping.';
        if (!cleanNotePin(n && n.pin)) return 'This locked note has no PIN set and cannot be unlocked here.';
        return 'Unlock the note or provide its current PIN first.';
    };
    const sync = (added = null) => {
        const prevLen = prevFeed.length;
        PI.syncNotesFeed(ph, k, st);
        if (added && Array.isArray(ph.feeds[k])) {
            const row = ph.feeds[k].find(x => x && x.id === added.id);
            if (row) NOTIF.bumpPrivateSeq(ph, k, 1, { prevLen, items: [row], markSeen: true, mem: m, pov });
        }
    };
    const finish = (res, { refresh = true, screen = '' } = {}) => {
        saveAndRefresh(host, { refresh: false, screen, snap });
        const out = reply(res);
        if (refresh) host.refreshPopout();
        return out;
    };

    if (op === 'unlock') {
        if (snooping) return reply({ ok: false, unlocked: false, error: 'Locked notes are unavailable while snooping.' });
        let isDeleted = false;
        let idx = findIdx(st.notes.items);
        let n = idx >= 0 ? st.notes.items[idx] : null;
        if (!n) {
            idx = findIdx(st.notes.deleted);
            if (idx >= 0) { n = st.notes.deleted[idx]; isDeleted = true; }
        }
        if (!n) return reply({ ok: false, error: 'Note not found.' });
        if (n.locked && !cleanNotePin(n.pin)) {
            return reply({ ok: false, id: n.id, unlocked: false, error: lockedErr(n) });
        }
        if (!PI.verifyNotePin(n, d.pin)) return reply({ ok: false, id: n.id, unlocked: false, error: 'Incorrect PIN.' });
        uSet.add(n.id);
        const pubNote = PI.publicNoteFor(n, { unlocked: true, canSeeImg, ownerId: pov, isDeleted, snooping: false });
        const out = reply(Object.assign({ ok: true, id: n.id, unlocked: true, note: pubNote }, isDeleted ? { isDeleted: true } : {}));
        if (d.refresh !== false) host.refreshPopout();
        return out;
    }
    if (op === 'lock') {
        const idx = findIdx(st.notes.items);
        if (idx < 0) return reply({ ok: false, error: 'Note not found.' });
        const n = st.notes.items[idx];
        if (n.locked && (snooping || (hasOwn(d, 'pin') && !canAccessLocked(n, d.currentPin)))) {
            return reply({ ok: false, id: n.id, error: lockedErr(n) });
        }
        const nextPin = hasOwn(d, 'pin') ? cleanNotePin(d.pin) : cleanNotePin(n.pin);
        if (!nextPin) return reply({ ok: false, id: n.id, error: 'Set a non-empty PIN to lock a note.' });
        n.pin = nextPin;
        n.locked = true;
        n.updatedAt = Date.now();
        uSet.delete(n.id);
        sync();
        return finish({ ok: true, id: n.id, locked: true, hasPin: true }, { refresh: d.refresh !== false });
    }
    if (op === 'delete') {
        const idx = findIdx(st.notes.items);
        if (idx < 0) return reply({ ok: false, error: 'Note not found.' });
        const target = st.notes.items[idx];
        if (target.locked && !canAccessLocked(target, d.currentPin)) {
            return reply({ ok: false, id: target.id, error: lockedErr(target) });
        }
        const [removed] = st.notes.items.splice(idx, 1);
        uSet.delete(removed.id);
        st.notes.deleted = [...st.notes.deleted, Object.assign({}, removed, { deletedAt: Date.now() })].slice(-STORE_CAPS.notesDeleted);
        sync();
        recordAct(m, { what: 'note', who: pov, app: k, target: removed.id, op: 'delete' });
        return finish({ ok: true, id: removed.id }, { refresh: d.refresh !== false });
    }
    if (op === 'restore') {
        const idx = findIdx(st.notes.deleted);
        if (idx < 0) return reply({ ok: false, error: 'Deleted note not found.' });
        const target = st.notes.deleted[idx];
        if (target.locked && snooping) return reply({ ok: false, error: 'Deleted note not found.' });
        if (target.locked && !canAccessLocked(target, d.currentPin)) {
            return reply({ ok: false, id: target.id, error: lockedErr(target) });
        }
        const [restored] = st.notes.deleted.splice(idx, 1);
        delete restored.deletedAt;
        restored.updatedAt = Date.now();
        st.notes.items = [...st.notes.items, restored].slice(-STORE_CAPS.notes);
        sync();
        recordAct(m, { what: 'note', who: pov, app: k, target: restored.id, op: 'restore' });
        return finish({ ok: true, id: restored.id }, { refresh: d.refresh !== false });
    }
    if (op === 'purge') {
        const idx = findIdx(st.notes.deleted);
        if (idx < 0) return reply({ ok: false, error: 'Deleted note not found.' });
        const target = st.notes.deleted[idx];
        if (target.locked && snooping) return reply({ ok: false, error: 'Deleted note not found.' });
        if (target.locked && !canAccessLocked(target, d.currentPin)) {
            return reply({ ok: false, id: target.id, error: lockedErr(target) });
        }
        const [gone] = st.notes.deleted.splice(idx, 1);
        uSet.delete(gone.id);
        st.notes.purged = [...new Set([...st.notes.purged, gone.id, gone.legacyKey].filter(Boolean))].slice(-STORE_CAPS.notesPurged);
        sync();
        return finish({ ok: true, id: gone.id }, { refresh: d.refresh !== false });
    }
    if (op === 'pin') {
        const idx = findIdx(st.notes.items);
        if (idx < 0) return reply({ ok: false, error: 'Note not found.' });
        const n = st.notes.items[idx];
        if (n.locked && !canAccessLocked(n, d.currentPin)) {
            return reply({ ok: false, id: n.id, error: lockedErr(n) });
        }
        n.pinned = typeof d.on === 'boolean' ? d.on : !n.pinned;
        n.updatedAt = Date.now();
        sync();
        return finish({ ok: true, id: n.id, pinned: n.pinned }, { refresh: d.refresh !== false });
    }
    if (op === 'toggleCheck') {
        const idx = findIdx(st.notes.items);
        if (idx < 0) return reply({ ok: false, error: 'Note not found.' });
        const n = st.notes.items[idx];
        if (n.locked && !canAccessLocked(n, d.currentPin)) return reply({ ok: false, id: n.id, error: lockedErr(n) });
        const cid = cleanId(d.checkId, 48);
        const ci = n.checklist.find(x => x.id === cid);
        if (!ci) return reply({ ok: false, error: 'Checklist item not found.' });
        ci.done = typeof d.on === 'boolean' ? d.on : !ci.done;
        n.updatedAt = Date.now();
        sync();
        return finish({ ok: true, id: n.id, checkId: cid, done: ci.done }, { refresh: d.refresh !== false });
    }
    if (op === 'save' || op === 'setPin') {
        const idx = (wantId || wantKey) ? findIdx(st.notes.items) : -1;
        const prev = idx >= 0 ? st.notes.items[idx] : null;
        if (prev && prev.locked && !canAccessLocked(prev, d.currentPin)) {
            return reply({ ok: false, id: prev.id, error: lockedErr(prev) });
        }
        const img = hasOwn(d, 'img') ? cleanId(d.img, 160) : (prev ? prev.img : '');
        if (img && !canViewerSeeImg(host, img, pov, { asSender: hasOwn(d, 'img') })) return reply({ ok: false, error: 'Attached image is not accessible.' });
        const cm = clockMeta(m.clock);
        const body = hasOwn(d, 'body') ? cleanText(d.body, 8000) : (prev ? prev.body : '');
        const nextPin = hasOwn(d, 'pin') ? cleanNotePin(d.pin) : (prev ? cleanNotePin(prev.pin) : '');
        const nextLocked = typeof d.locked === 'boolean' ? d.locked : (prev ? prev.locked : !!nextPin);
        if (nextLocked && !nextPin) {
            return reply(Object.assign({ ok: false, error: 'Set a non-empty PIN to lock a note.' }, prev ? { id: prev.id } : {}));
        }
        const explicitTitle = hasOwn(d, 'title') ? cleanLine(d.title, 120) : '';
        const title = explicitTitle
            || (prev && !hasOwn(d, 'title') ? prev.title : (nextLocked ? 'Locked note' : (cleanLine(body.split('\n')[0], 30) || 'Note')));
        const tintRaw = hasOwn(d, 'tint') ? cleanLine(d.tint, 16).toLowerCase() : (prev ? prev.tint : '');
        const note = PI.normalizeNote({
            id: prev ? prev.id : (wantId || makeUid('nt')),
            legacyKey: prev ? (prev.legacyKey || wantKey) : (wantKey || (nextLocked ? '' : legacyNoteKey({ title, body }))),
            title,
            body,
            pinned: typeof d.pinned === 'boolean' ? d.pinned : !!(prev && prev.pinned),
            checklist: hasOwn(d, 'checklist') ? d.checklist : (prev ? prev.checklist : []),
            tags: hasOwn(d, 'tags') ? d.tags : (prev ? prev.tags : []),
            folder: hasOwn(d, 'folder') ? d.folder : (prev ? prev.folder : ''),
            tint: NOTE_TINTS.includes(tintRaw) ? tintRaw : '',
            locked: nextLocked,
            pin: nextPin,
            img,
            createdAt: prev ? (prev.createdAt || cm.at) : cm.at,
            updatedAt: cm.at,
            day: cm.day,
            date: cm.date,
            time: cm.time,
        });
        if (idx >= 0) st.notes.items[idx] = note;
        else st.notes.items = [...st.notes.items, note].slice(-STORE_CAPS.notes);
        if (!note.locked) uSet.delete(note.id);
        sync(idx < 0 ? note : null);
        recordAct(m, { what: 'note', who: pov, app: k, target: note.id, op: idx < 0 ? 'create' : 'edit' });
        const shouldRefresh = d.refresh === true || (d.refresh !== false && idx < 0 && !wantKey);
        const pubNote = PI.publicNoteFor(note, { unlocked: !snooping && uSet.has(note.id), canSeeImg, ownerId: pov, snooping });
        return finish({ ok: true, id: note.id, note: pubNote }, { refresh: shouldRefresh, screen: shouldRefresh ? k : '' });
    }
    return reply({ ok: false, error: 'Unknown note operation.' });
}

/* ------------------------------------------------------------------ Calendar, Weather, Photos, Camera */

function handleCalendar(host, pov, d) {
    const m = host.mem();
    const op = cleanLine(d.op || 'create', 16).toLowerCase();
    if (!['create', 'update', 'save', 'delete', 'cancel'].includes(op)) return { ok: false, error: 'Unknown calendar operation.' };
    const res = onAppScheduleWith(host, pov, Object.assign({}, d, { op }), { appId: 'calendar', refresh: d.refresh !== false });
    if (res.ok) {
        recordAct(m, { what: 'calendar', who: pov, app: 'calendar', target: res.id || '', op });
        host.saveMemory();
    }
    return res;
}

function handleWeather(host, pov, d) {
    const m = host.mem();
    const snap = capturePop(host, pov);
    const st = ensureOwnerAppState(m, pov);
    if (!st) return { ok: false, error: 'App state limit reached.' };
    const op = cleanLine(d.op, 24);
    if (op === 'setUnit') {
        const u = cleanLine(d.unit, 4).toUpperCase();
        if (u !== '' && u !== 'C' && u !== 'F') return { ok: false, error: 'Unit must be C, F, or empty.' };
        st.weatherUnit = u;
    } else if (op === 'setArea') {
        const area = cleanLine(d.area, 80);
        if (area && (isBadKey(area) || isBadKey(area.toLowerCase()) || hasPovSpoiler(host, m, [pov], area))) {
            return { ok: false, error: 'Invalid weather area.' };
        }
        st.weatherArea = area;
    } else {
        return { ok: false, error: 'Unknown weather operation.' };
    }
    const model = getWeatherModelWith(host, { ownerId: pov });
    saveAndRefresh(host, { rebuild: true, refresh: false });
    postIfSamePop(host, snap, { phxWeather: { ok: true, unit: st.weatherUnit, area: st.weatherArea, model } });
    if (d.refresh === true) host.refreshPopout();
    return { ok: true, unit: st.weatherUnit, area: st.weatherArea, model };
}

function handlePhoto(host, pov, d) {
    const m = host.mem();
    const snap = capturePop(host, pov);
    const op = cleanLine(d.op, 24);
    const snooping = isSnooping(host.state);
    const postPhoto = payload => postIfSamePop(host, snap, { phxPhoto: Object.assign({ op }, payload) });
    const fail = (error, extra = {}) => {
        const res = Object.assign({ ok: false, error }, extra);
        postPhoto(res);
        return res;
    };

    if (op === 'refresh') {
        host.refreshPopout();
        return { ok: true };
    }
    if (op === 'unlockHidden') {
        if (snooping) return fail('Hidden photos are unavailable while snooping.', { unlocked: false });
        const sh = host.shellHost();
        if (PSH.isPopLockedWith(sh, pov)) return fail('Phone is locked.', { unlocked: false });
        const dev = PSH.getDeviceStateWith(sh, pov);
        if (dev.passcode && !PSH.verifyDevicePasscode(dev.passcode, d.code ?? d.pin ?? '')) {
            return fail('Incorrect passcode.', { unlocked: false });
        }
        setHiddenUnlocked(host.state, pov, true);
        const allRoll = host.photoRoll(pov, { includeHidden: true, includeDeleted: false });
        const items = PI.buildPhotoAlbums(allRoll).hidden.map(p => {
            const res = resolveMediaRef(host, p.img || p.id);
            const u = safePhotoUrlFor(host, p, pov, res && res.it);
            return Object.assign({}, p, { src: u, url: u });
        });
        postPhoto({ ok: true, unlocked: true, items });
        if (d.refresh === true) host.refreshPopout();
        return { ok: true, unlocked: true, items };
    }
    if (op === 'lockHidden') {
        clearUnlockedHidden(host.state, pov);
        postPhoto({ ok: true, unlocked: false });
        if (d.refresh !== false) host.refreshPopout();
        return { ok: true, unlocked: false };
    }

    const id = cleanId(d.id || d.img || d.key, 160);
    if (!id) return fail('Missing photo ID.');
    const st = ensureOwnerAppState(m, pov);
    if (!st) return fail('App state limit reached.', { id });
    const low = id.toLowerCase();
    const aliases = new Set(photoAliasKeys(host, id));
    aliases.add(low);

    if (op === 'favorite') {
        const has = st.photos.favorites.some(x => x.toLowerCase() === low);
        const nextOn = typeof d.on === 'boolean' ? d.on : !has;
        st.photos.favorites = nextOn
            ? [...st.photos.favorites.filter(x => x.toLowerCase() !== low), id].slice(-STORE_CAPS.photos)
            : st.photos.favorites.filter(x => x.toLowerCase() !== low);
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, favorite: nextOn };
    }
    if (op === 'hide' || op === 'unhide') {
        const on = op === 'hide';
        if (!on) {
            if (snooping) return fail('Hidden photos are unavailable while snooping.', { id });
            const dev = PSH.getDeviceStateWith(host.shellHost(), pov);
            if (dev.passcode && !isHiddenUnlocked(host.state, pov)) {
                return fail('Unlock the Hidden album first.', { id });
            }
        }
        st.photos.hidden = on
            ? [...st.photos.hidden.filter(x => !aliases.has(x.toLowerCase())), id].slice(-STORE_CAPS.photos)
            : st.photos.hidden.filter(x => !aliases.has(x.toLowerCase()));
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, hidden: on };
    }
    const isCurrentlyHidden = st.photos.hidden.some(x => aliases.has(x.toLowerCase()));
    const hiddenGuardError = () => {
        if (!isCurrentlyHidden) return '';
        if (snooping) return 'Hidden photos are unavailable while snooping.';
        const dev = PSH.getDeviceStateWith(host.shellHost(), pov);
        if (dev.passcode && !isHiddenUnlocked(host.state, pov)) return 'Unlock the Hidden album first.';
        return '';
    };
    if (op === 'delete') {
        const hErr = hiddenGuardError(); if (hErr) return fail(hErr, { id });
        st.photos.deleted = [...st.photos.deleted.filter(x => !aliases.has(x.id.toLowerCase())), { id, deletedAt: Date.now() }].slice(-STORE_CAPS.photosDeleted);
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, deleted: true };
    }
    if (op === 'restore') {
        const hErr = hiddenGuardError(); if (hErr) return fail(hErr, { id });
        st.photos.deleted = st.photos.deleted.filter(x => !aliases.has(x.id.toLowerCase()));
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, deleted: false };
    }
    if (op === 'purge') {
        const hErr = hiddenGuardError(); if (hErr) return fail(hErr, { id });
        const res = resolveMediaRef(host, id);
        const it = res && res.it;
        st.photos.deleted = st.photos.deleted.filter(x => !aliases.has(x.id.toLowerCase()));
        st.photos.hidden = st.photos.hidden.filter(x => !aliases.has(x.toLowerCase()));
        st.photos.favorites = st.photos.favorites.filter(x => !aliases.has(x.toLowerCase()));
        for (const ck of Object.keys(st.photos.captions)) {
            if (aliases.has(ck.toLowerCase())) delete st.photos.captions[ck];
        }
        const purgeAdd = [...new Set([id, it && it.id, it && it.key, it && it.assetId].map(x => cleanId(x, 160)).filter(Boolean))];
        st.photos.purged = [...st.photos.purged.filter(x => !aliases.has(x.toLowerCase())), ...purgeAdd].slice(-STORE_CAPS.photos);
        if (isPlain(m.phones) && hasOwn(m.phones, pov) && isPlain(m.phones[pov].feeds)) {
            for (const fk of mediaFeedIds(host).set) {
                if (hasOwn(m.phones[pov].feeds, fk) && Array.isArray(m.phones[pov].feeds[fk])) {
                    m.phones[pov].feeds[fk] = m.phones[pov].feeds[fk].filter(row => {
                        const im = typeof row === 'string' ? row : (Array.isArray(row) ? row[0] : (isPlain(row) ? row.img : ''));
                        const raw = String(im || '').trim();
                        if (!raw) return true;
                        return !photoAliasKeys(host, raw).some(k => aliases.has(k));
                    });
                }
            }
        }
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, purged: true };
    }
    if (op === 'editCaption') {
        const hErr = hiddenGuardError(); if (hErr) return fail(hErr, { id });
        const cap = cleanLine(d.caption, 280);
        if (cap && hasPovSpoiler(host, m, [pov], cap)) return fail('Caption contains restricted content.', { id });
        if (cap) setCapped(st.photos.captions, id, cap, STORE_CAPS.photos);
        else delete st.photos.captions[id];
        saveAndRefresh(host, { refresh: d.refresh !== false });
        return { ok: true, id, caption: cap };
    }
    if (op === 'setWallpaper' || op === 'setAvatar') {
        const isAvatar = op === 'setAvatar';
        const res = resolveMediaRef(host, id);
        const it = res && !res.blocked ? res.it : null;
        if (!it || (it.circuit && it.circuit !== 'chat' && it.circuit !== 'library') || it.folder === V.INBOX_FOLDER) {
            return fail('Photo is not accessible.', { id });
        }
        if (!canViewerSeeImg(host, id, pov, { asSender: true, isPublic: isAvatar, allowHidden: false, allowDeleted: false })) {
            return fail(isAvatar ? 'Only public, visible photos can be used as an avatar.' : 'Photo is not accessible.', { id });
        }
        const cc = isPlain(m.cast) && hasOwn(m.cast, pov) && isPlain(m.cast[pov]) ? m.cast[pov] : null;
        if (!cc) return fail('Character profile not found.', { id });
        const url = safePhotoUrlFor(host, it.id || id, pov, it);
        if (!url) return fail('Photo URL is not a safe raster image.', { id });
        const lib = host.state && host.state.media;
        const uPk = V.splitKey(url.replace(/^.*?\/user\/images\//i, ''));
        if (uPk && String(uPk.folder || '').startsWith(V.CHAT_PREFIX) && lib && lib.chatId && uPk.folder !== V.chatFolder(lib.chatId)) {
            return fail('Photo belongs to another chat.', { id });
        }
        let slot = '';
        if (isAvatar) {
            cc.avatar = url;
        } else {
            slot = cleanLine(d.slot || 'day', 8).toLowerCase();
            if (slot === 'night') cc.bgNight = url;
            else if (slot === 'both') { cc.bgDay = url; cc.bgNight = url; }
            else { slot = 'day'; cc.bgDay = url; }
        }
        cc.locked = true;
        saveAndRefresh(host, { rebuild: true, refresh: false });
        const out = Object.assign({ ok: true, id: it.id || id, url }, slot ? { slot } : {});
        postPhoto(out);
        if (d.refresh !== false) host.refreshPopout();
        host.decorateAll();
        return out;
    }
    return fail('Unknown photo operation.', { id });
}

async function handleCamera(host, pov, d) {
    const op = cleanLine(d.op || '', 16);
    if (op === 'refresh') {
        host.refreshPopout();
        return { ok: true };
    }
    if (op === 'upload' || op === 'uploadPhoto') {
        return withBusy(host, 'snap', busyIdOf(d, 'upload'), () => uploadPhotoWith(host, pov, d), { op: 'upload', pov });
    }
    if (op === 'snap') {
        return takePhotoWith(host, pov, d.hint || '', { mode: d.mode, facing: d.facing, id: d.id, busyId: d.busyId, stayOnCamera: d.stayOnCamera === true });
    }
    return { ok: false, error: 'Unknown camera operation.' };
}

/* ------------------------------------------------------------------ Unified Dispatcher */

/** Dispatch a Phase 6B `d.phx` message. Returns `{ handled: boolean, result?: any }`. */
export async function handleAppMessage(host, d, { ownerOk = false } = {}) {
    if (!isPlain(d) || typeof d.phx !== 'string' || !HANDLED_PHX.has(d.phx)) return { handled: false };
    const m = host.mem();
    const rawPov = host.state && host.state.pop ? host.state.pop.pov : '';
    const pov = safeOwnerId(rawPov);
    if (!m || !pov) return { handled: true, result: { ok: false, error: 'No active phone.' } };
    if (PSH.isPopLockedWith(host.shellHost(), pov)) return { handled: true, result: { ok: false, error: 'Phone is locked.' } };
    // Strict ownerMatches on every handler; legacy bare `note` without `owner` stays compatible with older callers.
    const allowLegacyNote = d.phx === 'note' && !hasOwn(d, 'owner') && isLegacyBareNote(d);
    if (!ownerOk && !allowLegacyNote) return { handled: true, result: { ok: false, error: 'Owner mismatch.' } };

    const op = cleanLine(d.op, 24);
    let result;
    switch (d.phx) {
        case 'share': result = await handleShare(host, pov, d); break;
        case 'refreshfeed': result = await handleRefreshFeed(host, pov, d); break;
        case 'chat': result = await handleChat(host, pov, d); break;
        case 'contact': result = handleContact(host, pov, d); break;
        case 'phone': result = await handlePhone(host, pov, d); break;
        case 'mail': result = ['send', 'reply', 'compose', 'aiReply'].includes(op) ? await handleMail(host, pov, d) : await withBusy(host, 'mail', busyIdOf(d, op), () => handleMail(host, pov, d), { op, pov }); break;
        case 'news': result = await handleNews(host, pov, d); break;
        case 'social': result = op === 'aiReply' ? await handleSocial(host, pov, d) : await withBusy(host, 'social', busyIdOf(d, op), () => handleSocial(host, pov, d), { op, pov }); break;
        case 'forum': result = op === 'aiReply' ? await handleForum(host, pov, d) : await withBusy(host, 'forum', busyIdOf(d, op), () => handleForum(host, pov, d), { op, pov }); break;
        case 'job': result = await handleJob(host, pov, d); break;
        case 'browser': result = await handleBrowser(host, pov, d); break;
        case 'search': result = await handleBrowser(host, pov, Object.assign({}, d, { op: 'search' })); break;
        case 'work': result = handleWork(host, pov, d); break;
        case 'note': result = handleNote(host, pov, d); break;
        case 'calendar': result = handleCalendar(host, pov, d); break;
        case 'weather': result = handleWeather(host, pov, d); break;
        case 'photo': result = handlePhoto(host, pov, d); break;
        case 'camera': result = await handleCamera(host, pov, d); break;
        case 'snap': result = (!op || op === 'snap')
            ? await takePhotoWith(host, pov, d.hint || '', { mode: d.mode, facing: d.facing, id: d.id, busyId: d.busyId, stayOnCamera: d.stayOnCamera === true })
            : { ok: false, error: 'Unknown camera operation.' }; break;
        case 'postattach': result = await withBusy(host, 'post', busyIdOf(d, d.app || 'social'), () => pickPostPhotoWith(host, pov, d.app, d.text), { op: 'postattach', pov }); break;
        default: return { handled: false };
    }
    return { handled: true, result };
}

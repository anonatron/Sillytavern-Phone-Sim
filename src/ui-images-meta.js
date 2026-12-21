// Visual-narrative photo metadata, trigger conditions, and onViewed hook editor,
// plus shared spoiler-safe formatting helpers for the Pictures UI.
import { esc } from './engine.js';
import { wordMatch } from './epistemic.js';
import {
    ASSET_BUCKETS, REVEAL_STATES, SHARE_VALUES, TRIGGER_ACTIONS,
    buildAssetMetaView, defaultVirtualPath, getPhotoState, isCharUid,
    resolveAssetOwner, resolveAssetSubjects, resolveCharRef, uidForChar,
} from './asset-manifest.js';
import { TRIGGER_TYPES, SEASONS, ALL_PHONE_ACTS, REL_FIELDS, newTrigger, triggerText } from './events.js';
import { condCatalog } from './weather.js';
import { JOB_STATUSES, BAD_KEYS, isSafeKey } from './phone-interactions.js';
import {
    JOB_STATUS_OPTIONS, PHOTO_OPS, PHOTO_OP_OPTIONS,
    PHONE_NUMBER_MAX, PHONE_HOTLINE_ID_MAX, PHONE_TARGET_MAX,
    ALL_PHONE_TARGET_ACTS, phoneTargetPlaceholder,
    isHiddenHotlineRef, isHiddenPhoneChar, isHiddenPhoneItemRef, maskPhoneTriggerForDisplay,
} from './ui-triggers.js';
import { tip, advGroup } from './ui-helpers.js';
import { isHiddenMystery, hiddenMysteryIds, arcHiddenMysteryIds, safeDecodeText, containsPathSpoiler } from './ui-studio.js';
import { openAiPropose, safeToast } from './ui-propose.js';

export const REDACTED = '[Hidden — spoiler-safe mystery]';
export const HIDDEN_MYSTERY_LABEL = 'Hidden mystery';
export const HIDDEN_KEEP = '__hidden_keep__';
export const MAX_PHOTO_TRIGGERS = 20;
export { BAD_KEYS };
export const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const PM_TOK_PREFIX = '__pm_';
const _pmTokenMaps = new WeakMap();
const _metaQueues = new WeakMap();

const BUCKET_LABELS = Object.assign(Object.create(null), {
    char: 'char — Characters',
    evt: 'evt — Events & Triggers',
    app: 'app — Apps',
    world: 'world — World & Scenes',
    ui: 'ui — UI & Avatars',
    shared: 'shared — Shared',
});
const SHARE_LABELS = Object.assign(Object.create(null), {
    private: 'Private (owner & holders)',
    friends: 'Friends',
    public: 'Public',
});
const REVEAL_LABELS = Object.assign(Object.create(null), {
    locked: 'Locked (hidden everywhere)',
    held: 'Held (waits for release / holders)',
    released: 'Released (available)',
});
const ACTION_LABELS = Object.assign(Object.create(null), {
    unlock: 'Unlock (set released)',
    'offer-to-ai': 'Offer to phone AI',
    'deliver-to-roll': 'Deliver to camera roll',
    'fire-event': 'Fire linked event',
    'suggest-in-inbox': 'Suggest in Review Inbox',
});
const DAYS = [['sun', 'Sun'], ['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat']];
const TRIG_LABEL = Object.assign(Object.create(null), Object.fromEntries(TRIGGER_TYPES));
const TRIG_TYPES_SET = new Set(TRIGGER_TYPES.map(([k]) => k));
const TRIG_FIELDS = new Set(['n', 'when', 'op', 'from', 'to', 'season', 'deg', 'unit', 'words', 'mode', 'a', 'b', 'field', 'value', 'change', 'net', 'id', 'flag', 'not', 'quest', 'stage', 'who', 'what', 'app', 'number', 'status', 'target', 'hotlineId']);
const TRIG_ARR_FIELDS = new Set(['days', 'conds', 'ids']);
const OV_FIELDS = new Set(['enabled', 'flag', 'knows', 'knowsAbout', 'eventId', 'beat', 'once', 'onceGlobal']);
const PM_FIELDS = new Set(['bucket', 'share', 'revealState', 'owner', 'arcId', 'stage', 'tags', 'narrativeNote', 'virtualPath', 'appId', 'defaultRevealState', 'triggerMatch', 'triggerAction', 'triggerEventId', 'triggerOnce']);
const PM_ARR_FIELDS = new Set(['subjects', 'eventIds', 'holders', 'never', 'triggerTargets']);

const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(v) === String(cur ?? '') ? 'selected' : ''}>${esc(label)}</option>`;
const fld = (id, caption, control, extras = '', { cls = '', after = '' } = {}) => {
    const ctrl = String(control).replace(/^(\s*<(?:input|select|textarea)\b)/i, `$1 id="${esc(id)}"`);
    return `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><label for="${esc(id)}">${caption}</label>${extras ? ' ' + extras : ''}</div>${ctrl}${after}</div>`;
};
const chk = (input, caption, extras = '', { cls = '' } = {}) =>
    `<div class="phx-chk${cls ? ' ' + cls : ''}"><label class="checkbox_label">${input} ${caption}</label>${extras ? ' ' + extras : ''}</div>`;

/** Allowlist safe image URLs (blocks protocol-relative `//`, `data:image/svg+xml`, and non-image schemes). */
export function imgSrc(u) {
    const s = String(u == null ? '' : u).trim();
    if (!s || /[\u0000-\u001f\u007f]/.test(s)) return '';
    if (s.startsWith('//') || s.startsWith('/\\') || s.startsWith('\\')) return '';
    if (/^data:/i.test(s)) {
        return /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp)(?:;charset=[a-z0-9._-]+)?(?:;base64)?,/i.test(s) ? s : '';
    }
    if (/^blob:/i.test(s) || /^https?:\/\//i.test(s)) return s;
    if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return '';
    return s.startsWith('/') ? s : '/' + s;
}

export const safeDecode = safeDecodeText;

export function fmtBytes(n) {
    const v = Number(n);
    if (!Number.isFinite(v) || v <= 0) return '0 B';
    if (v < 1024) return `${Math.round(v)} B`;
    if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
    if (v < 1024 * 1024 * 1024) return `${(v / (1024 * 1024)).toFixed(1)} MB`;
    return `${(v / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function fmtTime(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return '';
    try { return new Date(n).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'; } catch (_e) { return ''; }
}

/** Deterministic, spoiler-free short token for DOM ids and data-dkey suffixes, with optional collision suffixing. */
export function safeDomKey(raw, used = null) {
    const s = String(raw || '');
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    const base = 'k' + (h >>> 0).toString(36);
    if (used instanceof Map) {
        let k = base;
        let n = 1;
        while (used.has(k) && used.get(k) !== s) k = `${base}_${n++}`;
        used.set(k, s);
        return k;
    }
    if (used instanceof Set) {
        let k = base;
        let n = 1;
        while (used.has(k)) k = `${base}_${n++}`;
        used.add(k);
        return k;
    }
    return base;
}

/** Store a sensitive (or prefix-colliding) attribute value in a per-draw Map and return its opaque token. */
export function tokenizeValue(map, prefix, raw, sensitive = false) {
    const s = String(raw ?? '');
    if (!s) return '';
    if (!sensitive && !s.startsWith(prefix)) return s;
    const base = prefix + safeDomKey(s);
    if (!(map instanceof Map)) return base;
    let tok = base;
    let n = 1;
    while (map.has(tok) && map.get(tok) !== s) tok = `${base}_${n++}`;
    map.set(tok, s);
    return tok;
}

/** Resolve a value produced by `tokenizeValue`; returns `null` for unknown prefixed tokens. */
export function resolveToken(map, prefix, tok) {
    const s = String(tok ?? '');
    if (!s) return '';
    if (s.startsWith(prefix)) return (map instanceof Map && map.has(s)) ? map.get(s) : null;
    return s;
}

/** Clear per-draw attribute tokens retained for the photo metadata editor. */
export function clearPhotoMetaTokens(ui) {
    if (ui && typeof ui === 'object') {
        const m = _pmTokenMaps.get(ui);
        if (m) m.clear();
    }
}

function getMetaTokens(ui, { reset = false } = {}) {
    if (!ui || typeof ui !== 'object') return new Map();
    let map = _pmTokenMaps.get(ui);
    if (!map) { map = new Map(); _pmTokenMaps.set(ui, map); }
    else if (reset) map.clear();
    return map;
}

/** True when a numeric input is blank, unparseable, or flagged badInput by the browser. */
export function isBadNumber(el, { allowBlank = false } = {}) {
    if (!el) return true;
    if (el.validity && el.validity.badInput) return true;
    const raw = String(el.value ?? '').trim();
    if (raw === '') return !allowBlank;
    return !Number.isFinite(Number(raw));
}

/** True when `ref` (character id or uid) points to an unrevealed `hideFromMe` mystery. */
export function isHiddenCharRef(m, ref) {
    if (!m || !m.cast || !ref || ref === 'shared') return false;
    const id = resolveCharRef(m, ref) || String(ref).trim();
    if (!id || BAD_KEYS.has(id) || !hasOwn(m.cast, id)) return false;
    return isHiddenMystery(m.cast[id]);
}

/** True when an asset's resolved owner (or fallback owner on unresolved UID) is a `hideFromMe` mystery. */
export function isAssetOwnerHidden(m, it) {
    if (!m || !it || typeof it !== 'object') return false;
    const resolved = resolveAssetOwner(it, m);
    if (resolved) return isHiddenCharRef(m, resolved);
    return isHiddenCharRef(m, it.ownerUid) || isHiddenCharRef(m, it.owner);
}

/** True when any subject on an asset points to an unrevealed `hideFromMe` mystery. */
export function hasHiddenSubject(m, it) {
    if (!m || !it || typeof it !== 'object') return false;
    const subs = [
        ...resolveAssetSubjects(it, m),
        ...(Array.isArray(it.subjects) ? it.subjects : []),
        ...(Array.isArray(it.subjectIds) ? it.subjectIds : []),
    ];
    return subs.some(s => isHiddenCharRef(m, s));
}

function collectHolderRefs(list, out) {
    if (!Array.isArray(list)) return;
    for (const h of list) {
        if (h && typeof h === 'object') {
            if (h.uid) out.push(h.uid);
            if (h.id) out.push(h.id);
        } else if (h) {
            out.push(h);
        }
    }
}

/** Collect hidden-mystery IDs linked to a photo's owner, subjects, holders, never (incl. per-chat photoState), targets, arc, or onViewed. */
export function photoAboutIds(m, it) {
    if (!m || !it || typeof it !== 'object') return [];
    const ps = getPhotoState(m, it);
    const holderRefs = [];
    collectHolderRefs(it.holders, holderRefs);
    if (ps) collectHolderRefs(ps.holders, holderRefs);
    const refs = [
        resolveAssetOwner(it, m),
        it.owner,
        it.ownerUid,
        ...resolveAssetSubjects(it, m),
        ...(Array.isArray(it.subjects) ? it.subjects : []),
        ...(Array.isArray(it.subjectIds) ? it.subjectIds : []),
        ...holderRefs,
        ...(Array.isArray(it.never) ? it.never : []),
        ...(ps && Array.isArray(ps.never) ? ps.never : []),
        ...(Array.isArray(it.triggerTargets) ? it.triggerTargets : []),
        it.onViewed && it.onViewed.knowsAbout,
    ].map(r => (r ? (resolveCharRef(m, r) || String(r)) : '')).filter(Boolean);
    const out = new Set(hiddenMysteryIds(m, refs));
    if (it.arcId && Array.isArray(m.quests)) {
        const arc = m.quests.find(q => q && q.id === it.arcId);
        if (arc) for (const id of arcHiddenMysteryIds(m, arc)) out.add(id);
    }
    return [...out];
}

/** Check text or file path (including URL-decoded and delimiter-spaced forms) for hidden spoilers and secret names. */
export function hasPhotoSpoiler(m, text, about = []) {
    return containsPathSpoiler(m, text, { aboutId: about, includeSecretNames: true });
}

/** Redact text or file path when it contains a `hideFromMe` mystery spoiler or unrevealed secret name. */
export function redactPhotoText(m, text, about = []) {
    const raw = String(text == null ? '' : text);
    return hasPhotoSpoiler(m, raw, about) ? REDACTED : raw;
}

/** Return unrevealed `hideFromMe` mystery IDs whose id, uid, or display name appears in `text` (raw, decoded, or spaced). */
export function hiddenCharIdsInText(m, text) {
    const raw = String(text == null ? '' : text);
    if (!raw.trim() || !m || !m.cast || typeof m.cast !== 'object') return [];
    const dec = safeDecode(raw);
    const spaced = dec.replace(/[_/\\+.:-]+/g, ' ').replace(/\s+/g, ' ').trim();
    const samples = [raw];
    if (dec !== raw) samples.push(dec);
    if (spaced && spaced !== dec && spaced !== raw) samples.push(spaced);
    const out = [];
    const add = cid => { if (cid && !out.includes(cid)) out.push(cid); };
    for (const s of [raw, dec]) {
        const cm = /(?:^|[\s(])(?:cast|phones)\.([^.\s)]+)/i.exec(s);
        if (cm && isHiddenCharRef(m, cm[1])) add(resolveCharRef(m, cm[1]) || cm[1]);
        const pm = /PhoneSim_([^/\\\s)]+)/gi;
        let mt;
        while ((mt = pm.exec(s))) {
            const seg = mt[1];
            const head = seg.split('_')[0];
            if (isHiddenCharRef(m, seg)) add(resolveCharRef(m, seg) || seg);
            else if (head && isHiddenCharRef(m, head)) add(resolveCharRef(m, head) || head);
        }
    }
    for (const [k, c] of Object.entries(m.cast)) {
        if (!k || BAD_KEYS.has(k) || !isHiddenMystery(c)) continue;
        const cid = String(c.id || k).trim();
        if (out.includes(cid)) continue;
        const terms = [k, cid, c.uid, c.name].map(x => String(x || '').trim()).filter(x => x.length >= 2);
        let hit = false;
        for (const term of terms) {
            const termSpaced = term.replace(/[_/\\+.:-]+/g, ' ').replace(/\s+/g, ' ').trim();
            for (const s of samples) {
                if (wordMatch(s, term) || (termSpaced && termSpaced !== term && wordMatch(s, termSpaced))) { hit = true; break; }
            }
            if (hit) break;
        }
        if (hit) add(cid);
    }
    return out;
}

/** True when `text` contains a hidden-mystery ID/UID/display name, secret name, or `hideFromMe` spoiler (incl. `about`). */
export function hasStorageSpoiler(m, text, about = []) {
    const raw = String(text == null ? '' : text);
    if (!raw.trim() || !m || !m.cast) return false;
    if (hiddenCharIdsInText(m, raw).length) return true;
    const aboutList = (Array.isArray(about) ? about : (about ? [about] : [])).filter(Boolean);
    if (aboutList.length) {
        const rawLow = raw.toLowerCase();
        const decLow = safeDecode(raw).toLowerCase();
        for (const aid of aboutList) {
            const id = resolveCharRef(m, aid) || String(aid).trim();
            if (!id || BAD_KEYS.has(id) || !hasOwn(m.cast, id) || !isHiddenMystery(m.cast[id])) continue;
            const c = m.cast[id];
            for (const term of [id, c.id, c.uid, c.name]) {
                const tl = String(term || '').trim().toLowerCase();
                if (tl.length >= 3 && (rawLow.includes(tl) || decLow.includes(tl))) return true;
            }
        }
    }
    return hasPhotoSpoiler(m, raw, aboutList);
}

/** Redact `text` when `hasStorageSpoiler` matches. */
export function redactStorageText(m, text, about = []) {
    const raw = String(text == null ? '' : text);
    return hasStorageSpoiler(m, raw, about) ? REDACTED : raw;
}

/** Look up a media item, checking exact `lib.byKey` before `api.resolveAsset` and rejecting mismatched `?` keys. */
export function findMediaItem(api, ref) {
    const q = typeof ref === 'string' ? ref : '';
    if (!q || BAD_KEYS.has(q) || !api) return null;
    const lib = api.state && api.state.media;
    if (lib && lib.byKey instanceof Map && lib.byKey.has(q)) return lib.byKey.get(q);
    const items = lib && Array.isArray(lib.items) ? lib.items : [];
    const exact = items.find(x => x && x.key === q);
    if (exact) return exact;
    if (typeof api.resolveAsset === 'function') {
        try {
            const r = api.resolveAsset(q, { includeHidden: true });
            if (r && (!q.includes('?') || r.key === q || r.url === q)) return r;
        } catch (_e) { /* ignore */ }
    }
    return items.find(x => x && (
        x.assetId === q || x.id === q
        || (Array.isArray(x.aliases) && x.aliases.includes(q))
    )) || null;
}

/** Pick a safe identifier for `saveAssetMeta` / `recordPhotoViewed`, avoiding query-key collisions on `?` keys. */
export function saveRefFor(api, it, key) {
    const k = String(key || (it && it.key) || '');
    if (!k) return '';
    if (!k.includes('?')) return k;
    const cands = [it && it.assetId, it && it.id, k].filter(v => typeof v === 'string' && v && !BAD_KEYS.has(v));
    if (api && typeof api.resolveAsset === 'function') {
        for (const cand of cands) {
            try {
                const r = api.resolveAsset(cand, { includeHidden: true });
                if (r && r.key === k) return cand;
            } catch (_e) { /* try next candidate */ }
        }
        return '';
    }
    return cands[0] || '';
}

/** Derive hidden-mystery `about` IDs for a storage/audit/migration row from owners, keys, `where`, meta, and text. */
export function storageAboutFor(api, m, { refs = [], keys = [], where = '', meta = null, texts = [] } = {}) {
    if (!m || !m.cast) return [];
    const out = new Set();
    const lib = api && api.state && api.state.media;
    const storeItems = lib && lib.store && lib.store.items && typeof lib.store.items === 'object' ? lib.store.items : null;
    const addRef = r => {
        if (!r) return;
        const id = resolveCharRef(m, r) || String(r).trim();
        if (id && isHiddenCharRef(m, id)) out.add(id);
    };
    const addItem = obj => {
        if (!obj || typeof obj !== 'object') return;
        for (const id of photoAboutIds(m, obj)) out.add(id);
    };
    const addKey = k => {
        const ks = typeof k === 'string' ? k.trim() : '';
        if (!ks) return;
        addItem(findMediaItem(api, ks));
        if (storeItems && !BAD_KEYS.has(ks) && hasOwn(storeItems, ks)) addItem(storeItems[ks]);
        for (const id of hiddenCharIdsInText(m, ks)) out.add(id);
    };
    for (const r of refs) addRef(r);
    if (meta) addItem(meta);
    for (const k of keys) addKey(k);
    if (where) {
        const ws = String(where);
        const cm = /^(?:cast|phones)\.([^.]+)/.exec(ws);
        if (cm) addRef(cm[1]);
        const im = /^images\.(.+)$/.exec(ws);
        if (im && m.images && !BAD_KEYS.has(im[1]) && hasOwn(m.images, im[1]) && m.images[im[1]]) addRef(m.images[im[1]].owner);
        const rm = /^rule:(.+)$/.exec(ws);
        if (rm && Array.isArray(m.rules)) {
            const rl = m.rules.find(r => r && (r.id === rm[1] || r.name === rm[1]));
            if (rl) {
                if (rl.scope && rl.scope.kind === 'profile') addRef(rl.scope.id);
                if (rl.then && rl.then.photo) addKey(rl.then.photo);
            }
        }
        const em = /^event:(.+)$/.exec(ws);
        if (em && Array.isArray(m.events)) {
            const ev = m.events.find(e => e && e.id === em[1]);
            if (ev && Array.isArray(ev.targets)) ev.targets.forEach(addRef);
        }
        for (const id of hiddenCharIdsInText(m, ws)) out.add(id);
    }
    for (const tx of texts) {
        const ts = String(tx == null ? '' : tx);
        if (!ts) continue;
        for (const id of hiddenCharIdsInText(m, ts)) out.add(id);
        const parens = /\(([^()]+)\)/g;
        let mt;
        while ((mt = parens.exec(ts))) {
            const inner = mt[1].trim();
            if (inner && (inner.includes('/') || (storeItems && !BAD_KEYS.has(inner) && hasOwn(storeItems, inner)))) addKey(inner);
        }
    }
    return [...out];
}

/** Resolve a character id or uid to a spoiler-safe display label (uniform hidden label in character lists). */
export function safeCharLabel(api, m, ref, { sharedLabel = 'Anyone (shared)', about = null } = {}) {
    if (!ref) return '';
    if (ref === 'shared') return sharedLabel;
    if (isHiddenCharRef(m, ref)) return HIDDEN_MYSTERY_LABEL;
    const id = resolveCharRef(m, ref) || String(ref).trim();
    let raw = '';
    if (m && m.cast && !BAD_KEYS.has(id) && hasOwn(m.cast, id) && m.cast[id] && m.cast[id].name) {
        raw = String(m.cast[id].name);
    } else {
        try {
            const c = api && typeof api.E === 'function' ? api.E().charById(id) : null;
            if (c && c.name) raw = String(c.name);
        } catch (_e) { /* ignore */ }
    }
    if (!raw) raw = id;
    return hasStorageSpoiler(m, raw, about || []) ? HIDDEN_MYSTERY_LABEL : raw;
}

/** Non-system, non-`hideFromMe` cast IDs safe to show in character pickers. */
export function visibleCastIds(api, m) {
    if (!m || !m.cast || typeof m.cast !== 'object') return [];
    let sys = new Set();
    try { sys = (api && typeof api.E === 'function' && api.E().SYSTEM_IDS) || sys; } catch (_e) { /* ignore */ }
    return Object.keys(m.cast).filter(id => {
        if (!id || BAD_KEYS.has(id) || sys.has(id) || !hasOwn(m.cast, id)) return false;
        const c = m.cast[id];
        return !!c && typeof c === 'object' && !isHiddenMystery(c);
    });
}

/** Resolve unified metadata for a media item, rejecting mismatched keys and keeping `virtualPathCustom` accurate. */
export function readAssetMeta(api, m, it) {
    if (!it) return null;
    let meta = null;
    if (api && typeof api.getAssetMeta === 'function') {
        const cands = it.key && String(it.key).includes('?')
            ? [it.key, it.assetId, it.id]
            : [it.key || it.assetId || it.id];
        for (const cand of cands) {
            if (!cand) continue;
            try {
                const got = api.getAssetMeta(cand);
                if (got && (!it.key || !got.key || got.key === it.key)) { meta = got; break; }
            } catch (_e) { /* try next candidate */ }
        }
    }
    if (!meta) meta = buildAssetMetaView(it, m);
    if (!meta) return null;
    const autoVp = defaultVirtualPath(Object.assign({}, it, meta, { virtualPath: '' }), m);
    const vpCustom = it.virtualPathCustom === true
        ? true
        : (it.virtualPathCustom === false ? false : (!!meta.virtualPathCustom && meta.virtualPath !== autoVp));
    return Object.assign({}, meta, { virtualPathCustom: vpCustom, _autoVirtualPath: autoVp });
}

function isLibraryItem(it, meta) {
    const c = (meta && meta.circuit) || (it && it.circuit) || '';
    if (c) return c === 'library';
    const folder = (meta && meta.folder) || (it && it.folder) || '';
    if (folder === 'PhoneSim_library') return true;
    if (folder === 'PhoneSim_inbox' || folder.startsWith('PhoneSim_chat_')) return false;
    return !!((meta && meta.scope === 'library') || (it && (it.scope === 'library' || it.scope === 'story')));
}

/** True when an item's manifest lives in the shared library index (`library` or `inbox`, per-chat reveal state). */
function isSharedIndexItem(it, meta) {
    const c = (meta && meta.circuit) || (it && it.circuit) || '';
    if (c) return c === 'library' || c === 'inbox';
    const folder = (meta && meta.folder) || (it && it.folder) || '';
    if (folder === 'PhoneSim_inbox') return true;
    return isLibraryItem(it, meta);
}

function safeEventLabel(m, ev) {
    if (!ev) return '';
    const about = hiddenMysteryIds(m, ev.targets || []);
    return redactStorageText(m, ev.name || ev.id || 'Event', about);
}

function safeArcLabel(m, q) {
    if (!q) return '';
    const about = arcHiddenMysteryIds(m, q);
    return redactStorageText(m, q.name || q.id || 'Arc', about);
}

function hasPopulatedCast(m) {
    if (!m || !m.cast || typeof m.cast !== 'object') return false;
    return Object.keys(m.cast).some(k => k && !BAD_KEYS.has(k) && hasOwn(m.cast, k) && m.cast[k] && typeof m.cast[k] === 'object');
}

/**
 * Match a character reference (string or `{ id, uid }`) against `(cid, uid)`.
 * Non-library items with a valid UID absent from a populated cast do not fall back
 * to a stale `id`, preventing a new character from inheriting a deleted one's entry.
 */
export function refMatchesChar(m, ref, cid, uid, { isLibrary = false } = {}) {
    if (!ref || !cid) return false;
    if (typeof ref === 'object') {
        const rUid = typeof ref.uid === 'string' ? ref.uid.trim() : '';
        const rId = typeof ref.id === 'string' ? ref.id.trim() : '';
        if (isCharUid(rUid)) {
            if (uid && rUid === uid) return true;
            const byUid = resolveCharRef(m, rUid, { requireCast: true });
            if (byUid) return byUid === cid;
            if (!isLibrary && hasPopulatedCast(m)) return false;
        }
        const raw = rId || rUid;
        if (!raw) return false;
        if (raw === cid || (uid && raw === uid)) return true;
        const rid = resolveCharRef(m, raw);
        return !!(rid && rid === cid);
    }
    const raw = String(ref || '').trim();
    if (!raw) return false;
    if (raw === cid || (uid && raw === uid)) return true;
    const rid = resolveCharRef(m, raw);
    return !!(rid && rid === cid);
}

function charChipsHtml(api, m, field, currentList, { useUid = false, isLibrary = false, tokId = v => v } = {}) {
    const ids = visibleCastIds(api, m);
    if (!ids.length) return '<small class="phx-dim">No characters in cast yet.</small>';
    const list = Array.isArray(currentList) ? currentList : [];
    return `<div class="phx-chips">${ids.map(cid => {
        const uid = uidForChar(m, cid);
        const val = useUid && uid ? uid : cid;
        const checked = list.some(r => refMatchesChar(m, r, cid, uid, { isLibrary }));
        const label = safeCharLabel(api, m, cid);
        return `<label class="checkbox_label"><input type="checkbox" data-pm-arr="${esc(field)}" data-cid="${esc(tokId(cid))}" value="${esc(tokId(val))}" ${checked ? 'checked' : ''}>${esc(label)}</label>`;
    }).join('')}</div>`;
}

function triggerFieldHtml(t, i, m, about, o) {
    const sel = (f, list, cur, extra = '') => `<select class="text_pole" data-ptg-i="${i}" data-ptg-f="${f}"${extra ? ' ' + extra : ''}>${list.map(([v, l]) => opt(v, cur, l)).join('')}</select>`;
    const inp = (f, v, ph = '', type = 'text', w = '', extra = '', forceHid = false) => {
        const isText = type === 'text';
        const hid = isText && (forceHid || hasStorageSpoiler(m, v, about));
        const val = hid ? REDACTED : (v ?? '');
        return `<input class="text_pole" type="${type}" data-ptg-i="${i}" data-ptg-f="${f}"${hid ? ' data-pm-redacted="1"' : ''} value="${esc(val)}" placeholder="${esc(ph)}"${w ? ` style="width:${w}"` : ''}${extra ? ' ' + extra : ''}>`;
    };
    const chips = (f, list, cur) => `<span class="phx-chips">${list.map(([v, l]) => `<label class="checkbox_label"><input type="checkbox" data-ptg-i="${i}" data-ptg-arr="${f}" value="${esc(v)}" ${(cur || []).includes(v) ? 'checked' : ''}>${esc(l)}</label>`).join('')}</span>`;
    const personSel = (f, cur, blankLabel = '(pick)') => {
        const hid = cur && isHiddenCharRef(m, cur);
        const curId = cur ? (resolveCharRef(m, cur) || cur) : '';
        const list = [['', blankLabel], ...(hid ? [[HIDDEN_KEEP, HIDDEN_MYSTERY_LABEL]] : []), ...o.people];
        return sel(f, list, hid ? HIDDEN_KEEP : o.tokOf(curId));
    };
    const peopleChips = (f, cur) => {
        const resolved = (Array.isArray(cur) ? cur : []).map(x => o.tokOf(resolveCharRef(m, x) || x));
        return chips(f, o.people, resolved);
    };
    switch (t.type) {
        case 'every': return `every ${inp('n', t.n, '5', 'number', '70px')} messages`;
        case 'weekday': return chips('days', DAYS, t.days);
        case 'date': return inp('when', t.when, '02-14 · Feb 14 · Day 3');
        case 'storyDay': return `${sel('op', [['gte', 'from day'], ['eq', 'on day'], ['lte', 'up to day']], t.op || 'gte')} ${inp('n', t.n, '1', 'number', '70px')}`;
        case 'time': return `${inp('from', t.from, '', 'time')} to ${inp('to', t.to, '', 'time')}`;
        case 'weather': return chips('conds', o.conds, (Array.isArray(t.conds) ? t.conds : []).map(x => o.tokOf(x)));
        case 'weatherChange': return `from ${sel('from', [['', 'anything'], ...o.conds], o.tokOf(t.from))} to ${sel('to', [['', 'anything else'], ...o.conds], o.tokOf(t.to))}`;
        case 'season': return sel('season', SEASONS, t.season);
        case 'temp': {
            const hasDeg = t.deg != null && t.deg !== '';
            return `${sel('op', [['above', 'above'], ['below', 'below']], t.op)} ${inp('deg', hasDeg ? t.deg : t.f, '25', 'number', '70px')} ${sel('unit', [['C', '°C'], ['F', '°F']], hasDeg ? (t.unit || 'C') : 'F')}`;
        }
        case 'location': return inp('words', t.words, 'the station, downtown');
        case 'present': return `${sel('mode', [['any', 'any of'], ['all', 'all of']], t.mode || 'any')} ${peopleChips('ids', t.ids)}`;
        case 'absent': return peopleChips('ids', t.ids);
        case 'keywords': return `${inp('words', t.words, 'storm, /power ?cut/')} ${sel('mode', [['any', 'any'], ['all', 'all']], t.mode || 'any')}`;
        case 'rel': {
            const isType = t.field === 'type';
            const ops = isType ? [['is', 'is'], ['changes', 'changes']] : [['above', 'goes above'], ['below', 'drops below'], ['crosses', 'crosses'], ['changes', 'changes at all']];
            return `${personSel('a', t.a)} feels about ${personSel('b', t.b)}: ${sel('field', REL_FIELDS, t.field)} ${sel('op', ops, t.op)} ${t.op === 'changes' ? '' : isType ? inp('value', t.value, 'rivals') : inp('value', t.value, '0', 'number', '70px')}`;
        }
        case 'knows': return `${personSel('a', t.a)} learns about ${personSel('b', t.b, 'anyone')} ${inp('words', t.words, 'words (optional)')}`;
        case 'network': return `${personSel('a', t.a)} ${sel('change', [['joins', 'joins'], ['leaves', 'leaves'], ['member', 'is a member of']], t.change)} ${sel('net', [['', '(network)'], ...o.networks], o.tokOf(t.net))}`;
        case 'fired': return sel('id', [['', '(pick an automation)'], ...o.automations], o.tokOf(t.id));
        case 'flag': return `${inp('flag', t.flag, 'flag name')} <label class="checkbox_label"><input type="checkbox" data-ptg-i="${i}" data-ptg-f="not" ${t.not ? 'checked' : ''}> is NOT set</label>`;
        case 'quest': return `${sel('quest', [['', '(arc / quest)'], ...o.quests], o.tokOf(t.quest))} reaches stage (1-based) ${inp('stage', t.stage, '1', 'number', '64px')}`;
        case 'phone': {
            const what = t.what || 'text';
            const parts = [
                personSel('who', t.who, 'anyone'),
                sel('what', ALL_PHONE_ACTS, what),
            ];
            if (what === 'text' || what === 'call') parts.push('to ' + personSel('to', t.to, 'anyone'));
            if (what === 'app' || what === 'post') parts.push('in ' + sel('app', [['', 'any app'], ...o.apps], o.tokOf(t.app)));
            if (what === 'dial') {
                parts.push(inp('number', t.number || '', 'number (e.g. 555-0199)', 'text', '150px', `maxlength="${PHONE_NUMBER_MAX}" autocomplete="off" data-no-assist="1" aria-label="Phone number"`, isHiddenHotlineRef(m, t.number, { isNumber: true })));
                parts.push(inp('hotlineId', t.hotlineId || '', 'hotline ID (optional)', 'text', '140px', `maxlength="${PHONE_HOTLINE_ID_MAX}" autocomplete="off" data-no-assist="1" aria-label="Hotline ID"`, isHiddenHotlineRef(m, t.hotlineId)));
                if (t.to) {
                    parts.push(inp('to', t.to, 'legacy recipient (optional)', 'text', '140px', `maxlength="${PHONE_TARGET_MAX}" autocomplete="off" data-no-assist="1" aria-label="Legacy dial recipient"`, isHiddenCharRef(m, t.to) || isHiddenPhoneChar(m, t.to) || isHiddenHotlineRef(m, t.to)));
                }
            }
            if (what === 'snoop' && t.to) {
                parts.push(inp('to', t.to, 'target recipient (optional)', 'text', '140px', `maxlength="${PHONE_TARGET_MAX}" autocomplete="off" data-no-assist="1" aria-label="Snoop target recipient"`, isHiddenCharRef(m, t.to) || isHiddenPhoneChar(m, t.to)));
            }
            if (what === 'job') parts.push(sel('status', JOB_STATUS_OPTIONS, t.status || '', 'aria-label="Job status"'));
            if (what === 'photo') parts.push(sel('op', PHOTO_OP_OPTIONS, t.op || '', 'aria-label="Photo action"'));
            if (ALL_PHONE_TARGET_ACTS.has(what)) parts.push(inp('target', t.target || '', phoneTargetPlaceholder(what), 'text', '150px', `maxlength="${PHONE_TARGET_MAX}" autocomplete="off" data-no-assist="1" aria-label="Target ID"`, isHiddenCharRef(m, t.target) || isHiddenPhoneChar(m, t.target) || isHiddenHotlineRef(m, t.target) || isHiddenPhoneItemRef(m, t.target)));
            return parts.join(' ');
        }
        default: return '';
    }
}

function buildTriggerOpts(api, m, tokId) {
    const names = Object.create(null);
    const addName = (id, label) => { if (id && !BAD_KEYS.has(id)) names[id] = label; };
    const people = visibleCastIds(api, m)
        .map(id => { const lbl = safeCharLabel(api, m, id); addName(id, lbl); return [tokId(id), lbl]; })
        .sort((a, b) => a[1].localeCompare(b[1]));
    const conds = Object.entries(condCatalog(m && m.weather && m.weather.customConditions)).map(([k, v]) => {
        const ic = (v.custom && hasStorageSpoiler(m, v.icon)) ? '🌦' : v.icon;
        const lbl = (v.custom && hasStorageSpoiler(m, v.label)) ? REDACTED : v.label;
        return [v.custom ? tokId(k) : k, `${ic} ${lbl}`];
    });
    const networks = (Array.isArray(m.networks) ? m.networks : [])
        .filter(n => n && n.id)
        .map(n => { const lbl = redactStorageText(m, n.name || n.id); addName(n.id, lbl); return [tokId(n.id), lbl]; });
    const automations = [
        ...(Array.isArray(m.events) ? m.events : []).filter(e => e && e.id).map(e => {
            const ea = hiddenMysteryIds(m, e.targets || []);
            const lbl = '📣 ' + safeEventLabel(m, e);
            addName(e.id, lbl);
            return [tokId(e.id, ea), lbl];
        }),
        ...(Array.isArray(m.rules) ? m.rules : []).filter(r => r && r.id).map(r => {
            const ra = r.scope && r.scope.kind === 'profile' ? hiddenMysteryIds(m, r.scope.id) : [];
            const rid = 'rule:' + r.id;
            const lbl = '⚡ ' + redactStorageText(m, r.name || r.id, ra);
            addName(rid, lbl);
            return [tokId(rid, ra), lbl];
        }),
        ...(Array.isArray(m.appCadence) ? m.appCadence : []).filter(c => c && c.id).map(c => {
            const cid = 'cad:' + c.id;
            const lbl = '🔁 ' + redactStorageText(m, c.space || c.id);
            addName(cid, lbl);
            return [tokId(cid), lbl];
        }),
    ];
    const quests = (Array.isArray(m.quests) ? m.quests : [])
        .filter(q => q && q.id)
        .map(q => {
            const qa = arcHiddenMysteryIds(m, q);
            const lbl = safeArcLabel(m, q);
            addName(q.id, lbl);
            return [tokId(q.id, qa), lbl];
        });
    let rawApps = [];
    try {
        if (typeof api.appProfiles === 'function') {
            rawApps = (api.appProfiles() || []).filter(a => a && a.id).map(a => [String(a.id), redactStorageText(m, a.label || a.id)]);
        } else if (typeof api.buildStory === 'function') {
            rawApps = ((api.buildStory() || {}).apps || []).filter(a => a && a.id).map(a => [String(a.id), redactStorageText(m, a.label || a.id)]);
        }
    } catch (_e) { rawApps = []; }
    const apps = rawApps.map(([id, lbl]) => { addName(id, lbl); return [tokId(id), lbl]; });
    const safeDatalistApps = rawApps.filter(([id]) => !hasStorageSpoiler(m, id));
    return { people, conds, networks, automations, quests, apps, safeDatalistApps, names, tokOf: v => tokId(v) };
}

function ovPreviewHtml(m, api, prev, about) {
    if (!prev) return '';
    // Omit `about` for the user-selected viewer so masking never acts as a `linkedTo` oracle.
    const vLabel = safeCharLabel(api, m, prev.viewer || prev.viewerId);
    if (!prev.ok) {
        return `<div class="phx-why-box is-wait" data-pm-ov-result><b>Blocked for ${esc(vLabel || 'viewer')}</b> <small class="phx-dim">(${esc(redactStorageText(m, prev.why || 'blocked', about))})</small></div>`;
    }
    const ef = prev.effects || {};
    const bits = [];
    if (ef.flag) bits.push(`set flag “${redactStorageText(m, ef.flag, about)}”`);
    if (ef.knows) bits.push(`record knows fact${ef.knowsAbout ? ` about ${safeCharLabel(api, m, ef.knowsAbout, { about })}` : ''}`);
    if (ef.beat) bits.push(`queue beat “${redactStorageText(m, ef.beat, about)}”`);
    if (ef.eventId) bits.push(`event ${redactStorageText(m, ef.eventId, about)} (${ef.eventStatus || 'would-trigger'})`);
    return `<div class="phx-why-box ${prev.hookWouldFire ? 'is-ok' : 'is-wait'}" data-pm-ov-result>
      <div class="phx-row"><span class="phx-badge phx-badge-dry">dry run</span><b>${esc(vLabel || 'Viewer')}</b>
        <small>${prev.alreadyViewed ? 'already viewed' : 'first view'} · ${prev.hookWouldFire ? 'hook would fire' : 'hook would not fire'}</small></div>
      ${bits.length ? `<ul class="phx-why-list">${bits.map(b => `<li>• ${esc(b)}</li>`).join('')}</ul>` : '<small class="phx-dim">No hook effects would execute (disabled, empty, or already fired).</small>'}
    </div>`;
}

/** Render the structured visual-narrative photo metadata, trigger, and `onViewed` editor. */
export function photoMetaEditorHtml(it, api, ui = {}) {
    const M = api && api.state && api.state.memory;
    const m = M && M.mem;
    if (!it || !m) return '';
    const meta = readAssetMeta(api, m, it);
    if (!meta) return '';
    const key = it.key || meta.key || '';
    const dk = safeDomKey(key || meta.assetId);
    const pfx = `phx-pm${ui.idSuffix || ''}-${dk}`;
    const combined = Object.assign({}, it, meta);
    const about = [...new Set([...photoAboutIds(m, it), ...photoAboutIds(m, combined)])];
    const isLib = isLibraryItem(it, meta);
    const isSharedIdx = isSharedIndexItem(it, meta);
    const isInbox = !isLib && isSharedIdx;
    const pmTok = getMetaTokens(ui, { reset: true });
    const pmRev = new Map();
    const tokId = (raw, extraAbout = []) => {
        const s = String(raw ?? '');
        if (!s) return '';
        if (pmRev.has(s)) return pmRev.get(s);
        const out = tokenizeValue(pmTok, PM_TOK_PREFIX, s, hasStorageSpoiler(m, s, extraAbout));
        if (out !== s) pmRev.set(s, out);
        return out;
    };
    const tokKey = tokId(key, about);
    const openMap = ui.openMap || null;
    const simple = !!ui.simple;
    const peopleIds = visibleCastIds(api, m);
    const evs = (Array.isArray(m.events) ? m.events : []).filter(e => e && e.id);
    const quests = (Array.isArray(m.quests) ? m.quests : []).filter(q => q && q.id);

    const resolvedOwner = resolveAssetOwner(combined, m);
    const ownerHidden = resolvedOwner
        ? isAssetOwnerHidden(m, combined)
        : (isAssetOwnerHidden(m, combined) || isAssetOwnerHidden(m, it));
    const ownerId = ownerHidden ? '' : resolvedOwner;
    const ownerCurRaw = ownerHidden ? HIDDEN_KEEP : (!ownerId || ownerId === 'shared' ? ownerId : (uidForChar(m, ownerId) || ownerId));
    const ownerCur = ownerCurRaw === HIDDEN_KEEP ? HIDDEN_KEEP : tokId(ownerCurRaw);
    const ownerOpts = [
        ['', '— unassigned —'],
        ['shared', 'Anyone (shared)'],
        ...(ownerHidden ? [[HIDDEN_KEEP, `${HIDDEN_MYSTERY_LABEL} (spoiler-safe)`]] : []),
        ...peopleIds.map(cid => [tokId(uidForChar(m, cid) || cid), safeCharLabel(api, m, cid)]),
    ];

    const titleText = ownerHidden
        ? REDACTED
        : redactStorageText(m, meta.desc || meta.id || meta.file || 'Picture', about);

    const evTokOf = e => tokId(e.id, hiddenMysteryIds(m, e.targets || []));
    const arcTokOf = q => tokId(q.id, arcHiddenMysteryIds(m, q));
    const curEvIds = Array.isArray(meta.eventIds) ? meta.eventIds : (meta.eventId ? [meta.eventId] : []);
    const knownEvSet = new Set(evs.map(e => e.id));
    const extraEvIds = curEvIds.filter(id => id && !knownEvSet.has(id));
    const evChips = (evs.length || extraEvIds.length)
        ? `<div class="phx-chips">${evs.map(e => `<label class="checkbox_label"><input type="checkbox" data-pm-arr="eventIds" value="${esc(evTokOf(e))}" ${curEvIds.includes(e.id) ? 'checked' : ''}>📣 ${esc(safeEventLabel(m, e))}</label>`).join('')}${extraEvIds.map(id => `<label class="checkbox_label"><input type="checkbox" data-pm-arr="eventIds" value="${esc(tokId(id, about))}" checked>${esc(redactStorageText(m, id, about))}</label>`).join('')}</div>`
        : '<small class="phx-dim">No events yet.</small>';

    const selArc = meta.arcId ? quests.find(q => q.id === meta.arcId) : null;
    const arcAbout = selArc ? arcHiddenMysteryIds(m, selArc) : [];
    const hasArcStages = !!(selArc && Array.isArray(selArc.stages) && selArc.stages.length);
    const stageControl = hasArcStages
        ? `<select class="text_pole" data-pm="stage">${opt('', meta.stage == null ? '' : meta.stage, '(any stage)')}${selArc.stages.map((st, idx) => opt(idx, meta.stage == null ? '' : meta.stage, `Stage ${idx + 1}: ${redactStorageText(m, (st && st.name) || `Beat ${idx + 1}`, arcAbout)}`)).join('')}</select>`
        : `<input class="text_pole" type="number" min="0" step="1" data-pm="stage" value="${esc(meta.stage == null ? '' : meta.stage)}" placeholder="(any stage, 0-based)" ${meta.arcId ? '' : 'disabled'}>`;

    const rawTags = (Array.isArray(meta.tags) ? meta.tags : []).join(', ');
    const tagsHid = hasStorageSpoiler(m, rawTags, about);
    const rawNote = String(meta.narrativeNote || '');
    const noteHid = (ownerHidden && !!rawNote.trim()) || hasStorageSpoiler(m, rawNote, about);

    // Advanced group
    const rawVp = String(meta.virtualPath || '');
    const vpHid = hasStorageSpoiler(m, rawVp, about);
    const autoVpText = meta._autoVirtualPath ? redactStorageText(m, meta._autoVirtualPath, about) : '';
    const rawApp = String(meta.appId || '');
    const appHid = hasStorageSpoiler(m, rawApp, about);
    const aliases = Array.isArray(meta.aliases) ? meta.aliases : [];
    const sha = String(meta.sha256 || '');
    const shaShort = sha ? sha.slice(0, 12) : '';
    const isVisibleRef = r => {
        if (!r) return false;
        if (typeof r === 'object') {
            if (r.uid && isHiddenCharRef(m, r.uid)) return false;
            if (r.id && isHiddenCharRef(m, r.id)) return false;
            return !!(r.uid || r.id);
        }
        return !isHiddenCharRef(m, r);
    };
    const advChanged = [
        meta.virtualPathCustom,
        !!rawApp,
        Array.isArray(meta.holders) && meta.holders.some(isVisibleRef),
        Array.isArray(meta.never) && meta.never.some(isVisibleRef),
        isSharedIdx && !!meta.defaultRevealState,
    ].filter(Boolean).length;
    const trigOpts = buildTriggerOpts(api, m, tokId);
    const appListId = `${pfx}-apps`;
    const advBody = `
      <div class="phx-grid2">
        ${fld(`${pfx}-vp`, 'Virtual folder path', `<input class="text_pole" data-pm="virtualPath"${vpHid ? ' data-pm-redacted="1"' : ''} value="${esc(vpHid ? REDACTED : rawVp)}" placeholder="e.g. events/gala/evidence">`,
            `${tip('Layered folder inside the virtual tree and nested ZIP export. Does not move the physical file on disk.')} <button type="button" class="menu_button phx-mini" data-pma="reset-vp">Reset to auto</button>`,
            { after: `<small class="phx-dim">${meta.virtualPathCustom ? 'Custom path' : 'Auto path'}${autoVpText ? ` · auto: ${esc(autoVpText)}` : ''}</small>` })}
        ${fld(`${pfx}-app`, 'Linked app ID', `<input class="text_pole" data-pm="appId"${trigOpts.safeDatalistApps.length ? ` list="${esc(appListId)}"` : ''}${appHid ? ' data-pm-redacted="1"' : ''} value="${esc(appHid ? REDACTED : rawApp)}" placeholder="e.g. x-bounty">`,
            tip('Optional custom app identifier for grouping under Apps in the virtual folder tree.'))}
        ${isSharedIdx ? fld(`${pfx}-defrev`, `Default reveal state (${isInbox ? 'inbox' : 'library'})`, `<select class="text_pole" data-pm="defaultRevealState">${opt('', meta.defaultRevealState || '', 'Auto (none)')}${opt('locked', meta.defaultRevealState, 'Locked')}${opt('held', meta.defaultRevealState, 'Held')}</select>`,
            tip('Starting reveal state for chats that have not set their own per-chat reveal state on this shared-index picture.')) : ''}
      </div>
      ${trigOpts.safeDatalistApps.length ? `<datalist id="${esc(appListId)}">${trigOpts.safeDatalistApps.map(([id, lbl]) => `<option value="${esc(id)}">${esc(lbl)}</option>`).join('')}</datalist>` : ''}
      <div class="phx-fld"><div class="phx-fld-head"><span>Holders <small>(per-chat)</small></span> ${tip('Characters who already hold a copy of this photo in this chat.')}</div>${charChipsHtml(api, m, 'holders', meta.holders, { isLibrary: isLib, tokId })}</div>
      <div class="phx-fld"><div class="phx-fld-head"><span>Never show to <small>(per-chat)</small></span> ${tip('Characters blocked from receiving or viewing this photo in this chat.')}</div>${charChipsHtml(api, m, 'never', meta.never, { isLibrary: isLib, tokId })}</div>
      <div class="phx-grid2">
        <div><small class="phx-dim">Aliases (read-only)</small><div class="phx-pmeta-badges">${aliases.length ? aliases.map(a => `<code class="phx-break">${esc(redactStorageText(m, a, about))}</code>`).join('') : '<small class="phx-dim">none</small>'}</div></div>
        <div><small class="phx-dim">Fingerprint &amp; size</small><div>${shaShort ? `<code title="${esc(sha)}">${esc(shaShort)}…</code>` : '<small class="phx-dim">not hashed yet</small>'}${meta.bytes ? ` · <small>${esc(fmtBytes(meta.bytes))} (${esc(meta.bytes)} B)</small>` : ''}</div></div>
      </div>`;

    // Trigger conditions group
    const triggers = Array.isArray(meta.triggers) ? meta.triggers : [];
    const effAction = TRIGGER_ACTIONS.includes(meta.triggerAction) ? meta.triggerAction : 'unlock';
    const trigOnce = meta.triggerOnce !== false;
    const isFired = !!meta.triggerFired;
    const delayedUntil = (meta.triggerDelayedUntil != null && meta.triggerDelayedUntil !== '' && Number.isFinite(Number(meta.triggerDelayedUntil)))
        ? Number(meta.triggerDelayedUntil)
        : null;
    const isDelayed = delayedUntil !== null;
    const isArmed = triggers.length > 0 && !(trigOnce && isFired);
    const trigCount = Number(meta.triggerCount) || 0;
    const atTrigCap = triggers.length >= MAX_PHOTO_TRIGGERS;
    const trigStatusBadge = !triggers.length
        ? '<span class="phx-badge phx-badge-est">not armed</span>'
        : isArmed
            ? '<span class="phx-badge phx-badge-app">⚡ armed</span>'
            : '<span class="phx-badge phx-badge-act">✓ fired</span>';
    const trigRows = triggers.map((t, i) => {
        if (!t || typeof t !== 'object' || Array.isArray(t)) return '';
        const tLabel = (t.type && hasOwn(TRIG_LABEL, t.type)) ? TRIG_LABEL[t.type] : String(t.type || 'trigger');
        const tRefs = [
            ['rel', 'knows', 'network'].includes(t.type) ? t.a : '',
            ['rel', 'knows'].includes(t.type) ? t.b : '',
            t.type === 'phone' ? t.who : '',
            t.type === 'phone' ? t.to : '',
            t.type === 'phone' ? t.target : '',
            ...(['present', 'absent'].includes(t.type) && Array.isArray(t.ids) ? t.ids : []),
        ].filter(Boolean).map(r => resolveCharRef(m, r) || r);
        const tAbout = [...new Set([...about, ...hiddenMysteryIds(m, tRefs)])];
        const dispT = maskPhoneTriggerForDisplay(m, t, {
            isHiddenChar: id => isHiddenCharRef(m, id),
            hiddenCharLabel: HIDDEN_MYSTERY_LABEL,
            redactedText: REDACTED,
        });
        let sum = '';
        try {
            sum = triggerText(dispT, id => {
                if (isHiddenCharRef(m, id) || isHiddenPhoneChar(m, id)) return HIDDEN_MYSTERY_LABEL;
                if (id && !BAD_KEYS.has(id) && hasOwn(trigOpts.names, id)) return trigOpts.names[id];
                return safeCharLabel(api, m, id);
            });
        } catch (_e) { sum = tLabel; }
        return `<div class="phx-trow" data-ptg-row="${i}">
          <span class="phx-tlab">${esc(tLabel)}</span>
          <button type="button" class="menu_button phx-mini" data-ptg-del="${i}" title="Remove trigger" aria-label="Remove trigger">✕</button>
          <span class="phx-tf">${triggerFieldHtml(t, i, m, tAbout, trigOpts)}</span>
          <small class="phx-dim phx-tsum">${esc(redactStorageText(m, sum, tAbout))}</small>
        </div>`;
    }).join('');
    const mediaLoadErr = !!(api && api.state && api.state.media && api.state.media.loadError);
    const isOtherCircuit = !!(it && it.circuit === 'other');
    const sugDis = mediaLoadErr || isOtherCircuit;
    const sugTitle = mediaLoadErr
        ? 'Media index failed to load; repair or reload before suggesting triggers'
        : isOtherCircuit
            ? 'Pictures from another chat cannot have triggers suggested here'
            : 'Propose narrative triggers, links, and onViewed hook for this photo';
    const trigBody = `
      <div class="phx-row">
        ${trigStatusBadge}
        ${isDelayed ? `<span class="phx-badge phx-badge-warn" data-pm-delayed>⏳ delayed until turn ${esc(delayedUntil)}</span>` : ''}
        <small class="phx-dim">Fired ${esc(trigCount)}×${meta.triggerFiredAt ? ` · last ${esc(fmtTime(meta.triggerFiredAt))}` : ''}</small>
        ${(isFired || isDelayed) ? '<button type="button" class="menu_button phx-mini" data-pma="rearm">↺ Re-arm</button>' : ''}
        <button type="button" class="menu_button phx-mini" data-pma="suggest-triggers" ${sugDis ? 'disabled ' : ''}title="${esc(sugTitle)}">✨ Suggest triggers</button>
      </div>
      <div class="phx-grid2">
        ${fld(`${pfx}-tmatch`, 'Match mode', `<select class="text_pole" data-pm="triggerMatch">${opt('all', meta.triggerMatch || 'all', 'ALL conditions hold')}${opt('any', meta.triggerMatch, 'ANY condition holds')}</select>`)}
        ${fld(`${pfx}-tact`, 'When triggered', `<select class="text_pole" data-pm="triggerAction">${TRIGGER_ACTIONS.map(a => opt(a, effAction, ACTION_LABELS[a] || a)).join('')}</select>`,
            tip('Zero AI tokens except Fire linked event, which runs the chosen event’s normal flow.'))}
        ${effAction === 'fire-event' ? fld(`${pfx}-tev`, 'Event to fire', `<select class="text_pole" data-pm="triggerEventId">${opt('', meta.triggerEventId ? tokId(meta.triggerEventId) : '', '(pick an event)')}${evs.map(e => opt(evTokOf(e), meta.triggerEventId ? tokId(meta.triggerEventId) : '', '📣 ' + safeEventLabel(m, e))).join('')}</select>`) : ''}
      </div>
      ${effAction === 'deliver-to-roll' ? `<div class="phx-fld"><div class="phx-fld-head"><span>Deliver to <small>(blank = owner or active POV)</small></span> ${tip('Characters in the Never list are always skipped.')}</div>${charChipsHtml(api, m, 'triggerTargets', meta.triggerTargets, { isLibrary: isLib, tokId })}</div>` : ''}
      ${chk(`<input type="checkbox" data-pm="triggerOnce" ${trigOnce ? 'checked' : ''}>`, 'Fire once per chat', tip('Turn off to allow re-firing on later turns (at most once per turn automatically).'))}
      <div class="phx-trig">
        ${trigRows || '<small class="phx-dim">No trigger conditions yet. Add one below to arm this photo.</small>'}
        <select class="text_pole" data-ptg-add aria-label="Add a trigger condition" ${atTrigCap ? `disabled title="Maximum ${MAX_PHOTO_TRIGGERS} triggers per photo"` : ''}><option value="">${atTrigCap ? `Max ${MAX_PHOTO_TRIGGERS} triggers reached` : '＋ Add a trigger…'}</option>${TRIGGER_TYPES.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>
      </div>`;

    // onViewed hook group
    const ov = Object.assign({ enabled: false, flag: '', knows: '', knowsAbout: '', eventId: '', beat: '', once: true, onceGlobal: false }, meta.onViewed || {});
    const ovHasEffect = !!(ov.flag || ov.knows || ov.eventId || ov.beat);
    const ovActive = !!(ov.enabled && ovHasEffect);
    const ovAboutHid = !!(ov.knowsAbout && isHiddenCharRef(m, ov.knowsAbout));
    const ovFlagHid = (ownerHidden && !!String(ov.flag || '').trim()) || hasStorageSpoiler(m, ov.flag, about);
    const ovKnowsHid = ((ownerHidden || ovAboutHid) && !!String(ov.knows || '').trim()) || hasStorageSpoiler(m, ov.knows, about);
    const ovBeatHid = (ownerHidden && !!String(ov.beat || '').trim()) || hasStorageSpoiler(m, ov.beat, about);
    const ovAboutCur = ovAboutHid ? HIDDEN_KEEP : (ov.knowsAbout ? tokId(resolveCharRef(m, ov.knowsAbout) || ov.knowsAbout) : '');
    const ovEvCur = ov.eventId ? tokId(ov.eventId) : '';
    const viewedEntries = meta.viewedBy && typeof meta.viewedBy === 'object'
        ? Object.entries(meta.viewedBy).filter(([k]) => k && !BAD_KEYS.has(k))
        : [];
    const defaultViewer = (ui.ovViewer && peopleIds.includes(ui.ovViewer))
        ? ui.ovViewer
        : (m.currentPov && peopleIds.includes(m.currentPov) ? m.currentPov : (peopleIds[0] || ''));
    const ovPrev = ui.ovPreview && ui.ovPreview.key === key ? ui.ovPreview.result : null;
    const ovBody = `
      <div class="phx-row">
        ${chk(`<input type="checkbox" data-pm-ov="enabled" ${ov.enabled ? 'checked' : ''}>`, 'Enable onViewed hook', tip('Runs when an allowed character opens this photo on their phone.'))}
        ${chk(`<input type="checkbox" data-pm-ov="once" ${ov.once !== false ? 'checked' : ''}>`, 'Once per viewer')}
        ${chk(`<input type="checkbox" data-pm-ov="onceGlobal" ${ov.onceGlobal ? 'checked' : ''}>`, 'Once globally', tip('Fires only for the very first character who views this photo in this chat.'))}
      </div>
      <div class="phx-grid2">
        ${fld(`${pfx}-ovflag`, 'Set story flag', `<input class="text_pole" data-pm-ov="flag"${ovFlagHid ? ' data-pm-redacted="1"' : ''} value="${esc(ovFlagHid ? REDACTED : ov.flag)}" placeholder="e.g. saw_torn_ticket">`)}
        ${fld(`${pfx}-ovev`, 'Trigger event', `<select class="text_pole" data-pm-ov="eventId">${opt('', ovEvCur, '(none)')}${evs.map(e => opt(evTokOf(e), ovEvCur, '📣 ' + safeEventLabel(m, e))).join('')}</select>`)}
        ${fld(`${pfx}-ovabout`, 'Fact is about <small>(optional)</small>', `<select class="text_pole" data-pm-ov="knowsAbout">${opt('', ovAboutCur, '(general / nobody specific)')}${ovAboutHid ? opt(HIDDEN_KEEP, ovAboutCur, HIDDEN_MYSTERY_LABEL) : ''}${peopleIds.map(cid => opt(tokId(cid), ovAboutCur, safeCharLabel(api, m, cid))).join('')}</select>`)}
        ${fld(`${pfx}-ovbeat`, 'Story Queue beat <small>(optional)</small>', `<input class="text_pole" data-pm-ov="beat"${ovBeatHid ? ' data-pm-redacted="1"' : ''} value="${esc(ovBeatHid ? REDACTED : ov.beat)}" placeholder="e.g. Noticed the torn gala ticket stub">`)}
      </div>
      ${fld(`${pfx}-ovknows`, 'Record “knows” fact <small>(optional)</small>', `<textarea class="text_pole" rows="2" data-pm-ov="knows"${ovKnowsHid ? ' data-pm-redacted="1"' : ''} placeholder="What the viewer learns upon opening this photo">${esc(ovKnowsHid ? REDACTED : ov.knows)}</textarea>`)}
      <div><small class="phx-dim">Viewed by (this chat):</small>
        <div class="phx-pmeta-badges">${viewedEntries.length ? viewedEntries.map(([vk, info]) => {
            const lbl = safeCharLabel(api, m, vk, { about });
            const when = info && typeof info === 'object'
                ? [info.day != null ? `Day ${info.day}` : '', info.turn != null ? `turn ${info.turn}` : ''].filter(Boolean).join(', ')
                : '';
            return `<span class="phx-badge phx-badge-est">${esc(lbl)}${when ? ` · ${esc(when)}` : ''}</span>`;
        }).join('') : '<small class="phx-dim">Nobody yet.</small>'}</div>
      </div>
      <div class="phx-row">
        <select class="text_pole" data-pm-viewer aria-label="Preview viewer" style="max-width:200px" ${peopleIds.length ? '' : 'disabled'}>${peopleIds.length ? peopleIds.map(cid => opt(tokId(cid), tokId(defaultViewer), safeCharLabel(api, m, cid))).join('') : '<option value="">(no viewers)</option>'}</select>
        <button type="button" class="menu_button phx-mini" data-pma="ov-preview" ${peopleIds.length ? '' : 'disabled'}>🧪 Preview onViewed (dry run)</button>
      </div>
      ${ovPreviewHtml(m, api, ovPrev, about)}`;

    const arcCur = meta.arcId ? tokId(meta.arcId) : '';
    const revAfter = isLib
        ? '<small class="phx-dim">Library item: stored per-chat only; other chats are unaffected.</small>'
        : isInbox
            ? '<small class="phx-dim">Inbox item (shared index): stored per-chat only; other chats are unaffected.</small>'
            : '<small class="phx-dim">Saved for this chat (library and inbox items stay per-chat).</small>';
    const stageAfter = !hasArcStages && meta.arcId
        ? '<small class="phx-dim">0-based index (0 = Stage 1, matches <code>arc-id@0</code>).</small>'
        : '';
    return `<section class="phx-sec phx-pmeta" data-pm-key="${esc(tokKey)}" data-scroll-key="pic-meta">
      <div class="phx-pmeta-head">
        <img class="phx-pmeta-thumb" src="${esc(imgSrc(it.url || meta.url))}" alt="" loading="lazy" data-dim-err="1">
        <div style="flex:1;min-width:0">
          <div class="phx-row">
            <b class="phx-break">${esc(titleText)}</b>
            <span class="phx-badge phx-badge-est" data-pm-assetid title="Immutable asset ID">${meta.assetId ? esc(meta.assetId) : 'no assetId yet'}</span>
            <span class="phx-badge ${isSharedIdx ? 'phx-badge-app' : 'phx-badge-est'}">${esc(isLib ? 'library' : (meta.circuit || meta.scope || 'chat'))}</span>
            ${meta.ownerUid && !ownerHidden && !hasStorageSpoiler(m, meta.ownerUid) ? `<small class="phx-dim" title="Permanent owner UID"><code>${esc(meta.ownerUid)}</code></small>` : ''}
          </div>
          <small class="phx-dim phx-break">${esc(vpHid ? REDACTED : rawVp)}${meta.offeredToAi ? ' · offered to AI' : ''}</small>
        </div>
        <button type="button" class="menu_button phx-mini" data-pma="close">✕ Close</button>
      </div>
      <div class="phx-grid2">
        ${fld(`${pfx}-bucket`, 'Bucket', `<select class="text_pole" data-pm="bucket">${ASSET_BUCKETS.map(b => opt(b, meta.bucket, BUCKET_LABELS[b] || b)).join('')}</select>`,
            tip('Canonical top-level storage bucket for self-sorting filenames and virtual folders.'))}
        ${fld(`${pfx}-share`, 'Share level', `<select class="text_pole" data-pm="share">${SHARE_VALUES.map(v => opt(v, meta.share, SHARE_LABELS[v] || v)).join('')}</select>`)}
        ${fld(`${pfx}-rev`, 'Reveal state <small>(per-chat)</small>', `<select class="text_pole" data-pm="revealState">${REVEAL_STATES.map(v => opt(v, meta.revealState, REVEAL_LABELS[v] || v)).join('')}</select>`,
            tip('Per-chat visibility gate. Library and inbox items always store reveal state, holders, and never-list per chat only.'),
            { after: revAfter })}
        ${fld(`${pfx}-owner`, 'Owner <small>(UID-backed)</small>', `<select class="text_pole" data-pm="owner">${ownerOpts.map(([v, l]) => opt(v, ownerCur, l)).join('')}</select>`,
            tip('Linked to the character’s permanent UID so renaming or rekeying never breaks ownership.'))}
        ${fld(`${pfx}-arc`, 'Plot arc', `<select class="text_pole" data-pm="arcId">${opt('', arcCur, '(none)')}${quests.map(q => opt(arcTokOf(q), arcCur, '🧩 ' + safeArcLabel(m, q))).join('')}</select>`)}
        ${fld(`${pfx}-stage`, 'Arc stage', stageControl,
            tip('Displayed 1-based (Stage 1, Stage 2…); stored 0-based (0 = Stage 1) to match arc-id@stage drop-in filenames.'),
            { after: stageAfter })}
      </div>
      <div class="phx-fld"><div class="phx-fld-head"><span>Subjects <small>(characters in this photo)</small></span> ${tip('Multi-character tags stored by permanent UID. Hidden spoiler-safe mysteries are omitted from this picker and preserved if already set.')}</div>${charChipsHtml(api, m, 'subjects', meta.subjects, { useUid: true, isLibrary: isLib, tokId })}</div>
      <div class="phx-fld"><div class="phx-fld-head"><span>Linked events</span></div>${evChips}</div>
      ${fld(`${pfx}-tags`, 'Tags <small>(comma-separated)</small>', `<input class="text_pole" data-pm="tags"${tagsHid ? ' data-pm-redacted="1"' : ''} value="${esc(tagsHid ? REDACTED : rawTags)}" placeholder="e.g. evidence, gala, night">`)}
      ${fld(`${pfx}-note`, 'Author / AI clue note <small>— hidden from custom apps &amp; unallowed viewers</small>', `<textarea class="text_pole" rows="2" data-pm="narrativeNote"${noteHid ? ' data-pm-redacted="1"' : ''} placeholder="What clue or detail matters to the author or phone AI">${esc(noteHid ? REDACTED : rawNote)}</textarea>`,
          tip('Never returned to custom apps or unallowed viewers. Kept out of Studio Quick Search.'))}
      ${advGroup(`pm-trig-${dk}`, '⚡ Trigger conditions', trigBody, { changed: triggers.length, openMap, simple: false, hint: !triggers.length ? 'none' : (isDelayed ? `delayed (turn ${delayedUntil})` : (isArmed ? 'armed' : 'fired')) })}
      ${advGroup(`pm-ov-${dk}`, '👁 onViewed hook', ovBody, { changed: ovActive ? 1 : 0, openMap, simple: false, hint: ovActive ? 'active' : (ov.enabled ? 'enabled (no effect yet)' : 'off') })}
      ${advGroup(`pm-adv-${dk}`, '⚙ Advanced metadata & access', advBody, { changed: advChanged, openMap, simple })}
    </section>`;
}

function refreshBadges(api, ui) {
    if (api && typeof api.updateBadge === 'function') { try { api.updateBadge(); } catch (_e) { /* ignore */ } }
    if (ui && typeof ui.refreshBadges === 'function') { try { ui.refreshBadges(); } catch (_e) { /* ignore */ } }
}

/** Serialize per-asset metadata mutations so rapid edits always read the latest saved metadata. */
function enqueueMeta(api, ui, key, task) {
    const scope = (api && api.state && api.state.memory && api.state.memory.mem) || ui;
    if (!scope || typeof scope !== 'object') return Promise.resolve().then(task);
    let byKey = _metaQueues.get(scope);
    if (!byKey) { byKey = new Map(); _metaQueues.set(scope, byKey); }
    const prev = byKey.get(key) || Promise.resolve();
    const run = prev.then(task, task);
    const tail = run.then(() => {}, () => {});
    byKey.set(key, tail);
    tail.then(() => { if (byKey.get(key) === tail) byKey.delete(key); });
    return run;
}

function trigNumFallback(tr, tf) {
    if (!tr) return '';
    if (tr.type === 'temp' && tf === 'deg') {
        const hasDeg = tr.deg != null && tr.deg !== '';
        return hasDeg ? tr.deg : (tr.f ?? '');
    }
    return tr[tf] ?? '';
}

async function commitPatch(api, ui, key, patch, { it = null, el = null, alive, after, redraw = true } = {}) {
    if (!alive() || typeof api.saveAssetMeta !== 'function') return false;
    const m = api.state && api.state.memory && api.state.memory.mem;
    const ref = saveRefFor(api, it || findMediaItem(api, key), key);
    if (!ref) {
        if (typeof toastr !== 'undefined') toastr.warning('Could not uniquely resolve this picture to save metadata.', 'Phone Sim', { escapeHtml: true });
        return false;
    }
    if (el) el.disabled = true;
    let redrew = false;
    try {
        const res = await api.saveAssetMeta(ref, patch);
        if (!alive()) return false;
        if (!res || (res.key && key && res.key !== key)) {
            if (typeof toastr !== 'undefined') toastr.warning('Could not save picture metadata.', 'Phone Sim', { escapeHtml: true });
            return false;
        }
        refreshBadges(api, ui);
        if (redraw && typeof after === 'function') { redrew = true; after(); }
        return true;
    } catch (e) {
        if (alive() && typeof toastr !== 'undefined') {
            toastr.error(redactStorageText(m, (e && e.message) || e), 'Phone Sim', { escapeHtml: true });
        }
        return false;
    } finally {
        if (el && !redrew) el.disabled = false;
    }
}

/** Handle `change` events inside `.phx-pmeta`. Returns true when consumed. */
export async function handlePhotoMetaChange(ev, api, ui, { alive, after }) {
    const t = ev && ev.target;
    if (!t || !t.dataset || typeof t.closest !== 'function') return false;
    const box = t.closest('[data-pm-key]');
    if (!box) return false;
    const tokMap = getMetaTokens(ui);
    const untok = v => resolveToken(tokMap, PM_TOK_PREFIX, v);
    const key = untok(box.dataset.pmKey);
    if (!key || BAD_KEYS.has(key) || !alive()) return true;

    const rawVal = t.value;
    const checked = !!t.checked;
    const inputType = t.type;
    const wasRedacted = t.dataset.pmRedacted === '1';
    const badNum = inputType === 'number' ? isBadNumber(t) : false;
    const badNumBlank = inputType === 'number' ? isBadNumber(t, { allowBlank: true }) : false;
    const dsPm = t.dataset.pm;
    const dsPmArr = t.dataset.pmArr;
    const dsCid = t.dataset.cid;
    const dsPmOv = t.dataset.pmOv;
    const dsPtgAdd = t.dataset.ptgAdd;
    const dsPtgI = t.dataset.ptgI;
    const dsPtgArr = t.dataset.ptgArr;
    const dsPtgF = t.dataset.ptgF;

    if (t.dataset.pmViewer !== undefined) {
        const v = untok(rawVal);
        if (v !== null && !BAD_KEYS.has(v)) ui.ovViewer = v;
        return true;
    }

    if (wasRedacted && String(rawVal ?? '').trim() === REDACTED) {
        return true;
    }

    // Resolve any tokenized option values synchronously before queueing across redraws.
    const isTokenizedPm = dsPm === 'owner' || dsPm === 'arcId' || dsPm === 'triggerEventId';
    const resolvedPmVal = isTokenizedPm && rawVal !== HIDDEN_KEEP ? untok(rawVal) : rawVal;
    const resolvedArrVal = dsPmArr ? untok(String(rawVal || '').trim()) : null;
    const resolvedArrCid = dsPmArr && dsCid ? untok(String(dsCid).trim()) : '';
    const resolvedOvVal = (dsPmOv === 'eventId' || (dsPmOv === 'knowsAbout' && rawVal !== HIDDEN_KEEP)) ? untok(rawVal) : rawVal;
    const resolvedPtgArrVal = (dsPtgArr === 'ids' || dsPtgArr === 'conds') ? untok(String(rawVal || '').trim()) : String(rawVal || '').trim();
    const isTokPtgF = dsPtgF && ['a', 'b', 'who', 'from', 'to', 'net', 'id', 'quest', 'app'].includes(dsPtgF);
    const resolvedPtgFVal = (isTokPtgF && rawVal !== HIDDEN_KEEP) ? untok(rawVal) : rawVal;

    const recognized = !!(dsPm || dsPmArr || dsPmOv || dsPtgAdd !== undefined || (dsPtgI !== undefined && (dsPtgArr || dsPtgF)));
    if (!recognized) return false;

    const lockSiblings = (selector) => {
        const els = selector && typeof box.querySelectorAll === 'function' ? Array.from(box.querySelectorAll(selector)) : [];
        const locked = els.filter(x => x !== t && !x.disabled);
        for (const x of locked) x.disabled = true;
        return () => { for (const x of locked) x.disabled = false; };
    };
    const unlock = dsPmArr && PM_ARR_FIELDS.has(dsPmArr) ? lockSiblings(`[data-pm-arr="${dsPmArr}"]`) : () => {};
    const wasDisabled = !!t.disabled;
    t.disabled = true;
    try {
        await enqueueMeta(api, ui, key, async () => {
            if (!alive()) return;
            const m = api.state.memory.mem;
            const it = findMediaItem(api, key);
            const meta = readAssetMeta(api, m, it);
            if (!meta) return;
            const combined = Object.assign({}, it, meta);
            const isLib = isLibraryItem(it, meta);
            const about = [...new Set([...photoAboutIds(m, it), ...photoAboutIds(m, combined)])];
            const ownerHidden = resolveAssetOwner(combined, m)
                ? isAssetOwnerHidden(m, combined)
                : (isAssetOwnerHidden(m, combined) || isAssetOwnerHidden(m, it));

            // Scalar metadata fields
            if (dsPm) {
                if (!PM_FIELDS.has(dsPm) || resolvedPmVal === null) return;
                let patch = null;
                let redraw = true;
                if (dsPm === 'owner') {
                    if (rawVal === HIDDEN_KEEP) return;
                    if (!resolvedPmVal || resolvedPmVal === 'shared') patch = { owner: resolvedPmVal, ownerUid: '' };
                    else {
                        const cid = resolveCharRef(m, resolvedPmVal, { requireCast: true }) || resolvedPmVal;
                        if (BAD_KEYS.has(cid)) return;
                        patch = { owner: cid, ownerUid: uidForChar(m, cid) || '' };
                    }
                } else if (dsPm === 'arcId') {
                    const arcId = String(resolvedPmVal || '').trim();
                    const q = arcId && Array.isArray(m.quests) ? m.quests.find(x => x && x.id === arcId) : null;
                    const keepStage = q && Array.isArray(q.stages) && meta.stage != null && meta.stage < q.stages.length;
                    patch = { arcId, stage: arcId && keepStage ? meta.stage : null };
                } else if (dsPm === 'stage') {
                    if (inputType === 'number' && badNumBlank) {
                        t.value = meta.stage == null ? '' : String(meta.stage);
                        return;
                    }
                    const raw = String(rawVal ?? '').trim();
                    patch = { stage: raw === '' ? null : Math.max(0, Math.floor(Number(raw))) };
                } else if (dsPm === 'tags') {
                    const tags = String(rawVal || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 24);
                    patch = { tags };
                    redraw = hasStorageSpoiler(m, tags.join(', '), about);
                } else if (dsPm === 'narrativeNote') {
                    const note = String(rawVal || '');
                    patch = { narrativeNote: note };
                    redraw = (ownerHidden && !!note.trim()) || hasStorageSpoiler(m, note, about);
                } else if (dsPm === 'triggerOnce') {
                    patch = { triggerOnce: checked };
                } else if (dsPm === 'virtualPath' || dsPm === 'appId') {
                    patch = { [dsPm]: String(rawVal || '').trim() };
                } else {
                    patch = { [dsPm]: resolvedPmVal };
                }
                if (await commitPatch(api, ui, key, patch, { it, el: t, alive, after, redraw }) && !redraw) {
                    delete t.dataset.pmRedacted;
                }
                return;
            }

            // Array chip fields (preserving hidden-mystery and untouched entries)
            if (dsPmArr) {
                if (!PM_ARR_FIELDS.has(dsPmArr) || resolvedArrVal === null || resolvedArrCid === null) return;
                const val = String(resolvedArrVal || '').trim();
                if (!val || BAD_KEYS.has(val)) return;
                let next = [];
                if (dsPmArr === 'eventIds') {
                    const cur = Array.isArray(meta.eventIds) ? meta.eventIds.slice() : [];
                    next = cur.filter(x => x !== val);
                    if (checked) next.push(val);
                } else {
                    const cid = String(resolvedArrCid || resolveCharRef(m, val) || val).trim();
                    if (!cid || BAD_KEYS.has(cid)) return;
                    const uid = uidForChar(m, cid);
                    const cur = Array.isArray(meta[dsPmArr]) ? meta[dsPmArr].slice() : [];
                    next = cur.filter(r => !refMatchesChar(m, r, cid, uid, { isLibrary: isLib }));
                    if (checked) {
                        if (dsPmArr === 'holders') next.push(Object.assign({ id: cid }, uid ? { uid } : {}));
                        else if (dsPmArr === 'subjects') next.push(uid || cid);
                        else next.push(cid);
                    }
                }
                await commitPatch(api, ui, key, { [dsPmArr]: next }, { it, el: t, alive, after, redraw: true });
                return;
            }

            // onViewed fields (always redraw so active badge/hint and spoiler redaction stay fresh)
            if (dsPmOv) {
                if (!OV_FIELDS.has(dsPmOv) || resolvedOvVal === null) return;
                if (dsPmOv === 'knowsAbout' && rawVal === HIDDEN_KEEP) return;
                const cur = Object.assign({ enabled: false, flag: '', knows: '', knowsAbout: '', eventId: '', beat: '', once: true, onceGlobal: false }, meta.onViewed || {});
                if (dsPmOv === 'enabled' || dsPmOv === 'once' || dsPmOv === 'onceGlobal') cur[dsPmOv] = checked;
                else {
                    const v = String(resolvedOvVal || '').trim();
                    if ((dsPmOv === 'flag' || dsPmOv === 'knowsAbout') && BAD_KEYS.has(v)) return;
                    cur[dsPmOv] = v;
                }
                await commitPatch(api, ui, key, { onViewed: cur }, { it, el: t, alive, after, redraw: true });
                return;
            }

            // Trigger add / edit
            if (dsPtgAdd !== undefined) {
                const type = String(rawVal || '').trim();
                if (!TRIG_TYPES_SET.has(type)) return;
                const list = JSON.parse(JSON.stringify(Array.isArray(meta.triggers) ? meta.triggers : []));
                if (list.length >= MAX_PHOTO_TRIGGERS) { t.value = ''; return; }
                list.push(newTrigger(type));
                const patch = { triggers: list };
                if (!meta.triggerAction) patch.triggerAction = 'unlock';
                await commitPatch(api, ui, key, patch, { it, el: t, alive, after, redraw: true });
                return;
            }
            if (dsPtgI !== undefined) {
                const idx = Number(dsPtgI);
                const list = JSON.parse(JSON.stringify(Array.isArray(meta.triggers) ? meta.triggers : []));
                if (!Number.isInteger(idx) || idx < 0 || idx >= list.length) return;
                const tr = list[idx];
                if (!tr || typeof tr !== 'object' || Array.isArray(tr)) return;
                if (dsPtgArr) {
                    if (!TRIG_ARR_FIELDS.has(dsPtgArr) || resolvedPtgArrVal === null) return;
                    const val = resolvedPtgArrVal;
                    if (!val || BAD_KEYS.has(val)) return;
                    const cur = Array.isArray(tr[dsPtgArr]) ? tr[dsPtgArr].slice() : [];
                    if (dsPtgArr === 'ids') {
                        const uid = uidForChar(m, val);
                        const next = cur.filter(r => !refMatchesChar(m, r, val, uid, { isLibrary: isLib }));
                        if (checked) next.push(val);
                        tr[dsPtgArr] = next;
                    } else {
                        const set = new Set(cur);
                        if (checked) set.add(val); else set.delete(val);
                        tr[dsPtgArr] = [...set];
                    }
                    await commitPatch(api, ui, key, { triggers: list }, { it, el: t, alive, after, redraw: true });
                    return;
                }
                if (dsPtgF) {
                    const tf = dsPtgF;
                    if (!TRIG_FIELDS.has(tf)) return;
                    const isPersonField = tf === 'a' || tf === 'b' || tf === 'who' || (tf === 'to' && tr.type === 'phone' && tr.what !== 'dial');
                    if (rawVal === HIDDEN_KEEP && isPersonField) return;
                    const useResolved = isPersonField || ['net', 'id', 'quest', 'app'].includes(tf) || (tr.type === 'weatherChange' && (tf === 'from' || tf === 'to'));
                    const nextVal = useResolved ? resolvedPtgFVal : rawVal;
                    if (useResolved && nextVal === null) return;
                    if (inputType === 'number') {
                        if (badNum) {
                            t.value = String(trigNumFallback(tr, tf));
                            return;
                        }
                        const num = Number(rawVal);
                        if (tr.type === 'temp' && tf === 'deg') {
                            const hadDeg = tr.deg != null && tr.deg !== '';
                            if (!hadDeg && tr.f != null && !tr.unit) tr.unit = 'F';
                            tr.deg = num;
                            delete tr.f;
                        } else {
                            tr[tf] = num;
                        }
                    } else if (inputType === 'checkbox') {
                        tr[tf] = checked;
                    } else if (tf === 'flag') {
                        const trimmed = String(nextVal || '').trim();
                        if (BAD_KEYS.has(trimmed)) return;
                        tr.flag = trimmed;
                    } else if (tr.type === 'temp' && tf === 'unit') {
                        const hadDeg = tr.deg != null && tr.deg !== '';
                        if (!hadDeg && tr.f != null && tr.f !== '' && Number.isFinite(Number(tr.f))) {
                            tr.deg = Number(tr.f);
                            delete tr.f;
                        }
                        tr.unit = nextVal === 'F' ? 'F' : 'C';
                    } else if (tr.type === 'rel' && tf === 'field') {
                        const prevField = tr.field;
                        tr.field = nextVal;
                        if (nextVal === 'type') {
                            if (tr.op !== 'is' && tr.op !== 'changes') tr.op = 'is';
                            if (prevField !== 'type' || typeof tr.value === 'number') tr.value = '';
                        } else {
                            if (!['above', 'below', 'crosses', 'changes'].includes(tr.op)) tr.op = 'above';
                            if (prevField === 'type' || tr.value === '' || tr.value == null || !Number.isFinite(Number(tr.value))) tr.value = 0;
                            else tr.value = Number(tr.value);
                        }
                    } else if (tr.type === 'phone' && tf === 'what') {
                        tr.what = nextVal;
                        if (nextVal !== 'text' && nextVal !== 'call') tr.to = '';
                        if (nextVal !== 'app' && nextVal !== 'post') tr.app = '';
                        if (nextVal !== 'dial') { delete tr.number; delete tr.hotlineId; }
                        if (nextVal !== 'job') delete tr.status;
                        if (nextVal !== 'photo') delete tr.op;
                        if (!ALL_PHONE_TARGET_ACTS.has(nextVal)) delete tr.target;
                    } else if (tr.type === 'phone' && tf === 'status') {
                        const sv = String(nextVal || '');
                        if (sv && !JOB_STATUSES.includes(sv)) {
                            t.value = (tr.status && JOB_STATUSES.includes(tr.status)) ? tr.status : '';
                            return;
                        }
                        if (sv) tr.status = sv; else delete tr.status;
                    } else if (tr.type === 'phone' && tf === 'op') {
                        const ov = String(nextVal || '');
                        if (ov && !PHOTO_OPS.includes(ov)) {
                            t.value = (tr.op && PHOTO_OPS.includes(tr.op)) ? tr.op : '';
                            return;
                        }
                        if (ov) tr.op = ov; else delete tr.op;
                    } else if (tr.type === 'phone' && (tf === 'number' || tf === 'target' || tf === 'hotlineId' || (tf === 'to' && (tr.what === 'dial' || tr.what === 'snoop')))) {
                        const max = tf === 'number' ? PHONE_NUMBER_MAX : tf === 'hotlineId' ? PHONE_HOTLINE_ID_MAX : PHONE_TARGET_MAX;
                        const rawTrim = String(nextVal || '').trim();
                        const trimmed = rawTrim.slice(0, max);
                        if (tf !== 'number' && trimmed && (!isSafeKey(rawTrim, Math.max(max, rawTrim.length)) || !isSafeKey(trimmed, max))) {
                            const prev = String(tr[tf] || '');
                            const prevHid = wasRedacted || !!(prev && (isHiddenCharRef(m, prev) || isHiddenPhoneChar(m, prev) || isHiddenHotlineRef(m, prev) || isHiddenPhoneItemRef(m, prev) || hasStorageSpoiler(m, prev, about)));
                            t.value = prevHid ? REDACTED : prev;
                            return;
                        }
                        if (tf === 'to') tr.to = trimmed;
                        else if (trimmed) tr[tf] = trimmed;
                        else delete tr[tf];
                    } else {
                        tr[tf] = nextVal;
                    }
                    await commitPatch(api, ui, key, { triggers: list }, { it, el: t, alive, after, redraw: true });
                }
            }
        });
    } finally {
        if (!wasDisabled) t.disabled = false;
        unlock();
    }
    return true;
}

/** Revert blank/badInput numeric fields inside `.phx-pmeta` on blur. */
export function handlePhotoMetaFocusOut(ev, api, ui = null) {
    const t = ev && ev.target;
    if (!t || t.type !== 'number' || !t.dataset || typeof t.closest !== 'function') return;
    const box = t.closest('[data-pm-key]');
    if (!box) return;
    const key = resolveToken(getMetaTokens(ui), PM_TOK_PREFIX, box.dataset.pmKey);
    if (!key || BAD_KEYS.has(key)) return;
    const m = api && api.state && api.state.memory && api.state.memory.mem;
    const it = findMediaItem(api, key);
    const meta = readAssetMeta(api, m, it);
    if (!meta) return;
    if (t.dataset.pm === 'stage' && isBadNumber(t, { allowBlank: true })) {
        t.value = meta.stage == null ? '' : String(meta.stage);
    } else if (t.dataset.ptgI !== undefined && t.dataset.ptgF && TRIG_FIELDS.has(t.dataset.ptgF) && isBadNumber(t)) {
        const tr = (meta.triggers || [])[Number(t.dataset.ptgI)];
        if (tr) t.value = String(trigNumFallback(tr, t.dataset.ptgF));
    }
}

/** Handle `click` events inside `.phx-pmeta`. Returns true when consumed. */
export async function handlePhotoMetaClick(ev, api, ui, { alive, after, draw }) {
    const t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return false;
    const box = t.closest('[data-pm-key]');
    if (!box) return false;
    const tokMap = getMetaTokens(ui);
    const key = resolveToken(tokMap, PM_TOK_PREFIX, box.dataset.pmKey);
    if (!key || BAD_KEYS.has(key) || !alive()) return true;

    const del = t.closest('button[data-ptg-del]');
    if (del) {
        if (del.disabled) return true;
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        const idx = Number(del.dataset.ptgDel);
        del.disabled = true;
        try {
            await enqueueMeta(api, ui, key, async () => {
                if (!alive()) return;
                const m = api.state.memory.mem;
                const it = findMediaItem(api, key);
                const meta = readAssetMeta(api, m, it);
                if (!meta) return;
                const list = JSON.parse(JSON.stringify(Array.isArray(meta.triggers) ? meta.triggers : []));
                if (!Number.isInteger(idx) || idx < 0 || idx >= list.length) return;
                list.splice(idx, 1);
                await commitPatch(api, ui, key, { triggers: list }, { it, el: del, alive, after, redraw: true });
            });
        } finally {
            del.disabled = false;
        }
        return true;
    }

    const btn = t.closest('button[data-pma]');
    if (!btn) return false;
    if (btn.disabled) return true;
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    const act = btn.dataset.pma;
    if (act === 'close') {
        ui.metaKey = null;
        ui.ovPreview = null;
        draw();
        return true;
    }
    if (act === 'reset-vp' || act === 'rearm') {
        const patch = act === 'reset-vp' ? { virtualPath: '' } : { triggerFired: false };
        btn.disabled = true;
        try {
            await enqueueMeta(api, ui, key, async () => {
                if (!alive()) return;
                const it = findMediaItem(api, key);
                await commitPatch(api, ui, key, patch, { it, el: btn, alive, after, redraw: true });
            });
        } finally {
            btn.disabled = false;
        }
        return true;
    }
    if (act === 'suggest-triggers') {
        if (api && api.state && api.state.media && api.state.media.loadError) {
            if (typeof toastr !== 'undefined') toastr.warning('Media index has a load error; fix it before editing photo triggers.', 'Phone Sim', { escapeHtml: true });
            return true;
        }
        const m = api.state && api.state.memory && api.state.memory.mem;
        const it = findMediaItem(api, key);
        if (it && it.circuit === 'other') {
            if (typeof toastr !== 'undefined') toastr.warning('Pictures from another chat cannot have triggers suggested here.', 'Phone Sim', { escapeHtml: true });
            return true;
        }
        const ref = saveRefFor(api, it, key);
        if (!ref) {
            if (typeof toastr !== 'undefined') toastr.warning('Could not uniquely resolve this picture.', 'Phone Sim', { escapeHtml: true });
            return true;
        }
        const meta = readAssetMeta(api, m, it);
        const about = photoAboutIds(m, it || {});
        const sensitive = isAssetOwnerHidden(m, it || {})
            || hasHiddenSubject(m, it || {})
            || about.length > 0
            || hasStorageSpoiler(m, it && it.file, about)
            || hasStorageSpoiler(m, it && it.desc, about)
            || hasStorageSpoiler(m, (meta && meta.narrativeNote) || (it && it.narrativeNote), about);
        btn.disabled = true;
        try {
            const res = await openAiPropose(api, 'photoTriggers', {
                title: '✨ Suggest photo triggers',
                subtitle: 'Review proposed subjects, linked events, trigger conditions, and onViewed hooks.',
                idOrKey: ref,
                redactLog: sensitive,
                aboutIds: about,
            });
            if (!alive()) return true;
            if (res && (res.applied || res.undone)) {
                refreshBadges(api, ui);
                if (typeof after === 'function') after();
                else if (typeof draw === 'function') draw();
            }
        } catch (e) {
            if (alive()) safeToast('error', redactStorageText(m, (e && e.message) || e, about), api, { aboutIds: about });
        } finally {
            const curIt = findMediaItem(api, key) || it;
            btn.disabled = !!(api && api.state && api.state.media && api.state.media.loadError) || !!(curIt && curIt.circuit === 'other');
        }
        return true;
    }
    if (act === 'ov-preview') {
        if (typeof api.recordPhotoViewed !== 'function') return true;
        const sel = typeof box.querySelector === 'function' ? box.querySelector('[data-pm-viewer]') : null;
        const rawViewer = sel ? resolveToken(tokMap, PM_TOK_PREFIX, sel.value) : (ui.ovViewer || '');
        const viewerId = rawViewer === null ? '' : String(rawViewer || '').trim();
        if (!viewerId || BAD_KEYS.has(viewerId)) return true;
        const m = api.state && api.state.memory && api.state.memory.mem;
        const it = findMediaItem(api, key);
        const ref = saveRefFor(api, it, key);
        if (!ref) {
            if (typeof toastr !== 'undefined') toastr.warning('Could not uniquely resolve this picture for preview.', 'Phone Sim', { escapeHtml: true });
            return true;
        }
        ui.ovViewer = viewerId;
        btn.disabled = true;
        try {
            const res = await api.recordPhotoViewed(ref, viewerId, { dryRun: true });
            if (!alive()) return true;
            ui.ovPreview = { key, result: Object.assign({ viewerId }, res || { ok: false, why: 'no-result' }) };
            draw();
        } catch (e) {
            if (alive() && typeof toastr !== 'undefined') {
                toastr.error(redactStorageText(m, (e && e.message) || e), 'Phone Sim', { escapeHtml: true });
            }
        } finally {
            btn.disabled = false;
        }
        return true;
    }
    return false;
}

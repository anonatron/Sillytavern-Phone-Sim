// Layered media manifest, permanent IDs, canonical storage layout, visual-narrative
// photo triggers, zero-dependency store-only ZIP export, and safe migration helpers.
// Zero circular imports: depends only on vault, engine, names, epistemic, and events.

import {
    LIB_FOLDER, INBOX_FOLDER, CHAT_PREFIX, IMG_EXT_RE,
    ST_FILE_RE, LIB_INDEX, LEGACY_LIB_INDEX,
    isSafeChatId, isSafeAssetFileName, chatFolder, isLegacyFolder,
    tagOwner, keyOf, splitKey, safePath, indexFile, legacyIndexFile,
    legacyTarget, sha256, sha256Bytes, sha256Text, sha256TextAsync,
    readJson, readJsonDetailed, writeJson, deleteThemeFile, THEME_FILE_RE, verifyImage, writeVerifiedImage, moveVerifiedImage,
} from './vault.js';
import { hash32, slug as engineSlug } from './engine.js';
import { secretOf, secretTokens, isSecretName, containsSecretName } from './names.js';
import { detectSecretLeaks, wordMatch } from './epistemic.js';
import { TRIGGER_TYPES, newTrigger, explainTriggers } from './events.js';

export { sha256, sha256Bytes, sha256Text, sha256TextAsync, writeVerifiedImage, moveVerifiedImage, verifyImage, ST_FILE_RE, isSafeAssetFileName, deleteThemeFile, THEME_FILE_RE };

export const MANIFEST_VERSION = 2;
export const APPS_SCHEMA = 'phonesim-apps/v1';
export const BACKUP_SCHEMA = 'phonesim-backup/v1';
export const ASSET_BUCKETS = Object.freeze(['char', 'evt', 'app', 'world', 'ui', 'shared']);
export const ASSET_SCOPES = Object.freeze(['chat', 'library', 'app']);
export const REVEAL_STATES = Object.freeze(['locked', 'held', 'released']);
export const SHARE_VALUES = Object.freeze(['private', 'friends', 'public']);
export const TRIGGER_ACTIONS = Object.freeze(['unlock', 'offer-to-ai', 'deliver-to-roll', 'fire-event', 'suggest-in-inbox']);
export const SAFE_RASTER_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp']);
export const CHAT_ONLY_ITEM_KEYS = Object.freeze([
    'released', 'holders', 'revealState', 'never', 'offeredToAi',
    'triggerFired', 'triggerFiredAt', 'triggerLastTurn', 'triggerCount', 'triggerDelayedUntil',
    'viewedBy', 'onViewedBy', 'onViewedFired', 'onViewedEventBy', 'onViewedEventFired',
]);

const BUCKET_SET = new Set(ASSET_BUCKETS);
const SCOPE_SET = new Set(ASSET_SCOPES);
const REVEAL_SET = new Set(REVEAL_STATES);
const SHARE_SET = new Set(SHARE_VALUES);
const ACTION_SET = new Set(TRIGGER_ACTIONS);
const VALID_TRIGGER_TYPES = new Set(TRIGGER_TYPES.map(([k]) => k));
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PART_STOP = new Set(['the', 'and', 'von', 'van', 'del', 'der', 'den', 'de', 'la', 'le', 'du', 'of', 'mr', 'mrs', 'ms', 'mx', 'dr', 'sir', 'lady', 'lord', 'jr', 'sr', 'ii', 'iii', 'iv']);
const EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
const RASTER_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp)$/i;
const CHAR_UID_RE = /^ch_[a-z0-9]{8,12}$/;
const ASSET_ID_RE = /^img_[0-9a-f]{8,64}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const HEX_HASH_RE = /^[0-9a-f]{8,64}$/;
const CANONICAL_RE = /^(char|evt|app|world|ui|shared)__([a-z0-9]+(?:-[a-z0-9]+)*)__([a-z0-9]+(?:-[a-z0-9]+)*)__([0-9a-f]{8,64})\.(png|jpe?g|gif|webp|avif|bmp)$/i;
const UID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
export const HASH_LENGTHS = Object.freeze([8, 12, 16, 24, 32, 64]);
export const MAX_STORE_ALIASES = 5000;
const DEFAULT_ZIP_MAX_BYTES = 100 * 1024 * 1024;
const LEGACY_MEDIA_FILE = 'phonesim-media.json';
const REDACTED_LABEL = '[Hidden — spoiler-safe mystery]';
const HIDDEN_MYSTERY_LABEL = 'Hidden mystery';
const WIN_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isSafeKey = k => typeof k === 'string' && k.length > 0 && !BAD_KEYS.has(k);
const cleanText = (v, max = 240) => String(v == null ? '' : v).replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, max);
const splitCamel = s => String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
const normAscii = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
const wordList = s => normAscii(splitCamel(s)).split(/[^a-z0-9]+/).filter(Boolean);
const segSlug = (s, max = 48) => normAscii(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/g, '');
const basenameOf = s => String(s || '').split('?')[0].split('#')[0].replace(/\\/g, '/').split('/').pop() || '';
const normEv = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Recursively strip prototype-pollution own keys from parsed JSON objects in place. */
export function sanitizeJsonObject(o, seen = new WeakSet()) {
    if (!o || typeof o !== 'object' || seen.has(o)) return o;
    seen.add(o);
    if (Array.isArray(o)) { for (const v of o) sanitizeJsonObject(v, seen); return o; }
    for (const k of Object.keys(o)) {
        if (BAD_KEYS.has(k)) delete o[k];
        else sanitizeJsonObject(o[k], seen);
    }
    return o;
}

/** Recursively clone plain objects/arrays while skipping prototype-pollution keys without invoking setters. */
export function cloneSanitized(val, seen = new WeakMap()) {
    if (!val || typeof val !== 'object') return val;
    if (seen.has(val)) return seen.get(val);
    if (Array.isArray(val)) {
        const out = [];
        seen.set(val, out);
        for (let i = 0; i < val.length; i++) out.push(cloneSanitized(val[i], seen));
        return out;
    }
    const proto = Object.getPrototypeOf(val);
    if (proto !== Object.prototype && proto !== null) return val;
    const out = {};
    seen.set(val, out);
    for (const k of Object.keys(val)) {
        if (BAD_KEYS.has(k)) continue;
        out[k] = cloneSanitized(val[k], seen);
    }
    return out;
}

/** Deterministic JSON serialization with sorted keys for checksum verification. */
export function canonicalJson(val, seen = new WeakSet()) {
    if (val === null || typeof val !== 'object') {
        if (typeof val === 'number' && !Number.isFinite(val)) return 'null';
        return JSON.stringify(val);
    }
    if (typeof val.toJSON === 'function') return canonicalJson(val.toJSON(), seen);
    if (seen.has(val)) throw new TypeError('Cannot canonicalize circular JSON.');
    seen.add(val);
    let out;
    if (Array.isArray(val)) {
        const items = new Array(val.length);
        for (let i = 0; i < val.length; i++) {
            const x = hasOwn(val, i) ? val[i] : undefined;
            items[i] = (x === undefined || typeof x === 'function' || typeof x === 'symbol') ? 'null' : canonicalJson(x, seen);
        }
        out = '[' + items.join(',') + ']';
    } else {
        const parts = [];
        for (const k of Object.keys(val).sort()) {
            const v = val[k];
            if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
            parts.push(JSON.stringify(k) + ':' + canonicalJson(v, seen));
        }
        out = '{' + parts.join(',') + '}';
    }
    seen.delete(val);
    return out;
}

/* ------------------------------------------------------------------ 1. Immutable character UIDs */

export function isCharUid(v) {
    return typeof v === 'string' && CHAR_UID_RE.test(v);
}

/** Generate an immutable character UID (`ch_` + 8..12 lowercase alphanumeric chars). */
export function makeCharUid(len = 10) {
    const n = Math.max(8, Math.min(12, Math.floor(Number(len) || 10)));
    let out = '';
    const cr = globalThis.crypto;
    if (cr && typeof cr.getRandomValues === 'function') {
        const buf = new Uint8Array(n * 2);
        while (out.length < n) {
            cr.getRandomValues(buf);
            for (let i = 0; i < buf.length && out.length < n; i++) {
                if (buf[i] < 252) out += UID_ALPHABET[buf[i] % 36];
            }
        }
        return 'ch_' + out;
    }
    while (out.length < n) out += UID_ALPHABET[Math.floor(Math.random() * 36)];
    return 'ch_' + out;
}

function castEntries(mOrCast) {
    if (!mOrCast) return [];
    const src = Array.isArray(mOrCast) ? mOrCast : (isPlain(mOrCast) && mOrCast.cast !== undefined ? mOrCast.cast : mOrCast);
    if (Array.isArray(src)) return src.filter(c => isPlain(c) && isSafeKey(c.id)).map(c => [c.id, c]);
    if (!isPlain(src)) return [];
    const out = [];
    for (const k of Object.keys(src)) {
        if (!isSafeKey(k)) continue;
        const c = src[k];
        if (isPlain(c)) out.push([isSafeKey(c.id) ? c.id : k, c]);
    }
    return out;
}

/** Collect all primary and merged UIDs currently present in a cast. */
export function usedCharUids(m, excludeChar = null) {
    const used = new Set();
    for (const [, c] of castEntries(m)) {
        if (c === excludeChar) continue;
        if (isCharUid(c.uid)) used.add(c.uid);
        if (Array.isArray(c.mergedUids)) {
            for (const u of c.mergedUids) if (isCharUid(u)) used.add(u);
        }
    }
    return used;
}

export function freshCharUid(used) {
    let uid = makeCharUid();
    let guard = 0;
    while (used && used.has(uid) && guard++ < 64) uid = makeCharUid(12);
    return uid;
}

/** Idempotently assign unique `c.uid` values and deduplicate any colliding UIDs in `m.cast`. */
export function ensureCastUids(m) {
    const entries = castEntries(m);
    if (!entries.length) return { changed: false, assigned: 0, deduped: 0 };
    const primary = new Set();
    const needsUid = [];
    let assigned = 0, deduped = 0, changed = false;
    for (const [, c] of entries) {
        if (isCharUid(c.uid) && !primary.has(c.uid)) {
            primary.add(c.uid);
        } else {
            needsUid.push({ c, wasCollision: isCharUid(c.uid) });
        }
    }
    const used = new Set(primary);
    for (const [, c] of entries) {
        if (!Array.isArray(c.mergedUids)) {
            if (c.mergedUids !== undefined) { delete c.mergedUids; changed = true; }
            continue;
        }
        const next = [];
        for (const u of c.mergedUids) {
            if (!isCharUid(u) || u === c.uid || used.has(u)) { changed = true; continue; }
            used.add(u);
            next.push(u);
        }
        if (next.length !== c.mergedUids.length) {
            if (next.length) c.mergedUids = next;
            else delete c.mergedUids;
            changed = true;
        }
    }
    for (const { c, wasCollision } of needsUid) {
        const uid = freshCharUid(used);
        c.uid = uid;
        used.add(uid);
        if (wasCollision) deduped++; else assigned++;
        changed = true;
    }
    return { changed, assigned, deduped };
}

/** Map every primary `c.uid` and `c.mergedUids` entry to its current `charId`. */
export function charUidMap(m) {
    const map = new Map();
    const entries = castEntries(m);
    for (const [id, c] of entries) {
        if (isCharUid(c.uid) && !map.has(c.uid)) map.set(c.uid, id);
    }
    for (const [id, c] of entries) {
        if (!Array.isArray(c.mergedUids)) continue;
        for (const u of c.mergedUids) {
            if (isCharUid(u) && !map.has(u)) map.set(u, id);
        }
    }
    return map;
}

/** Resolve a character object by primary `c.uid` or `c.mergedUids`. Returns `null` if missing. */
export function resolveCharByUid(m, uid) {
    if (!isCharUid(uid)) return null;
    const entries = castEntries(m);
    for (const [, c] of entries) if (c.uid === uid) return c;
    for (const [, c] of entries) {
        if (Array.isArray(c.mergedUids) && c.mergedUids.includes(uid)) return c;
    }
    return null;
}

/** Resolve a character's current `id` by primary `c.uid` or `c.mergedUids`. */
export function charIdByUid(m, uid) {
    if (!isCharUid(uid)) return '';
    const entries = castEntries(m);
    for (const [id, c] of entries) if (c.uid === uid) return id;
    for (const [id, c] of entries) {
        if (Array.isArray(c.mergedUids) && c.mergedUids.includes(uid)) return id;
    }
    return '';
}

function followIdAlias(m, raw) {
    if (!isPlain(m) || !isSafeKey(raw)) return raw;
    let cur = raw;
    const seen = new Set();
    for (let i = 0; i < 6; i++) {
        if (seen.has(cur)) break;
        seen.add(cur);
        const next = (isPlain(m.renamedIds) && hasOwn(m.renamedIds, cur) && m.renamedIds[cur])
            || (isPlain(m.mergedIds) && hasOwn(m.mergedIds, cur) && m.mergedIds[cur])
            || '';
        if (!isSafeKey(next) || next === cur) break;
        cur = next;
    }
    return cur;
}

/** Return the primary `c.uid` for a character ID (or existing UID), or `''`. */
export function uidForChar(m, id) {
    if (typeof id !== 'string' || !id) return '';
    const raw = id.trim();
    if (!isSafeKey(raw) || raw === 'shared') return '';
    if (isCharUid(raw)) {
        const hit = resolveCharByUid(m, raw);
        return hit && isCharUid(hit.uid) ? hit.uid : '';
    }
    const entries = castEntries(m);
    const find = k => {
        for (const [cid, c] of entries) if (cid === k) return c;
        return null;
    };
    const sl = engineSlug(raw);
    const c = find(raw) || (sl ? find(sl) : null) || find(followIdAlias(m, raw)) || (sl ? find(followIdAlias(m, sl)) : null);
    return c && isCharUid(c.uid) ? c.uid : '';
}

/** Resolve either a UID or a (possibly renamed/merged) character ID to its current character ID. */
export function resolveCharRef(m, ref, { requireCast = false } = {}) {
    if (typeof ref !== 'string') return '';
    const raw = ref.trim();
    if (!isSafeKey(raw)) return '';
    if (raw === 'shared') return requireCast ? '' : 'shared';
    if (isCharUid(raw)) return charIdByUid(m, raw);
    const entries = castEntries(m);
    const has = k => entries.some(([cid]) => cid === k);
    if (has(raw)) return raw;
    const mapped = followIdAlias(m, raw);
    if (has(mapped)) return mapped;
    const sl = engineSlug(raw);
    if (sl && has(sl)) return sl;
    const slMapped = sl ? followIdAlias(m, sl) : '';
    if (slMapped && has(slMapped)) return slMapped;
    return requireCast ? '' : mapped;
}

/* ------------------------------------------------------------------ 2. Legacy schema & canonical filenames */

export const SCHEMA_TYPES = Object.assign(Object.create(null), {
    social: 'photo', photo: 'photo', pic: 'photo', selfie: 'selfie', post: 'post',
    meme: 'meme', gif: 'reaction', emoji: 'reaction', sticker: 'reaction', reaction: 'reaction',
    scene: 'scene', place: 'scene', news: 'news', profile: 'profile', avatar: 'profile',
    pfp: 'profile', wallpaper: 'wallpaper', overlay: 'overlay', icon: 'icon', map: 'map',
});
const EXTRA_DROPIN_KINDS = Object.assign(Object.create(null), {
    icon: 'icon', map: 'map', expression: 'expression',
});
const CANONICAL_KINDS = new Set([
    ...Object.values(SCHEMA_TYPES),
    ...Object.values(EXTRA_DROPIN_KINDS),
    'avatar', 'ui', 'ignore', 'banner', 'evidence', 'asset',
]);

/** "AlexRooftop_night-02.png" -> ['alex','rooftop','night','02'] */
export function tokens(s) {
    return String(s || '').replace(EXT_RE, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}
export const slugify = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);

/** Name phrases for each character: full name, first/last name, handle, aliases, nicknames, hidden secret names. */
export function nameIndex(cast) {
    const out = [];
    for (const c of cast || []) {
        if (!c || !c.id) continue;
        const ph = new Set(); const hiddenSet = new Set();
        const add = (v, isHidden = false) => { const t = tokens(v); if (t.length && t.join('').length > 2) { const s = t.join(' '); if (isHidden && !ph.has(s)) hiddenSet.add(s); ph.add(s); } };
        add(c.name); add(String(c.handle || '').replace(/^@/, '')); add(c.id);
        (c.aliases || []).forEach(v => add(v)); (c.nicks || []).forEach(v => add(v));
        const parts = tokens(c.name); if (parts.length > 1) { if (parts[0].length > 2) ph.add(parts[0]); if (parts[parts.length - 1].length > 3) ph.add(parts[parts.length - 1]); }
        const st = secretTokens(c);
        const hiddenArr = Array.isArray(c.hidden) ? c.hidden : [];
        const hSt = hiddenArr.length ? secretTokens({ id: c.id, name: c.name, handle: c.handle, secret: { names: hiddenArr } }) : { full: [], parts: [] };
        const hidden = [...hiddenArr, ...hSt.parts, ...st.full, ...st.parts];
        hidden.forEach(v => add(v, true));
        out.push({ id: c.id, name: c.name || c.id, phrases: [...ph].map(p => p.split(' ')), hiddenSet });
    }
    return out;
}

/** Best character for a token list: longest phrase found as a run. Returns { id, score, alt }. */
export function matchName(toks, index) {
    let best = null, alt = null;
    for (const c of index) {
        let sc = 0;
        for (const p of c.phrases) {
            for (let i = 0; i + p.length <= toks.length; i++) {
                let ok = true;
                for (let j = 0; j < p.length; j++) if (toks[i + j] !== p[j]) { ok = false; break; }
                if (ok) { sc = Math.max(sc, p.join('').length); break; }
            }
        }
        if (!sc) continue;
        if (!best || sc > best.score) { alt = best; best = { id: c.id, score: sc, phrase: c.phrases }; }
        else if (sc === best.score) alt = { id: c.id, score: sc };
    }
    if (!best) return null;
    return { id: best.id, score: best.score, alt: alt && alt.score === best.score ? alt.id : null };
}

function findNameAt(toks, index) {
    let best = null;
    for (const c of index) {
        const hiddenSet = c.hiddenSet || new Set();
        for (const p of c.phrases) {
            for (let i = 0; i + p.length <= toks.length; i++) {
                let ok = true;
                for (let j = 0; j < p.length; j++) if (toks[i + j] !== p[j]) { ok = false; break; }
                if (ok && (!best || p.join('').length > best.score)) {
                    best = { id: c.id, start: i, len: p.length, score: p.join('').length, hidden: hiddenSet.has(p.join(' ')) };
                }
            }
        }
    }
    return best;
}

/** Read a legacy v4.19 schema file name (`TYPE__[event-][situation-]character-desc.ext`). */
export function parseSchema(file, index, eventIds = []) {
    const stem = String(file || '').replace(EXT_RE, '');
    const m = /^([A-Za-z]+)__(.+)$/.exec(stem); if (!m) return null;
    const type = m[1].toLowerCase(); const kind = SCHEMA_TYPES[type]; if (!kind) return null;
    const rest = m[2];
    if (type === 'profile' && /^(avatar|wallpaper)/i.test(rest)) return null;
    if (rest.includes('__') && ['photo', 'post', 'news', 'meme', 'overlay'].includes(type)) return null;
    const toks = splitCamel(rest).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const at = findNameAt(toks, index || []);
    const before = at ? toks.slice(0, at.start) : [], after = at ? toks.slice(at.start + at.len) : toks;
    const evs = new Set((eventIds || []).map(e => String(e).toLowerCase().replace(/[^a-z0-9]/g, '')));
    let eventId = ''; const situation = [];
    before.forEach(t => { if (!eventId && evs.has(t)) eventId = t; else situation.push(t); });
    const safeId = at && at.hidden ? slugify([...before, at.id, ...after].join('-')) : slugify(rest);
    return { kind, owner: at ? at.id : '', eventId, situation, desc: after, id: safeId, schema: true };
}

/** Kind / id / event from legacy PhoneSim "__" levels. */
export function phoneSimLevels(file) {
    const lv = String(file || '').replace(EXT_RE, '').toLowerCase().split('__');
    const head = lv[0];
    if (head === 'profile') return { kind: lv.some(x => /wallpaper/.test(x)) ? 'wallpaper' : 'profile', tags: lv.slice(1).filter(x => x !== 'avatar'), night: lv.some(x => /night/.test(x)) };
    if (head === 'photo' || head === 'post' || head === 'news' || head === 'meme' || head === 'overlay') return { kind: head, id: lv[lv.length - 1], tags: tokens(lv[lv.length - 1]), cond: lv.slice(1, -1) };
    if (head === 'event') return { kind: 'news', id: lv[lv.length - 1], eventId: lv[1] || '', tags: tokens(lv[lv.length - 1]) };
    if (head === 'ui') return { kind: 'ignore', tags: [] };
    return { kind: '', tags: tokens(file) };
}

export function secretNamesFromCast(mOrCast) {
    const out = new Set();
    for (const [, c] of castEntries(mOrCast)) {
        const st = secretTokens(c);
        for (const nm of st.full) out.add(nm);
        for (const pt of st.parts) out.add(pt);
        if (Array.isArray(c.hidden)) for (const h of c.hidden) if (h) out.add(String(h));
    }
    return [...out];
}

export function charKeysFromCast(mOrCast) {
    const out = new Set();
    for (const [id, c] of castEntries(mOrCast)) {
        if (id) out.add(id);
        if (isCharUid(c.uid)) out.add(c.uid);
        if (Array.isArray(c.mergedUids)) for (const u of c.mergedUids) if (isCharUid(u)) out.add(u);
    }
    if (isPlain(mOrCast)) {
        for (const map of [mOrCast.renamedIds, mOrCast.mergedIds]) {
            if (!isPlain(map)) continue;
            for (const [k, v] of Object.entries(map)) {
                if (isSafeKey(k)) out.add(k);
                if (isSafeKey(v)) out.add(v);
            }
        }
    }
    return [...out];
}

function stripForbiddenTokens(toks, { secretNames = [], charKeys = [] } = {}) {
    const phrases = [];
    const exact = new Set();
    const secretExact = new Set();
    const secretSub = new Set();
    for (const raw of charKeys || []) {
        const w = wordList(raw);
        if (!w.length) continue;
        if (w.length === 1) exact.add(w[0]);
        else { phrases.push(w); exact.add(w.join('')); }
    }
    for (const raw of secretNames || []) {
        const w = wordList(raw);
        if (!w.length) continue;
        const joined = w.join('');
        exact.add(joined);
        secretExact.add(joined);
        // Only substring-match joined multi-word secrets (>=6) or long single names (>=7)
        // so short names like "Mark" do not strip common words like "market".
        if ((w.length > 1 && joined.length >= 6) || joined.length >= 7) secretSub.add(joined);
        if (w.length > 1) {
            phrases.push(w);
            for (const part of w) {
                if (part.length >= 3 && !PART_STOP.has(part)) {
                    exact.add(part);
                    secretExact.add(part);
                    if (part.length >= 7) secretSub.add(part);
                }
            }
        }
    }
    if (!phrases.length && !exact.size && !secretSub.size) return toks.slice();
    phrases.sort((a, b) => b.length - a.length);
    const out = [];
    for (let i = 0; i < toks.length; i++) {
        let skip = 0;
        for (const p of phrases) {
            if (i + p.length > toks.length) continue;
            let ok = true;
            for (let j = 0; j < p.length; j++) if (toks[i + j] !== p[j]) { ok = false; break; }
            if (ok) { skip = p.length; break; }
        }
        if (skip) { i += skip - 1; continue; }
        const t = toks[i];
        if (exact.has(t)) continue;
        let leaked = false;
        if (secretExact.size && /\d/.test(t)) {
            const alphaParts = t.split(/\d+/).filter(Boolean);
            if (alphaParts.some(ap => ap.length >= 3 && secretExact.has(ap))) leaked = true;
        }
        if (!leaked) {
            for (const sub of secretSub) { if (t.includes(sub)) { leaked = true; break; } }
        }
        if (leaked) continue;
        out.push(t);
    }
    return out;
}

/** Sanitize a readable PhoneSim_inbox filename stem (no dots, no unrevealed secret names, no Windows reserved names). */
export function sanitizeInboxStem(raw, { m = null, secretNames = [] } = {}) {
    const allSecrets = m ? [...(secretNames || []), ...secretNamesFromCast(m)] : (secretNames || []);
    const stripped = String(raw || '').replace(IMG_EXT_RE, '').replace(/\./g, '-');
    const segs = stripped.split('__').map(seg => {
        const clean = seg.replace(/[^a-zA-Z0-9_+@-]+/g, '-').replace(/^-+|-+$/g, '');
        if (!clean || !allSecrets.length) return clean;
        const ws = wordList(clean);
        const kept = stripForbiddenTokens(ws, { secretNames: allSecrets });
        if (kept.length === ws.length) return clean;
        return kept.join('-');
    }).filter(Boolean);
    let stem = segs.join('__').replace(/^-+|-+$/g, '').slice(0, 120).replace(/[-_]+$/g, '') || 'picture';
    if (WIN_RESERVED_RE.test(stem)) stem = `file-${stem}`;
    return stem;
}

export function isAssetId(v) {
    return typeof v === 'string' && ASSET_ID_RE.test(v);
}

/** Build a `Map<assetId, sha256>` from a MediaLibrary store (or items list) for collision checks. */
export function assetIdIndex(storeOrItems) {
    const map = new Map();
    if (!storeOrItems) return map;
    if (Array.isArray(storeOrItems)) {
        for (const it of storeOrItems) {
            if (!isPlain(it) || !isAssetId(it.assetId)) continue;
            const h = String(it.sha256 || it.hash || '').toLowerCase();
            if (!map.has(it.assetId) || (!map.get(it.assetId) && h)) map.set(it.assetId, h);
        }
        return map;
    }
    const items = isPlain(storeOrItems.items) ? storeOrItems.items : {};
    const files = isPlain(storeOrItems.files) ? storeOrItems.files : {};
    for (const [k, it] of Object.entries(items)) {
        if (!isPlain(it) || !isAssetId(it.assetId)) continue;
        const h = String(it.sha256 || it.hash || (hasOwn(files, k) && files[k] && files[k].hash) || '').toLowerCase();
        if (!map.has(it.assetId) || (!map.get(it.assetId) && h)) map.set(it.assetId, h);
    }
    for (const f of Object.values(files)) {
        if (!isPlain(f) || !isAssetId(f.assetId)) continue;
        const h = String(f.hash || '').toLowerCase();
        if (!map.has(f.assetId) || (!map.get(f.assetId) && h)) map.set(f.assetId, h);
    }
    return map;
}

/** Deterministic immutable `assetId` (`img_<hash8>`, extending to 12/16/24/32/64 on distinct-hash collision). */
export function assetIdFromHash(sha256Hex, existing = null) {
    const h = String(sha256Hex || '').trim().toLowerCase();
    if (!HEX_HASH_RE.test(h)) return '';
    const lookup = cand => {
        if (!existing) return { hit: false, hash: '' };
        if (existing instanceof Map) return existing.has(cand) ? { hit: true, hash: String(existing.get(cand) || '').toLowerCase() } : { hit: false, hash: '' };
        if (existing instanceof Set) return { hit: existing.has(cand), hash: '' };
        if (Array.isArray(existing)) {
            for (const x of existing) {
                if (typeof x === 'string' && x === cand) return { hit: true, hash: '' };
                if (isPlain(x) && x.assetId === cand) return { hit: true, hash: String(x.sha256 || x.hash || '').toLowerCase() };
            }
            return { hit: false, hash: '' };
        }
        if (isPlain(existing) && hasOwn(existing, cand)) {
            const v = existing[cand];
            return { hit: true, hash: typeof v === 'string' ? v.toLowerCase() : (isPlain(v) ? String(v.sha256 || v.hash || '').toLowerCase() : '') };
        }
        return { hit: false, hash: '' };
    };
    const lens = [...new Set([...HASH_LENGTHS.filter(n => n <= h.length), h.length])];
    for (const n of lens) {
        const cand = 'img_' + h.slice(0, n);
        const r = lookup(cand);
        if (!r.hit || (r.hash && r.hash === h)) return cand;
    }
    return 'img_' + h;
}

export function inferBucket({ bucket = '', kind = '', appId = '', eventId = '', eventIds = null, role = '', owner = '', ownerUid = '', triggers = null, arcId = '' } = {}) {
    const b = String(bucket || '').trim().toLowerCase();
    if (BUCKET_SET.has(b)) return b;
    const k = String(kind || '').trim().toLowerCase();
    if (['profile', 'avatar', 'wallpaper', 'overlay', 'icon', 'map', 'ui'].includes(k)) return 'ui';
    if (String(appId || '').trim()) return 'app';
    if ((Array.isArray(eventIds) && eventIds.some(Boolean)) || String(eventId || '').trim() || role === 'event' || (Array.isArray(triggers) && triggers.length) || String(arcId || '').trim()) return 'evt';
    const hasOwner = (owner && owner !== 'shared') || isCharUid(ownerUid);
    if (!hasOwner && ['scene', 'news'].includes(k)) return 'world';
    if (hasOwner) return 'char';
    return 'shared';
}

export function normalizeRasterExt(ext, { fallback = '' } = {}) {
    const raw = String(ext == null ? '' : ext).trim().toLowerCase().replace(/^\.+/, '');
    if (!raw) return fallback;
    const clean = raw === 'jpeg' ? 'jpg' : raw;
    return SAFE_RASTER_EXTS.has(clean) ? clean : '';
}

/**
 * Build a canonical, rename-proof, 1-depth image filename:
 * `<bucket>__<kind>__<slug>__<hash8>.<ext>` (no dots in slug; strips charKeys & unrevealed secretNames).
 */
export function canonicalFileName({
    bucket = '', kind = 'photo', slug = '', desc = '', hash = '', ext = 'png',
    secretNames = [], charKeys = [], m = null, hashLen = 8,
} = {}) {
    const cleanExt = normalizeRasterExt(ext, { fallback: 'png' });
    if (!cleanExt) throw new Error(`Refused: unsupported raster extension "${String(ext || '').slice(0, 20)}".`);
    const b = inferBucket({ bucket, kind });
    const allSecrets = m ? [...(secretNames || []), ...secretNamesFromCast(m)] : (secretNames || []);
    const allKeys = m ? [...(charKeys || []), ...charKeysFromCast(m)] : (charKeys || []);
    const rawKind = segSlug(kind || 'photo', 24);
    const mappedKind = CANONICAL_KINDS.has(rawKind) ? rawKind : (SCHEMA_TYPES[rawKind] || EXTRA_DROPIN_KINDS[rawKind] || 'photo');
    const k = stripForbiddenTokens([mappedKind], { secretNames: allSecrets }).length ? mappedKind : 'photo';
    const raw = String(slug || desc || '').replace(EXT_RE, '');
    const cleaned = stripForbiddenTokens(wordList(raw), { secretNames: allSecrets, charKeys: allKeys });
    let s = cleaned.join('-').slice(0, 48).replace(/-+$/g, '').replace(/[^a-z0-9-]/g, '');
    if (!s) s = 'item';
    const rawHash = String(hash || '').trim().toLowerCase().replace(/^img_/, '');
    const wantLen = Math.max(8, Math.min(64, Math.floor(Number(hashLen) || 8)));
    const h = HEX_HASH_RE.test(rawHash)
        ? rawHash.slice(0, Math.min(wantLen, rawHash.length))
        : sha256Text(rawHash || `${b}|${k}|${s}`).slice(0, wantLen);
    return `${b}__${k}__${s}__${h}.${cleanExt}`;
}

/** Parse a canonical `<bucket>__<kind>__<slug>__<hash8>.<ext>` filename, or return `null`. */
export function parseCanonicalFileName(file) {
    const base = basenameOf(file);
    if (!base) return null;
    const mm = CANONICAL_RE.exec(base);
    if (!mm) return null;
    const bucket = mm[1].toLowerCase();
    const kind = mm[2].toLowerCase();
    const slug = mm[3].toLowerCase();
    const hash = mm[4].toLowerCase();
    const ext = mm[5].toLowerCase() === 'jpeg' ? 'jpg' : mm[5].toLowerCase();
    if (mm[1] !== bucket || mm[2] !== kind || mm[3] !== slug || mm[4] !== hash) return null;
    return { format: 'canonical', bucket, kind, slug, hash, ext, stem: `${bucket}__${kind}__${slug}__${hash}`, assetId: 'img_' + hash };
}

const DROPIN_PREFIX_RE = /^(char|owner|evt|event|arc|app|when|share|state|tag|bucket|kind)-(.+)$/i;
const DROPIN_KIND_RE = /^(?:social|photo|pic|selfie|post|meme|gif|emoji|sticker|reaction|scene|place|news|profile|avatar|pfp|wallpaper|overlay|icon|map|expression|ui|ignore|banner|evidence|asset)$/i;
const DROPIN_STRICT_RE = /^(?:(?:char|owner|evt|event|arc|app|tag)-.+|kind-(?:social|photo|pic|selfie|post|meme|gif|emoji|sticker|reaction|scene|place|news|profile|avatar|pfp|wallpaper|overlay|icon|map|expression|ui|ignore|banner|evidence|asset)|when-(?:day-?\d+|\d{4}-\d{2}-\d{2}|\d{2}-\d{2}|flag-.+|loc-.+)|share-(?:private|friends|public)|state-(?:locked|held|released)|bucket-(?:char|evt|app|world|ui|shared))$/i;
const DROPIN_UNAMBIGUOUS_RE = /^(?:(?:evt|owner)-.+|when-(?:day-?\d+|\d{4}-\d{2}-\d{2}|\d{2}-\d{2}|flag-.+|loc-.+)|share-(?:private|friends|public)|state-(?:locked|held|released)|bucket-(?:char|evt|app|world|ui|shared))$/i;
const LEGACY_LEVEL_HEADS = new Set(['profile', 'photo', 'post', 'news', 'meme', 'overlay', 'event', 'ui']);

function resolveDropInChar(raw, { index, m, castList }) {
    const s = String(raw || '').trim();
    if (!s) return { id: '', uid: '' };
    if (s.toLowerCase() === 'shared') return { id: 'shared', uid: '' };
    if (isCharUid(s)) {
        const id = charIdByUid(m || castList, s);
        return { id, uid: s };
    }
    const sl = engineSlug(s);
    for (const c of castList) {
        if (c.id === s || c.id.toLowerCase() === s.toLowerCase() || (sl && engineSlug(c.id) === sl)) {
            return { id: c.id, uid: isCharUid(c.uid) ? c.uid : uidForChar(m, c.id) };
        }
    }
    if (m) {
        const mapped = resolveCharRef(m, s, { requireCast: true });
        if (mapped) return { id: mapped, uid: uidForChar(m, mapped) };
    }
    const hit = matchName(tokens(s), index);
    if (hit && hit.id) {
        const c = castList.find(x => x.id === hit.id);
        return { id: hit.id, uid: (c && isCharUid(c.uid) ? c.uid : '') || uidForChar(m, hit.id) };
    }
    return { id: '', uid: '' };
}

function matchEventId(raw, eventIds) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const n = normEv(s);
    if (n) {
        for (const e of eventIds || []) if (normEv(e) === n) return String(e);
    }
    return s.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
}

/**
 * Parse a canonical, structured drop-in (`char-alice+bob__evt-gala__when-day5__photo__torn-ticket.png`),
 * or legacy v4.19/v4.26 filename into structured manifest fields.
 * Secret names are matched internally and stripped from public `desc`, `slug`, `tags`, and `id`.
 */
export function parseDropInFileName(file, { cast = null, eventIds = null, m = null } = {}) {
    const base = basenameOf(file);
    if (!base) return null;
    const extMatch = EXT_RE.exec(base);
    const ext = extMatch ? (extMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : extMatch[1].toLowerCase()) : '';
    const stem = base.replace(EXT_RE, '');
    const castList = [];
    const seenCast = new Set();
    for (const src of [cast, m]) {
        for (const [id, c] of castEntries(src)) {
            if (seenCast.has(id)) continue;
            seenCast.add(id);
            const mc = m && isPlain(m.cast) && hasOwn(m.cast, id) ? m.cast[id] : null;
            castList.push(Object.assign({}, mc || {}, c, { id }));
        }
    }
    const evList = Array.isArray(eventIds) ? eventIds : (m && Array.isArray(m.events) ? m.events.map(e => e && e.id).filter(Boolean) : []);
    const index = nameIndex(castList);
    const secrets = secretNamesFromCast(castList);
    const scrubWords = ws => stripForbiddenTokens(ws.flatMap(wordList), { secretNames: secrets });
    const scrubId = (raw, max = 64) => {
        const s = String(raw || '').trim();
        if (!s || !secrets.length) return s.slice(0, max);
        const ws = wordList(s);
        const kept = stripForbiddenTokens(ws, { secretNames: secrets });
        if (kept.length === ws.length) return s.slice(0, max);
        return kept.join('-').slice(0, max).replace(/-+$/g, '');
    };
    const blank = format => ({
        format, matched: format !== 'plain', canonical: format === 'canonical',
        bucket: '', kind: '', slug: '', desc: '', hash: '', assetId: '', ext,
        owner: '', ownerUid: '', subjects: [], subjectIds: [],
        eventIds: [], eventId: '', arcId: '', stage: null, appId: '',
        triggers: [], share: '', revealState: '', tags: [], situation: [], id: '', cond: [], ui: false,
    });
    const uidOf = id => {
        if (!id || id === 'shared') return '';
        const c = castList.find(x => x.id === id);
        return (c && isCharUid(c.uid) ? c.uid : '') || uidForChar(m, id);
    };

    // 1. Canonical filename
    const canon = parseCanonicalFileName(base);
    if (canon) {
        const words = scrubWords([canon.slug]);
        const out = blank('canonical');
        out.bucket = canon.bucket; out.kind = canon.kind; out.hash = canon.hash; out.assetId = canon.assetId;
        out.slug = words.join('-') || 'item';
        out.desc = words.join(' ');
        if (canon.bucket === 'shared' || canon.bucket === 'world') out.owner = 'shared';
        return out;
    }

    // 2. Structured drop-in tokens separated by "__" (requires at least 2 segments)
    const parts = stem.split('__').filter(Boolean);
    const isUpperSchema = s => !!s && s === s.toUpperCase() && !!SCHEMA_TYPES[s.toLowerCase()];
    const looksLegacyUpperSchema = parts.length === 2 && isUpperSchema(parts[0]) && !DROPIN_STRICT_RE.test(parts[0]);
    const looksLegacyUi = parts.length >= 2 && parts[0].toLowerCase() === '_ui';
    const looksLegacyVault = parts.length >= 3 && !DROPIN_STRICT_RE.test(parts[0]) && (
        isUpperSchema(parts[1])
        || (LEGACY_LEVEL_HEADS.has(parts[1].toLowerCase()) && !parts.slice(2).some(p => DROPIN_UNAMBIGUOUS_RE.test(p)))
    );
    const looksLegacyLevels = parts.length >= 2 && parts[0].toLowerCase() === 'event' && !parts.slice(1).some(p => DROPIN_UNAMBIGUOUS_RE.test(p));
    if (parts.length >= 2 && !looksLegacyUpperSchema && !looksLegacyUi && !looksLegacyVault && !looksLegacyLevels && parts.some(p => DROPIN_STRICT_RE.test(p))) {
        const out = blank('dropin');
        const tail = [];
        const addSubject = raw => {
            const r = resolveDropInChar(raw, { index, m, castList });
            if (r.id === 'shared') return;
            const id = r.id || scrubWords([raw]).join('-');
            if (id && !out.subjectIds.includes(id)) out.subjectIds.push(id);
            const u = r.uid || id;
            if (u && !out.subjects.includes(u)) out.subjects.push(u);
        };
        let explicitOwner = false;
        for (let i = 0; i < parts.length; i++) {
            const seg = parts[i];
            const pm = DROPIN_PREFIX_RE.exec(seg);
            if (pm) {
                const key = pm[1].toLowerCase();
                const val = pm[2].trim();
                if (key === 'char') {
                    for (const who of val.split('+').map(x => x.trim()).filter(Boolean)) addSubject(who);
                    continue;
                }
                if (key === 'owner') {
                    const r = resolveDropInChar(val, { index, m, castList });
                    out.owner = r.id || scrubWords([val]).join('-');
                    out.ownerUid = r.uid || '';
                    explicitOwner = true;
                    continue;
                }
                if (key === 'evt' || key === 'event') {
                    for (const ev of val.split('+').map(x => scrubId(matchEventId(x, evList), 64)).filter(Boolean)) {
                        if (!out.eventIds.includes(ev)) out.eventIds.push(ev);
                    }
                    continue;
                }
                if (key === 'arc') {
                    const am = /^([^@]+?)(?:@(\d+))?$/.exec(val);
                    if (am) {
                        out.arcId = scrubId(am[1].replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, ''), 64);
                        if (am[2] !== undefined) out.stage = parseInt(am[2], 10);
                    }
                    continue;
                }
                if (key === 'app') {
                    out.appId = scrubId(val.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, ''), 64);
                    continue;
                }
                if (key === 'when') {
                    let wm;
                    if ((wm = /^day-?(\d+)$/i.exec(val))) {
                        out.triggers.push(Object.assign(newTrigger('storyDay'), { op: 'gte', n: Math.max(1, parseInt(wm[1], 10)) }));
                    } else if ((wm = /^(\d{4}-\d{2}-\d{2}|\d{2}-\d{2})$/.exec(val))) {
                        out.triggers.push(Object.assign(newTrigger('date'), { when: wm[1] }));
                    } else if ((wm = /^flag-(.+)$/i.exec(val))) {
                        const fl = scrubId(cleanText(wm[1], 80).replace(/[^a-zA-Z0-9_:.-]+/g, '-'), 80);
                        if (isSafeKey(fl)) out.triggers.push(Object.assign(newTrigger('flag'), { flag: fl, not: false }));
                    } else if ((wm = /^loc-(.+)$/i.exec(val))) {
                        const loc = scrubWords([wm[1]]).join(' ');
                        if (loc) out.triggers.push(Object.assign(newTrigger('location'), { words: loc }));
                    } else {
                        tail.push(seg);
                    }
                    continue;
                }
                if (key === 'share') {
                    const sv = val.toLowerCase();
                    if (SHARE_SET.has(sv)) { out.share = sv; continue; }
                }
                if (key === 'state') {
                    const rv = val.toLowerCase();
                    if (REVEAL_SET.has(rv)) { out.revealState = rv; continue; }
                }
                if (key === 'bucket') {
                    const bv = val.toLowerCase();
                    if (BUCKET_SET.has(bv)) { out.bucket = bv; continue; }
                }
                if (key === 'kind') {
                    const kv = val.toLowerCase();
                    if (DROPIN_KIND_RE.test(kv)) {
                        out.kind = SCHEMA_TYPES[kv] || EXTRA_DROPIN_KINDS[kv] || kv;
                        continue;
                    }
                }
                if (key === 'tag') {
                    for (const tg of val.split('+')) {
                        const clean = scrubWords([tg]).join('-');
                        if (clean && !out.tags.includes(clean)) out.tags.push(clean);
                    }
                    continue;
                }
            }
            const low = seg.toLowerCase();
            if (!out.kind && (SCHEMA_TYPES[low] || EXTRA_DROPIN_KINDS[low])) {
                out.kind = SCHEMA_TYPES[low] || EXTRA_DROPIN_KINDS[low];
                continue;
            }
            if (!out.bucket && BUCKET_SET.has(low)) {
                out.bucket = low;
                continue;
            }
            tail.push(seg);
        }
        if (!explicitOwner && out.subjectIds.length) {
            out.owner = out.subjectIds[0];
            out.ownerUid = uidOf(out.owner);
        }
        if (!out.kind) out.kind = 'photo';
        out.eventId = out.eventIds[0] || '';
        const words = scrubWords(tail);
        out.slug = words.join('-').slice(0, 48).replace(/-+$/g, '');
        out.desc = words.join(' ');
        out.id = out.slug;
        out.bucket = inferBucket(out);
        if (!out.revealState && (out.triggers.length || out.eventIds.length)) out.revealState = 'held';
        return out;
    }

    // 3. Legacy v4.19 parseSchema
    const fromSchema = (sch, format, ownerHint = '') => {
        const out = blank(format);
        out.kind = sch.kind;
        out.owner = (ownerHint && ownerHint !== 'shared' ? ownerHint : '') || sch.owner || ownerHint || '';
        out.ownerUid = uidOf(out.owner);
        out.eventId = sch.eventId ? scrubId(matchEventId(sch.eventId, evList), 64) : '';
        out.eventIds = out.eventId ? [out.eventId] : [];
        out.situation = scrubWords(sch.situation || []);
        const dWords = scrubWords(sch.desc || []);
        out.tags = [...new Set([...out.situation, ...dWords])];
        out.slug = dWords.join('-').slice(0, 48).replace(/-+$/g, '');
        out.desc = dWords.join(' ');
        out.id = scrubWords([sch.id || '']).join('-').slice(0, 48).replace(/-+$/g, '');
        out.bucket = inferBucket(out);
        return out;
    };
    const sch = parseSchema(base, index, evList);
    if (sch) return fromSchema(sch, 'legacy-schema');

    // 4. Legacy v4.26 vault.js (<owner>__<rest>)
    if (parts.length >= 2) {
        const headRaw = parts[0].toLowerCase();
        const rest = parts.slice(1).join('__') + (ext ? '.' + ext : '');
        if (headRaw === '_ui') {
            const out = blank('legacy-vault');
            out.bucket = 'ui'; out.owner = 'shared'; out.kind = 'ignore'; out.ui = true;
            out.slug = scrubWords([rest.replace(EXT_RE, '')]).join('-');
            out.desc = 'interface picture';
            out.id = out.slug ? 'ui-' + out.slug : 'ui';
            return out;
        }
        const isLevelHead = ['profile', 'photo', 'post', 'news', 'meme', 'overlay', 'event', 'ui'].includes(headRaw);
        const headChar = headRaw === '_shared' ? { id: 'shared', uid: '' } : resolveDropInChar(headRaw, { index, m, castList });
        const restSch = !isLevelHead ? parseSchema(rest, index, evList) : null;
        const restLv = !isLevelHead ? phoneSimLevels(rest) : null;
        if (!isLevelHead && (headRaw === '_shared' || headChar.id || restSch || (restLv && restLv.kind))) {
            const owner = headRaw === '_shared' ? 'shared' : (headChar.id || scrubWords([tagOwner(headRaw)]).join('-'));
            if (restSch) return fromSchema(restSch, 'legacy-vault', owner);
            const out = blank('legacy-vault');
            out.owner = owner; out.ownerUid = uidOf(owner);
            if (restLv && restLv.kind) {
                out.kind = restLv.kind;
                out.eventId = restLv.eventId ? scrubId(matchEventId(restLv.eventId, evList), 64) : '';
                out.eventIds = out.eventId ? [out.eventId] : [];
                out.tags = scrubWords(restLv.tags || []);
                if (restLv.night && !out.tags.includes('night')) out.tags.push('night');
                out.cond = Array.isArray(restLv.cond) ? restLv.cond.slice() : [];
                out.id = scrubWords([restLv.id || '']).join('-');
                out.slug = out.id || out.tags.join('-');
                out.desc = out.tags.join(' ');
            } else {
                const words = scrubWords([rest.replace(EXT_RE, '')]);
                out.kind = 'photo'; out.tags = words; out.slug = words.join('-'); out.desc = words.join(' ');
            }
            out.bucket = inferBucket(out);
            return out;
        }
        // 5. Legacy PhoneSim "__" levels
        const lv = phoneSimLevels(base);
        if (lv.kind) {
            const out = blank('legacy-levels');
            out.kind = lv.kind;
            out.eventId = lv.eventId ? scrubId(matchEventId(lv.eventId, evList), 64) : '';
            out.eventIds = out.eventId ? [out.eventId] : [];
            out.tags = scrubWords(lv.tags || []);
            if (lv.night && !out.tags.includes('night')) out.tags.push('night');
            out.cond = Array.isArray(lv.cond) ? lv.cond.slice() : [];
            out.id = scrubWords([lv.id || '']).join('-');
            out.slug = out.id || out.tags.join('-');
            out.desc = out.tags.join(' ');
            out.bucket = inferBucket(out);
            return out;
        }
    }

    // 6. Plain filename
    const out = blank('plain');
    const words = scrubWords(tokens(stem));
    out.slug = words.join('-').slice(0, 48).replace(/-+$/g, '');
    out.desc = words.join(' ');
    return out;
}

/* ------------------------------------------------------------------ 3. Clean user/files/ layout & themes */

/** Exact pre-4C legacy memory filename (`phonesim-<base>-<hash32>.json`). */
export function legacyMemoryFile(chatId) {
    const base = String(chatId || 'nochat').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/_+/g, '_').slice(0, 80);
    return `phonesim-${base}-${hash32(chatId)}.json`;
}

/** Deterministic, collision-free, ST-safe `[a-zA-Z0-9_-]` chat key (no `__`). */
export function chatFileKey(chatId) {
    const base = String(chatId || 'nochat')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^[_-]+|[_-]+$/g, '')
        .slice(0, 64)
        .replace(/[_-]+$/g, '') || 'chat';
    return `${base}-${hash32(chatId)}`;
}

/** Canonical and legacy `user/files/` filenames for a chat (optional `storeId` for branch-safe media index). */
export function chatFiles(chatId, { storeId = '' } = {}) {
    const k = chatFileKey(chatId);
    const mk = storeId && isSafeChatId(storeId) ? storeId : (k.toLowerCase() === 'library' ? 'chat-library' : k);
    return {
        key: k,
        memory: `phonesim__${k}__memory.json`,
        media: `phonesim__${mk}__media.json`,
        apps: `phonesim__${k}__apps.json`,
        backup: `phonesim__${k}__backup.json`,
        legacyMemory: legacyMemoryFile(chatId),
        legacyMedia: `phonesim-pictures-${mk}.json`,
    };
}

export const libraryMediaFile = () => LIB_INDEX;
export const legacyLibraryMediaFile = () => LEGACY_LIB_INDEX;

export function cardThemeFile(avatarOrKey) {
    const raw = String(avatarOrKey || '').trim() || 'card';
    const stem = raw.replace(RASTER_EXT_RE, '');
    const s = segSlug(stem, 40) || 'card';
    const h8 = sha256Text(raw).slice(0, 8);
    return `phonesim__card_${s}_${h8}__theme.json`;
}

export function groupThemeFile(groupId) {
    const raw = String(groupId || '').trim() || 'group';
    if (/^[a-zA-Z0-9_-]{1,48}$/.test(raw) && !raw.startsWith('_') && !raw.endsWith('_') && !raw.includes('__') && !/_[0-9a-f]{8}$/.test(raw)) {
        return `phonesim__group_${raw}__theme.json`;
    }
    const safe = raw.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/_+/g, '_').replace(/-+/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, 40).replace(/[-_]+$/g, '') || 'group';
    const h8 = sha256Text(raw).slice(0, 8);
    return `phonesim__group_${safe}_${h8}__theme.json`;
}

async function readThemeFile(name) {
    const data = await readJson(name);
    if (!isPlain(data)) return null;
    return sanitizeJsonObject(data);
}

async function writeThemeFile(name, data) {
    if (!isPlain(data)) throw new Error('Theme data must be a plain object.');
    const copy = sanitizeJsonObject(JSON.parse(JSON.stringify(data)));
    await writeJson(name, copy);
    return { ok: true, file: name, data: copy };
}

export function readCardTheme(avatar) {
    if (typeof avatar !== 'string' || !avatar.trim()) return Promise.resolve(null);
    return readThemeFile(cardThemeFile(avatar));
}
export function writeCardTheme(avatar, data) {
    if (typeof avatar !== 'string' || !avatar.trim()) return Promise.reject(new Error('Card avatar key is required.'));
    return writeThemeFile(cardThemeFile(avatar), data);
}
export function readGroupTheme(groupId) {
    if (typeof groupId !== 'string' || !groupId.trim()) return Promise.resolve(null);
    return readThemeFile(groupThemeFile(groupId));
}
export function writeGroupTheme(groupId, data) {
    if (typeof groupId !== 'string' || !groupId.trim()) return Promise.reject(new Error('Group ID is required.'));
    return writeThemeFile(groupThemeFile(groupId), data);
}

/* ------------------------------------------------------------------ 4. Split apps.json & rolling backup.json */

const CODE_FIELDS = ['html', 'css', 'js'];

function phoneAppKey(a, i, seenKeys) {
    if (isSafeKey(a.id) && !seenKeys.has(a.id)) {
        seenKeys.add(a.id);
        return a.id;
    }
    let k = `#${i}`;
    let n = 1;
    while (seenKeys.has(k)) k = `#${i}_${n++}`;
    seenKeys.add(k);
    return k;
}

/** True when `doc` is a plain object matching the supported split `apps.json` schema. */
export function isValidAppsDoc(doc) {
    return isPlain(doc) && (!doc.schema || doc.schema === APPS_SCHEMA);
}

/** Split custom app code (`html`/`css`/`js`) and `appHistory` out of a memory snapshot without mutating `mem`. */
export function splitMemoryApps(mem, { computeSig = true } = {}) {
    const slim = Object.assign({}, mem);
    delete slim.appsSplit;
    const appProfiles = {};
    const phoneApps = {};
    let hasApps = false;

    if (isPlain(mem.appProfiles)) {
        const nextProfiles = {};
        let touched = false;
        for (const [id, p] of Object.entries(mem.appProfiles)) {
            if (!isSafeKey(id)) continue;
            if (!isPlain(p)) { nextProfiles[id] = p; continue; }
            const code = {};
            for (const f of CODE_FIELDS) {
                if (hasOwn(p, f) && typeof p[f] === 'string' && p[f].length > 0) code[f] = p[f];
            }
            if (Object.keys(code).length) {
                const meta = Object.assign({}, p);
                for (const f of Object.keys(code)) delete meta[f];
                nextProfiles[id] = meta;
                appProfiles[id] = code;
                touched = true; hasApps = true;
            } else {
                nextProfiles[id] = p;
            }
        }
        if (touched) slim.appProfiles = nextProfiles;
    }

    if (isPlain(mem.phones)) {
        const nextPhones = {};
        let touchedPhones = false;
        for (const [cid, ph] of Object.entries(mem.phones)) {
            if (!isSafeKey(cid)) continue;
            if (!isPlain(ph) || !Array.isArray(ph.apps) || !ph.apps.length) { nextPhones[cid] = ph; continue; }
            const seenKeys = new Set();
            const codeMap = {};
            let touched = false;
            const nextApps = ph.apps.map((a, i) => {
                if (!isPlain(a)) return a;
                const rawKey = phoneAppKey(a, i, seenKeys);
                const code = {};
                for (const f of CODE_FIELDS) {
                    if (hasOwn(a, f) && typeof a[f] === 'string' && a[f].length > 0) code[f] = a[f];
                }
                if (!Object.keys(code).length) return a;
                const meta = Object.assign({}, a);
                for (const f of Object.keys(code)) delete meta[f];
                codeMap[rawKey] = code;
                touched = true; hasApps = true;
                return meta;
            });
            if (touched) {
                nextPhones[cid] = Object.assign({}, ph, { apps: nextApps });
                phoneApps[cid] = codeMap;
                touchedPhones = true;
            } else {
                nextPhones[cid] = ph;
            }
        }
        if (touchedPhones) slim.phones = nextPhones;
    }

    const appHistory = {};
    if (isPlain(mem.appHistory)) {
        for (const [id, list] of Object.entries(mem.appHistory)) {
            if (!isSafeKey(id) || !Array.isArray(list) || !list.length) continue;
            appHistory[id] = list;
            hasApps = true;
        }
    }
    if (Object.keys(appHistory).length) slim.appHistory = {};

    const appsDoc = { schema: APPS_SCHEMA, v: 1, chatId: String(mem.chatId || ''), appProfiles, phoneApps, appHistory };
    if (hasApps) slim.appsSplit = 1;
    const appsJson = JSON.stringify(appsDoc);
    const appsSig = hasApps ? (computeSig ? sha256Text(appsJson) : null) : '';
    return { slim, appsDoc, appsJson, appsSig, hasApps };
}

/** Merge a split `apps.json` document back into `mem` in place. Preserves `appsSplit` if `appsDoc` is missing/invalid. */
export function mergeMemoryApps(mem, appsDoc) {
    if (!isPlain(mem)) return mem;
    if (!isValidAppsDoc(appsDoc)) {
        if (mem.appsSplit !== 1) delete mem.appsSplit;
        return mem;
    }
    delete mem.appsSplit;
    sanitizeJsonObject(appsDoc);
    if (isPlain(appsDoc.appProfiles) && isPlain(mem.appProfiles)) {
        for (const [id, code] of Object.entries(appsDoc.appProfiles)) {
            if (!isSafeKey(id) || !isPlain(code) || !hasOwn(mem.appProfiles, id) || !isPlain(mem.appProfiles[id])) continue;
            const target = mem.appProfiles[id];
            for (const f of CODE_FIELDS) {
                if (typeof code[f] === 'string' && (!target[f] || target[f] === '')) target[f] = code[f];
            }
        }
    }
    if (isPlain(appsDoc.phoneApps) && isPlain(mem.phones)) {
        for (const [cid, codeMap] of Object.entries(appsDoc.phoneApps)) {
            if (!isSafeKey(cid) || !isPlain(codeMap) || !hasOwn(mem.phones, cid)) continue;
            const ph = mem.phones[cid];
            if (!isPlain(ph) || !Array.isArray(ph.apps)) continue;
            const seenKeys = new Set();
            ph.apps.forEach((a, i) => {
                if (!isPlain(a)) return;
                const key = phoneAppKey(a, i, seenKeys);
                const code = hasOwn(codeMap, key) ? codeMap[key] : null;
                if (!isPlain(code)) return;
                for (const f of CODE_FIELDS) {
                    if (typeof code[f] === 'string' && (!a[f] || a[f] === '')) a[f] = code[f];
                }
            });
        }
    }
    if (isPlain(appsDoc.appHistory)) {
        const cur = isPlain(mem.appHistory) ? mem.appHistory : {};
        for (const [id, list] of Object.entries(appsDoc.appHistory)) {
            if (!isSafeKey(id) || !Array.isArray(list)) continue;
            if (!Array.isArray(cur[id]) || !cur[id].length) cur[id] = list;
        }
        mem.appHistory = cur;
    }
    return mem;
}

function hasMeaningfulAppStateValue(v, depth = 0) {
    if (v == null || v === false || v === '' || v === 0) return false;
    if (typeof v === 'boolean' || typeof v === 'string') return true;
    if (typeof v === 'number') return Number.isFinite(v);
    if (Array.isArray(v)) return v.length > 0;
    if (isPlain(v) && depth < 6) {
        for (const [k, val] of Object.entries(v)) {
            if (!isSafeKey(k)) continue;
            if (hasMeaningfulAppStateValue(val, depth + 1)) return true;
        }
    }
    return false;
}

const OPT_IN_APP_ID_SET = new Set(['wallet', 'maps', 'voicememos', 'music', 'clock']);
const BAD_KEYS_6C = new Set([
    '__proto__', 'constructor', 'prototype', 'tostring', 'valueof',
    'hasownproperty', 'isprototypeof', 'propertyisenumerable', 'tolocalestring',
    '__definegetter__', '__definesetter__', '__lookupgetter__', '__lookupsetter__',
]);
const CTRL_CHAR_6C_RE = /[\x00-\x1f\x7f]/;
const DECIMAL_6C_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const ACTIVE_SHARE_MODES_6C = new Set(['selected', 'friends']);
const MAX_MONEY_6C = 1_000_000_000;
function isStrictPlain(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const p = Object.getPrototypeOf(v);
    return p === Object.prototype || p === null;
}
function isSafe6CKey(k, max = 128) {
    if (typeof k !== 'string') return false;
    const t = k.trim();
    return t.length > 0 && t.length <= max && !CTRL_CHAR_6C_RE.test(k) && !BAD_KEYS_6C.has(t.toLowerCase());
}
const hasNonEmptyStr = v => typeof v === 'string' && v.trim().length > 0;
const hasNonEmptyPlain = v => isStrictPlain(v) && Object.keys(v).some(k => isSafe6CKey(k));
const hasMeaningfulList = arr => Array.isArray(arr) && arr.some(x => (typeof x === 'string' ? x.trim().length > 0 : hasNonEmptyPlain(x)));
function isNonZeroBalance6C(v) {
    let n;
    if (typeof v === 'number') {
        if (!Number.isFinite(v)) return false;
        n = v;
    } else if (typeof v === 'string') {
        const s = v.trim();
        if (!s || !DECIMAL_6C_RE.test(s)) return false;
        n = Number(s);
        if (!Number.isFinite(n)) return false;
    } else {
        return false;
    }
    // Mirrors phone-extra-apps toCentsClamped: finite decimals beyond +/-1e9 clamp to non-zero max.
    if (Math.abs(n) > MAX_MONEY_6C) return true;
    return Math.round(Math.abs(n) * 100) !== 0;
}
function hasMeaningfulMechanics6C(mem) {
    if (hasOwn(mem, 'burners') && Array.isArray(mem.burners) && mem.burners.some(x => isStrictPlain(x) && isSafe6CKey(x.ownerId) && (hasNonEmptyStr(x.handle) || hasNonEmptyStr(x.number)))) return true;
    if (hasOwn(mem, 'alerts') && Array.isArray(mem.alerts) && mem.alerts.some(x => isStrictPlain(x) && (hasNonEmptyStr(x.title) || hasNonEmptyStr(x.body)))) return true;
    if (hasOwn(mem, 'clues') && Array.isArray(mem.clues) && mem.clues.some(x => isStrictPlain(x) && (x.scope === 'author' || isSafe6CKey(x.ownerId)) && (hasNonEmptyStr(x.title) || hasNonEmptyStr(x.snippet) || hasNonEmptyStr(x.text) || hasNonEmptyStr(x.note) || hasNonEmptyStr(x.img) || hasNonEmptyStr(x.url)))) return true;
    if (hasOwn(mem, 'snoopLog') && Array.isArray(mem.snoopLog) && mem.snoopLog.some(x => isStrictPlain(x) && isSafe6CKey(x.targetId) && isSafe6CKey(x.viewerId) && x.targetId.trim().toLowerCase() !== x.viewerId.trim().toLowerCase())) return true;
    return false;
}
function hasOptInFlag(map) {
    if (!isStrictPlain(map)) return false;
    for (const [k, v] of Object.entries(map)) {
        if (OPT_IN_APP_ID_SET.has(k) && typeof v === 'boolean') return true;
    }
    return false;
}
function isNonNegTurn(v) {
    if (typeof v === 'number') return Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
    if (typeof v === 'string' && v.trim()) {
        const n = Number(v.trim());
        return Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;
    }
    return false;
}
function hasMeaningfulPhotoCallbacks(raw) {
    if (!isStrictPlain(raw)) return false;
    if (isNonNegTurn(raw.lastTurn)) return true;
    for (const field of ['byPhoto', 'bySurface']) {
        if (!isStrictPlain(raw[field])) continue;
        for (const [k, v] of Object.entries(raw[field])) {
            if (isSafe6CKey(k) && isNonNegTurn(v)) return true;
        }
    }
    if (Array.isArray(raw.history) && raw.history.some(h => isStrictPlain(h) && isSafe6CKey(h.id))) return true;
    return false;
}
function hasMeaningfulOwnerExtra(raw) {
    if (!isStrictPlain(raw)) return false;
    const w = isStrictPlain(raw.wallet) ? raw.wallet : null;
    if (w) {
        if (isNonZeroBalance6C(w.balance)) return true;
        if (typeof w.currency === 'string' && w.currency.trim() && w.currency.trim() !== '$') return true;
        if (w.allowNegative === true) return true;
        for (const k of ['accounts', 'ledger', 'passes', 'receipts']) if (hasMeaningfulList(w[k])) return true;
    }
    const mp = isStrictPlain(raw.maps) ? raw.maps : null;
    if (mp) {
        if (hasNonEmptyStr(mp.mapImage) || hasNonEmptyStr(mp.lastCheckIn) || (typeof mp.shareMode === 'string' && ACTIVE_SHARE_MODES_6C.has(mp.shareMode.trim().toLowerCase()))) return true;
        for (const k of ['pins', 'places', 'favorites', 'shareLocationWith']) if (hasMeaningfulList(mp[k])) return true;
    }
    if (isStrictPlain(raw.voicememos) && hasMeaningfulList(raw.voicememos.items)) return true;
    const mu = isStrictPlain(raw.music) ? raw.music : null;
    if (mu) {
        if (isStrictPlain(mu.current) && (hasNonEmptyStr(mu.current.title) || hasNonEmptyStr(mu.current.artist))) return true;
        for (const k of ['tracks', 'playlists', 'episodes', 'liked']) if (hasMeaningfulList(mu[k])) return true;
    }
    const cl = isStrictPlain(raw.clock) ? raw.clock : null;
    if (cl) {
        for (const k of ['alarms', 'zones', 'countdowns']) if (hasMeaningfulList(cl[k])) return true;
    }
    return false;
}
function hasMeaningfulExtraApps(mem) {
    if (hasOptInFlag(mem.optInApps)) return true;
    if (isStrictPlain(mem.phoneOptInApps)) {
        for (const [k, v] of Object.entries(mem.phoneOptInApps)) {
            if (isSafe6CKey(k) && hasOptInFlag(v)) return true;
        }
    }
    if (isStrictPlain(mem.extraShared)) {
        const sh = mem.extraShared;
        if (hasNonEmptyStr(sh.mapImage)) return true;
        for (const k of ['mapPins', 'places', 'stations', 'episodes', 'sharedPlaylists']) {
            if (hasMeaningfulList(sh[k])) return true;
        }
    }
    if (isStrictPlain(mem.extraApps)) {
        for (const [k, v] of Object.entries(mem.extraApps)) {
            if (isSafe6CKey(k) && hasMeaningfulOwnerExtra(v)) return true;
        }
    }
    return false;
}

/** True when `mem` holds real chat data (prevents overwriting a good backup with an empty shell). */
export function isMeaningfulMemory(mem) {
    if (!isPlain(mem)) return false;
    if ((Number(mem.turn) || 0) > 0) return true;
    for (const k of ['cast', 'blocks', 'appProfiles', 'appHistory', 'images', 'photoState', 'minds', 'appFlags', 'loreMap', 'phoneTheme', 'phoneThemes']) {
        if (isPlain(mem[k]) && Object.keys(mem[k]).length > 0) return true;
    }
    if (isPlain(mem.appState) && hasMeaningfulAppStateValue(mem.appState, 0)) return true;
    if (isStrictPlain(mem.deviceState) && Object.entries(mem.deviceState).some(([k, ds]) => isSafe6CKey(k) && isStrictPlain(ds) && Array.isArray(ds.lockedApps) && ds.lockedApps.some(x => isSafe6CKey(x)))) return true;
    if (hasMeaningfulMechanics6C(mem)) return true;
    if (hasMeaningfulExtraApps(mem)) return true;
    if (hasMeaningfulPhotoCallbacks(mem.photoCallbacks)) return true;
    if (isPlain(mem.weather)) {
        if (Array.isArray(mem.weather.customConditions) && mem.weather.customConditions.length > 0) return true;
        if (isPlain(mem.weather.days) && Object.values(mem.weather.days).some(d => isPlain(d) && d.src === 'user')) return true;
        if (isPlain(mem.weather.areaDays) && Object.values(mem.weather.areaDays).some(b => isPlain(b) && Object.values(b).some(d => isPlain(d) && d.src === 'user'))) return true;
    }
    for (const k of ['events', 'eventLog', 'rules', 'quests', 'notes', 'queue', 'threads', 'groups', 'networks', 'flags', 'photoSuggestions', 'appActivity', 'hotlines', 'socialStories']) {
        if (Array.isArray(mem[k]) && mem[k].length > 0) return true;
    }
    if ((isPlain(mem.worldSheet) && Object.keys(mem.worldSheet).length > 0) || (isPlain(mem.worldDesign) && Object.keys(mem.worldDesign).length > 0)) return true;
    if (isPlain(mem.publicFeeds) && Object.values(mem.publicFeeds).some(v => Array.isArray(v) && v.length > 0)) return true;
    if (isPlain(mem.phones)) {
        for (const ph of Object.values(mem.phones)) {
            if (!isPlain(ph)) continue;
            if (Array.isArray(ph.apps) && ph.apps.length) return true;
            if (isPlain(ph.feeds) && Object.values(ph.feeds).some(v => Array.isArray(v) && v.length > 0)) return true;
            if (isPlain(ph.appState) && Object.keys(ph.appState).length) return true;
        }
    }
    return false;
}

function prepareBackupPayload({ chatId, memoryJson, appsJson = '' }) {
    const memory = sanitizeJsonObject(JSON.parse(memoryJson));
    if (!isPlain(memory)) throw new Error('Cannot back up non-object memory.');
    const apps = appsJson ? sanitizeJsonObject(JSON.parse(appsJson)) : undefined;
    if (apps !== undefined && !isValidAppsDoc(apps)) throw new Error('Cannot back up invalid apps payload.');
    if (memory.appsSplit === 1 && !isValidAppsDoc(apps)) throw new Error('Cannot back up split memory without a valid apps payload.');
    const cid = String(chatId || '');
    const body = apps !== undefined ? { memory, apps } : { memory };
    const signed = apps !== undefined ? { chatId: cid, memory, apps } : { chatId: cid, memory };
    return { cid, body, canonical: canonicalJson(signed) };
}

/** Build a checksum-verified rolling backup snapshot from serialized JSON strings. */
export function buildBackupSnapshot({ chatId, memoryJson, appsJson = '', v = 2, at = Date.now() }) {
    const { cid, body, canonical } = prepareBackupPayload({ chatId, memoryJson, appsJson });
    const checksum = sha256Text(canonical);
    return Object.assign({ schema: BACKUP_SCHEMA, v: Number(v) || 2, chatId: cid, at, checksum }, body);
}

/** Async variant of `buildBackupSnapshot` using WebCrypto SHA-256 when available. */
export async function buildBackupSnapshotAsync({ chatId, memoryJson, appsJson = '', v = 2, at = Date.now() }) {
    const { cid, body, canonical } = prepareBackupPayload({ chatId, memoryJson, appsJson });
    const checksum = await sha256TextAsync(canonical);
    return Object.assign({ schema: BACKUP_SCHEMA, v: Number(v) || 2, chatId: cid, at, checksum }, body);
}

/** Verify a rolling backup snapshot's schema, `chatId` binding, and SHA-256 checksum. */
export function verifyBackupSnapshot(doc, expectedChatId = '') {
    if (!isPlain(doc)) return { ok: false, error: 'Backup is not a JSON object.' };
    if (doc.schema !== BACKUP_SCHEMA) return { ok: false, error: 'Unsupported backup schema.' };
    if (typeof doc.checksum !== 'string' || !SHA256_RE.test(doc.checksum)) return { ok: false, error: 'Missing or invalid backup checksum.' };
    if (!isPlain(doc.memory)) return { ok: false, error: 'Backup is missing memory payload.' };
    if (doc.apps !== undefined && !isPlain(doc.apps)) return { ok: false, error: 'Backup apps payload is invalid.' };
    if (doc.memory.appsSplit === 1 && !isPlain(doc.apps)) return { ok: false, error: 'Backup is missing apps payload for split memory.' };
    if (doc.apps !== undefined && !isValidAppsDoc(doc.apps)) return { ok: false, error: 'Backup apps payload has unsupported schema.' };
    const docChatId = String(doc.chatId || '');
    const memChatId = doc.memory.chatId != null ? String(doc.memory.chatId) : '';
    if (expectedChatId && docChatId !== String(expectedChatId)) {
        return { ok: false, error: `Backup chatId mismatch (expected "${expectedChatId}").` };
    }
    if (memChatId && docChatId && memChatId !== docChatId) {
        return { ok: false, error: 'Backup memory.chatId mismatch.' };
    }
    if (expectedChatId && memChatId && memChatId !== String(expectedChatId)) {
        return { ok: false, error: `Backup memory.chatId mismatch (expected "${expectedChatId}").` };
    }
    const body = doc.apps !== undefined ? { memory: doc.memory, apps: doc.apps } : { memory: doc.memory };
    const signed = doc.apps !== undefined ? { chatId: docChatId, memory: doc.memory, apps: doc.apps } : { chatId: docChatId, memory: doc.memory };
    let matched = false;
    try {
        matched = sha256Text(canonicalJson(signed)) === doc.checksum;
        if (!matched && memChatId && memChatId === docChatId) {
            matched = sha256Text(canonicalJson(body)) === doc.checksum;
        }
    } catch (e) { return { ok: false, error: 'Backup checksum failed.' }; }
    if (!matched) return { ok: false, error: 'Backup checksum mismatch.' };
    const memory = sanitizeJsonObject(JSON.parse(JSON.stringify(doc.memory)));
    const apps = doc.apps !== undefined ? sanitizeJsonObject(JSON.parse(JSON.stringify(doc.apps))) : null;
    return { ok: true, memory, apps, at: Number(doc.at) || 0, v: Number(doc.v) || 2, chatId: docChatId, checksum: doc.checksum };
}

/* ------------------------------------------------------------------ 5. Manifest schema, per-chat state & aliases */

/** Sanitize a relative virtual folder path (no `..`, no leading `/`, no backslashes, no control chars). */
export function sanitizeVirtualPath(raw) {
    if (typeof raw !== 'string') return '';
    const cleaned = raw.replace(/[\x00-\x1f\x7f]+/g, '').replace(/\\/g, '/').trim();
    if (!cleaned) return '';
    const segs = [];
    for (const part of cleaned.split('/')) {
        const p = part.trim();
        if (!p || p === '.' || p === '..' || /^[a-z]:$/i.test(p)) continue;
        if (/%2e|%2f|%5c/i.test(p)) continue;
        const safe = p.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/\.{2,}/g, '.').replace(/^[.-]+|[.-]+$/g, '').slice(0, 48).replace(/^[.-]+|[.-]+$/g, '');
        if (!safe || safe === '.' || safe === '..') continue;
        segs.push(safe);
        if (segs.length >= 6) break;
    }
    const joined = segs.join('/');
    if (joined.length <= 160) return joined;
    return joined.slice(0, 160).replace(/[./-]+$/g, '');
}

function isLibraryAsset(asset) {
    if (!isPlain(asset)) return false;
    if (asset.circuit === 'library' || asset.folder === LIB_FOLDER) return true;
    if (asset.circuit === 'chat' || asset.circuit === 'inbox' || asset.folder === INBOX_FOLDER) return false;
    if (typeof asset.key === 'string' && asset.key) {
        const pk = splitKey(asset.key);
        if (pk) {
            if (pk.folder === LIB_FOLDER) return true;
            if (pk.folder.startsWith(CHAT_PREFIX) || pk.folder === INBOX_FOLDER) return false;
        }
    }
    return asset.scope === 'library' || asset.scope === 'story' || asset.assetScope === 'library';
}

function isInboxAsset(asset) {
    if (!isPlain(asset)) return false;
    if (asset.circuit === 'inbox' || asset.folder === INBOX_FOLDER) return true;
    if (typeof asset.key === 'string' && asset.key) {
        const pk = splitKey(asset.key);
        if (pk && pk.folder === INBOX_FOLDER) return true;
    }
    return false;
}

function photoStateScopeOf(asset) {
    if (isLibraryAsset(asset)) return 'library';
    if (isInboxAsset(asset)) return 'inbox';
    if (isPlain(asset)) {
        if (asset.circuit === 'chat' || (typeof asset.folder === 'string' && asset.folder.startsWith(CHAT_PREFIX))) return 'chat';
        if (typeof asset.key === 'string' && asset.key) {
            const pk = splitKey(asset.key);
            if (pk && pk.folder.startsWith(CHAT_PREFIX)) return 'chat';
        }
    }
    return '';
}

export function resolveAssetOwner(asset, m = null) {
    if (!isPlain(asset)) return '';
    if (isCharUid(asset.ownerUid)) {
        const resolved = charIdByUid(m, asset.ownerUid);
        if (resolved) return resolved;
        if (!asset.owner) return '';
        if (!isLibraryAsset(asset) && castEntries(m).length > 0) return '';
    }
    const raw = typeof asset.owner === 'string' ? asset.owner.trim() : '';
    if (!raw) return '';
    if (raw === 'shared') return 'shared';
    return resolveCharRef(m, raw) || raw;
}

export function resolveAssetSubjects(asset, m = null) {
    if (!isPlain(asset)) return [];
    const src = Array.isArray(asset.subjects) && asset.subjects.length ? asset.subjects : (Array.isArray(asset.subjectIds) ? asset.subjectIds : []);
    const out = [];
    for (const u of src) {
        const id = resolveCharRef(m, u);
        if (id && id !== 'shared' && !out.includes(id)) out.push(id);
    }
    return out;
}

export function defaultVirtualPath(asset, m = null) {
    if (!isPlain(asset)) return 'shared';
    if (asset.circuit === 'inbox' || asset.folder === INBOX_FOLDER) return 'inbox';
    const ownerId = resolveAssetOwner(asset, m);
    const kind = String(asset.kind || 'photo').toLowerCase();
    const bucket = inferBucket(Object.assign({}, asset, { owner: ownerId }));
    if (asset.status === 'inbox' && !ownerId && !asset.appId && !asset.eventId && !(asset.eventIds && asset.eventIds.length)) return 'inbox';
    if (bucket === 'ui') {
        if (kind === 'profile' || kind === 'avatar') return 'ui/avatars';
        if (kind === 'wallpaper') return 'ui/wallpapers';
        if (kind === 'icon') return 'ui/icons';
        if (kind === 'map') return 'ui/maps';
        if (kind === 'overlay') return 'ui/overlays';
        return 'ui/assets';
    }
    if (bucket === 'app') return `apps/${segSlug(asset.appId || 'general', 40) || 'general'}/assets`;
    if (bucket === 'evt') {
        const ev = (Array.isArray(asset.eventIds) && asset.eventIds[0]) || asset.eventId || '';
        if (ev) return `events/${segSlug(ev, 40) || 'event'}/${kind === 'news' ? 'news' : 'evidence'}`;
        if (asset.arcId) return `events/arc-${segSlug(asset.arcId, 40) || 'arc'}`;
        return 'events/triggers';
    }
    if (bucket === 'world') return kind === 'news' ? 'world/news' : 'world/scenes';
    if (bucket === 'char' && ownerId && ownerId !== 'shared') {
        return `characters/${segSlug(ownerId, 40) || 'character'}/${kind === 'post' ? 'posts' : 'roll'}`;
    }
    return 'shared';
}

export function normalizeTriggers(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const raw of list) {
        if (!isPlain(raw) || typeof raw.type !== 'string' || !VALID_TRIGGER_TYPES.has(raw.type)) continue;
        const copy = sanitizeJsonObject(JSON.parse(JSON.stringify(raw)));
        const base = newTrigger(copy.type);
        const merged = Object.assign({}, base, copy);
        if (typeof merged.id !== 'string' || !merged.id) merged.id = base.id;
        out.push(merged);
        if (out.length >= 20) break;
    }
    return out;
}

export function normalizeOnViewed(raw) {
    if (!isPlain(raw)) return null;
    const flagRaw = cleanText(raw.flag, 80);
    const flag = isSafeKey(flagRaw) ? flagRaw : '';
    const knows = cleanText(raw.knows, 400);
    const aboutRaw = cleanText(raw.knowsAbout, 64);
    const knowsAbout = isSafeKey(aboutRaw) ? aboutRaw : '';
    const eventId = cleanText(raw.eventId, 80);
    const beat = cleanText(raw.beat, 400);
    const hasAny = !!(flag || knows || eventId || beat);
    const enabled = raw.enabled === undefined ? hasAny : !!raw.enabled;
    return {
        enabled, flag, knows, knowsAbout, eventId, beat,
        once: raw.once !== false,
        onceGlobal: !!raw.onceGlobal,
    };
}

function normalizeHolders(list, m = null) {
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    const hasCast = castEntries(m).length > 0;
    for (const h of list) {
        const isStr = typeof h === 'string';
        if (!isStr && !isPlain(h)) continue;
        const rawId = isStr ? h.trim() : cleanText(h.id, 64);
        const rawUid = !isStr && isCharUid(h.uid) ? h.uid : (isCharUid(rawId) ? rawId : '');
        const byUid = rawUid ? charIdByUid(m, rawUid) : '';
        const id = byUid || (rawUid && hasCast ? '' : (isCharUid(rawId) ? '' : resolveCharRef(m, rawId)));
        const uid = rawUid || (id ? uidForChar(m, id) : '');
        const key = uid || id;
        if (!isSafeKey(key) || key === 'shared' || seen.has(key)) continue;
        seen.add(key);
        if (id) seen.add(id);
        const row = { id: id || uid };
        if (uid) row.uid = uid;
        if (!isStr) {
            if (h.at != null && h.at !== '' && Number.isFinite(Number(h.at))) row.at = Number(h.at);
            if (h.day != null && h.day !== '' && Number.isFinite(Number(h.day))) row.day = Number(h.day);
            if (h.mes != null && h.mes !== '' && Number.isFinite(Number(h.mes))) row.mes = Number(h.mes);
        }
        out.push(row);
    }
    return out;
}

function normalizeRefList(list, max = 32) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const x of list) {
        const s = cleanText(x, 64);
        if (isSafeKey(s) && !out.includes(s)) out.push(s);
        if (out.length >= max) break;
    }
    return out;
}

export function normalizeAliasesMap(raw) {
    const out = Object.create(null);
    if (!isPlain(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
        if (!isSafeKey(k) || typeof v !== 'string') continue;
        const val = v.trim();
        if (!isSafeKey(val) || val === k) continue;
        out[k] = val;
    }
    return out;
}

/** Record persistent `oldKey`/`oldId`/`oldUrl` -> `target` (`assetId` or canonical key) aliases. */
export function recordAliases(store, aliases, target, { scope = '' } = {}) {
    if (!isPlain(store) || !isSafeKey(target)) return 0;
    const map = isPlain(store.aliases) ? store.aliases : (store.aliases = {});
    sanitizeJsonObject(map);
    const sc = (scope === 'library' || scope === 'chat') ? scope : '';
    const scopeMap = sc ? (isPlain(store._aliasScope) ? store._aliasScope : (store._aliasScope = {})) : (isPlain(store._aliasScope) ? store._aliasScope : null);
    const list = Array.isArray(aliases) ? aliases : [aliases];
    const oldSet = new Set();
    let added = 0;
    const put = k => {
        oldSet.add(k);
        if (!hasOwn(map, k) || map[k] !== target) { map[k] = target; added++; }
        if (sc && scopeMap) scopeMap[k] = sc;
    };
    for (const raw of list) {
        if (typeof raw !== 'string') continue;
        const noHash = raw.split('#')[0].trim();
        const k = /^\/?thumbnail\?/i.test(noHash) ? noHash : noHash.split('?')[0].trim();
        if (!isSafeKey(k) || k === target) continue;
        put(k);
        if (!k.includes('/') && k.toLowerCase() !== k) {
            const kl = k.toLowerCase();
            if (isSafeKey(kl) && kl !== target) put(kl);
        }
    }
    if (oldSet.size) {
        // Break any 2-cycle or N-cycle reachable from `target` back into `oldSet`.
        if (hasOwn(map, target)) {
            let cur = map[target];
            const seen = new Set([target]);
            while (typeof cur === 'string' && cur && !seen.has(cur)) {
                if (oldSet.has(cur)) {
                    delete map[target];
                    if (scopeMap && hasOwn(scopeMap, target)) delete scopeMap[target];
                    break;
                }
                seen.add(cur);
                cur = hasOwn(map, cur) ? map[cur] : '';
            }
        }
        for (const k of Object.keys(map)) {
            if (isSafeKey(k) && oldSet.has(map[k]) && k !== target) map[k] = target;
        }
        const keys = Object.keys(map);
        if (keys.length > MAX_STORE_ALIASES) {
            let drop = keys.length - MAX_STORE_ALIASES;
            for (const k of keys) {
                if (drop <= 0) break;
                if (oldSet.has(k)) continue;
                delete map[k];
                if (scopeMap && hasOwn(scopeMap, k)) delete scopeMap[k];
                drop--;
            }
            if (drop > 0) {
                for (const k of Object.keys(map)) {
                    if (drop <= 0) break;
                    delete map[k];
                    if (scopeMap && hasOwn(scopeMap, k)) delete scopeMap[k];
                    drop--;
                }
            }
        }
    }
    return added;
}

/** Normalize an asset's structured manifest metadata (v2). */
export function normalizeAssetMeta(raw, ctx = {}) {
    const r = isPlain(raw) ? raw : {};
    const m = ctx.m || (ctx.cast ? { cast: ctx.cast } : null);
    const shaRaw = String(r.sha256 || r.hash || '').trim().toLowerCase();
    const sha = SHA256_RE.test(shaRaw) ? shaRaw : '';
    const assetId = isAssetId(r.assetId) ? r.assetId : (sha ? assetIdFromHash(sha, ctx.existingAssetIds) : '');
    const bytesRaw = r.bytes !== undefined ? Number(r.bytes) : Number(r.size);
    const bytes = Number.isFinite(bytesRaw) && bytesRaw >= 0 ? Math.floor(bytesRaw) : 0;
    const appId = cleanText(r.appId || (isPlain(r.source) ? r.source.appId : ''), 64);
    const rawScope = String(r.scope || ctx.scope || '').toLowerCase();
    const scope = rawScope === 'story' ? 'library' : (SCOPE_SET.has(rawScope) ? rawScope : (ctx.folder === LIB_FOLDER ? 'library' : (appId ? 'app' : 'chat')));
    const rawOwner = typeof r.owner === 'string' ? r.owner.trim() : '';
    const ownerUid = isCharUid(r.ownerUid) ? r.ownerUid : (rawOwner && rawOwner !== 'shared' ? uidForChar(m, rawOwner) : '');
    const owner = resolveAssetOwner({ ownerUid, owner: rawOwner, scope, circuit: r.circuit || ctx.circuit || '', folder: r.folder || ctx.folder || '', key: r.key || '' }, m);
    const rawSubjects = [...(Array.isArray(r.subjects) ? r.subjects : []), ...(Array.isArray(r.subjectIds) ? r.subjectIds : [])];
    const subjects = [];
    for (const s of rawSubjects) {
        const str = cleanText(s, 64);
        if (!isSafeKey(str) || str === 'shared') continue;
        const u = isCharUid(str) ? str : (uidForChar(m, str) || str);
        if (!subjects.includes(u)) subjects.push(u);
        if (subjects.length >= 24) break;
    }
    const subjectIds = resolveAssetSubjects({ subjects }, m);
    const eventIds = [];
    for (const ev of [...(Array.isArray(r.eventIds) ? r.eventIds : []), r.eventId]) {
        const s = cleanText(ev, 80);
        if (s && !eventIds.includes(s)) eventIds.push(s);
        if (eventIds.length >= 16) break;
    }
    const eventId = eventIds[0] || '';
    const arcId = cleanText(r.arcId, 80);
    const stageNum = (r.stage === null || r.stage === undefined || r.stage === '') ? NaN : Number(r.stage);
    const stage = Number.isInteger(stageNum) && stageNum >= 0 ? stageNum : null;
    const kind = segSlug(r.kind || 'photo', 24) || 'photo';
    const desc = cleanText(r.desc, 400);
    const narrativeNote = cleanText(r.narrativeNote, 1000);
    const share = SHARE_SET.has(r.share) ? r.share : 'friends';
    const tags = [];
    for (const t of Array.isArray(r.tags) ? r.tags : []) {
        const s = cleanText(t, 64);
        if (s && !tags.includes(s)) tags.push(s);
        if (tags.length >= 24) break;
    }
    const aliases = [];
    for (const a of Array.isArray(r.aliases) ? r.aliases : []) {
        const s = cleanText(a, 200);
        if (isSafeKey(s) && s !== assetId && !aliases.includes(s)) aliases.push(s);
        if (aliases.length >= 32) break;
    }
    const triggers = normalizeTriggers(r.triggers);
    const triggerMatch = r.triggerMatch === 'any' ? 'any' : 'all';
    const triggerAction = ACTION_SET.has(r.triggerAction) ? r.triggerAction : (triggers.length ? 'unlock' : '');
    const triggerEventId = cleanText(r.triggerEventId, 80);
    const triggerTargets = normalizeRefList(r.triggerTargets, 24);
    const triggerOnce = r.triggerOnce !== false;
    const onViewed = normalizeOnViewed(r.onViewed);
    const bucket = inferBucket({ bucket: r.bucket, kind, appId, eventId, eventIds, role: r.role, owner, ownerUid, triggers, arcId });
    const customVp = r.virtualPathCustom === false ? '' : sanitizeVirtualPath(r.virtualPath);
    const virtualPath = customVp || defaultVirtualPath({
        bucket, kind, appId, eventId, eventIds, arcId, owner, ownerUid,
        circuit: r.circuit || ctx.circuit || '', folder: r.folder || ctx.folder || '', status: r.status || '',
    }, m);
    const defaultRevealState = (r.defaultRevealState === 'locked' || r.defaultRevealState === 'held') ? r.defaultRevealState : '';
    const revealState = REVEAL_SET.has(r.revealState)
        ? r.revealState
        : (r.released ? 'released' : (defaultRevealState || ((eventIds.length || r.role === 'event' || triggers.length) ? 'held' : 'released')));
    const holders = normalizeHolders(r.holders, m);
    const never = normalizeRefList(r.never, 32);
    return {
        v: MANIFEST_VERSION,
        assetId, sha256: sha, bytes, scope, bucket, virtualPath, virtualPathCustom: !!customVp,
        ownerUid, owner, subjects, subjectIds,
        appId, eventIds, eventId, arcId, stage,
        kind, desc, narrativeNote, share, tags, aliases,
        defaultRevealState, revealState, holders, never,
        triggers, triggerMatch, triggerAction, triggerEventId, triggerTargets, triggerOnce,
        onViewed,
    };
}

/** Merge incoming virtual tags/links/aliases/subjects onto an existing deduplicated asset without clobbering primary fields. */
export function mergeDedupMeta(existing, incoming) {
    const ex = isPlain(existing) ? cloneSanitized(existing) : {};
    const inc = isPlain(incoming) ? cloneSanitized(incoming) : {};
    const out = Object.assign({}, inc, ex);
    if (Object.keys(ex).length > 0 && !SHARE_SET.has(ex.share) && inc.share && inc.share !== 'private') {
        delete out.share;
    }
    const union = (a, b, max) => [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].filter(Boolean))].slice(0, max);
    if (Array.isArray(ex.tags) || Array.isArray(inc.tags)) out.tags = union(ex.tags, inc.tags, 24);
    if (Array.isArray(ex.subjects) || Array.isArray(inc.subjects)) out.subjects = union(ex.subjects, inc.subjects, 24);
    if (Array.isArray(ex.aliases) || Array.isArray(inc.aliases)) out.aliases = union(ex.aliases, inc.aliases, 32);
    if (Array.isArray(ex.never) || Array.isArray(inc.never)) out.never = union(ex.never, inc.never, 32);
    if (out.revealState === 'locked' || out.revealState === 'held') delete out.released;
    const evs = union([...(Array.isArray(ex.eventIds) ? ex.eventIds : []), ex.eventId], [...(Array.isArray(inc.eventIds) ? inc.eventIds : []), inc.eventId], 16);
    if (evs.length) { out.eventIds = evs; out.eventId = evs[0]; }
    if (inc.id && ex.id && inc.id !== ex.id) out.aliases = union(out.aliases, [inc.id], 32);
    if (!out.ownerUid && inc.ownerUid && out.owner !== 'shared') out.ownerUid = inc.ownerUid;
    if (!out.owner && inc.owner) out.owner = inc.owner;
    if (!out.assetId && inc.assetId) out.assetId = inc.assetId;
    if (!out.sha256 && inc.sha256) out.sha256 = inc.sha256;
    if (!out.bytes && inc.bytes) out.bytes = inc.bytes;
    return out;
}

/** Canonical per-chat key inside `m.photoState` (scopes library/inbox `assetId` to avoid same-hash collisions with chat copies). */
export function photoStateKey(it) {
    if (!isPlain(it)) return '';
    const sc = photoStateScopeOf(it);
    if (isSafeKey(it.assetId)) {
        if (sc === 'library') return 'lib:' + it.assetId;
        if (sc === 'inbox') return 'inbox:' + it.assetId;
        return it.assetId;
    }
    for (const cand of [it.key, it.id]) {
        if (isSafeKey(cand)) return cand;
    }
    return '';
}

function photoStateKeys(it) {
    if (!isPlain(it)) return [];
    const out = [];
    const add = v => { if (isSafeKey(v) && !out.includes(v)) out.push(v); };
    const sc = photoStateScopeOf(it);
    if (sc === 'library' && isSafeKey(it.assetId)) {
        add('lib:' + it.assetId); add(it.key); add(it.assetId); add(it.id);
    } else if (sc === 'inbox' && isSafeKey(it.assetId)) {
        add('inbox:' + it.assetId); add(it.key); add(it.assetId); add(it.id);
    } else {
        add(it.assetId); add(it.key); add(it.id);
    }
    if (Array.isArray(it.aliases)) for (const a of it.aliases) add(a);
    return out;
}

function photoStateScopeMatches(entry, wantScope, key, primaryKey) {
    if (!isPlain(entry)) return false;
    if (key === primaryKey && (key.startsWith('lib:') || key.startsWith('inbox:'))) return true;
    const es = entry.scope || '';
    if (wantScope && es && es !== wantScope) return false;
    return true;
}

/** Read per-chat photo state from `m.photoState` without mutating `m`. */
export function getPhotoState(m, it) {
    if (!isPlain(m) || !isPlain(m.photoState) || !isPlain(it)) return null;
    const sc = photoStateScopeOf(it);
    const sk = photoStateKey(it);
    for (const k of photoStateKeys(it)) {
        if (hasOwn(m.photoState, k) && photoStateScopeMatches(m.photoState[k], sc, k, sk)) return m.photoState[k];
    }
    return null;
}

/** Ensure and return the mutable per-chat `m.photoState` entry for `it` (migrating legacy key -> `assetId` if found). */
export function ensurePhotoState(m, it) {
    if (!isPlain(m) || !isPlain(it)) return null;
    const sk = photoStateKey(it);
    if (!sk) return null;
    const sc = photoStateScopeOf(it);
    if (!isPlain(m.photoState)) m.photoState = {};
    if (hasOwn(m.photoState, sk) && photoStateScopeMatches(m.photoState[sk], sc, sk, sk)) {
        if (sc && !m.photoState[sk].scope) m.photoState[sk].scope = sc;
        return m.photoState[sk];
    }
    for (const k of photoStateKeys(it)) {
        if (k !== sk && hasOwn(m.photoState, k) && photoStateScopeMatches(m.photoState[k], sc, k, sk)) {
            const moved = m.photoState[k];
            if (sc && !moved.scope) moved.scope = sc;
            m.photoState[sk] = moved;
            delete m.photoState[k];
            return moved;
        }
    }
    const entry = sc ? { scope: sc } : {};
    m.photoState[sk] = entry;
    return entry;
}

function normalizeViewedMap(raw) {
    if (!isPlain(raw)) return undefined;
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
        if (!isSafeKey(k) || !isPlain(v)) continue;
        out[k] = {
            at: Number.isFinite(Number(v.at)) ? Number(v.at) : 0,
            turn: Number.isFinite(Number(v.turn)) ? Number(v.turn) : 0,
            day: v.day != null && Number.isFinite(Number(v.day)) ? Number(v.day) : null,
        };
    }
    return Object.keys(out).length ? out : undefined;
}

export function normalizePhotoState(raw, m = null) {
    const out = {};
    if (!isPlain(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
        if (!isSafeKey(k) || !isPlain(v)) continue;
        const row = {};
        if (REVEAL_SET.has(v.revealState)) row.revealState = v.revealState;
        if (Array.isArray(v.holders)) row.holders = normalizeHolders(v.holders, m);
        if (Array.isArray(v.never)) row.never = normalizeRefList(v.never, 32);
        if (v.offeredToAi) row.offeredToAi = true;
        if (v.triggerFired) row.triggerFired = true;
        if (v.triggerFiredAt != null && v.triggerFiredAt !== '' && Number.isFinite(Number(v.triggerFiredAt))) row.triggerFiredAt = Number(v.triggerFiredAt);
        if (v.triggerLastTurn != null && v.triggerLastTurn !== '' && Number.isFinite(Number(v.triggerLastTurn))) row.triggerLastTurn = Number(v.triggerLastTurn);
        if (v.triggerDelayedUntil != null && v.triggerDelayedUntil !== '' && Number.isFinite(Number(v.triggerDelayedUntil))) row.triggerDelayedUntil = Number(v.triggerDelayedUntil);
        if (v.triggerCount != null && Number.isFinite(Number(v.triggerCount)) && Number(v.triggerCount) > 0) row.triggerCount = Math.floor(Number(v.triggerCount));
        const vb = normalizeViewedMap(v.viewedBy); if (vb) row.viewedBy = vb;
        const ovb = normalizeViewedMap(v.onViewedBy); if (ovb) row.onViewedBy = ovb;
        if (v.onViewedFired) row.onViewedFired = true;
        const oveb = normalizeViewedMap(v.onViewedEventBy); if (oveb) row.onViewedEventBy = oveb;
        if (v.onViewedEventFired) row.onViewedEventFired = true;
        if (Object.keys(row).length) {
            if (v.scope === 'chat' || v.scope === 'library' || v.scope === 'inbox') row.scope = v.scope;
            out[k] = row;
        }
    }
    return out;
}

export function normalizePhotoSuggestions(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const x of raw) {
        if (!isPlain(x)) continue;
        const assetId = isAssetId(x.assetId) ? x.assetId : '';
        const key = cleanText(x.key, 240);
        const photoId = cleanText(x.photoId, 80);
        const dedupe = assetId || key || photoId || cleanText(x.id, 64);
        if (!dedupe || seen.has(dedupe)) continue;
        seen.add(dedupe);
        const stageNum = (x.stage === null || x.stage === undefined || x.stage === '') ? NaN : Number(x.stage);
        out.push({
            id: cleanText(x.id, 64) || ('psg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
            kind: 'photo',
            assetId, key, photoId,
            name: cleanText(x.name || x.desc || photoId || assetId || 'Photo', 120),
            desc: cleanText(x.desc, 240),
            triggerAction: ACTION_SET.has(x.triggerAction) ? x.triggerAction : 'suggest-in-inbox',
            triggerEventId: cleanText(x.triggerEventId, 80),
            triggerTargets: normalizeRefList(x.triggerTargets, 24),
            eventIds: normalizeRefList(x.eventIds, 16),
            arcId: cleanText(x.arcId, 80),
            stage: Number.isInteger(stageNum) && stageNum >= 0 ? stageNum : null,
            reason: cleanText(x.reason, 200),
            at: Number.isFinite(Number(x.at)) ? Number(x.at) : Date.now(),
            turn: Number.isFinite(Number(x.turn)) ? Number(x.turn) : 0,
            day: x.day != null && Number.isFinite(Number(x.day)) ? Number(x.day) : null,
        });
        if (out.length >= 50) break;
    }
    return out;
}

/** Rewrite character IDs inside `m.photoState` and `m.photoSuggestions` (UID keys stay untouched). */
export function rewritePhotoStateChar(m, oldId, newId) {
    if (!isPlain(m) || !oldId || !newId || oldId === newId) return;
    if (isPlain(m.photoState)) {
        for (const ps of Object.values(m.photoState)) {
            if (!isPlain(ps)) continue;
            if (Array.isArray(ps.holders)) {
                const seen = new Set(); const next = [];
                for (const h of ps.holders) {
                    const row = typeof h === 'string' ? { id: h } : (isPlain(h) ? Object.assign({}, h) : null);
                    if (!row) continue;
                    if (row.id === oldId) row.id = newId;
                    const k = row.uid || row.id;
                    if (k && !seen.has(k) && (!row.id || !seen.has(row.id))) {
                        seen.add(k); if (row.id) seen.add(row.id); next.push(row);
                    }
                }
                ps.holders = next;
            }
            if (Array.isArray(ps.never)) ps.never = [...new Set(ps.never.map(x => x === oldId ? newId : x))];
            for (const f of ['viewedBy', 'onViewedBy', 'onViewedEventBy']) {
                if (isPlain(ps[f]) && hasOwn(ps[f], oldId)) {
                    if (!hasOwn(ps[f], newId)) ps[f][newId] = ps[f][oldId];
                    delete ps[f][oldId];
                }
            }
        }
    }
    if (Array.isArray(m.photoSuggestions)) {
        for (const sg of m.photoSuggestions) {
            if (isPlain(sg) && Array.isArray(sg.triggerTargets)) {
                sg.triggerTargets = [...new Set(sg.triggerTargets.map(x => x === oldId ? newId : x))];
            }
        }
    }
}

/** Prune a deleted character ID (and its UID / mergedUids) from `m.photoState` and `m.photoSuggestions`. */
export function prunePhotoStateChar(m, id, uid = '', mergedUids = null) {
    if (!isPlain(m) || !id) return;
    const dropSet = new Set([
        id,
        ...(Array.isArray(uid) ? uid : [uid]),
        ...(Array.isArray(mergedUids) ? mergedUids : []),
    ].filter(x => typeof x === 'string' && x));
    const drop = v => typeof v === 'string' && dropSet.has(v);
    if (isPlain(m.photoState)) {
        for (const ps of Object.values(m.photoState)) {
            if (!isPlain(ps)) continue;
            if (Array.isArray(ps.holders)) ps.holders = ps.holders.filter(h => {
                if (typeof h === 'string') return !drop(h);
                return isPlain(h) && !drop(h.id) && !drop(h.uid);
            });
            if (Array.isArray(ps.never)) ps.never = ps.never.filter(x => !drop(x));
            for (const f of ['viewedBy', 'onViewedBy', 'onViewedEventBy']) {
                if (!isPlain(ps[f])) continue;
                for (const k of dropSet) if (hasOwn(ps[f], k)) delete ps[f][k];
                if (!Object.keys(ps[f]).length) delete ps[f];
            }
        }
    }
    if (Array.isArray(m.photoSuggestions)) {
        for (const sg of m.photoSuggestions) {
            if (isPlain(sg) && Array.isArray(sg.triggerTargets)) sg.triggerTargets = sg.triggerTargets.filter(x => !drop(x));
        }
    }
}

/** Resolved holder character IDs for an asset (`ps.holders` is authoritative when it is an array). */
export function effectiveHolderIds(it, m = null, ps = undefined) {
    const state = ps === undefined ? getPhotoState(m, it) : ps;
    const list = (state && Array.isArray(state.holders)) ? state.holders : (it && Array.isArray(it.holders) ? it.holders : []);
    const hasCast = castEntries(m).length > 0;
    const out = new Set();
    for (const h of list) {
        const rawUid = isPlain(h) && isCharUid(h.uid) ? h.uid : (typeof h === 'string' && isCharUid(h) ? h : '');
        const rawId = typeof h === 'string' ? h : (isPlain(h) ? h.id : '');
        const byUid = rawUid ? charIdByUid(m, rawUid) : '';
        const id = byUid || (rawUid && hasCast ? '' : (rawId ? resolveCharRef(m, rawId) : ''));
        if (id && id !== 'shared') out.add(id);
    }
    return out;
}

/** Effective per-asset `never` list (`ps.never` is authoritative when it is an array). */
export function effectiveNeverRefs(it, m = null, ps = undefined) {
    const state = ps === undefined ? getPhotoState(m, it) : ps;
    if (state && Array.isArray(state.never)) return state.never;
    return (it && Array.isArray(it.never)) ? it.never : [];
}

/** Resolved effective `revealState` (`'locked'|'held'|'released'`) for display/filtering. */
export function effectiveRevealState(it, m = null, ps = undefined) {
    if (!isPlain(it)) return 'locked';
    const state = ps === undefined ? getPhotoState(m, it) : ps;
    if (state && REVEAL_SET.has(state.revealState)) return state.revealState;
    if (REVEAL_SET.has(it.revealState)) return it.revealState;
    if (it.released) return 'released';
    if (it.defaultRevealState === 'locked' || it.defaultRevealState === 'held') return it.defaultRevealState;
    const hasEv = !!(it.eventId || (Array.isArray(it.eventIds) && it.eventIds.length));
    const hasTr = Array.isArray(it.triggers) && it.triggers.length > 0;
    if (hasEv || it.role === 'event' || hasTr) return 'held';
    return 'released';
}

/* ------------------------------------------------------------------ 6. Photo triggers & onViewed */

function resolveTriggerChars(t, m) {
    if (!isPlain(t) || !m) return t;
    const out = Object.assign({}, t);
    const sw = v => (typeof v === 'string' && v) ? (resolveCharRef(m, v) || v) : v;
    for (const f of ['a', 'b', 'who', 'char']) if (typeof out[f] === 'string') out[f] = sw(out[f]);
    if (out.type === 'phone' && typeof out.to === 'string') out.to = sw(out.to);
    if (Array.isArray(out.ids)) out.ids = [...new Set(out.ids.map(sw).filter(Boolean))];
    return out;
}

export function collectUniqueMediaItems(lib) {
    if (!lib) return [];
    const seen = new Set();
    const out = [];
    const add = it => {
        if (!isPlain(it)) return;
        const k = it.key || it.assetId || it.id;
        if (!k || seen.has(k)) return;
        seen.add(k);
        out.push(it);
    };
    if (Array.isArray(lib.items)) for (const it of lib.items) add(it);
    if (lib.byId instanceof Map) for (const it of lib.byId.values()) add(it);
    return out;
}

/** Evaluate and optionally execute photo triggers (zero AI tokens except `fire-event`). */
export async function runPhotoTriggers(host, { dryRun = false, manual = false } = {}) {
    const m = host.getMem();
    const res = { ok: true, dryRun: !!dryRun, fired: [], matched: [], skipped: [], errors: [] };
    if (!m) return res;
    const candidates = collectUniqueMediaItems(host.lib).filter(it =>
        !it.hidden && !it.dupOf && !it.notHere && it.kind !== 'ignore'
        && it.circuit !== 'other' && it.circuit !== 'inbox' && it.src !== 'sprite'
        && Array.isArray(it.triggers) && it.triggers.length > 0
    );
    if (!candidates.length) return res;
    const alive = host.isAlive || (() => true);
    const env = host.getEnv();
    const nameOf = host.nameOf || (x => x);
    const redact = host.redact || (x => String(x || ''));
    const neverOf = host.neverOf || (() => []);
    const now = Date.now();
    const turn = Number(env.turn) || 0;
    const day = m.clock && m.clock.day != null ? m.clock.day : null;
    let dirty = false;

    for (const it of candidates) {
        if (!alive()) { res.ok = false; res.aborted = true; break; }
        const ps0 = getPhotoState(m, it);
        const once = it.triggerOnce !== false;
        const ref = { key: it.key || '', id: it.id || '', assetId: it.assetId || '' };
        if (once && ps0 && ps0.triggerFired) { res.skipped.push(Object.assign({}, ref, { why: 'already-fired' })); continue; }
        if (!once && !manual && ps0 && ps0.triggerLastTurn != null && ps0.triggerLastTurn === turn) {
            res.skipped.push(Object.assign({}, ref, { why: 'already-this-turn' }));
            continue;
        }
        if (!manual && ps0 && ps0.triggerDelayedUntil != null && turn < Number(ps0.triggerDelayedUntil)) {
            res.skipped.push(Object.assign({}, ref, { why: 'delayed', delayedUntil: Number(ps0.triggerDelayedUntil) }));
            continue;
        }
        const resolvedTr = it.triggers.map(t => resolveTriggerChars(t, m));
        const exp = explainTriggers(resolvedTr, it.triggerMatch === 'any' ? 'any' : 'all', env, { lastTurn: ps0 && ps0.triggerLastTurn != null ? ps0.triggerLastTurn : null }, nameOf);
        if (!exp.items.length || !exp.ok) { res.skipped.push(Object.assign({}, ref, { why: 'triggers-not-met', explain: exp })); continue; }

        const action = ACTION_SET.has(it.triggerAction) ? it.triggerAction : 'unlock';
        const ownerId = resolveAssetOwner(it, m);
        const rawTargets = Array.isArray(it.triggerTargets) && it.triggerTargets.length
            ? it.triggerTargets
            : (ownerId && ownerId !== 'shared' ? [ownerId] : (host.defaultPov ? [host.defaultPov()] : []));
        const nv = new Set([
            ...neverOf(it),
            ...effectiveNeverRefs(it, m, ps0),
        ].map(x => resolveCharRef(m, x)).filter(Boolean));
        const targets = [...new Set(rawTargets.map(t => resolveCharRef(m, t, { requireCast: true })).filter(id => id && !nv.has(id)))];
        const evId = it.triggerEventId || (Array.isArray(it.eventIds) && it.eventIds[0]) || it.eventId || '';

        const matchRow = Object.assign({}, ref, { action, triggerEventId: evId, triggerTargets: targets, explain: exp });
        res.matched.push(matchRow);
        if (dryRun) continue;

        const markFired = ps => {
            ps.triggerFired = true;
            ps.triggerFiredAt = now;
            ps.triggerLastTurn = turn;
            ps.triggerCount = (Number(ps.triggerCount) || 0) + 1;
            delete ps.triggerDelayedUntil;
            dirty = true;
        };
        const safeDesc = redact(String(it.desc || '').replace(/^[^:]*:\s*/, ''), it);
        const safeName = redact(it.title || it.desc || it.id || it.assetId || 'Photo', it);

        if (action === 'unlock') {
            const ps = ensurePhotoState(m, it);
            if (!ps) { res.skipped.push(Object.assign({}, ref, { why: 'no-photo-state' })); continue; }
            ps.revealState = 'released';
            markFired(ps);
            res.fired.push(Object.assign({}, matchRow, { status: 'unlocked' }));
        } else if (action === 'offer-to-ai') {
            const ps = ensurePhotoState(m, it);
            if (!ps) { res.skipped.push(Object.assign({}, ref, { why: 'no-photo-state' })); continue; }
            ps.offeredToAi = true;
            if (effectiveRevealState(it, m, ps) === 'locked') ps.revealState = 'held';
            markFired(ps);
            res.fired.push(Object.assign({}, matchRow, { status: 'offered' }));
        } else if (action === 'deliver-to-roll') {
            if (!targets.length) { res.skipped.push(Object.assign({}, ref, { why: 'no-valid-targets' })); continue; }
            const ps = ensurePhotoState(m, it);
            if (!ps) { res.skipped.push(Object.assign({}, ref, { why: 'no-photo-state' })); continue; }
            const curHolders = normalizeHolders(Array.isArray(ps.holders) ? ps.holders : (it.holders || []), m);
            const stamp = day ? `Day ${day}${m.clock && m.clock.time ? ', ' + m.clock.time : ''}` : '';
            for (const tid of targets) {
                const uid = uidForChar(m, tid);
                if (!curHolders.some(h => h.id === tid || (uid && h.uid === uid))) {
                    curHolders.push(Object.assign({ id: tid, at: now }, uid ? { uid } : {}, day != null ? { day } : {}));
                }
                if (typeof host.addToRoll === 'function') host.addToRoll(tid, it, { caption: safeDesc, stamp });
            }
            ps.holders = curHolders;
            if (effectiveRevealState(it, m, ps) === 'locked') ps.revealState = 'held';
            markFired(ps);
            res.fired.push(Object.assign({}, matchRow, { status: 'delivered', deliveredTo: targets }));
        } else if (action === 'suggest-in-inbox') {
            const ps = ensurePhotoState(m, it);
            if (!ps) { res.skipped.push(Object.assign({}, ref, { why: 'no-photo-state' })); continue; }
            const list = Array.isArray(m.photoSuggestions) ? m.photoSuggestions : (m.photoSuggestions = []);
            const dedupe = it.assetId || it.key || it.id;
            const exists = list.some(x => x && ((it.assetId && x.assetId === it.assetId) || (it.key && x.key === it.key) || (!it.assetId && !it.key && x.photoId === it.id)));
            if (!exists && dedupe) {
                const rawReason = exp.items.filter(x => x.ok).map(x => x.text).join('; ');
                list.push({
                    id: 'psg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                    kind: 'photo',
                    assetId: it.assetId || '', key: it.key || '', photoId: it.id || '',
                    name: cleanText(safeName, 120), desc: cleanText(safeDesc, 240),
                    triggerAction: 'suggest-in-inbox', triggerEventId: evId, triggerTargets: targets,
                    eventIds: Array.isArray(it.eventIds) ? it.eventIds.slice(0, 16) : (it.eventId ? [it.eventId] : []),
                    arcId: it.arcId || '', stage: Number.isInteger(it.stage) ? it.stage : null,
                    reason: cleanText(redact(rawReason, it), 200),
                    at: now, turn, day,
                });
                if (list.length > 50) m.photoSuggestions = list.slice(-50);
            }
            markFired(ps);
            res.fired.push(Object.assign({}, matchRow, { status: exists ? 'already-suggested' : 'suggested' }));
        } else if (action === 'fire-event') {
            const wantEv = normEv(evId);
            const ev = evId && Array.isArray(m.events) ? m.events.find(e => e && (e.id === evId || (wantEv && normEv(e.id) === wantEv))) : null;
            if (!ev) { res.skipped.push(Object.assign({}, ref, { why: 'missing-event', triggerEventId: evId })); continue; }
            if (dirty && typeof host.save === 'function') host.save();
            let evRes;
            try {
                evRes = await host.triggerEvent(ev, { manual, env, source: 'photo-trigger', item: it });
            } catch (e) {
                if (!alive()) { res.ok = false; res.aborted = true; break; }
                res.errors.push(`${it.id || it.key}: ${(e && e.message) || e}`);
                continue;
            }
            if (!alive()) { res.ok = false; res.aborted = true; break; }
            if (evRes && (evRes.ok || evRes.status === 'skipped')) {
                const ps = ensurePhotoState(m, it);
                if (ps) markFired(ps);
                res.fired.push(Object.assign({}, matchRow, { status: evRes.status || 'fired', eventId: ev.id }));
            } else {
                if (evRes && evRes.status === 'delayed' && evRes.delayedUntil != null && Number.isFinite(Number(evRes.delayedUntil))) {
                    const ps = ensurePhotoState(m, it);
                    if (ps) { ps.triggerDelayedUntil = Number(evRes.delayedUntil); dirty = true; }
                }
                res.skipped.push(Object.assign({}, ref, { why: (evRes && evRes.status) || 'event-blocked', eventId: ev.id }));
            }
        }
    }
    if (dirty && alive() && typeof host.onDirty === 'function') host.onDirty();
    return res;
}

const _onViewedEventInFlight = new WeakMap();
function castHasLink(cast, viewerId, otherId) {
    if (!isPlain(cast) || !viewerId || !otherId || !hasOwn(cast, viewerId)) return false;
    const v = cast[viewerId];
    if (!isPlain(v)) return false;
    if (isPlain(v.num) && hasOwn(v.num, otherId) && v.num[otherId]) return true;
    if (isPlain(v.rel) && hasOwn(v.rel, otherId) && v.rel[otherId]) return true;
    if (isPlain(v.nick) && hasOwn(v.nick, otherId) && v.nick[otherId]) return true;
    return false;
}

/** Record that `viewerId` viewed a photo and execute its optional `onViewed` hook. */
export async function applyPhotoViewed(host, idOrKey, viewerId, { dryRun = false } = {}) {
    const m = host.getMem();
    if (!m || !isPlain(m.cast)) return { ok: false, why: 'no-chat' };
    if (!isSafeKey(idOrKey)) return { ok: false, why: 'invalid-photo' };
    if (!isSafeKey(viewerId)) return { ok: false, why: 'invalid-viewer' };
    const vid = resolveCharRef(m, viewerId, { requireCast: true });
    if (!vid || !hasOwn(m.cast, vid) || !isPlain(m.cast[vid])) return { ok: false, why: 'unknown-viewer' };
    const viewer = m.cast[vid];
    const it = host.resolveAsset(idOrKey);
    if (!it) return { ok: false, why: 'not-found' };
    if (it.circuit === 'other') return { ok: false, why: 'other-chat', blocked: true };
    if (it.circuit === 'inbox' || it.folder === INBOX_FOLDER) return { ok: false, why: 'inbox', blocked: true };
    if (it.src === 'sprite') return { ok: false, why: 'sprite', blocked: true };

    const gate = host.pictureGate(it, vid, 'render');
    if (!gate || !gate.ok) return { ok: false, why: (gate && gate.why) || 'blocked', blocked: true };
    const ownerId = resolveAssetOwner(it, m);
    if ((it.share === 'private' || it.share === 'friends') && ownerId !== 'shared') {
        const holders = effectiveHolderIds(it, m);
        if (vid !== ownerId && !holders.has(vid)) {
            const received = typeof host.hasReceived === 'function' ? !!host.hasReceived(it, vid) : false;
            if (it.share === 'private') {
                if (!received) return { ok: false, why: 'private', blocked: true };
            } else {
                const linked = !!(ownerId && (typeof host.viewerHasLink === 'function' ? host.viewerHasLink(vid, ownerId) : castHasLink(m.cast, vid, ownerId)));
                if (!linked && !received) return { ok: false, why: 'friends-only', blocked: true };
            }
        }
    }

    if (!dryRun && !isCharUid(viewer.uid)) viewer.uid = freshCharUid(usedCharUids(m, viewer));
    const viewerUid = isCharUid(viewer.uid) ? viewer.uid : vid;
    const viewerKeys = [...new Set([viewerUid, ...(Array.isArray(viewer.mergedUids) ? viewer.mergedUids : []), vid].filter(isSafeKey))];
    const ps0 = getPhotoState(m, it);
    const alreadyViewed = !!(ps0 && isPlain(ps0.viewedBy) && viewerKeys.some(k => hasOwn(ps0.viewedBy, k)));
    const ov = normalizeOnViewed(it.onViewed);
    const hasSync = !!(ov && ov.enabled && (ov.flag || ov.knows || ov.beat));
    const hasEvent = !!(ov && ov.enabled && ov.eventId);
    const syncAlready = !!(ov && ps0 && (
        (ov.onceGlobal && ps0.onViewedFired)
        || (ov.once !== false && isPlain(ps0.onViewedBy) && viewerKeys.some(k => hasOwn(ps0.onViewedBy, k)))
    ));
    const eventAlready = !!(ov && ps0 && (
        (ov.onceGlobal && ps0.onViewedEventFired)
        || (ov.once !== false && isPlain(ps0.onViewedEventBy) && viewerKeys.some(k => hasOwn(ps0.onViewedEventBy, k)))
    ));
    const shouldRunSync = hasSync && !syncAlready;
    const shouldRunEvent = hasEvent && !eventAlready;
    const effects = { flag: '', knows: false, knowsAbout: '', beat: '', eventId: '', eventStatus: '' };
    const aboutId = (ov && ov.knowsAbout) ? resolveCharRef(m, ov.knowsAbout, { requireCast: true }) : '';

    if (dryRun) {
        if (shouldRunSync) {
            if (ov.flag) effects.flag = ov.flag;
            if (ov.knows) { effects.knows = true; effects.knowsAbout = (aboutId && aboutId !== vid) ? aboutId : ''; }
            if (ov.beat) effects.beat = ov.beat;
        }
        if (shouldRunEvent) { effects.eventId = ov.eventId; effects.eventStatus = 'would-trigger'; }
        return { ok: true, dryRun: true, assetId: it.assetId || '', key: it.key || '', viewer: vid, viewerUid, alreadyViewed, hookFired: false, hookWouldFire: shouldRunSync || shouldRunEvent, effects };
    }

    const alive = host.isAlive || (() => true);
    const now = Date.now();
    const turn = Number(m.turn) || 0;
    const day = m.clock && m.clock.day != null ? m.clock.day : null;
    const sk = photoStateKey(it);
    const ps = ensurePhotoState(m, it);
    if (!ps) return { ok: false, why: 'no-photo-state' };
    if (!isPlain(ps.viewedBy)) ps.viewedBy = {};
    ps.viewedBy[viewerUid] = { at: now, turn, day };

    if (shouldRunSync) {
        if (!isPlain(ps.onViewedBy)) ps.onViewedBy = {};
        ps.onViewedBy[viewerUid] = { at: now, turn, day };
        ps.onViewedFired = true;
        if (ov.flag && isSafeKey(ov.flag)) {
            if (!Array.isArray(m.flags)) m.flags = [];
            if (!m.flags.includes(ov.flag)) m.flags.push(ov.flag);
            if (isPlain(m.appFlags) && hasOwn(m.appFlags, ov.flag) && !m.appFlags[ov.flag]) {
                m.appFlags[ov.flag] = true;
            }
            effects.flag = ov.flag;
        }
        if (ov.knows) {
            if (typeof host.learn === 'function') host.learn(vid, ov.knows, 'photo:' + sk);
            if (aboutId && aboutId !== vid && isSafeKey(aboutId) && hasOwn(m.cast, aboutId)) {
                if (!isPlain(viewer.knows)) viewer.knows = {};
                const list = Array.isArray(viewer.knows[aboutId]) ? viewer.knows[aboutId] : (viewer.knows[aboutId] = []);
                const norm = ov.knows.toLowerCase();
                if (!list.some(k => k && String(k.text || '').trim().toLowerCase() === norm)) {
                    list.push(Object.assign({ text: ov.knows, with: [vid], from: 'photo:' + sk }, day != null ? { day } : {}));
                    viewer.knows[aboutId] = list.slice(-20);
                }
                effects.knowsAbout = aboutId;
            }
            effects.knows = true;
        }
        if (ov.beat && typeof host.queueBeat === 'function') {
            host.queueBeat({ kind: 'photo', by: vid, text: ov.beat, chars: [vid], knowers: [vid] });
            effects.beat = ov.beat;
        }
    }
    if (typeof host.save === 'function') host.save();

    let eventDone = false;
    if (shouldRunEvent && alive()) {
        const wantEv = normEv(ov.eventId);
        const ev = Array.isArray(m.events) ? m.events.find(e => e && (e.id === ov.eventId || (wantEv && normEv(e.id) === wantEv))) : null;
        if (ev && typeof host.triggerEvent === 'function') {
            let flight = _onViewedEventInFlight.get(m);
            if (!flight) { flight = new Set(); _onViewedEventInFlight.set(m, flight); }
            const flightKey = `${sk}|${ov.onceGlobal ? '*' : viewerUid}`;
            if (flight.has(flightKey)) {
                effects.eventId = ev.id;
                effects.eventStatus = 'in-flight';
            } else {
                flight.add(flightKey);
                let evRes = null;
                let threw = false;
                try {
                    evRes = await host.triggerEvent(ev, { manual: false, source: 'photo-viewed', item: it, viewerId: vid });
                } catch (e) {
                    threw = true;
                    if (!alive()) return { ok: false, aborted: true, why: 'chat-changed' };
                    effects.eventId = ev.id;
                    effects.eventStatus = 'failed';
                } finally {
                    flight.delete(flightKey);
                }
                if (!alive()) return { ok: false, aborted: true, why: 'chat-changed' };
                if (!threw) {
                    effects.eventId = ev.id;
                    effects.eventStatus = (evRes && evRes.status) || (evRes && evRes.ok ? 'fired' : 'blocked');
                    if (evRes && (evRes.ok || evRes.status === 'skipped')) {
                        if (!isPlain(ps.onViewedEventBy)) ps.onViewedEventBy = {};
                        ps.onViewedEventBy[viewerUid] = { at: Date.now(), turn, day };
                        ps.onViewedEventFired = true;
                        eventDone = true;
                        if (typeof host.save === 'function') host.save();
                    } else if (evRes && evRes.status === 'delayed' && typeof host.save === 'function') {
                        host.save();
                    }
                }
            }
        } else {
            effects.eventId = ov.eventId;
            effects.eventStatus = 'missing-event';
        }
    }
    return { ok: true, assetId: it.assetId || '', key: it.key || '', viewer: vid, viewerUid, alreadyViewed, hookFired: shouldRunSync || eventDone, effects };
}

/* ------------------------------------------------------------------ 7. Virtual folder tree & filtering */

const TREE_CATEGORIES = [
    ['characters', 'Characters'],
    ['events', 'Events & Triggers'],
    ['apps', 'Apps'],
    ['world', 'World & Scenes'],
    ['ui', 'UI & Avatars'],
    ['shared', 'Shared'],
    ['inbox', 'Inbox'],
];
const CAT_SET = new Set(TREE_CATEGORIES.map(([k]) => k));

function itemTreeScope(it) {
    if (it.circuit === 'library' || it.folder === LIB_FOLDER) return 'library';
    if (it.circuit === 'inbox' || it.folder === INBOX_FOLDER) return 'chat';
    if (it.circuit === 'chat') return 'chat';
    if (it.scope === 'library' || it.scope === 'story') return 'library';
    return 'chat';
}

function itemVirtualPath(it, m) {
    const vp = (it.virtualPathCustom && sanitizeVirtualPath(it.virtualPath))
        || (it.virtualPath && !it.ownerUid ? sanitizeVirtualPath(it.virtualPath) : '')
        || (it.virtualPath && it.virtualPathCustom !== false ? sanitizeVirtualPath(it.virtualPath) : '')
        || defaultVirtualPath(it, m);
    const first = vp.split('/')[0];
    return CAT_SET.has(first) ? vp : `shared/${vp}`.replace(/\/+$/g, '');
}

function isHiddenMysteryChar(c) {
    return !!(isPlain(c) && (c.hideFromMe === true || (c.kind === 'mystery' && isPlain(c.mystery) && c.mystery.hideFromMe && !c.mystery.revealed)));
}

function defaultRedactLabel(m, text, aboutId = '') {
    const raw = String(text == null ? '' : text);
    if (!raw.trim() || !isPlain(m) || !isPlain(m.cast)) return raw;
    const spaced = raw.replace(/[_/\\+.:-]+/g, ' ').replace(/\s+/g, ' ').trim();
    const samples = spaced && spaced !== raw ? [raw, spaced] : [raw];
    for (const sample of samples) {
        const flat = sample.replace(/<\/?(?:think|filter)\b[^>]*>/gi, ' ').replace(/[<>]/g, ' ');
        if (detectSecretLeaks(flat, m.cast, { isPublic: true }).length) return REDACTED_LABEL;
        const low = sample.toLowerCase();
        for (const [id, c] of Object.entries(m.cast)) {
            if (!isPlain(c)) continue;
            if (secretOf(c) && (isSecretName(c, sample) || containsSecretName(c, sample))) return REDACTED_LABEL;
            if (!isHiddenMysteryChar(c) || !isPlain(c.mystery)) continue;
            const y = c.mystery;
            for (const k of ['truth', 'motive', 'endgame', 'knows', 'nextHint']) {
                const v = String(y[k] || '').trim().toLowerCase();
                if (v.length >= 3 && low.includes(v)) return REDACTED_LABEL;
            }
            if (aboutId && (aboutId === id || aboutId === c.id)) {
                const lid = String(y.linkedTo || '').trim();
                if (lid.length >= 2 && wordMatch(sample, lid)) return REDACTED_LABEL;
                const lc = lid && isSafeKey(lid) && hasOwn(m.cast, lid) ? m.cast[lid] : null;
                if (lc && lc.name && String(lc.name).trim().length >= 2 && wordMatch(sample, String(lc.name).trim())) return REDACTED_LABEL;
            }
        }
    }
    return raw;
}

/** Build the layered virtual folder tree (`Chat` and/or `Library`) with descendant counts. */
export function buildVirtualTree(items, { m = null, scope = 'all', includeHidden = false, spoilerSafe = true, redact = null } = {}) {
    const wantScopes = scope === 'chat' ? ['chat'] : scope === 'library' ? ['library'] : ['chat', 'library'];
    const byPath = Object.create(null);
    const makeNode = (sc, key, label, path) => {
        const fullPath = path ? `${sc}/${path}` : sc;
        const node = { id: fullPath, key, label, scope: sc, path, fullPath, count: 0, directCount: 0, children: [] };
        byPath[fullPath] = node;
        return node;
    };
    const roots = wantScopes.map(sc => {
        const root = makeNode(sc, sc, sc === 'chat' ? 'Chat' : 'Library', '');
        for (const [ck, label] of TREE_CATEGORIES) root.children.push(makeNode(sc, ck, label, ck));
        return root;
    });
    const rootMap = new Map(roots.map(r => [r.scope, r]));
    const labelFor = (parentPath, seg) => {
        const charSeg = parentPath === 'characters' ? seg : (parentPath.startsWith('characters/') ? parentPath.split('/')[1] : '');
        let raw = seg;
        if (parentPath === 'characters' && m && isPlain(m.cast) && isSafeKey(seg) && hasOwn(m.cast, seg) && m.cast[seg]) {
            const c = m.cast[seg];
            if (spoilerSafe !== false && isHiddenMysteryChar(c)) return HIDDEN_MYSTERY_LABEL;
            if (c.name) raw = String(c.name);
        }
        if (spoilerSafe === false) return raw;
        if (typeof redact === 'function') {
            const out = redact(raw, { parentPath, seg, aboutId: charSeg });
            if (out !== raw) return out;
            const spaced = raw.replace(/[_/\\+.:-]+/g, ' ').replace(/\s+/g, ' ').trim();
            if (spaced && spaced !== raw) {
                const outS = redact(spaced, { parentPath, seg, aboutId: charSeg });
                if (outS !== spaced) return outS;
            }
            return raw;
        }
        return defaultRedactLabel(m, raw, charSeg);
    };
    let total = 0;
    for (const it of Array.isArray(items) ? items : []) {
        if (!isPlain(it) || it.circuit === 'other' || it.src === 'sprite') continue;
        if (!includeHidden && (it.hidden || it.kind === 'ignore')) continue;
        const sc = itemTreeScope(it);
        const root = rootMap.get(sc);
        if (!root) continue;
        const vp = itemVirtualPath(it, m);
        const segs = vp.split('/').filter(Boolean);
        root.count++;
        total++;
        let cur = root;
        let acc = '';
        for (let i = 0; i < segs.length; i++) {
            const seg = segs[i];
            const prev = acc;
            acc = acc ? `${acc}/${seg}` : seg;
            let child = cur.children.find(c => c.key === seg);
            if (!child) {
                child = makeNode(sc, seg, labelFor(prev, seg), acc);
                cur.children.push(child);
            }
            child.count++;
            if (i === segs.length - 1) child.directCount++;
            cur = child;
        }
    }
    const sortDeep = node => {
        for (const ch of node.children) {
            ch.children.sort((a, b) => a.label.localeCompare(b.label));
            sortDeep(ch);
        }
    };
    for (const r of roots) sortDeep(r);
    return { scope, roots, total, byPath };
}

/** Filter assets by status (`all|locked|armed|released|unused|duplicates`), folder, scope, and query. */
export function filterAssets(items, {
    status = 'all', folder = '', query = '', scope = 'all',
    m = null, usedIds = null, kind = '', bucket = '', owner = '',
    includeHidden = false, includeNotes = false,
} = {}) {
    const list = (Array.isArray(items) ? items : []).filter(it =>
        isPlain(it) && it.circuit !== 'other' && it.src !== 'sprite'
        && (includeHidden || (!it.hidden && it.kind !== 'ignore'))
    );
    const hashCounts = new Map();
    if (status === 'duplicates') {
        for (const it of list) {
            const h = String(it.sha256 || it.hash || '').toLowerCase();
            if (h) hashCounts.set(h, (hashCounts.get(h) || 0) + 1);
        }
    }
    const usedSet = new Set();
    if (usedIds instanceof Map) {
        for (const [k, v] of usedIds.entries()) {
            if (!v) continue;
            if (Array.isArray(v) && !v.length) continue;
            if ((v instanceof Set || v instanceof Map) && !v.size) continue;
            if (typeof v === 'number' && !(v > 0)) continue;
            usedSet.add(String(k).toLowerCase());
        }
    } else if (usedIds instanceof Set || Array.isArray(usedIds)) for (const k of usedIds) usedSet.add(String(k).toLowerCase());

    const rawFolder = sanitizeVirtualPath(folder);
    let folderScope = '';
    let folderPath = rawFolder;
    if (rawFolder === 'chat' || rawFolder === 'library') { folderScope = rawFolder; folderPath = ''; }
    else if (rawFolder.startsWith('chat/')) { folderScope = 'chat'; folderPath = rawFolder.slice(5); }
    else if (rawFolder.startsWith('library/')) { folderScope = 'library'; folderPath = rawFolder.slice(8); }

    const q = String(query || '').trim().toLowerCase();
    const wantOwner = owner ? resolveCharRef(m, owner) : '';
    return list.filter(it => {
        const sc = itemTreeScope(it);
        if (scope !== 'all' && sc !== scope) return false;
        if (folderScope && sc !== folderScope) return false;
        const vp = itemVirtualPath(it, m);
        if (folderPath && vp !== folderPath && !vp.startsWith(folderPath + '/')) return false;
        if (kind && String(it.kind || '').toLowerCase() !== String(kind).toLowerCase()) return false;
        const b = inferBucket(it);
        if (bucket && b !== bucket) return false;
        const ownerId = resolveAssetOwner(it, m);
        const subjIds = resolveAssetSubjects(it, m);
        if (wantOwner && ownerId !== wantOwner && !subjIds.includes(wantOwner)) return false;

        const ps = getPhotoState(m, it);
        const st = effectiveRevealState(it, m, ps);
        const hasTr = Array.isArray(it.triggers) && it.triggers.length > 0;
        const trActive = hasTr && !(it.triggerOnce !== false && ps && ps.triggerFired);
        if (status === 'locked' && st !== 'locked') return false;
        if (status === 'armed' && !(trActive || ((Number(it.notBefore) || 0) > 0 && st !== 'released') || st === 'held')) return false;
        if (status === 'released' && st !== 'released') return false;
        if (status === 'unused') {
            const keys = [it.id, it.assetId, it.key, ...(Array.isArray(it.aliases) ? it.aliases : [])].filter(Boolean).map(x => String(x).toLowerCase());
            if (keys.some(k => usedSet.has(k))) return false;
        }
        if (status === 'duplicates') {
            const h = String(it.sha256 || it.hash || '').toLowerCase();
            if (!it.dupOf && !(h && (hashCounts.get(h) || 0) > 1)) return false;
        }
        if (q) {
            const hay = [
                it.id, it.assetId, it.file, it.desc, it.kind, b, ownerId, vp, it.appId, it.arcId, it.eventId,
                ...(Array.isArray(it.eventIds) ? it.eventIds : []),
                ...(Array.isArray(it.tags) ? it.tags : []),
                ...(Array.isArray(it.situation) ? it.situation : (it.situation ? [it.situation] : [])),
                ...(Array.isArray(it.aliases) ? it.aliases : []),
                ...subjIds,
                includeNotes ? it.narrativeNote : '',
            ].filter(Boolean).join(' ').toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });
}

/* ------------------------------------------------------------------ 8. Zero-dep store-only ZIP writer */

let _crcTable = null;
export function crc32(input) {
    if (!_crcTable) {
        _crcTable = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let c = i;
            for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            _crcTable[i] = c >>> 0;
        }
    }
    const u8 = input instanceof Uint8Array
        ? input
        : (ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : new Uint8Array(input));
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = _crcTable[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}

function dosDateTime(input) {
    const d = input instanceof Date ? input : (input != null ? new Date(input) : new Date());
    const valid = !Number.isNaN(d.getTime());
    const yr = valid ? Math.max(1980, Math.min(2107, d.getUTCFullYear())) : 2026;
    const mo = valid ? d.getUTCMonth() + 1 : 1;
    const dy = valid ? d.getUTCDate() : 1;
    const hr = valid ? d.getUTCHours() : 0;
    const mn = valid ? d.getUTCMinutes() : 0;
    const sc = valid ? Math.floor(d.getUTCSeconds() / 2) : 0;
    return {
        time: ((hr << 11) | (mn << 5) | sc) & 0xFFFF,
        date: (((yr - 1980) << 9) | (mo << 5) | dy) & 0xFFFF,
    };
}

/** Sanitize (or strictly reject traversal/control chars in) a ZIP entry path. */
export function sanitizeZipPath(raw, { rejectUnsafe = false } = {}) {
    if (typeof raw !== 'string') {
        if (rejectUnsafe) throw new Error('Refused unsafe ZIP path: empty.');
        return '';
    }
    if (/[\x00-\x1f\x7f]/.test(raw) && rejectUnsafe) {
        throw new Error('Refused unsafe ZIP path (control character).');
    }
    const norm = raw.replace(/[\x00-\x1f\x7f]+/g, '').replace(/\\/g, '/');
    const rawSegs = norm.split('/');
    if (rejectUnsafe && rawSegs.some(s => s.trim() === '..')) {
        throw new Error(`Refused unsafe ZIP path (path traversal): ${raw.slice(0, 80)}`);
    }
    const segs = [];
    for (let i = 0; i < rawSegs.length; i++) {
        const s = rawSegs[i].trim();
        if (!s || s === '.' || s === '..') continue;
        if (!segs.length && /^[a-zA-Z]:$/.test(s)) continue;
        segs.push(s);
    }
    const out = segs.join('/');
    if (!out && rejectUnsafe) throw new Error('Refused unsafe ZIP path: resolves to empty.');
    return out;
}

function dedupeZipPath(path, seen, { commit = true } = {}) {
    const low = path.toLowerCase();
    if (!seen.has(low)) { if (commit) seen.add(low); return path; }
    const slash = path.lastIndexOf('/');
    const dir = slash >= 0 ? path.slice(0, slash + 1) : '';
    const file = slash >= 0 ? path.slice(slash + 1) : path;
    const dot = file.lastIndexOf('.');
    const stem = dot > 0 ? file.slice(0, dot) : file;
    const ext = dot > 0 ? file.slice(dot) : '';
    let n = 2;
    while (seen.has(`${dir}${stem}-${n}${ext}`.toLowerCase())) n++;
    const next = `${dir}${stem}-${n}${ext}`;
    if (commit) seen.add(next.toLowerCase());
    return next;
}

/**
 * Build a valid PKZIP archive (method 0 STORE, CRC-32, UTF-8 bit 11, EOCD) with zero dependencies.
 * `entries`: `[{ path|name, data: Uint8Array|ArrayBuffer|string, mtime? }]`. Returns `Uint8Array`.
 */
export function buildStoreZip(entries, { maxBytes = DEFAULT_ZIP_MAX_BYTES, rejectUnsafe = true } = {}) {
    if (!Array.isArray(entries)) throw new Error('ZIP entries must be an array.');
    if (entries.length > 65534) throw new Error('ZIP exceeds maximum 65534 entries.');
    const limit = Math.min(0xFFFFFFFE, Math.max(22, Number.isFinite(Number(maxBytes)) ? Number(maxBytes) : DEFAULT_ZIP_MAX_BYTES));
    const enc = new TextEncoder();
    const seen = new Set();
    const prepared = [];
    let localTotal = 0;
    let cdTotal = 0;

    for (const entry of entries) {
        if (!isPlain(entry)) throw new Error('Invalid ZIP entry.');
        const clean = sanitizeZipPath(entry.path ?? entry.name ?? '', { rejectUnsafe });
        if (!clean) continue;
        const path = dedupeZipPath(clean, seen);
        const nameBytes = enc.encode(path);
        if (nameBytes.length > 65535) throw new Error('ZIP entry filename exceeds 65535 bytes.');
        const d = entry.data;
        const data = typeof d === 'string'
            ? enc.encode(d)
            : (d instanceof Uint8Array ? d : (ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : (d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(0))));
        const nextTotal = localTotal + 30 + nameBytes.length + data.length + cdTotal + 46 + nameBytes.length + 22;
        if (nextTotal > limit) throw new Error(`ZIP exceeds maxBytes limit (${limit}).`);
        const dt = dosDateTime(entry.mtime);
        prepared.push({ nameBytes, data, crc: crc32(data), time: dt.time, date: dt.date, offset: localTotal });
        localTotal += 30 + nameBytes.length + data.length;
        cdTotal += 46 + nameBytes.length;
    }

    const out = new Uint8Array(localTotal + cdTotal + 22);
    const dv = new DataView(out.buffer);
    let pos = 0;
    for (const p of prepared) {
        dv.setUint32(pos, 0x04034B50, true);
        dv.setUint16(pos + 4, 20, true);
        dv.setUint16(pos + 6, 0x0800, true); // UTF-8 flag (bit 11)
        dv.setUint16(pos + 8, 0, true);      // STORE
        dv.setUint16(pos + 10, p.time, true);
        dv.setUint16(pos + 12, p.date, true);
        dv.setUint32(pos + 14, p.crc, true);
        dv.setUint32(pos + 18, p.data.length, true);
        dv.setUint32(pos + 22, p.data.length, true);
        dv.setUint16(pos + 26, p.nameBytes.length, true);
        dv.setUint16(pos + 28, 0, true);
        out.set(p.nameBytes, pos + 30);
        out.set(p.data, pos + 30 + p.nameBytes.length);
        pos += 30 + p.nameBytes.length + p.data.length;
    }
    const cdOffset = pos;
    for (const p of prepared) {
        dv.setUint32(pos, 0x02014B50, true);
        dv.setUint16(pos + 4, 20, true);
        dv.setUint16(pos + 6, 20, true);
        dv.setUint16(pos + 8, 0x0800, true);
        dv.setUint16(pos + 10, 0, true);
        dv.setUint16(pos + 12, p.time, true);
        dv.setUint16(pos + 14, p.date, true);
        dv.setUint32(pos + 16, p.crc, true);
        dv.setUint32(pos + 20, p.data.length, true);
        dv.setUint32(pos + 24, p.data.length, true);
        dv.setUint16(pos + 28, p.nameBytes.length, true);
        dv.setUint16(pos + 30, 0, true);
        dv.setUint16(pos + 32, 0, true);
        dv.setUint16(pos + 34, 0, true);
        dv.setUint16(pos + 36, 0, true);
        dv.setUint32(pos + 38, 0, true);
        dv.setUint32(pos + 42, p.offset, true);
        out.set(p.nameBytes, pos + 46);
        pos += 46 + p.nameBytes.length;
    }
    dv.setUint32(pos, 0x06054B50, true);
    dv.setUint16(pos + 4, 0, true);
    dv.setUint16(pos + 6, 0, true);
    dv.setUint16(pos + 8, prepared.length, true);
    dv.setUint16(pos + 10, prepared.length, true);
    dv.setUint32(pos + 12, cdTotal, true);
    dv.setUint32(pos + 16, cdOffset, true);
    dv.setUint16(pos + 20, 0, true);
    return out;
}

const TRIG_ENUM_KEYS = new Set(['type', 'op', 'mode', 'field', 'change', 'unit', 'season', 'what']);

/** Export this chat's and/or library's media into a nested-folder store-only ZIP (never other chats or secrets). */
export async function exportMediaZipWith(host, { scope = 'chat', includeManifest = true, maxBytes = DEFAULT_ZIP_MAX_BYTES } = {}) {
    const m = host.getMem();
    const storeId = host.storeId || '';
    const myChatFolder = storeId ? chatFolder(storeId) : '';
    const redact = host.redact || ((x, it) => defaultRedactLabel(m, x, resolveAssetOwner(it, m)));
    const checkRedacted = (val, it, { rejectMalformed = false } = {}) => {
        const raw = String(val == null ? '' : val);
        if (!raw) return { text: '', leaked: false };
        const r0 = redact(raw, it);
        if (r0 !== raw) return { text: r0, leaked: true };
        let dec = raw;
        if (raw.includes('%')) {
            try { dec = decodeURIComponent(raw); } catch (e) {
                if (rejectMalformed) return { text: REDACTED_LABEL, leaked: true };
                dec = raw;
            }
            if (dec !== raw) {
                const r1 = redact(dec, it);
                if (r1 !== dec) return { text: r1, leaked: true };
            }
        }
        const spaced = splitCamel(dec).replace(/[_/\\+.:-]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (spaced && spaced !== dec && spaced !== raw) {
            const r2 = redact(spaced, it);
            if (r2 !== spaced) return { text: r2, leaked: true };
        }
        return { text: raw, leaked: false };
    };
    const redactSafe = (val, it) => checkRedacted(val, it).text;
    const redactTrigger = (tr, it) => {
        if (!isPlain(tr)) return tr;
        const out = {};
        for (const [k, v] of Object.entries(tr)) {
            if (BAD_KEYS.has(k)) continue;
            if (typeof v === 'string' && !TRIG_ENUM_KEYS.has(k)) out[k] = redactSafe(v, it);
            else if (Array.isArray(v) && k === 'ids') out[k] = v.map(x => typeof x === 'string' ? redactSafe(x, it) : x);
            else out[k] = cloneSanitized(v);
        }
        return out;
    };
    const redactOnViewed = (ov, it) => {
        if (!isPlain(ov)) return null;
        return Object.assign({}, ov, {
            flag: redactSafe(ov.flag, it),
            knows: redactSafe(ov.knows, it),
            knowsAbout: redactSafe(ov.knowsAbout, it),
            eventId: redactSafe(ov.eventId, it),
            beat: redactSafe(ov.beat, it),
        });
    };
    const limit = Math.min(0xFFFFFFFE, Math.max(1024, Number.isFinite(Number(maxBytes)) ? Number(maxBytes) : DEFAULT_ZIP_MAX_BYTES));
    const wantChat = scope === 'chat' || scope === 'all';
    const wantLib = scope === 'library' || scope === 'all';
    const entries = [];
    const manifestAssets = [];
    const skipped = [];
    const seenPaths = new Set();
    const enc = new TextEncoder();
    const exportedAt = new Date().toISOString();
    const emptyManifest = includeManifest ? JSON.stringify({
        schema: 'phonesim-media-export/v1', v: MANIFEST_VERSION, scope, exportedAt, count: 0, assets: [],
    }, null, 2) : '';
    const manifestHeaderBytes = includeManifest ? (76 + enc.encode('manifest.json').length * 2 + enc.encode(emptyManifest).length + 32) : 0;
    let usedBytes = 22 + manifestHeaderBytes;

    for (const it of collectUniqueMediaItems(host.lib)) {
        if (it.dupOf || it.src === 'sprite') continue;
        const pk = splitKey(it.key || it.url);
        if (!pk || !safePath(it.key || it.url)) continue;
        const isChat = !!(myChatFolder && pk.folder === myChatFolder);
        const isLib = pk.folder === LIB_FOLDER;
        if (!((wantChat && isChat) || (wantLib && isLib))) continue;
        if (!RASTER_EXT_RE.test(pk.file)) { skipped.push({ key: it.key, reason: 'unsupported-format' }); continue; }
        if (entries.length + (includeManifest ? 1 : 0) >= 65534) { skipped.push({ key: it.key, reason: 'exceeds-max-entries' }); continue; }
        const canonKey = keyOf(pk.folder, pk.file);
        const vr = await verifyImage(canonKey, '', { maxBytes: limit });
        if (!vr.ok) {
            const reason = /exceeds maxBytes/i.test(vr.error || '') ? 'exceeds-max-bytes' : (vr.error || 'unreadable');
            skipped.push({ key: it.key, reason });
            continue;
        }
        const meta = normalizeAssetMeta(Object.assign({}, it, { sha256: vr.hash, bytes: vr.size }), { m, folder: pk.folder });
        const rawVp = itemVirtualPath(it, m);
        const vpSegs = rawVp.split('/').filter(Boolean);
        const safeVp = vpSegs.map((seg, idx) => {
            if (idx === 1 && vpSegs[0] === 'characters' && m && isPlain(m.cast) && isSafeKey(seg) && hasOwn(m.cast, seg) && isHiddenMysteryChar(m.cast[seg])) return 'hidden-mystery';
            return checkRedacted(seg, it).leaked ? 'redacted' : seg;
        }).join('/') || 'shared';
        const fileExt = normalizeRasterExt(pk.file.split('.').pop(), { fallback: 'png' });
        const fileLeaked = checkRedacted(pk.file, it).leaked || checkRedacted(pk.file.replace(RASTER_EXT_RE, ''), it).leaked;
        const safeFile = fileLeaked ? canonicalFileName({ bucket: meta.bucket, kind: meta.kind, desc: 'item', hash: vr.hash, ext: fileExt, m }) : pk.file;
        const rawPath = `${scope === 'all' ? (isLib ? 'library/' : 'chat/') : ''}${safeVp}/${safeFile}`;
        const cleanPath = sanitizeZipPath(rawPath, { rejectUnsafe: false });
        if (!cleanPath) { skipped.push({ key: it.key, reason: 'invalid-path' }); continue; }
        const archivePath = dedupeZipPath(cleanPath, seenPaths, { commit: false });
        const entryOverhead = 76 + enc.encode(archivePath).length * 2;
        let manifestRow = null;
        let rowBytes = 0;
        if (includeManifest) {
            const safeId = it.id ? (checkRedacted(it.id, it).leaked ? (meta.assetId || 'redacted') : String(it.id)) : '';
            const safeTags = [...new Set(meta.tags.map(t => redactSafe(t, it)).filter(Boolean))];
            const safeAliases = meta.aliases.filter(a => !checkRedacted(a, it, { rejectMalformed: true }).leaked);
            manifestRow = {
                assetId: meta.assetId, sha256: meta.sha256, bytes: vr.size,
                scope: isLib ? 'library' : 'chat', bucket: meta.bucket,
                virtualPath: safeVp, archivePath, file: safeFile, id: safeId,
                kind: meta.kind, desc: redactSafe(meta.desc, it), narrativeNote: redactSafe(meta.narrativeNote, it),
                share: meta.share, tags: safeTags, aliases: safeAliases,
                ownerUid: meta.ownerUid, subjects: meta.subjects.map(s => isCharUid(s) ? s : redactSafe(s, it)),
                appId: redactSafe(meta.appId, it),
                eventIds: meta.eventIds.map(e => redactSafe(e, it)),
                arcId: redactSafe(meta.arcId, it), stage: meta.stage,
                triggers: meta.triggers.map(tr => redactTrigger(tr, it)),
                triggerMatch: meta.triggerMatch, triggerAction: meta.triggerAction,
                triggerEventId: redactSafe(meta.triggerEventId, it),
                triggerTargets: meta.triggerTargets.map(t => isCharUid(t) ? t : redactSafe(t, it)),
                triggerOnce: meta.triggerOnce,
                onViewed: redactOnViewed(meta.onViewed, it),
                revealState: effectiveRevealState(it, m),
            };
            const rowJson = JSON.stringify(manifestRow, null, 2);
            const lineCount = rowJson.split('\n').length;
            rowBytes = enc.encode(rowJson).length + lineCount * 4 + 2;
        }
        if (usedBytes + vr.size + entryOverhead + rowBytes > limit) { skipped.push({ key: it.key, reason: 'exceeds-max-bytes' }); continue; }
        const data = new Uint8Array(await vr.blob.arrayBuffer());
        if (usedBytes + data.length + entryOverhead + rowBytes > limit) { skipped.push({ key: it.key, reason: 'exceeds-max-bytes' }); continue; }
        seenPaths.add(archivePath.toLowerCase());
        entries.push({ path: archivePath, data });
        usedBytes += data.length + entryOverhead + rowBytes;
        if (manifestRow) {
            manifestRow.bytes = data.length;
            manifestAssets.push(manifestRow);
        }
    }
    if (includeManifest) {
        const manifestJson = JSON.stringify({
            schema: 'phonesim-media-export/v1', v: MANIFEST_VERSION, scope,
            exportedAt, count: manifestAssets.length,
            assets: manifestAssets,
        }, null, 2);
        entries.push({ path: 'manifest.json', data: manifestJson });
    }
    let zipBytes;
    try {
        zipBytes = buildStoreZip(entries, { maxBytes: limit, rejectUnsafe: false });
    } catch (e) {
        return { ok: false, blob: null, bytes: 0, count: 0, skipped, filename: '', error: String((e && e.message) || e) };
    }
    const label = scope === 'library' ? 'library' : (segSlug(storeId || (m && m.chatId) || 'chat', 32) || 'chat');
    const filename = `phonesim-media-${label}${scope === 'all' ? '-all' : ''}.zip`;
    return {
        ok: true,
        blob: new Blob([zipBytes], { type: 'application/zip' }),
        bytes: zipBytes.byteLength,
        count: entries.length - (includeManifest ? 1 : 0),
        skipped,
        filename,
    };
}

/* ------------------------------------------------------------------ 9. Storage health, safe migration & rebuild */

/** True when a picture-store folder is registered or referenced by more than one SillyTavern chat (shared branch). */
export function isSharedBranchStore(store, storeId) {
    if (!isPlain(store) || !isSafeKey(storeId)) return false;
    const refs = new Set();
    if (isPlain(store.registry) && hasOwn(store.registry, storeId)) {
        const row = store.registry[storeId];
        if (isPlain(row)) {
            for (const x of [...(Array.isArray(row.files) ? row.files : []), row.file]) {
                if (typeof x === 'string' && x.trim()) refs.add(x.trim());
            }
        }
    }
    if (refs.size > 1) return true;
    if (isPlain(store.files)) {
        const dir = chatFolder(storeId);
        for (const [k, f] of Object.entries(store.files)) {
            if (!isPlain(f) || !Array.isArray(f.refs)) continue;
            const pk = splitKey(k);
            if (!pk || pk.folder !== dir) continue;
            const fRefs = new Set();
            for (const r of f.refs) {
                if (typeof r === 'string' && r.trim() && r !== 'library' && r !== 'chat') fRefs.add(r.trim());
            }
            if (fRefs.size > 1) return true;
            for (const r of fRefs) if (r !== storeId) refs.add(r);
            if (refs.size > 1) return true;
        }
    }
    return false;
}

async function fileExists(name, headers) {
    if (!isSafeAssetFileName(name)) return false;
    try {
        const r = await fetch(`/user/files/${encodeURIComponent(name)}?t=${Date.now()}`, { method: 'HEAD', cache: 'no-store', headers });
        if (r && r.status === 405) {
            const g = await fetch(`/user/files/${encodeURIComponent(name)}?t=${Date.now()}`, { cache: 'no-store', headers });
            return !!(g && g.ok);
        }
        return !!(r && r.ok);
    } catch (e) { return false; }
}

async function listDiskFolders(headers) {
    const map = new Map();
    const errors = [];
    const failedFolders = new Set();
    let folders;
    try {
        const r = await fetch('/api/images/folders', { method: 'POST', headers, body: '{}' });
        if (!r || !r.ok) {
            errors.push(`Could not list image folders (HTTP ${r ? r.status : 0}).`);
            return { map, ok: false, errors, failedFolders };
        }
        const raw = await r.json();
        if (!Array.isArray(raw)) {
            errors.push('Could not list image folders (unexpected response).');
            return { map, ok: false, errors, failedFolders };
        }
        folders = raw.map(String).filter(f => /^PhoneSim_/.test(f));
    } catch (e) {
        errors.push(`Could not list image folders: ${(e && e.message) || e}`);
        return { map, ok: false, errors, failedFolders };
    }
    await Promise.all(folders.map(async f => {
        try {
            const lr = await fetch('/api/images/list', { method: 'POST', headers, body: JSON.stringify({ folder: f }) });
            if (!lr || !lr.ok) {
                failedFolders.add(f);
                errors.push(`Could not list folder ${f} (HTTP ${lr ? lr.status : 0}).`);
                return;
            }
            const raw = await lr.json();
            if (!Array.isArray(raw)) {
                failedFolders.add(f);
                errors.push(`Could not list folder ${f} (unexpected response).`);
                return;
            }
            map.set(f, raw.map(String).filter(n => IMG_EXT_RE.test(n)));
        } catch (e) {
            failedFolders.add(f);
            errors.push(`Could not list folder ${f}: ${(e && e.message) || e}`);
        }
    }));
    return { map, ok: true, errors, failedFolders };
}

function collectMemoryRefs(m, { origin = '' } = {}) {
    const refs = [];
    if (!isPlain(m)) return refs;
    for (const [id, rec] of Object.entries(m.images || {})) {
        if (isPlain(rec) && rec.url) refs.push({ ref: String(rec.url), where: `images.${id}` });
    }
    for (const r of m.rules || []) {
        if (isPlain(r) && isPlain(r.then) && r.then.action === 'photo' && r.then.photo) {
            refs.push({ ref: String(r.then.photo), where: `rule:${r.id || r.name || '?'}` });
        }
    }
    for (const ev of m.events || []) {
        if (!isPlain(ev) || !Array.isArray(ev.photos)) continue;
        for (const p of ev.photos) {
            const ref = typeof p === 'string' ? p : (isPlain(p) ? (p.key || p.id) : '');
            if (ref) refs.push({ ref: String(ref), where: `event:${ev.id || '?'}` });
        }
    }
    for (const [cid, c] of Object.entries(m.cast || {})) {
        if (!isPlain(c)) continue;
        for (const f of ['avatar', 'bgDay', 'bgNight']) {
            if (typeof c[f] === 'string' && /PhoneSim_/.test(c[f])) refs.push({ ref: c[f], where: `cast.${cid}.${f}` });
        }
    }
    const effOrigin = typeof origin === 'string' && origin !== 'null' ? origin.trim() : '';
    const isHiddenOwner = cid => {
        if (typeof cid !== 'string' || !cid.trim() || !isPlain(m.cast)) return false;
        const k = cid.trim();
        if (!hasOwn(m.cast, k) || !isPlain(m.cast[k])) return false;
        const c = m.cast[k];
        return c.hideFromMe === true || (isPlain(c.mystery) && c.mystery.hideFromMe === true);
    };
    const hiddenArcIds = new Set();
    if (Array.isArray(m.quests)) {
        for (const q of m.quests) {
            if (isPlain(q) && q.hideFromMe === true && typeof q.id === 'string' && q.id.trim()) hiddenArcIds.add(q.id.trim());
        }
    }
    const pushMediaRef = (raw, where) => {
        if (typeof raw !== 'string') return;
        const s = raw.trim();
        if (!s || /^\/?thumbnail\?/i.test(s)) return;
        if (/^(?:https?:)?\/\//i.test(s)) {
            if (s.startsWith('//') || !effOrigin) return;
            try {
                const u = new URL(s);
                if ((u.protocol === 'http:' || u.protocol === 'https:') && u.origin === effOrigin && /^\/user\/images\/PhoneSim_/i.test(u.pathname)) {
                    refs.push({ ref: s, where });
                }
            } catch (_e) { /* ignore malformed URL */ }
            return;
        }
        if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return;
        if (s.startsWith('/') && !/PhoneSim_/.test(s)) return;
        refs.push({ ref: s, where });
    };
    if (isStrictPlain(m.extraShared)) pushMediaRef(m.extraShared.mapImage, 'extraShared.mapImage');
    if (isStrictPlain(m.extraApps)) {
        for (const [cid, ea] of Object.entries(m.extraApps)) {
            if (!isSafe6CKey(cid) || isHiddenOwner(cid) || !isStrictPlain(ea) || !isStrictPlain(ea.maps)) continue;
            pushMediaRef(ea.maps.mapImage, `extraApps.${cid}.maps.mapImage`);
        }
    }
    if (Array.isArray(m.clues)) {
        for (const cl of m.clues) {
            if (!isStrictPlain(cl) || cl.hideFromMe === true || isHiddenOwner(cl.ownerId)) continue;
            if (typeof cl.arcId === 'string' && hiddenArcIds.has(cl.arcId.trim())) continue;
            pushMediaRef(cl.img, `clue:${typeof cl.id === 'string' && cl.id ? cl.id : '?'}`);
        }
    }
    return refs;
}

function suggestedCanonicalFor(file, item, hash, m, cast, eventIds, { hashLen = 8 } = {}) {
    const h = String(hash || '').trim().toLowerCase();
    if (!SHA256_RE.test(h)) return '';
    const parsed = parseDropInFileName(file, { cast, eventIds, m }) || {};
    const ext = normalizeRasterExt(file.split('.').pop());
    if (!ext) return '';
    const merged = Object.assign({}, parsed, isPlain(item) ? item : {});
    const bucket = inferBucket(merged);
    const kind = merged.kind || parsed.kind || 'photo';
    const desc = (item && item.desc) ? String(item.desc).replace(/^[^:]{1,40}:\s*/, '') : (parsed.slug || parsed.desc || '');
    return canonicalFileName({ bucket, kind, desc, hash: h, ext, m, hashLen });
}

/** Pick a collision-free canonical filename in `folder`, extending `hashLen` on distinct-hash collisions. */
export async function pickCanonicalFileName({
    bucket = '', kind = 'photo', desc = '', hash = '', ext = 'png', m = null,
    folder = '', fromKey = '', startLen = 8, occupied = null, files = null, checkDisk = true,
} = {}) {
    const h = String(hash || '').trim().toLowerCase();
    if (!SHA256_RE.test(h) || !folder) return null;
    const fromPk = fromKey ? splitKey(fromKey) : null;
    const fromCanon = fromPk ? keyOf(fromPk.folder, fromPk.file) : '';
    const fromLow = fromCanon.toLowerCase();
    const lens = [...new Set([...HASH_LENGTHS.filter(n => n >= startLen), 64])];
    for (const len of lens) {
        const file = canonicalFileName({ bucket, kind, desc, hash: h, ext, m, hashLen: len });
        const key = keyOf(folder, file);
        const low = key.toLowerCase();
        if (fromLow && low === fromLow) return { file, key, hashLen: len, existingSameHash: false, sameAsSource: true };
        let occHit = false;
        let occHash = '';
        if (occupied instanceof Map && occupied.has(low)) {
            occHit = true;
            occHash = String(occupied.get(low) || '').toLowerCase();
        } else if (isPlain(files) && hasOwn(files, key) && isPlain(files[key])) {
            occHit = true;
            occHash = String(files[key].hash || '').toLowerCase();
        }
        if (occHit && occHash && occHash !== h) continue;
        if (occHit && occHash === h) return { file, key, hashLen: len, existingSameHash: true, sameAsSource: false };
        if (checkDisk) {
            const chk = await verifyImage(key);
            if (chk.ok) {
                if (occupied instanceof Map) occupied.set(low, chk.hash);
                if (chk.hash === h) return { file, key, hashLen: len, existingSameHash: true, sameAsSource: false };
                continue;
            }
            if (chk.status !== 404) continue;
        } else if (occHit) {
            continue;
        }
        return { file, key, hashLen: len, existingSameHash: false, sameAsSource: false };
    }
    return null;
}

/** Read-only storage health audit. Never mutates disk, `lib.store`, or `m`. */
export async function auditStorageHealthWith(host, { checkDisk = true, checkHashes = true, includeInternal = false } = {}) {
    const m = host.getMem();
    const lib = host.lib;
    const st = (lib && isPlain(lib.store)) ? lib.store : { items: {}, files: {}, aliases: {}, redirects: {}, registry: {} };
    const items = isPlain(st.items) ? st.items : {};
    const files = isPlain(st.files) ? st.files : {};
    const aliases = isPlain(st.aliases) ? st.aliases : {};
    const redirects = isPlain(st.redirects) ? st.redirects : {};
    const chatId = host.chatId || (m && m.chatId) || '';
    const storeId = host.storeId || '';
    const myChatFolder = storeId ? chatFolder(storeId) : '';
    const headers = typeof host.getHeaders === 'function' ? host.getHeaders() : {};
    const cast = host.cast || [];
    const castIds = new Set(Object.keys((m && m.cast) || {}));
    const eventIds = (m && Array.isArray(m.events) ? m.events : []).map(e => e && e.id).filter(Boolean);
    const sharedBranch = isSharedBranchStore(st, storeId);

    let folderMap = new Map();
    let diskOk = true;
    let failedFolders = new Set();
    const errors = [];
    const storeError = host.storeError || null;
    if (storeError) errors.push(storeError.message || String(storeError));
    if (checkDisk) {
        const listed = await listDiskFolders(headers);
        folderMap = listed.map;
        diskOk = listed.ok;
        failedFolders = listed.failedFolders;
        errors.push(...listed.errors);
    } else if (host.storeFiles instanceof Map) {
        folderMap = new Map(host.storeFiles);
    }

    const chatList = myChatFolder ? (folderMap.get(myChatFolder) || []) : [];
    const libList = folderMap.get(LIB_FOLDER) || [];
    const inboxList = folderMap.get(INBOX_FOLDER) || [];
    const hashesSkipped = !!(checkDisk && checkHashes && (chatList.length + libList.length) > 200);
    const diskSet = new Set();
    const orphans = [];
    const legacyNames = [];
    const drift = [];
    const hashByKey = new Map();
    const sizeByKey = new Map();
    const byScopeHash = new Map(); // `${scope}|${hash}` -> [key, ...]

    const inspectFolder = async (folder, list, scope) => {
        for (const file of list) {
            const key = keyOf(folder, file);
            diskSet.add(key);
            const isRedirected = hasOwn(redirects, key) && !!redirects[key];
            const hasItem = hasOwn(items, key) && isPlain(items[key]);
            const hasFile = hasOwn(files, key) && isPlain(files[key]);
            const rec = hasFile ? files[key] : null;
            const it = hasItem ? items[key] : null;
            if (!isRedirected && !storeError && !hasItem && !hasFile) {
                orphans.push({ key, folder, file, scope, reason: 'unindexed-on-disk' });
                drift.push({ key, kind: 'unindexed-file', expected: 'indexed', actual: 'missing' });
            }
            let hash = String((rec && rec.hash) || (it && it.sha256) || '').toLowerCase();
            let size = Number((rec && rec.size) ?? (it && it.bytes) ?? 0) || 0;
            if (checkDisk && checkHashes && !hashesSkipped) {
                const vr = await verifyImage(key);
                if (vr.ok) {
                    if (!isRedirected) {
                        if (hash && vr.hash !== hash) drift.push({ key, kind: 'hash-mismatch', expected: hash, actual: vr.hash });
                        else if (!hash && (hasItem || hasFile)) drift.push({ key, kind: 'missing-hash', expected: vr.hash, actual: '' });
                        if (size && vr.size !== size) drift.push({ key, kind: 'size-mismatch', expected: size, actual: vr.size });
                    }
                    hash = vr.hash; size = vr.size;
                } else if (!isRedirected) {
                    drift.push({ key, kind: 'unreadable-on-disk', expected: 'readable', actual: vr.error });
                }
            } else if (!isRedirected && !hash && (hasItem || hasFile)) {
                drift.push({ key, kind: 'missing-hash', expected: 'sha256', actual: '' });
            }
            if (!isRedirected && hasItem && !isAssetId(it.assetId) && !String(file).startsWith('_ui__')) {
                drift.push({ key, kind: 'missing-asset-id', expected: hash ? assetIdFromHash(hash) : 'img_<hash8>', actual: '' });
            }
            if (hash) {
                hashByKey.set(key, hash); sizeByKey.set(key, size);
                if (!isRedirected) {
                    const gk = `${scope}|${hash}`;
                    const arr = byScopeHash.get(gk) || [];
                    arr.push(key);
                    byScopeHash.set(gk, arr);
                }
            }
            if (!isRedirected && !String(file).startsWith('_ui__') && !parseCanonicalFileName(file)) {
                const ext = normalizeRasterExt(file.split('.').pop());
                const suggested = (ext && SHA256_RE.test(hash)) ? suggestedCanonicalFor(file, it, hash, m, cast, eventIds) : '';
                legacyNames.push({ key, folder, file, scope, hash, suggested, needsHash: !!(ext && !SHA256_RE.test(hash)) });
            }
        }
    };
    if (myChatFolder && diskOk && !failedFolders.has(myChatFolder)) await inspectFolder(myChatFolder, chatList, 'chat');
    if (diskOk && !failedFolders.has(LIB_FOLDER)) await inspectFolder(LIB_FOLDER, libList, 'library');

    // Manifest entries whose file is missing from disk (skip folders whose listing failed)
    const seenManifest = new Set([...Object.keys(items), ...Object.keys(files)]);
    if (diskOk && (checkDisk || host.storeFiles instanceof Map)) {
        for (const k of seenManifest) {
            const pk = splitKey(k);
            if (!pk) continue;
            if (pk.folder !== LIB_FOLDER && (!myChatFolder || pk.folder !== myChatFolder)) continue;
            if (failedFolders.has(pk.folder)) continue;
            if (hasOwn(redirects, k)) continue;
            if (!diskSet.has(keyOf(pk.folder, pk.file))) {
                drift.push({ key: k, kind: 'missing-on-disk', expected: 'present', actual: 'missing' });
            }
        }
    }

    // Strictly same-scope duplicates (never flags library -> chat merge!)
    const duplicates = [];
    for (const [gk, keys] of byScopeHash.entries()) {
        if (keys.length < 2) continue;
        const [scope, hash] = gk.split('|');
        const sorted = keys.slice().sort((a, b) => {
            const ac = parseCanonicalFileName(a) ? 0 : 1;
            const bc = parseCanonicalFileName(b) ? 0 : 1;
            return ac - bc || a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
        });
        const keep = sorted[0];
        const remove = sorted.slice(1);
        const bytes = remove.reduce((s, k) => s + (sizeByKey.get(k) || 0), 0);
        duplicates.push({ scope, hash, keep, remove, bytes, sameScope: true });
    }

    // Broken refs in memory
    const brokenRefs = [];
    const assetIdsOnDisk = new Set();
    const idsOnDisk = new Set();
    for (const k of diskSet) {
        const it = hasOwn(items, k) ? items[k] : null;
        if (it && it.assetId) assetIdsOnDisk.add(it.assetId.toLowerCase());
        if (it && it.id) idsOnDisk.add(String(it.id).toLowerCase());
        const cp = parseCanonicalFileName(k);
        if (cp) assetIdsOnDisk.add(cp.assetId);
    }
    if (lib && Array.isArray(lib.items)) {
        for (const it of lib.items) {
            if (!it || it.circuit === 'other') continue;
            const pk = splitKey(it.key || it.url || '');
            if (pk && (pk.folder === LIB_FOLDER || (myChatFolder && pk.folder === myChatFolder))) {
                if (diskOk && !failedFolders.has(pk.folder) && !diskSet.has(keyOf(pk.folder, pk.file))) continue;
            } else if (pk && pk.folder.startsWith('PhoneSim_')) {
                const fl = folderMap.get(pk.folder);
                if (diskOk && !failedFolders.has(pk.folder) && !(fl && fl.includes(pk.file))) continue;
            }
            if (it.id) idsOnDisk.add(String(it.id).toLowerCase());
            if (it.assetId) assetIdsOnDisk.add(String(it.assetId).toLowerCase());
        }
    }
    const resolves = raw => {
        let cur = String(raw || '').split('?')[0].split('#')[0].trim();
        const seen = new Set();
        for (let i = 0; i < 6; i++) {
            if (!cur || seen.has(cur)) break;
            seen.add(cur);
            const rel = cur.replace(/^.*?\/user\/images\//i, '');
            const pk = splitKey(rel) || splitKey(cur);
            const ck = pk ? keyOf(pk.folder, pk.file) : '';
            if (ck && diskSet.has(ck)) return true;
            if (pk && failedFolders.has(pk.folder)) return true;
            if (pk && !pk.folder.startsWith('PhoneSim_')) return true;
            if (assetIdsOnDisk.has(cur.toLowerCase()) || idsOnDisk.has(cur.toLowerCase())) return true;
            const next = (hasOwn(redirects, cur) && redirects[cur])
                || (ck && hasOwn(redirects, ck) && redirects[ck])
                || (hasOwn(aliases, cur) && aliases[cur])
                || (hasOwn(aliases, cur.toLowerCase()) && aliases[cur.toLowerCase()])
                || (ck && hasOwn(aliases, ck) && aliases[ck])
                || '';
            if (!next) break;
            cur = String(next);
        }
        return false;
    };
    if (diskOk && !storeError) {
        const auditOrigin = typeof host.origin === 'string'
            ? host.origin
            : (typeof location !== 'undefined' && location.origin && location.origin !== 'null' ? location.origin : '');
        for (const r of collectMemoryRefs(m, { origin: auditOrigin })) {
            if (!resolves(r.ref)) brokenRefs.push({ ref: r.ref, where: r.where, reason: 'missing-target' });
        }
    }

    // Legacy PhoneSim_* folders
    const legacyFolders = [];
    for (const [folder, list] of folderMap.entries()) {
        if (!isLegacyFolder(folder) || !list.length) continue;
        const t = legacyTarget(folder, host.legacyKey || '', castIds);
        legacyFolders.push({ folder, files: list.length, targetScope: t ? t.scope : 'other', owner: t ? t.owner : '', role: t ? t.role : '', fileNames: list.slice() });
    }

    // Legacy user/files/ & backup status
    const legacyFiles = [];
    const cf = chatId ? chatFiles(chatId, { storeId }) : null;
    if (checkDisk) {
        const checks = [];
        if (cf) checks.push({ name: cf.legacyMemory, kind: 'memory', replacement: cf.memory });
        if (storeId && isSafeChatId(storeId)) checks.push({ name: legacyIndexFile(storeId), kind: 'media-chat', replacement: indexFile(storeId) });
        checks.push({ name: LEGACY_LIB_INDEX, kind: 'media-library', replacement: LIB_INDEX });
        checks.push({ name: LEGACY_MEDIA_FILE, kind: 'media-global', replacement: storeId ? indexFile(storeId) : LIB_INDEX });
        for (const ch of checks) {
            if (await fileExists(ch.name, headers)) {
                const hasReplacement = await fileExists(ch.replacement, headers);
                legacyFiles.push(Object.assign({}, ch, { exists: true, hasReplacement }));
            }
        }
    }
    let backupStatus = { exists: false, valid: false, at: 0, v: 0, chatId, checksum: '', error: '', file: cf ? cf.backup : '' };
    if (checkDisk && cf) {
        if (typeof host.inspectBackup === 'function') backupStatus = await host.inspectBackup(chatId);
        else {
            const br = await readJsonDetailed(cf.backup);
            if (br.status === 404) backupStatus.exists = false;
            else if (!br.ok) backupStatus = Object.assign(backupStatus, { exists: true, valid: false, error: br.error || 'Unreadable backup' });
            else {
                const vr = verifyBackupSnapshot(br.data, chatId);
                backupStatus = Object.assign(backupStatus, { exists: true, valid: vr.ok, at: vr.at || 0, v: vr.v || 0, checksum: vr.checksum || '', error: vr.error || '' });
            }
        }
    }

    const counts = {
        chatFiles: chatList.length, libraryFiles: libList.length, inboxFiles: inboxList.length,
        manifestItems: Object.keys(items).length, aliases: Object.keys(aliases).length,
        duplicates: duplicates.reduce((s, d) => s + d.remove.length, 0),
        orphans: orphans.length, brokenRefs: brokenRefs.length,
        legacyFolders: legacyFolders.length, legacyFiles: legacyFiles.length,
        legacyNames: legacyNames.length, drift: drift.length,
    };
    const backupOk = !backupStatus.exists || backupStatus.valid;
    const ok = diskOk && !errors.length && !storeError && backupOk && !counts.duplicates && !counts.orphans && !counts.brokenRefs && !counts.legacyFolders && !counts.legacyFiles && !counts.legacyNames && !counts.drift;
    const report = {
        ok, diskOk: diskOk && !failedFolders.size, errors, failedFolders: [...failedFolders], storeError,
        storeLoaded: !!(lib && lib.storeLoaded), hashesSkipped,
        checkedAt: Date.now(), chatId, storeId, sharedBranch,
        counts, duplicates, orphans, brokenRefs, legacyFolders, legacyFiles, legacyNames, drift, backupStatus,
    };
    if (includeInternal) { report._inboxFiles = inboxList; report._hashByKey = hashByKey; report._diskSet = diskSet; }
    return report;
}

/** Build a dry-run safe migration plan (zero writes, zero mutations). */
export async function planSafeMigrationWith(host, { renameLegacy = true, dedup = true, migrateFiles = true, importInbox = false } = {}) {
    const m = host.getMem();
    const audit = await auditStorageHealthWith(host, { checkDisk: true, checkHashes: true, includeInternal: true });
    const storeId = audit.storeId;
    const myChatFolder = storeId ? chatFolder(storeId) : '';
    const cast = host.cast || [];
    const eventIds = (m && Array.isArray(m.events) ? m.events : []).map(e => e && e.id).filter(Boolean);
    const items = (host.lib && host.lib.store && host.lib.store.items) || {};
    const actions = [];
    const skipped = [];
    const removedByDedup = new Set();
    let seq = 1;
    const nextId = () => `act_${seq++}`;
    let estimatedBytesSaved = 0;

    if (migrateFiles) {
        for (const lf of audit.legacyFiles) {
            if (lf.hasReplacement) {
                skipped.push({ from: lf.name, reason: 'already-migrated' });
                continue;
            }
            if (lf.kind === 'memory') {
                actions.push({ id: nextId(), kind: 'migrate-memory', from: lf.name, to: lf.replacement, scope: 'chat', reason: 'Write canonical memory.json (and split apps.json); legacy file is kept.', safe: true, warning: '' });
            } else if (lf.kind === 'media-chat' || lf.kind === 'media-library') {
                actions.push({ id: nextId(), kind: 'migrate-media-index', from: lf.name, to: lf.replacement, scope: lf.kind === 'media-library' ? 'library' : 'chat', reason: 'Write canonical media index; legacy file is kept.', safe: true, warning: '' });
            }
        }
    }

    if (dedup) {
        for (const d of audit.duplicates) {
            for (const from of d.remove) {
                const isLib = d.scope === 'library';
                const warn = isLib
                    ? 'Library file is shared across chats; duplicate will be aliased without deleting the library file.'
                    : (audit.sharedBranch ? 'Chat folder is shared by multiple branches; original file will be kept.' : '');
                actions.push({
                    id: nextId(), kind: 'dedup', from, to: d.keep, scope: d.scope, hash: d.hash,
                    reason: `Identical SHA-256 (${d.hash.slice(0, 8)}) in ${d.scope}.`,
                    safe: !isLib && !audit.sharedBranch, warning: warn,
                });
                removedByDedup.add(from);
            }
            if (d.scope === 'chat' && !audit.sharedBranch) estimatedBytesSaved += d.bytes;
        }
    }

    const occupied = new Map();
    for (const k of audit._diskSet || []) {
        occupied.set(k.toLowerCase(), (audit._hashByKey && audit._hashByKey.get(k)) || '');
    }
    const storeFilesObj = (host.lib && host.lib.store && isPlain(host.lib.store.files)) ? host.lib.store.files : {};
    for (const [k, fv] of Object.entries(storeFilesObj)) {
        const pk = splitKey(k);
        if (!pk || !isPlain(fv)) continue;
        const low = keyOf(pk.folder, pk.file).toLowerCase();
        if (!occupied.get(low) && fv.hash) occupied.set(low, String(fv.hash).toLowerCase());
    }
    const pickFor = async (file, item, hash, toFolder, fromKey) => {
        const ext = normalizeRasterExt(file.split('.').pop());
        if (!ext || !SHA256_RE.test(hash)) return null;
        const parsed = parseDropInFileName(file, { cast, eventIds, m }) || {};
        const merged = Object.assign({}, parsed, isPlain(item) ? item : {});
        const bucket = inferBucket(merged);
        const kind = merged.kind || parsed.kind || 'photo';
        const desc = (item && item.desc) ? String(item.desc).replace(/^[^:]{1,40}:\s*/, '') : (parsed.slug || parsed.desc || '');
        const lens = HASH_LENGTHS;
        const fromLow = fromKey.toLowerCase();
        for (const len of lens) {
            const cf = canonicalFileName({ bucket, kind, desc, hash, ext, m, hashLen: len });
            const key = keyOf(toFolder, cf);
            const low = key.toLowerCase();
            if (low === fromLow) return { file: cf, key };
            if (occupied.has(low)) {
                let occHash = occupied.get(low) || '';
                if (!occHash && audit._diskSet && audit._diskSet.has(key)) {
                    const vr = await verifyImage(key);
                    if (vr.ok) { occHash = vr.hash; occupied.set(low, occHash); }
                }
                if (occHash !== hash) continue;
            }
            return { file: cf, key };
        }
        return null;
    };

    if (renameLegacy) {
        for (const ln of audit.legacyNames) {
            if (removedByDedup.has(ln.key)) continue;
            const ext = normalizeRasterExt(ln.file.split('.').pop());
            if (!ext) { skipped.push({ from: ln.key, reason: 'unsupported-extension' }); continue; }
            let hash = String(ln.hash || '').trim().toLowerCase();
            if (!SHA256_RE.test(hash)) {
                const vr = await verifyImage(ln.key);
                if (!vr.ok) { skipped.push({ from: ln.key, reason: vr.error || 'unreadable' }); continue; }
                hash = vr.hash;
                occupied.set(ln.key.toLowerCase(), hash);
            }
            const picked = await pickFor(ln.file, hasOwn(items, ln.key) ? items[ln.key] : null, hash, ln.folder, ln.key);
            if (!picked) { skipped.push({ from: ln.key, reason: 'target-collision' }); continue; }
            const to = picked.key;
            if (to === ln.key) continue;
            occupied.set(to.toLowerCase(), hash);
            const isLib = ln.scope === 'library';
            const isCaseOnly = to.toLowerCase() === ln.key.toLowerCase();
            const warn = isCaseOnly
                ? 'Case-only rename; original file will be kept to protect case-insensitive filesystems.'
                : (isLib
                    ? 'Library file is shared across chats; original will be kept after copying to canonical name.'
                    : (audit.sharedBranch ? 'Chat folder is shared by multiple branches; original will be kept.' : ''));
            actions.push({
                id: nextId(), kind: 'rename-canonical', from: ln.key, to, scope: ln.scope, hash,
                reason: 'Rename to canonical rename-proof filename.',
                safe: !isLib && !audit.sharedBranch && !isCaseOnly, warning: warn,
            });
        }
        for (const lf of audit.legacyFolders) {
            if (lf.targetScope === 'other') { skipped.push({ from: lf.folder, reason: 'belongs-to-other-chat' }); continue; }
            const toFolder = lf.targetScope === 'chat' ? myChatFolder : LIB_FOLDER;
            if (!toFolder) { skipped.push({ from: lf.folder, reason: 'no-active-chat-folder' }); continue; }
            for (const file of lf.fileNames || []) {
                const from = keyOf(lf.folder, file);
                const ext = normalizeRasterExt(file.split('.').pop());
                if (!ext) { skipped.push({ from, reason: 'unsupported-extension' }); continue; }
                const vr = await verifyImage(from);
                if (!vr.ok) { skipped.push({ from, reason: vr.error || 'unreadable' }); continue; }
                const it = Object.assign({ owner: lf.owner, role: lf.role }, hasOwn(items, from) ? items[from] : {});
                const picked = await pickFor(file, it, vr.hash, toFolder, from);
                if (!picked) { skipped.push({ from, reason: 'cannot-name' }); continue; }
                occupied.set(picked.key.toLowerCase(), vr.hash);
                actions.push({
                    id: nextId(), kind: 'move-legacy', from, to: picked.key, scope: lf.targetScope, hash: vr.hash,
                    meta: { owner: lf.owner || 'shared', role: lf.role || '' },
                    reason: `Move from legacy folder ${lf.folder}.`,
                    safe: lf.targetScope === 'chat',
                    warning: lf.targetScope === 'library' ? 'Moves legacy shared file into PhoneSim_library.' : '',
                });
            }
        }
    }

    if (importInbox && myChatFolder) {
        for (const file of audit._inboxFiles || []) {
            const from = keyOf(INBOX_FOLDER, file);
            const ext = normalizeRasterExt(file.split('.').pop());
            if (!ext) { skipped.push({ from, reason: 'unsupported-extension' }); continue; }
            const vr = await verifyImage(from);
            if (!vr.ok) { skipped.push({ from, reason: vr.error || 'unreadable' }); continue; }
            const picked = await pickFor(file, hasOwn(items, from) ? items[from] : null, vr.hash, myChatFolder, from);
            if (!picked) { skipped.push({ from, reason: 'target-collision' }); continue; }
            occupied.set(picked.key.toLowerCase(), vr.hash);
            actions.push({
                id: nextId(), kind: 'import-inbox', from, to: picked.key, scope: 'chat', hash: vr.hash,
                reason: 'Import from PhoneSim_inbox with parsed drop-in metadata.',
                safe: true, warning: '',
            });
        }
    }

    const byKind = Object.create(null);
    for (const a of actions) byKind[a.kind] = (byKind[a.kind] || 0) + 1;
    return {
        id: 'mig_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        createdAt: Date.now(),
        chatId: audit.chatId,
        storeId,
        sharedBranch: audit.sharedBranch,
        diskOk: audit.diskOk,
        errors: audit.errors,
        actions,
        skipped,
        summary: {
            total: actions.length,
            safe: actions.filter(a => a.safe).length,
            byKind: Object.assign({}, byKind),
            skipped: skipped.length,
            estimatedBytesSaved,
        },
    };
}

/** Execute approved actions from `planSafeMigrationWith` using write-verify-before-delete. */
export async function applySafeMigrationWith(host, plan, { actionIds = null, deleteOld = true } = {}) {
    const alive = host.isAlive || (() => true);
    const applied = [];
    const skipped = [];
    const errors = [];
    let aliasesAdded = 0;
    if (!isPlain(plan) || !Array.isArray(plan.actions)) {
        return { ok: false, aborted: false, applied, skipped, errors: ['Invalid migration plan.'], aliasesAdded };
    }
    const m = host.getMem();
    const curChatId = host.chatId || (m && m.chatId) || '';
    const storeId = host.storeId || '';
    const lib = host.lib;
    const assertStoreWritable = () => {
        if (!lib || !lib.storeLoaded || lib.loadedFor == null || lib.loadedFor !== storeId || (lib.chatId || '') !== storeId) {
            throw new Error('Media store is not loaded for this chat.');
        }
    };
    if (!alive() || String(plan.chatId || '') !== String(curChatId) || String(plan.storeId || '') !== String(storeId)) {
        return { ok: false, aborted: true, applied, skipped, errors: ['Chat or picture store changed, or plan belongs to another chat.'], aliasesAdded };
    }
    const allowSet = Array.isArray(actionIds) ? new Set(actionIds.map(String)) : null;
    const selected = [];
    for (const a of plan.actions) {
        if (!isPlain(a)) continue;
        if (allowSet) {
            if (allowSet.has(String(a.id))) selected.push(a);
        } else if (a.safe === false) {
            skipped.push({ id: a.id, from: a.from, to: a.to, reason: 'requires-explicit-selection' });
        } else {
            selected.push(a);
        }
    }
    if (!selected.length) return { ok: true, aborted: false, applied, skipped, errors, aliasesAdded };

    // Always write a rolling backup before mutating storage.
    if (typeof host.writeBackup === 'function') {
        try {
            const bk = await host.writeBackup();
            if (!bk || (!bk.ok && bk.skipped !== 'empty')) {
                return { ok: false, aborted: true, applied, skipped, errors: [`Backup failed before migration: ${(bk && (bk.error || bk.skipped)) || 'no-backup'}`], aliasesAdded };
            }
        } catch (e) {
            return { ok: false, aborted: true, applied, skipped, errors: [`Backup failed before migration: ${(e && e.message) || e}`], aliasesAdded };
        }
    }
    if (!alive()) return { ok: false, aborted: true, applied, skipped, errors: ['Aborted: chat changed.'], aliasesAdded };

    const st = lib.store;
    const items = st.items || (st.items = {});
    const files = st.files || (st.files = {});
    const redirects = st.redirects || (st.redirects = {});
    const sharedBranch = isSharedBranchStore(st, storeId);
    const cast = host.cast || [];
    const castIds = new Set(Object.keys((m && m.cast) || {}));
    const eventIds = (m && Array.isArray(m.events) ? m.events : []).map(e => e && e.id).filter(Boolean);
    const refMap = new Map();
    let aborted = false;

    for (const act of selected) {
        if (!alive()) { aborted = true; break; }
        let committed = false;
        let committedFrom = '';
        let committedTo = '';
        let addedHere = 0;
        try {
            if (act.kind === 'migrate-memory') {
                if (typeof host.saveMemoryNow === 'function') await host.saveMemoryNow();
                if (!alive()) { aborted = true; break; }
                applied.push({ id: act.id, kind: act.kind, from: act.from, to: act.to, deleted: false });
                continue;
            }
            if (act.kind === 'migrate-media-index') {
                assertStoreWritable();
                await lib.saveStore({ throwIfUnloaded: true });
                if (!alive()) { aborted = true; break; }
                applied.push({ id: act.id, kind: act.kind, from: act.from, to: act.to, deleted: false });
                continue;
            }
            if (!['dedup', 'rename-canonical', 'move-legacy', 'import-inbox'].includes(act.kind)) {
                skipped.push({ id: act.id, from: act.from, reason: 'unknown-action' });
                continue;
            }
            const fromPk = splitKey(act.from);
            const toPk = splitKey(act.to);
            if (!fromPk || !toPk || !safePath(act.from) || !safePath(act.to)) {
                skipped.push({ id: act.id, from: act.from, reason: 'unsafe-path' });
                continue;
            }
            const fromCanon = keyOf(fromPk.folder, fromPk.file);
            const toCanon = keyOf(toPk.folder, toPk.file);
            if (fromPk.folder === LIB_FOLDER && toPk.folder !== LIB_FOLDER) {
                skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'refused-library-to-chat' });
                continue;
            }
            const myChatFolder = storeId ? chatFolder(storeId) : '';
            if ((fromPk.folder.startsWith(CHAT_PREFIX) && (!myChatFolder || fromPk.folder !== myChatFolder))
                || (toPk.folder.startsWith(CHAT_PREFIX) && (!myChatFolder || toPk.folder !== myChatFolder))) {
                skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'refused-other-chat' });
                continue;
            }
            if (toPk.folder !== LIB_FOLDER && (!myChatFolder || toPk.folder !== myChatFolder)) {
                skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'refused-invalid-target-folder' });
                continue;
            }
            if (act.kind === 'move-legacy' && !isLegacyFolder(fromPk.folder)) {
                skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'refused-not-legacy-folder' });
                continue;
            }
            if (isLegacyFolder(fromPk.folder)) {
                const lt = legacyTarget(fromPk.folder, host.legacyKey || '', castIds);
                if (!lt) {
                    skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'refused-other-chat-legacy' });
                    continue;
                }
                const wantFolder = lt.scope === 'chat' ? myChatFolder : LIB_FOLDER;
                if (!wantFolder || toPk.folder !== wantFolder) {
                    skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'refused-legacy-scope-mismatch' });
                    continue;
                }
            }
            if (act.kind === 'dedup' && fromPk.folder !== toPk.folder) {
                skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'refused-cross-folder-dedup' });
                continue;
            }
            if (act.kind === 'rename-canonical' && fromPk.folder !== toPk.folder) {
                skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'refused-cross-folder-rename' });
                continue;
            }
            if (act.kind === 'import-inbox' && (fromPk.folder !== INBOX_FOLDER || !myChatFolder || toPk.folder !== myChatFolder)) {
                skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'refused-invalid-inbox-import' });
                continue;
            }
            const actHash = String(act.hash || '').trim().toLowerCase();
            if (!SHA256_RE.test(actHash)) {
                skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'missing-or-invalid-hash' });
                continue;
            }
            const ext = normalizeRasterExt(toPk.file.split('.').pop());
            if (!ext) { skipped.push({ id: act.id, from: act.from, reason: 'unsupported-extension' }); continue; }
            const toName = toPk.file.replace(RASTER_EXT_RE, '');
            if (act.kind !== 'dedup' && toName.includes('.')) {
                skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'refused-dotted-stem' });
                continue;
            }
            if (act.kind !== 'dedup') {
                const cp = parseCanonicalFileName(toPk.file);
                if (cp && !actHash.startsWith(cp.hash)) {
                    skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'hash-name-mismatch' });
                    continue;
                }
            }
            let isDedup = act.kind === 'dedup';
            if (!isDedup && toCanon.toLowerCase() !== fromCanon.toLowerCase()) {
                const dstChk = await verifyImage(toCanon);
                if (!alive()) { aborted = true; break; }
                if (dstChk.ok) {
                    if (dstChk.hash === actHash) {
                        isDedup = true;
                    } else {
                        skipped.push({ id: act.id, from: act.from, to: act.to, reason: 'target-exists-different-hash' });
                        continue;
                    }
                } else if (dstChk.status !== 404) {
                    throw new Error(`Could not verify target ${toCanon}: ${dstChk.error}`);
                }
            }

            const mv = await moveVerifiedImage({
                fromKey: fromCanon,
                existingToKey: isDedup ? toCanon : '',
                toFolder: isDedup ? '' : toPk.folder,
                toName: isDedup ? '' : toName,
                format: ext,
                expectedHash: actHash,
                deleteOld,
                allowDeleteLibrary: false,
                isSharedBranch: sharedBranch,
                isAlive: alive,
                onCommit: async ({ fromKey, toKey, hash, size, willDelete }) => {
                    assertStoreWritable();
                    const snap = {
                        hadItemFrom: hasOwn(items, fromKey), itemFrom: hasOwn(items, fromKey) ? items[fromKey] : undefined,
                        hadItemTo: hasOwn(items, toKey), itemTo: hasOwn(items, toKey) ? items[toKey] : undefined,
                        hadFileFrom: hasOwn(files, fromKey), fileFrom: hasOwn(files, fromKey) ? files[fromKey] : undefined,
                        hadFileTo: hasOwn(files, toKey), fileTo: hasOwn(files, toKey) ? files[toKey] : undefined,
                        redirects: Object.assign({}, redirects),
                        aliases: Object.assign({}, st.aliases || {}),
                        hadAliasScope: isPlain(st._aliasScope),
                        aliasScope: isPlain(st._aliasScope) ? Object.assign({}, st._aliasScope) : undefined,
                        hadTidied: isPlain(st.tidied),
                        tidied: isPlain(st.tidied) ? Object.assign({}, st.tidied) : undefined,
                    };
                    const restoreMap = (target, src) => {
                        for (const k of Object.keys(target)) delete target[k];
                        Object.assign(target, src);
                    };
                    try {
                        const oldItem = snap.hadItemFrom && isPlain(snap.itemFrom) ? snap.itemFrom : {};
                        const dstItem = snap.hadItemTo && isPlain(snap.itemTo) ? snap.itemTo : {};
                        const liveItem = lib.byKey instanceof Map ? lib.byKey.get(fromKey) : null;
                        const parsed = parseDropInFileName(fromPk.file, { cast, eventIds, m }) || {};
                        const idx = assetIdIndex(st);
                        const assetId = (isAssetId(dstItem.assetId) && dstItem.assetId)
                            || (isAssetId(oldItem.assetId) && oldItem.assetId)
                            || assetIdFromHash(hash, idx);
                        const cleanActMeta = isPlain(act.meta) ? cloneSanitized(act.meta) : {};
                        const toLib = toPk.folder === LIB_FOLDER;
                        const parsedRev = parsed.revealState || '';
                        const seed = Object.assign({},
                            parsed.kind ? { kind: parsed.kind } : {},
                            parsed.desc ? { desc: parsed.desc } : {},
                            parsed.owner ? { owner: parsed.owner } : {},
                            parsed.ownerUid ? { ownerUid: parsed.ownerUid } : {},
                            parsed.subjects && parsed.subjects.length ? { subjects: parsed.subjects } : {},
                            parsed.eventIds && parsed.eventIds.length ? { eventIds: parsed.eventIds, eventId: parsed.eventId } : {},
                            parsed.arcId ? { arcId: parsed.arcId } : {},
                            parsed.stage != null ? { stage: parsed.stage } : {},
                            parsed.appId ? { appId: parsed.appId } : {},
                            parsed.triggers && parsed.triggers.length ? { triggers: parsed.triggers } : {},
                            parsed.share ? { share: parsed.share } : {},
                            parsed.tags && parsed.tags.length ? { tags: parsed.tags } : {},
                            parsedRev && !toLib ? { revealState: parsedRev } : {},
                            toLib && (parsedRev === 'locked' || parsedRev === 'held') ? { defaultRevealState: parsedRev } : {},
                            cleanActMeta,
                            cloneSanitized(oldItem),
                            { assetId, sha256: hash, bytes: size },
                        );
                        if (toLib && !seed.defaultRevealState) {
                            const effRev = oldItem.revealState || cleanActMeta.revealState || '';
                            if (effRev === 'locked' || effRev === 'held') seed.defaultRevealState = effRev;
                        }
                        if (seed.owner === 'shared') {
                            seed.ownerUid = '';
                        } else if (seed.owner && !isCharUid(seed.ownerUid)) {
                            const u = uidForChar(m, seed.owner);
                            if (u) seed.ownerUid = u;
                        }
                        const oldId = oldItem.id || (liveItem && liveItem.id) || parsed.id || '';
                        if (!seed.id && oldId) seed.id = oldId;
                        const merged = isDedup ? mergeDedupMeta(dstItem, seed) : mergeDedupMeta(seed, dstItem);
                        merged.assetId = assetId; merged.sha256 = hash; merged.bytes = size;
                        merged.bucket = inferBucket(merged);
                        merged.at = Date.now();
                        const aliasList = [fromKey, oldId, ...(Array.isArray(oldItem.aliases) ? oldItem.aliases : [])].filter(x => x && x !== toKey && x !== assetId);
                        merged.aliases = [...new Set([...(Array.isArray(merged.aliases) ? merged.aliases : []), ...aliasList])].slice(0, 32);
                        items[toKey] = merged;

                        const oldFile = snap.hadFileFrom && isPlain(snap.fileFrom) ? snap.fileFrom : {};
                        const dstFile = snap.hadFileTo && isPlain(snap.fileTo) ? snap.fileTo : {};
                        const fileAliases = [...new Set([...(dstFile.aliases || []), ...(oldFile.aliases || []), ...(fromPk.folder === toPk.folder && fromPk.file !== toPk.file ? [fromPk.file] : [])])];
                        const refTag = toLib ? 'library' : curChatId;
                        const refs = [...new Set([...(dstFile.refs || []), ...(oldFile.refs || []), refTag].filter(Boolean))].slice(0, 64);
                        files[toKey] = Object.assign({}, dstFile, { hash, size, assetId, at: Date.now(), refs }, fileAliases.length ? { aliases: fileAliases } : {});

                        const aliasScope = (toLib && !fromPk.folder.startsWith(CHAT_PREFIX)) ? 'library' : 'chat';
                        addedHere = recordAliases(st, aliasList, assetId, { scope: aliasScope });
                        if (fromKey !== toKey) {
                            for (const [rk, rv] of Object.entries(redirects)) if (rv === fromKey && rk !== toKey) redirects[rk] = toKey;
                            redirects[fromKey] = toKey;
                            for (const [tk, tv] of Object.entries(st.tidied || {})) if (tv === fromKey) st.tidied[tk] = toKey;
                            if (willDelete) { delete items[fromKey]; delete files[fromKey]; }
                        }
                        await lib.saveStore({ throwIfUnloaded: true });
                        committed = true;
                        committedFrom = fromKey;
                        committedTo = toKey;
                    } catch (commitErr) {
                        if (snap.hadItemFrom) items[fromKey] = snap.itemFrom; else delete items[fromKey];
                        if (snap.hadItemTo) items[toKey] = snap.itemTo; else delete items[toKey];
                        if (snap.hadFileFrom) files[fromKey] = snap.fileFrom; else delete files[fromKey];
                        if (snap.hadFileTo) files[toKey] = snap.fileTo; else delete files[toKey];
                        restoreMap(redirects, snap.redirects);
                        st.aliases = snap.aliases;
                        if (snap.hadAliasScope) st._aliasScope = snap.aliasScope; else delete st._aliasScope;
                        if (snap.hadTidied && isPlain(st.tidied)) restoreMap(st.tidied, snap.tidied);
                        addedHere = 0;
                        throw commitErr;
                    }
                },
            });
            if (mv.aborted || !alive()) { aborted = true; break; }
            aliasesAdded += addedHere;
            if (mv.toKey && mv.toKey !== mv.fromKey) {
                refMap.set(mv.fromKey, mv.toKey);
                if (typeof host.onStoreMove === 'function') host.onStoreMove(mv.fromKey, mv.toKey, mv.deleted);
            }
            applied.push({ id: act.id, kind: act.kind, from: mv.fromKey, to: mv.toKey, deleted: mv.deleted, deleteSkippedReason: mv.deleteSkippedReason });
        } catch (e) {
            if (!alive()) { aborted = true; break; }
            const msg = String((e && e.message) || e);
            if (committed) {
                aliasesAdded += addedHere;
                if (committedTo && committedTo !== committedFrom) {
                    refMap.set(committedFrom, committedTo);
                    if (typeof host.onStoreMove === 'function') host.onStoreMove(committedFrom, committedTo, false);
                }
                applied.push({ id: act.id, kind: act.kind, from: committedFrom, to: committedTo, deleted: false, deleteSkippedReason: 'delete-failed', deleteError: msg });
            }
            errors.push(`${act.id || act.kind} (${act.from}): ${msg}`);
        }
    }

    if (alive() && refMap.size && typeof host.rewriteRefs === 'function') {
        try {
            if (host.rewriteRefs(refMap) && typeof host.saveMemoryNow === 'function') await host.saveMemoryNow();
        } catch (e) {
            errors.push(`Saving rewritten memory refs failed: ${(e && e.message) || e}`);
        }
    }
    if (alive() && applied.length && typeof host.onDone === 'function') await host.onDone();
    return { ok: errors.length === 0 && !aborted, aborted, applied, skipped, errors, aliasesAdded };
}

/** Rebuild / backfill the media manifest index from disk while preserving existing metadata and aliases. */
export async function rebuildMediaIndexWith(host, { scope = 'chat', dryRun = false } = {}) {
    const m = host.getMem();
    const lib = host.lib;
    const alive = host.isAlive || (() => true);
    const storeId = host.storeId || '';
    const headers = typeof host.getHeaders === 'function' ? host.getHeaders() : {};
    const cast = host.cast || [];
    const eventIds = (m && Array.isArray(m.events) ? m.events : []).map(e => e && e.id).filter(Boolean);
    const folders = [];
    if ((scope === 'chat' || scope === 'all') && storeId) folders.push(chatFolder(storeId));
    if (scope === 'library' || scope === 'all') folders.push(LIB_FOLDER);
    if (scope === 'chat' || scope === 'all' || scope === 'inbox') folders.push(INBOX_FOLDER);

    const st = lib.store;
    const workItems = cloneSanitized(st.items || {});
    const workFiles = cloneSanitized(st.files || {});
    const workStore = {
        items: workItems,
        files: workFiles,
        aliases: Object.assign({}, normalizeAliasesMap(st.aliases)),
        _aliasScope: isPlain(st._aliasScope) ? Object.assign({}, st._aliasScope) : {},
    };
    const idIdx = assetIdIndex(workStore);
    const errors = [];
    let added = 0, updated = 0, preserved = 0, total = 0;

    for (const folder of folders) {
        if (!alive()) return { ok: false, aborted: true, dryRun, scope, added, updated, preserved, total, errors };
        let list = [];
        try {
            const r = await fetch('/api/images/list', { method: 'POST', headers, body: JSON.stringify({ folder }) });
            if (r && r.ok) {
                const raw = await r.json();
                if (Array.isArray(raw)) list = raw.map(String).filter(n => IMG_EXT_RE.test(n));
                else errors.push(`Could not list folder ${folder} (unexpected response).`);
            } else if (!r || r.status !== 404) {
                errors.push(`Could not list folder ${folder} (HTTP ${r ? r.status : 0}).`);
            }
        } catch (e) { errors.push(`Could not list folder ${folder}: ${(e && e.message) || e}`); }
        for (const file of list) {
            if (!alive()) return { ok: false, aborted: true, dryRun, scope, added, updated, preserved, total, errors };
            total++;
            const key = keyOf(folder, file);
            const parsed = parseDropInFileName(file, { cast, eventIds, m }) || {};
            const vr = await verifyImage(key);
            if (!alive()) return { ok: false, aborted: true, dryRun, scope, added, updated, preserved, total, errors };
            const hash = vr.ok ? vr.hash : '';
            const size = vr.ok ? vr.size : 0;
            const existed = hasOwn(workItems, key) && isPlain(workItems[key]);
            const cur = existed ? workItems[key] : {};
            const curFile = hasOwn(workFiles, key) && isPlain(workFiles[key]) ? workFiles[key] : {};
            const effHash = hash || String(cur.sha256 || curFile.hash || '').toLowerCase();
            const assetId = isAssetId(cur.assetId)
                ? cur.assetId
                : (effHash ? assetIdFromHash(effHash, idIdx) : (isAssetId(parsed.assetId) ? parsed.assetId : ''));
            if (assetId && !idIdx.has(assetId)) idIdx.set(assetId, effHash);

            if (existed) {
                let changed = false;
                const fill = (k, v) => {
                    if (v === '' || v == null || (Array.isArray(v) && !v.length)) return;
                    if (cur[k] === undefined || cur[k] === '' || cur[k] === null || (Array.isArray(cur[k]) && !cur[k].length)) {
                        cur[k] = v; changed = true;
                    }
                };
                fill('assetId', assetId);
                if (effHash && cur.sha256 !== effHash) { cur.sha256 = effHash; changed = true; }
                if (size > 0 && cur.bytes !== size) { cur.bytes = size; changed = true; }
                const hasCurBucketSignal = !!(cur.bucket || cur.kind || cur.appId || cur.eventId || (Array.isArray(cur.eventIds) && cur.eventIds.length) || cur.role || cur.owner || cur.ownerUid || (Array.isArray(cur.triggers) && cur.triggers.length) || cur.arcId);
                fill('bucket', hasCurBucketSignal ? inferBucket(cur) : (parsed.bucket || inferBucket(cur)));
                const hadExplicitOwner = cur.owner != null || hasOwn(cur, 'ownerUid');
                if (cur.owner == null) fill('owner', parsed.owner);
                if (!hadExplicitOwner && parsed.ownerUid) fill('ownerUid', parsed.ownerUid);
                else if (!hasOwn(cur, 'ownerUid') && cur.owner && cur.owner !== 'shared') fill('ownerUid', uidForChar(m, cur.owner));
                fill('subjects', parsed.subjects);
                fill('eventIds', parsed.eventIds);
                fill('eventId', parsed.eventId);
                if (effHash && (!curFile.hash || curFile.hash !== effHash || (size > 0 && curFile.size !== size))) {
                    workFiles[key] = Object.assign({}, curFile, { hash: effHash, size: size || curFile.size || 0, assetId: assetId || curFile.assetId, at: curFile.at || Date.now() });
                    changed = true;
                }
                if (changed) updated++; else preserved++;
            } else {
                const entry = { v: MANIFEST_VERSION, at: Date.now() };
                if (assetId) entry.assetId = assetId;
                if (effHash) entry.sha256 = effHash;
                if (size > 0) entry.bytes = size;
                if (parsed.bucket) entry.bucket = parsed.bucket;
                if (parsed.kind) entry.kind = parsed.kind;
                if (parsed.desc) entry.desc = parsed.desc;
                if (parsed.owner) entry.owner = parsed.owner;
                if (parsed.ownerUid) entry.ownerUid = parsed.ownerUid;
                if (parsed.subjects && parsed.subjects.length) entry.subjects = parsed.subjects;
                if (parsed.eventIds && parsed.eventIds.length) { entry.eventIds = parsed.eventIds; entry.eventId = parsed.eventId; }
                if (parsed.arcId) entry.arcId = parsed.arcId;
                if (parsed.stage != null) entry.stage = parsed.stage;
                if (parsed.appId) entry.appId = parsed.appId;
                if (parsed.triggers && parsed.triggers.length) entry.triggers = parsed.triggers;
                if (parsed.share) entry.share = parsed.share;
                if (parsed.tags && parsed.tags.length) entry.tags = parsed.tags;
                if (parsed.id) entry.id = parsed.id;
                const isSharedFolder = folder === LIB_FOLDER || folder === INBOX_FOLDER;
                if (parsed.revealState && !isSharedFolder) entry.revealState = parsed.revealState;
                else if (parsed.revealState && (parsed.revealState === 'locked' || parsed.revealState === 'held')) entry.defaultRevealState = parsed.revealState;
                workItems[key] = entry;
                if (effHash) workFiles[key] = Object.assign({}, curFile, { hash: effHash, size, assetId, at: Date.now() });
                if (assetId && parsed.id && parsed.id !== assetId && !(workStore.aliases && hasOwn(workStore.aliases, parsed.id))) {
                    recordAliases(workStore, [parsed.id], assetId, { scope: isSharedFolder ? 'library' : 'chat' });
                }
                added++;
            }
        }
    }
    if (!alive()) return { ok: false, aborted: true, dryRun: !!dryRun, scope, added, updated, preserved, total, errors };
    if (!dryRun && (added || updated)) {
        const prev = { items: st.items, files: st.files, aliases: st.aliases, hadScope: hasOwn(st, '_aliasScope'), aliasScope: st._aliasScope };
        st.items = workItems;
        st.files = workFiles;
        st.aliases = workStore.aliases;
        st._aliasScope = workStore._aliasScope;
        try {
            await lib.saveStore({ throwIfUnloaded: true });
        } catch (e) {
            st.items = prev.items;
            st.files = prev.files;
            st.aliases = prev.aliases;
            if (prev.hadScope) st._aliasScope = prev.aliasScope; else delete st._aliasScope;
            throw e;
        }
        if (!alive()) return { ok: false, aborted: true, dryRun: false, scope, added, updated, preserved, total, errors };
        if (typeof lib.rebuild === 'function') lib.rebuild();
    }
    return { ok: errors.length === 0, dryRun: !!dryRun, scope, added, updated, preserved, total, errors };
}

/** Build the unified normalized asset metadata + per-chat `photoState` view for one item. */
export function buildAssetMetaView(it, m = null) {
    if (!isPlain(it)) return null;
    const ps = getPhotoState(m, it);
    const merged = Object.assign({}, it);
    if (ps) {
        if (REVEAL_SET.has(ps.revealState)) merged.revealState = ps.revealState;
        if (Array.isArray(ps.holders)) merged.holders = ps.holders.slice();
        if (Array.isArray(ps.never)) merged.never = ps.never.slice();
    }
    if (it.virtualPathCustom === false) merged.virtualPathCustom = false;
    const meta = normalizeAssetMeta(merged, { m, folder: it.folder || '', circuit: it.circuit || '' });
    return Object.assign(meta, {
        rawRevealState: REVEAL_SET.has(it.revealState) ? it.revealState : '',
        rawReleased: it.released === true,
        key: it.key || '',
        url: it.url || it.key || '',
        id: it.id || '',
        file: it.file || '',
        folder: it.folder || '',
        circuit: it.circuit || '',
        role: it.role || 'saved',
        hidden: !!it.hidden,
        notBefore: it.notBefore || null,
        offeredToAi: !!((ps && ps.offeredToAi) || it.offeredToAi),
        triggerFired: !!(ps && ps.triggerFired),
        triggerFiredAt: (ps && ps.triggerFiredAt != null) ? ps.triggerFiredAt : 0,
        triggerLastTurn: (ps && ps.triggerLastTurn != null) ? ps.triggerLastTurn : null,
        triggerDelayedUntil: (ps && ps.triggerDelayedUntil != null) ? ps.triggerDelayedUntil : null,
        triggerCount: (ps && ps.triggerCount) || 0,
        viewedBy: ps && isPlain(ps.viewedBy) ? JSON.parse(JSON.stringify(ps.viewedBy)) : {},
    });
}

const MANIFEST_PATCH_KEYS = [
    'bucket', 'virtualPath', 'owner', 'ownerUid', 'subjects', 'subjectIds', 'appId',
    'eventId', 'eventIds', 'arcId', 'stage', 'kind', 'desc', 'narrativeNote', 'share',
    'tags', 'aliases', 'triggers', 'triggerMatch', 'triggerAction', 'triggerEventId',
    'triggerTargets', 'triggerOnce', 'onViewed', 'notBefore', 'role', 'hidden', 'id',
    'scope', 'defaultRevealState',
];

/** Apply a validated metadata patch, keeping per-chat state strictly isolated in `m.photoState` (never in shared library index). */
export async function saveAssetMetaWith(host, idOrKey, rawPatch) {
    if (!isPlain(rawPatch) || !isSafeKey(idOrKey)) return null;
    const patch = sanitizeJsonObject(JSON.parse(JSON.stringify(rawPatch)));
    const lib = host.lib;
    const alive = host.isAlive || (() => true);
    await lib.loadStore();
    if (!alive()) return null;
    const m = host.getMem();
    const it = host.resolveAsset(idOrKey);
    const key = (it && it.key) || (hasOwn(lib.store.items || {}, idOrKey) ? idOrKey : '');
    if (!key || !isSafeKey(key)) return null;
    const circuit = typeof lib.circuitOf === 'function' ? lib.circuitOf(key) : ((it && it.circuit) || '');
    if (circuit === 'other') return null;
    const uidDirty = !!(m && ensureCastUids(m).changed);
    let psDirty = false;
    const isLib = circuit === 'library' || circuit === 'inbox';
    const sharedBranch = isSharedBranchStore(lib.store, host.storeId || lib.chatId || '');
    const cur = (lib.store.items && hasOwn(lib.store.items, key) && isPlain(lib.store.items[key])) ? lib.store.items[key] : {};
    const base = Object.assign({ key, circuit }, it || {}, cur);
    if (cur.virtualPath) base.virtualPathCustom = true;

    const hasChatPatch = ['revealState', 'released', 'holders', 'never', 'offeredToAi', 'triggerFired', 'triggerFiredAt'].some(k => hasOwn(patch, k));
    const touchesAliases = hasOwn(patch, 'id') || hasOwn(patch, 'aliases');
    const hadAliases = touchesAliases && isPlain(lib.store) && hasOwn(lib.store, 'aliases');
    const prevAliases = hadAliases ? cloneSanitized(lib.store.aliases) : undefined;
    const hadAliasScope = touchesAliases && isPlain(lib.store) && hasOwn(lib.store, '_aliasScope');
    const prevAliasScope = hadAliasScope ? cloneSanitized(lib.store._aliasScope) : undefined;
    const hadStoreItem = !!(lib.store.items && hasOwn(lib.store.items, key));
    const prevStoreItem = hadStoreItem ? cloneSanitized(lib.store.items[key]) : undefined;
    const rollbackStore = () => {
        if (lib.store && isPlain(lib.store.items)) {
            if (hadStoreItem) lib.store.items[key] = cloneSanitized(prevStoreItem);
            else delete lib.store.items[key];
        }
        if (touchesAliases && isPlain(lib.store)) {
            if (hadAliases) lib.store.aliases = cloneSanitized(prevAliases);
            else delete lib.store.aliases;
            if (hadAliasScope) lib.store._aliasScope = cloneSanitized(prevAliasScope);
            else delete lib.store._aliasScope;
        }
    };
    const applyPhotoState = () => {
        if (!hasChatPatch || !m) return;
        const ps = ensurePhotoState(m, base);
        if (!ps) return;
        if (hasOwn(patch, 'revealState')) {
            if (REVEAL_SET.has(patch.revealState)) ps.revealState = patch.revealState;
            else if (!patch.revealState) delete ps.revealState;
        } else if (hasOwn(patch, 'released')) {
            ps.revealState = patch.released ? 'released' : 'held';
        }
        if (hasOwn(patch, 'holders') && Array.isArray(patch.holders)) ps.holders = normalizeHolders(patch.holders, m);
        if (hasOwn(patch, 'never') && Array.isArray(patch.never)) ps.never = normalizeRefList(patch.never, 32);
        if (hasOwn(patch, 'offeredToAi')) { if (patch.offeredToAi) ps.offeredToAi = true; else delete ps.offeredToAi; }
        if (hasOwn(patch, 'triggerFired')) {
            if (patch.triggerFired) ps.triggerFired = true;
            else { delete ps.triggerFired; delete ps.triggerFiredAt; delete ps.triggerLastTurn; delete ps.triggerDelayedUntil; }
        }
        if (hasOwn(patch, 'triggerFiredAt')) {
            if (patch.triggerFiredAt != null && patch.triggerFiredAt !== '' && Number.isFinite(Number(patch.triggerFiredAt))) ps.triggerFiredAt = Number(patch.triggerFiredAt);
            else if (patch.triggerFiredAt == null || patch.triggerFiredAt === '') delete ps.triggerFiredAt;
        }
        psDirty = true;
    };

    const next = Object.assign({}, cur);
    let storeDirty = false;
    if (hasChatPatch && !isLib && !sharedBranch) {
        if (hasOwn(patch, 'revealState')) {
            if (REVEAL_SET.has(patch.revealState)) { next.revealState = patch.revealState; next.released = patch.revealState === 'released'; }
            else { delete next.revealState; delete next.released; }
            storeDirty = true;
        } else if (hasOwn(patch, 'released')) {
            next.released = !!patch.released;
            next.revealState = patch.released ? 'released' : 'held';
            storeDirty = true;
        }
        if (hasOwn(patch, 'holders') && Array.isArray(patch.holders)) { next.holders = normalizeHolders(patch.holders, m); storeDirty = true; }
        if (hasOwn(patch, 'never') && Array.isArray(patch.never)) { next.never = normalizeRefList(patch.never, 32); storeDirty = true; }
        if (hasOwn(patch, 'offeredToAi') && !patch.offeredToAi && hasOwn(next, 'offeredToAi')) { delete next.offeredToAi; storeDirty = true; }
    }

    const touchedManifest = MANIFEST_PATCH_KEYS.some(k => hasOwn(patch, k));
    if (touchedManifest) {
        const draft = Object.assign({}, base);
        for (const k of MANIFEST_PATCH_KEYS) if (hasOwn(patch, k)) draft[k] = patch[k];
        if (hasOwn(patch, 'virtualPath')) draft.virtualPathCustom = !!sanitizeVirtualPath(patch.virtualPath);
        if (hasOwn(patch, 'owner') && !hasOwn(patch, 'ownerUid')) {
            const ow = String(patch.owner || '').trim();
            draft.ownerUid = (!ow || ow === 'shared') ? '' : uidForChar(m, ow);
        }
        if (hasOwn(patch, 'eventIds') && !hasOwn(patch, 'eventId')) draft.eventId = '';
        if (hasOwn(patch, 'eventId') && !hasOwn(patch, 'eventIds')) draft.eventIds = patch.eventId ? [patch.eventId] : [];
        if (hasOwn(patch, 'subjects') && !hasOwn(patch, 'subjectIds')) draft.subjectIds = [];
        if (hasOwn(patch, 'subjectIds') && !hasOwn(patch, 'subjects')) draft.subjects = [];
        const norm = normalizeAssetMeta(draft, { m, folder: (splitKey(key) || {}).folder || '', circuit, existingAssetIds: assetIdIndex(lib.store) });
        for (const k of ['bucket', 'appId', 'arcId', 'stage', 'kind', 'desc', 'narrativeNote', 'share', 'tags', 'aliases', 'triggers', 'triggerMatch', 'triggerAction', 'triggerEventId', 'triggerTargets', 'triggerOnce', 'onViewed', 'scope', 'defaultRevealState']) {
            if (hasOwn(patch, k)) next[k] = norm[k];
        }
        if (hasOwn(patch, 'virtualPath')) {
            const vp = sanitizeVirtualPath(patch.virtualPath);
            if (vp) next.virtualPath = vp; else delete next.virtualPath;
        }
        if (hasOwn(patch, 'owner') || hasOwn(patch, 'ownerUid')) {
            next.owner = norm.owner;
            next.ownerUid = norm.ownerUid;
        }
        if (hasOwn(patch, 'subjects') || hasOwn(patch, 'subjectIds')) next.subjects = norm.subjects;
        if (hasOwn(patch, 'eventId') || hasOwn(patch, 'eventIds')) { next.eventIds = norm.eventIds; next.eventId = norm.eventId; }
        if (hasOwn(patch, 'notBefore')) next.notBefore = Number(patch.notBefore) > 0 ? Number(patch.notBefore) : null;
        if (hasOwn(patch, 'role')) next.role = patch.role === 'event' ? 'event' : 'saved';
        if (hasOwn(patch, 'hidden')) next.hidden = !!patch.hidden;
        if (norm.assetId && !next.assetId) next.assetId = norm.assetId;
        const aliasTarget = next.assetId || key;
        const aliasScope = isLib ? 'library' : 'chat';
        if (hasOwn(patch, 'id')) {
            const newId = slugify(patch.id);
            const oldId = (it && it.id) || cur.id || '';
            if (newId) {
                if (oldId && oldId !== newId) {
                    recordAliases(lib.store, [oldId], aliasTarget, { scope: aliasScope });
                    next.aliases = [...new Set([...(next.aliases || []), oldId])].slice(0, 32);
                }
                next.id = newId;
            }
        }
        if (hasOwn(patch, 'aliases') && Array.isArray(next.aliases) && next.aliases.length) {
            recordAliases(lib.store, next.aliases, aliasTarget, { scope: aliasScope });
        }
        storeDirty = true;
    }

    // Persist newly minted cast UIDs before writing manifest references, while deferring photoState until saveStore succeeds.
    if (uidDirty && storeDirty && typeof host.saveMemory === 'function') host.saveMemory();
    if (storeDirty) {
        next.at = Date.now();
        lib.store.items[key] = next;
        try {
            await lib.saveStore({ throwIfUnloaded: true });
        } catch (err) {
            rollbackStore();
            throw err;
        }
        if (!alive()) return null;
        applyPhotoState();
        if (Array.isArray(lib.raw) && lib.raw.length) {
            lib.rebuild();
        } else if (it) {
            Object.assign(it, next);
            if (hasOwn(patch, 'virtualPath')) {
                if (next.virtualPath) { it.virtualPath = next.virtualPath; it.virtualPathCustom = true; }
                else { it.virtualPathCustom = false; it.virtualPath = defaultVirtualPath(Object.assign({}, it, { circuit }), m); }
            }
            if (hasOwn(patch, 'revealState') && !next.revealState && !isLib && !sharedBranch) {
                delete it.revealState;
                delete it.released;
            }
            if (hasOwn(patch, 'offeredToAi') && !patch.offeredToAi && !isLib && !sharedBranch) {
                delete it.offeredToAi;
            }
        }
    } else {
        applyPhotoState();
    }
    if ((psDirty || (uidDirty && !storeDirty)) && typeof host.saveMemory === 'function') host.saveMemory();
    if ((storeDirty || uidDirty || psDirty) && typeof host.onUpdated === 'function') host.onUpdated();
    let updated = host.resolveAsset(key);
    if (!updated) {
        updated = Object.assign({}, base, next);
        if (hasOwn(patch, 'virtualPath') && !next.virtualPath) { delete updated.virtualPath; updated.virtualPathCustom = false; }
        if (hasOwn(patch, 'revealState') && !next.revealState && !isLib && !sharedBranch) { delete updated.revealState; delete updated.released; }
    }
    return buildAssetMetaView(updated, m);
}

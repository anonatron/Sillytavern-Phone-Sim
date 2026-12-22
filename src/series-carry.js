// Multi-Book / Series Carry-Forward: snapshot export, spoiler-safe inspection,
// and atomic replace/merge import for starting a sequel chat without Book 1
// message indices, ephemeral backlog, cross-chat private media, or API credentials.

import { scrubProseCredentials, flattenHiddenTags } from './ai-propose.js';
import { normalizeNarrativeProfile, stripHiddenBlocks } from './narrative-handoff.js';
import {
    isCharUid,
    freshCharUid,
    usedCharUids,
    charUidMap,
    uidForChar,
    isAssetId,
    isMeaningfulMemory,
    effectiveNeverRefs,
} from './asset-manifest.js';
import { LIB_FOLDER, INBOX_FOLDER, CHAT_PREFIX, splitKey } from './vault.js';
import {
    isSafeLocalRasterUrl,
    sanitizeIconImageRef,
    isChatScopedIconImage,
    sanitizeThemeLayer,
    sanitizeAppSkin,
} from './phone-theme.js';
import { normalizeWorldDesign, safeDesignColor } from './world-design.js';
import { emptyPhotoCallbacks, isMeaningfulPhotoCallbacks } from './photo-callbacks.js';
import { arcStatus, threadParties } from './arcs.js';
import { sanitizePermissions, MAX_SECTION_CHARS, validateAppCode } from './app-patch.js';
import { sanitizeAppLimitsPatch, normalizeAppId } from './app-bridge.js';
import { detectSecretLeaks } from './epistemic.js';
import { parseIso } from './weather.js';
import { newEvent, parseTimeMin } from './events.js';
import { newRule } from './rules.js';
import {
    isMeaningfulExtraApps,
    emptyExtraShared,
    rewriteExtraAppsCharId,
} from './phone-extra-apps.js';
import {
    isMeaningfulMechanics,
    rewriteMechanicsCharId,
} from './phone-mechanics.js';
import {
    rewriteInteractionsCharId,
    safeOwnerId,
} from './phone-interactions.js';

export const SERIES_SCHEMA = 'phonesim-series-v1';
export const MAX_SERIES_SNAPSHOT_BYTES = 8 * 1024 * 1024;
export const MAX_MEDIA_DATA_URI_BYTES = 64 * 1024;

export const DEFAULT_CARRY_SECTIONS = Object.freeze({
    cast: true,
    world: true,
    themes: true,
    relationships: true,
    knowledge: true,
    arcs: true,
    apps: true,
    media: true,
    extras: true,
});

export const CARRY_SECTION_KEYS = Object.freeze(Object.keys(DEFAULT_CARRY_SECTIONS));
const CARRY_SECTION_SET = new Set(CARRY_SECTION_KEYS);

export const EPHEMERAL_MEMORY_KEYS = Object.freeze([
    'blocks', 'memCursor', 'turn', 'backlog', 'queue', 'pending',
    'publicFeeds', 'sharedSeq', 'sharedSeen', 'sharedFeedsDone', 'feedLast',
    'eventLog', 'outreachLog', 'ruleLog', 'loreInbox', 'memoryInbox',
    'narratorNotes', 'conflicts', 'watcher', 'photoSuggestions', 'photoCallbacks',
    'snoopLog', 'alerts', 'socialStories', 'hiddenChats', 'deferred', 'suggestions',
    'groupBeat', 'feedsDoneDay', 'appActivity', 'appHistory', 'appBlueprintDraft',
    'appIdeas', 'appSchedule', 'acts', 'activityLog', 'usage', 'callLog', 'promptLog',
    'images', 'imageSlots', 'imageLog', 'photoState', 'scene', 'trigPrev',
    'sceneSeen', 'npcSeen', 'npcUsed', 'lastOffscreenShown', 'newChatPrompted',
]);

const BAD_KEYS = new Set([
    '__proto__', 'constructor', 'prototype', 'toString', 'valueOf',
    'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString',
    '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);
const BAD_KEYS_LOWER = new Set([...BAD_KEYS].map(k => k.toLowerCase()));

const DEFAULT_OFF_CAPS = Object.freeze(['wallet']);
const RESOLVED_ARC_STATUSES = new Set(['resolved', 'done', 'abandoned', 'archived']);
const RESOLVED_THREAD_STATUSES = new Set(['resolved', 'done', 'closed', 'abandoned', 'archived']);
const REL_CHAR_ID_FIELDS = Object.freeze(['rel', 'nick', 'num', 'feel', 'relHistory']);
const REL_CHAR_FIELDS = Object.freeze(['rel', 'nick', 'num', 'feel', 'relHistory', 'netRel']);
const KNOW_CHAR_FIELDS = Object.freeze(['knows', 'beliefs']);
const CAST_ENTITY_MAP_KEYS = new Set([...REL_CHAR_FIELDS, 'knows', 'networks', 'userSet']);
const APP_CODE_SECTIONS = Object.freeze(['html', 'css', 'js']);
const APP_CODE_SECTION_SET = new Set(APP_CODE_SECTIONS);
const EXTRA_SHARED_ARRAY_KEYS = Object.freeze(['mapPins', 'places', 'stations', 'episodes', 'sharedPlaylists']);
const ALLOWED_MEDIA_SCOPES = new Set(['', 'library', 'story']);
const ALLOWED_ASSET_SCOPES = new Set(['', 'library']);
const ALLOWED_MEDIA_KINDS = new Set([
    'profile', 'wallpaper', 'photo', 'selfie', 'post', 'news', 'meme',
    'reaction', 'scene', 'overlay', 'expression', 'icon', 'map', 'ignore',
    'avatar', 'ui',
]);

const INDEX_KEYS = new Set([
    'mesId', 'msgIdx', 'mesIdx', '_order', 'order',
    'lastTurn', 'fromTurn', 'stageTurn', 'lastSeedTurn', 'lastAdvanceTurn', 'lastHintTurn',
    'armedTurn', 'delayedUntil', 'sendDate', 'srcHash', 'recordKeys', 'publicIds', 'queueId',
    'lastStoryMin', 'lastStoryDay', 'nextDue', 'lastAt',
]);

const STRICT_SECRET_KEY_RE = /^(?:api[_-]?key|x[_-]?api[_-]?key|x[_-]?goog[_-]?api[_-]?key|x[_-]?auth[_-]?token|api[_-]?secret|openrouter[_-]?key|custom[_-]?key|custom[_-]?url|custom[_-]?headers|custom[_-]?include[_-]?headers|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|session[_-]?token|secret[_-]?key|client[_-]?secret|private[_-]?key|authorization|proxy[_-]?authorization|auth[_-]?header|bearer|password|passwd|set[_-]?cookie|proxy[_-]?key|openai[_-]?key|claude[_-]?key|anthropic[_-]?key|gemini[_-]?key|endpoint[_-]?key|connection[_-]?profiles?|profile[_-]?key|credentials?)$/i;
const SOFT_SECRET_KEY_RE = /^(?:token|cookie)$/i;
const IN_AUTH_SECRET_KEYS = new Set(['key', 'secret', 'profileid', 'profile_id', 'profile-id', 'token', 'cookie', 'bearer', 'password']);
const AUTH_CONTAINER_RE = /^(?:auth|ai|provider|providers|connection|connections|connectionManager|connectionProfile|endpoint|endpoints|headers|oauth|vision|images|tiers|llm|api|settings|settingsOverride)$/i;

const CRED_QUERY_RE = /([?&](?:key|api[_-]?key|apikey|x[_-]?api[_-]?key|x[_-]?goog[_-]?api[_-]?key|x[_-]?auth[_-]?token|api[_-]?secret|openrouter[_-]?key|token|access[_-]?token|auth[_-]?token|id[_-]?token|session[_-]?token|refresh[_-]?token|client[_-]?secret)=)[^&\s"'<>]+/gi;
const CRED_QUERY_TEST_RE = /[?&](?:key|api[_-]?key|apikey|x[_-]?api[_-]?key|x[_-]?goog[_-]?api[_-]?key|x[_-]?auth[_-]?token|api[_-]?secret|openrouter[_-]?key|token|access[_-]?token|auth[_-]?token|id[_-]?token|session[_-]?token|refresh[_-]?token|client[_-]?secret)=/i;
const CRED_USERINFO_RE = /(\/\/)[^/\s:@]+:[^/\s@]+@/g;
const CRED_USERINFO_TEST_RE = /\/\/[^/\s:@]+:[^/\s@]+@/;
const PROSE_BEARER_RE = /\b(Bearer)\s+([A-Za-z0-9._~+/=-]{11,}[A-Za-z0-9_~+/=-])/gi;
const PROSE_BASIC_RE = /\b(Basic)\s+([A-Za-z0-9+/]{12,}={0,2})(?![A-Za-z0-9+/=-])/gi;
const CRED_TOKEN_RE = /\b(?:(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g;
const CRED_TOKEN_TEST_RE = /\b(?:(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/;
const DUMMY_KEY_RE = /^(?:placeholder|not-needed|no-api-key|changeme|undefined)$/i;
const MIN_SECRET_LEN = 8;

const NON_LIB_PHONESIM_ANY_RE = /PhoneSim_(?!library(?:$|\/|[?#&]))/i;
const ENCODED_TRAV_RE = /%(?:2e|2f|5c|00)/i;
const SAFE_RASTER_DATA_RE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const RASTER_EXT_RE = /\.(?:png|jpe?g|gif|webp|avif|bmp)$/i;
const BARE_IMG_ID_RE = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
const SKIN_APP_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/i;
const LORE_UID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const ARRAY_INDEX_RE = /^(?:0|[1-9]\d*)$/;
const FORUM_PASS_HASH_RE = /\bAPP_PASS_HASH\s*=\s*(["'])[0-9a-f]{8}\1/gi;
const NON_ASCII_RE = /[^\x00-\x7f]/;
const HIDDEN_TAG_NAME_RE = /<\/?(?:think|filter)\b/gi;

const WALLET_LEDGER_KEYS = new Set(['ledger', 'transactions', 'receipts', 'history', 'pendingReceipts']);
const MAPS_TRANSIENT_KEYS = new Set(['lastCheckIn', 'lastCheckInAt', 'history', 'recentSearches', 'checkIns']);
const MUSIC_TRANSIENT_KEYS = new Set(['current', 'nowPlaying', 'playing', 'position', 'queue']);
const CLOCK_TRANSIENT_KEYS = new Set(['running', 'stopwatch', 'ringing']);
const ALARM_TRANSIENT_KEYS = new Set(['snoozedUntil', 'lastFiredKey']);

const MAX_CLONE_DEPTH = 32;
const MAX_SNAPSHOT_NODES = 200_000;
const MAX_SNAPSHOT_ARRAY = 50_000;
const MAX_SNAPSHOT_KEYS = 20_000;
const MAX_MEMORY_LOG = 100;
const MAX_LORE_MAP = 1000;
const MAX_STORY_DAY = 1_000_000;
const MAX_INSPECT_MEDIA = 500;
const MAX_MEDIA_COUNT_SCAN = 5000;
const MAX_CONFLICTS_PER_KIND = 500;
const MAX_SPOILER_CAST = 200;
const MAX_SECRET_NAMES_PER_CHAR = 32;
const MAX_TOTAL_SECRET_NAMES = 400;
const MAX_PREMISE_SEGMENTS = 1000;
const MAX_WORD_SECRETS = 300;
const MAX_SPOILER_CHECKS = 5000;
const MAX_SPOILER_CACHE = 4096;
const HIDDEN_WARNING_TEXT = 'A hidden item generated a carry-forward warning.';

const _utf8Encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;

function hasOwn(o, k) {
    if (!o || typeof o !== 'object') return false;
    return Object.prototype.hasOwnProperty.call(o, k);
}

function isPlain(v) {
    if (!v || typeof v !== 'object') return false;
    try {
        if (Array.isArray(v)) return false;
        const p = Object.getPrototypeOf(v);
        return p === Object.prototype || p === null;
    } catch (_e) {
        return false;
    }
}

function isProtoKey(k) {
    return BAD_KEYS.has(k) || BAD_KEYS_LOWER.has(k.toLowerCase()) || (k in Object.prototype);
}

function isBadKey(raw) {
    if (typeof raw !== 'string') return true;
    const t = raw.trim();
    if (!t) return true;
    return isProtoKey(raw) || isProtoKey(t);
}

function isSafeKey(k) {
    return typeof k === 'string' && k.length > 0 && !/[\u0000-\u001f\u007f]/.test(k) && !isBadKey(k);
}

function jsonReviver(k, v) {
    if (k === '') return v;
    const t = k.trim();
    if (isProtoKey(k) || (t && isProtoKey(t))) return undefined;
    return v;
}

function safeAssign(target, ...sources) {
    for (const src of sources) {
        if (!src || typeof src !== 'object') continue;
        for (const k of Object.keys(src)) {
            if (isBadKey(k)) continue;
            target[k] = src[k];
        }
    }
    return target;
}

function safeShallowCopy(src) {
    return isPlain(src) ? safeAssign({}, src) : {};
}

function asStr(v) {
    if (typeof v === 'string') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    return '';
}

function strictNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string') {
        const t = v.trim();
        if (!t) return null;
        const n = Number(t);
        return Number.isFinite(n) ? n : null;
    }
    return null;
}

function strictDay(v) {
    const n = strictNum(v);
    if (n === null || n < 1) return null;
    const d = Math.floor(n);
    return (Number.isSafeInteger(d) && d <= MAX_STORY_DAY) ? d : null;
}

function safeJsonKey(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return 's:' + v;
    if (typeof v === 'number') return Number.isFinite(v) ? 'n:' + String(v) : '';
    if (typeof v === 'boolean') return 'b:' + String(v);
    if (typeof v !== 'object') return '';
    try {
        const s = JSON.stringify(v);
        return typeof s === 'string' ? 'j:' + s : '';
    } catch (_e) {
        return '';
    }
}

function slugAscii(s) {
    return asStr(s).toLowerCase().replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 40);
}

function escRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeCardKey(raw) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim().slice(0, 160).trim();
    return isSafeKey(s) ? s : '';
}

function byteLengthOf(str) {
    const s = asStr(str);
    if (!s) return 0;
    if (_utf8Encoder) return _utf8Encoder.encode(s).byteLength;
    let bytes = 0;
    for (let i = 0; i < s.length; i++) {
        const cp = s.codePointAt(i);
        if (cp <= 0x7f) bytes += 1;
        else if (cp <= 0x7ff) bytes += 2;
        else if (cp <= 0xffff) bytes += 3;
        else { bytes += 4; i++; }
    }
    return bytes;
}

function collectConfiguredSecrets(settings) {
    if (!isPlain(settings)) return [];
    const secrets = new Set();
    const addKey = v => {
        const t = typeof v === 'string' ? v.trim() : '';
        if (t.length >= MIN_SECRET_LEN && !DUMMY_KEY_RE.test(t)) secrets.add(t);
    };
    const addUrl = v => {
        const t = typeof v === 'string' ? v.trim() : '';
        if (t.length < MIN_SECRET_LEN || (!t.includes('://') && !t.includes('.') && !t.includes(':'))) return;
        secrets.add(t);
        const trimmed = t.replace(/\/+$/, '');
        if (trimmed.length >= MIN_SECRET_LEN) secrets.add(trimmed);
        try {
            const u = new URL(t);
            if (u.origin && u.origin !== 'null' && u.origin.length >= MIN_SECRET_LEN) secrets.add(u.origin);
            if (u.host && u.host.length >= 6 && (u.host.includes('.') || u.host.includes(':'))) secrets.add(u.host);
        } catch (_e) { /* non-URL string */ }
    };
    const keyFields = [
        'customKey', 'apiKey', 'custom_key', 'api_key', 'apiSecret', 'api_secret',
        'openrouterKey', 'openrouter_key', 'accessToken', 'authToken', 'refreshToken',
        'clientSecret', 'secretKey', 'privateKey', 'password', 'key',
    ];
    const scanCfg = cfg => {
        if (!isPlain(cfg)) return;
        for (const k of keyFields) {
            if (hasOwn(cfg, k)) addKey(cfg[k]);
        }
        if (hasOwn(cfg, 'customUrl')) addUrl(cfg.customUrl);
        if (hasOwn(cfg, 'custom_url')) addUrl(cfg.custom_url);
    };
    scanCfg(settings.vision);
    scanCfg(settings.images);
    scanCfg(settings.ai);
    if (isPlain(settings.ai) && isPlain(settings.ai.tiers)) {
        for (const t of Object.values(settings.ai.tiers)) scanCfg(t);
    }
    if (isPlain(settings.settingsOverride)) {
        scanCfg(settings.settingsOverride.vision);
        scanCfg(settings.settingsOverride.images);
        scanCfg(settings.settingsOverride.ai);
    }
    return [...secrets].sort((a, b) => b.length - a.length);
}

const isBearerToken = tok => (
    /[0-9._~+/=]/.test(tok)
    || /[a-z][A-Z]/.test(tok)
    || (tok.length >= 20 && !/^[a-z]+(?:-[a-z]+)*$/.test(tok))
);
const isBasicToken = tok => /[0-9+/=]/.test(tok) || /[a-z][A-Z]/.test(tok);

/**
 * Scrub configured settings secrets and high-entropy credential tokens from app
 * HTML/CSS/JS without rewriting ordinary JS/CSS identifiers like `password ===`.
 */
function scrubCodeCredentials(text, settings = null) {
    if (typeof text !== 'string' || !text) return '';
    let out = text;
    const secrets = collectConfiguredSecrets(settings);
    for (const sec of secrets) {
        if (out.includes(sec)) out = out.split(sec).join('[redacted]');
    }
    return out
        .replace(CRED_USERINFO_RE, '$1[redacted]@')
        .replace(PROSE_BEARER_RE, (full, kw, tok) => (isBearerToken(tok) ? `${kw} [redacted]` : full))
        .replace(PROSE_BASIC_RE, (full, kw, tok) => (isBasicToken(tok) ? `${kw} [redacted]` : full))
        .replace(CRED_QUERY_RE, '$1[redacted]')
        .replace(CRED_TOKEN_RE, '[redacted]');
}

function scrubProse(text, settings = null) {
    if (typeof text !== 'string' || !text) return '';
    const out = scrubProseCredentials(text, settings);
    return out.replace(CRED_QUERY_RE, '$1[redacted]');
}

function hasCredentialInRef(raw, settings = null) {
    if (typeof raw !== 'string' || !raw) return false;
    if (SAFE_RASTER_DATA_RE.test(raw)) return false;
    const dec = safeDecode(raw);
    const samples = dec.ok && dec.text !== raw ? [raw, dec.text] : [raw];
    const secrets = collectConfiguredSecrets(settings);
    for (const s of samples) {
        if (s.includes('[redacted]')) return true;
        if (CRED_QUERY_TEST_RE.test(s) || CRED_USERINFO_TEST_RE.test(s) || CRED_TOKEN_TEST_RE.test(s)) return true;
        for (const sec of secrets) {
            if (s.includes(sec)) return true;
        }
    }
    return false;
}

function cleanLine(val, maxLen, settings = null) {
    if (typeof val !== 'string' && !(typeof val === 'number' && Number.isFinite(val))) return '';
    const s = scrubProse(String(val), settings)
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return s.slice(0, maxLen).trim();
}

function cleanText(val, maxLen, settings = null) {
    if (typeof val !== 'string' && !(typeof val === 'number' && Number.isFinite(val))) return '';
    const s = scrubProse(String(val), settings)
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ')
        .trim();
    return s.slice(0, maxLen).trim();
}

/** Normalize a partial/full carry-forward sections map against `DEFAULT_CARRY_SECTIONS`. */
export function normalizeCarrySections(raw, fallback = DEFAULT_CARRY_SECTIONS) {
    const out = {};
    const src = isPlain(raw) ? raw : null;
    for (const k of CARRY_SECTION_KEYS) {
        const fb = fallback && hasOwn(fallback, k) ? !!fallback[k] : true;
        out[k] = (src && hasOwn(src, k) && typeof src[k] === 'boolean') ? src[k] : fb;
    }
    return out;
}

/* ------------------------------------------------------------------ Safe Cloning */

function makeCloneBudget() {
    return { nodes: 0, maxNodes: MAX_SNAPSHOT_NODES, truncated: false };
}

function bumpBudget(budget) {
    if (!budget) return true;
    if (++budget.nodes > budget.maxNodes) {
        budget.truncated = true;
        return false;
    }
    return true;
}

function shouldSkipProp(k, inAuth, pLow, opts) {
    if (isBadKey(k)) return true;
    if (STRICT_SECRET_KEY_RE.test(k)) return true;
    if (SOFT_SECRET_KEY_RE.test(k) && (inAuth || !opts.allowAppDataTokens)) return true;
    const kLow = k.toLowerCase();
    if (inAuth && IN_AUTH_SECRET_KEYS.has(kLow)) return true;
    if (inAuth && pLow === 'vision' && kLow === 'check') return true;
    if ((pLow === 'settings' || pLow === 'settingsoverride') && (kLow === 'ai' || kLow === 'vision' || kLow === 'images')) return true;
    if (opts.stripIndices && INDEX_KEYS.has(k) && !(opts.keepOrderAndTurn && k === 'order')) return true;
    if (opts.stripTurn && !opts.keepOrderAndTurn && k === 'turn') return true;
    if (opts.stripAt && k === 'at') return true;
    return false;
}

/**
 * `BAD_KEYS`-safe, cycle-safe, budget-bounded deep clone that strips credential
 * keys, scrubs prose credentials, and optionally strips Book 1 message-index /
 * turn-counter keys. Preserves array positions (replacing dropped slots with `null`).
 */
function safeClone(val, opts = {}, depth = 0, inAuth = false, parentKey = '', seen = null) {
    if (opts.budget && !bumpBudget(opts.budget)) return undefined;
    if (val === null || val === undefined) return val;
    if (typeof val === 'boolean') return val;
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    if (typeof val === 'string') {
        if (SAFE_RASTER_DATA_RE.test(val)) return val;
        return opts.scrub !== false ? scrubProse(val, opts.settings || null) : val;
    }
    if (typeof val !== 'object') return undefined;
    if (depth > MAX_CLONE_DEPTH) {
        if (opts.budget) opts.budget.truncated = true;
        return undefined;
    }
    const tracker = seen || new WeakSet();
    if (tracker.has(val)) {
        if (opts.budget) opts.budget.truncated = true;
        return undefined;
    }
    tracker.add(val);
    try {
        if (Array.isArray(val)) {
            const out = new Array(val.length);
            for (let i = 0; i < val.length; i++) {
                const cv = safeClone(val[i], opts, depth + 1, inAuth, parentKey, tracker);
                out[i] = cv === undefined ? null : cv;
            }
            return out;
        }
        if (!isPlain(val)) return undefined;
        const out = {};
        const pLow = parentKey ? parentKey.toLowerCase() : '';
        for (const k of Object.keys(val)) {
            if (shouldSkipProp(k, inAuth, pLow, opts)) continue;
            const nextAuth = inAuth || AUTH_CONTAINER_RE.test(k);
            const cv = safeClone(val[k], opts, depth + 1, nextAuth, k, tracker);
            if (cv !== undefined) out[k] = cv;
        }
        return out;
    } finally {
        tracker.delete(val);
    }
}

/**
 * Clone a map whose immediate keys are entity IDs (character IDs, app IDs, etc.)
 * so IDs like `cookie`, `token`, `ai`, `vision`, or `settings` are neither dropped
 * as credential keys nor treated as auth containers.
 */
function cloneEntityMap(raw, valueFn, { budget = null, skipKey = null } = {}) {
    const out = {};
    if (!isPlain(raw)) return out;
    if (budget && !bumpBudget(budget)) return out;
    for (const k of Object.keys(raw)) {
        if (!isSafeKey(k)) continue;
        if (skipKey && skipKey(k)) continue;
        const cv = valueFn(raw[k], k);
        if (cv !== undefined) out[k] = cv;
    }
    return out;
}

function cloneCastProfileRaw(raw, opts = {}) {
    if (!isPlain(raw)) return null;
    if (opts.budget && !bumpBudget(opts.budget)) return null;
    const out = {};
    for (const k of Object.keys(raw)) {
        if (!isSafeKey(k)) continue;
        if (CAST_ENTITY_MAP_KEYS.has(k)) {
            if (isPlain(raw[k])) {
                const subOpts = k === 'relHistory' ? safeAssign({}, opts, { stripAt: !!opts.stripIndices }) : opts;
                out[k] = cloneEntityMap(raw[k], v => safeClone(v, subOpts, 2), { budget: opts.budget });
            } else {
                const cv = safeClone(raw[k], opts, 1);
                if (cv !== undefined) out[k] = cv;
            }
            continue;
        }
        if (shouldSkipProp(k, false, '', opts)) continue;
        const nextAuth = AUTH_CONTAINER_RE.test(k);
        const cv = safeClone(raw[k], opts, 1, nextAuth, k);
        if (cv !== undefined) out[k] = cv;
    }
    return out;
}

function cloneThemeLayerRaw(raw, opts = {}) {
    if (!isPlain(raw)) return null;
    if (opts.budget && !bumpBudget(opts.budget)) return null;
    const out = {};
    for (const k of Object.keys(raw)) {
        if (!isSafeKey(k)) continue;
        if (k === 'customCss' && typeof raw[k] === 'string') {
            if (opts.budget && !bumpBudget(opts.budget)) continue;
            out[k] = opts.scrub !== false ? scrubCodeCredentials(raw[k], opts.settings || null) : raw[k];
            continue;
        }
        if ((k === 'appSkins' || k === 'terms') && isPlain(raw[k])) {
            out[k] = cloneEntityMap(raw[k], v => safeClone(v, opts, 2), { budget: opts.budget });
            continue;
        }
        if (shouldSkipProp(k, false, '', opts)) continue;
        const cv = safeClone(raw[k], opts, 1, AUTH_CONTAINER_RE.test(k), k);
        if (cv !== undefined) out[k] = cv;
    }
    return out;
}

function cloneAppObject(raw, opts = {}) {
    if (!isPlain(raw)) return null;
    if (opts.budget && !bumpBudget(opts.budget)) return null;
    const out = {};
    const dataOpts = safeAssign({}, opts, { keepOrderAndTurn: true, allowAppDataTokens: true, stripTurn: false });
    for (const k of Object.keys(raw)) {
        if (!isSafeKey(k)) continue;
        if (APP_CODE_SECTION_SET.has(k)) {
            if (opts.budget && !bumpBudget(opts.budget)) continue;
            const v = raw[k];
            if (typeof v === 'string') {
                out[k] = opts.scrub !== false ? scrubCodeCredentials(v, opts.settings || null) : v;
            } else if (v === null) {
                out[k] = null;
            } else if (v !== undefined) {
                out[k] = safeClone(v, opts, 1);
            }
            continue;
        }
        if (k === 'data' || k === 'levers') {
            const cv = safeClone(raw[k], dataOpts, 1, false, '');
            if (cv !== undefined) out[k] = cv;
            continue;
        }
        if (k === 'permissions' && isPlain(raw[k])) {
            out[k] = cloneEntityMap(raw[k], v => safeClone(v, opts, 2), { budget: opts.budget });
            continue;
        }
        if (shouldSkipProp(k, false, '', opts)) continue;
        const cv = safeClone(raw[k], opts, 1, AUTH_CONTAINER_RE.test(k), k);
        if (cv !== undefined) out[k] = cv;
    }
    return out;
}

function cloneAppFlags(raw, opts = {}) {
    if (!isPlain(raw)) return {};
    const flagOpts = safeAssign({}, opts, { keepOrderAndTurn: true, allowAppDataTokens: true, stripTurn: false });
    return cloneEntityMap(
        raw,
        v => safeClone(v, flagOpts, 1),
        { budget: opts.budget, skipKey: k => STRICT_SECRET_KEY_RE.test(k) },
    );
}

function cloneAppStateRaw(raw, opts = {}) {
    if (!isPlain(raw)) return null;
    if (opts.budget && !bumpBudget(opts.budget)) return null;
    const out = {};
    for (const k of Object.keys(raw)) {
        if (!isSafeKey(k)) continue;
        if (k === 'contacts' && isPlain(raw[k])) {
            out[k] = cloneEntityMap(raw[k], v => safeClone(v, opts, 2), { budget: opts.budget });
            continue;
        }
        if (shouldSkipProp(k, false, '', opts)) continue;
        const cv = safeClone(raw[k], opts, 1, AUTH_CONTAINER_RE.test(k), k);
        if (cv !== undefined) out[k] = cv;
    }
    return out;
}

function cloneMediaItemRaw(raw, opts = {}) {
    if (!isPlain(raw)) return null;
    if (opts.budget && !bumpBudget(opts.budget)) return null;
    const out = {};
    for (const k of Object.keys(raw)) {
        if (!isSafeKey(k)) continue;
        if ((k === 'key' || k === 'url' || k === 'path' || k === 'folder') && typeof raw[k] === 'string') {
            if (opts.budget && !bumpBudget(opts.budget)) continue;
            // Kept verbatim until sanitizeMediaRef validates and drops any ref containing credentials.
            out[k] = raw[k];
            continue;
        }
        if (shouldSkipProp(k, false, '', opts)) continue;
        const cv = safeClone(raw[k], opts, 1, AUTH_CONTAINER_RE.test(k), k);
        if (cv !== undefined) out[k] = cv;
    }
    return out;
}

/** Lossless, `BAD_KEYS`-safe deep clone of live `targetMem` for atomic staging. */
function cloneWorkingValue(val, seen = new WeakMap()) {
    if (val === null || typeof val !== 'object') return val;
    if (seen.has(val)) return seen.get(val);
    if (Array.isArray(val)) {
        const out = new Array(val.length);
        seen.set(val, out);
        for (let i = 0; i < val.length; i++) {
            if (hasOwn(val, i)) out[i] = cloneWorkingValue(val[i], seen);
        }
        return out;
    }
    if (!isPlain(val)) return val;
    const out = {};
    seen.set(val, out);
    for (const k of Object.keys(val)) {
        if (isBadKey(k)) continue;
        out[k] = cloneWorkingValue(val[k], seen);
    }
    return out;
}

function canCommitWorkingMemory(target, work) {
    const workKeys = new Set(Object.keys(work));
    for (const k of Object.keys(target)) {
        if (isBadKey(k)) continue;
        const desc = Object.getOwnPropertyDescriptor(target, k);
        if (!desc) return false;
        if (!workKeys.has(k)) {
            if (!desc.configurable) return false;
        } else if (desc.get || desc.set) {
            if (!desc.set) return false;
        } else if (!desc.writable) {
            return false;
        }
    }
    const extensible = Object.isExtensible(target);
    for (const k of workKeys) {
        if (isBadKey(k)) continue;
        if (!hasOwn(target, k) && !extensible) return false;
    }
    return true;
}

function commitWorkingMemory(target, work) {
    const workKeys = new Set(Object.keys(work));
    for (const k of Object.keys(target)) {
        if (!workKeys.has(k) && !isBadKey(k)) delete target[k];
    }
    for (const k of workKeys) {
        if (isBadKey(k)) continue;
        target[k] = work[k];
    }
}

/* ------------------------------------------------------------------ Passphrases & PINs */

function stripPassphraseField(obj) {
    if (!isPlain(obj)) return false;
    let had = false;
    for (const k of ['passphrase', 'passHash']) {
        if (!hasOwn(obj, k)) continue;
        const v = obj[k];
        if ((typeof v === 'string' && v.trim().length > 0) || (typeof v === 'number' && Number.isFinite(v))) {
            had = true;
        }
        delete obj[k];
    }
    if (had) obj.gated = true;
    return had;
}

function stripBoardsPassphrases(boards) {
    if (!Array.isArray(boards)) return 0;
    let count = 0;
    for (const b of boards) {
        if (stripPassphraseField(b)) count++;
    }
    return count;
}

function stripAppPassphrases(app) {
    if (!isPlain(app)) return 0;
    let count = 0;
    if (stripPassphraseField(app)) count++;
    const hadLever = isPlain(app.levers) && stripPassphraseField(app.levers);
    if (hadLever) count++;
    if (isPlain(app.data) && Array.isArray(app.data.boards)) count += stripBoardsPassphrases(app.data.boards);
    if (Array.isArray(app.boards)) count += stripBoardsPassphrases(app.boards);
    // Replace baked unsalted 32-bit FNV-1a forum hash with a non-hex sentinel so
    // legacy baked isAppLocked() stays fail-closed until the author sets a new passphrase.
    if (typeof app.js === 'string' && (app.kit === 'forum' || app.js.includes('appUnlockKey'))) {
        let replaced = false;
        const nextJs = app.js.replace(FORUM_PASS_HASH_RE, () => {
            replaced = true;
            return 'APP_PASS_HASH="gated"';
        });
        if (replaced) {
            app.js = nextJs;
            if (!isPlain(app.levers)) app.levers = {};
            app.levers.gated = true;
            if (!hadLever) count++;
        }
    }
    return count;
}

function stripKitRuntimeRows(app) {
    if (!isPlain(app) || !isPlain(app.data) || typeof app.kit !== 'string') return;
    const kit = app.kit.trim().toLowerCase();
    if (kit === 'shop' && Array.isArray(app.data.orders)) app.data.orders = [];
    else if (kit === 'bookings' && Array.isArray(app.data.bookings)) app.data.bookings = [];
    else if (kit === 'game' && Array.isArray(app.data.scores)) app.data.scores = [];
}

function stripMemoPins(list, includePins, settings = null) {
    if (!Array.isArray(list)) return 0;
    let count = 0;
    for (const item of list) {
        if (!isPlain(item)) continue;
        if (!includePins) {
            for (const pk of ['pin', 'passcode', 'passphrase', 'passHash']) {
                if (!hasOwn(item, pk)) continue;
                const val = item[pk];
                const had = (typeof val === 'string' && val.trim().length > 0) || (typeof val === 'number' && Number.isFinite(val));
                if (had) {
                    item.locked = true;
                    item.gated = true;
                    item.hasPin = false;
                    count++;
                }
                delete item[pk];
            }
            if (item.hasPin === true) item.hasPin = false;
        } else {
            for (const pk of ['passcode', 'passphrase', 'passHash']) delete item[pk];
            if (hasOwn(item, 'pin')) {
                const v = item.pin;
                if (typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) {
                    const rawPin = String(v).replace(/[\u0000-\u001f\u007f]+/g, '').trim();
                    if (!rawPin) {
                        delete item.pin;
                        if (hasOwn(item, 'hasPin')) item.hasPin = false;
                    } else if (rawPin.includes('[redacted]') || scrubProse(rawPin, settings) !== rawPin) {
                        delete item.pin;
                        item.locked = true;
                        item.gated = true;
                        item.hasPin = false;
                        count++;
                    } else {
                        item.pin = rawPin.slice(0, 24).trim();
                        item.hasPin = !!item.pin;
                    }
                } else {
                    delete item.pin;
                    if (hasOwn(item, 'hasPin')) item.hasPin = false;
                }
            } else if (item.hasPin === true) {
                item.hasPin = false;
            }
        }
    }
    return count;
}

/* ------------------------------------------------------------------ Library Media & Image Ref Validation */

function safeDecode(str) {
    if (typeof str !== 'string') return { ok: false, text: '' };
    if (!str.includes('%')) return { ok: true, text: str };
    try { return { ok: true, text: decodeURIComponent(str) }; }
    catch (_e) { return { ok: false, text: '' }; }
}

function hasUnsafeOrNonLibPath(raw, { allowData = false } = {}) {
    if (raw === null || raw === undefined) return false;
    if (typeof raw !== 'string') return true;
    const s = raw.trim();
    if (!s) return false;
    if (/^data:/i.test(s)) {
        return !allowData || !SAFE_RASTER_DATA_RE.test(s);
    }
    if (/[\u0000-\u001f\u007f\\]|\.\./.test(s) || ENCODED_TRAV_RE.test(s)) return true;
    if (NON_LIB_PHONESIM_ANY_RE.test(s)) return true;
    const dec = safeDecode(s);
    if (!dec.ok || dec.text.includes('%') || /[\u0000-\u001f\u007f\\]|\.\./.test(dec.text)) return true;
    if (NON_LIB_PHONESIM_ANY_RE.test(dec.text)) return true;
    const pk = splitKey(s);
    if (pk && (pk.folder.startsWith(CHAT_PREFIX) || pk.folder === INBOX_FOLDER || (/^PhoneSim_/i.test(pk.folder) && pk.folder !== LIB_FOLDER))) {
        return true;
    }
    return false;
}

function isValidLibraryKey(raw, { requireRaster = true } = {}) {
    if (typeof raw !== 'string') return false;
    const s = raw.trim();
    if (!s || s.length > 512 || isBadKey(s)) return false;
    if (s.includes('?') || s.includes('#')) return false;
    if (hasUnsafeOrNonLibPath(s, { allowData: false })) return false;
    const pk = splitKey(s);
    if (!pk || pk.folder !== LIB_FOLDER || !pk.file) return false;
    if (pk.file.includes('/') || pk.file.includes('\\') || pk.file.startsWith('.') || pk.file.includes('%')) return false;
    if (isBadKey(pk.file)) return false;
    if (requireRaster && !RASTER_EXT_RE.test(pk.file)) return false;
    return true;
}

function isLibraryUrlPath(raw, origin = '') {
    if (typeof raw !== 'string') return false;
    const s = raw.trim();
    if (!s || s.length > 2048 || /^data:/i.test(s) || s.startsWith('//')) return false;
    if (hasUnsafeOrNonLibPath(s, { allowData: false })) return false;
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s);
    let pathPart = s.split(/[?#]/)[0];
    if (hasScheme) {
        const effOrigin = (typeof origin === 'string' && /^https?:\/\//i.test(origin.trim()))
            ? origin.trim().replace(/\/+$/, '')
            : '';
        if (!/^https?:/i.test(s) || !effOrigin) return false;
        let parsed;
        try { parsed = new URL(s); } catch (_e) { return false; }
        if (parsed.origin !== effOrigin || parsed.username || parsed.password) return false;
        pathPart = parsed.pathname;
    }
    const pk = splitKey(pathPart);
    if (!pk || pk.folder !== LIB_FOLDER || !pk.file) return false;
    if (pk.file.includes('/') || pk.file.includes('\\') || pk.file.startsWith('.') || pk.file.includes('%')) return false;
    return !isBadKey(pk.file);
}

/** True only for strictly `library`-scoped / `PhoneSim_library` media (never `PhoneSim_chat_*`, inbox, or spoofed paths). */
export function isLibraryMediaItem(it, opts = {}) {
    if (!isPlain(it)) return false;
    const o = isPlain(opts) ? opts : {};
    const origin = typeof o.origin === 'string' ? o.origin : '';
    for (const f of ['scope', 'assetScope', 'circuit', 'folder', 'key', 'path', 'url']) {
        if (it[f] !== undefined && it[f] !== null && typeof it[f] !== 'string') return false;
    }
    const sc = typeof it.scope === 'string' ? it.scope.trim().toLowerCase() : '';
    const asc = typeof it.assetScope === 'string' ? it.assetScope.trim().toLowerCase() : '';
    const circ = typeof it.circuit === 'string' ? it.circuit.trim().toLowerCase() : '';
    if (!ALLOWED_MEDIA_SCOPES.has(sc)) return false;
    if (!ALLOWED_ASSET_SCOPES.has(asc)) return false;
    if (circ && circ !== 'library') return false;

    const folder = typeof it.folder === 'string' ? it.folder.trim() : '';
    if (folder && folder !== LIB_FOLDER) return false;

    const key = typeof it.key === 'string' ? it.key.trim() : '';
    if (key && !isValidLibraryKey(key, { requireRaster: false })) return false;

    const path = typeof it.path === 'string' ? it.path.trim() : '';
    if (path && !isValidLibraryKey(path, { requireRaster: false })) return false;

    const url = typeof it.url === 'string' ? it.url.trim() : '';
    let hasLibUrl = false;
    if (url) {
        if (/^data:/i.test(url)) {
            if (!SAFE_RASTER_DATA_RE.test(url)) return false;
        } else if (isLibraryUrlPath(url, origin)) {
            hasLibUrl = true;
        } else {
            return false;
        }
    }

    if (folder === LIB_FOLDER || circ === 'library' || sc === 'library' || asc === 'library') return true;
    return !!(key || path || hasLibUrl);
}

function makeAssetResolver({ libraryItems = null, resolveAsset = null, origin = '', settings = null } = {}) {
    const libMap = new Map();
    if (Array.isArray(libraryItems)) {
        for (const it of libraryItems) {
            if (!isPlain(it)) continue;
            for (const f of ['assetId', 'key', 'url', 'id']) {
                const v = typeof it[f] === 'string' ? it[f].trim() : '';
                if (v && !libMap.has(v)) libMap.set(v, it);
            }
        }
    }
    const hasResolver = libMap.size > 0 || typeof resolveAsset === 'function';
    const lookup = ref => {
        if (typeof ref !== 'string' || !ref) return null;
        if (typeof resolveAsset === 'function') {
            try {
                const hit = resolveAsset(ref);
                if (hit && typeof hit === 'object') return hit;
            } catch (_e) {
                return { scope: 'chat' };
            }
        }
        return libMap.has(ref) ? libMap.get(ref) : null;
    };
    const isChatIcon = ref => {
        if (typeof ref !== 'string') return true;
        const s = ref.trim();
        if (!s) return false;
        if (/^data:/i.test(s)) {
            return !SAFE_RASTER_DATA_RE.test(s) || byteLengthOf(s) > MAX_MEDIA_DATA_URI_BYTES;
        }
        if (hasUnsafeOrNonLibPath(s, { allowData: false })) return true;
        if (hasCredentialInRef(s, settings)) return true;
        if (isAssetId(s)) {
            if (!hasResolver) return true;
            const hit = lookup(s);
            if (!isPlain(hit) || !isLibraryMediaItem(hit, { origin })) return true;
        }
        return isChatScopedIconImage(s, { resolveAsset: hasResolver ? lookup : null, origin });
    };
    return { lookup, isChatIcon, hasResolver };
}

function sanitizePortableImageRef(raw, {
    origin = '',
    resolver = null,
    settings = null,
    allowData = true,
    allowBareId = false,
    maxLen = 2048,
} = {}) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim();
    if (!s || isBadKey(s)) return '';
    if (/^data:/i.test(s)) {
        if (!allowData) return '';
        return (SAFE_RASTER_DATA_RE.test(s) && byteLengthOf(s) <= MAX_MEDIA_DATA_URI_BYTES) ? s : '';
    }
    if (s.length > maxLen) return '';
    if (hasCredentialInRef(s, settings)) return '';
    if (hasUnsafeOrNonLibPath(s, { allowData: false })) return '';
    if (isAssetId(s)) {
        return (resolver && !resolver.isChatIcon(s)) ? s : '';
    }
    if (allowBareId && BARE_IMG_ID_RE.test(s)) {
        if (resolver && resolver.hasResolver) {
            const hit = resolver.lookup(s);
            if (hit && !isLibraryMediaItem(hit, { origin })) return '';
        }
        return s;
    }
    const clean = sanitizeIconImageRef(s, { origin });
    if (!clean || !isSafeLocalRasterUrl(clean, { origin })) return '';
    if (resolver && resolver.isChatIcon(clean)) return '';
    if (!resolver && isChatScopedIconImage(clean, { origin })) return '';
    return clean;
}

function makeSelectionSet(selectedMediaKeys) {
    if (selectedMediaKeys === null || selectedMediaKeys === undefined) return null;
    const arr = selectedMediaKeys instanceof Set
        ? [...selectedMediaKeys]
        : (Array.isArray(selectedMediaKeys) ? selectedMediaKeys : []);
    const set = new Set();
    for (const v of arr) {
        if (typeof v !== 'string' && !(typeof v === 'number' && Number.isFinite(v))) continue;
        const s = String(v).trim();
        if (s) set.add(s.toLowerCase());
    }
    return set;
}

function matchesSelection(it, selSet, index = -1) {
    if (!selSet) return true;
    if (index >= 0 && selSet.has(`idx:${index}`)) return true;
    for (const v of [it.key, it.assetId, it.id]) {
        if (typeof v === 'string' && v.trim() && selSet.has(v.trim().toLowerCase())) return true;
    }
    return false;
}

function sanitizeMediaRef(it, {
    m = null,
    uidByCharId = null,
    settings = null,
    origin = '',
    warnings = null,
    mergePhotoState = false,
} = {}) {
    if (!isLibraryMediaItem(it, { origin })) return { ok: false, reason: 'non-library' };
    const assetId = isAssetId(it.assetId) ? it.assetId : '';
    const rawId = cleanLine(it.id, 120, settings);
    const id = (rawId && !isBadKey(rawId)) ? rawId : '';
    const warnLabel = it.hideFromMe === true ? 'hidden item' : (id || assetId || 'item');

    let key = '';
    const rawKey = typeof it.key === 'string' ? it.key.trim() : '';
    if (rawKey) {
        if (
            isValidLibraryKey(rawKey, { requireRaster: true })
            && isSafeLocalRasterUrl(rawKey, { origin })
            && !hasCredentialInRef(rawKey, settings)
        ) {
            key = rawKey;
        } else if (warnings) {
            warnings.push(`Dropped unsafe media key on "${warnLabel}".`);
        }
    }

    let url = '';
    const rawUrl = typeof it.url === 'string' ? it.url.trim() : '';
    if (rawUrl) {
        const isData = /^data:/i.test(rawUrl);
        if (isData) {
            if (!SAFE_RASTER_DATA_RE.test(rawUrl)) {
                if (warnings) warnings.push(`Dropped unsafe media URL on "${warnLabel}".`);
            } else if (byteLengthOf(rawUrl) > MAX_MEDIA_DATA_URI_BYTES) {
                if (warnings) warnings.push(`Dropped oversized data: URL (> 64 KB) on media "${warnLabel}".`);
            } else if (isSafeLocalRasterUrl(rawUrl, { origin })) {
                url = rawUrl;
            } else if (warnings) {
                warnings.push(`Dropped unsafe media URL on "${warnLabel}".`);
            }
        } else if (
            isLibraryUrlPath(rawUrl, origin)
            && isSafeLocalRasterUrl(rawUrl, { origin })
            && !hasCredentialInRef(rawUrl, settings)
        ) {
            url = rawUrl;
        } else if (warnings) {
            warnings.push(`Dropped unsafe media URL on "${warnLabel}".`);
        }
    }

    if (!key && !assetId && !id && !url) return { ok: false, reason: 'empty' };
    const rawOwner = cleanLine(it.owner, 64, settings);
    const owner = (rawOwner && !isBadKey(rawOwner)) ? rawOwner : '';
    let ownerUid = isCharUid(it.ownerUid) ? it.ownerUid : '';
    if (!ownerUid && owner && owner !== 'shared') {
        if (uidByCharId && hasOwn(uidByCharId, owner)) ownerUid = uidByCharId[owner];
        else if (m) ownerUid = uidForChar(m, owner) || '';
    }
    const strList = (arr, max, len) => {
        const out = [];
        const seen = new Set();
        for (const x of (Array.isArray(arr) ? arr : [])) {
            const c = cleanLine(x, len, settings);
            if (!c || isBadKey(c) || seen.has(c)) continue;
            seen.add(c);
            out.push(c);
            if (out.length >= max) break;
        }
        return out;
    };
    const shareRaw = asStr(it.share).trim().toLowerCase();
    const share = (shareRaw === 'public' || shareRaw === 'friends' || shareRaw === 'private') ? shareRaw : 'private';
    const kindRaw = asStr(it.kind).trim().toLowerCase();
    const kind = ALLOWED_MEDIA_KINDS.has(kindRaw) ? kindRaw : 'photo';
    const neverSrc = mergePhotoState && m
        ? [...(Array.isArray(it.never) ? it.never : []), ...effectiveNeverRefs(it, m)]
        : it.never;
    const ref = {
        assetId,
        key,
        id,
        ownerUid,
        owner,
        kind,
        desc: cleanLine(it.desc, 400, settings),
        tags: strList(it.tags, 24, 60),
        share,
        subjects: strList(it.subjects, 24, 64),
        never: strList(neverSrc, 32, 64),
        role: cleanLine(it.role || 'saved', 32, settings) || 'saved',
        situation: strList(it.situation, 16, 60),
        url,
        scope: 'library',
        assetScope: 'library',
    };
    if (it.hideFromMe === true) ref.hideFromMe = true;
    return { ok: true, ref };
}

/* ------------------------------------------------------------------ Section Cleaners */

function makePendingMatcher(excludedSet, castSrc) {
    if (!excludedSet || !excludedSet.size) return () => false;
    const keptSlugs = new Set();
    if (isPlain(castSrc)) {
        for (const id of Object.keys(castSrc)) {
            if (!isSafeKey(id) || excludedSet.has(id)) continue;
            const sl = safeOwnerId(id);
            if (sl) keptSlugs.add(sl);
        }
    }
    const excludedSlugs = new Set();
    for (const id of excludedSet) {
        const sl = safeOwnerId(id);
        if (sl && !keptSlugs.has(sl)) excludedSlugs.add(sl);
    }
    return id => typeof id === 'string' && (excludedSet.has(id) || excludedSlugs.has(id));
}

function cleanKnowsMap(rawKnows, settings, { isExcluded = null, budget = null } = {}) {
    const out = {};
    if (!isPlain(rawKnows)) return out;
    for (const about of Object.keys(rawKnows)) {
        if (!isSafeKey(about) || !Array.isArray(rawKnows[about])) continue;
        if (isExcluded && isExcluded(about)) continue;
        const rows = [];
        for (const k of rawKnows[about]) {
            if (typeof k === 'string') {
                const text = cleanText(k, 1000, settings);
                if (text) rows.push({ text });
            } else if (isPlain(k)) {
                const cp = safeClone(k, { settings, stripIndices: true, stripTurn: true, stripAt: true, budget });
                if (isPlain(cp) && typeof cp.text === 'string' && cp.text.trim()) {
                    if (isExcluded && Array.isArray(cp.with)) {
                        cp.with = cp.with.filter(w => typeof w === 'string' && !isExcluded(w));
                    }
                    rows.push(cp);
                }
            }
        }
        if (rows.length) out[about] = rows;
    }
    return out;
}

function cleanBeliefsList(rawBeliefs, settings, { isExcluded = null, budget = null } = {}) {
    if (!Array.isArray(rawBeliefs)) return [];
    const out = [];
    for (const b of rawBeliefs) {
        if (typeof b === 'string') {
            const text = cleanText(b, 1000, settings);
            if (text) out.push({ text });
        } else if (isPlain(b)) {
            if (isExcluded && typeof b.about === 'string' && isExcluded(b.about)) continue;
            const cp = safeClone(b, { settings, stripIndices: true, stripTurn: true, stripAt: true, budget });
            if (isPlain(cp) && typeof cp.text === 'string' && cp.text.trim()) out.push(cp);
        }
    }
    return out;
}

function cleanRelSlice(c, settings, { isExcluded = null, budget = null } = {}) {
    const out = {};
    if (!isPlain(c)) return out;
    for (const f of REL_CHAR_FIELDS) {
        if (!hasOwn(c, f) || !isPlain(c[f])) continue;
        const isCharKeyed = f !== 'netRel';
        const cp = cloneEntityMap(
            c[f],
            v => safeClone(v, { settings, stripIndices: true, stripTurn: true, stripAt: f === 'relHistory', budget }),
            { budget, skipKey: (isCharKeyed && isExcluded) ? isExcluded : null },
        );
        if (Object.keys(cp).length) out[f] = cp;
    }
    return out;
}

function cleanKnowSlice(c, settings, { isExcluded = null, budget = null } = {}) {
    const out = {};
    if (!isPlain(c)) return out;
    if (isPlain(c.knows)) {
        const kn = cleanKnowsMap(c.knows, settings, { isExcluded, budget });
        if (Object.keys(kn).length) out.knows = kn;
    }
    if (Array.isArray(c.beliefs)) {
        const bl = cleanBeliefsList(c.beliefs, settings, { isExcluded, budget });
        if (bl.length) out.beliefs = bl;
    }
    return out;
}

function cleanCastProfile(src, {
    settings = null,
    origin = '',
    resolver = null,
    warnings = null,
    isExcluded = null,
    budget = null,
    label = '',
} = {}) {
    const cp = cloneCastProfileRaw(src, { settings, stripIndices: true, stripTurn: true, budget });
    if (!isPlain(cp)) return null;
    delete cp.lastSeen;
    delete cp.turn;
    if (isPlain(cp.outreach)) {
        cp.outreach.state = { lastTurn: null, day: null, today: 0, runs: 0 };
        if (isExcluded && Array.isArray(cp.outreach.picked)) {
            cp.outreach.picked = cp.outreach.picked.filter(x => typeof x === 'string' && !isExcluded(x));
        }
    } else if (hasOwn(cp, 'outreach') && cp.outreach != null) {
        delete cp.outreach;
    }
    if (isPlain(cp.mystery)) {
        cp.mystery.sent = 0;
        if (Array.isArray(cp.mystery.log)) {
            cp.mystery.log = cp.mystery.log
                .map(x => safeClone(x, { settings, stripIndices: true, stripTurn: true, budget }))
                .filter(x => x !== undefined && x !== null);
        }
        if (isExcluded) {
            if (typeof cp.mystery.linkedTo === 'string' && isExcluded(cp.mystery.linkedTo)) cp.mystery.linkedTo = '';
            if (typeof cp.mystery.leaning === 'string' && isExcluded(cp.mystery.leaning)) cp.mystery.leaning = '';
            if (Array.isArray(cp.mystery.candidates)) {
                cp.mystery.candidates = cp.mystery.candidates.filter(x => isPlain(x) && !(typeof x.id === 'string' && isExcluded(x.id)));
            }
        }
    } else if (hasOwn(cp, 'mystery') && cp.mystery != null) {
        delete cp.mystery;
    }
    if (isPlain(cp.secret) && isExcluded && Array.isArray(cp.secret.knownBy)) {
        cp.secret.knownBy = cp.secret.knownBy.filter(x => typeof x === 'string' && !isExcluded(x));
    }
    if (hasOwn(cp, 'narrative')) {
        if (cp.kind === 'entity' || !isPlain(cp.narrative)) {
            delete cp.narrative;
        } else {
            const pre = {};
            if (hasOwn(cp.narrative, 'enabled') && typeof cp.narrative.enabled === 'boolean') {
                pre.enabled = cp.narrative.enabled;
            }
            for (const k of Object.keys(cp.narrative)) {
                if (isBadKey(k) || k === 'enabled') continue;
                const v = cp.narrative[k];
                if (typeof v !== 'string') continue;
                // Strip hidden tags and scrub credentials before capping so split tokens straddling a cap are redacted.
                pre[k] = scrubProse(stripHiddenBlocks(v), settings);
            }
            const cleaned = normalizeNarrativeProfile(pre);
            if (cleaned) cp.narrative = cleaned;
            else delete cp.narrative;
        }
    }
    for (const imgField of ['avatar', 'wallpaper']) {
        if (!hasOwn(cp, imgField) || cp[imgField] === undefined) continue;
        const rawVal = src[imgField];
        if (rawVal === null || rawVal === '') {
            delete cp[imgField];
            continue;
        }
        const clean = sanitizePortableImageRef(rawVal, { origin, resolver, settings, allowData: true, allowBareId: true });
        if (clean) {
            cp[imgField] = clean;
        } else {
            delete cp[imgField];
            if (warnings) warnings.push(`Dropped unsafe or chat-only ${imgField}${label ? ` on "${label}"` : ''}.`);
        }
    }
    if (hasOwn(cp, 'mergedUids')) {
        if (Array.isArray(cp.mergedUids)) {
            const cleaned = [...new Set(cp.mergedUids.filter(isCharUid))];
            if (cleaned.length) cp.mergedUids = cleaned;
            else delete cp.mergedUids;
        } else {
            delete cp.mergedUids;
        }
    }
    return cp;
}

function cleanIdMap(raw, { isExcluded = null } = {}) {
    const out = {};
    if (!isPlain(raw)) return out;
    for (const k of Object.keys(raw)) {
        if (!isSafeKey(k)) continue;
        const v = typeof raw[k] === 'string' ? raw[k].trim() : '';
        if (!isSafeKey(v) || k === v) continue;
        if (isExcluded && (isExcluded(k) || isExcluded(v))) continue;
        out[k] = v;
    }
    return out;
}

function cleanNotDupes(raw, { isExcluded = null } = {}) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const item of raw) {
        if (typeof item !== 'string') continue;
        const parts = [...new Set(item.split('+').map(x => x.trim()).filter(Boolean))].sort();
        if (parts.length < 2 || parts.some(p => !isSafeKey(p) || (isExcluded && isExcluded(p)))) continue;
        const key = parts.join('+');
        if (key.length > 200 || seen.has(key)) continue;
        seen.add(key);
        out.push(key);
        if (out.length >= 500) break;
    }
    return out;
}

function cleanSafeIdList(raw, { isExcluded = null, max = 500 } = {}) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const x of raw) {
        if (typeof x !== 'string') continue;
        const s = x.trim();
        if (!isSafeKey(s) || seen.has(s) || (isExcluded && isExcluded(s))) continue;
        seen.add(s);
        out.push(s);
        if (out.length >= max) break;
    }
    return out;
}

function cleanRelTypes(raw, settings = null) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const x of raw) {
        if (typeof x !== 'string') continue;
        const s = cleanLine(x, 64, settings).toLowerCase();
        if (!s || isBadKey(s) || seen.has(s)) continue;
        seen.add(s);
        out.push(s);
        if (out.length >= 100) break;
    }
    return out;
}

function cleanLoreMap(raw, { settings = null, isExcluded = null, warnings = null } = {}) {
    const out = {};
    if (!isPlain(raw)) return out;
    let count = 0;
    let dropped = 0;
    for (const k of Object.keys(raw)) {
        if (count >= MAX_LORE_MAP) break;
        const sep = k.lastIndexOf('::');
        if (sep <= 0 || !isSafeKey(k)) { dropped++; continue; }
        const book = k.slice(0, sep);
        const uid = k.slice(sep + 2);
        if (
            !isSafeKey(book) || book.length > 160
            || /[\u0000-\u001f\u007f/\\]|\.\./.test(book)
            || !isSafeKey(uid) || !LORE_UID_RE.test(uid)
        ) {
            dropped++;
            continue;
        }
        const info = raw[k];
        if (!isPlain(info)) { dropped++; continue; }
        const rawCharId = typeof info.charId === 'string' ? info.charId.trim() : '';
        const charId = isSafeKey(rawCharId) ? rawCharId.slice(0, 80) : null;
        if (charId && isExcluded && isExcluded(charId)) continue;
        const origKnowers = cleanSafeIdList(info.knowers, { max: 200 });
        let knowers = isExcluded ? origKnowers.filter(x => !isExcluded(x)) : origKnowers;
        if (origKnowers.length > 0 && knowers.length === 0) knowers = ['__none__'];
        const entry = {
            knowers,
            source: cleanLine(info.source, 40, settings),
            charId,
            ref: (typeof info.ref === 'string' && info.ref.trim()) ? cleanLine(info.ref, 160, settings) : null,
        };
        if (Array.isArray(info.prevKnowers)) {
            const pk = cleanSafeIdList(info.prevKnowers, { isExcluded, max: 200 });
            if (pk.length) entry.prevKnowers = pk;
        }
        if (info.rolledBack === true) entry.rolledBack = true;
        // Strip Book 1 chatId and mesId so shared-book gating applies in Book 2
        // without letting Book 2 rewinds disable Book 1 World Info entries.
        out[k] = entry;
        count++;
    }
    if (dropped && warnings) warnings.push(`Skipped ${dropped} invalid loreMap entry(ies).`);
    return out;
}

function cleanClock(raw, settings = null, warnings = null) {
    const out = { day: null, time: null, date: null, updated: null };
    if (!isPlain(raw)) return out;
    if (raw.day !== undefined && raw.day !== null && !(typeof raw.day === 'string' && !raw.day.trim())) {
        const d = strictDay(raw.day);
        if (d !== null) out.day = d;
        else if (warnings) warnings.push('Ignored invalid clock.day (expected an integer >= 1).');
    }
    if (typeof raw.time === 'string' && raw.time.trim()) {
        const t = cleanLine(raw.time, 16, settings);
        if (t && parseTimeMin(t) !== null) out.time = t;
        else if (warnings) warnings.push('Ignored invalid clock.time.');
    }
    if (typeof raw.date === 'string' && raw.date.trim()) {
        const dt = cleanLine(raw.date, 32, settings);
        if (dt && parseIso(dt) !== null) out.date = dt;
        else if (warnings) warnings.push('Ignored invalid clock.date (expected a valid YYYY-MM-DD date).');
    }
    return out;
}

function isClockUnset(clk) {
    if (!isPlain(clk)) return true;
    return clk.day == null
        && (clk.time == null || clk.time === '')
        && (clk.date == null || clk.date === '');
}

function cleanOptInBoolMap(raw, label, warnings = null) {
    if (!isPlain(raw)) {
        if (warnings) warnings.push(`Ignored malformed ${label} (expected a plain boolean map).`);
        return { ok: false, map: null };
    }
    const out = {};
    let badVals = 0;
    for (const k of Object.keys(raw)) {
        if (!isSafeKey(k)) continue;
        if (typeof raw[k] === 'boolean') out[k] = raw[k];
        else badVals++;
    }
    if (badVals && warnings) warnings.push(`Dropped ${badVals} non-boolean entry(ies) from ${label}.`);
    return { ok: true, map: out };
}

function cleanThemeLayer(raw, scope, { settings = null, origin = '', resolver = null, warnings = null, budget = null } = {}) {
    if (!isPlain(raw)) return null;
    const cloned = cloneThemeLayerRaw(raw, { settings, stripIndices: true, budget });
    if (!isPlain(cloned)) return null;
    const ly = sanitizeThemeLayer(cloned, {
        scope,
        origin,
        stripChatIcons: true,
        isChatIcon: resolver ? resolver.isChatIcon : null,
        warnings,
    });
    return (isPlain(ly) && Object.keys(ly).length) ? ly : null;
}

function cleanAppSkinsMap(raw, { settings = null, origin = '', resolver = null, warnings = null, budget = null } = {}) {
    const out = {};
    if (!isPlain(raw)) return out;
    for (const appId of Object.keys(raw)) {
        if (!isSafeKey(appId) || !SKIN_APP_ID_RE.test(appId) || !isPlain(raw[appId])) continue;
        const cloned = safeClone(raw[appId], { settings, stripIndices: true, budget });
        if (!isPlain(cloned)) continue;
        const sk = sanitizeAppSkin(cloned, {
            origin,
            stripChatIcon: true,
            isChatIcon: resolver ? resolver.isChatIcon : null,
            warnings,
            appId,
        });
        if (isPlain(sk) && Object.keys(sk).length) out[appId] = sk;
    }
    return out;
}

function cleanDeviceStateEntry(ds, { settings = null, includePasscodes = false, isExcluded = null } = {}) {
    if (!isPlain(ds)) return { entry: null, strippedPasscode: false };
    const out = {};
    if (Array.isArray(ds.blocked)) out.blocked = cleanSafeIdList(ds.blocked, { isExcluded, max: 200 });
    if (Array.isArray(ds.lockedApps)) out.lockedApps = cleanSafeIdList(ds.lockedApps, { max: 64 });
    if (typeof ds.passcodeHint === 'string' && ds.passcodeHint.trim()) {
        const hint = cleanLine(ds.passcodeHint, 80, settings);
        if (hint) out.passcodeHint = hint;
    }
    if (typeof ds.readReceipts === 'boolean') out.readReceipts = ds.readReceipts;
    let strippedPasscode = false;
    if (typeof ds.passcode === 'string' || (typeof ds.passcode === 'number' && Number.isFinite(ds.passcode))) {
        const rawPc = String(ds.passcode).replace(/[\u0000-\u001f\u007f]+/g, '').trim();
        if (rawPc) {
            if (includePasscodes && !rawPc.includes('[redacted]') && scrubProse(rawPc, settings) === rawPc) {
                const trimmed = rawPc.slice(0, 12).trim();
                if (trimmed) out.passcode = trimmed;
            } else {
                strippedPasscode = true;
            }
        }
    }
    return { entry: Object.keys(out).length ? out : null, strippedPasscode };
}

function isArcResolved(q) {
    if (!isPlain(q)) return true;
    if (q.resolved === true || q.done === true) return true;
    const raw = asStr(q.status).trim().toLowerCase();
    if (RESOLVED_ARC_STATUSES.has(raw)) return true;
    return arcStatus(q) === 'resolved';
}

function cleanArc(q, settings, { resetJournalDay = false, isExcluded = null, budget = null } = {}) {
    const resolved = isArcResolved(q);
    const cp = safeClone(q, { settings, stripIndices: true, budget });
    if (!isPlain(cp)) return null;
    if (resolved) {
        // Normalize legacy done/abandoned/archived statuses so normalizeArc keeps them resolved.
        cp.status = 'resolved';
        cp.enabled = false;
    }
    cp.stageTurn = 0;
    cp.fromTurn = null;
    cp.lastSeedTurn = null;
    cp.lastAdvanceTurn = null;
    cp.lastHintTurn = null;
    cp.pendingAdvance = null;
    cp.dismissedAdvance = null;
    delete cp.turn;
    if (isExcluded) {
        for (const f of ['targets', 'revealTo', 'linkedMysteries']) {
            if (Array.isArray(cp[f])) cp[f] = cp[f].filter(x => typeof x === 'string' && !isExcluded(x));
        }
        if (typeof cp.pov === 'string' && isExcluded(cp.pov)) cp.pov = '';
        if (Array.isArray(cp.stages)) {
            for (const st of cp.stages) {
                if (!isPlain(st)) continue;
                if (Array.isArray(st.targets)) st.targets = st.targets.filter(x => typeof x === 'string' && !isExcluded(x));
                if (typeof st.pov === 'string' && isExcluded(st.pov)) st.pov = '';
            }
        }
    }
    if (Array.isArray(cp.clues)) {
        cp.clues = cp.clues.filter(isPlain).map(cl => {
            const c2 = safeClone(cl, { settings, stripIndices: true, stripTurn: true, budget });
            if (!isPlain(c2)) return null;
            c2.mesId = null;
            c2.turn = null;
            if (isExcluded && Array.isArray(c2.knowers)) {
                c2.knowers = c2.knowers.filter(x => typeof x === 'string' && !isExcluded(x));
            }
            return c2;
        }).filter(Boolean);
    }
    for (const histKey of ['stageHistory', 'hintHistory', 'journal']) {
        if (Array.isArray(cp[histKey])) {
            cp[histKey] = cp[histKey]
                .map(x => {
                    const row = safeClone(x, { settings, stripIndices: true, stripTurn: true, budget });
                    if (histKey === 'journal' && resetJournalDay && isPlain(row) && hasOwn(row, 'day')) {
                        row.day = null;
                    }
                    return row;
                })
                .filter(x => x !== undefined && x !== null);
        }
    }
    return cp;
}

function cleanClueEntry(cl, settings, { origin = '', resolver = null, warnings = null, budget = null } = {}) {
    const cp = safeClone(cl, { settings, stripIndices: true, stripTurn: true, budget });
    if (!isPlain(cp)) return null;
    cp.mesId = null;
    cp.turn = null;
    if (hasOwn(cp, 'img') && cp.img != null && cp.img !== '') {
        const cleanImg = sanitizePortableImageRef(cl.img, { origin, resolver, settings, allowData: false, allowBareId: true, maxLen: 160 });
        if (cleanImg) cp.img = cleanImg;
        else {
            cp.img = '';
            if (warnings) warnings.push('Dropped unsafe or chat-only clue image reference.');
        }
    }
    return cp;
}

function cleanAppCadence(cd, settings = null, budget = null) {
    const cc = safeClone(cd, { settings, stripIndices: true, stripTurn: true, budget });
    if (!isPlain(cc)) return null;
    if (hasOwn(cc, 'state')) {
        cc.state = { lastTurn: null, day: null, today: 0, runs: 0, delayedUntil: null };
    }
    return cc;
}

function isSpentEvent(ev) {
    if (!isPlain(ev)) return true;
    const runs = strictNum(ev.runs) ?? 0;
    return ev.recurring !== true && runs > 0;
}

function isSpentRule(r) {
    if (!isPlain(r)) return true;
    const mode = isPlain(r.often) ? asStr(r.often.mode).trim() : '';
    const runs = isPlain(r.state) ? (strictNum(r.state.runs) ?? 0) : 0;
    return mode === 'once' && (runs > 0 || r.fired === true);
}

function freshEventState() {
    return {
        bonus: 0,
        lastTurn: null,
        lastAt: null,
        lastStoryMin: null,
        lastStoryDay: null,
        nextDue: null,
        armedTurn: null,
        delayedUntil: null,
        level: 0,
    };
}

function freshRuleState() {
    return { runs: 0, lastTurn: null, day: null, today: 0, delayedUntil: null };
}

function cleanEventEntry(ev, { settings = null, origin = '', resolver = null, warnings = null, budget = null } = {}) {
    const cp = safeClone(ev, { settings, stripIndices: true, stripTurn: true, budget });
    if (!isPlain(cp)) return null;
    for (const f of ['conditions', 'timing', 'media', 'chain']) {
        if (hasOwn(cp, f) && !isPlain(cp[f])) delete cp[f];
    }
    for (const f of ['targets', 'outputs', 'apps', 'triggers', 'knowIds', 'excludeKnowers']) {
        if (hasOwn(cp, f) && !Array.isArray(cp[f])) delete cp[f];
    }
    if (hasOwn(cp, 'id')) {
        const id = asStr(cp.id).trim().slice(0, 96);
        if (isSafeKey(id)) cp.id = id;
        else delete cp.id;
    }
    if (hasOwn(cp, 'name')) {
        cp.name = cleanLine(cp.name, 160, settings) || 'New event';
    }
    if (hasOwn(cp, 'tokens')) {
        const tk = strictNum(cp.tokens);
        cp.tokens = tk !== null ? Math.max(200, Math.min(200_000, Math.round(tk))) : 1200;
    }
    if (hasOwn(cp, 'alert')) {
        if (isPlain(cp.alert)) {
            if (hasOwn(cp.alert, 'expiresMin')) {
                const em = strictNum(cp.alert.expiresMin);
                cp.alert.expiresMin = (em !== null && em > 0) ? Math.min(525_600, Math.round(em)) : null;
            }
        } else {
            cp.alert = null;
        }
    }
    if (hasOwn(cp, 'photos')) {
        const rawPhotos = Array.isArray(ev.photos) ? ev.photos : [];
        const nextPhotos = [];
        let dropped = 0;
        for (const p of rawPhotos) {
            if (typeof p === 'string') {
                const clean = sanitizePortableImageRef(p, { origin, resolver, settings, allowData: false, allowBareId: true });
                if (clean) nextPhotos.push(clean);
                else if (p.trim()) dropped++;
            } else if (isPlain(p)) {
                const pClone = safeClone(p, { settings, stripIndices: true, stripTurn: true, budget });
                if (!isPlain(pClone)) continue;
                let badId = false;
                if (hasOwn(p, 'id') && p.id != null && p.id !== '') {
                    const cid = sanitizePortableImageRef(p.id, { origin, resolver, settings, allowData: false, allowBareId: true });
                    if (cid) pClone.id = cid;
                    else { badId = true; dropped++; }
                }
                if (badId) continue;
                for (const pf of ['key', 'url', 'path']) {
                    if (!hasOwn(p, pf) || p[pf] == null || p[pf] === '') continue;
                    const cv = sanitizePortableImageRef(p[pf], { origin, resolver, settings, allowData: pf === 'url', allowBareId: false });
                    if (cv) pClone[pf] = cv;
                    else { delete pClone[pf]; dropped++; }
                }
                if (pClone.id || pClone.key || pClone.url) nextPhotos.push(pClone);
            }
        }
        cp.photos = nextPhotos;
        if (dropped && warnings) warnings.push(`Dropped ${dropped} unsafe or chat-only event photo reference(s).`);
    }
    cp.runs = 0;
    cp.state = freshEventState();
    return cp;
}

function cleanRuleEntry(r, { settings = null, origin = '', resolver = null, warnings = null, budget = null } = {}) {
    const cp = safeClone(r, { settings, stripIndices: true, stripTurn: true, budget });
    if (!isPlain(cp)) return null;
    for (const f of ['when', 'then', 'often', 'scope']) {
        if (hasOwn(cp, f) && !isPlain(cp[f])) delete cp[f];
    }
    if (isPlain(cp.when)) {
        for (const f of ['present', 'absent', 'weekdays']) {
            if (hasOwn(cp.when, f) && !Array.isArray(cp.when[f])) delete cp.when[f];
        }
    }
    if (isPlain(cp.then)) {
        for (const f of ['whoIds', 'toIds', 'sendTo', 'never']) {
            if (hasOwn(cp.then, f) && !Array.isArray(cp.then[f])) delete cp.then[f];
        }
        if (hasOwn(cp.then, 'action') && (typeof cp.then.action !== 'string' || !cp.then.action.trim())) {
            delete cp.then.action;
        }
        const rawPhoto = isPlain(r.then) ? r.then.photo : undefined;
        if (rawPhoto !== undefined && rawPhoto !== null && rawPhoto !== '') {
            const cleanPhoto = sanitizePortableImageRef(rawPhoto, { origin, resolver, settings, allowData: false, allowBareId: true });
            if (cleanPhoto) {
                cp.then.photo = cleanPhoto;
            } else {
                cp.then.photo = '';
                cp.then.photoLabel = '';
                if (cp.then.action === 'photo') cp.enabled = false;
                if (warnings) warnings.push(`Dropped unsafe or chat-only photo reference on rule "${asStr(cp.id) || 'rule'}".`);
            }
        }
    }
    if (hasOwn(cp, 'triggers') && !Array.isArray(cp.triggers)) delete cp.triggers;
    if (hasOwn(cp, 'id')) {
        const id = asStr(cp.id).trim().slice(0, 96);
        if (isSafeKey(id)) cp.id = id;
        else delete cp.id;
    }
    if (hasOwn(cp, 'name')) {
        cp.name = cleanLine(cp.name, 160, settings) || 'New rule';
    }
    cp.lastTurn = null;
    cp.fired = false;
    cp.state = freshRuleState();
    return cp;
}

function cleanExtraOwner(ownerObj, {
    settings = null,
    keepLedger = false,
    includeVoiceMemoPins = false,
    origin = '',
    resolver = null,
    warnings = null,
    isExcluded = null,
    budget = null,
} = {}) {
    if (!isPlain(ownerObj)) return { entry: null, strippedPins: 0 };
    const out = {};
    let strippedPins = 0;
    for (const appKey of Object.keys(ownerObj)) {
        if (!isSafeKey(appKey)) continue;
        const val = ownerObj[appKey];
        const cp = safeClone(val, { settings, stripIndices: true, stripTurn: true, budget });
        if (cp === undefined) continue;
        if (appKey === 'wallet' && isPlain(cp)) {
            if (!keepLedger) {
                for (const lk of WALLET_LEDGER_KEYS) delete cp[lk];
            } else if (isExcluded) {
                for (const lk of ['ledger', 'receipts']) {
                    if (!Array.isArray(cp[lk])) continue;
                    for (const row of cp[lk]) {
                        if (isPlain(row) && typeof row.peerId === 'string' && isExcluded(row.peerId)) row.peerId = '';
                    }
                }
            }
        } else if (appKey === 'maps' && isPlain(cp)) {
            for (const tk of MAPS_TRANSIENT_KEYS) delete cp[tk];
            if (isPlain(val) && hasOwn(val, 'mapImage')) {
                const rawImg = val.mapImage;
                if (rawImg === null || rawImg === '') {
                    cp.mapImage = '';
                } else {
                    const cleanImg = sanitizePortableImageRef(rawImg, { origin, resolver, settings, allowData: false, allowBareId: true, maxLen: 500 });
                    cp.mapImage = cleanImg;
                    if (!cleanImg && warnings) warnings.push('Dropped unsafe or chat-only maps.mapImage reference.');
                }
            }
            if (isExcluded && Array.isArray(cp.shareLocationWith)) {
                cp.shareLocationWith = cp.shareLocationWith.filter(x => typeof x === 'string' && !isExcluded(x));
            }
        } else if (appKey === 'voicememos') {
            if (Array.isArray(cp)) {
                strippedPins += stripMemoPins(cp, includeVoiceMemoPins, settings);
            } else if (isPlain(cp)) {
                delete cp.deleted;
                delete cp.purged;
                for (const lk of ['items', 'memos', 'logs']) {
                    if (!Array.isArray(cp[lk])) continue;
                    cp[lk] = cp[lk].filter(isPlain);
                    strippedPins += stripMemoPins(cp[lk], includeVoiceMemoPins, settings);
                    if (isExcluded) {
                        for (const vm of cp[lk]) {
                            if (typeof vm.speaker === 'string' && isExcluded(vm.speaker)) vm.speaker = '';
                            if (isPlain(vm.onViewed) && typeof vm.onViewed.aboutId === 'string' && isExcluded(vm.onViewed.aboutId)) {
                                delete vm.onViewed.aboutId;
                            }
                        }
                    }
                }
            }
        } else if (appKey === 'music' && isPlain(cp)) {
            for (const tk of MUSIC_TRANSIENT_KEYS) delete cp[tk];
        } else if (appKey === 'clock' && isPlain(cp)) {
            for (const tk of CLOCK_TRANSIENT_KEYS) delete cp[tk];
            if (Array.isArray(cp.alarms)) {
                for (const al of cp.alarms) {
                    if (!isPlain(al)) continue;
                    for (const ak of ALARM_TRANSIENT_KEYS) delete al[ak];
                }
            }
        }
        out[appKey] = cp;
    }
    return { entry: Object.keys(out).length ? out : null, strippedPins };
}

function cleanExtraShared(raw, { settings = null, origin = '', resolver = null, warnings = null, budget = null } = {}) {
    if (!isPlain(raw)) return null;
    const out = {};
    if (hasOwn(raw, 'mapImage')) {
        const rawImg = raw.mapImage;
        if (rawImg === null || rawImg === '') {
            out.mapImage = '';
        } else {
            const cleanImg = sanitizePortableImageRef(rawImg, { origin, resolver, settings, allowData: false, allowBareId: true, maxLen: 500 });
            out.mapImage = cleanImg;
            if (!cleanImg && warnings) warnings.push('Dropped unsafe or chat-only extraShared.mapImage reference.');
        }
    }
    for (const k of EXTRA_SHARED_ARRAY_KEYS) {
        if (!Array.isArray(raw[k])) continue;
        out[k] = raw[k]
            .filter(isPlain)
            .map(x => safeClone(x, { settings, stripIndices: true, stripTurn: true, budget }))
            .filter(isPlain);
    }
    return out;
}

function cleanAppStateContacts(st, settings, { isExcluded = null, budget = null } = {}) {
    if (!isPlain(st)) return null;
    const out = {};
    if (isPlain(st.contacts)) {
        const contacts = cloneEntityMap(
            st.contacts,
            v => safeClone(v, { settings, stripIndices: true, stripTurn: true, budget }),
            { budget, skipKey: isExcluded },
        );
        if (Object.keys(contacts).length) out.contacts = contacts;
    }
    if (Array.isArray(st.customContacts) && st.customContacts.length) {
        const list = st.customContacts
            .filter(isPlain)
            .map(c => safeClone(c, { settings, stripIndices: true, stripTurn: true, budget }))
            .filter(isPlain);
        if (list.length) out.customContacts = list;
    }
    if (typeof st.weatherUnit === 'string') {
        const wu = st.weatherUnit.trim().toUpperCase();
        if (wu === 'C' || wu === 'F') out.weatherUnit = wu;
    }
    if (typeof st.weatherArea === 'string' && st.weatherArea.trim()) {
        const wa = cleanLine(st.weatherArea, 80, settings);
        if (wa) out.weatherArea = wa;
    }
    return Object.keys(out).length ? out : null;
}

function cleanWeatherConfig(w, settings, budget = null) {
    if (!isPlain(w)) return null;
    const out = {};
    for (const k of ['climate', 'hemisphere', 'multiDayStorms', 'customConditions', 'location']) {
        if (!hasOwn(w, k) || w[k] === undefined) continue;
        const cv = safeClone(w[k], { settings, stripIndices: true, stripTurn: true, budget });
        if (cv !== undefined) out[k] = cv;
    }
    return Object.keys(out).length ? out : null;
}

function isValidAppId(raw) {
    if (!isSafeKey(raw)) return false;
    if (normalizeAppId(raw) !== raw) return false;
    if (raw.startsWith('x-') && isBadKey(raw.slice(2))) return false;
    return true;
}

function sanitizeAppVisuals(app, rawApp, { origin = '', resolver = null, settings = null, warnings = null, label = '' } = {}) {
    if (hasOwn(app, 'iconImage') && app.iconImage != null) {
        const rawIcon = isPlain(rawApp) && hasOwn(rawApp, 'iconImage') ? rawApp.iconImage : app.iconImage;
        if (rawIcon === '') {
            delete app.iconImage;
        } else {
            const clean = sanitizePortableImageRef(rawIcon, { origin, resolver, settings, allowData: true, allowBareId: false });
            if (clean) app.iconImage = clean;
            else {
                delete app.iconImage;
                if (warnings) warnings.push(`Skipped unsafe or chat-only icon image${label ? ` for "${label}"` : ''}.`);
            }
        }
    }
    if (hasOwn(app, 'color')) {
        if (typeof app.color === 'string' && app.color.trim()) {
            const col = safeDesignColor(app.color, '');
            if (col) app.color = col;
            else delete app.color;
        } else {
            delete app.color;
        }
    }
}

/* ------------------------------------------------------------------ Spoiler Detection */

function isHiddenCastEntry(c) {
    return isPlain(c) && (c.hideFromMe === true || (isPlain(c.mystery) && c.mystery.hideFromMe === true && !c.mystery.revealed));
}

function isHiddenCastId(castObj, id) {
    return !!(id && isPlain(castObj) && hasOwn(castObj, id) && isHiddenCastEntry(castObj[id]));
}

function isHiddenHotline(h) {
    return isPlain(h) && (h.hideFromMe === true || h.secret === true || h.unlisted === true);
}

function isHiddenEvent(ev) {
    return isPlain(ev) && (ev.hideFromMe === true || (isPlain(ev.alert) && ev.alert.hideFromMe === true));
}

function isHiddenBurner(b, snapCast, curCast = null) {
    if (!isPlain(b)) return false;
    if (b.hideFromMe === true) return true;
    if (asStr(b.linkedMysteryId).trim()) return true;
    if (asStr(b.secretName).trim()) return true;
    const oid = asStr(b.ownerId).trim();
    if (oid && (isHiddenCastId(snapCast, oid) || isHiddenCastId(curCast, oid))) return true;
    return false;
}

function normFold(s) {
    return s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

function buildSecretCastIndex(rawCast) {
    const entries = [];
    const linkedStubs = Object.create(null);
    let overflow = false;
    let totalNames = 0;
    if (!isPlain(rawCast)) return { entries, linkedStubs, overflow };
    for (const id of Object.keys(rawCast)) {
        if (!isSafeKey(id)) continue;
        const c = rawCast[id];
        if (!isPlain(c)) continue;
        const hasSec = isPlain(c.secret) && !c.secret.revealed && c.secret.names != null;
        const kind = asStr(c.kind).slice(0, 32);
        const isMys = kind === 'mystery' && isPlain(c.mystery) && !c.mystery.revealed && !!asStr(c.mystery.linkedTo).trim();
        if (!hasSec && !isMys) continue;
        if (entries.length >= MAX_SPOILER_CAST) { overflow = true; break; }
        const cid = id.slice(0, 80);
        const name = asStr(c.name).slice(0, 120);
        const handle = asStr(c.handle).slice(0, 80);
        const stub = { id: cid, name, handle, kind };
        const needles = [];
        const slugs = [];
        let nonAscii = NON_ASCII_RE.test(name);
        if (hasSec) {
            const rawNames = Array.isArray(c.secret.names)
                ? c.secret.names
                : (typeof c.secret.names === 'string' ? c.secret.names.split(',') : []);
            const names = [];
            for (const rn of rawNames) {
                const nm = asStr(rn).trim();
                if (!nm) continue;
                if (names.length >= MAX_SECRET_NAMES_PER_CHAR || totalNames >= MAX_TOTAL_SECRET_NAMES) {
                    overflow = true;
                    break;
                }
                if (nm.length > 120) overflow = true;
                const clipped = nm.slice(0, 120);
                names.push(clipped);
                totalNames++;
                if (NON_ASCII_RE.test(clipped)) nonAscii = true;
                const sl = slugAscii(clipped);
                if (sl) slugs.push(sl);
                const collapsed = normFold(clipped).replace(/\s+/g, ' ').trim();
                if (collapsed) needles.push(collapsed);
                for (const tok of collapsed.split(/[^a-z0-9]+/)) {
                    if (tok.length >= 3) needles.push(tok);
                }
            }
            if (names.length) {
                stub.secret = { names, knownBy: [], knowersMayUse: false, revealed: false };
            }
        }
        let linkedTo = '';
        let mysPair = null;
        if (isMys) {
            linkedTo = asStr(c.mystery.linkedTo).trim().slice(0, 80);
            if (isSafeKey(linkedTo)) {
                stub.mystery = { linkedTo, revealed: false, hideFromMe: c.mystery.hideFromMe === true };
                const target = hasOwn(rawCast, linkedTo) && isPlain(rawCast[linkedTo]) ? rawCast[linkedTo] : null;
                const lName = target ? asStr(target.name).slice(0, 120) : linkedTo;
                if (NON_ASCII_RE.test(lName)) nonAscii = true;
                if (target && !linkedStubs[linkedTo]) {
                    linkedStubs[linkedTo] = { id: linkedTo, name: lName, kind: asStr(target.kind).slice(0, 32) };
                }
                const mLow = name.trim().toLowerCase();
                const lLow = (lName || linkedTo).trim().toLowerCase();
                if (mLow.length >= 3 && lLow.length >= 3) mysPair = [mLow, lLow];
            }
        }
        if (stub.secret || stub.mystery) {
            entries.push({ stub, needles, slugs, mysPair, linkedTo, nonAscii });
        }
    }
    return { entries, linkedStubs, overflow };
}

function castIndexLeaks(idx, sample, hayLower, hayNorm, haySlug) {
    if (!idx.entries.length) return false;
    let cand = null;
    for (const e of idx.entries) {
        let hit = e.nonAscii;
        if (!hit && haySlug && e.slugs.length) {
            for (const sl of e.slugs) { if (sl === haySlug) { hit = true; break; } }
        }
        if (!hit && e.needles.length) {
            for (const nd of e.needles) { if (hayNorm.includes(nd)) { hit = true; break; } }
        }
        if (!hit && e.mysPair && hayLower.includes(e.mysPair[0]) && hayLower.includes(e.mysPair[1])) {
            hit = true;
        }
        if (hit) {
            if (!cand) cand = {};
            cand[e.stub.id] = e.stub;
            if (e.linkedTo && idx.linkedStubs[e.linkedTo] && !hasOwn(cand, e.linkedTo)) {
                cand[e.linkedTo] = idx.linkedStubs[e.linkedTo];
            }
        }
    }
    if (!cand) return false;
    return detectSecretLeaks(sample, cand, { isPublic: true }).length > 0;
}

function createSpoilerChecker({
    snapCast = null,
    curCast = null,
    snapQuests = null,
    curQuests = null,
    snapLocked = null,
    curLocked = null,
    snapThreads = null,
    curThreads = null,
    snapBurners = null,
    curBurners = null,
    hasSpoiler = null,
} = {}) {
    const segments = new Set();
    const wordSecrets = [];
    const wordSeen = new Set();
    let overflow = false;

    const addPhrase = (raw, minFull = 4, minSeg = 8) => {
        if (overflow) return;
        const s = asStr(raw);
        if (!s) return;
        const p = flattenHiddenTags(s).replace(/\s+/g, ' ').trim().toLowerCase();
        if (p.length >= minFull) {
            if (segments.size >= MAX_PREMISE_SEGMENTS) { overflow = true; return; }
            segments.add(p.slice(0, 400));
        }
        if (/[.;\n]/.test(s)) {
            for (const seg of s.split(/[.;\n]+/)) {
                const t = flattenHiddenTags(seg).replace(/\s+/g, ' ').trim().toLowerCase();
                if (t.length >= minSeg) {
                    if (segments.size >= MAX_PREMISE_SEGMENTS) { overflow = true; return; }
                    segments.add(t.slice(0, 400));
                }
            }
        }
    };

    const addWordSecret = (raw, minLen = 2) => {
        if (overflow) return;
        const s = flattenHiddenTags(asStr(raw)).replace(/\s+/g, ' ').trim().slice(0, 120);
        if (s.length < minLen) return;
        const low = s.toLowerCase();
        if (wordSeen.has(low)) return;
        if (wordSecrets.length >= MAX_WORD_SECRETS) { overflow = true; return; }
        wordSeen.add(low);
        const re = new RegExp(`(?<![\\p{L}\\p{N}])${escRe(s).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'iu');
        wordSecrets.push({ low, nonAscii: NON_ASCII_RE.test(s), re });
    };

    for (const list of [snapQuests, curQuests]) {
        if (!Array.isArray(list)) continue;
        for (const q of list) {
            if (!isPlain(q)) continue;
            if (q.premise) addPhrase(q.premise);
            if (q.hideFromMe === true && q.name) addPhrase(q.name, 3);
            if ((!q.revealUnlocked || q.locked === true || q.hideFromMe === true) && q.revealBrief) {
                addPhrase(q.revealBrief);
            }
            if (Array.isArray(q.stages)) {
                for (const st of q.stages) {
                    if (!isPlain(st)) continue;
                    if (st.note) addPhrase(st.note);
                    if (q.hideFromMe === true && st.brief) addPhrase(st.brief, 8);
                }
            }
            if (overflow) break;
        }
    }
    for (const list of [snapLocked, curLocked]) {
        if (!Array.isArray(list)) continue;
        for (const t of list) {
            if (typeof t === 'string') {
                const idx = t.indexOf('::');
                if (idx >= 0) addPhrase(t.slice(idx + 2));
            } else if (isPlain(t) && t.premise) {
                addPhrase(t.premise);
            }
            if (overflow) break;
        }
    }
    for (const list of [snapThreads, curThreads]) {
        if (!Array.isArray(list)) continue;
        for (const t of list) {
            if (!isPlain(t) || (!t.locked && t.hideFromMe !== true)) continue;
            if (t.premise) addPhrase(t.premise);
            if (t.text) addPhrase(t.text);
            if (overflow) break;
        }
    }
    for (const castObj of [snapCast, curCast]) {
        if (!isPlain(castObj)) continue;
        for (const c of Object.values(castObj)) {
            if (!isPlain(c)) continue;
            if (isHiddenCastEntry(c) && c.name) addWordSecret(c.name, 3);
            if (isPlain(c.mystery) && !c.mystery.revealed) {
                addPhrase(c.mystery.truth);
                addPhrase(c.mystery.motive);
                addPhrase(c.mystery.endgame);
            }
            if (overflow) break;
        }
    }
    for (const list of [snapBurners, curBurners]) {
        if (!Array.isArray(list)) continue;
        for (const b of list) {
            if (isPlain(b) && b.secretName) addWordSecret(b.secretName, 2);
            if (overflow) break;
        }
    }

    const snapIdx = buildSecretCastIndex(snapCast);
    const curIdx = buildSecretCastIndex(curCast);
    if (snapIdx.overflow || curIdx.overflow) overflow = true;
    const segList = [...segments];
    const cache = new Map();
    let checks = 0;

    return function isSpoiler(txt) {
        const s = asStr(txt).trim();
        if (!s) return false;
        if (overflow) return true;
        if (cache.has(s)) return cache.get(s);
        if (++checks > MAX_SPOILER_CHECKS) return true;

        const flat = flattenHiddenTags(s).trim();
        // Also strip only the tag name and angle brackets so secrets inside <filter="secret"> attributes are scanned.
        const tagless = s.replace(HIDDEN_TAG_NAME_RE, ' ').replace(/[<>]/g, ' ').trim();
        const sampleSet = new Set();
        for (const base of [flat, tagless, s]) {
            if (!base) continue;
            sampleSet.add(base);
            const spaced = base.replace(/[_/.-]+/g, ' ').trim();
            if (spaced) sampleSet.add(spaced);
        }

        let leaked = false;
        for (const sample of sampleSet) {
            if (typeof hasSpoiler === 'function') {
                try { if (hasSpoiler(sample)) { leaked = true; break; } }
                catch (_e) { leaked = true; break; }
            }
            const hayLower = sample.replace(/\s+/g, ' ').trim().toLowerCase();
            if (hayLower && segList.length) {
                for (const seg of segList) {
                    if (hayLower.includes(seg)) { leaked = true; break; }
                }
                if (leaked) break;
            }
            if (wordSecrets.length) {
                for (const ws of wordSecrets) {
                    if ((ws.nonAscii || hayLower.includes(ws.low)) && ws.re.test(sample)) {
                        leaked = true;
                        break;
                    }
                }
                if (leaked) break;
            }
            if (snapIdx.entries.length || curIdx.entries.length) {
                const hayNorm = normFold(sample).replace(/\s+/g, ' ').trim();
                const haySlug = slugAscii(sample);
                if (castIndexLeaks(snapIdx, sample, hayLower, hayNorm, haySlug)
                    || castIndexLeaks(curIdx, sample, hayLower, hayNorm, haySlug)) {
                    leaked = true;
                    break;
                }
            }
        }
        if (cache.size < MAX_SPOILER_CACHE) cache.set(s, leaked);
        return leaked;
    };
}

function makeSpoilerCheckerForData(d, cur, hasSpoiler = null) {
    const snapCast = (isPlain(d.cast) && isPlain(d.cast.cast)) ? d.cast.cast : null;
    const snapQuests = (isPlain(d.arcs) && Array.isArray(d.arcs.quests)) ? d.arcs.quests : null;
    const snapBurners = (isPlain(d.arcs) && Array.isArray(d.arcs.burners)) ? d.arcs.burners : null;
    const snapThreads = (isPlain(d.relationships) && Array.isArray(d.relationships.threads)) ? d.relationships.threads : null;
    const snapLocked = (isPlain(d.relationships) && Array.isArray(d.relationships.lockedThreads)) ? d.relationships.lockedThreads : null;
    return createSpoilerChecker({
        snapCast,
        curCast: (cur && isPlain(cur.cast)) ? cur.cast : null,
        snapQuests,
        curQuests: (cur && Array.isArray(cur.quests)) ? cur.quests : null,
        snapLocked,
        curLocked: (cur && Array.isArray(cur.lockedThreads)) ? cur.lockedThreads : null,
        snapThreads,
        curThreads: (cur && Array.isArray(cur.threads)) ? cur.threads : null,
        snapBurners,
        curBurners: (cur && Array.isArray(cur.burners)) ? cur.burners : null,
        hasSpoiler,
    });
}

function filterWarnings(warnings, isSpoiler) {
    return warnings.map(w => {
        const s = asStr(w).trim();
        if (!s) return '';
        return isSpoiler(s) ? HIDDEN_WARNING_TEXT : s;
    }).filter(Boolean);
}

/* ------------------------------------------------------------------ Export */

/**
 * Build a portable `phonesim-series-v1` snapshot for carrying a story into the next book.
 * Never mutates `m`, never exports Book 1 ephemeral state or API credentials, and strips
 * `deviceState.passcode` (unless `includePasscodes: true`), kit/board `passphrase`/`passHash`
 * (setting `gated: true` when non-empty), and voice-memo `pin` (unless `includeVoiceMemoPins: true`).
 */
export function exportSeriesSnapshot(opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const m = o.m;
    if (!isPlain(m)) throw new Error('No phone memory to export.');
    const settings = isPlain(o.settings) ? o.settings : null;
    const origin = typeof o.origin === 'string' ? o.origin : '';
    const sec = normalizeCarrySections(o.sections);
    const cardKey = sanitizeCardKey(o.cardKey);
    const rawNow = strictNum(o.now);
    const ts = (rawNow !== null && rawNow >= 0) ? Math.round(rawNow) : Date.now();
    const includePending = o.includePending === true;
    const includePasscodes = o.includePasscodes === true;
    const includeResolvedArcs = o.includeResolvedArcs === true;
    const includeFlags = o.includeFlags !== false;
    const includeAuthorNotes = o.includeAuthorNotes !== false;
    const includeMemoryLog = o.includeMemoryLog !== false;
    const includeEvents = o.includeEvents !== false;
    const includeRules = o.includeRules !== false;
    const resetHotlineDialed = o.resetHotlineDialed !== false;
    const keepLedger = o.keepLedger === true;
    const keepAppRuntime = o.keepAppRuntime === true;
    const includeVoiceMemoPins = o.includeVoiceMemoPins === true;
    const resetClock = o.resetClock === true;
    const warnings = [];
    const budget = makeCloneBudget();
    const resolver = makeAssetResolver({
        libraryItems: o.libraryItems,
        resolveAsset: o.resolveAsset,
        origin,
        settings,
    });
    const data = {};

    const excludedPending = new Set();
    const uidByCharId = {};
    const usedUids = usedCharUids(m);
    const assignedUids = new Set();
    const castSrc = isPlain(m.cast) ? m.cast : {};
    for (const id of Object.keys(castSrc)) {
        if (!isSafeKey(id) || !isPlain(castSrc[id])) continue;
        if (!includePending && castSrc[id].pending === true) excludedPending.add(id);
    }
    const isExcluded = makePendingMatcher(excludedPending, castSrc);

    if (sec.cast) {
        const castOut = {};
        for (const id of Object.keys(castSrc)) {
            if (!isSafeKey(id) || !isPlain(castSrc[id]) || excludedPending.has(id)) continue;
            const src = castSrc[id];
            const cp = cleanCastProfile(src, { settings, origin, resolver, warnings, isExcluded, budget, label: id });
            if (!isPlain(cp)) continue;
            cp.id = id;
            let uid = isCharUid(cp.uid) && !assignedUids.has(cp.uid) ? cp.uid : '';
            if (!uid && typeof o.ensureUid === 'function') {
                const candidate = o.ensureUid(cp, id, new Set(usedUids));
                if (isCharUid(candidate) && !usedUids.has(candidate) && !assignedUids.has(candidate)) uid = candidate;
            }
            if (!uid) uid = freshCharUid(usedUids);
            usedUids.add(uid);
            assignedUids.add(uid);
            cp.uid = uid;
            uidByCharId[id] = uid;

            for (const f of REL_CHAR_FIELDS) delete cp[f];
            if (sec.relationships) safeAssign(cp, cleanRelSlice(src, settings, { isExcluded, budget }));
            for (const f of KNOW_CHAR_FIELDS) delete cp[f];
            if (sec.knowledge) safeAssign(cp, cleanKnowSlice(src, settings, { isExcluded, budget }));
            castOut[id] = cp;
        }
        const seenMerged = new Set(assignedUids);
        for (const cp of Object.values(castOut)) {
            if (!Array.isArray(cp.mergedUids)) continue;
            const next = [];
            for (const u of cp.mergedUids) {
                if (isCharUid(u) && !seenMerged.has(u)) { seenMerged.add(u); next.push(u); }
            }
            if (next.length) cp.mergedUids = next;
            else delete cp.mergedUids;
        }
        const groups = (Array.isArray(m.groups) ? m.groups : [])
            .filter(isPlain)
            .map(g => {
                const cg = safeClone(g, { settings, stripIndices: true, stripTurn: true, budget });
                if (isPlain(cg) && Array.isArray(cg.members) && excludedPending.size) {
                    cg.members = cg.members.filter(mid => !isExcluded(mid));
                }
                return cg;
            })
            .filter(isPlain);
        const networks = (Array.isArray(m.networks) ? m.networks : [])
            .filter(isPlain)
            .map(n => safeClone(n, { settings, stripIndices: true, stripTurn: true, budget }))
            .filter(isPlain);
        const blocked = cleanSafeIdList(m.blocked, { max: 1000 });
        const renamedIds = cleanIdMap(m.renamedIds, { isExcluded });
        const mergedIds = cleanIdMap(m.mergedIds, { isExcluded });
        const notDupes = cleanNotDupes(m.notDupes, { isExcluded });
        const npcPromoteNo = cleanSafeIdList(m.npcPromoteNo, { isExcluded, max: 500 });
        const currentPov = (typeof m.currentPov === 'string' && isSafeKey(m.currentPov) && !isExcluded(m.currentPov)) ? m.currentPov : '';
        const povLocked = m.povLocked === true && !!currentPov;
        data.cast = { cast: castOut, groups, networks, blocked, renamedIds, mergedIds, notDupes, npcPromoteNo, currentPov, povLocked };
    }

    if (sec.world) {
        const forumBoards = (Array.isArray(m.forumBoards) ? m.forumBoards : [])
            .filter(isPlain)
            .map(b => safeClone(b, { settings, stripIndices: true, stripTurn: true, budget }))
            .filter(isPlain);
        const strippedFb = stripBoardsPassphrases(forumBoards);
        if (strippedFb) warnings.push(`Stripped ${strippedFb} forum board passphrase(s); marked gated.`);
        let clock = null;
        if (resetClock) {
            clock = { day: 1, time: null, date: null, updated: null };
        } else if (isPlain(m.clock)) {
            clock = cleanClock(m.clock, settings, warnings);
        }
        data.world = {
            world: isPlain(m.world) ? (safeClone(m.world, { settings, stripIndices: true, stripTurn: true, budget }) || {}) : {},
            worldSheet: isPlain(m.worldSheet) ? safeClone(m.worldSheet, { settings, stripIndices: true, stripTurn: true, budget }) : null,
            worldDesign: isPlain(m.worldDesign) ? normalizeWorldDesign(safeClone(m.worldDesign, { settings, stripIndices: true, budget })) : null,
            forumBoards,
            weather: cleanWeatherConfig(m.weather, settings, budget),
            clock,
        };
    }

    if (sec.themes) {
        const phoneThemes = {};
        if (isPlain(m.phoneThemes)) {
            for (const id of Object.keys(m.phoneThemes)) {
                if (!isSafeKey(id) || isExcluded(id) || !isPlain(m.phoneThemes[id])) continue;
                const ly = cleanThemeLayer(m.phoneThemes[id], 'phone', { settings, origin, resolver, warnings, budget });
                if (ly) phoneThemes[id] = ly;
            }
        }
        const homeLayouts = {};
        if (isPlain(m.homeLayouts)) {
            for (const id of Object.keys(m.homeLayouts)) {
                if (!isSafeKey(id) || isExcluded(id)) continue;
                const v = m.homeLayouts[id];
                if (!isPlain(v) && !Array.isArray(v)) continue;
                const hl = safeClone(v, { settings, stripIndices: true, budget });
                if (isPlain(hl) || Array.isArray(hl)) homeLayouts[id] = hl;
            }
        }
        const deviceState = {};
        let strippedPasscodes = 0;
        if (isPlain(m.deviceState)) {
            for (const id of Object.keys(m.deviceState)) {
                if (!isSafeKey(id) || isExcluded(id)) continue;
                const res = cleanDeviceStateEntry(m.deviceState[id], { settings, includePasscodes, isExcluded });
                if (res.strippedPasscode) strippedPasscodes++;
                if (res.entry) deviceState[id] = res.entry;
            }
        }
        if (strippedPasscodes) warnings.push(`Stripped ${strippedPasscodes} device passcode(s) (pass includePasscodes: true to keep).`);
        const rawCardTheme = o.cardTheme !== undefined
            ? o.cardTheme
            : (cardKey && settings && isPlain(settings.cardThemes) && hasOwn(settings.cardThemes, cardKey) ? settings.cardThemes[cardKey] : null);
        const rawCardOptIn = o.cardOptInApps !== undefined
            ? o.cardOptInApps
            : (cardKey && settings && isPlain(settings.cardOptInApps) && hasOwn(settings.cardOptInApps, cardKey) ? settings.cardOptInApps[cardKey] : null);
        const optInApps = m.optInApps != null ? cleanOptInBoolMap(m.optInApps, 'optInApps', warnings).map : null;
        const phoneOptInApps = {};
        if (isPlain(m.phoneOptInApps)) {
            for (const id of Object.keys(m.phoneOptInApps)) {
                if (!isSafeKey(id) || isExcluded(id)) continue;
                const res = cleanOptInBoolMap(m.phoneOptInApps[id], `phoneOptInApps.${id}`, warnings);
                if (res.ok && Object.keys(res.map).length) phoneOptInApps[id] = res.map;
            }
        } else if (m.phoneOptInApps != null) {
            warnings.push('Ignored malformed phoneOptInApps (expected a plain object).');
        }
        const cardOptInApps = rawCardOptIn != null ? cleanOptInBoolMap(rawCardOptIn, 'cardOptInApps', warnings).map : null;
        const rawHl = (isPlain(m.homeLayout) || Array.isArray(m.homeLayout)) ? safeClone(m.homeLayout, { settings, stripIndices: true, budget }) : null;
        data.themes = {
            phoneTheme: cleanThemeLayer(m.phoneTheme, 'chat', { settings, origin, resolver, warnings, budget }),
            phoneThemes,
            appSkins: cleanAppSkinsMap(m.appSkins, { settings, origin, resolver, warnings, budget }),
            homeLayout: (isPlain(rawHl) || Array.isArray(rawHl)) ? rawHl : null,
            homeLayouts,
            deviceState,
            cardTheme: cleanThemeLayer(rawCardTheme, 'card', { settings, origin, resolver, warnings, budget }),
            optInApps,
            phoneOptInApps,
            cardOptInApps,
        };
    }

    if (sec.relationships) {
        const byChar = {};
        for (const id of Object.keys(castSrc)) {
            if (!isSafeKey(id) || !isPlain(castSrc[id]) || excludedPending.has(id)) continue;
            const sl = cleanRelSlice(castSrc[id], settings, { isExcluded, budget });
            if (Object.keys(sl).length) byChar[id] = sl;
        }
        const threads = (Array.isArray(m.threads) ? m.threads : [])
            .filter(t => isPlain(t) && t.open !== false && !RESOLVED_THREAD_STATUSES.has(asStr(t.status).trim().toLowerCase()))
            .map(t => {
                const ct = safeClone(t, { settings, stripIndices: true, stripTurn: true, budget });
                if (!isPlain(ct)) return null;
                if (excludedPending.size) {
                    const origParties = threadParties(ct);
                    if (origParties.some(isExcluded)) {
                        const kept = origParties.filter(p => !isExcluded(p));
                        if (origParties.length >= 2 && kept.length < 2) return null;
                        if (origParties.length === 1 && kept.length === 0) return null;
                        ct.parties = kept;
                        ct.a = kept[0] || '';
                        ct.b = kept[1] || '';
                    }
                    if (Array.isArray(ct.knowers)) ct.knowers = ct.knowers.filter(k => !isExcluded(k));
                }
                return ct;
            })
            .filter(Boolean);
        const lockedThreads = (Array.isArray(m.lockedThreads) ? m.lockedThreads : [])
            .map(t => safeClone(t, { settings, stripIndices: true, stripTurn: true, budget }))
            .filter(x => x !== undefined && x !== null && x !== '');
        const flags = includeFlags && Array.isArray(m.flags)
            ? [...new Set(m.flags.filter(f => typeof f === 'string').map(f => cleanLine(f, 160, settings)).filter(Boolean))]
            : [];
        const relTypes = cleanRelTypes(m.relTypes, settings);
        data.relationships = { byChar, threads, lockedThreads, flags, relTypes };
    }

    if (sec.knowledge) {
        const byChar = {};
        for (const id of Object.keys(castSrc)) {
            if (!isSafeKey(id) || !isPlain(castSrc[id]) || excludedPending.has(id)) continue;
            const sl = cleanKnowSlice(castSrc[id], settings, { isExcluded, budget });
            if (Object.keys(sl).length) byChar[id] = sl;
        }
        const minds = {};
        if (isPlain(m.minds)) {
            for (const id of Object.keys(m.minds)) {
                if (!isSafeKey(id) || isExcluded(id) || !isPlain(m.minds[id])) continue;
                const facts = (Array.isArray(m.minds[id].facts) ? m.minds[id].facts : [])
                    .filter(isPlain)
                    .map(f => safeClone(f, { settings, stripIndices: true, stripTurn: true, stripAt: true, budget }))
                    .filter(f => isPlain(f) && typeof f.text === 'string' && f.text.trim());
                if (facts.length) minds[id] = { facts };
            }
        }
        const notes = includeAuthorNotes && Array.isArray(m.notes)
            ? m.notes.map(n => safeClone(n, { settings, stripIndices: true, stripTurn: true, stripAt: true, budget })).filter(x => x !== undefined && x !== null && x !== '')
            : [];
        const memoryLog = includeMemoryLog && Array.isArray(m.memoryLog)
            ? m.memoryLog
                .slice(-MAX_MEMORY_LOG)
                .filter(x => !(excludedPending.size && isPlain(x) && isExcluded(x.who)))
                .map(x => safeClone(x, { settings, stripIndices: true, stripTurn: true, budget }))
                .filter(x => x !== undefined && x !== null)
            : [];
        const loreMap = cleanLoreMap(m.loreMap, { settings, isExcluded, warnings });
        data.knowledge = { byChar, minds, notes, memoryLog, loreMap };
    }

    if (sec.arcs) {
        const quests = (Array.isArray(m.quests) ? m.quests : [])
            .filter(q => isPlain(q) && (includeResolvedArcs || !isArcResolved(q)))
            .map(q => cleanArc(q, settings, { resetJournalDay: resetClock, isExcluded, budget }))
            .filter(Boolean);
        const keptArcIds = new Set(quests.map(q => asStr(q.id).trim()).filter(Boolean));
        const clues = (Array.isArray(m.clues) ? m.clues : [])
            .filter(cl => {
                if (!isPlain(cl) || cl.deleted === true) return false;
                if (excludedPending.size && cl.scope !== 'author' && isExcluded(cl.ownerId)) return false;
                const st = asStr(cl.status).trim().toLowerCase();
                if (st === 'dismissed') return false;
                const arcId = asStr(cl.arcId).trim();
                if (!includeResolvedArcs && (st === 'resolved' || st === 'archived' || st === 'closed') && (!arcId || !keptArcIds.has(arcId))) return false;
                return true;
            })
            .map(cl => cleanClueEntry(cl, settings, { origin, resolver, warnings, budget }))
            .filter(Boolean);
        const hotlines = (Array.isArray(m.hotlines) ? m.hotlines : [])
            .filter(isPlain)
            .map(h => {
                const ch = safeClone(h, { settings, stripIndices: true, stripTurn: true, budget });
                if (!isPlain(ch)) return null;
                if (resetHotlineDialed) {
                    if (hasOwn(ch, 'dialedBy')) ch.dialedBy = [];
                    if (hasOwn(ch, 'dialedCount')) ch.dialedCount = 0;
                    if (hasOwn(ch, 'dialCount')) delete ch.dialCount;
                } else if (excludedPending.size && Array.isArray(ch.dialedBy)) {
                    ch.dialedBy = ch.dialedBy.filter(x => !isExcluded(x));
                }
                return ch;
            })
            .filter(Boolean);
        let burners = [];
        if (Array.isArray(m.burners)) {
            burners = m.burners
                .filter(b => isPlain(b) && !(excludedPending.size && isExcluded(b.ownerId)))
                .map(b => {
                    const cb = safeClone(b, { settings, stripIndices: true, stripTurn: true, budget });
                    if (!isPlain(cb)) return null;
                    if (excludedPending.size) {
                        if (isExcluded(cb.linkedMysteryId)) cb.linkedMysteryId = '';
                        if (Array.isArray(cb.knowers)) cb.knowers = cb.knowers.filter(x => !isExcluded(x));
                    }
                    return cb;
                })
                .filter(Boolean);
        } else if (m.burners != null) {
            warnings.push('Ignored malformed burners (expected an array).');
        }
        data.arcs = { quests, clues, hotlines, burners };
    }

    if (sec.apps) {
        let strippedAppPp = 0;
        const appProfiles = {};
        if (isPlain(m.appProfiles)) {
            for (const id of Object.keys(m.appProfiles)) {
                if (!isValidAppId(id) || !isPlain(m.appProfiles[id])) continue;
                const rawAp = m.appProfiles[id];
                const ap = cloneAppObject(rawAp, { settings, stripIndices: true, stripTurn: true, budget });
                if (!isPlain(ap)) continue;
                for (const cs of APP_CODE_SECTIONS) {
                    if (hasOwn(ap, cs) && ap[cs] !== null && typeof ap[cs] !== 'string') delete ap[cs];
                }
                if (excludedPending.size && Array.isArray(ap.installedOn)) {
                    ap.installedOn = ap.installedOn.filter(x => !isExcluded(x));
                }
                sanitizeAppVisuals(ap, rawAp, { origin, resolver, settings, warnings, label: id });
                if (!keepAppRuntime) stripKitRuntimeRows(ap);
                strippedAppPp += stripAppPassphrases(ap);
                appProfiles[id] = ap;
            }
        }
        const phoneApps = {};
        if (isPlain(m.phones)) {
            for (const cid of Object.keys(m.phones)) {
                if (!isSafeKey(cid) || isExcluded(cid) || !isPlain(m.phones[cid])) continue;
                const list = Array.isArray(m.phones[cid].apps) ? m.phones[cid].apps : [];
                const cleaned = list.filter(isPlain).map(a => {
                    const ca = cloneAppObject(a, { settings, stripIndices: true, stripTurn: true, budget });
                    if (!isPlain(ca)) return null;
                    for (const cs of APP_CODE_SECTIONS) {
                        if (hasOwn(ca, cs) && ca[cs] !== null && typeof ca[cs] !== 'string') delete ca[cs];
                    }
                    sanitizeAppVisuals(ca, a, { origin, resolver, settings, warnings, label: asStr(ca.id) });
                    if (!keepAppRuntime) stripKitRuntimeRows(ca);
                    strippedAppPp += stripAppPassphrases(ca);
                    return ca;
                }).filter(Boolean);
                if (cleaned.length) phoneApps[cid] = cleaned;
            }
        }
        if (strippedAppPp) warnings.push(`Stripped ${strippedAppPp} app/board passphrase(s); marked gated.`);
        const appCadence = (Array.isArray(m.appCadence) ? m.appCadence : [])
            .filter(isPlain)
            .map(cd => cleanAppCadence(cd, settings, budget))
            .filter(Boolean);
        const appFlags = isPlain(m.appFlags) ? cloneAppFlags(m.appFlags, { settings, stripIndices: true, budget }) : {};
        const events = includeEvents && Array.isArray(m.events)
            ? m.events
                .filter(ev => isPlain(ev) && !isSpentEvent(ev))
                .map(ev => cleanEventEntry(ev, { settings, origin, resolver, warnings, budget }))
                .filter(Boolean)
            : [];
        const rules = includeRules && Array.isArray(m.rules)
            ? m.rules
                .filter(r => isPlain(r) && !isSpentRule(r))
                .map(r => cleanRuleEntry(r, { settings, origin, resolver, warnings, budget }))
                .filter(Boolean)
            : [];
        data.apps = { appProfiles, phoneApps, appCadence, appFlags, events, rules };
    }

    if (sec.media) {
        const selSet = makeSelectionSet(o.selectedMediaKeys);
        const items = Array.isArray(o.libraryItems) ? o.libraryItems : [];
        const refs = [];
        const seen = new Set();
        let skippedNonLib = 0;
        for (let i = 0; i < items.length; i++) {
            const it = items[i];
            if (!isPlain(it) || !matchesSelection(it, selSet, i)) continue;
            const res = sanitizeMediaRef(it, { m, uidByCharId, settings, origin, warnings, mergePhotoState: true });
            if (!res.ok) {
                if (res.reason === 'non-library') skippedNonLib++;
                continue;
            }
            const dedupeKey = (res.ref.key || res.ref.assetId || res.ref.id || res.ref.url).toLowerCase();
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);
            refs.push(res.ref);
        }
        if (skippedNonLib) warnings.push(`Skipped ${skippedNonLib} non-library media item(s); only library-scoped media carries forward.`);
        data.media = { items: refs };
    }

    if (sec.extras) {
        const inventory = isPlain(m.inventory)
            ? cloneEntityMap(
                m.inventory,
                v => safeClone(v, { settings, stripIndices: true, stripTurn: true, budget }),
                { budget, skipKey: isExcluded },
            )
            : {};
        const extraApps = {};
        let strippedPins = 0;
        if (isPlain(m.extraApps)) {
            for (const cid of Object.keys(m.extraApps)) {
                if (!isSafeKey(cid) || isExcluded(cid)) continue;
                const res = cleanExtraOwner(m.extraApps[cid], {
                    settings, keepLedger, includeVoiceMemoPins, origin, resolver, warnings, isExcluded, budget,
                });
                strippedPins += res.strippedPins;
                if (res.entry) extraApps[cid] = res.entry;
            }
        }
        const extraShared = isPlain(m.extraShared)
            ? cleanExtraShared(m.extraShared, { settings, origin, resolver, warnings, budget })
            : null;
        if (strippedPins) warnings.push(`Stripped ${strippedPins} voice-memo PIN(s); marked locked/gated.`);
        const appState = {};
        if (isPlain(m.appState)) {
            for (const cid of Object.keys(m.appState)) {
                if (!isSafeKey(cid) || isExcluded(cid)) continue;
                const cs = cleanAppStateContacts(m.appState[cid], settings, { isExcluded, budget });
                if (cs) appState[cid] = cs;
            }
        }
        data.extras = { inventory, extraApps, extraShared, appState };
    }

    if (budget.truncated) {
        warnings.push('Some deeply nested or oversized entries were truncated during export.');
    }

    const isSpoiler = warnings.length
        ? makeSpoilerCheckerForData(data, m, typeof o.hasSpoiler === 'function' ? o.hasSpoiler : null)
        : null;
    const safeWarnings = isSpoiler ? filterWarnings(warnings, isSpoiler) : [];

    const snapshot = {
        schema: SERIES_SCHEMA,
        v: 1,
        meta: {
            exportedAt: ts,
            bookTitle: cleanLine(o.bookTitle, 120, settings),
            nextBookTitle: cleanLine(o.nextBookTitle, 120, settings),
            notes: cleanText(o.notes, 1000, settings),
            cardKey,
            sections: sec,
            warnings: safeWarnings,
        },
        data,
    };

    const json = JSON.stringify(snapshot);
    if (json.length > MAX_SERIES_SNAPSHOT_BYTES || byteLengthOf(json) > MAX_SERIES_SNAPSHOT_BYTES) {
        throw new Error(`Series snapshot exceeds the ${Math.round(MAX_SERIES_SNAPSHOT_BYTES / (1024 * 1024))} MB limit.`);
    }
    return snapshot;
}

/* ------------------------------------------------------------------ Parse & Spoiler-Safe Inspect */

function precheckSnapshotValue(val, depth, seen, budget) {
    if (++budget.nodes > MAX_SNAPSHOT_NODES) return 'Series snapshot exceeds maximum node count.';
    if (val === null || val === undefined) {
        budget.chars += 4;
        return budget.chars > MAX_SERIES_SNAPSHOT_BYTES ? 'Series snapshot exceeds the 8 MB limit.' : null;
    }
    const t = typeof val;
    if (t === 'string') {
        budget.chars += val.length + 2;
        return budget.chars > MAX_SERIES_SNAPSHOT_BYTES ? 'Series snapshot exceeds the 8 MB limit.' : null;
    }
    if (t === 'boolean') {
        budget.chars += val ? 4 : 5;
        return budget.chars > MAX_SERIES_SNAPSHOT_BYTES ? 'Series snapshot exceeds the 8 MB limit.' : null;
    }
    if (t === 'number') {
        if (!Number.isFinite(val)) return 'Series snapshot contains a non-finite number.';
        budget.chars += 1;
        return budget.chars > MAX_SERIES_SNAPSHOT_BYTES ? 'Series snapshot exceeds the 8 MB limit.' : null;
    }
    if (t !== 'object') return `Series snapshot contains an unsupported ${t} value.`;
    if (depth > MAX_CLONE_DEPTH) return 'Series snapshot exceeds maximum nesting depth.';
    if (seen.has(val)) return 'Series snapshot contains a circular reference.';
    budget.chars += 2;
    if (budget.chars > MAX_SERIES_SNAPSHOT_BYTES) return 'Series snapshot exceeds the 8 MB limit.';
    seen.add(val);
    try {
        if (Object.getOwnPropertySymbols(val).length > 0) {
            return 'Series snapshot contains symbol-keyed properties.';
        }
        if (Array.isArray(val)) {
            if (val.length > MAX_SNAPSHOT_ARRAY) return 'Series snapshot contains an oversized array.';
            const keys = Object.getOwnPropertyNames(val);
            if (keys.length > MAX_SNAPSHOT_ARRAY + 1) return 'Series snapshot contains an oversized array.';
            let idxCount = 0;
            for (let i = 0; i < keys.length; i++) {
                const k = keys[i];
                if (k === 'length') continue;
                const desc = Object.getOwnPropertyDescriptor(val, k);
                if (!desc || desc.get || desc.set) return 'Series snapshot contains an accessor property.';
                if (k === 'toJSON' || !ARRAY_INDEX_RE.test(k) || !desc.enumerable) {
                    return 'Series snapshot contains an unsupported array property.';
                }
                idxCount++;
                if (idxCount > 1 && ++budget.chars > MAX_SERIES_SNAPSHOT_BYTES) {
                    return 'Series snapshot exceeds the 8 MB limit.';
                }
                const err = precheckSnapshotValue(desc.value, depth + 1, seen, budget);
                if (err) return err;
            }
            const holes = Math.max(0, val.length - idxCount);
            if (holes > 0) {
                budget.nodes += holes;
                budget.chars += holes * 5;
                if (budget.nodes > MAX_SNAPSHOT_NODES) return 'Series snapshot exceeds maximum node count.';
                if (budget.chars > MAX_SERIES_SNAPSHOT_BYTES) return 'Series snapshot exceeds the 8 MB limit.';
            }
            return null;
        }
        if (!isPlain(val)) return 'Series snapshot contains a non-plain object.';
        const keys = Object.getOwnPropertyNames(val);
        if (keys.length > MAX_SNAPSHOT_KEYS) return 'Series snapshot contains an object with too many keys.';
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            const desc = Object.getOwnPropertyDescriptor(val, k);
            if (!desc || desc.get || desc.set) return 'Series snapshot contains an accessor property.';
            if (k === 'toJSON' && typeof desc.value === 'function') {
                return 'Series snapshot contains a forbidden toJSON method.';
            }
            if (!desc.enumerable) return 'Series snapshot contains a non-enumerable property.';
            const vt = typeof desc.value;
            if (vt === 'function' || vt === 'symbol' || vt === 'bigint') {
                return `Series snapshot contains an unsupported ${vt} value.`;
            }
            budget.chars += k.length + 3 + (i > 0 ? 1 : 0);
            if (budget.chars > MAX_SERIES_SNAPSHOT_BYTES) return 'Series snapshot exceeds the 8 MB limit.';
            const err = precheckSnapshotValue(desc.value, depth + 1, seen, budget);
            if (err) return err;
        }
        return null;
    } finally {
        seen.delete(val);
    }
}

function sanitizeSnapshotSection(secKey, sec, opts) {
    const budget = opts.budget;
    const mapOrClone = (v, fn) => (isPlain(v) ? cloneEntityMap(v, fn, { budget }) : safeClone(v, opts));
    const copyRest = (out, handled) => {
        for (const k of Object.keys(sec)) {
            if (handled.has(k) || shouldSkipProp(k, false, '', opts)) continue;
            const cv = safeClone(sec[k], opts, 1, AUTH_CONTAINER_RE.test(k), k);
            if (cv !== undefined) out[k] = cv;
        }
        return out;
    };
    if (secKey === 'cast') {
        const out = {};
        if (hasOwn(sec, 'cast')) out.cast = mapOrClone(sec.cast, c => (isPlain(c) ? cloneCastProfileRaw(c, opts) : null));
        if (hasOwn(sec, 'renamedIds')) out.renamedIds = mapOrClone(sec.renamedIds, v => safeClone(v, opts));
        if (hasOwn(sec, 'mergedIds')) out.mergedIds = mapOrClone(sec.mergedIds, v => safeClone(v, opts));
        return copyRest(out, new Set(['cast', 'renamedIds', 'mergedIds']));
    }
    if (secKey === 'themes') {
        const out = {};
        if (hasOwn(sec, 'phoneTheme')) out.phoneTheme = isPlain(sec.phoneTheme) ? cloneThemeLayerRaw(sec.phoneTheme, opts) : safeClone(sec.phoneTheme, opts);
        if (hasOwn(sec, 'cardTheme')) out.cardTheme = isPlain(sec.cardTheme) ? cloneThemeLayerRaw(sec.cardTheme, opts) : safeClone(sec.cardTheme, opts);
        if (hasOwn(sec, 'phoneThemes')) out.phoneThemes = mapOrClone(sec.phoneThemes, ly => (isPlain(ly) ? cloneThemeLayerRaw(ly, opts) : null));
        for (const k of ['appSkins', 'homeLayouts', 'deviceState', 'optInApps', 'cardOptInApps']) {
            if (hasOwn(sec, k)) out[k] = mapOrClone(sec[k], v => safeClone(v, opts));
        }
        if (hasOwn(sec, 'phoneOptInApps')) {
            out.phoneOptInApps = mapOrClone(sec.phoneOptInApps, v => mapOrClone(v, x => safeClone(x, opts)));
        }
        return copyRest(out, new Set(['phoneTheme', 'cardTheme', 'phoneThemes', 'appSkins', 'homeLayouts', 'deviceState', 'optInApps', 'cardOptInApps', 'phoneOptInApps']));
    }
    if (secKey === 'relationships') {
        const out = {};
        if (hasOwn(sec, 'byChar')) {
            out.byChar = mapOrClone(sec.byChar, sl => {
                if (!isPlain(sl)) return null;
                const row = {};
                for (const f of REL_CHAR_FIELDS) {
                    if (hasOwn(sl, f) && isPlain(sl[f])) row[f] = cloneEntityMap(sl[f], v => safeClone(v, opts), { budget });
                }
                return row;
            });
        }
        return copyRest(out, new Set(['byChar']));
    }
    if (secKey === 'knowledge') {
        const out = {};
        if (hasOwn(sec, 'byChar')) {
            out.byChar = mapOrClone(sec.byChar, sl => {
                if (!isPlain(sl)) return null;
                const row = {};
                if (hasOwn(sl, 'knows') && isPlain(sl.knows)) row.knows = cloneEntityMap(sl.knows, v => safeClone(v, opts), { budget });
                if (hasOwn(sl, 'beliefs') && Array.isArray(sl.beliefs)) row.beliefs = safeClone(sl.beliefs, opts);
                return row;
            });
        }
        if (hasOwn(sec, 'minds')) out.minds = mapOrClone(sec.minds, v => safeClone(v, opts));
        if (hasOwn(sec, 'loreMap')) out.loreMap = mapOrClone(sec.loreMap, v => safeClone(v, opts));
        return copyRest(out, new Set(['byChar', 'minds', 'loreMap']));
    }
    if (secKey === 'apps') {
        const out = {};
        if (hasOwn(sec, 'appProfiles')) out.appProfiles = mapOrClone(sec.appProfiles, ap => (isPlain(ap) ? cloneAppObject(ap, opts) : null));
        if (hasOwn(sec, 'phoneApps')) {
            out.phoneApps = mapOrClone(sec.phoneApps, list => (
                Array.isArray(list) ? list.map(a => (isPlain(a) ? cloneAppObject(a, opts) : null)) : safeClone(list, opts)
            ));
        }
        if (hasOwn(sec, 'appFlags')) out.appFlags = isPlain(sec.appFlags) ? cloneAppFlags(sec.appFlags, opts) : safeClone(sec.appFlags, opts);
        return copyRest(out, new Set(['appProfiles', 'phoneApps', 'appFlags']));
    }
    if (secKey === 'media') {
        const out = {};
        if (hasOwn(sec, 'items')) {
            out.items = Array.isArray(sec.items)
                ? sec.items.map(it => (isPlain(it) ? cloneMediaItemRaw(it, opts) : null))
                : safeClone(sec.items, opts);
        }
        return copyRest(out, new Set(['items']));
    }
    if (secKey === 'extras') {
        const out = {};
        if (hasOwn(sec, 'inventory')) out.inventory = mapOrClone(sec.inventory, v => safeClone(v, opts));
        if (hasOwn(sec, 'extraApps')) out.extraApps = mapOrClone(sec.extraApps, v => safeClone(v, opts));
        if (hasOwn(sec, 'appState')) out.appState = mapOrClone(sec.appState, st => (isPlain(st) ? cloneAppStateRaw(st, opts) : null));
        return copyRest(out, new Set(['inventory', 'extraApps', 'appState']));
    }
    return safeClone(sec, opts);
}

function parseSnapshot(raw, settings = null) {
    try {
        let parsed;
        if (typeof raw === 'string') {
            if (raw.length > MAX_SERIES_SNAPSHOT_BYTES || byteLengthOf(raw) > MAX_SERIES_SNAPSHOT_BYTES) {
                return { ok: false, error: 'Series snapshot exceeds the 8 MB limit.' };
            }
            try {
                parsed = JSON.parse(raw, jsonReviver);
            } catch (e) {
                const msg = e && typeof e.message === 'string' ? cleanLine(e.message, 160, settings) : 'parse error';
                return { ok: false, error: `Invalid JSON: ${msg || 'parse error'}` };
            }
            const preErr = precheckSnapshotValue(parsed, 0, new WeakSet(), { nodes: 0, chars: 0 });
            if (preErr) return { ok: false, error: preErr };
        } else if (isPlain(raw)) {
            const preErr = precheckSnapshotValue(raw, 0, new WeakSet(), { nodes: 0, chars: 0 });
            if (preErr) return { ok: false, error: preErr };
            let json;
            try { json = JSON.stringify(raw); }
            catch (_e) { return { ok: false, error: 'Series snapshot could not be serialized.' }; }
            if (typeof json !== 'string') {
                return { ok: false, error: 'Series snapshot could not be serialized.' };
            }
            if (json.length > MAX_SERIES_SNAPSHOT_BYTES || byteLengthOf(json) > MAX_SERIES_SNAPSHOT_BYTES) {
                return { ok: false, error: 'Series snapshot exceeds the 8 MB limit.' };
            }
            parsed = JSON.parse(json, jsonReviver);
            const postErr = precheckSnapshotValue(parsed, 0, new WeakSet(), { nodes: 0, chars: 0 });
            if (postErr) return { ok: false, error: postErr };
        } else {
            return { ok: false, error: 'Series snapshot must be a JSON string or plain object.' };
        }

        if (!isPlain(parsed)) return { ok: false, error: 'Series snapshot root must be a plain object.' };
        if (parsed.schema !== SERIES_SCHEMA) {
            return { ok: false, error: `Unsupported snapshot schema (expected "${SERIES_SCHEMA}").` };
        }
        if (parsed.v !== 1) {
            return { ok: false, error: 'Unsupported snapshot version (expected v: 1).' };
        }
        if (!isPlain(parsed.data)) {
            return { ok: false, error: 'Series snapshot is missing a valid "data" object.' };
        }

        const budget = makeCloneBudget();
        const opts = { scrub: true, stripIndices: false, settings, budget };
        const cleanData = {};
        for (const k of Object.keys(parsed.data)) {
            if (!CARRY_SECTION_SET.has(k)) continue;
            const v = parsed.data[k];
            cleanData[k] = isPlain(v) ? sanitizeSnapshotSection(k, v, opts) : null;
        }
        const clean = {
            schema: SERIES_SCHEMA,
            v: 1,
            meta: isPlain(parsed.meta) ? (safeClone(parsed.meta, opts) || {}) : {},
            data: cleanData,
        };
        if (budget.truncated) {
            return { ok: false, error: 'Series snapshot exceeds maximum nesting depth or node count.' };
        }
        return { ok: true, snap: clean };
    } catch (_e) {
        return { ok: false, error: 'Series snapshot could not be parsed.' };
    }
}

function hasAnyExistingData(m) {
    if (!isPlain(m)) return false;
    const view = safeShallowCopy(m);
    view.turn = strictNum(m.turn) ?? 0;
    if (isMeaningfulMemory(view)) return true;
    if (isMeaningfulExtraApps(view)) return true;
    if (isMeaningfulMechanics(view)) return true;
    if (isMeaningfulPhotoCallbacks(view.photoCallbacks)) return true;
    return false;
}

function buildHiddenIndex(list, keyFn, hiddenFn) {
    const map = new Map();
    if (!Array.isArray(list)) return map;
    for (const item of list) {
        if (!isPlain(item)) continue;
        const k = keyFn(item);
        if (!k) continue;
        const hid = !!hiddenFn(item);
        map.set(k, map.has(k) ? (map.get(k) || hid) : hid);
    }
    return map;
}

/**
 * Parse, validate, and summarize a `phonesim-series-v1` snapshot without throwing or
 * exposing `hideFromMe` titles, arc premises, secret names, or mystery truths.
 */
export function inspectSeriesSnapshot(raw, opts = {}) {
    try {
        const o = isPlain(opts) ? opts : {};
        const settings = isPlain(o.settings) ? o.settings : null;
        const hasSpoiler = typeof o.hasSpoiler === 'function' ? o.hasSpoiler : null;
        const origin = typeof o.origin === 'string' ? o.origin : '';
        const res = parseSnapshot(raw, settings);
        if (!res.ok) return { ok: false, error: res.error };
        const snap = res.snap;
        const d = snap.data;
        const warnings = [];
        const rawMeta = isPlain(snap.meta) ? snap.meta : {};
        if (Array.isArray(rawMeta.warnings)) {
            for (const w of rawMeta.warnings.slice(0, 30)) {
                if (typeof w === 'string' && w.trim()) warnings.push(w.trim().slice(0, 240));
            }
        }

        const sections = {};
        for (const k of CARRY_SECTION_KEYS) {
            if (hasOwn(d, k)) {
                if (isPlain(d[k])) sections[k] = true;
                else { sections[k] = false; warnings.push(`Section "${k}" is malformed and will be ignored.`); }
            } else {
                sections[k] = false;
            }
        }

        const snapCast = (sections.cast && isPlain(d.cast.cast)) ? d.cast.cast : {};
        if (sections.cast && d.cast.cast != null && !isPlain(d.cast.cast)) warnings.push('Malformed cast map; ignored.');
        const snapQuests = (sections.arcs && Array.isArray(d.arcs.quests)) ? d.arcs.quests.filter(isPlain) : [];
        const snapThreads = (sections.relationships && Array.isArray(d.relationships.threads)) ? d.relationships.threads.filter(isPlain) : [];
        const snapLocked = (sections.relationships && Array.isArray(d.relationships.lockedThreads)) ? d.relationships.lockedThreads : [];
        let snapBurners = [];
        if (sections.arcs) {
            if (Array.isArray(d.arcs.burners)) snapBurners = d.arcs.burners.filter(isPlain);
            else if (d.arcs.burners != null) warnings.push('Malformed arcs.burners (expected an array); will be ignored on import.');
        }
        const snapThemes = sections.themes ? d.themes : {};
        if (sections.themes) {
            if (snapThemes.optInApps != null && !isPlain(snapThemes.optInApps)) {
                warnings.push('Malformed themes.optInApps (expected a plain boolean map); will be ignored on import.');
            }
            if (snapThemes.cardOptInApps != null && !isPlain(snapThemes.cardOptInApps)) {
                warnings.push('Malformed themes.cardOptInApps (expected a plain boolean map); will be ignored on import.');
            }
            if (snapThemes.phoneOptInApps != null && !isPlain(snapThemes.phoneOptInApps)) {
                warnings.push('Malformed themes.phoneOptInApps (expected a plain object); will be ignored on import.');
            }
        }

        const cur = isPlain(o.currentMem) ? o.currentMem : null;
        const curCast = (cur && isPlain(cur.cast)) ? cur.cast : {};
        const curBurners = (cur && Array.isArray(cur.burners)) ? cur.burners.filter(isPlain) : [];

        const isSpoiler = createSpoilerChecker({
            snapCast,
            curCast,
            snapQuests,
            curQuests: (cur && Array.isArray(cur.quests)) ? cur.quests : null,
            snapLocked,
            curLocked: (cur && Array.isArray(cur.lockedThreads)) ? cur.lockedThreads : null,
            snapThreads,
            curThreads: (cur && Array.isArray(cur.threads)) ? cur.threads : null,
            snapBurners,
            curBurners,
            hasSpoiler,
        });

        const hiddenCounts = { cast: 0, mysteries: 0, arcs: 0, clues: 0, burners: 0, hotlines: 0, threads: 0, media: 0, total: 0 };
        const bumpHidden = k => { hiddenCounts[k]++; hiddenCounts.total++; };

        const snapUidMap = charUidMap({ cast: snapCast });
        const curUidMap = charUidMap({ cast: curCast });
        const isHiddenOwner = (ownerId, ownerUid) => {
            if (ownerId && (isHiddenCastId(snapCast, ownerId) || isHiddenCastId(curCast, ownerId))) return true;
            if (ownerUid) {
                const sid = snapUidMap.get(ownerUid);
                if (sid && isHiddenCastId(snapCast, sid)) return true;
                const cid = curUidMap.get(ownerUid);
                if (cid && isHiddenCastId(curCast, cid)) return true;
            }
            return false;
        };

        const conflicts = {
            castIds: [], castUids: [], appIds: [], arcIds: [],
            groupNames: [], eventIds: [], ruleIds: [], hotlineIds: [], burnerIds: [],
        };
        const safeLabel = (val, hidden = false) => {
            const s = asStr(val);
            if (!s) return hidden ? '(hidden)' : '';
            return (hidden || isSpoiler(s)) ? '(hidden)' : s;
        };
        const pushConflict = (arr, val, hidden) => {
            if (arr.length < MAX_CONFLICTS_PER_KIND) arr.push(safeLabel(val, hidden));
        };

        let castCount = 0;
        for (const id of Object.keys(snapCast)) {
            const c = snapCast[id];
            if (!isSafeKey(id) || !isPlain(c)) continue;
            castCount++;
            const hidMys = isPlain(c.mystery) && c.mystery.hideFromMe === true && !c.mystery.revealed;
            const hid = isHiddenCastEntry(c);
            if (hidMys) bumpHidden('mysteries');
            else if (hid) bumpHidden('cast');
            if (hasOwn(curCast, id)) pushConflict(conflicts.castIds, id, hid || isHiddenCastEntry(curCast[id]));
            if (isCharUid(c.uid) && curUidMap.has(c.uid)) {
                const curMatchId = curUidMap.get(c.uid);
                const curHid = isHiddenCastId(curCast, curMatchId);
                if (conflicts.castUids.length < MAX_CONFLICTS_PER_KIND) {
                    conflicts.castUids.push((hid || curHid) ? '(hidden)' : c.uid);
                }
            }
        }

        const snapGroups = (sections.cast && Array.isArray(d.cast.groups)) ? d.cast.groups.filter(isPlain) : [];
        const curGroupMap = buildHiddenIndex(
            cur && cur.groups,
            g => asStr(g.name).trim().toLowerCase(),
            g => g.hideFromMe === true,
        );
        for (const g of snapGroups) {
            const nm = asStr(g.name).trim();
            const key = nm.toLowerCase();
            if (key && curGroupMap.has(key)) pushConflict(conflicts.groupNames, nm, g.hideFromMe === true || curGroupMap.get(key));
        }
        const snapNetworks = (sections.cast && Array.isArray(d.cast.networks)) ? d.cast.networks.filter(isPlain) : [];

        for (const t of snapThreads) if (t.hideFromMe === true || t.locked === true) bumpHidden('threads');
        const snapFlags = (sections.relationships && Array.isArray(d.relationships.flags)) ? d.relationships.flags.filter(x => typeof x === 'string') : [];

        const snapMinds = (sections.knowledge && isPlain(d.knowledge.minds)) ? d.knowledge.minds : {};
        let knowsCount = 0;
        const knowByChar = (sections.knowledge && isPlain(d.knowledge.byChar)) ? d.knowledge.byChar : {};
        for (const sl of Object.values(knowByChar)) {
            if (!isPlain(sl) || !isPlain(sl.knows)) continue;
            for (const list of Object.values(sl.knows)) if (Array.isArray(list)) knowsCount += list.length;
        }
        const snapNotes = (sections.knowledge && Array.isArray(d.knowledge.notes)) ? d.knowledge.notes : [];
        const snapMemLog = (sections.knowledge && Array.isArray(d.knowledge.memoryLog)) ? d.knowledge.memoryLog : [];
        const snapLoreMap = (sections.knowledge && isPlain(d.knowledge.loreMap)) ? d.knowledge.loreMap : {};

        const curArcMap = buildHiddenIndex(cur && cur.quests, q => asStr(q.id).trim(), q => q.hideFromMe === true);
        for (const q of snapQuests) {
            const hid = q.hideFromMe === true;
            if (hid) bumpHidden('arcs');
            const qid = asStr(q.id).trim();
            if (qid && curArcMap.has(qid)) pushConflict(conflicts.arcIds, qid, hid || curArcMap.get(qid));
        }
        const snapClues = (sections.arcs && Array.isArray(d.arcs.clues)) ? d.arcs.clues.filter(isPlain) : [];
        for (const cl of snapClues) if (cl.hideFromMe === true) bumpHidden('clues');

        const snapHotlines = (sections.arcs && Array.isArray(d.arcs.hotlines)) ? d.arcs.hotlines.filter(isPlain) : [];
        const curHotlineMap = buildHiddenIndex(cur && cur.hotlines, h => asStr(h.id).trim(), isHiddenHotline);
        for (const h of snapHotlines) {
            const hid = isHiddenHotline(h);
            if (hid) bumpHidden('hotlines');
            const hidId = asStr(h.id).trim();
            if (hidId && curHotlineMap.has(hidId)) pushConflict(conflicts.hotlineIds, hidId, hid || curHotlineMap.get(hidId));
        }

        const curBurnerMap = buildHiddenIndex(curBurners, b => asStr(b.id).trim(), b => isHiddenBurner(b, curCast, snapCast));
        for (const b of snapBurners) {
            const hid = isHiddenBurner(b, snapCast, curCast);
            if (hid) bumpHidden('burners');
            const bid = asStr(b.id).trim();
            if (bid && curBurnerMap.has(bid)) pushConflict(conflicts.burnerIds, bid, hid || curBurnerMap.get(bid));
        }

        const snapApps = (sections.apps && isPlain(d.apps.appProfiles)) ? d.apps.appProfiles : {};
        const curApps = (cur && isPlain(cur.appProfiles)) ? cur.appProfiles : {};
        for (const aid of Object.keys(snapApps)) {
            if (!isSafeKey(aid) || !hasOwn(curApps, aid)) continue;
            const hid = (isPlain(snapApps[aid]) && snapApps[aid].hideFromMe === true)
                || (isPlain(curApps[aid]) && curApps[aid].hideFromMe === true);
            pushConflict(conflicts.appIds, aid, hid);
        }
        let phoneAppsCount = 0;
        if (sections.apps && isPlain(d.apps.phoneApps)) {
            for (const list of Object.values(d.apps.phoneApps)) if (Array.isArray(list)) phoneAppsCount += list.filter(isPlain).length;
        }
        const snapCadence = (sections.apps && Array.isArray(d.apps.appCadence)) ? d.apps.appCadence.filter(isPlain) : [];
        const snapAppFlags = (sections.apps && isPlain(d.apps.appFlags)) ? d.apps.appFlags : {};
        const snapEvents = (sections.apps && Array.isArray(d.apps.events)) ? d.apps.events.filter(isPlain) : [];
        const curEventMap = buildHiddenIndex(cur && cur.events, e => asStr(e.id).trim(), isHiddenEvent);
        for (const ev of snapEvents) {
            const eid = asStr(ev.id).trim();
            if (eid && curEventMap.has(eid)) pushConflict(conflicts.eventIds, eid, isHiddenEvent(ev) || curEventMap.get(eid));
        }
        const snapRules = (sections.apps && Array.isArray(d.apps.rules)) ? d.apps.rules.filter(isPlain) : [];
        const curRuleMap = buildHiddenIndex(cur && cur.rules, r => asStr(r.id).trim(), r => r.hideFromMe === true);
        for (const r of snapRules) {
            const rid = asStr(r.id).trim();
            if (rid && curRuleMap.has(rid)) pushConflict(conflicts.ruleIds, rid, r.hideFromMe === true || curRuleMap.get(rid));
        }

        const mediaItems = [];
        let mediaValidCount = 0;
        if (sections.media) {
            if (d.media.items != null && !Array.isArray(d.media.items)) {
                warnings.push('Malformed media.items list; ignored.');
            } else {
                const rawItems = Array.isArray(d.media.items) ? d.media.items : [];
                const scanLimit = Math.min(rawItems.length, MAX_MEDIA_COUNT_SCAN);
                let badMedia = 0;
                for (let i = 0; i < scanLimit; i++) {
                    const it = rawItems[i];
                    if (mediaItems.length >= MAX_INSPECT_MEDIA) {
                        if (isLibraryMediaItem(it, { origin })) {
                            mediaValidCount++;
                            if (it.hideFromMe === true) bumpHidden('media');
                        } else {
                            badMedia++;
                        }
                        continue;
                    }
                    const mr = sanitizeMediaRef(it, { origin, settings });
                    if (!mr.ok) { badMedia++; continue; }
                    mediaValidCount++;
                    const r = mr.ref;
                    const decKey = safeDecode(r.key);
                    const decId = safeDecode(r.id);
                    const hid = r.hideFromMe === true
                        || !decKey.ok
                        || isSpoiler(r.desc)
                        || isSpoiler(r.id)
                        || (decId.ok && decId.text !== r.id && isSpoiler(decId.text))
                        || isSpoiler(decKey.text)
                        || (decKey.text !== r.key && isSpoiler(r.key));
                    if (hid) bumpHidden('media');
                    const ownerHid = isHiddenOwner(r.owner, r.ownerUid);
                    mediaItems.push({
                        selectKey: `idx:${i}`,
                        key: hid ? '' : r.key,
                        assetId: r.assetId,
                        id: hid ? '' : r.id,
                        kind: ALLOWED_MEDIA_KINDS.has(r.kind) ? r.kind : 'photo',
                        owner: hid ? '' : (r.owner ? safeLabel(r.owner, ownerHid) : ''),
                        share: r.share,
                        label: hid ? 'Hidden media item' : (r.desc || r.id || r.assetId || 'Library image'),
                        hidden: hid,
                    });
                }
                if (rawItems.length > MAX_MEDIA_COUNT_SCAN) {
                    warnings.push(`Media preview capped at ${MAX_INSPECT_MEDIA} items (scanned first ${MAX_MEDIA_COUNT_SCAN} of ${rawItems.length}).`);
                } else if (mediaValidCount > mediaItems.length) {
                    warnings.push(`Media preview capped at ${MAX_INSPECT_MEDIA} of ${mediaValidCount} valid items.`);
                }
                if (badMedia) warnings.push(`${badMedia} non-library or invalid media item(s) will be skipped on import.`);
            }
        }

        const snapExtras = sections.extras ? d.extras : {};
        const counts = {
            cast: castCount,
            groups: snapGroups.length,
            networks: snapNetworks.length,
            threads: snapThreads.length,
            lockedThreads: snapLocked.length,
            flags: snapFlags.length,
            minds: Object.keys(snapMinds).length,
            knows: knowsCount,
            notes: snapNotes.length,
            memoryLog: snapMemLog.length,
            loreMap: Object.keys(snapLoreMap).length,
            arcs: snapQuests.length,
            clues: snapClues.length,
            hotlines: snapHotlines.length,
            burners: snapBurners.length,
            appProfiles: Object.keys(snapApps).length,
            phoneApps: phoneAppsCount,
            appCadence: snapCadence.length,
            appFlags: Object.keys(snapAppFlags).length,
            events: snapEvents.length,
            rules: snapRules.length,
            media: mediaValidCount,
            phoneThemes: isPlain(snapThemes.phoneThemes) ? Object.keys(snapThemes.phoneThemes).length : 0,
            homeLayouts: isPlain(snapThemes.homeLayouts) ? Object.keys(snapThemes.homeLayouts).length : 0,
            deviceState: isPlain(snapThemes.deviceState) ? Object.keys(snapThemes.deviceState).length : 0,
            inventory: isPlain(snapExtras.inventory) ? Object.keys(snapExtras.inventory).length : 0,
            extraApps: isPlain(snapExtras.extraApps) ? Object.keys(snapExtras.extraApps).length : 0,
            contacts: isPlain(snapExtras.appState) ? Object.keys(snapExtras.appState).length : 0,
        };

        const expAt = strictNum(rawMeta.exportedAt);
        const cleanCardKey = sanitizeCardKey(rawMeta.cardKey);
        const meta = {
            exportedAt: (expAt !== null && expAt >= 0) ? expAt : null,
            bookTitle: safeLabel(cleanLine(rawMeta.bookTitle, 120, settings), false),
            nextBookTitle: safeLabel(cleanLine(rawMeta.nextBookTitle, 120, settings), false),
            notes: safeLabel(cleanText(rawMeta.notes, 1000, settings), false),
            cardKey: cleanCardKey ? safeLabel(cleanCardKey, false) : '',
            hasCardTheme: !!(sections.themes && isPlain(snapThemes.cardTheme) && Object.keys(snapThemes.cardTheme).length),
            hasCardOptInApps: !!(sections.themes && isPlain(snapThemes.cardOptInApps) && Object.keys(snapThemes.cardOptInApps).length),
        };

        return {
            ok: true,
            schema: SERIES_SCHEMA,
            meta,
            counts,
            sections,
            conflicts,
            warnings: filterWarnings(warnings, isSpoiler),
            hasExistingData: hasAnyExistingData(cur),
            mediaItems,
            hiddenCounts,
        };
    } catch (_e) {
        return { ok: false, error: 'Series snapshot could not be inspected.' };
    }
}

/* ------------------------------------------------------------------ UID Remapping (Merge) */

function computeUidRemap(srcCast, dstCast, warnings) {
    const uidToId = charUidMap({ cast: dstCast });
    const remap = new Map();
    const seenSrcUids = new Set();
    const claimedTargets = new Set();
    const matchedSrcIds = new Set();
    const allIds = new Set([...Object.keys(srcCast), ...Object.keys(dstCast)]);

    for (const id of Object.keys(srcCast)) {
        if (!isSafeKey(id) || !isPlain(srcCast[id])) continue;
        const c = srcCast[id];
        if (!isCharUid(c.uid) || seenSrcUids.has(c.uid)) continue;
        seenSrcUids.add(c.uid);
        const matchId = uidToId.get(c.uid);
        if (!matchId || !isSafeKey(matchId)) continue;
        matchedSrcIds.add(id);
        claimedTargets.add(matchId);
        if (matchId !== id) remap.set(id, matchId);
    }
    if (!remap.size) return remap;

    // If an unmapped incoming character occupies an ID claimed by a UID-matched
    // incoming character, relocate the unmapped character so the two never merge.
    for (const id of Object.keys(srcCast)) {
        if (!isSafeKey(id) || !isPlain(srcCast[id])) continue;
        if (matchedSrcIds.has(id) || !claimedTargets.has(id)) continue;
        const base = slugAscii(id) || 'char';
        let n = 2;
        let fresh = `${base}${n}`;
        while (allIds.has(fresh) || isBadKey(fresh)) { n++; fresh = `${base}${n}`; }
        allIds.add(fresh);
        remap.set(id, fresh);
        if (warnings) warnings.push(`Renamed colliding incoming character "${id}" to "${fresh}" to avoid overwriting a UID-matched character.`);
    }
    return remap;
}

function rewriteMapKey(obj, oldId, newId, combine = null) {
    if (!isPlain(obj) || !hasOwn(obj, oldId) || oldId === newId || !isSafeKey(newId)) return;
    const val = obj[oldId];
    delete obj[oldId];
    if (!hasOwn(obj, newId)) obj[newId] = val;
    else if (combine) obj[newId] = combine(obj[newId], val);
}

function rewriteBoardsBy(boards, sw) {
    if (!Array.isArray(boards)) return;
    for (const b of boards) {
        if (!isPlain(b) || !Array.isArray(b.threads)) continue;
        for (const th of b.threads) {
            if (!isPlain(th)) continue;
            if (typeof th.by === 'string' && !th.anon) th.by = sw(th.by);
            if (Array.isArray(th.posts)) {
                for (const p of th.posts) {
                    if (isPlain(p) && typeof p.by === 'string' && !p.anon) p.by = sw(p.by);
                }
            }
        }
    }
}

function rewriteAppEntryRefs(ap, sw, swArr, oldId = '', newId = '') {
    if (!isPlain(ap)) return;
    if (Array.isArray(ap.installedOn)) ap.installedOn = swArr(ap.installedOn);
    if (isPlain(ap.levers)) {
        if (Array.isArray(ap.levers.activeIds)) ap.levers.activeIds = swArr(ap.levers.activeIds);
        else if (typeof ap.levers.activeIds === 'string') {
            ap.levers.activeIds = [...new Set(ap.levers.activeIds.split(',').map(x => x.trim()).filter(Boolean).map(sw))].join(', ');
        }
    }
    if (isPlain(ap.data)) {
        for (const rk of ['scores', 'orders', 'bookings', 'logs']) {
            if (!Array.isArray(ap.data[rk])) continue;
            for (const row of ap.data[rk]) {
                if (isPlain(row) && typeof row.by === 'string') row.by = sw(row.by);
            }
        }
        if (Array.isArray(ap.data.entries)) {
            for (const row of ap.data.entries) {
                if (isPlain(row) && typeof row.by === 'string' && !row.anon) row.by = sw(row.by);
            }
        }
        if (isPlain(ap.data.metersByOwner) && oldId && newId) {
            rewriteMapKey(ap.data.metersByOwner, oldId, newId, (keep, drop) => {
                if (!isPlain(keep)) return drop;
                if (!isPlain(drop)) return keep;
                const merged = safeAssign({}, drop, keep);
                const keys = Object.keys(merged);
                if (keys.length <= 40) return merged;
                const trimmed = {};
                for (const k of keys.slice(-40)) trimmed[k] = merged[k];
                return trimmed;
            });
        }
        rewriteBoardsBy(ap.data.boards, sw);
    }
    rewriteBoardsBy(ap.boards, sw);
}

function rewriteExtraAndMechanicsExact(stage, oldId, newId) {
    const sw = x => (x === oldId ? newId : x);
    if (isPlain(stage.phoneOptInApps)) {
        rewriteMapKey(stage.phoneOptInApps, oldId, newId, (keep, drop) => safeAssign({}, drop, keep));
    }
    if (isPlain(stage.extraApps)) {
        rewriteMapKey(stage.extraApps, oldId, newId, (keep, drop) => mergeOwnerExtras(keep, drop, false));
        for (const [oid, ea] of Object.entries(stage.extraApps)) {
            if (!isPlain(ea)) continue;
            if (isPlain(ea.wallet)) {
                for (const lk of ['ledger', 'receipts']) {
                    if (!Array.isArray(ea.wallet[lk])) continue;
                    for (const row of ea.wallet[lk]) {
                        if (isPlain(row) && typeof row.peerId === 'string') row.peerId = sw(row.peerId);
                    }
                }
            }
            if (isPlain(ea.maps) && Array.isArray(ea.maps.shareLocationWith)) {
                ea.maps.shareLocationWith = [...new Set(ea.maps.shareLocationWith.map(sw))].filter(x => x !== oid);
            }
            if (isPlain(ea.voicememos) && Array.isArray(ea.voicememos.items)) {
                for (const vm of ea.voicememos.items) {
                    if (!isPlain(vm)) continue;
                    if (typeof vm.speaker === 'string') vm.speaker = sw(vm.speaker);
                    if (isPlain(vm.onViewed) && typeof vm.onViewed.aboutId === 'string') vm.onViewed.aboutId = sw(vm.onViewed.aboutId);
                }
            }
        }
    }
    if (Array.isArray(stage.burners)) {
        for (const b of stage.burners) {
            if (!isPlain(b)) continue;
            if (typeof b.ownerId === 'string') b.ownerId = sw(b.ownerId);
            if (typeof b.linkedMysteryId === 'string') {
                const lm = sw(b.linkedMysteryId);
                b.linkedMysteryId = lm === b.ownerId ? '' : lm;
            }
            if (Array.isArray(b.knowers)) b.knowers = [...new Set(b.knowers.map(sw))].filter(x => x !== b.ownerId);
        }
    }
    if (Array.isArray(stage.clues)) {
        for (const cl of stage.clues) {
            if (isPlain(cl) && cl.scope !== 'author' && typeof cl.ownerId === 'string') cl.ownerId = sw(cl.ownerId);
        }
    }
}

function fallbackRewriteCharId(m, oldId, newId, { merge = false } = {}) {
    const sw = x => (x === oldId ? newId : x);
    const swArr = arr => (Array.isArray(arr) ? [...new Set(arr.map(sw))] : arr);
    const swPair = s => {
        if (typeof s !== 'string') return s;
        const parts = s.split('+');
        return parts.includes(oldId) ? [...new Set(parts.map(sw))].sort().join('+') : s;
    };
    const oldSlug = slugAscii(oldId);
    const newSlug = slugAscii(newId);
    const swAppScopedId = s => {
        if (typeof s !== 'string' || !oldSlug || !newSlug || oldSlug === newSlug) return s;
        const mm = /^(app|sub)-([a-z0-9]+)-([a-z0-9]+)-(.+)$/.exec(s);
        return (mm && mm[3] === oldSlug) ? `${mm[1]}-${mm[2]}-${newSlug}-${mm[4]}` : s;
    };
    const swEventId = s => {
        if (typeof s !== 'string') return s;
        if (s.startsWith('fired:')) return 'fired:' + swEventId(s.slice(6));
        if (s.startsWith('outreach:')) return 'outreach:' + sw(s.slice(9));
        if (s.startsWith('offlife:')) return 'offlife:' + swPair(s.slice(8));
        if (s.startsWith('batch:')) return 'batch:' + s.slice(6).split('+').map(swEventId).join('+');
        return swAppScopedId(s);
    };
    const swSrcOwner = o => {
        if (isPlain(o) && isPlain(o.source) && typeof o.source.owner === 'string') o.source.owner = sw(o.source.owner);
    };
    const swTrig = t => {
        if (!isPlain(t)) return;
        for (const f of ['a', 'b', 'who', 'char']) if (typeof t[f] === 'string') t[f] = sw(t[f]);
        if (t.type === 'phone') {
            if (typeof t.to === 'string') t.to = sw(t.to);
            if (typeof t.target === 'string') t.target = sw(t.target);
        }
        if (t.type === 'fired' && typeof t.id === 'string') t.id = swEventId(t.id);
        for (const f of ['ids', 'present', 'absent']) if (Array.isArray(t[f])) t[f] = swArr(t[f]);
    };

    if (m.currentPov === oldId) m.currentPov = newId;
    if (Array.isArray(m.blocked)) m.blocked = swArr(m.blocked);
    if (Array.isArray(m.npcPromoteNo)) m.npcPromoteNo = swArr(m.npcPromoteNo);
    if (Array.isArray(m.notDupes)) {
        m.notDupes = [...new Set(m.notDupes.filter(x => typeof x === 'string').map(swPair))].filter(k => k.includes('+'));
    }
    if (isPlain(m.cast)) {
        for (const c of Object.values(m.cast)) {
            if (!isPlain(c)) continue;
            for (const f of ['rel', 'nick', 'num', 'feel']) rewriteMapKey(c[f], oldId, newId);
            rewriteMapKey(c.relHistory, oldId, newId, (keep, drop) => [
                ...(Array.isArray(drop) ? drop : []),
                ...(Array.isArray(keep) ? keep : []),
            ].slice(-30));
            rewriteMapKey(c.knows, oldId, newId, (keep, drop) => [
                ...(Array.isArray(keep) ? keep : []),
                ...(Array.isArray(drop) ? drop : []),
            ].slice(-20));
            if (isPlain(c.knows)) {
                for (const list of Object.values(c.knows)) {
                    if (!Array.isArray(list)) continue;
                    for (const k of list) {
                        if (!isPlain(k)) continue;
                        if (Array.isArray(k.with)) k.with = swArr(k.with);
                        swSrcOwner(k);
                    }
                }
            }
            if (isPlain(c.userSet)) {
                for (const k of Object.keys(c.userSet)) {
                    let nk = k;
                    const mm = /^(rel|num|nick|feel|know):(.+)$/.exec(k);
                    if (mm) nk = `${mm[1]}:${sw(mm[2])}`;
                    else if (k.startsWith('thread:')) nk = 'thread:' + swPair(k.slice(7));
                    if (nk !== k && isSafeKey(nk)) {
                        const v = c.userSet[k];
                        delete c.userSet[k];
                        if (!hasOwn(c.userSet, nk)) c.userSet[nk] = v;
                    }
                }
            }
            if (Array.isArray(c.beliefs)) {
                for (const b of c.beliefs) if (isPlain(b) && typeof b.about === 'string') b.about = sw(b.about);
            }
            if (isPlain(c.secret) && Array.isArray(c.secret.knownBy)) c.secret.knownBy = swArr(c.secret.knownBy);
            if (isPlain(c.mystery)) {
                if (typeof c.mystery.linkedTo === 'string') c.mystery.linkedTo = sw(c.mystery.linkedTo);
                if (c.mystery.leaning === oldId) c.mystery.leaning = newId;
                if (Array.isArray(c.mystery.candidates)) {
                    for (const x of c.mystery.candidates) if (isPlain(x) && typeof x.id === 'string') x.id = sw(x.id);
                }
            }
            if (isPlain(c.outreach) && Array.isArray(c.outreach.picked)) c.outreach.picked = swArr(c.outreach.picked);
            if (c.id === newId) {
                for (const f of ['rel', 'nick', 'num', 'feel', 'knows']) if (isPlain(c[f])) delete c[f][newId];
            }
        }
    }
    if (Array.isArray(m.groups)) {
        for (const g of m.groups) if (isPlain(g) && Array.isArray(g.members)) g.members = swArr(g.members);
    }
    if (Array.isArray(m.networks)) {
        for (const n of m.networks) {
            if (!isPlain(n) || !isPlain(n.groupOut)) continue;
            for (const k of Object.keys(n.groupOut)) n.groupOut[k] = swArr(n.groupOut[k]);
        }
    }
    rewriteMapKey(m.phones, oldId, newId, (pk, pd) => {
        const ka = Array.isArray(pk && pk.apps) ? pk.apps : [];
        const da = Array.isArray(pd && pd.apps) ? pd.apps : [];
        return {
            apps: mergeByKey(ka, da, a => (isPlain(a) ? asStr(a.id).trim() : ''), false).list,
            feeds: {},
            appState: {},
        };
    });
    rewriteMapKey(m.phoneThemes, oldId, newId, (keep, drop) => (isPlain(keep) && isPlain(drop) ? safeAssign({}, drop, keep) : keep));
    rewriteMapKey(m.homeLayouts, oldId, newId);
    rewriteMapKey(m.deviceState, oldId, newId, (keep, drop) => {
        if (!isPlain(keep) || !isPlain(drop)) return keep;
        const out = safeAssign({}, drop, keep);
        if (Array.isArray(keep.blocked) || Array.isArray(drop.blocked)) {
            out.blocked = [...new Set([...(Array.isArray(keep.blocked) ? keep.blocked : []), ...(Array.isArray(drop.blocked) ? drop.blocked : [])])];
        }
        return out;
    });
    if (isPlain(m.deviceState)) {
        for (const [oid, ds] of Object.entries(m.deviceState)) {
            if (isPlain(ds) && Array.isArray(ds.blocked)) ds.blocked = swArr(ds.blocked).filter(x => x && x !== oid).slice(0, 200);
        }
    }
    rewriteMapKey(m.minds, oldId, newId, (a, b) => ({
        facts: mergeByKey(isPlain(a) ? a.facts : [], isPlain(b) && Array.isArray(b.facts) ? b.facts : [], f => (isPlain(f) ? asStr(f.text) : ''), false).list.slice(-40),
    }));
    rewriteMapKey(m.inventory, oldId, newId, (a, b) => [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]);
    if (Array.isArray(m.threads)) {
        for (const t of m.threads) {
            if (!isPlain(t)) continue;
            const parties = swArr(threadParties(t));
            t.parties = parties;
            t.a = parties[0] || '';
            t.b = parties[1] || '';
            if (Array.isArray(t.knowers)) t.knowers = swArr(t.knowers);
            swSrcOwner(t);
        }
        if (merge) m.threads = m.threads.filter(t => isPlain(t) && threadParties(t).length >= 2);
    }
    if (Array.isArray(m.flags)) m.flags = [...new Set(m.flags.map(swEventId))];
    if (Array.isArray(m.events)) {
        for (const ev of m.events) {
            if (!isPlain(ev)) continue;
            if (typeof ev.id === 'string') ev.id = swEventId(ev.id);
            if (typeof ev.outreachFrom === 'string') ev.outreachFrom = sw(ev.outreachFrom);
            for (const f of ['targets', 'knowIds', 'excludeKnowers']) if (Array.isArray(ev[f])) ev[f] = swArr(ev[f]);
            if (isPlain(ev.conditions)) {
                for (const f of ['present', 'absent', 'chars']) if (Array.isArray(ev.conditions[f])) ev.conditions[f] = swArr(ev.conditions[f]);
            }
            if (Array.isArray(ev.triggers)) ev.triggers.forEach(swTrig);
            swSrcOwner(ev);
        }
    }
    if (Array.isArray(m.rules)) {
        for (const r of m.rules) {
            if (!isPlain(r)) continue;
            if (isPlain(r.scope) && r.scope.kind === 'profile' && typeof r.scope.id === 'string') r.scope.id = sw(r.scope.id);
            if (isPlain(r.when)) {
                for (const f of ['present', 'absent']) if (Array.isArray(r.when[f])) r.when[f] = swArr(r.when[f]);
            }
            if (isPlain(r.then)) {
                for (const f of ['from', 'sender', 'to']) if (typeof r.then[f] === 'string') r.then[f] = sw(r.then[f]);
                for (const f of ['whoIds', 'toIds', 'never', 'to', 'sendTo']) if (Array.isArray(r.then[f])) r.then[f] = swArr(r.then[f]);
                if (typeof r.then.eventId === 'string') r.then.eventId = swEventId(r.then.eventId);
            }
            if (Array.isArray(r.triggers)) r.triggers.forEach(swTrig);
            swSrcOwner(r);
        }
    }
    if (Array.isArray(m.appCadence)) {
        for (const cd of m.appCadence) {
            if (!isPlain(cd)) continue;
            if (typeof cd.who === 'string' && cd.who !== 'ai') cd.who = sw(cd.who);
            if (typeof cd.target === 'string') cd.target = sw(cd.target);
            if (typeof cd.owner === 'string') cd.owner = sw(cd.owner);
            if (typeof cd.id === 'string' && cd.id.startsWith('sub-')) cd.id = swAppScopedId(cd.id);
            if (Array.isArray(cd.triggers)) cd.triggers.forEach(swTrig);
            swSrcOwner(cd);
        }
    }
    if (Array.isArray(m.quests)) {
        for (const q of m.quests) {
            if (!isPlain(q)) continue;
            for (const f of ['targets', 'revealTo', 'linkedMysteries']) if (Array.isArray(q[f])) q[f] = swArr(q[f]);
            if (Array.isArray(q.linkedEvents)) q.linkedEvents = [...new Set(q.linkedEvents.map(swEventId))];
            if (typeof q.pov === 'string') q.pov = sw(q.pov);
            if (Array.isArray(q.clues)) {
                for (const cl of q.clues) {
                    if (!isPlain(cl)) continue;
                    if (typeof cl.pinnedBy === 'string') cl.pinnedBy = sw(cl.pinnedBy);
                    if (Array.isArray(cl.knowers)) cl.knowers = swArr(cl.knowers);
                }
            }
            if (Array.isArray(q.stages)) {
                for (const st of q.stages) {
                    if (!isPlain(st)) continue;
                    if (Array.isArray(st.targets)) st.targets = swArr(st.targets);
                    if (typeof st.pov === 'string') st.pov = sw(st.pov);
                    if (typeof st.linkedEventId === 'string') st.linkedEventId = swEventId(st.linkedEventId);
                    if (Array.isArray(st.triggers)) st.triggers.forEach(swTrig);
                }
            }
        }
    }
    if (isPlain(m.loreMap)) {
        for (const v of Object.values(m.loreMap)) {
            if (!isPlain(v)) continue;
            if (typeof v.charId === 'string') v.charId = sw(v.charId);
            if (Array.isArray(v.knowers)) v.knowers = swArr(v.knowers);
            if (Array.isArray(v.prevKnowers)) v.prevKnowers = swArr(v.prevKnowers);
            if (v.ref === 'char:' + oldId) v.ref = 'char:' + newId;
            swSrcOwner(v);
        }
    }
    if (Array.isArray(m.memoryLog)) {
        for (const x of m.memoryLog) if (isPlain(x) && typeof x.who === 'string') x.who = sw(x.who);
    }
    if (isPlain(m.appProfiles)) {
        for (const ap of Object.values(m.appProfiles)) rewriteAppEntryRefs(ap, sw, swArr, oldId, newId);
    }
    if (isPlain(m.appState) || Array.isArray(m.hotlines)) {
        rewriteInteractionsCharId(m, oldId, newId);
    }
}

function rewriteByCharMaps(d, oldId, newId) {
    const sw = x => (x === oldId ? newId : x);
    const swArr = arr => (Array.isArray(arr) ? [...new Set(arr.map(sw))] : arr);
    if (isPlain(d.relationships) && isPlain(d.relationships.byChar)) {
        const bc = d.relationships.byChar;
        rewriteMapKey(bc, oldId, newId, (keep, drop) => {
            if (!isPlain(keep)) return drop;
            if (!isPlain(drop)) return keep;
            const out = safeShallowCopy(keep);
            for (const f of REL_CHAR_FIELDS) {
                if (isPlain(drop[f])) out[f] = mergePlainMap(out[f], drop[f], false).map;
            }
            return out;
        });
        for (const [cid, sl] of Object.entries(bc)) {
            if (!isPlain(sl)) continue;
            for (const f of REL_CHAR_ID_FIELDS) {
                if (!isPlain(sl[f])) continue;
                rewriteMapKey(sl[f], oldId, newId, f === 'relHistory'
                    ? (keep, drop) => [...(Array.isArray(drop) ? drop : []), ...(Array.isArray(keep) ? keep : [])].slice(-30)
                    : null);
                if (cid === newId && f !== 'relHistory') delete sl[f][newId];
            }
        }
    }
    if (isPlain(d.knowledge) && isPlain(d.knowledge.byChar)) {
        const bc = d.knowledge.byChar;
        rewriteMapKey(bc, oldId, newId, (keep, drop) => {
            if (!isPlain(keep)) return drop;
            if (!isPlain(drop)) return keep;
            const out = safeShallowCopy(keep);
            if (isPlain(drop.knows)) {
                const kn = safeShallowCopy(out.knows);
                for (const [ab, rows] of Object.entries(drop.knows)) {
                    if (!isSafeKey(ab) || !Array.isArray(rows)) continue;
                    kn[ab] = mergeByKey(kn[ab], rows, x => (typeof x === 'string' ? x : (isPlain(x) ? asStr(x.text) : '')), false).list;
                }
                out.knows = kn;
            }
            if (Array.isArray(drop.beliefs)) {
                out.beliefs = mergeByKey(out.beliefs, drop.beliefs, x => (typeof x === 'string' ? x : (isPlain(x) ? asStr(x.text) : '')), false).list;
            }
            return out;
        });
        for (const [cid, sl] of Object.entries(bc)) {
            if (!isPlain(sl)) continue;
            if (isPlain(sl.knows)) {
                rewriteMapKey(sl.knows, oldId, newId, (keep, drop) => [
                    ...(Array.isArray(keep) ? keep : []),
                    ...(Array.isArray(drop) ? drop : []),
                ].slice(-20));
                for (const list of Object.values(sl.knows)) {
                    if (!Array.isArray(list)) continue;
                    for (const k of list) {
                        if (isPlain(k) && Array.isArray(k.with)) k.with = swArr(k.with);
                    }
                }
                if (cid === newId) delete sl.knows[newId];
            }
            if (Array.isArray(sl.beliefs)) {
                for (const b of sl.beliefs) if (isPlain(b) && typeof b.about === 'string') b.about = sw(b.about);
            }
        }
    }
}

function buildRewriteStage(d) {
    const stage = { cast: {} };
    const extraAppKeys = new Map();
    const guardPlain = (obj, fields) => {
        for (const f of fields) if (hasOwn(obj, f) && !isPlain(obj[f])) delete obj[f];
    };
    const guardArr = (obj, fields) => {
        for (const f of fields) if (hasOwn(obj, f) && !Array.isArray(obj[f])) delete obj[f];
    };
    if (isPlain(d.cast)) {
        if (isPlain(d.cast.cast)) {
            for (const [id, c] of Object.entries(d.cast.cast)) {
                if (!isSafeKey(id) || !isPlain(c)) continue;
                guardPlain(c, [...REL_CHAR_FIELDS, 'knows', 'secret', 'mystery', 'outreach', 'userSet', 'networks']);
                if (isPlain(c.knows)) {
                    for (const k of Object.keys(c.knows)) if (!Array.isArray(c.knows[k])) delete c.knows[k];
                }
                if (isPlain(c.relHistory)) {
                    for (const k of Object.keys(c.relHistory)) if (!Array.isArray(c.relHistory[k])) delete c.relHistory[k];
                }
                c.id = id;
                stage.cast[id] = c;
            }
        }
        if (Array.isArray(d.cast.groups)) stage.groups = d.cast.groups.filter(isPlain);
        if (Array.isArray(d.cast.networks)) {
            stage.networks = d.cast.networks.filter(isPlain);
            for (const n of stage.networks) guardPlain(n, ['groupOut']);
        }
        if (Array.isArray(d.cast.blocked)) stage.blocked = d.cast.blocked.filter(x => typeof x === 'string');
        if (Array.isArray(d.cast.notDupes)) stage.notDupes = d.cast.notDupes.filter(x => typeof x === 'string');
        if (Array.isArray(d.cast.npcPromoteNo)) stage.npcPromoteNo = d.cast.npcPromoteNo.filter(x => typeof x === 'string');
        if (typeof d.cast.currentPov === 'string') stage.currentPov = d.cast.currentPov;
    }
    if (isPlain(d.themes)) {
        if (isPlain(d.themes.phoneThemes)) stage.phoneThemes = d.themes.phoneThemes;
        if (isPlain(d.themes.homeLayouts)) stage.homeLayouts = d.themes.homeLayouts;
        if (isPlain(d.themes.deviceState)) stage.deviceState = d.themes.deviceState;
        if (isPlain(d.themes.phoneOptInApps)) stage.phoneOptInApps = d.themes.phoneOptInApps;
    }
    if (isPlain(d.relationships)) {
        if (Array.isArray(d.relationships.threads)) stage.threads = d.relationships.threads.filter(isPlain);
        if (Array.isArray(d.relationships.flags)) stage.flags = d.relationships.flags.filter(x => typeof x === 'string');
    }
    if (isPlain(d.knowledge)) {
        if (isPlain(d.knowledge.minds)) {
            stage.minds = {};
            for (const [id, mv] of Object.entries(d.knowledge.minds)) {
                if (!isSafeKey(id) || !isPlain(mv)) continue;
                stage.minds[id] = { facts: Array.isArray(mv.facts) ? mv.facts.filter(isPlain) : [] };
            }
        }
        if (Array.isArray(d.knowledge.memoryLog)) stage.memoryLog = d.knowledge.memoryLog.filter(x => x !== null && x !== undefined);
        if (isPlain(d.knowledge.loreMap)) stage.loreMap = d.knowledge.loreMap;
    }
    if (isPlain(d.arcs)) {
        if (Array.isArray(d.arcs.quests)) {
            stage.quests = d.arcs.quests.filter(isPlain);
            for (const q of stage.quests) {
                guardArr(q, ['clues', 'stages', 'targets', 'revealTo', 'linkedMysteries', 'linkedEvents']);
                if (Array.isArray(q.stages)) {
                    for (const st of q.stages) if (isPlain(st)) guardArr(st, ['triggers', 'targets']);
                }
            }
        }
        if (Array.isArray(d.arcs.clues)) stage.clues = d.arcs.clues.filter(isPlain);
        if (Array.isArray(d.arcs.hotlines)) stage.hotlines = d.arcs.hotlines.filter(isPlain);
        if (Array.isArray(d.arcs.burners)) stage.burners = d.arcs.burners.filter(isPlain);
    }
    if (isPlain(d.apps)) {
        if (isPlain(d.apps.appProfiles)) {
            stage.appProfiles = d.apps.appProfiles;
            for (const ap of Object.values(stage.appProfiles)) {
                if (isPlain(ap)) guardPlain(ap, ['levers', 'data']);
            }
        }
        if (isPlain(d.apps.phoneApps)) {
            stage.phones = {};
            for (const [cid, list] of Object.entries(d.apps.phoneApps)) {
                if (!isSafeKey(cid) || !Array.isArray(list)) continue;
                stage.phones[cid] = { apps: list.filter(isPlain), feeds: {}, appState: {} };
            }
        }
        if (Array.isArray(d.apps.appCadence)) {
            stage.appCadence = d.apps.appCadence.filter(isPlain);
            for (const cd of stage.appCadence) guardArr(cd, ['triggers']);
        }
        if (Array.isArray(d.apps.events)) {
            stage.events = d.apps.events.filter(isPlain);
            for (const ev of stage.events) { guardPlain(ev, ['conditions']); guardArr(ev, ['triggers']); }
        }
        if (Array.isArray(d.apps.rules)) {
            stage.rules = d.apps.rules.filter(isPlain);
            for (const r of stage.rules) { guardPlain(r, ['scope', 'when', 'then']); guardArr(r, ['triggers']); }
        }
    }
    if (isPlain(d.extras)) {
        if (isPlain(d.extras.inventory)) stage.inventory = d.extras.inventory;
        if (isPlain(d.extras.extraApps)) {
            stage.extraApps = d.extras.extraApps;
            for (const [cid, ea] of Object.entries(stage.extraApps)) {
                if (isSafeKey(cid) && isPlain(ea)) extraAppKeys.set(cid, new Set(Object.keys(ea)));
            }
        }
        if (isPlain(d.extras.appState)) stage.appState = d.extras.appState;
    }
    return { stage, extraAppKeys };
}

function applyOneCharRewrite(stage, d, oldId, newId, { merge = false, rewriteHook = null, extraAppKeys = null } = {}) {
    if (!oldId || !newId || oldId === newId) return;
    const sw = x => (x === oldId ? newId : x);
    const swArr = arr => (Array.isArray(arr) ? [...new Set(arr.map(sw))] : arr);

    if (hasOwn(stage.cast, oldId)) {
        const moving = stage.cast[oldId];
        delete stage.cast[oldId];
        if (!hasOwn(stage.cast, newId)) {
            if (isPlain(moving)) moving.id = newId;
            stage.cast[newId] = moving;
        }
    }

    if (typeof rewriteHook === 'function') {
        rewriteHook(stage, oldId, newId, { merge });
        if (isPlain(stage.appProfiles)) {
            for (const ap of Object.values(stage.appProfiles)) rewriteAppEntryRefs(ap, sw, swArr, oldId, newId);
        }
    } else {
        fallbackRewriteCharId(stage, oldId, newId, { merge });
    }

    const slugExact = safeOwnerId(oldId) === oldId && safeOwnerId(newId) === newId;
    if (slugExact) {
        if (isPlain(stage.extraApps) || isPlain(stage.phoneOptInApps)) {
            rewriteExtraAppsCharId(stage, oldId, newId);
        }
        if (Array.isArray(stage.burners) || Array.isArray(stage.clues)) {
            rewriteMechanicsCharId(stage, oldId, newId);
        }
    } else {
        rewriteExtraAndMechanicsExact(stage, oldId, newId);
    }

    if (extraAppKeys && extraAppKeys.has(oldId)) {
        const keys = extraAppKeys.get(oldId);
        extraAppKeys.delete(oldId);
        const destKey = (isPlain(stage.extraApps) && !hasOwn(stage.extraApps, newId) && safeOwnerId(newId) && hasOwn(stage.extraApps, safeOwnerId(newId)))
            ? safeOwnerId(newId)
            : newId;
        const prev = extraAppKeys.get(destKey);
        if (prev) for (const k of keys) prev.add(k);
        else extraAppKeys.set(destKey, new Set(keys));
    }

    if (isPlain(stage.phones)) {
        for (const ph of Object.values(stage.phones)) {
            if (!isPlain(ph) || !Array.isArray(ph.apps)) continue;
            for (const ap of ph.apps) rewriteAppEntryRefs(ap, sw, swArr, oldId, newId);
        }
    }
    if (isPlain(d.world) && Array.isArray(d.world.forumBoards)) {
        rewriteBoardsBy(d.world.forumBoards, sw);
    }
    rewriteByCharMaps(d, oldId, newId);
    if (isPlain(d.cast)) {
        for (const mf of ['renamedIds', 'mergedIds']) {
            if (!isPlain(d.cast[mf])) continue;
            for (const k of Object.keys(d.cast[mf])) {
                if (d.cast[mf][k] === oldId) d.cast[mf][k] = newId;
                if (d.cast[mf][k] === k) delete d.cast[mf][k];
            }
        }
    }
    if (isPlain(d.media) && Array.isArray(d.media.items)) {
        for (const it of d.media.items) {
            if (!isPlain(it)) continue;
            if (typeof it.owner === 'string' && it.owner === oldId) it.owner = newId;
            if (Array.isArray(it.subjects)) it.subjects = swArr(it.subjects);
            if (Array.isArray(it.never)) it.never = swArr(it.never);
        }
    }
}

function remapSnapshotCharIds(d, idRemap, dstCast, { rewriteCharId = null } = {}) {
    if (!idRemap || !idRemap.size) return;
    const reserved = new Set();
    const addKey = k => {
        if (typeof k !== 'string' || !k) return;
        reserved.add(k);
        const sl = safeOwnerId(k);
        if (sl) reserved.add(sl);
    };
    const addMapKeys = obj => { if (isPlain(obj)) for (const k of Object.keys(obj)) addKey(k); };
    addMapKeys(dstCast);
    for (const [a, b] of idRemap) { addKey(a); addKey(b); }
    if (isPlain(d.cast)) addMapKeys(d.cast.cast);
    if (isPlain(d.themes)) {
        addMapKeys(d.themes.phoneThemes);
        addMapKeys(d.themes.homeLayouts);
        addMapKeys(d.themes.deviceState);
        addMapKeys(d.themes.phoneOptInApps);
    }
    if (isPlain(d.relationships)) addMapKeys(d.relationships.byChar);
    if (isPlain(d.knowledge)) { addMapKeys(d.knowledge.byChar); addMapKeys(d.knowledge.minds); }
    if (isPlain(d.apps)) addMapKeys(d.apps.phoneApps);
    if (isPlain(d.extras)) { addMapKeys(d.extras.inventory); addMapKeys(d.extras.extraApps); addMapKeys(d.extras.appState); }

    const tmpByOld = new Map();
    let seq = 0;
    for (const oldId of idRemap.keys()) {
        let tmp = `phxtmp${seq++}`;
        while (reserved.has(tmp) || isBadKey(tmp)) tmp = `phxtmp${seq++}`;
        reserved.add(tmp);
        tmpByOld.set(oldId, tmp);
    }

    const { stage, extraAppKeys } = buildRewriteStage(d);
    for (const [oldId, tmpId] of tmpByOld) {
        applyOneCharRewrite(stage, d, oldId, tmpId, { merge: false, rewriteHook: rewriteCharId, extraAppKeys });
    }
    for (const [oldId, newId] of idRemap) {
        const tmpId = tmpByOld.get(oldId);
        const isMerge = hasOwn(stage.cast, newId);
        applyOneCharRewrite(stage, d, tmpId, newId, { merge: isMerge, rewriteHook: rewriteCharId, extraAppKeys });
    }

    if (isPlain(d.cast)) {
        if (isPlain(d.cast.cast)) d.cast.cast = stage.cast;
        if (hasOwn(stage, 'groups')) d.cast.groups = stage.groups;
        if (hasOwn(stage, 'networks')) d.cast.networks = stage.networks;
        if (hasOwn(stage, 'blocked')) d.cast.blocked = stage.blocked;
        if (hasOwn(stage, 'notDupes')) d.cast.notDupes = stage.notDupes;
        if (hasOwn(stage, 'npcPromoteNo')) d.cast.npcPromoteNo = stage.npcPromoteNo;
        if (hasOwn(stage, 'currentPov')) d.cast.currentPov = stage.currentPov;
    }
    if (isPlain(d.themes)) {
        if (hasOwn(stage, 'phoneThemes')) d.themes.phoneThemes = stage.phoneThemes;
        if (hasOwn(stage, 'homeLayouts')) d.themes.homeLayouts = stage.homeLayouts;
        if (hasOwn(stage, 'deviceState')) d.themes.deviceState = stage.deviceState;
        if (hasOwn(stage, 'phoneOptInApps')) d.themes.phoneOptInApps = stage.phoneOptInApps;
    }
    if (isPlain(d.relationships)) {
        if (hasOwn(stage, 'threads')) d.relationships.threads = stage.threads;
        if (hasOwn(stage, 'flags')) d.relationships.flags = stage.flags;
    }
    if (isPlain(d.knowledge)) {
        if (hasOwn(stage, 'minds')) d.knowledge.minds = stage.minds;
        if (hasOwn(stage, 'memoryLog')) d.knowledge.memoryLog = stage.memoryLog;
        if (hasOwn(stage, 'loreMap')) d.knowledge.loreMap = stage.loreMap;
    }
    if (isPlain(d.arcs)) {
        if (hasOwn(stage, 'quests')) d.arcs.quests = stage.quests;
        if (hasOwn(stage, 'clues')) d.arcs.clues = stage.clues;
        if (hasOwn(stage, 'hotlines')) d.arcs.hotlines = stage.hotlines;
        if (hasOwn(stage, 'burners')) d.arcs.burners = stage.burners;
    }
    if (isPlain(d.apps)) {
        if (hasOwn(stage, 'appProfiles')) d.apps.appProfiles = stage.appProfiles;
        if (hasOwn(stage, 'phones')) {
            const pa = {};
            for (const [cid, ph] of Object.entries(stage.phones)) {
                if (isSafeKey(cid) && isPlain(ph) && Array.isArray(ph.apps)) pa[cid] = ph.apps;
            }
            d.apps.phoneApps = pa;
        }
        if (hasOwn(stage, 'appCadence')) d.apps.appCadence = stage.appCadence;
        if (hasOwn(stage, 'events')) d.apps.events = stage.events;
        if (hasOwn(stage, 'rules')) d.apps.rules = stage.rules;
    }
    if (isPlain(d.extras)) {
        if (hasOwn(stage, 'inventory')) d.extras.inventory = stage.inventory;
        if (hasOwn(stage, 'extraApps')) {
            const pruned = {};
            for (const [cid, ea] of Object.entries(stage.extraApps)) {
                if (!isSafeKey(cid) || !isPlain(ea)) continue;
                const allowed = extraAppKeys.get(cid);
                if (!allowed) { pruned[cid] = ea; continue; }
                const sub = {};
                for (const k of allowed) {
                    if (isSafeKey(k) && hasOwn(ea, k)) sub[k] = ea[k];
                }
                pruned[cid] = sub;
            }
            d.extras.extraApps = pruned;
        }
        if (hasOwn(stage, 'appState')) d.extras.appState = stage.appState;
    }
}

/* ------------------------------------------------------------------ Apply Helpers */

function resetEphemeralState(target) {
    target.blocks = {};
    target.memCursor = 0;
    target.turn = 0;
    target.backlog = {};
    target.queue = [];
    target.pending = [];
    target.publicFeeds = {};
    target.sharedSeq = {};
    target.sharedSeen = {};
    target.eventLog = [];
    target.outreachLog = [];
    target.ruleLog = [];
    target.loreInbox = [];
    target.memoryInbox = [];
    target.narratorNotes = [];
    target.conflicts = [];
    target.photoSuggestions = [];
    target.photoCallbacks = emptyPhotoCallbacks();
    target.snoopLog = [];
    target.alerts = [];
    target.socialStories = [];
    target.hiddenChats = {};
    target.deferred = [];
    target.suggestions = [];
    target.appActivity = [];
    target.appHistory = {};
    target.appBlueprintDraft = null;
    target.appIdeas = [];
    target.appSchedule = [];
    target.acts = [];
    target.images = {};
    target.imageSlots = [];
    target.photoState = {};
    target.scene = { pins: [], excludes: [] };
    for (const k of [
        'watcher', 'groupBeat', 'feedsDoneDay', 'sharedFeedsDone', 'feedLast',
        'usage', 'callLog', 'promptLog', 'activityLog', 'imageLog',
        'trigPrev', 'sceneSeen', 'npcSeen', 'npcUsed', 'lastOffscreenShown', 'newChatPrompted',
    ]) {
        delete target[k];
    }
    if (isPlain(target.phones)) {
        for (const ph of Object.values(target.phones)) {
            if (!isPlain(ph)) continue;
            ph.feeds = {};
            ph.seen = {};
            ph.seenSeq = {};
            ph.feedSeq = {};
            ph.appState = {};
            delete ph.seenV;
            delete ph.lastScreen;
        }
    }
}

function mergeByKey(existing, incoming, keyFn, overwrite) {
    const out = Array.isArray(existing) ? existing.slice() : [];
    const safeKeyOf = item => {
        if (item === null || item === undefined) return '';
        const k = keyFn(item);
        return typeof k === 'string' ? k : '';
    };
    const idxByKey = new Map();
    for (let i = 0; i < out.length; i++) {
        const k = safeKeyOf(out[i]);
        if (k && !idxByKey.has(k)) idxByKey.set(k, i);
    }
    let added = 0;
    let skipped = 0;
    for (const item of (Array.isArray(incoming) ? incoming : [])) {
        if (item === null || item === undefined) continue;
        const k = safeKeyOf(item);
        if (k && idxByKey.has(k)) {
            if (overwrite) { out[idxByKey.get(k)] = item; added++; }
            else skipped++;
        } else {
            if (k) idxByKey.set(k, out.length);
            out.push(item);
            added++;
        }
    }
    return { list: out, added, skipped };
}

function findOwnerMapKey(map, cid, hasNormalizer) {
    if (hasOwn(map, cid) || !hasNormalizer) return cid;
    const sl = safeOwnerId(cid);
    if (!sl) return cid;
    if (hasOwn(map, sl)) return sl;
    for (const k of Object.keys(map)) {
        if (safeOwnerId(k) === sl) return k;
    }
    return cid;
}

function mergePlainMap(existing, incoming, overwrite) {
    const out = safeShallowCopy(existing);
    let added = 0;
    let skipped = 0;
    if (!isPlain(incoming)) return { map: out, added, skipped };
    for (const k of Object.keys(incoming)) {
        if (!isSafeKey(k)) continue;
        if (hasOwn(out, k) && !overwrite) { skipped++; continue; }
        out[k] = incoming[k];
        added++;
    }
    return { map: out, added, skipped };
}

const plainIdKey = x => (isPlain(x) ? asStr(x.id).trim() : '');
const mergeStrList = (a, b) => [
    ...new Set([
        ...(Array.isArray(a) ? a : []),
        ...(Array.isArray(b) ? b : []),
    ].filter(x => typeof x === 'string' && x.trim())),
];

function mergeExtraShared(existing, incoming, overwrite) {
    const out = isPlain(existing) ? safeShallowCopy(existing) : emptyExtraShared();
    if (!isPlain(incoming)) return out;
    const curImg = typeof out.mapImage === 'string' ? out.mapImage.trim() : '';
    const inImg = typeof incoming.mapImage === 'string' ? incoming.mapImage.trim() : '';
    if (inImg && (!curImg || overwrite)) out.mapImage = inImg;
    else if (!hasOwn(out, 'mapImage')) out.mapImage = '';
    for (const k of EXTRA_SHARED_ARRAY_KEYS) {
        const curArr = Array.isArray(out[k]) ? out[k] : [];
        const inArr = Array.isArray(incoming[k]) ? incoming[k].filter(isPlain) : [];
        out[k] = mergeByKey(curArr, inArr, plainIdKey, overwrite).list;
    }
    return out;
}

function mergeOwnerExtras(existing, incoming, overwrite) {
    const out = safeShallowCopy(existing);
    if (!isPlain(incoming)) return out;
    if (isPlain(incoming.wallet)) {
        if (!isPlain(out.wallet)) {
            out.wallet = incoming.wallet;
        } else {
            const cw = safeShallowCopy(out.wallet);
            const iw = incoming.wallet;
            const curEmpty = (strictNum(cw.balance) ?? 0) === 0
                && (!cw.currency || cw.currency === '$')
                && cw.allowNegative !== true
                && ['accounts', 'ledger', 'passes', 'receipts'].every(k => !Array.isArray(cw[k]) || cw[k].length === 0);
            if (hasOwn(iw, 'balance') && (overwrite || curEmpty || !hasOwn(cw, 'balance'))) cw.balance = iw.balance;
            if (hasOwn(iw, 'currency') && typeof iw.currency === 'string' && iw.currency.trim() && (overwrite || !cw.currency || (cw.currency === '$' && curEmpty))) {
                cw.currency = iw.currency;
            }
            if (hasOwn(iw, 'allowNegative') && typeof iw.allowNegative === 'boolean' && (overwrite || curEmpty || !hasOwn(cw, 'allowNegative'))) {
                cw.allowNegative = iw.allowNegative;
            }
            for (const k of ['accounts', 'ledger', 'passes', 'receipts']) {
                if (Array.isArray(iw[k])) cw[k] = mergeByKey(cw[k], iw[k].filter(isPlain), plainIdKey, overwrite).list;
            }
            out.wallet = cw;
        }
    }
    if (isPlain(incoming.maps)) {
        if (!isPlain(out.maps)) {
            out.maps = incoming.maps;
        } else {
            const cm = safeShallowCopy(out.maps);
            const im = incoming.maps;
            const curImg = typeof cm.mapImage === 'string' ? cm.mapImage.trim() : '';
            const inImg = typeof im.mapImage === 'string' ? im.mapImage.trim() : '';
            if (inImg && (!curImg || overwrite)) cm.mapImage = inImg;
            if (hasOwn(im, 'shareMode') && typeof im.shareMode === 'string' && im.shareMode && (overwrite || !cm.shareMode || cm.shareMode === 'off')) {
                cm.shareMode = im.shareMode;
            }
            for (const k of ['pins', 'places']) {
                if (Array.isArray(im[k])) cm[k] = mergeByKey(cm[k], im[k].filter(isPlain), plainIdKey, overwrite).list;
            }
            for (const k of ['favorites', 'shareLocationWith']) {
                if (Array.isArray(im[k])) cm[k] = mergeStrList(cm[k], im[k]);
            }
            out.maps = cm;
        }
    }
    if (isPlain(incoming.voicememos)) {
        if (!isPlain(out.voicememos)) {
            out.voicememos = incoming.voicememos;
        } else {
            const cv = safeShallowCopy(out.voicememos);
            const iv = incoming.voicememos;
            if (Array.isArray(iv.items)) cv.items = mergeByKey(cv.items, iv.items.filter(isPlain), plainIdKey, overwrite).list;
            out.voicememos = cv;
        }
    }
    if (isPlain(incoming.music)) {
        if (!isPlain(out.music)) {
            out.music = incoming.music;
        } else {
            const cmu = safeShallowCopy(out.music);
            const imu = incoming.music;
            for (const k of ['tracks', 'playlists', 'episodes']) {
                if (Array.isArray(imu[k])) cmu[k] = mergeByKey(cmu[k], imu[k].filter(isPlain), plainIdKey, overwrite).list;
            }
            if (Array.isArray(imu.liked)) cmu.liked = mergeStrList(cmu.liked, imu.liked);
            out.music = cmu;
        }
    }
    if (isPlain(incoming.clock)) {
        if (!isPlain(out.clock)) {
            out.clock = incoming.clock;
        } else {
            const cc = safeShallowCopy(out.clock);
            const ic = incoming.clock;
            for (const k of ['alarms', 'zones', 'countdowns']) {
                if (Array.isArray(ic[k])) cc[k] = mergeByKey(cc[k], ic[k].filter(isPlain), plainIdKey, overwrite).list;
            }
            out.clock = cc;
        }
    }
    for (const k of Object.keys(incoming)) {
        if (!isSafeKey(k) || k === 'wallet' || k === 'maps' || k === 'voicememos' || k === 'music' || k === 'clock') continue;
        if (!hasOwn(out, k) || overwrite) out[k] = incoming[k];
    }
    return out;
}

function precleanLimitsPatch(raw) {
    const out = {};
    if (!isPlain(raw)) return out;
    for (const k of Object.keys(raw)) {
        if (!isSafeKey(k)) continue;
        const v = raw[k];
        if (k === 'requireUserGesture') {
            if (v !== null && v !== undefined) out[k] = !!v;
        } else if (k === 'allowedFlags') {
            if (Array.isArray(v)) out[k] = v.filter(x => typeof x === 'string' && !isBadKey(x));
        } else {
            const n = strictNum(v);
            if (n !== null) out[k] = n;
        }
    }
    return out;
}

function hardenImportedApp(app, {
    appId = '',
    isPhoneApp = false,
    trustPermissions = false,
    offCaps = DEFAULT_OFF_CAPS,
    sanitizeAppLimits = null,
    keepAppRuntime = true,
    origin = '',
    resolver = null,
    settings = null,
    warnings = null,
} = {}) {
    if (!isPlain(app)) return null;
    const effId = appId || asStr(app.id).trim();
    if (!isValidAppId(effId)) {
        if (warnings) warnings.push('Skipped imported app with invalid ID.');
        return null;
    }
    if (appId) {
        if (hasOwn(app, 'id') && app.id !== appId) app.id = appId;
    } else {
        app.id = effId;
    }

    for (const sec of APP_CODE_SECTIONS) {
        if (!hasOwn(app, sec) || app[sec] === undefined) continue;
        if (app[sec] === null) { delete app[sec]; continue; }
        if (typeof app[sec] !== 'string') {
            if (warnings) warnings.push(`Skipped app "${effId}": "${sec}" must be a string.`);
            return null;
        }
        if (app[sec].length > MAX_SECTION_CHARS) {
            if (warnings) warnings.push(`Skipped app "${effId}": "${sec}" exceeds the ${MAX_SECTION_CHARS}-character limit.`);
            return null;
        }
    }
    const html = typeof app.html === 'string' ? app.html : '';
    const css = typeof app.css === 'string' ? app.css : '';
    const js = typeof app.js === 'string' ? app.js : '';
    if (html || css || js) {
        const validation = validateAppCode({ html, css, js });
        if (validation && Array.isArray(validation.breakouts) && validation.breakouts.length > 0) {
            if (warnings) warnings.push(`Skipped app "${effId}": contains a forbidden </script> or </style> breakout.`);
            return null;
        }
    }

    stripAppPassphrases(app);
    if (!keepAppRuntime) stripKitRuntimeRows(app);
    sanitizeAppVisuals(app, app, { origin, resolver, settings, warnings, label: effId });

    const isCustom = isPhoneApp
        || app.source === 'custom'
        || effId.startsWith('x-')
        || (typeof app.kit === 'string' && app.kit.trim().length > 0)
        || !!(html.trim() || css.trim() || js.trim());

    if (isPlain(app.permissions)) {
        const perms = trustPermissions
            ? sanitizePermissions(app.permissions, { allowAllow: true })
            : sanitizePermissions(app.permissions, { allowAllow: false, offCaps });
        app.permissions = safeShallowCopy(perms);
    } else if (hasOwn(app, 'permissions')) {
        delete app.permissions;
    }

    if (!trustPermissions && isCustom) {
        app.imported = true;
    }

    const hadPlainLimits = isPlain(app.limits);
    if (hadPlainLimits) {
        const limitsFn = typeof sanitizeAppLimits === 'function' ? sanitizeAppLimits : sanitizeAppLimitsPatch;
        const cleaned = limitsFn(precleanLimitsPatch(app.limits));
        app.limits = isPlain(cleaned) ? safeShallowCopy(cleaned) : {};
    } else if (hasOwn(app, 'limits')) {
        delete app.limits;
    }
    if (!trustPermissions && (hadPlainLimits || isCustom)) {
        if (!isPlain(app.limits)) app.limits = {};
        delete app.limits.allowedFlags;
        app.limits.requireUserGesture = true;
    }
    return app;
}

function removeCharUids(profile, charId, uidToId, usedUids) {
    if (!isPlain(profile)) return;
    const drop = u => {
        if (!isCharUid(u)) return;
        if (uidToId.get(u) === charId) {
            uidToId.delete(u);
            usedUids.delete(u);
        }
    };
    drop(profile.uid);
    if (Array.isArray(profile.mergedUids)) {
        for (const u of profile.mergedUids) drop(u);
    }
}

function registerCharUids(profile, charId, uidToId, usedUids) {
    if (!isPlain(profile)) return;
    if (isCharUid(profile.uid)) {
        uidToId.set(profile.uid, charId);
        usedUids.add(profile.uid);
    }
    if (Array.isArray(profile.mergedUids)) {
        const next = [];
        for (const u of profile.mergedUids) {
            if (!isCharUid(u) || u === profile.uid || usedUids.has(u)) continue;
            usedUids.add(u);
            uidToId.set(u, charId);
            next.push(u);
        }
        if (next.length) profile.mergedUids = next;
        else delete profile.mergedUids;
    }
}

function parseOffCapsOption(raw) {
    if (raw === undefined || raw === null) return { ok: true, list: [...DEFAULT_OFF_CAPS] };
    if (typeof raw === 'string' || typeof raw !== 'object' || typeof raw[Symbol.iterator] !== 'function') {
        return { ok: false, error: 'normalizers.offCaps must be an iterable of capability names.' };
    }
    const out = [];
    const seen = new Set();
    try {
        for (const x of raw) {
            if (typeof x !== 'string') continue;
            const s = x.trim().toLowerCase();
            if (s && !isBadKey(s) && !seen.has(s)) { seen.add(s); out.push(s); }
        }
    } catch (_e) {
        return { ok: false, error: 'normalizers.offCaps could not be iterated.' };
    }
    return { ok: true, list: out };
}

function lockedThreadKey(x) {
    if (isPlain(x)) {
        const id = asStr(x.id).trim();
        if (id) return 'id:' + id;
        return safeJsonKey(x);
    }
    if (typeof x === 'string') {
        const idx = x.indexOf('::');
        if (idx > 0) return 'lbl:' + x.slice(0, idx).trim().toLowerCase();
        return 's:' + x;
    }
    return safeJsonKey(x);
}

function idOrJsonKey(x) {
    if (isPlain(x)) {
        const id = asStr(x.id).trim();
        if (id) return 'id:' + id;
    }
    return safeJsonKey(x);
}

function textKey(x) {
    if (typeof x === 'string') return x;
    return isPlain(x) ? asStr(x.text) : '';
}

/**
 * Validate and atomically apply a `phonesim-series-v1` snapshot onto `targetMem`.
 * Non-destructive on validation or runtime/normalizer errors. `'replace'` resets
 * Book 1 ephemeral state; `'merge'` preserves existing chat messages, remaps
 * `uid`-matched characters whose IDs differ, and skips matches unless `overwriteMatches: true`.
 */
export function applySeriesSnapshot(targetMem, raw, opts = {}) {
    if (!isPlain(targetMem)) return { ok: false, error: 'Target memory must be a plain object.' };
    const o = isPlain(opts) ? opts : {};
    let mode;
    let norm;
    let settings;
    let origin;
    let hasSpoiler;
    let offCaps;
    let hasStartDay = false;
    let parsedStartDay = null;
    let hasStartDate = false;
    let parsedStartDate = null;
    let ts;
    try {
        mode = o.mode === undefined ? 'replace' : o.mode;
        if (mode !== 'replace' && mode !== 'merge') {
            return { ok: false, error: `Invalid apply mode "${asStr(mode) || typeof mode}" (expected "replace" or "merge").` };
        }
        norm = isPlain(o.normalizers) ? o.normalizers : {};
        settings = isPlain(o.settings) ? o.settings : null;
        origin = typeof o.origin === 'string' ? o.origin : '';
        hasSpoiler = typeof o.hasSpoiler === 'function' ? o.hasSpoiler : null;
        const oc = parseOffCapsOption(norm.offCaps);
        if (!oc.ok) return { ok: false, error: oc.error };
        offCaps = oc.list;

        if (o.startDay !== undefined && o.startDay !== null && !(typeof o.startDay === 'string' && !o.startDay.trim())) {
            parsedStartDay = strictDay(o.startDay);
            if (parsedStartDay === null) {
                return { ok: false, error: 'Invalid startDay (expected a positive integer >= 1).' };
            }
            hasStartDay = true;
        }
        if (o.startDate !== undefined) {
            if (o.startDate === null || (typeof o.startDate === 'string' && !o.startDate.trim())) {
                hasStartDate = true;
                parsedStartDate = null;
            } else if (typeof o.startDate === 'string') {
                const sd = o.startDate.trim();
                if (!parseIso(sd)) {
                    return { ok: false, error: 'Invalid startDate (expected a valid YYYY-MM-DD calendar date).' };
                }
                hasStartDate = true;
                parsedStartDate = sd;
            } else {
                return { ok: false, error: 'Invalid startDate (expected a valid YYYY-MM-DD calendar date).' };
            }
        }
        const rawNow = strictNum(o.now);
        ts = (rawNow !== null && rawNow >= 0) ? Math.round(rawNow) : Date.now();
    } catch (_e) {
        return { ok: false, error: 'Invalid apply options.' };
    }

    const parsed = parseSnapshot(raw, settings);
    if (!parsed.ok) return { ok: false, error: parsed.error };

    let isSpoiler = null;
    try {
        const d = parsed.snap.data;
        isSpoiler = makeSpoilerCheckerForData(d, targetMem, hasSpoiler);
        const isReplace = mode === 'replace';
        const overwrite = isReplace || o.overwriteMatches === true;
        const trustPermissions = o.trustPermissions === true;
        const includePasscodes = typeof o.includePasscodes === 'boolean' ? o.includePasscodes : trustPermissions;
        const includeVoiceMemoPins = typeof o.includeVoiceMemoPins === 'boolean' ? o.includeVoiceMemoPins : trustPermissions;
        const keepLedger = o.keepLedger !== false;
        const keepAppRuntime = o.keepAppRuntime !== false;
        const resetClock = o.resetClock === true;
        const resetJournalDay = resetClock || hasStartDay;
        const resetHotlineDialed = o.resetHotlineDialed === true;
        const resolver = makeAssetResolver({
            libraryItems: o.libraryItems,
            resolveAsset: o.resolveAsset,
            origin,
            settings,
        });

        const present = {};
        for (const k of CARRY_SECTION_KEYS) present[k] = hasOwn(d, k) && isPlain(d[k]);
        const want = normalizeCarrySections(o.sections, present);
        const active = {};
        for (const k of CARRY_SECTION_KEYS) active[k] = !!(want[k] && present[k]);

        const work = cloneWorkingValue(targetMem);
        const chatId = targetMem.chatId;
        const warnings = [];
        const applied = {};
        const skipped = {};
        let outCardTheme = null;
        let outCardOptInApps = null;
        const mediaRefs = [];

        if (isReplace) resetEphemeralState(work);

        // Remap incoming snapshot character IDs on merge when a UID matches under a different charId.
        if (!isReplace && isPlain(work.cast) && present.cast && isPlain(d.cast.cast)) {
            const idRemap = computeUidRemap(d.cast.cast, work.cast, warnings);
            if (idRemap.size > 0) {
                remapSnapshotCharIds(d, idRemap, work.cast, { rewriteCharId: norm.rewriteCharId });
            }
        }

        // 1. Cast
        if (active.cast) {
            const sc = d.cast;
            const srcCast = isPlain(sc.cast) ? sc.cast : {};
            if (sc.cast != null && !isPlain(sc.cast)) warnings.push('Malformed cast map; ignored.');
            const dstCast = isReplace ? {} : safeShallowCopy(work.cast);
            const uidToId = charUidMap({ cast: dstCast });
            const usedUids = usedCharUids({ cast: dstCast });
            const seenIncomingUids = new Set();
            let added = 0;
            let skip = 0;
            for (const id of Object.keys(srcCast)) {
                if (!isSafeKey(id) || !isPlain(srcCast[id])) continue;
                let cp = cleanCastProfile(srcCast[id], { settings, origin, resolver, warnings, label: id });
                if (!isPlain(cp)) continue;
                if (!want.relationships) {
                    for (const f of REL_CHAR_FIELDS) delete cp[f];
                } else {
                    const rs = cleanRelSlice(cp, settings);
                    for (const f of REL_CHAR_FIELDS) delete cp[f];
                    safeAssign(cp, rs);
                }
                if (!want.knowledge) {
                    for (const f of KNOW_CHAR_FIELDS) delete cp[f];
                } else {
                    const ks = cleanKnowSlice(cp, settings);
                    for (const f of KNOW_CHAR_FIELDS) delete cp[f];
                    safeAssign(cp, ks);
                }
                if (isCharUid(cp.uid)) {
                    if (seenIncomingUids.has(cp.uid)) cp.uid = '';
                    else seenIncomingUids.add(cp.uid);
                }
                const uidMatchId = (!isReplace && isCharUid(cp.uid)) ? uidToId.get(cp.uid) : undefined;
                const idMatch = !isReplace && hasOwn(dstCast, id);
                if (uidMatchId || idMatch) {
                    if (!overwrite) { skip++; continue; }
                    const targetId = uidMatchId || id;
                    const prev = isPlain(dstCast[targetId]) ? dstCast[targetId] : null;
                    if (prev) {
                        if (!want.relationships) {
                            for (const f of REL_CHAR_FIELDS) if (hasOwn(prev, f)) cp[f] = prev[f];
                        }
                        if (!want.knowledge) {
                            for (const f of KNOW_CHAR_FIELDS) if (hasOwn(prev, f)) cp[f] = prev[f];
                        }
                        removeCharUids(prev, targetId, uidToId, usedUids);
                    }
                    cp.id = targetId;
                    if (!isCharUid(cp.uid) || usedUids.has(cp.uid)) {
                        cp.uid = (prev && isCharUid(prev.uid) && !usedUids.has(prev.uid))
                            ? prev.uid
                            : freshCharUid(usedUids);
                    }
                    if (typeof norm.normalizeProfile === 'function') {
                        const np = norm.normalizeProfile(cp);
                        if (isPlain(np)) cp = np;
                    }
                    dstCast[targetId] = cp;
                    registerCharUids(cp, targetId, uidToId, usedUids);
                    added++;
                    continue;
                }
                cp.id = id;
                if (!isCharUid(cp.uid) || usedUids.has(cp.uid)) cp.uid = freshCharUid(usedUids);
                if (typeof norm.normalizeProfile === 'function') {
                    const np = norm.normalizeProfile(cp);
                    if (isPlain(np)) cp = np;
                }
                dstCast[id] = cp;
                registerCharUids(cp, id, uidToId, usedUids);
                added++;
            }
            work.cast = dstCast;
            applied.cast = added;
            if (skip) skipped.cast = skip;

            const inGroups = (Array.isArray(sc.groups) ? sc.groups : [])
                .filter(isPlain)
                .map(g => safeClone(g, { settings, stripIndices: true, stripTurn: true }))
                .filter(isPlain);
            if (isReplace) { work.groups = inGroups; applied.groups = inGroups.length; }
            else {
                const mr = mergeByKey(work.groups, inGroups, g => (isPlain(g) ? asStr(g.name).trim().toLowerCase() : ''), overwrite);
                work.groups = mr.list; applied.groups = mr.added; if (mr.skipped) skipped.groups = mr.skipped;
            }
            const inNets = (Array.isArray(sc.networks) ? sc.networks : [])
                .filter(isPlain)
                .map(n => safeClone(n, { settings, stripIndices: true, stripTurn: true }))
                .filter(isPlain);
            if (isReplace) { work.networks = inNets; applied.networks = inNets.length; }
            else {
                const mr = mergeByKey(work.networks, inNets, plainIdKey, overwrite);
                work.networks = mr.list; applied.networks = mr.added; if (mr.skipped) skipped.networks = mr.skipped;
            }
            const inBlocked = cleanSafeIdList(sc.blocked, { max: 1000 });
            work.blocked = isReplace
                ? inBlocked
                : [...new Set([...(Array.isArray(work.blocked) ? work.blocked.filter(x => typeof x === 'string' && isSafeKey(x)) : []), ...inBlocked])];

            if (isPlain(sc.renamedIds)) {
                const inRen = cleanIdMap(sc.renamedIds);
                work.renamedIds = isReplace ? inRen : mergePlainMap(work.renamedIds, inRen, overwrite).map;
            } else if (isReplace) {
                work.renamedIds = {};
            }
            if (isPlain(sc.mergedIds)) {
                const inMrg = cleanIdMap(sc.mergedIds);
                work.mergedIds = isReplace ? inMrg : mergePlainMap(work.mergedIds, inMrg, overwrite).map;
            } else if (isReplace) {
                work.mergedIds = {};
            }
            const inNotDupes = cleanNotDupes(sc.notDupes);
            work.notDupes = isReplace
                ? inNotDupes
                : cleanNotDupes([...(Array.isArray(work.notDupes) ? work.notDupes : []), ...inNotDupes]);
            const inNpcNo = cleanSafeIdList(sc.npcPromoteNo, { max: 500 });
            work.npcPromoteNo = isReplace
                ? inNpcNo
                : cleanSafeIdList([...(Array.isArray(work.npcPromoteNo) ? work.npcPromoteNo : []), ...inNpcNo], { max: 500 });

            const inPov = (typeof sc.currentPov === 'string' && isSafeKey(sc.currentPov)) ? sc.currentPov : '';
            if (isReplace) {
                work.currentPov = inPov;
                work.povLocked = sc.povLocked === true && !!inPov;
                delete work.povFromMesId;
            } else {
                if (inPov && (!work.currentPov || overwrite)) {
                    work.currentPov = inPov;
                    delete work.povFromMesId;
                }
                if (typeof sc.povLocked === 'boolean' && (work.povLocked === undefined || overwrite)) {
                    work.povLocked = sc.povLocked && !!work.currentPov;
                }
            }
        }

        // 2. World
        if (active.world) {
            const sw = d.world;
            const inWorld = isPlain(sw.world) ? (safeClone(sw.world, { settings, stripIndices: true, stripTurn: true }) || {}) : {};
            work.world = isReplace ? inWorld : mergePlainMap(work.world, inWorld, overwrite).map;
            if (isReplace || !isPlain(work.worldSheet) || overwrite) {
                work.worldSheet = isPlain(sw.worldSheet)
                    ? safeClone(sw.worldSheet, { settings, stripIndices: true, stripTurn: true })
                    : (isReplace ? null : work.worldSheet);
            }
            if (isReplace || !isPlain(work.worldDesign) || overwrite) {
                const wdFn = typeof norm.normalizeWorldDesign === 'function' ? norm.normalizeWorldDesign : normalizeWorldDesign;
                work.worldDesign = isPlain(sw.worldDesign)
                    ? wdFn(safeClone(sw.worldDesign, { settings, stripIndices: true }))
                    : (isReplace ? null : work.worldDesign);
            }
            const inBoards = (Array.isArray(sw.forumBoards) ? sw.forumBoards : [])
                .filter(isPlain)
                .map(b => safeClone(b, { settings, stripIndices: true, stripTurn: true }))
                .filter(isPlain);
            stripBoardsPassphrases(inBoards);
            if (isReplace) work.forumBoards = inBoards;
            else {
                work.forumBoards = mergeByKey(
                    work.forumBoards,
                    inBoards,
                    b => (isPlain(b) ? (asStr(b.id) || asStr(b.name)).trim().toLowerCase() : ''),
                    overwrite,
                ).list;
            }
            const inWx = cleanWeatherConfig(sw.weather, settings);
            if (isReplace) {
                if (inWx) work.weather = inWx;
                else delete work.weather;
            } else if (inWx) {
                work.weather = mergePlainMap(work.weather, inWx, overwrite).map;
            }
            if (isPlain(sw.clock)) {
                if (isReplace || isClockUnset(work.clock) || overwrite) {
                    work.clock = cleanClock(sw.clock, settings, warnings);
                }
            } else if (isReplace) {
                work.clock = { day: null, time: null, date: null, updated: null };
            }
            applied.world = true;
        }

        if (resetClock || hasStartDate || hasStartDay) {
            const clk = isPlain(work.clock) ? safeShallowCopy(work.clock) : { day: null, time: null, date: null, updated: null };
            if (resetClock) { clk.day = 1; clk.time = null; clk.date = null; clk.updated = null; }
            if (hasStartDay) clk.day = parsedStartDay;
            if (hasStartDate) clk.date = parsedStartDate;
            work.clock = clk;
        }

        // 3. Themes & opt-in apps
        if (active.themes) {
            const st = d.themes;
            if (isReplace || !isPlain(work.phoneTheme) || overwrite) {
                const pt = cleanThemeLayer(st.phoneTheme, 'chat', { settings, origin, resolver, warnings });
                work.phoneTheme = pt || (isReplace ? null : work.phoneTheme);
            }
            const inPt = {};
            if (isPlain(st.phoneThemes)) {
                for (const k of Object.keys(st.phoneThemes)) {
                    if (!isSafeKey(k) || !isPlain(st.phoneThemes[k])) continue;
                    const ly = cleanThemeLayer(st.phoneThemes[k], 'phone', { settings, origin, resolver, warnings });
                    if (ly) inPt[k] = ly;
                }
            }
            work.phoneThemes = isReplace ? inPt : mergePlainMap(work.phoneThemes, inPt, overwrite).map;
            const inSk = cleanAppSkinsMap(st.appSkins, { settings, origin, resolver, warnings });
            work.appSkins = isReplace ? inSk : mergePlainMap(work.appSkins, inSk, overwrite).map;

            if (isReplace || (!isPlain(work.homeLayout) && !Array.isArray(work.homeLayout)) || overwrite) {
                const rawHl = (isPlain(st.homeLayout) || Array.isArray(st.homeLayout))
                    ? safeClone(st.homeLayout, { settings, stripIndices: true })
                    : null;
                const nextHl = (rawHl && typeof norm.normalizeHomeLayout === 'function')
                    ? norm.normalizeHomeLayout(rawHl)
                    : rawHl;
                work.homeLayout = (isPlain(nextHl) || Array.isArray(nextHl))
                    ? nextHl
                    : (isReplace ? null : work.homeLayout);
            }
            const inHls = {};
            if (isPlain(st.homeLayouts)) {
                for (const k of Object.keys(st.homeLayouts)) {
                    const v = st.homeLayouts[k];
                    if (!isSafeKey(k) || (!isPlain(v) && !Array.isArray(v))) continue;
                    const hl = safeClone(v, { settings, stripIndices: true });
                    const nextHl = (hl && typeof norm.normalizeHomeLayout === 'function') ? norm.normalizeHomeLayout(hl) : hl;
                    if (isPlain(nextHl) || Array.isArray(nextHl)) inHls[k] = nextHl;
                }
            }
            work.homeLayouts = isReplace ? inHls : mergePlainMap(work.homeLayouts, inHls, overwrite).map;

            const inDs = {};
            let strippedPasscodes = 0;
            if (isPlain(st.deviceState)) {
                for (const k of Object.keys(st.deviceState)) {
                    if (!isSafeKey(k) || !isPlain(st.deviceState[k])) continue;
                    const res = cleanDeviceStateEntry(st.deviceState[k], { settings, includePasscodes });
                    if (res.strippedPasscode) strippedPasscodes++;
                    if (!res.entry) continue;
                    const nd = typeof norm.normalizeDeviceState === 'function' ? norm.normalizeDeviceState(res.entry, k) : res.entry;
                    if (isPlain(nd)) inDs[k] = nd;
                }
            }
            if (strippedPasscodes) warnings.push(`Stripped ${strippedPasscodes} device passcode(s) on import (pass includePasscodes: true to keep).`);
            work.deviceState = isReplace ? inDs : mergePlainMap(work.deviceState, inDs, overwrite).map;

            if (st.optInApps === undefined || st.optInApps === null) {
                if (isReplace) work.optInApps = typeof norm.normalizeOptInApps === 'function' ? norm.normalizeOptInApps({}) : {};
            } else {
                const res = cleanOptInBoolMap(st.optInApps, 'themes.optInApps', warnings);
                if (res.ok) {
                    const nextOpt = isReplace ? res.map : mergePlainMap(isPlain(work.optInApps) ? work.optInApps : {}, res.map, overwrite).map;
                    work.optInApps = typeof norm.normalizeOptInApps === 'function' ? norm.normalizeOptInApps(nextOpt) : nextOpt;
                } else if (isReplace) {
                    work.optInApps = {};
                }
            }

            if (st.phoneOptInApps === undefined || st.phoneOptInApps === null) {
                if (isReplace) work.phoneOptInApps = {};
            } else if (isPlain(st.phoneOptInApps)) {
                const dstPo = isReplace ? {} : safeShallowCopy(work.phoneOptInApps);
                for (const cid of Object.keys(st.phoneOptInApps)) {
                    if (!isSafeKey(cid)) continue;
                    const res = cleanOptInBoolMap(st.phoneOptInApps[cid], `themes.phoneOptInApps.${cid}`, warnings);
                    if (!res.ok) continue;
                    const targetKey = isReplace ? cid : findOwnerMapKey(dstPo, cid, typeof norm.normalizePhoneOptInApps === 'function');
                    dstPo[targetKey] = (isReplace || !isPlain(dstPo[targetKey]))
                        ? res.map
                        : mergePlainMap(dstPo[targetKey], res.map, overwrite).map;
                }
                work.phoneOptInApps = typeof norm.normalizePhoneOptInApps === 'function' ? norm.normalizePhoneOptInApps(dstPo) : dstPo;
            } else {
                warnings.push('Ignored malformed themes.phoneOptInApps (expected a plain object).');
                if (isReplace) work.phoneOptInApps = {};
            }

            if (isPlain(st.cardTheme)) {
                outCardTheme = cleanThemeLayer(st.cardTheme, 'card', { settings, origin, resolver, warnings });
            }
            if (st.cardOptInApps !== undefined && st.cardOptInApps !== null) {
                const res = cleanOptInBoolMap(st.cardOptInApps, 'themes.cardOptInApps', warnings);
                if (res.ok) {
                    outCardOptInApps = typeof norm.normalizeOptInApps === 'function' ? norm.normalizeOptInApps(res.map) : res.map;
                }
            }
            applied.themes = true;
        }

        // 4. Relationships
        if (active.relationships) {
            const sr = d.relationships;
            if (isPlain(work.cast)) {
                const hasByChar = isPlain(sr.byChar);
                if (isReplace && (hasByChar || !active.cast)) {
                    for (const c of Object.values(work.cast)) {
                        if (!isPlain(c)) continue;
                        for (const f of REL_CHAR_FIELDS) delete c[f];
                    }
                }
                if (hasByChar) {
                    for (const id of Object.keys(sr.byChar)) {
                        if (!isSafeKey(id) || !hasOwn(work.cast, id) || !isPlain(work.cast[id]) || !isPlain(sr.byChar[id])) continue;
                        const sl = cleanRelSlice(sr.byChar[id], settings);
                        for (const f of REL_CHAR_FIELDS) {
                            if (!hasOwn(sl, f)) continue;
                            work.cast[id][f] = isReplace ? sl[f] : mergePlainMap(work.cast[id][f], sl[f], overwrite).map;
                        }
                    }
                }
            }
            const inThreads = (Array.isArray(sr.threads) ? sr.threads : []).filter(isPlain).map(t => {
                const ct = safeClone(t, { settings, stripIndices: true, stripTurn: true });
                return (isPlain(ct) && typeof norm.normalizeThread === 'function') ? norm.normalizeThread(ct) : ct;
            }).filter(isPlain);
            if (isReplace) { work.threads = inThreads; applied.threads = inThreads.length; }
            else {
                const mr = mergeByKey(work.threads, inThreads, plainIdKey, overwrite);
                work.threads = mr.list; applied.threads = mr.added; if (mr.skipped) skipped.threads = mr.skipped;
            }
            const inLocked = (Array.isArray(sr.lockedThreads) ? sr.lockedThreads : [])
                .map(t => safeClone(t, { settings, stripIndices: true, stripTurn: true }))
                .filter(x => x !== undefined && x !== null && x !== '');
            work.lockedThreads = isReplace
                ? inLocked
                : mergeByKey(work.lockedThreads, inLocked, lockedThreadKey, overwrite).list;

            const inFlags = [...new Set(
                (Array.isArray(sr.flags) ? sr.flags : [])
                    .filter(f => typeof f === 'string')
                    .map(f => cleanLine(f, 160, settings))
                    .filter(Boolean),
            )];
            if (isReplace) {
                work.flags = inFlags;
                applied.flags = inFlags.length;
            } else {
                const prevFlags = Array.isArray(work.flags) ? work.flags.filter(f => typeof f === 'string') : [];
                const seenFlags = new Set(prevFlags);
                let addedFlags = 0;
                let skippedFlags = 0;
                for (const f of inFlags) {
                    if (seenFlags.has(f)) skippedFlags++;
                    else { seenFlags.add(f); addedFlags++; }
                }
                work.flags = [...seenFlags];
                applied.flags = addedFlags;
                if (skippedFlags) skipped.flags = skippedFlags;
            }
            const inRelTypes = cleanRelTypes(sr.relTypes, settings);
            work.relTypes = isReplace
                ? inRelTypes
                : cleanRelTypes([...(Array.isArray(work.relTypes) ? work.relTypes : []), ...inRelTypes], settings);
        }

        // 5. Knowledge
        if (active.knowledge) {
            const sk = d.knowledge;
            if (isPlain(work.cast)) {
                const hasByChar = isPlain(sk.byChar);
                if (isReplace && (hasByChar || !active.cast)) {
                    for (const c of Object.values(work.cast)) {
                        if (!isPlain(c)) continue;
                        for (const f of KNOW_CHAR_FIELDS) delete c[f];
                    }
                }
                if (hasByChar) {
                    for (const id of Object.keys(sk.byChar)) {
                        if (!isSafeKey(id) || !hasOwn(work.cast, id) || !isPlain(work.cast[id]) || !isPlain(sk.byChar[id])) continue;
                        const sl = cleanKnowSlice(sk.byChar[id], settings);
                        if (sl.knows) {
                            if (isReplace || !isPlain(work.cast[id].knows)) {
                                work.cast[id].knows = sl.knows;
                            } else {
                                const dstKn = safeShallowCopy(work.cast[id].knows);
                                for (const about of Object.keys(sl.knows)) {
                                    if (!isSafeKey(about)) continue;
                                    const prev = Array.isArray(dstKn[about]) ? dstKn[about] : [];
                                    dstKn[about] = mergeByKey(prev, sl.knows[about], textKey, overwrite).list;
                                }
                                work.cast[id].knows = dstKn;
                            }
                        }
                        if (sl.beliefs) {
                            work.cast[id].beliefs = (isReplace || !Array.isArray(work.cast[id].beliefs))
                                ? sl.beliefs
                                : mergeByKey(work.cast[id].beliefs, sl.beliefs, textKey, overwrite).list;
                        }
                    }
                }
            }
            const dstMinds = isReplace ? {} : safeShallowCopy(work.minds);
            let mindsAdded = 0;
            let mindsSkipped = 0;
            if (isPlain(sk.minds)) {
                for (const id of Object.keys(sk.minds)) {
                    if (!isSafeKey(id) || !isPlain(sk.minds[id])) continue;
                    const facts = (Array.isArray(sk.minds[id].facts) ? sk.minds[id].facts : [])
                        .filter(isPlain)
                        .map(f => safeClone(f, { settings, stripIndices: true, stripTurn: true, stripAt: true }))
                        .filter(f => isPlain(f) && typeof f.text === 'string' && f.text.trim());
                    if (isReplace || !isPlain(dstMinds[id])) {
                        dstMinds[id] = { facts };
                        mindsAdded++;
                    } else {
                        const mr = mergeByKey(dstMinds[id].facts, facts, f => (isPlain(f) ? asStr(f.text) : ''), overwrite);
                        dstMinds[id] = { facts: mr.list };
                        if (mr.added > 0) mindsAdded++;
                        else if (mr.skipped > 0) mindsSkipped++;
                    }
                }
            }
            work.minds = dstMinds;
            applied.minds = mindsAdded;
            if (mindsSkipped) skipped.minds = mindsSkipped;

            const inNotes = (Array.isArray(sk.notes) ? sk.notes : [])
                .map(n => safeClone(n, { settings, stripIndices: true, stripTurn: true, stripAt: true }))
                .filter(x => x !== undefined && x !== null && x !== '');
            work.notes = isReplace ? inNotes : mergeByKey(work.notes, inNotes, idOrJsonKey, overwrite).list;
            const inMemLog = (Array.isArray(sk.memoryLog) ? sk.memoryLog : [])
                .slice(-MAX_MEMORY_LOG)
                .map(x => safeClone(x, { settings, stripIndices: true, stripTurn: true }))
                .filter(x => x !== undefined && x !== null);
            work.memoryLog = isReplace
                ? inMemLog
                : mergeByKey(work.memoryLog, inMemLog, idOrJsonKey, overwrite).list.slice(-MAX_MEMORY_LOG);
            if (isPlain(sk.loreMap)) {
                const inLore = cleanLoreMap(sk.loreMap, { settings, warnings });
                work.loreMap = isReplace ? inLore : mergePlainMap(work.loreMap, inLore, overwrite).map;
            } else if (isReplace) {
                work.loreMap = {};
            }
        }

        // 6. Arcs, clues, hotlines, burners
        if (active.arcs) {
            const sa = d.arcs;
            const inQuests = (Array.isArray(sa.quests) ? sa.quests : []).filter(isPlain).map(q => {
                const cq = cleanArc(q, settings, { resetJournalDay });
                return (cq && typeof norm.normalizeArc === 'function') ? norm.normalizeArc(cq) : cq;
            }).filter(isPlain);
            if (isReplace) { work.quests = inQuests; applied.arcs = inQuests.length; }
            else {
                const mr = mergeByKey(work.quests, inQuests, plainIdKey, overwrite);
                work.quests = mr.list; applied.arcs = mr.added; if (mr.skipped) skipped.arcs = mr.skipped;
            }

            const rawInClues = (Array.isArray(sa.clues) ? sa.clues : [])
                .filter(isPlain)
                .map(cl => cleanClueEntry(cl, settings, { origin, resolver, warnings }))
                .filter(isPlain);
            if (isReplace) {
                const nextClues = typeof norm.normalizeClues === 'function' ? norm.normalizeClues(rawInClues) : rawInClues;
                work.clues = Array.isArray(nextClues) ? nextClues : [];
                applied.clues = work.clues.length;
            } else {
                const normIn = typeof norm.normalizeClues === 'function' ? norm.normalizeClues(rawInClues) : rawInClues;
                const validIn = Array.isArray(normIn) ? normIn : [];
                const mr = mergeByKey(work.clues, validIn, plainIdKey, overwrite);
                const nextClues = typeof norm.normalizeClues === 'function' ? norm.normalizeClues(mr.list) : mr.list;
                work.clues = Array.isArray(nextClues) ? nextClues : [];
                applied.clues = Math.min(mr.added, work.clues.length);
                if (mr.skipped) skipped.clues = mr.skipped;
            }

            const inHotlines = (Array.isArray(sa.hotlines) ? sa.hotlines : []).filter(isPlain).map(h => {
                const ch = safeClone(h, { settings, stripIndices: true, stripTurn: true });
                if (!isPlain(ch)) return null;
                if (resetHotlineDialed) {
                    if (hasOwn(ch, 'dialedBy')) ch.dialedBy = [];
                    if (hasOwn(ch, 'dialedCount')) ch.dialedCount = 0;
                    if (hasOwn(ch, 'dialCount')) delete ch.dialCount;
                }
                return ch;
            }).filter(isPlain);
            let nextHotlines = isReplace
                ? inHotlines
                : mergeByKey(work.hotlines, inHotlines, h => (isPlain(h) ? (asStr(h.id) || asStr(h.number)).trim() : ''), overwrite).list;
            if (typeof norm.normalizeHotlines === 'function') nextHotlines = norm.normalizeHotlines(nextHotlines);
            work.hotlines = Array.isArray(nextHotlines) ? nextHotlines : [];

            if (Array.isArray(sa.burners)) {
                const inB = sa.burners
                    .filter(isPlain)
                    .map(b => safeClone(b, { settings, stripIndices: true, stripTurn: true }))
                    .filter(isPlain);
                let nextB = isReplace
                    ? inB
                    : mergeByKey(work.burners, inB, b => (isPlain(b) ? (asStr(b.id) || asStr(b.number)).trim() : ''), overwrite).list;
                if (typeof norm.normalizeBurners === 'function') nextB = norm.normalizeBurners(nextB);
                work.burners = Array.isArray(nextB) ? nextB : [];
            } else if (sa.burners === undefined || sa.burners === null) {
                if (isReplace) work.burners = [];
            } else {
                warnings.push('Ignored malformed arcs.burners (expected an array).');
                if (isReplace) work.burners = [];
            }
        } else if (isReplace && resetJournalDay && Array.isArray(work.quests)) {
            for (const q of work.quests) {
                if (!isPlain(q) || !Array.isArray(q.journal)) continue;
                for (const j of q.journal) if (isPlain(j) && hasOwn(j, 'day')) j.day = null;
            }
        }

        // 7. Apps, events, rules
        if (active.apps) {
            const sp = d.apps;
            const inProfiles = {};
            let rejectedApps = 0;
            if (isPlain(sp.appProfiles)) {
                for (const aid of Object.keys(sp.appProfiles)) {
                    if (!isSafeKey(aid) || !isPlain(sp.appProfiles[aid])) continue;
                    const ap = cloneAppObject(sp.appProfiles[aid], { settings, stripIndices: true, stripTurn: true });
                    const hardened = hardenImportedApp(ap, {
                        appId: aid,
                        isPhoneApp: false,
                        trustPermissions,
                        offCaps,
                        sanitizeAppLimits: norm.sanitizeAppLimits,
                        keepAppRuntime,
                        origin,
                        resolver,
                        settings,
                        warnings,
                    });
                    if (hardened) inProfiles[aid] = hardened;
                    else rejectedApps++;
                }
            }
            if (isReplace) {
                work.appProfiles = inProfiles;
                applied.appProfiles = Object.keys(inProfiles).length;
                if (rejectedApps) skipped.appProfiles = rejectedApps;
            } else {
                const mr = mergePlainMap(work.appProfiles, inProfiles, overwrite);
                work.appProfiles = mr.map;
                applied.appProfiles = mr.added;
                if (mr.skipped + rejectedApps) skipped.appProfiles = mr.skipped + rejectedApps;
            }

            const dstPhones = isReplace ? {} : safeShallowCopy(work.phones);
            if (isPlain(sp.phoneApps)) {
                for (const cid of Object.keys(sp.phoneApps)) {
                    if (!isSafeKey(cid) || !Array.isArray(sp.phoneApps[cid])) continue;
                    const apps = sp.phoneApps[cid].filter(isPlain).map(a => hardenImportedApp(
                        cloneAppObject(a, { settings, stripIndices: true, stripTurn: true }),
                        {
                            isPhoneApp: true,
                            trustPermissions,
                            offCaps,
                            sanitizeAppLimits: norm.sanitizeAppLimits,
                            keepAppRuntime,
                            origin,
                            resolver,
                            settings,
                            warnings,
                        },
                    )).filter(Boolean);
                    if (isReplace || !isPlain(dstPhones[cid])) {
                        dstPhones[cid] = { apps, feeds: {}, appState: {} };
                    } else {
                        const curPh = safeShallowCopy(dstPhones[cid]);
                        curPh.apps = mergeByKey(curPh.apps, apps, plainIdKey, overwrite).list;
                        dstPhones[cid] = curPh;
                    }
                }
            }
            work.phones = dstPhones;

            const inCad = (Array.isArray(sp.appCadence) ? sp.appCadence : [])
                .filter(isPlain)
                .map(cd => cleanAppCadence(cd, settings))
                .filter(isPlain);
            work.appCadence = isReplace ? inCad : mergeByKey(work.appCadence, inCad, plainIdKey, overwrite).list;

            const inAf = isPlain(sp.appFlags) ? cloneAppFlags(sp.appFlags, { settings, stripIndices: true }) : {};
            const nextAf = isReplace ? inAf : mergePlainMap(work.appFlags, inAf, overwrite).map;
            work.appFlags = typeof norm.normalizeAppFlags === 'function' ? norm.normalizeAppFlags(nextAf) : nextAf;

            const evFn = typeof norm.normalizeEvent === 'function' ? norm.normalizeEvent : newEvent;
            let droppedSpentEv = 0;
            const inEvs = [];
            for (const ev of (Array.isArray(sp.events) ? sp.events : [])) {
                if (!isPlain(ev)) continue;
                if (isSpentEvent(ev)) { droppedSpentEv++; continue; }
                const ce = cleanEventEntry(ev, { settings, origin, resolver, warnings });
                if (!ce) continue;
                const ne = evFn(ce);
                if (!isPlain(ne)) continue;
                ne.runs = 0;
                ne.state = freshEventState();
                inEvs.push(ne);
            }
            if (droppedSpentEv) warnings.push(`Skipped ${droppedSpentEv} spent non-recurring event(s).`);
            if (isReplace) { work.events = inEvs; applied.events = inEvs.length; }
            else {
                const mr = mergeByKey(work.events, inEvs, plainIdKey, overwrite);
                work.events = mr.list; applied.events = mr.added; if (mr.skipped) skipped.events = mr.skipped;
            }

            const ruFn = typeof norm.normalizeRule === 'function' ? norm.normalizeRule : newRule;
            let droppedSpentRu = 0;
            const inRules = [];
            for (const r of (Array.isArray(sp.rules) ? sp.rules : [])) {
                if (!isPlain(r)) continue;
                if (isSpentRule(r)) { droppedSpentRu++; continue; }
                const cr = cleanRuleEntry(r, { settings, origin, resolver, warnings });
                if (!cr) continue;
                const nr = ruFn(cr);
                if (!isPlain(nr)) continue;
                nr.lastTurn = null;
                nr.fired = false;
                nr.state = freshRuleState();
                inRules.push(nr);
            }
            if (droppedSpentRu) warnings.push(`Skipped ${droppedSpentRu} spent once-only rule(s).`);
            if (isReplace) { work.rules = inRules; applied.rules = inRules.length; }
            else {
                const mr = mergeByKey(work.rules, inRules, plainIdKey, overwrite);
                work.rules = mr.list; applied.rules = mr.added; if (mr.skipped) skipped.rules = mr.skipped;
            }
        }

        // 8. Media (validated library-only refs returned to caller)
        if (active.media) {
            const selSet = makeSelectionSet(o.selectedMediaKeys);
            const items = Array.isArray(d.media.items) ? d.media.items : [];
            const workUidMap = (!isReplace && isPlain(work.cast)) ? charUidMap({ cast: work.cast }) : null;
            let bad = 0;
            const seen = new Set();
            for (let i = 0; i < items.length; i++) {
                const it = items[i];
                if (!isPlain(it) || !matchesSelection(it, selSet, i)) continue;
                const mr = sanitizeMediaRef(it, { m: work, settings, origin, warnings });
                if (!mr.ok) { bad++; continue; }
                if (workUidMap && mr.ref.ownerUid && workUidMap.has(mr.ref.ownerUid)) {
                    mr.ref.owner = workUidMap.get(mr.ref.ownerUid);
                }
                const dk = (mr.ref.key || mr.ref.assetId || mr.ref.id || mr.ref.url).toLowerCase();
                if (seen.has(dk)) continue;
                seen.add(dk);
                mediaRefs.push(mr.ref);
            }
            if (bad) { skipped.media = bad; warnings.push(`Skipped ${bad} non-library or invalid media item(s).`); }
            applied.media = mediaRefs.length;
        }

        // 9. Extras
        if (active.extras) {
            const se = d.extras;
            const inInv = isPlain(se.inventory)
                ? cloneEntityMap(se.inventory, v => safeClone(v, { settings, stripIndices: true, stripTurn: true }))
                : {};
            work.inventory = isReplace ? inInv : mergePlainMap(work.inventory, inInv, overwrite).map;

            let strippedPins = 0;
            if (se.extraApps === undefined || se.extraApps === null || isPlain(se.extraApps)) {
                const inEa = {};
                if (isPlain(se.extraApps)) {
                    for (const cid of Object.keys(se.extraApps)) {
                        if (!isSafeKey(cid)) continue;
                        const res = cleanExtraOwner(se.extraApps[cid], {
                            settings, keepLedger, includeVoiceMemoPins, origin, resolver, warnings,
                        });
                        strippedPins += res.strippedPins;
                        if (res.entry) inEa[cid] = res.entry;
                    }
                }
                let nextEa;
                if (isReplace) {
                    nextEa = inEa;
                } else {
                    nextEa = safeShallowCopy(work.extraApps);
                    for (const [cid, entry] of Object.entries(inEa)) {
                        const targetKey = findOwnerMapKey(nextEa, cid, typeof norm.normalizeExtraApps === 'function');
                        nextEa[targetKey] = isPlain(nextEa[targetKey])
                            ? mergeOwnerExtras(nextEa[targetKey], entry, overwrite)
                            : entry;
                    }
                }
                if (typeof norm.normalizeExtraApps === 'function') nextEa = norm.normalizeExtraApps(nextEa);
                work.extraApps = isPlain(nextEa) ? nextEa : {};
            } else {
                warnings.push('Ignored malformed extras.extraApps (expected a plain object).');
                if (isReplace) work.extraApps = {};
            }
            if (strippedPins) warnings.push(`Stripped ${strippedPins} voice-memo PIN(s) on import (pass includeVoiceMemoPins: true to keep).`);

            if (isPlain(se.extraShared)) {
                const cleanedShared = cleanExtraShared(se.extraShared, { settings, origin, resolver, warnings }) || {};
                let nextEs = isReplace
                    ? mergeExtraShared(emptyExtraShared(), cleanedShared, true)
                    : mergeExtraShared(work.extraShared, cleanedShared, overwrite);
                if (typeof norm.normalizeExtraShared === 'function') nextEs = norm.normalizeExtraShared(nextEs);
                work.extraShared = isPlain(nextEs) ? nextEs : emptyExtraShared();
            } else if (se.extraShared === undefined || se.extraShared === null) {
                if (isReplace) {
                    const emptyEs = emptyExtraShared();
                    work.extraShared = typeof norm.normalizeExtraShared === 'function' ? norm.normalizeExtraShared(emptyEs) : emptyEs;
                }
            } else {
                warnings.push('Ignored malformed extras.extraShared (expected a plain object).');
                if (isReplace) work.extraShared = emptyExtraShared();
            }

            const dstAs = isReplace ? {} : safeShallowCopy(work.appState);
            if (isPlain(se.appState)) {
                for (const cid of Object.keys(se.appState)) {
                    if (!isSafeKey(cid)) continue;
                    const cs = cleanAppStateContacts(se.appState[cid], settings);
                    if (!cs) continue;
                    const targetKey = isReplace ? cid : findOwnerMapKey(dstAs, cid, typeof norm.normalizeAppState === 'function');
                    if (isReplace || !isPlain(dstAs[targetKey])) {
                        dstAs[targetKey] = cs;
                    } else {
                        const cur = safeShallowCopy(dstAs[targetKey]);
                        if (cs.contacts) cur.contacts = mergePlainMap(cur.contacts, cs.contacts, overwrite).map;
                        if (cs.customContacts) {
                            cur.customContacts = mergeByKey(
                                cur.customContacts,
                                cs.customContacts,
                                c => (isPlain(c) ? (asStr(c.id) || asStr(c.number) || asStr(c.name)).trim() : ''),
                                overwrite,
                            ).list;
                        }
                        if (cs.weatherUnit && (!cur.weatherUnit || overwrite)) cur.weatherUnit = cs.weatherUnit;
                        if (cs.weatherArea && (!cur.weatherArea || overwrite)) cur.weatherArea = cs.weatherArea;
                        dstAs[targetKey] = cur;
                    }
                }
            }
            work.appState = typeof norm.normalizeAppState === 'function' ? norm.normalizeAppState(dstAs) : dstAs;
            applied.extras = true;
        }

        if (work.relV === undefined || work.relV === null || (isReplace && (active.cast || active.relationships))) {
            work.relV = 3;
        }
        work.chatId = chatId;
        work.updated = ts;
        if (typeof norm.migrateImportedMemory === 'function') {
            norm.migrateImportedMemory(work, { mode, trustPermissions });
            work.chatId = chatId;
        }

        const safeWarnings = filterWarnings(warnings, isSpoiler);
        if (!canCommitWorkingMemory(targetMem, work)) {
            return { ok: false, error: 'Target memory is read-only or non-extensible.' };
        }
        commitWorkingMemory(targetMem, work);

        return {
            ok: true,
            mode,
            applied,
            skipped,
            warnings: safeWarnings,
            cardTheme: outCardTheme,
            cardOptInApps: outCardOptInApps,
            mediaRefs,
        };
    } catch (e) {
        const rawMsg = (e && typeof e.message === 'string') ? cleanLine(e.message, 160, settings) : '';
        const safeMsg = (rawMsg && isSpoiler && !isSpoiler(rawMsg)) ? rawMsg : '';
        return {
            ok: false,
            error: safeMsg ? `Failed to apply series snapshot: ${safeMsg}` : 'Failed to apply series snapshot.',
        };
    }
}

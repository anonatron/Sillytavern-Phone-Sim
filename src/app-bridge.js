// Hardened, allowlisted PHX capability bridge v2, local image allowlist/relay,
// per-app permissions & rate limits, undoable App Activity Log, dry-run sandbox,
// and in-tab preview session controller.
//
// Hard boundary: exposes ZERO methods to delete/move/rename files, edit code,
// modify chat JSONL/messages, read other chats, read API keys/global settings,
// or issue arbitrary fetch / SillyTavern API calls.

import { slug, esc, CUSTOM_APP_CSP } from './engine.js';
import { KNOWN_APP_CAPABILITIES, sanitizePermissions } from './app-patch.js';
import { estimateCall, tokGuess, calcCost, formatCost, sliceSafeHead } from './budget.js';
import { parseJsonLoose, redactSecrets } from './ai.js';
import { detectSecretLeaks, stripHiddenText } from './epistemic.js';
import { secretOf, containsSecretName, isSecretName } from './names.js';
import { newEvent, EVENT_TYPES, EVENT_OUTPUTS, TIMING_KINDS, EVERY_UNITS, TRIGGER_TYPES, newTrigger, splitKeywords } from './events.js';
import { newRule, RULE_ACTIONS, OFTEN_MODES, WEEKDAYS, ruleUsesAi } from './rules.js';
import { FEELS, FEEL_STEP, applyFeel, openThreads } from './web.js';
import { toEntry } from './lore.js';
import { LIB_FOLDER, CHAT_PREFIX, chatFolder, splitKey, isSafeChatId, keyOf } from './vault.js';
import { resolveAssetOwner, effectiveHolderIds } from './asset-manifest.js';
import { normalizeThread, threadVisibleTo } from './arcs.js';
import { isPinned } from './watcher.js';

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)
    && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const stripCtrl = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ');
const cleanLine = (s, max) => sliceSafeHead(stripCtrl(s).replace(/\s+/g, ' ').trim(), max);
const cleanBlock = (s, max) => sliceSafeHead(stripCtrl(s).replace(/\r\n?/g, '\n').trim(), max);

let _seq = 0;
const nextId = prefix => `${prefix}${Date.now().toString(36)}${(++_seq).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/* ---------- constants ---------- */

export const RASTER_EXT_RE = /\.(?:png|jpe?g|gif|webp|avif|bmp)$/i;
export const RASTER_MIME_RE = /^image\/(?!svg)(?:png|jpe?g|gif|webp|avif|bmp)(?:\s*;|$)/i;
export const RASTER_DATA_URL_RE = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[A-Za-z0-9+/=]+$/i;
export const MAX_RELAY_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_RELAY_CACHE = 48;
export const MAX_ALLOW_IMGS = 500;
export const MAX_PAYLOAD_BYTES = 64 * 1024;
export const MAX_APP_STATE_BYTES = 200_000;
export const MAX_APP_ACTIVITY = 100;
export const MAX_FLAGS_PER_APP = 50;
export const MAX_FLAG_STR_LEN = 500;
export const MIN_AUTOMATION_TOKENS = 50;
export const MAX_AUTOMATION_TOKENS = 1500;
export const MIN_SUB_TURNS = 2;
export const MIN_SUB_DAYS = 1;
export const MAX_PREVIEW_LOG = 200;
export const MAX_SANDBOX_ITEMS = 100;
export const MAX_THREADS_PER_APP = 30;
export const MAX_FEEL_DELTA_PER_TURN = FEEL_STEP;
export const GESTURE_MAX_AGE_MS = 10_000;
const MAX_WRITE_CHECKS_PER_MIN = 40;
const MAX_BLOCKED_WRITES_PER_MIN = 3;
const CONSOLE_SECTIONS = new Set(['js', 'html', 'shim']);
const pushCapped = (arr, item, max = MAX_SANDBOX_ITEMS) => {
    arr.push(item);
    if (arr.length > max) arr.splice(0, arr.length - max);
};

// 1x1 transparent PNG used only as a dry-run placeholder image (zero network/AI).
export const DRY_RUN_PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/** Strictly allowlisted read-only static raster files under the extension's `assets/` folder. */
export const STATIC_EXTENSION_ASSETS = Object.freeze([]);

const APP_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const CAP_NAME_RE = /^[a-z][a-z0-9_-]{1,31}$/;
const NS_NAME_RE = /^[a-z][a-zA-Z0-9_]{1,31}$/;
const METHOD_PART_RE = /^[a-z][a-zA-Z0-9_]{0,39}$/;
const FLAG_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/;
const ALLOWED_FLAG_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;
const LORE_KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TRAVERSAL_RAW_RE = /[\u0000-\u001f\u007f]|\\|\.\.|%(?:2e|2f|5c|00|25(?:2e|2f|5c|00))/i;
const SAFE_IMAGE_KINDS = new Set(['photo', 'selfie', 'post', 'news', 'meme', 'reaction', 'scene', 'wallpaper', 'profile']);
const SAFE_SHARE_LEVELS = new Set(['private', 'friends', 'public']);
const EVENT_TYPE_SET = new Set(EVENT_TYPES.map(x => x[0]));
const EVENT_OUTPUT_SET = new Set(EVENT_OUTPUTS.map(x => x[0]));
const TIMING_KIND_SET = new Set(TIMING_KINDS.map(x => x[0]));
const EVERY_UNIT_SET = new Set(EVERY_UNITS.map(x => x[0]));
const TRIGGER_TYPE_SET = new Set(TRIGGER_TYPES.map(x => x[0]));
const RULE_ACTION_SET = new Set(RULE_ACTIONS.map(x => x[0]));
const OFTEN_MODE_SET = new Set(OFTEN_MODES.map(x => x[0]));
const WEEKDAY_SET = new Set(WEEKDAYS);
const SYSTEM_IDS = new Set(['notification', 'system', 'unknown']);

export const FORBIDDEN_CAPABILITY_NAMES = Object.freeze(new Set([
    '__proto__', 'constructor', 'prototype',
    'fs', 'file', 'files', 'disk', 'path', 'code', 'source', 'script',
    'chat', 'chats', 'jsonl', 'messages', 'settings', 'config', 'global',
    'key', 'keys', 'apikey', 'secret', 'secrets', 'env', 'token', 'tokens',
    'fetch', 'http', 'https', 'xhr', 'net', 'network', 'socket', 'ws', 'proxy',
    'eval', 'exec', 'shell', 'process', 'st', 'sillytavern', 'api', 'window', 'parent', 'top',
    'save', 'act', 'send', 'person', 'avatar', 'invoke', 'capabilities',
    'owner', 'app', 'state', 'data', 'levers', 'names', 'clock', 'cast', 'scheduled', 'feed',
    'origin', 'basehref', 'baseHref', 'unschedule', 'unsubscribe', 'subscriptions',
]));

export const DEFAULT_APP_LIMITS = Object.freeze({
    maxTokensPerCall: 600,
    maxPromptChars: 4000,
    maxCallsPerTurn: 3,
    cooldownSec: 5,
    requireUserGesture: true,
    maxAutomations: 5,
    maxSubscriptions: 5,
    maxBookings: 20,
    maxNotifyPerMin: 6,
    maxLoreEntries: 20,
    allowedFlags: Object.freeze([]),
});

export const APP_LIMIT_BOUNDS = Object.freeze({
    maxTokensPerCall: Object.freeze([50, 4000]),
    maxPromptChars: Object.freeze([100, 24000]),
    maxCallsPerTurn: Object.freeze([0, 50]),
    cooldownSec: Object.freeze([0, 3600]),
    maxAutomations: Object.freeze([0, 25]),
    maxSubscriptions: Object.freeze([0, 25]),
    maxBookings: Object.freeze([0, 100]),
    maxNotifyPerMin: Object.freeze([0, 60]),
    maxLoreEntries: Object.freeze([0, 100]),
});

export function defaultAppSettings() {
    return {
        limits: {
            maxTokensPerCall: DEFAULT_APP_LIMITS.maxTokensPerCall,
            maxPromptChars: DEFAULT_APP_LIMITS.maxPromptChars,
            maxCallsPerTurn: DEFAULT_APP_LIMITS.maxCallsPerTurn,
            cooldownSec: DEFAULT_APP_LIMITS.cooldownSec,
            requireUserGesture: DEFAULT_APP_LIMITS.requireUserGesture,
            maxAutomations: DEFAULT_APP_LIMITS.maxAutomations,
            maxSubscriptions: DEFAULT_APP_LIMITS.maxSubscriptions,
            maxBookings: DEFAULT_APP_LIMITS.maxBookings,
            maxNotifyPerMin: DEFAULT_APP_LIMITS.maxNotifyPerMin,
            maxLoreEntries: DEFAULT_APP_LIMITS.maxLoreEntries,
        },
        allowedFlags: [],
    };
}

/* ---------- capability definitions & open registry ---------- */

const mkCap = (key, label, defaultMode, opts = {}) => Object.freeze({
    key,
    label,
    desc: opts.desc || '',
    defaultMode,
    importedDefault: defaultMode === 'off' ? 'off' : 'ask',
    mutating: !!opts.mutating,
    ai: !!opts.ai,
    recurring: !!opts.recurring,
    placeholder: !!opts.placeholder,
    builtin: true,
    methods: Object.freeze(opts.methods || []),
});

export const CAPABILITY_DEFS = Object.freeze({
    schedule: mkCap('schedule', 'Calendar & bookings', 'ask', {
        mutating: true, methods: ['schedule', 'unschedule'],
        desc: 'Book, move, or cancel this app\'s own story calendar events.',
    }),
    lore: mkCap('lore', 'Lore inbox drafts', 'ask', {
        mutating: true, methods: ['lore.upsert'],
        desc: 'Stage or update this app\'s own entries in the Lore inbox.',
    }),
    automations: mkCap('automations', 'Events & rules', 'ask', {
        mutating: true, recurring: true,
        methods: ['automations.createEvent', 'automations.createRule', 'automations.cancel', 'automations.list'],
        desc: 'Create or cancel capped story events and IF/THEN rules owned by this app.',
    }),
    subscribe: mkCap('subscribe', 'Newsletters & subscriptions', 'ask', {
        mutating: true, recurring: true,
        methods: ['subscribe', 'unsubscribe', 'subscriptions'],
        desc: 'Manage recurring, token-capped newsletter or feed subscriptions.',
    }),
    images: mkCap('images', 'Local images (read)', 'allow', {
        mutating: false, methods: ['images.list', 'images.get', 'images.pick'],
        desc: 'List, read, or pick viewer-approved local raster images.',
    }),
    'images.generate': mkCap('images.generate', 'Generate images', 'ask', {
        mutating: true, ai: true, methods: ['images.generate'],
        desc: 'Generate and save a new image through the host image generator.',
    }),
    reply: mkCap('reply', 'Character replies (AI)', 'ask', {
        mutating: true, ai: true, methods: ['reply'],
        desc: 'Request an in-character reply scoped to what that character knows.',
    }),
    web: mkCap('web', 'Relationship web', 'ask', {
        mutating: true, methods: ['web.adjust'],
        desc: 'Apply bounded (±15), undoable relationship adjustments respecting user locks.',
    }),
    flags: mkCap('flags', 'App & story flags', 'ask', {
        mutating: true, methods: ['flags.get', 'flags.set'],
        desc: 'Read and write app-namespaced flags (plus explicitly allowed story flags).',
    }),
    notify: mkCap('notify', 'Notifications', 'ask', {
        mutating: true, methods: ['notify'],
        desc: 'Show rate-limited, plain-text notifications.',
    }),
    ai: mkCap('ai', 'In-app AI calls', 'ask', {
        mutating: false, ai: true, methods: ['ai.ask'],
        desc: 'Run bounded, isolated in-app AI prompts.',
    }),
    wallet: mkCap('wallet', 'Wallet & inventory', 'off', {
        mutating: true, placeholder: true, methods: [],
        desc: 'Reserved for optional Wallet & Inventory capability.',
    }),
});

const _extCaps = new Map();
const _extMethods = new Map();

/**
 * Register an extension capability (e.g. Phase 6C `registerAppCapability('wallet', ...)`).
 * `defaultMode` is strictly `'ask'` or `'off'` (never `'allow'`).
 */
export function registerAppCapability(name, def = {}) {
    const key = typeof name === 'string' ? name.trim().toLowerCase() : '';
    if (!key || !CAP_NAME_RE.test(key) || FORBIDDEN_CAPABILITY_NAMES.has(key)) {
        throw new Error(`Invalid or forbidden capability name "${String(name || '')}".`);
    }
    if (hasOwn(CAPABILITY_DEFS, key) && !CAPABILITY_DEFS[key].placeholder) {
        throw new Error(`Cannot override built-in capability "${key}".`);
    }
    if (!isPlain(def)) throw new Error(`Capability definition for "${key}" must be a plain object.`);
    const ns = def.namespace != null ? String(def.namespace).trim() : key;
    if (!NS_NAME_RE.test(ns) || FORBIDDEN_CAPABILITY_NAMES.has(ns) || FORBIDDEN_CAPABILITY_NAMES.has(ns.toLowerCase())) {
        throw new Error(`Invalid or forbidden capability namespace "${ns}".`);
    }
    if (hasOwn(CAPABILITY_DEFS, ns) && !CAPABILITY_DEFS[ns].placeholder) {
        throw new Error(`Namespace "${ns}" conflicts with a built-in capability.`);
    }
    for (const [otherKey, other] of _extCaps.entries()) {
        if (otherKey !== key && other.namespace === ns) {
            throw new Error(`Namespace "${ns}" is already registered by "${otherKey}".`);
        }
    }
    const defaultMode = def.defaultMode === 'off' ? 'off' : 'ask';
    const rawMethods = def.methods;
    const methodSpecs = Object.create(null);
    if (Array.isArray(rawMethods)) {
        for (const mn of rawMethods) {
            const part = String(mn || '').trim();
            if (!METHOD_PART_RE.test(part) || BAD_KEYS.has(part)) {
                throw new Error(`Invalid method name "${part}" on capability "${key}".`);
            }
            methodSpecs[part] = {
                schema: def.schema || null,
                handler: def.handler || null,
                dryRun: def.dryRun || null,
                mutating: def.mutating !== false,
                ai: !!def.ai,
                readOnly: !!def.readOnly,
                estimate: def.estimate || null,
                summary: def.summary || null,
                undo: def.undo || null,
            };
        }
    } else if (isPlain(rawMethods)) {
        for (const part of Object.keys(rawMethods)) {
            if (!METHOD_PART_RE.test(part) || BAD_KEYS.has(part)) {
                throw new Error(`Invalid method name "${part}" on capability "${key}".`);
            }
            const ms = isPlain(rawMethods[part]) ? rawMethods[part] : {};
            methodSpecs[part] = {
                schema: ms.schema || def.schema || null,
                handler: typeof ms.handler === 'function' ? ms.handler : (def.handler || null),
                dryRun: typeof ms.dryRun === 'function' ? ms.dryRun : (def.dryRun || null),
                mutating: ms.mutating !== undefined ? !!ms.mutating : (ms.readOnly ? false : def.mutating !== false),
                ai: ms.ai !== undefined ? !!ms.ai : !!def.ai,
                readOnly: !!ms.readOnly,
                estimate: typeof ms.estimate === 'function' ? ms.estimate : (def.estimate || null),
                summary: typeof ms.summary === 'function' ? ms.summary : (def.summary || null),
                undo: typeof ms.undo === 'function' ? ms.undo : (def.undo || null),
            };
        }
    } else {
        throw new Error(`Capability "${key}" must provide a "methods" array or map.`);
    }
    const parts = Object.keys(methodSpecs);
    if (!parts.length) throw new Error(`Capability "${key}" must declare at least one method.`);
    for (const part of parts) {
        if (typeof methodSpecs[part].handler !== 'function') {
            throw new Error(`Capability method "${ns}.${part}" requires a handler function.`);
        }
    }
    // Remove prior registration for the same key first.
    unregisterAppCapability(key);
    const fullMethods = parts.map(p => `${ns}.${p}`);
    const entry = Object.freeze({
        key,
        namespace: ns,
        label: cleanLine(def.label || (hasOwn(CAPABILITY_DEFS, key) ? CAPABILITY_DEFS[key].label : key), 60) || key,
        desc: cleanLine(def.desc || '', 200),
        defaultMode,
        importedDefault: defaultMode === 'off' ? 'off' : 'ask',
        mutating: parts.some(p => methodSpecs[p].mutating),
        ai: parts.some(p => methodSpecs[p].ai),
        recurring: !!def.recurring,
        placeholder: false,
        builtin: false,
        methods: Object.freeze(fullMethods),
        methodParts: Object.freeze(parts),
        undo: typeof def.undo === 'function' ? def.undo : null,
    });
    _extCaps.set(key, entry);
    for (const part of parts) {
        _extMethods.set(`${ns}.${part}`, Object.freeze(Object.assign({ cap: key, namespace: ns, part, fullName: `${ns}.${part}` }, methodSpecs[part])));
    }
    return entry;
}

/** Unregister a previously registered extension capability (returns true if removed). */
export function unregisterAppCapability(name) {
    const key = typeof name === 'string' ? name.trim().toLowerCase() : '';
    const prev = _extCaps.get(key);
    if (!prev) return false;
    _extCaps.delete(key);
    for (const fm of prev.methods) _extMethods.delete(fm);
    return true;
}

/** List all built-in and registered capability definitions. */
export function listCapabilities() {
    const out = [];
    for (const k of KNOWN_APP_CAPABILITIES) {
        if (_extCaps.has(k)) out.push(_extCaps.get(k));
        else if (hasOwn(CAPABILITY_DEFS, k)) out.push(CAPABILITY_DEFS[k]);
    }
    for (const [k, v] of _extCaps.entries()) {
        if (!KNOWN_APP_CAPABILITIES.includes(k)) out.push(v);
    }
    return out;
}

/** Return dynamic shim namespace descriptors for `customAppDoc`. */
export function listCapabilityNamespaces() {
    return [..._extCaps.values()].map(c => ({ name: c.key, namespace: c.namespace, methods: c.methodParts.slice() }));
}

/* ---------- JSON / payload sanitization ---------- */

const _utf8Encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;
/** Compute UTF-8 byte length of a string. */
export function utf8ByteLength(str) {
    const s = String(str == null ? '' : str);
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

/**
 * Recursively detect prototype-pollution keys, circular refs, excess depth,
 * non-plain objects, or exponential shared-reference DAGs using a shared node/char budget.
 */
export function findUnsafePayloadKey(val, depth = 0, seen = new WeakSet(), budget = null) {
    const b = (budget && typeof budget === 'object') ? budget : {};
    if (b.nodes === undefined) b.nodes = 0;
    if (b.chars === undefined) b.chars = 0;
    if (b.maxNodes === undefined) b.maxNodes = 4096;
    if (b.maxChars === undefined) b.maxChars = MAX_PAYLOAD_BYTES;
    if (b.maxDepth === undefined) b.maxDepth = 16;
    if (b.maxArray === undefined) b.maxArray = 200;
    if (b.maxKeys === undefined) b.maxKeys = 100;
    if (++b.nodes > b.maxNodes) return '(max-nodes-exceeded)';
    if (val === null || val === undefined) {
        b.chars += 4;
        return b.chars > b.maxChars ? '(max-size-exceeded)' : null;
    }
    const t = typeof val;
    if (t === 'string') {
        b.chars += val.length + 2;
        return b.chars > b.maxChars ? '(max-size-exceeded)' : null;
    }
    if (t === 'boolean') {
        b.chars += val ? 4 : 5;
        return b.chars > b.maxChars ? '(max-size-exceeded)' : null;
    }
    if (t === 'number') {
        if (!Number.isFinite(val)) return '(non-finite-number)';
        b.chars += 1;
        return b.chars > b.maxChars ? '(max-size-exceeded)' : null;
    }
    if (t !== 'object') return `(unsupported-${t})`;
    if (depth > b.maxDepth) return '(max-depth-exceeded)';
    if (seen.has(val)) return '(circular-reference)';
    b.chars += 2;
    if (b.chars > b.maxChars) return '(max-size-exceeded)';
    seen.add(val);
    if (Array.isArray(val)) {
        if (val.length > b.maxArray) { seen.delete(val); return '(array-too-large)'; }
        for (let i = 0; i < val.length; i++) {
            if (i > 0 && ++b.chars > b.maxChars) { seen.delete(val); return '(max-size-exceeded)'; }
            const hit = findUnsafePayloadKey(val[i], depth + 1, seen, b);
            if (hit) { seen.delete(val); return hit; }
        }
        seen.delete(val);
        return null;
    }
    if (!isPlain(val)) { seen.delete(val); return '(non-plain-object)'; }
    const keys = Object.getOwnPropertyNames(val);
    if (keys.length > b.maxKeys) { seen.delete(val); return '(too-many-keys)'; }
    for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (!b.allowBadKeys && BAD_KEYS.has(k)) { seen.delete(val); return k; }
        b.chars += k.length + 3 + (i > 0 ? 1 : 0);
        if (b.chars > b.maxChars) { seen.delete(val); return '(max-size-exceeded)'; }
        const desc = Object.getOwnPropertyDescriptor(val, k);
        if (desc && (desc.get || desc.set)) { seen.delete(val); return '(accessor-property)'; }
        const hit = findUnsafePayloadKey(desc ? desc.value : val[k], depth + 1, seen, b);
        if (hit) { seen.delete(val); return hit; }
    }
    seen.delete(val);
    return null;
}

/** Recursively strip prototype-pollution own keys from a parsed JSON value in place. */
export function sanitizeJsonValue(val, seen = new WeakSet(), depth = 0) {
    if (!val || typeof val !== 'object' || seen.has(val)) return val;
    if (depth > 32) return null;
    seen.add(val);
    if (Array.isArray(val)) {
        for (let i = 0; i < val.length; i++) val[i] = sanitizeJsonValue(val[i], seen, depth + 1);
        return val;
    }
    if (!isPlain(val)) return null;
    for (const k of Object.getOwnPropertyNames(val)) {
        if (BAD_KEYS.has(k)) delete val[k];
        else val[k] = sanitizeJsonValue(val[k], seen, depth + 1);
    }
    return val;
}

/** Validate and deep-clone an incoming RPC payload (rejecting prototype keys, DAG bombs, and oversized objects). */
export function validateRawPayload(raw, { maxBytes = MAX_PAYLOAD_BYTES, maxNodes = 4096 } = {}) {
    const input = raw === undefined || raw === null ? {} : raw;
    if (!isPlain(input)) {
        return { ok: false, code: 'invalid_payload', error: 'Payload must be a plain object.' };
    }
    const bad = findUnsafePayloadKey(input, 0, new WeakSet(), { nodes: 0, chars: 0, maxNodes, maxChars: maxBytes });
    if (bad) {
        return { ok: false, code: 'invalid_payload', error: `Payload rejected due to unsafe key or value: ${bad}.` };
    }
    let serialized;
    try { serialized = JSON.stringify(input); } catch (e) {
        return { ok: false, code: 'invalid_payload', error: 'Payload could not be serialized.' };
    }
    if (typeof serialized !== 'string' || serialized.length > maxBytes || utf8ByteLength(serialized) > maxBytes) {
        return { ok: false, code: 'invalid_payload', error: `Payload exceeds maximum size of ${Math.round(maxBytes / 1024)} KB.` };
    }
    let parsed;
    try { parsed = JSON.parse(serialized); } catch (e) {
        return { ok: false, code: 'invalid_payload', error: 'Payload could not be parsed.' };
    }
    const badAfter = findUnsafePayloadKey(parsed, 0, new WeakSet(), { nodes: 0, chars: 0, maxNodes, maxChars: maxBytes });
    if (badAfter) {
        return { ok: false, code: 'invalid_payload', error: `Payload rejected due to unsafe key: ${badAfter}.` };
    }
    return { ok: true, value: sanitizeJsonValue(parsed) };
}

/** Validate, bound-check (DAG + UTF-8 bytes), and clone an incoming `PHX.save` state value. */
export function validateAppState(raw, { maxBytes = MAX_APP_STATE_BYTES, maxNodes = 8192 } = {}) {
    if (raw === undefined) return { ok: false, code: 'invalid_payload', error: 'State is undefined.' };
    const bad = findUnsafePayloadKey(raw, 0, new WeakSet(), {
        nodes: 0, chars: 0, maxNodes, maxChars: maxBytes, maxDepth: 24, maxArray: 4096, maxKeys: 2048,
    });
    if (bad) return { ok: false, code: 'invalid_payload', error: `State rejected: ${bad}.` };
    let serialized;
    try { serialized = JSON.stringify(raw); } catch (e) {
        return { ok: false, code: 'invalid_payload', error: 'State could not be serialized.' };
    }
    if (typeof serialized !== 'string' || serialized.length > maxBytes) {
        return { ok: false, code: 'invalid_payload', error: 'State exceeds maximum size.' };
    }
    const bytes = utf8ByteLength(serialized);
    if (bytes > maxBytes) {
        return { ok: false, code: 'invalid_payload', error: 'State exceeds maximum size.' };
    }
    let parsed;
    try { parsed = JSON.parse(serialized); } catch (e) {
        return { ok: false, code: 'invalid_payload', error: 'State could not be parsed.' };
    }
    return { ok: true, value: sanitizeJsonValue(parsed), bytes };
}

/** Validate and normalize an app ID (rejects prototype keys and unsafe characters). */
export function normalizeAppId(raw) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim();
    if (!s || BAD_KEYS.has(s) || !APP_ID_RE.test(s)) return '';
    return s;
}

/* ---------- permissions & limits ---------- */

export function normalizeAllowedFlags(list) {
    const out = [];
    const seen = new Set();
    for (const raw of Array.isArray(list) ? list : []) {
        if (typeof raw !== 'string') continue;
        const k = raw.trim();
        if (!k || BAD_KEYS.has(k) || !ALLOWED_FLAG_RE.test(k)) continue;
        if (k.startsWith('app:') || k.startsWith('fired:')) continue;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(k);
        if (out.length >= 50) break;
    }
    return out;
}

function clampInt(val, min, max, fallback) {
    if (val === undefined || val === null || val === '') return fallback;
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
}

/** Merge `DEFAULT_APP_LIMITS`, optional global `settings.apps`, and per-app `profile.limits`. */
export function normalizeAppLimits(raw, globalApps = null) {
    const g = isPlain(globalApps) ? globalApps : {};
    const gl = isPlain(g.limits) ? g.limits : g;
    const r = isPlain(raw) ? raw : {};
    const out = {};
    for (const [k, [min, max]] of Object.entries(APP_LIMIT_BOUNDS)) {
        const base = hasOwn(gl, k) ? clampInt(gl[k], min, max, DEFAULT_APP_LIMITS[k]) : DEFAULT_APP_LIMITS[k];
        out[k] = hasOwn(r, k) ? clampInt(r[k], min, max, base) : base;
    }
    const baseGesture = hasOwn(gl, 'requireUserGesture') ? gl.requireUserGesture !== false : DEFAULT_APP_LIMITS.requireUserGesture;
    out.requireUserGesture = hasOwn(r, 'requireUserGesture') ? r.requireUserGesture !== false : baseGesture;
    const gFlags = normalizeAllowedFlags(g.allowedFlags || gl.allowedFlags);
    const rFlags = normalizeAllowedFlags(r.allowedFlags);
    out.allowedFlags = normalizeAllowedFlags([...gFlags, ...rFlags]);
    return out;
}

/** Sanitize a partial per-app limits patch for storage in `m.appProfiles[appId].limits`. */
export function sanitizeAppLimitsPatch(patch, prev = null) {
    const out = isPlain(prev) ? Object.assign({}, prev) : {};
    for (const k of Object.keys(out)) {
        if (BAD_KEYS.has(k) || (!hasOwn(APP_LIMIT_BOUNDS, k) && k !== 'requireUserGesture' && k !== 'allowedFlags')) delete out[k];
    }
    if (!isPlain(patch)) return out;
    for (const [k, [min, max]] of Object.entries(APP_LIMIT_BOUNDS)) {
        if (!hasOwn(patch, k)) continue;
        if (patch[k] === null || patch[k] === '' || patch[k] === undefined) delete out[k];
        else out[k] = clampInt(patch[k], min, max, DEFAULT_APP_LIMITS[k]);
    }
    if (hasOwn(patch, 'requireUserGesture')) {
        if (patch.requireUserGesture === null || patch.requireUserGesture === undefined) delete out.requireUserGesture;
        else out.requireUserGesture = !!patch.requireUserGesture;
    }
    if (hasOwn(patch, 'allowedFlags')) {
        if (patch.allowedFlags === null || patch.allowedFlags === undefined) delete out.allowedFlags;
        else out.allowedFlags = normalizeAllowedFlags(patch.allowedFlags);
    }
    return out;
}

function profileOf(m, appId) {
    if (!m || !appId || BAD_KEYS.has(appId) || !isPlain(m.appProfiles)) return null;
    if (hasOwn(m.appProfiles, appId) && isPlain(m.appProfiles[appId])) return m.appProfiles[appId];
    return null;
}

/**
 * Resolve the effective `off | ask | allow` permission map for an app.
 * Imported apps (`profile.importedAt` / `profile.imported`) default ALL capabilities
 * (including `images`) to `ask` or `off` until explicitly granted by the user.
 */
export function resolveAppPermissions(m, appId, { imported = null } = {}) {
    const prof = profileOf(m, appId);
    const isImported = imported != null ? !!imported : !!(prof && (prof.importedAt || prof.imported === true));
    const stored = prof && isPlain(prof.permissions)
        ? sanitizePermissions(prof.permissions, { allowAllow: true })
        : {};
    const out = {};
    for (const def of listCapabilities()) {
        const dflt = isImported ? def.importedDefault : def.defaultMode;
        out[def.key] = hasOwn(stored, def.key) ? stored[def.key] : dflt;
    }
    return out;
}

/** Resolve effective limits for an app from memory and settings. */
export function resolveAppLimits(m, appId, settings = null) {
    const prof = profileOf(m, appId);
    const raw = prof && isPlain(prof.limits) ? prof.limits : null;
    const globalApps = settings && isPlain(settings.apps) ? settings.apps : null;
    return normalizeAppLimits(raw, globalApps);
}

/* ---------- rate limits & transient runtime state ---------- */

export function createBridgeRuntime() {
    return {
        ai: new Map(),            // appId -> { turnKey, count, lastAt }
        notify: new Map(),        // appId -> number[] timestamps
        feel: new Map(),          // `${appId}|${a}|${b}` -> { turnKey, deltas }
        pendingAsk: new Set(),    // appIds with an open permission prompt
        pendingPick: new Set(),   // appIds with an open image picker modal
        imgPending: [],           // in-flight { turn, day } app image generations
        writeChecks: new Map(),   // appId -> number[] timestamps
        blockedWrites: new Map(), // appId -> number[] timestamps
        imgCache: new Map(),      // absUrl -> Promise<string>
        consoleLog: [],           // recent bounded console entries from popout custom apps
    };
}

export function resetBridgeRuntime(rt) {
    if (!rt) return createBridgeRuntime();
    for (const k of ['ai', 'notify', 'feel', 'pendingAsk', 'pendingPick', 'writeChecks', 'blockedWrites', 'imgCache']) {
        if (rt[k] && typeof rt[k].clear === 'function') rt[k].clear();
        else rt[k] = (k === 'pendingAsk' || k === 'pendingPick') ? new Set() : new Map();
    }
    rt.imgPending = [];
    rt.consoleLog = [];
    return rt;
}

/**
 * Validate whether a user gesture is present for an AI/image call.
 * Fails closed when `hostGesture` is omitted or when an object `gesture` lacks a valid `ageMs`.
 * The host must have observed frame interaction (and active focus + `navigator.userActivation.isActive`
 * whenever the UserActivation API is available) so onload scripts, host clicks, and timers cannot spoof it.
 */
export function hasValidUserGesture(gesture, hostGesture = undefined) {
    let clientOk = false;
    if (gesture === true) {
        clientOk = true;
    } else if (isPlain(gesture) && gesture.active === true) {
        if (typeof gesture.ageMs === 'number' && Number.isFinite(gesture.ageMs) && gesture.ageMs >= 0 && gesture.ageMs <= GESTURE_MAX_AGE_MS) {
            clientOk = true;
        }
    }
    if (!clientOk) return false;
    if (hostGesture === true) return true;
    if (!isPlain(hostGesture)) return false;
    if (hostGesture.visible === false || hostGesture.interacted === false) return false;
    if (hostGesture.hasUserActivationApi === true) {
        return hostGesture.focused === true && hostGesture.interacted === true && hostGesture.userActivation === true;
    }
    if (hostGesture.userActivation === true) {
        return hostGesture.focused === true && hostGesture.interacted === true;
    }
    return hostGesture.activated === true;
}

function checkAiRate(rt, appId, limits, turnKey, nowMs) {
    if (limits.maxCallsPerTurn <= 0) {
        return { ok: false, code: 'rate_limited', error: 'AI calls are disabled for this app (maxCallsPerTurn is 0).' };
    }
    const rec = rt.ai.get(appId);
    if (!rec) return { ok: true };
    const count = rec.turnKey === turnKey ? rec.count : 0;
    if (count >= limits.maxCallsPerTurn) {
        return { ok: false, code: 'rate_limited', error: `App reached its limit of ${limits.maxCallsPerTurn} AI call(s) this turn.` };
    }
    const cdMs = Math.max(0, limits.cooldownSec) * 1000;
    if (cdMs > 0 && rec.lastAt > 0 && (nowMs - rec.lastAt) < cdMs) {
        const waitSec = Math.max(1, Math.ceil((cdMs - (nowMs - rec.lastAt)) / 1000));
        return { ok: false, code: 'cooldown', error: `Please wait ${waitSec}s before calling AI again from this app.` };
    }
    return { ok: true };
}

function consumeAiRate(rt, appId, turnKey, nowMs) {
    const prev = rt.ai.get(appId);
    const count = prev && prev.turnKey === turnKey ? prev.count + 1 : 1;
    rt.ai.set(appId, { turnKey, count, lastAt: nowMs });
}

function checkAndConsumeNotifyRate(rt, appId, limits, nowMs, consume = true) {
    if (limits.maxNotifyPerMin <= 0) {
        return { ok: false, code: 'rate_limited', error: 'Notifications are disabled for this app (maxNotifyPerMin is 0).' };
    }
    const cutoff = nowMs - 60_000;
    const list = (rt.notify.get(appId) || []).filter(ts => ts > cutoff);
    if (list.length >= limits.maxNotifyPerMin) {
        rt.notify.set(appId, list);
        return { ok: false, code: 'rate_limited', error: `Notification limit reached (${limits.maxNotifyPerMin}/min).` };
    }
    if (consume) {
        list.push(nowMs);
        rt.notify.set(appId, list);
    }
    return { ok: true };
}

function checkWriteProbeRate(rt, appId, nowMs) {
    if (!rt.writeChecks) rt.writeChecks = new Map();
    if (!rt.blockedWrites) rt.blockedWrites = new Map();
    const cutoff = nowMs - 60_000;
    const blocked = (rt.blockedWrites.get(appId) || []).filter(ts => ts > cutoff);
    rt.blockedWrites.set(appId, blocked);
    if (blocked.length >= MAX_BLOCKED_WRITES_PER_MIN) {
        return { ok: false, code: 'rate_limited', error: 'Too many rejected writes from this app. Please wait before trying again.' };
    }
    const checks = (rt.writeChecks.get(appId) || []).filter(ts => ts > cutoff);
    if (checks.length >= MAX_WRITE_CHECKS_PER_MIN) {
        rt.writeChecks.set(appId, checks);
        return { ok: false, code: 'rate_limited', error: 'Write rate limit reached for this app.' };
    }
    checks.push(nowMs);
    rt.writeChecks.set(appId, checks);
    return { ok: true };
}

function rejectAppWrite(rt, appId, nowMs) {
    if (!rt.blockedWrites) rt.blockedWrites = new Map();
    const cutoff = nowMs - 60_000;
    const blocked = (rt.blockedWrites.get(appId) || []).filter(ts => ts > cutoff);
    blocked.push(nowMs);
    rt.blockedWrites.set(appId, blocked);
    return { ok: false, code: 'invalid_payload', error: 'Content could not be accepted.' };
}

/* ---------- local image safety, allowlist & relay ---------- */

/** Sniff the MIME type of a raster image buffer from its magic bytes (PNG/JPEG/GIF/WebP/AVIF/BMP). */
export function detectRasterMime(buf) {
    if (!buf) return '';
    const bytes = buf instanceof Uint8Array ? buf : (ArrayBuffer.isView(buf) ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : new Uint8Array(buf));
    const n = bytes.length;
    if (n >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
    if (n >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (n >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) return 'image/gif';
    if (n >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
    if (n >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
        const br = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
        if (br === 'avif' || br === 'avis' || br === 'mif1') return 'image/avif';
    }
    if (n >= 14 && bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
    return '';
}

/** Validate a raster `data:image/...;base64,...` URL (never SVG or HTML; verifies size and magic bytes). */
export function isSafeRasterDataUrl(raw) {
    if (typeof raw !== 'string' || raw.length > MAX_RELAY_IMAGE_BYTES * 2 || !RASTER_DATA_URL_RE.test(raw)) return false;
    const comma = raw.indexOf(',');
    if (comma < 0) return false;
    const declared = raw.slice(5, comma).split(';')[0].trim().toLowerCase().replace(/^image\/jpg$/, 'image/jpeg');
    const b64 = raw.slice(comma + 1);
    if (!b64 || b64.length % 4 !== 0) return false;
    const pad = b64.endsWith('==') ? 2 : (b64.endsWith('=') ? 1 : 0);
    const estBytes = (b64.length / 4) * 3 - pad;
    if (estBytes <= 0 || estBytes > MAX_RELAY_IMAGE_BYTES) return false;
    const headB64 = b64.slice(0, Math.min(24, b64.length));
    let bin = '';
    try { bin = atob(headB64); } catch (e) { return false; }
    const head = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) head[i] = bin.charCodeAt(i);
    return detectRasterMime(head) === declared;
}

/**
 * Validate a relative path pointing strictly inside the extension's own `assets/` directory.
 * Rejects `..`, `.`, backslashes, percent-encoding, query/hash, null bytes, leading `/`,
 * arbitrary paths outside `assets/`, and non-raster/SVG extensions.
 */
export function isSafeExtensionAssetPath(relPath) {
    if (typeof relPath !== 'string') return false;
    const s = relPath.trim();
    if (!s || s.length > 260) return false;
    if (/[\u0000-\u001f\u007f\\%?#:]/.test(s)) return false;
    if (s.startsWith('/') || s.includes('..') || s.includes('//')) return false;
    if (!s.startsWith('assets/')) return false;
    const segs = s.split('/');
    if (segs.length < 2 || segs.length > 5) return false;
    for (let i = 1; i < segs.length; i++) {
        const seg = segs[i];
        if (!seg || seg === '.' || seg === '..' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}$/.test(seg)) return false;
    }
    return RASTER_EXT_RE.test(s) && !/\.svgz?$/i.test(s);
}

/**
 * Validate a same-origin (or relative) raster image URL.
 * Rejects traversal (`..`, `\\`, `%2e`, `%2f`, `%5c`, `%00`), `/proxy`, SVG, and non-http(s) schemes.
 */
export function isSafeRasterUrl(raw, { origin = '', allowThumbnail = false } = {}) {
    if (typeof raw !== 'string') return false;
    const s = raw.trim();
    if (!s || s.length > 2048) return false;
    if (TRAVERSAL_RAW_RE.test(s)) return false;
    if (s.startsWith('//')) return false;
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s);
    if (hasScheme && !/^https?:/i.test(s)) return false;
    const hasOrigin = typeof origin === 'string' && /^https?:/i.test(origin);
    if (hasScheme && !hasOrigin) return false;
    const base = hasOrigin ? origin : 'http://localhost';
    let u;
    try { u = new URL(s, base.endsWith('/') ? base : base + '/'); } catch (e) { return false; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (!u.origin || u.origin === 'null') return false;
    if (hasOrigin && u.origin !== origin) return false;
    if (/^\/proxy(\/|$)/i.test(u.pathname)) return false;
    let decPath = '';
    let decSearch = '';
    try {
        decPath = decodeURIComponent(u.pathname);
        decSearch = decodeURIComponent(u.search || '');
    } catch (e) { return false; }
    if (/[\u0000-\u001f\u007f\\%]|\.\./.test(decPath) || /[\u0000-\u001f\u007f\\%]|\.\./.test(decSearch)) return false;
    if (/\.svgz?(?:$|[?#&/])/i.test(decPath) || /\.svgz?(?:$|[?#&/])/i.test(decSearch)) return false;
    if (allowThumbnail && u.pathname === '/thumbnail') {
        const file = u.searchParams.get('file') || '';
        if (!file || /[/\\]|\.\.|[\u0000-\u001f\u007f%]/.test(file)) return false;
        return RASTER_EXT_RE.test(file);
    }
    return RASTER_EXT_RE.test(decPath);
}

/** Check whether a URL/key resides directly inside `PhoneSim_chat_<chatId>` or `PhoneSim_library`. */
export function isAllowedMediaPath(rawUrl, chatId = '', origin = '') {
    if (!isSafeRasterUrl(rawUrl, { origin })) return false;
    const base = origin && /^https?:/i.test(origin) ? origin : 'http://localhost';
    let u;
    try { u = new URL(String(rawUrl).trim(), base.endsWith('/') ? base : base + '/'); } catch (e) { return false; }
    if (u.search || u.hash) return false;
    if (!/^\/user\/images\//.test(u.pathname)) return false;
    const pk = splitKey(u.pathname);
    if (!pk || !pk.folder || !pk.file) return false;
    if (/[/\\]|\.\.|[\u0000-\u001f\u007f%]/.test(pk.folder) || /[/\\]|\.\.|[\u0000-\u001f\u007f%]/.test(pk.file)) return false;
    if (!RASTER_EXT_RE.test(pk.file)) return false;
    if (pk.folder === LIB_FOLDER) return true;
    if (pk.folder.startsWith(CHAT_PREFIX)) {
        return isSafeChatId(chatId) && pk.folder === chatFolder(chatId);
    }
    return false;
}

function toAbsUrl(raw, origin = '') {
    const base = origin && /^https?:/i.test(origin) ? origin : 'http://localhost';
    try { return new URL(String(raw).trim(), base.endsWith('/') ? base : base + '/').href; } catch (e) { return ''; }
}

function extractItemAppId(it) {
    if (!it || typeof it !== 'object') return '';
    if (typeof it.appId === 'string' && it.appId.trim()) return it.appId.trim();
    if (it.source && typeof it.source === 'object' && typeof it.source.appId === 'string' && it.source.appId.trim()) {
        return it.source.appId.trim();
    }
    for (const tg of Array.isArray(it.tags) ? it.tags : []) {
        const s = String(tg || '').trim();
        if (s.startsWith('apps/')) return s.slice(5);
        if (s.startsWith('app:')) return s.slice(4);
    }
    return '';
}

function sameAppId(a, b) {
    if (!a || !b) return false;
    const na = String(a).trim().replace(/^x-/, '').toLowerCase();
    const nb = String(b).trim().replace(/^x-/, '').toLowerCase();
    return !!na && na === nb;
}

function viewerHasLink(cast, viewerId, otherId) {
    if (!cast || !viewerId || !otherId || !hasOwn(cast, viewerId)) return false;
    const v = cast[viewerId];
    if (!v || typeof v !== 'object') return false;
    if (v.num && hasOwn(v.num, otherId) && v.num[otherId]) return true;
    if (v.rel && hasOwn(v.rel, otherId) && v.rel[otherId]) return true;
    if (v.nick && hasOwn(v.nick, otherId) && v.nick[otherId]) return true;
    return false;
}

function isHiddenMystery(c, viewerId = '') {
    if (!c || typeof c !== 'object') return false;
    if (c.id === viewerId) return false;
    if (c.hideFromMe === true) return true;
    if (c.kind === 'mystery' && !(c.mystery && c.mystery.revealed)) return true;
    return false;
}

function textLeaksToViewer(text, cast, viewerId, hasSpoiler = null) {
    const s = String(text || '');
    if (!s.trim()) return false;
    if (cast && detectSecretLeaks(s, cast, { audience: viewerId ? [viewerId] : [], isPublic: !viewerId }).length > 0) return true;
    if (typeof hasSpoiler === 'function' && hasSpoiler(s)) return true;
    return false;
}

/**
 * Collect `pictureGate`-approved, `viewer`-scoped local raster images from
 * `PhoneSim_chat_<chatId>`, `PhoneSim_library`, app-scoped assets, and strictly
 * allowlisted static extension `assets/` files.
 */
export function collectAllowedAppImages({
    items = [],
    memImages = null,
    storeItems = null,
    storeRedirects = null,
    storeAliases = null,
    photoState = null,
    renamedIds = null,
    mergedIds = null,
    storeChatKey = '',
    storeLegacyKey = '',
    mediaReady = true,
    storeLoaded = true,
    viewer = '',
    appId = '',
    chatId = '',
    cast = null,
    pictureGate = null,
    hasSpoiler = null,
    neverMap = null,
    origin = '',
    extBase = '',
    extensionAssets = STATIC_EXTENSION_ASSETS,
} = {}) {
    const out = [];
    const seenUrls = new Set();
    const examinedUrls = new Set();
    const examinedKeys = new Set();
    const examinedIds = new Set();
    const viewerId = typeof viewer === 'string' ? viewer.trim() : '';
    const gate = typeof pictureGate === 'function' ? pictureGate : (() => ({ ok: false, why: 'no gate' }));
    const castObj = cast && typeof cast === 'object' ? cast : {};
    const memView = {
        cast: castObj,
        photoState: isPlain(photoState) ? photoState : null,
        renamedIds: isPlain(renamedIds) ? renamedIds : null,
        mergedIds: isPlain(mergedIds) ? mergedIds : null,
    };
    const revAliases = new Map();
    if (isPlain(storeAliases)) {
        for (const [alias, target] of Object.entries(storeAliases)) {
            if (!alias || BAD_KEYS.has(alias) || typeof target !== 'string' || !target || BAD_KEYS.has(target)) continue;
            let tk = target.trim();
            const hops = new Set([alias]);
            for (let i = 0; i < 4 && !hops.has(tk) && !BAD_KEYS.has(tk) && hasOwn(storeAliases, tk) && typeof storeAliases[tk] === 'string' && storeAliases[tk].trim(); i++) {
                hops.add(tk);
                tk = storeAliases[tk].trim();
            }
            const arr = revAliases.get(tk) || [];
            arr.push(alias);
            revAliases.set(tk, arr);
        }
    }
    const stripImg = s => String(s || '').replace(/^.*?\/user\/images\//i, '').replace(/^user\/images\//i, '');
    const recordExamined = (rawUrl, rawKey, rawId, rawAssetId = '', rawAliases = null) => {
        const addPath = cand => {
            const c = String(cand || '').split('?')[0].split('#')[0].trim();
            if (!c) return;
            examinedKeys.add(c);
            const rel = stripImg(c);
            if (rel) examinedKeys.add(rel);
            const pk = splitKey(rel) || splitKey(c);
            if (pk && pk.folder && pk.file) {
                const ck = keyOf(pk.folder, pk.file);
                examinedKeys.add(ck);
                const cAbs = toAbsUrl(ck, origin);
                if (cAbs) examinedUrls.add(cAbs);
            }
            const a = toAbsUrl(c, origin);
            if (a) examinedUrls.add(a);
        };
        const addId = cand => {
            const id = String(cand || '').trim();
            if (id) { examinedIds.add(id); examinedIds.add(id.toLowerCase()); }
        };
        addPath(rawUrl);
        addPath(rawKey);
        addId(rawId);
        addId(rawAssetId);
        if (Array.isArray(rawAliases)) {
            for (const al of rawAliases) {
                if (typeof al !== 'string') continue;
                const s = al.trim();
                if (!s || BAD_KEYS.has(s)) continue;
                addId(s);
                if (s.includes('/')) addPath(s);
            }
        }
    };

    const consider = it => {
        if (!it || typeof it !== 'object') return;
        const rawUrl = String(it.url || it.key || '').trim();
        const rawKey = String(it.key || rawUrl).trim();
        const rawId = String(it.id || '').trim();
        const rawAssetId = typeof it.assetId === 'string' ? cleanLine(it.assetId, 72) : '';
        const extraAliases = [];
        if (revAliases.size) {
            for (const tk of [rawAssetId, rawKey, rawId, rawUrl]) {
                if (tk && revAliases.has(tk)) extraAliases.push(...revAliases.get(tk));
            }
        }
        const allAliases = [...(Array.isArray(it.aliases) ? it.aliases : []), ...extraAliases];
        const preAbs = rawUrl ? toAbsUrl(rawUrl.split('?')[0].split('#')[0], origin) : '';
        const wasExamined = !!(preAbs && examinedUrls.has(preAbs));
        // Record before any rejection so fallback records (e.g. memImages) cannot resurrect rejected items.
        recordExamined(rawUrl, rawKey, rawId, rawAssetId, allAliases);
        if (wasExamined) return;
        if (it.dupOf || it.hidden || it.notHere || it.kind === 'ignore' || it.circuit === 'other') return;
        if (!rawUrl || !isAllowedMediaPath(rawUrl, chatId, origin)) return;
        const abs = toAbsUrl(rawUrl, origin);
        if (!abs || seenUrls.has(abs)) return;

        // Owner/mystery check (resolves immutable ownerUid dynamically across rekey/merge; fails closed on deleted UID)
        const ownerId = resolveAssetOwner(it, memView);
        if (ownerId && ownerId !== 'shared' && hasOwn(castObj, ownerId) && isHiddenMystery(castObj[ownerId], viewerId)) {
            return;
        }

        // pictureGate check (both render and ai so private-share + event holds + neverMap + notBefore all apply)
        const gateOpts = Object.assign({ isPublic: !viewerId }, neverMap ? { neverMap } : {});
        const gRender = gate(it, viewerId || null, 'render', gateOpts);
        if (!gRender || !gRender.ok) return;
        const gAi = gate(it, viewerId || null, 'ai', gateOpts);
        if (!gAi || !gAi.ok) return;

        // Private/friends scoping: fail closed when owner is missing on a private/friends record
        const holds = !!(viewerId && (ownerId === viewerId || effectiveHolderIds(it, memView).has(viewerId)));
        if (it.share === 'private' && (!ownerId || (ownerId !== 'shared' && !holds))) return;
        if (it.share === 'friends' && ownerId !== 'shared' && !holds) {
            if (!ownerId || !viewerId || !viewerHasLink(castObj, viewerId, ownerId)) return;
        }

        // App-scoped asset isolation (private/non-public assets of another app stay out of this app)
        const itemAppId = extractItemAppId(it);
        if (appId && itemAppId && !sameAppId(itemAppId, appId) && it.share !== 'public') return;

        // Never leak unrevealed secret names or hidden spoilers embedded in filename/key/id/name/assetId
        const leaksToken = (s, sepRe = /[_-]+/g) => {
            if (!s) return false;
            if (textLeaksToViewer(s, castObj, viewerId, hasSpoiler)) return true;
            const flat = s.replace(sepRe, ' ');
            return flat !== s && textLeaksToViewer(flat, castObj, viewerId, hasSpoiler);
        };
        const pk = splitKey(stripImg(rawUrl)) || splitKey(rawUrl);
        const fileStem = pk ? pk.file.replace(RASTER_EXT_RE, '') : '';
        if (leaksToken(fileStem)) return;
        if (leaksToken(rawId)) return;
        const key = rawKey;
        let decKey = key;
        try { decKey = decodeURIComponent(key); } catch (e) { return; }
        if (leaksToken(decKey.replace(RASTER_EXT_RE, ''), /[_/.-]+/g)) return;

        const rawDesc = cleanLine(it.desc || '', 240);
        const desc = textLeaksToViewer(rawDesc, castObj, viewerId, hasSpoiler) ? (String(it.kind || 'image')) : rawDesc;
        const tags = (Array.isArray(it.tags) ? it.tags : [])
            .map(t => cleanLine(t, 48))
            .filter(t => t && !leaksToken(t))
            .slice(0, 12);
        const assetId = (rawAssetId && !leaksToken(rawAssetId)) ? rawAssetId : '';
        const aliases = [...new Set(allAliases
            .map(a => cleanLine(a, 200))
            .filter(a => {
                if (!a || BAD_KEYS.has(a)) return false;
                let dec = '';
                try { dec = decodeURIComponent(a); } catch (e) { return false; }
                if (leaksToken(a, /[_/.-]+/g)) return false;
                return !leaksToken(dec.replace(RASTER_EXT_RE, ''), /[_/.-]+/g);
            }))]
            .slice(0, 32);
        const rawName = cleanLine(it.name || (pk ? pk.file : ''), 120);
        const name = (rawName && leaksToken(rawName.replace(RASTER_EXT_RE, '')))
            ? cleanLine(pk ? pk.file : '', 120)
            : rawName;

        seenUrls.add(abs);
        out.push({
            id: rawId || assetId || key,
            assetId,
            key,
            name,
            aliases,
            kind: String(it.kind || 'photo'),
            desc,
            owner: ownerId || 'shared',
            tags,
            appId: itemAppId,
            url: abs,
            share: String(it.share || 'public'),
        });
    };

    for (const it of Array.isArray(items) ? items : []) {
        consider(it);
        if (out.length >= MAX_ALLOW_IMGS) break;
    }
    const canReadMemImages = isPlain(memImages) && (mediaReady || storeLoaded);
    if (canReadMemImages && out.length < MAX_ALLOW_IMGS) {
        const redirects = isPlain(storeRedirects) ? storeRedirects : null;
        const aliasMap = isPlain(storeAliases) ? storeAliases : null;
        const stMap = isPlain(storeItems) ? storeItems : null;
        const stByAssetId = new Map();
        if (stMap) {
            for (const [sk, sv] of Object.entries(stMap)) {
                if (BAD_KEYS.has(sk) || !isPlain(sv) || typeof sv.assetId !== 'string' || !sv.assetId) continue;
                const al = sv.assetId.trim().toLowerCase();
                const spk = splitKey(stripImg(sk)) || splitKey(sk);
                const isChatKey = !!(spk && spk.folder.startsWith(CHAT_PREFIX));
                if (!stByAssetId.has(al) || isChatKey) stByAssetId.set(al, sk);
            }
        }
        const pickMap = (map, cands, hops) => {
            if (!map) return '';
            for (const k of cands) {
                if (!k || BAD_KEYS.has(k) || !hasOwn(map, k) || typeof map[k] !== 'string') continue;
                const v = map[k].trim();
                if (v && !BAD_KEYS.has(v) && (!hops || !hops.has(v))) return v;
            }
            return '';
        };
        for (const [id, rec] of Object.entries(memImages)) {
            if (BAD_KEYS.has(id) || !isPlain(rec) || !rec.url) continue;
            let cleanUrl = String(rec.url).split('?')[0].split('#')[0].trim();
            let relKey = stripImg(cleanUrl);
            let pk = splitKey(relKey) || splitKey(cleanUrl);
            let canonKey = pk ? keyOf(pk.folder, pk.file) : '';
            let resolvedAssetId = typeof rec.assetId === 'string' ? rec.assetId.trim() : '';
            let curId = id.trim();
            if (redirects || aliasMap) {
                const hops = new Set();
                for (let hop = 0; hop < 6; hop++) {
                    const next = pickMap(redirects, [cleanUrl, relKey, canonKey], hops)
                        || pickMap(aliasMap, [cleanUrl, relKey, canonKey, curId, curId.toLowerCase(), resolvedAssetId, resolvedAssetId.toLowerCase()], hops);
                    if (!next || BAD_KEYS.has(next) || hops.has(next)) break;
                    hops.add(next);
                    const trimmed = next.split('?')[0].split('#')[0].trim();
                    if (trimmed.includes('/')) {
                        cleanUrl = trimmed;
                        relKey = stripImg(cleanUrl);
                        pk = splitKey(relKey) || splitKey(cleanUrl);
                        canonKey = pk ? keyOf(pk.folder, pk.file) : '';
                    } else {
                        curId = trimmed;
                        if (/^img_[0-9a-f]{8,64}$/i.test(trimmed)) resolvedAssetId = trimmed;
                        const mappedKey = stByAssetId.get(trimmed.toLowerCase());
                        if (mappedKey && !hops.has(mappedKey)) {
                            hops.add(mappedKey);
                            cleanUrl = mappedKey.split('?')[0].split('#')[0].trim();
                            relKey = stripImg(cleanUrl);
                            pk = splitKey(relKey) || splitKey(cleanUrl);
                            canonKey = pk ? keyOf(pk.folder, pk.file) : '';
                        }
                    }
                }
            }
            if (!isAllowedMediaPath(cleanUrl, chatId, origin)) continue;
            const abs = toAbsUrl(cleanUrl, origin);
            if (!abs || examinedUrls.has(abs) || examinedKeys.has(cleanUrl) || (relKey && examinedKeys.has(relKey)) || (canonKey && examinedKeys.has(canonKey))
                || examinedIds.has(id.toLowerCase()) || (curId && examinedIds.has(curId.toLowerCase()))
                || (resolvedAssetId && examinedIds.has(resolvedAssetId.toLowerCase()))) continue;
            let dec = cleanUrl;
            try { dec = decodeURIComponent(cleanUrl); } catch (e) { continue; }
            let st = null;
            if (stMap) {
                for (const k of [cleanUrl, relKey, canonKey, dec]) {
                    if (k && !BAD_KEYS.has(k) && hasOwn(stMap, k) && isPlain(stMap[k])) { st = stMap[k]; break; }
                }
            }
            if (st) {
                const notInHere = Array.isArray(st.notIn) && ((storeChatKey && st.notIn.includes(storeChatKey)) || (storeLegacyKey && st.notIn.includes(storeLegacyKey)));
                const wrongChat = !!(st.chat && st.chat !== storeChatKey && (!storeLegacyKey || st.chat !== storeLegacyKey));
                if (st.kind === 'ignore' || st.hidden || st.notHere || st.dupOf || notInHere || wrongChat) {
                    recordExamined(cleanUrl, canonKey || cleanUrl, st.id || id, st.assetId || resolvedAssetId, st.aliases || rec.aliases || []);
                    continue;
                }
                if (st.id && examinedIds.has(String(st.id).trim().toLowerCase())) continue;
                if (st.assetId && examinedIds.has(String(st.assetId).trim().toLowerCase())) continue;
            }
            const evRole = pk && (/_events$/i.test(String(pk.folder || '')) || /(?:^|__)event(?:__|[-_])/i.test(String(pk.file || '')) || /^evt__/i.test(String(pk.file || ''))) ? 'event' : '';
            const stHasOwner = !!(st && (st.owner != null || hasOwn(st, 'ownerUid')));
            const effOwnerUid = String(stHasOwner ? (st.ownerUid || '') : (rec.ownerUid || '')).trim();
            const effOwner = String((st && st.owner != null ? st.owner : rec.owner) || '').trim();
            const effShare = String((st && st.share) || rec.share || 'private').trim();
            const effRole = String((st && st.role) || rec.role || evRole || '').trim();
            const folder = pk ? pk.folder : '';
            consider({
                id: (st && st.id) || id,
                assetId: (st && st.assetId) || resolvedAssetId || '',
                aliases: (st && Array.isArray(st.aliases)) ? st.aliases : (rec.aliases || []),
                key: canonKey || cleanUrl,
                url: cleanUrl,
                folder,
                circuit: folder === LIB_FOLDER ? 'library' : (folder.startsWith(CHAT_PREFIX) ? 'chat' : ''),
                owner: effOwner,
                ownerUid: effOwnerUid,
                subjects: (st && Array.isArray(st.subjects)) ? st.subjects : (rec.subjects || []),
                role: effRole,
                kind: (st && st.kind) || rec.kind || (rec.use === 'posts' ? 'post' : rec.use === 'news' ? 'news' : 'photo'),
                desc: (st && st.desc != null) ? st.desc : (rec.desc || ''),
                tags: (st && Array.isArray(st.tags)) ? st.tags : (rec.tags || []),
                share: effShare,
                appId: (st && st.appId) || rec.appId || '',
                source: (st && st.source) || rec.source || null,
                hidden: !!(rec.hidden || (st && st.hidden)),
                notHere: !!(rec.notHere || (st && st.notHere)),
                dupOf: (st && st.dupOf) || rec.dupOf || '',
                eventId: (st && st.eventId != null) ? st.eventId : (rec.eventId || ''),
                eventIds: (st && Array.isArray(st.eventIds)) ? st.eventIds : (rec.eventIds || []),
                triggers: (st && Array.isArray(st.triggers)) ? st.triggers : (Array.isArray(rec.triggers) ? rec.triggers : []),
                triggerMatch: (st && st.triggerMatch) || rec.triggerMatch || 'all',
                triggerAction: (st && st.triggerAction) || rec.triggerAction || '',
                offeredToAi: !!((st && st.offeredToAi) || rec.offeredToAi),
                revealState: (st && st.revealState) || rec.revealState || '',
                defaultRevealState: (st && st.defaultRevealState) || rec.defaultRevealState || '',
                never: (st && Array.isArray(st.never)) ? st.never : (rec.never || []),
                released: st && st.released !== undefined ? !!st.released : !!rec.released,
                notBefore: (st && st.notBefore != null) ? st.notBefore : (rec.notBefore || null),
                holders: (st && Array.isArray(st.holders)) ? st.holders : (rec.holders || []),
            });
            if (out.length >= MAX_ALLOW_IMGS) break;
        }
    }

    const cleanExtBase = String(extBase || '').trim().replace(/\/+$/, '');
    if (cleanExtBase && Array.isArray(extensionAssets) && out.length < MAX_ALLOW_IMGS) {
        for (const entry of extensionAssets) {
            const rel = typeof entry === 'string' ? entry : (isPlain(entry) ? entry.path : '');
            if (!isSafeExtensionAssetPath(rel)) continue;
            const full = `${cleanExtBase}/${rel}`;
            if (!isSafeRasterUrl(full, { origin })) continue;
            const abs = toAbsUrl(full, origin);
            if (!abs || seenUrls.has(abs)) continue;
            const file = rel.split('/').pop() || rel;
            const stem = file.replace(RASTER_EXT_RE, '');
            const id = isPlain(entry) && entry.id ? cleanLine(entry.id, 64) : `asset:${stem}`;
            const aliases = [rel, file, stem, ...(isPlain(entry) && Array.isArray(entry.aliases) ? entry.aliases.map(x => cleanLine(x, 80)) : [])].filter(Boolean);
            seenUrls.add(abs);
            out.push({
                id,
                assetId: isPlain(entry) && entry.assetId ? cleanLine(entry.assetId, 64) : '',
                key: rel,
                name: file,
                aliases: [...new Set(aliases)].slice(0, 16),
                kind: isPlain(entry) && entry.kind ? cleanLine(entry.kind, 32) : 'asset',
                desc: isPlain(entry) && entry.desc ? cleanLine(entry.desc, 160) : stem.replace(/[_-]+/g, ' '),
                owner: 'shared',
                tags: ['asset', ...(isPlain(entry) && Array.isArray(entry.tags) ? entry.tags.map(t => cleanLine(t, 40)).filter(Boolean) : [])].slice(0, 10),
                appId: isPlain(entry) && entry.appId ? cleanLine(entry.appId, 64) : '',
                url: abs,
                share: 'public',
            });
            if (out.length >= MAX_ALLOW_IMGS) break;
        }
    }

    return out;
}

/** Public metadata shape returned by `PHX.images.list`. */
export function publicImageMeta(it) {
    const row = {
        id: it.id,
        key: it.key,
        kind: it.kind,
        desc: it.desc,
        owner: it.owner,
        tags: Array.isArray(it.tags) ? it.tags.slice() : [],
        appId: it.appId || '',
        url: it.url,
    };
    if (it.assetId) row.assetId = it.assetId;
    return row;
}

/** Match an allowed image by `assetId`, `id`, `key`, `name`, `url`, or `aliases`. */
export function findAllowedAppImage(list, idOrKey, { origin = '' } = {}) {
    const q = typeof idOrKey === 'string' ? idOrKey.trim() : '';
    if (!q || !Array.isArray(list) || !list.length) return null;
    if (TRAVERSAL_RAW_RE.test(q)) return null;
    const qLow = q.toLowerCase();
    const qAbs = (q.startsWith('/') || /^https?:/i.test(q)) ? toAbsUrl(q, origin) : '';
    const keysOf = it => [it.assetId, it.id, it.key, it.name, it.url, ...(Array.isArray(it.aliases) ? it.aliases : [])].filter(Boolean);
    for (const it of list) {
        const ks = keysOf(it);
        if (ks.includes(q) || (qAbs && it.url === qAbs)) return it;
    }
    for (const it of list) {
        const ks = keysOf(it);
        if (ks.some(k => String(k).toLowerCase() === qLow)) return it;
    }
    return null;
}

function bytesToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
}

/**
 * Fetch and cache an allowlisted same-origin raster image as a `data:image/...;base64,...` URL.
 * Rejects SVG, HTML, oversized responses, traversal, and non-allowlisted URLs.
 */
export function relayAppImage(url, allowImgs, {
    origin = '',
    fetchFn = (typeof fetch === 'function' ? fetch : null),
    cache = null,
    maxBytes = MAX_RELAY_IMAGE_BYTES,
    allowThumbnail = true,
} = {}) {
    const effOrigin = origin || ((typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? location.origin : '');
    if (!effOrigin || typeof fetchFn !== 'function') return Promise.resolve('');
    if (!isSafeRasterUrl(url, { origin: effOrigin, allowThumbnail })) return Promise.resolve('');
    const abs = toAbsUrl(url, effOrigin);
    if (!abs) return Promise.resolve('');
    const allowed = allowImgs instanceof Set
        ? allowImgs
        : new Set((Array.isArray(allowImgs) ? allowImgs : []).map(x => toAbsUrl(typeof x === 'string' ? x : (x && x.url) || '', effOrigin)).filter(Boolean));
    if (!allowed.has(abs)) return Promise.resolve('');

    if (cache && cache.has(abs)) {
        const hit = cache.get(abs);
        cache.delete(abs);
        cache.set(abs, hit);
        return hit;
    }

    const job = Promise.resolve()
        .then(() => fetchFn(abs, { redirect: 'error' }))
        .then(async res => {
            if (!res || !res.ok || res.redirected || res.type === 'opaqueredirect') return '';
            let hdrType = '';
            if (res.headers && typeof res.headers.get === 'function') {
                const cl = Number(res.headers.get('content-length'));
                if (Number.isFinite(cl) && cl > maxBytes) return '';
                hdrType = String(res.headers.get('content-type') || '').trim();
                if (hdrType && !RASTER_MIME_RE.test(hdrType)) return '';
            }
            let bytes = null;
            let rawMime = hdrType;
            if (res.body && typeof res.body.getReader === 'function') {
                const reader = res.body.getReader();
                const chunks = [];
                let total = 0;
                while (true) {
                    const step = await reader.read();
                    if (!step || step.done) break;
                    const v = step.value;
                    const ch = v instanceof Uint8Array ? v : new Uint8Array(v.buffer || v, v.byteOffset || 0, v.byteLength != null ? v.byteLength : v.length);
                    total += ch.byteLength;
                    if (total > maxBytes) {
                        try { await reader.cancel(); } catch (e) { /* */ }
                        return '';
                    }
                    chunks.push(ch);
                }
                bytes = new Uint8Array(total);
                let off = 0;
                for (const ch of chunks) { bytes.set(ch, off); off += ch.byteLength; }
            } else if (typeof res.blob === 'function') {
                const blob = await res.blob();
                if (!blob) return '';
                if (Number.isFinite(blob.size) && blob.size > maxBytes) return '';
                rawMime = String(blob.type || hdrType || '').trim();
                if (!RASTER_MIME_RE.test(rawMime)) return '';
                const buf = await blob.arrayBuffer();
                if (!buf || buf.byteLength > maxBytes) return '';
                bytes = new Uint8Array(buf);
            } else {
                return '';
            }
            rawMime = String(rawMime || '').trim().toLowerCase();
            if (!RASTER_MIME_RE.test(rawMime)) return '';
            const cleanMime = rawMime.split(';')[0].trim().replace(/^image\/jpg$/, 'image/jpeg');
            const sniffed = detectRasterMime(bytes);
            if (!sniffed || sniffed !== cleanMime) return '';
            const dataUrl = `data:${cleanMime};base64,${bytesToBase64(bytes)}`;
            return isSafeRasterDataUrl(dataUrl) ? dataUrl : '';
        })
        .catch(() => '')
        .then(data => {
            if (!data && cache && cache.get(abs) === job) cache.delete(abs);
            return data;
        });

    if (cache) {
        while (cache.size >= MAX_RELAY_CACHE) {
            const oldest = cache.keys().next().value;
            cache.delete(oldest);
        }
        cache.set(abs, job);
    }
    return job;
}

/* ---------- flags, activity log & memory migration helpers ---------- */

export function resolveFlagName(appId, rawName, allowedFlags = []) {
    if (typeof rawName !== 'string') return { ok: false, code: 'invalid_payload', error: 'Flag name must be a string.' };
    const name = rawName.trim();
    if (!name || BAD_KEYS.has(name) || !FLAG_NAME_RE.test(name)) {
        return { ok: false, code: 'invalid_payload', error: 'Invalid flag name.' };
    }
    const prefix = `app:${appId}:`;
    if (name.startsWith(prefix)) {
        const suffix = name.slice(prefix.length);
        if (!suffix || BAD_KEYS.has(suffix)) {
            return { ok: false, code: 'invalid_payload', error: 'Flag suffix cannot be empty or reserved.' };
        }
        return { ok: true, key: name, namespaced: true };
    }
    if (name.startsWith('app:')) {
        return { ok: false, code: 'forbidden', error: 'Cannot access another app\'s flag namespace.' };
    }
    if (Array.isArray(allowedFlags) && allowedFlags.includes(name)) {
        return { ok: true, key: name, namespaced: false };
    }
    return { ok: false, code: 'forbidden', error: `Flag must start with "${prefix}" or be listed in allowedFlags.` };
}

export function normalizeAppFlags(raw) {
    const out = {};
    if (!isPlain(raw)) return out;
    let count = 0;
    for (const k of Object.keys(raw)) {
        if (BAD_KEYS.has(k) || !FLAG_NAME_RE.test(k)) continue;
        const v = raw[k];
        if (typeof v === 'boolean') out[k] = v;
        else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
        else if (typeof v === 'string') out[k] = sliceSafeHead(v, MAX_FLAG_STR_LEN);
        else continue;
        if (++count >= 2000) break;
    }
    return out;
}

export function normalizeAppActivity(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const it of raw) {
        if (!isPlain(it)) continue;
        const appId = normalizeAppId(it.appId);
        const method = cleanLine(it.method, 80);
        if (!appId || !method) continue;
        const undoData = isPlain(it.undoData) && !findUnsafePayloadKey(it.undoData)
            ? sanitizeJsonValue(clone(it.undoData))
            : null;
        const row = {
            id: cleanLine(it.id, 64) || nextId('aa'),
            at: Number.isFinite(Number(it.at)) ? Math.round(Number(it.at)) : Date.now(),
            appId,
            appLabel: cleanLine(it.appLabel || appId.replace(/^x-/, ''), 40),
            owner: cleanLine(it.owner || '', 48),
            method,
            summary: cleanLine(it.summary || method, 240),
            undoable: !!(it.undoable && !it.undone && undoData),
            undone: !!it.undone,
            undoData: it.undone ? null : undoData,
        };
        if (it.tokens != null && Number.isFinite(Number(it.tokens))) row.tokens = Math.max(0, Math.round(Number(it.tokens)));
        if (it.appDeleted) row.appDeleted = true;
        out.push(row);
    }
    return out.slice(-MAX_APP_ACTIVITY);
}

export function isSubscriptionCadence(c) {
    return !!(c && typeof c === 'object' && (c.isSubscription || c.subscription || c.kind === 'newsletter' || c.kind === 'subscription'));
}

export function appSourceIdOf(x) {
    if (!x || !x.source || typeof x.source !== 'object') return '';
    return String(x.source.appId || x.source.app || '').trim();
}

function isBookingEvent(ev) {
    return !!(ev && ev.source && typeof ev.source === 'object' && (ev.source.kind === 'schedule' || (ev.source.id && String(ev.id || '').startsWith('app-'))));
}

export function recordAppActivity(m, entry) {
    if (!m || typeof m !== 'object') return null;
    if (!Array.isArray(m.appActivity)) m.appActivity = [];
    const row = {
        id: entry.id || nextId('aa'),
        at: Number.isFinite(Number(entry.at)) ? Math.round(Number(entry.at)) : Date.now(),
        appId: entry.appId,
        appLabel: cleanLine(entry.appLabel || entry.appId.replace(/^x-/, ''), 40),
        owner: String(entry.owner || ''),
        method: String(entry.method || ''),
        summary: cleanLine(entry.summary || entry.method, 240),
        undoable: !!(entry.undoable && entry.undoData),
        undone: false,
        undoData: entry.undoable && entry.undoData ? sanitizeJsonValue(clone(entry.undoData)) : null,
    };
    if (entry.tokens != null && Number.isFinite(Number(entry.tokens))) row.tokens = Math.max(0, Math.round(Number(entry.tokens)));
    m.appActivity.push(row);
    if (m.appActivity.length > MAX_APP_ACTIVITY) {
        m.appActivity = m.appActivity.slice(-MAX_APP_ACTIVITY);
    }
    return row;
}

export function getAppActivityList(m, { appId = '', limit = MAX_APP_ACTIVITY } = {}) {
    if (!m || !Array.isArray(m.appActivity)) return [];
    const key = appId ? normalizeAppId(appId) : '';
    const cap = Math.max(1, Math.min(MAX_APP_ACTIVITY, Math.round(Number(limit) || MAX_APP_ACTIVITY)));
    const rows = key ? m.appActivity.filter(x => x && x.appId === key) : m.appActivity.filter(Boolean);
    return rows.slice(-cap).reverse().map(x => {
        const out = {
            id: x.id, at: x.at, appId: x.appId, appLabel: x.appLabel, owner: x.owner,
            method: x.method, summary: x.summary, undoable: !!(x.undoable && !x.undone), undone: !!x.undone,
        };
        if (x.tokens != null) out.tokens = x.tokens;
        if (x.appDeleted) out.appDeleted = true;
        return out;
    });
}

/** Rewrite character IDs inside `m.appActivity` for `rekeyChar` and `mergeChar`. */
export function rewriteAppActivityChar(list, oldId, newId, { merge = false, swEventId = x => x, swTrig = null, keepHadRel = null, keepHadFeel = null, droppedScopedIds = null } = {}) {
    if (!Array.isArray(list) || !oldId || !newId || oldId === newId) return;
    const sw = v => (v === oldId ? newId : v);
    const swArr = arr => (Array.isArray(arr) ? [...new Set(arr.map(sw))] : arr);
    const swSrc = o => { if (o && o.source && typeof o.source === 'object' && o.source.owner) o.source.owner = sw(o.source.owner); };
    const isScopedId = s => typeof s === 'string' && (s.startsWith('app-') || s.startsWith('sub-'));
    const rewriteTrig = typeof swTrig === 'function' ? swTrig : t => {
        if (!t || typeof t !== 'object') return;
        for (const f of ['a', 'b', 'who', 'char']) if (typeof t[f] === 'string') t[f] = sw(t[f]);
        if (t.type === 'phone' && typeof t.to === 'string') t.to = sw(t.to);
        if (t.type === 'fired' && typeof t.id === 'string') t.id = swEventId(t.id);
        for (const f of ['ids', 'present', 'absent']) if (Array.isArray(t[f])) t[f] = swArr(t[f]);
    };
    const swKnowsList = arr => {
        if (!Array.isArray(arr)) return;
        arr.forEach(k => { if (k && typeof k === 'object') { if (Array.isArray(k.with)) k.with = swArr(k.with); swSrc(k); } });
    };
    const swRec = o => {
        if (!o || typeof o !== 'object') return;
        for (const f of ['owner', 'who', 'target', 'charId', 'from', 'a', 'b', 'outreachFrom']) {
            if (typeof o[f] === 'string') o[f] = sw(o[f]);
        }
        if (typeof o.evId === 'string') o.evId = swEventId(o.evId);
        if (isScopedId(o.id)) o.id = swEventId(o.id);
        for (const f of ['with', 'targets', 'knowers', 'parties', 'knowIds', 'excludeKnowers']) {
            if (Array.isArray(o[f])) o[f] = swArr(o[f]);
        }
        if (o.scope && o.scope.kind === 'profile') o.scope.id = sw(o.scope.id);
        if (o.conditions && typeof o.conditions === 'object') {
            for (const f of ['chars', 'present', 'absent']) if (Array.isArray(o.conditions[f])) o.conditions[f] = swArr(o.conditions[f]);
        }
        if (o.when && typeof o.when === 'object') {
            for (const f of ['present', 'absent']) if (Array.isArray(o.when[f])) o.when[f] = swArr(o.when[f]);
        }
        if (o.then && typeof o.then === 'object') {
            for (const f of ['from', 'sender', 'to']) if (typeof o.then[f] === 'string') o.then[f] = sw(o.then[f]);
            for (const f of ['whoIds', 'toIds', 'never', 'to', 'sendTo']) if (Array.isArray(o.then[f])) o.then[f] = swArr(o.then[f]);
            if (typeof o.then.eventId === 'string') o.then.eventId = swEventId(o.then.eventId);
        }
        if (Array.isArray(o.triggers)) o.triggers.forEach(rewriteTrig);
        swSrc(o);
    };
    for (const entry of list) {
        if (!entry || typeof entry !== 'object') continue;
        if (entry.owner) entry.owner = sw(entry.owner);
        const u = entry.undoData;
        if (!u || typeof u !== 'object') continue;
        if (merge && droppedScopedIds && ((u.evId && droppedScopedIds.has(u.evId)) || (u.id && droppedScopedIds.has(u.id)))) {
            entry.undoable = false;
            entry.undoData = null;
            continue;
        }
        const origA = u.a, origB = u.b;
        for (const f of ['owner', 'a', 'b', 'from', 'target', 'charId']) {
            if (typeof u[f] === 'string') u[f] = sw(u[f]);
        }
        if (u.kind === 'ext' && isPlain(u.data)) {
            for (const f of ['ownerId', 'owner', 'charId', 'target', 'from', 'peerId']) {
                if (typeof u.data[f] === 'string') u.data[f] = sw(u.data[f]);
            }
        }
        if (typeof u.evId === 'string') u.evId = swEventId(u.evId);
        if (isScopedId(u.id)) u.id = swEventId(u.id);
        if (u.prevItem) swRec(u.prevItem);
        if (u.prevEvent) swRec(u.prevEvent);
        if (u.prev) swRec(u.prev);
        if (u.prevThread) {
            swRec(u.prevThread);
            if (merge && Array.isArray(u.prevThread.parties) && u.prevThread.parties.length < 2) {
                u.prevThread = null;
                u.closedThreadId = '';
            }
        }
        swKnowsList(u.prevKnows);
        swKnowsList(u.evictedKnows);
        if (merge && u.kind === 'web') {
            if (u.a && u.a === u.b) {
                entry.undoable = false;
                entry.undoData = null;
            } else if (origA === oldId || origB === oldId) {
                const edgeKey = `${u.a}|${u.b}`;
                if (u.touchedRel && keepHadRel && keepHadRel.has(edgeKey)) {
                    u.touchedRel = false; delete u.hadRel; delete u.prevRel;
                }
                if (u.touchedFeel && keepHadFeel && keepHadFeel.has(edgeKey)) {
                    u.touchedFeel = false; delete u.hadFeel; delete u.prevFeel;
                }
                if (!u.touchedRel && !u.touchedFeel && !u.touchedNote && !u.createdThreadId && !u.closedThreadId) {
                    entry.undoable = false;
                    entry.undoData = null;
                }
            }
        }
    }
}

/** Clear/disable `m.appActivity` references when a character is deleted. */
export function pruneAppActivityChar(list, id) {
    if (!Array.isArray(list) || !id) return;
    const pruneKnows = arr => {
        if (!Array.isArray(arr)) return;
        for (const k of arr) {
            if (!k || typeof k !== 'object') continue;
            if (Array.isArray(k.with)) k.with = k.with.filter(x => x !== id);
            if (k.source && typeof k.source === 'object' && k.source.owner === id) k.source.owner = '';
        }
    };
    const pruneTriggers = trigs => trigs.filter(t => {
        if (!t || typeof t !== 'object') return false;
        if (t.a === id || t.b === id || t.who === id || t.char === id) return false;
        if (t.type === 'phone' && t.to === id) return false;
        for (const f of ['ids', 'present', 'absent']) {
            if (Array.isArray(t[f])) t[f] = t[f].filter(x => x !== id);
        }
        if ((t.type === 'present' || t.type === 'absent') && (!Array.isArray(t.ids) || !t.ids.length)) return false;
        return true;
    });
    for (const entry of list) {
        if (!entry || typeof entry !== 'object') continue;
        if (entry.owner === id) entry.owner = '';
        const u = entry.undoData;
        if (!u || typeof u !== 'object') continue;
        const hitsPrimary = [u.owner, u.a, u.b, u.from, u.target, u.charId].includes(id)
            || (u.prev && [u.prev.owner, u.prev.target, u.prev.who].includes(id))
            || (u.prevItem && [u.prevItem.owner, u.prevItem.charId].includes(id));
        const extHits = u.kind === 'ext' && isPlain(u.data)
            && [u.data.ownerId, u.data.owner, u.data.charId, u.data.target].includes(id);
        if (extHits || (hitsPrimary && ['web', 'lore', 'reply-dm', 'reply-mail', 'schedule', 'unschedule', 'subscribe', 'unsubscribe'].includes(u.kind))) {
            entry.undoable = false;
            entry.undoData = null;
            continue;
        }
        if (u.kind === 'ext' && isPlain(u.data)) {
            for (const f of ['from', 'peerId']) {
                if (u.data[f] === id) u.data[f] = '';
            }
        }
        for (const f of ['owner', 'a', 'b', 'from', 'target', 'charId']) {
            if (u[f] === id) u[f] = '';
        }
        pruneKnows(u.prevKnows);
        pruneKnows(u.evictedKnows);
        for (const rec of [u.prevItem, u.prevEvent, u.prev, u.prevThread]) {
            if (!rec || typeof rec !== 'object') continue;
            if (rec.source && rec.source.owner === id) rec.source.owner = '';
            if (rec.outreachFrom === id) rec.outreachFrom = '';
            if (rec.scope && rec.scope.kind === 'profile' && rec.scope.id === id) rec.scope.id = '';
            for (const f of ['with', 'targets', 'parties', 'knowIds', 'excludeKnowers']) {
                if (Array.isArray(rec[f])) rec[f] = rec[f].filter(x => x !== id);
            }
            if (rec.conditions && typeof rec.conditions === 'object') {
                for (const f of ['chars', 'present', 'absent']) {
                    if (Array.isArray(rec.conditions[f])) rec.conditions[f] = rec.conditions[f].filter(x => x !== id);
                }
            }
            if (rec.when && typeof rec.when === 'object') {
                for (const f of ['present', 'absent']) {
                    if (Array.isArray(rec.when[f])) rec.when[f] = rec.when[f].filter(x => x !== id);
                }
            }
            if (rec.then && typeof rec.then === 'object') {
                for (const f of ['from', 'sender', 'to']) if (rec.then[f] === id) rec.then[f] = '';
                for (const f of ['whoIds', 'toIds', 'never', 'to', 'sendTo']) {
                    if (Array.isArray(rec.then[f])) rec.then[f] = rec.then[f].filter(x => x !== id);
                }
            }
            if (Array.isArray(rec.triggers)) rec.triggers = pruneTriggers(rec.triggers);
            if (Array.isArray(rec.knowers) && rec.knowers.length) {
                rec.knowers = rec.knowers.filter(x => x !== id);
                if (!rec.knowers.length) rec.knowers = ['__none__'];
            }
        }
        if (u.prevThread && Array.isArray(u.prevThread.parties) && u.prevThread.parties.length < 2) {
            u.prevThread = null;
            u.closedThreadId = '';
        }
    }
}

/** Undo one recorded App Activity Log entry in place on `m`. */
export function undoAppActivityEntry(m, entryId, { host = null } = {}) {
    if (!m || !entryId || !Array.isArray(m.appActivity)) return { ok: false, code: 'not_found', error: 'Activity entry not found.' };
    const entry = m.appActivity.find(x => x && x.id === String(entryId));
    if (!entry) return { ok: false, code: 'not_found', error: 'Activity entry not found.' };
    if (entry.undone) return { ok: false, code: 'already_undone', error: 'This action was already undone.' };
    if (!entry.undoable || !isPlain(entry.undoData)) return { ok: false, code: 'not_undoable', error: 'This action cannot be undone.' };
    const u = entry.undoData;
    const isOwned = x => !!x && typeof x === 'object' && !!entry.appId && appSourceIdOf(x) === entry.appId;
    const mismatch = () => ({ ok: false, code: 'forbidden', error: 'Undo record ownership mismatch.' });
    const dropQueue = qid => {
        if (qid && Array.isArray(m.queue)) m.queue = m.queue.filter(q => !(q && q.id === qid && q.status === 'new' && isOwned(q)));
    };

    switch (u.kind) {
        case 'schedule':
        case 'unschedule': {
            if ((u.prevItem && !isOwned(u.prevItem)) || (u.prevEvent && !isOwned(u.prevEvent))) return mismatch();
            const sched = Array.isArray(m.appSchedule) ? m.appSchedule : [];
            const evs = Array.isArray(m.events) ? m.events : [];
            if (u.prevItem && sched.some(it => it && it.evId === u.prevItem.evId && !isOwned(it))) return mismatch();
            if (u.prevEvent && evs.some(ev => ev && ev.id === u.prevEvent.id && !isOwned(ev))) return mismatch();
            m.appSchedule = sched.filter(it => !(it && it.evId === u.evId && isOwned(it)));
            if (u.prevItem) m.appSchedule.push(clone(u.prevItem));
            m.events = evs.filter(ev => !(ev && ev.id === u.evId && isOwned(ev)));
            if (u.prevEvent) m.events.push(clone(u.prevEvent));
            dropQueue(u.queueId);
            break;
        }
        case 'lore': {
            if (u.prevItem && !isOwned(u.prevItem)) return mismatch();
            m.loreInbox = Array.isArray(m.loreInbox) ? m.loreInbox : [];
            const idx = m.loreInbox.findIndex(it => it && it.id === u.itemId && isOwned(it));
            if (u.prevItem) {
                if (idx >= 0) m.loreInbox[idx] = clone(u.prevItem);
                else if (m.loreInbox.some(it => it && it.id === u.prevItem.id && !isOwned(it))) return mismatch();
                else m.loreInbox.push(clone(u.prevItem));
            } else if (idx >= 0) {
                m.loreInbox.splice(idx, 1);
            }
            break;
        }
        case 'event':
        case 'cancel-event': {
            if (u.prev && !isOwned(u.prev)) return mismatch();
            const evs = Array.isArray(m.events) ? m.events : [];
            if (u.prev && evs.some(ev => ev && ev.id === u.prev.id && !isOwned(ev))) return mismatch();
            m.events = evs.filter(ev => !(ev && ev.id === u.id && isOwned(ev)));
            if (u.prev) m.events.push(clone(u.prev));
            break;
        }
        case 'rule':
        case 'cancel-rule': {
            if (u.prev && !isOwned(u.prev)) return mismatch();
            const rus = Array.isArray(m.rules) ? m.rules : [];
            if (u.prev && rus.some(r => r && r.id === u.prev.id && !isOwned(r))) return mismatch();
            m.rules = rus.filter(r => !(r && r.id === u.id && isOwned(r)));
            if (u.prev) m.rules.push(clone(u.prev));
            break;
        }
        case 'subscribe':
        case 'unsubscribe': {
            if (u.prev && !isOwned(u.prev)) return mismatch();
            const cads = Array.isArray(m.appCadence) ? m.appCadence : [];
            if (u.prev && cads.some(c => c && c.id === u.prev.id && !isOwned(c))) return mismatch();
            m.appCadence = cads.filter(c => !(c && c.id === u.id && isOwned(c)));
            if (u.prev) m.appCadence.push(clone(u.prev));
            break;
        }
        case 'reply-dm': {
            if (u.blockKey && !BAD_KEYS.has(u.blockKey) && isPlain(m.blocks) && hasOwn(m.blocks, u.blockKey)) {
                const blk = m.blocks[u.blockKey];
                if (isOwned(blk)) delete m.blocks[u.blockKey];
            }
            break;
        }
        case 'reply-mail': {
            const ph = u.owner && !BAD_KEYS.has(u.owner) && isPlain(m.phones) && hasOwn(m.phones, u.owner) ? m.phones[u.owner] : null;
            const fk = typeof u.feedKey === 'string' && u.feedKey ? u.feedKey : 'mail';
            if (!BAD_KEYS.has(fk) && ph && isPlain(ph.feeds) && hasOwn(ph.feeds, fk) && Array.isArray(ph.feeds[fk])) {
                ph.feeds[fk] = ph.feeds[fk].filter(it => !(it && it.id === u.itemId && isOwned(it)));
            }
            break;
        }
        case 'web': {
            if (u.prevThread && !isOwned(u.prevThread)) return mismatch();
            const cast = isPlain(m.cast) ? m.cast : {};
            const A = u.a && !BAD_KEYS.has(u.a) && hasOwn(cast, u.a) ? cast[u.a] : null;
            const B = u.b && !BAD_KEYS.has(u.b) && hasOwn(cast, u.b) ? cast[u.b] : null;
            if (A && u.b && u.a !== u.b && !BAD_KEYS.has(u.b)) {
                if (u.touchedRel && !isPinned(A, `rel:${u.b}`) && !isPinned(A, 'rel')) {
                    A.rel = isPlain(A.rel) ? A.rel : {};
                    if (u.hadRel) A.rel[u.b] = u.prevRel;
                    else delete A.rel[u.b];
                }
                if (u.touchedFeel && !isPinned(A, `feel:${u.b}`) && !isPinned(A, 'feel')) {
                    A.feel = isPlain(A.feel) ? A.feel : {};
                    if (u.hadFeel && u.prevFeel) A.feel[u.b] = clone(u.prevFeel);
                    else delete A.feel[u.b];
                }
                if (u.touchedNote && !isPinned(A, `know:${u.b}`) && !isPinned(A, 'knows') && A.knows && hasOwn(A.knows, u.b) && Array.isArray(A.knows[u.b])) {
                    if (u.noteId) A.knows[u.b] = A.knows[u.b].filter(k => !(k && k._appNoteId === u.noteId && isOwned(k)));
                    if (Array.isArray(u.evictedKnows) && u.evictedKnows.length) {
                        A.knows[u.b] = [...clone(u.evictedKnows), ...A.knows[u.b]].slice(-30);
                    }
                    if (!u.hadKnows && !A.knows[u.b].length) delete A.knows[u.b];
                }
            }
            const pairKey = (u.a && u.b) ? `thread:${[u.a, u.b].sort().join('+')}` : '';
            const pairPinned = !!(pairKey && ((A && isPinned(A, pairKey)) || (B && isPinned(B, pairKey))));
            if (!pairPinned && u.createdThreadId && Array.isArray(m.threads)) {
                m.threads = m.threads.filter(t => !(t && t.id === u.createdThreadId && isOwned(t) && !t.locked));
            }
            if (!pairPinned && u.closedThreadId && u.prevThread && Array.isArray(m.threads)) {
                const ti = m.threads.findIndex(t => t && t.id === u.closedThreadId);
                if (ti >= 0) {
                    if (isOwned(m.threads[ti]) && !m.threads[ti].locked) m.threads[ti] = clone(u.prevThread);
                } else {
                    m.threads.push(clone(u.prevThread));
                }
            }
            break;
        }
        case 'flag': {
            if (!u.key || typeof u.key !== 'string' || BAD_KEYS.has(u.key)) return { ok: false, code: 'invalid_payload', error: 'Invalid flag key.' };
            const lims = resolveAppLimits(m, entry.appId, host && host.settings ? host.settings : null);
            const fr = resolveFlagName(entry.appId, u.key, lims.allowedFlags);
            if (!fr.ok) return mismatch();
            m.appFlags = isPlain(m.appFlags) ? m.appFlags : {};
            if (u.hadVal && (typeof u.prevVal === 'boolean' || (typeof u.prevVal === 'number' && Number.isFinite(u.prevVal)) || typeof u.prevVal === 'string')) {
                m.appFlags[fr.key] = typeof u.prevVal === 'string' ? sliceSafeHead(u.prevVal, MAX_FLAG_STR_LEN) : u.prevVal;
            } else {
                delete m.appFlags[fr.key];
            }
            const cur = Array.isArray(m.flags) ? m.flags : [];
            if (u.wasInFlags) { if (!cur.includes(fr.key)) m.flags = [...cur, fr.key]; }
            else m.flags = cur.filter(x => x !== fr.key);
            break;
        }
        case 'ext': {
            const spec = _extMethods.get(entry.method);
            const cap = spec ? _extCaps.get(spec.cap) : null;
            const fn = (spec && spec.undo) || (cap && cap.undo);
            if (typeof fn !== 'function') return { ok: false, code: 'not_undoable', error: 'No undo handler registered for this capability.' };
            const res = fn(u.data, { m, entry, host });
            if (res === false) return { ok: false, code: 'undo_failed', error: 'Undo failed.' };
            break;
        }
        default:
            return { ok: false, code: 'not_undoable', error: 'Unknown undo record.' };
    }

    entry.undone = true;
    entry.undoable = false;
    entry.undoData = null;
    return { ok: true, id: entry.id, method: entry.method, appId: entry.appId };
}

/**
 * Clean up or pause app-owned records when an app is deleted (`{ removeOwned = true }`).
 * When `removeOwned` is true (default), removes app-owned subscriptions, un-run
 * app-owned automations/bookings, and `app:<id>:*` flags, and disables activity
 * undo entries that would restore those deleted records. When `removeOwned` is false,
 * pauses subscriptions and disables automations instead. Marks `m.appActivity` entries.
 */
export function cleanupDeletedApp(m, appId, { removeOwned = true } = {}) {
    if (!m || !appId) return false;
    let changed = false;
    if (Array.isArray(m.appCadence)) {
        if (removeOwned) {
            const next = m.appCadence.filter(c => !(c && appSourceIdOf(c) === appId));
            if (next.length !== m.appCadence.length) { m.appCadence = next; changed = true; }
        } else {
            for (const c of m.appCadence) {
                if (c && appSourceIdOf(c) === appId && (c.enabled || !c.paused)) {
                    c.enabled = false; c.paused = true; changed = true;
                }
            }
        }
    }
    if (Array.isArray(m.events)) {
        if (removeOwned) {
            const next = m.events.filter(ev => !(ev && appSourceIdOf(ev) === appId && !ev.userEdited && !ev.runs));
            if (next.length !== m.events.length) { m.events = next; changed = true; }
            for (const ev of m.events) {
                if (ev && appSourceIdOf(ev) === appId && ev.enabled && !ev.userEdited) { ev.enabled = false; changed = true; }
            }
        } else {
            for (const ev of m.events) {
                if (ev && appSourceIdOf(ev) === appId && ev.enabled) { ev.enabled = false; changed = true; }
            }
        }
    }
    if (Array.isArray(m.rules)) {
        if (removeOwned) {
            const next = m.rules.filter(r => !(r && appSourceIdOf(r) === appId && !r.userEdited));
            if (next.length !== m.rules.length) { m.rules = next; changed = true; }
        } else {
            for (const r of m.rules) {
                if (r && appSourceIdOf(r) === appId && r.enabled !== false) { r.enabled = false; changed = true; }
            }
        }
    }
    if (removeOwned && Array.isArray(m.appSchedule)) {
        const next = m.appSchedule.filter(s => !(s && (s.appId === appId || appSourceIdOf(s) === appId)));
        if (next.length !== m.appSchedule.length) { m.appSchedule = next; changed = true; }
    }
    if (removeOwned) {
        const prefix = `app:${appId}:`;
        if (isPlain(m.appFlags)) {
            for (const k of Object.keys(m.appFlags)) {
                if (k.startsWith(prefix)) { delete m.appFlags[k]; changed = true; }
            }
        }
        if (Array.isArray(m.flags)) {
            const next = m.flags.filter(f => !(typeof f === 'string' && f.startsWith(prefix)));
            if (next.length !== m.flags.length) { m.flags = next; changed = true; }
        }
    }
    if (Array.isArray(m.appActivity)) {
        const prefix = `app:${appId}:`;
        const restoreKinds = new Set(['unschedule', 'cancel-event', 'cancel-rule', 'unsubscribe']);
        const upsertKinds = new Set(['schedule', 'event', 'rule', 'subscribe']);
        for (const a of m.appActivity) {
            if (!a || a.appId !== appId) continue;
            if (!a.appDeleted) { a.appDeleted = true; changed = true; }
            if (removeOwned && a.undoable && a.undoData && typeof a.undoData === 'object') {
                const u = a.undoData;
                const wouldRestore = restoreKinds.has(u.kind)
                    || (upsertKinds.has(u.kind) && !!(u.prev || u.prevItem || u.prevEvent))
                    || (u.kind === 'flag' && typeof u.key === 'string' && u.key.startsWith(prefix) && !!(u.hadVal || u.wasInFlags));
                if (wouldRestore) { a.undoable = false; a.undoData = null; changed = true; }
            }
        }
    }
    return changed;
}

/* ---------- character lookup (public, non-leaking) ---------- */

function resolveVisibleChar(cast, raw, viewerId, { allowKnownMystery = false } = {}) {
    if (!cast || typeof cast !== 'object' || typeof raw !== 'string') return null;
    const q = raw.trim();
    if (!q || BAD_KEYS.has(q)) return null;
    const qSlug = slug(q);
    if (!qSlug || SYSTEM_IDS.has(qSlug)) return null;
    // Never resolve unrevealed secret names (prevents probing, including when c.id itself matches).
    for (const c of Object.values(cast)) {
        if (!c || !c.id) continue;
        if (secretOf(c) && (isSecretName(c, q) || containsSecretName(c, q, { partial: false }))) {
            if (c.id !== viewerId) return null;
        }
    }
    let found = hasOwn(cast, q) ? cast[q] : (hasOwn(cast, qSlug) ? cast[qSlug] : null);
    if (!found) {
        for (const c of Object.values(cast)) {
            if (!c || !c.id) continue;
            if (slug(c.name) === qSlug || slug(c.handle) === qSlug) { found = c; break; }
            const pubAliases = (Array.isArray(c.aliases) ? c.aliases : []).filter(a => !isSecretName(c, a) && !containsSecretName(c, a));
            if (pubAliases.some(a => slug(a) === qSlug)) { found = c; break; }
        }
    }
    if (!found || !found.id || SYSTEM_IDS.has(found.id)) return null;
    if (found.hideFromMe === true && found.id !== viewerId) return null;
    if (found.kind === 'mystery' && !(found.mystery && found.mystery.revealed) && found.id !== viewerId) {
        if (!allowKnownMystery) return null;
        const v = viewerId && hasOwn(cast, viewerId) ? cast[viewerId] : null;
        const hasNum = !!(v && v.num && hasOwn(v.num, found.id) && v.num[found.id]);
        if (!hasNum) return null;
    }
    return found;
}

/* ---------- schema helpers ---------- */

const bad = (error, code = 'invalid_payload') => ({ ok: false, code, error });

function reqStr(p, key, max, { allowEmpty = false, multiline = false, rejectOver = false } = {}) {
    const v = p[key];
    if (typeof v !== 'string') return bad(`"${key}" must be a string.`);
    if (rejectOver && v.length > max) return bad(`"${key}" exceeds maximum length of ${max} characters.`);
    const s = multiline ? cleanBlock(v, max) : cleanLine(v, max);
    if (!allowEmpty && !s) return bad(`"${key}" is required.`);
    return { ok: true, value: s };
}

function optStr(p, key, max, { multiline = false, dflt = '', rejectOver = false } = {}) {
    if (!hasOwn(p, key) || p[key] === undefined || p[key] === null) return { ok: true, value: dflt };
    if (typeof p[key] !== 'string') return bad(`"${key}" must be a string.`);
    if (rejectOver && p[key].length > max) return bad(`"${key}" exceeds maximum length of ${max} characters.`);
    return { ok: true, value: multiline ? cleanBlock(p[key], max) : cleanLine(p[key], max) };
}

function optStrArr(p, key, maxItems, maxLen) {
    if (!hasOwn(p, key) || p[key] === undefined || p[key] === null) return { ok: true, value: [] };
    if (!Array.isArray(p[key])) return bad(`"${key}" must be an array of strings.`);
    if (p[key].length > maxItems) return bad(`"${key}" allows at most ${maxItems} items.`);
    const out = [];
    for (const x of p[key]) {
        if (typeof x !== 'string') return bad(`"${key}" entries must be strings.`);
        const s = cleanLine(x, maxLen);
        if (s) out.push(s);
    }
    return { ok: true, value: out };
}

function isValidIsoDate(s) {
    const m = ISO_DATE_RE.exec(String(s || ''));
    if (!m) return false;
    const y = +m[1], mo = +m[2], d = +m[3];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function addIsoDays(iso, days) {
    const m = ISO_DATE_RE.exec(String(iso || ''));
    if (!m) return '';
    const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + days));
    if (Number.isNaN(dt.getTime())) return '';
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/** Return a comparable integer day number from `clock.day`, falling back to UTC epoch day of `clock.date`. */
export function clockDayNumber(clock) {
    if (!clock || typeof clock !== 'object') return null;
    if (clock.day != null && clock.day !== '' && Number.isFinite(Number(clock.day))) return Number(clock.day);
    if (typeof clock.date === 'string' && isValidIsoDate(clock.date.trim())) {
        const mm = ISO_DATE_RE.exec(clock.date.trim());
        return Math.floor(Date.UTC(+mm[1], +mm[2] - 1, +mm[3]) / 864e5);
    }
    return null;
}

function hasRegexLiteral(kw) {
    return splitKeywords(String(kw || '')).some(part => /^\/.+\/[a-z]*$/.test(part.trim()));
}

function isOwnAutomationId(m, appId, rawId) {
    const fid = String(rawId || '').trim();
    if (!m || !appId || !fid || BAD_KEYS.has(fid)) return false;
    if (fid.startsWith('rule:')) {
        const rid = fid.slice(5);
        return Array.isArray(m.rules) && m.rules.some(r => r && r.id === rid && appSourceIdOf(r) === appId);
    }
    return Array.isArray(m.events) && m.events.some(e => e && e.id === fid && appSourceIdOf(e) === appId);
}

const REL_FIELDS = new Set(['trust', 'warmth', 'tension', 'type']);
const REL_NUM_OPS = new Set(['above', 'below', 'crosses', 'changes']);
const REL_TYPE_OPS = new Set(['eq', 'is', 'changes']);
const NET_CHANGES = new Set(['joins', 'leaves', 'member']);

function sanitizeTriggers(rawList, { cast, owner, appId = '', limits = DEFAULT_APP_LIMITS, m = null }) {
    if (rawList === undefined || rawList === null) return { ok: true, value: [] };
    if (!Array.isArray(rawList)) return bad('"triggers" must be an array.');
    if (rawList.length > 8) return bad('"triggers" allows at most 8 items.');
    const allowedFlags = (limits && Array.isArray(limits.allowedFlags)) ? limits.allowedFlags : [];
    const out = [];
    for (const t of rawList) {
        if (!isPlain(t) || typeof t.type !== 'string' || !TRIGGER_TYPE_SET.has(t.type)) {
            return bad(`Unsupported trigger type "${String(t && t.type || '')}".`);
        }
        const base = newTrigger(t.type);
        const merged = Object.assign({}, base);
        for (const k of Object.keys(base)) {
            if (k === 'id' || k === 'type' || !hasOwn(t, k)) continue;
            const v = t[k];
            if (typeof base[k] === 'number') {
                const n = Number(v);
                if (Number.isFinite(n)) merged[k] = k === 'n' && t.type === 'every' ? Math.max(2, Math.min(200, Math.round(n))) : Math.max(-100, Math.min(100000, n));
            } else if (typeof base[k] === 'boolean') {
                merged[k] = !!v;
            } else if (typeof base[k] === 'string') {
                merged[k] = cleanLine(v, 200);
            } else if (Array.isArray(base[k]) && Array.isArray(v)) {
                merged[k] = v.slice(0, 12).map(x => cleanLine(x, 60)).filter(Boolean);
            }
        }
        if (t.type === 'keywords' || t.type === 'location' || t.type === 'knows') {
            if ((t.words != null && hasRegexLiteral(t.words)) || (merged.words && hasRegexLiteral(merged.words))) {
                return bad('Regex literals are not allowed in app automation keywords.');
            }
        }
        // Prevent using rel/knows/network/phone/flag/fired/quest triggers as oracles for private or hidden state.
        if (t.type === 'rel' || t.type === 'knows') {
            const a = resolveVisibleChar(cast, String(t.a || ''), owner);
            if (!a || a.id !== owner) return bad(`"${t.type}" triggers may only inspect the phone owner's own side.`, 'forbidden');
            merged.a = owner;
            if (t.b) {
                const b = resolveVisibleChar(cast, String(t.b), owner);
                if (!b) return bad('Trigger references an unavailable character.', 'not_found');
                merged.b = b.id;
            } else {
                merged.b = '';
            }
            if (t.type === 'rel') {
                const field = REL_FIELDS.has(String(t.field || '')) ? String(t.field) : 'trust';
                merged.field = field;
                if (field === 'type') {
                    merged.op = REL_TYPE_OPS.has(String(t.op || '')) ? String(t.op) : 'eq';
                    merged.value = cleanLine(t.value == null ? '' : String(t.value), 40);
                } else {
                    merged.op = REL_NUM_OPS.has(String(t.op || '')) ? String(t.op) : 'above';
                    const nv = Number(t.value);
                    merged.value = Number.isFinite(nv) ? Math.max(-100, Math.min(100, nv)) : 50;
                }
            }
        } else if (t.type === 'network') {
            const a = resolveVisibleChar(cast, String(t.a || ''), owner);
            if (!a || a.id !== owner) return bad('"network" triggers may only inspect the phone owner.', 'forbidden');
            if (!merged.net || BAD_KEYS.has(merged.net)) return bad('Invalid network in trigger.');
            merged.a = owner;
            merged.change = NET_CHANGES.has(merged.change) ? merged.change : 'joins';
        } else if (t.type === 'phone') {
            const rawWho = String(t.who || '').trim();
            const rawTo = String(t.to || '').trim();
            const whoC = rawWho ? resolveVisibleChar(cast, rawWho, owner) : null;
            const toC = rawTo ? resolveVisibleChar(cast, rawTo, owner) : null;
            if ((rawWho && !whoC) || (rawTo && !toC)) return bad('Trigger references an unavailable character.', 'not_found');
            if (!whoC && !toC) {
                merged.who = owner;
                merged.to = '';
            } else if ((whoC && whoC.id === owner) || (toC && toC.id === owner)) {
                merged.who = whoC ? whoC.id : '';
                merged.to = toC ? toC.id : '';
            } else {
                return bad('"phone" triggers may only inspect the phone owner\'s own activity.', 'forbidden');
            }
        } else if (t.type === 'flag') {
            const fr = resolveFlagName(appId, String(t.flag || ''), allowedFlags);
            if (!fr.ok) return fr;
            merged.flag = fr.key;
        } else if (t.type === 'fired') {
            const fid = cleanLine(t.id || '', 120);
            if (!isOwnAutomationId(m, appId, fid)) {
                return bad('"fired" triggers may only reference automations owned by this app.', 'forbidden');
            }
            merged.id = fid;
        } else if (t.type === 'quest') {
            const qid = cleanLine(t.quest || '', 80);
            const q = (qid && m && Array.isArray(m.quests)) ? m.quests.find(x => x && x.id === qid) : null;
            const revealed = !!(q && !q.hidden && !q.hideFromMe && (q.revealUnlocked === true || q.status === 'resolved')
                && (!Array.isArray(q.revealTo) || !q.revealTo.length || q.revealTo.includes(owner)));
            if (!revealed) return bad('"quest" trigger is not available for this quest.', 'forbidden');
            merged.quest = q.id;
            merged.stage = clampInt(t.stage, 1, 100, 1);
        } else if (t.type === 'present' || t.type === 'absent') {
            merged.ids = merged.ids.map(x => resolveVisibleChar(cast, x, owner)).filter(Boolean).map(c => c.id);
        }
        out.push(merged);
    }
    return { ok: true, value: out };
}

function autoTokenCeil(limits) {
    const raw = Number(limits && limits.maxTokensPerCall);
    const lim = Number.isFinite(raw) && raw > 0 ? Math.round(raw) : DEFAULT_APP_LIMITS.maxTokensPerCall;
    return Math.max(1, Math.min(MAX_AUTOMATION_TOKENS, lim));
}

function clampAutoTokens(raw, limits, dflt) {
    const ceil = autoTokenCeil(limits);
    const floor = Math.min(MIN_AUTOMATION_TOKENS, ceil);
    const n = raw != null && raw !== '' && Number.isFinite(Number(raw)) ? Math.round(Number(raw)) : dflt;
    return Math.max(floor, Math.min(ceil, n));
}

/* ---------- built-in method table ---------- */

const BUILTIN_METHODS = Object.freeze({
    capabilities: { cap: null, readOnly: true, mutating: false, ai: false },
    schedule: { cap: 'schedule', readOnly: false, mutating: true, ai: false },
    unschedule: { cap: 'schedule', readOnly: false, mutating: true, ai: false },
    'lore.upsert': { cap: 'lore', readOnly: false, mutating: true, ai: false },
    'automations.createEvent': { cap: 'automations', readOnly: false, mutating: true, ai: false },
    'automations.createRule': { cap: 'automations', readOnly: false, mutating: true, ai: false },
    'automations.cancel': { cap: 'automations', readOnly: false, mutating: true, ai: false },
    'automations.list': { cap: 'automations', readOnly: true, ownRead: true, mutating: false, ai: false },
    subscribe: { cap: 'subscribe', readOnly: false, mutating: true, ai: false },
    unsubscribe: { cap: 'subscribe', readOnly: false, mutating: true, ai: false },
    subscriptions: { cap: 'subscribe', readOnly: true, ownRead: true, mutating: false, ai: false },
    'images.list': { cap: 'images', readOnly: true, mutating: false, ai: false },
    'images.get': { cap: 'images', readOnly: true, mutating: false, ai: false },
    'images.pick': { cap: 'images', readOnly: true, mutating: false, ai: false },
    'images.generate': { cap: 'images.generate', readOnly: false, mutating: true, ai: true },
    reply: { cap: 'reply', readOnly: false, mutating: true, ai: true },
    'web.adjust': { cap: 'web', readOnly: false, mutating: true, ai: false },
    'flags.get': { cap: 'flags', readOnly: true, ownRead: true, mutating: false, ai: false },
    'flags.set': { cap: 'flags', readOnly: false, mutating: true, ai: false },
    notify: { cap: 'notify', readOnly: false, mutating: true, ai: false },
    'ai.ask': { cap: 'ai', readOnly: false, mutating: false, ai: true },
});

/** True only for registered, non-mutating, non-AI read-only bridge RPC methods. */
export function isReadOnlyBridgeMethod(method) {
    if (typeof method !== 'string' || !method) return false;
    const spec = hasOwn(BUILTIN_METHODS, method) ? BUILTIN_METHODS[method] : _extMethods.get(method);
    return !!(spec && spec.readOnly === true && spec.mutating !== true && spec.ai !== true);
}

function validateBuiltinPayload(method, p, { appId, owner, limits, cast, m = null }) {
    switch (method) {
        case 'capabilities':
        case 'automations.list':
        case 'subscriptions':
            return { ok: true, value: {} };

        case 'schedule': {
            const idR = optStr(p, 'id', 64, { rejectOver: true }); if (!idR.ok) return idR;
            const titleR = optStr(p, 'title', 80, { dflt: 'Appointment', rejectOver: false }); if (!titleR.ok) return titleR;
            if (typeof p.title === 'string' && p.title.length > 200) return bad('"title" exceeds maximum length of 200 characters.');
            const timeR = optStr(p, 'time', 20, { rejectOver: true }); if (!timeR.ok) return timeR;
            const detailsR = optStr(p, 'details', 400, { multiline: true }); if (!detailsR.ok) return detailsR;
            const whereR = optStr(p, 'where', 16, { dflt: 'phone' }); if (!whereR.ok) return whereR;
            const where = whereR.value === 'story' ? 'story' : (whereR.value === 'phone' || !whereR.value ? 'phone' : '');
            if (!where) return bad('"where" must be "phone" or "story".');
            let day = null;
            if (p.day != null && p.day !== '') {
                const n = Number(p.day);
                if (!Number.isFinite(n) || n < 1 || n > 100000) return bad('"day" must be between 1 and 100000.');
                day = Math.round(n);
            }
            let date = '';
            if (p.date != null && p.date !== '') {
                if (typeof p.date !== 'string' || !isValidIsoDate(p.date.trim())) return bad('"date" must be a valid YYYY-MM-DD date.');
                date = p.date.trim();
            }
            let inDays = null;
            if (p.inDays != null && p.inDays !== '') {
                const n = Number(p.inDays);
                if (!Number.isFinite(n) || n < 0 || n > 3650) return bad('"inDays" must be between 0 and 3650.');
                inDays = Math.round(n);
            }
            const rawWith = p.with == null ? [] : (Array.isArray(p.with) ? p.with : (typeof p.with === 'string' ? [p.with] : null));
            if (!rawWith) return bad('"with" must be an array of character IDs.');
            if (rawWith.length > 12) return bad('"with" allows at most 12 characters.');
            const withIds = [];
            for (const w of rawWith) {
                if (typeof w !== 'string') return bad('"with" entries must be strings.');
                const c = resolveVisibleChar(cast, w, owner);
                if (c && c.id !== owner && !withIds.includes(c.id)) withIds.push(c.id);
            }
            const title = titleR.value || 'Appointment';
            const sid = slug(idR.value || title) || nextId('s');
            return { ok: true, value: { id: sid, title, day, date, inDays, time: timeR.value, with: withIds, where, details: detailsR.value } };
        }

        case 'unschedule':
        case 'automations.cancel': {
            const idR = reqStr(p, 'id', 120, { rejectOver: true }); if (!idR.ok) return idR;
            return { ok: true, value: { id: idR.value } };
        }

        case 'lore.upsert': {
            const keyR = reqStr(p, 'key', 64, { rejectOver: true }); if (!keyR.ok) return keyR;
            if (BAD_KEYS.has(keyR.value) || !LORE_KEY_RE.test(keyR.value)) return bad('"key" must match [a-zA-Z0-9._:-] (1–64 chars).');
            const titleR = reqStr(p, 'title', 100, { rejectOver: true }); if (!titleR.ok) return titleR;
            const contentR = reqStr(p, 'content', 4000, { multiline: true, rejectOver: true }); if (!contentR.ok) return contentR;
            const keysR = optStrArr(p, 'keys', 15, 60); if (!keysR.ok) return keysR;
            const knR = optStrArr(p, 'knowers', 20, 64); if (!knR.ok) return knR;
            const knowers = [];
            for (const k of knR.value) {
                if (k === 'public') { if (!knowers.includes('public')) knowers.push('public'); continue; }
                const c = resolveVisibleChar(cast, k, owner);
                if (c && !knowers.includes(c.id)) knowers.push(c.id);
            }
            if (!knowers.length) knowers.push(owner);
            const keys = keysR.value.length ? [...new Set(keysR.value)] : [titleR.value];
            return { ok: true, value: { key: keyR.value, title: titleR.value, content: contentR.value, keys, knowers } };
        }

        case 'automations.createEvent': {
            const idR = optStr(p, 'id', 80, { rejectOver: true }); if (!idR.ok) return idR;
            const nameR = reqStr(p, 'name', 80, { rejectOver: true }); if (!nameR.ok) return nameR;
            const promptR = reqStr(p, 'prompt', 1500, { multiline: true, rejectOver: true }); if (!promptR.ok) return promptR;
            const typeR = optStr(p, 'type', 24, { dflt: 'world' }); if (!typeR.ok) return typeR;
            if (!EVENT_TYPE_SET.has(typeR.value)) return bad(`Unsupported event type "${typeR.value}".`);
            const reachR = optStr(p, 'reach', 16, { dflt: 'private' }); if (!reachR.ok) return reachR;
            if (!['public', 'private'].includes(reachR.value)) return bad('"reach" must be "public" or "private" for app-created events.');
            const modeR = optStr(p, 'mode', 16, { dflt: 'approve' }); if (!modeR.ok) return modeR;
            if (!['approve', 'surprise', 'suggest'].includes(modeR.value)) return bad('"mode" must be approve, surprise, or suggest.');
            const outR = optStrArr(p, 'outputs', 8, 24); if (!outR.ok) return outR;
            const outputs = outR.value.length ? [...new Set(outR.value)] : ['alert', 'app'];
            for (const o of outputs) if (!EVENT_OUTPUT_SET.has(o)) return bad(`Unsupported event output "${o}".`);
            if (isPlain(p.media) && p.media.generate) return bad('App-created events cannot enable automatic image generation.', 'forbidden');
            const tgR = optStrArr(p, 'targets', 16, 64); if (!tgR.ok) return tgR;
            const targets = [];
            for (const t of tgR.value) {
                if (/^(?:net|grp):[a-zA-Z0-9 _.-]{1,48}$/.test(t)) { targets.push(t); continue; }
                const c = resolveVisibleChar(cast, t, owner);
                if (c && !targets.includes(c.id)) targets.push(c.id);
            }
            if (!targets.length && reachR.value === 'private') targets.push(owner);
            const timing = newEvent.blankTiming();
            if (p.timing !== undefined && p.timing !== null) {
                if (!isPlain(p.timing)) return bad('"timing" must be an object.');
                const tk = String(p.timing.kind || 'none');
                if (!TIMING_KIND_SET.has(tk)) return bad(`Unsupported timing kind "${tk}".`);
                timing.kind = tk;
                if (p.timing.from != null) timing.from = cleanLine(p.timing.from, 8) || timing.from;
                if (p.timing.to != null) timing.to = cleanLine(p.timing.to, 8) || timing.to;
                if (p.timing.when != null) timing.when = cleanLine(p.timing.when, 32);
                if (p.timing.everyUnit != null) {
                    const eu = String(p.timing.everyUnit);
                    if (!EVERY_UNIT_SET.has(eu)) return bad(`Unsupported everyUnit "${eu}".`);
                    timing.everyUnit = eu;
                }
                const minN = timing.everyUnit === 'turns' ? 2 : 1;
                timing.everyN = clampInt(p.timing.everyN, minN, 365, Math.max(minN, 2));
                timing.randMin = clampInt(p.timing.randMin, 2, 200, 5);
                timing.randMax = Math.max(timing.randMin, clampInt(p.timing.randMax, 2, 300, 15));
            }
            const conditions = newEvent.blankCond();
            if (p.conditions !== undefined && p.conditions !== null) {
                if (!isPlain(p.conditions)) return bad('"conditions" must be an object.');
                for (const fk of ['keywords', 'location', 'weather']) {
                    if (p.conditions[fk] != null) {
                        const val = cleanLine(p.conditions[fk], 200);
                        if (hasRegexLiteral(p.conditions[fk]) || hasRegexLiteral(val)) return bad('Regex literals are not allowed in app automation conditions.');
                        conditions[fk] = val;
                    }
                }
                if (p.conditions.keywordMode === 'all') conditions.keywordMode = 'all';
                if (p.conditions.match === 'any') conditions.match = 'any';
                if (['present', 'top', 'absent'].includes(p.conditions.charMode)) conditions.charMode = p.conditions.charMode;
                if (Array.isArray(p.conditions.chars)) {
                    conditions.chars = p.conditions.chars.slice(0, 12).map(x => resolveVisibleChar(cast, String(x || ''), owner)).filter(Boolean).map(c => c.id);
                }
                if (p.conditions.requires != null && String(p.conditions.requires).trim()) {
                    const reqFlags = String(p.conditions.requires).split(',').map(x => x.trim()).filter(Boolean).slice(0, 8);
                    const outReq = [];
                    for (const rf of reqFlags) {
                        if (rf.startsWith('fired:')) {
                            if (!isOwnAutomationId(m, appId, rf.slice(6))) return bad('"conditions.requires" may only reference this app\'s own fired automations.', 'forbidden');
                            outReq.push(rf);
                        } else {
                            const chk = resolveFlagName(appId, rf, limits.allowedFlags);
                            if (!chk.ok) return chk;
                            outReq.push(chk.key);
                        }
                    }
                    conditions.requires = outReq.join(', ');
                }
                if (p.conditions.sets != null && String(p.conditions.sets).trim()) {
                    const setFlags = String(p.conditions.sets).split(',').map(x => x.trim()).filter(Boolean).slice(0, 8);
                    for (const sf of setFlags) {
                        const chk = resolveFlagName(appId, sf, limits.allowedFlags);
                        if (!chk.ok) return chk;
                    }
                    conditions.sets = setFlags.join(', ');
                }
            }
            const trR = sanitizeTriggers(p.triggers, { cast, owner, appId, limits, m }); if (!trR.ok) return trR;
            const maxTokens = clampAutoTokens(p.maxTokens ?? p.tokens, limits, Math.min(500, autoTokenCeil(limits)));
            const chance = clampInt(p.chance, 1, 100, 25);
            const cooldownTurns = clampInt(p.cooldownTurns, 1, 200, 3);
            const recurring = p.recurring === true;
            const maxRuns = clampInt(p.maxRuns, 0, 100, recurring ? 0 : 1);
            const enabled = typeof p.enabled === 'boolean' ? p.enabled : null;
            return {
                ok: true,
                value: {
                    id: idR.value, name: nameR.value, prompt: promptR.value, type: typeR.value,
                    reach: reachR.value, mode: modeR.value, outputs, targets, timing, conditions,
                    triggers: trR.value, trigMatch: p.trigMatch === 'any' ? 'any' : 'all',
                    chance, cooldownTurns, recurring, maxRuns, maxTokens, enabled,
                },
            };
        }

        case 'automations.createRule': {
            const idR = optStr(p, 'id', 80, { rejectOver: true }); if (!idR.ok) return idR;
            const nameR = reqStr(p, 'name', 80, { rejectOver: true }); if (!nameR.ok) return nameR;
            if (!isPlain(p.then)) return bad('"then" must be an object with a valid "action".');
            const action = typeof p.then.action === 'string' ? p.then.action.trim() : '';
            if (!RULE_ACTION_SET.has(action)) return bad(`Unsupported rule action "${action}".`);
            if (action === 'alert') return bad('Custom apps cannot create broadcast alert rules.');
            const blank = newRule.blank();
            const then = Object.assign({}, blank.then, { action });
            then.prompt = cleanBlock(p.then.prompt || '', 1000);
            then.text = cleanLine(p.then.text || '', 240);
            then.app = cleanLine(p.then.app || appId.replace(/^x-/, ''), 40) || 'Phone';
            then.group = cleanLine(p.then.group || '', 60);
            then.who = ['scope', 'scene', 'picked'].includes(p.then.who) ? p.then.who : 'picked';
            if (Array.isArray(p.then.whoIds)) {
                then.whoIds = p.then.whoIds.slice(0, 12).map(x => resolveVisibleChar(cast, String(x || ''), owner)).filter(Boolean).map(c => c.id);
            }
            if (then.who === 'picked' && !then.whoIds.length) then.whoIds = [owner];
            if (Array.isArray(p.then.sendTo)) {
                then.sendTo = p.then.sendTo.slice(0, 12).map(x => resolveVisibleChar(cast, String(x || ''), owner)).filter(Boolean).map(c => c.id);
            }
            if (action === 'flag') {
                const fr = resolveFlagName(appId, String(p.then.flag || ''), limits.allowedFlags);
                if (!fr.ok) return fr;
                then.flag = fr.key;
                then.unset = !!p.then.unset;
            }
            if (action === 'event') {
                then.eventId = cleanLine(p.then.eventId || '', 80);
                if (!then.eventId) return bad('Rule action "event" requires "then.eventId".');
            }
            if (action === 'photo') {
                then.photo = cleanLine(p.then.photo || '', 240);
                then.photoLabel = cleanLine(p.then.photoLabel || '', 80);
                then.where = ['dm', 'group', 'social', 'news', 'email', 'roll'].includes(p.then.where) ? p.then.where : 'roll';
                if (!then.photo) return bad('Rule action "photo" requires "then.photo".');
            }
            const when = Object.assign({}, blank.when);
            if (p.when !== undefined && p.when !== null) {
                if (!isPlain(p.when)) return bad('"when" must be an object.');
                for (const fk of ['keywords', 'location', 'weather']) {
                    if (p.when[fk] != null) {
                        const val = cleanLine(p.when[fk], 200);
                        if (hasRegexLiteral(p.when[fk]) || hasRegexLiteral(val)) return bad('Regex literals are not allowed in app rule conditions.');
                        when[fk] = val;
                    }
                }
                if (p.when.keywordMode === 'all') when.keywordMode = 'all';
                if (p.when.presentMode === 'all') when.presentMode = 'all';
                if (Array.isArray(p.when.present)) {
                    when.present = p.when.present.slice(0, 12).map(x => resolveVisibleChar(cast, String(x || ''), owner)).filter(Boolean).map(c => c.id);
                }
                if (Array.isArray(p.when.weekdays)) {
                    when.weekdays = p.when.weekdays.map(x => String(x || '').toLowerCase().trim()).filter(x => WEEKDAY_SET.has(x)).slice(0, 7);
                }
                for (const fk of ['network', 'kind', 'timeFrom', 'timeTo', 'date', 'app']) {
                    if (p.when[fk] != null) when[fk] = cleanLine(p.when[fk], 80);
                }
                if (when.network && BAD_KEYS.has(when.network)) return bad('Invalid "when.network".');
                if (when.kind === 'mystery') return bad('"when.kind" cannot target mystery profiles.', 'forbidden');
                for (const fk of ['flag', 'notFlag']) {
                    if (p.when[fk] != null && String(p.when[fk]).trim()) {
                        const fr = resolveFlagName(appId, String(p.when[fk]), limits.allowedFlags);
                        if (!fr.ok) return fr;
                        when[fk] = fr.key;
                    }
                }
                when.chance = clampInt(p.when.chance, 1, 100, 100);
            }
            const usesAi = ruleUsesAi({ then });
            const often = { mode: 'everyN', n: 4 };
            if (p.often !== undefined && p.often !== null) {
                if (!isPlain(p.often)) return bad('"often" must be an object.');
                const om = String(p.often.mode || 'everyN');
                if (!OFTEN_MODE_SET.has(om)) return bad(`Unsupported often.mode "${om}".`);
                if (usesAi && om === 'always') { often.mode = 'everyN'; often.n = 2; }
                else if (om === 'everyN') { often.mode = 'everyN'; often.n = clampInt(p.often.n, usesAi ? 2 : 1, 200, 4); }
                else if (om === 'perDay') { often.mode = 'perDay'; often.n = clampInt(p.often.n, 1, usesAi ? 5 : 20, 1); if (usesAi) often.minTurns = 2; }
                else { often.mode = om; often.n = clampInt(p.often.n, 1, 200, 1); }
            }
            const trR = sanitizeTriggers(p.triggers, { cast, owner, appId, limits, m }); if (!trR.ok) return trR;
            const mode = ['approve', 'surprise'].includes(p.mode) ? p.mode : 'approve';
            const maxTokens = usesAi ? clampAutoTokens(p.maxTokens ?? p.tokens, limits, Math.min(400, autoTokenCeil(limits))) : 0;
            const enabled = typeof p.enabled === 'boolean' ? p.enabled : null;
            return {
                ok: true,
                value: {
                    id: idR.value, name: nameR.value, mode, when, then, often,
                    triggers: trR.value, trigMatch: p.trigMatch === 'any' ? 'any' : 'all',
                    usesAi, maxTokens, enabled,
                },
            };
        }

        case 'subscribe': {
            const idR = optStr(p, 'id', 64, { rejectOver: true }); if (!idR.ok) return idR;
            const nameR = reqStr(p, 'name', 80, { rejectOver: true }); if (!nameR.ok) return nameR;
            const promptR = reqStr(p, 'prompt', 1000, { multiline: true, rejectOver: true }); if (!promptR.ok) return promptR;
            const chR = optStr(p, 'channel', 16, { dflt: 'mail' }); if (!chR.ok) return chR;
            if (chR.value !== 'mail' && chR.value !== 'app') return bad('"channel" must be "mail" or "app".');
            const uRaw = String(p.unit || 'turns').trim().toLowerCase();
            let unit;
            if (uRaw === 'turns' || uRaw === 'turn' || uRaw === 'messages') unit = 'turns';
            else if (uRaw === 'days' || uRaw === 'day' || uRaw === 'storydays' || uRaw === 'storyday') unit = 'days';
            else return bad('"unit" must be "turns" or "days".');
            const minEvery = unit === 'days' ? MIN_SUB_DAYS : MIN_SUB_TURNS;
            const maxEvery = unit === 'days' ? 365 : 200;
            const dfltEvery = unit === 'days' ? 1 : 5;
            const rawEvery = p.every != null && p.every !== '' ? Number(p.every) : dfltEvery;
            if (!Number.isFinite(rawEvery)) return bad('"every" must be a finite number.');
            const every = Math.max(minEvery, Math.min(maxEvery, Math.round(rawEvery)));
            const clamped = Math.round(rawEvery) !== every;
            const maxTokens = clampAutoTokens(p.maxTokens, limits, Math.min(400, autoTokenCeil(limits)));
            let target = owner;
            if (p.target != null && String(p.target).trim()) {
                const tc = resolveVisibleChar(cast, String(p.target), owner);
                if (!tc) return bad('Subscription target character is not available.', 'not_found');
                target = tc.id;
            }
            const subId = slug(idR.value || nameR.value) || nextId('sub');
            return { ok: true, value: { subId, name: nameR.value, channel: chR.value, prompt: promptR.value, every, unit, maxTokens, target, clamped } };
        }

        case 'unsubscribe': {
            const raw = p.id != null ? p.id : p.name;
            if (typeof raw !== 'string' || !raw.trim()) return bad('"id" or "name" is required.');
            if (raw.length > 120) return bad('"id" exceeds maximum length of 120 characters.');
            return { ok: true, value: { query: cleanLine(raw, 120), pause: p.pause === true } };
        }

        case 'images.list':
        case 'images.pick': {
            const kindR = optStr(p, 'kind', 32); if (!kindR.ok) return kindR;
            const tagR = optStr(p, 'tag', 48); if (!tagR.ok) return tagR;
            const ownR = optStr(p, 'owner', 48); if (!ownR.ok) return ownR;
            return { ok: true, value: { kind: kindR.value.toLowerCase(), tag: tagR.value.toLowerCase(), owner: ownR.value, appOnly: !!p.appOnly } };
        }

        case 'images.get': {
            const raw = p.id != null ? p.id : p.key;
            if (typeof raw !== 'string' || !raw.trim()) return bad('"id" is required.');
            if (raw.length > 512) return bad('"id" is too long.');
            return { ok: true, value: { id: raw.trim() } };
        }

        case 'images.generate': {
            if (typeof p.prompt !== 'string' || !p.prompt.trim()) return bad('"prompt" is required.');
            if (p.prompt.length > limits.maxPromptChars) return bad(`Prompt exceeds limit of ${limits.maxPromptChars} characters.`, 'prompt_too_long');
            const prompt = cleanBlock(p.prompt, limits.maxPromptChars);
            const descR = optStr(p, 'desc', 120); if (!descR.ok) return descR;
            const kindR = optStr(p, 'kind', 24, { dflt: 'photo' }); if (!kindR.ok) return kindR;
            const kind = kindR.value.toLowerCase() || 'photo';
            if (!SAFE_IMAGE_KINDS.has(kind)) return bad(`Unsupported image kind "${kind}".`);
            const shareR = optStr(p, 'share', 16, { dflt: 'private' }); if (!shareR.ok) return shareR;
            const share = shareR.value.toLowerCase() || 'private';
            if (!SAFE_SHARE_LEVELS.has(share)) return bad('"share" must be private, friends, or public.');
            let imgOwner = owner;
            if (p.owner != null && String(p.owner).trim()) {
                const reqO = String(p.owner).trim();
                if (reqO === 'shared') imgOwner = 'shared';
                else if (reqO === owner || slug(reqO) === owner) imgOwner = owner;
                else return bad('Generated images may only be owned by the phone owner or "shared".', 'forbidden');
            }
            return { ok: true, value: { prompt, desc: descR.value || cleanLine(prompt, 80), kind, owner: imgOwner, share } };
        }

        case 'reply': {
            const fromR = reqStr(p, 'from', 64, { rejectOver: true }); if (!fromR.ok) return fromR;
            const chR = optStr(p, 'channel', 16, { dflt: 'in-app' }); if (!chR.ok) return chR;
            const channel = chR.value || 'in-app';
            if (!['in-app', 'dm', 'mail'].includes(channel)) return bad('"channel" must be "in-app", "dm", or "mail".');
            if (typeof p.prompt !== 'string' || !p.prompt.trim()) return bad('"prompt" is required.');
            const ctxRaw = p.context == null ? '' : p.context;
            if (typeof ctxRaw !== 'string') return bad('"context" must be a string.');
            if (p.prompt.length + ctxRaw.length > limits.maxPromptChars) {
                return bad(`Prompt + context exceeds limit of ${limits.maxPromptChars} characters.`, 'prompt_too_long');
            }
            const subjR = optStr(p, 'subject', 100); if (!subjR.ok) return subjR;
            const maxTokens = clampInt(p.maxTokens, 50, limits.maxTokensPerCall, Math.min(300, limits.maxTokensPerCall));
            const fromChar = resolveVisibleChar(cast, fromR.value, owner, { allowKnownMystery: true });
            if (!fromChar) return bad('Character is not available.', 'not_found');
            return {
                ok: true,
                value: {
                    from: fromChar.id, channel,
                    prompt: cleanBlock(p.prompt, limits.maxPromptChars),
                    context: cleanBlock(ctxRaw, limits.maxPromptChars),
                    subject: subjR.value,
                    maxTokens,
                },
            };
        }

        case 'web.adjust': {
            const aR = reqStr(p, 'a', 64, { rejectOver: true }); if (!aR.ok) return aR;
            const bR = reqStr(p, 'b', 64, { rejectOver: true }); if (!bR.ok) return bR;
            const cA = resolveVisibleChar(cast, aR.value, owner);
            const cB = resolveVisibleChar(cast, bR.value, owner);
            if (!cA || !cB) return bad('Character is not available.', 'not_found');
            if (cA.id === cB.id) return bad('"a" and "b" must be different characters.');
            const relR = optStr(p, 'rel', 40, { rejectOver: true }); if (!relR.ok) return relR;
            const noteR = optStr(p, 'note', 300, { rejectOver: true }); if (!noteR.ok) return noteR;
            let feelDelta = null;
            let clamped = false;
            if (p.feelDelta !== undefined && p.feelDelta !== null) {
                if (typeof p.feelDelta === 'number' && Number.isFinite(p.feelDelta)) {
                    const c = Math.max(-FEEL_STEP, Math.min(FEEL_STEP, Math.round(p.feelDelta)));
                    if (c !== p.feelDelta) clamped = true;
                    feelDelta = { warmth: c };
                } else if (isPlain(p.feelDelta)) {
                    feelDelta = {};
                    for (const k of Object.keys(p.feelDelta)) {
                        if (!FEELS.includes(k)) return bad(`Unsupported feelDelta field "${k}".`);
                        const n = Number(p.feelDelta[k]);
                        if (!Number.isFinite(n)) return bad(`feelDelta.${k} must be a finite number.`);
                        const c = Math.max(-FEEL_STEP, Math.min(FEEL_STEP, Math.round(n)));
                        if (Math.abs(n) > FEEL_STEP) clamped = true;
                        feelDelta[k] = c;
                    }
                    if (!Object.keys(feelDelta).length) feelDelta = null;
                } else {
                    return bad('"feelDelta" must be a number or { trust, warmth, tension }.');
                }
            }
            let thread = null;
            if (p.thread !== undefined && p.thread !== null && p.thread !== '') {
                if (typeof p.thread === 'string') {
                    if (p.thread.length > 240) return bad('"thread" exceeds maximum length of 240 characters.');
                    const tx = cleanLine(p.thread, 240);
                    if (tx) thread = { action: 'open', text: tx };
                } else if (isPlain(p.thread)) {
                    const act = p.thread.action === 'close' ? 'close' : 'open';
                    const tx = cleanLine(p.thread.text || '', 240);
                    if (!tx) return bad('"thread.text" is required.');
                    thread = { action: act, text: tx };
                } else {
                    return bad('"thread" must be a string or { text, action }.');
                }
            }
            if (!relR.value && !feelDelta && !noteR.value && !thread) {
                return bad('Provide at least one of rel, feelDelta, note, or thread.');
            }
            return { ok: true, value: { a: cA.id, b: cB.id, rel: relR.value, feelDelta, clamped, note: noteR.value, thread } };
        }

        case 'flags.get': {
            const fr = resolveFlagName(appId, p.name, limits.allowedFlags);
            if (!fr.ok) return fr;
            return { ok: true, value: fr };
        }

        case 'flags.set': {
            const fr = resolveFlagName(appId, p.name, limits.allowedFlags);
            if (!fr.ok) return fr;
            if (!hasOwn(p, 'value')) return bad('"value" is required.');
            const v = p.value;
            if (v === null || typeof v === 'boolean') return { ok: true, value: Object.assign({}, fr, { value: v }) };
            if (typeof v === 'number') {
                if (!Number.isFinite(v)) return bad('"value" must be a finite number.');
                return { ok: true, value: Object.assign({}, fr, { value: v }) };
            }
            if (typeof v === 'string') {
                if (v.length > MAX_FLAG_STR_LEN) return bad(`Flag string value exceeds ${MAX_FLAG_STR_LEN} characters.`);
                return { ok: true, value: Object.assign({}, fr, { value: stripCtrl(v) }) };
            }
            return bad('Flag value must be a string, number, boolean, or null.');
        }

        case 'notify': {
            const titleR = optStr(p, 'title', 60); if (!titleR.ok) return titleR;
            const bodyR = reqStr(p, 'body', 240); if (!bodyR.ok) return bodyR;
            let badge = '';
            if (p.badge !== undefined && p.badge !== null && p.badge !== '') {
                if (typeof p.badge === 'number' && Number.isFinite(p.badge)) badge = String(Math.max(0, Math.min(999, Math.round(p.badge))));
                else if (typeof p.badge === 'string') badge = cleanLine(p.badge, 16);
                else return bad('"badge" must be a short string or number.');
            }
            return { ok: true, value: { title: titleR.value, body: bodyR.value, badge } };
        }

        case 'ai.ask': {
            if (typeof p.prompt !== 'string' || !p.prompt.trim()) return bad('"prompt" is required.');
            const sysRaw = p.system == null ? '' : p.system;
            if (typeof sysRaw !== 'string') return bad('"system" must be a string.');
            if (p.prompt.length + sysRaw.length > limits.maxPromptChars) {
                return bad(`Prompt + system exceeds limit of ${limits.maxPromptChars} characters.`, 'prompt_too_long');
            }
            if (p.json !== undefined && typeof p.json !== 'boolean') return bad('"json" must be a boolean.');
            const maxTokens = clampInt(p.maxTokens, 50, limits.maxTokensPerCall, Math.min(400, limits.maxTokensPerCall));
            return {
                ok: true,
                value: {
                    prompt: cleanBlock(p.prompt, limits.maxPromptChars),
                    system: cleanBlock(sysRaw, limits.maxPromptChars),
                    maxTokens,
                    json: p.json === true,
                },
            };
        }

        default:
            return bad(`Unknown capability method "${method}".`, 'unknown_method');
    }
}

function validateExtSchema(schema, payload) {
    if (!schema) return { ok: true, value: payload };
    if (typeof schema === 'function') {
        const r = schema(payload);
        if (r === true) return { ok: true, value: payload };
        if (isPlain(r) && typeof r.ok === 'boolean') return r.ok ? { ok: true, value: r.value !== undefined ? r.value : payload } : bad(String(r.error || 'Invalid payload.'), r.code || 'invalid_payload');
        return bad(typeof r === 'string' ? r : 'Invalid payload.');
    }
    if (isPlain(schema)) {
        const out = {};
        for (const [k, rule] of Object.entries(schema)) {
            if (BAD_KEYS.has(k)) continue;
            const r = typeof rule === 'string' ? { type: rule } : (isPlain(rule) ? rule : {});
            const has = hasOwn(payload, k) && payload[k] !== undefined && payload[k] !== null;
            if (!has) {
                if (r.required) return bad(`"${k}" is required.`);
                continue;
            }
            const v = payload[k];
            if (r.type === 'string') {
                if (typeof v !== 'string') return bad(`"${k}" must be a string.`);
                if (r.max && v.length > r.max) return bad(`"${k}" exceeds maximum length of ${r.max}.`);
                out[k] = cleanBlock(v, r.max || 500);
            } else if (r.type === 'number') {
                if (typeof v !== 'number' || !Number.isFinite(v)) return bad(`"${k}" must be a finite number.`);
                if (r.min != null && v < r.min) return bad(`"${k}" must be >= ${r.min}.`);
                if (r.max != null && v > r.max) return bad(`"${k}" must be <= ${r.max}.`);
                out[k] = v;
            } else if (r.type === 'boolean') {
                if (typeof v !== 'boolean') return bad(`"${k}" must be a boolean.`);
                out[k] = v;
            } else {
                out[k] = v;
            }
        }
        return { ok: true, value: out };
    }
    return { ok: true, value: payload };
}

/* ---------- pre-flight estimates & summaries ---------- */

export function estimateRpcCall(method, val, settings, m, extSpec = null) {
    const s = settings || {};
    if (method === 'ai.ask') {
        const inTok = tokGuess(val.prompt) + tokGuess(val.system) + 80;
        return estimateCall('app-ai', s, m, { inTok, outCap: val.maxTokens });
    }
    if (method === 'reply') {
        const md = (m && isPlain(m.minds) && val.from && hasOwn(m.minds, val.from)) ? m.minds[val.from] : null;
        const mindChars = md && Array.isArray(md.facts) ? md.facts.reduce((acc, f) => acc + String((f && f.text) || '').length, 0) : 0;
        const mindTok = Math.ceil(Math.ceil(mindChars / 4) / 50) * 50;
        const inTok = tokGuess(val.prompt) + tokGuess(val.context) + 450 + mindTok;
        return estimateCall('app-ai', s, m, { inTok, outCap: val.maxTokens });
    }
    if (method === 'images.generate') {
        const cost = calcCost({ images: 1 }, (s && s.usage) || {});
        const costTag = cost > 0 ? ` (≈${formatCost(cost)})` : '';
        return { kind: 'pictures', label: 'Generate image', inTok: 0, outCap: 0, total: 0, images: 1, cost, isFree: false, badge: `1 image${costTag}` };
    }
    if (method === 'subscribe') {
        const inTok = tokGuess(val.prompt) + 350;
        const est = estimateCall('app-ai', s, m, { inTok, outCap: val.maxTokens });
        return Object.assign({}, est, { recurring: true, badge: `${est.badge} · every ${val.every} ${val.unit}` });
    }
    if (method === 'automations.createEvent') {
        const est = estimateCall('events', s, m, { outCap: val.maxTokens });
        return Object.assign({}, est, { recurring: !!val.recurring, badge: `${est.badge} when triggered` });
    }
    if (method === 'automations.createRule' && val.usesAi) {
        const est = estimateCall('rules', s, m, { outCap: val.maxTokens });
        return Object.assign({}, est, { recurring: val.often.mode !== 'once', badge: `${est.badge} when triggered` });
    }
    if (extSpec && typeof extSpec.estimate === 'function') {
        try { return extSpec.estimate(val, { settings: s, m }) || null; } catch (e) { return null; }
    }
    return null;
}

function summarizeRpc(method, val, extSpec = null) {
    switch (method) {
        case 'schedule': return `Book "${val.title}" (${val.day ? 'Day ' + val.day : val.date || (val.inDays != null ? `in ${val.inDays}d` : 'date?')}${val.time ? ' ' + val.time : ''})`;
        case 'unschedule': return `Cancel booking "${val.id}"`;
        case 'lore.upsert': return `Stage lore "${val.title}" (key: ${val.key}, knowers: ${val.knowers.join(', ')})`;
        case 'automations.createEvent': return `Create event "${val.name}" (≤${val.maxTokens} tok, ${val.mode})`;
        case 'automations.createRule': return `Create rule "${val.name}" (${val.then.action}${val.usesAi ? `, ≤${val.maxTokens} tok` : ', no AI'})`;
        case 'automations.cancel': return `Cancel automation "${val.id}"`;
        case 'subscribe': return `Subscribe ${val.target} to "${val.name}" (${val.channel}, every ${val.every} ${val.unit}, ≤${val.maxTokens} tok)`;
        case 'unsubscribe': return `Unsubscribe "${val.query}"`;
        case 'images.list': return 'List approved local images';
        case 'images.get': return `Read image "${cleanLine(val.id, 60)}"`;
        case 'images.pick': return 'Open local image picker';
        case 'images.generate': return `Generate ${val.kind} image: "${cleanLine(val.desc || val.prompt, 80)}"`;
        case 'reply': return `Ask ${val.from} to reply (${val.channel}, ≤${val.maxTokens} tok): "${cleanLine(val.prompt, 80)}"`;
        case 'web.adjust': {
            const bits = [];
            if (val.rel) bits.push(`rel=${val.rel}`);
            if (val.feelDelta) bits.push(`feel ${Object.entries(val.feelDelta).map(([k, v]) => `${k} ${v >= 0 ? '+' : ''}${v}`).join(', ')}`);
            if (val.note) bits.push('note');
            if (val.thread) bits.push(`thread (${val.thread.action})`);
            return `Adjust ${val.a} → ${val.b}: ${bits.join('; ')}`;
        }
        case 'flags.get': return `Read flag "${val.key}"`;
        case 'flags.set': return `Set flag "${val.key}" = ${cleanLine(JSON.stringify(val.value), 60)}`;
        case 'notify': return `Notify: "${cleanLine(val.body, 80)}"`;
        case 'ai.ask': return `AI prompt (≤${val.maxTokens} tok${val.json ? ', JSON' : ''}): "${cleanLine(val.prompt, 80)}"`;
        default:
            if (extSpec && typeof extSpec.summary === 'function') {
                try { return cleanLine(extSpec.summary(val), 200) || method; } catch (e) { /* */ }
            }
            return method;
    }
}

/* ---------- dry-run sandbox ---------- */

export function createAppSandbox({ appId = '', ownerId = '', state = {}, data = {}, scheduled = [], flags = {}, subscriptions = [], automations = [] } = {}) {
    return {
        appId: String(appId || ''),
        ownerId: String(ownerId || ''),
        state: isPlain(state) ? sanitizeJsonValue(clone(state)) : {},
        data: isPlain(data) ? sanitizeJsonValue(clone(data)) : {},
        schedule: Array.isArray(scheduled) ? clone(scheduled) : [],
        flags: Object.assign(Object.create(null), isPlain(flags) ? clone(flags) : {}),
        subscriptions: Array.isArray(subscriptions) ? clone(subscriptions) : [],
        automations: Array.isArray(automations) ? clone(automations) : [],
        lore: [],
        notifications: [],
        images: [],
        actions: [],
        calls: [],
    };
}

function filterImages(list, val, appId) {
    return list.filter(it => {
        if (val.kind && String(it.kind || '').toLowerCase() !== val.kind) return false;
        if (val.tag && !(it.tags || []).some(t => String(t).toLowerCase() === val.tag)) return false;
        if (val.owner && String(it.owner || '') !== val.owner) return false;
        if (val.appOnly && !sameAppId(it.appId, appId)) return false;
        return true;
    });
}

async function executeDryRun(method, val, { appId, appLabel, owner, m, sandbox, host, extSpec, perms, limits, nowMs }) {
    const sb = sandbox || createAppSandbox({ appId, ownerId: owner });
    if (extSpec) {
        if (typeof extSpec.dryRun === 'function') {
            const out = await extSpec.dryRun(val, { appId, owner, sandbox: sb, method });
            if (isPlain(out) && out.ok === false) {
                const msg = (host && typeof host.redactError === 'function')
                    ? host.redactError(out.error, 'Capability request failed.')
                    : (cleanLine(out.error || '', 240) || 'Capability request failed.');
                return bad(msg, out.code || 'error');
            }
            return { ok: true, result: isPlain(out) && hasOwn(out, 'result') ? out.result : out };
        }
        return { ok: true, result: { ok: true, dryRun: true, method } };
    }
    switch (method) {
        case 'capabilities':
            return { ok: true, result: { permissions: Object.assign({}, perms), limits: clone(limits), registered: listCapabilityNamespaces(), dryRun: true } };
        case 'schedule': {
            const clock = (m && m.clock) || {};
            let day = val.day;
            let date = val.date;
            if (!day && !date && val.inDays != null) {
                if (clock.day) day = Number(clock.day) + val.inDays;
                else if (clock.date) date = addIsoDays(clock.date, val.inDays);
                else day = 1 + val.inDays;
            }
            if (!day && !date) day = (Number(clock.day) || 1) + 1;
            const evId = `dry-app-${slug(appId)}-${slug(owner)}-${val.id}`;
            const item = { id: val.id, evId, appId, owner, title: val.title, day, date, time: val.time, with: val.with.slice(), where: val.where, status: 'booked', dryRun: true };
            sb.schedule = sb.schedule.filter(x => !(x && x.id === val.id && x.appId === appId));
            pushCapped(sb.schedule, item, MAX_SANDBOX_ITEMS);
            return { ok: true, result: clone(item) };
        }
        case 'unschedule': {
            const sid = slug(val.id) || val.id;
            const mine = sb.schedule.find(x => x && (x.appId === appId || !x.appId) && (x.id === val.id || x.id === sid || x.evId === val.id));
            if (!mine) {
                const other = ((m && m.appSchedule) || []).find(x => x && (x.id === val.id || x.evId === val.id) && x.appId !== appId);
                if (other) return bad('Cannot cancel a booking created by another app.', 'forbidden');
                return bad('Booking not found.', 'not_found');
            }
            mine.status = 'cancelled';
            return { ok: true, result: { ok: true, id: mine.id, status: 'cancelled', dryRun: true } };
        }
        case 'lore.upsert': {
            const idx = sb.lore.findIndex(x => x.key === val.key);
            const rec = { id: idx >= 0 ? sb.lore[idx].id : `dry-lo-${slug(val.key) || '1'}`, key: val.key, title: val.title, content: val.content, keys: val.keys.slice(), knowers: val.knowers.slice(), staged: true, updated: idx >= 0, book: 'PhoneSim · Preview', dryRun: true };
            if (idx >= 0) sb.lore[idx] = rec; else pushCapped(sb.lore, rec, MAX_SANDBOX_ITEMS);
            return { ok: true, result: { id: rec.id, key: rec.key, title: rec.title, staged: true, updated: rec.updated, book: rec.book, dryRun: true } };
        }
        case 'automations.createEvent': {
            const id = val.id || nextId('dry-ev');
            const rec = { id, kind: 'event', name: val.name, enabled: val.enabled !== false, maxTokens: val.maxTokens, runs: 0, appId, dryRun: true };
            sb.automations = sb.automations.filter(x => x.id !== id);
            pushCapped(sb.automations, rec, MAX_SANDBOX_ITEMS);
            return { ok: true, result: clone(rec) };
        }
        case 'automations.createRule': {
            const id = val.id || nextId('dry-ru');
            const rec = { id, kind: 'rule', name: val.name, action: val.then.action, enabled: val.enabled !== false, maxTokens: val.maxTokens, runs: 0, appId, dryRun: true };
            sb.automations = sb.automations.filter(x => x.id !== id);
            pushCapped(sb.automations, rec, MAX_SANDBOX_ITEMS);
            return { ok: true, result: clone(rec) };
        }
        case 'automations.cancel': {
            const idx = sb.automations.findIndex(x => x && x.id === val.id);
            if (idx < 0) return bad('Automation not found.', 'not_found');
            const [rm] = sb.automations.splice(idx, 1);
            return { ok: true, result: { ok: true, id: rm.id, kind: rm.kind, dryRun: true } };
        }
        case 'automations.list':
            return { ok: true, result: sb.automations.map(x => ({ id: x.id, kind: x.kind, name: x.name, enabled: !!x.enabled, maxTokens: x.maxTokens || 0, runs: x.runs || 0 })) };
        case 'subscribe': {
            const id = `sub-${slug(appId)}-${slug(val.target)}-${val.subId}`;
            const rec = { id, subId: val.subId, name: val.name, channel: val.channel, every: val.every, unit: val.unit, maxTokens: val.maxTokens, target: val.target, enabled: true, paused: false, clamped: val.clamped, dryRun: true };
            sb.subscriptions = sb.subscriptions.filter(x => x.id !== id);
            pushCapped(sb.subscriptions, rec, MAX_SANDBOX_ITEMS);
            return { ok: true, result: clone(rec) };
        }
        case 'unsubscribe': {
            const q = val.query.toLowerCase();
            const idx = sb.subscriptions.findIndex(x => x && (x.id === val.query || x.subId === val.query || x.subId === slug(val.query) || String(x.name || '').toLowerCase() === q));
            if (idx < 0) return bad('Subscription not found.', 'not_found');
            const [rm] = sb.subscriptions.splice(idx, 1);
            return { ok: true, result: { ok: true, id: rm.id, subId: rm.subId, dryRun: true } };
        }
        case 'subscriptions':
            return { ok: true, result: clone(sb.subscriptions) };
        case 'images.list': {
            const live = (perms && perms.images === 'allow' && host && typeof host.listAllowedImages === 'function') ? host.listAllowedImages(owner, appId) : [];
            const all = [...live, ...sb.images];
            return { ok: true, result: filterImages(all, val, appId).map(publicImageMeta) };
        }
        case 'images.get': {
            const sbHit = findAllowedAppImage(sb.images, val.id);
            if (sbHit) return { ok: true, result: sbHit.url };
            if (!perms || perms.images !== 'allow') return { ok: true, result: DRY_RUN_PNG_DATA_URL };
            const live = host && typeof host.listAllowedImages === 'function' ? host.listAllowedImages(owner, appId) : [];
            const hit = findAllowedAppImage(live, val.id, { origin: host && host.origin });
            if (!hit) return { ok: true, result: '' };
            if (host && typeof host.relayImage === 'function') {
                const dataUrl = await host.relayImage(hit.url, live.map(x => x.url));
                return { ok: true, result: dataUrl || '' };
            }
            return { ok: true, result: DRY_RUN_PNG_DATA_URL };
        }
        case 'images.pick': {
            const canLive = !!(perms && perms.images === 'allow');
            const live = (canLive && host && typeof host.listAllowedImages === 'function') ? filterImages(host.listAllowedImages(owner, appId), val, appId) : [];
            const first = live[0];
            if (first) {
                const dataUrl = host && typeof host.relayImage === 'function' ? await host.relayImage(first.url, [first.url]) : '';
                return { ok: true, result: { id: first.id, key: first.key, desc: first.desc, kind: first.kind, url: dataUrl || DRY_RUN_PNG_DATA_URL, dryRun: true } };
            }
            const sbFirst = filterImages(sb.images, val, appId)[0];
            if (sbFirst) {
                return { ok: true, result: { id: sbFirst.id, key: sbFirst.key, desc: sbFirst.desc, kind: sbFirst.kind, url: sbFirst.url || DRY_RUN_PNG_DATA_URL, dryRun: true } };
            }
            return { ok: true, result: { id: 'dry-pick-1', key: 'dry-pick-1', desc: 'Sample preview image', kind: 'photo', url: DRY_RUN_PNG_DATA_URL, dryRun: true } };
        }
        case 'images.generate': {
            const id = nextId('dry-img-');
            const rec = { id, key: id, kind: val.kind, desc: val.desc, owner: val.owner, tags: ['apps/' + appId, 'dry-run'], appId, url: DRY_RUN_PNG_DATA_URL, aliases: [], assetId: '', name: id };
            pushCapped(sb.images, rec, MAX_SANDBOX_ITEMS);
            return { ok: true, result: { id, key: id, url: DRY_RUN_PNG_DATA_URL, desc: val.desc, kind: val.kind, owner: val.owner, appId, dryRun: true } };
        }
        case 'reply':
            return { ok: true, result: { ok: true, from: val.from, channel: val.channel, text: `[Sandbox reply from ${val.from}] Got it — "${cleanLine(val.prompt, 60)}"`, delivered: false, tokens: 0, dryRun: true } };
        case 'web.adjust': {
            const applied = [];
            if (val.rel) applied.push('rel');
            if (val.feelDelta) applied.push('feel');
            if (val.note) applied.push('note');
            if (val.thread) applied.push('thread');
            return { ok: true, result: { ok: true, applied, a: val.a, b: val.b, clamped: val.clamped, lockedSkipped: [], dryRun: true } };
        }
        case 'flags.get': {
            if (hasOwn(sb.flags, val.key)) return { ok: true, result: sb.flags[val.key] };
            if (!val.namespaced && (!perms || perms.flags !== 'allow')) return { ok: true, result: null };
            const af = m && isPlain(m.appFlags) ? m.appFlags : null;
            if (af && hasOwn(af, val.key)) return { ok: true, result: af[val.key] };
            if (m && Array.isArray(m.flags) && m.flags.includes(val.key)) return { ok: true, result: true };
            return { ok: true, result: null };
        }
        case 'flags.set': {
            if (!hasOwn(sb.flags, val.key)) {
                const fks = Object.keys(sb.flags);
                if (fks.length >= MAX_SANDBOX_ITEMS * 2) delete sb.flags[fks[0]];
            }
            sb.flags[val.key] = val.value;
            return { ok: true, result: { ok: true, name: val.key, value: val.value, dryRun: true } };
        }
        case 'notify': {
            const rec = { title: val.title || appLabel, body: val.body, badge: val.badge, at: nowMs };
            pushCapped(sb.notifications, rec, MAX_SANDBOX_ITEMS);
            return { ok: true, result: { ok: true, title: rec.title, body: rec.body, badge: rec.badge, dryRun: true } };
        }
        case 'ai.ask': {
            if (val.json) {
                const mock = { ok: true, sandbox: true, summary: `Mock response for: ${cleanLine(val.prompt, 60)}` };
                return { ok: true, result: { text: JSON.stringify(mock), json: mock, tokens: 0, dryRun: true } };
            }
            return { ok: true, result: { text: `[Sandbox AI] Mock response for "${cleanLine(val.prompt, 80)}".`, tokens: 0, dryRun: true } };
        }
        default:
            return bad(`Unknown capability method "${method}".`, 'unknown_method');
    }
}

/* ---------- main dispatcher ---------- */

/**
 * Dispatch one validated `PHX` RPC call (live or dry-run).
 * `host` supplies SillyTavern/index.js side effects so this module remains pure and testable.
 */
export async function dispatchAppRpc({
    appId: rawAppId,
    owner: rawOwner,
    method: rawMethod,
    payload: rawPayload,
    gesture = false,
    hostGesture = undefined,
    dryRun = false,
    sandboxState = null,
    inline = false,
    confirmFn = null,
    onAllowImg = null,
    now = null,
    appLabel: appLabelHint = '',
} = {}, host = {}) {
    const nowFn = typeof now === 'function' ? now : (typeof host.now === 'function' ? host.now : Date.now);
    const nowMs = Number(nowFn()) || Date.now();
    const appId = normalizeAppId(rawAppId);
    if (!appId) return bad('Invalid appId.', 'invalid_app');
    const owner = typeof rawOwner === 'string' ? slug(rawOwner.trim()) : '';
    if (!owner || BAD_KEYS.has(owner)) return bad('Invalid phone owner.', 'invalid_owner');
    const method = typeof rawMethod === 'string' ? rawMethod.trim() : '';
    if (!method || method.length > 80 || BAD_KEYS.has(method)) return bad('Unknown capability method.', 'unknown_method');

    const builtinSpec = hasOwn(BUILTIN_METHODS, method) ? BUILTIN_METHODS[method] : null;
    const extSpec = !builtinSpec ? (_extMethods.get(method) || null) : null;
    const spec = builtinSpec || extSpec;
    if (!spec) return bad(`Unknown or forbidden capability method "${method}".`, 'unknown_method');

    // Inline (non-popout) frames may never execute mutating or AI actions.
    if (inline && (spec.mutating || spec.ai || method === 'images.pick')) {
        return bad('Open the pop-out phone to run interactive app actions.', 'inline_readonly');
    }

    const m = typeof host.getMem === 'function' ? host.getMem() : host.mem;
    if (!m && !dryRun) return bad('No active chat.', 'no_chat');
    let settings = typeof host.getSettings === 'function' ? host.getSettings() : (host.settings || {});
    const isAlive = typeof host.isAlive === 'function' ? host.isAlive : (() => true);
    let cast = (m && isPlain(m.cast)) ? m.cast : {};
    const prof = profileOf(m, appId);
    const hadProf = !!prof;
    const hadOwner = hasOwn(cast, owner);
    const appLabel = cleanLine(appLabelHint || (prof && prof.label) || appId.replace(/^x-/, ''), 40) || appId;
    let perms = resolveAppPermissions(m, appId);
    let limits = resolveAppLimits(m, appId, settings);
    const safeErr = (err, fallback) => {
        if (typeof host.redactError === 'function') {
            try {
                const out = cleanLine(host.redactError(err, fallback), 240);
                return out || fallback;
            } catch (e) { return fallback; }
        }
        const raw = String((err && err.message) || err || '');
        const cleaned = redactSecrets(raw, settings).replace(/https?:\/\/[^\s"'<>)]+/gi, '[redacted-url]');
        return cleanLine(cleaned, 240) || fallback;
    };

    // 1. Validate raw payload (prototype keys, DAG bounds, depth, UTF-8 size)
    const rawCheck = validateRawPayload(rawPayload);
    if (!rawCheck.ok) return rawCheck;

    // 2. Check capability 'off' before schema/character resolution (prevents probing while disabled)
    const capKey = spec.cap;
    let perm = capKey ? (hasOwn(perms, capKey) ? perms[capKey] : 'off') : 'allow';
    if (perm === 'off') {
        if (dryRun) {
            const logEntry = { at: nowMs, kind: 'rpc', method, appId, owner, ok: false, code: 'permission_denied', summary: method, perm, wouldAsk: false, estTokens: 0, estCost: 0, estBadge: '', dryRun: true };
            if (sandboxState && Array.isArray(sandboxState.calls)) pushCapped(sandboxState.calls, logEntry, MAX_PREVIEW_LOG);
            return { ok: false, code: 'permission_denied', error: `Capability "${capKey}" is turned off for ${appLabel}.`, dryRun: true, perm, wouldAsk: false, estTokens: 0, estCost: 0, est: null, logEntry };
        }
        return bad(`Capability "${capKey}" is turned off for ${appLabel}.`, 'permission_denied');
    }

    // 3. Validate per-method schema
    const valRes = builtinSpec
        ? validateBuiltinPayload(method, rawCheck.value, { appId, owner, limits, cast, m })
        : validateExtSchema(extSpec.schema, rawCheck.value);
    if (!valRes.ok) return valRes;
    let val = valRes.value;

    // 4. Permission mode & pre-flight estimate
    const isOwnRead = !!(spec.ownRead && (method !== 'flags.get' || val.namespaced));
    let est = estimateRpcCall(method, val, settings, m, extSpec);
    const estTokens = est ? (Number(est.total) || 0) : 0;
    const estCost = est ? (Number(est.cost) || 0) : 0;
    let summary = summarizeRpc(method, val, extSpec);
    const wouldAsk = perm === 'ask' && !isOwnRead;

    // 5. Dry-run / sandbox execution (zero live mutations, zero save(), zero AI/image calls)
    if (dryRun) {
        const dr = await executeDryRun(method, val, { appId, appLabel, owner, m, sandbox: sandboxState, host, extSpec, perms, limits, nowMs });
        if (!isAlive()) return bad('Chat changed.', 'chat_changed');
        const logEntry = {
            at: nowMs, kind: 'rpc', method, appId, owner, ok: !!dr.ok, code: dr.code || '', error: dr.error || '',
            summary, perm, wouldAsk, estTokens, estCost, estBadge: est ? est.badge : '', dryRun: true,
        };
        if (sandboxState && Array.isArray(sandboxState.calls)) pushCapped(sandboxState.calls, logEntry, MAX_PREVIEW_LOG);
        return Object.assign({}, dr, { dryRun: true, perm, wouldAsk, estTokens, estCost, est, logEntry });
    }

    // 6. Pre-prompt AI/gesture/rate-limit/single-flight checks (prevents popup-spamming loops)
    const rt = host.runtime || createBridgeRuntime();
    if (!rt.pendingAsk) rt.pendingAsk = new Set();
    if (!rt.pendingPick) rt.pendingPick = new Set();
    const turnKey = typeof host.getTurnKey === 'function' ? String(host.getTurnKey()) : `${m.chatId || ''}:${m.turn || 0}`;
    if (spec.ai) {
        if (limits.requireUserGesture && !hasValidUserGesture(gesture, hostGesture)) {
            return bad('This action requires a recent user click or key press inside the app.', 'gesture_required');
        }
        const rc = checkAiRate(rt, appId, limits, turnKey, nowMs);
        if (!rc.ok) return rc;
    }
    if (method === 'images.pick') {
        if (!hasValidUserGesture(gesture, hostGesture)) {
            return bad('Opening the image picker requires a recent user click or key press inside the app.', 'gesture_required');
        }
        if (rt.pendingPick.size > 0) {
            return bad('An image picker is already open.', 'busy');
        }
    }
    if (method === 'notify') {
        const nc = checkAndConsumeNotifyRate(rt, appId, limits, nowMs, false);
        if (!nc.ok) return nc;
    }

    // 7. Ask confirmation when required (single-flight per app + post-await TOCTOU re-check)
    let approvedByUser = false;
    if (wouldAsk) {
        const ask = typeof confirmFn === 'function' ? confirmFn : host.confirm;
        if (typeof ask !== 'function') {
            return bad(`Permission prompt required for "${method}" (${capKey}).`, 'permission_denied');
        }
        if (rt.pendingAsk.has(appId)) {
            return bad('Another permission prompt is already open for this app.', 'busy');
        }
        rt.pendingAsk.add(appId);
        let decision;
        try {
            decision = await ask({ appId, appLabel, owner, capability: capKey, method, summary, payload: clone(val), estimate: est });
        } finally {
            rt.pendingAsk.delete(appId);
        }
        if (!isAlive()) return bad('Chat changed.', 'chat_changed');
        const allowAlways = decision === 'always' || (isPlain(decision) && decision.always === true);
        const allowed = decision === true || decision === 1 || decision === 'allow' || allowAlways || (isPlain(decision) && decision.allow === true);
        if (!allowed) {
            return bad(`Denied by user: ${summary}`, 'permission_denied');
        }
        const curProf = profileOf(m, appId);
        if (hadProf && !curProf) return bad('App is no longer available.', 'not_found');
        if (curProf && curProf.disabled) return bad(`App "${appLabel}" is disabled.`, 'permission_denied');
        const curCast = isPlain(m.cast) ? m.cast : {};
        if (hadOwner && !hasOwn(curCast, owner)) return bad('Phone owner is no longer available.', 'not_found');
        settings = typeof host.getSettings === 'function' ? host.getSettings() : (host.settings || {});
        perms = resolveAppPermissions(m, appId);
        limits = resolveAppLimits(m, appId, settings);
        perm = capKey ? (hasOwn(perms, capKey) ? perms[capKey] : 'off') : 'allow';
        if (perm === 'off') {
            return bad(`Capability "${capKey}" is turned off for ${appLabel}.`, 'permission_denied');
        }
        const prevVal = val;
        const reVal = builtinSpec
            ? validateBuiltinPayload(method, rawCheck.value, { appId, owner, limits, cast: curCast, m })
            : validateExtSchema(extSpec.schema, rawCheck.value);
        if (!reVal.ok) return reVal;
        val = reVal.value;
        if (method === 'schedule' && !rawCheck.value.id && prevVal.id) val.id = prevVal.id;
        if (method === 'subscribe' && !rawCheck.value.id && prevVal.subId) val.subId = prevVal.subId;
        cast = curCast;
        est = estimateRpcCall(method, val, settings, m, extSpec);
        summary = summarizeRpc(method, val, extSpec);
        approvedByUser = true;
        if (allowAlways && typeof host.savePermission === 'function') {
            host.savePermission(appId, capKey, 'allow');
            perms = resolveAppPermissions(m, appId);
            perm = capKey ? (hasOwn(perms, capKey) ? perms[capKey] : 'off') : 'allow';
        }
    }

    // 8. Re-check and consume AI rate slot right before awaiting
    const execNow = Number(nowFn()) || Date.now();
    if (spec.ai) {
        const curTurnKey = typeof host.getTurnKey === 'function' ? String(host.getTurnKey()) : turnKey;
        const rc2 = checkAiRate(rt, appId, limits, curTurnKey, execNow);
        if (!rc2.ok) return rc2;
        consumeAiRate(rt, appId, curTurnKey, execNow);
    }

    const save = () => { if (typeof host.save === 'function') host.save(); };
    const rebuild = () => { if (typeof host.rebuild === 'function') host.rebuild(); };
    const nameOf = id => (typeof host.nameOf === 'function' ? host.nameOf(id) : ((hasOwn(cast, id) && cast[id] && cast[id].name) || id));
    const hasSpoiler = typeof host.hasSpoiler === 'function' ? host.hasSpoiler : null;
    const allowImg = urls => {
        const list = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);
        if (!list.length) return;
        if (typeof onAllowImg === 'function') onAllowImg(list);
        else if (typeof host.onAllowImg === 'function') host.onAllowImg(appId, list, owner);
    };

    // 9. Execute extension capability
    if (extSpec) {
        let out;
        try {
            out = await extSpec.handler(val, {
                m, settings, appId, appLabel, owner, method, perm, approvedByUser, limits,
                source: { appId, owner }, isAlive, save, rebuild, host,
            });
        } catch (err) {
            if (err && err.budget) return bad(safeErr(err, 'Over token budget.'), 'budget_exceeded');
            if (err && (err.chatChanged || err.aborted || err.name === 'AbortError')) return bad('Chat changed.', 'chat_changed');
            return bad(safeErr(err, 'Capability request failed.'), (err && err.code === 'unavailable') ? 'unavailable' : 'error');
        }
        if (!isAlive()) return bad('Chat changed.', 'chat_changed');
        if (isPlain(out) && out.ok === false) return bad(safeErr(out.error, 'Capability request failed.'), out.code || 'error');
        const hasUndo = isPlain(out) && out.undoData !== undefined && (typeof extSpec.undo === 'function' || typeof (_extCaps.get(extSpec.cap) || {}).undo === 'function');
        const result = isPlain(out) && hasOwn(out, 'result') ? out.result : out;
        if (extSpec.mutating || extSpec.ai) {
            recordAppActivity(m, {
                at: execNow, appId, appLabel, owner, method,
                summary: (isPlain(out) && out.summary) || summary,
                tokens: isPlain(out) ? out.tokens : undefined,
                undoable: hasUndo,
                undoData: hasUndo ? { kind: 'ext', data: out.undoData } : null,
            });
            save();
        }
        return { ok: true, result };
    }

    // 10. Execute built-in capability
    switch (method) {
        case 'capabilities':
            return { ok: true, result: { permissions: Object.assign({}, perms), limits: clone(limits), registered: listCapabilityNamespaces() } };

        case 'schedule': {
            const clock = m.clock || {};
            let day = val.day;
            let date = val.date;
            if (!day && !date && val.inDays != null) {
                if (clock.day) day = Number(clock.day) + val.inDays;
                else if (clock.date && isValidIsoDate(clock.date)) date = addIsoDays(clock.date, val.inDays);
            }
            if (!day && !date) {
                return bad('A booking needs a story day or date. Set the story clock first if it has none.', 'missing_date');
            }
            m.events = Array.isArray(m.events) ? m.events : [];
            m.appSchedule = Array.isArray(m.appSchedule) ? m.appSchedule : [];
            const evId = `app-${slug(appId)}-${slug(owner)}-${val.id}`;
            const oldEvById = m.events.find(ev => ev && ev.id === evId) || null;
            const oldItemById = m.appSchedule.find(it => it && it.evId === evId) || null;
            if (oldEvById && (appSourceIdOf(oldEvById) !== appId || (oldEvById.source && oldEvById.source.owner && oldEvById.source.owner !== owner))) {
                return bad('Cannot overwrite a booking created by another app or owner.', 'forbidden');
            }
            if (oldItemById && (appSourceIdOf(oldItemById) !== appId || oldItemById.owner !== owner)) {
                return bad('Cannot overwrite a booking created by another app or owner.', 'forbidden');
            }
            const oldItem = oldItemById || m.appSchedule.find(it => it && appSourceIdOf(it) === appId && it.owner === owner && it.id === val.id) || null;
            const oldEv = oldEvById || (oldItem && oldItem.evId ? m.events.find(ev => ev && ev.id === oldItem.evId && appSourceIdOf(ev) === appId) : null) || null;
            const effEvId = (oldItem && oldItem.evId) ? oldItem.evId : evId;
            if (oldEv && oldEv.runs) return bad('That booking already happened in the story.', 'already_ran');
            if (!oldItem || oldItem.status === 'cancelled') {
                const activeCount = m.appSchedule.filter(it => it && appSourceIdOf(it) === appId && it.status !== 'cancelled').length;
                if (activeCount >= limits.maxBookings) {
                    return bad(`App reached its limit of ${limits.maxBookings} bookings.`, 'limit_reached');
                }
            }
            const who = nameOf(owner);
            const names = val.with.map(nameOf).join(' and ');
            const when = day ? `Day ${day}` : date;
            const evCap = clampAutoTokens((settings.events && settings.events.tokens) || 600, limits, Math.min(600, autoTokenCeil(limits)));
            const ev = newEvent({
                id: effEvId,
                name: `${val.title} (${who}${names ? ' with ' + names : ''})`,
                type: 'time',
                reach: 'private',
                targets: [owner, ...val.with],
                outputs: val.where === 'story' ? ['alert'] : ['alert', 'dm', 'call'],
                mode: (settings.events && settings.events.mode) || 'approve',
                chance: 100, recurring: false, maxRuns: 1, cooldownTurns: 0,
                tokens: evCap, maxTokens: evCap,
                isolated: true,
                noMediaGenerate: true,
                media: { generate: false, where: 'ai', prompt: '' },
                timing: { kind: 'date', when },
                prompt: `${who} booked "${val.title}" in their ${appLabel} app for ${when}${val.time ? ' at ' + val.time : ''}${names ? ' with ' + names : ''}.${val.details ? ' Details: ' + val.details : ''} It is now that day. Show the lead-up on the phones of the people involved (a reminder, a confirmation, a last-minute message). The appointment itself and how it goes belong to the story.`,
                source: { appId, app: appId, owner, id: val.id, kind: 'schedule' },
            });
            const item = {
                id: val.id, evId: effEvId, appId, owner, title: val.title, day, date, time: val.time,
                with: val.with.slice(), where: val.where, details: val.details, status: 'booked',
                source: { appId, owner }, at: execNow,
            };
            m.events = m.events.filter(x => !(x && x.id === effEvId && appSourceIdOf(x) === appId));
            m.events.push(ev);
            m.appSchedule = m.appSchedule.filter(x => !(x && x.evId === effEvId && appSourceIdOf(x) === appId && x.owner === owner));
            m.appSchedule.push(item);
            // Bound this app's cancelled history without evicting other apps' active bookings.
            const maxOwnTotal = Math.max(limits.maxBookings * 2, limits.maxBookings + 10);
            let ownTotal = m.appSchedule.filter(x => x && appSourceIdOf(x) === appId).length;
            while (ownTotal > maxOwnTotal) {
                const ci = m.appSchedule.findIndex(x => x && appSourceIdOf(x) === appId && x.status === 'cancelled');
                if (ci < 0) break;
                m.appSchedule.splice(ci, 1);
                ownTotal--;
            }
            while (m.appSchedule.length > 200) {
                const ci = m.appSchedule.findIndex(x => x && appSourceIdOf(x) === appId && x.status === 'cancelled');
                const ai = ci >= 0 ? ci : m.appSchedule.findIndex(x => x && x.status === 'cancelled');
                if (ai < 0) break;
                m.appSchedule.splice(ai, 1);
            }
            const q = typeof host.queueStory === 'function'
                ? host.queueStory({ kind: 'act', by: owner, text: `${who} ${oldEv ? 'moved' : 'booked'} "${val.title}" for ${when}${val.time ? ' at ' + val.time : ''}${names ? ' with ' + names : ''} (in their ${appLabel} app).`, chars: [owner, ...val.with], knowers: [owner], source: { appId, owner } })
                : null;
            recordAppActivity(m, {
                at: execNow, appId, appLabel, owner, method, summary,
                undoable: true,
                undoData: { kind: 'schedule', evId: effEvId, owner, prevItem: oldItem ? clone(oldItem) : null, prevEvent: oldEv ? clone(oldEv) : null, queueId: q && q.id ? q.id : '' },
            });
            save(); rebuild();
            if (typeof host.toast === 'function') host.toast('success', `Booked for ${when}. It will play out on the phones when the story reaches that day.`, appLabel);
            return { ok: true, result: { id: val.id, evId: effEvId, title: val.title, day, date, time: val.time, with: val.with.slice(), where: val.where, status: 'booked' } };
        }

        case 'unschedule': {
            m.events = Array.isArray(m.events) ? m.events : [];
            m.appSchedule = Array.isArray(m.appSchedule) ? m.appSchedule : [];
            const sid = slug(val.id);
            const expectedEvId = `app-${slug(appId)}-${slug(owner)}-${sid}`;
            const ownOf = it => appSourceIdOf(it);
            const matches = it => it && (it.evId === val.id || it.evId === expectedEvId || it.id === val.id || (sid && it.id === sid));
            const mine = m.appSchedule.find(it => matches(it) && ownOf(it) === appId && it.owner === owner);
            if (!mine) {
                const otherItem = m.appSchedule.find(it => matches(it) && (ownOf(it) !== appId || it.owner !== owner));
                const otherEv = m.events.find(ev => ev && (ev.id === val.id || ev.id === expectedEvId) && appSourceIdOf(ev) !== appId);
                if (otherItem || otherEv) return bad('Cannot cancel a booking created by another app or owner.', 'forbidden');
                return bad('Booking not found.', 'not_found');
            }
            const evId = mine.evId || expectedEvId;
            const oldEv = m.events.find(ev => ev && ev.id === evId && appSourceIdOf(ev) === appId) || null;
            const prevItem = clone(mine);
            if (oldEv && !oldEv.runs) m.events = m.events.filter(ev => ev !== oldEv);
            mine.status = 'cancelled';
            const q = typeof host.queueStory === 'function'
                ? host.queueStory({ kind: 'act', by: owner, text: `${nameOf(owner)} cancelled "${mine.title}" in their ${appLabel} app.`, chars: [owner, ...(mine.with || [])], knowers: [owner], source: { appId, owner } })
                : null;
            recordAppActivity(m, {
                at: execNow, appId, appLabel, owner, method, summary,
                undoable: true,
                undoData: { kind: 'unschedule', evId, owner, prevItem, prevEvent: oldEv ? clone(oldEv) : null, queueId: q && q.id ? q.id : '' },
            });
            save(); rebuild();
            return { ok: true, result: { ok: true, id: mine.id, evId, status: 'cancelled' } };
        }

        case 'lore.upsert': {
            const wr = checkWriteProbeRate(rt, appId, execNow);
            if (!wr.ok) return wr;
            const isPub = val.knowers.includes('public');
            const aud = isPub ? [] : [...new Set([owner, ...val.knowers])];
            const hay = `${val.title}\n${val.content}\n${val.keys.join(' ')}`;
            if (detectSecretLeaks(hay, cast, { audience: aud, isPublic: isPub }).length > 0 || (isPub && hasSpoiler && hasSpoiler(hay))) {
                return rejectAppWrite(rt, appId, execNow);
            }
            const charId = isPub ? null : owner;
            const book = typeof host.loreBookFor === 'function'
                ? host.loreBookFor(isPub ? 'world' : 'characters', charId)
                : `PhoneSim · ${isPub ? 'World' : nameOf(owner)}`;
            m.loreInbox = Array.isArray(m.loreInbox) ? m.loreInbox : [];
            const loreMap = isPlain(m.loreMap) ? m.loreMap : {};
            const existingIdx = m.loreInbox.findIndex(it => it && appSourceIdOf(it) === appId && it.appKey === val.key);
            const prev = existingIdx >= 0 ? clone(m.loreInbox[existingIdx]) : null;
            let targetLoreKey = '';
            const bookPrefix = book + '::';
            for (const [lk, info] of Object.entries(loreMap)) {
                if (lk.startsWith(bookPrefix) && info && appSourceIdOf(info) === appId && info.appKey === val.key) { targetLoreKey = lk; break; }
            }
            if (!prev && !targetLoreKey) {
                const ownedKeys = new Set();
                for (const it of m.loreInbox) if (it && appSourceIdOf(it) === appId) ownedKeys.add(it.appKey || it.id);
                for (const [lk, info] of Object.entries(loreMap)) if (info && appSourceIdOf(info) === appId) ownedKeys.add(info.appKey || lk);
                if (ownedKeys.size >= limits.maxLoreEntries) {
                    return bad(`App reached its limit of ${limits.maxLoreEntries} lore entries.`, 'limit_reached');
                }
            }
            const loreDefaults = typeof host.loreDefaults === 'function' ? host.loreDefaults(isPub ? 'world' : 'characters', charId) : {};
            const entry = toEntry({ comment: val.title, content: val.content, keys: val.keys, strategy: 'keyword', position: 'before' }, loreDefaults);
            const item = {
                id: prev ? prev.id : nextId('lo'),
                source: { appId, owner },
                appKey: val.key,
                charId,
                book,
                entry,
                knowers: val.knowers.slice(),
                ref: `app:${appId}:${val.key}`,
                at: execNow,
            };
            if (targetLoreKey) item.targetLoreKey = targetLoreKey;
            if (existingIdx >= 0) m.loreInbox[existingIdx] = item;
            else {
                if (m.loreInbox.length >= 100) {
                    return bad('Lore inbox is full (100 drafts). Review existing drafts first.', 'limit_reached');
                }
                m.loreInbox.push(item);
            }
            recordAppActivity(m, {
                at: execNow, appId, appLabel, owner, method, summary,
                undoable: true,
                undoData: { kind: 'lore', itemId: item.id, owner, charId: charId || '', prevItem: prev },
            });
            save();
            return { ok: true, result: { id: item.id, key: val.key, title: val.title, staged: true, updated: !!prev, book } };
        }

        case 'automations.createEvent': {
            m.events = Array.isArray(m.events) ? m.events : [];
            m.rules = Array.isArray(m.rules) ? m.rules : [];
            const evPrefix = `ev-${slug(appId)}-`;
            const wantNs = (val.id && !BAD_KEYS.has(val.id) && /^[a-zA-Z0-9_-]{2,64}$/.test(val.id))
                ? (val.id.startsWith(evPrefix) ? val.id : (slug(val.id) ? evPrefix + slug(val.id) : ''))
                : '';
            const directHit = val.id ? m.events.find(e => e && e.id === val.id) : null;
            if (directHit && (appSourceIdOf(directHit) !== appId || isBookingEvent(directHit))) {
                return bad('Cannot modify an event created by another app or the user.', 'forbidden');
            }
            const nsHit = (!directHit && wantNs) ? m.events.find(e => e && e.id === wantNs) : null;
            if (nsHit && (appSourceIdOf(nsHit) !== appId || isBookingEvent(nsHit))) {
                return bad('Cannot modify an event created by another app or the user.', 'forbidden');
            }
            const existing = directHit || nsHit || null;
            if (existing && existing.source && existing.source.owner && existing.source.owner !== owner) {
                return bad('Cannot modify an event created by another phone owner.', 'forbidden');
            }
            if (!existing) {
                const count = m.events.filter(e => e && appSourceIdOf(e) === appId && !isBookingEvent(e)).length
                    + m.rules.filter(r => r && appSourceIdOf(r) === appId).length;
                if (count >= limits.maxAutomations) {
                    return bad(`App reached its limit of ${limits.maxAutomations} automations.`, 'limit_reached');
                }
            }
            const baseInput = {
                name: val.name, prompt: val.prompt, type: val.type, reach: val.reach,
                outputs: val.outputs, targets: val.targets, apps: [appId],
                triggers: val.triggers, trigMatch: val.trigMatch, mode: val.mode,
                chance: val.chance, cooldownTurns: val.cooldownTurns,
                recurring: val.recurring, maxRuns: val.maxRuns, tokens: val.maxTokens,
            };
            const rawCleaned = typeof host.cleanAutomation === 'function' ? host.cleanAutomation(baseInput) : null;
            const cleaned = isPlain(rawCleaned) ? rawCleaned : baseInput;
            const cName = cleanLine(cleaned.name || val.name, 80) || val.name;
            const cPrompt = cleanBlock(cleaned.prompt || val.prompt, 1500) || val.prompt;
            const cType = EVENT_TYPE_SET.has(cleaned.type) ? cleaned.type : val.type;
            const cReach = (cleaned.reach === 'public' || cleaned.reach === 'private') ? cleaned.reach : val.reach;
            const cOut0 = Array.isArray(cleaned.outputs) ? [...new Set(cleaned.outputs.filter(o => EVENT_OUTPUT_SET.has(o)))] : [];
            const cOutputs = cOut0.length ? cOut0 : val.outputs.slice();
            const cTargets = Array.isArray(cleaned.targets) ? cleaned.targets.filter(t => val.targets.includes(t)) : val.targets.slice();
            const cMode = ['approve', 'surprise', 'suggest'].includes(cleaned.mode) ? cleaned.mode : val.mode;
            const cTok = Math.min(val.maxTokens, clampAutoTokens(cleaned.tokens, limits, val.maxTokens));
            const enabled = val.enabled === false ? false : (approvedByUser ? true : val.enabled === true);
            const evId = existing ? existing.id : (wantNs || nextId(evPrefix));
            const ev = newEvent({
                id: evId,
                name: cName,
                prompt: cPrompt,
                type: cType,
                reach: cReach,
                outputs: cOutputs,
                targets: cTargets,
                apps: [appId],
                timing: val.timing,
                conditions: val.conditions,
                triggers: val.triggers,
                trigMatch: cleaned.trigMatch === 'any' ? 'any' : (cleaned.trigMatch === 'all' ? 'all' : val.trigMatch),
                mode: cMode,
                chance: clampInt(cleaned.chance, 1, 100, val.chance),
                cooldownTurns: clampInt(cleaned.cooldownTurns, 1, 200, val.cooldownTurns),
                recurring: cleaned.recurring === true,
                maxRuns: clampInt(cleaned.maxRuns, 0, 100, val.maxRuns),
                tokens: cTok,
                maxTokens: cTok,
                isolated: true,
                noMediaGenerate: true,
                media: { generate: false, where: 'ai', prompt: '' },
                enabled,
                source: { appId, owner },
                state: existing && existing.state ? clone(existing.state) : { armedTurn: m.turn || 0 },
            });
            const prev = existing ? clone(existing) : null;
            if (existing) {
                const idx = m.events.indexOf(existing);
                m.events[idx] = ev;
            } else {
                m.events.push(ev);
            }
            recordAppActivity(m, {
                at: execNow, appId, appLabel, owner, method, summary,
                undoable: true,
                undoData: { kind: 'event', id: ev.id, owner, prev },
            });
            save();
            return { ok: true, result: { id: ev.id, kind: 'event', name: ev.name, enabled: ev.enabled, maxTokens: ev.maxTokens, mode: ev.mode } };
        }

        case 'automations.createRule': {
            m.events = Array.isArray(m.events) ? m.events : [];
            m.rules = Array.isArray(m.rules) ? m.rules : [];
            if (val.then.action === 'event') {
                const evPrefix = `ev-${slug(appId)}-`;
                const tgtEv = m.events.find(e => e && e.id === val.then.eventId)
                    || (slug(val.then.eventId) ? m.events.find(e => e && e.id === evPrefix + slug(val.then.eventId) && appSourceIdOf(e) === appId) : null);
                if (!tgtEv || appSourceIdOf(tgtEv) !== appId) {
                    return bad('App rules may only fire events created by the same app.', 'forbidden');
                }
                val.then.eventId = tgtEv.id;
            }
            if (val.then.action === 'photo') {
                if (perms.images !== 'allow') {
                    return bad('Photo rules require the "images" capability to be set to allow.', 'permission_denied');
                }
                const allowed = typeof host.listAllowedImages === 'function' ? host.listAllowedImages(owner, appId) : [];
                const hit = findAllowedAppImage(allowed, val.then.photo, { origin: host.origin });
                if (!hit) return bad('Rule photo is not in the viewer\'s approved images.', 'forbidden');
                val.then.photo = hit.key;
                if (!val.then.photoLabel) val.then.photoLabel = hit.desc || hit.id;
            }
            const ruPrefix = `ru-${slug(appId)}-`;
            const wantNs = (val.id && !BAD_KEYS.has(val.id) && /^[a-zA-Z0-9_-]{2,64}$/.test(val.id))
                ? (val.id.startsWith(ruPrefix) ? val.id : (slug(val.id) ? ruPrefix + slug(val.id) : ''))
                : '';
            const directHit = val.id ? m.rules.find(r => r && r.id === val.id) : null;
            if (directHit && appSourceIdOf(directHit) !== appId) {
                return bad('Cannot modify a rule created by another app or the user.', 'forbidden');
            }
            const nsHit = (!directHit && wantNs) ? m.rules.find(r => r && r.id === wantNs) : null;
            if (nsHit && appSourceIdOf(nsHit) !== appId) {
                return bad('Cannot modify a rule created by another app or the user.', 'forbidden');
            }
            const existing = directHit || nsHit || null;
            if (existing && existing.source && existing.source.owner && existing.source.owner !== owner) {
                return bad('Cannot modify a rule created by another phone owner.', 'forbidden');
            }
            if (!existing) {
                const count = m.events.filter(e => e && appSourceIdOf(e) === appId && !isBookingEvent(e)).length
                    + m.rules.filter(r => r && appSourceIdOf(r) === appId).length;
                if (count >= limits.maxAutomations) {
                    return bad(`App reached its limit of ${limits.maxAutomations} automations.`, 'limit_reached');
                }
            }
            const enabled = val.enabled === false ? false : (approvedByUser ? true : val.enabled === true);
            const rId = existing ? existing.id : (wantNs || nextId(ruPrefix));
            const rule = newRule({
                id: rId,
                name: val.name,
                enabled,
                mode: val.mode,
                scope: { kind: 'app', id: appId },
                when: val.when,
                then: val.then,
                often: val.often,
                triggers: val.triggers,
                trigMatch: val.trigMatch,
                tokens: val.maxTokens || undefined,
                maxTokens: val.maxTokens || undefined,
                source: { appId, owner },
                state: existing && existing.state ? clone(existing.state) : { armedTurn: m.turn || 0 },
            });
            const prev = existing ? clone(existing) : null;
            if (existing) {
                const idx = m.rules.indexOf(existing);
                m.rules[idx] = rule;
            } else {
                m.rules.push(rule);
            }
            recordAppActivity(m, {
                at: execNow, appId, appLabel, owner, method, summary,
                undoable: true,
                undoData: { kind: 'rule', id: rule.id, owner, prev },
            });
            save();
            return { ok: true, result: { id: rule.id, kind: 'rule', name: rule.name, action: rule.then.action, enabled: rule.enabled, maxTokens: val.maxTokens } };
        }

        case 'automations.cancel': {
            m.events = Array.isArray(m.events) ? m.events : [];
            m.rules = Array.isArray(m.rules) ? m.rules : [];
            const ownedByMe = x => appSourceIdOf(x) === appId && (!x.source.owner || x.source.owner === owner);
            const evIdx = m.events.findIndex(e => e && e.id === val.id && !isBookingEvent(e) && ownedByMe(e));
            if (evIdx >= 0) {
                const ev = m.events[evIdx];
                const prev = clone(ev);
                m.events.splice(evIdx, 1);
                recordAppActivity(m, { at: execNow, appId, appLabel, owner, method, summary, undoable: true, undoData: { kind: 'cancel-event', id: ev.id, owner, prev } });
                save();
                return { ok: true, result: { ok: true, id: ev.id, kind: 'event' } };
            }
            const ruIdx = m.rules.findIndex(r => r && r.id === val.id && ownedByMe(r));
            if (ruIdx >= 0) {
                const r = m.rules[ruIdx];
                const prev = clone(r);
                m.rules.splice(ruIdx, 1);
                recordAppActivity(m, { at: execNow, appId, appLabel, owner, method, summary, undoable: true, undoData: { kind: 'cancel-rule', id: r.id, owner, prev } });
                save();
                return { ok: true, result: { ok: true, id: r.id, kind: 'rule' } };
            }
            const foreign = m.events.some(e => e && e.id === val.id && !isBookingEvent(e)) || m.rules.some(r => r && r.id === val.id);
            if (foreign) return bad('Cannot cancel an automation created by another app, owner, or the user.', 'forbidden');
            return bad('Automation not found.', 'not_found');
        }

        case 'automations.list': {
            const evs = (Array.isArray(m.events) ? m.events : [])
                .filter(e => e && appSourceIdOf(e) === appId && !isBookingEvent(e) && e.source && e.source.owner === owner)
                .map(e => ({ id: e.id, kind: 'event', name: e.name, enabled: !!e.enabled, maxTokens: Number(e.maxTokens) || 0, runs: Number(e.runs) || 0 }));
            const rus = (Array.isArray(m.rules) ? m.rules : [])
                .filter(r => r && appSourceIdOf(r) === appId && r.source && r.source.owner === owner)
                .map(r => ({ id: r.id, kind: 'rule', name: r.name, action: (r.then && r.then.action) || '', enabled: r.enabled !== false, maxTokens: Number(r.maxTokens) || 0, runs: Number((r.state && r.state.runs) || 0) }));
            return { ok: true, result: [...evs, ...rus] };
        }

        case 'subscribe': {
            m.appCadence = Array.isArray(m.appCadence) ? m.appCadence : [];
            const baseCadId = `sub-${slug(appId)}-${slug(val.target)}-${val.subId}`;
            const byId = m.appCadence.find(c => c && c.id === baseCadId) || null;
            if (byId && (appSourceIdOf(byId) !== appId || (byId.target && byId.target !== val.target) || (byId.owner && byId.owner !== owner && byId.target !== owner))) {
                return bad('Cannot overwrite another app\'s or owner\'s subscription.', 'forbidden');
            }
            const existing = byId || m.appCadence.find(c => isSubscriptionCadence(c) && appSourceIdOf(c) === appId && (c.target || c.who) === val.target && c.subId === val.subId && (!c.owner || c.owner === owner || c.target === owner)) || null;
            const cadId = existing ? existing.id : baseCadId;
            if (!existing) {
                const count = m.appCadence.filter(c => isSubscriptionCadence(c) && appSourceIdOf(c) === appId).length;
                if (count >= limits.maxSubscriptions) {
                    return bad(`App reached its limit of ${limits.maxSubscriptions} subscriptions.`, 'limit_reached');
                }
            }
            const curDay = clockDayNumber(m.clock);
            const rec = {
                id: cadId,
                subId: val.subId,
                kind: 'newsletter',
                isSubscription: true,
                subscription: true,
                name: val.name,
                label: val.name,
                channel: val.channel,
                space: val.channel === 'mail' ? 'mail' : appId,
                target: val.target,
                who: val.target,
                owner,
                prompt: val.prompt,
                every: val.every,
                unit: val.unit,
                tokens: val.maxTokens,
                maxTokens: val.maxTokens,
                enabled: true,
                paused: false,
                last: existing && existing.last != null ? existing.last : (m.turn || 0),
                lastDay: existing && existing.lastDay != null ? existing.lastDay : curDay,
                runs: existing ? (Number(existing.runs) || 0) : 0,
                source: { appId, owner },
                created: existing && existing.created ? existing.created : execNow,
                updated: execNow,
            };
            const prev = existing ? clone(existing) : null;
            if (existing) m.appCadence[m.appCadence.indexOf(existing)] = rec;
            else m.appCadence.push(rec);
            recordAppActivity(m, {
                at: execNow, appId, appLabel, owner, method, summary,
                undoable: true,
                undoData: { kind: 'subscribe', id: cadId, owner, target: val.target, prev },
            });
            save();
            return {
                ok: true,
                result: {
                    id: cadId, subId: val.subId, name: val.name, channel: val.channel,
                    every: val.every, unit: val.unit, maxTokens: val.maxTokens,
                    target: val.target, enabled: true, paused: false, clamped: val.clamped,
                },
            };
        }

        case 'unsubscribe': {
            m.appCadence = Array.isArray(m.appCadence) ? m.appCadence : [];
            const q = val.query;
            const qLow = q.toLowerCase();
            const qSlug = slug(q);
            const matches = c => isSubscriptionCadence(c) && (c.id === q || c.subId === q || (qSlug && c.subId === qSlug) || String(c.name || '').toLowerCase() === qLow || String(c.label || '').toLowerCase() === qLow);
            const belongsToOwner = c => c.target === owner || c.owner === owner || !!(c.source && c.source.owner === owner);
            const mine = m.appCadence.find(c => matches(c) && appSourceIdOf(c) === appId && belongsToOwner(c));
            if (!mine) {
                if (m.appCadence.some(c => matches(c) && appSourceIdOf(c) !== appId)) {
                    return bad('Cannot unsubscribe from another app\'s subscription.', 'forbidden');
                }
                return bad('Subscription not found.', 'not_found');
            }
            const prev = clone(mine);
            if (val.pause) { mine.paused = true; mine.enabled = false; }
            else m.appCadence = m.appCadence.filter(c => c !== mine);
            recordAppActivity(m, {
                at: execNow, appId, appLabel, owner, method, summary,
                undoable: true,
                undoData: { kind: 'unsubscribe', id: mine.id, owner, target: mine.target || '', prev },
            });
            save();
            return { ok: true, result: { ok: true, id: mine.id, subId: mine.subId || mine.id, paused: val.pause } };
        }

        case 'subscriptions': {
            const list = (Array.isArray(m.appCadence) ? m.appCadence : [])
                .filter(c => isSubscriptionCadence(c) && appSourceIdOf(c) === appId && (c.target === owner || c.owner === owner || !!(c.source && c.source.owner === owner)))
                .map(c => ({
                    id: c.id, subId: c.subId || c.id, name: c.name || c.label || c.id,
                    channel: c.channel || 'mail', every: Number(c.every) || 0, unit: c.unit || 'turns',
                    maxTokens: Number(c.maxTokens) || 0, target: c.target || c.who || '',
                    enabled: !!c.enabled, paused: !!c.paused, runs: Number(c.runs) || 0,
                }));
            return { ok: true, result: list };
        }

        case 'images.list': {
            const list = typeof host.listAllowedImages === 'function' ? host.listAllowedImages(owner, appId) : [];
            return { ok: true, result: filterImages(list, val, appId).map(publicImageMeta) };
        }

        case 'images.get': {
            const list = typeof host.listAllowedImages === 'function' ? host.listAllowedImages(owner, appId) : [];
            const hit = findAllowedAppImage(list, val.id, { origin: host.origin });
            if (!hit) return { ok: true, result: '' };
            const dataUrl = typeof host.relayImage === 'function'
                ? await host.relayImage(hit.url, list.map(x => x.url))
                : '';
            if (!isAlive()) return bad('Chat changed.', 'chat_changed');
            return { ok: true, result: dataUrl || '' };
        }

        case 'images.pick': {
            if (rt.pendingPick.size > 0) return bad('An image picker is already open.', 'busy');
            const list = typeof host.listAllowedImages === 'function' ? filterImages(host.listAllowedImages(owner, appId), val, appId) : [];
            if (typeof host.pickImage !== 'function') return { ok: true, result: null };
            rt.pendingPick.add(appId);
            let picked;
            try {
                picked = await host.pickImage({ appId, appLabel, owner, items: list });
            } finally {
                rt.pendingPick.delete(appId);
            }
            if (!isAlive()) return bad('Chat changed.', 'chat_changed');
            if (resolveAppPermissions(m, appId).images === 'off') {
                return bad(`Capability "images" is turned off for ${appLabel}.`, 'permission_denied');
            }
            if (!picked) return { ok: true, result: null };
            const hit = list.find(x => x.url === picked.url || x.key === picked.key || x.id === picked.id);
            if (!hit) return { ok: true, result: null };
            if (typeof host.relayImage !== 'function') return bad('Image relay is not available.', 'unavailable');
            const dataUrl = await host.relayImage(hit.url, [hit.url]);
            if (!isAlive()) return bad('Chat changed.', 'chat_changed');
            if (!dataUrl || !isSafeRasterDataUrl(dataUrl)) {
                return bad('Selected image could not be verified for display.', 'image_error');
            }
            if (resolveAppPermissions(m, appId).images === 'off') {
                return bad(`Capability "images" is turned off for ${appLabel}.`, 'permission_denied');
            }
            allowImg([hit.url]);
            return {
                ok: true,
                allowImgs: [hit.url],
                result: { id: hit.id, key: hit.key, desc: hit.desc, kind: hit.kind, url: dataUrl, srcUrl: hit.url },
            };
        }

        case 'images.generate': {
            const wr = checkWriteProbeRate(rt, appId, execNow);
            if (!wr.ok) return wr;
            const isPubImg = val.share === 'public';
            const imgHay = `${val.prompt}\n${val.desc}`;
            if (detectSecretLeaks(imgHay, cast, { audience: isPubImg ? [] : [owner], isPublic: isPubImg }).length > 0 || (isPubImg && hasSpoiler && hasSpoiler(imgHay))) {
                return rejectAppWrite(rt, appId, execNow);
            }
            if (typeof host.generateImage !== 'function') {
                return bad('Image generation is not available.', 'unavailable');
            }
            let gen;
            try {
                gen = await host.generateImage({ appId, appLabel, owner, spec: val, approvedByUser });
            } catch (err) {
                if (err && err.budget) return bad(safeErr(err, 'Over token budget.'), 'budget_exceeded');
                if (err && (err.chatChanged || err.aborted || err.name === 'AbortError')) return bad('Chat changed.', 'chat_changed');
                if (err && err.code === 'unavailable') return bad(safeErr(err, 'Image generation is not available.'), 'unavailable');
                return bad(safeErr(err, 'Image generation failed.'), 'image_error');
            }
            if (!isAlive()) return bad('Chat changed.', 'chat_changed');
            if (!gen || gen.ok === false) {
                return bad(safeErr(gen && gen.error, 'Image generation cancelled or failed.'), (gen && gen.code) || 'cancelled');
            }
            const hostChatId = typeof host.getChatId === 'function' ? String(host.getChatId() || '') : String(host.chatId || '');
            const srcUrl = gen.srcUrl || gen.url || '';
            const abs = srcUrl && isAllowedMediaPath(srcUrl, hostChatId, host.origin) ? toAbsUrl(srcUrl, host.origin) : '';
            let dataUrl = isSafeRasterDataUrl(gen.dataUrl) ? gen.dataUrl : '';
            if (!dataUrl && abs && typeof host.relayImage === 'function') {
                dataUrl = await host.relayImage(abs, [abs]);
                if (!isAlive()) return bad('Chat changed.', 'chat_changed');
            }
            recordAppActivity(m, {
                at: execNow, appId, appLabel, owner, method, summary,
                undoable: false, undoData: null,
            });
            save();
            if (!dataUrl || !isSafeRasterDataUrl(dataUrl)) {
                return bad('Generated image could not be verified for display.', 'image_error');
            }
            if (abs) allowImg([abs]);
            return {
                ok: true,
                allowImgs: abs ? [abs] : [],
                result: {
                    id: gen.id || gen.key || '',
                    key: gen.key || '',
                    url: dataUrl,
                    srcUrl: abs,
                    desc: val.desc,
                    kind: val.kind,
                    owner: val.owner,
                    appId,
                },
            };
        }

        case 'reply': {
            if (typeof host.callReply !== 'function') return bad('AI replies are not available.', 'unavailable');
            if (val.subject) {
                const wr = checkWriteProbeRate(rt, appId, execNow);
                if (!wr.ok) return wr;
                if (detectSecretLeaks(val.subject, cast, { audience: [owner], isPublic: false }).length > 0 || (hasSpoiler && hasSpoiler(val.subject))) {
                    return rejectAppWrite(rt, appId, execNow);
                }
            }
            let aiRes;
            try {
                aiRes = await host.callReply({ appId, appLabel, owner, spec: val, estimate: est });
            } catch (err) {
                if (err && err.budget) return bad(safeErr(err, 'Over token budget.'), 'budget_exceeded');
                if (err && (err.chatChanged || err.aborted || err.name === 'AbortError')) return bad('Chat changed.', 'chat_changed');
                if (err && err.code === 'unavailable') return bad(safeErr(err, 'AI replies are not available.'), 'unavailable');
                return bad(safeErr(err, 'Reply failed.'), 'ai_error');
            }
            if (!isAlive()) return bad('Chat changed.', 'chat_changed');
            const text = cleanBlock(stripHiddenText(String((aiRes && aiRes.text) || '')), 4000);
            if (!text) return bad('Empty reply returned.', 'ai_error');
            const subj = val.subject || `Message from ${nameOf(val.from)}`;
            if (detectSecretLeaks(text, cast, { audience: [owner], isPublic: false }).length > 0 || (hasSpoiler && hasSpoiler(text))) {
                return bad('Reply blocked to protect a hidden story secret.', 'secret_leak');
            }
            if (val.channel === 'mail' && (detectSecretLeaks(subj, cast, { audience: [owner], isPublic: false }).length > 0 || (hasSpoiler && hasSpoiler(subj)))) {
                return bad('Reply blocked to protect a hidden story secret.', 'secret_leak');
            }
            const tokens = Number(aiRes && aiRes.tokens) || (tokGuess(val.prompt) + tokGuess(text));
            let delivered = false;
            let undoData = null;
            if ((val.channel === 'dm' || val.channel === 'mail') && typeof host.deliverReply === 'function') {
                const del = host.deliverReply({ appId, appLabel, owner, from: val.from, channel: val.channel, text, subject: subj, at: execNow });
                if (del && del.delivered) {
                    delivered = true;
                    undoData = del.undoData || null;
                }
            }
            recordAppActivity(m, {
                at: execNow, appId, appLabel, owner, method, summary, tokens,
                undoable: !!undoData, undoData,
            });
            save();
            return { ok: true, result: { ok: true, from: val.from, channel: val.channel, text, delivered, tokens } };
        }

        case 'web.adjust': {
            const A = cast[val.a];
            const B = cast[val.b];
            if (!A || !B) return bad('Character is not available.', 'not_found');
            if (val.rel || val.note || val.thread) {
                const wr = checkWriteProbeRate(rt, appId, execNow);
                if (!wr.ok) return wr;
            }
            if (val.rel && detectSecretLeaks(val.rel, cast, { audience: [...new Set([owner, val.a])], isPublic: false }).length > 0) {
                return rejectAppWrite(rt, appId, execNow);
            }
            if (val.note && detectSecretLeaks(val.note, cast, { audience: [...new Set([owner, val.a])], isPublic: false }).length > 0) {
                return rejectAppWrite(rt, appId, execNow);
            }
            if (val.thread && detectSecretLeaks(val.thread.text, cast, { audience: [...new Set([owner, val.a, val.b])], isPublic: false }).length > 0) {
                return rejectAppWrite(rt, appId, execNow);
            }
            const pairKey = `thread:${[val.a, val.b].sort().join('+')}`;
            const pairPinned = isPinned(A, pairKey) || isPinned(B, pairKey);
            if (val.thread && val.thread.action === 'open' && !pairPinned) {
                const curThreads = Array.isArray(m.threads) ? m.threads : [];
                const ownedThreads = curThreads.filter(t => t && appSourceIdOf(t) === appId).length;
                if (ownedThreads >= MAX_THREADS_PER_APP) {
                    return bad(`App reached its limit of ${MAX_THREADS_PER_APP} threads.`, 'limit_reached');
                }
            }
            const applied = [];
            const lockedSkipped = [];
            const undo = { kind: 'web', a: val.a, b: val.b };
            const day = (m.clock && m.clock.day) || null;
            let wasClamped = !!val.clamped;

            if (val.rel) {
                if (isPinned(A, `rel:${val.b}`) || isPinned(A, 'rel')) {
                    lockedSkipped.push('rel');
                } else {
                    A.rel = isPlain(A.rel) ? A.rel : {};
                    undo.touchedRel = true;
                    undo.hadRel = hasOwn(A.rel, val.b);
                    undo.prevRel = undo.hadRel ? A.rel[val.b] : null;
                    A.rel[val.b] = val.rel;
                    applied.push('rel');
                }
            }
            if (val.feelDelta) {
                if (isPinned(A, `feel:${val.b}`) || isPinned(A, 'feel')) {
                    lockedSkipped.push('feel');
                } else {
                    if (!rt.feel) rt.feel = new Map();
                    const curTurn = typeof host.getTurnKey === 'function' ? String(host.getTurnKey()) : turnKey;
                    const fKey = `${appId}|${val.a}|${val.b}`;
                    const fRec = rt.feel.get(fKey);
                    const used = (fRec && fRec.turnKey === curTurn) ? Object.assign({}, fRec.deltas) : {};
                    const effDelta = {};
                    let anyNonZero = false;
                    for (const [axis, d] of Object.entries(val.feelDelta)) {
                        const soFar = Number(used[axis]) || 0;
                        const nextTotal = Math.max(-MAX_FEEL_DELTA_PER_TURN, Math.min(MAX_FEEL_DELTA_PER_TURN, soFar + d));
                        const eff = nextTotal - soFar;
                        if (eff !== d) wasClamped = true;
                        if (eff !== 0) anyNonZero = true;
                        effDelta[axis] = eff;
                        used[axis] = nextTotal;
                    }
                    rt.feel.set(fKey, { turnKey: curTurn, deltas: used });
                    if (anyNonZero) {
                        A.feel = isPlain(A.feel) ? A.feel : {};
                        undo.touchedFeel = true;
                        undo.hadFeel = hasOwn(A.feel, val.b) && isPlain(A.feel[val.b]);
                        undo.prevFeel = undo.hadFeel ? clone(A.feel[val.b]) : null;
                        A.feel[val.b] = applyFeel(undo.prevFeel, effDelta);
                        applied.push('feel');
                    }
                }
            }
            if (val.note) {
                if (isPinned(A, `know:${val.b}`) || isPinned(A, 'knows')) {
                    lockedSkipped.push('note');
                } else {
                    A.knows = isPlain(A.knows) ? A.knows : {};
                    undo.touchedNote = true;
                    undo.hadKnows = Array.isArray(A.knows[val.b]);
                    const noteId = nextId('kn');
                    undo.noteId = noteId;
                    const list = undo.hadKnows ? A.knows[val.b] : (A.knows[val.b] = []);
                    list.push({ text: val.note, with: [val.a], day, source: { appId, owner }, _appNoteId: noteId });
                    if (list.length > 30) {
                        undo.evictedKnows = clone(list.slice(0, list.length - 30));
                        A.knows[val.b] = list.slice(-30);
                    }
                    applied.push('note');
                }
            }
            if (val.thread) {
                if (pairPinned) {
                    lockedSkipped.push('thread');
                } else if (val.thread.action === 'close') {
                    const qLow = val.thread.text.toLowerCase();
                    const hit = openThreads(m, val.a, val.b).find(t => t && appSourceIdOf(t) === appId && threadVisibleTo(t, owner) && String(t.text || '').toLowerCase().includes(qLow));
                    if (hit && (hit.locked || hit.userSet || hit.by === 'you')) {
                        lockedSkipped.push('thread');
                    } else if (hit) {
                        undo.closedThreadId = hit.id;
                        undo.prevThread = clone(hit);
                        hit.open = false;
                        hit.closed = day;
                        applied.push('thread');
                    }
                } else {
                    m.threads = Array.isArray(m.threads) ? m.threads : [];
                    const thId = nextId('th');
                    const th = normalizeThread({ id: thId, a: val.a, b: val.b, parties: [val.a, val.b], knowers: [val.a, val.b], text: val.thread.text, open: true, since: day });
                    th.source = { appId, owner };
                    m.threads.push(th);
                    undo.createdThreadId = th.id;
                    applied.push('thread');
                }
            }
            if (applied.length) {
                recordAppActivity(m, { at: execNow, appId, appLabel, owner, method, summary, undoable: true, undoData: undo });
                save(); rebuild();
            }
            // Strictly never return feeling scores or b -> a state.
            return { ok: true, result: { ok: true, applied, a: val.a, b: val.b, clamped: wasClamped, lockedSkipped } };
        }

        case 'flags.get': {
            const af = isPlain(m.appFlags) ? m.appFlags : null;
            if (af && hasOwn(af, val.key)) return { ok: true, result: af[val.key] };
            if (Array.isArray(m.flags) && m.flags.includes(val.key)) return { ok: true, result: true };
            return { ok: true, result: null };
        }

        case 'flags.set': {
            m.appFlags = isPlain(m.appFlags) ? m.appFlags : {};
            const hadVal = hasOwn(m.appFlags, val.key);
            if (val.namespaced && !hadVal && val.value !== null) {
                const prefix = `app:${appId}:`;
                const count = Object.keys(m.appFlags).filter(k => k.startsWith(prefix)).length;
                if (count >= MAX_FLAGS_PER_APP) return bad(`App reached its limit of ${MAX_FLAGS_PER_APP} flags.`, 'limit_reached');
            }
            const prevVal = hadVal ? m.appFlags[val.key] : null;
            const curFlags = Array.isArray(m.flags) ? m.flags : (m.flags = []);
            const wasInFlags = curFlags.includes(val.key);
            if (val.value === null) delete m.appFlags[val.key];
            else m.appFlags[val.key] = val.value;
            if (val.value) {
                if (!wasInFlags) m.flags = [...curFlags, val.key];
            } else if (wasInFlags) {
                m.flags = curFlags.filter(x => x !== val.key);
            }
            recordAppActivity(m, {
                at: execNow, appId, appLabel, owner, method, summary,
                undoable: true,
                undoData: { kind: 'flag', key: val.key, hadVal, prevVal, wasInFlags },
            });
            save();
            return { ok: true, result: { ok: true, name: val.key, value: val.value } };
        }

        case 'notify': {
            const title = val.title || appLabel;
            const nc = checkAndConsumeNotifyRate(rt, appId, limits, execNow, true);
            if (!nc.ok) return nc;
            const wr = checkWriteProbeRate(rt, appId, execNow);
            if (!wr.ok) return wr;
            if (detectSecretLeaks(`${title}\n${val.body}`, cast, { audience: [owner], isPublic: false }).length > 0) {
                return rejectAppWrite(rt, appId, execNow);
            }
            if (typeof host.notify === 'function') host.notify({ appId, appLabel, owner, title, body: val.body, badge: val.badge });
            else if (typeof host.toast === 'function') host.toast('info', val.body, title);
            recordAppActivity(m, { at: execNow, appId, appLabel, owner, method, summary, undoable: false, undoData: null });
            save();
            return { ok: true, result: { ok: true, title, body: val.body, badge: val.badge } };
        }

        case 'ai.ask': {
            if (typeof host.callAsk !== 'function') return bad('In-app AI is not available.', 'unavailable');
            let aiRes;
            try {
                aiRes = await host.callAsk({ appId, appLabel, owner, spec: val, estimate: est });
            } catch (err) {
                if (err && err.budget) return bad(safeErr(err, 'Over token budget.'), 'budget_exceeded');
                if (err && (err.chatChanged || err.aborted || err.name === 'AbortError')) return bad('Chat changed.', 'chat_changed');
                if (err && err.code === 'unavailable') return bad(safeErr(err, 'In-app AI is not available.'), 'unavailable');
                return bad(safeErr(err, 'AI call failed.'), 'ai_error');
            }
            if (!isAlive()) return bad('Chat changed.', 'chat_changed');
            const text = stripHiddenText(String((aiRes && aiRes.text) || '')).trim();
            if (detectSecretLeaks(text, cast, { audience: [owner], isPublic: false }).length > 0 || (hasSpoiler && hasSpoiler(text))) {
                return bad('AI response blocked to protect a hidden story secret.', 'secret_leak');
            }
            const tokens = Number(aiRes && aiRes.tokens) || (tokGuess(val.prompt) + tokGuess(text));
            recordAppActivity(m, { at: execNow, appId, appLabel, owner, method, summary, tokens, undoable: false, undoData: null });
            save();
            let parsed;
            if (val.json) {
                try {
                    parsed = sanitizeJsonValue(parseJsonLoose(text));
                } catch (e) {
                    return bad('AI did not return valid JSON.', 'invalid_json');
                }
            }
            const result = val.json ? { text, json: parsed, tokens } : { text, tokens };
            return { ok: true, result };
        }

        default:
            return bad(`Unknown capability method "${method}".`, 'unknown_method');
    }
}

/* ---------- preview session controller (for Slice 3 327x560 in-tab preview) ---------- */

function sanitizeGesture(raw) {
    if (raw === true) return { active: true, at: 0, ageMs: 0, type: '', seq: 0 };
    if (!isPlain(raw)) return { active: false, at: 0, ageMs: null, type: '', seq: 0 };
    return {
        active: raw.active === true,
        at: Number.isFinite(Number(raw.at)) ? Number(raw.at) : 0,
        ageMs: raw.ageMs != null && Number.isFinite(Number(raw.ageMs)) ? Number(raw.ageMs) : null,
        type: cleanLine(raw.type || '', 20),
        seq: Number.isFinite(Number(raw.seq)) ? Math.round(Number(raw.seq)) : 0,
    };
}

/**
 * Wrap a custom-app `srcdoc` inside a double-sandboxed outer `srcdoc` carrying `frame-src 'none'`
 * (via `CUSTOM_APP_CSP`) so the inner app frame cannot navigate itself to external URLs.
 * Relays only `phxApp`/`phxImg` upward (from `inner.contentWindow` with `origin === 'null'`)
 * and `phxAppRes`/`phxImgUrl` downward (from `parent`).
 */
export function buildPreviewWrapperDoc(innerDoc, { csp = CUSTOM_APP_CSP } = {}) {
    const safeCsp = esc(String(csp || CUSTOM_APP_CSP));
    const safeInner = esc(String(innerDoc == null ? '' : innerDoc));
    const relay = `(function(){window.addEventListener('message',function(ev){if(!ev||!ev.data||typeof ev.data!=='object')return;var f=document.getElementById('phx-inner');var d=ev.data;if(f&&f.contentWindow&&ev.source===f.contentWindow){if(ev.origin!=='null')return;if(d.phxImg){try{parent.postMessage({phxImg:d.phxImg},'*');}catch(e){}return;}if(d.phxApp){var out={phxApp:d.phxApp};var ks=['requestId','method','payload','gesture','state','text','story','data','level','message','section','line','col','stack'];for(var i=0;i<ks.length;i++){var k=ks[i];if(Object.prototype.hasOwnProperty.call(d,k)&&d[k]!==undefined)out[k]=d[k];}try{parent.postMessage(out,'*');}catch(e){}}return;}if(ev.source===parent&&f&&f.contentWindow){if(d.phxImgUrl){try{f.contentWindow.postMessage({phxImgUrl:d.phxImgUrl,data:d.data},'*');}catch(e){}return;}if(d.phxAppRes){try{f.contentWindow.postMessage({phxAppRes:true,requestId:d.requestId,ok:!!d.ok,result:d.result,error:d.error,code:d.code},'*');}catch(e){}}}});})();`;
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${safeCsp}"><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent}</style><script>${relay}<\/script></head><body><iframe id="phx-inner" sandbox="allow-scripts" style="width:100%;height:100%;border:0;display:block" srcdoc="${safeInner}"></iframe></body></html>`;
}

/**
 * Create a reusable controller for a sandboxed in-tab custom-app preview `<iframe>`.
 * Strictly checks `ev.source === iframe.contentWindow` and `ev.origin === 'null'`, and binds
 * `appId` from the session, never from the iframe's message payload.
 */
export function createPreviewSessionController({
    appId: initAppId,
    draft: initDraft = null,
    ownerId: initOwnerId = '',
    dryRun: initDryRun = true,
    captureConsole = true,
    onLog = null,
    onStateChange = null,
    confirmFn = null,
    now = Date.now,
    buildPreview,
    seedSandbox,
    dispatchRpc,
    relayImage,
    onLiveSave,
    onLiveAct,
    onLiveKit,
    isSameChat = null,
    origin = '',
} = {}) {
    let appId = normalizeAppId(initAppId) || 'x-preview';
    let draft = initDraft;
    let ownerId = String(initOwnerId || '');
    let dryRun = initDryRun !== false;
    let iframe = null;
    let allowSet = new Set();
    let avatarSet = new Set();
    let log = [];
    let interacted = false;
    let interactedAt = 0;
    let destroyed = false;
    let sandbox = null;
    let buildSeq = 0;
    let blurTimer = null;

    const pushLog = entry => {
        const row = Object.assign({ id: nextId('pl'), at: Number(now()) || Date.now(), dryRun }, entry);
        log.push(row);
        if (log.length > MAX_PREVIEW_LOG) log = log.slice(-MAX_PREVIEW_LOG);
        if (typeof onLog === 'function') { try { onLog(row, log.slice()); } catch (e) { /* */ } }
        return row;
    };

    const ensureSandbox = (force = false) => {
        if (!sandbox || force) {
            const seed = typeof seedSandbox === 'function' ? (seedSandbox({ appId, ownerId, draft }) || {}) : {};
            sandbox = createAppSandbox(Object.assign({ appId, ownerId }, seed));
        }
        return sandbox;
    };

    const appendAllow = (urls, target = iframe) => {
        const effOrigin = origin || ((typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? location.origin : '');
        for (const u of Array.isArray(urls) ? urls : [urls]) {
            if (!isSafeRasterUrl(u, { origin: effOrigin, allowThumbnail: true })) continue;
            const abs = toAbsUrl(u, effOrigin);
            if (!abs) continue;
            if (allowSet.has(abs)) { allowSet.delete(abs); allowSet.add(abs); continue; }
            while (allowSet.size >= MAX_ALLOW_IMGS) {
                let victim = '';
                for (const cur of allowSet) { if (!avatarSet.has(cur)) { victim = cur; break; } }
                if (!victim) victim = allowSet.values().next().value;
                if (!victim) break;
                allowSet.delete(victim);
            }
            allowSet.add(abs);
        }
        if (target && target.dataset) target.dataset.allowImgs = JSON.stringify([...allowSet]);
    };

    const markGesture = () => { interacted = true; interactedAt = Number(now()) || Date.now(); };

    const hostGestureFor = target => {
        const hasUa = !!(typeof navigator !== 'undefined' && navigator.userActivation);
        const ua = hasUa && navigator.userActivation.isActive === true;
        const focused = !!(target && typeof document !== 'undefined' && document.activeElement === target);
        const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
        const recent = interactedAt > 0 && ((Number(now()) || Date.now()) - interactedAt) <= GESTURE_MAX_AGE_MS;
        const uaOk = visible && focused && interacted && ua;
        const activated = hasUa ? uaOk : (visible && interacted && recent);
        return {
            activated,
            focused,
            visible,
            interacted,
            userActivation: uaOk,
            hasUserActivationApi: hasUa,
            interactedAt,
        };
    };

    const replyTo = (targetWin, msg) => {
        try { if (targetWin && typeof targetWin.postMessage === 'function') targetWin.postMessage(msg, '*'); } catch (e) { /* frame gone */ }
    };

    const build = (opts = {}) => {
        buildSeq++;
        if (typeof isSameChat === 'function' && !isSameChat()) {
            sandbox = null;
            allowSet = new Set();
            avatarSet = new Set();
        }
        if (opts.appId !== undefined) {
            const nextId = normalizeAppId(opts.appId) || 'x-preview';
            if (nextId !== appId) { appId = nextId; sandbox = null; allowSet = new Set(); avatarSet = new Set(); }
        }
        if (opts.ownerId !== undefined && String(opts.ownerId || '') !== ownerId) {
            ownerId = String(opts.ownerId || '');
            sandbox = null;
            allowSet = new Set();
            avatarSet = new Set();
        }
        if (opts.draft !== undefined) draft = opts.draft;
        if (opts.reset) sandbox = null;
        const prevAppId = appId;
        const prevOwnerId = ownerId;
        const sb = dryRun ? ensureSandbox(false) : null;
        const buildArgs = {
            appId,
            draft,
            ownerId,
            state: sb ? sb.state : undefined,
            data: sb ? sb.data : undefined,
            scheduled: sb ? sb.schedule : undefined,
            captureConsole,
            preview: true,
        };
        if (opts.wrap !== undefined) buildArgs.wrap = opts.wrap;
        const built = buildPreview(buildArgs);
        if (built && built.appId) {
            const normId = normalizeAppId(built.appId);
            if (normId) appId = normId;
        }
        if (built && built.ownerId) ownerId = String(built.ownerId);
        if (dryRun && (appId !== prevAppId || (prevOwnerId && ownerId !== prevOwnerId))) {
            ensureSandbox(true);
        }
        allowSet = new Set(Array.isArray(built && built.allowImgs) ? built.allowImgs : []);
        avatarSet = new Set(Array.isArray(built && built.avatarImgs) ? built.avatarImgs : []);
        interacted = false;
        interactedAt = 0;
        if (iframe && iframe.dataset) {
            iframe.dataset.appid = appId;
            iframe.dataset.allowImgs = JSON.stringify([...allowSet]);
        }
        return built;
    };

    const handleMessage = async (ev, opts = {}) => {
        if (destroyed || !ev || !ev.data || typeof ev.data !== 'object') return false;
        if (ev.origin !== 'null') return false;
        const target = opts.iframe || iframe;
        if (!target || !target.contentWindow || ev.source !== target.contentWindow) return false;
        const d = ev.data;
        const src = ev.source;
        const mySeq = buildSeq;
        const myOwner = ownerId;
        const stillCurrent = () => !destroyed && buildSeq === mySeq && ownerId === myOwner;

        if (d.phxImg) {
            const reqUrl = String(d.phxImg);
            const data = typeof relayImage === 'function' ? await relayImage(reqUrl, allowSet) : '';
            if (!stillCurrent()) return true;
            replyTo(src, { phxImgUrl: reqUrl, data: data || '' });
            return true;
        }
        if (!d.phxApp) return false;
        const kind = String(d.phxApp);

        if (kind === 'console') {
            const level = ['error', 'warn', 'info', 'log'].includes(String(d.level)) ? String(d.level) : 'log';
            const section = (typeof d.section === 'string' && CONSOLE_SECTIONS.has(d.section)) ? d.section : '';
            pushLog({
                kind: 'console',
                level,
                section,
                message: cleanBlock(d.message || '', 600),
                line: Number(d.line) || 0,
                col: Number(d.col) || 0,
                stack: cleanBlock(d.stack || '', 1200),
            });
            return true;
        }

        if (kind === 'save') {
            const chk = validateAppState(d.state);
            if (!chk.ok) {
                pushLog({ kind: 'save', ok: false, summary: `PHX.save rejected (${chk.error})` });
                return true;
            }
            const parsed = chk.value;
            if (dryRun) {
                const sb = ensureSandbox(false);
                sb.state = parsed;
                pushLog({ kind: 'save', ok: true, summary: `PHX.save (${chk.bytes} bytes, sandbox)` });
                if (typeof onStateChange === 'function') { try { onStateChange(clone(sb.state), { dryRun: true }); } catch (e) { /* */ } }
            } else if (typeof onLiveSave === 'function') {
                const ok = onLiveSave({ appId, ownerId, state: parsed }) !== false;
                pushLog({ kind: 'save', ok, summary: ok ? `PHX.save (${chk.bytes} bytes, live)` : 'PHX.save ignored (chat changed or invalid owner)' });
                if (ok && typeof onStateChange === 'function') { try { onStateChange(clone(parsed), { dryRun: false }); } catch (e) { /* */ } }
            }
            return true;
        }

        if (kind === 'act') {
            const text = cleanLine(d.text || '', 300);
            const story = !!d.story;
            if (dryRun) {
                const sb = ensureSandbox(false);
                pushCapped(sb.actions, { text, story, at: Number(now()) || Date.now() }, MAX_SANDBOX_ITEMS);
                pushLog({ kind: 'act', ok: true, story, summary: `PHX.act${story ? ' (story)' : ''}: ${text}` });
            } else if (typeof onLiveAct === 'function') {
                const ok = onLiveAct({ appId, ownerId, text, story }) !== false;
                pushLog({ kind: 'act', ok, story, summary: ok ? `PHX.act${story ? ' (story)' : ''}: ${text}` : 'PHX.act ignored (chat changed)' });
            }
            return true;
        }

        if (kind === 'post' || kind === 'score' || kind === 'order' || kind === 'entry' || kind === 'log' || kind === 'meter' || kind === 'booking') {
            const chk = validateRawPayload(d.data || {});
            if (!chk.ok) { pushLog({ kind: 'kit', ok: false, summary: `PHX.send(${kind}) rejected: ${chk.error}` }); return true; }
            if (dryRun) {
                const sb = ensureSandbox(false);
                pushCapped(sb.actions, { kit: kind, data: chk.value, at: Number(now()) || Date.now() }, MAX_SANDBOX_ITEMS);
                pushLog({ kind: 'kit', ok: true, summary: `PHX.send("${kind}") (sandbox)` });
            } else if (typeof onLiveKit === 'function') {
                const ok = onLiveKit({ appId, ownerId, kind, data: chk.value }) !== false;
                pushLog({ kind: 'kit', ok, summary: ok ? `PHX.send("${kind}") (live)` : `PHX.send("${kind}") ignored (chat changed)` });
            }
            return true;
        }

        if (kind === 'rpc' || kind === 'schedule' || kind === 'unschedule') {
            const requestId = kind === 'rpc' && typeof d.requestId === 'string' ? d.requestId.slice(0, 80) : '';
            const method = kind === 'rpc' ? (typeof d.method === 'string' ? d.method.slice(0, 80) : '') : kind;
            const payload = kind === 'rpc' ? d.payload : d.data;
            const sb = dryRun ? ensureSandbox(false) : null;
            const res = await dispatchRpc({
                appId,
                owner: ownerId,
                method,
                payload,
                gesture: sanitizeGesture(d.gesture),
                hostGesture: opts.hostGesture !== undefined ? opts.hostGesture : hostGestureFor(target),
                dryRun,
                sandboxState: sb,
                confirmFn,
                now,
                onAllowImg: urls => { if (stillCurrent()) appendAllow(urls, target); },
            });
            if (!stillCurrent()) return true;
            if (res && Array.isArray(res.allowImgs) && res.allowImgs.length) appendAllow(res.allowImgs, target);
            if (res && res.logEntry) pushLog(res.logEntry);
            else pushLog({
                kind: 'rpc', method, ok: !!(res && res.ok),
                code: (res && res.code) || '', error: (res && res.error) || '',
                summary: `${method}${res && res.ok ? '' : ': ' + ((res && res.error) || 'failed')}`,
                estTokens: (res && res.estTokens) || 0, estCost: (res && res.estCost) || 0,
            });
            if (requestId) {
                replyTo(src, {
                    phxAppRes: true,
                    requestId,
                    ok: !!(res && res.ok),
                    result: res && res.ok ? res.result : undefined,
                    error: res && !res.ok ? String(res.error || 'Request failed') : undefined,
                    code: res && !res.ok ? String(res.code || 'error') : undefined,
                });
            }
            return true;
        }

        return false;
    };

    const onWinMsg = ev => { handleMessage(ev); };
    const onWinBlur = () => {
        if (iframe && typeof document !== 'undefined' && document.activeElement === iframe) markGesture();
        if (blurTimer !== null) clearTimeout(blurTimer);
        blurTimer = setTimeout(() => {
            blurTimer = null;
            if (!destroyed && iframe && typeof document !== 'undefined' && document.activeElement === iframe) markGesture();
        }, 0);
    };
    const onDocPtr = ev => { if (iframe && ev && ev.target === iframe) markGesture(); };
    let attached = false;

    const detach = () => {
        if (blurTimer !== null) { clearTimeout(blurTimer); blurTimer = null; }
        if (attached) {
            if (typeof window !== 'undefined' && window.removeEventListener) {
                window.removeEventListener('message', onWinMsg);
                window.removeEventListener('blur', onWinBlur);
            }
            if (typeof document !== 'undefined' && document.removeEventListener) {
                document.removeEventListener('pointerdown', onDocPtr, true);
            }
            attached = false;
        }
        iframe = null;
    };

    const attach = el => {
        detach();
        if (destroyed || !el) return;
        if (typeof el.setAttribute === 'function') {
            el.setAttribute('sandbox', 'allow-scripts');
        } else if ('sandbox' in el) {
            el.sandbox = 'allow-scripts';
        }
        iframe = el;
        if (iframe.dataset) {
            iframe.dataset.appid = appId;
            iframe.dataset.allowImgs = JSON.stringify([...allowSet]);
        }
        if (typeof window !== 'undefined' && window.addEventListener) {
            window.addEventListener('message', onWinMsg);
            window.addEventListener('blur', onWinBlur);
            attached = true;
        }
        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('pointerdown', onDocPtr, true);
            attached = true;
        }
    };

    return {
        build,
        attach,
        detach,
        destroy() { destroyed = true; buildSeq++; allowSet = new Set(); avatarSet = new Set(); detach(); },
        handleMessage,
        markGesture,
        setDryRun(flag) { dryRun = !!flag; },
        isDryRun() { return dryRun; },
        setOwner(id) {
            const next = String(id || '');
            if (next !== ownerId) {
                ownerId = next;
                sandbox = null;
                allowSet = new Set();
                avatarSet = new Set();
                interacted = false;
                interactedAt = 0;
                buildSeq++;
                if (iframe && iframe.dataset) iframe.dataset.allowImgs = '[]';
            }
        },
        setDraft(next) { draft = next; },
        resetSandbox() { return ensureSandbox(true); },
        getSandbox() { return ensureSandbox(false); },
        getLog() { return log.slice(); },
        clearLog() { log = []; },
        getAllowImgs() { return [...allowSet]; },
        getAppId() { return appId; },
        getOwnerId() { return ownerId; },
    };
}

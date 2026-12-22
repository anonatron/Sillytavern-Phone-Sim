// First-run walkthrough, new-chat setup triggers, and same-card sibling-chat
// discovery and carry-over. Strictly zero AI calls, zero DOM access, and zero
// dynamic imports (UI openers register via registerOnboardingOpeners).

import { readJsonDetailed, readBoundedJsonResponse } from './vault.js';
import * as AM from './asset-manifest.js';
import {
    isBadKey,
    isPlain,
    hasOwn,
    safeOwnerId,
    slugId,
    normalizeDialNumber,
    containsArcPremise,
} from './phone-interactions.js';
import { pool } from './perf.js';
import { scrubProseCredentials } from './ai-propose.js';
import {
    DEFAULT_POV_HANDOFF,
    POV_HANDOFF_LIMITS,
    POV_HANDOFF_TIERS,
    stripHiddenBlocks,
    countNarrativeFilled,
    isNarrativeEligible,
    sliceCodePoints,
} from './narrative-handoff.js';
import {
    sanitizeAppLimitsPatch,
    normalizeAllowedFlags,
    normalizeAppId,
    appSourceIdOf,
    isSubscriptionCadence,
    listCapabilities,
} from './app-bridge.js';
import { sanitizePermissions } from './app-patch.js';
import * as PEA from './phone-extra-apps.js';
import * as PEH from './phone-extra-host.js';
import * as SC from './series-carry.js';
import { THEME_PACK_IDS } from './phone-theme.js';
import { STYLE_DIALS } from './style.js';
import { SOURCES as CANON_SOURCES } from './canon.js';
import { CLIMATES, parseIso } from './weather.js';
import { newRule } from './rules.js';
import { newEvent, triggerSnapshot } from './events.js';
import { AI_TIERS, MAX_RETRY_429, MAX_BACKOFF_MS, defaultTierConfig } from './budget.js';

/* ------------------------------------------------------------------ Constants */

export const ONBOARDING_VERSION = 1;
export const MAX_WELCOME_VERSION = 1_000_000;
export const DEFAULT_ONBOARDING = Object.freeze({
    welcomeSeen: false,
    welcomeVersion: 0,
    newChatPrompt: true,
});

export const MAX_SIBLING_CANDIDATES = 25;
export const MAX_SIBLING_FILE_BYTES = 8 * 1024 * 1024;
export const SIBLING_PROBE_CONCURRENCY = 4;

const PENDING_CREATED_TTL_MS = 15_000;
const APP_READY_FALLBACK_MS = 25;
const AUTO_OPEN_DELAY_MS = 0;
const CREATED_AFTER_DELAY_MS = 10;
const MAX_CHAT_LIST_BYTES = 2 * 1024 * 1024;
const CHAT_LIST_TIMEOUT_MS = 8_000;
const MAX_SPOILER_PHRASES = 400;
const MAX_SPOILER_WORDS = 400;
const MAX_OVERRIDE_DEPTH = 8;
const MAX_CLONE_DEPTH = 32;
const MAX_RAW_STRING_LEN = 65_536;
const MAX_OVERRIDE_STRING_LEN = 4_000;
const MAX_DIRECTION_STRING_LEN = 8_000;
const MAX_ACTION_PROMPT_LEN = 2_000;
const MAX_TOKEN_CAP = 1_000_000;
const MAX_CLOCK_DAY = 1_000_000;

export const CARRY_OVER_SECTIONS = Object.freeze([
    Object.freeze({
        key: 'settings',
        label: 'Chat settings overrides',
        desc: 'Per-chat style, AI pace, weather, and feature overrides (no API keys or URLs).',
        defaultOn: true,
    }),
    Object.freeze({
        key: 'themes',
        label: 'Theme, app skins & layout',
        desc: 'Chat and per-phone themes, app skins, home layouts, device state, and world design brief.',
        defaultOn: true,
    }),
    Object.freeze({
        key: 'optInApps',
        label: 'Opt-in apps',
        desc: 'Chat and per-phone toggles for optional built-in apps.',
        defaultOn: true,
    }),
    Object.freeze({
        key: 'world',
        label: 'World sheet & hotlines',
        desc: 'World sheet, world names, forum boards, weather config, and dialable hotlines.',
        defaultOn: false,
    }),
    Object.freeze({
        key: 'cast',
        label: 'Cast & Narrative/Txt Voice',
        desc: 'Characters, UIDs, narrative and texting voices, groups, and networks.',
        defaultOn: false,
    }),
    Object.freeze({
        key: 'apps',
        label: 'Custom apps & profiles',
        desc: 'Custom and kit apps, app profiles, cadence, and app flags.',
        defaultOn: false,
    }),
    Object.freeze({
        key: 'rules',
        label: 'Rules & automations',
        desc: 'IF/THEN rules and scheduled events with runtime counters reset.',
        defaultOn: false,
    }),
]);

export const CARRY_OVER_SECTION_KEYS = Object.freeze(CARRY_OVER_SECTIONS.map(s => s.key));
const CARRY_SECTION_SET = new Set(CARRY_OVER_SECTION_KEYS);
const OPT_IN_SET = new Set(PEA.OPT_IN_APP_IDS);
const AI_TIER_SET = new Set(AI_TIERS);
const THEME_PACK_SET = new Set(THEME_PACK_IDS);
const POV_TIER_SET = new Set(POV_HANDOFF_TIERS);
const CLIMATE_SET = new Set(['auto', ...Object.keys(CLIMATES)]);
const WEATHER_UNIT_SET = new Set(['C', 'F']);
const PERSPECTIVE_SET = new Set(STYLE_DIALS.perspective.options.map(x => x[0]));
const NARRATOR_SET = new Set(STYLE_DIALS.narrator.options.map(x => x[0]));
const STYLE_DIAL_SETS = Object.assign(Object.create(null), {
    perspective: PERSPECTIVE_SET,
    plot: new Set(STYLE_DIALS.plot.options.map(x => x[0])),
    narrator: NARRATOR_SET,
    world: new Set(STYLE_DIALS.world.options.map(x => x[0])),
});
const CANON_SOURCE_SET = new Set(CANON_SOURCES.map(x => x[0]));
const TIER_SOURCE_SET = new Set(['inherit', 'main', 'profile', 'custom']);
const CARD_THEME_META_KEYS = new Set(['schema', 'v', 'updatedAt', 'createdAt', 'updated', 'at']);
const CAST_RAW_KEYS = new Set(['avatar', 'wallpaper', 'uid', 'mergedUids']);
const DESIGN_RAW_KEYS = new Set(['customCss', 'iconImage', 'avatar', 'wallpaper']);
const APP_RAW_KEYS = new Set(['html', 'css', 'js', 'customCss', 'iconImage', 'avatar', 'wallpaper', 'id', 'permissions', 'limits', 'kit']);

const FRESH_OVERRIDE_SPECS = Object.assign(Object.create(null), {
    'weather.climate': { kind: 'enum', values: CLIMATE_SET },
    'weather.units': { kind: 'enum', values: WEATHER_UNIT_SET },
    'weather.autoWeatherAlerts': { kind: 'boolean' },
    'style.perspective': { kind: 'enum', values: PERSPECTIVE_SET },
    'style.narrator': { kind: 'enum', values: NARRATOR_SET },
    'style.strictPov': { kind: 'boolean' },
    'narrator.povHandoff.enabled': { kind: 'boolean' },
    'narrator.povHandoff.tier': { kind: 'enum', values: POV_TIER_SET },
    'narrator.povHandoff.phoneComms': { kind: 'boolean' },
    'ai.auto': { kind: 'boolean' },
    'ai.pauseBackground': { kind: 'boolean' },
    'photos.callbacks.enabled': { kind: 'boolean' },
});
export const FRESH_SETUP_OVERRIDE_KEYS = Object.freeze(Object.keys(FRESH_OVERRIDE_SPECS));

const CTRL_RE = /[\u0000-\u001f\u007f-\u009f]/;
const CTRL_G_RE = /[\u0000-\u001f\u007f-\u009f]+/g;
const ENCODED_TRAV_RE = /%(?:25)*(?:2e|2f|5c|00)/i;
const KIND_KEY_RE = /^[a-z0-9:_-]{1,64}$/i;
const FEED_KEY_RE = /^[a-z0-9_-]{1,64}$/i;
const ST_FILE_DATE_RE = /(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?:\s*[@_T ]\s*(\d{1,2})[h:]\s*(\d{1,2})(?:[m:]\s*(\d{1,2})(?:s\s*(\d{1,3})|\.(\d{1,3}))?)?)?(?!\d)/i;

const DENIED_TOP_KEYS = new Set([
    'onboarding',
    'customLibrary',
    'layoutV',
    'photosV',
    'paths',
    'popout',
    'cardOptInApps',
    'phoneTheme',
    'imgBase',
]);

// Matches credential and endpoint keys while keeping token-budget keys (maxTokens,
// appTokens, tokensByKind, hintTokens, phoneCommsMaxTokens, tokens) and web.secrets/rawSecrets.
const DENIED_CRED_KEY_RE = /^(?:custom[_-]?key|api[_-]?key|custom[_-]?url|api[_-]?url|proxy[_-]?url|server[_-]?url|webhook[_-]?url|custom[_-]?headers|custom[_-]?include[_-]?headers|access[_-]?token|auth[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?token|api[_-]?secret|secret[_-]?key|client[_-]?secret|private[_-]?key|openrouter[_-]?key|openai[_-]?key|claude[_-]?key|anthropic[_-]?key|gemini[_-]?key|proxy[_-]?key|endpoint[_-]?key|profile[_-]?key|password|passwd|passphrase|pass[_-]?hash|bearer|cookie|set[_-]?cookie|authorization|proxy[_-]?authorization|auth[_-]?header|endpoint|endpoints|base[_-]?url|x[_-]?api[_-]?key|x[_-]?goog[_-]?api[_-]?key|x[_-]?auth[_-]?token|credentials?|connection[_-]?profiles?|token)$/i;

const TIER_NULLABLE_NUM_KEYS = new Set(['maxContextChars', 'maxPromptChars', 'inPrice', 'outPrice', 'cachedPrice']);
const LORE_NUM_OR_STR_KEYS = new Set(['depth', 'order', 'sticky', 'cooldown', 'delay', 'probability', 'scanDepth']);
const FEED_SCHEDULE_TEMPLATE = Object.freeze({ mode: 'off', every: 10, tokens: 1200, focus: '' });
const WEATHER_CONFIG_KEYS = Object.freeze(['climate', 'hemisphere', 'multiDayStorms', 'customConditions', 'location']);

const RULE_RUNTIME_KEYS = Object.freeze([
    'today', 'day', 'lastDay', 'runs', 'lastAt', 'delay', 'delayedUntil', 'pending',
    'firedAt', 'count', 'fromTurn', 'stageTurn', 'cooldown', 'cooldownUntil', 'armedTurn',
    'nextDue', 'lastStoryMin', 'lastStoryDay', 'bonus', 'level', 'lastFired', 'lastRun',
    'memCursor', 'fromMesId', 'lastMes', 'lastMesId', 'mesId', 'msgIdx', 'mesIdx', 'turn',
]);
const EVENT_RUNTIME_KEYS = Object.freeze([
    'lastTurn', 'today', 'day', 'lastDay', 'lastAt', 'delay', 'delayedUntil', 'pending',
    'fired', 'firedAt', 'count', 'fromTurn', 'stageTurn', 'cooldown', 'cooldownUntil',
    'armedTurn', 'nextDue', 'lastStoryMin', 'lastStoryDay', 'bonus', 'level', 'lastFired',
    'lastRun', 'memCursor', 'fromMesId', 'lastMes', 'lastMesId', 'mesId', 'msgIdx', 'mesIdx', 'turn',
]);
const TRIGGER_RUNTIME_KEYS = Object.freeze([
    'fromTurn', 'stageTurn', 'lastTurn', 'lastDay', 'lastAt', 'fired', 'firedAt',
    'count', 'delay', 'delayedUntil', 'pending', 'armedTurn', 'nextDue',
    'memCursor', 'fromMesId', 'lastMes', 'lastMesId',
]);
const CARRY_MUTATED_KEYS = Object.freeze([
    'settingsOverride', 'phoneTheme', 'phoneThemes', 'appSkins', 'homeLayout', 'homeLayouts',
    'deviceState', 'worldDesign', 'optInApps', 'phoneOptInApps', 'world', 'worldSheet',
    'forumBoards', 'weather', 'hotlines', 'cast', 'groups', 'networks', 'blocked',
    'renamedIds', 'mergedIds', 'notDupes', 'npcPromoteNo', 'currentPov', 'povLocked',
    'povFromMesId', 'appProfiles', 'appCadence', 'appFlags', 'phones', 'rules', 'events',
    'newChatPrompted', 'updated',
]);

/* ------------------------------------------------------------------ Small Helpers */

// 1-arg wrapper around PI.isBadKey (13-key prototype guard); safe for Array.prototype.filter.
const isSafeKey1 = k => typeof k === 'string' && k.length > 0 && !isBadKey(k);
const cmpStr = (a, b) => (a < b ? -1 : (a > b ? 1 : 0));
const hasNonEmptyPlain = v => isPlain(v) && Object.keys(v).some(isSafeKey1);
const hasNonEmptyObjOrArr = v => (Array.isArray(v) ? v.length > 0 : hasNonEmptyPlain(v));
const isAbortErr = (e, signal) => !!(signal && signal.aborted) || !!(e && (e.name === 'AbortError' || e.aborted === true));

function setTimer(fn, ms) {
    const t = setTimeout(fn, ms);
    if (t && typeof t.unref === 'function') t.unref();
    return t;
}

const noop = () => {};
function combineSignals(a, b) {
    if (!a) return { signal: b || undefined, cleanup: noop };
    if (!b || a === b) return { signal: a, cleanup: noop };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function'
        && a instanceof AbortSignal && b instanceof AbortSignal) {
        return { signal: AbortSignal.any([a, b]), cleanup: noop };
    }
    const ctrl = new AbortController();
    if (a.aborted || b.aborted) {
        ctrl.abort();
        return { signal: ctrl.signal, cleanup: noop };
    }
    let cleaned = false;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        if (typeof a.removeEventListener === 'function') {
            try { a.removeEventListener('abort', fire); } catch (_e) { /* ignore */ }
        }
        if (typeof b.removeEventListener === 'function') {
            try { b.removeEventListener('abort', fire); } catch (_e) { /* ignore */ }
        }
    };
    const fire = () => { cleanup(); ctrl.abort(); };
    if (typeof a.addEventListener === 'function') a.addEventListener('abort', fire, { once: true });
    if (typeof b.addEventListener === 'function') b.addEventListener('abort', fire, { once: true });
    if (a.aborted || b.aborted) fire();
    return { signal: ctrl.signal, cleanup };
}

function safeCtx(h) {
    try { return h && typeof h.ctx === 'function' ? h.ctx() : null; } catch (_e) { return null; }
}
function safeS(h) {
    try { return h && typeof h.S === 'function' ? h.S() : null; } catch (_e) { return null; }
}
function safeRawS(h) {
    try { return h && typeof h.rawSettings === 'function' ? h.rawSettings() : null; } catch (_e) { return null; }
}
function safeMem(h) {
    try { return h && typeof h.mem === 'function' ? h.mem() : null; } catch (_e) { return null; }
}
function safeCall(fn, ...args) {
    if (typeof fn !== 'function') return undefined;
    try { return fn(...args); } catch (_e) { return undefined; }
}

function dualScrub(text, settings, rawSettings) {
    let out = scrubProseCredentials(text, settings || null);
    if (rawSettings && rawSettings !== settings) {
        out = scrubProseCredentials(out, rawSettings);
    }
    return out;
}

function scrubString(val, settings, rawSettings, { preserveNewlines = true, maxLen = MAX_OVERRIDE_STRING_LEN } = {}) {
    if (typeof val !== 'string' || !val) return '';
    // Strip hidden blocks before credential scrubbing so tag-split secrets are redacted,
    // and scrub before slicing so secrets straddling the length cap cannot leak.
    const stripped = stripHiddenBlocks(val, { preserveNewlines });
    const scrubbed = dualScrub(stripped, settings, rawSettings);
    return sliceCodePoints(scrubbed, maxLen);
}

function cleanLabel(val, settings, rawSettings, maxLen = 120) {
    if (typeof val !== 'string' || val.length > MAX_RAW_STRING_LEN) return '';
    const cleaned = scrubString(val, settings, rawSettings, { preserveNewlines: false, maxLen });
    return cleaned.replace(CTRL_G_RE, ' ').replace(/\s+/g, ' ').trim();
}

function scrubAndCapSafe(raw, settings, rawSettings, maxLen, hasSpoiler, fallback) {
    if (typeof raw !== 'string' || !raw.trim()) return '';
    if (raw.length > MAX_RAW_STRING_LEN) return fallback;
    const full = dualScrub(stripHiddenBlocks(raw, { preserveNewlines: false }), settings, rawSettings).trim();
    if (!full) return '';
    const capped = sliceCodePoints(full, maxLen).trim();
    if (hasSpoiler && (hasSpoiler(full) || (capped !== full && hasSpoiler(capped)))) return fallback;
    return capped;
}

function cloneStripBadKeys(val, seen = new WeakSet(), depth = 0) {
    if (depth > MAX_CLONE_DEPTH) return undefined;
    if (val === null || typeof val === 'boolean' || typeof val === 'string') return val;
    if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
    if (typeof val !== 'object') return undefined;
    if (seen.has(val)) return undefined;
    if (Array.isArray(val)) {
        seen.add(val);
        const out = [];
        for (let i = 0; i < val.length; i++) {
            const cv = cloneStripBadKeys(val[i], seen, depth + 1);
            out.push(cv === undefined ? null : cv);
        }
        seen.delete(val);
        return out;
    }
    if (!isPlain(val)) return undefined;
    seen.add(val);
    const out = {};
    for (const k of Object.keys(val)) {
        if (!isSafeKey1(k)) continue;
        const cv = cloneStripBadKeys(val[k], seen, depth + 1);
        if (cv !== undefined) out[k] = cv;
    }
    seen.delete(val);
    return out;
}

function cloneAndScrubStrings(val, settings, rawSettings, seen = new WeakSet(), depth = 0, opts = null) {
    if (depth > MAX_CLONE_DEPTH) return undefined;
    if (val === null || typeof val === 'boolean') return val;
    if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
    if (typeof val === 'string') {
        if (val.length > MAX_RAW_STRING_LEN) return '';
        const maxLen = (opts && opts.maxLen) ? opts.maxLen : MAX_DIRECTION_STRING_LEN;
        return scrubString(val, settings, rawSettings, { preserveNewlines: true, maxLen });
    }
    if (typeof val !== 'object' || seen.has(val)) return undefined;
    if (Array.isArray(val)) {
        seen.add(val);
        const out = [];
        for (let i = 0; i < val.length; i++) {
            const cv = cloneAndScrubStrings(val[i], settings, rawSettings, seen, depth + 1, opts);
            if (cv !== undefined) out.push(cv);
        }
        seen.delete(val);
        return out;
    }
    if (!isPlain(val)) return undefined;
    seen.add(val);
    const out = {};
    const skipKeys = (opts && opts.skipKeys && (depth === 0 || !opts.skipTopOnly)) ? opts.skipKeys : null;
    let hadPassphrase = false;
    for (const k of Object.keys(val)) {
        if (!isSafeKey1(k)) continue;
        if (DENIED_CRED_KEY_RE.test(k)) {
            if (opts && opts.gateOnPassphrase && (k === 'passphrase' || k === 'passHash')) {
                const pv = val[k];
                if ((typeof pv === 'string' && pv.trim().length > 0) || (typeof pv === 'number' && Number.isFinite(pv))) {
                    hadPassphrase = true;
                }
            }
            continue;
        }
        const cv = (skipKeys && skipKeys.has(k))
            ? cloneStripBadKeys(val[k], seen, depth + 1)
            : cloneAndScrubStrings(val[k], settings, rawSettings, seen, depth + 1, opts);
        if (cv !== undefined) out[k] = cv;
    }
    if (hadPassphrase) out.gated = true;
    seen.delete(val);
    return out;
}

function canonicalize(val, seen = new WeakSet()) {
    if (val === undefined) return undefined;
    if (val === null || typeof val !== 'object') return val;
    if (seen.has(val)) return null;
    if (Array.isArray(val)) {
        seen.add(val);
        const out = val.map(x => {
            const c = canonicalize(x, seen);
            return c === undefined ? null : c;
        });
        seen.delete(val);
        return out;
    }
    if (!isPlain(val)) return null;
    seen.add(val);
    const out = {};
    const keys = Object.keys(val).filter(isSafeKey1).sort(cmpStr);
    for (const k of keys) {
        if (val[k] === undefined) continue;
        out[k] = canonicalize(val[k], seen);
    }
    seen.delete(val);
    return out;
}

function canonicalEqual(a, b) {
    try {
        return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
    } catch (_e) {
        return false;
    }
}

function normalizeForCompare(v, kind) {
    if (kind === 'obj') return isPlain(v) ? v : {};
    if (kind === 'arr') return Array.isArray(v) ? v : [];
    if (kind === 'nullableObj') return hasNonEmptyPlain(v) ? v : null;
    if (kind === 'nullableObjOrArr') return hasNonEmptyObjOrArr(v) ? v : null;
    if (kind === 'str') return typeof v === 'string' ? v : '';
    if (kind === 'bool') return v === true;
    if (kind === 'nullable') return v === undefined ? null : v;
    return v;
}

function sameField(a, b, kind) {
    return canonicalEqual(normalizeForCompare(a, kind), normalizeForCompare(b, kind));
}

function activeChatIdOf(h, m) {
    if (m && m.chatId != null && m.chatId !== '') return String(m.chatId);
    const M = h && h.state ? h.state.memory : null;
    if (M && M.chatId != null && M.chatId !== '') return String(M.chatId);
    return '';
}

function ctxChatIdOf(h) {
    const c = safeCtx(h);
    if (!c || typeof c.getCurrentChatId !== 'function') return '';
    try {
        const id = c.getCurrentChatId();
        return (id != null && id !== '') ? String(id) : '';
    } catch (_e) {
        return '';
    }
}

function isEligiblePov(cast, id) {
    if (typeof id !== 'string' || !isSafeKey1(id) || !isPlain(cast) || !hasOwn(cast, id)) return false;
    const c = cast[id];
    if (!isPlain(c)) return false;
    const kind = typeof c.kind === 'string' ? c.kind.trim().toLowerCase() : 'character';
    if (kind === 'entity' || kind === 'mystery') return false;
    return isNarrativeEligible(c, { id, allowDisabled: true });
}

function isStaleCall(h, m, opts) {
    if (!isPlain(opts)) return false;
    if (hasOwn(opts, 'chatEpoch') && opts.chatEpoch !== undefined && h && h.state && opts.chatEpoch !== h.state.chatEpoch) {
        return true;
    }
    if (hasOwn(opts, 'chatId') && opts.chatId !== undefined && opts.chatId !== null) {
        if (String(opts.chatId) !== activeChatIdOf(h, m)) return true;
    }
    return false;
}

function resolveApiRef(self, getApi) {
    const baseApi = typeof getApi === 'function' ? getApi() : null;
    if (self && typeof self === 'object' && self.state && typeof self.S === 'function'
        && self[Symbol.toStringTag] !== 'Module' && self.api !== baseApi) {
        return self;
    }
    return baseApi;
}

function currentChatIdSet(h) {
    const ids = new Set();
    const keys = new Set();
    const add = v => {
        if (typeof v !== 'string' || !v) return;
        ids.add(v);
        keys.add(AM.chatFileKey(v));
    };
    const c = safeCtx(h);
    if (c && typeof c.getCurrentChatId === 'function') {
        try { add(c.getCurrentChatId()); } catch (_e) { /* ignore */ }
    }
    const m = safeMem(h);
    if (m && typeof m.chatId === 'string') add(m.chatId);
    const memCid = h && h.state && h.state.memory && h.state.memory.chatId;
    if (typeof memCid === 'string') add(memCid);
    return { ids, keys };
}

function isCurrentChatFile(h, file, cur = null) {
    const info = cur || currentChatIdSet(h);
    return info.ids.has(file) || info.keys.has(AM.chatFileKey(file));
}

function countLeaves(val, seen = new WeakSet(), depth = 0) {
    if (depth > MAX_OVERRIDE_DEPTH) return 1;
    if (!isPlain(val)) return 1;
    if (seen.has(val)) return 1;
    seen.add(val);
    let n = 0;
    for (const k of Object.keys(val)) {
        const v = val[k];
        n += isPlain(v) ? countLeaves(v, seen, depth + 1) : 1;
    }
    seen.delete(val);
    return n;
}

function pruneEmptyObjects(obj) {
    if (!isPlain(obj)) return obj;
    for (const k of Object.keys(obj)) {
        if (!isSafeKey1(k)) { delete obj[k]; continue; }
        const v = obj[k];
        if (isPlain(v)) {
            pruneEmptyObjects(v);
            if (!Object.keys(v).length) delete obj[k];
        }
    }
    return obj;
}

function readOvPath(m, parts) {
    let cur = m && isPlain(m.settingsOverride) ? m.settingsOverride : null;
    for (const k of parts) {
        if (!isSafeKey1(k) || !isPlain(cur) || !hasOwn(cur, k)) return { has: false, value: undefined };
        cur = cur[k];
    }
    return { has: true, value: cur };
}

function hasFilledWorldSheet(ws) {
    return countWorldSheetSections(ws) > 0;
}

function hasCustomizedWorldSheet(ws) {
    if (!isPlain(ws)) return false;
    if (ws.updated || hasFilledWorldSheet(ws)) return true;
    if (isPlain(ws.sections)) {
        for (const k of Object.keys(ws.sections)) {
            if (isSafeKey1(k) && isPlain(ws.sections[k]) && ws.sections[k].locked === true) return true;
        }
    }
    if (isPlain(ws.sources) && Array.isArray(ws.sources.lore) && ws.sources.lore.length > 0) return true;
    return false;
}

function hasExtraCarryableData(m) {
    if (isPlain(m.appSkins) && Object.keys(m.appSkins).some(k => isSafeKey1(k) && hasNonEmptyPlain(m.appSkins[k]))) return true;
    if (hasNonEmptyObjOrArr(m.homeLayout)) return true;
    if (isPlain(m.homeLayouts) && Object.keys(m.homeLayouts).some(k => isSafeKey1(k) && hasNonEmptyObjOrArr(m.homeLayouts[k]))) return true;
    if (isPlain(m.deviceState) && Object.keys(m.deviceState).some(k => isSafeKey1(k) && hasNonEmptyPlain(m.deviceState[k]))) return true;
    if (hasNonEmptyPlain(m.world)) return true;
    if (Array.isArray(m.forumBoards) && m.forumBoards.length > 0) return true;
    if (Array.isArray(m.appCadence) && m.appCadence.length > 0) return true;
    if (isPlain(m.weather) && typeof m.weather.location === 'string' && m.weather.location.trim().length > 0) return true;
    if (Array.isArray(m.blocked) && m.blocked.length > 0) return true;
    if (hasNonEmptyPlain(m.renamedIds) || hasNonEmptyPlain(m.mergedIds)) return true;
    if (Array.isArray(m.notDupes) && m.notDupes.length > 0) return true;
    if (Array.isArray(m.npcPromoteNo) && m.npcPromoteNo.length > 0) return true;
    if (typeof m.currentPov === 'string' && m.currentPov.trim().length > 0) return true;
    if (isPlain(m.optInApps) && Object.keys(PEA.normalizeOptInMap(m.optInApps)).length > 0) return true;
    if (isPlain(m.phoneOptInApps) && Object.keys(PEA.normalizePhoneOptInMap(m.phoneOptInApps)).length > 0) return true;
    return false;
}

function isMeaningfulForOnboarding(m) {
    if (!isPlain(m)) return false;
    if (hasExtraCarryableData(m)) return true;
    // Treat an auto-materialized blank worldSheet shell (no text/brief, locks, lore, or update) as empty.
    if (isPlain(m.worldSheet) && !hasCustomizedWorldSheet(m.worldSheet)) {
        const shallow = Object.create(null);
        for (const k of Object.keys(m)) {
            if (isSafeKey1(k)) shallow[k] = m[k];
        }
        shallow.worldSheet = null;
        return AM.isMeaningfulMemory(shallow);
    }
    return AM.isMeaningfulMemory(m);
}

function countWorldSheetSections(ws) {
    if (!isPlain(ws)) return 0;
    if (isPlain(ws.sections)) {
        let n = 0;
        for (const k of Object.keys(ws.sections)) {
            if (!isSafeKey1(k)) continue;
            const sec = ws.sections[k];
            if (!isPlain(sec)) continue;
            const txt = typeof sec.text === 'string' ? sec.text.trim() : '';
            const br = typeof sec.brief === 'string' ? sec.brief.trim() : '';
            if (txt || br) n++;
        }
        return n;
    }
    for (const k of Object.keys(ws)) {
        if (!isSafeKey1(k) || k === 'sources' || k === 'updated') continue;
        const v = ws[k];
        if (typeof v === 'string' && v.trim()) return 1;
        if (hasNonEmptyObjOrArr(v)) return 1;
    }
    return 0;
}

function isDeniedOverridePath(path) {
    if (!Array.isArray(path) || !path.length) return true;
    const first = String(path[0]);
    if (DENIED_TOP_KEYS.has(first)) return true;
    if (path.length >= 2 && first === 'vision' && String(path[1]) === 'check') return true;
    if (path.length >= 2 && first === 'images' && String(path[1]) === 'folder') return true;
    for (const seg of path) {
        const s = String(seg);
        if (!isSafeKey1(s) || s.startsWith('_') || DENIED_CRED_KEY_RE.test(s)) return true;
    }
    return false;
}

function hasAnyNonGlobalOverride(obj, path = [], seen = new WeakSet()) {
    if (!isPlain(obj) || seen.has(obj) || path.length > MAX_OVERRIDE_DEPTH) return false;
    seen.add(obj);
    for (const k of Object.keys(obj)) {
        const cp = [...path, k];
        if (isDeniedOverridePath(cp)) continue;
        const v = obj[k];
        if (v === undefined) continue;
        if (isPlain(v)) {
            if (hasAnyNonGlobalOverride(v, cp, seen)) { seen.delete(obj); return true; }
        } else {
            seen.delete(obj);
            return true;
        }
    }
    seen.delete(obj);
    return false;
}

/* ------------------------------------------------------------------ 1. Settings & Normalization */

export function defaultOnboardingSettings() {
    return {
        welcomeSeen: DEFAULT_ONBOARDING.welcomeSeen,
        welcomeVersion: DEFAULT_ONBOARDING.welcomeVersion,
        newChatPrompt: DEFAULT_ONBOARDING.newChatPrompt,
    };
}

/**
 * Strictly normalize global onboarding settings.
 * Non-boolean `newChatPrompt` values (such as `'false'`, `null`, or `0`) fail closed
 * to `false` instead of coercing to `true`; only `undefined` falls back to `true`.
 */
export function normalizeOnboardingSettings(raw) {
    if (!isPlain(raw)) return defaultOnboardingSettings();
    const welcomeSeen = raw.welcomeSeen === true;
    const rv = raw.welcomeVersion;
    const welcomeVersion = (typeof rv === 'number' && Number.isFinite(rv) && rv >= 0)
        ? (Math.min(MAX_WELCOME_VERSION, Math.floor(rv)) || 0)
        : 0;
    const newChatPrompt = (!hasOwn(raw, 'newChatPrompt') || raw.newChatPrompt === undefined)
        ? true
        : raw.newChatPrompt === true;
    return { welcomeSeen, welcomeVersion, newChatPrompt };
}

/** Normalize `s.onboarding` in place during `S()` migration; returns true if changed. */
export function migrateOnboardingSettings(s) {
    if (!s || typeof s !== 'object') return false;
    const prev = s.onboarding;
    const next = normalizeOnboardingSettings(prev);
    if (!isPlain(prev)
        || prev.welcomeSeen !== next.welcomeSeen
        || !Object.is(prev.welcomeVersion, next.welcomeVersion)
        || prev.newChatPrompt !== next.newChatPrompt) {
        s.onboarding = next;
        return true;
    }
    return false;
}

/* ------------------------------------------------------------------ 2. Openers, Triggers & Queue */

let _openers = { welcome: null, newChat: null };

const runtime = {
    gen: 0,
    appReady: false,
    appReadyFired: false,
    appReadyTimer: null,
    chatChanging: false,
    chatChangingEpoch: -1,
    pendingCreated: null, // { at, group, consumed, epoch }
    loadedCreated: null,  // { chatId, chatEpoch, fromCreated, group }
    active: null,         // null | 'welcome' | 'newChat'
    activeChatEpoch: -1,
    queuedNewChat: null,  // null | { chatId, chatEpoch, fromCreated, group, createdToken }
    timer: null,
    timerKind: null,      // null | 'welcome' | 'newChat'
    timerMeta: null,      // null | { chatId, chatEpoch, fromCreated, group, createdToken }
    carryToken: null,
    boundSources: new WeakSet(),
    boundDisposers: [],
};

function clearPendingTimer() {
    if (runtime.timer !== null) {
        clearTimeout(runtime.timer);
        runtime.timer = null;
    }
    runtime.timerKind = null;
    runtime.timerMeta = null;
}

/**
 * Register or clear UI opener callbacks `{ welcome, newChat }`.
 * Passing `null`/`undefined` clears both; passing a plain object updates only supplied keys.
 * Never triggers a popup on registration.
 */
export function registerOnboardingOpeners(openers) {
    if (openers === undefined || openers === null) {
        _openers = { welcome: null, newChat: null };
        return getOnboardingOpeners();
    }
    if (!isPlain(openers)) throw new Error('Onboarding openers must be a plain object or null.');
    const next = { welcome: _openers.welcome, newChat: _openers.newChat };
    for (const key of ['welcome', 'newChat']) {
        if (!hasOwn(openers, key)) continue;
        const fn = openers[key];
        if (fn !== null && fn !== undefined && typeof fn !== 'function') {
            throw new Error(`Onboarding ${key} opener must be a function or null.`);
        }
        next[key] = fn || null;
    }
    _openers = next;
    return getOnboardingOpeners();
}

export function getOnboardingOpeners() {
    return { welcome: _openers.welcome, newChat: _openers.newChat };
}

/** Clear onboarding timers, queue, event bindings, and transient flags without touching saved settings. */
export function resetOnboardingRuntime(opts = {}) {
    const o = isPlain(opts) ? opts : {};
    runtime.gen++;
    if (runtime.appReadyTimer !== null) {
        clearTimeout(runtime.appReadyTimer);
        runtime.appReadyTimer = null;
    }
    clearPendingTimer();
    const disposers = runtime.boundDisposers.splice(0);
    for (const fn of disposers) safeCall(fn);
    runtime.boundSources = new WeakSet();
    runtime.appReady = false;
    runtime.appReadyFired = false;
    runtime.chatChanging = false;
    runtime.chatChangingEpoch = -1;
    runtime.pendingCreated = null;
    runtime.loadedCreated = null;
    runtime.active = null;
    runtime.activeChatEpoch = -1;
    runtime.queuedNewChat = null;
    runtime.carryToken = null;
    if (o.clearOpeners === true) _openers = { welcome: null, newChat: null };
}

/** Called from `resetChatTransientState()` on chat switch/epoch bump. */
export function onChatReset(_epoch) {
    runtime.queuedNewChat = null;
    runtime.loadedCreated = null;
    runtime.chatChanging = false;
    runtime.chatChangingEpoch = -1;
    runtime.carryToken = null;
    if (runtime.timerKind === 'newChat') clearPendingTimer();
    // Preserve an active/pending welcome popup and any fresh unclaimed pendingCreated
    // emitted by CHAT_CREATED immediately before CHAT_CHANGED; drop tokens already
    // claimed by a superseded in-flight onChatChanged.
    const pc = runtime.pendingCreated;
    if (pc && (pc.consumed || pc.epoch !== null || (Date.now() - pc.at > PENDING_CREATED_TTL_MS))) {
        runtime.pendingCreated = null;
    }
}

export function onChatChanging(epoch) {
    runtime.chatChanging = true;
    runtime.chatChangingEpoch = typeof epoch === 'number' ? epoch : -1;
    if (runtime.pendingCreated && !runtime.pendingCreated.consumed && runtime.pendingCreated.epoch === null) {
        runtime.pendingCreated.epoch = runtime.chatChangingEpoch;
    }
}

export function onChatChangeDone(epoch) {
    if (runtime.pendingCreated && runtime.pendingCreated.epoch === epoch) {
        runtime.pendingCreated = null;
    }
    if (runtime.chatChangingEpoch === epoch) {
        runtime.chatChanging = false;
        runtime.chatChangingEpoch = -1;
    }
}

function consumeFreshPendingCreated(epoch) {
    const pc = runtime.pendingCreated;
    if (!pc) return { fromCreated: false, group: false };
    if (pc.epoch !== null && pc.epoch !== epoch) return { fromCreated: false, group: false };
    runtime.pendingCreated = null;
    if (pc.consumed || (Date.now() - pc.at > PENDING_CREATED_TTL_MS)) {
        return { fromCreated: false, group: false };
    }
    pc.consumed = true;
    return { fromCreated: true, group: pc.group === true };
}

function loadedCreatedFlagsOf(h, m) {
    const lc = runtime.loadedCreated;
    if (!lc || !isPlain(m) || !h || !h.state) return { fromCreated: false, group: false };
    if (lc.chatEpoch === h.state.chatEpoch && lc.chatId === activeChatIdOf(h, m)) {
        return { fromCreated: lc.fromCreated === true, group: lc.group === true };
    }
    return { fromCreated: false, group: false };
}

function groupMemberCountOf(c) {
    if (!c || typeof c !== 'object') return 0;
    const gid = (c.groupId != null && (typeof c.groupId === 'string' || (typeof c.groupId === 'number' && Number.isFinite(c.groupId))))
        ? String(c.groupId).trim()
        : '';
    if (!gid || !Array.isArray(c.groups)) return 0;
    const grp = c.groups.find(g => g && String(g.id) === gid);
    return (grp && Array.isArray(grp.members)) ? grp.members.length : 0;
}

/** Pure eligibility check for the automatic new-chat setup popup (0 AI calls). */
export function shouldPromptNewChat(m, s, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    if (!s || typeof s !== 'object' || !s.enabled) return false;
    const raw = isPlain(o.rawSettings) ? o.rawSettings : s;
    const ob = normalizeOnboardingSettings(raw.onboarding);
    if (ob.newChatPrompt !== true) return false;
    if (!isPlain(m)) return false;
    if (m.newChatPrompted === true || m.setupDismissed || m.setupCompleted) return false;
    if (isMeaningfulForOnboarding(m)) return false;
    if (isPlain(m.settingsOverride)) {
        if (isPlain(o.defaults)) {
            const san = sanitizeSettingsOverride(m.settingsOverride, {
                defaults: o.defaults,
                settings: s,
                rawSettings: raw,
                trustPermissions: true,
                stripSettingsSecrets: o.stripSettingsSecrets,
            });
            if (san.count > 0) return false;
        } else if (hasAnyNonGlobalOverride(m.settingsOverride)) {
            return false;
        }
    }
    const chat = Array.isArray(o.chat) ? o.chat : [];
    if (chat.some(x => x && x.is_user === true)) return false;
    const fromCreated = o.fromCreated === true;
    const group = o.group === true;
    const memberCount = (typeof o.groupMemberCount === 'number' && Number.isFinite(o.groupMemberCount) && o.groupMemberCount > 0)
        ? Math.floor(o.groupMemberCount)
        : 0;
    const maxLen = (fromCreated && group) ? Math.max(1, memberCount) : 1;
    if (chat.length > maxLen) return false;
    return true;
}

function shouldPromptNewChatWith(h, { fromCreated = false, group = false } = {}) {
    const m = safeMem(h);
    const s = safeS(h);
    const raw = safeRawS(h);
    const c = safeCtx(h);
    return shouldPromptNewChat(m, s, {
        rawSettings: raw,
        defaults: h.defaults,
        stripSettingsSecrets: h.stripSettingsSecrets,
        chat: c && Array.isArray(c.chat) ? c.chat : [],
        fromCreated,
        group,
        groupMemberCount: groupMemberCountOf(c),
    });
}

function markWelcomeSeenWith(h, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    safeS(h);
    const raw = safeRawS(h);
    if (!raw || typeof raw !== 'object') return { ok: false, error: 'Settings unavailable.' };
    const cur = normalizeOnboardingSettings(raw.onboarding);
    const rv = hasOwn(o, 'version') ? o.version : ONBOARDING_VERSION;
    const ver = (typeof rv === 'number' && Number.isFinite(rv) && rv >= 0)
        ? (Math.min(MAX_WELCOME_VERSION, Math.floor(rv)) || 0)
        : ONBOARDING_VERSION;
    const next = {
        welcomeSeen: true,
        welcomeVersion: Math.max(cur.welcomeVersion, ver) || 0,
        newChatPrompt: cur.newChatPrompt,
    };
    const wasPlain = isPlain(raw.onboarding);
    const changed = !wasPlain
        || raw.onboarding.welcomeSeen !== true
        || !Object.is(raw.onboarding.welcomeVersion, next.welcomeVersion)
        || raw.onboarding.newChatPrompt !== next.newChatPrompt;
    if (changed) {
        raw.onboarding = next;
        safeCall(h.saveSettings);
        safeCall(h.syncSettingsUi);
    }
    return { ok: true, changed, onboarding: Object.assign({}, next) };
}

function setOnboardingSettingsWith(h, patch) {
    if (!isPlain(patch)) return { ok: false, error: 'Invalid onboarding settings patch.' };
    const updates = {};
    if (hasOwn(patch, 'welcomeSeen') && patch.welcomeSeen !== undefined) {
        if (typeof patch.welcomeSeen !== 'boolean') return { ok: false, error: 'welcomeSeen must be a boolean.' };
        updates.welcomeSeen = patch.welcomeSeen;
    }
    if (hasOwn(patch, 'welcomeVersion') && patch.welcomeVersion !== undefined) {
        if (typeof patch.welcomeVersion !== 'number' || !Number.isFinite(patch.welcomeVersion) || patch.welcomeVersion < 0) {
            return { ok: false, error: 'welcomeVersion must be a non-negative finite number.' };
        }
        updates.welcomeVersion = Math.min(MAX_WELCOME_VERSION, Math.floor(patch.welcomeVersion)) || 0;
    }
    if (hasOwn(patch, 'newChatPrompt') && patch.newChatPrompt !== undefined) {
        if (typeof patch.newChatPrompt !== 'boolean') return { ok: false, error: 'newChatPrompt must be a boolean.' };
        updates.newChatPrompt = patch.newChatPrompt;
    }
    safeS(h);
    const raw = safeRawS(h);
    if (!raw || typeof raw !== 'object') return { ok: false, error: 'Settings unavailable.' };
    const cur = normalizeOnboardingSettings(raw.onboarding);
    const next = Object.assign({}, cur, updates);
    const wasPlain = isPlain(raw.onboarding);
    const changed = !wasPlain
        || raw.onboarding.welcomeSeen !== next.welcomeSeen
        || !Object.is(raw.onboarding.welcomeVersion, next.welcomeVersion)
        || raw.onboarding.newChatPrompt !== next.newChatPrompt;
    if (changed) {
        raw.onboarding = next;
        safeCall(h.saveSettings);
        safeCall(h.syncSettingsUi);
    }
    if (next.newChatPrompt === false) {
        runtime.queuedNewChat = null;
        runtime.pendingCreated = null;
        runtime.loadedCreated = null;
        if (runtime.timerKind === 'newChat') clearPendingTimer();
    }
    return { ok: true, changed, onboarding: Object.assign({}, next) };
}

function markNewChatPromptedWith(h, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const m = safeMem(h);
    if (isStaleCall(h, m, o)) return { ok: false, aborted: true, error: 'Chat changed.' };
    if (!isPlain(m)) return { ok: false, error: 'No active chat.' };
    const nextVal = (hasOwn(o, 'value') && o.value !== undefined) ? o.value === true : true;
    const changed = m.newChatPrompted !== nextVal;
    m.newChatPrompted = nextVal;
    if (changed) safeCall(h.saveMemory);
    return {
        ok: true,
        changed,
        newChatPrompted: nextVal,
        chatId: activeChatIdOf(h, m),
        chatEpoch: h.state.chatEpoch,
    };
}

function drainQueuedNewChat(getHost, getApi, queued) {
    if (!queued || typeof _openers.newChat !== 'function') return false;
    const h = getHost();
    const curMem = safeMem(h);
    if (!isPlain(curMem)) return false;
    if (h.state.chatEpoch !== queued.chatEpoch) return false;
    if (activeChatIdOf(h, curMem) !== queued.chatId) return false;
    if (!shouldPromptNewChatWith(h, { fromCreated: queued.fromCreated, group: queued.group })) return false;
    void openNewChatSetupWith(getHost, getApi, null, {
        auto: true,
        fromCreated: queued.fromCreated,
        group: queued.group,
        chatId: queued.chatId,
        chatEpoch: queued.chatEpoch,
    }, queued.createdToken || null);
    return true;
}

async function openWelcomeWalkthroughWith(getHost, getApi, selfRef, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const auto = o.auto === true;
    if (runtime.active) return { ok: false, reason: 'already-open', active: runtime.active };
    if (typeof _openers.welcome !== 'function') return { ok: false, reason: 'no-opener' };
    const h0 = getHost();
    if (auto) {
        const s0 = safeS(h0);
        const ob0 = normalizeOnboardingSettings(safeRawS(h0)?.onboarding);
        if (!s0 || !s0.enabled || ob0.welcomeSeen) return { ok: false, reason: 'not-eligible' };
    }
    if (runtime.timerKind === 'welcome') {
        clearPendingTimer();
    } else if (runtime.timerKind === 'newChat') {
        if (runtime.timerMeta) runtime.queuedNewChat = runtime.timerMeta;
        clearPendingTimer();
    }
    const gen = runtime.gen;
    const startEpoch = h0.state.chatEpoch;
    const apiRef = resolveApiRef(selfRef, getApi);
    runtime.active = 'welcome';
    let result;
    let openerAborted = false;
    let threw = false;
    let errMsg = '';
    try {
        result = await _openers.welcome(apiRef, { auto, version: ONBOARDING_VERSION, chatEpoch: startEpoch });
        if (gen !== runtime.gen) return { ok: false, aborted: true, reason: 'reset' };
        openerAborted = isPlain(result) && result.ok === false && result.aborted === true;
        if (!openerAborted) {
            markWelcomeSeenWith(getHost(), { version: ONBOARDING_VERSION });
        }
    } catch (e) {
        threw = true;
        const hErr = getHost();
        errMsg = scrubString(String((e && e.message) || e), safeS(hErr), safeRawS(hErr), { preserveNewlines: false, maxLen: 240 });
    } finally {
        if (gen === runtime.gen) {
            runtime.active = null;
            const queued = runtime.queuedNewChat;
            runtime.queuedNewChat = null;
            const wantHandoff = !threw && !openerAborted && isPlain(result) && result.openNewChat === true;
            const jumped = !threw && isPlain(result) && result.jumped === true;
            if (wantHandoff) {
                const h1 = getHost();
                const expectedEpoch = (typeof result.chatEpoch === 'number' && Number.isFinite(result.chatEpoch))
                    ? result.chatEpoch
                    : startEpoch;
                let handedOff = false;
                if (isPlain(safeMem(h1)) && h1.state.chatEpoch === expectedEpoch && typeof _openers.newChat === 'function') {
                    handedOff = true;
                    void openNewChatSetupWith(getHost, getApi, selfRef, {
                        auto: false,
                        fromWelcome: true,
                        chatEpoch: expectedEpoch,
                    });
                }
                if (!handedOff && !jumped && queued && queued.chatEpoch !== expectedEpoch) {
                    drainQueuedNewChat(getHost, getApi, queued);
                }
            } else if (!jumped && !openerAborted && queued) {
                drainQueuedNewChat(getHost, getApi, queued);
            }
        }
    }
    if (threw) return { ok: false, reason: 'error', error: errMsg || 'Walkthrough failed to open.' };
    if (openerAborted) {
        const reason = (typeof result.reason === 'string' && result.reason) ? result.reason : 'aborted';
        return { ok: false, aborted: true, reason, result };
    }
    return { ok: true, result, onboarding: normalizeOnboardingSettings(safeRawS(getHost())?.onboarding) };
}

async function openNewChatSetupWith(getHost, getApi, selfRef, opts = {}, createdToken = null) {
    const o = isPlain(opts) ? opts : {};
    const auto = o.auto === true;
    if (runtime.active) return { ok: false, reason: 'already-open', active: runtime.active };
    if (typeof _openers.newChat !== 'function') return { ok: false, reason: 'no-opener' };
    const h = getHost();
    const m = safeMem(h);
    if (isStaleCall(h, m, o)) return { ok: false, aborted: true, reason: 'chat-changed', error: 'Chat changed.' };
    if (!isPlain(m)) return { ok: false, reason: 'no-chat', error: 'No active chat.' };
    const chatId = activeChatIdOf(h, m);
    if (auto && createdToken && (runtime.chatChanging || (ctxChatIdOf(h) && ctxChatIdOf(h) !== chatId))) {
        return { ok: false, aborted: true, reason: 'chat-changed', error: 'Chat changed.' };
    }
    const fromCreated = o.fromCreated === true;
    const group = o.group === true;
    if (auto && !shouldPromptNewChatWith(h, { fromCreated, group })) {
        return { ok: false, reason: 'not-eligible' };
    }
    if (runtime.timerKind === 'newChat') clearPendingTimer();
    runtime.queuedNewChat = null;
    if (fromCreated && createdToken && runtime.pendingCreated === createdToken) {
        createdToken.consumed = true;
        runtime.pendingCreated = null;
    }
    const gen = runtime.gen;
    const chatEpoch = h.state.chatEpoch;
    const apiRef = resolveApiRef(selfRef, getApi);
    runtime.active = 'newChat';
    runtime.activeChatEpoch = chatEpoch;
    let result;
    let openerAborted = false;
    let threw = false;
    try {
        result = await _openers.newChat(apiRef, {
            auto,
            fromWelcome: o.fromWelcome === true,
            fromCreated,
            group,
            chatId,
            chatEpoch,
        });
        if (gen !== runtime.gen) return { ok: false, aborted: true, reason: 'reset' };
        openerAborted = isPlain(result) && result.ok === false && result.aborted === true;
        if (openerAborted) {
            const reason = (typeof result.reason === 'string' && result.reason) ? result.reason : 'aborted';
            return { ok: false, aborted: true, reason, result };
        }
        const endEpoch = (isPlain(result) && Number.isInteger(result.chatEpoch))
            ? result.chatEpoch
            : getHost().state.chatEpoch;
        return { ok: true, result, chatId, chatEpoch: endEpoch };
    } catch (e) {
        threw = true;
        const hErr = getHost();
        const errMsg = scrubString(String((e && e.message) || e), safeS(hErr), safeRawS(hErr), { preserveNewlines: false, maxLen: 240 });
        return { ok: false, reason: 'error', error: errMsg || 'New-chat setup failed to open.' };
    } finally {
        if (gen === runtime.gen) {
            runtime.active = null;
            runtime.activeChatEpoch = -1;
            const queued = runtime.queuedNewChat;
            runtime.queuedNewChat = null;
            const jumped = !threw && isPlain(result) && (result.openWizard === true || result.openSeries === true);
            const noDom = openerAborted && result.reason === 'no-dom';
            if (!jumped && !noDom && queued) {
                drainQueuedNewChat(getHost, getApi, queued);
            }
        }
    }
}

function maybeScheduleNewChatWith(getHost, getApi, { fromCreated = false, group = false, epoch = undefined, createdToken = null } = {}) {
    if (!runtime.appReady || typeof _openers.newChat !== 'function') return false;
    const h = getHost();
    const curEpoch = h.state.chatEpoch;
    if (epoch !== undefined && epoch !== curEpoch) return false;
    const m = safeMem(h);
    if (!isPlain(m)) return false;
    const chatId = activeChatIdOf(h, m);
    if (runtime.active === 'newChat' && curEpoch === runtime.activeChatEpoch) return false;
    if (!shouldPromptNewChatWith(h, { fromCreated, group })) return false;

    const entry = { chatId, chatEpoch: curEpoch, fromCreated: !!fromCreated, group: !!group, createdToken: createdToken || null };
    if (runtime.active === 'welcome' || runtime.active === 'newChat' || runtime.timerKind === 'welcome') {
        const q = runtime.queuedNewChat;
        if (q && q.chatId === chatId && q.chatEpoch === curEpoch) {
            q.fromCreated = q.fromCreated || entry.fromCreated;
            q.group = q.group || entry.group;
            if (entry.createdToken) q.createdToken = entry.createdToken;
            return false;
        }
        runtime.queuedNewChat = entry;
        return true;
    }
    if (runtime.timerKind === 'newChat' && runtime.timerMeta
        && runtime.timerMeta.chatId === chatId && runtime.timerMeta.chatEpoch === curEpoch) {
        runtime.timerMeta.fromCreated = runtime.timerMeta.fromCreated || entry.fromCreated;
        runtime.timerMeta.group = runtime.timerMeta.group || entry.group;
        if (entry.createdToken) runtime.timerMeta.createdToken = entry.createdToken;
        return false;
    }
    clearPendingTimer();
    const gen = runtime.gen;
    const delayMs = createdToken ? CREATED_AFTER_DELAY_MS : AUTO_OPEN_DELAY_MS;
    runtime.timerKind = 'newChat';
    runtime.timerMeta = entry;
    runtime.timer = setTimer(() => {
        if (gen !== runtime.gen) return;
        const meta = runtime.timerMeta;
        runtime.timer = null;
        runtime.timerKind = null;
        runtime.timerMeta = null;
        if (!meta) return;
        if (meta.createdToken) {
            if (runtime.chatChanging || runtime.pendingCreated !== meta.createdToken) return;
            const curCtxId = ctxChatIdOf(getHost());
            if (!curCtxId || curCtxId !== meta.chatId) return;
        }
        void openNewChatSetupWith(getHost, getApi, null, {
            auto: true,
            fromCreated: meta.fromCreated,
            group: meta.group,
            chatId: meta.chatId,
            chatEpoch: meta.chatEpoch,
        }, meta.createdToken || null);
    }, delayMs);
    return true;
}

function onAppReadyWith(getHost, getApi) {
    runtime.appReady = true;
    runtime.appReadyFired = true;
    if (runtime.appReadyTimer !== null) {
        clearTimeout(runtime.appReadyTimer);
        runtime.appReadyTimer = null;
    }
    const h = getHost();
    const s = safeS(h);
    const raw = safeRawS(h);
    const ob = normalizeOnboardingSettings(raw && raw.onboarding);
    const m = safeMem(h);
    const chatFlags = loadedCreatedFlagsOf(h, m);

    if (s && s.enabled && !ob.welcomeSeen && typeof _openers.welcome === 'function') {
        if (!runtime.active && runtime.timerKind !== 'welcome') {
            if (runtime.timerKind === 'newChat') {
                if (runtime.timerMeta) runtime.queuedNewChat = runtime.timerMeta;
                clearPendingTimer();
            }
            const gen = runtime.gen;
            runtime.timerKind = 'welcome';
            runtime.timerMeta = null;
            runtime.timer = setTimer(() => {
                if (gen !== runtime.gen) return;
                runtime.timer = null;
                runtime.timerKind = null;
                runtime.timerMeta = null;
                const hNow = getHost();
                const sNow = safeS(hNow);
                const obNow = normalizeOnboardingSettings(safeRawS(hNow)?.onboarding);
                if (sNow && sNow.enabled && !obNow.welcomeSeen && typeof _openers.welcome === 'function') {
                    void openWelcomeWalkthroughWith(getHost, getApi, null, { auto: true });
                } else if (runtime.queuedNewChat) {
                    const q = runtime.queuedNewChat;
                    runtime.queuedNewChat = null;
                    drainQueuedNewChat(getHost, getApi, q);
                }
            }, AUTO_OPEN_DELAY_MS);
        }
        if (!runtime.chatChanging) maybeScheduleNewChatWith(getHost, getApi, chatFlags);
        return;
    }
    if (!runtime.chatChanging) maybeScheduleNewChatWith(getHost, getApi, chatFlags);
}

function onChatCreatedWith(getHost, getApi, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const group = o.group === true;
    const h = getHost();
    const s = safeS(h);
    const ob = normalizeOnboardingSettings(safeRawS(h)?.onboarding);
    if (!s || !s.enabled || ob.newChatPrompt !== true) {
        runtime.pendingCreated = null;
        return false;
    }
    const token = {
        at: Date.now(),
        group,
        consumed: false,
        epoch: runtime.chatChanging ? runtime.chatChangingEpoch : null,
    };
    runtime.pendingCreated = token;
    if (runtime.chatChanging || !runtime.appReady) return false;
    const m = safeMem(h);
    if (!isPlain(m)) return false;
    const curId = ctxChatIdOf(h);
    if (!curId || activeChatIdOf(h, m) !== curId) return false;
    // Keep pendingCreated unconsumed until the popup actually opens (or onChatLoaded consumes it),
    // so a CHAT_CREATED fired right before CHAT_CHANGED is preserved for the incoming chat.
    return maybeScheduleNewChatWith(getHost, getApi, { fromCreated: true, group, createdToken: token });
}

/** Called at the end of `onChatChanged()` (non-blocking; never sets `state.askStartTimer`). */
export function onChatLoaded(getHost, getApi, epoch) {
    const hostFn = typeof getHost === 'function' ? getHost : () => getHost;
    const h = hostFn();
    if (!h || !h.state || epoch !== h.state.chatEpoch) {
        onChatChangeDone(epoch);
        return false;
    }
    const { fromCreated, group } = consumeFreshPendingCreated(epoch);
    onChatChangeDone(epoch);
    const m = safeMem(h);
    if (fromCreated && isPlain(m)) {
        runtime.loadedCreated = { chatId: activeChatIdOf(h, m), chatEpoch: epoch, fromCreated, group };
    } else {
        runtime.loadedCreated = null;
    }
    if (!runtime.appReady) return false;
    return maybeScheduleNewChatWith(hostFn, getApi, { fromCreated, group, epoch });
}

function subscribeEvent(es, ev, fn, { once = false } = {}) {
    if (!es || typeof ev !== 'string' || !ev) return noop;
    const remove = handler => {
        if (typeof es.removeListener === 'function') es.removeListener(ev, handler);
        else if (typeof es.off === 'function') es.off(ev, handler);
    };
    let detached = false;
    let handler = fn;
    const detach = () => {
        if (detached) return;
        detached = true;
        safeCall(remove, handler);
    };
    if (once && typeof es.once === 'function') {
        es.once(ev, handler);
    } else if (typeof es.on === 'function') {
        if (once) {
            handler = (...args) => {
                detach();
                return fn(...args);
            };
        }
        es.on(ev, handler);
        if (detached) safeCall(remove, handler);
    } else {
        return noop;
    }
    runtime.boundDisposers.push(detach);
    return detach;
}

/**
 * Capture an early `APP_READY` emitted during async startup (e.g. `await initSettingsUi`),
 * returning a `flush(onboardingApi)` callback to bind listeners and deliver `onAppReady()`
 * after openers, slash commands, and the initial `onChatChanged()` are started.
 */
export function captureEarlyAppReady(c, et) {
    const gen = runtime.gen;
    const es = c && typeof c === 'object' ? c.eventSource : null;
    const types = (et && typeof et === 'object') ? et : (c && (c.eventTypes || c.event_types)) || {};
    let sawEarly = false;
    let detach = noop;
    if (!runtime.appReadyFired && typeof types.APP_READY === 'string' && types.APP_READY
        && es && (typeof es.once === 'function' || typeof es.on === 'function')) {
        detach = subscribeEvent(es, types.APP_READY, () => {
            if (gen === runtime.gen) sawEarly = true;
        }, { once: true });
    }
    return obApi => {
        detach();
        if (gen !== runtime.gen || !obApi) return false;
        const curTypes = (et && typeof et === 'object') ? et : (c && (c.eventTypes || c.event_types)) || {};
        if (sawEarly && !runtime.appReadyFired) obApi.onAppReady();
        return obApi.bindOnboardingEvents(c, curTypes);
    };
}

function bindOnboardingEventsWith(getHost, getApi, c, et) {
    if (!c || typeof c !== 'object') return false;
    const es = c.eventSource;
    const types = (et && typeof et === 'object') ? et : (c.eventTypes || c.event_types || {});
    if (es && typeof es === 'object') {
        if (runtime.boundSources.has(es)) return false;
        runtime.boundSources.add(es);
    }
    const gen = runtime.gen;
    const fireReady = () => {
        if (gen !== runtime.gen || runtime.appReadyFired) return;
        onAppReadyWith(getHost, getApi);
    };
    if (!runtime.appReadyFired) {
        const hasAppReady = typeof types.APP_READY === 'string' && types.APP_READY.length > 0;
        if (hasAppReady && es && (typeof es.once === 'function' || typeof es.on === 'function')) {
            subscribeEvent(es, types.APP_READY, fireReady, { once: true });
        } else if (runtime.appReadyTimer === null) {
            runtime.appReadyTimer = setTimer(() => {
                runtime.appReadyTimer = null;
                fireReady();
            }, APP_READY_FALLBACK_MS);
        }
    }
    if (typeof types.CHAT_CREATED === 'string' && types.CHAT_CREATED) {
        subscribeEvent(es, types.CHAT_CREATED, () => {
            if (gen === runtime.gen) onChatCreatedWith(getHost, getApi, { group: false });
        });
    }
    if (typeof types.GROUP_CHAT_CREATED === 'string' && types.GROUP_CHAT_CREATED) {
        subscribeEvent(es, types.GROUP_CHAT_CREATED, () => {
            if (gen === runtime.gen) onChatCreatedWith(getHost, getApi, { group: true });
        });
    }
    return true;
}

/* ------------------------------------------------------------------ 3. Settings Override Sanitizer */

function sanitizeStringLeaf(val, ctxObj, maxLen = MAX_OVERRIDE_STRING_LEN, preserveNewlines = true) {
    if (typeof val !== 'string') { ctxObj.dropped++; return undefined; }
    if (val.length > MAX_RAW_STRING_LEN) { ctxObj.dropped++; return undefined; }
    return scrubString(val, ctxObj.settings, ctxObj.rawSettings, { preserveNewlines, maxLen });
}

function sanitizePovHandoffOverride(raw, ctxObj) {
    if (!isPlain(raw)) { ctxObj.dropped++; return undefined; }
    const out = {};
    for (const k of Object.keys(raw)) {
        if (!isSafeKey1(k) || !hasOwn(DEFAULT_POV_HANDOFF, k)) { ctxObj.dropped++; continue; }
        const v = raw[k];
        if (k === 'tier') {
            if (typeof v === 'string' && POV_TIER_SET.has(v)) out.tier = v;
            else ctxObj.dropped++;
            continue;
        }
        if (hasOwn(POV_HANDOFF_LIMITS, k)) {
            if (typeof v === 'number' && Number.isFinite(v)) {
                const lim = POV_HANDOFF_LIMITS[k];
                out[k] = Math.max(lim.min, Math.min(lim.max, Math.round(v)));
            } else {
                ctxObj.dropped++;
            }
            continue;
        }
        if (typeof DEFAULT_POV_HANDOFF[k] === 'boolean') {
            if (typeof v === 'boolean') out[k] = v;
            else ctxObj.dropped++;
        } else {
            ctxObj.dropped++;
        }
    }
    return out;
}

function isSafeBookName(name) {
    if (typeof name !== 'string' || !name || name.length > 160) return false;
    const trimmed = name.trim();
    if (!trimmed || trimmed === '.') return false;
    if (CTRL_RE.test(name) || ENCODED_TRAV_RE.test(name)) return false;
    if (name.includes('..') || name.includes('/') || name.includes('\\')) return false;
    if (isBadKey(name) || isBadKey(trimmed)) return false;
    return true;
}

function sanitizeAllowedFlagsList(v, ctxObj) {
    const pre = [];
    for (let i = 0; i < Math.min(v.length, 100); i++) {
        const sv = sanitizeStringLeaf(v[i], ctxObj, 120, false);
        if (sv === undefined) continue;
        const trimmed = sv.trim();
        if (!trimmed || !isSafeKey1(trimmed)) { ctxObj.dropped++; continue; }
        pre.push(trimmed);
    }
    if (v.length > 100) ctxObj.dropped += v.length - 100;
    const norm = normalizeAllowedFlags(pre).filter(isSafeKey1);
    if (pre.length > norm.length) ctxObj.dropped += pre.length - norm.length;
    return norm;
}

function sanitizeAppLimitsOverride(raw, defLimits, ctxObj) {
    if (!isPlain(raw)) { ctxObj.dropped++; return undefined; }
    const candidate = {};
    for (const k of Object.keys(raw)) {
        if (!isSafeKey1(k) || k.startsWith('_') || DENIED_CRED_KEY_RE.test(k)) { ctxObj.dropped++; continue; }
        const v = raw[k];
        if (k === 'allowedFlags') {
            if (!ctxObj.trustPermissions || !Array.isArray(v)) { ctxObj.dropped++; continue; }
            const list = sanitizeAllowedFlagsList(v, ctxObj);
            if (list.length > 0 || v.length === 0) candidate.allowedFlags = list;
            continue;
        }
        if (k === 'requireUserGesture') {
            if (typeof v !== 'boolean') { ctxObj.dropped++; continue; }
            candidate.requireUserGesture = ctxObj.trustPermissions ? v : (v === false ? true : v);
            continue;
        }
        if (isPlain(defLimits) && hasOwn(defLimits, k) && typeof defLimits[k] === 'number') {
            if (typeof v === 'number' && Number.isFinite(v)) candidate[k] = v;
            else ctxObj.dropped++;
            continue;
        }
        ctxObj.dropped++;
    }
    const patched = sanitizeAppLimitsPatch(candidate);
    for (const ck of Object.keys(candidate)) {
        if (!hasOwn(patched, ck)) {
            ctxObj.dropped++;
        } else if (ck === 'allowedFlags' && Array.isArray(candidate.allowedFlags) && Array.isArray(patched.allowedFlags)) {
            const filtered = patched.allowedFlags.filter(isSafeKey1);
            if (candidate.allowedFlags.length > filtered.length) {
                ctxObj.dropped += candidate.allowedFlags.length - filtered.length;
            }
            if (filtered.length > 0 || candidate.allowedFlags.length === 0) patched.allowedFlags = filtered;
            else delete patched.allowedFlags;
        }
    }
    if (!ctxObj.trustPermissions) {
        if (hasOwn(patched, 'allowedFlags')) { delete patched.allowedFlags; ctxObj.dropped++; }
        if (patched.requireUserGesture === false) patched.requireUserGesture = true;
    }
    return patched;
}

function sanitizeTierConfigOverride(raw, defTier, ctxObj, tierName = '') {
    if (!isPlain(raw)) { ctxObj.dropped++; return undefined; }
    const tmpl = isPlain(defTier) ? defTier : defaultTierConfig();
    const out = {};
    for (const k of Object.keys(raw)) {
        if (!isSafeKey1(k) || k.startsWith('_') || DENIED_CRED_KEY_RE.test(k) || !hasOwn(tmpl, k)) {
            ctxObj.dropped++;
            continue;
        }
        const v = raw[k];
        if (k === 'source') {
            if (typeof v === 'string' && TIER_SOURCE_SET.has(v)) out[k] = v;
            else ctxObj.dropped++;
            continue;
        }
        if (k === 'fallbackTier') {
            if (typeof v === 'string' && (v === '' || (AI_TIER_SET.has(v) && v !== tierName))) out[k] = v;
            else ctxObj.dropped++;
            continue;
        }
        if (k === 'retry429') {
            if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = Math.min(MAX_RETRY_429, Math.floor(v)) || 0;
            else ctxObj.dropped++;
            continue;
        }
        if (k === 'backoffMs') {
            if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = Math.min(MAX_BACKOFF_MS, Math.round(v)) || 0;
            else ctxObj.dropped++;
            continue;
        }
        if (k === 'temperature') {
            if (v === '' || v === null || (typeof v === 'number' && Number.isFinite(v))) out[k] = v;
            else ctxObj.dropped++;
            continue;
        }
        if (TIER_NULLABLE_NUM_KEYS.has(k)) {
            if (v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0)) out[k] = v;
            else ctxObj.dropped++;
            continue;
        }
        const dv = tmpl[k];
        if (typeof dv === 'boolean') {
            if (typeof v === 'boolean') out[k] = v;
            else ctxObj.dropped++;
        } else if (typeof dv === 'number') {
            if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = v;
            else ctxObj.dropped++;
        } else if (typeof dv === 'string') {
            const sv = sanitizeStringLeaf(v, ctxObj, 512, false);
            if (sv !== undefined) out[k] = sv;
        } else {
            ctxObj.dropped++;
        }
    }
    return out;
}

function sanitizeTokenMap(raw, keyRe, maxEntries, ctxObj) {
    if (!isPlain(raw)) { ctxObj.dropped++; return undefined; }
    const out = {};
    let kept = 0;
    for (const k of Object.keys(raw)) {
        if (kept >= maxEntries || !isSafeKey1(k) || k.startsWith('_') || !keyRe.test(k) || DENIED_CRED_KEY_RE.test(k)) {
            ctxObj.dropped++;
            continue;
        }
        const v = raw[k];
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_TOKEN_CAP) {
            out[k] = Math.round(v);
            kept++;
        } else {
            ctxObj.dropped++;
        }
    }
    return out;
}

function sanitizeOverrideNode(raw, def, path, depth, seen, ctxObj) {
    if (depth > MAX_OVERRIDE_DEPTH) { ctxObj.dropped++; return undefined; }
    if (!isPlain(raw) || seen.has(raw)) { ctxObj.dropped++; return undefined; }
    seen.add(raw);
    const out = {};
    const pStr = path.join('.');
    for (const k of Object.keys(raw)) {
        if (k.includes('.')) { ctxObj.dropped++; continue; }
        const cp = [...path, k];
        if (isDeniedOverridePath(cp)) { ctxObj.dropped++; continue; }
        const v = raw[k];
        const cpStr = cp.join('.');
        if (v === undefined || typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint') {
            ctxObj.dropped++;
            continue;
        }
        if (depth + 1 > MAX_OVERRIDE_DEPTH) {
            ctxObj.dropped++;
            continue;
        }
        if (v !== null && typeof v === 'object' && seen.has(v)) {
            ctxObj.dropped++;
            continue;
        }
        const isOptionalSchemaKey = path.length === 1
            && ((path[0] === 'feeds' && k === 'tokens') || (path[0] === 'canon' && k === 'desAuto'));
        if (!isPlain(def) || (!hasOwn(def, k) && !isOptionalSchemaKey)) {
            ctxObj.dropped++;
            continue;
        }

        if (cpStr === 'narrator.povHandoff') {
            const ph = sanitizePovHandoffOverride(v, ctxObj);
            if (ph && Object.keys(ph).length) out[k] = ph;
            continue;
        }
        if (cpStr === 'ai.tokensByKind') {
            const tm = sanitizeTokenMap(v, KIND_KEY_RE, 100, ctxObj);
            if (tm && Object.keys(tm).length) out[k] = tm;
            continue;
        }
        if (cpStr === 'ai.tierByKind') {
            if (!isPlain(v)) { ctxObj.dropped++; continue; }
            const tm = {};
            let kept = 0;
            for (const tk of Object.keys(v)) {
                if (kept >= 100 || !isSafeKey1(tk) || tk.startsWith('_') || !KIND_KEY_RE.test(tk) || DENIED_CRED_KEY_RE.test(tk)) {
                    ctxObj.dropped++; continue;
                }
                const tv = v[tk];
                if (typeof tv === 'string' && (tv === '' || tv === 'inherit' || AI_TIER_SET.has(tv))) {
                    tm[tk] = tv; kept++;
                } else {
                    ctxObj.dropped++;
                }
            }
            if (Object.keys(tm).length) out[k] = tm;
            continue;
        }
        if (cpStr === 'ai.tiers') {
            if (!isPlain(v)) { ctxObj.dropped++; continue; }
            const defTiers = isPlain(def.tiers) ? def.tiers : {};
            const tiersOut = {};
            seen.add(v);
            for (const tk of Object.keys(v)) {
                if (!isSafeKey1(tk) || !AI_TIER_SET.has(tk)) { ctxObj.dropped++; continue; }
                const tv = v[tk];
                if (tv !== null && typeof tv === 'object' && seen.has(tv)) { ctxObj.dropped++; continue; }
                const tc = sanitizeTierConfigOverride(tv, hasOwn(defTiers, tk) ? defTiers[tk] : null, ctxObj, tk);
                if (tc && Object.keys(tc).length) tiersOut[tk] = tc;
            }
            seen.delete(v);
            if (Object.keys(tiersOut).length) out[k] = tiersOut;
            continue;
        }
        if (cpStr === 'feeds.schedule') {
            if (!isPlain(v)) { ctxObj.dropped++; continue; }
            const defSched = isPlain(def.schedule) ? def.schedule : {};
            const schedOut = {};
            let kept = 0;
            seen.add(v);
            for (const fk of Object.keys(v)) {
                if (kept >= 32 || !isSafeKey1(fk) || fk.startsWith('_') || !FEED_KEY_RE.test(fk) || DENIED_CRED_KEY_RE.test(fk)) {
                    ctxObj.dropped++; continue;
                }
                const tmpl = (hasOwn(defSched, fk) && isPlain(defSched[fk])) ? defSched[fk] : FEED_SCHEDULE_TEMPLATE;
                const sc = sanitizeOverrideNode(v[fk], tmpl, [...cp, fk], depth + 2, seen, ctxObj);
                if (sc && Object.keys(sc).length) { schedOut[fk] = sc; kept++; }
            }
            seen.delete(v);
            if (Object.keys(schedOut).length) out[k] = schedOut;
            continue;
        }
        if (cpStr === 'feeds.tokens') {
            const tm = sanitizeTokenMap(v, FEED_KEY_RE, 32, ctxObj);
            if (tm && Object.keys(tm).length) out[k] = tm;
            continue;
        }
        if (cpStr === 'canon.books') {
            if (!isPlain(v)) { ctxObj.dropped++; continue; }
            const booksOut = {};
            let kept = 0;
            seen.add(v);
            for (const bk of Object.keys(v)) {
                if (kept >= 100 || bk.startsWith('_') || !isSafeBookName(bk) || DENIED_CRED_KEY_RE.test(bk)) {
                    ctxObj.dropped++; continue;
                }
                const cleanBk = scrubString(bk, ctxObj.settings, ctxObj.rawSettings, { preserveNewlines: false, maxLen: 160 });
                if (!cleanBk || cleanBk !== bk) { ctxObj.dropped++; continue; }
                const bv = v[bk];
                if (!isPlain(bv) || seen.has(bv)) { ctxObj.dropped++; continue; }
                const entry = {};
                for (const ek of Object.keys(bv)) {
                    if (ek === 'mode' && (bv.mode === 'override' || bv.mode === 'edit')) entry.mode = bv.mode;
                    else if ((ek === 'allowEdit' || ek === 'auto') && typeof bv[ek] === 'boolean') entry[ek] = bv[ek];
                    else ctxObj.dropped++;
                }
                if (Object.keys(entry).length) { booksOut[bk] = entry; kept++; }
            }
            seen.delete(v);
            if (Object.keys(booksOut).length) out[k] = booksOut;
            continue;
        }
        if (cpStr === 'canon.desAuto') {
            if (typeof v === 'boolean') out[k] = v;
            else ctxObj.dropped++;
            continue;
        }
        if (cpStr === 'apps.limits') {
            const lim = sanitizeAppLimitsOverride(v, def.limits, ctxObj);
            if (lim && Object.keys(lim).length) out[k] = lim;
            continue;
        }
        if (cpStr === 'apps.allowedFlags') {
            if (!ctxObj.trustPermissions || !Array.isArray(v)) { ctxObj.dropped++; continue; }
            const list = sanitizeAllowedFlagsList(v, ctxObj);
            if (list.length > 0 || v.length === 0) out[k] = list;
            continue;
        }
        if (cpStr === 'actions') {
            if (!Array.isArray(v)) { ctxObj.dropped++; continue; }
            const list = [];
            seen.add(v);
            for (let i = 0; i < Math.min(v.length, 50); i++) {
                const it = v[i];
                if (!isPlain(it) || seen.has(it) || typeof it.label !== 'string' || typeof it.prompt !== 'string') {
                    ctxObj.dropped++; continue;
                }
                const label = sanitizeStringLeaf(it.label, ctxObj, 120, false);
                const prompt = sanitizeStringLeaf(it.prompt, ctxObj, MAX_ACTION_PROMPT_LEN, true);
                if (label !== undefined && prompt !== undefined) list.push({ label, prompt });
                for (const ik of Object.keys(it)) {
                    if (ik !== 'label' && ik !== 'prompt') ctxObj.dropped++;
                }
            }
            seen.delete(v);
            if (v.length > 50) ctxObj.dropped += v.length - 50;
            if (list.length > 0 || v.length === 0) out[k] = list;
            continue;
        }
        if (cpStr === 'canon.ranking') {
            if (!Array.isArray(v)) { ctxObj.dropped++; continue; }
            const list = [];
            const seenRank = new Set();
            for (let i = 0; i < Math.min(v.length, 20); i++) {
                const sv = v[i];
                if (typeof sv === 'string' && CANON_SOURCE_SET.has(sv) && !seenRank.has(sv)) {
                    seenRank.add(sv);
                    list.push(sv);
                } else {
                    ctxObj.dropped++;
                }
            }
            if (v.length > 20) ctxObj.dropped += v.length - 20;
            if (list.length > 0 || v.length === 0) out[k] = list;
            continue;
        }

        const dv = def[k];

        if (path.length === 1 && path[0] === 'style' && hasOwn(STYLE_DIAL_SETS, k)) {
            if (typeof v === 'string' && STYLE_DIAL_SETS[k].has(v)) out[k] = v;
            else ctxObj.dropped++;
            continue;
        }
        if (cpStr === 'web.psychology' || cpStr === 'npcs.narrator') {
            if (typeof v === 'boolean') out[k] = v;
            else if (typeof v === 'string') {
                const sv = sanitizeStringLeaf(v, ctxObj, 32, false);
                if (sv !== undefined) out[k] = sv;
            } else ctxObj.dropped++;
            continue;
        }
        if (path.length === 3 && path[0] === 'lore' && path[1] === 'sources' && k === 'book') {
            if (v === '') {
                out[k] = '';
            } else if (isSafeBookName(v)) {
                const cleanBk = scrubString(v, ctxObj.settings, ctxObj.rawSettings, { preserveNewlines: false, maxLen: 160 });
                if (cleanBk && cleanBk === v) out[k] = v;
                else ctxObj.dropped++;
            } else {
                ctxObj.dropped++;
            }
            continue;
        }
        if (path.length === 3 && path[0] === 'lore' && path[1] === 'sources' && LORE_NUM_OR_STR_KEYS.has(k)) {
            if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
            else if (typeof v === 'string') {
                const sv = sanitizeStringLeaf(v, ctxObj, 64, false);
                if (sv !== undefined) out[k] = sv;
            } else ctxObj.dropped++;
            continue;
        }

        if (isPlain(dv)) {
            const sub = sanitizeOverrideNode(v, dv, cp, depth + 1, seen, ctxObj);
            if (sub && Object.keys(sub).length) out[k] = sub;
            continue;
        }
        if (Array.isArray(dv)) {
            if (!Array.isArray(v)) { ctxObj.dropped++; continue; }
            const list = [];
            for (let i = 0; i < Math.min(v.length, 100); i++) {
                const sv = sanitizeStringLeaf(v[i], ctxObj, 256, false);
                if (sv !== undefined) list.push(sv);
            }
            if (v.length > 100) ctxObj.dropped += v.length - 100;
            if (list.length > 0 || v.length === 0) out[k] = list;
            continue;
        }
        if (typeof dv === 'boolean') {
            if (typeof v === 'boolean') out[k] = v;
            else ctxObj.dropped++;
        } else if (typeof dv === 'number') {
            if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
            else ctxObj.dropped++;
        } else if (typeof dv === 'string') {
            const maxLen = cpStr === 'narrator.direction' ? MAX_DIRECTION_STRING_LEN : MAX_OVERRIDE_STRING_LEN;
            const preserveNl = cpStr === 'narrator.direction' || pStr.startsWith('feeds.schedule');
            const sv = sanitizeStringLeaf(v, ctxObj, maxLen, preserveNl);
            if (sv !== undefined) out[k] = sv;
        } else if (dv === null) {
            if (v === null) out[k] = null;
            else ctxObj.dropped++;
        } else {
            ctxObj.dropped++;
        }
    }
    seen.delete(raw);
    return out;
}

/**
 * Sanitize a per-chat `settingsOverride` object against `DEFAULTS`, stripping
 * global-only/denied/credential/prototype keys, scrubbing string values against
 * both `settings` and `rawSettings`, clamping `narrator.povHandoff` partial leaves,
 * and hardening `apps` permissions when `trustPermissions !== true`.
 */
export function sanitizeSettingsOverride(raw, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    if (!isPlain(raw)) return { override: {}, count: 0, groups: [], dropped: raw == null ? 0 : 1 };
    if (!isPlain(o.defaults)) {
        return { override: {}, count: 0, groups: [], dropped: countLeaves(raw) };
    }
    const ctxObj = {
        settings: o.settings && typeof o.settings === 'object' ? o.settings : null,
        rawSettings: o.rawSettings && typeof o.rawSettings === 'object' ? o.rawSettings : null,
        trustPermissions: o.trustPermissions === true,
        dropped: 0,
    };
    let out = sanitizeOverrideNode(raw, o.defaults, [], 0, new WeakSet(), ctxObj) || {};
    if (typeof o.stripSettingsSecrets === 'function') {
        const before = countLeaves(out);
        const stripped = o.stripSettingsSecrets(out);
        out = isPlain(stripped) ? stripped : {};
        const after = countLeaves(out);
        if (before > after) ctxObj.dropped += (before - after);
    }
    delete out.onboarding;
    if (!ctxObj.trustPermissions && isPlain(out.apps)) {
        if (hasOwn(out.apps, 'allowedFlags')) { delete out.apps.allowedFlags; ctxObj.dropped++; }
        if (isPlain(out.apps.limits)) {
            if (hasOwn(out.apps.limits, 'allowedFlags')) { delete out.apps.limits.allowedFlags; ctxObj.dropped++; }
            if (out.apps.limits.requireUserGesture === false) out.apps.limits.requireUserGesture = true;
        }
        if (out.apps.requireUserGesture === false) out.apps.requireUserGesture = true;
    }
    pruneEmptyObjects(out);
    const count = countLeaves(out);
    const groups = Object.keys(out).sort(cmpStr);
    return { override: out, count, groups, dropped: ctxObj.dropped };
}

function mergeOverrideObjects(base, incoming, overwrite, isRoot = true) {
    const out = isPlain(base) ? cloneStripBadKeys(base) || {} : {};
    if (isRoot) delete out.onboarding;
    if (!isPlain(incoming)) return out;
    for (const k of Object.keys(incoming)) {
        if (!isSafeKey1(k)) continue;
        const iv = incoming[k];
        if (!hasOwn(out, k)) {
            out[k] = cloneStripBadKeys(iv);
        } else if (isPlain(out[k]) && isPlain(iv)) {
            out[k] = mergeOverrideObjects(out[k], iv, overwrite, false);
        } else if (overwrite) {
            out[k] = cloneStripBadKeys(iv);
        }
    }
    return pruneEmptyObjects(out);
}

/* ------------------------------------------------------------------ 4. Sibling Discovery & Inspection */

/** Validate a SillyTavern chat file reference (no traversal, separators, control chars, or prototype keys). */
export function isSafeChatFileRef(ref) {
    if (typeof ref !== 'string') return false;
    if (!ref || ref.length > 255) return false;
    const trimmed = ref.trim();
    if (!trimmed || trimmed === '.' || CTRL_RE.test(ref) || ENCODED_TRAV_RE.test(ref)) return false;
    if (ref.includes('..') || ref.includes('/') || ref.includes('\\')) return false;
    if (isBadKey(ref) || isBadKey(trimmed)) return false;
    return true;
}

function normalizeStChatFile(raw) {
    if (typeof raw !== 'string' || raw.length > 261) return '';
    if (CTRL_RE.test(raw) || ENCODED_TRAV_RE.test(raw) || raw.includes('..') || raw.includes('/') || raw.includes('\\')) return '';
    const stripped = raw.replace(/\.jsonl$/i, '');
    return isSafeChatFileRef(stripped) ? stripped : '';
}

function parseFilenameDate(file) {
    if (typeof file !== 'string') return 0;
    const mm = ST_FILE_DATE_RE.exec(file);
    if (!mm) return 0;
    const y = Number(mm[1]);
    const mo = Number(mm[2]);
    const da = Number(mm[3]);
    const hh = mm[4] !== undefined ? Number(mm[4]) : 0;
    const mi = mm[5] !== undefined ? Number(mm[5]) : 0;
    const ss = mm[6] !== undefined ? Number(mm[6]) : 0;
    const ms = mm[7] !== undefined
        ? Number(mm[7])
        : (mm[8] !== undefined ? Number(String(mm[8]).padEnd(3, '0')) : 0);
    if (mo < 1 || mo > 12 || da < 1 || da > 31 || hh > 23 || mi > 59 || ss > 59) return 0;
    const dt = new Date(0);
    dt.setFullYear(y, mo - 1, da);
    dt.setHours(hh, mi, ss, ms);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== da) return 0;
    const ts = dt.getTime();
    return Number.isFinite(ts) && ts > 0 ? ts : 0;
}

function parseTimestamp(val) {
    if (typeof val === 'number') return (Number.isFinite(val) && val > 0) ? Math.floor(val) : 0;
    if (typeof val !== 'string') return 0;
    const s = val.trim();
    if (!s) return 0;
    if (/^\d{5,16}$/.test(s)) {
        const n = Number(s);
        return (Number.isSafeInteger(n) && n > 0) ? n : 0;
    }
    const direct = Date.parse(s);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const spaced = s.replace(/(\d)(am|pm)\b/gi, '$1 $2');
    if (spaced !== s) {
        const parsed = Date.parse(spaced);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return parseFilenameDate(s);
}

function activeTargetOf(h) {
    const c = safeCtx(h);
    if (!c || typeof c !== 'object') return null;
    const s = safeS(h);
    const rawS = safeRawS(h);
    if (c.groupId != null) {
        if (typeof c.groupId !== 'string' && (typeof c.groupId !== 'number' || !Number.isFinite(c.groupId))) {
            return null;
        }
        const groupId = String(c.groupId).trim();
        if (groupId) {
            if (isBadKey(groupId)) return null;
            const grp = Array.isArray(c.groups) ? c.groups.find(x => x && String(x.id) === groupId) : null;
            const rawName = (grp && typeof grp.name === 'string') ? grp.name : '';
            return { kind: 'group', id: groupId, name: cleanLabel(rawName, s, rawS, 120) };
        }
    }
    const idx = (typeof c.characterId === 'number' && Number.isInteger(c.characterId))
        ? c.characterId
        : (typeof c.characterId === 'string' && /^\d+$/.test(c.characterId.trim()) ? Number(c.characterId.trim()) : -1);
    const ch = (Array.isArray(c.characters) && idx >= 0 && idx < c.characters.length) ? c.characters[idx] : null;
    const avatar = (ch && typeof ch === 'object' && typeof ch.avatar === 'string') ? ch.avatar.trim() : '';
    if (avatar && !isBadKey(avatar)) {
        const rawName = (typeof ch.name === 'string' && ch.name.trim())
            ? ch.name
            : (typeof c.name2 === 'string' ? c.name2 : '');
        return { kind: 'character', id: avatar, name: cleanLabel(rawName, s, rawS, 120) };
    }
    return null;
}

function inheritedOf(h) {
    const ct = typeof h.activeCardTheme === 'function' ? safeCall(h.activeCardTheme) : null;
    let hasCardTheme = false;
    let cardThemePack = '';
    let cardAppSkinsCount = 0;
    if (isPlain(ct)) {
        if (isPlain(ct.appSkins)) {
            for (const k of Object.keys(ct.appSkins)) {
                if (isSafeKey1(k) && hasNonEmptyPlain(ct.appSkins[k])) cardAppSkinsCount++;
            }
        }
        for (const k of Object.keys(ct)) {
            if (!isSafeKey1(k) || CARD_THEME_META_KEYS.has(k)) continue;
            if (k === 'appSkins') {
                if (cardAppSkinsCount > 0) { hasCardTheme = true; break; }
                continue;
            }
            const v = ct[k];
            if (v === null || v === undefined || v === '') continue;
            if (isPlain(v) && !hasNonEmptyPlain(v)) continue;
            if (Array.isArray(v) && !v.length) continue;
            hasCardTheme = true;
            break;
        }
        if (typeof ct.pack === 'string' && THEME_PACK_SET.has(ct.pack.trim())) {
            cardThemePack = ct.pack.trim();
        }
    }
    const rawS = safeRawS(h);
    const cardKey = safeCall(PEA.cardKeyFromHost, h) || '';
    const cardOptInApps = {};
    if (cardKey && isSafeKey1(cardKey) && rawS && isPlain(rawS.cardOptInApps)) {
        const resolved = safeCall(PEA.resolveOptInAppsFor, h, '', { m: null, s: rawS, cardKey, withSources: true });
        if (resolved && isPlain(resolved.enabled) && isPlain(resolved.sources)) {
            for (const id of PEA.OPT_IN_APP_IDS) {
                if (resolved.sources[id] === 'card' && typeof resolved.enabled[id] === 'boolean') {
                    cardOptInApps[id] = resolved.enabled[id];
                }
            }
        }
    }
    return { hasCardTheme, cardThemePack, cardAppSkinsCount, cardOptInApps };
}

function rowGroupInfo(row) {
    if (!isPlain(row) || row.group === null || row.group === undefined || row.group === '') {
        return { valid: true, id: '' };
    }
    if (typeof row.group === 'string') return { valid: true, id: row.group.trim() };
    if (typeof row.group === 'number' && Number.isFinite(row.group)) return { valid: true, id: String(row.group) };
    return { valid: false, id: '' };
}

function rowMatchesTarget(row, target) {
    if (!isPlain(row) || !target) return false;
    const rg = rowGroupInfo(row);
    if (!rg.valid) return false;
    const ra = typeof row.avatar === 'string' ? row.avatar.trim() : '';
    if (target.kind === 'group') return rg.id === target.id;
    return !rg.id && ra === target.id;
}

function isCrossCardInRegistry(h, file, target) {
    const reg = h && h.state && h.state.media && h.state.media.store && h.state.media.store.registry;
    if (!isPlain(reg)) return false;
    const fKey = AM.chatFileKey(file);
    let sawOther = false;
    for (const id of Object.keys(reg)) {
        if (!isSafeKey1(id) || !hasOwn(reg, id)) continue;
        const row = reg[id];
        if (!isPlain(row)) continue;
        const files = [];
        if (typeof row.file === 'string' && row.file) files.push(row.file);
        if (Array.isArray(row.files)) {
            for (const f of row.files) if (typeof f === 'string' && f) files.push(f);
        }
        const hit = files.some(f => f === file || AM.chatFileKey(f) === fKey);
        if (!hit) continue;
        if (target && rowMatchesTarget(row, target)) return false;
        const rg = rowGroupInfo(row);
        const ra = typeof row.avatar === 'string' ? row.avatar.trim() : '';
        if (!rg.valid || rg.id || ra) sawOther = true;
    }
    return sawOther;
}

function pendingCastIdsOf(data) {
    const out = new Set();
    if (!isPlain(data) || !isPlain(data.cast)) return out;
    for (const id of Object.keys(data.cast)) {
        if (!isSafeKey1(id)) continue;
        const c = data.cast[id];
        if (isPlain(c) && c.pending === true) out.add(id);
    }
    return out;
}

function normalizeNonPendingPhoneOptIn(data, pendingIds) {
    if (!isPlain(data) || !isPlain(data.phoneOptInApps)) return {};
    const filtered = {};
    for (const k of Object.keys(data.phoneOptInApps)) {
        if (!isSafeKey1(k) || pendingIds.has(k)) continue;
        filtered[k] = data.phoneOptInApps[k];
    }
    const norm = PEA.normalizePhoneOptInMap(filtered);
    if (!pendingIds.size) return norm;
    const activeOwners = new Set();
    if (isPlain(data.cast)) {
        for (const id of Object.keys(data.cast)) {
            if (!isSafeKey1(id) || pendingIds.has(id) || !isPlain(data.cast[id])) continue;
            const oid = safeOwnerId(id);
            if (oid) activeOwners.add(oid);
        }
    }
    const pendingOwners = new Set();
    for (const pid of pendingIds) {
        const oid = safeOwnerId(pid);
        if (oid && !activeOwners.has(oid)) pendingOwners.add(oid);
    }
    for (const oid of pendingOwners) {
        if (hasOwn(norm, oid)) delete norm[oid];
    }
    return norm;
}

function isCustomAppProfile(id, p) {
    return id.startsWith('x-') || p.source === 'custom' || !!(p.kit || p.html || p.css || p.js);
}

function summarizeSiblingData(data, { defaults, settings, rawSettings, stripSettingsSecrets, appsUnavailable = false }) {
    const san = sanitizeSettingsOverride(data.settingsOverride, {
        defaults, settings, rawSettings, stripSettingsSecrets, trustPermissions: false,
    });
    const pendingIds = pendingCastIdsOf(data);

    const phoneTheme = hasNonEmptyPlain(data.phoneTheme) ? 1 : 0;
    let phoneThemes = 0;
    if (isPlain(data.phoneThemes)) {
        for (const k of Object.keys(data.phoneThemes)) {
            if (isSafeKey1(k) && !pendingIds.has(k) && hasNonEmptyPlain(data.phoneThemes[k])) phoneThemes++;
        }
    }
    let appSkins = 0;
    if (isPlain(data.appSkins)) {
        for (const k of Object.keys(data.appSkins)) {
            if (isSafeKey1(k) && hasNonEmptyPlain(data.appSkins[k])) appSkins++;
        }
    }
    let homeLayouts = hasNonEmptyObjOrArr(data.homeLayout) ? 1 : 0;
    if (isPlain(data.homeLayouts)) {
        for (const k of Object.keys(data.homeLayouts)) {
            if (isSafeKey1(k) && !pendingIds.has(k) && hasNonEmptyObjOrArr(data.homeLayouts[k])) homeLayouts++;
        }
    }
    let deviceState = 0;
    if (isPlain(data.deviceState)) {
        for (const k of Object.keys(data.deviceState)) {
            if (isSafeKey1(k) && !pendingIds.has(k) && hasNonEmptyPlain(data.deviceState[k])) deviceState++;
        }
    }
    const worldDesign = hasNonEmptyPlain(data.worldDesign) ? 1 : 0;
    const themeTotal = phoneTheme + phoneThemes + appSkins + homeLayouts + deviceState + worldDesign;

    const optInApps = isPlain(data.optInApps) ? Object.keys(PEA.normalizeOptInMap(data.optInApps)).length : 0;
    let phoneOptInApps = 0;
    if (isPlain(data.phoneOptInApps)) {
        const normPo = normalizeNonPendingPhoneOptIn(data, pendingIds);
        for (const k of Object.keys(normPo)) {
            if (isSafeKey1(k) && hasNonEmptyPlain(normPo[k])) phoneOptInApps++;
        }
    }
    const optInTotal = optInApps + phoneOptInApps;

    const worldSheet = countWorldSheetSections(data.worldSheet);
    let hotlines = 0;
    let hiddenHotlines = 0;
    if (Array.isArray(data.hotlines)) {
        for (const hl of data.hotlines) {
            if (!isPlain(hl)) continue;
            hotlines++;
            if (hl.hideFromMe === true || hl.hidden === true || hl.secret === true) hiddenHotlines++;
        }
    }
    const weatherCustom = (isPlain(data.weather) && Array.isArray(data.weather.customConditions))
        ? data.weather.customConditions.filter(x => isPlain(x) || (typeof x === 'string' && x.trim())).length
        : 0;
    const hasWeatherLocation = isPlain(data.weather) && typeof data.weather.location === 'string' && data.weather.location.trim().length > 0;
    const worldExtra = (hasNonEmptyPlain(data.world) ? 1 : 0)
        + (Array.isArray(data.forumBoards) ? data.forumBoards.filter(isPlain).length : 0)
        + (hasWeatherLocation ? 1 : 0);
    const worldTotal = worldSheet + hotlines + weatherCustom + worldExtra;

    let visibleCast = 0;
    let hiddenCast = 0;
    let narrativeVoices = 0;
    if (isPlain(data.cast)) {
        for (const id of Object.keys(data.cast)) {
            if (!isSafeKey1(id) || pendingIds.has(id)) continue;
            const c = data.cast[id];
            if (!isPlain(c)) continue;
            const isHidden = c.hideFromMe === true || (isPlain(c.mystery) && c.mystery.hideFromMe === true);
            if (isHidden) {
                hiddenCast++;
            } else {
                visibleCast++;
                if (countNarrativeFilled(c).filled > 0) narrativeVoices++;
            }
        }
    }
    const cast = visibleCast + hiddenCast;
    const groupsCount = Array.isArray(data.groups) ? data.groups.filter(isPlain).length : 0;
    const networksCount = Array.isArray(data.networks) ? data.networks.filter(isPlain).length : 0;

    let appProfiles = 0;
    const profileIds = new Set();
    const customIds = new Set();
    if (isPlain(data.appProfiles)) {
        for (const id of Object.keys(data.appProfiles)) {
            if (!isSafeKey1(id) || !isPlain(data.appProfiles[id])) continue;
            appProfiles++;
            profileIds.add(id);
            if (isCustomAppProfile(id, data.appProfiles[id])) customIds.add(id);
        }
    }
    let phoneOnlyApps = 0;
    let anonIdx = 0;
    if (isPlain(data.phones)) {
        for (const cid of Object.keys(data.phones)) {
            if (!isSafeKey1(cid) || pendingIds.has(cid) || !isPlain(data.phones[cid])) continue;
            const list = Array.isArray(data.phones[cid].apps) ? data.phones[cid].apps : [];
            for (const a of list) {
                if (!isPlain(a)) continue;
                const rawId = typeof a.id === 'string' ? a.id.trim() : '';
                const key = rawId ? (rawId.startsWith('x-') ? rawId : `x-${rawId}`) : `#anon-${anonIdx++}`;
                const sl = rawId ? slugId(rawId) : '';
                const slKey = sl ? `x-${sl}` : '';
                const matchedProfile = profileIds.has(key) || (slKey && profileIds.has(slKey));
                const matchedCustom = (rawId && customIds.has(rawId)) || customIds.has(key) || (slKey && customIds.has(slKey));
                if (!matchedProfile && !matchedCustom) phoneOnlyApps++;
                if (!matchedCustom) customIds.add(key);
            }
        }
    }
    const cadenceCount = Array.isArray(data.appCadence) ? data.appCadence.filter(isPlain).length : 0;
    const flagsCount = isPlain(data.appFlags) ? Object.keys(data.appFlags).filter(isSafeKey1).length : 0;
    const apps = customIds.size;
    const appsTotal = appProfiles + phoneOnlyApps + cadenceCount + flagsCount;

    const rules = Array.isArray(data.rules) ? data.rules.filter(isPlain).length : 0;
    let events = 0;
    let hiddenEvents = 0;
    if (Array.isArray(data.events)) {
        for (const ev of data.events) {
            if (!isPlain(ev)) continue;
            events++;
            if (ev.hideFromMe === true || ev.hidden === true || (isPlain(ev.alert) && ev.alert.hideFromMe === true)) {
                hiddenEvents++;
            }
        }
    }
    const rulesTotal = rules + events;

    const counts = {
        settingsOverrides: san.count,
        settingsGroups: san.groups.length,
        phoneTheme,
        phoneThemes,
        appSkins,
        homeLayouts,
        deviceState,
        worldDesign,
        themeTotal,
        optInApps,
        phoneOptInApps,
        optInTotal,
        worldSheet,
        hotlines,
        hiddenHotlines,
        weatherCustom,
        worldTotal,
        cast,
        visibleCast,
        hiddenCast,
        narrativeVoices,
        apps,
        appProfiles,
        appsTotal,
        rules,
        events,
        hiddenEvents,
        rulesTotal,
    };
    const available = {
        settings: counts.settingsOverrides > 0,
        themes: counts.themeTotal > 0,
        optInApps: counts.optInTotal > 0,
        world: counts.worldTotal > 0,
        cast: counts.cast > 0 || groupsCount > 0 || networksCount > 0,
        apps: !appsUnavailable && counts.appsTotal > 0,
        rules: counts.rulesTotal > 0,
    };
    const hasData = CARRY_OVER_SECTION_KEYS.some(k => available[k]);
    return { counts, available, hasData, groupsCount, networksCount };
}

function extractRefFile(ref) {
    if (typeof ref === 'string') return ref;
    if (isPlain(ref) && typeof ref.file === 'string') return ref.file;
    return '';
}

async function loadSiblingMemory(h, ref, { signal, epoch, startMem }) {
    const file = extractRefFile(ref);
    if (!isSafeChatFileRef(file)) return { ok: false, error: 'Invalid chat file reference.' };
    if (isCurrentChatFile(h, file)) return { ok: false, error: 'Cannot inspect the current chat.' };

    const chatSig = h && h.state && h.state.chatAbort ? h.state.chatAbort.signal : undefined;
    const { signal: effSignal, cleanup: sigCleanup } = combineSignals(signal, chatSig);
    const isAborted = () => !!(signal && signal.aborted)
        || !!(effSignal && effSignal.aborted)
        || (h && h.state && h.state.chatEpoch !== epoch)
        || (startMem !== undefined && safeMem(h) !== startMem);
    const abortedRes = () => ({ ok: false, status: 0, aborted: true, error: 'Aborted' });
    try {
        if (isAborted()) return abortedRes();

        const files = AM.chatFiles(file);
        let sourceFile = files.memory;
        let res = await readJsonDetailed(files.memory, { maxBytes: MAX_SIBLING_FILE_BYTES, signal: effSignal });
        if (isAborted() || (res && res.aborted)) return abortedRes();
        if (!res.ok && res.status === 404) {
            sourceFile = files.legacyMemory;
            res = await readJsonDetailed(files.legacyMemory, { maxBytes: MAX_SIBLING_FILE_BYTES, signal: effSignal });
            if (isAborted() || (res && res.aborted)) return abortedRes();
        }
        if (!res.ok) {
            const error = res.tooLarge
                ? 'Sibling chat file exceeds the 8 MB limit.'
                : (res.corrupt
                    ? 'Sibling chat file is corrupt or unreadable.'
                    : (res.status === 404 ? 'Sibling chat file not found.' : 'Could not read sibling chat file.'));
            return {
                ok: false,
                status: res.status || 0,
                missing: res.status === 404,
                corrupt: !!res.corrupt,
                tooLarge: !!res.tooLarge,
                error,
            };
        }
        if (!isPlain(res.data)) {
            return { ok: false, status: res.status || 200, corrupt: true, error: 'Sibling chat file is corrupt or unreadable.' };
        }
        const data = AM.sanitizeJsonObject(cloneStripBadKeys(res.data));
        if (!isPlain(data)) {
            return { ok: false, status: res.status || 200, corrupt: true, error: 'Sibling chat file is corrupt or unreadable.' };
        }
        let bytes = (typeof res.bytes === 'number' && Number.isFinite(res.bytes) && res.bytes >= 0) ? res.bytes : 0;
        let appsUnavailable = false;
        const warnings = [];

        if (data.appsSplit === 1) {
            const remaining = MAX_SIBLING_FILE_BYTES - bytes;
            if (remaining <= 0) {
                appsUnavailable = true;
                warnings.push('Companion apps file exceeds the combined 8 MB limit; custom app code is unavailable.');
            } else {
                const aRes = await readJsonDetailed(files.apps, { maxBytes: remaining, signal: effSignal });
                if (isAborted() || (aRes && aRes.aborted)) return abortedRes();
                if (!aRes.ok) {
                    appsUnavailable = true;
                    if (aRes.tooLarge) warnings.push('Companion apps file exceeds the combined 8 MB limit; custom app code is unavailable.');
                    else if (aRes.corrupt) warnings.push('Companion apps file is corrupt; custom app code is unavailable.');
                    else if (aRes.status === 404) warnings.push('Companion apps file is missing; custom app code is unavailable.');
                    else warnings.push('Companion apps file could not be read; custom app code is unavailable.');
                } else {
                    const appsCopy = isPlain(aRes.data) ? AM.sanitizeJsonObject(cloneStripBadKeys(aRes.data)) : null;
                    if (!AM.isValidAppsDoc(appsCopy)) {
                        appsUnavailable = true;
                        warnings.push('Companion apps file has an invalid schema; custom app code is unavailable.');
                    } else {
                        AM.mergeMemoryApps(data, appsCopy);
                        bytes += (typeof aRes.bytes === 'number' && Number.isFinite(aRes.bytes) && aRes.bytes >= 0) ? aRes.bytes : 0;
                    }
                }
            }
        }
        return { ok: true, file, sourceFile, data, bytes, appsUnavailable, warnings };
    } finally {
        sigCleanup();
    }
}

function safeSiblingLabel(h, file, curMem, srcMem, s, rawS) {
    if (typeof file !== 'string' || file.length > MAX_RAW_STRING_LEN) return '';
    const full = dualScrub(stripHiddenBlocks(file, { preserveNewlines: false }), s, rawS)
        .replace(CTRL_G_RE, ' ').replace(/\s+/g, ' ').trim();
    if (!full) return '';
    const capped = sliceCodePoints(full, 120).trim();
    if (typeof h.containsHiddenSpoiler === 'function') {
        const check = txt => !!(
            (isPlain(curMem) && h.containsHiddenSpoiler(curMem, txt, { includeSecretNames: true }))
            || (isPlain(srcMem) && h.containsHiddenSpoiler(srcMem, txt, { includeSecretNames: true }))
        );
        try {
            if (check(full) || (capped !== full && check(capped))) return '(Hidden-title chat)';
        } catch (_e) {
            return '(Hidden-title chat)';
        }
    }
    return capped;
}

async function inspectSiblingChatInternal(h, ref, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const file = extractRefFile(ref);
    if (!isSafeChatFileRef(file)) return { result: { ok: false, error: 'Invalid chat file reference.' }, realAt: 0, fileAt: 0 };
    if (isCurrentChatFile(h, file)) return { result: { ok: false, error: 'Cannot inspect the current chat.' }, realAt: 0, fileAt: 0 };
    const allowCrossCard = o.allowCrossCard === true;
    const crossErr = { ok: false, crossCard: true, error: 'Selected chat belongs to a different character card or group.' };
    if (!allowCrossCard && isCrossCardInRegistry(h, file, activeTargetOf(h))) {
        return { result: crossErr, realAt: 0, fileAt: 0 };
    }
    const epoch = h.state.chatEpoch;
    const startMem = safeMem(h);
    const loaded = await loadSiblingMemory(h, file, { signal: o.signal, epoch, startMem });
    if (!loaded.ok) return { result: loaded, realAt: 0, fileAt: 0 };
    if (!allowCrossCard && isCrossCardInRegistry(h, file, activeTargetOf(h))) {
        return { result: crossErr, realAt: 0, fileAt: 0 };
    }
    const s = safeS(h);
    const rawS = safeRawS(h);
    const { counts, available, hasData } = summarizeSiblingData(loaded.data, {
        defaults: h.defaults,
        settings: s,
        rawSettings: rawS,
        stripSettingsSecrets: h.stripSettingsSecrets,
        appsUnavailable: loaded.appsUnavailable,
    });
    const realAt = parseTimestamp(loaded.data.updated) || parseTimestamp(loaded.data.created);
    const fileAt = parseFilenameDate(loaded.file);
    return {
        realAt,
        fileAt,
        result: {
            ok: true,
            file: loaded.file,
            label: safeSiblingLabel(h, loaded.file, startMem, loaded.data, s, rawS),
            at: realAt || fileAt,
            sourceFile: loaded.sourceFile,
            bytes: loaded.bytes,
            hasData,
            appsUnavailable: loaded.appsUnavailable,
            counts,
            available,
            warnings: loaded.warnings,
        },
    };
}

async function inspectSiblingChatWith(h, ref, opts = {}) {
    const { result } = await inspectSiblingChatInternal(h, ref, opts);
    return result;
}

function buildJsonPostHeaders(c) {
    const raw = (c && typeof c.getRequestHeaders === 'function') ? c.getRequestHeaders() : null;
    const headers = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        for (const k of Object.keys(raw)) {
            if (isSafeKey1(k)) headers[k] = raw[k];
        }
    }
    const hasCt = Object.keys(headers).some(k => k.toLowerCase() === 'content-type');
    if (!hasCt) headers['Content-Type'] = 'application/json';
    return headers;
}

async function listSiblingChatsWith(h, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const includeEmpty = o.includeEmpty === true;
    const rawLimit = (typeof o.limit === 'number' && Number.isFinite(o.limit))
        ? Math.floor(o.limit)
        : MAX_SIBLING_CANDIDATES;
    const limit = Math.max(0, Math.min(MAX_SIBLING_CANDIDATES, rawLimit));
    const epoch = h.state.chatEpoch;
    const startMem = safeMem(h);
    const chatSig = h && h.state && h.state.chatAbort ? h.state.chatAbort.signal : undefined;
    const { signal: effSignal, cleanup: sigCleanup } = combineSignals(o.signal, chatSig);
    const isAborted = () => !!(o.signal && o.signal.aborted)
        || !!(effSignal && effSignal.aborted)
        || h.state.chatEpoch !== epoch
        || safeMem(h) !== startMem;

    try {
        const target = activeTargetOf(h);
        const inherited = inheritedOf(h);
        const kind = target ? target.kind : '';
        const abortOut = (warnings = [], skipped = 0, corruptCount = 0, tooLargeCount = 0) => ({
            ok: false, aborted: true, error: 'Aborted', kind, target, inherited,
            chats: [], skipped, corruptCount, tooLargeCount, warnings,
        });
        if (isAborted()) return abortOut();
        if (!target || limit === 0) {
            return { ok: true, kind, target, inherited, chats: [], skipped: 0, corruptCount: 0, tooLargeCount: 0, warnings: [] };
        }

        const cur = currentChatIdSet(h);
        const currentStoreId = (h.state && h.state.store && typeof h.state.store.chatId === 'string') ? h.state.store.chatId : '';
        const byKey = new Map();
        const sameStoreFiles = [];
        const otherStoreExtras = [];
        const warnings = [];
        const addCandidate = (file, at = 0) => {
            if (!isSafeChatFileRef(file) || isCurrentChatFile(h, file, cur)) return;
            const key = AM.chatFileKey(file);
            const ts = parseTimestamp(at);
            const fileAt = parseFilenameDate(file);
            const prev = byKey.get(key);
            if (prev) {
                if (ts > prev.at) prev.at = ts;
                if (!prev.fileAt && fileAt) prev.fileAt = fileAt;
            } else {
                byKey.set(key, { file, key, at: ts, fileAt });
            }
        };

        // 1. Local media-store registry
        const reg = h.state && h.state.media && h.state.media.store && h.state.media.store.registry;
        if (isPlain(reg)) {
            for (const id of Object.keys(reg)) {
                if (!isSafeKey1(id) || !hasOwn(reg, id)) continue;
                const row = reg[id];
                if (!rowMatchesTarget(row, target)) continue;
                const primary = (typeof row.file === 'string' && row.file) ? row.file : '';
                const rowFiles = [];
                if (primary) rowFiles.push(primary);
                if (Array.isArray(row.files)) {
                    for (const f of row.files) if (typeof f === 'string' && f) rowFiles.push(f);
                }
                const rowAt = parseTimestamp(row.at);
                if (currentStoreId && id === currentStoreId) {
                    for (const f of rowFiles) {
                        if (isSafeChatFileRef(f) && !isCurrentChatFile(h, f, cur)) {
                            // Do not copy the active chat's freshly updated row.at onto older branches.
                            sameStoreFiles.push(f);
                        }
                    }
                } else {
                    if (primary) addCandidate(primary, rowAt);
                    for (const f of rowFiles) {
                        if (primary && f === primary) continue;
                        if (primary) otherStoreExtras.push({ primary, file: f });
                        else addCandidate(f, rowAt);
                    }
                }
            }
        }

        // 2. Fail-soft SillyTavern chat-list lookup
        const c = safeCtx(h);
        const listWarn = 'Could not fetch the full chat list from SillyTavern; showing known chats only.';
        let stKnown = null;
        if (target.kind === 'group') {
            const grp = (c && Array.isArray(c.groups)) ? c.groups.find(x => x && String(x.id) === target.id) : null;
            if (grp && Array.isArray(grp.chats)) {
                stKnown = new Set();
                for (const entry of grp.chats) {
                    const rawName = typeof entry === 'string' ? entry : (isPlain(entry) ? entry.file_name : '');
                    const file = normalizeStChatFile(rawName);
                    if (!file) continue;
                    stKnown.add(file);
                    addCandidate(file, isPlain(entry) ? entry.last_mes : 0);
                }
            }
        } else if (!isSafeChatFileRef(target.id)) {
            warnings.push(listWarn);
        } else if (typeof fetch === 'function') {
            const timeoutCtrl = new AbortController();
            let timedOut = false;
            const timeoutId = setTimer(() => { timedOut = true; timeoutCtrl.abort(); }, CHAT_LIST_TIMEOUT_MS);
            const { signal: reqSig, cleanup: reqCleanup } = combineSignals(effSignal, timeoutCtrl.signal);
            try {
                const headers = buildJsonPostHeaders(c);
                const init = { method: 'POST', headers, body: JSON.stringify({ avatar_url: target.id }) };
                if (reqSig !== undefined) init.signal = reqSig;
                const r = await fetch('/api/characters/chats', init);
                if (isAborted()) return abortOut(warnings);
                if (timedOut) {
                    warnings.push(listWarn);
                } else if (r && r.ok) {
                    const parsed = await readBoundedJsonResponse(r, { maxBytes: MAX_CHAT_LIST_BYTES, signal: reqSig });
                    if (isAborted()) return abortOut(warnings);
                    const j = parsed.ok ? parsed.data : null;
                    const isArr = Array.isArray(j);
                    const isObj = !isArr && isPlain(j) && !(hasOwn(j, 'error') && j.error);
                    if (parsed.ok && (isArr || isObj)) {
                        const list = isArr ? j : Object.values(j);
                        stKnown = new Set();
                        for (const item of list) {
                            const rawName = (isArr && typeof item === 'string')
                                ? item
                                : (isPlain(item) ? item.file_name : '');
                            const file = normalizeStChatFile(rawName);
                            if (!file) continue;
                            stKnown.add(file);
                            const lastMes = isPlain(item) ? item.last_mes : 0;
                            addCandidate(file, lastMes);
                        }
                    } else {
                        warnings.push(listWarn);
                    }
                } else {
                    warnings.push(listWarn);
                }
            } catch (e) {
                if (isAborted()) return abortOut(warnings);
                if (!timedOut && isAbortErr(e, effSignal)) return abortOut(warnings);
                warnings.push(listWarn);
            } finally {
                clearTimeout(timeoutId);
                reqCleanup();
            }
        }

        // Include distinct non-current files sharing a storeId (branches), skipping stale
        // renamed filenames when ST's chat list confirms the primary/current chat without them.
        if (sameStoreFiles.length) {
            const stHasCurrent = !!(stKnown && [...cur.ids].some(id => stKnown.has(id)));
            for (const f of sameStoreFiles) {
                if (stHasCurrent && !stKnown.has(f)) continue;
                addCandidate(f, 0);
            }
        }
        if (otherStoreExtras.length) {
            for (const ex of otherStoreExtras) {
                if (stKnown && stKnown.has(ex.primary) && !stKnown.has(ex.file)) continue;
                addCandidate(ex.file, 0);
            }
        }

        const sortAt = cand => cand.at || cand.fileAt;
        const sorted = [...byKey.values()].sort((a, b) => (sortAt(b) - sortAt(a)) || cmpStr(a.file, b.file));
        const chosen = sorted.slice(0, limit);
        if (sorted.length > limit) {
            warnings.push(`Showing the ${limit} most recent of ${sorted.length} sibling chats.`);
        }
        const results = await pool(
            chosen,
            SIBLING_PROBE_CONCURRENCY,
            cand => inspectSiblingChatInternal(h, cand.file, { signal: effSignal }),
            { shouldAbort: isAborted, captureErrors: true },
        );
        if (isAborted()) return abortOut(warnings);

        const chats = [];
        let skipped = 0;
        let corruptCount = 0;
        let tooLargeCount = 0;
        for (let i = 0; i < chosen.length; i++) {
            const cand = chosen[i];
            const item = results[i];
            const res = (item && isPlain(item) && hasOwn(item, 'result')) ? item.result : item;
            if (!res || !res.ok) {
                if (res && res.aborted && isAborted()) return abortOut(warnings, skipped, corruptCount, tooLargeCount);
                skipped++;
                if (res && res.corrupt) corruptCount++;
                if (res && res.tooLarge) tooLargeCount++;
                continue;
            }
            const realAt = (item && typeof item.realAt === 'number') ? item.realAt : 0;
            const fileAt = (item && typeof item.fileAt === 'number') ? item.fileAt : 0;
            const mergedAt = Math.max(realAt, cand.at || 0) || fileAt || cand.fileAt || 0;
            if (res.hasData || includeEmpty) {
                chats.push(mergedAt === res.at ? res : Object.assign({}, res, { at: mergedAt }));
            } else {
                skipped++;
            }
        }
        if (corruptCount > 0) {
            warnings.push(`Skipped ${corruptCount} unreadable sibling chat file${corruptCount === 1 ? '' : 's'}.`);
        }
        if (tooLargeCount > 0) {
            warnings.push(`Skipped ${tooLargeCount} sibling chat file${tooLargeCount === 1 ? '' : 's'} exceeding the 8 MB limit.`);
        }
        chats.sort((a, b) => (b.at - a.at) || cmpStr(a.file, b.file));
        return {
            ok: true,
            kind: target.kind,
            target,
            inherited,
            chats,
            skipped,
            corruptCount,
            tooLargeCount,
            warnings,
        };
    } finally {
        sigCleanup();
    }
}

/* ------------------------------------------------------------------ 5. Sibling Carry-Over */

function parseSelectedSections(raw) {
    const sel = Object.create(null);
    for (const k of CARRY_OVER_SECTION_KEYS) sel[k] = false;
    const unknown = [];
    if (raw === undefined) {
        for (const s of CARRY_OVER_SECTIONS) sel[s.key] = s.defaultOn;
        return { ok: true, sel, keys: CARRY_OVER_SECTION_KEYS.filter(k => sel[k]), unknown };
    }
    if (Array.isArray(raw)) {
        for (const k of raw) {
            if (typeof k === 'string' && CARRY_SECTION_SET.has(k)) sel[k] = true;
            else unknown.push(k);
        }
    } else if (isPlain(raw)) {
        for (const k of Object.keys(raw)) {
            if (!CARRY_SECTION_SET.has(k)) {
                if (raw[k] !== false && raw[k] !== undefined) unknown.push(k);
                continue;
            }
            if (raw[k] === true) sel[k] = true;
        }
    } else {
        return { ok: false, sel, keys: [], unknown };
    }
    const keys = CARRY_OVER_SECTION_KEYS.filter(k => sel[k]);
    return { ok: keys.length > 0, sel, keys, unknown };
}

function isAppOwnedAutomation(item) {
    if (!isPlain(item)) return false;
    if (typeof item.source === 'string') {
        const src = item.source.trim();
        if (src === 'app' || src.startsWith('app:')) return true;
    }
    if (appSourceIdOf(item)) return true;
    if (isPlain(item.source)) {
        const kind = typeof item.source.kind === 'string' ? item.source.kind.trim() : '';
        if (kind === 'schedule' || kind === 'app') return true;
        if (item.source.id && typeof item.id === 'string' && item.id.trim().startsWith('app-')) return true;
    }
    return false;
}

function freshRuleState() {
    return { runs: 0, lastTurn: null, day: null, today: 0, delayedUntil: null };
}

function freshEventState() {
    return {
        bonus: 0, lastTurn: null, lastAt: null, lastStoryMin: null, lastStoryDay: null,
        nextDue: null, armedTurn: null, delayedUntil: null, level: 0,
    };
}

function stripTriggerRuntime(list) {
    if (!Array.isArray(list)) return;
    for (const tr of list) {
        if (!isPlain(tr)) continue;
        for (const k of TRIGGER_RUNTIME_KEYS) delete tr[k];
    }
}

function stripAllTriggerRuntime(item) {
    if (!isPlain(item)) return;
    stripTriggerRuntime(item.triggers);
    if (isPlain(item.when)) stripTriggerRuntime(item.when.triggers);
    if (isPlain(item.conditions)) stripTriggerRuntime(item.conditions.triggers);
}

function prepRuleForCarry(raw, s, rawS) {
    if (!isPlain(raw)) return null;
    const wasAppOwned = isAppOwnedAutomation(raw);
    const cp = cloneAndScrubStrings(raw, s, rawS);
    if (!isPlain(cp)) return null;
    for (const k of RULE_RUNTIME_KEYS) delete cp[k];
    if (hasOwn(cp, 'id')) {
        const id = typeof cp.id === 'string' ? cp.id.trim().slice(0, 96) : '';
        if (isSafeKey1(id)) cp.id = id; else delete cp.id;
    }
    if (wasAppOwned && !isAppOwnedAutomation(cp)) cp.source = 'app';
    stripAllTriggerRuntime(cp);
    cp.lastTurn = null;
    cp.fired = false;
    cp.state = freshRuleState();
    return cp;
}

function prepEventForCarry(raw, s, rawS) {
    if (!isPlain(raw)) return null;
    const wasAppOwned = isAppOwnedAutomation(raw);
    const cp = cloneAndScrubStrings(raw, s, rawS);
    if (!isPlain(cp)) return null;
    for (const k of EVENT_RUNTIME_KEYS) delete cp[k];
    if (hasOwn(cp, 'id')) {
        const id = typeof cp.id === 'string' ? cp.id.trim().slice(0, 96) : '';
        if (isSafeKey1(id)) cp.id = id; else delete cp.id;
    }
    if (wasAppOwned && !isAppOwnedAutomation(cp)) cp.source = 'app';
    stripAllTriggerRuntime(cp);
    cp.runs = 0;
    cp.state = freshEventState();
    return cp;
}

function prepCadenceForCarry(raw, s, rawS) {
    if (!isPlain(raw)) return null;
    const wasAppOwned = isAppOwnedAutomation(raw);
    const wasSub = isSubscriptionCadence(raw);
    const cp = cloneAndScrubStrings(raw, s, rawS);
    if (!isPlain(cp)) return null;
    for (const k of EVENT_RUNTIME_KEYS) delete cp[k];
    if (hasOwn(cp, 'id')) {
        const id = typeof cp.id === 'string' ? cp.id.trim().slice(0, 96) : '';
        if (isSafeKey1(id)) cp.id = id; else delete cp.id;
    }
    if (wasAppOwned && !isAppOwnedAutomation(cp)) cp.source = 'app';
    if (wasSub && !isSubscriptionCadence(cp)) cp.isSubscription = true;
    stripAllTriggerRuntime(cp);
    cp.last = null;
    cp.lastDay = null;
    cp.runs = 0;
    if (hasOwn(cp, 'state')) cp.state = freshRuleState();
    return cp;
}

function finalizeRule(raw, s, rawS) {
    const pre = prepRuleForCarry(raw, s, rawS);
    if (!pre) return null;
    const nr = newRule(pre);
    for (const k of RULE_RUNTIME_KEYS) delete nr[k];
    stripAllTriggerRuntime(nr);
    nr.lastTurn = null;
    nr.fired = false;
    nr.state = freshRuleState();
    return nr;
}

function finalizeEvent(raw, s, rawS) {
    const pre = prepEventForCarry(raw, s, rawS);
    if (!pre) return null;
    const ne = newEvent(pre);
    for (const k of EVENT_RUNTIME_KEYS) delete ne[k];
    stripAllTriggerRuntime(ne);
    ne.runs = 0;
    ne.state = freshEventState();
    return ne;
}

function mergeAutomations(existing, incoming, { mode, overwrite, trustPermissions, isCadence = false }) {
    let disabledAppOwned = 0;
    let carriedDisabled = 0;
    const prepare = item => {
        const wasDisabled = item.enabled === false;
        const isSub = isCadence && isSubscriptionCadence(item);
        const untrustedOwned = !trustPermissions && (isAppOwnedAutomation(item) || isSub);
        if (untrustedOwned) {
            if (item.enabled !== false || (isSub && item.paused !== true)) {
                item.enabled = false;
                if (isSub) item.paused = true;
                disabledAppOwned++;
            } else if (wasDisabled) {
                carriedDisabled++;
            }
        } else if (wasDisabled) {
            carriedDisabled++;
        }
        return item;
    };
    if (mode === 'replace') {
        return { list: incoming.map(prepare), disabledAppOwned, carriedDisabled };
    }
    const out = Array.isArray(existing) ? existing.map(x => cloneStripBadKeys(x)).filter(x => x !== undefined) : [];
    const idxById = new Map();
    for (let i = 0; i < out.length; i++) {
        const it = out[i];
        const id = (isPlain(it) && typeof it.id === 'string') ? it.id.trim() : '';
        if (id && !idxById.has(id)) idxById.set(id, i);
    }
    for (const item of incoming) {
        const id = (isPlain(item) && typeof item.id === 'string') ? item.id.trim() : '';
        if (id && idxById.has(id)) {
            if (!overwrite) continue;
            out[idxById.get(id)] = prepare(item);
        } else {
            if (id) idxById.set(id, out.length);
            out.push(prepare(item));
        }
    }
    return { list: out, disabledAppOwned, carriedDisabled };
}

function preserveExistingMapEntries(stagedMap, origMap, overwrite, srcMap = null, srcIdByTarget = null, remappedSrcIds = null) {
    const out = isPlain(stagedMap) ? Object.assign({}, stagedMap) : {};
    if (!isPlain(origMap)) return out;
    for (const k of Object.keys(origMap)) {
        if (!isSafeKey1(k)) continue;
        const mapped = srcIdByTarget && srcIdByTarget.has(k) ? srcIdByTarget.get(k) : '';
        const srcKey = mapped || ((remappedSrcIds && remappedSrcIds.has(k)) ? '' : k);
        const srcHas = !!(srcKey && isPlain(srcMap) && hasOwn(srcMap, srcKey));
        if (!overwrite || !srcHas) out[k] = cloneStripBadKeys(origMap[k]);
    }
    return out;
}

function pickWeatherConfig(w) {
    if (!isPlain(w)) return null;
    const out = {};
    for (const k of WEATHER_CONFIG_KEYS) {
        if (hasOwn(w, k) && w[k] !== undefined) out[k] = cloneStripBadKeys(w[k]);
    }
    return Object.keys(out).length ? out : null;
}

function buildNextWeather(origWeather, stagedWeather, mode) {
    const hasOrig = isPlain(origWeather);
    const next = hasOrig ? (cloneStripBadKeys(origWeather) || {}) : {};
    const cfg = pickWeatherConfig(stagedWeather);
    if (mode === 'replace') {
        for (const k of WEATHER_CONFIG_KEYS) delete next[k];
        if (cfg) Object.assign(next, cfg);
    } else if (cfg) {
        for (const k of WEATHER_CONFIG_KEYS) {
            if (hasOwn(cfg, k)) next[k] = cfg[k];
        }
    }
    if (!hasOrig && !Object.keys(next).length) return undefined;
    return next;
}

function buildNextPhones(origPhones, stagedPhones, mode) {
    const orig = isPlain(origPhones) ? origPhones : {};
    const st = isPlain(stagedPhones) ? stagedPhones : {};
    const out = {};
    for (const cid of Object.keys(orig)) {
        if (!isSafeKey1(cid)) continue;
        const ph = orig[cid];
        if (!isPlain(ph)) { out[cid] = cloneStripBadKeys(ph); continue; }
        const copy = Object.assign({}, ph);
        const stApps = (hasOwn(st, cid) && isPlain(st[cid]) && Array.isArray(st[cid].apps)) ? st[cid].apps : null;
        if (mode === 'replace') {
            const nextApps = stApps || [];
            if (Array.isArray(ph.apps) || nextApps.length > 0) copy.apps = nextApps;
        } else if (stApps && (Array.isArray(ph.apps) || stApps.length > 0)) {
            copy.apps = stApps;
        }
        out[cid] = copy;
    }
    for (const cid of Object.keys(st)) {
        if (!isSafeKey1(cid) || hasOwn(out, cid)) continue;
        const apps = (isPlain(st[cid]) && Array.isArray(st[cid].apps)) ? st[cid].apps : [];
        if (apps.length) out[cid] = { apps, feeds: {}, appState: {} };
    }
    return out;
}

function phoneAppProfileKeysOf(rawId) {
    const raw = typeof rawId === 'string' ? rawId.trim() : '';
    if (!raw) return [];
    const bare = raw.replace(/^x-/i, '');
    const sl = slugId(raw);
    const bareSl = slugId(bare);
    const norm = normalizeAppId(raw);
    const out = new Set();
    for (const k of [raw, sl, sl ? `x-${sl}` : '', bareSl, bareSl ? `x-${bareSl}` : '', norm, norm && !norm.startsWith('x-') ? `x-${norm}` : '']) {
        if (isSafeKey1(k)) out.add(k);
    }
    return [...out];
}

function collectChangedPhoneApps(origPhones, nextPhones, mode) {
    const incomingApps = [];
    const changedKeys = new Set();
    const orig = isPlain(origPhones) ? origPhones : {};
    const next = isPlain(nextPhones) ? nextPhones : {};
    for (const cid of Object.keys(next)) {
        if (!isSafeKey1(cid) || !isPlain(next[cid]) || !Array.isArray(next[cid].apps)) continue;
        const origById = new Map();
        if (mode === 'merge' && hasOwn(orig, cid) && isPlain(orig[cid]) && Array.isArray(orig[cid].apps)) {
            for (const oa of orig[cid].apps) {
                if (!isPlain(oa)) continue;
                const oid = typeof oa.id === 'string' ? oa.id.trim() : '';
                if (oid && !origById.has(oid)) origById.set(oid, oa);
            }
        }
        for (const a of next[cid].apps) {
            if (!isPlain(a)) continue;
            const aid = typeof a.id === 'string' ? a.id.trim() : '';
            if (mode === 'merge' && aid && origById.has(aid) && canonicalEqual(origById.get(aid), a)) continue;
            incomingApps.push(a);
            for (const k of phoneAppProfileKeysOf(aid)) changedKeys.add(k);
        }
    }
    return { incomingApps, changedKeys };
}

function importedOffCaps() {
    const out = [];
    for (const def of listCapabilities()) {
        if (def && def.importedDefault === 'off') out.push(def.key);
    }
    return out;
}

function buildStagedTarget(m, mode) {
    const staged = {
        chatId: m.chatId,
        version: m.version,
        relV: m.relV,
        notifV: m.notifV,
        sharedSeq: {},
        sharedSeen: {},
        publicFeeds: {},
        rules: [],
        events: [],
        appCadence: [],
        currentPov: '',
        povLocked: false,
        clues: [],
        burners: [],
        quests: Array.isArray(m.quests) ? (cloneStripBadKeys(m.quests) || []) : [],
    };
    const copyKeys = [
        'cast', 'groups', 'networks', 'blocked', 'renamedIds', 'mergedIds',
        'notDupes', 'npcPromoteNo',
        'world', 'worldSheet', 'worldDesign', 'forumBoards', 'clock',
        'phoneTheme', 'phoneThemes', 'appSkins', 'homeLayout', 'homeLayouts', 'deviceState',
        'optInApps', 'phoneOptInApps', 'hotlines',
        'appProfiles', 'appFlags',
    ];
    for (const k of copyKeys) {
        if (hasOwn(m, k) && m[k] !== undefined) staged[k] = cloneStripBadKeys(m[k]);
    }
    const wxCfg = pickWeatherConfig(m.weather);
    if (wxCfg) staged.weather = wxCfg;
    const phones = {};
    if (isPlain(m.phones)) {
        for (const cid of Object.keys(m.phones)) {
            if (!isSafeKey1(cid) || !isPlain(m.phones[cid])) continue;
            const apps = Array.isArray(m.phones[cid].apps) ? (cloneStripBadKeys(m.phones[cid].apps) || []) : [];
            phones[cid] = { apps, feeds: {}, appState: {} };
        }
    }
    staged.phones = phones;
    if (mode === 'merge') {
        if (isPlain(staged.phoneTheme) && !hasNonEmptyPlain(staged.phoneTheme)) staged.phoneTheme = null;
        if (isPlain(staged.worldSheet) && !hasFilledWorldSheet(staged.worldSheet)) staged.worldSheet = null;
        if (isPlain(staged.worldDesign) && !hasNonEmptyPlain(staged.worldDesign)) staged.worldDesign = null;
        if ((isPlain(staged.homeLayout) || Array.isArray(staged.homeLayout)) && !hasNonEmptyObjOrArr(staged.homeLayout)) {
            staged.homeLayout = null;
        }
    }
    return staged;
}

function scrubAppEntryProse(app, s, rawS) {
    if (!isPlain(app)) return null;
    return cloneAndScrubStrings(app, s, rawS, new WeakSet(), 0, {
        skipKeys: APP_RAW_KEYS,
        skipTopOnly: true,
        gateOnPassphrase: true,
        maxLen: MAX_RAW_STRING_LEN,
    });
}

function buildFilteredSource(src, flags, s, rawS, { trustPermissions = false } = {}) {
    const proseOpts = { maxLen: MAX_RAW_STRING_LEN };
    const out = {
        chatId: src.chatId,
        cast: isPlain(src.cast) ? (cloneStripBadKeys(src.cast) || {}) : {},
        quests: [],
        clues: [],
        burners: [],
    };
    let filteredAppFlags = {};
    let droppedAppFlags = 0;
    if (flags.cast) {
        const nextCast = {};
        for (const id of Object.keys(out.cast)) {
            const rawCp = out.cast[id];
            if (!isPlain(rawCp)) continue;
            const cp = cloneAndScrubStrings(rawCp, s, rawS, new WeakSet(), 0, {
                skipKeys: CAST_RAW_KEYS,
                skipTopOnly: true,
                maxLen: MAX_RAW_STRING_LEN,
            });
            if (!isPlain(cp)) continue;
            delete cp.offscreen;
            if (isPlain(cp.offLife)) {
                delete cp.offLife.last;
                if (!Object.keys(cp.offLife).length) delete cp.offLife;
            }
            if (typeof rawCp.texting === 'string') {
                cp.texting = rawCp.texting.length > MAX_RAW_STRING_LEN
                    ? ''
                    : scrubString(rawCp.texting, s, rawS, { preserveNewlines: false, maxLen: MAX_OVERRIDE_STRING_LEN });
            }
            if (isPlain(rawCp.narrative) && isPlain(cp.narrative)) {
                for (const nk of Object.keys(rawCp.narrative)) {
                    if (!isSafeKey1(nk) || DENIED_CRED_KEY_RE.test(nk) || typeof rawCp.narrative[nk] !== 'string') continue;
                    cp.narrative[nk] = rawCp.narrative[nk].length > MAX_RAW_STRING_LEN
                        ? ''
                        : scrubString(rawCp.narrative[nk], s, rawS, { preserveNewlines: false, maxLen: MAX_OVERRIDE_STRING_LEN });
                }
            }
            nextCast[id] = cp;
        }
        out.cast = nextCast;
        if (Array.isArray(src.groups)) out.groups = cloneAndScrubStrings(src.groups, s, rawS, new WeakSet(), 0, proseOpts) || [];
        if (Array.isArray(src.networks)) out.networks = cloneAndScrubStrings(src.networks, s, rawS, new WeakSet(), 0, proseOpts) || [];
        for (const k of ['blocked', 'renamedIds', 'mergedIds', 'notDupes', 'npcPromoteNo']) {
            if (hasOwn(src, k)) out[k] = src[k];
        }
        const rawPov = typeof src.currentPov === 'string' ? src.currentPov.trim() : '';
        if (isEligiblePov(src.cast, rawPov)) {
            out.currentPov = rawPov;
            out.povLocked = src.povLocked === true;
        } else {
            out.currentPov = '';
            out.povLocked = false;
        }
    }
    if (flags.world) {
        out.world = isPlain(src.world) ? (cloneAndScrubStrings(src.world, s, rawS, new WeakSet(), 0, proseOpts) || {}) : {};
        out.worldSheet = isPlain(src.worldSheet) ? (cloneAndScrubStrings(src.worldSheet, s, rawS, new WeakSet(), 0, proseOpts) || null) : null;
        out.forumBoards = Array.isArray(src.forumBoards)
            ? (cloneAndScrubStrings(src.forumBoards, s, rawS, new WeakSet(), 0, { maxLen: MAX_RAW_STRING_LEN, gateOnPassphrase: true }) || [])
            : [];
        const wxCfg = pickWeatherConfig(src.weather);
        out.weather = wxCfg ? (cloneAndScrubStrings(wxCfg, s, rawS, new WeakSet(), 0, proseOpts) || null) : null;
        out.hotlines = Array.isArray(src.hotlines) ? (cloneAndScrubStrings(src.hotlines, s, rawS, new WeakSet(), 0, proseOpts) || []) : [];
    } else {
        out.world = {};
        out.worldSheet = null;
        out.forumBoards = [];
        out.weather = null;
        out.hotlines = [];
    }
    out.clock = null;
    if (flags.themes) {
        out.phoneTheme = src.phoneTheme;
        out.phoneThemes = src.phoneThemes;
        out.appSkins = src.appSkins;
        out.homeLayout = src.homeLayout;
        out.homeLayouts = src.homeLayouts;
        out.deviceState = src.deviceState;
        out.worldDesign = isPlain(src.worldDesign)
            ? (cloneAndScrubStrings(src.worldDesign, s, rawS, new WeakSet(), 0, { skipKeys: DESIGN_RAW_KEYS, maxLen: MAX_RAW_STRING_LEN }) || null)
            : null;
    } else {
        out.phoneTheme = null;
        out.phoneThemes = {};
        out.appSkins = {};
        out.homeLayout = null;
        out.homeLayouts = {};
        out.deviceState = {};
        out.worldDesign = null;
    }
    if (flags.optInApps) {
        out.optInApps = src.optInApps;
        out.phoneOptInApps = src.phoneOptInApps;
    } else {
        out.optInApps = null;
        out.phoneOptInApps = {};
    }
    if (flags.apps) {
        const nextProfiles = {};
        if (isPlain(src.appProfiles)) {
            for (const aid of Object.keys(src.appProfiles)) {
                if (!isSafeKey1(aid) || !isPlain(src.appProfiles[aid])) continue;
                const cp = scrubAppEntryProse(src.appProfiles[aid], s, rawS);
                if (isPlain(cp)) nextProfiles[aid] = cp;
            }
        }
        const nextPhones = {};
        if (isPlain(src.phones)) {
            for (const cid of Object.keys(src.phones)) {
                if (!isSafeKey1(cid) || !isPlain(src.phones[cid]) || !Array.isArray(src.phones[cid].apps)) continue;
                nextPhones[cid] = {
                    apps: src.phones[cid].apps.map(a => scrubAppEntryProse(a, s, rawS)).filter(isPlain),
                };
            }
        }
        filteredAppFlags = {};
        if (isPlain(src.appFlags)) {
            for (const fk of Object.keys(src.appFlags)) {
                if (!isSafeKey1(fk) || DENIED_CRED_KEY_RE.test(fk)) continue;
                if (!trustPermissions && !fk.startsWith('app:')) {
                    droppedAppFlags++;
                    continue;
                }
                const fv = cloneAndScrubStrings(src.appFlags[fk], s, rawS, new WeakSet(), 0, proseOpts);
                if (fv !== undefined) filteredAppFlags[fk] = fv;
            }
        }
        out.appProfiles = nextProfiles;
        out.phones = nextPhones;
        out.appCadence = (Array.isArray(src.appCadence) ? src.appCadence : []).map(c => prepCadenceForCarry(c, s, rawS)).filter(Boolean);
        out.appFlags = filteredAppFlags;
    } else {
        out.appProfiles = {};
        out.phones = {};
        out.appCadence = [];
        out.appFlags = {};
    }
    if (flags.rules) {
        out.rules = (Array.isArray(src.rules) ? src.rules : []).map(r => prepRuleForCarry(r, s, rawS)).filter(Boolean);
        out.events = (Array.isArray(src.events) ? src.events : []).map(e => prepEventForCarry(e, s, rawS)).filter(Boolean);
    } else {
        out.rules = [];
        out.events = [];
    }
    return { srcCopy: out, filteredAppFlags, droppedAppFlags };
}

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NON_ASCII_RE = /[^\u0000-\u007f]/;

function createCarrySpoilerChecker(h, m, src) {
    const phrases = new Set();
    const words = [];
    const wordSeen = new Set();
    let overflow = false;
    const addPhrase = (raw, minFull = 4, minSeg = 8) => {
        if (overflow || typeof raw !== 'string' || !raw) return;
        const p = stripHiddenBlocks(raw, { preserveNewlines: false }).replace(/\s+/g, ' ').trim().toLowerCase();
        if (p.length >= minFull) {
            if (phrases.size >= MAX_SPOILER_PHRASES) { overflow = true; return; }
            phrases.add(p.slice(0, 400));
        }
        if (/[.;\n]/.test(raw)) {
            for (const seg of raw.split(/[.;\n]+/)) {
                const t = stripHiddenBlocks(seg, { preserveNewlines: false }).replace(/\s+/g, ' ').trim().toLowerCase();
                if (t.length >= minSeg) {
                    if (phrases.size >= MAX_SPOILER_PHRASES) { overflow = true; return; }
                    phrases.add(t.slice(0, 400));
                }
            }
        }
    };
    const addWord = (raw, minLen = 3, { allowShortDigitId = false } = {}) => {
        if (overflow || typeof raw !== 'string') return;
        const s = stripHiddenBlocks(raw, { preserveNewlines: false }).replace(/\s+/g, ' ').trim().slice(0, 120);
        if (!s) return;
        if (s.length < minLen && !(allowShortDigitId && s.length >= 2 && /\d/.test(s))) return;
        const low = s.toLowerCase();
        if (wordSeen.has(low)) return;
        if (words.length >= MAX_SPOILER_WORDS) { overflow = true; return; }
        wordSeen.add(low);
        words.push({
            low,
            nonAscii: NON_ASCII_RE.test(s),
            re: new RegExp(`(?<![\\p{L}\\p{N}])${escRe(s).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'iu'),
        });
    };
    for (const doc of [m, src]) {
        if (!isPlain(doc)) continue;
        if (Array.isArray(doc.quests)) {
            for (const q of doc.quests) {
                if (!isPlain(q)) continue;
                if (q.hideFromMe === true) {
                    addWord(q.id, 3, { allowShortDigitId: true });
                    addPhrase(q.name, 3);
                }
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
        if (Array.isArray(doc.threads)) {
            for (const t of doc.threads) {
                if (!isPlain(t) || (!t.locked && t.hideFromMe !== true)) continue;
                addPhrase(t.premise);
                addPhrase(t.text);
                if (overflow) break;
            }
        }
        if (Array.isArray(doc.burners)) {
            for (const b of doc.burners) {
                if (isPlain(b) && b.secretName) addWord(b.secretName, 2);
                if (overflow) break;
            }
        }
        if (isPlain(doc.cast)) {
            for (const id of Object.keys(doc.cast)) {
                if (!isSafeKey1(id)) continue;
                const c = doc.cast[id];
                if (!isPlain(c)) continue;
                if (c.hideFromMe === true || (isPlain(c.mystery) && c.mystery.hideFromMe === true)) {
                    addWord(id, 3, { allowShortDigitId: true });
                    addWord(c.id, 3, { allowShortDigitId: true });
                    addWord(c.name, 3);
                }
                if (isPlain(c.mystery) && !c.mystery.revealed) {
                    addPhrase(c.mystery.truth);
                    addPhrase(c.mystery.motive);
                    addPhrase(c.mystery.endgame);
                    addPhrase(c.mystery.knows);
                    addPhrase(c.mystery.nextHint);
                }
                if (overflow) break;
            }
        }
        if (Array.isArray(doc.rules)) {
            for (const r of doc.rules) {
                if (!isPlain(r) || (r.hideFromMe !== true && r.hidden !== true)) continue;
                addWord(r.id, 3, { allowShortDigitId: true });
                addWord(r.name, 3);
                if (overflow) break;
            }
        }
        if (Array.isArray(doc.events)) {
            for (const ev of doc.events) {
                if (!isPlain(ev)) continue;
                if (ev.hideFromMe === true || ev.hidden === true || (isPlain(ev.alert) && ev.alert.hideFromMe === true)) {
                    addWord(ev.id, 3, { allowShortDigitId: true });
                    addWord(ev.name, 3);
                }
                if (overflow) break;
            }
        }
        if (Array.isArray(doc.hotlines)) {
            for (const hl of doc.hotlines) {
                if (!isPlain(hl) || (hl.hideFromMe !== true && hl.hidden !== true && hl.secret !== true)) continue;
                addWord(hl.id, 3, { allowShortDigitId: true });
                addWord(hl.name, 3);
                addWord(hl.label, 3);
                if (overflow) break;
            }
        }
    }
    const phraseList = [...phrases];
    return txt => {
        if (typeof txt !== 'string' || !txt.trim()) return false;
        if (overflow) return true;
        try {
            if (containsArcPremise(m, txt) || containsArcPremise(src, txt)) return true;
            if (typeof h.containsHiddenSpoiler === 'function') {
                if (h.containsHiddenSpoiler(m, txt, { includeSecretNames: true })
                    || h.containsHiddenSpoiler(src, txt, { includeSecretNames: true })) {
                    return true;
                }
            }
            const hayLower = txt.replace(/\s+/g, ' ').trim().toLowerCase();
            for (const p of phraseList) {
                if (hayLower.includes(p)) return true;
            }
            for (const ws of words) {
                if ((ws.nonAscii || hayLower.includes(ws.low)) && ws.re.test(txt)) return true;
            }
            return false;
        } catch (_e) {
            return true;
        }
    };
}

function dedupeWarnings(list, s, rawS, hasSpoiler) {
    const out = [];
    const seen = new Set();
    for (const w of list) {
        if (typeof w !== 'string' || !w.trim()) continue;
        const safe = scrubAndCapSafe(w, s, rawS, 240, hasSpoiler, 'A carry-over warning was redacted to avoid spoilers.');
        if (!safe || seen.has(safe)) continue;
        seen.add(safe);
        out.push(safe);
    }
    return out;
}

function hasTargetOverrides(m, h, s, rawS) {
    if (!isPlain(m) || !isPlain(m.settingsOverride)) return false;
    return sanitizeSettingsOverride(m.settingsOverride, {
        defaults: h.defaults,
        settings: s,
        rawSettings: rawS,
        trustPermissions: true,
        stripSettingsSecrets: h.stripSettingsSecrets,
    }).count > 0;
}

function targetNeedsReplaceConfirm(m, h, s, rawS, sel) {
    if (isMeaningfulForOnboarding(m) || hasTargetOverrides(m, h, s, rawS)) return true;
    if (sel.settings && isPlain(m.settingsOverride) && hasAnyNonGlobalOverride(m.settingsOverride)) return true;
    if (sel.world && isPlain(m.weather) && pickWeatherConfig(m.weather) !== null) return true;
    const tSum = summarizeSiblingData(m, {
        defaults: h.defaults,
        settings: s,
        rawSettings: rawS,
        stripSettingsSecrets: h.stripSettingsSecrets,
    });
    return CARRY_OVER_SECTION_KEYS.some(k => sel[k] && tSum.available[k]);
}

async function applySiblingCarryOverWith(h, ref, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    if (runtime.carryToken !== null) {
        return { ok: false, busy: true, error: 'Another carry-over is already in progress.' };
    }
    const m = safeMem(h);
    if (isStaleCall(h, m, o)) return { ok: false, aborted: true, error: 'Chat changed.' };
    if (!isPlain(m)) return { ok: false, error: 'No active chat.' };

    const file = extractRefFile(ref);
    if (!isSafeChatFileRef(file)) return { ok: false, error: 'Invalid chat file reference.' };
    if (isCurrentChatFile(h, file)) return { ok: false, error: 'Cannot carry over from the current chat.' };

    const mode = o.mode === undefined ? 'merge' : o.mode;
    if (mode !== 'merge' && mode !== 'replace') {
        return { ok: false, error: 'Invalid mode (expected "merge" or "replace").' };
    }
    const parsedSec = parseSelectedSections(o.sections);
    if (!parsedSec.ok) {
        return { ok: false, error: 'Select at least one section to carry over.' };
    }
    const sel = parsedSec.sel;
    const overwriteMatches = o.overwriteMatches === true;
    const trustPermissions = o.trustPermissions === true;
    const includePasscodes = o.includePasscodes === true;
    const confirmReplace = o.confirmReplace === true;
    const allowCrossCard = o.allowCrossCard === true;

    const s = safeS(h);
    const rawS = safeRawS(h);
    const confirmErr = { ok: false, needsConfirm: true, error: 'Target chat already has data. Confirm replace to continue.' };
    const crossErr = { ok: false, crossCard: true, error: 'Selected chat belongs to a different character card or group.' };
    if (mode === 'replace' && !confirmReplace && targetNeedsReplaceConfirm(m, h, s, rawS, sel)) {
        return confirmErr;
    }
    if (!allowCrossCard && isCrossCardInRegistry(h, file, activeTargetOf(h))) {
        return crossErr;
    }

    const state = h.state;
    const epoch = state.chatEpoch;
    const gen = runtime.gen;
    const chatSig = state.chatAbort ? state.chatAbort.signal : undefined;
    const { signal: effSignal, cleanup: sigCleanup } = combineSignals(o.signal, chatSig);
    const isAborted = () => runtime.gen !== gen
        || !!(o.signal && o.signal.aborted)
        || !!(effSignal && effSignal.aborted)
        || state.chatEpoch !== epoch
        || safeMem(h) !== m;
    if (isAborted()) {
        sigCleanup();
        return { ok: false, aborted: true, error: 'Aborted' };
    }

    const carryToken = {};
    runtime.carryToken = carryToken;
    try {
        const loaded = await loadSiblingMemory(h, file, { signal: effSignal, epoch, startMem: m });
        if (isAborted()) return { ok: false, aborted: true, error: 'Aborted' };
        if (!loaded.ok) return loaded;
        if (mode === 'replace' && !confirmReplace && targetNeedsReplaceConfirm(m, h, s, rawS, sel)) {
            return confirmErr;
        }
        if (!allowCrossCard && isCrossCardInRegistry(h, file, activeTargetOf(h))) {
            return crossErr;
        }

        const src = loaded.data;
        const rawWarnings = [...loaded.warnings];
        if (parsedSec.unknown.length) {
            rawWarnings.push(`Ignored ${parsedSec.unknown.length} unknown carry-over section${parsedSec.unknown.length === 1 ? '' : 's'}.`);
        }
        const hasSpoiler = createCarrySpoilerChecker(h, m, src);

        const summary = summarizeSiblingData(src, {
            defaults: h.defaults,
            settings: s,
            rawSettings: rawS,
            stripSettingsSecrets: h.stripSettingsSecrets,
            appsUnavailable: loaded.appsUnavailable,
        });
        const skipped = [];
        const skippedReasons = {};
        const markSkip = (key, reason) => {
            if (!hasOwn(skippedReasons, key)) {
                skipped.push(key);
                skippedReasons[key] = reason;
            }
        };

        const runFlags = {
            settings: sel.settings,
            themes: sel.themes && (mode === 'replace' || summary.available.themes),
            optInApps: sel.optInApps && (mode === 'replace' || summary.available.optInApps),
            world: sel.world && (mode === 'replace' || summary.available.world),
            cast: sel.cast && (mode === 'replace' || summary.available.cast),
            apps: sel.apps && !loaded.appsUnavailable && (mode === 'replace' || summary.available.apps),
            rules: sel.rules && (mode === 'replace' || summary.available.rules),
        };
        if (sel.apps && loaded.appsUnavailable) {
            markSkip('apps', 'apps-unavailable');
            rawWarnings.push('Skipped custom apps: companion apps file was unavailable.');
        }
        for (const k of ['themes', 'optInApps', 'world', 'cast', 'apps', 'rules']) {
            if (sel[k] && !runFlags[k] && !hasOwn(skippedReasons, k)) markSkip(k, 'empty');
        }

        // Stage structured sections through SC.exportSeriesSnapshot + PEH.importSeriesSnapshotWith
        // on an isolated working copy so unselected sections, phone feeds, and ephemeral state stay intact.
        const needScWorld = runFlags.world || (runFlags.themes && (mode === 'replace' || hasNonEmptyPlain(src.worldDesign)));
        const scSections = {
            cast: runFlags.cast,
            world: needScWorld,
            themes: runFlags.themes || runFlags.optInApps,
            relationships: false,
            knowledge: false,
            arcs: runFlags.world,
            apps: runFlags.apps || runFlags.rules,
            media: false,
            extras: false,
        };
        const needSc = Object.values(scSections).some(Boolean);
        let staged = null;
        let filteredAppFlags = {};
        if (needSc) {
            const eh = h.extraHost();
            const built = buildFilteredSource(src, runFlags, s, rawS, { trustPermissions });
            const srcCopy = built.srcCopy;
            filteredAppFlags = built.filteredAppFlags;
            if (built.droppedAppFlags > 0) {
                rawWarnings.push(`Dropped ${built.droppedAppFlags} non-namespaced app flag${built.droppedAppFlags === 1 ? '' : 's'} because permissions are not trusted.`);
            }
            const libraryItems = Array.isArray(state.media && state.media.items) ? state.media.items : [];
            const resolveAsset = refArg => {
                if (typeof refArg !== 'string' || !refArg.trim()) return null;
                try {
                    if (typeof eh.resolveAsset === 'function') return eh.resolveAsset(refArg, { includeHidden: true }) || null;
                    if (state.media && typeof state.media.resolve === 'function') return state.media.resolve(refArg, { includeHidden: true }) || null;
                } catch (_e) {
                    return { scope: 'chat' };
                }
                return null;
            };
            let snap;
            try {
                snap = SC.exportSeriesSnapshot({
                    m: srcCopy,
                    settings: s,
                    cardKey: '',
                    cardTheme: null,
                    cardOptInApps: null,
                    libraryItems,
                    resolveAsset,
                    origin: typeof eh.origin === 'function' ? eh.origin() : '',
                    sections: scSections,
                    includeEvents: runFlags.rules,
                    includeRules: runFlags.rules,
                    includePasscodes,
                    resetHotlineDialed: true,
                    keepAppRuntime: false,
                    hasSpoiler,
                });
            } catch (e) {
                const msg = scrubAndCapSafe(String((e && e.message) || e), s, rawS, 200, hasSpoiler, 'Could not prepare sibling carry-over.');
                return { ok: false, error: msg || 'Could not prepare sibling carry-over.' };
            }
            if (snap && snap.meta && Array.isArray(snap.meta.warnings)) {
                rawWarnings.push(...snap.meta.warnings);
            }

            staged = buildStagedTarget(m, mode);
            const stageState = {
                media: { items: libraryItems },
                cardTheme: state.cardTheme,
                cardThemeMeta: state.cardThemeMeta,
                mediaReady: state.mediaReady,
                settingsScope: state.settingsScope,
                chatEpoch: epoch,
                undo: [],
                themeRev: 0,
            };
            const stageHost = Object.assign({}, eh, {
                state: stageState,
                mem: () => staged,
                // Export scrubbed with S(); stage import scrubs with rawSettings() for dual coverage.
                S: () => rawS || s,
                rawSettings: () => ({}),
                themeHost: () => null,
                appHost: () => ({}),
                resolveAsset,
                redactSecrets: (txt, st) => {
                    const base = typeof eh.redactSecrets === 'function' ? eh.redactSecrets(txt, st) : String(txt ?? '');
                    return scrubAndCapSafe(String(base ?? ''), s, rawS, 200, hasSpoiler, 'Carry-over failed.');
                },
                migrateImportedMemory: (...args) => {
                    try {
                        return eh.migrateImportedMemory(...args);
                    } catch (e) {
                        const safe = scrubAndCapSafe(String((e && e.message) || e), s, rawS, 150, hasSpoiler, 'Carry-over failed.');
                        throw new Error(safe || 'Carry-over failed.');
                    }
                },
                validRecordsCache: null,
                todayWeather: () => null,
                snapshot: () => {},
                resetChatTransientState: () => stageState.chatEpoch,
                saveMemory: () => {},
                saveSettings: () => {},
                rebuildEngine: () => {},
                updateInjection: () => {},
                updateBadge: () => {},
                decorateAll: () => {},
                refreshPopout: () => {},
            });
            const impRes = await PEH.importSeriesSnapshotWith(stageHost, snap, {
                mode,
                overwriteMatches,
                trustPermissions,
                includePasscodes,
                sections: scSections,
                applyCardTheme: false,
                applyCardOptInApps: false,
                resetHotlineDialed: true,
                keepAppRuntime: false,
                hasSpoiler,
            });
            if (isAborted()) return { ok: false, aborted: true, error: 'Aborted' };
            if (!impRes || !impRes.ok) {
                const msg = scrubAndCapSafe(String((impRes && impRes.error) || 'Carry-over failed.'), s, rawS, 200, hasSpoiler, 'Carry-over failed.');
                return { ok: false, error: msg || 'Carry-over failed.' };
            }
            if (Array.isArray(impRes.warnings)) rawWarnings.push(...impRes.warnings);
            if (mode === 'replace' && !confirmReplace && targetNeedsReplaceConfirm(m, h, s, rawS, sel)) {
                return confirmErr;
            }
            if (!allowCrossCard && isCrossCardInRegistry(h, file, activeTargetOf(h))) {
                return crossErr;
            }
        }

        // Compute per-section field patches and detect real changes before snapshotting.
        const applied = [];
        const mutations = [];
        const counts = {};
        const srcIdByTarget = new Map();
        const remappedSrcIds = new Set();
        const srcPendingIds = pendingCastIdsOf(src);
        if (mode === 'merge' && runFlags.cast && isPlain(src.cast) && isPlain(m.cast)) {
            const dstByUid = AM.charUidMap(m);
            const seenSrcUids = new Set();
            const claimedTargets = new Set();
            const matchedSrcIds = new Set();
            for (const sid of Object.keys(src.cast)) {
                if (!isSafeKey1(sid) || srcPendingIds.has(sid)) continue;
                const sc = src.cast[sid];
                if (!isPlain(sc) || !AM.isCharUid(sc.uid) || seenSrcUids.has(sc.uid)) continue;
                seenSrcUids.add(sc.uid);
                const tid = dstByUid.get(sc.uid);
                if (!tid || !isSafeKey1(tid)) continue;
                matchedSrcIds.add(sid);
                claimedTargets.add(tid);
                if (tid !== sid) {
                    srcIdByTarget.set(tid, sid);
                    remappedSrcIds.add(sid);
                }
            }
            if (srcIdByTarget.size) {
                for (const sid of Object.keys(src.cast)) {
                    if (!isSafeKey1(sid) || srcPendingIds.has(sid) || !isPlain(src.cast[sid])) continue;
                    if (!matchedSrcIds.has(sid) && claimedTargets.has(sid)) remappedSrcIds.add(sid);
                }
            }
        }

        if (runFlags.settings) {
            const san = sanitizeSettingsOverride(src.settingsOverride, {
                defaults: h.defaults,
                settings: s,
                rawSettings: rawS,
                trustPermissions,
                stripSettingsSecrets: h.stripSettingsSecrets,
            });
            if (san.dropped > 0) {
                rawWarnings.push(`Dropped ${san.dropped} unsupported or credential setting override${san.dropped === 1 ? '' : 's'}.`);
            }
            if (mode === 'merge' && san.count === 0) {
                markSkip('settings', 'empty');
            } else {
                const nextOv = mode === 'replace'
                    ? san.override
                    : mergeOverrideObjects(m.settingsOverride, san.override, overwriteMatches);
                if (!sameField(m.settingsOverride, nextOv, 'obj')) {
                    applied.push('settings');
                    counts.settings = san.count;
                    mutations.push(() => { m.settingsOverride = nextOv; });
                } else {
                    markSkip('settings', 'unchanged');
                }
            }
        }

        if (runFlags.themes && staged) {
            const nextPhoneTheme = (mode === 'merge' && hasNonEmptyPlain(m.phoneTheme) && (!overwriteMatches || !hasNonEmptyPlain(src.phoneTheme)))
                ? m.phoneTheme
                : (hasNonEmptyPlain(staged.phoneTheme) ? staged.phoneTheme : null);
            const nextPhoneThemes = mode === 'merge'
                ? preserveExistingMapEntries(staged.phoneThemes, m.phoneThemes, overwriteMatches, src.phoneThemes, srcIdByTarget, remappedSrcIds)
                : (isPlain(staged.phoneThemes) ? staged.phoneThemes : {});
            const nextAppSkins = mode === 'merge'
                ? preserveExistingMapEntries(staged.appSkins, m.appSkins, overwriteMatches, src.appSkins)
                : (isPlain(staged.appSkins) ? staged.appSkins : {});
            const nextHomeLayout = (mode === 'merge' && hasNonEmptyObjOrArr(m.homeLayout) && (!overwriteMatches || !hasNonEmptyObjOrArr(src.homeLayout)))
                ? m.homeLayout
                : (hasNonEmptyObjOrArr(staged.homeLayout) ? staged.homeLayout : null);
            const nextHomeLayouts = mode === 'merge'
                ? preserveExistingMapEntries(staged.homeLayouts, m.homeLayouts, overwriteMatches, src.homeLayouts, srcIdByTarget, remappedSrcIds)
                : (isPlain(staged.homeLayouts) ? staged.homeLayouts : {});
            const nextDeviceState = mode === 'merge'
                ? preserveExistingMapEntries(staged.deviceState, m.deviceState, overwriteMatches, src.deviceState, srcIdByTarget, remappedSrcIds)
                : (isPlain(staged.deviceState) ? staged.deviceState : {});
            const nextWorldDesign = (mode === 'merge' && (!hasNonEmptyPlain(src.worldDesign) || (hasNonEmptyPlain(m.worldDesign) && !overwriteMatches)))
                ? m.worldDesign
                : (hasNonEmptyPlain(staged.worldDesign) ? staged.worldDesign : null);

            const changed = !sameField(m.phoneTheme, nextPhoneTheme, 'nullableObj')
                || !sameField(m.phoneThemes, nextPhoneThemes, 'obj')
                || !sameField(m.appSkins, nextAppSkins, 'obj')
                || !sameField(m.homeLayout, nextHomeLayout, 'nullableObjOrArr')
                || !sameField(m.homeLayouts, nextHomeLayouts, 'obj')
                || !sameField(m.deviceState, nextDeviceState, 'obj')
                || !sameField(m.worldDesign, nextWorldDesign, 'nullableObj');
            if (changed) {
                applied.push('themes');
                counts.themes = summary.counts.themeTotal;
                mutations.push(() => {
                    m.phoneTheme = nextPhoneTheme;
                    m.phoneThemes = nextPhoneThemes;
                    m.appSkins = nextAppSkins;
                    if (nextHomeLayout !== null || hasOwn(m, 'homeLayout')) m.homeLayout = nextHomeLayout;
                    m.homeLayouts = nextHomeLayouts;
                    m.deviceState = nextDeviceState;
                    m.worldDesign = nextWorldDesign === undefined ? null : nextWorldDesign;
                });
            } else {
                markSkip('themes', 'unchanged');
            }
        }

        if (runFlags.optInApps && staged) {
            const nextOpt = mode === 'merge'
                ? preserveExistingMapEntries(staged.optInApps, m.optInApps, overwriteMatches, src.optInApps)
                : (isPlain(staged.optInApps) ? staged.optInApps : {});
            const nextPhoneOpt = isPlain(staged.phoneOptInApps) ? Object.assign({}, staged.phoneOptInApps) : {};
            if (mode === 'merge' && isPlain(m.phoneOptInApps)) {
                const normSrcPhoneOpt = normalizeNonPendingPhoneOptIn(src, srcPendingIds);
                const normSrcIdByTarget = new Map();
                for (const [tid, sid] of srcIdByTarget.entries()) {
                    const nt = safeOwnerId(tid);
                    const ns = safeOwnerId(sid);
                    if (nt && ns && !normSrcIdByTarget.has(nt)) normSrcIdByTarget.set(nt, ns);
                }
                const normRemapped = new Set();
                for (const sid of remappedSrcIds) {
                    const ns = safeOwnerId(sid);
                    if (ns) normRemapped.add(ns);
                }
                for (const cid of Object.keys(m.phoneOptInApps)) {
                    if (!isSafeKey1(cid) || !isPlain(m.phoneOptInApps[cid])) continue;
                    const nCid = safeOwnerId(cid) || cid;
                    const mapped = srcIdByTarget.has(cid)
                        ? srcIdByTarget.get(cid)
                        : (normSrcIdByTarget.has(nCid) ? normSrcIdByTarget.get(nCid) : '');
                    const nMapped = mapped ? (safeOwnerId(mapped) || mapped) : '';
                    const isRemappedAway = remappedSrcIds.has(cid) || normRemapped.has(nCid);
                    const srcKey = nMapped || (isRemappedAway ? '' : nCid);
                    const srcSub = (srcKey && hasOwn(normSrcPhoneOpt, srcKey)) ? normSrcPhoneOpt[srcKey] : null;
                    const stagedSub = hasOwn(nextPhoneOpt, cid)
                        ? nextPhoneOpt[cid]
                        : ((cid !== nCid && !hasOwn(m.phoneOptInApps, nCid) && hasOwn(nextPhoneOpt, nCid)) ? nextPhoneOpt[nCid] : null);
                    if (cid !== nCid && !hasOwn(m.phoneOptInApps, nCid) && hasOwn(nextPhoneOpt, nCid)) {
                        delete nextPhoneOpt[nCid];
                    }
                    nextPhoneOpt[cid] = preserveExistingMapEntries(stagedSub, m.phoneOptInApps[cid], overwriteMatches, srcSub);
                }
            }
            const changed = !sameField(m.optInApps, nextOpt, 'obj')
                || !sameField(m.phoneOptInApps, nextPhoneOpt, 'obj');
            if (changed) {
                applied.push('optInApps');
                counts.optInApps = summary.counts.optInTotal;
                mutations.push(() => {
                    m.optInApps = nextOpt;
                    m.phoneOptInApps = nextPhoneOpt;
                });
            } else {
                markSkip('optInApps', 'unchanged');
            }
        }

        if (runFlags.world && staged) {
            const nextWorld = mode === 'merge'
                ? preserveExistingMapEntries(staged.world, m.world, overwriteMatches, src.world)
                : (isPlain(staged.world) ? staged.world : {});
            const srcHasWs = hasFilledWorldSheet(src.worldSheet);
            const nextWorldSheet = (mode === 'merge' && (!srcHasWs || (hasFilledWorldSheet(m.worldSheet) && !overwriteMatches)))
                ? m.worldSheet
                : (isPlain(staged.worldSheet) ? staged.worldSheet : null);
            const nextBoards = Array.isArray(staged.forumBoards) ? staged.forumBoards : [];
            const nextWeather = buildNextWeather(m.weather, staged.weather, mode);
            let nextHotlines = Array.isArray(staged.hotlines) ? staged.hotlines : [];
            if (mode === 'merge' && Array.isArray(m.hotlines) && m.hotlines.length) {
                const hlId = x => (isPlain(x) && typeof x.id === 'string' ? x.id.trim() : '');
                const hlNorm = x => (isPlain(x) && typeof x.number === 'string' ? normalizeDialNumber(x.number) : '');
                const origById = new Map();
                const origByNorm = new Map();
                for (const hl of m.hotlines) {
                    const id = hlId(hl);
                    const nn = hlNorm(hl);
                    if (id && !origById.has(id)) origById.set(id, hl);
                    if (nn && !origByNorm.has(nn)) origByNorm.set(nn, hl);
                }
                const srcIds = new Set();
                const srcNorms = new Set();
                if (overwriteMatches && Array.isArray(src.hotlines)) {
                    for (const hl of src.hotlines) {
                        const id = hlId(hl);
                        const nn = hlNorm(hl);
                        if (id) srcIds.add(id);
                        if (nn) srcNorms.add(nn);
                    }
                }
                nextHotlines = nextHotlines.map(hl => {
                    const id = hlId(hl);
                    const nn = hlNorm(hl);
                    const orig = (id && origById.has(id)) ? origById.get(id) : ((nn && origByNorm.has(nn)) ? origByNorm.get(nn) : null);
                    if (!orig) return hl;
                    if (overwriteMatches) {
                        const oid = hlId(orig);
                        const onn = hlNorm(orig);
                        if ((oid && srcIds.has(oid)) || (onn && srcNorms.has(onn)) || (id && srcIds.has(id))) return hl;
                    }
                    return cloneStripBadKeys(orig);
                });
            }
            const changed = !sameField(m.world, nextWorld, 'obj')
                || !sameField(m.worldSheet, nextWorldSheet, 'nullableObj')
                || !sameField(m.forumBoards, nextBoards, 'arr')
                || !sameField(m.weather, nextWeather, 'nullableObj')
                || !sameField(m.hotlines, nextHotlines, 'arr');
            if (changed) {
                applied.push('world');
                counts.world = summary.counts.worldTotal;
                mutations.push(() => {
                    m.world = nextWorld;
                    m.worldSheet = nextWorldSheet === undefined ? null : nextWorldSheet;
                    m.forumBoards = nextBoards;
                    if (nextWeather === undefined) delete m.weather;
                    else m.weather = nextWeather;
                    m.hotlines = nextHotlines;
                });
            } else {
                markSkip('world', 'unchanged');
            }
        }

        if (runFlags.cast && staged) {
            let srcActiveCast = null;
            if (mode === 'merge' && overwriteMatches && isPlain(src.cast)) {
                srcActiveCast = {};
                for (const sid of Object.keys(src.cast)) {
                    if (isSafeKey1(sid) && !srcPendingIds.has(sid) && isPlain(src.cast[sid])) srcActiveCast[sid] = src.cast[sid];
                }
            }
            const nextCast = mode === 'merge'
                ? preserveExistingMapEntries(staged.cast, m.cast, overwriteMatches, srcActiveCast, srcIdByTarget, remappedSrcIds)
                : (isPlain(staged.cast) ? staged.cast : {});
            const nextGroups = Array.isArray(staged.groups) ? staged.groups : [];
            const nextNetworks = Array.isArray(staged.networks) ? staged.networks : [];
            const nextBlocked = Array.isArray(staged.blocked) ? staged.blocked : [];
            const nextRenamed = isPlain(staged.renamedIds) ? staged.renamedIds : {};
            const nextMerged = isPlain(staged.mergedIds) ? staged.mergedIds : {};
            const nextNotDupes = Array.isArray(staged.notDupes) ? staged.notDupes : [];
            const nextNpcNo = Array.isArray(staged.npcPromoteNo) ? staged.npcPromoteNo : [];
            const inPovRaw = typeof staged.currentPov === 'string' ? staged.currentPov : '';
            const inPov = isEligiblePov(nextCast, inPovRaw) ? inPovRaw : '';
            const inPovLocked = inPov ? (src.povLocked === true) : false;
            const origPov = typeof m.currentPov === 'string' ? m.currentPov : '';
            const origPovLocked = m.povLocked === true && !!origPov;
            let nextPov;
            let nextPovLocked;
            if (mode === 'replace') {
                nextPov = inPov;
                nextPovLocked = inPovLocked;
            } else if (inPov && (!origPov || overwriteMatches)) {
                nextPov = inPov;
                nextPovLocked = inPovLocked;
            } else {
                nextPov = origPov;
                nextPovLocked = origPovLocked;
            }
            const povChanged = !sameField(m.currentPov, nextPov, 'str');
            const povLockChanged = !sameField(m.povLocked, nextPovLocked, 'bool');
            const clearPovMes = mode === 'replace' || povChanged || povLockChanged;
            const povMesChanged = clearPovMes && m.povFromMesId != null;
            const changed = !sameField(m.cast, nextCast, 'obj')
                || !sameField(m.groups, nextGroups, 'arr')
                || !sameField(m.networks, nextNetworks, 'arr')
                || !sameField(m.blocked, nextBlocked, 'arr')
                || !sameField(m.renamedIds, nextRenamed, 'obj')
                || !sameField(m.mergedIds, nextMerged, 'obj')
                || !sameField(m.notDupes, nextNotDupes, 'arr')
                || !sameField(m.npcPromoteNo, nextNpcNo, 'arr')
                || povChanged
                || povLockChanged
                || povMesChanged;
            if (changed) {
                applied.push('cast');
                counts.cast = summary.counts.cast + summary.groupsCount + summary.networksCount;
                mutations.push(() => {
                    m.cast = nextCast;
                    m.groups = nextGroups;
                    m.networks = nextNetworks;
                    m.blocked = nextBlocked;
                    m.renamedIds = nextRenamed;
                    m.mergedIds = nextMerged;
                    m.notDupes = nextNotDupes;
                    m.npcPromoteNo = nextNpcNo;
                    m.currentPov = nextPov;
                    m.povLocked = nextPovLocked;
                    if (clearPovMes) m.povFromMesId = null;
                });
            } else {
                markSkip('cast', 'unchanged');
            }
        }

        if (runFlags.apps && staged) {
            const nextPhones = buildNextPhones(m.phones, staged.phones, mode);
            const { incomingApps, changedKeys } = collectChangedPhoneApps(m.phones, nextPhones, mode);
            const nextProfiles = isPlain(staged.appProfiles) ? Object.assign({}, staged.appProfiles) : {};
            if (mode === 'merge' && isPlain(m.appProfiles)) {
                const srcProfiles = isPlain(src.appProfiles) ? src.appProfiles : null;
                for (const aid of Object.keys(m.appProfiles)) {
                    if (!isSafeKey1(aid)) continue;
                    const srcHas = !!(srcProfiles && hasOwn(srcProfiles, aid));
                    if ((!overwriteMatches || !srcHas) && !changedKeys.has(aid)) {
                        nextProfiles[aid] = cloneStripBadKeys(m.appProfiles[aid]);
                    }
                }
            }
            if (!trustPermissions && incomingApps.length) {
                const offCaps = importedOffCaps();
                for (const a of incomingApps) {
                    const sl = slugId(a.id);
                    if (!sl) continue;
                    const key = normalizeAppId(`x-${sl}`);
                    if (!key || !isSafeKey1(key)) continue;
                    if (!hasOwn(nextProfiles, key) || !isPlain(nextProfiles[key])) {
                        const perms = isPlain(a.permissions)
                            ? sanitizePermissions(a.permissions, { allowAllow: false, offCaps })
                            : {};
                        const lim = isPlain(a.limits) ? sanitizeAppLimitsPatch(a.limits) : {};
                        delete lim.allowedFlags;
                        lim.requireUserGesture = true;
                        nextProfiles[key] = { id: sl, imported: true, permissions: perms, limits: lim };
                    } else if (changedKeys.has(key)) {
                        const cur = Object.assign({}, nextProfiles[key]);
                        if (!cur.imported && !cur.importedAt) cur.imported = true;
                        if (isPlain(cur.permissions)) {
                            cur.permissions = sanitizePermissions(cur.permissions, { allowAllow: false, offCaps });
                        }
                        const lim = isPlain(cur.limits) ? sanitizeAppLimitsPatch(cur.limits) : {};
                        delete lim.allowedFlags;
                        lim.requireUserGesture = true;
                        cur.limits = lim;
                        nextProfiles[key] = cur;
                    }
                }
            }
            const inCadence = (Array.isArray(staged.appCadence) ? staged.appCadence : [])
                .map(c => prepCadenceForCarry(c, s, rawS))
                .filter(Boolean);
            const mc = mergeAutomations(m.appCadence, inCadence, {
                mode, overwrite: overwriteMatches, trustPermissions, isCadence: true,
            });
            if (mc.disabledAppOwned > 0) {
                rawWarnings.push(`Disabled ${mc.disabledAppOwned} app-owned cadence${mc.disabledAppOwned === 1 ? '' : 's'} or subscription${mc.disabledAppOwned === 1 ? '' : 's'} because permissions are not trusted.`);
            }
            const nextCadence = mc.list;
            const nextFlags = mode === 'merge'
                ? preserveExistingMapEntries(staged.appFlags, m.appFlags, overwriteMatches, filteredAppFlags)
                : (isPlain(staged.appFlags) ? staged.appFlags : {});
            const changed = !sameField(m.appProfiles, nextProfiles, 'obj')
                || !sameField(m.appCadence, nextCadence, 'arr')
                || !sameField(m.appFlags, nextFlags, 'obj')
                || !sameField(m.phones, nextPhones, 'obj');
            if (changed) {
                applied.push('apps');
                counts.apps = summary.counts.appsTotal;
                mutations.push(() => {
                    m.appProfiles = nextProfiles;
                    m.appCadence = nextCadence;
                    m.appFlags = nextFlags;
                    m.phones = nextPhones;
                });
            } else {
                markSkip('apps', 'unchanged');
            }
        }

        if (runFlags.rules && staged) {
            const inRules = (Array.isArray(staged.rules) ? staged.rules : []).map(r => finalizeRule(r, s, rawS)).filter(Boolean);
            const inEvents = (Array.isArray(staged.events) ? staged.events : []).map(e => finalizeEvent(e, s, rawS)).filter(Boolean);
            const mr = mergeAutomations(m.rules, inRules, { mode, overwrite: overwriteMatches, trustPermissions });
            const me = mergeAutomations(m.events, inEvents, { mode, overwrite: overwriteMatches, trustPermissions });
            const disabledCount = mr.disabledAppOwned + me.disabledAppOwned;
            if (disabledCount > 0) {
                rawWarnings.push(`Disabled ${disabledCount} app-owned automation${disabledCount === 1 ? '' : 's'} because permissions are not trusted.`);
            }
            const changed = !sameField(m.rules, mr.list, 'arr') || !sameField(m.events, me.list, 'arr');
            if (changed && me.carriedDisabled > 0) {
                rawWarnings.push(`Carried ${me.carriedDisabled} disabled or previously spent event${me.carriedDisabled === 1 ? '' : 's'} as off; re-enable in Plot & Automations if needed.`);
            }
            if (changed) {
                applied.push('rules');
                counts.rules = inRules.length + inEvents.length;
                mutations.push(() => {
                    m.rules = mr.list;
                    m.events = me.list;
                });
            } else {
                markSkip('rules', 'unchanged');
            }
        }

        const warnings = dedupeWarnings(rawWarnings, s, rawS, hasSpoiler);
        const orderedSkipped = CARRY_OVER_SECTION_KEYS.filter(k => skipped.includes(k));
        if (!applied.length) {
            return {
                ok: true,
                applied: [],
                skipped: orderedSkipped,
                skippedReasons,
                warnings,
                counts,
                mode,
                sourceFile: loaded.sourceFile,
                chatEpoch: state.chatEpoch,
            };
        }

        // Single atomic undo snapshot before applying all selected section mutations.
        const prevCardTheme = state.cardTheme;
        const prevCardThemeMeta = state.cardThemeMeta;
        const prevMediaReady = state.mediaReady;
        const prevScope = state.settingsScope;
        const prevSetupSessionDismissed = state.setupSessionDismissed;
        const prevDes = state.des;
        const prevDesSig = state.desSig;
        const prevUndo = Array.isArray(state.undo) ? state.undo.slice() : [];
        const backup = CARRY_MUTATED_KEYS.map(k => [k, hasOwn(m, k), m[k]]);
        h.snapshot('Carry over from sibling chat');
        const undoWithSnap = Array.isArray(state.undo) ? state.undo.slice() : [];

        try {
            for (const applyFn of mutations) applyFn();
            m.newChatPrompted = true;
            m.updated = Date.now();
        } catch (_e) {
            for (const [k, had, val] of backup) {
                try {
                    if (had) m[k] = val;
                    else delete m[k];
                } catch (_re) { /* ignore non-writable key during rollback */ }
            }
            state.undo = prevUndo;
            return { ok: false, error: 'Could not apply carry-over changes to chat memory.' };
        }

        h.resetChatTransientState({ resetScope: false });
        if (runtime.gen === gen) runtime.carryToken = carryToken;
        state.undo = undoWithSnap;
        state.cardTheme = prevCardTheme;
        state.cardThemeMeta = prevCardThemeMeta;
        state.mediaReady = prevMediaReady;
        state.settingsScope = prevScope;
        state.setupSessionDismissed = prevSetupSessionDismissed;
        const sAfter = safeS(h);
        if (sAfter && sAfter.integrations && sAfter.integrations.des && sAfter.integrations.des.enabled) {
            state.des = prevDes;
            state.desSig = prevDesSig;
        }
        state.themeRev = (state.themeRev || 0) + 1;
        PEH.clearExtraTransient(state, m, h.validRecordsCache);

        if (applied.includes('cast') || applied.includes('world') || applied.includes('rules')) {
            const wx = safeCall(h.todayWeather);
            m.trigPrev = triggerSnapshot(m.cast || {}, wx && wx.cond);
        }

        state.setupPending = typeof h.shouldPromptStorySetup === 'function'
            ? !!h.shouldPromptStorySetup(m, sAfter, state)
            : false;
        h.saveMemory();
        safeCall(h.rebuildEngine);
        safeCall(h.updateInjection, { skipBadge: true });
        safeCall(h.updateBadge, { persist: false });
        safeCall(h.syncSettingsUi);
        safeCall(h.decorateAll);
        safeCall(h.refreshPopout, { persist: false, skipBacklog: true });
        safeCall(h.redrawBudget);

        return {
            ok: true,
            applied,
            skipped: orderedSkipped,
            skippedReasons,
            warnings,
            counts,
            mode,
            sourceFile: loaded.sourceFile,
            chatEpoch: state.chatEpoch,
        };
    } finally {
        if (runtime.carryToken === carryToken) runtime.carryToken = null;
        sigCleanup();
    }
}

/* ------------------------------------------------------------------ 6. Fresh-Chat Setup & Status */

function parseClockPatch(raw) {
    if (!isPlain(raw)) return { ok: false, error: 'Invalid clock settings.' };
    const plan = { hasDate: false, date: '', year: 0, mmdd: '', hasDay: false, day: 1, hasTime: false, time: '' };
    if (hasOwn(raw, 'date') && raw.date !== undefined && raw.date !== null && raw.date !== '') {
        if (typeof raw.date !== 'string') return { ok: false, error: 'Invalid clock date (expected YYYY-MM-DD).' };
        const d = raw.date.trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !parseIso(d)) {
            return { ok: false, error: 'Invalid clock date (expected YYYY-MM-DD).' };
        }
        const [yy, mm, dd] = d.split('-');
        const year = Number(yy);
        if (year < 1) {
            return { ok: false, error: 'Invalid clock date (expected YYYY-MM-DD, year 0001 or later).' };
        }
        plan.hasDate = true;
        plan.date = d;
        plan.year = year;
        plan.mmdd = `${mm}-${dd}`;
    }
    if (hasOwn(raw, 'day') && raw.day !== undefined && raw.day !== null && raw.day !== '') {
        if (typeof raw.day !== 'number' || !Number.isInteger(raw.day) || raw.day < 1 || raw.day > MAX_CLOCK_DAY) {
            return { ok: false, error: 'Invalid clock day (expected a positive integer).' };
        }
        plan.hasDay = true;
        plan.day = raw.day;
    }
    if (hasOwn(raw, 'time') && raw.time !== undefined && raw.time !== null && raw.time !== '') {
        if (typeof raw.time !== 'string') return { ok: false, error: 'Invalid clock time (expected 24-hour HH:MM).' };
        const tm = /^(\d{1,2}):(\d{2})$/.exec(raw.time.trim());
        if (!tm || Number(tm[1]) > 23 || Number(tm[2]) > 59) {
            return { ok: false, error: 'Invalid clock time (expected 24-hour HH:MM).' };
        }
        plan.hasTime = true;
        plan.time = `${tm[1].padStart(2, '0')}:${tm[2]}`;
    }
    return { ok: true, plan };
}

function pickUserWeatherDays(days) {
    const kept = {};
    if (!isPlain(days)) return kept;
    for (const dk of Object.keys(days)) {
        if (!isSafeKey1(dk) || !parseIso(dk) || !hasOwn(days, dk)) continue;
        const dv = days[dk];
        if (isPlain(dv) && dv.src === 'user') kept[dk] = dv;
    }
    return kept;
}

function pickUserWeatherAreaDays(areaDays) {
    const keptAreas = {};
    if (!isPlain(areaDays)) return keptAreas;
    for (const ak of Object.keys(areaDays)) {
        if (!isSafeKey1(ak) || !hasOwn(areaDays, ak)) continue;
        const keptBucket = pickUserWeatherDays(areaDays[ak]);
        if (Object.keys(keptBucket).length) keptAreas[ak] = keptBucket;
    }
    return keptAreas;
}

function effectiveClimateOf(s) {
    const c = (s && s.weather && typeof s.weather === 'object' && typeof s.weather.climate === 'string')
        ? s.weather.climate
        : '';
    return c || 'auto';
}

function formatRejectedKey(rawKey, s, rawS, prefix = '') {
    if (typeof rawKey !== 'string' || !rawKey || rawKey.length > MAX_RAW_STRING_LEN) return `${prefix}<invalid>`;
    if (isBadKey(rawKey) || isBadKey(rawKey.trim())) return `${prefix}<invalid>`;
    const cleaned = cleanLabel(rawKey, s, rawS, 80);
    return `${prefix}${cleaned || '<invalid>'}`;
}

function applyFreshChatSetupWith(h, patch = {}, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const m = safeMem(h);
    if (isStaleCall(h, m, o)) return { ok: false, aborted: true, error: 'Chat changed.' };
    if (!isPlain(m)) return { ok: false, error: 'No active chat.' };
    if (!isPlain(patch)) return { ok: false, error: 'Invalid setup patch.' };

    const sBefore = safeS(h);
    const rawS = safeRawS(h);
    const warnings = [];
    const warnSeen = new Set();
    const addWarning = msg => {
        if (!msg || warnSeen.has(msg)) return;
        warnSeen.add(msg);
        warnings.push(msg);
    };
    const rejected = [];

    // 1. Validate clock
    let clockPlan = null;
    let clockChanges = false;
    let actualDateChanged = false;
    let dateChanged = false;
    if (hasOwn(patch, 'clock') && patch.clock !== undefined && patch.clock !== null) {
        const cp = parseClockPatch(patch.clock);
        if (!cp.ok) return { ok: false, error: cp.error };
        clockPlan = cp.plan;
        const curClk = isPlain(m.clock) ? m.clock : {};
        actualDateChanged = clockPlan.hasDate && curClk.date !== clockPlan.date;
        dateChanged = clockPlan.hasDate && (actualDateChanged || !m.startSet);
        if (dateChanged) clockChanges = true;
        if (clockPlan.hasDay && curClk.day !== clockPlan.day) clockChanges = true;
        if (clockPlan.hasTime && curClk.time !== clockPlan.time) clockChanges = true;
    }

    // 2. Validate activePov / povLocked (rejects entity, mystery, pending, and hideFromMe before any write)
    const hasLock = hasOwn(patch, 'povLocked') && patch.povLocked !== undefined;
    if (hasLock && typeof patch.povLocked !== 'boolean') {
        return { ok: false, error: 'Invalid povLocked (expected a boolean).' };
    }
    let povPlan = null;
    let povChanges = false;
    if (hasOwn(patch, 'activePov') && patch.activePov !== undefined) {
        if (typeof patch.activePov !== 'string') {
            return { ok: false, error: 'Invalid activePov (expected a string).' };
        }
        const povId = patch.activePov.trim();
        if (povId === '') {
            povPlan = { id: '', opts: { lock: false } };
            povChanges = !!(m.currentPov || m.povLocked || m.povFromMesId != null);
        } else {
            if (!isSafeKey1(povId) || !isPlain(m.cast) || !hasOwn(m.cast, povId)) {
                return { ok: false, error: 'Profile not found.' };
            }
            if (!isEligiblePov(m.cast, povId)) {
                return { ok: false, error: 'This profile cannot be set as active POV.' };
            }
            povPlan = { id: povId, opts: hasLock ? { lock: patch.povLocked } : {} };
            povChanges = (m.currentPov || '') !== povId
                || (hasLock && !!m.povLocked !== patch.povLocked)
                || m.povFromMesId != null;
        }
    } else if (hasLock) {
        const curPov = typeof m.currentPov === 'string' ? m.currentPov.trim() : '';
        if (curPov) {
            if (!!m.povLocked !== patch.povLocked) {
                if (!isEligiblePov(m.cast, curPov)) {
                    return { ok: false, error: 'This profile cannot be set as active POV.' };
                }
                povPlan = { id: curPov, opts: { lock: patch.povLocked } };
                povChanges = true;
            }
        } else if (patch.povLocked === false && m.povLocked) {
            povPlan = { id: '', opts: { lock: false } };
            povChanges = true;
        } else if (patch.povLocked === true) {
            addWarning('Ignored povLocked because no active POV is set.');
        }
    }

    // 3. Validate allowlisted chat-scoped overrides (dotted keys only)
    const ovOps = [];
    let climateOvTouched = false;
    let weatherOvChanged = false;
    if (hasOwn(patch, 'overrides') && patch.overrides !== undefined && patch.overrides !== null) {
        if (!isPlain(patch.overrides)) return { ok: false, error: 'Invalid overrides object.' };
        for (const key of Object.keys(patch.overrides)) {
            const val = patch.overrides[key];
            if (val === undefined) continue;
            if (!isSafeKey1(key) || !hasOwn(FRESH_OVERRIDE_SPECS, key)) {
                rejected.push(formatRejectedKey(key, sBefore, rawS));
                addWarning('Ignored unsupported override key.');
                continue;
            }
            const spec = FRESH_OVERRIDE_SPECS[key];
            const parts = key.split('.');
            const cur = readOvPath(m, parts);
            if (val === null) {
                if (cur.has) {
                    ovOps.push({ key, parts, clear: true, value: null });
                    if (key === 'weather.climate') { climateOvTouched = true; weatherOvChanged = true; }
                    else if (key === 'weather.units' || key === 'weather.autoWeatherAlerts') weatherOvChanged = true;
                }
                continue;
            }
            const valid = spec.kind === 'boolean'
                ? typeof val === 'boolean'
                : (typeof val === 'string' && spec.values.has(val));
            if (!valid) {
                rejected.push(key);
                addWarning(`Ignored invalid value for ${key}.`);
                continue;
            }
            if (!cur.has || cur.value !== val) {
                ovOps.push({ key, parts, clear: false, value: val });
                if (key === 'weather.climate') { climateOvTouched = true; weatherOvChanged = true; }
                else if (key === 'weather.units' || key === 'weather.autoWeatherAlerts') weatherOvChanged = true;
            }
        }
    }

    // 4. Validate chat-scoped opt-in apps
    const optOps = [];
    if (hasOwn(patch, 'optInApps') && patch.optInApps !== undefined && patch.optInApps !== null) {
        if (!isPlain(patch.optInApps)) return { ok: false, error: 'Invalid optInApps object.' };
        const curOpt = PEA.normalizeOptInMap(m.optInApps);
        for (const appId of Object.keys(patch.optInApps)) {
            const val = patch.optInApps[appId];
            if (val === undefined) continue;
            if (!isSafeKey1(appId) || !OPT_IN_SET.has(appId)) {
                rejected.push(formatRejectedKey(appId, sBefore, rawS, 'optInApps.'));
                addWarning('Ignored unknown opt-in app.');
                continue;
            }
            let normVal;
            if (val === 'inherit' || val === null) normVal = null;
            else if (typeof val === 'boolean') normVal = val;
            else {
                rejected.push(`optInApps.${appId}`);
                addWarning(`Ignored invalid value for opt-in app "${appId}".`);
                continue;
            }
            const curVal = hasOwn(curOpt, appId) ? curOpt[appId] : null;
            if (curVal !== normVal) optOps.push({ appId, value: normVal });
        }
    }

    const hasChanges = clockChanges || povChanges || ovOps.length > 0 || optOps.length > 0;
    const state = h.state;
    const prevUndo = Array.isArray(state.undo) ? state.undo.slice() : [];
    const prevEffClimate = effectiveClimateOf(sBefore);
    if (hasChanges && o.snapshot !== false) {
        h.snapshot('New-chat setup');
    }

    const applied = [];
    const appliedOverrides = [];
    const appliedOptInApps = [];

    if (povChanges && povPlan) {
        const pr = h.setActivePov(povPlan.id, povPlan.opts);
        if (!pr || !pr.ok) {
            state.undo = prevUndo;
            return { ok: false, error: (pr && pr.error) || 'Could not set active POV.' };
        }
        applied.push('activePov');
    }

    if (ovOps.length) {
        for (const op of ovOps) {
            if (op.clear) h.ovClear(op.parts);
            else h.ovSet(op.parts, op.value);
            appliedOverrides.push(op.key);
        }
        applied.push('overrides');
    }
    const climateChanged = climateOvTouched && effectiveClimateOf(safeS(h)) !== prevEffClimate;

    if (clockChanges && clockPlan) {
        if (dateChanged) {
            const keptDays = isPlain(m.weather)
                ? (actualDateChanged ? pickUserWeatherDays(m.weather.days) : (isPlain(m.weather.days) ? (cloneStripBadKeys(m.weather.days) || {}) : {}))
                : null;
            if (clockPlan.year >= 1000 && typeof h.setStoryStart === 'function') {
                h.setStoryStart({
                    mmdd: clockPlan.mmdd,
                    year: clockPlan.year,
                    time: clockPlan.hasTime ? clockPlan.time : '',
                    skipWeather: true,
                    skipRefresh: true,
                });
            } else {
                m.clock = isPlain(m.clock) ? m.clock : {};
                m.clock.date = clockPlan.date;
                m.clock.dateText = null;
                if (!m.clock.day) m.clock.day = 1;
                if (clockPlan.hasTime) m.clock.time = clockPlan.time;
                m.startSet = true;
                state.setupPending = false;
                if (isPlain(m.weather)) { m.weather.days = {}; m.weather.lastTurn = null; }
                if (typeof h.extraHost === 'function') {
                    safeCall(() => PEH.checkAllDueAlarms(h.extraHost(), { save: false }));
                }
            }
            if (keptDays && isPlain(m.weather) && Object.keys(keptDays).length) {
                m.weather.days = keptDays;
            }
        }
        if (clockPlan.hasDay) {
            m.clock = isPlain(m.clock) ? m.clock : {};
            m.clock.day = clockPlan.day;
        }
        if (clockPlan.hasTime && !dateChanged) {
            m.clock = isPlain(m.clock) ? m.clock : {};
            m.clock.time = clockPlan.time;
        }
        applied.push('clock');
    }

    if (optOps.length) {
        for (const op of optOps) {
            const r = PEA.setOptInApp(m, op.appId, op.value, { scope: 'chat' });
            if (r && r.ok) appliedOptInApps.push(op.appId);
        }
        if (appliedOptInApps.length) {
            applied.push('optInApps');
            state.themeRev = (state.themeRev || 0) + 1;
        }
    }

    if (weatherOvChanged || dateChanged) {
        if (climateChanged && isPlain(m.weather)) {
            m.weather.days = pickUserWeatherDays(m.weather.days);
            if (hasOwn(m.weather, 'areaDays')) {
                m.weather.areaDays = pickUserWeatherAreaDays(m.weather.areaDays);
            }
            m.weather.lastTurn = null;
            m.weather.climate = null;
        }
        safeCall(h.runWeather, true, { silent: true });
    }

    let promptedChanged = false;
    if (o.markPrompted !== false && m.newChatPrompted !== true) {
        m.newChatPrompted = true;
        promptedChanged = true;
    }

    state.setupPending = typeof h.shouldPromptStorySetup === 'function'
        ? !!h.shouldPromptStorySetup(m, safeS(h), state)
        : false;

    if (hasChanges || promptedChanged) h.saveMemory();
    if (hasChanges) {
        safeCall(h.rebuildEngine);
        safeCall(h.updateInjection, { skipBadge: true });
        safeCall(h.updateBadge, { persist: false });
        safeCall(h.syncSettingsUi);
        if (appliedOptInApps.length || weatherOvChanged) safeCall(h.decorateAll);
        safeCall(h.refreshPopout, { persist: false, skipBacklog: true });
        safeCall(h.redrawBudget);
    }

    return {
        ok: true,
        changed: hasChanges,
        applied,
        appliedOverrides,
        appliedOptInApps,
        rejected,
        warnings,
        chatEpoch: state.chatEpoch,
    };
}

function onboardingStatusWith(h) {
    const s = safeS(h);
    const rawS = safeRawS(h);
    const m = safeMem(h);
    const hasChat = isPlain(m);
    const meaningful = hasChat ? isMeaningfulForOnboarding(m) : false;
    const hasOverrides = hasChat ? hasTargetOverrides(m, h, s, rawS) : false;
    const chatFlags = hasChat ? loadedCreatedFlagsOf(h, m) : { fromCreated: false, group: false };
    return {
        version: ONBOARDING_VERSION,
        onboarding: normalizeOnboardingSettings(rawS && rawS.onboarding),
        hasChat,
        chatId: hasChat ? activeChatIdOf(h, m) : '',
        chatEpoch: (h && h.state && typeof h.state.chatEpoch === 'number') ? h.state.chatEpoch : 0,
        newChatPrompted: hasChat ? m.newChatPrompted === true : false,
        setupPending: !!(h && h.state && h.state.setupPending),
        setupDismissed: hasChat ? !!m.setupDismissed : false,
        setupCompleted: hasChat ? !!m.setupCompleted : false,
        meaningful,
        hasOverrides,
        eligibleForNewChat: hasChat ? shouldPromptNewChatWith(h, chatFlags) : false,
        active: runtime.active,
        queuedNewChat: !!runtime.queuedNewChat,
        appReady: runtime.appReady,
        openers: {
            welcome: typeof _openers.welcome === 'function',
            newChat: typeof _openers.newChat === 'function',
        },
        target: activeTargetOf(h),
        inherited: inheritedOf(h),
    };
}

/* ------------------------------------------------------------------ 7. Host-Bound API Factory */

/** Create the host-bound `api.*` surface for `index.js`. */
export function createOnboardingApi(getHost, getApi, { self = null } = {}) {
    return {
        ONBOARDING: self,
        ONBOARDING_VERSION,
        DEFAULT_ONBOARDING,
        MAX_SIBLING_CANDIDATES,
        MAX_SIBLING_FILE_BYTES,
        SIBLING_PROBE_CONCURRENCY,
        CARRY_OVER_SECTIONS,
        CARRY_OVER_SECTION_KEYS,
        FRESH_SETUP_OVERRIDE_KEYS,
        defaultOnboardingSettings,
        normalizeOnboardingSettings,
        isSafeChatFileRef,
        shouldPromptNewChat: (m, s, opts = {}) => {
            const h = getHost();
            const o = isPlain(opts) ? opts : {};
            return shouldPromptNewChat(m, s, Object.assign({}, o, {
                defaults: o.defaults !== undefined ? o.defaults : h.defaults,
                stripSettingsSecrets: o.stripSettingsSecrets !== undefined ? o.stripSettingsSecrets : h.stripSettingsSecrets,
            }));
        },
        sanitizeSettingsOverride: (raw, opts = {}) => {
            const h = getHost();
            const o = isPlain(opts) ? opts : {};
            return sanitizeSettingsOverride(raw, Object.assign({}, o, {
                defaults: o.defaults !== undefined ? o.defaults : h.defaults,
                settings: o.settings !== undefined ? o.settings : safeS(h),
                rawSettings: o.rawSettings !== undefined ? o.rawSettings : safeRawS(h),
                stripSettingsSecrets: o.stripSettingsSecrets !== undefined ? o.stripSettingsSecrets : h.stripSettingsSecrets,
            }));
        },
        registerOnboardingOpeners,
        getOnboardingOpeners,
        resetOnboardingRuntime,
        bindOnboardingEvents: (c, et) => bindOnboardingEventsWith(getHost, getApi, c, et),
        onAppReady: () => onAppReadyWith(getHost, getApi),
        onChatCreated: opts => onChatCreatedWith(getHost, getApi, opts),
        markWelcomeSeen: opts => markWelcomeSeenWith(getHost(), opts),
        setOnboardingSettings: patch => setOnboardingSettingsWith(getHost(), patch),
        markNewChatPrompted: opts => markNewChatPromptedWith(getHost(), opts),
        openWelcomeWalkthrough(opts) {
            return openWelcomeWalkthroughWith(getHost, getApi, this, opts);
        },
        openNewChatSetup(opts) {
            return openNewChatSetupWith(getHost, getApi, this, opts);
        },
        onboardingStatus: () => onboardingStatusWith(getHost()),
        listSiblingChats: opts => listSiblingChatsWith(getHost(), opts),
        inspectSiblingChat: (ref, opts) => inspectSiblingChatWith(getHost(), ref, opts),
        applySiblingCarryOver: (ref, opts) => applySiblingCarryOverWith(getHost(), ref, opts),
        applyFreshChatSetup: (patch, opts) => applyFreshChatSetupWith(getHost(), patch, opts),
    };
}

// Zero-AI-call guided onboarding popups:
//   1. openWelcomeWalkthrough — 6-step first-run walkthrough (global settings only)
//   2. openNewChatSetup       — same-card sibling-chat carry-over & fresh chat setup
//
// Deliberately does NOT import ui.js or ui-settings.js (statically or dynamically)
// to keep the ESM import graph strictly acyclic. Callers pass { onOpenManager, onSync }.

import { esc } from './engine.js';
import { hasOwn, isPlain, isBadKey, containsArcPremise } from './phone-interactions.js';
import {
    ONBOARDING_VERSION,
    DEFAULT_ONBOARDING,
    CARRY_OVER_SECTIONS,
    FRESH_SETUP_OVERRIDE_KEYS,
    normalizeOnboardingSettings,
} from './onboarding.js';
import { STYLE_DIALS, STYLE_DEFAULTS } from './style.js';
import { CLIMATES } from './weather.js';
import { OPT_IN_APPS, normalizeOptInMap } from './phone-extra-apps.js';
import { DEFAULT_PHONE_LOOK, THEME_PACKS, isExternalFontsEnabled } from './phone-theme.js';
import { DEFAULT_PHOTO_CALLBACKS, normalizeCallbackSettings } from './photo-callbacks.js';
import {
    DEFAULT_POV_HANDOFF,
    POV_HANDOFF_TIERS,
    normalizePovHandoffSettings,
    isNarrativeEligible,
} from './narrative-handoff.js';
import { defaultIntegrationSettings } from './integrations.js';
import { AI_TIERS, TIER_META, CALL_KIND_LIST } from './budget.js';
import {
    API_MIX_PRESETS,
    API_MIX_PRESET_KEYS,
    previewApiMixPreset as previewApiMixPresetRaw,
    hasItemChanged,
    summarizeValue,
    isForbiddenSettingPath,
} from './ai-propose.js';
import { KITS } from './appkits.js';
import {
    tip,
    bindTooltips,
    resetBtn,
    getByPath,
    setByPath,
    valuesEqual,
    captureUiState,
    restoreUiState,
} from './ui-helpers.js';
import { STUDIO_HUBS, parseJump, containsPathSpoiler } from './ui-studio.js';
import { readMem, readSettings, safeProseText, safeErrorText, safeToast } from './ui-propose.js';
import { openSeriesCarry } from './ui-series.js';
import { openStorySetup } from './ui-setup.js';

/* ------------------------------------------------------------------ Constants */

const REDACTED_TEXT = '[Hidden — spoiler-safe mystery]';
const MAX_CLOCK_DAY = 1_000_000;
const MAX_PREVIEW_ROWS = 40;
const DEFAULT_INTEGRATIONS = defaultIntegrationSettings();
const POV_HANDOFF_PREFIX = 'narrator.povHandoff.';
const PHOTO_CB_PREFIX = 'photos.callbacks.';

export const WELCOME_STEPS = Object.freeze([
    Object.freeze({ id: 'welcome', num: 1, icon: '👋', label: 'Welcome & Surfaces', short: 'Welcome' }),
    Object.freeze({ id: 'api', num: 2, icon: '🤖', label: 'API Tiers & Token Control', short: 'API & Tokens' }),
    Object.freeze({ id: 'story', num: 3, icon: '🎭', label: 'Storytelling, POV & Handoff', short: 'Story & POV' }),
    Object.freeze({ id: 'display', num: 4, icon: '📱', label: 'Display, Fonts & Integrations', short: 'Display & Sync' }),
    Object.freeze({ id: 'explore', num: 5, icon: '🧭', label: 'Features to Explore', short: 'Explore' }),
    Object.freeze({ id: 'ready', num: 6, icon: '✅', label: 'Ready to Start', short: 'Ready' }),
]);

const CLIMATE_OPTIONS = Object.freeze([
    Object.freeze(['auto', 'Auto (guess from location)']),
    ...Object.entries(CLIMATES).map(([k, v]) => Object.freeze([k, (v && v.label) || k])),
]);
const WEATHER_UNIT_OPTIONS = Object.freeze([
    Object.freeze(['C', 'Celsius (°C)']),
    Object.freeze(['F', 'Fahrenheit (°F)']),
]);
const PERSPECTIVE_OPTIONS = STYLE_DIALS.perspective.options;
const NARRATOR_OPTIONS = STYLE_DIALS.narrator.options;
const POV_TIER_LABELS = Object.assign(Object.create(null), {
    now: 'Immediate — now (strongest voice)',
    world: 'World / dynamics',
    static: 'Static rules (cache-friendly)',
});

const TIER_SOURCE_LABELS = Object.assign(Object.create(null), {
    inherit: 'Inherit default',
    main: 'Same as chat',
    profile: 'Connection profile',
    custom: 'Custom endpoint',
});

const SKIP_REASON_LABELS = Object.assign(Object.create(null), {
    'apps-unavailable': 'split apps file unavailable',
    empty: 'nothing to copy',
    'not-available': 'not present in source chat',
    unchanged: 'already matches this chat',
    'no-changes': 'already matches this chat',
    'not-selected': 'not selected',
});

const CORE_CORRUPT_WARN_RE = /^Skipped \d+ unreadable sibling chat files?\.$/;
const CORE_TOOLARGE_WARN_RE = /^Skipped \d+ sibling chat files? exceeding the 8 MB limit\.$/;
const PATH_TO_CAP_KIND = new Map(
    CALL_KIND_LIST
        .filter(km => km && typeof km.settingsPath === 'string' && km.settingsPath && typeof km.key === 'string' && km.key && !isBadKey(km.key))
        .map(km => [km.settingsPath, km.key]),
);

const SECTION_BY_KEY = Object.create(null);
for (const sec of CARRY_OVER_SECTIONS) SECTION_BY_KEY[sec.key] = sec;

const OPT_IN_BY_ID = Object.create(null);
for (const app of OPT_IN_APPS) OPT_IN_BY_ID[app.id] = app;

const HUB_CHAT_ONLY = Object.create(null);
for (const h of STUDIO_HUBS) HUB_CHAT_ONLY[h.id] = !!h.chatOnly;

const WELCOME_SETTING_SPECS = Object.assign(Object.create(null), {
    'ai.pauseBackground': {
        kind: 'boolean',
        label: 'Pause background AI',
        fallback: false,
        step: 'welcome',
    },
    'ai.auto': {
        kind: 'boolean',
        label: 'Auto-expand new <phone> tags',
        fallback: true,
        step: 'api',
    },
    'style.perspective': {
        kind: 'enum',
        label: 'Perspective',
        options: PERSPECTIVE_OPTIONS,
        fallback: STYLE_DEFAULTS.perspective,
        step: 'story',
    },
    'style.narrator': {
        kind: 'enum',
        label: 'Narrator',
        options: NARRATOR_OPTIONS,
        fallback: STYLE_DEFAULTS.narrator,
        step: 'story',
    },
    'style.strictPov': {
        kind: 'boolean',
        label: 'Strict POV firewall',
        fallback: !!STYLE_DEFAULTS.strictPov,
        step: 'story',
    },
    'narrator.inject': {
        kind: 'boolean',
        label: 'Teach narrator the <phone> tag',
        fallback: true,
        step: 'story',
    },
    'narrator.povHandoff.enabled': {
        kind: 'boolean',
        label: 'Narrator voice & POV handoff',
        fallback: DEFAULT_POV_HANDOFF.enabled,
        step: 'story',
    },
    'narrator.povHandoff.phoneComms': {
        kind: 'boolean',
        label: 'Phone Comms voice handoff',
        fallback: DEFAULT_POV_HANDOFF.phoneComms,
        step: 'story',
    },
    'web.rawSecrets': {
        kind: 'boolean',
        label: 'Send raw secrets & mystery truths',
        fallback: false,
        step: 'story',
    },
    'phoneLook.externalFonts': {
        kind: 'boolean',
        label: 'Load external Google Fonts',
        fallback: DEFAULT_PHONE_LOOK.externalFonts !== false,
        step: 'display',
    },
    'photos.callbacks.enabled': {
        kind: 'boolean',
        label: 'Photo-bank callbacks',
        fallback: DEFAULT_PHOTO_CALLBACKS.enabled,
        step: 'display',
    },
    'integrations.bunnymo.enabled': {
        kind: 'boolean',
        label: 'BunnyMo / CarrotKernel',
        fallback: !!(DEFAULT_INTEGRATIONS.bunnymo && DEFAULT_INTEGRATIONS.bunnymo.enabled),
        step: 'display',
    },
    'integrations.des.enabled': {
        kind: 'boolean',
        label: 'Doom’s Enhancement Suite (DES)',
        fallback: !!(DEFAULT_INTEGRATIONS.des && DEFAULT_INTEGRATIONS.des.enabled),
        step: 'display',
    },
    'onboarding.newChatPrompt': {
        kind: 'boolean',
        label: 'Auto-show new-chat setup',
        fallback: DEFAULT_ONBOARDING.newChatPrompt,
        globalOnly: true,
        step: 'display',
    },
});
const WELCOME_SETTING_KEYS = Object.freeze(Object.keys(WELCOME_SETTING_SPECS));

const STEP_SETTING_KEYS = Object.assign(Object.create(null), {
    welcome: ['ai.pauseBackground'],
    api: ['ai.auto', 'ai.pauseBackground'],
    story: [
        'style.perspective', 'style.narrator', 'style.strictPov',
        'narrator.inject', 'narrator.povHandoff.enabled', 'narrator.povHandoff.phoneComms',
        'web.rawSecrets',
    ],
    display: [
        'phoneLook.externalFonts', 'photos.callbacks.enabled',
        'integrations.bunnymo.enabled', 'integrations.des.enabled',
        'onboarding.newChatPrompt',
    ],
    explore: [],
    ready: [],
});

const FRESH_SETTING_SPECS = Object.assign(Object.create(null), {
    'weather.climate': { kind: 'enum', options: CLIMATE_OPTIONS, fallback: 'auto', label: 'Climate' },
    'weather.units': { kind: 'enum', options: WEATHER_UNIT_OPTIONS, fallback: 'C', label: 'Weather units' },
    'weather.autoWeatherAlerts': { kind: 'boolean', fallback: false, label: 'Auto weather broadcast alerts' },
    'style.perspective': { kind: 'enum', options: PERSPECTIVE_OPTIONS, fallback: STYLE_DEFAULTS.perspective, label: 'Perspective' },
    'style.narrator': { kind: 'enum', options: NARRATOR_OPTIONS, fallback: STYLE_DEFAULTS.narrator, label: 'Narrator' },
    'style.strictPov': { kind: 'boolean', fallback: !!STYLE_DEFAULTS.strictPov, label: 'Strict POV firewall' },
    'narrator.povHandoff.enabled': { kind: 'boolean', fallback: DEFAULT_POV_HANDOFF.enabled, label: 'Narrator voice & POV handoff' },
    'narrator.povHandoff.tier': {
        kind: 'enum',
        options: POV_HANDOFF_TIERS.map(t => [t, POV_TIER_LABELS[t] || t]),
        fallback: DEFAULT_POV_HANDOFF.tier,
        label: 'POV handoff injection tier',
    },
    'narrator.povHandoff.phoneComms': { kind: 'boolean', fallback: DEFAULT_POV_HANDOFF.phoneComms, label: 'Phone Comms voice handoff' },
    'ai.auto': { kind: 'boolean', fallback: true, label: 'Auto-expand new <phone> tags' },
    'ai.pauseBackground': { kind: 'boolean', fallback: false, label: 'Pause background AI' },
    'photos.callbacks.enabled': { kind: 'boolean', fallback: DEFAULT_PHOTO_CALLBACKS.enabled, label: 'Photo-bank callbacks' },
});
const FRESH_KEY_SET = new Set(FRESH_SETUP_OVERRIDE_KEYS);

const EXPLORE_ITEMS = Object.freeze([
    Object.freeze({
        id: 'cast',
        icon: '👤',
        title: 'Cast & Narrative / Txt Voice',
        desc: 'Edit profiles, spoken voice, demeanor, POV-only interiority, and Txt Voice, with optional lorebook and BunnyMo AI fill.',
        actions: Object.freeze([
            Object.freeze({ label: 'Open in Studio →', jump: 'cast:cast', chatOnly: true }),
        ]),
    }),
    Object.freeze({
        id: 'plot',
        icon: '🧩',
        title: 'Plot Arcs & seeding',
        desc: 'Track multi-stage arcs, locked plot lines, timelines, mysteries, and subtle peripheral seed surfaces across phone apps.',
        actions: Object.freeze([
            Object.freeze({ label: 'Open in Studio →', jump: 'plot:quests', chatOnly: true }),
        ]),
    }),
    Object.freeze({
        id: 'immersion',
        icon: '🕵️',
        title: 'Immersion (Snooping, Burners, Alerts & Clues)',
        desc: 'Borrowed-phone snooping with audit logs, dual-SIM burner lines, emergency broadcast alerts, and the clues tray.',
        actions: Object.freeze([
            Object.freeze({ label: 'Open in Studio →', jump: 'plot:immersion', chatOnly: true }),
        ]),
    }),
    Object.freeze({
        id: 'themes',
        icon: '🖌',
        title: `4-Tier Theming & ${OPT_IN_APPS.length} Opt-In Apps`,
        desc: 'Layer Global, card/group, chat, and per-phone themes and era packs, plus Wallet, Maps, Voice Memos, Music, and Clock.',
        actions: Object.freeze([
            Object.freeze({ label: 'Open in Studio →', jump: 'apps:themes', chatOnly: true }),
            Object.freeze({ label: 'Opt-in apps →', jump: 'apps:apps:__optin', chatOnly: true }),
        ]),
    }),
    Object.freeze({
        id: 'apps',
        icon: '📲',
        title: `Custom App Studio & ${KITS.length} App Kits`,
        desc: `Build sandboxed custom apps or spin up ${KITS.length} ready-made kits (board, arcade, shop, wiki, tracker, bookings) with scoped permissions.`,
        actions: Object.freeze([
            Object.freeze({ label: 'Open in Studio →', jump: 'apps:apps', chatOnly: true }),
        ]),
    }),
    Object.freeze({
        id: 'media',
        icon: '🎨',
        title: 'Media Library & Storage Health',
        desc: 'Organize chat and shared library pictures, run duplicate/orphan audits, safe migrations, ZIP exports, and rolling backup checks.',
        actions: Object.freeze([
            Object.freeze({ label: 'Open in Studio →', jump: 'apps:images', chatOnly: true }),
            Object.freeze({ label: 'Storage Health →', jump: 'apps:images:storage', chatOnly: true }),
        ]),
    }),
    Object.freeze({
        id: 'series',
        icon: '📖',
        title: 'Multi-Book Series Carry-Forward',
        desc: 'Export, inspect, and import clean book-to-book JSON snapshots with permanent cast UIDs, world, themes, arcs, and apps.',
        actions: Object.freeze([
            Object.freeze({ label: 'Open Series Carry-Forward →', jump: 'series', chatOnly: false }),
        ]),
    }),
]);

const JUMP_ALLOWLIST = Object.assign(Object.create(null), {
    'settings:costs:routing': { kind: 'studio', route: parseJump('settings:costs:routing'), chatOnly: false },
    'settings:api': { kind: 'studio', route: parseJump('settings:api'), chatOnly: false },
    'cast:cast': { kind: 'studio', route: Object.assign(parseJump('cast:cast'), { charTab: 'identity' }), chatOnly: !!HUB_CHAT_ONLY.cast },
    'plot:quests': { kind: 'studio', route: parseJump('plot:quests'), chatOnly: !!HUB_CHAT_ONLY.plot },
    'plot:immersion': { kind: 'studio', route: parseJump('plot:immersion'), chatOnly: !!HUB_CHAT_ONLY.plot },
    'apps:themes': { kind: 'studio', route: parseJump('apps:themes'), chatOnly: !!HUB_CHAT_ONLY.apps },
    'apps:apps:__optin': { kind: 'studio', route: parseJump('apps:apps:__optin'), chatOnly: !!HUB_CHAT_ONLY.apps },
    'apps:apps': { kind: 'studio', route: parseJump('apps:apps'), chatOnly: !!HUB_CHAT_ONLY.apps },
    'apps:images': { kind: 'studio', route: parseJump('apps:images'), chatOnly: !!HUB_CHAT_ONLY.apps },
    'apps:images:storage': { kind: 'studio', route: parseJump('apps:images:storage'), chatOnly: !!HUB_CHAT_ONLY.apps },
    series: { kind: 'series', route: null, chatOnly: false },
});

let _obSeq = 0;
const _activeSyncHooks = new Set();

/** Notify any open onboarding popup after a settings sync or chat switch (0 AI calls). */
export function syncOnboardingPopups() {
    for (const fn of [..._activeSyncHooks]) {
        try { fn(); } catch (_e) { /* ignore */ }
    }
}

/* ------------------------------------------------------------------ Helpers */

const stCtx = () => {
    try {
        return (typeof SillyTavern !== 'undefined' && SillyTavern && typeof SillyTavern.getContext === 'function')
            ? SillyTavern.getContext()
            : null;
    } catch (_e) {
        return null;
    }
};

const isSafeKey = k => typeof k === 'string' && k.length > 0 && !isBadKey(k);
const isSafePath = p => typeof p === 'string' && p.length > 0 && p.split('.').every(isSafeKey);
const scalarStr = (v, fb = '') => {
    if (typeof v === 'string') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    return fb;
};
const safeInt = v => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return 0;
    return Math.floor(v);
};
const safeCall = (fn, ...args) => {
    if (typeof fn !== 'function') return undefined;
    try { return fn(...args); } catch (_e) { return undefined; }
};
const makeId = (pfx, key) => `${pfx}-${String(key || '').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
const optHtml = (v, cur, label) => {
    const sv = scalarStr(v);
    return `<option value="${esc(sv)}" ${scalarStr(cur) === sv ? 'selected' : ''}>${esc(scalarStr(label))}</option>`;
};
const obFld = (id, caption, control, extras = '', { cls = '', after = '' } = {}) => {
    const ctrl = String(control).replace(/^(\s*<(?:input|select|textarea)\b)/i, `$1 id="${esc(id)}"`);
    return `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><label for="${esc(id)}">${caption}</label>${extras ? ' ' + extras : ''}</div>${ctrl}${after}</div>`;
};
const obChk = (id, input, caption, extras = '', { cls = '' } = {}) => {
    const ctrl = String(input).replace(/^(\s*<input\b)/i, `$1 id="${esc(id)}"`);
    return `<div class="phx-chk${cls ? ' ' + cls : ''}"><label class="checkbox_label" for="${esc(id)}">${ctrl} <span>${caption}</span></label>${extras ? ' ' + extras : ''}</div>`;
};
const obResetBtn = (path, label = '', disabled = false) => {
    const html = resetBtn(path, label);
    return disabled ? html.replace(/^<button\b/i, '<button disabled') : html;
};

function focusAndScroll(box, focusSel, { resetScroll = false } = {}) {
    if (!box || typeof box !== 'object') return;
    if (resetScroll) {
        if ('scrollTop' in box) box.scrollTop = 0;
        const body = typeof box.querySelector === 'function' ? box.querySelector('.phx-ob-body') : null;
        if (body && 'scrollTop' in body) body.scrollTop = 0;
        const scroller = typeof box.closest === 'function' ? box.closest('.popup-content, .popup-body, dialog, .popup') : null;
        if (scroller && 'scrollTop' in scroller) scroller.scrollTop = 0;
    }
    const sels = Array.isArray(focusSel) ? focusSel : (focusSel ? [focusSel] : []);
    if (!sels.length || typeof box.querySelector !== 'function') return;
    for (const sel of sels) {
        if (!sel) continue;
        let el = null;
        try { el = box.querySelector(sel); } catch (_e) { el = null; }
        if (el && !el.disabled && typeof el.focus === 'function') {
            try { el.focus({ preventScroll: true }); } catch (_e) { try { el.focus(); } catch (_e2) { /* */ } }
            return;
        }
    }
}

function nextTabIndexForKey(e, count, curIdx) {
    if (!e || count <= 0) return -1;
    let next = -1;
    if (e.key === 'ArrowRight') next = (curIdx + 1) % count;
    else if (e.key === 'ArrowLeft') next = (curIdx - 1 + count) % count;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = count - 1;
    if (next < 0) return -1;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    return next;
}

function readEpoch(api) {
    const ep = api && api.state ? api.state.chatEpoch : 0;
    return (typeof ep === 'number' && Number.isFinite(ep)) ? ep : 0;
}

function readChatId(api) {
    const m = readMem(api);
    if (m && m.chatId != null && m.chatId !== '') return String(m.chatId);
    const M = api && api.state ? api.state.memory : null;
    if (M && M.chatId != null && M.chatId !== '') return String(M.chatId);
    return '';
}

function ensureMigrated(api) {
    if (api && typeof api.S === 'function') {
        try { return api.S(); } catch (_e) { return null; }
    }
    return null;
}

function readRawSettings(api, { allowFallback = false, forWrite = false, key = '' } = {}) {
    ensureMigrated(api);
    if (api && typeof api.rawSettings === 'function') {
        try {
            const raw = api.rawSettings();
            if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
        } catch (_e) { /* fail closed */ }
        return null;
    }
    if (allowFallback) {
        const m = readMem(api);
        if (m) {
            if (forWrite) return null;
            if (api && api.state && api.state.settingsScope === 'chat') return null;
            if (key) {
                if (isKeyOverridden(api, key)) return null;
            } else {
                return null;
            }
        }
        const s = readSettings(api);
        if (s && typeof s === 'object' && !Array.isArray(s)) return s;
    }
    return null;
}

function isOnboardingKey(key) {
    return key === 'onboarding' || String(key || '').startsWith('onboarding.');
}

function isKeyOverridden(api, key) {
    if (!key || isOnboardingKey(key)) return false;
    const m = readMem(api);
    if (!m) return false;
    if (api && typeof api.isOverridden === 'function') {
        try { return !!api.isOverridden(key); } catch (_e) { return false; }
    }
    const parts = String(key).split('.').filter(Boolean);
    if (!parts.length || parts.some(p => !isSafeKey(p))) return false;
    if (api && typeof api.ovHas === 'function') {
        try { return !!api.ovHas(parts); } catch (_e) { return false; }
    }
    let cur = isPlain(m.settingsOverride) ? m.settingsOverride : null;
    for (const p of parts) {
        if (!isPlain(cur) || !hasOwn(cur, p)) return false;
        cur = cur[p];
    }
    return true;
}

function defaultForKey(api, key, spec) {
    const defs = (api && api.DEFAULTS && typeof api.DEFAULTS === 'object') ? api.DEFAULTS : null;
    if (defs) {
        const dv = getByPath(defs, key);
        if (dv !== undefined) return dv;
    }
    if (key.startsWith(POV_HANDOFF_PREFIX)) {
        const pk = key.slice(POV_HANDOFF_PREFIX.length);
        if (hasOwn(DEFAULT_POV_HANDOFF, pk)) return DEFAULT_POV_HANDOFF[pk];
    }
    if (key.startsWith(PHOTO_CB_PREFIX)) {
        const ck = key.slice(PHOTO_CB_PREFIX.length);
        if (hasOwn(DEFAULT_PHOTO_CALLBACKS, ck)) return DEFAULT_PHOTO_CALLBACKS[ck];
    }
    if (key.startsWith('onboarding.')) {
        const ok = key.slice(11);
        if (hasOwn(DEFAULT_ONBOARDING, ok)) return DEFAULT_ONBOARDING[ok];
    }
    if (key === 'phoneLook.externalFonts') return DEFAULT_PHONE_LOOK.externalFonts !== false;
    return spec ? spec.fallback : undefined;
}

function normalizeSettingVal(src, api, key, spec) {
    const def = defaultForKey(api, key, spec);
    if (key === 'onboarding.newChatPrompt') {
        return normalizeOnboardingSettings(src && typeof src === 'object' ? src.onboarding : undefined).newChatPrompt;
    }
    if (key === 'phoneLook.externalFonts') {
        const raw = src ? getByPath(src, key) : undefined;
        return raw === undefined ? isExternalFontsEnabled(def) : isExternalFontsEnabled(raw);
    }
    if (key === 'weather.autoWeatherAlerts') {
        const raw = src ? getByPath(src, key) : undefined;
        return raw === undefined ? def === true : raw === true;
    }
    if (key.startsWith(PHOTO_CB_PREFIX)) {
        const ck = key.slice(PHOTO_CB_PREFIX.length);
        const norm = normalizeCallbackSettings(src && src.photos ? src.photos.callbacks : undefined);
        if (hasOwn(norm, ck)) return norm[ck];
    }
    if (key.startsWith(POV_HANDOFF_PREFIX)) {
        const pk = key.slice(POV_HANDOFF_PREFIX.length);
        const norm = normalizePovHandoffSettings(src && src.narrator ? src.narrator.povHandoff : undefined);
        if (hasOwn(norm, pk)) return norm[pk];
    }
    const raw = src ? getByPath(src, key) : undefined;
    if (spec && spec.kind === 'boolean') {
        return raw === undefined ? !!def : !!raw;
    }
    if (spec && spec.kind === 'enum') {
        const opts = Array.isArray(spec.options) ? spec.options : [];
        if (typeof raw === 'string' && opts.some(o => o[0] === raw)) return raw;
        if (typeof def === 'string' && opts.some(o => o[0] === def)) return def;
        return opts.length ? opts[0][0] : '';
    }
    return raw === undefined ? def : raw;
}

function formatSettingVal(spec, val) {
    if (spec && spec.kind === 'boolean') return val ? 'On' : 'Off';
    if (spec && spec.kind === 'enum' && Array.isArray(spec.options)) {
        const hit = spec.options.find(o => o[0] === val);
        if (hit) return hit[1];
    }
    if (val === null || val === undefined || val === '') return '(unset)';
    return String(val);
}

function hasSpoiler(m, text) {
    const raw = scalarStr(text);
    if (!raw || !m) return false;
    try {
        return !!(containsPathSpoiler(m, raw, { includeSecretNames: true }) || containsArcPremise(m, raw));
    } catch (_e) {
        return true;
    }
}

function displayText(m, text, s) {
    const raw = scalarStr(text);
    if (!raw) return '';
    if (hasSpoiler(m, raw)) return REDACTED_TEXT;
    try {
        const out = safeProseText(m, raw, s);
        return hasSpoiler(m, out) ? REDACTED_TEXT : out;
    } catch (_e) {
        return REDACTED_TEXT;
    }
}

function errorText(m, text, s, fallback = 'Operation failed.') {
    const raw = scalarStr(text) || fallback;
    if (!raw) return '';
    if (hasSpoiler(m, raw)) return REDACTED_TEXT;
    try {
        const out = safeErrorText(m, raw, s);
        return hasSpoiler(m, out) ? REDACTED_TEXT : out;
    } catch (_e) {
        return fallback;
    }
}

function errMsgOf(err, fallback) {
    if (err && typeof err === 'object') {
        const msg = scalarStr(err.message);
        if (msg) return msg;
    }
    return scalarStr(err) || fallback;
}

function emitToast(level, msg, api, opts = {}) {
    const raw = scalarStr(msg);
    if (!raw) return;
    const o = isPlain(opts) ? opts : {};
    const liveM = readMem(api);
    const m = o.mem !== undefined ? o.mem : liveM;
    const s = o.settings !== undefined ? o.settings : readSettings(api);
    const isErr = level === 'error' || o.isError === true;
    let clean = isErr
        ? errorText(m, raw, s, o.fallback || 'Operation failed.')
        : displayText(m, raw, s);
    if (clean && liveM && liveM !== m && (hasSpoiler(liveM, raw) || hasSpoiler(liveM, clean))) {
        clean = REDACTED_TEXT;
    }
    if (!clean) return;
    const tOpts = {};
    if (o.timeOut != null) tOpts.timeOut = o.timeOut;
    if (o.isError === true) tOpts.isError = true;
    try { safeToast(level, clean, api, tOpts); } catch (_e) { /* ignore toast failure */ }
}

function fmtDateUtc(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '';
    try { return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'; }
    catch (_e) { return ''; }
}

function setNoAssistAttr(el) {
    if (!el) return;
    if (typeof el.setAttribute === 'function') {
        try { el.setAttribute('data-no-assist', '1'); } catch (_e) { /* */ }
    } else if (el.dataset) {
        el.dataset.noAssist = '1';
    }
}

function makeAbortController() {
    if (typeof AbortController !== 'function') return null;
    try { return new AbortController(); } catch (_e) { return null; }
}

function abortQuietly(ctrl) {
    if (!ctrl || !ctrl.signal || ctrl.signal.aborted) return;
    try { ctrl.abort(); } catch (_e) { /* */ }
}

function isAbortLike(err, ctrl) {
    if (ctrl && ctrl.signal && ctrl.signal.aborted) return true;
    return !!(err && (err.name === 'AbortError' || err.aborted === true));
}

function runSyncHook(api, onSync) {
    if (typeof onSync === 'function') { safeCall(onSync); return; }
    if (api && typeof api.syncSettingsUi === 'function') safeCall(() => api.syncSettingsUi());
}

function updateNewChatPrompt(api, next, onSync, syncToken = null) {
    const want = next === true;
    if (api && typeof api.setOnboardingSettings === 'function') {
        const before = typeof syncToken === 'function' ? safeCall(syncToken) : null;
        let res;
        try {
            res = api.setOnboardingSettings({ newChatPrompt: want });
        } catch (err) {
            return { ok: false, error: errMsgOf(err, 'Could not update onboarding setting.') };
        }
        if (res && res.ok === false) return res;
        const alreadySynced = !!(res && res.changed === true);
        if (typeof syncToken === 'function' && before !== null && before !== undefined) {
            if (safeCall(syncToken) === before) runSyncHook(api, onSync);
        } else if (typeof onSync === 'function') {
            if (!(alreadySynced && onSync === api.syncSettingsUi)) runSyncHook(api, onSync);
        } else if (!alreadySynced) {
            runSyncHook(api, null);
        }
        return res || { ok: true };
    }
    const raw = readRawSettings(api, { allowFallback: true, forWrite: true, key: 'onboarding.newChatPrompt' });
    if (!raw) return { ok: false, error: 'Global settings are unavailable.' };
    const cur = normalizeOnboardingSettings(raw.onboarding);
    raw.onboarding = Object.assign({}, cur, { newChatPrompt: want });
    if (api && typeof api.saveSettings === 'function') safeCall(() => api.saveSettings());
    runSyncHook(api, onSync);
    return { ok: true, changed: cur.newChatPrompt !== want, onboarding: Object.assign({}, raw.onboarding) };
}

function applyGlobalSideEffects(key, api, { onSync = null, onPhoneLookChange = null } = {}) {
    if (/^(narrator|style|web)\./.test(key)) {
        if (api && typeof api.refreshQueueUi === 'function') {
            safeCall(() => api.updateInjection?.({ skipBadge: true }));
            safeCall(() => api.refreshQueueUi());
        } else {
            safeCall(() => api?.updateInjection?.());
        }
    }
    if (key === 'phoneLook.externalFonts' || /^phoneLook\./.test(key)) {
        safeCall(() => api?.rebuildEngine?.());
        safeCall(() => api?.decorateAll?.());
        safeCall(() => api?.refreshPopout?.({ persist: false, skipBacklog: true }));
        if (typeof onPhoneLookChange === 'function') safeCall(onPhoneLookChange, key);
    }
    if (key === 'ai.pauseBackground' || key.startsWith(POV_HANDOFF_PREFIX)) {
        safeCall(() => api?.redrawBudget?.());
    }
    if (key === 'ai.pauseBackground') {
        safeCall(() => api?.updateBadge?.({ persist: false }));
    }
    runSyncHook(api, onSync);
}

function withGlobalScope(api, fn) {
    const st = api && api.state && typeof api.state === 'object' ? api.state : null;
    const hadScope = !!(st && (st.settingsScope === 'chat' || st.settingsScope === 'global'));
    const prev = hadScope ? st.settingsScope : undefined;
    const epoch0 = readEpoch(api);
    const mem0 = readMem(api);
    const restore = () => {
        if (!hadScope) return;
        const curMem = readMem(api);
        if (st.settingsScope === 'global' && readEpoch(api) === epoch0 && curMem === mem0 && (prev !== 'chat' || !!curMem)) {
            st.settingsScope = prev;
        }
    };
    if (hadScope) st.settingsScope = 'global';
    let res;
    try {
        res = fn();
    } catch (err) {
        restore();
        throw err;
    }
    if (res && (typeof res === 'object' || typeof res === 'function') && typeof res.then === 'function') {
        return Promise.resolve(res).then(
            val => { restore(); return val; },
            err => { restore(); throw err; },
        );
    }
    restore();
    return res;
}

function clickPopupCloseButton(box, affirmative) {
    const dlg = (box && typeof box.closest === 'function') ? box.closest('dialog, .popup') : null;
    if (!dlg || typeof dlg.querySelector !== 'function') return false;
    const order = affirmative
        ? ['.popup-button-ok', '.popup-button-close', '.popup-button-cancel']
        : ['.popup-button-close', '.popup-button-cancel', '.popup-button-ok'];
    for (const sel of order) {
        const list = typeof dlg.querySelectorAll === 'function' ? dlg.querySelectorAll(sel) : [dlg.querySelector(sel)];
        for (const btn of list) {
            if (btn && !btn.disabled && typeof btn.click === 'function') {
                try { btn.click(); return true; } catch (_e) { /* try next */ }
            }
        }
    }
    return false;
}

function tryCompletePopupInstance(inst, c, affirmative, onAsyncReject = null) {
    if (!inst || typeof inst !== 'object') return false;
    try {
        let called = false;
        let ret;
        if (affirmative && typeof inst.completeAffirmative === 'function') {
            called = true;
            ret = inst.completeAffirmative();
        } else if (!affirmative && typeof inst.completeCancelled === 'function') {
            called = true;
            ret = inst.completeCancelled();
        } else if (typeof inst.complete === 'function') {
            const pr = c && c.POPUP_RESULT ? c.POPUP_RESULT : null;
            const code = affirmative
                ? (pr && pr.AFFIRMATIVE !== undefined ? pr.AFFIRMATIVE : 1)
                : (pr && pr.CANCELLED !== undefined ? pr.CANCELLED : null);
            called = true;
            ret = inst.complete(code);
        } else if (typeof inst.completeAffirmative === 'function') {
            called = true;
            ret = inst.completeAffirmative();
        }
        if (!called || ret === false) return false;
        if (ret && (typeof ret === 'object' || typeof ret === 'function') && typeof ret.then === 'function') {
            ret.then(
                val => { if (val === false && typeof onAsyncReject === 'function') onAsyncReject(); },
                () => { if (typeof onAsyncReject === 'function') onAsyncReject(); },
            );
        }
        return true;
    } catch (_e) { /* try DOM fallback */ }
    return false;
}

/** Request SillyTavern's active `callGenericPopup` dialog wrapping `box` to close cleanly. */
function requestPopupClose(box, popupRef, c, { affirmative = true, onFail = null, isClosed = null } = {}) {
    let settled = false;
    const handleAsyncReject = () => {
        if (settled) return;
        settled = true;
        if (typeof isClosed === 'function' && isClosed()) return;
        if (clickPopupCloseButton(box, affirmative)) return;
        if (typeof onFail === 'function') onFail();
    };
    if (tryCompletePopupInstance(popupRef, c, affirmative, handleAsyncReject)) return true;
    const list = c && c.Popup && c.Popup.util && Array.isArray(c.Popup.util.popups) ? c.Popup.util.popups : null;
    if (list && box) {
        for (let i = list.length - 1; i >= 0; i--) {
            const p = list[i];
            if (!p || typeof p !== 'object') continue;
            const owns = (p.content && typeof p.content.contains === 'function' && p.content.contains(box))
                || (p.dlg && typeof p.dlg.contains === 'function' && p.dlg.contains(box));
            if (owns && tryCompletePopupInstance(p, c, affirmative, handleAsyncReject)) return true;
        }
    }
    return clickPopupCloseButton(box, affirmative);
}

function launchAfterClose(fn, api, { checkResult = false, fallback = 'Could not open target view.', mem = undefined } = {}) {
    const reportResult = r => {
        if (checkResult && isPlain(r) && r.ok === false && !r.aborted && r.error) {
            emitToast('error', r.error, api, { fallback, mem });
        }
    };
    try {
        const res = fn();
        if (res && typeof res.then === 'function') {
            res.then(reportResult, err => emitToast('error', errMsgOf(err, fallback), api, { fallback, mem }));
        } else {
            reportResult(res);
        }
    } catch (err) {
        emitToast('error', errMsgOf(err, fallback), api, { fallback, mem });
    }
}

function readPresets(api) {
    const presets = (api && isPlain(api.API_MIX_PRESETS)) ? api.API_MIX_PRESETS : API_MIX_PRESETS;
    const rawKeys = (api && Array.isArray(api.API_MIX_PRESET_KEYS)) ? api.API_MIX_PRESET_KEYS : API_MIX_PRESET_KEYS;
    const keys = rawKeys.filter(k => isSafeKey(k) && hasOwn(presets, k) && isPlain(presets[k]));
    return { presets, keys };
}

function countPresetOverrides(api, preset) {
    if (!preset || !isPlain(preset) || !readMem(api)) return 0;
    const seen = new Set();
    let n = 0;
    const check = path => {
        if (seen.has(path)) return;
        seen.add(path);
        if (isKeyOverridden(api, path)) n++;
    };
    if (isPlain(preset.set)) {
        for (const p of Object.keys(preset.set)) {
            if (!isSafePath(p)) continue;
            check(p);
            const ck = PATH_TO_CAP_KIND.get(p);
            if (ck && isSafeKey(ck)) check(`ai.tokensByKind.${ck}`);
        }
    }
    if (isPlain(preset.tierByKind)) {
        for (const ck of Object.keys(preset.tierByKind)) {
            if (isSafeKey(ck)) check(`ai.tierByKind.${ck}`);
        }
    }
    return n;
}

function formatPreviewRow(it, m, s) {
    if (!it || typeof it !== 'object') return null;
    const key = scalarStr(it.key || it.id);
    if (key && isForbiddenSettingPath(key)) return null;
    const label = displayText(m, scalarStr(it.label) || key, s) || (key ? displayText(m, key, s) : '') || 'Setting';
    if (key === 'ai.tierByKind' && isPlain(it.proposed)) {
        const nowMap = isPlain(it.now) ? it.now : {};
        let diff = 0;
        for (const ck of Object.keys(it.proposed)) {
            if (isSafeKey(ck) && nowMap[ck] !== it.proposed[ck]) diff++;
        }
        return { key, label, from: 'current routing', to: `${diff} call kind${diff === 1 ? '' : 's'} updated` };
    }
    const fmt = v => {
        if (typeof v === 'boolean') return v ? 'On' : 'Off';
        if (v === null || v === undefined || v === '') return '(inherit / unset)';
        if (typeof v === 'string') {
            const scrubbed = displayText(m, v, s);
            if (scrubbed === REDACTED_TEXT) return REDACTED_TEXT;
            try { return displayText(m, summarizeValue(scrubbed), s); } catch (_e) { return scrubbed; }
        }
        try { return displayText(m, summarizeValue(v), s); }
        catch (_e) { return displayText(m, scalarStr(v) || '[value]', s) || '[value]'; }
    };
    return { key, label, from: fmt(it.now), to: fmt(it.proposed) };
}

function povTierOptions(s) {
    const nr = (s && typeof s === 'object' && s.narrator && typeof s.narrator === 'object') ? s.narrator : {};
    const num = (v, fb) => Math.max(0, (v != null && v !== '' && Number.isFinite(Number(v))) ? Number(v) : fb);
    const labels = Object.assign(Object.create(null), {
        now: `Immediate — now (depth ${num(nr.depth, 1)}, strongest voice)`,
        world: `World / dynamics (depth ${num(nr.worldDepth, 4)})`,
        static: `Static rules (depth ${num(nr.staticDepth, 6)}, cache-friendly)`,
    });
    return POV_HANDOFF_TIERS.map(t => [t, labels[t] || t]);
}

function readOnboardingStatus(api) {
    if (!api || typeof api.onboardingStatus !== 'function') return null;
    try {
        const st = api.onboardingStatus();
        return isPlain(st) ? st : null;
    } catch (_e) {
        return null;
    }
}

function normalizeInherited(raw) {
    const o = isPlain(raw) ? raw : {};
    const hasCardTheme = o.hasCardTheme === true;
    const rawPack = typeof o.cardThemePack === 'string' ? o.cardThemePack.trim() : '';
    const cardThemePack = (rawPack && isSafeKey(rawPack) && hasOwn(THEME_PACKS, rawPack)) ? rawPack : '';
    const cardAppSkinsCount = safeInt(o.cardAppSkinsCount);
    const cardOptInApps = isPlain(o.cardOptInApps) ? normalizeOptInMap(o.cardOptInApps) : {};
    return { hasCardTheme, cardThemePack, cardAppSkinsCount, cardOptInApps };
}

function readCardOptInMap(api, inherited, { allowFallback = true } = {}) {
    const fromInh = inherited && isPlain(inherited.cardOptInApps) ? normalizeOptInMap(inherited.cardOptInApps) : {};
    if (Object.keys(fromInh).length) return fromInh;
    if (allowFallback && api && typeof api.resolveOptInApps === 'function') {
        try {
            const r = api.resolveOptInApps('', { withSources: true, m: null });
            if (isPlain(r) && isPlain(r.enabled) && isPlain(r.sources)) {
                const out = {};
                for (const app of OPT_IN_APPS) {
                    if (r.sources[app.id] === 'card' && typeof r.enabled[app.id] === 'boolean') {
                        out[app.id] = r.enabled[app.id];
                    }
                }
                return out;
            }
        } catch (_e) { /* ignore */ }
    }
    return fromInh;
}

function eligiblePovOptions(m, s) {
    if (!isPlain(m) || !isPlain(m.cast)) return [];
    const out = [];
    for (const k of Object.keys(m.cast)) {
        if (!isSafeKey(k) || k !== k.trim() || !hasOwn(m.cast, k)) continue;
        const c = m.cast[k];
        if (!isPlain(c)) continue;
        if (c.pending === true || c.hideFromMe === true) continue;
        if (c.mystery && c.mystery.hideFromMe === true) continue;
        const kind = typeof c.kind === 'string' ? c.kind.trim().toLowerCase() : 'character';
        if (kind === 'entity' || kind === 'mystery') continue;
        if (!isNarrativeEligible(c, { id: k, allowDisabled: true })) continue;
        if (hasSpoiler(m, k)) continue;
        const rawName = scalarStr(c.name).trim() || k;
        const lbl = displayText(m, rawName, s);
        if (!lbl || lbl === REDACTED_TEXT) continue;
        out.push([k, lbl]);
    }
    out.sort((a, b) => a[1].localeCompare(b[1]));
    return out;
}

function sectionBadgeInfo(secKey, chat) {
    const counts = (chat && isPlain(chat.counts)) ? chat.counts : {};
    const avail = !!(chat && isPlain(chat.available) && chat.available[secKey] === true
        && !(secKey === 'apps' && chat.appsUnavailable === true));
    if (secKey === 'apps' && chat && chat.appsUnavailable === true) {
        return { avail: false, text: 'unavailable', warn: true };
    }
    if (!avail) return { avail: false, text: 'none', warn: false };
    if (secKey === 'settings') {
        const n = safeInt(counts.settingsOverrides);
        return { avail: true, text: n > 0 ? String(n) : 'available', warn: false };
    }
    if (secKey === 'themes') {
        const n = safeInt(counts.themeTotal);
        return { avail: true, text: n > 0 ? String(n) : 'available', warn: false };
    }
    if (secKey === 'optInApps') {
        const n = safeInt(counts.optInTotal);
        return { avail: true, text: n > 0 ? String(n) : 'available', warn: false };
    }
    if (secKey === 'world') {
        const n = safeInt(counts.worldTotal);
        const hid = safeInt(counts.hiddenHotlines);
        const base = n > 0 ? String(n) : 'available';
        return { avail: true, text: hid > 0 ? `${base} · ${hid} hidden` : base, warn: false };
    }
    if (secKey === 'cast') {
        const n = safeInt(counts.cast);
        const voices = safeInt(counts.narrativeVoices);
        const hid = safeInt(counts.hiddenCast);
        if (n === 0) return { avail: true, text: 'groups/networks', warn: false };
        const bits = [String(n)];
        if (voices > 0) bits.push(`${voices} voice${voices === 1 ? '' : 's'}`);
        if (hid > 0) bits.push(`${hid} hidden`);
        return { avail: true, text: bits.join(' · '), warn: false };
    }
    if (secKey === 'apps') {
        const n = safeInt(counts.appsTotal) || safeInt(counts.apps);
        return { avail: true, text: n > 0 ? String(n) : 'available', warn: false };
    }
    if (secKey === 'rules') {
        const n = safeInt(counts.rulesTotal);
        const hid = safeInt(counts.hiddenEvents);
        const base = n > 0 ? String(n) : 'available';
        return { avail: true, text: hid > 0 ? `${base} · ${hid} hidden` : base, warn: false };
    }
    return { avail: true, text: 'available', warn: false };
}

function chatSummaryChips(chat) {
    const counts = (chat && isPlain(chat.counts)) ? chat.counts : {};
    const avail = (chat && isPlain(chat.available)) ? chat.available : {};
    const chips = [];
    const ov = safeInt(counts.settingsOverrides);
    if (ov > 0) chips.push(`${ov} setting${ov === 1 ? '' : 's'}`);
    const th = safeInt(counts.themeTotal);
    if (th > 0) chips.push(`${th} theme`);
    const oi = safeInt(counts.optInTotal);
    if (oi > 0) chips.push(`${oi} opt-in`);
    const wd = safeInt(counts.worldTotal);
    if (wd > 0) chips.push(`${wd} world`);
    const cs = safeInt(counts.cast);
    const nv = safeInt(counts.narrativeVoices);
    if (cs > 0) chips.push(`${cs} cast${nv > 0 ? ` (${nv} voice${nv === 1 ? '' : 's'})` : ''}`);
    else if (avail.cast === true) chips.push('groups/networks');
    if (chat && chat.appsUnavailable === true) {
        chips.push('apps unavailable');
    } else {
        const ap = safeInt(counts.appsTotal) || safeInt(counts.apps);
        if (ap > 0) {
            const onlyApps = safeInt(counts.apps) === ap && safeInt(counts.apps) > 0;
            chips.push(onlyApps ? `${ap} app${ap === 1 ? '' : 's'}` : `${ap} app item${ap === 1 ? '' : 's'}`);
        }
    }
    const rl = safeInt(counts.rulesTotal);
    if (rl > 0) {
        const hasEv = safeInt(counts.events) > 0 || (counts.events === undefined && counts.rules === undefined);
        chips.push(hasEv ? `${rl} ${rl === 1 ? 'rule/event' : 'rules/events'}` : `${rl} rule${rl === 1 ? '' : 's'}`);
    }
    return chips;
}

function renderInheritedHtml(inherited) {
    const inh = normalizeInherited(inherited);
    const bits = [];
    if (inh.hasCardTheme) {
        if (inh.cardThemePack) {
            const pk = THEME_PACKS[inh.cardThemePack];
            const pkLabel = (pk && scalarStr(pk.label)) || inh.cardThemePack;
            bits.push(`Theme pack: ${pkLabel}`);
        } else {
            bits.push('Custom card theme');
        }
    }
    if (inh.cardAppSkinsCount > 0) {
        bits.push(`${inh.cardAppSkinsCount} app skin${inh.cardAppSkinsCount === 1 ? '' : 's'}`);
    }
    const appBits = [];
    for (const app of OPT_IN_APPS) {
        if (hasOwn(inh.cardOptInApps, app.id)) {
            appBits.push(`${app.label}: ${inh.cardOptInApps[app.id] ? 'On' : 'Off'}`);
        }
    }
    if (appBits.length) bits.push(`Opt-in apps (${appBits.join(', ')})`);
    if (!bits.length) {
        return '<small class="phx-dim" data-ob-inherited>No card-level theme or opt-in app defaults inherited yet.</small>';
    }
    return `<div class="phx-ob-badges" data-ob-inherited><small class="phx-dim">Already inherited from card/group:</small>${bits.map(b => `<span class="phx-badge phx-badge-est">${esc(b)}</span>`).join('')}</div>`;
}

/* ------------------------------------------------------------------ 1. First-Run Walkthrough */

/**
 * Open the 6-step, zero-AI-call first-run walkthrough popup.
 * All inline settings write strictly to global settings (`api.rawSettings()`).
 */
export async function openWelcomeWalkthrough(api, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const onOpenManager = typeof o.onOpenManager === 'function' ? o.onOpenManager : null;
    const onSync = typeof o.onSync === 'function' ? o.onSync : null;
    const syncToken = typeof o.syncToken === 'function' ? o.syncToken : null;
    const onRedraw = typeof o.onRedraw === 'function' ? o.onRedraw : null;
    const onPhoneLookChange = typeof o.onPhoneLookChange === 'function' ? o.onPhoneLookChange : null;
    const onOpenSeriesCarry = typeof o.onOpenSeriesCarry === 'function' ? o.onOpenSeriesCarry : openSeriesCarry;
    const markSeen = o.markSeen !== false;

    const doc = typeof document !== 'undefined' ? document : null;
    const c0 = stCtx();
    if (!doc || typeof doc.createElement !== 'function' || !c0 || typeof c0.callGenericPopup !== 'function' || !c0.POPUP_TYPE) {
        return { ok: false, aborted: true, reason: 'no-dom', openNewChat: false };
    }

    const prefix = `phx-obw${++_obSeq}`;
    const box = doc.createElement('div');
    if (!box || typeof box !== 'object') {
        return { ok: false, aborted: true, reason: 'no-dom', openNewChat: false };
    }
    box.className = 'phx-ob-root phx-ob-welcome';
    setNoAssistAttr(box);

    let stepIdx = 0;
    if (typeof o.step === 'string') {
        const found = WELCOME_STEPS.findIndex(x => x.id === o.step.trim());
        if (found >= 0) stepIdx = found;
    } else if (typeof o.step === 'number' && Number.isInteger(o.step) && o.step >= 0 && o.step < WELCOME_STEPS.length) {
        stepIdx = o.step;
    }

    const visitedSteps = new Set([stepIdx]);

    const readGlobalVal = key => {
        const spec = WELCOME_SETTING_SPECS[key];
        const raw = readRawSettings(api, { allowFallback: true, key });
        return normalizeSettingVal(raw, api, key, spec);
    };

    const initialValues = Object.create(null);
    for (const k of WELCOME_SETTING_KEYS) initialValues[k] = readGlobalVal(k);

    const { keys: initPresetKeys } = readPresets(api);
    let selectedPreset = initPresetKeys.includes('hybrid') ? 'hybrid' : (initPresetKeys[0] || 'free');
    let presetPreview = null; // { key, label, rows, unchangedCount } | null
    let presetMsg = null; // { tone, text } | null
    let presetBusy = ''; // '' | 'preview' | 'apply' | 'undo'
    const presetHistory = []; // stack of { key, label, appliedCount, undoId }

    const prunePresetUndoIds = () => {
        if (!presetHistory.some(e => e.undoId)) return;
        let uList = null;
        try {
            if (api && typeof api.proposalUndoList === 'function') uList = api.proposalUndoList() || [];
            else if (api && api.propose && typeof api.propose.undoList === 'function') uList = api.propose.undoList() || [];
        } catch (_e) { uList = []; }
        if (!Array.isArray(uList)) return;
        const alive = new Set(uList.filter(e => e && e.id != null).map(e => String(e.id)));
        for (const entry of presetHistory) {
            if (entry.undoId && !alive.has(String(entry.undoId))) entry.undoId = '';
        }
    };
    const topPresetEntry = () => (presetHistory.length ? presetHistory[presetHistory.length - 1] : null);
    const topUndoId = () => {
        prunePresetUndoIds();
        const top = topPresetEntry();
        return top ? top.undoId : '';
    };

    let closed = false;
    let closeRequested = false;
    let popupRef = null;
    let tipsCtrl = null;
    let pendingJump = null; // { spec, key }
    let lastChatMem = readMem(api);
    let lastHasChat = !!lastChatMem;
    let lastChatEpoch = readEpoch(api);

    const outcome = {
        ok: true,
        completed: false,
        skipped: false,
        jumped: false,
        jumpTarget: '',
        openNewChat: false,
        chatEpoch: readEpoch(api),
        changedCount: 0,
    };

    const computeChanges = () => {
        const rows = [];
        for (const k of WELCOME_SETTING_KEYS) {
            const spec = WELCOME_SETTING_SPECS[k];
            const before = initialValues[k];
            const after = readGlobalVal(k);
            if (!valuesEqual(before, after)) {
                rows.push({
                    key: k,
                    label: spec.label,
                    from: formatSettingVal(spec, before),
                    to: formatSettingVal(spec, after),
                });
            }
        }
        const appliedPreset = topPresetEntry();
        if (appliedPreset) {
            const cnt = safeInt(appliedPreset.appliedCount);
            rows.push({
                key: 'preset',
                label: 'API-mix preset',
                from: 'Previous',
                to: cnt > 0 ? `${appliedPreset.label} (${cnt} setting${cnt === 1 ? '' : 's'})` : appliedPreset.label,
            });
        }
        return rows;
    };

    const writeGlobalSetting = (key, nextVal, { isReset = false } = {}) => {
        if (!hasOwn(WELCOME_SETTING_SPECS, key)) return false;
        const spec = WELCOME_SETTING_SPECS[key];
        let val = nextVal;
        if (spec.kind === 'boolean') {
            val = val === true;
        } else if (spec.kind === 'enum') {
            if (typeof val !== 'string' || !spec.options.some(x => x[0] === val)) return false;
        }
        if (key === 'onboarding.newChatPrompt') {
            const res = updateNewChatPrompt(api, val, onSync, syncToken);
            if (res && res.ok === false) {
                emitToast('error', res.error || 'Could not update onboarding setting.', api, { fallback: 'Could not update onboarding setting.' });
                return false;
            }
            if (isReset) emitToast('info', 'Restored the default.', api);
            return true;
        }
        const raw = readRawSettings(api, { allowFallback: true, forWrite: true, key });
        if (!raw) {
            emitToast('warning', 'Global settings are unavailable.', api);
            return false;
        }
        const prevRaw = getByPath(raw, key);
        if (!Object.is(prevRaw, val)) {
            if (!setByPath(raw, key, val)) return false;
            if (api && typeof api.saveSettings === 'function') safeCall(() => api.saveSettings());
            applyGlobalSideEffects(key, api, { onSync, onPhoneLookChange });
        } else if (isReset) {
            runSyncHook(api, onSync);
        }
        if (isReset) emitToast('info', 'Restored the default.', api);
        return true;
    };

    const ovBadge = key => {
        if (!isKeyOverridden(api, key)) return '';
        return `<span class="phx-badge phx-badge-est phx-ob-ov" data-ob-ov="${esc(key)}" title="The active chat overrides this setting; editing here updates the all-chats default only.">Chat override</span>`;
    };

    const renderGlobalChk = (key, caption, tipHtml = '', { idTag = '', cls = '' } = {}) => {
        const spec = WELCOME_SETTING_SPECS[key];
        const val = readGlobalVal(key);
        const busy = !!presetBusy;
        const id = makeId(prefix, idTag ? `${idTag}-${key}` : key);
        const extras = [ovBadge(key), tipHtml, obResetBtn(key, spec.label, busy)].filter(Boolean).join(' ');
        return obChk(
            id,
            `<input type="checkbox" data-ob-s="${esc(key)}" data-no-assist="1" ${val ? 'checked' : ''} ${busy ? 'disabled' : ''}>`,
            caption,
            extras,
            { cls },
        );
    };

    const renderGlobalSelect = (key, caption, tipHtml = '', { after = '' } = {}) => {
        const spec = WELCOME_SETTING_SPECS[key];
        const val = readGlobalVal(key);
        const busy = !!presetBusy;
        const id = makeId(prefix, key);
        const extras = [ovBadge(key), tipHtml, obResetBtn(key, spec.label, busy)].filter(Boolean).join(' ');
        const optsHtml = spec.options.map(([v, l]) => optHtml(v, val, l)).join('');
        return obFld(
            id,
            caption,
            `<select class="text_pole" data-ob-s="${esc(key)}" data-no-assist="1" ${busy ? 'disabled' : ''}>${optsHtml}</select>`,
            extras,
            { after },
        );
    };

    const renderScopeNotice = (stepId, hasChat, presetOvCount = 0) => {
        if (!hasChat) return '';
        const inChatScope = !!(api && api.state && api.state.settingsScope === 'chat');
        const shown = STEP_SETTING_KEYS[stepId] || [];
        const ovKeys = shown.filter(k => isKeyOverridden(api, k));
        if (!inChatScope && !ovKeys.length && presetOvCount === 0) return '';
        const parts = [];
        if (inChatScope) {
            parts.push('Your active scope is <b>This chat only</b>, but this walkthrough always saves inline controls to <b>All chats (global)</b> settings.');
        }
        if (ovKeys.length) {
            parts.push(`${ovKeys.length} setting${ovKeys.length === 1 ? '' : 's'} on this step ${ovKeys.length === 1 ? 'has' : 'have'} a chat-only override in the active chat (kept untouched; it still wins in that chat).`);
        }
        if (presetOvCount > 0) {
            parts.push(`Note: ${presetOvCount} setting${presetOvCount === 1 ? '' : 's'} in the selected API-mix preset already ${presetOvCount === 1 ? 'has' : 'have'} a chat-only override, which the preset engine updates or clears on that chat override.`);
        }
        return `<div class="phx-ob-notice is-warn" data-ob-scope-notice role="status"><small>${parts.join(' ')}</small></div>`;
    };

    const renderStepBody = (step, hasChat) => {
        if (step.id === 'welcome') {
            return `
              <p class="phx-ob-lead">Phone Sim adds interactive in-story phones, narrative continuity, and optional AI tools to SillyTavern. This walkthrough makes <b>0 AI calls</b> and edits <b>global (all-chats)</b> defaults.</p>
              <div class="phx-ob-grid">
                <div class="phx-ob-card">
                  <b>🧩 Extensions drawer</b>
                  <small class="phx-dim">Quick master switches, scope toggle (All chats vs. This chat only), Cost Center strip, default API connection, and buttons to reopen this walkthrough or New-chat setup.</small>
                </div>
                <div class="phx-ob-card">
                  <b>⚙ 6 Studio hubs</b>
                  <small class="phx-dim">Overview &amp; Inbox, Cast &amp; World, Plot &amp; Automations, Continuity &amp; Lore, Apps &amp; Pictures, and Budget &amp; Settings — with spoiler-safe Quick Search.</small>
                </div>
                <div class="phx-ob-card">
                  <b>📱 Pop-out, inline phone &amp; wand menu</b>
                  <small class="phx-dim">Open phones inline inside chat replies, as a floating/compact/docked pop-out from the send-bar 📱 launcher, or from the Extensions wand menu.</small>
                </div>
                <div class="phx-ob-card">
                  <b>🪙 Low-overhead core (0 extra AI calls)</b>
                  <small class="phx-dim">Weather, themes, opt-in app cores, snooping, alerts, clues, and both onboarding guides make 0 extra AI calls (prompt injections still use prompt tokens, and hotlines can trigger linked AI events). Default-on AI features can be paused below or tuned in Step 2.</small>
                </div>
              </div>
              <div class="phx-sec phx-ob-sec">
                ${renderGlobalChk(
                    'ai.pauseBackground',
                    'Pause all background AI',
                    tip('Holds background automations, watcher, shared feeds, memories, outreach, and off-screen calls. Manual clicks and <phone> tag expansion stay independent.', { cost: '0 background tokens while paused' }),
                    { idTag: 's1' },
                )}
              </div>`;
        }

        if (step.id === 'api') {
            const baseRaw = readRawSettings(api, { allowFallback: true });
            const { presets, keys } = readPresets(api);
            const curKey = keys.includes(selectedPreset) ? selectedPreset : (keys[0] || '');
            const busy = !!presetBusy;
            const presetCards = keys.map(k => {
                const p = presets[k];
                const id = makeId(prefix, `preset-${k}`);
                const on = k === curKey;
                return `<label class="phx-ob-preset${on ? ' is-on' : ''}" for="${esc(id)}">
                  <input type="radio" id="${esc(id)}" name="${esc(prefix)}-preset" data-ob-preset="${esc(k)}" data-no-assist="1" value="${esc(k)}" ${on ? 'checked' : ''} ${busy ? 'disabled' : ''}>
                  <span><b>${esc(scalarStr(p.label) || k)}</b><small class="phx-dim">${esc(scalarStr(p.about))}</small></span>
                </label>`;
            }).join('');

            const activeUndoId = topUndoId();
            const canUndo = !!(activeUndoId && ((api && typeof api.undoProposal === 'function') || (api && api.propose && typeof api.propose.undo === 'function')));
            let previewHtml = '';
            if (presetPreview && presetPreview.key === curKey) {
                const rows = presetPreview.rows.slice(0, MAX_PREVIEW_ROWS);
                const more = presetPreview.rows.length - rows.length;
                previewHtml = `<div class="phx-ob-preview" data-ob-preset-preview>
                  <div class="phx-row"><small><b>Preview: ${esc(presetPreview.label)}</b> · ${presetPreview.rows.length} change${presetPreview.rows.length === 1 ? '' : 's'}${presetPreview.unchangedCount ? ` · ${presetPreview.unchangedCount} already matching` : ''}</small></div>
                  ${rows.length
                      ? `<ul class="phx-ob-list">${rows.map(r => `<li><small><b>${esc(r.label)}:</b> ${esc(r.from)} → <b>${esc(r.to)}</b></small></li>`).join('')}</ul>`
                      : '<small class="phx-dim">All preset values already match your current settings.</small>'}
                  ${more > 0 ? `<small class="phx-dim">…and ${more} more setting${more === 1 ? '' : 's'}.</small>` : ''}
                </div>`;
            }

            const msgHtml = presetMsg && presetMsg.text
                ? `<div class="phx-ob-notice ${presetMsg.tone === 'error' ? 'is-error' : presetMsg.tone === 'warn' ? 'is-warn' : 'is-ok'}" data-ob-preset-msg role="${presetMsg.tone === 'error' ? 'alert' : 'status'}"><small>${esc(presetMsg.text)}</small></div>`
                : '';

            const tierCards = AI_TIERS.map(t => {
                const meta = hasOwn(TIER_META, t) ? TIER_META[t] : { label: t, desc: '' };
                const tierPath = `ai.tiers.${t}.source`;
                const tierRaw = baseRaw || readRawSettings(api, { allowFallback: true, key: tierPath }) || {};
                const srcKey = scalarStr(getByPath(tierRaw, tierPath)) || 'inherit';
                const inheritLbl = t === 'coding' ? 'Inherit Strong' : 'Inherit default';
                const srcLbl = (srcKey === 'inherit' || !hasOwn(TIER_SOURCE_LABELS, srcKey))
                    ? inheritLbl
                    : TIER_SOURCE_LABELS[srcKey];
                return `<div class="phx-ob-card">
                  <div class="phx-row"><b style="flex:1">${esc(meta.label || t)} <small class="phx-dim">(${esc(t)})</small></b><span class="phx-badge phx-badge-est">${esc(srcLbl)}</span></div>
                  <small class="phx-dim">${esc(meta.desc || '')}</small>
                </div>`;
            }).join('');

            return `
              <div class="phx-sec phx-ob-sec">
                <div class="phx-row"><b style="flex:1">🎛 API-mix &amp; Budget presets</b><span class="phx-badge phx-badge-act">0 AI tokens</span></div>
                <small class="phx-dim">Quick-apply context caps, cadence, and call-kind tier routing to global settings. API keys and custom endpoint URLs are never touched.</small>
                <div class="phx-ob-presets" role="radiogroup" aria-label="API-mix and budget presets">${presetCards}</div>
                <div class="phx-row phx-ob-acts">
                  <button type="button" class="menu_button phx-mini" data-ob-act="preset-preview" ${(!curKey || busy) ? 'disabled' : ''}>${presetBusy === 'preview' ? 'Previewing…' : '👁 Preview changes'}</button>
                  <button type="button" class="menu_button" data-ob-act="preset-apply" ${(!curKey || busy) ? 'disabled' : ''}>${presetBusy === 'apply' ? 'Applying…' : '✓ Apply preset globally'}</button>
                  ${canUndo ? `<button type="button" class="menu_button phx-mini" data-ob-act="preset-undo" ${busy ? 'disabled' : ''}>${presetBusy === 'undo' ? 'Undoing…' : '↶ Undo preset'}</button>` : ''}
                </div>
                ${msgHtml}
                ${previewHtml}
              </div>
              <div class="phx-ob-sec">
                <b>Four routing tiers</b>
                <div class="phx-ob-grid">${tierCards}</div>
              </div>
              <div class="phx-sec phx-ob-sec">
                <div class="phx-grid2">
                  ${renderGlobalChk(
                      'ai.auto',
                      'Auto-expand new &lt;phone&gt; tags',
                      tip('Automatically expands narrator <phone> tags into full screens. Independent of Pause background AI.', { cost: '1 expand call per new tag' }),
                  )}
                  ${renderGlobalChk(
                      'ai.pauseBackground',
                      'Pause all background AI',
                      tip('Holds scheduled background calls while keeping manual clicks and <phone> tag expansion independent.', { cost: '0 background tokens while paused' }),
                      { idTag: 's2' },
                  )}
                </div>
                <div class="phx-row phx-ob-acts">
                  <button type="button" class="menu_button phx-mini" data-ob-jump="settings:costs:routing" ${busy ? 'disabled' : ''}>💰 Cost Center (routing) →</button>
                  <button type="button" class="menu_button phx-mini" data-ob-jump="settings:api" ${busy ? 'disabled' : ''}>⚙ Settings → API →</button>
                </div>
              </div>`;
        }

        if (step.id === 'story') {
            const curPersp = readGlobalVal('style.perspective');
            const curNarr = readGlobalVal('style.narrator');
            const perspDesc = (PERSPECTIVE_OPTIONS.find(x => x[0] === curPersp) || [])[2] || '';
            const narrDesc = (NARRATOR_OPTIONS.find(x => x[0] === curNarr) || [])[2] || '';
            return `
              <small class="phx-dim">Choose your default narrative lens, POV boundaries, and voice handoff. Any chat can override these later in New-chat setup or Studio.</small>
              <div class="phx-sec phx-ob-sec">
                <div class="phx-grid2">
                  ${renderGlobalSelect(
                      'style.perspective',
                      'Perspective',
                      tip('Sets the default viewpoint in the compact style guide sent to the narrator.'),
                      { after: perspDesc ? `<small class="phx-dim">${esc(perspDesc)}</small>` : '' },
                  )}
                  ${renderGlobalSelect(
                      'style.narrator',
                      'Narrator',
                      tip('Choose Omniscient, Limited (POV-only knowledge), or Unreliable (biased POV with hidden narrator notes).'),
                      { after: narrDesc ? `<small class="phx-dim">${esc(narrDesc)}</small>` : '' },
                  )}
                </div>
              </div>
              <div class="phx-sec phx-ob-sec">
                <div class="phx-grid2">
                  ${renderGlobalChk(
                      'style.strictPov',
                      'Strict POV firewall',
                      tip('Withholds other characters’ private texts, inner worlds, narrator-only lore, and hidden continuity outside the active POV.', { cost: '0 extra calls' }),
                  )}
                  ${renderGlobalChk(
                      'narrator.inject',
                      'Teach narrator the &lt;phone&gt; tag',
                      tip('Injects the editable direction block teaching the narrator how to emit <phone> tags.'),
                  )}
                  ${renderGlobalChk(
                      'narrator.povHandoff.enabled',
                      'Narrator voice &amp; POV handoff',
                      tip('Injects active POV interiority plus external-only spoken voice and demeanor for present characters.', { cost: '0 extra AI calls; 0 tokens when blank' }),
                  )}
                  ${renderGlobalChk(
                      'narrator.povHandoff.phoneComms',
                      'Phone Comms voice handoff',
                      tip('Adds channel-aware Txt Voice, spoken voice, and demeanor guidance to phone AI comms calls. Independent of the narrator toggle.', { cost: '0 extra AI calls; 0 tokens when blank' }),
                  )}
                </div>
              </div>
              <div class="phx-sec phx-ob-sec">
                ${renderGlobalChk(
                    'web.rawSecrets',
                    'Send raw secrets &amp; mystery truths to prompts',
                    tip('Safe by default (Off): prompts receive only compiled non-spoiler safe briefs, never raw secrets, mystery truths, or locked-thread premises. Turning this on raises leak risk.'),
                )}
                <small class="phx-dim">🛡 <b>Safe by default:</b> keep this off unless you want the AI to see uncompiled secrets and mystery truths directly.</small>
              </div>`;
        }

        if (step.id === 'display') {
            return `
              <small class="phx-dim">Configure web fonts, zero-call photo throwbacks, companion extensions, and the automatic new-chat guide.</small>
              <div class="phx-sec phx-ob-sec">
                ${renderGlobalChk(
                    'phoneLook.externalFonts',
                    'Load external Google Fonts <small class="phx-dim">(on by default; turn off for offline/local fonts)</small>',
                    tip('Loads open-source Google Fonts for phones, custom apps, and theme previews. Turn off to stay strictly offline with local system fonts.'),
                )}
                ${renderGlobalChk(
                    'photos.callbacks.enabled',
                    'Photo-bank callbacks (throwbacks)',
                    tip('Occasionally offers eligible saved or shared photos via [CALLBACK:…] in chats and Social. Never triggers image generation.', { cost: '0 extra AI calls; 0 tokens on miss' }),
                )}
                ${renderGlobalChk(
                    'integrations.bunnymo.enabled',
                    '🐰 BunnyMo / CarrotKernel integration',
                    tip('Reads <BunnymoTags> from chat and active lorebooks for profiles, voice, and AI fills.'),
                )}
                ${renderGlobalChk(
                    'integrations.des.enabled',
                    '💀 Doom’s Enhancement Suite (DES) integration',
                    tip('Reads the DES scene tracker for story clock, scene presence, weather, and location when installed.'),
                )}
              </div>
              <div class="phx-sec phx-ob-sec">
                ${renderGlobalChk(
                    'onboarding.newChatPrompt',
                    'Show new-chat setup automatically on fresh chats <small class="phx-dim">(Applies to all chats)</small>',
                    tip('Global-only setting (never stored in chat overrides). Opens a zero-token prompt on brand-new, empty chats to carry over from another chat on the same card or set up fresh.', { cost: '0 AI tokens' }),
                )}
              </div>`;
        }

        if (step.id === 'explore') {
            const cards = EXPLORE_ITEMS.map(it => {
                const btns = it.actions.map(act => {
                    const locked = act.chatOnly && !hasChat;
                    return `<button type="button" class="menu_button phx-mini" data-ob-jump="${esc(act.jump)}" ${locked ? 'disabled title="Open a chat first"' : ''}>${esc(act.label)}</button>`;
                }).join('');
                const anyLocked = it.actions.some(a => a.chatOnly) && !hasChat;
                return `<div class="phx-ob-card phx-ob-dir-card" data-ob-dir="${esc(it.id)}">
                  <div class="phx-ob-dir-main">
                    <b>${it.icon} ${esc(it.title)}</b>
                    <small class="phx-dim">${esc(it.desc)}</small>
                  </div>
                  <div class="phx-row phx-ob-acts">
                    ${btns}
                    ${anyLocked ? '<small class="phx-dim" data-ob-need-chat>Open a chat first</small>' : ''}
                  </div>
                </div>`;
            }).join('');
            return `
              <small class="phx-dim">Jump straight into any feature below. Clicking a link closes this walkthrough, marks it seen, and opens the destination cleanly.</small>
              <div class="phx-ob-grid">${cards}</div>`;
        }

        // Step 6: Ready to Start
        const changes = computeChanges();
        const summaryHtml = changes.length
            ? `<ul class="phx-ob-list" data-ob-summary>${changes.map(ch => `<li><small><b>${esc(ch.label)}:</b> ${esc(ch.from)} → <b>${esc(ch.to)}</b></small></li>`).join('')}</ul>`
            : '<small class="phx-dim" data-ob-summary>No changes made yet — your existing global settings stay as they are.</small>';
        const chatNote = hasChat
            ? 'A chat is open. Click <b>Set up this chat →</b> below to carry over setup from another chat on this card or configure this chat fresh (0 AI calls).'
            : 'Open or start a chat anytime to run <b>New-chat setup</b> (same-card carry-over or fresh chat-only defaults).';
        return `
          <div class="phx-sec phx-ob-sec">
            <b>Settings adjusted in this session (${changes.length})</b>
            ${summaryHtml}
          </div>
          <div class="phx-ob-notice">
            <small><b>Re-open anytime:</b> use <b>🧭 Walkthrough</b> in the <b>Extensions tab → Phone Sim</b> drawer, or go to <b>Studio → Budget &amp; Settings → Display &amp; Notifications → Guided setup &amp; onboarding</b>.</small>
          </div>
          <div class="phx-ob-notice">
            <small>${chatNote}</small>
          </div>`;
    };

    const render = ({ keepFocus = true, focusSel = '', resetScroll = false } = {}) => {
        if (closed) return;
        const snap = keepFocus ? captureUiState(box) : null;
        const step = WELCOME_STEPS[stepIdx] || WELCOME_STEPS[0];
        visitedSteps.add(stepIdx);
        const curMem = readMem(api);
        const hasChat = !!curMem;
        lastChatMem = curMem;
        lastHasChat = hasChat;
        lastChatEpoch = readEpoch(api);
        const busy = !!presetBusy;
        const { presets, keys: presetKeys } = readPresets(api);
        const curPresetKey = presetKeys.includes(selectedPreset) ? selectedPreset : (presetKeys[0] || '');
        const presetOvCount = (step.id === 'api' && curPresetKey && hasOwn(presets, curPresetKey))
            ? countPresetOverrides(api, presets[curPresetKey])
            : 0;
        const paneId = makeId(prefix, 'step-pane');
        const activeTabId = makeId(prefix, `step-tab-${step.id}`);

        const pills = WELCOME_STEPS.map((st, i) => {
            const active = i === stepIdx;
            const done = !active && visitedSteps.has(i);
            const tabId = makeId(prefix, `step-tab-${st.id}`);
            return `<button type="button" id="${esc(tabId)}" role="tab" class="menu_button phx-mini phx-ob-step${active ? ' is-on' : ''}${done ? ' is-done' : ''}" data-ob-step="${esc(st.id)}" aria-selected="${active ? 'true' : 'false'}" aria-controls="${esc(paneId)}" tabindex="${active ? '0' : '-1'}"${active ? ' aria-current="step"' : ''} ${busy ? 'disabled' : ''}>${st.num}. ${esc(st.short)}</button>`;
        }).join('');

        const isFirst = stepIdx === 0;
        const isLast = stepIdx === WELCOME_STEPS.length - 1;

        box.innerHTML = `
          <div class="phx-ob-head">
            <div class="phx-row">
              <h3 style="margin:0;flex:1">🧭 Phone Sim Walkthrough</h3>
              <span class="phx-badge phx-badge-act">0 AI calls</span>
              <small class="phx-dim">Step ${step.num} of ${WELCOME_STEPS.length}</small>
            </div>
            <div class="phx-ob-steps" role="tablist" aria-label="Walkthrough steps">${pills}</div>
          </div>
          ${renderScopeNotice(step.id, hasChat, presetOvCount)}
          <div class="phx-ob-body" id="${esc(paneId)}" role="tabpanel" aria-labelledby="${esc(activeTabId)}" data-ob-step-pane="${esc(step.id)}">
            <h4 class="phx-ob-title" tabindex="-1">${step.icon} ${esc(step.label)}</h4>
            ${renderStepBody(step, hasChat)}
          </div>
          <div class="phx-ob-foot">
            <div class="phx-row phx-ob-acts">
              <button type="button" class="menu_button phx-mini" data-ob-act="prev" ${(isFirst || busy) ? 'disabled' : ''}>← Back</button>
              <span style="flex:1"></span>
              ${!isLast ? `<button type="button" class="menu_button phx-mini" data-ob-act="skip" ${busy ? 'disabled' : ''}>Skip</button>
              <button type="button" class="menu_button phx-ob-primary" data-ob-act="next" ${busy ? 'disabled' : ''}>Next →</button>` : ''}
              ${isLast && hasChat ? `<button type="button" class="menu_button" data-ob-act="open-newchat" ${busy ? 'disabled' : ''}>Set up this chat →</button>` : ''}
              ${isLast ? `<button type="button" class="menu_button phx-ob-primary" data-ob-act="done" ${busy ? 'disabled' : ''}>✓ Done</button>` : ''}
            </div>
          </div>`;

        if (snap) restoreUiState(box, snap);
        if (resetScroll || focusSel) focusAndScroll(box, focusSel, { resetScroll });
    };

    const closePopup = ({ affirmative = true, onFail = null } = {}) => {
        if (closed || closeRequested) return false;
        closeRequested = true;
        let failed = false;
        const fail = () => {
            if (failed || closed) return;
            failed = true;
            closeRequested = false;
            if (typeof onFail === 'function') onFail();
            emitToast('info', 'Click Close to dismiss.', api);
            render();
        };
        const ok = requestPopupClose(box, popupRef, stCtx(), {
            affirmative,
            onFail: fail,
            isClosed: () => closed,
        });
        if (!ok) {
            fail();
            return false;
        }
        return true;
    };

    const onChange = e => {
        if (closed || closeRequested || presetBusy) return;
        const t = e && e.target;
        if (!t || !t.dataset) return;
        if (t.dataset.obPreset !== undefined) {
            const { keys } = readPresets(api);
            const nextKey = scalarStr(t.dataset.obPreset || t.value);
            if (keys.includes(nextKey)) {
                selectedPreset = nextKey;
                presetPreview = null;
                presetMsg = null;
                render();
            }
            return;
        }
        if (t.dataset.obS) {
            const key = t.dataset.obS;
            if (!hasOwn(WELCOME_SETTING_SPECS, key)) return;
            const spec = WELCOME_SETTING_SPECS[key];
            const next = spec.kind === 'boolean' ? !!t.checked : scalarStr(t.value);
            writeGlobalSetting(key, next);
            render();
        }
    };

    const runPresetPreview = async () => {
        if (closed || closeRequested || presetBusy) return;
        const { presets, keys } = readPresets(api);
        const key = keys.includes(selectedPreset) ? selectedPreset : (keys[0] || '');
        if (!key) return;
        presetBusy = 'preview';
        presetMsg = null;
        render();
        try {
            const items = await withGlobalScope(api, () => {
                if (api && typeof api.previewApiMixPreset === 'function') {
                    return api.previewApiMixPreset(key, { scope: 'global' });
                }
                if (api && api.propose && typeof api.propose.previewPreset === 'function') {
                    return api.propose.previewPreset(key, { scope: 'global' });
                }
                const raw = readRawSettings(api, { allowFallback: true }) || {};
                return previewApiMixPresetRaw(key, raw, { scope: 'global' });
            });
            if (closed) return;
            const list = Array.isArray(items) ? items : [];
            const m = readMem(api);
            const s = readSettings(api);
            const rows = [];
            let unchangedCount = 0;
            for (const it of list) {
                if (!it || typeof it !== 'object') continue;
                let changed = true;
                try { changed = hasItemChanged(it); } catch (_e) { changed = !valuesEqual(it.now, it.proposed); }
                if (!changed) { unchangedCount++; continue; }
                const row = formatPreviewRow(it, m, s);
                if (row) rows.push(row);
            }
            presetPreview = {
                key,
                label: scalarStr(presets[key].label) || key,
                rows,
                unchangedCount,
            };
        } catch (err) {
            if (!closed) {
                const msg = errorText(readMem(api), errMsgOf(err, 'Could not preview preset.'), readSettings(api), 'Could not preview preset.');
                presetMsg = { tone: 'error', text: msg };
                emitToast('error', msg, api);
            }
        } finally {
            presetBusy = '';
            if (!closed) render({ keepFocus: true, focusSel: '[data-ob-act="preset-preview"]' });
        }
    };

    const runPresetApply = async () => {
        if (closed || closeRequested || presetBusy) return;
        const { presets, keys } = readPresets(api);
        const key = keys.includes(selectedPreset) ? selectedPreset : (keys[0] || '');
        if (!key) return;
        const applyFn = (api && typeof api.applyApiMixPreset === 'function')
            ? () => api.applyApiMixPreset(key, { scope: 'global' })
            : (api && api.propose && typeof api.propose.applyPreset === 'function'
                ? () => api.propose.applyPreset(key, { scope: 'global' })
                : null);
        if (!applyFn) {
            presetMsg = { tone: 'error', text: 'API-mix preset engine is unavailable.' };
            render();
            return;
        }
        const ovBefore = countPresetOverrides(api, presets[key]);
        presetBusy = 'apply';
        presetMsg = null;
        render();
        try {
            const res = await withGlobalScope(api, applyFn);
            // Re-sync after restoring original settingsScope so drawer/Studio scope pills stay accurate.
            runSyncHook(api, onSync);
            safeCall(() => api?.redrawBudget?.());
            if (closed) return;
            if (res && res.ok) {
                const label = scalarStr(presets[key].label) || key;
                const count = safeInt(res.appliedCount);
                if (count > 0) {
                    presetHistory.push({ key, label, appliedCount: count, undoId: scalarStr(res.undoId) });
                }
                presetPreview = null;
                if (count === 0) {
                    presetMsg = { tone: 'ok', text: `No settings changed for "${label}".` };
                    emitToast('info', `No settings changed for ${label} preset.`, api, { timeOut: 2500 });
                } else if (ovBefore > 0) {
                    const ovWord = `chat override${ovBefore === 1 ? '' : 's'}`;
                    presetMsg = {
                        tone: 'ok',
                        text: `Applied "${label}" globally (${count} setting${count === 1 ? '' : 's'}; also updated or cleared ${ovBefore} active ${ovWord}).`,
                    };
                    emitToast('success', `Applied ${label} preset (${ovBefore} ${ovWord} updated or cleared).`, api, { timeOut: 2500 });
                } else {
                    presetMsg = {
                        tone: 'ok',
                        text: `Applied "${label}" globally (${count} setting${count === 1 ? '' : 's'}).`,
                    };
                    emitToast('success', `Applied ${label} preset globally.`, api, { timeOut: 2500 });
                }
            } else {
                const msg = errorText(readMem(api), (res && res.error) || 'Could not apply preset.', readSettings(api), 'Could not apply preset.');
                presetMsg = { tone: 'error', text: msg };
                emitToast('error', msg, api);
            }
        } catch (err) {
            runSyncHook(api, onSync);
            if (!closed) {
                const msg = errorText(readMem(api), errMsgOf(err, 'Could not apply preset.'), readSettings(api), 'Could not apply preset.');
                presetMsg = { tone: 'error', text: msg };
                emitToast('error', msg, api);
            }
        } finally {
            presetBusy = '';
            if (!closed) render({ keepFocus: true, focusSel: '[data-ob-act="preset-apply"]' });
        }
    };

    const runPresetUndo = async () => {
        if (closed || closeRequested || presetBusy) return;
        const uid = topUndoId();
        if (!uid) { render(); return; }
        const undoFn = (api && typeof api.undoProposal === 'function')
            ? id => api.undoProposal(id)
            : (api && api.propose && typeof api.propose.undo === 'function' ? id => api.propose.undo(id) : null);
        if (!undoFn) return;
        presetBusy = 'undo';
        render();
        try {
            const res = await undoFn(uid);
            runSyncHook(api, onSync);
            safeCall(() => api?.redrawBudget?.());
            if (closed) return;
            if (res && res.ok) {
                const top = topPresetEntry();
                if (top && top.undoId === uid) presetHistory.pop();
                else {
                    const idx = presetHistory.findIndex(e => e.undoId === uid);
                    if (idx >= 0) presetHistory.splice(idx, 1);
                }
                presetPreview = null;
                presetMsg = {
                    tone: 'ok',
                    text: presetHistory.length ? 'Reverted the last API-mix preset.' : 'Reverted the applied API-mix preset.',
                };
                emitToast('info', 'Undid API-mix preset.', api, { timeOut: 2500 });
            } else {
                if (res && (res.reason === 'not-found' || res.aborted === true)) {
                    for (const entry of presetHistory) {
                        if (entry.undoId === uid) entry.undoId = '';
                    }
                }
                prunePresetUndoIds();
                const msg = errorText(readMem(api), (res && res.error) || 'Could not undo preset.', readSettings(api), 'Could not undo preset.');
                presetMsg = { tone: 'warn', text: msg };
                emitToast('warning', msg, api, { isError: true });
            }
        } catch (err) {
            if (!closed) {
                prunePresetUndoIds();
                const msg = errorText(readMem(api), errMsgOf(err, 'Could not undo preset.'), readSettings(api), 'Could not undo preset.');
                presetMsg = { tone: 'error', text: msg };
                emitToast('error', msg, api);
            }
        } finally {
            presetBusy = '';
            if (!closed) render({ keepFocus: true, focusSel: ['[data-ob-act="preset-undo"]', '[data-ob-act="preset-apply"]'] });
        }
    };

    const onClick = async e => {
        if (closed || closeRequested) return;
        const t = e && e.target;
        if (!t || typeof t.closest !== 'function') return;

        const sr = t.closest('[data-sreset]');
        if (sr && !sr.disabled) {
            if (typeof e.preventDefault === 'function') e.preventDefault();
            if (typeof e.stopPropagation === 'function') e.stopPropagation();
            if (presetBusy) return;
            const key = sr.dataset && sr.dataset.sreset;
            if (key && hasOwn(WELCOME_SETTING_SPECS, key)) {
                const def = defaultForKey(api, key, WELCOME_SETTING_SPECS[key]);
                if (def !== undefined) {
                    writeGlobalSetting(key, def, { isReset: true });
                    render();
                }
            }
            return;
        }

        const stepBtn = t.closest('[data-ob-step]');
        if (stepBtn && !stepBtn.disabled && !presetBusy) {
            const idx = WELCOME_STEPS.findIndex(x => x.id === (stepBtn.dataset && stepBtn.dataset.obStep));
            if (idx >= 0 && idx !== stepIdx) {
                stepIdx = idx;
                visitedSteps.add(stepIdx);
                render({ keepFocus: true, resetScroll: true });
            }
            return;
        }

        const jumpBtn = t.closest('[data-ob-jump]');
        if (jumpBtn && !jumpBtn.disabled && !presetBusy) {
            const jKey = jumpBtn.dataset && jumpBtn.dataset.obJump;
            if (!jKey || !hasOwn(JUMP_ALLOWLIST, jKey)) return;
            const spec = JUMP_ALLOWLIST[jKey];
            const hasChatNow = !!readMem(api);
            if (spec.chatOnly && !hasChatNow) {
                emitToast('info', 'Open a chat first to visit that Studio tab.', api);
                render();
                return;
            }
            pendingJump = { spec, key: jKey };
            outcome.jumped = true;
            outcome.jumpTarget = jKey;
            outcome.openNewChat = false;
            closePopup({
                affirmative: true,
                onFail: () => {
                    pendingJump = null;
                    outcome.jumped = false;
                    outcome.jumpTarget = '';
                },
            });
            return;
        }

        const actBtn = t.closest('[data-ob-act]');
        if (!actBtn || actBtn.disabled) return;
        const act = actBtn.dataset && actBtn.dataset.obAct;
        if (act === 'prev' && stepIdx > 0 && !presetBusy) {
            stepIdx--;
            visitedSteps.add(stepIdx);
            render({ keepFocus: false, focusSel: '.phx-ob-title', resetScroll: true });
            return;
        }
        if (act === 'next' && stepIdx < WELCOME_STEPS.length - 1 && !presetBusy) {
            stepIdx++;
            visitedSteps.add(stepIdx);
            render({ keepFocus: false, focusSel: '.phx-ob-title', resetScroll: true });
            return;
        }
        if (act === 'preset-preview') { await runPresetPreview(); return; }
        if (act === 'preset-apply') { await runPresetApply(); return; }
        if (act === 'preset-undo') { await runPresetUndo(); return; }
        if (act === 'skip' && !presetBusy) {
            outcome.skipped = true;
            closePopup({ affirmative: false, onFail: () => { outcome.skipped = false; } });
            return;
        }
        if (act === 'done' && !presetBusy) {
            outcome.completed = true;
            closePopup({ affirmative: true, onFail: () => { outcome.completed = false; } });
            return;
        }
        if (act === 'open-newchat' && !presetBusy) {
            if (!readMem(api)) {
                emitToast('info', 'Open a chat first to run new-chat setup.', api);
                render();
                return;
            }
            // Capture chatEpoch at click time so a chat opened/switched during the walkthrough hands off cleanly.
            const prevEpoch = outcome.chatEpoch;
            outcome.completed = true;
            outcome.openNewChat = true;
            outcome.chatEpoch = readEpoch(api);
            closePopup({
                affirmative: true,
                onFail: () => {
                    outcome.completed = false;
                    outcome.openNewChat = false;
                    outcome.chatEpoch = prevEpoch;
                },
            });
        }
    };

    const onKeyDown = e => {
        if (closed || closeRequested || presetBusy) return;
        const t = e && e.target;
        const stepBtn = t && typeof t.closest === 'function' ? t.closest('[data-ob-step]') : null;
        if (!stepBtn || stepBtn.disabled) return;
        const curIdx = WELCOME_STEPS.findIndex(x => x.id === (stepBtn.dataset && stepBtn.dataset.obStep));
        if (curIdx < 0) return;
        const nextIdx = nextTabIndexForKey(e, WELCOME_STEPS.length, curIdx);
        if (nextIdx < 0) return;
        stepIdx = nextIdx;
        visitedSteps.add(stepIdx);
        render({ keepFocus: false, focusSel: `[data-ob-step="${WELCOME_STEPS[nextIdx].id}"]`, resetScroll: true });
    };

    const onExternalSync = () => {
        if (closed || closeRequested || presetBusy) return;
        const cm = readMem(api);
        const ce = readEpoch(api);
        if (!!cm !== lastHasChat || cm !== lastChatMem || ce !== lastChatEpoch) render();
    };

    let destroyed = false;
    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        closed = true;
        popupRef = null;
        _activeSyncHooks.delete(onExternalSync);
        if (tipsCtrl && typeof tipsCtrl.destroy === 'function') safeCall(() => tipsCtrl.destroy());
        tipsCtrl = null;
        if (typeof box.removeEventListener === 'function') {
            box.removeEventListener('change', onChange);
            box.removeEventListener('click', onClick);
            box.removeEventListener('keydown', onKeyDown);
        }
    };

    let popupFinished = false;
    try {
        if (typeof box.addEventListener === 'function') {
            box.addEventListener('change', onChange);
            box.addEventListener('click', onClick);
            box.addEventListener('keydown', onKeyDown);
        }
        _activeSyncHooks.add(onExternalSync);
        tipsCtrl = bindTooltips(box);
        render({ keepFocus: false });
        const c = stCtx();
        if (!c || typeof c.callGenericPopup !== 'function' || !c.POPUP_TYPE) {
            return { ok: false, aborted: true, reason: 'no-dom', openNewChat: false };
        }
        await c.callGenericPopup(box, c.POPUP_TYPE.TEXT, '', {
            okButton: 'Close',
            wide: true,
            large: true,
            allowVerticalScrolling: true,
            onOpen: popup => { if (!closed && popup && typeof popup === 'object') popupRef = popup; },
            onClosing: () => {
                if (presetBusy) {
                    emitToast('warning', 'Please wait for the preset update to finish.', api);
                    return false;
                }
                destroy();
                return true;
            },
        });
        popupFinished = true;
    } finally {
        destroy();
    }

    if (popupFinished) {
        outcome.changedCount = computeChanges().length;
        if (!outcome.openNewChat) outcome.chatEpoch = readEpoch(api);
        // Registered opener passes markSeen: false so api.openWelcomeWalkthrough owns the gen guard; direct callers still mark seen.
        if (markSeen && api && typeof api.markWelcomeSeen === 'function') {
            safeCall(() => api.markWelcomeSeen({ version: ONBOARDING_VERSION }));
        }
        if (pendingJump) {
            const { spec } = pendingJump;
            pendingJump = null;
            if (spec.kind === 'series') {
                launchAfterClose(
                    () => onOpenSeriesCarry(api, {
                        tab: readMem(api) ? 'export' : 'import',
                        onImported: () => {
                            runSyncHook(api, onSync);
                            if (onRedraw) safeCall(onRedraw);
                        },
                    }),
                    api,
                );
            } else if (spec.kind === 'studio' && spec.route) {
                const openMgr = onOpenManager || (api && typeof api.openManager === 'function' ? api.openManager.bind(api) : null);
                const needsChat = spec.chatOnly && !readMem(api);
                if (openMgr && !needsChat) {
                    const routeCopy = Object.assign({}, spec.route);
                    launchAfterClose(() => openMgr(null, routeCopy), api);
                } else {
                    outcome.jumped = false;
                    outcome.jumpTarget = '';
                    emitToast(
                        needsChat ? 'info' : 'warning',
                        needsChat ? 'Open a chat first to visit that Studio tab.' : 'Studio is unavailable right now.',
                        api,
                    );
                }
            } else {
                outcome.jumped = false;
                outcome.jumpTarget = '';
            }
        }
    }

    return outcome;
}

/* ------------------------------------------------------------------ 2. New-Chat Setup */

function makeFreshDraft(api, m) {
    const clk = (isPlain(m) && isPlain(m.clock)) ? m.clock : {};
    const date = typeof clk.date === 'string' ? clk.date.trim() : '';
    const day = (typeof clk.day === 'number' && Number.isInteger(clk.day) && clk.day >= 1) ? String(clk.day) : '';
    const time = typeof clk.time === 'string' ? clk.time.trim() : '';
    const s = readSettings(api);
    const povOpts = eligiblePovOptions(m, s);
    const rawPov = (isPlain(m) && typeof m.currentPov === 'string') ? m.currentPov.trim() : '';
    const pov = povOpts.some(([id]) => id === rawPov) ? rawPov : '';
    const povLocked = !!(pov && isPlain(m) && m.povLocked === true);
    return {
        clockInit: { date, day, time },
        clock: { date, day, time },
        dayBadInput: false,
        povInit: pov,
        pov,
        hadIneligiblePov: !!(rawPov && !pov),
        povTouched: false,
        povLockedInit: povLocked,
        povLocked,
        dirtyOverrides: Object.create(null),
        dirtyOptIn: Object.create(null),
        msg: null, // { tone, text } | null
    };
}

function mergeFreshDraftAfterCarry(prev, nextBase, appKeys) {
    const applied = new Set(Array.isArray(appKeys) ? appKeys : []);
    for (const k of ['date', 'day', 'time']) {
        if (prev.clock[k] !== prev.clockInit[k]) nextBase.clock[k] = prev.clock[k];
    }
    if (prev.dayBadInput) nextBase.dayBadInput = true;
    const resetAreas = [];
    const ovKeys = Object.keys(prev.dirtyOverrides);
    if (applied.has('settings')) {
        if (ovKeys.length) resetAreas.push('chat settings');
    } else {
        for (const k of ovKeys) nextBase.dirtyOverrides[k] = prev.dirtyOverrides[k];
    }
    const oaKeys = Object.keys(prev.dirtyOptIn);
    if (applied.has('optInApps')) {
        if (oaKeys.length) resetAreas.push('opt-in apps');
    } else {
        for (const k of oaKeys) nextBase.dirtyOptIn[k] = prev.dirtyOptIn[k];
    }
    const povDirty = prev.pov !== prev.povInit
        || (prev.pov !== '' && prev.povLocked !== prev.povLockedInit)
        || (prev.hadIneligiblePov && prev.povTouched);
    if (applied.has('cast')) {
        if (povDirty) resetAreas.push('active POV');
    } else if (povDirty) {
        nextBase.pov = prev.pov;
        nextBase.povLocked = prev.povLocked;
        nextBase.povTouched = prev.povTouched;
    }
    const note = resetAreas.length
        ? `Carry-over refreshed overlapping unsaved Fresh-tab edits (${resetAreas.join(', ')}).`
        : '';
    if (note) nextBase.msg = { tone: 'warn', text: note };
    return { draft: nextBase, note };
}

/**
 * Open the zero-AI-call New-Chat Setup & Same-Card Carry-Over popup.
 * Tab A carries over from sibling chats on the same card/group;
 * Tab B writes strictly to chat scope via `api.applyFreshChatSetup`.
 */
export async function openNewChatSetup(api, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const onSync = typeof o.onSync === 'function' ? o.onSync : null;
    const syncToken = typeof o.syncToken === 'function' ? o.syncToken : null;
    const onRedraw = typeof o.onRedraw === 'function' ? o.onRedraw : null;
    const onWeatherChange = typeof o.onWeatherChange === 'function' ? o.onWeatherChange : null;
    const onOpenSeriesCarry = typeof o.onOpenSeriesCarry === 'function' ? o.onOpenSeriesCarry : openSeriesCarry;
    const onOpenStorySetup = typeof o.onOpenStorySetup === 'function'
        ? o.onOpenStorySetup
        : (o.onOpenStorySetup === null ? null : openStorySetup);

    const doc = typeof document !== 'undefined' ? document : null;
    const c0 = stCtx();
    if (!doc || typeof doc.createElement !== 'function' || !c0 || typeof c0.callGenericPopup !== 'function' || !c0.POPUP_TYPE) {
        return { ok: false, aborted: true, reason: 'no-dom' };
    }
    const initMem = readMem(api);
    if (!isPlain(initMem)) {
        return { ok: false, aborted: true, reason: 'no-chat' };
    }

    const chatId = (typeof o.chatId === 'string' && !(o.chatId === '' && (initMem.chatId == null || initMem.chatId === '')))
        ? o.chatId
        : readChatId(api);
    let currentEpoch = (typeof o.chatEpoch === 'number' && Number.isFinite(o.chatEpoch))
        ? o.chatEpoch
        : readEpoch(api);

    const isSameChat = () => {
        const m = readMem(api);
        return !!(m && m === initMem && readChatId(api) === chatId && readEpoch(api) === currentEpoch);
    };
    if (!isSameChat()) {
        return { ok: false, aborted: true, reason: 'chat-changed' };
    }

    const prefix = `phx-obn${++_obSeq}`;
    const box = doc.createElement('div');
    if (!box || typeof box !== 'object') {
        return { ok: false, aborted: true, reason: 'no-dom' };
    }
    box.className = 'phx-ob-root phx-ob-newchat';
    setNoAssistAttr(box);

    const initStatus = readOnboardingStatus(api);
    let tab = o.tab === 'fresh' ? 'fresh' : 'carry';
    let target = (initStatus && isPlain(initStatus.target)) ? initStatus.target : null;
    let inherited = normalizeInherited(initStatus && initStatus.inherited);

    const defaultSections = Object.create(null);
    for (const sec of CARRY_OVER_SECTIONS) defaultSections[sec.key] = sec.defaultOn === true;

    const carry = {
        loading: false,
        loaded: false,
        error: '',
        chats: [],
        selectedIdx: -1,
        lastSelectedFile: '',
        corruptCount: 0,
        tooLargeCount: 0,
        warnings: [],
        sections: defaultSections,
        mode: 'merge',
        overwriteMatches: false,
        trustPermissions: false,
        pendingConfirm: null, // { message } | null
        msg: null, // { tone, text } | null
        result: null,
    };

    let fresh = makeFreshDraft(api, initMem);
    let listSeq = 0;
    let listCtrl = null;
    let applyCtrl = null;
    let applyBusy = false;
    let saveBusy = false;
    let appliedAny = false;
    let promptedCalled = false;
    let closed = false;
    let closeRequested = false;
    let popupRef = null;
    let tipsCtrl = null;
    let pendingAction = null; // 'series-carry' | 'story-setup' | null
    let staleRendered = false;

    const outcome = {
        ok: true,
        applied: false,
        saved: false,
        changed: false,
        skipped: false,
        openWizard: false,
        openSeries: false,
        chatId,
        chatEpoch: currentEpoch,
    };

    const isMutBusy = () => applyBusy || saveBusy;

    const abortForStale = () => {
        ++listSeq;
        abortQuietly(listCtrl);
        abortQuietly(applyCtrl);
        listCtrl = null;
        applyCtrl = null;
        carry.loading = false;
    };

    const markPromptedOnce = () => {
        if (promptedCalled || isMutBusy() || !isSameChat()) return;
        promptedCalled = true;
        if (api && typeof api.markNewChatPrompted === 'function') {
            safeCall(() => api.markNewChatPrompted({ chatId, chatEpoch: currentEpoch }));
        }
    };

    const selectedChat = () => (
        carry.selectedIdx >= 0 && carry.selectedIdx < carry.chats.length
            ? carry.chats[carry.selectedIdx]
            : null
    );

    const activeSelectedSections = chat => {
        if (!chat || !isPlain(chat.available)) return [];
        const out = [];
        for (const sec of CARRY_OVER_SECTIONS) {
            const avail = chat.available[sec.key] === true && !(sec.key === 'apps' && chat.appsUnavailable === true);
            if (avail && carry.sections[sec.key]) out.push(sec.key);
        }
        return out;
    };

    const syncClockInputsFromDom = () => {
        if (typeof box.querySelectorAll !== 'function') return;
        for (const el of box.querySelectorAll('[data-ob-clk]')) {
            const k = el && el.dataset ? el.dataset.obClk : '';
            if (k === 'date' || k === 'day' || k === 'time') {
                fresh.clock[k] = scalarStr(el.value);
                if (k === 'day') fresh.dayBadInput = !!(el.validity && el.validity.badInput === true);
            }
        }
    };

    const refreshInherited = () => {
        const st = readOnboardingStatus(api);
        if (st) {
            if (isPlain(st.target)) target = st.target;
            if (isPlain(st.inherited)) inherited = normalizeInherited(st.inherited);
        }
    };

    const renderCarryTab = (m, s, sameChat) => {
        const busy = isMutBusy() || !sameChat;
        const sel = selectedChat();
        const activeSecs = activeSelectedSections(sel);

        const listNotices = [];
        if (carry.corruptCount > 0) {
            listNotices.push(`${carry.corruptCount} unreadable or corrupt save file${carry.corruptCount === 1 ? '' : 's'} skipped.`);
        }
        if (carry.tooLargeCount > 0) {
            listNotices.push(`${carry.tooLargeCount} save file${carry.tooLargeCount === 1 ? '' : 's'} over the 8 MB limit skipped.`);
        }
        for (const w of carry.warnings) {
            const rawW = scalarStr(w).trim();
            if (carry.corruptCount > 0 && CORE_CORRUPT_WARN_RE.test(rawW)) continue;
            if (carry.tooLargeCount > 0 && CORE_TOOLARGE_WARN_RE.test(rawW)) continue;
            const cw = displayText(m, w, s).trim();
            if (cw && !listNotices.includes(cw)) listNotices.push(cw);
        }
        const noticesHtml = listNotices.length
            ? `<div class="phx-ob-notice is-warn" data-ob-list-warnings><ul class="phx-ob-list">${listNotices.map(n => `<li><small>${esc(n)}</small></li>`).join('')}</ul></div>`
            : '';

        let resultHtml = '';
        if (carry.result && carry.result.ok) {
            const r = carry.result;
            const appKeys = Array.isArray(r.applied) ? r.applied : [];
            const skipKeys = Array.isArray(r.skipped) ? r.skipped : [];
            const reasons = isPlain(r.skippedReasons) ? r.skippedReasons : {};
            const warns = Array.isArray(r.warnings) ? r.warnings : [];
            const rCounts = isPlain(r.counts) ? r.counts : {};
            const lblOf = k => (hasOwn(SECTION_BY_KEY, k) ? SECTION_BY_KEY[k].label : (displayText(m, k, s) || 'Section'));
            const appList = appKeys.map(k => {
                const base = lblOf(k);
                const cnt = hasOwn(rCounts, k) ? safeInt(rCounts[k]) : 0;
                return cnt > 0 ? `${base} (${cnt})` : base;
            });
            const skipList = skipKeys.map(k => {
                const rawR = hasOwn(reasons, k) ? scalarStr(reasons[k]) : '';
                const rLbl = rawR ? (hasOwn(SKIP_REASON_LABELS, rawR) ? SKIP_REASON_LABELS[rawR] : displayText(m, rawR, s)) : '';
                return rLbl ? `${lblOf(k)} (${rLbl})` : lblOf(k);
            });
            const cleanWarns = warns.map(w => displayText(m, w, s).trim()).filter(Boolean);
            const rMode = (r.mode === 'merge' || r.mode === 'replace')
                ? r.mode
                : (carry.mode === 'replace' ? 'replace' : 'merge');
            const resCls = appKeys.length ? 'is-ok' : 'is-info';
            resultHtml = `<div class="phx-ob-notice ${resCls}" data-ob-carry-result role="status">
              <b>${appKeys.length ? `✓ Carry-over complete (${esc(rMode)}).` : 'ℹ Carry-over finished with no changes.'}</b>
              ${appList.length ? `<div><small><b>Applied:</b> ${esc(appList.join(' · '))}</small></div>` : ''}
              ${skipList.length ? `<div><small><b>Skipped:</b> ${esc(skipList.join(' · '))}</small></div>` : ''}
              ${cleanWarns.length ? `<ul class="phx-ob-list">${cleanWarns.map(w => `<li><small class="phx-warn">${esc(w)}</small></li>`).join('')}</ul>` : ''}
              <div><small data-ob-undo-note>${appKeys.length ? '<b>Undo available:</b> revert this carry-over anytime from Phone Sim’s Undo stack (Studio → <b>↶ Undo</b>, “Carry over from sibling chat”).' : 'No sections changed, so no Undo snapshot was added.'}</small></div>
              <div class="phx-row phx-ob-acts" style="margin-top:6px">
                <button type="button" class="menu_button phx-mini" data-ob-act="go-fresh" ${busy ? 'disabled' : ''}>Review chat settings →</button>
                <button type="button" class="menu_button phx-mini phx-ob-primary" data-ob-act="done" ${(isMutBusy() && sameChat) ? 'disabled' : ''}>✓ Done</button>
              </div>
            </div>`;
        }

        const msgHtml = carry.msg && carry.msg.text
            ? `<div class="phx-ob-notice ${carry.msg.tone === 'error' ? 'is-error' : carry.msg.tone === 'warn' ? 'is-warn' : 'is-ok'}" data-ob-carry-msg role="${carry.msg.tone === 'error' ? 'alert' : 'status'}"><small>${esc(carry.msg.text)}</small></div>`
            : '';

        const confirmHtml = carry.pendingConfirm
            ? `<div class="phx-ob-notice is-error" data-ob-confirm-replace role="alert">
                <b>⚠ Confirm replace</b>
                <div><small>${esc(carry.pendingConfirm.message)}</small></div>
                <div class="phx-row phx-ob-acts" style="margin-top:6px">
                  <button type="button" class="menu_button phx-mini phx-red" data-ob-act="confirm-replace" ${busy ? 'disabled' : ''}>Confirm replace</button>
                  <button type="button" class="menu_button phx-mini" data-ob-act="cancel-replace" ${busy ? 'disabled' : ''}>Cancel</button>
                </div>
              </div>`
            : '';

        let listHtml = '';
        if (carry.loading) {
            listHtml = '<div class="phx-ob-empty" data-ob-loading role="status"><small class="phx-dim">⏳ Checking saved chats on this card (read-only, 0 AI calls)…</small></div>';
        } else if (carry.error) {
            listHtml = `<div class="phx-ob-notice is-error" data-ob-list-error role="alert"><small>${esc(carry.error)}</small></div>`;
        } else if (!carry.chats.length) {
            listHtml = `<div class="phx-ob-empty" data-ob-empty>
              <small class="phx-dim">No other saved Phone Sim chats were found for this ${target && target.kind === 'group' ? 'group' : 'card'} yet.</small>
              <div class="phx-row phx-ob-acts">
                <button type="button" class="menu_button phx-mini" data-ob-act="go-fresh" ${busy ? 'disabled' : ''}>Set up this chat fresh →</button>
              </div>
            </div>`;
        } else {
            const listAria = `Saved chats on this ${target && target.kind === 'group' ? 'group' : 'card'}`;
            listHtml = `<div class="phx-ob-chatlist" role="radiogroup" aria-label="${esc(listAria)}" data-ob-chatlist>${carry.chats.map((ch, i) => {
                const isSel = i === carry.selectedIdx;
                const rawLbl = typeof ch.label === 'string' ? ch.label.trim() : '';
                const lbl = rawLbl ? (displayText(m, rawLbl, s).trim() || '(Unnamed chat)') : '(Unnamed chat)';
                const stamp = fmtDateUtc(ch.at);
                const chips = chatSummaryChips(ch);
                const id = makeId(prefix, `chat-${i}`);
                return `<label class="phx-ob-chatrow${isSel ? ' is-on' : ''}" for="${esc(id)}">
                  <input type="radio" id="${esc(id)}" name="${esc(prefix)}-chat" data-ob-chat="${i}" data-no-assist="1" value="${i}" ${isSel ? 'checked' : ''} ${busy ? 'disabled' : ''}>
                  <span class="phx-ob-chatmain">
                    <span class="phx-ob-chattop">
                      <b class="phx-break">${esc(lbl)}</b>
                      ${stamp ? `<small class="phx-dim">${esc(stamp)}</small>` : ''}
                    </span>
                    ${chips.length ? `<span class="phx-ob-badges">${chips.map(cp => `<span class="phx-badge phx-badge-est">${esc(cp)}</span>`).join('')}</span>` : ''}
                  </span>
                </label>`;
            }).join('')}</div>`;
        }

        let optionsHtml = '';
        if (sel && !carry.loading && !carry.error) {
            const selWarns = Array.isArray(sel.warnings) ? sel.warnings.map(w => displayText(m, w, s).trim()).filter(Boolean) : [];
            const secRows = CARRY_OVER_SECTIONS.map(sec => {
                const info = sectionBadgeInfo(sec.key, sel);
                const checked = info.avail && !!carry.sections[sec.key];
                const id = makeId(prefix, `sec-${sec.key}`);
                const badgeCls = info.warn ? 'phx-badge phx-ob-badge-warn' : (info.avail ? 'phx-badge phx-badge-act' : 'phx-badge phx-badge-est');
                let secDesc = sec.desc;
                if (sec.key === 'themes') {
                    secDesc = `${sec.desc} Lock-screen passcodes are not copied.`;
                } else if (sec.key === 'apps') {
                    secDesc = `${sec.desc} App-owned cadences and subscriptions stay paused/disabled and non-app: flags are dropped unless Trust custom-app permissions is checked.`;
                } else if (sec.key === 'rules') {
                    secDesc = `${sec.desc} Already-disabled or spent one-time events stay disabled (enabled: false) until re-enabled in Plot & Automations (enabled events keep their enabled state); app-owned rules and events stay disabled unless Trust custom-app permissions is checked.`;
                }
                const extras = `<span class="${badgeCls}" data-ob-sec-badge="${esc(sec.key)}">${esc(info.text)}</span> ${tip(secDesc)}`;
                return obChk(
                    id,
                    `<input type="checkbox" data-ob-sec="${esc(sec.key)}" data-no-assist="1" ${checked ? 'checked' : ''} ${(!info.avail || busy) ? 'disabled' : ''}>`,
                    esc(sec.label),
                    extras,
                    { cls: info.avail ? '' : 'is-unavail' },
                );
            }).join('');

            const trustRelevant = activeSecs.includes('apps') || activeSecs.includes('rules') || activeSecs.includes('settings');
            const modeId = makeId(prefix, 'carry-mode');
            const owId = makeId(prefix, 'carry-overwrite');
            const trId = makeId(prefix, 'carry-trust');

            optionsHtml = `<div class="phx-sec phx-ob-sec" data-ob-carry-opts>
              <b>Sections to carry over</b>
              ${sel.appsUnavailable === true ? '<div class="phx-ob-notice is-warn" data-ob-apps-unavail><small>⚠ Custom apps are unavailable for this chat because its split apps file could not be read. They stay skipped so existing apps are never overwritten with empty shells.</small></div>' : ''}
              ${selWarns.length ? `<div class="phx-ob-notice is-warn"><ul class="phx-ob-list">${selWarns.map(w => `<li><small>${esc(w)}</small></li>`).join('')}</ul></div>` : ''}
              <div class="phx-grid2">${secRows}</div>
              <div class="phx-ob-subopt">
                ${obChk(
                    trId,
                    `<input type="checkbox" data-ob-opt="trustPermissions" data-no-assist="1" ${(trustRelevant && carry.trustPermissions) ? 'checked' : ''} ${(busy || !trustRelevant) ? 'disabled' : ''}>`,
                    'Trust custom-app permissions &amp; app-owned rules',
                    tip('Security warning: keep off unless you trust the source chat. When off, custom-app permissions are downgraded, app-owned rules/events/cadences and subscriptions stay disabled or paused, non-app: flags and apps.allowedFlags are dropped, and requireUserGesture stays on. Lock-screen passcodes are never copied.'),
                )}
              </div>
              <div class="phx-grid2">
                ${obFld(
                    modeId,
                    'Carry-over mode',
                    `<select class="text_pole" data-ob-opt="mode" data-no-assist="1" ${busy ? 'disabled' : ''}>${optHtml('merge', carry.mode, 'Merge (keep existing chat data)')}${optHtml('replace', carry.mode, 'Replace selected sections')}</select>`,
                )}
                ${obChk(
                    owId,
                    `<input type="checkbox" data-ob-opt="overwriteMatches" data-no-assist="1" ${(carry.mode === 'merge' && carry.overwriteMatches) ? 'checked' : ''} ${(busy || carry.mode !== 'merge') ? 'disabled' : ''}>`,
                    'Overwrite matching items (merge)',
                    tip('When merging, replace existing records with matching IDs/UIDs instead of keeping this chat’s copy.'),
                )}
              </div>
              ${carry.mode === 'replace' ? '<div class="phx-ob-notice is-warn" data-ob-replace-warn><small>⚠ <b>Replace mode</b> replaces only the checked sections above. Messages, turn counter, story clock, feeds, quests, clues, burners, and unchecked sections are kept. You will be asked to confirm if this chat already has data.</small></div>' : ''}
              <div class="phx-row phx-ob-acts">
                <button type="button" class="menu_button${carry.mode === 'replace' ? ' phx-red' : ' phx-ob-primary'}" data-ob-act="apply-carry" ${(busy || carry.loading || !activeSecs.length) ? 'disabled' : ''}>${applyBusy ? 'Applying…' : `Apply carry-over (${activeSecs.length})`}</button>
                <small class="phx-dim">Single Undo snapshot · API keys &amp; URLs excluded.</small>
              </div>
            </div>`;
        }

        const kindLabel = (target && target.kind === 'group') ? 'Group' : 'Card';
        const targetName = (target && typeof target.name === 'string' && target.name.trim())
            ? (displayText(m, target.name.trim(), s).trim() || `Current ${kindLabel.toLowerCase()}`)
            : `Current ${kindLabel.toLowerCase()}`;

        return `
          <div class="phx-sec phx-ob-sec" data-ob-target-box>
            <div class="phx-row">
              <span style="flex:1;min-width:0" class="phx-break"><b>${esc(kindLabel)}:</b> <span data-ob-target-name>${esc(targetName)}</span></span>
              <button type="button" class="menu_button phx-mini" data-ob-act="refresh" ${(carry.loading || busy) ? 'disabled' : ''}>${carry.loading ? 'Refreshing…' : '🔄 Refresh'}</button>
            </div>
            ${renderInheritedHtml(inherited)}
          </div>
          ${resultHtml}
          ${msgHtml}
          ${confirmHtml}
          ${noticesHtml}
          ${listHtml}
          ${optionsHtml}
          <div class="phx-row phx-ob-acts phx-ob-series-row">
            <button type="button" class="menu_button phx-mini" data-ob-act="series-carry" ${busy ? 'disabled' : ''}>📖 Full Series Carry-Forward (file)…</button>
            <small class="phx-dim">Import a saved multi-book JSON snapshot from any card or folder.</small>
          </div>`;
    };

    const renderFreshTab = (m, s, sameChat) => {
        const busy = isMutBusy() || !sameChat;
        const baseRaw = readRawSettings(api, { allowFallback: true });
        const tierOpts = povTierOptions(s);

        const fieldState = key => {
            const spec = FRESH_SETTING_SPECS[key];
            const hadOv = isKeyOverridden(api, key);
            const rawForKey = baseRaw || readRawSettings(api, { allowFallback: true, key });
            const gVal = normalizeSettingVal(rawForKey, api, key, spec);
            const isDirty = hasOwn(fresh.dirtyOverrides, key);
            const dVal = isDirty ? fresh.dirtyOverrides[key] : undefined;
            const val = isDirty
                ? (dVal === null ? gVal : dVal)
                : normalizeSettingVal(s, api, key, spec);
            const isChat = isDirty ? dVal !== null : hadOv;
            return { spec, hadOv, gVal, isDirty, val, isChat };
        };

        const scopeBadge = (key, isChat) => (
            isChat
                ? `<span class="phx-badge phx-badge-act" data-ob-badge="${esc(key)}">This chat</span>`
                : `<span class="phx-badge phx-badge-est" data-ob-badge="${esc(key)}">Inherited</span>`
        );

        const renderFreshSelect = (key, caption, optionsOverride = null, tipHtml = '') => {
            const fs = fieldState(key);
            const optsList = optionsOverride || fs.spec.options;
            const id = makeId(prefix, `fs-${key}`);
            const extras = [scopeBadge(key, fs.isChat), tipHtml, obResetBtn(key, `${fs.spec.label} (inherit global)`, busy)].filter(Boolean).join(' ');
            return obFld(
                id,
                caption,
                `<select class="text_pole" data-ob-fs="${esc(key)}" data-no-assist="1" ${busy ? 'disabled' : ''}>${optsList.map(([v, l]) => optHtml(v, fs.val, l)).join('')}</select>`,
                extras,
            );
        };

        const renderFreshChk = (key, caption, tipHtml = '', { cls = '' } = {}) => {
            const fs = fieldState(key);
            const id = makeId(prefix, `fs-${key}`);
            const extras = [scopeBadge(key, fs.isChat), tipHtml, obResetBtn(key, `${fs.spec.label} (inherit global)`, busy)].filter(Boolean).join(' ');
            return obChk(
                id,
                `<input type="checkbox" data-ob-fs="${esc(key)}" data-no-assist="1" ${fs.val ? 'checked' : ''} ${busy ? 'disabled' : ''}>`,
                caption,
                extras,
                { cls },
            );
        };

        const povOpts = eligiblePovOptions(m, s);
        const curPov = povOpts.some(([id]) => id === fresh.pov) ? fresh.pov : '';
        const autoDetect = normalizePovHandoffSettings(s && s.narrator ? s.narrator.povHandoff : undefined).autoDetectHeader;
        const cardOptMap = readCardOptInMap(api, inherited, { allowFallback: sameChat });
        const chatOptMap = normalizeOptInMap(m && m.optInApps);

        const optInRows = OPT_IN_APPS.map(app => {
            const baseSel = hasOwn(chatOptMap, app.id) ? (chatOptMap[app.id] ? 'on' : 'off') : 'inherit';
            const curSel = hasOwn(fresh.dirtyOptIn, app.id) ? fresh.dirtyOptIn[app.id] : baseSel;
            const hasCard = hasOwn(cardOptMap, app.id);
            const inhLbl = hasCard
                ? `Inherit (card: ${cardOptMap[app.id] ? 'On' : 'Off'})`
                : 'Inherit (default: Off)';
            const badge = curSel !== 'inherit'
                ? `<span class="phx-badge phx-badge-act" data-ob-oa-badge="${esc(app.id)}">This chat</span>`
                : (hasCard
                    ? `<span class="phx-badge phx-badge-est" data-ob-oa-badge="${esc(app.id)}">Card: ${cardOptMap[app.id] ? 'On' : 'Off'}</span>`
                    : `<span class="phx-badge phx-badge-est" data-ob-oa-badge="${esc(app.id)}">Inherited</span>`);
            const id = makeId(prefix, `oa-${app.id}`);
            return obFld(
                id,
                `${esc(app.icon)} ${esc(app.label)}`,
                `<select class="text_pole" data-ob-oa="${esc(app.id)}" data-no-assist="1" ${busy ? 'disabled' : ''}>${optHtml('inherit', curSel, inhLbl)}${optHtml('on', curSel, 'On (this chat)')}${optHtml('off', curSel, 'Off (this chat)')}</select>`,
                `${badge} ${tip(app.desc, { cost: app.fillable ? '0-token core · optional AI fill' : '0 tokens' })}`,
            );
        }).join('');

        const msgHtml = fresh.msg && fresh.msg.text
            ? `<div class="phx-ob-notice ${fresh.msg.tone === 'error' ? 'is-error' : fresh.msg.tone === 'warn' ? 'is-warn' : 'is-ok'}" data-ob-fresh-msg role="${fresh.msg.tone === 'error' ? 'alert' : 'status'}"><small>${esc(fresh.msg.text)}</small></div>`
            : '';

        return `
          <small class="phx-dim">Saves strictly to <b>this chat only</b> — global settings are never modified. Only fields you change are saved as overrides; click ↺ to clear an override back to inherited.</small>
          ${msgHtml}
          <div class="phx-sec phx-ob-sec">
            <b>📅 Story clock &amp; weather</b>
            <div class="phx-ob-grid3">
              ${obFld(makeId(prefix, 'clk-date'), 'Start date <small>(YYYY-MM-DD)</small>', `<input class="text_pole" type="text" maxlength="32" data-ob-clk="date" data-no-assist="1" placeholder="e.g. 2026-09-01" value="${esc(fresh.clock.date)}" ${busy ? 'disabled' : ''}>`)}
              ${obFld(makeId(prefix, 'clk-day'), 'Story day', `<input class="text_pole" type="number" min="1" max="${MAX_CLOCK_DAY}" step="1" data-ob-clk="day" data-no-assist="1" placeholder="1" value="${esc(fresh.clock.day)}" ${busy ? 'disabled' : ''}>`)}
              ${obFld(makeId(prefix, 'clk-time'), 'Time <small>(24h HH:MM)</small>', `<input class="text_pole" type="text" maxlength="16" data-ob-clk="time" data-no-assist="1" placeholder="e.g. 09:30" value="${esc(fresh.clock.time)}" ${busy ? 'disabled' : ''}>`)}
            </div>
            <small class="phx-dim" data-ob-clk-hint>Leave a clock field blank to keep its current value.</small>
            <div class="phx-grid2">
              ${renderFreshSelect('weather.climate', 'Climate')}
              ${renderFreshSelect('weather.units', 'Units')}
            </div>
          </div>
          <div class="phx-sec phx-ob-sec">
            <b>🎭 Active POV, style &amp; voice handoff</b>
            <div class="phx-grid2">
              ${obFld(
                  makeId(prefix, 'pov'),
                  'Active POV',
                  `<select class="text_pole" data-ob-pov="1" data-no-assist="1" ${busy ? 'disabled' : ''}><option value="" ${curPov === '' ? 'selected' : ''}>(auto)</option>${povOpts.map(([id, lbl]) => optHtml(id, curPov, lbl)).join('')}</select>`,
                  tip('Only eligible, non-hidden cast members are listed (entities, mysteries, pending, and hide-from-me profiles are excluded).'),
              )}
              ${obChk(
                  makeId(prefix, 'povlock'),
                  `<input type="checkbox" data-ob-povlock="1" data-no-assist="1" ${(curPov && fresh.povLocked) ? 'checked' : ''} ${(busy || !curPov) ? 'disabled' : ''}>`,
                  'Lock active POV',
                  tip('Ignores POV markers in new replies. Applies when a specific character is chosen; selecting (auto) unlocks.'),
              )}
            </div>
            <small class="phx-dim" data-ob-autodetect-note>Auto-detect POV headers (<code>autoDetectHeader</code>) is <b>${autoDetect ? 'on' : 'off'}</b>${autoDetect ? ' — standalone <code>**[POV Name]**</code> or <code>[POV: Name]</code> lines switch POV while unlocked.' : ' — change in Studio → Style &amp; Narrator.'}</small>
            <div class="phx-grid2">
              ${renderFreshSelect('style.perspective', 'Perspective')}
              ${renderFreshSelect('style.narrator', 'Narrator')}
              ${renderFreshChk('style.strictPov', 'Strict POV firewall', tip('Withholds off-POV private texts, inner worlds, and hidden continuity.'))}
              ${renderFreshSelect('narrator.povHandoff.tier', 'POV handoff tier', tierOpts, tip('Which tiered narrator depth receives the voice & POV handoff block.'))}
              ${renderFreshChk('narrator.povHandoff.enabled', 'Narrator voice &amp; POV handoff', tip('0 extra AI calls; 0 tokens when blank.'))}
              ${renderFreshChk('narrator.povHandoff.phoneComms', 'Phone Comms voice handoff', tip('0 extra AI calls; 0 tokens when blank.'))}
            </div>
          </div>
          <div class="phx-sec phx-ob-sec">
            <b>🧩 Opt-in built-in apps <small class="phx-dim">(this chat)</small></b>
            <div class="phx-grid2">${optInRows}</div>
          </div>
          <div class="phx-sec phx-ob-sec">
            <b>⚡ Chat AI &amp; automation pace</b>
            <div class="phx-grid2">
              ${renderFreshChk('ai.auto', 'Auto-expand new &lt;phone&gt; tags', tip('1 expand call per new tag.'))}
              ${renderFreshChk('ai.pauseBackground', 'Pause background AI', tip('0 background tokens while paused.'))}
              ${renderFreshChk('photos.callbacks.enabled', 'Photo-bank callbacks', tip('0 extra AI calls; 0 tokens on miss.'))}
              ${renderFreshChk('weather.autoWeatherAlerts', 'Auto weather broadcast alerts', tip('Turns warning/extreme Weather advisories into zero-token broadcast alerts.'))}
            </div>
          </div>`;
    };

    const render = ({ keepFocus = true, focusSel = '', resetScroll = false } = {}) => {
        if (closed) return;
        const snap = keepFocus ? captureUiState(box) : null;
        const sameChat = isSameChat();
        if (!sameChat) {
            abortForStale();
            staleRendered = true;
        } else {
            staleRendered = false;
        }
        const raw = readRawSettings(api, { allowFallback: true, key: 'onboarding.newChatPrompt' });
        const autoPromptOn = normalizeOnboardingSettings(raw && raw.onboarding).newChatPrompt;
        const noPromptId = makeId(prefix, 'noprompt');
        const busy = isMutBusy();

        let tabsHtml = '';
        let mainHtml = '';
        if (!sameChat) {
            mainHtml = '<div class="phx-ob-notice is-warn" data-ob-stale role="alert"><small>⚠ The active chat changed while this popup was open. Close and reopen New-chat setup for the current chat.</small></div>';
        } else {
            const m = readMem(api);
            const s = readSettings(api);
            const tabCarryId = makeId(prefix, 'tab-carry');
            const tabFreshId = makeId(prefix, 'tab-fresh');
            const paneId = makeId(prefix, 'pane');
            const activeTabId = tab === 'carry' ? tabCarryId : tabFreshId;
            tabsHtml = `<div class="phx-ob-tabs" role="tablist" aria-label="New-chat setup options">
              <button type="button" id="${esc(tabCarryId)}" role="tab" class="menu_button phx-mini phx-ob-tab${tab === 'carry' ? ' is-on' : ''}" data-ob-tab="carry" aria-selected="${tab === 'carry' ? 'true' : 'false'}" aria-controls="${esc(paneId)}" tabindex="${tab === 'carry' ? '0' : '-1'}" ${busy ? 'disabled' : ''}>📂 Carry over from this card’s chats</button>
              <button type="button" id="${esc(tabFreshId)}" role="tab" class="menu_button phx-mini phx-ob-tab${tab === 'fresh' ? ' is-on' : ''}" data-ob-tab="fresh" aria-selected="${tab === 'fresh' ? 'true' : 'false'}" aria-controls="${esc(paneId)}" tabindex="${tab === 'fresh' ? '0' : '-1'}" ${busy ? 'disabled' : ''}>✨ Set up this chat fresh</button>
            </div>`;
            mainHtml = `<div class="phx-ob-body" id="${esc(paneId)}" role="tabpanel" aria-labelledby="${esc(activeTabId)}" data-ob-pane="${esc(tab)}">
              ${tab === 'carry' ? renderCarryTab(m, s, true) : renderFreshTab(m, s, true)}
            </div>`;
        }

        box.innerHTML = `
          <div class="phx-ob-head">
            <div class="phx-row">
              <h3 style="margin:0;flex:1">🆕 New-Chat Setup</h3>
              <span class="phx-badge phx-badge-act">0 AI calls</span>
            </div>
            ${tabsHtml}
          </div>
          ${mainHtml}
          <div class="phx-ob-foot">
            <div class="phx-row phx-ob-foot-row">
              ${obChk(
                  noPromptId,
                  `<input type="checkbox" data-ob-noprompt="1" data-no-assist="1" ${!autoPromptOn ? 'checked' : ''}>`,
                  'Don’t show automatically on new chats',
                  tip('Applies to all chats (global-only). You can still open New-chat setup anytime from the Extensions drawer or Studio → Display & Notifications.'),
              )}
              <span style="flex:1"></span>
              <div class="phx-row phx-ob-acts">
                ${(sameChat && tab === 'fresh') ? `
                  <button type="button" class="menu_button phx-mini" data-ob-act="save-wizard" ${busy ? 'disabled' : ''}>${saveBusy ? 'Saving…' : 'Save &amp; run AI Story Setup Wizard →'}</button>
                  <button type="button" class="menu_button phx-ob-primary" data-ob-act="save-fresh" ${busy ? 'disabled' : ''}>${saveBusy ? 'Saving…' : 'Save &amp; finish'}</button>
                ` : ''}
                <button type="button" class="menu_button phx-mini" data-ob-act="${appliedAny ? 'done' : 'skip'}" ${busy && sameChat ? 'disabled' : ''}>${appliedAny ? '✓ Done' : 'Skip'}</button>
              </div>
            </div>
          </div>`;

        if (snap) restoreUiState(box, snap);
        if (resetScroll || focusSel) focusAndScroll(box, focusSel, { resetScroll });
    };

    const clearCarryList = () => {
        carry.chats = [];
        carry.selectedIdx = -1;
        carry.corruptCount = 0;
        carry.tooLargeCount = 0;
        carry.warnings = [];
    };

    const loadSiblings = async ({ initial = false } = {}) => {
        if (closed || isMutBusy()) return;
        if (!isSameChat()) { render({ keepFocus: !initial }); return; }
        if (!api || typeof api.listSiblingChats !== 'function') {
            clearCarryList();
            carry.loading = false;
            carry.loaded = true;
            carry.error = 'Sibling-chat discovery is unavailable.';
            if (initial || tab === 'carry') render({ keepFocus: !initial });
            return;
        }
        abortQuietly(listCtrl);
        const ctrl = makeAbortController();
        listCtrl = ctrl;
        const mySeq = ++listSeq;
        const prevFile = selectedChat() ? selectedChat().file : carry.lastSelectedFile;
        const prevCardOptIn = Object.assign({}, inherited.cardOptInApps);
        carry.loading = true;
        carry.error = '';
        carry.pendingConfirm = null;
        carry.corruptCount = 0;
        carry.tooLargeCount = 0;
        carry.warnings = [];
        if (initial || tab === 'carry') render({ keepFocus: !initial });
        try {
            const listOpts = ctrl && ctrl.signal ? { signal: ctrl.signal } : {};
            const res = await api.listSiblingChats(listOpts);
            if (closed || mySeq !== listSeq || (ctrl && ctrl.signal.aborted)) return;
            if (!isSameChat()) {
                carry.loading = false;
                render();
                return;
            }
            if (res && res.aborted) {
                carry.loading = false;
                clearCarryList();
                carry.error = 'Sibling-chat scan was cancelled.';
                if (tab !== 'fresh') render();
                return;
            }
            if (!res || res.ok === false) {
                carry.loading = false;
                carry.loaded = true;
                clearCarryList();
                carry.error = errorText(readMem(api), (res && res.error) || 'Could not list sibling chats.', readSettings(api), 'Could not list sibling chats.');
                if (tab !== 'fresh') render();
                return;
            }
            if (isPlain(res.target)) target = res.target;
            if (isPlain(res.inherited)) inherited = normalizeInherited(res.inherited);
            const chats = Array.isArray(res.chats) ? res.chats.filter(c => isPlain(c) && typeof c.file === 'string' && c.file.length > 0) : [];
            carry.chats = chats;
            carry.corruptCount = safeInt(res.corruptCount);
            carry.tooLargeCount = safeInt(res.tooLargeCount);
            carry.warnings = Array.isArray(res.warnings) ? res.warnings.slice() : [];
            if (!chats.length) {
                carry.selectedIdx = -1;
            } else {
                const keepIdx = prevFile ? chats.findIndex(c => c.file === prevFile) : -1;
                carry.selectedIdx = keepIdx >= 0 ? keepIdx : 0;
            }
            const nextFile = carry.selectedIdx >= 0 ? chats[carry.selectedIdx].file : '';
            if (!nextFile || (prevFile && nextFile !== prevFile)) {
                carry.trustPermissions = false;
            }
            carry.lastSelectedFile = nextFile;
            carry.loading = false;
            carry.loaded = true;
            const inhChanged = !valuesEqual(prevCardOptIn, inherited.cardOptInApps);
            if (tab !== 'fresh' || inhChanged) {
                if (tab === 'fresh') syncClockInputsFromDom();
                render();
            }
        } catch (err) {
            if (closed || mySeq !== listSeq || (ctrl && ctrl.signal.aborted)) return;
            carry.loading = false;
            carry.loaded = true;
            clearCarryList();
            const same = isSameChat();
            if (same) {
                carry.error = isAbortLike(err, null)
                    ? 'Sibling-chat scan was cancelled.'
                    : errorText(readMem(api), errMsgOf(err, 'Could not list sibling chats.'), readSettings(api), 'Could not list sibling chats.');
            }
            if (!same || tab !== 'fresh') render();
        } finally {
            if (listCtrl === ctrl) listCtrl = null;
        }
    };

    const runCarryApply = async ({ confirmReplace = false } = {}) => {
        if (closed || closeRequested || isMutBusy() || carry.loading || carry.error) return;
        if (!isSameChat()) { render(); return; }
        const sel = selectedChat();
        const sections = activeSelectedSections(sel);
        if (!sel || !sections.length) return;
        if (!api || typeof api.applySiblingCarryOver !== 'function') {
            carry.msg = { tone: 'error', text: 'Carry-over is unavailable.' };
            render();
            return;
        }
        abortQuietly(applyCtrl);
        const ctrl = makeAbortController();
        applyCtrl = ctrl;
        const epoch0 = currentEpoch;
        applyBusy = true;
        carry.msg = null;
        carry.pendingConfirm = null;
        carry.result = null;
        const trustRelevant = sections.includes('apps') || sections.includes('rules') || sections.includes('settings');
        const reqOpts = {
            sections,
            mode: carry.mode,
            overwriteMatches: carry.mode === 'merge' ? !!carry.overwriteMatches : false,
            trustPermissions: trustRelevant ? !!carry.trustPermissions : false,
            confirmReplace: confirmReplace === true,
            chatId,
            chatEpoch: epoch0,
        };
        if (ctrl && ctrl.signal) reqOpts.signal = ctrl.signal;
        render();
        try {
            const res = await api.applySiblingCarryOver(sel.file, reqOpts);
            if (closed) return;
            const liveMem = readMem(api);
            const liveId = readChatId(api);
            const liveEpoch = readEpoch(api);
            if (res && res.ok) {
                if (liveMem !== initMem || liveId !== chatId) return;
                const nextEpoch = (Number.isInteger(res.chatEpoch) && (res.chatEpoch === epoch0 || res.chatEpoch === epoch0 + 1))
                    ? res.chatEpoch
                    : (res.chatEpoch === undefined ? epoch0 : null);
                if (nextEpoch === null || liveEpoch !== nextEpoch) return;
                currentEpoch = nextEpoch;
                outcome.chatEpoch = currentEpoch;
                const appKeys = Array.isArray(res.applied) ? res.applied : [];
                carry.result = res;
                carry.msg = null;
                carry.pendingConfirm = null;
                if (appKeys.length > 0) {
                    appliedAny = true;
                    outcome.applied = true;
                    outcome.changed = true;
                    emitToast('success', 'Carried over setup from sibling chat. Undo is available in Studio.', api, { timeOut: 3000, mem: initMem });
                } else {
                    emitToast('info', 'Carry-over finished with no changes.', api, { timeOut: 2500, mem: initMem });
                }
                refreshInherited();
                if (appKeys.length > 0) {
                    const merged = mergeFreshDraftAfterCarry(fresh, makeFreshDraft(api, liveMem), appKeys);
                    fresh = merged.draft;
                    if (merged.note) carry.msg = { tone: 'warn', text: merged.note };
                }
                runSyncHook(api, onSync);
                if (appKeys.length > 0) {
                    if (onRedraw) safeCall(onRedraw);
                    if (onWeatherChange && (appKeys.includes('settings') || appKeys.includes('world'))) safeCall(onWeatherChange);
                }
                return;
            }
            if (liveMem !== initMem || liveId !== chatId || liveEpoch !== currentEpoch) return;
            const s = readSettings(api);
            if (res && res.needsConfirm === true) {
                carry.pendingConfirm = {
                    message: errorText(liveMem, res.error, s, 'This chat already has Phone Sim data or overrides. Confirm to replace the selected sections.'),
                };
                return;
            }
            if (res && res.busy) {
                carry.msg = { tone: 'warn', text: errorText(liveMem, res.error, s, 'Another carry-over is already running. Please wait and try again.') };
                return;
            }
            if (res && res.crossCard) {
                carry.msg = { tone: 'error', text: errorText(liveMem, res.error, s, 'That chat belongs to a different card or group. Use Full Series Carry-Forward (file) instead.') };
                return;
            }
            if (res && res.aborted) {
                carry.msg = { tone: 'warn', text: errorText(liveMem, res.error, s, 'Carry-over was cancelled.') };
                return;
            }
            const msg = errorText(liveMem, (res && res.error) || 'Carry-over failed.', s, 'Carry-over failed.');
            carry.msg = { tone: 'error', text: msg };
            emitToast('error', msg, api, { mem: initMem, settings: s, fallback: 'Carry-over failed.' });
        } catch (err) {
            if (closed || (ctrl && ctrl.signal.aborted)) return;
            if (isSameChat()) {
                if (isAbortLike(err, null)) {
                    carry.msg = { tone: 'warn', text: 'Carry-over was cancelled.' };
                } else {
                    const s = readSettings(api);
                    const msg = errorText(readMem(api), errMsgOf(err, 'Carry-over failed.'), s, 'Carry-over failed.');
                    carry.msg = { tone: 'error', text: msg };
                    emitToast('error', msg, api, { mem: initMem, settings: s, fallback: 'Carry-over failed.' });
                }
            }
        } finally {
            applyBusy = false;
            if (applyCtrl === ctrl) applyCtrl = null;
            if (!closed) render();
        }
    };

    const buildFreshPatch = () => {
        syncClockInputsFromDom();
        const patch = {};
        const clkPatch = {};
        const dDate = fresh.clock.date.trim();
        const dDay = fresh.clock.day.trim();
        const dTime = fresh.clock.time.trim();
        if (dDate && dDate !== fresh.clockInit.date) clkPatch.date = dDate;
        if (dDay && dDay !== fresh.clockInit.day) {
            clkPatch.day = /^-?\d+$/.test(dDay) ? Number(dDay) : dDay;
        }
        if (dTime && dTime !== fresh.clockInit.time) clkPatch.time = dTime;
        if (Object.keys(clkPatch).length) patch.clock = clkPatch;

        const povChanged = fresh.pov !== fresh.povInit || (fresh.hadIneligiblePov && fresh.povTouched);
        const lockChanged = fresh.pov !== '' && fresh.povLocked !== fresh.povLockedInit;
        if (povChanged || lockChanged) {
            patch.activePov = fresh.pov;
            if (fresh.pov !== '') patch.povLocked = !!fresh.povLocked;
        }

        const ovKeys = Object.keys(fresh.dirtyOverrides);
        if (ovKeys.length) {
            const ov = {};
            for (const k of ovKeys) {
                if (FRESH_KEY_SET.has(k)) ov[k] = fresh.dirtyOverrides[k];
            }
            if (Object.keys(ov).length) patch.overrides = ov;
        }

        const oaKeys = Object.keys(fresh.dirtyOptIn);
        if (oaKeys.length) {
            const oa = {};
            for (const id of oaKeys) {
                if (!hasOwn(OPT_IN_BY_ID, id)) continue;
                const v = fresh.dirtyOptIn[id];
                oa[id] = v === 'on' ? true : (v === 'off' ? false : 'inherit');
            }
            if (Object.keys(oa).length) patch.optInApps = oa;
        }
        return patch;
    };

    const closePopup = ({ affirmative = true, onFail = null } = {}) => {
        if (closed || closeRequested) return false;
        closeRequested = true;
        let failed = false;
        const fail = () => {
            if (failed || closed) return;
            failed = true;
            closeRequested = false;
            if (typeof onFail === 'function') onFail();
            emitToast('info', 'Click Close to dismiss.', api, { mem: initMem });
            render();
        };
        const ok = requestPopupClose(box, popupRef, stCtx(), {
            affirmative,
            onFail: fail,
            isClosed: () => closed,
        });
        if (!ok) {
            fail();
            return false;
        }
        return true;
    };

    const runFreshSave = async ({ openWizard = false } = {}) => {
        if (closed || closeRequested || isMutBusy()) return;
        if (!isSameChat()) { render(); return; }
        if (!api || typeof api.applyFreshChatSetup !== 'function') {
            fresh.msg = { tone: 'error', text: 'Fresh chat setup is unavailable.' };
            render();
            return;
        }
        const patch = buildFreshPatch();
        if (fresh.dayBadInput || (patch.clock && hasOwn(patch.clock, 'day') && typeof patch.clock.day !== 'number')) {
            fresh.msg = { tone: 'error', text: 'Invalid clock day (expected a positive integer).' };
            render();
            return;
        }
        if (patch.clock && typeof patch.clock.date === 'string') {
            const ym = /^(\d{4})-\d{2}-\d{2}$/.exec(patch.clock.date);
            if (ym && Number(ym[1]) < 1) {
                fresh.msg = { tone: 'error', text: 'Invalid clock date (year must be 0001 or later).' };
                render();
                return;
            }
        }
        const epoch0 = currentEpoch;
        saveBusy = true;
        fresh.msg = null;
        render();
        let shouldClose = false;
        let savedChanged = false;
        try {
            const res = await api.applyFreshChatSetup(patch, {
                chatId,
                chatEpoch: epoch0,
                markPrompted: true,
            });
            if (closed) return;
            const liveMem = readMem(api);
            const liveId = readChatId(api);
            const liveEpoch = readEpoch(api);
            if (!res || !res.ok) {
                if (isSameChat()) {
                    const s = readSettings(api);
                    const msg = errorText(liveMem, (res && res.error) || 'Could not save chat setup.', s, 'Could not save chat setup.');
                    fresh.msg = { tone: 'error', text: msg };
                }
                return;
            }
            if (liveMem !== initMem || liveId !== chatId) return;
            const nextEpoch = (Number.isInteger(res.chatEpoch) && (res.chatEpoch === epoch0 || res.chatEpoch === epoch0 + 1))
                ? res.chatEpoch
                : (res.chatEpoch === undefined ? epoch0 : null);
            if (nextEpoch === null || liveEpoch !== nextEpoch) return;
            currentEpoch = nextEpoch;
            outcome.chatEpoch = currentEpoch;
            const s = readSettings(api);
            savedChanged = !!res.changed;
            appliedAny = appliedAny || savedChanged;
            outcome.saved = true;
            outcome.changed = !!(outcome.changed || savedChanged);
            runSyncHook(api, onSync);
            if (savedChanged) {
                if (onRedraw) safeCall(onRedraw);
                const appOvs = Array.isArray(res.appliedOverrides) ? res.appliedOverrides : [];
                if (onWeatherChange && (appOvs.some(k => String(k).startsWith('weather.')) || (patch.clock && Object.keys(patch.clock).length > 0))) {
                    safeCall(onWeatherChange);
                }
            }
            const rawWarns = Array.isArray(res.warnings) ? res.warnings : [];
            const cleanWarns = rawWarns.map(w => displayText(initMem, w, s).trim()).filter(Boolean);
            const rej = Array.isArray(res.rejected) ? res.rejected.filter(Boolean) : [];
            const summary = cleanWarns.join(' ')
                || (rej.length ? `${rej.length} setting${rej.length === 1 ? '' : 's'} could not be applied.` : '');
            if (summary) {
                emitToast('warning', `Saved with warnings: ${summary}`, api, { timeOut: 4000, mem: initMem, settings: s });
            } else if (rawWarns.some(Boolean)) {
                emitToast('warning', 'Saved with warnings.', api, { timeOut: 4000, mem: initMem, settings: s });
            } else {
                emitToast('success', savedChanged ? 'Saved setup for this chat.' : 'Chat setup finished.', api, { timeOut: 2500, mem: initMem, settings: s });
            }
            if (openWizard) pendingAction = 'story-setup';
            shouldClose = true;
        } catch (err) {
            if (!closed && isSameChat()) {
                fresh.msg = {
                    tone: 'error',
                    text: errorText(readMem(api), errMsgOf(err, 'Could not save chat setup.'), readSettings(api), 'Could not save chat setup.'),
                };
            }
        } finally {
            saveBusy = false;
            if (!closed) {
                if (shouldClose) {
                    closePopup({
                        affirmative: true,
                        onFail: () => {
                            pendingAction = null;
                            outcome.openWizard = false;
                            if (isSameChat()) {
                                fresh = makeFreshDraft(api, readMem(api));
                                fresh.msg = {
                                    tone: 'ok',
                                    text: savedChanged
                                        ? 'Saved setup for this chat. Click Close to dismiss.'
                                        : 'Chat setup finished. Click Close to dismiss.',
                                };
                            }
                        },
                    });
                } else {
                    render();
                }
            }
        }
    };

    const onInput = e => {
        if (closed || closeRequested || isMutBusy() || !isSameChat()) return;
        const t = e && e.target;
        if (!t || !t.dataset) return;
        const k = t.dataset.obClk;
        if (k === 'date' || k === 'day' || k === 'time') {
            fresh.clock[k] = scalarStr(t.value);
            if (k === 'day') fresh.dayBadInput = !!(t.validity && t.validity.badInput === true);
        }
    };

    const onChange = e => {
        if (closed || closeRequested) return;
        const t = e && e.target;
        if (!t || !t.dataset) return;

        if (t.dataset.obNoprompt !== undefined) {
            const res = updateNewChatPrompt(api, !t.checked, onSync, syncToken);
            if (res && res.ok === false) {
                emitToast('error', res.error || 'Could not update onboarding setting.', api, { mem: initMem, fallback: 'Could not update onboarding setting.' });
                render();
            }
            return;
        }

        if (!isSameChat()) { render(); return; }
        if (isMutBusy()) return;

        if (t.dataset.obChat !== undefined) {
            const rawIdx = scalarStr(t.dataset.obChat);
            if (!/^\d+$/.test(rawIdx)) return;
            const idx = Number(rawIdx);
            if (Number.isInteger(idx) && idx >= 0 && idx < carry.chats.length) {
                if (idx !== carry.selectedIdx) carry.trustPermissions = false;
                carry.selectedIdx = idx;
                carry.lastSelectedFile = carry.chats[idx].file;
                carry.pendingConfirm = null;
                carry.msg = null;
                render();
            }
            return;
        }

        if (t.dataset.obSec) {
            const key = t.dataset.obSec;
            if (hasOwn(SECTION_BY_KEY, key)) {
                const sel = selectedChat();
                if (!sel || carry.loading || carry.error || !sectionBadgeInfo(key, sel).avail) return;
                carry.sections[key] = !!t.checked;
                carry.pendingConfirm = null;
                render();
            }
            return;
        }

        if (t.dataset.obOpt) {
            const k = t.dataset.obOpt;
            if (k === 'mode') {
                carry.mode = t.value === 'replace' ? 'replace' : 'merge';
                carry.pendingConfirm = null;
                render();
            } else if (k === 'overwriteMatches') {
                carry.overwriteMatches = !!t.checked;
                carry.pendingConfirm = null;
                render();
            } else if (k === 'trustPermissions') {
                carry.trustPermissions = !!t.checked;
                carry.pendingConfirm = null;
                render();
            }
            return;
        }

        if (t.dataset.obClk) {
            const k = t.dataset.obClk;
            if (k === 'date' || k === 'day' || k === 'time') {
                fresh.clock[k] = scalarStr(t.value);
                if (k === 'day') fresh.dayBadInput = !!(t.validity && t.validity.badInput === true);
            }
            return;
        }

        if (t.dataset.obPov !== undefined) {
            syncClockInputsFromDom();
            const m = readMem(api);
            const optsList = eligiblePovOptions(m, readSettings(api));
            const next = scalarStr(t.value);
            fresh.pov = (next && optsList.some(([id]) => id === next)) ? next : '';
            fresh.povTouched = true;
            if (!fresh.pov) fresh.povLocked = false;
            render();
            return;
        }

        if (t.dataset.obPovlock !== undefined) {
            fresh.povLocked = !!(fresh.pov && t.checked);
            return;
        }

        if (t.dataset.obFs) {
            syncClockInputsFromDom();
            const key = t.dataset.obFs;
            if (!FRESH_KEY_SET.has(key) || !hasOwn(FRESH_SETTING_SPECS, key)) return;
            const spec = FRESH_SETTING_SPECS[key];
            let next;
            if (spec.kind === 'boolean') {
                next = !!t.checked;
            } else {
                next = scalarStr(t.value);
                if (!spec.options.some(x => x[0] === next)) { render(); return; }
            }
            const hadOv = isKeyOverridden(api, key);
            if (hadOv) {
                const curM = readMem(api);
                const ovSrc = (curM && isPlain(curM.settingsOverride)) ? curM.settingsOverride : null;
                const origOv = ovSrc ? getByPath(ovSrc, key) : undefined;
                if (origOv !== undefined && valuesEqual(next, origOv)) {
                    delete fresh.dirtyOverrides[key];
                } else {
                    fresh.dirtyOverrides[key] = next;
                }
            } else {
                const raw = readRawSettings(api, { allowFallback: true, key });
                const gVal = normalizeSettingVal(raw, api, key, spec);
                if (valuesEqual(next, gVal)) delete fresh.dirtyOverrides[key];
                else fresh.dirtyOverrides[key] = next;
            }
            render();
            return;
        }

        if (t.dataset.obOa) {
            syncClockInputsFromDom();
            const appId = t.dataset.obOa;
            if (!hasOwn(OPT_IN_BY_ID, appId)) return;
            const v = scalarStr(t.value);
            const next = (v === 'on' || v === 'off') ? v : 'inherit';
            const m = readMem(api);
            const chatMap = normalizeOptInMap(m && m.optInApps);
            const baseSel = hasOwn(chatMap, appId) ? (chatMap[appId] ? 'on' : 'off') : 'inherit';
            if (next === baseSel) delete fresh.dirtyOptIn[appId];
            else fresh.dirtyOptIn[appId] = next;
            render();
        }
    };

    const onClick = async e => {
        if (closed || closeRequested) return;
        const t = e && e.target;
        if (!t || typeof t.closest !== 'function') return;

        const sr = t.closest('[data-sreset]');
        if (sr && !sr.disabled) {
            if (typeof e.preventDefault === 'function') e.preventDefault();
            if (typeof e.stopPropagation === 'function') e.stopPropagation();
            if (isMutBusy()) return;
            if (!isSameChat()) { render(); return; }
            const key = sr.dataset && sr.dataset.sreset;
            if (key && FRESH_KEY_SET.has(key)) {
                syncClockInputsFromDom();
                const hadOv = isKeyOverridden(api, key);
                const wasDirty = hasOwn(fresh.dirtyOverrides, key);
                const alreadyCleared = hadOv && wasDirty && fresh.dirtyOverrides[key] === null;
                if (hadOv) fresh.dirtyOverrides[key] = null;
                else delete fresh.dirtyOverrides[key];
                if ((hadOv && !alreadyCleared) || (!hadOv && wasDirty)) {
                    emitToast('info', hadOv ? 'Will clear chat override to inherited on save.' : 'Reverted to inherited value.', api, { timeOut: 2000, mem: initMem });
                }
                render();
            }
            return;
        }

        const tabBtn = t.closest('[data-ob-tab]');
        if (tabBtn && !tabBtn.disabled && !isMutBusy()) {
            if (!isSameChat()) { render(); return; }
            const nextTab = tabBtn.dataset && tabBtn.dataset.obTab === 'fresh' ? 'fresh' : 'carry';
            if (nextTab !== tab) {
                if (tab === 'fresh') syncClockInputsFromDom();
                tab = nextTab;
                render({ keepFocus: true, resetScroll: true });
            }
            return;
        }

        const actBtn = t.closest('[data-ob-act]');
        if (!actBtn || actBtn.disabled) return;
        const act = actBtn.dataset && actBtn.dataset.obAct;
        if (act === 'refresh') { await loadSiblings(); return; }
        if (act === 'go-fresh' && !isMutBusy()) {
            if (!isSameChat()) { render(); return; }
            tab = 'fresh';
            render({ keepFocus: false, focusSel: '[data-ob-tab="fresh"]', resetScroll: true });
            return;
        }
        if (act === 'apply-carry') { await runCarryApply({ confirmReplace: false }); return; }
        if (act === 'confirm-replace') {
            if (!carry.pendingConfirm) return;
            await runCarryApply({ confirmReplace: true });
            return;
        }
        if (act === 'cancel-replace') {
            if (isMutBusy()) return;
            carry.pendingConfirm = null;
            render();
            return;
        }
        if (act === 'series-carry' && !isMutBusy()) {
            if (!isSameChat()) { render(); return; }
            pendingAction = 'series-carry';
            closePopup({
                affirmative: true,
                onFail: () => {
                    pendingAction = null;
                    outcome.openSeries = false;
                },
            });
            return;
        }
        if (act === 'save-fresh') { await runFreshSave({ openWizard: false }); return; }
        if (act === 'save-wizard') { await runFreshSave({ openWizard: true }); return; }
        if ((act === 'skip' || act === 'done') && (!isMutBusy() || !isSameChat())) {
            if (act === 'skip') outcome.skipped = true;
            closePopup({
                affirmative: act === 'done',
                onFail: () => { if (act === 'skip') outcome.skipped = false; },
            });
        }
    };

    const onKeyDown = e => {
        if (closed || closeRequested || isMutBusy()) return;
        const t = e && e.target;
        const tabBtn = t && typeof t.closest === 'function' ? t.closest('[data-ob-tab]') : null;
        if (!tabBtn || tabBtn.disabled) return;
        if (!isSameChat()) { render(); return; }
        const tabs = ['carry', 'fresh'];
        const curIdx = tabs.indexOf(tabBtn.dataset && tabBtn.dataset.obTab);
        if (curIdx < 0) return;
        const nextIdx = nextTabIndexForKey(e, tabs.length, curIdx);
        if (nextIdx < 0) return;
        const nextTab = tabs[nextIdx];
        if (nextTab !== tab) {
            if (tab === 'fresh') syncClockInputsFromDom();
            tab = nextTab;
        }
        render({ keepFocus: false, focusSel: `[data-ob-tab="${nextTab}"]`, resetScroll: true });
    };

    const onExternalSync = () => {
        if (closed || closeRequested) return;
        if (isMutBusy() && readMem(api) === initMem && readChatId(api) === chatId) return;
        if (!isSameChat() && !staleRendered) render();
    };

    let destroyed = false;
    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        closed = true;
        popupRef = null;
        _activeSyncHooks.delete(onExternalSync);
        ++listSeq;
        abortQuietly(listCtrl);
        abortQuietly(applyCtrl);
        listCtrl = null;
        applyCtrl = null;
        if (tipsCtrl && typeof tipsCtrl.destroy === 'function') safeCall(() => tipsCtrl.destroy());
        tipsCtrl = null;
        if (typeof box.removeEventListener === 'function') {
            box.removeEventListener('input', onInput);
            box.removeEventListener('change', onChange);
            box.removeEventListener('click', onClick);
            box.removeEventListener('keydown', onKeyDown);
        }
    };

    let popupFinished = false;
    try {
        if (typeof box.addEventListener === 'function') {
            box.addEventListener('input', onInput);
            box.addEventListener('change', onChange);
            box.addEventListener('click', onClick);
            box.addEventListener('keydown', onKeyDown);
        }
        _activeSyncHooks.add(onExternalSync);
        tipsCtrl = bindTooltips(box);
        const c = stCtx();
        if (!c || typeof c.callGenericPopup !== 'function' || !c.POPUP_TYPE) {
            return { ok: false, aborted: true, reason: 'no-dom' };
        }
        void loadSiblings({ initial: true });
        await c.callGenericPopup(box, c.POPUP_TYPE.TEXT, '', {
            okButton: 'Close',
            wide: true,
            large: true,
            allowVerticalScrolling: true,
            onOpen: popup => { if (!closed && popup && typeof popup === 'object') popupRef = popup; },
            onClosing: () => {
                if (isMutBusy() && isSameChat()) {
                    emitToast('warning', 'Please wait for the current operation to finish.', api, { mem: initMem });
                    return false;
                }
                destroy();
                return true;
            },
        });
        popupFinished = true;
    } finally {
        destroy();
    }

    if (popupFinished) {
        outcome.chatEpoch = currentEpoch;
        markPromptedOnce();
        const act = pendingAction;
        pendingAction = null;
        outcome.openSeries = false;
        outcome.openWizard = false;
        const notifyExternalChange = () => {
            runSyncHook(api, onSync);
            if (onRedraw) safeCall(onRedraw);
            if (onWeatherChange) safeCall(onWeatherChange);
        };
        if (act === 'series-carry' && isSameChat()) {
            outcome.openSeries = true;
            launchAfterClose(
                () => onOpenSeriesCarry(api, { tab: 'import', onImported: notifyExternalChange }),
                api,
                { mem: initMem },
            );
        } else if (act === 'story-setup' && isSameChat()) {
            const setupOpts = { onChange: notifyExternalChange };
            if (api && typeof api.openStorySetup === 'function') {
                outcome.openWizard = true;
                launchAfterClose(
                    () => api.openStorySetup(setupOpts),
                    api,
                    { checkResult: true, fallback: 'Could not open Story Setup Wizard.', mem: initMem },
                );
            } else if (typeof onOpenStorySetup === 'function') {
                outcome.openWizard = true;
                launchAfterClose(
                    () => onOpenStorySetup(api, setupOpts),
                    api,
                    { checkResult: true, fallback: 'Could not open Story Setup Wizard.', mem: initMem },
                );
            } else {
                emitToast('warning', 'Story Setup Wizard is unavailable.', api, { mem: initMem });
            }
        }
    }

    return outcome;
}

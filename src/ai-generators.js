// User-triggered AI proposal generators, 5-step Story Setup Wizard backend,
// profile-fill field normalization/application, and card/group theme helpers.
// Built on src/ai-propose.js; never silently mutates chat memory during propose*.

import { slug, GROUP_VIBES } from './engine.js';
import {
    KINDS, HINT_LEVELS, NETWORK_TYPES, CHANNELS, ENTITY_TYPES, TARGET_MODES,
    FILL_FIELDS, NARRATIVE_FIELD_KEYS, ALL_FILL_FIELDS, REL_TYPES, REL_NO_NUMBER, defaultMystery, defaultOutreach, defaultActivity,
    normalizeProfile, hexColor, paletteFrom, bubblesOf, kindOf,
} from './profiles.js';
import { STYLE_DIALS, styleOf } from './style.js';
import { WORLD_SECTIONS, normalizeSheet } from './world.js';
import * as WDES from './world-design.js';
import * as WX from './weather.js';
import * as NAMES from './names.js';
import * as EPI from './epistemic.js';
import * as ARCS from './arcs.js';
import * as AP from './app-patch.js';
import * as AB from './app-bridge.js';
import * as AM from './asset-manifest.js';
import * as BUD from './budget.js';
import * as P from './prompts.js';
import { readJsonDetailed, enqueueFileOp, deleteThemeFile } from './vault.js';
import { newRule, RULE_ACTIONS, OFTEN_MODES, SCOPES, WEEKDAYS as RULE_WEEKDAYS, PHOTO_WHERE, ruleSummary } from './rules.js';
import { newEvent, EVENT_TYPES, EVENT_OUTPUTS, EVENT_MODES, TIMING_KINDS, EVERY_UNITS, TRIGGER_TYPES } from './events.js';
import { containsArcPremise } from './phone-interactions.js';
import * as NH from './narrative-handoff.js';
import {
    BAD_KEYS, isSafeKey,
    flattenHiddenTags, stripHiddenTags, maskSensitiveText,
    scrubProseCredentials, normalizeSourceSelection, stripSpoilerTags,
    sliceGraphemes, computeTextDiff, hostSnapshot,
    collectProposalSources, estimateProposalTokens,
    normalizeProposal, normalizeProposalItem, diffProposalItems,
    applySettingPaths, API_MIX_PRESETS, previewApiMixPreset, applyApiMixPreset,
    getThemeProposeProvider, listOptInApps,
    registerProposalApplier, bindProposalApplier, bindProposalMemory,
    runProposal, applyProposal,
} from './ai-propose.js';

const { cloneSanitized, sanitizeJsonObject, readCardTheme, writeCardTheme, readGroupTheme, writeGroupTheme, cardThemeFile, groupThemeFile } = AM;
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const clamp = (v, min, max, dflt) => {
    const n = Number(v);
    return (v === '' || v == null || !Number.isFinite(n)) ? dflt : Math.max(min, Math.min(max, Math.round(n)));
};
const str = (v, max = 500) => BUD.sliceSafeHead(String(v == null ? '' : v).trim(), max);
const cleanOut = (v, max = 500) => str(stripHiddenTags(String(v == null ? '' : v)), max);
const HIDDEN_PLACEHOLDER = '[Hidden — spoiler-safe]';
const SEALED_PLACEHOLDERS = new Set(['[Sealed — hidden from you]', HIDDEN_PLACEHOLDER, '[Hidden — spoiler-safe mystery]']);
const isSealedPlaceholder = v => typeof v === 'string' && SEALED_PLACEHOLDERS.has(v.trim());
const COMBINING_RE = /[\u0300-\u036f]/g;
const foldText = v => String(v == null ? '' : v).normalize('NFKD').toLowerCase().replace(COMBINING_RE, '');
const collapseWs = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
const parseTime24 = v => {
    const tm = /^(\d{1,2}):(\d{2})$/.exec(String(v == null ? '' : v).trim());
    if (!tm || Number(tm[1]) > 23 || Number(tm[2]) > 59) return '';
    return `${tm[1].padStart(2, '0')}:${tm[2]}`;
};
const collectStrings = (val, out = [], depth = 0, includeKeys = false) => {
    if (val == null || depth > 6) return out.join(' ');
    if (typeof val === 'string') { if (val) out.push(val); }
    else if (Array.isArray(val)) { for (const x of val) collectStrings(x, out, depth + 1, includeKeys); }
    else if (isPlain(val)) {
        for (const [k, x] of Object.entries(val)) {
            if (BAD_KEYS.has(k)) continue;
            if (includeKeys && x != null && x !== '') {
                out.push(k);
                const sp = k.replace(/[_-]+/g, ' ');
                if (sp !== k) out.push(sp);
            }
            collectStrings(x, out, depth + 1, includeKeys);
        }
    }
    return out.join(' ');
};
const redactCallLogs = (host, callMeta) => {
    if (typeof host?.redactPromptLogEntries !== 'function' || !callMeta) return;
    const ids = Array.isArray(callMeta.promptLogIds)
        ? callMeta.promptLogIds
        : (callMeta.promptLogId ? [callMeta.promptLogId] : []);
    if (ids.length) host.redactPromptLogEntries(ids);
};
const listStr = (v, maxItems = 20, maxLen = 120) => {
    const raw = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/[,;\n]+/) : []);
    const out = [];
    const seen = new Set();
    for (const x of raw) {
        const s = str(x, maxLen);
        if (!s || seen.has(s.toLowerCase())) continue;
        seen.add(s.toLowerCase());
        out.push(s);
        if (out.length >= maxItems) break;
    }
    return out;
};
const randToken = prefix => {
    try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            return `${prefix}${crypto.randomUUID().replace(/-/g, '')}`;
        }
    } catch (e) { /* fallback */ }
    return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
};
const dirLine = opts => {
    const d = str(opts && (opts.direction || opts.prompt || opts.note), 1000);
    return d ? `\nUSER DIRECTION: ${d}` : '';
};
const srcBlock = collected => (collected && collected.text ? `SOURCES:\n${collected.text}` : 'SOURCES:\n(none selected)');
const cloneOrNull = v => (v === undefined ? undefined : (v === null ? null : cloneSanitized(v)));

export const THEME_SCHEMA = 'phonesim-theme/v1';
export const APP_LABEL_MAX = 16;
export const SEALED_PLACEHOLDER = '[Sealed — hidden from you]';
export const SEALED_TTL_MS = 30 * 60 * 1000;
export const SETUP_STEPS = Object.freeze(['basics', 'world', 'cast', 'social', 'apps']);
export const SHARED_FEED_DEFS = Object.freeze([
    Object.freeze(['news', '📰 News', 'news']),
    Object.freeze(['forum', '🗨️ Forum', 'forum']),
    Object.freeze(['social', '📸 Social (public posts)', 'social']),
    Object.freeze(['calendar', '🗓️ Calendar (world events)', 'calendar']),
    Object.freeze(['jobs', '💼 Jobs / postings', 'board']),
]);
export const APP_PURPOSE = Object.freeze({
    chats: 'text messaging',
    contacts: 'address book',
    phone: 'calls and voicemail',
    news: 'news headlines',
    feed: 'news/feed',
    board: 'job or quest postings',
    social: 'social media feed',
    browser: 'web search',
    login: 'secure work portal',
    notes: 'notes',
    gallery: 'photo library',
    camera: 'camera',
    mail: 'email inbox',
    forum: 'discussion boards (like Reddit)',
    weather: 'weather forecast and conditions',
    calendar: 'calendar, dates and world events',
    plot: "the author's story-direction tool (out of world)",
    settings: 'phone settings',
    wallet: 'wallet, balances, receipts, passes and inventory',
    maps: 'maps, places, pins and location sharing',
    voicememos: 'voice memos and audio-log transcripts',
    music: 'music playlists, radio stations and podcasts',
    clock: 'alarms, world clocks and event countdowns',
});

const SKIN_KEYS = ['label', 'icon', 'color'];
const ENTITY_TYPE_SET = new Set(ENTITY_TYPES.map(x => x[0]));
const HINT_LEVEL_SET = new Set(HINT_LEVELS.map(x => x[0]));
const CHANNEL_SET = new Set(CHANNELS.map(x => x[0]));
const TARGET_MODE_SET = new Set(TARGET_MODES.map(x => x[0]));
const NETWORK_TYPE_SET = new Set(NETWORK_TYPES);
const GROUP_VIBE_SET = new Set(GROUP_VIBES.map(x => x[0]));
const RULE_ACTION_SET = new Set(RULE_ACTIONS.map(x => x[0]));
const OFTEN_MODE_SET = new Set(OFTEN_MODES.map(x => x[0]));
const SCOPE_SET = new Set(SCOPES.map(x => x[0]));
const PHOTO_WHERE_SET = new Set(PHOTO_WHERE.map(x => x[0]));
const EVENT_TYPE_SET = new Set(EVENT_TYPES.map(x => x[0]));
const EVENT_OUTPUT_SET = new Set(EVENT_OUTPUTS.map(x => x[0]));
const EVENT_MODE_SET = new Set(EVENT_MODES.map(x => x[0]));
const TIMING_KIND_SET = new Set(TIMING_KINDS.map(x => x[0]));
const EVERY_UNIT_SET = new Set(EVERY_UNITS.map(x => x[0]));
const FILL_FIELD_MAP = new Map(ALL_FILL_FIELDS);
const NARRATIVE_KEY_SET = new Set(NARRATIVE_FIELD_KEYS);
const SEED_KIND_SET = new Set(ARCS.SEED_KINDS.map(x => x[0]));
const OBVIOUS_SET = new Set(ARCS.OBVIOUSNESS.map(x => x[0]));
const BEAT_KIND_SET = new Set(ARCS.BEAT_KINDS.map(x => x[0]));
const STAGE_PHASE_SET = new Set(ARCS.STAGE_PHASES.map(x => x[0]));
const REVEAL_STATE_SET = new Set(AM.REVEAL_STATES);
const TRIGGER_ACTION_SET = new Set(AM.TRIGGER_ACTIONS);
const REL_NO_NUMBER_SET = new Set(REL_NO_NUMBER);
const SEALED_MYSTERY_FIELDS = Object.freeze(['truth', 'linkedTo', 'motive', 'endgame', 'knows', 'nextHint']);
const RESERVED_PROPOSAL_OPTS = new Set([
    'sources', 'defaultSources', 'collectedSources', 'caps', 'tokenCaps', 'maxSourceChars',
    'maxSourceTokens', 'maxMessages', 'loreBooks', 'loreEntryCap', 'maxTokens', 'tier', 'tierOverride',
    'profileId', 'profileIdOverride', 'estimateOnly', 'dryRun', 'inspectAll', 'publicOnly',
    'redactLog', 'includeSecrets', 'includeHiddenMystery', 'signal', 'sleep', 'target',
    'includeDesign', 'direction', 'prompt', 'note', 'force', 'scope', 'enableTicked',
    'providerOpts', 'apply', 'ignoreEpoch', 'allowNoMem', 'recordUndo', 'items',
    'chatEpoch', 'chatId', 'setupStep', 'source',
]);
const OPTIONAL_THEME_BUILTINS = Object.freeze([
    Object.freeze({ id: 'calendar', type: 'calendar', label: 'Calendar', icon: '🗓️', color: '#ef4444' }),
    Object.freeze({ id: 'weather', type: 'weather', label: 'Weather', icon: '🌤️', color: '#0ea5e9' }),
]);

function buildProviderOpts(o) {
    const raw = isPlain(o?.providerOpts) ? cloneSanitized(o.providerOpts) : {};
    const providerOpts = {};
    for (const [k, v] of Object.entries(raw)) {
        if (isSafeKey(k) && !RESERVED_PROPOSAL_OPTS.has(k)) providerOpts[k] = v;
    }
    const mergedOpts = Object.assign({}, providerOpts);
    if (isPlain(o)) {
        for (const [k, v] of Object.entries(o)) {
            if (isSafeKey(k) && k !== 'providerOpts') mergedOpts[k] = v;
        }
    }
    mergedOpts.providerOpts = providerOpts;
    return { providerOpts, opts: mergedOpts };
}

/** Format a locked plot thread entry identically to `src/ui.js`'s `formatLockedLine` (no UI import cycle). */
export function formatLockedLine(x) {
    if (typeof x === 'string') return x.trim();
    if (!x || typeof x !== 'object') return '';
    const lbl = x.label || x.name || x.text || '';
    return (x.premise ? `${lbl} :: ${x.premise}` : lbl).trim();
}

/** Infer climate from DES location, public `m.worldSheet` sections, and `m.world`. */
export function guessStoryClimate(m, desLocation = '') {
    const secs = m && m.worldSheet && isPlain(m.worldSheet.sections) ? m.worldSheet.sections : {};
    const ws = Object.entries(secs)
        .filter(([k, v]) => k !== 'offlimits' && v && !v.hidden && v.text)
        .map(([, v]) => String(v.text))
        .join(' ')
        .slice(0, 3000);
    const wm = m && isPlain(m.world) ? m.world : {};
    const locs = Array.isArray(wm.locations) ? wm.locations.map(l => (l && l.label) || '').join(' ') : '';
    const worldTxt = [locs, wm.location || '', wm.networkName || ''].filter(Boolean).join(' ');
    return WX.guessClimate([desLocation || '', ws, worldTxt].join(' ')) || '';
}

/* ------------------------------------------------------------------ sealed hideFromMe token store */

const _sealed = new Map();
const MAX_SEALED = 100;

function pruneSealed(now = Date.now()) {
    for (const [k, rec] of _sealed.entries()) {
        if (!rec || (now - rec.at) > SEALED_TTL_MS || (rec.memRef && rec.memRef.deref() === undefined)) {
            _sealed.delete(k);
        }
    }
}

function sealPayload(epoch, mem, data, { chatId = '', kind = 'mystery', charId = '' } = {}) {
    const now = Date.now();
    pruneSealed(now);
    const token = randToken('sl_');
    const useWeak = typeof WeakRef === 'function' && mem && typeof mem === 'object';
    _sealed.set(token, {
        epoch,
        chatId: String(chatId || ''),
        kind: String(kind || ''),
        charId: String(charId || ''),
        memRef: useWeak ? new WeakRef(mem) : null,
        memFallback: useWeak ? null : mem,
        data: cloneSanitized(data),
        at: now,
    });
    while (_sealed.size > MAX_SEALED) {
        const first = _sealed.keys().next().value;
        if (!first) break;
        _sealed.delete(first);
    }
    return token;
}

function unsealPayload(token, epoch, mem, { chatId = '', kind = '', charId = '', consume = false } = {}) {
    const now = Date.now();
    pruneSealed(now);
    if (!token || typeof token !== 'string') return null;
    const rec = _sealed.get(token);
    if (!rec) return null;
    if ((now - rec.at) > SEALED_TTL_MS) { _sealed.delete(token); return null; }
    const boundMem = rec.memRef ? rec.memRef.deref() : rec.memFallback;
    if (!boundMem || rec.epoch !== epoch || boundMem !== mem) return null;
    if (rec.chatId && String(chatId || '') !== rec.chatId) return null;
    if (rec.kind && kind && rec.kind !== kind) return null;
    if (rec.charId && charId && rec.charId !== charId) return null;
    if (consume) _sealed.delete(token);
    return cloneSanitized(rec.data);
}

/** Clear all sealed spoiler-safe proposal payloads (called on chat switch / backup recovery). */
export function clearSealedProposals() {
    const n = _sealed.size;
    _sealed.clear();
    return n;
}

/* ------------------------------------------------------------------ host & memory helpers */

const getMem = host => (typeof host?.mem === 'function' ? host.mem() : (host?.memory?.mem || host?.state?.memory?.mem || null));
const getMemoryStore = host => host?.memory || host?.state?.memory || null;
const getSettings = host => (typeof host?.S === 'function' ? host.S() : (host?.settings || {}));
const getCtx = host => (typeof host?.ctx === 'function' ? (host.ctx() || {}) : (host?.ctx || {}));
const nameOf = (host, m, id) => {
    if (typeof host?.nameOf === 'function') return host.nameOf(id);
    const c = m && m.cast && hasOwn(m.cast, id) ? m.cast[id] : null;
    return (c && (c.name || c.id)) || id;
};
const resolveCastId = (host, m, raw, { allowNew = false } = {}) => {
    const s = String(raw || '').trim();
    if (!isSafeKey(s)) return '';
    if (m && m.cast && hasOwn(m.cast, s)) return s;
    const M = getMemoryStore(host);
    if (M && typeof M.resolveId === 'function') {
        const r = M.resolveId(s);
        if (r && isSafeKey(r) && m && m.cast && hasOwn(m.cast, r)) return r;
    }
    const sl = slug(s);
    if (sl && isSafeKey(sl) && m && m.cast && hasOwn(m.cast, sl)) return sl;
    if (m && m.cast) {
        const low = s.toLowerCase();
        for (const [key, c] of Object.entries(m.cast)) {
            if (!c || !isSafeKey(key)) continue;
            const cid = isSafeKey(c.id) && hasOwn(m.cast, c.id) ? c.id : key;
            if (!isSafeKey(cid)) continue;
            if (String(c.name || '').toLowerCase() === low || String(c.handle || '').toLowerCase() === low) return cid;
            if (Array.isArray(c.aliases) && c.aliases.some(a => String(a || '').trim().toLowerCase() === low)) return cid;
        }
    }
    return allowNew && sl && isSafeKey(sl) ? sl : '';
};

function ensureCharUid(m, c, prevUid = '') {
    if (!m || !c) return;
    const used = AM.usedCharUids(m, c);
    if (prevUid && AM.isCharUid(prevUid)) c.uid = prevUid;
    else if (!AM.isCharUid(c.uid) || used.has(c.uid)) c.uid = AM.freshCharUid(used);
}

function setRelWithDefaultNum(c, tid, relVal) {
    const val = str(relVal, 80).toLowerCase();
    if (!c || !isSafeKey(tid) || tid === c.id || !val) return false;
    c.rel = isPlain(c.rel) ? c.rel : {};
    const hadRel = hasOwn(c.rel, tid) && !!c.rel[tid];
    c.rel[tid] = val;
    if (REL_NO_NUMBER_SET.has(val) && !hadRel && !(isPlain(c.num) && hasOwn(c.num, tid))) {
        c.num = isPlain(c.num) ? c.num : {};
        c.num[tid] = false;
    }
    return true;
}

function hasAnySecretName(cast, selfChar, text) {
    const raw = String(text == null ? '' : text);
    if (!raw.trim()) return false;
    const pool = [];
    if (selfChar && typeof selfChar === 'object') pool.push(selfChar);
    if (cast && typeof cast === 'object') {
        for (const ch of Object.values(cast)) {
            if (ch && typeof ch === 'object' && ch !== selfChar) pool.push(ch);
        }
    }
    if (!pool.length) return false;
    const variants = scanVariants(raw);
    for (const ch of pool) {
        const sec = NAMES.secretOf(ch);
        if (!sec) continue;
        for (const sample of variants) {
            if (NAMES.isSecretName(ch, sample) || NAMES.containsSecretName(ch, sample)) return true;
            const folded = foldText(sample);
            for (const nm of sec.names) {
                const fn = foldText(nm).trim();
                if (fn && EPI.wordMatch(folded, fn)) return true;
            }
        }
    }
    return false;
}

async function runUndoList(undos, alive, { reverse = true } = {}) {
    const list = reverse ? undos.slice().reverse() : undos;
    for (const fn of list) {
        if (typeof fn !== 'function') continue;
        if (alive && !alive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
        const r = await fn();
        if (alive && !alive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
        if (isPlain(r) && r.ok === false) return r;
    }
    return { ok: true };
}

function finish(host, { save = true, rebuild = false, inject = false, popout = false, decorate = false, badge = false, syncUi = false, theme = false } = {}) {
    if (theme && host?.state) host.state.themeRev = (Number(host.state.themeRev) || 0) + 1;
    if (save) {
        if (typeof host.saveMemory === 'function') host.saveMemory();
        else if (getMemoryStore(host)?.save) getMemoryStore(host).save();
    }
    if (rebuild && typeof host.rebuildEngine === 'function') host.rebuildEngine();
    if (inject && typeof host.updateInjection === 'function') host.updateInjection();
    if (popout && typeof host.refreshPopout === 'function') host.refreshPopout();
    if (decorate && typeof host.decorateAll === 'function') host.decorateAll();
    if (badge && typeof host.updateBadge === 'function') host.updateBadge();
    if (syncUi && typeof host.syncSettingsUi === 'function') { try { host.syncSettingsUi(); } catch (e) { /* ignore */ } }
}

function toast(host, level, msg, title = 'Phone Sim', opts = {}) {
    const t = host?.toastr || (typeof globalThis !== 'undefined' ? globalThis.toastr : null);
    if (!t || typeof t[level] !== 'function') return null;
    return t[level](msg, title, Object.assign({ escapeHtml: true }, opts));
}
function clearToast(host, handle) {
    if (!handle) return;
    const t = host?.toastr || (typeof globalThis !== 'undefined' ? globalThis.toastr : null);
    if (t && typeof t.clear === 'function') t.clear(handle);
}

function snapshotMemKeys(m, keys) {
    const snap = [];
    for (const k of keys) {
        if (BAD_KEYS.has(k)) continue;
        const had = hasOwn(m, k);
        snap.push([k, had, had ? cloneOrNull(m[k]) : undefined]);
    }
    return () => {
        for (const [k, had, val] of snap) {
            if (had) m[k] = cloneOrNull(val);
            else delete m[k];
        }
    };
}

function isWalletCapEnabled(host) {
    if (!host || typeof host !== 'object') return false;
    const m = typeof host.mem === 'function' ? host.mem() : null;
    const s = typeof host.rawSettings === 'function' ? host.rawSettings() : (typeof host.S === 'function' ? host.S() : null);
    if (m && isPlain(m.phoneOptInApps)) {
        for (const [k, p] of Object.entries(m.phoneOptInApps)) {
            const kt = typeof k === 'string' ? k.trim() : '';
            if (!kt || !isSafeKey(k) || !isSafeKey(kt) || hasOwn(Object.prototype, kt)) continue;
            if (isPlain(p) && p.wallet === true) return true;
        }
    }
    if (m && isPlain(m.optInApps) && typeof m.optInApps.wallet === 'boolean') return m.optInApps.wallet;
    const info = cardThemeInfoWith(host);
    const ck = info && info.available !== false && typeof info.key === 'string' ? info.key.trim() : '';
    if (ck && isSafeKey(ck) && !hasOwn(Object.prototype, ck) && s && isPlain(s.cardOptInApps) && hasOwn(s.cardOptInApps, ck) && isPlain(s.cardOptInApps[ck])) {
        return s.cardOptInApps[ck].wallet === true;
    }
    return false;
}
function activeCapabilities(host = null) {
    return AB.listCapabilities().filter(d => d && !d.placeholder && !(d.key === 'wallet' && d.defaultMode === 'off' && !isWalletCapEnabled(host)));
}
function capPolicy() {
    const offCaps = [];
    const allowCaps = [];
    for (const d of AB.listCapabilities()) {
        if (d.defaultMode === 'off' || d.placeholder) offCaps.push(d.key);
        else if (d.defaultMode === 'allow') allowCaps.push(d.key);
    }
    return { offCaps, allowCaps };
}
function filterValidCapabilities(list, host = null) {
    const allowed = new Set(activeCapabilities(host).map(d => d.key));
    return AP.normalizeCapabilities(list).filter(k => allowed.has(k));
}

function scanVariants(text) {
    const raw = String(text == null ? '' : text);
    if (!raw) return [];
    const decoded = raw.replace(/\\u003c/gi, '<').replace(/\\u003e/gi, '>');
    const untagged = flattenHiddenTags(decoded).replace(/[<>]/g, ' ');
    const flatAngles = decoded.replace(/[<>]/g, ' ');
    const stripped = stripHiddenTags(decoded).replace(/[<>]/g, ' ');
    const out = [];
    for (const v of [untagged, flatAngles, stripped]) {
        if (v && !out.includes(v)) out.push(v);
    }
    return out;
}

function safeDecodePath(raw) {
    let cur = String(raw == null ? '' : raw);
    for (let i = 0; i < 2; i++) {
        if (!cur.includes('%')) break;
        try {
            const next = decodeURIComponent(cur);
            if (next === cur) break;
            cur = next;
        } catch (e) { break; }
    }
    return cur;
}

function expandPathVariants(raw) {
    const s = String(raw == null ? '' : raw);
    if (!s) return [];
    const out = [s];
    const dec = safeDecodePath(s);
    if (dec !== s) out.push(dec);
    const spaced = dec.replace(/[_/\\+.:-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (spaced && !out.includes(spaced)) out.push(spaced);
    return out;
}

function detectLeaksFlat(text, cast, opts = { isPublic: true }) {
    if (!text || !cast) return [];
    const out = [];
    const seen = new Set();
    for (const sample of scanVariants(text)) {
        for (const l of EPI.detectSecretLeaks(sample, cast, opts)) {
            const k = `${l.kind}|${l.charId}|${String(l.match || '').toLowerCase()}`;
            if (!seen.has(k)) { seen.add(k); out.push(l); }
        }
    }
    return out;
}

function isHiddenMysteryChar(c) {
    return !!(c && kindOf(c) === 'mystery' && c.mystery && c.mystery.hideFromMe && !c.mystery.revealed);
}

function mysterySecretsOf(m, y, { host = null } = {}) {
    const phrases = new Set();
    const aboutTerms = new Set();
    if (!isPlain(y)) return { phrases: [], aboutTerms: [] };
    const cast = (m && isPlain(m.cast)) ? m.cast : {};
    const addPhrase = (raw, minFull = 3) => {
        const s = String(raw == null ? '' : raw);
        const full = collapseWs(s);
        if (full.length >= minFull) phrases.add(full);
        for (const seg of s.split(/[;\n]+/)) {
            const part = collapseWs(seg);
            if (part.length >= 4 && part.toLowerCase() !== full.toLowerCase()) phrases.add(part);
        }
    };
    const addTerm = raw => {
        const t = collapseWs(raw);
        if (t.length >= 2) aboutTerms.add(t);
    };
    const addCastRef = refId => {
        const rid = String(refId || '').trim();
        if (!rid) return false;
        addTerm(rid);
        const resolved = (isSafeKey(rid) && hasOwn(cast, rid)) ? rid : resolveCastId(host, m, rid);
        const ch = resolved && isSafeKey(resolved) && hasOwn(cast, resolved) ? cast[resolved] : null;
        if (!ch) return false;
        addTerm(resolved);
        addTerm(ch.id);
        addTerm(ch.name);
        addTerm(ch.handle);
        if (host) addTerm(nameOf(host, m, resolved));
        if (Array.isArray(ch.aliases)) for (const a of ch.aliases) addTerm(a);
        const sec = NAMES.secretOf(ch);
        if (sec) for (const nm of sec.names) addTerm(nm);
        return true;
    };
    for (const raw of [y.truth, y.motive, y.endgame, y.knows, y.nextHint]) addPhrase(raw, 3);
    if (Array.isArray(y.clues)) {
        for (const cl of y.clues) addPhrase(cl && typeof cl === 'object' ? (cl.text || cl.note || '') : cl, 4);
    } else if (y.clues) {
        addPhrase(y.clues, 3);
    }
    for (const lg of Array.isArray(y.log) ? y.log : []) {
        addPhrase(lg && typeof lg === 'object' ? (lg.note || lg.text || lg.clue || lg.hint || lg.summary || '') : lg, 4);
    }
    if (!y.revealed) {
        if (y.linkedTo) addCastRef(y.linkedTo);
        if (y.leaning) {
            const matchedCast = addCastRef(y.leaning);
            if (!matchedCast) addPhrase(y.leaning, 4);
        }
        for (const cd of Array.isArray(y.candidates) ? y.candidates : []) {
            if (typeof cd === 'string') { addCastRef(cd); continue; }
            if (!cd || typeof cd !== 'object') continue;
            if (cd.why) addPhrase(cd.why, 4);
            if (cd.id) addCastRef(cd.id);
            if (cd.name) addTerm(cd.name);
        }
    }
    return { phrases: [...phrases], aboutTerms: [...aboutTerms] };
}

function matchPhraseInFolded(foldedSample, phrase) {
    const fp = collapseWs(foldText(phrase));
    if (!fp) return false;
    if (fp.length <= 6 && !/\s/.test(fp)) return EPI.wordMatch(foldedSample, fp);
    return foldedSample.includes(fp);
}

function matchMysteryTerms(text, { phrases = [], aboutTerms = [] }, { checkAbout = true, checkSlug = false } = {}) {
    const variants = scanVariants(text);
    const phraseHits = [];
    const termHits = [];
    const foldedVariants = variants.map(v => collapseWs(foldText(v))).filter(Boolean);
    for (const p of phrases) {
        if (foldedVariants.some(fv => matchPhraseInFolded(fv, p))) phraseHits.push(p);
    }
    if (checkAbout) {
        for (const t of aboutTerms) {
            const ft = collapseWs(foldText(t));
            if (ft && foldedVariants.some(fv => EPI.wordMatch(fv, ft))) termHits.push(t);
        }
    }
    if (checkSlug) {
        const sText = slug(text);
        if (sText) {
            for (const p of phrases) {
                const sp = slug(p);
                if (sp.length >= 3 && sText.includes(sp) && !phraseHits.includes(p)) phraseHits.push(p);
            }
            if (checkAbout) {
                for (const t of aboutTerms) {
                    const st = slug(t);
                    if (((st.length >= 3 && sText.includes(st)) || (st.length === 2 && sText === st)) && !termHits.includes(t)) termHits.push(t);
                }
            }
        }
    }
    return { phraseHits, termHits };
}

function hasHiddenMysteryLeak(m, text, { aboutIds = null, host = null, includeLinkedAll = false, checkSlug = false } = {}) {
    if (!m || !isPlain(m.cast) || !text) return false;
    const aboutSet = new Set((Array.isArray(aboutIds) ? aboutIds : (aboutIds ? [aboutIds] : [])).map(x => String(x || '').trim()).filter(Boolean));
    for (const [key, c] of Object.entries(m.cast)) {
        if (!isHiddenMysteryChar(c)) continue;
        const terms = mysterySecretsOf(m, c.mystery, { host });
        const checkAbout = includeLinkedAll || aboutSet.has(key) || (c.id && aboutSet.has(c.id));
        const hit = matchMysteryTerms(text, terms, { checkAbout, checkSlug });
        if (hit.phraseHits.length || hit.termHits.length) return true;
    }
    return detectLeaksFlat(text, m.cast, { isPublic: true }).some(l => {
        const ch = hasOwn(m.cast, l.charId) ? m.cast[l.charId] : null;
        return !!(ch && ch.mystery && ch.mystery.hideFromMe);
    });
}

function checkTextSpoiler(host, m, text, { aboutIds = null } = {}) {
    if (!text || !m) return false;
    if (hasHiddenMysteryLeak(m, text, { aboutIds, host })) return true;
    if (typeof host?.hasPublicSpoiler === 'function') {
        for (const sample of scanVariants(text)) {
            if (host.hasPublicSpoiler(m, sample)) return true;
        }
    }
    return detectLeaksFlat(text, m.cast || {}, { isPublic: true }).length > 0;
}

/* ------------------------------------------------------------------ card / group theme helpers */

export function sanitizeSkin(raw) {
    const out = {};
    if (!isPlain(raw)) return out;
    if (hasOwn(raw, 'label') && raw.label != null) {
        const lbl = sliceGraphemes(stripHiddenTags(String(raw.label)).replace(/[\x00-\x1f\x7f]+/g, ' ').trim(), APP_LABEL_MAX).trim();
        if (lbl) out.label = lbl;
    }
    if (hasOwn(raw, 'icon') && raw.icon != null) {
        const ico = sliceGraphemes(stripHiddenTags(String(raw.icon)).trim(), 1);
        if (ico) out.icon = ico;
    }
    if (hasOwn(raw, 'color') && typeof raw.color === 'string') {
        const col = hexColor(raw.color) || WDES.safeDesignColor(raw.color, '');
        if (col) out.color = col;
    }
    return out;
}

function sanitizeThemeSkinEntry(raw) {
    if (!isPlain(raw)) return {};
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
        if (!isSafeKey(k) || SKIN_KEYS.includes(k)) continue;
        if (v !== undefined) out[k] = cloneSanitized(v);
    }
    Object.assign(out, sanitizeSkin(raw));
    return out;
}

function sanitizeSkinMap(map) {
    const out = {};
    if (!isPlain(map)) return out;
    for (const [k, v] of Object.entries(map)) {
        if (!isSafeKey(k) || !isPlain(v)) continue;
        const sk = sanitizeThemeSkinEntry(v);
        if (Object.keys(sk).length) out[k] = sk;
    }
    return out;
}

const isSupportedThemeSchema = data => !hasOwn(data, 'schema') || data.schema === THEME_SCHEMA;

const THEME_NESTED_KEYS = ['palette', 'fonts', 'variants'];
const THEME_NULLABLE_KEYS = new Set([
    'pack', 'surfaceMode', 'palette', 'fonts', 'radius', 'iconShape', 'bezel', 'bubbleStyle',
    'emojiBank', 'carrier', 'signalLabel', 'tld', 'currency', 'dateFormat', 'timeFormat',
    'weekdays', 'months', 'era', 'variants', 'terms', 'appSkins', 'customCss',
]);

/** Return active card/group theme document only when `state.cardThemeMeta.file` matches the active card/group target. */
export function activeCardThemeWith(host) {
    const st = host?.state;
    if (!st || !isPlain(st.cardTheme)) return null;
    const info = cardThemeInfoWith(host);
    if (!info.available || !isPlain(st.cardThemeMeta) || st.cardThemeMeta.file !== info.file) return null;
    return st.cardTheme;
}

/** Return active card/group `appSkins` only when `state.cardThemeMeta.file` matches the active card/group target. */
export function activeCardThemeSkinsWith(host) {
    const ct = activeCardThemeWith(host);
    return (ct && isPlain(ct.appSkins)) ? ct.appSkins : null;
}

/** Describe the active character card or group theme file target (never mutates card PNGs). */
export function cardThemeInfoWith(host) {
    const c = getCtx(host);
    const st = host?.state || {};
    const groupId = c.groupId != null ? String(c.groupId).trim() : '';
    const ch = (!groupId && Array.isArray(c.characters) && c.characterId != null) ? c.characters[c.characterId] : null;
    const avatar = (ch && typeof ch.avatar === 'string') ? ch.avatar.trim() : '';
    const meta = isPlain(st.cardThemeMeta) ? st.cardThemeMeta : {};
    const cur = isPlain(st.cardTheme) ? st.cardTheme : null;
    const countSkins = file => (cur && meta.file === file && isPlain(cur.appSkins)) ? Object.keys(cur.appSkins).length : 0;
    if (groupId) {
        const file = groupThemeFile(groupId);
        const grp = Array.isArray(c.groups) ? c.groups.find(g => g && String(g.id) === groupId) : null;
        const matched = meta.file === file;
        return {
            available: true, kind: 'group', key: groupId, groupId, avatar: '', file,
            label: String((grp && grp.name) || groupId),
            loaded: !!(matched && meta.loaded), hasTheme: !!(matched && meta.found && cur),
            error: matched ? String(meta.error || '') : '', corrupt: !!(matched && meta.corrupt),
            unsupportedSchema: !!(matched && meta.unsupportedSchema),
            appSkinCount: countSkins(file),
        };
    }
    if (avatar) {
        const file = cardThemeFile(avatar);
        const matched = meta.file === file;
        return {
            available: true, kind: 'card', key: avatar, groupId: '', avatar, file,
            label: String((ch && ch.name) || avatar),
            loaded: !!(matched && meta.loaded), hasTheme: !!(matched && meta.found && cur),
            error: matched ? String(meta.error || '') : '', corrupt: !!(matched && meta.corrupt),
            unsupportedSchema: !!(matched && meta.unsupportedSchema),
            appSkinCount: countSkins(file),
        };
    }
    return {
        available: false, kind: '', key: '', groupId: '', avatar: '', file: '', label: '',
        loaded: false, hasTheme: false, error: '', corrupt: false, unsupportedSchema: false, appSkinCount: 0,
    };
}

async function readThemeDetailed(host, info) {
    if (typeof host?.readThemeDetailed === 'function') return host.readThemeDetailed(info);
    if (info.kind === 'group' && typeof host?.readGroupTheme === 'function' && host.readGroupTheme !== readGroupTheme) {
        try {
            const d = await host.readGroupTheme(info.groupId);
            if (isPlain(d)) return { ok: true, status: 200, data: d, corrupt: false, error: '' };
            if (d != null && d !== false) return { ok: false, status: 200, data: null, corrupt: true, error: 'Invalid theme JSON.' };
            return { ok: false, status: 0, data: null, corrupt: false, error: 'Custom group theme reader returned no data; provide readThemeDetailed to distinguish 404 from read errors.' };
        } catch (e) { return { ok: false, status: 0, data: null, corrupt: false, error: String(e?.message || e) }; }
    }
    if (info.kind === 'card' && typeof host?.readCardTheme === 'function' && host.readCardTheme !== readCardTheme) {
        try {
            const d = await host.readCardTheme(info.avatar);
            if (isPlain(d)) return { ok: true, status: 200, data: d, corrupt: false, error: '' };
            if (d != null && d !== false) return { ok: false, status: 200, data: null, corrupt: true, error: 'Invalid theme JSON.' };
            return { ok: false, status: 0, data: null, corrupt: false, error: 'Custom card theme reader returned no data; provide readThemeDetailed to distinguish 404 from read errors.' };
        } catch (e) { return { ok: false, status: 0, data: null, corrupt: false, error: String(e?.message || e) }; }
    }
    return readJsonDetailed(info.file);
}

function withThemeStatus(out, src) {
    const st = src && src.status;
    if (typeof st === 'number' && Number.isFinite(st)) out.status = st;
    return out;
}

/** Read the active card/group theme file (fail-soft on 404; records errors so saves never clobber corrupt or newer-schema files). */
export async function readActiveCardThemeWith(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const snap = hostSnapshot(host);
    const info = cardThemeInfoWith(host);
    const st = host?.state || null;
    if (!info.available) {
        if (st) { st.cardTheme = null; st.cardThemeMeta = null; }
        return { ok: true, found: false, data: null, info };
    }
    const res = await readThemeDetailed(host, info);
    if (!snap.alive() || cardThemeInfoWith(host).file !== info.file || (o.epoch != null && o.epoch !== (st ? st.chatEpoch : snap.epoch))) {
        return { ok: false, aborted: true, found: false, data: null, info };
    }
    if (res && res.status === 404) {
        if (st) {
            st.cardTheme = null;
            st.cardThemeMeta = { file: info.file, kind: info.kind, key: info.key, loaded: true, found: false, error: '', corrupt: false, unsupportedSchema: false };
        }
        return withThemeStatus({ ok: true, found: false, data: null, info: cardThemeInfoWith(host) }, res);
    }
    if (!res || !res.ok || !isPlain(res.data)) {
        const corrupt = !!(res && (res.corrupt || (res.ok && !isPlain(res.data))));
        const error = (res && res.error) || (corrupt ? 'Invalid theme JSON.' : 'Could not read theme file.');
        if (st) {
            st.cardTheme = null;
            st.cardThemeMeta = { file: info.file, kind: info.kind, key: info.key, loaded: false, found: false, error, corrupt, unsupportedSchema: false };
        }
        if (!o.silent) console.warn('[Phone Sim] card theme read failed:', info.file, error);
        return withThemeStatus({ ok: false, found: false, data: null, corrupt, needsForce: false, error, info: cardThemeInfoWith(host) }, res);
    }
    const data = sanitizeJsonObject(cloneSanitized(res.data));
    if (!isSupportedThemeSchema(data) && !o.force) {
        const error = `Unsupported theme schema "${String(data.schema)}".`;
        if (st) {
            st.cardTheme = null;
            st.cardThemeMeta = { file: info.file, kind: info.kind, key: info.key, loaded: false, found: false, error, corrupt: false, unsupportedSchema: true };
        }
        if (!o.silent) console.warn('[Phone Sim] card theme schema refused:', info.file, error);
        return withThemeStatus({ ok: false, found: false, data: null, corrupt: false, unsupportedSchema: true, needsForce: true, error, info: cardThemeInfoWith(host) }, res);
    }
    if (hasOwn(data, 'appSkins')) data.appSkins = sanitizeSkinMap(data.appSkins);
    if (st) {
        st.cardTheme = data;
        st.cardThemeMeta = { file: info.file, kind: info.kind, key: info.key, loaded: true, found: true, error: '', corrupt: false, unsupportedSchema: false };
    }
    if (o.refresh) finish(host, { save: false, rebuild: true, popout: true, decorate: true, theme: true });
    return withThemeStatus({ ok: true, found: true, data: cloneSanitized(data), info: cardThemeInfoWith(host) }, res);
}

function themeWriterFor(host, info) {
    return info.kind === 'group'
        ? (host?.writeGroupTheme || writeGroupTheme)
        : (host?.writeCardTheme || writeCardTheme);
}

function hasCustomThemeWriter(host, info) {
    return info.kind === 'group'
        ? (typeof host?.writeGroupTheme === 'function' && host.writeGroupTheme !== writeGroupTheme)
        : (typeof host?.writeCardTheme === 'function' && host.writeCardTheme !== writeCardTheme);
}

async function writeThemeDocSafe(host, info, doc) {
    const writer = themeWriterFor(host, info);
    try {
        const written = await writer(info.kind === 'group' ? info.groupId : info.avatar, doc);
        if (written === false || (isPlain(written) && written.ok === false)) {
            return withThemeStatus({ ok: false, needsForce: false, error: (written && written.error) || `Could not save ${info.file}.` }, written);
        }
        return withThemeStatus({ ok: true, written }, written);
    } catch (e) {
        const msg = String(e?.message || e);
        const out = withThemeStatus({ ok: false, needsForce: false, error: `Could not save ${info.file}: ${msg}` }, e);
        if (out.status === undefined) {
            const sm = /^Could not save [^:]+:\s*(\d{3})\b/.exec(msg);
            if (sm) out.status = Number(sm[1]);
        }
        return out;
    }
}

async function removeThemeFileLocked(host, info, { requireSameTarget = null } = {}) {
    if (requireSameTarget && !requireSameTarget()) return { ok: false, aborted: true, error: 'Chat or card changed.', info };
    let del;
    if (typeof host?.deleteThemeFile === 'function') {
        try { del = await host.deleteThemeFile(info.file, info); }
        catch (e) { del = { ok: false, status: 0, unsupported: false, error: String(e?.message || e) }; }
    } else if (hasCustomThemeWriter(host, info)) {
        del = { ok: false, status: 0, unsupported: true, error: 'Custom writer has no deleteThemeFile.' };
    } else {
        del = await deleteThemeFile(info.file);
    }
    if (requireSameTarget && !requireSameTarget()) return { ok: false, aborted: true, error: 'Chat or card changed.', info };
    if (del && del.ok) {
        return { ok: true, deleted: true, data: null };
    }
    if (del && del.unsupported) {
        if (del.status === 404 && !hasCustomThemeWriter(host, info)) {
            const probe = await readThemeDetailed(host, info);
            if (requireSameTarget && !requireSameTarget()) return { ok: false, aborted: true, error: 'Chat or card changed.', info };
            if (probe && probe.status === 404) return { ok: true, deleted: true, data: null };
        }
        const emptyDoc = { schema: THEME_SCHEMA, appSkins: {} };
        const wr = await writeThemeDocSafe(host, info, emptyDoc);
        if (requireSameTarget && !requireSameTarget()) return { ok: false, aborted: true, error: 'Chat or card changed.', info };
        if (!wr.ok) return withThemeStatus({ ok: false, needsForce: false, error: wr.error, info }, wr);
        const savedData = (wr.written && isPlain(wr.written.data)) ? cloneSanitized(wr.written.data) : emptyDoc;
        return { ok: true, deleted: false, data: savedData };
    }
    return withThemeStatus({ ok: false, needsForce: false, error: `Could not delete ${info.file}: ${(del && del.error) || 'unknown error'}`, info }, del);
}

/** Delete (or clear if delete endpoint is unsupported) the active card/group theme file, guarded by `expectedFile`. */
export async function deleteActiveCardThemeWith(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const snap = hostSnapshot(host);
    const info = cardThemeInfoWith(host);
    if (!info.available) {
        return { ok: false, error: 'No active character card or group chat.', info };
    }
    if (o.expectedFile && info.file !== o.expectedFile) {
        return { ok: false, aborted: true, error: 'Active card or group changed; refusing to modify a different theme file.', info };
    }
    const sameTarget = () => snap.alive() && cardThemeInfoWith(host).file === info.file;
    // Use a separate queue namespace from vault.writeJson/deleteThemeFile to avoid self-deadlock.
    return enqueueFileOp(`theme-rmw:${info.file}`, async () => {
        if (!sameTarget()) return { ok: false, aborted: true, error: 'Chat or card changed.', info };
        if (!o.force) {
            const curRes = await readThemeDetailed(host, info);
            if (!sameTarget()) return { ok: false, aborted: true, error: 'Chat or card changed.', info };
            if (curRes && curRes.status === 404) {
                if (host?.state && cardThemeInfoWith(host).file === info.file) {
                    host.state.cardTheme = null;
                    host.state.cardThemeMeta = { file: info.file, kind: info.kind, key: info.key, loaded: true, found: false, error: '', corrupt: false, unsupportedSchema: false };
                }
                if (o.refresh !== false) finish(host, { save: false, rebuild: true, popout: true, decorate: true, theme: true });
                return withThemeStatus({ ok: true, deleted: true, file: info.file, data: null, info: cardThemeInfoWith(host) }, curRes);
            }
            if (!curRes || !curRes.ok || !isPlain(curRes.data)) {
                const corrupt = !!(curRes && (curRes.corrupt || (curRes.ok && !isPlain(curRes.data))));
                const msg = (curRes && curRes.error) || 'Existing theme file could not be read; refusing to delete.';
                return withThemeStatus({ ok: false, error: `Refused to delete ${info.file}: ${msg}`, corrupt, needsForce: corrupt, info }, curRes);
            }
            const parsed = sanitizeJsonObject(cloneSanitized(curRes.data));
            if (!isSupportedThemeSchema(parsed)) {
                return withThemeStatus({
                    ok: false,
                    unsupportedSchema: true,
                    needsForce: true,
                    error: `Refused to delete ${info.file}: unsupported theme schema "${String(parsed.schema)}".`,
                    info,
                }, curRes);
            }
        }
        const res = await removeThemeFileLocked(host, info, { requireSameTarget: sameTarget });
        if (!res.ok) return res;
        if (host?.state && cardThemeInfoWith(host).file === info.file) {
            if (res.deleted) {
                host.state.cardTheme = null;
                host.state.cardThemeMeta = { file: info.file, kind: info.kind, key: info.key, loaded: true, found: false, error: '', corrupt: false, unsupportedSchema: false };
            } else {
                host.state.cardTheme = res.data;
                host.state.cardThemeMeta = { file: info.file, kind: info.kind, key: info.key, loaded: true, found: true, error: '', corrupt: false, unsupportedSchema: false };
            }
        }
        if (o.refresh !== false) finish(host, { save: false, rebuild: true, popout: true, decorate: true, theme: true });
        return { ok: true, deleted: !!res.deleted, file: info.file, data: res.data ? cloneSanitized(res.data) : null, info: cardThemeInfoWith(host) };
    });
}

async function rollbackSavedThemeTarget(host, savedInfo, hadPrev, prev) {
    if (!savedInfo || !savedInfo.available || !savedInfo.file) return;
    await enqueueFileOp(`theme-rmw:${savedInfo.file}`, async () => {
        if (hadPrev && isPlain(prev)) {
            const doc = Object.assign({ schema: THEME_SCHEMA }, cloneSanitized(prev));
            if (hasOwn(doc, 'appSkins')) doc.appSkins = sanitizeSkinMap(doc.appSkins);
            const wr = await writeThemeDocSafe(host, savedInfo, doc);
            if (wr.ok && host?.state && cardThemeInfoWith(host).file === savedInfo.file) {
                host.state.cardTheme = (wr.written && isPlain(wr.written.data)) ? cloneSanitized(wr.written.data) : doc;
                host.state.cardThemeMeta = { file: savedInfo.file, kind: savedInfo.kind, key: savedInfo.key, loaded: true, found: true, error: '', corrupt: false, unsupportedSchema: false };
            }
        } else {
            const res = await removeThemeFileLocked(host, savedInfo);
            if (res.ok && host?.state && cardThemeInfoWith(host).file === savedInfo.file) {
                host.state.cardTheme = res.deleted ? null : res.data;
                host.state.cardThemeMeta = { file: savedInfo.file, kind: savedInfo.kind, key: savedInfo.key, loaded: true, found: !res.deleted, error: '', corrupt: false, unsupportedSchema: false };
            }
        }
    });
}

/** Save or merge a patch into the active card/group theme file via 4C `writeCardTheme`/`writeGroupTheme`. */
export async function saveActiveCardThemeWith(host, patch, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const snap = hostSnapshot(host);
    const info = cardThemeInfoWith(host);
    if (!info.available) {
        return { ok: false, error: 'No active character card or group chat to save a theme to.', info };
    }
    if (o.expectedFile && info.file !== o.expectedFile) {
        return { ok: false, aborted: true, error: 'Active card or group changed; refusing to overwrite a different theme file.', info };
    }
    if (!isPlain(patch)) {
        return { ok: false, error: 'Theme patch must be a plain object.', info };
    }
    const sameTarget = () => snap.alive() && cardThemeInfoWith(host).file === info.file;
    // Use a separate queue namespace from vault.writeJson so read-modify-write serializes without deadlocking.
    return enqueueFileOp(`theme-rmw:${info.file}`, async () => {
        if (!sameTarget()) return { ok: false, aborted: true, error: 'Chat or card changed.', info };
        let existing = null;
        let hadPrevious = false;
        if (!o.replace || !o.force) {
            const curRes = await readThemeDetailed(host, info);
            if (!sameTarget()) return { ok: false, aborted: true, error: 'Chat or card changed.', info };
            if (curRes && curRes.status === 404) {
                existing = null;
            } else if (!curRes || !curRes.ok || !isPlain(curRes.data)) {
                if (!o.force) {
                    const corrupt = !!(curRes && (curRes.corrupt || (curRes.ok && !isPlain(curRes.data))));
                    const msg = (curRes && curRes.error) || 'Existing theme file could not be read; refusing to overwrite.';
                    return withThemeStatus({ ok: false, error: `Refused to overwrite ${info.file}: ${msg}`, corrupt, needsForce: corrupt, info }, curRes);
                }
            } else {
                const parsed = sanitizeJsonObject(cloneSanitized(curRes.data));
                if (!isSupportedThemeSchema(parsed) && !o.force) {
                    return withThemeStatus({
                        ok: false,
                        unsupportedSchema: true,
                        needsForce: true,
                        error: `Refused to overwrite ${info.file}: unsupported theme schema "${String(parsed.schema)}".`,
                        info,
                    }, curRes);
                }
                existing = parsed;
                hadPrevious = true;
            }
        } else if (host?.state && isPlain(host.state.cardTheme) && isPlain(host.state.cardThemeMeta) && host.state.cardThemeMeta.file === info.file) {
            existing = cloneSanitized(host.state.cardTheme);
            hadPrevious = true;
        }

        const cleanPatch = cloneSanitized(patch);
        let next;
        if (o.replace) {
            next = Object.assign({ schema: THEME_SCHEMA }, cleanPatch);
            if (hasOwn(next, 'appSkins')) {
                if (next.appSkins === null) delete next.appSkins;
                else next.appSkins = sanitizeSkinMap(next.appSkins);
            }
        } else {
            next = Object.assign({}, existing || {}, cleanPatch, {
                schema: THEME_SCHEMA,
                updatedAt: Date.now(),
            });
            for (const k of THEME_NULLABLE_KEYS) {
                if (hasOwn(cleanPatch, k) && cleanPatch[k] === null) delete next[k];
            }
            for (const k of THEME_NESTED_KEYS) {
                if (!hasOwn(cleanPatch, k) || !isPlain(cleanPatch[k])) continue;
                const merged = Object.assign({}, (existing && isPlain(existing[k])) ? existing[k] : {});
                for (const [sk, sv] of Object.entries(cleanPatch[k])) {
                    if (!isSafeKey(sk)) continue;
                    if (sv === null) delete merged[sk];
                    else if (sv !== undefined) merged[sk] = sv;
                }
                if (Object.keys(merged).length) next[k] = merged; else delete next[k];
            }
            if (hasOwn(cleanPatch, 'terms') && isPlain(cleanPatch.terms)) {
                const merged = {};
                for (const [ak, av] of Object.entries((existing && isPlain(existing.terms)) ? existing.terms : {})) {
                    if (isSafeKey(ak) && isPlain(av)) merged[ak] = Object.assign({}, av);
                }
                for (const [ak, av] of Object.entries(cleanPatch.terms)) {
                    if (!isSafeKey(ak)) continue;
                    if (av === null) { delete merged[ak]; continue; }
                    if (!isPlain(av)) continue;
                    const cur = Object.assign({}, (hasOwn(merged, ak) && isPlain(merged[ak])) ? merged[ak] : {});
                    for (const [tk, tv] of Object.entries(av)) {
                        if (!isSafeKey(tk)) continue;
                        if (tv === null) delete cur[tk];
                        else if (tv !== undefined) cur[tk] = tv;
                    }
                    if (Object.keys(cur).length) merged[ak] = cur; else delete merged[ak];
                }
                if (Object.keys(merged).length) next.terms = merged; else delete next.terms;
            }
            if (hasOwn(cleanPatch, 'appSkins')) {
                if (cleanPatch.appSkins === null) {
                    delete next.appSkins;
                } else if (isPlain(cleanPatch.appSkins)) {
                    const baseSkins = (existing && isPlain(existing.appSkins)) ? sanitizeSkinMap(existing.appSkins) : {};
                    const merged = Object.assign({}, baseSkins);
                    for (const [appId, v] of Object.entries(cleanPatch.appSkins)) {
                        if (!isSafeKey(appId)) continue;
                        if (v === null) { delete merged[appId]; continue; }
                        if (!isPlain(v)) continue;
                        const cur = Object.assign({}, (hasOwn(merged, appId) && isPlain(merged[appId])) ? merged[appId] : {});
                        const sk = sanitizeThemeSkinEntry(v);
                        Object.assign(cur, sk);
                        for (const [fk, fv] of Object.entries(v)) {
                            if (isSafeKey(fk) && fv === null) delete cur[fk];
                        }
                        if (Object.keys(cur).length) merged[appId] = cur; else delete merged[appId];
                    }
                    if (Object.keys(merged).length) next.appSkins = merged; else delete next.appSkins;
                } else if (existing && isPlain(existing.appSkins)) {
                    next.appSkins = sanitizeSkinMap(existing.appSkins);
                } else {
                    delete next.appSkins;
                }
            }
        }

        const wr = await writeThemeDocSafe(host, info, next);
        if (!sameTarget()) return { ok: false, aborted: true, error: 'Chat or card changed.', info };
        if (!wr.ok) return withThemeStatus({ ok: false, needsForce: false, error: wr.error, info }, wr);
        const written = wr.written;
        const savedData = (written && isPlain(written.data)) ? cloneSanitized(written.data) : next;
        if (host?.state) {
            const supported = isSupportedThemeSchema(savedData);
            host.state.cardTheme = supported ? savedData : null;
            host.state.cardThemeMeta = { file: info.file, kind: info.kind, key: info.key, loaded: true, found: true, error: supported ? '' : `Unsupported theme schema "${String(savedData.schema)}".`, corrupt: false, unsupportedSchema: !supported };
        }
        if (o.refresh !== false) finish(host, { save: false, rebuild: true, popout: true, decorate: true, theme: true });
        return {
            ok: true,
            file: (written && written.file) || info.file,
            data: cloneSanitized(savedData),
            previous: existing,
            hadPrevious,
            info: cardThemeInfoWith(host),
        };
    });
}

/* ------------------------------------------------------------------ non-blocking Story Setup status & opener */

let _storySetupOpener = null;

export function registerStorySetupOpener(fn) {
    if (fn === null || fn === undefined) { _storySetupOpener = null; return null; }
    if (typeof fn !== 'function') throw new Error('Story setup opener must be a function or null.');
    _storySetupOpener = fn;
    return _storySetupOpener;
}

export function getStorySetupOpener() {
    return _storySetupOpener;
}

const hasStoryDate = m => {
    const d = (m && m.clock && m.clock.date) || '';
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && !!WX.parseIso(d);
};

/** True when a chat should show the non-blocking Story Setup prompt (no modal, no AI call). */
export function shouldPromptStorySetup(m, s, st = null) {
    if (!m || !s || s.enabled === false) return false;
    if (st && st.setupSessionDismissed) return false;
    if (m.setupDismissed || m.setupCompleted) return false;
    if (m.startSet || m.startAsked || (m.clock && m.clock.startSet) || hasStoryDate(m)) return false;
    if (!s.weather || s.weather.askStart === false) return false;
    return true;
}

export function setupStatusWith(host) {
    const m = getMem(host);
    const s = getSettings(host);
    const st = host?.state || {};
    const pending = shouldPromptStorySetup(m, s, st);
    const castCount = m && isPlain(m.cast) ? Object.values(m.cast).filter(c => c && !c.pending).length : 0;
    const wsSecs = m && m.worldSheet && isPlain(m.worldSheet.sections) ? m.worldSheet.sections : {};
    const hasWorldSheet = Object.values(wsSecs).some(sec => sec && String(sec.text || '').trim());
    const stepsDone = m && isPlain(m.setupSteps) ? cloneSanitized(m.setupSteps) : {};
    return {
        hasChat: !!m,
        enabled: !(s && s.enabled === false),
        pending,
        statePending: !!st.setupPending,
        dismissed: !!(m && m.setupDismissed),
        sessionDismissed: !!st.setupSessionDismissed,
        completed: !!(m && m.setupCompleted),
        completedAt: (m && m.setupCompletedAt) || null,
        startSet: !!(m && (m.startSet || (m.clock && m.clock.startSet) || hasStoryDate(m))),
        startAsked: !!(m && m.startAsked),
        date: (m && m.clock && m.clock.date) || '',
        hasWorldSheet,
        hasWorldDesign: !!(m && isPlain(m.worldDesign)),
        castCount,
        networkCount: m && Array.isArray(m.networks) ? m.networks.length : 0,
        groupCount: m && Array.isArray(m.groups) ? m.groups.length : 0,
        steps: SETUP_STEPS.slice(),
        stepsDone,
        cardTheme: cardThemeInfoWith(host),
    };
}

export function dismissStorySetupWith(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const m = getMem(host);
    const st = host?.state || null;
    const permanent = o.permanent !== false;
    if (st) {
        st.setupPending = false;
        st.setupSessionDismissed = true;
    }
    if (m && permanent) {
        m.setupDismissed = true;
        m.setupDismissedAt = Date.now();
        m.startAsked = true;
        finish(host, { save: true, badge: true });
    } else if (m) {
        finish(host, { save: false, badge: true });
    }
    return setupStatusWith(host);
}

export function completeStorySetupWith(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const m = getMem(host);
    const st = host?.state || null;
    if (st) {
        st.setupPending = false;
        st.setupSessionDismissed = false;
    }
    if (m) {
        m.setupCompleted = true;
        m.setupCompletedAt = Date.now();
        m.setupDismissed = false;
        m.startAsked = true;
        if (Array.isArray(o.steps)) {
            m.setupSteps = isPlain(m.setupSteps) ? m.setupSteps : {};
            for (const step of o.steps) {
                const k = normalizeSetupStep(step);
                if (k) m.setupSteps[k] = Date.now();
            }
        }
        finish(host, { save: true, badge: true });
    }
    return setupStatusWith(host);
}

export async function openStorySetupWith(host, api, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    if (typeof _storySetupOpener === 'function') {
        return await _storySetupOpener(api, o);
    }
    try {
        const mod = typeof host?.loadSetupUi === 'function'
            ? await host.loadSetupUi()
            : await import('./ui-setup.js');
        if (mod && typeof mod.openStorySetup === 'function') {
            return await mod.openStorySetup(api, o);
        }
        return { ok: false, error: 'Story Setup UI module does not export openStorySetup.' };
    } catch (err) {
        return { ok: false, error: String((err && err.message) || err) };
    }
}

export function normalizeSetupStep(step) {
    if (typeof step === 'number' && Number.isInteger(step) && step >= 1 && step <= SETUP_STEPS.length) {
        return SETUP_STEPS[step - 1];
    }
    const raw = String(step || '').trim().toLowerCase().replace(/^setup:/, '');
    if (/^[1-5]$/.test(raw)) return SETUP_STEPS[Number(raw) - 1];
    return SETUP_STEPS.includes(raw) ? raw : '';
}

/* ------------------------------------------------------------------ profile fill & field normalization */

export const PROFILE_FILL_EXTRA_SYSTEM = `
Additional optional fields (only include if requested in FIELDS TO FILL):
- "role": "short occupation/role label, e.g. barista, detective, city transit"
- "places": "comma-separated places they frequent, e.g. the café on 5th, harbour gym"
- "area": "city, district, or neighbourhood they live in or are based in"
- "work": "name of their secure work/school/guild portal (short string, e.g. Aegis Intranet)"
- "entity": { "type": "${ENTITY_TYPES.map(x => x[0]).join('|')}", "reach": "audience", "style": "voice", "topics": "what it covers" } (mainly for entities)
- "secret": { "names": ["hidden real name(s) only if explicitly supported by sources"], "knownBy": ["cast ids who know"], "knowersMayUse": false, "revealed": false } (ONLY when they genuinely have a secret real name; otherwise omit or use names: [])
- "memories": { "on": true|false, "tokens": 100-3000 } (whether to record per-character scene memories; 400 is typical)
- "offLifeOff": true|false (true = exclude from off-screen life; false = include)
Never reveal hidden real names or secrets in any field except "secret" and "secrets".`;

const NARRATIVE_FILL_EXTRA_SYSTEM = `

Narrative Voice & POV fields (ONLY fill the ones listed in FIELDS TO FILL; skip for entities; concise, concrete, non-spoiler, single-paragraph strings):
- "texting": Txt Voice (max ${NH.TXT_VOICE_CAP} chars) — ${NH.TXT_VOICE_SPEC.desc}
${NH.NARRATIVE_FIELDS.map(f => `- "${f.key}": ${f.label} (max ${f.cap} chars) — ${f.desc}`).join('\n')}
${NH.NARRATIVE_VOICE_CONTRAST_GUIDE}
Keep every character's voice distinct from OTHER CAST VOICES when provided. Avoid vague filler adjectives; give observable, playable habits, rhythm, and concrete framing.`;

const isNarrativeFieldPinned = (c, key) => {
    if (!c || !isPlain(c.userSet)) return false;
    if (key === 'texting') return !!(hasOwn(c.userSet, 'texting') && c.userSet.texting);
    const pk = `narrative:${key}`;
    return !!((hasOwn(c.userSet, pk) && c.userSet[pk]) || (hasOwn(c.userSet, key) && c.userSet[key]));
};

const isBunnyEnabled = s => {
    const bm = s && s.integrations && s.integrations.bunnymo;
    return !bm || (bm.enabled !== false && bm.useInPrompts !== false);
};

const isTagsExplicit = o => !!(o && o.sources != null && normalizeSourceSelection(o.sources, []).has('tags'));
const isHideFromMeChar = c => !!(c && typeof c === 'object' && (c.hideFromMe === true || (c.mystery && c.mystery.hideFromMe === true)));
const isHiddenForNarrTexting = c => isHideFromMeChar(c) || !!(c && kindOf(c) === 'mystery' && !(c.mystery && c.mystery.revealed === true));

function makeDualScrub(host) {
    return (txt, s) => {
        const s1 = s || getSettings(host);
        let out = scrubProseCredentials(txt, s1);
        if (host && typeof host.rawSettings === 'function') {
            try {
                const raw = host.rawSettings();
                if (raw && raw !== s1) out = scrubProseCredentials(out, raw);
            } catch (e) { /* ignore */ }
        }
        return out;
    };
}

function safeWarnName(c, id, m, s, scrub = null) {
    if (!c || typeof c !== 'object') return id || 'profile';
    if (isHideFromMeChar(c)) return '[hidden profile]';
    for (const cand of [c.name, c.handle, id, c.id]) {
        if (typeof cand !== 'string' || !cand.trim()) continue;
        const r = NH.sanitizeNarrativeText(cand, { m, settings: s, cap: 50, isPublic: true, scrub });
        if (!r.blocked && r.text) return r.text;
    }
    return 'profile';
}

function buildNarrativeDistinctnessCue(m, excludeIds, s, scrub = null) {
    if (!m || !isPlain(m.cast)) return '';
    const ex = new Set(Array.isArray(excludeIds) ? excludeIds : [excludeIds]);
    const rows = [];
    const cleanCue = (raw, cap) => {
        const r = NH.sanitizeNarrativeText(raw, { m, settings: s, cap, isPublic: true, scrub });
        if (r.blocked || !r.text) return '';
        const mk = maskSensitiveText(r.text, m, s, { allowSecrets: false, allowHiddenMystery: false });
        if (mk.redacted || !mk.text.trim() || containsArcPremise(m, mk.text)) return '';
        return mk.text.trim();
    };
    for (const [cid, ch] of Object.entries(m.cast)) {
        if (rows.length >= 5) break;
        if (!isSafeKey(cid) || ex.has(cid) || !NH.isNarrativeEligible(ch, { id: cid, allowDisabled: true })) continue;
        const n = isPlain(ch.narrative) ? ch.narrative : null;
        if (!n) continue;
        const bits = [];
        if (typeof n.voice === 'string' && n.voice.trim()) {
            const v = cleanCue(n.voice, 120);
            if (v) bits.push(`voice: ${v}`);
        }
        if (typeof n.proseStyle === 'string' && n.proseStyle.trim()) {
            const p = cleanCue(n.proseStyle, 120);
            if (p) bits.push(`prose: ${p}`);
        }
        if (!bits.length) continue;
        const nm = cleanCue(ch.name || '', 50) || cleanCue(ch.handle || '', 50) || cleanCue(cid, 50);
        if (!nm) continue;
        rows.push(`- ${nm}: ${bits.join(' | ')}`);
    }
    return rows.length ? `OTHER CAST VOICES (keep distinct — do not echo these):\n${rows.join('\n')}\n` : '';
}

const narrativeOmitWarning = (key, reason, who = '') => {
    const lbl = FILL_FIELD_MAP.get(key) || key;
    const why = reason === 'arc-premise' ? 'matched a hidden plot-arc premise' : (reason === 'secret-leak' ? 'matched an unrevealed secret' : 'invalid value');
    return `${who ? who + ': ' : ''}Omitted "${lbl}" (${why}).`;
};

const ALLOWED_PROFILE_KEYS = new Set([
    ...ALL_FILL_FIELDS.map(f => f[0]),
    'secretBrief', 'hasPhone',
]);

export function readProfileField(c, key) {
    if (!c || !isSafeKey(key)) return null;
    if (key === 'bubbles') return bubblesOf(c);
    if (NARRATIVE_KEY_SET.has(key)) return (isPlain(c.narrative) && typeof c.narrative[key] === 'string') ? c.narrative[key] : '';
    if (key === 'outer' || key === 'inner' || key === 'secrets' || key === 'secretBrief') return (c.persona && c.persona[key]) || '';
    if (key === 'beliefs') return Array.isArray(c.beliefs) ? c.beliefs.map(b => isPlain(b) ? { text: String(b.text || ''), about: String(b.about || ''), wrong: !!b.wrong } : { text: String(b || ''), about: '', wrong: false }) : [];
    if (key === 'entity') return isPlain(c.entity) ? Object.assign({ type: '', reach: '', style: '', topics: '' }, cloneSanitized(c.entity)) : null;
    if (key === 'secret') return isPlain(c.secret) ? { names: listStr(c.secret.names, 12, 80), knownBy: listStr(c.secret.knownBy, 30, 64), knowersMayUse: !!c.secret.knowersMayUse, revealed: !!c.secret.revealed } : null;
    if (key === 'memories') return isPlain(c.memories) ? { on: !!c.memories.on, tokens: clamp(c.memories.tokens, 100, 3000, 400) } : { on: false, tokens: 400 };
    if (key === 'offLifeOff') return !!c.offLifeOff;
    if (key === 'places') return Array.isArray(c.places) ? c.places.join(', ') : String(c.places || '');
    if (key === 'role' || key === 'area' || key === 'work') return String(c[key] || '');
    if (key === 'activity') return isPlain(c.activity) ? Object.assign(defaultActivity(), cloneSanitized(c.activity)) : null;
    if (key === 'outreach') return isPlain(c.outreach) ? Object.assign(defaultOutreach(), cloneSanitized(c.outreach)) : null;
    if (key === 'networks') return isPlain(c.networks) ? Object.entries(c.networks).filter(([k, v]) => isSafeKey(k) && v).map(([id, r]) => ({ id, role: (r && r.role) || '' })) : [];
    return hasOwn(c, key) ? cloneOrNull(c[key]) : null;
}

function normalizeEntity(v, base = null) {
    const src = isPlain(v) ? v : (typeof v === 'string' ? { type: v } : {});
    const prev = isPlain(base) ? base : {};
    const rawType = str(hasOwn(src, 'type') ? src.type : prev.type, 32).toLowerCase();
    return {
        type: ENTITY_TYPE_SET.has(rawType) ? rawType : (rawType === '' ? '' : (ENTITY_TYPE_SET.has(prev.type) ? prev.type : 'other')),
        reach: str(hasOwn(src, 'reach') ? src.reach : prev.reach, 200),
        style: str(hasOwn(src, 'style') ? src.style : prev.style, 240),
        topics: str(hasOwn(src, 'topics') ? src.topics : prev.topics, 240),
    };
}

function normalizeSecretField(v, { M = null, m = null, selfId = '' } = {}) {
    const src = isPlain(v) ? v : (Array.isArray(v) || typeof v === 'string' ? { names: v } : {});
    const names = listStr(src.names, 12, 80);
    const rawKb = Array.isArray(src.knownBy) ? src.knownBy : (typeof src.knownBy === 'string' ? src.knownBy.split(/[,;\n]+/) : []);
    const knownBy = [];
    const seen = new Set();
    for (const raw of rawKb) {
        const s = String(raw || '').trim();
        if (!s || BAD_KEYS.has(s)) continue;
        const tid = (M && typeof M.resolveId === 'function' ? M.resolveId(s) : '') || (m && m.cast && hasOwn(m.cast, s) ? s : '');
        const id = tid || (!m ? slug(s) : '');
        if (!id || id === selfId || BAD_KEYS.has(id) || seen.has(id)) continue;
        seen.add(id);
        knownBy.push(id);
    }
    return { names, knownBy, knowersMayUse: !!src.knowersMayUse, revealed: !!src.revealed };
}

function normalizeMemoriesField(v, base = null) {
    const prev = isPlain(base) ? base : { on: false, tokens: 400 };
    if (typeof v === 'boolean') return { on: v, tokens: clamp(prev.tokens, 100, 3000, 400) };
    const src = isPlain(v) ? v : {};
    return {
        on: hasOwn(src, 'on') ? !!src.on : !!prev.on,
        tokens: clamp(hasOwn(src, 'tokens') ? src.tokens : prev.tokens, 100, 3000, 400),
    };
}

function normalizeActivityField(v, base = null) {
    const prev = Object.assign(defaultActivity(), isPlain(base) ? base : {});
    const src = isPlain(v) ? v : {};
    return {
        groups: clamp(hasOwn(src, 'groups') ? src.groups : prev.groups, 0, 100, 50),
        social: clamp(hasOwn(src, 'social') ? src.social : prev.social, 0, 100, 50),
        reacts: clamp(hasOwn(src, 'reacts') ? src.reacts : prev.reacts, 0, 100, 50),
    };
}

function normalizeOutreachField(v, base = null, { defaultEnabled = null } = {}) {
    const prev = Object.assign(defaultOutreach(), isPlain(base) ? cloneSanitized(base) : {});
    const src = isPlain(v) ? cloneSanitized(v) : {};
    const channels = Array.isArray(src.channels)
        ? [...new Set(src.channels.map(x => String(x || '').trim().toLowerCase()).filter(x => CHANNEL_SET.has(x)))]
        : prev.channels;
    const out = Object.assign({}, prev, {
        enabled: defaultEnabled !== null ? !!defaultEnabled : (hasOwn(src, 'enabled') ? normalizeBool(src.enabled) : !!prev.enabled),
        schedule: (src.schedule === 'every' || src.schedule === 'chance') ? src.schedule : prev.schedule,
        chance: clamp(hasOwn(src, 'chance') ? src.chance : prev.chance, 0, 100, prev.chance),
        every: clamp(hasOwn(src, 'every') ? src.every : prev.every, 1, 200, prev.every),
        cooldownTurns: clamp(hasOwn(src, 'cooldownTurns') ? src.cooldownTurns : prev.cooldownTurns, 0, 100, prev.cooldownTurns),
        perDay: clamp(hasOwn(src, 'perDay') ? src.perDay : prev.perDay, 0, 20, prev.perDay),
        quietFrom: /^\d{1,2}:\d{2}$/.test(String(src.quietFrom || '')) ? String(src.quietFrom) : prev.quietFrom,
        quietTo: /^\d{1,2}:\d{2}$/.test(String(src.quietTo || '')) ? String(src.quietTo) : prev.quietTo,
        channels: channels.length ? channels : ['text'],
        target: TARGET_MODE_SET.has(src.target) ? src.target : prev.target,
        nets: Array.isArray(src.nets) ? listStr(src.nets, 20, 60) : prev.nets,
        picked: Array.isArray(src.picked) ? listStr(src.picked, 30, 60) : prev.picked,
        prompt: hasOwn(src, 'prompt') ? str(src.prompt, 600) : prev.prompt,
        requireKeywords: hasOwn(src, 'requireKeywords') ? str(src.requireKeywords, 240) : prev.requireKeywords,
        requireFlag: hasOwn(src, 'requireFlag') ? str(src.requireFlag, 80) : prev.requireFlag,
        requireQuest: hasOwn(src, 'requireQuest') ? str(src.requireQuest, 80) : prev.requireQuest,
        requireEvent: hasOwn(src, 'requireEvent') ? str(src.requireEvent, 80) : prev.requireEvent,
        mode: ['', 'surprise', 'approve'].includes(src.mode) ? src.mode : prev.mode,
        images: hasOwn(src, 'images') ? normalizeBool(src.images) : normalizeBool(prev.images),
        tokens: clamp(hasOwn(src, 'tokens') ? src.tokens : prev.tokens, 0, 6000, prev.tokens),
        app: hasOwn(src, 'app') ? str(src.app, 60) : prev.app,
        state: (base && isPlain(base.state)) ? Object.assign(defaultOutreach().state, cloneSanitized(base.state)) : defaultOutreach().state,
    });
    return out;
}

function normalizeBeliefsList(v) {
    const raw = Array.isArray(v) ? v : String(v == null ? '' : v).split('\n');
    const out = [];
    const seen = new Set();
    for (const x of raw) {
        let text = '';
        let about = '';
        let wrong = false;
        if (isPlain(x)) {
            text = str(x.text, 200);
            about = isSafeKey(String(x.about || '').trim()) ? String(x.about || '').trim() : '';
            wrong = !!x.wrong;
        } else {
            const s = String(x || '').trim();
            wrong = /^\(mistaken\)\s*/i.test(s);
            text = str(s.replace(/^\(mistaken\)\s*/i, ''), 200);
        }
        if (!text || seen.has(text.toLowerCase())) continue;
        seen.add(text.toLowerCase());
        out.push({ text, about, wrong });
        if (out.length >= 20) break;
    }
    return out;
}

function normalizeWorkValue(v) {
    if (isPlain(v)) return str(v.portal || v.name || v.company || v.title || '', 120);
    return str(v, 120);
}

function normalizeBool(v) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') return /^(true|yes|y|1|on)$/i.test(v.trim());
    return !!v;
}

/** Apply validated profile field values (all 36 `ALL_FILL_FIELDS` + `secretBrief`) to `c` in place. */
export function applyProfileFields(M, c, vals, opts = {}) {
    if (!c || !isPlain(vals)) return 0;
    const o = isPlain(opts) ? opts : {};
    const m = M && M.mem ? M.mem : null;
    const clean = cloneSanitized(vals);
    const hasNarrInBatch = !!o.narrativeMode || Object.keys(clean).some(k => NARRATIVE_KEY_SET.has(k));
    const warnings = Array.isArray(o.warnings) ? o.warnings : null;
    const scrub = typeof o.scrub === 'function'
        ? o.scrub
        : (o.rawSettings ? (txt, s) => scrubProseCredentials(scrubProseCredentials(txt, s), o.rawSettings) : null);
    const orderRank = k => (k === 'secret' ? 0 : k === 'kind' ? 1 : k === 'rel' ? 2 : 3);
    const entries = Object.entries(clean).sort(([a], [b]) => orderRank(a) - orderRank(b));
    let applied = 0;
    for (const [k, v] of entries) {
        if (v == null || !isSafeKey(k) || !ALLOWED_PROFILE_KEYS.has(k)) continue;
        if (k === 'networks') {
            const list = Array.isArray(v) ? v : (isPlain(v) ? Object.entries(v).map(([nid, r]) => Object.assign({ id: nid }, isPlain(r) ? r : {})) : []);
            let joined = false;
            for (const n of list) {
                const spec = typeof n === 'string' ? { id: n } : (isPlain(n) ? n : null);
                if (!spec || (!spec.id && !spec.name)) continue;
                const nid = slug(spec.id || spec.name);
                if (!nid || !isSafeKey(nid)) continue;
                const exNet = m && Array.isArray(m.networks) ? m.networks.find(x => x && x.id === nid) : null;
                const netSpec = { id: nid };
                const nm = str(spec.name, 80);
                if (nm && (!exNet || !exNet.name || nm !== nid)) netSpec.name = nm;
                if (NETWORK_TYPE_SET.has(spec.type) && (!exNet || !exNet.type || spec.type !== 'other')) netSpec.type = spec.type;
                const ab = str(spec.about, 240);
                if (ab) netSpec.about = ab;
                const col = hexColor(spec.color);
                if (col) netSpec.color = col;
                const role = str(spec.role, 80);
                const net = M && typeof M.setNetwork === 'function' ? M.setNetwork(netSpec) : null;
                if (net && isSafeKey(net.id) && typeof M.join === 'function') {
                    M.join(c.id, net.id, role ? role : undefined);
                    joined = true;
                } else if (!M || typeof M.setNetwork !== 'function') {
                    c.networks = isPlain(c.networks) ? c.networks : {};
                    const prevEntry = hasOwn(c.networks, nid) && isPlain(c.networks[nid]) ? c.networks[nid] : {};
                    c.networks[nid] = role ? Object.assign({}, prevEntry, { role }) : Object.assign({}, prevEntry);
                    joined = true;
                }
            }
            if (joined) applied++;
            continue;
        }
        if (k === 'rel' || k === 'nick' || k === 'num') {
            if (!isPlain(v)) continue;
            const out = {};
            for (const [oid, x] of Object.entries(v)) {
                if (!isSafeKey(oid)) continue;
                const tid = M && typeof M.resolveId === 'function' ? M.resolveId(oid) : (m && m.cast && hasOwn(m.cast, oid) ? oid : '');
                if (!tid || tid === c.id || !isSafeKey(tid)) continue;
                if (k === 'nick') {
                    const tc = m && m.cast && hasOwn(m.cast, tid) ? m.cast[tid] : null;
                    if (hasAnySecretName(m && m.cast, tc, x)) continue;
                    out[tid] = str(x, 80);
                } else if (k === 'num') {
                    out[tid] = normalizeBool(x);
                } else {
                    setRelWithDefaultNum(c, tid, x);
                }
            }
            if (k !== 'rel') c[k] = Object.assign({}, c[k] || {}, out);
            applied++; continue;
        }
        if (k === 'activity') { c.activity = normalizeActivityField(v, c.activity); applied++; continue; }
        if (k === 'outreach') { c.outreach = normalizeOutreachField(v, c.outreach); applied++; continue; }
        if (k === 'aliases') {
            const add = listStr(v, 30, 80).filter(a => !hasAnySecretName(m && m.cast, c, a));
            c.aliases = [...new Set([...(Array.isArray(c.aliases) ? c.aliases : []), ...add])];
            NAMES.scrubAliases(c);
            applied++; continue;
        }
        if (k === 'kind') {
            if (['character', 'npc', 'entity', 'mystery'].includes(v)) {
                c.kind = v;
                if (v === 'entity' || v === 'mystery') c.hasPhone = false;
                if (v === 'entity') delete c.narrative;
                if (v === 'mystery') c.mystery = Object.assign(defaultMystery(), c.mystery || {});
                applied++;
            }
            continue;
        }
        if (k === 'bubbles') {
            const own = hexColor(v && v.own);
            const theirs = hexColor(v && v.theirs);
            if (own && theirs) { c.colors = paletteFrom(theirs, own); applied++; }
            continue;
        }
        if (k === 'outer' || k === 'inner' || k === 'secrets' || k === 'secretBrief') {
            c.persona = Object.assign({}, c.persona || {}, { [k]: str(v, 1500) });
            applied++; continue;
        }
        if (k === 'beliefs') {
            const have = new Set((Array.isArray(c.beliefs) ? c.beliefs : []).map(b => String((b && b.text) || '').toLowerCase()));
            for (const b of normalizeBeliefsList(v)) {
                if (!have.has(b.text.toLowerCase())) {
                    (c.beliefs = Array.isArray(c.beliefs) ? c.beliefs : []).push(b);
                    have.add(b.text.toLowerCase());
                }
            }
            applied++; continue;
        }
        if (k === 'role') { c.role = str(v, 120); applied++; continue; }
        if (k === 'places') { c.places = Array.isArray(v) ? listStr(v, 20, 80).join(', ') : str(v, 300); applied++; continue; }
        if (k === 'area') { c.area = str(v, 120); applied++; continue; }
        if (k === 'work') { c.work = normalizeWorkValue(v); applied++; continue; }
        if (k === 'entity') { c.entity = normalizeEntity(v, c.entity); applied++; continue; }
        if (k === 'secret') {
            const sc = normalizeSecretField(v, { M, m, selfId: c.id });
            if (!sc.names.length && !sc.knownBy.length) continue;
            c.secret = sc;
            NAMES.scrubAliases(c);
            applied++; continue;
        }
        if (k === 'memories') { c.memories = normalizeMemoriesField(v, c.memories); applied++; continue; }
        if (k === 'offLifeOff') { c.offLifeOff = normalizeBool(v); applied++; continue; }
        if (k === 'hasPhone') {
            c.hasPhone = (c.kind === 'entity' || c.kind === 'mystery') ? false : normalizeBool(v);
            applied++; continue;
        }
        if (k === 'emoji') { c.emoji = sliceGraphemes(String(v).trim(), 1); applied++; continue; }
        if (k === 'name' || k === 'handle') {
            const val = cleanOut(v, 80);
            if (!val || hasAnySecretName(m && m.cast, c, v) || hasAnySecretName(m && m.cast, c, val)) continue;
            c[k] = val; applied++; continue;
        }
        if (NARRATIVE_KEY_SET.has(k)) {
            if (NH.isNarrativeMasked(c, { id: c.id || '' })) continue;
            if (o.respectPins && isNarrativeFieldPinned(c, k)) continue;
            if (typeof v !== 'string') continue;
            const prev = (isPlain(c.narrative) && typeof c.narrative[k] === 'string') ? c.narrative[k] : '';
            if (!v.trim()) {
                if (prev && NH.setNarrativeField(c, k, '')) applied++;
                continue;
            }
            const chk = NH.sanitizeProposedNarrativeField(k, v, { m, settings: o.settings || null, scrub });
            if (!chk.ok) {
                if (warnings) warnings.push(narrativeOmitWarning(k, chk.reason, safeWarnName(c, c.id || '', m, o.settings || null, scrub)));
                continue;
            }
            if (!chk.text || chk.text === prev) continue;
            if (NH.setNarrativeField(c, k, chk.text)) applied++;
            continue;
        }
        if (k === 'texting' && (hasNarrInBatch || isHideFromMeChar(c))) {
            if (isHideFromMeChar(c) || (hasNarrInBatch && isHiddenForNarrTexting(c))) continue;
            if (o.respectPins && isNarrativeFieldPinned(c, 'texting')) continue;
            if (typeof v !== 'string') continue;
            const prev = typeof c.texting === 'string' ? c.texting : '';
            if (!v.trim()) {
                if (prev !== '') { c.texting = ''; applied++; }
                continue;
            }
            const chk = NH.sanitizeProposedNarrativeField('texting', v, { m, settings: o.settings || null, isTexting: true, scrub });
            if (!chk.ok) {
                if (warnings) warnings.push(narrativeOmitWarning('texting', chk.reason, safeWarnName(c, c.id || '', m, o.settings || null, scrub)));
                continue;
            }
            if (!chk.text || chk.text === prev) continue;
            c.texting = chk.text; applied++; continue;
        }
        if (k === 'bio' || k === 'texting' || k === 'look' || k === 'tags') { c[k] = str(v, 1200); applied++; continue; }
    }
    if (c.kind === 'entity' || c.kind === 'mystery') c.hasPhone = false;
    if (c.kind === 'entity') delete c.narrative;
    NAMES.scrubAliases(c);
    normalizeProfile(c);
    return applied;
}

const PROFILE_ITEM_TYPE = {
    name: 'text', handle: 'text', aliases: 'aliases', kind: 'select', bio: 'textarea',
    texting: 'textarea', look: 'textarea', emoji: 'text', rel: 'kv', num: 'kv', nick: 'kv',
    networks: 'networks', activity: 'activity', outreach: 'outreach', tags: 'text', bubbles: 'bubbles',
    outer: 'textarea', inner: 'textarea', secrets: 'textarea', beliefs: 'beliefs',
    role: 'text', places: 'text', area: 'text', work: 'work', entity: 'entity',
    secret: 'secret', memories: 'memories', offLifeOff: 'boolean',
    voice: 'textarea', demeanor: 'textarea', proseStyle: 'textarea', internalWorld: 'textarea',
    blindSpots: 'textarea', selfImage: 'textarea', lens: 'textarea', quirks: 'textarea',
};

function normalizeProposedProfileField(key, val, { M, m, c }) {
    if (key === 'emoji') return sliceGraphemes(String(val || '').trim(), 1);
    if (key === 'name' || key === 'handle') {
        const sVal = cleanOut(val, 80);
        return (!sVal || hasAnySecretName(m && m.cast, c, val) || hasAnySecretName(m && m.cast, c, sVal)) ? '' : sVal;
    }
    if (key === 'aliases') return listStr(val, 20, 80).filter(a => !hasAnySecretName(m && m.cast, c, a));
    if (key === 'role' || key === 'area') return str(val, 120);
    if (key === 'places') return Array.isArray(val) ? listStr(val, 20, 80).join(', ') : str(val, 300);
    if (key === 'work') return normalizeWorkValue(val);
    if (key === 'entity') return normalizeEntity(val, c && c.entity);
    if (key === 'secret') return normalizeSecretField(val, { M, m, selfId: c ? c.id : '' });
    if (key === 'memories') return normalizeMemoriesField(val, c && c.memories);
    if (key === 'offLifeOff') return normalizeBool(val);
    if (key === 'activity') return normalizeActivityField(val, c && c.activity);
    if (key === 'outreach') {
        const keepOn = !!(c && c.outreach && c.outreach.enabled);
        return normalizeOutreachField(val, c && c.outreach, { defaultEnabled: keepOn ? null : false });
    }
    if (key === 'beliefs') return normalizeBeliefsList(val);
    if (key === 'bubbles' && isPlain(val)) return { own: hexColor(val.own) || '#3b82f6', theirs: hexColor(val.theirs) || '#64748b', why: str(val.why, 120) };
    if (key === 'networks') {
        const arr = Array.isArray(val) ? val : (isPlain(val) ? Object.entries(val).map(([id, r]) => Object.assign({ id }, isPlain(r) ? r : {})) : []);
        return arr.map(n => {
            const o = typeof n === 'string' ? { id: n, name: n } : (isPlain(n) ? n : null);
            if (!o || (!o.id && !o.name)) return null;
            const nid = slug(o.id || o.name);
            if (!nid || !isSafeKey(nid)) return null;
            const exNet = m && Array.isArray(m.networks) ? m.networks.find(x => x && x.id === nid) : null;
            const exRole = (c && isPlain(c.networks) && hasOwn(c.networks, nid) && c.networks[nid]?.role) || '';
            const type = NETWORK_TYPE_SET.has(o.type) ? o.type : (exNet?.type || 'other');
            return { id: nid, name: str(o.name || exNet?.name || o.id, 80), type, role: str(o.role, 80) || exRole };
        }).filter(Boolean);
    }
    if ((key === 'rel' || key === 'nick' || key === 'num') && isPlain(val)) {
        const out = {};
        for (const [oid, x] of Object.entries(val)) {
            if (!isSafeKey(oid)) continue;
            const tid = (M && typeof M.resolveId === 'function' ? M.resolveId(oid) : '') || (m && m.cast && hasOwn(m.cast, oid) ? oid : '');
            if (!tid || (c && tid === c.id) || !isSafeKey(tid)) continue;
            if (key === 'nick') {
                const tc = m && m.cast && hasOwn(m.cast, tid) ? m.cast[tid] : null;
                if (hasAnySecretName(m && m.cast, tc, x)) continue;
            }
            out[tid] = key === 'num' ? normalizeBool(x) : (key === 'rel' ? str(x, 80).toLowerCase() : str(x, 80));
        }
        return out;
    }
    return cloneSanitized(val);
}

function profileFieldToItem(c, key, val, { M, m, s = null, scrub = null, guess = false, prefix = '', group = '', hasNarrative = false, warnings = null, omitted = null } = {}) {
    if (!c || !FILL_FIELD_MAP.has(key) || val == null) return null;
    const isHiddenMy = kindOf(c) === 'mystery' && c.mystery && c.mystery.hideFromMe && !c.mystery.revealed;
    if (isHiddenMy && (key === 'secret' || key === 'secrets')) return null;
    if (key === 'texting' && (isHideFromMeChar(c) || (hasNarrative && isHiddenForNarrTexting(c)))) return null;
    const isNarr = NARRATIVE_KEY_SET.has(key);
    if (isNarr && NH.isNarrativeMasked(c, { id: c.id || '' })) return null;
    let proposed;
    if (isNarr || (key === 'texting' && hasNarrative)) {
        const chk = NH.sanitizeProposedNarrativeField(key, val, { m, settings: s, isTexting: key === 'texting', scrub });
        if (!chk.ok) {
            if (chk.reason === 'secret-leak' || chk.reason === 'arc-premise') {
                if (Array.isArray(warnings)) warnings.push(narrativeOmitWarning(key, chk.reason, prefix ? safeWarnName(c, prefix || c.id, m, s, scrub) : ''));
                if (Array.isArray(omitted)) omitted.push({ charId: prefix || c.id, field: key, reason: chk.reason });
            }
            return null;
        }
        if (!chk.text) return null;
        proposed = chk.text;
    } else {
        proposed = normalizeProposedProfileField(key, val, { M, m, c });
    }
    if ((key === 'name' || key === 'handle') && !proposed) return null;
    if (key === 'secret' && isPlain(proposed) && !proposed.names.length && !proposed.knownBy.length) return null;
    const now = readProfileField(c, key);
    const options = key === 'kind' ? KINDS : (key === 'entity' ? ENTITY_TYPES.map(([k, l]) => [k, l]) : []);
    return normalizeProposalItem({
        id: prefix ? `${prefix}:${key}` : key,
        key,
        label: FILL_FIELD_MAP.get(key) || key,
        type: PROFILE_ITEM_TYPE[key] || 'text',
        group: group || (isNarr ? 'Narrative Voice & POV' : ['outer', 'inner', 'secrets', 'beliefs'].includes(key) ? 'Psychology' : ['activity', 'outreach', 'memories', 'offLifeOff'].includes(key) ? 'Autonomy' : ['rel', 'num', 'nick', 'networks'].includes(key) ? 'Connections' : 'Identity'),
        now,
        proposed,
        guess,
        options,
        meta: { charId: c.id, field: key, sensitive: key === 'secret' || key === 'secrets', valueType: key === 'num' ? 'boolean' : (key === 'rel' ? 'rel' : 'text') },
    });
}

/* ------------------------------------------------------------------ domain record normalizers */

function normalizeRuleInput(raw, m, base = null, { defaultEnabled = false } = {}) {
    const src = isPlain(raw) ? cloneSanitized(raw) : {};
    const seed = isPlain(base) ? cloneSanitized(base) : {};
    const r = newRule(Object.assign({}, seed, {
        name: str(src.name || seed.name || 'New rule', 80),
        enabled: defaultEnabled === false ? false : (hasOwn(src, 'enabled') ? !!src.enabled : (seed.enabled !== undefined ? !!seed.enabled : true)),
        mode: ['', 'surprise', 'approve'].includes(src.mode) ? src.mode : (seed.mode || ''),
        scope: Object.assign({}, seed.scope || {}, isPlain(src.scope) ? src.scope : {}),
        when: Object.assign({}, seed.when || {}, isPlain(src.when) ? src.when : {}),
        then: Object.assign({}, seed.then || {}, isPlain(src.then) ? src.then : {}),
        often: Object.assign({}, seed.often || {}, isPlain(src.often) ? src.often : {}),
    }));
    if (seed.id) r.id = seed.id;
    if (seed.created) r.created = seed.created;
    if (isPlain(seed.state)) r.state = Object.assign(r.state, seed.state);
    if (!SCOPE_SET.has(r.scope.kind)) r.scope.kind = 'chat';
    if (r.scope.kind === 'chat' || !r.scope.id) {
        r.scope.id = '';
    } else if (r.scope.kind === 'app') {
        const aid = AB.normalizeAppId(String(r.scope.id));
        r.scope.id = (aid && isSafeKey(aid)) ? aid : '';
    } else {
        const sid = r.scope.kind === 'profile'
            ? (resolveCastId(null, m, r.scope.id) || slug(r.scope.id))
            : slug(r.scope.id);
        r.scope.id = (sid && isSafeKey(sid)) ? sid : '';
    }
    const toIdList = v => {
        const rawList = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/[,;\n]+/) : []);
        return [...new Set(rawList.map(x => resolveCastId(null, m, x) || slug(x)).filter(isSafeKey))].slice(0, 20);
    };
    const safeNet = v => { const n = v ? slug(v) : ''; return (n && isSafeKey(n)) ? n : ''; };
    r.when.keywordMode = r.when.keywordMode === 'all' ? 'all' : 'any';
    r.when.presentMode = r.when.presentMode === 'all' ? 'all' : 'any';
    r.when.present = toIdList(r.when.present);
    r.when.network = safeNet(r.when.network);
    const rawDays = Array.isArray(r.when.weekdays) ? r.when.weekdays : (typeof r.when.weekdays === 'string' ? r.when.weekdays.split(/[,;\s]+/) : []);
    r.when.weekdays = [...new Set(rawDays.map(x => String(x || '').toLowerCase().slice(0, 3)).filter(x => RULE_WEEKDAYS.includes(x)))];
    r.when.chance = clamp(r.when.chance, 1, 100, 100);
    if (!RULE_ACTION_SET.has(r.then.action)) r.then.action = 'group';
    if (!['scope', 'scene', 'picked', 'owner'].includes(r.then.who)) r.then.who = 'scope';
    r.then.whoIds = toIdList(r.then.whoIds);
    r.then.sendTo = toIdList(r.then.sendTo);
    r.then.never = toIdList(r.then.never);
    r.then.sendToNet = safeNet(r.then.sendToNet);
    r.then.neverNet = safeNet(r.then.neverNet);
    r.then.unset = normalizeBool(r.then.unset);
    if (!PHOTO_WHERE_SET.has(r.then.where)) r.then.where = 'dm';
    if (!OFTEN_MODE_SET.has(r.often.mode)) r.often.mode = 'everyN';
    r.often.n = clamp(r.often.n, 1, 100, 4);
    const rawTrigs = hasOwn(src, 'triggers') ? src.triggers : (seed.triggers || []);
    r.triggers = AM.normalizeTriggers(rawTrigs);
    r.trigMatch = (src.trigMatch || seed.trigMatch) === 'any' ? 'any' : 'all';
    return r;
}

function normalizeEventInput(raw, m, s, { defaultEnabled = false } = {}) {
    const src = isPlain(raw) ? cloneSanitized(raw) : {};
    const evCfg = (s && s.events) || {};
    const outputs = (Array.isArray(src.outputs) ? src.outputs : []).map(x => String(x || '').trim()).filter(x => EVENT_OUTPUT_SET.has(x));
    const timing = isPlain(src.timing) ? src.timing : {};
    const cond = isPlain(src.conditions) ? src.conditions : {};
    const ev = newEvent({
        name: str(src.name || 'New event', 80),
        type: EVENT_TYPE_SET.has(src.type) ? src.type : 'world',
        enabled: defaultEnabled ? !!src.enabled : false,
        recurring: src.recurring !== undefined ? !!src.recurring : false,
        maxRuns: clamp(src.maxRuns, 0, 100, 0),
        mode: EVENT_MODE_SET.has(src.mode) ? src.mode : (evCfg.mode || 'approve'),
        prompt: str(src.prompt, 1000),
        reach: ['public', 'private', 'mixed'].includes(src.reach) ? src.reach : 'mixed',
        targets: (Array.isArray(src.targets) ? src.targets : []).map(x => String(x || '').trim()).filter(t => /^(net:|grp:)/.test(t) || (m && m.cast && hasOwn(m.cast, t))),
        outputs: outputs.length ? outputs : ['alert', 'news', 'group'],
        tokens: clamp(src.tokens, 300, 4000, Number(evCfg.tokens) || 1200),
        chance: clamp(src.chance, 1, 100, Number(evCfg.chance) || 25),
        cooldownTurns: clamp(src.cooldownTurns, 0, 100, 3),
        conditions: {
            keywords: str(cond.keywords ?? src.keywords, 240),
            keywordMode: cond.keywordMode === 'all' ? 'all' : 'any',
            location: str(cond.location, 120),
            weather: str(cond.weather, 120),
            requires: str(cond.requires, 120),
            sets: str(cond.sets, 120),
            match: cond.match === 'any' ? 'any' : 'all',
        },
        timing: {
            kind: TIMING_KIND_SET.has(timing.kind) ? timing.kind : 'none',
            from: /^\d{1,2}:\d{2}$/.test(String(timing.from || '')) ? String(timing.from) : '07:00',
            to: /^\d{1,2}:\d{2}$/.test(String(timing.to || '')) ? String(timing.to) : '09:00',
            when: str(timing.when, 40),
            everyN: clamp(timing.everyN, 1, 365, 2),
            everyUnit: EVERY_UNIT_SET.has(timing.everyUnit) ? timing.everyUnit : 'storyDays',
        },
    });
    ev.triggers = AM.normalizeTriggers(src.triggers);
    ev.trigMatch = src.trigMatch === 'any' ? 'any' : 'all';
    return ev;
}

function normalizeStageInput(raw, base = null) {
    const src = isPlain(raw) ? cloneSanitized(raw) : {};
    const prev = isPlain(base) ? cloneSanitized(base) : {};
    return ARCS.newStage(Object.assign({}, prev, {
        id: prev.id || src.id || undefined,
        name: cleanOut(src.name ?? prev.name ?? 'Stage', 80),
        brief: cleanOut(src.brief ?? prev.brief ?? '', 500),
        obviousness: OBVIOUS_SET.has(src.obviousness) ? src.obviousness : (prev.obviousness || 'faint'),
        every: clamp(src.every ?? prev.every, 1, 200, 8),
        advance: cleanOut(src.advance ?? prev.advance ?? '', 240),
        kind: BEAT_KIND_SET.has(src.kind) ? src.kind : (prev.kind || 'both'),
        phase: STAGE_PHASE_SET.has(src.phase) ? src.phase : (prev.phase || ''),
        advanceMode: ['manual', 'ask', 'auto'].includes(src.advanceMode) ? src.advanceMode : (prev.advanceMode || 'ask'),
        triggers: hasOwn(src, 'triggers') ? AM.normalizeTriggers(src.triggers) : (prev.triggers || []),
    }));
}

function normalizeArcInput(raw, { defaultEnabled = false } = {}) {
    const src = isPlain(raw) ? cloneSanitized(raw) : {};
    const seeds = (Array.isArray(src.seeds) ? src.seeds : []).map(x => String(x || '').trim()).filter(x => SEED_KIND_SET.has(x));
    const stages = (Array.isArray(src.stages) ? src.stages : []).slice(0, 8).map(st => normalizeStageInput(st));
    const enabled = defaultEnabled ? !!src.enabled : false;
    return ARCS.newArc({
        name: cleanOut(src.name || 'New plot arc', 80),
        enabled,
        status: enabled ? (['seeding', 'breadcrumbing', 'active'].includes(src.status) ? src.status : 'seeding') : 'dormant',
        premise: cleanOut(src.premise, 1200),
        lockLabel: cleanOut(src.lockLabel, 120),
        locked: src.locked !== false,
        revealBrief: cleanOut(src.revealBrief, 400),
        seeds: seeds.length ? seeds : ['ad', 'news', 'search', 'groupjoke', 'stranger'],
        pace: clamp(src.pace, 1, 100, 6),
        perDay: clamp(src.perDay, 0, 10, 1),
        stages: stages.length ? stages : undefined,
        stage: 0,
    });
}

function normalizeNpcInput(raw, { allowCharacter = false } = {}) {
    if (!isPlain(raw)) return null;
    const name = str(raw.name || raw.id, 80);
    const id = slug(raw.id || name);
    if (!id || !isSafeKey(id) || !name) return null;
    const validKinds = allowCharacter ? ['character', 'npc', 'entity'] : ['npc', 'entity'];
    const kind = validKinds.includes(raw.kind) ? raw.kind : (allowCharacter ? 'character' : 'npc');
    const out = {
        id,
        name,
        handle: str(raw.handle || name, 60),
        kind,
        hasPhone: kind === 'entity' ? false : (raw.hasPhone !== false),
        emoji: sliceGraphemes(String(raw.emoji || '').trim(), 1) || (kind === 'entity' ? '🏢' : '👤'),
        bio: str(raw.bio, 400),
        texting: str(raw.texting, 300),
        look: str(raw.look, 300),
        role: str(raw.role, 120),
        places: Array.isArray(raw.places) ? listStr(raw.places, 12, 80).join(', ') : str(raw.places, 240),
        area: str(raw.area, 120),
        work: normalizeWorkValue(raw.work),
        aliases: listStr(raw.aliases, 12, 60),
        networks: (Array.isArray(raw.networks) ? raw.networks : []).map(n => {
            const o = typeof n === 'string' ? { id: n, name: n } : (isPlain(n) ? n : null);
            if (!o || (!o.id && !o.name)) return null;
            return { id: slug(o.id || o.name), name: str(o.name || o.id, 80), type: NETWORK_TYPE_SET.has(o.type) ? o.type : 'other', role: str(o.role, 80) };
        }).filter(x => x && isSafeKey(x.id)),
        activity: isPlain(raw.activity) ? normalizeActivityField(raw.activity) : undefined,
        outreach: isPlain(raw.outreach) ? normalizeOutreachField(raw.outreach, null, { defaultEnabled: false }) : undefined,
    };
    if (kind === 'entity') {
        out.entity = normalizeEntity(raw.entity);
    } else if (isPlain(raw.entity)) {
        const ent = normalizeEntity(raw.entity);
        if (ent.type || ent.reach || ent.style || ent.topics) out.entity = ent;
    }
    if (isPlain(raw.rel)) {
        const rel = {};
        for (const [k, v] of Object.entries(raw.rel)) {
            const tid = slug(k);
            if (tid && isSafeKey(tid) && tid !== id && v) rel[tid] = str(v, 40).toLowerCase();
        }
        if (Object.keys(rel).length) out.rel = rel;
    }
    return out;
}

function normalizeNetworkInput(raw) {
    if (!isPlain(raw)) return null;
    const name = str(raw.name || raw.id, 80);
    const id = slug(raw.id || name);
    if (!id || !isSafeKey(id) || !name) return null;
    const members = [];
    const seen = new Set();
    for (const x of Array.isArray(raw.members) ? raw.members : []) {
        const mid = slug(typeof x === 'string' ? x : (isPlain(x) ? (x.id || x.name) : ''));
        if (!mid || !isSafeKey(mid) || seen.has(mid)) continue;
        seen.add(mid);
        members.push({ id: mid, role: isPlain(x) ? str(x.role, 80) : '' });
    }
    return {
        id,
        name,
        type: NETWORK_TYPE_SET.has(raw.type) ? raw.type : 'other',
        about: str(raw.about, 240),
        color: hexColor(raw.color) || '#8b5cf6',
        members,
        createGroup: raw.createGroup === true,
    };
}

function normalizeGroupInput(raw) {
    if (!isPlain(raw)) return null;
    const name = str(raw.name, 80);
    if (!name) return null;
    const members = [...new Set((Array.isArray(raw.members) ? raw.members : []).map(x => slug(typeof x === 'string' ? x : (x && (x.id || x.name)))).filter(isSafeKey))].slice(0, 30);
    const vibe = GROUP_VIBE_SET.has(raw.vibe) ? raw.vibe : 'friends';
    return {
        name,
        members,
        vibe,
        desc: str(raw.desc || raw.about, 300),
        rules: str(raw.rules, 240),
        icon: sliceGraphemes(String(raw.icon || '').trim(), 1) || '👥',
        network: raw.network ? slug(raw.network) : '',
    };
}

function normalizeFeedInput(key, raw, cur, { forceOff = false } = {}) {
    const src = isPlain(raw) ? raw : {};
    const c = isPlain(cur) ? cur : {};
    const rawMode = ['off', 'day', 'every'].includes(src.mode)
        ? src.mode
        : (src.enabled === false ? 'off' : (['off', 'day', 'every'].includes(src.suggestedMode) ? src.suggestedMode : (c.mode || 'off')));
    const suggestedMode = rawMode === 'off' ? (['day', 'every'].includes(src.suggestedMode) ? src.suggestedMode : 'every') : rawMode;
    const mode = forceOff ? 'off' : (src.enabled === false && !hasOwn(src, 'mode') ? 'off' : rawMode);
    const defTok = BUD.kindMeta(key === 'news' || key === 'forum' ? key : `feed:${key}`).defaultCap;
    return {
        key,
        mode,
        suggestedMode,
        enabled: !forceOff && mode !== 'off',
        every: clamp(src.every ?? c.every, 1, 200, 10),
        tokens: clamp(src.tokens ?? c.tokens, 200, 16000, defTok),
        focus: cleanOut(src.focus ?? src.topics ?? src.prompt ?? c.focus, 300),
    };
}

/* ------------------------------------------------------------------ shared domain appliers */

function buildStyleItems(s, j) {
    const cur = styleOf(s);
    const src = isPlain(j && j.style) ? j.style : (isPlain(j) ? j : {});
    const reasons = isPlain(src.reasons) ? src.reasons : (isPlain(j && j.reasons) ? j.reasons : {});
    const items = [];
    for (const [k, def] of Object.entries(STYLE_DIALS)) {
        const valid = new Set(def.options.map(o => o[0]));
        const val = valid.has(src[k]) ? src[k] : cur[k];
        items.push({
            id: `style.${k}`, key: `style.${k}`, label: def.label, type: 'select',
            group: 'Narrative style', now: cur[k], proposed: val, options: def.options,
            reason: str(reasons[k], 200),
        });
    }
    if (hasOwn(src, 'strictPov')) {
        items.push({
            id: 'style.strictPov', key: 'style.strictPov', label: 'Strict POV', type: 'boolean',
            group: 'Narrative style', now: !!cur.strictPov, proposed: !!src.strictPov,
            reason: str(reasons.strictPov, 200),
        });
    }
    return items;
}

function collectStyleSettingEntries(items) {
    const entries = [];
    for (const it of items) {
        if (!it.key.startsWith('style.')) continue;
        const k = it.key.slice(6);
        if (k === 'strictPov') entries.push(['style.strictPov', !!it.proposed]);
        else if (hasOwn(STYLE_DIALS, k) && STYLE_DIALS[k].options.some(o => o[0] === it.proposed)) {
            entries.push([`style.${k}`, it.proposed]);
        }
    }
    return entries;
}

function buildDesignItems(m, rawDesign) {
    const cur = m && isPlain(m.worldDesign) ? WDES.normalizeWorldDesign(m.worldDesign) : WDES.defaultWorldDesign();
    const next = WDES.normalizeWorldDesign(rawDesign, cur);
    const fontOpts = Object.keys(WDES.FONT_STACKS).map(k => [k, k]);
    const texOpts = Object.entries(WDES.TEXTURES).map(([k, v]) => [k, v.label]);
    const elevOpts = Object.keys(WDES.ELEVATIONS).map(k => [k, k]);
    return [
        { id: 'design.era', key: 'design.era', label: 'Era', type: 'text', group: 'World Design Brief', now: cur.era, proposed: next.era },
        { id: 'design.techLevel', key: 'design.techLevel', label: 'Tech level', type: 'text', group: 'World Design Brief', now: cur.techLevel, proposed: next.techLevel },
        { id: 'design.motif', key: 'design.motif', label: 'Visual motif', type: 'text', group: 'World Design Brief', now: cur.motif, proposed: next.motif },
        { id: 'design.surfaceMode', key: 'design.surfaceMode', label: 'Surface mode', type: 'select', group: 'World Design Brief', now: cur.surfaceMode, proposed: next.surfaceMode, options: WDES.SURFACE_MODES },
        { id: 'design.palette.bg', key: 'design.palette.bg', label: 'Background colour', type: 'color', group: 'World Design Brief', now: cur.palette.bg, proposed: next.palette.bg },
        { id: 'design.palette.surface', key: 'design.palette.surface', label: 'Surface colour', type: 'color', group: 'World Design Brief', now: cur.palette.surface, proposed: next.palette.surface },
        { id: 'design.palette.surface2', key: 'design.palette.surface2', label: 'Secondary surface colour', type: 'color', group: 'World Design Brief', now: cur.palette.surface2, proposed: next.palette.surface2 },
        { id: 'design.palette.ink', key: 'design.palette.ink', label: 'Text colour', type: 'color', group: 'World Design Brief', now: cur.palette.ink, proposed: next.palette.ink },
        { id: 'design.palette.muted', key: 'design.palette.muted', label: 'Muted text colour', type: 'color', group: 'World Design Brief', now: cur.palette.muted, proposed: next.palette.muted },
        { id: 'design.palette.accent', key: 'design.palette.accent', label: 'Accent colour', type: 'color', group: 'World Design Brief', now: cur.palette.accent, proposed: next.palette.accent },
        { id: 'design.palette.border', key: 'design.palette.border', label: 'Border colour', type: 'color', group: 'World Design Brief', now: cur.palette.border, proposed: next.palette.border },
        { id: 'design.palette.danger', key: 'design.palette.danger', label: 'Danger colour', type: 'color', group: 'World Design Brief', now: cur.palette.danger, proposed: next.palette.danger },
        { id: 'design.palette.ok', key: 'design.palette.ok', label: 'Success colour', type: 'color', group: 'World Design Brief', now: cur.palette.ok, proposed: next.palette.ok },
        { id: 'design.fonts.heading', key: 'design.fonts.heading', label: 'Heading font', type: 'select', group: 'World Design Brief', now: cur.fonts.heading, proposed: next.fonts.heading, options: fontOpts },
        { id: 'design.fonts.body', key: 'design.fonts.body', label: 'Body font', type: 'select', group: 'World Design Brief', now: cur.fonts.body, proposed: next.fonts.body, options: fontOpts },
        { id: 'design.fonts.mono', key: 'design.fonts.mono', label: 'Monospace font', type: 'select', group: 'World Design Brief', now: cur.fonts.mono, proposed: next.fonts.mono, options: fontOpts },
        { id: 'design.shape.radius', key: 'design.shape.radius', label: 'Corner radius (px)', type: 'number', group: 'World Design Brief', now: cur.shape.radius, proposed: next.shape.radius, min: 0, max: 28 },
        { id: 'design.shape.borderWidth', key: 'design.shape.borderWidth', label: 'Border width (px)', type: 'number', group: 'World Design Brief', now: cur.shape.borderWidth, proposed: next.shape.borderWidth, min: 0, max: 4, step: 0.5 },
        { id: 'design.shape.elevation', key: 'design.shape.elevation', label: 'Elevation', type: 'select', group: 'World Design Brief', now: cur.shape.elevation, proposed: next.shape.elevation, options: elevOpts },
        { id: 'design.shape.texture', key: 'design.shape.texture', label: 'Texture', type: 'select', group: 'World Design Brief', now: cur.shape.texture, proposed: next.shape.texture, options: texOpts },
        { id: 'design.idioms', key: 'design.idioms', label: 'UI idioms (currency, TLD, tone)', type: 'kv', group: 'World Design Brief', now: cur.idioms, proposed: next.idioms },
        { id: 'design.avoid', key: 'design.avoid', label: 'Avoid', type: 'tags', group: 'World Design Brief', now: cur.avoid, proposed: next.avoid },
    ];
}

function applyDesignPatchToMem(m, items) {
    const dItems = items.filter(it => it.key.startsWith('design.'));
    if (!dItems.length) return 0;
    const patch = {};
    for (const it of dItems) {
        const sub = it.key.slice(7);
        if (sub === 'brief' && isPlain(it.proposed)) Object.assign(patch, cloneSanitized(it.proposed));
        else BUD.writePath(patch, sub, cloneSanitized(it.proposed));
    }
    const base = isPlain(m.worldDesign) ? m.worldDesign : WDES.defaultWorldDesign();
    m.worldDesign = WDES.buildWorldDesign(patch, { base, source: 'ai', updatedAt: Date.now() });
    return dItems.length;
}

function findExistingCastForNpc(host, m, npc) {
    if (!m || !isPlain(m.cast) || !npc) return null;
    const hit = resolveCastId(host, m, npc.id)
        || resolveCastId(host, m, npc.name)
        || (Array.isArray(npc.aliases) ? npc.aliases.map(a => resolveCastId(host, m, a)).find(Boolean) : '')
        || '';
    return (hit && isSafeKey(hit) && hasOwn(m.cast, hit)) ? m.cast[hit] : null;
}

function resolveThreadKnowers(raw, resFn, { emptyIsNone = false } = {}) {
    if (!Array.isArray(raw)) return null;
    const nonEmpty = raw.map(x => String(x || '').trim()).filter(Boolean);
    if (!nonEmpty.length) return emptyIsNone ? ['__none__'] : null;
    const resolved = [...new Set(nonEmpty.map(x => (x === 'public' || x === '__none__') ? x : resFn(x)).filter(Boolean))];
    if (!resolved.length || resolved.includes('__none__')) return ['__none__'];
    return resolved;
}

function upsertProfileFromNpc(host, m, npc, { source = 'user' } = {}) {
    const M = getMemoryStore(host);
    m.cast = isPlain(m.cast) ? m.cast : {};
    const ex = findExistingCastForNpc(host, m, npc);
    const wasLocked = !!(ex && ex.locked);
    const wasMystery = !!(ex && kindOf(ex) === 'mystery');
    const prevUid = (ex && AM.isCharUid(ex.uid)) ? ex.uid : '';
    const lib = typeof host.library === 'function' ? host.library() : null;
    const known = (!ex && lib && Array.isArray(lib.characters)) ? lib.characters.find(k => k && k.id === npc.id) : null;
    const effKind = wasMystery ? 'mystery' : npc.kind;
    const effPhone = (effKind === 'entity' || effKind === 'mystery') ? false : npc.hasPhone;
    const seed = Object.assign({}, known ? cloneSanitized(known) : {}, {
        id: ex ? ex.id : npc.id, name: npc.name, handle: npc.handle, emoji: npc.emoji,
        bio: npc.bio, texting: npc.texting, kind: effKind, hasPhone: effPhone,
    });
    let c = null;
    if (M && typeof M.upsertChar === 'function') {
        c = M.upsertChar(seed, known && !ex ? 'library' : source);
        if (c && !ex && !known && source === 'ai' && c.id === npc.id && c.source === 'ai' && typeof M.autoAccept !== 'function' && getSettings(host)?.autoAcceptCast === false) {
            c.pending = true;
        }
    } else {
        const targetId = ex ? ex.id : npc.id;
        if (!ex && source !== 'user' && Array.isArray(m.blocked) && m.blocked.includes(targetId)) return null;
        if (ex) {
            c = ex;
            for (const k of ['name', 'handle', 'emoji', 'bio', 'texting']) {
                if (!seed[k]) continue;
                if (wasLocked && c[k]) continue;
                if ((k === 'name' || k === 'handle') && hasAnySecretName(m.cast, c, seed[k])) continue;
                c[k] = seed[k];
            }
            if (!wasMystery && !(wasLocked && c.kind)) c.kind = effKind;
            if (c.kind === 'entity' || c.kind === 'mystery') c.hasPhone = false;
            else if (!(wasLocked && c.hasPhone != null)) c.hasPhone = !!effPhone;
        } else {
            c = Object.assign({ rel: {}, nick: {}, aliases: [], id: targetId, firstSeen: Date.now(), source: known ? 'library' : source }, seed);
            if (!known && source === 'ai' && !getSettings(host)?.autoAcceptCast) c.pending = true;
            m.cast[targetId] = c;
        }
    }
    if (!c) return null;
    if (wasMystery) { c.kind = 'mystery'; c.hasPhone = false; }
    ensureCharUid(m, c, prevUid);
    const extra = {};
    for (const k of ['look', 'role', 'places', 'area', 'work', 'aliases', 'entity', 'activity', 'outreach', 'networks']) {
        if (npc[k] === undefined || npc[k] === '' || (Array.isArray(npc[k]) && !npc[k].length)) continue;
        if (wasLocked) {
            if (k === 'look' || k === 'role' || k === 'places' || k === 'area' || k === 'work') {
                const curVal = c[k];
                if (Array.isArray(curVal) ? curVal.length > 0 : String(curVal || '').trim() !== '') continue;
            } else if (k === 'entity') {
                if (isPlain(c.entity) && (c.entity.type || c.entity.reach || c.entity.style || c.entity.topics)) continue;
            } else if (k === 'activity' || k === 'outreach') {
                if (isPlain(c[k])) continue;
            } else if (k === 'networks') {
                const curNets = isPlain(c.networks) ? c.networks : {};
                const addNets = (Array.isArray(npc.networks) ? npc.networks : []).filter(n => n && isSafeKey(n.id) && !hasOwn(curNets, n.id));
                if (!addNets.length) continue;
                extra[k] = addNets;
                continue;
            }
        }
        extra[k] = npc[k];
    }
    applyProfileFields(M, c, extra);
    ensureCharUid(m, c, prevUid || c.uid);
    return c;
}

function parseWebItems(host, m, j, { allowNewIds = null, focusIds = null } = {}) {
    const items = [];
    const allowedNew = allowNewIds instanceof Set ? allowNewIds : null;
    const focus = Array.isArray(focusIds) && focusIds.length ? new Set(focusIds) : null;
    const resId = raw => {
        const hit = resolveCastId(host, m, raw);
        if (hit) return hit;
        const sl = slug(raw);
        return (allowedNew && allowedNew.has(sl)) ? sl : '';
    };
    const inFocus = (a, b) => !focus || (focus.size === 1 ? (focus.has(a) || focus.has(b)) : (focus.has(a) && focus.has(b)));
    const relMap = new Map();
    for (const r of Array.isArray(j.relationships) ? j.relationships : []) {
        if (!isPlain(r)) continue;
        const a = resId(r.a || r.from);
        const b = resId(r.b || r.to);
        if (a && b && a !== b && (r.type || r.rel)) relMap.set(`${a}|${b}`, str(r.type || r.rel, 40).toLowerCase());
    }
    const seenFeel = new Set();
    for (const f of Array.isArray(j.feelings) ? j.feelings : []) {
        if (!isPlain(f)) continue;
        const a = resId(f.a || f.from);
        const b = resId(f.b || f.to);
        if (!a || !b || a === b || !inFocus(a, b)) continue;
        const fk = `${a}|${b}`;
        if (seenFeel.has(fk)) continue;
        seenFeel.add(fk);
        const A = m.cast && hasOwn(m.cast, a) ? m.cast[a] : null;
        const curF = A && A.feel && hasOwn(A.feel, b) ? A.feel[b] : null;
        const curRel = A && A.rel && hasOwn(A.rel, b) ? A.rel[b] : '';
        const rel = str(f.rel || f.type || relMap.get(fk) || '', 40).toLowerCase();
        // Initial seeding uses the full 0..100 scale (never clamped to ±15 from 50/50/0).
        const proposed = {
            a, b,
            trust: clamp(f.trust, 0, 100, 50),
            warmth: clamp(f.warmth, 0, 100, 50),
            tension: clamp(f.tension, 0, 100, 0),
        };
        if (rel) proposed.rel = rel;
        items.push({
            id: `feel:${a}:${b}`, key: `feel:${a}:${b}`,
            label: `${nameOf(host, m, a)} → ${nameOf(host, m, b)}`,
            type: 'feeling', group: 'Feelings',
            now: curF ? Object.assign({ a, b, trust: curF.trust, warmth: curF.warmth, tension: curF.tension }, curRel ? { rel: curRel } : {}) : null,
            proposed,
            reason: str(f.why || f.reason, 200),
            guess: !!f.guess,
            meta: { a, b },
        });
    }
    for (const [fk, rel] of relMap.entries()) {
        if (seenFeel.has(fk)) continue;
        const [a, b] = fk.split('|');
        if (!inFocus(a, b)) continue;
        const A = m.cast && hasOwn(m.cast, a) ? m.cast[a] : null;
        const curRel = A && A.rel && hasOwn(A.rel, b) ? A.rel[b] : '';
        items.push({
            id: `rel:${a}:${b}`, key: `rel:${a}:${b}`,
            label: `Relationship: ${nameOf(host, m, b)} to ${nameOf(host, m, a)}`,
            type: 'text', group: 'Relationships',
            now: curRel, proposed: rel,
            meta: { a, b, isRel: true },
        });
    }
    let ki = 0;
    for (const k of Array.isArray(j.knows) ? j.knows : []) {
        if (!isPlain(k)) continue;
        const hasHolder = !!(k.a || k.holder);
        const a = resId(hasHolder ? (k.a || k.holder) : k.from);
        const b = resId(k.b || k.about || k.to);
        const text = cleanOut(k.text || k.fact, 200);
        if (!a || !b || a === b || !text || !inFocus(a, b)) continue;
        const A = m.cast && hasOwn(m.cast, a) ? m.cast[a] : null;
        const existing = A && A.knows && Array.isArray(A.knows[b]) ? A.knows[b] : [];
        if (existing.some(x => String((x && x.text) || x || '').trim().toLowerCase() === text.toLowerCase())) continue;
        const withIds = [...new Set((Array.isArray(k.with) ? k.with : []).map(resId).filter(id => id && id !== a))];
        const rawOrigin = hasHolder
            ? (k.from ?? (typeof k.source === 'string' ? k.source : ''))
            : (typeof k.source === 'string' ? k.source : '');
        const from = cleanOut(rawOrigin, 80) || 'backstory';
        items.push({
            id: `knows:${a}:${b}:${ki++}`, key: `knows:${a}:${b}`,
            label: `${nameOf(host, m, a)} knows about ${nameOf(host, m, b)}`,
            type: 'knows', group: 'Knowledge',
            now: null,
            proposed: { a, b, text, with: withIds, from },
            reason: cleanOut(k.why || k.reason, 200),
            guess: !!k.guess,
            meta: { a, b },
        });
    }
    let ti = 0;
    const existingThreads = (Array.isArray(m.threads) ? m.threads : []).filter(t => t && t.open);
    for (const t of Array.isArray(j.threads) ? j.threads : []) {
        if (!isPlain(t)) continue;
        const rawParties = Array.isArray(t.parties) && t.parties.length ? t.parties : [t.a, t.b];
        const parties = [...new Set(rawParties.map(resId).filter(Boolean))];
        const text = cleanOut(t.text, 240);
        if (parties.length < 2 || !text) continue;
        if (focus && !(focus.size === 1 ? parties.some(p => focus.has(p)) : parties.filter(p => focus.has(p)).length >= 2)) continue;
        if (existingThreads.some(ex => String(ex.text || '').trim().toLowerCase() === text.toLowerCase())) continue;
        const knowers = resolveThreadKnowers(t.knowers, resId, { emptyIsNone: false });
        const tIdx = ti++;
        items.push({
            id: `thread:${tIdx}`, key: `thread:${tIdx}`,
            label: `Thread: ${parties.map(p => nameOf(host, m, p)).join(' & ')}`,
            type: 'thread', group: 'Open threads',
            now: null,
            proposed: {
                a: parties[0], b: parties[1], parties, text,
                knowers,
                locked: !!t.locked,
                lockLabel: cleanOut(t.lockLabel, 120),
            },
            reason: cleanOut(t.why || t.reason, 200),
            guess: !!t.guess,
        });
    }
    return items;
}

function applyPendingRels(host, m, pendingRels) {
    for (const [cid, rel, wasLocked] of pendingRels) {
        const c = m.cast && hasOwn(m.cast, cid) ? m.cast[cid] : null;
        if (!c) continue;
        for (const [oid, v] of Object.entries(rel)) {
            const tid = resolveCastId(host, m, oid);
            if (!tid || tid === cid) continue;
            if (wasLocked && isPlain(c.rel) && c.rel[tid]) continue;
            setRelWithDefaultNum(c, tid, v);
        }
    }
}

function applyCastAndWebToMem(host, m, items, warnings, { source = 'user' } = {}) {
    let count = 0;
    const pendingRels = [];
    for (const it of items) {
        if (it.type !== 'npc') continue;
        const npc = normalizeNpcInput(it.proposed, { allowCharacter: true });
        if (!npc) { warnings.push(`Skipped invalid character "${it.label}".`); continue; }
        const ex = findExistingCastForNpc(host, m, npc);
        const wasLocked = !!(ex && ex.locked);
        const c = upsertProfileFromNpc(host, m, npc, { source });
        if (c) {
            count++;
            if (npc.rel) pendingRels.push([c.id, npc.rel, wasLocked]);
        }
    }
    applyPendingRels(host, m, pendingRels);
    for (const it of items) {
        if (it.meta && it.meta.isRel) {
            const a = resolveCastId(host, m, it.meta.a);
            const b = resolveCastId(host, m, it.meta.b);
            const val = str(it.proposed, 40).toLowerCase();
            if (!a || !b || a === b || !val) continue;
            if (setRelWithDefaultNum(m.cast[a], b, val)) count++;
        } else if (it.type === 'feeling' && isPlain(it.proposed)) {
            const a = resolveCastId(host, m, it.proposed.a || it.meta?.a);
            const b = resolveCastId(host, m, it.proposed.b || it.meta?.b);
            if (!a || !b || a === b) { warnings.push(`Skipped feeling "${it.label}": unknown cast member.`); continue; }
            const A = m.cast[a];
            A.feel = isPlain(A.feel) ? A.feel : {};
            // Full 0..100 initial seeding (bypasses watcher's ±15 FEEL_STEP).
            A.feel[b] = {
                trust: clamp(it.proposed.trust, 0, 100, 50),
                warmth: clamp(it.proposed.warmth, 0, 100, 50),
                tension: clamp(it.proposed.tension, 0, 100, 0),
            };
            if (it.proposed.rel) setRelWithDefaultNum(A, b, it.proposed.rel);
            count++;
        } else if (it.type === 'knows' && isPlain(it.proposed)) {
            const a = resolveCastId(host, m, it.proposed.a || it.meta?.a);
            const b = resolveCastId(host, m, it.proposed.b || it.meta?.b);
            const text = cleanOut(it.proposed.text, 200);
            if (!a || !b || a === b || !text) { warnings.push(`Skipped knowledge "${it.label}": missing person or text.`); continue; }
            const A = m.cast[a];
            A.knows = isPlain(A.knows) ? A.knows : {};
            const list = Array.isArray(A.knows[b]) ? A.knows[b] : (A.knows[b] = []);
            if (!list.some(x => String((x && x.text) || x || '').trim().toLowerCase() === text.toLowerCase())) {
                const withIds = [...new Set((Array.isArray(it.proposed.with) ? it.proposed.with : []).map(x => resolveCastId(host, m, x)).filter(id => id && id !== a))];
                const rawFrom = it.proposed.from ?? (typeof it.proposed.source === 'string' ? it.proposed.source : '');
                const from = cleanOut(rawFrom, 80) || 'backstory';
                list.push({ text, with: withIds, from, mesId: null, day: (m.clock && m.clock.day) || null });
                if (list.length > 20) A.knows[b] = list.slice(-20);
                count++;
            }
        } else if (it.type === 'thread' && isPlain(it.proposed)) {
            const rawP = Array.isArray(it.proposed.parties) && it.proposed.parties.length ? it.proposed.parties : [it.proposed.a, it.proposed.b];
            const parties = [...new Set(rawP.map(x => resolveCastId(host, m, x)).filter(Boolean))];
            const text = cleanOut(it.proposed.text, 240);
            if (parties.length < 2 || !text) { warnings.push(`Skipped thread "${it.label}": needs 2+ known cast members.`); continue; }
            m.threads = Array.isArray(m.threads) ? m.threads : [];
            if (!m.threads.some(t => t && t.open && String(t.text || '').trim().toLowerCase() === text.toLowerCase())) {
                const knowers = resolveThreadKnowers(it.proposed.knowers, x => resolveCastId(host, m, x), { emptyIsNone: true });
                m.threads.push(ARCS.normalizeThread({
                    a: parties[0], b: parties[1], parties, text,
                    knowers,
                    locked: !!it.proposed.locked,
                    lockLabel: cleanOut(it.proposed.lockLabel, 120),
                    open: true,
                    since: (m.clock && m.clock.day) || 1,
                    mesId: null,
                }));
                count++;
            }
        }
    }
    return count;
}

function applySocialToMem(host, m, items, warnings) {
    const M = getMemoryStore(host);
    let count = 0;
    const pendingRels = [];
    for (const it of items) {
        if (it.type !== 'npc') continue;
        const npc = normalizeNpcInput(it.proposed, { allowCharacter: false });
        if (!npc) { warnings.push(`Skipped invalid NPC/entity "${it.label}".`); continue; }
        const ex = findExistingCastForNpc(host, m, npc);
        const wasLocked = !!(ex && ex.locked);
        const c = upsertProfileFromNpc(host, m, npc, { source: 'user' });
        if (c) {
            count++;
            if (npc.rel) pendingRels.push([c.id, npc.rel, wasLocked]);
        }
    }
    applyPendingRels(host, m, pendingRels);
    for (const it of items) {
        if (it.type !== 'network') continue;
        const net = normalizeNetworkInput(it.proposed);
        if (!net) { warnings.push(`Skipped invalid network "${it.label}".`); continue; }
        let cur;
        if (M && typeof M.setNetwork === 'function') {
            cur = M.setNetwork({ id: net.id, name: net.name, type: net.type, about: net.about, color: net.color });
        } else {
            m.networks = Array.isArray(m.networks) ? m.networks : [];
            cur = m.networks.find(x => x.id === net.id);
            if (!cur) { cur = { id: net.id, groups: [] }; m.networks.push(cur); }
            Object.assign(cur, { name: net.name, type: net.type, about: net.about, color: net.color });
        }
        if (!cur) continue;
        if (!net.createGroup && !(cur.groups && cur.groups.length)) cur.noGroup = true;
        for (const memRow of net.members) {
            const cid = resolveCastId(host, m, memRow.id);
            if (!cid) continue;
            if (M && typeof M.join === 'function') M.join(cid, cur.id, memRow.role ? memRow.role : undefined);
            else {
                m.cast[cid].networks = m.cast[cid].networks || {};
                const prevRow = hasOwn(m.cast[cid].networks, cur.id) && isPlain(m.cast[cid].networks[cur.id]) ? m.cast[cid].networks[cur.id] : {};
                m.cast[cid].networks[cur.id] = memRow.role ? Object.assign({}, prevRow, { role: memRow.role }) : Object.assign({}, prevRow);
            }
        }
        count++;
    }
    for (const it of items) {
        if (it.type !== 'group') continue;
        const grp = normalizeGroupInput(it.proposed);
        if (!grp) { warnings.push(`Skipped invalid group "${it.label}".`); continue; }
        const members = [...new Set(grp.members.map(x => resolveCastId(host, m, x)).filter(Boolean))];
        if (members.length < 2) { warnings.push(`Skipped group "${grp.name}": needs at least 2 cast members.`); continue; }
        const exGrp = (Array.isArray(m.groups) ? m.groups : []).find(x => x && String(x.name).toLowerCase() === grp.name.toLowerCase()) || null;
        const descLocked = !!(exGrp && exGrp.descLocked);
        const gData = {
            name: grp.name,
            members,
            vibe: grp.vibe,
            desc: (descLocked && exGrp.desc) ? exGrp.desc : grp.desc,
            rules: grp.rules,
            icon: grp.icon,
            muted: !!(exGrp && exGrp.muted),
            descLocked,
        };
        if (M && typeof M.setGroup === 'function') M.setGroup(gData);
        else {
            m.groups = Array.isArray(m.groups) ? m.groups : [];
            const i = m.groups.findIndex(x => x && String(x.name).toLowerCase() === grp.name.toLowerCase());
            if (i >= 0) m.groups[i] = Object.assign({}, m.groups[i], gData); else m.groups.push(gData);
        }
        if (grp.network && isSafeKey(grp.network) && M && typeof M.linkGroup === 'function') {
            M.linkGroup(grp.network, grp.name, true);
            // Re-apply explicit grp.members so excluded network members are recorded in groupOut.
            if (typeof M.setGroup === 'function') M.setGroup(gData);
        }
        count++;
    }
    return count;
}

function collectFeedSettingEntries(items, { enableTicked = false, origItems = null, keepCalendarOn = false, calendarFallbackMode = 'every' } = {}) {
    const validKeys = new Set(SHARED_FEED_DEFS.map(x => x[0]));
    const origById = new Map();
    for (const oi of Array.isArray(origItems) ? origItems : []) {
        if (oi && oi.id) origById.set(oi.id, oi);
    }
    const entries = [];
    let count = 0;
    for (const it of items) {
        if (it.type !== 'feed' || !isPlain(it.proposed)) continue;
        const key = String(it.proposed.key || it.meta?.feedKey || it.key.replace(/^feed:/, '')).trim();
        if (!validKeys.has(key)) continue;
        const v = it.proposed;
        const orig = origById.get(it.id);
        const ov = orig && isPlain(orig.proposed) ? orig.proposed : null;
        const suggested = ['day', 'every'].includes(v.suggestedMode) ? v.suggestedMode : (['day', 'every'].includes(it.meta?.suggestedMode) ? it.meta.suggestedMode : 'every');
        let mode = ['off', 'day', 'every'].includes(v.mode) ? v.mode : 'off';
        const hasEnabled = hasOwn(v, 'enabled') && typeof v.enabled === 'boolean';
        if (ov && hasEnabled && hasOwn(ov, 'mode') && hasOwn(ov, 'enabled')) {
            const origMode = ['off', 'day', 'every'].includes(ov.mode) ? ov.mode : 'off';
            const modeChanged = mode !== origMode;
            const enabledChanged = v.enabled !== !!ov.enabled;
            if (modeChanged && !enabledChanged) {
                // Keep the explicitly edited schedule mode.
            } else if (enabledChanged && !modeChanged) {
                mode = v.enabled ? (mode === 'off' ? suggested : mode) : 'off';
            } else if (modeChanged && enabledChanged) {
                mode = v.enabled ? (mode === 'off' ? suggested : mode) : 'off';
            } else if (v.enabled === false && !enableTicked) {
                mode = 'off';
            } else if ((enableTicked || v.enabled === true) && mode === 'off') {
                mode = suggested;
            }
        } else if (hasEnabled && v.enabled === false && !enableTicked) {
            mode = 'off';
        } else if ((enableTicked || v.enabled === true) && mode === 'off') {
            mode = suggested;
        }
        if (key === 'calendar' && keepCalendarOn && mode === 'off') {
            mode = ['day', 'every'].includes(v.suggestedMode) ? v.suggestedMode : (['day', 'every'].includes(calendarFallbackMode) ? calendarFallbackMode : 'every');
        }
        const focus = isSealedPlaceholder(v.focus) ? '' : cleanOut(v.focus, 300);
        entries.push([`feeds.schedule.${key}.mode`, mode]);
        entries.push([`feeds.schedule.${key}.every`, clamp(v.every, 1, 200, 10)]);
        entries.push([`feeds.schedule.${key}.tokens`, clamp(v.tokens, 200, 16000, BUD.kindMeta(key === 'news' || key === 'forum' ? key : `feed:${key}`).defaultCap)]);
        entries.push([`feeds.schedule.${key}.focus`, focus]);
        if (key === 'news') entries.push(['feeds.newsDaily', mode === 'day']);
        if (key === 'forum') entries.push(['feeds.forumDaily', mode === 'day']);
        count++;
    }
    return { entries, count };
}

function themeAppList(host, { target = 'chat', opts = null } = {}) {
    const isCard = target === 'card';
    const m = getMem(host);
    const s = getSettings(host);
    const cardSkins = activeCardThemeSkinsWith(host);
    const rawBase = typeof host.homeApps === 'function' ? (host.homeApps() || []) : [];
    const applyLayer = (a, baseSpec) => {
        const b = { label: baseSpec.label || a.id, icon: baseSpec.icon || '', color: baseSpec.color || '' };
        const cs = cardSkins && hasOwn(cardSkins, a.id) ? sanitizeSkin(cardSkins[a.id]) : {};
        if (isCard) {
            return { id: a.id, type: a.type || a.id, base: b, label: cs.label || b.label, icon: cs.icon || b.icon, color: cs.color || b.color };
        }
        return Object.assign({}, a, { base: b });
    };
    const out = rawBase.filter(a => a && isSafeKey(a.id)).map(a => applyLayer(a, isPlain(a.base) ? a.base : a));
    const seen = new Set(out.map(a => a.id));
    for (const def of OPTIONAL_THEME_BUILTINS) {
        if (seen.has(def.id) || out.some(a => a.type === def.type)) continue;
        seen.add(def.id);
        const cs = cardSkins && hasOwn(cardSkins, def.id) ? sanitizeSkin(cardSkins[def.id]) : {};
        const ap = (!isCard && m && isPlain(m.appProfiles) && hasOwn(m.appProfiles, def.id)) ? sanitizeSkin(m.appProfiles[def.id]) : {};
        const ms = (!isCard && m && isPlain(m.appSkins) && hasOwn(m.appSkins, def.id)) ? sanitizeSkin(m.appSkins[def.id]) : {};
        const b = { label: def.label, icon: def.icon, color: def.color };
        out.push(Object.assign({ id: def.id, type: def.type, base: b }, b, cs, ap, ms));
    }
    const prov = getThemeProposeProvider();
    if (prov && typeof prov.extraApps === 'function') {
        const po = buildProviderOpts(opts);
        try {
            for (const a of prov.extraApps({ host, m, s, apps: out, opts: po.opts, providerOpts: po.providerOpts }) || []) {
                if (isPlain(a) && isSafeKey(a.id) && !seen.has(a.id)) {
                    seen.add(a.id);
                    const b = { label: String(a.label || a.id), icon: String(a.icon || '📱'), color: String(a.color || '#64748b') };
                    const cs = cardSkins && hasOwn(cardSkins, a.id) ? sanitizeSkin(cardSkins[a.id]) : {};
                    out.push(Object.assign({ id: a.id, type: a.type || a.id, base: b }, b, cs));
                }
            }
        } catch (e) { /* ignore provider error */ }
    }
    return out;
}

function parseAppThemeItems(host, m, s, j, list, opts = {}, { callMeta = null, warnings = null } = {}) {
    const items = [];
    const warn = Array.isArray(warnings) ? warnings : [];
    let spoiled = false;
    const isCard = opts?.target === 'card';
    const cardSkins = isCard ? activeCardThemeSkinsWith(host) : null;
    const byId = new Map(list.map(a => [a.id, a]));
    const rawApps = Array.isArray(j.apps) ? j.apps : (Array.isArray(j.appSkins) ? j.appSkins : []);
    const seen = new Set();
    for (const x of rawApps) {
        if (!isPlain(x) || !isSafeKey(x.id) || seen.has(x.id)) continue;
        const a = byId.get(x.id);
        if (!a) continue;
        seen.add(x.id);
        const rawLbl = x.label == null ? '' : String(x.label);
        const rawIco = x.icon == null ? '' : String(x.icon);
        if (checkTextSpoiler(host, m, `${rawLbl} ${rawIco}`)) {
            spoiled = true;
            redactCallLogs(host, callMeta);
            warn.push(`Dropped proposed skin for "${a.id}" because it referenced a hidden detail.`);
            continue;
        }
        const sk = sanitizeSkin(x);
        if (!Object.keys(sk).length) continue;
        const baseSpec = isCard
            ? (() => {
                const b = isPlain(a.base) ? a.base : a;
                const cs = cardSkins && hasOwn(cardSkins, a.id) ? sanitizeSkin(cardSkins[a.id]) : {};
                return { label: cs.label || b.label || a.id, icon: cs.icon || b.icon || '', color: cs.color || b.color || '' };
            })()
            : { label: a.label || a.id, icon: a.icon || '', color: a.color || '' };
        const now = { id: a.id, label: baseSpec.label, icon: baseSpec.icon, color: baseSpec.color };
        const proposed = {
            id: a.id,
            label: sk.label || baseSpec.label,
            icon: sk.icon || baseSpec.icon,
            color: sk.color || baseSpec.color,
        };
        if (checkTextSpoiler(host, m, `${proposed.label} ${proposed.icon}`)) {
            spoiled = true;
            redactCallLogs(host, callMeta);
            warn.push(`Dropped proposed skin for "${a.id}" because it referenced a hidden detail.`);
            continue;
        }
        const rawWhy = x.why || x.reason || '';
        let reason = '';
        if (rawWhy) {
            if (checkTextSpoiler(host, m, String(rawWhy))) {
                spoiled = true;
                redactCallLogs(host, callMeta);
            } else {
                reason = cleanOut(rawWhy, 160);
            }
        }
        items.push({
            id: `skin:${a.id}`, key: `skin:${a.id}`,
            label: `${a.base?.label || a.label || a.id}`,
            type: 'appSkin', group: 'App brands',
            now, proposed,
            reason,
            meta: { appId: a.id, appType: a.type || '' },
        });
    }
    if (opts.includeDesign && isPlain(j.worldDesign || j.design)) {
        const rawDesign = j.worldDesign || j.design;
        if (checkTextSpoiler(host, m, collectStrings(rawDesign))) {
            spoiled = true;
            redactCallLogs(host, callMeta);
        }
        for (const di of buildDesignItems(m, rawDesign)) {
            if (checkTextSpoiler(host, m, collectStrings(di.proposed))) {
                spoiled = true;
                redactCallLogs(host, callMeta);
                warn.push(`Dropped design field "${di.label}" because it referenced a hidden detail.`);
                continue;
            }
            items.push(di);
        }
    }
    const prov = getThemeProposeProvider();
    if (prov && typeof prov.parseItems === 'function') {
        const po = buildProviderOpts(opts);
        try {
            const extra = prov.parseItems(j, {
                host, m, s, apps: list, opts: po.opts, providerOpts: po.providerOpts,
                warnings: warn,
                onSpoiler: () => { spoiled = true; redactCallLogs(host, callMeta); },
            });
            for (const it of Array.isArray(extra) ? extra : []) {
                if (!isPlain(it)) continue;
                const cleanIt = cloneSanitized(it);
                const norm = normalizeProposalItem(Object.assign({}, cleanIt, {
                    meta: Object.assign({}, isPlain(cleanIt.meta) ? cleanIt.meta : {}, { themeProvider: true }),
                }), items.length);
                if (!norm) continue;
                if (checkTextSpoiler(host, m, collectStrings([norm.label, norm.reason, norm.proposed]))) {
                    spoiled = true;
                    redactCallLogs(host, callMeta);
                    warn.push('Dropped a theme provider item because it referenced a hidden detail.');
                    continue;
                }
                items.push(norm);
            }
        } catch (e) { /* ignore provider error */ }
    }
    return { items, spoiled, warnings: warn };
}

async function applyAppThemeItems(host, m, s, items, { target = 'chat', force = false, alive, providerOpts = null } = {}) {
    const isAlive = typeof alive === 'function' ? alive : hostSnapshot(host).alive;
    const skinItems = items.filter(it => it.type === 'appSkin' && !(it.meta && it.meta.themeProvider));
    const provItems = items.filter(it => it.meta && it.meta.themeProvider);
    const designItems = items.filter(it => it.key.startsWith('design.') && !(it.meta && it.meta.themeProvider));
    const warnings = [];
    const diskUndos = [];
    const localUndos = [];
    let appliedCount = 0;
    let blockedSkins = 0;

    const skinPatch = {};
    for (const it of skinItems) {
        const appId = String(it.meta?.appId || it.proposed?.id || it.key.replace(/^skin:/, '')).trim();
        if (!isSafeKey(appId)) continue;
        const rawLbl = it.proposed?.label == null ? '' : String(it.proposed.label);
        const rawIco = it.proposed?.icon == null ? '' : String(it.proposed.icon);
        if (checkTextSpoiler(host, m, `${rawLbl} ${rawIco}`)) {
            blockedSkins++;
            warnings.push(`Skipped app skin "${appId}": contains a hidden detail.`);
            continue;
        }
        const sk = sanitizeSkin(it.proposed);
        if (Object.keys(sk).length) skinPatch[appId] = sk;
    }

    const safeDesignItems = [];
    for (const di of designItems) {
        if (checkTextSpoiler(host, m, collectStrings(di.proposed))) {
            warnings.push(`Skipped design field "${di.label}": contains a hidden detail.`);
            continue;
        }
        safeDesignItems.push(di);
    }

    if (blockedSkins > 0 && !Object.keys(skinPatch).length && !provItems.length && !safeDesignItems.length) {
        return { ok: false, error: 'Refused to apply app theme: proposed labels referenced a hidden detail.', appliedCount: 0, warnings };
    }

    const initialCardInfo = target === 'card' ? cardThemeInfoWith(host) : null;
    if (target === 'card' && (Object.keys(skinPatch).length || provItems.length) && !initialCardInfo.available) {
        return { ok: false, error: 'No active character card or group chat to save a theme to.', appliedCount: 0, warnings };
    }

    let provThemePatch = null;
    let provUndo = null;
    const rollbackProv = async () => {
        if (typeof provUndo !== 'function' || !isAlive()) return;
        try { await provUndo(); } catch (e) { warnings.push(`Theme provider rollback failed: ${String(e?.message || e)}`); }
    };
    const prov = getThemeProposeProvider();
    if (provItems.length && prov && typeof prov.applyItems === 'function') {
        const cleanProvOpts = buildProviderOpts({ providerOpts }).providerOpts;
        const pr = await prov.applyItems(provItems, { host, m, s, target, force, providerOpts: cleanProvOpts });
        if (!isAlive()) return { ok: false, aborted: true, appliedCount: 0, warnings };
        if (isPlain(pr)) {
            if (Array.isArray(pr.warnings)) warnings.push(...pr.warnings);
            if (pr.ok === false) return withThemeStatus({ ok: false, error: pr.error || 'Theme provider failed.', needsForce: pr.needsForce !== undefined ? !!pr.needsForce : false, appliedCount: 0, warnings }, pr);
            appliedCount += Number(pr.appliedCount) || 0;
            if (isPlain(pr.themePatch) && Object.keys(pr.themePatch).length) provThemePatch = cloneSanitized(pr.themePatch);
            if (typeof pr.undo === 'function') { provUndo = pr.undo; diskUndos.push(pr.undo); }
        }
    }

    let savedCardRecord = null;
    let skinCount = 0;
    const hasProvPatch = !!(provThemePatch && Object.keys(provThemePatch).length);
    if (target === 'card' && (Object.keys(skinPatch).length || hasProvPatch)) {
        if (hasProvPatch && checkTextSpoiler(host, m, collectStrings(provThemePatch, [], 0, true))) {
            await rollbackProv();
            return { ok: false, error: 'Refused to save card theme: provider patch referenced a hidden detail.', appliedCount: 0, warnings };
        }
        const payload = Object.assign({}, provThemePatch || {});
        if (Object.keys(skinPatch).length) {
            const mergedSkins = isPlain(payload.appSkins) ? sanitizeSkinMap(payload.appSkins) : {};
            for (const [appId, sk] of Object.entries(skinPatch)) {
                mergedSkins[appId] = Object.assign({}, (hasOwn(mergedSkins, appId) && isPlain(mergedSkins[appId])) ? mergedSkins[appId] : {}, sk);
            }
            payload.appSkins = mergedSkins;
        }
        const saved = await saveActiveCardThemeWith(host, payload, { force, expectedFile: initialCardInfo.file, refresh: false });
        if (!isAlive()) return { ok: false, aborted: true, appliedCount: 0, warnings };
        if (!saved.ok) {
            await rollbackProv();
            const fail = { ok: false, error: saved.error, aborted: !!saved.aborted, appliedCount: 0, warnings };
            if (saved.unsupportedSchema !== undefined) fail.unsupportedSchema = !!saved.unsupportedSchema;
            if (saved.corrupt !== undefined) fail.corrupt = !!saved.corrupt;
            fail.needsForce = saved.needsForce !== undefined ? !!saved.needsForce : false;
            return withThemeStatus(fail, saved);
        }
        skinCount = Object.keys(skinPatch).length;
        appliedCount += skinCount;
        const prev = saved.previous;
        const hadPrev = saved.hadPrevious;
        const savedFile = saved.file || initialCardInfo.file;
        savedCardRecord = { info: initialCardInfo, hadPrev, prev };
        diskUndos.push(async () => {
            if (hadPrev && isPlain(prev)) {
                return await saveActiveCardThemeWith(host, prev, { replace: true, force: true, expectedFile: savedFile, refresh: false });
            }
            return await deleteActiveCardThemeWith(host, { expectedFile: savedFile, refresh: false });
        });
    } else if (Object.keys(skinPatch).length) {
        const restoreMem = snapshotMemKeys(m, ['appSkins', 'appProfiles']);
        const prevPtSkins = (isPlain(m.phoneTheme) && isPlain(m.phoneTheme.appSkins)) ? cloneSanitized(m.phoneTheme.appSkins) : null;
        let touchedPtSkins = false;
        let clearedPt = false;
        m.appSkins = isPlain(m.appSkins) ? m.appSkins : {};
        for (const [appId, sk] of Object.entries(skinPatch)) {
            m.appSkins[appId] = Object.assign({}, sanitizeThemeSkinEntry(hasOwn(m.appSkins, appId) ? m.appSkins[appId] : null), sk);
            if (isPlain(m.phoneTheme) && isPlain(m.phoneTheme.appSkins) && hasOwn(m.phoneTheme.appSkins, appId) && isPlain(m.phoneTheme.appSkins[appId])) {
                for (const k of SKIN_KEYS) if (hasOwn(sk, k)) { delete m.phoneTheme.appSkins[appId][k]; touchedPtSkins = true; }
                if (!Object.keys(m.phoneTheme.appSkins[appId]).length) delete m.phoneTheme.appSkins[appId];
            }
            if (!appId.startsWith('x-') && m.appProfiles && hasOwn(m.appProfiles, appId) && isPlain(m.appProfiles[appId]) && m.appProfiles[appId].source !== 'custom') {
                for (const k of SKIN_KEYS) if (hasOwn(sk, k)) delete m.appProfiles[appId][k];
            }
            appliedCount++;
            skinCount++;
        }
        if (touchedPtSkins && isPlain(m.phoneTheme) && isPlain(m.phoneTheme.appSkins) && !Object.keys(m.phoneTheme.appSkins).length) {
            delete m.phoneTheme.appSkins;
            if (!Object.keys(m.phoneTheme).length) { m.phoneTheme = null; clearedPt = true; }
        }
        localUndos.push(() => {
            restoreMem();
            if (touchedPtSkins && prevPtSkins) {
                if (isPlain(m.phoneTheme)) m.phoneTheme.appSkins = cloneSanitized(prevPtSkins);
                else if (clearedPt && m.phoneTheme == null) m.phoneTheme = { appSkins: cloneSanitized(prevPtSkins) };
            }
        });
    }

    if (safeDesignItems.length) {
        const restoreDesign = snapshotMemKeys(m, ['worldDesign']);
        appliedCount += applyDesignPatchToMem(m, safeDesignItems);
        localUndos.push(restoreDesign);
    }

    const diskUndo = diskUndos.length ? () => runUndoList(diskUndos, isAlive, { reverse: true }) : null;
    const localUndo = localUndos.length ? () => runUndoList(localUndos, isAlive, { reverse: true }) : null;
    const rollbackOnAbort = async () => {
        for (let i = localUndos.length - 1; i >= 0; i--) {
            try { localUndos[i](); } catch (e) { /* ignore */ }
        }
        if (savedCardRecord) {
            try { await rollbackSavedThemeTarget(host, savedCardRecord.info, savedCardRecord.hadPrev, savedCardRecord.prev); } catch (e) { /* ignore */ }
        }
        if (isAlive() && typeof provUndo === 'function') {
            try { await provUndo(); } catch (e) { /* ignore */ }
        }
    };

    return {
        ok: true,
        appliedCount,
        skinCount,
        warnings,
        diskUndo,
        localUndo,
        rollbackOnAbort,
        undo: async () => {
            if (diskUndo) {
                const dr = await diskUndo();
                if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
                if (isPlain(dr) && dr.ok === false) return dr;
            }
            if (localUndo) {
                const lr = await localUndo();
                if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
                if (isPlain(lr) && lr.ok === false) return lr;
            }
            if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
            finish(host, { save: true, rebuild: true, popout: true, decorate: true, theme: true });
            return { ok: true };
        },
    };
}

async function applyOptInAppItems(host, m, s, items, { scope = '', alive } = {}) {
    const isAlive = typeof alive === 'function' ? alive : hostSnapshot(host).alive;
    const optItems = items.filter(it => it.key.startsWith('optApp:'));
    if (!optItems.length) return { count: 0, undo: null, asyncUndo: null, localUndo: null, warnings: [] };
    const defs = new Map(listOptInApps(host).map(d => [d.id, d]));
    const settingEntries = [];
    const restoreMem = snapshotMemKeys(m, ['appProfiles', 'optInApps']);
    const asyncUndos = [];
    const localUndos = [];
    const warnings = [];
    let count = 0;
    let touchedMem = false;
    for (const it of optItems) {
        const id = String(it.meta?.appId || it.key.slice(7)).trim();
        const def = defs.get(id);
        if (!def) { warnings.push(`Unknown opt-in app "${id}".`); continue; }
        const on = !!it.proposed;
        if (typeof def.apply === 'function') {
            const r = await def.apply(on, { host, m, s, scope });
            if (!isAlive()) {
                if (touchedMem) restoreMem();
                return { aborted: true, count: 0, undo: null, asyncUndo: null, localUndo: null, warnings };
            }
            if (isPlain(r) && r.ok === false) {
                warnings.push(typeof r.error === 'string' && r.error.trim() ? r.error.trim() : `Could not update opt-in app "${id}".`);
                continue;
            }
            if (isPlain(r) && typeof r.undo === 'function') asyncUndos.push(r.undo);
            count++;
        } else if (def.kind === 'calendar-feed') {
            const curMode = s?.feeds?.schedule?.calendar?.mode || 'off';
            settingEntries.push(['feeds.schedule.calendar.mode', on ? (curMode !== 'off' ? curMode : 'every') : 'off']);
            count++;
        } else if (def.settingsPath) {
            settingEntries.push([def.settingsPath, on]);
            count++;
        } else if (def.kind === 'base-app') {
            m.appProfiles = isPlain(m.appProfiles) ? m.appProfiles : {};
            const prev = hasOwn(m.appProfiles, id) && isPlain(m.appProfiles[id]) ? m.appProfiles[id] : {};
            m.appProfiles[id] = Object.assign({}, prev, { disabled: !on });
            touchedMem = true;
            count++;
        } else if (def.kind === 'opt-in-app') {
            if (!isSafeKey(id) || hasOwn(Object.prototype, id)) { warnings.push(`Invalid opt-in app "${id}".`); continue; }
            m.optInApps = isPlain(m.optInApps) ? m.optInApps : {};
            m.optInApps[id] = on;
            touchedMem = true;
            count++;
        }
    }
    if (touchedMem) localUndos.push(restoreMem);
    if (settingEntries.length) {
        const sr = applySettingPaths(host, settingEntries, { scope });
        localUndos.push(sr.restore);
    }
    const asyncUndo = asyncUndos.length ? () => runUndoList(asyncUndos, isAlive, { reverse: true }) : null;
    const localUndo = localUndos.length ? () => runUndoList(localUndos, isAlive, { reverse: true }) : null;
    return {
        count,
        warnings,
        asyncUndo,
        localUndo,
        undo: (asyncUndo || localUndo) ? async () => runUndoList([asyncUndo, localUndo].filter(Boolean), isAlive, { reverse: false }) : null,
    };
}

/* ------------------------------------------------------------------ 1. style */

const STYLE_SYSTEM = `You detect the best narrative style dials for an interactive story from its card, persona, lore, and recent messages.
Options:
${Object.entries(STYLE_DIALS).map(([k, d]) => `- ${k}: ${d.options.map(([v, l, desc]) => `${v} (${l}: ${desc})`).join(' | ')}`).join('\n')}
- strictPov: true|false (true only when the story strictly forbids viewpoint switches and unvoiced thoughts)
Reply with ONLY JSON: { "style": { "perspective": "", "plot": "", "narrator": "", "world": "", "strictPov": false }, "reasons": { "perspective": "", "plot": "", "narrator": "", "world": "", "strictPov": "" }, "why": "one line" }`;

async function applyStyle({ host, m, items, opts }) {
    if (!m && opts.scope === 'chat') return { ok: false, error: 'No active chat for chat-scoped settings.' };
    const entries = collectStyleSettingEntries(items);
    const { count, restore } = applySettingPaths(host, entries, { scope: m ? (opts.scope || '') : 'global' });
    return { ok: true, appliedCount: count, undo: restore, undoLabel: 'Narrative style' };
}

export function proposeStyle(host, opts = {}) {
    return runProposal(host, {
        kind: 'style', callKind: 'suggest', title: 'Narrative style',
        defaultSources: ['card', 'persona', 'messages', 'world'], maxTokens: 500, allowNoMem: true,
        buildPrompt: ({ m, s, collected, opts: o }) => {
            if (!m && o.scope === 'chat') return { error: 'No active chat for chat-scoped settings.' };
            return {
                system: STYLE_SYSTEM,
                user: `CURRENT STYLE: ${JSON.stringify(styleOf(s))}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                meta: { allowNoMem: true },
            };
        },
        parse: ({ json, s }) => ({ items: buildStyleItems(s, json), why: cleanOut(json.why, 240) }),
        apply: applyStyle,
    }, opts);
}

/* ------------------------------------------------------------------ 2. secretBrief */

const ARC_BRIEF_SYSTEM = `You compile strictly non-spoiler labels/briefs from a hidden plot arc premise.
- "lockLabel": 3-8 words naming the open thread WITHOUT revealing the twist, culprit, real identity, or secret fact.
- "revealBrief": 1-2 short sentences describing what may finally come to light when the author unlocks the climax (avoid unrevealed secret names or unrelated mystery identities).
Reply with ONLY JSON: { "lockLabel": "...", "revealBrief": "..." }`;

function textCopiesPremise(text, rawParts) {
    const parts = (Array.isArray(rawParts) ? rawParts : [rawParts])
        .flatMap(r => {
            const s = String(r == null ? '' : r).trim();
            if (!s) return [];
            return [s, ...s.split(/[;\n]+/).map(x => x.trim()).filter(Boolean)];
        });
    if (!parts.length) return false;
    const variants = scanVariants(text);
    for (const sample of variants) {
        const normTxt = ARCS.normalizeClueText(sample);
        if (!normTxt) continue;
        const txtToks = ARCS.clueTokens(normTxt).size;
        for (const raw of parts) {
            const normRaw = ARCS.normalizeClueText(raw);
            if (!normRaw) continue;
            if (
                ARCS.isDuplicateSeed([{ text: raw }], sample, { threshold: 0.75 })
                || (txtToks >= 3 && ` ${normRaw} `.includes(` ${normTxt} `))
                || (ARCS.clueTokens(normRaw).size >= 2 && ` ${normTxt} `.includes(` ${normRaw} `))
            ) return true;
        }
    }
    return false;
}

function evaluateBriefLeaks(host, m, text, { raw = '', linkedMysteries = [], hideFromMe = false, checkPremiseCopy = false } = {}) {
    const cast = (m && isPlain(m.cast)) ? m.cast : {};
    const leaks = detectLeaksFlat(text, cast, { isPublic: true });
    const linkedHits = [];
    const phraseHits = [];
    const premiseParts = Array.isArray(raw) ? raw.slice() : (raw ? [raw] : []);
    let hideDetail = !!hideFromMe || leaks.some(l => {
        const ch = hasOwn(cast, l.charId) ? cast[l.charId] : null;
        return !!(ch && ch.mystery && ch.mystery.hideFromMe);
    });
    const linkedIds = [];
    for (const mc of linkedMysteries) {
        if (!mc) continue;
        if (mc.id) linkedIds.push(mc.id);
        const y = isPlain(mc.mystery) ? mc.mystery : {};
        if (y.hideFromMe) hideDetail = true;
        if (!y.revealed) {
            const terms = mysterySecretsOf(m, y, { host });
            const hit = matchMysteryTerms(text, terms, { checkAbout: true });
            for (const t of hit.termHits) if (!linkedHits.includes(t)) linkedHits.push(t);
            for (const p of hit.phraseHits) if (!phraseHits.includes(p)) phraseHits.push(p);
            if (checkPremiseCopy) {
                for (const f of [y.truth, y.motive, y.endgame, y.knows, y.nextHint]) {
                    if (f) premiseParts.push(f);
                }
            }
        }
    }
    const hiddenMyHit = hasHiddenMysteryLeak(m, text, { host, aboutIds: linkedIds });
    if (hiddenMyHit) hideDetail = true;
    const copiesPremise = checkPremiseCopy && textCopiesPremise(text, premiseParts);
    const hasSecretHit = leaks.length > 0 || linkedHits.length > 0 || phraseHits.length > 0 || hiddenMyHit;
    const hasLeak = hasSecretHit || copiesPremise;
    if (!hasLeak) return { hasLeak: false, hideDetail, leakWarning: '', leaks: [] };
    const reasons = [];
    if (copiesPremise) reasons.push('repeats the hidden premise');
    if (hasSecretHit) reasons.push('may leak a hidden identity or secret name');
    const safeMatches = [...new Set([...leaks.map(l => l.match), ...linkedHits].filter(Boolean))];
    const detail = (!hideDetail && safeMatches.length) ? ` (${safeMatches.join(', ')})` : '';
    return {
        hasLeak: true,
        hideDetail,
        leakWarning: `Warning: drafted text ${reasons.join(' and ')}${detail}.`,
        leaks: hideDetail
            ? leaks.map(l => ({ kind: l.kind, redacted: true }))
            : leaks.map(l => ({ kind: l.kind, charId: l.charId, match: l.match })),
    };
}

async function applySecretBrief({ host, m, proposal, items }) {
    const target = proposal.meta?.target || 'persona';
    const id = proposal.meta?.targetId || '';
    const warnings = [];
    let count = 0;
    if (target === 'arc') {
        const q = (m.quests || []).find(x => x && x.id === id);
        if (!q) return { ok: false, error: 'Plot arc not found.' };
        const restore = snapshotMemKeys(m, ['quests']);
        for (const it of items) {
            if (isSealedPlaceholder(it.proposed)) continue;
            if (it.key === 'lockLabel') {
                const val = cleanOut(it.proposed, 120);
                if (!val || isSealedPlaceholder(val)) continue;
                q.lockLabel = val; count++;
            } else if (it.key === 'revealBrief') {
                const val = cleanOut(it.proposed, 400);
                if (!val || isSealedPlaceholder(val)) continue;
                q.revealBrief = val; count++;
            }
        }
        if (count > 0) finish(host, { save: true, inject: true });
        return { ok: true, appliedCount: count, warnings, undo: () => { restore(); finish(host, { save: true, inject: true }); }, undoLabel: `Arc brief: ${q.name || q.id}` };
    }
    if (target === 'world') {
        const restore = snapshotMemKeys(m, ['worldSheet']);
        const sh = normalizeSheet(m.worldSheet);
        if (!hasOwn(sh.sections, id)) return { ok: false, error: 'World sheet section not found.' };
        for (const it of items) {
            if (it.key !== 'brief' || isSealedPlaceholder(it.proposed)) continue;
            const val = cleanOut(it.proposed, 400);
            if (!val || isSealedPlaceholder(val)) continue;
            sh.sections[id].brief = val; count++;
        }
        if (count > 0) {
            m.worldSheet = sh;
            finish(host, { save: true, inject: true });
        }
        return { ok: true, appliedCount: count, warnings, undo: () => { restore(); finish(host, { save: true, inject: true }); }, undoLabel: `World brief: ${id}` };
    }
    const c = m.cast && hasOwn(m.cast, id) ? m.cast[id] : null;
    if (!c) return { ok: false, error: 'Character not found.' };
    const prev = cloneSanitized(c);
    for (const it of items) {
        if (isSealedPlaceholder(it.proposed)) continue;
        const val = cleanOut(it.proposed, 400);
        if (!val || isSealedPlaceholder(val)) continue;
        if (target === 'mystery' && it.key === 'brief') {
            c.mystery = Object.assign(defaultMystery(), c.mystery || {}, { brief: val });
            count++;
        } else if (it.key === 'secretBrief' || it.key === 'brief') {
            c.persona = Object.assign({}, c.persona || {}, { secretBrief: val });
            count++;
        }
    }
    if (count > 0) finish(host, { save: true, inject: true });
    return {
        ok: true, appliedCount: count, warnings,
        undo: () => { if (m.cast) m.cast[id] = cloneSanitized(prev); finish(host, { save: true, inject: true }); },
        undoLabel: `Safe brief: ${c.name || id}`,
    };
}

export function proposeSecretBrief(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const target = ['persona', 'secret', 'mystery', 'arc', 'world'].includes(o.target) ? o.target : (o.arcId ? 'arc' : (o.section ? 'world' : 'persona'));
    const targetId = String(o.arcId || o.charId || o.section || o.id || '').trim();
    return runProposal(host, {
        kind: 'secretBrief', callKind: 'secret-brief', title: 'Compile safe brief',
        redactLog: true, skipSources: !o.sources, defaultSources: [], maxTokens: 350,
        buildPrompt: ({ m, collected }) => {
            if (!isSafeKey(targetId)) return { error: 'Missing target id for secret brief.' };
            const callOpts = { noNames: true, noLocks: true, noLeakCheck: true };
            if (target === 'arc') {
                const q = (m.quests || []).find(x => x && x.id === targetId);
                if (!q) return { error: `Plot arc "${targetId}" not found.` };
                const raw = str(o.raw ?? q.premise, 3000);
                if (!raw && !q.name) return { error: 'Write a hidden premise (or arc name) first.' };
                return {
                    system: ARC_BRIEF_SYSTEM,
                    user: `ARC NAME: ${q.name || '(untitled)'}\nHIDDEN PREMISE:\n${raw || '(none)'}${dirLine(o)}${collected.text ? `\n\n${srcBlock(collected)}` : ''}\n\nWrite the JSON now.`,
                    callOpts, redactLog: true, meta: { target, targetId, rawLen: raw.length },
                };
            }
            if (target === 'world') {
                const sh = normalizeSheet(m.worldSheet);
                const sec = hasOwn(sh.sections, targetId) ? sh.sections[targetId] : null;
                if (!sec) return { error: 'World sheet section not found.' };
                const raw = str(o.raw ?? sec.text, 3000);
                if (!raw) return { error: 'Write the hidden world section first.' };
                return {
                    system: P.SECRET_BRIEF_SYSTEM,
                    user: `SECTION: ${targetId}\nTARGET: hidden world-sheet section\nHIDDEN SECRET (never repeat its facts or names):\n${raw}${dirLine(o)}${collected.text ? `\n\n${srcBlock(collected)}` : ''}\n\nWrite the JSON now.`,
                    callOpts, redactLog: true, meta: { target, targetId },
                };
            }
            const c = m.cast && hasOwn(m.cast, targetId) ? m.cast[targetId] : null;
            if (!c) return { error: `Profile "${targetId}" not found.` };
            let raw = '';
            if (target === 'mystery') {
                const y = c.mystery || {};
                raw = o.raw != null
                    ? str(o.raw, 3000)
                    : [
                        y.linkedTo ? `Real identity: ${nameOf(host, m, y.linkedTo)}` : '',
                        y.truth ? `Truth: ${y.truth}` : '',
                        y.motive ? `Motive: ${y.motive}` : '',
                        y.endgame ? `End game: ${y.endgame}` : '',
                        y.knows ? `Knows: ${y.knows}` : '',
                        y.nextHint ? `Next hint: ${y.nextHint}` : '',
                    ].filter(Boolean).join('\n');
            } else {
                const sec = NAMES.secretOf(c);
                const baseSecret = str(o.raw ?? ((c.persona && c.persona.secrets) || ''), 3000);
                raw = [baseSecret, sec ? `Secret real name(s): ${sec.names.join(', ')}` : ''].filter(Boolean).join('\n');
            }
            if (!raw.trim()) return { error: 'Write a secret first, then compile a safe brief.' };
            return {
                system: P.SECRET_BRIEF_SYSTEM,
                user: `CHARACTER: ${c.name || targetId}\nTARGET: ${target === 'mystery' ? 'anonymous mystery profile' : 'character secret'}\n${c.persona && c.persona.outer ? `OUTER PERSONA: ${c.persona.outer}\n` : ''}HIDDEN SECRET (never repeat its facts or names in the brief):\n${raw}${dirLine(o)}${collected.text ? `\n\n${srcBlock(collected)}` : ''}\n\nWrite the JSON now.`,
                callOpts, redactLog: true, meta: { target, targetId },
            };
        },
        parse: ({ json, m }) => {
            const items = [];
            const warnings = [];
            if (target === 'arc') {
                const q = (m.quests || []).find(x => x && x.id === targetId);
                if (!q) return { error: `Plot arc "${targetId}" not found.`, redacted: true };
                const linked = ARCS.arcLinkedMysteries(m, q);
                const arcRaw = str(o.raw ?? q.premise, 3000);
                const want = Array.isArray(o.fields) ? o.fields : (o.field ? [o.field] : ['lockLabel', 'revealBrief']);
                if (want.includes('lockLabel')) {
                    const rawLbl = String(json.lockLabel || json.label || '').trim();
                    if (rawLbl) {
                        const chk = evaluateBriefLeaks(host, m, rawLbl, { raw: arcRaw, linkedMysteries: linked, hideFromMe: o.hideFromMe === true, checkPremiseCopy: true });
                        if (chk.leakWarning) warnings.push(chk.leakWarning);
                        const lbl = cleanOut(rawLbl, 120).replace(/^["'“”]+|["'“”]+$/g, '').replace(/[.]+$/, '').trim();
                        const mask = chk.hasLeak && chk.hideDetail;
                        if (lbl || chk.hasLeak) {
                            items.push({
                                id: 'lockLabel', key: 'lockLabel', label: 'Lock label (non-spoiler)', type: 'text',
                                now: q.lockLabel || '', proposed: mask ? SEALED_PLACEHOLDER : lbl,
                                checked: !chk.hasLeak && !!lbl, disabled: mask || !lbl, redacted: mask,
                                meta: { leakWarning: chk.leakWarning, leaks: chk.leaks },
                            });
                        }
                    }
                }
                if (want.includes('revealBrief')) {
                    const rawRb = String(json.revealBrief || json.brief || '').trim();
                    if (rawRb) {
                        const chk = evaluateBriefLeaks(host, m, rawRb, { linkedMysteries: linked, hideFromMe: o.hideFromMe === true });
                        if (chk.leakWarning) warnings.push(chk.leakWarning);
                        const rb = cleanOut(rawRb, 400);
                        const mask = chk.hasLeak && chk.hideDetail;
                        if (rb || chk.hasLeak) {
                            items.push({
                                id: 'revealBrief', key: 'revealBrief', label: 'Reveal brief (climax)', type: 'textarea',
                                now: q.revealBrief || '', proposed: mask ? SEALED_PLACEHOLDER : rb,
                                checked: !chk.hasLeak && !!rb && (o.field === 'revealBrief' || (Array.isArray(o.fields) && o.fields.includes('revealBrief'))),
                                disabled: mask || !rb, redacted: mask,
                                meta: { leakWarning: chk.leakWarning, leaks: chk.leaks },
                            });
                        }
                    }
                }
                return { items, warnings, redacted: true };
            }
            const rawBrief = String(json.brief || json.secretBrief || '').trim();
            if (!rawBrief) return { items: [], warnings: ['No brief returned.'], redacted: true };
            const brief = cleanOut(rawBrief, 400);
            if (target === 'world') {
                const sh = normalizeSheet(m.worldSheet);
                if (!hasOwn(sh.sections, targetId)) return { error: 'World sheet section not found.', redacted: true };
                const sec = sh.sections[targetId] || {};
                const worldRaw = str(o.raw ?? sec.text, 3000);
                const chk = evaluateBriefLeaks(host, m, rawBrief, { raw: worldRaw, hideFromMe: o.hideFromMe === true, checkPremiseCopy: true });
                if (chk.leakWarning) warnings.push(chk.leakWarning);
                if (!brief && !chk.hasLeak) return { items: [], warnings: ['No brief returned.'], redacted: true };
                const mask = chk.hasLeak && chk.hideDetail;
                items.push({
                    id: 'brief', key: 'brief', label: 'Safe section brief', type: 'textarea',
                    now: sec.brief || '', proposed: mask ? SEALED_PLACEHOLDER : brief,
                    checked: !chk.hasLeak && !!brief, disabled: mask || !brief, redacted: mask,
                    meta: { leakWarning: chk.leakWarning, leaks: chk.leaks },
                });
                return { items, warnings, redacted: true };
            }
            const c = m.cast && hasOwn(m.cast, targetId) ? m.cast[targetId] : null;
            if (!c) return { error: `Profile "${targetId}" not found.`, redacted: true };
            const isMy = target === 'mystery';
            const hasMy = !!(c.mystery && (isMy || kindOf(c) === 'mystery'));
            const hideFromMe = !!(o.hideFromMe === true || c.hideFromMe || (c.mystery && c.mystery.hideFromMe && !c.mystery.revealed));
            const rawParts = isMy
                ? (o.raw != null ? [str(o.raw, 3000)] : [c.mystery?.truth, c.mystery?.motive, c.mystery?.endgame, c.mystery?.knows, c.mystery?.nextHint].filter(Boolean))
                : [str(o.raw ?? ((c.persona && c.persona.secrets) || ''), 3000)].filter(Boolean);
            const chk = evaluateBriefLeaks(host, m, rawBrief, {
                raw: rawParts,
                linkedMysteries: hasMy ? [c] : [],
                hideFromMe,
                checkPremiseCopy: true,
            });
            if (chk.leakWarning) warnings.push(chk.leakWarning);
            if (!brief && !chk.hasLeak) return { items: [], warnings: ['No brief returned.'], redacted: true };
            const mask = chk.hasLeak && chk.hideDetail;
            items.push({
                id: isMy ? 'brief' : 'secretBrief',
                key: isMy ? 'brief' : 'secretBrief',
                label: isMy ? 'Safe surface brief' : 'Safe secret brief',
                type: 'textarea',
                now: isMy ? ((c.mystery && c.mystery.brief) || '') : ((c.persona && c.persona.secretBrief) || ''),
                proposed: mask ? SEALED_PLACEHOLDER : brief,
                checked: !chk.hasLeak && !!brief,
                disabled: mask || !brief,
                redacted: mask,
                meta: { leakWarning: chk.leakWarning, leaks: chk.leaks, hideFromMe },
            });
            return { items, warnings, redacted: true };
        },
        apply: applySecretBrief,
    }, opts);
}

/* ------------------------------------------------------------------ 3. webSeed */

const WEB_SEED_SYSTEM = `You seed the initial Relationship Web for an interactive story's cast.
Unlike incremental watcher updates, use the FULL 0..100 scale so established rivals, enemies, strangers, and lovers start accurately (e.g. bitter rivals: trust 10, warmth 15, tension 85; devoted partners: trust 90, warmth 95, tension 10).
- feelings: directional (a -> b). "rel" is what b is TO a (optional, from ${REL_TYPES.join('|')}).
- knows: concrete facts a already knows about b (max 200 chars). "from": short origin (e.g. "shared childhood", "public record", "rumour"). "with": other cast ids who also share that fact.
- threads: unresolved 2+ person tensions, debts, promises, or secrets. "knowers": null (all parties), ["public"], ["__none__"], or specific cast IDs.
Only use cast IDs provided. Never expose hidden mystery identities or secret real names.
Reply with ONLY JSON:
{ "feelings": [{ "a": "id", "b": "id", "trust": 0-100, "warmth": 0-100, "tension": 0-100, "rel": "", "why": "" }],
  "knows": [{ "a": "id", "b": "id", "text": "", "with": [], "from": "", "why": "" }],
  "threads": [{ "parties": ["id", "id"], "text": "", "knowers": null, "locked": false, "lockLabel": "", "why": "" }],
  "why": "one line" }`;

async function applyWebSeed({ host, m, proposal, items, opts }) {
    const restore = snapshotMemKeys(m, ['cast', 'threads', 'networks', 'groups', 'phones', 'setupSteps']);
    const warnings = [];
    const appliedCount = applyCastAndWebToMem(host, m, items, warnings);
    const step = normalizeSetupStep(opts?.setupStep || proposal?.meta?.setupStep || proposal?.meta?.step);
    if (appliedCount > 0 && step) markSetupStep(m, step);
    finish(host, { save: true, rebuild: true, inject: true, popout: true });
    return { ok: true, appliedCount, warnings, undo: () => { restore(); finish(host, { save: true, rebuild: true, inject: true, popout: true }); }, undoLabel: 'Relationship web seed' };
}

export function proposeWebSeed(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const focusRaw = Array.isArray(o.ids) ? o.ids : [o.a, o.b, o.charId].filter(Boolean);
    return runProposal(host, {
        kind: 'webSeed', callKind: 'profiles', title: 'Seed Relationship Web',
        defaultSources: ['card', 'persona', 'lore', 'messages', 'cast'], maxTokens: 1800,
        buildPrompt: ({ m, collected }) => {
            const focusIds = [...new Set(focusRaw.map(x => resolveCastId(host, m, x)).filter(Boolean))];
            const castIds = Object.keys(m.cast || {}).filter(id => isSafeKey(id) && m.cast[id] && !m.cast[id].pending);
            if (castIds.length < 2) return { error: 'Add at least two cast members before seeding the Relationship Web.' };
            const scope = focusIds.length ? `FOCUS ONLY ON: ${focusIds.join(', ')}` : `CAST IDS: ${castIds.join(', ')}`;
            const parts = [
                o.includeFeelings !== false ? 'feelings' : '',
                o.includeKnows !== false ? 'knows' : '',
                o.includeThreads !== false ? 'threads' : '',
            ].filter(Boolean).join(', ');
            return {
                system: WEB_SEED_SYSTEM,
                user: `${scope}\nINCLUDE: ${parts || 'feelings, knows, threads'}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                meta: { focusIds },
            };
        },
        parse: ({ json, m, built }) => {
            const filtered = {
                feelings: o.includeFeelings === false ? [] : json.feelings,
                knows: o.includeKnows === false ? [] : json.knows,
                threads: o.includeThreads === false ? [] : json.threads,
                relationships: o.includeFeelings === false ? [] : json.relationships,
            };
            return { items: parseWebItems(host, m, filtered, { focusIds: built.meta.focusIds }), why: str(json.why, 240) };
        },
        apply: applyWebSeed,
    }, opts);
}

/* ------------------------------------------------------------------ 4. networksGroups */

const NET_GROUP_SYSTEM = `You suggest networks (social circles, factions, workplaces, families) and group chats for an interactive story's phone simulation.
Network types: ${NETWORK_TYPES.join('|')}.
Group vibes: ${GROUP_VIBES.map(x => x[0]).join('|')}.
Reuse existing cast IDs for members; avoid duplicating existing networks or group chats.
Reply with ONLY JSON:
{ "networks": [{ "id": "slug", "name": "", "type": "other", "about": "", "color": "#hex", "members": [{ "id": "castId", "role": "" }], "why": "" }],
  "groups": [{ "name": "", "members": ["castId"], "vibe": "friends", "desc": "", "rules": "", "icon": "one emoji", "network": "optional network id", "why": "" }],
  "why": "one line" }`;

function parseSocialItems(m, j, { includeNpcs = false, host = null } = {}) {
    const items = [];
    if (includeNpcs) {
        const rawEntities = (Array.isArray(j.entities) ? j.entities : []).map(x => (isPlain(x) ? Object.assign({}, x, { kind: 'entity' }) : x));
        const rawNpcs = [...(Array.isArray(j.npcs) ? j.npcs : []), ...rawEntities, ...(Array.isArray(j.contacts) ? j.contacts : [])];
        const seen = new Set();
        for (const x of rawNpcs) {
            const npc = normalizeNpcInput(x, { allowCharacter: false });
            if (!npc || seen.has(npc.id)) continue;
            seen.add(npc.id);
            const ex = findExistingCastForNpc(host, m, npc);
            const exHid = isHiddenMysteryChar(ex);
            items.push({
                id: `npc:${npc.id}`, key: `npc:${npc.id}`,
                label: `${npc.emoji} ${npc.name} (${npc.kind})`,
                type: 'npc', group: npc.kind === 'entity' ? 'Entities' : 'Starter NPCs',
                now: ex ? { id: ex.id, name: ex.name, kind: kindOf(ex), role: exHid ? '' : (ex.role || ''), area: exHid ? '' : (ex.area || ''), bio: exHid ? '' : (ex.bio || '') } : null,
                proposed: npc,
                checked: !ex,
                disabled: exHid,
                reason: cleanOut(x.why || x.reason, 200),
            });
        }
    }
    const exNets = new Map((m.networks || []).filter(Boolean).map(n => [n.id, n]));
    for (const x of Array.isArray(j.networks) ? j.networks : []) {
        const net = normalizeNetworkInput(x);
        if (!net) continue;
        const ex = exNets.get(net.id) || null;
        items.push({
            id: `net:${net.id}`, key: `net:${net.id}`, label: net.name,
            type: 'network', group: 'Networks',
            now: ex ? { id: ex.id, name: ex.name, type: ex.type, about: ex.about, color: ex.color } : null,
            proposed: net, checked: !ex,
            options: NETWORK_TYPES,
            reason: str(x.why || x.reason, 200),
        });
    }
    const exGrps = new Map((m.groups || []).filter(g => g && g.name).map(g => [String(g.name).toLowerCase(), g]));
    for (const x of Array.isArray(j.groups) ? j.groups : []) {
        const grp = normalizeGroupInput(x);
        if (!grp) continue;
        const ex = exGrps.get(grp.name.toLowerCase()) || null;
        items.push({
            id: `grp:${slug(grp.name) || grp.name}`, key: `grp:${grp.name}`, label: `${grp.icon} ${grp.name}`,
            type: 'group', group: 'Group chats',
            now: ex ? { name: ex.name, members: ex.members || [], vibe: ex.vibe || '', desc: ex.desc || '', icon: ex.icon || '' } : null,
            proposed: grp, checked: !ex,
            options: GROUP_VIBES,
            reason: str(x.why || x.reason, 200),
        });
    }
    return items;
}

async function applySocial({ host, m, proposal, items, opts }) {
    const restore = snapshotMemKeys(m, ['cast', 'networks', 'groups', 'phones', 'setupSteps']);
    const warnings = [];
    const appliedCount = applySocialToMem(host, m, items, warnings);
    const step = normalizeSetupStep(opts?.setupStep || proposal?.meta?.setupStep);
    if (appliedCount > 0 && step) markSetupStep(m, step);
    finish(host, { save: true, rebuild: true, inject: true, popout: true });
    return { ok: true, appliedCount, warnings, undo: () => { restore(); finish(host, { save: true, rebuild: true, inject: true, popout: true }); }, undoLabel: 'Networks, groups & contacts' };
}

export function proposeNetworksGroups(host, opts = {}) {
    return runProposal(host, {
        kind: 'networksGroups', callKind: 'profiles', title: 'Networks & group chats',
        defaultSources: ['card', 'lore', 'world', 'cast', 'messages'], maxTokens: 1400,
        buildPrompt: ({ collected, opts: o }) => ({
            system: NET_GROUP_SYSTEM,
            user: `${dirLine(o).trim()}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`.trim(),
        }),
        parse: ({ json, m }) => ({ items: parseSocialItems(m, json, { includeNpcs: false }), why: str(json.why, 240) }),
        apply: applySocial,
    }, opts);
}

/* ------------------------------------------------------------------ 5. castScan, profileFill & batchProfiles */

const CAST_SCAN_SYSTEM = `You detect characters, NPCs, and organisations for a story's phone simulation from the provided sources (character card, user persona, active lorebooks, and chat), plus their initial relationships and Relationship Web (full 0..100 scale, NOT clamped to 50/50/0).
Reuse existing cast IDs when a name matches. Do not invent secret real names.
Reply with ONLY JSON:
{ "cast": [{ "id": "lowercase", "name": "", "handle": "", "kind": "character|npc|entity", "hasPhone": true, "emoji": "one emoji", "bio": "", "texting": "", "role": "", "places": "", "area": "", "aliases": [], "entity": { "type": "", "reach": "", "style": "", "topics": "" }, "why": "" }],
  "relationships": [{ "a": "id", "b": "id", "type": "what b is to a" }],
  "feelings": [{ "a": "id", "b": "id", "trust": 0-100, "warmth": 0-100, "tension": 0-100, "rel": "", "why": "" }],
  "knows": [{ "a": "id", "b": "id", "text": "", "with": [], "from": "" }],
  "threads": [{ "parties": ["id", "id"], "text": "", "locked": false, "lockLabel": "" }],
  "why": "one line" }`;

function parseCastScanItems(host, m, j, { includeWeb = true } = {}) {
    const items = [];
    const newIds = new Set();
    const blocked = new Set(Array.isArray(m.blocked) ? m.blocked : []);
    for (const x of Array.isArray(j.cast) ? j.cast : []) {
        const npc = normalizeNpcInput(x, { allowCharacter: true });
        if (!npc || newIds.has(npc.id)) continue;
        newIds.add(npc.id);
        const ex = findExistingCastForNpc(host, m, npc);
        const exHid = isHiddenMysteryChar(ex);
        const isBlocked = blocked.has(npc.id) || !!(ex && blocked.has(ex.id));
        items.push({
            id: `cast:${npc.id}`, key: `cast:${npc.id}`,
            label: `${npc.emoji} ${npc.name}`,
            type: 'npc', group: 'Cast',
            now: ex ? { id: ex.id, name: ex.name, kind: kindOf(ex), role: exHid ? '' : (ex.role || ''), bio: exHid ? '' : (ex.bio || '') } : null,
            proposed: npc,
            checked: !ex && !isBlocked,
            disabled: exHid,
            reason: cleanOut(x.why || x.reason, 200),
            meta: { isNew: !ex, existingId: ex ? ex.id : '', blocked: isBlocked, isMystery: !!(ex && kindOf(ex) === 'mystery') },
        });
    }
    if (includeWeb) {
        items.push(...parseWebItems(host, m, j, { allowNewIds: newIds }));
    } else if (Array.isArray(j.relationships)) {
        items.push(...parseWebItems(host, m, { relationships: j.relationships }, { allowNewIds: newIds }));
    }
    return items;
}

async function applyCastScan({ host, m, proposal, items, opts }) {
    const restore = snapshotMemKeys(m, ['cast', 'threads', 'networks', 'groups', 'phones', 'setupSteps']);
    const warnings = [];
    const source = opts?.source === 'ai' ? 'ai' : 'user';
    const appliedCount = applyCastAndWebToMem(host, m, items, warnings, { source });
    const step = normalizeSetupStep(opts?.setupStep || proposal?.meta?.setupStep);
    if (appliedCount > 0 && step) markSetupStep(m, step);
    finish(host, { save: true, rebuild: true, inject: true, popout: true, decorate: true });
    return { ok: true, appliedCount, warnings, undo: () => { restore(); finish(host, { save: true, rebuild: true, inject: true, popout: true, decorate: true }); }, undoLabel: 'Cast & initial web' };
}

export function proposeCastScan(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    return runProposal(host, {
        kind: 'castScan', callKind: 'scan', title: 'Detect cast',
        defaultSources: ['card', 'persona', 'lore', 'messages', 'world'], maxTokens: 2500,
        buildPrompt: ({ m, collected }) => {
            const existing = Object.values(m.cast || {}).filter(c => c && c.id).map(c => `${c.id} (${c.name || c.id}, ${kindOf(c)})`).join(', ') || '(none)';
            return {
                system: CAST_SCAN_SYSTEM,
                user: `EXISTING CAST: ${existing}\nINCLUDE WEB: ${o.includeWeb === false ? 'no (cast and relationships only)' : 'yes'}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
            };
        },
        parse: ({ json, m }) => ({ items: parseCastScanItems(host, m, json, { includeWeb: o.includeWeb !== false }), why: str(json.why, 240) }),
        apply: applyCastScan,
    }, opts);
}

export async function scanCastWith(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const res = await proposeCastScan(host, Object.assign({ includeWeb: o.includeWeb ?? false }, o));
    if (o.proposeOnly || o.estimateOnly || o.dryRun) return res;
    if (!res.ok) {
        if (!res.aborted) toast(host, 'error', res.error || 'Scan failed.', 'Phone Sim: scan failed');
        return res;
    }
    const applied = await applyProposal(host, res.proposal, null, { source: 'ai' });
    if (!applied.ok) {
        if (!applied.aborted) toast(host, 'error', applied.error || 'Could not apply scan results.', 'Phone Sim: scan failed');
        return Object.assign({}, res, { ok: false, error: applied.error || 'Could not apply scan results.', aborted: !!applied.aborted, applied });
    }
    toast(host, 'success', `${applied.appliedCount} cast/relationship item${applied.appliedCount === 1 ? '' : 's'} applied.`);
    return Object.assign({}, res, { applied });
}

function buildProfileCurrentJson(c, wantSecrets, m = null, s = null, { includeNarrative = false, includeTags = true, scrubFn = null } = {}) {
    const out = {};
    const fullCast = (m && isPlain(m.cast)) ? m.cast : (c && c.id ? { [c.id]: c } : {});
    let scrubMem = m && isPlain(m.cast) ? m : { cast: fullCast };
    if (wantSecrets && c && c.id) {
        const otherCast = {};
        for (const [k, ch] of Object.entries(fullCast)) {
            if (!isSafeKey(k) || !ch) continue;
            if (k === c.id) {
                if (isHiddenMysteryChar(ch)) otherCast[k] = ch;
                continue;
            }
            otherCast[k] = ch;
        }
        scrubMem = { cast: otherCast };
    }
    const guardPremise = includeNarrative && !wantSecrets && !!m;
    const hasPremise = txt => {
        if (!guardPremise || typeof txt !== 'string' || !txt) return false;
        if (containsArcPremise(m, txt)) return true;
        const stripped = NH.stripHiddenBlocks(txt, { preserveNewlines: true });
        return stripped !== txt && containsArcPremise(m, stripped);
    };
    const scrub = txt => {
        const base = guardPremise ? NH.stripHiddenBlocks(String(txt), { preserveNewlines: true }) : String(txt);
        let res = maskSensitiveText(base, scrubMem, s, { allowSecrets: false, allowHiddenMystery: false }).text;
        if (typeof scrubFn === 'function') res = String(scrubFn(res, s) ?? '');
        return res;
    };
    const scrubVal = v => {
        if (v == null) return v;
        if (typeof v === 'string') return scrub(v);
        if (Array.isArray(v)) return v.map(scrubVal);
        if (isPlain(v)) {
            const copy = {};
            for (const [pk, pv] of Object.entries(v)) if (isSafeKey(pk)) copy[pk] = scrubVal(pv);
            return copy;
        }
        return v;
    };
    const fieldList = includeNarrative ? ALL_FILL_FIELDS : FILL_FIELDS;
    const maskedNarr = includeNarrative && NH.isNarrativeMasked(c, { id: c && c.id });
    const hideTxt = isHideFromMeChar(c);
    for (const [k] of fieldList) {
        if ((k === 'secret' || k === 'secrets') && !wantSecrets) continue;
        if (k === 'tags' && !includeTags) continue;
        if (k === 'texting' && hideTxt) continue;
        if (maskedNarr && NARRATIVE_KEY_SET.has(k)) continue;
        let v = readProfileField(c, k);
        if (k === 'aliases' && !wantSecrets && Array.isArray(v)) {
            v = v.filter(a => !hasAnySecretName(fullCast, c, a));
        }
        if (k === 'tags' && includeNarrative && !wantSecrets && typeof v === 'string') {
            v = stripSpoilerTags(NH.stripHiddenBlocks(v));
        }
        if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
        if (k === 'beliefs') {
            const bl = [];
            for (const b of v) {
                const rawB = (b.wrong ? '(mistaken) ' : '') + b.text;
                if (hasPremise(rawB)) continue;
                const scB = scrub(rawB);
                if (guardPremise && containsArcPremise(m, scB)) continue;
                bl.push(scB);
            }
            if (bl.length) out[k] = bl;
        } else if (typeof v === 'string') {
            if (hasPremise(v)) continue;
            const scV = scrub(v);
            if (guardPremise && containsArcPremise(m, scV)) continue;
            if (scV !== '') out[k] = scV;
        } else {
            out[k] = scrubVal(v);
        }
    }
    return JSON.stringify(out);
}

async function applyProfileFill({ host, m, proposal, items, opts }) {
    const M = getMemoryStore(host);
    const restore = snapshotMemKeys(m, ['cast', 'networks', 'groups', 'setupSteps']);
    const byChar = new Map();
    for (const it of items) {
        const cid = String(it.meta?.charId || proposal.meta?.charId || '').trim();
        const field = String(it.meta?.field || it.key).trim();
        if (!isSafeKey(cid) || !hasOwn(m.cast, cid) || !FILL_FIELD_MAP.has(field)) continue;
        if (!byChar.has(cid)) byChar.set(cid, {});
        byChar.get(cid)[field] = it.proposed;
    }
    let appliedCount = 0;
    const warnings = [];
    const s = getSettings(host);
    const scrub = makeDualScrub(host);
    const narrativeMode = !!(proposal?.meta?.hasNarrative || proposal?.meta?.narrativeMode || opts?.narrativeMode === true);
    const respectPins = (opts && opts.overwritePinned === true)
        ? false
        : (opts && typeof opts.respectPins === 'boolean' ? opts.respectPins : !!proposal?.meta?.respectPins);
    for (const [cid, vals] of byChar.entries()) {
        const c = m.cast[cid];
        const n = applyProfileFields(M, c, vals, { settings: s, scrub, warnings, narrativeMode, respectPins });
        if (n > 0) { c.locked = true; appliedCount += n; }
    }
    const step = normalizeSetupStep(opts?.setupStep || proposal?.meta?.setupStep || proposal?.meta?.step);
    if (appliedCount > 0 && step) markSetupStep(m, step);
    finish(host, { save: true, rebuild: true, inject: true, popout: true });
    return {
        ok: true, appliedCount,
        ...(warnings.length ? { warnings } : {}),
        undo: () => { restore(); finish(host, { save: true, rebuild: true, inject: true, popout: true }); },
        undoLabel: byChar.size === 1 ? `Profile fill: ${nameOf(host, m, [...byChar.keys()][0])}` : `Batch profile fill (${byChar.size} profiles)`,
    };
}

export function proposeProfileFill(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const id = String(o.charId || o.id || '').trim();
    const hasExplicitFields = Array.isArray(o.fields);
    const reqFields = (hasExplicitFields ? o.fields : FILL_FIELDS.map(f => f[0])).filter(k => FILL_FIELD_MAP.has(k));
    if (hasExplicitFields && !reqFields.length) {
        return Promise.resolve({ ok: false, proposal: null, error: 'No valid profile fields selected.', aborted: false });
    }
    const m0 = getMem(host);
    const c0 = m0 && m0.cast && hasOwn(m0.cast, id) ? m0.cast[id] : null;
    const isHiddenMy = isHiddenMysteryChar(c0);
    const isHiddenChar = isHiddenMy || isHideFromMeChar(c0);
    const explicitNarrMode = o.narrativeMode === true;
    const hasNarrative = explicitNarrMode || reqFields.some(k => NARRATIVE_KEY_SET.has(k));
    const respectPins = hasNarrative && o.respectPins === true && o.overwritePinned !== true;
    const filterFieldsFor = (c, hidNow) => {
        const maskedNarr = NH.isNarrativeMasked(c, { id });
        const hideTxt = isHideFromMeChar(c) || (hasNarrative && isHiddenForNarrTexting(c));
        return reqFields.filter(k => {
            if (hidNow && (k === 'secret' || k === 'secrets')) return false;
            if (maskedNarr && NARRATIVE_KEY_SET.has(k)) return false;
            if (k === 'texting' && hideTxt) return false;
            if (respectPins && (NARRATIVE_KEY_SET.has(k) || k === 'texting') && isNarrativeFieldPinned(c, k)) return false;
            return true;
        });
    };
    if (c0 && !filterFieldsFor(c0, isHiddenMy).length) {
        const err = hasNarrative && (NH.isNarrativeMasked(c0, { id }) || isHiddenForNarrTexting(c0))
            ? 'Narrative voice fields are unavailable for this profile.'
            : (isHiddenMy ? 'No fillable profile fields selected for this hidden mystery profile.' : 'No eligible, unpinned profile fields selected for this profile.');
        return Promise.resolve({ ok: false, proposal: null, error: err, aborted: false });
    }
    const wantSecrets = !isHiddenMy && (reqFields.includes('secret') || reqFields.includes('secrets'));
    const redactLog = wantSecrets || isHiddenChar || !!o.redactLog;
    const s0 = getSettings(host);
    const dualScrub = makeDualScrub(host);
    const tagsExplicit = isTagsExplicit(o);
    const fillMsgs = s0?.outreach?.fillMessages != null ? Math.max(0, Number(s0.outreach.fillMessages) || 0) : 20;
    const runOpts = isHiddenMy ? Object.assign({}, o, { includeSecrets: false, includeHiddenMystery: false }) : o;
    const sourceOpts = { charId: id, filterLoreByChar: true, maxMessages: o.maxMessages ?? fillMsgs, worldUse: 'texts' };
    if (o.loreEntryCap != null) sourceOpts.loreEntryCap = o.loreEntryCap;
    else if (hasNarrative) sourceOpts.loreEntryCap = NH.NARRATIVE_LORE_ENTRY_CAP;
    const defaultSources = (isBunnyEnabled(s0) || tagsExplicit) ? ['card', 'lore', 'world', 'tags'] : ['card', 'lore', 'world'];

    return runProposal(host, {
        kind: 'profileFill', callKind: 'profiles', title: `AI fill: ${(c0 && c0.name) || id}`,
        defaultSources,
        maxTokens: hasNarrative ? 1800 : 1400,
        redactLog,
        includeSecrets: wantSecrets,
        sourceOpts,
        buildPrompt: ({ m, s, collected }) => {
            const c = m.cast && hasOwn(m.cast, id) ? m.cast[id] : null;
            if (!c) return { error: `Profile "${id}" not found.` };
            const hidNow = isHiddenMy || isHiddenMysteryChar(c);
            const hidAnyNow = hidNow || isHideFromMeChar(c);
            const fields = filterFieldsFor(c, hidNow);
            if (!fields.length) return { error: hidNow ? 'No fillable profile fields selected for this hidden mystery profile.' : 'No fillable profile fields selected for this profile.' };
            const hasNarrNow = explicitNarrMode || fields.some(k => NARRATIVE_KEY_SET.has(k));
            const cur = buildProfileCurrentJson(c, wantSecrets && !hidNow, m, s, {
                includeNarrative: hasNarrNow,
                includeTags: !hasNarrNow || isBunnyEnabled(s) || tagsExplicit,
                scrubFn: dualScrub,
            });
            const maskPub = txt => maskSensitiveText(txt, m, s, { allowSecrets: false, allowHiddenMystery: false }).text;
            const taken = Object.values(m.cast).filter(x => x && x.id !== id && bubblesOf(x)).map(x => `${x.id} ${bubblesOf(x).own}`).join(', ');
            const others = maskPub(Object.values(m.cast).filter(x => x && x.id !== id).map(x => `${x.id} (${x.name || x.id}, ${kindOf(x)})`).join(', ')) || 'none';
            const nets = maskPub((m.networks || []).map(n => `${n.id} (${n.name})`).join(', ')) || 'none';
            const distinctCue = hasNarrNow ? buildNarrativeDistinctnessCue(m, [id], s, dualScrub) : '';
            const meta = hasNarrNow
                ? Object.assign({ charId: id, fields, hasNarrative: true }, explicitNarrMode ? { narrativeMode: true } : {}, respectPins ? { respectPins: true } : {})
                : { charId: id, fields };
            return {
                system: P.PROFILE_FILL_SYSTEM + PROFILE_FILL_EXTRA_SYSTEM + (hasNarrNow ? NARRATIVE_FILL_EXTRA_SYSTEM : ''),
                user: `PROFILE: ${id}\nCURRENT VALUES: ${cur}\nFIELDS TO FILL: ${fields.join(', ')}\nEXISTING NETWORKS: ${nets}\nOTHER PEOPLE: ${others}\n${distinctCue}${taken ? `OTHER PEOPLE'S BUBBLE COLOURS: ${taken}\n` : ''}${dirLine(o).trim() ? dirLine(o).trim() + '\n' : ''}\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                redactLog: redactLog || hidAnyNow,
                callOpts: { noNames: true },
                meta,
            };
        },
        parse: ({ json, m, built }) => {
            const c = m.cast && hasOwn(m.cast, id) ? m.cast[id] : null;
            if (!c) return { error: `Profile "${id}" not found.`, redacted: redactLog };
            const M = getMemoryStore(host);
            const sNow = getSettings(host);
            const hasNarrNow = !!built.meta.hasNarrative;
            const allowed = new Set(built.meta.fields);
            const rawF = isPlain(json.fields) ? json.fields : {};
            const unsure = new Set(Array.isArray(json.unsure) ? json.unsure.map(String) : []);
            const items = [];
            const warnings = [];
            const omitted = [];
            for (const [k, v] of Object.entries(rawF)) {
                if (!allowed.has(k) || v == null) continue;
                const it = profileFieldToItem(c, k, v, { M, m, s: sNow, scrub: dualScrub, guess: unsure.has(k), hasNarrative: hasNarrNow, warnings, omitted });
                if (it) items.push(it);
            }
            const meta = hasNarrNow
                ? Object.assign({ charId: id, unsure: [...unsure], hasNarrative: true, omitted }, explicitNarrMode ? { narrativeMode: true } : {}, respectPins ? { respectPins: true } : {})
                : { charId: id, unsure: [...unsure] };
            return { items, why: cleanOut(json.why, 240), warnings, meta, redacted: redactLog || isHideFromMeChar(c) };
        },
        apply: applyProfileFill,
    }, runOpts);
}

/** Backward-compatible `fillProfile(id, opts)` wrapper returning `{ fields, unsure, why }` (or proposal when `proposeOnly`). */
export async function fillProfileWith(host, id, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const m = getMem(host);
    const c = m && m.cast && hasOwn(m.cast, id) ? m.cast[id] : null;
    if (!c) return null;
    if (o.proposeOnly || o.estimateOnly || o.dryRun) {
        return proposeProfileFill(host, Object.assign({}, o, { id, charId: id }));
    }
    const t = toast(host, 'info', `Reading the story for ${c.name || id}…`, 'Phone Sim', { timeOut: 0 });
    try {
        const res = await proposeProfileFill(host, Object.assign({}, o, { id, charId: id }));
        if (!res.ok || !res.proposal) {
            if (!res.aborted) toast(host, 'error', res.error || 'AI fill failed.', 'Phone Sim: AI fill failed');
            return null;
        }
        const fields = {};
        for (const it of res.proposal.items) fields[it.key] = cloneSanitized(it.proposed);
        return {
            fields,
            unsure: res.proposal.meta?.unsure || [],
            why: res.proposal.why || '',
            warnings: res.proposal.warnings || [],
            omitted: res.proposal.meta?.omitted || [],
            proposal: res.proposal,
        };
    } finally {
        clearToast(host, t);
    }
}

const BATCH_PROFILE_SYSTEM = `You fill requested profile fields for MULTIPLE characters in one compact JSON response.
${PROFILE_FILL_EXTRA_SYSTEM}
Reply with ONLY JSON: { "profiles": { "<charId>": { "fields": { ... }, "unsure": ["..."], "why": "" } }, "why": "one line" }`;

function mergeBatchSources(accMap, rows) {
    for (const row of Array.isArray(rows) ? rows : []) {
        if (!isPlain(row) || !row.id) continue;
        const prev = accMap.get(row.id);
        if (!prev) {
            accMap.set(row.id, Object.assign({}, row));
        } else {
            const containsSecret = !!(prev.containsSecret || row.containsSecret);
            accMap.set(row.id, {
                id: row.id,
                label: prev.label || row.label || row.id,
                available: !!(prev.available || row.available),
                chars: Math.max(Number(prev.chars) || 0, Number(row.chars) || 0),
                tokens: Math.max(Number(prev.tokens) || 0, Number(row.tokens) || 0),
                snippet: containsSecret ? HIDDEN_PLACEHOLDER : (prev.snippet || row.snippet || ''),
                count: Math.max(Number(prev.count) || 0, Number(row.count) || 0),
                selected: !!(prev.selected || row.selected),
                redacted: !!(prev.redacted || row.redacted),
                containsSecret,
            });
        }
    }
}

export async function proposeBatchProfiles(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const snap = hostSnapshot(host);
    const m = snap.m;
    if (!m) return { ok: false, proposal: null, error: 'No active chat.', aborted: false };
    if (Array.isArray(o.ids) && o.ids.length === 0) {
        return { ok: false, proposal: null, error: 'No characters selected.', aborted: false };
    }
    const rawIds = Array.isArray(o.ids)
        ? o.ids
        : Object.keys(m.cast || {}).filter(id => isSafeKey(id) && m.cast[id] && !m.cast[id].pending);
    const ids = [...new Set(rawIds.map(x => resolveCastId(host, m, x)).filter(Boolean))].slice(0, 20);
    if (!ids.length) return { ok: false, proposal: null, error: 'No matching cast profiles selected.', aborted: false };
    const hasExplicitFields = Array.isArray(o.fields);
    const reqFields = (hasExplicitFields ? o.fields : ['bio', 'texting', 'role', 'places', 'area', 'emoji', 'activity', 'bubbles']).filter(k => FILL_FIELD_MAP.has(k));
    if (hasExplicitFields && !reqFields.length) {
        return { ok: false, proposal: null, error: 'No valid profile fields selected.', aborted: false };
    }
    const mode = o.mode === 'compact' ? 'compact' : 'per-char';
    const anyHiddenMy = ids.some(id => isHiddenMysteryChar(m.cast[id]));
    const allHiddenMy = ids.every(id => isHiddenMysteryChar(m.cast[id]));
    const wantSecrets = !allHiddenMy && (reqFields.includes('secret') || reqFields.includes('secrets'));
    const effFields = allHiddenMy ? reqFields.filter(k => k !== 'secret' && k !== 'secrets') : reqFields;
    if (!effFields.length) {
        return { ok: false, proposal: null, error: 'No fillable profile fields selected for hidden mystery profiles.', aborted: false };
    }

    const explicitNarrMode = o.narrativeMode === true;
    const hasNarrative = explicitNarrMode || effFields.some(k => NARRATIVE_KEY_SET.has(k));
    const respectPins = hasNarrative && o.respectPins !== false && o.overwritePinned !== true;
    const dualScrub = makeDualScrub(host);
    const s0 = getSettings(host);
    const tagsExplicit = isTagsExplicit(o);
    const fieldsForChar = (c, cid) => {
        const masked = NH.isNarrativeMasked(c, { id: cid });
        const hid = isHiddenMysteryChar(c);
        const hideTxt = isHideFromMeChar(c) || (hasNarrative && isHiddenForNarrTexting(c));
        return effFields.filter(k => {
            if (hid && (k === 'secret' || k === 'secrets')) return false;
            if (k === 'texting' && hideTxt) return false;
            if (hasNarrative && masked && NARRATIVE_KEY_SET.has(k)) return false;
            if (respectPins && (NARRATIVE_KEY_SET.has(k) || k === 'texting') && isNarrativeFieldPinned(c, k)) return false;
            return true;
        });
    };
    const eligibleIds = ids.filter(id => m.cast && hasOwn(m.cast, id) && m.cast[id] && fieldsForChar(m.cast[id], id).length > 0);

    if (mode === 'compact') {
        if (!eligibleIds.length) {
            return { ok: false, proposal: null, error: hasNarrative ? 'No eligible, unpinned profile fields to fill.' : 'No fillable profile fields selected.', aborted: false };
        }
        const cAnyHidden = eligibleIds.some(id => isHiddenMysteryChar(m.cast[id]) || isHideFromMeChar(m.cast[id]));
        const cAllHiddenMy = eligibleIds.every(id => isHiddenMysteryChar(m.cast[id]));
        const cWantSecrets = !cAllHiddenMy && wantSecrets;
        const redactLog = cWantSecrets || cAnyHidden || !!o.redactLog;
        const runOpts = cAllHiddenMy ? Object.assign({}, o, { includeSecrets: false, includeHiddenMystery: false }) : o;
        const compactSrcOpts = { charIds: eligibleIds };
        if (o.loreEntryCap != null) compactSrcOpts.loreEntryCap = o.loreEntryCap;
        else if (hasNarrative) compactSrcOpts.loreEntryCap = NH.NARRATIVE_LORE_ENTRY_CAP;
        const narrDefaultSources = (isBunnyEnabled(s0) || tagsExplicit) ? ['card', 'lore', 'world', 'tags'] : ['card', 'lore', 'world'];
        return runProposal(host, {
            kind: 'batchProfiles', callKind: 'profiles', title: `Batch profile fill (${eligibleIds.length})`,
            defaultSources: hasNarrative ? narrDefaultSources : ['card', 'persona', 'lore', 'world', 'messages'],
            maxTokens: Math.min(4000, Math.max(1200, eligibleIds.length * (hasNarrative ? 700 : 450))),
            redactLog, includeSecrets: cWantSecrets,
            sourceOpts: compactSrcOpts,
            buildPrompt: ({ m: curM, s, collected }) => {
                const liveIds = eligibleIds.filter(id => curM.cast && hasOwn(curM.cast, id) && curM.cast[id] && fieldsForChar(curM.cast[id], id).length > 0);
                if (!liveIds.length) return { error: hasNarrative ? 'No eligible, unpinned profile fields to fill.' : 'No matching cast profiles found.' };
                const includeTags = !hasNarrative || isBunnyEnabled(s) || tagsExplicit;
                const rows = liveIds.map(id => {
                    const c = curM.cast[id];
                    const hid = isHiddenMysteryChar(c);
                    const safeNm = maskSensitiveText(c.name || id, curM, s, { allowSecrets: false, allowHiddenMystery: false }).text;
                    const cfList = fieldsForChar(c, id);
                    const cf = (hasNarrative || cfList.length !== effFields.length) ? ` [fill: ${cfList.join(', ')}]` : '';
                    return `- ${id} (${safeNm}, ${kindOf(c)})${cf}: ${buildProfileCurrentJson(c, cWantSecrets && !hid, curM, s, { includeNarrative: hasNarrative, includeTags, scrubFn: dualScrub })}`;
                }).join('\n');
                const distinctCue = hasNarrative ? `\n${buildNarrativeDistinctnessCue(curM, liveIds, s, dualScrub).trimEnd()}` : '';
                return {
                    system: BATCH_PROFILE_SYSTEM + (hasNarrative ? NARRATIVE_FILL_EXTRA_SYSTEM : ''),
                    user: `PROFILES:\n${rows}\nFIELDS TO FILL: ${effFields.join(', ')}${distinctCue}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                    calls: 1, redactLog, callOpts: { noNames: true },
                    meta: hasNarrative
                        ? Object.assign({ ids: liveIds, fields: effFields, mode, hasNarrative: true, respectPins }, explicitNarrMode ? { narrativeMode: true } : {})
                        : { ids: liveIds, fields: effFields, mode },
                };
            },
            parse: ({ json, m: curM, built }) => {
                const M = getMemoryStore(host);
                const sNow = getSettings(host);
                const profs = isPlain(json.profiles) ? json.profiles : {};
                const items = [];
                const warnings = [];
                const omitted = [];
                const targetIds = Array.isArray(built.meta?.ids) ? built.meta.ids : eligibleIds;
                for (const id of targetIds) {
                    const c = curM.cast && hasOwn(curM.cast, id) ? curM.cast[id] : null;
                    const rec = hasOwn(profs, id) && isPlain(profs[id]) ? profs[id] : null;
                    if (!c || !rec) continue;
                    const rf = isPlain(rec.fields) ? rec.fields : rec;
                    const unsure = new Set(Array.isArray(rec.unsure) ? rec.unsure.map(String) : []);
                    const allowedForC = fieldsForChar(c, id);
                    const grpName = hasNarrative ? safeWarnName(c, id, curM, sNow, dualScrub) : (c.name || id);
                    for (const k of allowedForC) {
                        if (!hasOwn(rf, k) || rf[k] == null) continue;
                        const it = profileFieldToItem(c, k, rf[k], { M, m: curM, s: sNow, scrub: dualScrub, guess: unsure.has(k), prefix: id, group: grpName, hasNarrative, warnings, omitted });
                        if (it) items.push(it);
                    }
                }
                const meta = hasNarrative
                    ? Object.assign({ ids: targetIds, fields: effFields, mode, hasNarrative: true, respectPins, omitted }, explicitNarrMode ? { narrativeMode: true } : {})
                    : { ids: targetIds, fields: effFields, mode };
                return { items, why: cleanOut(json.why, 240), warnings, meta, redacted: redactLog };
            },
            apply: applyProfileFill,
        }, runOpts);
    }

    // per-char mode: accurate multi-call estimate & abort-on-chat-switch between calls
    const isPreviewOnly = !!(o.estimateOnly || o.dryRun);
    const items = [];
    const warnings = [];
    const omitted = [];
    const prompts = [];
    const srcMap = new Map();
    const estWarnings = [];
    let totalIn = 0; let totalOut = 0; let totalCost = 0; let totalChars = 0;
    let anyOverContext = false;
    const pAnyHidden = eligibleIds.some(id => isHiddenMysteryChar(m.cast[id]) || isHideFromMeChar(m.cast[id]));
    let anyRedacted = wantSecrets || (hasNarrative ? pAnyHidden : (anyHiddenMy || pAnyHidden)) || !!o.redactLog;
    let lastEst = null;
    let okCount = 0;
    for (const id of ids) {
        if (!snap.alive()) return { ok: false, proposal: null, error: 'Chat changed.', aborted: true };
        if (o.signal && o.signal.aborted) return { ok: false, proposal: null, error: 'Request cancelled.', aborted: true, cancelled: true };
        const c = m.cast && hasOwn(m.cast, id) ? m.cast[id] : null;
        if (!c) continue;
        const sNow = getSettings(host);
        const wName = safeWarnName(c, id, m, sNow, dualScrub);
        const charFields = fieldsForChar(c, id);
        if (!charFields.length) {
            warnings.push(`${wName}: skipped (ineligible or all requested fields are pinned).`);
            continue;
        }
        const charNarrMode = hasNarrative && (explicitNarrMode || charFields.includes('texting') || charFields.some(k => NARRATIVE_KEY_SET.has(k)));
        const callOpts = Object.assign({}, o, { id, charId: id, fields: charFields }, charNarrMode ? { narrativeMode: true } : {});
        if (isPreviewOnly) { callOpts.estimateOnly = true; callOpts.dryRun = !!o.dryRun; }
        const r = await proposeProfileFill(host, callOpts);
        if (r.aborted) return r;
        if (!snap.alive()) return { ok: false, proposal: null, error: 'Chat changed.', aborted: true };
        if (!r.ok) { warnings.push(`${hasNarrative ? wName : (c.name || id)}: ${r.error}`); continue; }
        okCount++;
        if (r.estimate) {
            totalIn += Number(r.estimate.inputTokens) || 0;
            totalOut += Number(r.estimate.outputTokens) || 0;
            totalCost += Number(r.estimate.cost) || 0;
            totalChars += Number(r.estimate.inputChars) || 0;
            if (r.estimate.overContext) anyOverContext = true;
            if (r.estimate.warning) estWarnings.push(r.estimate.warning);
            lastEst = r.estimate;
        }
        mergeBatchSources(srcMap, r.sources);
        if (r.proposal?.redacted || r.prompt?.redacted) anyRedacted = true;
        if (isPreviewOnly) {
            if (o.dryRun && r.prompt) prompts.push({ id, system: r.prompt.system, user: r.prompt.user, redacted: !!r.prompt.redacted });
        } else {
            if (Array.isArray(r.proposal.warnings)) {
                for (const w of r.proposal.warnings) warnings.push(`${wName}: ${w}`);
            }
            if (Array.isArray(r.proposal.meta?.omitted)) {
                for (const om of r.proposal.meta.omitted) omitted.push(om);
            }
            const grpName = hasNarrative ? wName : (c.name || id);
            for (const it of r.proposal.items) {
                items.push(Object.assign({}, it, { id: `${id}:${it.key}`, group: grpName, meta: Object.assign({}, it.meta, { charId: id, field: it.key }) }));
            }
        }
    }
    if (okCount === 0) {
        return {
            ok: false,
            proposal: null,
            error: warnings.join('; ') || 'All profile fills failed.',
            warnings,
            aborted: false,
        };
    }
    const estimate = lastEst ? Object.assign({}, lastEst, {
        inputTokens: totalIn,
        outputTokens: totalOut,
        totalTokens: totalIn + totalOut,
        inputChars: totalChars,
        perCallInputTokens: Math.round(totalIn / okCount),
        cost: totalCost,
        calls: okCount,
        overContext: anyOverContext,
        warning: [...new Set(estWarnings)].join(' '),
    }) : null;
    const meta = Object.assign(
        isPreviewOnly
            ? { ids, fields: effFields, mode, calls: okCount, estimateOnly: true, dryRun: !!o.dryRun }
            : { ids, fields: effFields, mode, calls: okCount },
        hasNarrative ? Object.assign({ hasNarrative: true, respectPins, omitted }, explicitNarrMode ? { narrativeMode: true } : {}) : {},
    );
    const proposal = normalizeProposal({
        kind: 'batchProfiles', callKind: 'profiles', title: `Batch profile fill (${ids.length})`,
        items, sources: [...srcMap.values()], estimate, warnings, redacted: anyRedacted,
        meta, chatEpoch: snap.epoch, chatId: snap.chatId,
    });
    bindProposalApplier(proposal, applyProfileFill);
    bindProposalMemory(proposal, m);
    if (isPreviewOnly) {
        const res = { ok: true, estimateOnly: true, dryRun: !!o.dryRun, estimate, sources: proposal.sources, proposal, aborted: false };
        if (o.dryRun) {
            res.prompt = {
                system: anyRedacted ? '[redacted]' : prompts.map(p => p.system).join('\n\n---\n\n'),
                user: anyRedacted ? '[redacted]' : prompts.map(p => `### ${p.id}\n${p.user}`).join('\n\n---\n\n'),
                redacted: anyRedacted,
                calls: prompts.map(p => ({
                    id: p.id,
                    system: (anyRedacted || p.redacted) ? '[redacted]' : p.system,
                    user: (anyRedacted || p.redacted) ? '[redacted]' : p.user,
                    redacted: anyRedacted || p.redacted,
                })),
            };
        }
        return res;
    }
    return { ok: true, proposal, estimate, sources: proposal.sources, aborted: false };
}

/* ------------------------------------------------------------------ 6. mystery */

const MYSTERY_CREATE_SYSTEM = `You design a compelling MYSTERY profile (an anonymous sender or hidden agent) for an interactive story's phone simulation.
Hint levels: ${HINT_LEVELS.map(([k, l]) => `${k} (${l})`).join(' | ')}.
- "linkedTo": an existing cast ID ONLY if making them an alter ego fits fairly, else "".
- "brief": strictly non-spoiler observable surface brief (voice/habits only; NEVER name linkedTo or truth).
- "bio": one-line public-facing description of the anonymous sender (NEVER spoil who they are).
Reply with ONLY JSON:
{ "id": "lowercase-slug", "name": "e.g. Unknown / Cipher", "handle": "", "emoji": "🎭", "bio": "",
  "mystery": { "linkedTo": "", "decide": "ai|me", "truth": "", "motive": "", "endgame": "", "knows": "", "voice": "", "hints": "subtle", "brief": "", "nextHint": "", "developEvery": 8 },
  "outreachPrompt": "one-line non-spoiler outreach hook", "why": "one line" }`;

function resolveMysteryLink(host, m, raw, selfId) {
    if (!raw) return '';
    const lid = resolveCastId(host, m, raw);
    const lc = lid && m && isPlain(m.cast) && hasOwn(m.cast, lid) ? m.cast[lid] : null;
    return (lc && lid !== selfId && ['character', 'npc'].includes(kindOf(lc))) ? lid : '';
}

async function applyMystery({ host, m, proposal, items, epoch, chatId }) {
    const M = getMemoryStore(host);
    const restore = snapshotMemKeys(m, ['cast', 'quests']);
    m.cast = isPlain(m.cast) ? m.cast : {};
    const warnings = [];
    const tokensToConsume = [];
    let appliedCount = 0;
    for (const it of items) {
        if (it.type !== 'mystery' || !isPlain(it.proposed)) continue;
        const p = it.proposed;
        const id = slug(it.meta?.charId || p.id || p.name || 'mystery');
        if (!isSafeKey(id)) continue;
        const rawMy = isPlain(p.mystery) ? p.mystery : p;
        const isSealed = !!(
            it.meta?.sealed
            || it.meta?.sealedToken
            || proposal?.meta?.hideFromMe
            || SEALED_MYSTERY_FIELDS.some(f => isSealedPlaceholder(rawMy[f]))
        );
        const sealed = it.meta?.sealedToken
            ? unsealPayload(it.meta.sealedToken, epoch, m, { chatId, kind: 'mystery', charId: id, consume: false })
            : null;
        if (isSealed && !sealed) {
            restore();
            return { ok: false, appliedCount: 0, warnings, error: 'Sealed mystery payload expired or does not match this chat. Generate a new proposal to apply.' };
        }

        const targetExistingId = (it.meta?.isUpdate && isSafeKey(it.meta?.charId))
            ? it.meta.charId
            : (isSafeKey(proposal?.meta?.charId) ? proposal.meta.charId : '');
        const seedName = cleanOut(p.name || id, 80) || id;
        const seedHandle = cleanOut(p.handle || seedName || id, 60) || id;
        const hitById = resolveCastId(host, m, id);
        const hitByName = resolveCastId(host, m, seedName);
        const hitByHandle = resolveCastId(host, m, seedHandle);
        const renamedHit = (isPlain(m.renamedIds) && hasOwn(m.renamedIds, id) && isSafeKey(m.renamedIds[id]) && hasOwn(m.cast, m.renamedIds[id]))
            ? m.renamedIds[id]
            : '';

        let ex = null;
        if (targetExistingId) {
            ex = hasOwn(m.cast, targetExistingId) ? m.cast[targetExistingId] : null;
            if (!ex) {
                restore();
                return { ok: false, appliedCount: 0, warnings, error: 'Target mystery profile not found.' };
            }
            if (kindOf(ex) !== 'mystery') {
                restore();
                return { ok: false, appliedCount: 0, warnings, error: 'Refused to overwrite a non-mystery cast profile.' };
            }
            if (id !== targetExistingId || (hitByName && hitByName !== targetExistingId) || (hitByHandle && hitByHandle !== targetExistingId)) {
                restore();
                return { ok: false, appliedCount: 0, warnings, error: 'Mystery id, name, or handle collides with another cast profile.' };
            }
        } else if (hitById || hitByName || hitByHandle || renamedHit) {
            restore();
            return { ok: false, appliedCount: 0, warnings, error: 'Mystery id, name, or handle collides with an existing cast profile.' };
        }

        const prevMy = (ex && isPlain(ex.mystery)) ? cloneSanitized(ex.mystery) : {};
        const prevArcId = String(prevMy.arcId || '');
        const prevUid = (ex && AM.isCharUid(ex.uid)) ? ex.uid : '';
        const cleanRawMy = cloneSanitized(rawMy);
        if (ex) {
            for (const pf of ['sent', 'log', 'candidates', 'leaning', 'revealed']) {
                if (hasOwn(prevMy, pf)) delete cleanRawMy[pf];
            }
            if (hasOwn(prevMy, 'clues') && (cleanRawMy.clues === undefined || cleanRawMy.clues === '' || (Array.isArray(cleanRawMy.clues) && !cleanRawMy.clues.length))) {
                delete cleanRawMy.clues;
            }
        }
        const merged = Object.assign(defaultMystery(), prevMy, cleanRawMy);
        const srRaw = it.meta?.sealedReplaced;
        const hasSr = Array.isArray(srRaw) || isPlain(srRaw);
        const replacedSet = new Set(
            Array.isArray(srRaw)
                ? srRaw.filter(x => typeof x === 'string')
                : (isPlain(srRaw) ? Object.keys(srRaw).filter(k => srRaw[k]) : []),
        );
        if (sealed) {
            for (const f of [...SEALED_MYSTERY_FIELDS, 'clues']) {
                const curVal = hasOwn(rawMy, f) ? rawMy[f] : undefined;
                const trimmed = typeof curVal === 'string' ? cleanOut(curVal, 600) : '';
                const hasExplicitVal = typeof curVal === 'string'
                    ? (trimmed !== '' && !isSealedPlaceholder(trimmed) && !isSealedPlaceholder(curVal))
                    : (Array.isArray(curVal) && curVal.length > 0);
                if (hasExplicitVal && (!hasSr || replacedSet.has(f))) {
                    merged[f] = typeof curVal === 'string' ? trimmed : cloneSanitized(curVal);
                } else if (sealed[f] !== undefined && sealed[f] !== '') {
                    merged[f] = sealed[f];
                } else if (hasOwn(prevMy, f)) {
                    merged[f] = cloneSanitized(prevMy[f]);
                } else if (sealed[f] !== undefined) {
                    merged[f] = sealed[f];
                }
            }
            tokensToConsume.push(it.meta.sealedToken);
        } else {
            for (const f of SEALED_MYSTERY_FIELDS) {
                if (isSealedPlaceholder(merged[f])) merged[f] = hasOwn(prevMy, f) ? cloneSanitized(prevMy[f]) : '';
                else if (typeof merged[f] === 'string') merged[f] = cleanOut(merged[f], 600);
            }
        }
        merged.voice = cleanOut(merged.voice, 200);
        merged.brief = cleanOut(merged.brief, 400);
        if (merged.linkedTo) merged.linkedTo = resolveMysteryLink(host, m, merged.linkedTo, id);
        if (!merged.linkedTo) merged.revealed = false;
        if (!HINT_LEVEL_SET.has(merged.hints)) merged.hints = 'subtle';
        merged.decide = merged.decide === 'me' ? 'me' : 'ai';
        merged.developEvery = clamp(merged.developEvery, 0, 100, 8);
        merged.hideFromMe = !!(merged.hideFromMe || it.meta?.hideFromMe || proposal?.meta?.hideFromMe || (prevMy.hideFromMe && !prevMy.revealed));
        if (!hasOwn(rawMy, 'arcId') && it.meta?.arcId) merged.arcId = str(it.meta.arcId, 80);
        else merged.arcId = str(merged.arcId, 80);

        const seed = {
            id,
            name: seedName,
            handle: seedHandle,
            emoji: sliceGraphemes(stripHiddenTags(String(p.emoji || '🎭')).trim(), 1) || '🎭',
            bio: cleanOut(p.bio, 300),
            kind: 'mystery',
            hasPhone: false,
        };
        const c = (M && typeof M.upsertChar === 'function')
            ? M.upsertChar(seed, 'user')
            : (m.cast[id] = Object.assign(m.cast[id] || { rel: {}, nick: {}, aliases: [] }, seed));
        if (!c) continue;
        if (c.id !== id) {
            restore();
            return { ok: false, appliedCount: 0, warnings, error: 'Mystery profile collided with an existing cast member.' };
        }
        c.kind = 'mystery';
        c.hasPhone = false;
        c.mystery = merged;
        if (!c.outreach) {
            c.outreach = Object.assign(defaultOutreach(), { enabled: false, target: 'pov', prompt: cleanOut(p.outreachPrompt, 400) });
        }
        if (Array.isArray(m.quests)) {
            if (prevArcId && prevArcId !== merged.arcId) {
                const oldQ = m.quests.find(x => x && x.id === prevArcId);
                if (oldQ && Array.isArray(oldQ.linkedMysteries)) {
                    oldQ.linkedMysteries = oldQ.linkedMysteries.filter(x => x !== c.id);
                }
            }
            if (merged.arcId) {
                const q = m.quests.find(x => x && x.id === merged.arcId);
                if (q) q.linkedMysteries = [...new Set([...(q.linkedMysteries || []), c.id])];
            }
        }
        normalizeProfile(c);
        ensureCharUid(m, c, prevUid);
        c.locked = true;
        appliedCount++;
    }
    for (const tok of tokensToConsume) _sealed.delete(tok);
    if (appliedCount > 0) finish(host, { save: true, rebuild: true, inject: true, popout: true });
    return { ok: true, appliedCount, warnings, undo: () => { restore(); finish(host, { save: true, rebuild: true, inject: true, popout: true }); }, undoLabel: 'Mystery profile' };
}

export function proposeMystery(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const existingId = str(o.id || o.charId, 60);
    const m0 = getMem(host);
    const ex0 = (existingId && isSafeKey(existingId) && m0 && isPlain(m0.cast) && hasOwn(m0.cast, existingId)) ? m0.cast[existingId] : null;
    const hideFromMe = isHiddenMysteryChar(ex0) || o.hideFromMe === true;
    // Keep includeHiddenMystery false so unrelated hidden mysteries stay masked; scope only `ex` in buildPrompt.
    const runOpts = Object.assign({}, o, { includeHiddenMystery: false });
    return runProposal(host, {
        kind: 'mystery', callKind: 'mystery', title: existingId ? 'Update mystery profile' : 'Create mystery profile',
        defaultSources: ['card', 'lore', 'world', 'cast', 'arcs', 'messages'],
        maxTokens: 900, redactLog: true,
        includeSecrets: true,
        includeHiddenMystery: false,
        buildPrompt: ({ m, collected }) => {
            const ex = (existingId && isSafeKey(existingId) && m.cast && hasOwn(m.cast, existingId)) ? m.cast[existingId] : null;
            if (existingId && !ex) return { error: `Mystery profile "${existingId}" not found.` };
            if (ex && kindOf(ex) !== 'mystery') return { error: `Profile "${existingId}" is not a mystery profile.` };
            const effHide = hideFromMe || isHiddenMysteryChar(ex);
            const hints = HINT_LEVEL_SET.has(o.hints) ? o.hints : (ex?.mystery?.hints && HINT_LEVEL_SET.has(ex.mystery.hints) ? ex.mystery.hints : 'subtle');
            const decide = o.decide === 'me' ? 'me' : (o.decide === 'ai' ? 'ai' : (ex?.mystery?.decide === 'me' ? 'me' : 'ai'));
            let exBlock = '';
            if (ex) {
                const y = isPlain(ex.mystery) ? ex.mystery : {};
                const details = [
                    `EXISTING MYSTERY: ${ex.id} (${ex.name || ex.id})`,
                    y.linkedTo ? `  linkedTo: ${y.linkedTo}` : '',
                    y.truth ? `  truth: ${str(y.truth, 600)}` : '',
                    y.motive ? `  motive: ${str(y.motive, 400)}` : '',
                    y.endgame ? `  endgame: ${str(y.endgame, 400)}` : '',
                    y.knows ? `  knows: ${str(y.knows, 400)}` : '',
                    y.nextHint ? `  nextHint: ${str(y.nextHint, 300)}` : '',
                    y.voice ? `  voice: ${str(y.voice, 200)}` : '',
                    y.brief ? `  brief: ${str(y.brief, 400)}` : '',
                ].filter(Boolean);
                exBlock = details.join('\n') + '\n';
            }
            return {
                system: MYSTERY_CREATE_SYSTEM,
                user: `${exBlock}PREFERRED HINTS: ${hints}\nDECIDE MODE: ${decide}\nHIDE FROM AUTHOR: ${effHide ? 'yes (keep id, name, handle, bio, voice, and brief 100% spoiler-free)' : 'no'}${o.arcId ? `\nLINKED ARC: ${o.arcId}` : ''}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                redactLog: true,
                callOpts: { hideFromMe: effHide, noLocks: true },
                meta: { hideFromMe: effHide, charId: ex ? ex.id : '', isUpdate: !!ex, arcId: str(o.arcId, 80) },
            };
        },
        parse: ({ json, m, epoch, chatId, built }) => {
            const ex = (existingId && isSafeKey(existingId) && m.cast && hasOwn(m.cast, existingId)) ? m.cast[existingId] : null;
            if (existingId && !ex) return { error: 'Mystery profile not found.', redacted: true };
            const effHide = !!(hideFromMe || built.meta?.hideFromMe || isHiddenMysteryChar(ex));
            const rawMy = isPlain(json.mystery) ? json.mystery : json;
            const prevMy = (ex && isPlain(ex.mystery)) ? ex.mystery : {};
            const rawLinked = resolveMysteryLink(host, m, rawMy.linkedTo, ex ? ex.id : '');
            const draftArcId = o.arcId !== undefined
                ? str(o.arcId, 80)
                : (hasOwn(rawMy, 'arcId') ? str(rawMy.arcId, 80) : str(prevMy.arcId, 80));
            const fullMy = {
                linkedTo: rawLinked,
                decide: rawMy.decide === 'me' ? 'me' : (o.decide === 'me' ? 'me' : 'ai'),
                truth: cleanOut(rawMy.truth, 600),
                motive: cleanOut(rawMy.motive, 400),
                endgame: cleanOut(rawMy.endgame, 400),
                knows: cleanOut(rawMy.knows, 400),
                voice: cleanOut(rawMy.voice, 200),
                hints: HINT_LEVEL_SET.has(rawMy.hints) ? rawMy.hints : (HINT_LEVEL_SET.has(o.hints) ? o.hints : 'subtle'),
                brief: cleanOut(rawMy.brief, 400),
                nextHint: cleanOut(rawMy.nextHint, 300),
                developEvery: clamp(rawMy.developEvery, 0, 100, 8),
                hideFromMe: effHide,
                arcId: draftArcId,
            };
            const draftTerms = mysterySecretsOf(m, Object.assign({}, rawMy, { linkedTo: rawLinked || prevMy.linkedTo || '' }), { host });
            const cleanTerms = mysterySecretsOf(m, fullMy, { host });
            const combinedTerms = {
                phrases: [...new Set([...draftTerms.phrases, ...cleanTerms.phrases])],
                aboutTerms: [...new Set([...draftTerms.aboutTerms, ...cleanTerms.aboutTerms])],
            };
            const hasSecretSlug = txt => {
                const st = slug(txt);
                if (!st || !isPlain(m.cast)) return false;
                for (const ch of Object.values(m.cast)) {
                    const toks = NAMES.secretTokens(ch);
                    for (const t of [...toks.full, ...toks.parts]) {
                        const ts = slug(t);
                        if ((ts.length >= 3 && st.includes(ts)) || (ts.length === 2 && st === ts)) return true;
                    }
                }
                return false;
            };
            const isUnsafeSurface = (txt, { checkSlug = false } = {}) => {
                const raw = String(txt == null ? '' : txt);
                if (!raw.trim()) return false;
                const dh = matchMysteryTerms(raw, combinedTerms, { checkAbout: true, checkSlug });
                if (dh.phraseHits.length || dh.termHits.length) return true;
                if (hasHiddenMysteryLeak(m, raw, { host, aboutIds: ex ? [ex.id] : [], checkSlug })) return true;
                if (detectLeaksFlat(raw, m.cast || {}, { isPublic: true }).length > 0) return true;
                if (checkSlug && hasSecretSlug(raw)) return true;
                return false;
            };
            const safeSurface = (txt, max = 300, { force = false, checkSlug = false } = {}) => {
                const raw = String(txt == null ? '' : txt).trim();
                if (!raw) return '';
                if ((effHide || force) && isUnsafeSurface(raw, { checkSlug })) return '';
                if (!effHide && !force && hasHiddenMysteryLeak(m, raw, { host, checkSlug })) return '';
                return cleanOut(raw, max);
            };
            const freshMysteryId = () => {
                for (let i = 0; i < 20; i++) {
                    const cand = 'mystery' + randToken('').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
                    if (isSafeKey(cand) && !resolveCastId(host, m, cand) && (!effHide || !isUnsafeSurface(cand, { checkSlug: true }))) return cand;
                }
                return 'mystery' + Date.now().toString(36);
            };
            const rawName = String(json.name || '').trim();
            const safeName = safeSurface(rawName, 80) || 'Unknown Sender';
            let id;
            if (ex) {
                id = ex.id;
            } else {
                const rawId = String(json.id || rawName || 'mystery');
                const cand = slug(rawId);
                const unsafeId = !isSafeKey(cand)
                    || (effHide && (isUnsafeSurface(rawId, { checkSlug: true }) || isUnsafeSurface(cand, { checkSlug: true })))
                    || (!effHide && hasHiddenMysteryLeak(m, rawId, { host, checkSlug: true }))
                    || !!resolveCastId(host, m, cand)
                    || (isPlain(m.renamedIds) && hasOwn(m.renamedIds, cand) && hasOwn(m.cast || {}, m.renamedIds[cand]));
                id = unsafeId ? freshMysteryId() : cand;
            }
            if (fullMy.linkedTo === id) fullMy.linkedTo = '';
            const baseRecord = {
                id,
                name: safeName,
                handle: safeSurface(json.handle || safeName, 60, { checkSlug: true }) || 'unknown',
                emoji: sliceGraphemes(stripHiddenTags(String(json.emoji || '🎭')).trim(), 1) || '🎭',
                bio: safeSurface(json.bio, 300),
                outreachPrompt: safeSurface(json.outreachPrompt, 400),
            };
            let proposedMy = ex ? fullMy : Object.assign(defaultMystery(), fullMy);
            const meta = { charId: id, isUpdate: !!ex, hideFromMe: effHide, arcId: fullMy.arcId };
            if (effHide) {
                const token = sealPayload(epoch, m, {
                    truth: fullMy.truth, linkedTo: fullMy.linkedTo, motive: fullMy.motive,
                    endgame: fullMy.endgame, knows: fullMy.knows, nextHint: fullMy.nextHint,
                }, { chatId, kind: 'mystery', charId: id });
                proposedMy = Object.assign({}, proposedMy, {
                    linkedTo: '',
                    truth: SEALED_PLACEHOLDER,
                    motive: SEALED_PLACEHOLDER,
                    endgame: SEALED_PLACEHOLDER,
                    knows: SEALED_PLACEHOLDER,
                    nextHint: SEALED_PLACEHOLDER,
                    brief: safeSurface(rawMy.brief, 400),
                    voice: safeSurface(rawMy.voice, 200),
                });
                meta.sealed = true;
                meta.sealedToken = token;
                meta.sealedFields = SEALED_MYSTERY_FIELDS.slice();
            } else {
                proposedMy.brief = safeSurface(rawMy.brief, 400);
                proposedMy.voice = safeSurface(rawMy.voice, 200);
            }
            const safeWhy = effHide ? '' : safeSurface(json.why, 240);
            return {
                items: [{
                    id: `mystery:${id}`, key: `mystery:${id}`, label: baseRecord.name,
                    type: 'mystery', group: 'Mystery',
                    now: ex ? {
                        id: ex.id,
                        name: (ex.mystery && ex.mystery.hideFromMe) ? (safeSurface(ex.name, 80, { force: true }) || 'Unknown Sender') : ex.name,
                        mystery: (ex.mystery && ex.mystery.hideFromMe)
                            ? { hideFromMe: true, hints: ex.mystery.hints, voice: safeSurface(ex.mystery.voice, 200, { force: true }) }
                            : cloneSanitized(ex.mystery || {}),
                    } : null,
                    proposed: Object.assign({}, baseRecord, { mystery: proposedMy }),
                    checked: true,
                    redacted: effHide,
                    options: HINT_LEVELS,
                    reason: effHide ? 'Identity, motive, and clues are sealed until you choose to reveal them.' : str(safeWhy, 200),
                    meta,
                }],
                why: effHide ? 'Spoiler-safe mystery drafted (hidden details sealed).' : safeWhy,
                redacted: true,
            };
        },
        apply: applyMystery,
    }, runOpts);
}

/* ------------------------------------------------------------------ 7. rules & fillRule */

const FILL_RULE_SYSTEM = `You fill or update ONE IF/THEN rule for an interactive story's phone simulation.
Actions: ${RULE_ACTIONS.map(x => x[0]).join('|')}.
Scopes: ${SCOPES.map(x => x[0]).join('|')}.
Often modes: ${OFTEN_MODES.map(x => x[0]).join('|')}.
Universal trigger types: ${TRIGGER_TYPES.map(x => x[0]).join('|')}.
Reply with ONLY JSON:
{ "rule": { "name": "", "mode": "|surprise|approve",
  "scope": { "kind": "chat|profile|network|app", "id": "" },
  "when": { "keywords": "", "keywordMode": "any|all", "present": [], "presentMode": "any|all", "network": "", "kind": "", "timeFrom": "", "timeTo": "", "weekdays": [], "date": "", "location": "", "weather": "", "flag": "", "notFlag": "", "quest": "", "event": "", "app": "", "chance": 100 },
  "then": { "action": "group", "who": "scope|scene|picked", "whoIds": [], "group": "", "eventId": "", "flag": "", "unset": false, "app": "Phone", "text": "", "prompt": "" },
  "often": { "mode": "everyN", "n": 4 },
  "triggers": [{ "type": "keywords", "words": "" }], "trigMatch": "all|any" },
  "why": "one line" }`;

async function applyRules({ host, m, items, opts }) {
    const restore = snapshotMemKeys(m, ['rules']);
    m.rules = Array.isArray(m.rules) ? m.rules : [];
    const addedRules = [];
    let appliedCount = 0;
    for (const it of items) {
        if (it.type !== 'rule' || !isPlain(it.proposed)) continue;
        const ruleId = String(it.meta?.ruleId || '').trim();
        const idx = ruleId ? m.rules.findIndex(r => r && r.id === ruleId) : -1;
        const base = idx >= 0 ? m.rules[idx] : null;
        const r = normalizeRuleInput(it.proposed, m, base, { defaultEnabled: null });
        if (opts.enableTicked) r.enabled = true;
        else if (hasOwn(it.proposed, 'enabled')) r.enabled = normalizeBool(it.proposed.enabled);
        if (idx >= 0) {
            m.rules[idx] = r;
        } else {
            r.state = Object.assign({}, r.state || {}, { armedTurn: m.turn || 0 });
            m.rules.push(r);
            addedRules.push(cloneSanitized(r));
        }
        appliedCount++;
    }
    finish(host, { save: true, badge: true });
    return { ok: true, appliedCount, result: { rules: addedRules }, undo: () => { restore(); finish(host, { save: true, badge: true }); }, undoLabel: appliedCount === 1 ? 'Rule' : `Rules (${appliedCount})` };
}

export function proposeRules(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const defaultEnabled = o.defaultEnabled === true;
    const defaultChecked = o.defaultChecked !== undefined ? !!o.defaultChecked : true;
    return runProposal(host, {
        kind: 'rules', callKind: 'suggest', title: 'Suggest IF/THEN rules',
        defaultSources: ['messages', 'world', 'cast'], maxTokens: 1500,
        buildPrompt: ({ m, collected }) => {
            const existing = (m.rules || []).map(r => '- ' + ruleSummary(r)).join('\n') || '(none)';
            return {
                system: P.SUGGEST_RULES_SYSTEM + `\nYou may also include optional "triggers" (types: ${TRIGGER_TYPES.map(x => x[0]).join(', ')}) and "trigMatch": "all|any".`,
                user: `EXISTING RULES:\n${existing}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
            };
        },
        parse: ({ json, m }) => {
            const items = (Array.isArray(json.rules) ? json.rules : []).slice(0, 8).map((x, i) => {
                const r = normalizeRuleInput(x, m, null, { defaultEnabled: defaultEnabled ? null : false });
                if (defaultEnabled) r.enabled = true;
                return {
                    id: `rule:${i}:${slug(r.name) || i}`, key: `rule:${i}`, label: r.name,
                    type: 'rule', group: 'Rules', now: null, proposed: r,
                    checked: defaultChecked,
                    reason: str(x && x.why, 200),
                    meta: { isNew: true },
                };
            });
            return { items, why: str(json.why, 240) };
        },
        apply: applyRules,
    }, opts);
}

export async function suggestRulesWith(host, prompt = '', opts = {}) {
    const o = isPlain(opts) ? opts : {};
    if (o.proposeOnly || o.estimateOnly || o.dryRun) {
        return proposeRules(host, Object.assign({ direction: prompt }, o));
    }
    if (!getMem(host)) return [];
    const t = toast(host, 'info', 'Thinking up rules…', 'Phone Sim', { timeOut: 0 });
    try {
        const res = await proposeRules(host, Object.assign({ direction: prompt, defaultEnabled: true }, o));
        if (!res.ok || !res.proposal) {
            if (!res.aborted) toast(host, 'error', res.error || 'Rule ideas failed.', 'Phone Sim: rule ideas failed');
            return [];
        }
        return res.proposal.items.map(it => Object.assign(cloneSanitized(it.proposed), { enabled: true, why: it.reason || '' }));
    } finally {
        clearToast(host, t);
    }
}

export function proposeFillRule(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const ruleId = str(o.ruleId || (o.rule && o.rule.id), 80);
    return runProposal(host, {
        kind: 'fillRule', callKind: 'suggest', title: ruleId ? 'Fill rule' : 'Draft new rule',
        defaultSources: ['world', 'cast', 'messages', 'arcs'], maxTokens: 1000,
        buildPrompt: ({ m, collected }) => {
            const ex = (ruleId && (m.rules || []).find(r => r && r.id === ruleId)) || (isPlain(o.rule) ? o.rule : null);
            const cur = ex ? JSON.stringify({ name: ex.name, scope: ex.scope, when: ex.when, then: ex.then, often: ex.often, triggers: ex.triggers || [], trigMatch: ex.trigMatch || 'all', mode: ex.mode || '' }) : '(new rule)';
            const lists = typeof host.automationLists === 'function' ? host.automationLists() : '';
            return {
                system: FILL_RULE_SYSTEM,
                user: `CURRENT RULE: ${cur}\n${lists ? lists + '\n' : ''}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                meta: { ruleId: ex && ex.id ? ex.id : ruleId, isNew: !(ruleId && (m.rules || []).some(r => r && r.id === ruleId)) },
            };
        },
        parse: ({ json, m, built }) => {
            const ex = (ruleId && (m.rules || []).find(r => r && r.id === ruleId)) || (isPlain(o.rule) ? o.rule : null);
            const raw = isPlain(json.rule) ? json.rule : json;
            const proposed = normalizeRuleInput(raw, m, ex, { defaultEnabled: ex ? null : false });
            if (ex) proposed.enabled = !!ex.enabled;
            return {
                items: [{
                    id: `rule:${proposed.id}`, key: 'rule', label: proposed.name,
                    type: 'rule', group: 'Rule',
                    now: ex ? cloneSanitized(ex) : null,
                    proposed, checked: true,
                    reason: str(json.why || raw.why, 200),
                    meta: { ruleId: built.meta.isNew ? '' : built.meta.ruleId, isNew: built.meta.isNew },
                }],
                why: str(json.why, 240),
            };
        },
        apply: applyRules,
    }, opts);
}

/* ------------------------------------------------------------------ 8. appActivity & sharedFeeds */

const APP_ACTIVITY_SYSTEM = `You suggest app story-context/activity settings, recurring app cadence rows, and/or character activity & outreach levels for an interactive story's phone simulation.
Reply with ONLY JSON (include only the requested sections):
{ "apps": [{ "id": "appId", "about": "", "context": "what this app means in the story", "triggers": "keywords/phrases when it shows up", "conditions": "story condition", "feedsStory": "off|minor|story", "why": "" }],
  "cadences": [{ "space": "appId or grp:Group Name", "who": "ai|net:id|grp:Name", "every": 6, "tokens": 900, "prompt": "short focus", "triggers": [], "trigMatch": "all|any", "why": "" }],
  "characters": [{ "id": "castId", "activity": { "groups": 0-100, "social": 0-100, "reacts": 0-100 }, "outreach": { "enabled": false, "schedule": "chance|every", "chance": 20, "every": 6, "perDay": 1, "channels": ["text"], "target": "networks|pov|scene", "prompt": "" }, "why": "" }],
  "why": "one line" }`;

async function applyAppActivity({ host, m, items, opts }) {
    const restore = snapshotMemKeys(m, ['appProfiles', 'appCadence', 'cast']);
    let appliedCount = 0;
    for (const it of items) {
        if (it.meta?.kind === 'appProfile' && isPlain(it.proposed)) {
            const appId = String(it.meta.appId || '').trim();
            if (!isSafeKey(appId)) continue;
            m.appProfiles = isPlain(m.appProfiles) ? m.appProfiles : {};
            const prev = hasOwn(m.appProfiles, appId) && isPlain(m.appProfiles[appId]) ? m.appProfiles[appId] : {};
            const patch = {};
            for (const f of ['about', 'context', 'triggers', 'conditions']) {
                if (hasOwn(it.proposed, f)) patch[f] = str(it.proposed[f], 500);
            }
            if (['off', 'minor', 'story'].includes(it.proposed.feedsStory)) patch.feedsStory = it.proposed.feedsStory;
            m.appProfiles[appId] = Object.assign({}, prev, patch);
            appliedCount++;
        } else if (it.meta?.kind === 'cadence' && isPlain(it.proposed)) {
            m.appCadence = Array.isArray(m.appCadence) ? m.appCadence : [];
            const v = it.proposed;
            m.appCadence.push({
                id: 'cd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                space: str(v.space || 'social', 80),
                who: str(v.who || 'ai', 80),
                every: clamp(v.every, 1, 200, 6),
                tokens: clamp(v.tokens, 200, 4000, 900),
                enabled: opts.enableTicked ? true : !!v.enabled,
                prompt: str(v.prompt, 300),
                triggers: AM.normalizeTriggers(v.triggers),
                trigMatch: v.trigMatch === 'any' ? 'any' : 'all',
                last: null,
            });
            appliedCount++;
        } else if (it.type === 'activity' && it.meta?.charId) {
            const c = m.cast && hasOwn(m.cast, it.meta.charId) ? m.cast[it.meta.charId] : null;
            if (!c) continue;
            c.activity = normalizeActivityField(it.proposed, c.activity);
            appliedCount++;
        } else if (it.type === 'outreach' && it.meta?.charId) {
            const c = m.cast && hasOwn(m.cast, it.meta.charId) ? m.cast[it.meta.charId] : null;
            if (!c) continue;
            c.outreach = normalizeOutreachField(it.proposed, c.outreach);
            appliedCount++;
        }
    }
    finish(host, { save: true, rebuild: true, popout: true, badge: true });
    return { ok: true, appliedCount, undo: () => { restore(); finish(host, { save: true, rebuild: true, popout: true, badge: true }); }, undoLabel: 'App activity' };
}

function readAppProfilesNoInit(host, m) {
    if (typeof host?.appProfiles !== 'function') {
        return typeof host?.homeApps === 'function' ? (host.homeApps() || []) : [];
    }
    const had = !!(m && hasOwn(m, 'appProfiles'));
    const list = host.appProfiles() || [];
    if (m && !had && hasOwn(m, 'appProfiles') && isPlain(m.appProfiles) && !Object.keys(m.appProfiles).length) {
        delete m.appProfiles;
    }
    return list;
}

export function proposeAppActivity(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const appId = str(o.appId, 80);
    const charId = str(o.charId, 80);
    const rawMode = String(o.mode || (appId ? 'app' : (charId ? 'character' : 'all'))).trim().toLowerCase();
    const wantMode = ['app', 'apps', 'cadence', 'character', 'characters', 'all'].includes(rawMode) ? rawMode : 'all';
    return runProposal(host, {
        kind: 'appActivity', callKind: 'suggest', title: 'App activity & outreach',
        defaultSources: ['world', 'cast', 'messages', 'design'], maxTokens: 1400,
        buildPrompt: ({ m, collected }) => {
            const apps = readAppProfilesNoInit(host, m);
            const appList = (appId ? apps.filter(a => a && a.id === appId) : apps.slice(0, 20)).map(a => `${a.id} (${a.label})`).join(', ') || '(none)';
            return {
                system: APP_ACTIVITY_SYSTEM,
                user: `MODE: ${wantMode}\nAPPS: ${appList}${charId ? `\nFOCUS CHARACTER: ${charId}` : ''}\nINCLUDE CADENCE: ${o.includeCadence !== false ? 'yes' : 'no'}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                meta: { appId, charId, mode: wantMode },
            };
        },
        parse: ({ json, m, built }) => {
            const items = [];
            const mode = built.meta?.mode || wantMode;
            const wantApps = mode === 'all' || mode === 'app' || mode === 'apps';
            const wantCadence = o.includeCadence !== false && (mode === 'all' || mode === 'app' || mode === 'apps' || mode === 'cadence');
            const wantChars = mode === 'all' || mode === 'character' || mode === 'characters';
            const ap = isPlain(m.appProfiles) ? m.appProfiles : {};
            const apps = readAppProfilesNoInit(host, m);
            const byId = new Map(apps.filter(a => a && isSafeKey(a.id)).map(a => [a.id, a]));
            if (wantApps) {
                for (const x of Array.isArray(json.apps) ? json.apps : []) {
                    if (!isPlain(x) || !isSafeKey(x.id) || !byId.has(x.id)) continue;
                    if (appId && x.id !== appId) continue;
                    const cur = hasOwn(ap, x.id) && isPlain(ap[x.id]) ? ap[x.id] : {};
                    const info = byId.get(x.id);
                    items.push({
                        id: `app:${x.id}`, key: `app:${x.id}`, label: `${info?.label || x.id} context & triggers`,
                        type: 'appActivity', group: 'App context',
                        now: { about: cur.about || '', context: cur.context || '', triggers: cur.triggers || '', conditions: cur.conditions || '', feedsStory: cur.feedsStory || 'minor' },
                        proposed: {
                            about: cleanOut(x.about ?? cur.about, 300),
                            context: cleanOut(x.context ?? cur.context, 500),
                            triggers: cleanOut(x.triggers ?? cur.triggers, 240),
                            conditions: cleanOut(x.conditions ?? cur.conditions, 240),
                            feedsStory: ['off', 'minor', 'story'].includes(x.feedsStory) ? x.feedsStory : (cur.feedsStory || 'minor'),
                        },
                        reason: cleanOut(x.why, 200),
                        meta: { kind: 'appProfile', appId: x.id },
                    });
                }
            }
            if (wantCadence) {
                (Array.isArray(json.cadences) ? json.cadences : []).slice(0, 6).forEach((x, i) => {
                    if (!isPlain(x)) return;
                    items.push({
                        id: `cad:${i}`, key: `cad:${i}`, label: `Cadence: ${cleanOut(x.space || 'social', 40)}`,
                        type: 'appActivity', group: 'Recurring app activity',
                        now: null,
                        proposed: {
                            space: cleanOut(x.space || 'social', 80), who: cleanOut(x.who || 'ai', 80),
                            every: clamp(x.every, 1, 200, 6), tokens: clamp(x.tokens, 200, 4000, 900),
                            prompt: cleanOut(x.prompt, 300), enabled: false,
                            triggers: AM.normalizeTriggers(x.triggers), trigMatch: x.trigMatch === 'any' ? 'any' : 'all',
                        },
                        checked: false,
                        reason: cleanOut(x.why, 200),
                        meta: { kind: 'cadence' },
                    });
                });
            }
            if (wantChars) {
                for (const x of Array.isArray(json.characters) ? json.characters : []) {
                    if (!isPlain(x)) continue;
                    const cid = resolveCastId(host, m, x.id);
                    if (!cid || (charId && cid !== charId)) continue;
                    const c = m.cast[cid];
                    if (isPlain(x.activity)) {
                        items.push({
                            id: `act:${cid}`, key: `act:${cid}`, label: `${c.name || cid} activity`,
                            type: 'activity', group: 'Character activity',
                            now: readProfileField(c, 'activity'),
                            proposed: normalizeActivityField(x.activity, c.activity),
                            reason: cleanOut(x.why, 200), meta: { charId: cid },
                        });
                    }
                    if (isPlain(x.outreach)) {
                        const keepOn = !!(c.outreach && c.outreach.enabled);
                        items.push({
                            id: `out:${cid}`, key: `out:${cid}`, label: `${c.name || cid} outreach`,
                            type: 'outreach', group: 'Character outreach',
                            now: readProfileField(c, 'outreach'),
                            proposed: normalizeOutreachField(x.outreach, c.outreach, { defaultEnabled: keepOn ? null : false }),
                            checked: false,
                            reason: cleanOut(x.why, 200), meta: { charId: cid },
                        });
                    }
                }
            }
            return { items, why: cleanOut(json.why, 240) };
        },
        apply: applyAppActivity,
    }, opts);
}

const SHARED_FEEDS_SYSTEM = `You suggest schedules and public-world focus prompts for a story's 5 shared phone feeds: news, forum, social, calendar, jobs.
Modes: off | day (once per story day) | every (every N messages).
Keep focus prompts strictly public and non-spoiler.
Reply with ONLY JSON: { "feeds": [{ "key": "news|forum|social|calendar|jobs", "mode": "off|day|every", "every": 10, "tokens": 1200, "focus": "", "why": "" }], "why": "one line" }`;

function parseFeedItems(s, rawFeeds, { forceOff = false, defaultChecked = false, host = null, m = null, callMeta = null, warnings = null } = {}) {
    const sched = (s && s.feeds && s.feeds.schedule) || {};
    const list = Array.isArray(rawFeeds)
        ? rawFeeds
        : (isPlain(rawFeeds) ? Object.entries(rawFeeds).map(([key, v]) => Object.assign({ key }, isPlain(v) ? v : {})) : []);
    const byKey = new Map(SHARED_FEED_DEFS.map(([k, l]) => [k, l]));
    const items = [];
    const warn = Array.isArray(warnings) ? warnings : [];
    const seen = new Set();
    let spoiled = false;
    for (const x of list) {
        if (!isPlain(x)) continue;
        const key = String(x.key || x.id || '').trim();
        if (!byKey.has(key) || seen.has(key)) continue;
        seen.add(key);
        const cur = sched[key] || { mode: 'off', every: 10, tokens: 1000, focus: '' };
        const rawFocus = x.focus ?? x.topics ?? x.prompt ?? '';
        const proposed = normalizeFeedInput(key, x, cur, { forceOff });
        if (m && (checkTextSpoiler(host, m, String(rawFocus)) || checkTextSpoiler(host, m, proposed.focus))) {
            spoiled = true;
            redactCallLogs(host, callMeta);
            proposed.focus = '';
            warn.push(`Cleared "${key}" feed focus because it referenced a hidden detail.`);
        }
        const rawWhy = x.why || x.reason || '';
        let reason = '';
        if (rawWhy) {
            if (m && checkTextSpoiler(host, m, String(rawWhy))) {
                spoiled = true;
                redactCallLogs(host, callMeta);
            } else {
                reason = cleanOut(rawWhy, 200);
            }
        }
        items.push({
            id: `feed:${key}`, key: `feed:${key}`, label: byKey.get(key),
            type: 'feed', group: 'Shared feeds',
            now: { key, mode: cur.mode || 'off', enabled: (cur.mode || 'off') !== 'off', every: cur.every ?? 10, tokens: cur.tokens ?? 1000, focus: cur.focus || '' },
            proposed,
            checked: forceOff ? false : !!defaultChecked,
            reason,
            meta: { feedKey: key, suggestedMode: proposed.suggestedMode },
        });
    }
    return { items, spoiled, warnings: warn };
}

async function applySharedFeeds({ host, proposal, items, opts }) {
    const { entries, count } = collectFeedSettingEntries(items, { enableTicked: !!opts.enableTicked, origItems: proposal?.items });
    const { restore } = applySettingPaths(host, entries, { scope: opts.scope || '' });
    finish(host, { save: false, rebuild: true, popout: true });
    return {
        ok: true, appliedCount: count,
        undo: () => {
            const r = restore();
            if (isPlain(r) && r.ok === false) return r;
            finish(host, { save: false, rebuild: true, popout: true });
            return { ok: true };
        },
        undoLabel: 'Shared feeds',
    };
}

export function proposeSharedFeeds(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    return runProposal(host, {
        kind: 'sharedFeeds', callKind: 'suggest', title: 'Shared feed schedules',
        defaultSources: ['world', 'card', 'cast', 'messages'], maxTokens: 900, publicOnly: true, withMeta: true,
        buildPrompt: ({ m, s, collected }) => {
            const safeSched = maskSensitiveText(JSON.stringify((s.feeds && s.feeds.schedule) || {}), m, s, { allowSecrets: false, allowHiddenMystery: false, publicOnly: true, host }).text;
            return {
                system: SHARED_FEEDS_SYSTEM,
                user: `CURRENT SCHEDULES: ${safeSched}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                callOpts: { isPublic: true },
            };
        },
        parse: ({ json, raw, m, s, callMeta }) => {
            const warnings = [];
            const parsed = parseFeedItems(s, json.feeds, { forceOff: !!o.forceOff, defaultChecked: o.defaultChecked === true, host, m, callMeta, warnings });
            let spoiled = parsed.spoiled;
            if (raw && checkTextSpoiler(host, m, raw)) { spoiled = true; redactCallLogs(host, callMeta); }
            let why = '';
            if (json.why) {
                if (checkTextSpoiler(host, m, String(json.why))) { spoiled = true; redactCallLogs(host, callMeta); }
                else why = cleanOut(json.why, 240);
            }
            return { items: parsed.items, why, warnings, redacted: spoiled };
        },
        apply: applySharedFeeds,
    }, opts);
}

/* ------------------------------------------------------------------ 9. arcIdeas, arcStages & lockedPlot */

const ARC_IDEAS_SYSTEM = `You suggest 2-4 slow-burn Plot Arcs for an interactive story's phone simulation.
Each arc has a hidden "premise" (author-only), a strictly non-spoiler "lockLabel" (3-8 words), and 3-4 subtle "stages" (briefs must never reveal the twist).
Seed kinds: ${ARCS.SEED_KINDS.map(x => x[0]).join('|')}.
Reply with ONLY JSON:
{ "arcs": [{ "name": "", "premise": "", "lockLabel": "", "locked": true, "seeds": ["news", "ad"], "pace": 6,
  "stages": [{ "name": "", "brief": "", "obviousness": "faint|noticeable|pointed", "every": 8, "advance": "", "kind": "both|phone|narrative", "phase": "seeding|breadcrumbing|active|climax" }],
  "why": "" }], "why": "one line" }`;

async function applyArcIdeas({ host, m, items, opts }) {
    const restore = snapshotMemKeys(m, ['quests']);
    m.quests = Array.isArray(m.quests) ? m.quests : [];
    let appliedCount = 0;
    for (const it of items) {
        if (it.type !== 'arc' || !isPlain(it.proposed)) continue;
        const enable = opts.enableTicked ? true : !!it.proposed.enabled;
        const arc = normalizeArcInput(Object.assign({}, it.proposed, { enabled: enable }), { defaultEnabled: enable });
        m.quests.push(arc);
        appliedCount++;
    }
    finish(host, { save: true, inject: true, badge: true });
    return { ok: true, appliedCount, undo: () => { restore(); finish(host, { save: true, inject: true, badge: true }); }, undoLabel: `Plot arcs (${appliedCount})` };
}

export function proposeArcIdeas(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    return runProposal(host, {
        kind: 'arcIdeas', callKind: 'quests', title: 'Plot Arc ideas',
        defaultSources: ['card', 'lore', 'world', 'cast', 'arcs', 'messages'],
        maxTokens: 1800, redactLog: true, includeSecrets: true,
        buildPrompt: ({ collected }) => ({
            system: ARC_IDEAS_SYSTEM,
            user: `${dirLine(o).trim()}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`.trim(),
            callOpts: { noLocks: true },
        }),
        parse: ({ json, m }) => {
            const items = [];
            const warnings = [];
            (Array.isArray(json.arcs) ? json.arcs : []).slice(0, 6).forEach((x, i) => {
                if (!isPlain(x)) return;
                if (hasHiddenMysteryLeak(m, collectStrings(x), { host })) {
                    warnings.push('Dropped a drafted plot arc because it referenced a hidden mystery.');
                    return;
                }
                const arc = normalizeArcInput(x, { defaultEnabled: false });
                const leakNotes = [];
                if (x.lockLabel) {
                    const lc = evaluateBriefLeaks(host, m, String(x.lockLabel), { raw: x.premise || '', checkPremiseCopy: true });
                    if (lc.hasLeak) {
                        if (lc.hideDetail) { warnings.push('Dropped a drafted plot arc because it referenced a hidden mystery.'); return; }
                        leakNotes.push(lc.leakWarning);
                    } else if (checkTextSpoiler(host, m, String(x.lockLabel))) {
                        leakNotes.push('Warning: drafted lockLabel may reference a hidden detail.');
                    }
                }
                for (const st of Array.isArray(x.stages) ? x.stages : []) {
                    if (!isPlain(st)) continue;
                    const stRaw = `${st.name || ''} ${st.brief || ''}`;
                    if (checkTextSpoiler(host, m, stRaw) || textCopiesPremise(stRaw, x.premise || '')) {
                        leakNotes.push('Warning: a drafted stage brief may reference a hidden detail.');
                        break;
                    }
                }
                const leakWarning = [...new Set(leakNotes)].join(' ');
                if (leakWarning) warnings.push(`${arc.name}: ${leakWarning}`);
                items.push({
                    id: `arc:${i}:${slug(arc.name) || i}`, key: `arc:${i}`, label: arc.name,
                    type: 'arc', group: 'Plot Arcs', now: null, proposed: arc,
                    checked: o.defaultChecked === true && !leakWarning,
                    reason: hasHiddenMysteryLeak(m, x.why, { host }) ? '' : cleanOut(x.why, 200),
                    meta: leakWarning ? { leakWarning } : {},
                });
            });
            const why = hasHiddenMysteryLeak(m, json.why, { host }) ? '' : cleanOut(json.why, 240);
            return { items, why, warnings, redacted: true };
        },
        apply: applyArcIdeas,
    }, opts);
}

async function applyArcStages({ host, m, proposal, items, opts }) {
    const arcId = String(proposal.meta?.arcId || opts.arcId || '').trim();
    const q = (m.quests || []).find(x => x && x.id === arcId);
    if (!q) return { ok: false, error: 'Plot arc not found.' };
    const restore = snapshotMemKeys(m, ['quests']);
    const curStage = Math.max(0, Math.floor(Number(q.stage) || 0));
    const existing = Array.isArray(q.stages) ? q.stages.slice() : [];
    const origIds = new Set(existing.map(st => (st && typeof st === 'object' ? String(st.id || '').trim() : '')).filter(Boolean));
    const allowEditCompleted = opts.allowEditCompleted === true || (opts.allowEditCompleted === undefined && proposal.meta?.allowEditCompleted === true);
    const warnings = [];
    let appliedCount = 0;
    const appends = [];
    for (const it of items) {
        if (it.type !== 'stage' || !isPlain(it.proposed)) continue;
        if (isSealedPlaceholder(it.proposed.name) || isSealedPlaceholder(it.proposed.brief) || isSealedPlaceholder(it.proposed.advance)) {
            warnings.push(`Skipped sealed stage "${it.label}".`);
            continue;
        }
        const idx = Number.isInteger(it.meta?.index) ? it.meta.index : -1;
        if (idx >= 0 && idx < curStage && !allowEditCompleted) {
            warnings.push(`Preserved completed stage ${idx + 1} ("${existing[idx]?.name || ''}").`);
            continue;
        }
        if (idx >= 0 && idx < existing.length) {
            const prev = existing[idx];
            const prevId = prev && typeof prev === 'object' ? String(prev.id || '').trim() : '';
            const nextSt = normalizeStageInput(it.proposed, prev);
            if (!prevId && nextSt.id && origIds.has(nextSt.id)) nextSt.id = '';
            existing[idx] = nextSt;
            appliedCount++;
        } else {
            const nextSt = normalizeStageInput(it.proposed, null);
            if (nextSt.id && origIds.has(nextSt.id)) nextSt.id = '';
            appends.push(nextSt);
        }
    }
    for (const st of appends) {
        existing.push(st);
        appliedCount++;
    }
    // Non-destructive: reserve explicit stage IDs first and keep stage index, journal, clues, beats, and pacing intact.
    const reservedIds = new Set(existing.map(st => (st && typeof st === 'object' ? String(st.id || '').trim() : '')).filter(Boolean));
    const usedIds = new Set();
    q.stages = existing.map((st, i) => {
        const explicit = st && typeof st === 'object' ? String(st.id || '').trim() : '';
        if (explicit && !usedIds.has(explicit)) return ARCS.normalizeStage(st, { arcId: q.id, index: i, usedIds });
        const pool = new Set([...reservedIds, ...usedIds]);
        const norm = ARCS.normalizeStage(Object.assign({}, st && typeof st === 'object' ? st : {}, { id: '' }), { arcId: q.id, index: i, usedIds: pool });
        usedIds.add(norm.id);
        return norm;
    });
    q.stage = Math.min(curStage, Math.max(0, q.stages.length - 1));
    finish(host, { save: true, inject: true });
    return {
        ok: true, appliedCount, warnings,
        undo: () => { restore(); finish(host, { save: true, inject: true }); },
        undoLabel: `Arc stages: ${q.name || q.id}`,
    };
}

export function proposeArcStages(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const arcId = str(o.arcId || o.id || (o.arc && o.arc.id), 80);
    const mode = ['upcoming', 'append', 'all'].includes(o.mode) ? o.mode : 'upcoming';
    const allowEditCompleted = o.allowEditCompleted === true;
    return runProposal(host, {
        kind: 'arcStages', callKind: 'quests', title: 'Preview plot arc stages',
        defaultSources: ['world', 'cast', 'messages'], maxTokens: 1100, redactLog: true,
        buildPrompt: ({ m, collected }) => {
            const q = (arcId && (m.quests || []).find(x => x && x.id === arcId)) || (isPlain(o.arc) ? o.arc : null);
            if (!q) return { error: 'Plot arc not found.' };
            const curStage = Math.max(0, Math.floor(Number(q.stage) || 0));
            const exLines = (q.stages || []).map((st, i) => `${i + 1}. [${i < curStage ? 'COMPLETED' : i === curStage ? 'CURRENT' : 'UPCOMING'}] ${st.name || 'Stage'}: ${st.brief || '(empty)'}`).join('\n') || '(none)';
            return {
                system: P.QUEST_BRIEF_SYSTEM,
                user: `ARC: ${q.name || q.id} (current stage: ${curStage + 1})\nMODE: ${mode === 'append' ? 'Write ONLY new stages to append after the existing ones.' : mode === 'upcoming' ? 'Write stages starting from the CURRENT stage onward; completed stages stay untouched.' : 'Write a full stage sequence.'}\nHIDDEN PREMISE (for planning only; never reveal in briefs):\n${q.premise || '(none)'}\n\nEXISTING STAGES:\n${exLines}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                callOpts: { noLocks: true },
                meta: { arcId: q.id || arcId, mode, currentStage: curStage, allowEditCompleted },
            };
        },
        parse: ({ json, m, built }) => {
            const q = (arcId && (m.quests || []).find(x => x && x.id === arcId)) || (isPlain(o.arc) ? o.arc : { stages: [], stage: 0 });
            const linked = ARCS.arcLinkedMysteries(m, q);
            const linkedHiddenIds = linked.filter(isHiddenMysteryChar).map(mc => mc.id);
            const linkedHidden = linkedHiddenIds.length > 0;
            const existing = Array.isArray(q.stages) ? q.stages : [];
            const curStage = Math.max(0, Math.floor(Number(q.stage) || 0));
            const drafted = (Array.isArray(json.stages) ? json.stages : []).slice(0, 8);
            const items = [];
            const warnings = [];
            const safeExisting = (st, idx) => {
                if (!st) return { val: null, masked: false };
                const copy = cloneSanitized(st);
                if (hasHiddenMysteryLeak(m, collectStrings(copy), { host, aboutIds: linkedHiddenIds })) {
                    copy.name = `Stage ${idx + 1}`;
                    copy.brief = SEALED_PLACEHOLDER;
                    copy.advance = '';
                    return { val: copy, masked: true };
                }
                return { val: copy, masked: false };
            };
            const buildDraftedItem = (x, idx, ex, { id, label, group, completed, isNew }) => {
                const rawBlob = isPlain(x) ? `${x.name || ''} ${x.brief || ''} ${x.advance || ''}` : '';
                const chk = evaluateBriefLeaks(host, m, rawBlob, {
                    raw: q.premise || '',
                    linkedMysteries: linked,
                    hideFromMe: linkedHidden,
                    checkPremiseCopy: true,
                });
                const pubLeak = !chk.hasLeak && checkTextSpoiler(host, m, rawBlob, { aboutIds: linkedHiddenIds });
                const hasLeak = chk.hasLeak || pubLeak;
                const hideDetail = chk.hideDetail || linkedHidden;
                const leakWarning = chk.leakWarning || (pubLeak ? 'Warning: drafted stage may reference a hidden detail.' : '');
                if (leakWarning) warnings.push(`Stage ${idx + 1}: ${leakWarning}`);
                const mask = hasLeak && hideDetail;
                const proposed = normalizeStageInput(x, ex);
                if (mask) {
                    proposed.name = `Stage ${idx + 1}`;
                    proposed.brief = SEALED_PLACEHOLDER;
                    proposed.advance = '';
                }
                const nowSafe = safeExisting(ex, idx);
                return {
                    id, key: `stage:${idx}`, label,
                    type: 'stage', group,
                    now: nowSafe.val,
                    proposed,
                    checked: !completed && !hasLeak,
                    disabled: mask || (completed && !allowEditCompleted),
                    redacted: mask || nowSafe.masked,
                    meta: Object.assign({ index: idx, completed, isNew }, leakWarning ? { leakWarning, leaks: chk.leaks } : {}),
                };
            };
            if (mode === 'append') {
                drafted.forEach((x, i) => {
                    const idx = existing.length + i;
                    items.push(buildDraftedItem(x, idx, null, {
                        id: `stage:new:${i}`, label: `Stage ${idx + 1} (new)`, group: 'New stages',
                        completed: false, isNew: true,
                    }));
                });
            } else {
                const start = mode === 'all' ? 0 : curStage;
                for (let i = 0; i < start && i < existing.length; i++) {
                    const safe = safeExisting(existing[i], i);
                    items.push({
                        id: `stage:${i}`, key: `stage:${i}`, label: `Stage ${i + 1} (completed — kept)`,
                        type: 'stage', group: 'Completed stages',
                        now: safe.val, proposed: cloneSanitized(safe.val),
                        checked: false, disabled: true, redacted: safe.masked,
                        meta: { index: i, completed: true, isNew: false },
                    });
                }
                drafted.forEach((x, j) => {
                    const idx = start + j;
                    const ex = idx < existing.length ? existing[idx] : null;
                    const completed = idx < curStage;
                    items.push(buildDraftedItem(x, idx, ex, {
                        id: `stage:${idx}`,
                        label: `Stage ${idx + 1}${completed ? ' (completed)' : (idx === curStage ? ' (current)' : (ex ? '' : ' (new)'))}`,
                        group: completed ? 'Completed stages' : (ex ? 'Current & upcoming stages' : 'New stages'),
                        completed, isNew: !ex,
                    }));
                });
            }
            const why = (hasHiddenMysteryLeak(m, json.why, { host, aboutIds: linkedHiddenIds }) || (linkedHidden && checkTextSpoiler(host, m, json.why, { aboutIds: linkedHiddenIds })))
                ? ''
                : cleanOut(json.why, 240);
            return { items, why, warnings, meta: built.meta, redacted: true };
        },
        apply: applyArcStages,
    }, opts);
}

const LOCKED_PLOT_SYSTEM = `You extract unresolved, long-running plot lines that should stay OPEN (not prematurely solved or revealed).
Each item has a short non-spoiler "label" (3-10 words) and an optional author-only "premise" (hidden details).
Reply with ONLY JSON: { "lines": [{ "label": "", "premise": "", "brief": "", "why": "" }], "why": "one line" }`;

function sanitizeLockedPart(v, max) {
    return str(stripHiddenTags(String(v == null ? '' : v)).replace(/[\r\n]+/g, ' ').replace(/::+/g, ':').replace(/\s+/g, ' '), max);
}

function parseLockedInput(raw, origLine = '') {
    if (typeof raw === 'string') return EPI.parseLockedThread(raw);
    if (!isPlain(raw)) return null;
    const hasLabel = String(raw.label || raw.name || raw.text || '').trim() !== '';
    const lineStr = typeof raw.line === 'string' ? raw.line.trim() : '';
    const locked = hasOwn(raw, 'locked') ? normalizeBool(raw.locked) : true;
    if (lineStr && (!hasLabel || (origLine && lineStr !== origLine))) {
        const pl = EPI.parseLockedThread(lineStr);
        if (pl) return { label: pl.label, premise: pl.premise, brief: String(raw.brief || '').trim(), locked };
    }
    const parsed = EPI.parseLockedThread(raw);
    return parsed ? Object.assign({}, parsed, { locked }) : null;
}

async function applyLockedPlot({ host, m, proposal, items }) {
    const restore = snapshotMemKeys(m, ['lockedThreads']);
    m.lockedThreads = Array.isArray(m.lockedThreads) ? m.lockedThreads : [];
    const origById = new Map((Array.isArray(proposal?.items) ? proposal.items : []).filter(x => x && x.id).map(x => [x.id, x]));
    const haveLines = new Set(m.lockedThreads.map(x => formatLockedLine(x).toLowerCase()).filter(Boolean));
    const haveLabels = new Set(m.lockedThreads.map(x => (EPI.parseLockedThread(x)?.label || '').toLowerCase()).filter(Boolean));
    let appliedCount = 0;
    for (const it of items) {
        const origLine = String(it.meta?.origLine || origById.get(it.id)?.proposed?.line || '').trim();
        const parsed = parseLockedInput(it.proposed, origLine);
        if (!parsed || !parsed.label) continue;
        const label = sanitizeLockedPart(parsed.label, 160);
        const premise = sanitizeLockedPart(parsed.premise, 600);
        const brief = sanitizeLockedPart(parsed.brief, 300);
        if (!label || isSealedPlaceholder(label) || isSealedPlaceholder(premise) || isSealedPlaceholder(brief)) continue;
        const entry = { label, premise, brief, locked: parsed.locked !== false };
        const lineKey = formatLockedLine(entry).toLowerCase();
        const lblKey = label.toLowerCase();
        if (haveLines.has(lineKey) || haveLabels.has(lblKey)) continue;
        haveLines.add(lineKey);
        haveLabels.add(lblKey);
        m.lockedThreads.push(entry);
        appliedCount++;
    }
    finish(host, { save: true, inject: true });
    return { ok: true, appliedCount, undo: () => { restore(); finish(host, { save: true, inject: true }); }, undoLabel: `Locked plot lines (${appliedCount})` };
}

export function proposeLockedPlot(host, opts = {}) {
    return runProposal(host, {
        kind: 'lockedPlot', callKind: 'quests', title: 'Extract locked plot lines',
        defaultSources: ['card', 'lore', 'messages', 'arcs', 'world'],
        maxTokens: 1000, redactLog: true, includeSecrets: true,
        buildPrompt: ({ m, s, collected, opts: o }) => {
            const ex = (m.lockedThreads || [])
                .map(formatLockedLine)
                .filter(Boolean)
                .map(l => '- ' + maskSensitiveText(l, m, s, { allowSecrets: true, allowHiddenMystery: false }).text)
                .join('\n') || '(none)';
            return {
                system: LOCKED_PLOT_SYSTEM,
                user: `EXISTING LOCKED LINES (do not duplicate):\n${ex}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                callOpts: { noLocks: true },
            };
        },
        parse: ({ json, m }) => {
            const haveLines = new Set((m.lockedThreads || []).map(x => formatLockedLine(x).toLowerCase()).filter(Boolean));
            const haveLabels = new Set((m.lockedThreads || []).map(x => (EPI.parseLockedThread(x)?.label || '').toLowerCase()).filter(Boolean));
            const items = [];
            const warnings = [];
            for (const raw of Array.isArray(json.lines) ? json.lines : []) {
                const p = parseLockedInput(raw);
                if (!p || !p.label) continue;
                if (hasHiddenMysteryLeak(m, collectStrings(raw), { host })) {
                    warnings.push('Dropped a locked plot line because it referenced a hidden mystery.');
                    continue;
                }
                const label = sanitizeLockedPart(p.label, 160);
                const premise = sanitizeLockedPart(p.premise, 600);
                const brief = sanitizeLockedPart(p.brief, 300);
                if (!label) continue;
                const entry = { label, premise, brief };
                const line = formatLockedLine(entry);
                const lk = line.toLowerCase();
                const lblk = label.toLowerCase();
                if (haveLines.has(lk) || haveLabels.has(lblk)) continue;
                const surfRaw = `${p.label || ''} ${p.brief || ''}`;
                const chk = evaluateBriefLeaks(host, m, surfRaw, { raw: p.premise || '', checkPremiseCopy: true });
                const pubLeak = !chk.hasLeak && checkTextSpoiler(host, m, surfRaw);
                const hasLeak = chk.hasLeak || pubLeak;
                if (hasLeak && chk.hideDetail) {
                    warnings.push('Dropped a locked plot line because it referenced a hidden mystery.');
                    continue;
                }
                const leakWarning = chk.leakWarning || (pubLeak ? 'Warning: locked plot label may reference a hidden detail.' : '');
                if (leakWarning) warnings.push(leakWarning);
                haveLines.add(lk);
                haveLabels.add(lblk);
                items.push({
                    id: `lock:${items.length}`, key: `lock:${items.length}`, label,
                    type: 'lockedLine', group: 'Locked plot lines', now: null,
                    proposed: { label, premise, brief, locked: p.locked !== false, line },
                    checked: !hasLeak,
                    reason: isPlain(raw) ? cleanOut(raw.why, 200) : '',
                    meta: Object.assign({ origLine: line }, leakWarning ? { leakWarning, leaks: chk.leaks } : {}),
                });
            }
            const why = hasHiddenMysteryLeak(m, json.why, { host }) ? '' : cleanOut(json.why, 240);
            return { items, why, warnings, redacted: true };
        },
        apply: applyLockedPlot,
    }, opts);
}

/* ------------------------------------------------------------------ 10. appIdeas & appBlueprint */

function capsPromptLines(host = null) {
    return activeCapabilities(host).map(d => `- ${d.key}: ${d.desc}`).join('\n');
}

async function applyAppIdeas({ host, m, items, opts }) {
    const ideas = items.filter(it => it.type === 'appIdea' && isPlain(it.proposed)).map(it => {
        const v = cloneSanitized(it.proposed);
        v.label = sliceGraphemes(cleanOut(v.label || 'App', 200), 18).trim() || 'App';
        v.icon = sliceGraphemes(stripHiddenTags(String(v.icon || '✨')).trim(), 1) || '✨';
        v.color = WDES.safeDesignColor(v.color, '#3b82f6');
        v.capabilities = filterValidCapabilities(v.capabilities, host);
        return v;
    });
    if (!ideas.length) return { ok: true, appliedCount: 0, result: { ideas: [] } };
    if (opts.persist === false) return { ok: true, appliedCount: ideas.length, result: { ideas } };
    const restore = snapshotMemKeys(m, ['appIdeas']);
    const cur = Array.isArray(m.appIdeas) ? m.appIdeas.slice() : [];
    const seen = new Set(cur.map(x => String(x?.label || '').toLowerCase()));
    let added = 0;
    for (const idea of ideas) {
        const k = idea.label.toLowerCase();
        if (!seen.has(k)) { seen.add(k); cur.push(Object.assign({ at: Date.now() }, idea)); added++; }
    }
    if (!added) return { ok: true, appliedCount: 0, result: { ideas } };
    m.appIdeas = cur.slice(-20);
    finish(host, { save: true });
    return { ok: true, appliedCount: added, result: { ideas }, undo: () => { restore(); finish(host, { save: true }); }, undoLabel: `App ideas (${added})` };
}

export function proposeAppIdeas(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const ownerId = str(o.ownerId, 60);
    const isShared = !ownerId;
    return runProposal(host, {
        kind: 'appIdeas', callKind: 'suggest', title: 'Custom app ideas',
        defaultSources: ['world', 'design', 'cast', 'messages'],
        maxTokens: 1200, publicOnly: isShared, withMeta: true,
        sourceOpts: ownerId ? { charId: ownerId } : {},
        buildPrompt: ({ m, collected }) => {
            const wd = m.worldDesign ? WDES.normalizeWorldDesign(m.worldDesign) : WDES.defaultWorldDesign();
            const sys = `You invent 3-5 distinctive, in-world custom phone app ideas tailored to the story's World Design Brief and motif. Request ONLY the minimal PHX capabilities strictly needed (prefer [] for self-contained apps). Never use real trademarks or reveal secrets.\nAvailable PHX capabilities:\n${capsPromptLines(host)}\nReply with ONLY JSON: { "ideas": [{ "label": "max 18 chars", "icon": "one emoji", "color": "#hex", "vibe": "", "summary": "", "request": "prompt ready for app builder", "kit": "|${AP.VALID_KITS.join('|')}", "capabilities": [], "why": "" }], "why": "one line" }`;
            return {
                system: sys,
                user: `${ownerId ? `FOR CHARACTER: ${ownerId}\n` : 'SHARED WORLD APPS\n'}${WDES.worldDesignPrompt(wd, { vibe: o.vibe || '' })}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                callOpts: { isPublic: isShared },
            };
        },
        parse: ({ json, raw, m, callMeta }) => {
            const wd = m.worldDesign ? WDES.normalizeWorldDesign(m.worldDesign) : WDES.defaultWorldDesign();
            const isSpoiled = txt => isShared
                ? checkTextSpoiler(host, m, txt)
                : (hasHiddenMysteryLeak(m, txt, { host }) || detectLeaksFlat(txt, m.cast || {}, { audience: [ownerId], isPublic: false }).length > 0);
            let spoiled = false;
            if (raw && isSpoiled(raw)) {
                spoiled = true;
                redactCallLogs(host, callMeta);
            }
            const items = [];
            for (const x of (Array.isArray(json.ideas) ? json.ideas : []).slice(0, 6)) {
                if (!isPlain(x) || !x.label) continue;
                if (isSpoiled(`${x.label || ''} ${x.vibe || ''} ${x.summary || ''} ${x.request || ''}`)) {
                    spoiled = true;
                    redactCallLogs(host, callMeta);
                    continue;
                }
                const label = sliceGraphemes(cleanOut(x.label, 200), 18).trim();
                if (!label) continue;
                const idea = {
                    label,
                    icon: sliceGraphemes(stripHiddenTags(String(x.icon || '✨')).trim(), 1) || '✨',
                    color: WDES.safeDesignColor(x.color, wd.palette.accent),
                    vibe: cleanOut(x.vibe, 160),
                    summary: cleanOut(x.summary, 300),
                    request: cleanOut(x.request || x.summary, 600),
                    kit: AP.VALID_KITS.includes(x.kit) ? x.kit : '',
                    ownerId,
                    capabilities: filterValidCapabilities(x.capabilities, host),
                };
                let reason = '';
                if (x.why) {
                    if (isSpoiled(String(x.why))) { spoiled = true; redactCallLogs(host, callMeta); }
                    else reason = cleanOut(x.why, 200);
                }
                items.push({
                    id: `idea:${items.length}`, key: `idea:${items.length}`, label: `${idea.icon} ${idea.label}`,
                    type: 'appIdea', group: 'Custom app ideas', now: null, proposed: idea,
                    checked: items.length === 0,
                    reason,
                    options: activeCapabilities(host).map(d => [d.key, d.label, d.desc]),
                });
            }
            let why = '';
            if (json.why) {
                if (isSpoiled(String(json.why))) { spoiled = true; redactCallLogs(host, callMeta); }
                else why = cleanOut(json.why, 240);
            }
            return { items, why, redacted: spoiled };
        },
        apply: applyAppIdeas,
    }, opts);
}

async function applyAppBlueprint({ host, m, proposal, items, opts }) {
    const it = items.find(x => x.type === 'appBlueprint' && isPlain(x.proposed));
    if (!it) return { ok: true, appliedCount: 0 };
    const wd = m.worldDesign ? WDES.normalizeWorldDesign(m.worldDesign) : WDES.defaultWorldDesign();
    const bp = WDES.normalizeBlueprint(it.proposed, { defaultColor: wd.palette.accent });
    bp.icon = sliceGraphemes(stripHiddenTags(String(it.proposed.icon || bp.icon || '✨')).trim(), 1) || '✨';
    bp.label = sliceGraphemes(bp.label, 18).trim() || 'App';
    bp.capabilities = filterValidCapabilities(it.proposed.capabilities ?? bp.capabilities, host);
    const pol = capPolicy();
    const rawPerms = isPlain(it.proposed.permissions) ? it.proposed.permissions : null;
    const filteredPerms = rawPerms
        ? Object.fromEntries(bp.capabilities.filter(k => hasOwn(rawPerms, k)).map(k => [k, rawPerms[k]]))
        : null;
    const permissions = AP.sanitizePermissions(filteredPerms, { capabilities: bp.capabilities, allowAllow: false, offCaps: pol.offCaps, allowCaps: pol.allowCaps });
    if (opts.persist === false) return { ok: true, appliedCount: 1, result: { blueprint: bp, permissions } };
    const restore = snapshotMemKeys(m, ['appBlueprintDraft']);
    const draft = { blueprint: bp, permissions, at: Date.now() };
    if (proposal?.meta?.ownerId && isSafeKey(proposal.meta.ownerId)) draft.ownerId = proposal.meta.ownerId;
    if (Array.isArray(proposal?.meta?.installOn) && proposal.meta.installOn.length) {
        draft.installOn = proposal.meta.installOn.filter(isSafeKey);
    }
    m.appBlueprintDraft = draft;
    finish(host, { save: true });
    return {
        ok: true, appliedCount: 1, result: { blueprint: bp, permissions },
        undo: () => { restore(); finish(host, { save: true }); },
        undoLabel: `App blueprint: ${bp.label}`,
    };
}

export function proposeAppBlueprint(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const scopeIds = [...new Set([o.ownerId, ...(Array.isArray(o.installOn) ? o.installOn : [])].map(x => str(x, 60)).filter(Boolean))];
    const isShared = scopeIds.length !== 1;
    const owner = isShared ? '' : scopeIds[0];
    return runProposal(host, {
        kind: 'appBlueprint', callKind: 'app-blueprint', title: 'Custom app blueprint',
        defaultSources: ['world', 'design', 'messages'], maxTokens: 900,
        publicOnly: isShared, withMeta: true,
        sourceOpts: owner ? { charId: owner } : {},
        buildPrompt: ({ m, collected }) => {
            const wd = m.worldDesign ? WDES.normalizeWorldDesign(m.worldDesign) : WDES.defaultWorldDesign();
            const who = owner && typeof host.charSheetFor === 'function' ? host.charSheetFor(owner) : (owner ? `owner: ${owner}` : '(shared app for this story world)');
            const reqRaw = str(o.request, 1000);
            const dirRaw = str(o.direction, 1000);
            const req = reqRaw || dirRaw || 'Invent an app that fits this story world and character.';
            const extraDir = (reqRaw && dirRaw && dirRaw !== reqRaw) ? `\nUSER DIRECTION: ${dirRaw}` : '';
            return {
                system: `${P.APP_BLUEPRINT_SYSTEM}\nSTRICT MINIMAL PERMISSIONS: request ONLY capabilities from this list that a core feature cannot work without (use [] when local PHX.state is enough; never request placeholder or unlisted capabilities):\n${capsPromptLines(host)}`,
                user: `CHARACTER:\n${who}\n\n${WDES.worldDesignPrompt(wd, { vibe: o.vibe || '' })}\n\n${srcBlock(collected)}\n\nREQUEST: ${req}${extraDir}\n\nWrite the JSON now.`,
                callOpts: { isPublic: isShared },
                meta: { ownerId: owner, installOn: scopeIds, isShared },
            };
        },
        parse: ({ json, raw, m, callMeta }) => {
            const wd = m.worldDesign ? WDES.normalizeWorldDesign(m.worldDesign) : WDES.defaultWorldDesign();
            const src = isPlain(json.blueprint) ? json.blueprint : json;
            const bp = WDES.normalizeBlueprint(src, { fallbackVibe: o.vibe || '', defaultColor: wd.palette.accent });
            bp.icon = sliceGraphemes(stripHiddenTags(String(src.icon || bp.icon || '✨')).trim(), 1) || '✨';
            bp.label = sliceGraphemes(bp.label, 18).trim() || 'App';
            const rawCaps = Array.isArray(src.capabilities)
                ? src.capabilities.map(x => {
                    if (typeof x === 'string') return x.trim().toLowerCase();
                    if (isPlain(x)) return String(x.id || x.name || '').trim().toLowerCase();
                    return '';
                }).filter(Boolean)
                : [];
            bp.capabilities = filterValidCapabilities(bp.capabilities, host);
            const dropped = rawCaps.filter(k => k && !bp.capabilities.includes(k));
            if (isShared && (checkTextSpoiler(host, m, WDES.formatBlueprintPrompt(bp)) || checkTextSpoiler(host, m, raw))) {
                redactCallLogs(host, callMeta);
                return { error: 'The drafted app blueprint referenced a hidden detail, so it was discarded.', redacted: true };
            }
            const pol = capPolicy();
            const permissions = AP.sanitizePermissions(null, { capabilities: bp.capabilities, allowAllow: false, offCaps: pol.offCaps, allowCaps: pol.allowCaps });
            const warnings = dropped.length ? [`Dropped unsupported/placeholder capabilities: ${[...new Set(dropped)].join(', ')}.`] : [];
            return {
                items: [{
                    id: 'blueprint', key: 'blueprint', label: `${bp.icon} ${bp.label}`,
                    type: 'appBlueprint', group: 'Blueprint',
                    now: m.appBlueprintDraft?.blueprint ? cloneSanitized(m.appBlueprintDraft.blueprint) : null,
                    proposed: Object.assign({}, bp, { permissions }),
                    checked: true,
                    options: activeCapabilities(host).map(d => [d.key, d.label, d.desc]),
                    meta: { permissions, droppedCapabilities: dropped },
                }],
                warnings,
                meta: { blueprint: bp, permissions },
            };
        },
        apply: applyAppBlueprint,
    }, opts);
}

/* ------------------------------------------------------------------ 11. appTheme & themeAppsAIWith */

const APP_THEME_PROPOSE_SYSTEM = `You rename the built-in apps on story characters' phones so the home screen fits the story's world, era, and tone (brand-like names, 1-2 words, max ${APP_LABEL_MAX} characters). For each app keep its purpose; pick ONE emoji icon and a hex colour that suits the brand. Never use real trademarks or reveal secrets.
Reply with ONLY JSON: { "apps": [{ "id": "app id from the list", "label": "", "icon": "one emoji", "color": "#hex", "why": "" }], "why": "one line" }`;

async function applyAppTheme({ host, m, s, proposal, items, opts, alive }) {
    const target = (opts.target || proposal.target || 'chat') === 'card' ? 'card' : 'chat';
    const providerOpts = isPlain(opts.providerOpts) ? opts.providerOpts : proposal.meta?.providerOpts;
    const step = m ? normalizeSetupStep(opts?.setupStep || proposal?.meta?.setupStep) : '';
    const restoreStep = step ? snapshotMemKeys(m, ['setupSteps']) : null;
    const res = await applyAppThemeItems(host, m, s, items, { target, force: !!opts.force, alive, providerOpts });
    if (!res.ok) return res;
    const markedStep = !!(step && res.appliedCount > 0);
    if (markedStep) markSetupStep(m, step);
    finish(host, { save: markedStep || target !== 'card' || items.some(i => i.key.startsWith('design.')), rebuild: true, popout: true, decorate: true, theme: true });
    const baseUndo = res.undo;
    const undo = markedStep ? async () => {
        const isAlive = typeof alive === 'function' ? alive : () => true;
        if (typeof baseUndo === 'function') {
            const ur = await baseUndo();
            if (ur && ur.ok === false) return ur;
        }
        if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
        restoreStep();
        finish(host, { save: true });
        return { ok: true };
    } : baseUndo;
    return Object.assign(res, { undo, undoLabel: target === 'card' ? 'App theme (card)' : 'App theme (chat)', result: { target, skinCount: res.skinCount } });
}

export function proposeAppTheme(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const target = o.target === 'card' ? 'card' : 'chat';
    const po = buildProviderOpts(o);
    const hasProv = !!getThemeProposeProvider();
    const rawStyled = po.providerOpts.includeStyled !== undefined ? po.providerOpts.includeStyled : o.includeStyled;
    const rawDeep = po.providerOpts.includeDeep !== undefined ? po.providerOpts.includeDeep : o.includeDeep;
    const wantsStyled = hasProv && (rawStyled === undefined ? true : normalizeBool(rawStyled));
    const wantsDeep = hasProv && normalizeBool(rawDeep);
    const maxTokens = 1500 + (wantsStyled ? 400 : 0) + (wantsDeep ? 700 : 0) + (o.includeDesign ? 500 : 0);
    return runProposal(host, {
        kind: 'appTheme', callKind: 'suggest', title: 'Theme home screen apps',
        defaultSources: ['world', 'design', 'messages', 'card'],
        maxTokens, publicOnly: true, withMeta: true, worldUse: 'apps',
        buildPrompt: ({ m, s, collected }) => {
            const list = themeAppList(host, { target, opts: o });
            const prov = getThemeProposeProvider();
            let extraHint = '';
            if (prov && typeof prov.promptHint === 'function') {
                try { extraHint = String(prov.promptHint({ host, m, s, apps: list, opts: po.opts, providerOpts: po.providerOpts }) || ''); } catch (e) { /* ignore */ }
            }
            const designHint = o.includeDesign ? '\nAlso include "worldDesign": { "era", "techLevel", "motif", "surfaceMode", "palette": { "bg", "surface", "surface2", "ink", "muted", "accent", "border", "danger", "ok" }, "fonts": { "heading", "body", "mono" }, "shape": { "radius", "borderWidth", "elevation", "texture" }, "idioms": { "currency", "units", "dateFormat", "tld", "brandRegister", "microcopyTone" }, "avoid": [] }.' : '';
            const appRows = list.map(a => `${a.id} | ${APP_PURPOSE[a.type] || a.type || a.id} | ${a.label} | ${a.icon}`).join('\n');
            return {
                system: APP_THEME_PROPOSE_SYSTEM + designHint + (extraHint ? '\n' + extraHint : ''),
                user: `APPS (id | what it does | current name | icon):\n${appRows}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                target,
                callOpts: { isPublic: true },
                meta: { target, cardThemeInfo: cardThemeInfoWith(host), appIds: list.map(a => a.id), providerOpts: po.providerOpts },
            };
        },
        parse: ({ json, raw, m, s, callMeta }) => {
            const list = themeAppList(host, { target, opts: o });
            const warnings = [];
            const parsed = parseAppThemeItems(host, m, s, json, list, Object.assign({}, o, { target }), { callMeta, warnings });
            let spoiled = parsed.spoiled;
            if (raw && checkTextSpoiler(host, m, raw)) { spoiled = true; redactCallLogs(host, callMeta); }
            let why = '';
            if (json.why) {
                if (checkTextSpoiler(host, m, String(json.why))) { spoiled = true; redactCallLogs(host, callMeta); }
                else why = cleanOut(json.why, 240);
            }
            return { items: parsed.items, why, warnings, target, redacted: spoiled };
        },
        apply: applyAppTheme,
    }, o);
}

/** Backward-compatible `themeAppsAI(note, opts)` wrapper. */
export async function themeAppsAIWith(host, note = '', opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const merged = Object.assign({ note }, o);
    if (o.proposeOnly || o.estimateOnly || o.dryRun) return proposeAppTheme(host, merged);
    const t = toast(host, 'info', 'Theming the home screen…', 'Phone Sim', { timeOut: 0 });
    try {
        const res = await proposeAppTheme(host, merged);
        if (!res.ok || !res.proposal) {
            if (!res.aborted) toast(host, 'error', res.error || 'Theme failed.', 'Phone Sim: theme failed');
            return 0;
        }
        const applied = await applyProposal(host, res.proposal, null, { target: o.target || 'chat', force: !!o.force });
        if (!applied.ok) {
            if (!applied.aborted) toast(host, 'error', applied.error || 'Theme apply failed.', 'Phone Sim: theme failed');
            return 0;
        }
        const n = applied.appliedCount;
        const appN = typeof applied.result?.skinCount === 'number' ? applied.result.skinCount : n;
        const extraN = Math.max(0, n - appN);
        const where = o.target === 'card' ? 'this card' : 'this story';
        const msg = extraN === 0
            ? `${appN} app${appN === 1 ? '' : 's'} themed for ${where}.`
            : (appN > 0
                ? `${appN} app${appN === 1 ? '' : 's'} and ${extraN} theme setting${extraN === 1 ? '' : 's'} updated for ${where}.`
                : `${extraN} theme setting${extraN === 1 ? '' : 's'} updated for ${where}.`);
        toast(host, 'success', msg);
        return n;
    } finally {
        clearToast(host, t);
    }
}

/* ------------------------------------------------------------------ 12. imageStyle & photoTriggers */

const IMAGE_STYLE_SYSTEM = `You write a concise, reusable image-generation style prompt ("style") and optional "negative" prompt matching the story's era, genre, and World Design Brief (e.g. "candid 35mm smartphone photo, overcast coastal light, muted slate tones"). Never include character names, secrets, spoilers, or artist/trademark names.
Reply with ONLY JSON: { "style": "", "negative": "", "why": "one line" }`;

async function applyImageStyle({ host, m, items, opts }) {
    if (!m && opts.scope === 'chat') return { ok: false, error: 'No active chat for chat-scoped settings.' };
    const entries = [];
    for (const it of items) {
        if ((it.key === 'images.style' || it.key === 'images.negative') && !isSealedPlaceholder(it.proposed)) {
            entries.push([it.key, cleanOut(it.proposed, 600)]);
        }
    }
    const { count, restore } = applySettingPaths(host, entries, { scope: m ? (opts.scope || '') : 'global' });
    return { ok: true, appliedCount: count, undo: restore, undoLabel: 'Image style' };
}

export function proposeImageStyle(host, opts = {}) {
    return runProposal(host, {
        kind: 'imageStyle', callKind: 'pictures', title: 'Image generation style',
        defaultSources: ['world', 'design', 'card'], maxTokens: 400, publicOnly: true, withMeta: true, allowNoMem: true, worldUse: 'images',
        buildPrompt: ({ m, s, collected, opts: o }) => {
            if (!m && o.scope === 'chat') return { error: 'No active chat for chat-scoped settings.' };
            return {
                system: IMAGE_STYLE_SYSTEM,
                user: `CURRENT STYLE: ${s.images?.style || '(none)'}\nCURRENT NEGATIVE: ${s.images?.negative || '(none)'}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                callOpts: { isPublic: true },
                meta: { allowNoMem: true },
            };
        },
        parse: ({ json, raw, m, s, callMeta }) => {
            const items = [];
            const warnings = [];
            let spoiled = false;
            if (m && raw && checkTextSpoiler(host, m, raw)) { spoiled = true; redactCallLogs(host, callMeta); }
            let why = '';
            if (json.why) {
                if (m && checkTextSpoiler(host, m, String(json.why))) { spoiled = true; redactCallLogs(host, callMeta); }
                else why = cleanOut(json.why, 240);
            }
            if (json.style) {
                if (m && checkTextSpoiler(host, m, String(json.style))) { spoiled = true; redactCallLogs(host, callMeta); warnings.push('Dropped image style because it referenced a hidden detail.'); }
                else items.push({ id: 'images.style', key: 'images.style', label: 'Image style prompt', type: 'textarea', group: 'Images', now: s.images?.style || '', proposed: cleanOut(json.style, 600), reason: str(why, 200) });
            }
            if (json.negative) {
                if (m && checkTextSpoiler(host, m, String(json.negative))) { spoiled = true; redactCallLogs(host, callMeta); warnings.push('Dropped negative prompt because it referenced a hidden detail.'); }
                else items.push({ id: 'images.negative', key: 'images.negative', label: 'Negative prompt', type: 'textarea', group: 'Images', now: s.images?.negative || '', proposed: cleanOut(json.negative, 600), checked: false });
            }
            return { items, why, warnings, redacted: spoiled };
        },
        apply: applyImageStyle,
    }, opts);
}

const PHOTO_TRIGGERS_SYSTEM = `You suggest visual-narrative metadata and triggers for ONE stored photo in an interactive story's phone simulation.
Reveal states: ${AM.REVEAL_STATES.join('|')}.
Trigger actions: ${AM.TRIGGER_ACTIONS.join('|')}.
Trigger types: ${TRIGGER_TYPES.map(x => x[0]).join('|')}.
Only reference provided cast IDs and event IDs. Never reveal hidden mystery identities or secret real names.
Reply with ONLY JSON:
{ "subjects": ["castId"], "eventIds": ["eventId"],
  "triggers": [{ "type": "keywords", "words": "" }], "triggerMatch": "all|any",
  "triggerAction": "suggest-in-inbox", "triggerEventId": "",
  "narrativeNote": "short author/AI note on what the photo means",
  "onViewed": { "enabled": false, "flag": "", "knows": "", "knowsAbout": "", "eventId": "", "beat": "", "once": true },
  "revealState": "locked|held|released",
  "virtualPath": "folder/subfolder",
  "why": "one line" }`;

function photoAboutHiddenIds(host, m, meta) {
    if (!m || !isPlain(m.cast) || !isPlain(meta)) return [];
    const out = new Set();
    if (typeof host?.assetAboutIds === 'function') {
        for (const id of host.assetAboutIds(m, meta) || []) if (id) out.add(String(id));
    }
    const checkRef = v => {
        if (!v) return;
        const r = AM.resolveCharRef(m, v) || resolveCastId(host, m, v) || String(v).trim();
        if (r && isSafeKey(r) && hasOwn(m.cast, r) && isHiddenMysteryChar(m.cast[r])) out.add(r);
    };
    checkRef(AM.resolveAssetOwner(meta, m));
    checkRef(meta.owner);
    for (const s of Array.isArray(meta.subjects) ? meta.subjects : []) checkRef(s);
    for (const s of Array.isArray(meta.subjectIds) ? meta.subjectIds : []) checkRef(s);
    for (const t of Array.isArray(meta.triggerTargets) ? meta.triggerTargets : []) checkRef(t);
    if (isPlain(meta.onViewed)) checkRef(meta.onViewed.knowsAbout);
    if (meta.arcId && Array.isArray(m.quests)) {
        const arc = m.quests.find(q => q && q.id === meta.arcId);
        if (arc) {
            for (const mc of ARCS.arcLinkedMysteries(m, arc)) {
                if (isHiddenMysteryChar(mc) && mc.id) out.add(mc.id);
            }
        }
    }
    return [...out];
}

function isPhotoTextSpoiled(host, m, txt, meta, aboutHidden = [], { isPath = false } = {}) {
    const raw = String(txt == null ? '' : txt);
    if (!raw.trim() || !m) return false;
    const samples = isPath ? expandPathVariants(raw) : [raw];
    for (const smp of samples) {
        if (hasHiddenMysteryLeak(m, smp, { host, aboutIds: aboutHidden })) return true;
        if (detectLeaksFlat(smp, m.cast || {}, { isPublic: true }).length > 0) return true;
        if (typeof host?.redactAssetText === 'function') {
            for (const v of scanVariants(smp)) {
                if (host.redactAssetText(m, v, meta, aboutHidden) !== v) return true;
            }
        }
    }
    return false;
}

function redactPhotoText(host, m, txt, meta, aboutHidden = [], { isPath = false, fallback = HIDDEN_PLACEHOLDER } = {}) {
    const raw = String(txt == null ? '' : txt);
    if (!raw) return '';
    if (isPhotoTextSpoiled(host, m, raw, meta, aboutHidden, { isPath })) return fallback;
    return stripHiddenTags(raw);
}

function redactPhotoValue(host, m, val, meta, aboutHidden = [], { isPath = false } = {}) {
    if (val == null) return val;
    if (typeof val === 'string') return redactPhotoText(host, m, val, meta, aboutHidden, { isPath });
    if (Array.isArray(val)) return val.map(x => redactPhotoValue(host, m, x, meta, aboutHidden, { isPath }));
    if (isPlain(val)) {
        const out = {};
        for (const [k, v] of Object.entries(val)) {
            if (!isSafeKey(k)) continue;
            out[k] = redactPhotoValue(host, m, v, meta, aboutHidden, { isPath: isPath || k === 'flag' || k === 'knowsAbout' || k === 'eventId' || k === 'id' || k === 'key' || k === 'file' || k === 'virtualPath' });
        }
        return out;
    }
    return val;
}

function redactPhotoMetaView(host, m, meta, aboutHidden = [], hideFromMe = false) {
    if (!isPlain(meta)) return meta;
    const copy = cloneSanitized(meta);
    for (const f of ['id', 'key', 'url', 'file', 'virtualPath', 'arcId', 'eventId', 'triggerEventId']) {
        if (typeof copy[f] === 'string' && copy[f]) copy[f] = redactPhotoText(host, m, copy[f], meta, aboutHidden, { isPath: true });
    }
    if (typeof copy.desc === 'string') copy.desc = redactPhotoText(host, m, copy.desc, meta, aboutHidden);
    if (typeof copy.narrativeNote === 'string') copy.narrativeNote = redactPhotoText(host, m, copy.narrativeNote, meta, aboutHidden);
    if (Array.isArray(copy.tags)) copy.tags = copy.tags.map(t => redactPhotoText(host, m, t, meta, aboutHidden, { isPath: true }));
    if (Array.isArray(copy.eventIds)) copy.eventIds = copy.eventIds.map(e => redactPhotoText(host, m, e, meta, aboutHidden, { isPath: true }));
    if (Array.isArray(copy.triggers)) copy.triggers = redactPhotoValue(host, m, copy.triggers, meta, aboutHidden);
    if (isPlain(copy.onViewed)) copy.onViewed = redactPhotoValue(host, m, copy.onViewed, meta, aboutHidden);
    if (hideFromMe) {
        if (typeof copy.owner === 'string') copy.owner = redactPhotoText(host, m, copy.owner, meta, aboutHidden, { isPath: true });
        if (Array.isArray(copy.subjectIds)) copy.subjectIds = copy.subjectIds.map(s => redactPhotoText(host, m, s, meta, aboutHidden, { isPath: true }));
    }
    return copy;
}

function snapshotPhotoStateEntry(m, meta) {
    const hadMap = !!(m && hasOwn(m, 'photoState'));
    const mapWasPlain = !!(m && isPlain(m.photoState));
    const existingKeysBefore = new Set(mapWasPlain ? Object.keys(m.photoState) : []);
    const entries = new Map();
    const isScoped = meta && (meta.circuit === 'library' || meta.circuit === 'inbox');
    const addKey = (k, { assumeAbsent = false } = {}) => {
        if (!isSafeKey(k) || entries.has(k)) return;
        if (assumeAbsent) {
            if (!existingKeysBefore.has(k)) entries.set(k, [false, undefined]);
            return;
        }
        const had = mapWasPlain && hasOwn(m.photoState, k);
        entries.set(k, [had, had ? cloneSanitized(m.photoState[k]) : undefined]);
    };
    const track = (it, assumeAbsent = false) => {
        if (!isPlain(it)) return;
        addKey(AM.photoStateKey(it), { assumeAbsent });
        addKey(it.key, { assumeAbsent });
        addKey(it.id, { assumeAbsent });
        if (isSafeKey(it.assetId)) {
            if (!isScoped) addKey(it.assetId, { assumeAbsent });
            else if (isPlain(m.photoState) && hasOwn(m.photoState, it.assetId)) {
                const sc = m.photoState[it.assetId]?.scope || '';
                if (!sc || sc === meta.circuit) addKey(it.assetId, { assumeAbsent });
            }
        }
        if (Array.isArray(it.aliases)) for (const a of it.aliases) addKey(a, { assumeAbsent });
    };
    track(meta, false);
    return {
        track: it => track(it, true),
        restore: () => {
            if (!m) return false;
            let changed = false;
            if (!isPlain(m.photoState)) {
                if ([...entries.values()].some(([had]) => had)) { m.photoState = {}; changed = true; }
                else return false;
            }
            for (const [k, [had, val]] of entries.entries()) {
                const curHad = hasOwn(m.photoState, k);
                if (had) {
                    const nextJson = JSON.stringify(val);
                    if (!curHad || JSON.stringify(m.photoState[k]) !== nextJson) {
                        m.photoState[k] = cloneSanitized(val);
                        changed = true;
                    }
                } else if (curHad) {
                    delete m.photoState[k];
                    changed = true;
                }
            }
            if (!hadMap && isPlain(m.photoState) && !Object.keys(m.photoState).length) {
                delete m.photoState;
                changed = true;
            }
            return changed;
        },
    };
}

function isPhotoSensitive(host, m, meta) {
    if (!meta) return { sensitive: true, hideFromMe: false, aboutHidden: [] };
    const aboutHidden = photoAboutHiddenIds(host, m, meta);
    const pathParts = [
        meta.id, meta.key, meta.file, meta.virtualPath, meta.arcId, meta.eventId, meta.triggerEventId,
        ...(Array.isArray(meta.tags) ? meta.tags : []),
        ...(Array.isArray(meta.eventIds) ? meta.eventIds : []),
        meta.onViewed?.flag, meta.onViewed?.knowsAbout, meta.onViewed?.eventId,
    ].filter(Boolean).flatMap(expandPathVariants);
    const textBlob = [
        meta.desc, meta.narrativeNote, meta.onViewed?.knows, meta.onViewed?.beat,
        collectStrings(meta.triggers),
        ...pathParts,
    ].filter(Boolean).join(' ');
    const hideFromMe = aboutHidden.length > 0 || hasHiddenMysteryLeak(m, textBlob, { host, aboutIds: aboutHidden });
    const sensitive = hideFromMe
        || meta.revealState !== 'released'
        || !!meta.hidden
        || meta.role === 'event'
        || (Array.isArray(meta.never) && meta.never.length > 0)
        || meta.share === 'private'
        || !!meta.arcId
        || !!meta.narrativeNote
        || !!(meta.onViewed && (meta.onViewed.enabled || meta.onViewed.knows || meta.onViewed.beat || meta.onViewed.flag))
        || checkTextSpoiler(host, m, textBlob, { aboutIds: aboutHidden });
    return { sensitive, hideFromMe, aboutHidden };
}

async function applyPhotoTriggers({ host, m, proposal, items, alive }) {
    const isAlive = typeof alive === 'function' ? alive : hostSnapshot(host).alive;
    const ref = String(proposal.meta?.photoRef || '').trim();
    if (!ref || typeof host.saveAssetMeta !== 'function' || typeof host.getAssetMeta !== 'function') {
        return { ok: false, error: 'Photo metadata API is unavailable.' };
    }
    const prev = host.getAssetMeta(ref);
    if (!prev) {
        const safeRef = redactPhotoText(host, m, ref, null, [], { isPath: true });
        return { ok: false, error: `Photo "${safeRef}" not found.` };
    }
    if (prev.circuit === 'other') {
        return { ok: false, error: 'Cannot edit photos belonging to another chat.' };
    }
    const psSnap = snapshotPhotoStateEntry(m, prev);
    const allowed = new Set(['subjects', 'eventIds', 'triggers', 'triggerMatch', 'triggerAction', 'triggerEventId', 'narrativeNote', 'onViewed', 'revealState', 'virtualPath']);
    const patch = {};
    const undoPatch = {};
    for (const it of items) {
        if (!allowed.has(it.key)) continue;
        if (it.key === 'subjects') {
            patch.subjects = listStr(it.proposed, 20, 64).map(x => resolveCastId(host, m, x) || x).filter(isSafeKey);
            undoPatch.subjects = Array.isArray(prev.subjects) ? prev.subjects.slice() : [];
        } else if (it.key === 'eventIds') {
            patch.eventIds = listStr(it.proposed, 12, 80);
            undoPatch.eventIds = Array.isArray(prev.eventIds) ? prev.eventIds.slice() : [];
        } else if (it.key === 'triggers') {
            patch.triggers = AM.normalizeTriggers(it.proposed);
            undoPatch.triggers = cloneSanitized(prev.triggers || []);
        } else if (it.key === 'triggerMatch') {
            patch.triggerMatch = it.proposed === 'any' ? 'any' : 'all';
            undoPatch.triggerMatch = prev.triggerMatch === 'any' ? 'any' : 'all';
        } else if (it.key === 'triggerAction') {
            if (!TRIGGER_ACTION_SET.has(it.proposed)) continue;
            patch.triggerAction = it.proposed;
            undoPatch.triggerAction = prev.triggerAction || '';
        } else if (it.key === 'triggerEventId') {
            patch.triggerEventId = str(it.proposed, 80);
            undoPatch.triggerEventId = prev.triggerEventId || '';
        } else if (it.key === 'narrativeNote') {
            if (isSealedPlaceholder(it.proposed)) continue;
            const note = cleanOut(it.proposed, 600);
            if (isSealedPlaceholder(note)) continue;
            patch.narrativeNote = note;
            undoPatch.narrativeNote = prev.narrativeNote || '';
        } else if (it.key === 'onViewed') {
            if (isPlain(it.proposed) && [it.proposed.flag, it.proposed.knows, it.proposed.beat, it.proposed.knowsAbout].some(isSealedPlaceholder)) continue;
            const ov = it.proposed ? AM.normalizeOnViewed(it.proposed) : null;
            if (ov) {
                ov.flag = cleanOut(ov.flag, 80);
                ov.knows = cleanOut(ov.knows, 300);
                ov.beat = cleanOut(ov.beat, 300);
            }
            patch.onViewed = ov;
            undoPatch.onViewed = prev.onViewed ? cloneSanitized(prev.onViewed) : null;
        } else if (it.key === 'revealState') {
            if (!REVEAL_STATE_SET.has(it.proposed)) continue;
            patch.revealState = it.proposed;
            if (hasOwn(prev, 'rawRevealState')) {
                undoPatch.revealState = REVEAL_STATE_SET.has(prev.rawRevealState)
                    ? prev.rawRevealState
                    : (prev.rawReleased === true ? 'released' : '');
            } else {
                undoPatch.revealState = REVEAL_STATE_SET.has(prev.revealState) ? prev.revealState : '';
            }
        } else if (it.key === 'virtualPath') {
            if (isSealedPlaceholder(it.proposed)) continue;
            patch.virtualPath = AM.sanitizeVirtualPath(stripHiddenTags(String(it.proposed || '')));
            undoPatch.virtualPath = prev.virtualPathCustom ? (prev.virtualPath || '') : '';
        }
    }
    const keys = Object.keys(patch);
    if (!keys.length) return { ok: true, appliedCount: 0 };
    let updated;
    try {
        updated = await host.saveAssetMeta(ref, patch);
    } catch (e) {
        if (isAlive() && psSnap.restore()) finish(host, { save: true });
        if (!isAlive()) return { ok: false, aborted: true, appliedCount: 0 };
        return { ok: false, error: `Failed to save photo metadata: ${String(e?.message || e)}` };
    }
    if (!isAlive()) return { ok: false, aborted: true, appliedCount: 0 };
    if (!updated) {
        if (psSnap.restore()) finish(host, { save: true });
        return { ok: false, error: 'Failed to save photo metadata.' };
    }
    psSnap.track(updated);
    const sensPrev = isPhotoSensitive(host, m, prev);
    const sensAfter = isPhotoSensitive(host, m, updated);
    const aboutAll = [...new Set([...sensPrev.aboutHidden, ...sensAfter.aboutHidden])];
    const isHid = !!(proposal.meta?.hideFromMe || sensPrev.hideFromMe || sensAfter.hideFromMe);
    const safeLabel = redactPhotoText(host, m, prev.id || prev.file || ref, prev, aboutAll, { isPath: true });
    return {
        ok: true,
        appliedCount: keys.length,
        result: { meta: redactPhotoMetaView(host, m, updated, aboutAll, isHid) },
        undoLabel: `Photo triggers: ${safeLabel || 'photo'}`,
        undo: async () => {
            if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
            const curMeta = host.getAssetMeta(ref) || updated;
            const beforeUndoSnap = snapshotPhotoStateEntry(m, curMeta);
            let r;
            try {
                r = await host.saveAssetMeta(ref, undoPatch);
            } catch (e) {
                if (isAlive() && beforeUndoSnap.restore()) finish(host, { save: true });
                if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
                return { ok: false, error: `Failed to restore photo metadata: ${String(e?.message || e)}` };
            }
            if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
            if (!r) {
                if (beforeUndoSnap.restore()) finish(host, { save: true });
                return { ok: false, error: 'Failed to restore photo metadata.' };
            }
            psSnap.track(r);
            psSnap.restore();
            finish(host, { save: true, rebuild: true, popout: true });
            return { ok: true };
        },
    };
}

export function proposePhotoTriggers(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const ref = str(o.idOrKey || o.photoId || o.key || o.id, 240);
    const m0 = getMem(host);
    const meta0 = (ref && typeof host?.getAssetMeta === 'function') ? host.getAssetMeta(ref) : null;
    const sens0 = isPhotoSensitive(host, m0, meta0);
    return runProposal(host, {
        kind: 'photoTriggers', callKind: 'suggest', title: 'Photo narrative triggers',
        defaultSources: ['cast', 'world', 'arcs', 'messages'],
        maxTokens: 900, redactLog: sens0.sensitive || !!o.redactLog, withMeta: true,
        buildPrompt: ({ m, s, collected }) => {
            if (!ref) return { error: 'Missing photo id or key.' };
            const meta = typeof host.getAssetMeta === 'function' ? host.getAssetMeta(ref) : null;
            if (!meta) {
                const safeRef = redactPhotoText(host, m, ref, null, [], { isPath: true });
                return { error: `Photo "${safeRef}" not found.` };
            }
            if (meta.circuit === 'other') {
                return { error: 'Cannot suggest triggers for a photo belonging to another chat.' };
            }
            const sens = isPhotoSensitive(host, m, meta);
            const about = sens.aboutHidden;
            const red = (v, isPath = false) => redactPhotoText(host, m, v, meta, about, { isPath, fallback: '' });
            const rawSubjects = (Array.isArray(meta.subjectIds) && meta.subjectIds.length)
                ? meta.subjectIds
                : AM.resolveAssetSubjects(meta, m);
            const safeSubjects = rawSubjects.map(sid => red(sid, true)).filter(Boolean);
            const events = (m.events || []).filter(e => e && e.id).map(e => {
                const nm = redactPhotoText(host, m, maskSensitiveText(e.name || e.id, m, s).text, meta, about);
                return `${e.id}: ${nm}`;
            }).join(', ') || '(none)';
            const photoInfo = {
                id: red(meta.id || '', true),
                file: red(meta.file || '', true),
                kind: meta.kind || '',
                bucket: meta.bucket || '',
                owner: red(AM.resolveAssetOwner(meta, m) || meta.owner || '', true),
                subjects: safeSubjects,
                eventIds: (Array.isArray(meta.eventIds) ? meta.eventIds : []).map(e => red(e, true)).filter(Boolean),
                arcId: red(meta.arcId || '', true),
                desc: redactPhotoText(host, m, meta.desc || '', meta, about),
                narrativeNote: sens.hideFromMe ? '' : redactPhotoText(host, m, meta.narrativeNote || '', meta, about),
                tags: (Array.isArray(meta.tags) ? meta.tags : []).map(t => red(t, true)).filter(Boolean),
                revealState: meta.revealState || 'held',
                virtualPath: red(meta.virtualPath || '', true),
                triggerAction: meta.triggerAction || '',
                triggers: sens.hideFromMe ? [] : redactPhotoValue(host, m, meta.triggers || [], meta, about),
                onViewed: (!sens.hideFromMe && isPlain(meta.onViewed)) ? redactPhotoValue(host, m, meta.onViewed, meta, about) : null,
            };
            let photoRef = meta.key || ref;
            if (isPhotoTextSpoiled(host, m, photoRef, meta, about, { isPath: true })) {
                for (const cand of [meta.assetId, meta.id]) {
                    if (cand && !isPhotoTextSpoiled(host, m, cand, meta, about, { isPath: true })) {
                        const probe = host.getAssetMeta(cand);
                        if (probe && probe.key === meta.key) { photoRef = cand; break; }
                    }
                }
            }
            return {
                system: PHOTO_TRIGGERS_SYSTEM,
                user: `PHOTO: ${JSON.stringify(photoInfo)}\nEVENTS: ${events}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                redactLog: sens.sensitive || !!o.redactLog,
                meta: { photoRef, hideFromMe: sens.hideFromMe, sensitive: sens.sensitive },
            };
        },
        parse: ({ json, m, s, built, callMeta }) => {
            const meta = typeof host.getAssetMeta === 'function' ? host.getAssetMeta(built.meta.photoRef) : null;
            if (!meta) return { error: 'Photo not found.', redacted: !!built.meta.sensitive };
            if (meta.circuit === 'other') return { error: 'Cannot suggest triggers for a photo belonging to another chat.', redacted: !!built.meta.sensitive };
            const sens = isPhotoSensitive(host, m, meta);
            const hideFromMe = !!(built.meta.hideFromMe || sens.hideFromMe);
            const about = sens.aboutHidden;
            let anySpoiled = false;
            const checkSpoil = (txt, isPath = false) => {
                const hit = isPhotoTextSpoiled(host, m, txt, meta, about, { isPath });
                if (hit) { anySpoiled = true; redactCallLogs(host, callMeta); }
                return hit;
            };
            const castOpts = Object.values(m.cast || {})
                .filter(c => c && isSafeKey(c.id) && !isHiddenMysteryChar(c))
                .map(c => {
                    const safeNm = maskSensitiveText(c.name || c.id, m, s, { allowSecrets: false, allowHiddenMystery: false }).text;
                    return [c.id, safeNm || c.id];
                });
            const evIds = new Set((m.events || []).map(e => e && e.id).filter(Boolean));
            const evOpts = (m.events || []).filter(e => e && e.id).map(e => {
                const masked = maskSensitiveText(e.name || e.id, m, s, { allowSecrets: false, allowHiddenMystery: false }).text;
                const safeNm = redactPhotoText(host, m, masked, meta, about);
                return [e.id, safeNm || e.id];
            });
            const items = [];
            const subjects = [...new Set((Array.isArray(json.subjects) ? json.subjects : []).map(x => resolveCastId(host, m, x)).filter(Boolean))]
                .filter(sid => !hideFromMe || !checkSpoil(sid, true));
            const rawNowSubjects = (Array.isArray(meta.subjectIds) && meta.subjectIds.length) ? meta.subjectIds : AM.resolveAssetSubjects(meta, m);
            const nowSubjects = hideFromMe ? rawNowSubjects.filter(sid => !isPhotoTextSpoiled(host, m, sid, meta, about, { isPath: true })) : rawNowSubjects;
            if (hasOwn(json, 'subjects')) items.push({ id: 'subjects', key: 'subjects', label: 'Subjects', type: 'multiselect', group: 'Links', now: nowSubjects, proposed: subjects, options: castOpts });
            const rawEvs = Array.isArray(json.eventIds) ? json.eventIds : (json.eventId ? [json.eventId] : null);
            if (rawEvs) {
                const propEvs = rawEvs.map(String).filter(id => evIds.has(id) && !checkSpoil(id, true));
                const nowEvs = (meta.eventIds || []).filter(id => !isPhotoTextSpoiled(host, m, id, meta, about, { isPath: true }));
                items.push({ id: 'eventIds', key: 'eventIds', label: 'Linked events', type: 'multiselect', group: 'Links', now: nowEvs, proposed: propEvs, options: evOpts });
            }
            if (hasOwn(json, 'triggers')) {
                const trigSpoiled = checkSpoil(collectStrings(json.triggers));
                const nowTrigSpoiled = isPhotoTextSpoiled(host, m, collectStrings(meta.triggers || []), meta, about);
                items.push({
                    id: 'triggers', key: 'triggers', label: 'Triggers', type: 'triggers', group: 'Trigger',
                    now: nowTrigSpoiled ? [] : (meta.triggers || []),
                    proposed: trigSpoiled ? [] : AM.normalizeTriggers(json.triggers),
                    redacted: trigSpoiled, disabled: trigSpoiled,
                    checked: trigSpoiled ? false : undefined,
                });
            }
            if (hasOwn(json, 'triggerMatch')) items.push({ id: 'triggerMatch', key: 'triggerMatch', label: 'Trigger match', type: 'select', group: 'Trigger', now: meta.triggerMatch || 'all', proposed: json.triggerMatch === 'any' ? 'any' : 'all', options: [['all', 'All'], ['any', 'Any']] });
            if (TRIGGER_ACTION_SET.has(json.triggerAction)) items.push({ id: 'triggerAction', key: 'triggerAction', label: 'Trigger action', type: 'select', group: 'Trigger', now: meta.triggerAction || '', proposed: json.triggerAction, options: AM.TRIGGER_ACTIONS.slice() });
            if (json.triggerEventId && evIds.has(String(json.triggerEventId)) && !checkSpoil(String(json.triggerEventId), true)) {
                items.push({ id: 'triggerEventId', key: 'triggerEventId', label: 'Event to fire', type: 'select', group: 'Trigger', now: meta.triggerEventId || '', proposed: String(json.triggerEventId), options: evOpts });
            }
            if (hasOwn(json, 'narrativeNote')) {
                const rawNote = String(json.narrativeNote || '');
                const spoiled = checkSpoil(rawNote);
                const note = cleanOut(rawNote, 600);
                items.push({
                    id: 'narrativeNote', key: 'narrativeNote', label: 'Narrative note', type: 'textarea', group: 'Narrative',
                    now: hideFromMe ? '' : redactPhotoText(host, m, meta.narrativeNote || '', meta, about),
                    proposed: spoiled ? SEALED_PLACEHOLDER : note,
                    redacted: spoiled, disabled: spoiled,
                    checked: spoiled ? false : undefined,
                });
            }
            if (hasOwn(json, 'onViewed') && isPlain(json.onViewed)) {
                const rawOv = json.onViewed;
                const ov = AM.normalizeOnViewed(rawOv);
                if (ov && ov.eventId && !evIds.has(ov.eventId)) ov.eventId = '';
                if (ov && ov.knowsAbout) ov.knowsAbout = resolveCastId(host, m, ov.knowsAbout) || '';
                const spoiled = checkSpoil(`${rawOv.knows || ''} ${rawOv.beat || ''} ${ov?.knows || ''} ${ov?.beat || ''}`)
                    || checkSpoil(`${rawOv.flag || ''} ${rawOv.knowsAbout || ''} ${rawOv.eventId || ''} ${ov?.flag || ''} ${ov?.knowsAbout || ''} ${ov?.eventId || ''}`, true);
                if (ov && !spoiled) {
                    ov.flag = cleanOut(ov.flag, 80);
                    ov.knows = cleanOut(ov.knows, 300);
                    ov.beat = cleanOut(ov.beat, 300);
                }
                const nowOv = (hideFromMe || !meta.onViewed) ? null : redactPhotoValue(host, m, meta.onViewed, meta, about);
                items.push({
                    id: 'onViewed', key: 'onViewed', label: 'When viewed', type: 'onViewed', group: 'Narrative',
                    now: nowOv, proposed: spoiled ? null : ov,
                    redacted: spoiled, disabled: spoiled,
                    checked: spoiled ? false : undefined,
                });
            }
            if (REVEAL_STATE_SET.has(json.revealState)) {
                const curReveal = meta.revealState || 'held';
                const uncheckRelease = curReveal === 'locked' && json.revealState === 'released';
                items.push({
                    id: 'revealState', key: 'revealState', label: 'Reveal state', type: 'select', group: 'Access',
                    now: curReveal, proposed: json.revealState, options: AM.REVEAL_STATES.slice(),
                    checked: uncheckRelease ? false : undefined,
                });
            }
            if (json.virtualPath) {
                const vpSpoiled = checkSpoil(String(json.virtualPath), true);
                const vp = AM.sanitizeVirtualPath(stripHiddenTags(String(json.virtualPath)));
                if (vp || vpSpoiled) {
                    items.push({
                        id: 'virtualPath', key: 'virtualPath', label: 'Virtual folder', type: 'text', group: 'Organization',
                        now: redactPhotoText(host, m, meta.virtualPath || '', meta, about, { isPath: true }),
                        proposed: vpSpoiled ? SEALED_PLACEHOLDER : vp,
                        redacted: vpSpoiled, disabled: vpSpoiled,
                        checked: vpSpoiled ? false : undefined,
                    });
                }
            }
            const why = (hideFromMe || checkSpoil(json.why)) ? '' : cleanOut(json.why, 240);
            return { items, why, redacted: !!(built.meta.sensitive || sens.sensitive || anySpoiled) };
        },
        apply: applyPhotoTriggers,
    }, opts);
}

/* ------------------------------------------------------------------ 5-Step Story Setup Wizard */

function markSetupStep(m, step) {
    m.setupSteps = isPlain(m.setupSteps) ? m.setupSteps : {};
    m.setupSteps[step] = Date.now();
}

const SETUP_BASICS_SYSTEM = `You infer starting date/time/weather basics and narrative style dials for an interactive story.
Climates: ${Object.keys(WX.CLIMATES).join('|')}.
Weekdays: ${WX.WEEKDAYS.join('|')}.
Units: C|F. Hemisphere: north|south.
Style dials:
${Object.entries(STYLE_DIALS).map(([k, d]) => `- ${k}: ${d.options.map(o => o[0]).join('|')}`).join('\n')}
Reply with ONLY JSON:
{ "mmdd": "MM-DD", "time": "HH:MM", "weekday": "Monday", "year": "", "climate": "temperate", "units": "C|F", "hemisphere": "north|south",
  "style": { "perspective": "", "plot": "", "narrator": "", "world": "", "strictPov": false },
  "unsure": ["field names guessed"], "why": "one line" }`;

function snapshotWeatherSeenSeq(m) {
    const snaps = [];
    if (m && isPlain(m.phones)) {
        for (const [pid, ph] of Object.entries(m.phones)) {
            if (!isSafeKey(pid) || !isPlain(ph) || !isPlain(ph.seenSeq)) continue;
            const had = hasOwn(ph.seenSeq, 'p:weather');
            snaps.push([pid, had, had ? ph.seenSeq['p:weather'] : undefined]);
        }
    }
    return () => {
        if (!m || !isPlain(m.phones)) return;
        for (const [pid, had, val] of snaps) {
            const ph = hasOwn(m.phones, pid) ? m.phones[pid] : null;
            if (!isPlain(ph) || !isPlain(ph.seenSeq)) continue;
            if (had) ph.seenSeq['p:weather'] = val;
            else delete ph.seenSeq['p:weather'];
        }
    };
}

async function applySetupBasics({ host, m, s, items, opts, alive }) {
    const isAlive = typeof alive === 'function' ? alive : hostSnapshot(host).alive;
    const restoreMem = snapshotMemKeys(m, ['clock', 'startSet', 'startAsked', 'weather', 'setupSteps', 'sharedSeq', 'sharedSeen']);
    const restoreWeatherSeen = snapshotWeatherSeenSeq(m);
    const prevPending = host.state ? host.state.setupPending : false;
    const undos = [() => { restoreMem(); restoreWeatherSeen(); if (host.state) host.state.setupPending = prevPending; }];
    const warnings = [];
    let appliedCount = 0;
    let weatherDirty = false;
    const byKey = new Map(items.map(it => [it.key, it]));
    const settingEntries = collectStyleSettingEntries(items);

    const hasDate = byKey.has('mmdd') || byKey.has('time') || byKey.has('weekday') || byKey.has('year');
    if (hasDate) {
        const curDate = (m.clock && m.clock.date) || '';
        const mmdd = str(byKey.get('mmdd')?.proposed || (curDate ? curDate.slice(5) : ''), 10);
        const time = str(byKey.get('time')?.proposed || (m.clock && m.clock.time) || '', 10);
        const weekday = str(byKey.get('weekday')?.proposed || (curDate ? WX.weekdayOf(curDate) : ''), 20);
        const rawYear = str(byKey.get('year')?.proposed || '', 8);
        const year = rawYear || (curDate && !byKey.has('mmdd') && !byKey.has('weekday') ? curDate.slice(0, 4) : '');
        if (rawYear && !/^\d{4}$/.test(rawYear)) {
            warnings.push('Use a 4-digit year (for example 2026).');
        } else if (mmdd && typeof host.setStoryStart === 'function') {
            try {
                host.setStoryStart({ mmdd, time, weekday, year, skipWeather: true });
                appliedCount += ['mmdd', 'time', 'weekday', 'year'].filter(k => byKey.has(k)).length;
                weatherDirty = true;
            } catch (e) {
                warnings.push(String(e?.message || e));
            }
        } else if (mmdd) {
            const mm = /^(\d{1,2})-(\d{1,2})$/.exec(mmdd);
            const normTime = time ? parseTime24(time) : '';
            if (!mm) {
                warnings.push('Use MM-DD, for example 03-14.');
            } else if (time && !normTime) {
                warnings.push('Use 24-hour HH:MM between 00:00 and 23:59.');
            } else {
                const y = Number(year) || WX.yearFor(`${mm[1]}-${mm[2]}`, weekday);
                const date = `${y}-${String(mm[1]).padStart(2, '0')}-${String(mm[2]).padStart(2, '0')}`;
                if (!WX.parseIso(date)) {
                    warnings.push(`"${date}" is not a valid calendar date.`);
                } else {
                    m.clock = isPlain(m.clock) ? m.clock : {};
                    m.clock.date = date;
                    m.clock.dateText = null;
                    if (!m.clock.day) m.clock.day = 1;
                    if (normTime) m.clock.time = normTime;
                    m.startSet = true;
                    appliedCount += ['mmdd', 'time', 'weekday', 'year'].filter(k => byKey.has(k)).length;
                    weatherDirty = true;
                }
            }
        } else {
            if (byKey.has('time') && time) {
                const normTime = parseTime24(time);
                if (normTime) {
                    m.clock = isPlain(m.clock) ? m.clock : {};
                    m.clock.time = normTime;
                    appliedCount++;
                } else {
                    warnings.push('Use 24-hour HH:MM between 00:00 and 23:59.');
                }
            }
            if (byKey.has('weekday') || byKey.has('year')) {
                warnings.push('Set a start date (MM-DD) to apply weekday or year.');
            }
        }
    }
    if (byKey.has('climate') && hasOwn(WX.CLIMATES, byKey.get('climate').proposed)) {
        const cl = byKey.get('climate').proposed;
        m.weather = isPlain(m.weather) ? m.weather : {};
        m.weather.climate = cl;
        m.weather.days = {};
        m.weather.lastTurn = null;
        weatherDirty = true;
        const curS = s || getSettings(host);
        if (curS?.weather?.climate && curS.weather.climate !== 'auto' && curS.weather.climate !== cl) {
            settingEntries.push(['weather.climate', cl]);
        } else {
            appliedCount++;
        }
    }
    if (byKey.has('units') && ['C', 'F'].includes(byKey.get('units').proposed)) {
        settingEntries.push(['weather.units', byKey.get('units').proposed]);
        weatherDirty = true;
    }
    if (byKey.has('hemisphere') && ['north', 'south'].includes(byKey.get('hemisphere').proposed)) {
        settingEntries.push(['weather.hemisphere', byKey.get('hemisphere').proposed]);
        weatherDirty = true;
    }
    if (settingEntries.length) {
        const sr = applySettingPaths(host, settingEntries, { scope: opts.scope || '' });
        appliedCount += sr.count;
        undos.push(sr.restore);
    }
    if (byKey.has('apiMixPreset')) {
        const pk = str(byKey.get('apiMixPreset').proposed, 20).toLowerCase();
        if (pk && hasOwn(API_MIX_PRESETS, pk)) {
            const tierProfiles = opts.tierProfiles || byKey.get('apiMixPreset').meta?.tierProfiles;
            const pr = applyApiMixPreset(host, pk, { tierProfiles, scope: opts.scope || '', recordUndo: false });
            if (pr.ok) { appliedCount++; undos.push(pr.undo); }
            else warnings.push(pr.error);
        }
    }
    if (appliedCount > 0) {
        markSetupStep(m, 'basics');
        if (weatherDirty && typeof host.runWeather === 'function') { try { host.runWeather(true, { silent: true }); } catch (e) { /* ignore */ } }
        if (host.state) host.state.setupPending = shouldPromptStorySetup(m, getSettings(host), host.state);
        finish(host, { save: true, rebuild: true, inject: true, popout: true, badge: true, syncUi: true });
    }
    return {
        ok: true, appliedCount, warnings, undoLabel: 'Story setup: Basics',
        undo: async () => {
            const r = await runUndoList(undos, isAlive, { reverse: true });
            if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
            if (isPlain(r) && r.ok === false) return r;
            finish(host, { save: true, rebuild: true, inject: true, popout: true, badge: true, syncUi: true });
            return { ok: true };
        },
    };
}

function proposeSetupBasics(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    return runProposal(host, {
        kind: 'setup:basics', callKind: 'suggest', title: 'Step 1 · Basics, style & budget',
        defaultSources: ['card', 'persona', 'lore', 'messages', 'world'], maxTokens: 700,
        buildPrompt: ({ m, s, collected }) => {
            const desLoc = host.state?.des?.location || '';
            const hintClimate = guessStoryClimate(m, desLoc);
            return {
                system: SETUP_BASICS_SYSTEM,
                user: `CURRENT CLOCK: ${JSON.stringify(m.clock || {})}\nDETECTED CLIMATE HINT: ${hintClimate || '(none)'}\nCURRENT STYLE: ${JSON.stringify(styleOf(s))}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                meta: { step: 'basics', hintClimate },
            };
        },
        parse: ({ json, m, s, built }) => {
            const unsure = new Set(Array.isArray(json.unsure) ? json.unsure.map(String) : []);
            const curDate = (m.clock && m.clock.date) || '';
            const rawMmdd = /^(\d{1,2})-(\d{1,2})$/.exec(String(json.mmdd || '').trim());
            const normMmdd = rawMmdd ? `${rawMmdd[1].padStart(2, '0')}-${rawMmdd[2].padStart(2, '0')}` : '';
            const mmdd = (normMmdd && WX.parseIso(`2024-${normMmdd}`)) ? normMmdd : (curDate ? curDate.slice(5) : '03-14');
            const time = parseTime24(json.time) || (m.clock?.time || '08:30');
            const weekday = WX.WEEKDAYS.includes(json.weekday) ? json.weekday : (curDate ? WX.weekdayOf(curDate) : 'Monday');
            const climate = hasOwn(WX.CLIMATES, json.climate) ? json.climate : (built.meta.hintClimate || m.weather?.climate || 'temperate');
            const units = (json.units === 'F' || json.units === 'C') ? json.units : (s.weather?.units || 'C');
            const hemisphere = (json.hemisphere === 'south' || json.hemisphere === 'north') ? json.hemisphere : (s.weather?.hemisphere || 'north');
            const rawPreset = String(o.preset || '').trim().toLowerCase();
            const validPreset = hasOwn(API_MIX_PRESETS, rawPreset);
            const preset = validPreset ? rawPreset : 'hybrid';
            const items = [
                { id: 'mmdd', key: 'mmdd', label: 'Start date (MM-DD)', type: 'text', group: 'Clock & weather', now: curDate ? curDate.slice(5) : '', proposed: mmdd, guess: unsure.has('mmdd'), checked: !curDate && !unsure.has('mmdd') },
                { id: 'time', key: 'time', label: 'Start time (24h HH:MM)', type: 'text', group: 'Clock & weather', now: m.clock?.time || '', proposed: time, guess: unsure.has('time') },
                { id: 'weekday', key: 'weekday', label: 'Day of the week', type: 'select', group: 'Clock & weather', now: curDate ? WX.weekdayOf(curDate) : '', proposed: weekday, options: WX.WEEKDAYS, guess: unsure.has('weekday') },
                { id: 'year', key: 'year', label: 'Year (optional)', type: 'text', group: 'Clock & weather', now: curDate ? curDate.slice(0, 4) : '', proposed: /^\d{4}$/.test(String(json.year || '').trim()) ? String(json.year).trim() : '', guess: unsure.has('year') },
                { id: 'climate', key: 'climate', label: 'Climate', type: 'select', group: 'Clock & weather', now: m.weather?.climate || '', proposed: climate, options: Object.entries(WX.CLIMATES).map(([k, v]) => [k, v.label]), guess: unsure.has('climate') },
                { id: 'units', key: 'units', label: 'Temperature units', type: 'select', group: 'Clock & weather', now: s.weather?.units || 'C', proposed: units, options: [['C', '°C (Celsius)'], ['F', '°F (Fahrenheit)']] },
                { id: 'hemisphere', key: 'hemisphere', label: 'Hemisphere', type: 'select', group: 'Clock & weather', now: s.weather?.hemisphere || 'north', proposed: hemisphere, options: [['north', 'Northern'], ['south', 'Southern']] },
                ...buildStyleItems(s, json),
                {
                    id: 'apiMixPreset', key: 'apiMixPreset', label: 'API-mix & budget preset', type: 'select',
                    group: 'API-mix & budget', now: '', proposed: preset,
                    checked: validPreset,
                    options: [['', 'Keep current settings'], ...Object.values(API_MIX_PRESETS).map(p => [p.key, p.label, p.about])],
                    meta: { tierProfiles: isPlain(o.tierProfiles) ? cloneSanitized(o.tierProfiles) : {} },
                },
            ];
            return { items, why: str(json.why, 240) };
        },
        apply: applySetupBasics,
    }, opts);
}

const SETUP_WORLD_SYSTEM = `You bootstrap a story's World Sheet, World Design Brief, carrier/app brand names, and image generation style in ONE JSON response. Use ONLY facts supported by the sources; avoid real trademarks and external fonts/URLs.
World sheet keys: ${WORLD_SECTIONS.map(x => x[0]).join(', ')}.
Surface modes: ${WDES.SURFACE_MODES.join('|')}. Fonts: ${Object.keys(WDES.FONT_STACKS).join('|')}. Elevations: ${Object.keys(WDES.ELEVATIONS).join('|')}. Textures: ${Object.keys(WDES.TEXTURES).join('|')}.
Reply with ONLY JSON:
{ "worldSheet": { "setting": "", "places": "", "factions": "", "tech": "", "media": "", "slang": "", "rules": "", "economy": "", "calendar": "", "current": "", "offlimits": "" },
  "worldDesign": { "era": "", "techLevel": "", "motif": "", "surfaceMode": "dark", "palette": { "bg": "#hex", "surface": "#hex", "surface2": "#hex", "ink": "#hex", "muted": "#hex", "accent": "#hex", "border": "#hex", "danger": "#hex", "ok": "#hex" }, "fonts": { "heading": "humanist", "body": "humanist", "mono": "mono" }, "shape": { "radius": 12, "borderWidth": 1, "elevation": "low", "texture": "none" }, "idioms": { "currency": "$", "units": "metric", "dateFormat": "YYYY-MM-DD", "tld": ".com", "brandRegister": "", "microcopyTone": "" }, "avoid": [] },
  "brands": { "networkName": "carrier", "chatAppName": "", "socialAppName": "", "defaultWork": "", "location": "" },
  "imageStyle": { "style": "", "negative": "" },
  "why": "one line" }`;

async function applySetupWorld({ host, m, items, opts, alive }) {
    const isAlive = typeof alive === 'function' ? alive : hostSnapshot(host).alive;
    const restoreMem = snapshotMemKeys(m, ['worldSheet', 'worldDesign', 'world', 'setupSteps']);
    const settingEntries = [];
    let appliedCount = 0;
    const sh = normalizeSheet(m.worldSheet);
    let touchedSheet = false;
    for (const it of items) {
        if (isSealedPlaceholder(it.proposed)) continue;
        if (it.key.startsWith('worldSheet.')) {
            const k = it.key.slice(11);
            if (!hasOwn(sh.sections, k) || sh.sections[k].locked) continue;
            const val = cleanOut(it.proposed, 2000);
            if (isSealedPlaceholder(val)) continue;
            sh.sections[k].text = val;
            if (k === 'offlimits') sh.sections[k].hidden = true;
            touchedSheet = true;
            appliedCount++;
        } else if (it.key.startsWith('world.')) {
            const k = it.key.slice(6);
            m.world = isPlain(m.world) ? m.world : {};
            if (k === 'location') {
                const loc = cleanOut(it.proposed, 120);
                if (loc && !isSealedPlaceholder(loc)) {
                    const locs = Array.isArray(m.world.locations) ? m.world.locations.filter(isPlain).map(x => Object.assign({}, x)) : [];
                    const idx = locs.findIndex(x => Number(x.fromDay) === 1);
                    if (idx >= 0) locs[idx] = Object.assign({}, locs[idx], { fromDay: 1, label: loc });
                    else locs.unshift({ fromDay: 1, label: loc });
                    m.world.locations = locs;
                    appliedCount++;
                }
            } else if (['networkName', 'chatAppName', 'socialAppName', 'defaultWork'].includes(k)) {
                m.world[k] = cleanOut(it.proposed, 60);
                appliedCount++;
            }
        } else if (it.key === 'images.style' || it.key === 'images.negative') {
            settingEntries.push([it.key, cleanOut(it.proposed, 600)]);
        }
    }
    if (touchedSheet) { sh.updated = Date.now(); m.worldSheet = sh; }
    appliedCount += applyDesignPatchToMem(m, items);
    let restoreSettings = null;
    if (settingEntries.length) {
        const sr = applySettingPaths(host, settingEntries, { scope: opts.scope || '' });
        appliedCount += sr.count;
        restoreSettings = sr.restore;
    }
    if (appliedCount > 0) {
        markSetupStep(m, 'world');
        finish(host, { save: true, rebuild: true, inject: true, popout: true });
    }
    return {
        ok: true, appliedCount, undoLabel: 'Story setup: World & design',
        undo: () => {
            if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
            if (restoreSettings) {
                const sr = restoreSettings();
                if (isPlain(sr) && sr.ok === false) return sr;
            }
            restoreMem();
            finish(host, { save: true, rebuild: true, inject: true, popout: true });
            return { ok: true };
        },
    };
}

function proposeSetupWorld(host, opts = {}) {
    return runProposal(host, {
        kind: 'setup:world', callKind: 'world', title: 'Step 2 · World & Design Brief',
        defaultSources: ['card', 'persona', 'lore', 'messages', 'world', 'design'], maxTokens: 2400,
        publicOnly: true, redactLog: true, withMeta: true,
        buildPrompt: ({ collected, opts: o }) => ({
            system: SETUP_WORLD_SYSTEM,
            user: `${dirLine(o).trim()}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`.trim(),
            callOpts: { isPublic: true },
            meta: { step: 'world' },
        }),
        parse: ({ json, raw, m, s, callMeta }) => {
            const items = [];
            const warnings = [];
            if (raw && checkTextSpoiler(host, m, raw)) redactCallLogs(host, callMeta);
            const sh = normalizeSheet(m.worldSheet);
            const rawWs = isPlain(json.worldSheet) ? json.worldSheet : {};
            for (const [k, label] of WORLD_SECTIONS) {
                if (!hasOwn(rawWs, k) || !rawWs[k]) continue;
                const sec = sh.sections[k];
                const rawTxt = Array.isArray(rawWs[k]) ? rawWs[k].join('; ') : String(rawWs[k]);
                const isHiddenSec = k === 'offlimits' || !!sec.hidden;
                const spoiled = isHiddenSec ? hasHiddenMysteryLeak(m, rawTxt, { host }) : checkTextSpoiler(host, m, rawTxt);
                if (spoiled) {
                    redactCallLogs(host, callMeta);
                    warnings.push(`Dropped world section "${label}" because it referenced a hidden detail.`);
                    continue;
                }
                const txt = cleanOut(rawTxt, 2000);
                if (!txt) continue;
                const nowTxt = hasHiddenMysteryLeak(m, sec.text || '', { host }) ? HIDDEN_PLACEHOLDER : (sec.text || '');
                items.push({
                    id: `worldSheet.${k}`, key: `worldSheet.${k}`, label, type: 'textarea',
                    group: 'World sheet', now: nowTxt, proposed: txt,
                    disabled: !!sec.locked, checked: !sec.locked && txt !== (sec.text || ''),
                    meta: { locked: !!sec.locked, hidden: isHiddenSec },
                });
            }
            if (isPlain(json.worldDesign)) {
                for (const di of buildDesignItems(m, json.worldDesign)) {
                    if (checkTextSpoiler(host, m, collectStrings(di.proposed))) {
                        redactCallLogs(host, callMeta);
                        warnings.push(`Dropped design field "${di.label}" because it referenced a hidden detail.`);
                        continue;
                    }
                    items.push(di);
                }
            }
            const brands = isPlain(json.brands) ? json.brands : (isPlain(json.world) ? json.world : {});
            const wm = isPlain(m.world) ? m.world : {};
            for (const [k, label] of [['networkName', 'Carrier name'], ['chatAppName', 'Chat app name'], ['socialAppName', 'Social app name'], ['defaultWork', 'Default work portal'], ['location', 'Starting location']]) {
                if (!brands[k]) continue;
                if (checkTextSpoiler(host, m, String(brands[k]))) {
                    redactCallLogs(host, callMeta);
                    warnings.push(`Dropped "${label}" because it referenced a hidden detail.`);
                    continue;
                }
                const now = k === 'location'
                    ? ((Array.isArray(wm.locations) ? (wm.locations.find(x => x && Number(x.fromDay) === 1) || wm.locations[0])?.label : '') || '')
                    : (wm[k] || '');
                items.push({ id: `world.${k}`, key: `world.${k}`, label, type: 'text', group: 'Carrier & brands', now, proposed: cleanOut(brands[k], 80) });
            }
            const im = isPlain(json.imageStyle) ? json.imageStyle : {};
            const rawStyle = im.style || json['images.style'];
            if (rawStyle) {
                if (checkTextSpoiler(host, m, String(rawStyle))) { redactCallLogs(host, callMeta); warnings.push('Dropped image style because it referenced a hidden detail.'); }
                else items.push({ id: 'images.style', key: 'images.style', label: 'Image style prompt', type: 'textarea', group: 'Images', now: s.images?.style || '', proposed: cleanOut(rawStyle, 600) });
            }
            if (im.negative) {
                if (checkTextSpoiler(host, m, String(im.negative))) { redactCallLogs(host, callMeta); warnings.push('Dropped negative prompt because it referenced a hidden detail.'); }
                else items.push({ id: 'images.negative', key: 'images.negative', label: 'Image negative prompt', type: 'textarea', group: 'Images', now: s.images?.negative || '', proposed: cleanOut(im.negative, 600), checked: false });
            }
            const why = (json.why && checkTextSpoiler(host, m, String(json.why))) ? '' : cleanOut(json.why, 240);
            return { items, why, warnings, redacted: true };
        },
        apply: applySetupWorld,
    }, opts);
}

async function applySetupCast(ctxArg) {
    const { host, m, alive } = ctxArg;
    const isAlive = typeof alive === 'function' ? alive : hostSnapshot(host).alive;
    const restoreStep = snapshotMemKeys(m, ['setupSteps']);
    const res = await applyCastScan(ctxArg);
    if (!isAlive()) return { ok: false, aborted: true, appliedCount: 0 };
    if (res.ok && res.appliedCount > 0) { markSetupStep(m, 'cast'); finish(host, { save: true }); }
    const origUndo = res.undo;
    return Object.assign(res, {
        undoLabel: 'Story setup: Cast & web',
        undo: async () => {
            if (origUndo) {
                const r = await origUndo();
                if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
                if (isPlain(r) && r.ok === false) return r;
            }
            if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
            restoreStep();
            finish(host, { save: true });
            return { ok: true };
        },
    });
}

async function proposeSetupCast(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    if (o.mode === 'profiles') {
        const batchMode = o.batchMode === 'compact' ? 'compact' : 'per-char';
        const res = await proposeBatchProfiles(host, Object.assign({}, o, { mode: batchMode }));
        if (res && res.ok && res.proposal) {
            res.proposal.meta = Object.assign({}, res.proposal.meta, { step: 'cast', setupStep: 'cast', setupMode: 'profiles' });
        }
        return res;
    }
    if (o.mode === 'web') {
        const res = await proposeWebSeed(host, o);
        if (res && res.ok && res.proposal) {
            res.proposal.meta = Object.assign({}, res.proposal.meta, { step: 'cast', setupStep: 'cast', setupMode: 'web' });
        }
        return res;
    }
    const includeWeb = o.mode !== 'detect' && o.includeWeb !== false;
    return runProposal(host, {
        kind: 'setup:cast', callKind: 'scan', title: 'Step 3 · Cast & initial Web',
        defaultSources: ['card', 'persona', 'lore', 'messages', 'world'], maxTokens: 2800,
        buildPrompt: ({ m, collected }) => {
            const existing = Object.values(m.cast || {}).filter(c => c && c.id).map(c => `${c.id} (${c.name || c.id}, ${kindOf(c)})`).join(', ') || '(none)';
            return {
                system: CAST_SCAN_SYSTEM,
                user: `EXISTING CAST: ${existing}\nINCLUDE WEB: ${includeWeb ? 'yes (full 0..100 scale, NOT clamped to ±15 from 50/50/0)' : 'no'}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                meta: { step: 'cast', includeWeb },
            };
        },
        parse: ({ json, m }) => ({ items: parseCastScanItems(host, m, json, { includeWeb }), why: cleanOut(json.why, 240) }),
        apply: applySetupCast,
    }, opts);
}

const SETUP_SOCIAL_SYSTEM = `You suggest networks, group chats, and starter NPCs/entities (businesses, outlets, services, regulars) for an interactive story's phone simulation.
Network types: ${NETWORK_TYPES.join('|')}. Group vibes: ${GROUP_VIBES.map(x => x[0]).join('|')}. Entity types: ${ENTITY_TYPES.map(x => x[0]).join('|')}.
Reply with ONLY JSON:
{ "npcs": [{ "id": "slug", "name": "", "handle": "", "kind": "npc|entity", "emoji": "one emoji", "bio": "", "texting": "", "role": "", "places": "", "area": "", "entity": { "type": "", "reach": "", "style": "", "topics": "" }, "why": "" }],
  "networks": [{ "id": "slug", "name": "", "type": "other", "about": "", "color": "#hex", "members": [{ "id": "castOrNpcId", "role": "" }], "why": "" }],
  "groups": [{ "name": "", "members": ["castOrNpcId"], "vibe": "friends", "desc": "", "icon": "one emoji", "network": "", "why": "" }],
  "why": "one line" }`;

async function applySetupSocial(ctxArg) {
    const { host, m, alive } = ctxArg;
    const isAlive = typeof alive === 'function' ? alive : hostSnapshot(host).alive;
    const restoreStep = snapshotMemKeys(m, ['setupSteps']);
    const res = await applySocial(ctxArg);
    if (!isAlive()) return { ok: false, aborted: true, appliedCount: 0 };
    if (res.ok && res.appliedCount > 0) { markSetupStep(m, 'social'); finish(host, { save: true }); }
    const origUndo = res.undo;
    return Object.assign(res, {
        undoLabel: 'Story setup: Social & NPCs',
        undo: async () => {
            if (origUndo) {
                const r = await origUndo();
                if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
                if (isPlain(r) && r.ok === false) return r;
            }
            if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
            restoreStep();
            finish(host, { save: true });
            return { ok: true };
        },
    });
}

function proposeSetupSocial(host, opts = {}) {
    return runProposal(host, {
        kind: 'setup:social', callKind: 'profiles', title: 'Step 4 · Networks, groups & starter NPCs',
        defaultSources: ['card', 'lore', 'world', 'cast', 'messages'], maxTokens: 2000,
        buildPrompt: ({ collected, opts: o }) => ({
            system: SETUP_SOCIAL_SYSTEM,
            user: `${dirLine(o).trim()}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`.trim(),
            meta: { step: 'social' },
        }),
        parse: ({ json, m }) => ({ items: parseSocialItems(m, json, { includeNpcs: true, host }), why: cleanOut(json.why, 240) }),
        apply: applySetupSocial,
    }, opts);
}

const SETUP_APPS_SYSTEM = `You suggest the final Story Setup step: in-world app brand names (max ${APP_LABEL_MAX} chars, ONE emoji, #hex), opt-in base-app toggles, and optional starter automations (events & rules), shared feeds, and slow-burn plot arcs.
Reply with ONLY JSON:
{ "apps": [{ "id": "appId", "label": "", "icon": "one emoji", "color": "#hex", "why": "" }],
  "optInApps": { "<appId>": true },
  "events": [{ "name": "", "type": "world", "reach": "public|private|mixed", "outputs": ["alert", "news"], "prompt": "", "chance": 20, "keywords": "", "why": "" }],
  "rules": [{ "name": "", "scope": { "kind": "chat", "id": "" }, "when": { "keywords": "", "chance": 50 }, "then": { "action": "group", "who": "scope", "prompt": "" }, "often": { "mode": "everyN", "n": 6 }, "why": "" }],
  "feeds": [{ "key": "news|forum|social|calendar|jobs", "mode": "day|every", "every": 10, "tokens": 1200, "focus": "", "why": "" }],
  "arcs": [{ "name": "", "premise": "", "lockLabel": "", "seeds": ["news", "ad"], "stages": [{ "name": "", "brief": "", "obviousness": "faint", "every": 8 }], "why": "" }],
  "why": "one line" }`;

async function applySetupApps({ host, m, s, proposal, items, opts, alive }) {
    const isAlive = typeof alive === 'function' ? alive : hostSnapshot(host).alive;
    const target = (opts.target || proposal.target || 'chat') === 'card' ? 'card' : 'chat';
    const providerOpts = isPlain(opts.providerOpts) ? opts.providerOpts : proposal.meta?.providerOpts;
    const diskUndos = [];
    const localUndos = [];
    const warnings = [];
    let appliedCount = 0;

    const themeRes = await applyAppThemeItems(host, m, s, items, { target, force: !!opts.force, alive: isAlive, providerOpts });
    if (!themeRes.ok) return themeRes;
    if (themeRes.appliedCount > 0) appliedCount += themeRes.appliedCount;
    if (themeRes.diskUndo) diskUndos.push(themeRes.diskUndo);
    if (themeRes.localUndo) localUndos.push(themeRes.localUndo);
    warnings.push(...(themeRes.warnings || []));

    const optRes = await applyOptInAppItems(host, m, s, items, { scope: opts.scope || '', alive: isAlive });
    if (optRes.aborted || !isAlive()) {
        if (themeRes.appliedCount > 0 && typeof themeRes.rollbackOnAbort === 'function') {
            await themeRes.rollbackOnAbort();
        }
        return { ok: false, aborted: true, appliedCount: 0, warnings };
    }
    if (optRes.count > 0) {
        appliedCount += optRes.count;
        if (optRes.asyncUndo) diskUndos.push(optRes.asyncUndo);
        if (optRes.localUndo) localUndos.push(optRes.localUndo);
    }
    warnings.push(...(optRes.warnings || []));

    const restoreMem = snapshotMemKeys(m, ['events', 'rules', 'quests', 'setupSteps']);
    let touchedMem = false;
    for (const it of items) {
        if (it.type === 'event' && isPlain(it.proposed)) {
            const enable = opts.enableTicked ? true : normalizeBool(it.proposed.enabled);
            const ev = normalizeEventInput(Object.assign({}, it.proposed, { enabled: enable }), m, s, { defaultEnabled: enable });
            ev.state = Object.assign({}, ev.state || {}, { armedTurn: m.turn || 0 });
            (m.events = Array.isArray(m.events) ? m.events : []).push(ev);
            appliedCount++; touchedMem = true;
        } else if (it.type === 'rule' && isPlain(it.proposed)) {
            const enable = opts.enableTicked ? true : normalizeBool(it.proposed.enabled);
            const r = normalizeRuleInput(Object.assign({}, it.proposed, { enabled: enable }), m, null, { defaultEnabled: enable ? null : false });
            r.enabled = enable;
            r.state = Object.assign({}, r.state || {}, { armedTurn: m.turn || 0 });
            (m.rules = Array.isArray(m.rules) ? m.rules : []).push(r);
            appliedCount++; touchedMem = true;
        } else if (it.type === 'arc' && isPlain(it.proposed)) {
            const enable = opts.enableTicked ? true : normalizeBool(it.proposed.enabled);
            const arc = normalizeArcInput(Object.assign({}, it.proposed, { enabled: enable }), { defaultEnabled: enable });
            (m.quests = Array.isArray(m.quests) ? m.quests : []).push(arc);
            appliedCount++; touchedMem = true;
        }
    }
    const calOpt = items.find(it => it.key === 'optApp:calendar');
    const keepCalendarOn = !!(calOpt && calOpt.proposed === true);
    const curCalMode = getSettings(host)?.feeds?.schedule?.calendar?.mode || 'every';
    const feedRes = collectFeedSettingEntries(items, {
        enableTicked: !!opts.enableTicked,
        origItems: proposal?.items,
        keepCalendarOn,
        calendarFallbackMode: curCalMode !== 'off' ? curCalMode : 'every',
    });
    if (feedRes.count > 0) {
        const sr = applySettingPaths(host, feedRes.entries, { scope: opts.scope || '' });
        appliedCount += feedRes.count;
        localUndos.push(sr.restore);
    }
    if (appliedCount > 0) { markSetupStep(m, 'apps'); touchedMem = true; }
    if (touchedMem) localUndos.push(restoreMem);
    finish(host, { save: true, rebuild: true, inject: true, popout: true, decorate: true, badge: true, theme: true });
    return {
        ok: true, appliedCount, warnings, result: { target },
        undoLabel: 'Story setup: Apps, theme & starters',
        undo: async () => {
            // Run disk/async undos first (card theme before opt-in hooks) so a disk failure leaves mem/settings intact.
            const dr = await runUndoList(diskUndos, isAlive, { reverse: false });
            if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
            if (isPlain(dr) && dr.ok === false) return dr;
            const lr = await runUndoList(localUndos, isAlive, { reverse: true });
            if (!isAlive()) return { ok: false, aborted: true, error: 'Chat changed during undo.' };
            if (isPlain(lr) && lr.ok === false) return lr;
            finish(host, { save: true, rebuild: true, inject: true, popout: true, decorate: true, badge: true, theme: true });
            return { ok: true };
        },
    };
}

function proposeSetupApps(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const target = o.target === 'card' ? 'card' : 'chat';
    const po = buildProviderOpts(o);
    return runProposal(host, {
        kind: 'setup:apps', callKind: 'suggest', title: 'Step 5 · Theme, apps & starters',
        defaultSources: ['world', 'design', 'cast', 'arcs', 'card', 'messages'],
        maxTokens: 2600, publicOnly: true, redactLog: true, withMeta: true,
        buildPrompt: ({ m, s, collected }) => {
            const list = themeAppList(host, { target, opts: o });
            const optApps = listOptInApps(host);
            const prov = getThemeProposeProvider();
            let extraHint = '';
            if (prov && typeof prov.promptHint === 'function') {
                try { extraHint = String(prov.promptHint({ host, m, s, apps: list, opts: po.opts, providerOpts: po.providerOpts }) || ''); } catch (e) { /* ignore */ }
            }
            return {
                system: SETUP_APPS_SYSTEM + (extraHint ? '\n' + extraHint : ''),
                user: `APPS:\n${list.map(a => `${a.id} | ${APP_PURPOSE[a.type] || a.type} | ${a.label} | ${a.icon}`).join('\n')}\n\nOPT-IN / TOGGLEABLE APPS:\n${optApps.map(a => `${a.id}: ${a.label} (now ${a.enabled ? 'on' : 'off'})`).join(', ')}${dirLine(o)}\n\n${srcBlock(collected)}\n\nWrite the JSON now.`,
                target,
                callOpts: { isPublic: true },
                meta: { step: 'apps', target, cardThemeInfo: cardThemeInfoWith(host), providerOpts: po.providerOpts },
            };
        },
        parse: ({ json, raw, m, s, callMeta }) => {
            const list = themeAppList(host, { target, opts: o });
            const warnings = [];
            if (raw && checkTextSpoiler(host, m, raw)) redactCallLogs(host, callMeta);
            const parsedTheme = parseAppThemeItems(host, m, s, json, list, Object.assign({}, o, { target }), { callMeta, warnings });
            const items = parsedTheme.items;
            const optMap = isPlain(json.optInApps) ? json.optInApps : {};
            for (const a of listOptInApps(host)) {
                const proposed = hasOwn(optMap, a.id) ? !!optMap[a.id] : !!a.enabled;
                items.push({
                    id: `optApp:${a.id}`, key: `optApp:${a.id}`,
                    label: `${a.icon ? a.icon + ' ' : ''}${a.label}`,
                    type: 'boolean', group: 'Base apps',
                    now: !!a.enabled, proposed,
                    checked: a.kind === 'calendar-feed' ? false : (proposed !== !!a.enabled),
                    reason: a.desc || '',
                    meta: { appId: a.id, appKind: a.kind },
                });
            }
            // ALL starter automations, feeds, and arcs MUST default checked: false and enabled: false / OFF.
            (Array.isArray(json.events) ? json.events : []).slice(0, 5).forEach((x, i) => {
                if (!isPlain(x)) return;
                if (checkTextSpoiler(host, m, collectStrings(x))) {
                    redactCallLogs(host, callMeta);
                    warnings.push('Dropped a starter event because it referenced a hidden detail.');
                    return;
                }
                const ev = normalizeEventInput(x, m, s, { defaultEnabled: false });
                ev.enabled = false;
                items.push({
                    id: `event:${i}`, key: `event:${i}`, label: ev.name,
                    type: 'event', group: 'Starter events (OFF)', now: null, proposed: ev,
                    checked: false, reason: cleanOut(x.why, 200),
                });
            });
            (Array.isArray(json.rules) ? json.rules : []).slice(0, 5).forEach((x, i) => {
                if (!isPlain(x)) return;
                if (checkTextSpoiler(host, m, collectStrings(x))) {
                    redactCallLogs(host, callMeta);
                    warnings.push('Dropped a starter rule because it referenced a hidden detail.');
                    return;
                }
                const r = normalizeRuleInput(x, m, null, { defaultEnabled: false });
                r.enabled = false;
                items.push({
                    id: `rule:${i}`, key: `rule:${i}`, label: r.name,
                    type: 'rule', group: 'Starter rules (OFF)', now: null, proposed: r,
                    checked: false, reason: cleanOut(x.why, 200),
                });
            });
            const parsedFeeds = parseFeedItems(s, json.feeds, { forceOff: true, defaultChecked: false, host, m, callMeta, warnings });
            items.push(...parsedFeeds.items);
            (Array.isArray(json.arcs) ? json.arcs : []).slice(0, 4).forEach((x, i) => {
                if (!isPlain(x)) return;
                if (checkTextSpoiler(host, m, collectStrings(x))) {
                    redactCallLogs(host, callMeta);
                    warnings.push('Dropped a starter plot arc because it referenced a hidden detail.');
                    return;
                }
                const arc = normalizeArcInput(x, { defaultEnabled: false });
                arc.enabled = false;
                arc.status = 'dormant';
                items.push({
                    id: `arc:${i}`, key: `arc:${i}`, label: arc.name,
                    type: 'arc', group: 'Starter plot arcs (OFF)', now: null, proposed: arc,
                    checked: false, reason: cleanOut(x.why, 200),
                });
            });
            const why = (json.why && checkTextSpoiler(host, m, String(json.why))) ? '' : cleanOut(json.why, 240);
            return { items, why, warnings, target, redacted: true };
        },
        apply: applySetupApps,
    }, o);
}

const SETUP_PROPOSERS = {
    basics: proposeSetupBasics,
    world: proposeSetupWorld,
    cast: proposeSetupCast,
    social: proposeSetupSocial,
    apps: proposeSetupApps,
};

const SETUP_ALLOWED_KINDS = Object.freeze({
    basics: new Set(['setup:basics']),
    world: new Set(['setup:world']),
    cast: new Set(['setup:cast', 'castScan', 'batchProfiles', 'webSeed']),
    social: new Set(['setup:social', 'networksGroups']),
    apps: new Set(['setup:apps', 'appTheme']),
});

export function proposeSetupStep(host, step, opts = {}) {
    const k = normalizeSetupStep(step);
    if (!k) return Promise.resolve({ ok: false, proposal: null, error: `Unknown setup step "${String(step || '')}".`, aborted: false });
    return SETUP_PROPOSERS[k](host, opts);
}

export function applySetupStep(host, step, itemsOrProposal, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const k = normalizeSetupStep(step);
    if (!k) return Promise.resolve({ ok: false, appliedCount: 0, undoId: '', warnings: [], error: `Unknown setup step "${String(step || '')}".`, aborted: false });
    if (isPlain(itemsOrProposal) && Array.isArray(itemsOrProposal.items)) {
        if (!SETUP_ALLOWED_KINDS[k].has(itemsOrProposal.kind)) {
            return Promise.resolve({
                ok: false, appliedCount: 0, undoId: '', warnings: [],
                error: `Proposal kind "${String(itemsOrProposal.kind || '')}" does not match setup step "${k}".`,
                aborted: false,
            });
        }
        return applyProposal(host, itemsOrProposal, o.items ?? null, Object.assign({}, o, { setupStep: k }));
    }
    const snap = hostSnapshot(host);
    if (!o.ignoreEpoch) {
        if (o.chatEpoch != null && Number(o.chatEpoch) !== snap.epoch) {
            return Promise.resolve({ ok: false, appliedCount: 0, undoId: '', warnings: [], error: 'Chat changed.', aborted: true });
        }
        if (o.chatId != null && String(o.chatId) !== snap.chatId) {
            return Promise.resolve({ ok: false, appliedCount: 0, undoId: '', warnings: [], error: 'Chat changed.', aborted: true });
        }
    }
    const items = Array.isArray(itemsOrProposal) ? itemsOrProposal : [];
    const proposal = normalizeProposal({
        kind: `setup:${k}`,
        title: `Story setup: ${k}`,
        items,
        target: o.target || '',
        chatEpoch: o.chatEpoch ?? snap.epoch,
        chatId: o.chatId ?? snap.chatId,
    });
    if (snap.m) bindProposalMemory(proposal, snap.m);
    return applyProposal(host, proposal, items, Object.assign({}, o, { setupStep: k }));
}

/* ------------------------------------------------------------------ registry & API factory */

const APPLIERS = {
    style: applyStyle,
    secretBrief: applySecretBrief,
    webSeed: applyWebSeed,
    networksGroups: applySocial,
    castScan: applyCastScan,
    profileFill: applyProfileFill,
    batchProfiles: applyProfileFill,
    mystery: applyMystery,
    rules: applyRules,
    fillRule: applyRules,
    appActivity: applyAppActivity,
    sharedFeeds: applySharedFeeds,
    arcIdeas: applyArcIdeas,
    arcStages: applyArcStages,
    lockedPlot: applyLockedPlot,
    appIdeas: applyAppIdeas,
    appBlueprint: applyAppBlueprint,
    appTheme: applyAppTheme,
    imageStyle: applyImageStyle,
    photoTriggers: applyPhotoTriggers,
    'setup:basics': applySetupBasics,
    'setup:world': applySetupWorld,
    'setup:cast': applySetupCast,
    'setup:social': applySetupSocial,
    'setup:apps': applySetupApps,
};
for (const [k, fn] of Object.entries(APPLIERS)) registerProposalApplier(k, fn);

const GENERATORS = {
    style: proposeStyle,
    secretBrief: proposeSecretBrief,
    webSeed: proposeWebSeed,
    networksGroups: proposeNetworksGroups,
    castScan: proposeCastScan,
    profileFill: proposeProfileFill,
    batchProfiles: proposeBatchProfiles,
    mystery: proposeMystery,
    rules: proposeRules,
    fillRule: proposeFillRule,
    appActivity: proposeAppActivity,
    sharedFeeds: proposeSharedFeeds,
    arcIdeas: proposeArcIdeas,
    arcStages: proposeArcStages,
    lockedPlot: proposeLockedPlot,
    appIdeas: proposeAppIdeas,
    appBlueprint: proposeAppBlueprint,
    appTheme: proposeAppTheme,
    imageStyle: proposeImageStyle,
    photoTriggers: proposePhotoTriggers,
    'setup:basics': proposeSetupBasics,
    'setup:world': proposeSetupWorld,
    'setup:cast': proposeSetupCast,
    'setup:social': proposeSetupSocial,
    'setup:apps': proposeSetupApps,
};

export const GENERATOR_KINDS = Object.freeze(Object.keys(GENERATORS));

export function proposeByKind(host, kind, opts = {}) {
    const k = String(kind || '').trim();
    if (!hasOwn(GENERATORS, k)) {
        return Promise.resolve({ ok: false, proposal: null, error: `Unknown proposal generator "${k}".`, aborted: false });
    }
    return GENERATORS[k](host, opts);
}

/** Build the `api.propose` facade bound to a lazy host getter. */
export function createProposeApi(getHost, getApi = null) {
    const H = () => (typeof getHost === 'function' ? getHost() : getHost);
    const undoCtx = h => ({ chatEpoch: () => hostSnapshot(h).epoch, mem: () => getMem(h), chatId: () => hostSnapshot(h).chatId, settings: getSettings(h) });
    const facade = {
        kinds: GENERATOR_KINDS,
        setupSteps: SETUP_STEPS,
        presets: API_MIX_PRESETS,
        run: (kind, opts) => proposeByKind(H(), kind, opts),
        runSpec: (spec, opts) => runProposal(H(), spec, opts),
        apply: (proposal, selectedItems, opts) => applyProposal(H(), proposal, selectedItems, opts),
        sources: opts => collectProposalSources(H(), opts),
        estimate: opts => estimateProposalTokens(H(), opts),
        diff: items => diffProposalItems(items),
        textDiff: (a, b, opts) => computeTextDiff(a, b, opts),
        undo: id => { const h = H(); const st = h.undoStack || h.state?.proposalUndo; return st ? st.undo(id, undoCtx(h)) : Promise.resolve({ ok: false, reason: 'no-stack', error: 'Undo stack unavailable.' }); },
        undoList: () => { const h = H(); const st = h.undoStack || h.state?.proposalUndo; return st ? st.list(undoCtx(h)) : []; },
        clearUndo: () => { const h = H(); const st = h.undoStack || h.state?.proposalUndo; return st ? st.clear() : 0; },
        previewPreset: (key, opts) => previewApiMixPreset(key, getSettings(H()), opts),
        applyPreset: (key, opts) => applyApiMixPreset(H(), key, opts),
        optInApps: () => listOptInApps(H()),
        cardThemeInfo: () => cardThemeInfoWith(H()),
        readCardTheme: opts => readActiveCardThemeWith(H(), opts),
        saveCardTheme: (patch, opts) => saveActiveCardThemeWith(H(), patch, opts),
        setupStep: (step, opts) => proposeSetupStep(H(), step, opts),
        applySetupStep: (step, items, opts) => applySetupStep(H(), step, items, opts),
        setupStatus: () => setupStatusWith(H()),
        dismissSetup: opts => dismissStorySetupWith(H(), opts),
        completeSetup: opts => completeStorySetupWith(H(), opts),
        openSetup: opts => openStorySetupWith(H(), typeof getApi === 'function' ? getApi() : null, opts),
    };
    for (const [k, fn] of Object.entries(GENERATORS)) {
        if (!k.includes(':')) facade[k] = opts => fn(H(), opts);
    }
    return facade;
}

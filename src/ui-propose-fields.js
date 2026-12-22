// Typed editable controls for all 41 PROPOSAL_ITEM_TYPES (zero raw JSON editors).
import { esc, safeColor, GROUP_VIBES } from './engine.js';
import { BAD_KEYS, isSafeKey, sliceGraphemes, graphemeCount, PROPOSAL_ITEM_TYPES } from './ai-propose.js';
import { SEALED_PLACEHOLDER, APP_LABEL_MAX } from './ai-generators.js';
import { sliceSafeHead } from './budget.js';
import {
    KINDS, HINT_LEVELS, NETWORK_TYPES, CHANNELS, ENTITY_TYPES, TARGET_MODES, REL_TYPES, hexColor,
} from './profiles.js';
import {
    EVENT_TYPES, EVENT_OUTPUTS, EVENT_MODES, TIMING_KINDS, EVERY_UNITS,
    EVENT_ALERT_KINDS, EVENT_ALERT_SEVERITIES,
    TRIGGER_TYPES, SEASONS, ALL_PHONE_ACTS, REL_FIELDS, newTrigger, triggerText,
} from './events.js';
import { RULE_ACTIONS, PHOTO_WHERE, OFTEN_MODES, SCOPES, WEEKDAYS } from './rules.js';
import { SEED_KINDS, OBVIOUSNESS, BEAT_KINDS, STAGE_PHASES, ADVANCE_MODES } from './arcs.js';
import { condCatalog } from './weather.js';
import { JOB_STATUSES, isSafeKey as isSafePiKey } from './phone-interactions.js';
import {
    JOB_STATUS_OPTIONS, PHOTO_OPS, PHOTO_OP_OPTIONS,
    PHONE_NUMBER_MAX, PHONE_HOTLINE_ID_MAX, PHONE_TARGET_MAX,
    ALL_PHONE_TARGET_ACTS, phoneTargetPlaceholder,
    isHiddenHotlineRef, isHiddenPhoneChar, isHiddenPhoneItemRef, maskPhoneTriggerForDisplay,
} from './ui-triggers.js';
import { KITS } from './appkits.js';
import { listCapabilities, appSourceIdOf } from './app-bridge.js';
import { normalizeCapabilities, sanitizePermissions } from './app-patch.js';
import { contrastInk, parseColor } from './ui-helpers.js';
import { safeDesignColor } from './world-design.js';
import { DEFAULT_WEEKDAYS, DEFAULT_MONTHS } from './phone-theme.js';
import {
    isHiddenMystery, hiddenMysteryIds, arcHiddenMysteryIds, containsPathSpoiler, redactPathForAuthor,
} from './ui-studio.js';

export const REDACTED_TEXT = '[Hidden — spoiler-safe mystery]';
export const HIDDEN_MYSTERY_LABEL = 'Hidden mystery';
const TOK_PREFIX = '__pt_';
const PATH_PREFIX = '@';
const SAFE_SEG_RE = /^[a-zA-Z0-9_-]+$/;
const MAX_NEST_DEPTH = 4;
const KNOWS_TEXT_MAX = 200;
const DAYS = [['sun', 'Sun'], ['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat']];
const MYSTERY_SEALED_FIELDS = ['truth', 'linkedTo', 'motive', 'endgame', 'knows', 'nextHint'];
const ARC_STATUSES = [['dormant', 'Dormant (OFF)'], ['seeding', 'Seeding'], ['breadcrumbing', 'Breadcrumbing'], ['active', 'Active']];
const FEED_MODES = [['off', 'Off'], ['day', 'Once per story day'], ['every', 'Every N turns']];
const FEEDS_STORY = [['off', 'No (private to phone)'], ['minor', 'As minor actions'], ['story', 'As story actions']];
const RULE_MODES = [['', 'Default'], ['approve', 'Ask for approval'], ['surprise', 'Silent / automatic']];
const OUTREACH_MODES = [['', 'Default'], ['approve', 'Ask for approval'], ['surprise', 'Silent / automatic']];
const RULE_WHO = [['scope', 'From scope'], ['scene', 'Someone in the scene'], ['picked', 'Picked people'], ['owner', 'Photo owner']];
const EVENT_REACH = [['public', 'Public'], ['private', 'Private'], ['mixed', 'Mixed']];
const NON_CHAR_ID_TYPES = new Set(['appSkin', 'network', 'rule', 'event', 'stage', 'arc', 'feed', 'appIdea', 'appBlueprint', 'appActivity']);
const CHAR_KV_KEYS = new Set(['rel', 'num', 'nick']);

const toBool = v => (typeof v === 'boolean' ? v : (typeof v === 'string' ? /^(true|yes|y|1|on)$/i.test(v.trim()) : !!v));
const safeString = v => { try { return String(v); } catch (_e) { return '[object]'; } };
const splitStrList = v => (typeof v === 'string' ? v.split(',').map(x => x.trim()).filter(Boolean) : (Array.isArray(v) ? v : []));

export const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
export const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

/** Deep-clone JSON-like data while stripping prototype-pollution keys and `undefined` values. */
export function cloneClean(val, depth = 0) {
    if (val === null || val === undefined) return val === null ? null : undefined;
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    if (typeof val !== 'object') return val;
    if (depth > 16) return safeString(val);
    if (Array.isArray(val)) return val.map(x => { const c = cloneClean(x, depth + 1); return c === undefined ? null : c; });
    const out = {};
    for (const k of Object.keys(val)) {
        if (!isSafeKey(k)) continue;
        const c = cloneClean(val[k], depth + 1);
        if (c !== undefined) out[k] = c;
    }
    return out;
}

/** Validate a numeric input element, rejecting `validity.badInput` and non-finite values. */
export function parseNumericInput(el, { allowBlank = false, integer = false, min = null, max = null } = {}) {
    if (!el) return { ok: false, value: null };
    if (el.validity && el.validity.badInput) return { ok: false, value: null };
    const raw = String(el.value ?? '').trim();
    if (raw === '') return allowBlank ? { ok: true, value: null } : { ok: false, value: null };
    let n = Number(raw);
    if (!Number.isFinite(n)) return { ok: false, value: null };
    if (integer) n = Math.round(n);
    if (min !== null && min !== '' && Number.isFinite(Number(min))) n = Math.max(Number(min), n);
    if (max !== null && max !== '' && Number.isFinite(Number(max))) n = Math.min(Number(max), n);
    return { ok: true, value: n };
}

export function isHiddenCharId(m, id) {
    if (!m || !m.cast || !id || typeof id !== 'string' || !isSafeKey(id)) return false;
    return hasOwn(m.cast, id) && isHiddenMystery(m.cast[id]);
}

function isAppOwnedRuleItem(item, ctx) {
    if (!item || typeof item !== 'object') return false;
    const o = isPlain(item.proposed) ? item.proposed : null;
    if ((o && appSourceIdOf(o)) || (isPlain(item.meta) && appSourceIdOf(item.meta))) return true;
    const rid = (o && typeof o.id === 'string' && o.id) || (typeof item.targetId === 'string' && item.targetId) || (isPlain(item.meta) && typeof item.meta.ruleId === 'string' && item.meta.ruleId) || '';
    const rules = ctx && ctx.m && Array.isArray(ctx.m.rules) ? ctx.m.rules : null;
    if (rid && rules) {
        const hit = rules.find(x => x && x.id === rid);
        if (hit && appSourceIdOf(hit)) return true;
    }
    return false;
}

export function isCharPickerItem(item) {
    return !!(item && ((isPlain(item.meta) && item.meta.isChar === true) || item.key === 'subjects'));
}

export function isCharKeyedKv(item) {
    if (!item || typeof item !== 'object') return false;
    const meta = isPlain(item.meta) ? item.meta : null;
    if (meta && (meta.valueType === 'rel' || meta.isChar === true || meta.charKeys === true)) return true;
    if (CHAR_KV_KEYS.has(item.key)) return true;
    return !!(meta && CHAR_KV_KEYS.has(meta.field));
}

function resolveArcAboutIds(m, arcIds) {
    if (!m || !Array.isArray(m.quests) || !arcIds.length) return [];
    const seen = new Set();
    const out = [];
    for (const raw of arcIds) {
        const aid = typeof raw === 'string' ? raw.trim() : '';
        if (!aid || seen.has(aid)) continue;
        seen.add(aid);
        const q = m.quests.find(x => x && x.id === aid);
        if (q) out.push(...arcHiddenMysteryIds(m, q));
    }
    return out;
}

function collectTriggerRefs(list, ids, arcIds) {
    if (!Array.isArray(list)) return;
    for (const t of list) {
        if (!isPlain(t)) continue;
        for (const k of ['a', 'b', 'who', 'to', 'target']) {
            if (typeof t[k] === 'string' && t[k]) ids.push(t[k]);
        }
        if (Array.isArray(t.ids)) ids.push(...t.ids);
        if (typeof t.quest === 'string' && t.quest) arcIds.push(t.quest);
    }
}

function collectMetaRefs(m, meta, ids, arcIds) {
    if (!isPlain(meta)) return;
    const tgt = typeof meta.target === 'string' ? meta.target : '';
    for (const k of ['charId', 'id', 'existingId', 'a', 'b', 'ownerId']) {
        if (typeof meta[k] === 'string' && meta[k]) ids.push(meta[k]);
    }
    if (typeof meta.targetId === 'string' && meta.targetId) {
        if (tgt === 'arc') arcIds.push(meta.targetId);
        else if (tgt !== 'world') ids.push(meta.targetId);
    }
    if (typeof meta.arcId === 'string' && meta.arcId) arcIds.push(meta.arcId);
    if (isPlain(meta.arc) && typeof meta.arc.id === 'string' && meta.arc.id) arcIds.push(meta.arc.id);
    if (typeof meta.ruleId === 'string' && meta.ruleId && m && Array.isArray(m.rules)) {
        const r = m.rules.find(x => x && x.id === meta.ruleId);
        if (r && isPlain(r.scope) && r.scope.kind === 'profile' && r.scope.id) ids.push(r.scope.id);
    }
    for (const k of ['aboutIds', 'ids', 'focusIds', 'installOn']) {
        if (Array.isArray(meta[k])) ids.push(...meta[k]);
    }
}

function collectValueRefs(item, val, ids, arcIds) {
    if (val == null) return;
    const type = item ? item.type : '';
    if (typeof val === 'string') {
        if (isCharPickerItem(item)) ids.push(val);
        return;
    }
    if (Array.isArray(val)) {
        if (type === 'triggers') collectTriggerRefs(val, ids, arcIds);
        else if (type === 'beliefs') {
            for (const x of val) if (isPlain(x) && typeof x.about === 'string' && x.about) ids.push(x.about);
        } else if (isCharPickerItem(item)) {
            for (const x of val) if (typeof x === 'string' && x) ids.push(x);
        }
        return;
    }
    if (!isPlain(val)) return;
    if (!NON_CHAR_ID_TYPES.has(type) && typeof val.id === 'string' && val.id) ids.push(val.id);
    if (type === 'arc' && typeof val.id === 'string' && val.id) arcIds.push(val.id);
    for (const k of ['a', 'b', 'about', 'ownerId', 'knowsAbout', 'who', 'pov']) {
        if (typeof val[k] === 'string' && val[k]) ids.push(val[k]);
    }
    for (const k of ['arcId', 'requireQuest']) {
        if (typeof val[k] === 'string' && val[k]) arcIds.push(val[k]);
    }
    for (const k of ['parties', 'knowers', 'with', 'knownBy', 'targets', 'picked', 'subjects', 'installOn', 'linkedMysteries']) {
        if (Array.isArray(val[k])) ids.push(...val[k]);
    }
    if (Array.isArray(val.members)) {
        for (const mb of val.members) {
            if (typeof mb === 'string' && mb) ids.push(mb);
            else if (isPlain(mb) && typeof mb.id === 'string' && mb.id) ids.push(mb.id);
        }
    }
    if (isPlain(val.mystery) && typeof val.mystery.arcId === 'string' && val.mystery.arcId) arcIds.push(val.mystery.arcId);
    if (isPlain(val.scope) && val.scope.kind === 'profile' && typeof val.scope.id === 'string' && val.scope.id) ids.push(val.scope.id);
    if (isPlain(val.when)) {
        if (Array.isArray(val.when.present)) ids.push(...val.when.present);
        if (typeof val.when.quest === 'string' && val.when.quest) arcIds.push(val.when.quest);
    }
    if (isPlain(val.then)) {
        for (const k of ['whoIds', 'sendTo', 'never']) {
            if (Array.isArray(val.then[k])) ids.push(...val.then[k]);
        }
    }
    if (isPlain(val.outreach)) {
        if (Array.isArray(val.outreach.picked)) ids.push(...val.outreach.picked);
        if (typeof val.outreach.requireQuest === 'string' && val.outreach.requireQuest) arcIds.push(val.outreach.requireQuest);
    }
    if (isPlain(val.rel)) ids.push(...Object.keys(val.rel));
    if (isCharKeyedKv(item)) ids.push(...Object.keys(val));
    collectTriggerRefs(val.triggers, ids, arcIds);
    if (Array.isArray(val.stages)) {
        for (const st of val.stages) {
            if (!isPlain(st)) continue;
            collectTriggerRefs(st.triggers, ids, arcIds);
            if (Array.isArray(st.targets)) ids.push(...st.targets);
            if (typeof st.pov === 'string' && st.pov) ids.push(st.pov);
        }
    }
}

/** Collect hidden-mystery `aboutIds` from a meta/config object (for text redaction only, never picker labels). */
export function metaAboutIds(m, meta) {
    if (!m || !isPlain(meta)) return [];
    const ids = [];
    const arcIds = [];
    collectMetaRefs(m, meta, ids, arcIds);
    return [...new Set([...hiddenMysteryIds(m, ids), ...resolveArcAboutIds(m, arcIds)])];
}

/** Collect hidden-mystery `aboutIds` from a proposal's metadata and optional extra IDs (text only). */
export function proposalAboutIds(m, proposal, extra = null) {
    if (!m) return [];
    const ids = Array.isArray(extra) ? extra.slice() : [];
    const arcIds = [];
    if (isPlain(proposal) && isPlain(proposal.meta)) collectMetaRefs(m, proposal.meta, ids, arcIds);
    return [...new Set([...hiddenMysteryIds(m, ids), ...resolveArcAboutIds(m, arcIds)])];
}

export function itemAboutIds(m, item, proposalMeta = null) {
    if (!m) return [];
    const ids = [];
    const arcIds = [];
    if (isPlain(proposalMeta)) collectMetaRefs(m, proposalMeta, ids, arcIds);
    if (item && typeof item === 'object') {
        collectMetaRefs(m, item.meta, ids, arcIds);
        collectValueRefs(item, item.proposed, ids, arcIds);
        collectValueRefs(item, item.now, ids, arcIds);
    }
    return [...new Set([...hiddenMysteryIds(m, ids), ...resolveArcAboutIds(m, arcIds)])];
}

/** Return the single non-hidden character ID whose own secret names may be shown while editing `item`, or `''`. */
export function allowedSecretCharId(m, item, proposalMeta = null) {
    if (!item || typeof item !== 'object') return '';
    const isSec = !!(isPlain(item.meta) && item.meta.allowSecretEdit)
        || item.type === 'secret' || item.key === 'secret' || item.key === 'secrets';
    if (!isSec) return '';
    const cid = (isPlain(item.meta) && typeof item.meta.charId === 'string' && item.meta.charId.trim())
        || (isPlain(proposalMeta) && typeof proposalMeta.charId === 'string' && proposalMeta.charId.trim())
        || '';
    if (!cid || !isSafeKey(cid)) return '';
    if (m && isHiddenCharId(m, cid)) return '';
    return cid;
}

export function allowsSecretNameEdit(item, m = null, proposalMeta = null) {
    return !!allowedSecretCharId(m, item, proposalMeta);
}

function memWithoutCharSecret(m, charId) {
    if (!m || !isPlain(m.cast) || !charId || !isSafeKey(charId)) return m;
    if (!hasOwn(m.cast, charId) || !m.cast[charId] || isHiddenMystery(m.cast[charId])) return m;
    if (!m.cast[charId].secret) return m;
    const cast = Object.assign(Object.create(null), m.cast);
    const copy = Object.assign({}, m.cast[charId]);
    delete copy.secret;
    cast[charId] = copy;
    return Object.assign({}, m, { cast });
}

export function hasTextSpoiler(m, text, { aboutIds = null, includeSecretNames = true, allowSecretCharId = '' } = {}) {
    if (!m || text == null) return false;
    const s = safeString(text);
    if (!s || s === SEALED_PLACEHOLDER || s === REDACTED_TEXT) return false;
    const mm = (includeSecretNames && allowSecretCharId) ? memWithoutCharSecret(m, allowSecretCharId) : m;
    return containsPathSpoiler(mm, s, { aboutIds, includeSecretNames });
}

export function safeText(m, text, { aboutIds = null, includeSecretNames = true, allowSecretCharId = '' } = {}) {
    if (text == null) return '';
    const s = safeString(text);
    if (!s || s === SEALED_PLACEHOLDER || s === REDACTED_TEXT) return s;
    const mm = (includeSecretNames && allowSecretCharId) ? memWithoutCharSecret(m, allowSecretCharId) : m;
    return redactPathForAuthor(mm, s, { aboutIds, includeSecretNames });
}

/** Check untruncated strings (and combined text) inside a proposal value for spoilers. */
export function hasValueSpoiler(m, val, opts = {}) {
    if (!m || val == null) return false;
    const parts = [];
    let totalLen = 0;
    const walk = (v, depth) => {
        if (v == null || depth > 8) return false;
        if (typeof v === 'string') {
            if (!v || v === SEALED_PLACEHOLDER || v === REDACTED_TEXT) return false;
            if (hasTextSpoiler(m, v, opts)) return true;
            if (totalLen < 32768) {
                const take = v.length > 8192 ? v.slice(0, 8192) : v;
                parts.push(take);
                totalLen += take.length + 1;
            }
            return false;
        }
        if (Array.isArray(v)) {
            for (const x of v) if (walk(x, depth + 1)) return true;
            return false;
        }
        if (isPlain(v)) {
            for (const k of Object.keys(v)) {
                if (!isSafeKey(k)) continue;
                if (hasTextSpoiler(m, k, opts)) return true;
                if (walk(v[k], depth + 1)) return true;
            }
        }
        return false;
    };
    if (walk(val, 0)) return true;
    return parts.length > 1 && hasTextSpoiler(m, parts.join(' '), opts);
}

function maskTriggerList(m, list, maskId) {
    if (!Array.isArray(list)) return list;
    return list.map(t => {
        if (!isPlain(t)) return t;
        const c = Object.assign({}, t);
        for (const k of ['a', 'b', 'who', 'to', 'target']) {
            if (typeof c[k] === 'string') c[k] = maskId(c[k]);
        }
        if (Array.isArray(c.ids)) c.ids = c.ids.map(x => (typeof x === 'string' ? maskId(x) : x));
        return c.type === 'phone'
            ? maskPhoneTriggerForDisplay(m, c, { isHiddenChar: id => isHiddenCharId(m, id), hiddenCharLabel: HIDDEN_MYSTERY_LABEL, redactedText: REDACTED_TEXT })
            : c;
    });
}

function maskCharMapKeys(m, obj) {
    if (!isPlain(obj)) return obj;
    const out = {};
    let hidN = 0;
    for (const k of Object.keys(obj)) {
        if (!isSafeKey(k)) continue;
        if (isHiddenCharId(m, k)) {
            hidN++;
            let nk = hidN === 1 ? HIDDEN_MYSTERY_LABEL : `${HIDDEN_MYSTERY_LABEL} ${hidN}`;
            while (hasOwn(out, nk)) { hidN++; nk = `${HIDDEN_MYSTERY_LABEL} ${hidN}`; }
            out[nk] = obj[k];
        } else {
            out[k] = obj[k];
        }
    }
    return out;
}

/** Return a shallow-cloned copy of `val` with hidden-mystery character IDs replaced by `HIDDEN_MYSTERY_LABEL` for diff summaries. */
export function maskHiddenIdsForSummary(m, item, val) {
    if (!m || !m.cast || val == null || !item) return val;
    const maskId = id => (typeof id === 'string' && isHiddenCharId(m, id) ? HIDDEN_MYSTERY_LABEL : id);
    const maskArr = arr => (Array.isArray(arr) ? arr.map(x => (typeof x === 'string' ? maskId(x) : x)) : arr);
    const type = item.type;
    if (isCharPickerItem(item)) {
        if (typeof val === 'string') return maskId(val);
        if (Array.isArray(val)) return maskArr(val);
        return val;
    }
    if (type === 'triggers') return maskTriggerList(m, val, maskId);
    if (type === 'beliefs' && Array.isArray(val)) {
        return val.map(x => (isPlain(x) && typeof x.about === 'string' ? Object.assign({}, x, { about: maskId(x.about) }) : x));
    }
    if (!isPlain(val)) return val;
    if (type === 'kv' && isCharKeyedKv(item)) return maskCharMapKeys(m, val);
    const c = Object.assign({}, val);
    if (type === 'secret' && Array.isArray(c.knownBy)) c.knownBy = maskArr(c.knownBy);
    else if (type === 'feeling') { c.a = maskId(c.a); c.b = maskId(c.b); }
    else if (type === 'knows') { c.a = maskId(c.a); c.b = maskId(c.b); if (Array.isArray(c.with)) c.with = maskArr(c.with); }
    else if (type === 'thread') {
        c.a = maskId(c.a); c.b = maskId(c.b);
        if (Array.isArray(c.parties)) c.parties = maskArr(c.parties);
        if (Array.isArray(c.knowers)) c.knowers = maskArr(c.knowers);
    } else if (type === 'network' && Array.isArray(c.members)) {
        c.members = c.members.map(mb => (typeof mb === 'string' ? maskId(mb) : (isPlain(mb) ? Object.assign({}, mb, { id: maskId(mb.id) }) : mb)));
    } else if (type === 'group' && Array.isArray(c.members)) {
        c.members = maskArr(c.members);
    } else if (type === 'npc') {
        if (typeof c.id === 'string' && isHiddenCharId(m, c.id)) { c.id = HIDDEN_MYSTERY_LABEL; c.name = HIDDEN_MYSTERY_LABEL; }
        if (isPlain(c.rel)) c.rel = maskCharMapKeys(m, c.rel);
    } else if (type === 'mystery') {
        if (typeof c.id === 'string' && isHiddenCharId(m, c.id)) c.id = HIDDEN_MYSTERY_LABEL;
        if (isPlain(c.mystery) && typeof c.mystery.linkedTo === 'string') {
            c.mystery = Object.assign({}, c.mystery, { linkedTo: maskId(c.mystery.linkedTo) });
        }
    } else if (type === 'rule') {
        if (isPlain(c.scope) && c.scope.kind === 'profile') c.scope = Object.assign({}, c.scope, { id: maskId(c.scope.id) });
        if (isPlain(c.when) && Array.isArray(c.when.present)) c.when = Object.assign({}, c.when, { present: maskArr(c.when.present) });
        if (isPlain(c.then)) {
            c.then = Object.assign({}, c.then);
            for (const k of ['whoIds', 'sendTo', 'never']) if (Array.isArray(c.then[k])) c.then[k] = maskArr(c.then[k]);
        }
        if (Array.isArray(c.triggers)) c.triggers = maskTriggerList(m, c.triggers, maskId);
    } else if (type === 'event') {
        if (Array.isArray(c.targets)) c.targets = maskArr(c.targets);
        if (Array.isArray(c.triggers)) c.triggers = maskTriggerList(m, c.triggers, maskId);
    } else if (type === 'outreach' && Array.isArray(c.picked)) {
        c.picked = maskArr(c.picked);
    } else if (type === 'appIdea' && typeof c.ownerId === 'string') {
        c.ownerId = maskId(c.ownerId);
    } else if (type === 'appActivity') {
        if (typeof c.who === 'string') c.who = maskId(c.who);
        if (Array.isArray(c.triggers)) c.triggers = maskTriggerList(m, c.triggers, maskId);
    } else if (type === 'stage' && Array.isArray(c.triggers)) {
        c.triggers = maskTriggerList(m, c.triggers, maskId);
    } else if (type === 'arc' && Array.isArray(c.stages)) {
        c.stages = c.stages.map(st => (isPlain(st) && Array.isArray(st.triggers) ? Object.assign({}, st, { triggers: maskTriggerList(m, st.triggers, maskId) }) : st));
    } else if (type === 'onViewed' && typeof c.knowsAbout === 'string') {
        c.knowsAbout = maskId(c.knowsAbout);
    }
    return c;
}

function toHex6(v, fallback = '#64748b') {
    const h = hexColor(v);
    if (h) return h;
    const pc = parseColor(v);
    if (pc) {
        const b = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
        return `#${b(pc.r)}${b(pc.g)}${b(pc.b)}`;
    }
    return hexColor(fallback) || '#64748b';
}

function parseCssColor(raw, { allowAlpha = false } = {}) {
    const h = hexColor(raw);
    if (h) return h;
    if (!allowAlpha || typeof raw !== 'string') return '';
    return safeDesignColor(raw, '');
}

function fixedThemeSlots(item) {
    if (!item || !isPlain(item.meta)) return null;
    if (item.meta.themePath === 'weekdays') return { labels: DEFAULT_WEEKDAYS, maxLen: 18 };
    if (item.meta.themePath === 'months') return { labels: DEFAULT_MONTHS, maxLen: 24 };
    return null;
}

function safeKeys(obj) {
    if (!isPlain(obj)) return [];
    return Object.keys(obj).filter(isSafeKey);
}

function normOpts(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const o of list) {
        if (Array.isArray(o)) {
            const desc = typeof o[2] === 'string' ? o[2] : (typeof o[3] === 'string' ? o[3] : '');
            out.push({ value: o[0], label: String(o[1] ?? o[0] ?? ''), desc });
        } else if (isPlain(o)) {
            out.push({ value: o.value, label: String(o.label ?? o.value ?? ''), desc: typeof o.desc === 'string' ? o.desc : '' });
        } else if (o != null) {
            out.push({ value: o, label: String(o), desc: '' });
        }
    }
    return out;
}

/** Build shared entity lists, token maps, and unique ID generators for a review panel. */
export function createFieldContext(api, { prefix = 'phx-pf', dkeyPrefix = 'prop', aboutIds = null, proposalKind = '', proposalMeta = null } = {}) {
    const m = api && api.state && api.state.memory ? api.state.memory.mem : null;
    let sysIds = new Set();
    try {
        const e = api && typeof api.E === 'function' ? api.E() : null;
        if (e && e.SYSTEM_IDS) sysIds = e.SYSTEM_IDS;
    } catch (_e) { /* */ }

    const baseAbout = Array.isArray(aboutIds) ? [...new Set(aboutIds)] : [];
    const catLabel = v => safeText(m, v, { includeSecretNames: true });
    const people = [];
    const names = Object.create(null);
    if (m && isPlain(m.cast)) {
        for (const id of Object.keys(m.cast)) {
            if (!isSafeKey(id) || sysIds.has(id)) continue;
            const c = m.cast[id];
            if (!c) continue;
            if (isHiddenMystery(c)) {
                names[id] = HIDDEN_MYSTERY_LABEL;
                continue;
            }
            const lbl = catLabel(c.name || id);
            names[id] = lbl;
            people.push([id, lbl]);
        }
        people.sort((a, b) => a[1].localeCompare(b[1]));
    }
    const networks = (m && Array.isArray(m.networks) ? m.networks : [])
        .filter(n => n && isSafeKey(n.id))
        .map(n => { const l = catLabel(n.name || n.id); names[n.id] = l; return [n.id, l]; });
    const events = (m && Array.isArray(m.events) ? m.events : [])
        .filter(ev => ev && isSafeKey(ev.id))
        .map(ev => { const l = catLabel(ev.name || ev.id); names[ev.id] = l; return [ev.id, l]; });
    const quests = (m && Array.isArray(m.quests) ? m.quests : [])
        .filter(q => q && isSafeKey(q.id))
        .map(q => { const l = catLabel(q.name || q.id); names[q.id] = l; return [q.id, l]; });
    const automations = [
        ...events.map(([id, l]) => [id, '📣 ' + l]),
        ...(m && Array.isArray(m.rules) ? m.rules : [])
            .filter(r => r && isSafeKey(r.id))
            .map(r => { const l = '⚡ ' + catLabel(r.name || r.id); names['rule:' + r.id] = l; return ['rule:' + r.id, l]; }),
        ...(m && Array.isArray(m.appCadence) ? m.appCadence : [])
            .filter(c => c && isSafeKey(c.id))
            .map(c => { const l = '🔁 ' + catLabel(c.space || c.id); names['cad:' + c.id] = l; return ['cad:' + c.id, l]; }),
    ];
    let apps = [];
    try {
        const raw = api && typeof api.appProfiles === 'function'
            ? api.appProfiles()
            : (api && typeof api.homeApps === 'function' ? api.homeApps() : []);
        apps = (Array.isArray(raw) ? raw : [])
            .filter(a => a && isSafeKey(String(a.id || '')))
            .map(a => [String(a.id), catLabel(a.label || a.id)]);
    } catch (_e) { /* */ }

    const ctx = {
        api,
        m,
        prefix,
        dkeyPrefix,
        baseAbout,
        proposalKind: String(proposalKind || ''),
        proposalMeta: isPlain(proposalMeta) ? proposalMeta : null,
        seq: 0,
        tokToVal: new Map(),
        valToTok: new Map(),
        paths: [],
        pathKeyToId: new Map(),
        people,
        networks,
        events,
        quests,
        automations,
        apps,
        names,
        uid(tag = 'f') { return `${prefix}-${tag}${++ctx.seq}`; },
    };
    return ctx;
}

/** Clear per-draw ID sequence, value-token maps, and encoded path tables before a full redraw. */
export function resetFieldContextTokens(ctx) {
    if (!ctx) return;
    ctx.seq = 0;
    ctx.tokToVal.clear();
    ctx.valToTok.clear();
    ctx.paths.length = 0;
    ctx.pathKeyToId.clear();
}

/** Tokenize a value for safe placement in `value` / `data-*` attributes without leaking spoilers or types. */
export function tokValue(ctx, raw, { aboutIds = null, force = false } = {}) {
    if (raw === '' && !force) return '';
    const isStr = typeof raw === 'string';
    const s = isStr ? raw : safeString(raw ?? '');
    const needsTok = force || !isStr || s.startsWith(TOK_PREFIX) || BAD_KEYS.has(s)
        || isHiddenCharId(ctx.m, s)
        || hasTextSpoiler(ctx.m, s, { aboutIds: aboutIds || null, includeSecretNames: true });
    if (!needsTok) return s;
    const mapKey = `${typeof raw}:${s}`;
    if (ctx.valToTok.has(mapKey)) return ctx.valToTok.get(mapKey);
    const tok = `${TOK_PREFIX}${ctx.tokToVal.size + 1}`;
    ctx.tokToVal.set(tok, raw);
    ctx.valToTok.set(mapKey, tok);
    return tok;
}

export function untokValue(ctx, tok) {
    const s = String(tok ?? '');
    if (!s.startsWith(TOK_PREFIX)) return s;
    return ctx && ctx.tokToVal && ctx.tokToVal.has(s) ? ctx.tokToVal.get(s) : undefined;
}

function encPath(ctx, segs, aboutIds = null, { force = false } = {}) {
    if (!segs || !segs.length) return '';
    const simple = !force && segs.every(sg => {
        const s = String(sg);
        return SAFE_SEG_RE.test(s) && !BAD_KEYS.has(s) && !s.startsWith(PATH_PREFIX)
            && !isHiddenCharId(ctx.m, s)
            && !hasTextSpoiler(ctx.m, s, { aboutIds: aboutIds || ctx.baseAbout, includeSecretNames: true });
    });
    if (simple) return segs.join('.');
    const key = segs.map(x => `${typeof x}:${String(x)}`).join('\u0000');
    if (ctx.pathKeyToId.has(key)) return ctx.pathKeyToId.get(key);
    const id = `${PATH_PREFIX}${ctx.paths.length}`;
    ctx.paths.push(segs.slice());
    ctx.pathKeyToId.set(key, id);
    return id;
}

function decPath(ctx, raw) {
    const s = String(raw ?? '');
    if (!s) return [];
    if (s.startsWith(PATH_PREFIX)) {
        const rest = s.slice(1);
        if (!/^\d+$/.test(rest)) return null;
        const i = Number(rest);
        return (ctx && Array.isArray(ctx.paths) && Number.isInteger(i) && i >= 0 && i < ctx.paths.length && Array.isArray(ctx.paths[i]))
            ? ctx.paths[i].slice()
            : null;
    }
    const parts = s.split('.');
    for (const p of parts) if (!isSafeKey(p)) return null;
    return parts;
}

function getAt(root, segs) {
    let cur = root;
    for (const sg of segs) {
        if (cur == null || typeof cur !== 'object') return undefined;
        if (Array.isArray(cur)) {
            const i = Number(sg);
            if (!Number.isInteger(i) || i < 0 || i >= cur.length) return undefined;
            cur = cur[i];
        } else {
            const k = String(sg);
            if (!isSafeKey(k) || !hasOwn(cur, k)) return undefined;
            cur = cur[k];
        }
    }
    return cur;
}

function setAt(item, segs, value) {
    if (!segs.length) { item.proposed = value; return true; }
    const isIdx = sg => typeof sg === 'number' || /^\d+$/.test(String(sg));
    const initContainer = (prev, wantArr) => (wantArr ? (typeof prev === 'string' ? splitStrList(prev) : []) : {});
    if (item.proposed == null || typeof item.proposed !== 'object') {
        item.proposed = initContainer(item.proposed, isIdx(segs[0]));
    }
    let cur = item.proposed;
    for (let i = 0; i < segs.length - 1; i++) {
        const sg = segs[i];
        const nextIsIdx = isIdx(segs[i + 1]);
        if (Array.isArray(cur)) {
            const idx = Number(sg);
            if (!Number.isInteger(idx) || idx < 0 || idx > 500) return false;
            if (cur[idx] == null || typeof cur[idx] !== 'object') cur[idx] = initContainer(cur[idx], nextIsIdx);
            cur = cur[idx];
        } else {
            const k = String(sg);
            if (!isSafeKey(k)) return false;
            if (!hasOwn(cur, k) || cur[k] == null || typeof cur[k] !== 'object') cur[k] = initContainer(hasOwn(cur, k) ? cur[k] : undefined, nextIsIdx);
            cur = cur[k];
        }
    }
    const last = segs[segs.length - 1];
    if (Array.isArray(cur)) {
        const idx = Number(last);
        if (!Number.isInteger(idx) || idx < 0 || idx > 500) return false;
        cur[idx] = value;
        return true;
    }
    const lk = String(last);
    if (!isSafeKey(lk)) return false;
    cur[lk] = value;
    return true;
}

function ensureArrayAt(item, segs) {
    let arr = getAt(item.proposed, segs);
    if (!Array.isArray(arr)) {
        arr = typeof arr === 'string' ? splitStrList(arr) : [];
        if (!setAt(item, segs, arr)) return null;
    }
    return arr;
}

function ensureObjAt(item, segs) {
    let obj = getAt(item.proposed, segs);
    if (!isPlain(obj)) {
        obj = {};
        if (!setAt(item, segs, obj)) return null;
    }
    return obj;
}

function migrateTempTrigger(t) {
    if (!isPlain(t) || t.type !== 'temp') return;
    const hasDeg = t.deg !== undefined && t.deg !== null && t.deg !== '';
    const hasF = t.f !== undefined && t.f !== null && t.f !== '';
    if (!hasDeg && hasF) {
        const n = Number(t.f);
        t.deg = Number.isFinite(n) ? n : 20;
        t.unit = 'F';
        delete t.f;
    } else if (hasDeg) {
        if (!t.unit) t.unit = 'C';
        if (hasOwn(t, 'f')) delete t.f;
    }
}

function normalizeTriggerRow(raw) {
    if (!isPlain(raw)) return { type: 'keywords', words: String(raw ?? '') };
    if (raw.type === 'temp') migrateTempTrigger(raw);
    if (raw.type === 'phone' && !raw.what) raw.what = 'text';
    return raw;
}

function normalizeTriggerArray(list) {
    return Array.isArray(list) ? list.map(normalizeTriggerRow) : list;
}

function normalizeNetRows(list) {
    return Array.isArray(list)
        ? list.map(n => (isPlain(n) ? n : { id: '', name: String(n ?? ''), type: 'other', role: '' }))
        : list;
}

function blankStage(name = '') {
    return { name, brief: '', obviousness: 'faint', every: 8, advance: '', advanceMode: 'ask', kind: 'both', phase: '', triggers: [] };
}

function knowersModeOf(knowers) {
    if (knowers === null || knowers === undefined) return 'parties';
    if (Array.isArray(knowers) && knowers.includes('public')) return 'public';
    if (Array.isArray(knowers) && (knowers.length === 0 || knowers.includes('__none__'))) return 'none';
    return 'picked';
}

function recomputeBlueprintPermissions(proposed) {
    if (!isPlain(proposed)) return;
    const all = listCapabilities();
    const allowed = new Set(all.filter(d => d && !d.placeholder).map(d => d.key));
    const offCaps = [];
    const allowCaps = [];
    for (const d of all) {
        if (!d) continue;
        if (d.defaultMode === 'off' || d.placeholder) offCaps.push(d.key);
        else if (d.defaultMode === 'allow') allowCaps.push(d.key);
    }
    const caps = normalizeCapabilities(proposed.capabilities).filter(k => allowed.has(k));
    const rawPerms = isPlain(proposed.permissions) ? proposed.permissions : null;
    const filtered = rawPerms
        ? Object.fromEntries(caps.filter(k => hasOwn(rawPerms, k)).map(k => [k, rawPerms[k]]))
        : null;
    proposed.permissions = sanitizePermissions(filtered, { capabilities: caps, allowAllow: false, offCaps, allowCaps });
}

/** Create an editable draft clone of a proposal item. */
export function cloneDraftItem(item) {
    if (!isPlain(item)) {
        return {
            id: '', key: '', label: '', type: 'text', now: null, proposed: null,
            meta: {}, options: [], checked: false, disabled: true,
            _sealedEdits: new Set(), _nullable: false,
        };
    }
    const base = cloneClean(item);
    if (base.proposed === undefined) base.proposed = null;
    if (base.now === undefined) base.now = null;
    base.meta = isPlain(base.meta) ? base.meta : {};
    base.options = Array.isArray(base.options) ? base.options : [];
    const type = base.type;
    if ((type === 'tags' || type === 'list' || type === 'aliases' || type === 'multiselect') && typeof base.proposed === 'string') {
        base.proposed = splitStrList(base.proposed);
    } else if (type === 'beliefs') {
        if (typeof base.proposed === 'string') {
            base.proposed = base.proposed.split('\n').map(x => x.trim()).filter(Boolean).map(text => ({ text, about: '', wrong: false }));
        } else if (Array.isArray(base.proposed)) {
            base.proposed = base.proposed.map(x => (isPlain(x) ? x : { text: String(x ?? ''), about: '', wrong: false }));
        }
    } else if (type === 'networks' && Array.isArray(base.proposed)) {
        base.proposed = normalizeNetRows(base.proposed);
    } else if (type === 'triggers' && Array.isArray(base.proposed)) {
        base.proposed = normalizeTriggerArray(base.proposed);
    } else if (isPlain(base.proposed)) {
        const p = base.proposed;
        if (type === 'knows') {
            if (p.from === undefined && typeof p.source === 'string') p.from = p.source;
            delete p.depth;
            if (typeof p.source === 'string') delete p.source;
        } else if (type === 'thread') {
            if (!Array.isArray(p.parties) || !p.parties.length) {
                p.parties = [p.a, p.b].filter(x => typeof x === 'string' && x.trim());
            }
            if (Array.isArray(p.knowers) && p.knowers.length === 0) p.knowers = ['__none__'];
            base._knMode = knowersModeOf(p.knowers);
        } else if (type === 'network' && Array.isArray(p.members)) {
            p.members = p.members.map(mb => (isPlain(mb) ? mb : { id: String(mb ?? ''), role: '' }));
        } else if (type === 'npc') {
            if (typeof p.aliases === 'string') p.aliases = splitStrList(p.aliases);
            if (Array.isArray(p.networks)) p.networks = normalizeNetRows(p.networks);
            if (p.kind === 'entity') p.hasPhone = false;
            if (isPlain(p.outreach)) p.outreach.enabled = false;
        } else if (type === 'secret') {
            if (typeof p.names === 'string') p.names = splitStrList(p.names);
            if (typeof p.knownBy === 'string') p.knownBy = splitStrList(p.knownBy);
        } else if (type === 'rule') {
            if (Array.isArray(p.triggers)) p.triggers = normalizeTriggerArray(p.triggers);
            if (isPlain(p.when) && typeof p.when.present === 'string') p.when.present = splitStrList(p.when.present);
            if (isPlain(p.then)) {
                if (typeof p.then.sendTo === 'string') p.then.sendTo = splitStrList(p.then.sendTo);
                if (typeof p.then.whoIds === 'string') p.then.whoIds = splitStrList(p.then.whoIds);
                if (hasOwn(p.then, 'unset')) p.then.unset = toBool(p.then.unset);
            }
        } else if (type === 'event' || type === 'stage') {
            if (Array.isArray(p.triggers)) p.triggers = normalizeTriggerArray(p.triggers);
        } else if (type === 'arc') {
            if (typeof p.seeds === 'string') p.seeds = splitStrList(p.seeds);
            if (Array.isArray(p.stages)) {
                p.stages = p.stages.map(st => {
                    const row = isPlain(st) ? st : blankStage(String(st ?? ''));
                    if (Array.isArray(row.triggers)) row.triggers = normalizeTriggerArray(row.triggers);
                    return row;
                });
            }
        } else if (type === 'appIdea') {
            if (typeof p.capabilities === 'string') p.capabilities = splitStrList(p.capabilities);
        } else if (type === 'appBlueprint') {
            for (const k of ['screens', 'features', 'capabilities']) {
                if (typeof p[k] === 'string') p[k] = splitStrList(p[k]);
            }
        } else if (type === 'appActivity') {
            if ((base.meta.kind === 'cadence' || hasOwn(p, 'space')) && Array.isArray(p.triggers)) {
                p.triggers = normalizeTriggerArray(p.triggers);
            }
        } else if (type === 'lockedLine') {
            if (typeof p.line === 'string' && !hasOwn(base.meta, 'origLine')) base.meta.origLine = p.line;
        } else if (type === 'record' && Array.isArray(base.fields)) {
            for (const f of base.fields) {
                if (isPlain(f) && isSafeKey(f.key) && (f.type === 'list' || f.type === 'tags') && typeof p[f.key] === 'string') {
                    p[f.key] = splitStrList(p[f.key]);
                }
            }
        }
    }
    base._sealedEdits = new Set();
    base._nullable = item.type === 'number' && (item.proposed === null || !!(isPlain(item.meta) && item.meta.nullable));
    return base;
}

function isMysteryHideFromMe(item) {
    if (!item || item.type !== 'mystery') return false;
    if (isPlain(item.meta) && item.meta.hideFromMe) return true;
    const p = isPlain(item.proposed) ? item.proposed : null;
    const my = p && isPlain(p.mystery) ? p.mystery : p;
    return !!((p && p.hideFromMe && !(my && my.revealed)) || (my && my.hideFromMe && !my.revealed));
}

export function isItemSealed(item) {
    if (!item || typeof item !== 'object') return false;
    const meta = isPlain(item.meta) ? item.meta : null;
    if (meta && (meta.sealed || meta.sealedToken)) return true;
    return isMysteryHideFromMe(item);
}

function sealedFieldsOf(item) {
    if (!isItemSealed(item)) return new Set();
    const meta = isPlain(item.meta) ? item.meta : null;
    const declared = meta && Array.isArray(meta.sealedFields) && meta.sealedFields.length ? meta.sealedFields : null;
    if (item.type === 'mystery') {
        if (!declared) return new Set(MYSTERY_SEALED_FIELDS);
        return isMysteryHideFromMe(item) ? new Set([...MYSTERY_SEALED_FIELDS, ...declared]) : new Set(declared);
    }
    return declared ? new Set(declared) : new Set(['']);
}

function stripSealedPlaceholders(val, depth = 0) {
    if (typeof val === 'string') return val.trim() === SEALED_PLACEHOLDER ? '' : val;
    if (val == null || typeof val !== 'object' || depth > 16) return val;
    if (Array.isArray(val)) {
        return val
            .filter(x => !(typeof x === 'string' && x.trim() === SEALED_PLACEHOLDER))
            .map(x => stripSealedPlaceholders(x, depth + 1));
    }
    if (isPlain(val)) {
        for (const k of Object.keys(val)) {
            if (!isSafeKey(k)) { delete val[k]; continue; }
            const v = val[k];
            if (typeof v === 'string' && v.trim() === SEALED_PLACEHOLDER) delete val[k];
            else if (v && typeof v === 'object') val[k] = stripSealedPlaceholders(v, depth + 1);
        }
    }
    return val;
}

/** Produce a clean item object for `api.applyProposal`, preserving `meta.sealedToken` and never sending `SEALED_PLACEHOLDER` as a user edit. */
export function prepareItemForApply(draft, orig = null) {
    const origMeta = orig && isPlain(orig.meta) ? cloneClean(orig.meta) : {};
    const draftMeta = isPlain(draft.meta) ? cloneClean(draft.meta) : {};
    const meta = Object.assign({}, origMeta, draftMeta);
    delete meta.sealedReplaced;
    const origToken = origMeta.sealedToken || draftMeta.sealedToken || '';
    if (origToken) meta.sealedToken = origToken;
    if (hasOwn(origMeta, 'origLine')) meta.origLine = origMeta.origLine;
    const edits = draft._sealedEdits instanceof Set ? draft._sealedEdits : new Set();
    let proposed = cloneClean(draft.proposed);
    if (proposed === undefined) proposed = null;

    const sealed = (orig && isItemSealed(orig))
        || (!orig && isItemSealed(draft))
        || !!(draftMeta.sealed || draftMeta.sealedToken || (draft.type === 'mystery' && draftMeta.hideFromMe));
    if (sealed) {
        const sFields = sealedFieldsOf(orig && isItemSealed(orig) ? orig : draft);
        if (draft.type === 'mystery' && isPlain(proposed)) {
            const my = isPlain(proposed.mystery) ? proposed.mystery : proposed;
            const replaced = [];
            for (const f of sFields) {
                if (!f || !isSafeKey(f)) continue;
                const val = hasOwn(my, f) ? my[f] : undefined;
                const trimmed = typeof val === 'string' ? val.trim() : '';
                if (edits.has(f) && trimmed && trimmed !== SEALED_PLACEHOLDER && trimmed !== REDACTED_TEXT) {
                    my[f] = trimmed;
                    replaced.push(f);
                } else {
                    delete my[f];
                }
            }
            if (origMeta.hideFromMe || draftMeta.hideFromMe) {
                meta.hideFromMe = true;
                my.hideFromMe = true;
            }
            if (replaced.length) meta.sealedReplaced = replaced;
            else if (hasOwn(origMeta, 'sealedReplaced')) meta.sealedReplaced = [];
        } else if (typeof proposed === 'string') {
            const trimmed = proposed.trim();
            if (!edits.has('') || !trimmed || trimmed === SEALED_PLACEHOLDER || trimmed === REDACTED_TEXT) {
                proposed = '';
                if (hasOwn(origMeta, 'sealedReplaced')) meta.sealedReplaced = [];
            } else {
                meta.sealedReplaced = [''];
            }
        } else if (hasOwn(origMeta, 'sealedReplaced')) {
            meta.sealedReplaced = [];
        }
    }
    proposed = stripSealedPlaceholders(proposed);
    if (draft.type === 'thread' && isPlain(proposed) && Array.isArray(proposed.knowers) && proposed.knowers.length === 0) {
        proposed.knowers = ['__none__'];
    }

    return {
        id: draft.id,
        key: draft.key,
        label: draft.label,
        type: draft.type,
        group: draft.group,
        now: cloneClean(draft.now),
        proposed,
        checked: !!draft.checked && !draft.disabled,
        disabled: !!draft.disabled,
        meta,
    };
}

/* ------------------------------------------------------------------ HTML builders */

function makeBuilder(item, idx, ctx) {
    const about = [...new Set([...ctx.baseAbout, ...itemAboutIds(ctx.m, item, ctx.proposalMeta)])];
    const allowSecId = allowedSecretCharId(ctx.m, item, ctx.proposalMeta);
    const dis = !!item.disabled;
    const disAttr = dis ? ' disabled' : '';
    let forcePathDepth = 0;
    const withForcedPath = fn => { forcePathDepth++; try { return fn(); } finally { forcePathDepth--; } };
    const pAttr = segs => `data-pf-path="${esc(encPath(ctx, segs, about, { force: forcePathDepth > 0 }))}"`;
    const isRed = (val, { allowOwnSecret = false } = {}) => !!(
        (item.redacted && item.type !== 'mystery' && typeof val === 'string' && val && val !== SEALED_PLACEHOLDER)
        || hasTextSpoiler(ctx.m, val, { aboutIds: about, includeSecretNames: true, allowSecretCharId: allowOwnSecret ? allowSecId : '' })
    );
    const redLabel = val => safeText(ctx.m, val, { aboutIds: about, includeSecretNames: true });
    // Catalog/picker option labels intentionally omit aboutIds to avoid revealing a hidden mystery's linkedTo by elimination.
    const optLabel = val => safeText(ctx.m, val, { includeSecretNames: true });
    const dkey = slug => `${ctx.dkeyPrefix}-${idx}-${slug}`;
    const deepSummary = v => {
        const msg = Array.isArray(v)
            ? `(nested list, ${v.length} item${v.length === 1 ? '' : 's'})`
            : `(nested object, ${safeKeys(v).length} field${safeKeys(v).length === 1 ? '' : 's'})`;
        return `<small class="phx-dim" data-pf-deep="1">${esc(msg)}</small>`;
    };

    const fld = (labelHtml, controlFn, { cls = '', after = '', extra = '' } = {}) => {
        const id = ctx.uid('c');
        return `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><label for="${esc(id)}">${labelHtml}</label>${extra}</div>${controlFn(id)}${after}</div>`;
    };
    const chk = (segs, checked, labelHtml, { cls = '', extraAttr = '', rerender = false, disabled = false } = {}) => {
        const id = ctx.uid('b');
        const isDis = dis || disabled;
        return `<label class="checkbox_label${cls ? ' ' + cls : ''}" for="${esc(id)}"><input type="checkbox" id="${esc(id)}" ${pAttr(segs)} data-pf-kind="bool"${rerender ? ' data-pf-rr="1"' : ''} data-no-assist="1" ${checked ? 'checked' : ''}${isDis ? ' disabled' : ''}${extraAttr ? ' ' + extraAttr : ''}> ${labelHtml}</label>`;
    };
    const txt = (segs, val, { label = '', ph = '', cls = '', type = 'text', maxLen = 0, extraAttr = '', secretOk = false, aria = '', forceRedacted = false, redactedPh = REDACTED_TEXT } = {}) => {
        const raw = val == null ? '' : safeString(val);
        const hid = forceRedacted || isRed(raw, { allowOwnSecret: secretOk || !!allowSecId });
        const shown = hid ? '' : raw;
        const shownPh = hid ? redactedPh : ph;
        const ml = maxLen > 0 ? ` maxlength="${maxLen}"` : '';
        const make = id => `<input class="text_pole" type="${esc(type)}" id="${esc(id)}" ${pAttr(segs)} data-pf-kind="str" data-no-assist="1"${hid ? ' data-pf-redacted="1"' : ''}${ml} value="${esc(shown)}" placeholder="${esc(shownPh)}"${aria ? ` aria-label="${esc(redLabel(aria))}"` : ''}${disAttr}${extraAttr ? ' ' + extraAttr : ''}>`;
        return label ? fld(label, make, { cls }) : make(ctx.uid('t'));
    };
    const area = (segs, val, { label = '', ph = '', rows = 3, cls = '', maxLen = 0, secretOk = false, aria = '' } = {}) => {
        const raw = val == null ? '' : safeString(val);
        const hid = isRed(raw, { allowOwnSecret: secretOk || !!allowSecId });
        const shown = hid ? '' : raw;
        const shownPh = hid ? REDACTED_TEXT : ph;
        const ml = maxLen > 0 ? ` maxlength="${maxLen}"` : '';
        const make = id => `<textarea class="text_pole" rows="${rows}" id="${esc(id)}" ${pAttr(segs)} data-pf-kind="str" data-no-assist="1"${hid ? ' data-pf-redacted="1"' : ''}${ml} placeholder="${esc(shownPh)}"${aria ? ` aria-label="${esc(redLabel(aria))}"` : ''}${disAttr}>${esc(shown)}</textarea>`;
        return label ? fld(label, make, { cls }) : make(ctx.uid('a'));
    };
    const num = (segs, val, { label = '', min = null, max = null, step = null, integer = false, nullable = false, ph = '', cls = '', w = '', aria = '' } = {}) => {
        const shown = (val === null || val === undefined || val === '') ? '' : String(val);
        const attrs = [
            `data-pf-orig="${esc(shown)}"`,
            min != null ? `min="${esc(min)}" data-pf-min="${esc(min)}"` : '',
            max != null ? `max="${esc(max)}" data-pf-max="${esc(max)}"` : '',
            step != null ? `step="${esc(step)}"` : '',
            nullable ? 'data-pf-nullable="1"' : '',
            w ? `style="width:${esc(w)}"` : '',
            aria ? `aria-label="${esc(redLabel(aria))}"` : '',
        ].filter(Boolean).join(' ');
        const make = id => `<input class="text_pole" type="number" id="${esc(id)}" ${pAttr(segs)} data-pf-kind="${integer ? 'int' : 'num'}" data-no-assist="1" value="${esc(shown)}" placeholder="${esc(ph)}" ${attrs}${disAttr}>`;
        return label ? fld(label, make, { cls }) : make(ctx.uid('n'));
    };
    const rng = (segs, val, { label = '', min = 0, max = 100, step = 1, cls = '' } = {}) => {
        const hasVal = val !== null && val !== undefined && String(val).trim() !== '' && Number.isFinite(Number(val));
        const cur = hasVal ? Number(val) : min;
        const make = id => `<div class="phx-prop-range"><input type="range" id="${esc(id)}" ${pAttr(segs)} data-pf-kind="num" data-pf-orig="${esc(cur)}" data-pf-min="${esc(min)}" data-pf-max="${esc(max)}" min="${esc(min)}" max="${esc(max)}" step="${esc(step)}" value="${esc(cur)}" data-no-assist="1"${disAttr}><span class="phx-prop-rval" data-pf-rval>${esc(cur)}</span></div>`;
        return label ? fld(label, make, { cls }) : make(ctx.uid('r'));
    };
    const col = (segs, val, { label = '', fallback = '#64748b', cls = '', aria = '', allowAlpha = false } = {}) => {
        const raw = val == null ? '' : safeString(val).trim();
        const hid = isRed(raw);
        const fbSafe = safeColor(fallback, '#64748b');
        const hex = hid ? toHex6(fbSafe, '#64748b') : toHex6(raw, fbSafe);
        const safe = hid ? fbSafe : (allowAlpha ? safeDesignColor(raw, fbSafe) : safeColor(raw, fbSafe));
        const shown = hid ? '' : (raw || hex);
        const ph = hid ? REDACTED_TEXT : fbSafe;
        const ariaTxt = redLabel(aria || label || 'Hex colour');
        const pickerAria = label ? '' : ` aria-label="${esc(redLabel(aria || 'Colour'))} picker"`;
        const w = /^(?:rgba?|hsla?)\(/i.test(shown) ? '13em' : (shown.length > 9 ? '9em' : '7em');
        const make = id => `<div class="phx-prop-color"><input type="color" id="${esc(id)}" ${pAttr(segs)} data-pf-kind="color" data-pf-fb="${esc(fbSafe)}" data-no-assist="1" value="${esc(hex)}"${pickerAria}${disAttr}><input class="text_pole" type="text" ${pAttr(segs)} data-pf-kind="colorhex" data-pf-fb="${esc(fbSafe)}" data-pf-alpha="${allowAlpha ? '1' : '0'}"${hid ? ' data-pf-redacted="1"' : ''} data-no-assist="1" value="${esc(shown)}" placeholder="${esc(ph)}" aria-label="${esc(ariaTxt)}" style="width:${w}"${disAttr}><span class="phx-prop-swatch" style="background:${esc(safe)}"></span></div>`;
        return label ? fld(label, make, { cls }) : make(ctx.uid('k'));
    };
    const sel = (segs, val, options, { label = '', cls = '', rerender = false, includeCurrent = true, blank = null, aria = '', hideHiddenChars = false } = {}) => {
        const hideChars = hideHiddenChars === true;
        const list = normOpts(options).slice();
        if (blank !== null) list.unshift({ value: '', label: blank, desc: '' });
        const cur = val == null ? '' : val;
        const filtered = list.filter(o => !(hideChars && typeof o.value === 'string' && isHiddenCharId(ctx.m, o.value)));
        const hasCur = filtered.some(o => String(o.value) === String(cur));
        if (includeCurrent && cur !== '' && !hasCur) {
            const isHid = hideChars && typeof cur === 'string' && isHiddenCharId(ctx.m, cur);
            filtered.push({ value: cur, label: isHid ? HIDDEN_MYSTERY_LABEL : redLabel(cur), desc: '', _extra: true });
        }
        const make = id => `<select class="text_pole" id="${esc(id)}" ${pAttr(segs)} data-pf-kind="opt"${rerender ? ' data-pf-rr="1"' : ''} data-no-assist="1"${aria ? ` aria-label="${esc(redLabel(aria))}"` : ''}${disAttr}>${filtered.map(o => {
            const isHid = hideChars && typeof o.value === 'string' && isHiddenCharId(ctx.m, o.value);
            const tok = tokValue(ctx, o.value, { force: true });
            const lbl = isHid ? HIDDEN_MYSTERY_LABEL : (o._extra ? o.label : optLabel(o.label));
            const ttl = o.desc ? ` title="${esc(optLabel(o.desc))}"` : '';
            const selected = String(o.value) === String(cur) ? ' selected' : '';
            return `<option value="${esc(tok)}"${selected}${ttl}>${esc(lbl)}</option>`;
        }).join('')}</select>`;
        return label ? fld(label, make, { cls }) : make(ctx.uid('s'));
    };
    const chips = (segs, curArr, options, { label = '', cls = '', hideHiddenChars = false, preserveExtra = true, rerender = false } = {}) => {
        const hideChars = hideHiddenChars === true;
        const cur = Array.isArray(curArr) ? curArr : [];
        const curSet = new Set(cur.map(String));
        const list = normOpts(options).filter(o => !(hideChars && typeof o.value === 'string' && isHiddenCharId(ctx.m, o.value)));
        const seen = new Set(list.map(o => String(o.value)));
        const extras = preserveExtra ? cur.filter(v => v != null && v !== '' && !seen.has(String(v))) : [];
        const all = [...list, ...extras.map(v => ({ value: v, label: (hideChars && typeof v === 'string' && isHiddenCharId(ctx.m, v)) ? HIDDEN_MYSTERY_LABEL : redLabel(v), desc: '', _extra: true }))];
        const body = `<div class="phx-chips">${all.map(o => {
            const isHid = hideChars && typeof o.value === 'string' && isHiddenCharId(ctx.m, o.value);
            const tok = tokValue(ctx, o.value, { force: true });
            const lbl = isHid ? HIDDEN_MYSTERY_LABEL : (o._extra ? o.label : optLabel(o.label));
            const id = ctx.uid('m');
            const ttl = o.desc ? ` title="${esc(optLabel(o.desc))}"` : '';
            return `<label class="checkbox_label" for="${esc(id)}"${ttl}><input type="checkbox" id="${esc(id)}" ${pAttr(segs)} data-pf-kind="arrchk"${rerender ? ' data-pf-rr="1"' : ''} data-no-assist="1" value="${esc(tok)}" ${curSet.has(String(o.value)) ? 'checked' : ''}${disAttr}> ${esc(lbl)}</label>`;
        }).join('') || '<small class="phx-dim">(none)</small>'}</div>`;
        return label ? `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><span>${label}</span></div>${body}</div>` : body;
    };
    const btn = (act, segs, text, { i = null, tpl = '', title = '', cls = '' } = {}) =>
        `<button type="button" class="menu_button phx-mini${cls ? ' ' + cls : ''}" data-pf-act="${esc(act)}" ${pAttr(segs)}${i !== null ? ` data-pf-i="${i}"` : ''}${tpl ? ` data-pf-tpl="${esc(tpl)}"` : ''}${title ? ` title="${esc(title)}" aria-label="${esc(title)}"` : ''}${disAttr}>${text}</button>`;

    const strList = (segs, arr, { label = '', ph = 'Entry', addLabel = '＋ Add', secretOk = false, cls = '', depth = 0 } = {}) => {
        const list = splitStrList(arr);
        const rows = list.map((v, i) => {
            if (isPlain(v)) {
                if (depth < MAX_NEST_DEPTH) {
                    return `<div class="phx-prop-subcard"><div class="phx-row"><small class="phx-dim" style="flex:1">#${i + 1}</small>${btn('del', segs, '✕', { i, title: 'Remove row' })}</div>${recordBody([...segs, i], v, null, depth + 1)}</div>`;
                }
                return `<div class="phx-prop-lrow">${deepSummary(v)}${btn('del', segs, '✕', { i, title: 'Remove row' })}</div>`;
            }
            if (Array.isArray(v)) {
                if (depth < MAX_NEST_DEPTH) {
                    return `<div class="phx-prop-subcard"><div class="phx-row"><small class="phx-dim" style="flex:1">#${i + 1}</small>${btn('del', segs, '✕', { i, title: 'Remove row' })}</div>${strList([...segs, i], v, { ph, depth: depth + 1 })}</div>`;
                }
                return `<div class="phx-prop-lrow">${deepSummary(v)}${btn('del', segs, '✕', { i, title: 'Remove row' })}</div>`;
            }
            return `<div class="phx-prop-lrow">${txt([...segs, i], v, { ph, secretOk, aria: `${ph} ${i + 1}` })}${btn('del', segs, '✕', { i, title: 'Remove row' })}</div>`;
        }).join('');
        const inner = `<div class="phx-prop-list">${rows || '<small class="phx-dim">(empty)</small>'}${!dis ? `<div class="phx-row">${btn('add', segs, esc(addLabel), { tpl: 'str' })}</div>` : ''}</div>`;
        return label ? `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><span>${label}</span></div>${inner}</div>` : inner;
    };
    const fixedStrList = (segs, arr, { labels = [], maxLen = 0 } = {}) => {
        const list = Array.isArray(arr) ? arr : (typeof arr === 'string' ? arr.split(',').map(x => x.trim()) : []);
        const rows = labels.map((lbl, i) => {
            const v = i < list.length && list[i] != null ? list[i] : '';
            const clr = !dis ? btn('clear', segs, '✕', { i, title: `Clear ${lbl}` }) : '';
            return fld(esc(lbl), id => {
                const raw = safeString(v);
                const hid = isRed(raw, { allowOwnSecret: !!allowSecId });
                const shown = hid ? '' : raw;
                const shownPh = hid ? REDACTED_TEXT : lbl;
                const ml = maxLen > 0 ? ` maxlength="${maxLen}"` : '';
                return `<div class="phx-prop-lrow"><input class="text_pole" type="text" id="${esc(id)}" ${pAttr([...segs, i])} data-pf-kind="str" data-no-assist="1"${hid ? ' data-pf-redacted="1"' : ''}${ml} value="${esc(shown)}" placeholder="${esc(shownPh)}"${disAttr}>${clr}</div>`;
            });
        }).join('');
        return `<div class="phx-prop-list phx-theme-calgrid is-${labels.length}" data-pf-fixed-list="${labels.length}">${rows}</div>`;
    };

    const kvEditor = (segs, obj, { label = '', valueType = 'text', options = [], allowAdd = true, depth = 0, cls = '', charKeys = false } = {}) => {
        const map = isPlain(obj) ? obj : {};
        const keys = safeKeys(map);
        const opts = normOpts(options);
        const rows = keys.map((k, i) => {
            const v = map[k];
            const kIsHidChar = charKeys && isHiddenCharId(ctx.m, k);
            const kHid = kIsHidChar || isRed(k);
            const kPh = kIsHidChar ? HIDDEN_MYSTERY_LABEL : (kHid ? REDACTED_TEXT : 'key');
            const kId = ctx.uid('kk');
            const keyInput = `<input class="text_pole phx-prop-kvk" type="text" id="${esc(kId)}" ${pAttr(segs)} data-pf-kind="kvkey" data-pf-kvi="${i}" data-no-assist="1"${kHid ? ' data-pf-redacted="1"' : ''} value="${esc(kHid ? '' : k)}" placeholder="${esc(kPh)}" aria-label="Key ${i + 1}"${disAttr}>`;
            const valHtml = withForcedPath(() => {
                if (isPlain(v)) {
                    return depth < MAX_NEST_DEPTH
                        ? `<div class="phx-prop-kvsub">${recordBody([...segs, k], v, null, depth + 1)}</div>`
                        : deepSummary(v);
                }
                if (Array.isArray(v)) {
                    return depth < MAX_NEST_DEPTH
                        ? `<div class="phx-prop-kvsub">${strList([...segs, k], v, { depth: depth + 1 })}</div>`
                        : deepSummary(v);
                }
                if (valueType === 'boolean' || typeof v === 'boolean') return chk([...segs, k], !!v, 'Yes');
                if (opts.length) return sel([...segs, k], v, opts, { aria: `Value for row ${i + 1}` });
                if (valueType === 'rel') return sel([...segs, k], v, REL_TYPES, { blank: '(none)', aria: `Relationship ${i + 1}` });
                if (typeof v === 'number') return num([...segs, k], v, { aria: `Value ${i + 1}` });
                return txt([...segs, k], v, { ph: 'value', aria: `Value ${i + 1}` });
            });
            return `<div class="phx-prop-kvrow">${keyInput}${valHtml}${btn('kvdel', segs, '✕', { i, title: 'Remove entry' })}</div>`;
        }).join('');
        const addRow = (!dis && allowAdd)
            ? `<div class="phx-row phx-prop-kvadd"><input class="text_pole" type="text" data-pf-newkey data-no-assist="1" placeholder="New key" aria-label="New key">${btn('kvadd', segs, '＋ Add entry', { tpl: valueType === 'boolean' ? 'bool' : (opts.length ? 'opt0' : 'str') })}</div>`
            : '';
        const inner = `<div class="phx-prop-kv">${rows || '<small class="phx-dim">(empty)</small>'}${addRow}</div>`;
        return label ? `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><span>${label}</span></div>${inner}</div>` : inner;
    };

    const recordBody = (segs, obj, schema = null, depth = 0) => {
        const map = isPlain(obj) ? obj : {};
        if (Array.isArray(schema) && schema.length) {
            const parts = schema.filter(f => isPlain(f) && isSafeKey(f.key)).map(f => {
                const v = hasOwn(map, f.key) ? map[f.key] : undefined;
                const rawLbl = f.label || f.key;
                const lbl = esc(redLabel(rawLbl));
                const ps = [...segs, f.key];
                if (f.type === 'boolean') return chk(ps, !!v, lbl);
                if (f.type === 'number') return num(ps, v, { label: lbl, min: f.min, max: f.max, step: f.step, nullable: v === null || !!f.nullable });
                if (f.type === 'range') return rng(ps, v, { label: lbl, min: f.min ?? 0, max: f.max ?? 100, step: f.step ?? 1 });
                if (f.type === 'select') return sel(ps, v, f.options || [], { label: lbl, hideHiddenChars: f.isChar === true });
                if (f.type === 'multiselect') return chips(ps, v, f.options || [], { label: lbl, hideHiddenChars: f.isChar === true });
                if (f.type === 'color') return col(ps, v, { label: lbl, aria: rawLbl, allowAlpha: true });
                if (f.type === 'textarea') return area(ps, v, { label: lbl, cls: 'phx-span2' });
                if (f.type === 'list' || f.type === 'tags') return strList(ps, v, { label: lbl, cls: 'phx-span2', depth: depth + 1 });
                if (isPlain(v)) {
                    return depth < MAX_NEST_DEPTH
                        ? `<div class="phx-span2">${kvEditor(ps, v, { label: lbl, depth: depth + 1 })}</div>`
                        : `<div class="phx-fld phx-span2"><div class="phx-fld-head"><span>${lbl}</span></div>${deepSummary(v)}</div>`;
                }
                if (Array.isArray(v)) {
                    return depth < MAX_NEST_DEPTH
                        ? strList(ps, v, { label: lbl, cls: 'phx-span2', depth: depth + 1 })
                        : `<div class="phx-fld phx-span2"><div class="phx-fld-head"><span>${lbl}</span></div>${deepSummary(v)}</div>`;
                }
                return txt(ps, v, { label: lbl });
            });
            return `<div class="phx-grid2">${parts.join('')}</div>`;
        }
        return kvEditor(segs, map, { depth });
    };

    const trigField = (segs, t, i) => {
        const ps = f => [...segs, i, f];
        const conds = Object.entries(condCatalog(ctx.m && ctx.m.weather && ctx.m.weather.customConditions)).map(([k, v]) => [k, `${v.icon} ${v.label}`]);
        const p0 = [['', '(pick)'], ...ctx.people];
        switch (t.type) {
            case 'every': return `every ${num(ps('n'), t.n ?? 5, { min: 1, integer: true, w: '72px', aria: 'Every N messages' })} messages`;
            case 'weekday': return chips(ps('days'), t.days, DAYS);
            case 'date': return txt(ps('when'), t.when, { ph: '02-14 · Feb 14 · Day 3', aria: 'Date' });
            case 'storyDay': return `${sel(ps('op'), t.op || 'gte', [['gte', 'from day'], ['eq', 'on day'], ['lte', 'up to day']], { aria: 'Day comparison' })} ${num(ps('n'), t.n ?? 1, { min: 1, integer: true, w: '72px', aria: 'Story day' })}`;
            case 'time': return `${txt(ps('from'), t.from, { type: 'time', aria: 'From time' })} to ${txt(ps('to'), t.to, { type: 'time', aria: 'To time' })}`;
            case 'weather': return chips(ps('conds'), t.conds, conds);
            case 'weatherChange': return `from ${sel(ps('from'), t.from || '', [['', 'anything'], ...conds], { aria: 'From weather' })} to ${sel(ps('to'), t.to || '', [['', 'anything else'], ...conds], { aria: 'To weather' })}`;
            case 'season': return sel(ps('season'), t.season || 'spring', SEASONS, { aria: 'Season' });
            case 'temp': {
                const hasDeg = t.deg !== undefined && t.deg !== null && t.deg !== '';
                const unit = hasDeg ? (t.unit || 'C') : (t.f != null && t.f !== '' ? 'F' : (t.unit || 'C'));
                return `${sel(ps('op'), t.op || 'above', [['above', 'above'], ['below', 'below']], { aria: 'Temp comparison' })} ${num(ps('deg'), hasDeg ? t.deg : (t.f ?? 20), { w: '72px', aria: 'Degrees' })} ${sel(ps('unit'), unit, [['C', '°C'], ['F', '°F']], { aria: 'Unit' })}`;
            }
            case 'location': return txt(ps('words'), t.words, { ph: 'the station, downtown', aria: 'Location words' });
            case 'present': return `${sel(ps('mode'), t.mode || 'any', [['any', 'any of'], ['all', 'all of']], { aria: 'Present mode' })} ${chips(ps('ids'), t.ids, ctx.people, { hideHiddenChars: true })}`;
            case 'absent': return chips(ps('ids'), t.ids, ctx.people, { hideHiddenChars: true });
            case 'keywords': return `${txt(ps('words'), t.words, { ph: 'storm, /power ?cut/', aria: 'Keywords' })} ${sel(ps('mode'), t.mode || 'any', [['any', 'any'], ['all', 'all']], { aria: 'Keyword mode' })}`;
            case 'rel': {
                const isType = t.field === 'type';
                const ops = isType ? [['is', 'is'], ['changes', 'changes']] : [['above', 'goes above'], ['below', 'drops below'], ['crosses', 'crosses'], ['changes', 'changes at all']];
                return `${sel(ps('a'), t.a || '', p0, { hideHiddenChars: true, aria: 'From character' })} → ${sel(ps('b'), t.b || '', p0, { hideHiddenChars: true, aria: 'To character' })} ${sel(ps('field'), t.field || 'trust', REL_FIELDS, { rerender: true, aria: 'Field' })} ${sel(ps('op'), t.op || (isType ? 'is' : 'above'), ops, { rerender: true, aria: 'Operator' })} ${t.op === 'changes' ? '' : (isType ? txt(ps('value'), t.value, { ph: 'rivals', aria: 'Relationship type' }) : num(ps('value'), t.value ?? 50, { w: '72px', aria: 'Threshold' }))}`;
            }
            case 'knows': return `${sel(ps('a'), t.a || '', p0, { hideHiddenChars: true, aria: 'Knower' })} learns about ${sel(ps('b'), t.b || '', [['', 'anyone'], ...ctx.people], { hideHiddenChars: true, aria: 'Subject' })} ${txt(ps('words'), t.words, { ph: 'words (optional)', aria: 'Words' })}`;
            case 'network': return `${sel(ps('a'), t.a || '', p0, { hideHiddenChars: true, aria: 'Character' })} ${sel(ps('change'), t.change || 'member', [['joins', 'joins'], ['leaves', 'leaves'], ['member', 'is a member of']], { aria: 'Change' })} ${sel(ps('net'), t.net || '', [['', '(network)'], ...ctx.networks], { aria: 'Network' })}`;
            case 'fired': return sel(ps('id'), t.id || '', [['', '(pick an automation)'], ...ctx.automations], { aria: 'Automation' });
            case 'flag': return `${txt(ps('flag'), t.flag, { ph: 'flag name', aria: 'Flag name' })} ${chk(ps('not'), !!t.not, 'is NOT set')}`;
            case 'quest': return `${sel(ps('quest'), t.quest || '', [['', '(arc)'], ...ctx.quests], { aria: 'Arc' })} stage ${num(ps('stage'), t.stage ?? 1, { min: 1, integer: true, w: '64px', aria: 'Stage' })}`;
            case 'phone': {
                const what = t.what || 'text';
                const parts = [
                    sel(ps('who'), t.who || '', [['', 'anyone'], ...ctx.people], { hideHiddenChars: true, aria: 'Who' }),
                    sel(ps('what'), what, ALL_PHONE_ACTS, { rerender: true, aria: 'Action' }),
                ];
                if (what === 'text' || what === 'call') parts.push(sel(ps('to'), t.to || '', [['', 'anyone'], ...ctx.people], { hideHiddenChars: true, aria: 'Recipient' }));
                if (what === 'app' || what === 'post') parts.push(sel(ps('app'), t.app || '', [['', 'any app'], ...ctx.apps], { aria: 'App' }));
                if (what === 'dial') {
                    parts.push(txt(ps('number'), t.number || '', { ph: 'number (e.g. 555-0199)', maxLen: PHONE_NUMBER_MAX, aria: 'Phone number', extraAttr: 'autocomplete="off"', forceRedacted: isHiddenHotlineRef(ctx.m, t.number, { isNumber: true }) }));
                    parts.push(txt(ps('hotlineId'), t.hotlineId || '', { ph: 'hotline ID (optional)', maxLen: PHONE_HOTLINE_ID_MAX, aria: 'Hotline ID', extraAttr: 'autocomplete="off"', forceRedacted: isHiddenHotlineRef(ctx.m, t.hotlineId) }));
                    if (t.to) {
                        const toHidChar = isHiddenCharId(ctx.m, t.to) || isHiddenPhoneChar(ctx.m, t.to);
                        parts.push(txt(ps('to'), t.to, { ph: 'legacy recipient (optional)', maxLen: PHONE_TARGET_MAX, aria: 'Legacy dial recipient', extraAttr: 'autocomplete="off"', forceRedacted: toHidChar || isHiddenHotlineRef(ctx.m, t.to), redactedPh: toHidChar ? HIDDEN_MYSTERY_LABEL : REDACTED_TEXT }));
                    }
                }
                if (what === 'snoop' && t.to) {
                    const toHidChar = isHiddenCharId(ctx.m, t.to) || isHiddenPhoneChar(ctx.m, t.to);
                    parts.push(txt(ps('to'), t.to, { ph: 'target recipient (optional)', maxLen: PHONE_TARGET_MAX, aria: 'Snoop target recipient', extraAttr: 'autocomplete="off"', forceRedacted: toHidChar, redactedPh: toHidChar ? HIDDEN_MYSTERY_LABEL : REDACTED_TEXT }));
                }
                if (what === 'job') parts.push(sel(ps('status'), t.status || '', JOB_STATUS_OPTIONS, { aria: 'Job status', includeCurrent: false }));
                if (what === 'photo') parts.push(sel(ps('op'), t.op || '', PHOTO_OP_OPTIONS, { aria: 'Photo action', includeCurrent: false }));
                if (ALL_PHONE_TARGET_ACTS.has(what)) {
                    const tgtHidChar = isHiddenCharId(ctx.m, t.target) || isHiddenPhoneChar(ctx.m, t.target);
                    parts.push(txt(ps('target'), t.target || '', { ph: phoneTargetPlaceholder(what), maxLen: PHONE_TARGET_MAX, aria: 'Target ID', extraAttr: 'autocomplete="off"', forceRedacted: tgtHidChar || isHiddenHotlineRef(ctx.m, t.target) || isHiddenPhoneItemRef(ctx.m, t.target), redactedPh: tgtHidChar ? HIDDEN_MYSTERY_LABEL : REDACTED_TEXT }));
                }
                return parts.join(' ');
            }
            default: return recordBody([...segs, i], t, null, 2);
        }
    };

    const triggersEditor = (segs, list, { label = '', matchSegs = null, matchVal = 'all' } = {}) => {
        const arr = Array.isArray(list) ? list : [];
        const rows = arr.map((raw, i) => {
            const t = isPlain(raw) ? raw : { type: 'keywords', words: String(raw || '') };
            const tLbl = (TRIGGER_TYPES.find(x => x[0] === t.type) || ['', t.type || 'trigger'])[1];
            let sum = '';
            try {
                const dispT = maskPhoneTriggerForDisplay(ctx.m, t, {
                    isHiddenChar: id => isHiddenCharId(ctx.m, id),
                    hiddenCharLabel: HIDDEN_MYSTERY_LABEL,
                    redactedText: REDACTED_TEXT,
                });
                sum = triggerText(dispT, id => {
                    if (isHiddenCharId(ctx.m, id) || isHiddenPhoneChar(ctx.m, id)) return HIDDEN_MYSTERY_LABEL;
                    return (isSafeKey(String(id || '')) && ctx.names[id]) || redLabel(id);
                });
            } catch (_e) { sum = tLbl; }
            return `<div class="phx-trow"><span class="phx-tlab">${esc(redLabel(tLbl))}</span><span class="phx-tf">${trigField(segs, t, i)}</span>${btn('del', segs, '✕', { i, title: 'Remove trigger' })}<small class="phx-dim phx-tsum">${esc(redLabel(sum))}</small></div>`;
        }).join('');
        const addId = ctx.uid('ta');
        const addSel = !dis
            ? `<select class="text_pole" id="${esc(addId)}" ${pAttr(segs)} data-pf-kind="trigadd" data-no-assist="1" aria-label="Add a trigger"><option value="">＋ Add a trigger…</option>${TRIGGER_TYPES.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>`
            : '';
        const matchRow = (matchSegs && arr.length > 1)
            ? sel(matchSegs, matchVal || 'all', [['all', 'ALL conditions hold'], ['any', 'ANY condition holds']], { label: 'Match mode' })
            : '';
        const inner = `<div class="phx-trig">${matchRow}${rows || '<small class="phx-dim">No triggers.</small>'}${addSel}</div>`;
        return label ? `<div class="phx-fld"><div class="phx-fld-head"><span>${label}</span></div>${inner}</div>` : inner;
    };

    const networksEditor = (segs, val, { label = '' } = {}) => {
        if (isPlain(val)) {
            const keys = safeKeys(val);
            const rows = keys.map((k, i) => {
                const role = isPlain(val[k]) ? (val[k].role || '') : String(val[k] || '');
                const kHid = isRed(k);
                const roleHtml = withForcedPath(() => txt(isPlain(val[k]) ? [...segs, k, 'role'] : [...segs, k], role, { ph: 'role', aria: `Role ${i + 1}` }));
                return `<div class="phx-prop-kvrow"><input class="text_pole phx-prop-kvk" type="text" ${pAttr(segs)} data-pf-kind="kvkey" data-pf-kvi="${i}" data-no-assist="1"${kHid ? ' data-pf-redacted="1"' : ''} value="${esc(kHid ? '' : k)}" placeholder="${esc(kHid ? REDACTED_TEXT : 'network id')}" aria-label="Network ${i + 1}"${disAttr}>${roleHtml}${btn('kvdel', segs, '✕', { i, title: 'Remove network' })}</div>`;
            }).join('');
            const add = !dis ? `<div class="phx-row phx-prop-kvadd"><input class="text_pole" type="text" data-pf-newkey data-no-assist="1" placeholder="Network id" aria-label="New network id">${btn('kvadd', segs, '＋ Add network', { tpl: 'netmap' })}</div>` : '';
            const inner = `<div class="phx-prop-kv">${rows || '<small class="phx-dim">(none)</small>'}${add}</div>`;
            return label ? `<div class="phx-fld"><div class="phx-fld-head"><span>${label}</span></div>${inner}</div>` : inner;
        }
        const arr = Array.isArray(val) ? val : [];
        const rows = arr.map((n, i) => {
            const o = isPlain(n) ? n : { name: String(n || ''), id: '', type: 'other', role: '' };
            return `<div class="phx-prop-subcard"><div class="phx-grid2">
              ${txt([...segs, i, 'name'], o.name || o.id, { label: 'Network name', ph: 'e.g. Harbor Guild' })}
              ${txt([...segs, i, 'id'], o.id, { label: 'ID <small>(optional)</small>', ph: 'slug' })}
              ${sel([...segs, i, 'type'], o.type || 'other', NETWORK_TYPES, { label: 'Type' })}
              ${txt([...segs, i, 'role'], o.role, { label: 'Role', ph: 'member, captain' })}
            </div><div class="phx-row">${btn('del', segs, '✕ Remove', { i, title: 'Remove network' })}</div></div>`;
        }).join('');
        const inner = `<div class="phx-prop-list">${rows || '<small class="phx-dim">(none)</small>'}${!dis ? `<div class="phx-row">${btn('add', segs, '＋ Add network', { tpl: 'net' })}</div>` : ''}</div>`;
        return label ? `<div class="phx-fld"><div class="phx-fld-head"><span>${label}</span></div>${inner}</div>` : inner;
    };

    const entityEditor = (segs, val) => {
        const o = isPlain(val) ? val : {};
        return `<div class="phx-grid2">
          ${sel([...segs, 'type'], o.type || 'other', ENTITY_TYPES, { label: 'Entity type' })}
          ${txt([...segs, 'reach'], o.reach, { label: 'Reach', ph: 'local, citywide, global' })}
          ${txt([...segs, 'style'], o.style, { label: 'Voice / style', ph: 'formal, breezy, tabloid' })}
          ${txt([...segs, 'topics'], o.topics, { label: 'Topics', ph: 'transit, weather, deals' })}
        </div>`;
    };

    const activityEditor = (segs, val) => {
        const o = isPlain(val) ? val : {};
        return `<div class="phx-grid2">
          ${rng([...segs, 'groups'], o.groups ?? 50, { label: 'Group chats (0–100)', min: 0, max: 100 })}
          ${rng([...segs, 'social'], o.social ?? 50, { label: 'Social posts (0–100)', min: 0, max: 100 })}
          ${rng([...segs, 'reacts'], o.reacts ?? 50, { label: 'Reactions (0–100)', min: 0, max: 100 })}
        </div>`;
    };

    const outreachEditor = (segs, val, slug = 'out', { disableEnabled = false } = {}) => {
        const o = isPlain(val) ? val : {};
        return `<div class="phx-prop-stack">
          <div class="phx-row">
            ${chk([...segs, 'enabled'], disableEnabled ? false : !!o.enabled, disableEnabled ? 'Enabled (new NPC outreach always starts OFF)' : 'Enabled', { disabled: disableEnabled })}
            ${chk([...segs, 'images'], toBool(o.images), 'Allow images')}
          </div>
          <div class="phx-grid2">
            ${sel([...segs, 'schedule'], o.schedule || 'chance', [['chance', 'Chance per turn'], ['every', 'Every N turns']], { label: 'Schedule' })}
            ${num([...segs, 'chance'], o.chance ?? 20, { label: 'Chance %', min: 0, max: 100, integer: true })}
            ${num([...segs, 'every'], o.every ?? 6, { label: 'Every N turns', min: 1, max: 200, integer: true })}
            ${num([...segs, 'cooldownTurns'], o.cooldownTurns ?? 4, { label: 'Cooldown (turns)', min: 0, max: 100, integer: true })}
            ${num([...segs, 'perDay'], o.perDay ?? 2, { label: 'Max per story day', min: 0, max: 20, integer: true })}
            ${num([...segs, 'tokens'], o.tokens ?? 0, { label: 'Max tokens (0 = default)', min: 0, max: 6000, step: 50, integer: true })}
            ${txt([...segs, 'quietFrom'], o.quietFrom, { label: 'Quiet from', type: 'time' })}
            ${txt([...segs, 'quietTo'], o.quietTo, { label: 'Quiet to', type: 'time' })}
            ${sel([...segs, 'target'], o.target || 'networks', TARGET_MODES, { label: 'Target' })}
            ${sel([...segs, 'mode'], o.mode || '', OUTREACH_MODES, { label: 'Delivery mode' })}
            ${txt([...segs, 'app'], o.app, { label: 'App <small>(optional)</small>', ph: 'app id', cls: 'phx-span2' })}
          </div>
          ${chips([...segs, 'channels'], o.channels, CHANNELS, { label: 'Channels' })}
          ${area([...segs, 'prompt'], o.prompt, { label: 'Prompt / voice note', rows: 2 })}
          <details data-dkey="${esc(dkey(slug + '-cond'))}"><summary><small>Conditions &amp; picked targets</small></summary>
            <div class="phx-grid2">
              ${txt([...segs, 'requireKeywords'], o.requireKeywords, { label: 'Require keywords' })}
              ${txt([...segs, 'requireFlag'], o.requireFlag, { label: 'Require flag' })}
              ${txt([...segs, 'requireQuest'], o.requireQuest, { label: 'Require arc' })}
              ${txt([...segs, 'requireEvent'], o.requireEvent, { label: 'Require event' })}
            </div>
            ${chips([...segs, 'nets'], o.nets, ctx.networks, { label: 'Networks' })}
            ${chips([...segs, 'picked'], o.picked, ctx.people, { label: 'Picked people', hideHiddenChars: true })}
          </details>
        </div>`;
    };

    const stageEditor = (segs, val, slug = 'stg') => {
        const o = isPlain(val) ? val : {};
        return `<div class="phx-prop-stack">
          <div class="phx-grid2">
            ${txt([...segs, 'name'], o.name, { label: 'Stage name', ph: 'e.g. First rumor' })}
            ${sel([...segs, 'obviousness'], o.obviousness || 'faint', OBVIOUSNESS, { label: 'Obviousness' })}
            ${num([...segs, 'every'], o.every ?? 8, { label: 'Every N turns', min: 1, max: 200, integer: true })}
            ${sel([...segs, 'advanceMode'], o.advanceMode || 'ask', ADVANCE_MODES, { label: 'Advance mode' })}
            ${sel([...segs, 'kind'], o.kind || 'both', BEAT_KINDS, { label: 'Kind' })}
            ${sel([...segs, 'phase'], o.phase || '', STAGE_PHASES, { label: 'Phase' })}
          </div>
          ${area([...segs, 'brief'], o.brief, { label: 'Non-spoiler stage brief', rows: 2 })}
          ${txt([...segs, 'advance'], o.advance, { label: 'Advance cue', ph: 'When does this stage move on?' })}
          <details data-dkey="${esc(dkey(slug + '-trig'))}"><summary><small>Stage triggers (${Array.isArray(o.triggers) ? o.triggers.length : 0})</small></summary>${triggersEditor([...segs, 'triggers'], o.triggers)}</details>
        </div>`;
    };

    const iconPreview = (icon, color, fallback = '📱') => {
        const ic = sliceGraphemes(String(icon || '').trim(), 1) || fallback;
        const bg = safeColor(color, '#64748b');
        const ink = contrastInk(bg);
        return `<span class="phx-app-ic phx-prop-skin-ic" data-pf-icon-prev style="background:${esc(bg)};color:${esc(ink)}">${esc(ic)}</span>`;
    };

    const sealedField = (segs, fieldKey, label, rawVal, { multiline = false, isChar = false } = {}) => {
        const edits = item._sealedEdits instanceof Set ? item._sealedEdits : new Set();
        const edited = edits.has(fieldKey);
        const shown = edited && typeof rawVal === 'string' && rawVal !== SEALED_PLACEHOLDER ? rawVal : '';
        const badge = `<span class="phx-badge phx-prop-sealed" data-pf-sealed-badge>${esc(SEALED_PLACEHOLDER)}</span>`;
        if (isChar) {
            const opts = [['', 'Keep sealed'], ...ctx.people];
            const make = id => `<select class="text_pole" id="${esc(id)}" ${pAttr(segs)} data-pf-kind="sealedopt" data-pf-sfield="${esc(fieldKey)}" data-no-assist="1"${disAttr}>${opts.map(([v, l]) => `<option value="${esc(tokValue(ctx, v, { force: true }))}" ${(edited ? String(shown) === String(v) : v === '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
            return fld(label, make, { extra: badge });
        }
        const make = id => multiline
            ? `<textarea class="text_pole" rows="2" id="${esc(id)}" ${pAttr(segs)} data-pf-kind="sealed" data-pf-sfield="${esc(fieldKey)}" data-no-assist="1" placeholder="Leave blank to keep sealed"${disAttr}>${esc(shown)}</textarea>`
            : `<input class="text_pole" type="text" id="${esc(id)}" ${pAttr(segs)} data-pf-kind="sealed" data-pf-sfield="${esc(fieldKey)}" data-no-assist="1" value="${esc(shown)}" placeholder="Leave blank to keep sealed"${disAttr}>`;
        return fld(label, make, { extra: badge, cls: multiline ? 'phx-span2' : '' });
    };

    return {
        about, dis, disAttr, pAttr, dkey, redLabel,
        fld, chk, txt, area, num, rng, col, sel, chips, btn,
        strList, fixedStrList, kvEditor, recordBody, triggersEditor, networksEditor,
        entityEditor, activityEditor, outreachEditor, stageEditor, iconPreview, sealedField,
    };
}

const FIELD_RENDERERS = Object.assign(Object.create(null), {
    text: (it, b) => {
        if (isItemSealed(it)) return b.sealedField([], '', 'Proposed value', it.proposed);
        if (isPlain(it.meta) && it.meta.themeProvider && typeof it.meta.themePath === 'string'
            && it.meta.themePath.startsWith('palette.')
            && safeDesignColor(String(it.proposed || '').trim(), '')) {
            return b.col([], it.proposed, { allowAlpha: true, aria: it.label || 'Colour' });
        }
        return b.txt([], it.proposed, { ph: 'Enter text', aria: it.label || 'Value' });
    },
    textarea: (it, b) => isItemSealed(it)
        ? b.sealedField([], '', 'Proposed text', it.proposed, { multiline: true })
        : b.area([], it.proposed, { rows: 3, ph: 'Enter text', aria: it.label || 'Value' }),
    number: (it, b) => b.num([], it.proposed, {
        min: it.min, max: it.max, step: it.step,
        nullable: !!it._nullable || it.proposed === null || !!(it.meta && it.meta.nullable),
        ph: (it._nullable || it.proposed === null) ? '(none / unlimited)' : '',
        aria: it.label || 'Number',
    }),
    range: (it, b) => b.rng([], it.proposed, { min: it.min ?? 0, max: it.max ?? 100, step: it.step ?? 1 }),
    boolean: (it, b) => b.chk([], !!it.proposed, it.proposed ? 'On (enabled)' : 'Off (disabled)', { rerender: true }),
    select: (it, b) => b.sel([], it.proposed, it.options, { aria: it.label || 'Choice', hideHiddenChars: isCharPickerItem(it) }),
    multiselect: (it, b) => {
        const opts = normOpts(it.options);
        if (!opts.length) return b.strList([], it.proposed, { ph: 'Item', addLabel: '＋ Add item' });
        return b.chips([], it.proposed, opts, { hideHiddenChars: isCharPickerItem(it) });
    },
    color: (it, b) => b.col([], it.proposed, { allowAlpha: true, aria: it.label || 'Colour' }),
    tags: (it, b) => b.strList([], it.proposed, { ph: 'Tag', addLabel: '＋ Add tag' }),
    list: (it, b) => {
        const spec = fixedThemeSlots(it);
        if (spec) return b.fixedStrList([], it.proposed, spec);
        return b.strList([], it.proposed, { ph: 'Item', addLabel: '＋ Add item' });
    },
    bubbles: (it, b) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const ownBg = safeColor(o.own, '#2563eb');
        const thrBg = safeColor(o.theirs, '#334155');
        return `<div class="phx-prop-stack">
          <div class="phx-grid2">
            ${b.col(['own'], o.own, { label: 'Own sent bubbles', fallback: '#2563eb' })}
            ${b.col(['theirs'], o.theirs, { label: 'Incoming bubbles', fallback: '#334155' })}
          </div>
          <div class="phx-row phx-prop-bubprev"><span class="phx-badge" style="background:${esc(thrBg)};color:${esc(contrastInk(thrBg))}">Them: hey</span><span class="phx-badge" style="background:${esc(ownBg)};color:${esc(contrastInk(ownBg))}">Me: on my way</span></div>
          ${o.why !== undefined ? b.txt(['why'], o.why, { label: 'Note <small>(optional)</small>' }) : ''}
        </div>`;
    },
    aliases: (it, b) => b.strList([], it.proposed, { ph: 'Alias or nickname', addLabel: '＋ Add alias' }),
    networks: (it, b) => b.networksEditor([], it.proposed),
    activity: (it, b) => b.activityEditor([], it.proposed),
    outreach: (it, b) => b.outreachEditor([], it.proposed),
    beliefs: (it, b, ctx) => {
        const arr = Array.isArray(it.proposed) ? it.proposed : [];
        const rows = arr.map((x, i) => {
            const o = isPlain(x) ? x : { text: String(x || ''), about: '', wrong: false };
            return `<div class="phx-prop-subcard">
              ${b.area([i, 'text'], o.text, { label: `Belief #${i + 1}`, rows: 2 })}
              <div class="phx-row">
                ${b.sel([i, 'about'], o.about || '', [['', '(general)'], ...ctx.people], { label: 'About', hideHiddenChars: true })}
                ${b.chk([i, 'wrong'], !!o.wrong, 'Mistaken / false belief')}
                ${b.btn('del', [], '✕', { i, title: 'Remove belief' })}
              </div>
            </div>`;
        }).join('');
        return `<div class="phx-prop-list">${rows || '<small class="phx-dim">(no beliefs)</small>'}${!b.dis ? `<div class="phx-row">${b.btn('add', [], '＋ Add belief', { tpl: 'belief' })}</div>` : ''}</div>`;
    },
    work: (it, b) => {
        if (isPlain(it.proposed)) {
            const o = it.proposed;
            return `<div class="phx-grid2">
              ${b.txt(['portal'], o.portal, { label: 'Portal' })}
              ${b.txt(['name'], o.name, { label: 'Name' })}
              ${b.txt(['company'], o.company, { label: 'Company / org' })}
              ${b.txt(['title'], o.title, { label: 'Title' })}
            </div>`;
        }
        return b.txt([], it.proposed, { ph: 'e.g. Harbor Dispatch / precinct portal', aria: 'Work portal' });
    },
    entity: (it, b) => b.entityEditor([], it.proposed),
    secret: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        return `<div class="phx-prop-stack">
          ${b.strList(['names'], o.names, { label: 'Secret real name(s)', ph: 'Name', addLabel: '＋ Add name', secretOk: true })}
          ${b.chips(['knownBy'], o.knownBy, ctx.people, { label: 'Known by', hideHiddenChars: true })}
          <div class="phx-row">
            ${b.chk(['knowersMayUse'], !!o.knowersMayUse, 'Knowers may use it privately')}
            ${b.chk(['revealed'], !!o.revealed, 'Already revealed')}
          </div>
        </div>`;
    },
    memories: (it, b) => {
        if (Array.isArray(it.proposed)) {
            return b.strList([], it.proposed, { label: 'Memories', ph: 'Memory', addLabel: '＋ Add memory' });
        }
        const o = isPlain(it.proposed) ? it.proposed : {};
        return `<div class="phx-grid2">
          <div class="phx-row">${b.chk(['on'], !!o.on, 'Enable character memories')}</div>
          ${b.num(['tokens'], o.tokens ?? 400, { label: 'Memory token budget', min: 100, max: 3000, step: 50, integer: true })}
        </div>`;
    },
    feeling: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const p0 = [['', '(pick)'], ...ctx.people];
        return `<div class="phx-grid2">
          ${b.sel(['a'], o.a || '', p0, { label: 'From', hideHiddenChars: true })}
          ${b.sel(['b'], o.b || '', p0, { label: 'Toward', hideHiddenChars: true })}
          ${b.rng(['trust'], o.trust ?? 50, { label: 'Trust (0–100)' })}
          ${b.rng(['warmth'], o.warmth ?? 50, { label: 'Warmth (0–100)' })}
          ${b.rng(['tension'], o.tension ?? 0, { label: 'Tension (0–100)' })}
          ${b.sel(['rel'], o.rel || '', REL_TYPES, { label: 'Relationship <small>(optional)</small>', blank: '(unchanged)' })}
        </div>`;
    },
    knows: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const p0 = [['', '(pick)'], ...ctx.people];
        const fromVal = o.from ?? (typeof o.source === 'string' ? o.source : '');
        return `<div class="phx-prop-stack">
          <div class="phx-grid2">
            ${b.sel(['a'], o.a || '', p0, { label: 'Who knows', hideHiddenChars: true })}
            ${b.sel(['b'], o.b || '', p0, { label: 'About', hideHiddenChars: true })}
            ${b.txt(['from'], fromVal, { label: 'From / origin <small>(optional)</small>', ph: 'shared childhood, public record, rumour', maxLen: 80, cls: 'phx-span2' })}
          </div>
          ${b.area(['text'], o.text, { label: `What they know <small>(max ${KNOWS_TEXT_MAX} chars)</small>`, rows: 2, maxLen: KNOWS_TEXT_MAX })}
          ${b.chips(['with'], o.with, ctx.people, { label: 'Shared with <small>(optional)</small>', hideHiddenChars: true })}
        </div>`;
    },
    thread: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const parties = Array.isArray(o.parties) ? o.parties : [o.a, o.b].filter(Boolean);
        const knMode = ['parties', 'public', 'none', 'picked'].includes(it._knMode) ? it._knMode : knowersModeOf(o.knowers);
        const pickedKnowers = Array.isArray(o.knowers) ? o.knowers.filter(x => x !== 'public' && x !== '__none__') : [];
        const kmId = ctx.uid('km');
        return `<div class="phx-prop-stack">
          ${b.area(['text'], o.text, { label: 'Thread', rows: 2 })}
          ${b.chips(['parties'], parties, ctx.people, { label: 'Parties', hideHiddenChars: true })}
          <div class="phx-grid2">
            <div class="phx-fld"><div class="phx-fld-head"><label for="${esc(kmId)}">Who knows</label></div><select class="text_pole" id="${esc(kmId)}" ${b.pAttr(['knowers'])} data-pf-kind="knmode" data-pf-rr="1" data-no-assist="1"${b.disAttr}>${[['parties', 'All parties'], ['public', 'Public'], ['none', 'Nobody yet'], ['picked', 'Picked people']].map(([v, l]) => `<option value="${v}" ${knMode === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
            ${b.txt(['lockLabel'], o.lockLabel, { label: 'Safe lock label <small>(optional)</small>' })}
          </div>
          ${knMode === 'picked' ? `${b.chips(['knowers'], pickedKnowers, ctx.people, { label: 'Picked knowers', hideHiddenChars: true })}${!pickedKnowers.length ? '<small class="phx-dim">None picked yet — applies as nobody (__none__).</small>' : ''}` : ''}
          <div class="phx-row">${b.chk(['locked'], !!o.locked, '🔒 Lock thread (keep open)')}</div>
        </div>`;
    },
    network: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const members = Array.isArray(o.members) ? o.members : [];
        const mRows = members.map((mb, i) => {
            const mo = isPlain(mb) ? mb : { id: String(mb || ''), role: '' };
            return `<div class="phx-prop-kvrow">${b.sel(['members', i, 'id'], mo.id || '', [['', '(pick)'], ...ctx.people], { hideHiddenChars: true, aria: `Member ${i + 1}` })}${b.txt(['members', i, 'role'], mo.role, { ph: 'role', aria: `Role ${i + 1}` })}${b.btn('del', ['members'], '✕', { i, title: 'Remove member' })}</div>`;
        }).join('');
        return `<div class="phx-prop-stack">
          <div class="phx-grid2">
            ${b.txt(['name'], o.name, { label: 'Name' })}
            ${b.txt(['id'], o.id, { label: 'ID <small>(optional)</small>' })}
            ${b.sel(['type'], o.type || 'other', NETWORK_TYPES, { label: 'Type' })}
            ${b.col(['color'], o.color, { label: 'Colour' })}
          </div>
          ${b.area(['about'], o.about, { label: 'About', rows: 2 })}
          <div class="phx-fld"><div class="phx-fld-head"><span>Members</span></div><div class="phx-prop-list">${mRows || '<small class="phx-dim">(none)</small>'}${!b.dis ? `<div class="phx-row">${b.btn('add', ['members'], '＋ Add member', { tpl: 'member' })}</div>` : ''}</div></div>
          <div class="phx-row">${b.chk(['createGroup'], !!o.createGroup, 'Also create a group chat')}</div>
        </div>`;
    },
    group: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        return `<div class="phx-prop-stack">
          <div class="phx-grid2">
            ${b.txt(['name'], o.name, { label: 'Group name' })}
            ${b.fld('Icon', id => `<input class="text_pole" type="text" id="${esc(id)}" ${b.pAttr(['icon'])} data-pf-kind="icon" data-no-assist="1" value="${esc(sliceGraphemes(o.icon || '👥', 1))}" style="width:4em;text-align:center"${b.disAttr}>`)}
            ${b.sel(['vibe'], o.vibe || 'friends', GROUP_VIBES, { label: 'Vibe' })}
            ${b.sel(['network'], o.network || '', [['', '(none)'], ...ctx.networks], { label: 'Network <small>(optional)</small>' })}
          </div>
          ${b.area(['desc'], o.desc, { label: 'Description', rows: 2 })}
          ${b.txt(['rules'], o.rules, { label: 'Group rules <small>(optional)</small>' })}
          ${b.chips(['members'], o.members, ctx.people, { label: 'Members', hideHiddenChars: true })}
        </div>`;
    },
    npc: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const allowChar = !(ctx.proposalKind === 'setup:social' || ctx.proposalKind === 'networksGroups' || (isPlain(it.meta) && it.meta.allowCharacter === false));
        const kindOpts = KINDS.filter(k => k[0] !== 'mystery' && (allowChar || k[0] !== 'character'));
        const curKind = (!allowChar && o.kind === 'character') ? 'npc' : (o.kind || 'npc');
        const isEnt = curKind === 'entity';
        const showEnt = isEnt || isPlain(o.entity);
        return `<div class="phx-prop-stack">
          <div class="phx-grid2">
            ${b.txt(['name'], o.name, { label: 'Name' })}
            ${b.txt(['handle'], o.handle, { label: 'Handle' })}
            ${b.sel(['kind'], curKind, kindOpts, { label: 'Kind', rerender: true, includeCurrent: allowChar })}
            ${b.fld('Emoji', id => `<input class="text_pole" type="text" id="${esc(id)}" ${b.pAttr(['emoji'])} data-pf-kind="icon" data-no-assist="1" value="${esc(sliceGraphemes(o.emoji || '🧍', 1))}" style="width:4em;text-align:center"${b.disAttr}>`)}
            ${b.txt(['role'], o.role, { label: 'Role', ph: 'barista, dispatcher' })}
            ${b.txt(['places'], o.places, { label: 'Places', ph: 'diner, pier 4' })}
            ${b.txt(['area'], o.area, { label: 'Area', ph: 'Old Harbor' })}
            ${b.txt(['work'], isPlain(o.work) ? (o.work.name || o.work.portal || '') : o.work, { label: 'Work <small>(optional)</small>' })}
            ${typeof o.rel === 'string' ? b.txt(['rel'], o.rel, { label: 'Relationship note' }) : ''}
          </div>
          <div class="phx-row">${b.chk(['hasPhone'], isEnt ? false : o.hasPhone !== false, isEnt ? 'Has a phone (entities never have a phone)' : 'Has a phone', { disabled: isEnt })}</div>
          ${b.area(['bio'], o.bio, { label: 'Bio', rows: 2 })}
          <div class="phx-grid2">
            ${b.txt(['texting'], o.texting, { label: 'Texting style' })}
            ${b.txt(['look'], o.look, { label: 'Look <small>(for pictures)</small>' })}
          </div>
          ${showEnt ? `<details data-dkey="${esc(b.dkey('npc-ent'))}" open><summary><small>🏢 Entity details</small></summary>${b.entityEditor(['entity'], o.entity)}</details>` : ''}
          <details data-dkey="${esc(b.dkey('npc-more'))}"><summary><small>Aliases, networks${isPlain(o.activity) ? ', activity' : ''}${isPlain(o.outreach) ? ', outreach' : ''}</small></summary>
            <div class="phx-prop-stack">
              ${b.strList(['aliases'], o.aliases, { label: 'Aliases', ph: 'Alias', addLabel: '＋ Add alias' })}
              ${b.networksEditor(['networks'], o.networks, { label: 'Networks' })}
              ${isPlain(o.activity) ? b.activityEditor(['activity'], o.activity) : ''}
              ${isPlain(o.outreach) ? b.outreachEditor(['outreach'], o.outreach, 'npc-out', { disableEnabled: true }) : ''}
              ${isPlain(o.rel) ? b.kvEditor(['rel'], o.rel, { label: 'Relationships', valueType: 'rel', charKeys: true }) : ''}
            </div>
          </details>
        </div>`;
    },
    mystery: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const mySegs = isPlain(o.mystery) ? ['mystery'] : (MYSTERY_SEALED_FIELDS.some(k => hasOwn(o, k)) || hasOwn(o, 'hideFromMe') ? [] : ['mystery']);
        const my = mySegs.length ? (isPlain(o.mystery) ? o.mystery : {}) : o;
        const mp = k => [...mySegs, k];
        const hfmPinned = !!(isPlain(it.meta) && it.meta.hideFromMe);
        const sealed = isItemSealed(it);
        const sSet = sealedFieldsOf(it);
        const sf = (k, lbl, opts = {}) => (sealed && (sSet.has(k) || my[k] === SEALED_PLACEHOLDER))
            ? b.sealedField(mp(k), k, lbl, my[k], opts)
            : (opts.isChar
                ? b.sel(mp(k), my[k] || '', [['', '(unlinked)'], ...ctx.people], { label: lbl, hideHiddenChars: true })
                : (opts.multiline ? b.area(mp(k), my[k], { label: lbl, rows: 2, cls: 'phx-span2' }) : b.txt(mp(k), my[k], { label: lbl })));
        return `<div class="phx-prop-stack">
          ${sealed ? `<div class="phx-note phx-prop-sealed-note"><small>🔒 <b>${esc(SEALED_PLACEHOLDER)}</b> — Hidden identity, truth, motive, endgame, and next hint stay sealed on apply. Leave replacement boxes blank to keep the sealed AI values.</small></div>` : ''}
          <div class="phx-grid2">
            ${b.txt(['name'], o.name, { label: 'Display name' })}
            ${b.txt(['handle'], o.handle, { label: 'Handle' })}
            ${b.fld('Emoji', id => `<input class="text_pole" type="text" id="${esc(id)}" ${b.pAttr(['emoji'])} data-pf-kind="icon" data-no-assist="1" value="${esc(sliceGraphemes(o.emoji || '🎭', 1))}" style="width:4em;text-align:center"${b.disAttr}>`)}
            ${b.sel(mp('decide'), my.decide || 'ai', [['ai', 'AI-developed'], ['me', 'Author-written']], { label: 'Who decides' })}
            ${b.sel(mp('hints'), my.hints || 'subtle', HINT_LEVELS, { label: 'Hint level' })}
            ${b.num(mp('developEvery'), my.developEvery ?? 8, { label: 'Re-plan every N sent', min: 0, max: 100, integer: true })}
            ${b.sel(mp('arcId'), my.arcId || '', [['', '(none)'], ...ctx.quests], { label: 'Linked plot arc' })}
            ${sf('linkedTo', 'Linked character', { isChar: true })}
          </div>
          <div class="phx-row">${b.chk(mp('hideFromMe'), !!(my.hideFromMe || hfmPinned), hfmPinned ? 'Keep it a mystery to me too (spoiler-safe, locked)' : 'Keep it a mystery to me too (spoiler-safe)', { disabled: hfmPinned })}</div>
          ${b.area(['bio'], o.bio, { label: 'Public bio', rows: 2 })}
          ${b.area(mp('voice'), my.voice, { label: 'Voice / texting style', rows: 2 })}
          ${b.area(mp('brief'), my.brief, { label: 'Safe non-spoiler brief', rows: 2 })}
          ${b.area(['outreachPrompt'], o.outreachPrompt, { label: 'Outreach prompt <small>(optional)</small>', rows: 2 })}
          <details data-dkey="${esc(b.dkey('my-hidden'))}" ${sealed ? '' : 'open'}><summary><small>${sealed ? '🔒 Sealed hidden details (optional replacement)' : 'Hidden mystery details'}</small></summary>
            <div class="phx-grid2">
              ${sf('truth', 'Truth', { multiline: true })}
              ${sf('motive', 'Motive', { multiline: true })}
              ${sf('endgame', 'Endgame', { multiline: true })}
              ${sf('knows', 'What they know', { multiline: true })}
              ${sf('nextHint', 'Next hint', { multiline: true })}
            </div>
          </details>
        </div>`;
    },
    rule: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const sc = isPlain(o.scope) ? o.scope : {};
        const wh = isPlain(o.when) ? o.when : {};
        const th = isPlain(o.then) ? o.then : {};
        const of = isPlain(o.often) ? o.often : {};
        const isAppRule = isAppOwnedRuleItem(it, ctx);
        const isAlert = th.action === 'alert';
        const ruleActOpts = RULE_ACTIONS.filter(a => !isAppRule || a[0] !== 'alert' || isAlert);
        const alertKindOpts = EVENT_ALERT_KINDS.map(k => [k, k]);
        const alertSevOpts = EVENT_ALERT_SEVERITIES.map(k => [k, k.charAt(0).toUpperCase() + k.slice(1)]);
        return `<div class="phx-prop-stack">
          <div class="phx-row">${b.chk(['enabled'], !!o.enabled, o.enabled ? 'Enabled' : 'Enabled (starts OFF)')}</div>
          <div class="phx-grid2">
            ${b.txt(['name'], o.name, { label: 'Rule name' })}
            ${b.sel(['mode'], o.mode || '', RULE_MODES, { label: 'Mode' })}
            ${b.sel(['scope', 'kind'], sc.kind || 'chat', SCOPES, { label: 'Scope', rerender: true })}
            ${sc.kind === 'profile'
                ? b.sel(['scope', 'id'], sc.id || '', [['', '(pick)'], ...ctx.people], { label: 'Scope profile', hideHiddenChars: true })
                : b.txt(['scope', 'id'], sc.id, { label: 'Scope ID <small>(if not whole chat)</small>' })}
            ${b.sel(['then', 'action'], th.action || 'group', ruleActOpts, { label: 'Then action', rerender: true })}
            ${isAlert ? '' : b.sel(['then', 'who'], th.who || 'scope', RULE_WHO, { label: 'Who' })}
            ${b.sel(['often', 'mode'], of.mode || 'everyN', OFTEN_MODES, { label: 'How often' })}
            ${b.num(['often', 'n'], of.n ?? 4, { label: 'N (turns / per day)', min: 1, max: 100, integer: true })}
          </div>
          ${isAlert ? (isAppRule
                ? '<small class="phx-warn">App-owned rules cannot fire broadcast alerts.</small>'
                : `<div class="phx-grid2">
                    ${b.sel(['then', 'alertKind'], th.alertKind || 'wea', alertKindOpts, { label: 'Alert kind' })}
                    ${b.sel(['then', 'alertSeverity'], th.alertSeverity || 'warning', alertSevOpts, { label: 'Severity' })}
                    ${b.txt(['then', 'alertTitle'], th.alertTitle, { label: 'Alert title <small>(blank = rule name)</small>', maxLen: 120, cls: 'phx-span2' })}
                    ${b.txt(['then', 'alertIssuer'], th.alertIssuer, { label: 'Issuer <small>(optional)</small>', maxLen: 80 })}
                    ${b.txt(['then', 'alertArea'], th.alertArea, { label: 'Area <small>(optional)</small>', maxLen: 80 })}
                    ${b.num(['then', 'alertExpiresMin'], th.alertExpiresMin ?? null, { label: 'Expires (story min)', min: 1, max: 525600, integer: true, nullable: true, ph: 'No expiry' })}
                  </div>
                  <div class="phx-row">
                    ${b.chk(['then', 'alertShowOnLock'], th.alertShowOnLock !== false, 'Show on lock screen')}
                    ${b.chk(['then', 'alertPinned'], toBool(th.alertPinned), 'Pinned')}
                    ${b.chk(['then', 'alertSound'], th.alertSound !== false, 'Alert tone')}
                  </div>`)
            : b.area(['then', 'prompt'], th.prompt, { label: 'Action prompt', rows: 2 })}
          ${(isAlert && isAppRule) ? '' : b.txt(['then', 'text'], th.text, { label: isAlert ? 'Alert body <small>(0 AI calls)</small>' : 'Literal text <small>(optional)</small>' })}
          <details data-dkey="${esc(b.dkey('rule-when'))}"><summary><small>When conditions &amp; extra action fields</small></summary>
            <div class="phx-grid2">
              ${b.txt(['when', 'keywords'], wh.keywords, { label: 'Keywords' })}
              ${b.sel(['when', 'keywordMode'], wh.keywordMode || 'any', [['any', 'Any'], ['all', 'All']], { label: 'Keyword match' })}
              ${b.txt(['when', 'location'], wh.location, { label: 'Location' })}
              ${b.txt(['when', 'weather'], wh.weather, { label: 'Weather' })}
              ${b.txt(['when', 'timeFrom'], wh.timeFrom, { label: 'Time from', type: 'time' })}
              ${b.txt(['when', 'timeTo'], wh.timeTo, { label: 'Time to', type: 'time' })}
              ${b.txt(['when', 'date'], wh.date, { label: 'Date' })}
              ${b.num(['when', 'chance'], wh.chance ?? 100, { label: 'Chance %', min: 1, max: 100, integer: true })}
              ${b.txt(['when', 'flag'], wh.flag, { label: 'Flag set' })}
              ${b.txt(['when', 'notFlag'], wh.notFlag, { label: 'Flag NOT set' })}
              ${b.txt(['when', 'quest'], wh.quest, { label: 'Arc' })}
              ${b.txt(['when', 'event'], wh.event, { label: 'Event' })}
              ${b.txt(['when', 'network'], wh.network, { label: 'Network' })}
              ${b.txt(['when', 'app'], wh.app, { label: 'App' })}
              ${b.txt(['then', 'flag'], th.flag, { label: 'Set flag' })}
              <div class="phx-row">${b.chk(['then', 'unset'], toBool(th.unset), 'Unset / clear flag')}</div>
              ${b.txt(['then', 'group'], th.group, { label: 'Group' })}
              ${b.sel(['then', 'eventId'], th.eventId || '', [['', '(none)'], ...ctx.events], { label: 'Fire event' })}
              ${b.txt(['then', 'app'], th.app, { label: 'Target app' })}
              ${b.sel(['then', 'where'], th.where || '', [['', '(none)'], ...PHOTO_WHERE], { label: 'Photo destination' })}
              ${b.txt(['then', 'photo'], th.photo, { label: 'Photo', cls: 'phx-span2' })}
            </div>
            ${b.chips(['when', 'weekdays'], wh.weekdays, WEEKDAYS.map(d => [d, d.toUpperCase()]), { label: 'Weekdays' })}
            ${b.chips(['when', 'present'], wh.present, ctx.people, { label: 'Present', hideHiddenChars: true })}
            ${b.chips(['then', 'whoIds'], th.whoIds, ctx.people, { label: 'Picked who', hideHiddenChars: true })}
            ${b.chips(['then', 'sendTo'], th.sendTo, ctx.people, { label: 'Send to', hideHiddenChars: true })}
          </details>
          ${b.triggersEditor(['triggers'], o.triggers, { label: 'Universal triggers', matchSegs: ['trigMatch'], matchVal: o.trigMatch })}
        </div>`;
    },
    event: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const cd = isPlain(o.conditions) ? o.conditions : {};
        const tm = isPlain(o.timing) ? o.timing : {};
        return `<div class="phx-prop-stack">
          <div class="phx-row">
            ${b.chk(['enabled'], !!o.enabled, o.enabled ? 'Enabled' : 'Enabled (starts OFF)')}
            ${b.chk(['recurring'], !!o.recurring, 'Recurring')}
          </div>
          <div class="phx-grid2">
            ${b.txt(['name'], o.name, { label: 'Event name' })}
            ${b.sel(['type'], o.type || 'world', EVENT_TYPES, { label: 'Type' })}
            ${b.sel(['mode'], o.mode || 'approve', EVENT_MODES, { label: 'Mode' })}
            ${b.num(['chance'], o.chance ?? 25, { label: 'Chance %', min: 1, max: 100, integer: true })}
            ${b.num(['tokens'], o.tokens ?? 1200, { label: 'Max tokens', min: 300, max: 4000, step: 50, integer: true })}
            ${b.num(['cooldownTurns'], o.cooldownTurns ?? 3, { label: 'Cooldown (turns)', min: 0, max: 100, integer: true })}
            ${b.num(['maxRuns'], o.maxRuns ?? 0, { label: 'Max runs (0 = ∞)', min: 0, max: 100, integer: true })}
            ${b.sel(['reach'], o.reach || 'mixed', EVENT_REACH, { label: 'Reach' })}
          </div>
          ${b.area(['prompt'], o.prompt, { label: 'What happens', rows: 2 })}
          ${b.chips(['outputs'], o.outputs, EVENT_OUTPUTS, { label: 'Outputs' })}
          <details data-dkey="${esc(b.dkey('ev-cond'))}"><summary><small>Timing, conditions &amp; targets</small></summary>
            <div class="phx-grid2">
              ${b.sel(['timing', 'kind'], tm.kind || 'none', TIMING_KINDS, { label: 'Timing' })}
              ${b.txt(['timing', 'when'], tm.when, { label: 'Date / day' })}
              ${b.txt(['timing', 'from'], tm.from, { label: 'From', type: 'time' })}
              ${b.txt(['timing', 'to'], tm.to, { label: 'To', type: 'time' })}
              ${b.num(['timing', 'everyN'], tm.everyN ?? 2, { label: 'Every N', min: 1, max: 365, integer: true })}
              ${b.sel(['timing', 'everyUnit'], tm.everyUnit || 'storyDays', EVERY_UNITS, { label: 'Unit' })}
              ${b.txt(['conditions', 'keywords'], cd.keywords, { label: 'Keywords' })}
              ${b.sel(['conditions', 'keywordMode'], cd.keywordMode || 'any', [['any', 'Any'], ['all', 'All']], { label: 'Keyword match' })}
              ${b.txt(['conditions', 'location'], cd.location, { label: 'Location' })}
              ${b.txt(['conditions', 'weather'], cd.weather, { label: 'Weather' })}
              ${b.txt(['conditions', 'requires'], cd.requires, { label: 'Requires flag' })}
              ${b.txt(['conditions', 'sets'], cd.sets, { label: 'Sets flag' })}
            </div>
            ${b.chips(['targets'], o.targets, ctx.people, { label: 'Targets', hideHiddenChars: true })}
          </details>
          ${b.triggersEditor(['triggers'], o.triggers, { label: 'Universal triggers', matchSegs: ['trigMatch'], matchVal: o.trigMatch })}
        </div>`;
    },
    feed: (it, b) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        return `<div class="phx-prop-stack">
          <div class="phx-row">
            ${o.key ? `<span class="phx-badge phx-badge-est">${esc(b.redLabel(o.key))}</span>` : ''}
            ${o.suggestedMode ? `<span class="phx-badge phx-badge-est">suggested: ${esc(b.redLabel(o.suggestedMode))}</span>` : ''}
            ${b.chk(['enabled'], !!o.enabled, o.enabled ? 'Enabled' : 'Enabled (starts OFF)', { rerender: true })}
          </div>
          <div class="phx-grid2">
            ${b.sel(['mode'], o.mode || 'off', FEED_MODES, { label: 'Schedule mode', rerender: true })}
            ${b.num(['every'], o.every ?? 10, { label: 'Every N turns', min: 1, max: 200, integer: true })}
            ${b.num(['tokens'], o.tokens ?? 800, { label: 'Max tokens', min: 200, max: 16000, step: 50, integer: true })}
            ${b.txt(['focus'], o.focus, { label: 'Focus / angle', ph: 'e.g. local harbor news' })}
          </div>
        </div>`;
    },
    arc: (it, b) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const stages = Array.isArray(o.stages) ? o.stages : [];
        const sRows = stages.map((st, i) => `<div class="phx-prop-subcard"><div class="phx-row"><b style="flex:1">Stage ${i + 1}</b>${b.btn('del', ['stages'], '✕', { i, title: 'Remove stage' })}</div>${b.stageEditor(['stages', i], st, `arc-st-${i}`)}</div>`).join('');
        return `<div class="phx-prop-stack">
          <div class="phx-row">
            ${b.chk(['enabled'], !!o.enabled, o.enabled ? 'Enabled' : 'Enabled (starts OFF)')}
            ${b.chk(['locked'], !!o.locked, '🔒 Lock arc')}
          </div>
          <div class="phx-grid2">
            ${b.txt(['name'], o.name, { label: 'Arc name' })}
            ${b.sel(['status'], o.status || 'dormant', ARC_STATUSES, { label: 'Status' })}
            ${b.num(['pace'], (o.pace !== null && o.pace !== undefined && String(o.pace).trim() !== '' && Number.isFinite(Number(o.pace))) ? Number(o.pace) : 6, { label: 'Pace (turns)', min: 1, max: 100, integer: true })}
            ${b.num(['perDay'], o.perDay ?? 1, { label: 'Max beats / day', min: 0, max: 10, integer: true })}
            ${b.txt(['lockLabel'], o.lockLabel, { label: 'Safe lock label', cls: 'phx-span2' })}
          </div>
          ${b.area(['premise'], o.premise, { label: 'Premise <small>(author-only, kept out of prompts)</small>', rows: 2 })}
          ${b.area(['revealBrief'], o.revealBrief, { label: 'Reveal brief <small>(optional)</small>', rows: 2 })}
          ${b.chips(['seeds'], o.seeds, SEED_KINDS, { label: 'Seed surfaces' })}
          <details data-dkey="${esc(b.dkey('arc-stages'))}"><summary><small>Stages (${stages.length})</small></summary>
            <div class="phx-prop-list">${sRows || '<small class="phx-dim">(no stages)</small>'}${!b.dis ? `<div class="phx-row">${b.btn('add', ['stages'], '＋ Add stage', { tpl: 'stage' })}</div>` : ''}</div>
          </details>
        </div>`;
    },
    stage: (it, b) => b.stageEditor([], it.proposed),
    appSkin: (it, b) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const ic = sliceGraphemes(String(o.icon || '').trim(), 1);
        const len = graphemeCount(String(o.label || ''));
        return `<div class="phx-prop-skin">
          ${b.iconPreview(ic, o.color, '📱')}
          <div class="phx-grid2" style="flex:1;min-width:0">
            ${b.txt(['label'], o.label, { label: `Brand name <small data-pf-gcount>(${len}/${APP_LABEL_MAX})</small>`, ph: 'App name' })}
            ${b.fld('Icon <small>(1 grapheme)</small>', id => `<input class="text_pole" type="text" id="${esc(id)}" ${b.pAttr(['icon'])} data-pf-kind="icon" data-no-assist="1" value="${esc(ic)}" placeholder="📱" style="width:4.5em;text-align:center"${b.disAttr}>`)}
            ${b.col(['color'], o.color, { label: 'Colour', cls: 'phx-span2' })}
          </div>
        </div>`;
    },
    appIdea: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const kitOpts = [['', 'Custom app (HTML)'], ...KITS.map(([k, l]) => [k, l])];
        return `<div class="phx-prop-stack">
          <div class="phx-prop-skin">
            ${b.iconPreview(o.icon, o.color, '✨')}
            <div class="phx-grid2" style="flex:1;min-width:0">
              ${b.txt(['label'], o.label, { label: 'App name' })}
              ${b.fld('Icon', id => `<input class="text_pole" type="text" id="${esc(id)}" ${b.pAttr(['icon'])} data-pf-kind="icon" data-no-assist="1" value="${esc(sliceGraphemes(o.icon || '✨', 1))}" style="width:4.5em;text-align:center"${b.disAttr}>`)}
              ${b.sel(['kit'], o.kit || '', kitOpts, { label: 'Built as' })}
              ${b.sel(['ownerId'], o.ownerId || '', [['', '(shared)'], ...ctx.people], { label: 'Owner', hideHiddenChars: true })}
              ${b.txt(['vibe'], o.vibe, { label: 'Vibe / motif' })}
              ${b.col(['color'], o.color, { label: 'Colour' })}
            </div>
          </div>
          ${b.area(['summary'], o.summary, { label: 'Summary', rows: 2 })}
          ${b.area(['request'], o.request, { label: 'Build prompt', rows: 2 })}
          ${normOpts(it.options).length ? b.chips(['capabilities'], o.capabilities, it.options, { label: 'Capabilities' }) : b.strList(['capabilities'], o.capabilities, { label: 'Capabilities', ph: 'capability' })}
        </div>`;
    },
    appBlueprint: (it, b) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const perms = isPlain(o.permissions) ? safeKeys(o.permissions).filter(k => o.permissions[k] && o.permissions[k] !== 'off') : [];
        return `<div class="phx-prop-stack">
          <div class="phx-prop-skin">
            ${b.iconPreview(o.icon, o.color, '✨')}
            <div class="phx-grid2" style="flex:1;min-width:0">
              ${b.txt(['label'], o.label, { label: 'App name' })}
              ${b.fld('Icon', id => `<input class="text_pole" type="text" id="${esc(id)}" ${b.pAttr(['icon'])} data-pf-kind="icon" data-no-assist="1" value="${esc(sliceGraphemes(o.icon || '✨', 1))}" style="width:4.5em;text-align:center"${b.disAttr}>`)}
              ${b.txt(['vibe'], o.vibe, { label: 'Vibe / motif' })}
              ${b.col(['color'], o.color, { label: 'Colour' })}
            </div>
          </div>
          ${b.area(['summary'], o.summary, { label: 'Summary', rows: 2 })}
          ${b.strList(['screens'], o.screens, { label: 'Screens', ph: 'Screen', addLabel: '＋ Add screen' })}
          ${b.strList(['features'], o.features, { label: 'Features', ph: 'Feature', addLabel: '＋ Add feature' })}
          ${isPlain(o.stateShape)
              ? b.kvEditor(['stateShape'], o.stateShape, { label: 'State shape (fields)' })
              : b.txt(['stateShape'], o.stateShape, { label: 'State shape', ph: 'e.g. items list, active filter' })}
          ${normOpts(it.options).length ? b.chips(['capabilities'], o.capabilities, it.options, { label: 'Capabilities', rerender: true }) : b.strList(['capabilities'], o.capabilities, { label: 'Capabilities', ph: 'capability' })}
          <div class="phx-row" data-pf-perms>${perms.length
              ? `<small class="phx-dim">Permissions (recomputed from capabilities on apply):</small>${perms.map(k => `<span class="phx-badge phx-badge-est">${esc(b.redLabel(`${k}: ${safeString(o.permissions[k])}`))}</span>`).join('')}`
              : '<small class="phx-dim">Permissions: none (recomputed from capabilities on apply).</small>'}</div>
          ${b.area(['designNotes'], o.designNotes, { label: 'Design notes', rows: 2 })}
        </div>`;
    },
    appActivity: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        const isCad = (it.meta && it.meta.kind === 'cadence') || hasOwn(o, 'space');
        if (isCad) {
            return `<div class="phx-prop-stack">
              <div class="phx-row">${b.chk(['enabled'], !!o.enabled, o.enabled ? 'Enabled' : 'Enabled (starts OFF)')}</div>
              <div class="phx-grid2">
                ${b.txt(['space'], o.space, { label: 'App / space' })}
                ${b.txt(['who'], o.who, { label: 'Who', ph: 'ai, net:id, or grp:Name', forceRedacted: isHiddenCharId(ctx.m, o.who), redactedPh: HIDDEN_MYSTERY_LABEL })}
                ${b.num(['every'], o.every ?? 6, { label: 'Every N turns', min: 1, max: 200, integer: true })}
                ${b.num(['tokens'], o.tokens ?? 900, { label: 'Max tokens', min: 200, max: 4000, step: 50, integer: true })}
              </div>
              ${b.area(['prompt'], o.prompt, { label: 'Activity prompt', rows: 2 })}
              ${b.triggersEditor(['triggers'], o.triggers, { label: 'Triggers', matchSegs: ['trigMatch'], matchVal: o.trigMatch })}
            </div>`;
        }
        return `<div class="phx-prop-stack">
          <div class="phx-grid2">
            ${b.txt(['about'], o.about, { label: 'What it is' })}
            ${b.sel(['feedsStory'], o.feedsStory || 'minor', FEEDS_STORY, { label: 'Feeds the story' })}
            ${b.txt(['triggers'], Array.isArray(o.triggers) ? o.triggers.join(', ') : o.triggers, { label: 'Shows up when (triggers)' })}
            ${b.txt(['conditions'], o.conditions, { label: 'Conditions' })}
          </div>
          ${b.area(['context'], o.context, { label: 'Context for the phone AI', rows: 2 })}
        </div>`;
    },
    triggers: (it, b) => b.triggersEditor([], it.proposed),
    onViewed: (it, b, ctx) => {
        const o = isPlain(it.proposed) ? it.proposed : {};
        return `<div class="phx-prop-stack">
          <div class="phx-row">
            ${b.chk(['enabled'], !!o.enabled, 'Enable onViewed hook')}
            ${b.chk(['once'], o.once !== false, 'Once per viewer')}
            ${b.chk(['onceGlobal'], !!o.onceGlobal, 'Once globally (any viewer)')}
          </div>
          <div class="phx-grid2">
            ${b.txt(['flag'], o.flag, { label: 'Set story flag', ph: 'e.g. saw_ticket' })}
            ${b.sel(['eventId'], o.eventId || '', [['', '(none)'], ...ctx.events], { label: 'Trigger event' })}
            ${b.sel(['knowsAbout'], o.knowsAbout || '', [['', '(general)'], ...ctx.people], { label: 'Fact is about', hideHiddenChars: true })}
            ${b.txt(['beat'], o.beat, { label: 'Story Queue beat' })}
          </div>
          ${b.area(['knows'], o.knows, { label: 'Record “knows” fact', rows: 2 })}
        </div>`;
    },
    lockedLine: (it, b) => {
        if (typeof it.proposed === 'string') return b.txt([], it.proposed, { ph: 'Locked plot line', aria: 'Locked plot line' });
        const o = isPlain(it.proposed) ? it.proposed : {};
        return `<div class="phx-prop-stack">
          <div class="phx-row">${b.chk(['locked'], o.locked !== false, '🔒 Locked')}</div>
          ${b.txt(['label'], o.label, { label: 'Safe non-spoiler label' })}
          ${b.area(['premise'], o.premise, { label: 'Hidden premise <small>(optional)</small>', rows: 2 })}
          ${o.brief !== undefined ? b.txt(['brief'], o.brief, { label: 'Brief <small>(optional)</small>' }) : ''}
          ${o.line !== undefined && !String(o.label || '').trim() ? b.txt(['line'], o.line, { label: 'Line' }) : ''}
        </div>`;
    },
    kv: (it, b) => b.kvEditor([], it.proposed, {
        valueType: (it.meta && it.meta.valueType) || 'text',
        options: it.options,
        charKeys: isCharKeyedKv(it),
    }),
    record: (it, b) => b.recordBody([], it.proposed, it.fields),
});

export const SUPPORTED_FIELD_TYPES = Object.freeze(Object.keys(FIELD_RENDERERS));

/** Render the typed editor HTML for a single proposal item. */
export function renderProposalField(item, idx, ctx) {
    if (!item || typeof item !== 'object') return '';
    const type = hasOwn(FIELD_RENDERERS, item.type) ? item.type : (PROPOSAL_ITEM_TYPES.includes(item.type) ? item.type : 'text');
    const b = makeBuilder(item, idx, ctx);
    const fn = FIELD_RENDERERS[type] || FIELD_RENDERERS.text;
    return `<div class="phx-prop-field" data-pf-type="${esc(type)}">${fn(item, b, ctx)}</div>`;
}

/* ------------------------------------------------------------------ Event mutations */

function templateFor(tpl, item) {
    switch (tpl) {
        case 'net': return { id: '', name: '', type: 'other', role: '' };
        case 'netmap': return { role: '' };
        case 'belief': return { text: '', about: '', wrong: false };
        case 'member': return { id: '', role: '' };
        case 'stage': return blankStage();
        case 'bool': return false;
        case 'opt0': {
            const opts = normOpts(item && item.options);
            return opts.length ? opts[0].value : '';
        }
        default: return '';
    }
}

function isTriggerField(item, segs) {
    if (!item || segs.length < 2) return false;
    if (item.type === 'triggers' && segs.length === 2) return true;
    return segs.length >= 3 && String(segs[segs.length - 3]) === 'triggers';
}

/**
 * Apply an `input` or `change` event from a `[data-pf-kind]` element onto `item.proposed`.
 * Returns `{ handled, changed, rerender, warning, restore }`.
 */
export function applyFieldChange(item, el, ctx, { commit = true } = {}) {
    if (!item || item.disabled || !el || el.disabled || !el.dataset || !el.dataset.pfKind) return { handled: false };
    const kind = el.dataset.pfKind;
    const segs = decPath(ctx, el.dataset.pfPath);
    if (!segs) return { handled: true, changed: false, warning: 'Invalid field path.' };
    const rerender = el.dataset.pfRr === '1' && commit;

    if (kind === 'trigadd') {
        if (!commit) return { handled: true, changed: false };
        const t = String(el.value || '').trim();
        if (!t || !TRIGGER_TYPES.some(x => x[0] === t)) return { handled: true, changed: false };
        const arr = ensureArrayAt(item, segs);
        if (!arr) return { handled: true, changed: false };
        arr.push(newTrigger(t));
        el.value = '';
        return { handled: true, changed: true, rerender: true };
    }

    if (kind === 'kvkey') {
        if (!commit) return { handled: true, changed: false };
        const obj = getAt(item.proposed, segs);
        if (!isPlain(obj)) return { handled: true, changed: false };
        const keys = safeKeys(obj);
        const idx = Number(el.dataset.pfKvi);
        if (!Number.isInteger(idx) || idx < 0 || idx >= keys.length) return { handled: true, changed: false };
        const oldKey = keys[idx];
        const nextKey = String(el.value ?? '').trim();
        if (el.dataset.pfRedacted === '1' && (!nextKey || nextKey === REDACTED_TEXT || nextKey === HIDDEN_MYSTERY_LABEL)) return { handled: true, changed: false };
        if (nextKey === oldKey) return { handled: true, changed: false };
        if (!isSafeKey(nextKey) || (hasOwn(obj, nextKey) && nextKey !== oldKey)) {
            el.value = el.dataset.pfRedacted === '1' ? '' : oldKey;
            return { handled: true, changed: false, warning: !isSafeKey(nextKey) ? 'Key cannot be empty or reserved.' : 'That key already exists.' };
        }
        const rebuilt = {};
        for (const k of keys) rebuilt[k === oldKey ? nextKey : k] = obj[k];
        setAt(item, segs, rebuilt);
        return { handled: true, changed: true, rerender: true };
    }

    if (kind === 'sealed' || kind === 'sealedopt') {
        const f = String(el.dataset.pfSfield ?? '');
        if (!(item._sealedEdits instanceof Set)) item._sealedEdits = new Set();
        const raw = kind === 'sealedopt' ? untokValue(ctx, el.value) : String(el.value ?? '');
        if (raw === undefined) return { handled: true, changed: false };
        const trimmed = String(raw).trim();
        if (!trimmed || trimmed === SEALED_PLACEHOLDER || trimmed === REDACTED_TEXT) {
            item._sealedEdits.delete(f);
            setAt(item, segs, '');
        } else {
            item._sealedEdits.add(f);
            setAt(item, segs, String(raw));
        }
        return { handled: true, changed: true, rerender: false };
    }

    if (kind === 'knmode') {
        if (!commit) return { handled: true, changed: false };
        const rawMode = String(el.value || 'parties');
        const mode = ['parties', 'public', 'none', 'picked'].includes(rawMode) ? rawMode : 'parties';
        item._knMode = mode;
        if (mode === 'parties') setAt(item, segs, null);
        else if (mode === 'public') setAt(item, segs, ['public']);
        else if (mode === 'none') setAt(item, segs, ['__none__']);
        else {
            const cur = getAt(item.proposed, segs);
            const clean = Array.isArray(cur) ? cur.filter(x => x !== 'public' && x !== '__none__') : [];
            setAt(item, segs, clean.length ? clean : ['__none__']);
        }
        return { handled: true, changed: true, rerender: true };
    }

    if (kind === 'bool') {
        const next = !!el.checked;
        if (item.type === 'mystery' && isPlain(item.meta) && item.meta.hideFromMe && String(segs[segs.length - 1]) === 'hideFromMe') {
            el.checked = true;
            return { handled: true, changed: false };
        }
        if (item.type === 'npc' && isPlain(item.proposed)) {
            if (segs.length === 1 && segs[0] === 'hasPhone' && item.proposed.kind === 'entity') {
                el.checked = false;
                return { handled: true, changed: false };
            }
            if (segs.length === 2 && segs[0] === 'outreach' && segs[1] === 'enabled') {
                el.checked = false;
                return { handled: true, changed: false };
            }
        }
        setAt(item, segs, next);
        let needRr = rerender;
        if (item.type === 'feed' && isPlain(item.proposed) && segs.length === 1 && segs[0] === 'enabled') {
            if (next) {
                if (!item.proposed.mode || item.proposed.mode === 'off') {
                    const sug = ['day', 'every'].includes(item.proposed.suggestedMode)
                        ? item.proposed.suggestedMode
                        : (['day', 'every'].includes(item.meta && item.meta.suggestedMode) ? item.meta.suggestedMode : 'every');
                    item.proposed.mode = sug;
                }
            } else {
                if (['day', 'every'].includes(item.proposed.mode) && !['day', 'every'].includes(item.proposed.suggestedMode)) {
                    item.proposed.suggestedMode = item.proposed.mode;
                }
                item.proposed.mode = 'off';
            }
            if (commit) needRr = true;
        }
        return { handled: true, changed: true, rerender: needRr };
    }

    if (kind === 'num' || kind === 'int') {
        const allowBlank = el.dataset.pfNullable === '1';
        const parsed = parseNumericInput(el, {
            allowBlank,
            integer: kind === 'int',
            min: el.dataset.pfMin ?? null,
            max: el.dataset.pfMax ?? null,
        });
        const prev = getAt(item.proposed, segs);
        if (!parsed.ok) {
            if (commit) {
                el.value = (prev === null || prev === undefined) ? '' : String(prev);
                el.dataset.pfOrig = el.value;
            }
            return { handled: true, changed: false, restore: prev };
        }
        if (isTriggerField(item, segs) && String(segs[segs.length - 1]) === 'deg') {
            migrateTempTrigger(getAt(item.proposed, segs.slice(0, -1)));
        }
        setAt(item, segs, parsed.value);
        if (commit) {
            if (parsed.value !== null && String(el.value).trim() !== String(parsed.value)) {
                el.value = String(parsed.value);
            }
            el.dataset.pfOrig = String(el.value ?? '').trim();
        }
        return { handled: true, changed: true, rerender };
    }

    if (kind === 'color' || kind === 'colorhex') {
        const fb = (el.dataset.pfFb && safeColor(el.dataset.pfFb, '')) || '#64748b';
        const raw = String(el.value ?? '').trim();
        if (el.dataset.pfRedacted === '1' && (!raw || raw === REDACTED_TEXT)) {
            return { handled: true, changed: false };
        }
        if (kind === 'colorhex' && !commit && /^#?[0-9a-f]{3,4}$/i.test(raw)) {
            return { handled: true, changed: false };
        }
        const allowAlpha = kind === 'colorhex' && (el.dataset.pfAlpha === '1' || (el.dataset.pfAlpha === undefined && item.type === 'color'));
        const nextColor = parseCssColor(raw, { allowAlpha });
        if (!nextColor) {
            if (commit) {
                if (el.dataset.pfRedacted === '1') {
                    el.value = '';
                } else {
                    const prev = getAt(item.proposed, segs);
                    el.value = (prev != null && String(prev).trim() !== '') ? String(prev) : fb;
                }
            }
            return { handled: true, changed: false };
        }
        if (el.dataset.pfRedacted === '1') delete el.dataset.pfRedacted;
        setAt(item, segs, nextColor);
        return { handled: true, changed: true, rerender: commit };
    }

    if (kind === 'icon') {
        const raw = String(el.value ?? '').trim();
        const ic = raw ? sliceGraphemes(raw, 1) : '';
        setAt(item, segs, ic);
        if (commit && el.value !== ic) el.value = ic;
        return { handled: true, changed: true, rerender: false };
    }

    if (kind === 'opt') {
        const val = untokValue(ctx, el.value);
        if (val === undefined) return { handled: true, changed: false };
        const prevVal = getAt(item.proposed, segs);
        const last = segs.length ? String(segs[segs.length - 1]) : '';
        const trigParent = isTriggerField(item, segs) ? getAt(item.proposed, segs.slice(0, -1)) : null;
        if (isPlain(trigParent) && trigParent.type === 'temp' && last === 'unit') {
            migrateTempTrigger(trigParent);
        }
        if (isPlain(trigParent) && trigParent.type === 'phone' && last === 'status') {
            const sv = String(val || '');
            if (sv && !JOB_STATUSES.includes(sv)) {
                const safePrev = (prevVal && JOB_STATUSES.includes(String(prevVal))) ? String(prevVal) : '';
                el.value = (ctx && ctx.valToTok) ? tokValue(ctx, safePrev, { force: true }) : safePrev;
                return { handled: true, changed: false, warning: 'Invalid job status.' };
            }
            if (sv) trigParent.status = sv; else delete trigParent.status;
            return { handled: true, changed: true, rerender: commit || rerender };
        }
        if (isPlain(trigParent) && trigParent.type === 'phone' && last === 'op') {
            const ov = String(val || '');
            if (ov && !PHOTO_OPS.includes(ov)) {
                const safePrev = (prevVal && PHOTO_OPS.includes(String(prevVal))) ? String(prevVal) : '';
                el.value = (ctx && ctx.valToTok) ? tokValue(ctx, safePrev, { force: true }) : safePrev;
                return { handled: true, changed: false, warning: 'Invalid photo action.' };
            }
            if (ov) trigParent.op = ov; else delete trigParent.op;
            return { handled: true, changed: true, rerender: commit || rerender };
        }
        if (item.type === 'rule' && segs.length === 2 && segs[0] === 'then' && last === 'action' && val === 'alert' && isAppOwnedRuleItem(item, ctx)) {
            const safePrev = typeof prevVal === 'string' && prevVal ? prevVal : 'notify';
            el.value = (ctx && ctx.valToTok) ? tokValue(ctx, safePrev, { force: true }) : safePrev;
            return { handled: true, changed: false, warning: 'App-owned rules cannot fire broadcast alerts.' };
        }
        setAt(item, segs, val);
        let needRr = rerender;
        if (isPlain(trigParent)) {
            if (trigParent.type === 'rel' && last === 'field') {
                const wasType = prevVal === 'type';
                const nowType = val === 'type';
                if (wasType !== nowType) {
                    trigParent.op = nowType ? 'is' : 'above';
                    trigParent.value = nowType ? '' : 50;
                } else if (nowType) {
                    if (!['is', 'changes'].includes(trigParent.op)) trigParent.op = 'is';
                    if (typeof trigParent.value !== 'string') trigParent.value = '';
                } else {
                    if (!['above', 'below', 'crosses', 'changes'].includes(trigParent.op)) trigParent.op = 'above';
                    if (trigParent.value === '' || trigParent.value == null || !Number.isFinite(Number(trigParent.value))) trigParent.value = 50;
                }
                if (commit) needRr = true;
            } else if (trigParent.type === 'phone' && last === 'what') {
                const what = String(val || 'text');
                if (what !== 'text' && what !== 'call') trigParent.to = '';
                if (what !== 'app' && what !== 'post') trigParent.app = '';
                if (what !== 'dial' && hasOwn(trigParent, 'number')) delete trigParent.number;
                if (what !== 'dial' && hasOwn(trigParent, 'hotlineId')) delete trigParent.hotlineId;
                if (what !== 'job' && hasOwn(trigParent, 'status')) delete trigParent.status;
                if (what !== 'photo' && hasOwn(trigParent, 'op')) delete trigParent.op;
                if (!ALL_PHONE_TARGET_ACTS.has(what) && hasOwn(trigParent, 'target')) delete trigParent.target;
                if (commit) needRr = true;
            }
        }
        if (item.type === 'feed' && isPlain(item.proposed) && segs.length === 1 && last === 'mode') {
            item.proposed.enabled = !!val && val !== 'off';
            if (commit) needRr = true;
        } else if (item.type === 'rule' && isPlain(item.proposed) && segs.length === 2 && segs[0] === 'scope' && last === 'kind' && prevVal !== val) {
            if (isPlain(item.proposed.scope)) item.proposed.scope.id = '';
            if (commit) needRr = true;
        } else if (item.type === 'rule' && isPlain(item.proposed) && segs.length === 2 && segs[0] === 'then' && last === 'action' && val === 'alert') {
            if (isPlain(item.proposed.then)) { item.proposed.then.who = 'scope'; item.proposed.then.whoIds = []; }
            if (commit) needRr = true;
        } else if (item.type === 'npc' && isPlain(item.proposed) && segs.length === 1 && last === 'kind' && val === 'entity') {
            item.proposed.hasPhone = false;
            if (commit) needRr = true;
        }
        return { handled: true, changed: true, rerender: needRr };
    }

    if (kind === 'arrchk') {
        const val = untokValue(ctx, el.value);
        if (val === undefined) return { handled: true, changed: false };
        const cur = getAt(item.proposed, segs);
        const isThreadKnowers = item.type === 'thread' && segs.length === 1 && segs[0] === 'knowers';
        let list = Array.isArray(cur) ? cur.slice() : (typeof cur === 'string' ? splitStrList(cur) : []);
        if (isThreadKnowers) list = list.filter(x => x !== 'public' && x !== '__none__');
        const sVal = String(val);
        let next = el.checked
            ? (list.some(x => String(x) === sVal) ? list : [...list, val])
            : list.filter(x => String(x) !== sVal);
        let needRr = rerender;
        if (isThreadKnowers) {
            item._knMode = 'picked';
            if (!next.length) next = ['__none__'];
            if (commit) needRr = true;
        }
        setAt(item, segs, next);
        if (item.type === 'thread' && isPlain(item.proposed) && segs.length === 1 && segs[0] === 'parties') {
            delete item.proposed.a;
            delete item.proposed.b;
        }
        if (item.type === 'appBlueprint' && segs.length === 1 && segs[0] === 'capabilities') {
            recomputeBlueprintPermissions(item.proposed);
            if (commit) needRr = true;
        }
        return { handled: true, changed: true, rerender: needRr };
    }

    // Default: string
    const raw = String(el.value ?? '');
    const trimmed = raw.trim();
    if (el.dataset.pfRedacted === '1' && (!trimmed || trimmed === REDACTED_TEXT || trimmed === HIDDEN_MYSTERY_LABEL)) {
        return { handled: true, changed: false };
    }
    if (trimmed === SEALED_PLACEHOLDER) return { handled: true, changed: false };
    const lastStr = segs.length ? String(segs[segs.length - 1]) : '';
    const strTrigParent = isTriggerField(item, segs) ? getAt(item.proposed, segs.slice(0, -1)) : null;
    if (isPlain(strTrigParent) && strTrigParent.type === 'phone' && (lastStr === 'number' || lastStr === 'target' || lastStr === 'hotlineId' || (lastStr === 'to' && (strTrigParent.what === 'dial' || strTrigParent.what === 'snoop')))) {
        const wasRed = el.dataset.pfRedacted === '1';
        const max = lastStr === 'number' ? PHONE_NUMBER_MAX : lastStr === 'hotlineId' ? PHONE_HOTLINE_ID_MAX : PHONE_TARGET_MAX;
        const v = trimmed.slice(0, max);
        if (lastStr !== 'number' && v && (!isSafePiKey(trimmed, Math.max(max, trimmed.length)) || !isSafePiKey(v, max))) {
            if (commit) {
                const prev = String(strTrigParent[lastStr] || '');
                const cm = ctx && ctx.m;
                const prevHid = wasRed || !!(cm && prev && (isHiddenCharId(cm, prev) || isHiddenPhoneChar(cm, prev) || isHiddenHotlineRef(cm, prev) || isHiddenPhoneItemRef(cm, prev) || hasTextSpoiler(cm, prev, { includeSecretNames: true })));
                el.value = prevHid ? '' : prev;
            }
            return { handled: true, changed: false, warning: 'Reserved identifier.' };
        }
        if (wasRed) delete el.dataset.pfRedacted;
        if (lastStr === 'to') strTrigParent.to = v;
        else if (v) strTrigParent[lastStr] = v;
        else delete strTrigParent[lastStr];
        if (commit && el.value !== v) el.value = v;
        return { handled: true, changed: true, rerender: commit || rerender };
    }
    if (el.dataset.pfRedacted === '1') delete el.dataset.pfRedacted;
    let nextVal = raw;
    if (item.type === 'appSkin' && segs.length === 1 && segs[0] === 'label') {
        nextVal = sliceGraphemes(raw, APP_LABEL_MAX);
    } else if (item.type === 'knows' && segs.length === 1 && segs[0] === 'text' && raw.length > KNOWS_TEXT_MAX) {
        nextVal = sliceSafeHead(raw, KNOWS_TEXT_MAX);
    }
    const fixedSpec = segs.length === 1 ? fixedThemeSlots(item) : null;
    if (fixedSpec) {
        const idx = Number(segs[0]);
        if (!Number.isInteger(idx) || idx < 0 || idx >= fixedSpec.labels.length) return { handled: true, changed: false };
        const cur = Array.isArray(item.proposed) ? item.proposed : (typeof item.proposed === 'string' ? item.proposed.split(',').map(x => x.trim()) : []);
        const padded = fixedSpec.labels.map((_, j) => (j < cur.length && cur[j] != null ? safeString(cur[j]) : ''));
        if (fixedSpec.maxLen > 0 && nextVal.length > fixedSpec.maxLen) nextVal = sliceSafeHead(nextVal, fixedSpec.maxLen);
        if (commit && nextVal !== raw) el.value = nextVal;
        padded[idx] = nextVal;
        item.proposed = padded;
        return { handled: true, changed: true, rerender };
    }
    if (commit && nextVal !== raw) el.value = nextVal;
    setAt(item, segs, nextVal);
    let needRr = rerender;
    if (item.type === 'appBlueprint' && segs[0] === 'capabilities' && commit) {
        recomputeBlueprintPermissions(item.proposed);
        needRr = true;
    }
    return { handled: true, changed: true, rerender: needRr };
}

/**
 * Apply a click action (`add`, `del`, `kvadd`, `kvdel`) from a `[data-pf-act]` button.
 * Returns `{ handled, changed, rerender, warning }`.
 */
export function applyFieldAction(item, btn, ctx) {
    if (!item || item.disabled || !btn || !btn.dataset || !btn.dataset.pfAct) return { handled: false };
    const act = btn.dataset.pfAct;
    const segs = decPath(ctx, btn.dataset.pfPath);
    if (!segs) return { handled: true, changed: false, warning: 'Invalid field path.' };

    const fixedSpec = !segs.length ? fixedThemeSlots(item) : null;
    if (act === 'add') {
        if (fixedSpec) return { handled: true, changed: false };
        const arr = ensureArrayAt(item, segs);
        if (!arr) return { handled: true, changed: false };
        arr.push(templateFor(btn.dataset.pfTpl || 'str', item));
        if (item.type === 'appBlueprint' && segs.length === 1 && segs[0] === 'capabilities') recomputeBlueprintPermissions(item.proposed);
        return { handled: true, changed: true, rerender: true };
    }
    if (act === 'clear' || (act === 'del' && fixedSpec)) {
        const i = Number(btn.dataset.pfI);
        if (fixedSpec) {
            if (!Number.isInteger(i) || i < 0 || i >= fixedSpec.labels.length) return { handled: true, changed: false };
            const cur = Array.isArray(item.proposed) ? item.proposed : (typeof item.proposed === 'string' ? item.proposed.split(',').map(x => x.trim()) : []);
            const padded = fixedSpec.labels.map((_, j) => (j < cur.length && cur[j] != null ? safeString(cur[j]) : ''));
            if (padded[i] === '' && cur.length <= fixedSpec.labels.length) return { handled: true, changed: false };
            padded[i] = '';
            item.proposed = padded;
            return { handled: true, changed: true, rerender: true };
        }
        const cur = getAt(item.proposed, segs);
        if (!Array.isArray(cur) || !Number.isInteger(i) || i < 0 || i >= cur.length || cur[i] === '') return { handled: true, changed: false };
        cur[i] = '';
        return { handled: true, changed: true, rerender: true };
    }
    if (act === 'del') {
        const cur = getAt(item.proposed, segs);
        const arr = typeof cur === 'string' ? ensureArrayAt(item, segs) : cur;
        const i = Number(btn.dataset.pfI);
        if (!Array.isArray(arr) || !Number.isInteger(i) || i < 0 || i >= arr.length) return { handled: true, changed: false };
        arr.splice(i, 1);
        if (item.type === 'appBlueprint' && segs.length === 1 && segs[0] === 'capabilities') recomputeBlueprintPermissions(item.proposed);
        return { handled: true, changed: true, rerender: true };
    }
    if (act === 'kvdel') {
        const obj = getAt(item.proposed, segs);
        if (!isPlain(obj)) return { handled: true, changed: false };
        const keys = safeKeys(obj);
        const i = Number(btn.dataset.pfI);
        if (!Number.isInteger(i) || i < 0 || i >= keys.length) return { handled: true, changed: false };
        delete obj[keys[i]];
        return { handled: true, changed: true, rerender: true };
    }
    if (act === 'kvadd') {
        const row = typeof btn.closest === 'function' ? btn.closest('.phx-prop-kvadd') : null;
        const inp = row && typeof row.querySelector === 'function' ? row.querySelector('[data-pf-newkey]') : null;
        const obj = ensureObjAt(item, segs);
        if (!obj) return { handled: true, changed: false };
        const rawKey = inp ? String(inp.value ?? '').trim() : '';
        let key = rawKey;
        if (!key && !inp) {
            let n = 1;
            while (hasOwn(obj, `key_${n}`)) n++;
            key = `key_${n}`;
        }
        if (!isSafeKey(key)) return { handled: true, changed: false, warning: 'Enter a valid, non-reserved key name.' };
        if (hasOwn(obj, key)) return { handled: true, changed: false, warning: 'That key already exists.' };
        obj[key] = templateFor(btn.dataset.pfTpl || 'str', item);
        if (inp) inp.value = '';
        return { handled: true, changed: true, rerender: true };
    }
    return { handled: false };
}

// Host-side wiring for Phase 6C: opt-in built-in apps, immersion mechanics,
// extra app-kit fills, living-world photo-bank callbacks, inline render
// signatures, and multi-book series carry-forward.
// Keeps index.js compact; imported bindings are invoked inside functions.

import { liftPhoto, norm, slug } from './engine.js';
import { rewriteCharId } from './memory.js';
import { normalizeProfile } from './profiles.js';
import { newEvent, triggerSnapshot, EXTRA_PHONE_ACTS, ALL_PHONE_ACTS } from './events.js';
import { newRule, scopeIds } from './rules.js';
import { WIKI_PRESETS, TRACKER_PRESETS, BOOKINGS_PRESETS, BOOKING_STATUSES } from './appkits.js';
import { fillTemplate } from './prompts.js';
import { stripHiddenTags, flattenHiddenTags } from './ai-propose.js';
import * as NOTIF from './notifications.js';
import * as ARCS from './arcs.js';
import * as WDES from './world-design.js';
import * as AB from './app-bridge.js';
import * as AM from './asset-manifest.js';
import * as PT from './phone-theme.js';
import * as PSH from './phone-shell.js';
import * as PI from './phone-interactions.js';
import * as PAA from './phone-app-actions.js';
import * as PM from './phone-mechanics.js';
import * as PEA from './phone-extra-apps.js';
import * as PC from './photo-callbacks.js';
import * as SC from './series-carry.js';
import * as PERF from './perf.js';

const { hasOwn, isPlain, isBadKey, isSafeKey, safeOwnerId, cleanLine, cleanText, cleanId, makeUid } = PI;

export {
    PM, PEA, PC, SC, PERF,
    EXTRA_PHONE_ACTS, ALL_PHONE_ACTS,
    WIKI_PRESETS, TRACKER_PRESETS, BOOKINGS_PRESETS, BOOKING_STATUSES,
};

export const EXTRA_CONSTANTS = Object.freeze({
    PHONE_MECHANICS: PM,
    PHONE_EXTRA_APPS: PEA,
    PHOTO_CALLBACKS: PC,
    SERIES_CARRY: SC,
    PERF,
    OPT_IN_APPS: PEA.OPT_IN_APPS,
    OPT_IN_APP_IDS: PEA.OPT_IN_APP_IDS,
    EXTRA_SEED_SURFACES: PEA.EXTRA_SEED_SURFACES,
    SHARE_MODES: PEA.SHARE_MODES,
    BURNER_CHANNELS: PM.BURNER_CHANNELS,
    ALERT_KINDS: PM.ALERT_KINDS,
    ALERT_SEVERITIES: PM.ALERT_SEVERITIES,
    SNOOP_MODES: PM.SNOOP_MODES,
    CLUE_STATUSES: PM.CLUE_STATUSES,
    DEFAULT_PHOTO_CALLBACKS: PC.DEFAULT_PHOTO_CALLBACKS,
    DEFAULT_CARRY_SECTIONS: SC.DEFAULT_CARRY_SECTIONS,
    SERIES_SCHEMA: SC.SERIES_SCHEMA,
    THEME_PREVIEW_CSP_FONTS: PT.THEME_PREVIEW_CSP_FONTS,
    GOOGLE_FONTS_URL: PT.GOOGLE_FONTS_URL,
    GOOGLE_FONTS_LINK: PT.GOOGLE_FONTS_LINK,
    isExternalFontsEnabled: WDES.isExternalFontsEnabled,
    EXTRA_PHONE_ACTS,
    ALL_PHONE_ACTS,
    WIKI_PRESETS,
    TRACKER_PRESETS,
    BOOKINGS_PRESETS,
    BOOKING_STATUSES,
});

const CALLBACK_CALL_KINDS = new Set([
    'expand', 'replies', 'actions', 'outreach', 'presence',
    'rules', 'offscreen-life', 'events', 'combined',
]);
const SNOOP_BLOCKED_PHX = new Set([
    'send', 'call', 'post', 'msgop', 'delchat', 'forumfav',
    'homelayout', 'markallread', 'setting', 'setaction', 'editgroup', 'action',
]);
const SNOOP_BLOCKED_APP_KINDS = new Set([
    'save', 'act', 'post', 'score', 'order', 'entry', 'log', 'meter', 'booking',
    'schedule', 'unschedule',
]);
const METER_COLORS = new Set(['accent', 'ok', 'warn', 'danger']);
const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const NOOP_SEED = Object.freeze({ text: '', done: () => false, release: () => {}, arcId: '' });

function safeCopyPlain(src) {
    const out = {};
    if (!isPlain(src)) return out;
    for (const [k, v] of Object.entries(src)) {
        if (!isBadKey(k)) out[k] = v;
    }
    return out;
}

/** Shallow-copy a plain object while skipping prototype-polluting keys and `undefined` values. */
export function safeCopyDefined(src) {
    const out = {};
    if (!isPlain(src)) return out;
    for (const [k, v] of Object.entries(src)) {
        if (!isBadKey(k) && v !== undefined) out[k] = v;
    }
    return out;
}

function scalarText(v) {
    if (typeof v === 'string') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    return '';
}

function isPublicExtraFill(id, opts) {
    return id === 'music' || (id === 'maps' && !!(opts && opts.shared === true));
}

function safeCloneJson(v) {
    if (v === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(v)); } catch (_e) { return undefined; }
}

function safeHashJson(v) {
    try { return PERF.hash32(JSON.stringify(v)); } catch (_e) { return '0'; }
}

function strictNum(v, fb = null) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : fb;
    if (typeof v === 'string' && v.trim()) {
        const n = Number(v.trim());
        return Number.isFinite(n) ? n : fb;
    }
    return fb;
}

function toastSafe(level, msg, title = 'Phone Sim', extra = null) {
    try {
        if (typeof toastr === 'undefined') return;
        const fn = toastr[level] || toastr.info;
        if (typeof fn === 'function') fn(String(msg || ''), String(title || 'Phone Sim'), Object.assign({ escapeHtml: true }, extra || {}));
    } catch (_e) { /* ignore */ }
}

/* ------------------------------------------------------------------ Registrations */

/** Register Phase 6C opt-in apps provider, wallet capability, payout hook, and seed surfaces. */
export function registerExtraCapabilities({ appHost, AIP }) {
    AIP.registerOptInAppsProvider(PEA.createOptInAppsProvider(appHost));
    AB.registerAppCapability('wallet', PEA.createWalletCapability(appHost, { defaultMode: 'off' }));
    PI.registerWalletPayoutHook(PEA.createWalletPayoutHandler(appHost));
    PEA.registerExtraSeedSurfaces(ARCS.registerSeedSurface);
}

/* ------------------------------------------------------------------ Opt-in app resolution */

function anyPhoneEnabledSet(host) {
    const base = PEA.resolveOptInAppsFor(host, '');
    const set = new Set();
    for (const id of PEA.OPT_IN_APP_IDS) {
        if (base[id] === true) set.add(id);
    }
    const m = host && typeof host.mem === 'function' ? host.mem() : null;
    if (m && isPlain(m.phoneOptInApps)) {
        for (const [oid, map] of Object.entries(m.phoneOptInApps)) {
            if (!isSafeKey(oid) || !isPlain(map)) continue;
            for (const id of PEA.OPT_IN_APP_IDS) {
                if (map[id] === true) set.add(id);
            }
        }
    }
    return set;
}

/** Append enabled opt-in built-in apps (all 5 strictly off by default) onto `out`. */
export function appendOptInApps(out, host, ownerId = '', { anyPhone = false } = {}) {
    if (!Array.isArray(out) || !host) return out;
    const enabled = anyPhone ? null : PEA.resolveOptInAppsFor(host, ownerId || '');
    const anySet = anyPhone ? anyPhoneEnabledSet(host) : null;
    for (const spec of PEA.OPT_IN_APPS) {
        const on = anyPhone ? anySet.has(spec.id) : (enabled[spec.id] === true);
        if (!on) continue;
        if (!out.some(a => a && (a.id === spec.id || a.type === spec.type))) {
            out.push({ id: spec.id, icon: spec.icon, label: spec.label, color: spec.color, type: spec.type, optIn: true });
        }
    }
    return out;
}

/** Return opt-in app IDs present in the shared story catalog that are disabled on `ownerId`. */
export function disabledOptInAppsFor(host, ownerId = '') {
    if (!host) return [];
    const anySet = anyPhoneEnabledSet(host);
    if (!anySet.size) return [];
    const eff = PEA.resolveOptInAppsFor(host, ownerId || '');
    const out = [];
    for (const id of anySet) {
        if (eff[id] !== true) out.push(id);
    }
    return out;
}

/** Adapt `worldFor(use, opt)` while tolerating legacy `worldFor(sheet, use, opt)` callers. */
export function adaptWorldFor(worldForFn) {
    return (a, b, c) => {
        if (a && typeof a === 'object') {
            const use = typeof b === 'string' && b ? b : 'apps';
            const rawHidden = !!(isPlain(c) && c.rawHidden === true);
            return { pub: worldForFn(use, { includeHidden: false, rawHidden }) };
        }
        return worldForFn(a, b);
    };
}

/* ------------------------------------------------------------------ Transient, import & pop-out */

export function normalizeImported6C(target, imported, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    PM.normalizeImportedMechanics(target, imported, o.library ? { library: o.library } : undefined);
    PEA.normalizeImportedExtraApps(target, imported);
    target.photoCallbacks = (isPlain(imported) && hasOwn(imported, 'photoCallbacks'))
        ? PC.normalizePhotoCallbacks(imported.photoCallbacks)
        : PC.emptyPhotoCallbacks();
}

/** Restore safe empty defaults for core and 6C fields omitted by older undo snapshots. */
export function ensureUndoDefaults(m) {
    if (!m || typeof m !== 'object') return;
    if (!isPlain(m.scene)) m.scene = { pins: [], excludes: [] };
    if (!Array.isArray(m.blocked)) m.blocked = [];
    if (!isPlain(m.world)) m.world = {};
    if (!isPlain(m.images)) m.images = {};
    if (typeof m.turn !== 'number' || !Number.isFinite(m.turn) || m.turn < 0) m.turn = 0;
    if (!isPlain(m.optInApps)) m.optInApps = {};
    if (!isPlain(m.phoneOptInApps)) m.phoneOptInApps = {};
    if (!isPlain(m.extraApps)) m.extraApps = {};
    if (!isPlain(m.extraShared)) m.extraShared = PEA.emptyExtraShared();
    for (const k of ['burners', 'alerts', 'clues', 'snoopLog']) {
        if (!Array.isArray(m[k])) m[k] = [];
    }
    if (!isPlain(m.photoCallbacks)) m.photoCallbacks = PC.emptyPhotoCallbacks();
}

export function clearExtraTransient(state, m, validRecordsCache = null) {
    if (validRecordsCache && typeof validRecordsCache.clear === 'function') validRecordsCache.clear();
    if (m) PEA.clearWalletReceipts(m);
    PEA.clearUnlockedMemos(state);
    PM.clearSnoopForState(state);
}

function restoreSnoopPov(state, m, prev, { restoreViewer = true } = {}) {
    if (!prev || !state || !state.pop || PM.getSnoopSession(state)) return false;
    const curPov = safeOwnerId(state.pop.pov);
    const tid = safeOwnerId(prev.targetId);
    if (!curPov || !tid || curPov !== tid) return false;
    const vid = safeOwnerId(prev.viewerId);
    const canRestore = restoreViewer && !!vid && m && isPlain(m.cast) && hasOwn(m.cast, vid);
    state.pop.pov = canRestore ? vid : null;
    state.pop.ckey = null;
    state.pop.key = null;
    state.pop.screen = null;
    state.pop.activeScreen = null;
    state.pop.fresh = null;
    state.pop.bypassLock = false;
    state.pop.extLocked = false;
    state.pop.extLockedPov = '';
    return true;
}

/** Reset all transient app/6C state and restore `state.pop.pov` away from an ended snoop target. */
export function resetTransientAndRestoreSnoop(state, m, validRecordsCache = null, { restoreViewer = true } = {}) {
    const prev = PM.getSnoopSession(state);
    PAA.resetTransientAppState(state);
    clearExtraTransient(state, m, validRecordsCache);
    restoreSnoopPov(state, m, prev, { restoreViewer });
}

/** Clear transient POV state; if dropping a snoop session involving `id` (viewer or target), leave the target phone. */
export function clearTransientAndRestoreSnoop(state, m, id, { restoreViewer = true } = {}) {
    const prev = PM.getSnoopSession(state);
    const oid = safeOwnerId(id);
    const had = PAA.clearTransientForPov(state, id);
    if (prev && oid && (safeOwnerId(prev.viewerId) === oid || safeOwnerId(prev.targetId) === oid)) {
        restoreSnoopPov(state, m, prev, { restoreViewer });
    }
    return had;
}

/** Clear transient state for `state.pop.pov` before switching to `nextPov`, preserving an active snoop when entering its target. */
export function clearTransientForPovSwitch(state, nextPov) {
    if (!state || !state.pop || !state.pop.pov) return false;
    const prev = safeOwnerId(state.pop.pov);
    const next = safeOwnerId(nextPov);
    if (!prev || (next && prev === next)) return false;
    const enteringSnoop = !!(next && PM.getSnoopSession(state, next));
    PAA.clearTransientForPov(state, state.pop.pov, enteringSnoop ? { preserveSnoopSession: true } : undefined);
    return true;
}

/** Post `{ phxPause: true }`, unmount the pop-out iframe when recreateable, and clear transient POV state (ending & restoring any active snoop). */
export function closePopoutFrame(hostEl, state, postToPop, m = null) {
    if (typeof postToPop === 'function') postToPop({ phxPause: true });
    if (hostEl && typeof hostEl.querySelector === 'function') {
        const body = hostEl.querySelector('.phx-pop-body');
        const f = hostEl.querySelector('iframe.phx-pop-frame');
        // Removing the iframe tears down its browsing context and timers while
        // renderPopout() recreates a fresh frame inside .phx-pop-body on reopen.
        if (f && body && typeof f.remove === 'function') {
            f.remove();
            if (state) state.popFrame = null;
        }
    }
    const prev = PM.getSnoopSession(state);
    if (state && state.pop && state.pop.pov) {
        PAA.clearTransientForPov(state, state.pop.pov);
    }
    if (prev) {
        PM.clearSnoopForState(state);
        const effM = m || (state && state.memory && state.memory.mem) || null;
        restoreSnoopPov(state, effM, prev, { restoreViewer: true });
    }
}

export function clearActiveBurnerRef(state, burnerId) {
    const bid = cleanId(burnerId, 64);
    if (!bid || !state || !state.activeBurners || typeof state.activeBurners !== 'object') return;
    for (const k of Object.keys(state.activeBurners)) {
        if (state.activeBurners[k] === bid) delete state.activeBurners[k];
    }
}

/* ------------------------------------------------------------------ Snoop guards */

export function isSnoopLockedAllowed(d) {
    return !!(d && d.phx === 'snoop' && (d.op === 'unlockDevice' || d.op === 'end'));
}

/** Record a `read` entry in `snoopLog` when an active snoop session has `leaveTrace: true`. */
export function recordSnoopRead(m, sess, pov, key) {
    if (!m || !sess || sess.leaveTrace !== true) return false;
    PM.recordSnoopLog(m, {
        targetId: pov, viewerId: sess.viewerId, kind: 'read',
        detail: `Marked ${cleanLine(key, 60)} read`, caughtRisk: 'medium',
    }, { clock: m.clock });
    return true;
}

function isGalleryLockedForSnoop(h, m, state, pov, dev) {
    const gid = typeof h.galleryAppId === 'function' ? h.galleryAppId() : '';
    const ids = new Set(['gallery', 'photos', gid].filter(x => typeof x === 'string' && x));
    for (const id of ids) {
        if (PM.isAppLockedForSnoop(m, state, pov, id, { device: dev })) return true;
    }
    return false;
}

function snoopAppForKey(h, pov, key) {
    if (typeof key !== 'string' || !key) return '';
    if (key.startsWith('c:')) return 'chats';
    const known = typeof h.knownAppIds === 'function' ? h.knownAppIds(pov) : null;
    return NOTIF.baseAppOfScreen(key, known) || key;
}

/**
 * Guard non-PAA `onPhoneMessage` actions during an explicit 6C snoop session.
 * Bare 6B `state.pop.snooping === true` (without `state.pop.snoop`) is untouched.
 */
export function guardSnoopMessage(h, d, pov) {
    const state = h.state;
    const sess = PM.getSnoopSession(state, pov);
    if (!sess) return false;
    const m = h.mem();
    const ah = h.appHost();
    const phx = d.phx;
    if (phx === 'seen') {
        if (sess.leaveTrace !== true) return true;
        if (!m || typeof d.key !== 'string' || !d.key || isBadKey(d.key)) return true;
        const dev = PSH.getDeviceStateWith(h.shellHost(), pov);
        const appKey = snoopAppForKey(h, pov, d.key);
        if (appKey && PM.isAppLockedForSnoop(m, state, pov, appKey, { device: dev })) return true;
        if (typeof h.markAppSeen === 'function') {
            if (h.markAppSeen(pov, d.key, { n: d.key === 'phone' ? d.n : null, fromFrame: true })) {
                recordSnoopRead(m, sess, pov, d.key);
                h.saveMemory();
            }
            return true;
        }
        return false;
    }
    if (phx === 'screen') {
        if (typeof d.screen !== 'string') return true;
        const known = typeof h.knownAppIds === 'function' ? h.knownAppIds(pov) : null;
        const scrApp = NOTIF.baseAppOfScreen(d.screen, known);
        if (scrApp) {
            const dev = PSH.getDeviceStateWith(h.shellHost(), pov);
            if (PM.isAppLockedForSnoop(m, state, pov, scrApp, { device: dev })) return true;
        }
        if (sess.leaveTrace !== true) {
            h.recordActiveScreen(pov, { screen: d.screen, ckey: d.ckey || state.pop.ckey }, { persist: false, save: false });
            return true;
        }
        return false;
    }
    if (phx === 'openchat' || phx === 'newchat') {
        const dev = PSH.getDeviceStateWith(h.shellHost(), pov);
        if (PM.isAppLockedForSnoop(m, state, pov, 'chats', { device: dev })) return true;
    }
    if (SNOOP_BLOCKED_PHX.has(phx)) {
        if (phx === 'send' || phx === 'call' || phx === 'post') {
            const bid = cleanId(d.busyId, 96) || cleanId(d.id, 96) || cleanId(d.cid, 96) || cleanId(d.app, 96) || phx;
            PAA.postBusy(ah, state.chatEpoch, phx, bid, false, 'Unavailable while snooping.', { op: phx, snap: PAA.capturePop(ah, pov) });
        }
        return true;
    }
    if (phx === 'app') {
        const appId = AB.normalizeAppId(d.appId);
        const reqId = d.kind === 'rpc' && typeof d.requestId === 'string' ? d.requestId.slice(0, 80) : '';
        const denyRpc = (code, error) => {
            if (reqId && appId) h.postToPop({ phxAppRes: true, appId, requestId: reqId, ok: false, code, error });
        };
        const dev = PSH.getDeviceStateWith(h.shellHost(), pov);
        if (appId && PM.isAppLockedForSnoop(m, state, pov, appId, { device: dev })) {
            denyRpc('locked', 'Unlock this app first.');
            return true;
        }
        if (SNOOP_BLOCKED_APP_KINDS.has(d.kind)) {
            denyRpc('snooping', 'Unavailable while snooping.');
            return true;
        }
        if (d.kind === 'rpc') {
            const method = typeof d.method === 'string' ? d.method.slice(0, 80) : '';
            if (!AB.isReadOnlyBridgeMethod(method) || method === 'images.pick') {
                denyRpc('snooping', 'Action unavailable while snooping.');
                return true;
            }
            if (method.startsWith('wallet.') && PM.isAppLockedForSnoop(m, state, pov, 'wallet', { device: dev })) {
                denyRpc('locked', 'Unlock Wallet first.');
                return true;
            }
            if (method.startsWith('images.') && isGalleryLockedForSnoop(h, m, state, pov, dev)) {
                denyRpc('locked', 'Unlock Gallery first.');
                return true;
            }
        }
    }
    return false;
}

/* ------------------------------------------------------------------ Alerts & Alarms */

function expandRuleAlertTargets(h, m, r) {
    const t = r.then || {};
    const neverNet = typeof t.neverNet === 'string' ? t.neverNet.trim() : '';
    const neverRaw = [
        ...(Array.isArray(t.never) ? t.never : []),
        ...(neverNet ? ['net:' + neverNet] : []),
    ];
    const neverSet = new Set(neverRaw.length ? h.expandTargets(neverRaw).ids.map(safeOwnerId).filter(Boolean) : []);
    let scoped = false;
    let raw = [];
    const hasSendTo = Array.isArray(t.sendTo) && t.sendTo.length > 0;
    const sendNet = typeof t.sendToNet === 'string' ? t.sendToNet.trim() : '';
    if (hasSendTo || sendNet) {
        scoped = true;
        raw = h.expandTargets([
            ...(hasSendTo ? t.sendTo : []),
            ...(sendNet ? ['net:' + sendNet] : []),
        ]).ids;
    } else if (t.who === 'picked' && Array.isArray(t.whoIds) && t.whoIds.length) {
        scoped = true;
        raw = h.expandTargets(t.whoIds).ids;
    } else if (r.scope && r.scope.kind && r.scope.kind !== 'chat') {
        scoped = true;
        raw = scopeIds(r, m.cast || {});
    }
    if (!scoped && neverSet.size) {
        scoped = true;
        raw = Object.keys(m.cast || {}).filter(id => {
            const c = m.cast[id];
            return isPlain(c) && !c.pending && c.hasPhone !== false;
        });
    }
    const targets = [...new Set(raw.map(safeOwnerId).filter(id => id && !neverSet.has(id)))];
    if (scoped && !targets.length) return null; // Fail closed: never widen to broadcast-to-all.
    return targets;
}

/** Execute a `then.action === 'alert'` rule with zero AI calls. */
export function runRuleAlert(h, r, { pov = '', appId = '' } = {}) {
    const m = h.mem();
    if (!m || !isPlain(r) || !isPlain(r.then) || appId || AB.appSourceIdOf(r)) return false;
    const targets = expandRuleAlertTargets(h, m, r);
    if (targets === null) return false;
    const c = h.ctx();
    const vars = { pov: pov ? h.nameOf(pov) : '', user: c.name1, char: c.name2 };
    const rawTitle = scalarText(r.then.alertTitle);
    const rawText = scalarText(r.then.text);
    const t = Object.assign({}, safeCopyPlain(r.then), {
        alertTitle: rawTitle ? fillTemplate(rawTitle, vars) : '',
        text: rawText ? fillTemplate(rawText, vars) : '',
    });
    const row = PM.createAlertFromRule(m, Object.assign({}, safeCopyPlain(r), { then: t }), { clock: m.clock, targets });
    if (!row) return false;
    if (!row.hideFromMe && !h.hasPublicSpoiler(m, `${row.title}\n${row.body}`)) {
        toastSafe('info', row.title || row.body, '🚨 Phone Sim alert', { timeOut: 3500 });
    }
    h.rebuildEngine();
    h.refreshPopout();
    return true;
}

/** True when a non-app event (or batched item) carries an enabled broadcast alert payload. */
export function hasEventAlert(ev, isAppEv = false) {
    if (!isPlain(ev) || isAppEv) return false;
    const list = Array.isArray(ev.batchOf) && ev.batchOf.length ? ev.batchOf : [ev];
    return list.some(one => {
        if (!isPlain(one) || !isPlain(one.alert) || AB.appSourceIdOf(one)) return false;
        if (one.alert.enabled === false) return false;
        const hasText = !!(scalarText(one.alert.title).trim() || scalarText(one.alert.body).trim());
        if (hasText) return one.alert.enabled === undefined || !!one.alert.enabled;
        // Mirrors PM.createAlertFromEvent: blank title/body falls back to ev.name when explicitly enabled.
        return one.alert.enabled === true && !!cleanLine(stripHiddenTags(scalarText(one.name)), 120);
    });
}

/** Create broadcast alerts from `ev.alert` (including batched events). Returns created alert IDs. */
export function createEventAlerts(h, m, ev, { isAppEv = false, safeTgIds = [], quiet = false } = {}) {
    if (!m || !isPlain(ev) || isAppEv) return [];
    const created = [];
    const list = Array.isArray(ev.batchOf) && ev.batchOf.length ? ev.batchOf : [ev];
    for (const one of list) {
        if (!isPlain(one) || !isPlain(one.alert) || AB.appSourceIdOf(one)) continue;
        const isPriv = one.reach === 'private';
        const hasAlertTg = Array.isArray(one.alert.targets) && one.alert.targets.length > 0;
        const alertNet = typeof one.alert.sendToNet === 'string' ? one.alert.sendToNet.trim() : '';
        const scoped = isPriv || hasAlertTg || !!alertNet;
        const alertTgRaw = (hasAlertTg || alertNet)
            ? h.expandTargets([
                ...(hasAlertTg ? one.alert.targets : []),
                ...(alertNet ? ['net:' + alertNet] : []),
            ]).ids.map(safeOwnerId).filter(Boolean)
            : [];
        let rawTg;
        if (isPriv) {
            const privRaw = (one === ev ? safeTgIds : h.expandTargets(one.targets || []).ids).map(safeOwnerId).filter(Boolean);
            if (hasAlertTg || alertNet) {
                const allow = new Set(alertTgRaw);
                rawTg = privRaw.filter(id => allow.has(id));
            } else {
                rawTg = privRaw;
            }
        } else {
            rawTg = alertTgRaw;
        }
        const neverNet = typeof one.alert.neverNet === 'string' ? one.alert.neverNet.trim() : '';
        const neverRaw = [
            ...(Array.isArray(one.alert.never) ? one.alert.never : []),
            ...(neverNet ? ['net:' + neverNet] : []),
        ];
        const neverSet = new Set(neverRaw.length ? h.expandTargets(neverRaw).ids.map(safeOwnerId).filter(Boolean) : []);
        let targets = [...new Set(rawTg.map(safeOwnerId).filter(id => id && !neverSet.has(id)))];
        if (!scoped && neverSet.size) {
            targets = [...new Set(Object.keys(m.cast || {})
                .filter(id => isPlain(m.cast[id]) && !m.cast[id].pending && m.cast[id].hasPhone !== false)
                .map(safeOwnerId)
                .filter(id => id && !neverSet.has(id)))];
            if (!targets.length) continue;
        }
        if (scoped && !targets.length) continue;
        const row = PM.createAlertFromEvent(m, one, { clock: m.clock, targets });
        if (row && row.id) {
            created.push(row.id);
            if (!quiet && !row.hideFromMe && !h.hasPublicSpoiler(m, `${row.title}\n${row.body}`)) {
                toastSafe('info', row.title || row.body, '🚨 Phone Sim alert', { timeOut: 3500 });
            }
        }
    }
    return created;
}

/** Sync severe weather advisories into broadcast alerts (strictly opt-in via `autoWeatherAlerts === true`). */
export function syncWeatherAlerts(h, m, model = null, opts = {}) {
    if (!m) return { created: [], deactivated: [], skipped: 'none' };
    const o = isPlain(opts) ? opts : {};
    const autoOn = o.autoWeatherAlerts !== undefined
        ? o.autoWeatherAlerts === true
        : (h.S().weather?.autoWeatherAlerts === true);
    if (autoOn !== true) return { created: [], deactivated: [], skipped: 'disabled' };
    const hasSpoiler = typeof o.hasSpoiler === 'function' ? o.hasSpoiler : (t => h.hasPublicSpoiler(m, t));
    const baseOpts = {
        autoWeatherAlerts: true,
        hasSpoiler,
        clock: o.clock || m.clock,
    };
    if (Array.isArray(o.severities)) baseOpts.severities = o.severities;
    if (typeof o.issuer === 'string' && o.issuer) baseOpts.issuer = o.issuer;
    if (typeof o.area === 'string' && o.area) baseOpts.area = o.area;
    const models = [];
    if (isPlain(model)) {
        models.push({ model, area: baseOpts.area || '' });
    } else {
        const main = h.weatherModel();
        if (isPlain(main)) models.push({ model: main, area: '' });
        const areaDays = m.weather && isPlain(m.weather.areaDays) ? m.weather.areaDays : null;
        if (areaDays) {
            for (const area of Object.keys(areaDays)) {
                if (!isSafeKey(area) || !area.trim()) continue;
                const am = h.weatherModel({ area });
                if (isPlain(am)) models.push({ model: am, area });
            }
        }
    }
    if (!models.length) return { created: [], deactivated: [], skipped: 'none' };
    const created = [];
    const deactivated = [];
    let allSkipped = true;
    let lastSkipped = '';
    for (const entry of models) {
        const res = PM.syncWeatherAdvisoryAlerts(m, entry.model, entry.area ? Object.assign({}, baseOpts, { area: entry.area }) : baseOpts);
        const gotCreated = res && Array.isArray(res.created) && res.created.length > 0;
        const gotDeact = res && Array.isArray(res.deactivated) && res.deactivated.length > 0;
        if (gotCreated) created.push(...res.created);
        if (gotDeact) deactivated.push(...res.deactivated);
        if (gotCreated || gotDeact || !(res && res.skipped)) {
            allSkipped = false;
        } else {
            lastSkipped = res.skipped;
        }
    }
    return { created, deactivated, skipped: allSkipped ? (lastSkipped || 'none') : '' };
}

/** Check due story-time alarms for one phone or every phone with `clock` enabled (0-token, idempotent). */
export function checkAllDueAlarms(h, { ownerId = '', clock = null, save = false, now = undefined } = {}) {
    const m = h.mem();
    if (!m || !isPlain(m.extraApps)) return [];
    const ah = h.appHost();
    const state = h.state;
    const ck = isPlain(clock) ? clock : m.clock;
    if (!isPlain(ck) || !ck.time) return [];
    const ids = ownerId ? [safeOwnerId(ownerId)].filter(Boolean) : Object.keys(m.extraApps).filter(k => isSafeKey(k));
    const fired = [];
    const snoopTarget = state && state.pop && state.pop.snooping === true ? safeOwnerId(state.pop.pov) : '';
    for (const oid of ids) {
        if (!hasOwn(m.extraApps, oid)) continue;
        if (!PEA.isOptInAppEnabled('clock', ah, oid)) continue;
        const snooping = !!(snoopTarget && snoopTarget === oid && PM.isSnoopLeaveNoTrace(state, oid));
        const res = PEA.checkDueAlarms(m, oid, ck, now !== undefined ? { snooping, now, host: ah } : { snooping, host: ah });
        if (Array.isArray(res) && res.length) {
            for (const a of res) fired.push(Object.assign({ ownerId: oid }, a));
        }
    }
    if (fired.length && save) h.saveMemory();
    return fired;
}

/* ------------------------------------------------------------------ Extra App Fill & Kit Fills */

export function extraKitFillHint(kit) {
    if (kit === 'bookings') {
        return '\nNOTE: Public catalog fill — return "services" only and leave "bookings": [] (reservations are per-owner).';
    }
    return '';
}

/** Spoiler-filtered, capped merge for `wiki`, `tracker`, and `bookings` kit AI fills. */
export function mergeExtraKitFill(kit, data, j, { hasSpoiler = null, when = '' } = {}) {
    if (!isPlain(data) || !isPlain(j)) return 0;
    const stripLine = (v, max) => cleanLine(stripHiddenTags(scalarText(v)), max);
    const stripBody = (v, max) => cleanText(stripHiddenTags(scalarText(v)), max);
    const lowerKey = v => scalarText(v).trim().toLowerCase();
    const safePair = (rawVals, cleanVals) => {
        if (typeof hasSpoiler !== 'function') return true;
        const rawJoined = rawVals.map(scalarText).filter(Boolean).join('\n');
        if (rawJoined && hasSpoiler(rawJoined)) return false;
        const flatJoined = rawJoined ? flattenHiddenTags(rawJoined) : '';
        if (flatJoined && flatJoined !== rawJoined && hasSpoiler(flatJoined)) return false;
        const cleanJoined = cleanVals.filter(Boolean).join('\n');
        if (cleanJoined && cleanJoined !== rawJoined && cleanJoined !== flatJoined && hasSpoiler(cleanJoined)) return false;
        return true;
    };
    let added = 0;
    if (kit === 'wiki') {
        data.categories = Array.isArray(data.categories) ? data.categories.map(x => stripLine(x, 48)).filter(Boolean) : [];
        const catSeen = new Set(data.categories.map(x => x.toLowerCase()));
        for (const raw of (Array.isArray(j.categories) ? j.categories.slice(0, 24) : [])) {
            const cat = stripLine(raw, 48);
            if (!cat || catSeen.has(cat.toLowerCase()) || !safePair([raw], [cat])) continue;
            catSeen.add(cat.toLowerCase());
            data.categories.push(cat);
        }
        data.categories = data.categories.slice(0, 24);
        data.entries = Array.isArray(data.entries) ? data.entries.filter(isPlain) : [];
        const idSeen = new Set(data.entries.map(e => lowerKey(e.id)).filter(Boolean));
        const titleSeen = new Set(data.entries.map(e => lowerKey(scalarText(e.title) || e.name)).filter(Boolean));
        for (const raw of (Array.isArray(j.entries) ? j.entries.slice(0, 30) : [])) {
            if (!isPlain(raw)) continue;
            const title = stripLine(scalarText(raw.title) || raw.name, 120);
            if (!title || titleSeen.has(title.toLowerCase())) continue;
            const cat = stripLine(scalarText(raw.cat) || raw.category, 48);
            const meta = stripLine(scalarText(raw.meta) || scalarText(raw.price) || raw.hours, 80);
            const body = stripBody(scalarText(raw.body) || raw.desc, 2000);
            const summary = stripLine(scalarText(raw.summary) || body, 140);
            const emoji = stripLine(raw.emoji, 16);
            const rawWhen = stripLine(raw.when, 40);
            const rawTags = Array.isArray(raw.tags) ? raw.tags.slice(0, 24) : [];
            const tags = [...new Set(rawTags.map(t => cleanLine(stripLine(t, 40).replace(/^#+/, ''), 24)).filter(Boolean))].slice(0, 6);
            let id = cleanId(stripHiddenTags(scalarText(raw.id)), 64) || slug(title) || makeUid('wk');
            if (isBadKey(id) || idSeen.has(id.toLowerCase())) id = makeUid('wk');
            if (!safePair(
                [raw.id, raw.title, raw.name, raw.cat, raw.category, raw.meta, raw.price, raw.hours, raw.summary, raw.body, raw.desc, raw.emoji, raw.when, ...rawTags],
                [id, title, cat, meta, summary, body, emoji, rawWhen, tags.join(' ')],
            )) continue;
            idSeen.add(id.toLowerCase());
            titleSeen.add(title.toLowerCase());
            data.entries.push(Object.assign({ id, title, cat, meta, summary, body, tags, when: rawWhen || when }, emoji ? { emoji } : {}));
            added++;
        }
        data.entries = data.entries.slice(-200);
        return added;
    }
    if (kit === 'tracker') {
        data.meters = Array.isArray(data.meters) ? data.meters.filter(isPlain).slice(0, 24) : [];
        const idSeen = new Set(data.meters.map(x => lowerKey(x.id)).filter(Boolean));
        for (const raw of (Array.isArray(j.meters) ? j.meters.slice(0, 24) : [])) {
            if (data.meters.length >= 24) break;
            if (!isPlain(raw)) continue;
            const label = stripLine(scalarText(raw.label) || raw.name, 60);
            if (!label) continue;
            let id = cleanId(stripHiddenTags(scalarText(raw.id)), 48) || slug(label) || makeUid('m');
            if (isBadKey(id)) id = makeUid('m');
            if (idSeen.has(id.toLowerCase())) continue;
            const unit = stripLine(raw.unit, 16);
            const status = stripLine(raw.status, 32);
            if (!safePair([raw.id, raw.label, raw.name, raw.unit, raw.status], [id, label, unit, status])) continue;
            const mn = Math.max(-1e6, Math.min(1e6 - 1, strictNum(raw.min, 0)));
            const mx = Math.max(mn + 1, Math.min(1e6, strictNum(raw.max, 100)));
            const value = Math.max(mn, Math.min(mx, Math.round(strictNum(raw.value, mn) * 100) / 100));
            const step = Math.max(1, Math.min(mx - mn, Math.round(strictNum(raw.step, 5))));
            const rawCol = stripLine(raw.color, 16).toLowerCase();
            const color = (METER_COLORS.has(rawCol) || HEX_COLOR_RE.test(rawCol)) ? rawCol : 'accent';
            idSeen.add(id.toLowerCase());
            data.meters.push({ id, label, value, min: mn, max: mx, step, unit, color, status, invert: raw.invert === true });
            added++;
        }
        data.logs = Array.isArray(data.logs) ? data.logs.filter(isPlain) : [];
        for (const raw of (Array.isArray(j.logs) ? j.logs.slice(0, 20) : [])) {
            if (!isPlain(raw)) continue;
            const text = stripLine(raw.text, 300);
            const tag = stripLine(raw.tag, 32);
            const rawWhen = stripLine(raw.when, 40);
            if (!text || !safePair([raw.tag, raw.text, raw.when], [tag, text, rawWhen])) continue;
            data.logs.push({ id: makeUid('lg'), by: '', text, tag, when: rawWhen || when });
            added++;
        }
        data.logs = data.logs.slice(-120);
        return added;
    }
    if (kit === 'bookings') {
        data.services = Array.isArray(data.services) ? data.services.filter(isPlain) : [];
        const idSeen = new Set(data.services.map(s => lowerKey(s.id)).filter(Boolean));
        const titleSeen = new Set(data.services.map(s => lowerKey(scalarText(s.title) || s.name)).filter(Boolean));
        for (const raw of (Array.isArray(j.services) ? j.services.slice(0, 24) : [])) {
            if (!isPlain(raw)) continue;
            const title = stripLine(scalarText(raw.title) || raw.name, 80);
            if (!title || titleSeen.has(title.toLowerCase())) continue;
            const desc = stripLine(raw.desc, 240);
            const location = stripLine(raw.location, 80);
            const emoji = stripLine(raw.emoji, 16);
            const rawSlots = Array.isArray(raw.slots) ? raw.slots.slice(0, 24) : [];
            const slots = [...new Set(rawSlots.map(x => stripLine(x, 20)).filter(Boolean))].slice(0, 12);
            let id = cleanId(stripHiddenTags(scalarText(raw.id)), 64) || slug(title) || makeUid('sv');
            if (isBadKey(id) || idSeen.has(id.toLowerCase())) id = makeUid('sv');
            if (!safePair(
                [raw.id, raw.title, raw.name, raw.desc, raw.location, raw.emoji, ...rawSlots],
                [id, title, desc, location, emoji, slots.join(' ')],
            )) continue;
            const pNum = strictNum(raw.price, null);
            const row = { id, title, desc, location, slots };
            if (pNum !== null && pNum >= 0) row.price = Math.min(1e9, Math.round(pNum * 100) / 100);
            if (emoji) row.emoji = emoji;
            idSeen.add(id.toLowerCase());
            titleSeen.add(title.toLowerCase());
            data.services.push(row);
            added++;
        }
        data.services = data.services.slice(-60);
        // Reservations are per-owner (b.by === ownerId); public fillApp populates services only.
        data.bookings = Array.isArray(data.bookings) ? data.bookings.filter(isPlain) : [];
        return added;
    }
    return 0;
}

/** Optional AI fill for `wallet`, `maps`, `voicememos`, and `music` (strictly rejects `clock`). */
export async function fillExtraAppWith(h, appId, opts = {}) {
    const id = typeof appId === 'string' ? appId.trim().toLowerCase() : '';
    if (id === 'clock') return { ok: false, added: 0, error: 'Clock is a zero-token app and does not support AI fill.' };
    const spec = PEA.OPT_IN_APPS.find(a => a.id === id);
    if (!spec || !spec.fillable) return { ok: false, added: 0, error: 'This app does not support AI fill.' };
    const o = safeCopyDefined(opts);
    const m = h.mem();
    const s = h.S();
    const state = h.state;
    const epoch = state.chatEpoch;
    if (!m) return { ok: false, added: 0, error: 'No active chat.' };
    if (!s.ai || !s.ai.enabled) return { ok: false, added: 0, error: 'Phone AI is turned off.' };
    if (PAA.isSnooping(state)) return { ok: false, added: 0, error: 'AI fill is unavailable while snooping.' };
    const ah = h.appHost();
    const findCastKey = raw => {
        if (typeof raw !== 'string' || !isPlain(m.cast)) return '';
        const trimmed = raw.trim();
        if (!trimmed || !isSafeKey(trimmed, 120)) return '';
        const oid = safeOwnerId(trimmed);
        if (!oid) return '';
        if (hasOwn(m.cast, trimmed) && isPlain(m.cast[trimmed])) return trimmed;
        if (hasOwn(m.cast, oid) && isPlain(m.cast[oid])) return oid;
        for (const k of Object.keys(m.cast)) {
            if (!isSafeKey(k, 120) || !isPlain(m.cast[k])) continue;
            if (safeOwnerId(k) === oid) return k;
        }
        return '';
    };
    const eligibleFallbackKey = raw => {
        const ck = findCastKey(raw);
        if (!ck) return '';
        const c = m.cast[ck];
        if (c.hasPhone === false || c.pending || c.hideFromMe || c.kind === 'mystery' || c.kind === 'entity') return '';
        if (isPlain(c.mystery) && c.mystery.hideFromMe === true) return '';
        return ck;
    };
    const hasExplicitPov = (o.pov !== undefined && o.pov !== null && o.pov !== '')
        || (o.ownerId !== undefined && o.ownerId !== null && o.ownerId !== '');
    let castKey = '';
    if (hasExplicitPov) {
        const rawPov = (o.pov !== undefined && o.pov !== null && o.pov !== '') ? o.pov : o.ownerId;
        castKey = typeof rawPov === 'string' ? findCastKey(rawPov) : '';
        if (!castKey) return { ok: false, added: 0, error: 'Unknown phone owner.' };
    } else {
        const popCk = findCastKey(state.pop && state.pop.pov);
        if (popCk && (o.allowDisabled === true || PEA.isOptInAppEnabled(id, ah, safeOwnerId(popCk)))) {
            castKey = popCk;
        } else {
            const fbCk = eligibleFallbackKey(h.defaultPov());
            if (fbCk && (o.allowDisabled === true || PEA.isOptInAppEnabled(id, ah, safeOwnerId(fbCk)))) {
                castKey = fbCk;
            } else if (isPlain(m.cast)) {
                for (const cid of Object.keys(m.cast)) {
                    const ck = eligibleFallbackKey(cid);
                    if (ck && (o.allowDisabled === true || PEA.isOptInAppEnabled(id, ah, safeOwnerId(ck)))) { castKey = ck; break; }
                }
            }
            if (!castKey && popCk) castKey = popCk;
        }
    }
    const pov = castKey ? safeOwnerId(castKey) : '';
    if (!pov) return { ok: false, added: 0, error: 'No active phone.' };
    if (o.allowDisabled !== true && (!PEA.isOptInAppEnabled(id, ah, pov) || !h.appEnabled(id))) {
        return { ok: false, added: 0, error: `${spec.label} is not enabled for this phone.` };
    }
    const isPublic = isPublicExtraFill(id, o);
    const shared = (id === 'maps' || id === 'music') && o.shared === true;
    const surf = PEA.seedSurfaceForExtraApp(id);
    const seed = surf ? h.questSeed(surf, {
        targets: isPublic ? [] : [castKey],
        pov: isPublic ? '' : castKey,
        isPublic,
        places: isPublic ? h.castAreas() : h.charPlaces([castKey]),
        location: h.currentLocation(),
    }) : NOOP_SEED;
    try {
        const worldText = h.worldFor('apps', { includeHidden: !isPublic, rawHidden: false });
        const spPre = isPublic ? (t => PAA.hasPublicPostSpoiler(ah, m, t)) : (t => PAA.hasAudienceSpoiler(ah, m, [castKey], t));
        const prompt = PEA.buildExtraAppFillPrompt(id, {
            host: ah, m, pov, hint: o.hint || o.request || '',
            seedBlock: seed.text, worldText, count: o.count,
            shared, hasSpoiler: spPre,
        });
        if (!prompt) return { ok: false, added: 0, error: 'This app does not support AI fill.' };
        const voiceOpts = PEA.extraAppVoiceOpts(id, { isPublic });
        const raw = await h.callPhoneAI({ system: prompt.system, user: prompt.user }, s, {
            maxTokens: prompt.maxTokens, kind: 'appfill', label: `${id} fill`,
            manual: o.manual !== false, isPublic, noPsyche: true, noPhotos: true,
            ids: id === 'music' ? undefined : (isPublic ? [] : [castKey]),
            viewer: isPublic ? [] : [castKey],
            audience: isPublic ? [] : [castKey], pov: isPublic ? undefined : castKey,
            psycheOnly: !isPublic && id === 'voicememos',
            voiceChannel: voiceOpts.voiceChannel,
            noVoiceGuidance: voiceOpts.noVoiceGuidance,
        });
        if (epoch !== state.chatEpoch || h.mem() !== m) return { ok: false, added: 0, aborted: true, error: 'Chat changed.' };
        if (PAA.isSnooping(state)) return { ok: false, added: 0, aborted: true, error: 'AI fill is unavailable while snooping.' };
        if (!isPlain(m.cast) || !hasOwn(m.cast, castKey) || !isPlain(m.cast[castKey])) return { ok: false, added: 0, aborted: true, error: 'Phone owner no longer exists.' };
        const ahPost = h.appHost();
        if (o.allowDisabled !== true && (!PEA.isOptInAppEnabled(id, ahPost, pov) || !h.appEnabled(id))) {
            return { ok: false, added: 0, aborted: true, error: `${spec.label} is not enabled for this phone.` };
        }
        const parsed = h.parseJsonLoose(raw);
        const sp = isPublic ? (t => PAA.hasPublicPostSpoiler(ahPost, m, t)) : (t => PAA.hasAudienceSpoiler(ahPost, m, [castKey], t));
        const res = PEA.applyExtraAppFill(ahPost, id, pov, parsed, { hasSpoiler: sp, shared, epoch });
        if (res.ok && (res.added > 0 || res.changed === true)) {
            if (res.added > 0) seed.done(parsed);
            h.saveMemory();
            h.rebuildEngine();
            if (o.refresh !== false) h.refreshPopout();
        }
        return res;
    } catch (err) {
        if (epoch !== state.chatEpoch || h.mem() !== m) return { ok: false, added: 0, aborted: true, error: 'Chat changed.' };
        const msg = h.redactSecrets(String((err && err.message) || err), s);
        return { ok: false, added: 0, error: cleanLine(msg, 200) || 'AI fill failed.' };
    } finally {
        seed.release();
    }
}

/* ------------------------------------------------------------------ Burners */

/** Resolve an explicit or currently selected burner identity for an outgoing channel. */
export function resolveOutgoingBurner(h, pov, channel, explicitBurnerId) {
    if (explicitBurnerId === '' || explicitBurnerId === false || explicitBurnerId === null) {
        return { use: false, ok: true, ident: null };
    }
    const m = h.mem();
    let bid = '';
    if (explicitBurnerId !== undefined) {
        if (typeof explicitBurnerId !== 'string' || !explicitBurnerId.trim()) {
            return { use: true, ok: false, ident: null, error: 'Invalid burner.' };
        }
        bid = explicitBurnerId.trim();
    } else {
        bid = PM.getSelectedBurnerId(h.state, pov, m);
        if (!bid) return { use: false, ok: true, ident: null };
    }
    const ident = PM.resolveBurnerIdentity(m, pov, bid, { channel, snooping: PAA.isSnooping(h.state) });
    if (!ident || !ident.ok) return { use: true, ok: false, ident: null, error: (ident && ident.error) || 'Burner unavailable.' };
    return { use: true, ok: true, ident };
}

/** Re-verify a previously resolved burner identity after an async boundary. */
export function recheckBurner(h, pov, channel, ident) {
    if (!ident) return true;
    const r = resolveOutgoingBurner(h, pov, channel, ident.id);
    if (!r.ok || !r.ident || r.ident.handle !== ident.handle) return false;
    if (channel === 'phone' && (r.ident.number || '') !== (ident.number || '')) return false;
    return true;
}

export function burnerTagOf(ident) {
    return cleanLine(scalarText(ident && ident.handle).replace(/[\[\]:*,+\r\n]+/g, ' '), 40) || 'unknown';
}

export function burnerHeaderFor(ident, th, others) {
    const tag = burnerTagOf(ident);
    const peer = safeOwnerId(others && others[0]);
    if (!peer) return '';
    if (th && th.chat && th.chat.kind === 'group') {
        const g = String(th.chat.title || '').replace(/[:\[\]\r\n]+/g, ' ').trim();
        if (g) return `[[PHONE:${peer.toUpperCase()}:GROUP=${g}]]`;
    }
    return `[[PHONE:${peer.toUpperCase()}:WITH=${tag}]]`;
}

export function burnerStory(ident, storyText, knowers, kind, minor = false) {
    const res = PM.applyBurnerToPost({}, ident, { storyText, knowers, kind, minor });
    return res ? res.story : null;
}

/** Publish a public social post under a burner identity without ever recording `ownerId`. */
export function publishBurnerSocial(h, pov, appKey, draft, ident) {
    const m = h.mem();
    const ah = h.appHost();
    const oid = safeOwnerId(pov);
    if (!m || !oid || !appKey || !isPlain(draft) || !ident) return null;
    if (draft.text && PAA.hasPublicPostSpoiler(ah, m, draft.text)) return null;
    if (draft.img && !PAA.canViewerSeeImg(ah, draft.img, oid, { isPublic: true, asSender: true })) return null;
    const cm = PI.clockMeta(m.clock);
    const id = cleanId(draft.id || draft.postId, 64) || makeUid('soc');
    const storyText = `${ident.handle} posted on social media: "${draft.text}"${draft.img ? ' (with a photo)' : ''}.`;
    const applied = PM.applyBurnerToPost(draft, ident, { storyText, knowers: ['public'], kind: 'post', minor: false });
    if (!applied || !applied.item) return null;
    const row = Object.assign(applied.item, {
        id,
        postId: cleanId(draft.postId, 64) || id,
        day: draft.day != null ? draft.day : cm.day,
        date: draft.date || cm.date || undefined,
        time: draft.time || cm.time || undefined,
        storyMin: draft.storyMin != null ? draft.storyMin : cm.storyMin,
        at: draft.at || cm.at,
        turn: m.turn || 0,
    });
    if (Array.isArray(row.comments)) {
        row.comments = row.comments
            .filter(c => isPlain(c) && (typeof c.text === 'string' || (typeof c.text === 'number' && Number.isFinite(c.text))))
            .map(c => Object.assign({}, safeCopyPlain(c), {
                by: cleanLine(scalarText(c.by), 60),
                text: cleanText(scalarText(c.text), 500),
            }))
            .filter(c => c.text && !PAA.hasPublicPostSpoiler(ah, m, `${c.by}\n${c.text}`));
    }
    const added = h.state.memory.addPublic(appKey, row);
    if (!Array.isArray(added) || !added.length) return null;
    if (m.publicFeeds && Array.isArray(m.publicFeeds[appKey])) {
        m.publicFeeds[appKey] = PI.sortFeedChronological(m.publicFeeds[appKey]).slice(-PI.PUBLIC_FEED_CAP);
    }
    if (applied.story) h.queueStory(applied.story);
    return row;
}

/* ------------------------------------------------------------------ Photo-Bank Callbacks */

function imageRecordToAsset(id, rec) {
    if (isPlain(rec)) {
        return {
            id,
            owner: typeof rec.owner === 'string' ? rec.owner : '',
            url: typeof rec.url === 'string' ? rec.url : '',
            share: 'private',
            kind: 'photo',
        };
    }
    if (typeof rec === 'string' && rec.trim()) {
        return { id, owner: '', url: rec.trim(), share: 'private', kind: 'photo' };
    }
    return null;
}

function resolveCallbackAsset(h, m, ref) {
    if (typeof ref !== 'string') return null;
    const raw = ref.trim();
    if (!raw) return null;
    const lib = h.state && h.state.media;
    if (lib && typeof lib.resolve === 'function') {
        // Propagate errors so PC's callResolveAsset marks failed: true and fails closed.
        const hit = lib.resolve(raw, { includeHidden: true });
        if (hit) return hit;
    }
    if (m && isPlain(m.images)) {
        const stripped = raw.split('?')[0].split('#')[0].trim();
        const clean = stripped.toLowerCase();
        for (const k of [raw, stripped, clean]) {
            if (!k || !isSafeKey(k) || !hasOwn(m.images, k)) continue;
            const found = imageRecordToAsset(clean || k, m.images[k]);
            if (found) return found;
        }
        if (clean && isSafeKey(clean)) {
            for (const k of Object.keys(m.images)) {
                if (!isSafeKey(k) || k.trim().toLowerCase() !== clean) continue;
                const found = imageRecordToAsset(clean, m.images[k]);
                if (found) return found;
            }
        }
    }
    return null;
}

export function callbackBaseOpts(h, extra = {}) {
    const m = h.mem();
    const s = h.S();
    const o = safeCopyDefined(extra);
    const items = Array.isArray(h.state?.media?.items) ? h.state.media.items : [];
    const neverMap = o.neverMap != null ? o.neverMap : h.photoNeverMap();
    const uses = o.uses != null ? o.uses : h.photoUses();
    const base = {
        m,
        items,
        turn: (m && m.turn) || 0,
        settings: s && s.photos ? s.photos.callbacks : undefined,
        neverMap,
        uses,
        pictureGate: (it, viewer, purpose, go) => h.pictureGate(it, viewer, purpose || 'ai', go || {}),
        requireGate: true,
        noPhoneContent: id => !!(h.state?.memory && h.state.memory.noPhoneContent(id)),
        hasSpoiler: (t, it) => !!(m && h.containsHiddenSpoiler(m, t, { aboutIds: it ? h.assetAboutIds(m, it) : [], includeSecretNames: false })),
        containsArcPremise: PI.containsArcPremise,
        resolveId: v => (h.state?.memory && typeof h.state.memory.resolveId === 'function' ? h.state.memory.resolveId(v) : '') || AM.resolveCharRef(m, v) || '',
        resolveAsset: ref => resolveCallbackAsset(h, m, ref),
        nameOf: h.nameOf,
    };
    const merged = Object.assign(base, o);
    if (merged.neverMap == null) merged.neverMap = neverMap;
    if (merged.uses == null) merged.uses = uses;
    merged.requireGate = true;
    return merged;
}

export function surfaceKeyForThread(th, fallback = '') {
    if (th && th.chat && th.chat.kind === 'group') {
        const nm = norm(th.chat.title || (th.ckey ? String(th.ckey).replace(/^G:/, '') : '') || 'group');
        return nm ? `group:G:${nm}` : fallback;
    }
    if (th && typeof th.ckey === 'string' && th.ckey.startsWith('D:')) {
        return `dm:${th.ckey.slice(2)}`;
    }
    return fallback;
}

export function groupSurfaceKey(name) {
    const nm = norm(name || '');
    return nm ? `group:G:${nm}` : '';
}

function preRollCallback(cfg, { force, maxChance, rng }) {
    if (force) return { ok: true, rng };
    if (!cfg.enabled || !(maxChance > 0)) return { ok: false, rng };
    const firstRoll = rng();
    if (typeof firstRoll !== 'number' || !Number.isFinite(firstRoll) || !(firstRoll >= 0 && firstRoll < maxChance)) {
        return { ok: false, rng };
    }
    // Replay the pre-roll sample as rollCallbackPrompt's own chance draw so RNG semantics match.
    let used = false;
    return { ok: true, rng: () => { if (!used) { used = true; return firstRoll; } return rng(); } };
}

/** Roll an optional 0-extra-call photo callback nudge for `callPhoneAI`. */
export function rollCallbackForCall(h, kind, o, isPub) {
    if (!CALLBACK_CALL_KINDS.has(kind) || !o || o.noPhotos || o.noCallbacks) return '';
    const m = h.mem();
    const s = h.S();
    if (!m || !s || !s.photos || s.photos.offerToAI === false) return '';
    const items = h.state?.media?.items;
    if (!Array.isArray(items) || !items.length) return '';
    const extra = safeCopyDefined(o.callbackOpts);
    const cfg = PC.normalizeCallbackSettings(extra.settings !== undefined ? extra.settings : s.photos.callbacks);
    const effPub = !!(isPub || o.mayPublish || extra.isPublic === true);
    const force = extra.force === true;
    const maxChance = (effPub || extra.mode === 'social')
        ? cfg.socialChance
        : (extra.mode === 'group' ? cfg.groupChance : (extra.mode === 'dm' ? cfg.dmChance : Math.max(cfg.dmChance, cfg.groupChance)));
    const baseRng = typeof extra.rng === 'function' ? extra.rng : (typeof o.callbackRng === 'function' ? o.callbackRng : Math.random);
    const pre = preRollCallback(cfg, { force, maxChance, rng: baseRng });
    if (!pre.ok) return '';
    const toArr = v => (v === 'public' || v == null ? [] : (Array.isArray(v) ? v : [v])).filter(x => typeof x === 'string' && x.trim());
    const senders = extra.senders || (toArr(o.viewer).length ? toArr(o.viewer) : (toArr(o.ids).length ? toArr(o.ids) : toArr(o.pov)));
    const audience = extra.audience !== undefined ? extra.audience : (effPub ? [] : toArr(o.audience));
    let surface = extra.surface || '';
    if (!surface) {
        const sorted = [...new Set(senders.map(safeOwnerId).filter(Boolean))].sort();
        if (kind === 'offscreen-life' && sorted.length) surface = `offlife:${sorted.join('+')}`;
        else if ((kind === 'outreach' || kind === 'presence') && sorted.length) surface = `outreach:${sorted.join('+')}`;
    }
    const res = PC.rollCallbackPrompt(callbackBaseOpts(h, Object.assign({
        senders,
        audience,
        eventId: o.eventId,
        eventIds: o.eventIds,
        surface: surface || undefined,
    }, extra, {
        isPublic: effPub,
        rng: pre.rng,
    })));
    return res && res.text ? `\n\n${res.text}` : '';
}

/** Roll a photo callback nudge for `refreshSharedFeed('social')`. */
export function rollSocialCallback(h, pubIds, opts = {}) {
    const m = h.mem();
    const s = h.S();
    if (!m || !s || !s.photos || s.photos.offerToAI === false) return '';
    const items = h.state?.media?.items;
    if (!Array.isArray(items) || !items.length) return '';
    const extra = safeCopyDefined(opts);
    const cfg = PC.normalizeCallbackSettings(extra.settings !== undefined ? extra.settings : s.photos.callbacks);
    const baseRng = typeof extra.rng === 'function' ? extra.rng : Math.random;
    const pre = preRollCallback(cfg, { force: extra.force === true, maxChance: cfg.socialChance, rng: baseRng });
    if (!pre.ok) return '';
    const res = PC.rollCallbackPrompt(callbackBaseOpts(h, Object.assign({
        isPublic: true, mode: 'social', surface: 'social', senders: Array.isArray(pubIds) ? pubIds : [],
    }, extra, { rng: pre.rng })));
    return res && res.text ? `\n\n${res.text}` : '';
}

/** Resolve `[CALLBACK...]` tokens in a phone script and record cooldowns only when `record: true`. */
export function resolveScriptCallbacksWith(h, script, opts = {}) {
    if (typeof script !== 'string' || !/\[callback/i.test(script)) {
        return { script, used: [], dropped: 0 };
    }
    const m = h.mem();
    if (!m) return { script, used: [], dropped: 0 };
    const o = isPlain(opts) ? opts : {};
    const th = h.parseCached(script, o.ctxText || '', { allowEmpty: true });
    const thMembers = (th && th.chat && Array.isArray(th.chat.members))
        ? [...new Set([th.owner && th.owner.id, ...th.chat.members].filter(Boolean))]
        : [];
    const audience = Array.isArray(o.audience) ? o.audience : thMembers;
    const surface = o.surface || surfaceKeyForThread(th, '');
    const lib = typeof h.library === 'function' ? h.library() : null;
    const libGroups = lib && Array.isArray(lib.groups) ? lib.groups : [];
    const groups = Array.isArray(o.groups) ? [...o.groups, ...libGroups] : libGroups;
    const res = PC.resolveScriptCallbacks(script, callbackBaseOpts(h, {
        audience,
        groups: groups.length ? groups : undefined,
        surface: surface || undefined,
        attachStamp: o.attachStamp !== false,
        defaultSender: o.defaultSender || (th && th.owner && th.owner.id) || '',
        eventId: o.eventId,
        eventIds: o.eventIds,
        isPublic: !!o.isPublic,
        rng: typeof o.rng === 'function' ? o.rng : Math.random,
    }));
    if (o.record === true && res && Array.isArray(res.used) && res.used.length) {
        PC.recordCallbackUse(m, res.used, { turn: m.turn || 0 });
    }
    return res;
}

/** Snapshot before/after `photoCallbacks` onto an event log entry for conflict-safe `undoEvent`. */
export function recordEventCallbackUndo(log, cbBefore, m) {
    if (!isPlain(log) || !m) return;
    const cbAfter = m.photoCallbacks ? JSON.stringify(m.photoCallbacks) : null;
    if (cbAfter === cbBefore) return;
    log.prevPhotoCallbacks = cbBefore ? JSON.parse(cbBefore) : null;
    log.afterPhotoCallbacks = cbAfter ? JSON.parse(cbAfter) : null;
}

/** Restore an event's `prevPhotoCallbacks` only when no newer callback has been recorded since. */
export function restoreEventCallbackUndo(m, log) {
    if (!m || !isPlain(log) || !hasOwn(log, 'prevPhotoCallbacks')) return false;
    if (hasOwn(log, 'afterPhotoCallbacks')) {
        const curJson = JSON.stringify(PC.normalizePhotoCallbacks(m.photoCallbacks));
        const afterJson = JSON.stringify(PC.normalizePhotoCallbacks(log.afterPhotoCallbacks));
        if (curJson !== afterJson) return false;
    } else if (Array.isArray(m.eventLog)) {
        const idx = m.eventLog.findIndex(l => l && l.id === log.id);
        if (idx >= 0 && m.eventLog.slice(idx + 1).some(l => isPlain(l) && hasOwn(l, 'prevPhotoCallbacks'))) return false;
    }
    m.photoCallbacks = log.prevPhotoCallbacks ? PC.normalizePhotoCallbacks(log.prevPhotoCallbacks) : PC.emptyPhotoCallbacks();
    return true;
}

/** Lift `[SOCIAL:...]` and validate a Social feed item (including `text`/`body`/`caption`/`snippet` callbacks). */
export function validateSocialItem(h, raw, opts = {}) {
    if (!isPlain(raw)) return { item: raw, usedId: '', valid: true };
    const o = isPlain(opts) ? opts : {};
    const copy = liftPhoto(safeCopyPlain(raw));
    const hasCbText = ['text', 'body', 'caption', 'snippet'].some(f => typeof copy[f] === 'string' && /\[callback/i.test(copy[f]));
    const hasMediaField = hasOwn(copy, 'img') || hasOwn(copy, 'callback') || hasOwn(copy, 'throwback');
    if (!hasCbText && !hasMediaField) return { item: copy, usedId: '', valid: true };
    const m = h.mem();
    const s = h.S();
    const allowNewImg = o.allowNewImg !== undefined ? !!o.allowNewImg : !!(s && s.images && s.images.enabled);
    const sender = (typeof copy.by === 'string' && copy.by.trim()) ? copy.by.trim() : (o.defaultBy || '');
    const res = PC.validateSocialCallback(copy, callbackBaseOpts(h, {
        isPublic: o.isPublic !== false,
        mode: 'social',
        surface: 'social',
        sender,
        allowNewImg,
        eventId: o.eventId,
        eventIds: o.eventIds,
        uses: o.uses,
        neverMap: o.neverMap,
    }));
    const usedId = (res && res.usedId) || '';
    if (o.record === true && usedId && m) {
        PC.recordCallbackUse(m, [{ id: usedId, by: safeOwnerId(sender) || '', surface: 'social' }], { turn: m.turn || 0 });
    }
    return { item: res ? res.item : copy, usedId, valid: !!(res && res.valid) };
}

/** Validate a batch of Social feed rows and return `{ items, usedByItem }`. */
export function validateSocialBatch(h, rows, opts = {}) {
    if (!Array.isArray(rows) || !rows.length) return { items: [], usedByItem: [] };
    const shared = Object.assign({}, safeCopyDefined(opts), { record: false });
    let lazyUses = null;
    let lazyNever = null;
    const items = [];
    const usedByItem = [];
    for (const raw of rows) {
        if (!isPlain(raw)) { items.push(raw); usedByItem.push(null); continue; }
        const maybe = hasOwn(raw, 'img') || hasOwn(raw, 'callback') || hasOwn(raw, 'throwback')
            || ['text', 'body', 'caption', 'snippet'].some(k => typeof raw[k] === 'string' && /\[(?:callback|social|photo|img|image)/i.test(raw[k]));
        if (!maybe) { items.push(safeCopyPlain(raw)); usedByItem.push(null); continue; }
        if (!lazyUses) lazyUses = h.photoUses();
        if (!lazyNever) lazyNever = h.photoNeverMap();
        const r = validateSocialItem(h, raw, Object.assign({}, shared, { uses: lazyUses, neverMap: lazyNever }));
        items.push(r.item);
        usedByItem.push(r.usedId ? { id: r.usedId, by: safeOwnerId(r.item && r.item.by) || safeOwnerId(shared.defaultBy) || '', surface: 'social' } : null);
    }
    return { items, usedByItem };
}

/** Record cooldowns for validated Social rows that were actually saved (matched by `img` + `callback`). */
export function recordSavedSocialCallbacks(m, added, usedByItem) {
    if (!m || !Array.isArray(added) || !added.length || !Array.isArray(usedByItem)) return 0;
    const pool = usedByItem.filter(Boolean);
    if (!pool.length) return 0;
    const entries = [];
    for (const it of added) {
        if (!isPlain(it) || it.callback !== true || typeof it.img !== 'string') continue;
        const low = it.img.trim().toLowerCase();
        const idx = pool.findIndex(u => u && String(u.id || '').toLowerCase() === low);
        if (idx >= 0) {
            entries.push(pool[idx]);
            pool.splice(idx, 1);
        }
    }
    return entries.length ? PC.recordCallbackUse(m, entries, { turn: m.turn || 0 }) : 0;
}

/** Extract photo IDs from a parsed thread message (both `[SOCIAL:...]` and `[CALLBACK:...]`). */
export function messagePhotoRefs(msg) {
    if (!msg || typeof msg !== 'object') return [];
    const out = [];
    const seen = new Set();
    const push = (id, isCb) => {
        const k = String(id || '').trim().toLowerCase();
        if (!k || seen.has(k)) return;
        seen.add(k);
        out.push({ id: k, callback: isCb });
    };
    if (msg.kind === 'social' && msg.social && msg.social.type === 'IMAGE') {
        push(msg.social.trigger, !!(msg.callback || msg.social.callback));
    }
    if (msg.kind === 'callback') {
        const cid = (isPlain(msg.callback) && msg.callback.id) || msg.id || msg.trigger;
        if (cid) push(cid, true);
    }
    for (const field of [msg.text, msg.raw]) {
        if (typeof field !== 'string' || !/\[callback/i.test(field)) continue;
        for (const id of PC.extractCallbackIds(field)) push(id, true);
    }
    return out;
}

/** Filter `[CALLBACK:...]` messages and `callback: true` feed items out of `imagesPass`. */
export function filterImagesPassInputs(scripts, j, parseCached) {
    const skipIds = new Set();
    const threads = [];
    for (const sc of (Array.isArray(scripts) ? scripts : [])) {
        if (typeof sc === 'string' && /\[callback/i.test(sc)) {
            for (const id of PC.extractCallbackIds(sc)) skipIds.add(id);
        }
        const th = parseCached(sc);
        if (!th) continue;
        const msgs = Array.isArray(th.messages) ? th.messages : [];
        const hasCb = msgs.some(x => x && (x.callback === true || x.kind === 'callback' || (x.social && x.social.callback === true)
            || (typeof x.text === 'string' && /\[callback/i.test(x.text))
            || (typeof x.raw === 'string' && /\[callback/i.test(x.raw))));
        if (!hasCb) { threads.push(th); continue; }
        threads.push(Object.assign({}, th, {
            messages: msgs.filter(x => !(x && (x.callback === true || x.kind === 'callback' || (x.social && x.social.callback === true)
                || (typeof x.text === 'string' && /\[callback/i.test(x.text))
                || (typeof x.raw === 'string' && /\[callback/i.test(x.raw))))),
        }));
    }
    const keepItem = it => !(isPlain(it) && (
        (it.callback != null && it.callback !== false)
        || (it.throwback != null && it.throwback !== '' && it.throwback !== false)
        || ['text', 'body', 'caption', 'snippet'].some(f => typeof it[f] === 'string' && /\[callback/i.test(it[f]))
    ));
    const feeds = {};
    const src = isPlain(j) ? j : {};
    for (const a of (Array.isArray(src.apps) ? src.apps : [])) {
        if (!isPlain(a) || typeof a.owner !== 'string' || !a.owner || typeof a.app !== 'string' || !isSafeKey(a.app) || !Array.isArray(a.items)) continue;
        const ow = slug(a.owner);
        if (!isSafeKey(ow)) continue;
        const o = hasOwn(feeds, ow) ? feeds[ow] : (feeds[ow] = {});
        const ak = a.app;
        o[ak] = [...(hasOwn(o, ak) ? o[ak] : []), ...a.items.filter(keepItem)];
    }
    for (const pf of (Array.isArray(src.public) ? src.public : [])) {
        if (!isPlain(pf) || !Array.isArray(pf.items)) continue;
        if (pf.app != null && typeof pf.app !== 'string') continue;
        const k = pf.app === 'alert' ? 'news' : (pf.app || 'news');
        if (!isSafeKey(k)) continue;
        const o = hasOwn(feeds, 'public') ? feeds.public : (feeds.public = {});
        o[k] = [...(hasOwn(o, k) ? o[k] : []), ...pf.items.filter(keepItem)];
    }
    return { threads, feeds, skipIds };
}

const CALLBACK_FALLBACK_RE = /\[\s*CALLBACK(?:\s*[:\-][^\]]*|\s*)\]/gi;

/** Strip `[CALLBACK]` tokens (including quoted captions) and malformed variants, replacing with spaces. */
export function stripCallbackDsl(str) {
    let s = typeof str === 'string' ? str : (str == null ? '' : String(str));
    if (!/callback/i.test(s)) return s;
    for (let pass = 0; pass < 8; pass++) {
        let next = s;
        const toks = PC.findCallbackTokens(next);
        if (toks.length) {
            for (let i = toks.length - 1; i >= 0; i--) {
                const tk = toks[i];
                next = next.slice(0, tk.start) + ' ' + next.slice(tk.end);
            }
        }
        next = next.replace(CALLBACK_FALLBACK_RE, ' ');
        if (next === s) break;
        s = next;
        if (!/callback/i.test(s)) break;
    }
    return s;
}

/** Strip phone/event/callback DSL markers from untrusted bridge text until stable (space-separated to block smuggling). */
export function stripBridgeDsl(str) {
    let s = typeof str === 'string' ? str : (str == null ? '' : String(str));
    for (let pass = 0; pass < 8; pass++) {
        const next = stripCallbackDsl(s
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/\[\[\s*(?:PHONE|INTERNAL)\b[^\]]*\]\]/gi, ' ')
            .replace(/\[\s*\/?\s*phone\b[^\]]*\]/gi, ' ')
            .replace(/<\s*\/?\s*phone\b[^>]*>/gi, ' ')
            .replace(/\[\s*(?:SOCIAL|PHOTO|IMG|IMAGE|ALERT|CALL|MEME|LOC|UNSENT|DRAFT|DAY|TIME|SYS|SYSTEM|FX|MECH|TXTT|FEED|APP)\s*:[^\]]*\]/gi, ' ')
            .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' '));
        if (next === s) break;
        s = next;
    }
    return s;
}

/* ------------------------------------------------------------------ Inline render signatures */

function mediaRevOf(h, m) {
    const lib = h.state && h.state.media;
    const itemsLen = Array.isArray(lib && lib.items) ? lib.items.length : 0;
    let imgSig = '0';
    if (m && isPlain(m.images)) {
        const keys = Object.keys(m.images).sort();
        if (keys.length) {
            imgSig = `${keys.length}:${PERF.hash32(keys.map(k => {
                const v = m.images[k];
                return `${k}=${typeof v === 'string' ? v : (isPlain(v) ? (v.url || '') : '')}`;
            }).join('|'))}`;
        }
    }
    return `${h.state.mediaRev || 0}:${(lib && lib.scannedAt) || 0}:${itemsLen}:${imgSig}`;
}

function castRevOf(m, ownerId) {
    if (!m || !isPlain(m.cast)) return '0';
    const keys = Object.keys(m.cast).sort();
    const peerSig = keys.map(k => {
        const x = isPlain(m.cast[k]) ? m.cast[k] : null;
        return x ? `${k}:${x.name || ''}:${x.handle || ''}:${x.avatar || ''}:${x.color || ''}` : k;
    }).join(',');
    const c = ownerId && hasOwn(m.cast, ownerId) && isPlain(m.cast[ownerId]) ? m.cast[ownerId] : null;
    const ownSig = c ? `${c.bgDay || ''}|${c.bgNight || ''}|${c.area || ''}` : '';
    return PERF.hash32(`${peerSig}|${ownSig}`);
}

function photoStateRevOf(h, m) {
    const ps = m && isPlain(m.photoState) ? m.photoState : null;
    const nm = h.photoNeverMap();
    return safeHashJson([ps, nm]);
}

export function inlineInternalSig(h, { body, ownerId, key }) {
    const m = h.mem();
    const s = h.S();
    return PERF.computeInlineInternalSig({
        body,
        ownerId,
        fx: h.effFx(ownerId),
        themeRev: h.state.themeRev || 0,
        engineRev: h.state.engineRev || 0,
        mediaRev: mediaRevOf(h, m),
        castRev: castRevOf(m, ownerId),
        skinsSig: safeHashJson(h.appSkinsNow(ownerId)),
        phoneLook: s.phoneLook,
        extra: { key, photoStateRev: photoStateRevOf(h, m) },
    });
}

export function inlinePhoneSig(h, { script, ownerId, key, busy, want, n, r, th, gone, prior = null, history = null, recs = null, upToOrder = Infinity, alerts = null, optInApps = null }) {
    const m = h.mem();
    const s = h.S();
    const day = (r && r.day != null) ? r.day : (th && th.day != null ? th.day : null);
    if (!want || busy) {
        return PERF.computeInlinePhoneSig({
            script, ownerId, busy, want, n,
            showChip: s.showChip,
            day, date: r && r.date, fallback: !!(r && r.fallback), gone,
            engineRev: h.state.engineRev || 0,
            castRev: castRevOf(m, ownerId),
            extra: {
                key,
                chipOnly: true,
                ownerName: th && th.owner ? th.owner.name || '' : '',
                title: th && th.chat ? th.chat.title || '' : '',
                headerTime: (th && th.headerTime) || '',
            },
        });
    }
    const ph = (m && isPlain(m.phones) && hasOwn(m.phones, ownerId) && isPlain(m.phones[ownerId])) ? m.phones[ownerId] : null;
    const feedsRev = safeHashJson([
        m && isPlain(m.sharedSeq) ? m.sharedSeq : null,
        ph && isPlain(ph.feedSeq) ? ph.feedSeq : null,
        ph && isPlain(ph.feeds) ? Object.entries(ph.feeds).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]) : null,
        m && isPlain(m.publicFeeds) ? Object.entries(m.publicFeeds).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]) : null,
    ]);
    const appStateRev = safeHashJson([
        ph && isPlain(ph.appState) ? ph.appState : null,
        m && isPlain(m.appState) && hasOwn(m.appState, ownerId) ? m.appState[ownerId] : null,
    ]);
    let historyRev = '';
    if (Array.isArray(recs) && recs.length) {
        const earlier = [];
        for (const rec of recs) {
            if (!rec) continue;
            if (rec._order >= upToOrder) break;
            earlier.push([rec.key, rec._order, rec.script, rec.extra, rec.day, rec.date]);
        }
        if (earlier.length) historyRev = safeHashJson(earlier);
    } else if (Array.isArray(history) && history.length) {
        historyRev = safeHashJson(history.map(su => [su.ckey, su.title, su.totalLines, Array.isArray(su.lines) ? su.lines.length : 0]));
    }
    const priorSig = Array.isArray(prior) && prior.length
        ? safeHashJson(prior.map(l => [l.sid, l.time, l.text, l.day]))
        : '';
    const backlogRev = safeHashJson([
        ph ? (ph.backlogAt || 0) : 0,
        m && isPlain(m.backlog) && hasOwn(m.backlog, ownerId) ? m.backlog[ownerId] : null,
    ]);
    const appsRev = safeHashJson([
        ph && Array.isArray(ph.apps) ? ph.apps.map(a => (isPlain(a) ? [a.id, a.label, a.icon, a.color, a.kit, a.hidden, a.iconImage, a.html, a.css, a.js] : null)) : null,
        m && isPlain(m.appProfiles) ? Object.entries(m.appProfiles).map(([k, p]) => (isPlain(p) ? [k, p.label, p.icon, p.color, p.disabled, p.hidden, p.iconImage, p.installedOn, p.kit, p.html, p.css, p.js, p.data, p.levers] : k)) : null,
    ]);
    const alertsRev = Array.isArray(alerts) && alerts.length
        ? safeHashJson(alerts.map(a => [a.id, a.severity, a.pinned ? 1 : 0, a.title || '', a.body || '']))
        : '';
    const burnersRev = (m && Array.isArray(m.burners) && m.burners.length)
        ? safeHashJson(m.burners.filter(b => isPlain(b) && b.ownerId === ownerId).map(b => [b.id, b.handle, !!b.active]))
        : '';
    const optInSig = optInApps ? safeHashJson(optInApps) : '';
    const moods = th && Array.isArray(th.moods) ? th.moods.slice() : (th && th.moods instanceof Set ? [...th.moods] : null);
    return PERF.computeInlinePhoneSig({
        script,
        ownerId,
        busy,
        want,
        n,
        showChip: s.showChip,
        phoneLinesVisible: s.phoneLinesVisible,
        historyLines: s.historyLines,
        fx: h.effFx(ownerId),
        dateStamps: s.dateStamps,
        day,
        date: r && r.date,
        fallback: !!(r && r.fallback),
        gone,
        themeRev: h.state.themeRev || 0,
        engineRev: h.state.engineRev || 0,
        mediaRev: mediaRevOf(h, m),
        castRev: castRevOf(m, ownerId),
        skinsSig: safeHashJson(h.appSkinsNow(ownerId)),
        phoneLook: s.phoneLook,
        hiddenChats: safeCopyPlain(h.hiddenFor(ownerId)),
        callbackBadge: s.photos?.callbacks?.badge !== false,
        readReceipts: s.readReceipts,
        extra: {
            key, moods, thDay: th && th.day != null ? th.day : null,
            historyRev, priorSig, backlogRev, appsRev,
            feedsRev, appStateRev, photoStateRev: photoStateRevOf(h, m),
            alertsRev, burnersRev, optInSig,
        },
    });
}

/* ------------------------------------------------------------------ Series Carry-Forward */

function phoneAppKeysOf(rawId) {
    const raw = scalarText(rawId).trim();
    if (!raw) return [];
    const bare = raw.replace(/^x-/i, '');
    const sl = slug(raw);
    const bareSl = slug(bare);
    const normId = AB.normalizeAppId(raw);
    const out = new Set();
    for (const k of [raw, sl, sl ? 'x-' + sl : '', bareSl, bareSl ? 'x-' + bareSl : '', normId, normId && !normId.startsWith('x-') ? 'x-' + normId : '']) {
        if (k && !isBadKey(k)) out.add(k);
    }
    return [...out];
}

function snapshotPhoneAppsByAid(phones) {
    const map = new Map();
    if (!isPlain(phones)) return map;
    for (const [cid, ph] of Object.entries(phones)) {
        if (isBadKey(cid) || !isPlain(ph) || !Array.isArray(ph.apps)) continue;
        for (const a of ph.apps) {
            if (!isPlain(a)) continue;
            const keys = phoneAppKeysOf(a.id);
            if (!keys.length) continue;
            let ser = null;
            try { ser = JSON.stringify(a); } catch (_e) { ser = null; }
            for (const k of keys) {
                let byPhone = map.get(k);
                if (!byPhone) { byPhone = new Map(); map.set(k, byPhone); }
                let list = byPhone.get(cid);
                if (!list) { list = []; byPhone.set(cid, list); }
                list.push(ser);
            }
        }
    }
    return map;
}

function phoneAppsAddedOrChanged(prevMap, curMap, aid) {
    for (const k of phoneAppKeysOf(aid)) {
        const curByPhone = curMap.get(k);
        if (!curByPhone) continue;
        const prevByPhone = prevMap.get(k);
        if (!prevByPhone) return true;
        for (const [cid, curList] of curByPhone.entries()) {
            const prevList = prevByPhone.get(cid);
            if (!prevList || curList.length !== prevList.length) return true;
            for (let i = 0; i < curList.length; i++) {
                if (curList[i] === null || prevList[i] === null || curList[i] !== prevList[i]) return true;
            }
        }
    }
    return false;
}

function pickMissingThemeKeys(incoming, existing, depth = 0) {
    if (!isPlain(incoming)) return {};
    if (!isPlain(existing)) return safeCopyDefined(incoming);
    const out = {};
    for (const [k, v] of Object.entries(incoming)) {
        if (isBadKey(k) || v === undefined) continue;
        if (!hasOwn(existing, k) || existing[k] === undefined || existing[k] === null) {
            out[k] = v;
        } else if (depth < 2 && isPlain(v) && isPlain(existing[k])) {
            const sub = pickMissingThemeKeys(v, existing[k], depth + 1);
            if (Object.keys(sub).length) out[k] = sub;
        }
    }
    return out;
}

function resolveSeriesAsset(h, ref) {
    if (typeof ref !== 'string' || !ref.trim()) return null;
    try {
        if (typeof h.resolveAsset === 'function') return h.resolveAsset(ref, { includeHidden: true }) || null;
        const lib = h.state && h.state.media;
        if (lib && typeof lib.resolve === 'function') return lib.resolve(ref, { includeHidden: true }) || null;
    } catch (_e) {
        return { scope: 'chat' };
    }
    return null;
}

export function exportSeriesSnapshotWith(h, opts = {}) {
    const m = h.mem();
    const s = h.S();
    const rawS = typeof h.rawSettings === 'function' ? h.rawSettings() : s;
    const cardKey = PEA.cardKeyFromHost(h.appHost());
    const cardTheme = h.activeCardTheme ? h.activeCardTheme() : h.state.cardTheme;
    const cardOptInApps = (cardKey && rawS && isPlain(rawS.cardOptInApps) && hasOwn(rawS.cardOptInApps, cardKey) && isPlain(rawS.cardOptInApps[cardKey]))
        ? rawS.cardOptInApps[cardKey]
        : null;
    const libraryItems = Array.isArray(h.state?.media?.items) ? h.state.media.items : [];
    const ensureUid = (prof, _id, used) => (
        prof && AM.isCharUid(prof.uid) && !(used && used.has(prof.uid)) ? prof.uid : AM.freshCharUid(used)
    );
    return SC.exportSeriesSnapshot(Object.assign({
        m, settings: s, cardKey, cardTheme, cardOptInApps, libraryItems,
        resolveAsset: ref => resolveSeriesAsset(h, ref),
        origin: h.origin(), ensureUid,
    }, safeCopyDefined(opts)));
}

export function inspectSeriesSnapshotWith(h, raw, opts = {}) {
    const m = h.mem();
    const hasSpoiler = t => !!(m && h.containsHiddenSpoiler(m, t, { includeSecretNames: true }));
    return SC.inspectSeriesSnapshot(raw, Object.assign({
        currentMem: m, hasSpoiler, origin: h.origin(),
    }, safeCopyDefined(opts)));
}

/**
 * Apply a series carry-forward snapshot onto the active chat memory.
 * Note: `cardOptInApps` (in `rawSettings()`) and `cardTheme` (on disk) are card-scoped
 * and are not reverted by chat-scoped `undoLast()`.
 */
export async function importSeriesSnapshotWith(h, raw, opts = {}) {
    const m = h.mem();
    if (!m) return { ok: false, error: 'No active chat.' };
    const state = h.state;
    const o = safeCopyDefined(opts);
    const mode = o.mode === 'merge' ? 'merge' : 'replace';
    const trustPermissions = o.trustPermissions === true;
    const overwriteMatches = o.overwriteMatches === true;
    const sections = SC.normalizeCarrySections(o.sections);

    // Snapshot pre-existing appProfiles and phones[*].apps so untrusted merge keeps
    // permissions only for apps whose profile and installed phone code are unchanged.
    const prevProfiles = new Map();
    const prevPhoneApps = (mode === 'merge' && !trustPermissions && sections.apps && isPlain(m.appProfiles))
        ? snapshotPhoneAppsByAid(m.phones)
        : new Map();
    const prevSettingsOv = isPlain(m.settingsOverride)
        ? safeCloneJson(m.settingsOverride)
        : undefined;
    if (mode === 'merge' && !trustPermissions && isPlain(m.appProfiles)) {
        for (const [aid, p] of Object.entries(m.appProfiles)) {
            if (isBadKey(aid) || !isPlain(p)) continue;
            prevProfiles.set(aid, {
                hasPermissions: hasOwn(p, 'permissions'),
                permissions: safeCloneJson(p.permissions),
                hasLimits: hasOwn(p, 'limits'),
                limits: safeCloneJson(p.limits),
                hasImported: hasOwn(p, 'imported'),
                imported: p.imported,
                hasImportedAt: hasOwn(p, 'importedAt'),
                importedAt: p.importedAt,
                json: (() => { try { return JSON.stringify(p); } catch (_e) { return ''; } })(),
            });
        }
    }

    const normalizers = {
        normalizeExtraApps: PEA.normalizeExtraAppsMap,
        normalizeExtraShared: PEA.normalizeExtraShared,
        normalizeOptInApps: PEA.normalizeOptInMap,
        normalizePhoneOptInApps: PEA.normalizePhoneOptInMap,
        normalizeBurners: PM.normalizeBurners,
        normalizeClues: PM.normalizeClues,
        normalizeHotlines: PI.normalizeHotlines,
        normalizeAppState: PI.normalizeAppStateMap,
        normalizeHomeLayout: PSH.normalizeHomeLayout,
        normalizeDeviceState: PSH.normalizeDeviceState,
        normalizeWorldDesign: WDES.normalizeWorldDesign,
        normalizeArc: ARCS.normalizeArc,
        normalizeThread: ARCS.normalizeThread,
        normalizeProfile,
        normalizeAppFlags: AB.normalizeAppFlags,
        normalizeEvent: newEvent,
        normalizeRule: newRule,
        sanitizeAppLimits: AB.sanitizeAppLimitsPatch,
        offCaps: ['wallet'],
        rewriteCharId: (tmpMem, oldId, newId) => rewriteCharId(tmpMem, oldId, newId),
        migrateImportedMemory: (targetMem, mo = {}) => {
            const mMode = (mo && mo.mode) || mode;
            const mTrust = !!(mo && mo.trustPermissions);
            const preserveIds = [];
            if (mMode === 'merge' && !mTrust && prevProfiles.size && isPlain(targetMem.appProfiles)) {
                const curPhoneApps = sections.apps ? snapshotPhoneAppsByAid(targetMem.phones) : null;
                for (const [aid, snap] of prevProfiles.entries()) {
                    if (!hasOwn(targetMem.appProfiles, aid) || !isPlain(targetMem.appProfiles[aid])) continue;
                    if (sections.apps) {
                        let curJson = '';
                        try { curJson = JSON.stringify(targetMem.appProfiles[aid]); } catch (_e) { curJson = ''; }
                        if (!snap.json || curJson !== snap.json) continue;
                        if (phoneAppsAddedOrChanged(prevPhoneApps, curPhoneApps, aid)) continue;
                    }
                    preserveIds.push(aid);
                }
            }
            h.migrateImportedMemory(targetMem, targetMem, { trustPermissions: mTrust, skipStateReset: true });
            if (prevSettingsOv !== undefined) {
                targetMem.settingsOverride = safeCloneJson(prevSettingsOv);
            }
            for (const aid of preserveIds) {
                const snap = prevProfiles.get(aid);
                const cur = targetMem.appProfiles && targetMem.appProfiles[aid];
                if (!snap || !isPlain(cur)) continue;
                if (snap.hasPermissions) cur.permissions = safeCloneJson(snap.permissions); else delete cur.permissions;
                if (snap.hasLimits) cur.limits = safeCloneJson(snap.limits); else delete cur.limits;
                if (snap.hasImported) cur.imported = snap.imported; else delete cur.imported;
                if (snap.hasImportedAt) cur.importedAt = snap.importedAt; else delete cur.importedAt;
            }
        },
    };

    const prevUndo = Array.isArray(state.undo) ? state.undo.slice() : [];
    const prevCardTheme = state.cardTheme;
    const prevCardThemeMeta = state.cardThemeMeta;
    const prevMediaReady = state.mediaReady;
    const prevScope = state.settingsScope;
    h.snapshot('Import series snapshot');
    const undoWithSnap = Array.isArray(state.undo) ? state.undo.slice() : [];

    const libraryItems = Array.isArray(state?.media?.items) ? state.media.items : [];
    let res;
    try {
        res = SC.applySeriesSnapshot(m, raw, Object.assign({
            settings: h.S(),
            libraryItems,
            resolveAsset: ref => resolveSeriesAsset(h, ref),
        }, o, {
            mode,
            trustPermissions,
            includePasscodes: typeof o.includePasscodes === 'boolean' ? o.includePasscodes : trustPermissions,
            includeVoiceMemoPins: typeof o.includeVoiceMemoPins === 'boolean' ? o.includeVoiceMemoPins : trustPermissions,
            origin: h.origin(),
            normalizers,
        }));
    } catch (err) {
        state.undo = prevUndo;
        return { ok: false, error: cleanLine(h.redactSecrets(String((err && err.message) || err), h.S()), 240) || 'Series import failed.' };
    }
    if (!res || !res.ok) {
        state.undo = prevUndo;
        return res || { ok: false, error: 'Series import failed.' };
    }

    // Reset transient state while preserving chat identity, undo snapshot, media readiness, and card theme.
    h.resetChatTransientState({ resetScope: false });
    state.undo = undoWithSnap;
    state.cardTheme = prevCardTheme;
    state.cardThemeMeta = prevCardThemeMeta;
    state.mediaReady = prevMediaReady;
    state.settingsScope = prevScope;
    state.themeRev = (state.themeRev || 0) + 1;
    const epoch1 = state.chatEpoch;
    clearExtraTransient(state, m, h.validRecordsCache);

    const wx = h.todayWeather();
    m.trigPrev = triggerSnapshot(m.cast || {}, wx && wx.cond);

    const cardKey = PEA.cardKeyFromHost(h.appHost());
    const warnings = Array.isArray(res.warnings) ? res.warnings.slice() : [];
    const out = Object.assign({}, res, { warnings, chatEpoch: epoch1 });

    if (isPlain(res.cardOptInApps) && cardKey && o.applyCardOptInApps !== false) {
        const normMap = PEA.normalizeOptInMap(res.cardOptInApps);
        if (Object.keys(normMap).length || mode === 'replace') {
            const rawS = typeof h.rawSettings === 'function' ? h.rawSettings() : h.S();
            const all = PEA.normalizeCardOptInMap(rawS.cardOptInApps);
            const cur = hasOwn(all, cardKey) && isPlain(all[cardKey]) ? all[cardKey] : {};
            const next = (mode === 'merge' && !overwriteMatches)
                ? Object.assign({}, normMap, cur)
                : (mode === 'merge' ? Object.assign({}, cur, normMap) : normMap);
            const cardCap = (PEA.EXTRA_CAPS && Number.isFinite(PEA.EXTRA_CAPS.cards)) ? PEA.EXTRA_CAPS.cards : 200;
            if (Object.keys(next).length) {
                if (!hasOwn(all, cardKey) && Object.keys(all).length >= cardCap) {
                    warnings.push('Card opt-in apps not saved: card override limit reached.');
                } else {
                    all[cardKey] = next;
                    rawS.cardOptInApps = all;
                    h.saveSettings();
                    out.cardOptInAppsSaved = true;
                }
            } else if (hasOwn(all, cardKey)) {
                delete all[cardKey];
                rawS.cardOptInApps = all;
                h.saveSettings();
                out.cardOptInAppsSaved = true;
            }
        }
    }

    // Persist memory before awaiting disk I/O for the card theme.
    h.saveMemory();

    if (isPlain(res.cardTheme) && Object.keys(res.cardTheme).length && cardKey && o.applyCardTheme !== false) {
        try {
            const th = h.themeHost();
            let patch = res.cardTheme;
            if (mode === 'merge' && !overwriteMatches) {
                let curCard = h.activeCardTheme ? h.activeCardTheme() : state.cardTheme;
                if (!isPlain(curCard) && th && typeof th.readActiveCardTheme === 'function') {
                    const rr = await th.readActiveCardTheme({ epoch: epoch1 });
                    if (epoch1 !== state.chatEpoch || h.mem() !== m) {
                        return Object.assign(out, { aborted: true });
                    }
                    if (rr && rr.ok && isPlain(rr.data)) curCard = rr.data;
                }
                patch = pickMissingThemeKeys(res.cardTheme, curCard);
            }
            if (!Object.keys(patch).length) {
                out.cardThemeSaved = false;
                out.cardThemeSkipped = true;
            } else {
                const tr = await PT.patchThemeLayerWith(th, 'card', patch, {
                    replace: mode === 'replace',
                    force: o.forceCardTheme === true,
                    refresh: false,
                });
                out.cardThemeSaved = !!(tr && tr.ok);
                if (tr && !tr.ok && tr.error) {
                    const safeErr = h.redactSecrets(String(tr.error), h.S());
                    warnings.push(`Card theme not saved: ${cleanLine(safeErr, 160)}`);
                }
            }
        } catch (err) {
            out.cardThemeSaved = false;
            const safeErr = h.redactSecrets(String((err && err.message) || err), h.S());
            warnings.push(`Card theme not saved: ${cleanLine(safeErr, 160)}`);
        }
        if (epoch1 !== state.chatEpoch || h.mem() !== m) {
            return Object.assign(out, { aborted: true });
        }
    }

    h.rebuildEngine();
    if (typeof h.updateInjection === 'function') h.updateInjection({ skipBadge: true });
    if (typeof h.updateBadge === 'function') h.updateBadge({ persist: false });
    if (typeof h.decorateAll === 'function') h.decorateAll();
    h.refreshPopout();
    return out;
}

/* ------------------------------------------------------------------ Public api.* factory */

function isHiddenMediaOwner(m, ownerRef, ownerUid) {
    if (!m || !isPlain(m.cast)) return false;
    for (const ref of [ownerRef, ownerUid]) {
        if (typeof ref !== 'string' || !ref.trim()) continue;
        const raw = ref.trim();
        const cid = (hasOwn(m.cast, raw) ? raw : '') || AM.resolveCharRef(m, raw) || '';
        if (!cid || !hasOwn(m.cast, cid) || !isPlain(m.cast[cid])) continue;
        const c = m.cast[cid];
        if (c.hideFromMe === true || (isPlain(c.mystery) && c.mystery.hideFromMe === true)) return true;
    }
    return false;
}

function shouldClearBurnerSelection(prevSnap, next) {
    if (!next || !next.active || next.hideFromMe) return true;
    if (!prevSnap) return false;
    if (next.handle !== prevSnap.handle || next.ownerId !== prevSnap.ownerId) return true;
    if (prevSnap.channels && prevSnap.channels.some(ch => !Array.isArray(next.channels) || !next.channels.includes(ch))) return true;
    return false;
}

function snapshotBurnerById(m, rawId) {
    const bid = cleanId(rawId, 64);
    if (!bid || !m || !Array.isArray(m.burners)) return null;
    const prev = m.burners.find(x => isPlain(x) && cleanId(x.id, 64) === bid);
    if (!prev) return null;
    return {
        handle: prev.handle,
        ownerId: prev.ownerId,
        channels: Array.isArray(prev.channels) ? prev.channels.slice() : null,
    };
}

export function createExtraApi(getHost) {
    const H = () => getHost();
    const finish = (h, opts, { rebuild = false } = {}) => {
        const o = isPlain(opts) ? opts : {};
        if (o.save !== false) h.saveMemory();
        if (rebuild && o.rebuild !== false) h.rebuildEngine();
        if (o.refresh !== false) h.refreshPopout();
    };
    const importSeriesSnapshot = (raw, opts) => importSeriesSnapshotWith(H(), raw, opts);

    return Object.assign({}, EXTRA_CONSTANTS, {
        // Snoop / borrowed-phone
        startSnoopSession: opts => PM.startSnoopSession(H().appHost(), opts),
        endSnoopSession: opts => PM.endSnoopSession(H().appHost(), opts),
        setSnoopOptions: opts => PM.setSnoopOptionsWith(H().appHost(), opts),
        bypassSnoop: opts => PM.bypassSnoopWith(H().appHost(), opts),
        recordSnoopDiscovery: opts => PM.recordSnoopDiscovery(H().appHost(), opts),
        getSnoopLog: (targetId = '', opts = {}) => {
            const h = H();
            const o = isPlain(targetId) ? targetId : (isPlain(opts) ? opts : {});
            const tid = typeof targetId === 'string' ? targetId : (o.targetId || '');
            return PM.publicSnoopLogFor(h.mem(), tid, Object.assign({ asAuthor: true }, safeCopyDefined(o)));
        },
        markSnoopCaught: (id, caught = true, opts = {}) => {
            const h = H();
            const res = PM.markSnoopCaught(h.mem(), id, caught);
            if (res) finish(h, opts);
            return res;
        },
        setAppLocked: (ownerId, appId, locked = true, opts = {}) => PSH.setAppLockedWith(H().shellHost(), ownerId, appId, locked, opts),

        // Burners / dual-SIM / alt handles
        getBurners: (opts = {}) => PM.getBurnersForStudio(H().mem(), safeCopyDefined(opts)),
        saveBurner: (raw, opts = {}) => {
            const h = H(); const m = h.mem(); const o = safeCopyDefined(opts);
            const prevSnap = isPlain(raw) ? snapshotBurnerById(m, raw.id) : null;
            const res = PM.saveBurner(m, raw, Object.assign({ library: h.library() }, o));
            if (res && res.ok && res.burner) {
                if (shouldClearBurnerSelection(prevSnap, res.burner)) clearActiveBurnerRef(h.state, res.burner.id);
                finish(h, o);
            }
            return res;
        },
        createBurner: (raw, opts = {}) => {
            const h = H(); const o = safeCopyDefined(opts);
            const res = PM.createBurner(h.mem(), raw, Object.assign({ library: h.library() }, o));
            if (res && res.ok) finish(h, o);
            return res;
        },
        updateBurner: (id, patch, opts = {}) => {
            const h = H(); const m = h.mem(); const o = safeCopyDefined(opts);
            const prevSnap = snapshotBurnerById(m, id);
            const res = PM.updateBurner(m, id, patch, Object.assign({ library: h.library() }, o));
            if (res && res.ok && res.burner) {
                if (shouldClearBurnerSelection(prevSnap, res.burner)) clearActiveBurnerRef(h.state, res.burner.id);
                finish(h, o);
            }
            return res;
        },
        deleteBurner: (id, opts = {}) => {
            const h = H(); const o = safeCopyDefined(opts);
            const ok = PM.deleteBurner(h.mem(), id, o);
            if (ok) { clearActiveBurnerRef(h.state, id); finish(h, o); }
            return ok;
        },
        toggleBurner: (id, on = undefined, opts = {}) => {
            const h = H(); const o = safeCopyDefined(opts);
            const res = PM.toggleBurner(h.mem(), id, on, o);
            if (res && res.ok) {
                if (!res.active) clearActiveBurnerRef(h.state, res.id || id);
                finish(h, o);
            }
            return res;
        },
        selectBurner: (pov, burnerId = '', opts = {}) => {
            const h = H(); const o = isPlain(opts) ? opts : {};
            const res = PM.selectBurner(h.state, h.mem(), pov, burnerId);
            if (res && res.ok && o.refresh === true) h.refreshPopout();
            return res;
        },

        // Emergency / broadcast alerts
        createAlert: (raw, opts = {}) => {
            const h = H(); const m = h.mem(); const o = safeCopyDefined(opts);
            const row = PM.createAlert(m, raw, Object.assign({ clock: m && m.clock }, o));
            if (row) finish(h, o, { rebuild: true });
            return row;
        },
        clearAlert: (id, opts = {}) => {
            const h = H(); const o = safeCopyDefined(opts);
            const ok = PM.clearAlert(h.mem(), id, o);
            if (ok) finish(h, o, { rebuild: true });
            return ok;
        },
        dismissAlert: (id, ownerId, opts = {}) => {
            const h = H(); const o = safeCopyDefined(opts);
            const res = PM.dismissAlert(h.mem(), id, ownerId, o);
            if (res && res.ok && res.dismissed) finish(h, o);
            return res;
        },
        activeAlertsFor: (ownerId = '', opts = {}) => {
            const h = H(); const m = h.mem(); const o = safeCopyDefined(opts);
            const hasRawOwner = ownerId !== '' && ownerId !== null && ownerId !== undefined;
            const oid = typeof ownerId === 'string' ? safeOwnerId(ownerId) : '';
            if (hasRawOwner && !oid) return [];
            const hasSpoiler = typeof o.hasSpoiler === 'function' ? o.hasSpoiler : (t => (oid && !o.passLocked ? PAA.hasAudienceSpoiler(h.appHost(), m, [oid], t) : h.hasPublicSpoiler(m, t)));
            return PM.activeAlertsFor(m, oid, Object.assign({ clock: m && m.clock }, o, { hasSpoiler }));
        },
        syncWeatherAdvisoryAlerts: (model = null, opts = {}) => {
            const h = H(); const m = h.mem(); const o = safeCopyDefined(opts);
            const res = syncWeatherAlerts(h, m, model, o);
            if ((res.created && res.created.length) || (res.deactivated && res.deactivated.length)) finish(h, o, { rebuild: true });
            return res;
        },

        // In-world clues / evidence
        getClues: (ownerId = '', opts = {}) => {
            const h = H(); const m = h.mem();
            const o = safeCopyDefined(isPlain(ownerId) ? ownerId : opts);
            const oid = typeof ownerId === 'string' ? ownerId : (typeof o.ownerId === 'string' ? o.ownerId : '');
            const includeAuthor = o.includeAuthor !== undefined ? !!o.includeAuthor : !oid;
            const ah = h.appHost();
            const hasSpoiler = typeof o.hasSpoiler === 'function' ? o.hasSpoiler : (t => (oid ? PAA.hasAudienceSpoiler(ah, m, [oid], t) : h.hasPublicSpoiler(m, t)));
            const canSeeImg = typeof o.canSeeImg === 'function' ? o.canSeeImg : (oid ? ((ref, vid) => PAA.canViewerSeeImg(ah, ref, vid || oid)) : null);
            return PM.cluesFor(m, oid, Object.assign({ includeAuthor }, o, { hasSpoiler, canSeeImg }));
        },
        addClue: (raw, opts = {}) => {
            const h = H(); const m = h.mem(); const o = safeCopyDefined(opts);
            const res = PM.addClue(m, raw, Object.assign({ clock: m && m.clock, pinArcClue: h.pinArcClue }, o));
            if (res && res.ok && !res.duplicate) finish(h, o);
            return res;
        },
        updateClue: (id, patch, opts = {}) => {
            const h = H(); const o = safeCopyDefined(opts);
            const res = PM.updateClue(h.mem(), id, patch, Object.assign({ asAuthor: true }, o));
            if (res && res.ok) finish(h, o);
            return res;
        },
        linkClueToArc: (id, arcId, opts = {}) => {
            const h = H(); const o = safeCopyDefined(opts);
            const res = PM.linkClueToArc(h.mem(), id, arcId, Object.assign({ asAuthor: true, pinArcClue: h.pinArcClue }, o));
            if (res && res.ok) finish(h, o);
            return res;
        },
        unlinkClueFromArc: (id, opts = {}) => {
            const h = H(); const o = safeCopyDefined(opts);
            const res = PM.unlinkClueFromArc(h.mem(), id, Object.assign({ asAuthor: true }, o));
            if (res && res.ok) finish(h, o);
            return res;
        },
        toggleClueSolved: (id, opts = {}) => {
            const h = H(); const o = safeCopyDefined(opts);
            const res = PM.toggleClueSolved(h.mem(), id, Object.assign({ asAuthor: true }, o));
            if (res && res.ok) finish(h, o);
            return res;
        },
        removeClue: (id, opts = {}) => {
            const h = H(); const o = safeCopyDefined(opts);
            const ok = PM.removeClue(h.mem(), id, Object.assign({ asAuthor: true }, o));
            if (ok) finish(h, o);
            return ok;
        },

        // Opt-in & extra apps
        resolveOptInApps: (ownerIdOrLayers = '', opts = {}) => {
            if (isPlain(ownerIdOrLayers) && (hasOwn(ownerIdOrLayers, 'card') || hasOwn(ownerIdOrLayers, 'chat') || hasOwn(ownerIdOrLayers, 'phone'))) {
                return PEA.resolveOptInApps(ownerIdOrLayers);
            }
            const oid = typeof ownerIdOrLayers === 'string' ? ownerIdOrLayers : '';
            const o = isPlain(ownerIdOrLayers) ? ownerIdOrLayers : opts;
            return PEA.resolveOptInAppsFor(H().appHost(), oid, o);
        },
        isOptInAppEnabled: (appId, ownerIdOrLayers = '', ownerId = '') => {
            if (isPlain(ownerIdOrLayers)) return PEA.isOptInAppEnabled(appId, ownerIdOrLayers, ownerId);
            return PEA.isOptInAppEnabled(appId, H().appHost(), typeof ownerIdOrLayers === 'string' ? ownerIdOrLayers : '');
        },
        setOptInApp: (appId, value, opts = {}) => PEA.setOptInAppWith(H().appHost(), appId, value, opts),
        getOwnerExtraApps: ownerId => PEA.getOwnerExtraApps(H().mem(), ownerId),
        checkDueAlarms: (ownerId = '', clock = null, opts = {}) => {
            const o = isPlain(opts) ? opts : {};
            return checkAllDueAlarms(H(), { ownerId, clock, save: o.save !== false, now: o.now });
        },
        buildExtraAppFillPrompt: (appId, opts = {}) => {
            const h = H(); const o = safeCopyDefined(opts);
            const id = typeof appId === 'string' ? appId.trim().toLowerCase() : '';
            const isPub = isPublicExtraFill(id, o);
            const shared = (id === 'maps' || id === 'music') && o.shared === true;
            return PEA.buildExtraAppFillPrompt(id, Object.assign({
                host: h.appHost(), m: h.mem(), worldText: h.worldFor('apps', { includeHidden: !isPub, rawHidden: false }),
            }, o, { shared }));
        },
        applyExtraAppFill: (appId, pov, rawJson, opts = {}) => {
            const h = H(); const m = h.mem(); const ah = h.appHost(); const o = safeCopyDefined(opts);
            const id = typeof appId === 'string' ? appId.trim().toLowerCase() : '';
            const isPub = isPublicExtraFill(id, o);
            const shared = (id === 'maps' || id === 'music') && o.shared === true;
            const oid = safeOwnerId(pov);
            const hasSpoiler = typeof o.hasSpoiler === 'function' ? o.hasSpoiler : (isPub ? (t => PAA.hasPublicPostSpoiler(ah, m, t)) : (t => PAA.hasAudienceSpoiler(ah, m, [oid], t)));
            const res = PEA.applyExtraAppFill(ah, id, oid, rawJson, Object.assign({}, o, { hasSpoiler, shared }));
            if (res && res.ok && (res.added > 0 || res.changed === true)) finish(h, o, { rebuild: true });
            return res;
        },
        fillExtraApp: (appId, opts = {}) => fillExtraAppWith(H(), appId, opts),

        // Photo-bank callbacks
        previewCallbackCandidates: (opts = {}) => PC.previewCallbackCandidates(callbackBaseOpts(H(), opts)),
        getPhotoCallbacks: () => PC.getPhotoCallbacks(H().mem()),

        // Series carry-forward
        exportSeriesSnapshot: opts => exportSeriesSnapshotWith(H(), opts),
        inspectSeriesSnapshot: (raw, opts) => inspectSeriesSnapshotWith(H(), raw, opts),
        importSeriesSnapshot,
        applySeriesSnapshot: importSeriesSnapshot,
        getLibraryMediaItems: () => {
            const h = H();
            const m = h.mem();
            const items = h.state?.media?.items;
            if (!Array.isArray(items)) return [];
            const origin = h.origin();
            const out = [];
            for (const it of items) {
                if (!isPlain(it)) continue;
                if (it.hidden || it.hideFromMe || it.userHidden || it.deleted || it.purged || it.locked || it.revealState === 'locked') continue;
                const ps = m ? AM.getPhotoState(m, it) : null;
                if (isPlain(ps) && (ps.hidden || ps.hideFromMe || ps.userHidden || ps.deleted || ps.purged || ps.locked || ps.revealState === 'locked')) continue;
                if (AM.effectiveRevealState(it, m, ps) === 'locked') continue;
                if (!SC.isLibraryMediaItem(it, { origin })) continue;
                if (isHiddenMediaOwner(m, it.owner, it.ownerUid)) continue;
                const aboutIds = (m && typeof h.assetAboutIds === 'function') ? h.assetAboutIds(m, it) : [];
                const hasSp = t => !!(m && typeof t === 'string' && t && (
                    h.containsHiddenSpoiler(m, t, { aboutIds, includeSecretNames: true })
                    || PI.containsArcPremise(m, t)
                ));
                const id = typeof it.id === 'string' ? it.id : '';
                const key = typeof it.key === 'string' ? it.key : '';
                const assetId = typeof it.assetId === 'string' ? it.assetId : '';
                const file = typeof it.file === 'string' ? it.file : '';
                const url = typeof it.url === 'string' ? it.url : '';
                if (hasSp(id) || hasSp(key) || hasSp(assetId) || hasSp(file) || hasSp(url)) continue;
                const rawDesc = typeof it.desc === 'string' ? it.desc : '';
                const cleanDesc = rawDesc && !hasSp(rawDesc) && !hasSp(flattenHiddenTags(rawDesc))
                    ? cleanLine(stripHiddenTags(rawDesc), 200)
                    : '';
                const rawOwner = typeof it.owner === 'string' ? it.owner : '';
                const proj = {
                    id, key, assetId, file,
                    folder: typeof it.folder === 'string' ? it.folder : '',
                    url,
                    kind: typeof it.kind === 'string' ? it.kind : 'photo',
                    share: typeof it.share === 'string' ? it.share : 'private',
                    scope: 'library',
                    owner: (rawOwner && !hasSp(rawOwner)) ? rawOwner : '',
                    desc: (cleanDesc && !hasSp(cleanDesc)) ? cleanDesc : '',
                };
                if (Array.isArray(it.tags)) {
                    proj.tags = it.tags.filter(t => typeof t === 'string' && t.trim() && !hasSp(t)).slice(0, 24);
                }
                out.push(proj);
            }
            return out;
        },
    });
}

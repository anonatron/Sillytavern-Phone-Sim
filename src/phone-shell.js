// Diegetic phone OS shell, persistent per-phone device state, per-phone home layouts,
// zero-token live widgets, cross-app Notification & Control Center, upgraded lock screen,
// POV-scoped global search, diegetic Settings, pop-out Director drawer, and shortcut parser.
// Zero circular imports: depends only on phone-theme and world-design.

import {
    THEME_PACKS, THEME_PACK_LIST, DEFAULT_PHONE_LOOK, SURFACE_MODES,
    appTerm, formatThemeDate, formatThemeTime,
} from './phone-theme.js';
import { safeDesignColor, sliceGraphemes } from './world-design.js';

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const BAD_PROTO_KEYS = new Set([
    '__proto__', 'constructor', 'prototype', 'toString', 'valueOf',
    'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString',
    '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);
const BAD_PROTO_LOWER = new Set([...BAD_PROTO_KEYS].map(k => k.toLowerCase()));
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)
    && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isSafeKey = k => typeof k === 'string' && k.length > 0 && k.length <= 64 && !BAD_KEYS.has(k);
const APP_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
function cleanLockedAppId(raw) {
    if (typeof raw !== 'string') return '';
    const id = raw.trim();
    if (!isSafeKey(id) || !APP_ID_RE.test(id) || id.toLowerCase() === 'phxplot') return '';
    if (BAD_PROTO_KEYS.has(id) || BAD_PROTO_LOWER.has(id.toLowerCase()) || (id in Object.prototype)) return '';
    return id;
}

const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const slugId = s => String(s || '').toLowerCase().replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 40);
const isBadBlockedId = raw => {
    if (typeof raw !== 'string') return true;
    const t = raw.trim();
    if (!t || BAD_PROTO_KEYS.has(t) || BAD_PROTO_LOWER.has(t.toLowerCase()) || (t in Object.prototype)) return true;
    const id = slugId(t);
    return !id || BAD_PROTO_KEYS.has(id) || BAD_PROTO_LOWER.has(id);
};
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const safeCol = (c, dflt = '#64748b') => safeDesignColor(String(c == null ? '' : c), dflt);
const cleanStr = (v, max) => sliceGraphemes(String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim(), max).trim();
const strictNum = v => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '') { const n = Number(v); return Number.isFinite(n) ? n : null; }
    return null;
};
const safeImgSrc = (v, { allowBlob = false } = {}) => {
    if (typeof v !== 'string') return '';
    const trimmed = v.trim();
    if (!trimmed || /[\u0000-\u001f\u007f\\]/.test(trimmed) || trimmed.startsWith('//')) return '';
    if (/^(?:javascript|vbscript|file):/i.test(trimmed)) return '';
    if (/^data:/i.test(trimmed)) return /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);/i.test(trimmed) ? trimmed : '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
        if (allowBlob && /^blob:/i.test(trimmed)) return trimmed;
        if (!/^https?:/i.test(trimmed)) return '';
    }
    if (/\.svgz?(?:$|[?#])/i.test(trimmed)) return '';
    return trimmed;
};
const isHiddenCastEntry = c => !!(c && typeof c === 'object' && (
    c.hideFromMe === true
    || (c.kind === 'mystery' && !(c.mystery && c.mystery.revealed))
    || (c.mystery && c.mystery.hideFromMe && !c.mystery.revealed)
));
const isAuthorHiddenCastEntry = c => !!(c && typeof c === 'object' && (
    c.hideFromMe === true
    || (c.mystery && c.mystery.hideFromMe && !c.mystery.revealed)
));

function hash32(str) {
    const s = String(str || '');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
}

/** Deterministic non-cryptographic hash for diegetic lock-screen passcode comparison (story prop only). */
export function passcodeHash(code) {
    return hash32('phx-pin:' + String(code == null ? '' : code));
}

/** Host-side constant-time-style verification for a device passcode (empty passcode allows). */
export function verifyDevicePasscode(passcode, candidate) {
    const want = typeof passcode === 'string' ? passcode : String(passcode == null ? '' : passcode);
    if (!want) return true;
    if (typeof candidate !== 'string' && typeof candidate !== 'number') return false;
    const got = String(candidate).trim();
    if (got.length !== want.length) return false;
    let diff = 0;
    for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
    return diff === 0;
}

/* ------------------------------------------------------------------ Constants */

export const DEVICE_DAMAGE_STATES = Object.freeze(['none', 'cracked', 'broken', 'glitch', 'hacked']);
export const SHELL_FX_TAGS = Object.freeze(['RAIN', 'TEARS', 'SNOW', 'BROKEN', 'LOWBATT', 'DEAD', 'NOSIGNAL', 'HACK', 'GLITCH', 'LOCK']);
export const AMBIENT_FX_TAGS = Object.freeze(['RAIN', 'TEARS', 'SNOW']);
const FX_TAG_SET = new Set(SHELL_FX_TAGS);
const AMBIENT_SET = new Set(AMBIENT_FX_TAGS);

export const LAUNCHER_MODES = Object.freeze(['grid', 'folders', 'list']);
export const DEFAULT_LAUNCHER = 'folders';
export const DEFAULT_DOCK = Object.freeze(['chats', 'phone', 'browser', 'camera']);
export const MAX_DOCK = 5;
export const FOLDER_HOLD_MS = 750;
export const MAX_DISMISSED = 200;
export const MAX_BLOCKED = 200;
export const MAX_LOCKED_APPS = 40;
export const MAX_SEARCH_ITEMS = 250;
export const SEARCH_KIND_CAPS = Object.freeze({ texts: 100, notes: 20, mail: 20, news: 20, forum: 40, photos: 50 });

export const WIDGET_IDS = Object.freeze(['clock-weather', 'next-event', 'pinned-note', 'photo-frame', 'now-playing']);
export const WIDGET_META = Object.freeze([
    Object.freeze({ id: 'clock-weather', label: 'Clock & Weather', icon: '🕐' }),
    Object.freeze({ id: 'next-event', label: 'Next Event', icon: '📅' }),
    Object.freeze({ id: 'pinned-note', label: 'Pinned Note', icon: '📝' }),
    Object.freeze({ id: 'photo-frame', label: 'Photo Frame', icon: '🖼️' }),
    Object.freeze({ id: 'now-playing', label: 'Now Playing', icon: '♪' }),
]);
export const DEFAULT_WIDGETS = Object.freeze(['clock-weather']);

export const HOME_FOLDERS = Object.freeze([
    Object.freeze(['Inbox', Object.freeze(['chats', 'contacts', 'phone', 'mail'])]),
    Object.freeze(['World', Object.freeze(['news', 'board', 'login', 'browser', 'forum', 'weather', 'calendar', 'maps'])]),
    Object.freeze(['Utilities', Object.freeze(['settings', 'notes', 'wallet', 'clock'])]),
    Object.freeze(['Media', Object.freeze(['social', 'gallery', 'camera', 'voicememos', 'music'])]),
]);

export const POP_MODES = Object.freeze(['float', 'compact', 'docked']);

export const BEZEL_LABELS = Object.freeze({
    smartphone: 'Smartphone',
    slim: 'Slim Bar',
    datapad: 'Rugged Datapad',
    retro: 'Retro Shell',
    slate: 'Brass & Slate',
});

const WEATHER_ICONS = Object.freeze({
    sunny: '☀️', partly: '⛅', cloudy: '☁️', fog: '🌫️', windy: '🌬️', drizzle: '🌦️',
    rain: '🌧️', storm: '⛈️', snow: '🌨️', sleet: '🌨️', hail: '🧊', heat: '🥵', cold: '🥶',
    acid_rain: '☣️', ashfall: '🌋', mana_storm: '🔮', eclipse: '🌑',
    blood_moon: '🩸', dust_storm: '🏜️', aurora: '🌌', aether_fog: '✨',
});
const WEATHER_NIGHT_ICONS = Object.freeze({
    sunny: '🌙', partly: '☁️', drizzle: '🌧️',
});
const WEATHER_LABELS = Object.freeze({
    sunny: 'Sunny', partly: 'Partly cloudy', cloudy: 'Cloudy', fog: 'Foggy', windy: 'Windy',
    drizzle: 'Drizzle', rain: 'Rain', storm: 'Storms', snow: 'Snow', sleet: 'Sleet',
    hail: 'Hail', heat: 'Hot', cold: 'Cold',
    acid_rain: 'Acid rain', ashfall: 'Ashfall', mana_storm: 'Mana storm', eclipse: 'Eclipse',
    blood_moon: 'Blood moon', dust_storm: 'Dust storm', aurora: 'Aurora', aether_fog: 'Aether fog',
});

/* ------------------------------------------------------------------ Persistent Device State */

/** Deterministic default battery (62–95%, or 84 when ownerId is empty). Never random per render. */
export function defaultBatteryFor(ownerId = '') {
    const id = slugId(ownerId);
    if (!id) return 84;
    return 62 + (parseInt(hash32('bat:' + id).slice(0, 4), 16) % 34);
}

/** Return a fresh default device-state object for `ownerId`. */
export function defaultDeviceState(ownerId = '') {
    return {
        battery: defaultBatteryFor(ownerId),
        charging: false,
        signal: 4,
        dnd: false,
        airplane: false,
        locked: false,
        passcode: '',
        passcodeHint: '',
        lockedApps: [],
        readReceipts: null,
        damage: 'none',
        fx: [],
        blocked: [],
        dismissed: [],
        nowPlaying: null,
    };
}

function normalizeNowPlaying(raw) {
    if (!isPlain(raw)) return null;
    const title = cleanStr(raw.title || raw.track || '', 80);
    const artist = cleanStr(raw.artist || raw.by || '', 60);
    const album = cleanStr(raw.album || '', 60);
    if (!title && !artist) return null;
    return { title: title || 'Untitled', artist, album, playing: raw.playing !== false };
}

/** Normalize and sanitize a per-phone device-state object (`BAD_KEYS`-safe). */
export function normalizeDeviceState(raw, ownerId = '') {
    const base = defaultDeviceState(ownerId);
    if (!isPlain(raw)) return base;
    const oid = slugId(ownerId);
    if (hasOwn(raw, 'battery')) {
        const n = strictNum(raw.battery);
        if (n !== null) base.battery = clamp(Math.round(n), 0, 100);
    }
    if (hasOwn(raw, 'charging') && typeof raw.charging === 'boolean') base.charging = raw.charging;
    if (hasOwn(raw, 'signal')) {
        const n = strictNum(raw.signal);
        if (n !== null) base.signal = clamp(Math.round(n), 0, 4);
    }
    if (hasOwn(raw, 'dnd') && typeof raw.dnd === 'boolean') base.dnd = raw.dnd;
    if (hasOwn(raw, 'airplane') && typeof raw.airplane === 'boolean') base.airplane = raw.airplane;
    if (hasOwn(raw, 'locked') && typeof raw.locked === 'boolean') base.locked = raw.locked;
    if (hasOwn(raw, 'passcode') && (typeof raw.passcode === 'string' || typeof raw.passcode === 'number')) {
        base.passcode = String(raw.passcode).replace(/[\u0000-\u001f\u007f]+/g, '').trim().slice(0, 12);
    }
    if (hasOwn(raw, 'passcodeHint') && typeof raw.passcodeHint === 'string') {
        base.passcodeHint = cleanStr(raw.passcodeHint, 80);
    }
    if (Array.isArray(raw.lockedApps)) {
        const seen = new Set();
        for (const x of raw.lockedApps) {
            const id = cleanLockedAppId(x);
            if (!id) continue;
            if (!seen.has(id)) {
                seen.add(id);
                if (seen.size >= MAX_LOCKED_APPS) break;
            }
        }
        base.lockedApps = [...seen];
    }
    if (hasOwn(raw, 'readReceipts')) {
        base.readReceipts = typeof raw.readReceipts === 'boolean' ? raw.readReceipts : null;
    }
    if (hasOwn(raw, 'damage') && typeof raw.damage === 'string') {
        const d = raw.damage.trim().toLowerCase();
        if (DEVICE_DAMAGE_STATES.includes(d)) base.damage = d;
    }
    if (Array.isArray(raw.fx)) {
        const seen = new Set();
        for (const t of raw.fx) {
            const u = String(t || '').trim().toUpperCase();
            if (FX_TAG_SET.has(u) && !seen.has(u)) seen.add(u);
        }
        base.fx = [...seen];
    }
    if (Array.isArray(raw.blocked)) {
        const seen = new Set();
        for (const x of raw.blocked) {
            if (isBadBlockedId(x)) continue;
            const id = slugId(x);
            if (id && id !== oid && !seen.has(id)) {
                seen.add(id);
                if (seen.size >= MAX_BLOCKED) break;
            }
        }
        base.blocked = [...seen];
    }
    if (Array.isArray(raw.dismissed)) {
        const seen = new Set();
        for (const x of raw.dismissed) {
            if (typeof x !== 'string') continue;
            const id = x.trim().slice(0, 120);
            if (id && !BAD_KEYS.has(id)) seen.add(id);
        }
        base.dismissed = [...seen].slice(-MAX_DISMISSED);
    }
    if (hasOwn(raw, 'nowPlaying')) base.nowPlaying = normalizeNowPlaying(raw.nowPlaying);
    return base;
}

/** Apply `FX_TAGS` (and aliases) onto a device-state object, returning a new normalized state. */
export function applyFxToDeviceState(current, tags, { ownerId = '', replaceAmbient = false, batteryFlag = null } = {}) {
    const next = normalizeDeviceState(current, ownerId);
    const fxSet = new Set(replaceAmbient ? next.fx.filter(t => !AMBIENT_SET.has(t)) : next.fx);
    if (batteryFlag !== null && batteryFlag !== undefined && batteryFlag !== '') {
        const bn = parseInt(batteryFlag, 10);
        if (Number.isFinite(bn)) next.battery = clamp(bn, 0, 100);
    }
    const list = Array.isArray(tags) ? tags : (typeof tags === 'string' ? tags.split(/[\s,:]+/) : []);
    for (const raw of list) {
        const u = String(raw || '').trim().toUpperCase().replace(/[^A-Z_]/g, '');
        if (!u) continue;
        if (u === 'CRACK' || u === 'CRACKED') {
            if (next.damage !== 'broken') next.damage = 'cracked';
        } else if (u === 'BROKEN' || u === 'SMASHED') {
            next.damage = 'broken';
        } else if (u === 'HACK' || u === 'HACKED') {
            next.damage = 'hacked';
        } else if (u === 'GLITCH') {
            if (next.damage === 'none') next.damage = 'glitch';
            else fxSet.add('GLITCH');
        } else if (u === 'DEAD' || u === 'DIED') {
            next.battery = 0;
            next.charging = false;
        } else if (u === 'LOWBATT') {
            if (next.battery > 15) next.battery = 9;
        } else if (u === 'NOSIGNAL' || u === 'NOSERVICE' || u === 'OFFLINE') {
            next.signal = 0;
        } else if (u === 'LOCK' || u === 'LOCKED' || u === 'BUZZ') {
            next.locked = true;
        } else if (u === 'RAIN' || u === 'STORM') {
            fxSet.add('RAIN');
        } else if (u === 'TEARS' || u === 'CRY' || u === 'CRYING') {
            fxSet.add('TEARS');
        } else if (u === 'SNOW') {
            fxSet.add('SNOW');
        }
    }
    next.fx = [...fxSet].filter(t => FX_TAG_SET.has(t));
    return next;
}

/** Return true when a mood/overlay list includes `LOCK`. */
export function hasLockTag(list) {
    return Array.isArray(list) && list.some(x => String(x || '').trim().toUpperCase() === 'LOCK');
}

/** Derive active `FX_TAGS` tokens implied by a normalized persistent device state. */
export function deviceFxTokens(device) {
    if (!isPlain(device)) return [];
    const out = new Set(Array.isArray(device.fx) ? device.fx.filter(t => typeof t === 'string' && FX_TAG_SET.has(t)) : []);
    if (device.damage === 'cracked' || device.damage === 'broken') out.add('BROKEN');
    if (device.damage === 'glitch') out.add('GLITCH');
    if (device.damage === 'hacked') out.add('HACK');
    const bat = (typeof device.battery === 'number' && Number.isFinite(device.battery)) ? device.battery : null;
    if (bat === 0) out.add('DEAD');
    else if (bat !== null && bat > 0 && bat <= 15) out.add('LOWBATT');
    const sig = (typeof device.signal === 'number' && Number.isFinite(device.signal)) ? device.signal : null;
    if (device.airplane === true || sig === 0) out.add('NOSIGNAL');
    if (device.locked === true) out.add('LOCK');
    return [...out];
}

const hostMem = host => (typeof host?.mem === 'function' ? host.mem() : null);
const normOwner = (host, ownerId) => {
    const raw = (ownerId !== undefined && ownerId !== null && ownerId !== '') ? ownerId : ((host?.state?.pop?.pov) || '');
    if (typeof raw !== 'string' && typeof raw !== 'number') return '';
    const trimmed = String(raw).trim();
    if (!isSafeKey(trimmed)) return '';
    const id = slugId(trimmed) || trimmed;
    return isSafeKey(id) ? id : '';
};

function hasExternalLockWith(host, oid) {
    if (!oid) return false;
    const pop = host?.state?.pop;
    const samePop = !!(pop && (!pop.pov || slugId(pop.pov) === oid));
    if (samePop && pop.extLocked === true && (!pop.extLockedPov || slugId(pop.extLockedPov) === oid)) return true;
    const m = hostMem(host);
    const c = (m && isPlain(m.cast) && hasOwn(m.cast, oid)) ? m.cast[oid] : null;
    return !!(c && hasLockTag(c.overlays));
}

function activeSnoopFor(host, ownerId) {
    const oid = normOwner(host, ownerId);
    if (!oid) return null;
    const state = host?.state;
    const pop = state?.pop;
    if (!pop || pop.snooping !== true || !isPlain(pop.snoop)) return null;
    if (hasOwn(pop.snoop, 'chatEpoch') && pop.snoop.chatEpoch !== null && pop.snoop.chatEpoch !== undefined) {
        if (state.chatEpoch !== pop.snoop.chatEpoch) return null;
    }
    if (typeof pop.snoop.storeChatId === 'string' && pop.snoop.storeChatId) {
        const curStoreId = (state.store && typeof state.store.chatId === 'string') ? state.store.chatId : '';
        if (curStoreId !== pop.snoop.storeChatId) return null;
    }
    if (isBadBlockedId(pop.snoop.viewerId) || isBadBlockedId(pop.snoop.targetId)) return null;
    const vid = slugId(pop.snoop.viewerId);
    const tid = slugId(pop.snoop.targetId);
    if (!vid || !tid || vid === tid || tid !== oid) return null;
    return pop.snoop;
}

/** True when an explicit snoop/borrowed session targets `ownerId` (fails closed on stale-epoch sessions; ignores bare 6B `snooping`). */
function isActiveSnoopFor(host, ownerId) {
    const oid = normOwner(host, ownerId);
    if (!oid) return false;
    const pop = host?.state?.pop;
    if (!pop || pop.snooping !== true || !isPlain(pop.snoop)) return false;
    if (activeSnoopFor(host, oid)) return true;
    return typeof pop.snoop.targetId === 'string' && slugId(pop.snoop.targetId) === oid;
}

/** Return true when `ownerId`'s phone is effectively locked (device state, `fx`, `LOCK` mood, or overlay) and not bypassed. */
export function isPopLockedWith(host, ownerId = '') {
    const oid = normOwner(host, ownerId);
    if (!oid) return false;
    const pop = host?.state?.pop;
    const samePop = !!(pop && (!pop.pov || slugId(pop.pov) === oid));
    const dev = getDeviceStateWith(host, oid);
    const snoop = samePop ? activeSnoopFor(host, oid) : null;
    if (snoop) {
        if (snoop.unlockedDevice === true) return false;
        if (dev.passcode) return true;
        return deviceFxTokens(dev).includes('LOCK') || hasExternalLockWith(host, oid);
    }
    if (samePop && pop.bypassLock === true) return false;
    return deviceFxTokens(dev).includes('LOCK') || hasExternalLockWith(host, oid);
}

export function getDeviceStateWith(host, ownerId = '') {
    const oid = normOwner(host, ownerId);
    const m = hostMem(host);
    const raw = (m && oid && isPlain(m.deviceState) && hasOwn(m.deviceState, oid)) ? m.deviceState[oid] : null;
    return normalizeDeviceState(raw, oid);
}

export function setDeviceStateWith(host, ownerId, patch, opts = {}) {
    const m = hostMem(host);
    const oid = normOwner(host, ownerId);
    if (!m || !oid || !isPlain(patch)) return null;
    const o = isPlain(opts) ? opts : {};
    m.deviceState = isPlain(m.deviceState) ? m.deviceState : {};
    const cur = getDeviceStateWith(host, oid);
    const merged = Object.assign({}, cur);
    let clearedDamage = false;
    for (const k of Object.keys(patch)) {
        if (BAD_KEYS.has(k) || !hasOwn(cur, k)) continue;
        const v = patch[k];
        if (k === 'battery' || k === 'signal') { if (strictNum(v) !== null) merged[k] = v; }
        else if (k === 'charging' || k === 'dnd' || k === 'airplane' || k === 'locked') { if (typeof v === 'boolean') merged[k] = v; }
        else if (k === 'passcode') { if (typeof v === 'string' || typeof v === 'number') merged[k] = v; }
        else if (k === 'passcodeHint') { if (typeof v === 'string') merged[k] = v; }
        else if (k === 'readReceipts') { if (v === null || typeof v === 'boolean') merged[k] = v; }
        else if (k === 'damage') {
            if (typeof v === 'string' && DEVICE_DAMAGE_STATES.includes(v.trim().toLowerCase())) {
                merged[k] = v.trim().toLowerCase();
                if (merged[k] === 'none') clearedDamage = true;
            }
        } else if (k === 'fx' || k === 'blocked' || k === 'dismissed' || k === 'lockedApps') { if (Array.isArray(v)) merged[k] = v; }
        else if (k === 'nowPlaying') { if (v === null || isPlain(v)) merged[k] = v; }
    }
    if (clearedDamage && !Array.isArray(patch.fx) && Array.isArray(merged.fx)) {
        merged.fx = merged.fx.filter(t => String(t || '').trim().toUpperCase() !== 'GLITCH');
    }
    const wasLocked = deviceFxTokens(cur).includes('LOCK');
    const next = normalizeDeviceState(merged, oid);
    m.deviceState[oid] = next;
    const nowLocked = deviceFxTokens(next).includes('LOCK');
    const hadUnlocked = (nowLocked && (patch.locked === true || !wasLocked)) ? notifyDeviceLocked(host, oid) : false;
    const forceRefresh = hadUnlocked && slugId(host?.state?.pop?.pov || '') === oid && (typeof host?.isPopoutOpen !== 'function' || host.isPopoutOpen());
    if (o.save !== false && typeof host?.saveMemory === 'function') host.saveMemory();
    if (o.rebuild && typeof host?.rebuildEngine === 'function') host.rebuildEngine();
    if ((o.refresh !== false || forceRefresh) && typeof host?.refreshPopout === 'function') host.refreshPopout();
    else if ((hasOwn(patch, 'locked') || hasOwn(patch, 'fx')) && typeof host?.syncChrome === 'function' && slugId(host?.state?.pop?.pov || '') === oid) host.syncChrome(oid);
    if (o.decorate && typeof host?.decorateAll === 'function') host.decorateAll();
    return next;
}

export function resetDeviceStateWith(host, ownerId, opts = {}) {
    const m = hostMem(host);
    const oid = normOwner(host, ownerId);
    if (!m || !oid) return false;
    const o = isPlain(opts) ? opts : {};
    if (isPlain(m.deviceState) && hasOwn(m.deviceState, oid)) delete m.deviceState[oid];
    if (o.save !== false && typeof host?.saveMemory === 'function') host.saveMemory();
    if (o.refresh !== false && typeof host?.refreshPopout === 'function') host.refreshPopout();
    return true;
}

export function syncDeviceFxWith(host, ownerId, tags, opts = {}) {
    const m = hostMem(host);
    const oid = normOwner(host, ownerId);
    if (!m || !oid) return null;
    const o = isPlain(opts) ? opts : {};
    const cur = getDeviceStateWith(host, oid);
    const next = applyFxToDeviceState(cur, tags, {
        ownerId: oid,
        replaceAmbient: !!o.replaceAmbient,
        batteryFlag: o.batteryFlag ?? null,
    });
    const wasLocked = deviceFxTokens(cur).includes('LOCK');
    m.deviceState = isPlain(m.deviceState) ? m.deviceState : {};
    m.deviceState[oid] = next;
    const nowLocked = deviceFxTokens(next).includes('LOCK');
    const explicitLock = (Array.isArray(tags) ? tags : (typeof tags === 'string' ? tags.split(/[\s,:]+/) : []))
        .some(t => String(t || '').trim().toUpperCase().replace(/[^A-Z_]/g, '') === 'LOCK');
    const hadUnlocked = (nowLocked && (!wasLocked || explicitLock)) ? notifyDeviceLocked(host, oid) : false;
    const forceRefresh = hadUnlocked && slugId(host?.state?.pop?.pov || '') === oid && (typeof host?.isPopoutOpen !== 'function' || host.isPopoutOpen());
    if (o.save !== false && typeof host?.saveMemory === 'function') host.saveMemory();
    if ((o.refresh || forceRefresh) && typeof host?.refreshPopout === 'function') host.refreshPopout();
    return next;
}

function hasUnlockedNotesFor(host, oid) {
    const map = host?.state?.unlockedNotes;
    if (!map || typeof map !== 'object' || !hasOwn(map, oid)) return false;
    const v = map[oid];
    return v instanceof Set ? v.size > 0 : (Array.isArray(v) ? v.length > 0 : !!v);
}

function hasUnlockedHiddenFor(host, oid) {
    const map = host?.state?.unlockedHidden;
    return !!(map && typeof map === 'object' && hasOwn(map, oid) && map[oid]);
}

function hasUnlockedMemosFor(host, oid) {
    const map = host?.state?.unlockedMemos;
    if (!map || typeof map !== 'object' || !hasOwn(map, oid)) return false;
    const v = map[oid];
    return v instanceof Set ? v.size > 0 : (Array.isArray(v) ? v.length > 0 : !!v);
}

function hasUnlockedSnoopFor(host, oid) {
    const pop = host?.state?.pop;
    const sn = (pop && isPlain(pop.snoop) && typeof pop.snoop.targetId === 'string' && slugId(pop.snoop.targetId) === oid) ? pop.snoop : null;
    if (!sn) return false;
    return !!(sn.unlockedDevice || sn.unlockedHidden || sn.bypassed || pop.bypassLock
        || (Array.isArray(sn.unlockedApps) && sn.unlockedApps.length)
        || (Array.isArray(sn.unlockedNotes) && sn.unlockedNotes.length)
        || (Array.isArray(sn.unlockedMemos) && sn.unlockedMemos.length));
}

function hasUnlockedSecretsFor(host, oid) {
    return hasUnlockedNotesFor(host, oid) || hasUnlockedHiddenFor(host, oid)
        || hasUnlockedMemosFor(host, oid) || hasUnlockedSnoopFor(host, oid);
}

function notifyDeviceLocked(host, oid) {
    let had = hasUnlockedSecretsFor(host, oid);
    if (typeof host?.onDeviceLock === 'function') {
        try { if (host.onDeviceLock(oid)) had = true; } catch (e) { /* ignore */ }
    } else {
        if (hasUnlockedNotesFor(host, oid)) delete host.state.unlockedNotes[oid];
        if (hasUnlockedHiddenFor(host, oid)) delete host.state.unlockedHidden[oid];
        if (hasUnlockedMemosFor(host, oid)) delete host.state.unlockedMemos[oid];
        const pop = host?.state?.pop;
        if (pop && isPlain(pop.snoop) && typeof pop.snoop.targetId === 'string' && slugId(pop.snoop.targetId) === oid) {
            pop.snoop.unlockedDevice = false;
            pop.snoop.unlockedApps = [];
            pop.snoop.unlockedNotes = [];
            pop.snoop.unlockedHidden = false;
            pop.snoop.unlockedMemos = [];
            pop.snoop.bypassed = false;
            pop.bypassLock = false;
            pop.extLockedPov = '';
        }
    }
    return had;
}

function hasHiddenOnLockAlerts(host) {
    const m = hostMem(host);
    return !!(m && Array.isArray(m.alerts) && m.alerts.some(a => isPlain(a) && a.active !== false && a.hideFromMe !== true && a.showOnLock === false));
}

/** Toggle whether `appId` is in `ownerId`'s per-phone `lockedApps` list. */
export function setAppLockedWith(host, ownerId, appId, locked = true, opts = {}) {
    const oid = normOwner(host, ownerId);
    const aid = cleanLockedAppId(appId);
    if (!oid || !aid) return null;
    const cur = getDeviceStateWith(host, oid);
    const set = new Set(cur.lockedApps);
    if (locked) set.add(aid); else set.delete(aid);
    return setDeviceStateWith(host, oid, { lockedApps: [...set].slice(0, MAX_LOCKED_APPS) }, opts);
}

export function setContactBlockedWith(host, ownerId, targetId, blocked = true, opts = {}) {
    const oid = normOwner(host, ownerId);
    if (!oid || isBadBlockedId(targetId)) return null;
    const tid = slugId(targetId);
    if (!tid || tid === oid) return null;
    const cur = getDeviceStateWith(host, oid);
    const set = new Set(cur.blocked);
    if (blocked) set.add(tid); else set.delete(tid);
    return setDeviceStateWith(host, oid, { blocked: [...set].slice(0, MAX_BLOCKED) }, opts);
}

/** Sync only explicit (non-auto-detected) FX and `BATTERY` flag from a newest-message thread, clearing stale ambient FX. */
export function syncRecordDeviceFxWith(host, th) {
    const rawOwner = th && th.owner && th.owner.id;
    const oid = rawOwner ? normOwner(host, rawOwner) : '';
    const m = hostMem(host);
    if (!m || !oid) return null;
    const tags = Array.isArray(th.explicitFx) ? th.explicitFx : [];
    const rawBat = th.flags && hasOwn(th.flags, 'BATTERY') ? th.flags.BATTERY : null;
    const hasBat = rawBat !== null && rawBat !== undefined && String(rawBat).trim() !== '';
    const rawCur = (isPlain(m.deviceState) && hasOwn(m.deviceState, oid)) ? m.deviceState[oid] : null;
    const hasAmbient = !!(rawCur && Array.isArray(rawCur.fx) && rawCur.fx.some(t => AMBIENT_SET.has(String(t || '').toUpperCase())));
    if (!tags.length && !hasBat && !hasAmbient) return null;
    return syncDeviceFxWith(host, oid, tags, { replaceAmbient: true, batteryFlag: hasBat ? rawBat : null, save: false, refresh: false });
}

function mergeDismissed(existing, incoming) {
    const list = Array.isArray(incoming) ? incoming : [incoming];
    const set = new Set(Array.isArray(existing) ? existing : []);
    let added = false;
    for (const raw of list.slice(0, MAX_DISMISSED)) {
        if (typeof raw !== 'string') continue;
        const nid = raw.trim().slice(0, 120);
        if (nid && !BAD_KEYS.has(nid) && !set.has(nid)) { set.add(nid); added = true; }
    }
    return added ? [...set].slice(-MAX_DISMISSED) : null;
}

/** Persist dismissed notification IDs for `ownerId` (capped at `MAX_DISMISSED`). */
export function dismissNotificationsWith(host, ownerId, ids, opts = {}) {
    const oid = normOwner(host, ownerId);
    if (!oid || isActiveSnoopFor(host, oid) || isPopLockedWith(host, oid)) return null;
    const cur = getDeviceStateWith(host, oid);
    const next = mergeDismissed(cur.dismissed, ids);
    if (!next) return cur;
    return setDeviceStateWith(host, oid, { dismissed: next }, opts);
}

/** Handle a validated `d.phx === 'devicestate'` message from the pop-out phone iframe (caller checks `ownerMatches()`). */
export function handleDeviceStateMessage(host, ownerId, msg) {
    const oid = normOwner(host, ownerId);
    if (!oid || !isPlain(msg)) return null;
    if (isActiveSnoopFor(host, oid)) return null;
    const cur = getDeviceStateWith(host, oid);
    const effLocked = isPopLockedWith(host, oid);
    const extLocked = hasExternalLockWith(host, oid);
    const patch = {};
    const hasLockPatch = isPlain(msg.patch) && hasOwn(msg.patch, 'locked') && typeof msg.patch.locked === 'boolean';
    if (effLocked) {
        // While locked, only allow explicit re-lock or a passcode-verified unlock (no piggybacked mutations).
        if (!hasLockPatch) return null;
        if (msg.patch.locked === false && cur.passcode && !verifyDevicePasscode(cur.passcode, msg.code)) return null;
        patch.locked = msg.patch.locked;
        if (patch.locked === false && cur.fx.includes('LOCK')) patch.fx = cur.fx.filter(t => t !== 'LOCK');
    } else {
        if (isPlain(msg.patch)) {
            const allowed = ['dnd', 'airplane', 'locked', 'charging', 'readReceipts'];
            for (const k of allowed) {
                if (hasOwn(msg.patch, k)) patch[k] = msg.patch[k];
            }
            if (patch.locked === false && cur.fx.includes('LOCK')) patch.fx = cur.fx.filter(t => t !== 'LOCK');
        }
        const disIn = [];
        if (typeof msg.dismissNotif === 'string') disIn.push(msg.dismissNotif);
        if (Array.isArray(msg.dismissNotifs)) disIn.push(...msg.dismissNotifs);
        if (disIn.length) {
            const nextDis = mergeDismissed(cur.dismissed, disIn);
            if (nextDis) patch.dismissed = nextDis;
        }
        if (msg.clearDismissed === true) patch.dismissed = [];
        if (isPlain(msg.block) && typeof msg.block.cid === 'string' && !isBadBlockedId(msg.block.cid)) {
            const tid = slugId(msg.block.cid);
            if (tid && tid !== oid) {
                const set = new Set(cur.blocked);
                if (msg.block.on) set.add(tid); else set.delete(tid);
                patch.blocked = [...set].slice(0, MAX_BLOCKED);
            }
        }
        if (isPlain(msg.lockApp)) {
            const aid = cleanLockedAppId(msg.lockApp.appId);
            if (aid) {
                const set = new Set(cur.lockedApps);
                if (msg.lockApp.on) set.add(aid); else set.delete(aid);
                patch.lockedApps = [...set].slice(0, MAX_LOCKED_APPS);
            }
        }
    }
    if (!Object.keys(patch).length) return cur;
    let shouldRefresh = msg.refresh === true;
    if (typeof patch.locked === 'boolean') {
        if (host?.state?.pop) host.state.pop.bypassLock = patch.locked === false ? extLocked : false;
        if (patch.locked === false && effLocked && (cur.passcode || cur.dnd || hasHiddenOnLockAlerts(host))) shouldRefresh = true;
        if (patch.locked === true && (cur.passcode || hasUnlockedSecretsFor(host, oid))) shouldRefresh = true;
    }
    const res = setDeviceStateWith(host, oid, patch, { refresh: shouldRefresh });
    if (typeof patch.locked === 'boolean' && typeof host?.syncChrome === 'function' && (!shouldRefresh || !(typeof host?.isPopoutOpen === 'function' && host.isPopoutOpen()))) {
        host.syncChrome(oid);
    }
    return res;
}

/* ------------------------------------------------------------------ Per-Phone Home Layout */

function normalizeLayoutItems(arr) {
    if (!Array.isArray(arr)) return null;
    const used = new Set();
    const out = [];
    let folders = 0;
    for (const x of arr) {
        if (out.length >= 80) break;
        if (typeof x === 'string') {
            const id = x.trim();
            if (isSafeKey(id) && APP_ID_RE.test(id) && id !== 'phxplot' && !used.has(id)) {
                used.add(id);
                out.push(id);
            }
        } else if (isPlain(x) && Array.isArray(x.apps) && folders < 24) {
            const apps = [];
            for (const rawId of x.apps) {
                if (typeof rawId !== 'string') continue;
                const id = rawId.trim();
                if (isSafeKey(id) && APP_ID_RE.test(id) && id !== 'phxplot' && !used.has(id)) {
                    used.add(id);
                    apps.push(id);
                    if (apps.length >= 36) break;
                }
            }
            if (apps.length) {
                folders++;
                out.push({ name: cleanStr(x.name || 'Folder', 24) || 'Folder', apps });
            }
        }
    }
    return out;
}

/** Normalize a legacy array or `{ items, dock, widgets, launcher }` home layout (`BAD_KEYS`-safe). */
export function normalizeHomeLayout(raw) {
    if (Array.isArray(raw)) {
        const items = normalizeLayoutItems(raw);
        return items ? { items } : null;
    }
    if (!isPlain(raw)) return null;
    const out = {};
    if (hasOwn(raw, 'items')) {
        const items = normalizeLayoutItems(raw.items);
        if (items) out.items = items;
    }
    if (hasOwn(raw, 'dock') && Array.isArray(raw.dock)) {
        const seen = new Set();
        for (const x of raw.dock) {
            if (typeof x !== 'string') continue;
            const id = x.trim();
            if (isSafeKey(id) && APP_ID_RE.test(id) && id !== 'phxplot' && !seen.has(id)) {
                seen.add(id);
                if (seen.size >= MAX_DOCK) break;
            }
        }
        out.dock = [...seen];
    }
    if (hasOwn(raw, 'widgets') && Array.isArray(raw.widgets)) {
        const seen = new Set();
        for (const x of raw.widgets) {
            const id = String(x || '').trim();
            if (WIDGET_IDS.includes(id) && !seen.has(id)) seen.add(id);
        }
        out.widgets = [...seen];
    }
    if (hasOwn(raw, 'launcher') && typeof raw.launcher === 'string') {
        const lm = raw.launcher.trim().toLowerCase();
        if (LAUNCHER_MODES.includes(lm)) out.launcher = lm;
    }
    return Object.keys(out).length ? out : null;
}

/** Resolve `{ items, dock, widgets, launcher }` for `allApps`, preferring per-phone layout over legacy `m.homeLayout`. */
export function resolveHomeLayout(allApps, rawLayout = null, legacyLayout = null) {
    const seenVis = new Set();
    const visible = (Array.isArray(allApps) ? allApps : []).filter(a => {
        if (!a || !isSafeKey(a.id) || a.id === 'phxplot' || a.type === 'plot' || a.hidden === true || seenVis.has(a.id)) return false;
        seenVis.add(a.id);
        return true;
    });
    const ids = new Set(visible.map(a => a.id));
    const per = normalizeHomeLayout(rawLayout);
    const leg = normalizeHomeLayout(legacyLayout);
    const srcItems = (per && Array.isArray(per.items) && per.items.length) ? per.items
        : (leg && Array.isArray(leg.items) && leg.items.length) ? leg.items
            : null;
    const used = new Set();
    const items = [];
    if (srcItems) {
        for (const x of srcItems) {
            if (typeof x === 'string') {
                if (ids.has(x) && !used.has(x)) { used.add(x); items.push(x); }
            } else if (x && Array.isArray(x.apps)) {
                const apps = x.apps.filter(id => ids.has(id) && !used.has(id));
                apps.forEach(id => used.add(id));
                if (apps.length) items.push({ name: String(x.name || 'Folder').slice(0, 24), apps });
            }
        }
    } else {
        for (const [name, types] of HOME_FOLDERS) {
            const apps = visible.filter(a => !used.has(a.id) && types.includes(a.type)).map(a => a.id);
            apps.forEach(id => used.add(id));
            if (apps.length) items.push({ name, apps });
        }
    }
    for (const a of visible) if (!used.has(a.id)) { used.add(a.id); items.push(a.id); }

    const rawDock = (per && Array.isArray(per.dock)) ? per.dock : (leg && Array.isArray(leg.dock) ? leg.dock : DEFAULT_DOCK);
    const dock = rawDock.filter(id => ids.has(id)).slice(0, MAX_DOCK);
    const widgets = (per && Array.isArray(per.widgets)) ? per.widgets.slice()
        : (leg && Array.isArray(leg.widgets) ? leg.widgets.slice() : [...DEFAULT_WIDGETS]);
    const launcher = (per && per.launcher) || (leg && leg.launcher) || DEFAULT_LAUNCHER;
    return { items, dock, widgets, launcher };
}

export function getHomeLayoutWith(host, ownerId = '') {
    const m = hostMem(host);
    if (!m) return null;
    const oid = ownerId ? normOwner(host, ownerId) : '';
    if (oid && isPlain(m.homeLayouts) && hasOwn(m.homeLayouts, oid)) {
        return normalizeHomeLayout(m.homeLayouts[oid]);
    }
    return normalizeHomeLayout(m.homeLayout);
}

export function setHomeLayoutWith(host, ownerId, layoutOrPatch, opts = {}) {
    const m = hostMem(host);
    const oid = normOwner(host, ownerId);
    if (!m || !oid) return null;
    const o = isPlain(opts) ? opts : {};
    const norm = normalizeHomeLayout(layoutOrPatch);
    if (!norm) return null;
    m.homeLayouts = isPlain(m.homeLayouts) ? m.homeLayouts : {};
    const prev = (!o.replace && hasOwn(m.homeLayouts, oid)) ? (normalizeHomeLayout(m.homeLayouts[oid]) || {}) : {};
    const next = Object.assign({}, prev, norm);
    m.homeLayouts[oid] = next;
    if (o.save !== false && typeof host?.saveMemory === 'function') host.saveMemory();
    if (o.rebuild !== false && typeof host?.rebuildEngine === 'function') host.rebuildEngine();
    if (o.refresh && typeof host?.refreshPopout === 'function') host.refreshPopout();
    return next;
}

/**
 * Reset a per-phone home layout (when `ownerId` is given) or the legacy chat-wide `m.homeLayout` (when omitted).
 * Accepts `resetHomeLayout(ownerId, opts)` and legacy `resetHomeLayout({ showApps, ownerId, all })`.
 */
export function resetHomeLayoutWith(host, ownerIdOrOpts = undefined, maybeOpts = {}) {
    const m = hostMem(host);
    if (!m) return false;
    let ownerId = '';
    let o = isPlain(maybeOpts) ? maybeOpts : {};
    if (isPlain(ownerIdOrOpts)) {
        o = ownerIdOrOpts;
        ownerId = typeof o.ownerId === 'string' ? o.ownerId : '';
    } else if (typeof ownerIdOrOpts === 'string') {
        ownerId = ownerIdOrOpts;
    }
    const oid = ownerId ? (slugId(ownerId) || ownerId.trim()) : '';
    if (oid) {
        if (!isSafeKey(oid)) return false;
        if (isPlain(m.homeLayouts) && hasOwn(m.homeLayouts, oid)) delete m.homeLayouts[oid];
    } else {
        delete m.homeLayout;
        if (o.all === true) m.homeLayouts = {};
    }
    if (typeof host?.saveMemory === 'function') host.saveMemory();
    if (typeof host?.rebuildEngine === 'function') host.rebuildEngine();
    if (o.showApps && typeof host?.isPopoutOpen === 'function' && host.isPopoutOpen() && host.state?.pop) {
        host.state.pop.screen = 'apps';
    }
    if (typeof host?.refreshPopout === 'function') host.refreshPopout();
    return true;
}

/** Handle a validated `d.phx === 'homelayout'` message (caller checks `ownerMatches()`). */
export function handleHomeLayoutMessage(host, ownerId, msg) {
    const oid = normOwner(host, ownerId);
    if (!oid || !isPlain(msg) || isActiveSnoopFor(host, oid) || isPopLockedWith(host, oid)) return null;
    const payload = isPlain(msg.patch) ? msg.patch : msg.layout;
    if (!payload) return null;
    if (msg.refresh === true && typeof host?.isPopoutOpen === 'function' && host.isPopoutOpen() && host.state?.pop) {
        host.state.pop.screen = 'apps';
    }
    return setHomeLayoutWith(host, oid, payload, { refresh: msg.refresh === true });
}

/* ------------------------------------------------------------------ Shell HTML Renderers */

/** Render an app icon with optional safe raster `<img>` and emoji fallback (zero inline `onerror=`). */
export function renderAppIconHtml(app, iconUrl = '') {
    const emoji = esc((app && app.icon) || '');
    const safeUrl = safeImgSrc(iconUrl, { allowBlob: false });
    if (safeUrl) {
        return `<img class="qt-app-ic-img" src="${esc(safeUrl)}" alt="" data-icon-img="1"><span class="qt-app-ic-fb">${emoji || '📱'}</span>`;
    }
    return emoji;
}

/** Render the notch-safe status bar (clock on left, spacer for centered notch, status icons on right). */
export function renderStatusBar({
    time = '', carrier = 'Net', signalLabel = '', signal = 4, noSig = false,
    airplane = false, dnd = false, battery = 84, charging = false,
    interactive = false, noServiceLabel = 'No Service',
} = {}) {
    const bat = clamp(Math.round(Number(battery) || 0), 0, 100);
    const low = bat <= 15 && !charging;
    const sig = (airplane || noSig) ? 0 : clamp(Math.round(Number.isFinite(Number(signal)) ? Number(signal) : 4), 0, 4);
    const bars = [1, 2, 3, 4].map(i => `<span class="${i <= sig ? 'is-on' : 'is-dim'}"></span>`).join('');
    const leftCarrier = airplane ? 'Airplane' : (noSig || sig === 0 ? noServiceLabel : carrier);
    const rightSig = airplane
        ? '<span class="qt-status-ic" data-status-airplane="1" title="Airplane mode">✈</span>'
        : `<div class="qt-signal${sig === 0 ? ' is-off' : ''}" data-signal="${sig}">${bars}</div>${sig > 0 && signalLabel ? `<span class="qt-status-sig">${esc(signalLabel)}</span>` : ''}`;
    return `<div class="qt-status-bar"${interactive ? ' data-act="nc" title="Notifications & controls"' : ''}>`
        + `<div class="qt-status-side qt-status-left"${interactive ? ' data-act="nc"' : ''}>`
        + `<span class="qt-status-time">${esc(time)}</span>`
        + (leftCarrier ? `<span class="qt-status-carrier">${esc(leftCarrier)}</span>` : '')
        + `</div>`
        + `<div class="qt-status-spacer" aria-hidden="true"></div>`
        + `<div class="qt-status-side qt-status-right"${interactive ? ' data-act="cc" title="Control Center"' : ''}>`
        + (dnd ? '<span class="qt-status-ic" data-status-dnd="1" title="Do Not Disturb">🌙</span>' : '')
        + rightSig
        + `<div class="qt-battery${charging ? ' is-charging' : ''}"><div class="qt-battery-body"><div class="qt-battery-level${low ? ' is-low' : ''}${charging ? ' is-charging' : ''}" style="width:${bat}%;"></div></div><div class="qt-battery-tip"></div><div class="qt-battery-text${low ? ' is-low' : ''}">${charging ? '⚡' : ''}${bat}%</div></div>`
        + `</div></div>`;
}

const isDeletedOrPurged = it => !!(it && typeof it === 'object' && (
    it.deleted === true || it.deletedAt != null || it.status === 'deleted' || it.purged === true
));
const isNoteBlocked = it => !!(it && typeof it === 'object' && (
    it.locked || it.hideFromMe || it.hidden || isDeletedOrPurged(it)
));
const noteLegacyHash = n => {
    const title = (n && typeof n === 'object' && !Array.isArray(n) ? n.title : (Array.isArray(n) ? n[0] : '')) || '';
    const body = (n && typeof n === 'object' && !Array.isArray(n) ? n.body : (Array.isArray(n) ? n[1] : (typeof n === 'string' ? n : ''))) || '';
    return hash32(String(title) + '|' + String(body));
};
function mergeNotesFeed(extraList, thList, { notesModel = null, blockedNoteIds = null } = {}) {
    const ex = Array.isArray(extraList) ? extraList : [];
    const thl = Array.isArray(thList) ? thList : [];
    if (!thl.length) return ex.slice();
    const blocked = new Set();
    const addNote = n => {
        if (!n || typeof n !== 'object' || Array.isArray(n)) return;
        if (n.id) blocked.add(String(n.id));
        if (n.legacyKey) blocked.add('lk:' + String(n.legacyKey));
        blocked.add('lk:' + noteLegacyHash(n));
    };
    if (blockedNoteIds) {
        for (const id of blockedNoteIds) if (id) blocked.add(String(id));
    }
    for (const n of ex) if (isNoteBlocked(n)) addNote(n);
    if (isPlain(notesModel)) {
        if (Array.isArray(notesModel.items)) for (const n of notesModel.items) if (isNoteBlocked(n)) addNote(n);
        if (Array.isArray(notesModel.deleted)) for (const n of notesModel.deleted) addNote(n);
    }
    if (!blocked.size) return [...ex, ...thl];
    const filteredTh = thl.filter(n => {
        if (!n) return false;
        if (typeof n === 'object' && !Array.isArray(n)) {
            if (isNoteBlocked(n)) return false;
            if (n.id && blocked.has(String(n.id))) return false;
            if (n.legacyKey && (blocked.has(String(n.legacyKey)) || blocked.has('lk:' + String(n.legacyKey)))) return false;
        }
        const lk = noteLegacyHash(n);
        return !blocked.has(lk) && !blocked.has('lk:' + lk) && !blocked.has('nt_' + lk);
    });
    return [...ex, ...filteredTh];
}

function isPhotoSafe(p, ownerId, { canSee = null, isNeverFor = null } = {}) {
    if (!p || typeof p !== 'object' || !p.img) return false;
    if (p.hideFromMe === true || p.locked === true || p.hidden === true || p.userHidden === true || p.unseen === true) return false;
    if (isDeletedOrPurged(p) || p.album === 'hidden' || p.album === 'deleted') return false;
    if (p.revealState === 'locked' || p.revealState === 'hidden' || p.revealState === 'held') return false;
    if (typeof isNeverFor === 'function' && isNeverFor(p.img, ownerId)) return false;
    if (typeof canSee === 'function') {
        if (!canSee(p.img, ownerId)) return false;
        if (p.key && p.key !== p.img && !canSee(p.key, ownerId)) return false;
        if (p.id && p.id !== p.img && p.id !== p.key && !canSee(p.id, ownerId)) return false;
    }
    return true;
}

/** Render the 5 toggleable zero-token live home-screen widgets. */
export function renderHomeWidgets({
    widgets = DEFAULT_WIDGETS, time = '', dateText = '', loc = '',
    story = {}, owner = {}, extraFeeds = {}, th = null, photoRoll = null,
    device = {}, allApps = [], canSee = null, isNeverFor = null,
    photoUrl = null, hasSpoiler = null, notesModel = null, blockedNoteIds = null,
} = {}) {
    const enabled = Array.isArray(widgets) ? widgets : DEFAULT_WIDGETS;
    if (!enabled.length) return '';
    const activeApps = (allApps || []).filter(a => a && !a.disabled && a.hidden !== true);
    const appIds = new Set(activeApps.map(a => a.id));
    const hasApp = id => appIds.has(id) || activeApps.some(a => a.type === id);
    const appIdOf = (id, fb) => { const a = activeApps.find(x => x.id === id || x.type === id); return a ? a.id : fb; };
    const feedOf = (id, fb) => {
        const aid = appIdOf(id, fb);
        return {
            aid,
            list: [
                ...((extraFeeds && hasOwn(extraFeeds, aid) && Array.isArray(extraFeeds[aid])) ? extraFeeds[aid] : []),
                ...((th && th.feeds && hasOwn(th.feeds, aid) && Array.isArray(th.feeds[aid])) ? th.feeds[aid] : []),
            ],
        };
    };
    const safeTxt = t => !(typeof hasSpoiler === 'function' && t && hasSpoiler(String(t)));
    const oid = (owner && owner.id) || '';
    const oidSlug = slugId(oid);
    const ownerOk = it => !it.owner || (!!oidSlug && slugId(it.owner) === oidSlug);
    const parts = [];

    for (const wid of enabled) {
        if (wid === 'clock-weather') {
            const wx = isPlain(story.weather) ? story.weather : {};
            const td = Array.isArray(wx.week) ? wx.week.find(d => d && d.today && d.cond) : null;
            const fmtT = f => f == null ? '' : (wx.units === 'C' ? Math.round((f - 32) * 5 / 9) + '°' : Math.round(f) + '°');
            const condKey = td && typeof td.cond === 'string' && !BAD_KEYS.has(td.cond) && !(td.cond in Object.prototype) ? td.cond : '';
            const wxNight = wx.isNight === true;
            const customCond = (condKey && isPlain(wx.conditions) && hasOwn(wx.conditions, condKey) && isPlain(wx.conditions[condKey])) ? wx.conditions[condKey] : null;
            const wxIc = td ? cleanStr(
                (customCond && ((wxNight && customCond.nightIcon) || customCond.icon))
                || (wxNight && condKey && hasOwn(WEATHER_NIGHT_ICONS, condKey) ? WEATHER_NIGHT_ICONS[condKey] : '')
                || (condKey && hasOwn(WEATHER_ICONS, condKey) ? WEATHER_ICONS[condKey] : '')
                || (typeof td.icon === 'string' ? td.icon : '')
                || (wxNight ? '🌙' : '🌤️'),
                12,
            ) || (wxNight ? '🌙' : '🌤️') : '🌤️';
            const wxLb = td ? cleanStr(
                (customCond && ((wxNight && customCond.nightLabel) || customCond.label))
                || (wxNight && condKey === 'sunny' ? 'Clear' : '')
                || (condKey && hasOwn(WEATHER_LABELS, condKey) ? WEATHER_LABELS[condKey] : '')
                || (typeof td.label === 'string' ? td.label : '')
                || String(td.cond || ''),
                40,
            ) : '';
            const curF = td ? (td.now != null ? td.now : (isPlain(wx.current) && wx.current.f != null ? wx.current.f : td.hi)) : null;
            const wxHtml = td
                ? `<div class="qt-w-wx"${hasApp('weather') ? ` data-go="${esc(appIdOf('weather', 'weather'))}"` : ''}><span>${esc(wxIc)}</span><b>${esc(fmtT(curF))}</b><small>${esc(wxLb)}</small></div>`
                : '';
            parts.push(`<div class="qt-widget qt-widget--clock-weather" data-widget="clock-weather"><div class="qt-home-time">${esc(time)}</div><div class="qt-home-date">${esc(dateText)}${loc ? ' · ' + esc(loc) : ''}</div>${wxHtml}</div>`);
        } else if (wid === 'next-event') {
            const ck = isPlain(story.clock) ? story.clock : {};
            const today = String(ck.date || '');
            const todayDay = Number(ck.day) || 0;
            const sched = (Array.isArray(story.appSchedule) ? story.appSchedule : [])
                .filter(b => b && b.owner === oid && b.status !== 'cancelled' && !b.hideFromMe && !b.hidden && !b.locked)
                .map(b => ({ title: String(b.title || 'Event'), date: String(b.date || ''), day: Number(b.day) || 0, time: String(b.time || '') }));
            const { aid: cApp, list: calFeed } = feedOf('calendar', 'calendar');
            const cal = calFeed
                .filter(e => e && typeof e === 'object' && !Array.isArray(e) && !e.hideFromMe && !e.hidden && !e.locked && ownerOk(e) && (e.title || e.date))
                .map(e => ({ title: String(e.title || 'Event'), date: String(e.date || ''), day: Number(e.day) || 0, time: String(e.time || '') }));
            const whenOf = e => [e.date || (e.day ? `Day ${e.day}` : ''), e.time].filter(Boolean).join(' · ');
            const upcoming = [...sched, ...cal]
                .filter(e => { const w = whenOf(e); return safeTxt(e.title) && safeTxt(w) && safeTxt(`${e.title} ${w}`); })
                .filter(e => {
                    if (/^\d{4}-\d{2}-\d{2}$/.test(e.date) && today) return e.date >= today;
                    if (e.day && todayDay) return e.day >= todayDay;
                    return true;
                })
                .sort((a, b) => (a.date || `Day ${String(a.day || 9999).padStart(5, '0')}`).localeCompare(b.date || `Day ${String(b.day || 9999).padStart(5, '0')}`));
            const ev = upcoming[0];
            const go = hasApp('calendar') ? ` data-go="${esc(cApp)}"` : '';
            const when = ev ? whenOf(ev) : '';
            parts.push(`<div class="qt-widget qt-widget--card glass" data-widget="next-event"${go}><small>📅 Next event</small>${ev ? `<b>${esc(ev.title)}</b>${when ? `<span>${esc(when)}</span>` : ''}` : '<span>No upcoming events</span>'}</div>`);
        } else if (wid === 'pinned-note') {
            const nApp = appIdOf('notes', 'notes');
            const exNotes = (extraFeeds && hasOwn(extraFeeds, nApp) && Array.isArray(extraFeeds[nApp])) ? extraFeeds[nApp] : [];
            const thNotes = (th && th.feeds && hasOwn(th.feeds, nApp) && Array.isArray(th.feeds[nApp])) ? th.feeds[nApp] : [];
            const rawNotes = mergeNotesFeed(exNotes, thNotes, { notesModel, blockedNoteIds });
            const notes = rawNotes.slice(-20).reverse().map((n, i) => {
                if (typeof n === 'string') return { title: n.slice(0, 32), body: n, idx: i };
                if (Array.isArray(n)) return { title: String(n[0] || 'Note'), body: String(n[1] || ''), idx: i };
                if (!n || typeof n !== 'object' || isNoteBlocked(n) || !ownerOk(n)) return null;
                return { title: String(n.title || 'Note'), body: String(n.body || ''), pinned: !!n.pinned, idx: i };
            }).filter(n => n && safeTxt(`${n.title} ${n.body}`));
            const pick = notes.find(n => n.pinned) || notes[0] || null;
            const go = hasApp('notes') ? ` data-go="${esc(pick ? `${nApp}-${pick.idx}` : nApp)}"` : '';
            parts.push(`<div class="qt-widget qt-widget--card glass" data-widget="pinned-note"${go}><small>📝 ${pick && pick.pinned ? 'Pinned note' : 'Note'}</small>${pick ? `<b>${esc(pick.title)}</b><span>${esc(pick.body.slice(0, 72))}</span>` : '<span>No notes yet</span>'}</div>`);
        } else if (wid === 'photo-frame') {
            const roll = Array.isArray(photoRoll) ? photoRoll : [];
            let chosen = null, url = '';
            for (const p of roll) {
                if (!isPhotoSafe(p, oid, { canSee, isNeverFor })) continue;
                const imgStr = String(p.img || '');
                if (!safeTxt(imgStr) || !safeTxt(imgStr.replace(/[_/\\.-]+/g, ' '))) continue;
                const rawU = typeof photoUrl === 'function' ? photoUrl(p.img, p.by || oid, oid) : '';
                const u = safeImgSrc(rawU, { allowBlob: true });
                if (!u) continue;
                chosen = p;
                url = u;
                break;
            }
            const cap = (chosen && chosen.caption && safeTxt(chosen.caption)) ? String(chosen.caption).slice(0, 60) : '';
            const go = hasApp('gallery') ? ` data-go="${esc(appIdOf('gallery', 'gallery'))}"` : '';
            parts.push(chosen
                ? `<div class="qt-widget qt-widget--photo glass" data-widget="photo-frame"${go}><img src="${esc(url)}" alt="${esc(cap)}" data-fallback-hide="1">${cap ? `<span>${esc(cap)}</span>` : ''}</div>`
                : `<div class="qt-widget qt-widget--card glass" data-widget="photo-frame"${go}><small>🖼️ Photo frame</small><span>No visible photos</span></div>`);
        } else if (wid === 'now-playing') {
            const np = normalizeNowPlaying(device && device.nowPlaying) || normalizeNowPlaying(story && story.nowPlaying);
            if (!np || !safeTxt(`${np.title} ${np.artist}`)) continue;
            const go = hasApp('music') ? ` data-go="${esc(appIdOf('music', 'music'))}"` : '';
            parts.push(`<div class="qt-widget qt-widget--card qt-widget--np glass" data-widget="now-playing"${go}><small>♪ ${np.playing ? 'Now playing' : 'Paused'}</small><b>${esc(np.title)}</b>${np.artist ? `<span>${esc(np.artist)}</span>` : ''}</div>`);
        }
    }
    return parts.length ? `<div class="qt-widgets">${parts.join('')}</div>` : '';
}

/** Render the home screen (widgets, search bar, launcher grid/folders/list, edit panel, and bottom dock). */
export function renderHomeScreen({
    allApps = [], layout = null, badgeInfo, totalOf, iconUrlOf = null,
    interactive = false, time = '', dateText = '', loc = '',
    story = {}, owner = {}, extraFeeds = {}, th = null, photoRoll = null,
    device = {}, canSee = null, isNeverFor = null, photoUrl = null, hasSpoiler = null,
    notesModel = null, blockedNoteIds = null,
} = {}) {
    const visible = allApps.filter(a => a && isSafeKey(a.id) && a.id !== 'phxplot' && a.type !== 'plot' && a.hidden !== true);
    const res = (layout && Array.isArray(layout.items) && Array.isArray(layout.dock) && Array.isArray(layout.widgets) && layout.launcher)
        ? layout
        : resolveHomeLayout(visible, layout);
    const byId = new Map(visible.map(a => [a.id, a]));
    const icOf = a => renderAppIconHtml(a, typeof iconUrlOf === 'function' ? iconUrlOf(a) : '');
    const tileHtml = (a, { inDock = false, withHid = true } = {}) => {
        const bi = badgeInfo(a.id);
        const b = bi.unread;
        const shOnly = b > 0 && bi.personal === 0 && bi.shared > 0;
        const hidAttr = (!inDock && withHid) ? ` data-hid="a:${esc(a.id)}"` : '';
        return `<div class="qt-app${inDock ? ' qt-dock-app' : ''}" data-go="${esc(a.id)}"${hidAttr} data-badge="${b}" data-personal="${bi.personal}" data-shared="${bi.shared}" data-seen="${esc(a.id)}" data-total="${a.id === 'chats' ? '' : totalOf(a.id)}"><div class="qt-app-ic" style="background:${safeCol(a.color, '#64748b')}">${icOf(a)}</div><div class="qt-app-lb">${esc(a.label)}</div>${b ? `<span class="qt-badge${shOnly ? ' is-shared' : ''}">${b}</span>` : ''}</div>`;
    };
    const folderHtml = (f, i) => {
        let n = 0, p = 0, sh = 0;
        for (const id of f.apps) { const bi = badgeInfo(id); n += bi.unread; p += bi.personal; sh += bi.shared; }
        const shOnly = n > 0 && p === 0 && sh > 0;
        const minis = f.apps.slice(0, 9).map(id => byId.get(id)).filter(Boolean)
            .map(a => `<i style="background:${safeCol(a.color, '#64748b')}">${icOf(a)}</i>`).join('');
        return `<div class="qt-app qt-folder" data-folder="${i}" data-hid="f:${i}" data-badge="${n}"><div class="qt-app-ic qt-folder-ic">${minis}</div><div class="qt-app-lb">${esc(f.name)}</div>${n ? `<span class="qt-badge${shOnly ? ' is-shared' : ''}">${n}</span>` : ''}</div>`;
    };

    const widgetsHtml = renderHomeWidgets({
        widgets: res.widgets, time, dateText, loc, story, owner, extraFeeds, th,
        photoRoll, device, allApps: visible, canSee, isNeverFor, photoUrl, hasSpoiler,
        notesModel, blockedNoteIds,
    });
    const flatOrder = [];
    for (const x of res.items) {
        if (typeof x === 'string') { if (byId.has(x)) flatOrder.push(byId.get(x)); }
        else if (x && Array.isArray(x.apps)) for (const id of x.apps) if (byId.has(id)) flatOrder.push(byId.get(id));
    }
    const gridBody = res.launcher === 'folders'
        ? res.items.map((x, i) => typeof x === 'string' ? (byId.has(x) ? tileHtml(byId.get(x)) : '') : folderHtml(x, i)).join('')
        : flatOrder.map(a => tileHtml(a, { withHid: false })).join('');

    const barHtml = `<div class="qt-home-bar"><button type="button" class="qt-home-search glass" data-go="phxsearch">⌕ Search phone</button>${interactive ? '<button type="button" class="qt-home-edit glass" data-act="home-edit" title="Edit home screen">✎</button>' : ''}</div>`;

    let editHtml = '';
    if (interactive) {
        const dockSet = new Set(res.dock);
        const wSet = new Set(res.widgets);
        const folders = res.items.map((x, i) => (typeof x === 'string' ? null : { x, i })).filter(Boolean);
        editHtml = `<div class="qt-edit-panel glass" data-edit-panel data-dock="${esc(JSON.stringify(res.dock))}" data-widgets="${esc(JSON.stringify(res.widgets))}" hidden>`
            + `<div class="qt-edit-h">Launcher</div><div class="qt-edit-chips">${[['folders', 'Folders'], ['grid', 'Grid'], ['list', 'List']].map(([v, l]) => `<button type="button" class="qt-echip${res.launcher === v ? ' is-on' : ''}" data-act="home-launcher" data-v="${v}">${l}</button>`).join('')}</div>`
            + `<div class="qt-edit-h">Widgets</div><div class="qt-edit-chips">${WIDGET_META.map(w => `<button type="button" class="qt-echip${wSet.has(w.id) ? ' is-on' : ''}" data-act="home-widget" data-w="${w.id}">${w.icon} ${esc(w.label)}</button>`).join('')}</div>`
            + `<div class="qt-edit-h">Dock (${res.dock.length}/${MAX_DOCK})</div><div class="qt-edit-chips">${visible.map(a => `<button type="button" class="qt-echip${dockSet.has(a.id) ? ' is-on' : ''}" data-act="home-dock" data-app="${esc(a.id)}">${esc(a.icon || '')} ${esc(a.label)}</button>`).join('')}</div>`
            + `<div class="qt-edit-fwrap" data-edit-folders-wrap${folders.length ? '' : ' hidden'}><div class="qt-edit-h">Folders</div><div class="qt-edit-folders">${folders.map(({ x, i }) => `<div class="qt-edit-frow"><span>${esc(x.name)} (${x.apps.length})</span><button type="button" class="qt-echip" data-act="home-rename" data-i="${i}">Rename</button><button type="button" class="qt-echip" data-act="home-dissolve" data-i="${i}">Dissolve</button></div>`).join('')}</div></div>`
            + `<div class="qt-edit-foot"><button type="button" class="qt-echip" data-act="home-reset">↺ Reset layout</button><button type="button" class="qt-echip is-on" data-act="home-edit">Done</button></div>`
            + `</div>`;
    }

    const dockApps = res.dock.map(id => byId.get(id)).filter(Boolean);
    const dockHtml = dockApps.length ? `<div class="qt-dock glass" data-dock-bar>${dockApps.map(a => tileHtml(a, { inDock: true, withHid: false })).join('')}</div>` : '';
    const gridHtml = `<div class="qt-grid qt-grid--${esc(res.launcher)}" data-home="${esc(JSON.stringify(res.items))}" data-launcher="${esc(res.launcher)}">${gridBody}</div>`;
    const tilesHtml = `<div class="qt-tiles" hidden>${visible.map(a => tileHtml(a)).join('')}</div>`;
    return {
        paneHtml: `${widgetsHtml}${barHtml}${editHtml}${gridHtml}${tilesHtml}`,
        dockHtml,
        layout: res,
    };
}

/* ------------------------------------------------------------------ Notifications, NC, CC & Lock Screen */

/** Build POV-scoped `Personal` and `Shared world` notification lists using themed `appLabelFn`. */
export function buildNotifications({
    ownerKey = '', ownerId = '', th = null, chat = null, chats = [], extraFeeds = {},
    sharedUpdates = null, badges = null, allApps = [], theme = null,
    dismissed = [], appLabelFn = (id, fb) => fb || id, hasSpoiler = null,
    canSee = null, isNeverFor = null, interactive = false,
} = {}) {
    const oid = slugId(ownerId || (th && th.owner && th.owner.id) || ownerKey);
    const dis = dismissed instanceof Set ? dismissed : new Set(Array.isArray(dismissed) ? dismissed : []);
    const safe = txt => !(typeof hasSpoiler === 'function' && txt && hasSpoiler(String(txt)));
    const visibleById = new Map((allApps || []).map(a => [a.id, a]));
    const iconOf = (id, fb) => (visibleById.get(id) && visibleById.get(id).icon) || fb;
    const personal = [];
    const shared = [];
    const seenIds = new Set();
    const push = (list, item) => {
        if (!item || !item.id || seenIds.has(item.id) || dis.has(item.id)) return;
        if (!safe(`${item.title || ''} ${item.text || ''}`)) return;
        seenIds.add(item.id);
        list.push(item);
    };

    const msgsLabel = appLabelFn('chats', 'Messages');
    const phoneLabel = appLabelFn('phone', 'Phone');
    const msgs = (th && Array.isArray(th.messages)) ? th.messages : [];
    const ckey = (th && th.ckey) || '';
    const occ = new Map();
    const stableId = (prefix, sig) => {
        const n = (occ.get(sig) || 0) + 1;
        occ.set(sig, n);
        return `${prefix}:${hash32(n === 1 ? sig : `${sig}|#${n}`)}`;
    };
    msgs.forEach(m => {
        if (!m || m.hideFromMe || m.hidden || m.locked) return;
        if (m.kind === 'event' && m.ev === 'ALERT' && m.alert && !m.alert.hideFromMe) {
            const lbl = appLabelFn(m.alert.app, m.alert.app || 'Notification');
            const id = stableId('alert', `${ckey}|${m.time || ''}|${m.alert.app}|${m.alert.text}`);
            push(personal, { id, scope: 'personal', appId: 'chats', app: lbl, icon: '🔔', title: lbl, text: String(m.alert.text || ''), time: m.time || '', go: 'chat', ckey: '' });
        } else if (m.kind === 'event' && m.ev === 'CALL' && m.state !== 'outgoing' && m.other && !m.other.hideFromMe && m.other.key !== ownerKey) {
            const txt = m.state === 'voicemail' ? appTerm(theme, 'phone', 'newVoicemail', 'New voicemail') : appTerm(theme, 'phone', 'missed', 'Missed call');
            const id = stableId('call', `${ckey}|${m.time || ''}|${m.other.id}|${m.state}`);
            push(personal, { id, scope: 'personal', appId: 'phone', app: phoneLabel, icon: iconOf('phone', '📞'), title: m.other.handle || m.other.name || 'Call', text: txt, time: m.time || '', go: visibleById.has('phone') ? 'phone' : 'chat', ckey: '' });
        } else if (m.kind !== 'event' && m.kind !== 'typing' && m.cfg && !m.cfg.hideFromMe && m.cfg.key !== ownerKey) {
            const body = m.kind === 'text' ? String(m.text || '') : m.kind === 'meme' ? 'sent a meme' : m.kind === 'loc' ? 'shared a location' : m.kind === 'unsent' ? 'unsent a message' : 'sent a photo';
            const title = (chat && chat.kind === 'group') ? chat.title : m.cfg.handle;
            const text = ((chat && chat.kind === 'group') ? m.cfg.handle + ': ' : '') + body;
            const id = stableId('msg', `${ckey}|${m.time || ''}|${m.cfg.id}|${body}`);
            push(personal, { id, scope: 'personal', appId: 'chats', app: msgsLabel, icon: iconOf('chats', '💬'), title, text, time: m.time || '', go: 'chat', ckey: '' });
        }
    });

    // Unread other chats on this phone (versioned so new messages after a dismiss are not muted).
    (Array.isArray(chats) ? chats : []).forEach((c, i) => {
        if (!c || c.hideFromMe || c.hidden || c.cur || !(Number(c.unread) > 0)) return;
        const ver = (c.total != null && Number.isFinite(Number(c.total)))
            ? `${Number(c.total)}-${hash32(`${c.preview || ''}|${c.unread}`)}`
            : hash32(`${c.preview || ''}|${c.unread}`);
        const id = `chat:${c.ckey || i}:${ver}`;
        const go = (interactive && c.story) ? '' : `convo-${i}`;
        push(personal, {
            id, scope: 'personal', appId: 'chats', app: msgsLabel, icon: iconOf('chats', '💬'),
            title: String(c.name || 'Chat'), text: String(c.preview || `${c.unread} unread`),
            time: String(c.time || ''), go, ckey: (interactive && c.story) ? String(c.ckey || '') : '',
            unread: Number(c.unread) || 0,
        });
    });

    const latestSnippet = appId => {
        const list = (extraFeeds && hasOwn(extraFeeds, appId) && Array.isArray(extraFeeds[appId])) ? extraFeeds[appId] : [];
        const last = list.length ? list[list.length - 1] : null;
        if (!last) return '';
        const appObj = visibleById.get(appId);
        const isMediaApp = appId === 'gallery' || appId === 'camera' || !!(appObj && (appObj.type === 'gallery' || appObj.type === 'camera'));
        if (typeof last === 'string') {
            if (isMediaApp && !isPhotoSafe({ img: last }, oid, { canSee, isNeverFor })) return '';
            return safe(last) ? last.slice(0, 100) : '';
        }
        if (typeof last !== 'object' || last.hideFromMe || last.locked || last.hidden || last.userHidden || isDeletedOrPurged(last)) return '';
        if (last.owner && (!oid || slugId(last.owner) !== oid)) return '';
        if ((isMediaApp || last.img) && !isPhotoSafe(last, oid, { canSee, isNeverFor })) return '';
        const raw = String(last.subject || last.title || last.text || last.body || last.caption || '');
        return safe(raw) ? raw.slice(0, 100) : '';
    };

    // Personal unread from other apps via Phase 4A monotonic badges.
    if (isPlain(badges)) {
        for (const [appId, v] of Object.entries(badges)) {
            if (!isSafeKey(appId) || appId === 'chats' || appId === 'phone' || !visibleById.has(appId)) continue;
            const pCount = isPlain(v) ? Math.max(0, Number(v.personal) || 0) : Math.max(0, Number(v) || 0);
            if (!pCount) continue;
            const lbl = appLabelFn(appId, appId);
            const total = isPlain(v) && Number.isFinite(v.total) ? v.total : pCount;
            push(personal, {
                id: `app:${appId}:${total}`, scope: 'personal', appId, app: lbl, icon: iconOf(appId, '📱'),
                title: lbl, text: latestSnippet(appId) || `${pCount} new`, time: '', go: appId, ckey: '', unread: pCount,
            });
        }
    }

    // Shared world updates (from Phase 4A computeSharedUpdates + badge fallback).
    const sharedSeenApps = new Set();
    const shItems = Array.isArray(sharedUpdates) ? sharedUpdates : (isPlain(sharedUpdates) && Array.isArray(sharedUpdates.items) ? sharedUpdates.items : []);
    for (const su of shItems) {
        if (!su || !isSafeKey(su.id) || !(Number(su.unread) > 0)) continue;
        if (visibleById.size && !visibleById.has(su.id)) continue;
        let shUnread = Math.max(0, Math.floor(Number(su.unread) || 0));
        if (isPlain(badges)) {
            const bv = hasOwn(badges, su.id) ? badges[su.id] : null;
            const bShared = isPlain(bv) ? Math.max(0, Math.floor(Number(bv.shared) || 0)) : 0;
            if (!bShared) continue;
            shUnread = bShared;
        }
        sharedSeenApps.add(su.id);
        const lbl = appLabelFn(su.id, su.label || su.id);
        push(shared, {
            id: `shared:${su.id}:${su.seq ?? shUnread}`, scope: 'shared', appId: su.id, app: lbl,
            icon: iconOf(su.id, su.icon || '🌐'), title: lbl,
            text: latestSnippet(su.id) || `${shUnread} new update${shUnread === 1 ? '' : 's'}`,
            time: '', go: su.id, ckey: '', unread: shUnread,
        });
    }
    if (isPlain(badges)) {
        for (const [appId, v] of Object.entries(badges)) {
            if (!isSafeKey(appId) || sharedSeenApps.has(appId) || !visibleById.has(appId) || !isPlain(v)) continue;
            const shCount = Math.max(0, Number(v.shared) || 0);
            if (!shCount) continue;
            const lbl = appLabelFn(appId, appId);
            push(shared, {
                id: `shared:${appId}:${v.total ?? shCount}`, scope: 'shared', appId, app: lbl,
                icon: iconOf(appId, '🌐'), title: lbl,
                text: latestSnippet(appId) || `${shCount} new update${shCount === 1 ? '' : 's'}`,
                time: '', go: appId, ckey: '', unread: shCount,
            });
        }
    }

    const pOut = personal.slice(-40).reverse();
    const sOut = shared.slice(0, 40);
    return { personal: pOut, shared: sOut, all: [...pOut, ...sOut] };
}

/** Render the cross-app Notification Center & Control Center shade. */
export function renderNotificationCenter({
    personal = [], shared = [], device = {}, look = {}, launcher = DEFAULT_LAUNCHER,
    theme = null, carrier = 'Net', signalLabel = '', locked = false,
} = {}) {
    const dev = normalizeDeviceState(device);
    const lk = Object.assign({}, DEFAULT_PHONE_LOOK, isPlain(look) ? look : {});
    const isLocked = !!locked;
    const hideRows = isLocked && (!!dev.passcode || dev.dnd);
    const pRows = hideRows ? [] : (Array.isArray(personal) ? personal : []);
    const sRows = hideRows ? [] : (Array.isArray(shared) ? shared : []);
    const row = n => {
        const u = Math.max(0, Math.floor(Number(n.unread) || 0));
        return `<div class="qt-lock-note qt-nc-row glass" data-nid="${esc(n.id)}">`
            + `<div class="qt-nc-main" data-act="nc-open" data-nid="${esc(n.id)}" data-go-screen="${esc(n.go || '')}" data-ckey="${esc(n.ckey || '')}">`
            + `<small>${esc(n.icon || '🔔')} ${esc(n.app)}${n.time ? ' · ' + esc(n.time) : ''}${u > 1 ? ` · ${esc(u)}` : ''}</small>`
            + `<b>${esc(n.title)}</b><div>${esc(n.text)}</div></div>`
            + `<button type="button" class="qt-nc-x" data-act="nc-dismiss" data-nid="${esc(n.id)}" aria-label="Dismiss">✕</button></div>`;
    };
    const hasAny = pRows.length > 0 || sRows.length > 0;
    const ncTitle = appTerm(theme, 'lock', 'notifications', 'Notifications');
    const sigText = dev.airplane ? 'Airplane' : (dev.signal === 0 ? appTerm(theme, 'lock', 'noService', 'No Service') : `${dev.signal}/4${signalLabel ? ' ' + signalLabel : ''}`);
    const batText = `${dev.battery}%${dev.charging ? ' ⚡' : ''}`;
    const disAttr = isLocked ? ' disabled' : '';
    return `<div class="qt-nc" data-nc data-nc-view="nc">`
        + `<div class="qt-nc-head"><div class="qt-nc-tabs"><button type="button" class="qt-nc-tab is-on" data-nc-tab="nc">${esc(ncTitle)}</button><button type="button" class="qt-nc-tab" data-nc-tab="cc">Controls</button></div><div class="qt-nc-acts"><button type="button" class="qt-nc-mark" data-act="nc-markall"${isLocked ? ' hidden' : ''}>Mark all read</button><span data-act="nc" aria-label="Close">✕</span></div></div>`
        + `<div class="qt-nc-pane is-on" data-nc-pane="nc"><div class="qt-nc-list">`
        + `<div class="qt-nc-sec" data-nc-section="personal"${pRows.length ? '' : ' hidden'}><div class="qt-nc-sh">Personal</div>${pRows.map(row).join('')}</div>`
        + `<div class="qt-nc-sec" data-nc-section="shared"${sRows.length ? '' : ' hidden'}><div class="qt-nc-sh">Shared world</div>${sRows.map(row).join('')}</div>`
        + `<div class="qt-hint qt-nc-empty"${hasAny ? ' hidden' : ''}>No notifications</div>`
        + `</div></div>`
        + `<div class="qt-nc-pane qt-cc" data-nc-pane="cc" data-cc>`
        + `<div class="qt-cc-readout glass"><span>${esc(carrier || 'Net')} · ${esc(sigText)}</span><b>🔋 ${esc(batText)}</b>${dev.damage !== 'none' ? `<small>⚠ ${esc(dev.damage)}</small>` : ''}</div>`
        + `<div class="qt-cc-grid">`
        + `<button type="button" class="qt-cc-tile glass${dev.dnd ? ' is-on' : ''}" data-act="cc-toggle" data-k="dnd"${disAttr}>🌙<span>Focus / DND</span></button>`
        + `<button type="button" class="qt-cc-tile glass${dev.airplane ? ' is-on' : ''}" data-act="cc-toggle" data-k="airplane"${disAttr}>✈<span>Airplane</span></button>`
        + `<button type="button" class="qt-cc-tile glass${lk.sounds ? ' is-on' : ''}" data-act="cc-toggle" data-k="sounds"${disAttr}>🔊<span>Sounds</span></button>`
        + `<button type="button" class="qt-cc-tile glass" data-act="cc-lock">🔒<span>Lock now</span></button>`
        + `</div>`
        + `<div class="qt-cc-box glass"><small>Launcher</small><div class="qt-edit-chips">${[['folders', 'Folders'], ['grid', 'Grid'], ['list', 'List']].map(([v, l]) => `<button type="button" class="qt-echip${launcher === v ? ' is-on' : ''}" data-act="cc-launcher" data-v="${v}"${disAttr}>${l}</button>`).join('')}</div></div>`
        + `<div class="qt-cc-box glass"><label><small>Text size</small><input type="range" min="0.8" max="1.8" step="0.05" value="${esc(lk.textSize)}" data-cc-range="textSize"${disAttr}></label>`
        + `<label><small>Frost</small><input type="range" min="0" max="0.9" step="0.05" value="${esc(lk.frost)}" data-cc-range="frost"${disAttr}></label></div>`
        + `</div></div>`;
}

const LOCK_ALERT_KINDS = new Set(['wea', 'curfew', 'storm', 'decree', 'lockdown', 'amber', 'custom']);
const LOCK_ALERT_SEVS = new Set(['info', 'advisory', 'watch', 'warning', 'extreme']);
const LOCK_ALERT_ICONS = Object.freeze({
    wea: '⚠️', curfew: '🌙', storm: '⛈️', decree: '📜', lockdown: '🚨', amber: '🔔', custom: '📢',
});

/** Render broadcast alert cards for the lock screen; returns `''` when no eligible alerts exist. */
export function renderLockScreenAlerts(alerts = [], { passLocked = false, limit = 3 } = {}) {
    if (!Array.isArray(alerts) || !alerts.length) return '';
    const max = Math.max(1, Math.min(6, Math.round(Number(limit) || 3)));
    const cards = [];
    const scalarStr = v => (typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) ? String(v) : '';
    for (const a of alerts) {
        if (!isPlain(a) || a.hideFromMe === true || a.active === false || a.dismissed === true || a.showOnLock === false) continue;
        const targeted = a.isTargeted === true || (Array.isArray(a.targets) && a.targets.length > 0);
        if (passLocked && targeted) continue;
        const title = cleanStr(scalarStr(a.title), 120);
        const body = cleanStr(scalarStr(a.body), 300);
        if (!title && !body) continue;
        const kindRaw = (scalarStr(a.kind) || 'wea').trim().toLowerCase();
        const kind = LOCK_ALERT_KINDS.has(kindRaw) ? kindRaw : 'wea';
        const sevRaw = (scalarStr(a.severity) || 'warning').trim().toLowerCase();
        const sev = LOCK_ALERT_SEVS.has(sevRaw) ? sevRaw : 'warning';
        const icon = LOCK_ALERT_ICONS[kind] || '⚠️';
        const issuer = cleanStr(scalarStr(a.issuer) || 'Emergency Alert', 80);
        const time = cleanStr(scalarStr(a.time), 24);
        const id = cleanStr(scalarStr(a.id), 64);
        cards.push(
            `<div class="qt-lock-alert qt-alert--${sev} glass" role="alert" data-alert-kind="${kind}" data-alert-severity="${sev}"${id ? ` data-alert-id="${esc(id)}"` : ''}>`
            + `<small>${icon} ${esc(issuer)}${time ? ' · ' + esc(time) : ''}</small>`
            + (title ? `<b>${esc(title)}</b>` : '')
            + (body ? `<div>${esc(body)}</div>` : '')
            + `</div>`
        );
        if (cards.length >= max) break;
    }
    return cards.length ? `<div class="qt-lock-alerts">${cards.join('')}</div>` : '';
}

/** Render the story-date-driven lock screen (never falls back to `April 1`; supports passcode & preview suppression). */
export function renderLockScreen({
    active = false, time = '', clock = null, day = null, startWeekday = 0,
    carrier = 'Net', notes = [], alerts = [], device = {}, theme = null,
    hasSpoiler = null,
} = {}) {
    const dev = normalizeDeviceState(device);
    const dateText = formatThemeDate(clock, theme, { day, startWeekday, short: false });
    const shown = (Array.isArray(notes) ? notes : []).slice(0, 4);
    const more = Math.max(0, (Array.isArray(notes) ? notes.length : 0) - shown.length);
    const hasPass = !!dev.passcode;
    const suppress = !!(dev.dnd || hasPass);
    const noteHtml = shown.map(n => `<div class="qt-lock-note glass"><small>${esc(n.icon || '🔔')} ${esc(n.app)}${n.time ? ' · ' + esc(n.time) : ''}</small>${suppress ? '<div>Notification</div>' : `<b>${esc(n.title)}</b><div>${esc(n.text)}</div>`}</div>`).join('');
    const unlockLabel = appTerm(theme, 'lock', 'unlock', 'Tap to unlock');
    const safeHint = (dev.passcodeHint && !(typeof hasSpoiler === 'function' && hasSpoiler(dev.passcodeHint))) ? dev.passcodeHint : '';
    const unlockHtml = hasPass
        ? `<div class="qt-lock-pin"><input type="password" class="qt-lock-input" data-lock-input maxlength="12" placeholder="Enter passcode" aria-label="Passcode">${safeHint ? `<small class="qt-lock-phint">Hint: ${esc(safeHint)}</small>` : ''}<small class="qt-lock-err" data-lock-err></small><button type="button" class="qt-lock-hint" data-act="unlock">Unlock</button></div>`
        : `<div class="qt-lock-hint" data-act="unlock">${esc(unlockLabel)}</div>`;
    return `<div class="qt-screen qt-lock-screen${active ? ' is-active' : ''}" data-screen="lock"${hasPass ? ` data-has-passcode="1" data-pass-hash="${esc(passcodeHash(dev.passcode))}"` : ''}>`
        + `<div class="qt-lock-carrier">${esc(dev.airplane ? 'Airplane' : carrier)}${dev.dnd ? ' · 🌙 Focus' : ''}</div>`
        + `<div class="qt-lock-ic">🔒</div>`
        + `<div class="qt-lock-date">${esc(dateText)}</div>`
        + `<div class="qt-lock-time">${esc(time)}</div>`
        + renderLockScreenAlerts(alerts, { passLocked: hasPass })
        + `<div class="qt-lock-notes">${noteHtml}${more > 0 ? `<div class="qt-hint">+${more} more notification${more > 1 ? 's' : ''}</div>` : ''}</div>`
        + unlockHtml
        + `</div>`;
}

/* ------------------------------------------------------------------ POV-Scoped Global Search */

/**
 * Build a zero-token, strictly POV-scoped search index for the active phone.
 * Never includes other phones, `narrativeNote`, `hideFromMe` secrets, or locked/unseen photos.
 */
export function buildSearchIndex({
    ownerId = '', th = null, chats = [], history = [], hiddenChats = [],
    extraFeeds = {}, photoRoll = [], allApps = [], appLabelFn = (id, fb) => fb || id,
    canSee = null, isNeverFor = null, hasSpoiler = null, interactive = false,
    notesModel = null, blockedNoteIds = null, lockedApps = null, snoop = null,
} = {}) {
    const oid = slugId(ownerId) || String(ownerId || '').trim();
    if (!oid) return [];
    const hid = new Set(Array.isArray(hiddenChats) ? hiddenChats : []);
    const apps = Array.isArray(allApps) ? allApps : [];
    const lockedSet = new Set();
    if (Array.isArray(lockedApps)) {
        for (const x of lockedApps) if (typeof x === 'string' && x.trim()) lockedSet.add(x.trim());
    }
    if (isPlain(snoop) && Array.isArray(snoop.stillLockedApps)) {
        for (const x of snoop.stillLockedApps) if (typeof x === 'string' && x.trim()) lockedSet.add(x.trim());
    }
    const appIdOf = (id, type) => { const a = apps.find(x => x && (x.id === id || x.type === type)); return a ? a.id : id; };
    const isAppLocked = (id, type) => {
        if (!lockedSet.size) return false;
        if (lockedSet.has(id) || (type && lockedSet.has(type))) return true;
        const aid = appIdOf(id, type);
        return !!(aid && lockedSet.has(aid));
    };
    const appOk = (id, type) => !isAppLocked(id, type) && (!apps.length || apps.some(a => a && (a.id === id || a.type === type) && !a.disabled && a.hidden !== true));
    const safe = txt => !(typeof hasSpoiler === 'function' && txt && hasSpoiler(String(txt)));
    const out = [];
    const kindCounts = Object.create(null);
    const push = entry => {
        if (out.length >= MAX_SEARCH_ITEMS) return;
        const cap = hasOwn(SEARCH_KIND_CAPS, entry.kind) ? SEARCH_KIND_CAPS[entry.kind] : MAX_SEARCH_ITEMS;
        const curN = kindCounts[entry.kind] || 0;
        if (curN >= cap) return;
        const rawTitle = String(entry.title == null ? '' : entry.title);
        const rawSnippet = String(entry.snippet == null ? '' : entry.snippet);
        const rawPhoto = String(entry.photo == null ? '' : entry.photo);
        if (!safe(`${rawTitle} ${rawSnippet}`)) return;
        if (rawPhoto && (!safe(rawPhoto) || !safe(rawPhoto.replace(/[_/\\.-]+/g, ' ')))) return;
        const title = cleanStr(rawTitle, 90);
        const snippet = cleanStr(rawSnippet, 160);
        if (!title && !snippet) return;
        if (!safe(`${title} ${snippet}`)) return;
        kindCounts[entry.kind] = curN + 1;
        out.push({
            kind: entry.kind,
            appId: entry.appId,
            app: cleanStr(entry.app, 24),
            icon: entry.icon || '•',
            title: title || entry.app,
            snippet,
            go: entry.go || '',
            ckey: entry.ckey || '',
            photo: rawPhoto,
        });
    };

    // 1. Texts (active thread + owner's visible chat summaries; fail-closed on missing members).
    if (appOk('chats', 'chats')) {
        const chatsLbl = appLabelFn('chats', 'Messages');
        const hasMember = list => Array.isArray(list) && list.some(id => slugId(id) === oid);
        const thOwned = !!(th && !th.hideFromMe && (!th.owner || !th.owner.id || slugId(th.owner.id) === oid));
        if (thOwned && th.chat && !th.chat.hideFromMe && hasMember(th.chat.members) && !hid.has(th.ckey)) {
            for (const m of (Array.isArray(th.messages) ? th.messages : []).slice(-60)) {
                if (!m || m.hideFromMe || (m.kind !== 'text' && m.kind !== 'loc')) continue;
                const txt = m.kind === 'loc' ? String(m.place || '') : String(m.text || '');
                if (!txt.trim()) continue;
                push({ kind: 'texts', appId: 'chats', app: chatsLbl, icon: '💬', title: th.chat.title || chatsLbl, snippet: txt, go: 'chat' });
            }
        }
        const chatIdxByKey = new Map();
        (Array.isArray(chats) ? chats : []).forEach((c, i) => { if (c && c.ckey) chatIdxByKey.set(c.ckey, { c, i }); });
        for (const s of (Array.isArray(history) ? history : [])) {
            if (!s || s.hideFromMe || !s.ckey || hid.has(s.ckey)) continue;
            if (!hasMember(s.members)) continue;
            if (th && s.ckey === th.ckey) continue;
            const ci = chatIdxByKey.get(s.ckey);
            const title = (ci && ci.c.name) || s.title || chatsLbl;
            const go = (interactive && (!ci || ci.c.story)) ? '' : (ci ? `convo-${ci.i}` : 'chats');
            const ckey = go ? '' : String(s.ckey);
            for (const l of (Array.isArray(s.lines) ? s.lines : []).slice(-20)) {
                if (!l || l.hideFromMe || !l.text) continue;
                push({ kind: 'texts', appId: 'chats', app: chatsLbl, icon: '💬', title, snippet: String(l.text), go, ckey });
            }
        }
    }

    const feedList = (id, type) => {
        const aid = appIdOf(id, type);
        const pushed = [
            ...((extraFeeds && hasOwn(extraFeeds, aid) && Array.isArray(extraFeeds[aid])) ? extraFeeds[aid] : []),
            ...((th && th.feeds && hasOwn(th.feeds, aid) && Array.isArray(th.feeds[aid])) ? th.feeds[aid] : []),
        ];
        return { aid, pushed };
    };

    // 2. Notes (owner's own, skipping locked/hidden/deleted/purged).
    if (appOk('notes', 'notes')) {
        const aid = appIdOf('notes', 'notes');
        const exNotes = (extraFeeds && hasOwn(extraFeeds, aid) && Array.isArray(extraFeeds[aid])) ? extraFeeds[aid] : [];
        const thNotes = (th && th.feeds && hasOwn(th.feeds, aid) && Array.isArray(th.feeds[aid])) ? th.feeds[aid] : [];
        const pushed = mergeNotesFeed(exNotes, thNotes, { notesModel, blockedNoteIds });
        const lbl = appLabelFn(aid, 'Notes');
        pushed.slice(-20).reverse().forEach((n, i) => {
            if (!n) return;
            if (typeof n === 'string') { push({ kind: 'notes', appId: aid, app: lbl, icon: '📝', title: n.slice(0, 32), snippet: n, go: `${aid}-${i}` }); return; }
            if (isNoteBlocked(n) || (n.owner && slugId(n.owner) !== oid)) return;
            push({ kind: 'notes', appId: aid, app: lbl, icon: '📝', title: n.title || 'Note', snippet: n.body || '', go: `${aid}-${i}` });
        });
    }

    // 3. Mail.
    if (appOk('mail', 'mail')) {
        const { aid, pushed } = feedList('mail', 'mail');
        const lbl = appLabelFn(aid, 'Mail');
        pushed.slice(-20).reverse().forEach((m, i) => {
            if (!m || typeof m !== 'object' || m.hideFromMe || m.locked || m.hidden || isDeletedOrPurged(m)) return;
            if (m.owner && slugId(m.owner) !== oid) return;
            push({ kind: 'mail', appId: aid, app: lbl, icon: '✉️', title: m.subject || m.title || '(no subject)', snippet: [m.from || m.by, m.body].filter(Boolean).join(' · '), go: `${aid}-${i}` });
        });
    }

    // 4. News.
    if (appOk('news', 'news')) {
        const { aid, pushed } = feedList('news', 'news');
        const lbl = appLabelFn(aid, 'News');
        pushed.slice(-20).reverse().forEach((a, i) => {
            if (!a) return;
            if (typeof a === 'string') { push({ kind: 'news', appId: aid, app: lbl, icon: '📰', title: a, snippet: '', go: `${aid}-${i}` }); return; }
            if (a.hideFromMe || a.hidden || a.locked || isDeletedOrPurged(a)) return;
            push({ kind: 'news', appId: aid, app: lbl, icon: '📰', title: a.title || a.text || '', snippet: [a.source, a.body].filter(Boolean).join(' · '), go: `${aid}-${i}` });
        });
    }

    // 5. Forum threads.
    if (appOk('forum', 'forum')) {
        const { aid, pushed } = feedList('forum', 'forum');
        const lbl = appLabelFn(aid, 'Forum');
        const asForumObj = it => {
            if (it && typeof it === 'object' && !Array.isArray(it)) return it;
            const arr = Array.isArray(it) ? it : [it];
            const o = {};
            if (arr[0] != null) o.title = arr[0];
            if (arr[1] != null) o.body = arr[1];
            return o;
        };
        const posts = pushed.map(asForumObj).filter(p => p && p.title).slice().reverse();
        posts.slice(0, 40).forEach((p, i) => {
            if (p.hideFromMe || p.hidden || p.locked || isDeletedOrPurged(p)) return;
            push({ kind: 'forum', appId: aid, app: lbl, icon: '🗨️', title: p.title, snippet: [p.community, p.body].filter(Boolean).join(' · '), go: `${aid}-t-${i}` });
        });
    }

    // 6. Photo captions ONLY (strictly pictureVisible-gated; NEVER reads narrativeNote/prompt/onViewed).
    if (appOk('gallery', 'gallery')) {
        const aid = appIdOf('gallery', 'gallery');
        const lbl = appLabelFn(aid, 'Photos');
        const safePhotos = (Array.isArray(photoRoll) ? photoRoll : []).filter(p => isPhotoSafe(p, oid, { canSee, isNeverFor })).slice(0, 60);
        for (const p of safePhotos) {
            const cap = typeof p.caption === 'string' ? p.caption : '';
            if (!cap.trim()) continue;
            push({ kind: 'photos', appId: aid, app: lbl, icon: '🖼️', title: cap, snippet: [p.tag, p.stamp].filter(Boolean).join(' · '), go: aid, photo: String(p.img) });
        }
    }
    return out;
}

/** Query a pre-built POV-scoped search index (pure, zero-token). */
export function searchPhoneIndex(index, query, { kind = '', limit = 40 } = {}) {
    const q = String(query || '').trim().toLowerCase();
    if (!q || !Array.isArray(index)) return [];
    const k = String(kind || '').trim().toLowerCase();
    const out = [];
    for (const it of index) {
        if (!it || (k && it.kind !== k)) continue;
        const hay = `${it.title || ''} ${it.snippet || ''} ${it.app || ''}`.toLowerCase();
        if (hay.includes(q)) {
            out.push(it);
            if (out.length >= limit) break;
        }
    }
    return out;
}

/** Render the in-phone global search screen (`data-screen="phxsearch"`). */
export function renderSearchScreen({ index = [] } = {}) {
    const chips = [['', 'All'], ['texts', 'Texts'], ['notes', 'Notes'], ['mail', 'Mail'], ['news', 'News'], ['forum', 'Forum'], ['photos', 'Photos']];
    return `<div class="qt-screen qx qx-search-all" data-screen="phxsearch" data-search-index="${esc(JSON.stringify(index))}">`
        + `<div class="qt-appbar glass"><span data-go="back">‹</span><b>Search</b></div>`
        + `<div class="qt-pane" style="padding:0">`
        + `<div class="qx-search">⌕<input type="search" data-gsearch placeholder="Texts, notes, mail, news, forum, photos"></div>`
        + `<div class="qa-tabs qt-gs-chips">${chips.map(([v, l], i) => `<span class="qa-tab${i === 0 ? ' is-on' : ''}" data-gs-kind="${v}">${l}</span>`).join('')}</div>`
        + `<div class="qa-list" data-gsearch-out><div class="qt-hint">Type to search this phone.</div></div>`
        + `</div></div>`;
}

/* ------------------------------------------------------------------ Diegetic Settings App */

/** Collect POV-known, non-pending, spoiler-safe contacts and blocked-row label helpers for diegetic Settings. */
export function buildSettingsContacts({
    cast = null, owner = {}, pov = '', systemIds = null, sums = [], dmTitle = null, hasSpoiler = null,
} = {}) {
    const oid = slugId(pov || owner.id || '');
    const sys = systemIds instanceof Set ? systemIds : new Set(Array.isArray(systemIds) ? systemIds : []);
    const castMap = isPlain(cast) ? cast : {};
    const safe = t => !(typeof hasSpoiler === 'function' && t && hasSpoiler(String(t)));
    const hasNum = id => {
        if (owner && isPlain(owner.num) && hasOwn(owner.num, id)) return !!owner.num[id];
        return !!((owner && isPlain(owner.nick) && hasOwn(owner.nick, id) && owner.nick[id])
            || (owner && isPlain(owner.rel) && hasOwn(owner.rel, id) && owner.rel[id]));
    };
    const known = new Set();
    for (const bag of [owner?.rel, owner?.nick, owner?.num]) {
        if (!isPlain(bag)) continue;
        for (const id of Object.keys(bag)) {
            if (hasNum(id)) { const sid = slugId(id); if (sid) known.add(sid); }
        }
    }
    for (const su of (Array.isArray(sums) ? sums : [])) {
        if (!su || !Array.isArray(su.members) || !su.members.some(id => slugId(id) === oid)) continue;
        for (const id of su.members) { const sid = slugId(id); if (sid) known.add(sid); }
    }
    const findCast = id => {
        const sid = slugId(id);
        if (!sid || BAD_KEYS.has(sid)) return null;
        if (hasOwn(castMap, sid)) return castMap[sid];
        if (isSafeKey(id) && hasOwn(castMap, id)) return castMap[id];
        return null;
    };
    const isHiddenContact = id => {
        const c = findCast(id);
        if (c && isHiddenCastEntry(c)) return true;
        return !safe(id);
    };
    const pubNameOf = (c, fallbackId) => {
        const raw = (c && typeof dmTitle === 'function') ? dmTitle(owner, c)
            : ((c && owner && isPlain(owner.nick) && hasOwn(owner.nick, c.id) && owner.nick[c.id]) || (c && (c.handle || c.name)) || fallbackId);
        const s = String(raw || '').trim();
        if (s && safe(s)) return s;
        const h = c && c.handle ? String(c.handle).trim() : '';
        if (h && safe(h)) return h;
        return '';
    };
    const contacts = [];
    const seen = new Set();
    for (const x of Object.values(castMap)) {
        if (!x || !x.id || x.pending === true || isHiddenCastEntry(x)) continue;
        const cid = slugId(x.id);
        if (!cid || BAD_KEYS.has(cid) || cid === oid || sys.has(x.id) || sys.has(cid) || seen.has(cid)) continue;
        if (!known.has(cid)) continue;
        const label = pubNameOf(x, cid);
        if (!label) continue;
        seen.add(cid);
        contacts.push({ id: cid, name: label, displayName: label });
    }
    contacts.sort((a, b) => a.name.localeCompare(b.name));
    const nameOf = id => {
        if (isHiddenContact(id)) return '';
        const c = findCast(id);
        return pubNameOf(c, slugId(id) || id) || 'Blocked contact';
    };
    return { contacts, nameOf, isHiddenContact };
}

/** Build the diegetic in-phone Settings model (no author-only AI/extension/delete rows). */
export function buildDiegeticSettingsModel({
    owner = {}, settings = {}, device = {}, resolvedTheme = null,
    phoneLayer = {}, layout = {}, contacts = [], world = {}, nameOf = id => id,
    isHiddenContact = null, hasSpoiler = null,
} = {}) {
    const oid = slugId(owner.id || '');
    const dev = normalizeDeviceState(device, owner.id);
    const lk = Object.assign({}, DEFAULT_PHONE_LOOK, isPlain(settings.phoneLook) ? settings.phoneLook : {});
    const th = (resolvedTheme && resolvedTheme.theme) ? resolvedTheme.theme : {};
    const pl = isPlain(phoneLayer) ? phoneLayer : {};
    const packLabel = (th.pack && hasOwn(THEME_PACKS, th.pack)) ? THEME_PACKS[th.pack].label : 'Classic';
    const wSet = new Set(Array.isArray(layout.widgets) ? layout.widgets : DEFAULT_WIDGETS);
    const launcher = layout.launcher || DEFAULT_LAUNCHER;
    const rr = dev.readReceipts != null ? dev.readReceipts : (settings.readReceipts !== false);
    const safe = t => !(typeof hasSpoiler === 'function' && t && hasSpoiler(String(t)));
    const blockedSet = new Set(dev.blocked.map(slugId).filter(Boolean));
    const blockedRows = [];
    for (const id of dev.blocked) {
        if (typeof isHiddenContact === 'function' && isHiddenContact(id)) continue;
        const rawLbl = typeof nameOf === 'function' ? nameOf(id) : id;
        const lbl = (rawLbl && safe(rawLbl)) ? String(rawLbl) : 'Blocked contact';
        blockedRows.push({ key: `unblock:${id}`, label: lbl, sub: 'Tap to unblock', type: 'action', danger: true });
    }
    const seenC = new Set();
    const unblocked = [];
    for (const c of (Array.isArray(contacts) ? contacts : [])) {
        if (!c || !c.id || c.pending === true || isHiddenCastEntry(c)) continue;
        const cid = slugId(c.id);
        if (!cid || BAD_KEYS.has(cid) || cid === oid || blockedSet.has(cid) || seenC.has(cid)) continue;
        if (typeof isHiddenContact === 'function' && isHiddenContact(cid)) continue;
        const lbl = String(c.displayName || c.name || c.handle || cid);
        if (!safe(lbl)) continue;
        seenC.add(cid);
        unblocked.push([cid, lbl]);
    }
    if (!blockedRows.length) blockedRows.push({ key: 'blocked.none', label: 'No blocked contacts', type: 'info', value: '' });
    if (unblocked.length) {
        blockedRows.push({
            key: 'device.blockAdd', label: 'Block a contact', type: 'select', value: '',
            options: [['', 'Choose…'], ...unblocked.slice(0, 60)],
        });
    }
    const carrier = th.carrier || (world && world.networkName) || 'Net';
    const sigVal = dev.airplane ? 'Airplane mode' : (dev.signal === 0 ? 'No Service' : `${dev.signal}/4${th.signalLabel ? ' · ' + th.signalLabel : ''}`);
    const accentVal = (pl.palette && pl.palette.accent) || (th.palette && th.palette.accent) || '#4aa3ff';

    return [
        { title: 'Profile & ID', rows: [
            { key: 'info.name', label: 'Name', type: 'info', value: owner.name || owner.id || '' },
            { key: 'char.handle', label: 'Handle', type: 'text', value: owner.handle || '', placeholder: owner.name || '' },
            { key: 'char.area', label: 'Region', sub: 'Local news & area', type: 'text', value: owner.area || '', placeholder: 'City or district' },
            { key: 'info.id', label: 'Device ID', type: 'info', value: `@${owner.id || 'phone'}` },
        ] },
        { title: 'Wallpaper', rows: [
            { key: 'char.bgDay', label: 'Day wallpaper', sub: 'Image path or URL (blank = default)', type: 'text', value: owner.bgDay || '' },
            { key: 'char.bgNight', label: 'Night wallpaper', sub: 'Optional night image', type: 'text', value: owner.bgNight || '' },
        ] },
        { title: 'Display & Look', rows: [
            { key: 'theme.pack', label: 'Theme pack', type: 'select', value: pl.pack || '', options: [['', `Inherit (${packLabel})`], ...THEME_PACK_LIST.map(p => [p.id, p.label])] },
            { key: 'theme.surfaceMode', label: 'Surface', type: 'select', value: pl.surfaceMode || '', options: [['', `Inherit (${th.surfaceMode || 'frosted'})`], ...SURFACE_MODES.map(v => [v, v.charAt(0).toUpperCase() + v.slice(1)])] },
            { key: 'theme.palette.accent', label: 'Accent color', type: /^#[0-9a-f]{6}$/i.test(accentVal) ? 'color' : 'text', value: accentVal },
            { key: 'phoneLook.textSize', label: 'Text size', type: 'range', value: lk.textSize, min: 0.8, max: 1.8, step: 0.05 },
            { key: 'phoneLook.frost', label: 'Bubble frost', type: 'range', value: lk.frost, min: 0, max: 0.9, step: 0.05 },
            { key: 'char.fxMode', label: 'Screen effects', type: 'select', value: owner.fxMode || '', options: [['', `Default (${settings.fx !== false ? 'on' : 'off'})`], ['on', 'On'], ['off', 'Off']] },
            { key: 'home.launcher', label: 'Launcher', type: 'select', value: launcher, options: [['folders', 'Folders'], ['grid', 'Grid'], ['list', 'List / Terminal']] },
            ...WIDGET_META.map(w => ({ key: `home.widget.${w.id}`, label: `${w.icon} ${w.label}`, type: 'toggle', value: wSet.has(w.id) })),
            { key: 'homereset', label: 'Reset home layout', type: 'action' },
            { key: 'theme-reset', label: 'Reset this phone’s look', type: 'action' },
        ] },
        { title: 'Focus & Connectivity', rows: [
            { key: 'device.dnd', label: 'Do Not Disturb', sub: 'Silences sounds & hides lock previews', type: 'toggle', value: dev.dnd },
            { key: 'device.airplane', label: 'Airplane Mode', sub: 'Disables network signal', type: 'toggle', value: dev.airplane },
            { key: 'phoneLook.sounds', label: 'Touch & alert sounds', sub: 'Subtle synthesized tones', type: 'toggle', value: !!lk.sounds },
            { key: 'device.readReceipts', label: 'Read receipts', type: 'toggle', value: !!rr },
        ] },
        { title: 'Passcode & Lock', note: 'In-story lock screen prop; never sent to AI prompts.', rows: [
            { key: 'device.passcode', label: 'Passcode', type: 'password', value: '', placeholder: dev.passcode ? 'Set (••••)' : 'None (tap to unlock)', maxLength: 12 },
            ...(dev.passcode ? [{ key: 'passcode-clear', label: 'Clear passcode', sub: 'Return to tap to unlock', type: 'action', danger: true }] : []),
            { key: 'device.passcodeHint', label: 'Hint', type: 'text', value: dev.passcodeHint, placeholder: 'Optional hint', maxLength: 80 },
            { key: 'lock-now', label: 'Lock phone now', type: 'action' },
        ] },
        { title: 'Blocked Contacts', rows: blockedRows },
        { title: 'About', rows: [
            { key: 'about.model', label: 'Model', type: 'info', value: (th.bezel && hasOwn(BEZEL_LABELS, th.bezel)) ? BEZEL_LABELS[th.bezel] : 'Smartphone' },
            { key: 'about.os', label: 'OS', type: 'info', value: `${packLabel} OS` },
            { key: 'about.carrier', label: 'Carrier', type: 'info', value: carrier },
            { key: 'about.tld', label: 'Domain', type: 'info', value: th.tld || '.com' },
            { key: 'about.battery', label: 'Battery', type: 'info', value: `${dev.battery}%${dev.charging ? ' · Charging' : ''}` },
            { key: 'about.signal', label: 'Signal', type: 'info', value: sigVal },
            { key: 'about.damage', label: 'Condition', type: 'info', value: dev.damage === 'none' ? 'Good' : dev.damage.charAt(0).toUpperCase() + dev.damage.slice(1) },
            { key: 'extsettings', label: 'Open Studio', sub: 'Author & extension settings', type: 'action', discreet: true },
        ] },
    ];
}

/** Render the diegetic Settings app body HTML. */
export function renderSettingsApp({ owner, avatarHtml = '', model = null, carrier = '' } = {}) {
    if (!model) return '<div class="qz"><div class="qt-hint">Settings are available in the pop-out phone.</div></div>';
    const row = r => {
        const lab = `<div class="qz-lab">${esc(r.label)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</div>`;
        if (r.type === 'toggle') return `<label class="qz-row">${lab}<input type="checkbox" class="qz-tg" data-set="${esc(r.key)}" ${r.value ? 'checked' : ''}><span class="qz-sw"></span></label>`;
        if (r.type === 'select') return `<div class="qz-row">${lab}<select class="qz-in" data-set="${esc(r.key)}">${(r.options || []).map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(r.value) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
        const numAttr = (v, fb) => { const n = strictNum(v); return esc(n !== null ? n : fb); };
        if (r.type === 'number') { const st = strictNum(r.step); return `<div class="qz-row">${lab}<input type="number" class="qz-in qz-num" data-set="${esc(r.key)}" value="${esc(r.value)}" min="${numAttr(r.min, 0)}" max="${numAttr(r.max, 99)}"${st !== null && st > 0 ? ` step="${esc(st)}"` : ''}></div>`; }
        if (r.type === 'range') return `<div class="qz-row">${lab}<input type="range" class="qz-range" data-set="${esc(r.key)}" value="${esc(r.value)}" min="${numAttr(r.min, 0)}" max="${numAttr(r.max, 1)}" step="${numAttr(r.step, 0.05)}"></div>`;
        if (r.type === 'color') return `<div class="qz-row">${lab}<input type="color" class="qz-color" data-set="${esc(r.key)}" value="${esc(r.value || '#4aa3ff')}"></div>`;
        if (r.type === 'text' || r.type === 'password') {
            const isPw = r.type === 'password';
            const ml = strictNum(r.maxLength);
            const mlAttr = (ml !== null && Math.floor(ml) > 0) ? ` maxlength="${esc(Math.floor(ml))}"` : '';
            return `<div class="qz-row qz-col">${lab}<input type="${isPw ? 'password' : 'text'}" class="qz-in" data-set="${esc(r.key)}" value="${isPw ? '' : esc(r.value || '')}" placeholder="${esc(r.placeholder || '')}"${mlAttr}${isPw ? ' autocomplete="new-password"' : ''}></div>`;
        }
        if (r.type === 'action') return `<div class="qz-row qz-btn${r.danger ? ' is-danger' : ''}${r.discreet ? ' is-discreet' : ''}" data-act="setaction" data-a="${esc(r.key)}">${lab}<span class="qz-chev">›</span></div>`;
        return `<div class="qz-row">${lab}<span class="qz-val">${esc(r.value ?? '')}</span></div>`;
    };
    const secs = model.map(sec => `<div class="qz-sec"><div class="qz-h">${esc(sec.title)}</div><div class="qz-group">${sec.rows.map(row).join('')}</div>${sec.note ? `<div class="qz-note">${esc(sec.note)}</div>` : ''}</div>`).join('');
    const sub = [owner && owner.handle, carrier].filter(Boolean).join(' · ');
    return `<div class="qz"><div class="qz-me">${avatarHtml}<div><b>${esc((owner && owner.name) || '')}</b><small>${esc(sub)}</small></div></div>${secs}</div>`;
}

export const safeWallpaper = v => {
    if (v != null && typeof v !== 'string') return undefined;
    const t = String(v || '').trim();
    if (t.length > 500) return undefined;
    if (/[\u0000-\u001f\u007f\\]/.test(t) || t.startsWith('//')) return undefined;
    if (/^(?:javascript|vbscript|file|blob):/i.test(t)) return undefined;
    if (/^data:/i.test(t) && !/^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);/i.test(t)) return undefined;
    if (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^(?:https?|data):/i.test(t)) return undefined;
    return t;
};
const PHONE_CHAR_SETTINGS = {
    fxMode: v => (v == null || v === '' || v === 'on' || v === 'off') ? (v || '') : undefined,
    bgDay: safeWallpaper,
    bgNight: safeWallpaper,
    handle: v => (v == null || typeof v === 'string') ? cleanStr(v || '', 40) : undefined,
    area: v => (v == null || typeof v === 'string') ? String(v || '').slice(0, 120) : undefined,
};
// `actAs` remains allowlisted for the legacy pop-out postMessage compatibility contract.
const PHONE_BOOL_SETTINGS = new Set(['actAs', 'phoneLook.sounds']);
const PHONE_RANGE_SETTINGS = {
    'phoneLook.textSize': [0.8, 1.8],
    'phoneLook.frost': [0, 0.9],
};

/** Apply an allowlisted in-phone setting change (requires `ownerOk` and an unlocked phone). */
export function applyPhoneSettingWith(host, key, value, { ownerOk = true, hasOwner = true } = {}) {
    if (typeof key !== 'string') return false;
    const ks = key.split('.');
    if (ks.some(k => !k || BAD_KEYS.has(k))) return false;
    const s = typeof host?.S === 'function' ? host.S() : null;
    const m = hostMem(host);
    const pov = host?.state?.pop?.pov || '';
    if (!s) return false;
    if (!ownerOk && !(key === 'actAs' && hasOwner === false)) return false;
    if (pov && (isActiveSnoopFor(host, pov) || isPopLockedWith(host, pov))) return false;
    const rerenderSettings = () => {
        if (host.state?.pop && typeof host?.isPopoutOpen === 'function' && host.isPopoutOpen()) host.state.pop.screen = 'phxsettings';
        if (typeof host?.renderPopout === 'function') host.renderPopout();
    };

    if (key.startsWith('device.')) {
        if (!ownerOk || !m || !pov) return false;
        const f = key.slice(7);
        if (f === 'blockAdd') {
            if (typeof value !== 'string' || !value.trim()) return false;
            setContactBlockedWith(host, pov, value, true, { refresh: false });
            rerenderSettings();
            return true;
        }
        if (['dnd', 'airplane', 'readReceipts'].includes(f)) {
            if (typeof value !== 'boolean') return false;
            setDeviceStateWith(host, pov, { [f]: value }, { refresh: false });
            rerenderSettings();
            return true;
        }
        if (f === 'passcode' || f === 'passcodeHint') {
            if (typeof value !== 'string') return false;
            setDeviceStateWith(host, pov, { [f]: value }, { refresh: false });
            rerenderSettings();
            return true;
        }
        return false;
    }

    if (key.startsWith('theme.')) {
        if (!ownerOk || !m || !pov || typeof host?.setThemeField !== 'function') return false;
        const path = key.slice(6);
        if (!['pack', 'surfaceMode', 'palette.accent'].includes(path)) return false;
        if (host.state?.pop && typeof host?.isPopoutOpen === 'function' && host.isPopoutOpen()) host.state.pop.screen = 'phxsettings';
        Promise.resolve(host.setThemeField('phone', path, value === '' ? null : value, { ownerId: pov })).catch(err => host.onError?.(err));
        return true;
    }

    if (key.startsWith('home.')) {
        if (!ownerOk || !m || !pov) return false;
        const cur = getHomeLayoutWith(host, pov) || {};
        if (key === 'home.launcher') {
            if (typeof value !== 'string' || !LAUNCHER_MODES.includes(value)) return false;
            setHomeLayoutWith(host, pov, { launcher: value }, { refresh: false });
            rerenderSettings();
            return true;
        }
        if (key.startsWith('home.widget.')) {
            const wid = key.slice(12);
            if (!WIDGET_IDS.includes(wid) || typeof value !== 'boolean') return false;
            const set = new Set(Array.isArray(cur.widgets) ? cur.widgets : DEFAULT_WIDGETS);
            if (value) set.add(wid); else set.delete(wid);
            setHomeLayoutWith(host, pov, { widgets: [...set] }, { refresh: false });
            rerenderSettings();
            return true;
        }
        return false;
    }

    if (key.startsWith('char.')) {
        if (!ownerOk || !m || !pov) return false;
        const f = key.slice(5);
        if (!hasOwn(PHONE_CHAR_SETTINGS, f)) return false;
        const nv = PHONE_CHAR_SETTINGS[f](value);
        if (nv === undefined) return false;
        const c = m.cast && hasOwn(m.cast, pov) ? m.cast[pov] : null;
        if (!c) return false;
        if (nv === '') delete c[f]; else c[f] = nv;
        if (['bgDay', 'bgNight', 'handle'].includes(f)) c.locked = true;
        host.saveMemory?.();
        host.rebuildEngine?.();
    } else {
        let outVal = value;
        if (PHONE_BOOL_SETTINGS.has(key)) { if (typeof value !== 'boolean') return false; }
        else if (hasOwn(PHONE_RANGE_SETTINGS, key)) {
            const n = strictNum(value);
            if (n === null) return false;
            const [lo, hi] = PHONE_RANGE_SETTINGS[key];
            outVal = clamp(Math.round(n * 100) / 100, lo, hi);
        } else return false;
        if (key.startsWith('phoneLook.') && !isPlain(s.phoneLook)) s.phoneLook = Object.assign({}, DEFAULT_PHONE_LOOK);
        let o = s;
        for (const k of ks.slice(0, -1)) { if (!o || typeof o !== 'object') return false; o = o[k]; }
        if (!o || typeof o !== 'object') return false;
        o[ks[ks.length - 1]] = outVal;
        host.saveSettings?.();
        host.syncSettingsUi?.();
        if (key === 'phoneLook.sounds') {
            host.rebuildEngine?.();
        } else if (/^phoneLook\.(?:textSize|frost)$/.test(key)) {
            host.rebuildEngine?.();
            host.decorateAll?.();
        }
    }
    host.updateInjection?.();
    if (/fx|bgDay|bgNight|actAs|char\.handle/i.test(key)) {
        if (host.state?.pop) host.state.pop.screen = 'phxsettings';
        host.renderPopout?.();
        host.decorateAll?.();
    } else {
        host.refreshQueueUi?.();
    }
    return true;
}

/** Handle diegetic Settings actions (`unblock:<id>`, `lock-now`, `passcode-clear`, `theme-reset`, `homereset`). Returns `true` if handled. */
export function handleDiegeticSettingActionWith(host, action, { ownerOk = true } = {}) {
    if (typeof action !== 'string') return false;
    const pov = host?.state?.pop?.pov || '';
    if (action === 'lock-now') {
        if (!ownerOk || !pov) return true;
        if (host.state?.pop) host.state.pop.bypassLock = false;
        if (isActiveSnoopFor(host, pov)) {
            const oid = normOwner(host, pov);
            if (oid) notifyDeviceLocked(host, oid);
            if (typeof host?.refreshPopout === 'function') host.refreshPopout();
            else if (oid && typeof host?.syncChrome === 'function') host.syncChrome(oid);
            return true;
        }
        setDeviceStateWith(host, pov, { locked: true }, { refresh: true });
        return true;
    }
    if (action === 'homereset') {
        if (!ownerOk || !pov || isActiveSnoopFor(host, pov) || isPopLockedWith(host, pov)) return true;
        resetHomeLayoutWith(host, pov, { showApps: true });
        return true;
    }
    if (action === 'theme-reset') {
        if (!ownerOk || !pov || isActiveSnoopFor(host, pov) || isPopLockedWith(host, pov)) return true;
        if (host.state?.pop && host.isPopoutOpen?.()) host.state.pop.screen = 'phxsettings';
        Promise.resolve(host.resetThemeLayer?.('phone', { ownerId: pov })).catch(err => host.onError?.(err));
        return true;
    }
    if (action === 'passcode-clear') {
        if (!ownerOk || !pov || isActiveSnoopFor(host, pov) || isPopLockedWith(host, pov)) return true;
        setDeviceStateWith(host, pov, { passcode: '' }, { refresh: false });
        if (host.state?.pop && host.isPopoutOpen?.()) host.state.pop.screen = 'phxsettings';
        host.renderPopout?.();
        return true;
    }
    if (action.startsWith('unblock:')) {
        if (!ownerOk || !pov || isActiveSnoopFor(host, pov) || isPopLockedWith(host, pov)) return true;
        const tid = action.slice(8);
        setContactBlockedWith(host, pov, tid, false, { refresh: false });
        if (host.state?.pop && host.isPopoutOpen?.()) host.state.pop.screen = 'phxsettings';
        host.renderPopout?.();
        return true;
    }
    return false;
}

/* ------------------------------------------------------------------ Pop-Out Chrome & Director Drawer */

export function normalizePopMode(mode) {
    const k = typeof mode === 'string' ? mode.trim().toLowerCase() : '';
    return POP_MODES.includes(k) ? k : 'float';
}

const DIRECTOR_DRAFTS = new WeakMap();

/** Build a `hideFromMe`-filtered, spoiler-redacted view model for the pop-out Director drawer. */
export function buildPlotModel({
    m = null, pov = '', povIds = [], nameOf = id => id, isDue = () => ({}), env = null,
    actions = [], clock = '', queueCount = 0, systemCount = 0, calendar = null, usage = '',
    redact = null,
} = {}) {
    if (!m || typeof m !== 'object') return null;
    const cast = isPlain(m.cast) ? m.cast : {};
    const isHiddenId = id => {
        if (typeof id !== 'string' || !id.trim()) return false;
        const k = id.trim();
        const c = (isSafeKey(k) && hasOwn(cast, k)) ? cast[k] : (isSafeKey(slugId(k)) && hasOwn(cast, slugId(k)) ? cast[slugId(k)] : null);
        return isAuthorHiddenCastEntry(c);
    };
    const hiddenTerms = [];
    for (const c of Object.values(cast)) {
        if (!c || c.hideFromMe !== true) continue;
        for (const nm of [c.name, c.handle, ...(Array.isArray(c.aliases) ? c.aliases : [])]) {
            const t = String(nm || '').trim().toLowerCase();
            if (t.length >= 3) hiddenTerms.push(t);
        }
    }
    const mentionsHidden = s => {
        if (!hiddenTerms.length || !s) return false;
        const low = s.toLowerCase();
        return hiddenTerms.some(t => {
            if (t.length <= 6 && !/\s/.test(t)) {
                const re = new RegExp(`(?:^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z0-9])`, 'i');
                return re.test(low);
            }
            return low.includes(t);
        });
    };
    const red = (val, aboutIds = []) => {
        const raw = String(val == null ? '' : val);
        if (!raw) return '';
        if (mentionsHidden(raw)) return '[Hidden — spoiler-safe]';
        return typeof redact === 'function' ? String(redact(raw, aboutIds)) : raw;
    };
    const hiddenEvIds = new Set();
    const events = [];
    for (const ev of (Array.isArray(m.events) ? m.events : [])) {
        if (!ev || typeof ev !== 'object') continue;
        const refs = [ev.pov, ev.about, ev.who, ev.char].filter(x => typeof x === 'string' && x);
        if (ev.hideFromMe === true || refs.some(isHiddenId)) {
            if (ev.id != null) hiddenEvIds.add(ev.id);
            continue;
        }
        const dueWhy = ev.enabled ? ((isDue(ev, env) || {}).why || 'ready') : 'off';
        events.push({
            id: ev.id,
            name: red(ev.name, refs),
            type: red(ev.type, refs),
            enabled: !!ev.enabled,
            mode: ev.mode,
            recurring: !!ev.recurring,
            runs: Number.isFinite(Number(ev.runs)) ? Math.max(0, Math.floor(Number(ev.runs))) : 0,
            status: red(dueWhy, refs),
        });
    }
    const suggestions = (Array.isArray(m.suggestions) ? m.suggestions : [])
        .filter(sg => sg && typeof sg === 'object' && sg.hideFromMe !== true && !(sg.eventId != null && hiddenEvIds.has(sg.eventId)))
        .map(sg => ({ id: sg.id, eventId: sg.eventId, name: red(sg.name), prompt: red(sg.prompt) }));
    const log = (Array.isArray(m.eventLog) ? m.eventLog : [])
        .filter(l => l && typeof l === 'object' && l.hideFromMe !== true && !(l.eventId != null && hiddenEvIds.has(l.eventId)))
        .slice(-10).reverse()
        .map(l => ({ id: l.id, name: red(l.name), summary: red(l.summary), turn: Number.isFinite(Number(l.turn)) ? Math.max(0, Math.floor(Number(l.turn))) : 0 }));
    let safeCal = null;
    if (calendar && typeof calendar === 'object') {
        safeCal = {
            days: (Array.isArray(calendar.days) ? calendar.days : []).map(d => ({
                label: d && d.label,
                date: d && d.date,
                day: d && d.day,
                today: !!(d && d.today),
                items: (d && Array.isArray(d.items) ? d.items : [])
                    .filter(it => it && it.hideFromMe !== true)
                    .map(it => ({ k: String(it.k || '').replace(/[^a-z0-9_-]/gi, ''), t: red(it.t) })),
            })),
            recurring: (Array.isArray(calendar.recurring) ? calendar.recurring : []).map(x => red(x)),
            note: calendar.note ? red(calendar.note) : '',
        };
    }
    const povs = (Array.isArray(povIds) ? povIds : [])
        .filter(id => !isHiddenId(id))
        .map(id => [id, red(nameOf(id))]);
    return {
        pov,
        povName: isHiddenId(pov) ? '[Hidden]' : red(nameOf(pov)),
        povs,
        events,
        suggestions,
        log,
        actions: (Array.isArray(actions) ? actions : []).map((a, i) => [i, a && a.label]),
        clock,
        turn: Math.max(0, Math.floor(Number(m.turn) || 0)),
        queue: Math.max(0, Math.floor(Number(queueCount) || 0)),
        eSystem: systemCount,
        calendar: safeCal,
        usage,
    };
}

/** Render the pop-out chrome Director drawer HTML (replaces the old in-phone `phxplot` app). */
export function renderDirectorDrawerHtml(pm, { tab = 'dir', isLocked = false } = {}) {
    const curTab = ['dir', 'ev', 'sg', 'cal', 'log'].includes(tab) ? tab : 'dir';
    if (!pm) {
        return `<div class="phx-dir-head"><b>🎬 Director</b><button type="button" class="phx-btn" data-pop="director" aria-label="Close Director">✕</button></div><div class="phx-dir-empty">Open a chat to use Director tools.</div>`;
    }
    const evs = Array.isArray(pm.events) ? pm.events : [];
    const sgs = Array.isArray(pm.suggestions) ? pm.suggestions : [];
    const logs = Array.isArray(pm.log) ? pm.log : [];
    const povs = Array.isArray(pm.povs) ? pm.povs : [];
    const acts = Array.isArray(pm.actions) ? pm.actions : [];
    const tabs = [
        ['dir', '🎬 Direct'],
        ['ev', `📣 Events${evs.length ? ' ' + evs.length : ''}`],
        ['sg', `💡 Ideas${sgs.length ? ' ' + sgs.length : ''}`],
        ['cal', '📅 Calendar'],
        ['log', '🗂 Log'],
    ];
    const targets = [['text', 'Texts'], ['call', 'Call / voicemail'], ['news', 'News'], ['post', 'Social post'], ['app', 'App update'], ['storm', 'Notification storm']];
    const evRow = ev => {
        const runs = Math.max(0, Math.floor(Number(ev && ev.runs) || 0));
        return `<div class="phx-dir-card${ev.enabled ? '' : ' is-off'}"><div class="phx-dir-top"><b>${esc(ev.name)}</b><small>${esc(ev.type)} · ${esc(ev.mode === 'surprise' ? 'surprise' : ev.mode === 'suggest' ? 'suggest' : 'ask first')}${ev.recurring ? ' · recurring' : ''}${runs ? ' · fired ' + esc(runs) + '×' : ''}</small><small class="phx-dir-st">${esc(ev.status)}</small></div><div class="phx-dir-btns"><button type="button" data-pop-plot="toggle" data-id="${esc(ev.id)}">${ev.enabled ? '⏸ Off' : '▶ On'}</button><button type="button" data-pop-plot="fire" data-id="${esc(ev.id)}">⚡ Fire now</button><button type="button" data-pop-plot="edit" data-id="${esc(ev.id)}">✎ Edit</button></div></div>`;
    };
    let pane = '';
    if (curTab === 'dir') {
        pane = `<div class="phx-dir-h">Prompt a moment</div>`
            + `<textarea class="phx-dir-in" data-pop-field="text" rows="3" placeholder="e.g. Alex sends a voice memo from the station"></textarea>`
            + `<div class="phx-dir-row"><select class="phx-dir-in" data-pop-field="pov">${povs.map(([id, n]) => `<option value="${esc(id)}" ${id === pm.pov ? 'selected' : ''}>${esc(n)}'s phone</option>`).join('')}</select>`
            + `<select class="phx-dir-in" data-pop-field="target">${targets.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>`
            + `<button type="button" class="phx-dir-go" data-pop-plot="direct">🎬 Make it happen</button>`
            + `<div class="phx-dir-note">Goes to the phone and to the Story Queue (uncheck it there to keep it off the record).</div>`
            + (acts.length ? `<div class="phx-dir-h">Quick actions</div><div class="phx-dir-chips">${acts.map(([i, l]) => `<button type="button" data-pop-plot="action" data-i="${esc(i)}">${esc(l)}</button>`).join('')}</div>` : '')
            + `<div class="phx-dir-h">Story</div>`
            + `<div class="phx-dir-kv"><span>Clock</span><b>${esc(pm.clock)}</b></div>`
            + `<div class="phx-dir-kv"><span>Turn</span><b>${esc(pm.turn)}</b></div>`
            + `<button type="button" class="phx-dir-kv" data-pop-plot="queue"><span>Story Queue</span><b>${esc(pm.queue)} checked ›</b></button>`;
    } else if (curTab === 'ev') {
        pane = (evs.map(evRow).join('') || '<div class="phx-dir-empty">No events yet.</div>')
            + '<div class="phx-dir-chips"><button type="button" data-pop-plot="edit" data-id="">＋ New / manage events</button></div>';
    } else if (curTab === 'sg') {
        pane = sgs.map(sg => `<div class="phx-dir-card"><div class="phx-dir-top"><b>💡 ${esc(sg.name)}</b><small>${esc(sg.prompt)}</small></div><div class="phx-dir-btns"><button type="button" data-pop-plot="sugg-run" data-id="${esc(sg.id)}">⚡ Run it</button><button type="button" data-pop-plot="sugg-drop" data-id="${esc(sg.id)}">✕ Dismiss</button></div></div>`).join('')
            || '<div class="phx-dir-empty">Events set to "Suggest only" leave their ideas here.</div>';
    } else if (curTab === 'cal') {
        const cal = pm.calendar;
        const rec = (cal && Array.isArray(cal.recurring)) ? cal.recurring : [];
        pane = (cal && Array.isArray(cal.days) ? cal.days.map(d => {
            const dItems = (d && Array.isArray(d.items)) ? d.items : [];
            return `<div class="phx-dir-day${d && d.today ? ' is-today' : ''}${dItems.length ? '' : ' is-empty'}"><div class="phx-dir-dlab"><b>${esc(d && d.label)}</b>${d && d.date ? `<small>Day ${esc(d.day)}</small>` : ''}${d && d.today ? '<small>today</small>' : ''}</div><div class="phx-dir-ditems">${dItems.map(it => { const kCls = String((it && it.k) || '').replace(/[^a-z0-9_-]/gi, ''); return `<span class="phx-dir-di${kCls ? ' phx-dir-di--' + kCls : ''}">${esc(it && it.t)}</span>`; }).join('')}</div></div>`;
        }).join('') : '')
            + (rec.length ? `<div class="phx-dir-note">Repeating: ${esc(rec.join(', '))}</div>` : '')
            + (cal && cal.note ? `<div class="phx-dir-note">${esc(cal.note)}</div>` : '')
            + (pm.usage ? `<div class="phx-dir-note">📊 This chat: ${esc(pm.usage)}</div>` : '');
    } else {
        pane = logs.map(l => `<div class="phx-dir-card"><div class="phx-dir-top"><b>${esc(l.name)}</b><small>turn ${esc(l.turn)} · ${esc(l.summary)}</small></div><div class="phx-dir-btns"><button type="button" data-pop-plot="undo" data-id="${esc(l.id)}">↶ Undo</button></div></div>`).join('')
            || '<div class="phx-dir-empty">Fired events show up here.</div>';
    }
    return `<div class="phx-dir-head"><b>🎬 Director</b><div class="phx-dir-hacts">${isLocked ? '<button type="button" class="phx-btn" data-pop="unlock-bypass" title="Author bypass: unlock phone">🔓 Unlock</button>' : ''}<button type="button" class="phx-btn" data-pop="extsettings" title="Extension settings">⚙ Settings</button><button type="button" class="phx-btn" data-pop="director" aria-label="Close Director">✕</button></div></div>`
        + `<div class="phx-dir-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" class="phx-dir-tab${k === curTab ? ' is-on' : ''}" data-pop-dir-tab="${k}" aria-selected="${k === curTab ? 'true' : 'false'}">${esc(l)}</button>`).join('')}</div>`
        + `<div class="phx-dir-body" data-pop-dir-pane="${curTab}">${pane}</div>`;
}

/** Sync pop-out chrome mode classes/attributes, lock bypass state, and Director drawer content. */
export function syncPopoutChrome(hostEl, host, { pov = '', isLocked = false } = {}) {
    if (!hostEl) return { mode: 'float', modeChanged: false };
    const s = typeof host?.S === 'function' ? host.S() : {};
    const prevMode = (typeof hostEl.getAttribute === 'function' ? hostEl.getAttribute('data-pop-mode') : hostEl.dataset?.popMode) || '';
    const mode = normalizePopMode(s?.phoneLook?.popMode);
    const modeChanged = prevMode !== mode;
    const dirOpen = !!(host?.state?.directorOpen);
    if (typeof hostEl.setAttribute === 'function') {
        hostEl.setAttribute('data-pop-mode', mode);
        hostEl.setAttribute('data-pop-locked', isLocked ? '1' : '0');
        hostEl.setAttribute('data-pop-director-open', dirOpen ? '1' : '0');
    } else if (hostEl.dataset) {
        hostEl.dataset.popMode = mode;
        hostEl.dataset.popLocked = isLocked ? '1' : '0';
        hostEl.dataset.popDirectorOpen = dirOpen ? '1' : '0';
    }
    hostEl.classList?.toggle('is-compact', mode === 'compact');
    hostEl.classList?.toggle('is-docked', mode === 'docked');
    hostEl.classList?.toggle('is-director-open', dirOpen);
    const modeBtn = hostEl.querySelector?.('[data-pop="mode"]');
    if (modeBtn && typeof modeBtn.setAttribute === 'function') {
        modeBtn.setAttribute('title', `Layout: ${mode} (click to cycle)`);
        modeBtn.setAttribute('data-mode', mode);
    }
    const dirBtn = hostEl.querySelector?.('[data-pop="director"]');
    if (dirBtn) {
        dirBtn.classList?.toggle('is-on', dirOpen);
        if (typeof dirBtn.setAttribute === 'function') dirBtn.setAttribute('aria-expanded', dirOpen ? 'true' : 'false');
    }
    const bypassBtn = hostEl.querySelector?.('.phx-pop-menu [data-pop="unlock-bypass"]');
    if (bypassBtn) bypassBtn.hidden = !isLocked;
    const drawer = hostEl.querySelector?.('[data-pop-director]');
    if (drawer) {
        const m = hostMem(host);
        const draftKey = pov ? `${host?.state?.chatEpoch ?? ''}:${(m && m.chatId) || ''}:${pov}` : '';
        const prevKey = (typeof drawer.getAttribute === 'function' ? drawer.getAttribute('data-dir-key') : drawer.dataset?.dirKey) || '';
        const prevTx = drawer.querySelector?.('[data-pop-field="text"]');
        if (prevTx && prevKey && prevKey === draftKey) {
            DIRECTOR_DRAFTS.set(drawer, {
                key: draftKey,
                text: String(prevTx.value || ''),
                pov: String(drawer.querySelector?.('[data-pop-field="pov"]')?.value || ''),
                target: String(drawer.querySelector?.('[data-pop-field="target"]')?.value || ''),
            });
        } else if (!draftKey || (DIRECTOR_DRAFTS.get(drawer)?.key && DIRECTOR_DRAFTS.get(drawer).key !== draftKey)) {
            DIRECTOR_DRAFTS.delete(drawer);
        }
        if (dirOpen && pov) {
            drawer.hidden = false;
            const pm = typeof host?.plotModel === 'function' ? host.plotModel(pov) : null;
            drawer.innerHTML = renderDirectorDrawerHtml(pm, { tab: host?.state?.directorTab || 'dir', isLocked });
            if (typeof drawer.setAttribute === 'function') drawer.setAttribute('data-dir-key', draftKey);
            else if (drawer.dataset) drawer.dataset.dirKey = draftKey;
            const saved = DIRECTOR_DRAFTS.get(drawer);
            if (saved && saved.key === draftKey) {
                const nextTx = drawer.querySelector?.('[data-pop-field="text"]');
                if (nextTx && saved.text) nextTx.value = saved.text;
                const nextTgt = drawer.querySelector?.('[data-pop-field="target"]');
                if (nextTgt && saved.target) nextTgt.value = saved.target;
                const nextPov = drawer.querySelector?.('[data-pop-field="pov"]');
                if (nextPov && saved.pov) nextPov.value = saved.pov;
            }
        } else {
            drawer.hidden = true;
            if (drawer.innerHTML) drawer.innerHTML = '';
            if (typeof drawer.removeAttribute === 'function') drawer.removeAttribute('data-dir-key');
            if (!pov) DIRECTOR_DRAFTS.delete(drawer);
        }
    }
    return { mode, modeChanged };
}

/** Bind delegated click events for the Director drawer inside `#phx-popout` (idempotent). */
export function bindDirectorDrawer(hostEl, getHost) {
    const drawer = hostEl && hostEl.querySelector ? hostEl.querySelector('[data-pop-director]') : null;
    if (!drawer || typeof drawer.addEventListener !== 'function') return;
    if (drawer.getAttribute?.('data-dir-bound') === '1' || drawer.dataset?.dirBound === '1') return;
    if (typeof drawer.setAttribute === 'function') drawer.setAttribute('data-dir-bound', '1');
    else if (drawer.dataset) drawer.dataset.dirBound = '1';
    drawer.addEventListener('click', ev => {
        const H = typeof getHost === 'function' ? getHost() : getHost;
        if (!H || !ev?.target?.closest) return;
        const tabBtn = ev.target.closest('[data-pop-dir-tab]');
        if (tabBtn) {
            const next = tabBtn.dataset.popDirTab;
            if (['dir', 'ev', 'sg', 'cal', 'log'].includes(next) && H.state) {
                H.state.directorTab = next;
                const pov = H.state.pop?.pov || '';
                const isLocked = (hostEl.getAttribute && hostEl.getAttribute('data-pop-locked') === '1') || false;
                syncPopoutChrome(hostEl, H, { pov, isLocked });
            }
            return;
        }
        const actBtn = ev.target.closest('[data-pop-plot]');
        if (!actBtn || actBtn.disabled || actBtn.getAttribute?.('data-busy') === '1') return;
        const d = { a: actBtn.dataset.popPlot, id: actBtn.dataset.id, i: actBtn.dataset.i };
        if (d.a === 'direct') {
            const tx = drawer.querySelector('[data-pop-field="text"]');
            d.text = tx ? String(tx.value || '').trim() : '';
            if (!d.text) { H.toast?.('Describe what happens first.'); return; }
            d.pov = drawer.querySelector('[data-pop-field="pov"]')?.value || H.state?.pop?.pov;
            d.target = drawer.querySelector('[data-pop-field="target"]')?.value || 'text';
            if (tx) tx.value = '';
            DIRECTOR_DRAFTS.delete(drawer);
        }
        actBtn.disabled = true;
        actBtn.setAttribute?.('data-busy', '1');
        let pending;
        try {
            pending = Promise.resolve(H.onPlotAction?.(d));
        } catch (err) {
            pending = Promise.reject(err);
        }
        pending.catch(err => {
            if (typeof H.onError === 'function') H.onError(err);
            else H.toast?.(String((err && err.message) || err));
        }).finally(() => {
            actBtn.disabled = false;
            actBtn.removeAttribute?.('data-busy');
        });
    });
}

/** Return true when a SillyTavern or native modal dialog is currently open in `doc`. */
export function hasOpenModal(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return false;
    try {
        if (doc.querySelector('dialog[open],.popup[open],#dialogue_popup.open')) return true;
        const sp = doc.querySelector('#shadow_popup');
        if (sp && !sp.hidden && sp.style && sp.style.display && sp.style.display !== 'none') return true;
    } catch (_e) { /* minimal DOM */ }
    return false;
}

/* ------------------------------------------------------------------ Keyboard Shortcut Parser */

const MOD_ALIASES = Object.freeze({
    ctrl: 'ctrl', control: 'ctrl',
    alt: 'alt', option: 'alt', opt: 'alt',
    shift: 'shift',
    meta: 'meta', cmd: 'meta', command: 'meta', win: 'meta', super: 'meta',
});
const KEY_ALIASES = Object.freeze({
    space: ' ', spacebar: ' ',
    esc: 'escape', escape: 'escape',
    enter: 'enter', return: 'enter',
    tab: 'tab',
    backspace: 'backspace',
    delete: 'delete', del: 'delete',
    insert: 'insert', ins: 'insert',
    home: 'home', end: 'end',
    pageup: 'pageup', pgup: 'pageup',
    pagedown: 'pagedown', pgdn: 'pagedown',
    up: 'arrowup', arrowup: 'arrowup',
    down: 'arrowdown', arrowdown: 'arrowdown',
    left: 'arrowleft', arrowleft: 'arrowleft',
    right: 'arrowright', arrowright: 'arrowright',
    plus: '+',
});
const KEY_LABELS = Object.freeze({
    ' ': 'Space',
    '+': 'Plus',
    escape: 'Escape',
    enter: 'Enter',
    tab: 'Tab',
    backspace: 'Backspace',
    delete: 'Delete',
    insert: 'Insert',
    home: 'Home',
    end: 'End',
    pageup: 'PageUp',
    pagedown: 'PageDown',
    arrowup: 'ArrowUp',
    arrowdown: 'ArrowDown',
    arrowleft: 'ArrowLeft',
    arrowright: 'ArrowRight',
});
const FKEY_RE = /^f(?:[1-9]|1\d|2[0-4])$/;

/**
 * Parse a shortcut string such as `'Alt+P'`, `'Ctrl+Shift+P'`, or `'F9'`.
 * Requires at least one of Ctrl/Alt/Meta (or a function key F1–F24) so bare typing is never hijacked.
 */
export function parseShortcut(raw) {
    if (typeof raw !== 'string') return null;
    const s = raw.trim();
    if (!s || s.length > 40) return null;
    const parts = s.split('+').map(p => p.trim());
    if (!parts.length || parts.length > 5 || parts.some(p => !p)) return null;
    const mods = { ctrl: false, alt: false, shift: false, meta: false };
    let key = '';
    for (const part of parts) {
        const low = part.toLowerCase();
        if (hasOwn(MOD_ALIASES, low)) {
            const m = MOD_ALIASES[low];
            if (mods[m]) return null;
            mods[m] = true;
            continue;
        }
        if (key) return null;
        if (hasOwn(KEY_ALIASES, low)) key = KEY_ALIASES[low];
        else if (FKEY_RE.test(low)) key = low;
        else if (low.length === 1 && /^[\x21-\x7e]$/.test(low)) key = low;
        else return null;
    }
    if (!key) return null;
    if (!mods.ctrl && !mods.alt && !mods.meta && !FKEY_RE.test(key)) return null;
    const labelParts = [];
    if (mods.ctrl) labelParts.push('Ctrl');
    if (mods.alt) labelParts.push('Alt');
    if (mods.shift) labelParts.push('Shift');
    if (mods.meta) labelParts.push('Meta');
    const keyLabel = hasOwn(KEY_LABELS, key)
        ? KEY_LABELS[key]
        : (key.length === 1 || FKEY_RE.test(key) ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1));
    labelParts.push(keyLabel);
    return { ctrl: mods.ctrl, alt: mods.alt, shift: mods.shift, meta: mods.meta, key, label: labelParts.join('+') };
}

/** Return true when an event target is an editable form control or `contentEditable` region. */
export function isEditableTarget(target) {
    if (!target || typeof target !== 'object') return false;
    const tag = String(target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    const ce = typeof target.contentEditable === 'string' ? target.contentEditable.toLowerCase() : target.contentEditable;
    if (ce === 'false') return false;
    let attrLow = null;
    if (typeof target.getAttribute === 'function') {
        const attr = target.getAttribute('contenteditable');
        if (attr !== null && attr !== undefined) {
            attrLow = String(attr).toLowerCase();
            if (attrLow === 'false') return false;
        }
    }
    if (target.isContentEditable === true) return true;
    if (ce === '' || ce === 'true' || ce === 'plaintext-only') return true;
    if (attrLow === '' || attrLow === 'true' || attrLow === 'plaintext-only') return true;
    if (typeof target.closest === 'function') {
        try {
            if (target.closest('input,textarea,select')) return true;
            const ceHost = target.closest('[contenteditable]');
            if (ceHost) {
                const raw = typeof ceHost.getAttribute === 'function' ? ceHost.getAttribute('contenteditable') : ceHost.contentEditable;
                const low = raw == null ? '' : String(raw).toLowerCase();
                if (low === 'false') return false;
                if (low === '' || low === 'true' || low === 'plaintext-only') return true;
            }
        } catch (_e) { /* minimal DOM */ }
    }
    return false;
}

/** Match a `KeyboardEvent` against a shortcut string or `parseShortcut()` result. */
export function matchesShortcut(ev, shortcut, { ignoreEditable = true } = {}) {
    if (!ev || typeof ev !== 'object') return false;
    if (ev.repeat === true || ev.isComposing === true || ev.keyCode === 229 || ev.defaultPrevented === true) return false;
    const parsed = typeof shortcut === 'string' ? parseShortcut(shortcut) : (isPlain(shortcut) && shortcut.key ? shortcut : null);
    if (!parsed) return false;
    const path0 = typeof ev.composedPath === 'function' ? ev.composedPath()?.[0] : null;
    if (ignoreEditable && isEditableTarget(path0 || ev.target)) return false;
    if (!!ev.ctrlKey !== !!parsed.ctrl) return false;
    if (!!ev.altKey !== !!parsed.alt) return false;
    if (!!ev.shiftKey !== !!parsed.shift) return false;
    if (!!ev.metaKey !== !!parsed.meta) return false;
    const evKey = typeof ev.key === 'string' ? ev.key.toLowerCase() : '';
    if (evKey === parsed.key) return true;
    // Fallback for Alt-composed characters (e.g. Option+P -> 'π') using KeyboardEvent.code; gated on Alt to respect non-QWERTY layouts.
    const code = typeof ev.code === 'string' ? ev.code : '';
    if (ev.altKey && /^Key[A-Z]$/.test(code) && code.slice(3).toLowerCase() === parsed.key) return true;
    if ((ev.altKey || ev.shiftKey) && /^Digit[0-9]$/.test(code) && code.slice(5) === parsed.key) return true;
    return false;
}

/** Re-export time/date formatting convenience for shell callers. */
export { formatThemeDate, formatThemeTime };

// Author-facing phone unread counters, shared-app read sync, active-screen helpers,
// and character-switcher pop-up model/rendering.
// Strictly separate from in-world character knowledge: nothing in this module
// reads or mutates knows, minds, queue, or AI prompts.
import { esc, hash32, slug, safeColor } from './engine.js';
import { secretOf, isSecretName, containsSecretName } from './names.js';

export const NOTIF_VERSION = 1;
export const WEATHER_KEY = 'weather';
export const SWITCHER_SEARCH_MIN = 6;
export const SHARED_APP_KINDS = Object.freeze(['news', 'forum', 'weather', 'social', 'calendar', 'jobs']);

export const DEFAULT_SHARED_APPS = Object.freeze({
    news: true,
    forum: true,
    weather: true,
    social: false,
    calendar: false,
    jobs: false,
});

export const SHARED_APP_META = Object.freeze({
    news: Object.freeze({ kind: 'news', label: 'News', icon: '📰' }),
    forum: Object.freeze({ kind: 'forum', label: 'Forum', icon: '🗨️' }),
    weather: Object.freeze({ kind: 'weather', label: 'Weather', icon: '🌤️' }),
    social: Object.freeze({ kind: 'social', label: 'Social', icon: '📸' }),
    calendar: Object.freeze({ kind: 'calendar', label: 'Calendar', icon: '🗓️' }),
    jobs: Object.freeze({ kind: 'jobs', label: 'Jobs', icon: '💼' }),
});

const TYPE_TO_KIND = Object.assign(Object.create(null), {
    news: 'news',
    forum: 'forum',
    weather: 'weather',
    social: 'social',
    calendar: 'calendar',
    board: 'jobs',
    jobs: 'jobs',
    guild: 'jobs',
});

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const GLOBAL_AREA_RE = /^(global|world|national|everywhere)$/;
const SCREEN_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;
const CKEY_RE = /^(?:D:[a-zA-Z0-9_+.-]{1,158}|G:[a-zA-Z0-9_+.-]{0,158})$/;
const DETAIL_SUFFIX_RE = /-(?:t-\d+|b-\d+|u-\d+|s-\d+|d-\d+|c-\d+|p-\d+|m-\d+|e-\d+|a-\d+|tx-\d+|pl-\d+|st-\d+|cd-\d+|me|new|compose|reader|detail|\d+)$/;
const EXTRA_APP_SCREEN_RE = /^(?:(wallet)-(?:send|transfer|passes|inventory)|(maps)-(?:pins|places)|(voicememos)-player|(music)-(?:player|radio|podcasts|playlists)|(clock)-(?:alarms|zones|countdowns))$/;

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const toNat = (v, fb = 0) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fb;
};
const getNum = (o, k, fb = 0) => (isSafeKey(k) && hasOwn(o, k) ? toNat(o[k], fb) : fb);
const sliceCapFor = k => (k === 'forum' ? 120 : 60);

/** Reject empty or prototype-polluting object keys. */
export function isSafeKey(k) {
    return typeof k === 'string' && k.length > 0 && !BAD_KEYS.has(k);
}

/** Default settings shape for DEFAULTS.notifications. */
export function defaultNotificationSettings() {
    return {
        sharedRead: true,
        sharedApps: { ...DEFAULT_SHARED_APPS },
    };
}

/** Normalize user notification settings with safe defaults. */
export function notificationSettings(s) {
    const raw = isPlain(s && s.notifications) ? s.notifications : (isPlain(s) && (hasOwn(s, 'sharedRead') || hasOwn(s, 'sharedApps')) ? s : null);
    const sharedRead = raw && raw.sharedRead === false ? false : true;
    const rawApps = raw && isPlain(raw.sharedApps) ? raw.sharedApps : null;
    const sharedApps = {};
    for (const kind of SHARED_APP_KINDS) {
        sharedApps[kind] = rawApps && hasOwn(rawApps, kind) ? !!rawApps[kind] : DEFAULT_SHARED_APPS[kind];
    }
    return { sharedRead, sharedApps };
}

/** True when a public feed item is visible in the given character area. */
export function isNearArea(item, area) {
    const own = String(area || '').toLowerCase().trim();
    const a = String((item && typeof item === 'object' && item.area) || '').toLowerCase().trim();
    return !a || !own || GLOBAL_AREA_RE.test(a) || a.includes(own) || own.includes(a);
}

/** Map an app id (and optional app list) to one of SHARED_APP_KINDS, or ''. */
export function sharedKindFor(appId, apps = null) {
    if (!isSafeKey(appId)) return '';
    const id = slug(appId);
    if (!isSafeKey(id)) return '';
    if (Array.isArray(apps)) {
        const hit = apps.find(a => a && (a.id === appId || slug(a.id) === id));
        if (hit) {
            const byType = TYPE_TO_KIND[String(hit.type || '').toLowerCase()];
            if (byType) return byType;
        }
    }
    return TYPE_TO_KIND[id] || '';
}

/** Canonical key in m.sharedSeq / m.sharedSeen for a public/shared app. */
export function publicKeyFor(appId, apps = null) {
    if (!isSafeKey(appId)) return '';
    const kind = sharedKindFor(appId, apps);
    if (kind === 'weather') return WEATHER_KEY;
    const k = slug(appId);
    if (k === 'guild') return 'jobs';
    return isSafeKey(k) ? k : '';
}

/** True when an app currently participates in cross-character shared read-state. */
export function isSharedApp(appId, settings, apps = null) {
    const cfg = notificationSettings(settings);
    if (!cfg.sharedRead) return false;
    const kind = sharedKindFor(appId, apps);
    return !!(kind && hasOwn(cfg.sharedApps, kind) && cfg.sharedApps[kind] === true);
}

/** Compact deterministic signature of stored weather (ignores lastTurn and sig). */
export function weatherSignature(w) {
    if (!isPlain(w)) return '';
    const today = typeof w.today === 'string' ? w.today : '';
    const days = isPlain(w.days) ? w.days : null;
    const keys = days ? Object.keys(days).filter(k => isSafeKey(k) && isPlain(days[k])).sort() : [];
    if (!keys.length) return '';
    const parts = [today, String(w.climate || '')];
    for (const k of keys) {
        const d = days[k];
        if (!isPlain(d)) continue;
        parts.push(`${k}:${d.cond || ''}:${d.hi ?? ''}:${d.lo ?? ''}:${d.now ?? ''}:${d.src || ''}`);
    }
    return `${today}:${hash32(parts.join('|'))}`;
}

function areaOf(m, pov) {
    if (!m || !isPlain(m.cast) || !isSafeKey(pov) || !hasOwn(m.cast, pov)) return '';
    const c = m.cast[pov];
    return isPlain(c) ? String(c.area || '').toLowerCase().trim() : '';
}

function visiblePublicCount(m, k, pov) {
    const pf = isPlain(m && m.publicFeeds) ? m.publicFeeds : null;
    const list = pf && hasOwn(pf, k) && Array.isArray(pf[k]) ? pf[k] : [];
    if (!list.length) return 0;
    const area = areaOf(m, pov);
    if (!area) return list.length;
    let n = 0;
    for (const it of list) if (isNearArea(it, area)) n++;
    return n;
}

function ensureContainer(m) {
    let dirty = false;
    if (!isPlain(m.sharedSeq)) { m.sharedSeq = {}; dirty = true; }
    if (!isPlain(m.sharedSeen)) { m.sharedSeen = {}; dirty = true; }
    if (!isPlain(m.publicFeeds)) { m.publicFeeds = {}; dirty = true; }
    if (!isPlain(m.phones)) { m.phones = {}; dirty = true; }
    return dirty;
}

/** Seed a single phone's feedSeq and feed/public/weather seenSeq entries without overwriting existing ones. */
function seedPhoneFeeds(m, pov, ph, sharedSeq, { targetFeedSeq, targetSeenSeq, hasLegacySeen, legacySeen }) {
    let dirty = false;
    const feeds = isPlain(ph && ph.feeds) ? ph.feeds : {};
    const appKeys = new Set();
    for (const k of Object.keys(feeds)) if (isSafeKey(k)) appKeys.add(k);
    for (const k of Object.keys(sharedSeq)) if (isSafeKey(k) && k !== WEATHER_KEY) appKeys.add(k);

    for (const k of appKeys) {
        const privList = hasOwn(feeds, k) && Array.isArray(feeds[k]) ? feeds[k] : [];
        const privLen = privList.length;
        const hasPriv = hasOwn(feeds, k) || hasOwn(targetFeedSeq, k);
        if (hasPriv) {
            const cur = getNum(targetFeedSeq, k, 0);
            if (!hasOwn(targetFeedSeq, k) || cur < privLen) {
                targetFeedSeq[k] = Math.max(cur, privLen);
                dirty = true;
            }
        }
        const privSeq = hasPriv ? getNum(targetFeedSeq, k, 0) : 0;
        const hasPub = hasOwn(sharedSeq, k);
        const pubSeq = hasPub ? getNum(sharedSeq, k, 0) : 0;
        const fk = 'f:' + k;
        const pk = 'p:' + k;
        const needF = hasPriv && !hasOwn(targetSeenSeq, fk);
        const needP = hasPub && !hasOwn(targetSeenSeq, pk);
        if (!needF && !needP) continue;

        if (hasLegacySeen) {
            const pubVis = hasPub ? visiblePublicCount(m, k, pov) : 0;
            const visTotal = hasPub ? Math.min(sliceCapFor(k), privLen + pubVis) : privLen;
            const oldSeen = getNum(legacySeen, k, 0);
            const legacyUnread = Math.max(0, visTotal - oldSeen);
            const pubUnread = hasPub ? Math.min(pubVis, legacyUnread) : 0;
            const privUnread = hasPriv ? Math.min(privLen, Math.max(0, legacyUnread - pubUnread)) : 0;
            if (needF) { targetSeenSeq[fk] = Math.max(0, privSeq - privUnread); dirty = true; }
            if (needP) { targetSeenSeq[pk] = Math.max(0, pubSeq - pubUnread); dirty = true; }
        } else {
            // Uninitialized phone: existing items count as read so there is no badge flood.
            if (needF) { targetSeenSeq[fk] = privSeq; dirty = true; }
            if (needP) { targetSeenSeq[pk] = pubSeq; dirty = true; }
        }
    }

    if (hasOwn(sharedSeq, WEATHER_KEY) && !hasOwn(targetSeenSeq, 'p:' + WEATHER_KEY)) {
        // Legacy saves never tracked a weather badge, so baseline existing weather as read.
        targetSeenSeq['p:' + WEATHER_KEY] = getNum(sharedSeq, WEATHER_KEY, 0);
        dirty = true;
    }
    if (hasLegacySeen) {
        if (hasOwn(legacySeen, 'gallery') && !hasOwn(targetSeenSeq, 'g:gallery')) {
            targetSeenSeq['g:gallery'] = getNum(legacySeen, 'gallery', 0);
            dirty = true;
        }
        if (hasOwn(legacySeen, 'phone') && !hasOwn(targetSeenSeq, 'a:phone')) {
            targetSeenSeq['a:phone'] = getNum(legacySeen, 'phone', 0);
            dirty = true;
        }
    }
    return dirty;
}

/**
 * Idempotently and non-destructively migrate a memory object from legacy
 * length-only ph.seen counters to monotonic sequence/version counters.
 * Preserves existing ph.seen in place and avoids fake unread floods on upgrade.
 */
export function migrateNotifications(m, { forceLegacy = false } = {}) {
    if (!isPlain(m)) return false;
    const isLegacy = forceLegacy || toNat(m.notifV, 0) < NOTIF_VERSION || !isPlain(m.sharedSeq) || !isPlain(m.sharedSeen);
    let dirty = ensureContainer(m);

    // Migrate legacy 'guild' key inside sharedSeq/sharedSeen if ever present.
    if (hasOwn(m.sharedSeq, 'guild')) {
        m.sharedSeq.jobs = Math.max(getNum(m.sharedSeq, 'jobs', 0), getNum(m.sharedSeq, 'guild', 0));
        delete m.sharedSeq.guild;
        dirty = true;
    }
    if (hasOwn(m.sharedSeen, 'guild')) {
        m.sharedSeen.jobs = Math.max(getNum(m.sharedSeen, 'jobs', 0), getNum(m.sharedSeen, 'guild', 0));
        delete m.sharedSeen.guild;
        dirty = true;
    }

    const newlySeededPub = [];
    for (const k of Object.keys(m.publicFeeds)) {
        if (!isSafeKey(k)) continue;
        const list = Array.isArray(m.publicFeeds[k]) ? m.publicFeeds[k] : [];
        if (!hasOwn(m.sharedSeq, k)) {
            m.sharedSeq[k] = list.length;
            newlySeededPub.push(k);
            dirty = true;
        } else if (getNum(m.sharedSeq, k, 0) < list.length) {
            m.sharedSeq[k] = list.length;
            dirty = true;
        }
    }

    // Baseline existing weather on legacy saves (or un-signed weather objects) without marking it unread.
    let weatherBaselined = false;
    if (isPlain(m.weather)) {
        const sig = weatherSignature(m.weather);
        if (sig && !m.weather.sig) {
            m.weather.sig = sig;
            if (!hasOwn(m.sharedSeq, WEATHER_KEY)) m.sharedSeq[WEATHER_KEY] = 1;
            if (!hasOwn(m.sharedSeen, WEATHER_KEY)) m.sharedSeen[WEATHER_KEY] = getNum(m.sharedSeq, WEATHER_KEY, 1);
            weatherBaselined = true;
            dirty = true;
        }
    }

    const phoneEntries = Object.entries(m.phones).filter(([id, ph]) => isSafeKey(id) && isPlain(ph));
    const legacyPhones = [];
    let anyInitialized = false;
    for (const [id, ph] of phoneEntries) {
        if (toNat(ph.seenV, 0) >= NOTIF_VERSION) anyInitialized = true;
        const hasLegacySeen = isPlain(ph.seen);
        const needsFeedSeed = isLegacy || !isPlain(ph.seenSeq) || toNat(ph.seenV, 0) < NOTIF_VERSION;
        if (!isPlain(ph.feedSeq)) { ph.feedSeq = {}; dirty = true; }
        if (needsFeedSeed) {
            if (!isPlain(ph.seenSeq)) { ph.seenSeq = {}; dirty = true; }
            if (seedPhoneFeeds(m, id, ph, m.sharedSeq, {
                targetFeedSeq: ph.feedSeq,
                targetSeenSeq: ph.seenSeq,
                hasLegacySeen,
                legacySeen: hasLegacySeen ? ph.seen : null,
            })) dirty = true;
            if (hasLegacySeen) legacyPhones.push(ph);
        } else if (isPlain(ph.feeds)) {
            for (const k of Object.keys(ph.feeds)) {
                if (!isSafeKey(k) || !Array.isArray(ph.feeds[k])) continue;
                const len = ph.feeds[k].length;
                if (getNum(ph.feedSeq, k, 0) < len) { ph.feedSeq[k] = len; dirty = true; }
            }
        }
        if (weatherBaselined && isPlain(ph.seenSeq) && !hasOwn(ph.seenSeq, 'p:' + WEATHER_KEY)) {
            ph.seenSeq['p:' + WEATHER_KEY] = getNum(m.sharedSeq, WEATHER_KEY, 1);
            dirty = true;
        }
    }

    // Seed m.sharedSeen for any public feed lacking a shared watermark.
    const pubKeysToSeed = isLegacy ? Object.keys(m.sharedSeq) : newlySeededPub;
    for (const k of pubKeysToSeed) {
        if (!isSafeKey(k) || hasOwn(m.sharedSeen, k)) continue;
        const seq = getNum(m.sharedSeq, k, 0);
        if (k === WEATHER_KEY) {
            m.sharedSeen[k] = seq;
        } else if (legacyPhones.length) {
            let best = 0;
            for (const ph of legacyPhones) best = Math.max(best, getNum(ph.seenSeq, 'p:' + k, 0));
            m.sharedSeen[k] = Math.min(seq, best);
        } else if (isLegacy || !anyInitialized) {
            m.sharedSeen[k] = seq;
        } else {
            m.sharedSeen[k] = 0;
        }
        dirty = true;
    }

    if (toNat(m.notifV, 0) < NOTIF_VERSION) {
        m.notifV = NOTIF_VERSION;
        dirty = true;
    }
    return dirty;
}

/**
 * Sync the monotonic weather version counter against m.weather's content signature.
 * Returns { bumped, seq, sig, dirty }.
 * - Unchanged weather never bumps.
 * - Pre-existing weather with no prior signature baselines as read when baselineIfUnset is true.
 * - A new story day, changed forecast, or author-pinned day bumps m.sharedSeq.weather by 1.
 */
export function syncWeatherSeq(m, { prevSig = null, baselineIfUnset = true, mutate = true } = {}) {
    if (!isPlain(m) || !isPlain(m.weather)) return { bumped: false, seq: 0, sig: '', dirty: false };
    const w = m.weather;
    const nextSig = weatherSignature(w);
    const curSeq = isPlain(m.sharedSeq) ? getNum(m.sharedSeq, WEATHER_KEY, 0) : 0;
    if (!nextSig) return { bumped: false, seq: curSeq, sig: '', dirty: false };

    const storedSig = typeof w.sig === 'string' ? w.sig : '';
    const refSig = prevSig !== null ? String(prevSig || '') : storedSig;

    if (refSig && refSig === nextSig) {
        const hadSeq = isPlain(m.sharedSeq) && hasOwn(m.sharedSeq, WEATHER_KEY);
        if (!mutate) return { bumped: false, seq: curSeq || 1, sig: nextSig, dirty: false, baselined: !hadSeq };
        let dirty = false;
        if (storedSig !== nextSig) { w.sig = nextSig; dirty = true; }
        if (!isPlain(m.sharedSeq)) { m.sharedSeq = {}; dirty = true; }
        if (!isPlain(m.sharedSeen)) { m.sharedSeen = {}; dirty = true; }
        if (!hasOwn(m.sharedSeq, WEATHER_KEY)) {
            m.sharedSeq[WEATHER_KEY] = 1;
            if (!hasOwn(m.sharedSeen, WEATHER_KEY)) m.sharedSeen[WEATHER_KEY] = 1;
            if (isPlain(m.phones)) {
                for (const ph of Object.values(m.phones)) {
                    if (isPlain(ph) && isPlain(ph.seenSeq) && !hasOwn(ph.seenSeq, 'p:' + WEATHER_KEY)) ph.seenSeq['p:' + WEATHER_KEY] = 1;
                }
            }
            dirty = true;
        }
        return { bumped: false, seq: getNum(m.sharedSeq, WEATHER_KEY, 0), sig: nextSig, dirty, baselined: !hadSeq };
    }

    if (!refSig && baselineIfUnset) {
        const seq = curSeq || 1;
        if (!mutate) return { bumped: false, seq, sig: nextSig, dirty: false, baselined: true };
        ensureContainer(m);
        w.sig = nextSig;
        if (!hasOwn(m.sharedSeq, WEATHER_KEY)) m.sharedSeq[WEATHER_KEY] = seq;
        const finalSeq = getNum(m.sharedSeq, WEATHER_KEY, seq);
        if (!hasOwn(m.sharedSeen, WEATHER_KEY)) m.sharedSeen[WEATHER_KEY] = finalSeq;
        if (isPlain(m.phones)) {
            for (const ph of Object.values(m.phones)) {
                if (isPlain(ph) && isPlain(ph.seenSeq) && !hasOwn(ph.seenSeq, 'p:' + WEATHER_KEY)) ph.seenSeq['p:' + WEATHER_KEY] = finalSeq;
            }
        }
        return { bumped: false, seq: finalSeq, sig: nextSig, dirty: true, baselined: true };
    }

    const nextSeq = curSeq + 1;
    if (!mutate) return { bumped: true, seq: nextSeq, sig: nextSig, dirty: false };
    ensureContainer(m);
    if (!hasOwn(m.sharedSeen, WEATHER_KEY)) m.sharedSeen[WEATHER_KEY] = curSeq;
    m.sharedSeq[WEATHER_KEY] = nextSeq;
    w.sig = nextSig;
    return { bumped: true, seq: nextSeq, sig: nextSig, dirty: true };
}

/** Ensure top-level notification state is migrated and weather signature changes are reflected. */
export function ensureNotifState(m, { mutate = true, weatherEnabled = true } = {}) {
    if (!isPlain(m)) return { sharedSeq: {}, sharedSeen: {}, weatherBaselined: false, dirty: false };
    if (mutate) {
        let dirty = migrateNotifications(m);
        let weatherBaselined = false;
        if (weatherEnabled) {
            const wx = syncWeatherSeq(m, { baselineIfUnset: true, mutate: true });
            if (wx.dirty) dirty = true;
            weatherBaselined = !!wx.baselined;
        }
        return { sharedSeq: m.sharedSeq, sharedSeen: m.sharedSeen, weatherBaselined, dirty };
    }
    // Read-only view without mutating m.
    const sharedSeq = Object.assign(Object.create(null), isPlain(m.sharedSeq) ? m.sharedSeq : {});
    const sharedSeen = Object.assign(Object.create(null), isPlain(m.sharedSeen) ? m.sharedSeen : {});
    const isLegacy = toNat(m.notifV, 0) < NOTIF_VERSION || !isPlain(m.sharedSeq) || !isPlain(m.sharedSeen);
    const pf = isPlain(m.publicFeeds) ? m.publicFeeds : {};
    const phones = isPlain(m.phones) ? m.phones : {};
    const legacyEntries = Object.entries(phones).filter(([id, ph]) => isSafeKey(id) && isPlain(ph) && isPlain(ph.seen) && toNat(ph.seenV, 0) < NOTIF_VERSION);
    const anyInit = Object.values(phones).some(ph => isPlain(ph) && toNat(ph.seenV, 0) >= NOTIF_VERSION);
    for (const k of Object.keys(pf)) {
        if (!isSafeKey(k)) continue;
        const len = Array.isArray(pf[k]) ? pf[k].length : 0;
        const had = hasOwn(sharedSeq, k);
        if (!had || getNum(sharedSeq, k, 0) < len) sharedSeq[k] = len;
        if (!hasOwn(sharedSeen, k)) {
            if (legacyEntries.length) {
                let best = 0;
                for (const [id, ph] of legacyEntries) {
                    const privLen = isPlain(ph.feeds) && Array.isArray(ph.feeds[k]) ? ph.feeds[k].length : 0;
                    const pubVis = visiblePublicCount(m, k, id);
                    const visTotal = Math.min(sliceCapFor(k), privLen + pubVis);
                    const lu = Math.max(0, visTotal - getNum(ph.seen, k, 0));
                    best = Math.max(best, Math.max(0, sharedSeq[k] - Math.min(pubVis, lu)));
                }
                sharedSeen[k] = best;
            } else if (isLegacy || !anyInit) {
                sharedSeen[k] = sharedSeq[k];
            } else {
                sharedSeen[k] = 0;
            }
        }
    }
    let weatherBaselined = false;
    if (weatherEnabled && isPlain(m.weather)) {
        const wx = syncWeatherSeq(m, { baselineIfUnset: true, mutate: false });
        if (wx.sig) {
            if (!hasOwn(sharedSeen, WEATHER_KEY)) sharedSeen[WEATHER_KEY] = wx.bumped ? getNum(sharedSeq, WEATHER_KEY, 0) : wx.seq;
            sharedSeq[WEATHER_KEY] = wx.seq;
            weatherBaselined = !!wx.baselined;
        }
    }
    return { sharedSeq, sharedSeen, weatherBaselined, dirty: false };
}

/** Increment m.sharedSeq[appId] by count and stamp _seq on added object items. */
export function bumpSharedSeq(m, appId, count, { prevLen = 0, items = null, markSeen = false } = {}) {
    if (!isPlain(m) || !isSafeKey(appId)) return 0;
    const k = appId === WEATHER_KEY ? WEATHER_KEY : slug(appId);
    if (!isSafeKey(k)) return 0;
    const delta = toNat(count, 0);
    if (!delta) return isPlain(m.sharedSeq) ? getNum(m.sharedSeq, k, 0) : 0;
    ensureContainer(m);
    const baseLen = toNat(prevLen, 0);
    const hadSeq = hasOwn(m.sharedSeq, k);
    let base = hadSeq ? Math.max(getNum(m.sharedSeq, k, 0), baseLen) : baseLen;
    if (!hasOwn(m.sharedSeen, k)) {
        if (baseLen > 0) {
            // Seed from any un-migrated legacy phones so prior read state is preserved.
            const legacy = Object.entries(m.phones).filter(([id, ph]) => isSafeKey(id) && isPlain(ph) && isPlain(ph.seen) && toNat(ph.seenV, 0) < NOTIF_VERSION);
            if (legacy.length) {
                let best = 0;
                for (const [, ph] of legacy) best = Math.max(best, Math.min(base, getNum(ph.seen, k, 0)));
                m.sharedSeen[k] = best;
            } else {
                m.sharedSeen[k] = base;
            }
        } else {
            m.sharedSeen[k] = 0;
        }
    }
    // If any existing legacy phone has ph.seen but no p:k yet, snapshot its pre-bump watermark.
    if (baseLen > 0) {
        const pk = 'p:' + k;
        for (const [id, ph] of Object.entries(m.phones)) {
            if (!isSafeKey(id) || !isPlain(ph) || !isPlain(ph.seen) || toNat(ph.seenV, 0) >= NOTIF_VERSION) continue;
            if (isPlain(ph.seenSeq) && hasOwn(ph.seenSeq, pk)) continue;
            if (!isPlain(ph.seenSeq)) ph.seenSeq = {};
            const privLen = isPlain(ph.feeds) && Array.isArray(ph.feeds[k]) ? ph.feeds[k].length : 0;
            const vis = Math.min(sliceCapFor(k), privLen + baseLen);
            const lu = Math.max(0, vis - getNum(ph.seen, k, 0));
            ph.seenSeq[pk] = Math.max(0, base - Math.min(baseLen, lu));
        }
    }
    if (Array.isArray(items)) {
        let cur = base;
        for (const it of items) {
            cur++;
            if (isPlain(it)) it._seq = cur;
        }
    }
    base += delta;
    m.sharedSeq[k] = base;
    if (markSeen) m.sharedSeen[k] = base;
    return base;
}

/** Increment ph.feedSeq[appId] by count and stamp _seq on added object items. */
export function bumpPrivateSeq(ph, appId, count, { prevLen = 0, items = null, markSeen = false, mem = null, pov = '' } = {}) {
    if (!isPlain(ph) || !isSafeKey(appId)) return 0;
    const k = slug(appId);
    if (!isSafeKey(k)) return 0;
    const delta = toNat(count, 0);
    if (!delta) return isPlain(ph.feedSeq) ? getNum(ph.feedSeq, k, 0) : 0;
    if (!isPlain(ph.feedSeq)) ph.feedSeq = {};
    if (!isPlain(ph.seenSeq)) ph.seenSeq = {};
    const baseLen = toNat(prevLen, 0);
    let base = Math.max(getNum(ph.feedSeq, k, 0), baseLen);
    const fk = 'f:' + k;
    if (!hasOwn(ph.seenSeq, fk)) {
        if (toNat(ph.seenV, 0) >= NOTIF_VERSION) {
            ph.seenSeq[fk] = 0;
        } else if (isPlain(ph.seen)) {
            const pubVis = mem ? visiblePublicCount(mem, k, pov) : 0;
            const vis = pubVis ? Math.min(sliceCapFor(k), baseLen + pubVis) : baseLen;
            const lu = Math.max(0, vis - getNum(ph.seen, k, 0));
            const privUnread = Math.min(baseLen, Math.max(0, lu - Math.min(pubVis, lu)));
            ph.seenSeq[fk] = Math.max(0, base - privUnread);
        } else {
            ph.seenSeq[fk] = base;
        }
    }
    if (Array.isArray(items)) {
        let cur = base;
        for (const it of items) {
            cur++;
            if (isPlain(it)) it._seq = cur;
        }
    }
    base += delta;
    ph.feedSeq[k] = base;
    if (markSeen) ph.seenSeq[fk] = base;
    return base;
}

function adjustWatermarkForRemoval(w, removedSeqs, newSeq) {
    let shift = 0;
    for (const rs of removedSeqs) if (rs <= w) shift++;
    return Math.max(0, Math.min(newSeq, w - shift));
}

function shiftRemainingSeqs(remaining, removedSeqs) {
    if (!Array.isArray(remaining) || !removedSeqs.length) return;
    for (const it of remaining) {
        if (!isPlain(it) || !Number.isFinite(it._seq)) continue;
        let shift = 0;
        for (const rs of removedSeqs) if (rs < it._seq) shift++;
        if (shift) it._seq = Math.max(1, it._seq - shift);
    }
}

/** Reconcile m.sharedSeq, m.sharedSeen, and per-phone p: watermarks after removing public items (e.g. undoEvent). */
export function onPublicRemoved(m, appId, removedItems, remainingItems = null) {
    if (!isPlain(m) || !isSafeKey(appId) || !Array.isArray(removedItems) || !removedItems.length) return false;
    const k = slug(appId);
    if (!isSafeKey(k) || !isPlain(m.sharedSeq) || !hasOwn(m.sharedSeq, k)) return false;
    const oldSeq = getNum(m.sharedSeq, k, 0);
    const remList = Array.isArray(remainingItems) ? remainingItems : (isPlain(m.publicFeeds) && Array.isArray(m.publicFeeds[k]) ? m.publicFeeds[k] : []);
    const newSeq = Math.max(remList.length, Math.max(0, oldSeq - removedItems.length));
    const removedSeqs = removedItems.map(it => (isPlain(it) && Number.isFinite(it._seq) ? it._seq : null)).filter(x => x !== null);
    m.sharedSeq[k] = newSeq;
    shiftRemainingSeqs(remList, removedSeqs);
    if (isPlain(m.sharedSeen) && hasOwn(m.sharedSeen, k)) {
        m.sharedSeen[k] = adjustWatermarkForRemoval(getNum(m.sharedSeen, k, 0), removedSeqs, newSeq);
    }
    const pk = 'p:' + k;
    if (isPlain(m.phones)) {
        for (const ph of Object.values(m.phones)) {
            if (!isPlain(ph) || !isPlain(ph.seenSeq) || !hasOwn(ph.seenSeq, pk)) continue;
            ph.seenSeq[pk] = adjustWatermarkForRemoval(getNum(ph.seenSeq, pk, 0), removedSeqs, newSeq);
        }
    }
    return true;
}

/** Reconcile ph.feedSeq and ph.seenSeq['f:' + appId] after removing private items (e.g. undoActivity). */
export function onPrivateRemoved(ph, appId, removedItems, remainingItems = null) {
    if (!isPlain(ph) || !isSafeKey(appId) || !Array.isArray(removedItems) || !removedItems.length) return false;
    const k = slug(appId);
    if (!isSafeKey(k) || !isPlain(ph.feedSeq) || !hasOwn(ph.feedSeq, k)) return false;
    const oldSeq = getNum(ph.feedSeq, k, 0);
    const remList = Array.isArray(remainingItems) ? remainingItems : (isPlain(ph.feeds) && Array.isArray(ph.feeds[k]) ? ph.feeds[k] : []);
    const newSeq = Math.max(remList.length, Math.max(0, oldSeq - removedItems.length));
    const removedSeqs = removedItems.map(it => (isPlain(it) && Number.isFinite(it._seq) ? it._seq : null)).filter(x => x !== null);
    ph.feedSeq[k] = newSeq;
    shiftRemainingSeqs(remList, removedSeqs);
    const fk = 'f:' + k;
    if (isPlain(ph.seenSeq) && hasOwn(ph.seenSeq, fk)) {
        ph.seenSeq[fk] = adjustWatermarkForRemoval(getNum(ph.seenSeq, fk, 0), removedSeqs, newSeq);
    }
    return true;
}

/** Preserve read status when PhoneMemory.shareFeeds migrates a legacy private feed into m.publicFeeds. */
export function onShareFeedMove(m, ph, appId, addedCount, prevPrivLen) {
    if (!isPlain(m) || !isPlain(ph) || !isSafeKey(appId)) return;
    const k = slug(appId);
    if (!isSafeKey(k)) return;
    const fk = 'f:' + k;
    const pk = 'p:' + k;
    const privSeq = isPlain(ph.feedSeq) && hasOwn(ph.feedSeq, k) ? getNum(ph.feedSeq, k, 0) : toNat(prevPrivLen, 0);
    const privSeen = isPlain(ph.seenSeq) && hasOwn(ph.seenSeq, fk)
        ? getNum(ph.seenSeq, fk, 0)
        : (isPlain(ph.seen) ? Math.min(privSeq, getNum(ph.seen, k, 0)) : privSeq);
    const privUnread = Math.max(0, privSeq - privSeen);
    const added = toNat(addedCount, 0);
    const readAdded = Math.max(0, added - privUnread);
    const privRead = Math.max(0, toNat(prevPrivLen, 0) - privUnread);
    if (isPlain(ph.feedSeq)) delete ph.feedSeq[k];
    if (isPlain(ph.seenSeq)) delete ph.seenSeq[fk];
    if (isPlain(m.sharedSeq)) {
        const seq = getNum(m.sharedSeq, k, 0);
        if (readAdded > 0 && isPlain(m.sharedSeen)) m.sharedSeen[k] = Math.min(seq, getNum(m.sharedSeen, k, 0) + readAdded);
        const phoneAdvance = Math.max(readAdded, privRead);
        if (phoneAdvance > 0 && isPlain(ph.seenSeq)) ph.seenSeq[pk] = Math.min(seq, getNum(ph.seenSeq, pk, 0) + phoneAdvance);
    }
}

/** Merge monotonic notification counters from dropped phone pd into kept phone pk. */
export function mergePhoneNotif(pk, pd, prevKeepLens = null) {
    if (!isPlain(pk) || !isPlain(pd)) return;
    const hasCounters = isPlain(pk.feedSeq) || isPlain(pd.feedSeq) || isPlain(pk.seenSeq) || isPlain(pd.seenSeq);
    if (!hasCounters) return;
    const kHadSeen = isPlain(pk.seenSeq);
    const dHadSeen = isPlain(pd.seenSeq);
    const kInit = toNat(pk.seenV, 0) >= NOTIF_VERSION;
    const dInit = toNat(pd.seenV, 0) >= NOTIF_VERSION;
    const kFeeds = isPlain(pk.feeds) ? pk.feeds : {};
    const dFeeds = isPlain(pd.feeds) ? pd.feeds : {};
    const kFeedSeq = isPlain(pk.feedSeq) ? pk.feedSeq : (pk.feedSeq = {});
    const dFeedSeq = isPlain(pd.feedSeq) ? pd.feedSeq : {};
    const kSeenSeq = kHadSeen ? pk.seenSeq : (dHadSeen ? (pk.seenSeq = {}) : null);
    const dSeenSeq = dHadSeen ? pd.seenSeq : {};

    const feedApps = new Set([...Object.keys(dFeeds), ...Object.keys(dFeedSeq)]);
    for (const app of feedApps) {
        if (!isSafeKey(app)) continue;
        const kLen = prevKeepLens && hasOwn(prevKeepLens, app)
            ? toNat(prevKeepLens[app], 0)
            : (Array.isArray(kFeeds[app]) ? kFeeds[app].length : 0);
        const dLen = Array.isArray(dFeeds[app]) ? dFeeds[app].length : 0;
        const kSeq = Math.max(kLen, getNum(kFeedSeq, app, 0));
        const dSeq = Math.max(dLen, getNum(dFeedSeq, app, 0));
        const mergedLen = Array.isArray(kFeeds[app]) ? kFeeds[app].length : kLen + dLen;
        kFeedSeq[app] = Math.max(kSeq + dSeq, mergedLen);
        if (kSeq > 0 && dLen > 0 && Array.isArray(kFeeds[app])) {
            for (let i = kLen; i < kFeeds[app].length; i++) {
                const it = kFeeds[app][i];
                if (isPlain(it) && Number.isFinite(it._seq)) it._seq += kSeq;
            }
        }
        if (kSeenSeq) {
            const fk = 'f:' + app;
            const kSeen = hasOwn(kSeenSeq, fk) ? getNum(kSeenSeq, fk, 0) : (kInit ? 0 : kSeq);
            const dSeen = hasOwn(dSeenSeq, fk)
                ? getNum(dSeenSeq, fk, 0)
                : (dInit ? 0 : (isPlain(pd.seen) && hasOwn(pd.seen, app) ? Math.min(dSeq, getNum(pd.seen, app, 0)) : dSeq));
            kSeenSeq[fk] = Math.min(kFeedSeq[app], kSeen + dSeen);
        }
    }

    // Count unique camera images contributed by pd that pk did not already hold.
    const kCamLen = prevKeepLens && hasOwn(prevKeepLens, 'camera')
        ? toNat(prevKeepLens.camera, 0)
        : (Array.isArray(kFeeds.camera) ? kFeeds.camera.length : 0);
    const kCamImgs = new Set();
    if (Array.isArray(kFeeds.camera)) {
        for (let i = 0; i < Math.min(kCamLen, kFeeds.camera.length); i++) {
            const it = kFeeds.camera[i];
            const img = isPlain(it) && it.img ? String(it.img).trim().toLowerCase() : '';
            if (img) kCamImgs.add(img);
        }
    }
    const dUniqueCamImgs = new Set();
    if (Array.isArray(dFeeds.camera)) {
        for (const it of dFeeds.camera) {
            const img = isPlain(it) && it.img ? String(it.img).trim().toLowerCase() : '';
            if (img && !kCamImgs.has(img)) dUniqueCamImgs.add(img);
        }
    }

    if (kSeenSeq && dHadSeen) {
        for (const key of Object.keys(dSeenSeq)) {
            if (!isSafeKey(key)) continue;
            if (key.startsWith('f:')) {
                if (!feedApps.has(key.slice(2)) && !hasOwn(kSeenSeq, key)) kSeenSeq[key] = getNum(dSeenSeq, key, 0);
                continue;
            }
            if (key === 'g:gallery') {
                const kG = getNum(kSeenSeq, key, 0);
                const dG = getNum(dSeenSeq, key, 0);
                kSeenSeq[key] = Math.max(dG, kG + Math.min(dUniqueCamImgs.size, dG));
            } else {
                kSeenSeq[key] = Math.max(getNum(kSeenSeq, key, 0), getNum(dSeenSeq, key, 0));
            }
        }
    }
    if (kSeenSeq && kInit && !dInit) {
        if (isPlain(pd.seen)) {
            for (const key of Object.keys(pd.seen)) {
                if (!isSafeKey(key) || !key.startsWith('c:') || hasOwn(dSeenSeq, key)) continue;
                kSeenSeq[key] = Math.max(getNum(kSeenSeq, key, 0), getNum(pd.seen, key, 0));
            }
        }
        if (!hasOwn(dSeenSeq, 'g:gallery') && (dUniqueCamImgs.size > 0 || (isPlain(pd.seen) && hasOwn(pd.seen, 'gallery')))) {
            const kG = getNum(kSeenSeq, 'g:gallery', 0);
            const dG = isPlain(pd.seen) && hasOwn(pd.seen, 'gallery') ? getNum(pd.seen, 'gallery', 0) : dUniqueCamImgs.size;
            kSeenSeq['g:gallery'] = Math.max(dG, kG + Math.min(dUniqueCamImgs.size, dG));
        }
    }
    if (Array.isArray(pk.camEvicted) || Array.isArray(pd.camEvicted)) {
        const merged = [...new Set([...(Array.isArray(pk.camEvicted) ? pk.camEvicted : []), ...(Array.isArray(pd.camEvicted) ? pd.camEvicted : [])])];
        let base = toNat(pk.camEvictedBase, 0) + toNat(pd.camEvictedBase, 0);
        if (merged.length > 500) { base += merged.length - 500; merged.splice(0, merged.length - 500); }
        pk.camEvicted = merged;
        if (base) pk.camEvictedBase = base;
    }

    if (kInit) pk.seenV = NOTIF_VERSION;
    else if (kHadSeen || dHadSeen) pk.seenV = 0;
}

/** Remove stored read watermarks (and matching lastScreen.ckey) for a deleted chat on one phone. */
export function clearChatSeen(m, pov, ckey) {
    if (!isPlain(m) || !isPlain(m.phones) || !isSafeKey(pov) || !isSafeKey(ckey)) return false;
    if (!hasOwn(m.phones, pov) || !isPlain(m.phones[pov])) return false;
    const ph = m.phones[pov];
    const key = 'c:' + ckey;
    let dirty = false;
    if (isPlain(ph.seenSeq) && hasOwn(ph.seenSeq, key)) { delete ph.seenSeq[key]; dirty = true; }
    if (isPlain(ph.seen) && hasOwn(ph.seen, key)) { delete ph.seen[key]; dirty = true; }
    if (isPlain(ph.lastScreen) && ph.lastScreen.ckey === ckey) {
        ph.lastScreen.ckey = '';
        if (ph.lastScreen.screen === 'chat') ph.lastScreen.screen = 'chats';
        dirty = true;
    }
    return dirty;
}

/** Clamp c:<ckey> watermarks down after chat records are removed (e.g. undoEvent). */
export function clampChatSeen(m, ckey, totalForPov) {
    if (!isPlain(m) || !isPlain(m.phones) || !isSafeKey(ckey)) return false;
    const key = 'c:' + ckey;
    let dirty = false;
    for (const [id, ph] of Object.entries(m.phones)) {
        if (!isSafeKey(id) || !isPlain(ph)) continue;
        const hasSeq = isPlain(ph.seenSeq) && hasOwn(ph.seenSeq, key);
        const hasLegacy = isPlain(ph.seen) && hasOwn(ph.seen, key);
        if (!hasSeq && !hasLegacy) continue;
        const tot = toNat(typeof totalForPov === 'function' ? totalForPov(id, ckey) : totalForPov, 0);
        if (hasSeq) {
            const cur = getNum(ph.seenSeq, key, 0);
            if (tot === 0) { delete ph.seenSeq[key]; dirty = true; }
            else if (cur > tot) { ph.seenSeq[key] = tot; dirty = true; }
        }
        if (hasLegacy) {
            const cur = getNum(ph.seen, key, 0);
            if (tot === 0) { delete ph.seen[key]; dirty = true; }
            else if (cur > tot) { ph.seen[key] = tot; dirty = true; }
        }
    }
    return dirty;
}

/**
 * Ensure a phone's monotonic feedSeq and seenSeq exist and are migrated from legacy ph.seen.
 * `chats`: [{ ckey, totalLines, visibleLines }]
 */
export function ensurePhoneNotif(m, pov, { chats = undefined, galleryTotal = null, galleryReady = true, weatherEnabled = true, mutate = true, sharedState = null } = {}) {
    const id = isSafeKey(pov) ? slug(pov) : '';
    const st = sharedState || ensureNotifState(m, { mutate, weatherEnabled });
    if (!isPlain(m) || !isSafeKey(id)) {
        return { feedSeq: {}, seenSeq: {}, sharedSeq: st.sharedSeq, sharedSeen: st.sharedSeen, dirty: false };
    }
    let dirty = !!st.dirty;
    let ph = isPlain(m.phones) && hasOwn(m.phones, id) && isPlain(m.phones[id]) ? m.phones[id] : null;
    if (!ph && mutate) {
        ph = m.phones[id] = { apps: [], feeds: {}, appState: {} };
        dirty = true;
    }
    const hasLegacySeen = isPlain(ph && ph.seen);
    const legacySeen = hasLegacySeen ? ph.seen : null;
    const isInit = toNat(ph && ph.seenV, 0) >= NOTIF_VERSION;
    const feedSeq = mutate
        ? (isPlain(ph.feedSeq) ? ph.feedSeq : (dirty = true, ph.feedSeq = {}))
        : Object.assign(Object.create(null), isPlain(ph && ph.feedSeq) ? ph.feedSeq : {});
    const seenSeq = mutate
        ? (isPlain(ph.seenSeq) ? ph.seenSeq : (dirty = true, ph.seenSeq = {}))
        : Object.assign(Object.create(null), isPlain(ph && ph.seenSeq) ? ph.seenSeq : {});

    const hasChats = Array.isArray(chats);
    if (!isInit) {
        if (seedPhoneFeeds(m, id, ph, st.sharedSeq, {
            targetFeedSeq: feedSeq,
            targetSeenSeq: seenSeq,
            hasLegacySeen,
            legacySeen,
        })) dirty = true;

        if (!hasOwn(seenSeq, 'g:gallery')) {
            if (hasLegacySeen) {
                seenSeq['g:gallery'] = getNum(legacySeen, 'gallery', 0);
                dirty = true;
            } else if (galleryTotal != null) {
                seenSeq['g:gallery'] = toNat(galleryTotal, 0);
                dirty = true;
            }
        }
        if (hasChats) {
            for (const ch of chats) {
                if (!ch || !isSafeKey(ch.ckey)) continue;
                const ck = 'c:' + ch.ckey;
                if (hasOwn(seenSeq, ck)) continue;
                const total = toNat(ch.totalLines, 0);
                if (hasLegacySeen) {
                    const vis = ch.visibleLines != null ? toNat(ch.visibleLines, total) : Math.min(200, total);
                    const oldSeen = getNum(legacySeen, ck, 0);
                    const legacyUnread = Math.max(0, vis - oldSeen);
                    seenSeq[ck] = Math.max(0, total - legacyUnread);
                } else {
                    seenSeq[ck] = total;
                }
                dirty = true;
            }
        }
        if (mutate && chats !== null) { ph.seenV = NOTIF_VERSION; dirty = true; }
    } else {
        // Keep private feedSeq at least as large as current feed length (handles direct writes).
        const feeds = isPlain(ph && ph.feeds) ? ph.feeds : {};
        for (const k of Object.keys(feeds)) {
            if (!isSafeKey(k) || !Array.isArray(feeds[k])) continue;
            const len = feeds[k].length;
            if (getNum(feedSeq, k, 0) < len) { feedSeq[k] = len; dirty = true; }
        }
        if (st.weatherBaselined && hasOwn(st.sharedSeq, WEATHER_KEY) && !hasOwn(seenSeq, 'p:' + WEATHER_KEY)) {
            seenSeq['p:' + WEATHER_KEY] = getNum(st.sharedSeq, WEATHER_KEY, 0);
            dirty = true;
        }
    }

    // Clamp chat watermarks and prune vanished chats when a complete chat list is provided.
    if (hasChats) {
        const presentCkeys = new Set();
        for (const ch of chats) {
            if (!ch || !isSafeKey(ch.ckey)) continue;
            const ck = 'c:' + ch.ckey;
            presentCkeys.add(ck);
            const total = toNat(ch.totalLines, 0);
            if (hasOwn(seenSeq, ck) && getNum(seenSeq, ck, 0) > total) {
                seenSeq[ck] = total;
                dirty = true;
            }
        }
        for (const k of Object.keys(seenSeq)) {
            if (k.startsWith('c:') && !presentCkeys.has(k)) {
                delete seenSeq[k];
                dirty = true;
            }
        }
    }
    if (galleryTotal != null && galleryReady) {
        const gTot = toNat(galleryTotal, 0);
        if (hasOwn(seenSeq, 'g:gallery') && getNum(seenSeq, 'g:gallery', 0) > gTot) {
            seenSeq['g:gallery'] = gTot;
            dirty = true;
        }
    }

    return { feedSeq, seenSeq, sharedSeq: st.sharedSeq, sharedSeen: st.sharedSeen, dirty: mutate ? dirty : false };
}

function publicUnreadFor(m, pubKey, seq, seen, area) {
    if (pubKey === WEATHER_KEY) return seq > seen ? 1 : 0;
    const raw = Math.max(0, seq - seen);
    if (!raw || !area) return raw;
    const pf = isPlain(m && m.publicFeeds) ? m.publicFeeds : null;
    const list = pf && hasOwn(pf, pubKey) && Array.isArray(pf[pubKey]) ? pf[pubKey] : null;
    if (!list || !list.length) return raw;
    let skipped = 0;
    for (const it of list) {
        if (isPlain(it) && Number.isFinite(it._seq) && it._seq > seen && !isNearArea(it, area)) skipped++;
    }
    return Math.max(0, raw - skipped);
}

function buildAppIdMap(appList) {
    const map = new Map();
    if (!Array.isArray(appList)) return map;
    for (const a of appList) {
        if (!a || !isSafeKey(a.id)) continue;
        const sl = slug(a.id);
        if (isSafeKey(sl) && !map.has(sl)) map.set(sl, a.id);
    }
    for (const a of appList) {
        if (!a || !isSafeKey(a.id)) continue;
        const pk = publicKeyFor(a.id, appList);
        if (pk && pk !== WEATHER_KEY && !map.has(pk)) map.set(pk, a.id);
    }
    return map;
}

function advanceInitPhonesPublic(m, pubKey, seq) {
    if (!isPlain(m) || !isPlain(m.phones) || !isSafeKey(pubKey)) return false;
    const pk = 'p:' + pubKey;
    let changed = false;
    for (const ph of Object.values(m.phones)) {
        if (!isPlain(ph) || toNat(ph.seenV, 0) < NOTIF_VERSION || !isPlain(ph.seenSeq)) continue;
        if (getNum(ph.seenSeq, pk, 0) < seq) { ph.seenSeq[pk] = seq; changed = true; }
    }
    return changed;
}

/**
 * Compute unread breakdown for a single phone.
 * Returns { pov, personal, shared, total, chatTotal, apps, chats, seenCompat, dirty }.
 */
export function computePhoneUnread(m, pov, opts = {}) {
    const id = isSafeKey(pov) ? slug(pov) : '';
    const {
        settings = null,
        apps: appList = null,
        hiddenApps = null,
        weatherEnabled = true,
        calendarEnabled = true,
        chats = undefined,
        galleryTotal = null,
        galleryReady = true,
        galleryAppId = 'gallery',
        mutate = true,
        sharedState = null,
    } = opts;
    const empty = { pov: id, personal: 0, shared: 0, total: 0, chatTotal: 0, apps: {}, chats: {}, seenCompat: {}, dirty: false };
    if (!isPlain(m) || !isSafeKey(id)) return empty;

    const st = ensurePhoneNotif(m, id, { chats, galleryTotal, galleryReady, weatherEnabled, mutate, sharedState });
    const hidden = hiddenApps instanceof Set ? hiddenApps : new Set(Array.isArray(hiddenApps) ? hiddenApps : []);
    const area = areaOf(m, id);
    const weatherApp = Array.isArray(appList) ? appList.find(a => a && a.type === 'weather') : null;
    const weatherAppId = weatherApp && isSafeKey(weatherApp.id) ? weatherApp.id : WEATHER_KEY;
    const appIdBySlug = buildAppIdMap(appList);

    const keys = new Set();
    for (const k of Object.keys(st.feedSeq)) if (isSafeKey(k)) keys.add(appIdBySlug.get(k) || k);
    for (const k of Object.keys(st.sharedSeq)) {
        if (!isSafeKey(k)) continue;
        const pk = publicKeyFor(k, appList) || k;
        if (pk === WEATHER_KEY) { if (weatherEnabled) keys.add(weatherAppId); }
        else if (pk === 'calendar' && !calendarEnabled) continue;
        else keys.add(appIdBySlug.get(pk) || appIdBySlug.get(k) || pk);
    }

    const appsOut = {};
    let personal = 0;
    let shared = 0;

    for (const appId of keys) {
        const fKey = slug(appId);
        const pubKey = publicKeyFor(appId, appList);
        if (hidden.has(appId) || hidden.has(fKey) || (pubKey && hidden.has(pubKey)) || appId === 'chats') continue;
        if (pubKey === WEATHER_KEY && !weatherEnabled) continue;
        if ((pubKey === 'calendar' || fKey === 'calendar') && !calendarEnabled) continue;
        const feedKey = fKey === 'guild' && !hasOwn(st.feedSeq, 'guild') ? 'jobs' : fKey;
        const privSeq = getNum(st.feedSeq, feedKey, 0);
        const privSeen = getNum(st.seenSeq, 'f:' + feedKey, 0);
        const privUnread = Math.max(0, privSeq - privSeen);

        const hasPub = pubKey && hasOwn(st.sharedSeq, pubKey);
        const pubSeq = hasPub ? getNum(st.sharedSeq, pubKey, 0) : 0;
        const sharedFlag = !!(hasPub && isSharedApp(appId, settings, appList));
        const pubSeen = !hasPub ? 0 : (sharedFlag ? getNum(st.sharedSeen, pubKey, 0) : getNum(st.seenSeq, 'p:' + pubKey, 0));
        const pubUnread = hasPub ? publicUnreadFor(m, pubKey, pubSeq, pubSeen, area) : 0;

        const pCount = privUnread + (sharedFlag ? 0 : pubUnread);
        const sCount = sharedFlag ? pubUnread : 0;
        const uCount = pCount + sCount;
        appsOut[appId] = { unread: uCount, personal: pCount, shared: sCount, total: privSeq + pubSeq, isShared: sharedFlag };
        personal += pCount;
        shared += sCount;
    }

    // Personal camera roll / gallery.
    const gId = isSafeKey(galleryAppId) ? galleryAppId : 'gallery';
    if (!hidden.has(gId)) {
        const gTot = galleryTotal == null ? 0 : toNat(galleryTotal, 0);
        const gSeen = getNum(st.seenSeq, 'g:gallery', 0);
        const gUnread = galleryTotal == null ? 0 : Math.max(0, gTot - gSeen);
        const prev = hasOwn(appsOut, gId) ? appsOut[gId] : null;
        if (prev) {
            appsOut[gId] = { unread: prev.unread + gUnread, personal: prev.personal + gUnread, shared: prev.shared, total: prev.total + gTot, isShared: prev.isShared };
        } else {
            appsOut[gId] = { unread: gUnread, personal: gUnread, shared: 0, total: gTot, isShared: false };
        }
        personal += gUnread;
    }

    // Chats (DMs and group chats): strictly per character.
    const chatsOut = {};
    const seenCompat = { phone: getNum(st.seenSeq, 'a:phone', 0) };
    let chatTotal = 0;
    for (const ch of Array.isArray(chats) ? chats : []) {
        if (!ch || !isSafeKey(ch.ckey)) continue;
        const total = toNat(ch.totalLines, 0);
        const seen = getNum(st.seenSeq, 'c:' + ch.ckey, 0);
        const u = Math.max(0, total - seen);
        chatsOut[ch.ckey] = u;
        seenCompat['c:' + ch.ckey] = seen;
        chatTotal += u;
    }
    if (!hidden.has('chats')) {
        appsOut.chats = { unread: chatTotal, personal: chatTotal, shared: 0, total: chatTotal, isShared: false };
        personal += chatTotal;
    }

    return {
        pov: id,
        personal,
        shared,
        total: personal + shared,
        chatTotal,
        apps: appsOut,
        chats: chatsOut,
        seenCompat,
        dirty: st.dirty,
    };
}

/** Build shared-updates list (deduplicated across all characters) for enabled shared apps. */
export function computeSharedUpdates(m, { settings = null, apps: appList = null, disabledApps = null, weatherEnabled = true, calendarEnabled = true, sharedState = null, mutate = true } = {}) {
    const cfg = notificationSettings(settings);
    if (!isPlain(m) || !cfg.sharedRead) return { items: [], byApp: {}, total: 0, dirty: false };
    const st = sharedState || ensureNotifState(m, { mutate, weatherEnabled });
    const disabled = disabledApps instanceof Set ? disabledApps : new Set(Array.isArray(disabledApps) ? disabledApps : []);
    const weatherApp = Array.isArray(appList) ? appList.find(a => a && a.type === 'weather') : null;
    const weatherAppId = weatherApp && isSafeKey(weatherApp.id) ? weatherApp.id : WEATHER_KEY;
    const appIdBySlug = buildAppIdMap(appList);

    const items = [];
    const byApp = {};
    let total = 0;
    const seenKeys = new Set();

    const consider = (pubKey, appId) => {
        if (!isSafeKey(pubKey) || seenKeys.has(pubKey)) return;
        if (pubKey === WEATHER_KEY && !weatherEnabled) return;
        if (pubKey === 'calendar' && !calendarEnabled) return;
        if (disabled.has(appId) || disabled.has(pubKey)) return;
        const kind = sharedKindFor(appId, appList) || sharedKindFor(pubKey, appList);
        if (!kind || !cfg.sharedApps[kind]) return;
        seenKeys.add(pubKey);
        const seq = getNum(st.sharedSeq, pubKey, 0);
        const seen = getNum(st.sharedSeen, pubKey, 0);
        const unread = pubKey === WEATHER_KEY ? (seq > seen ? 1 : 0) : Math.max(0, seq - seen);
        byApp[appId] = unread;
        if (!unread) return;
        const appObj = Array.isArray(appList) ? appList.find(a => a && (a.id === appId || publicKeyFor(a.id, appList) === pubKey || (kind === 'weather' && a.type === 'weather'))) : null;
        const meta = SHARED_APP_META[kind] || { label: appId, icon: '📱' };
        items.push({
            id: appId,
            pubKey,
            kind,
            label: String((appObj && appObj.label) || meta.label),
            icon: String((appObj && appObj.icon) || meta.icon || ''),
            unread,
            badge: formatBadge(unread, 99),
            seq,
            seen,
        });
        total += unread;
    };

    // Prefer canonical order first (News, Forum, Weather, Social, Calendar, Jobs).
    for (const kind of SHARED_APP_KINDS) {
        if (kind === 'weather') { consider(WEATHER_KEY, weatherAppId); continue; }
        const appObj = Array.isArray(appList) ? appList.find(a => a && sharedKindFor(a.id, appList) === kind) : null;
        const appId = appObj && isSafeKey(appObj.id) ? appObj.id : (appIdBySlug.get(kind) || kind);
        const pubKey = publicKeyFor(appId, appList) || kind;
        consider(pubKey, appId);
    }
    for (const rawKey of Object.keys(st.sharedSeq)) {
        if (!isSafeKey(rawKey)) continue;
        const pubKey = publicKeyFor(rawKey, appList) || rawKey;
        if (pubKey === WEATHER_KEY) consider(WEATHER_KEY, weatherAppId);
        else consider(pubKey, appIdBySlug.get(pubKey) || appIdBySlug.get(rawKey) || pubKey);
    }
    return { items, byApp, total, dirty: st.dirty };
}

/**
 * Compute full unread summary across all supplied phone IDs plus deduplicated shared updates.
 * `phoneCtxFor(id)` returns `{ chats, galleryTotal, galleryReady, hiddenApps }`.
 */
export function computeUnreadSummary(m, opts = {}) {
    const {
        ids = [],
        settings = null,
        apps = null,
        disabledApps = null,
        weatherEnabled = true,
        calendarEnabled = true,
        galleryAppId = 'gallery',
        phoneCtxFor = () => ({}),
        mutate = true,
    } = opts;
    const cfg = notificationSettings(settings);
    if (!isPlain(m)) {
        return { sharedRead: cfg.sharedRead, sharedApps: cfg.sharedApps, byPhone: {}, personalTotal: 0, sharedUpdates: [], sharedByApp: {}, sharedTotal: 0, total: 0, dirty: false };
    }
    const sharedState = ensureNotifState(m, { mutate, weatherEnabled });
    let dirty = !!sharedState.dirty;
    const byPhone = {};
    let personalTotal = 0;
    const uniqIds = [...new Set((Array.isArray(ids) ? ids : []).filter(isSafeKey).map(slug).filter(isSafeKey))];
    for (const id of uniqIds) {
        const pctx = phoneCtxFor(id) || {};
        const r = computePhoneUnread(m, id, {
            settings,
            apps,
            weatherEnabled,
            calendarEnabled,
            galleryAppId,
            hiddenApps: pctx.hiddenApps,
            chats: hasOwn(pctx, 'chats') ? pctx.chats : undefined,
            galleryTotal: hasOwn(pctx, 'galleryTotal') ? pctx.galleryTotal : null,
            galleryReady: hasOwn(pctx, 'galleryReady') ? !!pctx.galleryReady : true,
            mutate,
            sharedState,
        });
        if (r.dirty) dirty = true;
        byPhone[id] = r;
        personalTotal += r.personal;
    }
    const sh = computeSharedUpdates(m, { settings, apps, disabledApps, weatherEnabled, calendarEnabled, sharedState, mutate });
    if (sh.dirty) dirty = true;
    return {
        sharedRead: cfg.sharedRead,
        sharedApps: cfg.sharedApps,
        byPhone,
        personalTotal,
        sharedUpdates: sh.items,
        sharedByApp: sh.byApp,
        sharedTotal: sh.total,
        total: personalTotal + sh.total,
        dirty: mutate ? dirty : false,
    };
}

/**
 * Mark one app (or `c:<ckey>` chat thread) as read.
 * Never mutates knows, minds, queue, or prompts. Returns true if any watermark changed.
 */
export function markSeen(m, pov, appId, opts = {}) {
    if (!isPlain(m) || !isSafeKey(appId)) return false;
    const {
        settings = null,
        apps = null,
        chats = undefined,
        galleryTotal = null,
        galleryReady = true,
        galleryAppId = 'gallery',
        knownAppIds = null,
        sharedOnly = false,
        weatherEnabled = true,
        n = null,
    } = opts;

    // Chat thread: strictly per-character.
    if (appId.startsWith('c:')) {
        if (sharedOnly) return false;
        const rawCkey = appId.slice(2).trim();
        const id = isSafeKey(pov) ? slug(pov) : '';
        if (!isSafeKey(rawCkey) || !isSafeKey(id)) return false;
        const hit = (Array.isArray(chats) ? chats : []).find(c => c && c.ckey === rawCkey);
        const ckey = sanitizeCkey(rawCkey) || (hit ? rawCkey : '');
        if (!ckey) return false;
        const st = ensureNotifState(m, { mutate: true, weatherEnabled });
        let changed = !!st.dirty;
        const ps = ensurePhoneNotif(m, id, { chats, galleryTotal, galleryReady, weatherEnabled, mutate: true, sharedState: st });
        if (ps.dirty) changed = true;
        if (hit) {
            const target = toNat(hit.totalLines, 0);
            const key = 'c:' + ckey;
            if (getNum(ps.seenSeq, key, -1) !== target) { ps.seenSeq[key] = target; changed = true; }
        }
        return changed;
    }

    const rawApp = sanitizeScreen(appId);
    if (!rawApp) return false;
    const resolved = baseAppOfScreen(rawApp, knownAppIds) || rawApp;
    if (!isSafeKey(resolved) || resolved === 'apps' || resolved === 'lock') return false;

    const isSharedCall = sharedOnly || !pov;
    const id = !isSharedCall && isSafeKey(pov) ? slug(pov) : '';
    if (!isSharedCall && !isSafeKey(id)) return false;

    const st = ensureNotifState(m, { mutate: true, weatherEnabled });
    let changed = !!st.dirty;

    const pubKey = publicKeyFor(resolved, apps);
    const sharedFlag = !!(pubKey && isSharedApp(resolved, settings, apps));

    if (isSharedCall) {
        if (pubKey && sharedFlag && hasOwn(st.sharedSeq, pubKey)) {
            const seq = getNum(st.sharedSeq, pubKey, 0);
            if (getNum(st.sharedSeen, pubKey, -1) !== seq) { st.sharedSeen[pubKey] = seq; changed = true; }
            if (advanceInitPhonesPublic(m, pubKey, seq)) changed = true;
        }
        return changed;
    }

    const ps = ensurePhoneNotif(m, id, { chats, galleryTotal, galleryReady, weatherEnabled, mutate: true, sharedState: st });
    if (ps.dirty) changed = true;

    if (resolved === 'chats') {
        for (const ch of Array.isArray(chats) ? chats : []) {
            if (!ch || !isSafeKey(ch.ckey)) continue;
            const key = 'c:' + ch.ckey;
            const tot = toNat(ch.totalLines, 0);
            if (getNum(ps.seenSeq, key, -1) !== tot) { ps.seenSeq[key] = tot; changed = true; }
        }
        return changed;
    }

    // Private feed watermark (strictly per-character, even on hybrid apps like social/jobs).
    const rawFeedKey = slug(resolved);
    const feedKey = rawFeedKey === 'guild' && !hasOwn(ps.feedSeq, 'guild') ? 'jobs' : rawFeedKey;
    if (isSafeKey(feedKey) && hasOwn(ps.feedSeq, feedKey)) {
        const seq = getNum(ps.feedSeq, feedKey, 0);
        const fk = 'f:' + feedKey;
        if (getNum(ps.seenSeq, fk, -1) !== seq) { ps.seenSeq[fk] = seq; changed = true; }
    }

    // Public/shared watermark.
    if (pubKey && hasOwn(st.sharedSeq, pubKey)) {
        const seq = getNum(st.sharedSeq, pubKey, 0);
        const pk = 'p:' + pubKey;
        if (getNum(ps.seenSeq, pk, -1) !== seq) { ps.seenSeq[pk] = seq; changed = true; }
        if (sharedFlag && getNum(st.sharedSeen, pubKey, -1) !== seq) {
            st.sharedSeen[pubKey] = seq;
            changed = true;
        }
    }

    // Gallery / personal camera roll (never shrink watermark before media scan finishes or on error).
    const gId = isSafeKey(galleryAppId) ? galleryAppId : 'gallery';
    if ((resolved === gId || resolved === 'gallery') && galleryTotal != null) {
        const gTot = toNat(galleryTotal, 0);
        const cur = getNum(ps.seenSeq, 'g:gallery', -1);
        const next = galleryReady ? gTot : Math.max(cur, gTot);
        if (cur !== next) { ps.seenSeq['g:gallery'] = next; changed = true; }
    }

    // Missed calls / voicemail counter reported by the Phone app tile.
    if (resolved === 'phone' && n != null) {
        const val = Math.min(100000, toNat(n, 0));
        if (getNum(ps.seenSeq, 'a:phone', -1) !== val) { ps.seenSeq['a:phone'] = val; changed = true; }
    }

    return changed;
}

/**
 * Reconcile shared read watermarks when toggling `notifications.sharedRead` or
 * `notifications.sharedApps.<kind>` from false -> true.
 * Advances `m.sharedSeen[pubKey]` to at least the minimum `p:<pubKey>` across
 * initialized phones so items every phone already read do not resurface, while
 * items still unread on any phone remain unread.
 */
export function syncSharedReadToggle(m, key, enabled, settings = null, apps = null) {
    if (!isPlain(m) || !isPlain(m.sharedSeq) || !isPlain(m.phones)) return false;
    const cfg = notificationSettings(settings);
    const rawKey = typeof key === 'string' ? key.trim() : '';
    let targetKind = null; // null = all enabled shared kinds (master toggle)
    if (rawKey === 'notifications.sharedRead' || rawKey === 'sharedRead' || !rawKey) {
        targetKind = null;
    } else if (rawKey.startsWith('notifications.sharedApps.')) {
        targetKind = rawKey.slice('notifications.sharedApps.'.length);
    } else if (rawKey.startsWith('sharedApps.')) {
        targetKind = rawKey.slice('sharedApps.'.length);
    } else {
        targetKind = rawKey;
    }
    if (targetKind !== null && !SHARED_APP_KINDS.includes(targetKind)) return false;
    const isOn = enabled === undefined
        ? (targetKind === null ? cfg.sharedRead : !!(cfg.sharedRead && cfg.sharedApps[targetKind]))
        : !!enabled;
    if (!isOn) return false;
    if (targetKind !== null && !cfg.sharedRead) return false;

    const initPhones = Object.entries(m.phones)
        .filter(([id, ph]) => isSafeKey(id) && isPlain(ph) && toNat(ph.seenV, 0) >= NOTIF_VERSION && isPlain(ph.seenSeq))
        .map(([, ph]) => ph);
    if (!initPhones.length) return false;

    if (!isPlain(m.sharedSeen)) m.sharedSeen = {};
    let changed = false;
    for (const pubKey of Object.keys(m.sharedSeq)) {
        if (!isSafeKey(pubKey)) continue;
        const kind = sharedKindFor(pubKey, apps);
        if (!kind) continue;
        if (targetKind !== null ? kind !== targetKind : !cfg.sharedApps[kind]) continue;
        const seq = getNum(m.sharedSeq, pubKey, 0);
        const pk = 'p:' + pubKey;
        let minSeen = seq;
        for (const ph of initPhones) {
            const v = getNum(ph.seenSeq, pk, 0);
            if (v < minSeen) minSeen = v;
        }
        const cur = getNum(m.sharedSeen, pubKey, 0);
        const next = Math.min(seq, Math.max(cur, minSeen));
        if (next > cur) { m.sharedSeen[pubKey] = next; changed = true; }
    }
    return changed;
}

/**
 * Mark one phone, shared-only, or all phones + shared as read.
 * - `target` null / undefined / '' / '*' / `{ scope: 'all' }`: all phones + shared.
 * - `target` `'__shared__'` / `'shared'` (when not in cast) / `{ sharedOnly: true }` / `{ scope: 'shared' }`: shared-only.
 * - `target` charId: that phone's personal items (plus shared when `opts.includeShared` is true).
 */
export function markAllSeen(m, target = null, opts = {}) {
    if (!isPlain(m)) return false;
    const {
        ids = [],
        settings = null,
        apps = null,
        phoneCtxFor = () => ({}),
        includeShared = false,
        weatherEnabled = true,
    } = opts;
    const st = ensureNotifState(m, { mutate: true, weatherEnabled });
    let changed = !!st.dirty;

    const isObj = isPlain(target);
    const inCast = typeof target === 'string' && isSafeKey(target) && isPlain(m.cast) && hasOwn(m.cast, slug(target));
    const isSharedOnly = (isObj && (target.sharedOnly === true || target.scope === 'shared'))
        || target === '__shared__'
        || (target === 'shared' && !inCast);
    const isAll = !isSharedOnly && (target == null || target === '' || target === '*' || (isObj && target.scope === 'all'));

    const clearShared = ({ all = false, syncPhones = false } = {}) => {
        for (const pubKey of Object.keys(st.sharedSeq)) {
            if (!isSafeKey(pubKey)) continue;
            if (!all && !isSharedApp(pubKey, settings, apps)) continue;
            const seq = getNum(st.sharedSeq, pubKey, 0);
            if (getNum(st.sharedSeen, pubKey, -1) !== seq) { st.sharedSeen[pubKey] = seq; changed = true; }
            if (syncPhones && advanceInitPhonesPublic(m, pubKey, seq)) changed = true;
        }
    };

    const clearOnePhone = rawId => {
        const id = isSafeKey(rawId) ? slug(rawId) : '';
        if (!isSafeKey(id)) return;
        const pctx = phoneCtxFor(id) || {};
        const chats = hasOwn(pctx, 'chats') ? pctx.chats : undefined;
        const galleryTotal = hasOwn(pctx, 'galleryTotal') ? pctx.galleryTotal : null;
        const galleryReady = hasOwn(pctx, 'galleryReady') ? !!pctx.galleryReady : true;
        const ps = ensurePhoneNotif(m, id, { chats, galleryTotal, galleryReady, weatherEnabled, mutate: true, sharedState: st });
        if (ps.dirty) changed = true;
        for (const k of Object.keys(ps.feedSeq)) {
            if (!isSafeKey(k)) continue;
            const seq = getNum(ps.feedSeq, k, 0);
            const fk = 'f:' + k;
            if (getNum(ps.seenSeq, fk, -1) !== seq) { ps.seenSeq[fk] = seq; changed = true; }
        }
        for (const pubKey of Object.keys(st.sharedSeq)) {
            if (!isSafeKey(pubKey)) continue;
            const seq = getNum(st.sharedSeq, pubKey, 0);
            const pk = 'p:' + pubKey;
            if (getNum(ps.seenSeq, pk, -1) !== seq) { ps.seenSeq[pk] = seq; changed = true; }
        }
        if (galleryTotal != null) {
            const gTot = toNat(galleryTotal, 0);
            const cur = getNum(ps.seenSeq, 'g:gallery', -1);
            const next = galleryReady ? gTot : Math.max(cur, gTot);
            if (cur !== next) { ps.seenSeq['g:gallery'] = next; changed = true; }
        }
        if (pctx.phoneTotal != null) {
            const pt = toNat(pctx.phoneTotal, 0);
            if (getNum(ps.seenSeq, 'a:phone', -1) !== pt) { ps.seenSeq['a:phone'] = pt; changed = true; }
        }
        for (const ch of Array.isArray(chats) ? chats : []) {
            if (!ch || !isSafeKey(ch.ckey)) continue;
            const ck = 'c:' + ch.ckey;
            const tot = toNat(ch.totalLines, 0);
            if (getNum(ps.seenSeq, ck, -1) !== tot) { ps.seenSeq[ck] = tot; changed = true; }
        }
    };

    if (isSharedOnly) {
        clearShared({ all: false, syncPhones: true });
        return changed;
    }
    if (isAll) {
        const allIds = new Set([...(Array.isArray(ids) ? ids : []), ...Object.keys(m.phones || {})].filter(isSafeKey).map(slug).filter(isSafeKey));
        for (const id of allIds) clearOnePhone(id);
        clearShared({ all: true, syncPhones: false });
        return changed;
    }
    const oneId = isObj ? target.pov : target;
    if (typeof oneId === 'string' && oneId) {
        clearOnePhone(oneId);
        if (includeShared || (isObj && target.includeShared)) clearShared();
    }
    return changed;
}

/** Count pending author-review inbox items across Phone Sim's queues (zero AI cost). */
export function pendingInboxCount(m) {
    if (!isPlain(m)) return 0;
    let n = 0;
    if (isPlain(m.cast)) for (const c of Object.values(m.cast)) if (isPlain(c) && c.pending) n++;
    if (Array.isArray(m.loreInbox)) n += m.loreInbox.length;
    if (Array.isArray(m.memoryInbox)) n += m.memoryInbox.length;
    if (Array.isArray(m.suggestions)) n += m.suggestions.length;
    if (Array.isArray(m.photoSuggestions)) n += m.photoSuggestions.length;
    if (Array.isArray(m.conflicts)) for (const cf of m.conflicts) if (isPlain(cf) && (!cf.status || cf.status === 'open')) n++;
    if (isPlain(m.watcher)) {
        if (Array.isArray(m.watcher.pending)) n += m.watcher.pending.length;
        if (Array.isArray(m.watcher.flags)) n += m.watcher.flags.length;
    }
    if (Array.isArray(m.imageSlots)) n += m.imageSlots.length;
    if (Array.isArray(m.deferred)) n += m.deferred.length;
    if (Array.isArray(m.quests)) for (const q of m.quests) if (isPlain(q) && q.pendingAdvance && q.pendingAdvance.from === q.stage) n++;
    return n;
}

/** Format a compact badge string ('' for 0, e.g. '3', '9+'). */
export function formatBadge(n, max = 9) {
    const v = toNat(n, 0);
    if (!v) return '';
    const cap = Math.max(1, toNat(max, 9));
    return v > cap ? `${cap}+` : String(v);
}

/** Allow only safe image URLs for avatar <img> tags (blocks javascript:, vbscript:, SVG data URLs, //). */
export function safeAvatarUrl(raw) {
    if (typeof raw !== 'string') return '';
    const s = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (!s || /^[\\/]{2}/.test(s)) return '';
    if (/^data:/i.test(s)) return /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon);/i.test(s) ? s : '';
    if (/^(?:https?|blob):/i.test(s)) return s;
    if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return '';
    return s;
}

/** Sanitize a phone screen identifier sent from the iframe or saved in memory. */
export function sanitizeScreen(raw) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim();
    if (!SCREEN_RE.test(s) || BAD_KEYS.has(s)) return '';
    return s;
}

/** Sanitize a chat key (D:... or G:...). */
export function sanitizeCkey(raw) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim();
    if (!CKEY_RE.test(s) || BAD_KEYS.has(s)) return '';
    return s;
}

/** Resolve a screen id (including detail screens like news-0, forum-t-2) to its base app id. */
export function baseAppOfScreen(screen, knownAppIds = null) {
    const s = sanitizeScreen(screen);
    if (!s || s === 'apps' || s === 'lock' || s === 'phxsearch') return '';
    if (s === 'chat' || s === 'chats' || s === 'chats-new' || /^convo-\d+$/.test(s)) return 'chats';
    if (s === 'contacts' || s === 'contact-new' || /^contact-(?:c-)?\d+$/.test(s)) return 'contacts';
    const known = knownAppIds instanceof Set ? knownAppIds : (Array.isArray(knownAppIds) ? new Set(knownAppIds) : null);
    if (known && known.has(s)) return s;
    if (s.startsWith('x-')) return s;
    const em = EXTRA_APP_SCREEN_RE.exec(s);
    const stripped = em ? (em[1] || em[2] || em[3] || em[4] || em[5]) : s.replace(DETAIL_SUFFIX_RE, '');
    if (!isSafeKey(stripped)) return '';
    if (known && known.size && !known.has(stripped)) return s;
    return stripped;
}

const _graphemeSeg = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;
function firstGrapheme(s) {
    if (!s) return '';
    if (_graphemeSeg) {
        const next = _graphemeSeg.segment(s)[Symbol.iterator]().next();
        if (!next.done && next.value && next.value.segment) return next.value.segment;
    }
    return [...s][0] || '';
}
function initialFor(ch, id) {
    const em = ch && typeof ch.emoji === 'string' ? ch.emoji.trim() : '';
    if (em) return firstGrapheme(em) || '?';
    const src = String((ch && (ch.name || ch.handle)) || id || '?').trim();
    return (firstGrapheme(src) || '?').toUpperCase();
}

/**
 * Build the pure view model for the top-bar character-switcher button and pop-up.
 * Groups rows into Unread / In scene / All phones with zero duplicates across groups.
 * Never searches or exposes secret/unrevealed names.
 */
export function buildSwitcherModel({
    ids = [],
    activePov = '',
    sceneIds = [],
    summary = null,
    charFor = id => ({ id, name: id }),
    avatarFor = () => '',
    query = '',
} = {}) {
    const activeId = isSafeKey(activePov) ? activePov : '';
    const uniqIds = [...new Set([...(Array.isArray(ids) ? ids : []), ...(activeId ? [activeId] : [])].filter(isSafeKey))];
    const sceneOrder = new Map();
    (Array.isArray(sceneIds) ? sceneIds : []).forEach((id, idx) => { if (isSafeKey(id) && !sceneOrder.has(id)) sceneOrder.set(id, idx); });
    const byPhone = summary && isPlain(summary.byPhone) ? summary.byPhone : {};
    const rawQuery = String(query || '');
    const qLow = rawQuery.trim().toLowerCase();
    const searchFields = new Map();

    const allRows = uniqIds.map(id => {
        const ch = charFor(id) || { id, name: id };
        const name = String(ch.name || id);
        const handle = String(ch.handle || '');
        if (qLow) {
            const sec = secretOf(ch);
            const nameSlug = slug(name);
            const secProbe = sec ? { name, secret: ch.secret } : null;
            const secSlugs = sec ? sec.names.map(slug).filter(sn => sn && sn.length >= 3 && sn !== nameSlug) : [];
            const isHiddenField = val => {
                if (!sec || !val) return false;
                if (isSecretName(ch, val) || containsSecretName(secProbe, val)) return true;
                const sv = slug(val);
                return !!(sv && secSlugs.some(sn => sv.includes(sn)));
            };
            const fields = [name.toLowerCase()];
            if (handle && !isHiddenField(handle)) fields.push(handle.toLowerCase());
            if (!isHiddenField(id)) fields.push(id.toLowerCase());
            searchFields.set(id, fields);
        }
        const u = hasOwn(byPhone, id) && isPlain(byPhone[id]) ? byPhone[id] : null;
        const personal = u ? toNat(u.personal, 0) : 0;
        const shared = u ? toNat(u.shared, 0) : 0;
        const col = ch.colors && (ch.colors.rightBorder || ch.colors.leftBorder);
        return {
            id,
            name,
            handle,
            initial: initialFor(ch, id),
            avatar: safeAvatarUrl(avatarFor(ch)),
            color: col ? safeColor(col, '') : '',
            active: id === activeId,
            inScene: sceneOrder.has(id),
            personal,
            shared,
            total: personal + shared,
            badge: formatBadge(personal, 99),
        };
    });

    const active = allRows.find(r => r.active) || null;
    let otherUnread = 0;
    let otherPhones = 0;
    let personalTotal = 0;
    for (const r of allRows) {
        personalTotal += r.personal;
        if (!r.active && r.personal > 0) {
            otherUnread += r.personal;
            otherPhones++;
        }
    }

    const filtered = qLow
        ? allRows.filter(r => (searchFields.get(r.id) || []).some(f => f.includes(qLow)))
        : allRows;

    const unreadRows = [];
    const sceneRows = [];
    const restRows = [];
    for (const r of filtered) {
        if (r.personal > 0) unreadRows.push(r);
        else if (r.inScene) sceneRows.push(r);
        else restRows.push(r);
    }
    const byName = (a, b) => a.name.localeCompare(b.name);
    unreadRows.sort((a, b) => (b.personal - a.personal) || byName(a, b));
    sceneRows.sort((a, b) => ((sceneOrder.get(a.id) ?? 999) - (sceneOrder.get(b.id) ?? 999)) || byName(a, b));
    restRows.sort(byName);

    const groups = [];
    if (unreadRows.length) groups.push({ key: 'unread', label: 'Unread', items: unreadRows });
    if (sceneRows.length) groups.push({ key: 'scene', label: 'In scene', items: sceneRows });
    if (restRows.length) groups.push({ key: 'all', label: 'All phones', items: restRows });

    const sharedRead = summary ? summary.sharedRead !== false : true;
    const sharedUpdates = sharedRead && summary && Array.isArray(summary.sharedUpdates)
        ? summary.sharedUpdates.map(u => Object.assign({}, u, { badge: u.badge || formatBadge(u.unread, 99) }))
        : [];
    const sharedTotal = sharedUpdates.reduce((acc, u) => acc + toNat(u.unread, 0), 0);

    return {
        active,
        activePov: activeId,
        count: allRows.length,
        matchedCount: filtered.length,
        searchable: allRows.length >= SWITCHER_SEARCH_MIN,
        query: rawQuery,
        otherUnread,
        otherBadge: formatBadge(otherUnread, 9),
        otherPhones,
        sharedRead,
        sharedUpdates,
        sharedTotal,
        sharedBadge: formatBadge(sharedTotal, 9),
        hasAnyUnread: personalTotal > 0 || sharedTotal > 0,
        groups,
    };
}

function avatarHtml(row) {
    const init = esc((row && row.initial) || '📱');
    const url = row ? safeAvatarUrl(row.avatar) : '';
    const bg = row && row.color ? safeColor(row.color, '') : '';
    const style = bg ? ` style="--phx-ava-bg:${esc(bg)}"` : '';
    return `<span class="phx-sw-ava"${style}><span class="phx-sw-init" aria-hidden="true">${init}</span>${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : ''}</span>`;
}

/** Render inner HTML of the compact top-bar switcher button (zero inline handlers). */
export function renderSwitcherButtonHtml(model) {
    if (!model || !model.active) {
        return '<span class="phx-sw-ava"><span class="phx-sw-init" aria-hidden="true">📱</span></span><span class="phx-sw-name">Phone</span>';
    }
    const pill = model.otherBadge
        ? `<span class="phx-sw-pill" aria-label="${toNat(model.otherUnread)} unread on other phones">${esc(model.otherBadge)}</span>`
        : '';
    const sdot = model.sharedTotal > 0
        ? `<span class="phx-sw-sdot" aria-label="${toNat(model.sharedTotal)} shared updates"></span>`
        : '';
    return `${avatarHtml(model.active)}<span class="phx-sw-name">${esc(model.active.name)}</span>${pill}${sdot}<span class="phx-sw-chev" aria-hidden="true">▾</span>`;
}

/** Render the grouped phone rows inside .phx-sw-list (zero inline handlers). */
export function renderSwitcherListHtml(model) {
    if (!model || !Array.isArray(model.groups) || !model.groups.length) {
        const msg = model && String(model.query || '').trim() ? 'No matching phones.' : 'No phones in this chat yet.';
        return `<div class="phx-sw-empty">${msg}</div>`;
    }
    let tabId = '';
    for (const g of model.groups) {
        for (const r of g.items || []) {
            if (!tabId) tabId = r.id;
            if (r.active) { tabId = r.id; break; }
        }
        if (g.items && g.items.some(r => r.active)) break;
    }
    return model.groups.map(g => {
        const rows = g.items.map(r => {
            const cur = r.active ? '<span class="phx-sw-cur" aria-hidden="true">✓</span>' : '';
            const badge = r.badge ? `<span class="phx-sw-badge" aria-label="${toNat(r.personal)} unread">${esc(r.badge)}</span>` : '';
            const tabIdx = r.id === tabId ? '0' : '-1';
            return `<button type="button" class="phx-sw-row${r.active ? ' is-active' : ''}" role="option" aria-selected="${r.active ? 'true' : 'false'}" data-sw-pov="${esc(r.id)}" tabindex="${tabIdx}">${avatarHtml(r)}<span class="phx-sw-rname">${esc(r.name)}</span>${cur}${badge}</button>`;
        }).join('');
        return `<div class="phx-sw-grp" role="group" data-sw-group="${esc(g.key)}" aria-label="${esc(g.label)}"><div class="phx-sw-gh">${esc(g.label)}</div>${rows}</div>`;
    }).join('');
}

/** Render inner HTML of the character-switcher pop-up panel (zero inline handlers). */
export function renderSwitcherPanelHtml(model) {
    const m = model || buildSwitcherModel();
    const search = m.searchable
        ? `<div class="phx-sw-search"><input type="search" class="text_pole phx-sw-q" placeholder="Find a phone…" aria-label="Filter phones" value="${esc(m.query)}" autocomplete="off"></div>`
        : '';
    const shared = m.sharedRead && m.sharedUpdates.length
        ? `<div class="phx-sw-shared" aria-label="Shared updates"><div class="phx-sw-sh-head"><span>Shared updates</span><button type="button" class="phx-sw-link" data-sw-mark="shared" title="Mark shared updates read across all phones">Clear</button></div><div class="phx-sw-sh-list">${m.sharedUpdates.map(u => `<span class="phx-sw-sh-item"><button type="button" class="phx-sw-sh-open" data-sw-open="${esc(u.id)}" title="Open ${esc(u.label)}">${u.icon ? `<span aria-hidden="true">${esc(u.icon)}</span>` : ''}<span>${esc(u.label)}</span><b>${esc(u.badge)}</b></button><button type="button" class="phx-sw-sh-done" data-sw-seen="${esc(u.id)}" title="Mark ${esc(u.label)} read" aria-label="Mark ${esc(u.label)} read">✓</button></span>`).join('')}</div></div>`
        : '';
    const foot = `<div class="phx-sw-foot"><button type="button" class="phx-sw-markall" data-sw-mark="all"${m.hasAnyUnread ? '' : ' disabled'}>Mark all read</button></div>`;
    return `${search}<div class="phx-sw-list" role="listbox" aria-label="Character phones">${renderSwitcherListHtml(m)}</div>${shared}${foot}`;
}

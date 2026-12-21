// Studio panels for Phase 6C immersion mechanics (Snooping / Borrowed-Phone,
// Burners / Dual-SIM / Alt-Accounts, Emergency / Broadcast Alerts, Clues /
// Evidence tray) and opt-in built-in app toggles (card / chat / phone).
import { esc, safeColor } from './engine.js';
import {
    hasOwn, isPlain, isSafeKey, cleanLine, safeOwnerId, isHiddenChar, getOwnerAppState, containsArcPremise,
} from './phone-interactions.js';
import {
    MECHANICS_CAPS, SNOOP_MODES, SNOOP_LOG_KINDS, SNOOP_RISKS,
    BURNER_CHANNELS, ALERT_KINDS, ALERT_SEVERITIES, ALERT_SOURCES,
    CLUE_SCOPES, CLUE_STATUSES,
    publicSnoopState, getSelectedBurnerId, normalizeAlert, isAlertExpired,
    normalizeEvidenceClue, resolveSafeArcLabel,
} from './phone-mechanics.js';
import { OPT_IN_APPS, OPT_IN_APP_IDS, resolveOptInAppsWithSources, safeRasterUrl } from './phone-extra-apps.js';
import { isSafeLocalRasterUrl } from './phone-theme.js';
import { getPhotoState, effectiveRevealState } from './asset-manifest.js';
import { sliceGraphemes } from './world-design.js';
import { estBadge } from './ui-budget.js';
import { tip, resetBtn, captureUiState, restoreUiState } from './ui-helpers.js';
import { confirmDialog, containsPathSpoiler, isHiddenMystery, parseJump, hostAliveGuard } from './ui-studio.js';
import { makeAlive, readMem, readSettings, safeProseText, safeErrorText, safeToast } from './ui-propose.js';

export const REDACTED_TEXT = '[Hidden — spoiler-safe mystery]';
export const IMMERSION_TABS = Object.freeze([
    Object.freeze(['snoop', '🕵️ Snooping']),
    Object.freeze(['burners', '📱 Burners']),
    Object.freeze(['alerts', '🚨 Alerts']),
    Object.freeze(['clues', '🔎 Clues']),
]);

const TAB_SET = new Set(IMMERSION_TABS.map(([k]) => k));
const OPT_IN_SET = new Set(OPT_IN_APP_IDS);
const OPT_IN_SCOPES = Object.freeze([
    ['chat', 'This chat'],
    ['card', 'This card / group'],
    ['phone', 'One phone'],
]);
const HIDDEN_KEEP = '__im_keep__';
const REDACTED_SENTINEL_ERR = 'Replace the hidden placeholder with real text, leave it blank to keep the existing value, or click Clear.';
const MAX_BURNERS = (MECHANICS_CAPS && Number(MECHANICS_CAPS.burners)) || 60;
const MAX_BURNERS_PER_OWNER = (MECHANICS_CAPS && Number(MECHANICS_CAPS.burnersPerOwner)) || 12;
const MAX_ALERTS = (MECHANICS_CAPS && Number(MECHANICS_CAPS.alerts)) || 80;
const MAX_CLUES = (MECHANICS_CAPS && Number(MECHANICS_CAPS.clues)) || 200;
const DKEY_MAX = 200;
const SNOOP_LOG_CAP = 60;
const APP_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/i;
const SHARED_FILL_APPS = new Set(['music', 'maps']);
const SNOOP_KIND_SET = new Set(SNOOP_LOG_KINDS);
const SNOOP_RISK_SET = new Set(SNOOP_RISKS);
const ALERT_SRC_SET = new Set(ALERT_SOURCES);
const BYPASS_KINDS = new Set(['device', 'hidden', 'app', 'note', 'memo', 'all']);

const SNOOP_KIND_LABELS = Object.assign(Object.create(null), {
    start: 'Start',
    unlock_device: 'Unlock device',
    unlock_fail: 'Failed unlock',
    unlock_app: 'Unlock app',
    unlock_note: 'Unlock note',
    unlock_hidden: 'Unlock hidden',
    unlock_memo: 'Unlock memo',
    view: 'View',
    read: 'Read',
    discovery: 'Discovery',
    alert_dismiss: 'Alert dismissed',
    trace_off: 'Trace off',
    end: 'End',
});

const SNOOP_MODE_LABELS = Object.assign(Object.create(null), {
    snoop: 'Snoop (covert)',
    borrowed: 'Borrowed phone',
});
const CHANNEL_LABELS = Object.assign(Object.create(null), {
    chats: 'Chats',
    phone: 'Phone',
    social: 'Social',
    forum: 'Forum',
    mail: 'Mail',
});
const ALERT_KIND_LABELS = Object.assign(Object.create(null), {
    wea: 'WEA / Emergency',
    curfew: 'Curfew',
    storm: 'Storm / Weather',
    decree: 'Decree / Notice',
    lockdown: 'Lockdown',
    amber: 'Missing / Amber',
    custom: 'Custom',
});
const ALERT_SEV_LABELS = Object.assign(Object.create(null), {
    info: 'Info',
    advisory: 'Advisory',
    watch: 'Watch',
    warning: 'Warning',
    extreme: 'Extreme',
});
const CLUE_STATUS_LABELS = Object.assign(Object.create(null), {
    open: 'Open',
    linked: 'Linked',
    resolved: 'Resolved',
});
const SOURCE_LABELS = Object.assign(Object.create(null), {
    phone: 'phone',
    chat: 'chat',
    card: 'card',
    default: 'default',
});

const BN_FIELDS = new Set(['ownerId', 'label', 'handle', 'number', 'email', 'linkedMysteryId', 'secretName', 'hideFromMe']);
const BN_TOK_FIELDS = new Set(['ownerId', 'linkedMysteryId']);
const BN_RED_FIELDS = new Set(['label', 'handle', 'number', 'email', 'secretName']);
const AL_FIELDS = new Set(['kind', 'severity', 'title', 'body', 'issuer', 'area', 'expiresMin', 'pinned', 'showOnLock', 'sound', 'hideFromMe']);
const CL_FIELDS = new Set(['title', 'snippet', 'note', 'scope', 'ownerId', 'arcId', 'status', 'tags', 'img', 'hideFromMe']);
const CL_TOK_FIELDS = new Set(['ownerId', 'arcId']);
const CL_RED_FIELDS = new Set(['title', 'snippet', 'note', 'tags', 'img']);

const scalarStr = (v, fallback = '') => {
    if (typeof v === 'string') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    return fallback;
};
const scalarNum = (v, fallback = null) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
    if (typeof v === 'string') {
        const t = v.trim();
        if (!t) return fallback;
        const n = Number(t);
        return Number.isFinite(n) ? n : fallback;
    }
    return fallback;
};
const errMsg = (err, fallback) => {
    if (err && typeof err === 'object') {
        const msg = scalarStr(err.message);
        if (msg) return msg;
    }
    return scalarStr(err) || fallback;
};
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const cleanSuffix = ui => scalarStr(ui && ui.idSuffix).replace(/[^a-zA-Z0-9_-]/g, '');
const cleanIdPart = raw => scalarStr(raw).replace(/[^a-zA-Z0-9_-]/g, '_');
const opt = (v, cur, label) => {
    const sv = scalarStr(v);
    return `<option value="${esc(sv)}" ${scalarStr(cur) === sv ? 'selected' : ''}>${esc(scalarStr(label))}</option>`;
};

const isOpenInMap = (openMap, key, fallback = false) => {
    if (!key || !openMap) return !!fallback;
    if (openMap instanceof Map) return openMap.has(key) ? !!openMap.get(key) : !!fallback;
    if (typeof openMap === 'object' && isSafeKey(key, DKEY_MAX) && hasOwn(openMap, key)) return !!openMap[key];
    return !!fallback;
};
const setOpenInMap = (openMap, key, val) => {
    if (!key || !openMap) return;
    if (openMap instanceof Map) openMap.set(key, !!val);
    else if (typeof openMap === 'object' && isSafeKey(key, DKEY_MAX)) openMap[key] = !!val;
};

const imFld = (id, caption, control, extras = '', { cls = '', after = '' } = {}) => {
    const ctrl = String(control).replace(/^(\s*<(?:input|select|textarea)\b)/i, `$1 id="${esc(id)}"`);
    return `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><label for="${esc(id)}">${caption}</label>${extras ? ' ' + extras : ''}</div>${ctrl}${after}</div>`;
};
const imChk = (input, caption, extras = '', { cls = '' } = {}) =>
    `<div class="phx-chk${cls ? ' ' + cls : ''}"><label class="checkbox_label">${input} ${caption}</label>${extras ? ' ' + extras : ''}</div>`;

const msgHtml = (attr, msg) => {
    if (!msg || !msg.text) return `<div class="phx-wt-msg" ${attr} role="status" aria-live="polite" hidden></div>`;
    const isErr = msg.tone === 'error';
    const tone = isErr ? 'is-error' : msg.tone === 'warn' ? 'is-warn' : 'is-ok';
    const role = isErr ? 'alert' : 'status';
    const live = isErr ? 'assertive' : 'polite';
    return `<div class="phx-wt-msg ${tone}" ${attr} role="${role}" aria-live="${live}">${esc(msg.text)}</div>`;
};

const hasSpoiler = (m, text) => {
    const raw = scalarStr(text);
    if (!raw || !m) return false;
    try {
        return !!(containsPathSpoiler(m, raw, { includeSecretNames: true }) || containsArcPremise(m, raw));
    } catch (_e) {
        return true;
    }
};

/** Display-safe text without passing subject-mystery hints (prevents linkedTo oracles). */
const displayText = (m, text, s) => {
    const raw = scalarStr(text);
    if (!raw) return '';
    if (hasSpoiler(m, raw)) return REDACTED_TEXT;
    try {
        const out = safeProseText(m, raw, s);
        return hasSpoiler(m, out) ? REDACTED_TEXT : out;
    } catch (_e) {
        return REDACTED_TEXT;
    }
};

/** Error-safe text using strict credential scrubbing and spoiler/premise masking. */
const errorText = (m, text, s, fallback = '') => {
    const raw = scalarStr(text) || fallback;
    if (!raw) return '';
    if (hasSpoiler(m, raw)) return REDACTED_TEXT;
    try {
        const out = safeErrorText(m, raw, s);
        return hasSpoiler(m, out) ? REDACTED_TEXT : out;
    } catch (_e) {
        return fallback || 'Operation failed.';
    }
};

const emitToast = (level, msg, api) => {
    const text = scalarStr(msg);
    if (!text) return;
    try { safeToast(level, text, api); } catch (_e) { /* ignore malformed memory */ }
};

const safeToastErr = (err, fallback, api) => {
    const clean = errorText(readMem(api), err, readSettings(api), fallback);
    if (clean) emitToast('error', clean, api);
    return clean;
};

function maskField(m, s, rawVal, redactedMap, key) {
    const raw = scalarStr(rawVal);
    if (!raw) return '';
    const shown = displayText(m, raw, s);
    if (shown !== raw) {
        redactedMap[key] = { orig: raw, cleared: false };
        return '';
    }
    return raw;
}

function unmaskField(draft, key, fallback = '') {
    const cur = scalarStr(draft[key], fallback);
    const rec = draft.redacted && hasOwn(draft.redacted, key) ? draft.redacted[key] : null;
    if (rec && !rec.cleared && !cur.trim()) return rec.orig;
    return cur;
}

const isFieldRedacted = (draft, key) => !!(draft && draft.redacted && hasOwn(draft.redacted, key) && !draft.redacted[key].cleared);

function clearRedactedField(draft, key, allowed = null) {
    if (!draft || !draft.redacted || !isSafeKey(key)) return false;
    if (allowed && !allowed.has(key)) return false;
    if (!hasOwn(draft.redacted, key)) return false;
    draft.redacted[key].cleared = true;
    draft[key] = '';
    return true;
}

const hasRedactedSentinel = (draft, keys) => {
    for (const k of keys) {
        if (scalarStr(draft[k]).trim() === REDACTED_TEXT) return true;
    }
    return false;
};

const redClearBtn = (attr, key, label, disabled = false) =>
    `<button type="button" class="menu_button phx-mini" ${attr}="${esc(key)}" title="Clear hidden ${esc(label)}" aria-label="Clear hidden ${esc(label)}"${disabled ? ' disabled' : ''}>Clear</button>`;

/** Per-mount uniform bidirectional tokenizer with a monotonic counter (never reset on redraw). */
function createTokenizer(prefix) {
    const toTok = new Map();
    const toRaw = new Map();
    let seq = 0;
    return {
        tok(raw) {
            const s = scalarStr(raw);
            if (!s) return '';
            if (toTok.has(s)) return toTok.get(s);
            const t = `${prefix}${seq++}`;
            toTok.set(s, t);
            toRaw.set(t, s);
            return t;
        },
        untok(tok) {
            const s = scalarStr(tok);
            if (!s) return '';
            return toRaw.has(s) ? toRaw.get(s) : null;
        },
        clear() {
            toTok.clear();
            toRaw.clear();
        },
    };
}

async function resolveMaybeAsync(val) {
    return (val && typeof val.then === 'function') ? await val : val;
}

const isHiddenCastEntry = c => !!(isPlain(c) && (isHiddenChar(c) || c.hideFromMe === true));

function findCastEntry(m, id) {
    const cid = scalarStr(id).trim();
    if (!cid || !m || !isPlain(m.cast)) return null;
    const cast = m.cast;
    if (isSafeKey(cid) && hasOwn(cast, cid) && isPlain(cast[cid])) return cast[cid];
    const slug = safeOwnerId(cid);
    if (slug) {
        if (isSafeKey(slug) && hasOwn(cast, slug) && isPlain(cast[slug])) return cast[slug];
        for (const [ck, cv] of Object.entries(cast)) {
            if (!isSafeKey(ck) || !isPlain(cv)) continue;
            if (safeOwnerId(scalarStr(cv.id) || ck) === slug || safeOwnerId(ck) === slug) return cv;
        }
    }
    return null;
}

function isHiddenOwnerId(m, id) {
    const cid = scalarStr(id).trim();
    if (!cid || !m || !isPlain(m.cast)) return false;
    if (isHiddenCastEntry(findCastEntry(m, cid))) return true;
    const slug = safeOwnerId(cid);
    if (!slug) return false;
    for (const [ck, cv] of Object.entries(m.cast)) {
        if (!isSafeKey(ck) || !isHiddenCastEntry(cv)) continue;
        if (safeOwnerId(scalarStr(cv.id) || ck) === slug || safeOwnerId(ck) === slug) return true;
    }
    return false;
}

function isHiddenBurnerMysteryEntry(m, linkedId) {
    const lid = scalarStr(linkedId).trim();
    if (!lid) return false;
    const mc = findCastEntry(m, lid);
    if (!mc) return false;
    return mc.hideFromMe === true || isHiddenMystery(mc) || !!(isPlain(mc.mystery) && mc.mystery.hideFromMe && !mc.mystery.revealed);
}

function isHiddenMemoSpeaker(m, ownerId, speaker) {
    if (!m || !isPlain(m.cast) || typeof speaker !== 'string') return false;
    const trimmed = speaker.trim();
    if (!trimmed) return false;
    const oid = safeOwnerId(scalarStr(ownerId));
    const sid = safeOwnerId(trimmed);
    if (sid && sid !== oid && isHiddenOwnerId(m, sid)) return true;
    const low = trimmed.toLowerCase();
    for (const [k, c] of Object.entries(m.cast)) {
        if (!isSafeKey(k) || !isHiddenCastEntry(c)) continue;
        const cid = safeOwnerId(scalarStr(c.id) || k);
        if (cid && cid === oid) continue;
        const nm = scalarStr(c.name).trim().toLowerCase();
        const hd = scalarStr(c.handle).trim().toLowerCase();
        if ((nm && nm === low) || (hd && hd === low)) return true;
    }
    return false;
}

function mentionsHiddenChar(m, charId, text) {
    const raw = scalarStr(text);
    const cid = scalarStr(charId).trim();
    if (!raw || !cid || !m || !isPlain(m.cast)) return false;
    const c = findCastEntry(m, cid);
    if (!isHiddenCastEntry(c)) return false;
    const hay = raw.toLowerCase();
    const terms = new Set();
    const add = v => {
        const t = scalarStr(v).trim().toLowerCase();
        if (t.length >= 2) terms.add(t);
    };
    add(cid);
    add(safeOwnerId(cid));
    add(c.id);
    add(c.name);
    add(c.handle);
    if (Array.isArray(c.aliases)) {
        for (const a of c.aliases.slice(0, 32)) add(a);
    }
    const slug = safeOwnerId(cid);
    if (slug) {
        for (const [ck, cv] of Object.entries(m.cast)) {
            if (cv === c) add(ck);
        }
    }
    for (const term of terms) {
        if (term.length >= 5 && hay.includes(term)) return true;
        if (new RegExp(`(?:^|[^a-z0-9])${escRe(term)}(?:$|[^a-z0-9])`, 'i').test(raw)) return true;
    }
    return false;
}

function safeCharLabel(m, id, s) {
    const cid = scalarStr(id).trim();
    if (!cid) return '';
    const c = findCastEntry(m, cid);
    if (!c) {
        return hasSpoiler(m, cid) ? 'Hidden character' : (displayText(m, cid, s) || 'Character');
    }
    if (isHiddenCastEntry(c)) return 'Hidden character';
    const raw = scalarStr(c.name) || cid;
    const shown = displayText(m, raw, s);
    return (!shown || shown === REDACTED_TEXT) ? 'Hidden character' : shown;
}

function listVisibleCast(m, s, { phoneOnly = false, includeEntities = false, includeMysteries = false } = {}) {
    if (!m || !isPlain(m.cast)) return [];
    const out = [];
    const seen = new Set();
    for (const [key, c] of Object.entries(m.cast)) {
        if (!isSafeKey(key) || !isPlain(c) || c.pending) continue;
        if (isHiddenCastEntry(c)) continue;
        const kind = scalarStr(c.kind) || 'character';
        if (!includeEntities && kind === 'entity') continue;
        if (!includeMysteries && kind === 'mystery') continue;
        if (phoneOnly && c.hasPhone === false) continue;
        const id = safeOwnerId(scalarStr(c.id) || key);
        if (!id || !isSafeKey(id) || seen.has(id)) continue;
        const label = displayText(m, scalarStr(c.name) || id, s);
        if (!label || label === REDACTED_TEXT) continue;
        seen.add(id);
        out.push({ id, label, kind });
    }
    out.sort((a, b) => a.label.localeCompare(b.label));
    return out;
}

function listVisibleMysteries(m, s) {
    if (!m || !isPlain(m.cast)) return [];
    const out = [];
    const seen = new Set();
    for (const [key, c] of Object.entries(m.cast)) {
        if (!isSafeKey(key) || !isPlain(c) || c.pending) continue;
        if (c.kind !== 'mystery') continue;
        if (c.hideFromMe === true || isHiddenMystery(c)) continue;
        const id = safeOwnerId(scalarStr(c.id) || key);
        if (!id || !isSafeKey(id) || seen.has(id)) continue;
        const label = displayText(m, scalarStr(c.name) || id, s);
        if (!label || label === REDACTED_TEXT) continue;
        seen.add(id);
        out.push({ id, label });
    }
    out.sort((a, b) => a.label.localeCompare(b.label));
    return out;
}

function listVisibleArcs(m, s) {
    if (!m || !Array.isArray(m.quests)) return [];
    const out = [];
    const sp = t => hasSpoiler(m, t);
    for (const q of m.quests) {
        if (!isPlain(q) || q.hideFromMe === true) continue;
        const id = scalarStr(q.id).trim();
        if (!id || !isSafeKey(id)) continue;
        let rawLabel = '';
        try { rawLabel = resolveSafeArcLabel(m, id, { hasSpoiler: sp, allowAuthor: false }); }
        catch (_e) { rawLabel = ''; }
        if (!rawLabel) continue;
        const label = displayText(m, rawLabel, s);
        if (!label || label === REDACTED_TEXT) continue;
        out.push({ id, label });
    }
    return out;
}

function listLockableApps(api, m, ownerId, s) {
    const out = [];
    const seen = new Set();
    const push = (id, label, icon = '') => {
        const aid = scalarStr(id).trim();
        if (!aid || aid === 'phxplot' || !APP_ID_RE.test(aid) || !isSafeKey(aid) || seen.has(aid)) return;
        seen.add(aid);
        const safeLbl = displayText(m, scalarStr(label) || aid, s) || 'App';
        const rawIc = scalarStr(icon).trim();
        const safeIc = (rawIc && !hasSpoiler(m, rawIc)) ? sliceGraphemes(rawIc, 8) : '';
        out.push({ id: aid, label: safeLbl, icon: safeIc });
    };
    const pushRows = rows => {
        if (!Array.isArray(rows)) return;
        for (const p of rows) {
            try {
                if (isPlain(p) && !p.disabled && p.hideFromMe !== true) push(p.id, p.label, p.icon);
            } catch (_e) { /* skip malformed app entry */ }
        }
    };
    if (api && typeof api.appProfiles === 'function') {
        try { pushRows(api.appProfiles(ownerId || '')); } catch (_e) { /* fallback below */ }
    }
    if (!out.length && api && typeof api.homeApps === 'function') {
        try { pushRows(api.homeApps(ownerId || '')); } catch (_e) { /* ignore */ }
    }
    if (!out.length) {
        for (const [id, lbl, ic] of [['chats', 'Messages', '💬'], ['phone', 'Phone', '📞'], ['mail', 'Mail', '✉️'], ['notes', 'Notes', '📝'], ['gallery', 'Gallery', '🖼'], ['social', 'Social', '📸']]) {
            push(id, lbl, ic);
        }
    }
    return out;
}

function readDeviceState(api, m, ownerId) {
    const oid = safeOwnerId(scalarStr(ownerId));
    if (!oid) return { lockedApps: [], passcodeHint: '', hasPasscode: false };
    let dev = null;
    if (api && typeof api.getDeviceState === 'function') {
        try { dev = api.getDeviceState(oid); } catch (_e) { dev = null; }
    }
    if (!isPlain(dev) && m && isPlain(m.deviceState) && hasOwn(m.deviceState, oid) && isPlain(m.deviceState[oid])) {
        dev = m.deviceState[oid];
    }
    if (!isPlain(dev)) return { lockedApps: [], passcodeHint: '', hasPasscode: false };
    return {
        lockedApps: Array.isArray(dev.lockedApps)
            ? dev.lockedApps.map(x => scalarStr(x).trim()).filter(x => x && isSafeKey(x))
            : [],
        passcodeHint: typeof dev.passcodeHint === 'string' ? dev.passcodeHint : '',
        hasPasscode: !!((typeof dev.passcode === 'string' && dev.passcode.trim())
            || (typeof dev.passcode === 'number' && Number.isFinite(dev.passcode))),
    };
}

function fmtWhen(row) {
    if (!row || typeof row !== 'object') return '';
    const bits = [];
    const day = scalarNum(row.day, null);
    if (day !== null) bits.push(`Day ${day}`);
    const date = scalarStr(row.date).trim();
    if (date) bits.push(date);
    const time = scalarStr(row.time).trim();
    if (time) bits.push(time);
    return bits.join(' · ');
}

function currentOrigin() {
    try {
        if (typeof window !== 'undefined' && window.location && typeof window.location.origin === 'string') {
            return window.location.origin;
        }
    } catch (_e) { /* ignore */ }
    return '';
}

function currentChatId(api, m) {
    const st = api && api.state && typeof api.state === 'object' ? api.state : null;
    if (st) {
        const mc = st.media && typeof st.media === 'object' ? scalarStr(st.media.chatId).trim() : '';
        if (mc) return mc;
        const sc = st.store && typeof st.store === 'object' ? scalarStr(st.store.chatId).trim() : '';
        if (sc) return sc;
        const cf = st.store && typeof st.store === 'object' ? scalarStr(st.store.chatFolder).trim() : '';
        if (cf.startsWith('PhoneSim_chat_')) {
            const sub = cf.slice('PhoneSim_chat_'.length);
            if (sub) return sub;
        }
    }
    return (m && typeof m === 'object') ? scalarStr(m.chatId).trim() : '';
}

const isAssetBlocked = it => !!(isPlain(it) && (
    it.hidden || it.hideFromMe || it.userHidden || it.deleted || it.purged || it.locked || it.revealState === 'locked'
));

function safeClueThumbUrl(api, m, clue, origin) {
    const raw = scalarStr(clue && clue.img).trim();
    if (!raw || hasSpoiler(m, raw)) return '';
    if (!isSafeLocalRasterUrl(raw, { origin })) return '';
    if (!/^data:/i.test(raw)) {
        const chatId = currentChatId(api, m);
        if (!safeRasterUrl(raw, { origin, allowThumbnail: true, chatId })) return '';
        if (api && typeof api.resolveAsset === 'function') {
            try {
                let it = api.resolveAsset(raw, { includeHidden: true });
                if (!it) {
                    const stripped = raw.split(/[?#]/)[0].replace(/^.*?\/user\/images\//i, '').replace(/^user\/images\//i, '');
                    if (stripped && stripped !== raw) it = api.resolveAsset(stripped, { includeHidden: true });
                }
                if (isPlain(it)) {
                    if (isAssetBlocked(it)) return '';
                    const ps = m ? getPhotoState(m, it) : null;
                    if (isAssetBlocked(ps)) return '';
                    if (effectiveRevealState(it, m, ps) === 'locked') return '';
                    const ow = findCastEntry(m, it.owner);
                    if (ow && (ow.hideFromMe === true || isHiddenMystery(ow))) return '';
                }
            } catch (_e) {
                return '';
            }
        }
        if (clue && clue.scope === 'pov' && api && typeof api.pictureVisible === 'function') {
            try {
                if (!api.pictureVisible(raw, scalarStr(clue.ownerId) || null)) return '';
            } catch (_e) {
                return '';
            }
        }
    }
    return raw;
}

function readCardInfo(api) {
    if (api && typeof api.cardThemeInfo === 'function') {
        try {
            const info = api.cardThemeInfo();
            if (isPlain(info) && info.available) {
                const key = typeof info.key === 'string' ? info.key.trim() : '';
                if (key && isSafeKey(key, 160)) {
                    return {
                        key,
                        label: typeof info.label === 'string' ? info.label : (info.isGroup ? 'This group' : 'This card'),
                        isGroup: !!info.isGroup,
                    };
                }
            }
        } catch (_e) { /* fall through */ }
    }
    try {
        const c = (api && typeof api.ctx === 'function')
            ? api.ctx()
            : (typeof SillyTavern !== 'undefined' && SillyTavern.getContext ? SillyTavern.getContext() : null);
        if (c && typeof c === 'object') {
            if (c.groupId != null) {
                if (typeof c.groupId !== 'string' && (typeof c.groupId !== 'number' || !Number.isFinite(c.groupId))) {
                    return { key: '', label: '', isGroup: false };
                }
                const k = String(c.groupId).trim();
                if (k) return { key: isSafeKey(k, 160) ? k : '', label: 'This group', isGroup: true };
            }
            const idx = (typeof c.characterId === 'number' && Number.isInteger(c.characterId))
                ? c.characterId
                : (typeof c.characterId === 'string' && /^\d+$/.test(c.characterId.trim()) ? Number(c.characterId.trim()) : -1);
            const ch = (Array.isArray(c.characters) && idx >= 0 && idx < c.characters.length) ? c.characters[idx] : null;
            const av = (ch && typeof ch === 'object' && typeof ch.avatar === 'string') ? ch.avatar.trim() : '';
            if (av && isSafeKey(av, 160)) {
                return { key: av, label: scalarStr(ch.name) || 'This card', isGroup: false };
            }
        }
    } catch (_e) { /* ignore */ }
    return { key: '', label: '', isGroup: false };
}

function readOptInLayers(api, ownerId = '') {
    const m = readMem(api);
    let rawS = null;
    if (api && typeof api.rawSettings === 'function') {
        try { rawS = api.rawSettings(); } catch (_e) { rawS = null; }
    }
    const s = rawS || readSettings(api) || {};
    const cardInfo = readCardInfo(api);
    const ck = cardInfo.key;
    const oid = ownerId ? safeOwnerId(ownerId) : '';
    const card = (ck && isPlain(s.cardOptInApps) && hasOwn(s.cardOptInApps, ck) && isPlain(s.cardOptInApps[ck])) ? s.cardOptInApps[ck] : null;
    const chat = (m && isPlain(m.optInApps)) ? m.optInApps : null;
    const phone = (oid && m && isPlain(m.phoneOptInApps) && hasOwn(m.phoneOptInApps, oid) && isPlain(m.phoneOptInApps[oid])) ? m.phoneOptInApps[oid] : null;
    let resolved = null;
    if (api && typeof api.resolveOptInApps === 'function') {
        try {
            const r = api.resolveOptInApps(oid, { withSources: true });
            if (isPlain(r) && isPlain(r.enabled) && isPlain(r.sources)) resolved = r;
            else if (isPlain(r)) {
                const fb = resolveOptInAppsWithSources({ card, chat, phone });
                resolved = { enabled: r, sources: fb.sources };
            }
        } catch (_e) { resolved = null; }
    }
    if (!resolved) resolved = resolveOptInAppsWithSources({ card, chat, phone });
    return { card, chat, phone, cardInfo, enabled: resolved.enabled, sources: resolved.sources };
}

function isOptInFillable(spec, api) {
    if (!spec || spec.id === 'clock' || spec.fillable === false) return false;
    if (api && typeof api.canFillApp === 'function') {
        return !!api.canFillApp({ id: spec.id, type: spec.type, kind: spec.type });
    }
    return false;
}

function layerValueOf(layer, appId) {
    if (isPlain(layer) && hasOwn(layer, appId) && typeof layer[appId] === 'boolean') {
        return layer[appId] ? 'on' : 'off';
    }
    return 'inherit';
}

function parseTriState(raw) {
    if (raw === 'on') return true;
    if (raw === 'off') return false;
    return null;
}

function optInRowHtml(spec, {
    scope, layer, enabled, source, idPrefix, canEdit, canFillNow, fillBusyId = '',
    api, hasChat, ownerId = '', allowSharedFill = false,
}) {
    const appId = spec.id;
    const curVal = layerValueOf(layer, appId);
    const hasOverride = curVal !== 'inherit';
    const isOn = enabled === true;
    const srcKey = hasOwn(SOURCE_LABELS, source) ? source : 'default';
    const fillable = isOptInFillable(spec, api);
    const isClock = appId === 'clock' || spec.fillable === false;
    const selId = `${idPrefix}-oi-${appId}`;
    const isFilling = fillBusyId === appId;
    const isFillingShared = fillBusyId === `${appId}:shared`;
    const fillTitle = !hasChat
        ? 'Open a chat first'
        : !isOn
            ? `Enable ${spec.label} first to fill it with AI`
            : (scope === 'phone' && !ownerId)
                ? 'Pick a phone first'
                : scope === 'card'
                    ? `Optionally generate starter ${spec.label} content on the active chat’s phone with Phone AI`
                    : `Optionally generate starter ${spec.label} content with Phone AI`;
    const inheritLabel = scope === 'card' ? 'Default (off)' : 'Inherit';
    const fillDis = (!canFillNow || !isOn || !!fillBusyId) ? ' disabled' : '';
    const sharedDesc = appId === 'music'
        ? 'Generate shared radio stations and episodes for the active chat (public, spoiler-filtered)'
        : 'Generate shared places for the active chat (public, spoiler-filtered; does not edit map image or pins)';
    const sharedTitle = (!hasChat || !isOn || (scope === 'phone' && !ownerId)) ? fillTitle : sharedDesc;
    const sharedBtn = (fillable && allowSharedFill && SHARED_FILL_APPS.has(appId))
        ? ` <button type="button" class="menu_button phx-mini" data-oi-fill-shared="${esc(appId)}"${fillDis} title="${esc(sharedTitle)}">${isFillingShared ? 'Filling…' : '🌐 Fill shared'}</button>`
        : '';
    const fillBtn = fillable
        ? `<button type="button" class="menu_button phx-mini" data-oi-fill="${esc(appId)}"${fillDis} title="${esc(fillTitle)}">${isFilling ? 'Filling…' : '🔄 Fill'}</button>${sharedBtn}`
        : (isClock ? '<span class="phx-badge phx-badge-act" data-oi-zerotok="1">0-token</span>' : '');
    const walletNote = appId === 'wallet'
        ? ' ' + tip('Custom apps need the wallet permission (off by default). Undoing a wallet.pay refunds the wallet, marks a matching consumed shop order as refunded (not deleted), and leaves inventory untouched.', { cost: '0-token core' })
        : '';
    return `<div class="phx-oi-row${isOn ? ' is-on' : ''}" data-oi-row="${esc(appId)}" data-oi-effective="${isOn ? 'on' : 'off'}" data-oi-source="${esc(srcKey)}">
      <span class="phx-app-ic" style="background:${esc(safeColor(spec.color, '#64748b'))}">${esc(spec.icon)}</span>
      <div class="phx-oi-main">
        <div class="phx-oi-top">
          <b>${esc(spec.label)}</b>${walletNote}
          <span class="phx-badge ${isOn ? 'phx-badge-act' : 'phx-badge-est'}" data-oi-state="${esc(appId)}">${isOn ? 'On' : 'Off'}</span>
          <span class="phx-badge phx-badge-est" data-oi-src="${esc(appId)}" title="Effective value source (phone &gt; chat &gt; card &gt; default)">${esc(srcKey)}</span>
          ${isClock ? '' : '<small class="phx-dim">0-token core</small>'}
        </div>
        <small class="phx-dim phx-break">${esc(spec.desc)}</small>
      </div>
      <div class="phx-oi-acts">
        <label class="phx-sr-only" for="${esc(selId)}">${esc(spec.label)} (${esc(scope)})</label>
        <select class="text_pole phx-oi-sel" id="${esc(selId)}" data-oi-val="${esc(appId)}" data-oi-scope="${esc(scope)}" aria-label="${esc(spec.label)} ${esc(scope)} setting"${canEdit ? '' : ' disabled'}>
          ${opt('inherit', curVal, inheritLabel)}
          ${opt('on', curVal, 'On')}
          ${opt('off', curVal, 'Off')}
        </select>
        <button type="button" class="menu_button phx-mini" data-oi-inherit="${esc(appId)}" data-oi-scope="${esc(scope)}" title="Clear ${esc(scope)} override and inherit"${(!canEdit || !hasOverride) ? ' disabled' : ''}>↺ Inherit</button>
        ${fillBtn}
      </div>
    </div>`;
}

async function applyOptInToggle(api, appId, value, { scope, ownerId = '', cardKey = '' }) {
    if (!OPT_IN_SET.has(appId)) return { ok: false, error: 'Invalid opt-in app.' };
    if (!api || typeof api.setOptInApp !== 'function') return { ok: false, error: 'Opt-in app control is unavailable.' };
    const opts = { scope, refresh: true };
    if (scope === 'phone') opts.ownerId = ownerId;
    if (scope === 'card' && cardKey) opts.cardKey = cardKey;
    try {
        return await resolveMaybeAsync(api.setOptInApp(appId, value, opts));
    } catch (err) {
        return { ok: false, error: errMsg(err, 'Could not update opt-in app.') };
    }
}

async function runOptInFill(api, appId, { ownerId = '', shared = false } = {}) {
    const spec = OPT_IN_APPS.find(a => a.id === appId);
    if (!spec || !isOptInFillable(spec, api)) {
        return { ok: false, error: 'This app does not support AI fill.' };
    }
    if (!api || typeof api.fillExtraApp !== 'function') {
        return { ok: false, error: 'AI fill is unavailable.' };
    }
    const opts = { manual: true };
    if (ownerId) { opts.ownerId = ownerId; opts.pov = ownerId; }
    if (shared && SHARED_FILL_APPS.has(appId)) opts.shared = true;
    return await resolveMaybeAsync(api.fillExtraApp(appId, opts));
}

function formatFillSuccess(spec, res, isShared = false) {
    const n = Math.max(0, scalarNum(res && res.added, 0));
    const targetLbl = isShared ? `shared ${spec.label}` : spec.label;
    if (n > 0) return `Added ${n} item${n === 1 ? '' : 's'} to ${targetLbl}.`;
    if (res && res.changed === true) return `Updated ${targetLbl} settings (no new items added).`;
    return `${spec.label}${isShared ? ' shared' : ''} fill completed (no new items added).`;
}

/* ================================================================== Opt-In Apps Panel (Apps tab) */

const _hostCleanups = new WeakMap();

/**
 * Mount the Opt-In Built-In Apps panel (card / chat / phone scopes).
 * Returns `{ refresh, destroy, isBusy }`.
 */
export function renderOptInAppsPanel(host, api, ui = {}, { onChanged = null } = {}) {
    if (!host) return { refresh() {}, destroy() {}, isBusy: () => false };
    const prev = _hostCleanups.get(host);
    if (typeof prev === 'function') prev();

    const sfx = cleanSuffix(ui);
    const pfx = `phx-oip${sfx}`;
    const isHostAlive = hostAliveGuard(host, ui);
    const alive = makeAlive(api, isHostAlive);
    const initMem = readMem(api);
    const initEpoch = api && api.state ? api.state.chatEpoch : 0;

    let st = (ui && ui.optInState && ui.optInState.mem === initMem && ui.optInState.epoch === initEpoch)
        ? ui.optInState
        : null;
    if (!st) {
        st = {
            mem: initMem,
            epoch: initEpoch,
            scope: initMem ? 'chat' : 'card',
            ownerId: '',
            msg: null,
        };
        if (ui && typeof ui === 'object') ui.optInState = st;
    }

    const ownerTok = createTokenizer('__oic_');
    let fillBusyId = '';
    let toggleBusy = false;
    let destroyed = false;
    const canAct = () => !destroyed && alive();

    const draw = ({ keepFocus = true } = {}) => {
        if (!canAct()) return;
        const m = readMem(api);
        const s = readSettings(api) || {};
        const hasChat = !!m;
        const snap = keepFocus && host.innerHTML ? captureUiState(host) : null;
        const owners = hasChat ? listVisibleCast(m, s, { phoneOnly: true }) : [];
        if (st.scope === 'phone') {
            if (!hasChat) st.scope = 'card';
            else if (!st.ownerId || !owners.some(o => o.id === st.ownerId)) {
                st.ownerId = owners[0] ? owners[0].id : '';
            }
        }
        const effOwner = st.scope === 'phone' ? st.ownerId : '';
        const info = readOptInLayers(api, effOwner);
        const layer = st.scope === 'card' ? info.card : (st.scope === 'phone' ? info.phone : info.chat);
        const hasCard = !!info.cardInfo.key;
        const canEdit = !toggleBusy && (st.scope === 'card' ? hasCard : (st.scope === 'phone' ? (hasChat && !!effOwner) : hasChat));
        const canFillNow = !toggleBusy && hasChat && (st.scope !== 'phone' || !!effOwner) && typeof api?.fillExtraApp === 'function';
        const scopeNote = st.scope === 'card'
            ? (hasCard
                ? `Applies to every chat on ${displayText(m, info.cardInfo.label || 'this card', s)} unless overridden by chat or phone.${hasChat ? ' Fill actions still populate the active chat’s phone.' : ''}`
                : 'No active character card or group. Select a card or group to save card-level defaults.')
            : st.scope === 'phone'
                ? (owners.length
                    ? 'Overrides chat and card settings for the selected phone only.'
                    : 'No visible characters with a phone in this chat yet.')
                : (hasChat
                    ? 'Applies to every phone in this chat unless overridden on an individual phone.'
                    : 'Open a chat to change chat-level opt-in apps.');

        const ownerSelHtml = st.scope === 'phone' && hasChat
            ? imFld(`${pfx}-owner`, 'Phone', `<select class="text_pole" data-oi-owner="1">${owners.length ? owners.map(o => opt(ownerTok.tok(o.id), ownerTok.tok(st.ownerId), o.label)).join('') : '<option value="">(no phones)</option>'}</select>`)
            : '';

        const rowsHtml = OPT_IN_APPS.map(spec => optInRowHtml(spec, {
            scope: st.scope,
            layer,
            enabled: info.enabled[spec.id] === true,
            source: info.sources[spec.id] || 'default',
            idPrefix: pfx,
            canEdit,
            canFillNow,
            fillBusyId,
            api,
            hasChat,
            ownerId: effOwner,
            allowSharedFill: true,
        })).join('');

        host.innerHTML = `<div class="phx-oi-panel" data-optin-apps-panel data-oi-active-scope="${esc(st.scope)}">
          <div class="phx-row">
            <h3 style="margin:0;flex:1">🧩 Opt-in built-in apps</h3>
            ${estBadge(api, 'appfill')}
            ${tip('All 5 apps start off and run on a zero-token core. Precedence is phone > chat > card > default (off). Clock is strictly zero-token and never calls AI.', { cost: '0-token core; optional Fill uses 1 appfill call' })}
          </div>
          <div class="phx-row phx-oi-scopes" role="tablist" aria-label="Opt-in app scope">
            ${OPT_IN_SCOPES.map(([k, lbl]) => `<button type="button" role="tab" aria-selected="${st.scope === k ? 'true' : 'false'}" class="menu_button phx-mini${st.scope === k ? ' is-on' : ''}" data-oi-tab="${esc(k)}"${(!hasChat && k !== 'card') ? ' disabled' : ''}>${esc(lbl)}</button>`).join('')}
          </div>
          ${ownerSelHtml}
          <small class="phx-dim">${esc(scopeNote)}</small>
          ${msgHtml('data-oi-msg', st.msg)}
          <div class="phx-oi-list">${rowsHtml}</div>
          <small class="phx-dim">Tip: Phone apps edit personal items only. Shared Maps places and Music stations/episodes are populated via Studio’s Fill shared button (AI Fill does not write shared map images or map pins).</small>
        </div>`;
        if (snap) restoreUiState(host, snap);
    };

    const onChange = async e => {
        if (!canAct()) return;
        const t = e && e.target;
        if (!t || !t.dataset) return;
        if (t.dataset.oiOwner !== undefined) {
            e.stopPropagation();
            if (toggleBusy) return;
            const id = ownerTok.untok(t.value);
            if (id !== null && (!id || isSafeKey(id))) {
                st.ownerId = id;
                st.msg = null;
                draw();
            }
            return;
        }
        if (t.dataset.oiVal) {
            e.stopPropagation();
            if (toggleBusy) return;
            const appId = t.dataset.oiVal;
            const scope = t.dataset.oiScope || st.scope;
            const val = parseTriState(t.value);
            const cardKey = scope === 'card' ? readCardInfo(api).key : '';
            toggleBusy = true;
            let res = null;
            try {
                res = await applyOptInToggle(api, appId, val, { scope, ownerId: st.ownerId, cardKey });
            } finally {
                toggleBusy = false;
            }
            if (!canAct()) return;
            if (!res || !res.ok) {
                st.msg = { tone: 'error', text: safeToastErr(res && res.error, 'Could not update opt-in app.', api) };
                draw();
                return;
            }
            const spec = OPT_IN_APPS.find(a => a.id === appId);
            const lbl = spec ? spec.label : appId;
            st.msg = { tone: 'ok', text: val === null ? `${lbl} now inherits at ${scope} scope.` : `${lbl} set to ${val ? 'On' : 'Off'} (${scope}).` };
            if (typeof onChanged === 'function') onChanged({ appId, scope, value: val });
            if (canAct()) draw();
        }
    };

    const onClick = async e => {
        if (!canAct()) return;
        const t = e && e.target;
        if (!t || typeof t.closest !== 'function') return;
        const tabBtn = t.closest('[data-oi-tab]');
        if (tabBtn) {
            e.preventDefault(); e.stopPropagation();
            if (toggleBusy) return;
            const next = tabBtn.dataset.oiTab;
            if (next && OPT_IN_SCOPES.some(([k]) => k === next) && next !== st.scope && !tabBtn.disabled) {
                st.scope = next;
                st.msg = null;
                draw();
            }
            return;
        }
        const inhBtn = t.closest('[data-oi-inherit]');
        if (inhBtn) {
            e.preventDefault(); e.stopPropagation();
            if (inhBtn.disabled || toggleBusy) return;
            const appId = inhBtn.dataset.oiInherit;
            const scope = inhBtn.dataset.oiScope || st.scope;
            const cardKey = scope === 'card' ? readCardInfo(api).key : '';
            toggleBusy = true;
            let res = null;
            try {
                res = await applyOptInToggle(api, appId, null, { scope, ownerId: st.ownerId, cardKey });
            } finally {
                toggleBusy = false;
            }
            if (!canAct()) return;
            if (!res || !res.ok) {
                st.msg = { tone: 'error', text: safeToastErr(res && res.error, 'Could not reset opt-in app.', api) };
                draw();
                return;
            }
            const spec = OPT_IN_APPS.find(a => a.id === appId);
            st.msg = { tone: 'ok', text: `${spec ? spec.label : appId} reset to inherit (${scope}).` };
            if (typeof onChanged === 'function') onChanged({ appId, scope, value: null });
            if (canAct()) draw();
            return;
        }
        const fillBtn = t.closest('[data-oi-fill],[data-oi-fill-shared]');
        if (fillBtn) {
            e.preventDefault(); e.stopPropagation();
            if (fillBtn.disabled || fillBusyId || toggleBusy) return;
            const isShared = fillBtn.dataset.oiFillShared !== undefined;
            const appId = isShared ? fillBtn.dataset.oiFillShared : fillBtn.dataset.oiFill;
            if (isShared && !SHARED_FILL_APPS.has(appId)) return;
            const spec = OPT_IN_APPS.find(a => a.id === appId);
            if (!spec || !isOptInFillable(spec, api)) return;
            fillBusyId = isShared ? `${appId}:shared` : appId;
            st.msg = null;
            draw();
            let res = null;
            try {
                res = await runOptInFill(api, appId, {
                    ownerId: st.scope === 'phone' ? st.ownerId : '',
                    shared: isShared,
                });
            } catch (err) {
                res = { ok: false, error: errMsg(err, 'AI fill failed.') };
            } finally {
                fillBusyId = '';
            }
            if (!canAct()) return;
            if (res && res.aborted) {
                const warn = errorText(readMem(api), res.error, readSettings(api), 'AI fill was cancelled.');
                st.msg = { tone: 'warn', text: warn };
                draw();
                return;
            }
            if (!res || !res.ok) {
                st.msg = { tone: 'error', text: safeToastErr(res && res.error, 'AI fill failed.', api) };
            } else {
                const msg = formatFillSuccess(spec, res, isShared);
                st.msg = { tone: 'ok', text: msg };
                emitToast('success', msg, api);
            }
            draw();
        }
    };

    if (typeof host.addEventListener === 'function') {
        host.addEventListener('change', onChange);
        host.addEventListener('click', onClick);
    }
    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        ownerTok.clear();
        if (typeof host.removeEventListener === 'function') {
            host.removeEventListener('change', onChange);
            host.removeEventListener('click', onClick);
        }
        if (_hostCleanups.get(host) === destroy) _hostCleanups.delete(host);
    };
    _hostCleanups.set(host, destroy);
    draw({ keepFocus: false });
    return {
        refresh: () => { if (canAct()) draw({ keepFocus: true }); },
        isBusy: () => !!(fillBusyId || toggleBusy),
        destroy,
    };
}

/* ================================================================== Character Editor (Phone & Look) helpers */

/** Render per-phone opt-in built-in apps section inside the character editor's Phone & Look tab. */
export function phoneOptInSectionHtml(ownerId, api, { idSuffix = '', openMap = null } = {}) {
    const rawId = typeof ownerId === 'string' ? ownerId.trim() : '';
    const oid = safeOwnerId(rawId);
    if (!rawId || !isSafeKey(rawId) || !oid || !isSafeKey(oid)) return '';
    const m = readMem(api);
    if (!m) return '';
    const hiddenOwner = isHiddenOwnerId(m, rawId);
    const maskOwner = hiddenOwner || hasSpoiler(m, rawId);
    const sfx = cleanIdPart(idSuffix);
    const dkey = `char-optin:${maskOwner ? 'hidden' : rawId}${sfx}`;
    const isOpen = isOpenInMap(openMap, dkey, false);
    if (maskOwner) {
        const note = hiddenOwner ? 'Hidden while this mystery is hidden from you.' : 'Hidden for spoiler safety.';
        return `<details class="phx-sec phx-oi-char" data-dkey="${esc(dkey)}"${isOpen ? ' open' : ''}>
      <summary><b>🧩 Opt-in built-in apps</b> <small>hidden</small></summary>
      <div class="phx-wt-body"><small class="phx-dim">${note}</small></div>
    </details>`;
    }
    const idPfx = `phx-coi${sfx}-${cleanIdPart(rawId)}`;
    const info = readOptInLayers(api, oid);
    const onCount = OPT_IN_APP_IDS.filter(id => info.enabled[id] === true).length;
    const canFillNow = typeof api?.fillExtraApp === 'function';
    const rows = OPT_IN_APPS.map(spec => optInRowHtml(spec, {
        scope: 'phone',
        layer: info.phone,
        enabled: info.enabled[spec.id] === true,
        source: info.sources[spec.id] || 'default',
        idPrefix: idPfx,
        canEdit: true,
        canFillNow,
        api,
        hasChat: true,
        ownerId: oid,
        allowSharedFill: false,
    })).join('');
    return `<details class="phx-sec phx-oi-char" data-dkey="${esc(dkey)}" data-char-optin="${esc(rawId)}"${isOpen ? ' open' : ''}>
      <summary><b>🧩 Opt-in built-in apps</b> <small>${onCount}/${OPT_IN_APPS.length} on · phone &gt; chat &gt; card</small></summary>
      <div class="phx-wt-body">
        <div class="phx-row"><small class="phx-dim" style="flex:1">Override card and chat defaults for this phone, or leave on Inherit.</small><button type="button" class="menu_button phx-mini" data-jump="apps:apps:__optin">Card &amp; chat defaults</button></div>
        <div class="phx-oi-list">${rows}</div>
      </div>
    </details>`;
}

/** Render per-phone locked-apps section (used during Snooping / Borrowed-Phone) in Phone & Look. */
export function phoneLockedAppsSectionHtml(ownerId, api, { idSuffix = '', openMap = null } = {}) {
    const rawId = typeof ownerId === 'string' ? ownerId.trim() : '';
    const oid = safeOwnerId(rawId);
    if (!rawId || !isSafeKey(rawId) || !oid || !isSafeKey(oid)) return '';
    const m = readMem(api);
    if (!m) return '';
    const s = readSettings(api) || {};
    const hiddenOwner = isHiddenOwnerId(m, rawId);
    const maskOwner = hiddenOwner || hasSpoiler(m, rawId);
    const sfx = cleanIdPart(idSuffix);
    const dkey = `char-locked-apps:${maskOwner ? 'hidden' : rawId}${sfx}`;
    const isOpen = isOpenInMap(openMap, dkey, false);
    if (maskOwner) {
        const note = hiddenOwner ? 'Hidden while this mystery is hidden from you.' : 'Hidden for spoiler safety.';
        return `<details class="phx-sec phx-la-char" data-dkey="${esc(dkey)}"${isOpen ? ' open' : ''}>
      <summary><b>🔒 App locks (snooping)</b> <small>hidden</small></summary>
      <div class="phx-wt-body"><small class="phx-dim">${note}</small></div>
    </details>`;
    }
    const dev = readDeviceState(api, m, oid);
    const lockedSet = new Set(dev.lockedApps);
    const apps = listLockableApps(api, m, oid, s).filter(a => !hasSpoiler(m, a.id));
    const visibleLockedCount = apps.filter(a => lockedSet.has(a.id)).length;
    const body = `<div class="phx-row"><small class="phx-dim" style="flex:1">Locked apps require this phone’s passcode (or an author bypass) during Snooping / Borrowed-Phone sessions. Edit passcode &amp; hint in Device state above.</small><button type="button" class="menu_button phx-mini" data-jump="plot:immersion:snoop">🕵️ Snooping</button></div>
           <div class="phx-chips">${apps.map(a => {
               const cid = `phx-cla${sfx}-${cleanIdPart(rawId)}-${cleanIdPart(a.id)}`;
               return `<label class="checkbox_label" for="${esc(cid)}"><input type="checkbox" id="${esc(cid)}" data-la-app="${esc(a.id)}" ${lockedSet.has(a.id) ? 'checked' : ''}> ${esc((a.icon ? a.icon + ' ' : '') + a.label)}</label>`;
           }).join('') || '<small class="phx-dim">No apps available.</small>'}</div>`;
    return `<details class="phx-sec phx-la-char" data-dkey="${esc(dkey)}" data-char-locked-apps="${esc(rawId)}"${isOpen ? ' open' : ''}>
      <summary><b>🔒 App locks (snooping)</b> <small>${visibleLockedCount} locked</small></summary>
      <div class="phx-wt-body">${body}</div>
    </details>`;
}

/** Handle `change` events inside `[data-char-optin]` or `[data-char-locked-apps]`. */
export async function handlePhoneOptInChange(target, ownerId, api, { alive = null } = {}) {
    if (!target || !target.dataset || !api) return false;
    const rawId = typeof ownerId === 'string' ? ownerId.trim() : '';
    const oid = safeOwnerId(rawId);
    if (!rawId || !isSafeKey(rawId) || !oid || !isSafeKey(oid)) return false;
    const isAlive = typeof alive === 'function' ? alive : makeAlive(api);
    if (!isAlive()) return false;
    const m0 = readMem(api);
    if (!m0 || isHiddenOwnerId(m0, rawId) || hasSpoiler(m0, rawId)) return false;
    if (target.dataset.oiVal) {
        const appId = target.dataset.oiVal;
        const val = parseTriState(target.value);
        let res = null;
        try {
            res = await applyOptInToggle(api, appId, val, { scope: 'phone', ownerId: oid });
        } catch (err) {
            res = { ok: false, error: errMsg(err, 'Could not update opt-in app.') };
        }
        if (!isAlive()) return false;
        if (!res || !res.ok) {
            safeToastErr(res && res.error, 'Could not update opt-in app.', api);
        }
        return true;
    }
    if (target.dataset.laApp) {
        const appId = scalarStr(target.dataset.laApp).trim();
        if (!appId || !APP_ID_RE.test(appId) || !isSafeKey(appId) || appId === 'phxplot' || hasSpoiler(m0, appId) || typeof api.setAppLocked !== 'function') return false;
        let res = null;
        let lockErr = '';
        try {
            res = await resolveMaybeAsync(api.setAppLocked(oid, appId, !!target.checked, { refresh: true }));
        } catch (err) {
            lockErr = errMsg(err, 'Could not update app lock.');
        }
        if (!isAlive()) return false;
        if (lockErr || !res) {
            safeToastErr(lockErr, 'Could not update app lock.', api);
        }
        return true;
    }
    return false;
}

/** Handle `click` events inside `[data-char-optin]`. */
export async function handlePhoneOptInClick(target, ownerId, api, { alive = null } = {}) {
    if (!target || typeof target.closest !== 'function' || !api) return false;
    const rawId = typeof ownerId === 'string' ? ownerId.trim() : '';
    const oid = safeOwnerId(rawId);
    if (!rawId || !isSafeKey(rawId) || !oid || !isSafeKey(oid)) return false;
    const isAlive = typeof alive === 'function' ? alive : makeAlive(api);
    if (!isAlive()) return false;
    const m0 = readMem(api);
    if (!m0 || isHiddenOwnerId(m0, rawId) || hasSpoiler(m0, rawId)) return false;
    const inh = target.closest('[data-oi-inherit]');
    if (inh) {
        if (inh.disabled) return false;
        let res = null;
        try {
            res = await applyOptInToggle(api, inh.dataset.oiInherit, null, { scope: 'phone', ownerId: oid });
        } catch (err) {
            res = { ok: false, error: errMsg(err, 'Could not reset opt-in app.') };
        }
        if (!isAlive()) return false;
        if (!res || !res.ok) safeToastErr(res && res.error, 'Could not reset opt-in app.', api);
        return true;
    }
    const fill = target.closest('[data-oi-fill]');
    if (fill) {
        if (fill.disabled) return false;
        const appId = fill.dataset.oiFill;
        const spec = OPT_IN_APPS.find(a => a.id === appId);
        if (!spec || !isOptInFillable(spec, api)) return false;
        fill.disabled = true;
        let res = null;
        try {
            res = await runOptInFill(api, appId, { ownerId: oid });
        } catch (err) {
            res = { ok: false, error: errMsg(err, 'AI fill failed.') };
        } finally {
            if (isAlive()) {
                const curM = readMem(api);
                const stillOn = !!(curM && !isHiddenOwnerId(curM, rawId) && !hasSpoiler(curM, rawId)
                    && readOptInLayers(api, oid).enabled[appId] === true);
                fill.disabled = !stillOn;
            }
        }
        if (!isAlive()) return false;
        if (res && res.aborted) {
            if (res.error) emitToast('warning', errorText(readMem(api), res.error, readSettings(api), 'AI fill was cancelled.'), api);
            return true;
        }
        if (!res || !res.ok) safeToastErr(res && res.error, 'AI fill failed.', api);
        else emitToast('success', formatFillSuccess(spec, res, false), api);
        return true;
    }
    return false;
}

/* ================================================================== Immersion Drafts & Readers */

function freshBurnerDraft(defaultOwner = '') {
    return {
        id: '',
        ownerId: defaultOwner,
        label: '',
        handle: '',
        number: '',
        email: '',
        channels: [...BURNER_CHANNELS],
        linkedMysteryId: '',
        secretName: '',
        knowers: [],
        hiddenKnowers: [],
        hideFromMe: false,
        redacted: Object.create(null),
    };
}

function draftFromBurner(b, m, s, visibleIds) {
    const red = Object.create(null);
    const allK = Array.isArray(b.knowers) ? b.knowers.map(x => scalarStr(x)).filter(x => x && isSafeKey(x)) : [];
    const visSet = new Set(visibleIds);
    const ownerId = scalarStr(b.ownerId);
    const rawSec = scalarStr(b.secretName);
    let secretName = '';
    if (rawSec) {
        const owner = findCastEntry(m, ownerId);
        const ownerRevealed = !!(owner && !isHiddenCastEntry(owner) && isPlain(owner.secret) && owner.secret.revealed === true);
        if (!ownerRevealed) {
            red.secretName = { orig: rawSec, cleared: false };
        } else {
            secretName = maskField(m, s, rawSec, red, 'secretName');
        }
    }
    return {
        id: scalarStr(b.id),
        ownerId,
        label: maskField(m, s, b.label, red, 'label'),
        handle: maskField(m, s, b.handle, red, 'handle'),
        number: maskField(m, s, b.number, red, 'number'),
        email: maskField(m, s, b.email, red, 'email'),
        channels: Array.isArray(b.channels) ? b.channels.filter(x => typeof x === 'string' && BURNER_CHANNELS.includes(x)) : [],
        linkedMysteryId: scalarStr(b.linkedMysteryId),
        secretName,
        knowers: allK.filter(id => visSet.has(id)),
        hiddenKnowers: allK.filter(id => !visSet.has(id)),
        hideFromMe: !!b.hideFromMe,
        redacted: red,
    };
}

function readBurners(api, m, sessionHidden) {
    let rawList = [];
    if (api && typeof api.getBurners === 'function') {
        try {
            const r = api.getBurners({ includeHidden: true });
            if (Array.isArray(r)) rawList = r;
        } catch (_e) { rawList = []; }
    } else if (m && Array.isArray(m.burners)) {
        rawList = m.burners;
    }
    const rawHidden = new Set(sessionHidden || []);
    if (m && Array.isArray(m.burners)) {
        for (const r of m.burners) {
            if (!isPlain(r) || r.hideFromMe !== true) continue;
            const rid = scalarStr(r.id);
            if (rid) rawHidden.add(rid);
        }
    }
    const out = [];
    const seen = new Set();
    for (const b of rawList) {
        if (!isPlain(b)) continue;
        const id = scalarStr(b.id);
        if (!id || !isSafeKey(id) || seen.has(id)) continue;
        seen.add(id);
        const handle = scalarStr(b.handle);
        const channels = b.channels == null
            ? [...BURNER_CHANNELS]
            : (Array.isArray(b.channels)
                ? [...new Set(b.channels.map(x => scalarStr(x).trim().toLowerCase()).filter(x => BURNER_CHANNELS.includes(x)))]
                : []);
        out.push({
            id,
            ownerId: scalarStr(b.ownerId),
            label: scalarStr(b.label) || handle,
            handle,
            number: scalarStr(b.number),
            email: scalarStr(b.email),
            channels,
            linkedMysteryId: scalarStr(b.linkedMysteryId),
            secretName: scalarStr(b.secretName),
            knowers: Array.isArray(b.knowers) ? b.knowers.map(x => scalarStr(x)).filter(x => x && isSafeKey(x)) : [],
            active: b.active !== false,
            hideFromMe: b.hideFromMe === true || rawHidden.has(id),
        });
    }
    return out;
}

function freshAlertDraft() {
    return {
        kind: 'wea',
        severity: 'warning',
        title: '',
        body: '',
        issuer: '',
        area: '',
        expiresMin: '',
        targets: [],
        pinned: false,
        showOnLock: true,
        sound: true,
        hideFromMe: false,
    };
}

function readAlerts(api, m, viewerId, showInactive, sessionHidden, revealedSet = null) {
    const rawHidden = new Set(sessionHidden || []);
    if (m && Array.isArray(m.alerts)) {
        for (const r of m.alerts) {
            if (!isPlain(r) || r.hideFromMe !== true) continue;
            const rid = scalarStr(r.id);
            if (rid) rawHidden.add(rid);
        }
    }
    const normSrc = v => {
        const src = scalarStr(v, 'author');
        return ALERT_SRC_SET.has(src) ? src : 'author';
    };
    if (viewerId) {
        let rows = [];
        if (api && typeof api.activeAlertsFor === 'function') {
            try {
                const r = api.activeAlertsFor(viewerId, { includeDismissed: !!showInactive });
                if (Array.isArray(r)) rows = r;
            } catch (_e) { rows = []; }
        }
        const out = [];
        for (const a of rows) {
            if (!isPlain(a)) continue;
            const id = scalarStr(a.id);
            if (!id || !isSafeKey(id)) continue;
            const isHid = a.hideFromMe === true || rawHidden.has(id);
            if (isHid && !(revealedSet && revealedSet.has(id))) continue;
            const targets = Array.isArray(a.targets) ? a.targets.map(x => scalarStr(x)).filter(Boolean) : [];
            out.push({
                id,
                kind: scalarStr(a.kind) || 'wea',
                severity: scalarStr(a.severity) || 'warning',
                title: scalarStr(a.title),
                body: scalarStr(a.body),
                issuer: scalarStr(a.issuer),
                area: scalarStr(a.area),
                targets,
                isTargeted: !!(a.isTargeted || targets.length),
                source: normSrc(a.source),
                pinned: !!a.pinned,
                showOnLock: a.showOnLock !== false,
                sound: a.sound !== false,
                active: a.active !== false,
                expired: false,
                dismissed: !!a.dismissed,
                hideFromMe: isHid,
                day: a.day, date: a.date, time: a.time, createdAt: scalarNum(a.createdAt, 0),
            });
        }
        return out;
    }
    const out = [];
    const seen = new Set();
    let hasIdlessRaw = false;
    if (m && Array.isArray(m.alerts)) {
        const now = Date.now();
        for (const raw of m.alerts) {
            if (!isPlain(raw)) continue;
            const rawId = scalarStr(raw.id).trim();
            if (!rawId || !isSafeKey(rawId)) { hasIdlessRaw = true; continue; }
            let a = null;
            try { a = normalizeAlert(raw); } catch (_e) { a = null; }
            if (!a || !isSafeKey(a.id) || seen.has(a.id)) continue;
            let expired = false;
            try { expired = isAlertExpired(a, { clock: m.clock, now }); } catch (_e) { expired = false; }
            if (!showInactive && (!a.active || expired)) continue;
            seen.add(a.id);
            out.push({
                id: a.id,
                kind: a.kind,
                severity: a.severity,
                title: a.title,
                body: a.body,
                issuer: a.issuer,
                area: a.area,
                targets: a.targets.slice(),
                isTargeted: a.targets.length > 0,
                source: normSrc(a.source),
                pinned: a.pinned,
                showOnLock: a.showOnLock,
                sound: a.sound,
                active: a.active,
                expired,
                dismissed: false,
                dismissedCount: a.dismissedBy.length,
                hideFromMe: a.hideFromMe === true || rawHidden.has(a.id),
                day: a.day, date: a.date, time: a.time, createdAt: scalarNum(a.createdAt, 0),
            });
        }
    }
    if (!hasIdlessRaw && api && typeof api.activeAlertsFor === 'function') {
        try {
            const pub = api.activeAlertsFor('', { includeDismissed: !!showInactive });
            if (Array.isArray(pub)) {
                for (const a of pub) {
                    if (!isPlain(a)) continue;
                    const id = scalarStr(a.id);
                    if (!id || !isSafeKey(id) || seen.has(id)) continue;
                    seen.add(id);
                    out.push({
                        id,
                        kind: scalarStr(a.kind) || 'wea',
                        severity: scalarStr(a.severity) || 'warning',
                        title: scalarStr(a.title),
                        body: scalarStr(a.body),
                        issuer: scalarStr(a.issuer),
                        area: scalarStr(a.area),
                        targets: [],
                        isTargeted: !!a.isTargeted,
                        source: normSrc(a.source),
                        pinned: !!a.pinned,
                        showOnLock: a.showOnLock !== false,
                        sound: a.sound !== false,
                        active: true,
                        expired: false,
                        dismissed: !!a.dismissed,
                        hideFromMe: a.hideFromMe === true || rawHidden.has(id),
                        day: a.day, date: a.date, time: a.time, createdAt: scalarNum(a.createdAt, 0),
                    });
                }
            }
        } catch (_e) { /* ignore */ }
    }
    out.sort((x, y) => ((y.active && !y.expired ? 1 : 0) - (x.active && !x.expired ? 1 : 0))
        || ((y.pinned ? 1 : 0) - (x.pinned ? 1 : 0))
        || (scalarNum(y.createdAt, 0) - scalarNum(x.createdAt, 0)));
    return out;
}

function freshClueDraft(defaultOwner = '') {
    return {
        id: '',
        title: '',
        snippet: '',
        note: '',
        scope: 'pov',
        ownerId: defaultOwner,
        ownerTouched: false,
        arcId: '',
        origArcId: '',
        status: 'open',
        tags: '',
        img: '',
        hideFromMe: false,
        redacted: Object.create(null),
    };
}

function draftFromClue(c, m, s) {
    const red = Object.create(null);
    const tags = Array.isArray(c.tags) ? c.tags.map(x => scalarStr(x)).filter(Boolean) : [];
    const arcId = scalarStr(c.arcId);
    return {
        id: scalarStr(c.id),
        title: maskField(m, s, c.title, red, 'title'),
        snippet: maskField(m, s, c.snippet, red, 'snippet'),
        note: maskField(m, s, c.note, red, 'note'),
        scope: c.scope === 'author' ? 'author' : 'pov',
        ownerId: scalarStr(c.ownerId),
        ownerTouched: true,
        arcId,
        origArcId: arcId,
        status: CLUE_STATUSES.includes(c.status) ? c.status : 'open',
        tags: maskField(m, s, tags.join(', '), red, 'tags'),
        img: maskField(m, s, c.img, red, 'img'),
        hideFromMe: !!c.hideFromMe,
        redacted: red,
    };
}

function readClues(api, m, filterOwner, sessionHidden) {
    let rawList = [];
    let fromRawMem = false;
    if (api && typeof api.getClues === 'function') {
        try {
            const r = api.getClues(filterOwner || '', { includeAuthor: true, includeHidden: true });
            if (Array.isArray(r)) rawList = r;
        } catch (_e) { rawList = []; }
    } else if (m && Array.isArray(m.clues)) {
        rawList = m.clues;
        fromRawMem = true;
    }
    const rawById = new Map();
    const rawHidden = new Set(sessionHidden || []);
    if (m && Array.isArray(m.clues)) {
        for (const r of m.clues) {
            if (!isPlain(r)) continue;
            const id = scalarStr(r.id);
            if (!id || !isSafeKey(id)) continue;
            rawById.set(id, r);
            if (r.hideFromMe === true) rawHidden.add(id);
        }
    }
    const sp = t => hasSpoiler(m, t);
    const safeArcLabelOf = aid => {
        if (!aid) return '';
        try { return resolveSafeArcLabel(m, aid, { hasSpoiler: sp, allowAuthor: false }) || ''; }
        catch (_e) { return ''; }
    };
    const isHiddenArc = aid => {
        if (!aid) return false;
        if (hasSpoiler(m, aid)) return true;
        if (!m || !Array.isArray(m.quests)) return false;
        return m.quests.some(q => isPlain(q) && scalarStr(q.id).trim() === aid && q.hideFromMe === true);
    };
    const out = [];
    const seen = new Set();
    for (const item of rawList) {
        if (!isPlain(item)) continue;
        const itemId = scalarStr(item.id).trim();
        if (!itemId || !isSafeKey(itemId)) continue;
        let c = item;
        if (fromRawMem) {
            try { c = normalizeEvidenceClue(item); } catch (_e) { c = null; }
            if (!c) continue;
        }
        const id = scalarStr(c.id);
        if (!id || !isSafeKey(id) || seen.has(id)) continue;
        seen.add(id);
        const raw = rawById.get(id);
        const arcId = scalarStr(c.arcId) || (raw ? scalarStr(raw.arcId) : '');
        const arcLabel = safeArcLabelOf(arcId);
        out.push({
            id,
            ownerId: scalarStr(c.ownerId),
            scope: c.scope === 'author' ? 'author' : 'pov',
            arcId,
            arcLabel,
            arcHidden: isHiddenArc(arcId),
            title: scalarStr(c.title),
            snippet: scalarStr(c.snippet),
            note: scalarStr(c.note),
            source: scalarStr(c.source) || scalarStr(c.kind) || 'manual',
            img: scalarStr(c.img),
            tags: Array.isArray(c.tags) ? c.tags.map(x => scalarStr(x)).filter(Boolean) : [],
            status: CLUE_STATUSES.includes(c.status) ? c.status : 'open',
            hideFromMe: c.hideFromMe === true || rawHidden.has(id),
            day: c.day, date: c.date, time: c.time, createdAt: scalarNum(c.createdAt, 0),
        });
    }
    // Include spoiler-filtered hideFromMe rows from m.clues as masked author-manageable entries.
    if (!filterOwner && rawById.size) {
        for (const [id, r] of rawById.entries()) {
            if (seen.has(id) || r.hideFromMe !== true) continue;
            let norm = null;
            try { norm = normalizeEvidenceClue(r); } catch (_e) { norm = null; }
            if (!norm || !isSafeKey(norm.id) || seen.has(norm.id)) continue;
            seen.add(id);
            seen.add(norm.id);
            const arcId = scalarStr(norm.arcId);
            out.push({
                id: norm.id,
                ownerId: norm.ownerId,
                scope: norm.scope,
                arcId,
                arcLabel: safeArcLabelOf(arcId),
                arcHidden: isHiddenArc(arcId),
                title: norm.title,
                snippet: norm.snippet,
                note: norm.note,
                source: norm.source,
                img: norm.img,
                tags: norm.tags.slice(),
                status: norm.status,
                hideFromMe: true,
                day: norm.day, date: norm.date, time: norm.time, createdAt: scalarNum(norm.createdAt, 0),
            });
        }
    }
    return out;
}

/* ================================================================== Main Immersion Panel */

/**
 * Mount the chat-scoped Immersion Mechanics Studio panel (Snooping, Burners, Alerts, Clues).
 * Returns `{ refresh, destroy, setTab }`.
 */
export function renderImmersionPanel(host, api, ui = {}) {
    if (!host) return { refresh() {}, destroy() {}, setTab() {} };
    const prev = _hostCleanups.get(host);
    if (typeof prev === 'function') prev();

    const sfx = cleanSuffix(ui);
    const pfx = `phx-imm${sfx}`;
    const openMap = (ui && ui.openMap) || null;
    const isHostAlive = hostAliveGuard(host, ui);
    const alive = makeAlive(api, isHostAlive);
    const initMem = readMem(api);
    const initEpoch = api && api.state ? api.state.chatEpoch : 0;

    if (!initMem) {
        host.innerHTML = '<div class="phx-imm-panel" data-immersion-panel><div class="phx-note"><small class="phx-dim">Open a chat to manage snooping sessions, burner lines, broadcast alerts, and clues.</small></div></div>';
        return { refresh() {}, destroy() {}, setTab() {} };
    }

    const wantTab = (ui && typeof ui.immSub === 'string' && TAB_SET.has(ui.immSub)) ? ui.immSub : '';
    let st = (ui && ui.immState && ui.immState.mem === initMem && ui.immState.epoch === initEpoch)
        ? ui.immState
        : null;
    if (!st) {
        st = {
            mem: initMem,
            epoch: initEpoch,
            tab: wantTab || 'snoop',
            snoop: {
                viewerId: '',
                targetId: '',
                mode: 'snoop',
                leaveTrace: false,
                allowDeleted: false,
                authorBypass: false,
                lockOwnerId: '',
                logTargetId: '',
                bypassApp: '',
                bypassNote: '',
                bypassMemo: '',
                msg: null,
            },
            bnSelId: '',
            bnDraft: freshBurnerDraft(),
            bnMsg: null,
            revealedBurners: new Set(),
            sessionHiddenBurners: new Set(),
            alDraft: freshAlertDraft(),
            alViewerId: '',
            alShowInactive: false,
            alMsg: null,
            revealedAlerts: new Set(),
            sessionHiddenAlerts: new Set(),
            clSelId: '',
            clDraft: freshClueDraft(),
            clFilter: { scope: 'all', ownerId: '', status: 'all', arcId: '', q: '' },
            clMsg: null,
            revealedClues: new Set(),
            sessionHiddenClues: new Set(),
        };
        if (ui && typeof ui === 'object') ui.immState = st;
    } else {
        if (wantTab) st.tab = wantTab;
        if (!TAB_SET.has(st.tab)) st.tab = 'snoop';
        if (!st.bnDraft) st.bnDraft = freshBurnerDraft();
        if (!st.alDraft) st.alDraft = freshAlertDraft();
        if (!st.clDraft) st.clDraft = freshClueDraft();
        if (!(st.revealedBurners instanceof Set)) st.revealedBurners = new Set();
        if (!(st.sessionHiddenBurners instanceof Set)) st.sessionHiddenBurners = new Set();
        if (!(st.revealedAlerts instanceof Set)) st.revealedAlerts = new Set();
        if (!(st.sessionHiddenAlerts instanceof Set)) st.sessionHiddenAlerts = new Set();
        if (!(st.revealedClues instanceof Set)) st.revealedClues = new Set();
        if (!(st.sessionHiddenClues instanceof Set)) st.sessionHiddenClues = new Set();
    }
    if (ui && typeof ui === 'object') ui.immSub = st.tab;

    // Uniform per-mount bidirectional tokenizers (never reset on redraw; cleared on destroy).
    const charTok = createTokenizer('__imc_');
    const appTok = createTokenizer('__ima_');
    const noteTok = createTokenizer('__imn_');
    const memoTok = createTokenizer('__imm_');
    const logTok = createTokenizer('__iml_');
    const bnTok = createTokenizer('__imb_');
    const alTok = createTokenizer('__imal_');
    const clTok = createTokenizer('__imcl_');
    const arcTok = createTokenizer('__imar_');

    let keptBnOwner = '';
    let keptBnMystery = '';
    let keptClOwner = '';
    let keptClArc = '';
    let busy = false;
    let destroyed = false;
    const canAct = () => !destroyed && alive();
    const markDirty = (k, on) => { if (ui && typeof ui.setDirty === 'function') ui.setDirty(k, !!on); };

    const untokSafe = (tokObj, raw, kept = '') => {
        const str = scalarStr(raw);
        if (!str) return '';
        if (kept && str === HIDDEN_KEEP) return kept;
        const id = tokObj.untok(str);
        if (id === null || id === '') return id;
        return isSafeKey(id) ? id : null;
    };

    const readBurnerInputs = () => {
        if (typeof host.querySelectorAll !== 'function' || !st.bnDraft) return;
        for (const el of host.querySelectorAll('[data-bn-f]')) {
            const k = el.dataset && el.dataset.bnF;
            if (!k || !BN_FIELDS.has(k)) continue;
            if (el.type === 'checkbox') st.bnDraft[k] = !!el.checked;
            else if (k === 'ownerId') {
                const v = untokSafe(charTok, el.value, keptBnOwner);
                if (v !== null) st.bnDraft.ownerId = v;
            } else if (k === 'linkedMysteryId') {
                const v = untokSafe(charTok, el.value, keptBnMystery);
                if (v !== null) st.bnDraft.linkedMysteryId = v;
            } else {
                st.bnDraft[k] = scalarStr(el.value);
            }
        }
        const chEls = [...host.querySelectorAll('[data-bn-ch]')];
        if (chEls.length) {
            st.bnDraft.channels = chEls.filter(x => x.checked && BURNER_CHANNELS.includes(x.dataset.bnCh)).map(x => x.dataset.bnCh);
        }
        const knEls = [...host.querySelectorAll('[data-bn-kn]')];
        if (knEls.length) {
            st.bnDraft.knowers = knEls.filter(x => x.checked).map(x => untokSafe(charTok, x.dataset.bnKn)).filter(Boolean);
        }
    };

    const readAlertInputs = () => {
        if (typeof host.querySelectorAll !== 'function' || !st.alDraft) return;
        for (const el of host.querySelectorAll('[data-al-f]')) {
            const k = el.dataset && el.dataset.alF;
            if (!k || !AL_FIELDS.has(k)) continue;
            if (el.type === 'checkbox') st.alDraft[k] = !!el.checked;
            else st.alDraft[k] = scalarStr(el.value);
        }
        const tgEls = [...host.querySelectorAll('[data-al-tg]')];
        if (tgEls.length) {
            st.alDraft.targets = tgEls.filter(x => x.checked).map(x => untokSafe(charTok, x.dataset.alTg)).filter(Boolean);
        }
    };

    const readClueInputs = () => {
        if (typeof host.querySelectorAll !== 'function' || !st.clDraft) return;
        for (const el of host.querySelectorAll('[data-cl-f]')) {
            const k = el.dataset && el.dataset.clF;
            if (!k || !CL_FIELDS.has(k)) continue;
            if (el.type === 'checkbox') st.clDraft[k] = !!el.checked;
            else if (k === 'ownerId') {
                const v = untokSafe(charTok, el.value, keptClOwner);
                if (v !== null) {
                    st.clDraft.ownerId = v;
                    if (!v) st.clDraft.ownerTouched = true;
                }
            } else if (k === 'arcId') {
                const v = untokSafe(arcTok, el.value, keptClArc);
                if (v !== null) st.clDraft.arcId = v;
            } else {
                st.clDraft[k] = scalarStr(el.value);
            }
        }
    };

    const readActiveInputs = () => {
        if (st.tab === 'burners') readBurnerInputs();
        else if (st.tab === 'alerts') readAlertInputs();
        else if (st.tab === 'clues') readClueInputs();
    };

    /* ------------------------------------------------------------ Pane 1: Snooping */
    const renderSnoopPane = (m, s) => {
        const sn = st.snoop;
        const dis = busy ? ' disabled' : '';
        const viewers = listVisibleCast(m, s, { phoneOnly: false });
        const targets = listVisibleCast(m, s, { phoneOnly: true });
        if (sn.viewerId && !viewers.some(x => x.id === sn.viewerId)) sn.viewerId = '';
        if (sn.targetId && !targets.some(x => x.id === sn.targetId)) sn.targetId = '';
        if (!sn.viewerId && viewers[0]) sn.viewerId = viewers[0].id;
        if (!sn.targetId) {
            const other = targets.find(x => x.id !== sn.viewerId) || targets[0];
            if (other) sn.targetId = other.id;
        }
        if (sn.lockOwnerId && !targets.some(x => x.id === sn.lockOwnerId)) sn.lockOwnerId = '';
        const lockOwner = sn.lockOwnerId || sn.targetId || (targets[0] ? targets[0].id : '');
        sn.lockOwnerId = lockOwner;

        const sess = publicSnoopState(m, api && api.state, '', { hasSpoiler: t => hasSpoiler(m, t) });
        let activeHtml = '';
        if (sess && sess.active) {
            const vLbl = safeCharLabel(m, sess.viewerId, s);
            const tLbl = safeCharLabel(m, sess.targetId, s);
            const tApps = listLockableApps(api, m, sess.targetId, s);
            const appNameMap = new Map(tApps.map(a => [a.id, a.label]));
            const stillLocked = Array.isArray(sess.stillLockedApps)
                ? sess.stillLockedApps.map(x => scalarStr(x).trim()).filter(x => x && APP_ID_RE.test(x) && isSafeKey(x))
                : [];
            const tAppState = getOwnerAppState(m, sess.targetId);
            const notePool = sess.allowDeleted
                ? [...(tAppState.notes?.items || []), ...(tAppState.notes?.deleted || [])]
                : (tAppState.notes?.items || []);
            const unlockedNotes = new Set(Array.isArray(sess.unlockedNotes) ? sess.unlockedNotes.map(x => scalarStr(x)).filter(Boolean) : []);
            const lockedNotes = notePool.filter(n => {
                if (!isPlain(n) || !n.locked || n.hideFromMe) return false;
                const nid = scalarStr(n.id);
                return !!(nid && isSafeKey(nid) && !unlockedNotes.has(nid));
            });
            const ea = (isPlain(m.extraApps) && isSafeKey(scalarStr(sess.targetId)) && hasOwn(m.extraApps, sess.targetId) && isPlain(m.extraApps[sess.targetId])) ? m.extraApps[sess.targetId] : null;
            const memoPool = (ea && isPlain(ea.voicememos) && Array.isArray(ea.voicememos.items)) ? ea.voicememos.items : [];
            const unlockedMemos = new Set(Array.isArray(sess.unlockedMemos) ? sess.unlockedMemos.map(x => scalarStr(x)).filter(Boolean) : []);
            const lockedMemos = memoPool.filter(x => {
                if (!isPlain(x) || !x.locked || x.hideFromMe) return false;
                const mid = scalarStr(x.id);
                if (!mid || !isSafeKey(mid) || unlockedMemos.has(mid)) return false;
                return !isHiddenMemoSpeaker(m, sess.targetId, x.speaker);
            });
            if (sn.bypassApp && !stillLocked.includes(sn.bypassApp)) sn.bypassApp = '';
            if (sn.bypassNote && !lockedNotes.some(n => scalarStr(n.id) === sn.bypassNote)) sn.bypassNote = '';
            if (sn.bypassMemo && !lockedMemos.some(x => scalarStr(x.id) === sn.bypassMemo)) sn.bypassMemo = '';
            const bypassDkey = `imm-snoop-bypass${sfx}`;
            const bypassOpen = isOpenInMap(openMap, bypassDkey, false);

            activeHtml = `<div class="phx-imm-active" data-sn-active="1">
              <div class="phx-row">
                <b style="flex:1">🟢 Active session: ${esc(vLbl)} → ${esc(tLbl)}’s phone</b>
                <span class="phx-badge phx-badge-act">${esc(SNOOP_MODE_LABELS[sess.mode] || sess.mode)}</span>
                <span class="phx-badge ${sess.unlockedDevice ? 'phx-badge-act' : 'phx-badge-warn'}">${sess.unlockedDevice ? 'Device unlocked' : 'Device locked'}</span>
                ${sess.unlockedHidden ? '<span class="phx-badge phx-badge-est">Hidden album open</span>' : ''}
                ${sess.bypassed ? '<span class="phx-badge phx-badge-warn">Author bypass</span>' : ''}
              </div>
              <small class="phx-dim">Locked apps remaining: ${esc(stillLocked.length)} · Seen items: ${esc(sess.seenCount || 0)}${sess.passcodeHint ? ` · Hint: ${esc(displayText(m, sess.passcodeHint, s))}` : ''}</small>
              <div class="phx-grid2">
                ${imFld(`${pfx}-sn-amode`, 'Session mode', `<select class="text_pole" data-sn-opt="mode"${dis}>${SNOOP_MODES.map(k => opt(k, sess.mode, SNOOP_MODE_LABELS[k] || k)).join('')}</select>`)}
                <div class="phx-hl-flags">
                  ${imChk(`<input type="checkbox" data-sn-opt="leaveTrace" ${sess.leaveTrace ? 'checked' : ''}${dis}>`, 'Leave trace', tip('Authoritative Studio toggle. When on, reads and session actions mark read receipts and record entries in the audit log. When off, browsing leaves no trace.'))}
                  ${imChk(`<input type="checkbox" data-sn-opt="allowDeleted" ${sess.allowDeleted ? 'checked' : ''}${dis}>`, 'Allow Recently Deleted', tip('Lets the viewer inspect Recently Deleted notes and items on the target phone.'))}
                </div>
              </div>
              <details class="phx-sec phx-wt-sec" data-dkey="${esc(bypassDkey)}"${bypassOpen ? ' open' : ''}>
                <summary><b>🔓 Author bypass locks</b> <small>Studio-only · never available from phone frame</small></summary>
                <div class="phx-wt-body">
                  <div class="phx-row phx-wt-acts">
                    <button type="button" class="menu_button phx-mini" data-sn-bypass="device"${(busy || sess.unlockedDevice) ? ' disabled' : ''}>Unlock device</button>
                    <button type="button" class="menu_button phx-mini" data-sn-bypass="hidden"${(busy || sess.unlockedHidden) ? ' disabled' : ''}>Unlock hidden album</button>
                    <button type="button" class="menu_button phx-mini" data-sn-bypass="all"${dis}>Unlock all</button>
                  </div>
                  <div class="phx-grid2">
                    <div class="phx-fld">
                      <div class="phx-fld-head"><label for="${esc(pfx)}-sn-bpapp">Locked app</label></div>
                      <div class="phx-row">
                        <select class="text_pole" id="${esc(pfx)}-sn-bpapp" data-sn-f="bypassApp"${(busy || !stillLocked.length) ? ' disabled' : ''}>
                          ${stillLocked.length ? stillLocked.map(aid => opt(appTok.tok(aid), appTok.tok(sn.bypassApp), appNameMap.get(aid) || displayText(m, aid, s) || 'App')).join('') : '<option value="">(none locked)</option>'}
                        </select>
                        <button type="button" class="menu_button phx-mini" data-sn-bypass="app"${(busy || !stillLocked.length) ? ' disabled' : ''}>Bypass</button>
                      </div>
                    </div>
                    <div class="phx-fld">
                      <div class="phx-fld-head"><label for="${esc(pfx)}-sn-bpnote">Locked note</label></div>
                      <div class="phx-row">
                        <select class="text_pole" id="${esc(pfx)}-sn-bpnote" data-sn-f="bypassNote"${(busy || !lockedNotes.length) ? ' disabled' : ''}>
                          ${lockedNotes.length ? lockedNotes.map(n => opt(noteTok.tok(n.id), noteTok.tok(sn.bypassNote), displayText(m, n.title || 'Locked note', s) || 'Locked note')).join('') : '<option value="">(none locked)</option>'}
                        </select>
                        <button type="button" class="menu_button phx-mini" data-sn-bypass="note"${(busy || !lockedNotes.length) ? ' disabled' : ''}>Bypass</button>
                      </div>
                    </div>
                    <div class="phx-fld phx-span2">
                      <div class="phx-fld-head"><label for="${esc(pfx)}-sn-bpmemo">Locked voice memo</label></div>
                      <div class="phx-row">
                        <select class="text_pole" id="${esc(pfx)}-sn-bpmemo" data-sn-f="bypassMemo"${(busy || !lockedMemos.length) ? ' disabled' : ''}>
                          ${lockedMemos.length ? lockedMemos.map(x => opt(memoTok.tok(x.id), memoTok.tok(sn.bypassMemo), displayText(m, x.title || 'Locked memo', s) || 'Locked memo')).join('') : '<option value="">(none locked)</option>'}
                        </select>
                        <button type="button" class="menu_button phx-mini" data-sn-bypass="memo"${(busy || !lockedMemos.length) ? ' disabled' : ''}>Bypass</button>
                      </div>
                    </div>
                  </div>
                </div>
              </details>
              <div class="phx-row phx-wt-acts">
                <button type="button" class="menu_button phx-mini" data-sn-act="open"${dis}>📱 Open phone</button>
                <button type="button" class="menu_button phx-mini phx-red" data-sn-act="end"${dis}>⏹ End session</button>
              </div>
            </div>`;
        }

        // Per-character lockedApps + passcodeHint
        const dev = lockOwner ? readDeviceState(api, m, lockOwner) : { lockedApps: [], passcodeHint: '', hasPasscode: false };
        const lockedSet = new Set(dev.lockedApps);
        const lockApps = lockOwner ? listLockableApps(api, m, lockOwner, s).filter(a => !hasSpoiler(m, a.id)) : [];
        const visibleLockedCount = lockApps.filter(a => lockedSet.has(a.id)).length;
        const hintRed = !!(dev.passcodeHint && displayText(m, dev.passcodeHint, s) !== dev.passcodeHint);
        const hintClear = hintRed ? redClearBtn('data-sn-clr', 'passcodeHint', 'passcode hint', busy) : '';
        const locksDkey = `imm-snoop-locks${sfx}`;
        const locksOpen = isOpenInMap(openMap, locksDkey, false);

        // Audit log
        if (sn.logTargetId && !targets.some(x => x.id === sn.logTargetId)) sn.logTargetId = '';
        let logRows = [];
        if (api && typeof api.getSnoopLog === 'function') {
            try {
                const r = api.getSnoopLog(sn.logTargetId || '', { asAuthor: true });
                if (Array.isArray(r)) logRows = r;
            } catch (_e) { logRows = []; }
        }
        const validLogs = logRows.filter(row => {
            if (!isPlain(row)) return false;
            const rid = scalarStr(row.id);
            return !!(rid && isSafeKey(rid));
        });
        const shownLogs = validLogs.slice(-SNOOP_LOG_CAP).reverse();
        const olderCaught = validLogs.length > SNOOP_LOG_CAP
            ? validLogs.slice(0, validLogs.length - SNOOP_LOG_CAP).filter(r => r.caught === true).length
            : 0;
        const logCapNote = validLogs.length > SNOOP_LOG_CAP
            ? `<small class="phx-dim" data-sn-log-cap>Showing latest ${SNOOP_LOG_CAP} of ${validLogs.length} entries${olderCaught ? ` (${olderCaught} older caught ${olderCaught === 1 ? 'entry' : 'entries'} not shown)` : ''}.</small>`
            : '';
        const logDkey = `imm-snoop-log${sfx}`;
        const logOpen = isOpenInMap(openMap, logDkey, true);
        const logHtml = shownLogs.length
            ? shownLogs.map(row => {
                const rid = scalarStr(row.id);
                const tok = logTok.tok(rid);
                const vid = scalarStr(row.viewerId);
                const vLbl = vid ? safeCharLabel(m, vid, s) : (displayText(m, scalarStr(row.actorLabel) || 'Unknown access', s) || 'Unknown access');
                const tLbl = safeCharLabel(m, row.targetId, s);
                const rawKind = scalarStr(row.kind);
                const kindKey = SNOOP_KIND_SET.has(rawKind) ? rawKind : 'view';
                const kindLbl = SNOOP_KIND_LABELS[kindKey] || 'View';
                const rawRisk = scalarStr(row.caughtRisk, 'none');
                const risk = SNOOP_RISK_SET.has(rawRisk) ? rawRisk : 'none';
                const rawDetail = scalarStr(row.detail) || kindLbl;
                const detail = (vid && mentionsHiddenChar(m, vid, rawDetail))
                    ? REDACTED_TEXT
                    : displayText(m, rawDetail, s);
                const when = displayText(m, fmtWhen(row), s);
                return `<div class="phx-wx-row" data-sn-log-row="${esc(tok)}">
                  <div class="phx-wx-row-main">
                    <div class="phx-wx-row-top">
                      <b>${esc(vLbl)} → ${esc(tLbl)}</b>
                      <span class="phx-badge phx-badge-est" data-sn-log-kind="${esc(kindKey)}">${esc(kindLbl)}</span>
                      ${risk !== 'none' ? `<span class="phx-badge ${risk === 'high' ? 'phx-badge-warn' : 'phx-badge-est'}">risk: ${esc(risk)}</span>` : ''}
                      ${row.caught ? '<span class="phx-badge phx-badge-warn">Caught</span>' : '<span class="phx-badge phx-badge-est">Uncaught</span>'}
                      ${when ? `<small class="phx-dim">${esc(when)}</small>` : ''}
                    </div>
                    <small class="phx-wx-sub phx-dim">${esc(detail)}</small>
                  </div>
                  <div class="phx-wx-row-acts">
                    <button type="button" class="menu_button phx-mini" data-sn-caught="${esc(tok)}" data-sn-caught-next="${row.caught ? '0' : '1'}"${dis}>${row.caught ? 'Mark uncaught' : 'Mark caught'}</button>
                  </div>
                </div>`;
            }).join('')
            : '<small class="phx-dim">No snoop audit entries yet. Enable Leave trace to record reads and session events.</small>';

        const canStart = viewers.length > 0 && targets.length > 0 && sn.viewerId && sn.targetId && sn.viewerId !== sn.targetId;
        return `<div class="phx-imm-pane" data-imm-pane="snoop">
          <small class="phx-dim">View one character’s phone as another with zero AI calls. Sending, posting, and mutating apps stay blocked while snooping; discoveries only enter canon when explicitly confirmed.</small>
          ${msgHtml('data-sn-msg', sn.msg)}
          ${activeHtml}
          <div class="phx-wt-form" data-sn-launcher>
            <b>▶ Launch snooping / borrowed-phone session</b>
            <div class="phx-grid2">
              ${imFld(`${pfx}-sn-viewer`, 'Viewer (who is looking)', `<select class="text_pole" data-sn-f="viewerId"${dis}>${viewers.length ? viewers.map(c => opt(charTok.tok(c.id), charTok.tok(sn.viewerId), c.label)).join('') : '<option value="">(no characters)</option>'}</select>`)}
              ${imFld(`${pfx}-sn-target`, 'Target phone', `<select class="text_pole" data-sn-f="targetId"${dis}>${targets.length ? targets.map(c => opt(charTok.tok(c.id), charTok.tok(sn.targetId), c.label)).join('') : '<option value="">(no phones)</option>'}</select>`)}
              ${imFld(`${pfx}-sn-mode`, 'Mode', `<select class="text_pole" data-sn-f="mode"${dis}>${SNOOP_MODES.map(k => opt(k, sn.mode, SNOOP_MODE_LABELS[k] || k)).join('')}</select>`, tip('Snoop enforces the target passcode even if the screen is not flagged locked. Borrowed opens an unlocked phone while keeping locked apps, notes, and hidden albums gated.'))}
            </div>
            <div class="phx-hl-flags">
              ${imChk(`<input type="checkbox" data-sn-f="leaveTrace" ${sn.leaveTrace ? 'checked' : ''}${dis}>`, 'Leave trace', tip('Records session events and read receipts in the audit log. Leave off for covert browsing.'))}
              ${imChk(`<input type="checkbox" data-sn-f="allowDeleted" ${sn.allowDeleted ? 'checked' : ''}${dis}>`, 'Allow Recently Deleted', tip('Exposes Recently Deleted notes and items during the session.'))}
              ${imChk(`<input type="checkbox" data-sn-f="authorBypass" ${sn.authorBypass ? 'checked' : ''}${dis}>`, 'Author bypass', tip('Starts the session with device lock, locked apps, locked notes, locked voice memos, and hidden album unlocked (Studio-only).'))}
            </div>
            <div class="phx-row phx-wt-acts">
              <button type="button" class="menu_button" data-sn-act="start"${(!canStart || busy) ? ' disabled' : ''}>▶ Start session</button>
              <button type="button" class="menu_button phx-mini" data-sn-act="start-open"${(!canStart || busy) ? ' disabled' : ''}>📱 Start &amp; open phone</button>
              ${!canStart ? '<small class="phx-dim">Pick two different visible characters.</small>' : ''}
            </div>
          </div>
          <details class="phx-sec phx-wt-sec" data-dkey="${esc(locksDkey)}"${locksOpen ? ' open' : ''}>
            <summary><b>🔒 Per-character app locks &amp; passcode hint</b> <small>${lockOwner ? `${visibleLockedCount} locked` : 'no phone'}</small></summary>
            <div class="phx-wt-body">
              <div class="phx-grid2">
                ${imFld(`${pfx}-sn-lowner`, 'Character', `<select class="text_pole" data-sn-f="lockOwnerId"${dis}>${targets.length ? targets.map(c => opt(charTok.tok(c.id), charTok.tok(lockOwner), c.label)).join('') : '<option value="">(no phones)</option>'}</select>`)}
                ${imFld(`${pfx}-sn-hint`, 'Passcode hint', `<input class="text_pole" type="text" name="passcodeHint" maxlength="80" autocomplete="off" data-sn-f="passcodeHint" data-no-assist="1"${hintRed ? ' data-sn-redacted="1"' : ''} value="${esc(hintRed ? '' : dev.passcodeHint)}" placeholder="${esc(hintRed ? REDACTED_TEXT : 'Optional hint shown on lock screen')}"${(!lockOwner || busy) ? ' disabled' : ''}>`, `${tip('Shown when unlocking this phone. Set the passcode itself in the character’s Phone & Look tab.')}${hintClear ? ' ' + hintClear : ''}`)}
              </div>
              ${lockOwner ? `<small class="phx-dim">Passcode: ${dev.hasPasscode ? 'set' : 'none (device unlocks without a code; locked apps still require author bypass)'} · Tick apps that require unlocking during snooping:</small>
              <div class="phx-chips">${lockApps.map(a => {
                  const at = appTok.tok(a.id);
                  const cid = `${pfx}-sn-la-${cleanIdPart(at)}`;
                  return `<label class="checkbox_label" for="${esc(cid)}"><input type="checkbox" id="${esc(cid)}" data-sn-lock="${esc(at)}" ${lockedSet.has(a.id) ? 'checked' : ''}${dis}> ${esc((a.icon ? a.icon + ' ' : '') + a.label)}</label>`;
              }).join('') || '<small class="phx-dim">No apps found.</small>'}</div>` : ''}
            </div>
          </details>
          <details class="phx-sec phx-wt-sec" data-dkey="${esc(logDkey)}"${logOpen ? ' open' : ''}>
            <summary><b>📋 Snoop audit log</b> <small>(${validLogs.length})</small></summary>
            <div class="phx-wt-body">
              <div class="phx-row">
                ${imFld(`${pfx}-sn-logf`, 'Filter by target phone', `<select class="text_pole" data-sn-f="logTargetId">${opt('', sn.logTargetId, 'All phones')}${targets.map(c => opt(charTok.tok(c.id), charTok.tok(sn.logTargetId), c.label)).join('')}</select>`)}
                <small class="phx-dim" style="flex:1">On a character’s own phone, the viewer stays anonymous until marked <b>Caught</b>.</small>
              </div>
              ${logCapNote}
              <div class="phx-wx-list" data-sn-log-list>${logHtml}</div>
            </div>
          </details>
        </div>`;
    };

    /* ------------------------------------------------------------ Pane 2: Burners */
    const renderBurnersPane = (m, s) => {
        const dis = busy ? ' disabled' : '';
        const owners = listVisibleCast(m, s, { phoneOnly: false, includeEntities: true });
        const mysteries = listVisibleMysteries(m, s);
        const list = readBurners(api, m, st.sessionHiddenBurners);
        const sel = st.bnSelId ? (list.find(b => b.id === st.bnSelId) || null) : null;
        if (st.bnSelId && !sel) {
            st.bnSelId = '';
            st.bnDraft = freshBurnerDraft(owners[0] ? owners[0].id : '');
        }
        if (!st.bnDraft) st.bnDraft = freshBurnerDraft(owners[0] ? owners[0].id : '');
        if (!st.bnSelId && !st.bnDraft.ownerId && owners[0]) st.bnDraft.ownerId = owners[0].id;
        const selLocked = !!(sel && sel.hideFromMe && !st.revealedBurners.has(sel.id));
        const atCap = list.length >= MAX_BURNERS;
        const isSnooping = !!(api && api.state && api.state.pop && api.state.pop.snooping === true);

        const listHtml = list.length ? list.map(b => {
            const tok = bnTok.tok(b.id);
            const isSel = !!(sel && sel.id === b.id);
            const locked = b.hideFromMe && !st.revealedBurners.has(b.id);
            if (locked) {
                return `<div class="phx-hl-item is-locked${isSel ? ' is-on' : ''}${b.active ? '' : ' is-off'}" data-bn-row="${esc(tok)}" data-bn-locked="1">
                  <div class="phx-hl-item-main">
                    <button type="button" class="phx-hl-pick" data-bn-sel="${esc(tok)}" aria-pressed="${isSel ? 'true' : 'false'}"${dis}>
                      <b>🔒 Hidden burner</b>
                      <small class="phx-dim">Spoiler-safe — owner, handle &amp; number masked</small>
                    </button>
                    <div class="phx-hl-badges"><span class="phx-badge phx-badge-warn">Hidden</span>${!b.active ? ' <span class="phx-badge phx-badge-est">Off</span>' : ''}</div>
                  </div>
                  <div class="phx-hl-item-acts">
                    <button type="button" class="menu_button phx-mini" data-bn-toggle="${esc(tok)}"${dis}>${b.active ? 'Disable' : 'Enable'}</button>
                    <button type="button" class="menu_button phx-mini" data-bn-reveal="${esc(tok)}"${dis}>👁 Reveal</button>
                    <button type="button" class="menu_button phx-mini phx-red" data-bn-del="${esc(tok)}" title="Delete hidden burner" aria-label="Delete hidden burner"${dis}>🗑</button>
                  </div>
                </div>`;
            }
            const lbl = displayText(m, b.label || b.handle, s) || 'Burner';
            const hdl = displayText(m, b.handle, s);
            const num = b.number ? displayText(m, b.number, s) : '';
            const owLbl = safeCharLabel(m, b.ownerId, s);
            const isActiveLine = !!(api && api.state && b.ownerId && getSelectedBurnerId(api.state, b.ownerId, m) === b.id);
            const hasHiddenMys = isHiddenBurnerMysteryEntry(m, b.linkedMysteryId);
            const canUseLine = isActiveLine
                ? !isSnooping
                : (b.active && !b.hideFromMe && !isSnooping && b.channels.length > 0 && !hasHiddenMys);
            const badges = [
                b.hideFromMe ? '<span class="phx-badge phx-badge-warn">Hidden</span>' : '',
                isActiveLine ? '<span class="phx-badge phx-badge-act">Selected</span>' : '',
                !b.active ? '<span class="phx-badge phx-badge-est">Off</span>' : '',
                !b.channels.length ? '<span class="phx-badge phx-badge-warn">No channels</span>' : '',
                b.linkedMysteryId ? '<span class="phx-badge phx-badge-app">Mystery link</span>' : '',
            ].filter(Boolean).join(' ');
            return `<div class="phx-hl-item${isSel ? ' is-on' : ''}${b.active ? '' : ' is-off'}" data-bn-row="${esc(tok)}">
              <div class="phx-hl-item-main">
                <button type="button" class="phx-hl-pick" data-bn-sel="${esc(tok)}" aria-pressed="${isSel ? 'true' : 'false'}"${dis}>
                  <b>${esc(lbl)}</b>
                  <small class="phx-dim">${esc(hdl)}${num ? ` · ${esc(num)}` : ''} · owner: ${esc(owLbl)}</small>
                </button>
                ${badges ? `<div class="phx-hl-badges">${badges}</div>` : ''}
              </div>
              <div class="phx-hl-item-acts">
                <button type="button" class="menu_button phx-mini" data-bn-use="${esc(tok)}"${(busy || !canUseLine) ? ' disabled' : ''}>${isActiveLine ? 'Clear line' : 'Use line'}</button>
                <button type="button" class="menu_button phx-mini" data-bn-toggle="${esc(tok)}"${dis}>${b.active ? 'Disable' : 'Enable'}</button>
                ${b.hideFromMe ? `<button type="button" class="menu_button phx-mini" data-bn-reveal="${esc(tok)}"${dis}>🙈 Hide</button>` : ''}
                <button type="button" class="menu_button phx-mini phx-red" data-bn-del="${esc(tok)}" title="Delete ${esc(lbl)}" aria-label="Delete ${esc(lbl)}"${dis}>🗑</button>
              </div>
            </div>`;
        }).join('') : '<small class="phx-dim">No burner lines or alt-accounts yet. Create one on the right.</small>';

        let editorHtml = '';
        if (selLocked) {
            const tok = bnTok.tok(sel.id);
            editorHtml = `<div class="phx-hl-locked" data-bn-locked-editor="1">
              <b>🔒 Hidden burner line</b>
              <small class="phx-dim">This burner has “Hide from me” enabled. Its owner, handle, number, email, and mystery link stay masked until you reveal it.</small>
              <div class="phx-row"><button type="button" class="menu_button phx-mini" data-bn-reveal="${esc(tok)}"${dis}>👁 Reveal to view or edit</button></div>
            </div>`;
        } else {
            const d = st.bnDraft;
            keptBnOwner = '';
            const ownerOpts = [];
            let curOwTok = '';
            for (const o of owners) {
                const tk = charTok.tok(o.id);
                if (o.id === d.ownerId) curOwTok = tk;
                ownerOpts.push([tk, o.label]);
            }
            if (d.ownerId && !curOwTok) {
                keptBnOwner = d.ownerId;
                curOwTok = HIDDEN_KEEP;
                ownerOpts.unshift([HIDDEN_KEEP, '(hidden/other owner — kept)']);
            }
            keptBnMystery = '';
            const mysOpts = [['', '(none)']];
            let curMyTok = '';
            for (const my of mysteries) {
                if (my.id === d.ownerId) continue;
                const tk = charTok.tok(my.id);
                if (my.id === d.linkedMysteryId) curMyTok = tk;
                mysOpts.push([tk, my.label]);
            }
            if (d.linkedMysteryId && !curMyTok) {
                keptBnMystery = d.linkedMysteryId;
                curMyTok = HIDDEN_KEEP;
                mysOpts.splice(1, 0, [HIDDEN_KEEP, '(linked hidden mystery — kept)']);
            }
            const redInp = (key, max, ph, extra = '') => {
                const red = isFieldRedacted(d, key);
                return {
                    ctrl: `<input class="text_pole" type="text" maxlength="${max}" autocomplete="off" data-bn-f="${key}" data-no-assist="1"${red ? ' data-bn-redacted="1"' : ''}${extra ? ' ' + extra : ''} value="${esc(d[key])}" placeholder="${esc(red ? REDACTED_TEXT : ph)}"${dis}>`,
                    clr: red ? redClearBtn('data-bn-clr', key, key, busy) : '',
                };
            };
            const fLbl = redInp('label', 60, 'e.g. Harbor SIM');
            const fHdl = redInp('handle', 48, 'e.g. nightwire');
            const fNum = redInp('number', 40, 'e.g. 555-0148');
            const fEm = redInp('email', 120, 'e.g. wire@relay.example');
            const fSec = redInp('secretName', 60, 'Matches owner secret name (optional)');
            const chSet = new Set(d.channels || []);
            const knSet = new Set(d.knowers || []);
            const advDkey = `imm-bn-adv${sfx}`;
            const advOpen = isOpenInMap(openMap, advDkey, false);
            const hiddenKnN = Array.isArray(d.hiddenKnowers) ? d.hiddenKnowers.length : 0;

            editorHtml = `<div class="phx-hl-editor" data-bn-editor${d.hideFromMe ? ' data-bn-hidden="1"' : ''}>
              <div class="phx-row phx-hl-ed-head">
                <b style="flex:1">${sel ? 'Edit burner line' : 'New burner / alt-account'}</b>
                <small class="phx-dim">${list.length}/${MAX_BURNERS}</small>
              </div>
              <div class="phx-grid2">
                ${imFld(`${pfx}-bn-owner`, 'Owner', `<select class="text_pole" data-bn-f="ownerId" data-no-assist="1"${dis}>${ownerOpts.length ? ownerOpts.map(([v, l]) => opt(v, curOwTok, l)).join('') : '<option value="">(no characters)</option>'}</select>`, tip('Never written into outgoing burner posts, Story Queue actor fields, or phone activity logs.'))}
                ${imFld(`${pfx}-bn-label`, 'Label <small>(owner-facing)</small>', fLbl.ctrl, fLbl.clr)}
                ${imFld(`${pfx}-bn-handle`, 'Handle / alias', fHdl.ctrl, fHdl.clr)}
                ${imFld(`${pfx}-bn-number`, 'Phone number <small>(optional)</small>', fNum.ctrl, fNum.clr)}
                ${imFld(`${pfx}-bn-email`, 'Email <small>(optional)</small>', fEm.ctrl, fEm.clr, { cls: 'phx-span2' })}
              </div>
              <div class="phx-fld">
                <div class="phx-fld-head"><span>Allowed channels</span></div>
                <div class="phx-chips">${BURNER_CHANNELS.map(ch => `<label class="checkbox_label"><input type="checkbox" data-bn-ch="${esc(ch)}" ${chSet.has(ch) ? 'checked' : ''}${dis}> ${esc(CHANNEL_LABELS[ch] || ch)}</label>`).join('')}</div>
              </div>
              ${imChk(`<input type="checkbox" data-bn-f="hideFromMe" ${d.hideFromMe ? 'checked' : ''}${dis}>`, 'Hide from me (spoiler-safe mask)', tip('Masks this burner in Studio until revealed and clears it from active line selection.'))}
              <details class="phx-sec phx-wt-sec" data-dkey="${esc(advDkey)}"${advOpen ? ' open' : ''}>
                <summary><b>🕶 Mystery link, secret name &amp; knowers</b> <small>optional</small></summary>
                <div class="phx-wt-body">
                  <div class="phx-grid2">
                    ${imFld(`${pfx}-bn-mys`, 'Linked mystery profile', `<select class="text_pole" data-bn-f="linkedMysteryId" data-no-assist="1"${dis}>${mysOpts.map(([v, l]) => opt(v, curMyTok, l)).join('')}</select>`)}
                    ${imFld(`${pfx}-bn-sec`, 'Secret name link', fSec.ctrl, `${tip('Must match one of the owner’s defined secret names (leave blank if the owner defines none).')}${fSec.clr ? ' ' + fSec.clr : ''}`)}
                  </div>
                  <div class="phx-fld">
                    <div class="phx-fld-head"><span>Who knows the real owner</span></div>
                    <div class="phx-chips">${owners.filter(o => o.id !== d.ownerId).map(o => `<label class="checkbox_label"><input type="checkbox" data-bn-kn="${esc(charTok.tok(o.id))}" ${knSet.has(o.id) ? 'checked' : ''}${dis}> ${esc(o.label)}</label>`).join('') || '<small class="phx-dim">No other visible characters.</small>'}</div>
                    ${hiddenKnN ? `<small class="phx-dim">${hiddenKnN} hidden knower${hiddenKnN === 1 ? '' : 's'} preserved on save.</small>` : ''}
                  </div>
                </div>
              </details>
              <div class="phx-row phx-wt-acts">
                <button type="button" class="menu_button" data-bn-act="save"${(busy || (!sel && atCap)) ? ' disabled' : ''}>💾 ${sel ? 'Save burner' : 'Create burner'}</button>
                ${sel ? `<button type="button" class="menu_button phx-mini" data-bn-act="new"${dis}>Cancel</button>` : ''}
              </div>
            </div>`;
        }

        return `<div class="phx-imm-pane" data-imm-pane="burners">
          <div class="phx-row">
            <small class="phx-dim" style="flex:1">Secondary SIMs, aliases, and alt-accounts. Outgoing burner sends omit the real owner’s ID from saved records and Story Queue items. Phone-side creation is capped at ${MAX_BURNERS_PER_OWNER} per owner (${MAX_BURNERS} total).</small>
            <button type="button" class="menu_button phx-mini" data-bn-act="new"${(busy || atCap) ? ' disabled' : ''}>＋ New burner</button>
          </div>
          ${msgHtml('data-bn-msg', st.bnMsg)}
          <div class="phx-hl-layout">
            <div class="phx-hl-list" data-bn-list>${listHtml}</div>
            <div class="phx-hl-main">${editorHtml}</div>
          </div>
        </div>`;
    };

    /* ------------------------------------------------------------ Pane 3: Alerts */
    const renderAlertsPane = (m, s) => {
        const dis = busy ? ' disabled' : '';
        const d = st.alDraft || freshAlertDraft();
        const phones = listVisibleCast(m, s, { phoneOnly: true });
        if (st.alViewerId && !phones.some(p => p.id === st.alViewerId)) st.alViewerId = '';
        const rows = readAlerts(api, m, st.alViewerId, st.alShowInactive, st.sessionHiddenAlerts, st.revealedAlerts);
        const autoWx = !!(s && s.weather && s.weather.autoWeatherAlerts === true);
        const tgSet = new Set(d.targets || []);
        const tgDkey = `imm-al-targets${sfx}`;
        const tgOpen = isOpenInMap(openMap, tgDkey, false);
        const viewerLbl = st.alViewerId ? safeCharLabel(m, st.alViewerId, s) : '';

        const rowsHtml = rows.length ? rows.map(a => {
            const tok = alTok.tok(a.id);
            const locked = a.hideFromMe && !st.revealedAlerts.has(a.id);
            if (locked) {
                return `<div class="phx-wx-row is-locked" data-al-row="${esc(tok)}" data-al-locked="1">
                  <div class="phx-wx-row-main">
                    <div class="phx-wx-row-top"><b>🔒 Hidden broadcast alert</b><span class="phx-badge phx-badge-warn">Hidden</span>${!a.active ? '<span class="phx-badge phx-badge-est">Cleared</span>' : ''}</div>
                    <small class="phx-dim">Spoiler-safe — title, body &amp; targets masked</small>
                  </div>
                  <div class="phx-wx-row-acts">
                    <button type="button" class="menu_button phx-mini" data-al-reveal="${esc(tok)}"${dis}>👁 Reveal</button>
                    ${a.active ? `<button type="button" class="menu_button phx-mini" data-al-clear="${esc(tok)}"${dis}>Clear</button>` : ''}
                    <button type="button" class="menu_button phx-mini phx-red" data-al-del="${esc(tok)}" title="Remove hidden alert" aria-label="Remove hidden alert"${dis}>🗑</button>
                  </div>
                </div>`;
            }
            const title = displayText(m, a.title || 'Alert', s);
            const body = a.body ? displayText(m, a.body, s) : '';
            const issuer = a.issuer ? displayText(m, a.issuer, s) : '';
            const area = a.area ? displayText(m, a.area, s) : '';
            const when = displayText(m, fmtWhen(a), s);
            const tgText = (a.targets && a.targets.length)
                ? a.targets.map(id => safeCharLabel(m, id, s)).join(', ')
                : (a.isTargeted ? 'Targeted' : 'All phones');
            const sevWarn = a.severity === 'warning' || a.severity === 'extreme';
            const sevLbl = hasOwn(ALERT_SEV_LABELS, a.severity) ? ALERT_SEV_LABELS[a.severity] : ALERT_SEV_LABELS.warning;
            const kindLbl = hasOwn(ALERT_KIND_LABELS, a.kind) ? ALERT_KIND_LABELS[a.kind] : ALERT_KIND_LABELS.wea;
            const srcLbl = ALERT_SRC_SET.has(a.source) ? a.source : 'author';
            return `<div class="phx-wx-row${a.pinned ? ' is-pinned' : ''}" data-al-row="${esc(tok)}">
              <div class="phx-wx-row-main">
                <div class="phx-wx-row-top">
                  <b>${esc(title)}</b>
                  <span class="phx-badge ${sevWarn ? 'phx-badge-warn' : 'phx-badge-est'}">${esc(sevLbl)}</span>
                  <span class="phx-badge phx-badge-est">${esc(kindLbl)}</span>
                  <span class="phx-badge phx-badge-est">${esc(srcLbl)}</span>
                  ${a.pinned ? '<span class="phx-badge phx-badge-pin">Pinned</span>' : ''}
                  ${a.showOnLock ? '<span class="phx-badge phx-badge-est">Lock screen</span>' : ''}
                  ${a.hideFromMe ? '<span class="phx-badge phx-badge-warn">Hidden</span>' : ''}
                  ${!a.active ? '<span class="phx-badge phx-badge-est">Cleared</span>' : ''}
                  ${a.expired ? '<span class="phx-badge phx-badge-est">Expired</span>' : ''}
                  ${a.dismissed ? '<span class="phx-badge phx-badge-est">Dismissed</span>' : ''}
                </div>
                ${body ? `<small class="phx-wx-sub">${esc(body)}</small>` : ''}
                <small class="phx-dim">${esc([issuer, area ? `area: ${area}` : '', `to: ${tgText}`, when].filter(Boolean).join(' · '))}</small>
              </div>
              <div class="phx-wx-row-acts">
                ${(st.alViewerId && a.active && !a.dismissed && !a.hideFromMe) ? `<button type="button" class="menu_button phx-mini" data-al-dismiss="${esc(tok)}" title="Dismiss for ${esc(viewerLbl)}"${dis}>Dismiss</button>` : ''}
                ${a.hideFromMe ? `<button type="button" class="menu_button phx-mini" data-al-reveal="${esc(tok)}"${dis}>🙈 Hide</button>` : ''}
                ${a.active ? `<button type="button" class="menu_button phx-mini" data-al-clear="${esc(tok)}"${dis}>Clear</button>` : ''}
                <button type="button" class="menu_button phx-mini phx-red" data-al-del="${esc(tok)}" title="Remove ${esc(title)}" aria-label="Remove ${esc(title)}"${dis}>🗑</button>
              </div>
            </div>`;
        }).join('') : '<small class="phx-dim">No matching broadcast alerts.</small>';

        return `<div class="phx-imm-pane" data-imm-pane="alerts">
          <div class="phx-row phx-imm-strip">
            ${imChk(`<input type="checkbox" data-s="weather.autoWeatherAlerts" ${autoWx ? 'checked' : ''}>`, 'Auto-create alerts from severe weather advisories', `${tip('Off by default. When on, warning and extreme Weather advisories automatically sync into broadcast alerts (idempotent).', { cost: '0 tokens' })} ${resetBtn('weather.autoWeatherAlerts')}`)}
            <button type="button" class="menu_button phx-mini" data-al-act="sync-wx"${dis}>🌤 Sync weather advisories</button>
          </div>
          ${msgHtml('data-al-msg', st.alMsg)}
          <div class="phx-wt-form" data-al-form${d.hideFromMe ? ' data-al-hidden="1"' : ''}>
            <div class="phx-row"><b style="flex:1">🚨 Send broadcast alert</b><small class="phx-dim">0 tokens · cap ${MAX_ALERTS}</small></div>
            <div class="phx-grid2">
              ${imFld(`${pfx}-al-kind`, 'Kind', `<select class="text_pole" data-al-f="kind"${dis}>${ALERT_KINDS.map(k => opt(k, d.kind, ALERT_KIND_LABELS[k] || k)).join('')}</select>`)}
              ${imFld(`${pfx}-al-sev`, 'Severity', `<select class="text_pole" data-al-f="severity"${dis}>${ALERT_SEVERITIES.map(k => opt(k, d.severity, ALERT_SEV_LABELS[k] || k)).join('')}</select>`)}
              ${imFld(`${pfx}-al-title`, 'Title', `<input class="text_pole" type="text" maxlength="120" data-al-f="title" value="${esc(d.title)}" placeholder="e.g. Citywide Curfew in Effect"${dis}>`, '', { cls: 'phx-span2' })}
              ${imFld(`${pfx}-al-body`, 'Message body', `<textarea class="text_pole" rows="2" maxlength="600" data-al-f="body" placeholder="Stay indoors until 06:00."${dis}>${esc(d.body)}</textarea>`, '', { cls: 'phx-span2' })}
              ${imFld(`${pfx}-al-issuer`, 'Issuer <small>(optional)</small>', `<input class="text_pole" type="text" maxlength="80" data-al-f="issuer" value="${esc(d.issuer)}" placeholder="Emergency Alert"${dis}>`)}
              ${imFld(`${pfx}-al-area`, 'Area <small>(blank = all)</small>', `<input class="text_pole" type="text" maxlength="80" data-al-f="area" value="${esc(d.area)}" placeholder="e.g. Harbor District"${dis}>`)}
              ${imFld(`${pfx}-al-exp`, 'Expires after (story min)', `<input class="text_pole" type="number" min="1" max="525600" data-al-f="expiresMin" value="${esc(d.expiresMin)}" placeholder="Blank = until cleared"${dis}>`, tip('Uses the story clock when available. Leave blank to keep active until cleared.'))}
            </div>
            <div class="phx-hl-flags">
              ${imChk(`<input type="checkbox" data-al-f="showOnLock" ${d.showOnLock ? 'checked' : ''}${dis}>`, 'Show on lock screen', tip('On passcode-locked phones, only untargeted public non-spoiler alerts appear.'))}
              ${imChk(`<input type="checkbox" data-al-f="pinned" ${d.pinned ? 'checked' : ''}${dis}>`, 'Pinned')}
              ${imChk(`<input type="checkbox" data-al-f="sound" ${d.sound ? 'checked' : ''}${dis}>`, 'Alert tone')}
              ${imChk(`<input type="checkbox" data-al-f="hideFromMe" ${d.hideFromMe ? 'checked' : ''}${dis}>`, 'Hide from me', tip('Masks this alert in Studio and hides it from phone previews.'))}
            </div>
            <details class="phx-sec phx-wt-sec" data-dkey="${esc(tgDkey)}"${tgOpen ? ' open' : ''}>
              <summary><b>🎯 Targets</b> <small>${tgSet.size ? `${tgSet.size} selected` : 'all phones (broadcast)'}</small></summary>
              <div class="phx-wt-body">
                <small class="phx-dim">Leave unticked to broadcast to every phone. Targeted alerts never appear on passcode-locked screens.</small>
                <div class="phx-chips">${phones.map(p => `<label class="checkbox_label"><input type="checkbox" data-al-tg="${esc(charTok.tok(p.id))}" ${tgSet.has(p.id) ? 'checked' : ''}${dis}> ${esc(p.label)}</label>`).join('') || '<small class="phx-dim">No phones yet.</small>'}</div>
              </div>
            </details>
            <div class="phx-row phx-wt-acts">
              <button type="button" class="menu_button" data-al-act="create"${dis}>🚨 Send alert</button>
            </div>
          </div>
          <div class="phx-wt-subsec">
            <div class="phx-row">
              <b style="flex:1">${st.alShowInactive ? 'Alerts' : 'Active alerts'} (${rows.length})</b>
              ${imFld(`${pfx}-al-viewer`, 'View as', `<select class="text_pole" data-al-filter="viewer">${opt('', st.alViewerId, 'All (author view)')}${phones.map(p => opt(charTok.tok(p.id), charTok.tok(st.alViewerId), p.label)).join('')}</select>`)}
              ${imChk(`<input type="checkbox" data-al-filter="inactive" ${st.alShowInactive ? 'checked' : ''}>`, st.alViewerId ? 'Include dismissed' : 'Include cleared / expired')}
            </div>
            ${!st.alViewerId ? '<small class="phx-dim">Pick a character in “View as” to preview their visible alerts or dismiss one for that phone.</small>' : ''}
            <div class="phx-wx-list" data-al-list>${rowsHtml}</div>
          </div>
        </div>`;
    };

    /* ------------------------------------------------------------ Pane 4: Clues */
    const renderCluesPane = (m, s) => {
        const dis = busy ? ' disabled' : '';
        const owners = listVisibleCast(m, s, { phoneOnly: false });
        const arcs = listVisibleArcs(m, s);
        const fl = st.clFilter;
        if (fl.ownerId && !owners.some(o => o.id === fl.ownerId)) fl.ownerId = '';
        if (fl.arcId && !arcs.some(a => a.id === fl.arcId)) fl.arcId = '';

        const allRows = readClues(api, m, fl.ownerId, st.sessionHiddenClues);
        const qLow = scalarStr(fl.q).trim().toLowerCase();
        const hasFilter = !!(qLow || fl.scope !== 'all' || fl.status !== 'all' || fl.arcId || fl.ownerId);
        const rows = allRows.filter(c => {
            if (hasFilter && c.hideFromMe && !st.revealedClues.has(c.id)) return false;
            if (fl.scope !== 'all' && c.scope !== fl.scope) return false;
            if (fl.ownerId && c.ownerId !== fl.ownerId) return false;
            if (fl.status !== 'all' && c.status !== fl.status) return false;
            if (fl.arcId && c.arcId !== fl.arcId) return false;
            if (qLow) {
                const hay = [
                    displayText(m, c.title, s),
                    displayText(m, c.snippet, s),
                    displayText(m, c.note, s),
                    displayText(m, c.arcLabel, s),
                    ...(c.tags || []).map(t => displayText(m, t, s)),
                ].filter(x => x && x !== REDACTED_TEXT).join(' ').toLowerCase();
                if (!hay.includes(qLow)) return false;
            }
            return true;
        });

        const fullList = fl.ownerId ? readClues(api, m, '', st.sessionHiddenClues) : allRows;
        const sel = st.clSelId ? (fullList.find(c => c.id === st.clSelId) || null) : null;
        if (st.clSelId && !sel) {
            st.clSelId = '';
            st.clDraft = freshClueDraft(owners[0] ? owners[0].id : '');
        }
        if (!st.clDraft) st.clDraft = freshClueDraft(owners[0] ? owners[0].id : '');
        if (!st.clSelId && !st.clDraft.ownerId && !st.clDraft.ownerTouched && owners[0]) st.clDraft.ownerId = owners[0].id;
        const selLocked = !!(sel && sel.hideFromMe && !st.revealedClues.has(sel.id));
        const atCap = fullList.length >= MAX_CLUES;
        const origin = currentOrigin();

        const listHtml = rows.length ? rows.map(c => {
            const tok = clTok.tok(c.id);
            const isSel = !!(sel && sel.id === c.id);
            const locked = c.hideFromMe && !st.revealedClues.has(c.id);
            if (locked) {
                return `<div class="phx-hl-item is-locked${isSel ? ' is-on' : ''}" data-cl-row="${esc(tok)}" data-cl-locked="1">
                  <div class="phx-hl-item-main">
                    <button type="button" class="phx-hl-pick" data-cl-sel="${esc(tok)}" aria-pressed="${isSel ? 'true' : 'false'}"${dis}>
                      <b>🔒 Hidden clue</b>
                      <small class="phx-dim">Spoiler-safe — details masked</small>
                    </button>
                    <div class="phx-hl-badges"><span class="phx-badge phx-badge-warn">Hidden</span></div>
                  </div>
                  <div class="phx-hl-item-acts">
                    <button type="button" class="menu_button phx-mini" data-cl-reveal="${esc(tok)}"${dis}>👁 Reveal</button>
                    <button type="button" class="menu_button phx-mini phx-red" data-cl-del="${esc(tok)}" title="Remove hidden clue" aria-label="Remove hidden clue"${dis}>🗑</button>
                  </div>
                </div>`;
            }
            const title = displayText(m, c.title || c.snippet || 'Clue', s);
            const note = c.note ? displayText(m, c.note, s) : (c.snippet ? displayText(m, c.snippet, s) : '');
            const owLbl = c.scope === 'author' ? 'Author tray' : (c.ownerId ? safeCharLabel(m, c.ownerId, s) : 'Unassigned');
            const arcLbl = c.arcLabel ? displayText(m, c.arcLabel, s) : ((c.arcId && !c.arcHidden) ? 'Linked arc' : '');
            const tags = (c.tags || []).map(t => displayText(m, t, s)).filter(Boolean);
            const safeImg = safeClueThumbUrl(api, m, c, origin);
            const badges = [
                `<span class="phx-badge ${c.status === 'resolved' ? 'phx-badge-act' : 'phx-badge-est'}">${esc(CLUE_STATUS_LABELS[c.status] || c.status)}</span>`,
                `<span class="phx-badge phx-badge-est">${esc(c.scope)}</span>`,
                arcLbl ? `<span class="phx-badge phx-badge-app">🧩 ${esc(arcLbl)}</span>` : '',
                c.img ? '<span class="phx-badge phx-badge-est">🖼 img</span>' : '',
                c.hideFromMe ? '<span class="phx-badge phx-badge-warn">Hidden</span>' : '',
            ].filter(Boolean).join(' ');
            return `<div class="phx-hl-item${isSel ? ' is-on' : ''}${c.status === 'resolved' ? ' is-off' : ''}" data-cl-row="${esc(tok)}">
              <div class="phx-hl-item-main">
                <button type="button" class="phx-hl-pick" data-cl-sel="${esc(tok)}" aria-pressed="${isSel ? 'true' : 'false'}"${dis}>
                  <b>${esc(title)}</b>
                  <small class="phx-dim">${esc(owLbl)}${note ? ` · ${esc(sliceGraphemes(note, 90))}` : ''}</small>
                </button>
                ${safeImg ? `<img class="phx-imm-thumb" src="${esc(safeImg)}" alt="" data-hide-err="none">` : ''}
                <div class="phx-hl-badges">${badges}</div>
                ${tags.length ? `<small class="phx-dim">${tags.map(t => `#${esc(t)}`).join(' ')}</small>` : ''}
              </div>
              <div class="phx-hl-item-acts">
                <button type="button" class="menu_button phx-mini" data-cl-solve="${esc(tok)}"${dis}>${c.status === 'resolved' ? '↺ Reopen' : '✓ Resolve'}</button>
                ${(c.arcId && !c.arcHidden) ? `<button type="button" class="menu_button phx-mini" data-cl-unlink="${esc(tok)}"${dis}>Unlink arc</button>` : ''}
                ${c.hideFromMe ? `<button type="button" class="menu_button phx-mini" data-cl-reveal="${esc(tok)}"${dis}>🙈 Hide</button>` : ''}
                <button type="button" class="menu_button phx-mini phx-red" data-cl-del="${esc(tok)}" title="Remove ${esc(title)}" aria-label="Remove ${esc(title)}"${dis}>🗑</button>
              </div>
            </div>`;
        }).join('') : '<small class="phx-dim">No clues match the current filters.</small>';

        let editorHtml = '';
        if (selLocked) {
            const tok = clTok.tok(sel.id);
            editorHtml = `<div class="phx-hl-locked" data-cl-locked-editor="1">
              <b>🔒 Hidden clue</b>
              <small class="phx-dim">This clue has “Hide from me” enabled. Reveal it to inspect or edit.</small>
              <div class="phx-row"><button type="button" class="menu_button phx-mini" data-cl-reveal="${esc(tok)}"${dis}>👁 Reveal to view or edit</button></div>
            </div>`;
        } else {
            const d = st.clDraft;
            const isEdit = !!sel;
            const createOnlyDis = (busy || isEdit) ? ' disabled' : '';
            keptClOwner = '';
            const ownerOpts = [['', '(none)']];
            let curOwTok = '';
            for (const o of owners) {
                const tk = charTok.tok(o.id);
                if (o.id === d.ownerId) curOwTok = tk;
                ownerOpts.push([tk, o.label]);
            }
            if (d.ownerId && !curOwTok) {
                keptClOwner = d.ownerId;
                curOwTok = HIDDEN_KEEP;
                ownerOpts.splice(1, 0, [HIDDEN_KEEP, '(hidden/other owner — kept)']);
            }
            keptClArc = '';
            const arcOpts = [['', '(none)']];
            let curArcTok = '';
            for (const a of arcs) {
                const tk = arcTok.tok(a.id);
                if (a.id === d.arcId) curArcTok = tk;
                arcOpts.push([tk, a.label]);
            }
            if (d.arcId && !curArcTok) {
                keptClArc = d.arcId;
                curArcTok = HIDDEN_KEEP;
                arcOpts.splice(1, 0, [HIDDEN_KEEP, '(linked hidden arc — kept)']);
            }
            const tRed = isFieldRedacted(d, 'title');
            const sRed = isFieldRedacted(d, 'snippet');
            const nRed = isFieldRedacted(d, 'note');
            const tgRed = isFieldRedacted(d, 'tags');
            const iRed = isFieldRedacted(d, 'img');

            const clScope = d.scope === 'author' ? 'author' : 'pov';
            editorHtml = `<div class="phx-hl-editor" data-cl-editor data-cl-scope="${esc(clScope)}"${d.hideFromMe ? ' data-cl-hidden="1"' : ''}>
              <div class="phx-row phx-hl-ed-head">
                <b style="flex:1">${isEdit ? 'Edit clue' : 'Add clue / evidence'}</b>
                <small class="phx-dim">${fullList.length}/${MAX_CLUES}</small>
              </div>
              <div class="phx-grid2">
                ${imFld(`${pfx}-cl-title`, 'Title', `<input class="text_pole" type="text" maxlength="140" data-cl-f="title"${tRed ? ' data-cl-redacted="1" data-no-assist="1"' : ''} value="${esc(d.title)}" placeholder="${esc(tRed ? REDACTED_TEXT : 'e.g. Torn ferry receipt')}"${dis}>`, tRed ? redClearBtn('data-cl-clr', 'title', 'title', busy) : '', { cls: 'phx-span2' })}
                ${imFld(`${pfx}-cl-scope`, 'Scope', `<select class="text_pole" data-cl-f="scope"${createOnlyDis}>${CLUE_SCOPES.map(k => opt(k, d.scope, k === 'author' ? 'Author-only (hidden from phones)' : 'POV case folder')).join('')}</select>`)}
                ${imFld(`${pfx}-cl-owner`, 'Owner', `<select class="text_pole" data-cl-f="ownerId"${(busy || isEdit || d.scope === 'author') ? ' disabled' : ''}>${ownerOpts.map(([v, l]) => opt(v, curOwTok, l)).join('')}</select>`)}
                ${imFld(`${pfx}-cl-arc`, 'Linked plot arc', `<select class="text_pole" data-cl-f="arcId"${dis}>${arcOpts.map(([v, l]) => opt(v, curArcTok, l)).join('')}</select>`, tip('Shows safe arc labels only; hidden plot-arc premises are never read or shown here.'))}
                ${imFld(`${pfx}-cl-status`, 'Status', `<select class="text_pole" data-cl-f="status"${dis}>${CLUE_STATUSES.map(k => opt(k, d.status, CLUE_STATUS_LABELS[k] || k)).join('')}</select>`)}
                ${imFld(`${pfx}-cl-snip`, `Snippet${isEdit ? ' <small>(set on create)</small>' : ''}`, `<input class="text_pole" type="text" maxlength="500" data-cl-f="snippet"${sRed ? ' data-cl-redacted="1" data-no-assist="1"' : ''} value="${esc(d.snippet)}" placeholder="${esc(sRed ? REDACTED_TEXT : 'Quoted text or excerpt')}"${createOnlyDis}>`, '', { cls: 'phx-span2' })}
                ${imFld(`${pfx}-cl-note`, 'Note', `<textarea class="text_pole" rows="2" maxlength="600" data-cl-f="note"${nRed ? ' data-cl-redacted="1" data-no-assist="1"' : ''} placeholder="${esc(nRed ? REDACTED_TEXT : 'Why this matters…')}"${dis}>${esc(d.note)}</textarea>`, nRed ? redClearBtn('data-cl-clr', 'note', 'note', busy) : '', { cls: 'phx-span2' })}
                ${imFld(`${pfx}-cl-tags`, 'Tags <small>(comma-separated)</small>', `<input class="text_pole" type="text" maxlength="200" data-cl-f="tags" data-no-assist="1"${tgRed ? ' data-cl-redacted="1"' : ''} value="${esc(d.tags)}" placeholder="${esc(tgRed ? REDACTED_TEXT : 'harbor, receipt')}"${dis}>`, tgRed ? redClearBtn('data-cl-clr', 'tags', 'tags', busy) : '')}
                ${imFld(`${pfx}-cl-img`, `Image ref${isEdit ? ' <small>(set on create)</small>' : ''}`, `<input class="text_pole" type="text" maxlength="160" data-cl-f="img" data-no-assist="1"${iRed ? ' data-cl-redacted="1"' : ''} value="${esc(d.img)}" placeholder="${esc(iRed ? REDACTED_TEXT : 'Optional photo ID or path')}"${createOnlyDis}>`)}
              </div>
              ${imChk(`<input type="checkbox" data-cl-f="hideFromMe" ${d.hideFromMe ? 'checked' : ''}${dis}>`, 'Hide from me (spoiler-safe mask)')}
              ${isEdit ? '<small class="phx-dim">Scope, owner, snippet, and image ref are fixed after creation; title, note, tags, status, arc link, and visibility can be edited.</small>' : ''}
              <div class="phx-row phx-wt-acts">
                <button type="button" class="menu_button" data-cl-act="save"${(busy || (!isEdit && atCap)) ? ' disabled' : ''}>💾 ${isEdit ? 'Save clue' : 'Add clue'}</button>
                ${isEdit ? `<button type="button" class="menu_button phx-mini" data-cl-act="new"${dis}>Cancel</button>` : ''}
              </div>
            </div>`;
        }

        return `<div class="phx-imm-pane" data-imm-pane="clues">
          <div class="phx-row">
            <small class="phx-dim" style="flex:1">Evidence pinned from phones or added by the author. Linked to Plot Arcs using safe labels only (hidden premises stay concealed).</small>
            <button type="button" class="menu_button phx-mini" data-cl-act="new"${(busy || atCap) ? ' disabled' : ''}>＋ New clue</button>
          </div>
          <div class="phx-imm-filters">
            ${imFld(`${pfx}-clf-q`, 'Search', `<input class="text_pole" type="text" data-cl-filter="q" data-no-assist="1" value="${esc(fl.q)}" placeholder="Filter visible clues…">`)}
            ${imFld(`${pfx}-clf-scope`, 'Scope', `<select class="text_pole" data-cl-filter="scope">${opt('all', fl.scope, 'All')}${opt('pov', fl.scope, 'POV')}${opt('author', fl.scope, 'Author')}</select>`)}
            ${imFld(`${pfx}-clf-owner`, 'Owner', `<select class="text_pole" data-cl-filter="ownerId">${opt('', fl.ownerId, 'All')}${owners.map(o => opt(charTok.tok(o.id), charTok.tok(fl.ownerId), o.label)).join('')}</select>`)}
            ${imFld(`${pfx}-clf-status`, 'Status', `<select class="text_pole" data-cl-filter="status">${opt('all', fl.status, 'All')}${CLUE_STATUSES.map(k => opt(k, fl.status, CLUE_STATUS_LABELS[k] || k)).join('')}</select>`)}
            ${imFld(`${pfx}-clf-arc`, 'Arc', `<select class="text_pole" data-cl-filter="arcId">${opt('', fl.arcId, 'All')}${arcs.map(a => opt(arcTok.tok(a.id), arcTok.tok(fl.arcId), a.label)).join('')}</select>`)}
          </div>
          ${msgHtml('data-cl-msg', st.clMsg)}
          <div class="phx-hl-layout">
            <div class="phx-hl-list" data-cl-list>${listHtml}</div>
            <div class="phx-hl-main">${editorHtml}</div>
          </div>
        </div>`;
    };

    const draw = ({ keepFocus = true } = {}) => {
        if (!canAct()) return;
        const m = readMem(api);
        if (!m) return;
        const s = readSettings(api) || {};
        const snap = keepFocus && host.innerHTML ? captureUiState(host) : null;
        const pane = st.tab === 'burners' ? renderBurnersPane(m, s)
            : st.tab === 'alerts' ? renderAlertsPane(m, s)
            : st.tab === 'clues' ? renderCluesPane(m, s)
            : renderSnoopPane(m, s);
        host.innerHTML = `<div class="phx-imm-panel" data-immersion-panel data-imm-active="${esc(st.tab)}">
          <div class="phx-row phx-imm-tabs" role="tablist" aria-label="Immersion mechanics">
            ${IMMERSION_TABS.map(([k, lbl]) => `<button type="button" role="tab" aria-selected="${st.tab === k ? 'true' : 'false'}" class="menu_button phx-mini${st.tab === k ? ' is-on' : ''}" data-imm-tab="${esc(k)}">${esc(lbl)}</button>`).join('')}
          </div>
          ${pane}
        </div>`;
        if (ui && typeof ui.markOverrides === 'function' && st.tab === 'alerts') {
            try { ui.markOverrides(host); } catch (_e) { /* ignore */ }
        }
        if (snap) restoreUiState(host, snap);
    };

    const runBusy = async (fn, fallbackErr, { redraw = true } = {}) => {
        busy = true;
        if (redraw) draw();
        try {
            return { threw: false, value: await fn(), error: '' };
        } catch (err) {
            return { threw: true, value: null, error: errMsg(err, fallbackErr) };
        } finally {
            busy = false;
        }
    };

    const clearBypassSelection = () => {
        st.snoop.bypassApp = '';
        st.snoop.bypassNote = '';
        st.snoop.bypassMemo = '';
    };

    const confirmReveal = async (what) => {
        const r = await runBusy(() => confirmDialog(
            `Reveal this hidden ${esc(what)}? Its details will be visible in Studio until you hide it again or switch chats.`,
            { okButton: 'Reveal', cancelButton: 'Keep hidden' },
        ), 'Could not open confirmation dialog.');
        return !r.threw && !!r.value;
    };

    const onToggle = e => {
        const d = e && e.target;
        if (!d || !d.dataset || !d.dataset.dkey || !openMap) return;
        setOpenInMap(openMap, d.dataset.dkey, !!d.open);
    };

    const onInput = e => {
        if (!canAct() || busy) return;
        const t = e && e.target;
        if (!t || !t.dataset) return;
        const tag = scalarStr(t.tagName).toUpperCase();
        if (t.dataset.bnF) {
            const k = t.dataset.bnF;
            if (BN_FIELDS.has(k) && !BN_TOK_FIELDS.has(k) && t.type !== 'checkbox' && tag !== 'SELECT') {
                st.bnDraft[k] = scalarStr(t.value);
                markDirty('burner', true);
            }
            return;
        }
        if (t.dataset.alF) {
            const k = t.dataset.alF;
            if (AL_FIELDS.has(k) && t.type !== 'checkbox' && tag !== 'SELECT') {
                st.alDraft[k] = scalarStr(t.value);
            }
            return;
        }
        if (t.dataset.clF) {
            const k = t.dataset.clF;
            if (CL_FIELDS.has(k) && !CL_TOK_FIELDS.has(k) && t.type !== 'checkbox' && tag !== 'SELECT') {
                st.clDraft[k] = scalarStr(t.value);
                markDirty('clue', true);
            }
            return;
        }
        if (t.dataset.clFilter === 'q') {
            readClueInputs();
            st.clFilter.q = scalarStr(t.value);
            draw();
        }
    };

    const onChange = async e => {
        if (!canAct() || busy) return;
        const t = e && e.target;
        if (!t || !t.dataset) return;
        // Let Studio's bindSettingsEvents own data-s when mounted inside .phx-manager.
        if (t.dataset.s === 'weather.autoWeatherAlerts') {
            const inStudio = typeof t.closest === 'function' && !!t.closest('.phx-manager');
            if (!inStudio && api && typeof api.S === 'function') {
                const s = api.S();
                if (!isPlain(s)) return;
                if (!isPlain(s.weather)) s.weather = {};
                s.weather.autoWeatherAlerts = !!t.checked;
                if (typeof api.saveSettings === 'function') api.saveSettings();
            }
            return;
        }
        if (t.dataset.snOpt) {
            const k = t.dataset.snOpt;
            if (!['mode', 'leaveTrace', 'allowDeleted'].includes(k) || typeof api?.setSnoopOptions !== 'function') return;
            const patch = { refresh: true };
            patch[k] = k === 'mode' ? (t.value === 'borrowed' ? 'borrowed' : 'snoop') : !!t.checked;
            const r = await runBusy(() => resolveMaybeAsync(api.setSnoopOptions(patch)), 'Could not update session options.');
            if (!canAct()) return;
            const res = r.value;
            if (r.threw || !res || !res.ok) {
                st.snoop.msg = { tone: 'error', text: safeToastErr(r.threw ? r.error : (res && res.error), 'Could not update session options.', api) };
            } else {
                st.snoop.msg = null;
            }
            draw();
            return;
        }
        if (t.dataset.snLock) {
            const aid = untokSafe(appTok, t.dataset.snLock);
            const oid = st.snoop.lockOwnerId;
            if (!aid || !APP_ID_RE.test(aid) || !oid || typeof api?.setAppLocked !== 'function') return;
            const nextLocked = !!t.checked;
            const r = await runBusy(() => resolveMaybeAsync(api.setAppLocked(oid, aid, nextLocked, { refresh: true })), 'Could not update app lock.');
            if (!canAct()) return;
            if (r.threw || !r.value) {
                st.snoop.msg = { tone: 'error', text: safeToastErr(r.error, 'Could not update app lock.', api) };
            }
            draw();
            return;
        }
        if (t.dataset.snF) {
            const k = t.dataset.snF;
            if (k === 'viewerId' || k === 'targetId' || k === 'lockOwnerId' || k === 'logTargetId') {
                const v = untokSafe(charTok, t.value);
                if (v !== null) { st.snoop[k] = v; draw(); }
            } else if (k === 'mode') {
                st.snoop.mode = t.value === 'borrowed' ? 'borrowed' : 'snoop';
            } else if (k === 'leaveTrace' || k === 'allowDeleted' || k === 'authorBypass') {
                st.snoop[k] = !!t.checked;
            } else if (k === 'bypassApp') {
                const v = untokSafe(appTok, t.value);
                if (v !== null) st.snoop.bypassApp = v;
            } else if (k === 'bypassNote') {
                const v = untokSafe(noteTok, t.value);
                if (v !== null) st.snoop.bypassNote = v;
            } else if (k === 'bypassMemo') {
                const v = untokSafe(memoTok, t.value);
                if (v !== null) st.snoop.bypassMemo = v;
            } else if (k === 'passcodeHint') {
                const oid = st.snoop.lockOwnerId;
                if (!oid || typeof api?.setDeviceState !== 'function') return;
                const raw = scalarStr(t.value).trim();
                if (raw === REDACTED_TEXT) {
                    t.value = '';
                    st.snoop.msg = { tone: 'error', text: REDACTED_SENTINEL_ERR };
                    draw();
                    return;
                }
                if (t.dataset.snRedacted === '1' && !raw) { t.value = ''; return; }
                const r = await runBusy(
                    () => resolveMaybeAsync(api.setDeviceState(oid, { passcodeHint: cleanLine(raw, 80) }, { refresh: true })),
                    'Could not save passcode hint.',
                );
                if (!canAct()) return;
                if (r.threw || !r.value) {
                    st.snoop.msg = { tone: 'error', text: safeToastErr(r.error, 'Could not save passcode hint.', api) };
                } else {
                    st.snoop.msg = { tone: 'ok', text: 'Passcode hint saved.' };
                }
                draw();
            }
            return;
        }
        if (t.dataset.bnF || t.dataset.bnCh || t.dataset.bnKn) {
            readBurnerInputs();
            markDirty('burner', true);
            if (t.dataset.bnF === 'ownerId' || t.dataset.bnF === 'hideFromMe') draw();
            return;
        }
        if (t.dataset.alF || t.dataset.alTg) {
            readAlertInputs();
            if (t.dataset.alF === 'hideFromMe' || t.dataset.alTg) draw();
            return;
        }
        if (t.dataset.alFilter) {
            readAlertInputs();
            const k = t.dataset.alFilter;
            if (k === 'viewer') {
                const v = untokSafe(charTok, t.value);
                if (v !== null) { st.alViewerId = v; draw(); }
            } else if (k === 'inactive') {
                st.alShowInactive = !!t.checked;
                draw();
            }
            return;
        }
        if (t.dataset.clF) {
            readClueInputs();
            if (t.dataset.clF === 'ownerId') st.clDraft.ownerTouched = true;
            markDirty('clue', true);
            if (t.dataset.clF === 'scope' || t.dataset.clF === 'hideFromMe') draw();
            return;
        }
        if (t.dataset.clFilter) {
            readClueInputs();
            const k = t.dataset.clFilter;
            if (k === 'scope') st.clFilter.scope = ['all', 'pov', 'author'].includes(t.value) ? t.value : 'all';
            else if (k === 'status') st.clFilter.status = (t.value === 'all' || CLUE_STATUSES.includes(t.value)) ? t.value : 'all';
            else if (k === 'ownerId') { const v = untokSafe(charTok, t.value); if (v !== null) st.clFilter.ownerId = v; }
            else if (k === 'arcId') { const v = untokSafe(arcTok, t.value); if (v !== null) st.clFilter.arcId = v; }
            else if (k === 'q') st.clFilter.q = scalarStr(t.value);
            draw();
        }
    };

    const onClick = async e => {
        if (!canAct()) return;
        const t = e && e.target;
        if (!t || typeof t.closest !== 'function') return;

        const srBtn = t.closest('[data-sreset="weather.autoWeatherAlerts"]');
        if (srBtn) {
            const inStudio = !!srBtn.closest('.phx-manager');
            if (!inStudio && api && typeof api.S === 'function') {
                e.preventDefault();
                if (busy) return;
                const s = api.S();
                if (!isPlain(s)) return;
                if (!isPlain(s.weather)) s.weather = {};
                s.weather.autoWeatherAlerts = false;
                if (typeof api.saveSettings === 'function') api.saveSettings();
                readAlertInputs();
                draw();
            }
            return;
        }

        const jp = t.closest('[data-jump]');
        if (jp) {
            e.preventDefault();
            if (ui && typeof ui.jump === 'function') ui.jump(jp.dataset.jump);
            else if (api && typeof api.openManager === 'function') api.openManager(null, parseJump(jp.dataset.jump));
            return;
        }

        const tabBtn = t.closest('[data-imm-tab]');
        if (tabBtn) {
            e.preventDefault();
            if (busy) return;
            const next = tabBtn.dataset.immTab;
            if (TAB_SET.has(next) && next !== st.tab) {
                readActiveInputs();
                st.tab = next;
                if (ui && typeof ui === 'object') ui.immSub = next;
                draw({ keepFocus: false });
            }
            return;
        }

        if (busy) return;
        const m = readMem(api);
        const s = readSettings(api) || {};
        if (!m) return;

        /* ---- Snooping clicks ---- */
        const snClr = t.closest('[data-sn-clr]');
        if (snClr && snClr.dataset.snClr === 'passcodeHint') {
            e.preventDefault();
            const oid = st.snoop.lockOwnerId;
            if (!oid || typeof api?.setDeviceState !== 'function') return;
            const r = await runBusy(
                () => resolveMaybeAsync(api.setDeviceState(oid, { passcodeHint: '' }, { refresh: true })),
                'Could not clear passcode hint.',
            );
            if (!canAct()) return;
            if (r.threw || !r.value) {
                st.snoop.msg = { tone: 'error', text: safeToastErr(r.error, 'Could not clear passcode hint.', api) };
            } else {
                st.snoop.msg = { tone: 'ok', text: 'Passcode hint cleared.' };
            }
            draw();
            return;
        }
        const snBp = t.closest('[data-sn-bypass]');
        if (snBp) {
            e.preventDefault();
            if (snBp.disabled || typeof api?.bypassSnoop !== 'function') return;
            const kind = scalarStr(snBp.dataset.snBypass);
            if (!BYPASS_KINDS.has(kind)) return;
            const payload = { kind, refresh: true };
            if (kind === 'app') {
                const el = host.querySelector('[data-sn-f="bypassApp"]');
                payload.id = untokSafe(appTok, el ? el.value : '') || '';
            } else if (kind === 'note') {
                const el = host.querySelector('[data-sn-f="bypassNote"]');
                payload.id = untokSafe(noteTok, el ? el.value : '') || '';
            } else if (kind === 'memo') {
                const el = host.querySelector('[data-sn-f="bypassMemo"]');
                payload.id = untokSafe(memoTok, el ? el.value : '') || '';
            }
            if ((kind === 'app' || kind === 'note' || kind === 'memo') && !payload.id) {
                st.snoop.msg = { tone: 'error', text: 'Select a locked item to bypass.' };
                draw();
                return;
            }
            const r = await runBusy(() => resolveMaybeAsync(api.bypassSnoop(payload)), 'Could not bypass lock.');
            if (!canAct()) return;
            const res = r.value;
            if (r.threw || !res || !res.ok) {
                st.snoop.msg = { tone: 'error', text: safeToastErr(r.threw ? r.error : (res && res.error), 'Could not bypass lock.', api) };
            } else {
                if (kind === 'app') st.snoop.bypassApp = '';
                else if (kind === 'note') st.snoop.bypassNote = '';
                else if (kind === 'memo') st.snoop.bypassMemo = '';
                else if (kind === 'all') clearBypassSelection();
                st.snoop.msg = { tone: 'ok', text: `Bypassed ${kind} lock.` };
                emitToast('info', st.snoop.msg.text, api);
            }
            draw();
            return;
        }
        const snCaught = t.closest('[data-sn-caught]');
        if (snCaught) {
            e.preventDefault();
            const id = untokSafe(logTok, snCaught.dataset.snCaught);
            if (!id || typeof api?.markSnoopCaught !== 'function') return;
            const next = snCaught.dataset.snCaughtNext === '1';
            const r = await runBusy(() => resolveMaybeAsync(api.markSnoopCaught(id, next)), 'Could not update audit entry.');
            if (!canAct()) return;
            if (r.threw || !r.value) {
                st.snoop.msg = { tone: 'error', text: safeToastErr(r.error, 'Could not update audit entry.', api) };
            } else {
                st.snoop.msg = { tone: 'ok', text: next ? 'Marked as caught.' : 'Marked as uncaught.' };
            }
            draw();
            return;
        }
        const snAct = t.closest('[data-sn-act]');
        if (snAct) {
            e.preventDefault();
            if (snAct.disabled) return;
            const a = snAct.dataset.snAct;
            if (a === 'start' || a === 'start-open') {
                if (typeof api?.startSnoopSession !== 'function') return;
                const viewerId = st.snoop.viewerId;
                const targetId = st.snoop.targetId;
                const startOpts = {
                    viewerId,
                    targetId,
                    mode: st.snoop.mode,
                    leaveTrace: !!st.snoop.leaveTrace,
                    allowDeleted: !!st.snoop.allowDeleted,
                    authorBypass: !!st.snoop.authorBypass,
                    refresh: true,
                };
                const r = await runBusy(() => resolveMaybeAsync(api.startSnoopSession(startOpts)), 'Could not start snoop session.');
                if (!canAct()) return;
                const res = r.value;
                if (r.threw || !res || !res.ok) {
                    st.snoop.msg = { tone: 'error', text: safeToastErr(r.threw ? r.error : (res && res.error), 'Could not start snoop session.', api) };
                } else {
                    clearBypassSelection();
                    st.snoop.msg = { tone: 'ok', text: 'Session started.' };
                    if (a === 'start-open' && typeof api.openPopout === 'function') {
                        const openTarget = scalarStr(res.snoop && res.snoop.targetId) || targetId;
                        try { api.openPopout({ pov: openTarget }); }
                        catch (err) { safeToastErr(errMsg(err, 'Could not open phone.'), 'Could not open phone.', api); }
                    }
                    emitToast('success', 'Snoop session started.', api);
                }
                draw();
                return;
            }
            if (a === 'open') {
                const sess = publicSnoopState(m, api && api.state);
                if (sess && typeof api?.openPopout === 'function') {
                    try { api.openPopout({ pov: sess.targetId }); }
                    catch (err) { safeToastErr(errMsg(err, 'Could not open phone.'), 'Could not open phone.', api); }
                }
                return;
            }
            if (a === 'end') {
                if (typeof api?.endSnoopSession !== 'function') return;
                const r = await runBusy(() => resolveMaybeAsync(api.endSnoopSession({ restorePov: true, refresh: true })), 'Could not end snoop session.');
                if (!canAct()) return;
                if (r.threw) {
                    st.snoop.msg = { tone: 'error', text: safeToastErr(r.error, 'Could not end snoop session.', api) };
                } else {
                    clearBypassSelection();
                    st.snoop.msg = { tone: 'ok', text: (r.value && r.value.ended) ? 'Session ended.' : 'No active session.' };
                }
                draw();
                return;
            }
        }

        /* ---- Burner clicks ---- */
        const bnClr = t.closest('[data-bn-clr]');
        if (bnClr) {
            e.preventDefault();
            readBurnerInputs();
            if (clearRedactedField(st.bnDraft, bnClr.dataset.bnClr, BN_RED_FIELDS)) { markDirty('burner', true); draw(); }
            return;
        }
        const bnSel = t.closest('[data-bn-sel]');
        if (bnSel) {
            e.preventDefault();
            const id = untokSafe(bnTok, bnSel.dataset.bnSel);
            if (!id || id === st.bnSelId) return;
            const list = readBurners(api, m, st.sessionHiddenBurners);
            const found = list.find(b => b.id === id);
            if (!found) return;
            const owners = listVisibleCast(m, s, { phoneOnly: false, includeEntities: true });
            st.bnSelId = id;
            st.bnDraft = (found.hideFromMe && !st.revealedBurners.has(id))
                ? freshBurnerDraft(owners[0] ? owners[0].id : '')
                : draftFromBurner(found, m, s, owners.map(o => o.id));
            st.bnMsg = null;
            markDirty('burner', false);
            draw();
            return;
        }
        const bnRev = t.closest('[data-bn-reveal]');
        if (bnRev) {
            e.preventDefault();
            const id = untokSafe(bnTok, bnRev.dataset.bnReveal);
            if (!id) return;
            const list = readBurners(api, m, st.sessionHiddenBurners);
            const found = list.find(b => b.id === id);
            if (!found || !found.hideFromMe) return;
            if (st.revealedBurners.has(id)) {
                st.revealedBurners.delete(id);
                if (st.bnSelId === id) { st.bnDraft = freshBurnerDraft(); markDirty('burner', false); }
                draw();
                return;
            }
            readBurnerInputs();
            const ok = await confirmReveal('burner line');
            if (!canAct()) return;
            if (ok) {
                st.revealedBurners.add(id);
                const curM = readMem(api);
                const curS = readSettings(api) || {};
                const fresh = readBurners(api, curM, st.sessionHiddenBurners).find(b => b.id === id);
                if (fresh && st.bnSelId === id) {
                    const owners = listVisibleCast(curM, curS, { phoneOnly: false, includeEntities: true });
                    st.bnDraft = draftFromBurner(fresh, curM, curS, owners.map(o => o.id));
                }
            }
            draw();
            return;
        }
        const bnTog = t.closest('[data-bn-toggle]');
        if (bnTog) {
            e.preventDefault();
            const id = untokSafe(bnTok, bnTog.dataset.bnToggle);
            if (!id || typeof api?.toggleBurner !== 'function') return;
            const found = readBurners(api, m, st.sessionHiddenBurners).find(b => b.id === id);
            if (!found) return;
            readBurnerInputs();
            const r = await runBusy(() => resolveMaybeAsync(api.toggleBurner(id, !found.active)), 'Could not toggle burner.');
            if (!canAct()) return;
            const res = r.value;
            if (r.threw || !res || !res.ok) {
                st.bnMsg = { tone: 'error', text: safeToastErr(r.threw ? r.error : (res && res.error), 'Could not toggle burner.', api) };
            } else {
                st.bnMsg = { tone: 'ok', text: `Burner ${res.active ? 'enabled' : 'disabled'}.` };
            }
            draw();
            return;
        }
        const bnUse = t.closest('[data-bn-use]');
        if (bnUse) {
            e.preventDefault();
            if (bnUse.disabled || typeof api?.selectBurner !== 'function') return;
            const id = untokSafe(bnTok, bnUse.dataset.bnUse);
            if (!id) return;
            const found = readBurners(api, m, st.sessionHiddenBurners).find(b => b.id === id);
            if (!found || !found.ownerId) return;
            const isSnooping = !!(api.state && api.state.pop && api.state.pop.snooping === true);
            const isActive = !!(api.state && getSelectedBurnerId(api.state, found.ownerId, m) === id);
            const canUse = isActive
                ? !isSnooping
                : (found.active && !found.hideFromMe && !isSnooping && found.channels.length > 0 && !isHiddenBurnerMysteryEntry(m, found.linkedMysteryId));
            if (!canUse) return;
            readBurnerInputs();
            const r = await runBusy(() => resolveMaybeAsync(api.selectBurner(found.ownerId, isActive ? '' : id, { refresh: true })), 'Could not select burner line.');
            if (!canAct()) return;
            const res = r.value;
            if (r.threw || !res || !res.ok) {
                st.bnMsg = { tone: 'error', text: safeToastErr(r.threw ? r.error : (res && res.error), 'Could not select burner line.', api) };
            } else {
                st.bnMsg = { tone: 'ok', text: isActive ? 'Cleared active burner line.' : 'Selected active burner line.' };
            }
            draw();
            return;
        }
        const bnDel = t.closest('[data-bn-del]');
        if (bnDel) {
            e.preventDefault();
            const id = untokSafe(bnTok, bnDel.dataset.bnDel);
            if (!id || typeof api?.deleteBurner !== 'function') return;
            const found = readBurners(api, m, st.sessionHiddenBurners).find(b => b.id === id);
            if (!found) return;
            const locked = found.hideFromMe && !st.revealedBurners.has(id);
            const prompt = locked ? 'Delete this hidden burner line?' : `Delete burner “${esc(displayText(m, found.label || found.handle, s))}”?`;
            readActiveInputs();
            const r = await runBusy(async () => {
                const ok = await confirmDialog(prompt, { okButton: 'Delete', cancelButton: 'Cancel' });
                if (!canAct() || !ok) return { cancelled: true, removed: false };
                return { cancelled: false, removed: await resolveMaybeAsync(api.deleteBurner(id)) };
            }, 'Could not delete burner.');
            if (!canAct()) return;
            if (!r.threw && r.value && r.value.cancelled) { draw(); return; }
            if (r.threw || !r.value || !r.value.removed) {
                st.bnMsg = { tone: 'error', text: safeToastErr(r.error, 'Could not delete burner.', api) };
            } else {
                st.revealedBurners.delete(id);
                st.sessionHiddenBurners.delete(id);
                if (st.bnSelId === id) { st.bnSelId = ''; st.bnDraft = freshBurnerDraft(); markDirty('burner', false); }
                st.bnMsg = { tone: 'ok', text: 'Burner deleted.' };
                emitToast('info', 'Burner deleted.', api);
            }
            draw();
            return;
        }
        const bnAct = t.closest('[data-bn-act]');
        if (bnAct) {
            e.preventDefault();
            if (bnAct.disabled) return;
            const a = bnAct.dataset.bnAct;
            if (a === 'new') {
                const owners = listVisibleCast(m, s, { phoneOnly: false, includeEntities: true });
                st.bnSelId = '';
                st.bnDraft = freshBurnerDraft(owners[0] ? owners[0].id : '');
                st.bnMsg = null;
                markDirty('burner', false);
                draw();
                return;
            }
            if (a === 'save') {
                readBurnerInputs();
                const d = st.bnDraft;
                if (hasRedactedSentinel(d, BN_RED_FIELDS)) {
                    st.bnMsg = { tone: 'error', text: REDACTED_SENTINEL_ERR };
                    draw();
                    return;
                }
                const payload = {
                    ownerId: d.ownerId,
                    label: unmaskField(d, 'label').trim(),
                    handle: unmaskField(d, 'handle').trim(),
                    number: unmaskField(d, 'number').trim(),
                    email: unmaskField(d, 'email').trim(),
                    channels: Array.isArray(d.channels) ? d.channels.filter(x => BURNER_CHANNELS.includes(x)) : [],
                    linkedMysteryId: d.linkedMysteryId || '',
                    secretName: unmaskField(d, 'secretName').trim(),
                    knowers: [...new Set([...(d.knowers || []), ...(d.hiddenKnowers || [])])],
                    hideFromMe: !!d.hideFromMe,
                };
                if (!payload.ownerId || (!payload.handle && !payload.number)) {
                    st.bnMsg = { tone: 'error', text: 'Pick an owner and enter a handle or phone number.' };
                    draw();
                    return;
                }
                if (!payload.channels.length) {
                    st.bnMsg = { tone: 'error', text: 'Select at least one valid channel.' };
                    draw();
                    return;
                }
                const selId = st.bnSelId;
                const isEdit = !!selId;
                const fn = isEdit ? api?.updateBurner : api?.createBurner;
                if (typeof fn !== 'function') return;
                const r = await runBusy(() => (isEdit
                    ? resolveMaybeAsync(api.updateBurner(selId, payload, { allowOwnerChange: true, genericErrors: true }))
                    : resolveMaybeAsync(api.createBurner(payload, { genericErrors: true }))), 'Could not save burner.');
                if (!canAct()) return;
                const res = r.value;
                const saved = (res && isPlain(res.burner)) ? res.burner : null;
                const savedId = saved ? scalarStr(saved.id) : '';
                if (r.threw || !res || !res.ok || !saved || !savedId || !isSafeKey(savedId)) {
                    st.bnMsg = { tone: 'error', text: safeToastErr(r.threw ? r.error : (res && res.error), 'Could not save burner.', api) };
                    draw();
                    return;
                }
                const curM = readMem(api);
                const curS = readSettings(api) || {};
                const owners = listVisibleCast(curM, curS, { phoneOnly: false, includeEntities: true });
                markDirty('burner', false);
                if (payload.hideFromMe || saved.hideFromMe) {
                    if (!saved.hideFromMe) st.sessionHiddenBurners.add(savedId);
                    st.revealedBurners.delete(savedId);
                    st.bnSelId = savedId;
                    st.bnDraft = freshBurnerDraft(owners[0] ? owners[0].id : '');
                    st.bnMsg = { tone: 'ok', text: isEdit ? 'Hidden burner saved and masked.' : 'Hidden burner created and masked.' };
                    emitToast('success', st.bnMsg.text, api);
                } else {
                    st.sessionHiddenBurners.delete(savedId);
                    st.revealedBurners.delete(savedId);
                    st.bnSelId = savedId;
                    st.bnDraft = draftFromBurner(saved, curM, curS, owners.map(o => o.id));
                    st.bnMsg = { tone: 'ok', text: isEdit ? 'Burner saved.' : 'Burner created.' };
                    emitToast('success', st.bnMsg.text, api);
                }
                draw();
                return;
            }
        }

        /* ---- Alert clicks ---- */
        const alRev = t.closest('[data-al-reveal]');
        if (alRev) {
            e.preventDefault();
            const id = untokSafe(alTok, alRev.dataset.alReveal);
            if (!id) return;
            readAlertInputs();
            if (st.revealedAlerts.has(id)) { st.revealedAlerts.delete(id); draw(); return; }
            const ok = await confirmReveal('broadcast alert');
            if (!canAct()) return;
            if (ok) st.revealedAlerts.add(id);
            draw();
            return;
        }
        const alDis = t.closest('[data-al-dismiss]');
        if (alDis) {
            e.preventDefault();
            const id = untokSafe(alTok, alDis.dataset.alDismiss);
            const viewerId = st.alViewerId;
            if (!id || !viewerId || typeof api?.dismissAlert !== 'function') return;
            readAlertInputs();
            const r = await runBusy(() => resolveMaybeAsync(api.dismissAlert(id, viewerId)), 'Could not dismiss alert.');
            if (!canAct()) return;
            const res = r.value;
            if (r.threw || !res || !res.ok) {
                st.alMsg = { tone: 'error', text: safeToastErr(r.threw ? r.error : (res && res.error), 'Could not dismiss alert.', api) };
            } else if (res.alreadyDismissed) {
                st.alMsg = { tone: 'warn', text: 'Alert was already dismissed for this phone.' };
            } else if (res.skipped) {
                st.alMsg = { tone: 'warn', text: 'Alert dismissal skipped (snooping without Leave trace).' };
            } else if (res.dismissed === false) {
                st.alMsg = { tone: 'warn', text: 'Alert was not dismissed.' };
            } else {
                st.alMsg = { tone: 'ok', text: 'Alert dismissed for this phone.' };
            }
            draw();
            return;
        }
        const alClr = t.closest('[data-al-clear]');
        if (alClr) {
            e.preventDefault();
            const id = untokSafe(alTok, alClr.dataset.alClear);
            if (!id || typeof api?.clearAlert !== 'function') return;
            readAlertInputs();
            const r = await runBusy(() => resolveMaybeAsync(api.clearAlert(id)), 'Could not clear alert.');
            if (!canAct()) return;
            if (r.threw || !r.value) {
                st.alMsg = { tone: 'error', text: safeToastErr(r.error, 'Could not clear alert.', api) };
            } else {
                st.alMsg = { tone: 'ok', text: 'Alert cleared.' };
            }
            draw();
            return;
        }
        const alDel = t.closest('[data-al-del]');
        if (alDel) {
            e.preventDefault();
            const id = untokSafe(alTok, alDel.dataset.alDel);
            if (!id || typeof api?.clearAlert !== 'function') return;
            readActiveInputs();
            const r = await runBusy(async () => {
                const ok = await confirmDialog('Remove this broadcast alert permanently?', { okButton: 'Remove', cancelButton: 'Cancel' });
                if (!canAct() || !ok) return { cancelled: true, removed: false };
                return { cancelled: false, removed: await resolveMaybeAsync(api.clearAlert(id, { remove: true })) };
            }, 'Could not remove alert.');
            if (!canAct()) return;
            if (!r.threw && r.value && r.value.cancelled) { draw(); return; }
            if (!r.threw && r.value && r.value.removed) {
                st.revealedAlerts.delete(id);
                st.sessionHiddenAlerts.delete(id);
                st.alMsg = { tone: 'ok', text: 'Alert removed.' };
            } else {
                st.alMsg = { tone: 'error', text: safeToastErr(r.error, 'Could not remove alert.', api) };
            }
            draw();
            return;
        }
        const alAct = t.closest('[data-al-act]');
        if (alAct) {
            e.preventDefault();
            if (alAct.disabled) return;
            const a = alAct.dataset.alAct;
            if (a === 'sync-wx') {
                if (typeof api?.syncWeatherAdvisoryAlerts !== 'function') return;
                readAlertInputs();
                const r = await runBusy(
                    () => resolveMaybeAsync(api.syncWeatherAdvisoryAlerts(null, { autoWeatherAlerts: true })),
                    'Could not sync weather advisories.',
                );
                if (!canAct()) return;
                if (r.threw) {
                    st.alMsg = { tone: 'error', text: safeToastErr(r.error, 'Could not sync weather advisories.', api) };
                    draw();
                    return;
                }
                const res = r.value;
                const skipped = scalarStr(res && res.skipped);
                const createdN = (res && Array.isArray(res.created)) ? res.created.length : 0;
                const deactN = (res && Array.isArray(res.deactivated)) ? res.deactivated.length : 0;
                if (skipped === 'disabled') {
                    st.alMsg = { tone: 'warn', text: 'Weather advisory sync skipped (disabled).' };
                    emitToast('warning', st.alMsg.text, api);
                } else if (skipped === 'invalid_area') {
                    st.alMsg = { tone: 'warn', text: 'Weather advisory sync skipped (invalid area).' };
                    emitToast('warning', st.alMsg.text, api);
                } else if (createdN > 0 || deactN > 0) {
                    const parts = [];
                    if (createdN > 0) parts.push(`Synced ${createdN} new weather alert${createdN === 1 ? '' : 's'}`);
                    if (deactN > 0) parts.push(`${createdN > 0 ? 'deactivated' : 'Deactivated'} ${deactN} ended weather alert${deactN === 1 ? '' : 's'}`);
                    st.alMsg = { tone: 'ok', text: `${parts.join('; ')}.` };
                    emitToast('info', st.alMsg.text, api);
                } else {
                    st.alMsg = { tone: 'ok', text: 'No new severe weather advisories to sync.' };
                    emitToast('info', st.alMsg.text, api);
                }
                draw();
                return;
            }
            if (a === 'create') {
                readAlertInputs();
                const d = st.alDraft;
                const title = scalarStr(d.title).trim();
                const body = scalarStr(d.body).trim();
                if (!title && !body) {
                    st.alMsg = { tone: 'error', text: 'Enter an alert title or message body.' };
                    draw();
                    return;
                }
                let expiresMin = null;
                const expEl = typeof host.querySelector === 'function' ? host.querySelector('[data-al-f="expiresMin"]') : null;
                const expBad = !!(expEl && expEl.validity && expEl.validity.badInput);
                const expRaw = scalarStr(d.expiresMin).trim();
                if (expBad || expRaw !== '') {
                    const n = expBad ? null : scalarNum(expRaw, null);
                    if (n === null || n < 1) {
                        st.alMsg = { tone: 'error', text: 'Expiry must be a positive number of story minutes (1–525600).' };
                        draw();
                        return;
                    }
                    expiresMin = Math.min(525600, Math.round(n));
                }
                if (typeof api?.createAlert !== 'function') return;
                const wasHidden = !!d.hideFromMe;
                const payload = {
                    kind: ALERT_KINDS.includes(d.kind) ? d.kind : 'wea',
                    severity: ALERT_SEVERITIES.includes(d.severity) ? d.severity : 'warning',
                    title,
                    body,
                    issuer: scalarStr(d.issuer).trim(),
                    area: scalarStr(d.area).trim(),
                    targets: (d.targets || []).slice(),
                    expiresMin,
                    pinned: !!d.pinned,
                    showOnLock: !!d.showOnLock,
                    sound: !!d.sound,
                    hideFromMe: wasHidden,
                    source: 'author',
                };
                const r = await runBusy(() => resolveMaybeAsync(api.createAlert(payload)), 'Could not create broadcast alert.');
                if (!canAct()) return;
                const row = r.value;
                if (r.threw || !row) {
                    st.alMsg = { tone: 'error', text: safeToastErr(r.error, 'Could not create broadcast alert.', api) };
                } else {
                    const rid = scalarStr(row.id);
                    if (wasHidden && !row.hideFromMe && rid) st.sessionHiddenAlerts.add(rid);
                    st.alDraft = freshAlertDraft();
                    st.alMsg = { tone: 'ok', text: wasHidden ? 'Hidden broadcast alert created and masked.' : 'Broadcast alert sent.' };
                    emitToast('success', st.alMsg.text, api);
                }
                draw();
                return;
            }
        }

        /* ---- Clue clicks ---- */
        const clClr = t.closest('[data-cl-clr]');
        if (clClr) {
            e.preventDefault();
            readClueInputs();
            if (clearRedactedField(st.clDraft, clClr.dataset.clClr, CL_RED_FIELDS)) { markDirty('clue', true); draw(); }
            return;
        }
        const clSel = t.closest('[data-cl-sel]');
        if (clSel) {
            e.preventDefault();
            const id = untokSafe(clTok, clSel.dataset.clSel);
            if (!id || id === st.clSelId) return;
            const found = readClues(api, m, '', st.sessionHiddenClues).find(c => c.id === id);
            if (!found) return;
            st.clSelId = id;
            st.clDraft = (found.hideFromMe && !st.revealedClues.has(id))
                ? freshClueDraft()
                : draftFromClue(found, m, s);
            st.clMsg = null;
            markDirty('clue', false);
            draw();
            return;
        }
        const clRev = t.closest('[data-cl-reveal]');
        if (clRev) {
            e.preventDefault();
            const id = untokSafe(clTok, clRev.dataset.clReveal);
            if (!id) return;
            if (st.revealedClues.has(id)) {
                st.revealedClues.delete(id);
                if (st.clSelId === id) { st.clDraft = freshClueDraft(); markDirty('clue', false); }
                draw();
                return;
            }
            readClueInputs();
            const ok = await confirmReveal('clue');
            if (!canAct()) return;
            if (ok) {
                st.revealedClues.add(id);
                const curM = readMem(api);
                const curS = readSettings(api) || {};
                const fresh = readClues(api, curM, '', st.sessionHiddenClues).find(c => c.id === id);
                if (fresh && st.clSelId === id) st.clDraft = draftFromClue(fresh, curM, curS);
            }
            draw();
            return;
        }
        const clSolve = t.closest('[data-cl-solve]');
        if (clSolve) {
            e.preventDefault();
            const id = untokSafe(clTok, clSolve.dataset.clSolve);
            if (!id || typeof api?.toggleClueSolved !== 'function') return;
            readClueInputs();
            const r = await runBusy(() => resolveMaybeAsync(api.toggleClueSolved(id)), 'Could not update clue status.');
            if (!canAct()) return;
            const res = r.value;
            if (r.threw || !res || !res.ok) {
                st.clMsg = { tone: 'error', text: safeToastErr(r.threw ? r.error : (res && res.error), 'Could not update clue status.', api) };
            } else if (st.clSelId === id && isPlain(res.clue) && CLUE_STATUSES.includes(res.clue.status)) {
                st.clDraft.status = res.clue.status;
            }
            draw();
            return;
        }
        const clUnlink = t.closest('[data-cl-unlink]');
        if (clUnlink) {
            e.preventDefault();
            const id = untokSafe(clTok, clUnlink.dataset.clUnlink);
            if (!id || typeof api?.unlinkClueFromArc !== 'function') return;
            readClueInputs();
            const r = await runBusy(() => resolveMaybeAsync(api.unlinkClueFromArc(id)), 'Could not unlink clue.');
            if (!canAct()) return;
            const res = r.value;
            if (r.threw || !res || !res.ok) {
                st.clMsg = { tone: 'error', text: safeToastErr(r.threw ? r.error : (res && res.error), 'Could not unlink clue.', api) };
            } else {
                if (st.clSelId === id) {
                    st.clDraft.arcId = '';
                    st.clDraft.origArcId = '';
                    if (isPlain(res.clue) && CLUE_STATUSES.includes(res.clue.status)) st.clDraft.status = res.clue.status;
                }
                st.clMsg = { tone: 'ok', text: 'Clue unlinked from arc.' };
            }
            draw();
            return;
        }
        const clDel = t.closest('[data-cl-del]');
        if (clDel) {
            e.preventDefault();
            const id = untokSafe(clTok, clDel.dataset.clDel);
            if (!id || typeof api?.removeClue !== 'function') return;
            const found = readClues(api, m, '', st.sessionHiddenClues).find(c => c.id === id);
            if (!found) return;
            const locked = found.hideFromMe && !st.revealedClues.has(id);
            const prompt = locked ? 'Remove this hidden clue?' : `Remove clue “${esc(displayText(m, found.title || 'Clue', s))}”?`;
            readActiveInputs();
            const r = await runBusy(async () => {
                const ok = await confirmDialog(prompt, { okButton: 'Remove', cancelButton: 'Cancel' });
                if (!canAct() || !ok) return { cancelled: true, removed: false };
                return { cancelled: false, removed: await resolveMaybeAsync(api.removeClue(id, { unlinkArc: true })) };
            }, 'Could not remove clue.');
            if (!canAct()) return;
            if (!r.threw && r.value && r.value.cancelled) { draw(); return; }
            if (!r.threw && r.value && r.value.removed) {
                st.revealedClues.delete(id);
                st.sessionHiddenClues.delete(id);
                if (st.clSelId === id) { st.clSelId = ''; st.clDraft = freshClueDraft(); markDirty('clue', false); }
                st.clMsg = { tone: 'ok', text: 'Clue removed.' };
            } else {
                st.clMsg = { tone: 'error', text: safeToastErr(r.error, 'Could not remove clue.', api) };
            }
            draw();
            return;
        }
        const clAct = t.closest('[data-cl-act]');
        if (clAct) {
            e.preventDefault();
            if (clAct.disabled) return;
            const a = clAct.dataset.clAct;
            if (a === 'new') {
                const owners = listVisibleCast(m, s, { phoneOnly: false });
                st.clSelId = '';
                st.clDraft = freshClueDraft(owners[0] ? owners[0].id : '');
                st.clMsg = null;
                markDirty('clue', false);
                draw();
                return;
            }
            if (a === 'save') {
                readClueInputs();
                const d = st.clDraft;
                if (hasRedactedSentinel(d, CL_RED_FIELDS)) {
                    st.clMsg = { tone: 'error', text: REDACTED_SENTINEL_ERR };
                    draw();
                    return;
                }
                const title = unmaskField(d, 'title').trim();
                const snippet = unmaskField(d, 'snippet').trim();
                const note = unmaskField(d, 'note').trim();
                const img = unmaskField(d, 'img').trim();
                const tags = unmaskField(d, 'tags').split(',').map(x => x.trim().replace(/^#+/, '')).filter(Boolean);
                const status = CLUE_STATUSES.includes(d.status) ? d.status : 'open';
                const selId = st.clSelId;
                const isEdit = !!selId;
                const scope = d.scope === 'author' ? 'author' : 'pov';
                const ownerId = scope === 'author' ? '' : (d.ownerId || '');
                const wasHidden = !!d.hideFromMe;
                const wantArcId = d.arcId || '';
                const origArcId = d.origArcId || '';
                if (isEdit && d.redacted && hasOwn(d.redacted, 'title') && d.redacted.title.cleared && !title) {
                    st.clMsg = { tone: 'error', text: 'Enter a replacement title after clearing the hidden title.' };
                    draw();
                    return;
                }
                if (!isEdit && scope === 'pov' && !ownerId) {
                    st.clMsg = { tone: 'error', text: 'Pick an owner for a POV clue, or switch scope to Author-only.' };
                    draw();
                    return;
                }
                let arcErr = '';
                const r = await runBusy(async () => {
                    if (isEdit) {
                        if (typeof api?.updateClue !== 'function') return { ok: false, error: 'Update unavailable.' };
                        let out = await resolveMaybeAsync(api.updateClue(selId, {
                            title, note, tags, status, hideFromMe: wasHidden,
                        }));
                        if (out && out.ok && wantArcId !== origArcId && canAct()) {
                            if (wantArcId && typeof api.linkClueToArc === 'function') {
                                const lr = await resolveMaybeAsync(api.linkClueToArc(selId, wantArcId));
                                if (!lr || !lr.ok) arcErr = scalarStr(lr && lr.error) || 'Could not link arc.';
                                else if (lr.clue) out = lr;
                            } else if (!wantArcId && typeof api.unlinkClueFromArc === 'function') {
                                const ur = await resolveMaybeAsync(api.unlinkClueFromArc(selId));
                                if (!ur || !ur.ok) arcErr = scalarStr(ur && ur.error) || 'Could not unlink arc.';
                                else if (ur.clue) out = ur;
                            }
                        }
                        return out;
                    }
                    if (typeof api?.addClue !== 'function') return { ok: false, error: 'Add unavailable.' };
                    return await resolveMaybeAsync(api.addClue({
                        title, snippet, note, img, tags, status, scope,
                        ownerId,
                        arcId: wantArcId,
                        hideFromMe: wasHidden,
                        source: 'studio',
                    }));
                }, 'Could not save clue.');
                if (!canAct()) return;
                const res = r.value;
                const saved = (res && isPlain(res.clue)) ? res.clue : null;
                const savedId = saved ? scalarStr(saved.id) : '';
                if (r.threw || !res || !res.ok || !saved || !savedId || !isSafeKey(savedId)) {
                    st.clMsg = { tone: 'error', text: safeToastErr(r.threw ? r.error : (res && res.error), 'Could not save clue.', api) };
                    draw();
                    return;
                }
                const curM = readMem(api);
                const curS = readSettings(api) || {};
                markDirty('clue', false);
                const safeArcErr = arcErr ? errorText(curM, arcErr, curS, 'Could not update arc link.') : '';
                if (wasHidden || saved.hideFromMe) {
                    if (!saved.hideFromMe) st.sessionHiddenClues.add(savedId);
                    st.revealedClues.delete(savedId);
                    st.clSelId = savedId;
                    st.clDraft = freshClueDraft();
                    st.clMsg = { tone: safeArcErr ? 'warn' : 'ok', text: safeArcErr ? `Hidden clue saved, but: ${safeArcErr}` : 'Hidden clue saved and masked.' };
                    emitToast(safeArcErr ? 'warning' : 'success', st.clMsg.text, api);
                } else {
                    st.sessionHiddenClues.delete(savedId);
                    st.revealedClues.delete(savedId);
                    st.clSelId = savedId;
                    st.clDraft = draftFromClue(saved, curM, curS);
                    st.clMsg = { tone: safeArcErr ? 'warn' : 'ok', text: safeArcErr ? `Clue saved, but: ${safeArcErr}` : (isEdit ? 'Clue saved.' : 'Clue added.') };
                    emitToast(safeArcErr ? 'warning' : 'success', st.clMsg.text, api);
                }
                draw();
            }
        }
    };

    if (typeof host.addEventListener === 'function') {
        host.addEventListener('input', onInput);
        host.addEventListener('change', onChange);
        host.addEventListener('click', onClick);
        host.addEventListener('toggle', onToggle, true);
    }

    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        charTok.clear();
        appTok.clear();
        noteTok.clear();
        memoTok.clear();
        logTok.clear();
        bnTok.clear();
        alTok.clear();
        clTok.clear();
        arcTok.clear();
        markDirty('burner', false);
        markDirty('clue', false);
        if (typeof host.removeEventListener === 'function') {
            host.removeEventListener('input', onInput);
            host.removeEventListener('change', onChange);
            host.removeEventListener('click', onClick);
            host.removeEventListener('toggle', onToggle, true);
        }
        if (_hostCleanups.get(host) === destroy) _hostCleanups.delete(host);
    };
    _hostCleanups.set(host, destroy);
    draw({ keepFocus: false });
    return {
        refresh: () => { if (canAct()) { readActiveInputs(); draw({ keepFocus: true }); } },
        setTab: next => {
            if (!canAct() || !TAB_SET.has(next)) return;
            readActiveInputs();
            st.tab = next;
            if (ui && typeof ui === 'object') ui.immSub = next;
            draw({ keepFocus: false });
        },
        destroy,
    };
}

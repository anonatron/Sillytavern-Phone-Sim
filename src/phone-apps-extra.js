// Opt-in built-in app renderers (Wallet, Maps, Voice Memos, Music, Clock)
// and cross-cutting immersion surfaces (Snoop, Alerts, Clue Case Folder).
// Zero circular imports: depends only on phone-interactions, phone-theme, events, and phone-apps-comms.

import {
    hasOwn, isPlain, isBadKey, hash32,
} from './phone-interactions.js';
import { appTerm, formatThemeTime } from './phone-theme.js';
import { parseTimeMin } from './events.js';
import {
    esc, safeImgSrc, safeDisplayUrl, safeJsonAttr, finiteNum,
    stampOf, isHiddenPerson, shareAttrs, visiblePhotosFor, photoOptionsHtml,
    isAppTypeSnoopLocked, filterShareArcs, isVisibleClue,
} from './phone-apps-comms.js';

const EXTRA_BAD_KEYS = new Set([
    '__proto__', 'constructor', 'prototype', 'tostring', 'valueof',
    'hasownproperty', 'isprototypeof', 'propertyisenumerable', 'tolocalestring',
    '__definegetter__', '__definesetter__', '__lookupgetter__', '__lookupsetter__',
]);

const isUnsafeKey = v => {
    if (typeof v !== 'string') return true;
    const t = v.trim();
    if (!t) return true;
    return isBadKey(t) || EXTRA_BAD_KEYS.has(t.toLowerCase());
};

/** Safe scalar string coercion that never invokes object/symbol coercion. */
const str = (v, max = 0) => {
    const s = typeof v === 'string' ? v : (typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
    return max > 0 && s.length > max ? s.slice(0, max) : s;
};

const safeId = (v, max = 96) => {
    const s = str(v, max).trim();
    return (!s || isUnsafeKey(s)) ? '' : s;
};

const safeStamp = (item, clock, fb = '') => {
    if (!isPlain(item)) return fb;
    const clean = {
        stamp: str(item.stamp, 64),
        day: finiteNum(item.day),
        date: str(item.date, 24),
        time: str(item.time, 24),
        at: finiteNum(item.at),
        storyMin: finiteNum(item.storyMin),
    };
    return stampOf(clean, isPlain(clock) ? clock : {}, fb);
};

const GRAPHEME_SEG = (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function')
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

const sliceGraphemes = (s, max) => {
    if (GRAPHEME_SEG) {
        let out = '';
        let n = 0;
        for (const seg of GRAPHEME_SEG.segment(s)) {
            if (n >= max) break;
            out += seg.segment;
            n++;
        }
        return out;
    }
    return [...s].slice(0, max).join('');
};

const sliceEmoji = (v, fb = '') => {
    if (typeof v !== 'string') return fb;
    const s = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return fb;
    for (const lim of [16, 4, 1]) {
        const g = sliceGraphemes(s, lim).trim();
        if (g && g.length <= 64) return g;
    }
    return fb;
};

const toCents = abs => {
    if (abs === 0) return 0;
    if (abs >= 1e13) return Math.round(abs * 100);
    const s = String(abs);
    if (!s.includes('e') && !s.includes('E')) return Math.round(Number(`${s}e2`));
    return Math.round((abs + Number.EPSILON) * 100);
};

const fmtMoney = (amount, currency = '$') => {
    const n = finiteNum(amount) ?? 0;
    const cur = str(currency, 16).trim() || '$';
    const abs = Math.abs(n);
    const cents = toCents(abs);
    const neg = n < 0 && cents > 0;
    const disp = cents / 100;
    const hasCents = cents % 100 !== 0;
    const numTxt = disp.toLocaleString('en-US', {
        minimumFractionDigits: hasCents ? 2 : 0,
        maximumFractionDigits: 2,
    });
    const isWord = /^[a-z0-9]/i.test(cur);
    const body = isWord ? `${numTxt} ${cur}` : `${cur}${numTxt}`;
    return neg ? `−${body}` : body;
};

const fmtDur = sec => {
    const s = Math.max(0, Math.round(finiteNum(sec) ?? 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${m}:${String(r).padStart(2, '0')}`;
};

const fmtOffset = min => {
    const n = Math.round(finiteNum(min) ?? 0);
    const sign = n >= 0 ? '+' : '−';
    const abs = Math.abs(n);
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    return m ? `${sign}${h}:${String(m).padStart(2, '0')}` : `${sign}${h}h`;
};

const snoopOf = (ctx, envSnoop) => {
    if (isPlain(envSnoop) && envSnoop.active === true) return envSnoop;
    if (ctx && isPlain(ctx.snoop) && ctx.snoop.active === true) return ctx.snoop;
    return null;
};

const isSnoopingOf = (ctx, snoop) => !!(snoop || (ctx && ctx.snooping === true));

const validImgUrl = (raw, maxNonData = 2048) => {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const checked = safeImgSrc(trimmed);
    if (!checked) return '';
    if (!/^data:/i.test(checked) && checked.length > maxNonData) return '';
    return checked;
};

const resolveImg = (raw, ownerId, photoUrl, isNeverFor, { viewerId = '', maxRef = 2048 } = {}) => {
    if (typeof raw !== 'string') return '';
    const ref = raw.trim();
    if (!ref || isUnsafeKey(ref)) return '';
    if (!/^data:/i.test(ref) && ref.length > maxRef) return '';
    if (typeof isNeverFor === 'function') {
        if (isNeverFor(ref, ownerId)) return '';
        if (viewerId && viewerId !== ownerId && isNeverFor(ref, viewerId)) return '';
    }
    if (typeof photoUrl === 'function') {
        return validImgUrl(photoUrl(ref, ownerId, ownerId), 2048);
    }
    return /^(?:https?:|data:|blob:|\/(?!\/))/i.test(ref) ? validImgUrl(ref, maxRef) : '';
};

const shareTargetsHtml = (contacts, groups, ownerId, blockedSet, emptyLabel = 'Do not share') => {
    const dms = (Array.isArray(contacts) ? contacts : []).filter(x => (
        isPlain(x) && isPlain(x.c) && !x.custom && !x.c.pending && !isHiddenPerson(x.c)
        && safeId(x.c.id) && x.c.id !== ownerId && !(blockedSet && blockedSet.has(x.c.id))
    ));
    const grps = (Array.isArray(groups) ? groups : []).filter(g => (
        isPlain(g) && str(g.name, 80).trim() && !g.hideFromMe && !g.hidden
        && g.set && typeof g.set.has === 'function' && g.set.has(ownerId)
    ));
    return [
        `<option value="">${esc(emptyLabel)}</option>`,
        ...dms.map(x => `<option value="dm:${esc(safeId(x.c.id))}">💬 ${esc(str(x.name, 60) || str(x.c.handle, 60) || str(x.c.name, 60) || safeId(x.c.id))}</option>`),
        ...grps.map(g => `<option value="group:${esc(str(g.name, 80).trim())}">👥 ${esc(str(g.name, 80).trim())}</option>`),
    ].join('');
};

const aiFillBtn = (appId, canEdit) => {
    if (!canEdit || appId === 'clock') return '';
    return `<button type="button" class="qx-mini-btn" data-act="extra-ai-fill" data-app="${esc(appId)}" data-busy-kind="${esc(appId)}" title="Fill with AI">✨ Fill</button>`;
};

const modelFor = (ctx, key) => {
    if (!ctx || !isPlain(ctx.extraApps) || !hasOwn(ctx.extraApps, key)) return null;
    const m = ctx.extraApps[key];
    return isPlain(m) ? m : null;
};

const renderDisabledApp = (label, icon = '📱') => (
    `<div class="qsn-gate"><div class="qt-lock">${esc(sliceEmoji(icon, '📱'))}</div><b>${esc(str(label, 80).trim() || 'App')}</b><small>This app is disabled or has no data yet. Enable it in Studio.</small></div>`
);

const safeHintOf = (snoop, hasSpoiler) => {
    const raw = isPlain(snoop) ? str(snoop.passcodeHint).trim() : '';
    if (!raw) return '';
    if (typeof hasSpoiler === 'function' && hasSpoiler(raw)) return '';
    return raw.slice(0, 160).trim();
};

const safeAccentStyle = raw => {
    const s = str(raw, 240).trim();
    if (!s || /[\u0000-\u001f\u007f<>{}\\]|url\s*\(|expression\s*\(|@import/i.test(s)) return '';
    const parts = s.split(';').map(x => x.trim()).filter(Boolean);
    if (!parts.length) return '';
    if (!parts.every(p => /^--[a-z0-9-]+\s*:\s*[#a-z0-9(),.%\s-]+$/i.test(p))) return '';
    return esc(parts.join(';'));
};

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_KEY_RE = /^day:[1-9]\d{0,5}$/;
const isValidIsoDate = s => {
    const m = ISO_DATE_RE.exec(s);
    if (!m) return false;
    const y = parseInt(m[1], 10), mo = parseInt(m[2], 10), dd = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || dd < 1 || dd > 31) return false;
    const dt = new Date(0);
    dt.setUTCFullYear(y, mo - 1, dd);
    dt.setUTCHours(0, 0, 0, 0);
    return !Number.isNaN(dt.getTime()) && dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === dd;
};

const SNOOP_RISK_LABELS = Object.freeze({ low: 'Low risk', medium: 'Medium risk', high: 'High risk' });

const checkSpoiler = (hasSpoiler, text) => !!(typeof hasSpoiler === 'function' && text && hasSpoiler(text));

/* ================================================================== Snooping / Borrowed-Phone */

/** Locked-app gate shown when a snooping/borrowed session has not unlocked an app. */
export function renderSnoopLockedGate({ appId = '', label = 'App', snoop = null, interactive = false, hasSpoiler = null } = {}) {
    const aid = safeId(appId, 64);
    const lbl = str(label, 60).trim() || 'App';
    const hasSnoop = isPlain(snoop) && snoop.active !== false;
    const hasPass = !!(hasSnoop && snoop.hasPasscode === true);
    const hint = hasPass ? safeHintOf(snoop, hasSpoiler) : '';
    const msg = (!interactive || !hasSnoop)
        ? 'This app is locked.'
        : (hasPass ? 'Enter the passcode to open this app.' : 'No passcode set — unlock in Studio');
    const controls = (interactive && hasPass && aid)
        ? `<input class="qx-in" type="password" autocomplete="off" maxlength="32" data-snoop-app-code placeholder="Passcode" aria-label="${esc(lbl)} passcode"><button type="button" class="qa-btn" data-act="snoop-unlock-app" data-app-id="${esc(aid)}" data-busy-kind="snoop">Unlock</button>`
        : '';
    return `<div class="qsn-gate" data-snoop-gate data-app-id="${esc(aid)}">
      <div class="qt-lock">🔒</div>
      <b>${esc(lbl)} is locked</b>
      <small>${esc(msg)}</small>
      ${hint ? `<small class="qt-lock-phint">Hint: ${esc(hint)}</small>` : ''}
      ${controls}
      <div class="qn-err" data-snoop-app-err></div>
    </div>`;
}

/**
 * Lock-screen gate used for an active 6C snoop session (never embeds `data-pass-hash`).
 * @param {object} [opts]
 * @param {boolean} [opts.active=true] Emits `is-active` unless strictly `false`.
 * @param {boolean} [opts.hasPasscode] Overrides `snoop.hasPasscode` when provided.
 * @param {string} [opts.alertsHtml] Trusted pre-escaped raw HTML (e.g. from `renderLockScreenAlerts`).
 * @param {object|null} [opts.theme] Optional theme for `appTerm` lock copy.
 */
export function renderSnoopDeviceGate({
    snoop = null, owner = null, interactive = false, hasSpoiler = null,
    time = '', dateText = '', carrier = 'Net', alertsHtml = '',
    active = true, hasPasscode = undefined, theme = null,
} = {}) {
    const hasPass = hasPasscode != null ? hasPasscode === true : !!(isPlain(snoop) && snoop.hasPasscode === true);
    const hint = hasPass ? safeHintOf(snoop, hasSpoiler) : '';
    const targetName = str(owner && owner.name, 60).trim() || str(owner && owner.handle, 60).trim() || 'Device';
    const unlockLabel = appTerm(theme, 'lock', 'unlock', 'Tap to unlock');
    const controls = hasPass
        ? `<div class="qt-lock-pin">${interactive
            ? `<input type="password" class="qt-lock-input" data-snoop-dev-code data-lock-input autocomplete="off" maxlength="32" placeholder="Enter passcode" aria-label="Passcode">${hint ? `<small class="qt-lock-phint">Hint: ${esc(hint)}</small>` : ''}<small class="qt-lock-err" data-lock-err data-snoop-dev-err></small><button type="button" class="qt-lock-hint" data-act="snoop-unlock-device" data-busy-kind="snoop">Unlock</button>`
            : `<small class="qt-lock-phint">${esc(targetName)}’s phone is locked.</small>`}</div>`
        : (interactive
            ? `<div class="qt-lock-pin"><small class="qt-lock-err" data-lock-err data-snoop-dev-err></small><button type="button" class="qt-lock-hint" data-act="snoop-unlock-device" data-busy-kind="snoop">${esc(unlockLabel)}</button></div>`
            : '<div class="qt-lock-hint">Locked</div>');
    return `<div class="qt-screen qt-lock-screen${active !== false ? ' is-active' : ''}" data-screen="lock" data-snoop-lock="1"${hasPass ? ' data-has-passcode="1"' : ''}>`
        + `<div class="qt-lock-carrier">${esc(str(carrier, 40) || 'Net')}</div>`
        + '<div class="qt-lock-ic">🔒</div>'
        + `<div class="qt-lock-date">${esc(str(dateText, 64))}</div>`
        + `<div class="qt-lock-time">${esc(str(time, 24))}</div>`
        + (typeof alertsHtml === 'string' ? alertsHtml : '')
        + '<div class="qt-lock-notes"></div>'
        + controls
        + '</div>';
}

/** Compact banner shown while a 6C snooping or borrowed-phone session is active. */
export function renderSnoopBanner({ snoop, owner, viewerName = '', interactive = false, isLocked = false } = {}) {
    if (!isPlain(snoop) || snoop.active !== true) return '';
    const isBorrowed = snoop.mode === 'borrowed';
    const modeLabel = isBorrowed ? 'Borrowed' : 'Snooping';
    const target = str(owner && owner.handle, 40).trim() || str(owner && owner.name, 40).trim() || str(snoop.targetId, 40).trim() || 'phone';
    const viewer = str(viewerName, 40).trim() || str(snoop.viewerId, 40).trim();
    const trace = snoop.leaveTrace === true;
    const badge = trace
        ? '<span class="qt-snoop-badge is-trace" data-snoop-trace-badge title="Controlled in Studio">Leaves trace</span>'
        : '<span class="qt-snoop-badge is-quiet" data-snoop-trace-badge title="Controlled in Studio">Leave-no-trace</span>';
    const discBtn = (interactive && !isLocked)
        ? `<button type="button" class="qt-snoop-btn" data-act="snoop-discover-open" data-about="${esc(safeId(owner && owner.id))}">Record discovery</button>`
        : '';
    const exitBtn = interactive
        ? '<button type="button" class="qt-snoop-btn is-exit" data-act="snoop-end" data-busy-kind="snoop">Exit</button>'
        : '';
    return `<div class="qt-snoop-bar${isBorrowed ? ' is-borrowed' : ''}" data-snoop-bar data-mode="${isBorrowed ? 'borrowed' : 'snoop'}" role="status">
      <span class="qt-snoop-txt">${isBorrowed ? '🤝' : '👁'} <b>${esc(modeLabel)}</b>: ${esc(target)}${viewer ? ` as ${esc(viewer)}` : ''}</span>
      ${badge}
      ${(discBtn || exitBtn) ? `<div class="qt-snoop-acts">${discBtn}${exitBtn}</div>` : ''}
    </div>`;
}

/** Explicit confirmation sheet for recording a snooped discovery into viewer knowledge. */
export function renderDiscoverySheet({ snoop, owner, viewerName = '', contacts = [] } = {}) {
    if (!isPlain(snoop) || snoop.active !== true) return '';
    const ownerId = safeId(owner && owner.id);
    const viewerId = safeId(snoop.viewerId);
    const ownerLbl = str(owner && owner.name, 60).trim() || str(owner && owner.handle, 60).trim() || ownerId || 'Owner';
    const viewer = str(viewerName, 48).trim() || str(snoop.viewerId, 48).trim() || 'viewer';
    const others = (Array.isArray(contacts) ? contacts : []).filter(x => {
        if (!isPlain(x) || !isPlain(x.c) || x.custom || x.c.pending || x.c.virtual || isHiddenPerson(x.c)) return false;
        const cid = safeId(x.c.id);
        return !!(cid && cid !== ownerId && cid !== viewerId);
    });
    return `<div class="qt-disc-sheet" data-disc-sheet hidden role="dialog" aria-label="Record discovery">
      <div class="qt-disc-backdrop" data-act="snoop-discover-close"></div>
      <div class="qt-disc-panel">
        <div class="qt-disc-head"><b>📝 Record discovery</b><button type="button" class="qx-icbtn" data-act="snoop-discover-close" aria-label="Close">✕</button></div>
        <div class="qt-disc-sub">Saves what ${esc(viewer)} learned from ${esc(ownerLbl)}’s phone (max 200 chars).</div>
        <input type="hidden" data-disc-kind value="">
        <input type="hidden" data-disc-ref value="">
        <label class="qx-lbl">About
          <select class="qx-in" data-disc-about>
            ${(ownerId && ownerId !== viewerId) ? `<option value="${esc(ownerId)}" selected>${esc(ownerLbl)}</option>` : ''}
            ${others.map(x => `<option value="${esc(safeId(x.c.id))}">${esc(str(x.name, 60) || safeId(x.c.id))}</option>`).join('')}
          </select>
        </label>
        <label class="qx-lbl">Discovery note
          <textarea class="qx-in" rows="3" maxlength="200" data-disc-text placeholder="Describe what was seen…"></textarea>
        </label>
        <label class="qt-disc-chk"><input type="checkbox" data-disc-queue> Also add to Story Queue</label>
        <div class="qn-err" data-disc-err></div>
        <div class="qx-btnrow">
          <button type="button" class="qa-btn is-ghost" data-act="snoop-discover-close">Cancel</button>
          <button type="button" class="qa-btn" data-act="snoop-discover-send" data-busy-kind="snoop">Confirm &amp; record</button>
        </div>
      </div>
    </div>`;
}

/** Owner-side "Recent access" section appended inside diegetic Settings. */
export function renderSnoopLogSection(snoopLog, { clock = {}, charById = null, hasSpoiler = null } = {}) {
    if (!Array.isArray(snoopLog) || !snoopLog.length) return '';
    const rows = [];
    for (const r of snoopLog.slice(-20).reverse()) {
        if (!isPlain(r) || r.hideFromMe === true) continue;
        const kind = str(r.kind, 40).trim().replace(/_/g, ' ') || 'access';
        const detail = str(r.detail, 200).trim();
        const actor = str(r.actorLabel, 60).trim() || 'Unknown access';
        const caught = r.caught === true;
        const rawVid = (caught && typeof r.viewerId === 'string') ? safeId(r.viewerId, 64) : '';
        let who = actor;
        if (rawVid) {
            const ch = typeof charById === 'function' ? charById(rawVid) : null;
            if (ch && !ch.virtual && isHiddenPerson(ch)) {
                const chName = str(ch.name).trim();
                const chHandle = str(ch.handle).trim();
                who = (actor && actor !== rawVid && actor !== chName && actor !== chHandle) ? actor : 'Unknown access';
            } else {
                const vName = (ch && !ch.virtual) ? (str(ch.handle, 60).trim() || str(ch.name, 60).trim() || rawVid) : rawVid;
                who = (actor && actor !== 'Unknown access' && actor !== vName && actor !== rawVid) ? `${actor} (${vName})` : vName;
            }
        }
        if (checkSpoiler(hasSpoiler, `${who} ${str(r.detail)} ${str(r.kind)}`)) continue;
        const stamp = safeStamp(r, clock, '');
        const riskKey = str(r.caughtRisk, 16).trim().toLowerCase();
        const riskLbl = hasOwn(SNOOP_RISK_LABELS, riskKey) ? SNOOP_RISK_LABELS[riskKey] : '';
        const badge = caught
            ? '<span class="qsn-risk is-caught">Caught</span>'
            : (riskLbl ? `<span class="qsn-risk is-${riskKey}">${esc(riskLbl)}</span>` : '');
        rows.push(`<div class="qsn-log-row"><div class="qsn-log-top"><b>${esc(who)}</b>${badge}</div><span>${esc(detail || kind)}</span><small>${esc([kind, stamp].filter(Boolean).join(' · '))}</small></div>`);
    }
    if (!rows.length) return '';
    return `<div class="qz-sec" data-snoop-log><div class="qz-h">Recent access</div><div class="qz-group">${rows.join('')}</div></div>`;
}

/* ================================================================== Emergency / Broadcast Alerts */

const ALERT_KINDS = new Set(['wea', 'curfew', 'storm', 'decree', 'lockdown', 'amber', 'custom']);
const ALERT_SEVS = new Set(['info', 'advisory', 'watch', 'warning', 'extreme']);
const ALERT_ICONS = Object.freeze({
    wea: '🚨', curfew: '🌙', storm: '⛈️', decree: '📜', lockdown: '🔒', amber: '⚠️', custom: '📢',
});

/** Render active broadcast/emergency alerts overlay (z-index 76–78; omitted while passcode-locked). */
export function renderAlertsOverlay(alerts, { interactive = false, isLocked = false, passLocked = false, hasSpoiler = null } = {}) {
    if (passLocked || !Array.isArray(alerts) || !alerts.length) return '';
    const cards = [];
    let hasModal = false;
    let dismissibleCount = 0;
    for (const a of alerts) {
        if (!isPlain(a) || a.hideFromMe === true || a.hidden === true || a.active === false || a.dismissed === true) continue;
        const id = safeId(a.id, 64);
        const title = str(a.title, 120).trim();
        const body = str(a.body, 600).trim();
        if (!title && !body) continue;
        const issuer = str(a.issuer, 80).trim() || 'Emergency Alert';
        const area = str(a.area, 80).trim();
        const time = str(a.time, 24).trim();
        if (checkSpoiler(hasSpoiler, `${str(a.issuer)} ${str(a.title)} ${str(a.body)} ${str(a.area)}`)) continue;
        const kRaw = str(a.kind, 24).trim().toLowerCase();
        const kind = ALERT_KINDS.has(kRaw) ? kRaw : 'wea';
        const sRaw = str(a.severity, 24).trim().toLowerCase();
        const sev = ALERT_SEVS.has(sRaw) ? sRaw : 'warning';
        const icon = hasOwn(ALERT_ICONS, kind) ? ALERT_ICONS[kind] : '⚠️';
        const canDismiss = !!(interactive && !passLocked && id);
        if (canDismiss) {
            dismissibleCount++;
            if (sev === 'extreme' || sev === 'warning') hasModal = true;
        }
        const actsHtml = canDismiss
            ? `<div class="qt-alert-acts"><button type="button" class="qx-mini-btn is-accent" data-act="alert-dismiss" data-id="${esc(id)}" data-busy-kind="alert">Dismiss</button></div>`
            : (!passLocked
                ? `<div class="qt-alert-acts"><button type="button" class="qx-mini-btn" data-act="alert-dismiss" data-local="1"${id ? ` data-id="${esc(id)}"` : ''}>Close</button></div>`
                : '');
        cards.push(`<div class="qt-alert-card qt-alert--${sev}" role="alert" data-alert-card data-alert-id="${esc(id)}" data-alert-kind="${kind}" data-alert-severity="${sev}">
          <small>${icon} ${esc(issuer)} · ${esc(sev.toUpperCase())}</small>
          ${title ? `<b>${esc(title)}</b>` : ''}
          ${body ? `<div class="qt-alert-body">${esc(body)}</div>` : ''}
          ${(area || time) ? `<div class="qt-alert-meta">${esc([area, time].filter(Boolean).join(' · '))}</div>` : ''}
          ${actsHtml}
        </div>`);
        if (cards.length >= 6) break;
    }
    if (!cards.length) return '';
    const dismissAll = (interactive && !passLocked && dismissibleCount > 1)
        ? '<div class="qt-alert-acts" data-alert-all-wrap><button type="button" class="qx-mini-btn" data-act="alert-dismiss-all" data-busy-kind="alert">Dismiss all</button></div>'
        : '';
    return `<div class="qt-alerts${hasModal ? ' is-modal' : ''}" data-alerts-overlay${isLocked ? ' hidden' : ''} role="region" aria-label="Emergency alerts">
      ${hasModal ? '<div class="qt-alerts-backdrop"></div>' : ''}
      <div class="qt-alerts-stack" data-alerts-stack>
        ${cards.join('')}
        ${dismissAll}
        <div class="qx-extra-err" data-extra-err="alert"></div>
      </div>
    </div>`;
}

/* ================================================================== Clue / Evidence Case Folder */

const CLUE_STATUSES = new Set(['open', 'linked', 'resolved']);

/** In-phone Clue / Evidence Case Folder screen (never displays `premise` or `scope: 'author'`). */
export function renderCluesScreen({
    ctx, owner, story, snoop = null, snooping = false, isLocked = false,
    photoUrl = null, isNeverFor = null, hasSpoiler = null,
    accent = '', viewerName = '', active = false,
} = {}) {
    const ownerId = safeId(owner && owner.id);
    const effSnoop = snoopOf(ctx, snoop);
    const effSnooping = snooping === true || isSnoopingOf(ctx, effSnoop);
    const viewerId = effSnoop ? safeId(effSnoop.viewerId, 64) : '';
    const interactive = !!(ctx && ctx.interactive);
    const canEdit = interactive && !isLocked && !effSnooping;
    const canAdd = interactive && !isLocked && (!effSnooping || !!effSnoop);
    const { arcs, hiddenArcIds } = filterShareArcs(ctx && ctx.shareArcs, hasSpoiler);
    const arcById = new Map(arcs.map(a => [a.id, a.label]));
    const rawClues = Array.isArray(ctx && ctx.clues) ? ctx.clues : [];
    const clues = [];
    for (const c of rawClues) {
        if (!isVisibleClue(c, hasSpoiler)) continue;
        const id = safeId(c.id, 64);
        if (!id) continue;
        const title = str(c.title, 140).trim() || 'Clue';
        const snippet = str(c.snippet, 500).trim();
        const note = str(c.note, 600);
        const source = str(c.source, 60).trim();
        const rawArcId = safeId(c.arcId, 64);
        const rawArcLabel = str(c.arcLabel, 90).trim();
        let arcId = '';
        let arcLabel = '';
        if (rawArcId && !hiddenArcIds.has(rawArcId)) {
            if (arcById.has(rawArcId)) {
                arcId = rawArcId;
                arcLabel = rawArcLabel || arcById.get(rawArcId);
            } else if (rawArcLabel) {
                arcId = rawArcId;
                arcLabel = rawArcLabel;
            }
        }
        const stRaw = str(c.status, 24).trim().toLowerCase();
        const status = CLUE_STATUSES.has(stRaw) ? stRaw : (arcId ? 'linked' : 'open');
        const tags = (Array.isArray(c.tags) ? c.tags : [])
            .map(t => str(t, 32).trim()).filter(t => t && !isUnsafeKey(t)).slice(0, 12);
        const rawImg = typeof c.img === 'string' ? c.img.trim() : '';
        const imgSrc = rawImg ? resolveImg(rawImg, ownerId, photoUrl, isNeverFor, { viewerId, maxRef: 160 }) : '';
        const rawUrl = typeof c.url === 'string' ? c.url.trim() : '';
        const url = (rawUrl && rawUrl.length <= 240) ? safeDisplayUrl(rawUrl) : '';
        clues.push({
            id, title, snippet, note, source, arcId, arcLabel, status, tags,
            img: imgSrc ? rawImg : '', imgSrc, url,
            stamp: safeStamp(c, story && story.clock, ''),
        });
    }
    const allTags = [...new Set(clues.flatMap(c => c.tags))].slice(0, 20);
    const arcOpts = new Map();
    for (const a of arcs) arcOpts.set(a.id, a.label);
    for (const c of clues) if (c.arcId && c.arcLabel && !arcOpts.has(c.arcId)) arcOpts.set(c.arcId, c.arcLabel);
    const clueNever = (typeof isNeverFor === 'function' && viewerId && viewerId !== ownerId)
        ? ((ref, oid) => isNeverFor(ref, oid) || isNeverFor(ref, viewerId))
        : isNeverFor;
    const photos = canAdd ? visiblePhotosFor(ctx, ownerId, clueNever) : [];
    const viewerLbl = str(viewerName, 48).trim() || (effSnoop ? str(effSnoop.viewerId, 48).trim() : '') || 'your';
    const safeAccent = safeAccentStyle(accent);

    const cardHtml = c => {
        const isRes = c.status === 'resolved';
        const arcText = c.arcLabel || (c.arcId ? (arcOpts.get(c.arcId) || '') : '');
        const orphanOpt = (c.arcId && !arcById.has(c.arcId) && arcText)
            ? `<option value="${esc(c.arcId)}" selected disabled>${esc(arcText)} (current)</option>`
            : '';
        const tagsHtml = c.tags.map(t => `<span class="qcl-tag">#${esc(t)}${canEdit ? `<button type="button" data-act="clue-tag-del" data-id="${esc(c.id)}" data-tag="${esc(t)}" data-busy-kind="clue" aria-label="Remove tag ${esc(t)}">×</button>` : ''}</span>`).join('');
        const editHtml = canEdit ? `
          <div class="qx-row-inline">
            <textarea class="qx-in" rows="1" maxlength="600" data-clue-note placeholder="Add investigation note…">${esc(c.note)}</textarea>
            <button type="button" class="qx-mini-btn" data-act="clue-save-note" data-id="${esc(c.id)}" data-busy-kind="clue">Save</button>
          </div>
          <div class="qx-row-inline">
            <input class="qx-in" type="text" maxlength="32" data-clue-tag-in placeholder="Add tag…">
            <button type="button" class="qx-mini-btn" data-act="clue-tag-add" data-id="${esc(c.id)}" data-busy-kind="clue">＋ Tag</button>
          </div>
          ${arcs.length ? `<div class="qx-row-inline">
            <select class="qx-in" data-clue-arc-sel aria-label="Link plot arc">
              ${orphanOpt}
              <option value="">No arc</option>
              ${arcs.map(a => `<option value="${esc(a.id)}"${a.id === c.arcId ? ' selected' : ''}>${a.locked ? '🔒 ' : ''}${esc(a.label)}</option>`).join('')}
            </select>
            <button type="button" class="qx-mini-btn" data-act="clue-link-arc" data-id="${esc(c.id)}" data-busy-kind="clue">Link</button>
            ${c.arcId ? `<button type="button" class="qx-mini-btn" data-act="clue-unlink-arc" data-id="${esc(c.id)}" data-busy-kind="clue">Unlink</button>` : ''}
          </div>` : (c.arcId ? `<div class="qx-btnrow"><button type="button" class="qx-mini-btn" data-act="clue-unlink-arc" data-id="${esc(c.id)}" data-busy-kind="clue">Unlink arc</button></div>` : '')}
          <div class="qx-btnrow">
            <button type="button" class="qx-mini-btn" data-act="clue-toggle-solved" data-id="${esc(c.id)}" data-solved="${isRes ? 1 : 0}" data-busy-kind="clue">${isRes ? '↩ Reopen' : '✔ Mark solved'}</button>
            <button type="button" class="qx-mini-btn is-danger" data-act="clue-remove" data-id="${esc(c.id)}" data-busy-kind="clue">Remove</button>
          </div>` : (c.note ? `<div class="qa-snip">📝 ${esc(c.note)}</div>` : '');
        return `<div class="qcl-card is-${c.status}" data-fitem data-clue-id="${esc(c.id)}" data-status="${c.status}" data-arc="${esc(c.arcId)}" data-tags="${esc(c.tags.join(','))}">
          <div class="qcl-head"><b>${esc(c.title)}</b><span class="qcl-st">${esc(c.status)}</span></div>
          ${(arcText || c.source || c.stamp) ? `<div class="qa-sub">${esc([arcText && `🔗 ${arcText}`, c.source, c.stamp].filter(Boolean).join(' · '))}</div>` : ''}
          ${c.snippet ? `<div class="qa-snip">${esc(c.snippet)}</div>` : ''}
          ${c.url ? `<div class="qa-sub">${esc(c.url)}</div>` : ''}
          ${c.imgSrc ? `<img class="qcl-img" src="${esc(c.imgSrc)}" alt="${esc(c.title)}" data-fallback-hide="1" data-act="view" data-src="${esc(c.imgSrc)}" data-photo-id="${esc(c.img)}" data-cap="${esc(c.title)}">` : ''}
          ${tagsHtml ? `<div class="qcl-tags">${tagsHtml}</div>` : ''}
          ${editHtml}
        </div>`;
    };

    const addForm = canAdd ? `<details class="qx-fold">
      <summary>＋ Add clue${effSnoop ? ' (to viewer’s folder)' : ''}</summary>
      <div class="qx-form" data-clue-form>
        ${effSnoop ? `<div class="qx-extra-note" style="margin:0">New clues save to ${esc(viewerLbl === 'your' ? 'your' : `${viewerLbl}’s`)} case folder, not this phone’s list.</div>` : ''}
        <input class="qx-in" type="text" maxlength="140" data-clf="title" placeholder="Clue title">
        <textarea class="qx-in" rows="2" maxlength="500" data-clf="snippet" placeholder="Excerpt or evidence details…"></textarea>
        <textarea class="qx-in" rows="1" maxlength="600" data-clf="note" placeholder="Personal note (optional)"></textarea>
        <div class="qx-row-inline">
          <input class="qx-in" type="text" maxlength="60" data-clf="source" placeholder="Source (optional)">
          <input class="qx-in" type="text" maxlength="420" data-clf="tags" placeholder="Tags (a, b)">
        </div>
        <input class="qx-in" type="text" maxlength="240" data-clf="url" placeholder="URL (optional)">
        ${arcs.length ? `<select class="qx-in" data-clf="arcId" aria-label="Plot arc"><option value="">No plot arc</option>${arcs.map(a => `<option value="${esc(a.id)}">${a.locked ? '🔒 ' : ''}${esc(a.label)}</option>`).join('')}</select>` : ''}
        ${photos.length ? `<select class="qx-in" data-clf="img" aria-label="Attach photo">${photoOptionsHtml(photos, '', 'Optional photo…')}</select>` : ''}
        ${effSnoop ? '<label class="qcl-confirm"><input type="checkbox" data-clue-confirm> Confirm saving this clue to the viewer’s case folder</label>' : ''}
        <button type="button" class="qa-btn" data-act="clue-add" data-busy-kind="clue">Save clue</button>
      </div>
    </details>` : '';

    return `<div class="qt-screen qx qx-clues${active ? ' is-active' : ''}" data-screen="phxclues" data-app="clues" data-share-arcs="${safeJsonAttr(arcs)}"${safeAccent ? ` style="${safeAccent}"` : ''}>
      <div class="qt-appbar glass"><span data-go="back">‹</span><span class="qx-appic" style="background:#f59e0b">📁</span><b>Case Folder</b><small data-clue-count>${clues.length}</small></div>
      <div class="qt-pane" style="padding:0"><div class="qa">
        <div class="qx-extra-err" data-extra-err="clue"></div>
        <div class="qx-extra-note" data-clue-notice hidden></div>
        ${addForm}
        <div class="qx-search">⌕<input data-filter placeholder="Search clues"></div>
        <div class="qn-facets">
          <select class="qx-in qx-in-sm" data-facet="status" aria-label="Filter by status">
            <option value="">All statuses</option>
            <option value="open">Open</option>
            <option value="linked">Linked</option>
            <option value="resolved">Resolved</option>
          </select>
          <select class="qx-in qx-in-sm" data-facet="arc" aria-label="Filter by arc">
            <option value="">All arcs</option>
            ${[...arcOpts.entries()].map(([id, lbl]) => `<option value="${esc(id)}">${esc(lbl)}</option>`).join('')}
          </select>
          <select class="qx-in qx-in-sm" data-facet="tags" aria-label="Filter by tag">
            <option value="">All tags</option>
            ${allTags.map(t => `<option value="${esc(t)}">#${esc(t)}</option>`).join('')}
          </select>
        </div>
        <div class="qa-list" data-clue-list>${clues.length ? clues.map(cardHtml).join('') : '<div class="qt-hint">No clues pinned yet.</div>'}</div>
      </div></div>
    </div>`;
}

/* ================================================================== 1. Wallet */

export function renderWalletApp(env) {
    const { app, ctx, story, owner, contacts, blockedSet, wrap, hint, T, hasSpoiler } = env;
    const A = app.id;
    const snoop = snoopOf(ctx, env.snoop);
    const snooping = isSnoopingOf(ctx, snoop);
    const canEdit = !!(ctx.interactive && !snooping);
    const m = modelFor(ctx, 'wallet');
    if (m && m.locked === true) {
        return wrap(renderSnoopLockedGate({ appId: safeId(m.appId) || A, label: app.label, snoop, interactive: !!ctx.interactive, hasSpoiler }));
    }
    if (!m) return wrap(renderDisabledApp(app.label, app.icon || '💳'));

    const rawCur = str(m.currency).trim();
    const cur = (rawCur && !checkSpoiler(hasSpoiler, rawCur)) ? (rawCur.slice(0, 16).trim() || '$') : '$';
    const bal = finiteNum(m.balance) ?? 0;
    const accounts = (Array.isArray(m.accounts) ? m.accounts : []).filter(a => (
        isPlain(a) && !a.hideFromMe && safeId(a.id)
        && !checkSpoiler(hasSpoiler, `${str(a.name)} ${str(a.kind)} ${str(a.currency)}`)
    ));
    const ledger = (Array.isArray(m.ledger) ? m.ledger : []).filter(x => isPlain(x) && !x.hideFromMe).slice().reverse();
    const receipts = (Array.isArray(m.receipts) ? m.receipts : []).filter(x => isPlain(x) && !x.hideFromMe).slice().reverse();
    const passes = (Array.isArray(m.passes) ? m.passes : []).filter(x => isPlain(x) && !x.hideFromMe && safeId(x.id));
    const inventory = (Array.isArray(m.inventory) ? m.inventory : []).filter(x => (
        isPlain(x) && !x.hideFromMe
        && !checkSpoiler(hasSpoiler, `${str(x.name)} ${str(x.note)} ${str(x.from)}`)
    ));
    const acctOpts = `<option value="">Primary (${esc(cur)})</option>` + accounts.map(a => `<option value="${esc(safeId(a.id))}">${esc(str(a.name, 60) || safeId(a.id))}</option>`).join('');
    const recips = (Array.isArray(contacts) ? contacts : []).filter(x => (
        isPlain(x) && isPlain(x.c) && !x.custom && !x.c.pending && !isHiddenPerson(x.c)
        && safeId(x.c.id) && x.c.id !== owner.id && !(blockedSet && blockedSet.has(x.c.id))
    ));

    const acctsHtml = accounts.length ? `<div class="qwl-accts">${accounts.map(a => {
        const ac = str(a.currency, 16).trim() || cur;
        return `<div class="qwl-acct"><small>${esc(str(a.name, 60) || 'Account')}${str(a.kind, 20) ? ` · ${esc(str(a.kind, 20))}` : ''}</small><b>${esc(fmtMoney(a.balance, ac))}</b></div>`;
    }).join('')}</div>` : '';

    const transferHtml = canEdit ? `<details class="qx-fold" open>
      <summary>💸 ${esc(T('wallet', 'send', 'Send'))}</summary>
      <div class="qx-form" data-wl-transfer>
        <select class="qx-in" data-wlf="to" aria-label="Recipient">
          <option value="">Choose recipient…</option>
          ${recips.map(x => `<option value="${esc(safeId(x.c.id))}">${esc(str(x.name, 60) || safeId(x.c.id))}</option>`).join('')}
        </select>
        <div class="qx-row-inline">
          <input class="qx-in" type="number" step="0.01" min="0.01" data-wlf="amount" placeholder="Amount">
          ${accounts.length ? `<select class="qx-in" data-wlf="accountId" aria-label="Account">${acctOpts}</select>` : ''}
        </div>
        <input class="qx-in" type="text" maxlength="240" data-wlf="note" placeholder="Note (optional)">
        <button type="button" class="qa-btn" data-act="wl-transfer" data-busy-kind="wallet">${esc(T('wallet', 'send', 'Send'))}</button>
      </div>
    </details>
    <details class="qx-fold">
      <summary>＋ Log transaction / adjust balance</summary>
      <div class="qx-form" data-wl-tx>
        <div class="qx-sublbl">Add transaction</div>
        <div class="qx-row-inline">
          <select class="qx-in qx-in-sm" data-wlf="direction" aria-label="Direction"><option value="out">Expense (−)</option><option value="in">Income (+)</option></select>
          <input class="qx-in" type="number" step="0.01" min="0.01" data-wlf="amount" placeholder="Amount">
        </div>
        <input class="qx-in" type="text" maxlength="120" data-wlf="title" placeholder="Title or merchant">
        <input class="qx-in" type="text" maxlength="240" data-wlf="note" placeholder="Note (optional)">
        ${accounts.length ? `<select class="qx-in" data-wlf="accountId" aria-label="Account">${acctOpts}</select>` : ''}
        <label class="qmp-chk"><input type="checkbox" data-wlf="receipt"> Save a receipt</label>
        <button type="button" class="qx-mini-btn is-accent" data-act="wl-add-tx" data-busy-kind="wallet">Add transaction</button>
      </div>
      <div class="qx-form" data-wl-adj>
        <div class="qx-sublbl">Adjust balance</div>
        <div class="qx-row-inline">
          <input class="qx-in" type="number" step="0.01"${m.allowNegative === true ? '' : ' min="0"'} data-wlf="balance" placeholder="Set exact balance">
          ${accounts.length ? `<select class="qx-in" data-wlf="accountId" aria-label="Account">${acctOpts}</select>` : ''}
          <button type="button" class="qx-mini-btn" data-act="wl-adjust" data-busy-kind="wallet">Set</button>
        </div>
      </div>
      <div class="qx-form" data-wl-cur>
        <div class="qx-sublbl">Currency</div>
        <div class="qx-row-inline">
          <input class="qx-in" type="text" maxlength="16" data-wlf="currency" value="${esc(cur)}" placeholder="$, €, cr, gp">
          <button type="button" class="qx-mini-btn" data-act="wl-currency" data-busy-kind="wallet">Save</button>
        </div>
      </div>
    </details>` : '';

    const ledgerRows = ledger.map(tx => {
        const isIn = tx.direction === 'in';
        const title = str(tx.title, 120) || (isIn ? 'Deposit' : 'Charge');
        const peer = str(tx.peerName, 60) || str(tx.peerId, 40);
        const note = str(tx.note, 240);
        if (checkSpoiler(hasSpoiler, `${str(tx.title)} ${str(tx.peerName)} ${str(tx.peerId)} ${str(tx.note)} ${str(tx.currency)}`)) return '';
        const tc = str(tx.currency, 16).trim() || cur;
        const st = safeStamp(tx, story && story.clock, '');
        return `<div class="qwl-row"><div class="qwl-rmain"><b>${esc(title)}</b><small>${esc([peer, st].filter(Boolean).join(' · '))}</small>${note ? `<small>${esc(note)}</small>` : ''}</div><span class="qwl-amt ${isIn ? 'is-in' : 'is-out'}">${isIn ? '+' : '−'}${esc(fmtMoney(Math.abs(finiteNum(tx.amount) ?? 0), tc))}</span></div>`;
    }).filter(Boolean);

    const receiptRows = receipts.map(rc => {
        const title = str(rc.title, 120) || str(rc.merchant, 80) || 'Receipt';
        const merch = str(rc.merchant, 80);
        const note = str(rc.note, 240);
        const rawItems = Array.isArray(rc.items) ? rc.items.map(it => str(it)).filter(Boolean) : [];
        if (checkSpoiler(hasSpoiler, `${str(rc.title)} ${str(rc.merchant)} ${str(rc.note)} ${str(rc.currency)} ${rawItems.join(' ')}`)) return '';
        const rcCur = str(rc.currency, 16).trim() || cur;
        const st = safeStamp(rc, story && story.clock, '');
        const items = rawItems.map(it => it.slice(0, 80)).slice(0, 20);
        const isRefunded = rc.refunded === true || rc.status === 'refunded' || rc.paidVia === 'refunded';
        const dir = rc.direction === 'in' ? 'in' : (rc.direction === 'out' ? 'out' : '');
        const amtSign = dir === 'in' ? '+' : (dir === 'out' ? '−' : '');
        const amtCls = dir === 'in' ? ' is-in' : (dir === 'out' ? ' is-out' : '');
        const amtVal = dir ? Math.abs(finiteNum(rc.amount) ?? 0) : rc.amount;
        return `<div class="qwl-row"><div class="qwl-rmain"><b>🧾 ${esc(title)}${isRefunded ? ' <span class="qa-chip">Refunded</span>' : ''}</b><small>${esc([merch && merch !== title ? merch : '', st].filter(Boolean).join(' · '))}</small>${note ? `<small>${esc(note)}</small>` : ''}${items.length ? `<ul class="qwl-rc-items">${items.map(it => `<li>${esc(it)}</li>`).join('')}</ul>` : ''}</div><span class="qwl-amt${amtCls}">${amtSign}${esc(fmtMoney(amtVal, rcCur))}</span></div>`;
    }).filter(Boolean);

    const passRows = passes.map(ps => {
        const id = safeId(ps.id);
        const title = str(ps.title, 100) || 'Pass';
        const issuer = str(ps.issuer, 80);
        const kind = str(ps.kind, 24) || 'pass';
        const code = str(ps.code, 64);
        const detail = str(ps.detail, 200);
        const expires = str(ps.expires, 40);
        const emoji = sliceEmoji(ps.emoji, '🎫');
        if (checkSpoiler(hasSpoiler, `${str(ps.title)} ${str(ps.issuer)} ${str(ps.detail)} ${str(ps.code)} ${str(ps.kind)} ${str(ps.expires)}`)) return '';
        return `<div class="qwl-pass"><div class="qx-row-between"><b>${esc(emoji)} ${esc(title)}</b><span class="qa-chip">${esc(kind)}</span></div>${(issuer || expires) ? `<small class="qa-sub">${esc([issuer, expires && `Exp ${expires}`].filter(Boolean).join(' · '))}</small>` : ''}${detail ? `<div>${esc(detail)}</div>` : ''}${code ? `<span class="qwl-pass-code">${esc(code)}</span>` : ''}${canEdit ? `<div class="qx-btnrow"><button type="button" class="qx-mini-btn is-danger" data-act="wl-del-pass" data-id="${esc(id)}" data-busy-kind="wallet">Remove</button></div>` : ''}</div>`;
    }).filter(Boolean);

    const invRows = inventory.map((it, idx) => {
        const id = safeId(it.id);
        const rawIdx = finiteNum(it.index);
        const numIdx = (rawIdx != null && Number.isInteger(rawIdx) && rawIdx >= 0)
            ? rawIdx
            : ((it.index === undefined || it.index === null) ? idx : -1);
        const targetAttr = id ? `data-id="${esc(id)}"` : (numIdx >= 0 ? `data-index="${numIdx}"` : '');
        const itemAttr = id ? ` data-wl-item="${esc(id)}"` : (numIdx >= 0 ? ` data-wl-item-index="${numIdx}"` : '');
        const name = str(it.name, 100) || 'Item';
        const qty = Math.max(0, Math.floor(finiteNum(it.n) ?? 1));
        const emoji = sliceEmoji(it.emoji, '📦');
        const note = str(it.note, 240);
        const from = str(it.from, 80);
        return `<div class="qwl-inv"${itemAttr}>
          <div class="qwl-inv-top"><span class="qwl-inv-ic">${esc(emoji)}</span><div class="qwl-rmain"><b>${esc(name)}</b>${(from || note) ? `<small>${esc([from && `From ${from}`, note].filter(Boolean).join(' · '))}</small>` : ''}</div><span class="qwl-inv-qty">×${qty}</span></div>
          ${(canEdit && targetAttr) ? `<div class="qx-btnrow">
            <button type="button" class="qx-mini-btn" data-act="wl-use-item" ${targetAttr} data-busy-kind="wallet">Use 1</button>
            <button type="button" class="qx-mini-btn is-danger" data-act="wl-del-item" ${targetAttr} data-busy-kind="wallet">Remove</button>
          </div>
          <details class="qx-fold" style="margin:2px 0 0"><summary>Edit</summary><div class="qx-form" data-wl-item-edit>
            <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="100" data-wlf="name" value="${esc(name)}" placeholder="Name"><input class="qx-in qx-in-sm" type="number" min="1" max="9999" data-wlf="n" value="${Math.max(1, qty)}" aria-label="Quantity"></div>
            <input class="qx-in" type="text" maxlength="240" data-wlf="note" value="${esc(note)}" placeholder="Note">
            <button type="button" class="qx-mini-btn is-accent" data-act="wl-edit-item" ${targetAttr} data-busy-kind="wallet">Save item</button>
          </div></details>` : ''}
        </div>`;
    }).filter(Boolean);

    const body = `<div class="qa">
      <div class="qwl-card">
        <div class="qwl-card-top"><span>${esc(T('wallet', 'balance', 'Balance'))} · ${esc(cur)}</span>${aiFillBtn('wallet', canEdit)}</div>
        <div class="qwl-bal${bal < 0 ? ' is-neg' : ''}">${esc(fmtMoney(bal, cur))}</div>
        ${acctsHtml}
      </div>
      <div class="qx-extra-err" data-extra-err="wallet"></div>
      ${transferHtml}
      <div class="qa-tabs">
        <span class="qa-tab is-on" data-tab="${esc(A)}-led">${esc(T('wallet', 'ledger', 'Activity'))}${ledgerRows.length ? ` · ${ledgerRows.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-rec">Receipts${receiptRows.length ? ` · ${receiptRows.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-pass">${esc(T('wallet', 'passes', 'Passes'))}${passRows.length ? ` · ${passRows.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-inv">${esc(T('wallet', 'inventory', 'Inventory'))}${invRows.length ? ` · ${invRows.length}` : ''}</span>
      </div>
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-led"><div class="qa-list">${ledgerRows.join('') || hint('No transactions yet.')}</div></div>
      <div class="qa-tabpane" data-pane="${esc(A)}-rec"><div class="qa-list">${receiptRows.join('') || hint('No receipts yet.')}</div></div>
      <div class="qa-tabpane" data-pane="${esc(A)}-pass">
        ${canEdit ? `<details class="qx-fold"><summary>＋ Add pass / ID / ticket</summary><div class="qx-form" data-wl-pass>
          <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="100" data-wlf="title" placeholder="Title"><select class="qx-in qx-in-sm" data-wlf="kind" aria-label="Kind"><option value="pass">Pass</option><option value="id">ID</option><option value="ticket">Ticket</option><option value="card">Card</option></select></div>
          <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="80" data-wlf="issuer" placeholder="Issuer"><input class="qx-in qx-in-sm" type="text" maxlength="64" data-wlf="emoji" placeholder="🎫"></div>
          <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="64" data-wlf="code" placeholder="Code / #"><input class="qx-in" type="text" maxlength="40" data-wlf="expires" placeholder="Expires"></div>
          <input class="qx-in" type="text" maxlength="200" data-wlf="detail" placeholder="Details (optional)">
          <button type="button" class="qx-mini-btn is-accent" data-act="wl-add-pass" data-busy-kind="wallet">Add pass</button>
        </div></details>` : ''}
        <div class="qa-list">${passRows.join('') || hint('No passes or tickets yet.')}</div>
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-inv">
        ${canEdit ? `<details class="qx-fold"><summary>＋ Add item</summary><div class="qx-form" data-wl-add-item>
          <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="100" data-wlf="name" placeholder="Item name"><input class="qx-in qx-in-sm" type="number" min="1" max="9999" value="1" data-wlf="n" aria-label="Quantity"><input class="qx-in qx-in-sm" type="text" maxlength="64" data-wlf="emoji" placeholder="📦"></div>
          <input class="qx-in" type="text" maxlength="240" data-wlf="note" placeholder="Note (optional)">
          <button type="button" class="qx-mini-btn is-accent" data-act="wl-add-item" data-busy-kind="wallet">Add item</button>
        </div></details>` : ''}
        <div class="qa-list">${invRows.join('') || hint('Inventory is empty.')}</div>
      </div>
    </div>`;
    return wrap(body);
}

/* ================================================================== 2. Maps */

const PIN_ICONS = Object.freeze({ home: '🏠', work: '🏢', food: '🍽️', danger: '⚠️', clue: '📌', star: '⭐', pin: '📍' });

export function renderMapsApp(env) {
    const { app, ctx, story, owner, contacts, groups, blockedSet, allApps, wrap, search, hint, T, photoUrl, isNeverFor, canSee, hasSpoiler, isSnoopLocked } = env;
    const A = app.id;
    const snoop = snoopOf(ctx, env.snoop);
    const snooping = isSnoopingOf(ctx, snoop);
    const canEdit = !!(ctx.interactive && !snooping);
    const m = modelFor(ctx, 'maps');
    if (m && m.locked === true) {
        return wrap(renderSnoopLockedGate({ appId: safeId(m.appId) || A, label: app.label, snoop, interactive: !!ctx.interactive, hasSpoiler }));
    }
    if (!m) return wrap(renderDisabledApp(app.label, app.icon || '🗺️'));

    const viewerId = snoop ? safeId(snoop.viewerId, 64) : '';
    const rawArea = str(m.currentArea).trim();
    const curArea = (rawArea && !checkSpoiler(hasSpoiler, rawArea)) ? rawArea.slice(0, 100).trim() : '';
    const mapRawFull = typeof m.mapImage === 'string' ? m.mapImage.trim() : '';
    const mapRaw = (mapRawFull && !isUnsafeKey(mapRawFull)) ? mapRawFull : '';
    const isMapImgAllowed = ref => {
        if (!ref) return true;
        if (isUnsafeKey(ref)) return false;
        if (typeof isNeverFor === 'function') {
            if (isNeverFor(ref, owner.id)) return false;
            if (viewerId && viewerId !== owner.id && isNeverFor(ref, viewerId)) return false;
        }
        if (typeof canSee === 'function' && !canSee(ref, owner.id)) return false;
        return true;
    };
    const rawAllowed = !mapRawFull || (!!mapRaw && isMapImgAllowed(mapRaw));
    let mapUrl = '';
    if (hasOwn(m, 'mapImageUrl')) {
        const candUrl = validImgUrl(m.mapImageUrl, 2048);
        mapUrl = (rawAllowed && candUrl && isMapImgAllowed(candUrl)) ? candUrl : '';
    } else if (mapRaw && rawAllowed) {
        mapUrl = resolveImg(mapRaw, owner.id, photoUrl, isNeverFor, { viewerId, maxRef: 2048 });
    }
    const safeMapSel = (mapUrl && mapRaw && mapRaw.length <= 240) ? mapRaw : '';
    const chatsLocked = isAppTypeSnoopLocked('chats', { ctx, snoop, isSnoopLocked, allApps, story });
    const pins = (Array.isArray(m.pins) ? m.pins : []).filter(p => (
        isPlain(p) && !p.hideFromMe && safeId(p.id)
        && !checkSpoiler(hasSpoiler, `${str(p.label)} ${str(p.note)} ${str(p.kind)}`)
    ));
    const places = (Array.isArray(m.places) ? m.places : []).filter(p => {
        if (!isPlain(p) || p.hideFromMe) return false;
        const srcLow = str(p.source, 24).trim().toLowerCase();
        if (chatsLocked && srcLow === 'chat') return false;
        return !checkSpoiler(hasSpoiler, `${str(p.label)} ${str(p.area)} ${str(p.desc)} ${str(p.kind)} ${str(p.source)}`);
    });
    const shareModeRaw = str(m.shareMode, 16).trim();
    const shareMode = ['off', 'selected', 'friends'].includes(shareModeRaw) ? shareModeRaw : 'off';
    const shareWith = new Set((Array.isArray(m.shareLocationWith) ? m.shareLocationWith : []).map(x => safeId(x)).filter(Boolean));
    const sharedLocs = (Array.isArray(m.sharedLocations) ? m.sharedLocations : []).filter(x => isPlain(x) && !x.hideFromMe);
    const rawCi = str(m.lastCheckIn).trim();
    const lastCi = (rawCi && !checkSpoiler(hasSpoiler, rawCi)) ? rawCi.slice(0, 120).trim() : '';
    const photos = canEdit ? visiblePhotosFor(ctx, owner.id, isNeverFor) : [];
    const people = (Array.isArray(contacts) ? contacts : []).filter(x => (
        isPlain(x) && isPlain(x.c) && !x.custom && !x.c.pending && !isHiddenPerson(x.c)
        && safeId(x.c.id) && x.c.id !== owner.id && !(blockedSet && blockedSet.has(x.c.id))
    ));

    const pinDots = pins.map(p => {
        const id = safeId(p.id);
        const label = str(p.label, 80) || 'Pin';
        const note = str(p.note, 200);
        if (checkSpoiler(hasSpoiler, `${label} ${note}`)) return '';
        const x = Math.max(0, Math.min(100, finiteNum(p.x) ?? 50));
        const y = Math.max(0, Math.min(100, finiteNum(p.y) ?? 50));
        const kind = str(p.kind, 20).toLowerCase() || 'pin';
        const ic = hasOwn(PIN_ICONS, kind) ? PIN_ICONS[kind] : '📍';
        const isShared = p.shared === true;
        return `<button type="button" class="qmp-pin${isShared ? ' is-shared' : ''}" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%" data-act="mp-pin-pick" data-id="${esc(id)}" data-label="${esc(label)}" data-x="${x.toFixed(1)}" data-y="${y.toFixed(1)}" data-kind="${esc(kind)}" data-note="${esc(note)}" data-readonly="${isShared ? 1 : 0}" title="${esc(label)}">${ic} ${esc(label)}</button>`;
    }).filter(Boolean).join('');

    const pinRows = pins.map(p => {
        const id = safeId(p.id);
        const label = str(p.label, 80) || 'Pin';
        const note = str(p.note, 200);
        if (checkSpoiler(hasSpoiler, `${label} ${note}`)) return '';
        const x = Math.max(0, Math.min(100, finiteNum(p.x) ?? 50));
        const y = Math.max(0, Math.min(100, finiteNum(p.y) ?? 50));
        const kind = str(p.kind, 20).toLowerCase() || 'pin';
        const isShared = p.shared === true;
        return `<div class="qmp-row"><div class="qmp-rmain"><b>${esc(label)}${isShared ? ' <span class="qa-chip">World</span>' : ''}</b><small>${esc([kind, `${Math.round(x)}%, ${Math.round(y)}%`].join(' · '))}</small>${note ? `<small>${esc(note)}</small>` : ''}</div>${(canEdit && !isShared) ? `<div class="qx-hero-acts"><button type="button" class="qx-mini-btn" data-act="mp-pin-pick" data-id="${esc(id)}" data-label="${esc(label)}" data-x="${x.toFixed(1)}" data-y="${y.toFixed(1)}" data-kind="${esc(kind)}" data-note="${esc(note)}" data-readonly="0">Edit</button><button type="button" class="qx-icbtn is-danger" data-act="mp-pin-del" data-id="${esc(id)}" data-busy-kind="maps" aria-label="Remove pin">×</button></div>` : ''}</div>`;
    }).filter(Boolean).join('');

    const sources = [...new Set(places.map(p => str(p.source, 24).trim()).filter(Boolean))];
    const placeRows = places.map(p => {
        const id = safeId(p.id);
        const label = str(p.label, 100) || 'Place';
        const area = str(p.area, 80);
        const desc = str(p.desc, 240);
        const src = str(p.source, 24).trim();
        const kind = str(p.kind, 24).trim();
        if (checkSpoiler(hasSpoiler, `${label} ${area} ${desc}`)) return '';
        const srcLow = src.toLowerCase();
        const isPersonal = p.shared !== true && (!srcLow || srcLow === 'saved' || srcLow === 'custom');
        return `<div class="qmp-row" data-fitem data-source="${esc(src)}"><div class="qmp-rmain"><b>${p.favorite ? '★ ' : ''}${esc(label)}</b><small>${esc([area, kind, src].filter(Boolean).join(' · '))}</small>${desc ? `<small>${esc(desc)}</small>` : ''}</div>${(canEdit && id && isPersonal) ? `<button type="button" class="qx-icbtn is-danger" data-act="mp-place-del" data-id="${esc(id)}" data-busy-kind="maps" aria-label="Remove place">×</button>` : ''}</div>`;
    }).filter(Boolean).join('');

    const sharedRows = sharedLocs.map(sl => {
        const nm = str(sl.name, 60) || str(sl.id, 40) || 'Contact';
        const area = str(sl.area, 100) || 'Unknown';
        if (checkSpoiler(hasSpoiler, `${nm} ${area}`)) return '';
        return `<div class="qmp-row"><div class="qmp-rmain"><b>📍 ${esc(nm)}</b><small>${esc(area)}</small></div></div>`;
    }).filter(Boolean).join('');

    const body = `<div class="qa">
      <div class="qa-hero qx-hero-row"><div><h2>${esc(app.label)}</h2><small>${esc(curArea ? `📍 ${curArea}` : (lastCi ? `Last: ${lastCi}` : 'No active area'))}</small></div>${aiFillBtn('maps', canEdit)}</div>
      <div class="qx-extra-err" data-extra-err="maps"></div>
      <div class="qmp-canvas${canEdit ? '' : ' is-ro'}" data-map-canvas aria-label="Map">
        <div class="qmp-grid"></div>
        ${mapUrl ? `<img class="qmp-img" src="${esc(mapUrl)}" alt="Map" data-fallback-hide="1">` : ''}
        ${pinDots}
      </div>
      <div class="qx-extra-note" data-mp-pin-info hidden></div>
      <div class="qa-tabs">
        <span class="qa-tab is-on" data-tab="${esc(A)}-pins">${esc(T('maps', 'pins', 'Pins'))}${pins.length ? ` · ${pins.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-places">${esc(T('maps', 'places', 'Places'))}${places.length ? ` · ${places.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-share">${esc(T('maps', 'sharing', 'Sharing'))}</span>
      </div>
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-pins">
        ${canEdit ? `<details class="qx-fold"><summary>📍 ${esc(T('maps', 'checkIn', 'Check in'))}</summary><div class="qx-form" data-mp-checkin>
          <input class="qx-in" type="text" maxlength="120" data-mpf="place" value="${esc(curArea)}" placeholder="Place or landmark">
          <label class="qmp-chk"><input type="checkbox" data-mpf="updateArea" checked> Update current area</label>
          <select class="qx-in" data-mpf="target" aria-label="Share location to chat">${shareTargetsHtml(contacts, groups, owner.id, blockedSet, 'Check in only (no chat)')}</select>
          <button type="button" class="qa-btn" data-act="mp-checkin" data-busy-kind="maps">${esc(T('maps', 'checkIn', 'Check in'))}</button>
        </div></details>
        <details class="qx-fold" data-mp-pin-fold><summary>＋ Add / edit personal pin</summary><div class="qx-form" data-mp-pin-form>
          <input type="hidden" data-mpf="id" value="">
          <input class="qx-in" type="text" maxlength="80" data-mpf="label" placeholder="Pin label (tap map for x/y)">
          <div class="qx-row-inline">
            <input class="qx-in" type="number" min="0" max="100" step="0.1" value="50" data-mpf="x" placeholder="X %" aria-label="X percent">
            <input class="qx-in" type="number" min="0" max="100" step="0.1" value="50" data-mpf="y" placeholder="Y %" aria-label="Y percent">
            <select class="qx-in" data-mpf="kind" aria-label="Pin kind"><option value="pin">Pin</option><option value="home">Home</option><option value="work">Work</option><option value="food">Food</option><option value="star">Star</option><option value="clue">Clue</option><option value="danger">Danger</option></select>
          </div>
          <input class="qx-in" type="text" maxlength="200" data-mpf="note" placeholder="Note (optional)">
          <div class="qx-btnrow"><button type="button" class="qx-mini-btn is-accent" data-act="mp-pin-save" data-busy-kind="maps">Save pin</button><button type="button" class="qx-mini-btn" data-act="mp-pin-clear">Clear</button></div>
        </div></details>
        <details class="qx-fold"><summary>🖼 Personal map image</summary>${photos.length ? `<div class="qx-form" data-mp-img-form>
          <select class="qx-in" data-mpf="img" aria-label="Map image">${photoOptionsHtml(photos, safeMapSel, 'Default grid (no image)')}</select>
          <button type="button" class="qx-mini-btn" data-act="mp-set-img" data-busy-kind="maps">Set map image</button>
        </div>
        <div class="qx-form" data-mp-img-form>
          <input class="qx-in" type="text" maxlength="240" data-mpf="img" value="${esc(safeMapSel)}" placeholder="Or enter photo ID or image URL" aria-label="Custom map image URL or ID">
          <button type="button" class="qx-mini-btn" data-act="mp-set-img" data-busy-kind="maps">Use custom image</button>
        </div>` : `<div class="qx-form" data-mp-img-form>
          <input class="qx-in" type="text" maxlength="240" data-mpf="img" value="${esc(safeMapSel)}" placeholder="Photo ID or image URL">
          <button type="button" class="qx-mini-btn" data-act="mp-set-img" data-busy-kind="maps">Set map image</button>
        </div>`}</details>` : ''}
        <div class="qa-list">${pinRows || hint('No pins yet.')}</div>
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-places">
        ${places.length > 1 ? search('Filter places') : ''}
        ${sources.length > 1 ? `<div class="qn-facets"><select class="qx-in qx-in-sm" data-facet="source" aria-label="Filter by source"><option value="">All sources</option>${sources.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select></div>` : ''}
        ${canEdit ? `<details class="qx-fold"><summary>＋ Save place</summary><div class="qx-form" data-mp-place-form>
          <input class="qx-in" type="text" maxlength="100" data-mpf="label" placeholder="Place name">
          <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="80" data-mpf="area" placeholder="Area / district"><input class="qx-in" type="text" maxlength="24" data-mpf="kind" placeholder="Kind (cafe, dock…)"></div>
          <input class="qx-in" type="text" maxlength="240" data-mpf="desc" placeholder="Description (optional)">
          <label class="qmp-chk"><input type="checkbox" data-mpf="favorite"> Favorite</label>
          <button type="button" class="qx-mini-btn is-accent" data-act="mp-place-save" data-busy-kind="maps">Save place</button>
        </div></details>` : ''}
        <div class="qa-list">${placeRows || hint('No places yet.')}</div>
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-share">
        ${canEdit ? `<div class="qx-form" data-mp-sharing>
          <label class="qx-lbl">Share my location
            <select class="qx-in" data-mpf="shareMode">
              <option value="off"${shareMode === 'off' ? ' selected' : ''}>Off</option>
              <option value="selected"${shareMode === 'selected' ? ' selected' : ''}>Selected contacts</option>
              <option value="friends"${shareMode === 'friends' ? ' selected' : ''}>Friends</option>
            </select>
          </label>
          ${people.length ? `<div class="qmp-checks">${people.map(x => { const cid = safeId(x.c.id); return `<label class="qmp-chk"><input type="checkbox" value="${esc(cid)}" data-mp-share-with${shareWith.has(cid) ? ' checked' : ''}> ${esc(str(x.name, 60) || cid)}</label>`; }).join('')}</div>` : ''}
          <button type="button" class="qx-mini-btn is-accent" data-act="mp-sharing-save" data-busy-kind="maps">Save sharing</button>
        </div>` : `<div class="qx-extra-note">Location sharing: ${esc(shareMode)}</div>`}
        <div class="qa-list"><div class="qx-sublbl">Shared with you</div>${sharedRows || hint('Nobody is sharing their location right now.')}</div>
      </div>
    </div>`;
    return wrap(body);
}

/* ================================================================== 3. Voice Memos */

const buildWaveform24 = (raw, seedKey) => {
    const src = Array.isArray(raw) ? raw : [];
    const seed = hash32(seedKey || 'memo') + hash32('w:' + (seedKey || 'memo')) + hash32('x:' + (seedKey || 'memo'));
    const out = [];
    for (let i = 0; i < 24; i++) {
        const n = finiteNum(src[i]);
        const h = n != null ? Math.max(12, Math.min(100, Math.round(n))) : (18 + (((parseInt(seed[i % seed.length], 16) || 3) * 5 + i * 7) % 78));
        out.push(`<i style="height:${h}%"></i>`);
    }
    return out.join('');
};

const MAX_TX_LINES = 200;
const capTxLines = arr => (arr.length <= MAX_TX_LINES ? arr : [...arr.slice(0, MAX_TX_LINES - 1), arr.slice(MAX_TX_LINES - 1).join(' ')]);
const splitTranscript = tx => {
    const clean = str(tx, 4000).trim();
    if (!clean) return [];
    const byLine = clean.split(/\r?\n+/).map(s => s.trim()).filter(Boolean);
    if (byLine.length > 1) return capTxLines(byLine);
    const bySent = clean.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
    return capTxLines(bySent.length ? bySent : [clean]);
};

export function renderVoiceMemosApp(env) {
    const { app, ctx, story, owner, contacts, groups, blockedSet, wrap, hint, T, hasSpoiler } = env;
    const A = app.id;
    const snoop = snoopOf(ctx, env.snoop);
    const snooping = isSnoopingOf(ctx, snoop);
    const isLocked = !!env.isLocked;
    const canEdit = !!(ctx.interactive && !snooping);
    const canUnlock = !!(ctx.interactive && !isLocked && (!snooping || !!snoop));
    const m = modelFor(ctx, 'voicememos');
    if (m && m.locked === true) {
        return wrap(renderSnoopLockedGate({ appId: safeId(m.appId) || A, label: app.label, snoop, interactive: !!ctx.interactive, hasSpoiler }));
    }
    if (!m) return wrap(renderDisabledApp(app.label, app.icon || '🎙️'));

    const snoopUnlocked = new Set(snoop && Array.isArray(snoop.unlockedMemos) ? snoop.unlockedMemos.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean) : []);
    const items = (Array.isArray(m.items) ? m.items : []).filter(x => isPlain(x) && !x.hideFromMe && safeId(x.id));
    const shareOpts = canEdit ? shareTargetsHtml(contacts, groups, owner.id, blockedSet, 'Share to chat…') : '';

    const memoHtml = it => {
        const id = safeId(it.id);
        const locked = it.locked === true;
        const unlocked = !locked || (canUnlock && (snoop ? snoopUnlocked.has(id) : it.unlocked === true));
        const lockedOut = locked && !unlocked;
        const hasPin = it.hasPin === true;
        if (lockedOut && !snooping && checkSpoiler(hasSpoiler, str(it.title))) return '';
        const title = (lockedOut && snooping) ? 'Locked memo' : (str(it.title, 120) || 'Voice memo');
        const speaker = lockedOut ? '' : (str(it.speakerName, 60) || str(it.speaker, 60));
        const transcript = lockedOut ? '' : str(it.transcript, 4000);
        const rawTags = (!lockedOut && Array.isArray(it.tags)) ? it.tags.map(t => str(t).trim()).filter(Boolean) : [];
        if (!lockedOut && checkSpoiler(hasSpoiler, `${str(it.title)} ${str(it.speakerName)} ${str(it.speaker)} ${str(it.transcript)} ${rawTags.join(' ')}`)) return '';
        const dur = Math.max(1, Math.min(3600, Math.round(finiteNum(it.durationSec) ?? 15)));
        const tags = lockedOut ? [] : rawTags.map(t => t.slice(0, 32).trim()).filter(t => t && !isUnsafeKey(t)).slice(0, 12);
        const isFound = it.found === true;
        const played = it.played === true;
        const st = safeStamp(it, story && story.clock, '');

        if (lockedOut) {
            const msg = (snooping && !snoop)
                ? 'Locked memos are unavailable while snooping.'
                : (!canUnlock ? 'This memo is locked.' : (hasPin ? 'Enter PIN to unlock this memo.' : 'No PIN set — unlock in Studio'));
            return `<div class="qvm-card${isFound ? ' is-found' : ''}" data-vm-card="${esc(id)}" data-locked="1" data-found="${isFound ? 1 : 0}">
              <div class="qvm-head"><div><b>🔒 ${esc(title)}</b><small>${esc([isFound ? 'Found log' : '', fmtDur(dur), st].filter(Boolean).join(' · '))}</small></div></div>
              <small class="qa-sub">${esc(msg)}</small>
              ${(canUnlock && hasPin) ? `<div class="qx-row-inline"><input class="qx-in" type="password" autocomplete="off" maxlength="32" data-vm-pin placeholder="PIN" aria-label="Memo PIN"><button type="button" class="qx-mini-btn is-accent" data-act="vm-unlock" data-id="${esc(id)}" data-busy-kind="voicememos">Unlock</button></div>` : ''}
              <div class="qn-err" data-vm-err></div>
            </div>`;
        }

        const lines = splitTranscript(transcript);
        const sAttr = shareAttrs({ app: A, appLabel: app.label, kind: 'voice', id, title, body: transcript, source: app.label });
        return `<div class="qvm-card${isFound ? ' is-found' : ''}" data-vm-card="${esc(id)}" data-dur="${dur}" data-played="${played ? 1 : 0}" data-found="${isFound ? 1 : 0}">
          <div class="qvm-head">
            <div><b>${locked ? '🔓 ' : ''}${esc(title)}${isFound ? ' <span class="qa-chip">Found</span>' : ''}</b><small>${esc([speaker, st, ...tags.map(t => `#${t}`)].filter(Boolean).join(' · '))}</small></div>
            <span class="qvm-time" data-vm-time>${esc(fmtDur(dur))}</span>
          </div>
          <div class="qvm-player">
            <button type="button" class="qvm-play" data-act="vm-play" data-id="${esc(id)}" aria-label="Play ${esc(title)}">▶</button>
            <div class="qvm-wave" data-vm-wave aria-hidden="true">${buildWaveform24(it.waveform, `${id}|${dur}|${title}`)}</div>
          </div>
          ${lines.length ? `<div class="qvm-tx" data-vm-tx aria-label="${esc(T('voicememos', 'transcript', 'Transcript'))}">${lines.map((ln, i) => `<div class="qvm-line" data-vm-line="${i}">${esc(ln)}</div>`).join('')}</div>` : ''}
          <div class="qvm-disc" data-vm-disc hidden></div>
          <div class="qn-err" data-vm-err></div>
          ${canEdit ? `<div class="qx-row-inline">
            <select class="qx-in" data-vm-share-to aria-label="Share memo recipient">${shareOpts}</select>
            <button type="button" class="qx-mini-btn" data-act="vm-share" data-id="${esc(id)}" data-busy-kind="voicememos">Share as Voice</button>
          </div>
          <div class="qx-btnrow">
            <button type="button" class="qx-mini-btn" data-act="vm-edit-toggle" data-id="${esc(id)}">Edit</button>
            <button type="button" class="qx-mini-btn" ${sAttr}>↗ Share</button>
            <button type="button" class="qx-mini-btn is-danger" data-act="vm-delete-memo" data-id="${esc(id)}" data-busy-kind="voicememos">Delete</button>
          </div>
          <div class="qx-row-inline">
            <input class="qx-in" type="password" autocomplete="off" maxlength="32" data-vm-setpin placeholder="${hasPin ? 'New PIN (blank keeps current)' : 'Set PIN to lock'}" aria-label="Lock PIN">
            <button type="button" class="qx-mini-btn" data-act="vm-lock" data-id="${esc(id)}" data-busy-kind="voicememos">🔒 Lock</button>
          </div>
          <div class="qx-form" data-vm-edit-form hidden style="padding:4px 0 0">
            <input class="qx-in" type="text" maxlength="120" data-vmf="title" value="${esc(title)}" placeholder="Title">
            <textarea class="qx-in" rows="3" maxlength="4000" data-vmf="transcript" placeholder="Transcript…">${esc(transcript)}</textarea>
            <div class="qx-row-inline"><input class="qx-in qx-in-sm" type="number" min="1" max="3600" data-vmf="durationSec" value="${dur}" placeholder="Sec"><input class="qx-in" type="text" maxlength="420" data-vmf="tags" value="${esc(tags.join(', '))}" placeholder="Tags (a, b)"></div>
            <button type="button" class="qx-mini-btn is-accent" data-act="vm-update" data-id="${esc(id)}" data-busy-kind="voicememos">Save changes</button>
          </div>` : ((snoop && ctx.interactive && !isLocked) ? `<div class="qx-btnrow"><button type="button" class="qx-mini-btn" data-act="snoop-discover-open" data-kind="voicememo" data-ref-id="${esc(id)}" data-about="${esc(safeId(owner.id))}" data-text="${esc(`Voice memo "${title}": ${transcript.replace(/\s+/g, ' ').trim()}`.slice(0, 200))}">📝 Record discovery</button></div>` : '')}
        </div>`;
    };

    const allHtml = items.map(memoHtml).filter(Boolean);
    const foundHtml = items.filter(x => x.found === true).map(memoHtml).filter(Boolean);
    const body = `<div class="qa">
      <div class="qa-hero qx-hero-row"><div><h2>${esc(app.label)}</h2><small>${allHtml.length} memos</small></div>${aiFillBtn('voicememos', canEdit)}</div>
      <div class="qx-extra-err" data-extra-err="voicememos"></div>
      ${canEdit ? `<details class="qx-fold"><summary>🎙️ ${esc(T('voicememos', 'record', 'Record'))}</summary><div class="qx-form" data-vm-create>
        <input class="qx-in" type="text" maxlength="120" data-vmf="title" placeholder="Memo title">
        <textarea class="qx-in" rows="3" maxlength="4000" data-vmf="transcript" placeholder="Timed transcript (one line or sentence per beat)…"></textarea>
        <div class="qx-row-inline"><input class="qx-in qx-in-sm" type="number" min="1" max="3600" data-vmf="durationSec" placeholder="Sec (auto)"><input class="qx-in" type="text" maxlength="420" data-vmf="tags" placeholder="Tags (a, b)"></div>
        <div class="qx-row-inline"><input class="qx-in" type="password" autocomplete="off" maxlength="32" data-vm-setpin data-vmf="pin" placeholder="Optional PIN to lock"><label class="qmp-chk"><input type="checkbox" data-vmf="found"> Found log</label></div>
        <button type="button" class="qa-btn" data-act="vm-create" data-busy-kind="voicememos">Save memo</button>
      </div></details>` : ''}
      <div class="qa-tabs">
        <span class="qa-tab is-on" data-tab="${esc(A)}-all">All${allHtml.length ? ` · ${allHtml.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-found">${esc(T('voicememos', 'found', 'Found logs'))}${foundHtml.length ? ` · ${foundHtml.length}` : ''}</span>
      </div>
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-all"><div class="qa-list">${allHtml.join('') || hint('No voice memos yet.')}</div></div>
      <div class="qa-tabpane" data-pane="${esc(A)}-found"><div class="qa-list">${foundHtml.join('') || hint('No found logs yet.')}</div></div>
    </div>`;
    return wrap(body);
}

/* ================================================================== 4. Music */

export function renderMusicApp(env) {
    const { app, ctx, wrap, hint, T, hasSpoiler } = env;
    const A = app.id;
    const snoop = snoopOf(ctx, env.snoop);
    const snooping = isSnoopingOf(ctx, snoop);
    const canEdit = !!(ctx.interactive && !snooping);
    const canPlay = !!ctx.interactive;
    const m = modelFor(ctx, 'music');
    if (m && m.locked === true) {
        return wrap(renderSnoopLockedGate({ appId: safeId(m.appId) || A, label: app.label, snoop, interactive: !!ctx.interactive, hasSpoiler }));
    }
    if (!m) return wrap(renderDisabledApp(app.label, app.icon || '🎵'));

    const okTrack = t => isPlain(t) && !t.hideFromMe && !checkSpoiler(hasSpoiler, `${str(t.title)} ${str(t.artist)} ${str(t.album)} ${str(t.genre)}`);
    const tracks = (Array.isArray(m.tracks) ? m.tracks : []).filter(x => okTrack(x) && safeId(x.id));
    const trackById = new Map(tracks.map(tr => [safeId(tr.id), tr]));
    const playlists = (Array.isArray(m.playlists) ? m.playlists : []).filter(x => isPlain(x) && !x.hideFromMe && safeId(x.id) && !checkSpoiler(hasSpoiler, `${str(x.name)} ${str(x.desc)}`));
    const stations = (Array.isArray(m.stations) ? m.stations : []).filter(x => isPlain(x) && !x.hideFromMe && safeId(x.id) && !checkSpoiler(hasSpoiler, `${str(x.name)} ${str(x.freq)} ${str(x.genre)} ${str(x.host)} ${str(x.desc)} ${str(x.transcript)}`));
    const episodes = (Array.isArray(m.episodes) ? m.episodes : []).filter(x => isPlain(x) && !x.hideFromMe && safeId(x.id) && !checkSpoiler(hasSpoiler, `${str(x.show)} ${str(x.title)} ${str(x.host)} ${str(x.summary)} ${str(x.transcript)}`));
    const liked = new Set((Array.isArray(m.liked) ? m.liked : []).map(x => safeId(x)).filter(Boolean));
    const npRaw = isPlain(m.nowPlaying) ? m.nowPlaying : (isPlain(m.current) ? m.current : null);
    const npHasContent = !!(npRaw && !npRaw.hideFromMe && (str(npRaw.title).trim() || str(npRaw.artist).trim() || safeId(npRaw.id)));
    const np = (npHasContent && !checkSpoiler(hasSpoiler, `${str(npRaw.title)} ${str(npRaw.artist)} ${str(npRaw.album)}`)) ? npRaw : null;
    const npTitle = np ? (str(np.title, 80).trim() || 'Untitled') : 'Nothing playing';
    const npSub = np ? [str(np.artist, 60), str(np.album, 60), np.playing !== false ? 'Playing' : 'Paused'].filter(Boolean).join(' · ') : 'Pick a track, station, or episode';
    const npPlaying = !!(np && np.playing !== false);
    const personalPls = playlists.filter(p => p.shared !== true);

    const trackRows = tracks.map(tr => {
        const id = safeId(tr.id);
        const title = str(tr.title, 80) || 'Track';
        const artist = str(tr.artist, 60);
        const album = str(tr.album, 60);
        const genre = str(tr.genre, 32);
        const dur = fmtDur(tr.durationSec ?? 180);
        const isLiked = liked.has(id);
        const isShared = tr.shared === true;
        return `<div class="qmu-row">
          ${canPlay ? `<button type="button" class="qx-icbtn" data-act="mu-play" data-id="${esc(id)}" data-kind="track" data-title="${esc(title)}" data-artist="${esc(artist)}" data-busy-kind="music" aria-label="Play ${esc(title)}">▶</button>` : '<span>♪</span>'}
          <div class="qmu-rmain"><b>${esc(title)}</b><small>${esc([artist, album, genre, dur].filter(Boolean).join(' · '))}</small></div>
          ${canEdit ? `<button type="button" class="qx-icbtn qmu-like${isLiked ? ' is-on' : ''}" data-act="mu-like" data-id="${esc(id)}" data-liked="${isLiked ? 1 : 0}" data-busy-kind="music" aria-label="Like ${esc(title)}" aria-pressed="${isLiked ? 'true' : 'false'}">${isLiked ? '♥' : '♡'}</button>${isShared ? '' : `<button type="button" class="qx-icbtn is-danger" data-act="mu-del-track" data-id="${esc(id)}" data-busy-kind="music" aria-label="Remove ${esc(title)}">×</button>`}` : (isLiked ? '<span class="qmu-like is-on" aria-hidden="true">♥</span>' : '')}
        </div>`;
    }).join('');

    const plRows = playlists.map(pl => {
        const id = safeId(pl.id);
        const name = str(pl.name, 80) || 'Playlist';
        const desc = str(pl.desc, 160);
        const isShared = pl.shared === true;
        const pTracks = (Array.isArray(pl.tracks) ? pl.tracks : []).filter(okTrack);
        const merged = [];
        const seenT = new Set();
        for (const t of pTracks) {
            const tid = safeId(t.id);
            if (tid) {
                if (seenT.has(tid)) continue;
                seenT.add(tid);
            }
            merged.push(t);
        }
        if (!isShared && Array.isArray(pl.trackIds)) {
            for (const rawTid of pl.trackIds) {
                const tid = safeId(rawTid);
                if (!tid || seenT.has(tid)) continue;
                const hit = trackById.get(tid);
                if (hit) {
                    seenT.add(tid);
                    merged.push(hit);
                }
            }
        }
        const cnt = merged.length;
        return `<div class="qmu-box"><div class="qx-row-between"><div><b>${esc(name)}${isShared ? ' <span class="qa-chip">Shared</span>' : ''}</b><small class="qa-sub">${esc([`${cnt} tracks`, desc].filter(Boolean).join(' · '))}</small></div>${(canEdit && !isShared) ? `<button type="button" class="qx-icbtn is-danger" data-act="mu-del-pl" data-id="${esc(id)}" data-busy-kind="music" aria-label="Remove playlist">×</button>` : ''}</div>
          ${merged.slice(0, 12).map(t => { const tid = safeId(t.id); const tt = str(t.title, 80); const ta = str(t.artist, 60); return tt ? `<div class="qx-row-between"><small>${esc(tt)}${ta ? ` — ${esc(ta)}` : ''}</small>${(canPlay && tid) ? `<button type="button" class="qx-icbtn" data-act="mu-play" data-id="${esc(tid)}" data-kind="track" data-title="${esc(tt)}" data-artist="${esc(ta)}" data-busy-kind="music" aria-label="Play ${esc(tt)}">▶</button>` : ''}</div>` : ''; }).join('')}
        </div>`;
    }).join('');

    // Radio stations are strictly read-only in the phone iframe (author-managed in Studio).
    const stRows = stations.map(st => {
        const id = safeId(st.id);
        const name = str(st.name, 80) || 'Station';
        const freq = str(st.freq, 24);
        const genre = str(st.genre, 40);
        const host = str(st.host, 60);
        const desc = str(st.desc, 200);
        const tx = str(st.transcript, 2000);
        if (checkSpoiler(hasSpoiler, `${name} ${host} ${desc} ${tx}`)) return '';
        return `<div class="qmu-box"><div class="qx-row-between"><div class="qmu-rmain"><b>📻 ${esc(name)}${freq ? ` · ${esc(freq)}` : ''}</b><small>${esc([genre, host && `Host: ${host}`].filter(Boolean).join(' · '))}</small>${desc ? `<small>${esc(desc)}</small>` : ''}</div>${canPlay ? `<button type="button" class="qx-mini-btn is-accent" data-act="mu-play" data-id="${esc(id)}" data-kind="station" data-title="${esc(name)}" data-artist="${esc(freq || host)}" data-busy-kind="music">Tune</button>` : ''}</div>${tx ? `<details><summary class="qa-sub">Broadcast transcript</summary><div class="qmu-tx">${esc(tx)}</div></details>` : ''}</div>`;
    }).filter(Boolean).join('');

    const epRows = episodes.map(ep => {
        const id = safeId(ep.id);
        const title = str(ep.title, 120) || 'Episode';
        const show = str(ep.show, 80);
        const host = str(ep.host, 60);
        const summary = str(ep.summary, 240);
        const tx = str(ep.transcript, 4000);
        const isShared = ep.shared === true;
        if (checkSpoiler(hasSpoiler, `${show} ${title} ${host} ${summary} ${tx}`)) return '';
        return `<div class="qmu-box"><div class="qx-row-between"><div class="qmu-rmain"><b>🎙 ${esc(title)}${isShared ? ' <span class="qa-chip">Shared</span>' : ''}</b><small>${esc([show, host, fmtDur(ep.durationSec ?? 600)].filter(Boolean).join(' · '))}</small>${summary ? `<small>${esc(summary)}</small>` : ''}</div><div class="qx-hero-acts">${canPlay ? `<button type="button" class="qx-icbtn" data-act="mu-play" data-id="${esc(id)}" data-kind="episode" data-title="${esc(title)}" data-artist="${esc(show || host)}" data-busy-kind="music" aria-label="Play ${esc(title)}">▶</button>` : ''}${(canEdit && !isShared) ? `<button type="button" class="qx-icbtn is-danger" data-act="mu-del-ep" data-id="${esc(id)}" data-busy-kind="music" aria-label="Remove episode">×</button>` : ''}</div></div>${tx ? `<details><summary class="qa-sub">Read transcript</summary><div class="qmu-tx">${esc(tx)}</div></details>` : ''}</div>`;
    }).filter(Boolean).join('');

    const body = `<div class="qa">
      <div class="qmu-np" data-mu-np data-playing="${npPlaying ? 1 : 0}">
        <div class="qx-row-between"><small class="qa-sub">${esc(T('music', 'nowPlaying', 'Now Playing'))}</small>${aiFillBtn('music', canEdit)}</div>
        <div class="qmu-np-top"><div class="qmu-art">🎵</div><div class="qmu-np-meta"><b data-mu-title>${esc(npTitle)}</b><small data-mu-sub>${esc(npSub)}</small></div></div>
        <div class="qmu-prog"><span class="qmu-prog-fill" data-mu-prog></span></div>
        ${canPlay ? `<div class="qmu-ctrls">
          <button type="button" class="qx-icbtn" data-act="mu-prev" data-busy-kind="music" aria-label="Previous">⏮</button>
          <button type="button" class="qx-mini-btn is-accent" data-act="mu-play" data-busy-kind="music" aria-label="Play">▶</button>
          <button type="button" class="qx-mini-btn" data-act="mu-pause" data-busy-kind="music" aria-label="Pause">⏸</button>
          <button type="button" class="qx-icbtn" data-act="mu-stop" data-busy-kind="music" aria-label="Stop">⏹</button>
          <button type="button" class="qx-icbtn" data-act="mu-next" data-busy-kind="music" aria-label="Next">⏭</button>
        </div>` : ''}
      </div>
      <div class="qx-extra-err" data-extra-err="music"></div>
      <div class="qa-tabs">
        <span class="qa-tab is-on" data-tab="${esc(A)}-tr">Tracks${tracks.length ? ` · ${tracks.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-pl">${esc(T('music', 'playlists', 'Playlists'))}${playlists.length ? ` · ${playlists.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-st">${esc(T('music', 'radio', 'Radio'))}${stations.length ? ` · ${stations.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-ep">${esc(T('music', 'podcasts', 'Podcasts'))}${episodes.length ? ` · ${episodes.length}` : ''}</span>
      </div>
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-tr">
        ${canEdit ? `<details class="qx-fold"><summary>＋ Add track</summary><div class="qx-form" data-mu-track-form>
          <input class="qx-in" type="text" maxlength="80" data-muf="title" placeholder="Track title">
          <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="60" data-muf="artist" placeholder="Artist"><input class="qx-in" type="text" maxlength="60" data-muf="album" placeholder="Album"></div>
          <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="32" data-muf="genre" placeholder="Genre">${personalPls.length ? `<select class="qx-in" data-muf="playlistId" aria-label="Playlist"><option value="">No playlist</option>${personalPls.map(p => `<option value="${esc(safeId(p.id))}">${esc(str(p.name, 60))}</option>`).join('')}</select>` : ''}</div>
          <button type="button" class="qx-mini-btn is-accent" data-act="mu-add-track" data-busy-kind="music">Add track</button>
        </div></details>` : ''}
        <div class="qa-list">${trackRows || hint('No tracks yet.')}</div>
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-pl">
        ${canEdit ? `<details class="qx-fold"><summary>＋ New playlist</summary><div class="qx-form" data-mu-pl-form>
          <input class="qx-in" type="text" maxlength="80" data-muf="name" placeholder="Playlist name">
          <input class="qx-in" type="text" maxlength="160" data-muf="desc" placeholder="Description (optional)">
          <button type="button" class="qx-mini-btn is-accent" data-act="mu-add-pl" data-busy-kind="music">Create playlist</button>
        </div></details>` : ''}
        <div class="qa-list">${plRows || hint('No playlists yet.')}</div>
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-st"><div class="qa-list">${stRows || hint('No radio stations tuned.')}</div></div>
      <div class="qa-tabpane" data-pane="${esc(A)}-ep">
        ${canEdit ? `<details class="qx-fold"><summary>＋ Add episode</summary><div class="qx-form" data-mu-ep-form>
          <input class="qx-in" type="text" maxlength="120" data-muf="title" placeholder="Episode title">
          <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="80" data-muf="show" placeholder="Show"><input class="qx-in" type="text" maxlength="60" data-muf="host" placeholder="Host"></div>
          <input class="qx-in" type="text" maxlength="240" data-muf="summary" placeholder="Summary (optional)">
          <textarea class="qx-in" rows="3" maxlength="4000" data-muf="transcript" placeholder="Transcript (optional)…"></textarea>
          <button type="button" class="qx-mini-btn is-accent" data-act="mu-add-ep" data-busy-kind="music">Add episode</button>
        </div></details>` : ''}
        <div class="qa-list">${epRows || hint('No podcast episodes yet.')}</div>
      </div>
    </div>`;
    return wrap(body);
}

/* ================================================================== 5. Clock (pure 0-token) */

const WEEKDAYS = Object.freeze([
    ['mon', 'M'], ['tue', 'T'], ['wed', 'W'], ['thu', 'T'], ['fri', 'F'], ['sat', 'S'], ['sun', 'S'],
]);
const WEEKDAY_SET = new Set(WEEKDAYS.map(([k]) => k));

export function renderClockApp(env) {
    const { app, ctx, story, theme, allApps, wrap, hint, T, hasSpoiler, isSnoopLocked } = env;
    const A = app.id;
    const snoop = snoopOf(ctx, env.snoop);
    const snooping = isSnoopingOf(ctx, snoop);
    const canEdit = !!(ctx.interactive && !snooping);
    const m = modelFor(ctx, 'clock');
    if (m && m.locked === true) {
        return wrap(renderSnoopLockedGate({ appId: safeId(m.appId) || A, label: app.label, snoop, interactive: !!ctx.interactive, hasSpoiler }));
    }
    if (!m) return wrap(renderDisabledApp(app.label, app.icon || '⏰'));

    const ck = isPlain(m.clock) ? m.clock : (isPlain(story && story.clock) ? story.clock : {});
    const nowRaw = str(ck.time, 16).trim() || '08:00';
    const nowDisp = theme ? formatThemeTime(nowRaw, theme) : nowRaw;
    const baseMin = parseTimeMin(nowRaw);
    const ckDay = finiteNum(ck.day);
    const ckDate = str(ck.date, 24).trim();
    const calLocked = isAppTypeSnoopLocked('calendar', { ctx, snoop, isSnoopLocked, allApps, story });

    const alarms = (Array.isArray(m.alarms) ? m.alarms : []).filter(a => (
        isPlain(a) && a.hideFromMe !== true && safeId(a.id)
        && !checkSpoiler(hasSpoiler, `${str(a.label)} ${str(a.time)}`)
    ));
    const zones = (Array.isArray(m.zones) ? m.zones : []).filter(z => (
        isPlain(z) && z.hideFromMe !== true && safeId(z.id)
        && !checkSpoiler(hasSpoiler, `${str(z.label)} ${str(z.offsetLabel)}`)
    ));
    const countdowns = (Array.isArray(m.countdowns) ? m.countdowns : []).filter(c => {
        if (!isPlain(c) || c.hideFromMe === true) return false;
        const src = str(c.source, 24).trim().toLowerCase();
        if (calLocked && (src === 'calendar' || src === 'schedule')) return false;
        return !checkSpoiler(hasSpoiler, `${str(c.label)} ${str(c.source)}`);
    });

    const alarmRows = alarms.map(al => {
        const id = safeId(al.id);
        const time = str(al.time, 16) || '07:00';
        const label = str(al.label, 80) || 'Alarm';
        const enabled = al.enabled !== false;
        const days = [...new Set((Array.isArray(al.days) ? al.days : []).map(d => str(d, 8).trim().toLowerCase().slice(0, 3)).filter(d => WEEKDAY_SET.has(d)))];
        const repeat = al.repeat === true || days.length > 0;
        const snoozedRaw = str(al.snoozedUntil, 40).trim();
        let snoozed = '';
        if (snoozedRaw) {
            if (snoozedRaw.includes('@')) {
                const parts = snoozedRaw.split('@');
                if (parts.length === 2) {
                    const dk = parts[0].trim();
                    const tmRaw = parts[1].trim();
                    if ((isValidIsoDate(dk) || DAY_KEY_RE.test(dk)) && parseTimeMin(tmRaw) != null) {
                        const tmDisp = theme ? formatThemeTime(tmRaw, theme) : tmRaw;
                        const sameDay = (ckDate && dk === ckDate) || (!ckDate && ckDay != null && dk === `day:${Math.round(ckDay)}`);
                        const dkDisp = sameDay ? '' : (dk.startsWith('day:') ? `Day ${dk.slice(4)}` : dk);
                        snoozed = [dkDisp, tmDisp].filter(Boolean).join(' ');
                    }
                }
            } else if (parseTimeMin(snoozedRaw) != null) {
                snoozed = theme ? formatThemeTime(snoozedRaw, theme) : snoozedRaw;
            }
        }
        const sub = [label, days.length ? days.map(d => d.toUpperCase()).join(' ') : (repeat ? 'Daily' : 'Once'), snoozed && `Snoozed → ${snoozed}`].filter(Boolean).join(' · ');
        return `<div class="qck-row${enabled ? '' : ' is-off'}">
          <div class="qck-rmain"><div class="qck-time">${esc(theme ? formatThemeTime(time, theme) : time)}</div><small>${esc(sub)}</small></div>
          ${canEdit ? `<div class="qx-hero-acts">
            <button type="button" class="qx-mini-btn${enabled ? ' is-accent' : ''}" data-act="ck-alarm-toggle" data-id="${esc(id)}" data-on="${enabled ? 1 : 0}" data-busy-kind="clock" aria-pressed="${enabled ? 'true' : 'false'}">${enabled ? 'On' : 'Off'}</button>
            <button type="button" class="qx-mini-btn" data-act="ck-alarm-snooze" data-id="${esc(id)}" data-minutes="10" data-busy-kind="clock" title="Snooze 10 min" aria-label="Snooze 10 minutes">💤</button>
            <button type="button" class="qx-icbtn" data-act="ck-alarm-edit" data-id="${esc(id)}" data-time="${esc(time)}" data-label="${esc(label)}" data-days="${esc(days.join(','))}" data-repeat="${(al.repeat === true && !days.length) ? 1 : 0}" aria-label="Edit alarm">✎</button>
            <button type="button" class="qx-icbtn is-danger" data-act="ck-alarm-del" data-id="${esc(id)}" data-busy-kind="clock" aria-label="Delete alarm">×</button>
          </div>` : `<small>${enabled ? 'On' : 'Off'}</small>`}
        </div>`;
    }).join('');

    const zoneRows = zones.map(z => {
        const id = safeId(z.id);
        const label = str(z.label, 60) || 'Zone';
        const off = Math.round(finiteNum(z.offsetMin) ?? 0);
        let zTime = str(z.time, 16).trim();
        let dayOff = finiteNum(z.dayOffset);
        if (!zTime && baseMin != null) {
            const tot = baseMin + off;
            dayOff = Math.floor(tot / 1440);
            const mod = ((tot % 1440) + 1440) % 1440;
            zTime = `${String(Math.floor(mod / 60)).padStart(2, '0')}:${String(mod % 60).padStart(2, '0')}`;
        }
        const offLbl = str(z.offsetLabel, 20) || fmtOffset(off);
        const dTxt = dayOff && dayOff !== 0 ? (dayOff > 0 ? `+${dayOff}d` : `${dayOff}d`) : 'Today';
        return `<div class="qck-row">
          <div class="qck-rmain"><b>${esc(label)}</b><small>${esc(`${dTxt} · ${offLbl}`)}</small></div>
          <div class="qx-hero-acts"><span class="qck-time">${esc(zTime ? (theme ? formatThemeTime(zTime, theme) : zTime) : '—')}</span>${canEdit ? `<button type="button" class="qx-icbtn is-danger" data-act="ck-zone-del" data-id="${esc(id)}" data-busy-kind="clock" aria-label="Remove ${esc(label)}">×</button>` : ''}</div>
        </div>`;
    }).join('');

    const cdRows = countdowns.map(cd => {
        const id = safeId(cd.id);
        const label = str(cd.label, 100) || 'Countdown';
        if (checkSpoiler(hasSpoiler, label)) return '';
        const src = str(cd.source, 24).trim().toLowerCase();
        const isCustom = !src || src === 'custom';
        const tDate = str(cd.targetDate, 24);
        const tDay = finiteNum(cd.targetDay);
        const tTime = str(cd.targetTime, 16).trim();
        const tTimeDisp = tTime ? (theme ? formatThemeTime(tTime, theme) : tTime) : '';
        const rem = isPlain(cd.remaining) ? cd.remaining : null;
        const remLbl = rem ? (str(rem.label, 40) || (rem.due ? 'Due' : (rem.past ? 'Past' : ''))) : '';
        const isPast = !!(rem && rem.past);
        return `<div class="qck-row">
          <div class="qck-rmain"><b>${esc(label)}${!isCustom ? ` <span class="qa-chip">${esc(src)}</span>` : ''}</b><small>${esc([tDate || (tDay != null ? `Day ${Math.round(tDay)}` : ''), tTimeDisp].filter(Boolean).join(' · '))}</small></div>
          <div class="qx-hero-acts">${remLbl ? `<span class="qck-rem${isPast ? ' is-past' : ''}">${esc(remLbl)}</span>` : ''}${(canEdit && isCustom && id) ? `<button type="button" class="qx-icbtn is-danger" data-act="ck-cd-del" data-id="${esc(id)}" data-busy-kind="clock" aria-label="Remove countdown">×</button>` : ''}</div>
        </div>`;
    }).filter(Boolean).join('');

    const body = `<div class="qa">
      <div class="qck-hero"><div class="qck-now">${esc(nowDisp)}</div><small>${esc([ckDate, ckDay != null ? `Day ${Math.round(ckDay)}` : ''].filter(Boolean).join(' · ') || 'Story time')}</small></div>
      <div class="qx-extra-err" data-extra-err="clock"></div>
      <div class="qa-tabs">
        <span class="qa-tab is-on" data-tab="${esc(A)}-al">${esc(T('clock', 'alarms', 'Alarms'))}${alarms.length ? ` · ${alarms.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-wc">${esc(T('clock', 'world', 'World Clock'))}${zones.length ? ` · ${zones.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-cd">${esc(T('clock', 'countdowns', 'Countdowns'))}${countdowns.length ? ` · ${countdowns.length}` : ''}</span>
      </div>
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-al">
        ${canEdit ? `<details class="qx-fold" data-ck-alarm-fold><summary>＋ Add / edit alarm</summary><div class="qx-form" data-ck-alarm-form>
          <input type="hidden" data-ckf="id" value="">
          <div class="qx-row-inline"><input class="qx-in qx-in-sm" type="time" value="07:00" data-ckf="time" aria-label="Alarm time"><input class="qx-in" type="text" maxlength="80" data-ckf="label" placeholder="Label"></div>
          <div class="qck-days">${WEEKDAYS.map(([k, l]) => `<label class="qck-day"><input type="checkbox" value="${k}" data-ck-day>${l}</label>`).join('')}</div>
          <label class="qmp-chk"><input type="checkbox" data-ckf="repeat"> Repeat</label>
          <div class="qx-btnrow"><button type="button" class="qx-mini-btn is-accent" data-act="ck-alarm-save" data-busy-kind="clock">Save alarm</button><button type="button" class="qx-mini-btn" data-act="ck-alarm-clear">Clear</button></div>
        </div></details>` : ''}
        <div class="qa-list">${alarmRows || hint('No alarms set.')}</div>
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-wc">
        ${canEdit ? `<details class="qx-fold"><summary>＋ Add world clock</summary><div class="qx-form" data-ck-zone-form>
          <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="60" data-ckf="label" placeholder="City or zone"><input class="qx-in qx-in-sm" type="number" min="-840" max="840" step="15" value="0" data-ckf="offsetMin" placeholder="Offset min" aria-label="Offset in minutes"></div>
          <button type="button" class="qx-mini-btn is-accent" data-act="ck-zone-add" data-busy-kind="clock">Add zone</button>
        </div></details>` : ''}
        <div class="qa-list">${zoneRows || hint('No world clocks added.')}</div>
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-cd">
        ${canEdit ? `<details class="qx-fold"><summary>＋ Add countdown</summary><div class="qx-form" data-ck-cd-form>
          <input class="qx-in" type="text" maxlength="100" data-ckf="label" placeholder="Event label">
          <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="16" data-ckf="targetDate" placeholder="YYYY-MM-DD"><input class="qx-in qx-in-sm" type="number" min="1" data-ckf="targetDay" placeholder="Day #" aria-label="Target day"><input class="qx-in qx-in-sm" type="time" data-ckf="targetTime" aria-label="Target time"></div>
          <button type="button" class="qx-mini-btn is-accent" data-act="ck-cd-add" data-busy-kind="clock">Add countdown</button>
        </div></details>` : ''}
        <div class="qa-list">${cdRows || hint('No countdowns yet.')}</div>
      </div>
    </div>`;
    return wrap(body);
}

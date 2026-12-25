/**
 * Phone Sim engine: the v3 Tampermonkey script's parser + renderer, turned into a factory.
 *
 *   const eng = createEngine(story, { baseImgPath, settings });
 *   const th  = eng.parseThread(rawPhoneScript, narrationText);
 *   const html = eng.renderPhone(th, { prior, history, live, interactive });
 *   iframe.srcdoc = eng.buildSrcdoc('PHONE', html);
 *
 * `story` has the same shape as a library (see preset-default.js: characters, groups, apps, emoji banks ...).
 * Nothing in here touches SillyTavern: history comes in through ctx, so it can come from the memory file.
 */
import { PHONE_CSS_FN } from './phone-css.js';
import { iframeMain, phxAppShim } from './phone-runtime.js';
import { contrastInk, parseColor } from './ui-helpers.js';
import { worldDesignCss, GOOGLE_FONTS_LINK, isExternalFontsEnabled } from './world-design.js';
import { parseCallbackToken, findCallbackTokens, formatCallbackToken } from './callback-dsl.js';
import {
    resolveTheme, resolveIconImage, sanitizeCustomCss, MAX_STACKED_CUSTOM_CSS_BYTES,
    appLabel as resolveAppLabel, appTerm, formatThemeDate, formatThemeTime, weekdayLabel,
} from './phone-theme.js';
import {
    defaultBatteryFor, normalizeDeviceState, deviceFxTokens, resolveHomeLayout,
    renderAppIconHtml, renderStatusBar, renderHomeScreen, buildNotifications,
    renderNotificationCenter, renderLockScreen, renderLockScreenAlerts, buildSearchIndex, renderSearchScreen,
    renderSettingsApp,
} from './phone-shell.js';
import {
    PUBLIC_FEED_CAP, FORUM_FEED_CAP, hasOwn, isPlain, isBadKey, safeCopy, messageReactionKey,
} from './phone-interactions.js';
import { parseTimeMin } from './events.js';
import {
    safeImgSrc, safeDisplayUrl, safeJsonAttr, finiteNum, emojiBankFor,
    isHiddenPerson, isSecretNetwork, isVisibleNetMembership, isValidFeedRaw, isHiddenItem, isVisibleClue,
    parseInlineMessage, renderInlineMessageBody, renderMessagePreview, renderCallbackCard, renderShareSheet,
    renderChatScreen, renderChatsListAndConvos, renderContactsScreens,
    renderPhoneApp, renderCallScreen, renderMailApp,
} from './phone-apps-comms.js';
import {
    renderNewsApp, renderSocialApp, renderForumApp, renderJobsApp, renderBrowserApp,
} from './phone-apps-feeds.js';
import {
    renderWorkApp, renderNotesApp, renderCalendarApp, renderWeatherApp,
    renderGalleryApp, renderCameraApp,
} from './phone-apps-life.js';
import {
    renderWalletApp, renderMapsApp, renderVoiceMemosApp, renderMusicApp, renderClockApp,
    renderSnoopLockedGate, renderSnoopBanner, renderSnoopDeviceGate, renderDiscoverySheet,
    renderSnoopLogSection, renderAlertsOverlay, renderCluesScreen,
} from './phone-apps-extra.js';

export const CUSTOM_APP_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none';";
export const CUSTOM_APP_CSP_FONTS = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; img-src data: blob:; font-src data: https://fonts.gstatic.com; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none';";

// Image layout inside SillyTavern's user/images/ (v4.26; one folder level: ST's image API can't make deeper folders,
// so the rest of the hierarchy is in the file name, separated by "__", owner first):
//   PhoneSim_chat_<chat id>/  everything one chat owns   <owner>__profile__avatar.png · <owner>__SELFIE__gym-mirror.jpg · _shared__meme__<id>.gif
//   PhoneSim_library/         opt-in, read by every chat  (same names)
// Lookups go through the image store (this chat's folder first, then the library); these paths are the last fallback.
// {id} = character id (or photo/meme id), {owner} = the character the photo belongs to.
export const DEFAULT_PATHS = {
    avatar: 'PhoneSim_library/{id}__profile__avatar.png',
    bgDay: 'PhoneSim_library/{id}__profile__wallpaper-day.jpg',
    bgNight: 'PhoneSim_library/{id}__profile__wallpaper-night.jpg',
    social: 'PhoneSim_library/{owner}__photo__{id}.jpg',
    socialShared: 'PhoneSim_library/_shared__photo__{id}.jpg',
    meme: 'PhoneSim_library/_shared__meme__{id}.gif',
    overlay: 'PhoneSim_library/_shared__overlay__{id}.gif',
    typing: 'PhoneSim_library/_ui__typing.gif',
    memeFallback: 'PhoneSim_library/_shared__meme__default.gif',
    memePlaceholder: 'PhoneSim_library/_ui__meme-placeholder.gif',
};
/** Paths used before v4.7 (for the move guide and old saved settings). */
export const LEGACY_PATHS = {
    avatar: 'Avatars/phone-avatar-{id}-social.png', bgDay: 'PhoneTextBackground/phone-bg-{id}-day.jpg', bgNight: 'PhoneTextBackground/phone-bg-{id}-night.jpg',
    meme: 'Social/Meme/meme-{id}.gif', social: 'Social/Social_Images/social-{id}.jpg', overlay: 'Overlays/phone-overlay-{id}.gif',
    typing: 'Special-Content/Special-Chat/phone-text-typing.gif', memeFallback: 'Social/Meme/meme-default.gif', memePlaceholder: 'Special-Content/Special-Chat/meme-placeholder.gif',
};

export const DEFAULT_ENGINE_SETTINGS = {
    phoneLinesVisible: 5,
    historyLines: 24,
    liveReveal: true,
    liveRevealCount: 3,
    autoWeather: true,
    autoHackFx: true,
    flavorChats: 4, fillerMode: 'ai',
    readReceipts: true,
};

export const GROUP_VIBES = [['friends', 'Friends'], ['work', 'Work'], ['family', 'Family'], ['team', 'Class / team'], ['open', 'Open group (strangers)'], ['interest', 'Interest forum'], ['fandom', 'Fandom'], ['secret', 'Secret / burner'], ['custom', 'Custom']];
const VIBE_LABEL = v => (GROUP_VIBES.find(x => x[0] === v) || [v, v])[1];
export const FX_TAGS = ['RAIN', 'TEARS', 'SNOW', 'BROKEN', 'LOWBATT', 'DEAD', 'NOSIGNAL', 'HACK', 'GLITCH', 'LOCK'];
export const TAG_ALIASES = {
    STORM: 'RAIN', CRACK: 'BROKEN', CRACKED: 'BROKEN', SMASHED: 'BROKEN',
    CRY: 'TEARS', CRYING: 'TEARS', LOCKED: 'LOCK', BUZZ: 'LOCK', DIED: 'DEAD', NOSERVICE: 'NOSIGNAL', OFFLINE: 'NOSIGNAL', HACKED: 'HACK',
};

/* ---------------- B – helpers (pure) ---------------- */
export const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
export const safeColor = (c, dflt = '#4aa3ff') => { const s = String(c == null ? '' : c).trim(); return /^(#[0-9a-f]{3,8}|(?:rgba?|hsla?)\(\s*[\d.]+%?(?:\s*[,/]\s*|\s+)[\d.]+%?(?:\s*[,/]\s*|\s+)[\d.]+%?(?:\s*[,/]\s*[\d.]+%?)?\s*\)|[a-z]{3,20})$/i.test(s) ? s : dflt; };
export const cssUrl = u => { const s = String(u == null ? '' : u).trim(); if (!s || /^(?:javascript|vbscript):/i.test(s)) return ''; return s.replace(/[\r\n\f\0]/g, '').replace(/(['"\\()])/g, '\\$1'); };
const jsJson = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
export const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
/** An app item whose text carries a photo tag ("… [SOCIAL:beach-selfie]"): move the photo into its img field. */
const PHOTO_TAG_RE = /\s*\[(?:SOCIAL|PHOTO|IMG|IMAGE)\s*:\s*([^\]]+)\]\s*/gi;
export function liftPhoto(it) {
    if (!it || typeof it !== 'object' || Array.isArray(it)) return it;
    for (const k of ['text', 'body', 'caption', 'snippet']) {
        if (typeof it[k] !== 'string' || !/\[(?:SOCIAL|PHOTO|IMG|IMAGE)\s*:/i.test(it[k])) continue;
        it[k] = it[k].replace(PHOTO_TAG_RE, (m0, id) => { if (!it.img) it.img = id.trim().replace(/^"|"$/g, ''); return ' '; }).replace(/\s{2,}/g, ' ').trim();
    }
    return it;
}
export const slug = s => String(s || '').toLowerCase().replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 40);
const pad2 = n => String(n).padStart(2, '0');
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const uniq = arr => [...new Set(arr)];
const stripQuotes = s => String(s || '').trim().replace(/^["“”']+|["“”']+$/g, '');
export function hash32(str) {
    str = String(str || ''); let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
    return ('00000000' + h.toString(16)).slice(-8);
}
export function seeded(seedStr) { // deterministic random so background content does not reshuffle every re-render
    let a = parseInt(hash32(seedStr), 16) >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (arr, rnd) => arr[Math.floor((rnd ? rnd() : Math.random()) * arr.length)];
const shuffled = (arr, rnd) => arr.map(v => [rnd(), v]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
export const sanitizeRawText = raw => String(raw || '').replace(/<font[^>]*>/gi, '').replace(/<\/font>/gi, '').replace(/<br\s*\/?>/gi, '\n').trim();
export const HEADER_RE = /\[\[\s*PHONE\s*:([^\]]+)\]\]|\[phone:([^\]]+)\]/i;
export const IMG_BLOCKED = '__PHX_BLOCKED__';
const fill = (tpl, id, owner) => String(tpl).replace(/\{id\}/g, id).replace(/\{owner\}/g, owner || 'shared');
const DEFAULT_PALETTE = { leftBg: 'rgba(49,187,255,.4)', leftBorder: '#7ce7ff', leftText: '#fafdff', rightBg: 'rgba(240,112,210,.4)', rightBorder: '#ff9ff5', rightText: '#fff5ff' };

export function createEngine(story, opts = {}) {
    story = story || {};
    const W = Object.assign({ networkName: 'Net', startWeekday: 0, defaultWork: 'Work Portal', locations: [{ fromDay: 1, label: '' }], dayStartHour: 7, nightStartHour: 18, chatAppName: 'Messages', socialAppName: 'Social' }, story.world || {});
    const S = Object.assign({}, DEFAULT_ENGINE_SETTINGS, opts.settings || {});
    const PATH = Object.assign({}, DEFAULT_PATHS, opts.paths || {});
    const BASE = opts.baseImgPath || 'user/images/';
    const absUrl = u => { try { return u ? new URL(u, (typeof location !== 'undefined' && location.href) || 'http://localhost/').href : ''; } catch (e) { return u || ''; } };
    const REDIRECT = opts.redirect || (p => p); // pictures moved by Reorganize keep working under their old paths
    const imgUrl = p0 => {
        const p = p0 ? String(REDIRECT(p0)).trim() : '';
        const clean = safeImgSrc(p);
        if (!clean) return '';
        if (/^(?:data:|https?:|blob:|\/(?!\/))/i.test(clean)) return clean;
        return safeImgSrc(BASE + clean);
    };
    // generated pictures (Phase 5): photo id (lowercase) -> image path/url; wins over the Social_Images folder
    const IMAGES = Object.assign(Object.create(null), opts.images || {});
    const buildNeverMap = src => {
        const map = Object.create(null);
        if (!src || typeof src !== 'object') return map;
        for (const [k, v] of Object.entries(src)) {
            if (Array.isArray(v)) map[String(k).trim().toLowerCase()] = v;
        }
        return map;
    };
    let CUR_NEVER = null, CUR_SNOOP_VIEWER = '';
    const activeNeverMap = () => CUR_NEVER || buildNeverMap(story.photoNever);
    const isNeverFor = (id, viewer) => {
        if (!id || (typeof id !== 'string' && !(typeof id === 'number' && Number.isFinite(id)))) return false;
        if (!viewer && !CUR_SNOOP_VIEWER) return false;
        const nv = activeNeverMap()[String(id).trim().toLowerCase()];
        if (!Array.isArray(nv)) return false;
        return !!(viewer && nv.includes(viewer)) || !!(CUR_SNOOP_VIEWER && nv.includes(CUR_SNOOP_VIEWER));
    };
    const isNeverForAny = (id, members, neverMap = activeNeverMap()) => {
        if (!id || (typeof id !== 'string' && !(typeof id === 'number' && Number.isFinite(id)))) return false;
        const hasMems = Array.isArray(members) && members.length > 0;
        if (!hasMems && !CUR_SNOOP_VIEWER) return false;
        const nv = neverMap[String(id).trim().toLowerCase()];
        if (!Array.isArray(nv)) return false;
        if (CUR_SNOOP_VIEWER && nv.includes(CUR_SNOOP_VIEWER)) return true;
        return hasMems && nv.some(mid => members.includes(mid));
    };
    const scrubCallbackTokens = (input, members, neverMap, depth = 0) => {
        if (typeof input !== 'string' || depth > 6 || !/\[callback/i.test(input)) return input;
        let out = input;
        const hits = findCallbackTokens(out);
        for (let i = hits.length - 1; i >= 0; i--) {
            const tok = hits[i];
            if (!tok) continue;
            if (tok.id && isNeverForAny(tok.id, members, neverMap)) {
                let end = tok.end;
                if (end < out.length && (out[end] === '"' || out[end] === '\u201C')) {
                    const full = parseCallbackToken(out.slice(tok.start), { allowQuotePrefix: false });
                    if (full && full.end > 0) end = tok.start + full.end;
                }
                out = out.slice(0, tok.start) + '📷 (photo moment)' + out.slice(end);
                continue;
            }
            const closeIdx = out.indexOf(']', tok.start);
            const headEnd = closeIdx >= tok.start ? closeIdx + 1 : tok.end;
            if (headEnd < tok.end) {
                const tail = out.slice(headEnd, tok.end);
                if (/\[callback/i.test(tail)) {
                    const cleanTail = scrubCallbackTokens(tail, members, neverMap, depth + 1);
                    if (tail.includes('\\')) {
                        const cCap = scrubCallbackTokens(tok.caption, members, neverMap, depth + 1);
                        const cTop = scrubCallbackTokens(tok.top, members, neverMap, depth + 1);
                        const cBot = scrubCallbackTokens(tok.bottom, members, neverMap, depth + 1);
                        if (cCap !== tok.caption || cTop !== tok.top || cBot !== tok.bottom) {
                            const rebuilt = formatCallbackToken({ id: tok.id, stamp: tok.stamp, caption: cCap, top: cTop, bottom: cBot });
                            if (rebuilt) { out = out.slice(0, tok.start) + rebuilt + out.slice(tok.end); continue; }
                        }
                    }
                    if (cleanTail !== tail) {
                        out = out.slice(0, headEnd) + cleanTail + out.slice(tok.end);
                    }
                }
            }
        }
        return out;
    };
    const scrubNeverText = (str, members, neverMap = activeNeverMap()) => {
        if (typeof str !== 'string' || !str.includes('[')) return str;
        if (!neverMap || !Object.keys(neverMap).length) return str;
        // Strip blocked callbacks (including nested captions) before parseInlineMessage so inner `]` cannot break `[QUOTE:...]`.
        let out = scrubCallbackTokens(str, members, neverMap, 0);
        const trimmed = out.trim();
        const parsed = parseInlineMessage(trimmed);
        if (parsed.kind === 'share' && isNeverForAny(parsed.share.img, members, neverMap)) {
            const qm = /^(\[QUOTE:[^|\]]*\|[^\]]*\]\s*)/i.exec(trimmed);
            const pre = qm ? qm[1] : '';
            const sm = /^\[SHARE:([^\]]*)\]$/i.exec(trimmed.slice(pre.length));
            if (sm) {
                const ps = sm[1].split('|');
                ps[4] = '';
                out = `${pre}[SHARE:${ps.join('|')}]`;
            }
        } else if (parsed.kind === 'social' && isNeverForAny(parsed.trigger, members, neverMap)) {
            out = parsed.quote ? `[QUOTE:${parsed.quote.who}|${parsed.quote.text}] 📷 (photo moment)` : '📷 (photo moment)';
        } else if (parsed.kind === 'callback' && parsed.callback && parsed.callback.id && isNeverForAny(parsed.callback.id, members, neverMap)) {
            out = parsed.quote ? `[QUOTE:${parsed.quote.who}|${parsed.quote.text}] 📷 (photo moment)` : '📷 (photo moment)';
        }
        return out;
    };
    const scrubCallbackObj = (cb, members, neverMap = activeNeverMap()) => {
        if (!cb || typeof cb !== 'object' || cb.blocked) return cb;
        if (!neverMap || !Object.keys(neverMap).length) return cb;
        let changed = false;
        const next = Object.assign({}, cb);
        for (const k of ['caption', 'top', 'bottom', 'stamp']) {
            if (typeof next[k] === 'string' && next[k].includes('[')) {
                const sc = scrubNeverText(next[k], members, neverMap);
                if (sc !== next[k]) { next[k] = sc; changed = true; }
            }
        }
        return changed ? next : cb;
    };
    const CAN_SEE = opts.canSee || (() => true);
    const HAS_SPOILER = typeof opts.hasSpoiler === 'function' ? opts.hasSpoiler : (() => false);
    const RESOLVE_ICON = typeof opts.resolveIcon === 'function'
        ? opts.resolveIcon
        : ((ref, viewer) => resolveIconImage(ref, { viewer, pictureVisible: CAN_SEE, baseImgPath: BASE, hasSpoiler: HAS_SPOILER }));
    // image store lookup (per-chat folder > story folder > shared), with the conditions active while rendering
    const FIND = opts.find || (() => '');
    let CUR_TOKENS = [], CUR_APP = '', CUR_APP_ID = '', CUR_SKIN = '', CUR_ACCENT = '', CUR_VARIANT = '', CUR_THEME = null, CUR_RES_THEME = null, CUR_APP_LABEL = null, CUR_CKEY = '', CUR_MEMBERS = [], CUR_REACTS = null, CUR_INTERACTIVE = false, CUR_CB_BADGE = true, CUR_TH_EMOJI_BANK = '', CUR_TH_SEED = '', LAST_THEME = null, CUR_VIEWER = null;
    const iconUrlOf = (app, viewer = CUR_VIEWER) => (app && app.iconImage) ? RESOLVE_ICON(app.iconImage, viewer) : '';
    const CLASSIC_APP_SURFACES = {
        news: ['#fffdf8', '#f6f3ec', '#16130f'],
        feed: ['#fffdf8', '#f6f3ec', '#16130f'],
        mail: ['#ffffff', '#f6f8fc', '#202124'],
        browser: ['#ffffff', '#f1f3f4', '#202124'],
        notes: ['#fffdf4', '#fffbea', '#3b2f00'],
        board: ['#131f36', '#0c1424', '#f3f4f6'],
        login: ['#12294a', '#0b1f3a', '#f3f4f6'],
        forum: ['#181c1f', '#0e1113', '#e8ecef'],
        settings: ['#1c1c1e', '#000000', '#f3f4f6'],
    };
    const cLin = v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
    const cLum = c => 0.2126 * cLin(c.r) + 0.7152 * cLin(c.g) + 0.0722 * cLin(c.b);
    const cRatio = (a, b) => { const l1 = cLum(a), l2 = cLum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    const cMix = (a, b, t) => ({ r: a.r * t + b.r * (1 - t), g: a.g * t + b.g * (1 - t), b: a.b * t + b.b * (1 - t), a: 1 });
    const cComp = (c, bg) => (c.a < 1 ? cMix(c, bg, c.a) : c);
    const toHex = c => '#' + [c.r, c.g, c.b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
    const readableAccent = (col, bgCols, fgCol) => {
        const base = parseColor(col);
        const bg0 = parseColor(bgCols[1] || bgCols[0] || '#0f1115') || { r: 15, g: 17, b: 21, a: 1 };
        const bgs = bgCols.map(x => parseColor(x)).filter(Boolean).map(x => cComp(x, bg0));
        if (!base || !bgs.length) return col;
        const minCr = rgb => Math.min(...bgs.map(b => cRatio(cComp(rgb, b), b)));
        if (minCr(base) >= 4.5) return col;
        const white = { r: 255, g: 255, b: 255, a: 1 }, black = { r: 0, g: 0, b: 0, a: 1 };
        const fg = parseColor(fgCol);
        const target = (fg && minCr(fg) >= 4.5) ? cComp(fg, bg0) : (minCr(white) >= minCr(black) ? white : black);
        const solid = cComp(base, bg0);
        for (let k = 1; k <= 20; k++) {
            const cand = cMix(target, solid, k / 20);
            if (minCr(cand) >= 4.5) return toHex(cand);
        }
        return toHex(target);
    };
    const accentStyle = (col, dflt = '#4aa3ff', appType = '', resTheme = CUR_RES_THEME) => {
        const c = safeColor(col, dflt);
        const pal = (resTheme && resTheme.theme && resTheme.theme.palette) || null;
        const classic = Object.prototype.hasOwnProperty.call(CLASSIC_APP_SURFACES, appType) ? CLASSIC_APP_SURFACES[appType] : ['#1a1d24', '#0f1115', '#f3f4f6'];
        const bgCols = (resTheme && resTheme.surfaceOverridden && pal) ? [pal.card || pal.surface || pal.bg, pal.bg || '#0f1115'] : [classic[0], classic[1]];
        const fgCol = (resTheme && resTheme.surfaceOverridden && pal && pal.fg) ? pal.fg : classic[2];
        const backdrop = bgCols[1] || '#0f1115';
        let ink = contrastInk(c, { light: '#ffffff', dark: '#111827', backdrop });
        const cp = parseColor(c), bp = parseColor(backdrop) || { r: 15, g: 17, b: 21, a: 1 };
        if (cp) {
            const solid = cComp(cp, bp);
            const ip = parseColor(ink);
            if (ip && cRatio(solid, ip) < 4.5) ink = contrastInk(toHex(solid), { light: '#ffffff', dark: '#000000' });
        }
        const txt = readableAccent(c, bgCols, fgCol);
        return `--qa-accent:${c};--qa-accent-ink:${ink};--qa-accent-text:${txt}`;
    };
    const appAccentColor = (app, dflt, resTheme = CUR_RES_THEME) => {
        const sources = (resTheme && resTheme.sources && typeof resTheme.sources === 'object') ? resTheme.sources : null;
        const palAcc = resTheme && resTheme.theme && resTheme.theme.palette && resTheme.theme.palette.accent;
        const skKey = (app && app.id) ? `appSkins.${app.id}.color` : '';
        const skinSrc = (sources && skKey && Object.prototype.hasOwnProperty.call(sources, skKey)) ? sources[skKey] : 'default';
        const palSrc = (sources && Object.prototype.hasOwnProperty.call(sources, 'palette.accent')) ? sources['palette.accent'] : 'default';
        const hasExplicitSkin = skinSrc !== 'default' && skinSrc !== 'pack';
        if (palAcc && !hasExplicitSkin && palSrc !== 'default' && (skinSrc === 'default' || palSrc !== 'pack')) {
            return safeColor(palAcc, dflt);
        }
        return safeColor(app && app.color, dflt);
    };
    const themeFor = (ownerId = '', explicit = null) => {
        if (explicit && typeof explicit === 'object' && explicit.theme && typeof explicit.cssText === 'string') return explicit;
        if (typeof opts.resolveTheme === 'function') return opts.resolveTheme(ownerId || '');
        const oid = String(ownerId || '').trim();
        const phoneLayer = (oid && story.phoneThemes && typeof story.phoneThemes === 'object' && Object.prototype.hasOwnProperty.call(story.phoneThemes, oid)) ? story.phoneThemes[oid] : null;
        if (!phoneLayer && story.theme && story.theme.theme && typeof story.theme.cssText === 'string') return story.theme;
        return resolveTheme({
            global: story.globalTheme || null,
            card: story.cardTheme || null,
            chat: story.phoneTheme || null,
            phone: phoneLayer,
            worldDesign: story.worldDesign || null,
            appSkins: story.appSkins || null,
            phoneLook: story.look || null,
            baseApps: (Array.isArray(story.apps) ? story.apps : []).filter(a => isPlain(a) && !a.disabled),
        });
    };
    const toks = () => CUR_APP ? [...CUR_TOKENS, ...CUR_APP.split(' ')] : CUR_TOKENS;
    // a photo: generated picture > PhoneSim_<owner>/photo__<id> > PhoneSim_shared/photo__<id> (fail-closed on IMG_BLOCKED)
    const photoUrls = (id, owner, viewer = CUR_VIEWER) => {
        const k = String(id || '').trim().toLowerCase(); if (!k || isNeverFor(k, viewer)) return [];
        const g = IMAGES[k];
        if (g) { if (!CAN_SEE(g, viewer) || !CAN_SEE(k, viewer)) return []; const u = imgUrl(g); return u ? [u] : []; }
        if (/[/.]/.test(k)) { if (!CAN_SEE(id, viewer)) return []; const u = imgUrl(id); return u ? [u] : []; }
        const st = FIND(owner || 'shared', ['photo', k], toks(), viewer);
        if (st === IMG_BLOCKED) return [];
        if (st) { const su = safeImgSrc(st); return su ? [su] : []; }
        const fbs = [owner ? fill(PATH.social, k, owner) : null, fill(PATH.socialShared || PATH.social, k, 'shared')].filter(p => p && CAN_SEE(p, viewer)).map(imgUrl).filter(Boolean);
        return [...new Set(fbs)];
    };
    const photoUrl = (id, owner, viewer = CUR_VIEWER) => photoUrls(id, owner, viewer)[0] || '';
    const callbackUrls = (id, owner, viewer = CUR_VIEWER) => {
        const k = String(id || '').trim().toLowerCase();
        if (!k || isBadKey(k) || isNeverFor(k, viewer)) return [];
        const g = IMAGES[k];
        if (g) { if (!CAN_SEE(g, viewer) || !CAN_SEE(k, viewer)) return []; const u = imgUrl(g); return u ? [u] : []; }
        if (/[/.]/.test(k)) { if (!CAN_SEE(id, viewer)) return []; const u = imgUrl(id); return u ? [u] : []; }
        const st = FIND(owner || 'shared', ['photo', k], toks(), viewer);
        if (st === IMG_BLOCKED) return [];
        if (st) { const su = safeImgSrc(st); return su ? [su] : []; }
        const ms = FIND('shared', ['meme', k], toks(), viewer);
        if (ms === IMG_BLOCKED) return [];
        if (ms) { const mu = safeImgSrc(ms); return mu ? [mu] : []; }
        if (!CAN_SEE(k, viewer)) return [];
        const fbs = [owner ? fill(PATH.social, k, owner) : null, fill(PATH.socialShared || PATH.social, k, 'shared')].filter(p => p && CAN_SEE(p, viewer)).map(imgUrl).filter(Boolean);
        return [...new Set(fbs)];
    };
    const ST_AVATAR = opts.stAvatar || (() => '');
    const ST_BG = opts.stBackground || '';
    const TAG_ALIASES_ALL = Object.assign(Object.create(null), TAG_ALIASES, story.tagAliases || {}); // a library can add its own, e.g. { FEATHER: 'MYFX' }
    const cleanTxMs = (v, dflt) => { const n = finiteNum(v); return n != null ? Math.round(clamp(n, 0, 600000)) : dflt; };
    const rawTxtt = isPlain(story.txtt) ? story.txtt : {};
    const TXTT = {
        typingMs: cleanTxMs(rawTxtt.typingMs, 1800),
        messageMs: cleanTxMs(rawTxtt.messageMs, 60000),
        interMs: cleanTxMs(rawTxtt.interMs, 2200),
    };
    const EMOJI_BANK = Object.assign(Object.create(null), story.emojiBank || {});
    const EMOJI_TRIGGERS = Object.assign(Object.create(null), story.emojiTriggers || {});
    Object.keys(EMOJI_BANK).forEach(k => { if (!EMOJI_TRIGGERS[k]) EMOJI_TRIGGERS[k] = k; });
    const REACTIONS = Object.assign(Object.create(null), story.reactions || {});
    const MEME_ALIASES = Object.assign(Object.create(null), story.memeAliases || {});
    const OVERLAY_FILES = Object.assign(Object.create(null), story.overlayFiles || {});
    const APPS = (Array.isArray(story.apps) ? story.apps : []).filter(a => isPlain(a) && !a.disabled);
    const APP_SHORTCUTS = Object.assign(Object.create(null), { NEWS: 'news', SEARCH: 'browser', WORK: 'work', NOTE: 'notes', POST: 'social', JOBS: 'jobs', GUILD: 'jobs' }, isPlain(story.appShortcuts) ? story.appShortcuts : {});
    const FLAVOR = story.flavor || {};
    const FLAVOR_PAIRS = story.flavorPairs || {};
    const SYSTEM_IDS = new Set(story.systemIds || ['notification']);
    const INTRUDER_IDS = new Set(story.intruderIds || ['unknown']);
    const DAY_START_HOUR = W.dayStartHour, NIGHT_START_HOUR = W.nightStartHour, MIXED_FALLBACK = 'NIGHT';
    const timeOfDayFromHour = h => (h >= DAY_START_HOUR && h < NIGHT_START_HOUR) ? 'DAY' : 'NIGHT';

    /* ---------------- C – character lookup + chat resolver ---------------- */
    const CHARACTERS = (Array.isArray(story.characters) ? story.characters : []).filter(isPlain).map(c => Object.assign({ aliases: [], rel: {}, nick: {}, overlays: [] }, safeCopy(JSON.parse(JSON.stringify(c)))));
    const CHAR_BY_KEY = Object.create(null), ALIAS = Object.create(null), PUB_ALIAS = Object.create(null);
    const secNames = c => { const s = c && c.secret; if (!s) return []; return (Array.isArray(s.names) ? s.names : String(s.names || '').split(',')).map(x => String(x).trim()).filter(Boolean); };
    CHARACTERS.forEach(c => {
        c.id = slug(c.id) || slug(c.name);
        if (!c.name) c.name = c.id.charAt(0).toUpperCase() + c.id.slice(1);
        if (!c.handle) c.handle = c.name;
        c.key = c.id.toUpperCase();
        const col = c.colors && typeof c.colors === 'object' ? c.colors : null;
        const pal = Object.assign({}, DEFAULT_PALETTE, col || {});
        if (col && (col.leftBg || col.leftBorder)) {
            if (!col.leftText) pal.leftText = contrastInk(col.leftBg || col.leftBorder, { light: DEFAULT_PALETTE.leftText, dark: '#111827', backdrop: '#0e101c' });
            else if (col.leftText === '#fafdff' && col.leftBg) pal.leftText = contrastInk(col.leftBg, { light: '#fafdff', dark: '#111827', backdrop: '#0e101c' });
        }
        if (col && (col.rightBg || col.rightBorder)) {
            if (!col.rightText) pal.rightText = contrastInk(col.rightBg || col.rightBorder, { light: DEFAULT_PALETTE.rightText, dark: '#111827', backdrop: '#0e101c' });
            else if (col.rightText === '#fff8fd' && col.rightBg) pal.rightText = contrastInk(col.rightBg, { light: '#fff8fd', dark: '#111827', backdrop: '#0e101c' });
        }
        c.palette = pal;
        CHAR_BY_KEY[c.key] = c;
    });
    const addAlias = (a, c, pub = false) => { const n = norm(a); if (!n) return; if (!ALIAS[n]) ALIAS[n] = c.key; if (pub && !PUB_ALIAS[n]) PUB_ALIAS[n] = c.key; };
    CHARACTERS.forEach(c => {
        const sn = secNames(c); const rev = !!(c.secret && c.secret.revealed);
        const hidden = rev ? new Set() : new Set(sn.map(norm));
        addAlias(c.id, c, true); // canonical id always resolves so pre-rekey saves display c.name/handle instead of raw id
        [c.name, c.handle, ...(c.aliases || [])].forEach(a => addAlias(a, c, !hidden.has(norm(a))));
        sn.forEach(a => addAlias(a, c, rev)); // unrevealed secret names resolve internally only, never on public surfaces
    });
    CHARACTERS.forEach(c => String(c.name || '').split(/\s+/).forEach(w => { if (w.length >= 4) addAlias(w, c, true); }));
    Object.entries(Object.assign({}, story.mergedIds || {}, story.renamedIds || {})).forEach(([o, n]) => { const c = CHARACTERS.find(x => x.id === n); if (c) { const hidden = !(c.secret && c.secret.revealed) && secNames(c).some(x => norm(x) === norm(o)); addAlias(o, c, !hidden); } }); // old/merged ids (v4.30.1): only old records use them, real names win
    const DEFAULT_CHAR = { key: 'DEFAULT', id: 'unknown', name: 'Chat', handle: 'Chat', aliases: [], rel: {}, nick: {}, overlays: [], palette: DEFAULT_PALETTE };

    function getCharKnown(raw) { const k = ALIAS[norm(raw)]; return k ? CHAR_BY_KEY[k] : null; }
    function getCharPublicKnown(raw) { const k = PUB_ALIAS[norm(raw)]; return k ? CHAR_BY_KEY[k] : null; }
    function getCharPublic(raw) {
        const known = getCharPublicKnown(raw); if (known) return known;
        const display = String(raw || '').trim(); if (!display) return DEFAULT_CHAR;
        const id = slug(display) || 'unknown';
        return { key: 'VP_' + id.toUpperCase(), id, name: display, handle: display, aliases: [], rel: {}, nick: {}, overlays: [], palette: DEFAULT_PALETTE, virtual: true };
    }
    function getChar(raw) { // known character, or an on-the-fly one so new names never break a thread
        const known = getCharKnown(raw); if (known) return known;
        const display = String(raw || '').trim(); if (!display) return DEFAULT_CHAR;
        const id = slug(display) || 'unknown';
        const vKey = 'V_' + id.toUpperCase();
        if (!CHAR_BY_KEY[vKey]) CHAR_BY_KEY[vKey] = { key: vKey, id, name: display, handle: display, aliases: [], rel: {}, nick: {}, overlays: [], palette: DEFAULT_PALETTE, virtual: true };
        ALIAS[norm(display)] = ALIAS[norm(display)] || vKey;
        return CHAR_BY_KEY[vKey];
    }
    const charById = id => CHAR_BY_KEY[String(id).toUpperCase()] || getChar(id);
    // portrait: set in Phones & cast > the SillyTavern card/persona avatar (when the phone folder has none) > PhoneSim_<id>/profile__avatar
    const avatarUrl = (c, viewer = CUR_VIEWER) => {
        if (c && c.avatar) return CAN_SEE(c.avatar, viewer) ? imgUrl(c.avatar) : '';
        if (c && c.id) { const st = FIND(c.id, ['profile', 'avatar'], toks(), viewer); if (st === IMG_BLOCKED) return ''; if (st) return safeImgSrc(st); }
        const sa = ST_AVATAR(c); if (sa) return safeImgSrc(sa);
        const fp = fill(PATH.avatar, (c && (c.avatarId || c.id)) || 'unknown');
        return CAN_SEE(fp, viewer) ? imgUrl(fp) : '';
    };
    function bgUrls(c, viewer = CUR_VIEWER, { skipStBg = false } = {}) {
        const id = (c && (c.avatarId || c.id)) || 'unknown';
        // wallpaper layers: set/phone-folder wallpaper over the current SillyTavern chat background (omitted on light themed packs)
        const bgTail = skipStBg ? '' : cssUrl(safeImgSrc(ST_BG));
        const fd = c && c.id && !c.bgDay ? FIND(c.id, ['profile', 'wallpaper-day'], toks(), viewer) : '';
        const fnRaw = c && c.id && !c.bgNight && !c.bgDay ? FIND(c.id, ['profile', 'wallpaper-night'], toks(), viewer) : '';
        const fn = fnRaw || fd;
        const pick = p => (p && CAN_SEE(p, viewer)) ? imgUrl(p) : '';
        const day = fd === IMG_BLOCKED ? '' : (fd ? safeImgSrc(fd) : pick((c && c.bgDay) || fill(PATH.bgDay, id)));
        const night = fn === IMG_BLOCKED ? '' : (fn ? safeImgSrc(fn) : pick((c && (c.bgNight || c.bgDay)) || fill(PATH.bgNight, id)));
        const toCss = u => [cssUrl(safeImgSrc(u)), bgTail].filter(Boolean).map(x => `url('${x}')`).join(',') || 'none';
        return { day, night, dayCss: toCss(day), nightCss: toCss(night) };
    }
    const REL_FLIP = { teacher: 'student', student: 'teacher', boss: 'employee', employee: 'boss', parent: 'child', child: 'parent', mentor: 'mentee', mentee: 'mentor', guardian: 'ward', ward: 'guardian' };
    const hasNum = (c, id) => (c && isPlain(c.num) && hasOwn(c.num, id))
        ? !!c.num[id]
        : !!(c && ((isPlain(c.nick) && hasOwn(c.nick, id) && c.nick[id]) || (isPlain(c.rel) && hasOwn(c.rel, id) && c.rel[id])));
    const dmTitle = (owner, other) => (owner && isPlain(owner.nick) && other && hasOwn(owner.nick, other.id) && owner.nick[other.id]) || (other && (other.handle || other.name)) || '';

    const TEAMS = isPlain(story.teams) ? story.teams : {};
    const GROUPS = (Array.isArray(story.groups) ? story.groups : [])
        .filter(g => isPlain(g) && g.name)
        .map(g => ({ name: String(g.name), members: Array.isArray(g.members) ? [...g.members] : [], vibe: g.vibe || '', hideFromMe: !!g.hideFromMe, hidden: !!g.hidden }));
    GROUPS.forEach(g => {
        g.members = uniq(g.members.flatMap(m => {
            if (m == null) return [];
            const ms = String(m);
            if (ms.startsWith('@')) {
                const tk = ms.slice(1);
                return (!isBadKey(tk) && hasOwn(TEAMS, tk) && Array.isArray(TEAMS[tk])) ? TEAMS[tk].map(slug).filter(Boolean) : [];
            }
            const s = slug(ms);
            return s ? [s] : [];
        }));
        g.real = g.members.filter(m => !SYSTEM_IDS.has(m)); g.set = new Set(g.real); g.key = norm(g.name);
    });
    const findGroup = name => GROUPS.find(g => g.key === norm(name)) || null;
    function autoGroupName(ids, owner) {
        const first = id => { const c = charById(id); return String(c.handle || c.name).split(/\s+/)[0]; };
        const others = ids.filter(id => id !== owner.id);
        return others.slice(0, 3).map(first).join(', ') + (others.length > 3 ? ' +' + (others.length - 3) : '');
    }
    // -> { kind:'group'|'dm'|'self', title, members, contact, ckey }
    function resolveChat(owner, senderIds, override) {
        let people = uniq([owner.id, ...senderIds]).filter(id => id && !SYSTEM_IDS.has(id));
        const regulars = people.filter(id => !INTRUDER_IDS.has(id));
        if (regulars.length >= 2) people = regulars; // sam + alex + unknown -> still the Sam/Alex chat
        let g = null;
        if (override) g = findGroup(override) || { name: override, real: people, auto: true, forced: true };
        else if (people.length >= 2) {
            let exact = null, best = null;
            for (const gr of GROUPS) {
                if (!people.every(p => gr.set.has(p))) continue;
                if (gr.real.length === people.length) { exact = exact || gr; continue; }
                if (people.length > 2 && (!best || gr.real.length < best.real.length)) best = gr;
            }
            g = exact || best || (people.length > 2 ? { name: autoGroupName(people, owner), real: people, auto: true } : null);
        }
        const members = g ? uniq([owner.id, ...g.real, ...people]) : people; // owner ALWAYS in the chat
        if (members.length === 1) return { kind: 'self', title: 'Notes to self', members, contact: owner, ckey: 'D:' + owner.id };
        if (members.length === 2 && !(g && g.forced)) {
            const contact = charById(members.find(id => id !== owner.id));
            return { kind: 'dm', title: g && !g.auto ? g.name : dmTitle(owner, contact), pairName: g && !g.auto ? g.name : null, members, contact,
                ckey: 'D:' + [owner.id, contact.id].sort().join('+') };
        }
        return { kind: 'group', title: g.name, members, contact: null, ckey: 'G:' + norm(g.name), vibe: g.vibe || '' };
    }

    /* ---------------- emoji ---------------- */
    function emojiForTrigger(key, rnd, theme = CUR_THEME, resTheme = CUR_RES_THEME) {
        const k = String(key || '').trim().toLowerCase();
        if (!k || k === 'reactions') return '';
        const tk = EMOJI_TRIGGERS[k] ? String(EMOJI_TRIGGERS[k]).trim().toLowerCase() : '';
        const tb = theme ? emojiBankFor(theme) : null;
        const pickTheme = () => {
            if (!tb) return '';
            for (const ck of [k, tk]) {
                if (ck && ck !== 'reactions' && hasOwn(tb, ck) && Array.isArray(tb[ck]) && tb[ck].length) return pick(tb[ck], rnd);
            }
            return '';
        };
        const explicitThemeBank = !!(tb && (tb.id !== 'modern' || (resTheme && resTheme.sources && resTheme.sources.emojiBank && resTheme.sources.emojiBank !== 'default')));
        if (explicitThemeBank) {
            const hit = pickTheme();
            if (hit) return hit;
        }
        const bank = tk ? EMOJI_BANK[tk] : null;
        if (Array.isArray(bank) && bank.length) return pick(bank, rnd);
        return explicitThemeBank ? '' : pickTheme();
    }
    function applyEmoji(text, rnd, theme = CUR_THEME, resTheme = CUR_RES_THEME) { // [angry] -> emoji/kaomoji. Leaves command tags and character names alone.
        return String(text || '').replace(/\[([^\]]+)\]/g, (full, inner) => {
            const k = inner.trim(), u = k.toUpperCase();
            if (/^(MEME-|MECH-|SOCIAL[:-]|EMOJI:|GIF:|CALLBACK(?:\s*[:-]|$)|SHARE:|QUOTE:|VOICE:|LOC:|DRAFT:|UNSENT(?::|$)|\+)/.test(u) || ['TXTT', 'TYPING', 'SOCEVT'].includes(u)) return full;
            if (getCharKnown(k)) return full;
            return emojiForTrigger(k, rnd, theme, resTheme) || full;
        });
    }
    function reactionEmoji(k, theme = CUR_THEME, resTheme = CUR_RES_THEME) { const t = String(k || '').trim(); return REACTIONS[t.toLowerCase()] || (/^[a-z0-9_-]+$/i.test(t) ? emojiForTrigger(t, null, theme, resTheme) || '👍' : t); }
    const memePath = id => { const k = String(id).toUpperCase(); const mid = MEME_ALIASES[k] || String(id).toLowerCase(); const st = FIND('shared', ['meme', mid], toks(), CUR_VIEWER); if (st === IMG_BLOCKED) return ''; return st || imgUrl(fill(PATH.meme, mid)); };

    /* ---------------- D – parser ---------------- */
    const MECH_RE = /^\[MECH-([A-Z0-9_]+)(?::\s*"([^"]*)")?\]$/i;
    function detectMech(text) {
        const t = String(text || '').trim(); let m = t.match(MECH_RE);
        if (m) return { code: m[1].toUpperCase(), label: m[2] || '' };
        m = t.match(/^\[(STATUS|EVENT)(?::\s*"([^"]*)")?\]$/i);
        return m ? { code: m[1].toUpperCase(), label: m[2] || '' } : null;
    }
    function detectMeme(text) {
        const s = String(text || '').trim(), Q = '["“”]', CAP = '([^"“”]*)';
        let m = s.match(new RegExp('\\[MEME-([A-Za-z0-9_-]+)\\]\\s*' + Q + CAP + Q + '(?:\\s*' + Q + CAP + Q + ')?', 'i'));
        if (m) return { template: m[1].toUpperCase(), top: m[2] || '', bottom: m[3] || '' };
        m = s.match(/^\[MEME-([A-Za-z0-9_-]+)\]$/i);
        return m ? { template: m[1].toUpperCase(), top: '', bottom: '' } : null;
    }
    function detectSocial(text) {
        const s = String(text || '').trim(); const m = s.match(/^\[SOCIAL[:\-]\s*([^\]]+)\]$/i);
        if (m && m[1].trim()) return { type: 'IMAGE', trigger: m[1].trim().replace(/\s+/g, '-') };
        const em = s.match(/^\[(?:EMOJI|GIF)[:]\s*([^\]]+)\]$/i); // v4.52: picture reaction tag
        if (em && em[1].trim()) return { type: 'IMAGE', trigger: em[1].trim().replace(/\s+/g, '-'), reaction: true };
        return /^\[SocEVT\]$/i.test(s) ? { type: 'EVENT' } : null;
    }
    const EVENT_RE = /^\[(DAY|CALL|ALERT|BLOCK|BLOCKED|UNSENT|DRAFT|LOC|CRACK|WEATHER|FX|APP|NEWS|SEARCH|WORK|NOTE|POST|JOBS|GUILD)(?::\s*([\s\S]*))?\]$/i;
    function detectEvent(text) {
        const m = String(text || '').trim().match(EVENT_RE); if (!m) return null;
        const raw = (m[2] || '').trim();
        const args = (m[2] || '').split('|').map(stripQuotes);
        return { type: m[1].toUpperCase(), arg: args[0] || '', args, raw };
    }
    const stripOuterQuotes = s => {
        const t = String(s || '').trim();
        if (t.length >= 2) {
            const a = t[0], b = t[t.length - 1];
            if ((a === '"' && b === '"') || (a === "'" && b === "'") || (a === '\u201C' && b === '\u201D')) return t.slice(1, -1).trim();
        }
        return t;
    };
    function parseTimePrefix(body) { // "HH:MM(:SS)** rest" ; SS = reveal delay seconds for [TXTT]
        const m = String(body || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{1,3}))?\s*\*\*\s*([\s\S]*)$/);
        if (!m) return null;
        const h = clamp(parseInt(m[1], 10) || 0, 0, 23), mi = clamp(parseInt(m[2], 10) || 0, 0, 59);
        const d = m[3] != null ? parseInt(m[3], 10) : null;
        return { time: pad2(h) + ':' + pad2(mi), hour: h, delayMs: d != null && d >= 0 ? d * 1000 : null, rest: (m[4] || '').trim() };
    }
    /** v4.57: "11:35 seen." / "(11:35) seen." -> a time the writer put at the start of the text; it belongs on the bubble, not in it. */
    function innerTime(text) {
        const m = String(text || '').trim().match(/^\(?(\d{1,2}):(\d{2})\)?\s*[-–—|]?\s+(\S[\s\S]*)$/);
        if (!m || +m[1] > 23 || +m[2] > 59) return null;
        const h = parseInt(m[1], 10), mi = parseInt(m[2], 10);
        return { time: pad2(h) + ':' + pad2(mi), hour: h, delayMs: null, rest: m[3].trim() };
    }
    function parseHeader(headerRaw) {
        let h = String(headerRaw || '');
        if (h.indexOf(':') === -1 && h.indexOf('-') !== -1) h = h.split('-').map(s => s.trim()).filter(Boolean).join(':');
        const parts = h.split(':').map(s => s.trim()).filter(Boolean);
        const owner = getChar(parts[0] || ''); let mode = null; const moods = [], explicitFx = []; const flags = {};
        parts.slice(1).forEach(t => {
            const eq = t.indexOf('=');
            if (eq > 0) { flags[t.slice(0, eq).trim().toUpperCase()] = t.slice(eq + 1).trim(); return; }
            const rawU = t.toUpperCase().replace(/[^A-Z_]/g, ''); const u = TAG_ALIASES_ALL[rawU] || rawU;
            if (!mode && (u === 'DAY' || u === 'NIGHT')) mode = u;
            else if (u) { moods.push(u); explicitFx.push((rawU === 'CRACK' || rawU === 'CRACKED') ? 'CRACK' : u); }
        });
        return { owner, mode, moods, explicitFx, flags };
    }
    function extractStoryDay(text) {
        const t = String(text || ''); const m = t.match(/\[[^\]]*?\bDay\s+(\d+)\b[^\]]*\]/i) || t.match(/\bDay\s+(\d+)\b/i);
        const n = m ? parseInt(m[1], 10) : NaN; return n > 0 ? n : null;
    }

    // ctxText = the whole chat message (narration) – used for "Day 12" and auto-weather.
    function parseThread(rawIn, ctxText, popts) {
        popts = popts || {};
        const raw = sanitizeRawText(rawIn); if (!raw) return null;
        const hm = raw.match(HEADER_RE); if (!hm) return null;
        const head = parseHeader(hm[1] || hm[2]); const owner = head.owner;
        const rnd = seeded(raw);
        let after = raw.slice(hm.index + hm[0].length);
        after = after.replace(/[ \t]*(\[[^\[\]\n]{1,40}\]\s*\d{1,2}:\d{2}(?::\d{1,3})?\s*\*\*)/g, '\n$1');

        const messages = [], txBlocks = [], alerts = [], feeds = Object.create(null);
        const moods = new Set(head.moods), explicitFx = new Set(head.explicitFx || []); const senders = [];
        let activeTx = null, lastSpeaker = owner, draft = null;
        let cachedParseRes = null;
        const getParseTheme = () => {
            if (cachedParseRes) return cachedParseRes;
            if (popts.theme && typeof popts.theme === 'object') {
                cachedParseRes = popts.theme.theme ? popts.theme : { theme: popts.theme, sources: { emojiBank: 'explicit' } };
            } else {
                cachedParseRes = themeFor(owner.id);
            }
            return cachedParseRes;
        };
        const feed = (id, item) => {
            const k = String(id || '').trim().toLowerCase();
            if (!k || isBadKey(k)) return;
            if (!feeds[k]) feeds[k] = [];
            feeds[k].push(item);
        };
        const lastMsg = () => { for (let i = messages.length - 1; i >= 0; i--) if (messages[i].kind !== 'event') return messages[i]; return null; };
        const addReaction = (speaker, k) => { const t = lastMsg(); if (t) { const pr = getParseTheme(); (t.reacts || (t.reacts = [])).push({ e: reactionEmoji(k, pr && pr.theme, pr), by: speaker.handle }); } };
        const newBlock = (speaker, typingMs) => {
            activeTx = { id: 'tx-' + hash32(raw + txBlocks.length), initialSpeakerKey: speaker.key, typingMs: typingMs != null ? typingMs : TXTT.typingMs,
                messageMs: TXTT.messageMs, interMs: TXTT.interMs, anchorIndex: messages.length, messageIndexes: [] };
            txBlocks.push(activeTx);
        };
        const pushMsg = msg => { if (activeTx) { msg.txBlockId = activeTx.id; activeTx.messageIndexes.push(messages.length); } messages.push(msg); };

        function handleEvent(ev, speaker, time) {
            const base = { cfg: speaker, time: time || null, kind: 'event', ev: ev.type };
            switch (ev.type) {
                case 'CALL': {
                    const [who, st] = ev.arg.split(':').map(s => s.trim()); let other = who ? getChar(who) : speaker; let state = (st || 'ring').toLowerCase();
                    if (other.key === owner.key) { state = state === 'ring' ? 'outgoing' : state; other = speaker.key !== owner.key ? speaker : (charById(senders.find(id => id !== owner.id) || owner.id)); }
                    if (!SYSTEM_IDS.has(other.id) && other.key !== owner.key) senders.push(other.id);
                    messages.push(Object.assign(base, { other, state: /voice/.test(state) ? 'voicemail' : /miss/.test(state) ? 'missed' : /out|dial/.test(state) ? 'outgoing' : /decl|reject/.test(state) ? 'declined' : 'ring',
                        transcript: ev.args[1] || '' }));
                    break; }
                case 'DAY': messages.push(Object.assign(base, { label: ev.args.join(' · ') })); break;
                case 'ALERT': {
                    const two = ev.args.length > 1;
                    const hasCb = /\[callback/i.test(ev.raw || '');
                    const pipe = hasCb ? ev.raw.indexOf('|') : -1;
                    const brk = hasCb ? ev.raw.indexOf('[') : -1;
                    const hasAppPipe = hasCb ? (pipe >= 0 && (brk < 0 || pipe < brk)) : two;
                    const txt = hasCb ? stripOuterQuotes(hasAppPipe ? ev.raw.slice(pipe + 1) : ev.raw) : (two ? ev.args[1] : ev.args[0]);
                    const a = { app: hasAppPipe ? ev.args[0] : 'Notification', text: txt };
                    alerts.push(a); messages.push(Object.assign(base, { alert: a }));
                    break;
                }
                case 'BLOCK': messages.push(Object.assign(base, { who: getChar(ev.arg || speaker.id) })); break;
                case 'BLOCKED': messages.push(base); break;
                case 'UNSENT': {
                    if (speaker.id && !SYSTEM_IDS.has(speaker.id)) senders.push(speaker.id);
                    const ghost = /\[callback/i.test(ev.raw || '') ? stripOuterQuotes(ev.raw) : ev.arg;
                    pushMsg({ cfg: speaker, time, kind: 'unsent', ghost });
                    break;
                }
                case 'LOC': if (speaker.id && !SYSTEM_IDS.has(speaker.id)) senders.push(speaker.id); pushMsg({ cfg: speaker, time, kind: 'loc', place: ev.arg || 'Shared location', src: `[LOC:${ev.arg || 'Shared location'}]` }); break;
                case 'DRAFT': draft = /\[callback/i.test(ev.raw || '') ? stripOuterQuotes(ev.raw) : ev.arg; break;
                case 'CRACK': moods.add('BROKEN'); explicitFx.add('CRACK'); break;
                case 'WEATHER': case 'FX': ev.args.join(':').split(/[:,\s]+/).forEach(t => { const rawU = t.toUpperCase().replace(/[^A-Z_]/g, ''); const u = TAG_ALIASES_ALL[rawU] || rawU; if (u) { moods.add(u); explicitFx.add((rawU === 'CRACK' || rawU === 'CRACKED') ? 'CRACK' : u); } }); break;
                case 'APP': feed(String(ev.args[0] || 'notes').toLowerCase(), ev.args.length > 2 ? ev.args.slice(1) : ev.args[1] || ''); break;
                case 'SEARCH': feed('browser', [ev.args[0], ev.args[1] || '']); break;
                case 'POST': feed('social', ev.args.length > 1 ? [ev.args[0], ev.args[1]] : [speaker.id, ev.args[0]]); break;
                default: feed(APP_SHORTCUTS[ev.type] || 'notes', ev.arg);
            }
        }

        for (const lineRaw of after.split(/\r?\n/)) {
            const line = lineRaw.trim(); if (!line || /^```/.test(line)) continue;
            const ev0 = detectEvent(line); if (ev0) { handleEvent(ev0, lastSpeaker, null); continue; }
            const r0 = line.match(/^\[\+\s*([^\]]+)\]$/); if (r0) { addReaction(lastSpeaker, r0[1]); continue; }
            const soc0 = detectSocial(line); if (soc0) { pushMsg({ cfg: lastSpeaker, time: null, kind: 'social', social: soc0 }); continue; }
            const cb0 = parseCallbackToken(line, { allowQuotePrefix: false }); if (cb0) { pushMsg({ cfg: lastSpeaker, time: null, kind: 'callback', callback: cb0, src: line, text: line }); continue; }

            let m = line.match(/^\[([^\]]+)\]\s*([\s\S]*)$/); let useLast = false;
            if (!m) {
                const last = messages[messages.length - 1];
                // a new line that starts with a time is the same person's next text, with that time on its bubble
                if (innerTime(line) && last && last.kind === 'text' && lastSpeaker) { m = [line, '', line]; useLast = true; }
                else { if (last && last.kind === 'text') { last.text += '\n' + line; last._cont = true; } continue; }
            }
            const speakerRaw = useLast ? '' : m[1].trim(), body = m[2].trim(); let tp = parseTimePrefix(body);
            if (tp) { const it = innerTime(tp.rest); if (it) tp = Object.assign({}, tp, { time: it.time, hour: it.hour, rest: it.rest }); }
            else if (useLast || getCharKnown(speakerRaw)) tp = innerTime(body);
            if (!useLast && speakerRaw.toUpperCase() === 'TXTT') { newBlock(lastSpeaker, tp && tp.delayMs); continue; }
            if (!useLast && !tp && !getCharKnown(speakerRaw)) { const last = messages[messages.length - 1]; if (last && last.kind === 'text') { last.text += '\n' + line; last._cont = true; } continue; }

            const speaker = useLast ? lastSpeaker : getChar(speakerRaw); lastSpeaker = speaker; if (!SYSTEM_IDS.has(speaker.id)) senders.push(speaker.id);
            const time = tp ? tp.time : null; let text = tp ? tp.rest : body;
            if (/^\[TXTT\]$/i.test(text)) { newBlock(speaker, tp && tp.delayMs); continue; }
            const ev = detectEvent(text); if (ev) { handleEvent(ev, speaker, time); continue; }
            const r1 = text.match(/^\[\+\s*([^\]]+)\]$/); if (r1) { addReaction(speaker, r1[1]); continue; }
            const r2 = text.match(/^([\s\S]*?)\s*\[\+\s*([^\]]+)\]\s*$/);
            if (r2 && r2[1]) { addReaction(speaker, r2[2]); text = r2[1]; }

            const msg = { cfg: speaker, time, hour: tp ? tp.hour : null, kind: 'text', text, src: text, delayMs: tp ? tp.delayMs : null };
            if (/^\[TYPING\]$/i.test(text)) { msg.kind = 'typing'; msg.text = ''; }
            else if ((msg.meme = detectMeme(text))) msg.kind = 'meme';
            else if ((msg.mech = detectMech(text))) msg.kind = 'mech';
            else if ((msg.social = detectSocial(text))) msg.kind = 'social';
            else if ((msg.callback = parseCallbackToken(text, { allowQuotePrefix: false }))) msg.kind = 'callback';
            else if (text.includes('[')) { const pr = getParseTheme(); msg.text = applyEmoji(text, rnd, pr && pr.theme, pr); }
            pushMsg(msg);
        }
        if (!messages.length && !txBlocks.length && !draft && !Object.keys(feeds).length && !popts.allowEmpty) return null;
        const withIds = String(head.flags.WITH || '').split(/[,+]/).map(x => x.trim()).filter(Boolean).map(x => getChar(x).id);

        const hours = messages.filter(x => typeof x.hour === 'number').map(x => x.hour);
        let mode = head.mode || 'DAY';
        if (hours.length) { const a = timeOfDayFromHour(Math.min(...hours)), b = timeOfDayFromHour(Math.max(...hours)); mode = a === b ? a : MIXED_FALLBACK; }

        const narr = String(ctxText || '').replace(raw, ' ');
        if (S.autoWeather && !['RAIN', 'SNOW'].some(t => moods.has(t))) {
            if (/\b(rain(ing|s|y|drops?)?|downpour|drizzl\w*|thunderstorm|storm(ing|y)?)\b/i.test(narr)) moods.add('RAIN');
            else if (/\b(snow(ing|fall|flakes?)?|blizzard)\b/i.test(narr)) moods.add('SNOW');
        }
        if (S.autoHackFx && senders.some(id => INTRUDER_IDS.has(id))) moods.add('HACK');

        const chat = resolveChat(owner, [...senders, ...withIds], head.flags.GROUP || head.flags.CHAT);
        // a photo rule's "never share with": a picture never shows in a chat that has one of those people in it
        const NEVER = buildNeverMap(story.photoNever);
        const chatMems = Array.isArray(chat.members) ? chat.members : [];
        if (Object.keys(NEVER).length) {
            messages.forEach(mm => {
                if (mm.kind === 'social' && mm.social && mm.social.trigger && isNeverForAny(mm.social.trigger, chatMems, NEVER)) {
                    mm.social = { type: 'EVENT', trigger: '' };
                    mm.src = '';
                    mm.text = '';
                }
                if (mm.kind === 'callback' && mm.callback) {
                    if (mm.callback.id && isNeverForAny(mm.callback.id, chatMems, NEVER)) {
                        mm.callback = { blocked: true };
                        mm.src = '';
                        mm.text = '';
                    } else {
                        mm.callback = scrubCallbackObj(mm.callback, chatMems, NEVER);
                        if (typeof mm.text === 'string') mm.text = scrubNeverText(mm.text, chatMems, NEVER);
                        if (typeof mm.src === 'string') mm.src = scrubNeverText(mm.src, chatMems, NEVER);
                    }
                }
                if (mm.kind === 'unsent' && typeof mm.ghost === 'string') {
                    mm.ghost = scrubNeverText(mm.ghost, chatMems, NEVER);
                }
                if (mm.kind === 'text') {
                    if (typeof mm.text === 'string') mm.text = scrubNeverText(mm.text, chatMems, NEVER);
                    if (typeof mm.src === 'string') mm.src = scrubNeverText(mm.src, chatMems, NEVER);
                }
            });
            if (typeof draft === 'string') draft = scrubNeverText(draft, chatMems, NEVER);
        }
        const day = head.flags.DAY ? parseInt(head.flags.DAY, 10) : extractStoryDay(ctxText || raw);
        const lastTimed = [...messages].reverse().find(x => x.time);
        const hasBatFlag = head.flags.BATTERY !== undefined && head.flags.BATTERY !== null && String(head.flags.BATTERY).trim() !== '';
        const batFlagNum = hasBatFlag ? parseInt(head.flags.BATTERY, 10) : NaN;
        const parsedEmojiBank = (cachedParseRes && cachedParseRes.theme && cachedParseRes.theme.emojiBank) ? String(cachedParseRes.theme.emojiBank) : '';
        return { owner, mode, moods: [...moods], explicitFx: [...explicitFx], flags: head.flags, chat, ckey: chat.ckey, alerts, feeds, txBlocks, messages, draft, raw,
            _emojiBank: parsedEmojiBank,
            day: Number.isFinite(day) ? day : null, headerTime: lastTimed ? lastTimed.time : null, seed: hash32(raw),
            battery: moods.has('DEAD') ? 0 : (hasBatFlag ? clamp(Number.isFinite(batFlagNum) ? batFlagNum : 50, 0, 100) : (moods.has('LOWBATT') ? 9 : defaultBatteryFor(owner.id))) };
    }

    /* ---------------- E – summaries for the memory file ---------------- */
    const summarizeCallback = (cb, members, neverMap = activeNeverMap()) => {
        if (!cb || typeof cb !== 'object' || cb.blocked) return '📷 (photo moment)';
        if (cb.id && isNeverForAny(cb.id, members, neverMap)) return '📷 (photo moment)';
        const sc = scrubCallbackObj(cb, members, neverMap);
        const cap = sc.mode === 'meme'
            ? [sc.top, sc.bottom].filter(x => typeof x === 'string' && x).join(' / ')
            : (sc.mode === 'caption' && typeof sc.caption === 'string' ? sc.caption : '');
        return cap ? `↩ Throwback: ${cap}` : '↩ Throwback photo';
    };
    function summarizeText(raw, members) {
        const NEVER = buildNeverMap(story.photoNever);
        const scrubbed = scrubNeverText(String(raw == null ? '' : raw), members, NEVER);
        const p = parseInlineMessage(scrubbed);
        if (p.kind === 'unsent') return '(unsent a message)';
        const qPre = p.quote ? `[QUOTE:${p.quote.who}|${p.quote.text}] ` : '';
        if (p.kind === 'social') return `${qPre}📷 Photo`;
        if (p.kind === 'callback') return `${qPre}${summarizeCallback(p.callback, members, NEVER)}`;
        if (p.kind === 'share') {
            const sh = p.share;
            const sUrl = safeDisplayUrl(sh.url || '');
            const sImg = (sh.img && !isNeverForAny(sh.img, members, NEVER)) ? safeImgSrc(sh.img, { allowBlob: false }) : '';
            const safeImg = (/^data:/i.test(sImg) && sImg.length > 160) ? '' : sImg;
            return `${qPre}[SHARE:${[sh.kind, sh.title, sh.snippet, sUrl, safeImg, sh.source].join('|')}]`;
        }
        if (p.kind === 'voice') {
            return `${qPre}[VOICE:${p.voice.durationSec}s|${p.voice.transcript}]`;
        }
        if (p.kind === 'loc') {
            return p.quote ? `${qPre}[LOC:${p.place}]` : `📍 ${p.place}`;
        }
        return scrubbed;
    }
    function summarize(th) {
        const mems = (th && th.chat && Array.isArray(th.chat.members)) ? th.chat.members : [];
        const NEVER = buildNeverMap(story.photoNever);
        const lines = th.messages.filter(m => ['text', 'meme', 'social', 'callback', 'loc', 'unsent'].includes(m.kind) || (m.kind === 'event' && m.ev === 'CALL')).map(m => ({
            sid: m.cfg.id, time: m.time || '',
            text: m.kind === 'meme' ? `[meme: ${[m.meme.top, m.meme.bottom].filter(Boolean).join(' / ') || m.meme.template.toLowerCase()}]`
                : m.kind === 'social' ? '📷 Photo'
                    : m.kind === 'callback' ? summarizeCallback(m.callback, mems, NEVER)
                        : m.kind === 'loc' ? '📍 ' + m.place
                            : m.kind === 'unsent' ? '(unsent a message)'
                                : m.kind === 'event' ? `📞 ${m.state} call${m.transcript ? ': “' + m.transcript + '”' : ''}` : summarizeText(m.text, mems),
        }));
        return { ckey: th.ckey, kind: th.chat.kind, title: th.chat.title, pairName: th.chat.pairName || null, members: th.chat.members, owner: th.owner.id, lines, time: th.headerTime || '', day: th.day };
    }

    /* ---------------- F – renderer ---------------- */
    function locationForDay(d) { const L = W.locations && W.locations.length ? W.locations : [{ fromDay: 1, label: '' }]; let label = L[0].label; if (d) L.forEach(l => { if (d >= l.fromDay) label = l.label; }); return label; }
    const imgFallbackAttr = `data-fba="${esc(safeImgSrc(imgUrl(PATH.memeFallback)))}" data-fbb="${esc(safeImgSrc(imgUrl(PATH.memePlaceholder)))}"`;
    const hideImg = 'data-fallback-vis="1"';
    const ava = (c, cls) => `<div class="${cls}"><img src="${esc(safeImgSrc(avatarUrl(c)))}" alt="" ${hideImg}><b>${esc(c.emoji || String(c.handle || c.name || '?').trim().charAt(0).toUpperCase())}</b></div>`;

    const innerMeme = m => `<div class="qt-meme-card"><img class="qt-meme-img" src="${esc(safeImgSrc(memePath(m.template)))}" alt="" ${imgFallbackAttr}><div class="qt-meme-caption-top">${esc(m.top)}</div><div class="qt-meme-caption-bottom">${esc(m.bottom)}</div></div>`;
    function innerMech(mech) {
        const c = mech.code; const desc = mech.label || (c === 'D20' ? 'Roll a D20 check.' : c === 'D100' ? 'Roll a D100 check.' : c === 'STATUS' ? 'Status updated.' : c === 'EVENT' ? 'Event hook active.' : 'Custom mech.');
        return `<div class="qt-mech-chip" data-mech-code="${esc(c)}" data-mech-roll="pending"><span class="qt-mech-code">${esc(c)}</span><span class="qt-mech-text">${esc(desc)}</span></div>`;
    }
    const innerSocial = (trigger, owner) => {
        const u = photoUrls(trigger, owner).map(x => safeImgSrc(x)).filter(Boolean);
        const cap = String(trigger).replace(/[-_]+/g, ' ');
        return `<figure class="qt-social-card" data-act="view" data-src="${esc(u[0] || '')}" data-fb="${esc(u[1] || '')}" data-photo-id="${esc(trigger)}" data-photo-img="${esc(trigger)}" data-cap="${esc(cap)}"><img class="qt-social-img" src="${esc(u[0] || '')}" data-social-img="1" data-fb="${esc(u[1] || '')}" alt="${esc(trigger)}"><figcaption>📷 ${esc(cap)}</figcaption></figure>`;
    };
    const innerLoc = place => `<div class="qt-map"><div class="qt-map-grid"></div><div class="qt-map-pin">📍</div></div><div class="qt-map-label">${esc(place)}<small>Shared location · Live</small></div>`;
    const inlineHelpersFor = (ownerId, members = CUR_MEMBERS) => {
        const memList = Array.isArray(members) ? members : [];
        return {
            photoUrl,
            photoUrls,
            callbackUrls,
            callbackBadge: CUR_CB_BADGE,
            hasSpoiler: HAS_SPOILER,
            isNeverFor: (id, viewer) => isNeverFor(id, viewer) || isNeverForAny(id, memList),
            viewer: CUR_VIEWER || '',
            members: memList,
            ownerId: ownerId || '',
            interactive: CUR_INTERACTIVE,
            innerLoc,
            innerSocial,
        };
    };

    function safeCallbackRaw(cb, srcText, senderId) {
        if (!cb || typeof cb !== 'object' || cb.blocked || cb.bare) return null;
        const cid = typeof cb.id === 'string' ? cb.id.trim() : '';
        if (!cid || isBadKey(cid) || isNeverForAny(cid, CUR_MEMBERS)) return null;
        const urls = callbackUrls(cid, senderId || '', CUR_VIEWER).map(u => safeImgSrc(u)).filter(Boolean);
        if (!urls.length) return null;
        const sc = scrubCallbackObj(cb, CUR_MEMBERS);
        if (HAS_SPOILER(cid) || HAS_SPOILER(cid.replace(/[-_]+/g, ' '))) return null;
        for (const k of ['stamp', 'top', 'bottom', 'caption']) {
            if (typeof sc[k] === 'string' && sc[k].trim() && HAS_SPOILER(sc[k])) return null;
        }
        if (sc === cb && typeof srcText === 'string' && srcText.trim()) {
            const trimmedSrc = srcText.trim();
            const cleanSrc = scrubNeverText(trimmedSrc, CUR_MEMBERS);
            if (cleanSrc === trimmedSrc && !HAS_SPOILER(cleanSrc)) {
                const parsedSrc = parseCallbackToken(cleanSrc, { allowQuotePrefix: false });
                if (parsedSrc && !parsedSrc.bare && parsedSrc.id && parsedSrc.id.toLowerCase() === cid.toLowerCase()) {
                    return cleanSrc;
                }
            }
        }
        return formatCallbackToken(sc) || null;
    }
    function bubbleRow(ownerKey, msg, inner, cls, meta) {
        const own = msg.cfg.key === ownerKey, side = own ? 'right' : 'left';
        const senderId = (msg.cfg && msg.cfg.id) || '';
        const raw0 = msg.kind === 'text' ? (msg.src != null ? msg.src : msg.text)
            : (msg.kind === 'social' && msg.social && msg.social.trigger && !isNeverForAny(msg.social.trigger, CUR_MEMBERS) ? '[SOCIAL:' + msg.social.trigger + ']'
            : (msg.kind === 'callback' ? safeCallbackRaw(msg.callback, msg.src, senderId)
            : (msg.kind === 'loc' ? (msg.src || '[LOC:' + (msg.place || '') + ']') : null)));
        let raw = (msg.kind === 'text' && typeof raw0 === 'string') ? scrubNeverText(raw0, CUR_MEMBERS) : raw0;
        if (msg.kind === 'text' && typeof raw === 'string' && /\[callback/i.test(raw)) {
            const parsed = parseInlineMessage(raw.trim());
            if (parsed.kind === 'callback') {
                if (!safeCallbackRaw(parsed.callback, null, senderId)) raw = null;
                else if (parsed.quote && HAS_SPOILER(`${parsed.quote.who} ${parsed.quote.text}`)) raw = null;
            }
        }
        const msgKey = (CUR_CKEY && raw != null && msg.cfg && msg.cfg.id)
            ? messageReactionKey(CUR_CKEY, { id: msg.id || '', who: msg.cfg.id, time: msg.time || '', raw }) : '';
        const mergedReacts = [...(Array.isArray(msg.reacts) ? msg.reacts : [])];
        if (msgKey && CUR_REACTS && hasOwn(CUR_REACTS, msgKey) && Array.isArray(CUR_REACTS[msgKey])) {
            for (const r of CUR_REACTS[msgKey]) {
                if (r && r.emoji) mergedReacts.push({ e: r.emoji, by: r.by ? charById(r.by).handle : '' });
            }
        }
        const reacts = mergedReacts.length ? `<div class="qt-reacts" title="${esc(mergedReacts.map(r => r.by).filter(Boolean).join(', '))}">${mergedReacts.map(r => esc(r.e)).join('')}</div>` : '';
        const metaTxt = [msg.time, meta].filter(Boolean).join(' · ');
        const editable = raw != null && msg.cfg && msg.cfg.id
            ? ` data-who="${esc(msg.cfg.id)}" data-handle="${esc(msg.cfg.handle)}" data-own="${own ? 1 : 0}" data-time="${esc(msg.time || '')}" data-ckey="${esc(CUR_CKEY)}" data-msg-key="${esc(msgKey)}" data-raw="${esc(raw)}"` : '';
        return `<div class="qt-row qt-row--${side}">${own ? '' : ava(msg.cfg, 'qt-avatar-bubble')}<div class="qt-bubble ${cls || ''}"${editable}><div class="qt-author">${esc(msg.cfg.handle)}</div>${inner}${reacts}</div></div>` +
            (metaTxt ? `<div class="qt-row-meta qt-row-meta--${side}${/Not delivered/.test(meta || '') ? ' is-fail' : ''}">${esc(metaTxt)}</div>` : '');
    }
    const sysRow = (html, cls) => `<div class="qt-row qt-row--system"><div class="qt-bubble qt-bubble--system ${cls || ''}">${html}</div></div>`;

    function callRow(msg, ownerKey, owner) {
        const o = isPlain(msg && msg.other) ? msg.other : DEFAULT_CHAR;
        const t = msg.time ? ' · ' + esc(msg.time) : '', nm = owner ? dmTitle(owner, o) : o.handle;
        const data = `data-name="${esc(nm)}" data-ava="${esc(safeImgSrc(avatarUrl(o)))}" data-transcript="${esc(msg.transcript || '')}"`;
        if (msg.state === 'outgoing') return sysRow(`📞 Outgoing call to ${esc(o.handle)}${t}${msg.transcript ? `<div class="qt-vm-text">“${esc(msg.transcript)}”</div>` : ''}`);
        if (msg.state === 'missed') return sysRow(`<span class="qt-red">📵 Missed call</span> from ${esc(o.handle)}${t}`, 'qt-call-log');
        if (msg.state === 'declined') return sysRow(`📵 Declined call from ${esc(o.handle)}${t}`);
        if (msg.state === 'voicemail') return sysRow(`<details><summary>📼 Voicemail from ${esc(o.handle)}${t} ▸</summary><div class="qt-vm-text">“${esc(msg.transcript || '…')}”</div></details>`, 'qt-call-log');
        return `<div class="qt-row qt-row--system"><div class="qt-call glass" data-state="ring" ${data}>${ava(o, 'qt-call-ava')}<div class="qt-call-info"><div class="qt-call-name">${esc(o.handle)}</div><div class="qt-call-status">Incoming call…${t}</div></div><button type="button" class="qt-btn qt-btn--green" data-act="opencall" aria-label="Open call">✆</button></div></div>`;
    }

    function renderMessage(ownerKey, msg, meta) {
        if (msg.kind === 'event') {
            if (msg.ev === 'DAY') return msg.label ? `<div class="qt-divider qt-daystamp">${esc(msg.label)}</div>` : '';
            if (msg.ev === 'CALL') return callRow(msg, ownerKey, CHAR_BY_KEY[ownerKey]);
            if (msg.ev === 'ALERT') { const lbl = CUR_APP_LABEL ? CUR_APP_LABEL(msg.alert.app, msg.alert.app) : msg.alert.app; const aTxt = typeof msg.alert.text === 'string' ? scrubNeverText(msg.alert.text, CUR_MEMBERS) : msg.alert.text; return sysRow('🔔 ' + esc(lbl) + ' · ' + esc(aTxt)); }
            if (msg.ev === 'BLOCK') return sysRow('🚫 ' + (msg.cfg.key === ownerKey ? 'You' : esc(msg.cfg.handle)) + ' blocked ' + esc(msg.who.handle), 'qt-bubble--danger');
            if (msg.ev === 'BLOCKED') return sysRow('⚠️ This contact is no longer receiving your messages.', 'qt-bubble--danger');
            return '';
        }
        switch (msg.kind) {
            case 'meme': return bubbleRow(ownerKey, msg, innerMeme(msg.meme), 'qt-bubble--meme', meta);
            case 'mech': return bubbleRow(ownerKey, msg, innerMech(msg.mech), 'qt-bubble--mech');
            case 'loc': return bubbleRow(ownerKey, msg, innerLoc(msg.place), 'qt-bubble--loc', meta);
            case 'unsent': { const ghost = typeof msg.ghost === 'string' ? scrubNeverText(msg.ghost, CUR_MEMBERS) : ''; return sysRow(`<span class="qt-unsent" data-ghost="${esc(ghost)}">${msg.cfg.key === ownerKey ? 'You unsent a message' + (ghost ? ' <u>· tap</u>' : '') : esc(msg.cfg.handle) + ' unsent a message' + (ghost ? ' <u>· you saw it</u>' : '')}</span>`); }
            case 'social': return (!msg.social || msg.social.type === 'EVENT' || isNeverForAny(msg.social.trigger, CUR_MEMBERS)) ? sysRow('📷 (photo moment)') : bubbleRow(ownerKey, msg, innerSocial(msg.social.trigger, msg.cfg && msg.cfg.id), 'qt-bubble--social', meta);
            case 'callback': return (!msg.callback || msg.callback.blocked || (msg.callback.id && isNeverForAny(msg.callback.id, CUR_MEMBERS))) ? sysRow('📷 (photo moment)') : bubbleRow(ownerKey, msg, renderCallbackCard(scrubCallbackObj(msg.callback, CUR_MEMBERS), inlineHelpersFor(msg.cfg && msg.cfg.id)), 'qt-bubble--social qt-bubble--callback', meta);
            case 'typing': return bubbleRow(ownerKey, msg, '<div class="qt-dots"><i></i><i></i><i></i></div>', 'qt-bubble--typing');
            default: {
                const curBankId = (CUR_THEME && CUR_THEME.emojiBank) ? String(CUR_THEME.emojiBank) : '';
                let msgText = (typeof msg.text === 'string' && msg.text.includes('[')) ? scrubNeverText(msg.text, CUR_MEMBERS) : msg.text;
                if (!msg._cont && typeof msg.src === 'string' && msg.src.includes('[') && CUR_THEME && CUR_TH_EMOJI_BANK !== curBankId) {
                    const safeSrc = scrubNeverText(msg.src, CUR_MEMBERS);
                    msgText = applyEmoji(safeSrc, seeded(`${CUR_TH_SEED}:${msg.time || ''}:${safeSrc}`), CUR_THEME, CUR_RES_THEME);
                }
                const body = renderInlineMessageBody(msgText, inlineHelpersFor(msg.cfg && msg.cfg.id));
                if (body.kind === 'unsent') return sysRow(body.html);
                return bubbleRow(ownerKey, msg, body.html, body.cls, meta);
            }
        }
    }

    function renderTxtt(ownerKey, blk, messages) {
        const findUi = (o, n) => { const r = FIND(o, n, [], CUR_VIEWER); return r === IMG_BLOCKED ? '' : r; };
        const typingSrc = findUi('_ui', ['typing']) || findUi('shared', ['ui', 'typing']) || imgUrl(PATH.typing);
        let initial = CHAR_BY_KEY[blk.initialSpeakerKey] || DEFAULT_CHAR; const first = messages[blk.messageIndexes[0]]; if (first) initial = first.cfg;
        const side = initial.key === ownerKey ? 'right' : 'left';
        const initAva = safeImgSrc(avatarUrl(initial));
        const parts = blk.messageIndexes.map((idx, rel) => { const msg = messages[idx]; if (!msg) return '';
            const dMs = finiteNum(msg.delayMs);
            return `<div class="qt-txtt-message" data-role="txtt-message" data-message-index="${rel}" data-speaker-key="${esc(msg.cfg.key)}" data-avatar-src="${esc(safeImgSrc(avatarUrl(msg.cfg)))}" ${dMs != null ? `data-delay-ms="${esc(Math.round(clamp(dMs, 0, 600000)))}"` : ''} style="display:none;">${renderMessage(ownerKey, msg, '')}</div>`; }).join('');
        return `<div class="qt-txtt-block" data-txtt-id="${esc(blk.id)}" data-typing-ms="${esc(cleanTxMs(blk.typingMs, TXTT.typingMs))}" data-inter-message-ms="${esc(cleanTxMs(blk.interMs, TXTT.interMs))}" data-message-ms="${esc(cleanTxMs(blk.messageMs, TXTT.messageMs))}" data-initial-speaker-key="${esc(initial.key)}" data-initial-avatar-src="${esc(initAva)}">
    <div class="qt-txtt-anchor" data-role="txtt-anchor"></div>
    <div class="qt-row qt-txtt-typing-row qt-row--${side}" data-role="txtt-typing-row"><div class="qt-avatar-bubble"><img class="qt-avatar-img" data-role="txtt-typing-avatar" src="${esc(initAva)}" alt=""></div>
    <div class="qt-bubble qt-bubble--typing"><img class="qt-typing-img" data-role="txtt-typing-img" data-typing-fb="1" src="${esc(safeImgSrc(typingSrc))}" alt="typing"></div></div>
    <div class="qt-txtt-messages">${parts}</div></div>`;
    }

    const REL_LABEL = { close: '❤ Close', friend: 'Friend', family: 'Family', work: 'Work', rival: 'Rival', teacher: 'Teacher', partner: '💍 Partner', ex: 'Ex', crush: '💘 Crush', enemy: 'Enemy', unknown: 'Unknown' };
    const groupVibeOf = name => {
        const g = findGroup(name);
        if (g && g.vibe) return g.vibe;
        const k = String(name || '').toLowerCase();
        return (story.groupVibes && hasOwn(story.groupVibes, k)) ? String(story.groupVibes[k] || '') : '';
    };
    // Messages list: current chat, every earlier chat from the memory file, then seeded background flavor
    function buildChatList(th, ctx) {
        const rnd = seeded(ctx.seed + 'chats'), owner = th.owner, list = []; const hiddenKeys = new Set(Array.isArray(ctx.hiddenChats) ? ctx.hiddenChats : []); // chats deleted on this phone: no filler stand-ins either
        const memsOf = s => Array.isArray(s.members) ? s.members : [];
        const titleFor = s => s.kind === 'group' ? s.title : s.kind === 'self' ? 'Notes to self' : (s.pairName || dmTitle(owner, charById(memsOf(s).find(id => id !== owner.id) || '')));
        const dmOf = s => s.kind === 'dm' ? (memsOf(s).find(id => id !== owner.id) || null) : null;
        const lastTxt = [...(Array.isArray(th.messages) ? th.messages : [])].reverse().find(m => m && ['text', 'meme', 'social', 'callback', 'loc', 'unsent'].includes(m.kind));
        const isLocked = ctx._isLocked !== undefined ? !!ctx._isLocked : !!((th.moods && th.moods.some(x => String(x).toUpperCase() === 'LOCK')) || (owner && Array.isArray(owner.overlays) && owner.overlays.some(x => String(x).toUpperCase() === 'LOCK')));
        const curUnread = ((isLocked || (ctx.startScreen && ctx.startScreen !== 'chat')) && hasOwn(ctx.chatUnread, th.ckey)) ? Math.max(0, Number(ctx.chatUnread[th.ckey]) || 0) : 0;
        const scrubLines = (arr, aud) => arr.map(l => (isPlain(l) && typeof l.text === 'string' && l.text.includes('[')) ? { ...l, text: scrubNeverText(l.text, aud) } : l);
        const cbPreview = m => {
            const cb = m && m.callback;
            if (!cb || typeof cb !== 'object' || cb.blocked || (cb.id && isNeverForAny(cb.id, CUR_MEMBERS))) return '📷 (photo moment)';
            const cid = typeof cb.id === 'string' ? cb.id.trim() : '';
            if (cb.bare || !cid || isBadKey(cid) || !callbackUrls(cid, m.cfg && m.cfg.id, CUR_VIEWER).length) return '↩ Throwback unavailable';
            return summarizeCallback(cb, CUR_MEMBERS);
        };
        const textPreview = m => {
            const st = scrubNeverText(m.text, CUR_MEMBERS);
            if (typeof st === 'string' && /\[callback/i.test(st)) {
                const p = parseInlineMessage(st.trim());
                if (p.kind === 'callback' && !safeCallbackRaw(p.callback, null, m.cfg && m.cfg.id)) return '↩ Throwback unavailable';
            }
            return renderMessagePreview(st);
        };
        list.push({ cur: true, ckey: th.ckey, kind: th.chat.kind, members: th.chat.members, vibe: th.chat.kind === 'group' ? (th.chat.vibe || groupVibeOf(th.chat.title)) : '', name: th.chat.title, cid: (th.chat.kind === 'dm' && th.chat.contact) ? th.chat.contact.id : null, time: th.headerTime || 'now', unread: curUnread,
            preview: lastTxt ? (lastTxt.kind === 'text' ? textPreview(lastTxt) : lastTxt.kind === 'meme' ? '[meme]' : lastTxt.kind === 'callback' ? cbPreview(lastTxt) : lastTxt.kind === 'loc' ? '📍 Location' : lastTxt.kind === 'unsent' ? '(unsent a message)' : '📷 Photo') : '' });
        const used = new Set([th.ckey]);
        const maxStory = ctx.interactive ? 60 : 9;
        for (const s of Array.isArray(ctx.history) ? ctx.history : []) {
            if (!isPlain(s) || !s.ckey || used.has(s.ckey) || list.length >= maxStory || !Array.isArray(s.lines)) continue;
            const sLines = s.lines.filter(isPlain);
            if (!sLines.length) continue;
            used.add(s.ckey);
            const total = Number.isFinite(s.totalLines) ? s.totalLines : sLines.length;
            const unread = hasOwn(ctx.chatUnread, s.ckey) ? Math.max(0, Number(ctx.chatUnread[s.ckey]) || 0) : (ctx.seen ? Math.max(0, total - (hasOwn(ctx.seen, 'c:' + s.ckey) ? (Number(ctx.seen['c:' + s.ckey]) || 0) : 0)) : 0);
            const sMems = memsOf(s);
            const sAud = uniq([owner.id, ...sMems].filter(Boolean));
            const safeSLines = scrubLines(sLines.slice(-30), sAud);
            const sPrev = safeSLines[safeSLines.length - 1].text;
            list.push({ ckey: s.ckey, kind: s.kind, members: sMems, vibe: s.kind === 'group' ? groupVibeOf(s.title) : '', name: titleFor(s), cid: dmOf(s), lines: safeSLines, time: s.time, tag: 'earlier in story', preview: sPrev, story: true, total, unread });
        }
        let n = 0;
        const allowCanned = S.fillerMode !== 'off' && !(ctx.backlog && S.fillerMode !== 'canned');
        // v4.27.1: older chats are the same on both phones: AI history comes from the shared store, canned filler is picked per pair (not per phone), and every thread is dated before the story starts
        const pairRnd = k => seeded('pair:' + k);
        const dated = (k, lines, daysAgo) => { const r = pairRnd(k + 't'); const d = daysAgo || 1 + Math.floor(r() * 6); let min = 8 * 60 + Math.floor(r() * 13 * 60); const st = preStamp(d);
            return lines.map((l, i) => { if (l.time) return Object.assign({ stamp: preStamp(l.daysAgo || d) }, l); if (i) min += 1 + Math.floor(r() * 9); return Object.assign({ stamp: st, time: `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}` }, l); }); };
        const whenOf = lines => { const l = lines[lines.length - 1] || {}; return l.stamp || l.time || ''; };
        const relIds = shuffled(uniq([...Object.keys(owner.rel || {}), ...Object.keys(owner.num || {})]), rnd); const blIds = Object.keys((ctx.backlog && ctx.backlog.dms) || {});
        for (const id of uniq([...blIds, ...relIds])) {
            if (n >= S.flavorChats || list.length >= maxStory + 1) break;
            const pk = [owner.id, id].sort().join('+'); const key = 'D:' + pk; if (used.has(key) || hiddenKeys.has(key) || th.chat.members.includes(id) || !hasNum(owner, id)) continue;
            const other = CHAR_BY_KEY[id.toUpperCase()]; if (!other || other.pending || isHiddenPerson(other)) continue;
            const pairPool = hasOwn(FLAVOR_PAIRS, pk) ? FLAVOR_PAIRS[pk] : null;
            const own = ctx.backlog && ctx.backlog.dms && hasOwn(ctx.backlog.dms, id) ? ctx.backlog.dms[id] : null;
            let lines;
            if (own && own.length) lines = own.map(x => ({ sid: x.from === 'me' ? owner.id : id, text: x.text, time: x.time, daysAgo: x.daysAgo }));
            else if (!allowCanned) continue; // fillerMode === 'off' or phone has its own AI backlog: no canned stand-ins
            else if (pairPool) lines = pick(pairPool, pairRnd(pk)).map(([who, t]) => ({ sid: who, text: t }));
            else { const first = pk.split('+')[0]; const second = first === owner.id ? id : owner.id; const fRel = charById(first).rel; const rk = (isPlain(fRel) && hasOwn(fRel, second)) ? fRel[second] : ''; const pool = (rk && hasOwn(FLAVOR, rk) && FLAVOR[rk]) || FLAVOR.friend; if (!pool || !pool.length) continue; const snip = pick(pool, pairRnd(pk));
                lines = snip.map(([s0, t]) => ({ sid: s0 === 'm' ? first : second, text: t })); }
            const dmAud = uniq([owner.id, id].filter(Boolean));
            lines = scrubLines(dated(pk, lines), dmAud);
            used.add(key); n++;
            list.push({ ckey: key, kind: 'dm', name: dmTitle(owner, other), cid: id, lines, preview: lines[lines.length - 1].text, time: whenOf(lines), unread: 0, flavor: true }); // older chats are not new
        }
        const mine = GROUPS.filter(g => g.set.has(owner.id) && g.real.length >= 3 && !used.has('G:' + g.key) && !hiddenKeys.has('G:' + g.key));
        const ownG = mine.find(g => ctx.backlog && ctx.backlog.groups && hasOwn(ctx.backlog.groups, g.key) && (ctx.backlog.groups[g.key] || []).length);
        if (ownG) {
            const gr = pairRnd('G:' + ownG.key);
            const gAud = uniq([owner.id, ...ownG.real].filter(Boolean));
            const lines = scrubLines(dated('G:' + ownG.key, ctx.backlog.groups[ownG.key].map(x => ({ sid: x.by && ownG.real.includes(x.by) ? x.by : pick(ownG.real, gr), text: x.text, time: x.time, daysAgo: x.daysAgo }))), gAud);
            list.push({ ckey: 'G:' + ownG.key, kind: 'group', members: ownG.real, vibe: ownG.vibe || '', name: ownG.name, lines, preview: lines[lines.length - 1].text, time: whenOf(lines), unread: 0, flavor: true });
        } else if (allowCanned && mine.length && FLAVOR.group && FLAVOR.group.length) {
            const g = mine.slice().sort((a, b) => a.key.localeCompare(b.key))[0], gr = pairRnd('G:' + g.key);
            const gAud = uniq([owner.id, ...g.real].filter(Boolean));
            const lines = scrubLines(dated('G:' + g.key, pick(FLAVOR.group, gr).map(([, t]) => ({ sid: pick(g.real, gr), text: t }))), gAud);
            list.push({ ckey: 'G:' + g.key, kind: 'group', members: g.real, vibe: g.vibe || '', name: g.name, lines, preview: lines[lines.length - 1].text, time: whenOf(lines), unread: 0, flavor: true });
        }
        return list;
    }
    function buildContacts(th, chats, ctx = null, lockOpts = null) {
        const lo = lockOpts && typeof lockOpts === 'object' ? lockOpts : {};
        const owner = th.owner;
        const cm = (ctx && isPlain(ctx.contactsModel)) ? ctx.contactsModel : null;
        const hasCmItems = !!(cm && Array.isArray(cm.items));
        const inter = (ctx && isPlain(ctx.interactions)) ? ctx.interactions : null;
        const cMeta = (inter && isPlain(inter.contacts)) ? inter.contacts : {};
        const cmById = new Map();
        const extraIds = [];
        const secretNets = new Set((Array.isArray(story.networks) ? story.networks : []).filter(isSecretNetwork).map(n => n.id));
        const myNets = new Set(isPlain(owner.networks) ? Object.keys(owner.networks).filter(k => hasOwn(owner.networks, k) && isVisibleNetMembership(owner.networks[k]) && !secretNets.has(k)) : []);
        const hasSavedMeta = m => !!(m && (m.fav || m.savedAs || m.note || m.number || m.email || m.birthday || m.role || m.address));
        if (hasCmItems) {
            for (const it of cm.items) {
                if (!isPlain(it) || !it.id) continue;
                const tid = String(it.id);
                cmById.set(tid, it);
                const ownMeta = hasOwn(cMeta, tid) && isPlain(cMeta[tid]) ? cMeta[tid] : null;
                const hasMeta = !!(it.blocked || hasSavedMeta(ownMeta));
                const sharesNet = Array.isArray(it.networks) && it.networks.some(n => myNets.has(n));
                if (hasMeta || sharesNet) extraIds.push(tid);
            }
        }
        const safeField = v => { const s = String(v || ''); return (s && HAS_SPOILER(s)) ? '' : s; };
        const enrichGroup = g => {
            if (!isPlain(g) || !g.name) return null;
            const gObj = findGroup(g.name);
            const members = (gObj && Array.isArray(gObj.real)) ? [...gObj.real] : (Array.isArray(g.members) ? [...g.members] : []);
            const ckey = g.ckey || (gObj && gObj.key ? 'G:' + gObj.key : (norm(g.name) ? 'G:' + norm(g.name) : ''));
            return { ...safeCopy(g), name: String(g.name), vibe: String(g.vibe || (gObj && gObj.vibe) || ''), count: gObj ? gObj.real.length : (g.count || members.length), members, ckey };
        };
        const ids = uniq([...[...Object.keys(owner.rel || {}), ...Object.keys(owner.nick || {}), ...Object.keys(owner.num || {})].filter(id => hasNum(owner, id)), ...(!lo.chatsLocked && th.chat && Array.isArray(th.chat.members) ? th.chat.members : []), ...chats.filter(c => c && c.cid).map(c => c.cid), ...extraIds])
            .filter(id => id && id !== owner.id && !SYSTEM_IDS.has(id) && !isBadKey(String(id)));
        return ids.map(id => charById(id))
            .filter(c => {
                if (!c || c.pending || c.hideFromMe) return false;
                if (c.mystery && c.mystery.hideFromMe && !c.mystery.revealed) return false;
                if (c.kind === 'mystery' && !hasNum(owner, c.id) && !(c.mystery && c.mystery.revealed)) return false;
                return true;
            })
            .map(c => {
                const mod = cmById.get(c.id) || null;
                const hidden = isHiddenPerson(c);
                if (hasCmItems && !c.virtual && !hidden && !mod) return null;
                const meta = hasOwn(cMeta, c.id) && isPlain(cMeta[c.id]) ? cMeta[c.id] : {};
                const r = (isPlain(owner.rel) && hasOwn(owner.rel, c.id) && owner.rel[c.id]) || '';
                const savedAs = (mod && hasOwn(mod, 'savedAs'))
                    ? String(mod.savedAs || '')
                    : String(meta.savedAs || (isPlain(owner.nick) && hasOwn(owner.nick, c.id) ? owner.nick[c.id] : '') || '');
                const name = savedAs || dmTitle(owner, c);
                if (HAS_SPOILER(c.name || '') || HAS_SPOILER(savedAs) || HAS_SPOILER(`${c.name || ''} ${savedAs}`) || HAS_SPOILER(name)) return null;
                const sharedGroups = lo.chatsLocked ? [] : ((mod && Array.isArray(mod.sharedGroups))
                    ? mod.sharedGroups.map(enrichGroup).filter(Boolean)
                    : GROUPS.filter(g => !g.hideFromMe && !g.hidden && g.set.has(owner.id) && g.set.has(c.id)).map(g => ({ name: g.name, vibe: g.vibe || '', count: g.real.length, members: [...g.real], ckey: 'G:' + g.key })));
                const networks = hidden ? [] : ((mod && Array.isArray(mod.networks))
                    ? mod.networks.filter(n => typeof n === 'string' && !secretNets.has(n))
                    : (isPlain(c.networks) ? Object.keys(c.networks).filter(n => hasOwn(c.networks, n) && isVisibleNetMembership(c.networks[n]) && !secretNets.has(n)) : []));
                const pickField = (k, rawVal) => {
                    if (hidden) return safeField(meta[k]);
                    if (mod && hasOwn(mod, k)) return safeField(mod[k]);
                    return safeField(meta[k] || rawVal || '');
                };
                return {
                    c, name, savedAs,
                    rel: (r && hasOwn(REL_LABEL, r) ? REL_LABEL[r] : r),
                    chatIdx: chats.findIndex(x => x && x.cid === c.id),
                    publicBio: hidden ? '' : (mod ? safeField(mod.publicBio) : safeField(c.publicBio)),
                    fav: mod ? !!mod.fav : !!meta.fav,
                    blocked: !!(mod && mod.blocked),
                    note: (mod && hasOwn(mod, 'note')) ? safeField(mod.note) : safeField(meta.note),
                    number: pickField('number', c.number || c.phone),
                    birthday: pickField('birthday', c.birthday),
                    role: pickField('role', c.role || c.job),
                    address: pickField('address', c.address || c.area),
                    email: pickField('email', c.email),
                    networks, sharedGroups,
                    sharedPhotos: (!lo.galleryLocked && mod && Array.isArray(mod.sharedPhotos)) ? mod.sharedPhotos : [],
                    recentCalls: (!lo.phoneLocked && mod && Array.isArray(mod.recentCalls)) ? mod.recentCalls : [],
                };
            })
            .filter(Boolean)
            .sort((a, b) => a.name.localeCompare(b.name));
    }

    function feedItems(app, th, rnd, extraFeeds) {
        const ef = (extraFeeds && hasOwn(extraFeeds, app.id) && Array.isArray(extraFeeds[app.id])) ? extraFeeds[app.id] : [];
        const tf = (th.feeds && hasOwn(th.feeds, app.id) && Array.isArray(th.feeds[app.id])) ? th.feeds[app.id] : [];
        const pushed = [...ef, ...tf];
        const cap = app.type === 'forum' ? FORUM_FEED_CAP : (app.type === 'notes' ? 200 : PUBLIC_FEED_CAP);
        if (pushed.length) return { items: pushed.slice(-cap).reverse(), fresh: tf.length, total: pushed.length };
        return { items: app.pool ? shuffled(app.pool, rnd).slice(0, 4) : [], fresh: 0, total: 0 };
    }
    // AI-built apps run in their own sandboxed frame (no access to SillyTavern). They can save state with
    //   parent.postMessage({ phxApp: 'save', state: {...} }, '*')   and read it back from window.PHX.state
    const SECRET_PART_STOP = new Set(['the', 'and', 'von', 'van', 'del', 'der', 'den', 'de', 'la', 'le', 'du', 'of', 'mr', 'mrs', 'ms', 'mx', 'dr', 'sir', 'lady', 'lord', 'jr', 'sr', 'ii', 'iii', 'iv']);
    const BAD_BOOT_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString']);
    function hasUnrevealedSecret(c, raw) {
        if (!c || !c.secret || c.secret.revealed) return false;
        const names = secNames(c); if (!names.length) return false;
        const text = String(raw || '').trim(); if (!text) return false;
        const nt = norm(text);
        const low = text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
        const pub = new Set([c.id, c.name, c.handle].flatMap(v => String(v || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)));
        for (const nm of names) {
            const nn = norm(nm);
            if (nn && (nt === nn || nt.includes(nn))) return true;
            const toks = nm.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
            if (toks.length > 1) {
                const words = new Set(low.split(/[^a-z0-9]+/).filter(Boolean));
                if (toks.some(t => t.length >= 3 && !SECRET_PART_STOP.has(t) && !pub.has(t) && words.has(t))) return true;
            }
        }
        return false;
    }
    const META_TAG_RE = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
    const RASTER_EXT_APP = /\.(?:png|jpe?g|gif|webp|avif|bmp)$/i;
    const stripMetaRefresh = html => String(html || '').replace(META_TAG_RE, tag => {
        const hm = /\bhttp-equiv\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'/]+))/i.exec(tag);
        if (!hm) return tag;
        const hv = (hm[1] ?? hm[2] ?? hm[3] ?? '')
            .replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCharCode(parseInt(h, 16) || 0))
            .replace(/&#(\d+);?/g, (_, d) => String.fromCharCode(parseInt(d, 10) || 0))
            .replace(/[\u0000-\u0020]+/g, ' ').trim().toLowerCase();
        return hv === 'refresh' ? tag.replace(/[^\n]/g, '') : tag;
    });
    const escapeInlineJs = raw => {
        const s = String(raw || '');
        if (!s.includes('<!--') && !/<\/script/i.test(s)) return s;
        let out = '';
        const n = s.length;
        let i = 0;
        let st = 'code';
        let reClass = false;
        let lastSig = '';
        const tplBraces = [];
        const canStartRe = () => !lastSig || /[(,[{;:?=+\-*%&|^!~<>]$/.test(lastSig) || /^(?:return|throw|case|in|of|typeof|void|delete|new|else|do|yield|await)$/.test(lastSig);
        while (i < n) {
            const ch = s[i];
            if (st === 'sq' || st === 'dq') {
                const q = st === 'sq' ? "'" : '"';
                if (ch === '\\' && i + 1 < n) { out += ch + s[i + 1]; i += 2; continue; }
                if (ch === q) { out += ch; st = 'code'; lastSig = q; i++; continue; }
                if (ch === '<' && s.startsWith('<!--', i)) { out += '<\\!--'; i += 4; continue; }
                if (ch === '<' && /^<\/script/i.test(s.slice(i, i + 8))) { out += '<\\/' + s.slice(i + 2, i + 8); i += 8; continue; }
                out += ch; i++; continue;
            }
            if (st === 'tpl') {
                if (ch === '\\' && i + 1 < n) { out += ch + s[i + 1]; i += 2; continue; }
                if (ch === '`') { out += ch; st = 'code'; lastSig = '`'; i++; continue; }
                if (ch === '$' && s[i + 1] === '{') { out += '${'; tplBraces.push(0); st = 'code'; lastSig = '{'; i += 2; continue; }
                if (ch === '<' && s.startsWith('<!--', i)) { out += '<\\!--'; i += 4; continue; }
                if (ch === '<' && /^<\/script/i.test(s.slice(i, i + 8))) { out += '<\\/' + s.slice(i + 2, i + 8); i += 8; continue; }
                out += ch; i++; continue;
            }
            if (st === 'line') {
                if (ch === '\n' || ch === '\r') { out += ch; st = 'code'; i++; continue; }
                if (ch === '<' && s.startsWith('<!--', i)) { out += '<\\!--'; i += 4; continue; }
                if (ch === '<' && /^<\/script/i.test(s.slice(i, i + 8))) { out += '<\\/' + s.slice(i + 2, i + 8); i += 8; continue; }
                out += ch; i++; continue;
            }
            if (st === 'block') {
                if (ch === '*' && s[i + 1] === '/') { out += '*/'; st = 'code'; i += 2; continue; }
                if (ch === '<' && s.startsWith('<!--', i)) { out += '<\\!--'; i += 4; continue; }
                if (ch === '<' && /^<\/script/i.test(s.slice(i, i + 8))) { out += '<\\/' + s.slice(i + 2, i + 8); i += 8; continue; }
                out += ch; i++; continue;
            }
            if (st === 're') {
                if (ch === '\\' && i + 1 < n) { out += ch + s[i + 1]; i += 2; continue; }
                if (ch === '[') { reClass = true; out += ch; i++; continue; }
                if (ch === ']' && reClass) { reClass = false; out += ch; i++; continue; }
                if (ch === '/' && !reClass) { out += ch; st = 'code'; lastSig = 're'; i++; continue; }
                if (ch === '\n' || ch === '\r') { out += ch; st = 'code'; reClass = false; i++; continue; }
                if (ch === '<' && s.startsWith('<!--', i)) { out += '<\\x21--'; i += 4; continue; }
                if (ch === '<' && /^<\/script/i.test(s.slice(i, i + 8))) { out += '<\\/' + s.slice(i + 2, i + 8); i += 8; continue; }
                out += ch; i++; continue;
            }
            if (ch === "'") { out += ch; st = 'sq'; i++; continue; }
            if (ch === '"') { out += ch; st = 'dq'; i++; continue; }
            if (ch === '`') { out += ch; st = 'tpl'; i++; continue; }
            if (ch === '/' && s[i + 1] === '/') { out += '//'; st = 'line'; i += 2; continue; }
            if (ch === '/' && s[i + 1] === '*') { out += '/*'; st = 'block'; i += 2; continue; }
            if (ch === '/' && canStartRe()) { out += ch; st = 're'; reClass = false; i++; continue; }
            if (ch === '{' && tplBraces.length) { tplBraces[tplBraces.length - 1]++; out += ch; lastSig = '{'; i++; continue; }
            if (ch === '}' && tplBraces.length) {
                if (tplBraces[tplBraces.length - 1] === 0) { tplBraces.pop(); out += ch; st = 'tpl'; i++; continue; }
                tplBraces[tplBraces.length - 1]--; out += ch; lastSig = '}'; i++; continue;
            }
            if (ch === '<' && s.startsWith('<!--', i)) { out += '< !--'; lastSig = '--'; i += 4; continue; }
            if (ch === '<' && /^<\/script/i.test(s.slice(i, i + 8))) { out += '< '; lastSig = '<'; i++; continue; }
            if (/[A-Za-z0-9_$]/.test(ch)) {
                let j = i + 1;
                while (j < n && /[A-Za-z0-9_$]/.test(s[j])) j++;
                const word = s.slice(i, j);
                out += word; lastSig = word; i = j; continue;
            }
            if (!/\s/.test(ch)) lastSig = ch;
            out += ch; i++;
        }
        return out.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
    };
    const countNewlines = str => { let n = 0; for (let i = 0; i < str.length; i++) if (str.charCodeAt(i) === 10) n++; return n; };
    function customAppDoc(app, ownerOrId, state, extraAllow = [], docOpts = {}) {
        const o = docOpts && typeof docOpts === 'object' ? docOpts : {};
        const rawOwnerId = typeof ownerOrId === 'string'
            ? ownerOrId.trim()
            : (ownerOrId && typeof ownerOrId === 'object' && typeof ownerOrId.id === 'string' ? ownerOrId.id.trim() : '');
        const rawOwnerSlug = rawOwnerId ? slug(rawOwnerId) : '';
        const rawOwnerOk = !!(rawOwnerId && !isBadKey(rawOwnerId) && !BAD_BOOT_KEYS.has(rawOwnerId)
            && rawOwnerSlug && !isBadKey(rawOwnerSlug) && !BAD_BOOT_KEYS.has(rawOwnerSlug));
        const hasRealUnknown = rawOwnerSlug === 'unknown' && CHARACTERS.some(c => c && c.id === 'unknown');
        const owner = typeof ownerOrId === 'string'
            ? ((rawOwnerOk && (rawOwnerSlug !== 'unknown' || hasRealUnknown)) ? charById(rawOwnerId) : DEFAULT_CHAR)
            : ((ownerOrId && typeof ownerOrId === 'object') ? ownerOrId : DEFAULT_CHAR);
        const ownerIdTrim = (owner && typeof owner.id === 'string') ? owner.id.trim() : '';
        const isVirtualUnknown = ownerIdTrim.toLowerCase() === 'unknown' && (owner === DEFAULT_CHAR || owner.virtual === true || !CHARACTERS.some(c => c && c.id === 'unknown'));
        const validOwnerId = (rawOwnerOk && owner !== DEFAULT_CHAR && !isVirtualUnknown
            && ownerIdTrim && !isBadKey(ownerIdTrim) && !BAD_BOOT_KEYS.has(ownerIdTrim))
            ? ownerIdTrim : '';
        const visChars = CHARACTERS.filter(c => c && ((validOwnerId && c.id === validOwnerId) || (c.hideFromMe !== true && (c.kind !== 'mystery' || !!(c.mystery && c.mystery.revealed)))));
        const visIds = new Set(visChars.map(c => c.id));
        const secretChars = CHARACTERS.filter(sc => sc && sc.secret && !sc.secret.revealed && secNames(sc).length > 0);
        const leaksAnySecret = raw => !!raw && secretChars.some(sc => hasUnrevealedSecret(sc, raw));
        const safeText = (raw, fallback = '') => {
            const s = String(raw || '');
            return (!s || leaksAnySecret(s)) ? fallback : s;
        };
        const safeCharName = c => safeText(c.name) || safeText(c.handle) || (leaksAnySecret(c.id) ? 'Unknown' : String(c.id || 'Unknown'));
        const safeCharHandle = c => safeText(c.handle);
        const rawSched = Array.isArray(o.scheduled) ? o.scheduled : (story.appSchedule || []);
        const sched = rawSched
            .filter(x => x && validOwnerId && x.appId === app.id && x.owner === validOwnerId)
            .map(x => ({
                id: String(x.id || ''),
                title: String(x.title || ''),
                day: x.day != null ? x.day : null,
                date: String(x.date || ''),
                time: String(x.time || ''),
                with: (Array.isArray(x.with) ? x.with : []).filter(id => visIds.has(id)),
                status: String(x.status || 'booked'),
            }));
        const rawFeed = Array.isArray(o.feed) ? o.feed : [];
        const feed = rawFeed.slice(-40).map(it => {
            if (!it || typeof it !== 'object' || Array.isArray(it)) return null;
            const from = String(it.from || '').slice(0, 80);
            const subject = String(it.subject || it.title || '').slice(0, 120);
            const title = String(it.title || it.subject || '').slice(0, 120);
            const body = String(it.body || it.text || '').slice(0, 4000);
            if (leaksAnySecret(`${from}\n${subject}\n${title}\n${body}`)) return null;
            return {
                id: String(it.id || '').slice(0, 64),
                from, subject, title, body,
                kind: String(it.kind || '').slice(0, 32),
                tag: String(it.tag || '').slice(0, 32),
                time: String(it.time || '').slice(0, 64),
                subId: String(it.subId || '').slice(0, 120),
                at: Number.isFinite(Number(it.at)) ? Number(it.at) : 0,
            };
        }).filter(Boolean);
        const srcData = o.data !== undefined ? o.data : app.data;
        const hasOwnerField = rec => isPlain(rec) && ((rec.by != null && rec.by !== '') || (rec.owner != null && rec.owner !== '') || (rec.who != null && rec.who !== ''));
        const ownedBy = (rec, oid) => {
            if (!oid || !isPlain(rec)) return false;
            if (rec.by != null && rec.by !== '') return rec.by === oid;
            if (rec.owner != null && rec.owner !== '') return rec.owner === oid;
            if (rec.who != null && rec.who !== '') return rec.who === oid;
            return false;
        };
        let appData = {};
        if (srcData && typeof srcData === 'object' && !Array.isArray(srcData)) {
            appData = safeCopy(srcData);
            if (hasOwn(srcData, 'orders')) {
                appData.orders = (validOwnerId && Array.isArray(srcData.orders))
                    ? srcData.orders.filter(ord => ownedBy(ord, validOwnerId)).map(x => safeCopy(x))
                    : [];
            }
            if (hasOwn(srcData, 'bookings')) {
                appData.bookings = (validOwnerId && Array.isArray(srcData.bookings))
                    ? srcData.bookings.filter(b => ownedBy(b, validOwnerId)).map(x => safeCopy(x))
                    : [];
            }
            if (hasOwn(srcData, 'logs')) {
                appData.logs = (validOwnerId && Array.isArray(srcData.logs))
                    ? srcData.logs.filter(l => isPlain(l) && (!hasOwnerField(l) || ownedBy(l, validOwnerId))).map(x => safeCopy(x))
                    : [];
            }
            if (hasOwn(srcData, 'metersByOwner')) {
                const mbo = srcData.metersByOwner;
                appData.metersByOwner = (validOwnerId && isPlain(mbo) && hasOwn(mbo, validOwnerId) && isPlain(mbo[validOwnerId]))
                    ? { [validOwnerId]: safeCopy(mbo[validOwnerId]) }
                    : {};
            }
        }
        const names = Object.create(null);
        for (const c of visChars) {
            if (c.id && !BAD_BOOT_KEYS.has(c.id)) names[c.id] = safeCharName(c);
        }
        const safeAliases = c => (Array.isArray(c.aliases) ? c.aliases : []).filter(a => typeof a === 'string' && !leaksAnySecret(a));
        const safeSavedAs = c => {
            const raw = owner.nick && Object.prototype.hasOwnProperty.call(owner.nick, c.id) ? String(owner.nick[c.id] || '') : '';
            if (!raw || leaksAnySecret(raw)) return '';
            return raw;
        };
        const origin = o.origin || ((typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? location.origin : '');
        const baseHref = o.baseHref || ((typeof location !== 'undefined' && location.href) ? location.href : (origin ? origin + '/' : ''));
        let effOrigin = origin && /^https?:/i.test(origin) ? origin : '';
        if (!effOrigin && baseHref) {
            try { const bo = new URL(baseHref).origin; if (bo && bo !== 'null' && /^https?:/i.test(bo)) effOrigin = bo; } catch (e) { /* */ }
        }
        const BAD_ALLOW_RAW = /[\u0000-\u001f\u007f]|\\|\.\.|%(?:2e|2f|5c|00|25(?:2e|2f|5c|00))/i;
        const toAbs = u => {
            if (!u) return '';
            const raw = typeof u === 'string' ? u.trim() : (u && typeof u === 'object' && typeof u.url === 'string' ? u.url.trim() : '');
            if (!raw || raw.startsWith('//') || BAD_ALLOW_RAW.test(raw)) return '';
            if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
                if (!/^https?:/i.test(raw) || !effOrigin) return '';
            }
            try { return new URL(raw, baseHref || 'http://localhost/').href; } catch (e) { return ''; }
        };
        const isSafeAllow = u => {
            if (!u || typeof u !== 'string' || u.length > 2048 || BAD_ALLOW_RAW.test(u) || !/^https?:/i.test(u)) return false;
            let parsed;
            try { parsed = new URL(u); } catch (e) { return false; }
            if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.origin || parsed.origin === 'null') return false;
            if (effOrigin && parsed.origin !== effOrigin) return false;
            if (/^\/proxy(\/|$)/i.test(parsed.pathname)) return false;
            let decP = '', decS = '';
            try { decP = decodeURIComponent(parsed.pathname); decS = decodeURIComponent(parsed.search || ''); } catch (e) { return false; }
            if (/[\u0000-\u001f\u007f\\%]|(\.\.)/.test(decP) || /[\u0000-\u001f\u007f\\%]|(\.\.)/.test(decS)) return false;
            if (/\.svgz?(?:$|[?#&/])/i.test(decP) || /\.svgz?(?:$|[?#&/])/i.test(decS)) return false;
            if (parsed.pathname === '/thumbnail') {
                const f = parsed.searchParams.get('file') || '';
                return !!f && !/[/\\]|\.\.|[\u0000-\u001f\u007f%]/.test(f) && RASTER_EXT_APP.test(f);
            }
            return RASTER_EXT_APP.test(decP);
        };
        const allowAvatars = o.allowAvatars !== false;
        const safeAvatar = c => {
            if (!allowAvatars) return '';
            const abs = toAbs(avatarUrl(c, owner.id));
            if (!abs || !isSafeAllow(abs)) return '';
            try {
                const parsed = new URL(abs);
                const decPath = decodeURIComponent(parsed.pathname);
                const filePart = parsed.pathname === '/thumbnail' ? (parsed.searchParams.get('file') || '') : (decPath.split('/').pop() || '');
                const decFile = filePart.replace(RASTER_EXT_APP, '').replace(/[_-]+/g, ' ');
                if (leaksAnySecret(decFile) || leaksAnySecret(decPath.replace(/[_/.-]+/g, ' '))) return '';
            } catch (e) { return ''; }
            return abs;
        };
        const ownerAva = safeAvatar(owner);
        const ownerName = safeCharName(owner);
        const boot = {
            owner: { id: owner.id, name: ownerName, handle: safeCharHandle(owner) || ownerName, avatar: ownerAva },
            app: { id: app.id, label: app.label },
            state: state || {},
            data: appData,
            levers: app.levers || {},
            names: Object.assign({}, names),
            clock: story.clock || {},
            cast: visChars.filter(c => !SYSTEM_IDS.has(c.id)).map(c => ({
                id: c.id,
                name: safeCharName(c),
                handle: safeCharHandle(c),
                aliases: safeAliases(c),
                savedAs: safeSavedAs(c),
                kind: c.kind || '',
                emoji: c.emoji || '',
                avatar: safeAvatar(c),
            })),
            scheduled: sched,
            feed,
            origin,
            baseHref,
        };
        const avatarImgs = uniq([ownerAva, ...boot.cast.map(c => c.avatar)].filter(isSafeAllow));
        const allowImgs = uniq([...avatarImgs, ...(Array.isArray(extraAllow) ? extraAllow : []).map(toAbs).filter(isSafeAllow)]);
        const shimCfg = {
            captureConsole: !!o.captureConsole,
            preview: !!o.preview,
            namespaces: Array.isArray(o.registeredNamespaces) ? o.registeredNamespaces : [],
            htmlStartLine: 0,
            jsStartLine: 0,
        };
        if (Number(o.rpcTimeoutMs) > 0) shimCfg.rpcTimeoutMs = Number(o.rpcTimeoutMs);
        if (Number(o.longTimeoutMs) > 0) shimCfg.longTimeoutMs = Number(o.longTimeoutMs);
        const escapeCss = s => String(s || '').replace(/<\/style/gi, '<\\/style');
        const rawWd = o.worldDesign !== undefined ? o.worldDesign : story.worldDesign;
        const appTheme = (o.theme || o.worldDesign === undefined) ? themeFor(owner.id, o.theme) : null;
        const thSources = (appTheme && appTheme.sources && typeof appTheme.sources === 'object') ? appTheme.sources : null;
        const has6aVisual = !!(appTheme && appTheme.theme && (appTheme.theme.pack || (thSources && Object.entries(thSources).some(([k, src]) => src && src !== 'default' && src !== 'worldDesign' && (k === 'surfaceMode' || k === 'radius' || k.startsWith('palette.') || k.startsWith('fonts.'))))));
        let effWd = rawWd;
        let extraThemeCss = '';
        if (has6aVisual) {
            const tt = appTheme.theme, tp = tt.palette || {}, tf = tt.fonts || {};
            const baseShape = (rawWd && rawWd.shape && typeof rawWd.shape === 'object') ? rawWd.shape : {};
            effWd = Object.assign({}, (rawWd && typeof rawWd === 'object') ? rawWd : {}, {
                surfaceMode: tt.surfaceMode,
                palette: { bg: tp.bg, surface: tp.surface, surface2: tp.surface2, ink: tp.fg, muted: tp.muted, accent: tp.accent, border: tp.line, danger: tp.danger, ok: tp.ok },
                fonts: { heading: tf.display, body: tf.body, mono: tf.mono },
                shape: Object.assign({}, baseShape, { radius: tt.radius }),
            });
            const cv = (appTheme.cssVars && typeof appTheme.cssVars === 'object') ? appTheme.cssVars : {};
            const extraKeys = ['--phx-card', '--phx-bar', '--phx-accent2', '--phx-accent2-ink', '--phx-ok-ink', '--phx-warn', '--phx-warn-ink', '--phx-danger-ink', '--phx-font-display', '--phx-radius', '--phx-radius-sm', '--qx-surface', '--qx-surface2', '--qx-card', '--qx-bar', '--qx-accent2', '--qx-ok', '--qx-warn', '--qx-danger'];
            const pairs = [];
            if (typeof appTheme.cssText === 'string' && appTheme.cssText.includes('color-scheme:light') && tt.surfaceMode !== 'light') pairs.push('color-scheme:light');
            for (const k of extraKeys) {
                if (Object.prototype.hasOwnProperty.call(cv, k) && cv[k] != null && cv[k] !== '') {
                    pairs.push(`${k}:${String(cv[k]).replace(/[<>;{}\r\n]/g, '').replace(/-->/g, '')}`);
                }
            }
            if (pairs.length) extraThemeCss = `:root{${pairs.join(';')}}`;
        }
        const skCol = (appTheme && appTheme.appSkins && app.id && !BAD_BOOT_KEYS.has(app.id) && Object.prototype.hasOwnProperty.call(appTheme.appSkins, app.id) && appTheme.appSkins[app.id] && appTheme.appSkins[app.id].color) || '';
        const baseCss = escapeCss(worldDesignCss(effWd, { appAccent: skCol || app.color }) + extraThemeCss).replace(/\r\n?/g, '\n');
        const safeCss = escapeCss(app.css || '').replace(/\r\n?/g, '\n');
        const safeHtml = stripMetaRefresh(String(app.html || '').replace(/\r\n?/g, '\n'));
        const safeJs = app.js ? escapeInlineJs(String(app.js).replace(/\r\n?/g, '\n')) : '';
        const shimFn = phxAppShim.toString().replace(/\r\n?/g, '\n');
        const bootJson = jsJson(boot);
        const efRaw = o.externalFonts ?? (story.look ? story.look.externalFonts : undefined) ?? story.externalFonts;
        const useFonts = isExternalFontsEnabled(efRaw);
        const csp = `<meta http-equiv="Content-Security-Policy" content="${useFonts ? CUSTOM_APP_CSP_FONTS : CUSTOM_APP_CSP}">`;
        const fontLinks = useFonts ? GOOGLE_FONTS_LINK : '';
        const makeHead = cfg => `<!doctype html><html><head><meta charset="utf-8">${csp}${fontLinks}<style data-phx-design>${baseCss}</style><style>${safeCss}</style><script>${escapeInlineJs(`(${shimFn})(${bootJson},${jsJson(cfg)});`)}<\/script></head><body>\n`;
        const htmlStartLine = 1 + countNewlines(makeHead(shimCfg));
        const jsStartLine = safeJs ? (htmlStartLine + countNewlines(`${safeHtml}<script>\n`)) : 0;
        shimCfg.htmlStartLine = htmlStartLine;
        shimCfg.jsStartLine = jsStartLine;
        const doc = `${makeHead(shimCfg)}${safeHtml}${safeJs ? `<script>\n${safeJs}<\/script>` : ''}</body></html>`;
        return { doc, allowImgs, avatarImgs, htmlStartLine, jsStartLine };
    }
    const asObj = (it, keys) => {
        let o;
        if (isPlain(it)) o = liftPhoto(safeCopy(it));
        else if (it && typeof it === 'object' && !Array.isArray(it)) o = {};
        else { const arr = Array.isArray(it) ? it : [it]; o = {}; keys.forEach((k, i) => { if (arr[i] != null) o[k] = arr[i]; }); }
        if (o && o.img && isNeverFor(o.img, CUR_VIEWER)) { delete o.img; delete o.callback; delete o.throwback; }
        return o;
    };
    const hueOf = s => parseInt(hash32(s).slice(0, 4), 16) % 360;
    const grad = s => { const h = hueOf(s); return `background-image:linear-gradient(135deg,hsl(${h},70%,45%),hsl(${(h + 50) % 360},70%,30%))`; };
    const imgStyle = (img, seed, owner) => { if (!img) return grad(seed); const us = photoUrls(img, owner).map(u => cssUrl(safeImgSrc(u))).filter(Boolean); return us.length ? `background-image:${us.map(u => `url('${esc(u)}')`).join(',')},linear-gradient(135deg,#334,#556)` : grad(seed); };
    const detailScreen = (id, title, body) => `<div class="qt-screen ${CUR_SKIN}" data-screen="${esc(id)}"${CUR_APP_ID ? ` data-app="${esc(CUR_APP_ID)}"` : ''}${CUR_VARIANT ? ` data-variant="${esc(CUR_VARIANT)}"` : ''}${CUR_ACCENT ? ` style="${CUR_ACCENT}"` : ''}><div class="qt-appbar glass"><span data-go="back">‹</span><b>${esc(title)}</b></div><div class="qt-pane">${body}</div></div>`;

    /* Story date formatted with theme weekdays/months/era/dateFormat (no April 1 fallback). */
    function dateLabel(day, short) {
        return formatThemeDate(story.clock || {}, CUR_THEME || themeFor('').theme, { day, startWeekday: W.startWeekday, short: !!short });
    }
    /** A day before the story starts: the real date when the story has a calendar date, else "Day 0", "Day -1"… */
    function preStamp(daysAgo) {
        const ck = story.clock || {}; daysAgo = Math.max(1, Number(daysAgo) || 1);
        if (ck.date && /^\d{4}-\d{2}-\d{2}$/.test(ck.date)) { const d = new Date(ck.date + 'T12:00:00'); if (!isNaN(d)) { d.setDate(d.getDate() - ((Number(ck.day) || 1) - 1) - daysAgo); return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); } }
        return `Day ${String(1 - daysAgo).replace("-", "−")}`;
    }
    const STOPW = new Set(['with', 'from', 'that', 'this', 'they', 'their', 'about', 'group', 'chat', 'team', 'club', 'network', 'people', 'friends', 'official', 'public', 'general', 'board', 'forum', 'community']);
    const WORDS = t => String(t || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !STOPW.has(w));
    /** Forum boards a character follows: their stars, plus boards matching their networks, group chats, job or traits, minus boards they un-starred. */
    function forumFavsFor(owner, boards, st) {
        st = isPlain(st) ? st : {};
        const un = new Set(Array.isArray(st.unfavs) ? st.unfavs : []);
        const mine = new Set(Array.isArray(st.favs) ? st.favs : []);
        const ownerNets = (owner && isPlain(owner.networks)) ? owner.networks : null;
        const nets = (Array.isArray(story.networks) ? story.networks : []).filter(n => isPlain(n) && n.id && !isSecretNetwork(n) && ownerNets && hasOwn(ownerNets, n.id) && isVisibleNetMembership(ownerNets[n.id]));
        const words = new Set([...nets.map(n => `${n.name} ${n.type || ''}`), ...GROUPS.filter(g => !g.hideFromMe && !g.hidden && g.set.has(owner.id)).map(g => g.name), owner.job || '', owner.tags ? String(owner.tags).slice(0, 300) : '', owner.interests || ''].flatMap(WORDS));
        const out = new Set(mine);
        (Array.isArray(boards) ? boards : []).forEach(b => { if (isPlain(b) && b.name && !un.has(b.name) && WORDS(`${b.name} ${b.about || ''}`).some(w => words.has(w))) out.add(b.name); });
        return [...out];
    }
    /** Social: everyone in the owner's visible networks, plus everyone whose number they have. */
    function socialPeople(owner) {
        const secretNets = new Set((Array.isArray(story.networks) ? story.networks : []).filter(isSecretNetwork).map(n => n.id));
        const netIds = (owner && isPlain(owner.networks))
            ? Object.keys(owner.networks).filter(k => !secretNets.has(k) && hasOwn(owner.networks, k) && isVisibleNetMembership(owner.networks[k]))
            : [];
        const nets = CHARACTERS.filter(c => c.id !== owner.id && !c.pending && !isHiddenPerson(c) && !SYSTEM_IDS.has(c.id) && !INTRUDER_IDS.has(c.id) && isPlain(c.networks) && netIds.some(n => hasOwn(c.networks, n) && isVisibleNetMembership(c.networks[n])));
        const nums = uniq([...Object.keys(owner.rel || {}), ...Object.keys(owner.nick || {}), ...Object.keys(owner.num || {})]).filter(id => id !== owner.id && hasNum(owner, id) && !SYSTEM_IDS.has(id)).map(id => CHAR_BY_KEY[String(id).toUpperCase()]).filter(c => c && !c.pending && !isHiddenPerson(c));
        const seen = new Set(); return [...nums, ...nets].filter(c => !seen.has(c.id) && seen.add(c.id));
    }
    const APP_RENDERERS = Object.freeze({
        feed: renderNewsApp, news: renderNewsApp,
        board: renderJobsApp,
        social: renderSocialApp,
        forum: renderForumApp,
        mail: renderMailApp,
        browser: renderBrowserApp,
        notes: renderNotesApp,
        weather: renderWeatherApp,
        calendar: renderCalendarApp,
        camera: renderCameraApp,
        gallery: renderGalleryApp,
        login: renderWorkApp,
        phone: renderPhoneApp,
        wallet: renderWalletApp,
        maps: renderMapsApp,
        voicememos: renderVoiceMemosApp,
        music: renderMusicApp,
        clock: renderClockApp,
    });
    const EXTRA_APP_TYPES = new Set(['wallet', 'maps', 'voicememos', 'music', 'clock']);
    const DEFER_EMPTY_TYPES = new Set(['news', 'feed', 'board', 'social', 'forum', 'mail', 'browser', 'notes', 'login', 'phone', 'gallery']);
    // Kept in sync with notifications.js (which imports engine.js, so cannot be imported here).
    const DETAIL_SUFFIX_RE = /-(?:t-\d+|b-\d+|u-\d+|s-\d+|d-\d+|c-\d+|p-\d+|m-\d+|e-\d+|a-\d+|tx-\d+|pl-\d+|st-\d+|cd-\d+|me|new|compose|reader|detail|\d+)$/;
    const EXTRA_APP_SCREEN_RE = /^(?:(wallet)-(?:send|transfer|passes|inventory)|(maps)-(?:pins|places)|(voicememos)-player|(music)-(?:player|radio|podcasts|playlists)|(clock)-(?:alarms|zones|countdowns))$/;
    const EXTRA_APP_SUBS = Object.freeze({
        wallet: /^(?:send|transfer|passes|inventory)$/,
        maps: /^(?:pins|places)$/,
        voicememos: /^player$/,
        music: /^(?:player|radio|podcasts|playlists)$/,
        clock: /^(?:alarms|zones|countdowns)$/,
    });
    const stripScreenSuffix = k => {
        const em = EXTRA_APP_SCREEN_RE.exec(k);
        if (em) return em[1] || em[2] || em[3] || em[4] || em[5] || k;
        return k.replace(DETAIL_SUFFIX_RE, '');
    };
    function renderApp(app, th, rnd, socials, extraFeeds, ctx, shared = {}) {
        const owner = th.owner, A = app.id, appCol = safeColor(app.color, '#4aa3ff');
        const accent = accentStyle(app.custom ? appCol : appAccentColor(app, '#4aa3ff'), '#4aa3ff', app.type || 'feed');
        const vKey = app.type === 'social' ? 'social' : (app.type === 'board' || A === 'jobs') ? 'jobs' : (app.type === 'login' || A === 'work') ? 'work' : (app.type === 'news' || app.type === 'feed') ? 'news' : '';
        const variant = (vKey && CUR_THEME && CUR_THEME.variants && hasOwn(CUR_THEME.variants, vKey) && CUR_THEME.variants[vKey]) || '';
        CUR_SKIN = app.custom ? '' : `qx qx-${esc(app.type || 'feed')}`;
        CUR_ACCENT = accent;
        CUR_VARIANT = variant;
        const T = (aid, k, fb) => appTerm(CUR_THEME, aid, k, fb);
        const bar = `<div class="qt-appbar glass" style="${accent}"><span data-go="back">‹</span><span class="qx-appic" style="background:${appCol}">${renderAppIconHtml(app, iconUrlOf(app))}</span><b>${esc(app.label)}</b>${app.custom ? '<small>✨</small>' : ''}</div>`;
        const wrap = (body, extra) => `<div class="qt-screen ${CUR_SKIN}" data-screen="${esc(A)}"${variant ? ` data-variant="${esc(variant)}"` : ''} style="${accent}">${bar}<div class="qt-pane" style="padding:0">${body}</div></div>${extra || ''}`;
        const search = (ph) => `<div class="qx-search">⌕<input data-filter placeholder="${esc(ph)}"></div>`;
        if (typeof shared.isSnoopLocked === 'function' && shared.isSnoopLocked(app)) {
            const gateAppId = (typeof shared.snoopLockKey === 'function' && shared.snoopLockKey(app)) || A;
            return `<div class="qt-screen ${CUR_SKIN || 'qx'}" data-screen="${esc(A)}" data-snoop-locked="1" style="${accent}">${bar}<div class="qt-pane" style="padding:0">${renderSnoopLockedGate({ appId: gateAppId, label: app.label, snoop: shared.snoop, interactive: !!ctx.interactive, hasSpoiler: HAS_SPOILER })}</div></div>`;
        }
        if (app.custom) {
            const allowList = typeof ctx.allowedAppImgs === 'function' ? ctx.allowedAppImgs(app.id) : ctx.allowedAppImgs;
            const allowAvatars = typeof ctx.allowAppAvatars === 'function' ? ctx.allowAppAvatars(app.id) : (ctx.allowAppAvatars !== false);
            const appFeed = (extraFeeds && !BAD_BOOT_KEYS.has(app.id) && !isBadKey(app.id) && Object.prototype.hasOwnProperty.call(extraFeeds, app.id) && Array.isArray(extraFeeds[app.id])) ? extraFeeds[app.id] : [];
            const appSt = (ctx.appState && typeof ctx.appState === 'object' && !BAD_BOOT_KEYS.has(app.id) && !isBadKey(app.id) && hasOwn(ctx.appState, app.id)) ? ctx.appState[app.id] : undefined;
            const built = customAppDoc(app, owner, appSt, allowList, { registeredNamespaces: ctx.registeredNamespaces, allowAvatars, feed: appFeed, theme: CUR_RES_THEME, externalFonts: ctx.externalFonts });
            const isEager = !shared.isLocked && (ctx.eagerCustomApps === true || shared.activeScreen === A);
            const docAttr = isEager ? 'srcdoc' : 'data-lazy-srcdoc';
            return `<div class="qt-screen${(!shared.isLocked && shared.activeScreen === A) ? ' is-active' : ''}" data-screen="${esc(A)}">${bar}<div class="qt-pane qt-pane--app"><iframe class="qt-appframe" sandbox="allow-scripts" data-appid="${esc(A)}" data-allow-imgs="${esc(JSON.stringify(built.allowImgs))}" data-avatar-imgs="${esc(JSON.stringify(built.avatarImgs || []))}" ${docAttr}="${esc(built.doc)}"></iframe></div></div>`;
        }
        const { items, fresh } = feedItems(app, th, rnd, extraFeeds);
        const hint = t => `<div class="qt-hint">${t}</div>`;
        const isNew = i => i < fresh ? '<span class="qa-chip is-new">new</span>' : '';
        const fn = hasOwn(APP_RENDERERS, app.type) ? APP_RENDERERS[app.type] : null;
        if (fn) {
            const relLabel = cid => { const r = (owner.rel && hasOwn(owner.rel, cid) && owner.rel[cid]) || ''; return (r && hasOwn(REL_LABEL, r)) ? REL_LABEL[r] : r; };
            return fn({
                app, th, rnd, socials, extraFeeds, ctx, story: shared.story || story, W, owner,
                theme: CUR_THEME, variant, accent, items, fresh,
                contacts: shared.contacts || buildContacts(th, [], ctx),
                groups: shared.groups || GROUPS,
                blockedSet: shared.blockedSet || null,
                snoop: shared.snoop || null,
                isSnoopLocked: shared.isSnoopLocked || null,
                callbackBadge: CUR_CB_BADGE,
                allApps: shared.allApps || APPS,
                device: shared.device || null,
                isLocked: !!shared.isLocked,
                wrap, detailScreen, search, hint, T,
                appLabel: (id, fb) => (CUR_APP_LABEL ? CUR_APP_LABEL(id, fb) : fb),
                asObj, imgStyle, photoUrl, photoUrls, callbackUrls, isNeverFor, canSee: CAN_SEE, hasSpoiler: HAS_SPOILER, missPic,
                ava, avatarUrl, charById, dmTitle, getCharPublic, getCharPublicKnown,
                applyEmoji, seeded, dateLabel, socialPeople, forumFavsFor, relLabel,
            });
        }
        if (app.type === 'settings') {
            let sBody = renderSettingsApp({ owner, avatarHtml: ava(owner, 'qt-li-ava'), model: ctx.settingsModel, carrier: (CUR_THEME && CUR_THEME.carrier) || W.networkName });
            if (!shared.snooping && Array.isArray(ctx.snoopLog) && ctx.snoopLog.length > 0) {
                const logHtml = renderSnoopLogSection(ctx.snoopLog, { clock: story.clock || {}, charById, hasSpoiler: HAS_SPOILER });
                if (logHtml) sBody = sBody.endsWith('</div>') ? (sBody.slice(0, -6) + logHtml + '</div>') : (sBody + logHtml);
            }
            return wrap(sBody);
        }
        const defRows = (Array.isArray(items) ? items : []).map((n, i) => {
            if (!isValidFeedRaw(n) || (isPlain(n) && isHiddenItem(n, { checkLocked: true, checkDeleted: true }))) return '';
            const o = asObj(n, ['title', 'body']);
            return `<div class="qa-item"><div class="qa-main"><div class="qa-title">${isNew(i)}${esc(o.title || o.text || '')}</div>${o.body ? `<div class="qa-snip">${esc(o.body)}</div>` : ''}</div></div>`;
        }).filter(Boolean);
        const body = defRows.length ? defRows.join('') : hint('Nothing here yet.');
        return wrap(`<div class="qa-list">${body}</div>`);
    }

    // ctx = { seed, prior:[lines], history:[chat summaries], live, interactive, extraFeeds:{appId:[items]}, customApps:[...] }
    function homeModel(allApps, ownerId = '') {
        const per = (ownerId && story.homeLayouts && typeof story.homeLayouts === 'object' && Object.prototype.hasOwnProperty.call(story.homeLayouts, ownerId)) ? story.homeLayouts[ownerId] : null;
        return resolveHomeLayout(allApps, per, story.homeLayout).items;
    }
    function renderPhone(th, ctx) {
        ctx = { seed: th.seed, live: false, interactive: false, ...(isPlain(ctx) ? safeCopy(ctx) : {}) };
        if (!Array.isArray(ctx.prior)) ctx.prior = [];
        if (!Array.isArray(ctx.history)) ctx.history = [];
        if (!isPlain(ctx.extraFeeds)) ctx.extraFeeds = {};
        if (!Array.isArray(ctx.customApps)) ctx.customApps = [];
        if (!isPlain(ctx.appState)) ctx.appState = {};
        const clockTime = (story.clock && typeof story.clock.time === 'string' && story.clock.time.trim()) ? story.clock.time.trim() : '';
        const clockMin = (ctx.interactive && clockTime) ? parseTimeMin(clockTime) : null;
        const owner = th.owner, ownerKey = owner.key, isNight = clockMin != null ? (timeOfDayFromHour(Math.floor(clockMin / 60)) === 'NIGHT') : (th.mode === 'NIGHT'), rnd = seeded(ctx.seed + 'feeds');
        const resTheme = themeFor(owner.id, ctx.theme);
        const thTheme = resTheme.theme;
        LAST_THEME = resTheme;
        const rawDev = ctx.deviceState !== undefined
            ? ctx.deviceState
            : (ctx.interactive && story.deviceState && typeof story.deviceState === 'object' && Object.prototype.hasOwnProperty.call(story.deviceState, owner.id) ? story.deviceState[owner.id] : null);
        const device = normalizeDeviceState(rawDev, owner.id);
        const active0 = new Set(th.moods);
        (owner.overlays || []).forEach(o => active0.add(String(o).toUpperCase()));
        const thDead = active0.has('DEAD');
        const thLow = active0.has('LOWBATT');
        deviceFxTokens(device).forEach(t => active0.add(t));
        const hasBatFlag = th.flags.BATTERY !== undefined && th.flags.BATTERY !== null && String(th.flags.BATTERY).trim() !== '';
        const batFlagNum = hasBatFlag ? parseInt(th.flags.BATTERY, 10) : NaN;
        const bat = thDead ? 0
            : (hasBatFlag && Number.isFinite(batFlagNum)) ? clamp(batFlagNum, 0, 100)
            : (hasBatFlag ? 50
            : (active0.has('DEAD') ? 0
            : (thLow && device.battery > 15 ? 9 : device.battery)));
        if (hasBatFlag && Number.isFinite(batFlagNum) && !thDead && bat > 0) {
            active0.delete('DEAD');
            if (bat > 15 && !thLow) active0.delete('LOWBATT');
        }
        const snoop = (isPlain(ctx.snoop) && ctx.snoop.active === true) ? ctx.snoop : null;
        const snooping = ctx.snooping === true || !!snoop;
        if (snoop && snoop.unlockedDevice !== true && !ctx.bypassLock) active0.add('LOCK');
        if (ctx.bypassLock) active0.delete('LOCK');
        const viewerIdRaw = (snoop && typeof snoop.viewerId === 'string') ? snoop.viewerId.trim() : '';
        const snoopViewerId = (viewerIdRaw && !isBadKey(viewerIdRaw)) ? (slug(viewerIdRaw) || viewerIdRaw) : '';
        const prevViewer = CUR_VIEWER, prevSnoopViewer = CUR_SNOOP_VIEWER, prevNever = CUR_NEVER, prevTheme = CUR_THEME, prevResTheme = CUR_RES_THEME, prevAppLabel = CUR_APP_LABEL, prevCkey = CUR_CKEY, prevMembers = CUR_MEMBERS, prevReacts = CUR_REACTS, prevInter = CUR_INTERACTIVE, prevCbBadge = CUR_CB_BADGE, prevThBank = CUR_TH_EMOJI_BANK, prevThSeed = CUR_TH_SEED;
        CUR_CB_BADGE = ctx.callbackBadge !== undefined ? ctx.callbackBadge !== false : (story.callbackBadge !== false && !(isPlain(story.photoCallbacks) && story.photoCallbacks.badge === false));
        CUR_NEVER = buildNeverMap(story.photoNever);
        CUR_SNOOP_VIEWER = snoopViewerId;
        CUR_VIEWER = owner.id || null; CUR_THEME = thTheme; CUR_RES_THEME = resTheme; CUR_CKEY = th.ckey || ''; CUR_MEMBERS = uniq([owner.id, ...((th.chat && Array.isArray(th.chat.members)) ? th.chat.members : [])].filter(Boolean)); CUR_REACTS = (isPlain(ctx.interactions) && isPlain(ctx.interactions.reactions)) ? ctx.interactions.reactions : null; CUR_INTERACTIVE = !!ctx.interactive; CUR_TH_EMOJI_BANK = typeof th._emojiBank === 'string' ? th._emojiBank : ''; CUR_TH_SEED = String(th.seed || ''); CUR_APP = ''; CUR_TOKENS = [isNight ? 'night' : 'day', ...[...active0].map(x => String(x).toLowerCase()), ...(Array.isArray(ctx.tokens) ? ctx.tokens : []).map(x => String(x).toLowerCase())];
        try {
        const isLightThemed = !!(resTheme.surfaceOverridden && thTheme.surfaceMode === 'light');
        const pal = owner.palette || DEFAULT_PALETTE, bg = bgUrls(owner, CUR_VIEWER, { skipStBg: isLightThemed });
        const lText = safeColor(pal.leftText, DEFAULT_PALETTE.leftText);
        const rText = safeColor(pal.rightText, DEFAULT_PALETTE.rightText);
        const lDarkInk = contrastInk(lText, { fallback: null }) === '#fafdff';
        const rDarkInk = contrastInk(rText, { fallback: null }) === '#fafdff';
        const style = [`--bg-image-day:${bg.dayCss}`, `--bg-image-night:${bg.nightCss}`, `--bubble-left-bg:${safeColor(pal.leftBg, DEFAULT_PALETTE.leftBg)}`, `--bubble-left-border:${safeColor(pal.leftBorder, DEFAULT_PALETTE.leftBorder)}`,
            `--bubble-left-text:${lText}`, `--bubble-left-frost:${lDarkInk ? 'rgba(244,246,252,max(var(--phx-frost,.55),.65))' : 'rgba(14,16,28,var(--phx-frost,.55))'}`, `--bubble-left-shadow:${lDarkInk ? '0 1px 1px rgba(255,255,255,.45)' : '0 1px 1px rgba(0,0,0,.55)'}`,
            `--bubble-right-bg:${safeColor(pal.rightBg, DEFAULT_PALETTE.rightBg)}`, `--bubble-right-border:${safeColor(pal.rightBorder, DEFAULT_PALETTE.rightBorder)}`,
            `--bubble-right-text:${rText}`, `--bubble-right-frost:${rDarkInk ? 'rgba(244,246,252,max(var(--phx-frost,.55),.65))' : 'rgba(14,16,28,var(--phx-frost,.55))'}`, `--bubble-right-shadow:${rDarkInk ? '0 1px 1px rgba(255,255,255,.45)' : '0 1px 1px rgba(0,0,0,.55)'}`].join(';');
        const day = th.day, dotw = weekdayLabel(((day || 1) - 1) + W.startWeekday, thTheme);
        const loc = th.flags.LOC || locationForDay(day);
        const headerTimeRaw = ctx.interactive
            ? (clockTime || th.headerTime || (isNight ? '20:00' : '08:23'))
            : (th.headerTime || clockTime || (isNight ? '20:00' : '08:23'));
        const headerTime = formatThemeTime(headerTimeRaw, thTheme);
        const active = new Set(active0);
        const isLocked = active.has('LOCK');
        const passLocked = isLocked && (!!device.passcode || !!(snoop && snoop.hasPasscode === true));
        const rawHidden = new Set(Array.isArray(ctx.hiddenApps) ? ctx.hiddenApps : (ctx.hiddenApps instanceof Set ? ctx.hiddenApps : []));
        const hidden = new Set(rawHidden);
        const hasCtxOptIn = isPlain(ctx.optInApps) || (isPlain(ctx.extraApps) && isPlain(ctx.extraApps.enabled));
        const rawOptIn = isPlain(ctx.optInApps)
            ? (isPlain(ctx.optInApps.enabled) ? ctx.optInApps.enabled : ctx.optInApps)
            : (isPlain(ctx.extraApps) && isPlain(ctx.extraApps.enabled)
                ? ctx.extraApps.enabled
                : (isPlain(story.optInApps) ? (isPlain(story.optInApps.enabled) ? story.optInApps.enabled : story.optInApps) : null));
        const ownerApps = (ctx.customApps || []).filter(a => a && a.id).map(a => (a.html || a.js) ? Object.assign({ icon: '✨', color: '#8b5cf6' }, a, { custom: true, id: 'x-' + slug(a.id) }) : Object.assign({ icon: '📱', color: '#64748b', type: 'feed' }, a, { id: slug(a.id) })).filter(a => !APPS.some(b => b.id === a.id));
        const disabledOptIn = new Set();
        const disabledOptInType = new Map();
        for (const id of EXTRA_APP_TYPES) {
            if (rawHidden.has(id)) { disabledOptIn.add(id); disabledOptInType.set(id, id); continue; }
            if (rawOptIn) {
                if (hasCtxOptIn) {
                    if (!hasOwn(rawOptIn, id) || rawOptIn[id] !== true) { disabledOptIn.add(id); disabledOptInType.set(id, id); }
                } else if (hasOwn(rawOptIn, id) && rawOptIn[id] !== true) {
                    const hasPhoneModel = isPlain(ctx.extraApps) && hasOwn(ctx.extraApps, id) && isPlain(ctx.extraApps[id]);
                    if (!hasPhoneModel) { disabledOptIn.add(id); disabledOptInType.set(id, id); }
                }
            }
        }
        for (const a of [...APPS, ...ownerApps]) {
            if (!a || a.custom === true) continue;
            const tp = a.type ? String(a.type).trim().toLowerCase() : '';
            if (!EXTRA_APP_TYPES.has(tp)) continue;
            const aid = a.id ? String(a.id).trim().toLowerCase() : '';
            if (aid && (disabledOptIn.has(tp) || rawHidden.has(a.id) || rawHidden.has(aid))) {
                disabledOptIn.add(aid);
                disabledOptInType.set(aid, tp);
            }
        }
        for (const id of disabledOptIn) hidden.add(id);
        const isDisabledOptInObj = x => {
            if (!disabledOptIn.size || !x || x.custom === true) return false;
            const aid = x.id ? String(x.id).trim().toLowerCase() : '';
            const atp = x.type ? String(x.type).trim().toLowerCase() : '';
            return !!(aid && disabledOptIn.has(aid)) || !!(atp && disabledOptIn.has(atp));
        };
        const viewerChar = viewerIdRaw ? getCharPublicKnown(viewerIdRaw) : null;
        const viewerName = viewerChar ? (viewerChar.handle || viewerChar.name || viewerIdRaw) : viewerIdRaw;
        const strictDefer = !ctx.interactive && ctx.deferHidden === true;
        const softDefer = !ctx.interactive && ctx.deferHidden !== false;
        ctx._isLocked = isLocked;
        const chat = th.chat;
        const carrier = thTheme.carrier || W.networkName || 'Net';
        const allApps0 = [
            ...APPS.filter(a => !(a.custom === true ? rawHidden.has(a.id) : hidden.has(a.id)) && !isDisabledOptInObj(a) && a.type !== 'plot' && a.id !== 'phxplot'),
            ...ownerApps.filter(a => !(a.custom === true ? rawHidden.has(a.id) : hidden.has(a.id)) && !isDisabledOptInObj(a) && a.type !== 'plot' && a.id !== 'phxplot'),
            ...(!APPS.some(a => a.type === 'camera') && !hidden.has('camera') && !ownerApps.some(a => a.id === 'camera') ? [{ id: 'camera', label: 'Camera', icon: '📷', color: '#374151', type: 'camera' }] : []),
            ...(!passLocked && ctx.settingsModel && !APPS.some(a => a.type === 'settings') && !hidden.has('phxsettings') ? [{ id: 'phxsettings', label: 'Settings', icon: '⚙️', color: '#636366', type: 'settings' }] : []),
        ];
        const SK = Object.assign(Object.create(null), resTheme.appSkins || {});
        const SKIN_KEYS = new Set(['label', 'icon', 'iconImage', 'color', 'hidden']);
        const allAppsSkinned = allApps0.map(a => {
            const base = { label: a.label, icon: a.icon, color: a.color };
            const sObj = SK[a.id] && typeof SK[a.id] === 'object' ? SK[a.id] : null;
            if (!sObj) return Object.assign({}, a, { base });
            const patch = Object.fromEntries(Object.entries(sObj).filter(([k, v]) => SKIN_KEYS.has(k) && (k === 'hidden' ? typeof v === 'boolean' : !!v)).map(([k, v]) => [k, k === 'color' ? safeColor(v, a.color || '#64748b') : v]));
            return Object.assign({}, a, patch, { base });
        });
        const allApps = allAppsSkinned.filter(a => a.hidden !== true);
        const appById = new Map();
        const enabledAppIds = new Set();
        for (const a of allAppsSkinned) {
            const aid = a && a.id ? String(a.id).trim() : '';
            if (!aid) continue;
            const low = aid.toLowerCase();
            appById.set(aid, a);
            if (!appById.has(low)) appById.set(low, a);
            enabledAppIds.add(low);
        }
        const isDisabledOptIn = x => {
            if (!disabledOptIn.size || !x) return false;
            if (typeof x === 'string') {
                const k = x.trim().toLowerCase();
                if (!k || enabledAppIds.has(k)) return false;
                if (disabledOptIn.has(k)) return true;
                const base = stripScreenSuffix(k);
                if (base !== k && !enabledAppIds.has(base) && disabledOptIn.has(base)) return true;
                const dash = k.lastIndexOf('-');
                if (dash > 0) {
                    const pre = k.slice(0, dash), suf = k.slice(dash + 1);
                    const tp = disabledOptInType.get(pre);
                    if (tp && hasOwn(EXTRA_APP_SUBS, tp) && EXTRA_APP_SUBS[tp].test(suf) && !enabledAppIds.has(pre)) return true;
                }
                return false;
            }
            return isDisabledOptInObj(x);
        };
        const rawStart = (typeof ctx.startScreen === 'string' && ctx.startScreen.trim()) ? ctx.startScreen.trim() : '';
        const safeStart = (rawStart && isDisabledOptIn(rawStart)) ? 'apps' : rawStart;
        const activeScreen = isLocked ? 'lock' : (safeStart || 'chat');
        const rawLockedApps = snoop
            ? (Array.isArray(snoop.stillLockedApps) ? snoop.stillLockedApps : [])
            : (snooping && Array.isArray(device.lockedApps) ? device.lockedApps : []);
        const snoopLockedSet = new Set(rawLockedApps.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean));
        const directLockKey = k => {
            if (!k) return '';
            if (snoopLockedSet.has(k)) return k;
            if (k === 'chat' && snoopLockedSet.has('chats')) return 'chats';
            if (k === 'chats' && snoopLockedSet.has('chat')) return 'chat';
            if (k === 'phxclues' && snoopLockedSet.has('clues')) return 'clues';
            if (k === 'clues' && snoopLockedSet.has('phxclues')) return 'phxclues';
            return '';
        };
        const snoopLockKey = x => {
            if (!snoopLockedSet.size || !x) return '';
            if (typeof x === 'string') {
                const k = x.trim();
                if (!k) return '';
                const d0 = directLockKey(k);
                if (d0) return d0;
                const kl = k.toLowerCase();
                let base = k;
                if (kl === 'chat' || kl === 'chats' || kl === 'chats-new' || /^convo-\d+$/.test(kl)) base = 'chats';
                else if (kl === 'contacts' || kl === 'contact-new' || /^contact-(?:c-)?\d+$/.test(kl)) base = 'contacts';
                else if (kl === 'phxclues') base = 'clues';
                else if (!appById.has(k) && !appById.has(kl)) {
                    const stripped = stripScreenSuffix(kl);
                    if (stripped !== kl) {
                        base = k.slice(0, stripped.length);
                    } else {
                        const dash = kl.lastIndexOf('-');
                        if (dash > 0) {
                            const pre = k.slice(0, dash);
                            const pa = appById.get(pre) || appById.get(pre.toLowerCase());
                            const ptp = pa && pa.type ? String(pa.type).trim().toLowerCase() : '';
                            if (ptp && hasOwn(EXTRA_APP_SUBS, ptp) && EXTRA_APP_SUBS[ptp].test(kl.slice(dash + 1))) base = pre;
                        }
                    }
                }
                const bl = base.toLowerCase();
                const d1 = directLockKey(base) || (bl !== base ? directLockKey(bl) : '');
                if (d1) return d1;
                const hit = appById.get(k) || appById.get(kl) || appById.get(base) || appById.get(bl);
                if (hit) {
                    return directLockKey(hit.id ? String(hit.id).trim() : '') || directLockKey(hit.type ? String(hit.type).trim() : '');
                }
                for (const a of allAppsSkinned) {
                    if (!a || a.custom === true || !a.type || String(a.type).trim().toLowerCase() !== bl) continue;
                    const ak = directLockKey(a.id ? String(a.id).trim() : '');
                    if (ak) return ak;
                }
                return '';
            }
            return directLockKey(x.id ? String(x.id).trim() : '') || directLockKey(x.type ? String(x.type).trim() : '');
        };
        const isSnoopLocked = x => !!snoopLockKey(x);
        const appLabel = (id, d) => resolveAppLabel(id, thTheme, allAppsSkinned, d);
        CUR_APP_LABEL = appLabel;
        const chatsApp = allAppsSkinned.find(a => !a.custom && (a.id === 'chats' || a.type === 'chats'));
        const contactsApp = allAppsSkinned.find(a => !a.custom && (a.id === 'contacts' || a.type === 'contacts'));
        const chatsRenamed = !!((SK.chats && SK.chats.label) || (chatsApp && SK[chatsApp.id] && SK[chatsApp.id].label) || (chatsApp && chatsApp.label && chatsApp.label !== 'Messages'));
        const dmBrand = chatsRenamed ? appLabel('chats', 'Messages') : (W.chatAppName || appLabel('chats', 'Messages'));
        const chatsAccent = accentStyle(appAccentColor(chatsApp, '#34c759', resTheme), '#34c759', 'chats', resTheme);
        const contactsAccent = accentStyle(appAccentColor(contactsApp, '#0a84ff', resTheme), '#0a84ff', 'contacts', resTheme);

        let hSub, leftAva = '', strip = '';
        const circ = c => ava(c, 'qt-header-avatar-circle');
        if (chat.kind === 'group') { const gv = chat.vibe || groupVibeOf(chat.title); hSub = `${gv ? VIBE_LABEL(gv) + ' · ' : ''}${chat.members.length} members`; strip = chat.members.slice(0, 8).map(id => circ(charById(id))).join('') + (chat.members.length > 8 ? `<div class="qt-header-avatar-circle qt-more">+${chat.members.length - 8}</div>` : ''); }
        else if (chat.kind === 'self') { hSub = 'Only you can see this'; leftAva = ava(owner, 'qt-header-avatar-main'); }
        else { const dc = isPlain(chat.contact) ? chat.contact : DEFAULT_CHAR; hSub = active.has('NOSIGNAL') ? 'Waiting for network…' : (chat.pairName ? dc.handle + ' · ' : '') + dmBrand + ' · ' + appTerm(thTheme, 'chats', 'encrypted', 'Encrypted'); leftAva = ava(dc, 'qt-header-avatar-main'); }

        const msgs = Array.isArray(th.messages) ? th.messages : []; const fail = new Set();
        const blockedAt = msgs.findIndex(m => isPlain(m) && m.kind === 'event' && m.ev === 'BLOCKED');
        if (blockedAt >= 0) msgs.forEach((m, i) => { if (i > blockedAt && isPlain(m) && m.cfg && m.cfg.key === ownerKey && m.kind !== 'event') fail.add(i); });
        if (active.has('NOSIGNAL')) { for (let i = msgs.length - 1; i >= 0; i--) { const m = msgs[i]; if (!isPlain(m) || m.kind === 'event') continue; if (!m.cfg || m.cfg.key !== ownerKey) break; fail.add(i); } }
        const member = new Set(); const anchor = new Map();
        (Array.isArray(th.txBlocks) ? th.txBlocks : []).forEach(b => { if (!isPlain(b)) return; anchor.set(b.anchorIndex, b); (Array.isArray(b.messageIndexes) ? b.messageIndexes : []).forEach(i => member.add(i)); });
        let lastOwn = -1, lastAny = -1;
        msgs.forEach((m, i) => { if (!isPlain(m) || member.has(i) || m.kind === 'event') return; lastAny = i; if (m.cfg && m.cfg.key === ownerKey && !fail.has(i)) lastOwn = i; });
        const showReceipts = device.readReceipts != null ? device.readReceipts : S.readReceipts;
        const metaFor = i => fail.has(i) ? '⚠ Not delivered' : (showReceipts && i === lastOwn ? (i === lastAny ? appTerm(thTheme, 'chats', 'delivered', 'Delivered') : (chat.kind === 'group' ? 'Seen by ' + Math.max(1, chat.members.length - 1) : appTerm(thTheme, 'chats', 'read', 'Read'))) : '');

        const chunks = [], rendered = new Set();
        const sideOf = m => m.kind === 'event' || m.kind === 'unsent' ? 'center' : (m.cfg && m.cfg.key === ownerKey ? 'right' : 'left');
        for (let i = 0; i < msgs.length; i++) {
            const b = anchor.get(i);
            if (b) { chunks.push({ html: renderTxtt(ownerKey, b, msgs), txtt: true }); rendered.add(b.id); }
            if (member.has(i) || !isPlain(msgs[i]) || !isPlain(msgs[i].cfg)) continue;
            if (msgs[i].kind === 'event' && msgs[i].ev === 'ALERT' && msgs[i].alert && (isDisabledOptIn(msgs[i].alert.app) || isSnoopLocked(msgs[i].alert.app))) continue;
            chunks.push({ html: renderMessage(ownerKey, msgs[i], metaFor(i)), side: sideOf(msgs[i]), buzz: msgs[i].cfg.key !== ownerKey });
        }
        th.txBlocks.forEach(b => { if (!rendered.has(b.id)) chunks.push({ html: renderTxtt(ownerKey, b, msgs), txtt: true }); });

        const vis = th.flags.SHOW ? (/all/i.test(th.flags.SHOW) ? 999 : clamp(parseInt(th.flags.SHOW, 10) || 4, 2, 99)) : (ctx.interactive ? 999 : clamp(parseInt(S.phoneLinesVisible, 10) || 5, 2, 99));
        const firstVisible = Math.max(0, chunks.length - vis);
        let lastStamp = null;
        const stampRow = st => { if (!st || st === lastStamp) return ''; lastStamp = st; return `<div class="qt-divider qt-daystamp">${esc(st)}</div>`; };
        const safePrior = ctx.prior.filter(isPlain);
        const priorHtml = safePrior.map(l => {
            const pTxt = typeof l.text === 'string' ? scrubNeverText(l.text, CUR_MEMBERS) : l.text;
            const pb = renderInlineMessageBody(pTxt, inlineHelpersFor(l.sid));
            return stampRow(l.stamp) + (pb.kind === 'unsent' ? sysRow(pb.html) : bubbleRow(ownerKey, { cfg: charById(l.sid), time: l.time }, pb.html, ['qt-bubble--old', pb.cls].filter(Boolean).join(' ')));
        }).join('');
        const hasDayEv = msgs.some(m => isPlain(m) && m.kind === 'event' && m.ev === 'DAY');
        const topStamp = !hasDayEv && ctx.stamp && ctx.stamp !== lastStamp ? `<div class="qt-divider qt-daystamp">${esc(ctx.stamp)}</div>` : '';
        const hiddenCount = safePrior.length + firstVisible;
        const live = ctx.live && S.liveReveal && !th.txBlocks.length;
        const liveFrom = live ? Math.max(firstVisible, chunks.length - S.liveRevealCount) : chunks.length;
        const threadHtml = (hiddenCount ? `<button type="button" class="qt-older" data-act="older">▲ Show ${hiddenCount} earlier message${hiddenCount > 1 ? 's' : ''}</button>` : '') +
            (priorHtml ? `<div class="qt-oldwrap">${priorHtml}</div>` : '') + (topStamp || (priorHtml && !hasDayEv ? `<div class="qt-divider">${esc(dotw)} · ${esc(headerTime)}</div>` : '')) +
            chunks.map((c, k) => k < firstVisible ? `<div class="qt-oldwrap">${c.html}</div>` : k >= liveFrom ? `<div class="qt-live" data-side="${c.side || 'left'}" data-buzz="${c.buzz ? 1 : 0}">${c.html}</div>` : c.html).join('\n');

        const overlayHtml = ctx.noFx ? '' : [...active].filter(m => OVERLAY_FILES[m]).map(m => { const of = FIND('shared', ['overlay', String(OVERLAY_FILES[m]).toLowerCase()], [], CUR_VIEWER); const u = of === IMG_BLOCKED ? '' : cssUrl(safeImgSrc(of || imgUrl(fill(PATH.overlay, OVERLAY_FILES[m])))); const cls = String(m).toLowerCase().replace(/[^a-z0-9_-]/g, ''); return u ? `<div class="qt-overlay qt-overlay-${cls}" style="background-image:url('${esc(u)}')"></div>` : ''; }).join('');
        const fxTokens = ctx.noFx ? '' : [...active].filter(m => FX_TAGS.includes(m)).join(' ');

        const blockedSet = new Set(device.blocked || []);
        const chatsLockKey = snoopLockKey(chatsApp || 'chats') || snoopLockKey('chats') || snoopLockKey('chat');
        const contactsLockKey = snoopLockKey(contactsApp || 'contacts') || snoopLockKey('contacts');
        const cluesLockKey = snoopLockKey('clues');
        const chatsLocked = !!chatsLockKey;
        const contactsLocked = !!contactsLockKey;
        const cluesLocked = !!cluesLockKey;
        const typeLocked = tp => isSnoopLocked(tp) || allAppsSkinned.some(a => !a.custom && a.type === tp && isSnoopLocked(a));
        const notesLocked = typeLocked('notes');
        const galleryLocked = typeLocked('gallery');
        const weatherLocked = typeLocked('weather');
        const calLocked = typeLocked('calendar');
        const musicLocked = typeLocked('music');
        const phoneLocked = typeLocked('phone');
        const mailLocked = typeLocked('mail');
        const workLocked = typeLocked('login') || isSnoopLocked('work');
        const socialLocked = typeLocked('social');
        const forumLocked = typeLocked('forum');
        const newsLocked = typeLocked('news');
        const jobsLocked = typeLocked('board') || isSnoopLocked('jobs');
        const browserLocked = typeLocked('browser');
        const stripScopedPrefix = (val, pre) => {
            if (Array.isArray(val)) return val.filter(k => typeof k !== 'string' || !k.startsWith(pre));
            if (!isPlain(val)) return val;
            const out = {};
            for (const k of Object.keys(val)) if (!k.startsWith(pre)) out[k] = val[k];
            return out;
        };
        const collectPhotoKeys = (...lists) => {
            const out = new Set();
            for (const list of lists) {
                if (!Array.isArray(list)) continue;
                for (const x of list) {
                    if (typeof x === 'string' && x.trim()) out.add(x.trim());
                    else if (isPlain(x)) {
                        for (const k of [x.id, x.img, x.key, x.assetId]) {
                            if (typeof k === 'string' && k.trim()) out.add(k.trim());
                            else if (typeof k === 'number' && Number.isFinite(k)) out.add(String(k));
                        }
                    }
                }
            }
            return [...out];
        };
        let safeContactsModel = ctx.contactsModel;
        if (contactsLocked) {
            safeContactsModel = null;
        } else if ((chatsLocked || galleryLocked || phoneLocked) && isPlain(ctx.contactsModel)) {
            safeContactsModel = {
                ...ctx.contactsModel,
                ...(Array.isArray(ctx.contactsModel.items) ? {
                    items: ctx.contactsModel.items.map(it => isPlain(it) ? {
                        ...it,
                        ...(chatsLocked ? { sharedGroups: [] } : {}),
                        ...(galleryLocked ? { sharedPhotos: [] } : {}),
                        ...(phoneLocked ? { recentCalls: [] } : {}),
                    } : it),
                } : {}),
            };
        }
        let safeInter = ctx.interactions;
        if (snoopLockedSet.size && (isPlain(ctx.interactions) || (galleryLocked && isPlain(ctx.photoAlbums)))) {
            safeInter = isPlain(ctx.interactions) ? { ...ctx.interactions } : {};
            if (galleryLocked) {
                const prevP = isPlain(safeInter.photos) ? safeInter.photos : null;
                const prevA = isPlain(ctx.photoAlbums) ? ctx.photoAlbums : null;
                safeInter.photos = {
                    favorites: [],
                    hidden: collectPhotoKeys(prevP && prevP.hidden, prevA && prevA.hidden),
                    deleted: collectPhotoKeys(prevP && prevP.deleted, prevA && prevA.deleted),
                    purged: collectPhotoKeys(prevP && prevP.purged),
                    captions: {},
                };
            }
            if (notesLocked) safeInter.notes = { items: [], deleted: [] };
            if (contactsLocked) { safeInter.contacts = {}; safeInter.customContacts = []; }
            if (phoneLocked) {
                safeInter.voicemails = []; safeInter.deletedVoicemails = [];
                safeInter.callLogs = []; safeInter.discoveredHotlines = [];
                safeInter.read = stripScopedPrefix(safeInter.read, 'voicemail:');
            }
            if (chatsLocked) { safeInter.chats = {}; safeInter.reactions = {}; }
            if (mailLocked) {
                safeInter.mail = { meta: {}, drafts: [], sent: [], replyTo: {}, unsubscribed: [] };
                safeInter.read = stripScopedPrefix(safeInter.read, 'mail:');
            }
            if (workLocked) {
                safeInter.work = { signedIn: false, signedInAt: null, tasks: [], taskDone: {}, shifts: [] };
                safeInter.read = stripScopedPrefix(safeInter.read, 'work:');
            }
            if (socialLocked) {
                safeInter.mutedAuthors = []; safeInter.pinnedPosts = []; safeInter.reportedPosts = [];
                safeInter.likes = stripScopedPrefix(safeInter.likes, 'social:');
                safeInter.follows = stripScopedPrefix(safeInter.follows, 'social:');
                safeInter.saves = stripScopedPrefix(safeInter.saves, 'social:');
            }
            if (forumLocked) { safeInter.votes = {}; safeInter.saves = stripScopedPrefix(safeInter.saves, 'forum:'); }
            if (newsLocked) safeInter.saves = stripScopedPrefix(safeInter.saves, 'news:');
            if (jobsLocked) safeInter.jobs = {};
            if (browserLocked) safeInter.browser = { bookmarks: [], tabs: [], history: [], incognito: false };
            if (weatherLocked) { safeInter.weatherUnit = ''; safeInter.weatherArea = ''; }
        }
        let safeExtraApps = ctx.extraApps;
        if (snoopLockedSet.size && isPlain(ctx.extraApps)) {
            let eaCopy = null;
            const mutEa = () => { if (!eaCopy) eaCopy = { ...ctx.extraApps }; return eaCopy; };
            for (const tp of EXTRA_APP_TYPES) {
                if (typeLocked(tp) && hasOwn(ctx.extraApps, tp)) mutEa()[tp] = { locked: true, appId: snoopLockKey(tp) || tp };
            }
            if (calLocked && !typeLocked('clock') && isPlain(ctx.extraApps.clock) && Array.isArray(ctx.extraApps.clock.countdowns)) {
                mutEa().clock = { ...ctx.extraApps.clock, countdowns: ctx.extraApps.clock.countdowns.filter(c => !isPlain(c) || (typeof c.source === 'string' ? c.source.trim().toLowerCase() : '') !== 'calendar') };
            }
            if (chatsLocked && !typeLocked('maps') && isPlain(ctx.extraApps.maps) && Array.isArray(ctx.extraApps.maps.places)) {
                mutEa().maps = { ...ctx.extraApps.maps, places: ctx.extraApps.maps.places.filter(p => !isPlain(p) || (typeof p.source === 'string' ? p.source.trim().toLowerCase() : '') !== 'chat') };
            }
            if (eaCopy) safeExtraApps = eaCopy;
        }
        let safeAppData = ctx.appData;
        if (snoopLockedSet.size && isPlain(ctx.appData)) {
            safeAppData = {
                ...ctx.appData,
                ...(safeInter !== ctx.interactions ? { interactions: safeInter } : {}),
                ...(galleryLocked ? { photoAlbums: null } : {}),
                ...(notesLocked ? { notes: null } : {}),
                ...(calLocked ? { calendarItems: [] } : {}),
                ...(weatherLocked ? { weather: null } : {}),
                ...(phoneLocked ? { hotlines: [], activeCall: null } : {}),
                ...(safeContactsModel !== ctx.contactsModel ? { contacts: safeContactsModel } : {}),
                ...(mailLocked ? { mail: null } : {}),
                ...(workLocked ? { work: null } : {}),
                ...(socialLocked ? { socialStories: [] } : {}),
                ...(cluesLocked ? { clues: [] } : {}),
                ...(safeExtraApps !== ctx.extraApps ? { extraApps: safeExtraApps } : {}),
            };
        }
        const safeCtx = (snoopLockedSet.size || ctx.startScreen !== safeStart)
            ? {
                ...ctx,
                startScreen: safeStart,
                ...(galleryLocked ? { photoRoll: [], photoAlbums: null } : {}),
                ...(notesLocked ? { notesModel: null } : {}),
                ...(calLocked ? { calendarItems: [], calendarModel: null } : {}),
                ...(weatherLocked ? { weatherModel: null } : {}),
                ...(phoneLocked ? { phoneModel: null, hotlines: [] } : {}),
                ...(chatsLocked ? { history: [], prior: [] } : {}),
                ...(safeContactsModel !== ctx.contactsModel ? { contactsModel: safeContactsModel } : {}),
                ...(mailLocked ? { mailModel: null } : {}),
                ...(workLocked ? { workModel: null } : {}),
                ...(socialLocked ? { socialStories: [] } : {}),
                ...(browserLocked ? { browserModel: null } : {}),
                ...(cluesLocked ? { clues: [] } : {}),
                ...(safeInter !== ctx.interactions ? { interactions: safeInter } : {}),
                ...(safeExtraApps !== ctx.extraApps ? { extraApps: safeExtraApps } : {}),
                ...(safeAppData !== ctx.appData ? { appData: safeAppData } : {}),
            }
            : ctx;
        const homeStory = isPlain(ctx.weatherModel) ? { ...story, weather: ctx.weatherModel } : story;
        const safeHomeStory = snoopLockedSet.size ? {
            ...homeStory,
            ...(weatherLocked ? { weather: null } : {}),
            ...(calLocked ? { appSchedule: [] } : {}),
            ...(musicLocked ? { nowPlaying: null } : {}),
        } : homeStory;
        const safeHomeDevice = (snoopLockedSet.size && musicLocked) ? { ...device, nowPlaying: null } : device;
        const lockedScreenOf = (scrId, appId, label, acc, isAct = false) => `<div class="qt-screen qx${isAct ? ' is-active' : ''}" data-screen="${esc(scrId)}" data-snoop-locked="1" style="${acc}"><div class="qt-appbar glass"><span data-go="back">‹</span><b>${esc(label)}</b></div><div class="qt-pane" style="padding:0">${renderSnoopLockedGate({ appId, label, snoop, interactive: !!ctx.interactive, hasSpoiler: HAS_SPOILER })}</div></div>`;
        const chats = buildChatList(th, safeCtx);
        const contacts = (passLocked || contactsLocked) ? [] : buildContacts(th, chatsLocked ? [] : chats, safeCtx, { chatsLocked, galleryLocked, phoneLocked });
        const appTermFn = (aid, k, fb) => appTerm(thTheme, aid, k, fb);
        const wantChats = !strictDefer || activeScreen === 'chats' || activeScreen === 'chats-new' || activeScreen.startsWith('convo-');
        const chatsRendered = (passLocked || !wantChats)
            ? { listScreen: '', convoScreens: '' }
            : (chatsLocked
                ? { listScreen: lockedScreenOf('chats', chatsLockKey, appLabel('chats', 'Messages'), chatsAccent, !isLocked && activeScreen === 'chats'), convoScreens: '' }
                : renderChatsListAndConvos({
                    ctx: safeCtx, owner, chats, contacts: contactsLocked ? [] : contacts, groups: GROUPS, isLocked, chatsAccent, blockedSet,
                    appLabel, ava, charById, vibeLabel: VIBE_LABEL, groupVibes: GROUP_VIBES,
                    inlineHelpers: inlineHelpersFor(owner.id, []), appTermFn,
                }));
        const wantContacts = !strictDefer || activeScreen === 'contacts' || activeScreen === 'contact-new' || activeScreen.startsWith('contact-');
        const contactsRendered = (passLocked || !wantContacts)
            ? { listScreen: '', detailScreens: '' }
            : (contactsLocked
                ? { listScreen: lockedScreenOf('contacts', contactsLockKey, appLabel('contacts', 'Contacts'), contactsAccent, !isLocked && activeScreen === 'contacts'), detailScreens: '' }
                : renderContactsScreens({
                    ctx: safeCtx, story: safeHomeStory, owner, chats: chatsLocked ? [] : chats, contacts, groups: chatsLocked ? [] : GROUPS, contactsAccent, blockedSet, allApps,
                    appLabel, ava, avatarUrl, photoUrl, isNeverFor, isSnoopLocked, snoop,
                }));
        const socials = msgs.filter(m => isPlain(m) && m.kind === 'social' && m.social && m.social.type === 'IMAGE').map(m => m.social.trigger);
        const hasOwnB = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
        const totalOf = id => {
            if (id === 'chats') return 0;
            if (id === 'phone') return msgs.filter(m => isPlain(m) && m.kind === 'event' && m.ev === 'CALL' && /missed|voicemail/.test(m.state)).length;
            if (hasOwnB(ctx.badges, id) && ctx.badges[id] && typeof ctx.badges[id] === 'object' && Number.isFinite(ctx.badges[id].total)) return Math.max(0, ctx.badges[id].total);
            if (id === 'gallery') return Array.isArray(ctx.photoRoll) ? ctx.photoRoll.filter(p => isPlain(p) && p.tag !== 'Saved').length : socials.length;
            const efArr = (hasOwnB(ctx.extraFeeds, id) && Array.isArray(ctx.extraFeeds[id])) ? ctx.extraFeeds[id] : [];
            const tfArr = (!ctx.seen && hasOwnB(th.feeds, id) && Array.isArray(th.feeds[id])) ? th.feeds[id] : [];
            return efArr.length + tfArr.length;
        };
        // Monotonic badges from ctx.badges when provided (with personal/shared split); legacy ctx.seen fallback for inline phones.
        const badgeInfo = id => {
            if (id !== 'phone' && hasOwnB(ctx.badges, id)) {
                const v = ctx.badges[id];
                if (v && typeof v === 'object') {
                    const p = Math.max(0, Number(v.personal) || 0);
                    const sh = Math.max(0, Number(v.shared) || 0);
                    const u = Number.isFinite(v.unread) ? Math.max(0, v.unread) : p + sh;
                    return { unread: u, personal: p, shared: sh };
                }
                const u = Math.max(0, Number(v) || 0);
                return { unread: u, personal: u, shared: 0 };
            }
            if (id === 'chats') { const u = chats.reduce((s, c) => s + (c.unread || 0), 0); return { unread: u, personal: u, shared: 0 }; }
            const seenN = hasOwnB(ctx.seen, id) ? (Number(ctx.seen[id]) || 0) : 0;
            const u = Math.max(0, totalOf(id) - seenN);
            return { unread: u, personal: u, shared: 0 };
        };
        const rawLayout = ctx.homeLayout !== undefined ? ctx.homeLayout : (story.homeLayouts && typeof story.homeLayouts === 'object' && Object.prototype.hasOwnProperty.call(story.homeLayouts, owner.id) ? story.homeLayouts[owner.id] : null);
        const homeLayout = resolveHomeLayout(allApps, rawLayout, story.homeLayout);
        const effNotesModel = isPlain(ctx.notesModel) ? ctx.notesModel : (isPlain(ctx.interactions) && isPlain(ctx.interactions.notes) ? ctx.interactions.notes : null);
        const effBlockedNoteIds = (Array.isArray(ctx.blockedNoteIds) || ctx.blockedNoteIds instanceof Set) ? ctx.blockedNoteIds : null;
        const isAppBlocked = x => isSnoopLocked(x) || isDisabledOptIn(x);
        const hasScopeFilter = snoopLockedSet.size > 0 || disabledOptIn.size > 0;
        const hasNever = Object.keys(CUR_NEVER).length > 0;
        const isCameraFeed = k => k === 'camera' || allAppsSkinned.some(a => !a.custom && a.id === k && a.type === 'camera');
        const filterFeedsForSnoop = feedsObj => {
            if (!hasScopeFilter || !isPlain(feedsObj)) return feedsObj;
            const out = Object.create(null);
            for (const k of Object.keys(feedsObj)) {
                if (isAppBlocked(k) || allAppsSkinned.some(a => a.id === k && isAppBlocked(a))) continue;
                if (galleryLocked && isCameraFeed(k)) continue;
                out[k] = feedsObj[k];
            }
            return out;
        };
        const hasCbText = Array.isArray(th.messages) && th.messages.some(m => isPlain(m) && m.kind === 'text' && typeof m.text === 'string' && /\[callback/i.test(m.text));
        const scrubMsgForRender = m => {
            if ((!hasNever && !hasCbText) || !isPlain(m)) return m;
            if (m.kind === 'text') {
                let nt = (hasNever && typeof m.text === 'string') ? scrubNeverText(m.text, CUR_MEMBERS) : m.text;
                let ns = (hasNever && typeof m.src === 'string') ? scrubNeverText(m.src, CUR_MEMBERS) : m.src;
                if (typeof nt === 'string' && /\[callback/i.test(nt)) {
                    const p = parseInlineMessage(nt.trim());
                    if (p.kind === 'callback' && !safeCallbackRaw(p.callback, null, m.cfg && m.cfg.id)) {
                        nt = '↩ Throwback unavailable';
                        ns = '';
                    }
                }
                return (nt !== m.text || ns !== m.src) ? { ...m, text: nt, src: ns } : m;
            }
            if (!hasNever) return m;
            if (m.kind === 'unsent' && typeof m.ghost === 'string') {
                const ng = scrubNeverText(m.ghost, CUR_MEMBERS);
                return ng !== m.ghost ? { ...m, ghost: ng } : m;
            }
            if (m.kind === 'social' && m.social && m.social.trigger && isNeverForAny(m.social.trigger, CUR_MEMBERS)) {
                return { ...m, social: { type: 'EVENT', trigger: '' }, text: '', src: '' };
            }
            if (m.kind === 'callback' && m.callback) {
                if (m.callback.id && isNeverForAny(m.callback.id, CUR_MEMBERS)) {
                    return { ...m, callback: { blocked: true }, text: '', src: '' };
                }
                const nc = scrubCallbackObj(m.callback, CUR_MEMBERS);
                const nt = typeof m.text === 'string' ? scrubNeverText(m.text, CUR_MEMBERS) : m.text;
                const ns = typeof m.src === 'string' ? scrubNeverText(m.src, CUR_MEMBERS) : m.src;
                return (nc !== m.callback || nt !== m.text || ns !== m.src) ? { ...m, callback: nc, text: nt, src: ns } : m;
            }
            if (m.kind === 'event' && m.ev === 'ALERT' && isPlain(m.alert) && typeof m.alert.text === 'string') {
                const na = scrubNeverText(m.alert.text, CUR_MEMBERS);
                return na !== m.alert.text ? { ...m, alert: { ...m.alert, text: na } } : m;
            }
            return m;
        };
        const safeExtraFeeds = filterFeedsForSnoop(ctx.extraFeeds);
        const safeTh = (hasScopeFilter || hasNever || hasCbText) ? {
            ...th,
            chat: (chatsLocked && isPlain(th.chat)) ? { ...th.chat, members: [owner.id].filter(Boolean), title: '', contact: null } : th.chat,
            draft: chatsLocked ? null : ((hasNever && typeof th.draft === 'string') ? scrubNeverText(th.draft, CUR_MEMBERS) : th.draft),
            feeds: filterFeedsForSnoop(th.feeds),
            messages: chatsLocked ? [] : (Array.isArray(th.messages) ? th.messages.filter(m => !(hasScopeFilter && isPlain(m) && m.kind === 'event' && ((m.ev === 'ALERT' && m.alert && isAppBlocked(m.alert.app)) || (phoneLocked && m.ev === 'CALL')))).map(scrubMsgForRender) : []),
            alerts: Array.isArray(th.alerts) ? th.alerts.filter(a => !hasScopeFilter || !a || !isAppBlocked(a.app)).map(a => (hasNever && isPlain(a) && typeof a.text === 'string') ? { ...a, text: scrubNeverText(a.text, CUR_MEMBERS) } : a) : [],
        } : th;
        const safePhotoRoll = galleryLocked ? [] : ctx.photoRoll;
        const safeNotesModel = notesLocked ? null : effNotesModel;
        const safeChats = chatsLocked ? [] : chats;
        const safeHistory = chatsLocked ? [] : (hasNever && Array.isArray(ctx.history) ? ctx.history.map(s => {
            if (!isPlain(s) || !Array.isArray(s.lines)) return s;
            const aud = uniq([owner.id, ...(Array.isArray(s.members) ? s.members : [])].filter(Boolean));
            return { ...s, lines: s.lines.map(l => (isPlain(l) && typeof l.text === 'string' && l.text.includes('[')) ? { ...l, text: scrubNeverText(l.text, aud) } : l) };
        }) : ctx.history);
        const safeSearchApps = snoopLockedSet.size ? allApps.filter(a => !isSnoopLocked(a)) : allApps;
        const homeRendered = (passLocked || (strictDefer && activeScreen !== 'apps')) ? { paneHtml: '', dockHtml: '' } : renderHomeScreen({
            allApps, layout: homeLayout, badgeInfo, totalOf, iconUrlOf: a => iconUrlOf(a),
            interactive: !!ctx.interactive, time: headerTime, dateText: dateLabel(day), loc,
            story: safeHomeStory, owner, extraFeeds: safeExtraFeeds, th: safeTh, photoRoll: safePhotoRoll, device: safeHomeDevice,
            canSee: CAN_SEE, isNeverFor, photoUrl, hasSpoiler: HAS_SPOILER,
            notesModel: safeNotesModel, blockedNoteIds: effBlockedNoteIds,
        });
        const isActiveForApp = id => activeScreen === id || activeScreen.startsWith(id + '-');
        const hasInlineAppData = a => {
            if (a.custom) return true;
            if (hasOwnB(ctx.extraFeeds, a.id) && Array.isArray(ctx.extraFeeds[a.id]) && ctx.extraFeeds[a.id].length) return true;
            if (hasOwnB(th.feeds, a.id) && Array.isArray(th.feeds[a.id]) && th.feeds[a.id].length) return true;
            if (Array.isArray(a.pool) && a.pool.length) return true;
            if (EXTRA_APP_TYPES.has(a.type)) return !!(isPlain(ctx.extraApps) && hasOwnB(ctx.extraApps, a.type) && ctx.extraApps[a.type] != null);
            if (a.type === 'settings') return !!(ctx.settingsModel || (!snooping && Array.isArray(ctx.snoopLog) && ctx.snoopLog.length));
            if (a.type === 'notes') return !!effNotesModel;
            if (a.type === 'gallery') return !!(Array.isArray(ctx.photoRoll) || isPlain(ctx.photoAlbums) || socials.length);
            if (a.type === 'calendar' || a.type === 'weather') return true;
            if (a.type === 'login') return isPlain(ctx.workModel);
            if (a.type === 'phone') return isPlain(ctx.phoneModel) || msgs.some(m => isPlain(m) && m.kind === 'event' && m.ev === 'CALL');
            if (a.type === 'mail') return isPlain(ctx.mailModel);
            if (a.type === 'browser') return isPlain(ctx.browserModel);
            if (a.type === 'social') return Array.isArray(ctx.socialStories) && ctx.socialStories.length > 0;
            return false;
        };
        const appShared = { contacts: contactsLocked ? [] : contacts, groups: chatsLocked ? [] : GROUPS, allApps, device: safeHomeDevice, story: safeHomeStory, isLocked, blockedSet, snoop, snooping, isSnoopLocked, snoopLockKey, activeScreen };
        const appScreens = passLocked ? '' : allApps.filter(a => a.custom || !['chats', 'contacts'].includes(a.type)).map(a => {
            const isAct = isActiveForApp(a.id);
            if (strictDefer && !isAct) {
                return `<div class="qt-screen" data-screen="${esc(a.id)}" data-deferred="1"><div class="qt-hint">Open the pop-out phone to view ${esc(a.label)}.</div></div>`;
            }
            if (softDefer && !isAct && !isSnoopLocked(a) && !hasInlineAppData(a) && (a.type === 'camera' || a.type === 'settings' || EXTRA_APP_TYPES.has(a.type) || DEFER_EMPTY_TYPES.has(a.type))) {
                return `<div class="qt-screen" data-screen="${esc(a.id)}" data-deferred="1"><div class="qt-hint">Open the pop-out phone to view ${esc(a.label)}.</div></div>`;
            }
            CUR_APP = [a.id, a.type].filter(Boolean).join(' ').toLowerCase(); CUR_APP_ID = a.id;
            let html = '';
            try { html = renderApp(a, safeTh, rnd, (galleryLocked || chatsLocked) ? [] : socials, safeExtraFeeds, safeCtx, appShared); } finally { CUR_APP = ''; CUR_APP_ID = ''; CUR_ACCENT = ''; CUR_VARIANT = ''; }
            if (softDefer && !isAct && html) return `<template data-lazy-screen="${esc(a.id)}">${html}</template>`;
            return html;
        }).join('');
        const eagerSearch = !passLocked && (!softDefer || activeScreen === 'phxsearch' || (!strictDefer && activeScreen === 'apps'));
        const lazySearch = !passLocked && !eagerSearch && !strictDefer;
        const wantSearch = eagerSearch || lazySearch;
        const rawSearchIdx = !wantSearch ? [] : ((allApps.length && !safeSearchApps.length) ? [] : buildSearchIndex({
            ownerId: owner.id, th: safeTh, chats: safeChats, history: safeHistory, hiddenChats: ctx.hiddenChats,
            extraFeeds: safeExtraFeeds, photoRoll: safePhotoRoll, allApps: safeSearchApps, appLabelFn: appLabel,
            canSee: CAN_SEE, isNeverFor, hasSpoiler: HAS_SPOILER, interactive: !!ctx.interactive,
            notesModel: safeNotesModel, blockedNoteIds: effBlockedNoteIds,
            lockedApps: [...snoopLockedSet], snoop,
        }));
        const safeSearchIdx = hasScopeFilter
            ? rawSearchIdx.filter(e => e && !isAppBlocked(e.appId) && !isAppBlocked(e.go))
            : rawSearchIdx;
        const searchHtml = passLocked
            ? ''
            : (eagerSearch
                ? renderSearchScreen({ index: safeSearchIdx })
                : (lazySearch
                    ? `<template data-lazy-screen="phxsearch">${renderSearchScreen({ index: safeSearchIdx })}</template>`
                    : '<div class="qt-screen" data-screen="phxsearch" data-deferred="1"><div class="qt-hint">Open the pop-out phone to search.</div></div>'));
        const safeSharedUpdates = (hasScopeFilter && Array.isArray(ctx.sharedUpdates))
            ? ctx.sharedUpdates.filter(u => !u || (!isAppBlocked(u.appId) && !isAppBlocked(u.app) && !isAppBlocked(u.go)))
            : ctx.sharedUpdates;
        const notifs0 = buildNotifications({
            ownerKey, ownerId: owner.id, th: safeTh, chat: chatsLocked ? safeTh.chat : chat, chats: safeChats, extraFeeds: safeExtraFeeds, sharedUpdates: safeSharedUpdates,
            badges: ctx.badges, allApps: safeSearchApps, theme: thTheme, dismissed: device.dismissed,
            appLabelFn: appLabel, hasSpoiler: HAS_SPOILER, canSee: CAN_SEE, isNeverFor, interactive: !!ctx.interactive,
        });
        const keepNotif = n => !!n && !isAppBlocked(n.appId) && !isAppBlocked(n.go) && !isAppBlocked(n.goScreen);
        const notifs = hasScopeFilter ? {
            all: (Array.isArray(notifs0.all) ? notifs0.all : []).filter(keepNotif),
            personal: (Array.isArray(notifs0.personal) ? notifs0.personal : []).filter(keepNotif),
            shared: (Array.isArray(notifs0.shared) ? notifs0.shared : []).filter(keepNotif),
        } : notifs0;
        const noSig = active.has('NOSIGNAL') || device.airplane || device.signal === 0;
        const effDevice = Object.assign({}, device, { battery: bat, signal: noSig ? 0 : device.signal });
        const rawHint = snoop
            ? (typeof snoop.passcodeHint === 'string' ? snoop.passcodeHint.trim() : '')
            : (typeof effDevice.passcodeHint === 'string' ? effDevice.passcodeHint.trim() : '');
        const lockDevice = Object.assign({}, effDevice, { passcodeHint: (rawHint && !HAS_SPOILER(rawHint)) ? rawHint : '' });
        const scStr = v => (typeof v === 'string' ? v : (typeof v === 'number' && Number.isFinite(v) ? String(v) : ''));
        const ownerIdClean = (owner && typeof owner.id === 'string') ? owner.id.trim() : '';
        const matchesOwner = t => typeof t === 'string' && (t.trim() === ownerIdClean || slug(t) === ownerIdClean);
        const rawAlerts = ctx.alerts !== undefined ? ctx.alerts : story.alerts;
        const safeAlerts = (Array.isArray(rawAlerts) ? rawAlerts : []).filter(a => {
            if (!isPlain(a) || a.hideFromMe === true || a.hidden === true || a.active === false || a.dismissed === true) return false;
            if (hasOwn(a, 'targets') && a.targets != null) {
                if (!Array.isArray(a.targets)) return false;
                if (a.targets.length > 0 && (!ownerIdClean || !a.targets.some(matchesOwner))) return false;
            }
            if (ownerIdClean && Array.isArray(a.dismissedBy) && a.dismissedBy.some(matchesOwner)) return false;
            const txt = `${scStr(a.issuer)} ${scStr(a.title)} ${scStr(a.body)} ${scStr(a.area)}`;
            return !HAS_SPOILER(txt);
        });
        const safeLockAlerts = safeAlerts.filter(a => a.showOnLock !== false && !(passLocked && (a.isTargeted === true || (Array.isArray(a.targets) && a.targets.length > 0))));
        const snoopHasPass = !!(snoop && (snoop.hasPasscode === true || !!device.passcode));
        const lockHtml = snoop
            ? ((isLocked || ctx.interactive) ? renderSnoopDeviceGate({
                snoop, owner, interactive: !!ctx.interactive, hasSpoiler: HAS_SPOILER,
                active: isLocked, hasPasscode: snoopHasPass,
                time: headerTime, dateText: dateLabel(day), carrier: effDevice.airplane ? 'Airplane' : carrier,
                alertsHtml: renderLockScreenAlerts(safeLockAlerts, { passLocked: passLocked || snoopHasPass }),
                theme: thTheme,
            }) : '')
            : ((isLocked || ctx.interactive) ? renderLockScreen({
                active: isLocked, time: headerTime, clock: story.clock || {}, day, startWeekday: W.startWeekday,
                carrier, notes: notifs.all, alerts: safeLockAlerts, device: lockDevice, theme: thTheme, hasSpoiler: HAS_SPOILER,
            }) : '');
        const ncHtml = ctx.interactive ? renderNotificationCenter({
            personal: (passLocked || (isLocked && device.dnd)) ? [] : notifs.personal,
            shared: (passLocked || (isLocked && device.dnd)) ? [] : notifs.shared,
            device: effDevice, look: story.look || {}, launcher: homeLayout.launcher, theme: thTheme,
            carrier, signalLabel: thTheme.signalLabel || '', locked: isLocked,
        }) : '';
        const banners = (device.dnd || passLocked) ? '' : (Array.isArray(safeTh.alerts) ? safeTh.alerts : []).filter(a => {
            if (!a || a.hideFromMe || isAppBlocked(a.app)) return false;
            const lbl = appLabel(a.app, a.app);
            return !HAS_SPOILER(`${a.app || ''} ${lbl || ''} ${a.text || ''}`);
        }).map(a => `<div class="qt-banner glass"><small>🔔 ${esc(appLabel(a.app, a.app))}</small><div>${esc(a.text)}</div></div>`).join('');
        const statusHtml = renderStatusBar({
            time: headerTime, carrier, signalLabel: thTheme.signalLabel || '',
            signal: effDevice.signal, noSig, airplane: device.airplane, dnd: device.dnd,
            battery: bat, charging: device.charging, interactive: !!ctx.interactive,
            noServiceLabel: appTerm(thTheme, 'lock', 'noService', 'No Service'),
        });
        const ringCall = (ctx.noAutoRing || passLocked || device.dnd || phoneLocked || chatsLocked) ? null : [...msgs].reverse().find(m => isPlain(m) && m.kind === 'event' && m.ev === 'CALL' && m.state === 'ring');
        const activeCall = (ctx.interactive && !passLocked && !phoneLocked && ctx.appData && isPlain(ctx.appData.activeCall)) ? ctx.appData.activeCall : null;
        const soundsOn = !!(story.look && story.look.sounds === true);
        const bank = emojiBankFor(thTheme);
        const timestampText = [(story.clock || {}).dateText || (story.clock || {}).date ? dateLabel(day, true) : dotw, headerTime, loc].filter(Boolean).join(' · ');
        const chatScreenHtml = (passLocked || (strictDefer && activeScreen !== 'chat'))
            ? ''
            : (chatsLocked
                ? lockedScreenOf('chat', chatsLockKey, appLabel('chats', 'Messages'), chatsAccent, !isLocked && activeScreen === 'chat')
                : renderChatScreen({
                    th: safeTh, ctx: safeCtx, owner, chat, isLocked, chatsAccent, leftAva, hSub, strip,
                    timestampText, threadHtml, loc, contacts: contactsLocked ? [] : contacts, blockedSet, theme: thTheme,
                    ava, avatarUrl, isNeverFor, appTermFn,
                }));
        const shareSheetHtml = passLocked ? '' : renderShareSheet({ ctx: safeCtx, owner, theme: thTheme, allApps, contacts: contactsLocked ? [] : contacts, groups: chatsLocked ? [] : GROUPS, blockedSet, hasSpoiler: HAS_SPOILER, isSnoopLocked, story: safeHomeStory });
        const callScreenHtml = renderCallScreen({ ringCall, activeCall, owner, dmTitle, avatarUrl, passLocked, interactive: !!ctx.interactive });
        const snoopBannerHtml = snoop ? renderSnoopBanner({ snoop, owner, viewerName, interactive: !!ctx.interactive, isLocked }) : '';
        const discSheetHtml = (snoop && !passLocked && ctx.interactive) ? renderDiscoverySheet({ snoop, owner, viewerName, contacts: contactsLocked ? [] : contacts }) : '';
        const alertsOverlayHtml = renderAlertsOverlay(safeAlerts, { interactive: !!ctx.interactive, isLocked, passLocked, hasSpoiler: HAS_SPOILER });
        const hasVisibleClues = !cluesLocked && Array.isArray(ctx.clues) && ctx.clues.some(c => isVisibleClue(c, HAS_SPOILER));
        const wantClues = !passLocked && (!strictDefer || activeScreen === 'phxclues') && (ctx.interactive || hasVisibleClues || activeScreen === 'phxclues');
        const cluesAccent = accentStyle('#f59e0b', '#f59e0b', 'clues', resTheme);
        const cluesScreenHtml = !wantClues ? '' : (cluesLocked
            ? lockedScreenOf('phxclues', cluesLockKey, 'Case Folder', cluesAccent, !isLocked && activeScreen === 'phxclues')
            : renderCluesScreen({ ctx: safeCtx, owner, story: safeHomeStory, snoop, snooping, isLocked, photoUrl, isNeverFor, hasSpoiler: HAS_SPOILER, accent: cluesAccent, viewerName, active: !isLocked && activeScreen === 'phxclues' }));
        const validBurners = (!passLocked && !snooping && Array.isArray(ctx.burners))
            ? ctx.burners.filter(b => isPlain(b) && b.active !== false && !b.hideFromMe && !b.hidden
                && typeof b.id === 'string' && b.id.trim() && !isBadKey(b.id.trim())
                && (b.channels == null || (Array.isArray(b.channels) && b.channels.length > 0))
                && (b.ownerId == null || b.ownerId === '' || (typeof b.ownerId === 'string' && b.ownerId.trim() === ownerIdClean)))
            : [];
        const hasExplicitActiveBurner = typeof ctx.activeBurnerId === 'string';
        const explicitBurnerId = hasExplicitActiveBurner ? ctx.activeBurnerId.trim() : '';
        const selBurner = hasExplicitActiveBurner
            ? (explicitBurnerId ? validBurners.find(b => b.id.trim() === explicitBurnerId) : null)
            : validBurners.find(b => b.selected === true);
        const activeBurnerId = selBurner ? selBurner.id.trim() : '';
        const snoopAttrs = snoop
            ? ` data-snoop-active="1" data-snoop-trace="${snoop.leaveTrace === true ? 1 : 0}" data-snoop-viewer="${esc(viewerName)}" data-snoop-locked-apps="${safeJsonAttr([...snoopLockedSet])}"`
            : (snoopLockedSet.size ? ` data-snoop-locked-apps="${safeJsonAttr([...snoopLockedSet])}"` : '');
        const burnerAttrs = validBurners.length
            ? ` data-has-burners="1" data-active-burner="${esc(activeBurnerId)}"`
            : '';
        const disabledForRuntime = [...disabledOptIn].filter(id => !enabledAppIds.has(id));
        const disabledAttrs = disabledForRuntime.length
            ? ` data-disabled-apps="${safeJsonAttr(disabledForRuntime)}"`
            : '';
        const appsScreenHtml = (strictDefer && activeScreen !== 'apps')
            ? '<div class="qt-screen" data-screen="apps" data-deferred="1"><div class="qt-hint">Open the pop-out phone to view the home screen.</div></div>'
            : `<div class="qt-screen${!isLocked && safeStart === 'apps' ? ' is-active' : ''}" data-screen="apps"><div class="qt-pane">${homeRendered.paneHtml}</div>${homeRendered.dockHtml}</div>`;
        const unlockedScreens = passLocked
            ? '<div class="qt-screen" data-screen="chat"></div><div class="qt-screen" data-screen="apps"></div>'
            : `${chatScreenHtml}
      ${chatsRendered.listScreen}
      ${contactsRendered.listScreen}
      ${appsScreenHtml}
      ${searchHtml}${cluesScreenHtml}${chatsRendered.convoScreens}${contactsRendered.detailScreens}${appScreens}`;

        return `<div class="qt-phone-frame${ctx.interactive ? ' is-interactive' : ''}${ctx.actAs ? ' is-actas' : ''}" data-nofx="${ctx.noFx ? 1 : 0}" data-owner="${esc(ownerKey)}" data-owner-id="${esc(owner.id || '')}"${(passLocked || chatsLocked) ? '' : ` data-ckey="${esc(th.ckey)}"`} data-snooping="${snooping ? 1 : 0}"${snoopAttrs}${burnerAttrs}${disabledAttrs} data-start="${esc(safeStart)}" data-mode="${esc(th.mode)}" data-fx="${esc(fxTokens)}" data-live="${live ? 1 : 0}" data-pack="${esc(thTheme.pack || '')}" data-surface="${esc(thTheme.surfaceMode)}" data-bezel="${esc(thTheme.bezel)}" data-icon-shape="${esc(thTheme.iconShape)}" data-bubble="${esc(thTheme.bubbleStyle)}" data-launcher="${esc(homeLayout.launcher)}" data-themed="${resTheme.surfaceOverridden ? 1 : 0}" data-dnd="${device.dnd ? 1 : 0}" data-airplane="${device.airplane ? 1 : 0}" data-sounds="${soundsOn ? 1 : 0}" data-tld="${esc(thTheme.tld || '.com')}" data-emoji-bank="${esc(bank.id)}" data-reactions="${safeJsonAttr(bank.reactions || [])}" style="${esc(style)}">
  <div class="qt-phone-shell qt-phone-shell--${isNight ? 'night' : 'day'}">
    <div class="qt-notch"></div>
    ${statusHtml}${snoopBannerHtml}
    <div class="qt-banners">${banners}</div>${ncHtml}${alertsOverlayHtml}
    <div class="qt-screens">
      ${lockHtml}
      ${unlockedScreens}
    </div>
    <div class="qt-nav"><span data-go="back">‹</span><span data-go="apps">⬤</span><span data-go="chats">💬</span></div>
    ${shareSheetHtml}${discSheetHtml}
    ${callScreenHtml}
    <div class="qt-fx"></div>${overlayHtml}
    <div class="qt-dead"><div>🔋</div><small>Battery empty</small></div>
  </div></div>`;
        } finally { CUR_VIEWER = prevViewer; CUR_SNOOP_VIEWER = prevSnoopViewer; CUR_NEVER = prevNever; CUR_THEME = prevTheme; CUR_RES_THEME = prevResTheme; CUR_APP_LABEL = prevAppLabel; CUR_CKEY = prevCkey; CUR_MEMBERS = prevMembers; CUR_REACTS = prevReacts; CUR_INTERACTIVE = prevInter; CUR_CB_BADGE = prevCbBadge; CUR_TH_EMOJI_BANK = prevThBank; CUR_TH_SEED = prevThSeed; }
    }

    /* ---------------- H – INTERNAL "mind dossier" cards ---------------- */
    const INTERNAL_MOODS = { NEUTRAL: '160,170,190', HAPPY: '255,209,102', SAD: '120,170,255', WORRY: '255,180,90', TENSE: '139,233,255', RAGE: '255,90,90', HUMOR: '170,255,140', ATTRACTION: '255,140,220', FEAR: '190,120,255', NUMB: '170,180,195' };
    const INTERNAL_ALIASES = { CALM: 'NEUTRAL', OK: 'NEUTRAL', FINE: 'NEUTRAL', ANXIOUS: 'WORRY', PANIC: 'FEAR', DREAD: 'FEAR', ANGRY: 'RAGE', FUNNY: 'HUMOR', FLIRT: 'ATTRACTION', LUST: 'ATTRACTION', DISSOCIATE: 'NUMB', DISSOCIATED: 'NUMB' };
    function normalizeInternalMood(m) { const u = String(m || '').trim().toUpperCase(); return INTERNAL_MOODS[u] ? u : (INTERNAL_ALIASES[u] || 'NEUTRAL'); }
    function expandInternal(raw) {
        const m = sanitizeRawText(raw).match(/^\s*\[\[\s*INTERNAL\s*:(.+?)\s*\]\]\s*([\s\S]*)$/i); if (!m) return null;
        const parts = m[1].split(':').map(s => s.trim()).filter(Boolean);
        const cfg = getChar(parts[0] || ''), mood = normalizeInternalMood(parts[1]); const overlays = [], flags = {};
        parts.slice(2).forEach(t => { const eq = t.indexOf('='); if (eq > 0) flags[t.slice(0, eq).trim().toUpperCase()] = t.slice(eq + 1).trim(); else overlays.push(t.toUpperCase()); });
        const fields = []; let cur = null;
        m[2].split(/\r?\n/).forEach(line => {
            if (/^```/.test(line.trim())) return;
            const isCbLine = !!parseCallbackToken(line, { allowQuotePrefix: false }) || /^\s*\[callback[:\-]/i.test(line);
            const t = isCbLine ? null : line.match(/^\s*\[([^\]]+)\]\s*(.*)$/);
            if (t) { cur = { tag: t[1].trim().toUpperCase(), lines: t[2] ? [t[2]] : [] }; fields.push(cur); }
            else { if (!cur) { cur = { tag: 'NOTE', lines: [] }; fields.push(cur); } cur.lines.push(line); }
        });
        const prevViewer = CUR_VIEWER, prevNever = CUR_NEVER;
        CUR_VIEWER = cfg.id || null;
        CUR_NEVER = buildNeverMap(story.photoNever);
        const intAud = cfg.id ? [cfg.id] : [];
        const intCbBadge = story.callbackBadge !== false && !(isPlain(story.photoCallbacks) && story.photoCallbacks.badge === false);
        const lineHtml = l => {
            const meme = detectMeme(l); if (meme) return `<div class="ms-embed">${innerMeme(meme)}</div>`;
            const mech = detectMech(l); if (mech) return `<div class="ms-embed">${innerMech(mech)}</div>`;
            const soc = detectSocial(l); if (soc && soc.type === 'IMAGE') return isNeverFor(soc.trigger, cfg.id) ? '' : `<div class="ms-embed">${innerSocial(soc.trigger, cfg.id)}</div>`;
            const cb = parseCallbackToken(l, { allowQuotePrefix: false }); if (cb) return (cb.id && isNeverFor(cb.id, cfg.id)) ? '' : `<div class="ms-embed">${renderCallbackCard(scrubCallbackObj(cb, intAud), { callbackUrls, photoUrls, photoUrl, isNeverFor, viewer: cfg.id, ownerId: cfg.id, interactive: false, callbackBadge: intCbBadge, hasSpoiler: HAS_SPOILER })}</div>`;
            const safeL = scrubNeverText(l, intAud);
            return safeL.trim() ? `<div class="ms-line">${esc(applyEmoji(safeL))}</div>` : '';
        };
        let secs = '', cfgAva = '';
        try {
            secs = fields.map(f => `<section class="ms-sec"><div class="ms-sec-h">${esc(f.tag)}</div>${f.lines.map(lineHtml).join('')}</section>`).join('');
            cfgAva = avatarUrl(cfg, cfg.id);
        } finally { CUR_VIEWER = prevViewer; CUR_NEVER = prevNever; }
        const ac = INTERNAL_MOODS[mood];
        return `<style>.ms-frame{color:var(--phx-ink,var(--qx-fg,#eee));font-family:var(--phx-font-body,system-ui,sans-serif);width:min(520px,100%);margin:6px auto 10px;border-radius:calc(var(--phx-radius,14px) + 6px);border:1px solid rgba(${ac},.55);overflow:hidden;background:linear-gradient(180deg,color-mix(in srgb,var(--phx-surface,#121216) 86%,transparent),color-mix(in srgb,var(--phx-bg,#121216) 96%,transparent));box-shadow:0 18px 60px rgba(0,0,0,.45),0 0 0 1px rgba(${ac},.18) inset}
.ms-header{display:flex;gap:12px;padding:14px 14px 10px;border-bottom:1px solid var(--phx-border,rgba(255,255,255,.1))}.ms-avatar{width:42px;height:42px;border-radius:var(--phx-radius,14px);overflow:hidden;background:var(--phx-surface2,rgba(255,255,255,.08));border:1px solid var(--phx-border,rgba(255,255,255,.12));position:relative;flex:0 0 auto}.ms-avatar img{width:100%;height:100%;object-fit:cover;display:block;position:relative}.ms-avatar b{position:absolute;inset:0;display:grid;place-items:center;color:var(--phx-muted,rgba(255,255,255,.8))}
.ms-title{font-weight:800;font-family:var(--phx-font-heading,inherit)}.ms-sub{margin-top:4px;font-size:12px;color:var(--phx-muted,inherit);opacity:.85}.ms-badges{margin-top:8px;display:flex;gap:6px;flex-wrap:wrap}.ms-badge{font-size:11px;font-weight:800;letter-spacing:.7px;padding:5px 9px;border-radius:99px;border:1px solid rgba(${ac},.7);background:var(--phx-surface2,rgba(255,255,255,.06));color:var(--phx-ink,#eee)}
.ms-body{padding:12px 14px 14px}.ms-sec{margin:10px 0;padding:10px 12px;border-radius:var(--phx-radius,16px);border:1px solid var(--phx-border,rgba(255,255,255,.12));background:var(--phx-card,rgba(255,255,255,.05));box-shadow:0 0 0 1px rgba(${ac},.15) inset}.ms-sec-h{font-size:12px;font-weight:900;font-family:var(--phx-font-heading,inherit);letter-spacing:.8px;margin-bottom:6px;opacity:.9}.ms-line{font-size:14px;line-height:1.35;margin:6px 0;white-space:pre-wrap}.ms-embed{margin:10px 0}
.qt-meme-card,.qt-social-card{position:relative;border-radius:var(--phx-radius,14px);overflow:hidden;background:var(--phx-bg,#000);margin:0}.qt-meme-img,.qt-social-img{display:block;width:100%}.qt-social-card figcaption{display:none}.qt-meme-caption-top,.qt-meme-caption-bottom{position:absolute;left:50%;transform:translateX(-50%);width:92%;text-align:center;font-family:Impact,sans-serif;text-transform:uppercase;color:#fff;text-shadow:0 0 4px #000,0 0 10px #000}.qt-meme-caption-top{top:6%}.qt-meme-caption-bottom{bottom:5%}.qt-cb-wrap{position:relative;display:flex;flex-direction:column;gap:4px;max-width:100%}.qt-cb-card{position:relative}.qt-cb-chip{position:absolute;top:6px;left:6px;z-index:2;display:inline-block;max-width:calc(100% - 16px);padding:2px 7px;border-radius:99px;background:rgba(12,14,22,.74);color:#f8fafc;border:1px solid rgba(255,255,255,.24);font-size:11px;font-weight:700;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.qt-cb-card.is-meme .qt-cb-chip{top:auto;bottom:6px;opacity:.88}.qt-cb-card.is-meme.has-cb-badge .qt-meme-caption-bottom{bottom:24px}.qt-cb-cap{padding:5px 9px;border-radius:var(--phx-radius-sm,10px);background:var(--phx-surface2,rgba(255,255,255,.08));color:var(--phx-ink,#eee);border:1px solid var(--phx-border,rgba(255,255,255,.14));font-size:12px;line-height:1.35;word-break:break-word}.qt-cb-missing{padding:6px 10px;border-radius:var(--phx-radius-sm,10px);border:1px dashed var(--phx-border,rgba(255,255,255,.24));color:var(--phx-muted,rgba(255,255,255,.72));font-size:12px;font-style:italic}.qt-mech-chip{display:inline-flex;gap:6px;padding:2px 8px;border-radius:99px;border:1px solid var(--phx-border,rgba(255,255,255,.25));font-size:12px}</style>
<div class="ms-frame"><div class="ms-header"><div class="ms-avatar"><b>◈</b><img src="${esc(safeImgSrc(cfgAva))}" alt="" data-fallback-hide="1"></div><div><div class="ms-title">${esc(flags.TITLE || 'Internal Snapshot')}</div><div class="ms-sub">${esc(cfg.name)} • ${esc(mood)}</div>
<div class="ms-badges"><span class="ms-badge">${esc(mood)}</span>${overlays.map(o => `<span class="ms-badge">${esc(o)}</span>`).join('')}</div></div></div><div class="ms-body">${secs}</div></div>`;
    }

    const IFRAME_READY_EVENT = 'phx_iframe_ready';
    const BASE_CSS = '*{box-sizing:border-box}html,body{margin:0;padding:0;background:transparent!important}body{font-family:var(--phx-font-body,system-ui,-apple-system,"Segoe UI",sans-serif);color:var(--phx-ink,rgba(250,250,255,.96));-webkit-font-smoothing:antialiased}::-webkit-scrollbar{width:4px;height:4px}::-webkit-scrollbar-thumb{background:rgba(128,128,128,.35);border-radius:99px}';
    const lookCss = () => { const l = story.look || {}; const fs = Math.min(1.8, Math.max(0.8, Number(l.textSize) || 1.15)); const fr = Math.min(0.9, Math.max(0, Number(l.frost ?? 0.55))); return `:root{--phx-fs:${fs};--phx-frost:${fr};--phx-blur:${Math.round(8 + fr * 14)}px}`; };
    /** v4.52: does a photo id have a real asset (generated, in the bank, or held back for this phone)? */
    function picHas(id, owner) {
        const k = String(id || '').trim().toLowerCase(); if (!k) return true; if (/[/.]/.test(k) || IMAGES[k]) return true;
        try { const own = owner || 'shared'; return !!(FIND(own, ['photo', k], toks(), own) || FIND('shared', ['photo', k], toks(), own)); } catch (e) { return true; }
    }
    /** A small "no picture yet" chip for an app item whose picture id has no asset; tapping it offers to make the picture. */
    const missPic = (id, owner) => { const k = String(id || '').trim(); if (!k || !/^[\w-]{1,80}$/.test(k) || isNeverFor(k.toLowerCase(), owner || '') || picHas(k, owner)) return ''; return `<button type="button" class="qt-tagpic-miss" data-tagpic="${esc('[SOCIAL:' + k + ']')}">📷 ${esc(k.replace(/[-_]+/g, ' '))}</button>`; };
    /** v4.52: photo tags written inside app text ([SOCIAL:id], [EMOJI:id], [GIF:id]) -> picture url, '' when none exists yet, null when hidden for this phone. */
    function tagPicMap(html, owner) {
        const out = {}; const re = /\[(?:SOCIAL[:\-]|EMOJI:|GIF:)\s*([^\]\n<"&]{1,80})\]/gi; let mt, n = 0;
        const own = owner || 'shared';
        while ((mt = re.exec(String(html || ''))) && n < 80) {
            const id = mt[1].trim().replace(/\s+/g, '-'); const k = id.toLowerCase(); if (!k || hasOwn(out, k)) continue; n++;
            try {
                if (isNeverFor(k, own)) { out[k] = null; continue; }
                const st1 = IMAGES[k] ? 'img' : FIND(own, ['photo', k], toks(), own); const st2 = st1 ? st1 : FIND('shared', ['photo', k], toks(), own);
                const st = st1 || st2;
                if (st === IMG_BLOCKED) { out[k] = null; continue; }
                out[k] = st ? (photoUrls(id, own, own)[0] || '') : '';
            } catch (e) { out[k] = ''; }
        }
        return out;
    }
    /** v4.55: emoji cues written inside app text ([OK], [happy]) -> the emoji the chat bubbles would use. */
    function emojiCueMap(html, res) {
        const out = {}; const re = /\[([A-Za-z][\w -]{0,30})\]/g; let mt, n = 0;
        while ((mt = re.exec(String(html || ''))) && n < 120) {
            const k = mt[1].trim(); const lk = k.toLowerCase(); if (!k || hasOwn(out, lk)) continue; n++;
            try {
                const u = k.toUpperCase();
                if (/^(MEME-|MECH-|SOCIAL[:-]|EMOJI:|GIF:|CALLBACK|SHARE:|QUOTE:|VOICE:|LOC:|DRAFT:|UNSENT|\+)/.test(u) || ['TXTT', 'TYPING', 'SOCEVT'].includes(u) || getCharKnown(k)) continue;
                const e = emojiForTrigger(k, seeded('emo:' + lk), res && res.theme, res);
                if (e) out[lk] = e;
            } catch (e) { /* leave the cue as typed */ }
        }
        return out;
    }
    function buildSrcdoc(type, html, frameId, docOpts = {}) {
        const o = (docOpts && typeof docOpts === 'object') ? docOpts : {};
        const frameCsp = '<meta http-equiv="Content-Security-Policy" content="frame-src \'none\'">';
        const efRaw = o.externalFonts ?? (story.look ? story.look.externalFonts : undefined) ?? story.externalFonts;
        const fonts = isExternalFontsEnabled(efRaw) ? GOOGLE_FONTS_LINK : '';
        const res = o.theme ? themeFor(o.ownerId || '', o.theme) : (o.ownerId ? themeFor(o.ownerId) : (type === 'PHONE' && LAST_THEME ? LAST_THEME : themeFor('')));
        const themeStyle = res && res.cssText ? `<style data-phx-theme>${String(res.cssText).replace(/</g, '').replace(/-->/g, '')}</style>` : '';
        const safeCustom = (type !== 'INTERNAL' && res && res.customCss) ? sanitizeCustomCss(res.customCss, { scope: '.qt-phone', maxBytes: MAX_STACKED_CUSTOM_CSS_BYTES }).css : '';
        const customStyle = safeCustom ? `<style data-phx-custom>${safeCustom}</style>` : '';
        if (type === 'INTERNAL') return `<!doctype html><html><head><meta charset="utf-8">${frameCsp}${fonts}<style>${BASE_CSS}</style>${themeStyle}</head><body class="qt-phone">${html}<script>(function(){function h(t){if(!t||t.tagName!=='IMG'||!t.dataset)return;if(t.dataset.fb){var u=t.dataset.fb;t.dataset.fb='';t.src=u;}else if(t.dataset.fba&&!t.dataset.a){t.dataset.a='1';t.src=t.dataset.fba;}else if(t.dataset.fbb&&!t.dataset.b){t.dataset.b='1';t.src=t.dataset.fbb;}else if(t.dataset.fallbackHide||t.dataset.socialImg){t.style.display='none';}}document.addEventListener('error',function(e){h(e&&e.target);},true);var imgs=document.getElementsByTagName('img');for(var i=0;i<imgs.length;i++){var im=imgs[i];if(im.complete&&im.naturalWidth===0)h(im);}})();try{parent.postMessage({type:${jsJson(IFRAME_READY_EVENT)},id:${jsJson(frameId || '')},h:document.body.scrollHeight},'*')}catch(e){}<\/script></body></html>`;
        const boot = { ready: IFRAME_READY_EVENT, id: frameId || '', sounds: !!(story.look && story.look.sounds === true), tld: (res && res.theme && res.theme.tld) || '.com', tagpics: type === 'PHONE' ? tagPicMap(html, o.ownerId || ((/data-owner="([^"]+)"/.exec(String(html || '')) || [])[1]) || '') : {}, emojis: type === 'PHONE' ? emojiCueMap(html, res) : {} };
        return `<!doctype html><html><head><meta charset="utf-8">${frameCsp}${fonts}<style>${BASE_CSS}${PHONE_CSS_FN()}${lookCss()}</style>${themeStyle}${customStyle}</head><body class="qt-phone">${html}<script>window.__PHX__=${jsJson(boot)};(${iframeMain.toString()})();<\/script></body></html>`;
    }

    /** Character list for prompts: one compact line each. */
    function castSheet(ids, opt = {}) {
        const list = ids ? ids.map(id => CHAR_BY_KEY[String(id).toUpperCase()]).filter(Boolean) : CHARACTERS;
        const only = opt.linksTo ? new Set(opt.linksTo) : null; const ok = k => !only || only.has(k); // v4.31: connections only among the people in this call
        return list.filter(c => !SYSTEM_IDS.has(c.id)).map(c => {
            const bits = [`${c.id}`, `name: ${c.name}`, `handle: ${c.handle}`];
            if (c.aliases && c.aliases.length) bits.push('aka ' + c.aliases.join('/'));
            if (c.kind === 'entity') bits.push('ENTITY (business/organisation account: no phone of its own, writes as the organisation)');
            else if (c.kind === 'mystery') bits.push(c.mystery && c.mystery.revealed && c.mystery.linkedTo ? `anonymous account now known to be ${c.mystery.linkedTo}` : 'MYSTERY sender (nobody in the story knows who this is; never name, confirm or reveal their identity)');
            else if (c.kind === 'npc') bits.push(c.outreach && c.outreach.enabled ? `minor NPC with an online presence (posts, replies and messages through: ${(c.outreach.channels || ['text']).join(', ')})` : 'minor NPC (no phone content of their own; may text a main character only about something that involves them both)');
            if (c.hasPhone === false && c.kind !== 'entity' && c.kind !== 'mystery') bits.push('no phone');
            const alt = CHARACTERS.find(x => x.kind === 'mystery' && x.mystery && x.mystery.revealed && x.mystery.linkedTo === c.id); if (alt) bits.push(`is also the anonymous "${alt.name}" (revealed)`);
            const nets = Object.entries(c.networks || {}).map(([k, v]) => k + (v && v.role ? ` (${v.role})` : '')); if (nets.length) bits.push('networks: ' + nets.join(', '));
            if (c.activity) { const a = c.activity, l = v => (v >= 80 ? 'very active' : v >= 55 ? 'active' : v >= 30 ? 'occasional' : v > 0 ? 'rare' : 'never'); bits.push(`activity – groups: ${l(a.groups)}, social: ${l(a.social)}, reactions: ${l(a.reacts)}`); }
            if (c.tags) bits.push('traits (BunnyMo tags): ' + String(c.tags).slice(0, 400));
            if (c.texting) bits.push('texts: ' + c.texting);
            const via = c.relVia || {};
            const rel = Object.entries(c.rel || {}).filter(([k]) => !via[k] && ok(k)).map(([k, v]) => `${k} is their ${v}`).concat((c.relNets || []).map(n => `everyone in ${n.name} is their ${n.type || 'contact'}${n.number ? ' (has their numbers)' : ''}`)).join(', '); if (rel) bits.push('is: ' + rel);
            const nick = Object.entries(c.nick || {}).filter(([k]) => ok(k)).map(([k, v]) => `${k}→"${v}"`).join(', '); if (nick) bits.push('saved as: ' + nick);
            const noNum = Object.keys(Object.assign({}, c.rel || {}, c.num || {})).filter(k => !via[k] && ok(k) && !hasNum(c, k)); if (noNum.length) bits.push('does NOT have the number of: ' + noNum.join(', ') + ' (no texts or calls between them)');
            return '- ' + bits.join(' | ');
        }).join('\n');
    }

    return {
        story, settings: S, parseThread, renderPhone, customAppDoc, forumFavsFor, homeModel, dateLabel, buildSrcdoc, expandInternal, summarize, resolveChat, getChar, getCharKnown, charById,
        avatarUrl, bgUrls, dmTitle, castSheet, applyEmoji, CHARACTERS, GROUPS, CHAR_BY_KEY, IFRAME_READY_EVENT, SYSTEM_IDS, INTRUDER_IDS,
        emojiKeys: () => Object.keys(EMOJI_TRIGGERS), reactionKeys: () => Object.keys(REACTIONS), imgUrl, photoUrl,
    };
}

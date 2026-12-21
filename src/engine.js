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
import { worldDesignCss } from './world-design.js';
import {
    resolveTheme, resolveIconImage, sanitizeCustomCss, MAX_STACKED_CUSTOM_CSS_BYTES,
    appLabel as resolveAppLabel, appTerm, formatThemeDate, formatThemeTime, weekdayLabel, monthLabel,
} from './phone-theme.js';
import {
    defaultBatteryFor, normalizeDeviceState, deviceFxTokens, resolveHomeLayout,
    renderAppIconHtml, renderStatusBar, renderHomeScreen, buildNotifications,
    renderNotificationCenter, renderLockScreen, buildSearchIndex, renderSearchScreen,
    renderSettingsApp,
} from './phone-shell.js';

export const CUSTOM_APP_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none';";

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
    const imgUrl = p0 => { const p = p0 ? String(REDIRECT(p0)).trim() : ''; if (!p || /[\u0000-\u001f\u007f]/.test(p) || /^(?:javascript|vbscript|file):/i.test(p)) return ''; if (/^data:/i.test(p)) return /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);/i.test(p) ? p : ''; return /^(https?:|blob:|\/(?!\/))/i.test(p) ? p : BASE + p; };
    // generated pictures (Phase 5): photo id (lowercase) -> image path/url; wins over the Social_Images folder
    const IMAGES = Object.assign(Object.create(null), opts.images || {});
    const NEVER_MAP = Object.assign(Object.create(null), story.photoNever || {});
    const isNeverFor = (id, viewer) => { if (!viewer || !id) return false; const nv = NEVER_MAP[String(id).trim().toLowerCase()]; return Array.isArray(nv) && nv.includes(viewer); };
    const CAN_SEE = opts.canSee || (() => true);
    const HAS_SPOILER = typeof opts.hasSpoiler === 'function' ? opts.hasSpoiler : (() => false);
    const RESOLVE_ICON = typeof opts.resolveIcon === 'function'
        ? opts.resolveIcon
        : ((ref, viewer) => resolveIconImage(ref, { viewer, pictureVisible: CAN_SEE, baseImgPath: BASE, hasSpoiler: HAS_SPOILER }));
    // image store lookup (per-chat folder > story folder > shared), with the conditions active while rendering
    const FIND = opts.find || (() => '');
    let CUR_TOKENS = [], CUR_APP = '', CUR_APP_ID = '', CUR_SKIN = '', CUR_ACCENT = '', CUR_VARIANT = '', CUR_THEME = null, CUR_RES_THEME = null, CUR_APP_LABEL = null, LAST_THEME = null, CUR_VIEWER = null;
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
            baseApps: (story.apps || []).filter(a => !a.disabled),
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
        if (st) return [st];
        const fbs = [owner ? fill(PATH.social, k, owner) : null, fill(PATH.socialShared || PATH.social, k, 'shared')].filter(p => p && CAN_SEE(p, viewer)).map(imgUrl).filter(Boolean);
        return [...new Set(fbs)];
    };
    const photoUrl = (id, owner, viewer = CUR_VIEWER) => photoUrls(id, owner, viewer)[0] || '';
    const ST_AVATAR = opts.stAvatar || (() => '');
    const ST_BG = opts.stBackground || '';
    const TAG_ALIASES_ALL = Object.assign(Object.create(null), TAG_ALIASES, story.tagAliases || {}); // a library can add its own, e.g. { FEATHER: 'MYFX' }
    const TXTT = Object.assign({ typingMs: 180000, messageMs: 180000, interMs: 30000 }, story.txtt || {});
    const EMOJI_BANK = Object.assign(Object.create(null), story.emojiBank || {});
    const EMOJI_TRIGGERS = Object.assign(Object.create(null), story.emojiTriggers || {});
    Object.keys(EMOJI_BANK).forEach(k => { if (!EMOJI_TRIGGERS[k]) EMOJI_TRIGGERS[k] = k; });
    const REACTIONS = Object.assign(Object.create(null), story.reactions || {});
    const MEME_ALIASES = Object.assign(Object.create(null), story.memeAliases || {});
    const OVERLAY_FILES = Object.assign(Object.create(null), story.overlayFiles || {});
    const APPS = (story.apps || []).filter(a => !a.disabled);
    const APP_SHORTCUTS = Object.assign({ NEWS: 'news', SEARCH: 'browser', WORK: 'work', NOTE: 'notes', POST: 'social', JOBS: 'jobs', GUILD: 'jobs' }, story.appShortcuts || {});
    const FLAVOR = story.flavor || {};
    const FLAVOR_PAIRS = story.flavorPairs || {};
    const SYSTEM_IDS = new Set(story.systemIds || ['notification']);
    const INTRUDER_IDS = new Set(story.intruderIds || ['unknown']);
    const DAY_START_HOUR = W.dayStartHour, NIGHT_START_HOUR = W.nightStartHour, MIXED_FALLBACK = 'NIGHT';
    const timeOfDayFromHour = h => (h >= DAY_START_HOUR && h < NIGHT_START_HOUR) ? 'DAY' : 'NIGHT';

    /* ---------------- C – character lookup + chat resolver ---------------- */
    const CHARACTERS = (story.characters || []).map(c => Object.assign({ aliases: [], rel: {}, nick: {}, overlays: [] }, JSON.parse(JSON.stringify(c))));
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
        if (c && c.id) { const st = FIND(c.id, ['profile', 'avatar'], toks(), viewer); if (st === IMG_BLOCKED) return ''; if (st) return st; }
        const sa = ST_AVATAR(c); if (sa) return sa;
        const fp = fill(PATH.avatar, (c && (c.avatarId || c.id)) || 'unknown');
        return CAN_SEE(fp, viewer) ? imgUrl(fp) : '';
    };
    function bgUrls(c, viewer = CUR_VIEWER, { skipStBg = false } = {}) {
        const id = (c && (c.avatarId || c.id)) || 'unknown';
        // wallpaper layers: set/phone-folder wallpaper over the current SillyTavern chat background (omitted on light themed packs)
        const bgTail = skipStBg ? '' : cssUrl(ST_BG);
        const fd = c && c.id && !c.bgDay ? FIND(c.id, ['profile', 'wallpaper-day'], toks(), viewer) : '';
        const fnRaw = c && c.id && !c.bgNight && !c.bgDay ? FIND(c.id, ['profile', 'wallpaper-night'], toks(), viewer) : '';
        const fn = fnRaw || fd;
        const pick = p => (p && CAN_SEE(p, viewer)) ? imgUrl(p) : '';
        const day = fd === IMG_BLOCKED ? '' : (fd || pick((c && c.bgDay) || fill(PATH.bgDay, id)));
        const night = fn === IMG_BLOCKED ? '' : (fn || pick((c && (c.bgNight || c.bgDay)) || fill(PATH.bgNight, id)));
        const toCss = u => [cssUrl(u), bgTail].filter(Boolean).map(x => `url('${x}')`).join(',') || 'none';
        return { day, night, dayCss: toCss(day), nightCss: toCss(night) };
    }
    const REL_FLIP = { teacher: 'student', student: 'teacher', boss: 'employee', employee: 'boss', parent: 'child', child: 'parent', mentor: 'mentee', mentee: 'mentor', guardian: 'ward', ward: 'guardian' };
    const hasNum = (c, id) => c && c.num && Object.prototype.hasOwnProperty.call(c.num, id) ? !!c.num[id] : !!(c && ((c.nick || {})[id] || (c.rel || {})[id]));
    const dmTitle = (owner, other) => (owner.nick && owner.nick[other.id]) || other.handle || other.name;

    const TEAMS = story.teams || {};
    const GROUPS = (story.groups || []).map(g => ({ name: g.name, members: [...(g.members || [])] }));
    GROUPS.forEach(g => {
        g.members = uniq(g.members.flatMap(m => String(m).startsWith('@') ? (TEAMS[m.slice(1)] || []) : [slug(m)]));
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
    function emojiForTrigger(key, rnd) {
        const bank = EMOJI_BANK[EMOJI_TRIGGERS[String(key || '').trim().toLowerCase()]];
        return bank && bank.length ? pick(bank, rnd) : '';
    }
    function applyEmoji(text, rnd) { // [angry] -> kaomoji. Leaves command tags and character names alone.
        return String(text || '').replace(/\[([^\]]+)\]/g, (full, inner) => {
            const k = inner.trim(), u = k.toUpperCase();
            if (/^(MEME-|MECH-|SOCIAL[:-]|\+)/.test(u) || ['TXTT', 'TYPING', 'SOCEVT'].includes(u)) return full;
            if (getCharKnown(k)) return full;
            return emojiForTrigger(k, rnd) || full;
        });
    }
    function reactionEmoji(k) { const t = String(k || '').trim(); return REACTIONS[t.toLowerCase()] || (/^[a-z0-9_-]+$/i.test(t) ? emojiForTrigger(t) || '👍' : t); }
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
        return /^\[SocEVT\]$/i.test(s) ? { type: 'EVENT' } : null;
    }
    const EVENT_RE = /^\[(DAY|CALL|ALERT|BLOCK|BLOCKED|UNSENT|DRAFT|LOC|CRACK|WEATHER|FX|APP|NEWS|SEARCH|WORK|NOTE|POST|JOBS|GUILD)(?::\s*([\s\S]*))?\]$/i;
    function detectEvent(text) {
        const m = String(text || '').trim().match(EVENT_RE); if (!m) return null;
        const args = (m[2] || '').split('|').map(stripQuotes);
        return { type: m[1].toUpperCase(), arg: args[0] || '', args };
    }
    function parseTimePrefix(body) { // "HH:MM(:SS)** rest" ; SS = reveal delay seconds for [TXTT]
        const m = String(body || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{1,3}))?\s*\*\*\s*([\s\S]*)$/);
        if (!m) return null;
        const h = clamp(parseInt(m[1], 10) || 0, 0, 23), mi = clamp(parseInt(m[2], 10) || 0, 0, 59);
        const d = m[3] != null ? parseInt(m[3], 10) : null;
        return { time: pad2(h) + ':' + pad2(mi), hour: h, delayMs: d != null && d >= 0 ? d * 1000 : null, rest: (m[4] || '').trim() };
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

        const messages = [], txBlocks = [], alerts = [], feeds = {};
        const moods = new Set(head.moods), explicitFx = new Set(head.explicitFx || []); const senders = [];
        let activeTx = null, lastSpeaker = owner, draft = null;
        const feed = (id, item) => (feeds[id] || (feeds[id] = [])).push(item);
        const lastMsg = () => { for (let i = messages.length - 1; i >= 0; i--) if (messages[i].kind !== 'event') return messages[i]; return null; };
        const addReaction = (speaker, k) => { const t = lastMsg(); if (t) (t.reacts || (t.reacts = [])).push({ e: reactionEmoji(k), by: speaker.handle }); };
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
                case 'ALERT': { const two = ev.args.length > 1; const a = { app: two ? ev.args[0] : 'Notification', text: two ? ev.args[1] : ev.args[0] }; alerts.push(a); messages.push(Object.assign(base, { alert: a })); break; }
                case 'BLOCK': messages.push(Object.assign(base, { who: getChar(ev.arg || speaker.id) })); break;
                case 'BLOCKED': messages.push(base); break;
                case 'UNSENT': if (speaker.id && !SYSTEM_IDS.has(speaker.id)) senders.push(speaker.id); pushMsg({ cfg: speaker, time, kind: 'unsent', ghost: ev.arg }); break;
                case 'LOC': if (speaker.id && !SYSTEM_IDS.has(speaker.id)) senders.push(speaker.id); pushMsg({ cfg: speaker, time, kind: 'loc', place: ev.arg || 'Shared location' }); break;
                case 'DRAFT': draft = ev.arg; break;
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

            const m = line.match(/^\[([^\]]+)\]\s*([\s\S]*)$/);
            if (!m) { const last = messages[messages.length - 1]; if (last && last.kind === 'text') last.text += '\n' + line; continue; }
            const speakerRaw = m[1].trim(), body = m[2].trim(); const tp = parseTimePrefix(body);
            if (speakerRaw.toUpperCase() === 'TXTT') { newBlock(lastSpeaker, tp && tp.delayMs); continue; }
            if (!tp && !getCharKnown(speakerRaw)) { const last = messages[messages.length - 1]; if (last && last.kind === 'text') last.text += '\n' + line; continue; }

            const speaker = getChar(speakerRaw); lastSpeaker = speaker; if (!SYSTEM_IDS.has(speaker.id)) senders.push(speaker.id);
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
            else msg.text = applyEmoji(text, rnd);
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
        const NEVER = Object.assign(Object.create(null), story.photoNever || {});
        if (Object.keys(NEVER).length) messages.forEach(mm => { if (mm.kind === 'social' && mm.social && mm.social.trigger) { const nv = NEVER[String(mm.social.trigger).toLowerCase()]; if (Array.isArray(nv) && nv.some(id => (chat.members || []).includes(id))) mm.social = { type: 'EVENT', trigger: '' }; } });
        const day = head.flags.DAY ? parseInt(head.flags.DAY, 10) : extractStoryDay(ctxText || raw);
        const lastTimed = [...messages].reverse().find(x => x.time);
        const hasBatFlag = head.flags.BATTERY !== undefined && head.flags.BATTERY !== null && String(head.flags.BATTERY).trim() !== '';
        const batFlagNum = hasBatFlag ? parseInt(head.flags.BATTERY, 10) : NaN;
        return { owner, mode, moods: [...moods], explicitFx: [...explicitFx], flags: head.flags, chat, ckey: chat.ckey, alerts, feeds, txBlocks, messages, draft, raw,
            day: Number.isFinite(day) ? day : null, headerTime: lastTimed ? lastTimed.time : null, seed: hash32(raw),
            battery: moods.has('DEAD') ? 0 : (hasBatFlag ? clamp(Number.isFinite(batFlagNum) ? batFlagNum : 50, 0, 100) : (moods.has('LOWBATT') ? 9 : defaultBatteryFor(owner.id))) };
    }

    /* ---------------- E – summaries for the memory file ---------------- */
    function summarize(th) {
        const lines = th.messages.filter(m => ['text', 'meme', 'social', 'loc', 'unsent'].includes(m.kind) || (m.kind === 'event' && m.ev === 'CALL')).map(m => ({
            sid: m.cfg.id, time: m.time || '',
            text: m.kind === 'meme' ? `[meme: ${[m.meme.top, m.meme.bottom].filter(Boolean).join(' / ') || m.meme.template.toLowerCase()}]`
                : m.kind === 'social' ? '📷 Photo' : m.kind === 'loc' ? '📍 ' + m.place
                    : m.kind === 'unsent' ? '(unsent a message)'
                        : m.kind === 'event' ? `📞 ${m.state} call${m.transcript ? ': “' + m.transcript + '”' : ''}` : m.text,
        }));
        return { ckey: th.ckey, kind: th.chat.kind, title: th.chat.title, pairName: th.chat.pairName || null, members: th.chat.members, owner: th.owner.id, lines, time: th.headerTime || '', day: th.day };
    }

    /* ---------------- F – renderer ---------------- */
    function locationForDay(d) { const L = W.locations && W.locations.length ? W.locations : [{ fromDay: 1, label: '' }]; let label = L[0].label; if (d) L.forEach(l => { if (d >= l.fromDay) label = l.label; }); return label; }
    const imgFallbackAttr = `data-fba="${esc(imgUrl(PATH.memeFallback))}" data-fbb="${esc(imgUrl(PATH.memePlaceholder))}" onerror="var s=this.dataset;if(!s.a&&s.fba){s.a=1;this.src=s.fba}else if(!s.b&&s.fbb){s.b=1;this.src=s.fbb}else{this.onerror=null}"`;
    const hideImg = 'onerror="this.style.visibility=\'hidden\'"';
    const ava = (c, cls) => `<div class="${cls}"><img src="${esc(avatarUrl(c))}" alt="" ${hideImg}><b>${esc(c.emoji || String(c.handle || c.name || '?').trim().charAt(0).toUpperCase())}</b></div>`;

    const innerMeme = m => `<div class="qt-meme-card"><img class="qt-meme-img" src="${esc(memePath(m.template))}" alt="" ${imgFallbackAttr}><div class="qt-meme-caption-top">${esc(m.top)}</div><div class="qt-meme-caption-bottom">${esc(m.bottom)}</div></div>`;
    function innerMech(mech) {
        const c = mech.code; const desc = mech.label || (c === 'D20' ? 'Roll a D20 check.' : c === 'D100' ? 'Roll a D100 check.' : c === 'STATUS' ? 'Status updated.' : c === 'EVENT' ? 'Event hook active.' : 'Custom mech.');
        return `<div class="qt-mech-chip" data-mech-code="${esc(c)}" data-mech-roll="pending"><span class="qt-mech-code">${esc(c)}</span><span class="qt-mech-text">${esc(desc)}</span></div>`;
    }
    const innerSocial = (trigger, owner) => { const u = photoUrls(trigger, owner); return `<figure class="qt-social-card"><img class="qt-social-img" src="${esc(u[0] || '')}" data-fb="${esc(u[1] || '')}" alt="${esc(trigger)}" onerror="if(this.dataset.fb){this.src=this.dataset.fb;this.dataset.fb=''}else{var b=this.closest('.qt-bubble');if(b)b.classList.add('qt-photo-missing');this.remove()}"><figcaption>📷 ${esc(String(trigger).replace(/[-_]+/g, ' '))}</figcaption></figure>`; };
    const innerLoc = place => `<div class="qt-map"><div class="qt-map-grid"></div><div class="qt-map-pin">📍</div></div><div class="qt-map-label">${esc(place)}<small>Shared location · Live</small></div>`;

    function bubbleRow(ownerKey, msg, inner, cls, meta) {
        const own = msg.cfg.key === ownerKey, side = own ? 'right' : 'left';
        const reacts = msg.reacts && msg.reacts.length ? `<div class="qt-reacts" title="${esc(msg.reacts.map(r => r.by).join(', '))}">${msg.reacts.map(r => esc(r.e)).join('')}</div>` : '';
        const metaTxt = [msg.time, meta].filter(Boolean).join(' · ');
        const raw = msg.kind === 'text' ? (msg.src != null ? msg.src : msg.text) : msg.kind === 'social' && msg.social ? '[SOCIAL:' + msg.social.trigger + ']' : null;
        const editable = raw != null && msg.cfg && msg.cfg.id ? ` data-who="${esc(msg.cfg.id)}" data-raw="${esc(raw)}"` : '';
        return `<div class="qt-row qt-row--${side}">${own ? '' : ava(msg.cfg, 'qt-avatar-bubble')}<div class="qt-bubble ${cls || ''}"${editable}><div class="qt-author">${esc(msg.cfg.handle)}</div>${inner}${reacts}</div></div>` +
            (metaTxt ? `<div class="qt-row-meta qt-row-meta--${side}${/Not delivered/.test(meta || '') ? ' is-fail' : ''}">${esc(metaTxt)}</div>` : '');
    }
    const sysRow = (html, cls) => `<div class="qt-row qt-row--system"><div class="qt-bubble qt-bubble--system ${cls || ''}">${html}</div></div>`;

    function callRow(msg, ownerKey, owner) {
        const o = msg.other, t = msg.time ? ' · ' + esc(msg.time) : '', nm = owner ? dmTitle(owner, o) : o.handle;
        const data = `data-name="${esc(nm)}" data-ava="${esc(avatarUrl(o))}" data-transcript="${esc(msg.transcript || '')}"`;
        if (msg.state === 'outgoing') return sysRow(`📞 Outgoing call to ${esc(o.handle)}${t}${msg.transcript ? `<div class="qt-vm-text">“${esc(msg.transcript)}”</div>` : ''}`);
        if (msg.state === 'missed') return sysRow(`<span class="qt-red">📵 Missed call</span> from ${esc(o.handle)}${t}`, 'qt-call-log');
        if (msg.state === 'declined') return sysRow(`📵 Declined call from ${esc(o.handle)}${t}`);
        if (msg.state === 'voicemail') return sysRow(`<details><summary>📼 Voicemail from ${esc(o.handle)}${t} ▸</summary><div class="qt-vm-text">“${esc(msg.transcript || '…')}”</div></details>`, 'qt-call-log');
        return `<div class="qt-row qt-row--system"><div class="qt-call glass" data-state="ring" ${data}>${ava(o, 'qt-call-ava')}<div class="qt-call-info"><div class="qt-call-name">${esc(o.handle)}</div><div class="qt-call-status">Incoming call…${t}</div></div><button class="qt-btn qt-btn--green" data-act="opencall">✆</button></div></div>`;
    }

    function renderMessage(ownerKey, msg, meta) {
        if (msg.kind === 'event') {
            if (msg.ev === 'DAY') return msg.label ? `<div class="qt-divider qt-daystamp">${esc(msg.label)}</div>` : '';
            if (msg.ev === 'CALL') return callRow(msg, ownerKey, CHAR_BY_KEY[ownerKey]);
            if (msg.ev === 'ALERT') { const lbl = CUR_APP_LABEL ? CUR_APP_LABEL(msg.alert.app, msg.alert.app) : msg.alert.app; return sysRow('🔔 ' + esc(lbl) + ' · ' + esc(msg.alert.text)); }
            if (msg.ev === 'BLOCK') return sysRow('🚫 ' + (msg.cfg.key === ownerKey ? 'You' : esc(msg.cfg.handle)) + ' blocked ' + esc(msg.who.handle), 'qt-bubble--danger');
            if (msg.ev === 'BLOCKED') return sysRow('⚠️ This contact is no longer receiving your messages.', 'qt-bubble--danger');
            return '';
        }
        switch (msg.kind) {
            case 'meme': return bubbleRow(ownerKey, msg, innerMeme(msg.meme), 'qt-bubble--meme', meta);
            case 'mech': return bubbleRow(ownerKey, msg, innerMech(msg.mech), 'qt-bubble--mech');
            case 'loc': return bubbleRow(ownerKey, msg, innerLoc(msg.place), 'qt-bubble--loc', meta);
            case 'unsent': return sysRow(`<span class="qt-unsent" data-ghost="${esc(msg.ghost || '')}">${msg.cfg.key === ownerKey ? 'You unsent a message' + (msg.ghost ? ' <u>· tap</u>' : '') : esc(msg.cfg.handle) + ' unsent a message' + (msg.ghost ? ' <u>· you saw it</u>' : '')}</span>`);
            case 'social': return msg.social.type === 'EVENT' ? sysRow('📷 (photo moment)') : bubbleRow(ownerKey, msg, innerSocial(msg.social.trigger, msg.cfg && msg.cfg.id), 'qt-bubble--social', meta);
            case 'typing': return bubbleRow(ownerKey, msg, '<div class="qt-dots"><i></i><i></i><i></i></div>', 'qt-bubble--typing');
            default: return bubbleRow(ownerKey, msg, `<div class="qt-text">${esc(msg.text)}</div>`, '', meta);
        }
    }

    function renderTxtt(ownerKey, blk, messages) {
        const findUi = (o, n) => { const r = FIND(o, n, [], CUR_VIEWER); return r === IMG_BLOCKED ? '' : r; };
        const typingSrc = findUi('_ui', ['typing']) || findUi('shared', ['ui', 'typing']) || imgUrl(PATH.typing);
        let initial = CHAR_BY_KEY[blk.initialSpeakerKey] || DEFAULT_CHAR; const first = messages[blk.messageIndexes[0]]; if (first) initial = first.cfg;
        const side = initial.key === ownerKey ? 'right' : 'left';
        const parts = blk.messageIndexes.map((idx, rel) => { const msg = messages[idx]; if (!msg) return '';
            return `<div class="qt-txtt-message" data-role="txtt-message" data-message-index="${rel}" data-speaker-key="${esc(msg.cfg.key)}" data-avatar-src="${esc(avatarUrl(msg.cfg))}" ${msg.delayMs != null ? `data-delay-ms="${msg.delayMs}"` : ''} style="display:none;">${renderMessage(ownerKey, msg, '')}</div>`; }).join('');
        return `<div class="qt-txtt-block" data-txtt-id="${esc(blk.id)}" data-typing-ms="${blk.typingMs}" data-inter-message-ms="${blk.interMs}" data-message-ms="${blk.messageMs}" data-initial-speaker-key="${esc(initial.key)}" data-initial-avatar-src="${esc(avatarUrl(initial))}">
    <div class="qt-txtt-anchor" data-role="txtt-anchor"></div>
    <div class="qt-row qt-txtt-typing-row qt-row--${side}" data-role="txtt-typing-row"><div class="qt-avatar-bubble"><img class="qt-avatar-img" data-role="txtt-typing-avatar" src="${esc(avatarUrl(initial))}" alt=""></div>
    <div class="qt-bubble qt-bubble--typing"><img class="qt-typing-img" data-role="txtt-typing-img" src="${esc(typingSrc)}" alt="typing" onerror="this.outerHTML='<div class=qt-dots><i></i><i></i><i></i></div>'"></div></div>
    <div class="qt-txtt-messages">${parts}</div></div>`;
    }

    const REL_LABEL = { close: '❤ Close', friend: 'Friend', family: 'Family', work: 'Work', rival: 'Rival', teacher: 'Teacher', partner: '💍 Partner', ex: 'Ex', crush: '💘 Crush', enemy: 'Enemy', unknown: 'Unknown' };
    // Messages list: current chat, every earlier chat from the memory file, then seeded background flavor
    function buildChatList(th, ctx) {
        const rnd = seeded(ctx.seed + 'chats'), owner = th.owner, list = []; const hiddenKeys = new Set(ctx.hiddenChats || []); // chats deleted on this phone: no filler stand-ins either
        const titleFor = s => s.kind === 'group' ? s.title : s.kind === 'self' ? 'Notes to self' : (s.pairName || dmTitle(owner, charById(s.members.find(id => id !== owner.id))));
        const dmOf = s => s.kind === 'dm' ? s.members.find(id => id !== owner.id) : null;
        const lastTxt = [...th.messages].reverse().find(m => ['text', 'meme', 'social', 'loc'].includes(m.kind));
        const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
        const isLocked = ctx._isLocked !== undefined ? !!ctx._isLocked : !!((th.moods && th.moods.some(x => String(x).toUpperCase() === 'LOCK')) || (owner && Array.isArray(owner.overlays) && owner.overlays.some(x => String(x).toUpperCase() === 'LOCK')));
        const curUnread = ((isLocked || (ctx.startScreen && ctx.startScreen !== 'chat')) && hasOwn(ctx.chatUnread, th.ckey)) ? Math.max(0, Number(ctx.chatUnread[th.ckey]) || 0) : 0;
        list.push({ cur: true, ckey: th.ckey, name: th.chat.title, cid: th.chat.kind === 'dm' ? th.chat.contact.id : null, time: th.headerTime || 'now', unread: curUnread,
            preview: lastTxt ? (lastTxt.kind === 'text' ? lastTxt.text : lastTxt.kind === 'meme' ? '[meme]' : lastTxt.kind === 'loc' ? '📍 Location' : '📷 Photo') : '' });
        const used = new Set([th.ckey]);
        const maxStory = ctx.interactive ? 60 : 9;
        for (const s of ctx.history) {
            if (used.has(s.ckey) || list.length >= maxStory || !s.lines || !s.lines.length) continue; used.add(s.ckey);
            const total = Number.isFinite(s.totalLines) ? s.totalLines : s.lines.length;
            const unread = hasOwn(ctx.chatUnread, s.ckey) ? Math.max(0, Number(ctx.chatUnread[s.ckey]) || 0) : (ctx.seen ? Math.max(0, total - (hasOwn(ctx.seen, 'c:' + s.ckey) ? (Number(ctx.seen['c:' + s.ckey]) || 0) : 0)) : 0);
            list.push({ ckey: s.ckey, name: titleFor(s), cid: dmOf(s), lines: s.lines.slice(-30), time: s.time, tag: 'earlier in story', preview: s.lines[s.lines.length - 1].text, story: true, total, unread });
        }
        let n = 0;
        // v4.27.1: older chats are the same on both phones: AI history comes from the shared store, canned filler is picked per pair (not per phone), and every thread is dated before the story starts
        const pairRnd = k => seeded('pair:' + k);
        const dated = (k, lines, daysAgo) => { const r = pairRnd(k + 't'); const d = daysAgo || 1 + Math.floor(r() * 6); let min = 8 * 60 + Math.floor(r() * 13 * 60); const st = preStamp(d);
            return lines.map((l, i) => { if (l.time) return Object.assign({ stamp: preStamp(l.daysAgo || d) }, l); if (i) min += 1 + Math.floor(r() * 9); return Object.assign({ stamp: st, time: `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}` }, l); }); };
        const whenOf = lines => { const l = lines[lines.length - 1] || {}; return l.stamp || l.time || ''; };
        const relIds = shuffled(uniq([...Object.keys(owner.rel || {}), ...Object.keys(owner.num || {})]), rnd); const blIds = Object.keys((ctx.backlog && ctx.backlog.dms) || {});
        for (const id of uniq([...blIds, ...relIds])) {
            if (n >= S.flavorChats || list.length >= maxStory + 1) break;
            const pk = [owner.id, id].sort().join('+'); const key = 'D:' + pk; if (used.has(key) || hiddenKeys.has(key) || th.chat.members.includes(id) || !hasNum(owner, id)) continue;
            const other = CHAR_BY_KEY[id.toUpperCase()]; if (!other) continue;
            const pairPool = FLAVOR_PAIRS[pk];
            const own = ctx.backlog && ctx.backlog.dms && ctx.backlog.dms[id];
            let lines;
            if (own && own.length) lines = own.map(x => ({ sid: x.from === 'me' ? owner.id : id, text: x.text, time: x.time, daysAgo: x.daysAgo }));
            else if (ctx.backlog && S.fillerMode !== 'canned') continue; // this phone has its own history: no canned stand-ins
            else if (pairPool) lines = pick(pairPool, pairRnd(pk)).map(([who, t]) => ({ sid: who, text: t }));
            else { const first = pk.split('+')[0]; const second = first === owner.id ? id : owner.id; const pool = FLAVOR[(charById(first).rel || {})[second]] || FLAVOR.friend; if (!pool || !pool.length) continue; const snip = pick(pool, pairRnd(pk));
                lines = snip.map(([s0, t]) => ({ sid: s0 === 'm' ? first : second, text: t })); }
            lines = dated(pk, lines);
            used.add(key); n++;
            list.push({ ckey: key, name: dmTitle(owner, other), cid: id, lines, preview: lines[lines.length - 1].text, time: whenOf(lines), unread: 0, flavor: true }); // older chats are not new
        }
        const mine = GROUPS.filter(g => g.set.has(owner.id) && g.real.length >= 3 && !used.has('G:' + g.key) && !hiddenKeys.has('G:' + g.key));
        const ownG = mine.find(g => ctx.backlog && ctx.backlog.groups && (ctx.backlog.groups[g.key] || []).length);
        if (ownG) {
            const gr = pairRnd('G:' + ownG.key);
            const lines = dated('G:' + ownG.key, ctx.backlog.groups[ownG.key].map(x => ({ sid: x.by && ownG.real.includes(x.by) ? x.by : pick(ownG.real, gr), text: x.text, time: x.time, daysAgo: x.daysAgo })));
            list.push({ ckey: 'G:' + ownG.key, name: ownG.name, lines, preview: lines[lines.length - 1].text, time: whenOf(lines), unread: 0, flavor: true });
        } else if (mine.length && FLAVOR.group && FLAVOR.group.length && !(ctx.backlog && S.fillerMode !== 'canned')) {
            const g = mine.slice().sort((a, b) => a.key.localeCompare(b.key))[0], gr = pairRnd('G:' + g.key);
            const lines = dated('G:' + g.key, pick(FLAVOR.group, gr).map(([, t]) => ({ sid: pick(g.real, gr), text: t })));
            list.push({ ckey: 'G:' + g.key, name: g.name, lines, preview: lines[lines.length - 1].text, time: whenOf(lines), unread: 0, flavor: true });
        }
        return list;
    }
    function buildContacts(th, chats) {
        const owner = th.owner, ids = uniq([...[...Object.keys(owner.rel || {}), ...Object.keys(owner.nick || {}), ...Object.keys(owner.num || {})].filter(id => hasNum(owner, id)), ...th.chat.members, ...chats.filter(c => c.cid).map(c => c.cid)])
            .filter(id => id !== owner.id && !SYSTEM_IDS.has(id));
        return ids.map(id => charById(id)).filter(c => c.kind !== 'mystery' || hasNum(owner, c.id)).sort((a, b) => dmTitle(owner, a).localeCompare(dmTitle(owner, b)))
            .map(c => { const r = ((owner.rel || {})[c.id]) || ''; return { c, name: dmTitle(owner, c), rel: REL_LABEL[r] || r, chatIdx: chats.findIndex(x => x.cid === c.id) }; });
    }

    function feedItems(app, th, rnd, extraFeeds) {
        const pushed = [...((extraFeeds && extraFeeds[app.id]) || []), ...(th.feeds[app.id] || [])];
        if (pushed.length) return { items: pushed.slice(-20).reverse(), fresh: (th.feeds[app.id] || []).length };
        return { items: app.pool ? shuffled(app.pool, rnd).slice(0, 4) : [], fresh: 0 };
    }
    // AI-built apps run in their own sandboxed frame (no access to SillyTavern). They can save state with
    //   parent.postMessage({ phxApp: 'save', state: {...} }, '*')   and read it back from window.PHX.state
    const SECRET_PART_STOP = new Set(['the', 'and', 'von', 'van', 'del', 'der', 'den', 'de', 'la', 'le', 'du', 'of', 'mr', 'mrs', 'ms', 'mx', 'dr', 'sir', 'lady', 'lord', 'jr', 'sr', 'ii', 'iii', 'iv']);
    const BAD_BOOT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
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
        const owner = typeof ownerOrId === 'string' ? charById(ownerOrId) : (ownerOrId || DEFAULT_CHAR);
        const visChars = CHARACTERS.filter(c => c && (c.id === owner.id || (c.hideFromMe !== true && (c.kind !== 'mystery' || !!(c.mystery && c.mystery.revealed)))));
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
            .filter(x => x && x.appId === app.id && x.owner === owner.id)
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
        const appData = (srcData && typeof srcData === 'object' && Array.isArray(srcData.orders))
            ? Object.assign({}, srcData, { orders: srcData.orders.filter(ord => ord && (ord.by === owner.id || ord.owner === owner.id || ord.who === owner.id)) })
            : (srcData && typeof srcData === 'object' ? srcData : {});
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
        const csp = `<meta http-equiv="Content-Security-Policy" content="${CUSTOM_APP_CSP}">`;
        const makeHead = cfg => `<!doctype html><html><head><meta charset="utf-8">${csp}<style data-phx-design>${baseCss}</style><style>${safeCss}</style><script>${escapeInlineJs(`(${shimFn})(${bootJson},${jsJson(cfg)});`)}<\/script></head><body>\n`;
        const htmlStartLine = 1 + countNewlines(makeHead(shimCfg));
        const jsStartLine = safeJs ? (htmlStartLine + countNewlines(`${safeHtml}<script>\n`)) : 0;
        shimCfg.htmlStartLine = htmlStartLine;
        shimCfg.jsStartLine = jsStartLine;
        const doc = `${makeHead(shimCfg)}${safeHtml}${safeJs ? `<script>\n${safeJs}<\/script>` : ''}</body></html>`;
        return { doc, allowImgs, avatarImgs, htmlStartLine, jsStartLine };
    }
    const asObj = (it, keys) => {
        let o;
        if (it && typeof it === 'object' && !Array.isArray(it)) o = liftPhoto(it);
        else { const arr = Array.isArray(it) ? it : [it]; o = {}; keys.forEach((k, i) => { if (arr[i] != null) o[k] = arr[i]; }); }
        if (o && o.img && isNeverFor(o.img, CUR_VIEWER)) { o = Object.assign({}, o); delete o.img; }
        return o;
    };
    const hueOf = s => parseInt(hash32(s).slice(0, 4), 16) % 360;
    const grad = s => { const h = hueOf(s); return `background-image:linear-gradient(135deg,hsl(${h},70%,45%),hsl(${(h + 50) % 360},70%,30%))`; };
    const imgStyle = (img, seed, owner) => { if (!img) return grad(seed); const us = photoUrls(img, owner).map(cssUrl).filter(Boolean); return us.length ? `background-image:${us.map(u => `url('${esc(u)}')`).join(',')},linear-gradient(135deg,#334,#556)` : grad(seed); };
    const AGO = ['just now', '12m', '1h', '3h', 'Today', 'Yesterday', '2d', 'Last week'];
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
        st = st || {}; const un = new Set(st.unfavs || []), mine = new Set(st.favs || []);
        const nets = (story.networks || []).filter(n => owner.networks && owner.networks[n.id]);
        const words = new Set([...nets.map(n => `${n.name} ${n.type || ''}`), ...GROUPS.filter(g => g.set.has(owner.id)).map(g => g.name), owner.job || '', owner.tags ? String(owner.tags).slice(0, 300) : '', owner.interests || ''].flatMap(WORDS));
        const out = new Set(mine);
        (boards || []).forEach(b => { if (!un.has(b.name) && WORDS(`${b.name} ${b.about || ''}`).some(w => words.has(w))) out.add(b.name); });
        return [...out];
    }
    /** Social: everyone in the owner's networks, plus everyone whose number they have. */
    function socialPeople(owner) {
        const netIds = Object.keys(owner.networks || {});
        const nets = CHARACTERS.filter(c => c.id !== owner.id && c.kind !== 'mystery' && !SYSTEM_IDS.has(c.id) && !INTRUDER_IDS.has(c.id) && c.networks && netIds.some(n => c.networks[n]));
        const nums = uniq([...Object.keys(owner.rel || {}), ...Object.keys(owner.nick || {}), ...Object.keys(owner.num || {})]).filter(id => id !== owner.id && hasNum(owner, id) && !SYSTEM_IDS.has(id)).map(id => CHAR_BY_KEY[String(id).toUpperCase()]).filter(c => c && c.kind !== 'mystery');
        const seen = new Set(); return [...nums, ...nets].filter(c => !seen.has(c.id) && seen.add(c.id));
    }
    function renderApp(app, th, rnd, socials, extraFeeds, ctx) {
        const owner = th.owner, A = app.id, appCol = safeColor(app.color, '#4aa3ff');
        const accent = accentStyle(app.custom ? appCol : appAccentColor(app, '#4aa3ff'), '#4aa3ff', app.type || 'feed');
        const vKey = app.type === 'social' ? 'social' : (app.type === 'board' || A === 'jobs') ? 'jobs' : (app.type === 'login' || A === 'work') ? 'work' : (app.type === 'news' || app.type === 'feed') ? 'news' : '';
        const variant = (vKey && CUR_THEME && CUR_THEME.variants && CUR_THEME.variants[vKey]) || '';
        CUR_SKIN = app.custom ? '' : `qx qx-${esc(app.type || 'feed')}`;
        CUR_ACCENT = accent;
        CUR_VARIANT = variant;
        const T = (aid, k, fb) => appTerm(CUR_THEME, aid, k, fb);
        const shareAttr = `data-act="share" data-share-app="${esc(A)}" data-share-label="${esc(app.label)}"`;
        const bar = `<div class="qt-appbar glass" style="${accent}"><span data-go="back">‹</span><span class="qx-appic" style="background:${appCol}">${renderAppIconHtml(app, iconUrlOf(app))}</span><b>${esc(app.label)}</b>${app.custom ? '<small>✨</small>' : ''}</div>`;
        const wrap = (body, extra) => `<div class="qt-screen ${CUR_SKIN}" data-screen="${esc(A)}"${variant ? ` data-variant="${esc(variant)}"` : ''} style="${accent}">${bar}<div class="qt-pane" style="padding:0">${body}</div></div>${extra || ''}`;
        const search = (ph) => `<div class="qx-search">⌕<input data-filter placeholder="${esc(ph)}"></div>`;
        if (app.custom) {
            const allowList = typeof ctx.allowedAppImgs === 'function' ? ctx.allowedAppImgs(app.id) : ctx.allowedAppImgs;
            const allowAvatars = typeof ctx.allowAppAvatars === 'function' ? ctx.allowAppAvatars(app.id) : (ctx.allowAppAvatars !== false);
            const appFeed = (extraFeeds && !BAD_BOOT_KEYS.has(app.id) && Object.prototype.hasOwnProperty.call(extraFeeds, app.id) && Array.isArray(extraFeeds[app.id])) ? extraFeeds[app.id] : [];
            const built = customAppDoc(app, owner, (ctx.appState || {})[app.id], allowList, { registeredNamespaces: ctx.registeredNamespaces, allowAvatars, feed: appFeed, theme: CUR_RES_THEME });
            return `<div class="qt-screen" data-screen="${esc(A)}">${bar}<div class="qt-pane qt-pane--app"><iframe class="qt-appframe" sandbox="allow-scripts" data-appid="${esc(A)}" data-allow-imgs="${esc(JSON.stringify(built.allowImgs))}" data-avatar-imgs="${esc(JSON.stringify(built.avatarImgs || []))}" srcdoc="${esc(built.doc)}"></iframe></div></div>`;
        }
        const { items, fresh } = feedItems(app, th, rnd, extraFeeds);
        const hint = t => `<div class="qt-hint">${t}</div>`;
        const isNew = i => i < fresh ? '<span class="qa-chip is-new">new</span>' : '';
        let extra = '';
        switch (app.type) {
            case 'feed': case 'news': {
                const arts = items.map(it => asObj(it, ['title', 'body']));
                const tags = uniq(arts.map(a => a.tag).filter(Boolean)).slice(0, 5);
                const top = arts[0];
                const body = `<div class="qa"><div class="qn-mast">${ctx.interactive ? `<button class="qn-refresh" data-act="refreshfeed" data-app="${esc(A)}" data-kind="news" title="Get the latest edition">↻</button>` : ''}<div class="qn-name">${esc(app.label)}</div><div class="qn-date">${esc(dateLabel(th.day))}</div></div>
          ${top && fresh ? `<div class="qn-ticker"><b>${esc(T('news', 'breaking', 'BREAKING'))}</b><span>${esc(top.title || top.text || '')}</span></div>` : ''}
          ${tags.length ? `<div class="qa-tabs qx-tags"><span class="qa-tab is-on" data-ftag="">${esc(T('news', 'top', 'Top'))}</span>${tags.map(t => `<span class="qa-tab" data-ftag="${esc(t)}">${esc(t)}</span>`).join('')}</div>` : ''}
          ${top ? `<div class="qn-hero" style="${imgStyle(top.img, top.title)}" data-go="${esc(A)}-0">${top.img ? '' : `<span class="qn-hero-ic">${esc(app.icon || '📰')}</span>`}<div class="qn-hero-txt">${top.tag ? `<span class="qa-chip">${esc(top.tag)}</span>` : ''}<b>${esc(top.title || top.text || '')}</b><small>${esc(top.source || app.label)} · ${esc(top.time || AGO[1])}</small></div></div>` : ''}
          <div class="qa-list">${arts.length > 1 ? arts.map((a, i) => i === 0 ? '' : `<div class="qa-item" data-fitem data-tag="${esc(a.tag || '')}" data-go="${esc(A)}-${i}"><div class="qa-thumb" style="${imgStyle(a.img, a.title || i)}">${a.img ? '' : esc(app.icon || '📰')}</div><div class="qa-main"><div class="qa-title">${isNew(i)}${esc(a.title || a.text || '')}</div><div class="qa-sub">${esc(a.source || app.label)} · ${esc(a.time || AGO[(i + 1) % AGO.length])}</div>${a.body ? `<div class="qa-snip">${esc(a.body)}</div>` : ''}</div></div>`).join('') : arts.length ? '' : hint(esc(T('news', 'empty', 'Nothing here yet.')))}</div></div>`;
                extra = arts.map((a, i) => detailScreen(`${A}-${i}`, app.label, `<div class="qa-detail"><div class="qa-banner" style="${imgStyle(a.img, a.title || i)}">${a.img ? '' : esc(app.icon || '📰')}</div>${a.tag ? `<span class="qa-chip">${esc(a.tag)}</span>` : ''}<h3>${esc(a.title || a.text || '')}</h3><div class="qa-sub">${esc(a.source || app.label)} · ${esc(a.time || AGO[(i + 1) % AGO.length])} · ${Math.max(1, Math.round(String(a.body || '').split(/\s+/).length / 200))} min read</div><div class="qa-body">${esc(a.body || 'Developing story. More details to follow as they come in.')}</div><button class="qa-btn is-ghost" ${shareAttr} data-text="${esc(a.title || '')}">↗ ${esc(T('news', 'share', 'Share'))}</button></div>`)).join('');
                return wrap(body, extra);
            }
            case 'board': {
                const qs = items.map(it => { const o = asObj(it, ['title', 'body']); if (!o.rank) { const m = String(o.title || '').match(/\b([SABCDE])-rank\b/i); o.rank = m ? m[1].toUpperCase() : 'C'; } return o; });
                const body = `<div class="qa"><div class="qa-hero"><h2>${esc(app.label)}</h2><small>${qs.length} ${esc(T('jobs', 'postings', 'open postings'))}</small></div><div class="qa-tabs"><span class="qa-tab is-on" data-tab="${esc(A)}-open">${esc(T('jobs', 'open', 'Open'))}</span><span class="qa-tab" data-tab="${esc(A)}-mine">${esc(T('jobs', 'accepted', 'Accepted'))}</span></div>
          <div class="qa-tabpane is-on" data-pane="${esc(A)}-open">${qs.length > 2 ? search('Search postings') : ''}<div class="qa-list">${qs.length ? qs.map((q, i) => `<div class="qa-item qj-card qj-${esc(String(q.rank).charAt(0).toUpperCase())}" data-fitem data-go="${esc(A)}-${i}"><div class="qa-rank qa-rank-${esc(String(q.rank).charAt(0).toUpperCase())}">${esc(String(q.rank).charAt(0).toUpperCase())}</div><div class="qa-main"><div class="qa-title">${isNew(i)}${esc(q.title || '')}</div><div class="qj-meta">${q.where ? `<span>📍 ${esc(q.where)}</span>` : ''}${q.reward ? `<span class="qj-pay">💰 ${esc(q.reward)}</span>` : ''}<span>${esc(q.time || AGO[(i + 2) % AGO.length])}</span></div>${q.body ? `<div class="qa-snip">${esc(q.body)}</div>` : ''}</div></div>`).join('') : hint(esc(T('jobs', 'empty', 'No postings.')))}</div></div>
          <div class="qa-tabpane" data-pane="${esc(A)}-mine"><div class="qa-list" data-accepted>${hint('Nothing accepted yet.')}</div></div></div>`;
                extra = qs.map((q, i) => detailScreen(`${A}-${i}`, app.label, `<div class="qa-detail"><div style="display:flex;gap:10px;align-items:center"><div class="qa-rank qa-rank-${esc(String(q.rank).charAt(0).toUpperCase())}">${esc(String(q.rank).charAt(0).toUpperCase())}</div><h3>${esc(q.title || '')}</h3></div><div class="qa-sub">${esc([q.where, q.reward && '💰 ' + q.reward].filter(Boolean).join(' · '))}</div><div class="qa-body">${esc(q.body || 'Full details are shared with applicants. Apply to get in touch with the poster.')}</div><button class="qa-btn" data-act="accept" data-text="${esc(q.title || '')}">${esc(T('jobs', 'accept', 'Accept posting'))}</button><button class="qa-btn is-ghost" ${shareAttr} data-text="${esc(q.title || '')}">↗ Share</button></div>`)).join('');
                return wrap(body, extra);
            }
            case 'social': {
                const all = [...((extraFeeds && extraFeeds[A]) || []), ...(th.feeds[A] || [])].map(it => { const o = asObj(it, ['by', 'text']); o.by = slug(o.by || o.who || owner.id) || owner.id; return o; });
                const posts = items.map(it => { const o = asObj(it, ['by', 'text']); o.by = slug(o.by || o.who || owner.id) || owner.id; return o; });
                const people = socialPeople(owner); const pIdx = new Map(people.map((c, i) => [c.id, i]));
                const profGo = id => id === owner.id ? `${A}-me` : pIdx.has(id) ? `${A}-u-${pIdx.get(id)}` : '';
                const likesOf = (p, i) => p.likes != null ? Number(p.likes) || 0 : 12 + Math.floor(seeded((p.text || '') + i)() * 4000);
                const likesTerm = T('social', 'likes', 'likes');
                const postHtml = (p, i) => { const c = getCharPublic(p.by); const likes = likesOf(p, i); const coms = (p.comments || []).map(x => asObj(x, ['by', 'text'])); const go = c.virtual ? '' : profGo(c.id);
                    return `<div class="qs-post"><div class="qs-head"${go ? ` data-go="${esc(go)}"` : ''}>${ava(c, 'qt-li-ava')}<div class="qs-who"><b>${esc(c.handle)}</b><small>${esc(p.time || (p.day ? 'Day ' + p.day : AGO[(i + 1) % AGO.length]))}</small></div><span class="qs-dots">···</span></div>
            <div class="qs-media${p.img ? '' : ' is-text'}" style="position:relative;${imgStyle(p.img, (p.text || '') + i, p.by)}" data-act="dbl">${p.img ? '' : `<span>${esc(applyEmoji(p.text || '', rnd))}</span>`}<div class="qs-heart">❤️</div></div>
            <div class="qs-acts"><span data-act="like" data-n="${likes}">♡</span><span data-act="comments">💬</span><span ${shareAttr} data-text="${esc(p.text || '')}">↗</span><span class="qs-save">🔖</span></div>
            <div class="qs-likes" data-likes data-likes-label="${esc(likesTerm)}">${likes.toLocaleString()} ${esc(likesTerm)}</div>${p.img ? `<div class="qs-cap"><b>${esc(c.handle)}</b> ${esc(applyEmoji(p.text || '', rnd))}</div>` : ''}
            ${coms.length ? `<div class="qs-more" data-act="comments">View all ${coms.length} ${esc(T('social', 'comments', 'comments'))}</div><div class="qs-comments">${coms.map(x => `<div><b>${esc(getCharPublic(x.by).handle)}</b> ${esc(applyEmoji(x.text || '', rnd))}</div>`).join('')}</div>` : ''}</div>`; };
                const tile = (p, i) => `<div class="qs-tile${p.img ? '' : ' is-text'}" style="${imgStyle(p.img, (p.text || '') + i, p.by)}" ${p.img ? `data-act="view" data-src="${esc(photoUrl(p.img, p.by))}" data-cap="${esc(p.text || '')}"` : ''}>${p.img ? '' : `<span>${esc(String(p.text || '').slice(0, 60))}</span>`}</div>`;
                const profile = (c, id) => { const mine = all.filter(p => p.by === c.id).reverse(); const r = seeded(c.id + 'fol'); const fol = c.id === owner.id ? 80 + Math.floor(r() * 900) : 40 + Math.floor(r() * 20000);
                    const rel = c.id === owner.id ? '' : (REL_LABEL[(owner.rel || {})[c.id]] || (owner.rel || {})[c.id] || (c.networks ? Object.keys(c.networks).filter(n => (owner.networks || {})[n]).map(n => ((story.networks || []).find(x => x.id === n) || {}).name || n).join(', ') : ''));
                    return `<div class="qt-screen qx qx-social" data-screen="${esc(id)}" data-app="${esc(A)}"${variant ? ` data-variant="${esc(variant)}"` : ''} style="${accent}"><div class="qt-appbar glass"><span data-go="back">‹</span><b>${esc(c.handle)}</b></div><div class="qt-pane" style="padding:0"><div class="qa">
              <div class="qs-prof"><div class="qs-prof-top">${ava(c, 'qs-prof-ava')}<div class="qs-stats"><div><b>${mine.length}</b><small>${esc(T('social', 'posts', 'posts'))}</small></div><div><b>${fol.toLocaleString()}</b><small>${esc(T('social', 'followers', 'followers'))}</small></div><div><b>${(20 + Math.floor(r() * 700)).toLocaleString()}</b><small>${esc(T('social', 'following', 'following'))}</small></div></div></div>
              <div class="qs-prof-name">${esc(c.name)}</div>${rel ? `<div class="qs-prof-rel">${esc(rel)}</div>` : ''}${(c.id === owner.id ? (c.publicBio || c.bio) : c.publicBio) ? `<div class="qs-prof-bio">${esc(c.id === owner.id ? (c.publicBio || c.bio) : c.publicBio)}</div>` : ''}
              ${c.id !== owner.id && ctx.interactive ? `<div class="qs-prof-btns"><button class="qs-btn is-on" data-act="like" data-n="0">${esc(T('social', 'follow', 'Follow'))}</button><button class="qs-btn" data-act="newchat" data-cid="${esc(c.id)}">Message</button></div>` : ''}</div>
              <div class="qs-grid">${mine.map(tile).join('') || '<div class="qt-hint" style="grid-column:1/-1">No posts yet.</div>'}</div></div></div></div>`; };
                const body = `<div class="qa"><div class="qs-top"><span class="qs-brand">${esc(app.label)}</span><span class="qs-top-ic">♡ ✉</span></div>
          <div class="qa-tabs qs-tabs"><span class="qa-tab is-on" data-tab="${esc(A)}-feed">${esc(T('social', 'feed', 'Feed'))}</span><span class="qa-tab" data-tab="${esc(A)}-ppl">${esc(T('social', 'people', 'People'))} · ${people.length}</span><span class="qa-tab" data-go="${esc(A)}-me">Me</span></div>
          <div class="qa-tabpane is-on" data-pane="${esc(A)}-feed">
          <div class="qs-stories"><div class="qs-story" data-go="${esc(A)}-me">${ava(owner, 'qt-li-ava')}${esc(T('social', 'story', 'Your story'))}</div>${people.slice(0, 12).map(c => `<div class="qs-story" data-go="${esc(profGo(c.id))}">${ava(c, 'qt-li-ava')}${esc(String(c.handle).slice(0, 9))}</div>`).join('')}</div>
          ${ctx.interactive ? `<div class="qs-compose">${ava(owner, 'qt-li-ava')}<input data-compose="${esc(A)}" placeholder="What's this post about? ${ctx.picturesOn ? '(a photo is made for it)' : ''}"><button class="qs-attach" data-act="postattach" data-app="${esc(A)}" title="Post one of your photos with this caption, exactly as written (no AI)">📎</button><button class="qt-send" data-act="post" data-app="${esc(A)}">➤</button></div>` : ''}
          ${posts.length ? posts.map(postHtml).join('') : hint(esc(T('social', 'empty', 'Your feed is quiet.')))}</div>
          <div class="qa-tabpane" data-pane="${esc(A)}-ppl">${people.length > 6 ? search('Search people') : ''}${people.map(c => `<div class="qs-person" data-fitem data-go="${esc(profGo(c.id))}">${ava(c, 'qt-li-ava')}<div><b>${esc(c.handle)}</b><small>${esc(c.name)}${(owner.rel || {})[c.id] ? ' · ' + esc(REL_LABEL[owner.rel[c.id]] || owner.rel[c.id]) : ''}</small></div><span class="qs-btn">View</span></div>`).join('') || hint('No one yet. People in their networks, and anyone whose number they have, show up here.')}</div></div>`;
                extra = profile(owner, `${A}-me`) + people.map((c, i) => profile(c, `${A}-u-${i}`)).join('');
                return wrap(body, extra);
            }
            case 'forum': {
                const raw = [...((extraFeeds && extraFeeds[A]) || []), ...(th.feeds[A] || [])].map(it => asObj(it, ['title', 'body'])).filter(p => p.title);
                const posts = raw.slice().reverse();
                const boards = [...(story.forumBoards || [])]; posts.forEach(p => { if (p.community && !boards.some(b => b.name.toLowerCase() === String(p.community).toLowerCase())) boards.push({ name: String(p.community) }); });
                const st = (ctx.appState || {})[A] || {}; const favs = new Set(forumFavsFor(owner, boards, st));
                const who = x => { const c = x && getCharPublicKnown(x); return c ? c.handle : (x || 'anon'); };
                const votes = (p, i) => p.votes != null ? Number(p.votes) || 0 : 1 + Math.floor(seeded((p.title || '') + i)() * 400);
                const bIcon = b => (boards.find(x => x.name === b) || {}).icon || '◉';
                const row = (p, i) => `<div class="qf-post" data-fitem data-tag="${esc(p.community || '')}" data-go="${esc(A)}-t-${i}"><div class="qf-vote"><span data-act="vote" data-n="${votes(p, i)}">▲</span><b>${votes(p, i).toLocaleString()}</b><span class="qf-down">▼</span></div><div class="qf-main"><div class="qf-meta"><span class="qf-board">${esc(bIcon(p.community))} ${esc(p.community || 'general')}</span> · ${esc(who(p.by))} · ${esc(p.time || (p.day ? 'Day ' + p.day : AGO[(i + 2) % AGO.length]))}</div><div class="qf-title">${p.flair ? `<span class="qf-flair">${esc(p.flair)}</span>` : ''}${esc(p.title)}</div>${p.body ? `<div class="qf-snip">${esc(String(p.body).slice(0, 140))}</div>` : ''}<div class="qf-foot">💬 ${(p.comments || []).length} · ↗ Share</div></div></div>`;
                const idx = new Map(posts.map((p, i) => [p, i]));
                const home = posts.filter(p => favs.has(p.community));
                const pop = posts.slice().sort((a, b) => votes(b, idx.get(b)) - votes(a, idx.get(a)));
                const fHome = T('forum', 'home', 'Home'), fPop = T('forum', 'popular', 'Popular'), fBoards = T('forum', 'boards', 'Boards'), fThreads = T('forum', 'threads', 'threads'), fNew = T('forum', 'newThreads', 'New threads'), fComs = T('forum', 'comments', 'comments');
                const fBoardsLow = fBoards.toLowerCase();
                const refresh = ctx.interactive ? `<button class="qf-new" data-act="refreshfeed" data-app="${esc(A)}" data-kind="forum">↻ ${esc(fNew)}</button>` : '';
                const body = `<div class="qa"><div class="qf-top"><small>${favs.size ? `Following ${favs.size} ${esc(favs.size === 1 && fBoards === 'Boards' ? 'board' : fBoardsLow)}` : `${boards.length} ${esc(fBoardsLow)}`}</small>${refresh}</div>
          <div class="qa-tabs"><span class="qa-tab is-on" data-tab="${esc(A)}-home">${esc(fHome)}</span><span class="qa-tab" data-tab="${esc(A)}-pop">${esc(fPop)}</span><span class="qa-tab" data-tab="${esc(A)}-boards">${esc(fBoards)} · ${boards.length}</span></div>
          <div class="qa-tabpane is-on" data-pane="${esc(A)}-home">${favs.size ? `<div class="qf-favs">${[...favs].map(b => `<span data-go="${esc(A)}-b-${boards.findIndex(x => x.name === b)}">${esc(bIcon(b))} ${esc(b)}</span>`).join('')}</div>` : ''}${(home.length ? home : posts).map(p => row(p, idx.get(p))).join('') || hint(esc(`No ${fThreads} yet.` + (ctx.interactive ? ` Tap ↻ ${fNew}.` : '')))}</div>
          <div class="qa-tabpane" data-pane="${esc(A)}-pop">${pop.length > 4 ? search(`Search ${fThreads}`) : ''}${pop.map(p => row(p, idx.get(p))).join('') || hint('Nothing popular yet.')}</div>
          <div class="qa-tabpane" data-pane="${esc(A)}-boards">${boards.map((b, i) => `<div class="qf-boardrow" data-go="${esc(A)}-b-${i}"><span class="qf-bic">${esc(b.icon || '◉')}</span><div><b>${esc(b.name)}</b><small>${esc(b.about || '')} · ${posts.filter(p => p.community === b.name).length} ${esc(fThreads)}</small></div><span class="qf-star${favs.has(b.name) ? ' is-on' : ''}" data-act="favboard" data-board="${esc(b.name)}" title="Follow">${favs.has(b.name) ? '★' : '☆'}</span></div>`).join('') || hint(esc(`No ${fBoardsLow} yet.`))}</div></div>`;
                extra = posts.map((p, i) => detailScreen(`${A}-t-${i}`, p.community || app.label, `<div class="qf-thread"><div class="qf-meta"><span class="qf-board">${esc(bIcon(p.community))} ${esc(p.community || 'general')}</span> · ${esc(who(p.by))}</div><h3>${esc(p.title)}</h3><div class="qa-body">${esc(p.body || '')}</div><div class="qf-acts"><span data-act="vote" data-n="${votes(p, i)}">▲ ${votes(p, i).toLocaleString()}</span><span>💬 ${(p.comments || []).length} ${esc(fComs)}</span><span ${shareAttr} data-text="${esc(p.title)}">↗ Share</span></div>
              <div class="qf-comments">${(p.comments || []).map((c0, k) => { const c = asObj(c0, ['by', 'text']); return `<div class="qf-com"><div class="qf-meta"><b>${esc(who(c.by))}</b> · ${esc(c.votes != null ? c.votes + ' pts' : (3 + ((k * 7) % 40)) + ' pts')}</div><div>${esc(c.text || '')}</div></div>`; }).join('') || hint(esc(`No ${fComs} yet.`))}</div></div>`)).join('')
                    + boards.map((b, bi) => detailScreen(`${A}-b-${bi}`, b.name, `<div class="qf-bhead"><span class="qf-bic">${esc(b.icon || '◉')}</span><div><b>${esc(b.name)}</b><small>${esc(b.about || '')}</small></div><span class="qf-star${favs.has(b.name) ? ' is-on' : ''}" data-act="favboard" data-board="${esc(b.name)}">${favs.has(b.name) ? '★' : '☆'}</span></div>${posts.map((p, i) => p.community === b.name ? row(p, i) : '').join('') || hint(esc(`No ${fThreads} here yet.`))}`)).join('');
                return wrap(body, extra);
            }
            case 'mail': {
                const ms = items.map(it => { const o = asObj(it, ['subject', 'body']); o.from = o.from || o.by || 'notification'; o.subject = o.subject || o.title || '(no subject)'; return o; });
                const isNl = m => /newsletter|digest|weekly|bulletin/i.test((m.kind || '') + ' ' + (m.tag || ''));
                const row = (m, i) => { const c = getCharPublic(m.from); return `<div class="qa-item qm-row${i < fresh ? ' is-unread' : ''}" data-fitem data-go="${esc(A)}-${i}">${ava(c, 'qt-li-ava')}<div class="qa-main"><div class="qa-title">${isNew(i)}<b>${esc(c.name || m.from)}</b></div><div class="qa-sub" style="font-weight:600">${esc(m.subject)}</div><div class="qa-snip">${esc(String(m.body || '').slice(0, 90))}</div></div><small class="qa-sub">${esc(m.time || AGO[(i + 1) % AGO.length])}</small></div>`; };
                const inbox = ms.map((m, i) => [m, i]).filter(([m]) => !isNl(m)), nls = ms.map((m, i) => [m, i]).filter(([m]) => isNl(m));
                const body = `<div class="qa"><div class="qa-hero"><h2>${esc(app.label)}</h2><small>${ms.length} messages${fresh ? ` · ${fresh} unread` : ''}</small></div>
          <div class="qa-tabs"><span class="qa-tab is-on" data-tab="${esc(A)}-in">${esc(T('mail', 'inbox', 'Inbox'))}</span><span class="qa-tab" data-tab="${esc(A)}-nl">${esc(T('mail', 'newsletters', 'Newsletters'))}${nls.length ? ' · ' + nls.length : ''}</span></div>
          <div class="qa-tabpane is-on" data-pane="${esc(A)}-in">${ms.length > 3 ? search('Search mail') : ''}<div class="qa-list">${inbox.length ? inbox.map(([m, i]) => row(m, i)).join('') : hint(esc(T('mail', 'empty', 'Inbox zero.')))}</div></div>
          <div class="qa-tabpane" data-pane="${esc(A)}-nl"><div class="qa-list">${nls.length ? nls.map(([m, i]) => row(m, i)).join('') : hint('No newsletters.')}</div></div></div>`;
                extra = ms.map((m, i) => { const c = getCharPublic(m.from); return detailScreen(`${A}-${i}`, app.label, `<div class="qa-detail"><h3>${esc(m.subject)}</h3><div class="qa-row" style="display:flex;gap:8px;align-items:center">${ava(c, 'qt-li-ava')}<div><b>${esc(c.name || m.from)}</b><div class="qa-sub">to ${esc(owner.handle)} · ${esc(m.time || AGO[(i + 1) % AGO.length])}</div></div></div><div class="qa-body" style="white-space:pre-wrap">${esc(m.body || '')}</div><button class="qa-btn is-ghost" ${shareAttr} data-text="${esc(m.subject)}">↗ ${esc(T('mail', 'forward', 'Forward'))}</button></div>`); }).join('');
                return wrap(body, extra);
            }
            case 'browser': {
                const ss = items.map(it => { const o = asObj(it, ['q', 'answer']); return o; });
                const tld = (CUR_THEME && CUR_THEME.tld) || '.com';
                const body = `<div class="qa"><div class="qbr-logo">${esc(app.icon || '🌐')} <b>${esc(app.label)}</b></div><div class="qa-search">🔎<input data-search="${esc(A)}" placeholder="${esc(T('browser', 'placeholder', 'Search or type URL'))}"></div><div data-results="${esc(A)}"></div>
          ${ss.length ? `<div class="qbr-tiles">${ss.slice(0, 8).map((x, i) => `<div class="qbr-tile" data-go="${esc(A)}-${i}"><span>${esc(String(x.q || '?').trim().charAt(0).toUpperCase())}</span><small>${esc(String(x.q || '').slice(0, 14))}</small></div>`).join('')}</div>` : ''}
          <small class="qt-sub" style="margin:6px 10px 4px">${esc(T('browser', 'recent', 'Recent searches'))}</small><div class="qb-chiprow">${ss.map((s, i) => `<span data-go="${esc(A)}-${i}">🕘 ${esc(s.q || '')}</span>`).join('') || '<span>No history</span>'}</div></div>`;
                extra = ss.map((s, i) => { const res = (s.results && s.results.length ? s.results : [{ title: s.q, snippet: s.answer || 'No cached result.' }]).map(r => asObj(r, ['title', 'snippet']));
                    return detailScreen(`${A}-${i}`, s.q || 'Search', `<div class="qa-search">🔎<input value="${esc(s.q || '')}" data-search="${esc(A)}"></div>${s.answer && s.results ? `<div class="qb-result is-answer"><div>${esc(s.answer)}</div></div>` : ''}${res.map(r => `<div class="qb-result"><small>${esc(r.url || ('www.' + slug(r.title || 'result').slice(0, 18) + tld))}</small><b>${esc(r.title || '')}</b><div>${esc(r.snippet || '')}</div></div>`).join('')}`); }).join('');
                return wrap(body, extra);
            }
            case 'notes': {
                const ns = items.map(it => { const o = asObj(it, ['title', 'body']); if (!o.body && o.title && o.title.length > 28) { o.body = o.title; o.title = o.title.slice(0, 26) + '…'; } return o; });
                const body = `<div class="qa"><div class="qa-hero"><h2>${esc(app.label)}</h2><small>${ns.length} notes</small></div>${ctx.interactive ? `<div class="qa-list"><button class="qa-btn is-ghost" data-act="newnote" data-app="${esc(A)}">＋ ${esc(T('notes', 'newNote', 'New note'))}</button></div>` : ''}${ns.length > 3 ? search('Search notes') : ''}<div class="qn-grid">${ns.map((n, i) => `<div class="qn-card" data-fitem data-go="${esc(A)}-${i}"><b>${esc(n.title || 'Note')}</b>${esc(String(n.body || '').slice(0, 90))}</div>`).join('') || hint(esc(T('notes', 'empty', 'No notes.')))}</div></div>`;
                extra = ns.map((n, i) => detailScreen(`${A}-${i}`, n.title || 'Note', `<div style="padding:8px"><div class="qn-edit" ${ctx.interactive ? `contenteditable="true" data-note="${esc(A)}" data-idx="${i}" data-key="${hash32((n.title || '') + '|' + (n.body || ''))}" data-title="${esc(n.title || '')}"` : ''}>${esc(n.body || n.title || '')}</div></div>`)).join('');
                return wrap(body, extra);
            }
            case 'weather': { // v4.32: one shared forecast for every phone, built without an AI call
                const W = story.weather || {}; const wk = W.week || []; const td = wk.find(d => d.today) || null;
                const ICON = { sunny: '☀️', partly: '⛅', cloudy: '☁️', fog: '🌫️', windy: '🌬️', drizzle: '🌦️', rain: '🌧️', storm: '⛈️', snow: '🌨️', sleet: '🌨️', hail: '🧊', heat: '🥵', cold: '🥶' };
                const LABEL = { sunny: 'Sunny', partly: 'Partly cloudy', cloudy: 'Cloudy', fog: 'Foggy', windy: 'Windy', drizzle: 'Drizzle', rain: 'Rain', storm: 'Thunderstorms', snow: 'Snow', sleet: 'Sleet', hail: 'Hail', heat: 'Hot', cold: 'Bitter cold' };
                const T = f => f == null ? '–' : W.units === 'C' ? Math.round((f - 32) * 5 / 9) + '°' : Math.round(f) + '°';
                if (!W.today || !td || !td.cond) { const body = `<div class="qw qw-none"><div class="qw-hero"><div class="qw-big">🗓️</div><div class="qw-cond">No story date yet</div><small>Set when the story starts to see the weather and the week ahead.</small>${ctx.interactive ? '<button class="qw-btn" data-act="setaction" data-a="setstart">Set the start date</button>' : ''}</div></div>`; return wrap(body); }
                const dd = W.today.slice(5).replace('-', '/');
                const wxIcon = k => Object.prototype.hasOwnProperty.call(ICON, k) ? ICON[k] : '';
                const wxLabel = (k, fb) => Object.prototype.hasOwnProperty.call(LABEL, k) ? LABEL[k] : fb;
                const body = `<div class="qw qw-${esc(String(td.cond || '').replace(/[^a-z0-9_-]/gi, ''))}"><div class="qw-fx"><i></i><i></i><i></i></div><div class="qw-hero">
                    <div class="qw-place">${esc(W.location || 'Current location')}</div>
                    <div class="qw-temp">${T(td.now != null ? td.now : td.hi)}</div>
                    <div class="qw-cond">${esc(wxIcon(td.cond))} ${esc(wxLabel(td.cond, td.cond))}</div>
                    <div class="qw-hilo">H ${T(td.hi)} · L ${T(td.lo)}</div>
                    <div class="qw-date">${esc(td.day)} · ${esc(dd)}${W.time ? ' · ' + esc(W.time) : ''}</div></div>
                  ${[['This week', wk], ['Next week', W.next || []]].filter(([, l]) => l.length && l.some(d => d.cond)).map(([title, list]) => `<div class="qw-week glass"><div class="qw-wtitle">${title}</div>${list.map(d => `<div class="qw-day${d.today ? ' is-today' : ''}${d.past ? ' is-past' : ''}"><b>${esc(d.today ? 'Today' : d.day.slice(0, 3))}</b><span class="qw-ic">${esc(wxIcon(d.cond) || '·')}</span><small>${esc(wxLabel(d.cond, ''))}</small><span class="qw-t"><b>${T(d.hi)}</b> ${T(d.lo)}</span></div>`).join('')}</div>`).join('')}
                  ${W.climate ? `<div class="qw-foot">${esc(W.climate)} climate</div>` : ''}</div>`;
                return wrap(body);
            }
            case 'calendar': { // v4.35: the world's public calendar, plus this phone owner's app bookings
                const ck = story.clock || {};
                const today = String(ck.date || '');
                const todayDay = Number(ck.day) || 0;
                const bookingDate = b => {
                    if (b.date && /^\d{4}-\d{2}-\d{2}$/.test(String(b.date))) return String(b.date);
                    const bd = Number(b.day) || 0;
                    if (bd && today && todayDay && /^\d{4}-\d{2}-\d{2}$/.test(today)) {
                        const dt = new Date(today + 'T12:00:00Z');
                        if (!isNaN(dt)) { dt.setUTCDate(dt.getUTCDate() + (bd - todayDay)); return dt.toISOString().slice(0, 10); }
                    }
                    return bd ? `Day ${bd}` : '';
                };
                const bookings = (Array.isArray(story.appSchedule) ? story.appSchedule : [])
                    .filter(b => b && b.owner === owner.id && b.status !== 'cancelled')
                    .map(b => ({
                        date: bookingDate(b),
                        _day: Number(b.day) || 0,
                        title: String(b.title || 'Booking'),
                        body: [b.time || '', b.appId ? String(b.appId).replace(/^x-/, '') : ''].filter(Boolean).join(' · '),
                        kind: 'booking',
                    }));
                const evs = [...items.map(it => asObj(it, ['title', 'body'])), ...bookings].filter(e => e.date || e.title).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
                const lab = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); if (!m) return { wd: '', dd: d || '?', mo: '' }; const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); dt.setUTCFullYear(+m[1]); return { wd: weekdayLabel((dt.getUTCDay() + 6) % 7, CUR_THEME), dd: String(+m[3]), mo: monthLabel(+m[2] - 1, CUR_THEME, { short: true }) }; };
                const isPastEv = e => (/^\d{4}-\d{2}-\d{2}$/.test(String(e.date || '')) && today) ? e.date < today : !!(e._day && todayDay && e._day < todayDay);
                const up = evs.filter(e => !isPastEv(e)); const past = evs.filter(isPastEv).slice(-3);
                const ICO = { holiday: '🎉', sports: '🏟️', school: '🎓', work: '💼', local: '📍', culture: '🎭', deadline: '⏰', booking: '📌' };
                const row = (e, i, old) => { const L = lab(e.date); const ic = Object.prototype.hasOwnProperty.call(ICO, e.kind) ? ICO[e.kind] : '•'; return `<div class="qc-row${old ? ' is-past' : ''}${e.date === today ? ' is-today' : ''}"><div class="qc-date"><small>${esc(L.wd)}</small><b>${esc(L.dd)}</b><small>${esc(L.mo)}</small></div><div class="qc-main"><b>${ic} ${esc(e.title || '')}</b>${e.body ? `<small>${esc(e.body)}</small>` : ''}</div>${i < fresh && !old ? '<span class="qa-chip is-new">new</span>' : ''}</div>`; };
                const tl = lab(today);
                const body = `<div class="qa qc"><div class="qc-hero"><div><small>${esc(tl.wd)}</small><h2>${esc(tl.mo)} ${esc(tl.dd)}</h2></div><small>${up.length} ${esc(T('calendar', 'upcoming', 'coming up'))}</small></div>
                  <div class="qa-list">${up.length ? up.map((e, i) => row(e, i, false)).join('') : hint('Nothing on the calendar yet. Public dates arrive on the schedule you set in the Extensions panel (Shared feeds).')}
                  ${past.length ? `<div class="qc-sep">${esc(T('calendar', 'earlier', 'Earlier'))}</div>${past.map((e, i) => row(e, i, true)).join('')}` : ''}</div></div>`;
                return wrap(body);
            }
            case 'camera': { // the owner's own camera: the shutter asks the phone AI what they would photograph right now
                const galleryId = (APPS.find(a => a.type === 'gallery') || { id: 'gallery' }).id;
                const shots = ((extraFeeds && extraFeeds[A]) || []).filter(x => x && typeof x === 'object' && x.img).slice().reverse();
                const last = shots[0];
                const view = last ? `<div class="qc-view" style="${imgStyle(last.img, last.caption || 'shot', owner.id)}" data-act="view" data-src="${esc(photoUrl(last.img, owner.id))}" data-cap="${esc([last.caption, last.stamp].filter(Boolean).join(' · '))}"></div>` : `<div class="qc-view qc-empty"><span>${ctx.interactive ? 'Point and shoot.<br><small>' + esc(owner.name) + ' decides what to photograph.</small>' : 'Open the pop-out phone to take photos.'}</span></div>`;
                const galleryLbl = CUR_APP_LABEL ? CUR_APP_LABEL(galleryId, 'Photos') : 'Photos';
                const body = `<div class="qc"><div class="qc-top"><span>⚡ Auto</span><span>HDR</span><span>◔ 3s</span></div>${view.replace('class="qc-view', 'class="qc-grid-on qc-view')}
          <div class="qc-modes"><span>TIME-LAPSE</span><span>VIDEO</span><span class="is-on">PHOTO</span><span>PORTRAIT</span><span>PANO</span></div>
          ${ctx.interactive ? `<input class="qc-hint" data-camhint placeholder="Optional: what to shoot (or let ${esc(owner.name)} decide)">` : ''}
          <div class="qc-bar"><div class="qc-thumb" data-go="${esc(galleryId)}" title="${esc(galleryLbl)}" ${last ? `style="${imgStyle(last.img, 'thumb', owner.id)}"` : ''}>${last ? '' : '🖼️'}</div>${ctx.interactive ? '<button class="qc-shutter" data-act="snap" title="Take a photo"></button>' : '<div class="qc-shutter is-off"></div>'}<div class="qc-photos" data-go="${esc(galleryId)}" title="Open ${esc(galleryLbl)}">🖼️<small>${esc(galleryLbl)}${shots.length ? ' · ' + shots.length : ''}</small></div></div></div>`;
                return wrap(body);
            }
            case 'gallery': {
                if (Array.isArray(ctx.photoRoll)) { // photos this character took, received, posted or saved, grouped by story day
                    const roll = [...ctx.photoRoll, ...items.map(it => Object.assign({ tag: 'Saved', where: [] }, asObj(it, ['img', 'caption'])))];
                    const groups = []; roll.forEach(p => { const k = p.stamp || (p.tag === 'Saved' ? 'Saved' : 'Earlier'); let g = groups.find(x => x.k === k); if (!g) groups.push(g = { k, list: [] }); g.list.push(p); });
                    const TAGI = { Taken: '📷', Received: '📥', Posted: '🌐', Saved: '🗂' };
                    let auto = !!ctx.openPhoto;
                    const cell = (p, i) => `<div class="qg-cell" ${auto && p.img === ctx.openPhoto ? (auto = false, 'data-autoview="1" ') : ''}style="${imgStyle(p.img, (p.caption || '') + i, p.by || (th.owner && th.owner.id))}" data-act="view" data-src="${esc(p.img ? photoUrl(p.img, p.by || (th.owner && th.owner.id)) : '')}" data-cap="${esc([p.caption, p.tag, (p.where || []).length ? 'in ' + p.where.join(', ') : '', p.stamp].filter(Boolean).join(' · '))}">${p.img ? '' : esc(p.caption || '')}<span class="qg-tag" title="${esc(p.tag || '')}">${TAGI[p.tag] || ''}</span></div>`;
                    let n = 0;
                    const albums = ['Taken', 'Received', 'Posted', 'Saved'].map(t => ({ t, list: roll.filter(p => p.tag === t) })).filter(a => a.list.length);
                    let m2 = 0;
                    const gLib = T('gallery', 'library', 'Library'), gAlb = T('gallery', 'albums', 'Albums'), gEmp = T('gallery', 'empty', 'No photos yet.');
                    const body = `<div class="qa"><div class="qa-hero"><h2>${esc(app.label)}</h2><small>${roll.length} photos</small></div><div class="qa-tabs"><span class="qa-tab is-on" data-tab="${esc(A)}-lib">${esc(gLib)}</span><span class="qa-tab" data-tab="${esc(A)}-alb">${esc(gAlb)}</span></div>
          <div class="qa-tabpane is-on" data-pane="${esc(A)}-lib">${groups.map(g => `<div class="qg-day">${esc(g.k)}</div><div class="qg-grid">${g.list.map(p => cell(p, n++)).join('')}</div>`).join('') || hint(esc(gEmp))}</div>
          <div class="qa-tabpane" data-pane="${esc(A)}-alb"><div class="qg-albums">${albums.map(a => `<div class="qg-album" data-act="album" data-album="${esc(a.t)}"><div class="qg-cover" style="${imgStyle(a.list[0].img, a.t, a.list[0].by || owner.id)}"></div><b>${TAGI[a.t]} ${esc(a.t)}</b><small>${a.list.length}</small></div>`).join('') || hint('No albums yet.')}</div>${albums.map(a => `<div class="qg-albsec" data-albsec="${esc(a.t)}"><div class="qg-albhead"><span class="qg-back" data-act="albback">‹ ${esc(gAlb)}</span><b>${TAGI[a.t]} ${esc(a.t)}</b><small>${a.list.length}</small></div><div class="qg-grid">${a.list.map(p => cell(p, m2++)).join('')}</div></div>`).join('')}</div></div>`;
                    return wrap(body);
                }
                const pics = [...socials.map(t => ({ img: t, caption: String(t).replace(/[-_]+/g, ' ') })), ...items.map(it => asObj(it, ['img', 'caption']))];
                const body = `<div class="qa"><div class="qa-hero"><h2>${esc(app.label)}</h2><small>Recents · ${pics.length}</small></div><div class="qg-grid">${pics.map((p, i) => `<div class="qg-cell" style="${imgStyle(p.img, (p.caption || '') + i, th.owner && th.owner.id)}" data-act="view" data-src="${esc(p.img ? photoUrl(p.img, th.owner && th.owner.id) : '')}" data-cap="${esc(p.caption || '')}">${p.img ? '' : esc(p.caption || '')}</div>`).join('') || hint(esc(T('gallery', 'empty', 'No photos yet.')))}</div></div>`;
                return wrap(body);
            }
            case 'login': {
                const work = app.portal || owner.work || W.defaultWork;
                const ns = items.map(it => asObj(it, ['title', 'body']));
                const body = `<div class="qt-card glass qt-work" style="margin:8px"><div class="qt-work-form"><div class="qt-lock">🔐</div><div class="qt-work-name">${esc(work)}</div><div class="qt-field">${esc(owner.handle)}</div><div class="qt-field">••••••••••</div><button class="qt-signin" data-act="signin">${esc(T('work', 'signIn', 'Sign in'))}</button></div>
        <div class="qw-dash"><div class="qt-work-name">✔ ${esc(work)}</div><div class="qw-kpis"><div class="qw-kpi"><b>${ns.length}</b>${esc(T('work', 'notices', 'Notices'))}</div><div class="qw-kpi"><b>${1 + Math.floor(rnd() * 5)}</b>${esc(T('work', 'tasks', 'Tasks'))}</div><div class="qw-kpi"><b>${['Lv.2', 'Lv.3', 'Lv.4', 'Lv.5'][Math.floor(rnd() * 4)]}</b>${esc(T('work', 'clearance', 'Clearance'))}</div></div>
        ${ns.length ? ns.map((n, i) => `<div class="qw-row" data-act="expand">📄 ${esc(n.title || n.text || '')}<i class="${i < fresh ? '' : 'is-low'}">${i < fresh ? 'NEW' : 'READ'}</i></div><div class="qw-open">${esc(n.body || 'Classified attachment. Access logged.')}</div>`).join('') : `<div class="qt-notice">${esc(T('work', 'empty', 'No new notices.'))}</div>`}</div></div>`;
                return wrap(body);
            }
            case 'phone': {
                const calls = [];
                (ctx.history || []).forEach(s => (s.lines || []).forEach(l => { if (/^📞/.test(l.text)) calls.push({ who: s.members.find(m => m !== owner.id), text: l.text, time: l.time }); }));
                th.messages.forEach(m => { if (m.kind === 'event' && m.ev === 'CALL') calls.push({ who: m.other.id, text: m.state, time: m.time }); });
                const rows = calls.reverse().slice(0, 25).map(c => { const ch = charById(c.who || 'unknown'); const miss = /miss|declin/.test(c.text);
                    return `<div class="qp-row">${ava(ch, 'qt-li-ava')}<div><span class="${miss ? 'is-miss' : ''}">${esc(dmTitle(owner, ch))}</span><small>${esc(/voicemail/.test(c.text) ? '📼 voicemail' : miss ? '↙ missed' : /outgoing/.test(c.text) ? '↗ outgoing' : '↙ incoming')} · ${esc(c.time || '')}</small></div><span class="qp-call" data-act="dial" data-cid="${esc(ch.id)}" data-name="${esc(dmTitle(owner, ch))}" data-ava="${esc(avatarUrl(ch))}">📞</span></div>`; }).join('');
                const people = buildContacts(th, []);
                const vms = rows ? calls.filter(c => /voicemail/.test(c.text)) : [];
                const body = `<div class="qa"><div class="qa-tabs" style="padding-top:8px"><span class="qa-tab is-on" data-tab="${esc(A)}-rec">${esc(T('phone', 'recents', 'Recents'))}</span><span class="qa-tab" data-tab="${esc(A)}-con">${esc(CUR_APP_LABEL ? CUR_APP_LABEL('contacts', 'Contacts') : 'Contacts')}</span><span class="qa-tab" data-tab="${esc(A)}-pad">${esc(T('phone', 'keypad', 'Keypad'))}</span><span class="qa-tab" data-tab="${esc(A)}-vm">${esc(T('phone', 'voicemail', 'Voicemail'))}${vms.length ? ' · ' + vms.length : ''}</span></div>
          <div class="qa-tabpane is-on" data-pane="${esc(A)}-rec">${rows || hint('No recent calls.')}</div>
          <div class="qa-tabpane" data-pane="${esc(A)}-con">${people.length > 5 ? search('Search') : ''}${people.map(x => `<div class="qp-row" data-fitem>${ava(x.c, 'qt-li-ava')}<div><span>${esc(x.name)}</span><small>${esc(x.rel || x.c.name)}</small></div><span class="qp-call" data-act="dial" data-cid="${esc(x.c.id)}" data-name="${esc(x.name)}" data-ava="${esc(avatarUrl(x.c))}">📞</span></div>`).join('') || hint('No contacts.')}</div>
          <div class="qa-tabpane" data-pane="${esc(A)}-vm">${vms.map(c => { const ch = charById(c.who || 'unknown'); return `<div class="qp-row">${ava(ch, 'qt-li-ava')}<div><span>${esc(dmTitle(owner, ch))}</span><small>📼 ${esc(c.time || '')}</small></div><span class="qp-call" data-act="dial" data-cid="${esc(ch.id)}" data-name="${esc(dmTitle(owner, ch))}" data-ava="${esc(avatarUrl(ch))}">📞</span></div>`; }).join('') || hint('No voicemail.')}</div>
          <div class="qa-tabpane" data-pane="${esc(A)}-pad"><div class="qp-num" data-num></div><div class="qp-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '*', 0, '#'].map(k => `<div class="qp-key" data-act="key" data-k="${k}">${k}</div>`).join('')}</div><div style="text-align:center"><button class="qt-btn qt-btn--green" style="width:48px;height:48px" data-act="dial" data-name="Unknown number" data-ava="">✆</button></div></div></div>`;
                return wrap(body);
            }
            case 'settings': {
                return wrap(renderSettingsApp({ owner, avatarHtml: ava(owner, 'qt-li-ava'), model: ctx.settingsModel, carrier: (CUR_THEME && CUR_THEME.carrier) || W.networkName }));
            }
            default: {
                const body = items.length ? items.map((n, i) => { const o = asObj(n, ['title', 'body']); return `<div class="qa-item"><div class="qa-main"><div class="qa-title">${isNew(i)}${esc(o.title || o.text || '')}</div>${o.body ? `<div class="qa-snip">${esc(o.body)}</div>` : ''}</div></div>`; }).join('') : hint('Nothing here yet.');
                return wrap(`<div class="qa-list">${body}</div>`);
            }
        }
    }

    // ctx = { seed, prior:[lines], history:[chat summaries], live, interactive, extraFeeds:{appId:[items]}, customApps:[...] }
    function homeModel(allApps, ownerId = '') {
        const per = (ownerId && story.homeLayouts && typeof story.homeLayouts === 'object' && Object.prototype.hasOwnProperty.call(story.homeLayouts, ownerId)) ? story.homeLayouts[ownerId] : null;
        return resolveHomeLayout(allApps, per, story.homeLayout).items;
    }
    function renderPhone(th, ctx) {
        ctx = Object.assign({ seed: th.seed, prior: [], history: [], live: false, interactive: false, extraFeeds: {}, customApps: [], appState: {} }, ctx || {});
        const owner = th.owner, ownerKey = owner.key, isNight = th.mode === 'NIGHT', rnd = seeded(ctx.seed + 'feeds');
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
        if (ctx.bypassLock) active0.delete('LOCK');
        const prevViewer = CUR_VIEWER, prevTheme = CUR_THEME, prevResTheme = CUR_RES_THEME, prevAppLabel = CUR_APP_LABEL;
        CUR_VIEWER = owner.id || null; CUR_THEME = thTheme; CUR_RES_THEME = resTheme; CUR_APP = ''; CUR_TOKENS = [isNight ? 'night' : 'day', ...[...active0].map(x => String(x).toLowerCase()), ...(ctx.tokens || []).map(x => String(x).toLowerCase())];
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
        const headerTimeRaw = th.headerTime || (story.clock && story.clock.time) || (isNight ? '20:00' : '08:23');
        const headerTime = formatThemeTime(headerTimeRaw, thTheme);
        const active = new Set(active0);
        const isLocked = active.has('LOCK');
        const passLocked = isLocked && !!device.passcode;
        ctx._isLocked = isLocked;
        const chat = th.chat;
        const carrier = thTheme.carrier || W.networkName || 'Net';
        const ownerApps = (ctx.customApps || []).filter(a => a && a.id).map(a => (a.html || a.js) ? Object.assign({ icon: '✨', color: '#8b5cf6' }, a, { custom: true, id: 'x-' + slug(a.id) }) : Object.assign({ icon: '📱', color: '#64748b', type: 'feed' }, a, { id: slug(a.id) })).filter(a => !APPS.some(b => b.id === a.id));
        const hidden = new Set(ctx.hiddenApps || []);
        const allApps0 = [
            ...APPS.filter(a => !hidden.has(a.id) && a.type !== 'plot' && a.id !== 'phxplot'),
            ...ownerApps.filter(a => !hidden.has(a.id) && a.type !== 'plot' && a.id !== 'phxplot'),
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
        const appLabel = (id, d) => resolveAppLabel(id, thTheme, allAppsSkinned, d);
        CUR_APP_LABEL = appLabel;
        const chatsApp = allAppsSkinned.find(a => a.id === 'chats' || a.type === 'chats');
        const contactsApp = allAppsSkinned.find(a => a.id === 'contacts' || a.type === 'contacts');
        const chatsRenamed = !!((SK.chats && SK.chats.label) || (chatsApp && SK[chatsApp.id] && SK[chatsApp.id].label) || (chatsApp && chatsApp.label && chatsApp.label !== 'Messages'));
        const dmBrand = chatsRenamed ? appLabel('chats', 'Messages') : (W.chatAppName || appLabel('chats', 'Messages'));
        const chatsAccent = accentStyle(appAccentColor(chatsApp, '#34c759', resTheme), '#34c759', 'chats', resTheme);
        const contactsAccent = accentStyle(appAccentColor(contactsApp, '#0a84ff', resTheme), '#0a84ff', 'contacts', resTheme);

        let hSub, leftAva = '', strip = '';
        const circ = c => ava(c, 'qt-header-avatar-circle');
        if (chat.kind === 'group') { hSub = `${chat.vibe ? VIBE_LABEL(chat.vibe) + ' · ' : ''}${chat.members.length} members`; strip = chat.members.slice(0, 8).map(id => circ(charById(id))).join('') + (chat.members.length > 8 ? `<div class="qt-header-avatar-circle qt-more">+${chat.members.length - 8}</div>` : ''); }
        else if (chat.kind === 'self') { hSub = 'Only you can see this'; leftAva = ava(owner, 'qt-header-avatar-main'); }
        else { hSub = active.has('NOSIGNAL') ? 'Waiting for network…' : (chat.pairName ? chat.contact.handle + ' · ' : '') + dmBrand + ' · ' + appTerm(thTheme, 'chats', 'encrypted', 'Encrypted'); leftAva = ava(chat.contact, 'qt-header-avatar-main'); }

        const msgs = th.messages; const fail = new Set();
        const blockedAt = msgs.findIndex(m => m.kind === 'event' && m.ev === 'BLOCKED');
        if (blockedAt >= 0) msgs.forEach((m, i) => { if (i > blockedAt && m.cfg.key === ownerKey && m.kind !== 'event') fail.add(i); });
        if (active.has('NOSIGNAL')) { for (let i = msgs.length - 1; i >= 0; i--) { const m = msgs[i]; if (m.kind === 'event') continue; if (m.cfg.key !== ownerKey) break; fail.add(i); } }
        const member = new Set(); const anchor = new Map();
        th.txBlocks.forEach(b => { anchor.set(b.anchorIndex, b); b.messageIndexes.forEach(i => member.add(i)); });
        let lastOwn = -1, lastAny = -1;
        msgs.forEach((m, i) => { if (member.has(i) || m.kind === 'event') return; lastAny = i; if (m.cfg.key === ownerKey && !fail.has(i)) lastOwn = i; });
        const showReceipts = device.readReceipts != null ? device.readReceipts : S.readReceipts;
        const metaFor = i => fail.has(i) ? '⚠ Not delivered' : (showReceipts && i === lastOwn ? (i === lastAny ? appTerm(thTheme, 'chats', 'delivered', 'Delivered') : (chat.kind === 'group' ? 'Seen by ' + Math.max(1, chat.members.length - 1) : appTerm(thTheme, 'chats', 'read', 'Read'))) : '');

        const chunks = [], rendered = new Set();
        const sideOf = m => m.kind === 'event' || m.kind === 'unsent' ? 'center' : (m.cfg.key === ownerKey ? 'right' : 'left');
        for (let i = 0; i < msgs.length; i++) {
            const b = anchor.get(i);
            if (b) { chunks.push({ html: renderTxtt(ownerKey, b, msgs), txtt: true }); rendered.add(b.id); }
            if (member.has(i)) continue;
            chunks.push({ html: renderMessage(ownerKey, msgs[i], metaFor(i)), side: sideOf(msgs[i]), buzz: msgs[i].cfg.key !== ownerKey });
        }
        th.txBlocks.forEach(b => { if (!rendered.has(b.id)) chunks.push({ html: renderTxtt(ownerKey, b, msgs), txtt: true }); });

        const vis = th.flags.SHOW ? (/all/i.test(th.flags.SHOW) ? 999 : clamp(parseInt(th.flags.SHOW, 10) || 4, 2, 99)) : (ctx.interactive ? 999 : clamp(parseInt(S.phoneLinesVisible, 10) || 5, 2, 99));
        const firstVisible = Math.max(0, chunks.length - vis);
        let lastStamp = null;
        const stampRow = st => { if (!st || st === lastStamp) return ''; lastStamp = st; return `<div class="qt-divider qt-daystamp">${esc(st)}</div>`; };
        const priorHtml = ctx.prior.map(l => stampRow(l.stamp) + bubbleRow(ownerKey, { cfg: charById(l.sid), time: l.time }, `<div class="qt-text">${esc(l.text)}</div>`, 'qt-bubble--old')).join('');
        const hasDayEv = msgs.some(m => m.kind === 'event' && m.ev === 'DAY');
        const topStamp = !hasDayEv && ctx.stamp && ctx.stamp !== lastStamp ? `<div class="qt-divider qt-daystamp">${esc(ctx.stamp)}</div>` : '';
        const hiddenCount = ctx.prior.length + firstVisible;
        const live = ctx.live && S.liveReveal && !th.txBlocks.length;
        const liveFrom = live ? Math.max(firstVisible, chunks.length - S.liveRevealCount) : chunks.length;
        const threadHtml = (hiddenCount ? `<button class="qt-older" data-act="older">▲ Show ${hiddenCount} earlier message${hiddenCount > 1 ? 's' : ''}</button>` : '') +
            (priorHtml ? `<div class="qt-oldwrap">${priorHtml}</div>` : '') + (topStamp || (priorHtml && !hasDayEv ? `<div class="qt-divider">${esc(dotw)} · ${esc(headerTime)}</div>` : '')) +
            chunks.map((c, k) => k < firstVisible ? `<div class="qt-oldwrap">${c.html}</div>` : k >= liveFrom ? `<div class="qt-live" data-side="${c.side || 'left'}" data-buzz="${c.buzz ? 1 : 0}">${c.html}</div>` : c.html).join('\n');

        const overlayHtml = ctx.noFx ? '' : [...active].filter(m => OVERLAY_FILES[m]).map(m => { const of = FIND('shared', ['overlay', String(OVERLAY_FILES[m]).toLowerCase()], [], CUR_VIEWER); const u = of === IMG_BLOCKED ? '' : cssUrl(of || imgUrl(fill(PATH.overlay, OVERLAY_FILES[m]))); const cls = String(m).toLowerCase().replace(/[^a-z0-9_-]/g, ''); return u ? `<div class="qt-overlay qt-overlay-${cls}" style="background-image:url('${esc(u)}')"></div>` : ''; }).join('');
        const fxTokens = ctx.noFx ? '' : [...active].filter(m => FX_TAGS.includes(m)).join(' ');

        const blockedSet = new Set(device.blocked || []);
        const chats = buildChatList(th, ctx);
        const liHtml = chats.map((c, i) => { const ch = c.cid ? charById(c.cid) : null;
            const go = c.cur ? 'chat' : (ctx.interactive && c.story ? '' : 'convo-' + i);
            const blk = !!(c.cid && blockedSet.has(c.cid));
            return `<div class="qt-li glass${blk ? ' is-blocked' : ''}" data-fitem ${go ? `data-go="${go}" data-ckey="${esc(c.ckey || '')}"` : `data-act="openchat" data-ckey="${esc(c.ckey)}"`} data-chatname="${esc(c.name)}" ${c.cid ? `data-cid="${esc(c.cid)}"` : ''}>${ch ? ava(ch, 'qt-li-ava') : '<div class="qt-li-ava">👥</div>'}
    <div class="qt-li-main"><div class="qt-li-name">${esc(c.name)}</div><div class="qt-li-prev">${esc(c.preview)}</div></div><div class="qt-li-time">${esc(c.time || '')}${c.unread ? `<span class="qt-unread">${c.unread}</span>` : c.cur ? '<span class="qt-dot"></span>' : ''}</div></div>`; }).join('');
        const convoHtml = chats.map((c, i) => c.cur ? '' : `<div class="qt-screen" data-screen="convo-${i}" data-app="chats" style="${chatsAccent}"><div class="qt-appbar glass"><span data-go="back">‹</span>${(() => { if (c.cid) return ava(charById(c.cid), 'qt-header-avatar-main'); const ids = [...new Set(c.lines.map(l => l.sid).filter(x => x && x !== owner.id))].slice(0, 5); return ids.length ? `<span class="qt-appbar-avas">${ids.map(x => ava(charById(x), 'qt-header-avatar-circle')).join('')}</span>` : ''; })()}<b>${esc(c.name)}</b><small>${esc(c.tag || '')}</small></div>
    <div class="qt-pane qt-pane--chat">${(() => { let ls = null; return c.lines.map(l => { const me = l.sid === owner.id, who = charById(l.sid); const sep = l.stamp && l.stamp !== ls ? (ls = l.stamp, `<div class="qt-divider qt-daystamp">${esc(l.stamp)}</div>`) : ''; const tm = l.time ? `<i class="qt-mini-time">${esc(l.time)}</i>` : ''; return sep + (me ? `<div class="qt-mini qt-mini--me">${esc(l.text)}${tm}</div>` : `<div class="qt-mrow">${ava(who, 'qt-avatar-bubble')}<div class="qt-mini qt-mini--them">${c.cid ? '' : `<small>${esc(who.handle)}</small>`}${esc(l.text)}${tm}</div></div>`); }).join(''); })()}<div class="qt-hint">— older messages archived —</div></div></div>`).join('');
        const contacts = buildContacts(th, chats);
        let lastL = ''; const contactList = contacts.map((x, i) => { const L = String(x.name || '#').trim().charAt(0).toUpperCase(); const h = L !== lastL ? `<div class="qco-letter">${esc(lastL = L)}</div>` : ''; return h + `<div class="qt-li glass${blockedSet.has(x.c.id) ? ' is-blocked' : ''}" data-fitem data-cid="${esc(x.c.id)}" data-go="contact-${i}">${ava(x.c, 'qt-li-ava')}<div class="qt-li-main"><div class="qt-li-name">${esc(x.name)}</div><div class="qt-li-prev">${esc(x.rel || x.c.name)}</div></div></div>`; }).join('');
        const contactScreens = contacts.map((x, i) => { const blk = blockedSet.has(x.c.id); return `<div class="qt-screen qx qx-contacts" data-screen="contact-${i}" data-app="contacts" style="${contactsAccent}"><div class="qt-appbar glass"><span data-go="back">‹</span><b>Contact</b></div><div class="qt-pane qt-ccard">
    ${ava(x.c, 'qt-ccard-ava')}<div class="qt-ccard-name">${esc(x.name)}</div><div class="qt-ccard-sub">${esc(x.c.name)}${x.rel ? ' · ' + esc(x.rel) : ''}</div>${x.c.publicBio ? `<div class="qt-ccard-bio">${esc(x.c.publicBio)}</div>` : ''}
    <div class="qt-ccard-btns"><button ${x.chatIdx >= 0 ? `data-go="${chats[x.chatIdx].cur ? 'chat' : (ctx.interactive && chats[x.chatIdx].story ? '' : 'convo-' + x.chatIdx)}"` + (ctx.interactive && chats[x.chatIdx].story ? ` data-act="openchat" data-ckey="${esc(chats[x.chatIdx].ckey)}"` : '') : (ctx.interactive ? `data-act="newchat" data-cid="${esc(x.c.id)}"` : 'disabled')}>💬<small>Message</small></button><button data-act="dial" data-cid="${esc(x.c.id)}" data-name="${esc(x.name)}" data-ava="${esc(avatarUrl(x.c))}">📞<small>Call</small></button><button class="${blk ? 'is-on' : ''}" data-act="block" data-cid="${esc(x.c.id)}">${blk ? '✅<small>Unblock</small>' : '🚫<small>Block</small>'}</button></div></div></div>`; }).join('');
        const socials = th.messages.filter(m => m.kind === 'social' && m.social && m.social.type === 'IMAGE').map(m => m.social.trigger);
        const hasOwnB = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
        const totalOf = id => {
            if (id === 'chats') return 0;
            if (id === 'phone') return th.messages.filter(m => m.kind === 'event' && m.ev === 'CALL' && /missed|voicemail/.test(m.state)).length;
            if (hasOwnB(ctx.badges, id) && ctx.badges[id] && typeof ctx.badges[id] === 'object' && Number.isFinite(ctx.badges[id].total)) return Math.max(0, ctx.badges[id].total);
            if (id === 'gallery') return Array.isArray(ctx.photoRoll) ? ctx.photoRoll.filter(p => p.tag !== 'Saved').length : socials.length;
            return ((ctx.extraFeeds || {})[id] || []).length + (ctx.seen ? 0 : (th.feeds[id] || []).length);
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
        const homeRendered = passLocked ? { paneHtml: '', dockHtml: '' } : renderHomeScreen({
            allApps, layout: homeLayout, badgeInfo, totalOf, iconUrlOf: a => iconUrlOf(a),
            interactive: !!ctx.interactive, time: headerTime, dateText: dateLabel(day), loc,
            story, owner, extraFeeds: ctx.extraFeeds, th, photoRoll: ctx.photoRoll, device,
            canSee: CAN_SEE, isNeverFor, photoUrl, hasSpoiler: HAS_SPOILER,
        });
        const appScreens = passLocked ? '' : allApps.filter(a => !['chats', 'contacts'].includes(a.type)).map(a => { CUR_APP = [a.id, a.type].filter(Boolean).join(' ').toLowerCase(); CUR_APP_ID = a.id; try { return renderApp(a, th, rnd, socials, ctx.extraFeeds, ctx); } finally { CUR_APP = ''; CUR_APP_ID = ''; CUR_ACCENT = ''; CUR_VARIANT = ''; } }).join('');
        const searchHtml = passLocked ? '' : renderSearchScreen({ index: buildSearchIndex({
            ownerId: owner.id, th, chats, history: ctx.history, hiddenChats: ctx.hiddenChats,
            extraFeeds: ctx.extraFeeds, photoRoll: ctx.photoRoll, allApps, appLabelFn: appLabel,
            canSee: CAN_SEE, isNeverFor, hasSpoiler: HAS_SPOILER, interactive: !!ctx.interactive,
        }) });
        const notifs = buildNotifications({
            ownerKey, ownerId: owner.id, th, chat, chats, extraFeeds: ctx.extraFeeds, sharedUpdates: ctx.sharedUpdates,
            badges: ctx.badges, allApps, theme: thTheme, dismissed: device.dismissed,
            appLabelFn: appLabel, hasSpoiler: HAS_SPOILER, canSee: CAN_SEE, isNeverFor, interactive: !!ctx.interactive,
        });
        const noSig = active.has('NOSIGNAL') || device.airplane || device.signal === 0;
        const effDevice = Object.assign({}, device, { battery: bat, signal: noSig ? 0 : device.signal });
        const lockHtml = (isLocked || ctx.interactive) ? renderLockScreen({
            active: isLocked, time: headerTime, clock: story.clock || {}, day, startWeekday: W.startWeekday,
            carrier, notes: notifs.all, device: effDevice, theme: thTheme,
        }) : '';
        const ncHtml = ctx.interactive ? renderNotificationCenter({
            personal: (passLocked || (isLocked && device.dnd)) ? [] : notifs.personal,
            shared: (passLocked || (isLocked && device.dnd)) ? [] : notifs.shared,
            device: effDevice, look: story.look || {}, launcher: homeLayout.launcher, theme: thTheme,
            carrier, signalLabel: thTheme.signalLabel || '', locked: isLocked,
        }) : '';
        const banners = (device.dnd || passLocked) ? '' : th.alerts.filter(a => {
            if (!a || a.hideFromMe) return false;
            const lbl = appLabel(a.app, a.app);
            return !HAS_SPOILER(`${a.app || ''} ${lbl || ''} ${a.text || ''}`);
        }).map(a => `<div class="qt-banner glass"><small>🔔 ${esc(appLabel(a.app, a.app))}</small><div>${esc(a.text)}</div></div>`).join('');
        const statusHtml = renderStatusBar({
            time: headerTime, carrier, signalLabel: thTheme.signalLabel || '',
            signal: effDevice.signal, noSig, airplane: device.airplane, dnd: device.dnd,
            battery: bat, charging: device.charging, interactive: !!ctx.interactive,
            noServiceLabel: appTerm(thTheme, 'lock', 'noService', 'No Service'),
        });
        const ringCall = (ctx.noAutoRing || passLocked || device.dnd) ? null : [...msgs].reverse().find(m => m.kind === 'event' && m.ev === 'CALL' && m.state === 'ring');
        const inputHtml = ctx.interactive
            ? `<input class="qt-input-real" type="text" placeholder="Text ${esc(chat.title)}…" maxlength="500"><button class="qt-send" data-act="send" title="Send">➤</button>`
            : `<span class="qt-input-placeholder">${esc(appTerm(thTheme, 'chats', 'placeholder', 'Message'))}</span><span class="qt-input-typed"></span>`;
        const soundsOn = !!(story.look && story.look.sounds === true);
        const unlockedScreens = passLocked
            ? '<div class="qt-screen" data-screen="chat"></div><div class="qt-screen" data-screen="apps"></div>'
            : `<div class="qt-screen${isLocked || (ctx.startScreen && ctx.startScreen !== 'chat') ? '' : ' is-active'}" data-screen="chat" style="${chatsAccent}">
        <div class="qt-header glass"><div class="qt-header-mainbar"><div class="qt-header-left"><div class="qt-header-back" data-go="chats">‹</div><div class="qt-header-left-body">${leftAva}<div class="qt-header-text"><div class="qt-header-main">${esc(chat.title)}</div><div class="qt-header-sub">${esc(hSub)}</div></div></div></div>
          <div class="qt-header-right">${chat.kind === 'group' && ctx.interactive ? `<span class="qt-hbtn" data-act="editgroup" data-title="${esc(chat.title)}" title="Group info">ⓘ</span>` : ''}${chat.kind === 'dm' ? `<span class="qt-hbtn" data-act="dial" data-cid="${esc(chat.contact.id)}" data-name="${esc(chat.title)}" data-ava="${esc(avatarUrl(chat.contact))}">📞</span>` : ''}<div class="qt-header-owner glass">${ava(owner, 'qt-header-owner-avatar')}<div class="qt-header-owner-name">${esc(owner.name)}</div></div></div></div>
          ${strip ? `<div class="qt-header-participants">${strip}</div>` : ''}</div>
        <div class="qt-timestamp glass">${esc([(story.clock || {}).dateText || (story.clock || {}).date ? dateLabel(day, true) : dotw, headerTime, loc].filter(Boolean).join(' · '))}</div>
        <div class="qt-thread-scroll">${threadHtml}</div>
        <div class="qt-input-bar"><div class="qt-input-plus">+</div><div class="qt-input-field"${th.draft ? ` data-draft="${esc(th.draft)}"` : ''}>${inputHtml}</div>${ava(owner, 'qt-input-avatar')}</div>
      </div>
      <div class="qt-screen qx qx-chats${!isLocked && ctx.startScreen === 'chats' ? ' is-active' : ''}" data-screen="chats" style="${chatsAccent}"><div class="qt-appbar glass"><span data-go="back">‹</span><b>${esc(appLabel('chats', 'Messages'))}</b><small>${esc(owner.handle)}</small></div><div class="qt-pane">${chats.length > 4 ? `<div class="qx-search">⌕<input data-filter placeholder="Search"></div>` : ''}${liHtml}</div></div>
      <div class="qt-screen qx qx-contacts" data-screen="contacts" style="${contactsAccent}"><div class="qt-appbar glass"><span data-go="back">‹</span><b>${esc(appLabel('contacts', 'Contacts'))}</b><small>${contacts.length}</small></div><div class="qt-pane"><div class="qco-me">${ava(owner, 'qt-li-ava')}<div><b>${esc(owner.name)}</b><small>My card · ${esc(owner.handle)}</small></div></div>${contacts.length > 5 ? `<div class="qx-search">⌕<input data-filter placeholder="Search contacts"></div>` : ''}${contactList || '<div class="qt-hint">No contacts.</div>'}</div></div>
      <div class="qt-screen${!isLocked && ctx.startScreen === 'apps' ? ' is-active' : ''}" data-screen="apps"><div class="qt-pane">${homeRendered.paneHtml}</div>${homeRendered.dockHtml}</div>
      ${searchHtml}${convoHtml}${contactScreens}${appScreens}`;

        return `<div class="qt-phone-frame${ctx.interactive ? ' is-interactive' : ''}${ctx.actAs ? ' is-actas' : ''}" data-nofx="${ctx.noFx ? 1 : 0}" data-owner="${esc(ownerKey)}" data-ckey="${esc(th.ckey)}" data-start="${esc(ctx.startScreen || '')}" data-mode="${esc(th.mode)}" data-fx="${esc(fxTokens)}" data-live="${live ? 1 : 0}" data-pack="${esc(thTheme.pack || '')}" data-surface="${esc(thTheme.surfaceMode)}" data-bezel="${esc(thTheme.bezel)}" data-icon-shape="${esc(thTheme.iconShape)}" data-bubble="${esc(thTheme.bubbleStyle)}" data-launcher="${esc(homeLayout.launcher)}" data-themed="${resTheme.surfaceOverridden ? 1 : 0}" data-dnd="${device.dnd ? 1 : 0}" data-airplane="${device.airplane ? 1 : 0}" data-sounds="${soundsOn ? 1 : 0}" data-tld="${esc(thTheme.tld || '.com')}" style="${esc(style)}">
  <div class="qt-phone-shell qt-phone-shell--${isNight ? 'night' : 'day'}">
    <div class="qt-notch"></div>
    ${statusHtml}
    <div class="qt-banners">${banners}</div>${ncHtml}
    <div class="qt-screens">
      ${lockHtml}
      ${unlockedScreens}
    </div>
    <div class="qt-nav"><span data-go="back">‹</span><span data-go="apps">⬤</span><span data-go="chats">💬</span></div>
    <div class="qt-callscreen" data-state="off"${ringCall ? ` data-autoring="1" data-name="${esc(dmTitle(owner, ringCall.other))}" data-ava="${esc(avatarUrl(ringCall.other))}" data-transcript="${esc(ringCall.transcript || '')}"` : ''}>
      <div class="qt-cs-top"><div class="qt-cs-ava"><b></b><img alt="" ${hideImg}></div><div class="qt-cs-name"></div><div class="qt-cs-status"></div></div>
      <div class="qt-cs-caption"></div>
      <div class="qt-cs-btns"><button class="qt-btn qt-btn--red" data-act="decline">✕<small>Decline</small></button><button class="qt-btn qt-btn--green" data-act="answer">✆<small>Accept</small></button><button class="qt-btn qt-btn--red qt-cs-hang" data-act="hangup">✕<small>End</small></button></div></div>
    <div class="qt-fx"></div>${overlayHtml}
    <div class="qt-dead"><div>🔋</div><small>Battery empty</small></div>
  </div></div>`;
        } finally { CUR_VIEWER = prevViewer; CUR_THEME = prevTheme; CUR_RES_THEME = prevResTheme; CUR_APP_LABEL = prevAppLabel; }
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
            const t = line.match(/^\s*\[([^\]]+)\]\s*(.*)$/);
            if (t) { cur = { tag: t[1].trim().toUpperCase(), lines: t[2] ? [t[2]] : [] }; fields.push(cur); }
            else { if (!cur) { cur = { tag: 'NOTE', lines: [] }; fields.push(cur); } cur.lines.push(line); }
        });
        const prevViewer = CUR_VIEWER; CUR_VIEWER = cfg.id || null;
        const lineHtml = l => {
            const meme = detectMeme(l); if (meme) return `<div class="ms-embed">${innerMeme(meme)}</div>`;
            const mech = detectMech(l); if (mech) return `<div class="ms-embed">${innerMech(mech)}</div>`;
            const soc = detectSocial(l); if (soc && soc.type === 'IMAGE') return isNeverFor(soc.trigger, cfg.id) ? '' : `<div class="ms-embed">${innerSocial(soc.trigger, cfg.id)}</div>`;
            return l.trim() ? `<div class="ms-line">${esc(applyEmoji(l))}</div>` : '';
        };
        let secs = '', cfgAva = '';
        try {
            secs = fields.map(f => `<section class="ms-sec"><div class="ms-sec-h">${esc(f.tag)}</div>${f.lines.map(lineHtml).join('')}</section>`).join('');
            cfgAva = avatarUrl(cfg, cfg.id);
        } finally { CUR_VIEWER = prevViewer; }
        const ac = INTERNAL_MOODS[mood];
        return `<style>.ms-frame{color:var(--phx-ink,var(--qx-fg,#eee));font-family:var(--phx-font-body,system-ui,sans-serif);width:min(520px,100%);margin:6px auto 10px;border-radius:calc(var(--phx-radius,14px) + 6px);border:1px solid rgba(${ac},.55);overflow:hidden;background:linear-gradient(180deg,color-mix(in srgb,var(--phx-surface,#121216) 86%,transparent),color-mix(in srgb,var(--phx-bg,#121216) 96%,transparent));box-shadow:0 18px 60px rgba(0,0,0,.45),0 0 0 1px rgba(${ac},.18) inset}
.ms-header{display:flex;gap:12px;padding:14px 14px 10px;border-bottom:1px solid var(--phx-border,rgba(255,255,255,.1))}.ms-avatar{width:42px;height:42px;border-radius:var(--phx-radius,14px);overflow:hidden;background:var(--phx-surface2,rgba(255,255,255,.08));border:1px solid var(--phx-border,rgba(255,255,255,.12));position:relative;flex:0 0 auto}.ms-avatar img{width:100%;height:100%;object-fit:cover;display:block;position:relative}.ms-avatar b{position:absolute;inset:0;display:grid;place-items:center;color:var(--phx-muted,rgba(255,255,255,.8))}
.ms-title{font-weight:800;font-family:var(--phx-font-heading,inherit)}.ms-sub{margin-top:4px;font-size:12px;color:var(--phx-muted,inherit);opacity:.85}.ms-badges{margin-top:8px;display:flex;gap:6px;flex-wrap:wrap}.ms-badge{font-size:11px;font-weight:800;letter-spacing:.7px;padding:5px 9px;border-radius:99px;border:1px solid rgba(${ac},.7);background:var(--phx-surface2,rgba(255,255,255,.06));color:var(--phx-ink,#eee)}
.ms-body{padding:12px 14px 14px}.ms-sec{margin:10px 0;padding:10px 12px;border-radius:var(--phx-radius,16px);border:1px solid var(--phx-border,rgba(255,255,255,.12));background:var(--phx-card,rgba(255,255,255,.05));box-shadow:0 0 0 1px rgba(${ac},.15) inset}.ms-sec-h{font-size:12px;font-weight:900;font-family:var(--phx-font-heading,inherit);letter-spacing:.8px;margin-bottom:6px;opacity:.9}.ms-line{font-size:14px;line-height:1.35;margin:6px 0;white-space:pre-wrap}.ms-embed{margin:10px 0}
.qt-meme-card,.qt-social-card{position:relative;border-radius:var(--phx-radius,14px);overflow:hidden;background:var(--phx-bg,#000);margin:0}.qt-meme-img,.qt-social-img{display:block;width:100%}.qt-social-card figcaption{display:none}.qt-meme-caption-top,.qt-meme-caption-bottom{position:absolute;left:50%;transform:translateX(-50%);width:92%;text-align:center;font-family:Impact,sans-serif;text-transform:uppercase;color:#fff;text-shadow:0 0 4px #000,0 0 10px #000}.qt-meme-caption-top{top:6%}.qt-meme-caption-bottom{bottom:5%}.qt-mech-chip{display:inline-flex;gap:6px;padding:2px 8px;border-radius:99px;border:1px solid var(--phx-border,rgba(255,255,255,.25));font-size:12px}</style>
<div class="ms-frame"><div class="ms-header"><div class="ms-avatar"><b>◈</b><img src="${esc(cfgAva)}" alt="" onerror="this.style.display='none'"></div><div><div class="ms-title">${esc(flags.TITLE || 'Internal Snapshot')}</div><div class="ms-sub">${esc(cfg.name)} • ${esc(mood)}</div>
<div class="ms-badges"><span class="ms-badge">${esc(mood)}</span>${overlays.map(o => `<span class="ms-badge">${esc(o)}</span>`).join('')}</div></div></div><div class="ms-body">${secs}</div></div>`;
    }

    const IFRAME_READY_EVENT = 'phx_iframe_ready';
    const BASE_CSS = '*{box-sizing:border-box}html,body{margin:0;padding:0;background:transparent!important}body{font-family:var(--phx-font-body,system-ui,-apple-system,"Segoe UI",sans-serif);color:var(--phx-ink,rgba(250,250,255,.96));-webkit-font-smoothing:antialiased}::-webkit-scrollbar{width:4px;height:4px}::-webkit-scrollbar-thumb{background:rgba(128,128,128,.35);border-radius:99px}';
    const GOOGLE_FONTS_LINK = '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Playfair+Display:ital,wght@1,500;1,600&display=swap">';
    const lookCss = () => { const l = story.look || {}; const fs = Math.min(1.8, Math.max(0.8, Number(l.textSize) || 1.15)); const fr = Math.min(0.9, Math.max(0, Number(l.frost ?? 0.55))); return `:root{--phx-fs:${fs};--phx-frost:${fr};--phx-blur:${Math.round(8 + fr * 14)}px}`; };
    function buildSrcdoc(type, html, frameId, docOpts = {}) {
        const o = (docOpts && typeof docOpts === 'object') ? docOpts : {};
        const frameCsp = '<meta http-equiv="Content-Security-Policy" content="frame-src \'none\'">';
        const fonts = (story.look && story.look.externalFonts === true) ? GOOGLE_FONTS_LINK : '';
        const res = o.theme ? themeFor(o.ownerId || '', o.theme) : (o.ownerId ? themeFor(o.ownerId) : (type === 'PHONE' && LAST_THEME ? LAST_THEME : themeFor('')));
        const themeStyle = res && res.cssText ? `<style data-phx-theme>${String(res.cssText).replace(/</g, '').replace(/-->/g, '')}</style>` : '';
        const safeCustom = (type !== 'INTERNAL' && res && res.customCss) ? sanitizeCustomCss(res.customCss, { scope: '.qt-phone', maxBytes: MAX_STACKED_CUSTOM_CSS_BYTES }).css : '';
        const customStyle = safeCustom ? `<style data-phx-custom>${safeCustom}</style>` : '';
        if (type === 'INTERNAL') return `<!doctype html><html><head><meta charset="utf-8">${frameCsp}${fonts}<style>${BASE_CSS}</style>${themeStyle}</head><body class="qt-phone">${html}<script>try{parent.postMessage({type:${jsJson(IFRAME_READY_EVENT)},id:${jsJson(frameId || '')},h:document.body.scrollHeight},'*')}catch(e){}<\/script></body></html>`;
        const boot = { ready: IFRAME_READY_EVENT, id: frameId || '', sounds: !!(story.look && story.look.sounds === true), tld: (res && res.theme && res.theme.tld) || '.com' };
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

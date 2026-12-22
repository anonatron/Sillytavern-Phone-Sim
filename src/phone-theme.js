// Layered phone theming: 4-tier override cascade (global -> card -> chat -> phone),
// 8 zero-token Era/Genre Theme Packs, 3 customization depths (Quick / Styled / Deep),
// strict CSS sanitizer, shareable Theme Pack JSON export/import, script-free preview doc,
// brand propagation helpers, and the aiPropose theme extension provider.
// Zero circular imports: depends only on ui-helpers, world-design, and phone-css.

import { contrastInk } from './ui-helpers.js';
import {
    FONT_STACKS, GOOGLE_FONTS_URL, GOOGLE_FONTS_LINK, isExternalFontsEnabled, SURFACE_MODES, DEFAULT_WORLD_DESIGN,
    safeDesignColor, normalizeWorldDesign, sliceGraphemes,
} from './world-design.js';
import { PHONE_CSS_FN } from './phone-css.js';

export { FONT_STACKS, GOOGLE_FONTS_URL, GOOGLE_FONTS_LINK, isExternalFontsEnabled, SURFACE_MODES, sliceGraphemes };

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)
    && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isSafeKey = k => typeof k === 'string' && k.length > 0 && k.length <= 64 && !BAD_KEYS.has(k);
const APP_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/i;
const TERM_KEY_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;
const ASSET_ID_RE = /^img_[0-9a-f]{8,64}$/;
const RASTER_EXT_RE = /\.(?:png|jpe?g|gif|webp|avif|bmp)$/i;
const SAFE_RASTER_DATA_RE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const RASTER_DATA_INLINE_RE = /data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+/gi;
const BAD_URL_RAW_RE = /[\u0000-\u001f\u007f]|\\|\.\.|%(?:2e|2f|5c|00|25(?:2e|2f|5c|00))/i;
const THUMBNAIL_TYPES = new Set(['avatar', 'persona', 'bg']);
const NON_LIB_PHONESIM_RE = /(?:^|\/)PhoneSim_(?!library(?:\/|$))/i;
const LIB_PHONESIM_RE = /(?:^|\/)PhoneSim_library(?:\/|$)/i;
const CHAT_CIRCUITS = new Set(['chat', 'inbox', 'other', 'legacy']);
const UI_ASSET_KINDS = new Set(['profile', 'avatar', 'wallpaper', 'overlay', 'icon', 'map', 'ui']);
const MAX_TERM_APPS = 32;
const MAX_SELECTORS_PER_RULE = 64;
const RESOLVED_THEMES = new WeakMap();
const CREDENTIAL_KEY_RE = /^(?:api[_-]?key|custom[_-]?key|custom[_-]?url|secret|token|password|passcode|auth|authorization|cookie|credential|credentials|js|script|html|code|eval|onerror|onload|settings|chatId|deviceState)$/i;

const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const slugId = s => String(s || '').toLowerCase().replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 40);

function normOwnerId(raw) {
    if (typeof raw !== 'string' && typeof raw !== 'number') return '';
    const trimmed = String(raw).trim();
    if (!isSafeKey(trimmed)) return '';
    const oid = slugId(trimmed) || trimmed;
    return isSafeKey(oid) ? oid : '';
}

function copyShallowSafe(obj) {
    const out = {};
    if (!isPlain(obj)) return out;
    for (const k of Object.keys(obj)) {
        if (!BAD_KEYS.has(k)) out[k] = obj[k];
    }
    return out;
}

function safeDecodeUri(str) {
    const s = String(str || '');
    if (!s.includes('%')) return { ok: true, text: s };
    try { return { ok: true, text: decodeURIComponent(s) }; }
    catch (_e) { return { ok: false, text: '' }; }
}

function deepFreeze(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    Object.freeze(obj);
    for (const v of Object.values(obj)) deepFreeze(v);
    return obj;
}

function cloneSafe(val, depth = 0) {
    if (depth > 8 || val === null || val === undefined) return val == null ? val : undefined;
    if (typeof val === 'string' || typeof val === 'boolean') return val;
    if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
    if (Array.isArray(val)) return val.map(x => cloneSafe(x, depth + 1)).filter(x => x !== undefined);
    if (isPlain(val)) {
        const out = {};
        for (const k of Object.keys(val)) {
            if (BAD_KEYS.has(k)) continue;
            const cv = cloneSafe(val[k], depth + 1);
            if (cv !== undefined) out[k] = cv;
        }
        return out;
    }
    return undefined;
}

function byteLengthOf(str) {
    const s = String(str || '');
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(s).byteLength;
    return unescape(encodeURIComponent(s)).length;
}

function truncateUtf8(str, maxBytes) {
    const s = String(str || '');
    if (byteLengthOf(s) <= maxBytes) return { text: s, truncated: false };
    let lo = 0, hi = Math.min(s.length, maxBytes);
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (byteLengthOf(s.slice(0, mid)) <= maxBytes) lo = mid;
        else hi = mid - 1;
    }
    if (lo > 0) {
        const c = s.charCodeAt(lo - 1);
        if (c >= 0xD800 && c <= 0xDBFF) lo -= 1;
    }
    return { text: s.slice(0, lo), truncated: true };
}

const STRIP_TAG_RE = /<\/?\s*(?:script|style|iframe|object|embed|link|meta|think|filter)\b[^>]*>?/gi;

function cleanLine(val, maxLen) {
    if (typeof val !== 'string' && typeof val !== 'number') return '';
    let s = String(val).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ');
    for (let i = 0; i < 8; i++) {
        const next = s.replace(STRIP_TAG_RE, '');
        if (next === s) break;
        s = next;
    }
    s = s.replace(/\s+/g, ' ').trim();
    return sliceGraphemes(s, maxLen).trim();
}

function inkFor(color, bg) {
    const backdrop = !bg || bg === 'transparent' ? '#0f1115' : bg;
    return contrastInk(!color || color === 'transparent' ? backdrop : color, { backdrop, light: '#ffffff', dark: '#111827' });
}

/* ------------------------------------------------------------------ Constants & Catalogs */

export const THEME_SCHEMA = 'phonesim-theme/v1';
export const THEME_PACK_SCHEMA = 'phonesim-theme-pack/v1';
export const THEME_PREVIEW_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-src 'none'; base-uri 'none'; form-action 'none';";
export const THEME_PREVIEW_CSP_FONTS = "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src data:; frame-src 'none'; base-uri 'none'; form-action 'none';";
export const APP_LABEL_MAX = 16;
export const MAX_CUSTOM_CSS_BYTES = 16384;
export const MAX_STACKED_CUSTOM_CSS_BYTES = MAX_CUSTOM_CSS_BYTES * 4 + 3;
export const MAX_THEME_PACK_BYTES = 262144;
export const MAX_ICON_DATA_BYTES = 65536;

export const THEME_SCOPES = Object.freeze(['global', 'card', 'chat', 'phone']);
export const THEME_SOURCES = Object.freeze(['default', 'pack', 'worldDesign', 'global', 'card', 'chat', 'phone']);
export const SKIN_KEYS = Object.freeze(['label', 'icon', 'iconImage', 'color', 'hidden']);
export const PALETTE_KEYS = Object.freeze([
    'bg', 'surface', 'surface2', 'card', 'bar', 'fg', 'muted', 'line',
    'accent', 'accent2', 'ok', 'warn', 'danger',
]);
export const FONT_SLOTS = Object.freeze(['display', 'body', 'mono']);
export const FONT_STACK_KEYS = Object.freeze(Object.keys(FONT_STACKS));
export const FONT_STACK_LIST = deepFreeze([
    { id: 'humanist', label: 'Humanist Sans', css: FONT_STACKS.humanist },
    { id: 'geometric', label: 'Geometric Sans', css: FONT_STACKS.geometric },
    { id: 'display', label: 'Display Sans', css: FONT_STACKS.display },
    { id: 'rounded', label: 'Rounded Sans', css: FONT_STACKS.rounded },
    { id: 'serif', label: 'Editorial Serif', css: FONT_STACKS.serif },
    { id: 'mono', label: 'Monospace', css: FONT_STACKS.mono },
]);
const FONT_ALIASES = Object.freeze({
    sans: 'humanist', 'sans-serif': 'humanist', system: 'humanist',
    monospace: 'mono', code: 'mono', terminal: 'mono',
    grotesk: 'geometric', round: 'rounded', heading: 'display',
});

export const ICON_SHAPES = Object.freeze(['squircle', 'rounded', 'circle', 'square', 'hex', 'diamond', 'tag']);
export const BEZELS = Object.freeze(['smartphone', 'slim', 'datapad', 'retro', 'slate']);
export const BUBBLE_STYLES = Object.freeze(['rounded', 'tailed', 'flat', 'sharp', 'terminal', 'parchment']);
export const EMOJI_BANK_IDS = Object.freeze(['modern', 'minimal', 'kaomoji', 'retro', 'arcane', 'cyber', 'noir', 'cozy']);
export const DATE_FORMATS = Object.freeze(['mdy', 'dmy', 'ymd', 'long', 'short']);
export const TIME_FORMATS = Object.freeze(['12h', '24h']);

export const EMOJI_BANKS = deepFreeze({
    modern: {
        id: 'modern', label: 'Modern',
        reactions: ['❤️', '👍', '😂', '😮', '😢', '🔥'],
        happy: ['😊', '😄', '🙂'], laugh: ['😂', '🤣', '💀'], sad: ['😔', '😢', '🥺'],
        angry: ['😤', '😠', '🙄'], love: ['❤️', '🥰', '💕'], shock: ['😮', '😳', '🤯'],
        ok: ['👍', '👌', '✅'],
    },
    minimal: {
        id: 'minimal', label: 'Minimal',
        reactions: ['♥', '✓', '+', '!', '?', '·'],
        happy: [':)', '🙂'], laugh: ['haha', '^^'], sad: [':(', '—'],
        angry: ['…', ':/'], love: ['♥', '♡'], shock: ['!', '?!'], ok: ['✓', 'ok'],
    },
    kaomoji: {
        id: 'kaomoji', label: 'Kaomoji',
        reactions: ['(♥)', '(b_d)', '(≧▽≦)', '(°o°)', '(T_T)', '(•̀ᴗ•́)'],
        happy: ['(＾▽＾)', '(・∀・)'], laugh: ['(≧▽≦)', 'www'], sad: ['(T_T)', '(；_；)'],
        angry: ['(╬ಠ益ಠ)', '(¬_¬)'], love: ['(♡˙︶˙♡)', '(´｡• ᵕ •｡`)'], shock: ['(°ロ°)!', 'Σ(°△°)'],
        ok: ['(b ᵔ▽ᵔ)b', '(`･ω･´)ゞ'],
    },
    retro: {
        id: 'retro', label: 'Retro 2000s',
        reactions: ['<3', ':D', 'XD', ':O', ';_;', 'B)'],
        happy: [':)', ':-)', ':D'], laugh: ['XD', 'LOL', ':-D'], sad: [':(', ';_;', ':-('],
        angry: ['>:(', ':-/'], love: ['<3', ':*'], shock: [':O', 'o_O'], ok: ['B)', 'k!'],
    },
    arcane: {
        id: 'arcane', label: 'Arcane',
        reactions: ['✦', '🕯️', '⚜️', '🌙', '📜', '🔮'],
        happy: ['✦', '☀️'], laugh: ['✧', '🎭'], sad: ['🌧️', '🥀'],
        angry: ['⚡', '🔥'], love: ['🌹', '⚜️'], shock: ['🔮', '✨'], ok: ['📜', '◈'],
    },
    cyber: {
        id: 'cyber', label: 'Cyber',
        reactions: ['⚡', '▲', '◈', '!', '✕', '⟁'],
        happy: ['[OK]', '//+'], laugh: ['[HA]', '>_<'], sad: ['[ERR]', '._.' ],
        angry: ['[WARN]', '>://'], love: ['[SYNC]', '◈'], shock: ['[!!]', '0_0'], ok: ['[ACK]', '▲'],
    },
    noir: {
        id: 'noir', label: 'Noir',
        reactions: ['◆', '★', '—', '?', '!', '✕'],
        happy: ['◆', '☕'], laugh: ['heh', '★'], sad: ['🌧️', '—'],
        angry: ['✕', '…'], love: ['♠', '♥'], shock: ['!?', '🔎'], ok: ['✓', '◆'],
    },
    cozy: {
        id: 'cozy', label: 'Cozy',
        reactions: ['🌸', '☕', '🫶', '✨', '🧸', '🌿'],
        happy: ['🌸', '☺️', '🌼'], laugh: ['🤭', '✨'], sad: ['🫂', '☁️'],
        angry: ['😤', '💢'], love: ['🫶', '💗', '🍓'], shock: ['😲', '💫'], ok: ['☕', '🌿'],
    },
});

export const APP_VARIANTS = deepFreeze({
    social: ['photo-grid', 'microblog', 'editorial'],
    jobs: ['modern', 'gig', 'guild-bounty', 'classifieds', 'case-board'],
    work: ['corporate', 'school', 'hospital', 'guild', 'agency', 'ship-console'],
    news: ['broadsheet', 'tabloid', 'wire', 'terminal'],
});

export const DEFAULT_APP_TERMS = deepFreeze({
    chats: { encrypted: 'Encrypted', placeholder: 'Message', delivered: 'Delivered', read: 'Read', typing: 'typing', empty: 'No messages yet.' },
    social: { posts: 'posts', followers: 'followers', following: 'following', likes: 'likes', comments: 'comments', feed: 'Feed', people: 'People', story: 'Your story', follow: 'Follow', empty: 'Your feed is quiet.' },
    news: { breaking: 'BREAKING', top: 'Top', share: 'Share', empty: 'Nothing here yet.' },
    jobs: { open: 'Open', accepted: 'Accepted', postings: 'open postings', accept: 'Accept posting', empty: 'No postings.' },
    forum: { home: 'Home', popular: 'Popular', boards: 'Boards', threads: 'threads', newThreads: 'New threads', comments: 'comments' },
    mail: { inbox: 'Inbox', newsletters: 'Newsletters', forward: 'Forward', empty: 'Inbox zero.' },
    work: { signIn: 'Sign in', notices: 'Notices', tasks: 'Tasks', clearance: 'Clearance', empty: 'No new notices.' },
    phone: { recents: 'Recents', keypad: 'Keypad', voicemail: 'Voicemail', missed: 'Missed call', newVoicemail: 'New voicemail' },
    notes: { newNote: 'New note', empty: 'No notes.' },
    browser: { placeholder: 'Search or type URL', recent: 'Recent searches' },
    gallery: { library: 'Library', albums: 'Albums', empty: 'No photos yet.' },
    calendar: { upcoming: 'coming up', earlier: 'Earlier' },
    lock: { unlock: 'Tap to unlock', noService: 'No Service', notifications: 'Notifications' },
    wallet: { balance: 'Balance', send: 'Send', ledger: 'Activity', passes: 'Passes', inventory: 'Inventory' },
    maps: { places: 'Places', pins: 'Pins', sharing: 'Sharing', checkIn: 'Check in' },
    voicememos: { record: 'Record', transcript: 'Transcript', found: 'Found logs' },
    music: { nowPlaying: 'Now Playing', playlists: 'Playlists', radio: 'Radio', podcasts: 'Podcasts' },
    clock: { alarms: 'Alarms', world: 'World Clock', countdowns: 'Countdowns' },
});

export const DEFAULT_WEEKDAYS = Object.freeze(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
export const DEFAULT_MONTHS = Object.freeze([
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
]);

export const DEFAULT_PHONE_LOOK = Object.freeze({
    textSize: 1.15,
    frost: 0.55,
    externalFonts: true,
    sounds: false,
    popMode: 'float',
    shortcut: '',
});

export const DEFAULT_THEME = deepFreeze({
    pack: '',
    surfaceMode: 'frosted',
    palette: {
        bg: '#0f1115',
        surface: '#161a22',
        surface2: '#222734',
        card: '#1a1d24',
        bar: 'rgba(15, 17, 21, 0.94)',
        fg: '#f3f4f6',
        muted: 'rgba(243, 244, 246, 0.66)',
        line: 'rgba(255, 255, 255, 0.12)',
        accent: '#4aa3ff',
        accent2: '#8b5cf6',
        ok: '#34c759',
        warn: '#f59e0b',
        danger: '#ff453a',
    },
    fonts: { display: 'humanist', body: 'humanist', mono: 'mono' },
    radius: 14,
    iconShape: 'squircle',
    bezel: 'smartphone',
    bubbleStyle: 'rounded',
    emojiBank: 'modern',
    carrier: '',
    signalLabel: '',
    tld: '.com',
    currency: '$',
    dateFormat: 'long',
    timeFormat: '24h',
    weekdays: [],
    months: [],
    era: '',
    variants: { social: 'photo-grid', jobs: 'modern', work: 'corporate', news: 'broadsheet' },
    terms: {},
    appSkins: {},
    customCss: '',
});

/* ------------------------------------------------------------------ 8 Zero-Token Era/Genre Theme Packs */

const RAW_PACKS = [
    {
        id: 'modern-glass',
        label: 'Modern Glass',
        desc: 'Translucent contemporary smartphone glass with crisp cool accents.',
        surfaceMode: 'frosted',
        palette: {
            bg: '#0d111a', surface: '#151c2b', surface2: '#202a3d', card: 'rgba(24, 31, 46, 0.82)',
            bar: 'rgba(13, 17, 26, 0.82)', fg: '#f4f6fb', muted: '#a7b3c9',
            line: 'rgba(255, 255, 255, 0.14)', accent: '#4aa3ff', accent2: '#a855f7',
            ok: '#34c759', warn: '#f59e0b', danger: '#ff453a',
        },
        fonts: { display: 'humanist', body: 'humanist', mono: 'mono' },
        radius: 16, iconShape: 'squircle', bezel: 'smartphone', bubbleStyle: 'rounded', emojiBank: 'modern',
        carrier: 'NovaNet', signalLabel: '5G', tld: '.com', currency: '$', dateFormat: 'long', timeFormat: '24h',
        variants: { social: 'photo-grid', jobs: 'modern', work: 'corporate', news: 'broadsheet' },
        appSkins: { chats: { color: '#34c759' }, browser: { color: '#4aa3ff' }, social: { color: '#e1306c' } },
    },
    {
        id: 'clean-light',
        label: 'Clean Light',
        desc: 'Bright daylight surfaces, crisp borders, and high-contrast slate ink.',
        surfaceMode: 'light',
        palette: {
            bg: '#f3f5f9', surface: '#ffffff', surface2: '#e9edf5', card: '#ffffff',
            bar: '#f8fafc', fg: '#111827', muted: '#5b6475',
            line: 'rgba(17, 24, 39, 0.12)', accent: '#2563eb', accent2: '#0ea5e9',
            ok: '#16a34a', warn: '#d97706', danger: '#dc2626',
        },
        fonts: { display: 'humanist', body: 'humanist', mono: 'mono' },
        radius: 14, iconShape: 'rounded', bezel: 'slim', bubbleStyle: 'flat', emojiBank: 'minimal',
        carrier: 'AirLink', signalLabel: '5G', tld: '.com', currency: '$', dateFormat: 'mdy', timeFormat: '12h',
        variants: { social: 'photo-grid', jobs: 'modern', work: 'corporate', news: 'broadsheet' },
        appSkins: { chats: { color: '#2563eb' }, mail: { color: '#0284c7' }, work: { color: '#475569' } },
    },
    {
        id: 'minimal-oled',
        label: 'Minimal OLED',
        desc: 'True-black monochrome hardware with sharp edges and quiet chrome.',
        surfaceMode: 'dark',
        palette: {
            bg: '#000000', surface: '#0b0b0e', surface2: '#16161b', card: '#0e0e12',
            bar: '#050507', fg: '#f4f4f5', muted: '#8e8e99',
            line: 'rgba(255, 255, 255, 0.14)', accent: '#e4e4e7', accent2: '#71717a',
            ok: '#4ade80', warn: '#fbbf24', danger: '#f87171',
        },
        fonts: { display: 'geometric', body: 'humanist', mono: 'mono' },
        radius: 6, iconShape: 'square', bezel: 'slim', bubbleStyle: 'sharp', emojiBank: 'minimal',
        carrier: 'MONO', signalLabel: 'LTE', tld: '.io', currency: '$', dateFormat: 'ymd', timeFormat: '24h',
        variants: { social: 'microblog', jobs: 'modern', work: 'corporate', news: 'wire' },
        appSkins: {
            chats: { color: '#27272a' }, phone: { color: '#3f3f46' }, news: { color: '#18181b' },
            social: { color: '#27272a' }, browser: { color: '#3f3f46' }, mail: { color: '#18181b' },
        },
    },
    {
        id: 'retro-2000s',
        label: 'Retro 2000s',
        desc: 'Glossy early-2000s plastic shell, sky-steel panels, and punchy cobalt.',
        surfaceMode: 'light',
        palette: {
            bg: '#d7e3ee', surface: '#eef4fa', surface2: '#c3d4e5', card: '#f6f9fc',
            bar: '#c8d9eb', fg: '#102338', muted: '#46607a',
            line: 'rgba(16, 35, 56, 0.24)', accent: '#0066cc', accent2: '#ff6a00',
            ok: '#1f9d4c', warn: '#d97706', danger: '#cc2936',
        },
        fonts: { display: 'display', body: 'humanist', mono: 'mono' },
        radius: 6, iconShape: 'rounded', bezel: 'retro', bubbleStyle: 'tailed', emojiBank: 'retro',
        carrier: 'WaveTel', signalLabel: '3G', tld: '.net', currency: '$', dateFormat: 'mdy', timeFormat: '12h',
        variants: { social: 'microblog', jobs: 'classifieds', work: 'school', news: 'tabloid' },
        terms: {
            social: { posts: 'bulletins', followers: 'friends', likes: 'kudos' },
            chats: { encrypted: 'SMS' },
            jobs: { postings: 'classifieds', accept: 'Reply to ad' },
        },
        appSkins: { chats: { color: '#0066cc' }, browser: { color: '#0088cc' }, social: { color: '#ff6a00' }, mail: { color: '#2b6cb0' } },
    },
    {
        id: 'cyberpunk-terminal',
        label: 'Cyberpunk / Terminal',
        desc: 'Rugged phosphor-green and neon-magenta datapad console.',
        surfaceMode: 'dark',
        palette: {
            bg: '#05090d', surface: '#0a141d', surface2: '#112230', card: '#0c1822',
            bar: '#060d13', fg: '#d8fff0', muted: '#6ca898',
            line: 'rgba(0, 245, 160, 0.26)', accent: '#00f5a0', accent2: '#ff2a85',
            ok: '#00f5a0', warn: '#ffd166', danger: '#ff3864',
        },
        fonts: { display: 'mono', body: 'mono', mono: 'mono' },
        radius: 2, iconShape: 'hex', bezel: 'datapad', bubbleStyle: 'terminal', emojiBank: 'cyber',
        carrier: 'NET-GRID', signalLabel: 'MESH', tld: '.grid', currency: '₵', dateFormat: 'ymd', timeFormat: '24h',
        variants: { social: 'microblog', jobs: 'gig', work: 'ship-console', news: 'terminal' },
        terms: {
            chats: { encrypted: 'ICE-Locked', placeholder: '> transmit' },
            news: { breaking: 'ALERT' },
            jobs: { postings: 'open gigs', accept: 'Take gig' },
            work: { signIn: 'Jack in', notices: 'Directives', clearance: 'Sec-Tier' },
            social: { posts: 'pings', likes: 'boosts' },
        },
        appSkins: {
            chats: { color: '#00b87a' }, news: { color: '#ff2a85' }, jobs: { color: '#00a896' },
            work: { color: '#0891b2' }, browser: { color: '#0d9488' }, social: { color: '#db2777' },
        },
    },
    {
        id: 'arcane-parchment',
        label: 'Arcane / Parchment & Brass',
        desc: 'Warm vellum folio, sepia ink, burnished brass, and wax-seal crimson.',
        surfaceMode: 'light',
        palette: {
            bg: '#efe5cf', surface: '#f7f0e0', surface2: '#e2d2b0', card: '#faf5e8',
            bar: '#e7d9bc', fg: '#2b1e13', muted: '#6e5740',
            line: 'rgba(110, 79, 36, 0.28)', accent: '#9a6b25', accent2: '#7a2828',
            ok: '#3b6e4c', warn: '#b4690e', danger: '#8f2424',
        },
        fonts: { display: 'serif', body: 'serif', mono: 'mono' },
        radius: 10, iconShape: 'diamond', bezel: 'slate', bubbleStyle: 'parchment', emojiBank: 'arcane',
        carrier: 'Leyline', signalLabel: 'AETHER', tld: '.spire', currency: 'gp', dateFormat: 'long', timeFormat: '24h',
        variants: { social: 'editorial', jobs: 'guild-bounty', work: 'guild', news: 'broadsheet' },
        terms: {
            chats: { encrypted: 'Warded', placeholder: 'Inscribe message' },
            social: { posts: 'dispatches', likes: 'seals', followers: 'readers' },
            jobs: { postings: 'open bounties', accept: 'Claim bounty' },
            mail: { inbox: 'Missives', forward: 'Relay' },
            phone: { voicemail: 'Echoes', newVoicemail: 'New echo' },
            work: { signIn: 'Present seal', notices: 'Edicts', clearance: 'Rank' },
            news: { breaking: 'DECREE' },
        },
        appSkins: {
            chats: { color: '#8c6223' }, mail: { color: '#7a2828' }, jobs: { color: '#9a6b25' },
            news: { color: '#5c3d24' }, work: { color: '#3f5a4a' }, social: { color: '#6b3e52' },
        },
    },
    {
        id: 'cozy-pastel',
        label: 'Cozy Pastel',
        desc: 'Soft cream paper, rounded pills, blush rose, and dusty periwinkle.',
        surfaceMode: 'light',
        palette: {
            bg: '#fdf6f0', surface: '#ffffff', surface2: '#f5e7e0', card: '#fffcfa',
            bar: '#fbf0e8', fg: '#3c2e39', muted: '#7d6777',
            line: 'rgba(125, 103, 119, 0.18)', accent: '#d15d8a', accent2: '#6f93d2',
            ok: '#4a9b76', warn: '#d48b28', danger: '#cf4f62',
        },
        fonts: { display: 'rounded', body: 'rounded', mono: 'mono' },
        radius: 20, iconShape: 'circle', bezel: 'smartphone', bubbleStyle: 'rounded', emojiBank: 'cozy',
        carrier: 'Clover', signalLabel: 'LTE', tld: '.cafe', currency: '$', dateFormat: 'short', timeFormat: '12h',
        variants: { social: 'photo-grid', jobs: 'modern', work: 'school', news: 'broadsheet' },
        appSkins: {
            chats: { color: '#e07a9f' }, social: { color: '#b784d6' }, notes: { color: '#e5a95c' },
            gallery: { color: '#7fa8d8' }, mail: { color: '#6eb596' },
        },
    },
    {
        id: 'noir-editorial',
        label: 'Noir / Editorial',
        desc: 'Charcoal newsprint, ivory serif headlines, muted brass, and oxblood.',
        surfaceMode: 'dark',
        palette: {
            bg: '#111113', surface: '#19191d', surface2: '#25252b', card: '#1c1c21',
            bar: '#141417', fg: '#f2efe9', muted: '#9f998e',
            line: 'rgba(242, 239, 233, 0.14)', accent: '#c8a45d', accent2: '#9e2a2b',
            ok: '#6b9e78', warn: '#d4a359', danger: '#c24141',
        },
        fonts: { display: 'serif', body: 'humanist', mono: 'mono' },
        radius: 4, iconShape: 'tag', bezel: 'slim', bubbleStyle: 'sharp', emojiBank: 'noir',
        carrier: 'MetroLine', signalLabel: 'SIG', tld: '.press', currency: '$', dateFormat: 'dmy', timeFormat: '24h',
        variants: { social: 'editorial', jobs: 'case-board', work: 'agency', news: 'broadsheet' },
        terms: {
            news: { breaking: 'EXTRA' },
            jobs: { postings: 'open cases', accept: 'Take case' },
            social: { posts: 'columns', likes: 'notes' },
            work: { notices: 'Dossiers', clearance: 'Badge' },
        },
        appSkins: {
            chats: { color: '#8f723b' }, news: { color: '#7f2324' }, jobs: { color: '#a17f3f' },
            work: { color: '#44403c' }, browser: { color: '#57534e' },
        },
    },
];

export const THEME_PACK_LIST = deepFreeze(RAW_PACKS);
export const THEME_PACKS = deepFreeze(Object.fromEntries(RAW_PACKS.map(p => [p.id, p])));
export const THEME_PACK_IDS = Object.freeze(RAW_PACKS.map(p => p.id));

const LAYER_KEYS = new Set([
    'pack', 'surfaceMode', 'palette', 'fonts', 'radius', 'iconShape', 'bezel', 'bubbleStyle',
    'emojiBank', 'carrier', 'signalLabel', 'tld', 'currency', 'dateFormat', 'timeFormat',
    'weekdays', 'months', 'era', 'variants', 'terms', 'appSkins', 'customCss',
]);

/* ------------------------------------------------------------------ Icon Image Safety */

/** Return true when `ref` matches a 4C immutable `assetId` (`img_<hex8..64>`). */
export function isIconAssetId(ref) {
    return typeof ref === 'string' && ASSET_ID_RE.test(ref.trim());
}

/** Validate a local raster URL (or strictly safe raster base64 data URI). Never allows SVG, //, /proxy, or cross-origin. */
export function isSafeLocalRasterUrl(raw, { origin = '' } = {}) {
    if (typeof raw !== 'string') return false;
    const s = raw.trim();
    if (!s) return false;
    if (/^data:/i.test(s)) {
        return s.length <= MAX_ICON_DATA_BYTES && SAFE_RASTER_DATA_RE.test(s);
    }
    if (s.length > 2048 || s.startsWith('//') || BAD_URL_RAW_RE.test(s)) return false;
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s);
    const effOrigin = (typeof origin === 'string' && /^https?:\/\//i.test(origin.trim())) ? origin.trim().replace(/\/+$/, '') : '';
    if (hasScheme) {
        if (!/^https?:/i.test(s) || !effOrigin) return false;
    }
    const base = effOrigin ? effOrigin + '/' : 'http://local.invalid/';
    let parsed;
    try { parsed = new URL(s, base); } catch (_e) { return false; }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (hasScheme && parsed.origin !== effOrigin) return false;
    if (!hasScheme && parsed.origin !== new URL(base).origin) return false;
    if (parsed.pathname.includes('//')) return false;
    let decP = '', decS = '';
    try {
        decP = decodeURIComponent(parsed.pathname);
        decS = decodeURIComponent(parsed.search || '');
    } catch (_e) { return false; }
    if (decP.includes('//') || /[\u0000-\u001f\u007f\\%]|\.\./.test(decP) || /[\u0000-\u001f\u007f\\%]|\.\./.test(decS)) return false;
    if (/^\/proxy(?:\/|$)/i.test(parsed.pathname) || /^\/proxy(?:\/|$)/i.test(decP) || /^\/?proxy(?:\/|$)/i.test(s)) return false;
    if (/\.svgz?(?:$|[?#&/])/i.test(decP) || /\.svgz?(?:$|[?#&/])/i.test(decS)) return false;
    if (parsed.pathname === '/thumbnail') {
        const files = parsed.searchParams.getAll('file');
        const types = parsed.searchParams.getAll('type');
        if (files.length !== 1 || types.length !== 1 || !THUMBNAIL_TYPES.has(types[0])) return false;
        const f = files[0] || '';
        return !!f && !/[/\\]|\.\.|[\u0000-\u001f\u007f%]/.test(f) && RASTER_EXT_RE.test(f);
    }
    return RASTER_EXT_RE.test(decP);
}

/** Validate and normalize an `iconImage` reference (4C `assetId` or local raster URL). Returns `''` when rejected. */
export function sanitizeIconImageRef(raw, { origin = '' } = {}) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim();
    if (!s) return '';
    if (isIconAssetId(s)) return s;
    return isSafeLocalRasterUrl(s, { origin }) ? s : '';
}

function hasNonLibPhoneSimPath(p) {
    const raw = String(p || '');
    if (!raw) return false;
    if (NON_LIB_PHONESIM_RE.test(raw)) return true;
    const dec = safeDecodeUri(raw);
    if (!dec.ok || dec.text.includes('%')) return true;
    return NON_LIB_PHONESIM_RE.test(dec.text);
}

function isLibPhoneSimPath(p) {
    const raw = String(p || '');
    if (!raw) return false;
    const dec = safeDecodeUri(raw);
    return dec.ok && !dec.text.includes('%') && LIB_PHONESIM_RE.test(dec.text);
}

function normalizeRefForLookup(raw, origin = '') {
    const s = String(raw || '').trim();
    if (!s || !/^https?:\/\//i.test(s)) return s;
    const effOrigin = (typeof origin === 'string' && /^https?:\/\//i.test(origin.trim())) ? origin.trim().replace(/\/+$/, '') : '';
    if (!effOrigin) return s;
    try {
        const u = new URL(s);
        if (u.origin !== effOrigin) return s;
        if (u.pathname === '/thumbnail') return u.pathname + u.search;
        return u.pathname;
    } catch (_e) {
        return s;
    }
}

function assetSpoilerText(it) {
    if (!it || typeof it !== 'object') return { ok: true, text: '' };
    const bits = [];
    for (const p of [it.file, it.key, it.url]) {
        if (!p) continue;
        const dec = safeDecodeUri(p);
        if (!dec.ok) return { ok: false, text: '' };
        bits.push(dec.text.replace(/[_/.?&=+-]+/g, ' '));
    }
    for (const f of [it.id, it.label, it.desc, it.narrativeNote]) {
        if (f) bits.push(String(f).replace(/[_/.-]+/g, ' '));
    }
    if (Array.isArray(it.tags)) {
        for (const t of it.tags) if (t) bits.push(String(t));
    }
    return { ok: true, text: bits.join(' ') };
}

function iconRefSpoilerInfo(ref, { resolveAsset = null, isHiddenAsset = null, origin = '' } = {}) {
    const s = String(ref || '').trim();
    if (!s || /^data:/i.test(s)) return { ok: true, hidden: false, text: '' };
    const dec = safeDecodeUri(s);
    if (!dec.ok) return { ok: false, hidden: false, text: '' };
    const bits = [dec.text.replace(/[_/.?&=+-]+/g, ' ')];
    let hidden = false;
    if (typeof resolveAsset === 'function') {
        const norm = normalizeRefForLookup(s, origin);
        const it = resolveAsset(s) || (norm !== s ? resolveAsset(norm) : null);
        if (it && typeof it === 'object') {
            if (it.hideFromMe === true || (typeof isHiddenAsset === 'function' && isHiddenAsset(it))) hidden = true;
            const ai = assetSpoilerText(it);
            if (!ai.ok) return { ok: false, hidden, text: '' };
            if (ai.text) bits.push(ai.text);
        }
    }
    return { ok: true, hidden, text: bits.join(' ') };
}

function isAssetBlockedForShared(it, isHiddenAsset = null) {
    if (!it || typeof it !== 'object') return true;
    if (it.hidden || it.hideFromMe || it.kind === 'ignore') return true;
    if (typeof isHiddenAsset === 'function' && isHiddenAsset(it)) return true;
    if (it.scope === 'chat' || it.assetScope === 'chat') return true;
    if (it.circuit && CHAT_CIRCUITS.has(String(it.circuit).toLowerCase())) return true;
    return hasNonLibPhoneSimPath(it.folder) || hasNonLibPhoneSimPath(it.key) || hasNonLibPhoneSimPath(it.url);
}

/** Return true if an `iconImage` ref is chat-scoped (or an unresolvable `assetId`, failing closed for shared files). */
export function isChatScopedIconImage(ref, { resolveAsset = null, isHiddenAsset = null, origin = '' } = {}) {
    if (typeof ref !== 'string') return false;
    const s = ref.trim();
    if (!s) return false;
    if (/^data:image\//i.test(s)) return false;
    if (hasNonLibPhoneSimPath(s)) return true;
    if (isIconAssetId(s)) {
        if (typeof resolveAsset !== 'function') return true;
        const it = resolveAsset(s);
        if (isAssetBlockedForShared(it, isHiddenAsset)) return true;
        const circ = String(it.circuit || '').toLowerCase();
        if (it.scope === 'library' || circ === 'library'
            || (it.assetScope === 'library' && (!circ || circ === 'library'))
            || isLibPhoneSimPath(it.folder) || isLibPhoneSimPath(it.key) || isLibPhoneSimPath(it.url)) {
            return false;
        }
        return true;
    }
    if (typeof resolveAsset === 'function') {
        const norm = normalizeRefForLookup(s, origin);
        const it = resolveAsset(s) || (norm !== s ? resolveAsset(norm) : null);
        if (it && typeof it === 'object' && isAssetBlockedForShared(it, isHiddenAsset)) return true;
    }
    return false;
}

/** Resolve an `iconImage` ref through the 4C media library with `ui`-bucket, `pictureVisible`, and spoiler gating. */
export function resolveIconImage(ref, {
    viewer = null,
    resolveAsset = null,
    pictureVisible = null,
    inferBucket = null,
    hasSpoiler = null,
    isHiddenAsset = null,
    baseImgPath = 'user/images/',
    origin = '',
} = {}) {
    const clean = sanitizeIconImageRef(ref, { origin });
    if (!clean) return '';
    if (/^data:image\//i.test(clean)) return clean;
    const toUrl = raw => {
        const p = String(raw || '').trim();
        if (!p || !isSafeLocalRasterUrl(p, { origin })) return '';
        if (/^(?:https?:|\/)/i.test(p)) return p;
        if (/^thumbnail\?/i.test(p)) return '/' + p;
        const base = String(baseImgPath || 'user/images/').replace(/\/?$/, '/');
        const rel = /^user\/images\//i.test(p) ? p.slice('user/images/'.length) : p;
        const full = base + rel;
        return isSafeLocalRasterUrl(full, { origin }) ? full : p;
    };
    const visOk = cand => {
        if (typeof pictureVisible !== 'function') return true;
        const s = String(cand || '').trim();
        if (!s) return true;
        const norm = normalizeRefForLookup(s, origin);
        const key = (norm !== s && norm.startsWith('/thumbnail?')) ? norm : s;
        return !!pictureVisible(key, viewer);
    };
    const gateAsset = (it, primaryRef) => {
        if (!it || typeof it !== 'object') return false;
        if (it.hidden || it.hideFromMe || it.kind === 'ignore') return false;
        if (String(it.circuit || '').toLowerCase() === 'other') return false;
        if (typeof isHiddenAsset === 'function' && isHiddenAsset(it)) return false;
        const bucket = typeof inferBucket === 'function'
            ? inferBucket(it)
            : (String(it.bucket || '').toLowerCase() || (UI_ASSET_KINDS.has(String(it.kind || '').toLowerCase()) ? 'ui' : ''));
        if (bucket !== 'ui') return false;
        if (typeof pictureVisible === 'function') {
            const seen = new Set();
            for (const cand of [primaryRef, it.assetId, it.key, it.url]) {
                const cs = String(cand || '').trim();
                if (!cs || seen.has(cs)) continue;
                seen.add(cs);
                if (!visOk(cs)) return false;
            }
        } else {
            const rs = String(it.revealState || it.defaultRevealState || '').toLowerCase();
            if (rs === 'locked' || rs === 'held') return false;
        }
        const ai = assetSpoilerText(it);
        if (!ai.ok) return false;
        if (typeof hasSpoiler === 'function' && ai.text && hasSpoiler(ai.text)) return false;
        return true;
    };
    if (isIconAssetId(clean)) {
        if (typeof resolveAsset !== 'function') return '';
        const it = resolveAsset(clean);
        if (!gateAsset(it, clean)) return '';
        const target = String(it.url || it.key || '').trim();
        if (!target) return '';
        return toUrl(target);
    }
    const decClean = safeDecodeUri(clean);
    if (!decClean.ok) return '';
    if (!visOk(clean)) return '';
    if (typeof resolveAsset === 'function') {
        const norm = normalizeRefForLookup(clean, origin);
        const it = resolveAsset(clean) || (norm !== clean ? resolveAsset(norm) : null);
        if (it && typeof it === 'object' && !gateAsset(it, clean)) return '';
    }
    if (typeof hasSpoiler === 'function' && hasSpoiler(decClean.text.replace(/[_/.?&=+-]+/g, ' '))) return '';
    return toUrl(clean);
}

/* ------------------------------------------------------------------ CSS Sanitizer */

function decodeCssEscapes(str) {
    if (!str || str.indexOf('\\') === -1) return str;
    return str.replace(/\\(?:([0-9a-fA-F]{1,6})(?:\r\n|[ \t\n\r\f])?|(\r\n|[\n\r\f])|([\s\S]))/g, (_m, hex, nl, ch) => {
        if (nl) return '';
        if (hex) {
            const cp = parseInt(hex, 16);
            if (!cp || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) return '';
            try { return String.fromCodePoint(cp); } catch (_e) { return ''; }
        }
        return ch || '';
    });
}

function stripCssComments(src) {
    let out = '';
    let i = 0;
    const n = src.length;
    let quote = '';
    let stripped = 0;
    while (i < n) {
        const ch = src[i];
        if (quote) {
            if (ch === '\\' && i + 1 < n) { out += ch + src[i + 1]; i += 2; continue; }
            if (ch === quote) quote = '';
            else if (ch === '\n' || ch === '\r') quote = '';
            out += ch; i++; continue;
        }
        if (ch === '\\') {
            if (i + 1 < n && src[i + 1] !== '\n' && src[i + 1] !== '\r') { out += ch + src[i + 1]; i += 2; continue; }
            out += ch; i++; continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; out += ch; i++; continue; }
        if (ch === '/' && src[i + 1] === '*') {
            stripped++;
            const end = src.indexOf('*/', i + 2);
            if (end === -1) break;
            i = end + 2;
            continue;
        }
        out += ch; i++;
    }
    return { text: out, stripped };
}

function splitTopLevel(str, sep) {
    const out = [];
    let cur = '';
    let quote = '';
    let paren = 0;
    let bracket = 0;
    let brace = 0;
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (quote) {
            cur += ch;
            if (ch === '\\' && i + 1 < str.length) { cur += str[++i]; continue; }
            if (ch === quote) quote = '';
            continue;
        }
        if (ch === '\\') {
            cur += ch;
            if (i + 1 < str.length && str[i + 1] !== '\n' && str[i + 1] !== '\r') cur += str[++i];
            continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
        if (ch === '(') paren++;
        else if (ch === ')' && paren > 0) paren--;
        else if (ch === '[') bracket++;
        else if (ch === ']' && bracket > 0) bracket--;
        else if (ch === '{') brace++;
        else if (ch === '}' && brace > 0) brace--;
        if (ch === sep && paren === 0 && bracket === 0 && brace === 0) {
            out.push(cur);
            cur = '';
            continue;
        }
        cur += ch;
    }
    if (cur.trim()) out.push(cur);
    return out;
}

function hasBalancedQuotesAndParens(str) {
    let quote = '';
    let paren = 0;
    let bracket = 0;
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (quote) {
            if (ch === '\\') {
                if (i + 1 >= str.length) return false;
                if (str[i + 1] === '\r' && str[i + 2] === '\n') i += 2;
                else i++;
                continue;
            }
            if (ch === '\n' || ch === '\r') return false;
            if (ch === quote) quote = '';
            continue;
        }
        if (ch === '\\') {
            if (i + 1 >= str.length) return false;
            const nx = str[i + 1];
            if (nx === '\n' || nx === '\r' || nx === '{' || nx === '}') return false;
            i++;
            continue;
        }
        if ((ch === '/' && str[i + 1] === '*') || (ch === '*' && str[i + 1] === '/')) return false;
        if (ch === '"' || ch === "'") { quote = ch; continue; }
        if (ch === '{' || ch === '}') return false;
        if (ch === '(') paren++;
        else if (ch === ')') { paren--; if (paren < 0) return false; }
        else if (ch === '[') bracket++;
        else if (ch === ']') { bracket--; if (bracket < 0) return false; }
    }
    return !quote && paren === 0 && bracket === 0;
}

function extractParenEnd(str, openIdx) {
    let depth = 0;
    let quote = '';
    for (let i = openIdx; i < str.length; i++) {
        const ch = str[i];
        if (quote) {
            if (ch === '\\' && i + 1 < str.length) { i++; continue; }
            if (ch === quote) quote = '';
            continue;
        }
        if (ch === '\\') {
            if (i + 1 >= str.length) return -1;
            i++;
            continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; continue; }
        if (ch === '(') depth++;
        else if (ch === ')') {
            depth--;
            if (depth === 0) return i;
        }
    }
    return -1;
}

function isSafeCssUrlArg(rawArg) {
    let s = String(rawArg || '').trim();
    if (!s || s.includes('\\')) return false;
    if ((s.startsWith('"') && s.endsWith('"') && s.length >= 2) || (s.startsWith("'") && s.endsWith("'") && s.length >= 2)) {
        s = s.slice(1, -1).trim();
    }
    if (!s || s.length > MAX_ICON_DATA_BYTES) return false;
    return SAFE_RASTER_DATA_RE.test(s);
}

function findCssFnMatches(str, re) {
    const out = [];
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(str))) {
        const openIdx = m.index + m[0].length - 1;
        out.push({ name: m[1].toLowerCase(), openIdx });
        re.lastIndex = openIdx;
    }
    return out;
}

const CSS_URL_FN_RE = /(?:^|[^a-zA-Z0-9_-])((?:-(?:webkit|moz|o|ms)-)?image-set|(?:-(?:webkit)-)?cross-fade|url|src|image)\s*\(/gi;
const CSS_ATTR_FN_RE = /(?:^|[^a-zA-Z0-9_-])(attr)\s*\(/gi;

function validateCssUrlFunctions(rawVal, decVal) {
    const attrDec = findCssFnMatches(decVal, CSS_ATTR_FN_RE);
    if (attrDec.length) {
        if (rawVal.includes('\\')) return false;
        for (const am of attrDec) {
            const ci = extractParenEnd(rawVal, am.openIdx);
            if (ci < 0) return false;
            const inner = rawVal.slice(am.openIdx + 1, ci);
            const first = (splitTopLevel(inner, ',')[0] || '').trim();
            if (/(?:^|\s)(?:url(?=$|\s)|type\s*\()/i.test(first)) return false;
        }
    }
    const decMatches = findCssFnMatches(decVal, CSS_URL_FN_RE);
    const rawMatches = findCssFnMatches(rawVal, CSS_URL_FN_RE);
    if (!decMatches.length && !rawMatches.length) return true;
    // Reject any backslash when a URL-loading function appears (prevents decoy `a\url(` + `u\rl(` cancellation).
    if (rawVal.includes('\\') || rawMatches.length !== decMatches.length) return false;
    for (const m of rawMatches) {
        const fnName = m.name;
        if (fnName === 'src' || fnName === 'image' || fnName === 'cross-fade' || fnName === '-webkit-cross-fade') {
            return false;
        }
        const closeIdx = extractParenEnd(rawVal, m.openIdx);
        if (closeIdx < 0) return false;
        const inner = rawVal.slice(m.openIdx + 1, closeIdx);
        if (inner.includes('\\')) return false;
        if (fnName === 'url') {
            if (!isSafeCssUrlArg(inner)) return false;
        } else {
            // image-set(...): every comma-separated candidate must start with a safe url(...) or safe raster data string.
            if (inner.trim().endsWith(',')) return false;
            const parts = splitTopLevel(inner, ',');
            if (!parts.length) return false;
            for (const part of parts) {
                const p = part.trim();
                if (!p) return false;
                let rest = '';
                if (/^url\s*\(/i.test(p)) {
                    const oi = p.indexOf('(');
                    const ci = extractParenEnd(p, oi);
                    if (ci < 0 || !isSafeCssUrlArg(p.slice(oi + 1, ci))) return false;
                    rest = p.slice(ci + 1).trim();
                } else if (p.startsWith('"') || p.startsWith("'")) {
                    const q = p[0];
                    const qi = p.indexOf(q, 1);
                    if (qi < 0 || !isSafeCssUrlArg(p.slice(0, qi + 1))) return false;
                    rest = p.slice(qi + 1).trim();
                } else {
                    return false;
                }
                if (rest && !/^(?:\d+(?:\.\d+)?(?:x|dpi|dppx|dpcm))(?:\s+type\(\s*["']image\/(?:png|jpeg|webp|gif)["']\s*\))?$/i.test(rest)
                    && !/^type\(\s*["']image\/(?:png|jpeg|webp|gif)["']\s*\)(?:\s+\d+(?:\.\d+)?(?:x|dpi|dppx|dpcm))?$/i.test(rest)) {
                    return false;
                }
            }
        }
    }
    return true;
}

const FORBIDDEN_PROPS = new Set(['behavior', '-moz-binding', '-webkit-binding', 'binding', '-o-link', '-o-link-source']);
const FORBIDDEN_VAL_RE = /(?:expression\s*\(|javascript\s*:|vbscript\s*:|livescript\s*:|mocha\s*:|data\s*:\s*(?:text\/|application\/|image\/svg)|progid\s*:|@import\b|<!--|-->|<)/i;
const FORBIDDEN_PRELUDE_RE = /(?:(?:^|[^a-zA-Z0-9_-])(?:url|src|image|(?:-(?:webkit|moz|o|ms)-)?image-set|(?:-(?:webkit)-)?cross-fade|expression)\s*\(|(?:^|[^a-zA-Z0-9_-])attr\s*\([^)]*\s(?:url(?=$|[\s,)])|type\s*\()|javascript\s*:|vbscript\s*:|@import\b|<!--|-->|<)/i;
const SAFE_POSITION_RE = /^(?:static|relative|absolute|sticky|-webkit-sticky|initial|unset|revert|revert-layer)(?:\s*!\s*important)?$/i;
const FONT_LOCAL_RE = /^local\(\s*(?:"[^"<>\\]+"|'[^'<>\\]+'|[a-zA-Z0-9_-]+(?: +[a-zA-Z0-9_-]+)*)\s*\)$/i;
const FILTER_PROPS = new Set(['filter', '-webkit-filter', 'backdrop-filter', '-webkit-backdrop-filter']);
const PROP_NAME_RE = /^(?:--[a-zA-Z0-9_-]{1,64}|-?[a-zA-Z][a-zA-Z0-9-]{0,63})$/;
const KEYFRAME_NAME_RE = /^[a-zA-Z_-][a-zA-Z0-9_-]{0,63}$/;
const KEYFRAME_STOP_RE = /^(?:from|to|\d{1,3}(?:\.\d+)?%)$/i;
const SAFE_SCOPE_RE = /^[.#][a-zA-Z0-9_-]+(?:\s+[.#][a-zA-Z0-9_-]+)*$/;
const ROOT_SEL_RE = /^(?::root|:host|html|body)(?=$|[\s>+~.:#\[])/i;

function hasScopeSiblingEscape(sel, scope) {
    let i = scope.length;
    let quote = '';
    let paren = 0;
    let bracket = 0;
    while (i < sel.length) {
        const ch = sel[i];
        if (quote) {
            if (ch === '\\' && i + 1 < sel.length) { i += 2; continue; }
            if (ch === quote) quote = '';
            i++; continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; i++; continue; }
        if (ch === '(') { paren++; i++; continue; }
        if (ch === ')' && paren > 0) { paren--; i++; continue; }
        if (ch === '[') { bracket++; i++; continue; }
        if (ch === ']' && bracket > 0) { bracket--; i++; continue; }
        if (paren === 0 && bracket === 0) {
            if (ch === '+' || ch === '~') return true;
            if (ch === '>') return false;
            if (/\s/.test(ch)) {
                const rest = sel.slice(i).trimStart();
                return rest.startsWith('+') || rest.startsWith('~');
            }
        }
        i++;
    }
    return false;
}

function scopeSelector(sel, scope) {
    let s = sel.trim();
    if (!s || !scope) return s;
    if (/^[+~]/.test(s)) return '';
    // Collapse leading :root / html / body / :host tokens (including `>` between them) to the phone scope.
    let replacedRoot = false;
    let hadSpace = false;
    while (ROOT_SEL_RE.test(s)) {
        const after = s.replace(/^(?::root|:host|html|body)/i, '');
        hadSpace = /^\s/.test(after);
        s = after.trimStart();
        replacedRoot = true;
        if (s.startsWith('>')) {
            const afterGt = s.slice(1).trimStart();
            if (ROOT_SEL_RE.test(afterGt)) {
                s = afterGt;
                hadSpace = true;
                continue;
            }
            break;
        }
    }
    let out;
    if (replacedRoot) {
        if (!s) return scope;
        if (/^[+~]/.test(s)) return '';
        out = (!hadSpace && /^[.:#\[]/.test(s)) ? `${scope}${s}` : `${scope} ${s}`;
    } else if (s === scope) {
        return s;
    } else if (s.startsWith(scope) && /^[\s>+~.:#\[]/.test(s.slice(scope.length))) {
        out = s;
    } else {
        out = `${scope} ${s}`;
    }
    return hasScopeSiblingEscape(out, scope) ? '' : out;
}

function sanitizeDeclarations(body, ctx, { inFontFace = false } = {}) {
    const parts = splitTopLevel(body, ';');
    const out = [];
    for (const rawDecl of parts) {
        const decl = rawDecl.trim();
        if (!decl) continue;
        if (decl.includes('{') || decl.includes('}')) {
            ctx.drop('Stripped nested or malformed CSS block inside rule.');
            continue;
        }
        const colon = decl.indexOf(':');
        if (colon <= 0) {
            ctx.drop('Stripped malformed CSS declaration.');
            continue;
        }
        const rawProp = decl.slice(0, colon).trim();
        const rawVal = decl.slice(colon + 1).trim();
        if (!rawVal) continue;
        const decProp = decodeCssEscapes(rawProp).trim().toLowerCase();
        if (rawProp.includes('\\') || !PROP_NAME_RE.test(decProp)) {
            ctx.drop(`Stripped invalid or obfuscated CSS property.`);
            continue;
        }
        if (FORBIDDEN_PROPS.has(decProp)) {
            ctx.drop(`Stripped forbidden CSS property "${decProp}".`);
            continue;
        }
        if (!hasBalancedQuotesAndParens(rawVal)) {
            ctx.drop(`Stripped declaration "${decProp}" with unbalanced quotes or parentheses.`);
            continue;
        }
        const decVal = decodeCssEscapes(rawVal).trim();
        if (FORBIDDEN_VAL_RE.test(decVal) || FORBIDDEN_VAL_RE.test(rawVal)) {
            ctx.drop(`Stripped unsafe value in CSS property "${decProp}".`);
            continue;
        }
        if (decProp === 'position' && !ctx.allowFixed && (rawVal.includes('\\') || !SAFE_POSITION_RE.test(decVal))) {
            ctx.drop('Stripped disallowed "position" value in scoped custom CSS.');
            continue;
        }
        if (FILTER_PROPS.has(decProp) && /(?:^|[^a-zA-Z0-9_-])(?:url|src|image)\s*\(/i.test(decVal)) {
            ctx.drop(`Stripped disallowed url() in "${decProp}".`);
            continue;
        }
        if (inFontFace && decProp === 'src') {
            const srcParts = (rawVal.includes('\\') || decVal.endsWith(',')) ? [] : splitTopLevel(decVal, ',');
            if (!srcParts.length || !srcParts.every(p => FONT_LOCAL_RE.test(p.trim()))) {
                ctx.drop('Stripped external @font-face src.');
                continue;
            }
        } else if (!validateCssUrlFunctions(rawVal, decVal)) {
            ctx.drop(`Stripped disallowed url()/image-set() in "${decProp}".`);
            continue;
        }
        if (decProp === 'src' && !inFontFace) {
            ctx.drop('Stripped "src" declaration outside @font-face.');
            continue;
        }
        const keepProp = rawProp.startsWith('--') ? rawProp : decProp;
        out.push(`${keepProp}:${rawVal}`);
    }
    return out;
}

function readBlock(src, openIdx, ctx) {
    let depth = 0;
    let quote = '';
    for (let i = openIdx; i < src.length; i++) {
        const ch = src[i];
        if (quote) {
            if (ch === '\\' && i + 1 < src.length) { i++; continue; }
            if (ch === quote || ch === '\n' || ch === '\r') quote = '';
            continue;
        }
        if (ch === '\\') {
            if (i + 1 < src.length && src[i + 1] !== '\n' && src[i + 1] !== '\r') { i++; continue; }
        }
        if (ch === '"' || ch === "'") { quote = ch; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') {
            depth--;
            if (depth === 0) return { body: src.slice(openIdx + 1, i), next: i + 1 };
        }
    }
    ctx.warn('Balanced an unclosed CSS "{" block.');
    return { body: src.slice(openIdx + 1), next: src.length };
}

function sanitizeRuleList(src, ctx, { inKeyframes = false, depth = 0 } = {}) {
    if (depth > 6) {
        ctx.drop('Stripped overly nested CSS at-rule.');
        return '';
    }
    const out = [];
    let i = 0;
    const n = src.length;
    while (i < n) {
        while (i < n && /\s/.test(src[i])) i++;
        if (i >= n) break;
        if (src[i] === '}') {
            ctx.drop('Stripped stray closing "}".');
            i++;
            continue;
        }
        let j = i;
        let quote = '';
        let paren = 0;
        let term = '';
        while (j < n) {
            const ch = src[j];
            if (quote) {
                if (ch === '\\' && j + 1 < n) { j += 2; continue; }
                if (ch === quote || ch === '\n' || ch === '\r') quote = '';
                j++; continue;
            }
            if (ch === '\\') {
                if (j + 1 < n && src[j + 1] !== '\n' && src[j + 1] !== '\r') { j += 2; continue; }
            }
            if (ch === '"' || ch === "'") { quote = ch; j++; continue; }
            if (ch === '(') paren++;
            else if (ch === ')' && paren > 0) paren--;
            if (paren === 0 && (ch === '{' || ch === ';' || ch === '}')) { term = ch; break; }
            j++;
        }
        const rawPrelude = src.slice(i, j).trim();
        const decPrelude = decodeCssEscapes(rawPrelude).trim();
        if (term === ';') {
            i = j + 1;
            if (decPrelude) {
                if (decPrelude.startsWith('@')) {
                    const kw = (/^@[a-zA-Z-]+/.exec(decPrelude) || ['@rule'])[0].toLowerCase();
                    ctx.drop(`Stripped disallowed at-rule "${kw}".`);
                } else {
                    ctx.drop('Stripped stray top-level CSS statement.');
                }
            }
            continue;
        }
        if (term === '}') {
            i = j + 1;
            if (decPrelude) ctx.drop('Stripped malformed CSS before stray "}".');
            else ctx.drop('Stripped stray closing "}".');
            continue;
        }
        if (term !== '{') {
            if (decPrelude) {
                if (decPrelude.startsWith('@')) ctx.drop('Stripped disallowed at-rule.');
                else ctx.drop('Stripped trailing incomplete CSS statement.');
            }
            break;
        }
        const blk = readBlock(src, j, ctx);
        i = blk.next;
        if (!decPrelude) {
            ctx.drop('Stripped CSS block with empty selector.');
            continue;
        }
        if (decPrelude.startsWith('@')) {
            if (inKeyframes || rawPrelude.includes('\\')) {
                ctx.drop('Stripped disallowed or obfuscated CSS at-rule.');
                continue;
            }
            const km = /^(@[a-zA-Z-]+)\b([\s\S]*)$/.exec(decPrelude);
            const kw = km ? km[1].toLowerCase() : '';
            const rest = km ? km[2].trim() : '';
            if (kw === '@media' || kw === '@supports' || kw === '@container') {
                if (!rest || rest.includes(';') || !hasBalancedQuotesAndParens(rest) || FORBIDDEN_PRELUDE_RE.test(rest)) {
                    ctx.drop(`Stripped unsafe "${kw}" rule.`);
                    continue;
                }
                const inner = sanitizeRuleList(blk.body, ctx, { inKeyframes: false, depth: depth + 1 });
                if (inner) out.push(`${kw} ${rest}{${inner}}`);
            } else if (kw === '@keyframes' || kw === '@-webkit-keyframes') {
                if (!KEYFRAME_NAME_RE.test(rest)) {
                    ctx.drop(`Stripped "${kw}" with invalid name.`);
                    continue;
                }
                const inner = sanitizeRuleList(blk.body, ctx, { inKeyframes: true, depth: depth + 1 });
                if (inner) out.push(`${kw} ${rest}{${inner}}`);
            } else if (kw === '@font-face') {
                if (rest) { ctx.drop('Stripped invalid @font-face rule.'); continue; }
                const decBody = decodeCssEscapes(blk.body);
                if (/(?:^|[^a-zA-Z0-9_-])(?:url|src|image|(?:-(?:webkit|moz|o|ms)-)?image-set|(?:-(?:webkit)-)?cross-fade)\s*\(/i.test(decBody)) {
                    ctx.drop('Stripped external @font-face rule.');
                    continue;
                }
                const decls = sanitizeDeclarations(blk.body, ctx, { inFontFace: true });
                const hasFamily = decls.some(d => d.startsWith('font-family:'));
                const hasSrc = decls.some(d => d.startsWith('src:'));
                if (hasFamily && hasSrc) out.push(`@font-face{${decls.join(';')}}`);
                else ctx.drop('Stripped incomplete @font-face rule.');
            } else {
                ctx.drop(`Stripped disallowed at-rule "${kw || '@rule'}".`);
            }
            continue;
        }
        if (inKeyframes) {
            const stops = splitTopLevel(rawPrelude, ',').map(s => s.trim()).filter(s => KEYFRAME_STOP_RE.test(s));
            if (!stops.length) {
                ctx.drop('Stripped invalid @keyframes stop.');
                continue;
            }
            const decls = sanitizeDeclarations(blk.body, ctx);
            if (decls.length) out.push(`${stops.join(',')}{${decls.join(';')}}`);
            continue;
        }
        if (rawPrelude.includes('\\') || !hasBalancedQuotesAndParens(rawPrelude) || FORBIDDEN_PRELUDE_RE.test(decPrelude)) {
            ctx.drop('Stripped unsafe or obfuscated CSS selector.');
            continue;
        }
        const rawSels = splitTopLevel(rawPrelude, ',').map(s => s.trim()).filter(Boolean);
        const sels = [];
        for (const rs of rawSels) {
            if (sels.length >= MAX_SELECTORS_PER_RULE) {
                ctx.drop(`Capped CSS rule to ${MAX_SELECTORS_PER_RULE} selectors.`);
                break;
            }
            const scoped = scopeSelector(rs, ctx.scope);
            if (!scoped) { ctx.drop('Stripped out-of-scope CSS selector.'); continue; }
            sels.push(scoped);
        }
        if (!sels.length) continue;
        const decls = sanitizeDeclarations(blk.body, ctx);
        if (decls.length) out.push(`${sels.join(',')}{${decls.join(';')}}`);
    }
    return depth === 0 ? out : out.join('\n');
}

function stripDanglingTruncatedEscape(str) {
    const m = /(\\+)([0-9a-fA-F]{0,5})$/.exec(str);
    if (!m || m[1].length % 2 === 0) return str;
    return str.slice(0, str.length - 1 - m[2].length);
}

/**
 * Sanitize and scope author-provided custom CSS for safe injection into a `<style>` element.
 * Returns `{ css, warnings, stripped }`.
 */
export function sanitizeCustomCss(css, { scope = '.qt-phone', maxBytes = MAX_CUSTOM_CSS_BYTES, allowFixed = false } = {}) {
    if (typeof css !== 'string' || !css.trim()) return { css: '', warnings: [], stripped: 0 };
    const warnings = [];
    const seenWarn = new Set();
    const ctx = {
        scope: SAFE_SCOPE_RE.test(String(scope || '').trim()) ? String(scope).trim() : '.qt-phone',
        allowFixed: allowFixed === true,
        stripped: 0,
        warn(msg) { if (!seenWarn.has(msg)) { seenWarn.add(msg); warnings.push(msg); } },
        drop(msg) { ctx.stripped++; ctx.warn(msg); },
    };
    const cap = Math.max(64, Math.min(262144, Number(maxBytes) || MAX_CUSTOM_CSS_BYTES));
    const cut = truncateUtf8(css, cap);
    let src = cut.text;
    if (cut.truncated) {
        src = stripDanglingTruncatedEscape(src);
        ctx.drop(`Custom CSS truncated to ${cap} bytes.`);
    }

    // Remove NUL and non-whitespace ASCII control characters.
    const noCtrl = src.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
    if (noCtrl !== src) { ctx.drop('Stripped control characters from custom CSS.'); src = noCtrl; }

    // Strip HTML breakout sequences (script blocks, </style>, comments, and any '<').
    if (/<|-->/.test(src)) {
        const cleaned = src
            .replace(/<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi, '')
            .replace(/<!--/g, '')
            .replace(/-->/g, '')
            .replace(/<\/?[a-zA-Z!/][^>]*>?/g, '')
            .replace(/</g, '');
        if (cleaned !== src) {
            ctx.drop('Stripped HTML tag or comment breakout from custom CSS.');
            src = cleaned;
        }
    }

    // Strip CSS comments (including unclosed trailing comments) before checking escapes/tokens.
    const cm = stripCssComments(src);
    src = cm.text;

    const rules = sanitizeRuleList(src, ctx);
    const kept = [];
    let usedBytes = 0;
    for (const rule of Array.isArray(rules) ? rules : [rules]) {
        if (!rule) continue;
        const add = byteLengthOf(rule) + (kept.length ? 1 : 0);
        if (usedBytes + add > cap) {
            ctx.drop(`Custom CSS output truncated to ${cap} bytes.`);
            break;
        }
        kept.push(rule);
        usedBytes += add;
    }
    let out = kept.join('\n');
    // Final defense-in-depth sweep against HTML breakouts.
    if (/<|-->/.test(out)) {
        out = out.replace(/<!--/g, '').replace(/-->/g, '').replace(/</g, '');
        ctx.drop('Stripped residual breakout token from custom CSS.');
    }
    return { css: out, warnings, stripped: ctx.stripped };
}

/* ------------------------------------------------------------------ Layer & Field Sanitization */

function normFontSlot(val) {
    if (typeof val !== 'string') return '';
    const k = val.trim().toLowerCase();
    if (hasOwn(FONT_STACKS, k)) return k;
    if (hasOwn(FONT_ALIASES, k)) return FONT_ALIASES[k];
    return '';
}

function normEnum(val, list) {
    if (typeof val !== 'string') return '';
    const k = val.trim().toLowerCase();
    return list.includes(k) ? k : '';
}

function normRadius(val) {
    if (val === '' || val === null || val === undefined || typeof val === 'boolean') return null;
    let n = NaN;
    if (typeof val === 'number') n = val;
    else if (typeof val === 'string' && /^-?\d{1,3}(?:\.\d+)?(?:px)?$/i.test(val.trim())) n = parseFloat(val.trim());
    if (!Number.isFinite(n)) return null;
    return Math.max(0, Math.min(28, Math.round(n)));
}

export function sanitizeTld(val) {
    if (typeof val !== 'string') return '';
    let s = val.trim().toLowerCase().replace(/\s+/g, '');
    if (!s) return '';
    if (!s.startsWith('.')) s = '.' + s;
    if (!/^\.[a-z0-9](?:[a-z0-9-]{0,14}[a-z0-9])?(?:\.[a-z0-9]{2,8})?$/.test(s)) return '';
    return s;
}

function sanitizeNameList(val, maxItems, maxLen) {
    if (!Array.isArray(val)) return null;
    const out = val.slice(0, maxItems).map(x => cleanLine(x, maxLen));
    if (!out.some(Boolean)) return null;
    return out;
}

/** Sanitize a single per-app skin override `{ label, icon, iconImage, color, hidden }`. */
export function sanitizeAppSkin(raw, { origin = '', stripChatIcon = false, isChatIcon = null, warnings = null, appId = '' } = {}) {
    const out = {};
    if (!isPlain(raw)) return out;
    if (hasOwn(raw, 'label') && raw.label != null) {
        const lbl = cleanLine(raw.label, APP_LABEL_MAX);
        if (lbl) out.label = lbl;
    }
    if (hasOwn(raw, 'icon') && typeof raw.icon === 'string') {
        const ico = sliceGraphemes(raw.icon.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, '').trim(), 1);
        if (ico) out.icon = ico;
    }
    if (hasOwn(raw, 'color') && typeof raw.color === 'string') {
        const col = safeDesignColor(raw.color, '');
        if (col) out.color = col;
    }
    if (hasOwn(raw, 'iconImage') && raw.iconImage != null) {
        if (typeof raw.iconImage !== 'string') {
            if (Array.isArray(warnings)) warnings.push(`Skipped unsafe icon image${appId ? ` for "${appId}"` : ''}.`);
        } else if (raw.iconImage.trim() !== '') {
            const ref = sanitizeIconImageRef(raw.iconImage, { origin });
            if (!ref) {
                if (Array.isArray(warnings)) warnings.push(`Skipped unsafe icon image${appId ? ` for "${appId}"` : ''}.`);
            } else if (stripChatIcon && (typeof isChatIcon === 'function' ? isChatIcon(ref) : isChatScopedIconImage(ref, { origin }))) {
                if (Array.isArray(warnings)) warnings.push(`Skipped chat-only icon image${appId ? ` for "${appId}"` : ''}.`);
            } else {
                out.iconImage = ref;
            }
        }
    }
    if (hasOwn(raw, 'hidden') && typeof raw.hidden === 'boolean') {
        out.hidden = raw.hidden;
    }
    return out;
}

/** Sanitize an override-only theme layer (strips `BAD_KEYS`, invalid values, and empty containers). */
export function sanitizeThemeLayer(raw, {
    scope = 'chat',
    origin = '',
    stripCustomApps = null,
    stripChatIcons = null,
    isChatIcon = null,
    cssScope = '.qt-phone',
    allowCustomCss = true,
    warnings = null,
} = {}) {
    const out = {};
    if (!isPlain(raw)) return out;
    const warn = Array.isArray(warnings) ? warnings : [];
    const isShared = scope === 'card' || scope === 'global';
    const dropCustom = stripCustomApps != null ? !!stripCustomApps : isShared;
    const dropChatIcons = stripChatIcons != null ? !!stripChatIcons : isShared;

    if (hasOwn(raw, 'pack') && typeof raw.pack === 'string') {
        const pk = raw.pack.trim().toLowerCase();
        if (pk && hasOwn(THEME_PACKS, pk)) out.pack = pk;
        else if (pk) warn.push(`Ignored unknown theme pack "${sliceGraphemes(pk, 32)}".`);
    }
    if (hasOwn(raw, 'surfaceMode')) {
        const sm = normEnum(raw.surfaceMode, SURFACE_MODES);
        if (sm) out.surfaceMode = sm;
    }
    if (hasOwn(raw, 'palette') && isPlain(raw.palette)) {
        const pal = {};
        for (const k of PALETTE_KEYS) {
            if (!hasOwn(raw.palette, k)) continue;
            const c = safeDesignColor(raw.palette[k], '');
            if (c) pal[k] = c;
        }
        if (Object.keys(pal).length) out.palette = pal;
    }
    if (hasOwn(raw, 'fonts') && isPlain(raw.fonts)) {
        const fn = {};
        for (const k of FONT_SLOTS) {
            const srcVal = hasOwn(raw.fonts, k) ? raw.fonts[k] : (k === 'display' && hasOwn(raw.fonts, 'heading') ? raw.fonts.heading : undefined);
            if (srcVal === undefined) continue;
            const f = normFontSlot(srcVal);
            if (f) fn[k] = f;
        }
        if (Object.keys(fn).length) out.fonts = fn;
    }
    if (hasOwn(raw, 'radius')) {
        const r = normRadius(raw.radius);
        if (r !== null) out.radius = r;
    }
    for (const [k, list] of [
        ['iconShape', ICON_SHAPES], ['bezel', BEZELS], ['bubbleStyle', BUBBLE_STYLES],
        ['emojiBank', EMOJI_BANK_IDS], ['dateFormat', DATE_FORMATS], ['timeFormat', TIME_FORMATS],
    ]) {
        if (!hasOwn(raw, k)) continue;
        const v = normEnum(raw[k], list);
        if (v) out[k] = v;
    }
    if (hasOwn(raw, 'carrier')) { const v = cleanLine(raw.carrier, 24); if (v) out.carrier = v; }
    if (hasOwn(raw, 'signalLabel')) { const v = cleanLine(raw.signalLabel, 12); if (v) out.signalLabel = v; }
    if (hasOwn(raw, 'tld')) { const v = sanitizeTld(raw.tld); if (v) out.tld = v; }
    if (hasOwn(raw, 'currency')) { const v = cleanLine(raw.currency, 12); if (v) out.currency = v; }
    if (hasOwn(raw, 'era')) { const v = cleanLine(raw.era, 40); if (v) out.era = v; }
    if (hasOwn(raw, 'weekdays')) { const v = sanitizeNameList(raw.weekdays, 7, 18); if (v) out.weekdays = v; }
    if (hasOwn(raw, 'months')) { const v = sanitizeNameList(raw.months, 12, 24); if (v) out.months = v; }

    if (hasOwn(raw, 'variants') && isPlain(raw.variants)) {
        const vr = {};
        for (const [appId, allowed] of Object.entries(APP_VARIANTS)) {
            if (!hasOwn(raw.variants, appId)) continue;
            const v = normEnum(raw.variants[appId], allowed);
            if (v) vr[appId] = v;
        }
        if (Object.keys(vr).length) out.variants = vr;
    }
    if (hasOwn(raw, 'terms') && isPlain(raw.terms)) {
        const tm = {};
        let appCount = 0;
        for (const [appId, map] of Object.entries(raw.terms)) {
            if (!isSafeKey(appId) || !APP_ID_RE.test(appId) || !isPlain(map)) continue;
            if (dropCustom && appId.startsWith('x-')) {
                warn.push(`Skipped custom-app terms "${appId}" for shared ${scope} layer.`);
                continue;
            }
            if (appCount >= MAX_TERM_APPS) {
                warn.push(`Capped custom app terminology to ${MAX_TERM_APPS} apps.`);
                break;
            }
            const sub = {};
            let n = 0;
            for (const [tk, tv] of Object.entries(map)) {
                if (!isSafeKey(tk) || !TERM_KEY_RE.test(tk)) continue;
                const val = cleanLine(tv, 40);
                if (val) { sub[tk] = val; if (++n >= 24) break; }
            }
            if (Object.keys(sub).length) { tm[appId] = sub; appCount++; }
        }
        if (Object.keys(tm).length) out.terms = tm;
    }
    if (hasOwn(raw, 'appSkins') && isPlain(raw.appSkins)) {
        const skMap = {};
        for (const [appId, v] of Object.entries(raw.appSkins)) {
            if (!isSafeKey(appId) || !APP_ID_RE.test(appId) || !isPlain(v)) continue;
            if (dropCustom && appId.startsWith('x-')) {
                warn.push(`Skipped custom-app skin "${appId}" for shared ${scope} layer.`);
                continue;
            }
            const sk = sanitizeAppSkin(v, { origin, stripChatIcon: dropChatIcons, isChatIcon, warnings: warn, appId });
            if (Object.keys(sk).length) skMap[appId] = sk;
        }
        if (Object.keys(skMap).length) out.appSkins = skMap;
    }
    if (allowCustomCss && hasOwn(raw, 'customCss') && typeof raw.customCss === 'string' && raw.customCss.trim()) {
        const res = sanitizeCustomCss(raw.customCss, { scope: cssScope });
        if (res.warnings.length) warn.push(...res.warnings);
        if (res.css) out.customCss = res.css;
    }
    return out;
}

/** Merge a partial patch (where `null` or `''` deletes a leaf/section) onto a sanitized theme layer. */
export function mergeThemeLayer(base, patch, opts = {}) {
    const o = isPlain(opts) ? copyShallowSafe(opts) : {};
    const baseOpts = Object.assign({}, o, { warnings: null });
    if (typeof o.baseIsChatIcon === 'function') baseOpts.isChatIcon = o.baseIsChatIcon;
    const out = sanitizeThemeLayer(isPlain(base) ? base : {}, baseOpts);
    if (!isPlain(patch)) return out;
    const cleanPatch = sanitizeThemeLayer(patch, o);
    const isBlank = v => v === null || v === undefined || (typeof v === 'string' && !v.trim());
    for (const k of Object.keys(patch)) {
        if (!LAYER_KEYS.has(k) || BAD_KEYS.has(k)) continue;
        const v = patch[k];
        if (v === null || v === undefined) { delete out[k]; continue; }
        if (k === 'palette' || k === 'fonts' || k === 'variants') {
            if (!isPlain(v)) continue;
            const cur = (hasOwn(out, k) && isPlain(out[k])) ? cloneSafe(out[k]) : {};
            const cp = (hasOwn(cleanPatch, k) && isPlain(cleanPatch[k])) ? cleanPatch[k] : null;
            for (const [rawSk, sv] of Object.entries(v)) {
                if (BAD_KEYS.has(rawSk)) continue;
                const sk = (k === 'fonts' && rawSk === 'heading' && !hasOwn(v, 'display')) ? 'display' : rawSk;
                if (isBlank(sv)) delete cur[sk];
                else if (cp && hasOwn(cp, sk)) cur[sk] = cp[sk];
            }
            if (Object.keys(cur).length) out[k] = cur; else delete out[k];
        } else if (k === 'terms' || k === 'appSkins') {
            if (!isPlain(v)) continue;
            const cur = (hasOwn(out, k) && isPlain(out[k])) ? cloneSafe(out[k]) : {};
            const cp = (hasOwn(cleanPatch, k) && isPlain(cleanPatch[k])) ? cleanPatch[k] : null;
            for (const [ak, av] of Object.entries(v)) {
                if (!isSafeKey(ak) || !APP_ID_RE.test(ak)) continue;
                if (av === null || av === undefined) { delete cur[ak]; continue; }
                if (!isPlain(av)) continue;
                if (k === 'terms' && !hasOwn(cur, ak) && Object.keys(cur).length >= MAX_TERM_APPS) continue;
                const sub = (hasOwn(cur, ak) && isPlain(cur[ak])) ? cloneSafe(cur[ak]) : {};
                const cpSub = (cp && hasOwn(cp, ak) && isPlain(cp[ak])) ? cp[ak] : null;
                for (const [fk, fv] of Object.entries(av)) {
                    if (!isSafeKey(fk)) continue;
                    if (isBlank(fv)) delete sub[fk];
                    else if (cpSub && hasOwn(cpSub, fk)) {
                        if (k === 'terms' && !hasOwn(sub, fk) && Object.keys(sub).length >= 24) continue;
                        sub[fk] = cpSub[fk];
                    }
                }
                if (Object.keys(sub).length) cur[ak] = sub; else delete cur[ak];
            }
            if (Object.keys(cur).length) out[k] = cur; else delete out[k];
        } else if (isBlank(v) || (Array.isArray(v) && !v.some(x => String(x || '').trim()))) {
            delete out[k];
        } else if (hasOwn(cleanPatch, k)) {
            out[k] = cloneSafe(cleanPatch[k]);
        }
    }
    return out;
}

/** Build a nested patch object from a dotted path (e.g. `'palette.accent'`, `'appSkins.chats.label'`). */
export function patchFromPath(path, value) {
    if (typeof path !== 'string' || !path.trim()) return null;
    const parts = path.split('.').map(p => p.trim());
    if (!parts.length || parts.length > 3 || parts.some(p => !p || BAD_KEYS.has(p))) return null;
    const [a, b, c] = parts;
    if (!LAYER_KEYS.has(a)) return null;
    if (parts.length === 1) return { [a]: value };
    if (parts.length === 2) {
        if (a === 'palette' && !PALETTE_KEYS.includes(b)) return null;
        if (a === 'fonts' && !FONT_SLOTS.includes(b)) return null;
        if (a === 'variants' && !hasOwn(APP_VARIANTS, b)) return null;
        if ((a === 'appSkins' || a === 'terms') && !APP_ID_RE.test(b)) return null;
        if (!['palette', 'fonts', 'variants', 'appSkins', 'terms'].includes(a)) return null;
        return { [a]: { [b]: value } };
    }
    if (a === 'appSkins' && APP_ID_RE.test(b) && SKIN_KEYS.includes(c)) return { appSkins: { [b]: { [c]: value } } };
    if (a === 'terms' && APP_ID_RE.test(b) && TERM_KEY_RE.test(c)) return { terms: { [b]: { [c]: value } } };
    return null;
}

/** List all overridden leaf paths in a sanitized theme layer. */
export function listLayerPaths(layer) {
    const out = [];
    if (!isPlain(layer)) return out;
    for (const k of Object.keys(layer)) {
        if (!LAYER_KEYS.has(k) || BAD_KEYS.has(k)) continue;
        const v = layer[k];
        if (k === 'palette' || k === 'fonts' || k === 'variants') {
            if (isPlain(v)) for (const sk of Object.keys(v)) out.push(`${k}.${sk}`);
        } else if (k === 'terms' || k === 'appSkins') {
            if (isPlain(v)) {
                for (const [ak, av] of Object.entries(v)) {
                    if (isPlain(av)) for (const fk of Object.keys(av)) out.push(`${k}.${ak}.${fk}`);
                }
            }
        } else {
            out.push(k);
        }
    }
    return out;
}

/** Collect all free-text fields (and dynamic keys) in a theme layer for spoiler/leak scanning. */
export function themeTextFields(layer, { resolveAsset = null, origin = '' } = {}) {
    if (!isPlain(layer)) return '';
    const bits = [];
    for (const k of ['carrier', 'signalLabel', 'tld', 'currency', 'era']) {
        if (typeof layer[k] === 'string' && layer[k]) bits.push(layer[k]);
    }
    if (typeof layer.customCss === 'string' && layer.customCss) {
        const noData = layer.customCss.replace(RASTER_DATA_INLINE_RE, ' ');
        bits.push(noData);
        const dec = decodeCssEscapes(noData);
        if (dec !== noData) bits.push(dec);
    }
    for (const k of ['weekdays', 'months']) {
        if (Array.isArray(layer[k])) {
            const joined = layer[k].filter(Boolean).map(String).join(' ');
            if (joined) bits.push(joined);
        }
    }
    if (isPlain(layer.terms)) {
        for (const [ak, map] of Object.entries(layer.terms)) {
            if (!isPlain(map)) continue;
            const entries = Object.entries(map).filter(([, v]) => v != null && v !== '');
            if (!entries.length) continue;
            bits.push(ak);
            const akSp = ak.replace(/[_-]+/g, ' ');
            if (akSp !== ak) bits.push(akSp);
            for (const [tk, v] of entries) {
                bits.push(tk);
                const tkSp = tk.replace(/[_-]+/g, ' ');
                if (tkSp !== tk) bits.push(tkSp);
                bits.push(String(v));
            }
        }
    }
    if (isPlain(layer.appSkins)) {
        for (const [ak, sk] of Object.entries(layer.appSkins)) {
            if (!isPlain(sk)) continue;
            const hasVal = Object.values(sk).some(v => v != null && v !== '');
            if (hasVal) {
                bits.push(ak);
                const akSp = ak.replace(/[_-]+/g, ' ');
                if (akSp !== ak) bits.push(akSp);
            }
            if (sk.label) bits.push(String(sk.label));
            if (sk.icon) bits.push(String(sk.icon));
            if (sk.iconImage) {
                const info = iconRefSpoilerInfo(sk.iconImage, { resolveAsset, origin });
                if (info.text) bits.push(info.text);
            }
        }
    }
    return bits.join('\n');
}

/* ------------------------------------------------------------------ 4-Tier Cascade Resolution */

function worldDesignToLayer(wd) {
    if (!isPlain(wd)) return null;
    const norm = normalizeWorldDesign(wd);
    if (norm.source === 'default') return null;
    const def = DEFAULT_WORLD_DESIGN;
    const isFullNorm = hasOwn(wd, 'v') && isPlain(wd.palette)
        && hasOwn(wd.palette, 'bg') && hasOwn(wd.palette, 'surface') && hasOwn(wd.palette, 'ink');
    const diffCol = (a, b) => String(a || '').toLowerCase() !== String(b || '').toLowerCase();
    const keepPal = k => hasOwn(wd.palette, k) && (!isFullNorm || diffCol(norm.palette[k], def.palette[k]));
    const out = {};
    let hasSurfaceDiff = false;
    if (isPlain(wd.palette)) {
        const p = {};
        if (keepPal('bg')) { p.bg = norm.palette.bg; hasSurfaceDiff = true; }
        if (keepPal('surface')) { p.surface = norm.palette.surface; p.card = norm.palette.surface; hasSurfaceDiff = true; }
        if (keepPal('surface2')) { p.surface2 = norm.palette.surface2; p.bar = norm.palette.surface2; hasSurfaceDiff = true; }
        if (keepPal('ink')) { p.fg = norm.palette.ink; hasSurfaceDiff = true; }
        if (keepPal('muted')) { p.muted = norm.palette.muted; hasSurfaceDiff = true; }
        if (keepPal('border')) { p.line = norm.palette.border; hasSurfaceDiff = true; }
        if (keepPal('accent')) p.accent = norm.palette.accent;
        if (keepPal('ok')) p.ok = norm.palette.ok;
        if (keepPal('danger')) p.danger = norm.palette.danger;
        if (Object.keys(p).length) out.palette = p;
    }
    if (hasOwn(wd, 'surfaceMode') && (!isFullNorm || norm.surfaceMode !== def.surfaceMode || hasSurfaceDiff)) {
        out.surfaceMode = norm.surfaceMode;
    }
    if (isPlain(wd.fonts)) {
        const f = {};
        if (hasOwn(wd.fonts, 'heading') && (!isFullNorm || norm.fonts.heading !== def.fonts.heading)) f.display = norm.fonts.heading;
        if (hasOwn(wd.fonts, 'body') && (!isFullNorm || norm.fonts.body !== def.fonts.body)) f.body = norm.fonts.body;
        if (hasOwn(wd.fonts, 'mono') && (!isFullNorm || norm.fonts.mono !== def.fonts.mono)) f.mono = norm.fonts.mono;
        if (Object.keys(f).length) out.fonts = f;
    }
    if (isPlain(wd.shape) && hasOwn(wd.shape, 'radius') && (!isFullNorm || norm.shape.radius !== def.shape.radius)) {
        out.radius = norm.shape.radius;
    }
    if (isPlain(wd.idioms)) {
        if (hasOwn(wd.idioms, 'currency') && (!isFullNorm || norm.idioms.currency !== def.idioms.currency)) {
            out.currency = norm.idioms.currency;
        }
        if (hasOwn(wd.idioms, 'tld') && (!isFullNorm || norm.idioms.tld !== def.idioms.tld)) {
            const t = sanitizeTld(norm.idioms.tld);
            if (t) out.tld = t;
        }
    }
    return Object.keys(out).length ? out : null;
}

const SCALAR_KEYS = [
    'surfaceMode', 'radius', 'iconShape', 'bezel', 'bubbleStyle', 'emojiBank',
    'carrier', 'signalLabel', 'tld', 'currency', 'dateFormat', 'timeFormat', 'era',
];

function applyLayerOnto(theme, sources, layer, sourceName, { recordList = null, cssParts = null } = {}) {
    if (!isPlain(layer)) return;
    const rec = p => { sources[p] = sourceName; if (recordList) recordList.push(p); };
    if (hasOwn(layer, 'pack') && layer.pack) {
        theme.pack = layer.pack;
        rec('pack');
    }
    for (const k of SCALAR_KEYS) {
        if (hasOwn(layer, k)) { theme[k] = layer[k]; rec(k); }
    }
    for (const k of ['weekdays', 'months']) {
        if (hasOwn(layer, k) && Array.isArray(layer[k])) { theme[k] = layer[k].slice(); rec(k); }
    }
    if (isPlain(layer.palette)) {
        for (const k of PALETTE_KEYS) {
            if (hasOwn(layer.palette, k)) { theme.palette[k] = layer.palette[k]; rec(`palette.${k}`); }
        }
    }
    if (isPlain(layer.fonts)) {
        for (const k of FONT_SLOTS) {
            if (hasOwn(layer.fonts, k)) { theme.fonts[k] = layer.fonts[k]; rec(`fonts.${k}`); }
        }
    }
    if (isPlain(layer.variants)) {
        for (const [k, v] of Object.entries(layer.variants)) {
            if (hasOwn(APP_VARIANTS, k)) { theme.variants[k] = v; rec(`variants.${k}`); }
        }
    }
    if (isPlain(layer.terms)) {
        for (const [ak, map] of Object.entries(layer.terms)) {
            if (!isSafeKey(ak) || !isPlain(map)) continue;
            const dst = (hasOwn(theme.terms, ak) && isPlain(theme.terms[ak])) ? theme.terms[ak] : (theme.terms[ak] = {});
            for (const [tk, tv] of Object.entries(map)) {
                if (!isSafeKey(tk)) continue;
                dst[tk] = tv;
                rec(`terms.${ak}.${tk}`);
            }
        }
    }
    if (isPlain(layer.appSkins)) {
        for (const [ak, sk] of Object.entries(layer.appSkins)) {
            if (!isSafeKey(ak) || !isPlain(sk)) continue;
            const dst = (hasOwn(theme.appSkins, ak) && isPlain(theme.appSkins[ak])) ? theme.appSkins[ak] : (theme.appSkins[ak] = {});
            for (const fk of SKIN_KEYS) {
                if (hasOwn(sk, fk)) { dst[fk] = sk[fk]; rec(`appSkins.${ak}.${fk}`); }
            }
        }
    }
    if (typeof layer.customCss === 'string' && layer.customCss.trim()) {
        if (cssParts) cssParts.push(layer.customCss.trim());
        rec('customCss');
    }
}

function clearPackMapEntries(map, sources, prefix) {
    if (!isPlain(map)) return;
    for (const ak of Object.keys(map)) {
        const sub = hasOwn(map, ak) && isPlain(map[ak]) ? map[ak] : null;
        if (!sub) continue;
        for (const fk of Object.keys(sub)) {
            const pk = `${prefix}.${ak}.${fk}`;
            if (sources[pk] === 'pack') {
                delete sub[fk];
                delete sources[pk];
            }
        }
        if (!Object.keys(sub).length) delete map[ak];
    }
}

function applyPackOnto(theme, sources, packId) {
    if (!packId || !hasOwn(THEME_PACKS, packId)) return;
    clearPackMapEntries(theme.terms, sources, 'terms');
    clearPackMapEntries(theme.appSkins, sources, 'appSkins');
    const pk = THEME_PACKS[packId];
    applyLayerOnto(theme, sources, {
        surfaceMode: pk.surfaceMode, palette: pk.palette, fonts: pk.fonts,
        radius: pk.radius, iconShape: pk.iconShape, bezel: pk.bezel,
        bubbleStyle: pk.bubbleStyle, emojiBank: pk.emojiBank,
        carrier: pk.carrier, signalLabel: pk.signalLabel, tld: pk.tld,
        currency: pk.currency, dateFormat: pk.dateFormat, timeFormat: pk.timeFormat,
        variants: pk.variants, terms: pk.terms, appSkins: pk.appSkins,
    }, 'pack');
}

function resolveThemeInternal({
    global: globalRaw = null,
    card: cardRaw = null,
    chat: chatRaw = null,
    phone: phoneRaw = null,
    worldDesign = null,
    appSkins: legacyAppSkins = null,
    phoneLook = null,
    baseApps = null,
    syncWorldDesign = false,
    scope = '.qt-phone',
    origin = '',
    isChatIcon = null,
} = {}) {
    const warnings = [];
    const gLayer = sanitizeThemeLayer(globalRaw, { scope: 'global', origin, isChatIcon, cssScope: scope, warnings });
    const cLayer = sanitizeThemeLayer(cardRaw, { scope: 'card', origin, isChatIcon, cssScope: scope, warnings });
    const chatMergedRaw = isPlain(chatRaw) ? (cloneSafe(chatRaw) || {}) : {};
    if (isPlain(legacyAppSkins)) {
        const mergedSk = {};
        for (const [k, v] of Object.entries(legacyAppSkins)) {
            if (isSafeKey(k) && isPlain(v)) mergedSk[k] = cloneSafe(v) || {};
        }
        if (isPlain(chatMergedRaw.appSkins)) {
            for (const [k, v] of Object.entries(chatMergedRaw.appSkins)) {
                if (isSafeKey(k) && isPlain(v)) {
                    const prev = (hasOwn(mergedSk, k) && isPlain(mergedSk[k])) ? mergedSk[k] : {};
                    mergedSk[k] = Object.assign({}, prev, cloneSafe(v) || {});
                }
            }
        }
        if (Object.keys(mergedSk).length) chatMergedRaw.appSkins = mergedSk;
    }
    const chLayer = sanitizeThemeLayer(chatMergedRaw, { scope: 'chat', origin, cssScope: scope, warnings });
    const pLayer = sanitizeThemeLayer(phoneRaw, { scope: 'phone', origin, cssScope: scope, warnings });

    const theme = cloneSafe(DEFAULT_THEME);
    const sources = Object.create(null);
    sources.pack = 'default';
    for (const k of SCALAR_KEYS) sources[k] = 'default';
    sources.weekdays = 'default';
    sources.months = 'default';
    sources.customCss = 'default';
    for (const k of PALETTE_KEYS) sources[`palette.${k}`] = 'default';
    for (const k of FONT_SLOTS) sources[`fonts.${k}`] = 'default';
    for (const k of Object.keys(APP_VARIANTS)) sources[`variants.${k}`] = 'default';

    // Cascade: default -> global -> [worldDesign] -> card -> chat -> phone.
    // Each tier's pack applies at that tier (just before its own field overrides) so wider
    // overrides cannot corrupt a narrower tier's pack palette.
    const wdLayer = worldDesignToLayer(worldDesign);
    const overrides = { global: [], card: [], chat: [], phone: [] };
    const cssParts = [];
    let winningPack = '';
    const applyTier = (layer, name, reapplyWd) => {
        if (layer.pack && hasOwn(THEME_PACKS, layer.pack)) {
            winningPack = layer.pack;
            applyPackOnto(theme, sources, layer.pack);
            if (reapplyWd && wdLayer) applyLayerOnto(theme, sources, wdLayer, 'worldDesign');
        }
        applyLayerOnto(theme, sources, layer, name, { recordList: overrides[name], cssParts });
    };
    applyTier(gLayer, 'global', false);
    if (wdLayer) applyLayerOnto(theme, sources, wdLayer, 'worldDesign');
    const syncWd = syncWorldDesign === true;
    applyTier(cLayer, 'card', syncWd);
    applyTier(chLayer, 'chat', syncWd);
    applyTier(pLayer, 'phone', syncWd);

    // Fill unset palette slots with clean-light defaults when surfaceMode is light (without a dark bg)
    // or when palette.bg alone is set to a light color, avoiding dark-on-light / white-on-white mixes.
    const pal = theme.palette;
    const isLightColor = c => inkFor(c, '#0f1115') === '#111827';
    const bgIsDefault = sources['palette.bg'] === 'default';
    const wantLightDefaults = (theme.surfaceMode === 'light' && (bgIsDefault || isLightColor(pal.bg)))
        || (!bgIsDefault && isLightColor(pal.bg));
    if (wantLightDefaults) {
        const lightPal = THEME_PACKS['clean-light'].palette;
        for (const k of PALETTE_KEYS) {
            if (sources[`palette.${k}`] === 'default') pal[k] = lightPal[k];
        }
    }
    if (sources['palette.fg'] === 'default' && isLightColor(pal.bg) === isLightColor(pal.fg)) {
        pal.fg = inkFor(pal.bg, pal.bg);
    }

    // Compute WCAG contrast-safe inks.
    pal.accentInk = inkFor(pal.accent, pal.bg);
    pal.accent2Ink = inkFor(pal.accent2, pal.bg);
    pal.okInk = inkFor(pal.ok, pal.bg);
    pal.warnInk = inkFor(pal.warn, pal.bg);
    pal.dangerInk = inkFor(pal.danger, pal.bg);

    const customCss = cssParts.join('\n');
    theme.customCss = customCss;

    const look = Object.assign({}, DEFAULT_PHONE_LOOK, isPlain(phoneLook) ? (cloneSafe(phoneLook) || {}) : {});
    const fs = (typeof look.textSize !== 'boolean' && Number(look.textSize))
        ? Math.min(1.8, Math.max(0.8, Number(look.textSize)))
        : DEFAULT_PHONE_LOOK.textSize;
    const rawFrost = look.frost;
    const fr = (rawFrost !== null && rawFrost !== undefined && rawFrost !== '' && typeof rawFrost !== 'boolean' && Number.isFinite(Number(rawFrost)))
        ? Math.min(0.9, Math.max(0, Number(rawFrost)))
        : DEFAULT_PHONE_LOOK.frost;
    const r = theme.radius;
    const rSm = Math.max(0, Math.round(r * 0.6));
    const fDisp = hasOwn(FONT_STACKS, theme.fonts.display) ? FONT_STACKS[theme.fonts.display] : FONT_STACKS.humanist;
    const fBody = hasOwn(FONT_STACKS, theme.fonts.body) ? FONT_STACKS[theme.fonts.body] : FONT_STACKS.humanist;
    const fMono = hasOwn(FONT_STACKS, theme.fonts.mono) ? FONT_STACKS[theme.fonts.mono] : FONT_STACKS.mono;

    const surfaceOverridden = !!winningPack
        || sources.surfaceMode !== 'default'
        || ['bg', 'surface', 'surface2', 'card', 'bar', 'fg', 'muted', 'line'].some(k => sources[`palette.${k}`] !== 'default');
    const themed = surfaceOverridden || sources['palette.accent'] !== 'default' || sources['fonts.display'] !== 'default' || sources['fonts.body'] !== 'default';

    const cssVars = {
        '--phx-bg': pal.bg,
        '--phx-surface': pal.surface,
        '--phx-surface2': pal.surface2,
        '--phx-surface-2': pal.surface2,
        '--phx-card': pal.card,
        '--phx-bar': pal.bar,
        '--phx-ink': pal.fg,
        '--phx-muted': pal.muted,
        '--phx-border': pal.line,
        '--phx-accent': pal.accent,
        '--phx-accent-ink': pal.accentInk,
        '--phx-accent2': pal.accent2,
        '--phx-accent2-ink': pal.accent2Ink,
        '--phx-ok': pal.ok,
        '--phx-ok-ink': pal.okInk,
        '--phx-warn': pal.warn,
        '--phx-warn-ink': pal.warnInk,
        '--phx-danger': pal.danger,
        '--phx-danger-ink': pal.dangerInk,
        '--phx-font-heading': fDisp,
        '--phx-font-display': fDisp,
        '--phx-font-body': fBody,
        '--phx-font-mono': fMono,
        '--phx-radius': `${r}px`,
        '--phx-radius-sm': `${rSm}px`,
        '--phx-fs': String(fs),
        '--phx-frost': String(fr),
        '--phx-blur': `${Math.round(8 + fr * 14)}px`,
        '--qx-bg': pal.bg,
        '--qx-surface': pal.surface,
        '--qx-surface2': pal.surface2,
        '--qx-card': pal.card,
        '--qx-bar': pal.bar,
        '--qx-fg': pal.fg,
        '--qx-mute': pal.muted,
        '--qx-line': pal.line,
        '--qx-accent': pal.accent,
        '--qx-accent-ink': pal.accentInk,
        '--qx-accent2': pal.accent2,
        '--qx-ok': pal.ok,
        '--qx-warn': pal.warn,
        '--qx-danger': pal.danger,
    };
    // Emit per-app surface overrides only when a pack, worldDesign, or explicit surface/palette override is active,
    // so unthemed phones keep their classic per-app fallback look (cream News, white Mail, yellow Notes, etc.).
    if (surfaceOverridden) {
        cssVars['--phx-app-bg'] = pal.bg;
        cssVars['--phx-app-surface'] = pal.surface;
        cssVars['--phx-app-surface2'] = pal.surface2;
        cssVars['--phx-app-card'] = pal.card;
        cssVars['--phx-app-bar'] = pal.bar;
        cssVars['--phx-app-fg'] = pal.fg;
        cssVars['--phx-app-mute'] = pal.muted;
        cssVars['--phx-app-line'] = pal.line;
    }
    if (sources['fonts.display'] !== 'default') cssVars['--phx-app-font-heading'] = fDisp;
    if (sources['fonts.body'] !== 'default') cssVars['--phx-app-font-body'] = fBody;
    if (sources['palette.accent'] !== 'default') cssVars['--phx-app-accent'] = pal.accent;
    if (sources['palette.accent2'] !== 'default') cssVars['--phx-app-accent2'] = pal.accent2;

    const scheme = (theme.surfaceMode === 'light' || wantLightDefaults) ? 'light' : 'dark';
    const varStr = Object.entries(cssVars).map(([k, v]) => `${k}:${v}`).join(';');
    const cssText = `:root{color-scheme:${scheme};${varStr}}`;

    const resolvedSkins = cloneSafe(theme.appSkins) || {};
    if (Array.isArray(baseApps)) {
        for (const a of baseApps) {
            if (!a || !isSafeKey(a.id)) continue;
            for (const fk of SKIN_KEYS) {
                const pk = `appSkins.${a.id}.${fk}`;
                if (!sources[pk]) sources[pk] = 'default';
            }
        }
    }

    const resolved = {
        theme,
        sources: Object.assign({}, sources),
        overrides,
        cssVars,
        cssText,
        customCss,
        appSkins: resolvedSkins,
        warnings,
        themed,
        surfaceOverridden,
    };
    RESOLVED_THEMES.set(resolved, { cssText, theme });
    return { resolved, layers: { global: gLayer, card: cLayer, chat: chLayer, phone: pLayer } };
}

/**
 * Resolve the 4-tier phone theme cascade (`default -> global -> [worldDesign] -> card -> chat -> phone`),
 * applying each tier's `pack` immediately before that tier's own field overrides.
 * Returns `{ theme, sources, overrides, cssVars, cssText, customCss, appSkins, warnings, themed, surfaceOverridden }`.
 */
export function resolveTheme(opts = {}) {
    return resolveThemeInternal(opts).resolved;
}

/* ------------------------------------------------------------------ Brand, Term & Date Helpers */

const unwrapTheme = t => (t && isPlain(t.theme) && isPlain(t.sources)) ? t.theme : (isPlain(t) ? t : DEFAULT_THEME);

/** Look up a customizable per-app microcopy term with catalog and caller fallback. */
export function appTerm(theme, appId, key, fallback = '') {
    const th = unwrapTheme(theme);
    const aid = String(appId || '');
    const k = String(key || '');
    if (isSafeKey(aid) && isSafeKey(k)) {
        if (isPlain(th.terms) && hasOwn(th.terms, aid) && isPlain(th.terms[aid]) && hasOwn(th.terms[aid], k) && th.terms[aid][k]) {
            return String(th.terms[aid][k]);
        }
        if (hasOwn(DEFAULT_APP_TERMS, aid) && hasOwn(DEFAULT_APP_TERMS[aid], k)) {
            return DEFAULT_APP_TERMS[aid][k] || fallback;
        }
    }
    return fallback;
}

/** Resolve the display brand name of an app across `theme.appSkins` and `apps`. */
export function appLabel(id, theme = null, apps = null, fallback = '') {
    const raw = String(id || '').trim();
    if (!raw || BAD_KEYS.has(raw)) return fallback || raw;
    const th = unwrapTheme(theme);
    const sk = isPlain(th.appSkins) ? th.appSkins : (isPlain(theme) && isPlain(theme.appSkins) ? theme.appSkins : null);
    const list = Array.isArray(apps) ? apps : [];
    const low = raw.toLowerCase();
    const match = list.find(a => a && a.id === raw)
        || list.find(a => a && a.type === raw)
        || list.find(a => a && String(a.id || '').toLowerCase() === low)
        || list.find(a => a && String((a.base && a.base.label) || a.baseLabel || a.label || '').toLowerCase() === low);
    const key = match ? match.id : raw;
    if (sk && isSafeKey(key) && hasOwn(sk, key) && isPlain(sk[key]) && sk[key].label) return String(sk[key].label);
    if (sk && isSafeKey(low) && hasOwn(sk, low) && isPlain(sk[low]) && sk[low].label) return String(sk[low].label);
    if (match && match.label) return String(match.label);
    return fallback || raw;
}

/** Share-sheet destination descriptors using themed `appLabel()` (hook for cross-app sharing). */
export function shareSheetTargets(theme = null, apps = null) {
    const defs = [['chats', 'Messages', '💬'], ['social', 'Social', '📸'], ['mail', 'Mail', '✉️'], ['notes', 'Notes', '📝']];
    const list = Array.isArray(apps) ? apps : [];
    const th = unwrapTheme(theme);
    const skMap = isPlain(th.appSkins) ? th.appSkins : null;
    const out = [];
    for (const [id, fb, ic] of defs) {
        const a = list.find(x => x && (x.id === id || x.type === id));
        if (list.length && (!a || a.disabled)) continue;
        const key = a ? a.id : id;
        const sk = (skMap && isSafeKey(key) && hasOwn(skMap, key) && isPlain(skMap[key])) ? skMap[key] : null;
        const isHidden = (sk && typeof sk.hidden === 'boolean') ? sk.hidden : !!(a && a.hidden === true);
        if (isHidden) continue;
        out.push({ id: key, label: appLabel(key, th, list, fb), icon: (sk && sk.icon) || (a && a.icon) || ic });
    }
    return out;
}

/** Build a compact prompt line listing only renamed, enabled, spoiler-safe apps (`Brands: chats="Chirp", ...`). */
export function renamedBrandsLine(apps, theme = null, { hasSpoiler = null, disabledIds = null } = {}) {
    if (!Array.isArray(apps) || !apps.length) return '';
    const disabled = disabledIds instanceof Set ? disabledIds : new Set(Array.isArray(disabledIds) ? disabledIds : []);
    const th = unwrapTheme(theme);
    const sk = isPlain(th.appSkins) ? th.appSkins : null;
    const parts = [];
    const seen = new Set();
    for (const a of apps) {
        if (!a || !isSafeKey(a.id) || !APP_ID_RE.test(a.id) || seen.has(a.id)) continue;
        if (a.type === 'plot' || a.kind === 'plot' || a.id === 'phxplot') continue;
        const skEntry = (sk && hasOwn(sk, a.id) && isPlain(sk[a.id])) ? sk[a.id] : null;
        const isHidden = (skEntry && typeof skEntry.hidden === 'boolean') ? skEntry.hidden : a.hidden === true;
        if (a.disabled || isHidden || disabled.has(a.id)) continue;
        seen.add(a.id);
        const base = String((a.base && a.base.label) || a.baseLabel || a.defaultLabel || a.label || '').trim();
        const rawCur = String(appLabel(a.id, th, apps, base)).trim();
        const cur = cleanLine(rawCur, APP_LABEL_MAX);
        if (!cur || !base || cur === base) continue;
        if (typeof hasSpoiler === 'function' && (hasSpoiler(rawCur) || (cur !== rawCur && hasSpoiler(cur)))) continue;
        const safe = cur.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        parts.push(`${a.id}="${safe}"`);
    }
    return parts.length ? `Brands: ${parts.join(', ')}` : '';
}

/** Format a story time (`HH:MM`) according to `theme.timeFormat` (`12h` | `24h`). */
export function formatThemeTime(timeStr, theme = null) {
    const raw = String(timeStr || '').trim();
    const m = /^(\d{1,2}):(\d{2})$/.exec(raw);
    if (!m) return raw;
    const h = Math.max(0, Math.min(23, parseInt(m[1], 10)));
    const mi = String(Math.max(0, Math.min(59, parseInt(m[2], 10)))).padStart(2, '0');
    const th = unwrapTheme(theme);
    if (th.timeFormat === '12h') {
        const suffix = h >= 12 ? 'PM' : 'AM';
        const h12 = h % 12 || 12;
        return `${h12}:${mi} ${suffix}`;
    }
    return `${String(h).padStart(2, '0')}:${mi}`;
}

/** Weekday label helper (0 = Monday, matching `DEFAULT_WEEKDAYS` and `world.startWeekday`). */
export function weekdayLabel(index, theme = null) {
    const th = unwrapTheme(theme);
    const i = ((Math.trunc(Number(index) || 0) % 7) + 7) % 7;
    const custom = Array.isArray(th.weekdays) ? th.weekdays[i] : '';
    return (custom && String(custom).trim()) || DEFAULT_WEEKDAYS[i];
}

/** Month label helper (0 = January). */
export function monthLabel(index, theme = null, { short = false } = {}) {
    const th = unwrapTheme(theme);
    const i = ((Math.trunc(Number(index) || 0) % 12) + 12) % 12;
    const custom = Array.isArray(th.months) ? th.months[i] : '';
    if (custom && String(custom).trim()) return String(custom).trim();
    const full = DEFAULT_MONTHS[i];
    return short ? full.slice(0, 3) : full;
}

/** Format the story date using `clock` and theme calendar settings. Never falls back to `April 1`. */
export function formatThemeDate(clock, theme = null, { day = null, startWeekday = 0, short = false } = {}) {
    const ck = isPlain(clock) ? clock : {};
    const th = unwrapTheme(theme);
    const era = th.era ? String(th.era).trim() : '';
    const withEra = s => (era && !s.includes(era)) ? `${s} · ${era}` : s;
    if (ck.dateText && String(ck.dateText).trim()) return withEra(String(ck.dateText).trim());
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ck.date || '').trim());
    if (dm) {
        const y = parseInt(dm[1], 10), mo = parseInt(dm[2], 10), dd = parseInt(dm[3], 10);
        const dt = new Date(0);
        dt.setUTCFullYear(y, mo - 1, dd);
        dt.setUTCHours(0, 0, 0, 0);
        if (!Number.isNaN(dt.getTime()) && dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === dd) {
            const monIdx = (dt.getUTCDay() + 6) % 7; // JS 0=Sun -> 0=Mon
            const wd = weekdayLabel(monIdx, th);
            const p2 = n => String(n).padStart(2, '0');
            const fmt = short ? 'short' : (th.dateFormat || 'long');
            let base;
            if (fmt === 'mdy') base = `${wd}, ${p2(mo)}/${p2(dd)}/${y}`;
            else if (fmt === 'dmy') base = `${wd}, ${p2(dd)}/${p2(mo)}/${y}`;
            else if (fmt === 'ymd') base = `${wd}, ${y}-${p2(mo)}-${p2(dd)}`;
            else if (fmt === 'short') base = `${wd}, ${monthLabel(mo - 1, th, { short: true })} ${dd}`;
            else base = `${wd}, ${monthLabel(mo - 1, th)} ${dd}, ${y}`;
            return withEra(base);
        }
    }
    const dNum = Math.max(1, Math.trunc(Number(day) || Number(ck.day) || 1));
    const wd = weekdayLabel((dNum - 1) + (Number(startWeekday) || 0), th);
    return withEra(`${wd} · Day ${dNum}`);
}

/* ------------------------------------------------------------------ Spoiler Check Helper */

const foldSpoiler = v => String(v || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function hasSpoilerWith(host, m, text) {
    const s = String(text || '');
    if (!s.trim() || !m) return false;
    if (typeof host?.hasPublicSpoiler === 'function' && host.hasPublicSpoiler(m, s)) return true;
    if (typeof host?.containsHiddenSpoiler === 'function' && host.containsHiddenSpoiler(m, s, { includeSecretNames: true })) return true;
    // Conservative fallback for hideFromMe characters/mysteries and unrevealed secret names.
    const low = foldSpoiler(s);
    const camelLow = foldSpoiler(s.replace(/([a-z0-9])([A-Z])/g, '$1 $2'));
    const matchesTerm = raw => {
        const t = foldSpoiler(raw).trim();
        if (t.length < 3) return false;
        if (t.length <= 6 && !/\s/.test(t)) {
            const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
            return re.test(low) || (camelLow !== low && re.test(camelLow));
        }
        return low.includes(t);
    };
    const cast = isPlain(m.cast) ? m.cast : {};
    for (const c of Object.values(cast)) {
        if (!c || typeof c !== 'object') continue;
        if (c.hideFromMe === true) {
            const aliases = Array.isArray(c.aliases) ? c.aliases : [];
            for (const nm of [c.name, c.handle, ...aliases]) if (matchesTerm(nm)) return true;
        }
        if (c.secret && !c.secret.revealed && c.secret.names) {
            const list = Array.isArray(c.secret.names) ? c.secret.names : String(c.secret.names).split(',');
            for (const nm of list) if (matchesTerm(nm)) return true;
        }
        if (c.mystery && c.mystery.hideFromMe && !c.mystery.revealed) {
            for (const fld of [c.mystery.truth, c.mystery.motive, c.mystery.endgame]) if (matchesTerm(fld)) return true;
        }
    }
    return false;
}

function isAssetHiddenFromMe(host, m, it) {
    if (!it || typeof it !== 'object') return false;
    if (it.hideFromMe === true) return true;
    if (!m || !isPlain(m.cast)) return false;
    if (typeof host?.assetAboutIds === 'function') {
        const ids = host.assetAboutIds(m, it);
        if (Array.isArray(ids) && ids.length > 0) return true;
    }
    const isHiddenChar = c => !!(c && typeof c === 'object' && (c.hideFromMe === true || (c.mystery && c.mystery.hideFromMe && !c.mystery.revealed)));
    const checkId = raw => {
        const id = typeof raw === 'string' ? raw.trim() : '';
        if (!id || id === 'shared' || !isSafeKey(id)) return false;
        if (hasOwn(m.cast, id) && isHiddenChar(m.cast[id])) return true;
        return false;
    };
    if (checkId(it.owner)) return true;
    if (typeof it.ownerUid === 'string' && it.ownerUid.trim()) {
        const uid = it.ownerUid.trim();
        for (const c of Object.values(m.cast)) {
            if (c && typeof c === 'object' && (c.uid === uid || (Array.isArray(c.mergedUids) && c.mergedUids.includes(uid))) && isHiddenChar(c)) {
                return true;
            }
        }
    }
    for (const sid of Array.isArray(it.subjectIds) ? it.subjectIds : []) if (checkId(sid)) return true;
    for (const sid of Array.isArray(it.subjects) ? it.subjects : []) if (checkId(sid)) return true;
    return false;
}

function layerHasSpoiler(host, m, layer, origin = '') {
    if (!m || !isPlain(layer)) return false;
    const resolveAsset = host?.resolveAsset || null;
    const isHiddenAsset = it => isAssetHiddenFromMe(host, m, it);
    if (isPlain(layer.appSkins)) {
        for (const sk of Object.values(layer.appSkins)) {
            if (!isPlain(sk) || !sk.iconImage) continue;
            const info = iconRefSpoilerInfo(sk.iconImage, { resolveAsset, isHiddenAsset, origin });
            if (!info.ok || info.hidden) return true;
        }
    }
    return hasSpoilerWith(host, m, themeTextFields(layer, { resolveAsset, origin }));
}

/** Check whether a theme label or text string references a hidden spoiler or unrevealed secret name. */
export function hasThemeSpoilerWith(host, text) {
    return hasSpoilerWith(host, hostMem(host), text);
}

function stripSpoilerFields(layer, isSpoiler, warnings, { resolveAsset = null, isHiddenAsset = null, origin = '' } = {}) {
    const out = cloneSafe(layer) || {};
    let stripped = 0;
    const drop = label => { stripped++; warnings.push(`Stripped ${label} because it referenced a hidden secret or spoiler.`); };
    const keySpoiler = k => isSpoiler(k) || (k.replace(/[_-]+/g, ' ') !== k && isSpoiler(k.replace(/[_-]+/g, ' ')));
    for (const k of ['carrier', 'signalLabel', 'tld', 'currency', 'era']) {
        if (typeof out[k] === 'string' && out[k] && isSpoiler(out[k])) { delete out[k]; drop(k); }
    }
    if (typeof out.customCss === 'string' && out.customCss) {
        const noData = out.customCss.replace(RASTER_DATA_INLINE_RE, ' ');
        const dec = decodeCssEscapes(noData);
        if (isSpoiler(noData) || (dec !== noData && isSpoiler(dec))) { delete out.customCss; drop('customCss'); }
    }
    for (const k of ['weekdays', 'months']) {
        if (!Array.isArray(out[k])) continue;
        const joined = out[k].filter(Boolean).map(String).join(' ');
        if (out[k].some(x => x && isSpoiler(String(x))) || (joined && isSpoiler(joined))) { delete out[k]; drop(k); }
    }
    if (isPlain(out.terms)) {
        for (const [ak, map] of Object.entries(out.terms)) {
            if (!isPlain(map)) continue;
            if (keySpoiler(ak)) { delete out.terms[ak]; drop('a terms app entry'); continue; }
            for (const [tk, tv] of Object.entries(map)) {
                if (keySpoiler(tk)) { delete map[tk]; drop(`a terms.${ak} key`); }
                else if (tv && isSpoiler(String(tv))) { delete map[tk]; drop(`terms.${ak}.${tk}`); }
            }
            if (!Object.keys(map).length) delete out.terms[ak];
        }
        if (!Object.keys(out.terms).length) delete out.terms;
    }
    if (isPlain(out.appSkins)) {
        for (const [ak, sk] of Object.entries(out.appSkins)) {
            if (!isPlain(sk)) continue;
            if (keySpoiler(ak)) { delete out.appSkins[ak]; drop('an appSkins entry'); continue; }
            for (const fk of ['label', 'icon']) {
                if (sk[fk] && isSpoiler(String(sk[fk]))) { delete sk[fk]; drop(`appSkins.${ak}.${fk}`); }
            }
            if (sk.iconImage && !/^data:/i.test(String(sk.iconImage))) {
                const info = iconRefSpoilerInfo(sk.iconImage, { resolveAsset, isHiddenAsset, origin });
                if (!info.ok || info.hidden || (info.text && isSpoiler(info.text))) {
                    delete sk.iconImage;
                    drop(`appSkins.${ak}.iconImage`);
                }
            }
            if (!Object.keys(sk).length) delete out.appSkins[ak];
        }
        if (!Object.keys(out.appSkins).length) delete out.appSkins;
    }
    return { layer: out, stripped };
}

function scrubCssWithoutDataUris(css, scrub) {
    const saved = [];
    const masked = css.replace(RASTER_DATA_INLINE_RE, match => {
        const tok = `__PHX_DATA_URI_${saved.length}__`;
        saved.push(match);
        return tok;
    });
    const scrubbed = String(scrub(masked) ?? '');
    const dec = decodeCssEscapes(scrubbed);
    const decHit = dec !== scrubbed && String(scrub(dec) ?? '') !== dec;
    if (decHit) return { changed: true, drop: true, css: '' };
    if (scrubbed === masked) return { changed: false, drop: false, css };
    const restored = scrubbed.replace(/__PHX_DATA_URI_(\d+)__/g, (m, i) => (saved[Number(i)] !== undefined ? saved[Number(i)] : m));
    return { changed: true, drop: false, css: restored };
}

function scrubLayerCredentials(layer, scrub, { origin = '', warnings = null } = {}) {
    if (typeof scrub !== 'function' || !isPlain(layer)) return { layer: cloneSafe(layer) || {}, redacted: 0 };
    const out = cloneSafe(layer) || {};
    const warn = Array.isArray(warnings) ? warnings : [];
    let redacted = 0;
    const note = label => { redacted++; warn.push(`Redacted credential-like text from ${label}.`); };
    const run = s => String(scrub(s) ?? '');
    const caps = { carrier: 24, signalLabel: 12, currency: 12, era: 40 };
    for (const [k, maxLen] of Object.entries(caps)) {
        if (typeof out[k] !== 'string' || !out[k]) continue;
        const sv = run(out[k]);
        if (sv !== out[k]) {
            const cl = cleanLine(sv, maxLen);
            if (cl) out[k] = cl; else delete out[k];
            note(k);
        }
    }
    if (typeof out.tld === 'string' && out.tld) {
        const sv = run(out.tld);
        if (sv !== out.tld) {
            const t = sanitizeTld(sv);
            if (t) out.tld = t; else delete out.tld;
            note('tld');
        }
    }
    for (const [k, maxLen] of [['weekdays', 18], ['months', 24]]) {
        if (!Array.isArray(out[k])) continue;
        let hit = false;
        const next = out[k].map(x => {
            const raw = String(x || '');
            const sv = run(raw);
            if (sv !== raw) { hit = true; return cleanLine(sv, maxLen); }
            return raw;
        });
        if (hit) {
            if (next.some(Boolean)) out[k] = next; else delete out[k];
            note(k);
        }
    }
    if (isPlain(out.terms)) {
        for (const [ak, map] of Object.entries(out.terms)) {
            if (!isPlain(map)) continue;
            if (run(ak) !== ak) { delete out.terms[ak]; note('a terms app entry'); continue; }
            for (const [tk, tv] of Object.entries(map)) {
                if (run(tk) !== tk) { delete map[tk]; note(`a terms.${ak} key`); continue; }
                if (typeof tv !== 'string' || !tv) continue;
                const sv = run(tv);
                if (sv !== tv) {
                    const cl = cleanLine(sv, 40);
                    if (cl) map[tk] = cl; else delete map[tk];
                    note(`terms.${ak}.${tk}`);
                }
            }
            if (!Object.keys(map).length) delete out.terms[ak];
        }
        if (!Object.keys(out.terms).length) delete out.terms;
    }
    if (isPlain(out.appSkins)) {
        const effOrigin = (typeof origin === 'string' && /^https?:\/\//i.test(origin.trim())) ? origin.trim().replace(/\/+$/, '') : '';
        for (const [ak, sk] of Object.entries(out.appSkins)) {
            if (!isPlain(sk)) continue;
            if (run(ak) !== ak) { delete out.appSkins[ak]; note('an appSkins entry'); continue; }
            if (typeof sk.label === 'string' && sk.label) {
                const sv = run(sk.label);
                if (sv !== sk.label) {
                    const cl = cleanLine(sv, APP_LABEL_MAX);
                    if (cl) sk.label = cl; else delete sk.label;
                    note(`appSkins.${ak}.label`);
                }
            }
            if (typeof sk.icon === 'string' && sk.icon && run(sk.icon) !== sk.icon) {
                delete sk.icon;
                note(`appSkins.${ak}.icon`);
            }
            if (typeof sk.iconImage === 'string' && sk.iconImage && !/^data:/i.test(sk.iconImage.trim())) {
                const rawImg = sk.iconImage.trim();
                const rel = (effOrigin && rawImg.startsWith(effOrigin + '/')) ? rawImg.slice(effOrigin.length) : rawImg;
                const dec = safeDecodeUri(rel);
                if (!dec.ok || run(rel) !== rel || (dec.text !== rel && run(dec.text) !== dec.text)) {
                    delete sk.iconImage;
                    note(`appSkins.${ak}.iconImage`);
                }
            }
            if (!Object.keys(sk).length) delete out.appSkins[ak];
        }
        if (!Object.keys(out.appSkins).length) delete out.appSkins;
    }
    if (typeof out.customCss === 'string' && out.customCss) {
        const cr = scrubCssWithoutDataUris(out.customCss, scrub);
        if (cr.changed) {
            if (cr.drop) {
                delete out.customCss;
            } else {
                const res = sanitizeCustomCss(cr.css, { scope: '.qt-phone' });
                if (res.css) out.customCss = res.css; else delete out.customCss;
            }
            note('customCss');
        }
    }
    return { layer: out, redacted };
}

/* ------------------------------------------------------------------ Host-Adapter CRUD */

const hostOrigin = host => {
    if (typeof host?.origin === 'function') return host.origin() || '';
    if (typeof host?.origin === 'string') return host.origin;
    if (typeof location !== 'undefined' && location.origin && location.origin !== 'null') return location.origin;
    return '';
};
const hostMem = host => (typeof host?.mem === 'function' ? host.mem() : null);
const hostEpoch = host => (typeof host?.chatEpoch === 'function' ? host.chatEpoch() : (host?.state?.chatEpoch ?? 0));
const hostRawSettings = host => (typeof host?.rawSettings === 'function' ? host.rawSettings() : (typeof host?.S === 'function' ? host.S() : {}));
const hostSettings = host => (typeof host?.S === 'function' ? host.S() : hostRawSettings(host));
const hostIsChatIcon = host => {
    const m = hostMem(host);
    const origin = hostOrigin(host);
    const resolveAsset = host?.resolveAsset || null;
    const isHiddenAsset = m ? (it => isAssetHiddenFromMe(host, m, it)) : null;
    return ref => isChatScopedIconImage(ref, { resolveAsset, isHiddenAsset, origin });
};

/** Check whether an `iconImage` ref is chat-scoped (or hidden) using a host adapter. */
export function isChatIconWith(host, ref) {
    return hostIsChatIcon(host)(ref);
}

function snapshotGuard(host, { cardFile = '' } = {}) {
    const m = hostMem(host);
    const epoch = hostEpoch(host);
    const file = typeof cardFile === 'string' ? cardFile : '';
    return {
        m,
        epoch,
        cardFile: file,
        alive: () => hostEpoch(host) === epoch
            && hostMem(host) === m
            && (!file || typeof host?.cardThemeInfo !== 'function' || host.cardThemeInfo()?.file === file),
    };
}

function readChatLegacySkinsRaw(m) {
    if (!m) return {};
    const out = {};
    for (const [k, p] of Object.entries(isPlain(m.appProfiles) ? m.appProfiles : {})) {
        if (!isSafeKey(k) || k.startsWith('x-') || !isPlain(p) || p.source === 'custom') continue;
        const sk = {};
        for (const fk of SKIN_KEYS) if (hasOwn(p, fk) && p[fk] !== undefined) sk[fk] = p[fk];
        if (Object.keys(sk).length) out[k] = sk;
    }
    for (const [k, v] of Object.entries(isPlain(m.appSkins) ? m.appSkins : {})) {
        if (!isSafeKey(k) || !isPlain(v)) continue;
        const prev = (hasOwn(out, k) && isPlain(out[k])) ? out[k] : {};
        const next = Object.assign({}, prev);
        for (const fk of SKIN_KEYS) {
            if (hasOwn(v, fk) && v[fk] !== undefined && v[fk] !== null && !(typeof v[fk] === 'string' && !v[fk].trim())) next[fk] = v[fk];
        }
        if (Object.keys(next).length) out[k] = next;
    }
    return out;
}

function readChatLegacySkins(m, origin) {
    if (!m) return {};
    const out = {};
    for (const [k, p] of Object.entries(isPlain(m.appProfiles) ? m.appProfiles : {})) {
        if (!isSafeKey(k) || k.startsWith('x-') || !isPlain(p) || p.source === 'custom') continue;
        const sk = sanitizeAppSkin(p, { origin });
        if (Object.keys(sk).length) out[k] = sk;
    }
    for (const [k, v] of Object.entries(isPlain(m.appSkins) ? m.appSkins : {})) {
        if (!isSafeKey(k) || !isPlain(v)) continue;
        const sk = sanitizeAppSkin(v, { origin });
        if (Object.keys(sk).length) {
            const prev = (hasOwn(out, k) && isPlain(out[k])) ? out[k] : {};
            out[k] = Object.assign({}, prev, sk);
        }
    }
    return out;
}

function readActiveCardDoc(host) {
    if (typeof host?.activeCardTheme === 'function') return host.activeCardTheme();
    const st = host?.state;
    if (!st || !isPlain(st.cardTheme)) return null;
    const info = typeof host?.cardThemeInfo === 'function' ? host.cardThemeInfo() : null;
    if (info && (!info.available || !isPlain(st.cardThemeMeta) || st.cardThemeMeta.file !== info.file)) return null;
    return st.cardTheme;
}

function readRawLayers(host, ownerId = '') {
    const m = hostMem(host);
    const rawS = hostRawSettings(host);
    const s = hostSettings(host);
    const origin = hostOrigin(host);
    const isChatIcon = hostIsChatIcon(host);
    const oid = ownerId ? normOwnerId(ownerId) : '';
    const phoneRaw = (m && oid && isPlain(m.phoneThemes) && hasOwn(m.phoneThemes, oid)) ? m.phoneThemes[oid] : null;
    return {
        m, s, rawS, origin, isChatIcon, oid,
        globalRaw: rawS && rawS.phoneTheme,
        cardRaw: readActiveCardDoc(host),
        chatRaw: m && isPlain(m.phoneTheme) ? m.phoneTheme : null,
        phoneRaw,
        legacySkinsRaw: readChatLegacySkinsRaw(m),
    };
}

function readLayers(host, ownerId = '') {
    const R = readRawLayers(host, ownerId);
    const global = sanitizeThemeLayer(R.globalRaw, { scope: 'global', origin: R.origin, isChatIcon: R.isChatIcon });
    const card = sanitizeThemeLayer(R.cardRaw, { scope: 'card', origin: R.origin, isChatIcon: R.isChatIcon });
    const legacySkins = readChatLegacySkins(R.m, R.origin);
    const chat = sanitizeThemeLayer(R.chatRaw, { scope: 'chat', origin: R.origin });
    const mergedChatSkins = cloneSafe(legacySkins) || {};
    if (isPlain(chat.appSkins)) {
        for (const [k, v] of Object.entries(chat.appSkins)) {
            const prev = (hasOwn(mergedChatSkins, k) && isPlain(mergedChatSkins[k])) ? mergedChatSkins[k] : {};
            mergedChatSkins[k] = Object.assign({}, prev, v);
        }
    }
    if (Object.keys(mergedChatSkins).length) chat.appSkins = mergedChatSkins;
    const phone = sanitizeThemeLayer(R.phoneRaw, { scope: 'phone', origin: R.origin });
    return { m: R.m, s: R.s, rawS: R.rawS, origin: R.origin, isChatIcon: R.isChatIcon, oid: R.oid, global, card, chat, phone, legacySkins };
}

function finishTheme(host, { saveMem = false, saveSettings = false, refresh = true } = {}) {
    if (host?.state) host.state.themeRev = (Number(host.state.themeRev) || 0) + 1;
    if (saveMem && typeof host?.saveMemory === 'function') host.saveMemory();
    if (saveSettings && typeof host?.saveSettings === 'function') host.saveSettings();
    if (refresh) {
        if (typeof host?.rebuildEngine === 'function') host.rebuildEngine();
        if (typeof host?.refreshPopout === 'function') host.refreshPopout();
        if (typeof host?.decorateAll === 'function') host.decorateAll();
        if (typeof host?.syncSettingsUi === 'function' && saveSettings) host.syncSettingsUi();
    }
}

/** Resolve the active theme for `ownerId` (or chat-wide when omitted) via a host adapter (single sanitization pass). */
export function resolveThemeWith(host, ownerId = '', opts = {}) {
    const R = readRawLayers(host, ownerId);
    const baseApps = Array.isArray(opts?.baseApps) ? opts.baseApps : (typeof host?.baseApps === 'function' ? host.baseApps() : null);
    return resolveTheme({
        global: R.globalRaw,
        card: R.cardRaw,
        chat: R.chatRaw,
        phone: R.phoneRaw,
        appSkins: R.legacySkinsRaw,
        worldDesign: R.m && isPlain(R.m.worldDesign) ? R.m.worldDesign : null,
        phoneLook: R.s && isPlain(R.s.phoneLook) ? R.s.phoneLook : null,
        baseApps,
        syncWorldDesign: !!(opts && opts.syncWorldDesign),
        origin: R.origin,
        isChatIcon: R.isChatIcon,
    });
}

/** Return effective merged `appSkins` for the chat or a specific `ownerId` without running CSS sanitization. */
export function appSkinsNowWith(host, ownerId = '') {
    if (!hostMem(host)) return {};
    const R = readRawLayers(host, ownerId);
    const out = {};
    const sources = Object.create(null);
    const applySkins = (map, srcName, shared) => {
        if (!isPlain(map)) return;
        for (const [ak, v] of Object.entries(map)) {
            if (!isSafeKey(ak) || !APP_ID_RE.test(ak) || !isPlain(v)) continue;
            if (shared && ak.startsWith('x-')) continue;
            const sk = srcName === 'pack'
                ? v
                : sanitizeAppSkin(v, { origin: R.origin, stripChatIcon: shared, isChatIcon: R.isChatIcon });
            const keys = Object.keys(sk);
            if (!keys.length) continue;
            const dst = (hasOwn(out, ak) && isPlain(out[ak])) ? out[ak] : (out[ak] = {});
            for (const fk of SKIN_KEYS) {
                if (hasOwn(sk, fk)) { dst[fk] = sk[fk]; sources[`appSkins.${ak}.${fk}`] = srcName; }
            }
        }
    };
    const applyTierPack = raw => {
        if (!isPlain(raw) || typeof raw.pack !== 'string') return;
        const pk = raw.pack.trim().toLowerCase();
        if (!pk || !hasOwn(THEME_PACKS, pk)) return;
        clearPackMapEntries(out, sources, 'appSkins');
        applySkins(THEME_PACKS[pk].appSkins, 'pack', false);
    };
    applyTierPack(R.globalRaw);
    if (isPlain(R.globalRaw)) applySkins(R.globalRaw.appSkins, 'global', true);
    applyTierPack(R.cardRaw);
    if (isPlain(R.cardRaw)) applySkins(R.cardRaw.appSkins, 'card', true);
    applyTierPack(R.chatRaw);
    applySkins(R.legacySkinsRaw, 'chat', false);
    if (isPlain(R.chatRaw)) applySkins(R.chatRaw.appSkins, 'chat', false);
    applyTierPack(R.phoneRaw);
    if (isPlain(R.phoneRaw)) applySkins(R.phoneRaw.appSkins, 'phone', false);
    return out;
}

/** Resolve an `iconImage` reference using a host adapter. */
export function resolveIconImageWith(host, ref, viewer = null) {
    const m = hostMem(host);
    return resolveIconImage(ref, {
        viewer,
        resolveAsset: host?.resolveAsset || null,
        pictureVisible: host?.pictureVisible || null,
        inferBucket: host?.inferBucket || null,
        hasSpoiler: m ? (t => hasSpoilerWith(host, m, t)) : null,
        isHiddenAsset: m ? (it => isAssetHiddenFromMe(host, m, it)) : null,
        baseImgPath: typeof host?.baseImgPath === 'function' ? host.baseImgPath() : (host?.baseImgPath || 'user/images/'),
        origin: hostOrigin(host),
    });
}

/** Reset and normalize imported Phase 6A theme, layout, and device-state fields on `target`. */
export function normalizeImportedPhoneState(target, imported, {
    origin = '',
    normalizeHomeLayout = null,
    normalizeDeviceState = null,
} = {}) {
    if (!target || typeof target !== 'object') return target;
    const src = isPlain(imported) ? imported : {};
    if (hasOwn(src, 'phoneTheme') && isPlain(src.phoneTheme)) {
        const pt = sanitizeThemeLayer(src.phoneTheme, { scope: 'chat', origin });
        target.phoneTheme = Object.keys(pt).length ? pt : null;
    } else {
        target.phoneTheme = null;
    }
    const themes = {};
    if (hasOwn(src, 'phoneThemes') && isPlain(src.phoneThemes)) {
        for (const [k, v] of Object.entries(src.phoneThemes)) {
            const oid = normOwnerId(k);
            if (!oid || !isPlain(v)) continue;
            const ly = sanitizeThemeLayer(v, { scope: 'phone', origin });
            if (Object.keys(ly).length) themes[oid] = ly;
        }
    }
    target.phoneThemes = themes;
    if (hasOwn(src, 'homeLayout') && src.homeLayout != null && typeof normalizeHomeLayout === 'function') {
        const hl = normalizeHomeLayout(src.homeLayout);
        if (hl) target.homeLayout = hl; else delete target.homeLayout;
    } else {
        delete target.homeLayout;
    }
    const layouts = {};
    if (hasOwn(src, 'homeLayouts') && isPlain(src.homeLayouts) && typeof normalizeHomeLayout === 'function') {
        for (const [k, v] of Object.entries(src.homeLayouts)) {
            const oid = normOwnerId(k);
            if (!oid) continue;
            const hl = normalizeHomeLayout(v);
            if (hl) layouts[oid] = hl;
        }
    }
    target.homeLayouts = layouts;
    const devices = {};
    if (hasOwn(src, 'deviceState') && isPlain(src.deviceState) && typeof normalizeDeviceState === 'function') {
        for (const [k, v] of Object.entries(src.deviceState)) {
            const oid = normOwnerId(k);
            if (!oid || !isPlain(v)) continue;
            devices[oid] = normalizeDeviceState(v, oid);
        }
    }
    target.deviceState = devices;
    return target;
}

/** Build the complete theme-editor view model for Studio (`Apps` tab and `Phone & Look`). */
export function getThemeModelWith(host, ownerId = '') {
    const R = readRawLayers(host, ownerId);
    const baseApps = typeof host?.baseApps === 'function' ? host.baseApps() : [];
    const { resolved, layers } = resolveThemeInternal({
        global: R.globalRaw, card: R.cardRaw, chat: R.chatRaw, phone: R.phoneRaw,
        appSkins: R.legacySkinsRaw,
        worldDesign: R.m && isPlain(R.m.worldDesign) ? R.m.worldDesign : null,
        phoneLook: R.s && isPlain(R.s.phoneLook) ? R.s.phoneLook : null,
        baseApps, origin: R.origin, isChatIcon: R.isChatIcon,
    });
    const cardInfo = typeof host?.cardThemeInfo === 'function' ? host.cardThemeInfo() : { available: false };
    const apps = typeof host?.homeApps === 'function' ? host.homeApps(R.oid) : baseApps;
    const normWd = R.m && isPlain(R.m.worldDesign) ? normalizeWorldDesign(R.m.worldDesign) : null;
    return {
        ownerId: R.oid,
        resolved,
        layers,
        cardInfo,
        phoneLook: Object.assign({}, DEFAULT_PHONE_LOOK, R.s && isPlain(R.s.phoneLook) ? (cloneSafe(R.s.phoneLook) || {}) : {}),
        packs: THEME_PACK_LIST,
        apps,
        worldDesign: normWd,
        hasWorldDesign: !!(normWd && normWd.source !== 'default'),
        catalogs: {
            scopes: THEME_SCOPES,
            surfaceModes: SURFACE_MODES,
            fontStacks: FONT_STACK_LIST,
            iconShapes: ICON_SHAPES,
            bezels: BEZELS,
            bubbleStyles: BUBBLE_STYLES,
            emojiBanks: EMOJI_BANK_IDS,
            dateFormats: DATE_FORMATS,
            timeFormats: TIME_FORMATS,
            appVariants: APP_VARIANTS,
            defaultAppTerms: DEFAULT_APP_TERMS,
            paletteKeys: PALETTE_KEYS,
            skinKeys: SKIN_KEYS,
        },
    };
}

function snapshotChatTheme(m) {
    let apSkins = null;
    if (isPlain(m.appProfiles)) {
        apSkins = Object.create(null);
        for (const [k, p] of Object.entries(m.appProfiles)) {
            if (!isSafeKey(k) || k.startsWith('x-') || !isPlain(p) || p.source === 'custom') continue;
            const rec = Object.create(null);
            for (const fk of SKIN_KEYS) {
                if (hasOwn(p, fk)) rec[fk] = p[fk];
            }
            apSkins[k] = rec;
        }
    }
    return {
        hadPt: hasOwn(m, 'phoneTheme'), pt: cloneSafe(m.phoneTheme),
        hadSk: hasOwn(m, 'appSkins'), sk: cloneSafe(m.appSkins),
        apSkins,
    };
}

function restoreChatTheme(m, prev) {
    if (prev.hadPt) m.phoneTheme = cloneSafe(prev.pt); else delete m.phoneTheme;
    if (prev.hadSk) m.appSkins = cloneSafe(prev.sk); else delete m.appSkins;
    if (prev.apSkins && isPlain(m.appProfiles)) {
        for (const [k, rec] of Object.entries(prev.apSkins)) {
            if (!hasOwn(m.appProfiles, k) || !isPlain(m.appProfiles[k]) || m.appProfiles[k].source === 'custom') continue;
            for (const fk of SKIN_KEYS) {
                if (hasOwn(rec, fk)) m.appProfiles[k][fk] = rec[fk];
                else delete m.appProfiles[k][fk];
            }
        }
    }
}

function writeChatAppSkinsPatch(m, skinPatch, origin, { replace = false, includeCustom = false, warnings = null } = {}) {
    m.appSkins = isPlain(m.appSkins) ? m.appSkins : {};
    const keepCustomSkins = src => {
        const kept = {};
        if (!includeCustom && isPlain(src)) {
            for (const [k, v] of Object.entries(src)) {
                if (isSafeKey(k) && k.startsWith('x-') && isPlain(v)) {
                    const sk = sanitizeAppSkin(v, { origin });
                    if (Object.keys(sk).length) kept[k] = sk;
                }
            }
        }
        return kept;
    };
    const isBuiltInProfile = appId => !appId.startsWith('x-')
        && isPlain(m.appProfiles) && hasOwn(m.appProfiles, appId)
        && isPlain(m.appProfiles[appId]) && m.appProfiles[appId].source !== 'custom';
    if (replace) {
        m.appSkins = keepCustomSkins(m.appSkins);
        if (isPlain(m.appProfiles)) {
            for (const [k, p] of Object.entries(m.appProfiles)) {
                if (p && isSafeKey(k) && !k.startsWith('x-') && p.source !== 'custom') {
                    for (const fk of SKIN_KEYS) delete p[fk];
                }
            }
        }
        if (isPlain(m.phoneTheme)) {
            const keptPt = keepCustomSkins(m.phoneTheme.appSkins);
            if (Object.keys(keptPt).length) m.phoneTheme.appSkins = keptPt;
            else delete m.phoneTheme.appSkins;
        }
    }
    if (isPlain(skinPatch)) {
        for (const [appId, v] of Object.entries(skinPatch)) {
            if (!isSafeKey(appId) || !APP_ID_RE.test(appId)) continue;
            if (v === null) {
                delete m.appSkins[appId];
                if (isBuiltInProfile(appId)) {
                    for (const fk of SKIN_KEYS) delete m.appProfiles[appId][fk];
                }
                if (isPlain(m.phoneTheme) && isPlain(m.phoneTheme.appSkins)) delete m.phoneTheme.appSkins[appId];
                continue;
            }
            if (!isPlain(v)) continue;
            const cur = sanitizeAppSkin(hasOwn(m.appSkins, appId) ? m.appSkins[appId] : null, { origin });
            const clean = sanitizeAppSkin(v, { origin, warnings, appId });
            for (const fk of SKIN_KEYS) {
                if (!hasOwn(v, fk)) continue;
                const isClear = v[fk] === null || v[fk] === undefined || (typeof v[fk] === 'string' && !v[fk].trim());
                if (isClear) delete cur[fk];
                else if (hasOwn(clean, fk)) cur[fk] = clean[fk];
                else continue;
                if (isBuiltInProfile(appId)) delete m.appProfiles[appId][fk];
                if (isPlain(m.phoneTheme) && isPlain(m.phoneTheme.appSkins) && hasOwn(m.phoneTheme.appSkins, appId) && isPlain(m.phoneTheme.appSkins[appId])) {
                    delete m.phoneTheme.appSkins[appId][fk];
                    if (!Object.keys(m.phoneTheme.appSkins[appId]).length) delete m.phoneTheme.appSkins[appId];
                }
            }
            if (Object.keys(cur).length) m.appSkins[appId] = cur; else delete m.appSkins[appId];
        }
    }
    if (isPlain(m.phoneTheme)) {
        if (isPlain(m.phoneTheme.appSkins) && !Object.keys(m.phoneTheme.appSkins).length) delete m.phoneTheme.appSkins;
        if (!Object.keys(m.phoneTheme).length) m.phoneTheme = null;
    }
}

function buildCardDelta(patch, { origin, isChatIcon, warnings }) {
    const clean = sanitizeThemeLayer(patch, { scope: 'card', origin, isChatIcon, warnings });
    const delta = cloneSafe(clean) || {};
    const isKnownNested = (k, sk) => (k === 'palette' ? PALETTE_KEYS.includes(sk)
        : k === 'fonts' ? FONT_SLOTS.includes(sk)
            : hasOwn(APP_VARIANTS, sk));
    for (const k of Object.keys(patch)) {
        if (!LAYER_KEYS.has(k) || BAD_KEYS.has(k)) continue;
        const v = patch[k];
        if (v === null || v === '' || (Array.isArray(v) && !v.some(x => String(x || '').trim()))) {
            delta[k] = null;
        } else if ((k === 'palette' || k === 'fonts' || k === 'variants') && isPlain(v)) {
            const sub = (hasOwn(delta, k) && isPlain(delta[k])) ? cloneSafe(delta[k]) : {};
            for (const [rawSk, sv] of Object.entries(v)) {
                if (BAD_KEYS.has(rawSk) || (sv !== null && sv !== '')) continue;
                const sk = (k === 'fonts' && rawSk === 'heading' && !hasOwn(v, 'display')) ? 'display' : rawSk;
                if (isKnownNested(k, sk)) sub[sk] = null;
            }
            if (Object.keys(sub).length) delta[k] = sub;
        } else if ((k === 'terms' || k === 'appSkins') && isPlain(v)) {
            const sub = (hasOwn(delta, k) && isPlain(delta[k])) ? cloneSafe(delta[k]) : {};
            for (const [ak, av] of Object.entries(v)) {
                if (!isSafeKey(ak) || !APP_ID_RE.test(ak) || ak.startsWith('x-')) continue;
                if (av === null) { sub[ak] = null; continue; }
                if (!isPlain(av)) continue;
                const inner = (hasOwn(sub, ak) && isPlain(sub[ak])) ? cloneSafe(sub[ak]) : {};
                for (const [fk, fv] of Object.entries(av)) {
                    if (!isSafeKey(fk) || (fv !== null && fv !== '')) continue;
                    if (k === 'appSkins' ? SKIN_KEYS.includes(fk) : TERM_KEY_RE.test(fk)) inner[fk] = null;
                }
                if (Object.keys(inner).length) sub[ak] = inner;
            }
            if (Object.keys(sub).length) delta[k] = sub;
        }
    }
    return delta;
}

function forwardCardResult(saved, extra = {}) {
    const out = Object.assign({ ok: !!(saved && saved.ok) }, extra);
    if (saved) {
        if (saved.error) out.error = saved.error;
        if (saved.aborted) out.aborted = true;
        if (saved.file) out.file = saved.file;
        if (saved.info) out.info = saved.info;
        if (saved.unsupportedSchema !== undefined) out.unsupportedSchema = !!saved.unsupportedSchema;
        if (saved.corrupt !== undefined) out.corrupt = !!saved.corrupt;
        if (saved.needsForce !== undefined) out.needsForce = !!saved.needsForce;
        if (typeof saved.status === 'number' && Number.isFinite(saved.status)) out.status = saved.status;
        else if (typeof saved.status === 'string' && saved.status.trim() !== '' && Number.isFinite(Number(saved.status))) out.status = Number(saved.status);
    }
    return out;
}

/** Patch (or replace with `opts.replace`) one of the 4 theme layers (`global`|`card`|`chat`|`phone`). */
export async function patchThemeLayerWith(host, scope, patch, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    if (!THEME_SCOPES.includes(scope)) return { ok: false, error: `Unknown theme scope "${String(scope)}".` };
    if (!isPlain(patch)) return { ok: false, error: 'Theme patch must be a plain object.' };
    const warnings = [];
    const origin = hostOrigin(host);
    const isChatIcon = hostIsChatIcon(host);
    const guard = snapshotGuard(host);

    if (scope === 'global') {
        const rawS = hostRawSettings(host);
        if (!rawS || typeof rawS !== 'object') return { ok: false, error: 'Settings unavailable.' };
        const incoming = sanitizeThemeLayer(patch, { scope: 'global', origin, isChatIcon });
        if (guard.m && o.skipSpoilerCheck !== true && layerHasSpoiler(host, guard.m, incoming, origin)) {
            return { ok: false, blocked: true, spoiler: true, error: 'Refused to save global theme: contains a hidden secret or spoiler.', warnings };
        }
        // Preserve already-saved library assetIds when media has not been scanned yet during unrelated merges.
        const baseIsChatIcon = ref => {
            if (isIconAssetId(ref) && (typeof host?.resolveAsset !== 'function' || !host.resolveAsset(ref))) return false;
            return isChatIcon(ref);
        };
        const next = o.replace
            ? sanitizeThemeLayer(patch, { scope: 'global', origin, isChatIcon, warnings })
            : mergeThemeLayer(rawS.phoneTheme, patch, { scope: 'global', origin, isChatIcon, baseIsChatIcon, warnings });
        rawS.phoneTheme = next;
        finishTheme(host, { saveSettings: true, refresh: o.refresh !== false });
        return { ok: true, scope, layer: cloneSafe(next), warnings };
    }

    if (scope === 'card') {
        if (typeof host?.saveActiveCardTheme !== 'function') return { ok: false, error: 'Card theme storage unavailable.' };
        const info = typeof host?.cardThemeInfo === 'function' ? host.cardThemeInfo() : { available: false };
        if (!info.available) return { ok: false, error: 'No active character card or group chat.', info };
        if (o.expectedFile && info.file !== o.expectedFile) {
            return { ok: false, aborted: true, error: 'Active card or group changed; refusing to overwrite a different theme file.', info };
        }
        const cardGuard = snapshotGuard(host, { cardFile: info.file });
        const payload = o.replace
            ? Object.assign({ schema: THEME_SCHEMA }, sanitizeThemeLayer(patch, { scope: 'card', origin, isChatIcon, warnings }))
            : buildCardDelta(patch, { origin, isChatIcon, warnings });
        if (cardGuard.m && o.skipSpoilerCheck !== true && layerHasSpoiler(host, cardGuard.m, payload, origin)) {
            return { ok: false, blocked: true, spoiler: true, error: 'Refused to save card theme: contains a hidden secret or spoiler.', warnings };
        }
        const saved = await host.saveActiveCardTheme(payload, {
            force: !!o.force,
            replace: !!o.replace,
            expectedFile: o.expectedFile || info.file,
            refresh: false,
        });
        if (!cardGuard.alive()) return { ok: false, aborted: true, error: 'Chat or card changed.', warnings };
        if (!saved || !saved.ok) return forwardCardResult(saved, { scope, warnings });
        finishTheme(host, { refresh: o.refresh !== false });
        const extra = {
            scope,
            layer: sanitizeThemeLayer(saved.data, { scope: 'card', origin, isChatIcon }),
            warnings,
        };
        if (o.includeUndoMeta === true) {
            extra.hadPrevious = !!saved.hadPrevious;
            extra.previous = saved.previous;
        }
        return forwardCardResult(saved, extra);
    }

    const m = guard.m;
    if (!m) return { ok: false, error: 'No active chat.' };

    if (scope === 'chat') {
        if (o.snapshot !== false && typeof host?.snapshot === 'function') host.snapshot('Edit chat theme');
        const hasSkins = hasOwn(patch, 'appSkins');
        const restPatch = cloneSafe(patch) || {};
        delete restPatch.appSkins;
        const base = isPlain(m.phoneTheme) ? (cloneSafe(m.phoneTheme) || {}) : {};
        const prevPtSkins = isPlain(base.appSkins) ? base.appSkins : null;
        delete base.appSkins;
        const next = o.replace
            ? sanitizeThemeLayer(restPatch, { scope: 'chat', origin, warnings })
            : mergeThemeLayer(base, restPatch, { scope: 'chat', origin, warnings });
        if (prevPtSkins && Object.keys(prevPtSkins).length) next.appSkins = prevPtSkins;
        m.phoneTheme = Object.keys(next).length ? next : null;
        if (o.replace || hasSkins) {
            writeChatAppSkinsPatch(m, patch.appSkins === null ? {} : patch.appSkins, origin, {
                replace: !!o.replace || patch.appSkins === null,
                includeCustom: !!o.includeCustom,
                warnings,
            });
        }
        finishTheme(host, { saveMem: true, refresh: o.refresh !== false });
        return { ok: true, scope, layer: readLayers(host, '').chat, warnings };
    }

    // scope === 'phone'
    const rawOwner = o.ownerId !== undefined && o.ownerId !== '' ? o.ownerId : (host?.state?.pop?.pov || '');
    const oid = normOwnerId(rawOwner);
    if (!oid) return { ok: false, error: 'Missing or invalid phone owner ID.' };
    if (o.snapshot !== false && typeof host?.snapshot === 'function') host.snapshot(`Edit ${oid}'s phone theme`);
    m.phoneThemes = isPlain(m.phoneThemes) ? m.phoneThemes : {};
    const cur = hasOwn(m.phoneThemes, oid) ? m.phoneThemes[oid] : {};
    const next = o.replace
        ? sanitizeThemeLayer(patch, { scope: 'phone', origin, warnings })
        : mergeThemeLayer(cur, patch, { scope: 'phone', origin, warnings });
    if (Object.keys(next).length) m.phoneThemes[oid] = next;
    else delete m.phoneThemes[oid];
    finishTheme(host, { saveMem: true, refresh: o.refresh !== false });
    return { ok: true, scope, ownerId: oid, layer: cloneSafe(next), warnings };
}

/** Set a single dotted field (e.g. `'palette.accent'`, `'appSkins.chats.label'`) on a theme layer. */
export async function setThemeFieldWith(host, scope, path, value, opts = {}) {
    const patch = patchFromPath(path, value);
    if (!patch) return { ok: false, error: `Invalid theme field path "${String(path)}".` };
    return patchThemeLayerWith(host, scope, patch, opts);
}

/** Reset (remove) a single dotted field override from a theme layer so it inherits from its parent. */
export async function resetThemeFieldWith(host, scope, path, opts = {}) {
    const patch = patchFromPath(path, null);
    if (!patch) return { ok: false, error: `Invalid theme field path "${String(path)}".` };
    return patchThemeLayerWith(host, scope, patch, opts);
}

/** Clear all overrides on a theme layer (`card` deletes/clears the card theme file; `chat` preserves `x-*` unless `includeCustom`). */
export async function resetThemeLayerWith(host, scope, opts = {}) {
    const o = isPlain(opts) ? copyShallowSafe(opts) : {};
    if (!THEME_SCOPES.includes(scope)) return { ok: false, error: `Unknown theme scope "${String(scope)}".` };
    if (scope === 'card') {
        const info = typeof host?.cardThemeInfo === 'function' ? host.cardThemeInfo() : { available: false };
        if (!info.available) return { ok: false, error: 'No active character card or group chat.', info };
        if (o.expectedFile && info.file !== o.expectedFile) {
            return { ok: false, aborted: true, error: 'Active card or group changed; refusing to modify a different theme file.', info };
        }
        const guard = snapshotGuard(host, { cardFile: info.file });
        if (typeof host?.deleteActiveCardTheme === 'function' && o.deleteFile !== false) {
            const res = await host.deleteActiveCardTheme({ expectedFile: o.expectedFile || info.file, force: !!o.force, refresh: false });
            if (!guard.alive()) return { ok: false, aborted: true, error: 'Chat or card changed.' };
            if (!res || !res.ok) return forwardCardResult(res, { scope });
            finishTheme(host, { refresh: o.refresh !== false });
            return forwardCardResult(res, { scope, deleted: !!res.deleted, layer: {} });
        }
        return patchThemeLayerWith(host, 'card', { appSkins: {} }, Object.assign({}, o, { replace: true }));
    }
    return patchThemeLayerWith(host, scope, {}, Object.assign({}, o, { replace: true }));
}

/** Promote the active chat's theme overrides to the shared character card/group theme file (spoiler-checked & credential-scrubbed). */
export async function promoteChatThemeToCardWith(host, opts = {}) {
    const o = isPlain(opts) ? copyShallowSafe(opts) : {};
    const m0 = hostMem(host);
    if (!m0) return { ok: false, error: 'No active chat.' };
    if (typeof host?.saveActiveCardTheme !== 'function') return { ok: false, error: 'Card theme storage unavailable.' };
    const info = typeof host?.cardThemeInfo === 'function' ? host.cardThemeInfo() : { available: false };
    if (!info.available) return { ok: false, error: 'No active character card or group chat.', info };
    if (o.expectedFile && info.file !== o.expectedFile) {
        return { ok: false, aborted: true, error: 'Active card or group changed; refusing to overwrite a different theme file.', info };
    }
    const guard = snapshotGuard(host, { cardFile: info.file });

    const L = readLayers(host, '');
    const warnings = [];
    const stripped = { customApps: [], chatIcons: [] };
    if (isPlain(L.chat.appSkins)) {
        for (const [ak, sk] of Object.entries(L.chat.appSkins)) {
            if (ak.startsWith('x-')) stripped.customApps.push(ak);
            else if (isPlain(sk) && sk.iconImage && L.isChatIcon(sk.iconImage)) stripped.chatIcons.push(ak);
        }
    }
    if (isPlain(L.chat.terms)) {
        for (const ak of Object.keys(L.chat.terms)) {
            if (ak.startsWith('x-') && !stripped.customApps.includes(ak)) stripped.customApps.push(ak);
        }
    }
    const sanitized = sanitizeThemeLayer(L.chat, {
        scope: 'card', origin: L.origin, isChatIcon: L.isChatIcon,
        stripCustomApps: true, stripChatIcons: true, warnings,
    });
    if (!Object.keys(sanitized).length) {
        return { ok: false, error: 'No shareable chat theme overrides to promote.', warnings, stripped, info };
    }
    if (layerHasSpoiler(host, guard.m, sanitized, L.origin)) {
        return {
            ok: false, blocked: true, spoiler: true,
            error: 'Refused to promote chat theme to card: contains a hidden secret or spoiler.',
            warnings, stripped, info,
        };
    }
    const clean = scrubLayerCredentials(sanitized, host?.scrubCredentials, { origin: L.origin, warnings }).layer;
    if (!Object.keys(clean).length) {
        return { ok: false, error: 'No shareable chat theme overrides to promote.', warnings, stripped, info };
    }
    if (layerHasSpoiler(host, guard.m, clean, L.origin)) {
        return {
            ok: false, blocked: true, spoiler: true,
            error: 'Refused to promote chat theme to card: contains a hidden secret or spoiler.',
            warnings, stripped, info,
        };
    }
    const payload = o.replace ? Object.assign({ schema: THEME_SCHEMA }, clean) : clean;
    const saved = await host.saveActiveCardTheme(payload, {
        force: !!o.force,
        replace: !!o.replace,
        expectedFile: o.expectedFile || info.file,
        refresh: false,
    });
    if (!guard.alive()) return { ok: false, aborted: true, error: 'Chat or card changed.', warnings, stripped };
    if (!saved || !saved.ok) return forwardCardResult(saved, { warnings, stripped });
    finishTheme(host, { refresh: o.refresh !== false });
    return forwardCardResult(saved, { layer: clean, warnings, stripped });
}

/** Copy the active character card/group theme overrides into the current chat layer with undo/epoch safety. */
export async function copyCardThemeToChatWith(host, opts = {}) {
    const o = isPlain(opts) ? copyShallowSafe(opts) : {};
    if (!hostMem(host)) return { ok: false, error: 'No active chat.' };
    const info = typeof host?.cardThemeInfo === 'function' ? host.cardThemeInfo() : { available: false };
    if (!info.available) return { ok: false, error: 'No active character card or group chat.', info };
    if (o.expectedFile && info.file !== o.expectedFile) {
        return { ok: false, aborted: true, error: 'Active card or group changed.', info };
    }
    const guard = snapshotGuard(host, { cardFile: info.file });
    if ((o.reload || !readActiveCardDoc(host)) && typeof host?.readActiveCardTheme === 'function') {
        const rd = await host.readActiveCardTheme({ silent: true, force: !!o.force });
        if (!guard.alive()) return { ok: false, aborted: true, error: 'Chat or card changed.' };
        if (rd && !rd.ok) return forwardCardResult(rd);
    }
    const doc = readActiveCardDoc(host);
    if (!doc) return { ok: false, error: 'No active card theme to copy.', info };
    const warnings = [];
    const clean = sanitizeThemeLayer(doc, { scope: 'card', origin: hostOrigin(host), isChatIcon: hostIsChatIcon(host), warnings });
    if (!Object.keys(clean).length) return { ok: false, error: 'Active card theme has no overrides to copy.', warnings, info };

    const m = guard.m;
    const prev = snapshotChatTheme(m);
    if (typeof host?.snapshot === 'function') host.snapshot('Copy card theme to chat');
    const res = await patchThemeLayerWith(host, 'chat', clean, { replace: !!o.replace, snapshot: false, refresh: o.refresh !== false });
    if (!res.ok) return res;
    const undo = () => {
        if (!guard.alive()) return { ok: false, aborted: true, error: 'Chat changed.' };
        restoreChatTheme(m, prev);
        finishTheme(host, { saveMem: true, refresh: true });
        return { ok: true };
    };
    return { ok: true, applied: listLayerPaths(clean), layer: res.layer, warnings: [...warnings, ...(res.warnings || [])], undo };
}

/* ------------------------------------------------------------------ Theme Pack Export / Inspect / Import */

function fitStackedCssForExport(layers, maxBytes, warnings) {
    const parts = [layers.global, layers.card, layers.chat, layers.phone]
        .map(ly => (isPlain(ly) && typeof ly.customCss === 'string' ? ly.customCss.trim() : ''))
        .filter(Boolean);
    if (!parts.length) return '';
    const joined = parts.join('\n');
    if (byteLengthOf(joined) <= maxBytes) return joined;
    // Prioritize narrowest layers (phone > chat > card > global) so high-priority CSS survives.
    const kept = [];
    let used = 0;
    for (let i = parts.length - 1; i >= 0; i--) {
        const part = parts[i];
        const add = byteLengthOf(part) + (kept.length ? 1 : 0);
        if (used + add <= maxBytes) {
            kept.unshift(part);
            used += add;
        } else if (!kept.length) {
            kept.unshift(sanitizeCustomCss(part, { scope: '.qt-phone', maxBytes }).css);
            break;
        }
    }
    warnings.push(`Stacked custom CSS exceeded ${maxBytes} bytes; omitted wider-layer CSS to keep the exported pack within the per-layer limit.`);
    return kept.filter(Boolean).join('\n');
}

function extractResolvedOverrides(res, layers, warnings) {
    const th = res.theme;
    const src = res.sources || {};
    const isActive = p => hasOwn(src, p) && src[p] !== 'default' && src[p] !== 'pack';
    const out = {};
    if (th.pack && hasOwn(src, 'pack') && src.pack !== 'default') out.pack = th.pack;
    for (const k of SCALAR_KEYS) {
        if (isActive(k)) out[k] = th[k];
    }
    for (const k of ['weekdays', 'months']) {
        if (isActive(k) && Array.isArray(th[k]) && th[k].length) out[k] = th[k].slice();
    }
    const pal = {};
    for (const k of PALETTE_KEYS) if (isActive(`palette.${k}`)) pal[k] = th.palette[k];
    if (Object.keys(pal).length) out.palette = pal;
    const fn = {};
    for (const k of FONT_SLOTS) if (isActive(`fonts.${k}`)) fn[k] = th.fonts[k];
    if (Object.keys(fn).length) out.fonts = fn;
    const vr = {};
    for (const k of Object.keys(APP_VARIANTS)) if (isActive(`variants.${k}`)) vr[k] = th.variants[k];
    if (Object.keys(vr).length) out.variants = vr;
    if (isPlain(th.terms)) {
        const tm = {};
        for (const [ak, map] of Object.entries(th.terms)) {
            if (!isSafeKey(ak) || !isPlain(map)) continue;
            const sub = {};
            for (const [tk, tv] of Object.entries(map)) if (isActive(`terms.${ak}.${tk}`)) sub[tk] = tv;
            if (Object.keys(sub).length) tm[ak] = sub;
        }
        if (Object.keys(tm).length) out.terms = tm;
    }
    if (isPlain(th.appSkins)) {
        const skMap = {};
        for (const [ak, sk] of Object.entries(th.appSkins)) {
            if (!isSafeKey(ak) || !isPlain(sk)) continue;
            const sub = {};
            for (const fk of SKIN_KEYS) if (hasOwn(sk, fk) && isActive(`appSkins.${ak}.${fk}`)) sub[fk] = sk[fk];
            if (Object.keys(sub).length) skMap[ak] = sub;
        }
        if (Object.keys(skMap).length) out.appSkins = skMap;
    }
    const css = fitStackedCssForExport(layers, MAX_CUSTOM_CSS_BYTES, warnings);
    if (css) out.customCss = css;
    return out;
}

/** Export a shareable `'phonesim-theme-pack/v1'` JSON bundle (no credentials, JS, chat-only icons, or spoilers). */
export function exportThemePackWith(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const scope = o.scope === undefined ? 'resolved' : o.scope;
    const warnings = [];
    if (scope !== 'resolved' && !THEME_SCOPES.includes(scope)) {
        return { ok: false, error: `Unknown theme scope "${String(scope)}".`, warnings };
    }
    const R = readRawLayers(host, o.ownerId || '');
    let rawLayer;
    if (scope === 'resolved') {
        const { resolved, layers } = resolveThemeInternal({
            global: R.globalRaw, card: R.cardRaw, chat: R.chatRaw, phone: R.phoneRaw,
            appSkins: R.legacySkinsRaw,
            worldDesign: R.m && isPlain(R.m.worldDesign) ? R.m.worldDesign : null,
            phoneLook: R.s && isPlain(R.s.phoneLook) ? R.s.phoneLook : null,
            origin: R.origin, isChatIcon: R.isChatIcon,
        });
        rawLayer = extractResolvedOverrides(resolved, layers, warnings);
    } else {
        rawLayer = readLayers(host, o.ownerId || '')[scope];
    }
    const clean = sanitizeThemeLayer(rawLayer, {
        scope: 'card', origin: R.origin, isChatIcon: R.isChatIcon,
        stripCustomApps: true, stripChatIcons: true, warnings,
    });
    if (o.includeAppSkins === false) delete clean.appSkins;

    const isSpoiler = R.m ? (t => hasSpoilerWith(host, R.m, t)) : (() => false);
    const isHiddenAsset = R.m ? (it => isAssetHiddenFromMe(host, R.m, it)) : null;
    const spoilerRes = stripSpoilerFields(clean, isSpoiler, warnings, {
        resolveAsset: host?.resolveAsset || null,
        isHiddenAsset,
        origin: R.origin,
    });
    const scrub = typeof host?.scrubCredentials === 'function' ? host.scrubCredentials : null;
    const credRes = scrubLayerCredentials(spoilerRes.layer, scrub, { origin: R.origin, warnings });
    const scrubMeta = (rawVal, maxLen, fieldLabel, fallback = '') => {
        const rawStr = (typeof rawVal === 'string' || typeof rawVal === 'number') ? String(rawVal) : '';
        let hit = false;
        let s = rawStr;
        if (scrub && s) {
            const sv = String(scrub(s) ?? '');
            if (sv !== s) { s = sv; hit = true; }
        }
        let cl = cleanLine(s || fallback, maxLen) || fallback;
        if (scrub && cl) {
            const sv2 = String(scrub(cl) ?? '');
            if (sv2 !== cl) { cl = cleanLine(sv2, maxLen) || fallback; hit = true; }
        }
        if (hit) warnings.push(`Redacted credential-like text from pack ${fieldLabel}.`);
        return { text: cl, raw: rawStr, redacted: hit };
    };
    const nameM = scrubMeta(o.name, 60, 'name', 'Custom Theme Pack');
    const descM = scrubMeta(o.description, 240, 'description', '');
    const authM = scrubMeta(o.author, 60, 'author', '');
    let name = nameM.text;
    let description = descM.text;
    let author = authM.text;
    let strippedCount = spoilerRes.stripped;
    if ((nameM.raw && isSpoiler(nameM.raw)) || isSpoiler(name)) { name = 'Custom Theme Pack'; strippedCount++; warnings.push('Stripped pack name because it referenced a hidden secret or spoiler.'); }
    if ((descM.raw && isSpoiler(descM.raw)) || (description && isSpoiler(description))) { description = ''; strippedCount++; warnings.push('Stripped pack description because it referenced a hidden secret or spoiler.'); }
    if ((authM.raw && isSpoiler(authM.raw)) || (author && isSpoiler(author))) { author = ''; strippedCount++; warnings.push('Stripped pack author because it referenced a hidden secret or spoiler.'); }
    if (o.strictSpoilers && strippedCount > 0) {
        return { ok: false, spoiler: true, error: 'Refused to export theme pack: contains a hidden secret or spoiler.', warnings, stripped: strippedCount };
    }
    const pack = {
        schema: THEME_PACK_SCHEMA,
        name,
        description,
        author,
        exportedAt: new Date().toISOString(),
        theme: credRes.layer,
    };
    let json = JSON.stringify(pack, null, 2);
    if (byteLengthOf(json) > MAX_THEME_PACK_BYTES) {
        const compact = JSON.stringify(pack);
        const compactBytes = byteLengthOf(compact);
        if (compactBytes > MAX_THEME_PACK_BYTES) {
            return {
                ok: false,
                tooLarge: true,
                error: `Exported theme pack exceeds ${MAX_THEME_PACK_BYTES} byte limit (${compactBytes} bytes).`,
                warnings,
                stripped: strippedCount,
            };
        }
        json = compact;
    }
    return { ok: true, pack, json, warnings, stripped: strippedCount };
}

/** Safely parse and validate an imported Theme Pack JSON string or object without executing JS or mutating state. */
export function inspectThemePack(raw, { origin = '', isChatIcon = null, maxBytes = MAX_THEME_PACK_BYTES } = {}) {
    const warnings = [];
    const cap = Math.max(1024, Math.min(MAX_THEME_PACK_BYTES, Number(maxBytes) || MAX_THEME_PACK_BYTES));
    let parsed;
    if (typeof raw === 'string') {
        if (!raw.trim()) return { ok: false, pack: null, summary: null, warnings, error: 'Theme pack is empty.' };
        if (byteLengthOf(raw) > cap) return { ok: false, pack: null, summary: null, warnings, error: `Theme pack exceeds ${cap} byte limit.` };
        try { parsed = JSON.parse(raw); } catch (e) {
            return { ok: false, pack: null, summary: null, warnings, error: `Invalid JSON: ${String(e?.message || e)}` };
        }
    } else if (isPlain(raw)) {
        let serialized = '';
        try { serialized = JSON.stringify(raw); } catch (_e) {
            return { ok: false, pack: null, summary: null, warnings, error: 'Theme pack object is not JSON-serializable.' };
        }
        if (byteLengthOf(serialized) > cap) return { ok: false, pack: null, summary: null, warnings, error: `Theme pack exceeds ${cap} byte limit.` };
        try { parsed = JSON.parse(serialized); } catch (_e) {
            return { ok: false, pack: null, summary: null, warnings, error: 'Theme pack object is not valid JSON.' };
        }
    } else {
        return { ok: false, pack: null, summary: null, warnings, error: 'Theme pack must be a JSON string or plain object.' };
    }
    if (!isPlain(parsed)) return { ok: false, pack: null, summary: null, warnings, error: 'Theme pack root must be a JSON object.' };
    const safe = cloneSafe(parsed);
    if (safe.schema !== THEME_PACK_SCHEMA) {
        return {
            ok: false, pack: null, summary: null, warnings, unsupportedSchema: true,
            error: `Unsupported theme pack schema "${sliceGraphemes(String(safe.schema || '(missing)'), 48)}". Expected "${THEME_PACK_SCHEMA}".`,
        };
    }
    const allowedTop = new Set(['schema', 'name', 'description', 'author', 'exportedAt', 'theme']);
    for (const k of Object.keys(safe)) {
        if (!allowedTop.has(k)) {
            warnings.push(CREDENTIAL_KEY_RE.test(k) ? `Stripped disallowed field "${sliceGraphemes(k, 32)}".` : `Ignored unknown field "${sliceGraphemes(k, 32)}".`);
        }
    }
    if (!isPlain(safe.theme)) {
        return { ok: false, pack: null, summary: null, warnings, error: 'Theme pack is missing a valid "theme" object.' };
    }
    for (const k of Object.keys(safe.theme)) {
        if (!LAYER_KEYS.has(k)) {
            warnings.push(CREDENTIAL_KEY_RE.test(k) ? `Stripped disallowed theme field "${sliceGraphemes(k, 32)}".` : `Ignored unknown theme field "${sliceGraphemes(k, 32)}".`);
        }
    }
    const theme = sanitizeThemeLayer(safe.theme, {
        scope: 'card', origin, isChatIcon, stripCustomApps: true, stripChatIcons: true, warnings,
    });
    const name = cleanLine(safe.name || 'Imported Theme Pack', 60) || 'Imported Theme Pack';
    const description = cleanLine(safe.description || '', 240);
    const author = cleanLine(safe.author || '', 60);
    const fieldPaths = listLayerPaths(theme);
    const termCount = isPlain(theme.terms)
        ? Object.values(theme.terms).reduce((n, mp) => n + (isPlain(mp) ? Object.keys(mp).length : 0), 0)
        : 0;
    const summary = {
        name,
        basePack: theme.pack || '',
        surfaceMode: theme.surfaceMode || (theme.pack && hasOwn(THEME_PACKS, theme.pack) ? THEME_PACKS[theme.pack].surfaceMode : ''),
        paletteCount: isPlain(theme.palette) ? Object.keys(theme.palette).length : 0,
        appSkinCount: isPlain(theme.appSkins) ? Object.keys(theme.appSkins).length : 0,
        variantCount: isPlain(theme.variants) ? Object.keys(theme.variants).length : 0,
        termCount,
        hasCustomCss: !!theme.customCss,
        customCssBytes: theme.customCss ? byteLengthOf(theme.customCss) : 0,
        overrideCount: fieldPaths.length,
        fieldPaths,
    };
    return { ok: true, pack: { schema: THEME_PACK_SCHEMA, name, description, author, theme }, summary, warnings, error: '' };
}

/** Inspect a Theme Pack using host-bound `origin` and `isChatIcon` defaults (preserving caller `opts` overrides). */
export function inspectThemePackWith(host, raw, opts = {}) {
    const o = isPlain(opts) ? copyShallowSafe(opts) : {};
    const merged = { origin: hostOrigin(host), isChatIcon: hostIsChatIcon(host) };
    for (const k of ['origin', 'isChatIcon', 'maxBytes']) {
        if (hasOwn(o, k) && o[k] !== undefined) merged[k] = o[k];
    }
    return inspectThemePack(raw, merged);
}

/** Validate and apply a Theme Pack to `global`, `card`, `chat`, or `phone`. */
export async function importThemePackWith(host, raw, opts = {}) {
    const o = isPlain(opts) ? copyShallowSafe(opts) : {};
    const scope = o.scope === undefined ? 'chat' : o.scope;
    if (!THEME_SCOPES.includes(scope)) {
        return { ok: false, error: `Unknown theme scope "${String(scope)}".`, warnings: [] };
    }
    const inspected = inspectThemePackWith(host, raw);
    if (!inspected.ok) return inspected;
    const cardInfo = scope === 'card' && typeof host?.cardThemeInfo === 'function' ? host.cardThemeInfo() : null;
    const guard = snapshotGuard(host, { cardFile: cardInfo?.file || '' });
    const rawS = scope === 'global' ? hostRawSettings(host) : null;
    const prevGlobal = (scope === 'global' && rawS && typeof rawS === 'object')
        ? { had: hasOwn(rawS, 'phoneTheme'), val: cloneSafe(rawS.phoneTheme) }
        : null;
    const prevChat = (scope === 'chat' && guard.m) ? snapshotChatTheme(guard.m) : null;
    const phoneOid = scope === 'phone' ? normOwnerId(o.ownerId !== undefined && o.ownerId !== '' ? o.ownerId : (host?.state?.pop?.pov || '')) : '';
    const prevPhone = (scope === 'phone' && guard.m && phoneOid)
        ? {
            hadMap: hasOwn(guard.m, 'phoneThemes'),
            had: isPlain(guard.m.phoneThemes) && hasOwn(guard.m.phoneThemes, phoneOid),
            val: (isPlain(guard.m.phoneThemes) && hasOwn(guard.m.phoneThemes, phoneOid)) ? cloneSafe(guard.m.phoneThemes[phoneOid]) : null,
        }
        : null;
    const applied = await patchThemeLayerWith(host, scope, inspected.pack.theme, {
        replace: !!o.replace,
        ownerId: o.ownerId,
        force: !!o.force,
        expectedFile: o.expectedFile,
        includeUndoMeta: scope === 'card',
        refresh: o.refresh !== false,
    });
    const out = Object.assign({}, applied, {
        pack: inspected.pack,
        summary: inspected.summary,
        warnings: [...new Set([...inspected.warnings, ...(applied.warnings || [])])],
    });
    const hadPrevCard = !!out.hadPrevious;
    const prevCard = out.previous;
    delete out.hadPrevious;
    delete out.previous;
    if (applied.ok) {
        if (scope === 'global' && prevGlobal) {
            out.undo = () => {
                const curS = hostRawSettings(host);
                if (!curS || curS !== rawS) return { ok: false, aborted: true, error: 'Settings changed.' };
                if (prevGlobal.had) curS.phoneTheme = cloneSafe(prevGlobal.val); else delete curS.phoneTheme;
                finishTheme(host, { saveSettings: true, refresh: true });
                return { ok: true };
            };
        } else if (scope === 'chat' && prevChat) {
            out.undo = () => {
                if (!guard.alive()) return { ok: false, aborted: true, error: 'Chat changed.' };
                restoreChatTheme(guard.m, prevChat);
                finishTheme(host, { saveMem: true, refresh: true });
                return { ok: true };
            };
        } else if (scope === 'phone' && prevPhone) {
            out.undo = () => {
                if (!guard.alive()) return { ok: false, aborted: true, error: 'Chat changed.' };
                if (!prevPhone.hadMap) delete guard.m.phoneThemes;
                else {
                    guard.m.phoneThemes = isPlain(guard.m.phoneThemes) ? guard.m.phoneThemes : {};
                    if (prevPhone.had) guard.m.phoneThemes[phoneOid] = cloneSafe(prevPhone.val);
                    else delete guard.m.phoneThemes[phoneOid];
                }
                finishTheme(host, { saveMem: true, refresh: true });
                return { ok: true };
            };
        } else if (scope === 'card') {
            const savedFile = applied.file || cardInfo?.file || '';
            out.undo = async () => {
                if (!guard.alive()) return { ok: false, aborted: true, error: 'Chat or card changed.' };
                let r;
                if (hadPrevCard && isPlain(prevCard) && typeof host?.saveActiveCardTheme === 'function') {
                    r = await host.saveActiveCardTheme(prevCard, { replace: true, force: true, expectedFile: savedFile, refresh: false });
                } else if (typeof host?.deleteActiveCardTheme === 'function') {
                    r = await host.deleteActiveCardTheme({ expectedFile: savedFile, refresh: false });
                } else {
                    return { ok: false, error: 'Card theme undo unavailable.' };
                }
                if (!guard.alive()) return { ok: false, aborted: true, error: 'Chat or card changed.' };
                if (!r || !r.ok) return forwardCardResult(r);
                finishTheme(host, { refresh: true });
                return { ok: true };
            };
        }
    }
    return out;
}

/* ------------------------------------------------------------------ Script-Free Preview Doc */

const DEFAULT_PREVIEW_APPS = [
    { id: 'chats', type: 'chats', label: 'Messages', icon: '💬', color: '#34c759' },
    { id: 'phone', type: 'phone', label: 'Phone', icon: '📞', color: '#22c55e' },
    { id: 'news', type: 'news', label: 'News', icon: '📰', color: '#ef4444' },
    { id: 'social', type: 'social', label: 'Social', icon: '📸', color: '#e1306c' },
    { id: 'mail', type: 'mail', label: 'Mail', icon: '✉️', color: '#3b82f6' },
    { id: 'jobs', type: 'board', label: 'Jobs', icon: '💼', color: '#d97706' },
    { id: 'work', type: 'login', label: 'Work', icon: '🔐', color: '#8b5cf6' },
    { id: 'notes', type: 'notes', label: 'Notes', icon: '📝', color: '#f59e0b' },
];

/**
 * Build a zero-token, script-free `srcdoc` preview for `<iframe sandbox="">`
 * (self-contained when external fonts are disabled).
 * When `isExternalFontsEnabled(externalFonts)` is true, emits `THEME_PREVIEW_CSP_FONTS` (widened
 * solely for Google Fonts stylesheets and font files) plus `GOOGLE_FONTS_LINK`; otherwise emits
 * strict offline `THEME_PREVIEW_CSP` with no external links. Non-`data:` icon URLs are omitted in
 * favor of the emoji fallback unless `resolveIcon` returns a `data:` URI.
 */
export function buildThemePreviewDoc({ theme = null, owner = null, apps = null, screen = 'home', sample = null, resolveIcon = null, origin = '', externalFonts = true } = {}) {
    const token = (theme && typeof theme === 'object') ? RESOLVED_THEMES.get(theme) : null;
    const isTrusted = !!(token && token.cssText === theme.cssText && token.theme === theme.theme
        && isPlain(theme.theme) && isPlain(theme.theme.palette) && isPlain(theme.theme.variants));
    const res = isTrusted
        ? theme
        : resolveTheme({ chat: (isPlain(theme) && isPlain(theme.theme)) ? theme.theme : (isPlain(theme) ? theme : null), origin });
    const th = res.theme;
    const safeBg = safeDesignColor(th.palette?.bg, DEFAULT_THEME.palette.bg);
    const safeAccent = safeDesignColor(th.palette?.accent, DEFAULT_THEME.palette.accent);
    const safeAccentInk = safeDesignColor(th.palette?.accentInk, inkFor(safeAccent, safeBg));
    const screenAccentStyle = appId => {
        const sk = (isPlain(th.appSkins) && hasOwn(th.appSkins, appId) && isPlain(th.appSkins[appId])) ? th.appSkins[appId] : null;
        const ac = safeDesignColor(sk && sk.color, safeAccent);
        const acInk = ac === safeAccent ? safeAccentInk : inkFor(ac, safeBg);
        return `--qa-accent:${esc(ac)};--qa-accent-ink:${esc(acInk)}`;
    };
    const safeCustom = res.customCss ? sanitizeCustomCss(res.customCss, { scope: '.qt-phone', maxBytes: MAX_STACKED_CUSTOM_CSS_BYTES }).css : '';
    const smp = isPlain(sample) ? sample : {};
    const ownerName = cleanLine((owner && (owner.name || owner.handle)) || smp.owner || 'Alex', 28) || 'Alex';
    const rawApps = Array.isArray(apps) && apps.length ? apps : DEFAULT_PREVIEW_APPS;
    const list = rawApps
        .filter(a => a && isSafeKey(a.id) && a.type !== 'plot' && a.id !== 'phxplot' && !a.disabled)
        .map(a => {
            const sk = (isPlain(th.appSkins) && hasOwn(th.appSkins, a.id) && isPlain(th.appSkins[a.id])) ? th.appSkins[a.id] : {};
            const rawImg = sk.iconImage || a.iconImage || '';
            const resolvedImg = (rawImg && typeof resolveIcon === 'function') ? String(resolveIcon(rawImg) || '').trim() : String(rawImg || '').trim();
            const img = (resolvedImg && /^data:image\//i.test(resolvedImg) && isSafeLocalRasterUrl(resolvedImg, { origin })) ? resolvedImg : '';
            return {
                id: a.id,
                type: a.type || a.id,
                label: sk.label || a.label || a.id,
                icon: sk.icon || a.icon || '📱',
                color: safeDesignColor(sk.color || a.color, safeAccent),
                iconImage: img,
                hidden: typeof sk.hidden === 'boolean' ? sk.hidden : a.hidden === true,
            };
        })
        .filter(a => !a.hidden);

    const time = formatThemeTime(smp.time || '09:41', th);
    const date = formatThemeDate(smp.clock || { date: '2026-10-14', day: 3 }, th, { day: 3 });
    const carrier = th.carrier || 'Net';
    const sig = th.signalLabel || '';
    const icHtml = a => a.iconImage
        ? `<img class="qt-app-ic-img" src="${esc(a.iconImage)}" alt=""><span class="qt-app-ic-fb">${esc(a.icon)}</span>`
        : esc(a.icon);
    const scr = ['home', 'chat', 'news', 'social', 'jobs', 'work'].includes(screen) ? screen : 'home';
    let bodyHtml = '';
    if (scr === 'chat') {
        const cLbl = appLabel('chats', th, list, 'Messages');
        const enc = appTerm(th, 'chats', 'encrypted', 'Encrypted');
        bodyHtml = `<div class="qt-screen is-active" data-screen="chat">
          <div class="qt-header glass"><div class="qt-header-mainbar"><div class="qt-header-text"><div class="qt-header-main">${esc(smp.contact || 'Sam')}</div><div class="qt-header-sub">${esc(cLbl)} · ${esc(enc)}</div></div></div></div>
          <div class="qt-thread-scroll">
            <div class="qt-row qt-row--left"><div class="qt-bubble"><div class="qt-author">${esc(smp.contact || 'Sam')}</div><div class="qt-text">${esc(smp.left || `Meet at the plaza? (${th.currency}12)`)}</div></div></div>
            <div class="qt-row qt-row--right"><div class="qt-bubble"><div class="qt-text">${esc(smp.right || `On my way — check info${th.tld}`)}</div></div></div>
          </div>
          <div class="qt-input-bar"><div class="qt-input-field"><span class="qt-input-placeholder">${esc(appTerm(th, 'chats', 'placeholder', 'Message'))}</span></div></div>
        </div>`;
    } else if (scr === 'news') {
        const nLbl = appLabel('news', th, list, 'News');
        bodyHtml = `<div class="qt-screen qx qx-news is-active" data-screen="news" data-variant="${esc(th.variants.news)}" style="${screenAccentStyle('news')}">
          <div class="qt-pane" style="padding:0"><div class="qn-mast"><div class="qn-name">${esc(nLbl)}</div><div class="qn-date">${esc(date)}</div></div>
          <div class="qn-ticker"><b>${esc(appTerm(th, 'news', 'breaking', 'BREAKING'))}</b><span>${esc(smp.headline || 'Evening transit schedule shifts downtown')}</span></div>
          <div class="qa-list"><div class="qa-item"><div class="qa-main"><div class="qa-title">${esc(smp.story || 'Harbor lanterns lit ahead of festival')}</div><div class="qa-sub">${esc(nLbl)} · ${esc(time)}</div></div></div></div></div>
        </div>`;
    } else if (scr === 'social') {
        const sLbl = appLabel('social', th, list, 'Social');
        bodyHtml = `<div class="qt-screen qx qx-social is-active" data-screen="social" data-variant="${esc(th.variants.social)}" style="${screenAccentStyle('social')}">
          <div class="qt-pane" style="padding:0"><div class="qs-top"><span class="qs-brand">${esc(sLbl)}</span></div>
          <div class="qs-post"><div class="qs-head"><div class="qs-who"><b>${esc(ownerName)}</b><small>${esc(time)}</small></div></div>
          <div class="qs-media is-text"><span>${esc(smp.post || 'Quiet morning light over the avenue.')}</span></div>
          <div class="qs-likes">42 ${esc(appTerm(th, 'social', 'likes', 'likes'))}</div></div></div>
        </div>`;
    } else if (scr === 'jobs') {
        const jLbl = appLabel('jobs', th, list, 'Jobs');
        bodyHtml = `<div class="qt-screen qx qx-board is-active" data-screen="jobs" data-variant="${esc(th.variants.jobs)}" style="${screenAccentStyle('jobs')}">
          <div class="qt-pane" style="padding:0"><div class="qa-hero"><h2>${esc(jLbl)}</h2><small>2 ${esc(appTerm(th, 'jobs', 'postings', 'open postings'))}</small></div>
          <div class="qa-list"><div class="qa-item qj-card qj-B"><div class="qa-main"><div class="qa-title">${esc(smp.job || 'Courier needed before dusk')}</div><div class="qj-meta"><span class="qj-pay">${esc(th.currency)}120</span></div></div></div></div></div>
        </div>`;
    } else if (scr === 'work') {
        const wLbl = appLabel('work', th, list, 'Work');
        bodyHtml = `<div class="qt-screen qx qx-login is-active" data-screen="work" data-variant="${esc(th.variants.work)}" style="${screenAccentStyle('work')}">
          <div class="qt-pane"><div class="qt-card glass qt-work"><div class="qt-lock">🔐</div><div class="qt-work-name">${esc(wLbl)}</div><div class="qt-field">${esc(ownerName)}</div><div class="qt-signin">${esc(appTerm(th, 'work', 'signIn', 'Sign in'))}</div></div></div>
        </div>`;
    } else {
        const tiles = list.slice(0, 8).map(a => `<div class="qt-app"><div class="qt-app-ic" style="background:${esc(a.color)}">${icHtml(a)}</div><div class="qt-app-lb">${esc(a.label)}</div></div>`).join('');
        bodyHtml = `<div class="qt-screen is-active" data-screen="apps"><div class="qt-pane">
          <div class="qt-home-time">${esc(time)}</div><div class="qt-home-date">${esc(date)}</div>
          <div class="qt-grid">${tiles}</div>
        </div></div>`;
    }
    const baseCss = '*{box-sizing:border-box}html,body{margin:0;padding:0;background:transparent;display:grid;place-items:center;min-height:100%}body{font-family:var(--phx-font-body,system-ui,sans-serif);color:var(--phx-ink,#f3f4f6)}.qt-phone-frame{margin:4px auto}';
    const safeCssText = String(res.cssText || '').replace(/<!--|-->|</g, '');
    const shellTone = th.surfaceMode === 'light' ? 'day' : 'night';
    const useFonts = isExternalFontsEnabled(externalFonts);
    const csp = useFonts ? THEME_PREVIEW_CSP_FONTS : THEME_PREVIEW_CSP;
    const fontLink = useFonts ? GOOGLE_FONTS_LINK : '';
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">${fontLink}<style>${baseCss}${PHONE_CSS_FN()}</style><style data-phx-theme>${safeCssText}</style>${safeCustom ? `<style data-phx-custom>${safeCustom}</style>` : ''}</head><body class="qt-phone"><div class="qt-phone-frame" data-pack="${esc(th.pack || '')}" data-surface="${esc(th.surfaceMode)}" data-bezel="${esc(th.bezel)}" data-icon-shape="${esc(th.iconShape)}" data-bubble="${esc(th.bubbleStyle)}" data-launcher="grid" data-themed="${res.surfaceOverridden ? '1' : '0'}"><div class="qt-phone-shell qt-phone-shell--${shellTone}"><div class="qt-notch"></div><div class="qt-status-bar"><div class="qt-status-side qt-status-left"><span class="qt-status-time">${esc(time)}</span><span class="qt-status-carrier">${esc(carrier)}</span></div><div class="qt-status-spacer"></div><div class="qt-status-side qt-status-right">${sig ? `<span class="qt-status-sig">${esc(sig)}</span>` : ''}<div class="qt-signal"><span></span><span></span><span></span><span></span></div><div class="qt-battery"><div class="qt-battery-body"><div class="qt-battery-level" style="width:84%"></div></div><div class="qt-battery-tip"></div><div class="qt-battery-text">84%</div></div></div></div><div class="qt-screens">${bodyHtml}</div></div></div></body></html>`;
}

/* ------------------------------------------------------------------ aiPropose Provider */

const PROVIDER_FIELDS = deepFreeze([
    {
        key: 'packHint',
        label: 'Theme pack hint',
        type: 'select',
        default: '',
        options: [['', 'Auto (AI picks)'], ...RAW_PACKS.map(p => [p.id, p.label])],
    },
    {
        key: 'includeStyled',
        label: 'Include Styled (palette, fonts, shape, locale)',
        type: 'boolean',
        default: true,
    },
    {
        key: 'includeDeep',
        label: 'Include Deep (variants & app terminology)',
        type: 'boolean',
        default: false,
    },
]);

const PALETTE_LABELS = {
    bg: 'Background', surface: 'Surface', surface2: 'Secondary surface', card: 'Card', bar: 'App bar',
    fg: 'Text ink', muted: 'Muted ink', line: 'Border line', accent: 'Accent', accent2: 'Secondary accent',
    ok: 'Success', warn: 'Warning', danger: 'Danger',
};

/** Create the Phase 6A theme extension provider for `registerThemeProposeProvider`. */
export function createThemeProposeProvider(getHost = null) {
    const pickHost = h => {
        const base = (typeof getHost === 'function' ? getHost() : getHost) || null;
        if (!h || typeof h !== 'object') return base || {};
        if (!base || typeof base !== 'object') return h;
        const sameHost = h.state === base.state && (!h.mem || h.mem === base.mem);
        if (sameHost) return Object.assign({}, base, h);
        const out = Object.assign({}, h);
        if (typeof out.hasPublicSpoiler !== 'function' && typeof base.hasPublicSpoiler === 'function') out.hasPublicSpoiler = base.hasPublicSpoiler;
        if (typeof out.containsHiddenSpoiler !== 'function' && typeof base.containsHiddenSpoiler === 'function') out.containsHiddenSpoiler = base.containsHiddenSpoiler;
        return out;
    };
    const toBool = (v, dflt) => {
        if (v === undefined) return dflt;
        if (typeof v === 'boolean') return v;
        if (typeof v === 'string') {
            const s = v.trim().toLowerCase();
            if (s === 'false' || s === '0' || s === 'no' || s === 'off' || s === '') return false;
            if (s === 'true' || s === '1' || s === 'yes' || s === 'on') return true;
        }
        return !!v;
    };
    const optFlags = (opts, providerOpts) => {
        const po = isPlain(providerOpts) ? providerOpts : {};
        const o = isPlain(opts) ? opts : {};
        const hintRaw = po.packHint ?? o.packHint ?? '';
        const packHint = (typeof hintRaw === 'string' && hasOwn(THEME_PACKS, hintRaw.trim().toLowerCase())) ? hintRaw.trim().toLowerCase() : '';
        const includeStyled = po.includeStyled !== undefined ? toBool(po.includeStyled, true) : toBool(o.includeStyled, true);
        const includeDeep = po.includeDeep !== undefined ? toBool(po.includeDeep, false) : toBool(o.includeDeep, false);
        return { packHint, includeStyled, includeDeep };
    };

    return {
        id: 'phonesim-theme',
        label: 'Theme Packs & Styling',
        fields: PROVIDER_FIELDS,
        promptHint({ m, s, apps, opts, providerOpts } = {}) {
            const { packHint, includeStyled, includeDeep } = optFlags(opts, providerOpts);
            const parts = [
                `Also include "theme": { "pack": one of [${THEME_PACK_IDS.join(', ')}]${packHint ? ` (prefer "${packHint}")` : ''}`,
            ];
            if (includeStyled) {
                parts.push(
                    `"surfaceMode": "${SURFACE_MODES.join('|')}"`,
                    `"palette": { ${PALETTE_KEYS.map(k => `"${k}": "#hex"`).join(', ')} } (only colors worth tailoring)`,
                    `"fonts": { "display": "${FONT_STACK_KEYS.join('|')}", "body": "...", "mono": "mono" }`,
                    `"radius": 0..28`,
                    `"iconShape": "${ICON_SHAPES.join('|')}"`,
                    `"bezel": "${BEZELS.join('|')}"`,
                    `"bubbleStyle": "${BUBBLE_STYLES.join('|')}"`,
                    `"emojiBank": "${EMOJI_BANK_IDS.join('|')}"`,
                    `"carrier": "short name"`,
                    `"signalLabel": "e.g. 5G/AETHER"`,
                    `"tld": ".com"`,
                    `"currency": "$"`,
                    `"dateFormat": "${DATE_FORMATS.join('|')}"`,
                    `"timeFormat": "${TIME_FORMATS.join('|')}"`,
                    `"era": "optional short era label"`,
                );
            }
            if (includeDeep) {
                const optInIds = new Set(['wallet', 'maps', 'voicememos', 'music', 'clock']);
                const hasOptInCtx = Array.isArray(apps) || (m && typeof m === 'object') || (s && typeof s === 'object');
                const includeTermApp = k => {
                    if (!optInIds.has(k) || !hasOptInCtx) return true;
                    if (Array.isArray(apps) && apps.some(a => a && typeof a === 'object' && !a.disabled && (a.id === k || a.type === k))) return true;
                    const hasChatFlag = !!(m && isPlain(m.optInApps) && hasOwn(m.optInApps, k));
                    if (hasChatFlag && m.optInApps[k] === true) return true;
                    if (m && isPlain(m.phoneOptInApps)) {
                        for (const pm of Object.values(m.phoneOptInApps)) {
                            if (isPlain(pm) && hasOwn(pm, k) && pm[k] === true) return true;
                        }
                    }
                    if (!Array.isArray(apps) && !hasChatFlag && s && isPlain(s.optInApps) && hasOwn(s.optInApps, k) && s.optInApps[k] === true) return true;
                    return false;
                };
                const vSpec = Object.entries(APP_VARIANTS).map(([k, vs]) => `"${k}": "${vs.join('|')}"`).join(', ');
                const tSpec = Object.entries(DEFAULT_APP_TERMS)
                    .filter(([k]) => includeTermApp(k))
                    .map(([k, mp]) => `${k}(${Object.keys(mp).slice(0, 5).join(',')})`)
                    .join('; ');
                parts.push(
                    `"variants": { ${vSpec} }`,
                    `"terms": { "<appId>": { "<key>": "short in-world word" } } using keys: ${tSpec}`,
                );
            }
            return `${parts.join(', ')} }. Omit any field that already matches the chosen pack; include only concise overrides worth tailoring. Use only public, spoiler-free world flavor; omit customCss.`;
        },
        parseItems(json, { host, m, opts, providerOpts, warnings = null, onSpoiler = null } = {}) {
            if (!isPlain(json)) return [];
            const rawTheme = isPlain(json.theme) ? (cloneSafe(json.theme) || {}) : (typeof json.pack === 'string' ? { pack: json.pack } : null);
            if (!rawTheme) return [];
            const H = pickHost(host);
            const isSpoiler = txt => hasSpoilerWith(H, m, txt);
            const noteSpoiler = label => {
                if (typeof onSpoiler === 'function') onSpoiler(label);
                if (Array.isArray(warnings)) warnings.push(`Dropped proposed theme field "${label}" because it referenced a hidden detail.`);
            };
            const rawText = themeTextFields(rawTheme);
            if (rawText && isSpoiler(rawText) && typeof onSpoiler === 'function') onSpoiler('theme');
            delete rawTheme.customCss;
            delete rawTheme.appSkins;
            const { includeStyled, includeDeep } = optFlags(opts, providerOpts);
            const clean = sanitizeThemeLayer(rawTheme, { scope: 'chat', allowCustomCss: false });
            const isCard = opts?.target === 'card';
            const readH = (!isCard && m && typeof H.mem !== 'function') ? Object.assign({}, H, { mem: () => m }) : H;
            const nowTheme = isCard
                ? resolveTheme({ card: readActiveCardDoc(H) }).theme
                : resolveThemeWith(readH, '').theme;
            const items = [];
            const push = (path, label, type, group, now, proposed, extra = {}) => {
                const sample = Array.isArray(proposed) ? proposed.join(' ') : String(proposed ?? '');
                if (sample && isSpoiler(sample)) { noteSpoiler(label); return; }
                items.push(Object.assign({
                    id: `theme:${path}`,
                    key: `theme:${path}`,
                    label,
                    type,
                    group,
                    now,
                    proposed,
                    meta: { themeProvider: true, themePath: path },
                }, extra));
            };
            if (clean.pack) {
                push('pack', 'Theme pack', 'select', 'Theme pack', nowTheme.pack || '', clean.pack, {
                    options: [['', 'None (classic)'], ...RAW_PACKS.map(p => [p.id, p.label])],
                });
            }
            if (includeStyled) {
                if (clean.surfaceMode) push('surfaceMode', 'Surface mode', 'select', 'Theme style', nowTheme.surfaceMode, clean.surfaceMode, { options: SURFACE_MODES.map(v => [v, v]) });
                if (isPlain(clean.palette)) {
                    for (const k of PALETTE_KEYS) {
                        if (!hasOwn(clean.palette, k)) continue;
                        const isHex = /^#[0-9a-f]{6}$/i.test(clean.palette[k]);
                        push(`palette.${k}`, `Color · ${PALETTE_LABELS[k] || k}`, isHex ? 'color' : 'text', 'Theme style', nowTheme.palette[k] || '', clean.palette[k]);
                    }
                }
                if (isPlain(clean.fonts)) {
                    for (const k of FONT_SLOTS) {
                        if (!hasOwn(clean.fonts, k)) continue;
                        push(`fonts.${k}`, `Font · ${k}`, 'select', 'Theme style', nowTheme.fonts[k], clean.fonts[k], { options: FONT_STACK_LIST.map(f => [f.id, f.label]) });
                    }
                }
                if (hasOwn(clean, 'radius')) push('radius', 'Corner radius', 'number', 'Theme style', nowTheme.radius, clean.radius, { min: 0, max: 28, step: 1 });
                for (const [k, lbl, list] of [
                    ['iconShape', 'Icon shape', ICON_SHAPES], ['bezel', 'Device bezel', BEZELS],
                    ['bubbleStyle', 'Bubble style', BUBBLE_STYLES], ['emojiBank', 'Emoji bank', EMOJI_BANK_IDS],
                    ['dateFormat', 'Date format', DATE_FORMATS], ['timeFormat', 'Time format', TIME_FORMATS],
                ]) {
                    if (hasOwn(clean, k)) push(k, lbl, 'select', 'Theme style', nowTheme[k], clean[k], { options: list.map(v => [v, v]) });
                }
                for (const [k, lbl] of [['carrier', 'Carrier'], ['signalLabel', 'Signal label'], ['tld', 'Default TLD'], ['currency', 'Currency'], ['era', 'Era label']]) {
                    if (hasOwn(clean, k)) push(k, lbl, 'text', 'Theme style', nowTheme[k] || '', clean[k]);
                }
                for (const [k, lbl] of [['weekdays', 'Custom weekdays'], ['months', 'Custom months']]) {
                    if (hasOwn(clean, k)) push(k, lbl, 'list', 'Theme style', nowTheme[k] || [], clean[k]);
                }
            }
            if (includeDeep) {
                if (isPlain(clean.variants)) {
                    for (const [ak, v] of Object.entries(clean.variants)) {
                        push(`variants.${ak}`, `Layout · ${ak}`, 'select', 'Theme variants', nowTheme.variants[ak] || '', v, { options: APP_VARIANTS[ak].map(x => [x, x]) });
                    }
                }
                if (isPlain(clean.terms)) {
                    for (const [ak, map] of Object.entries(clean.terms)) {
                        if (!hasOwn(DEFAULT_APP_TERMS, ak)) continue;
                        for (const [tk, tv] of Object.entries(map)) {
                            if (!hasOwn(DEFAULT_APP_TERMS[ak], tk)) continue;
                            push(`terms.${ak}.${tk}`, `Term · ${ak}.${tk}`, 'text', 'App terminology', appTerm(nowTheme, ak, tk, ''), tv);
                        }
                    }
                }
            }
            return items;
        },
        async applyItems(items, { host, m, target = 'chat' } = {}) {
            const H = pickHost(host);
            const warnings = [];
            const CLEARABLE_SCALARS = new Set(['pack', 'carrier', 'signalLabel', 'tld', 'currency', 'era']);
            const isClearVal = v => v === null || (typeof v === 'string' && !v.trim());
            let merged = {};
            const clears = new Set();
            let blocked = 0;
            for (const it of Array.isArray(items) ? items : []) {
                if (!isPlain(it)) continue;
                const path = String(it.meta?.themePath || String(it.key || '').replace(/^theme:/, '')).trim();
                if (!path) continue;
                const piece = patchFromPath(path, it.proposed);
                if (!piece || hasOwn(piece, 'appSkins') || hasOwn(piece, 'customCss')) continue;
                const parts = path.split('.').map(p => p.trim());
                const normPath = parts.join('.');
                const pathSample = normPath.replace(/[._-]+/g, ' ');
                const pathBad = !!(pathSample && (hasSpoilerWith(H, m, normPath) || hasSpoilerWith(H, m, pathSample)));
                if (pathBad) {
                    blocked++;
                    warnings.push('Skipped a theme field: contains a hidden detail.');
                    continue;
                }
                const isClearScalar = CLEARABLE_SCALARS.has(normPath);
                const isClearTerm = parts.length === 3 && parts[0] === 'terms'
                    && isSafeKey(parts[1]) && APP_ID_RE.test(parts[1])
                    && isSafeKey(parts[2]) && TERM_KEY_RE.test(parts[2])
                    && !(target === 'card' && parts[1].startsWith('x-'));
                if (isClearVal(it.proposed) && (isClearScalar || isClearTerm)) {
                    clears.add(normPath);
                    if (isClearScalar) {
                        delete merged[normPath];
                    } else if (isPlain(merged.terms) && hasOwn(merged.terms, parts[1]) && isPlain(merged.terms[parts[1]])) {
                        delete merged.terms[parts[1]][parts[2]];
                        if (!Object.keys(merged.terms[parts[1]]).length) delete merged.terms[parts[1]];
                        if (!Object.keys(merged.terms).length) delete merged.terms;
                    }
                    continue;
                }
                const pieceSample = themeTextFields(piece, { resolveAsset: H.resolveAsset || null, origin: hostOrigin(H) });
                const rawSample = Array.isArray(it.proposed) ? it.proposed.join(' ') : (isPlain(it.proposed) ? '' : String(it.proposed ?? ''));
                if ((pieceSample && hasSpoilerWith(H, m, pieceSample)) || (rawSample && hasSpoilerWith(H, m, rawSample))) {
                    blocked++;
                    warnings.push(`Skipped theme field "${path}": contains a hidden detail.`);
                    continue;
                }
                const nextMerged = mergeThemeLayer(merged, piece, { scope: target === 'card' ? 'card' : 'chat', allowCustomCss: false, warnings });
                if (isClearScalar && hasOwn(nextMerged, normPath)) clears.delete(normPath);
                if (parts[0] === 'terms' && isPlain(nextMerged.terms)) {
                    for (const cp of [...clears]) {
                        if (!cp.startsWith('terms.')) continue;
                        const [, ak, tk] = cp.split('.');
                        if (hasOwn(nextMerged.terms, ak) && isPlain(nextMerged.terms[ak]) && hasOwn(nextMerged.terms[ak], tk)) clears.delete(cp);
                    }
                }
                merged = nextMerged;
            }
            const appliedCount = listLayerPaths(merged).length + clears.size;
            if (blocked > 0 && !appliedCount) {
                return { ok: false, error: 'Refused to apply theme fields: contained a hidden detail.', appliedCount: 0, themePatch: null, warnings };
            }
            if (!appliedCount) return { ok: true, appliedCount: 0, themePatch: null, warnings };
            let patchOut = merged;
            if (clears.size) {
                patchOut = cloneSafe(merged) || {};
                for (const cp of clears) {
                    if (CLEARABLE_SCALARS.has(cp)) {
                        patchOut[cp] = null;
                    } else {
                        const [, ak, tk] = cp.split('.');
                        if (!isPlain(patchOut.terms)) patchOut.terms = {};
                        if (!hasOwn(patchOut.terms, ak) || !isPlain(patchOut.terms[ak])) patchOut.terms[ak] = {};
                        patchOut.terms[ak][tk] = null;
                    }
                }
            }
            if (target === 'card') {
                // ai-generators.js merges themePatch into saveActiveCardThemeWith atomically and owns disk undo.
                return { ok: true, appliedCount, themePatch: patchOut, warnings };
            }
            if (!m || typeof m !== 'object') return { ok: false, error: 'No active chat.', appliedCount: 0, themePatch: null, warnings };
            const epoch = hostEpoch(H);
            const hadPrev = hasOwn(m, 'phoneTheme');
            const prev = cloneSafe(m.phoneTheme);
            const next = mergeThemeLayer(isPlain(m.phoneTheme) ? m.phoneTheme : {}, patchOut, { scope: 'chat', warnings });
            m.phoneTheme = Object.keys(next).length ? next : null;
            if (H.state) H.state.themeRev = (Number(H.state.themeRev) || 0) + 1;
            const undo = () => {
                if (hostEpoch(H) !== epoch || (typeof H.mem === 'function' && H.mem() !== m)) {
                    return { ok: false, aborted: true, error: 'Chat changed.' };
                }
                if (hadPrev) m.phoneTheme = cloneSafe(prev); else delete m.phoneTheme;
                if (H.state) H.state.themeRev = (Number(H.state.themeRev) || 0) + 1;
                return { ok: true };
            };
            return { ok: true, appliedCount, themePatch: patchOut, undo, warnings };
        },
    };
}

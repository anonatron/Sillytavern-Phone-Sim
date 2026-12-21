// Shared World Design Brief token contract for custom apps, base apps, the OS shell,
// App Kits, and INTERNAL cards. Pure, zero-DOM; token CSS emits no external URLs,
// and GOOGLE_FONTS_LINK is injected only by document builders when isExternalFontsEnabled(externalFonts) is true.
import { contrastInk, parseColor } from './ui-helpers.js';

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

export const WORLD_DESIGN_VERSION = 1;
export const SURFACE_MODES = Object.freeze(['dark', 'light', 'frosted']);
export const WORLD_DESIGN_SOURCES = Object.freeze(['default', 'ai', 'user']);

/** Coerce `externalFonts` (default-on): `undefined`/`null` -> `true`; `false`/`0`/`NaN`/`'false'`/`'0'`/`'no'`/`'off'` -> `false`. */
export function isExternalFontsEnabled(v) {
    if (v === undefined || v === null) return true;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
    if (typeof v === 'string') {
        const s = v.trim().toLowerCase();
        if (s === 'false' || s === '0' || s === 'no' || s === 'off') return false;
        return true;
    }
    return true;
}

/** Single source of truth for open-source SIL OFL Google Fonts loaded when `isExternalFontsEnabled` is true. */
export const GOOGLE_FONTS_URL = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Playfair+Display:ital,wght@0,400;0,500;0,600;0,700;1,500;1,600&family=Space+Grotesk:wght@400;500;600;700&family=Quicksand:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap';
export const GOOGLE_FONTS_LINK = `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${GOOGLE_FONTS_URL}" referrerpolicy="no-referrer">`;

/** Open-source web-font pairings backed by local/system fallbacks (no URLs or @import inside stacks). */
export const FONT_STACKS = Object.freeze({
    geometric: '"Space Grotesk", "Avenir Next", Futura, "Century Gothic", "Segoe UI", system-ui, -apple-system, sans-serif',
    humanist: '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", "Liberation Sans", "Noto Sans", sans-serif',
    serif: '"Playfair Display", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif',
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
    display: '"Space Grotesk", "Trebuchet MS", "Gill Sans", Optima, "Avenir Next", system-ui, sans-serif',
    rounded: '"Quicksand", ui-rounded, "Hiragino Maru Gothic ProN", Comfortaa, "Segoe UI", system-ui, sans-serif',
});

/** Subtle CSS-only surface textures (no url(), no external assets, no data URIs). */
export const TEXTURES = Object.freeze({
    none: Object.freeze({ label: 'None', image: 'none', size: 'auto' }),
    paper: Object.freeze({
        label: 'Paper',
        image: 'repeating-linear-gradient(23deg, rgba(128,120,100,0.03) 0 1px, transparent 1px 6px), repeating-linear-gradient(-37deg, rgba(128,120,100,0.025) 0 1px, transparent 1px 9px)',
        size: 'auto',
    }),
    grain: Object.freeze({
        label: 'Grain',
        image: 'radial-gradient(rgba(128,128,128,0.07) 0.6px, transparent 0.6px), radial-gradient(rgba(128,128,128,0.05) 0.6px, transparent 0.6px)',
        size: '7px 7px, 11px 11px',
    }),
    scanlines: Object.freeze({
        label: 'Scanlines',
        image: 'repeating-linear-gradient(0deg, transparent 0 2px, rgba(128,128,128,0.065) 2px 4px)',
        size: 'auto',
    }),
    grid: Object.freeze({
        label: 'Grid',
        image: 'linear-gradient(to right, rgba(128,128,128,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(128,128,128,0.08) 1px, transparent 1px)',
        size: '16px 16px',
    }),
    glass: Object.freeze({
        label: 'Glass',
        image: 'linear-gradient(135deg, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0.01) 50%, rgba(255,255,255,0.05) 100%)',
        size: 'auto',
    }),
    brushed: Object.freeze({
        label: 'Brushed',
        image: 'repeating-linear-gradient(90deg, rgba(255,255,255,0.025) 0 1px, transparent 1px 3px, rgba(0,0,0,0.025) 3px 4px)',
        size: 'auto',
    }),
});

export const ELEVATIONS = Object.freeze({
    flat: 'none',
    low: '0 1px 3px rgba(0,0,0,0.18)',
    medium: '0 4px 12px rgba(0,0,0,0.28)',
    high: '0 10px 24px rgba(0,0,0,0.38)',
    crisp: '2px 2px 0 var(--phx-border)',
    glow: '0 0 12px color-mix(in srgb, var(--phx-accent) 30%, transparent)',
});

const ELEVATION_ALIASES = Object.freeze({
    none: 'flat',
    subtle: 'low',
    soft: 'medium',
    deep: 'high',
    hard: 'crisp',
    neon: 'glow',
});

const FONT_ALIASES = Object.freeze({
    sans: 'humanist',
    'sans-serif': 'humanist',
    system: 'humanist',
    monospace: 'mono',
    code: 'mono',
    terminal: 'mono',
    grotesk: 'geometric',
    round: 'rounded',
});

const DEFAULT_ACCENT = '#3b82f6';
const DEFAULT_BG = '#10131a';

function deepFreeze(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    Object.freeze(obj);
    for (const v of Object.values(obj)) deepFreeze(v);
    return obj;
}

export const DEFAULT_WORLD_DESIGN = deepFreeze({
    v: WORLD_DESIGN_VERSION,
    era: 'contemporary',
    techLevel: 'modern smartphones',
    motif: 'clean utilitarian mobile',
    surfaceMode: 'dark',
    palette: {
        bg: DEFAULT_BG,
        surface: '#181d27',
        surface2: '#222938',
        ink: '#eef2f7',
        muted: '#94a3b8',
        accent: DEFAULT_ACCENT,
        accentInk: contrastInk(DEFAULT_ACCENT, { backdrop: DEFAULT_BG }),
        border: 'rgba(148, 163, 184, 0.22)',
        danger: '#ef4444',
        ok: '#22c55e',
    },
    fonts: { heading: 'humanist', body: 'humanist', mono: 'mono' },
    shape: { radius: 12, borderWidth: 1, elevation: 'low', texture: 'none' },
    idioms: {
        currency: '$',
        units: 'metric',
        dateFormat: 'YYYY-MM-DD',
        tld: '.com',
        brandRegister: 'everyday practical',
        microcopyTone: 'concise, natural',
    },
    avoid: ['generic neon-purple SaaS cards', 'real-world trademarks'],
    updatedAt: null,
    source: 'default',
});

/** Return a fresh mutable clone of `DEFAULT_WORLD_DESIGN`. */
export function defaultWorldDesign() {
    return JSON.parse(JSON.stringify(DEFAULT_WORLD_DESIGN));
}

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_RE = /^rgba?\(\s*(\d{1,3}(?:\.\d+)?)(%?)\s*[, ]\s*(\d{1,3}(?:\.\d+)?)(%?)\s*[, ]\s*(\d{1,3}(?:\.\d+)?)(%?)(?:\s*[,/]\s*(\d+(?:\.\d+)?|\.\d+)(%?))?\s*\)$/i;
const HSL_RE = /^hsla?\(\s*([+-]?\d{1,4}(?:\.\d+)?)(?:deg)?\s*[, ]\s*(\d{1,3}(?:\.\d+)?)%\s*[, ]\s*(\d{1,3}(?:\.\d+)?)%(?:\s*[,/]\s*(\d+(?:\.\d+)?|\.\d+)(%?))?\s*\)$/i;
const NAMED_COLORS = new Set(['transparent', 'white', 'black']);

/** Strict CSS color validator (hex, rgb/rgba, hsl/hsla, or transparent/white/black). Rejects injection tokens. */
export function safeDesignColor(val, fallback = '#3b82f6') {
    if (typeof val !== 'string') return fallback;
    const s = val.trim();
    if (!s || s.length > 48) return fallback;
    if (NAMED_COLORS.has(s.toLowerCase())) return s.toLowerCase();
    if (HEX_RE.test(s)) return s;
    const rm = RGB_RE.exec(s);
    if (rm) {
        const okCh = (n, pct) => { const v = Number(n); return Number.isFinite(v) && v >= 0 && v <= (pct ? 100 : 255); };
        const okA = rm[7] == null || (Number.isFinite(Number(rm[7])) && Number(rm[7]) >= 0 && Number(rm[7]) <= (rm[8] ? 100 : 1));
        if (okCh(rm[1], rm[2]) && okCh(rm[3], rm[4]) && okCh(rm[5], rm[6]) && okA) return s;
        return fallback;
    }
    const lm = HSL_RE.exec(s);
    if (lm) {
        const h = Number(lm[1]); const sat = Number(lm[2]); const lit = Number(lm[3]);
        const okA = lm[4] == null || (Number.isFinite(Number(lm[4])) && Number(lm[4]) >= 0 && Number(lm[4]) <= (lm[5] ? 100 : 1));
        if (Number.isFinite(h) && sat >= 0 && sat <= 100 && lit >= 0 && lit <= 100 && okA) return s;
        return fallback;
    }
    return fallback;
}

function sliceSafe(str, maxLen) {
    let n = Math.max(0, Math.floor(maxLen));
    if (str.length <= n) return str;
    if (n > 0) {
        const hi = str.charCodeAt(n - 1);
        const lo = str.charCodeAt(n);
        if (hi >= 0xD800 && hi <= 0xDBFF && lo >= 0xDC00 && lo <= 0xDFFF) n -= 1;
    }
    return str.slice(0, n);
}

let _graphemeSeg;
export function sliceGraphemes(str, max) {
    const s = String(str == null ? '' : str);
    const lim = Math.max(0, Math.floor(max));
    if (!s || !lim) return '';
    if (_graphemeSeg === undefined) {
        try {
            _graphemeSeg = (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function')
                ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
                : null;
        } catch (e) { _graphemeSeg = null; }
    }
    if (_graphemeSeg) {
        let out = '';
        let n = 0;
        for (const part of _graphemeSeg.segment(s)) {
            out += part.segment;
            if (++n >= lim) break;
        }
        return out;
    }
    return Array.from(s).slice(0, lim).join('');
}

function cleanText(val, maxLen, fallback = '') {
    if (val === undefined || val === null) return fallback;
    if (typeof val !== 'string' && typeof val !== 'number') return fallback;
    let s = String(val).replace(/[\u0000-\u001f\u007f]+/g, ' ');
    for (let pass = 0; pass < 8; pass++) {
        const next = s
            .replace(/<\/?\s*(?:style|script|link|iframe|object|embed|meta)\b[^>]*>?/gi, '')
            .replace(/@import\b/gi, '')
            .replace(/@font-face\b/gi, '')
            .replace(/\burl\s*\([^)]*\)?/gi, '')
            .replace(/\bexpression\s*\([^)]*\)?/gi, '')
            .replace(/javascript\s*:/gi, '');
        if (next === s) break;
        s = next;
    }
    s = s.replace(/\s+/g, ' ').trim();
    if (!s) return fallback;
    return sliceSafe(s, maxLen).trim();
}

function isTranslucentColor(color) {
    if (color === 'transparent') return true;
    const pc = parseColor(color);
    return !!(pc && pc.a < 1);
}

function inkFor(color, bg) {
    const backdrop = bg === 'transparent' ? DEFAULT_BG : bg;
    return contrastInk(color === 'transparent' ? backdrop : color, { backdrop });
}

function normFont(val, fallback) {
    if (typeof val !== 'string') return fallback;
    const k = val.trim().toLowerCase();
    if (hasOwn(FONT_STACKS, k)) return k;
    if (hasOwn(FONT_ALIASES, k)) return FONT_ALIASES[k];
    return fallback;
}

function normElevation(val, fallback) {
    if (typeof val !== 'string') return fallback;
    const k = val.trim().toLowerCase();
    if (hasOwn(ELEVATIONS, k)) return k;
    if (hasOwn(ELEVATION_ALIASES, k)) return ELEVATION_ALIASES[k];
    return fallback;
}

function normTexture(val, fallback) {
    if (typeof val !== 'string') return fallback;
    const k = val.trim().toLowerCase();
    return hasOwn(TEXTURES, k) ? k : fallback;
}

function normRadius(val, fallback) {
    if (val === undefined || val === null || val === '' || typeof val === 'boolean') return fallback;
    if (typeof val === 'string') {
        const k = val.trim().toLowerCase();
        if (k === 'none' || k === 'square') return 0;
        if (k === 'sharp') return 2;
        if (k === 'subtle' || k === 'sm') return 6;
        if (k === 'medium' || k === 'md') return 12;
        if (k === 'soft' || k === 'lg' || k === 'rounded') return 16;
        if (k === 'pill') return 22;
        const m = /^(\d{1,3}(?:\.\d+)?)(?:px)?$/.exec(k);
        if (!m) return fallback;
        val = Number(m[1]);
    }
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    return Math.max(0, Math.min(28, Math.round(val)));
}

function normBorderWidth(val, fallback) {
    if (val === undefined || val === null || val === '' || typeof val === 'boolean') return fallback;
    if (typeof val === 'string') {
        const m = /^(\d{1,3}(?:\.\d+)?)(?:px)?$/.exec(val.trim().toLowerCase());
        if (!m) return fallback;
        val = Number(m[1]);
    }
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    return Math.max(0, Math.min(4, Math.round(val * 2) / 2));
}

function normAvoid(val, fallback) {
    if (val === undefined || val === null) return fallback.slice();
    const list = Array.isArray(val) ? val : (typeof val === 'string' ? val.split(/[,;\n]+/) : null);
    if (!list) return fallback.slice();
    const seen = new Set();
    const out = [];
    for (const it of list) {
        const c = cleanText(it, 80, '');
        if (!c) continue;
        const low = c.toLowerCase();
        if (seen.has(low)) continue;
        seen.add(low);
        out.push(c);
        if (out.length >= 12) break;
    }
    return out;
}

/**
 * Normalize and sanitize a World Design Brief (or merge a partial patch onto `base`).
 * Computes a WCAG contrast-safe `palette.accentInk` via `contrastInk` when omitted or invalid.
 */
export function normalizeWorldDesign(raw, base = null) {
    const seed = base && isPlain(base) ? normalizeWorldDesign(base, null) : defaultWorldDesign();
    if (!isPlain(raw)) return seed;
    const rp = isPlain(raw.palette) ? raw.palette : {};
    const rf = isPlain(raw.fonts) ? raw.fonts : {};
    const rs = isPlain(raw.shape) ? raw.shape : {};
    const ri = isPlain(raw.idioms) ? raw.idioms : {};

    const bg = hasOwn(rp, 'bg') ? safeDesignColor(rp.bg, seed.palette.bg) : seed.palette.bg;
    const surface = hasOwn(rp, 'surface') ? safeDesignColor(rp.surface, seed.palette.surface) : seed.palette.surface;
    const surface2 = hasOwn(rp, 'surface2') ? safeDesignColor(rp.surface2, seed.palette.surface2) : seed.palette.surface2;
    const ink = hasOwn(rp, 'ink') ? safeDesignColor(rp.ink, seed.palette.ink) : seed.palette.ink;
    const muted = hasOwn(rp, 'muted') ? safeDesignColor(rp.muted, seed.palette.muted) : seed.palette.muted;
    const accent = hasOwn(rp, 'accent') ? safeDesignColor(rp.accent, seed.palette.accent) : seed.palette.accent;
    const border = hasOwn(rp, 'border') ? safeDesignColor(rp.border, seed.palette.border) : seed.palette.border;
    const danger = hasOwn(rp, 'danger') ? safeDesignColor(rp.danger, seed.palette.danger) : seed.palette.danger;
    const ok = hasOwn(rp, 'ok') ? safeDesignColor(rp.ok, seed.palette.ok) : seed.palette.ok;

    const autoInk = inkFor(accent, bg);
    const bgChangedTranslucent = hasOwn(rp, 'bg') && bg !== seed.palette.bg && isTranslucentColor(accent);
    let accentInk;
    if (hasOwn(rp, 'accentInk') && typeof rp.accentInk === 'string' && rp.accentInk.trim()) {
        accentInk = safeDesignColor(rp.accentInk, autoInk);
    } else if (hasOwn(rp, 'accentInk') || (hasOwn(rp, 'accent') && accent !== seed.palette.accent) || bgChangedTranslucent || !base) {
        accentInk = autoInk;
    } else {
        accentInk = seed.palette.accentInk || autoInk;
    }

    const rawMode = typeof raw.surfaceMode === 'string' ? raw.surfaceMode.trim().toLowerCase() : '';
    const surfaceMode = SURFACE_MODES.includes(rawMode) ? rawMode : seed.surfaceMode;
    const rawSrc = typeof raw.source === 'string' ? raw.source.trim().toLowerCase() : '';
    const source = WORLD_DESIGN_SOURCES.includes(rawSrc) ? rawSrc : seed.source;
    const updatedAt = hasOwn(raw, 'updatedAt')
        ? (raw.updatedAt != null && Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0 ? Math.round(Number(raw.updatedAt)) : null)
        : seed.updatedAt;

    const tldRaw = hasOwn(ri, 'tld') ? cleanText(ri.tld, 20, seed.idioms.tld) : seed.idioms.tld;
    const tld = tldRaw && !tldRaw.startsWith('.') && /^[a-z0-9-]+$/i.test(tldRaw) ? '.' + tldRaw : tldRaw;

    return {
        v: WORLD_DESIGN_VERSION,
        era: hasOwn(raw, 'era') ? cleanText(raw.era, 80, seed.era) : seed.era,
        techLevel: hasOwn(raw, 'techLevel') ? cleanText(raw.techLevel, 100, seed.techLevel) : seed.techLevel,
        motif: hasOwn(raw, 'motif') ? cleanText(raw.motif, 160, seed.motif) : seed.motif,
        surfaceMode,
        palette: { bg, surface, surface2, ink, muted, accent, accentInk, border, danger, ok },
        fonts: {
            heading: hasOwn(rf, 'heading') ? normFont(rf.heading, seed.fonts.heading) : seed.fonts.heading,
            body: hasOwn(rf, 'body') ? normFont(rf.body, seed.fonts.body) : seed.fonts.body,
            mono: hasOwn(rf, 'mono') ? normFont(rf.mono, seed.fonts.mono) : seed.fonts.mono,
        },
        shape: {
            radius: hasOwn(rs, 'radius') ? normRadius(rs.radius, seed.shape.radius) : seed.shape.radius,
            borderWidth: hasOwn(rs, 'borderWidth') ? normBorderWidth(rs.borderWidth, seed.shape.borderWidth) : seed.shape.borderWidth,
            elevation: hasOwn(rs, 'elevation') ? normElevation(rs.elevation, seed.shape.elevation) : seed.shape.elevation,
            texture: hasOwn(rs, 'texture') ? normTexture(rs.texture, seed.shape.texture) : seed.shape.texture,
        },
        idioms: {
            currency: hasOwn(ri, 'currency') ? cleanText(ri.currency, 24, seed.idioms.currency) : seed.idioms.currency,
            units: hasOwn(ri, 'units') ? cleanText(ri.units, 32, seed.idioms.units) : seed.idioms.units,
            dateFormat: hasOwn(ri, 'dateFormat') ? cleanText(ri.dateFormat, 32, seed.idioms.dateFormat) : seed.idioms.dateFormat,
            tld,
            brandRegister: hasOwn(ri, 'brandRegister') ? cleanText(ri.brandRegister, 80, seed.idioms.brandRegister) : seed.idioms.brandRegister,
            microcopyTone: hasOwn(ri, 'microcopyTone') ? cleanText(ri.microcopyTone, 80, seed.idioms.microcopyTone) : seed.idioms.microcopyTone,
        },
        avoid: hasOwn(raw, 'avoid') ? normAvoid(raw.avoid, seed.avoid) : seed.avoid.slice(),
        updatedAt,
        source,
    };
}

/** Construct a normalized World Design Brief stamped with `source` and `updatedAt`. */
export function buildWorldDesign(raw, { source = 'ai', base = null, updatedAt = Date.now() } = {}) {
    const patch = {};
    if (isPlain(raw)) {
        for (const k of Object.keys(raw)) {
            if (!BAD_KEYS.has(k)) patch[k] = raw[k];
        }
    }
    patch.source = source;
    patch.updatedAt = updatedAt;
    return normalizeWorldDesign(patch, base);
}

/** Collect all free-text fields of a World Design Brief (for spoiler/leak checks). */
export function worldDesignTextFields(wd) {
    if (!wd || typeof wd !== 'object') return '';
    const id = wd.idioms || {};
    return [
        wd.era, wd.techLevel, wd.motif,
        id.currency, id.units, id.dateFormat, id.tld, id.brandRegister, id.microcopyTone,
        ...(Array.isArray(wd.avoid) ? wd.avoid : [wd.avoid]),
    ].filter(Boolean).join('\n');
}

/**
 * Emit the compact shared CSS token and primitive layer (`--phx-*`, `--qx-*`, and `.phx-*`).
 * Only strictly validated colors, clamped numbers, and allowlisted constants are interpolated.
 */
export function worldDesignCss(wd, { appAccent = '' } = {}) {
    const d = normalizeWorldDesign(wd);
    const p = d.palette;
    const ovAccent = appAccent ? safeDesignColor(appAccent, '') : '';
    const accent = ovAccent || p.accent;
    const accentInk = ovAccent ? inkFor(accent, p.bg) : p.accentInk;
    const dangerInk = inkFor(p.danger, p.bg);
    const fh = FONT_STACKS[d.fonts.heading] || FONT_STACKS.humanist;
    const fb = FONT_STACKS[d.fonts.body] || FONT_STACKS.humanist;
    const fm = FONT_STACKS[d.fonts.mono] || FONT_STACKS.mono;
    const tex = TEXTURES[d.shape.texture] || TEXTURES.none;
    const shadow = ELEVATIONS[d.shape.elevation] || ELEVATIONS.low;
    const r = d.shape.radius;
    const rSm = Math.max(0, Math.round(r * 0.6));
    const bw = d.shape.borderWidth;
    const scheme = d.surfaceMode === 'light' ? 'light' : 'dark';
    const frostCss = d.surfaceMode === 'frosted'
        ? '.phx-head,.phx-card{backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}'
        : '';
    const texApply = d.shape.texture !== 'none'
        ? '.phx-app,.phx-textured{background-image:var(--phx-texture);background-size:var(--phx-texture-size)}'
        : '.phx-textured{background-image:none}';

    return `:root{color-scheme:${scheme};--accent:${accent};`
        + `--phx-bg:${p.bg};--phx-surface:${p.surface};--phx-surface2:${p.surface2};--phx-surface-2:${p.surface2};`
        + `--phx-ink:${p.ink};--phx-muted:${p.muted};--phx-accent:${accent};--phx-accent-ink:${accentInk};`
        + `--phx-border:${p.border};--phx-danger:${p.danger};--phx-ok:${p.ok};`
        + `--phx-font-heading:${fh};--phx-font-body:${fb};--phx-font-mono:${fm};`
        + `--phx-radius:${r}px;--phx-radius-sm:${rSm}px;--phx-border-w:${bw}px;--phx-shadow:${shadow};`
        + `--phx-texture:${tex.image};--phx-texture-size:${tex.size};`
        + `--qx-bg:${p.bg};--qx-card:${p.surface};--qx-bar:${p.surface2};--qx-fg:${p.ink};`
        + `--qx-mute:${p.muted};--qx-accent:${accent};--qx-accent-ink:${accentInk};--qx-line:${p.border}}`
        + `*{box-sizing:border-box}`
        + `html,body{margin:0;padding:0;height:100%;background:var(--phx-bg);color:var(--phx-ink);font-family:var(--phx-font-body);font-size:13px;line-height:1.4}`
        + `h1,h2,h3,h4{font-family:var(--phx-font-heading);margin:0;line-height:1.2}`
        + `.phx-app{display:flex;flex-direction:column;min-height:100%;max-height:100vh;overflow:hidden;background-color:var(--phx-bg);color:var(--phx-ink)}`
        + `.phx-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px;background:var(--phx-surface);border-bottom:var(--phx-border-w) solid var(--phx-border);position:sticky;top:0;z-index:2}`
        + `.phx-body{flex:1;min-height:0;overflow-y:auto;padding:10px 12px}`
        + `.phx-tabs{display:flex;gap:6px;padding:8px 12px;overflow-x:auto;border-bottom:var(--phx-border-w) solid var(--phx-border);background:var(--phx-surface)}`
        + `.phx-tab{border:var(--phx-border-w) solid var(--phx-border);background:transparent;color:var(--phx-muted);font:inherit;font-size:12px;padding:5px 10px;border-radius:var(--phx-radius-sm);cursor:pointer;white-space:nowrap}`
        + `.phx-tab.is-on,.phx-tab.on,.phx-tab[aria-selected="true"]{background:var(--phx-accent);color:var(--phx-accent-ink);border-color:var(--phx-accent);font-weight:600}`
        + `.phx-card{background:var(--phx-surface);border:var(--phx-border-w) solid var(--phx-border);border-radius:var(--phx-radius);box-shadow:var(--phx-shadow);padding:10px 12px}`
        + `.phx-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:var(--phx-border-w) solid var(--phx-accent);background:var(--phx-accent);color:var(--phx-accent-ink);font:inherit;font-weight:600;padding:7px 12px;border-radius:var(--phx-radius-sm);cursor:pointer}`
        + `.phx-btn:disabled{opacity:.5;cursor:not-allowed}`
        + `.phx-btn--ghost{background:var(--phx-surface2);color:var(--phx-ink);border-color:var(--phx-border)}`
        + `.phx-btn--danger{background:var(--phx-danger);border-color:var(--phx-danger);color:${dangerInk}}`
        + `.phx-input{width:100%;background:var(--phx-surface2);color:var(--phx-ink);border:var(--phx-border-w) solid var(--phx-border);border-radius:var(--phx-radius-sm);padding:7px 9px;font:inherit}`
        + `.phx-input:focus{outline:1px solid var(--phx-accent);border-color:var(--phx-accent)}`
        + `.phx-badge{display:inline-block;font-size:11px;line-height:1.2;padding:2px 7px;border-radius:999px;background:var(--phx-surface2);color:var(--phx-ink);border:var(--phx-border-w) solid var(--phx-border)}`
        + `.phx-badge--ok{color:var(--phx-ok);border-color:var(--phx-ok)}`
        + `.phx-badge--danger{color:var(--phx-danger);border-color:var(--phx-danger)}`
        + `.phx-list{display:flex;flex-direction:column}`
        + `.phx-row{display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:var(--phx-border-w) solid var(--phx-border)}`
        + `.phx-row:last-child{border-bottom:0}`
        + `.phx-grow{flex:1;min-width:0}`
        + `.phx-stack{display:flex;flex-direction:column;gap:8px}`
        + `.phx-muted{color:var(--phx-muted);font-size:12px}`
        + `.phx-mono{font-family:var(--phx-font-mono)}`
        + `.phx-empty{padding:24px 12px;text-align:center;color:var(--phx-muted)}`
        + `.phx-divider{height:0;border:0;border-top:var(--phx-border-w) solid var(--phx-border);margin:8px 0}`
        + texApply + frostCss;
}

/** Compact (~150–250 token) prompt summary of the World Design Brief and pre-injected CSS helpers. */
export function worldDesignPrompt(wd, { vibe = '' } = {}) {
    const d = normalizeWorldDesign(wd);
    const p = d.palette;
    const id = d.idioms;
    const cleanVibe = cleanText(vibe, 160, '');
    const avoid = d.avoid.slice(0, 6).join('; ');
    const lines = [
        `WORLD DESIGN BRIEF: ${d.era} | ${d.techLevel} | motif: ${d.motif} | surface: ${d.surfaceMode}`,
        `Palette: bg ${p.bg}, surface ${p.surface}/${p.surface2}, ink ${p.ink}, muted ${p.muted}, accent ${p.accent} (ink ${p.accentInk}), border ${p.border}, ok ${p.ok}, danger ${p.danger}`,
        `Type/shape: ${d.fonts.heading}/${d.fonts.body}/${d.fonts.mono} (system fonts only); radius ${d.shape.radius}px, border ${d.shape.borderWidth}px, ${d.shape.elevation}, texture ${d.shape.texture}`,
        `Idioms: ${id.currency}, ${id.units}, ${id.dateFormat}, ${id.tld}; brand: ${id.brandRegister}; tone: ${id.microcopyTone}`,
    ];
    if (avoid) lines.push(`Avoid: ${avoid}`);
    if (cleanVibe) lines.push(`App vibe/motif (adapt within this world): ${cleanVibe}`);
    lines.push('Pre-injected CSS (reuse, skip boilerplate): vars --phx-{bg,surface,surface2,ink,muted,accent,accent-ink,border,danger,ok,font-heading,font-body,font-mono,radius,radius-sm,border-w,shadow} & --qx-{bg,card,bar,fg,mute,accent,line}.');
    lines.push('Classes: .phx-app .phx-head .phx-body .phx-tabs .phx-tab(.is-on) .phx-card .phx-btn(--ghost|--danger) .phx-input .phx-badge(--ok|--danger) .phx-list .phx-row .phx-grow .phx-stack .phx-muted .phx-mono .phx-empty .phx-textured.');
    return lines.join('\n');
}

const CAP_KEY_RE = /^[a-z][a-z0-9._-]{0,39}$/;

function sanitizePlain(val, depth = 0) {
    if (depth > 4 || val === null || val === undefined) return val == null ? null : String(val).slice(0, 80);
    if (typeof val === 'string') return cleanText(val, 120, '');
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    if (typeof val === 'boolean') return val;
    if (Array.isArray(val)) return val.slice(0, 12).map(x => sanitizePlain(x, depth + 1));
    if (isPlain(val)) {
        const out = {};
        let n = 0;
        for (const k of Object.keys(val)) {
            if (BAD_KEYS.has(k)) continue;
            out[sliceSafe(k, 40)] = sanitizePlain(val[k], depth + 1);
            if (++n >= 20) break;
        }
        return out;
    }
    return null;
}

/** Normalize and sanitize an editable app blueprint object from `blueprintApp` or user edits. */
export function normalizeBlueprint(raw, { fallbackVibe = '', fallbackLabel = '', defaultColor = DEFAULT_ACCENT } = {}) {
    const r = isPlain(raw) ? raw : {};
    const listOf = (v, maxItems, maxLen) => {
        const arr = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/\n+|;\s*/) : []);
        return arr.map(x => {
            if (isPlain(x)) {
                const nm = cleanText(x.name || x.title || x.id, 40, '');
                const ds = cleanText(x.desc || x.about || x.purpose, maxLen, '');
                return nm && ds ? `${nm}: ${ds}` : (nm || ds);
            }
            return cleanText(x, maxLen, '');
        }).filter(Boolean).slice(0, maxItems);
    };
    const caps = [];
    const seenCaps = new Set();
    const rawCaps = Array.isArray(r.capabilities) ? r.capabilities : [];
    for (const c of rawCaps) {
        const k = String(isPlain(c) ? (c.id || c.name || '') : (c || '')).trim().toLowerCase();
        if (!k || BAD_KEYS.has(k) || !CAP_KEY_RE.test(k) || seenCaps.has(k)) continue;
        seenCaps.add(k);
        caps.push(k);
        if (caps.length >= 16) break;
    }
    const stateShape = isPlain(r.stateShape)
        ? sanitizePlain(r.stateShape, 0)
        : (typeof r.stateShape === 'string' ? cleanText(r.stateShape, 500, '') : {});
    return {
        label: sliceGraphemes(cleanText(r.label || fallbackLabel || 'App', 200, 'App'), 18).trim() || 'App',
        icon: cleanText(r.icon, 8, '✨') || '✨',
        color: safeDesignColor(r.color, safeDesignColor(defaultColor, DEFAULT_ACCENT)),
        vibe: cleanText(r.vibe || fallbackVibe, 160, ''),
        summary: cleanText(r.summary || r.about, 300, ''),
        screens: listOf(r.screens, 8, 120),
        features: listOf(r.features, 10, 140),
        stateShape,
        capabilities: caps,
        designNotes: cleanText(r.designNotes, 300, ''),
    };
}

/** Format a normalized blueprint concisely for inclusion in `APP_USER`. */
export function formatBlueprintPrompt(bp) {
    if (!bp || typeof bp !== 'object') return '';
    const b = normalizeBlueprint(bp);
    const lines = [
        `APPROVED BLUEPRINT: ${b.icon} ${b.label} (accent ${b.color})`,
        b.summary ? `Summary: ${b.summary}` : '',
        b.vibe ? `Vibe: ${b.vibe}` : '',
        b.screens.length ? `Screens: ${b.screens.join(' | ')}` : '',
        b.features.length ? `Features: ${b.features.join(' | ')}` : '',
        b.stateShape && (typeof b.stateShape === 'string' ? b.stateShape : Object.keys(b.stateShape).length)
            ? `PHX.state shape: ${typeof b.stateShape === 'string' ? b.stateShape : sliceSafe(JSON.stringify(b.stateShape), 500)}`
            : '',
        b.capabilities.length ? `Requested capabilities (default Ask/Off): ${b.capabilities.join(', ')}` : '',
        b.designNotes ? `Design notes: ${b.designNotes}` : '',
    ].filter(Boolean);
    return lines.join('\n');
}

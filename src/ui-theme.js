// 4-tier Theme Studio (Global / Card or Group / Chat / Phone), Theme Pack JSON
// export/import with preview modal, zero-token live preview (<iframe sandbox="">),
// shared card-theme force/error runner, and compact Character "Phone & Look" controls.
import { esc, slug } from './engine.js';
import { safeDesignColor } from './world-design.js';
import {
    inferBucket, resolveAssetOwner, resolveAssetSubjects, resolveCharRef,
    getPhotoState, effectiveRevealState, effectiveNeverRefs,
} from './asset-manifest.js';
import {
    DEFAULT_THEME, DEFAULT_APP_TERMS, DEFAULT_WEEKDAYS, DEFAULT_MONTHS,
    APP_VARIANTS, PALETTE_KEYS, FONT_SLOTS, FONT_STACK_LIST,
    THEME_PACK_LIST, THEME_PACKS, THEME_SCOPES, THEME_PACK_SCHEMA,
    SURFACE_MODES, ICON_SHAPES, BEZELS, BUBBLE_STYLES,
    EMOJI_BANKS, EMOJI_BANK_IDS, DATE_FORMATS, TIME_FORMATS,
    MAX_CUSTOM_CSS_BYTES, MAX_THEME_PACK_BYTES, APP_LABEL_MAX,
    sliceGraphemes, resolveTheme, mergeThemeLayer, patchFromPath, listLayerPaths,
    sanitizeCustomCss, sanitizeTld, sanitizeIconImageRef,
    isIconAssetId, isChatScopedIconImage, isSafeLocalRasterUrl, resolveIconImage,
    inspectThemePack, buildThemePreviewDoc, isExternalFontsEnabled,
} from './phone-theme.js';
import {
    LAUNCHER_MODES, DEFAULT_LAUNCHER, WIDGET_IDS, WIDGET_META, DEFAULT_WIDGETS,
    DEVICE_DAMAGE_STATES, BEZEL_LABELS, normalizeDeviceState, normalizeHomeLayout,
} from './phone-shell.js';
import {
    tip, advGroup, captureUiState, restoreUiState, bindTooltips, bindDetailsMemory,
    parseColor, contrastInk,
} from './ui-helpers.js';
import {
    confirmDialog, hostAliveGuard, isHiddenMystery,
    containsPathSpoiler, redactPathForAuthor,
} from './ui-studio.js';
import {
    openAiPropose, renderCardThemeInfoHtml, safeErrorText, safeProseText, safeToast,
    readMem, readSettings, makeAlive, hasOverriddenApiMethod,
} from './ui-propose.js';
import { estBadge } from './ui-budget.js';
import { previewOwners, safeOwnerRef } from './ui-app-preview.js';

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const REDACTED_TEXT = '[Hidden — spoiler-safe mystery]';
const PREVIEW_SCREENS = Object.freeze([
    ['home', 'Home'],
    ['chat', 'Chat'],
    ['news', 'News'],
    ['social', 'Social'],
    ['jobs', 'Jobs'],
    ['work', 'Work'],
]);
const PREVIEW_SCREEN_SET = new Set(PREVIEW_SCREENS.map(([k]) => k));
const PREVIEW_DEBOUNCE_MS = 140;
const SCOPE_RANK = Object.freeze({
    default: 0, pack: 1, global: 2, worldDesign: 3, card: 4, chat: 5, phone: 6,
});
const CORE_APPS = Object.freeze([
    Object.freeze({ id: 'chats', type: 'chats', label: 'Messages', icon: '💬', color: '#34c759' }),
    Object.freeze({ id: 'contacts', type: 'contacts', label: 'Contacts', icon: '👤', color: '#64748b' }),
    Object.freeze({ id: 'phxsettings', type: 'settings', label: 'Settings', icon: '⚙️', color: '#6b7280' }),
]);
const PALETTE_LABELS = Object.freeze({
    bg: 'Background', surface: 'Surface', surface2: 'Secondary surface', card: 'Card', bar: 'App bar',
    fg: 'Text ink', muted: 'Muted ink', line: 'Border line', accent: 'Accent', accent2: 'Secondary accent',
    ok: 'Success', warn: 'Warning', danger: 'Danger',
});
const FONT_SLOT_LABELS = Object.freeze({ display: 'Display / headings', body: 'Body text', mono: 'Monospace' });
const DATE_FORMAT_LABELS = Object.freeze({
    long: 'Long (Wed, October 14, 2026)',
    short: 'Short (Wed, Oct 14)',
    mdy: 'MM/DD/YYYY',
    dmy: 'DD/MM/YYYY',
    ymd: 'YYYY-MM-DD',
});
const TIME_FORMAT_LABELS = Object.freeze({ '12h': '12-hour (9:41 AM)', '24h': '24-hour (09:41)' });
const LAUNCHER_LABELS = Object.freeze({ folders: 'Folders', grid: 'Grid', list: 'List / Terminal' });
const DAMAGE_LABELS = Object.freeze({
    none: 'None (good)', cracked: 'Cracked glass', broken: 'Broken / smashed',
    glitch: 'Glitching', hacked: 'Hacked',
});
const VARIANT_APP_LABELS = Object.freeze({ social: 'Social', jobs: 'Jobs', work: 'Work portal', news: 'News' });
const TERM_APP_LABELS = Object.freeze({
    chats: 'Messages', social: 'Social', news: 'News', jobs: 'Jobs', forum: 'Forum',
    mail: 'Mail', work: 'Work portal', phone: 'Phone', notes: 'Notes', browser: 'Browser',
    gallery: 'Photos', calendar: 'Calendar', lock: 'Lock screen & alerts',
});
const STYLED_SCALARS = new Set([
    'surfaceMode', 'radius', 'iconShape', 'bezel', 'bubbleStyle', 'emojiBank',
    'carrier', 'signalLabel', 'tld', 'currency', 'dateFormat', 'timeFormat',
    'weekdays', 'months', 'era',
]);
const SAFE_DATA_ATTR_RE = /^data-[a-z][a-z0-9-]*$/;
const APP_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/i;
const DATA_IMG_RE = /^data:image\//i;
const RASTER_EXT_RE = /\.(?:png|jpe?g|gif|webp|avif|bmp)(?:$|[?#])/i;
const SVG_RE = /\.svgz?(?:$|[?#&/])/i;
const PL_MAP_LIMIT = 128;
const PREVIEW_TEXT_KEYS = Object.freeze(['carrier', 'signalLabel', 'tld', 'currency', 'era']);
const PREVIEW_ENUM_KEYS = Object.freeze([
    'surfaceMode', 'radius', 'iconShape', 'bezel', 'bubbleStyle', 'emojiBank', 'dateFormat', 'timeFormat',
]);
const DOT_GLYPHS = Object.freeze({ here: '●', shadowed: '◐', overridden: '◆', inherited: '○' });

const _hostCleanups = new WeakMap();
const _activeMounts = new Map(); // baseKey -> Map<number, host>
const _plBlockedMaps = new Map();
let _plMapSeq = 0;
let _impSeq = 0;
let _seg = null;
let _utf8Enc = null;

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)
    && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isSafeKey = k => typeof k === 'string' && k.length > 0 && k.length <= 64 && !BAD_KEYS.has(k);
const isColorPath = p => typeof p === 'string' && (p.startsWith('palette.') || (p.startsWith('appSkins.') && p.endsWith('.color')));
const isDataImage = v => DATA_IMG_RE.test(String(v || '').trim());
const stCtx = () => (typeof SillyTavern !== 'undefined' && SillyTavern.getContext ? SillyTavern.getContext() : null);
const badNum = t => !!(t && t.validity && t.validity.badInput) || String(t?.value ?? '').trim() === '' || !Number.isFinite(Number(t.value));
const domSlug = s => String(s || '').replace(/[^a-zA-Z0-9_-]/g, '_');
const pretty = s => {
    const raw = String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim();
    return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : '';
};

function shortHash(str) {
    let h = 0x811c9dc5;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
}

function safeDomId(raw) {
    const s = String(raw || '');
    const sl = domSlug(s);
    if (sl === s && !s.includes('__h')) return sl;
    return `${sl}__h${shortHash(s)}`;
}

function claimMountSlot(baseKey, host) {
    let slots = _activeMounts.get(baseKey);
    if (!slots) { slots = new Map(); _activeMounts.set(baseKey, slots); }
    for (const [n, rec] of [...slots.entries()]) {
        const h = rec.ref ? rec.ref.deref() : rec.host;
        if (!h || h === host) { slots.delete(n); continue; }
        if (h.isConnected === true) rec.wasConnected = true;
        else if (rec.wasConnected && h.isConnected === false) slots.delete(n);
    }
    let idx = 1;
    while (slots.has(idx)) idx++;
    const entry = typeof WeakRef === 'function'
        ? { ref: new WeakRef(host), wasConnected: host.isConnected === true }
        : { host, wasConnected: host.isConnected === true };
    slots.set(idx, entry);
    return idx;
}

function releaseMountSlot(baseKey, idx, host) {
    const slots = _activeMounts.get(baseKey);
    if (!slots) return;
    const rec = slots.get(idx);
    const h = rec ? (rec.ref ? rec.ref.deref() : rec.host) : null;
    if (!h || h === host) slots.delete(idx);
    if (!slots.size) _activeMounts.delete(baseKey);
}

function putBounded(map, key, val, max = PL_MAP_LIMIT) {
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    while (map.size > max) map.delete(map.keys().next().value);
}

/** Count UTF-8 bytes of `str`. */
export function utf8ByteLength(str) {
    const s = String(str == null ? '' : str);
    if (!s) return 0;
    if (typeof TextEncoder === 'function') {
        if (!_utf8Enc) _utf8Enc = new TextEncoder();
        return _utf8Enc.encode(s).byteLength;
    }
    let bytes = 0;
    for (let i = 0; i < s.length; i++) {
        const cp = s.codePointAt(i);
        if (cp <= 0x7f) bytes += 1;
        else if (cp <= 0x7ff) bytes += 2;
        else if (cp <= 0xffff) bytes += 3;
        else { bytes += 4; i++; }
    }
    return bytes;
}

function countGraphemes(str) {
    const s = String(str == null ? '' : str);
    if (!s) return 0;
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
        if (!_seg) _seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
        let n = 0;
        for (const _ of _seg.segment(s)) n++;
        return n;
    }
    return Array.from(s).length;
}

function toHex6(val, fallback = '#64748b') {
    const s = String(val || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s;
    const p = parseColor(s);
    if (!p) return fallback;
    const h = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${h(p.r)}${h(p.g)}${h(p.b)}`;
}

function applyHexWithAlpha(hexVal, prevVal) {
    const cleanHex = safeDesignColor(String(hexVal || '').trim(), '');
    if (!cleanHex) return '';
    const next = parseColor(cleanHex);
    const prev = prevVal ? parseColor(String(prevVal).trim()) : null;
    if (next && prev && Number.isFinite(prev.a) && prev.a < 1) {
        const a = Number(prev.a.toFixed(4));
        return safeDesignColor(`rgba(${Math.round(next.r)}, ${Math.round(next.g)}, ${Math.round(next.b)}, ${a})`, cleanHex);
    }
    return cleanHex;
}

function currentOrigin() {
    if (typeof location !== 'undefined' && location && typeof location.origin === 'string' && location.origin && location.origin !== 'null') {
        return location.origin.replace(/\/+$/, '');
    }
    return '';
}

function toPreviewIconUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    if (!s) return '';
    const orig = currentOrigin();
    if (orig && s.startsWith(orig + '/')) return s.slice(orig.length);
    return s;
}

/** True when a wrapped `api` overrides `methodName` relative to its prototype. */
function isOwnOverride(api, methodName) {
    if (!api || typeof api !== 'object' || !isSafeKey(methodName) || typeof api[methodName] !== 'function') return false;
    let p = Object.getPrototypeOf(api);
    while (p && p !== Object.prototype) {
        if (hasOwn(p, methodName)) {
            if (typeof p[methodName] !== 'function') return false;
            return api[methodName] !== p[methodName];
        }
        p = Object.getPrototypeOf(p);
    }
    return false;
}

function cardKindWord(cardInfo) {
    return cardInfo && cardInfo.kind === 'group' ? 'group' : 'card';
}

function scopeLabelOf(scope, cardInfo = null) {
    if (scope === 'global') return 'Global';
    if (scope === 'card') return cardInfo && cardInfo.kind === 'group' ? 'This group' : 'This card';
    if (scope === 'chat') return 'This chat';
    if (scope === 'phone') return 'This phone';
    return String(scope || '');
}

function sourceLabelOf(src, cardInfo = null) {
    if (src === 'default') return 'Default';
    if (src === 'pack') return 'Theme pack';
    if (src === 'worldDesign') return 'World Design Brief';
    return scopeLabelOf(src, cardInfo);
}

function chatIconWarnText(scope, cardInfo = null) {
    return `⚠ Chat-scoped icon image — stripped when saving to ${scopeLabelOf(scope, cardInfo)}. Choose a shared PhoneSim_library image.`;
}

function cleanErr(m, s, text) {
    return safeErrorText(m, text ?? '', s);
}

function cleanProse(m, s, text, opts = undefined) {
    return safeProseText(m, text ?? '', s, opts);
}

function hasFieldSpoiler(m, raw, { aboutIds = null } = {}) {
    if (!m) return false;
    const s = String(raw == null ? '' : raw);
    if (!s.trim()) return false;
    const opts = aboutIds ? { includeSecretNames: true, aboutIds } : { includeSecretNames: true };
    if (containsPathSpoiler(m, s, opts)) return true;
    // Escape bare '%' (e.g. "50%") so decodeURIComponent still decodes sibling %XX sequences.
    if (s.includes('%')) {
        const fixed = s.replace(/%(?![0-9a-fA-F]{2})/g, '%25');
        if (fixed !== s && containsPathSpoiler(m, fixed, opts)) return true;
    }
    return false;
}

function safeBaseIcon(m, s, raw) {
    const str = String(raw || '').trim();
    if (!str) return '📱';
    if (m && hasFieldSpoiler(m, str)) return '📱';
    const cleaned = cleanProse(m, s, str);
    if (!cleaned || cleaned === REDACTED_TEXT) return '📱';
    return sliceGraphemes(cleaned, 1) || '📱';
}

function collectOpWarnings(res, m, s) {
    const raw = [];
    if (res && Array.isArray(res.warnings)) {
        for (const w of res.warnings) if (w) raw.push(String(w));
    }
    if (res && isPlain(res.stripped)) {
        const icons = Array.isArray(res.stripped.chatIcons) ? res.stripped.chatIcons.filter(Boolean) : [];
        const custom = Array.isArray(res.stripped.customApps) ? res.stripped.customApps.filter(Boolean) : [];
        if (icons.length) raw.push(`Stripped chat-scoped icon image(s) for: ${icons.join(', ')}.`);
        if (custom.length) raw.push(`Skipped custom-app skin(s) for: ${custom.join(', ')}.`);
    } else if (res && typeof res.stripped === 'number' && res.stripped > 0) {
        raw.push(`Stripped ${res.stripped} spoiler-protected field${res.stripped === 1 ? '' : 's'}.`);
    }
    const seen = new Set();
    const out = [];
    for (const w of raw) {
        const c = cleanProse(m, s, w);
        if (c && !seen.has(c)) { seen.add(c); out.push(c); }
    }
    return out;
}

/**
 * Execute a theme read/write operation with strict `needsForce === true` retry
 * confirmation, spoiler/schema/corrupt messaging, and `alive()` guards.
 * Never prompts for `force: true` on HTTP 500, `needsForce === false`, or missing `needsForce`.
 */
export async function runThemeOp(api, invoke, {
    alive = null,
    kindLabel = 'card',
    isRead = false,
    isDelete = false,
    fallbackError = 'Could not update theme.',
    successMsg = '',
    silentSuccess = false,
    onStatus = null,
} = {}) {
    const isAlive = typeof alive === 'function' ? alive : makeAlive(api);
    if (!isAlive()) return { ok: false, aborted: true };
    const emit = st => { if (isAlive() && typeof onStatus === 'function') onStatus(st); };
    let res = null;
    try {
        res = await invoke({ force: false });
        if (!isAlive()) return { ok: false, aborted: true };
        const statusNum = Number(res && res.status);
        const isServerErr = Number.isFinite(statusNum) && statusNum >= 500 && statusNum < 600;
        const isFutileCorruptRead = !!(isRead && res && res.corrupt && !res.unsupportedSchema);
        if (res && !res.ok && !res.aborted && !res.cancelled && res.needsForce === true && !isServerErr && !isFutileCorruptRead) {
            const m = readMem(api);
            const s = readSettings(api);
            const fb = res.unsupportedSchema
                ? `The saved ${kindLabel} theme file uses an unsupported schema version.`
                : (res.corrupt
                    ? `The saved ${kindLabel} theme file is corrupt or unreadable.`
                    : `The saved ${kindLabel} theme file requires confirmation to proceed.`);
            const msg = cleanErr(m, s, res.error || fb);
            const promptLine = isRead
                ? `Read and continue with the saved ${esc(kindLabel)} theme file anyway?`
                : (isDelete
                    ? `Delete the saved ${esc(kindLabel)} theme file anyway?`
                    : `Overwrite the saved ${esc(kindLabel)} theme file anyway?`);
            const okButton = isRead ? 'Continue anyway' : (isDelete ? 'Delete anyway' : 'Overwrite');
            const badge = res.unsupportedSchema
                ? '<span class="phx-badge phx-badge-warn">Unsupported schema</span>'
                : (res.corrupt ? '<span class="phx-badge phx-badge-warn">Corrupt file</span>' : '');
            const ok = await confirmDialog(
                `${badge ? `<p>${badge}</p>` : ''}<p>${esc(msg)}</p><p>${promptLine}</p>`,
                { okButton, cancelButton: 'Cancel', onClosing: () => true },
            );
            if (!isAlive()) return { ok: false, aborted: true };
            if (!ok) {
                emit({ level: 'warn', text: 'Cancelled — existing theme file was left unchanged.', warnings: [] });
                return Object.assign({}, res, { aborted: true, cancelled: true });
            }
            res = await invoke({ force: true, prevResult: res });
            if (!isAlive()) return { ok: false, aborted: true };
        }
    } catch (err) {
        if (!isAlive()) return { ok: false, aborted: true };
        const m = readMem(api);
        const s = readSettings(api);
        const msg = cleanErr(m, s, (err && err.message) || err || fallbackError);
        safeToast('error', msg, api);
        emit({ level: 'error', text: msg, warnings: [] });
        return { ok: false, error: msg };
    }

    const m = readMem(api);
    const s = readSettings(api);
    const warnings = collectOpWarnings(res, m, s);
    if (res && res.ok) {
        for (const w of warnings.slice(0, 5)) safeToast('warning', w, api);
        if (warnings.length > 5) safeToast('warning', `${warnings.length - 5} more theme warning(s) shown in Theme Studio.`, api);
        const okMsg = successMsg ? cleanProse(m, s, successMsg) : '';
        if (!silentSuccess && okMsg) safeToast('success', okMsg, api, { timeOut: 2500 });
        if (okMsg || warnings.length) {
            emit({ level: warnings.length ? 'warn' : 'ok', text: okMsg, warnings });
        } else {
            emit(null);
        }
        return res;
    }
    if (res && (res.aborted || res.cancelled)) return res;

    const rawErr = (res && res.error) || fallbackError;
    const isSpoiler = !!(res && (res.spoiler || res.blocked));
    const isUnsup = !!(res && res.unsupportedSchema);
    const isCorrupt = !!(res && res.corrupt);
    let prefix = '';
    if (isSpoiler) prefix = 'Spoiler blocked: ';
    else if (isUnsup && !/schema/i.test(String(rawErr))) prefix = 'Unsupported schema: ';
    else if (isCorrupt && !/corrupt/i.test(String(rawErr))) prefix = 'Corrupt theme file: ';
    const msg = cleanErr(m, s, prefix + String(rawErr));
    safeToast('error', msg, api);
    emit({ level: 'error', text: msg, warnings, spoiler: isSpoiler, unsupportedSchema: isUnsup, corrupt: isCorrupt });
    return res || { ok: false, error: msg };
}

/* ------------------------------------------------------------------ Swatch Cards & Field Primitives */

/** Render the 8 zero-token Era/Genre Theme Pack swatch cards plus a clear/none option. */
export function renderThemePackCardsHtml({
    packs = THEME_PACK_LIST,
    activePack = '',
    layerPack = '',
    parentPack = '',
    attr = 'data-th-pack',
    compact = false,
    disabled = false,
    includeClear = true,
} = {}) {
    const safeAttr = SAFE_DATA_ATTR_RE.test(String(attr || '')) ? String(attr) : 'data-th-pack';
    const list = Array.isArray(packs) && packs.length ? packs : THEME_PACK_LIST;
    const disAttr = disabled ? ' disabled' : '';
    const parentLbl = parentPack && hasOwn(THEME_PACKS, parentPack) ? THEME_PACKS[parentPack].label : '';
    const cards = [];
    if (includeClear) {
        const isNone = !activePack;
        const clearTitle = parentLbl ? `Inherit (${parentLbl})` : 'None (classic)';
        const clearSub = layerPack
            ? (parentLbl ? `Clear override → ${parentLbl}` : 'Clear pack override')
            : (parentLbl ? 'Using parent layer' : 'Default phone look');
        const clearActive = parentLbl ? !layerPack : isNone;
        const clearFocusKey = `${safeAttr.slice(5)}-clear`;
        cards.push(`<button type="button" class="phx-theme-pack is-clear${clearActive ? ' is-on' : ''}" ${safeAttr}="" data-focus-key="${esc(clearFocusKey)}" aria-pressed="${clearActive ? 'true' : 'false'}"${disAttr} title="${esc(clearSub)}">`
            + `<span class="phx-theme-pack-swatches" aria-hidden="true">`
            + `<i style="background:${esc(safeDesignColor(DEFAULT_THEME.palette.bg, '#0f1115'))}"></i>`
            + `<i style="background:${esc(safeDesignColor(DEFAULT_THEME.palette.surface, '#161a22'))}"></i>`
            + `<i style="background:${esc(safeDesignColor(DEFAULT_THEME.palette.accent, '#4aa3ff'))}"></i>`
            + `<i style="background:${esc(safeDesignColor(DEFAULT_THEME.palette.fg, '#f3f4f6'))}"></i>`
            + `</span>`
            + `<span class="phx-theme-pack-head"><b>${esc(clearTitle)}</b></span>`
            + (compact ? '' : `<small class="phx-dim">${esc(clearSub)}</small>`)
            + `</button>`);
    }
    for (const p of list) {
        if (!p || !isSafeKey(p.id)) continue;
        const pal = isPlain(p.palette) ? p.palette : DEFAULT_THEME.palette;
        const isHere = layerPack === p.id;
        const isOn = isHere || (!layerPack && activePack === p.id);
        const isPressed = parentLbl ? isHere : isOn;
        const stateTag = isHere ? 'Set' : (isOn ? 'Inherited' : '');
        const sw = [pal.bg, pal.surface, pal.accent, pal.accent2, pal.fg]
            .map(c => `<i style="background:${esc(safeDesignColor(c, '#64748b'))}"></i>`).join('');
        cards.push(`<button type="button" class="phx-theme-pack${isOn ? ' is-on' : ''}${isHere ? ' is-here' : ''}" ${safeAttr}="${esc(p.id)}" aria-pressed="${isPressed ? 'true' : 'false'}"${disAttr} title="${esc(p.desc || p.label)}">`
            + `<span class="phx-theme-pack-swatches" aria-hidden="true">${sw}</span>`
            + `<span class="phx-theme-pack-head"><b>${esc(p.label)}</b>${stateTag ? `<span class="phx-badge ${isHere ? 'phx-badge-act' : 'phx-badge-est'}">${esc(stateTag)}</span>` : ''}</span>`
            + (compact ? `<small class="phx-dim">${esc(pretty(p.surfaceMode || ''))}</small>` : `<small class="phx-dim">${esc(p.desc || '')}</small>`)
            + `</button>`);
    }
    return `<div class="phx-theme-packs${compact ? ' is-compact' : ''}" role="group" aria-label="Theme packs">${cards.join('')}</div>`;
}

function overrideMeta(path, { scope, layerPaths, sources, upToSources, cardInfo, otherCssLayers = null }) {
    const isHere = layerPaths.has(path);
    const winner = (sources && hasOwn(sources, path) && sources[path]) ? String(sources[path]) : 'default';
    const upTo = upToSources
        ? ((hasOwn(upToSources, path) && upToSources[path]) ? String(upToSources[path]) : 'default')
        : winner;
    const scLbl = scopeLabelOf(scope, cardInfo);
    const winLbl = sourceLabelOf(winner, cardInfo);
    if (isHere && winner === scope) {
        if (path === 'customCss' && Array.isArray(otherCssLayers) && otherCssLayers.length) {
            return { isHere, winner, state: 'here', title: `Set on ${scLbl} · stacked with ${otherCssLayers.join(', ')}` };
        }
        return { isHere, winner, state: 'here', title: `Set on ${scLbl} (winning)` };
    }
    if (isHere && winner !== scope) {
        if (winner === 'default') {
            return { isHere, winner, state: 'shadowed', title: `Set on ${scLbl} · not active` };
        }
        if (path === 'customCss') {
            return { isHere, winner, state: 'shadowed', title: `Set on ${scLbl} · stacked with ${winLbl}` };
        }
        return { isHere, winner, state: 'shadowed', title: `Set on ${scLbl} · overridden by ${winLbl}` };
    }
    if (winner !== 'default') {
        const wRank = hasOwn(SCOPE_RANK, winner) ? SCOPE_RANK[winner] : 0;
        const sRank = hasOwn(SCOPE_RANK, scope) ? SCOPE_RANK[scope] : 0;
        const packOwner = (sources && hasOwn(sources, 'pack') && sources.pack) ? String(sources.pack) : '';
        const packRank = hasOwn(SCOPE_RANK, packOwner) ? SCOPE_RANK[packOwner] : 0;
        const fromNarrowerPack = winner === 'pack' && (upTo !== 'pack' || packRank > sRank);
        const fromOmittedWd = winner === 'worldDesign' && upTo !== 'worldDesign';
        if (fromNarrowerPack || fromOmittedWd || wRank > sRank) {
            return { isHere: false, winner, state: 'overridden', title: `Not set on ${scLbl} · overridden by ${winLbl} (inherits ${sourceLabelOf(upTo, cardInfo)})` };
        }
        return { isHere: false, winner, state: 'inherited', title: `Inherited from ${winLbl}` };
    }
    return { isHere: false, winner: 'default', state: 'default', title: 'Default value' };
}

function dotHtml(path, ctx) {
    const info = overrideMeta(path, ctx);
    if (info.state === 'default') return '';
    const cls = info.state === 'here' ? 'is-here'
        : info.state === 'shadowed' ? 'is-here is-shadowed'
        : info.state === 'overridden' ? 'is-overridden'
        : 'is-inherited';
    const glyph = hasOwn(DOT_GLYPHS, info.state) ? DOT_GLYPHS[info.state] : '●';
    return `<span class="phx-theme-dot ${cls}" role="img" data-th-dot="${esc(path)}" data-th-src="${esc(info.winner)}" data-th-state="${esc(info.state)}" title="${esc(info.title)}" aria-label="${esc(info.title)}">${glyph}</span>`;
}

function fieldResetHtml(path, label, ctx, { attr = 'data-th-reset' } = {}) {
    if (!ctx.layerPaths.has(path)) return '';
    const scLbl = scopeLabelOf(ctx.scope, ctx.cardInfo);
    const title = `Reset ${label} on ${scLbl}`;
    return `<button type="button" class="phx-reset" ${attr}="${esc(path)}" title="${esc(title)}" aria-label="${esc(title)}">↺</button>`;
}

function thFld(id, caption, control, extras = '', { cls = '', after = '' } = {}) {
    return `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><label for="${esc(id)}">${caption}</label>${extras ? ' ' + extras : ''}</div>${control}${after}</div>`;
}

function thChk(id, input, caption, extras = '', { cls = '' } = {}) {
    return `<div class="phx-chk${cls ? ' ' + cls : ''}"><label class="checkbox_label" for="${esc(id)}">${input} ${caption}</label>${extras ? ' ' + extras : ''}</div>`;
}

function safeInputText(m, raw, { aboutIds = null, skipDataImage = false } = {}) {
    const s = String(raw == null ? '' : raw);
    if (!s || !m) return { value: s, redacted: false };
    if (skipDataImage && isDataImage(s)) return { value: s, redacted: false };
    if (hasFieldSpoiler(m, s, { aboutIds })) {
        return { value: '', redacted: true };
    }
    return { value: s, redacted: false };
}

/* ------------------------------------------------------------------ Model & Asset Helpers */

function makeResolveAssetFn(api) {
    const items = api && api.state && api.state.media && Array.isArray(api.state.media.items) ? api.state.media.items : [];
    return ref => {
        const key = String(ref || '').trim();
        if (!key) return null;
        if (api && typeof api.resolveAsset === 'function') {
            try {
                const hit = api.resolveAsset(key, { includeHidden: true });
                if (hit && typeof hit === 'object') return hit;
            } catch (_e) { /* fall back to local items */ }
        }
        for (const it of items) {
            if (!it || typeof it !== 'object') continue;
            if (it.assetId === key || it.key === key || it.url === key || it.id === key) return it;
        }
        return null;
    };
}

function isHiddenCharId(m, ref) {
    if (!m || !isPlain(m.cast) || !ref) return false;
    const raw = typeof ref === 'object' ? (ref.uid || ref.id || '') : String(ref);
    const s = String(raw || '').trim();
    if (!s) return false;
    const id = resolveCharRef(m, s) || s;
    if (!isSafeKey(id) || !hasOwn(m.cast, id)) return false;
    return isHiddenMystery(m.cast[id]);
}

function isAssetOwnerOrSubjectHidden(m, it) {
    if (!m || !isPlain(m.cast) || !it || typeof it !== 'object') return false;
    const resolved = resolveAssetOwner(it, m);
    if (resolved) {
        if (isHiddenCharId(m, resolved)) return true;
    } else if (isHiddenCharId(m, it.ownerUid) || isHiddenCharId(m, it.owner)) {
        return true;
    }
    const subs = [
        ...resolveAssetSubjects(it, m),
        ...(Array.isArray(it.subjects) ? it.subjects : []),
        ...(Array.isArray(it.subjectIds) ? it.subjectIds : []),
    ];
    return subs.some(sub => isHiddenCharId(m, sub));
}

function isAssetMetaSpoiler(m, it) {
    if (!m || !it || typeof it !== 'object') return false;
    const rawFields = [
        it.file, it.key, it.url, it.label, it.desc,
        it.narrativeNote, it.id, it.folder, it.virtualPath,
    ];
    if (Array.isArray(it.tags)) {
        for (const tg of it.tags) rawFields.push(tg);
    } else if (typeof it.tags === 'string') {
        rawFields.push(it.tags);
    }
    const fields = [];
    // Omit aboutIds on catalog/picker filtering and labels to avoid a linkedTo oracle.
    for (const rf of rawFields) {
        if (rf == null || typeof rf === 'object') continue;
        const v = String(rf).trim();
        if (!v || isDataImage(v)) continue;
        if (hasFieldSpoiler(m, v)) return true;
        fields.push(v);
    }
    if (fields.length > 1 && hasFieldSpoiler(m, fields.join(' '))) return true;
    return false;
}

function isAssetAllowedForIcon(api, it, viewer, m) {
    if (!it || typeof it !== 'object') return false;
    if (it.hidden || it.hideFromMe || it.notHere || String(it.circuit || '').toLowerCase() === 'other' || it.ignore || it.dupOf) return false;
    if (it.src === 'sprite' || it.kind === 'ignore' || it.role === 'ignore' || it.role === 'hidden') return false;
    const rawBucket = String(it.bucket || '').trim().toLowerCase();
    if (rawBucket && rawBucket !== 'ui') return false;
    const bucketFn = (api && api.ASSET_MANIFEST && typeof api.ASSET_MANIFEST.inferBucket === 'function')
        ? api.ASSET_MANIFEST.inferBucket
        : inferBucket;
    const bucket = String(bucketFn(it) || '').trim().toLowerCase();
    if (bucket !== 'ui') return false;

    const ps = m ? getPhotoState(m, it) : null;
    if (api && typeof api.pictureGate === 'function') {
        try {
            const gate = api.pictureGate(it, viewer, 'render', { isPublic: !viewer });
            if (!gate || gate.ok !== true) return false;
        } catch (_e) {
            return false;
        }
        if (effectiveRevealState(it, m, ps) === 'locked') return false;
    } else {
        if (effectiveRevealState(it, m, ps) !== 'released') return false;
        const nv = effectiveNeverRefs(it, m, ps)
            .map(x => (m ? (resolveCharRef(m, x) || String(x)) : String(x)))
            .filter(Boolean);
        if (!viewer && nv.length) return false;
        if (viewer) {
            const vId = m ? (resolveCharRef(m, viewer) || String(viewer)) : String(viewer);
            if (nv.includes(vId)) return false;
        }
        const nb = Number(it.notBefore) || 0;
        const day = Number(m?.clock?.day) || 0;
        if (nb > 0 && !(day >= nb)) return false;
    }

    if (isAssetOwnerOrSubjectHidden(m, it)) return false;
    if (isAssetMetaSpoiler(m, it)) return false;
    return true;
}

function resolveIconWithApi(api, ref, viewer, resolveAssetFn) {
    if (!ref) return '';
    const rawRef = String(ref).trim();
    if (!rawRef) return '';
    const origin = currentOrigin();
    const m = readMem(api);
    const refIsData = isDataImage(rawRef);
    if (m && !refIsData && hasFieldSpoiler(m, rawRef)) return '';
    const lookup = typeof resolveAssetFn === 'function' ? resolveAssetFn : makeResolveAssetFn(api);
    const isHiddenAsset = it => !isAssetAllowedForIcon(api, it, viewer, m);
    if (!refIsData) {
        const hit = lookup(rawRef);
        if (hit && isHiddenAsset(hit)) return '';
    }
    let out = '';
    if (api && typeof api.resolveIconImage === 'function') {
        try {
            const cand = String(api.resolveIconImage(rawRef, viewer) || '').trim();
            out = (cand && isSafeLocalRasterUrl(cand, { origin })) ? cand : '';
        } catch (_e) { return ''; }
    } else {
        out = resolveIconImage(rawRef, {
            viewer,
            resolveAsset: lookup,
            pictureVisible: api && typeof api.pictureVisible === 'function' ? api.pictureVisible : null,
            inferBucket: (api && api.ASSET_MANIFEST && typeof api.ASSET_MANIFEST.inferBucket === 'function') ? api.ASSET_MANIFEST.inferBucket : inferBucket,
            hasSpoiler: m ? (t => !isDataImage(t) && hasFieldSpoiler(m, t)) : null,
            isHiddenAsset,
            origin,
        });
    }
    if (!out) return '';
    if (!isDataImage(out)) {
        if (m && hasFieldSpoiler(m, out)) return '';
        if (out !== rawRef) {
            const outHit = lookup(out);
            if (outHit && isHiddenAsset(outHit)) return '';
        }
    }
    return out;
}

/**
 * List spoiler-safe 4C `ui`-bucket assets for the `iconImage` picker.
 * Intentionally omits `aboutIds` on option labels to prevent a `linkedTo` oracle.
 */
export function listUiIconAssets(api, { viewer = null } = {}) {
    const media = api && api.state ? api.state.media : null;
    const rawItems = media && Array.isArray(media.items) ? media.items : [];
    if (!rawItems.length) return [];
    const m = readMem(api);
    const s = readSettings(api);
    const origin = currentOrigin();
    const resolveAssetFn = makeResolveAssetFn(api);
    const seen = new Set();
    const out = [];

    for (const it of rawItems) {
        if (!it || typeof it !== 'object') continue;
        const rawUrl = String(it.url || '').trim();
        const rawKey = String(it.key || '').trim();
        const rawFile = String(it.file || '').trim();
        const rawLoc = rawUrl || rawKey || rawFile;
        if (SVG_RE.test(rawLoc) || SVG_RE.test(rawUrl) || SVG_RE.test(rawKey) || SVG_RE.test(rawFile)) continue;
        if (/^data:image\/svg/i.test(rawLoc) || /^data:image\/svg/i.test(rawUrl) || /^data:image\/svg/i.test(rawKey)) continue;
        if (rawLoc) {
            if (isDataImage(rawLoc)) {
                if (!isSafeLocalRasterUrl(rawLoc, { origin })) continue;
            } else if (!/\/thumbnail\?/i.test(rawLoc) && !RASTER_EXT_RE.test(rawLoc)) {
                continue;
            }
        }
        if (!isAssetAllowedForIcon(api, it, viewer, m)) continue;

        const ref = isIconAssetId(it.assetId)
            ? String(it.assetId).trim()
            : (sanitizeIconImageRef(rawKey, { origin }) || sanitizeIconImageRef(rawUrl, { origin }));
        if (!ref || seen.has(ref)) continue;

        const url = resolveIconWithApi(api, ref, viewer, resolveAssetFn);
        if (!url) continue;

        const kind = String(it.kind || '').trim().toLowerCase();
        const rawLabel = String(it.label || it.desc || it.file || it.id || it.assetId || 'Icon').trim();
        const safeLabel = cleanProse(m, s, redactPathForAuthor(m, rawLabel, { includeSecretNames: true })) || 'Icon';
        if (safeLabel === REDACTED_TEXT) continue;

        seen.add(ref);
        const chatScoped = isChatScopedIconImage(ref, { resolveAsset: resolveAssetFn, origin });
        out.push({ ref, label: sliceGraphemes(safeLabel, 60), kind: kind || 'ui', url, chatScoped });
    }

    out.sort((a, b) => {
        const ai = a.kind === 'icon' ? 0 : 1;
        const bi = b.kind === 'icon' ? 0 : 1;
        return ai - bi || a.label.localeCompare(b.label);
    });
    return out;
}

function readThemeModel(api, ownerId = '') {
    let model = null;
    if (api && typeof api.getThemeModel === 'function') {
        try { model = api.getThemeModel(ownerId || ''); } catch (_e) { model = null; }
    }
    const layers = (model && isPlain(model.layers))
        ? {
            global: isPlain(model.layers.global) ? model.layers.global : {},
            card: isPlain(model.layers.card) ? model.layers.card : {},
            chat: isPlain(model.layers.chat) ? model.layers.chat : {},
            phone: isPlain(model.layers.phone) ? model.layers.phone : {},
        }
        : { global: {}, card: {}, chat: {}, phone: {} };
    let cardInfo = (model && isPlain(model.cardInfo)) ? model.cardInfo : null;
    if (api && typeof api.cardThemeInfo === 'function' && (!cardInfo || isOwnOverride(api, 'cardThemeInfo'))) {
        try { cardInfo = api.cardThemeInfo() || cardInfo; } catch (_e) { /* keep model */ }
    }
    if (!cardInfo) cardInfo = { available: false };
    let apps = (model && Array.isArray(model.apps)) ? model.apps : null;
    if (api && typeof api.homeApps === 'function' && (!apps || isOwnOverride(api, 'homeApps'))) {
        try { apps = api.homeApps(ownerId || '') || apps; } catch (_e) { /* keep model */ }
    }
    const m = readMem(api);
    const s = readSettings(api) || {};
    const phoneLook = (model && isPlain(model.phoneLook)) ? model.phoneLook : (isPlain(s.phoneLook) ? s.phoneLook : null);
    let worldDesign = null;
    if (model && model.hasWorldDesign === false) {
        worldDesign = null;
    } else if (m && isPlain(m.worldDesign) && m.worldDesign.source !== 'default') {
        worldDesign = m.worldDesign;
    } else if (model && model.hasWorldDesign && isPlain(model.worldDesign) && model.worldDesign.source !== 'default') {
        worldDesign = model.worldDesign;
    }
    const origin = currentOrigin();
    const resolveAssetFn = makeResolveAssetFn(api);
    const isChatIcon = ref => isChatScopedIconImage(ref, { resolveAsset: resolveAssetFn, origin });
    const resolved = (model && isPlain(model.resolved) && isPlain(model.resolved.theme))
        ? model.resolved
        : resolveTheme({
            global: layers.global, card: layers.card, chat: layers.chat, phone: layers.phone,
            worldDesign, phoneLook, baseApps: apps || CORE_APPS, origin, isChatIcon,
        });
    const packs = (model && Array.isArray(model.packs) && model.packs.length) ? model.packs : THEME_PACK_LIST;
    return {
        ownerId: (model && model.ownerId) || ownerId || '',
        layers,
        resolved,
        cardInfo,
        apps: Array.isArray(apps) ? apps : [],
        packs,
        phoneLook,
        worldDesign,
        hasWorldDesign: !!worldDesign,
    };
}

function normalizeAppRows(rawApps, { scope = 'chat' } = {}) {
    const out = [];
    const seen = new Set();
    let skippedCustom = 0;
    const add = a => {
        if (!a || typeof a !== 'object' || !isSafeKey(a.id) || !APP_ID_RE.test(a.id)) return;
        if (a.id === 'phxplot' || a.type === 'plot' || a.kind === 'plot') return;
        if (seen.has(a.id)) return;
        if ((scope === 'card' || scope === 'global') && a.id.startsWith('x-')) { skippedCustom++; return; }
        seen.add(a.id);
        const base = isPlain(a.base) ? a.base : {};
        const baseLabel = String(base.label || a.baseLabel || a.defaultLabel || a.label || a.id);
        const baseIcon = String(base.icon || a.icon || '📱');
        const baseColor = safeDesignColor(base.color || a.color, '#64748b');
        out.push({
            id: a.id,
            type: String(a.type || a.id),
            label: String(a.label || baseLabel),
            icon: String(a.icon || baseIcon),
            color: safeDesignColor(a.color, baseColor),
            disabled: !!a.disabled,
            base: { label: baseLabel, icon: baseIcon, color: baseColor },
        });
    };
    for (const a of Array.isArray(rawApps) ? rawApps : []) add(a);
    for (const ca of CORE_APPS) {
        const exists = out.some(x => x.id === ca.id || (ca.type && x.type === ca.type) || (ca.type === 'settings' && x.id === 'settings'));
        if (!exists) add(ca);
    }
    return { apps: out, skippedCustom };
}

function resolveUpToScope(model, scope, { draftPatch = null, baseApps = null, isChatIcon = null, includeSelf = true, phoneLook = undefined } = {}) {
    const rank = hasOwn(SCOPE_RANK, scope) ? SCOPE_RANK[scope] : SCOPE_RANK.chat;
    const maxRank = includeSelf ? rank : rank - 1;
    const origin = currentOrigin();
    const pick = (sc, r) => {
        if (r > maxRank) return null;
        const base = model.layers[sc] || {};
        if (includeSelf && sc === scope && draftPatch && Object.keys(draftPatch).length) {
            return mergeThemeLayer(base, draftPatch, { scope: sc, origin, isChatIcon });
        }
        return base;
    };
    return resolveTheme({
        global: pick('global', SCOPE_RANK.global),
        card: pick('card', SCOPE_RANK.card),
        chat: pick('chat', SCOPE_RANK.chat),
        phone: pick('phone', SCOPE_RANK.phone),
        worldDesign: maxRank >= SCOPE_RANK.chat ? model.worldDesign : null,
        phoneLook: phoneLook !== undefined ? phoneLook : model.phoneLook,
        baseApps,
        origin,
        isChatIcon,
    });
}

function listHasSpoiler(m, arr) {
    if (!m || !Array.isArray(arr) || !arr.length) return false;
    const parts = [];
    for (const item of arr) {
        const v = String(item || '').trim();
        if (!v) continue;
        if (hasFieldSpoiler(m, v)) return true;
        parts.push(v);
    }
    return parts.length > 1 && hasFieldSpoiler(m, parts.join(' '));
}

function themeHasSpoiler(th, m, extraCss = '', { includeKeys = false } = {}) {
    if (!m || !isPlain(th)) return false;
    for (const k of PREVIEW_TEXT_KEYS) {
        if (typeof th[k] === 'string' && th[k] && hasFieldSpoiler(m, th[k])) return true;
    }
    if (listHasSpoiler(m, th.weekdays) || listHasSpoiler(m, th.months)) return true;
    if (typeof th.customCss === 'string' && th.customCss && hasFieldSpoiler(m, th.customCss)) return true;
    if (typeof extraCss === 'string' && extraCss && hasFieldSpoiler(m, extraCss)) return true;
    if (isPlain(th.appSkins)) {
        for (const [aid, sk] of Object.entries(th.appSkins)) {
            if (!isSafeKey(aid) || !isPlain(sk)) continue;
            if (includeKeys && hasFieldSpoiler(m, aid)) return true;
            if (typeof sk.label === 'string' && sk.label && hasFieldSpoiler(m, sk.label)) return true;
            if (typeof sk.icon === 'string' && sk.icon && hasFieldSpoiler(m, sk.icon)) return true;
            if (typeof sk.iconImage === 'string' && sk.iconImage && !isDataImage(sk.iconImage) && hasFieldSpoiler(m, sk.iconImage)) return true;
        }
    }
    if (isPlain(th.terms)) {
        for (const [aid, map] of Object.entries(th.terms)) {
            if (!isSafeKey(aid) || !isPlain(map)) continue;
            if (includeKeys && hasFieldSpoiler(m, aid)) return true;
            for (const [tk, tv] of Object.entries(map)) {
                if (!isSafeKey(tk)) continue;
                if (includeKeys && hasFieldSpoiler(m, tk)) return true;
                if (typeof tv === 'string' && tv && hasFieldSpoiler(m, tv)) return true;
            }
        }
    }
    return false;
}

/**
 * Return a genuine `resolveTheme()` output with spoiler-bearing text fields removed
 * or replaced, leaving `pvTheme` untouched so `buildThemePreviewDoc` accepts it via
 * its internal `WeakMap` and `lastModel.resolved` is never mutated.
 */
function redactPreviewTheme(pvTheme, m, { model = null, scope = 'chat', draftPatch = null, phoneLook = null, baseApps = null, origin = '', isChatIcon = null } = {}) {
    if (!m || !pvTheme || !isPlain(pvTheme.theme)) return pvTheme;
    const th = pvTheme.theme;
    const extraCss = typeof pvTheme.customCss === 'string' ? pvTheme.customCss : '';
    if (!themeHasSpoiler(th, m, extraCss)) return pvTheme;

    const sources = isPlain(pvTheme.sources) ? pvTheme.sources : null;
    const srcOf = p => (sources && hasOwn(sources, p) && sources[p]) ? String(sources[p]) : '';
    const keepOverride = p => {
        if (!sources) return true;
        const src = srcOf(p);
        return !!src && src !== 'default' && src !== 'pack';
    };
    const packObj = (th.pack && hasOwn(THEME_PACKS, th.pack)) ? THEME_PACKS[th.pack] : null;
    const copy = {};
    if (packObj) copy.pack = th.pack;

    for (const k of PREVIEW_ENUM_KEYS) {
        if (hasOwn(th, k) && th[k] !== undefined && keepOverride(k)) copy[k] = th[k];
    }
    for (const [grp, keys] of [['palette', PALETTE_KEYS], ['fonts', FONT_SLOTS], ['variants', Object.keys(APP_VARIANTS)]]) {
        if (!isPlain(th[grp])) continue;
        const sub = {};
        for (const k of keys) {
            if (hasOwn(th[grp], k) && th[grp][k] !== undefined && keepOverride(`${grp}.${k}`)) sub[k] = th[grp][k];
        }
        if (Object.keys(sub).length) copy[grp] = sub;
    }
    for (const k of PREVIEW_TEXT_KEYS) {
        const val = typeof th[k] === 'string' ? th[k] : '';
        if (!val) continue;
        const pkVal = packObj && typeof packObj[k] === 'string' ? packObj[k] : '';
        if (hasFieldSpoiler(m, val)) {
            if (srcOf(k) === 'pack' || (pkVal && hasFieldSpoiler(m, pkVal))) {
                copy[k] = k === 'tld' ? DEFAULT_THEME.tld : (k === 'currency' ? DEFAULT_THEME.currency : '[Hidden]');
            }
        } else if (keepOverride(k)) {
            copy[k] = val;
        }
    }
    for (const k of ['weekdays', 'months']) {
        if (Array.isArray(th[k]) && th[k].some(Boolean) && !listHasSpoiler(m, th[k]) && keepOverride(k)) {
            copy[k] = th[k].slice();
        }
    }
    if (isPlain(th.appSkins)) {
        const skins = Object.create(null);
        for (const [aid, sk] of Object.entries(th.appSkins)) {
            if (!isSafeKey(aid) || !APP_ID_RE.test(aid) || !isPlain(sk)) continue;
            const pkSk = (packObj && isPlain(packObj.appSkins) && hasOwn(packObj.appSkins, aid) && isPlain(packObj.appSkins[aid])) ? packObj.appSkins[aid] : null;
            const nextSk = Object.create(null);
            if (typeof sk.label === 'string' && sk.label) {
                if (hasFieldSpoiler(m, sk.label)) {
                    if (srcOf(`appSkins.${aid}.label`) === 'pack' || (pkSk?.label && hasFieldSpoiler(m, pkSk.label))) nextSk.label = '[Hidden]';
                } else if (keepOverride(`appSkins.${aid}.label`)) nextSk.label = sk.label;
            }
            if (typeof sk.icon === 'string' && sk.icon) {
                if (hasFieldSpoiler(m, sk.icon)) {
                    if (srcOf(`appSkins.${aid}.icon`) === 'pack' || (pkSk?.icon && hasFieldSpoiler(m, pkSk.icon))) nextSk.icon = '📱';
                } else if (keepOverride(`appSkins.${aid}.icon`)) nextSk.icon = sk.icon;
            }
            if (typeof sk.iconImage === 'string' && sk.iconImage) {
                if ((isDataImage(sk.iconImage) || !hasFieldSpoiler(m, sk.iconImage)) && keepOverride(`appSkins.${aid}.iconImage`)) {
                    nextSk.iconImage = sk.iconImage;
                }
            }
            if (hasOwn(sk, 'color') && sk.color && keepOverride(`appSkins.${aid}.color`)) nextSk.color = sk.color;
            if (typeof sk.hidden === 'boolean' && keepOverride(`appSkins.${aid}.hidden`)) nextSk.hidden = sk.hidden;
            if (Object.keys(nextSk).length) skins[aid] = nextSk;
        }
        if (Object.keys(skins).length) copy.appSkins = skins;
    }
    if (isPlain(th.terms)) {
        const terms = Object.create(null);
        for (const [aid, map] of Object.entries(th.terms)) {
            if (!isSafeKey(aid) || !APP_ID_RE.test(aid) || !isPlain(map)) continue;
            const pkMap = (packObj && isPlain(packObj.terms) && hasOwn(packObj.terms, aid) && isPlain(packObj.terms[aid])) ? packObj.terms[aid] : null;
            const nextMap = Object.create(null);
            for (const [tk, tv] of Object.entries(map)) {
                if (!isSafeKey(tk) || typeof tv !== 'string' || !tv) continue;
                const p = `terms.${aid}.${tk}`;
                if (hasFieldSpoiler(m, tv)) {
                    if (srcOf(p) === 'pack' || (pkMap && hasOwn(pkMap, tk) && typeof pkMap[tk] === 'string' && hasFieldSpoiler(m, pkMap[tk]))) nextMap[tk] = '[Hidden]';
                } else if (keepOverride(p)) nextMap[tk] = tv;
            }
            if (Object.keys(nextMap).length) terms[aid] = nextMap;
        }
        if (Object.keys(terms).length) copy.terms = terms;
    }

    const cssCombined = extraCss || (typeof th.customCss === 'string' ? th.customCss : '');
    const cssSpoiler = !!(
        (typeof th.customCss === 'string' && th.customCss && hasFieldSpoiler(m, th.customCss))
        || (extraCss && hasFieldSpoiler(m, extraCss))
    );
    let gCss = null, cCss = null, pCss = null;
    if (cssCombined && !cssSpoiler) {
        const rank = hasOwn(SCOPE_RANK, scope) ? SCOPE_RANK[scope] : SCOPE_RANK.chat;
        const pickCss = sc => {
            if (!model || !model.layers || SCOPE_RANK[sc] > rank) return '';
            if (sc === scope && draftPatch && hasOwn(draftPatch, 'customCss')) return String(draftPatch.customCss || '').trim();
            return typeof model.layers[sc]?.customCss === 'string' ? model.layers[sc].customCss.trim() : '';
        };
        const parts = { global: pickCss('global'), card: pickCss('card'), chat: pickCss('chat'), phone: pickCss('phone') };
        const joined = [parts.global, parts.card, parts.chat, parts.phone].filter(Boolean).join('\n');
        if (joined && joined === cssCombined.trim() && !Object.values(parts).some(v => v && hasFieldSpoiler(m, v))) {
            if (parts.global) gCss = { customCss: parts.global };
            if (parts.card) cCss = { customCss: parts.card };
            if (parts.chat) copy.customCss = parts.chat;
            if (parts.phone) pCss = { customCss: parts.phone };
        } else {
            copy.customCss = cssCombined;
        }
    }
    return resolveTheme({
        global: gCss, card: cCss, chat: copy, phone: pCss,
        phoneLook, baseApps, origin, isChatIcon,
    });
}

function importScopeWarningText(scope, { inspected = null, cardInfo = null, hasChat = false, m = null } = {}) {
    if (scope !== 'global' && scope !== 'card') return '';
    const msgs = [];
    const scLbl = scopeLabelOf(scope, cardInfo);
    const th = (inspected && isPlain(inspected.pack) && isPlain(inspected.pack.theme)) ? inspected.pack.theme : null;
    const hasCustom = !!(th && (
        (isPlain(th.appSkins) && Object.keys(th.appSkins).some(k => k.startsWith('x-')))
        || (isPlain(th.terms) && Object.keys(th.terms).some(k => k.startsWith('x-')))
    ));
    if (hasCustom) msgs.push(`Custom-app (x-*) entries are stripped when importing into ${scLbl}.`);
    if (m && th && themeHasSpoiler(th, m, '', { includeKeys: true })) {
        msgs.push(`⚠ This pack contains spoiler-protected text and will be blocked on ${scLbl}.`);
    } else if (hasChat) {
        msgs.push(`${scLbl} is shared across chats: hidden spoilers are blocked and chat-scoped icons are stripped.`);
    }
    if (scope === 'card' && cardInfo && (cardInfo.unsupportedSchema || cardInfo.corrupt)) {
        const reason = cardInfo.unsupportedSchema ? 'uses an unsupported schema' : 'is corrupt';
        msgs.push(`⚠ The saved ${cardKindWord(cardInfo)} theme file ${reason}; importing will ask for confirmation to overwrite it.`);
    }
    return msgs.join(' ');
}

function scopeAvailability(hasChat, cardInfo, owners) {
    return {
        global: { ok: true, why: 'Applies to every chat unless overridden by a card, chat, or phone.' },
        card: {
            ok: !!(cardInfo && cardInfo.available),
            why: cardInfo && cardInfo.available
                ? `Shared across all chats for this ${cardKindWord(cardInfo)} (never edits the card PNG).`
                : 'Open a character card or group chat to edit a shared card theme.',
        },
        chat: {
            ok: !!hasChat,
            why: hasChat ? 'Saved inside this chat’s phone memory.' : 'Open a chat to edit this chat’s theme.',
        },
        phone: {
            ok: !!(hasChat && owners.length > 0),
            why: !hasChat
                ? 'Open a chat to customize an individual phone.'
                : (owners.length ? 'Overrides the theme for one character’s phone only.' : 'Add a character with a phone first.'),
        },
    };
}

/* ------------------------------------------------------------------ CSS Status & Import Preview */

/** Render the live UTF-8 byte counter and sanitizer warnings for `customCss`. */
export function renderCssStatusHtml(rawCss, api, { m = null, settings = null } = {}) {
    const text = String(rawCss == null ? '' : rawCss);
    const bytes = utf8ByteLength(text);
    const over = bytes > MAX_CUSTOM_CSS_BYTES;
    const fn = (api && typeof api.sanitizeCustomCss === 'function') ? api.sanitizeCustomCss : sanitizeCustomCss;
    let res = { css: '', warnings: [], stripped: 0 };
    if (text.trim()) {
        try { res = fn(text, { scope: '.qt-phone', maxBytes: MAX_CUSTOM_CSS_BYTES }) || res; }
        catch (err) { res = { css: '', warnings: [String((err && err.message) || err)], stripped: 1 }; }
    }
    const stripped = Math.max(0, Number(res.stripped) || 0);
    const warns = (Array.isArray(res.warnings) ? res.warnings : []).map(w => cleanProse(m, settings, w)).filter(Boolean);
    const badge = stripped > 0
        ? `<span class="phx-badge phx-badge-warn" data-th-css-stripped="${stripped}">${stripped} stripped</span>`
        : (warns.length
            ? `<span class="phx-badge phx-badge-warn" data-th-css-stripped="0">${warns.length} warning${warns.length === 1 ? '' : 's'}</span>`
            : (text.trim() ? '<span class="phx-badge phx-badge-act" data-th-css-stripped="0">✓ Clean</span>' : '<span class="phx-dim" data-th-css-stripped="0"></span>'));
    const list = warns.length
        ? `<ul class="phx-theme-css-warns" data-th-css-warnings>${warns.map(w => `<li class="phx-warn">⚠ ${esc(w)}</li>`).join('')}</ul>`
        : '';
    return `<div class="phx-theme-css-meta">`
        + `<span class="phx-theme-css-bytes${over ? ' is-over phx-warn' : ' phx-dim'}" data-th-css-bytes="${bytes}">${bytes} / ${MAX_CUSTOM_CSS_BYTES} bytes${over ? ' (will be truncated)' : ''}</span>`
        + `${badge}</div>${list}`;
}

/** Render the Theme Pack `.json` import preview (or error) modal HTML. */
export function renderImportPreviewHtml(inspected, {
    targetScope = 'chat',
    avail = null,
    cardInfo = null,
    ownerLabel = '',
    m = null,
    settings = null,
    prefix = 'phx-thimp',
} = {}) {
    const ok = !!(inspected && inspected.ok && isPlain(inspected.pack));
    const rawWarns = (inspected && Array.isArray(inspected.warnings) ? inspected.warnings : [])
        .map(w => cleanProse(m, settings, w)).filter(Boolean);
    if (!ok) {
        const unsup = !!(inspected && inspected.unsupportedSchema);
        const err = cleanErr(m, settings, (inspected && inspected.error) || 'Invalid theme pack file.');
        return `<div class="phx-theme-import-modal" data-th-import-preview="error">
          <h3>⚠ Cannot import Theme Pack</h3>
          ${unsup ? '<p><span class="phx-badge phx-badge-warn" data-th-imp-unsupported="1">Unsupported schema</span></p>' : ''}
          <div class="phx-note phx-warn"><small>${esc(err)}</small></div>
          <small class="phx-dim">Expected schema: <code>${esc(THEME_PACK_SCHEMA)}</code>. Nothing was changed.</small>
          ${rawWarns.length ? `<ul class="phx-theme-css-warns">${rawWarns.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
        </div>`;
    }
    const pk = inspected.pack;
    const sum = isPlain(inspected.summary) ? inspected.summary : {};
    const th = isPlain(pk.theme) ? pk.theme : {};
    const name = cleanProse(m, settings, pk.name || sum.name || 'Imported Theme Pack');
    const author = pk.author ? cleanProse(m, settings, pk.author) : '';
    const desc = pk.description ? cleanProse(m, settings, pk.description) : '';
    const appIds = isPlain(th.appSkins) ? Object.keys(th.appSkins).filter(isSafeKey) : [];
    const safeAppIds = appIds.map(id => cleanProse(m, settings, id));
    const fieldPaths = Array.isArray(sum.fieldPaths) ? sum.fieldPaths : listLayerPaths(th);
    const iconWarns = rawWarns.filter(w => /icon image/i.test(w));
    const cssWarns = rawWarns.filter(w => !iconWarns.includes(w) && /css|at-rule|@font-face|@import|selector|declaration|url\(\)|image-set|breakout|position: fixed|keyframe/i.test(w));
    const otherWarns = rawWarns.filter(w => !cssWarns.includes(w) && !iconWarns.includes(w));
    const av = avail || { global: { ok: true }, card: { ok: false }, chat: { ok: true }, phone: { ok: false } };
    const effScope = (THEME_SCOPES.includes(targetScope) && av[targetScope]?.ok) ? targetScope : 'global';
    const safePrefix = safeDomId(prefix || 'phx-thimp');
    const scId = `${safePrefix}-scope`;
    const rpId = `${safePrefix}-replace`;
    const basePackLbl = sum.basePack && hasOwn(THEME_PACKS, sum.basePack)
        ? THEME_PACKS[sum.basePack].label
        : (sum.basePack ? cleanProse(m, settings, sum.basePack) : 'None');
    const schemaLbl = cleanProse(m, settings, pk.schema || THEME_PACK_SCHEMA);
    const surfaceLbl = sum.surfaceMode ? cleanProse(m, settings, pretty(sum.surfaceMode)) : '';
    const scopeWarn = importScopeWarningText(effScope, { inspected, cardInfo, hasChat: !!m, m });
    const warnGroup = (title, tag, items) => items.length
        ? `<div class="phx-note phx-warn" data-th-imp-warn="${tag}"><b>${esc(title)} (${items.length})</b><ul class="phx-theme-css-warns">${items.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>`
        : '';

    return `<div class="phx-theme-import-modal" data-th-import-preview="ok">
      <h3>⬆ Import Theme Pack</h3>
      <div class="phx-sec">
        <div><b>${esc(name)}</b>${author ? ` <small class="phx-dim">by ${esc(author)}</small>` : ''}</div>
        ${desc ? `<small class="phx-break">${esc(desc)}</small>` : ''}
        <div><small class="phx-dim">Schema: <code>${esc(schemaLbl)}</code></small></div>
      </div>
      <div class="phx-status-grid">
        <div><b>${esc(sum.overrideCount ?? fieldPaths.length)}</b><small>Overrides</small></div>
        <div><b>${esc(basePackLbl)}</b><small>Base pack</small></div>
        <div><b>${esc(sum.paletteCount ?? 0)}</b><small>Palette colors</small></div>
        <div><b>${esc(sum.appSkinCount ?? appIds.length)}</b><small>App skins</small></div>
        <div><b>${esc(sum.variantCount ?? 0)}</b><small>Variants</small></div>
        <div><b>${esc(sum.termCount ?? 0)}</b><small>App terms</small></div>
      </div>
      ${surfaceLbl ? `<small class="phx-dim">Surface mode: <b>${esc(surfaceLbl)}</b></small>` : ''}
      ${sum.hasCustomCss ? `<div class="phx-note"><small>Includes sanitized custom CSS (<b>${esc(sum.customCssBytes || 0)} bytes</b>, scoped to <code>.qt-phone</code>).</small></div>` : ''}
      ${safeAppIds.length ? `<div><small class="phx-dim">Apps touched: ${esc(safeAppIds.join(', '))}</small></div>` : ''}
      ${warnGroup('Stripped / adjusted CSS', 'css', cssWarns)}
      ${warnGroup('Skipped icon images', 'icons', iconWarns)}
      ${warnGroup('Other warnings', 'other', otherWarns)}
      ${fieldPaths.length ? `<details class="phx-sec" data-dkey="${esc(safePrefix)}-fields"><summary><small>Fields included (${fieldPaths.length})</small></summary><div class="phx-chips">${fieldPaths.slice(0, 120).map(fp => `<code>${esc(cleanProse(m, settings, fp))}</code>`).join('')}${fieldPaths.length > 120 ? `<small class="phx-dim">+${fieldPaths.length - 120} more</small>` : ''}</div></details>` : '<div class="phx-note"><small>This pack contains no theme overrides.</small></div>'}
      ${thFld(scId, 'Import into scope', `<select class="text_pole" id="${esc(scId)}" data-th-imp-scope data-no-assist="1">${THEME_SCOPES.map(sc => {
          const okSc = !!(av[sc] && av[sc].ok);
          const lbl = scopeLabelOf(sc, cardInfo) + (sc === 'phone' && ownerLabel ? ` (${ownerLabel})` : '') + (okSc ? '' : ' (unavailable)');
          return `<option value="${esc(sc)}" ${sc === effScope ? 'selected' : ''} ${okSc ? '' : 'disabled'}>${esc(lbl)}</option>`;
      }).join('')}</select>`, '', {
          after: `<div class="phx-note phx-warn" data-th-imp-scope-warn aria-live="polite"${scopeWarn ? '' : ' hidden'}><small>${esc(scopeWarn)}</small></div>`,
      })}
      ${thChk(rpId, `<input type="checkbox" id="${esc(rpId)}" data-th-imp-replace>`, 'Replace existing overrides on the target layer <small class="phx-dim">(otherwise merge)</small>')}
    </div>`;
}

async function readThemePackFile(file) {
    if (typeof file.size === 'number' && file.size > MAX_THEME_PACK_BYTES) {
        return { ok: false, error: `Theme pack is too large (${Math.ceil(file.size / 1024)} KB; max ${Math.round(MAX_THEME_PACK_BYTES / 1024)} KB).` };
    }
    if (typeof file.arrayBuffer === 'function' && typeof TextDecoder === 'function') {
        const buf = await file.arrayBuffer();
        const len = buf && typeof buf.byteLength === 'number' ? buf.byteLength : 0;
        if (len > MAX_THEME_PACK_BYTES) {
            return { ok: false, error: `Theme pack exceeds ${MAX_THEME_PACK_BYTES} byte limit.` };
        }
        try {
            const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
            return { ok: true, text };
        } catch (_e) {
            return { ok: false, error: 'Theme pack file is not valid UTF-8 text.' };
        }
    }
    if (typeof file.text === 'function') {
        const text = await file.text();
        if (utf8ByteLength(text) > MAX_THEME_PACK_BYTES) {
            return { ok: false, error: `Theme pack exceeds ${MAX_THEME_PACK_BYTES} byte limit.` };
        }
        return { ok: true, text };
    }
    return { ok: false, error: 'Could not read the selected file.' };
}

/* ------------------------------------------------------------------ 4-Tier Theme Studio */

/**
 * Mount the full 4-tier Theme Studio into `host`.
 * Returns `{ destroy, redraw, refreshPreview, patchLayer, isDirty }`.
 */
export function renderThemeStudio(host, api, ui = {}, opts = {}) {
    if (!host) return { destroy() {}, redraw() {}, refreshPreview() {}, patchLayer: async () => ({ ok: false, aborted: true }), isDirty: () => false };
    if (!ui || typeof ui !== 'object') ui = {};
    const o = isPlain(opts) ? opts : {};
    const prevCleanup = _hostCleanups.get(host);
    if (typeof prevCleanup === 'function') prevCleanup();

    const safeSuffix = safeDomId(ui.idSuffix || '');
    const tag = safeDomId(o.idTag || (o.embeddedInApps ? 'thh' : 'ths'));
    const mountKey = `${tag}:${safeSuffix}`;
    const mountSlot = claimMountSlot(mountKey, host);
    const slotIdPart = mountSlot > 1 ? `--m${mountSlot}` : '';
    const slotDkPart = mountSlot > 1 ? `:m${mountSlot}` : '';
    const pfx = `phx-${tag.length}-${tag}-${safeSuffix.length}-${safeSuffix}${slotIdPart}`;
    const dkPfx = mountKey + slotDkPart;
    const dirtyKey = mountSlot > 1 ? `theme-css-${mountSlot}` : 'theme-css';
    const openMap = ui.openMap || new Map();
    const embeddedInApps = !!o.embeddedInApps;
    const registerCleanup = o.registerCleanup !== false && !embeddedInApps;

    let disposed = false;
    let scopeSeq = 0;
    let writeSeq = 0;
    let pendingWrites = 0;
    let writeTail = null;
    let inFlightCss = null;
    let lastCommittedCss = null;
    let cssDirty = false;
    let pointerDown = false;
    let pendingDraw = false;
    let pointerFlushTimer = null;
    let previewTimer = null;
    let draftPatch = Object.create(null);
    const dirtyInputs = new Map();
    const strippedIconWarns = new Set();
    let busyAction = false;
    let lastToolbarCaps = { canPromote: false, canCopy: false, hasChat: false };
    let lastModel = null;
    let lastPhoneLookJson = '';
    let lastApps = [];
    let lastOwners = [];
    let ownerTokToId = new Map();
    let ownerIdToTok = new Map();
    let iconTokToRef = new Map();
    let iconRefToTok = new Map();
    let innerTipsCtrl = null;
    let innerDetailsCtrl = null;
    const pendingBlobUrls = new Map(); // url -> timerId

    const isHostAlive = hostAliveGuard(host, ui);
    const baseAlive = makeAlive(api, () => !disposed && isHostAlive());
    const snapshotPhoneLook = s => {
        if (!s || !isPlain(s.phoneLook)) return '';
        try { return JSON.stringify(s.phoneLook); } catch (_e) { return ''; }
    };
    const markCssDirty = on => {
        const next = !!on;
        if (cssDirty === next) return;
        cssDirty = next;
        if (typeof ui.setDirty === 'function') {
            try { ui.setDirty(dirtyKey, next); } catch (_e) { /* */ }
        }
    };
    const destroyInnerCtrls = () => {
        if (innerTipsCtrl && typeof innerTipsCtrl.destroy === 'function') { try { innerTipsCtrl.destroy(); } catch (_e) { /* */ } }
        if (innerDetailsCtrl && typeof innerDetailsCtrl.destroy === 'function') { try { innerDetailsCtrl.destroy(); } catch (_e) { /* */ } }
        innerTipsCtrl = null;
        innerDetailsCtrl = null;
    };

    const initMem = readMem(api);
    const initOwners = previewOwners(initMem);
    const pickDefaultOwner = owners => {
        const candidates = [o.ownerId, ui.themeOwner, api?.state?.pop?.pov, readMem(api)?.currentPov];
        for (const c of candidates) {
            if (c && owners.some(x => x.id === c)) return c;
        }
        return owners[0] ? owners[0].id : '';
    };

    const reqOwner = typeof o.ownerId === 'string' ? o.ownerId.trim() : '';
    const initScopeRaw = THEME_SCOPES.includes(o.scope) ? o.scope : (THEME_SCOPES.includes(ui.themeScope) ? ui.themeScope : (initMem ? 'chat' : 'global'));
    const uiOwnerRaw = typeof ui.themeOwner === 'string' ? ui.themeOwner.trim() : '';
    const uiOwnerHidden = !!(initScopeRaw === 'phone' && !reqOwner && uiOwnerRaw && initMem && isPlain(initMem.cast) && hasOwn(initMem.cast, uiOwnerRaw) && isHiddenMystery(initMem.cast[uiOwnerRaw]));
    const reqOwnerMissing = !!(initMem && ((reqOwner && !initOwners.some(x => x.id === reqOwner)) || uiOwnerHidden));
    const initScope = (reqOwnerMissing && initScopeRaw === 'phone') ? 'chat' : initScopeRaw;
    const initNotice = reqOwnerMissing
        ? {
            level: 'warn',
            text: initScopeRaw === 'phone'
                ? 'Requested phone is unavailable (hidden or missing); switched to This chat.'
                : 'Requested phone is unavailable (hidden or missing).',
            warnings: [],
        }
        : null;
    if (reqOwnerMissing) {
        safeToast('warning', initNotice.text, api);
    }

    const st = {
        scope: initScope,
        ownerId: pickDefaultOwner(initOwners),
        screen: PREVIEW_SCREEN_SET.has(ui.themeScreen) ? ui.themeScreen : 'home',
        exportMode: ui.themeExportMode === 'resolved' ? 'resolved' : 'layer',
        aiNote: '',
        aiTarget: ui.homeThemeTarget === 'card' ? 'card' : 'chat',
        notice: initNotice,
        lastCopyUndo: null,
        lastImportUndo: null,
    };

    const clearUndos = () => {
        st.lastCopyUndo = null;
        st.lastImportUndo = null;
    };
    const clearDrafts = () => {
        draftPatch = Object.create(null);
        dirtyInputs.clear();
        inFlightCss = null;
        lastCommittedCss = null;
        markCssDirty(false);
    };
    const isValidPhoneOwner = oid => !!(oid && previewOwners(readMem(api)).some(x => x.id === oid));

    const readFreshCardInfo = () => {
        if (api && typeof api.cardThemeInfo === 'function' && (!isOwnOverride(api, 'getThemeModel') || isOwnOverride(api, 'cardThemeInfo') || !lastModel)) {
            try {
                const ci = api.cardThemeInfo();
                if (isPlain(ci)) return ci;
            } catch (_e) { /* fall through */ }
        }
        if (api && typeof api.getThemeModel === 'function') {
            try {
                const ci = api.getThemeModel('')?.cardInfo;
                if (isPlain(ci)) return ci;
            } catch (_e) { /* fall through */ }
        }
        return (lastModel && isPlain(lastModel.cardInfo)) ? lastModel.cardInfo : { available: false };
    };

    const currentCardFile = () => String(readFreshCardInfo()?.file || '');

    const makeOpAlive = ({ checkCard = false, cardFile = undefined } = {}) => {
        const mySeq = scopeSeq;
        const myScope = st.scope;
        const myOwner = st.ownerId;
        const wantCard = checkCard || myScope === 'card';
        const expected = cardFile !== undefined ? String(cardFile || '') : (wantCard ? String(lastModel?.cardInfo?.file || '') : '');
        return () => {
            if (!baseAlive()) return false;
            if (scopeSeq !== mySeq || st.scope !== myScope || st.ownerId !== myOwner) return false;
            if (wantCard && currentCardFile() !== expected) return false;
            return true;
        };
    };

    const cancelPreviewTimer = () => {
        if (previewTimer) { clearTimeout(previewTimer); previewTimer = null; }
    };
    const cancelPointerFlush = () => {
        if (pointerFlushTimer) { clearTimeout(pointerFlushTimer); pointerFlushTimer = null; }
    };

    const syncBusyButtons = () => {
        if (!baseAlive() || typeof host.querySelector !== 'function') return;
        const setDis = (act, dis, title = null) => {
            const btn = host.querySelector(`[data-th-act="${act}"]`);
            if (!btn) return;
            btn.disabled = !!dis;
            if (title !== null && typeof btn.setAttribute === 'function') {
                if (title) btn.setAttribute('title', title);
                else if (typeof btn.removeAttribute === 'function') btn.removeAttribute('title');
            }
        };
        const caps = lastToolbarCaps;
        setDis('reload-card', busyAction);
        setDis('promote', busyAction || !caps.canPromote);
        setDis('copy-card', busyAction || !caps.canCopy);
        setDis('pick-import', busyAction);
        setDis('reset-layer', busyAction);
        setDis('delete-card', busyAction);
        setDis('undo-copy', busyAction);
        setDis('undo-import', busyAction);
        const aiTitle = !caps.hasChat ? 'Open a chat to run AI Theme' : (busyAction ? 'Wait for the current theme action to finish' : '');
        setDis('ai-theme', busyAction || !caps.hasChat, aiTitle);
        const fi = host.querySelector('[data-th-import]');
        if (fi) fi.disabled = !!busyAction;
    };

    const runBusyAction = async (actBtn, fn) => {
        if (busyAction) return undefined;
        busyAction = true;
        if (actBtn) actBtn.disabled = true;
        syncBusyButtons();
        let didFinishDraw = false;
        const finishAndDraw = () => {
            busyAction = false;
            didFinishDraw = true;
            draw();
        };
        try {
            return await fn(finishAndDraw);
        } finally {
            busyAction = false;
            if (actBtn && !didFinishDraw) actBtn.disabled = false;
            if (!didFinishDraw && baseAlive()) syncBusyButtons();
        }
    };

    const enqueueWrite = fn => {
        const run = async () => fn();
        const p = writeTail ? writeTail.then(run, run) : run();
        const settled = p.then(
            () => { if (writeTail === settled) writeTail = null; },
            () => { if (writeTail === settled) writeTail = null; },
        );
        writeTail = settled;
        return p;
    };

    const renderNoticeHtml = () => {
        const n = st.notice;
        if (!n) return '';
        const cls = n.level === 'error' ? 'is-error' : (n.level === 'warn' ? 'is-warn' : 'is-ok');
        const icon = n.level === 'error' ? (n.spoiler ? '🔒' : '⚠') : (n.level === 'warn' ? '⚠' : '✓');
        const role = n.level === 'error' ? 'alert' : 'status';
        const warns = Array.isArray(n.warnings) ? n.warnings : [];
        const badges = [
            n.spoiler ? '<span class="phx-badge phx-badge-err">Spoiler blocked</span>' : '',
            n.tooLarge ? '<span class="phx-badge phx-badge-warn">Too large</span>' : '',
            n.unsupportedSchema ? '<span class="phx-badge phx-badge-warn">Unsupported schema</span>' : '',
            n.corrupt ? '<span class="phx-badge phx-badge-warn">Corrupt</span>' : '',
        ].filter(Boolean).join(' ');
        const undoDis = busyAction ? ' disabled' : '';
        const undoCopyBtn = (st.lastCopyUndo && n.canUndoCopy)
            ? `<button type="button" class="menu_button phx-mini phx-theme-undo-btn" data-th-act="undo-copy"${undoDis}>↶ Undo copy</button>`
            : '';
        const undoImpBtn = (st.lastImportUndo && n.canUndoImport)
            ? `<button type="button" class="menu_button phx-mini phx-theme-undo-btn" data-th-act="undo-import"${undoDis}>↶ Undo import</button>`
            : '';
        return `<div class="phx-theme-notice ${cls}" role="${role}" data-th-notice="${esc(n.level)}">`
            + `<div class="phx-row"><span style="flex:1">${badges ? badges + ' ' : ''}${n.text ? `${icon} ${esc(n.text)}` : `${icon} Saved with ${warns.length} notice${warns.length === 1 ? '' : 's'}.`}</span>${undoCopyBtn}${undoImpBtn}<button type="button" class="phx-reset" data-th-act="dismiss-notice" aria-label="Dismiss notice" title="Dismiss">✕</button></div>`
            + (warns.length ? `<ul class="phx-theme-css-warns">${warns.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '')
            + `</div>`;
    };

    const updateNoticeDom = () => {
        const slot = host.querySelector('[data-th-notice-slot]');
        if (slot) slot.innerHTML = renderNoticeHtml();
    };

    const buildPreviewSample = m => {
        const ck = m && isPlain(m.clock) ? m.clock : null;
        if (!ck) return null;
        const sample = {};
        if (typeof ck.time === 'string' && /^\d{1,2}:\d{2}$/.test(ck.time.trim())) sample.time = ck.time.trim();
        const safeClock = {};
        if (typeof ck.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ck.date.trim())) safeClock.date = ck.date.trim();
        if (Number.isFinite(Number(ck.day)) && Number(ck.day) > 0) safeClock.day = Math.trunc(Number(ck.day));
        if (typeof ck.dateText === 'string' && ck.dateText.trim() && !hasFieldSpoiler(m, ck.dateText)) {
            safeClock.dateText = sliceGraphemes(ck.dateText.trim(), 60);
        }
        if (Object.keys(safeClock).length) sample.clock = safeClock;
        return Object.keys(sample).length ? sample : null;
    };

    const refreshPreview = ({ reload = false } = {}) => {
        cancelPreviewTimer();
        if (!baseAlive()) return;
        const s = readSettings(api);
        if (reload || !lastModel) {
            lastModel = readThemeModel(api, st.scope === 'phone' ? st.ownerId : '');
            lastPhoneLookJson = snapshotPhoneLook(s);
        }
        if (!lastModel) return;
        const frame = host.querySelector('[data-th-preview-frame]');
        if (!frame) return;
        if (typeof frame.setAttribute === 'function') frame.setAttribute('sandbox', '');
        const m = readMem(api);
        const origin = currentOrigin();
        const curLookJson = snapshotPhoneLook(s);
        const lookChanged = curLookJson !== lastPhoneLookJson;
        let effPhoneLook = lastModel.phoneLook;
        if (lookChanged) {
            if (s && isPlain(s.phoneLook)) {
                effPhoneLook = Object.assign({}, lastModel.phoneLook || {}, s.phoneLook);
                if (!Object.prototype.hasOwnProperty.call(s.phoneLook, 'externalFonts') || s.phoneLook.externalFonts === undefined) {
                    delete effPhoneLook.externalFonts;
                }
            } else if (lastModel.phoneLook && typeof lastModel.phoneLook === 'object') {
                effPhoneLook = Object.assign({}, lastModel.phoneLook);
                delete effPhoneLook.externalFonts;
            }
        }
        const resolveAssetFn = makeResolveAssetFn(api);
        const isChatIcon = ref => isChatScopedIconImage(ref, { resolveAsset: resolveAssetFn, origin });
        const viewer = st.scope === 'phone' ? st.ownerId : null;
        const baseApps = lastApps.map(a => ({
            id: a.id,
            type: a.type,
            label: cleanProse(m, s, a.base.label || a.id) || 'App',
            icon: safeBaseIcon(m, s, a.base.icon),
            color: a.base.color,
            disabled: a.disabled,
        }));
        const hasDraft = Object.keys(draftPatch).length > 0;
        const useDirectResolved = !hasDraft && !lookChanged && (st.scope === 'chat' || st.scope === 'phone');
        const rawPvTheme = useDirectResolved
            ? lastModel.resolved
            : resolveUpToScope(lastModel, st.scope, { draftPatch: hasDraft ? draftPatch : null, baseApps, isChatIcon, phoneLook: effPhoneLook });
        const pvTheme = redactPreviewTheme(rawPvTheme, m, {
            model: lastModel, scope: st.scope, draftPatch: hasDraft ? draftPatch : null,
            phoneLook: effPhoneLook, baseApps, origin, isChatIcon,
        });
        const ownerEntry = st.scope === 'phone' ? lastOwners.find(x => x.id === st.ownerId) : null;
        const safeOwnerName = ownerEntry ? cleanProse(m, s, ownerEntry.label) : '';
        const owner = ownerEntry ? { id: ownerEntry.id, name: (!safeOwnerName || safeOwnerName === REDACTED_TEXT) ? 'Character' : safeOwnerName } : null;
        const buildFn = (api && typeof api.buildThemePreviewDoc === 'function') ? api.buildThemePreviewDoc : buildThemePreviewDoc;
        const rawExtFonts = lookChanged
            ? (s && isPlain(s.phoneLook) ? s.phoneLook.externalFonts : undefined)
            : ((effPhoneLook && effPhoneLook.externalFonts !== undefined)
                ? effPhoneLook.externalFonts
                : (s && isPlain(s.phoneLook) ? s.phoneLook.externalFonts : undefined));
        const buildArgs = {
            theme: pvTheme,
            owner,
            apps: baseApps,
            screen: st.screen,
            sample: buildPreviewSample(m),
            externalFonts: isExternalFontsEnabled(rawExtFonts),
            resolveIcon: ref => toPreviewIconUrl(resolveIconWithApi(api, ref, viewer, resolveAssetFn)),
        };
        if (origin) buildArgs.origin = origin;
        let doc = '';
        try { doc = String(buildFn(buildArgs) || ''); }
        catch (_e) { doc = ''; }
        try { frame.srcdoc = doc; } catch (_e) { /* ignore */ }
    };

    const schedulePreview = () => {
        cancelPreviewTimer();
        if (!baseAlive()) return;
        previewTimer = setTimeout(() => {
            previewTimer = null;
            if (baseAlive()) refreshPreview();
        }, PREVIEW_DEBOUNCE_MS);
        if (previewTimer && typeof previewTimer.unref === 'function') previewTimer.unref();
    };

    const setDraftField = (path, value) => {
        if (typeof path !== 'string') return;
        const piece = patchFromPath(path, value);
        if (!piece) return;
        const parts = path.split('.').map(p => p.trim());
        if (parts.some(p => !p || !isSafeKey(p))) return;
        const [a, b, c] = parts;
        if (parts.length === 1) {
            if (value === undefined) delete draftPatch[a];
            else draftPatch[a] = value;
        } else if (parts.length === 2) {
            if (value === undefined) {
                if (!hasOwn(draftPatch, a) || !isPlain(draftPatch[a])) return;
                delete draftPatch[a][b];
                if (!Object.keys(draftPatch[a]).length) delete draftPatch[a];
                return;
            }
            const sub = (hasOwn(draftPatch, a) && isPlain(draftPatch[a])) ? draftPatch[a] : (draftPatch[a] = Object.create(null));
            sub[b] = value;
        } else if (parts.length === 3) {
            if (value === undefined) {
                if (!hasOwn(draftPatch, a) || !isPlain(draftPatch[a])) return;
                const grp = draftPatch[a];
                if (!hasOwn(grp, b) || !isPlain(grp[b])) return;
                delete grp[b][c];
                if (!Object.keys(grp[b]).length) delete grp[b];
                if (!Object.keys(grp).length) delete draftPatch[a];
                return;
            }
            const grp = (hasOwn(draftPatch, a) && isPlain(draftPatch[a])) ? draftPatch[a] : (draftPatch[a] = Object.create(null));
            const sub = (hasOwn(grp, b) && isPlain(grp[b])) ? grp[b] : (grp[b] = Object.create(null));
            sub[c] = value;
        }
    };

    const clearDirtyForPath = path => {
        dirtyInputs.delete(`path:${path}`);
        if (path === 'weekdays' || path === 'months') {
            const pref = `list:${path}:`;
            for (const k of [...dirtyInputs.keys()]) {
                if (k.startsWith(pref)) dirtyInputs.delete(k);
            }
        }
        if (path === 'customCss') markCssDirty(false);
        setDraftField(path, undefined);
    };

    const tokIcon = ref => {
        const r = String(ref || '');
        if (!r) return '';
        if (iconRefToTok.has(r)) return iconRefToTok.get(r);
        const tok = `__thi_${iconRefToTok.size + 1}`;
        iconRefToTok.set(r, tok);
        iconTokToRef.set(tok, r);
        return tok;
    };

    const notifyChanged = () => {
        if (typeof ui.refreshBadges === 'function') { try { ui.refreshBadges(); } catch (_e) { /* */ } }
        if (typeof o.onThemeChange === 'function') { try { o.onThemeChange(); } catch (_e) { /* */ } }
    };

    const requestDraw = () => {
        if (!baseAlive()) return;
        if (pointerDown) { pendingDraw = true; return; }
        pendingDraw = false;
        draw();
    };

    const commitField = async (path, value, { reset = false, label = '' } = {}) => {
        if (!baseAlive() || !patchFromPath(path, reset ? null : value)) return { ok: false, aborted: true };
        const sc = st.scope;
        const oid = sc === 'phone' ? st.ownerId : '';
        if (sc === 'phone' && !isValidPhoneOwner(oid)) {
            safeToast('warning', 'Selected phone owner is no longer available.', api);
            requestDraw();
            return { ok: false, aborted: true };
        }
        const cardFile = String(lastModel?.cardInfo?.file || '');
        const kindLbl = cardKindWord(lastModel?.cardInfo);
        const opAlive = makeOpAlive({ checkCard: sc === 'card', cardFile });
        const myWrite = ++writeSeq;
        pendingWrites++;
        clearDirtyForPath(path);
        const baseOpts = {};
        if (oid) baseOpts.ownerId = oid;
        if (sc === 'card' && cardFile) baseOpts.expectedFile = cardFile;
        let res = null;
        try {
            res = await enqueueWrite(() => {
                if (!opAlive()) return { ok: false, aborted: true };
                if (sc === 'phone' && !isValidPhoneOwner(oid)) {
                    safeToast('warning', 'Selected phone owner is no longer available.', api);
                    return { ok: false, aborted: true };
                }
                return runThemeOp(api, extra => {
                    const callOpts = Object.assign({}, baseOpts, extra.force ? { force: true } : {});
                    if (reset || value === null) {
                        if (typeof api.resetThemeField === 'function') return api.resetThemeField(sc, path, callOpts);
                        if (typeof api.setThemeField === 'function') return api.setThemeField(sc, path, null, callOpts);
                        return Promise.resolve({ ok: false, error: 'Theme API unavailable.' });
                    }
                    if (typeof api.setThemeField === 'function') return api.setThemeField(sc, path, value, callOpts);
                    if (typeof api.patchThemeLayer === 'function') {
                        const patch = patchFromPath(path, value);
                        if (patch) return api.patchThemeLayer(sc, patch, callOpts);
                    }
                    if (path.startsWith('appSkins.') && typeof api.setAppSkin === 'function') {
                        const patch = patchFromPath(path, value);
                        const parts = patch ? path.split('.').map(p => p.trim()) : [];
                        if (parts.length === 3 && parts[0] === 'appSkins' && isSafeKey(parts[1]) && APP_ID_RE.test(parts[1]) && isSafeKey(parts[2])) {
                            return api.setAppSkin(parts[1], { [parts[2]]: value }, Object.assign({ scope: sc }, callOpts));
                        }
                    }
                    return Promise.resolve({ ok: false, error: 'Theme API unavailable.' });
                }, {
                    alive: opAlive,
                    kindLabel: kindLbl,
                    silentSuccess: true,
                    fallbackError: label ? `Could not update ${label}.` : 'Could not update theme field.',
                    onStatus: ns => {
                        if (myWrite !== writeSeq) return;
                        st.notice = ns;
                        clearUndos();
                    },
                });
            });
        } finally {
            pendingWrites = Math.max(0, pendingWrites - 1);
        }
        if (!opAlive()) return res || { ok: false, aborted: true };
        if (res && res.ok) notifyChanged();
        if (pendingWrites === 0 && myWrite === writeSeq) requestDraw();
        return res;
    };

    const commitCss = async (rawCss, { fromButton = false } = {}) => {
        const norm = rawCss.trim() ? rawCss : null;
        const mySeq = scopeSeq;
        const myScope = st.scope;
        const myOwner = st.ownerId;
        if (inFlightCss && inFlightCss.seq === mySeq && inFlightCss.scope === myScope && inFlightCss.ownerId === myOwner && inFlightCss.value === norm) {
            return inFlightCss.promise;
        }
        if (fromButton && !dirtyInputs.has('path:customCss')) {
            const curSavedRaw = typeof lastModel?.layers?.[myScope]?.customCss === 'string' ? lastModel.layers[myScope].customCss : '';
            const curSaved = curSavedRaw.trim() ? curSavedRaw : null;
            const sameAsLast = !!(lastCommittedCss && lastCommittedCss.seq === mySeq && lastCommittedCss.scope === myScope && lastCommittedCss.ownerId === myOwner && lastCommittedCss.raw === norm);
            if (norm === curSaved || sameAsLast) {
                if (pendingDraw && !pointerDown) requestDraw();
                return { ok: true, skipped: true };
            }
        }
        const p = norm === null
            ? commitField('customCss', null, { reset: true, label: 'custom CSS' })
            : commitField('customCss', norm, { label: 'custom CSS' });
        const rec = { seq: mySeq, scope: myScope, ownerId: myOwner, value: norm, promise: p };
        inFlightCss = rec;
        try {
            const res = await p;
            if (res && res.ok && scopeSeq === mySeq) {
                lastCommittedCss = { seq: mySeq, scope: myScope, ownerId: myOwner, raw: norm };
            } else if (lastCommittedCss && lastCommittedCss.seq === mySeq && lastCommittedCss.raw === norm) {
                lastCommittedCss = null;
            }
            return res;
        } finally {
            if (inFlightCss === rec) inFlightCss = null;
        }
    };

    const patchLayer = async (patch, { replace = false, label = '' } = {}) => {
        if (!baseAlive() || !isPlain(patch)) return { ok: false, aborted: true };
        if (typeof api.patchThemeLayer !== 'function') return { ok: false, error: 'Theme patch API unavailable.' };
        const sc = st.scope;
        const oid = sc === 'phone' ? st.ownerId : '';
        if (sc === 'phone' && !isValidPhoneOwner(oid)) {
            safeToast('warning', 'Selected phone owner is no longer available.', api);
            requestDraw();
            return { ok: false, aborted: true };
        }
        const cardFile = String(lastModel?.cardInfo?.file || '');
        const kindLbl = cardKindWord(lastModel?.cardInfo);
        const opAlive = makeOpAlive({ checkCard: sc === 'card', cardFile });
        const myWrite = ++writeSeq;
        pendingWrites++;
        const patchedPaths = listLayerPaths(patch);
        const baseOpts = {};
        if (oid) baseOpts.ownerId = oid;
        if (replace) baseOpts.replace = true;
        if (sc === 'card' && cardFile) baseOpts.expectedFile = cardFile;
        let res = null;
        try {
            res = await enqueueWrite(() => {
                if (!opAlive()) return { ok: false, aborted: true };
                if (sc === 'phone' && !isValidPhoneOwner(oid)) {
                    safeToast('warning', 'Selected phone owner is no longer available.', api);
                    return { ok: false, aborted: true };
                }
                return runThemeOp(api, extra => api.patchThemeLayer(
                    sc,
                    patch,
                    Object.assign({}, baseOpts, extra.force ? { force: true } : {}),
                ), {
                    alive: opAlive,
                    kindLabel: kindLbl,
                    silentSuccess: true,
                    fallbackError: label ? `Could not update ${label}.` : 'Could not update theme layer.',
                    onStatus: ns => {
                        if (myWrite !== writeSeq) return;
                        st.notice = ns;
                        clearUndos();
                    },
                });
            });
        } finally {
            pendingWrites = Math.max(0, pendingWrites - 1);
        }
        if (!opAlive()) return { ok: false, aborted: true };
        if (res && res.ok) {
            if (replace) clearDrafts();
            else for (const pp of patchedPaths) clearDirtyForPath(pp);
            notifyChanged();
        }
        if (pendingWrites === 0 && myWrite === writeSeq) requestDraw();
        return res;
    };

    const draw = () => {
        if (!baseAlive()) return;
        cancelPreviewTimer();
        cancelPointerFlush();
        pendingDraw = false;
        const snap = captureUiState(host);
        const m = readMem(api);
        const s = readSettings(api);
        const hasChat = !!m;
        const owners = previewOwners(m);
        lastOwners = owners;
        if (!owners.some(x => x.id === st.ownerId)) {
            const prevOwner = st.ownerId;
            const nextOwner = pickDefaultOwner(owners);
            if (prevOwner !== '' && nextOwner !== prevOwner) {
                scopeSeq++;
                clearDrafts();
                clearUndos();
                strippedIconWarns.clear();
                st.notice = null;
            } else if (prevOwner === '' && nextOwner !== '') {
                scopeSeq++;
            }
            st.ownerId = nextOwner;
        }

        // Read model for active scope/owner, then ensure selected scope is available.
        let model = readThemeModel(api, st.scope === 'phone' ? st.ownerId : '');
        let cardInfo = model.cardInfo;
        let avail = scopeAvailability(hasChat, cardInfo, owners);
        if (!avail[st.scope] || !avail[st.scope].ok) {
            scopeSeq++;
            st.scope = hasChat ? 'chat' : 'global';
            clearDrafts();
            clearUndos();
            strippedIconWarns.clear();
            model = readThemeModel(api, '');
            cardInfo = model.cardInfo;
            avail = scopeAvailability(hasChat, cardInfo, owners);
        }
        ui.themeScope = st.scope;
        ui.themeOwner = st.ownerId;
        ui.themeScreen = st.screen;
        lastModel = model;
        lastPhoneLookJson = snapshotPhoneLook(s);

        const { apps, skippedCustom } = normalizeAppRows(model.apps, { scope: st.scope });
        lastApps = apps;
        const baseApps = apps.map(a => ({ id: a.id, type: a.type, label: a.base.label, icon: a.base.icon, color: a.base.color, disabled: a.disabled }));
        const origin = currentOrigin();
        const resolveAssetFn = makeResolveAssetFn(api);
        const isChatIcon = ref => isChatScopedIconImage(ref, { resolveAsset: resolveAssetFn, origin });
        const viewer = st.scope === 'phone' ? st.ownerId : null;

        const layer = model.layers[st.scope] || {};
        const layerPathList = listLayerPaths(layer);
        const layerPaths = new Set(layerPathList);
        const upTo = (st.scope === 'chat' || st.scope === 'phone')
            ? model.resolved
            : resolveUpToScope(model, st.scope, { baseApps, isChatIcon });
        const parentRes = resolveUpToScope(model, st.scope, { baseApps, isChatIcon, includeSelf: false });
        const eff = upTo.theme;
        const sources = model.resolved.sources || {};
        const otherCssLayers = THEME_SCOPES.filter(sc => sc !== st.scope && typeof model.layers[sc]?.customCss === 'string' && model.layers[sc].customCss.trim())
            .map(sc => scopeLabelOf(sc, cardInfo));
        const fCtx = { scope: st.scope, layerPaths, sources, upToSources: upTo.sources || {}, cardInfo, otherCssLayers };
        const scLbl = scopeLabelOf(st.scope, cardInfo);
        const cardLbl = scopeLabelOf('card', cardInfo);
        const cardWord = cardKindWord(cardInfo);

        // Reset per-render uniform token maps.
        ownerTokToId = new Map();
        ownerIdToTok = new Map();
        owners.forEach((ow, i) => {
            const tok = `__tho_${i + 1}`;
            ownerTokToId.set(tok, ow.id);
            ownerIdToTok.set(ow.id, tok);
        });
        iconTokToRef = new Map();
        iconRefToTok = new Map();
        const iconAssets = listUiIconAssets(api, { viewer });
        for (const ia of iconAssets) tokIcon(ia.ref);

        const fid = k => `${pfx}-${domSlug(k)}`;
        const countBy = pred => layerPathList.filter(pred).length;
        const quickCount = countBy(p => p === 'pack' || p.startsWith('appSkins.'));
        const styledCount = countBy(p => p.startsWith('palette.') || p.startsWith('fonts.') || STYLED_SCALARS.has(p));
        const deepCount = countBy(p => p.startsWith('variants.') || p.startsWith('terms.') || p === 'customCss');

        let phoneCount = listLayerPaths(model.layers.phone).length;
        if (!phoneCount && st.scope !== 'phone' && st.ownerId && m && isPlain(m.phoneThemes)) {
            const pk = slug(st.ownerId) || st.ownerId;
            const rawPh = (isSafeKey(pk) && hasOwn(m.phoneThemes, pk) && isPlain(m.phoneThemes[pk]))
                ? m.phoneThemes[pk]
                : (isSafeKey(st.ownerId) && hasOwn(m.phoneThemes, st.ownerId) && isPlain(m.phoneThemes[st.ownerId]) ? m.phoneThemes[st.ownerId] : null);
            if (rawPh) phoneCount = listLayerPaths(rawPh).length;
        }
        const scopeCounts = {
            global: listLayerPaths(model.layers.global).length,
            card: listLayerPaths(model.layers.card).length,
            chat: listLayerPaths(model.layers.chat).length,
            phone: phoneCount,
        };
        const hasCardFile = !!(cardInfo.available && (cardInfo.hasTheme || cardInfo.corrupt || cardInfo.unsupportedSchema));
        const canPromote = hasChat && !!cardInfo.available && scopeCounts.chat > 0;
        const canCopy = hasChat && !!cardInfo.available;
        lastToolbarCaps = { canPromote, canCopy, hasChat };
        const cAvail = !!cardInfo.available;
        const aiTarget = (st.aiTarget === 'card' && cAvail) ? 'card' : 'chat';
        const curOwner = owners.find(x => x.id === st.ownerId) || null;
        const isSharedScope = st.scope === 'global' || st.scope === 'card';

        // Scope selector + actions bar
        const scopeBtns = THEME_SCOPES.map(sc => {
            const av = avail[sc];
            const n = scopeCounts[sc];
            const active = st.scope === sc;
            return `<button type="button" class="menu_button phx-mini phx-theme-scope-btn${active ? ' is-on' : ''}" data-th-scope="${sc}" aria-pressed="${active ? 'true' : 'false'}" ${av.ok ? '' : 'disabled'} title="${esc(av.why)}">${esc(scopeLabelOf(sc, cardInfo))}${n ? ` <span class="phx-badge phx-badge-est">${n}</span>` : ''}</button>`;
        }).join('');

        const ownerSelHtml = st.scope === 'phone' && owners.length
            ? `<label class="phx-theme-owner" for="${esc(fid('owner'))}"><small>Phone:</small><select class="text_pole" id="${esc(fid('owner'))}" data-th-owner data-no-assist="1">${owners.map(ow => {
                const tok = ownerIdToTok.get(ow.id);
                return `<option value="${esc(tok)}" ${ow.id === st.ownerId ? 'selected' : ''}>${esc(ow.label)}</option>`;
            }).join('')}</select></label>`
            : '';

        const unavailNotes = [];
        if (!hasChat) unavailNotes.push('No chat open: editing Global' + (cAvail ? ` or ${cardLbl}` : '') + ' only.');
        if (!cAvail) unavailNotes.push('No active card/group: This card is disabled.');
        if (hasChat && !owners.length) unavailNotes.push('No phone-owning characters yet: This phone is disabled.');

        const cardErrBanner = (cardInfo.available && (cardInfo.unsupportedSchema || cardInfo.corrupt || cardInfo.error))
            ? `<div class="phx-note phx-warn" data-th-card-err><small>⚠ ${esc(cleanErr(m, s, cardInfo.error || (cardInfo.unsupportedSchema ? `Saved ${cardWord} theme uses an unsupported schema.` : `Saved ${cardWord} theme is corrupt.`)))}</small></div>`
            : '';

        const toolbarHtml = `<div class="phx-theme-bar">
          <div class="phx-row phx-theme-scopes" role="group" aria-label="Theme scope">
            <span class="phx-theme-bar-lbl"><b>Scope</b> ${tip('Cascade order: Global → This card/group → This chat → This phone. Only overrides are stored on each layer; narrower layers win.', { cost: '0 AI tokens' })}</span>
            ${scopeBtns}
            ${ownerSelHtml}
          </div>
          <div class="phx-row phx-theme-meta">
            <small class="phx-dim" style="flex:1">${esc(avail[st.scope].why)}${unavailNotes.length ? ' ' + esc(unavailNotes.join(' ')) : ''}</small>
            ${renderCardThemeInfoHtml(cardInfo, { m, settings: s })}
            ${cardInfo.available && typeof api.readActiveCardTheme === 'function' ? `<button type="button" class="menu_button phx-mini" data-th-act="reload-card" ${busyAction ? 'disabled' : ''} title="Reload saved ${esc(cardWord)} theme from disk">↻ ${cardInfo.loaded ? 'Reload' : 'Load'} ${esc(cardWord)}</button>` : ''}
          </div>
          <div class="phx-row phx-theme-actions">
            <button type="button" class="menu_button phx-mini" data-th-act="promote" ${canPromote && !busyAction ? '' : 'disabled'} title="${esc(!hasChat ? 'Open a chat first' : !cAvail ? 'No active card or group' : !scopeCounts.chat ? 'No chat overrides to promote' : `Copy shareable chat overrides to ${cardLbl} (spoiler-checked)`)}">⬆ Promote chat theme to ${esc(cardWord)}</button>
            <button type="button" class="menu_button phx-mini" data-th-act="copy-card" ${canCopy && !busyAction ? '' : 'disabled'} title="${esc(!hasChat ? 'Open a chat first' : !cAvail ? 'No active card or group' : `Copy ${cardLbl} theme overrides into this chat`)}">⬇ Copy ${esc(cardWord)} theme to chat</button>
            <select class="text_pole phx-theme-expmode" data-th-export-mode data-no-assist="1" aria-label="Export mode">
              <option value="layer" ${st.exportMode === 'layer' ? 'selected' : ''}>Export: ${esc(scLbl)}</option>
              <option value="resolved" ${st.exportMode === 'resolved' ? 'selected' : ''}>Export: Resolved</option>
            </select>
            <button type="button" class="menu_button phx-mini" data-th-act="export">⬇ Export (.json)</button>
            <button type="button" class="menu_button phx-mini phx-theme-import-btn" data-th-act="pick-import" ${busyAction ? 'disabled' : ''}>⬆ Import (.json)</button><input type="file" accept=".json,application/json" data-th-import data-no-assist="1" aria-hidden="true" tabindex="-1" ${busyAction ? 'disabled' : ''} hidden>
            <button type="button" class="menu_button phx-mini" data-th-act="reset-layer"${embeddedInApps ? ' data-aa="homereset"' : ''} ${busyAction ? 'disabled' : ''} title="Clear all overrides on ${esc(scLbl)}">↺ Reset layer</button>
            ${hasCardFile ? `<button type="button" class="menu_button phx-mini phx-red" data-th-act="delete-card" ${busyAction ? 'disabled' : ''} title="Delete the saved ${esc(cardWord)} theme file">🗑 Delete ${esc(cardWord)} theme</button>` : ''}
          </div>
          <div class="phx-row phx-theme-ai-bar">
            <input class="text_pole" type="text" data-th-ai-note data-hnote data-no-assist="1" value="${esc(st.aiNote)}" placeholder="Optional AI direction (e.g. gritty cyberpunk brands, Victorian)" aria-label="AI theme direction" ${hasChat ? '' : 'disabled'}>
            <select class="text_pole" data-htarget data-no-assist="1" aria-label="Save AI theme to" style="max-width:175px" ${hasChat ? '' : 'disabled'}>
              <option value="chat" ${aiTarget === 'chat' ? 'selected' : ''}>This chat</option>
              <option value="card" ${aiTarget === 'card' ? 'selected' : ''} ${cAvail ? '' : 'disabled'}>${esc(cardLbl)}${cAvail ? '' : ' (unavailable)'}</option>
            </select>
            <button type="button" class="menu_button phx-mini phx-prop-go" data-th-act="ai-theme"${embeddedInApps ? ' data-aa="hometheme"' : ''} ${hasChat && !busyAction ? '' : 'disabled'}${!hasChat ? ' title="Open a chat to run AI Theme"' : (busyAction ? ' title="Wait for the current theme action to finish"' : '')}>✨ AI Theme</button>
            <span data-hometheme-est>${estBadge(api, 'suggest')}</span>
          </div>
          <div class="phx-theme-legend phx-dim"><small><span class="phx-theme-dot is-here" aria-hidden="true">${DOT_GLYPHS.here}</span> Set on ${esc(scLbl)} · <span class="phx-theme-dot is-here is-shadowed" aria-hidden="true">${DOT_GLYPHS.shadowed}</span> Shadowed / stacked · <span class="phx-theme-dot is-inherited" aria-hidden="true">${DOT_GLYPHS.inherited}</span> Inherited · <span class="phx-theme-dot is-overridden" aria-hidden="true">${DOT_GLYPHS.overridden}</span> Overridden by narrower tier · ↺ resets this layer’s override</small></div>
        </div>`;

        // Depth 1: Quick (open)
        const layerPack = typeof layer.pack === 'string' ? layer.pack : '';
        const parentPack = parentRes.theme.pack || '';
        const packExtras = `${dotHtml('pack', fCtx)}${fieldResetHtml('pack', 'theme pack', fCtx)}`;
        const appRowsHtml = apps.map((a, ai) => {
            const aid = a.id;
            const lSk = (isPlain(layer.appSkins) && hasOwn(layer.appSkins, aid) && isPlain(layer.appSkins[aid])) ? layer.appSkins[aid] : {};
            const eSk = (isPlain(eff.appSkins) && hasOwn(eff.appSkins, aid) && isPlain(eff.appSkins[aid])) ? eff.appSkins[aid] : {};
            const pLbl = `appSkins.${aid}.label`;
            const pIco = `appSkins.${aid}.icon`;
            const pImg = `appSkins.${aid}.iconImage`;
            const pCol = `appSkins.${aid}.color`;
            const pHid = `appSkins.${aid}.hidden`;

            const pSk = (isPlain(parentRes.theme.appSkins) && hasOwn(parentRes.theme.appSkins, aid) && isPlain(parentRes.theme.appSkins[aid])) ? parentRes.theme.appSkins[aid] : {};
            const hasParentImg = !!(typeof pSk.iconImage === 'string' && pSk.iconImage.trim());
            const effLabel = String(hasOwn(lSk, 'label') ? lSk.label : (eSk.label || a.base.label));
            const effImg = String(hasOwn(lSk, 'iconImage') ? lSk.iconImage : (eSk.iconImage || ''));
            const effColor = safeDesignColor(hasOwn(lSk, 'color') ? lSk.color : (eSk.color || a.base.color), '#64748b');
            const effHidden = hasOwn(lSk, 'hidden') ? lSk.hidden === true : eSk.hidden === true;

            const safeLbl = safeInputText(m, hasOwn(lSk, 'label') ? lSk.label : (eSk.label || ''));
            const safeIco = safeInputText(m, hasOwn(lSk, 'icon') ? lSk.icon : (eSk.icon || ''));
            const safeImgUrl = safeInputText(m, effImg, { skipDataImage: true });
            const resolvedThumb = (effImg && !safeImgUrl.redacted) ? resolveIconWithApi(api, effImg, viewer, resolveAssetFn) : '';
            const safeBaseLbl = cleanProse(m, s, a.base.label);
            const safeBaseIco = safeBaseIcon(m, s, a.base.icon);
            const shownIcon = safeIco.redacted ? '📱' : (safeIco.value ? (sliceGraphemes(safeIco.value, 1) || safeBaseIco) : safeBaseIco);
            const safeAidDisplay = cleanProse(m, s, aid);
            const imgChatScoped = !!(effImg && isChatIcon(effImg));
            const showChatWarn = isSharedScope && (imgChatScoped || strippedIconWarns.has(aid));
            const curInAssets = !effImg || iconAssets.some(x => x.ref === effImg);
            const curTok = effImg ? tokIcon(effImg) : '';
            const customOptLabel = !curInAssets
                ? (isDataImage(effImg)
                    ? 'Current (embedded image)'
                    : `Current: ${sliceGraphemes(cleanProse(m, s, redactPathForAuthor(m, effImg, { includeSecretNames: true })), 48)}`)
                : '';

            const idLbl = fid(`ap-${ai}-${aid}-lbl`);
            const idIco = fid(`ap-${ai}-${aid}-ico`);
            const idSel = fid(`ap-${ai}-${aid}-imgsel`);
            const idUrl = fid(`ap-${ai}-${aid}-imgurl`);
            const idCol = fid(`ap-${ai}-${aid}-col`);
            const idHid = fid(`ap-${ai}-${aid}-hid`);
            const gLen = safeLbl.redacted
                ? 0
                : (safeLbl.value ? countGraphemes(safeLbl.value) : (safeBaseLbl === REDACTED_TEXT ? 0 : countGraphemes(safeBaseLbl)));
            const icInk = contrastInk(effColor, { backdrop: eff.palette?.bg || DEFAULT_THEME.palette.bg });
            const rowTitle = cleanProse(m, s, effLabel);
            const emptyImgLbl = hasParentImg ? 'Inherit (parent image)' : 'None (emoji)';

            return `<div class="phx-theme-app${effHidden ? ' is-hidden' : ''}" data-th-app="${esc(aid)}" data-th-app-type="${esc(a.type)}">
              <div class="phx-theme-app-head">
                <span class="phx-app-ic phx-theme-app-ic${resolvedThumb ? ' has-img' : ''}" data-th-app-ic="${esc(aid)}" style="background:${esc(effColor)};color:${esc(icInk)}">${resolvedThumb ? `<img src="${esc(resolvedThumb)}" alt="" data-hide-err="none">` : ''}<span data-th-ic-fb${resolvedThumb ? ' hidden' : ''}>${esc(shownIcon)}</span></span>
                <div class="phx-theme-app-title"><b>${esc(rowTitle)}</b><small class="phx-dim">${esc(safeBaseLbl)} · <code>${esc(safeAidDisplay)}</code></small></div>
                ${thChk(idHid, `<input type="checkbox" id="${esc(idHid)}" data-th-path="${esc(pHid)}" ${effHidden ? 'checked' : ''}>`, 'Hide', `${dotHtml(pHid, fCtx)}${fieldResetHtml(pHid, `${safeBaseLbl} visibility`, fCtx)}`)}
              </div>
              <div class="phx-theme-app-grid">
                ${thFld(idLbl, `Name <small class="phx-dim" data-th-gcount="${esc(aid)}">(${gLen}/${APP_LABEL_MAX})</small>`, `<input class="text_pole" type="text" id="${esc(idLbl)}" data-th-path="${esc(pLbl)}" data-th-max-graphemes="${APP_LABEL_MAX}"${safeLbl.redacted ? ' data-th-redacted="1"' : ''} data-no-assist="1" value="${esc(safeLbl.value)}" placeholder="${esc(safeLbl.redacted ? REDACTED_TEXT : safeBaseLbl)}">`, `${dotHtml(pLbl, fCtx)}${fieldResetHtml(pLbl, `${safeBaseLbl} name`, fCtx)}`)}
                ${thFld(idIco, 'Icon', `<input class="text_pole phx-theme-ico-in" type="text" id="${esc(idIco)}" data-th-path="${esc(pIco)}"${safeIco.redacted ? ' data-th-redacted="1"' : ''} data-no-assist="1" value="${esc(safeIco.value)}" placeholder="${esc(safeIco.redacted ? '📱' : safeBaseIco)}">`, `${dotHtml(pIco, fCtx)}${fieldResetHtml(pIco, `${safeBaseLbl} icon`, fCtx)}`)}
                ${thFld(idCol, 'Accent', `<div class="phx-theme-color"><input type="color" data-th-hex="${esc(pCol)}" data-no-assist="1" value="${esc(toHex6(effColor, '#64748b'))}" aria-label="${esc(safeBaseLbl)} accent picker"><input class="text_pole" type="text" id="${esc(idCol)}" data-th-path="${esc(pCol)}" data-no-assist="1" value="${esc(effColor)}" placeholder="${esc(a.base.color)}"></div>`, `${dotHtml(pCol, fCtx)}${fieldResetHtml(pCol, `${safeBaseLbl} accent`, fCtx)}`)}
                ${thFld(idSel, 'Image icon <small class="phx-dim">(UI bucket)</small>', `<div class="phx-row phx-theme-imgrow"><select class="text_pole" id="${esc(idSel)}" data-th-icon-sel="${esc(aid)}" data-no-assist="1"><option value="">${esc(emptyImgLbl)}</option>${!curInAssets ? `<option value="${esc(curTok)}" selected>${esc(customOptLabel)}</option>` : ''}${iconAssets.map(ia => {
                    const tok = iconRefToTok.get(ia.ref);
                    const tagTxt = isSharedScope && ia.chatScoped ? ' (chat-only)' : (ia.kind === 'icon' ? '' : ` · ${ia.kind}`);
                    return `<option value="${esc(tok)}" ${ia.ref === effImg ? 'selected' : ''}>${esc(ia.label + tagTxt)}</option>`;
                }).join('')}</select><input class="text_pole" type="text" id="${esc(idUrl)}" data-th-icon-url="${esc(aid)}" data-th-path="${esc(pImg)}"${safeImgUrl.redacted ? ' data-th-redacted="1"' : ''} data-no-assist="1" value="${esc(safeImgUrl.value)}" placeholder="${esc(safeImgUrl.redacted ? REDACTED_TEXT : 'assetId or local .png')}" aria-label="${esc(safeBaseLbl)} image icon reference"></div>`, `${dotHtml(pImg, fCtx)}${fieldResetHtml(pImg, `${safeBaseLbl} image icon`, fCtx)}`, {
                    cls: 'phx-span2',
                    after: `<small class="phx-warn" data-th-icon-warn="${esc(aid)}" aria-live="polite"${showChatWarn ? '' : ' hidden'}>${showChatWarn ? esc(chatIconWarnText(st.scope, cardInfo)) : ''}</small>`,
                })}
              </div>
            </div>`;
        }).join('');

        const quickHtml = advGroup(`${dkPfx}-quick`, '⚡ Quick — Theme Packs & App Skins', `
          <div class="phx-fld">
            <div class="phx-fld-head"><b>Era / Genre Theme Packs</b> <span class="phx-badge phx-badge-act">0 AI tokens</span> ${packExtras}</div>
            ${renderThemePackCardsHtml({ packs: model.packs, activePack: eff.pack || '', layerPack, parentPack, attr: 'data-th-pack' })}
          </div>
          <div class="phx-fld" style="margin-top:8px">
            <div class="phx-fld-head"><b>App names, icons, accents &amp; visibility</b> <small class="phx-dim">(${apps.length} apps · blank = inherit)</small></div>
            ${skippedCustom ? `<small class="phx-dim">${skippedCustom} custom app(s) (<code>x-*</code>) are chat-only and hidden on the shared ${esc(scLbl)} layer.</small>` : ''}
            <div class="phx-theme-apps">${appRowsHtml}</div>
          </div>
        `, { changed: quickCount, open: true, openMap, simple: false });

        // Depth 2: Styled (collapsed)
        const paletteHtml = PALETTE_KEYS.map(k => {
            const path = `palette.${k}`;
            const lbl = PALETTE_LABELS[k] || pretty(k);
            const rawVal = (isPlain(layer.palette) && hasOwn(layer.palette, k)) ? layer.palette[k] : (eff.palette[k] || DEFAULT_THEME.palette[k]);
            const shown = safeDesignColor(rawVal, DEFAULT_THEME.palette[k]);
            const sw = safeDesignColor(shown, '#64748b');
            const id = fid(`pal-${k}`);
            return thFld(id, esc(lbl), `<div class="phx-theme-color"><input type="color" data-th-hex="${esc(path)}" data-no-assist="1" value="${esc(toHex6(shown, '#64748b'))}" aria-label="${esc(lbl)} color picker"><input class="text_pole" type="text" id="${esc(id)}" data-th-path="${esc(path)}" data-no-assist="1" value="${esc(shown)}" placeholder="#rrggbb or rgba(...)"><span class="phx-theme-swatch" data-th-swatch="${esc(path)}" style="background:${esc(sw)}"></span></div>`, `${dotHtml(path, fCtx)}${fieldResetHtml(path, lbl, fCtx)}`);
        }).join('');

        const selField = (path, label, curVal, options, extraTip = '') => {
            const id = fid(path);
            return thFld(id, esc(label), `<select class="text_pole" id="${esc(id)}" data-th-path="${esc(path)}" data-no-assist="1">${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(curVal ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`, `${extraTip}${dotHtml(path, fCtx)}${fieldResetHtml(path, label, fCtx)}`);
        };
        const txtField = (path, label, curVal, placeholder, maxLen, extraTip = '', { asciiMax = false } = {}) => {
            const id = fid(path);
            const sv = safeInputText(m, curVal);
            const lenAttr = asciiMax ? ` maxlength="${maxLen}"` : ` data-th-max-graphemes="${maxLen}"`;
            return thFld(id, esc(label), `<input class="text_pole" type="text" id="${esc(id)}" data-th-path="${esc(path)}"${sv.redacted ? ' data-th-redacted="1"' : ''} data-no-assist="1"${lenAttr} value="${esc(sv.value)}" placeholder="${esc(sv.redacted ? REDACTED_TEXT : placeholder)}">`, `${extraTip}${dotHtml(path, fCtx)}${fieldResetHtml(path, label, fCtx)}`);
        };

        const radId = fid('radius');
        const radVal = Number.isFinite(Number(eff.radius)) ? Number(eff.radius) : DEFAULT_THEME.radius;
        const emojiOpts = EMOJI_BANK_IDS.map(id => {
            const bk = hasOwn(EMOJI_BANKS, id) ? EMOJI_BANKS[id] : { label: pretty(id), reactions: [] };
            return [id, `${bk.label} (${(bk.reactions || []).slice(0, 3).join(' ')})`];
        });
        const wkArr = Array.isArray(eff.weekdays) ? eff.weekdays : [];
        const moArr = Array.isArray(eff.months) ? eff.months : [];
        const calListHtml = (key, label, defaults, arr, maxLen, colsCls) => {
            const slots = defaults.map((_, i) => safeInputText(m, arr[i] || ''));
            const remaining = slots.filter(sv => !sv.redacted && sv.value.trim()).map(sv => sv.value.trim());
            const splitSpoiler = !!(m && remaining.length > 1 && hasFieldSpoiler(m, remaining.join(' ')));
            return `<div class="phx-fld phx-span2">
          <div class="phx-fld-head"><span>${esc(label)} <small class="phx-dim">(blank = default)</small></span> ${dotHtml(key, fCtx)}${fieldResetHtml(key, label, fCtx)}</div>
          <div class="phx-theme-calgrid ${colsCls}">${defaults.map((defLbl, i) => {
              const baseSv = slots[i];
              const sv = (splitSpoiler && !baseSv.redacted && baseSv.value.trim()) ? { value: '', redacted: true } : baseSv;
              const cid = fid(`${key}-${i}`);
              return `<input class="text_pole" type="text" id="${esc(cid)}" data-th-list="${esc(key)}" data-th-idx="${i}"${sv.redacted ? ' data-th-redacted="1"' : ''} data-no-assist="1" data-th-max-graphemes="${maxLen}" value="${esc(sv.value)}" placeholder="${esc(sv.redacted ? REDACTED_TEXT : defLbl)}" aria-label="${esc(label)} ${i + 1} (${esc(defLbl)})">`;
          }).join('')}</div>
        </div>`;
        };

        const styledHtml = advGroup(`${dkPfx}-styled`, '🎨 Styled — Palette, Fonts, Shape & Locale', `
          <div class="phx-fld-head"><b>Palette</b> <small class="phx-dim">Accepts #hex and rgba(…)</small></div>
          <div class="phx-theme-palette">${paletteHtml}</div>
          <div class="phx-grid2" style="margin-top:8px">
            ${selField('surfaceMode', 'Surface mode', eff.surfaceMode, SURFACE_MODES.map(v => [v, pretty(v)]))}
            ${FONT_SLOTS.map(sl => selField(`fonts.${sl}`, `Font · ${FONT_SLOT_LABELS[sl] || pretty(sl)}`, eff.fonts[sl], FONT_STACK_LIST.map(f => [f.id, f.label]))).join('')}
            ${thFld(radId, 'Corner radius <small class="phx-dim">(0–28 px)</small>', `<div class="phx-row"><input type="range" min="0" max="28" step="1" data-th-range="radius" data-no-assist="1" value="${esc(radVal)}" aria-label="Corner radius slider" style="flex:1"><input class="text_pole" type="number" id="${esc(radId)}" min="0" max="28" step="1" data-th-path="radius" data-no-assist="1" value="${esc(radVal)}" style="max-width:5.2em;flex:0 0 5.2em"></div>`, `${dotHtml('radius', fCtx)}${fieldResetHtml('radius', 'corner radius', fCtx)}`)}
            ${selField('iconShape', 'Icon shape', eff.iconShape, ICON_SHAPES.map(v => [v, pretty(v)]))}
            ${selField('bezel', 'OS bezel', eff.bezel, BEZELS.map(v => [v, BEZEL_LABELS[v] || pretty(v)]))}
            ${selField('bubbleStyle', 'Bubble style', eff.bubbleStyle, BUBBLE_STYLES.map(v => [v, pretty(v)]))}
            ${selField('emojiBank', 'Emoji / kaomoji bank', eff.emojiBank, emojiOpts)}
            ${txtField('carrier', 'Carrier name', eff.carrier || '', 'e.g. NovaNet, Leyline', 24)}
            ${txtField('signalLabel', 'Signal label', eff.signalLabel || '', 'e.g. 5G, MESH, AETHER', 12)}
            ${txtField('tld', 'Default TLD', eff.tld || '', '.com', 26, tip('Domain suffix used in browser/links (e.g. .com, .grid, .spire).'), { asciiMax: true })}
            ${txtField('currency', 'Currency symbol', eff.currency || '', '$', 12)}
            ${selField('dateFormat', 'Date format', eff.dateFormat, DATE_FORMATS.map(v => [v, DATE_FORMAT_LABELS[v] || v]))}
            ${selField('timeFormat', 'Time format', eff.timeFormat, TIME_FORMATS.map(v => [v, TIME_FORMAT_LABELS[v] || v]))}
            ${txtField('era', 'Era label', eff.era || '', 'e.g. Third Age, 2099 CE', 40)}
            ${calListHtml('weekdays', 'Custom weekdays (Mon–Sun)', DEFAULT_WEEKDAYS, wkArr, 18, 'is-7')}
            ${calListHtml('months', 'Custom months (1–12)', DEFAULT_MONTHS, moArr, 24, 'is-12')}
          </div>
        `, { changed: styledCount, open: false, openMap, simple: false });

        // Depth 3: Deep (collapsed)
        const variantsHtml = Object.entries(APP_VARIANTS).map(([aid, list]) => {
            const lbl = `${VARIANT_APP_LABELS[aid] || pretty(aid)} layout`;
            return selField(`variants.${aid}`, lbl, (eff.variants && eff.variants[aid]) || list[0], list.map(v => [v, pretty(v)]));
        }).join('');

        const termsHtml = Object.entries(DEFAULT_APP_TERMS).map(([aid, map]) => {
            const appLbl = TERM_APP_LABELS[aid] || pretty(aid);
            const keys = Object.keys(map);
            const ovN = keys.filter(tk => layerPaths.has(`terms.${aid}.${tk}`)).length;
            const dk = `${dkPfx}-terms-${aid}`;
            const isOpen = openMap instanceof Map ? !!openMap.get(dk) : !!(openMap && hasOwn(openMap, dk) && openMap[dk]);
            const rows = keys.map(tk => {
                const path = `terms.${aid}.${tk}`;
                const lVal = (isPlain(layer.terms) && hasOwn(layer.terms, aid) && isPlain(layer.terms[aid]) && hasOwn(layer.terms[aid], tk)) ? layer.terms[aid][tk] : '';
                const eVal = (isPlain(eff.terms) && hasOwn(eff.terms, aid) && isPlain(eff.terms[aid]) && hasOwn(eff.terms[aid], tk)) ? eff.terms[aid][tk] : '';
                const sv = safeInputText(m, lVal || eVal);
                const id = fid(`tm-${aid}-${tk}`);
                const tLbl = pretty(tk);
                return thFld(id, esc(tLbl), `<input class="text_pole" type="text" id="${esc(id)}" data-th-path="${esc(path)}"${sv.redacted ? ' data-th-redacted="1"' : ''} data-no-assist="1" data-th-max-graphemes="40" value="${esc(sv.value)}" placeholder="${esc(sv.redacted ? REDACTED_TEXT : map[tk])}">`, `${dotHtml(path, fCtx)}${fieldResetHtml(path, `${appLbl} ${tLbl}`, fCtx)}`);
            }).join('');
            return `<details class="phx-sec phx-theme-termgrp" data-dkey="${esc(dk)}"${isOpen ? ' open' : ''}><summary><b>${esc(appLbl)}</b> <small class="phx-dim">(${keys.length} terms)</small>${ovN ? ` <span class="phx-adv-badge">· ${ovN} changed</span>` : ''}</summary><div class="phx-grid2">${rows}</div></details>`;
        }).join('');

        const layerCssRaw = typeof layer.customCss === 'string' ? layer.customCss : '';
        const safeCss = safeInputText(m, layerCssRaw);
        const cssId = fid('customCss');
        const cssStatusId = fid('customCss-status');
        const deepHtml = advGroup(`${dkPfx}-deep`, '🛠 Deep — Variants, Terminology & Custom CSS', `
          <div class="phx-fld-head"><b>App layout / genre variants</b></div>
          <div class="phx-grid2">${variantsHtml}</div>
          <div class="phx-fld-head" style="margin-top:8px"><b>Per-app terminology &amp; microcopy</b> <small class="phx-dim">(blank = default)</small></div>
          <div class="phx-theme-terms">${termsHtml}</div>
          <div style="margin-top:8px">
            ${thFld(cssId, `Scoped custom CSS <small class="phx-dim">(${esc(scLbl)} layer)</small>`, `<textarea class="text_pole phx-mono phx-theme-css" id="${esc(cssId)}" rows="7" spellcheck="false" data-th-path="customCss" data-th-css="1" aria-describedby="${esc(cssStatusId)}"${safeCss.redacted ? ' data-th-redacted="1"' : ''} data-no-assist="1" placeholder="${esc(safeCss.redacted ? REDACTED_TEXT : '.qt-bubble { letter-spacing: 0.01em; }')}">${esc(safeCss.value)}</textarea>`, `${tip('Scoped automatically to .qt-phone. Strips @import, external url()/image-set(), external @font-face, position: fixed, and HTML/style breakouts. Layers concatenate from Global to Phone.')}${dotHtml('customCss', fCtx)}${fieldResetHtml('customCss', 'custom CSS', fCtx)}`, {
                after: `<div id="${esc(cssStatusId)}" data-th-css-status aria-live="polite">${renderCssStatusHtml(safeCss.redacted ? '' : safeCss.value, api, { m, settings: s })}</div>`
                    + (otherCssLayers.length ? `<small class="phx-dim">Also active from: ${esc(otherCssLayers.join(', '))} (layers stack in cascade order).</small>` : '')
                    + `<div class="phx-row" style="margin-top:4px"><button type="button" class="menu_button phx-mini" data-th-act="save-css">💾 Save CSS</button></div>`,
            })}
          </div>
        `, { changed: deepCount, open: false, openMap, simple: false });

        // Live preview pane
        const screenBtns = PREVIEW_SCREENS.map(([k, l]) =>
            `<button type="button" class="menu_button phx-mini${st.screen === k ? ' is-on' : ''}" data-th-screen="${k}" aria-pressed="${st.screen === k ? 'true' : 'false'}">${esc(l)}</button>`
        ).join('');
        const pvCaption = st.scope === 'phone' && curOwner ? `${curOwner.label}’s phone` : scLbl;
        const previewHtml = `<aside class="phx-theme-preview-col" aria-label="Live theme preview">
          <div class="phx-theme-preview">
            <div class="phx-row"><b style="flex:1">👁 Live preview</b><span class="phx-badge phx-badge-act">0 tokens</span></div>
            <small class="phx-dim">Showing ${esc(pvCaption)} · script-free sandbox</small>
            <div class="phx-theme-screens" role="group" aria-label="Preview screen">${screenBtns}</div>
            <div class="phx-theme-preview-box"><iframe class="phx-theme-preview-frame" sandbox="" width="351" height="675" title="Theme live preview" data-th-preview-frame></iframe></div>
          </div>
        </aside>`;

        destroyInnerCtrls();
        host.innerHTML = `<div class="phx-theme-studio" data-theme-studio="1" data-th-active-scope="${esc(st.scope)}">
          <div class="phx-row phx-theme-title"><h3 style="margin:0;flex:1">${embeddedInApps ? '🏠 Home &amp; Look · Theme Studio' : '🖌 Theme Studio'}</h3>${!isSharedScope && model.hasWorldDesign && !eff.pack ? '<span class="phx-badge phx-badge-est" title="World Design Brief provides baseline tokens until a Theme Pack is picked">World Design baseline</span>' : ''}</div>
          ${toolbarHtml}
          ${cardErrBanner}
          <div data-th-notice-slot aria-live="polite">${renderNoticeHtml()}</div>
          <div class="phx-theme-layout">
            <div class="phx-theme-editor" data-scroll-key="${esc(dkPfx)}-editor">${quickHtml}${styledHtml}${deepHtml}</div>
            ${previewHtml}
          </div>
        </div>`;

        if (dirtyInputs.size) {
            const pathEls = Array.from(host.querySelectorAll('[data-th-path]'));
            const findPathEl = p => pathEls.find(n => n.dataset && n.dataset.thPath === p) || null;
            const dirtyLists = new Set();
            for (const [dk, rawVal] of [...dirtyInputs.entries()]) {
                if (dk.startsWith('path:')) {
                    const p = dk.slice(5);
                    const el = findPathEl(p);
                    if (!el) { dirtyInputs.delete(dk); setDraftField(p, undefined); continue; }
                    el.value = rawVal;
                    if (p === 'customCss') {
                        const slot = host.querySelector('[data-th-css-status]');
                        if (slot) slot.innerHTML = renderCssStatusHtml(rawVal, api, { m, settings: s });
                    } else if (p === 'radius' && !badNum(el)) {
                        const rng = host.querySelector('[data-th-range="radius"]');
                        if (rng) rng.value = String(Math.max(0, Math.min(28, Math.round(Number(rawVal)))));
                    } else if (p.startsWith('appSkins.') && p.endsWith('.label')) {
                        const aid = p.split('.')[1];
                        const gc = Array.from(host.querySelectorAll('[data-th-gcount]')).find(n => n.dataset && n.dataset.thGcount === aid);
                        if (gc) gc.textContent = `(${countGraphemes(rawVal)}/${APP_LABEL_MAX})`;
                    } else if (p.startsWith('appSkins.') && p.endsWith('.iconImage')) {
                        updateIconWarnDom(p.split('.')[1], rawVal.trim());
                    } else if (isColorPath(p)) {
                        const clean = safeDesignColor(rawVal.trim(), '');
                        if (clean) {
                            const sw = Array.from(host.querySelectorAll('[data-th-swatch]')).find(n => n.dataset && n.dataset.thSwatch === p);
                            if (sw && sw.style) sw.style.background = clean;
                            const hx = Array.from(host.querySelectorAll('[data-th-hex]')).find(n => n.dataset && n.dataset.thHex === p);
                            if (hx) hx.value = toHex6(clean, '#64748b');
                        }
                    }
                } else if (dk.startsWith('list:')) {
                    const [, key, idxStr] = dk.split(':');
                    const el = (key === 'weekdays' || key === 'months')
                        ? Array.from(host.querySelectorAll(`[data-th-list="${key}"]`)).find(n => String(n.dataset?.thIdx) === idxStr)
                        : null;
                    if (!el) { dirtyInputs.delete(dk); continue; }
                    el.value = rawVal;
                    dirtyLists.add(key);
                }
            }
            for (const key of ['weekdays', 'months']) {
                if (dirtyLists.has(key)) setDraftField(key, readListValues(key, key === 'weekdays' ? 7 : 12));
                else if (hasOwn(draftPatch, key)) setDraftField(key, undefined);
            }
            for (const dp of listLayerPaths(draftPatch)) {
                if (dp === 'weekdays' || dp === 'months') continue;
                if (!dirtyInputs.has('path:' + dp)) setDraftField(dp, undefined);
            }
        } else if (Object.keys(draftPatch).length) {
            draftPatch = Object.create(null);
        }
        if (!dirtyInputs.has('path:customCss')) markCssDirty(false);

        const studioEl = host.querySelector('[data-theme-studio]');
        if (studioEl) {
            innerTipsCtrl = bindTooltips(studioEl);
            innerDetailsCtrl = bindDetailsMemory(studioEl, openMap, { apply: true });
        }
        refreshPreview();
        restoreUiState(host, snap);
    };

    const readListValues = (key, len) => {
        if (key !== 'weekdays' && key !== 'months') return [];
        const maxG = key === 'weekdays' ? 18 : 24;
        const out = new Array(len).fill('');
        const els = host.querySelectorAll(`[data-th-list="${key}"]`);
        for (const el of els) {
            const i = Number(el.dataset.thIdx);
            if (!Number.isInteger(i) || i < 0 || i >= len) continue;
            const rawVal = String(el.value || '').trim();
            if (el.dataset.thRedacted === '1' && (!rawVal || rawVal === REDACTED_TEXT)) {
                const prev = lastModel?.layers?.[st.scope]?.[key];
                out[i] = Array.isArray(prev) && prev[i] ? String(prev[i]) : '';
            } else {
                out[i] = sliceGraphemes(rawVal, maxG).trim();
            }
        }
        return out;
    };

    const updateIconWarnDom = (appId, ref) => {
        const el = Array.from(host.querySelectorAll('[data-th-icon-warn]')).find(n => n.dataset && n.dataset.thIconWarn === appId);
        if (!el) return;
        const isShared = st.scope === 'global' || st.scope === 'card';
        const resolveAssetFn = makeResolveAssetFn(api);
        const warn = isShared && !!ref && isChatScopedIconImage(ref, { resolveAsset: resolveAssetFn, origin: currentOrigin() });
        if (!warn) strippedIconWarns.delete(appId);
        el.hidden = !warn;
        el.textContent = warn ? chatIconWarnText(st.scope, lastModel?.cardInfo) : '';
    };

    const handleImport = async file => {
        if (!file || !baseAlive() || busyAction) return;
        await runBusyAction(null, async finishAndDraw => {
            const initCardFile = currentCardFile();
            const myOwner = st.ownerId;
            const opAlive = makeOpAlive({ checkCard: false });
            let loaded;
            try { loaded = await readThemePackFile(file); }
            catch (err) { loaded = { ok: false, error: `Could not read file: ${String((err && err.message) || err)}` }; }
            if (!opAlive()) return;
            const m = readMem(api);
            const s = readSettings(api);
            if (!loaded.ok) {
                const msg = cleanErr(m, s, loaded.error);
                safeToast('error', msg, api);
                st.notice = { level: 'error', text: msg, warnings: [] };
                clearUndos();
                updateNoticeDom();
                return;
            }
            const origin = currentOrigin();
            const resolveAssetFn = makeResolveAssetFn(api);
            const inspFn = (api && typeof api.inspectThemePack === 'function') ? api.inspectThemePack : inspectThemePack;
            let inspected;
            try {
                inspected = inspFn(loaded.text, {
                    origin,
                    isChatIcon: ref => isChatScopedIconImage(ref, { resolveAsset: resolveAssetFn, origin }),
                });
            } catch (err) {
                inspected = { ok: false, error: (err && err.message) || String(err) || 'Could not inspect theme pack.' };
            }
            const cardInfo = readFreshCardInfo();
            const owners = previewOwners(m);
            const avail = scopeAvailability(!!m, cardInfo, owners);
            const ownerEntry = myOwner ? owners.find(x => x.id === myOwner) : null;
            if (avail.phone.ok && !ownerEntry) {
                avail.phone = { ok: false, why: 'Selected phone owner is no longer available.' };
            }
            const effScope = (THEME_SCOPES.includes(st.scope) && avail[st.scope]?.ok) ? st.scope : 'global';
            const prefix = `phx-thimp${safeSuffix}-${++_impSeq}`;
            const html = renderImportPreviewHtml(inspected, {
                targetScope: effScope, avail, cardInfo,
                ownerLabel: ownerEntry ? ownerEntry.label : '',
                m, settings: s, prefix,
            });
            const doc = host.ownerDocument || (typeof document !== 'undefined' ? document : null);
            let box = null;
            if (doc && typeof doc.createElement === 'function') {
                box = doc.createElement('div');
                box.innerHTML = html;
            }
            if (!inspected || !inspected.ok || !isPlain(inspected.pack)) {
                const msg = cleanErr(m, s, (inspected && inspected.error) || 'Invalid theme pack.');
                safeToast('error', msg, api);
                st.notice = {
                    level: 'error', text: msg,
                    warnings: collectOpWarnings(inspected, m, s),
                    unsupportedSchema: !!(inspected && inspected.unsupportedSchema),
                };
                clearUndos();
                updateNoticeDom();
                const c = stCtx();
                if (c && typeof c.callGenericPopup === 'function' && c.POPUP_TYPE) {
                    try {
                        await c.callGenericPopup(box || html, c.POPUP_TYPE.TEXT, '', {
                            okButton: 'Close', wide: true, allowVerticalScrolling: true, onClosing: () => true,
                        });
                    } catch (_e) { /* ignore */ }
                }
                return;
            }

            let capturedScope = null;
            let capturedReplace = null;
            const captureModal = () => {
                if (!box || typeof box.querySelector !== 'function') return;
                const scEl = box.querySelector('[data-th-imp-scope]');
                if (scEl) capturedScope = String(scEl.value ?? '');
                const rpEl = box.querySelector('[data-th-imp-replace]');
                if (rpEl) capturedReplace = !!rpEl.checked;
            };
            const onModalChange = ev => {
                const mt = ev && ev.target;
                if (!mt || !mt.dataset || mt.dataset.thImpScope === undefined) return;
                const warnEl = typeof box.querySelector === 'function' ? box.querySelector('[data-th-imp-scope-warn]') : null;
                if (!warnEl) return;
                const curM = readMem(api);
                const curCard = readFreshCardInfo();
                const txt = importScopeWarningText(String(mt.value || ''), { inspected, cardInfo: curCard, hasChat: !!curM, m: curM });
                warnEl.hidden = !txt;
                const sm = typeof warnEl.querySelector === 'function' ? warnEl.querySelector('small') : null;
                if (sm) sm.textContent = txt;
                else warnEl.textContent = txt;
            };
            if (box && typeof box.addEventListener === 'function') box.addEventListener('change', onModalChange);
            let ok = false;
            try {
                ok = await confirmDialog(box || html, {
                    okButton: 'Import theme pack', cancelButton: 'Cancel', wide: true,
                    onClosing: () => { captureModal(); return true; },
                });
            } finally {
                if (box && typeof box.removeEventListener === 'function') box.removeEventListener('change', onModalChange);
            }
            if (!ok || !opAlive()) return;
            if (capturedScope === null || capturedReplace === null) captureModal();
            const chosenRaw = box ? String(capturedScope ?? '') : effScope;
            const replace = box ? !!capturedReplace : false;

            const m2 = readMem(api);
            const cardInfo2 = readFreshCardInfo();
            const owners2 = previewOwners(m2);
            const avail2 = scopeAvailability(!!m2, cardInfo2, owners2);
            if (!THEME_SCOPES.includes(chosenRaw) || !avail2[chosenRaw]?.ok) {
                safeToast('warning', 'Selected import scope is no longer available; import cancelled.', api);
                return;
            }
            const targetScope = chosenRaw;
            if (targetScope === 'phone' && (!myOwner || !owners2.some(x => x.id === myOwner))) {
                safeToast('warning', 'Selected phone owner is no longer available; import cancelled.', api);
                return;
            }
            const targetAlive = () => opAlive()
                && (targetScope !== 'card' || currentCardFile() === initCardFile)
                && (targetScope !== 'phone' || isValidPhoneOwner(myOwner));
            if (!targetAlive()) {
                safeToast('warning', targetScope === 'card'
                    ? 'Active card or group changed; import cancelled.'
                    : 'Selected phone owner is no longer available; import cancelled.', api);
                return;
            }
            if (typeof api.importThemePack !== 'function') {
                safeToast('error', 'Theme pack import is unavailable.', api);
                return;
            }
            const res = await runThemeOp(api, extra => {
                const impOpts = {
                    scope: targetScope,
                    ownerId: targetScope === 'phone' ? myOwner : '',
                    replace,
                    force: !!extra.force,
                };
                if (targetScope === 'card' && initCardFile) impOpts.expectedFile = initCardFile;
                return api.importThemePack(loaded.text, impOpts);
            }, {
                alive: targetAlive,
                kindLabel: cardKindWord(cardInfo2),
                fallbackError: 'Could not import theme pack.',
                successMsg: `Imported “${inspected.pack.name || 'Theme Pack'}” into ${scopeLabelOf(targetScope, cardInfo2)}.`,
                onStatus: ns => { st.notice = ns; clearUndos(); },
            });
            if (!targetAlive()) return;
            if (res && res.ok) {
                clearDrafts();
                strippedIconWarns.clear();
                if (typeof res.undo === 'function') {
                    st.lastImportUndo = {
                        fn: res.undo,
                        scope: targetScope,
                        cardFile: targetScope === 'card' ? initCardFile : '',
                    };
                    if (st.notice) st.notice.canUndoImport = true;
                }
                notifyChanged();
            } else {
                clearUndos();
            }
            finishAndDraw();
        });
    };

    const handleExport = () => {
        if (!baseAlive() || typeof api.exportThemePack !== 'function') return;
        const m = readMem(api);
        const s = readSettings(api);
        const expScope = st.exportMode === 'resolved' ? 'resolved' : st.scope;
        const cardInfo = lastModel?.cardInfo;
        const name = expScope === 'resolved'
            ? 'Phone Sim Theme'
            : `Phone Sim ${scopeLabelOf(st.scope, cardInfo)} Theme`;
        try {
            const res = api.exportThemePack({
                scope: expScope,
                ownerId: st.scope === 'phone' ? st.ownerId : '',
                name,
            });
            const warnings = collectOpWarnings(res, m, s);
            if (!res || !res.ok) {
                const isTooLarge = !!(res && res.tooLarge);
                const isSpoiler = !!(res && (res.spoiler || res.blocked));
                const fb = isTooLarge
                    ? `Theme pack exceeds the ${Math.round(MAX_THEME_PACK_BYTES / 1024)} KB export limit. Remove large embedded icon images or trim custom CSS and try again.`
                    : 'Could not export theme pack.';
                const rawErr = (res && res.error) || fb;
                const prefix = isSpoiler
                    ? 'Spoiler blocked: '
                    : (isTooLarge && !/too large|exceed|limit|256/i.test(String(rawErr)) ? 'Pack too large: ' : '');
                const msg = cleanErr(m, s, prefix + String(rawErr));
                safeToast('error', msg, api);
                st.notice = { level: 'error', text: msg, warnings, spoiler: isSpoiler, tooLarge: isTooLarge };
                clearUndos();
                updateNoticeDom();
                return;
            }
            const doc = host.ownerDocument || (typeof document !== 'undefined' ? document : null);
            if (!doc || typeof doc.createElement !== 'function') {
                const msg = 'Could not export theme pack: download is unavailable in this environment.';
                safeToast('error', msg, api);
                st.notice = { level: 'error', text: msg, warnings };
                clearUndos();
                updateNoticeDom();
                return;
            }
            const json = typeof res.json === 'string' ? res.json : JSON.stringify(res.pack || {}, null, 2);
            const blob = new Blob([json], { type: 'application/json' });
            let url = '';
            let triggered = false;
            try {
                url = URL.createObjectURL(blob);
                const link = doc.createElement('a');
                link.href = url;
                link.download = `phonesim-theme-${slug(expScope) || 'pack'}.json`;
                if (typeof link.click === 'function') link.click();
                triggered = true;
            } finally {
                if (url) {
                    if (!triggered) {
                        try { URL.revokeObjectURL(url); } catch (_e) { /* */ }
                    } else {
                        const createdUrl = url;
                        const revoke = () => {
                            const tm = pendingBlobUrls.get(createdUrl);
                            if (tm) clearTimeout(tm);
                            pendingBlobUrls.delete(createdUrl);
                            try { URL.revokeObjectURL(createdUrl); } catch (_e) { /* */ }
                        };
                        const tm = setTimeout(revoke, 2000);
                        if (tm && typeof tm.unref === 'function') tm.unref();
                        pendingBlobUrls.set(createdUrl, tm);
                    }
                }
            }
            for (const w of warnings.slice(0, 5)) safeToast('warning', w, api);
            if (warnings.length > 5) safeToast('warning', `+${warnings.length - 5} more warning(s) shown in Theme Studio.`, api);
            safeToast('success', `Exported ${expScope} theme pack.`, api, { timeOut: 2200 });
            st.notice = { level: warnings.length ? 'warn' : 'ok', text: `Exported ${expScope} theme pack.`, warnings };
            clearUndos();
            updateNoticeDom();
        } catch (err) {
            const msg = cleanErr(m, s, (err && err.message) || err || 'Could not export theme pack.');
            safeToast('error', msg, api);
            st.notice = { level: 'error', text: msg, warnings: [] };
            clearUndos();
            updateNoticeDom();
        }
    };

    const runUndoAction = async (kind, actBtn) => {
        if (busyAction) return;
        const isImport = kind === 'import';
        const rec = isImport ? st.lastImportUndo : st.lastCopyUndo;
        if (!rec || typeof rec.fn !== 'function') return;
        await runBusyAction(actBtn, async finishAndDraw => {
            if (isImport) st.lastImportUndo = null;
            else st.lastCopyUndo = null;
            if (st.notice) {
                if (isImport) st.notice.canUndoImport = false;
                else st.notice.canUndoCopy = false;
            }
            const opAlive = makeOpAlive({
                checkCard: rec.scope === 'card',
                cardFile: rec.scope === 'card' ? rec.cardFile : undefined,
            });
            if (!opAlive()) {
                if (baseAlive()) updateNoticeDom();
                return;
            }
            let r = null;
            try {
                r = await rec.fn();
            } catch (err) {
                r = { ok: false, error: (err && err.message) || String(err) };
            }
            if (!opAlive()) {
                if (baseAlive()) updateNoticeDom();
                return;
            }
            if (r && r.ok) {
                safeToast('info', isImport ? 'Undid theme pack import.' : 'Undid card theme copy.', api, { timeOut: 2000 });
                clearDrafts();
                strippedIconWarns.clear();
                st.notice = null;
                notifyChanged();
                finishAndDraw();
            } else {
                const fb = isImport ? 'Could not undo theme pack import.' : 'Could not undo card theme copy.';
                safeToast('warning', (r && r.error) || fb, api, { isError: true });
                updateNoticeDom();
            }
        });
    };

    const revertRadius = t => {
        const upTo = lastModel ? resolveUpToScope(lastModel, st.scope) : null;
        const val = String(upTo ? upTo.theme.radius : DEFAULT_THEME.radius);
        t.value = val;
        const rng = host.querySelector('[data-th-range="radius"]');
        if (rng) rng.value = val;
        clearDirtyForPath('radius');
        refreshPreview();
    };

    const onInput = e => {
        const t = e && e.target;
        if (!t || !t.dataset || !baseAlive()) return;
        if (t.dataset.thAiNote !== undefined) { st.aiNote = String(t.value ?? ''); return; }
        if (t.dataset.thCss !== undefined) {
            const rawCss = String(t.value ?? '');
            const slot = host.querySelector('[data-th-css-status]');
            if (slot) slot.innerHTML = renderCssStatusHtml(rawCss, api, { m: readMem(api), settings: readSettings(api) });
            const savedCss = typeof lastModel?.layers?.[st.scope]?.customCss === 'string' ? lastModel.layers[st.scope].customCss : '';
            const isRedactedUnchanged = t.dataset.thRedacted === '1' && (!rawCss.trim() || rawCss === REDACTED_TEXT);
            if (isRedactedUnchanged || (t.dataset.thRedacted !== '1' && rawCss === savedCss)) {
                clearDirtyForPath('customCss');
            } else {
                dirtyInputs.set('path:customCss', rawCss);
                setDraftField('customCss', rawCss);
                markCssDirty(true);
            }
            schedulePreview();
            return;
        }
        if (t.dataset.thRange === 'radius') {
            const num = host.querySelector('[data-th-path="radius"]');
            if (num) num.value = t.value;
            dirtyInputs.set('path:radius', String(t.value ?? ''));
            setDraftField('radius', Number(t.value));
            schedulePreview();
            return;
        }
        if (t.dataset.thHex) {
            const path = t.dataset.thHex;
            if (!isColorPath(path) || !patchFromPath(path, null)) return;
            const txt = Array.from(host.querySelectorAll('[data-th-path]')).find(n => n.dataset && n.dataset.thPath === path);
            const merged = applyHexWithAlpha(t.value, txt ? txt.value : '');
            if (!merged) return;
            if (txt) txt.value = merged;
            const sw = Array.from(host.querySelectorAll('[data-th-swatch]')).find(n => n.dataset && n.dataset.thSwatch === path);
            if (sw && sw.style) sw.style.background = safeDesignColor(merged, '#64748b');
            dirtyInputs.set(`path:${path}`, merged);
            setDraftField(path, merged);
            schedulePreview();
            return;
        }
        if (t.dataset.thList) {
            const key = t.dataset.thList;
            if (key === 'weekdays' || key === 'months') {
                const idx = Number(t.dataset.thIdx);
                const len = key === 'weekdays' ? 7 : 12;
                if (Number.isInteger(idx) && idx >= 0 && idx < len) {
                    dirtyInputs.set(`list:${key}:${idx}`, String(t.value ?? ''));
                }
                setDraftField(key, readListValues(key, len));
                schedulePreview();
            }
            return;
        }
        if (t.dataset.thPath) {
            const path = t.dataset.thPath;
            const tagName = String(t.tagName || '').toUpperCase();
            if (tagName === 'SELECT' || t.type === 'checkbox') return;
            if (!patchFromPath(path, null)) return;
            const raw = String(t.value ?? '');
            if (t.dataset.thRedacted === '1' && (!raw.trim() || raw === REDACTED_TEXT)) {
                clearDirtyForPath(path);
                schedulePreview();
                return;
            }
            dirtyInputs.set(`path:${path}`, raw);
            const parts = path.split('.');
            if (parts.length === 3 && parts[0] === 'appSkins' && parts[2] === 'label' && APP_ID_RE.test(parts[1])) {
                const aid = parts[1];
                const gc = Array.from(host.querySelectorAll('[data-th-gcount]')).find(n => n.dataset && n.dataset.thGcount === aid);
                if (gc) gc.textContent = `(${countGraphemes(raw)}/${APP_LABEL_MAX})`;
                setDraftField(path, sliceGraphemes(raw.trim(), APP_LABEL_MAX));
            } else if (parts.length === 3 && parts[0] === 'appSkins' && parts[2] === 'icon' && APP_ID_RE.test(parts[1])) {
                setDraftField(path, sliceGraphemes(raw.trim(), 1));
            } else if (parts.length === 3 && parts[0] === 'appSkins' && parts[2] === 'iconImage' && APP_ID_RE.test(parts[1])) {
                updateIconWarnDom(parts[1], raw.trim());
                setDraftField(path, raw.trim());
            } else if (isColorPath(path)) {
                const trimmed = raw.trim();
                if (!trimmed) {
                    setDraftField(path, '');
                } else {
                    const clean = safeDesignColor(trimmed, '');
                    if (clean) {
                        const sw = Array.from(host.querySelectorAll('[data-th-swatch]')).find(n => n.dataset && n.dataset.thSwatch === path);
                        if (sw && sw.style) sw.style.background = clean;
                        const hx = Array.from(host.querySelectorAll('[data-th-hex]')).find(n => n.dataset && n.dataset.thHex === path);
                        if (hx) hx.value = toHex6(clean, '#64748b');
                        setDraftField(path, clean);
                    }
                }
            } else if (path === 'radius') {
                if (badNum(t)) return;
                const clamped = Math.max(0, Math.min(28, Math.round(Number(raw))));
                const rng = host.querySelector('[data-th-range="radius"]');
                if (rng) rng.value = String(clamped);
                setDraftField('radius', clamped);
            } else {
                const maxG = Number(t.dataset.thMaxGraphemes);
                setDraftField(path, Number.isInteger(maxG) && maxG > 0 ? sliceGraphemes(raw, maxG) : raw);
            }
            schedulePreview();
        }
    };

    const onFocusOut = e => {
        const t = e && e.target;
        if (!t || !t.dataset || t.dataset.thPath !== 'radius' || !baseAlive() || !badNum(t)) return;
        revertRadius(t);
    };

    const onChangeInner = async e => {
        const t = e && e.target;
        if (!t || !t.dataset || !baseAlive()) return;
        if (t.dataset.thImport !== undefined) {
            e.stopPropagation?.();
            const file = t.files && t.files[0];
            t.value = '';
            if (file && !busyAction) await handleImport(file);
            return;
        }
        if (t.dataset.thOwner !== undefined) {
            e.stopPropagation?.();
            const id = ownerTokToId.get(String(t.value || ''));
            if (!id || id === st.ownerId) return;
            scopeSeq++;
            st.ownerId = id;
            ui.themeOwner = id;
            clearDrafts();
            clearUndos();
            strippedIconWarns.clear();
            st.notice = null;
            draw();
            return;
        }
        if (t.dataset.thExportMode !== undefined) {
            e.stopPropagation?.();
            st.exportMode = t.value === 'resolved' ? 'resolved' : 'layer';
            ui.themeExportMode = st.exportMode;
            return;
        }
        if (t.dataset.htarget !== undefined) {
            e.stopPropagation?.();
            st.aiTarget = t.value === 'card' ? 'card' : 'chat';
            ui.homeThemeTarget = st.aiTarget;
            return;
        }
        if (t.dataset.thRange === 'radius') {
            e.stopPropagation?.();
            if (badNum(t)) return;
            await commitField('radius', Math.max(0, Math.min(28, Math.round(Number(t.value)))), { label: 'corner radius' });
            return;
        }
        if (t.dataset.thHex) {
            e.stopPropagation?.();
            const path = t.dataset.thHex;
            if (!isColorPath(path) || !patchFromPath(path, null)) return;
            const txt = Array.from(host.querySelectorAll('[data-th-path]')).find(n => n.dataset && n.dataset.thPath === path);
            const col = applyHexWithAlpha(t.value, txt ? txt.value : '');
            if (!col) return;
            await commitField(path, col, { label: path });
            return;
        }
        if (t.dataset.thIconSel !== undefined) {
            e.stopPropagation?.();
            const aid = t.dataset.thIconSel;
            if (!isSafeKey(aid) || !APP_ID_RE.test(aid)) return;
            const tok = String(t.value || '');
            if (!tok) {
                strippedIconWarns.delete(aid);
                await commitField(`appSkins.${aid}.iconImage`, null, { reset: true, label: 'image icon' });
                return;
            }
            const ref = iconTokToRef.get(tok);
            if (!ref) return;
            updateIconWarnDom(aid, ref);
            const isShared = st.scope === 'global' || st.scope === 'card';
            const resolveAssetFn = makeResolveAssetFn(api);
            if (isShared && isChatScopedIconImage(ref, { resolveAsset: resolveAssetFn, origin: currentOrigin() })) {
                strippedIconWarns.add(aid);
            } else {
                strippedIconWarns.delete(aid);
            }
            await commitField(`appSkins.${aid}.iconImage`, ref, { label: 'image icon' });
            return;
        }
        if (t.dataset.thList) {
            e.stopPropagation?.();
            const key = t.dataset.thList;
            if (key !== 'weekdays' && key !== 'months') return;
            const vals = readListValues(key, key === 'weekdays' ? 7 : 12);
            if (!vals.some(Boolean)) await commitField(key, null, { reset: true, label: key });
            else await commitField(key, vals, { label: key });
            return;
        }
        if (t.dataset.thPath) {
            e.stopPropagation?.();
            const path = t.dataset.thPath;
            if (!patchFromPath(path, null)) return;
            if (t.dataset.thRedacted === '1' && (!String(t.value || '').trim() || t.value === REDACTED_TEXT)) return;
            if (t.type === 'checkbox') {
                await commitField(path, !!t.checked, { label: path });
                return;
            }
            if (path === 'radius') {
                if (badNum(t)) { revertRadius(t); return; }
                await commitField('radius', Math.max(0, Math.min(28, Math.round(Number(t.value)))), { label: 'corner radius' });
                return;
            }
            if (path === 'customCss') {
                await commitCss(String(t.value ?? ''));
                return;
            }
            const raw = String(t.value ?? '').trim();
            if (!raw) {
                if (path.startsWith('appSkins.') && path.endsWith('.iconImage')) strippedIconWarns.delete(path.split('.')[1]);
                await commitField(path, null, { reset: true, label: path });
                return;
            }
            if (isColorPath(path)) {
                const clean = safeDesignColor(raw, '');
                if (!clean) {
                    safeToast('warning', 'Enter a valid #hex, rgb(a), or hsl(a) color.', api);
                    clearDirtyForPath(path);
                    requestDraw();
                    return;
                }
                await commitField(path, clean, { label: path });
                return;
            }
            if (path === 'tld') {
                const clean = sanitizeTld(raw);
                if (!clean) {
                    safeToast('warning', 'Enter a valid domain suffix such as .com, .grid, or .spire.', api);
                    clearDirtyForPath(path);
                    requestDraw();
                    return;
                }
                await commitField('tld', clean, { label: 'default TLD' });
                return;
            }
            if (path.startsWith('appSkins.') && path.endsWith('.label')) {
                const capped = sliceGraphemes(raw, APP_LABEL_MAX).trim();
                await commitField(path, capped || null, { reset: !capped, label: 'app name' });
                return;
            }
            if (path.startsWith('appSkins.') && path.endsWith('.icon')) {
                const ic = sliceGraphemes(raw, 1);
                await commitField(path, ic || null, { reset: !ic, label: 'app icon' });
                return;
            }
            if (path.startsWith('appSkins.') && path.endsWith('.iconImage')) {
                const aid = path.split('.')[1];
                const origin = currentOrigin();
                const cleanRef = sanitizeIconImageRef(raw, { origin });
                if (!cleanRef) {
                    safeToast('warning', 'Icon image must be a 4C assetId, local raster image, or raster data URI (no SVG or external URLs).', api);
                    clearDirtyForPath(path);
                    requestDraw();
                    return;
                }
                const isShared = st.scope === 'global' || st.scope === 'card';
                const resolveAssetFn = makeResolveAssetFn(api);
                if (isShared && isChatScopedIconImage(cleanRef, { resolveAsset: resolveAssetFn, origin })) {
                    strippedIconWarns.add(aid);
                } else {
                    strippedIconWarns.delete(aid);
                }
                await commitField(path, cleanRef, { label: 'image icon' });
                return;
            }
            const maxG = Number(t.dataset.thMaxGraphemes);
            const finalVal = (Number.isInteger(maxG) && maxG > 0) ? sliceGraphemes(raw, maxG).trim() : raw;
            await commitField(path, finalVal || null, { reset: !finalVal, label: path });
        }
    };

    const reportHandlerError = err => {
        if (!baseAlive()) return;
        const msg = cleanErr(readMem(api), readSettings(api), (err && err.message) || err || 'Theme Studio action failed.');
        safeToast('error', msg, api);
        st.notice = { level: 'error', text: msg, warnings: [] };
        clearUndos();
        updateNoticeDom();
    };

    const onChange = async e => {
        try { await onChangeInner(e); }
        catch (err) { reportHandlerError(err); }
    };

    const onClickInner = async e => {
        const t = e && e.target;
        if (!t || typeof t.closest !== 'function' || !baseAlive()) return;

        const scBtn = t.closest('[data-th-scope]');
        if (scBtn) {
            e.preventDefault?.(); e.stopPropagation?.();
            if (scBtn.disabled) return;
            const next = scBtn.dataset.thScope;
            if (!THEME_SCOPES.includes(next) || next === st.scope) return;
            scopeSeq++;
            st.scope = next;
            ui.themeScope = next;
            if (next === 'card' || next === 'chat') { st.aiTarget = next; ui.homeThemeTarget = next; }
            clearDrafts();
            clearUndos();
            strippedIconWarns.clear();
            st.notice = null;
            draw();
            return;
        }

        const scrBtn = t.closest('[data-th-screen]');
        if (scrBtn) {
            e.preventDefault?.(); e.stopPropagation?.();
            const next = scrBtn.dataset.thScreen;
            if (!PREVIEW_SCREEN_SET.has(next) || next === st.screen) return;
            st.screen = next;
            ui.themeScreen = next;
            for (const b of host.querySelectorAll('[data-th-screen]')) {
                const on = b.dataset.thScreen === next;
                b.classList?.toggle('is-on', on);
                if (typeof b.setAttribute === 'function') b.setAttribute('aria-pressed', on ? 'true' : 'false');
            }
            refreshPreview();
            return;
        }

        const pkBtn = t.closest('[data-th-pack]');
        if (pkBtn) {
            e.preventDefault?.(); e.stopPropagation?.();
            if (pkBtn.disabled) return;
            const pid = String(pkBtn.dataset.thPack || '').trim();
            if (pid && !hasOwn(THEME_PACKS, pid)) return;
            pkBtn.disabled = true;
            try {
                if (!pid) await commitField('pack', null, { reset: true, label: 'theme pack' });
                else await commitField('pack', pid, { label: 'theme pack' });
            } finally { pkBtn.disabled = false; }
            return;
        }

        const rsBtn = t.closest('[data-th-reset]');
        if (rsBtn) {
            e.preventDefault?.(); e.stopPropagation?.();
            if (rsBtn.disabled) return;
            const path = String(rsBtn.dataset.thReset || '').trim();
            if (!path) return;
            if (path.startsWith('appSkins.') && path.endsWith('.iconImage')) strippedIconWarns.delete(path.split('.')[1]);
            rsBtn.disabled = true;
            try {
                await commitField(path, null, { reset: true, label: path });
            } finally { rsBtn.disabled = false; }
            return;
        }

        const actBtn = t.closest('[data-th-act]');
        if (!actBtn) return;
        e.preventDefault?.(); e.stopPropagation?.();
        if (actBtn.disabled) return;
        const act = actBtn.dataset.thAct;

        if (act === 'dismiss-notice') {
            st.notice = null;
            clearUndos();
            updateNoticeDom();
            return;
        }
        if (act === 'pick-import') {
            if (busyAction) return;
            const fi = host.querySelector('[data-th-import]');
            if (fi && !fi.disabled && typeof fi.click === 'function') fi.click();
            return;
        }
        if (act === 'save-css') {
            const ta = host.querySelector('[data-th-css]');
            if (!ta) return;
            const rawCss = String(ta.value ?? '');
            if (ta.dataset.thRedacted === '1' && (!rawCss.trim() || rawCss === REDACTED_TEXT)) return;
            actBtn.disabled = true;
            try { await commitCss(rawCss, { fromButton: true }); }
            finally { actBtn.disabled = false; }
            return;
        }
        if (act === 'export') {
            handleExport();
            return;
        }
        if (act === 'undo-copy') {
            await runUndoAction('copy', actBtn);
            return;
        }
        if (act === 'undo-import') {
            await runUndoAction('import', actBtn);
            return;
        }

        const cardInfo = lastModel?.cardInfo || { available: false };
        const cardFile = String(cardInfo.file || '');
        const cardWord = cardKindWord(cardInfo);
        const cardLbl = scopeLabelOf('card', cardInfo);

        if (act === 'ai-theme') {
            if (busyAction || !readMem(api)) return;
            const note = String(host.querySelector('[data-hnote]')?.value ?? st.aiNote ?? '');
            const tgtEl = host.querySelector('[data-htarget]');
            const target = (tgtEl && tgtEl.value === 'card' && cardInfo.available) ? 'card' : 'chat';
            st.aiNote = note;
            st.aiTarget = target;
            ui.homeThemeTarget = target;
            const opAlive = makeOpAlive({ checkCard: target === 'card', cardFile: target === 'card' ? cardFile : undefined });
            await runBusyAction(actBtn, async finishAndDraw => {
                let shouldRefresh = false;
                try {
                    if (typeof o.onAiTheme === 'function') {
                        const r = await o.onAiTheme({ note, target, btn: actBtn });
                        shouldRefresh = r === undefined ? true : !!(r && (r.applied || r.undone || r.changed));
                    } else if (hasOverriddenApiMethod(api, 'themeAppsAI') || !(api.propose && typeof api.propose.run === 'function')) {
                        if (typeof api.themeAppsAI !== 'function') {
                            safeToast('error', 'AI Theme is unavailable.', api);
                            return;
                        }
                        const r = await api.themeAppsAI(note, { target });
                        shouldRefresh = !(r && (r.cancelled || r.aborted || r.ok === false));
                    } else {
                        const r = await openAiPropose(api, 'appTheme', {
                            title: '✨ AI Theme',
                            subtitle: 'Propose a Theme Pack, app brand names, icons, colors, and optional Styled/Deep tokens.',
                            direction: note,
                            target,
                        });
                        shouldRefresh = !!(r && (r.applied || r.undone));
                    }
                } catch (err) {
                    if (opAlive()) safeToast('error', (err && err.message) || err, api);
                    return;
                }
                if (!opAlive() || !shouldRefresh) return;
                clearDrafts();
                strippedIconWarns.clear();
                notifyChanged();
                finishAndDraw();
            });
            return;
        }

        if (act === 'reload-card') {
            if (busyAction || typeof api.readActiveCardTheme !== 'function') return;
            const opAlive = makeOpAlive({ checkCard: true, cardFile });
            await runBusyAction(actBtn, async finishAndDraw => {
                const res = await runThemeOp(api, extra => api.readActiveCardTheme({
                    silent: true, refresh: true, force: !!extra.force,
                }), {
                    alive: opAlive, kindLabel: cardWord, isRead: true,
                    fallbackError: `Could not read ${cardWord} theme.`,
                    successMsg: `Reloaded ${cardWord} theme.`,
                    onStatus: ns => { st.notice = ns; clearUndos(); },
                });
                if (!opAlive()) return;
                if (res && res.ok) notifyChanged();
                finishAndDraw();
            });
            return;
        }

        if (act === 'promote') {
            if (busyAction || typeof api.promoteChatThemeToCard !== 'function') return;
            const opAlive = makeOpAlive({ checkCard: true, cardFile });
            await runBusyAction(actBtn, async finishAndDraw => {
                const res = await runThemeOp(api, extra => api.promoteChatThemeToCard(Object.assign(
                    cardFile ? { expectedFile: cardFile } : {},
                    { force: !!extra.force },
                )), {
                    alive: opAlive, kindLabel: cardWord,
                    fallbackError: `Could not promote chat theme to ${cardWord}.`,
                    successMsg: `Promoted chat theme overrides to ${cardLbl}.`,
                    onStatus: ns => { st.notice = ns; clearUndos(); },
                });
                if (!opAlive()) return;
                if (res && res.ok) notifyChanged();
                finishAndDraw();
            });
            return;
        }

        if (act === 'copy-card') {
            if (busyAction || typeof api.copyCardThemeToChat !== 'function') return;
            const opAlive = makeOpAlive({ checkCard: true, cardFile });
            await runBusyAction(actBtn, async finishAndDraw => {
                const res = await runThemeOp(api, extra => api.copyCardThemeToChat(Object.assign(
                    cardFile ? { expectedFile: cardFile } : {},
                    { force: !!extra.force },
                )), {
                    alive: opAlive, kindLabel: cardWord, isRead: true,
                    fallbackError: `Could not copy ${cardWord} theme to chat.`,
                    successMsg: `Copied ${cardLbl} theme overrides into this chat.`,
                    onStatus: ns => { st.notice = ns; clearUndos(); },
                });
                if (!opAlive()) return;
                if (res && res.ok) {
                    st.lastCopyUndo = typeof res.undo === 'function' ? { fn: res.undo, scope: 'chat', cardFile: '' } : null;
                    if (st.notice && st.lastCopyUndo) st.notice.canUndoCopy = true;
                    clearDrafts();
                    strippedIconWarns.clear();
                    notifyChanged();
                } else {
                    clearUndos();
                }
                finishAndDraw();
            });
            return;
        }

        if (act === 'reset-layer') {
            if (busyAction) return;
            const sc = st.scope;
            const oid = sc === 'phone' ? st.ownerId : '';
            if (sc === 'phone' && !isValidPhoneOwner(oid)) {
                safeToast('warning', 'Selected phone owner is no longer available.', api);
                draw();
                return;
            }
            const scLbl = scopeLabelOf(sc, cardInfo);
            const opAlive = makeOpAlive({ checkCard: sc === 'card', cardFile });
            await runBusyAction(actBtn, async finishAndDraw => {
                const extraNote = sc === 'chat' ? ' Custom-app (x-*) skins are kept.'
                    : (sc === 'card' ? ` This removes the shared ${esc(cardWord)} theme file.` : '');
                const ok = await confirmDialog(`Reset all theme overrides on <b>${esc(scLbl)}</b>?${extraNote}`, {
                    okButton: 'Reset layer', cancelButton: 'Cancel', onClosing: () => true,
                });
                if (!ok || !opAlive()) return;
                if (sc === 'phone' && !isValidPhoneOwner(oid)) {
                    safeToast('warning', 'Selected phone owner is no longer available.', api);
                    finishAndDraw();
                    return;
                }
                if (embeddedInApps && sc === 'chat' && isOwnOverride(api, 'resetAppSkins') && !isOwnOverride(api, 'resetThemeLayer')) {
                    try {
                        await api.resetAppSkins();
                    } catch (err) {
                        if (opAlive()) reportHandlerError(err);
                        return;
                    }
                    if (!opAlive()) return;
                    clearDrafts();
                    clearUndos();
                    strippedIconWarns.clear();
                    notifyChanged();
                    finishAndDraw();
                    return;
                }
                if (typeof api.resetThemeLayer !== 'function') return;
                const callBase = {};
                if (oid) callBase.ownerId = oid;
                if (sc === 'card' && cardFile) callBase.expectedFile = cardFile;
                const res = await runThemeOp(api, extra => api.resetThemeLayer(sc, Object.assign({}, callBase, extra.force ? { force: true } : {})), {
                    alive: opAlive, kindLabel: cardWord, isDelete: sc === 'card',
                    fallbackError: `Could not reset ${scLbl} theme.`,
                    successMsg: `Reset ${scLbl} theme overrides.`,
                    onStatus: ns => { st.notice = ns; clearUndos(); },
                });
                if (!opAlive()) return;
                if (res && res.ok) { clearDrafts(); strippedIconWarns.clear(); notifyChanged(); }
                finishAndDraw();
            });
            return;
        }

        if (act === 'delete-card') {
            if (busyAction || typeof api.deleteActiveCardTheme !== 'function') return;
            const opAlive = makeOpAlive({ checkCard: true, cardFile });
            await runBusyAction(actBtn, async finishAndDraw => {
                const ok = await confirmDialog(`Delete the saved <b>${esc(cardWord)}</b> theme file? Your character card PNG is never modified, and other chats using this ${esc(cardWord)} will stop inheriting it.`, {
                    okButton: `Delete ${cardWord} theme`, cancelButton: 'Cancel', onClosing: () => true,
                });
                if (!ok || !opAlive()) return;
                const res = await runThemeOp(api, extra => api.deleteActiveCardTheme(Object.assign(
                    cardFile ? { expectedFile: cardFile } : {},
                    extra.force ? { force: true } : {},
                )), {
                    alive: opAlive, kindLabel: cardWord, isDelete: true,
                    fallbackError: `Could not delete ${cardWord} theme.`,
                    successMsg: `Deleted ${cardWord} theme.`,
                    onStatus: ns => { st.notice = ns; clearUndos(); },
                });
                if (!opAlive()) return;
                if (res && res.ok) { clearDrafts(); strippedIconWarns.clear(); notifyChanged(); }
                finishAndDraw();
            });
        }
    };

    const onClick = async e => {
        try { await onClickInner(e); }
        catch (err) { reportHandlerError(err); }
        finally {
            if (pendingDraw && !pointerDown && baseAlive()) draw();
        }
    };

    const onError = ev => {
        const t = ev && ev.target;
        if (t && t.tagName === 'IMG' && t.dataset && t.dataset.hideErr === 'none') {
            if (t.style) t.style.display = 'none';
            const wrap = t.parentElement || t.parentNode;
            if (wrap) {
                wrap.classList?.remove('has-img');
                const fb = typeof wrap.querySelector === 'function' ? wrap.querySelector('[data-th-ic-fb]') : null;
                if (fb) fb.hidden = false;
            }
        }
    };

    const onPointerDown = ev => {
        if (ev && typeof ev.button === 'number' && ev.button !== 0) return;
        const t = ev && ev.target;
        const tagName = String(t?.tagName || '').toUpperCase();
        if (tagName === 'SELECT' || tagName === 'OPTION') return;
        if (tagName === 'INPUT' && (t.type === 'color' || t.type === 'file')) return;
        pointerDown = true;
    };
    const onPointerUp = () => {
        if (!pointerDown) return;
        pointerDown = false;
        if (!pendingDraw || pointerFlushTimer) return;
        pointerFlushTimer = setTimeout(() => {
            pointerFlushTimer = null;
            if (pendingDraw && !pointerDown && baseAlive()) draw();
        }, 0);
        if (pointerFlushTimer && typeof pointerFlushTimer.unref === 'function') pointerFlushTimer.unref();
    };

    const ownerDoc = host.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const hasDocEvents = !!(ownerDoc && typeof ownerDoc.addEventListener === 'function' && typeof ownerDoc.removeEventListener === 'function');
    const win = typeof window !== 'undefined' ? window : null;
    const hasWinEvents = !!(win && typeof win.addEventListener === 'function' && typeof win.removeEventListener === 'function');

    host.addEventListener('input', onInput);
    host.addEventListener('focusout', onFocusOut);
    host.addEventListener('change', onChange);
    host.addEventListener('click', onClick);
    host.addEventListener('error', onError, true);
    host.addEventListener('pointerdown', onPointerDown);
    host.addEventListener('mousedown', onPointerDown);
    host.addEventListener('pointerup', onPointerUp);
    host.addEventListener('pointercancel', onPointerUp);
    host.addEventListener('mouseup', onPointerUp);
    if (hasDocEvents) {
        ownerDoc.addEventListener('pointerup', onPointerUp);
        ownerDoc.addEventListener('pointercancel', onPointerUp);
        ownerDoc.addEventListener('mouseup', onPointerUp);
        ownerDoc.addEventListener('dragend', onPointerUp);
    }
    if (hasWinEvents) win.addEventListener('blur', onPointerUp);

    const cleanup = () => {
        if (disposed) { cancelPreviewTimer(); cancelPointerFlush(); return; }
        markCssDirty(false);
        disposed = true;
        scopeSeq++;
        pointerDown = false;
        pendingDraw = false;
        cancelPreviewTimer();
        cancelPointerFlush();
        for (const [url, tm] of [...pendingBlobUrls.entries()]) {
            if (tm) clearTimeout(tm);
            pendingBlobUrls.delete(url);
            try { URL.revokeObjectURL(url); } catch (_e) { /* */ }
        }
        const frame = typeof host.querySelector === 'function' ? host.querySelector('[data-th-preview-frame]') : null;
        if (frame) { try { frame.srcdoc = ''; } catch (_e) { /* */ } }
        if (typeof host.removeEventListener === 'function') {
            host.removeEventListener('input', onInput);
            host.removeEventListener('focusout', onFocusOut);
            host.removeEventListener('change', onChange);
            host.removeEventListener('click', onClick);
            host.removeEventListener('error', onError, true);
            host.removeEventListener('pointerdown', onPointerDown);
            host.removeEventListener('mousedown', onPointerDown);
            host.removeEventListener('pointerup', onPointerUp);
            host.removeEventListener('pointercancel', onPointerUp);
            host.removeEventListener('mouseup', onPointerUp);
        }
        if (hasDocEvents) {
            ownerDoc.removeEventListener('pointerup', onPointerUp);
            ownerDoc.removeEventListener('pointercancel', onPointerUp);
            ownerDoc.removeEventListener('mouseup', onPointerUp);
            ownerDoc.removeEventListener('dragend', onPointerUp);
        }
        if (hasWinEvents) win.removeEventListener('blur', onPointerUp);
        destroyInnerCtrls();
        clearDrafts();
        clearUndos();
        strippedIconWarns.clear();
        ownerTokToId.clear();
        ownerIdToTok.clear();
        iconTokToRef.clear();
        iconRefToTok.clear();
        lastModel = null;
        lastApps = [];
        lastOwners = [];
        releaseMountSlot(mountKey, mountSlot, host);
        if (_hostCleanups.get(host) === cleanup) _hostCleanups.delete(host);
    };

    _hostCleanups.set(host, cleanup);
    if (registerCleanup && typeof ui.setCleanup === 'function') ui.setCleanup(cleanup);
    draw();
    return { destroy: cleanup, redraw: draw, refreshPreview, patchLayer, isDirty: () => cssDirty };
}

/* ------------------------------------------------------------------ Compact Character "Phone & Look" Section */

function isOkShellResult(res) {
    return res !== null && res !== false && !(isPlain(res) && res.ok === false);
}

function readSafeDeviceState(api, ownerId) {
    let rawDev = null;
    if (api && typeof api.getDeviceState === 'function') {
        try { rawDev = api.getDeviceState(ownerId); } catch (_e) { rawDev = null; }
    }
    return normalizeDeviceState(rawDev, ownerId);
}

function readEffectiveHomeLayout(api, ownerId) {
    let rawLayout = null;
    if (api && typeof api.getHomeLayout === 'function') {
        try { rawLayout = api.getHomeLayout(ownerId); } catch (_e) { rawLayout = null; }
    }
    const layout = normalizeHomeLayout(rawLayout) || {};
    const m = readMem(api);
    const chatLayout = (m && isPlain(m.homeLayout)) ? (normalizeHomeLayout(m.homeLayout) || {}) : {};
    const launcher = layout.launcher || chatLayout.launcher || DEFAULT_LAUNCHER;
    const widgets = Array.isArray(layout.widgets)
        ? layout.widgets
        : (Array.isArray(chatLayout.widgets) ? chatLayout.widgets : DEFAULT_WIDGETS);
    return { launcher, widgets };
}

function deviceSummaryText(dev) {
    return `${dev.battery}%${dev.charging ? ' ⚡' : ''} · ${dev.airplane ? 'Airplane' : `${dev.signal}/4`}${dev.dnd ? ' · DND' : ''}${dev.locked ? ' · 🔒 Locked' : ''}${dev.damage !== 'none' ? ` · ${dev.damage}` : ''}`;
}

function resolveBlockedCastId(m, tid) {
    const raw = String(tid || '').trim();
    if (!raw || !m || !isPlain(m.cast)) return raw;
    const resolved = resolveCharRef(m, raw);
    if (resolved && isSafeKey(resolved) && hasOwn(m.cast, resolved)) return resolved;
    const targetSlug = slug(resolved || raw) || slug(raw);
    if (targetSlug) {
        for (const [cid, c] of Object.entries(m.cast)) {
            if (!isSafeKey(cid) || !c || typeof c !== 'object') continue;
            if (slug(cid) === targetSlug || (c.id && slug(c.id) === targetSlug)) return cid;
        }
        for (const aliasMap of [m.renamedIds, m.mergedIds]) {
            if (!isPlain(aliasMap)) continue;
            for (const [oldId, newId] of Object.entries(aliasMap)) {
                if (slug(oldId) !== targetSlug) continue;
                const mapped = resolveCharRef(m, String(newId || ''));
                if (mapped && isSafeKey(mapped) && hasOwn(m.cast, mapped)) return mapped;
            }
        }
    }
    return resolved || raw;
}

/**
 * Render the compact 4th-tier `phone` theme overrides, `homeLayout` controls,
 * and `deviceState` quick editor for a character's `Phone & Look` sub-tab.
 */
export function phoneLookSectionHtml(ownerId, api, { idSuffix = '', openMap = null } = {}) {
    const oid = String(ownerId || '').trim();
    if (!isSafeKey(oid)) return '';
    const m = readMem(api);
    const s = readSettings(api) || {};
    const cast = m && isPlain(m.cast) ? m.cast : null;
    const isHiddenOwner = !!(cast && hasOwn(cast, oid) && isHiddenMystery(cast[oid]));
    const ownerAboutIds = isHiddenOwner ? [oid] : null;
    const safeSuffix = safeDomId(idSuffix);
    const safeOid = safeDomId(oid);
    const pfx = `phx-pl-${safeSuffix.length}-${safeSuffix}--${safeOid}`;
    const fid = k => `${pfx}-${k}`;
    const isOpen = (dk, def = false) => {
        if (openMap instanceof Map && openMap.has(dk)) return !!openMap.get(dk);
        if (openMap && typeof openMap === 'object' && hasOwn(openMap, dk)) return !!openMap[dk];
        return def;
    };

    // 1. 4th-tier phone theme overrides
    const model = readThemeModel(api, oid);
    const pLayer = model.layers.phone || {};
    const pPaths = listLayerPaths(pLayer);
    const layerPaths = new Set(pPaths);
    const parentRes = resolveUpToScope(model, 'phone', { includeSelf: false });
    const par = parentRes.theme;
    const eff = model.resolved.theme;
    const fCtx = { scope: 'phone', layerPaths, sources: model.resolved.sources || {}, upToSources: model.resolved.sources || {}, cardInfo: model.cardInfo };
    const plExtras = (path, lbl) => `${dotHtml(path, fCtx)}${fieldResetHtml(path, lbl, fCtx, { attr: 'data-pl-treset' })}`;
    const plSel = (path, label, curLayerVal, inheritLabel, options) => {
        const id = fid(domSlug(path));
        return thFld(id, esc(label), `<select class="text_pole" id="${esc(id)}" data-pl-th="${esc(path)}" data-no-assist="1"><option value="">Inherit (${esc(inheritLabel)})</option>${options.map(([v, l]) => `<option value="${esc(v)}" ${String(curLayerVal || '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`, plExtras(path, label));
    };
    const packList = Array.isArray(model.packs) && model.packs.length ? model.packs : THEME_PACK_LIST;
    const parPackEntry = par.pack ? packList.find(p => p && p.id === par.pack) : null;
    const parPackLbl = parPackEntry?.label || (par.pack && hasOwn(THEME_PACKS, par.pack) ? THEME_PACKS[par.pack].label : 'Classic');
    const accVal = safeDesignColor((isPlain(pLayer.palette) && pLayer.palette.accent) || eff.palette.accent, DEFAULT_THEME.palette.accent);
    const carSafe = safeInputText(m, pLayer.carrier || '', { aboutIds: ownerAboutIds });
    const parCar = cleanProse(m, s, par.carrier || 'Inherited', { aboutIds: ownerAboutIds });
    const accId = fid('accent');
    const carId = fid('carrier');

    // 2. Per-phone homeLayout (falls back to chat-wide m.homeLayout for unset fields)
    const effLayout = readEffectiveHomeLayout(api, oid);
    const launcher = effLayout.launcher;
    const wSet = new Set(effLayout.widgets);
    const widgets = WIDGET_META.filter(w => WIDGET_IDS.includes(w.id));

    // 3. Persistent deviceState (blocked is strictly deviceState.blocked, NEVER m.blocked)
    const dev = readSafeDeviceState(api, oid);
    const rrVal = dev.readReceipts === true ? 'on' : (dev.readReceipts === false ? 'off' : '');
    const globalRr = s.readReceipts !== false ? 'on' : 'off';
    const mapId = `plb${++_plMapSeq}`;
    const bMap = new Map();
    const blockedChips = isHiddenOwner ? '' : dev.blocked.map((tid, i) => {
        const tok = `__plb_${i + 1}`;
        bMap.set(tok, tid);
        const cid = resolveBlockedCastId(m, tid);
        const rawLbl = safeOwnerRef(m, cid) || 'Contact';
        const lbl = (cast && isSafeKey(cid) && hasOwn(cast, cid))
            ? (isHiddenMystery(cast[cid]) ? '[Hidden mystery]' : (cleanProse(m, s, rawLbl) || 'Contact'))
            : (cleanProse(m, s, redactPathForAuthor(m, rawLbl, { includeSecretNames: true })) || 'Contact');
        return `<span class="phx-mchip"><span>${esc(lbl)}</span><button type="button" class="menu_button phx-mini" data-pl-unblock="${esc(tok)}" aria-label="Unblock ${esc(lbl)}">Unblock</button></span>`;
    }).join('');
    putBounded(_plBlockedMaps, mapId, bMap);

    const dkTheme = `char-theme:${safeSuffix}:${safeOid}`;
    const dkHome = `char-home:${safeSuffix}:${safeOid}`;
    const dkDev = `char-device:${safeSuffix}:${safeOid}`;
    const pinSafe = (isHiddenOwner && dev.passcode)
        ? { value: '', redacted: true }
        : safeInputText(m, dev.passcode, { aboutIds: ownerAboutIds });
    const hintSafe = (isHiddenOwner && dev.passcodeHint)
        ? { value: '', redacted: true }
        : safeInputText(m, dev.passcodeHint, { aboutIds: ownerAboutIds });
    const pinClear = pinSafe.redacted
        ? '<button type="button" class="phx-reset phx-pl-clear" data-pl-act="clear-passcode" title="Clear passcode" aria-label="Clear passcode">↺</button>'
        : '';
    const hintClear = hintSafe.redacted
        ? '<button type="button" class="phx-reset phx-pl-clear" data-pl-act="clear-passcode-hint" title="Clear passcode hint" aria-label="Clear passcode hint">↺</button>'
        : '';
    const showLockNote = !!(dev.locked && dev.passcode);

    return `<div class="phx-theme-phonelook" data-phonelook="${esc(oid)}" data-pl-map="${esc(mapId)}"${isHiddenOwner ? ' data-pl-hidden-mystery="1"' : ''}>
      ${isHiddenOwner ? '<div class="phx-note" data-pl-mystery-note><small>🔒 Spoiler-safe mystery: identity-linked text, passcode details, and blocked contacts are hidden while “Hide from me” is on.</small></div>' : ''}
      <details class="phx-sec" data-dkey="${esc(dkTheme)}"${isOpen(dkTheme, true) ? ' open' : ''}>
        <summary><b>🎨 This phone’s theme</b>${pPaths.length ? ` <span class="phx-adv-badge">· ${pPaths.length} override${pPaths.length === 1 ? '' : 's'}</span>` : ' <small class="phx-dim">inherits chat/card/global</small>'}</summary>
        <div class="phx-row" style="margin:4px 0 6px">
          <button type="button" class="menu_button phx-mini" data-pl-act="open-studio"${isHiddenOwner ? ' disabled title="Unavailable while this mystery is hidden from you"' : ''}>🖌 Open full Theme Studio</button>
          <button type="button" class="menu_button phx-mini" data-pl-act="reset-theme" ${pPaths.length ? '' : 'disabled'}>↺ Reset phone theme</button>
        </div>
        <div class="phx-grid2">
          ${plSel('pack', 'Theme pack', pLayer.pack, parPackLbl, packList.filter(p => p && isSafeKey(p.id)).map(p => [p.id, p.label]))}
          ${plSel('surfaceMode', 'Surface mode', pLayer.surfaceMode, pretty(par.surfaceMode), SURFACE_MODES.map(v => [v, pretty(v)]))}
          ${thFld(accId, 'Accent color', `<div class="phx-theme-color"><input type="color" data-pl-th-hex="palette.accent" data-no-assist="1" value="${esc(toHex6(accVal, '#4aa3ff'))}" aria-label="Phone accent picker"><input class="text_pole" type="text" id="${esc(accId)}" data-pl-th="palette.accent" data-no-assist="1" value="${esc(accVal)}" placeholder="#rrggbb or rgba(...)"><span class="phx-theme-swatch" style="background:${esc(safeDesignColor(accVal, '#4aa3ff'))}"></span></div>`, plExtras('palette.accent', 'accent color'))}
          ${plSel('bezel', 'OS bezel', pLayer.bezel, BEZEL_LABELS[par.bezel] || pretty(par.bezel), BEZELS.map(v => [v, BEZEL_LABELS[v] || pretty(v)]))}
          ${plSel('bubbleStyle', 'Bubble style', pLayer.bubbleStyle, pretty(par.bubbleStyle), BUBBLE_STYLES.map(v => [v, pretty(v)]))}
          ${plSel('iconShape', 'Icon shape', pLayer.iconShape, pretty(par.iconShape), ICON_SHAPES.map(v => [v, pretty(v)]))}
          ${plSel('emojiBank', 'Emoji bank', pLayer.emojiBank, (EMOJI_BANKS[par.emojiBank]?.label || pretty(par.emojiBank)), EMOJI_BANK_IDS.map(id => [id, EMOJI_BANKS[id]?.label || pretty(id)]))}
          ${thFld(carId, 'Carrier', `<input class="text_pole" type="text" id="${esc(carId)}" data-pl-th="carrier"${carSafe.redacted ? ' data-th-redacted="1"' : ''} data-no-assist="1" data-th-max-graphemes="24" value="${esc(carSafe.value)}" placeholder="${esc(carSafe.redacted ? REDACTED_TEXT : parCar)}">`, plExtras('carrier', 'carrier'))}
        </div>
      </details>

      <details class="phx-sec" data-dkey="${esc(dkHome)}"${isOpen(dkHome, false) ? ' open' : ''}>
        <summary><b>🏠 Home screen layout</b> <small class="phx-dim">${esc(LAUNCHER_LABELS[launcher] || launcher)} · ${wSet.size} widget${wSet.size === 1 ? '' : 's'}</small></summary>
        <div class="phx-grid2">
          ${thFld(fid('launcher'), 'Launcher mode', `<select class="text_pole" id="${esc(fid('launcher'))}" data-pl-home="launcher" data-no-assist="1">${LAUNCHER_MODES.map(lm => `<option value="${esc(lm)}" ${launcher === lm ? 'selected' : ''}>${esc(LAUNCHER_LABELS[lm] || pretty(lm))}</option>`).join('')}</select>`)}
        </div>
        <div class="phx-fld">
          <div class="phx-fld-head"><span>Live widgets</span> <span class="phx-badge phx-badge-act">0 tokens</span></div>
          <div class="phx-chips">${widgets.map(w => {
              const wid = fid(`w-${w.id}`);
              return `<label class="checkbox_label" for="${esc(wid)}"><input type="checkbox" id="${esc(wid)}" data-pl-widget="${esc(w.id)}" ${wSet.has(w.id) ? 'checked' : ''}> ${esc(w.icon)} ${esc(w.label)}</label>`;
          }).join('')}</div>
        </div>
        <div class="phx-row"><button type="button" class="menu_button phx-mini" data-pl-act="reset-home">↺ Reset home layout</button></div>
      </details>

      <details class="phx-sec" data-dkey="${esc(dkDev)}"${isOpen(dkDev, false) ? ' open' : ''}>
        <summary><b>🔋 Device state</b> <small class="phx-dim" data-pl-dev-summary>${esc(deviceSummaryText(dev))}</small></summary>
        <div class="phx-grid2">
          ${thFld(fid('bat'), 'Battery <small class="phx-dim">(0–100%)</small>', `<input class="text_pole" type="number" id="${esc(fid('bat'))}" min="0" max="100" step="1" data-pl-dev="battery" data-no-assist="1" value="${esc(dev.battery)}">`)}
          ${thFld(fid('sig'), 'Signal bars <small class="phx-dim">(0–4)</small>', `<input class="text_pole" type="number" id="${esc(fid('sig'))}" min="0" max="4" step="1" data-pl-dev="signal" data-no-assist="1" value="${esc(dev.signal)}">`)}
          ${thFld(fid('dmg'), 'Screen condition', `<select class="text_pole" id="${esc(fid('dmg'))}" data-pl-dev="damage" data-no-assist="1">${DEVICE_DAMAGE_STATES.map(d => `<option value="${esc(d)}" ${dev.damage === d ? 'selected' : ''}>${esc(DAMAGE_LABELS[d] || pretty(d))}</option>`).join('')}</select>`)}
          ${thFld(fid('rr'), 'Read receipts', `<select class="text_pole" id="${esc(fid('rr'))}" data-pl-dev="readReceipts" data-no-assist="1"><option value="" ${rrVal === '' ? 'selected' : ''}>Global default (${esc(globalRr)})</option><option value="on" ${rrVal === 'on' ? 'selected' : ''}>On</option><option value="off" ${rrVal === 'off' ? 'selected' : ''}>Off</option></select>`)}
          ${thChk(fid('chg'), `<input type="checkbox" id="${esc(fid('chg'))}" data-pl-dev="charging" ${dev.charging ? 'checked' : ''}>`, 'Charging')}
          ${thChk(fid('dnd'), `<input type="checkbox" id="${esc(fid('dnd'))}" data-pl-dev="dnd" ${dev.dnd ? 'checked' : ''}>`, 'Do Not Disturb')}
          ${thChk(fid('air'), `<input type="checkbox" id="${esc(fid('air'))}" data-pl-dev="airplane" ${dev.airplane ? 'checked' : ''}>`, 'Airplane mode')}
          ${thChk(fid('lck'), `<input type="checkbox" id="${esc(fid('lck'))}" data-pl-dev="locked" ${dev.locked ? 'checked' : ''}>`, 'Locked (lock screen)')}
          ${thFld(fid('pin'), 'Passcode <small class="phx-dim">(story prop)</small>', `<input class="text_pole" type="text" id="${esc(fid('pin'))}" name="passcode" maxlength="12" autocomplete="off" data-pl-dev="passcode"${pinSafe.redacted ? ' data-th-redacted="1"' : ''} data-no-assist="1" value="${esc(pinSafe.value)}" placeholder="${esc(pinSafe.redacted ? REDACTED_TEXT : 'None (tap to unlock)')}">`, `${tip('Diegetic lock-screen prop only — not real security, and never sent to AI prompts.')}${pinClear}`)}
          ${thFld(fid('hint'), 'Passcode hint', `<input class="text_pole" type="text" id="${esc(fid('hint'))}" data-th-max-graphemes="80" autocomplete="off" data-pl-dev="passcodeHint"${hintSafe.redacted ? ' data-th-redacted="1"' : ''} data-no-assist="1" value="${esc(hintSafe.value)}" placeholder="${esc(hintSafe.redacted ? REDACTED_TEXT : 'Optional hint')}">`, hintClear)}
        </div>
        <div class="phx-pl-lock-note" data-pl-lock-note style="margin:2px 0"${showLockNote ? '' : ' hidden'}><small class="phx-dim">🔒 Phone is locked. As author, changing or clearing the passcode updates it directly (clearing switches the lock screen to tap-to-unlock); in-phone edits stay blocked while locked.</small></div>
        <div class="phx-theme-blocked" data-pl-blocked>
          <div class="phx-fld-head"><span>Blocked contacts on this phone${isHiddenOwner ? '' : ` <small class="phx-dim">(${dev.blocked.length})</small>`}</span></div>
          <div class="phx-chips">${isHiddenOwner ? '<small class="phx-dim" data-pl-blocked-hidden="1">Hidden while this mystery is hidden from you.</small>' : (blockedChips || '<small class="phx-dim">No blocked contacts.</small>')}</div>
        </div>
        <div class="phx-row" style="margin-top:6px"><button type="button" class="menu_button phx-mini" data-pl-act="reset-device">↺ Reset device state</button></div>
      </details>
    </div>`;
}

/** Restore blank/invalid numeric `battery` or `signal` fields on `focusout`. */
export function handlePhoneLookFocusOut(target, ownerId, api) {
    if (!target || !target.dataset || !target.dataset.plDev || !isSafeKey(ownerId)) return false;
    const k = target.dataset.plDev;
    if ((k !== 'battery' && k !== 'signal') || !badNum(target)) return false;
    const dev = readSafeDeviceState(api, ownerId);
    target.value = String(dev[k]);
    return true;
}

/**
 * Handle a `change` event inside `[data-phonelook]`.
 * Returns `true` when handled and a redraw is recommended, `{ changed: true, redraw: false }`
 * for plain text/number `data-pl-dev` commits updated in place, or `false` when ignored/failed.
 */
export async function handlePhoneLookChange(target, ownerId, api, { alive = null } = {}) {
    if (!target || !target.dataset || !isSafeKey(ownerId) || !api) return false;
    const isAlive = typeof alive === 'function' ? alive : makeAlive(api);
    if (!isAlive()) return false;
    const ds = target.dataset;

    if (ds.plThHex || ds.plTh) {
        const path = ds.plThHex || ds.plTh;
        if (!patchFromPath(path, null)) return false;
        if (ds.thRedacted === '1' && (!String(target.value || '').trim() || target.value === REDACTED_TEXT)) return false;
        const raw = String(target.value ?? '').trim();
        let value = raw;
        let reset = !raw;
        if (!reset && path === 'palette.accent') {
            if (ds.plThHex) {
                const wrap = typeof target.closest === 'function' ? target.closest('[data-phonelook]') : null;
                const txt = wrap && typeof wrap.querySelector === 'function' ? wrap.querySelector('[data-pl-th="palette.accent"]') : null;
                const merged = applyHexWithAlpha(raw, txt ? txt.value : '');
                if (!merged) return false;
                value = merged;
            } else {
                const clean = safeDesignColor(raw, '');
                if (!clean) { safeToast('warning', 'Enter a valid #hex, rgb(a), or hsl(a) color.', api); return true; }
                value = clean;
            }
        } else if (!reset && path === 'carrier') {
            value = sliceGraphemes(raw, 24).trim();
            reset = !value;
        }
        const res = await runThemeOp(api, extra => {
            const callOpts = extra.force ? { ownerId, force: true } : { ownerId };
            return reset && typeof api.resetThemeField === 'function'
                ? api.resetThemeField('phone', path, callOpts)
                : api.setThemeField('phone', path, reset ? null : value, callOpts);
        }, { alive: isAlive, silentSuccess: true, fallbackError: 'Could not update phone theme.' });
        return !!(isAlive() && res && !res.aborted);
    }

    if (ds.plHome === 'launcher') {
        if (!LAUNCHER_MODES.includes(target.value) || typeof api.setHomeLayout !== 'function') return false;
        const saved = api.setHomeLayout(ownerId, { launcher: target.value }, { refresh: true });
        if (!isOkShellResult(saved)) {
            safeToast('warning', 'Could not update home screen launcher.', api);
            return false;
        }
        return true;
    }

    if (ds.plWidget) {
        const wid = ds.plWidget;
        if (!WIDGET_IDS.includes(wid) || typeof api.setHomeLayout !== 'function') return false;
        const effLayout = readEffectiveHomeLayout(api, ownerId);
        const set = new Set(effLayout.widgets);
        if (target.checked) set.add(wid); else set.delete(wid);
        const saved = api.setHomeLayout(ownerId, { widgets: [...set] }, { refresh: true });
        if (!isOkShellResult(saved)) {
            safeToast('warning', 'Could not update home screen widgets.', api);
            return false;
        }
        return true;
    }

    if (ds.plDev) {
        if (typeof api.setDeviceState !== 'function') return false;
        const k = ds.plDev;
        const cur = readSafeDeviceState(api, ownerId);
        let patch = null;
        const isInPlaceField = k === 'battery' || k === 'signal' || k === 'passcode' || k === 'passcodeHint';
        if (k === 'battery' || k === 'signal') {
            if (badNum(target)) { target.value = String(cur[k]); return false; }
            const max = k === 'battery' ? 100 : 4;
            patch = { [k]: Math.max(0, Math.min(max, Math.round(Number(target.value)))) };
        } else if (k === 'charging' || k === 'dnd' || k === 'airplane' || k === 'locked') {
            patch = { [k]: !!target.checked };
        } else if (k === 'damage') {
            if (!DEVICE_DAMAGE_STATES.includes(target.value)) return false;
            patch = { damage: target.value };
        } else if (k === 'readReceipts') {
            patch = { readReceipts: target.value === 'on' ? true : (target.value === 'off' ? false : null) };
        } else if (k === 'passcode' || k === 'passcodeHint') {
            if (ds.thRedacted === '1' && (!String(target.value || '').trim() || target.value === REDACTED_TEXT)) return false;
            patch = { [k]: sliceGraphemes(String(target.value ?? '').trim(), k === 'passcode' ? 12 : 80) };
        } else {
            return false;
        }
        const saved = api.setDeviceState(ownerId, patch);
        if (!isOkShellResult(saved)) {
            if (k === 'battery' || k === 'signal') target.value = String(cur[k]);
            safeToast('warning', 'Could not update device state.', api);
            return false;
        }
        if (isInPlaceField) {
            const nextDev = isPlain(saved) ? normalizeDeviceState(saved, ownerId) : readSafeDeviceState(api, ownerId);
            if (k === 'passcode' || k === 'passcodeHint') {
                const m = readMem(api);
                const cast = m && isPlain(m.cast) ? m.cast : null;
                const isHiddenOwner = !!(cast && hasOwn(cast, ownerId) && isHiddenMystery(cast[ownerId]));
                const nextRedacted = (isHiddenOwner && !!nextDev[k])
                    || safeInputText(m, nextDev[k], { aboutIds: isHiddenOwner ? [ownerId] : null }).redacted;
                if (nextRedacted || ds.thRedacted === '1') return true;
                target.value = String(nextDev[k] ?? '');
            } else {
                target.value = String(nextDev[k]);
            }
            const wrap = typeof target.closest === 'function' ? target.closest('[data-phonelook]') : null;
            if (wrap && typeof wrap.querySelector === 'function') {
                const sumEl = wrap.querySelector('[data-pl-dev-summary]');
                if (sumEl) sumEl.textContent = deviceSummaryText(nextDev);
                const noteEl = wrap.querySelector('[data-pl-lock-note]');
                if (noteEl) noteEl.hidden = !(nextDev.locked && nextDev.passcode);
            }
            return { changed: true, redraw: false };
        }
        return true;
    }
    return false;
}

/** Handle a `click` event inside `[data-phonelook]`. Returns `true` when handled and a redraw is recommended. */
export async function handlePhoneLookClick(target, ownerId, api, { alive = null, onOpenThemeStudio = null } = {}) {
    if (!target || typeof target.closest !== 'function' || !isSafeKey(ownerId) || !api) return false;
    const isAlive = typeof alive === 'function' ? alive : makeAlive(api);
    if (!isAlive()) return false;

    const tr = target.closest('[data-pl-treset]');
    if (tr) {
        if (tr.disabled || (typeof api.resetThemeField !== 'function' && typeof api.setThemeField !== 'function')) return false;
        const path = String(tr.dataset.plTreset || '').trim();
        if (!path || !patchFromPath(path, null)) return false;
        tr.disabled = true;
        try {
            const res = await runThemeOp(api, extra => {
                const callOpts = extra.force ? { ownerId, force: true } : { ownerId };
                return typeof api.resetThemeField === 'function'
                    ? api.resetThemeField('phone', path, callOpts)
                    : api.setThemeField('phone', path, null, callOpts);
            }, {
                alive: isAlive, silentSuccess: true, fallbackError: 'Could not reset phone theme field.',
            });
            return !!(isAlive() && res && res.ok);
        } finally { tr.disabled = false; }
    }

    const ub = target.closest('[data-pl-unblock]');
    if (ub) {
        if (ub.disabled || typeof api.setContactBlocked !== 'function') return false;
        const wrap = ub.closest('[data-pl-map]');
        if (!wrap || !wrap.dataset || wrap.dataset.phonelook !== ownerId) return false;
        const mapId = wrap.dataset.plMap || '';
        const bMap = mapId ? _plBlockedMaps.get(mapId) : null;
        const tid = bMap ? bMap.get(String(ub.dataset.plUnblock || '')) : '';
        if (!tid || !isSafeKey(tid)) return false;
        const saved = api.setContactBlocked(ownerId, tid, false);
        if (!isOkShellResult(saved)) {
            safeToast('warning', 'Could not unblock contact on this phone.', api);
            return false;
        }
        safeToast('info', 'Contact unblocked on this phone.', api, { timeOut: 2000 });
        return true;
    }

    const btn = target.closest('[data-pl-act]');
    if (!btn || btn.disabled) return false;
    const act = btn.dataset.plAct;
    if (act === 'clear-passcode' || act === 'clear-passcode-hint') {
        if (typeof api.setDeviceState !== 'function') return false;
        const field = act === 'clear-passcode' ? 'passcode' : 'passcodeHint';
        const saved = api.setDeviceState(ownerId, { [field]: '' });
        if (!isOkShellResult(saved)) {
            safeToast('warning', 'Could not clear passcode field.', api);
            return false;
        }
        safeToast('info', act === 'clear-passcode' ? 'Passcode cleared.' : 'Passcode hint cleared.', api, { timeOut: 2000 });
        return true;
    }
    if (act === 'open-studio') {
        const m = readMem(api);
        if (m && isPlain(m.cast) && hasOwn(m.cast, ownerId) && isHiddenMystery(m.cast[ownerId])) {
            safeToast('warning', 'Theme Studio is unavailable while this mystery is hidden from you.', api);
            return false;
        }
        if (typeof onOpenThemeStudio === 'function') await onOpenThemeStudio(ownerId);
        else if (typeof api.openManager === 'function') await api.openManager(ownerId, { hub: 'apps', sub: 'themes', themeScope: 'phone', themeOwner: ownerId });
        return false;
    }
    if (act === 'reset-theme') {
        if (typeof api.resetThemeLayer !== 'function') return false;
        btn.disabled = true;
        try {
            const ok = await confirmDialog('Reset all theme overrides on this character’s phone?', { okButton: 'Reset', cancelButton: 'Cancel', onClosing: () => true });
            if (!ok || !isAlive()) return false;
            const res = await runThemeOp(api, extra => api.resetThemeLayer('phone', extra.force ? { ownerId, force: true } : { ownerId }), {
                alive: isAlive, successMsg: 'Phone theme overrides reset.', fallbackError: 'Could not reset phone theme.',
            });
            return !!(isAlive() && res && res.ok);
        } finally { btn.disabled = false; }
    }
    if (act === 'reset-home') {
        if (typeof api.resetHomeLayout !== 'function') return false;
        btn.disabled = true;
        try {
            const ok = await confirmDialog('Reset this phone’s home screen layout (folders, dock, widgets, and launcher) to defaults?', { okButton: 'Reset layout', cancelButton: 'Cancel', onClosing: () => true });
            if (!ok || !isAlive()) return false;
            const saved = api.resetHomeLayout(ownerId);
            if (!isOkShellResult(saved)) {
                safeToast('warning', 'Could not reset home screen layout.', api);
                return false;
            }
            safeToast('info', 'Home screen layout reset.', api, { timeOut: 2000 });
            return true;
        } finally { btn.disabled = false; }
    }
    if (act === 'reset-device') {
        if (typeof api.resetDeviceState !== 'function') return false;
        btn.disabled = true;
        try {
            const ok = await confirmDialog('Reset this phone’s device state (battery, signal, DND, airplane, lock, passcode, damage, and blocked contacts) to defaults?', { okButton: 'Reset device', cancelButton: 'Cancel', onClosing: () => true });
            if (!ok || !isAlive()) return false;
            const saved = api.resetDeviceState(ownerId);
            if (!isOkShellResult(saved)) {
                safeToast('warning', 'Could not reset device state.', api);
                return false;
            }
            safeToast('info', 'Device state reset.', api, { timeOut: 2000 });
            return true;
        } finally { btn.disabled = false; }
    }
    return false;
}

// Base-app renderers: shared helpers, inline message tokens, Share Sheet,
// Messages, Contacts, Phone (+ call screen), and Mail.
// Zero circular imports: depends only on phone-interactions, phone-theme, world-design, and callback-dsl.

import {
    FEED_PAGE_SIZE, MAX_LIVE_CALL_TURNS,
    hasOwn, isPlain, isBadKey, slugId, hash32,
    stableItemId, scopedKey, storyClockTimestamp, sortFeedChronological, normalizePhoneNumber,
    normalizeVoicemailTranscript, voicemailTombstoneKey,
} from './phone-interactions.js';
import { EMOJI_BANKS, shareSheetTargets } from './phone-theme.js';
import { safeDesignColor } from './world-design.js';
import { parseCallbackToken, findCallbackTokens } from './callback-dsl.js';

export const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const safeJsonAttr = v => esc(JSON.stringify(v == null ? null : v));

export const safeCol = (c, dflt = '#4aa3ff') => safeDesignColor(String(c == null ? '' : c), dflt);

const decodePct = str => {
    let cur = str;
    for (let i = 0; i < 3; i++) {
        const next = cur.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
        if (next === cur) break;
        cur = next;
    }
    return cur;
};

const SVG_EXT_RE = /\.svgz?(?:$|[?#&/;,])/i;
const RASTER_DATA_RE = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[a-z0-9+/=]+$/i;

/** Validate an image URL for `<img src>` or `data-src` (blocks javascript:, file:, vbscript:, SVG, protocol-relative). */
export function safeImgSrc(v, { allowBlob = true } = {}) {
    if (typeof v !== 'string') return '';
    const trimmed = v.trim();
    if (!trimmed || /[\u0000-\u001f\u007f\\]/.test(trimmed) || trimmed.startsWith('//')) return '';
    const compact = trimmed.replace(/\s+/g, '');
    if (!compact || compact.startsWith('//')) return '';
    if (/^data:/i.test(compact)) return RASTER_DATA_RE.test(trimmed) ? trimmed : '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(compact)) {
        if (allowBlob && /^blob:/i.test(trimmed) && !/\s/.test(trimmed)) {
            const decBlob = decodePct(trimmed);
            return (/[\u0000-\u001f\u007f\\]/.test(decBlob) || SVG_EXT_RE.test(decBlob)) ? '' : trimmed;
        }
        if (!/^https?:/i.test(trimmed)) return '';
    }
    const dec = decodePct(trimmed);
    if (/[\u0000-\u001f\u007f\\]/.test(dec)) return '';
    if (SVG_EXT_RE.test(trimmed) || SVG_EXT_RE.test(dec)) return '';
    return trimmed;
}

/** Validate a display URL (allows http(s) and scheme-less relative/host URLs; rejects control chars, `//`, `\`, and other schemes). */
export function safeDisplayUrl(v) {
    if (typeof v !== 'string') return '';
    const s = v.trim();
    if (!s || /[\u0000-\u001f\u007f\\]/.test(s) || s.startsWith('//')) return '';
    const compact = s.replace(/\s+/g, '');
    if (!compact || compact.startsWith('//')) return '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(compact) && !/^https?:/i.test(s)) return '';
    return s;
}

/** Strict finite number coercion (rejects null, empty/whitespace strings, booleans, and objects). */
export function finiteNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string') {
        const s = v.trim();
        if (!s) return null;
        const n = Number(s);
        return Number.isFinite(n) ? n : null;
    }
    return null;
}

const safeShareImg = v => {
    if (typeof v !== 'string') return '';
    const u = safeImgSrc(v, { allowBlob: false });
    if (!u) return '';
    if (/^data:/i.test(u)) return u.length <= 160 ? u : '';
    return u.length <= 160 ? u : safeImgSrc(u.slice(0, 160), { allowBlob: false });
};

/** Safe scalar string coercion that never invokes object/symbol coercion. */
export const scalarStr = (v, max = 0) => {
    const s = typeof v === 'string' ? v : (typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
    return max > 0 && s.length > max ? s.slice(0, max) : s;
};

const GRAPHEME_SEG = (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function')
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

/** Initial-only avatar for anonymous/burner identities (never queries character/ST avatar lookups). */
export function anonAvaHtml(label, cls = 'qt-li-ava') {
    const s = scalarStr(label, 120).trim();
    let first = '?';
    if (s) {
        if (GRAPHEME_SEG) {
            const it = GRAPHEME_SEG.segment(s)[Symbol.iterator]().next();
            if (!it.done && it.value && it.value.segment) first = it.value.segment;
        } else {
            first = [...s][0] || '?';
        }
    }
    return `<div class="${esc(cls)}"><b>${esc(first.toUpperCase())}</b></div>`;
}

const SNOOP_TYPE_ALIASES = Object.freeze({
    chats: ['chats', 'chat'],
    chat: ['chats', 'chat'],
    clues: ['clues', 'phxclues'],
    phxclues: ['clues', 'phxclues'],
});

/** Type-aware snoop-lock check covering aliases, trimmed `stillLockedApps`, and renamed built-in app IDs. */
export function isAppTypeSnoopLocked(type, { ctx = null, snoop = null, isSnoopLocked = null, allApps = null, story = null } = {}) {
    const tp = scalarStr(type, 64).trim().toLowerCase();
    if (!tp) return false;
    const effSnoop = (isPlain(snoop) && snoop.active === true)
        ? snoop
        : ((ctx && isPlain(ctx.snoop) && ctx.snoop.active === true) ? ctx.snoop : null);
    const lockedSet = new Set();
    const rawList = effSnoop && Array.isArray(effSnoop.stillLockedApps)
        ? effSnoop.stillLockedApps
        : ((ctx && ctx.snooping === true && isPlain(ctx.deviceState) && Array.isArray(ctx.deviceState.lockedApps))
            ? ctx.deviceState.lockedApps
            : []);
    for (const x of rawList) {
        if (typeof x !== 'string') continue;
        const t = x.trim();
        if (t) {
            lockedSet.add(t);
            lockedSet.add(t.toLowerCase());
        }
    }
    const hasFn = typeof isSnoopLocked === 'function';
    if (!hasFn && !lockedSet.size) return false;
    const cands = new Set(hasOwn(SNOOP_TYPE_ALIASES, tp) ? SNOOP_TYPE_ALIASES[tp] : [tp]);
    const collectApps = list => {
        if (!Array.isArray(list)) return;
        for (const a of list) {
            if (!isPlain(a) || a.custom === true) continue;
            const at = scalarStr(a.type, 64).trim().toLowerCase();
            const aid = scalarStr(a.id, 64).trim();
            if (aid && (at === tp || cands.has(at))) cands.add(aid);
        }
    };
    collectApps(allApps);
    collectApps(story && story.apps);
    collectApps(ctx && ctx.ownerApps);
    for (const k of cands) {
        if (lockedSet.has(k) || lockedSet.has(k.toLowerCase())) return true;
        if (hasFn && isSnoopLocked(k)) return true;
    }
    return false;
}

/** Filter `shareArcs` to visible, non-spoiler plain entries and track suppressed arc IDs (fail closed). */
export function filterShareArcs(rawArcs, hasSpoiler = null) {
    const hiddenArcIds = new Set();
    const byId = new Map();
    const spoil = typeof hasSpoiler === 'function' ? hasSpoiler : null;
    for (const a of Array.isArray(rawArcs) ? rawArcs : []) {
        if (!isPlain(a)) continue;
        const id = scalarStr(a.id, 96).trim();
        if (!id || isBadKey(id)) continue;
        const rawLabel = scalarStr(a.label).trim();
        const isHidden = !!(a.hideFromMe || a.hidden);
        const isSpoil = !!(spoil && ((rawLabel && spoil(rawLabel)) || spoil(id)));
        if (isHidden || isSpoil) {
            hiddenArcIds.add(id);
            byId.delete(id);
            continue;
        }
        if (hiddenArcIds.has(id) || byId.has(id)) continue;
        byId.set(id, { id, label: rawLabel.slice(0, 90).trim() || 'Plot arc', locked: a.locked === true });
    }
    return { arcs: [...byId.values()], hiddenArcIds };
}

export function hasVisibleShareArcs(ctx, hasSpoiler = null) {
    return filterShareArcs(ctx && ctx.shareArcs, hasSpoiler).arcs.length > 0;
}

/** Return true when a clue row is safe to count and render inside the phone. */
export function isVisibleClue(c, hasSpoiler = null) {
    if (!isPlain(c) || c.hideFromMe === true || c.hidden === true || c.scope === 'author') return false;
    const id = scalarStr(c.id, 64).trim();
    if (!id || isBadKey(id)) return false;
    if (typeof hasSpoiler === 'function') {
        const rawImg = scalarStr(c.img).trim();
        const imgTxt = /^data:/i.test(rawImg) ? '' : rawImg;
        const tagsTxt = Array.isArray(c.tags) ? c.tags.map(t => scalarStr(t)).filter(Boolean).join(' ') : '';
        const combined = [
            scalarStr(c.title), scalarStr(c.snippet), scalarStr(c.note),
            scalarStr(c.source), scalarStr(c.arcLabel), scalarStr(c.arcId),
            scalarStr(c.url), imgTxt, tagsTxt,
        ].filter(Boolean).join(' ');
        if (combined && hasSpoiler(combined)) return false;
    }
    return true;
}

export function countVisibleClues(rawClues, hasSpoiler = null) {
    if (!Array.isArray(rawClues) || !rawClues.length) return 0;
    let n = 0;
    for (const c of rawClues) if (isVisibleClue(c, hasSpoiler)) n++;
    return n;
}

function resolveBurnersFor(ctx, owner, channel) {
    if (!ctx || !ctx.interactive) return { ch: '', list: [], sel: null };
    if (ctx.snooping === true || (isPlain(ctx.snoop) && ctx.snoop.active === true)) return { ch: '', list: [], sel: null };
    const ch = scalarStr(channel, 24).trim().toLowerCase();
    if (!ch) return { ch: '', list: [], sel: null };
    const raw = Array.isArray(ctx.burners) ? ctx.burners : [];
    if (!raw.length) return { ch, list: [], sel: null };
    const ownerId = scalarStr(owner && owner.id, 64).trim();
    const list = [];
    const seen = new Set();
    for (const b of raw) {
        if (!isPlain(b) || b.active === false || b.hideFromMe === true || b.hidden === true) continue;
        if (b.ownerId !== undefined && b.ownerId !== null && b.ownerId !== '') {
            const bOwner = scalarStr(b.ownerId, 64).trim();
            if (!bOwner || !ownerId || bOwner !== ownerId) continue;
        }
        const id = scalarStr(b.id, 64).trim();
        if (!id || isBadKey(id) || seen.has(id)) continue;
        if (Array.isArray(b.channels)) {
            if (!b.channels.some(x => typeof x === 'string' && x.trim().toLowerCase() === ch)) continue;
        } else if (b.channels !== undefined) {
            continue;
        }
        seen.add(id);
        const handle = scalarStr(b.handle, 60).trim();
        const number = scalarStr(b.number, 40).trim();
        const email = scalarStr(b.email, 120).trim();
        const label = scalarStr(b.label, 60).trim() || handle || number || email || id;
        const detail = ch === 'phone' ? number : (ch === 'mail' ? email : (ch === 'chats' ? (handle || number) : handle));
        list.push({ id, label, handle, detail: detail && detail !== label ? detail : '', selected: b.selected === true });
    }
    if (!list.length) return { ch, list, sel: null };
    let sel = null;
    if (hasOwn(ctx, 'activeBurnerId') && typeof ctx.activeBurnerId === 'string') {
        const explicitActive = ctx.activeBurnerId.trim().slice(0, 64);
        sel = explicitActive ? (list.find(b => b.id === explicitActive) || null) : null;
    } else {
        sel = list.find(b => b.selected) || null;
    }
    return { ch, list, sel };
}

/** Return the currently selected burner entry for `channel`, or `null` when primary/unavailable. */
export function activeBurnerFor(ctx, owner, channel) {
    return resolveBurnersFor(ctx, owner, channel).sel;
}

/** Compact Dual-SIM / Burner line switcher for compose surfaces (omitted when snooping or no matching burners). */
export function renderBurnerPicker(ctx, owner, channel) {
    const { ch, list, sel } = resolveBurnersFor(ctx, owner, channel);
    if (!list.length) return '';
    const primary = scalarStr(owner && owner.handle, 48).trim() || scalarStr(owner && owner.name, 48).trim() || 'Primary';
    const opts = [
        `<option value=""${sel ? '' : ' selected'}>Primary · ${esc(primary)}</option>`,
        ...list.map(b => `<option value="${esc(b.id)}" data-label="${esc(b.label)}"${sel && sel.id === b.id ? ' selected' : ''}>${esc(b.label)}${b.detail ? ` (${esc(b.detail)})` : ''}</option>`),
    ].join('');
    return `<div class="qt-burner-bar${sel ? ' is-active' : ''}" data-burner-bar data-channel="${esc(ch)}"><span class="qt-burner-badge${sel ? ' is-on' : ''}" data-burner-badge>${sel ? `🎭 ${esc(sel.label)}` : 'SIM 1'}</span><select class="qx-in qx-in-sm qt-burner-sel" data-burner-select data-channel="${esc(ch)}" data-busy-kind="burner" aria-label="Active line">${opts}</select></div>`;
}

const normGroupKey = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '');

/** Resolve the active theme's emoji bank (falls back to `modern`). */
export function emojiBankFor(theme) {
    const id = theme && typeof theme.emojiBank === 'string' ? theme.emojiBank.trim() : 'modern';
    return hasOwn(EMOJI_BANKS, id) ? EMOJI_BANKS[id] : EMOJI_BANKS.modern;
}

/** Format a payout/price using `theme.currency` when the value has no currency text of its own. */
export function formatCurrency(val, currency = '$') {
    if (val == null || val === '') return '';
    const cur = String(currency || '$').trim() || '$';
    const raw = typeof val === 'number' && Number.isFinite(val) ? val.toLocaleString('en-US') : String(val).trim();
    if (!raw) return '';
    if (/^[0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?$/.test(raw)) {
        const isWord = /^[a-z0-9]/i.test(cur);
        return isWord ? `${raw} ${cur}` : `${cur}${raw}`;
    }
    return raw;
}

export function pageSizeOf(ctx, story) {
    const n = Number((ctx && ctx.feedPageSize) || (story && story.feedPageSize) || FEED_PAGE_SIZE);
    return Number.isFinite(n) && n > 0 ? Math.min(200, Math.max(1, Math.floor(n))) : FEED_PAGE_SIZE;
}

export function pageAttr(idx, pageSize) {
    return idx >= pageSize ? ' data-page-item="1" data-paged="1" hidden' : ' data-page-item="1"';
}

export function renderLoadMore(total, pageSize, scopeKey = '') {
    if (total <= pageSize) return '';
    const rem = total - pageSize;
    return `<div class="qx-more-wrap" data-more-wrap${scopeKey ? `="${esc(scopeKey)}"` : ''}><button type="button" class="qa-btn is-ghost qx-load-more" data-act="load-more" data-page-size="${pageSize}" data-remaining="${rem}">Load more (${rem} more)</button></div>`;
}

export function isScopedOn(map, kind, id) {
    if (!isPlain(map) || !id) return false;
    const sk = scopedKey(kind, id);
    return !!(sk && hasOwn(map, sk) && map[sk]);
}

export function stampOf(item, clock, fallback = '') {
    const fb = scalarStr(fallback);
    if (!item || typeof item !== 'object') return fb;
    const day = finiteNum(item.day);
    const date = scalarStr(item.date, 32);
    const time = scalarStr(item.time, 32);
    if (typeof item.stamp === 'string' && item.stamp.trim() && day == null && !date && !time) {
        return item.stamp.trim();
    }
    const clean = {
        stamp: scalarStr(item.stamp, 64),
        day,
        date,
        time,
        at: finiteNum(item.at),
        storyMin: finiteNum(item.storyMin),
    };
    const ts = storyClockTimestamp(clean, isPlain(clock) ? clock : {});
    return ts.label || fb;
}

export function isHiddenPerson(c) {
    if (!c || typeof c !== 'object') return true;
    if (c.hideFromMe === true) return true;
    if (c.kind === 'mystery' && !(c.mystery && c.mystery.revealed)) return true;
    if (c.mystery && c.mystery.hideFromMe && !c.mystery.revealed) return true;
    return false;
}

export const isSecretNetwork = n => !!(n && typeof n === 'object' && (n.secret || n.vibe === 'secret' || n.hideFromMe || n.hidden));
export const isVisibleNetMembership = v => !!(v && !(typeof v === 'object' && (v.secret || v.hidden || v.hideFromMe)));

export function isValidFeedRaw(raw) {
    if (raw == null) return false;
    if (typeof raw === 'string') return true;
    if (Array.isArray(raw)) return raw.length > 0;
    return isPlain(raw);
}

export function isHiddenItem(it, { checkLocked = false, checkDeleted = true, ownerId = '' } = {}) {
    if (!isPlain(it)) return false;
    if (it.hideFromMe || it.hidden) return true;
    if (checkLocked && it.locked) return true;
    if (checkDeleted && (it.deleted === true || it.deletedAt != null || it.status === 'deleted' || it.purged === true)) return true;
    if (ownerId && it.owner && slugId(it.owner) !== slugId(ownerId)) return true;
    return false;
}

export function photoKeysOf(p) {
    if (!isPlain(p)) return [];
    const out = [];
    for (const v of [p.img, p.id, p.key, p.assetId]) {
        if (typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) {
            const k = String(v).trim().toLowerCase();
            if (k) out.push(k);
        }
    }
    return out;
}

export function photoStateSets(ctx, { includeAlbums = false } = {}) {
    const inter = isPlain(ctx && ctx.interactions) ? ctx.interactions : null;
    const pState = (inter && isPlain(inter.photos)) ? inter.photos : null;
    const fillSet = list => {
        const set = new Set();
        if (!Array.isArray(list)) return set;
        for (const x of list) {
            if (typeof x === 'string' || (typeof x === 'number' && Number.isFinite(x))) {
                const k = String(x).trim().toLowerCase();
                if (k) set.add(k);
            } else if (isPlain(x)) {
                for (const k of photoKeysOf(x)) set.add(k);
            }
        }
        return set;
    };
    const favSet = fillSet(pState && pState.favorites);
    const hidSet = fillSet(pState && pState.hidden);
    const delSet = fillSet(pState && pState.deleted);
    const purgedSet = fillSet(pState && pState.purged);
    if (includeAlbums && isPlain(ctx && ctx.photoAlbums)) {
        const pa = ctx.photoAlbums;
        if (Array.isArray(pa.hidden)) for (const p of pa.hidden) for (const k of photoKeysOf(p)) hidSet.add(k);
        if (Array.isArray(pa.deleted)) for (const p of pa.deleted) for (const k of photoKeysOf(p)) delSet.add(k);
    }
    return { favSet, hidSet, delSet, purgedSet };
}

export function isPhotoNeverFor(p, ownerId, isNeverFor) {
    if (!isPlain(p) || typeof isNeverFor !== 'function') return false;
    for (const v of [p.img, p.id, p.key, p.assetId]) {
        if (typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) {
            const k = String(v).trim();
            if (k && isNeverFor(k, ownerId)) return true;
        }
    }
    return false;
}

export function isPhotoVisible(p, ownerId, isNeverFor, sets = null, { allowHidden = false, allowDeleted = false, publicOnly = false } = {}) {
    if (!isPlain(p)) return false;
    if (p.hideFromMe || p.purged === true) return false;
    const ks = photoKeysOf(p);
    const anyIn = s => !!(s && s.size && ks.some(k => s.has(k)));
    if (anyIn(sets && sets.purgedSet)) return false;
    const isDel = !!(p.deleted === true || p.deletedAt != null || p.status === 'deleted' || p.album === 'deleted' || anyIn(sets && sets.delSet));
    if (isDel && !allowDeleted) return false;
    const isHid = !!(p.hidden || p.userHidden || p.locked || p.album === 'hidden'
        || p.revealState === 'locked' || p.revealState === 'hidden' || p.revealState === 'held'
        || anyIn(sets && sets.hidSet));
    if (isHid && !allowHidden) return false;
    if (isPhotoNeverFor(p, ownerId, isNeverFor)) return false;
    if (publicOnly) {
        const rawShare = (isPlain(p.exif) && typeof p.exif.share === 'string')
            ? p.exif.share
            : (typeof p.share === 'string' ? p.share : '');
        if (rawShare.trim().toLowerCase() !== 'public') return false;
    }
    return true;
}

/** Build `data-act="share"` attributes (preserving `data-share-app`, `data-share-label`, `data-text`). */
export function shareAttrs({ app = '', appLabel = '', kind = 'link', id = '', title = '', body = '', snippet = '', url = '', source = '', img = '', refId = '', target = '' }) {
    const sApp = scalarStr(app, 64);
    const sAppLabel = scalarStr(appLabel, 80);
    const sKind = scalarStr(kind) || sApp || 'link';
    const sId = scalarStr(id);
    const sRef = scalarStr(refId);
    const sBody = scalarStr(body);
    const sSnip = scalarStr(snippet) || sBody;
    const sTarget = scalarStr(target, 32);
    const cleanUrl = safeDisplayUrl(url);
    const cleanImg = safeShareImg(img);
    const payload = {
        kind: sKind.slice(0, 24),
        id: (sId || sRef).slice(0, 120),
        refId: (sRef || sId).slice(0, 120),
        title: scalarStr(title, 140),
        body: sBody.slice(0, 1500),
        snippet: sSnip.replace(/\s+/g, ' ').trim().slice(0, 200),
        url: cleanUrl.slice(0, 240),
        source: (scalarStr(source) || sAppLabel || sKind).slice(0, 60),
        img: cleanImg,
    };
    return `data-act="share" data-share-app="${esc(sApp)}" data-share-label="${esc(sAppLabel)}" data-text="${esc(payload.title || payload.snippet)}" data-share-item="${safeJsonAttr(payload)}"${sTarget ? ` data-share-target="${esc(sTarget)}"` : ''}`;
}

/** Visible photo `<option>` list for 0-token pickers (never includes hidden/deleted/purged/hideFromMe/neverFor). */
export function visiblePhotosFor(ctx, ownerId, isNeverFor, { publicOnly = false } = {}) {
    const roll = Array.isArray(ctx && ctx.photoRoll) ? ctx.photoRoll : [];
    const sets = photoStateSets(ctx, { includeAlbums: true });
    const out = [];
    const seen = new Set();
    for (const p of roll) {
        if (!isPhotoVisible(p, ownerId, isNeverFor, sets, { publicOnly })) continue;
        const id = String(p.id || p.img || '').trim();
        const img = String(p.img || id).trim();
        if (!img || seen.has(img.toLowerCase())) continue;
        seen.add(img.toLowerCase());
        out.push({ id: id || img, img, by: p.by || ownerId, label: String(p.caption || img).slice(0, 48) });
        if (out.length >= 40) break;
    }
    return out;
}

export function photoOptionsHtml(photos, selected = '', emptyLabel = 'No photo attached') {
    const sel = String(selected || '');
    const opts = [`<option value="">${esc(emptyLabel)}</option>`];
    let matched = !sel;
    for (const p of photos) {
        const isSel = sel && (p.img === sel || p.id === sel);
        if (isSel) matched = true;
        opts.push(`<option value="${esc(p.img)}"${isSel ? ' selected' : ''}>${esc(p.label)}</option>`);
    }
    if (!matched && sel) opts.push(`<option value="${esc(sel)}" selected>${esc(sel)}</option>`);
    return opts.join('');
}

/* ------------------------------------------------------------------ Inline Message Tokens */

const SHARE_RE = /^\[SHARE:([^\]]*)\]$/i;
const QUOTE_RE = /^\[QUOTE:([^|\]]*)\|([^\]]*)\]\s*([\s\S]*)$/i;
const VOICE_RE = /^\[VOICE:(\d{1,4})s?\s*\|([\s\S]*)\]$/i;
const LOC_RE = /^\[LOC:([\s\S]*)\]$/i;
const SOCIAL_RE = /^\[SOCIAL[:\-]\s*([^\]]+)\]$/i;
const UNSENT_RE = /^\[UNSENT(?::([\s\S]*))?\]$/i;

const stripOuterQuotes = s => String(s || '').trim().replace(/^["“”']+|["“”']+$/g, '');

const SHARE_ICONS = Object.freeze({
    news: '📰', social: '📸', forum: '💬', mail: '✉️', browser: '🌐', web: '🌐',
    notes: '📝', note: '📝', photo: '🖼️', gallery: '🖼️', jobs: '💼', job: '💼',
    contact: '👤', message: '↪️', link: '🔗', work: '🏢', voice: '🎙️',
});

/** Parse a message text string for inline `[QUOTE:]`, `[SHARE:]`, `[VOICE:]`, `[LOC:]`, `[SOCIAL:]`, `[UNSENT]` tokens. */
export function parseInlineMessage(raw) {
    let text = String(raw == null ? '' : raw).trim();
    let quote = null;
    const qm = QUOTE_RE.exec(text);
    if (qm) {
        quote = { who: qm[1].trim(), text: qm[2].trim() };
        text = qm[3].trim();
    }
    const sm = SHARE_RE.exec(text);
    if (sm) {
        const parts = sm[1].split('|').map(x => x.trim());
        return {
            quote, kind: 'share',
            share: {
                kind: parts[0] || 'link',
                title: parts[1] || 'Shared item',
                snippet: parts[2] || '',
                url: safeDisplayUrl(parts[3] || ''),
                img: parts[4] || '',
                source: parts[5] || '',
            },
        };
    }
    const vm = VOICE_RE.exec(text);
    if (vm) {
        const dur = Math.max(1, Math.min(600, parseInt(vm[1], 10) || 1));
        return { quote, kind: 'voice', voice: { durationSec: dur, transcript: stripOuterQuotes(vm[2]) } };
    }
    const lm = LOC_RE.exec(text);
    if (lm) return { quote, kind: 'loc', place: stripOuterQuotes(lm[1]) || 'Shared location' };
    const pm = SOCIAL_RE.exec(text);
    if (pm && pm[1].trim()) return { quote, kind: 'social', trigger: pm[1].trim().replace(/\s+/g, '-') };
    const cb = parseCallbackToken(text, { allowQuotePrefix: false });
    if (cb) return { quote, kind: 'callback', callback: cb };
    const um = UNSENT_RE.exec(text);
    if (um) return { quote, kind: 'unsent', ghost: stripOuterQuotes(um[1] || '') };
    return { quote, kind: 'text', text };
}

const isBlockedForAudience = (img, opts = {}) => {
    const h = isPlain(opts) ? opts : {};
    const isNeverFor = h.isNeverFor;
    if (!img || typeof isNeverFor !== 'function') return false;
    const viewer = scalarStr(h.viewer, 64);
    if (isNeverFor(img, viewer)) return true;
    for (const list of [h.members, h.audience]) {
        if (!Array.isArray(list)) continue;
        for (const m of list) {
            const mid = scalarStr(m, 64);
            if (mid && isNeverFor(img, mid)) return true;
        }
    }
    return false;
};

const isCallbackTokenBlocked = (tok, h, depth = 0) => {
    if (!tok || typeof tok !== 'object' || tok.blocked) return true;
    const id = (scalarStr(tok.id) || scalarStr(tok.ref)).trim();
    if (!tok.bare && (!id || id.length > 120 || isBadKey(id))) return true;
    if (id && isBlockedForAudience(id, h)) return true;
    const hasSpoiler = typeof h.hasSpoiler === 'function' ? h.hasSpoiler : null;
    const stamp = scalarStr(tok.stamp);
    const top = scalarStr(tok.top);
    const bottom = scalarStr(tok.bottom);
    const caption = scalarStr(tok.caption);
    if (hasSpoiler) {
        const idWords = id ? id.replace(/[-_]+/g, ' ') : '';
        const combined = [id, idWords, stamp, top, bottom, caption].filter(Boolean).join(' ');
        if (combined && hasSpoiler(combined)) return true;
    }
    if (depth < 2) {
        for (const field of [caption, top, bottom]) {
            if (!field || !field.includes('[')) continue;
            for (const inner of findCallbackTokens(field)) {
                if (isCallbackTokenBlocked(inner, h, depth + 1)) return true;
            }
        }
    }
    return false;
};

const scrubInlineCallbacks = (text, opts = {}, replacement = '↩ Throwback unavailable') => {
    if (typeof text !== 'string' || !text.includes('[')) return typeof text === 'string' ? text : '';
    const h = isPlain(opts) ? opts : {};
    const toks = findCallbackTokens(text);
    if (!toks.length) return text;
    let out = '';
    let pos = 0;
    let changed = false;
    for (const tok of toks) {
        if (!isCallbackTokenBlocked(tok, h)) continue;
        out += text.slice(pos, tok.start) + replacement;
        pos = tok.end;
        changed = true;
    }
    if (!changed) return text;
    return out + text.slice(pos);
};

/** Compact one-line preview for chat lists and summaries. */
export function renderMessagePreview(raw, opts = {}) {
    const h = isPlain(opts) ? opts : {};
    const rawStr = scalarStr(raw);
    let p = parseInlineMessage(rawStr);
    let effRaw = rawStr;
    if (p.kind !== 'callback' && rawStr.includes('[')) {
        const scrubbed = scrubInlineCallbacks(rawStr, h);
        if (scrubbed !== rawStr) {
            effRaw = scrubbed;
            p = parseInlineMessage(scrubbed);
        }
    }
    if (p.kind === 'share') return `🔗 ${p.share.title || 'Shared item'}`;
    if (p.kind === 'voice') return `🎤 Voice memo (${p.voice.durationSec}s)`;
    if (p.kind === 'loc') return `📍 ${p.place}`;
    if (p.kind === 'social') return '📷 Photo';
    if (p.kind === 'callback') {
        const cb = p.callback || {};
        if (isCallbackTokenBlocked(cb, h)) return '↩ Throwback unavailable';
        const cap = cb.mode === 'meme'
            ? [scalarStr(cb.top, 160), scalarStr(cb.bottom, 160)].filter(Boolean).join(' / ')
            : (cb.mode === 'caption' ? scalarStr(cb.caption, 200) : '');
        return cap ? `↩ Throwback: ${cap}` : '↩ Throwback photo';
    }
    if (p.kind === 'unsent') return '(unsent a message)';
    return p.quote ? `↩ ${p.text}` : effRaw;
}

/** Render a rich cross-app `[SHARE:...]` preview card. */
export function renderShareCard(share, { photoUrl = null, isNeverFor = null, viewer = '', members = null, ownerId = '', interactive = false } = {}) {
    if (!share || typeof share !== 'object') return '';
    const kind = String(share.kind || 'link').toLowerCase();
    const ic = hasOwn(SHARE_ICONS, kind) ? SHARE_ICONS[kind] : '🔗';
    const rawImg = String(share.img || '').trim();
    const blockedImg = !rawImg || isBlockedForAudience(rawImg, { isNeverFor, viewer, members });
    const imgSrc = (!blockedImg && typeof photoUrl === 'function') ? safeImgSrc(photoUrl(rawImg, ownerId, viewer)) : '';
    const url = safeDisplayUrl(share.url || '');
    const title = String(share.title || 'Shared item');
    const snippet = String(share.snippet || '');
    const source = String(share.source || kind);
    const openAttr = (interactive && url)
        ? ` data-act="br-open" data-url="${esc(url)}" data-title="${esc(title)}" data-snippet="${esc(snippet)}" data-kind="${esc(kind)}"`
        : (imgSrc ? ` data-act="view" data-src="${esc(imgSrc)}" data-photo-id="${esc(rawImg)}" data-cap="${esc(title)}"` : '');
    return `<div class="qt-share-card" data-share-kind="${esc(kind)}"${openAttr}>${imgSrc ? `<img class="qt-share-card-img" src="${esc(imgSrc)}" alt="${esc(title)}" data-fallback-hide="1">` : ''}<div class="qt-share-card-body"><small class="qt-share-card-src">${esc(ic)} ${esc(source)}</small><b class="qt-share-card-title">${esc(title)}</b>${snippet ? `<span class="qt-share-card-snip">${esc(snippet)}</span>` : ''}${url ? `<span class="qt-share-card-url">${esc(url)}</span>` : ''}</div></div>`;
}

const fmtDur = sec => {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Render a zero-audio timed-transcript voice bubble with deterministic CSS waveform bars. */
export function renderVoiceBubble({ durationSec = 5, transcript = '', id = '' } = {}) {
    const dur = Math.max(1, Math.min(600, Math.round(Number(durationSec) || 5)));
    const seed = hash32(`${id}|${dur}|${transcript}`);
    const bars = [];
    for (let i = 0; i < 16; i++) {
        const nib = parseInt(seed[i % seed.length], 16) || 4;
        const h = 24 + ((nib * 5 + i * 7) % 72);
        bars.push(`<i style="height:${h}%"></i>`);
    }
    const cleanTx = String(transcript || '');
    return `<div class="qt-voice" data-voice data-dur="${dur}" data-transcript="${esc(cleanTx)}"><div class="qt-voice-row"><button type="button" class="qt-voice-btn" data-act="voice-play" aria-label="Play voice memo">▶</button><div class="qt-voice-wave" aria-hidden="true">${bars.join('')}<span class="qt-voice-prog" data-voice-prog></span></div><span class="qt-voice-time" data-voice-time>${esc(fmtDur(dur))}</span></div>${cleanTx ? `<div class="qt-voice-tx" data-voice-tx>${esc(cleanTx)}</div>` : ''}</div>`;
}

/** Render a `[CALLBACK:...]` throwback photo card (never emits an image-generation trigger). */
export function renderCallbackCard(cb, helpers = {}) {
    const h = isPlain(helpers) ? helpers : {};
    if (!cb || typeof cb !== 'object' || cb.blocked) return '<div class="qt-text qt-cb-missing">📷 (photo moment)</div>';
    const id = scalarStr(cb.id).trim();
    if (cb.bare || !id || id.length > 120 || isBadKey(id)) return '<div class="qt-text qt-cb-missing">↩ Throwback unavailable</div>';
    if (isBlockedForAudience(id, h)) return '<div class="qt-text qt-cb-missing">📷 (photo moment)</div>';
    const hasSpoiler = typeof h.hasSpoiler === 'function' ? h.hasSpoiler : null;
    const idLabel = id.replace(/[-_]+/g, ' ');
    if (hasSpoiler && (hasSpoiler(id) || (idLabel !== id && hasSpoiler(idLabel)))) {
        return '<div class="qt-text qt-cb-missing">↩ Throwback unavailable</div>';
    }
    const ownerId = scalarStr(h.ownerId, 64);
    const viewer = scalarStr(h.viewer, 64);
    const rawUrls = typeof h.callbackUrls === 'function'
        ? h.callbackUrls(id, ownerId, viewer)
        : (typeof h.photoUrls === 'function'
            ? h.photoUrls(id, ownerId, viewer)
            : (typeof h.photoUrl === 'function' ? [h.photoUrl(id, ownerId, viewer)] : []));
    const urls = (Array.isArray(rawUrls) ? rawUrls : []).map(u => safeImgSrc(u)).filter(Boolean);
    if (!urls.length) return '<div class="qt-text qt-cb-missing">↩ Throwback unavailable</div>';
    const rawStamp = scalarStr(cb.stamp).trim();
    const stamp = (rawStamp && !(hasSpoiler && hasSpoiler(rawStamp))) ? rawStamp.slice(0, 48).trim() : '';
    const rawTop = scrubInlineCallbacks(scalarStr(cb.top), h);
    const rawBot = scrubInlineCallbacks(scalarStr(cb.bottom), h);
    const memeSpoil = !!(hasSpoiler && (rawTop || rawBot) && (
        (rawTop && hasSpoiler(rawTop)) || (rawBot && hasSpoiler(rawBot)) || hasSpoiler(`${rawTop} ${rawBot}`)
    ));
    const top0 = memeSpoil ? '' : rawTop.slice(0, 160);
    const bot0 = memeSpoil ? '' : rawBot.slice(0, 160);
    const isMeme = cb.mode === 'meme' && !!(top0 || bot0);
    const rawCaption = (!isMeme && cb.mode === 'caption') ? scrubInlineCallbacks(scalarStr(cb.caption), h) : '';
    const caption = (rawCaption && !(hasSpoiler && hasSpoiler(rawCaption))) ? rawCaption.slice(0, 200) : '';
    const labelCap = isMeme ? [top0, bot0].filter(Boolean).join(' / ') : caption;
    const rawCap = labelCap || idLabel;
    const showBadge = h.callbackBadge !== false;
    const cap = showBadge ? [labelCap || 'Throwback', stamp].filter(Boolean).join(' · ') : (labelCap || rawCap);
    const chipHtml = showBadge ? `<span class="qt-cb-chip">↩ Throwback${stamp ? ` · ${esc(stamp)}` : ''}</span>` : '';
    const memeHtml = isMeme
        ? `${top0 ? `<div class="qt-meme-caption-top">${esc(top0)}</div>` : ''}${bot0 ? `<div class="qt-meme-caption-bottom">${esc(bot0)}</div>` : ''}`
        : '';
    const shareApp = scalarStr(h.app, 40).trim() || 'chats';
    const shareAppLabel = scalarStr(h.appLabel, 60).trim() || 'Messages';
    const sAttr = shareAttrs({
        app: shareApp, appLabel: shareAppLabel, kind: 'photo', id,
        title: labelCap || (showBadge ? 'Throwback photo' : rawCap),
        snippet: showBadge ? (stamp ? `Throwback · ${stamp}` : 'Throwback photo') : (labelCap || 'Photo'),
        source: showBadge ? 'Throwback' : shareAppLabel, img: id,
    });
    const shareLbl = showBadge ? 'Share throwback' : 'Share photo';
    const shareBtn = h.interactive ? `<button type="button" class="qt-cb-share" ${sAttr} title="${shareLbl}" aria-label="${shareLbl}">↗</button>` : '';
    return `<div class="qt-cb-wrap" data-callback-wrap="1"><figure class="qt-social-card qt-cb-card${isMeme ? ' qt-meme-card is-meme' : ''}${chipHtml ? ' has-cb-badge' : ''}" data-act="view" data-callback="1" data-src="${esc(urls[0])}" data-fb="${esc(urls[1] || '')}" data-photo-id="${esc(id)}" data-photo-img="${esc(id)}" data-cap="${esc(cap)}" data-raw-cap="${esc(rawCap)}"><img class="qt-social-img" src="${esc(urls[0])}" data-social-img="1" data-fb="${esc(urls[1] || '')}" alt="${esc(rawCap)}">${chipHtml}${memeHtml}<figcaption>${showBadge ? '↩ ' : ''}${esc(rawCap)}</figcaption></figure>${shareBtn}${caption ? `<div class="qt-cb-cap">${esc(caption)}</div>` : ''}</div>`;
}

/** Render the inner HTML and bubble class modifier for a message text containing optional inline tokens. */
export function renderInlineMessageBody(raw, helpers = {}) {
    const h = isPlain(helpers) ? helpers : {};
    const rawStr = scalarStr(raw);
    let parsed = parseInlineMessage(rawStr);
    if (parsed.kind !== 'callback' && rawStr.includes('[')) {
        const scrubbed = scrubInlineCallbacks(rawStr, h);
        if (scrubbed !== rawStr) parsed = parseInlineMessage(scrubbed);
    }
    const quoteHtml = parsed.quote
        ? `<div class="qt-quote">${parsed.quote.who ? `<b>${esc(scrubInlineCallbacks(parsed.quote.who, h))}</b>` : ''}<span>${esc(scrubInlineCallbacks(parsed.quote.text, h))}</span></div>`
        : '';
    if (parsed.kind === 'share') {
        return { html: quoteHtml + renderShareCard(parsed.share, h), cls: 'qt-bubble--share', kind: 'share' };
    }
    if (parsed.kind === 'voice') {
        return { html: quoteHtml + renderVoiceBubble(parsed.voice), cls: 'qt-bubble--voice', kind: 'voice' };
    }
    if (parsed.kind === 'loc') {
        const locHtml = typeof h.innerLoc === 'function' ? h.innerLoc(parsed.place) : `<div class="qt-text">📍 ${esc(parsed.place)}</div>`;
        return { html: quoteHtml + locHtml, cls: 'qt-bubble--loc', kind: 'loc' };
    }
    if (parsed.kind === 'social') {
        if (isBlockedForAudience(parsed.trigger, h)) {
            return { html: quoteHtml + '<div class="qt-text">📷 (photo moment)</div>', cls: '', kind: 'text' };
        }
        const socHtml = typeof h.innerSocial === 'function' ? h.innerSocial(parsed.trigger, h.ownerId) : '<div class="qt-text">📷 Photo</div>';
        return { html: quoteHtml + socHtml, cls: 'qt-bubble--social', kind: 'social' };
    }
    if (parsed.kind === 'callback') {
        const cb = parsed.callback;
        if (!cb || cb.blocked || (cb.id && isBlockedForAudience(cb.id, h))) {
            return { html: quoteHtml + '<div class="qt-text">📷 (photo moment)</div>', cls: '', kind: 'text' };
        }
        return { html: quoteHtml + renderCallbackCard(cb, h), cls: 'qt-bubble--social qt-bubble--callback', kind: 'callback' };
    }
    if (parsed.kind === 'unsent') {
        return { html: `<span class="qt-unsent" data-ghost="${esc(parsed.ghost || '')}">(unsent a message)</span>`, cls: 'qt-bubble--unsent', kind: 'unsent' };
    }
    return { html: quoteHtml + `<div class="qt-text">${esc(parsed.text)}</div>`, cls: parsed.quote ? 'qt-bubble--quote' : '', kind: 'text' };
}

/* ------------------------------------------------------------------ Unified Share Sheet */

/** Render the in-phone Unified Cross-App Share Sheet (caller omits completely when passcode-locked). */
export function renderShareSheet({ ctx, owner, theme, allApps, contacts, groups, blockedSet, hasSpoiler = null, isSnoopLocked = null, story = null } = {}) {
    if (!ctx || !ctx.interactive) return '';
    const { arcs } = filterShareArcs(ctx.shareArcs, hasSpoiler);
    const safeApps = (Array.isArray(allApps) ? allApps : []).filter(a => isPlain(a) && a.id);
    const snoop = (isPlain(ctx.snoop) && ctx.snoop.active === true) ? ctx.snoop : null;
    const snooping = ctx.snooping === true || !!snoop;
    const cluesLocked = isAppTypeSnoopLocked('clues', { ctx, snoop, isSnoopLocked, allApps: safeApps, story });
    const canPinClue = !cluesLocked && (!snooping || !!snoop);
    const rawTargets = Array.isArray(ctx.shareTargets)
        ? ctx.shareTargets
        : [
            ...shareSheetTargets(theme, safeApps),
            ...(canPinClue ? [{ id: 'clue', label: 'Pin as Clue', icon: '📌' }] : []),
            { id: 'queue', label: 'Story Queue', icon: '🎭' },
            { id: 'copy', label: 'Copy', icon: '📋' },
        ];
    const typeById = new Map(safeApps.map(a => [a.id, a.type || a.id]));
    const canonOf = id => {
        if (['dm', 'group', 'social', 'mail', 'notes', 'clue', 'queue', 'copy'].includes(id)) return id;
        const tp = typeById.get(id) || id;
        if (tp === 'chats' || id === 'chats') return 'chats';
        if (['social', 'mail', 'notes'].includes(tp)) return tp;
        return '';
    };
    const subOf = canon => (canon === 'chats' || canon === 'dm' || canon === 'group') ? 'chats' : ((canon === 'mail' || canon === 'clue') ? canon : '');
    const targets = [];
    const seen = new Set();
    for (const t of rawTargets) {
        if (!isPlain(t)) continue;
        const tid = scalarStr(t.id, 64).trim();
        if (!tid) continue;
        const canon = canonOf(tid);
        if (!canon || seen.has(canon)) continue;
        if (canon === 'clue' && !canPinClue) continue;
        if (snoop && canon !== 'clue' && canon !== 'copy') continue;
        seen.add(canon);
        targets.push({ canon, sub: subOf(canon), id: tid, label: scalarStr(t.label, 60) || canon, icon: scalarStr(t.icon, 16) || '↗' });
    }
    if (!seen.has('copy')) targets.push({ canon: 'copy', sub: '', id: 'copy', label: 'Copy', icon: '📋' });

    const showDm = seen.has('chats') || seen.has('dm');
    const showGroup = seen.has('chats') || seen.has('group');
    const dmRecips = showDm ? (Array.isArray(contacts) ? contacts : [])
        .filter(x => isPlain(x) && isPlain(x.c) && !x.custom && !x.c.pending && !isHiddenPerson(x.c) && x.c.id !== owner.id && !(blockedSet && blockedSet.has(x.c.id))) : [];
    const myGroups = showGroup ? (Array.isArray(groups) ? groups : [])
        .filter(g => isPlain(g) && g.name && !g.hideFromMe && !g.hidden && g.set && typeof g.set.has === 'function' && g.set.has(owner.id)) : [];
    const hasChats = showDm || showGroup;
    const hasMail = seen.has('mail');
    const hasClue = seen.has('clue') && canPinClue;
    const clueCount = countVisibleClues(ctx.clues, hasSpoiler);
    const caseBtn = cluesLocked ? '' : `<button type="button" class="qx-mini-btn" data-act="clues-open">📁 Case folder${clueCount ? ` · ${clueCount}` : ''}</button>`;

    return `<div class="qt-share-sheet" data-share-sheet hidden role="dialog" aria-label="Share">
  <div class="qt-share-backdrop" data-act="share-close"></div>
  <div class="qt-share-panel">
    <div class="qt-share-head"><b>Share</b><div class="qx-hero-acts">${caseBtn}<button type="button" class="qx-icbtn" data-act="share-close" aria-label="Close">✕</button></div></div>
    <div class="qt-share-prev" data-share-prev><small data-share-psrc></small><b data-share-ptitle></b><span data-share-psnip></span></div>
    <input class="qx-in qt-share-note" type="text" maxlength="400" data-share-note placeholder="Add an optional note…">
    <div class="qt-share-targets">${targets.map(t => `<button type="button" class="qt-share-tbtn" data-act="share-pick" data-target="${esc(t.canon)}" data-share-target="${esc(t.canon)}"${t.sub ? ` data-share-sub-target="${esc(t.sub)}"` : ''}><span>${esc(t.icon)}</span><small>${esc(t.label)}</small></button>`).join('')}</div>
    ${hasChats ? `<div class="qt-share-sub" data-share-sub="chats" hidden>
      <div class="qx-sublbl">Send to DM or Group</div>
      <select class="qx-in" data-share-recip>
        <option value="">Choose a recipient…</option>
        ${dmRecips.map(x => `<option value="dm:${esc(x.c.id)}" data-share-kind="dm">💬 ${esc(x.name)}</option>`).join('')}
        ${myGroups.map(g => `<option value="group:${esc(g.name)}" data-share-kind="group">👥 ${esc(g.name)}</option>`).join('')}
      </select>
      <button type="button" class="qa-btn" data-act="share-send-chat">Send</button>
    </div>` : ''}
    ${hasMail ? `<div class="qt-share-sub" data-share-sub="mail" hidden>
      <div class="qx-sublbl">Share via Mail</div>
      <input class="qx-in" type="text" maxlength="120" data-share-mail-to placeholder="To (name, handle, or email; optional for draft)">
      <div class="qx-btnrow"><button type="button" class="qa-btn is-ghost" data-act="share-send-mail" data-send="0">Save draft</button><button type="button" class="qa-btn" data-act="share-send-mail" data-send="1">Send</button></div>
    </div>` : ''}
    ${hasClue ? `<div class="qt-share-sub" data-share-sub="clue" hidden>
      <div class="qx-sublbl">${arcs.length ? 'Pin as Clue to Plot Arc' : 'Pin as Clue'}</div>
      <select class="qx-in" data-share-arc>${arcs.map(a => `<option value="${esc(a.id)}">${a.locked ? '🔒 ' : ''}${esc(a.label)}</option>`).join('')}<option value="">Case folder (no arc)</option></select>
      ${snoop ? '<label class="qcl-confirm"><input type="checkbox" data-share-clue-confirm> Confirm: save to your own case folder</label>' : ''}
      <button type="button" class="qa-btn" data-act="share-send-clue">📌 Pin clue</button>
    </div>` : ''}
    <div class="qt-share-status" data-share-status></div>
  </div>
</div>`;
}

/* ------------------------------------------------------------------ Messages */

export function renderChatScreen({
    th, ctx, owner, chat, isLocked, chatsAccent, leftAva, hSub, strip,
    timestampText, threadHtml, loc, contacts, blockedSet, theme,
    ava, avatarUrl, isNeverFor, appTermFn,
}) {
    const inter = isPlain(ctx.interactions) ? ctx.interactions : null;
    const chatMeta = (inter && isPlain(inter.chats) && hasOwn(inter.chats, th.ckey) && isPlain(inter.chats[th.ckey]))
        ? inter.chats[th.ckey] : null;
    const savedDraft = chatMeta && typeof chatMeta.draft === 'string' ? chatMeta.draft : '';
    const isDmBlocked = !!(chat.kind === 'dm' && chat.contact && blockedSet && blockedSet.has(chat.contact.id));
    const bank = emojiBankFor(theme);
    const pickerEmojis = [...new Set([...(bank.reactions || []), ...(bank.happy || []), ...(bank.laugh || []), ...(bank.love || []), ...(bank.ok || []), ...(bank.sad || []), ...(bank.angry || []), ...(bank.shock || [])])].slice(0, 24);
    const photos = ctx.interactive ? visiblePhotosFor(ctx, owner.id, isNeverFor) : [];
    const visContacts = ctx.interactive ? (Array.isArray(contacts) ? contacts : []).filter(x => isPlain(x) && isPlain(x.c) && !x.custom && !x.c.pending && !isHiddenPerson(x.c) && x.c.id !== owner.id && !(blockedSet && blockedSet.has(x.c.id))) : [];

    const draftBanner = (ctx.interactive && th.draft)
        ? `<div class="qt-draft-bar" data-draft-bar><span>✏️ Draft: <i>${esc(th.draft)}</i></span><button type="button" class="qx-mini-btn" data-act="draft-use" data-text="${esc(th.draft)}">Use</button><button type="button" class="qx-icbtn" data-act="draft-dismiss" aria-label="Dismiss draft">✕</button></div>`
        : '';
    const noticeHtml = `<div class="qt-chat-notice" data-chat-notice${isDmBlocked ? '' : ' hidden'}>${isDmBlocked ? '🚫 This contact is blocked. Unblock them to send messages.' : ''}</div>`;
    const quoteBar = ctx.interactive
        ? '<div class="qt-quote-bar" data-quote-bar hidden><div class="qt-quote-bar-txt"><b data-quote-who></b><span data-quote-text></span></div><button type="button" class="qx-icbtn" data-act="quote-cancel" aria-label="Cancel reply">✕</button></div>'
        : '';
    const attachMenu = ctx.interactive ? `<div class="qt-attach-menu" data-attach-menu hidden>
      <div class="qt-attach-tabs">
        <button type="button" class="qx-chip is-on" data-act="attach-tab" data-kind="photo">📷 Photo</button>
        <button type="button" class="qx-chip" data-act="attach-tab" data-kind="location">📍 Location</button>
        <button type="button" class="qx-chip" data-act="attach-tab" data-kind="voice">🎤 Voice</button>
        <button type="button" class="qx-chip" data-act="attach-tab" data-kind="contact">👤 Contact</button>
        <button type="button" class="qx-chip" data-act="attach-tab" data-kind="share">🔗 Share</button>
        <button type="button" class="qx-chip" data-act="attach-tab" data-kind="emoji" aria-label="Emoji">😊</button>
      </div>
      <div class="qt-attach-pane is-on" data-attach-pane="photo">
        ${photos.length ? `<select class="qx-in" data-att-photo>${photoOptionsHtml(photos, '', 'Pick a photo…')}</select><button type="button" class="qa-btn" data-act="attach-send" data-kind="photo">Send photo</button>` : '<div class="qt-hint">No photos available to attach.</div>'}
      </div>
      <div class="qt-attach-pane" data-attach-pane="location">
        <input class="qx-in" type="text" maxlength="120" data-att-place value="${esc(loc || '')}" placeholder="Enter a place or landmark…">
        <button type="button" class="qa-btn" data-act="attach-send" data-kind="location">Share location</button>
      </div>
      <div class="qt-attach-pane" data-attach-pane="voice">
        <textarea class="qx-in" rows="2" maxlength="600" data-att-voice placeholder="Voice memo transcript…"></textarea>
        <div class="qx-row-inline"><input class="qx-in qx-in-sm" type="number" min="1" max="300" data-att-dur placeholder="Sec (auto)"><button type="button" class="qa-btn" data-act="attach-send" data-kind="voice">Send voice memo</button></div>
      </div>
      <div class="qt-attach-pane" data-attach-pane="contact">
        ${visContacts.length ? `<select class="qx-in" data-att-contact><option value="">Pick a contact…</option>${visContacts.map(x => `<option value="${esc(x.c.id)}">${esc(x.name)}</option>`).join('')}</select><button type="button" class="qa-btn" data-act="attach-send" data-kind="contact">Send contact</button>` : '<div class="qt-hint">No contacts to share.</div>'}
      </div>
      <div class="qt-attach-pane" data-attach-pane="share">
        <input class="qx-in" type="text" maxlength="140" data-att-stitle placeholder="Title">
        <input class="qx-in" type="text" maxlength="200" data-att-ssnip placeholder="Short description (optional)">
        <input class="qx-in" type="text" maxlength="240" data-att-surl placeholder="URL (optional)">
        <button type="button" class="qa-btn" data-act="attach-send" data-kind="share">Send card</button>
      </div>
      <div class="qt-attach-pane" data-attach-pane="emoji">
        <div class="qt-emoji-grid">${pickerEmojis.map(em => `<button type="button" class="qt-emoji-btn" data-act="insert-emoji" data-emoji="${esc(em)}">${esc(em)}</button>`).join('')}</div>
      </div>
    </div>` : '';

    const snoopActive = isPlain(ctx.snoop) && ctx.snoop.active === true;
    const canSend = !!(ctx.interactive && !snoopActive);
    const burnerHtml = renderBurnerPicker(ctx, owner, 'chats');
    const plusHtml = canSend
        ? '<button type="button" class="qt-input-plus" data-act="chat-attach-toggle" title="Attach" aria-label="Attach">+</button>'
        : '<div class="qt-input-plus">+</div>';
    const inputHtml = canSend
        ? `<input class="qt-input-real" type="text" value="${esc(savedDraft)}" placeholder="Text ${esc(chat.title)}…" maxlength="500"><button type="button" class="qt-send" data-act="send" data-busy-kind="send" title="Send" aria-label="Send">➤</button>`
        : (snoopActive
            ? `<input class="qt-input-real" type="text" value="" placeholder="Read-only while viewing ${esc(owner.name)}’s phone" readonly aria-readonly="true">`
            : `<span class="qt-input-placeholder">${esc(appTermFn('chats', 'placeholder', 'Message'))}</span><span class="qt-input-typed"></span>`);

    return `<div class="qt-screen${isLocked || (ctx.startScreen && ctx.startScreen !== 'chat') ? '' : ' is-active'}" data-screen="chat" data-ckey="${esc(th.ckey)}" style="${chatsAccent}">
        <div class="qt-header glass"><div class="qt-header-mainbar"><div class="qt-header-left"><div class="qt-header-back" data-go="chats">‹</div><div class="qt-header-left-body">${leftAva}<div class="qt-header-text"><div class="qt-header-main">${esc(chat.title)}</div><div class="qt-header-sub">${esc(hSub)}</div></div></div></div>
          <div class="qt-header-right">${chat.kind === 'group' && canSend ? `<span class="qt-hbtn" data-act="editgroup" data-title="${esc(chat.title)}" title="Group info">ⓘ</span>` : ''}${chat.kind === 'dm' && !snoopActive && isPlain(chat.contact) && chat.contact.id ? `<span class="qt-hbtn" data-act="dial" data-cid="${esc(chat.contact.id)}" data-name="${esc(chat.title)}" data-ava="${esc(safeImgSrc(avatarUrl(chat.contact)))}">📞</span>` : ''}<div class="qt-header-owner glass">${ava(owner, 'qt-header-owner-avatar')}<div class="qt-header-owner-name">${esc(owner.name)}</div></div></div></div>
          ${strip ? `<div class="qt-header-participants">${strip}</div>` : ''}</div>
        <div class="qt-timestamp glass">${esc(timestampText)}</div>
        ${noticeHtml}
        <div class="qt-thread-scroll">${threadHtml}</div>
        ${snoopActive ? '' : `${draftBanner}${quoteBar}${attachMenu}`}${burnerHtml}
        <div class="qt-input-bar">${plusHtml}<div class="qt-input-field"${(th.draft && !snoopActive) ? ` data-draft="${esc(th.draft)}"` : ''}>${inputHtml}</div>${ava(owner, 'qt-input-avatar')}</div>
      </div>`;
}

export function renderChatsListAndConvos({
    ctx, owner, chats, contacts, groups = [], isLocked, chatsAccent, blockedSet,
    appLabel, ava, charById, vibeLabel, groupVibes, inlineHelpers, appTermFn,
}) {
    const inter = isPlain(ctx.interactions) ? ctx.interactions : null;
    const cMap = (inter && isPlain(inter.chats)) ? inter.chats : null;
    const safeChats = Array.isArray(chats) ? chats : [];
    const groupByKey = new Map();
    for (const g of Array.isArray(groups) ? groups : []) {
        if (!isPlain(g) || !g.name) continue;
        const gk = g.key || normGroupKey(g.name);
        if (gk && !groupByKey.has(gk)) groupByKey.set(gk, g);
    }
    const decorated = safeChats.map((c, idx) => {
        if (!isPlain(c)) return null;
        const meta = (cMap && c.ckey && hasOwn(cMap, c.ckey) && isPlain(cMap[c.ckey])) ? cMap[c.ckey] : {};
        return {
            c, idx,
            pinned: !!meta.pinned,
            muted: !!meta.muted,
            archived: !!meta.archived,
            draft: typeof meta.draft === 'string' ? meta.draft : '',
            isGroup: c.kind === 'group' || (!c.cid && String(c.ckey || '').startsWith('G:')),
        };
    }).filter(Boolean);
    const archivedCount = decorated.filter(d => d.archived).length;
    const ordered = decorated.slice().sort((a, b) => (a.pinned === b.pinned ? a.idx - b.idx : (a.pinned ? -1 : 1)));

    const snoopActive = isPlain(ctx.snoop) && ctx.snoop.active === true;
    const canMut = !!(ctx.interactive && !snoopActive);
    const ih = isPlain(inlineHelpers) ? inlineHelpers : {};
    const liHtml = ordered.map(({ c, idx, pinned, muted, archived, draft, isGroup }) => {
        const ch = c.cid ? charById(c.cid) : null;
        const go = c.cur ? 'chat' : (ctx.interactive && c.story ? '' : 'convo-' + idx);
        const blk = !!(c.cid && blockedSet && blockedSet.has(c.cid));
        const unreadN = Math.max(0, Math.floor(finiteNum(c.unread) || 0));
        const gk = isGroup ? (String(c.ckey || '').startsWith('G:') ? normGroupKey(String(c.ckey).slice(2)) : normGroupKey(c.name)) : '';
        const gObj = (isGroup && gk && groupByKey.get(gk)) || (isGroup && c.name ? groupByKey.get(normGroupKey(c.name)) : null) || null;
        const gReal = gObj ? (Array.isArray(gObj.real) ? gObj.real : (Array.isArray(gObj.members) ? gObj.members : [])) : [];
        const rowAud = [...new Set([owner.id, ...(c.cid ? [c.cid] : []), ...gReal, ...(Array.isArray(c.members) ? c.members : [])].filter(Boolean))];
        const prevOpts = { isNeverFor: ih.isNeverFor, hasSpoiler: ih.hasSpoiler, viewer: ih.viewer || owner.id, audience: rowAud };
        const prevTxt = draft ? `Draft: ${scrubInlineCallbacks(draft, prevOpts)}` : renderMessagePreview(c.preview || '', prevOpts);
        const vibeTag = (isGroup && c.vibe) ? `<span class="qch-vibe">${esc(vibeLabel(c.vibe))}</span>` : '';
        const badges = `${pinned ? '<span class="qch-flag" title="Pinned">📌</span>' : ''}${muted ? '<span class="qch-flag" title="Muted">🔕</span>' : ''}`;
        const menuBtn = (canMut && c.ckey) ? '<button type="button" class="qx-icbtn qch-more" data-act="chat-menu" title="Chat options" aria-label="Chat options">⋯</button>' : '';
        return `<div class="qt-li glass${blk ? ' is-blocked' : ''}${pinned ? ' is-pinned' : ''}${muted ? ' is-muted' : ''}${archived ? ' is-archived' : ''}" data-fitem data-chat-row data-unread="${unreadN > 0 ? 1 : 0}" data-group="${isGroup ? 1 : 0}" data-pinned="${pinned ? 1 : 0}" data-muted="${muted ? 1 : 0}" data-archived="${archived ? 1 : 0}"${archived ? ' hidden' : ''} ${go ? `data-go="${go}" data-ckey="${esc(c.ckey || '')}"` : `data-act="openchat" data-ckey="${esc(c.ckey)}"`} data-chatname="${esc(c.name)}" ${c.cid ? `data-cid="${esc(c.cid)}"` : ''}>${ch ? ava(ch, 'qt-li-ava') : '<div class="qt-li-ava">👥</div>'}
    <div class="qt-li-main"><div class="qt-li-name">${badges}${esc(c.name)}${vibeTag}</div><div class="qt-li-prev${draft ? ' is-draft' : ''}">${esc(prevTxt)}</div></div><div class="qt-li-time">${esc(c.time || '')}${unreadN ? `<span class="qt-unread">${unreadN}</span>` : c.cur ? '<span class="qt-dot"></span>' : ''}</div>${menuBtn}</div>`;
    }).join('');

    const composeBtn = canMut ? '<button type="button" class="qx-icbtn" data-go="chats-new" title="New message" aria-label="New message">✎</button>' : '';
    const filterBar = `<div class="qa-tabs qch-filters"><span class="qa-tab is-on" data-chat-filter="all">All</span><span class="qa-tab" data-chat-filter="unread">Unread</span><span class="qa-tab" data-chat-filter="groups">Groups</span><span class="qa-tab" data-chat-filter="archived"${archivedCount ? '' : ' hidden'}>Archived${archivedCount ? ` · ${archivedCount}` : ''}</span></div>`;
    const listScreen = `<div class="qt-screen qx qx-chats${!isLocked && ctx.startScreen === 'chats' ? ' is-active' : ''}" data-screen="chats" style="${chatsAccent}"><div class="qt-appbar glass"><span data-go="back">‹</span><b>${esc(appLabel('chats', 'Messages'))}</b><small>${esc(owner.handle)}</small>${composeBtn}</div><div class="qt-pane">${filterBar}${decorated.length > 2 ? '<div class="qx-search">⌕<input data-filter placeholder="Search"></div>' : ''}${liHtml || `<div class="qt-hint">${esc(appTermFn('chats', 'empty', 'No messages yet.'))}</div>`}</div></div>`;

    const convoScreens = safeChats.map((c, i) => {
        if (!isPlain(c) || c.cur) return '';
        const lines = (Array.isArray(c.lines) ? c.lines : []).filter(isPlain);
        const isGroup = c.kind === 'group' || (!c.cid && String(c.ckey || '').startsWith('G:'));
        const gk = isGroup ? (String(c.ckey || '').startsWith('G:') ? normGroupKey(String(c.ckey).slice(2)) : normGroupKey(c.name)) : '';
        const gObj = (isGroup && gk && groupByKey.get(gk)) || (isGroup && c.name ? groupByKey.get(normGroupKey(c.name)) : null) || null;
        const gReal = gObj ? (Array.isArray(gObj.real) ? gObj.real : (Array.isArray(gObj.members) ? gObj.members : [])) : [];
        const ids = [...new Set([...gReal, ...(Array.isArray(c.members) ? c.members : []), ...lines.map(l => l.sid)].filter(x => x && x !== owner.id))];
        const fullGroupMembers = [...new Set([owner.id, ...gReal, ...(Array.isArray(c.members) ? c.members : []), ...ids].map(x => String(x || '').trim()).filter(Boolean))];
        const knownCkey = String(c.ckey || (gObj && (gObj.key || normGroupKey(gObj.name)) ? 'G:' + (gObj.key || normGroupKey(gObj.name)) : ''));
        const existingGroup = (!c.cid && knownCkey) ? safeChats.find(ch => isPlain(ch) && ch !== c && (ch.cur || ch.story) && ch.ckey && String(ch.ckey).toUpperCase() === knownCkey.toUpperCase()) : null;
        const headAva = c.cid
            ? ava(charById(c.cid), 'qt-header-avatar-main')
            : (ids.length ? `<span class="qt-appbar-avas">${ids.slice(0, 5).map(x => ava(charById(x), 'qt-header-avatar-circle')).join('')}</span>` : '');
        const effVibe = c.vibe || (gObj && gObj.vibe) || '';
        const sub = [isGroup && effVibe ? vibeLabel(effVibe) : '', c.tag || ''].filter(Boolean).join(' · ');
        const jumpAttr = c.cid
            ? (c.story && c.ckey ? `data-act="openchat" data-ckey="${esc(c.ckey)}"` : (canMut ? `data-act="newchat" data-cid="${esc(c.cid)}"` : ''))
            : (c.story && c.ckey ? `data-act="openchat" data-ckey="${esc(c.ckey)}"`
                : (existingGroup ? (existingGroup.cur ? 'data-go="chat"' : `data-act="openchat" data-ckey="${esc(existingGroup.ckey)}"`)
                    : (canMut && c.name && ids.length ? `data-act="chat-jump-group" data-group="${esc(c.name)}" data-members="${esc(fullGroupMembers.join(','))}" data-vibe="${esc(effVibe)}"${knownCkey ? ` data-ckey="${esc(knownCkey)}"` : ''}`
                        : (knownCkey ? `data-act="openchat" data-ckey="${esc(knownCkey)}"` : ''))));
        const jumpBar = (ctx.interactive && jumpAttr) ? `<button type="button" class="qx-mini-btn" ${jumpAttr}>Message</button>` : '';
        const jumpFoot = (ctx.interactive && jumpAttr) ? `<div class="qch-jump"><button type="button" class="qa-btn" ${jumpAttr}>💬 Message</button></div>` : '';
        const convoMembers = [...new Set([owner.id, ...(c.cid ? [c.cid] : []), ...fullGroupMembers].filter(Boolean))];
        let ls = null;
        const body = lines.map(l => {
            const me = l.sid === owner.id;
            const who = charById(l.sid);
            const sep = l.stamp && l.stamp !== ls ? (ls = l.stamp, `<div class="qt-divider qt-daystamp">${esc(l.stamp)}</div>`) : '';
            const tm = l.time ? `<i class="qt-mini-time">${esc(l.time)}</i>` : '';
            const rendered = renderInlineMessageBody(l.text, { ...(inlineHelpers || {}), ownerId: l.sid, members: convoMembers });
            return sep + (me
                ? `<div class="qt-mini qt-mini--me">${rendered.html}${tm}</div>`
                : `<div class="qt-mrow">${ava(who, 'qt-avatar-bubble')}<div class="qt-mini qt-mini--them">${c.cid ? '' : `<small>${esc(who.handle)}</small>`}${rendered.html}${tm}</div></div>`);
        }).join('');
        return `<div class="qt-screen" data-screen="convo-${i}" data-app="chats" style="${chatsAccent}"><div class="qt-appbar glass"><span data-go="back">‹</span>${headAva}<b>${esc(c.name)}</b><small>${esc(sub)}</small>${jumpBar}</div>
    <div class="qt-pane qt-pane--chat">${body}<div class="qt-hint">— older messages archived —</div>${jumpFoot}</div></div>`;
    }).join('');

    const visContacts = (Array.isArray(contacts) ? contacts : []).filter(x => isPlain(x) && isPlain(x.c) && !x.custom && !x.c.pending && !isHiddenPerson(x.c) && x.c.id !== owner.id && !(blockedSet && blockedSet.has(x.c.id)));
    const composeScreen = canMut ? `<div class="qt-screen qx qx-chats" data-screen="chats-new" data-app="chats" style="${chatsAccent}">
      <div class="qt-appbar glass"><span data-go="back">‹</span><b>New ${esc(appLabel('chats', 'Message'))}</b></div>
      <div class="qt-pane"><div class="qx-form" data-chat-compose>
        <div class="qx-sublbl">Select 1 person for a DM, or 2+ for a group</div>
        <div class="qch-picklist">${visContacts.map(x => `<label class="qch-pick"><input type="checkbox" value="${esc(x.c.id)}" data-compose-member>${ava(x.c, 'qt-li-ava')}<span>${esc(x.name)}</span></label>`).join('') || '<div class="qt-hint">No contacts yet.</div>'}</div>
        <input class="qx-in" type="text" maxlength="60" data-compose-group placeholder="Group name (optional, for 2+ or named group)">
        <select class="qx-in" data-compose-vibe><option value="">Group vibe (optional)</option>${(groupVibes || []).map(([k, lbl]) => `<option value="${esc(k)}">${esc(lbl)}</option>`).join('')}</select>
        <button type="button" class="qa-btn" data-act="chat-compose-go">Start chat</button>
      </div></div></div>` : '';

    return { listScreen, convoScreens: convoScreens + composeScreen };
}

/* ------------------------------------------------------------------ Contacts */

export function renderContactsScreens({
    ctx, story, owner, chats, contacts, groups = [], contactsAccent, blockedSet, allApps,
    appLabel, ava, avatarUrl, photoUrl, isNeverFor, isSnoopLocked = null, snoop = null,
}) {
    const snoopActive = (isPlain(snoop) && snoop.active === true) || (isPlain(ctx.snoop) && ctx.snoop.active === true);
    const canMut = !!(ctx.interactive && !snoopActive);
    const lockOpts = { ctx, snoop, isSnoopLocked, allApps, story };
    const chatsLocked = isAppTypeSnoopLocked('chats', lockOpts);
    const galleryLocked = isAppTypeSnoopLocked('gallery', lockOpts);
    const phoneLocked = isAppTypeSnoopLocked('phone', lockOpts);
    const cm = isPlain(ctx.contactsModel) ? ctx.contactsModel : null;
    const inter = isPlain(ctx.interactions) ? ctx.interactions : null;
    const custom = (Array.isArray(cm && cm.custom) ? cm.custom : (Array.isArray(inter && inter.customContacts) ? inter.customContacts : [])).filter(isPlain);
    const safeChats = (!chatsLocked && Array.isArray(chats)) ? chats : [];
    const mailApp = (Array.isArray(allApps) ? allApps : []).find(a => isPlain(a) && (a.type === 'mail' || a.id === 'mail'));
    const pSets = photoStateSets(ctx, { includeAlbums: true });
    const groupByKey = new Map();
    for (const g of Array.isArray(groups) ? groups : []) {
        if (!isPlain(g) || !g.name) continue;
        const gk = g.key || normGroupKey(g.name);
        if (gk && !groupByKey.has(gk)) groupByKey.set(gk, g);
    }
    const netNames = new Map();
    const secretNets = new Set();
    for (const n of Array.isArray(story && story.networks) ? story.networks : []) {
        if (!isPlain(n) || !n.id) continue;
        if (isSecretNetwork(n)) { secretNets.add(n.id); continue; }
        netNames.set(n.id, String(n.name || n.id));
    }
    const usedNets = new Set();
    const castRows = (Array.isArray(contacts) ? contacts : []).map((x, i) => {
        if (!isPlain(x) || !isPlain(x.c)) return null;
        const nets = (Array.isArray(x.networks) ? x.networks : []).filter(n => typeof n === 'string' && !secretNets.has(n));
        nets.forEach(n => usedNets.add(n));
        const name = String(x.name || x.c.handle || x.c.name || x.c.id || 'Contact');
        return { kind: 'cast', idx: i, go: `contact-${i}`, x, name, fav: !!x.fav, nets, blocked: !!(blockedSet && blockedSet.has(x.c.id)) || !!x.blocked };
    }).filter(Boolean);
    const customRows = custom.map((cc, j) => ({
        kind: 'custom', idx: j, go: `contact-c-${j}`, cc,
        name: String(cc.savedAs || cc.name || cc.number || cc.email || 'Contact'),
        fav: !!cc.fav, nets: [], blocked: false,
    }));
    const combined = [...castRows, ...customRows].sort((a, b) => a.name.localeCompare(b.name));
    const totalCount = combined.length;

    let lastL = '';
    const listHtml = combined.map(r => {
        const L = String(r.name || '#').trim().charAt(0).toUpperCase() || '#';
        const h = L !== lastL ? `<div class="qco-letter">${esc(lastL = L)}</div>` : '';
        const avaHtml = r.kind === 'cast' ? ava(r.x.c, 'qt-li-ava') : `<div class="qt-li-ava"><b>${esc(L)}</b></div>`;
        const sub = r.kind === 'cast'
            ? (r.x.rel || r.x.role || r.x.c.name)
            : ([r.cc.role, r.cc.number, r.cc.email].filter(Boolean)[0] || 'Saved contact');
        const cidAttr = r.kind === 'cast' ? ` data-cid="${esc(r.x.c.id)}"` : ` data-ccid="${esc(r.cc.id)}"`;
        return h + `<div class="qt-li glass${r.blocked ? ' is-blocked' : ''}" data-fitem data-co-row data-fav="${r.fav ? 1 : 0}" data-nets="${esc(r.nets.join(','))}"${cidAttr} data-go="${esc(r.go)}">${avaHtml}<div class="qt-li-main"><div class="qt-li-name">${r.fav ? '★ ' : ''}${esc(r.name)}</div><div class="qt-li-prev">${esc(sub)}</div></div></div>`;
    }).join('');

    const filterChips = `<div class="qa-tabs qco-filters"><span class="qa-tab is-on" data-co-filter="all">All</span><span class="qa-tab" data-co-filter="fav">★ Favorites</span>${[...usedNets].slice(0, 8).map(nid => `<span class="qa-tab" data-co-filter="net:${esc(nid)}">${esc(netNames.get(nid) || nid)}</span>`).join('')}</div>`;
    const addBtn = canMut ? '<button type="button" class="qx-icbtn" data-act="save-unknown" data-number="" title="Add contact" aria-label="Add contact">＋</button>' : '';
    const listScreen = `<div class="qt-screen qx qx-contacts" data-screen="contacts" style="${contactsAccent}"><div class="qt-appbar glass"><span data-go="back">‹</span><b>${esc(appLabel('contacts', 'Contacts'))}</b><small>${totalCount}</small>${addBtn}</div><div class="qt-pane"><div class="qco-me">${ava(owner, 'qt-li-ava')}<div><b>${esc(owner.name)}</b><small>My card · ${esc(owner.handle)}</small></div></div>${filterChips}${totalCount > 3 ? '<div class="qx-search">⌕<input data-filter placeholder="Search contacts"></div>' : ''}${listHtml || '<div class="qt-hint">No contacts.</div>'}</div></div>`;

    const fieldsHtml = f => {
        const rows = [['Number', f.number], ['Email', f.email], ['Role', f.role], ['Birthday', f.birthday], ['Address', f.address]];
        return `<div class="qco-fields">${rows.map(([lbl, val]) => `<div class="qco-field"><small>${esc(lbl)}</small><span>${val ? esc(val) : '—'}</span></div>`).join('')}</div>`;
    };

    const castScreens = castRows.map(({ x, go, name: rowName, blocked, fav }) => {
        const c = x.c;
        const pubBio = isHiddenPerson(c) ? '' : (x.publicBio != null ? String(x.publicBio) : String(c.publicBio || ''));
        const hitChat = (x.chatIdx >= 0 && isPlain(safeChats[x.chatIdx])) ? safeChats[x.chatIdx] : null;
        const msgAttr = hitChat
            ? (hitChat.cur ? 'data-go="chat"' : (ctx.interactive && hitChat.story && hitChat.ckey ? `data-act="openchat" data-ckey="${esc(hitChat.ckey)}"` : `data-go="convo-${x.chatIdx}"`))
            : (canMut ? `data-act="newchat" data-cid="${esc(c.id)}"` : 'disabled');
        const mailBtn = (mailApp && canMut)
            ? `<button type="button" data-act="mail-to" data-app="${esc(mailApp.id)}" data-to="${esc(c.id)}">✉️<small>Mail</small></button>` : '';
        const favBtn = canMut
            ? `<button type="button" class="qx-icbtn qco-fav${fav ? ' is-on' : ''}" data-act="contact-fav" data-cid="${esc(c.id)}" title="Favorite" aria-label="Favorite" aria-pressed="${fav ? 'true' : 'false'}">${fav ? '★' : '☆'}</button>` : '';
        const sGroups = chatsLocked ? [] : (Array.isArray(x.sharedGroups) ? x.sharedGroups : []).filter(g => isPlain(g) && g.name);
        const sPhotos = galleryLocked ? [] : (Array.isArray(x.sharedPhotos) ? x.sharedPhotos : []).filter(p => isPlain(p) && p.img && isPhotoVisible(p, owner.id, isNeverFor, pSets));
        const sCalls = phoneLocked ? [] : (Array.isArray(x.recentCalls) ? x.recentCalls : []).filter(isPlain);
        const groupChipAttr = g => {
            const gk = normGroupKey(g.name);
            const gObj = gk ? (groupByKey.get(gk) || null) : null;
            const gCkey = String(g.ckey || (gk ? 'G:' + gk : ''));
            const hitIdx = safeChats.findIndex(ch => isPlain(ch) && (
                (gCkey && ch.ckey && String(ch.ckey).toUpperCase() === gCkey.toUpperCase())
                || (gk && ch.kind === 'group' && normGroupKey(ch.name) === gk)
                || (gk && ch.kind === 'dm' && ch.cid === c.id && normGroupKey(ch.name) === gk)
            ));
            const gHit = hitIdx >= 0 ? safeChats[hitIdx] : null;
            if (gHit && gHit.cur) return ' data-go="chat"';
            if (gHit && ctx.interactive && gHit.story && gHit.ckey) return ` data-act="openchat" data-ckey="${esc(gHit.ckey)}"`;
            if (gHit && !ctx.interactive) return ` data-go="convo-${hitIdx}"`;
            if (!canMut) return '';
            const gReal = gObj ? (Array.isArray(gObj.real) ? gObj.real : (Array.isArray(gObj.members) ? gObj.members : [])) : [];
            const rawMems = gReal.length ? gReal : (Array.isArray(g.members) && g.members.length ? g.members : (gHit && Array.isArray(gHit.members) ? gHit.members : []));
            const fullMems = [...new Set([owner.id, c.id, ...rawMems].map(m => String(m || '').trim()).filter(Boolean))];
            const vibe = String(g.vibe || (gObj && gObj.vibe) || (gHit && gHit.vibe) || '');
            const ckeyAttr = (gHit && gHit.ckey) || gCkey;
            return ` data-act="chat-jump-group" data-group="${esc(g.name)}" data-members="${esc(fullMems.join(','))}" data-vibe="${esc(vibe)}"${ckeyAttr ? ` data-ckey="${esc(ckeyAttr)}"` : ''}`;
        };
        const editForm = canMut ? `<details class="qco-edit"><summary>✎ Edit nickname, details &amp; private note</summary><div class="qx-form" data-contact-form data-cid="${esc(c.id)}">
          <label class="qx-lbl">Saved as (nickname)<input class="qx-in" type="text" maxlength="60" data-cf="savedAs" value="${esc(x.savedAs || '')}" placeholder="${esc(c.handle || c.name)}"></label>
          <label class="qx-lbl">Phone number<input class="qx-in" type="text" maxlength="40" data-cf="number" value="${esc(x.number || '')}" placeholder="555-0100"></label>
          <label class="qx-lbl">Email<input class="qx-in" type="text" maxlength="120" data-cf="email" value="${esc(x.email || '')}"></label>
          <label class="qx-lbl">Role<input class="qx-in" type="text" maxlength="80" data-cf="role" value="${esc(x.role || '')}"></label>
          <label class="qx-lbl">Birthday<input class="qx-in" type="text" maxlength="24" data-cf="birthday" value="${esc(x.birthday || '')}" placeholder="MM-DD or YYYY-MM-DD"></label>
          <label class="qx-lbl">Address<input class="qx-in" type="text" maxlength="160" data-cf="address" value="${esc(x.address || '')}"></label>
          <label class="qx-lbl">Private note (only on this phone)<textarea class="qx-in" rows="2" maxlength="1000" data-cf="note" placeholder="Write a private note…">${esc(x.note || '')}</textarea></label>
          <button type="button" class="qa-btn" data-act="contact-save">Save changes</button>
        </div></details>` : '';
        const strips = [
            x.note ? `<div class="qco-sec"><div class="qx-sublbl">Private note</div><div class="qco-note">${esc(x.note)}</div></div>` : '',
            sGroups.length ? `<div class="qco-sec"><div class="qx-sublbl">Shared groups · ${sGroups.length}</div><div class="qb-chiprow">${sGroups.map(g => `<span${groupChipAttr(g)}>👥 ${esc(g.name)}</span>`).join('')}</div></div>` : '',
            sPhotos.length ? `<div class="qco-sec"><div class="qx-sublbl">Shared photos · ${sPhotos.length}</div><div class="qco-photos">${sPhotos.slice(0, 8).map(p => { const u = safeImgSrc(photoUrl(p.img, p.by || c.id)); return u ? `<img class="qco-pthumb" src="${esc(u)}" alt="${esc(p.caption || 'Photo')}" data-fallback-hide="1" data-act="view" data-src="${esc(u)}" data-photo-id="${esc(p.img)}" data-cap="${esc(p.caption || '')}">` : ''; }).join('')}</div></div>` : '',
            sCalls.length ? `<div class="qco-sec"><div class="qx-sublbl">Recent calls</div>${sCalls.slice(0, 4).map(cl => `<div class="qco-callrow"><span>${esc(cl.direction === 'out' ? '↗' : '↙')} ${esc(cl.status || 'call')}</span><small>${esc(stampOf(cl, story && story.clock))}</small></div>`).join('')}</div>` : '',
        ].filter(Boolean).join('');
        return `<div class="qt-screen qx qx-contacts" data-screen="${esc(go)}" data-app="contacts" style="${contactsAccent}"><div class="qt-appbar glass"><span data-go="back">‹</span><b>Contact</b>${favBtn}</div><div class="qt-pane qt-ccard">
    ${ava(c, 'qt-ccard-ava')}<div class="qt-ccard-name">${esc(rowName)}</div><div class="qt-ccard-sub">${esc(c.name)}${x.rel ? ' · ' + esc(x.rel) : ''}</div>${pubBio ? `<div class="qt-ccard-bio">${esc(pubBio)}</div>` : ''}
    <div class="qt-ccard-btns"><button type="button" ${msgAttr}>💬<small>Message</small></button>${snoopActive ? '' : `<button type="button" data-act="dial" data-cid="${esc(c.id)}" data-name="${esc(rowName)}" data-number="${esc(x.number || '')}" data-ava="${esc(safeImgSrc(avatarUrl(c)))}">📞<small>Call</small></button>`}${mailBtn}${snoopActive ? '' : `<button type="button" class="${blocked ? 'is-on' : ''}" data-act="block" data-cid="${esc(c.id)}" aria-pressed="${blocked ? 'true' : 'false'}">${blocked ? '✅<small>Unblock</small>' : '🚫<small>Block</small>'}</button>`}</div>
    ${fieldsHtml(x)}${strips}${editForm}</div></div>`;
    }).join('');

    const customScreens = customRows.map(({ cc, go, name, fav }) => {
        const L = name.trim().charAt(0).toUpperCase() || '#';
        const callBtn = (cc.number && !snoopActive) ? `<button type="button" data-act="keypad-dial" data-number="${esc(cc.number)}" data-name="${esc(name)}">📞<small>Call</small></button>` : '';
        const mailBtn = (mailApp && canMut && cc.email) ? `<button type="button" data-act="mail-to" data-app="${esc(mailApp.id)}" data-to="${esc(cc.email)}">✉️<small>Mail</small></button>` : '';
        const favBtn = canMut ? `<button type="button" class="qx-icbtn qco-fav${fav ? ' is-on' : ''}" data-act="contact-fav" data-custom="1" data-id="${esc(cc.id)}" data-name="${esc(cc.name || name)}" title="Favorite" aria-label="Favorite" aria-pressed="${fav ? 'true' : 'false'}">${fav ? '★' : '☆'}</button>` : '';
        const editForm = canMut ? `<details class="qco-edit"><summary>✎ Edit contact</summary><div class="qx-form" data-contact-form data-custom="1" data-id="${esc(cc.id)}">
          <label class="qx-lbl">Name<input class="qx-in" type="text" maxlength="60" data-cf="name" value="${esc(cc.name || '')}"></label>
          <label class="qx-lbl">Saved as<input class="qx-in" type="text" maxlength="60" data-cf="savedAs" value="${esc(cc.savedAs || '')}"></label>
          <label class="qx-lbl">Phone number<input class="qx-in" type="text" maxlength="40" data-cf="number" value="${esc(cc.number || '')}"></label>
          <label class="qx-lbl">Email<input class="qx-in" type="text" maxlength="120" data-cf="email" value="${esc(cc.email || '')}"></label>
          <label class="qx-lbl">Role<input class="qx-in" type="text" maxlength="80" data-cf="role" value="${esc(cc.role || '')}"></label>
          <label class="qx-lbl">Birthday<input class="qx-in" type="text" maxlength="24" data-cf="birthday" value="${esc(cc.birthday || '')}"></label>
          <label class="qx-lbl">Address<input class="qx-in" type="text" maxlength="160" data-cf="address" value="${esc(cc.address || '')}"></label>
          <label class="qx-lbl">Private note<textarea class="qx-in" rows="2" maxlength="1000" data-cf="note">${esc(cc.note || '')}</textarea></label>
          <div class="qx-btnrow"><button type="button" class="qa-btn" data-act="contact-save">Save</button><button type="button" class="qa-btn is-ghost is-danger" data-act="contact-delete" data-id="${esc(cc.id)}">Delete</button></div>
        </div></details>` : '';
        return `<div class="qt-screen qx qx-contacts" data-screen="${esc(go)}" data-app="contacts" style="${contactsAccent}"><div class="qt-appbar glass"><span data-go="back">‹</span><b>Contact</b>${favBtn}</div><div class="qt-pane qt-ccard">
    <div class="qt-ccard-ava"><b>${esc(L)}</b></div><div class="qt-ccard-name">${esc(name)}</div><div class="qt-ccard-sub">Saved contact</div>
    ${(callBtn || mailBtn) ? `<div class="qt-ccard-btns">${callBtn}${mailBtn}</div>` : ''}
    ${fieldsHtml(cc)}${cc.note ? `<div class="qco-sec"><div class="qx-sublbl">Private note</div><div class="qco-note">${esc(cc.note)}</div></div>` : ''}${editForm}</div></div>`;
    }).join('');

    const newScreen = canMut ? `<div class="qt-screen qx qx-contacts" data-screen="contact-new" data-app="contacts" style="${contactsAccent}"><div class="qt-appbar glass"><span data-go="back">‹</span><b>＋ Add contact</b></div><div class="qt-pane"><div class="qx-form" data-contact-form data-custom="1" data-new="1">
      <label class="qx-lbl">Name<input class="qx-in" type="text" maxlength="60" data-cf="name" placeholder="Full name"></label>
      <label class="qx-lbl">Saved as (nickname)<input class="qx-in" type="text" maxlength="60" data-cf="savedAs" placeholder="Optional"></label>
      <label class="qx-lbl">Phone number<input class="qx-in" type="text" maxlength="40" data-cf="number" data-new-number placeholder="555-0199"></label>
      <label class="qx-lbl">Email<input class="qx-in" type="text" maxlength="120" data-cf="email"></label>
      <label class="qx-lbl">Role<input class="qx-in" type="text" maxlength="80" data-cf="role"></label>
      <label class="qx-lbl">Birthday<input class="qx-in" type="text" maxlength="24" data-cf="birthday" placeholder="MM-DD"></label>
      <label class="qx-lbl">Address<input class="qx-in" type="text" maxlength="160" data-cf="address"></label>
      <label class="qx-lbl">Private note<textarea class="qx-in" rows="2" maxlength="1000" data-cf="note"></textarea></label>
      <button type="button" class="qa-btn" data-act="contact-save">Save contact</button>
    </div></div></div>` : '';

    return { listScreen, detailScreens: castScreens + customScreens + newScreen };
}

/* ------------------------------------------------------------------ Phone & Call Screen */

export function renderPhoneApp(env) {
    const { app, th, ctx, story, owner, wrap, search, hint, T, appLabel, ava, avatarUrl, charById, dmTitle, contacts } = env;
    const A = app.id;
    const snoopActive = (isPlain(env.snoop) && env.snoop.active === true) || (isPlain(ctx.snoop) && ctx.snoop.active === true);
    const canMut = !!(ctx.interactive && !snoopActive);
    const lockOpts = { ctx, snoop: env.snoop, isSnoopLocked: env.isSnoopLocked, allApps: env.allApps, story };
    const contactsLocked = isAppTypeSnoopLocked('contacts', lockOpts);
    const chatsLocked = isAppTypeSnoopLocked('chats', lockOpts);
    const inter = isPlain(ctx.interactions) ? ctx.interactions : null;
    const readMap = (inter && isPlain(inter.read)) ? inter.read : {};
    const callLogs = Array.isArray(inter && inter.callLogs) ? inter.callLogs : [];
    const storedVms = Array.isArray(inter && inter.voicemails) ? inter.voicemails : [];
    const cm = (!contactsLocked && isPlain(ctx.contactsModel)) ? ctx.contactsModel : null;
    const custom = contactsLocked ? [] : (Array.isArray(cm && cm.custom) ? cm.custom : (Array.isArray(inter && inter.customContacts) ? inter.customContacts : [])).filter(isPlain);
    const customName = cc => String(cc.savedAs || cc.name || cc.number || cc.email || 'Contact');
    // Strictly listed/discovered POV-safe hotlines (never hideFromMe, disabled, or undiscovered secret/unlisted; never response/setFlag/eventId).
    const rawHotlines = Array.isArray(ctx.hotlines) ? ctx.hotlines : (Array.isArray(story && story.hotlines) ? story.hotlines : []);
    const hotlines = rawHotlines
        .filter(h => isPlain(h) && h.number && !h.hideFromMe && h.enabled !== false && ((!h.secret && !h.unlisted) || h.discovered))
        .map(h => ({
            id: String(h.id || ''),
            number: String(h.number || ''),
            normNumber: String(h.normNumber || normalizePhoneNumber(h.number)),
            label: String(h.label || h.number),
            category: String(h.category || ''),
            discovered: !!h.discovered,
        }));

    const parseHistTranscript = txt => {
        const m = /:\s*[“"]([\s\S]*)[”"]\s*$/.exec(String(txt || ''));
        return m ? m[1] : '';
    };
    const hiddenKeys = new Set(Array.isArray(ctx.hiddenChats) ? ctx.hiddenChats : []);
    const ck = isPlain(story && story.clock) ? story.clock : {};
    const recents = [];
    for (const s of (!chatsLocked && Array.isArray(ctx.history)) ? ctx.history : []) {
        if (!isPlain(s) || s.hideFromMe) continue;
        if (s.ckey && (hiddenKeys.has(s.ckey) || (th && s.ckey === th.ckey))) continue;
        const sMems = Array.isArray(s.members) ? s.members : [];
        for (const l of Array.isArray(s.lines) ? s.lines : []) {
            if (!isPlain(l) || l.hideFromMe || typeof l.text !== 'string' || !/^📞/.test(l.text)) continue;
            const who = scalarStr(sMems.find(m => m !== owner.id));
            const state = /voicemail/i.test(l.text) ? 'voicemail' : /miss/i.test(l.text) ? 'missed' : /declin/i.test(l.text) ? 'declined' : /outgoing/i.test(l.text) ? 'outgoing' : 'incoming';
            const rawTime = typeof l.time === 'string' ? l.time : '';
            const day = l.day != null ? l.day : (s.day != null ? s.day : null);
            recents.push({ id: stableItemId('call', { by: who, text: l.text, time: rawTime }), cid: who, name: '', number: '', state, transcript: parseHistTranscript(l.text), turns: [], day, time: rawTime, displayTime: rawTime });
        }
    }
    const thDay = (th && th.day != null) ? th.day : null;
    for (const m of (!chatsLocked && Array.isArray(th && th.messages)) ? th.messages : []) {
        if (!isPlain(m) || m.kind !== 'event' || m.ev !== 'CALL' || !isPlain(m.other)) continue;
        const otherId = scalarStr(m.other.id).trim();
        if (!otherId) continue;
        const rawTime = typeof m.time === 'string' ? m.time : '';
        const mState = scalarStr(m.state);
        const mTx = scalarStr(m.transcript);
        recents.push({ id: stableItemId('call', { by: otherId, text: mState, time: rawTime, transcript: mTx }), cid: otherId, name: '', number: '', state: mState, transcript: mTx, turns: [], day: thDay, time: rawTime, displayTime: rawTime });
    }
    for (const cl of callLogs) {
        if (!isPlain(cl)) continue;
        const rawTime = typeof cl.time === 'string' ? cl.time : '';
        const clNum = scalarStr(cl.number);
        const clDir = scalarStr(cl.direction) || 'out';
        recents.push({
            id: scalarStr(cl.id).trim() || stableItemId('call', cl),
            cid: scalarStr(cl.with).trim(),
            name: scalarStr(cl.withName) || clNum || 'Unknown',
            number: clNum,
            hotlineId: scalarStr(cl.hotlineId),
            state: scalarStr(cl.status) || (clDir === 'out' ? 'outgoing' : 'incoming'),
            direction: clDir,
            transcript: scalarStr(cl.transcript),
            turns: (Array.isArray(cl.turns) ? cl.turns : []).filter(isPlain),
            day: finiteNum(cl.day),
            storyMin: finiteNum(cl.storyMin),
            at: finiteNum(cl.at),
            time: rawTime,
            displayTime: stampOf(cl, ck, rawTime),
        });
    }
    const recentList = sortFeedChronological(recents).reverse().slice(0, 40);

    // Voicemails: stored + thread/history voicemail events (deduped across quote-stripping & 400-char DSL truncation).
    const normVmTx = s => normalizeVoicemailTranscript(scalarStr(s));
    const delVm = new Set((Array.isArray(inter && inter.deletedVoicemails) ? inter.deletedVoicemails : []).filter(x => typeof x === 'string' && x));
    const vmTombHit = (peer, tx) => {
        if (!delVm.size) return false;
        const k = voicemailTombstoneKey(scalarStr(peer), scalarStr(tx));
        return !!(k && delVm.has(k));
    };
    const addVmKeys = (set, who, num, nTx) => {
        if (!nTx) return;
        if (who) set.add(`${who}|${nTx}`);
        if (num) set.add(`${num}|${nTx}`);
        if (!who && !num) set.add(`|${nTx}`);
    };
    const hasVmKey = (set, who, num, nTx) => {
        if (!nTx || !set.size) return false;
        if (who && set.has(`${who}|${nTx}`)) return true;
        if (num && set.has(`${num}|${nTx}`)) return true;
        return !who && !num && set.has(`|${nTx}`);
    };
    const vms = [];
    const vmSeen = new Set();
    const vmDeletedSeen = new Set();
    for (const v of storedVms.slice().reverse()) {
        if (!isPlain(v) || isHiddenItem(v, { checkDeleted: true })) continue;
        const id = scalarStr(v.id).trim() || stableItemId('vm', v);
        const isOut = v.direction === 'out';
        const who = scalarStr(isOut ? v.to : v.from).trim();
        const num = scalarStr(v.number).trim();
        const tx = scalarStr(v.transcript);
        const nTx = normVmTx(tx);
        if (delVm.has(id)) {
            addVmKeys(vmSeen, who, num, nTx);
            addVmKeys(vmDeletedSeen, who, num, nTx);
            continue;
        }
        const isRd = !!(v.read || isScopedOn(readMap, 'voicemail', id));
        addVmKeys(vmSeen, who, num, nTx);
        const fromName = scalarStr(v.fromName).trim();
        const durNum = finiteNum(v.durationSec);
        const label = isOut
            ? `To ${who ? dmTitle(owner, charById(who)) : (num || 'Unknown')}`
            : (fromName || (who ? dmTitle(owner, charById(who)) : (num || 'Unknown')));
        vms.push({
            id, stored: true, cid: who, label, number: num, transcript: tx,
            durationSec: (durNum != null && durNum > 0) ? durNum : Math.max(3, Math.round(tx.split(/\s+/).length / 2.2)),
            read: isRd, time: stampOf(v, ck, scalarStr(v.time)),
        });
    }
    const isRecentVmDeleted = r => {
        const rid = scalarStr(r.id);
        const evId = `ev_${rid}`;
        if (delVm.has(evId) || (rid && delVm.has(rid))) return true;
        const rcid = scalarStr(r.cid).trim();
        const rnum = scalarStr(r.number).trim();
        const rtx = scalarStr(r.transcript);
        const nTx = normVmTx(rtx);
        if (!nTx) return false;
        if (hasVmKey(vmDeletedSeen, rcid, rnum, nTx)) return true;
        return vmTombHit(rcid || rnum || '', rtx) || !!(rcid && rnum && vmTombHit(rnum, rtx));
    };

    const statusLabel = r => {
        if (/voicemail/i.test(r.state)) return '📼 voicemail';
        if (/miss|declin|no_answer/i.test(r.state)) return r.state === 'no_answer' ? '↗ no answer' : '↙ missed';
        if (r.state === 'blocked') return '🚫 blocked';
        if (r.state === 'hotline') return '☎ hotline';
        if (r.state === 'outgoing' || r.direction === 'out') return '↗ outgoing';
        return '↙ incoming';
    };
    const recentRows = recentList.map(r => {
        const ch = r.cid ? charById(r.cid) : null;
        const label = ch ? dmTitle(owner, ch) : (r.name || r.number || 'Unknown');
        const miss = /miss|declin|no_answer/i.test(r.state);
        const vmPurged = /voicemail/i.test(r.state) && isRecentVmDeleted(r);
        const effTx = vmPurged ? '' : scalarStr(r.transcript);
        const effTurns = vmPurged ? [] : r.turns;
        const avaHtml = ch ? ava(ch, 'qt-li-ava') : `<div class="qt-li-ava"><b>${esc(label.charAt(0).toUpperCase() || '#')}</b></div>`;
        const dialAttr = snoopActive ? '' : (r.cid
            ? `data-act="dial" data-cid="${esc(r.cid)}" data-name="${esc(label)}" data-ava="${esc(safeImgSrc(avatarUrl(ch)))}"`
            : (r.number ? `data-act="keypad-dial" data-number="${esc(r.number)}" data-name="${esc(label)}"` : ''));
        const hasDetail = !!(effTx || effTurns.length || canMut);
        const turnsHtml = effTurns.length
            ? effTurns.map(t => `<div class="qp-turn"><b>${esc(t.by === owner.id ? 'You' : (t.by === r.cid && ch ? label : scalarStr(t.by)))}:</b> ${esc(scalarStr(t.text))}</div>`).join('')
            : (effTx ? `<div class="qp-tx">“${esc(effTx)}”</div>` : '<div class="qp-tx is-mute">No transcript recorded.</div>');
        const actBtns = canMut ? `<div class="qx-btnrow qp-acts">
          ${r.cid ? `<button type="button" class="qx-mini-btn" data-act="call-live-start" data-cid="${esc(r.cid)}" data-name="${esc(label)}" data-ava="${esc(safeImgSrc(avatarUrl(ch)))}">✨ Live AI call</button>` : ''}
          ${(r.cid || r.number) ? `<button type="button" class="qx-mini-btn" data-act="qp-vm-open" data-cid="${esc(r.cid)}" data-number="${esc(r.number)}" data-name="${esc(label)}">📼 Leave voicemail</button>` : ''}
          ${r.cid ? `<button type="button" class="qx-mini-btn" data-act="qp-txt-open" data-cid="${esc(r.cid)}" data-name="${esc(label)}">💬 Reply with text</button>` : ''}
          ${(!r.cid && r.number && !r.hotlineId) ? `<button type="button" class="qx-mini-btn" data-act="save-unknown" data-number="${esc(r.number)}">＋ Save number</button>` : ''}
        </div>` : '';
        return `<div class="qp-item" data-qp-row data-missed="${miss ? 1 : 0}"><div class="qp-row"${hasDetail ? ' data-act="qp-expand"' : ''}>${avaHtml}<div class="qp-rmain"><span class="${miss ? 'is-miss' : ''}">${esc(label)}</span><small>${esc(statusLabel(r))}${r.displayTime ? ' · ' + esc(r.displayTime) : ''}${(effTx || effTurns.length) ? ' · ▸' : ''}</small></div>${dialAttr ? `<button type="button" class="qp-call" ${dialAttr} aria-label="Call ${esc(label)}">📞</button>` : ''}</div>${hasDetail ? `<div class="qp-detail">${turnsHtml}${actBtns}</div>` : ''}</div>`;
    }).join('');

    for (const r of recentList) {
        if (!/voicemail/i.test(r.state)) continue;
        if (isRecentVmDeleted(r)) continue;
        const rid = scalarStr(r.id);
        const id = `ev_${rid}`;
        const rcid = scalarStr(r.cid).trim();
        const rnum = scalarStr(r.number).trim();
        const rtx = scalarStr(r.transcript);
        const nTx = normVmTx(rtx);
        if (hasVmKey(vmSeen, rcid, rnum, nTx)) continue;
        addVmKeys(vmSeen, rcid, rnum, nTx);
        vms.push({ id, stored: false, cid: rcid, label: rcid ? dmTitle(owner, charById(rcid)) : (scalarStr(r.name) || 'Unknown'), number: rnum, transcript: rtx, durationSec: Math.max(3, Math.round((rtx || '…').split(/\s+/).length / 2.2)), read: isScopedOn(readMap, 'voicemail', id), time: scalarStr(r.displayTime) });
    }
    const vmRows = vms.map(v => {
        const ch = v.cid ? charById(v.cid) : null;
        return `<div class="qp-vm${v.read ? '' : ' is-unread'}" data-vm-id="${esc(v.id)}">
          <div class="qp-row">${ch ? ava(ch, 'qt-li-ava') : '<div class="qt-li-ava">📼</div>'}<div class="qp-rmain"><span>${esc(v.label)}</span><small>📼 ${esc(v.time || 'Voicemail')}${v.read ? '' : ' · Unread'}</small></div>${(v.cid && !snoopActive) ? `<button type="button" class="qp-call" data-act="dial" data-cid="${esc(v.cid)}" data-name="${esc(v.label)}" data-ava="${esc(safeImgSrc(avatarUrl(ch)))}" aria-label="Call ${esc(v.label)}">📞</button>` : ''}</div>
          ${v.transcript ? renderVoiceBubble({ id: v.id, durationSec: v.durationSec, transcript: v.transcript }) : '<div class="qp-tx is-mute">No transcript available.</div>'}
          ${canMut ? `<div class="qx-btnrow qp-acts"><button type="button" class="qx-mini-btn" data-act="vm-read" data-id="${esc(v.id)}" data-read="${v.read ? 1 : 0}">${v.read ? 'Mark unread' : 'Mark read'}</button>${v.cid ? `<button type="button" class="qx-mini-btn" data-act="qp-txt-open" data-cid="${esc(v.cid)}" data-name="${esc(v.label)}">Reply with text</button>` : ''}${v.stored ? `<button type="button" class="qx-mini-btn is-danger" data-act="vm-delete" data-id="${esc(v.id)}">Delete</button>` : ''}</div>` : ''}
        </div>`;
    }).join('');

    const people = contactsLocked ? [] : (Array.isArray(contacts) ? contacts : []).filter(x => isPlain(x) && isPlain(x.c));
    const favPeople = [
        ...people.filter(x => x.fav).map(x => ({ cid: x.c.id, name: String(x.name || x.c.handle || x.c.name || x.c.id || 'Contact'), sub: x.number || x.rel || x.c.name, number: x.number || '', ch: x.c })),
        ...custom.filter(cc => cc.fav).map(cc => ({ cid: '', name: customName(cc), sub: cc.number || cc.email || 'Saved contact', number: cc.number || '', ch: null })),
    ];
    const directory = [
        ...people.filter(x => x.number && !isHiddenPerson(x.c)).map(x => ({ norm: normalizePhoneNumber(x.number), number: x.number, label: String(x.name || x.c.name || ''), cid: x.c.id, kind: 'contact' })),
        ...custom.filter(cc => cc.number).map(cc => ({ norm: normalizePhoneNumber(cc.number), number: cc.number, label: customName(cc), cid: '', kind: 'custom' })),
        ...hotlines.map(h => ({ norm: h.normNumber, number: h.number, label: h.label, cid: '', kind: 'hotline' })),
    ].filter(d => d.norm);
    const phoneConRows = [
        ...people.map(x => { const nm = String(x.name || x.c.handle || x.c.name || x.c.id || 'Contact'); return `<div class="qp-row" data-fitem>${ava(x.c, 'qt-li-ava')}<div class="qp-rmain"><span>${esc(nm)}</span><small>${esc([x.number, x.rel || x.c.name].filter(Boolean).join(' · '))}</small></div>${canMut ? `<button type="button" class="qx-mini-btn" data-act="call-live-start" data-cid="${esc(x.c.id)}" data-name="${esc(nm)}" data-ava="${esc(safeImgSrc(avatarUrl(x.c)))}" title="Start multi-turn AI call">✨ AI</button>` : ''}${snoopActive ? '' : `<button type="button" class="qp-call" data-act="dial" data-cid="${esc(x.c.id)}" data-name="${esc(nm)}" data-ava="${esc(safeImgSrc(avatarUrl(x.c)))}" aria-label="Call ${esc(nm)}">📞</button>`}</div>`; }),
        ...custom.map(cc => { const nm = customName(cc); const L = nm.trim().charAt(0).toUpperCase() || '#'; return `<div class="qp-row" data-fitem><div class="qt-li-ava"><b>${esc(L)}</b></div><div class="qp-rmain"><span>${esc(nm)}</span><small>${esc([cc.number, cc.role || cc.email || 'Saved contact'].filter(Boolean).join(' · '))}</small></div>${(cc.number && !snoopActive) ? `<button type="button" class="qp-call" data-act="keypad-dial" data-number="${esc(cc.number)}" data-name="${esc(nm)}" aria-label="Call ${esc(nm)}">📞</button>` : ''}</div>`; }),
    ];

    const quickBox = canMut ? `<div class="qp-quick" data-qp-quick hidden>
      <div class="qx-row-between"><b data-qp-qtitle></b><button type="button" class="qx-icbtn" data-act="qp-quick-close" aria-label="Close">✕</button></div>
      <textarea class="qx-in" rows="2" maxlength="1000" data-qp-qtext placeholder="Write your message…"></textarea>
      <button type="button" class="qa-btn" data-act="qp-quick-send">Send</button>
    </div>` : '';

    const body = `<div class="qa">
      <div class="qa-tabs" style="padding-top:8px">
        <span class="qa-tab is-on" data-tab="${esc(A)}-rec">${esc(T('phone', 'recents', 'Recents'))}</span>
        <span class="qa-tab" data-tab="${esc(A)}-fav">★${favPeople.length ? ' ' + favPeople.length : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-con">${esc(appLabel('contacts', 'Contacts'))}</span>
        <span class="qa-tab" data-tab="${esc(A)}-pad">${esc(T('phone', 'keypad', 'Keypad'))}</span>
        <span class="qa-tab" data-tab="${esc(A)}-vm">${esc(T('phone', 'voicemail', 'Voicemail'))}${vms.length ? ' · ' + vms.length : ''}</span>
      </div>
      ${renderBurnerPicker(ctx, owner, 'phone')}
      ${quickBox}
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-rec">
        <div class="qa-tabs qp-subtabs"><span class="qa-tab is-on" data-qp-filter="all">All</span><span class="qa-tab" data-qp-filter="missed">Missed</span></div>
        ${recentRows || hint('No recent calls.')}
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-fav">
        ${favPeople.map(f => `<div class="qp-row">${f.ch ? ava(f.ch, 'qt-li-ava') : `<div class="qt-li-ava"><b>${esc(String(f.name || '#').trim().charAt(0).toUpperCase() || '#')}</b></div>`}<div class="qp-rmain"><span>${esc(f.name)}</span><small>${esc(f.sub)}</small></div>${snoopActive ? '' : (f.cid ? `<button type="button" class="qp-call" data-act="dial" data-cid="${esc(f.cid)}" data-name="${esc(f.name)}" data-ava="${esc(safeImgSrc(avatarUrl(f.ch)))}" aria-label="Call ${esc(f.name)}">📞</button>` : (f.number ? `<button type="button" class="qp-call" data-act="keypad-dial" data-number="${esc(f.number)}" data-name="${esc(f.name)}" aria-label="Call ${esc(f.name)}">📞</button>` : ''))}</div>`).join('') || hint('No favorites yet. Star a contact to pin them here.')}
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-con">
        ${phoneConRows.length > 4 ? search('Search') : ''}
        ${phoneConRows.join('') || hint('No contacts.')}
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-vm">${vmRows || hint('No voicemail.')}</div>
      <div class="qa-tabpane" data-pane="${esc(A)}-pad" data-qp-dir="${safeJsonAttr(directory)}">
        <div class="qp-num" data-num></div>
        <div class="qp-match" data-qp-match></div>
        <div class="qp-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '*', 0, '#'].map(k => `<button type="button" class="qp-key" data-act="key" data-k="${k}">${k}</button>`).join('')}</div>
        <div class="qp-pad-bar">
          <button type="button" class="qp-aux" data-act="key" data-k="+" aria-label="Plus">+</button>
          <button type="button" class="qt-btn qt-btn--green qp-dialbtn"${snoopActive ? ' disabled' : ' data-act="keypad-dial" data-busy-kind="call"'} aria-label="Dial">✆</button>
          <button type="button" class="qp-aux" data-act="key-back" aria-label="Backspace">⌫</button>
        </div>
        ${canMut ? '<div class="qp-save-wrap"><button type="button" class="qx-mini-btn" data-act="keypad-save" hidden>＋ Save number</button></div>' : ''}
        ${hotlines.length ? `<div class="qp-hotlines"><div class="qx-sublbl">Directory &amp; hotlines</div>${hotlines.map(h => snoopActive ? `<div class="qp-hl"><span>${esc(h.label)}${h.category ? ` <small>${esc(h.category)}</small>` : ''}</span><b>${esc(h.number)}</b></div>` : `<button type="button" class="qp-hl" data-act="keypad-dial" data-number="${esc(h.number)}" data-name="${esc(h.label)}"><span>${esc(h.label)}${h.category ? ` <small>${esc(h.category)}</small>` : ''}</span><b>${esc(h.number)}</b></button>`).join('')}</div>` : ''}
      </div>
    </div>`;
    return wrap(body);
}

export function renderCallScreen({ ringCall, activeCall, owner, dmTitle, avatarUrl, passLocked, interactive = false }) {
    const ringAttr = (!passLocked && isPlain(ringCall) && isPlain(ringCall.other))
        ? ` data-autoring="1" data-cid="${esc(ringCall.other.id || '')}" data-name="${esc(dmTitle(owner, ringCall.other))}" data-ava="${esc(safeImgSrc(avatarUrl(ringCall.other)))}" data-transcript="${esc(ringCall.transcript || '')}"`
        : '';
    const liveAttr = (interactive && !passLocked && isPlain(activeCall) && activeCall.callId)
        ? ` data-active-call="${safeJsonAttr({ callId: activeCall.callId, cid: activeCall.cid, name: activeCall.name, turns: (Array.isArray(activeCall.turns) ? activeCall.turns : []).filter(isPlain), maxTurns: activeCall.maxTurns || MAX_LIVE_CALL_TURNS })}"`
        : '';
    return `<div class="qt-callscreen" data-state="off"${ringAttr}${liveAttr}>
      <div class="qt-cs-top"><div class="qt-cs-ava"><b></b><img alt="" data-fallback-vis="1"></div><div class="qt-cs-name"></div><div class="qt-cs-status"></div><div class="qt-cs-badge" data-cs-badge hidden>✨ AI Call · <span data-cs-turns></span></div></div>
      <div class="qt-cs-caption"></div>
      <div class="qt-cs-log" data-cs-log hidden></div>
      <div class="qt-cs-livebar" data-cs-live hidden><input class="qx-in" type="text" maxlength="600" data-cs-input placeholder="Say something…"><button type="button" class="qa-btn" data-act="call-live-send" data-busy-kind="call">Send</button></div>
      <div class="qt-cs-extra" data-cs-extra hidden>
        <button type="button" class="qa-btn" data-act="call-with-ai" data-busy-kind="call" hidden>✨ Call with AI</button>
        <button type="button" class="qa-btn is-ghost" data-act="cs-vm" hidden>📼 Leave voicemail</button>
        <button type="button" class="qa-btn is-ghost" data-act="cs-txt" hidden>💬 Reply with text</button>
        <button type="button" class="qa-btn is-ghost" data-act="cs-close">Close</button>
      </div>
      <div class="qt-cs-btns"><button type="button" class="qt-btn qt-btn--red" data-act="decline">✕<small>Decline</small></button><button type="button" class="qt-btn qt-btn--green" data-act="answer">✆<small>Accept</small></button><button type="button" class="qt-btn qt-btn--red qt-cs-hang" data-act="hangup">✕<small>End</small></button></div></div>`;
}

/* ------------------------------------------------------------------ Mail */

export function renderMailApp(env) {
    const { app, ctx, story, owner, extraFeeds, allApps, items, fresh, wrap, detailScreen, search, hint, T, ava, getCharPublic, asObj, photoUrl, isNeverFor, canSee, contacts } = env;
    const A = app.id;
    const snoopActive = (isPlain(env.snoop) && env.snoop.active === true) || (isPlain(ctx.snoop) && ctx.snoop.active === true);
    const canMut = !!(ctx.interactive && !snoopActive);
    const pageSize = pageSizeOf(ctx, story);
    const firstMail = (Array.isArray(allApps) ? allApps : []).find(a => isPlain(a) && (a.type === 'mail' || a.id === 'mail'));
    const isPrimaryMail = !firstMail || firstMail.id === A || A === 'mail';
    const mm = (isPrimaryMail && isPlain(ctx.mailModel)) ? ctx.mailModel : null;
    const hasExtraMail = !!(extraFeeds && hasOwn(extraFeeds, A) && Array.isArray(extraFeeds[A]) && extraFeeds[A].length);
    const inter = isPlain(ctx.interactions) ? ctx.interactions : null;
    const readMap = (inter && isPlain(inter.read)) ? inter.read : {};
    const mailMeta = (inter && isPlain(inter.mail) && isPlain(inter.mail.meta)) ? inter.mail.meta : {};
    const pSets = photoStateSets(ctx, { includeAlbums: true });
    const canUseImg = ref => {
        if (typeof ref !== 'string') return false;
        const s = ref.trim();
        if (!s) return false;
        const lk = s.toLowerCase();
        if (pSets.purgedSet.has(lk) || pSets.hidSet.has(lk) || pSets.delSet.has(lk)) return false;
        if (typeof isNeverFor === 'function' && isNeverFor(s, owner.id)) return false;
        if (typeof canSee === 'function' && !canSee(s, owner.id)) return false;
        return true;
    };
    const sanitizeAtts = atts => {
        const out = [];
        for (const a of Array.isArray(atts) ? atts.slice(0, 8) : []) {
            if (!isPlain(a)) continue;
            const rawImg = typeof a.img === 'string' ? a.img.trim() : '';
            const cleanImg = (rawImg && canUseImg(rawImg)) ? safeShareImg(rawImg) : '';
            const url = safeDisplayUrl(a.url || '').slice(0, 240);
            const snippet = String(a.snippet || '').slice(0, 200);
            const kind = ['image', 'link', 'note', 'file', 'share'].includes(a.kind) ? a.kind : (rawImg ? 'image' : 'file');
            if (rawImg && !cleanImg && kind === 'image' && !url && !snippet) continue;
            let name = String(a.name || a.title || cleanImg || 'Attachment').slice(0, 100);
            if (rawImg && !cleanImg && (name === rawImg || name === rawImg.slice(0, 100))) name = 'Attachment';
            out.push({ kind, name, img: cleanImg, url, snippet });
        }
        return out;
    };
    const byId = new Map();
    if (mm && Array.isArray(mm.items)) {
        for (const it of mm.items) if (isPlain(it) && it.id) byId.set(String(it.id), it);
    }
    const ms = (Array.isArray(items) ? items : []).map((raw, i) => {
        if (!isValidFeedRaw(raw)) return null;
        if (isPlain(raw) && isHiddenItem(raw, { checkLocked: true, checkDeleted: true, ownerId: owner.id })) return null;
        const rawId = isPlain(raw) ? stableItemId('mail', raw) : '';
        const o = asObj(raw, ['subject', 'body']);
        const id = rawId || stableItemId('mail', o);
        const mod = byId.get(id) || null;
        if (mm && Array.isArray(mm.items) && hasExtraMail && i >= fresh && isPlain(raw) && !mod) return null;
        const meta = hasOwn(mailMeta, id) && isPlain(mailMeta[id]) ? mailMeta[id] : {};
        const hasPersisted = !!(mm || inter);
        const read = mod ? !!mod.read : (hasPersisted ? isScopedOn(readMap, 'mail', id) : i >= fresh);
        const rawImg = (mod ? mod.img : o.img) || '';
        const img = (rawImg && canUseImg(rawImg)) ? safeShareImg(rawImg) : '';
        const rawAtts = Array.isArray(mod && mod.attachments) ? mod.attachments : (Array.isArray(o.attachments) ? o.attachments : []);
        const isAnon = o.anon === true || o.burner === true || !!(mod && (mod.anon === true || mod.burner === true));
        const from = scalarStr(mod && mod.from).trim() || scalarStr(o.from).trim() || scalarStr(o.by).trim() || (isAnon ? 'anon' : 'notification');
        const fromId = isAnon ? '' : (scalarStr(mod && mod.fromId).trim() || scalarStr(o.fromId).trim() || slugId(scalarStr(o.by)));
        return {
            idx: i, id,
            anon: isAnon,
            from,
            fromId,
            subject: (mod && mod.subject) || o.subject || o.title || '(no subject)',
            body: (mod && mod.body != null) ? mod.body : (o.body || o.text || ''),
            kind: (mod && mod.kind) || o.kind || o.tag || 'mail',
            img,
            attachments: sanitizeAtts(rawAtts),
            read,
            starred: mod ? !!mod.starred : !!meta.starred,
            folder: (mod && mod.folder) || meta.folder || 'inbox',
            subscription: (mod && isPlain(mod.subscription)) ? mod.subscription : null,
            stamp: (mod && mod.stamp) || stampOf(o, story.clock),
        };
    }).filter(Boolean);
    const drafts = (Array.isArray(mm && mm.drafts) ? mm.drafts : (Array.isArray(inter && inter.mail && inter.mail.drafts) ? inter.mail.drafts : [])).filter(isPlain).slice().reverse();
    const sent = (Array.isArray(mm && mm.sent) ? mm.sent : (Array.isArray(inter && inter.mail && inter.mail.sent) ? inter.mail.sent : [])).filter(isPlain).slice().reverse();
    const unreadCount = ms.filter(m => m.folder === 'inbox' && !m.read).length;

    const renderAtts = (img, atts, senderId, isAnon = false) => {
        const parts = [];
        const imgOwner = isAnon ? '' : (senderId || owner.id);
        if (img && canUseImg(img)) {
            const u = safeImgSrc(photoUrl(img, imgOwner));
            if (u) parts.push(`<img class="qm-img" src="${esc(u)}" alt="Attachment" data-fallback-hide="1" data-act="view" data-src="${esc(u)}" data-photo-id="${esc(img)}" data-cap="${esc(img)}">`);
        }
        for (const a of sanitizeAtts(atts)) {
            const aImg = a.img ? safeImgSrc(photoUrl(a.img, imgOwner)) : '';
            const aUrl = a.url;
            parts.push(`<div class="qm-att"${aImg ? ` data-act="view" data-src="${esc(aImg)}" data-photo-id="${esc(a.img)}" data-cap="${esc(a.name || '')}"` : ''}>${aImg ? `<img src="${esc(aImg)}" alt="" data-fallback-hide="1">` : '<span>📎</span>'}<div><b>${esc(a.name || 'Attachment')}</b>${a.snippet ? `<small>${esc(a.snippet)}</small>` : ''}${aUrl ? `<small>${esc(aUrl)}</small>` : ''}</div></div>`);
        }
        return parts.length ? `<div class="qm-atts">${parts.join('')}</div>` : '';
    };

    const rowHtml = (m, pos) => {
        const c = m.anon ? null : getCharPublic(m.from);
        const senderName = m.anon ? (m.from || 'anon') : (c.name || m.from);
        const senderAva = m.anon ? anonAvaHtml(senderName, 'qt-li-ava') : ava(c, 'qt-li-ava');
        const hasAtt = !!(m.img || (m.attachments && m.attachments.length));
        return `<div class="qa-item qm-row${m.read ? '' : ' is-unread'}" data-fitem${pageAttr(pos, pageSize)} data-mail-id="${esc(m.id)}" data-go="${esc(A)}-${m.idx}">${senderAva}<div class="qa-main"><div class="qa-title"><b>${esc(senderName)}</b>${hasAtt ? ' 📎' : ''}</div><div class="qa-sub">${esc(m.subject)}</div><div class="qa-snip">${esc(String(m.body || '').slice(0, 90))}</div></div><div class="qm-side"><small class="qa-sub">${esc(m.stamp)}</small>${canMut ? `<button type="button" class="qx-icbtn qm-star${m.starred ? ' is-on' : ''}" data-act="mail-star" data-id="${esc(m.id)}" aria-label="Star" aria-pressed="${m.starred ? 'true' : 'false'}">${m.starred ? '★' : '☆'}</button>` : ''}</div></div>`;
    };
    const folderPane = (key, list, emptyMsg, isOn = false) => `<div class="qa-tabpane${isOn ? ' is-on' : ''}" data-pane="${esc(A)}-${key}" data-page-scope>${list.length > 3 ? search('Search mail') : ''}<div class="qa-list">${list.length ? list.map(rowHtml).join('') : hint(esc(emptyMsg))}</div>${renderLoadMore(list.length, pageSize)}</div>`;

    const inbox = ms.filter(m => m.folder === 'inbox');
    const starred = ms.filter(m => m.starred && m.folder !== 'trash');
    const newsletters = ms.filter(m => m.folder !== 'trash' && (m.subscription || m.kind === 'newsletter'));
    const nlTerm = T('mail', 'newsletters', 'Newsletters');
    const archive = ms.filter(m => m.folder === 'archive');
    const spam = ms.filter(m => m.folder === 'spam');
    const trash = ms.filter(m => m.folder === 'trash');

    const body = `<div class="qa">
      <div class="qa-hero qx-hero-row"><div><h2>${esc(app.label)}</h2><small>${inbox.length} messages${unreadCount ? ` · ${unreadCount} unread` : ''}</small></div>${canMut ? `<div class="qx-hero-acts"><button type="button" class="qx-icbtn" data-act="refreshfeed" data-app="${esc(A)}" data-kind="mail" data-busy-kind="refreshfeed" title="Refresh" aria-label="Refresh">↻</button><button type="button" class="qx-mini-btn is-accent" data-act="mail-compose" data-app="${esc(A)}">✎ Compose</button></div>` : ''}</div>
      <div class="qa-tabs">
        <span class="qa-tab is-on" data-tab="${esc(A)}-in">${esc(T('mail', 'inbox', 'Inbox'))}${unreadCount ? ` · ${unreadCount}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-star">Starred${starred.length ? ` · ${starred.length}` : ''}</span>
        ${newsletters.length ? `<span class="qa-tab" data-tab="${esc(A)}-nl">${esc(nlTerm)} · ${newsletters.length}</span>` : ''}
        <span class="qa-tab" data-tab="${esc(A)}-drafts">Drafts${drafts.length ? ` · ${drafts.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-sent">Sent${sent.length ? ` · ${sent.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-arch">Archive${archive.length ? ` · ${archive.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-spam">Spam${spam.length ? ` · ${spam.length}` : ''}</span>
        <span class="qa-tab" data-tab="${esc(A)}-trash">Trash${trash.length ? ` · ${trash.length}` : ''}</span>
      </div>
      ${folderPane('in', inbox, T('mail', 'empty', 'Inbox zero.'), true)}
      ${folderPane('star', starred, 'No starred mail.')}
      ${newsletters.length ? folderPane('nl', newsletters, `No ${nlTerm.toLowerCase()}.`) : ''}
      <div class="qa-tabpane" data-pane="${esc(A)}-drafts" data-page-scope><div class="qa-list">${drafts.length ? drafts.map((d, i) => { const dImg = (d.img && canUseImg(d.img)) ? safeShareImg(d.img) : ''; const dAtts = sanitizeAtts(d.attachments); const openAttr = canMut ? ` data-act="mail-compose" data-app="${esc(A)}" data-draft-id="${esc(d.id)}" data-to="${esc(d.to || '')}" data-subject="${esc(d.subject || '')}" data-body="${esc(d.body || '')}" data-reply-to="${esc(d.replyTo || '')}" data-img="${esc(dImg)}"${dAtts.length ? ` data-attachments="${safeJsonAttr(dAtts)}"` : ''}` : ''; return `<div class="qa-item qm-row"${pageAttr(i, pageSize)}${openAttr}><div class="qa-main"><div class="qa-title"><b>Draft</b>${d.to ? ` · to ${esc(d.to)}` : ''}${(dImg || dAtts.length) ? ' 📎' : ''}</div><div class="qa-sub">${esc(d.subject || '(no subject)')}</div><div class="qa-snip">${esc(String(d.body || '').slice(0, 80))}</div></div>${canMut ? `<button type="button" class="qx-icbtn is-danger" data-act="mail-del-draft" data-id="${esc(d.id)}" title="Delete draft" aria-label="Delete draft">🗑</button>` : ''}</div>`; }).join('') : hint('No drafts.')}</div>${renderLoadMore(drafts.length, pageSize)}</div>
      <div class="qa-tabpane" data-pane="${esc(A)}-sent" data-page-scope><div class="qa-list">${sent.length ? sent.map((s, i) => `<div class="qa-item qm-row"${pageAttr(i, pageSize)} data-go="${esc(A)}-s-${i}"><div class="qa-main"><div class="qa-title"><b>To: ${esc(s.toName || s.to || '—')}</b></div><div class="qa-sub">${esc(s.subject || '(no subject)')}</div><div class="qa-snip">${esc(String(s.body || '').slice(0, 80))}</div></div><small class="qa-sub">${esc(stampOf(s, story.clock))}</small></div>`).join('') : hint('No sent mail.')}</div>${renderLoadMore(sent.length, pageSize)}</div>
      ${folderPane('arch', archive, 'Archive is empty.')}
      ${folderPane('spam', spam, 'No spam.')}
      ${folderPane('trash', trash, 'Trash is empty.')}
    </div>`;

    const details = ms.map(m => {
        const c = m.anon ? null : getCharPublic(m.from);
        const senderName = m.anon ? (m.from || 'anon') : (c.name || m.from);
        const senderAva = m.anon ? anonAvaHtml(senderName, 'qt-li-ava') : ava(c, 'qt-li-ava');
        const sub = m.subscription;
        const unsubBanner = sub
            ? (sub.canUnsubscribe && canMut
                ? `<div class="qm-unsub"><span>Mailing list: <b>${esc(sub.label || nlTerm)}</b></span><button type="button" class="qx-mini-btn" data-act="mail-unsub" data-sub-id="${esc(sub.subId)}">Unsubscribe</button></div>`
                : (sub.unsubscribed ? `<div class="qm-unsub is-done"><span>Unsubscribed from ${esc(sub.label || 'mailing list')}</span></div>` : ''))
            : '';
        const sAttr = shareAttrs({ app: A, appLabel: app.label, kind: 'mail', id: m.id, title: m.subject, body: m.body, source: app.label, img: m.img });
        const reSubj = /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`;
        const replyTo = m.anon ? m.from : (m.fromId || m.from);
        const acts = canMut ? `<div class="qx-btnrow">
          <button type="button" class="qa-btn" data-act="mail-compose" data-app="${esc(A)}" data-to="${esc(replyTo)}" data-subject="${esc(reSubj)}" data-reply-to="${esc(m.id)}">↩ Reply</button>
          <button type="button" class="qa-btn is-ghost" ${sAttr}>↗ ${esc(T('mail', 'forward', 'Forward'))}</button>
          <button type="button" class="qa-btn is-ghost${m.starred ? ' is-on' : ''}" data-act="mail-star" data-id="${esc(m.id)}" aria-pressed="${m.starred ? 'true' : 'false'}">${m.starred ? '★ Starred' : '☆ Star'}</button>
          <button type="button" class="qa-btn is-ghost" data-act="mail-read" data-id="${esc(m.id)}" data-read="${m.read ? 1 : 0}">${m.read ? 'Mark unread' : 'Mark read'}</button>
          ${m.folder !== 'inbox' ? `<button type="button" class="qa-btn is-ghost" data-act="mail-move" data-id="${esc(m.id)}" data-folder="inbox">Inbox</button>` : ''}
          ${m.folder !== 'archive' ? `<button type="button" class="qa-btn is-ghost" data-act="mail-move" data-id="${esc(m.id)}" data-folder="archive">Archive</button>` : ''}
          ${m.folder !== 'spam' ? `<button type="button" class="qa-btn is-ghost" data-act="mail-move" data-id="${esc(m.id)}" data-folder="spam">Spam</button>` : ''}
          ${m.folder !== 'trash' ? `<button type="button" class="qa-btn is-ghost is-danger" data-act="mail-move" data-id="${esc(m.id)}" data-folder="trash">Trash</button>` : ''}
        </div>` : `<button type="button" class="qa-btn is-ghost" ${sAttr}>↗ ${esc(T('mail', 'forward', 'Forward'))}</button>`;
        return detailScreen(`${A}-${m.idx}`, app.label, `<div class="qa-detail" data-mail-detail="${esc(m.id)}" data-mail-read="${m.read ? 1 : 0}">${unsubBanner}<h3>${esc(m.subject)}</h3><div class="qm-from">${senderAva}<div><b>${esc(senderName)}</b><div class="qa-sub">to ${esc(owner.handle)}${m.stamp ? ' · ' + esc(m.stamp) : ''}</div></div></div><div class="qa-body">${esc(m.body || '')}</div>${renderAtts(m.img, m.attachments, m.fromId, m.anon)}${acts}</div>`);
    }).join('');

    const sentDetails = sent.map((s, i) => {
        const sImg = (s.img && canUseImg(s.img)) ? safeShareImg(s.img) : '';
        const sAttr = shareAttrs({ app: A, appLabel: app.label, kind: 'mail', id: s.id, title: s.subject, body: s.body, source: app.label, img: sImg });
        return detailScreen(`${A}-s-${i}`, 'Sent', `<div class="qa-detail"><h3>${esc(s.subject || '(no subject)')}</h3><div class="qa-sub">To: ${esc(s.toName || s.to || '—')}${stampOf(s, story.clock) ? ' · ' + esc(stampOf(s, story.clock)) : ''}</div><div class="qa-body">${esc(s.body || '')}</div>${renderAtts(sImg, s.attachments, owner.id)}<div class="qx-btnrow">${canMut ? `<button type="button" class="qa-btn" data-act="mail-ai-reply" data-id="${esc(s.id)}" data-busy-kind="mail" data-busy-id="${esc(s.id)}">✨ Ask AI reply</button>` : ''}<button type="button" class="qa-btn is-ghost" ${sAttr}>↗ ${esc(T('mail', 'forward', 'Forward'))}</button></div></div>`);
    }).join('');

    const photos = canMut ? visiblePhotosFor(ctx, owner.id, isNeverFor) : [];
    const recipList = (Array.isArray(contacts) ? contacts : []).filter(x => isPlain(x) && isPlain(x.c) && !x.c.pending && !isHiddenPerson(x.c) && x.c.id !== owner.id);
    const compose = canMut ? detailScreen(`${A}-compose`, 'Compose', `<div class="qx-form" data-mail-form data-app="${esc(A)}">
      ${renderBurnerPicker(ctx, owner, 'mail')}
      <input type="hidden" data-mf="draftId" value=""><input type="hidden" data-mf="replyTo" value=""><input type="hidden" data-mf="attachments" value="">
      <label class="qx-lbl">To<input class="qx-in" type="text" maxlength="120" data-mf="to" placeholder="Name, handle, or email"></label>
      ${recipList.length ? `<div class="qb-chiprow qm-recips">${recipList.slice(0, 8).map(x => `<span data-act="mail-pick-to" data-to="${esc(x.c.id)}">${esc(x.name)}</span>`).join('')}</div>` : ''}
      <label class="qx-lbl">Subject<input class="qx-in" type="text" maxlength="160" data-mf="subject" placeholder="Subject"></label>
      <label class="qx-lbl">Message<textarea class="qx-in" rows="6" maxlength="6000" data-mf="body" placeholder="Write your email…"></textarea></label>
      ${photos.length ? `<label class="qx-lbl">Attach photo<select class="qx-in" data-mf="img">${photoOptionsHtml(photos)}</select></label>` : '<input type="hidden" data-mf="img" value="">'}
      <div class="qm-draft-atts" data-mail-atts hidden></div>
      <div class="qx-btnrow">
        <button type="button" class="qa-btn" data-act="mail-send" data-ai="0" data-busy-kind="mail">Send</button>
        <button type="button" class="qa-btn is-ghost" data-act="mail-send" data-ai="1" data-busy-kind="mail" title="Send email and request an AI-written reply">✨ Send &amp; Ask AI reply</button>
        <button type="button" class="qa-btn is-ghost" data-act="mail-save-draft">Save draft</button>
      </div>
    </div>`) : '';

    return wrap(body, details + sentDetails + compose);
}

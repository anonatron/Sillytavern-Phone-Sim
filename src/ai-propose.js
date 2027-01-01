// Shared AI proposal contract: source picking & collection, zero-call token estimates,
// typed editable proposal items (no raw JSON), bounded text diff, grapheme-safe slicing,
// epoch-guarded undo stack, API-mix & budget presets, and theme/opt-in-app extension hooks.

import { parseJsonLoose, redactSecrets } from './ai.js';
import { cloneSanitized } from './asset-manifest.js';
import * as BUD from './budget.js';
import * as EPI from './epistemic.js';
import * as NAMES from './names.js';
import { TIER_SET, SETTING_LABEL } from './style.js';
import { worldBlock, normalizeSheet } from './world.js';
import { normalizeWorldDesign } from './world-design.js';
import { ruleSummary } from './rules.js';
import { triggerText } from './events.js';
import { arcStatus, arcLinkedMysteries } from './arcs.js';
import { parseBunnyBlocks, extractEntryBunnyTags, mergeBunnyTags, matchBunnyTagKeys, stripUnsafeTagBlocks, findBunnyBlocks } from './integrations.js';
import { containsArcPremise, isBadKey } from './phone-interactions.js';

const VALID_PROFILE_KINDS = new Set(['character', 'npc', 'entity', 'mystery']);
const kindOf = c => (c && VALID_PROFILE_KINDS.has(c.kind) ? c.kind : 'character');
export const SPOILER_TAG_RE = /^<(?:SECRET|SPOILER|HIDDEN|TWIST|TRUE_NAME|REAL_NAME)[A-Z0-9_-]*\s*:/i;
const SPOILER_TAG_GLOBAL_RE = /<(?:SECRET|SPOILER|HIDDEN|TWIST|TRUE_NAME|REAL_NAME)[A-Z0-9_-]*\s*:[^<>\r\n]*>/gi;

/** Remove `<SECRET:...>` / `<SPOILER:...>` / `<HIDDEN:...>` / `<TWIST:...>` / `<TRUE_NAME:...>` / `<REAL_NAME:...>` tokens. */
export function stripSpoilerTags(text) {
    const s = typeof text === 'string' ? text : '';
    if (!s || !s.includes('<')) return s;
    SPOILER_TAG_GLOBAL_RE.lastIndex = 0;
    if (!SPOILER_TAG_GLOBAL_RE.test(s)) return s;
    return s
        .replace(SPOILER_TAG_GLOBAL_RE, '')
        .replace(/[ \t]*,[ \t]*(?:,[ \t]*)+/g, ', ')
        .replace(/(:)[ \t]*,[ \t]*/g, '$1 ')
        .replace(/^[ \t]*[,;]+[ \t]*|[ \t]*[,;]+[ \t]*$/gm, '')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
}

function cleanBunnyBlockForLore(block, allowSecrets) {
    if (allowSecrets) return block.block.trim();
    const cleanedBody = stripSpoilerTags(block.body);
    if (!/<[^<>\r\n]+>/.test(cleanedBody)) return '';
    const openEnd = block.block.indexOf('>');
    const closeStart = block.block.lastIndexOf('<');
    if (openEnd < 0 || closeStart <= openEnd) return '';
    return `${block.block.slice(0, openEnd + 1)}${cleanedBody}${block.block.slice(closeStart)}`.trim();
}

/** Slice a lore entry to `maxLen` while preserving a trailing closed `<BunnymoTags>` block (linear time). */
export function slicePreservingBunnyTags(text, maxLen, { allowSecrets = false } = {}) {
    const raw = String(text || '');
    if (maxLen <= 0) return '';
    const s = stripUnsafeTagBlocks(raw);
    const blocks = findBunnyBlocks(s);
    if (s.length <= maxLen) {
        if (allowSecrets || !blocks.length) return s;
        let out = '';
        let pos = 0;
        for (const bl of blocks) {
            out += s.slice(pos, bl.index) + cleanBunnyBlockForLore(bl, false);
            pos = bl.end;
        }
        out += s.slice(pos);
        return out;
    }
    const last = blocks.length ? blocks[blocks.length - 1] : null;
    if (!last || last.end <= maxLen) {
        if (allowSecrets || !blocks.length) return BUD.sliceSafeHead(s, maxLen);
        let out = '';
        let pos = 0;
        for (const bl of blocks) {
            out += s.slice(pos, bl.index) + cleanBunnyBlockForLore(bl, false);
            pos = bl.end;
        }
        out += s.slice(pos);
        return BUD.sliceSafeHead(out, maxLen);
    }
    const tagBlock = cleanBunnyBlockForLore(last, allowSecrets);
    let before = s.slice(0, last.index).trimEnd();
    if (!allowSecrets && blocks.length > 1) {
        let out = '';
        let pos = 0;
        for (let i = 0; i < blocks.length - 1; i++) {
            out += before.slice(pos, blocks[i].index) + cleanBunnyBlockForLore(blocks[i], false);
            pos = blocks[i].end;
        }
        before = (out + before.slice(pos)).trimEnd();
    }
    if (!tagBlock) return BUD.sliceSafeHead(before, maxLen);
    if (tagBlock.length >= maxLen) return BUD.sliceSafeHead(tagBlock, maxLen);
    const headBudget = maxLen - tagBlock.length - 1;
    const head = BUD.sliceSafeHead(before, headBudget).trimEnd();
    return head ? `${head}\n${tagBlock}` : tagBlock;
}

export const BAD_KEYS = Object.freeze(new Set(['__proto__', 'constructor', 'prototype']));
const SECRET_SETTING_KEY_RE = /^(?:custom[_-]?key|api[_-]?key|custom[_-]?url|custom[_-]?include[_-]?headers|password|passwd|access[_-]?token|auth[_-]?token|refresh[_-]?token|client[_-]?secret|secret[_-]?key|private[_-]?key|key)$/i;
const CRED_LINE_RE = /(["']?)\b(password|passwd|x-api-key|api[_-]?key|proxy-authorization|authorization|custom[_-]?key|custom[_-]?url|custom[_-]?include[_-]?headers|access[_-]?token|auth[_-]?token|refresh[_-]?token|client[_-]?secret|secret[_-]?key|private[_-]?key)\1(\s*[:=]\s*)(?:(")((?:\\.|[^"\\])+)"|(')((?:\\.|[^'\\])+)'|(\[redacted\])|((?:(?:Bearer|Basic)\s+)?[^\s,;}"')\]\r\n]+))/gi;
const CRED_QUERY_RE = /([?&](?:key|api_key|apikey|token|access_token|refresh_token|client_secret)=)[^&\s"'<>]+/gi;
const CRED_USERINFO_RE = /(\/\/)[^/\s:@]+:[^/\s@]+@/g;
const PROSE_BEARER_RE = /\b(Bearer)\s+([A-Za-z0-9._~+/=-]{11,}[A-Za-z0-9_~+/=-])/gi;
const PROSE_BASIC_RE = /\b(Basic)\s+([A-Za-z0-9+/]{12,}={0,2})(?![A-Za-z0-9+/=-])/gi;
const CRED_TOKEN_RE = /\b(?:(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g;
const MIN_PROSE_KEY_LEN = 8;
const DUMMY_KEY_RE = /^(?:placeholder|not-needed|no-api-key|changeme|undefined)$/i;
const HIDDEN_TAG_MARKER_RE = /<\/?(?:think|filter)\b[^>]*>?/gi;
const FILTER_BLOCK_RE = /<filter\b[^>]*\/>|<filter\b[^>]*>[\s\S]*?(?:<\/filter>|$)/gi;
const REDACTED_TEXT = '[Hidden — spoiler-safe]';
const CORE_UNTOGGLEABLE_TYPES = new Set(['chats', 'contacts', 'settings', 'plot']);
const SECRET_CONTAINER_ROOTS = new Set(['ai', 'vision', 'images']);

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const escRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const randId = prefix => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const loreBookOfKey = k => { const s = String(k || ''); const i = s.lastIndexOf('::'); return i > 0 ? s.slice(0, i) : s; };

function safeAssign(target, ...sources) {
    for (const src of sources) {
        if (!src || typeof src !== 'object') continue;
        for (const k of Object.keys(src)) {
            if (BAD_KEYS.has(k)) continue;
            target[k] = src[k];
        }
    }
    return target;
}

const parseOptNum = v => {
    if (v == null || typeof v === 'boolean' || typeof v === 'object' || typeof v === 'symbol') return null;
    if (typeof v === 'string' && !v.trim()) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};

export const isSafeKey = k => typeof k === 'string' && k.length > 0 && !BAD_KEYS.has(k);

export function isForbiddenSettingPath(path) {
    const parts = Array.isArray(path) ? path.map(p => String(p).trim()) : String(path || '').trim().split('.');
    if (!parts.length || parts.some(p => !p || p !== p.trim() || BAD_KEYS.has(p) || SECRET_SETTING_KEY_RE.test(p))) return true;
    if (parts.length === 1 && SECRET_CONTAINER_ROOTS.has(parts[0])) return true;
    if (parts[0] === 'ai' && parts[1] === 'tiers' && parts.length <= 3) return true;
    if (parts.length >= 2 && parts[0] === 'vision' && parts[1] === 'check') return true;
    return false;
}

function hasForbiddenNestedKey(val, parts = [], seen = new WeakSet()) {
    if (!val || typeof val !== 'object' || seen.has(val)) return false;
    seen.add(val);
    if (Array.isArray(val)) return val.some((x, i) => hasForbiddenNestedKey(x, [...parts, String(i)], seen));
    if (!isPlain(val)) return false;
    for (const [k, x] of Object.entries(val)) {
        const cp = [...parts, k];
        if (BAD_KEYS.has(k) || SECRET_SETTING_KEY_RE.test(k)) return true;
        if (cp.length >= 2 && cp[0] === 'vision' && cp[1] === 'check') return true;
        if (hasForbiddenNestedKey(x, cp, seen)) return true;
    }
    return false;
}

function stripForbiddenSettingValue(val, parts = [], seen = new WeakMap()) {
    if (!val || typeof val !== 'object') return val;
    if (seen.has(val)) return seen.get(val);
    if (Array.isArray(val)) {
        const out = [];
        seen.set(val, out);
        for (let i = 0; i < val.length; i++) out.push(stripForbiddenSettingValue(val[i], [...parts, String(i)], seen));
        return out;
    }
    if (!isPlain(val)) return val;
    const out = {};
    seen.set(val, out);
    for (const [k, x] of Object.entries(val)) {
        const cp = [...parts, k];
        if (BAD_KEYS.has(k) || SECRET_SETTING_KEY_RE.test(k)) continue;
        if (cp.length >= 2 && cp[0] === 'vision' && cp[1] === 'check') continue;
        out[k] = stripForbiddenSettingValue(x, cp, seen);
    }
    return out;
}

export const isProposalAbort = err => !!(err && (err.chatChanged || err.aborted || err.name === 'AbortError'));

const replaceCredLine = (full, q, k, sep, dq, dqVal, sq, sqVal, already) => {
    if (already || dqVal === '[redacted]' || sqVal === '[redacted]') return full;
    const vq = dq || sq || '';
    return `${q}${k}${q}${sep}${vq}[redacted]${vq}`;
};

const isBearerToken = tok => (
    /[0-9._~+/=]/.test(tok)
    || /[a-z][A-Z]/.test(tok)
    || (tok.length >= 20 && !/^[a-z]+(?:-[a-z]+)*$/.test(tok))
);
const isBasicToken = tok => /[0-9+/=]/.test(tok) || /[a-z][A-Z]/.test(tok);

/**
 * Prose-safe credential scrubber: avoids corrupting ordinary English words
 * (e.g. "basic training", "bearer of", "skill-building") or short dummy keys ("none", "x").
 */
export function scrubProseCredentials(text, settings = null) {
    let out = String(text == null ? '' : text);
    if (!out) return '';
    out = out.replace(CRED_LINE_RE, replaceCredLine);
    const secrets = new Set();
    const addKey = v => {
        const t = typeof v === 'string' ? v.trim() : '';
        if (t.length >= MIN_PROSE_KEY_LEN && !DUMMY_KEY_RE.test(t)) secrets.add(t);
    };
    const addUrl = v => {
        const t = typeof v === 'string' ? v.trim() : '';
        if (t.length < MIN_PROSE_KEY_LEN || (!t.includes('://') && !t.includes('.') && !t.includes(':'))) return;
        secrets.add(t);
        const trimmed = t.replace(/\/+$/, '');
        if (trimmed.length >= MIN_PROSE_KEY_LEN) secrets.add(trimmed);
        try {
            const u = new URL(t);
            if (u.origin && u.origin !== 'null' && u.origin.length >= MIN_PROSE_KEY_LEN) secrets.add(u.origin);
            if (u.host && u.host.length >= 6 && (u.host.includes('.') || u.host.includes(':'))) secrets.add(u.host);
        } catch (e) { /* non-URL string */ }
    };
    const scanCfg = cfg => {
        if (!cfg || typeof cfg !== 'object') return;
        for (const k of ['customKey', 'apiKey', 'custom_key', 'api_key', 'accessToken', 'authToken', 'refreshToken', 'clientSecret', 'secretKey', 'privateKey', 'password']) {
            if (hasOwn(cfg, k)) addKey(cfg[k]);
        }
        if (hasOwn(cfg, 'customUrl')) addUrl(cfg.customUrl);
        if (hasOwn(cfg, 'custom_url')) addUrl(cfg.custom_url);
    };
    if (settings && typeof settings === 'object') {
        scanCfg(settings.vision);
        scanCfg(settings.images);
        scanCfg(settings.ai);
        const tiers = settings.ai && settings.ai.tiers;
        if (tiers && typeof tiers === 'object') for (const t of Object.values(tiers)) scanCfg(t);
    }
    const ordered = [...secrets].sort((a, b) => b.length - a.length);
    for (const sec of ordered) {
        if (out.includes(sec)) out = out.split(sec).join('[redacted]');
    }
    return out
        .replace(CRED_USERINFO_RE, '$1[redacted]@')
        .replace(PROSE_BEARER_RE, (full, kw, tok) => (isBearerToken(tok) ? `${kw} [redacted]` : full))
        .replace(PROSE_BASIC_RE, (full, kw, tok) => (isBasicToken(tok) ? `${kw} [redacted]` : full))
        .replace(CRED_QUERY_RE, '$1[redacted]')
        .replace(CRED_TOKEN_RE, '[redacted]');
}

/** Strip configured API keys/URLs and common credential/password tokens from error/log text. */
export function scrubCredentials(text, settings = null) {
    const raw = String(text == null ? '' : text);
    if (!raw) return '';
    const pre = raw
        .replace(CRED_LINE_RE, replaceCredLine)
        .replace(CRED_QUERY_RE, '$1[redacted]');
    return redactSecrets(pre, settings).replace(CRED_TOKEN_RE, '[redacted]');
}

/** Replace `<think...>` and `<filter...>` tag markers with spaces so scanners inspect inner text. */
export function flattenHiddenTags(text) {
    let out = String(text == null ? '' : text);
    for (let i = 0; i < 8; i++) {
        const next = out.replace(HIDDEN_TAG_MARKER_RE, ' ');
        if (next === out) break;
        out = next;
    }
    return out;
}

/** Repeatedly strip `<think...>` and `<filter...>` blocks and any leftover/reconstructed tag markers. */
export function stripHiddenTags(text) {
    let out = String(text == null ? '' : text);
    for (let i = 0; i < 8; i++) {
        const next = EPI.stripHiddenText(out).replace(FILTER_BLOCK_RE, '');
        if (next === out) break;
        out = next;
    }
    return flattenHiddenTags(out);
}

/* ------------------------------------------------------------------ grapheme-safe slicing */

let _segmenter = undefined;
function getSegmenter() {
    if (_segmenter !== undefined) return _segmenter;
    try {
        _segmenter = (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function')
            ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
            : null;
    } catch (e) {
        _segmenter = null;
    }
    return _segmenter;
}

/** Return the first `max` user-perceived grapheme clusters of `str`. */
export function sliceGraphemes(str, max = 1) {
    const s = String(str == null ? '' : str);
    if (!s) return '';
    const rawMax = Number(max);
    if (rawMax === Infinity) return s;
    const lim = Math.floor(rawMax);
    if (!Number.isFinite(lim) || lim <= 0) return '';
    const seg = getSegmenter();
    if (seg) {
        let out = '';
        let n = 0;
        for (const part of seg.segment(s)) {
            out += part.segment;
            if (++n >= lim) break;
        }
        return out;
    }
    return Array.from(s).slice(0, lim).join('');
}

/** Count user-perceived grapheme clusters in `str`. */
export function graphemeCount(str) {
    const s = String(str == null ? '' : str);
    if (!s) return 0;
    const seg = getSegmenter();
    if (seg) {
        let n = 0;
        for (const _ of seg.segment(s)) n++;
        return n;
    }
    return Array.from(s).length;
}

/* ------------------------------------------------------------------ bounded text diff */

function tokenizeDiff(text, mode) {
    if (!text) return [];
    if (mode === 'line') return text.match(/[^\n]*\n|[^\n]+/g) || [];
    return text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]+/gu) || [];
}

/**
 * Bounded, zero-dependency line or word diff.
 * Returns `{ ops: [{ type: 'eq'|'add'|'del', text }], added, removed, truncated }`.
 */
export function computeTextDiff(before, after, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const maxChars = Math.max(64, Math.min(100000, Math.round(Number(o.maxChars) || 12000)));
    const maxTokens = Math.max(16, Math.min(1000, Math.round(Number(o.maxTokens) || 400)));
    const maxCells = Math.max(256, Math.min(250000, Math.round(Number(o.maxCells) || (maxTokens * maxTokens))));
    const preCap = maxChars * 2 + 2;
    const rawA = String(before == null ? '' : before);
    const rawB = String(after == null ? '' : after);
    let truncated = false;
    let aStr = rawA.length > preCap ? (truncated = true, BUD.sliceSafeHead(rawA, preCap)) : rawA;
    let bStr = rawB.length > preCap ? (truncated = true, BUD.sliceSafeHead(rawB, preCap)) : rawB;
    aStr = aStr.replace(/\r\n?/g, '\n');
    bStr = bStr.replace(/\r\n?/g, '\n');
    if (aStr.length > maxChars) { aStr = BUD.sliceSafeHead(aStr, maxChars); truncated = true; }
    if (bStr.length > maxChars) { bStr = BUD.sliceSafeHead(bStr, maxChars); truncated = true; }
    if (aStr === bStr) {
        return { ops: aStr ? [{ type: 'eq', text: aStr }] : [], added: 0, removed: 0, truncated };
    }
    const rawMode = o.mode === 'line' || o.mode === 'word' ? o.mode : 'auto';
    const mode = rawMode === 'auto'
        ? ((aStr.split('\n').length > 3 || bStr.split('\n').length > 3) ? 'line' : 'word')
        : rawMode;
    const a = tokenizeDiff(aStr, mode);
    const b = tokenizeDiff(bStr, mode);
    let pre = 0;
    while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
    let suf = 0;
    while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;

    const midA = a.slice(pre, a.length - suf);
    const midB = b.slice(pre, b.length - suf);
    const ops = [];
    let added = 0;
    let removed = 0;
    const pushOp = (type, text) => {
        if (!text) return;
        const last = ops[ops.length - 1];
        if (last && last.type === type) last.text += text;
        else ops.push({ type, text });
    };
    const countTok = (type, tok) => {
        if (mode === 'line' ? tok.length > 0 : /\S/.test(tok)) {
            if (type === 'add') added++;
            else if (type === 'del') removed++;
        }
    };

    if (pre > 0) pushOp('eq', a.slice(0, pre).join(''));
    const m = midA.length;
    const n = midB.length;
    if (m === 0) {
        for (const t of midB) { pushOp('add', t); countTok('add', t); }
    } else if (n === 0) {
        for (const t of midA) { pushOp('del', t); countTok('del', t); }
    } else if (m > maxTokens || n > maxTokens || m * n > maxCells) {
        truncated = true;
        for (const t of midA) countTok('del', t);
        for (const t of midB) countTok('add', t);
        pushOp('del', midA.join(''));
        pushOp('add', midB.join(''));
    } else {
        const stride = n + 1;
        const dp = new Uint32Array((m + 1) * stride);
        for (let i = m - 1; i >= 0; i--) {
            const row = i * stride;
            const nextRow = (i + 1) * stride;
            const ai = midA[i];
            for (let j = n - 1; j >= 0; j--) {
                dp[row + j] = ai === midB[j]
                    ? dp[nextRow + j + 1] + 1
                    : (dp[nextRow + j] >= dp[row + j + 1] ? dp[nextRow + j] : dp[row + j + 1]);
            }
        }
        let i = 0;
        let j = 0;
        while (i < m && j < n) {
            if (midA[i] === midB[j]) {
                pushOp('eq', midA[i]); i++; j++;
            } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
                pushOp('del', midA[i]); countTok('del', midA[i]); i++;
            } else {
                pushOp('add', midB[j]); countTok('add', midB[j]); j++;
            }
        }
        while (i < m) { pushOp('del', midA[i]); countTok('del', midA[i]); i++; }
        while (j < n) { pushOp('add', midB[j]); countTok('add', midB[j]); j++; }
    }
    if (suf > 0) pushOp('eq', a.slice(a.length - suf).join(''));
    if (added === 0 && removed === 0) {
        for (const op of ops) {
            if (op.type === 'add') added++;
            else if (op.type === 'del') removed++;
        }
    }
    return { ops, added, removed, truncated };
}

/* ------------------------------------------------------------------ host snapshot helpers */

function readHostMem(host) {
    if (!host) return null;
    if (typeof host.mem === 'function') return host.mem();
    if (host.memory && typeof host.memory === 'object') return host.memory.mem || null;
    if (host.state && host.state.memory) return host.state.memory.mem || null;
    return host.mem || null;
}

function readHostSettings(host) {
    if (!host) return {};
    if (typeof host.S === 'function') return host.S() || {};
    if (typeof host.settings === 'function') return host.settings() || {};
    return host.settings || {};
}

function readHostEpoch(host) {
    if (!host) return 0;
    if (typeof host.chatEpoch === 'function') return Number(host.chatEpoch()) || 0;
    if (host.state && host.state.chatEpoch != null) return Number(host.state.chatEpoch) || 0;
    return Number(host.chatEpoch) || 0;
}

function readHostChatId(host, m = null) {
    if (host && typeof host.chatId === 'function') return String(host.chatId() || '');
    const mm = m || readHostMem(host);
    if (mm && mm.chatId) return String(mm.chatId);
    if (host && host.memory && host.memory.chatId) return String(host.memory.chatId);
    if (host && host.state && host.state.memory && host.state.memory.chatId) return String(host.state.memory.chatId);
    return '';
}

function readHostCtx(host) {
    if (!host) return {};
    if (typeof host.ctx === 'function') return host.ctx() || {};
    return host.ctx || {};
}

function readHostUndoStack(host) {
    if (!host) return null;
    if (host.undoStack) return host.undoStack;
    if (host.state && host.state.proposalUndo) return host.state.proposalUndo;
    return null;
}

export function hostSnapshot(host) {
    const m = readHostMem(host);
    const epoch = readHostEpoch(host);
    const chatId = readHostChatId(host, m);
    const alive = () => readHostEpoch(host) === epoch && readHostMem(host) === m;
    return { m, epoch, chatId, alive };
}

/* ------------------------------------------------------------------ source picker & collection */

export const PROPOSE_SOURCES = Object.freeze([
    Object.freeze({ id: 'card', label: 'Character card', desc: 'Description, personality, and scenario from the active card(s).', defaultCap: 6000, fillCompat: true }),
    Object.freeze({ id: 'persona', label: 'User persona', desc: 'Your active persona name and description.', defaultCap: 2500, fillCompat: false }),
    Object.freeze({ id: 'lore', label: 'Active lorebooks', desc: 'Enabled entries from active character, chat, and selected lorebooks.', defaultCap: 8000, fillCompat: true }),
    Object.freeze({ id: 'messages', label: 'Recent story messages', desc: 'Recent messages from this chat (hidden notes stripped).', defaultCap: 12000, fillCompat: true }),
    Object.freeze({ id: 'world', label: 'World sheet', desc: 'Public setting sections, in-world brand names, and story clock.', defaultCap: 5000, fillCompat: true }),
    Object.freeze({ id: 'phone', label: 'Phone history', desc: 'Recent texts and threads stored in this chat’s phones.', defaultCap: 4000, fillCompat: true }),
    Object.freeze({ id: 'tags', label: 'BunnyMo tags', desc: 'Trait tag blocks found in recent chat and active lorebooks.', defaultCap: 2000, fillCompat: true }),
    Object.freeze({ id: 'cast', label: 'Cast, networks & groups', desc: 'Existing profiles, relationships, networks, and group chats.', defaultCap: 5000, fillCompat: false }),
    Object.freeze({ id: 'arcs', label: 'Plot arcs & threads', desc: 'Active arcs (non-spoiler briefs), open threads, and locked labels.', defaultCap: 3500, fillCompat: false }),
    Object.freeze({ id: 'design', label: 'World Design Brief', desc: 'Era, motif, palette, typography, UI idioms, and image style.', defaultCap: 2500, fillCompat: false }),
]);

export const PROPOSE_SOURCE_IDS = Object.freeze(PROPOSE_SOURCES.map(s => s.id));
export const PROPOSE_SOURCE_MAP = Object.freeze(Object.fromEntries(PROPOSE_SOURCES.map(s => [s.id, s])));
const DEFAULT_SELECTED_SOURCES = ['card', 'persona', 'lore', 'messages', 'world'];

/** Normalize a source selection (array, Set, or FILL_SOURCES-style `{ id: bool }` map) into a Set of valid IDs. */
export function normalizeSourceSelection(sources, defaultSources = DEFAULT_SELECTED_SOURCES) {
    const out = new Set();
    if (sources == null) {
        for (const id of Array.isArray(defaultSources) ? defaultSources : DEFAULT_SELECTED_SOURCES) {
            if (hasOwn(PROPOSE_SOURCE_MAP, id)) out.add(id);
        }
        return out;
    }
    if (Array.isArray(sources) || sources instanceof Set) {
        for (const raw of sources) {
            const id = typeof raw === 'string' ? raw.trim() : (raw && raw.selected !== false ? String(raw.id || '').trim() : '');
            if (id && hasOwn(PROPOSE_SOURCE_MAP, id)) out.add(id);
        }
        return out;
    }
    if (isPlain(sources)) {
        for (const [k, v] of Object.entries(sources)) {
            if (v && hasOwn(PROPOSE_SOURCE_MAP, k)) out.add(k);
        }
    }
    return out;
}

const COMBINING_RE = /[\u0300-\u036f]/g;
const foldDiacritics = s => String(s || '').normalize('NFKD').toLowerCase().replace(COMBINING_RE, '');
const normPublicLines = v => String(v || '').split(/\n+/).map(l => l.trim()).filter(Boolean).join('\n');

function buildFoldMap(text) {
    let folded = '';
    const starts = [];
    const ends = [];
    for (let i = 0; i < text.length; ) {
        const cp = text.codePointAt(i);
        const ch = String.fromCodePoint(cp);
        const nextI = i + ch.length;
        const norm = foldDiacritics(ch);
        if (!norm) {
            if (ends.length > 0 && /^[\u0300-\u036f]+$/.test(ch)) ends[ends.length - 1] = nextI;
        } else {
            for (let j = 0; j < norm.length; j++) {
                folded += norm[j];
                starts.push(i);
                ends.push(nextI);
            }
        }
        i = nextI;
    }
    return { folded, starts, ends };
}

function replaceDiacriticInsensitive(text, term, replacement = '[redacted]', { wordBoundary = true, map = null } = {}) {
    const normTerm = foldDiacritics(term).trim();
    if (!text || !normTerm) return { text, changed: false, map };
    const fm = map || buildFoldMap(text);
    const body = escRe(normTerm).replace(/\s+/g, '\\s+');
    const lb = wordBoundary && /^[\p{L}\p{N}]/u.test(normTerm) ? '(?<![\\p{L}\\p{N}])' : '';
    const rb = wordBoundary && /[\p{L}\p{N}]$/u.test(normTerm) ? '(?![\\p{L}\\p{N}])' : '';
    const re = new RegExp(`${lb}${body}${rb}`, 'gu');
    const spans = [];
    let hit;
    while ((hit = re.exec(fm.folded)) !== null) {
        if (!hit[0].length) { re.lastIndex++; continue; }
        const sIdx = fm.starts[hit.index];
        const eIdx = fm.ends[hit.index + hit[0].length - 1];
        if (text.slice(sIdx, eIdx) === replacement) continue;
        if (sIdx > 0 && eIdx < text.length && text.slice(sIdx - 1, eIdx + 1) === replacement) continue;
        const prev = spans[spans.length - 1];
        if (prev && sIdx <= prev[1]) prev[1] = Math.max(prev[1], eIdx);
        else spans.push([sIdx, eIdx]);
    }
    if (!spans.length) return { text, changed: false, map: fm };
    let out = '';
    let pos = 0;
    for (const [sIdx, eIdx] of spans) {
        out += text.slice(pos, sIdx) + replacement;
        pos = eIdx;
    }
    out += text.slice(pos);
    return { text: out, changed: out !== text, map: null };
}

export function hiddenMysteryPhrases(m) {
    const phrases = [];
    const cast = (m && m.cast) || {};
    const addRaw = (raw, minFull = 3) => {
        const str = String(raw || '');
        const s = str.replace(/\s+/g, ' ').trim();
        if (s.length >= minFull) phrases.push(s);
        for (const seg of str.split(/[;\n]+/)) {
            const p = seg.replace(/\s+/g, ' ').trim();
            if (p.length >= 4 && p !== s) phrases.push(p);
        }
    };
    for (const c of Object.values(cast)) {
        if (!c || c.kind !== 'mystery' || !c.mystery || !c.mystery.hideFromMe || c.mystery.revealed) continue;
        const y = c.mystery;
        for (const raw of [y.truth, y.motive, y.endgame, y.knows, y.nextHint, y.brief, y.clues]) {
            if (Array.isArray(raw)) {
                for (const it of raw) addRaw(it && typeof it === 'object' ? (it.text || it.note || '') : it);
            } else {
                addRaw(raw);
            }
        }
        for (const lg of Array.isArray(y.log) ? y.log : []) {
            addRaw(lg && typeof lg === 'object' ? (lg.note || lg.text || lg.clue || lg.hint || lg.summary || '') : lg, 4);
        }
        for (const cd of Array.isArray(y.candidates) ? y.candidates : []) {
            if (cd && typeof cd === 'object' && cd.why) addRaw(cd.why, 4);
        }
    }
    return [...new Set(phrases)].sort((a, b) => b.length - a.length);
}

function maskDetectedLeaks(text, cast, { onlyHiddenMystery = false } = {}) {
    let out = text;
    let didRedact = false;
    for (let pass = 0; pass < 32; pass++) {
        const scanText = flattenHiddenTags(out);
        const leaks = EPI.detectSecretLeaks(scanText, cast, { isPublic: true });
        if (!leaks.length) break;
        let changed = false;
        let fm = null;
        for (const lk of leaks) {
            if (!lk || !lk.match) continue;
            const ch = hasOwn(cast, lk.charId) ? cast[lk.charId] : null;
            if (onlyHiddenMystery) {
                if (lk.kind !== 'mystery-link' || !ch || !ch.mystery || !ch.mystery.hideFromMe) continue;
            }
            const rep = replaceDiacriticInsensitive(out, lk.match, '[redacted]', { wordBoundary: true, map: fm });
            fm = rep.map;
            if (rep.changed) {
                out = rep.text;
                didRedact = true;
                changed = true;
            } else if (lk.kind === 'secret-name' && ch && NAMES.isSecretName(ch, out)) {
                out = '[redacted]';
                didRedact = true;
                changed = true;
                break;
            }
        }
        if (!changed) break;
    }
    return { text: out, redacted: didRedact };
}

/**
 * Strip hidden `<think>`/`<filter>` tags, scrub credentials (prose-safe), and mask
 * `hideFromMe` mystery details and unrevealed secret names/links according to opt-in flags.
 */
export function maskSensitiveText(text, m, s, { allowSecrets = false, allowHiddenMystery = false, publicOnly = false, host = null } = {}) {
    let out = stripHiddenTags(text);
    let didRedact = false;
    const beforeCred = out;
    out = scrubProseCredentials(out, s);
    if (out !== beforeCred) didRedact = true;
    if (!out || !m) return { text: out, redacted: didRedact };

    if (publicOnly && host && typeof host.filterPublicLines === 'function') {
        const filtered = String(host.filterPublicLines(m, out, out.length + 1) ?? '');
        if (normPublicLines(filtered) !== normPublicLines(out)) didRedact = true;
        out = filtered;
    }
    if (!out || !m.cast || typeof m.cast !== 'object') return { text: out, redacted: didRedact };

    if (!allowHiddenMystery) {
        let fm = null;
        for (const phrase of hiddenMysteryPhrases(m)) {
            const rep = replaceDiacriticInsensitive(out, phrase, '[redacted]', {
                wordBoundary: phrase.length <= 6 && !/\s/.test(phrase),
                map: fm,
            });
            fm = rep.map;
            if (rep.changed) { out = rep.text; didRedact = true; }
        }
        const lk = maskDetectedLeaks(out, m.cast, { onlyHiddenMystery: true });
        if (lk.redacted) { out = lk.text; didRedact = true; }
    }

    if (!allowSecrets) {
        let fm = null;
        for (const c of Object.values(m.cast)) {
            if (!c || !c.id) continue;
            const { full, parts } = NAMES.secretTokens(c);
            const terms = [...full, ...parts].filter(Boolean).sort((a, b) => b.length - a.length);
            for (const term of terms) {
                const rep = replaceDiacriticInsensitive(out, term, '[redacted]', { wordBoundary: true, map: fm });
                fm = rep.map;
                if (rep.changed) { out = rep.text; didRedact = true; }
            }
        }
        const lk = maskDetectedLeaks(out, m.cast, { onlyHiddenMystery: false });
        if (lk.redacted) { out = lk.text; didRedact = true; }
    }
    return { text: out, redacted: didRedact };
}

function capForSource(id, opts) {
    const def = PROPOSE_SOURCE_MAP[id] ? PROPOSE_SOURCE_MAP[id].defaultCap : 4000;
    let cap = def;
    if (isPlain(opts.caps) && hasOwn(opts.caps, id)) {
        const c = parseOptNum(opts.caps[id]);
        if (c !== null && c >= 0) cap = Math.round(c);
    }
    if (isPlain(opts.tokenCaps) && hasOwn(opts.tokenCaps, id)) {
        const tc = parseOptNum(opts.tokenCaps[id]);
        if (tc !== null && tc >= 0) cap = Math.min(cap, Math.round(tc * 4));
    }
    return Math.max(0, cap);
}

function loreChatOk(m, info, curChatId) {
    if (!info || !info.chatId || !curChatId) return true;
    if (info.chatId === curChatId) return true;
    return Array.isArray(m && m.ancestorChatIds) && m.ancestorChatIds.includes(info.chatId);
}

function makeLoreAccess(m, s, curChatId, { publicOnly, allowSecrets, charId, focusIds }) {
    const lm = (m && isPlain(m.loreMap)) ? m.loreMap : {};
    const strictPov = !!(s && s.style && s.style.strictPov);
    const bookOwners = Object.create(null);
    for (const [k, v] of Object.entries(lm)) {
        const b = loreBookOfKey(k);
        if (v && v.source === 'characters' && v.charId) {
            if (!bookOwners[b]) bookOwners[b] = [];
            if (!bookOwners[b].includes(v.charId)) bookOwners[b].push(v.charId);
        }
    }
    return (b, e) => {
        const key = `${b}::${e && e.uid}`;
        const info = hasOwn(lm, key) ? lm[key] : null;
        if (!info) {
            const owners = bookOwners[b];
            if (owners && owners.length) {
                if (publicOnly) return { ok: false, secret: false };
                if (focusIds.length && !focusIds.every(id => owners.includes(id))) return { ok: false, secret: false };
                if (charId && !owners.includes(charId)) return { ok: false, secret: false };
            }
            return { ok: true, secret: false };
        }
        if (info.rolledBack || !loreChatOk(m, info, curChatId)) return { ok: false, secret: false };
        const kn = Array.isArray(info.knowers) ? info.knowers : [];
        if (kn.includes('__none__')) return { ok: false, secret: false };
        const isCharOrMem = info.source === 'memories' || info.source === 'characters';
        const isPrivSrc = isCharOrMem || info.source === 'quests' || !!(info.source && typeof info.source === 'object');
        if (publicOnly) return { ok: kn.includes('public') && !isCharOrMem, secret: false };
        if (kn.includes('public')) return { ok: true, secret: isCharOrMem };
        if (!kn.length) {
            if (isPrivSrc || strictPov) return { ok: false, secret: false };
            return { ok: true, secret: false };
        }
        if (focusIds.length) {
            return focusIds.every(id => kn.includes(id)) ? { ok: true, secret: true } : { ok: false, secret: false };
        }
        if (kn.includes('narrator')) return { ok: allowSecrets, secret: true };
        return { ok: allowSecrets, secret: true };
    };
}

function discoverLoreBooks(host, c, m, opts) {
    const set = new Set();
    const add = v => { if (typeof v === 'string' && v.trim()) set.add(v.trim()); };
    if (Array.isArray(opts.loreBooks)) {
        opts.loreBooks.forEach(add);
        return [...set];
    }
    if (typeof host.activeBooks === 'function') {
        try { (host.activeBooks() || []).forEach(add); } catch (e) { /* ignore */ }
    }
    try { if (c.chatMetadata && c.chatMetadata.world_info) add(c.chatMetadata.world_info); } catch (e) { /* ignore */ }
    try {
        if (!c.groupId && Array.isArray(c.characters)) {
            const ch = c.characters[c.characterId];
            if (ch && ch.data && ch.data.extensions && ch.data.extensions.world) add(ch.data.extensions.world);
        }
    } catch (e) { /* ignore */ }
    try {
        if (c.groupId && Array.isArray(c.groups) && Array.isArray(c.characters)) {
            const grp = c.groups.find(g => g && String(g.id) === String(c.groupId));
            for (const av of (grp && Array.isArray(grp.members) ? grp.members : [])) {
                const ch = c.characters.find(x => x && x.avatar === av);
                if (ch && ch.data && ch.data.extensions && ch.data.extensions.world) add(ch.data.extensions.world);
            }
        }
    } catch (e) { /* ignore */ }
    try {
        const wsLore = m && m.worldSheet && m.worldSheet.sources && m.worldSheet.sources.lore;
        if (Array.isArray(wsLore)) wsLore.forEach(add);
    } catch (e) { /* ignore */ }
    try {
        const activeLore = host.state && Array.isArray(host.state.activeLore) ? host.state.activeLore : [];
        for (const e of activeLore) if (e && e.world) add(e.world);
    } catch (e) { /* ignore */ }
    return [...set].slice(0, 12);
}

const isUnrevMystery = ch => !!(ch && kindOf(ch) === 'mystery' && !(ch.mystery && ch.mystery.revealed));
const isHiddenMystery = ch => !!(isUnrevMystery(ch) && ch.mystery && ch.mystery.hideFromMe);

function buildCastSource(m, { allowSecrets, allowHiddenMystery, publicOnly, focusIds, sliceText = null }) {
    if (!m || !isPlain(m.cast)) return { text: '', count: 0, containsSecret: false };
    const cut = (v, n) => (sliceText ? sliceText(v, n) : BUD.sliceSafeHead(String(v || ''), n));
    const canShowUnrev = ch => !isUnrevMystery(ch) || (!publicOnly && (isHiddenMystery(ch) ? allowHiddenMystery : allowSecrets));
    const lines = [];
    let count = 0;
    let containsSecret = false;
    const focus = Array.isArray(focusIds) && focusIds.length ? new Set(focusIds) : null;
    for (const c of Object.values(m.cast)) {
        if (!c || !c.id || c.pending || BAD_KEYS.has(c.id)) continue;
        const k = kindOf(c);
        const isUnrevMy = isUnrevMystery(c);
        const isHiddenMy = isHiddenMystery(c);
        if (publicOnly && isUnrevMy) continue;
        count++;
        const bits = [`${c.id}: ${c.name || c.id} [${k}]`];
        if (c.handle && c.handle !== c.name) bits.push(`@${c.handle}`);
        if (!isUnrevMy) {
            if (c.role) bits.push(`role: ${c.role}`);
            if (c.area) bits.push(`area: ${c.area}`);
            if (c.places) bits.push(`places: ${Array.isArray(c.places) ? c.places.join(', ') : c.places}`);
            if (c.bio) bits.push(cut(c.bio, 180));
            if (c.texting && (!focus || focus.has(c.id))) bits.push(`texts: ${cut(c.texting, 100)}`);
            if (c.entity && c.entity.type) bits.push(`entity: ${c.entity.type}`);
            if (!publicOnly && c.rel && typeof c.rel === 'object') {
                const rels = Object.entries(c.rel).filter(([oid, v]) => {
                    if (!v || BAD_KEYS.has(oid)) return false;
                    const oc = hasOwn(m.cast, oid) ? m.cast[oid] : null;
                    return !isUnrevMystery(oc);
                }).slice(0, 10).map(([oid, v]) => `${oid}=${v}`);
                if (rels.length) bits.push(`rel: ${rels.join(', ')}`);
            }
            if (c.persona && c.persona.outer) bits.push(`outer: ${cut(c.persona.outer, 140)}`);
        }
        if (allowSecrets && (!isHiddenMy || allowHiddenMystery) && (!focus || focus.has(c.id))) {
            const sec = NAMES.secretOf(c);
            if (sec) { bits.push(`secretNames: ${sec.names.join(', ')}`); containsSecret = true; }
            if (c.persona && c.persona.secrets) { bits.push(`secrets: ${cut(c.persona.secrets, 220)}`); containsSecret = true; }
        }
        if (isUnrevMy && c.mystery) {
            if (c.mystery.brief && !isHiddenMy) bits.push(`brief: ${cut(c.mystery.brief, 160)}`);
            if (allowHiddenMystery && isHiddenMy) {
                if (c.mystery.linkedTo) bits.push(`linkedTo: ${c.mystery.linkedTo}`);
                if (c.mystery.truth) bits.push(`truth: ${cut(c.mystery.truth, 220)}`);
                if (c.mystery.motive) bits.push(`motive: ${cut(c.mystery.motive, 160)}`);
                containsSecret = true;
            } else if (allowSecrets && !isHiddenMy) {
                if (c.mystery.linkedTo) bits.push(`linkedTo: ${c.mystery.linkedTo}`);
                if (c.mystery.truth) bits.push(`truth: ${cut(c.mystery.truth, 220)}`);
                containsSecret = true;
            }
        }
        lines.push('- ' + bits.join(' | '));
        if (lines.length >= 60) break;
    }
    const isSecretNet = n => !!(n && (n.secret || n.vibe === 'secret'));
    const nets = (m.networks || []).filter(n => n && (!isSecretNet(n) || (!publicOnly && allowSecrets))).slice(0, 20);
    if (nets.length) {
        lines.push('NETWORKS:');
        for (const n of nets) {
            if (isSecretNet(n)) containsSecret = true;
            const mems = [];
            for (const c of Object.values(m.cast)) {
                if (!c || !c.networks || !hasOwn(c.networks, n.id) || !c.networks[n.id]) continue;
                if (!canShowUnrev(c)) continue;
                if (isUnrevMystery(c)) containsSecret = true;
                mems.push(c.id);
            }
            lines.push(`- ${n.id}: ${n.name} [${n.type || 'other'}]${n.about ? ' – ' + n.about : ''}${mems.length ? ' · members: ' + mems.join(', ') : ''}`);
        }
    }
    const isSecretGrp = g => !!(g && (g.secret || g.vibe === 'secret'));
    const grps = (m.groups || []).filter(g => g && g.name && (!isSecretGrp(g) || (!publicOnly && allowSecrets))).slice(0, 20);
    if (grps.length) {
        lines.push('GROUP CHATS:');
        for (const g of grps) {
            if (isSecretGrp(g)) containsSecret = true;
            const mems = [];
            for (const mid of Array.isArray(g.members) ? g.members : []) {
                const mc = hasOwn(m.cast, mid) ? m.cast[mid] : null;
                if (mc && !canShowUnrev(mc)) continue;
                if (mc && isUnrevMystery(mc)) containsSecret = true;
                mems.push(mid);
            }
            lines.push(`- ${g.name} [${g.vibe || 'open'}]: ${mems.join(', ')}${g.desc ? ' – ' + cut(g.desc, 120) : ''}`);
        }
    }
    return { text: lines.join('\n'), count, containsSecret };
}

function buildArcsSource(m, { allowSecrets, allowHiddenMystery, publicOnly, sliceText = null }) {
    if (!m) return { text: '', count: 0, containsSecret: false };
    const cut = (v, n) => (sliceText ? sliceText(v, n) : BUD.sliceSafeHead(String(v || ''), n));
    const lines = [];
    let count = 0;
    let containsSecret = false;
    for (const q of (Array.isArray(m.quests) ? m.quests : []).slice(0, 20)) {
        if (!q) continue;
        const linkedHidden = arcLinkedMysteries(m, q).some(mc => mc.mystery && mc.mystery.hideFromMe && !mc.mystery.revealed);
        if (publicOnly && linkedHidden) continue;
        count++;
        const st = (q.stages || [])[q.stage || 0];
        const parts = [`${q.id}: ${q.name || q.id} [${arcStatus(q)}, stage ${(q.stage || 0) + 1}/${(q.stages || []).length || 1}]`];
        if (q.lockLabel) parts.push(`lock: ${q.lockLabel}`);
        if (st && st.brief && (!linkedHidden || allowHiddenMystery)) {
            parts.push(`current brief: ${cut(st.brief, 160)}`);
            if (linkedHidden) containsSecret = true;
        }
        if (allowSecrets && q.premise && (!linkedHidden || allowHiddenMystery)) {
            parts.push(`premise: ${cut(q.premise, 260)}`);
            containsSecret = true;
        }
        lines.push('- ' + parts.join(' | '));
    }
    if (!publicOnly) {
        const ths = (Array.isArray(m.threads) ? m.threads : []).filter(t => t && t.open).slice(0, 20);
        if (ths.length) {
            lines.push('OPEN THREADS:');
            for (const t of ths) {
                count++;
                const who = (Array.isArray(t.parties) && t.parties.length ? t.parties : [t.a, t.b]).filter(Boolean).join(', ');
                const body = (t.locked && !allowSecrets)
                    ? String(t.lockLabel || t.label || 'Locked thread')
                    : String(t.text || t.lockLabel || '');
                if (t.locked && allowSecrets && t.text) containsSecret = true;
                lines.push(`- ${who}: ${cut(body, 160)}${t.locked ? ' [locked]' : ''}`);
            }
        }
        const lts = (Array.isArray(m.lockedThreads) ? m.lockedThreads : []).map(EPI.parseLockedThread).filter(x => x && x.locked).slice(0, 20);
        if (lts.length) {
            lines.push('LOCKED PLOT LINES:');
            for (const lt of lts) {
                count++;
                if (allowSecrets && lt.premise) {
                    lines.push(`- ${lt.label} :: ${cut(lt.premise, 180)}`);
                    containsSecret = true;
                } else {
                    lines.push(`- ${lt.label}${lt.brief ? ` (${lt.brief})` : ''}`);
                }
            }
        }
    }
    return { text: lines.join('\n'), count, containsSecret };
}

const _collectedMeta = new WeakMap();

/**
 * Gather pickable proposal sources with per-source char/token caps and strict
 * credential, secret-name, and `hideFromMe` boundaries.
 */
export async function collectProposalSources(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const snap = hostSnapshot(host);
    const m = snap.m;
    const s = readHostSettings(host);
    const c = readHostCtx(host);
    const selected = normalizeSourceSelection(o.sources, o.defaultSources);
    const bmCfg = s && s.integrations && s.integrations.bunnymo;
    const bmEnabled = !bmCfg || (bmCfg.enabled !== false && bmCfg.useInPrompts !== false);
    const tagsExplicit = o.sources != null && selected.has('tags');
    if (!bmEnabled && !tagsExplicit) selected.delete('tags');
    const selectedOnly = o.selectedOnly === true;
    const publicOnly = o.publicOnly === true;
    const redactLog = o.redactLog === true;
    const allowSecrets = !publicOnly && o.includeSecrets === true && redactLog;
    const allowHiddenMystery = !publicOnly && o.includeHiddenMystery === true && redactLog;
    const strictPov = !!(s && s.style && s.style.strictPov);
    const kind = BUD.normalizeKind(o.kind || 'suggest');
    const charId = typeof o.charId === 'string' && isSafeKey(o.charId) ? o.charId : '';
    const focusIds = Array.isArray(o.charIds) ? [...new Set(o.charIds.filter(isSafeKey))] : (charId ? [charId] : []);
    const focusChar = charId && m && m.cast && hasOwn(m.cast, charId) ? m.cast[charId] : null;
    const castObj = m && isPlain(m.cast) ? m.cast : null;
    const castEntries = castObj ? Object.entries(castObj).filter(([k, ch]) => isSafeKey(k) && ch && typeof ch === 'object' && !Array.isArray(ch)) : [];
    const castVals = castEntries.map(([, ch]) => ch);
    const firstTokLow = v => (typeof v === 'string' ? (v.trim().toLowerCase().split(/\s+/)[0] || '') : '');
    const isSafeNameFor = (ch, nm) => {
        const t = typeof nm === 'string' ? nm.trim() : '';
        if (!t || isBadKey(t)) return false;
        for (const other of castVals) {
            const canSee = allowSecrets && (!isHiddenMystery(other) || allowHiddenMystery);
            if (canSee) continue;
            if (NAMES.isSecretName(other, t) || NAMES.containsSecretName(other, t)) return false;
        }
        return true;
    };
    const isIdAmbiguous = (ch, cid, idLow) => {
        for (const [ok, other] of castEntries) {
            if (other === ch || ok === cid || (ch.id && other.id === ch.id)) continue;
            if (other.kind === 'entity') continue;
            if (ok.toLowerCase() === idLow) return true;
            if (typeof other.id === 'string' && other.id.trim().toLowerCase() === idLow) return true;
            if (typeof other.name === 'string' && (other.name.trim().toLowerCase() === idLow || firstTokLow(other.name) === idLow)) return true;
            if (typeof other.handle === 'string' && other.handle.trim().toLowerCase() === idLow) return true;
        }
        return false;
    };
    const buildFocusProfile = (cid, ch) => {
        if (!ch || typeof ch !== 'object' || Array.isArray(ch)) return null;
        const names = [];
        const nameSeen = new Set();
        const addUnique = (arr, seen, val) => {
            if (!isSafeNameFor(ch, val)) return;
            const t = val.trim();
            const low = t.toLowerCase();
            if (seen.has(low)) return;
            seen.add(low);
            arr.push(t);
        };
        const aliases = Array.isArray(ch.aliases) ? ch.aliases : [];
        for (const x of [ch.name, ch.handle, ...aliases]) addUnique(names, nameSeen, x);
        const tagSafeNames = names.slice();
        const tagSeen = new Set(nameSeen);
        const loreIds = [];
        const loreIdSeen = new Set();
        const idSet = new Set();
        for (const rawId of [cid, ch.id]) {
            if (typeof rawId !== 'string' || !rawId.trim()) continue;
            const t = rawId.trim();
            if (!isBadKey(t)) idSet.add(t);
            addUnique(tagSafeNames, tagSeen, t);
            const low = t.toLowerCase();
            if (t.length >= 4 && !nameSeen.has(low) && !loreIdSeen.has(low) && isSafeNameFor(ch, t) && !isIdAmbiguous(ch, cid, low)) {
                loreIdSeen.add(low);
                loreIds.push(low);
            }
        }
        return { cid, c: ch, names, tagSafeNames, loreIds, idSet };
    };
    const focusProf = focusChar ? buildFocusProfile(charId, focusChar) : null;
    const focusNames = focusProf ? focusProf.names : [];
    const focusProfiles = focusProf
        ? [focusProf]
        : (castObj ? focusIds.map(fid => (hasOwn(castObj, fid) ? buildFocusProfile(fid, castObj[fid]) : null)).filter(Boolean) : []);
    const loreMapObj = (m && isPlain(m.loreMap)) ? m.loreMap : null;
    const loreKeyList = v => (Array.isArray(v)
        ? v.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean)
        : (typeof v === 'string' ? v.split(',').map(x => x.trim()).filter(Boolean) : []));
    const matchesPrimaryHead = (prof, e) => {
        const comment = typeof e.comment === 'string' ? e.comment.trim() : '';
        const keys = loreKeyList(e.key);
        const hay = `${comment} ${keys.join(' ')}`;
        if (hay.trim() && prof.names.some(n => EPI.wordMatch(hay, n))) return true;
        if (prof.loreIds.length) {
            const cLow = comment.toLowerCase();
            if (prof.loreIds.includes(cLow)) return true;
            if (keys.some(k => prof.loreIds.includes(k.toLowerCase()))) return true;
        }
        return false;
    };
    const matchesSecondaryHead = (prof, e) => {
        const secKeys = loreKeyList(e.keysecondary);
        if (!secKeys.length) return false;
        const hay = secKeys.join(' ');
        if (prof.names.some(n => EPI.wordMatch(hay, n))) return true;
        return prof.loreIds.length > 0 && secKeys.some(k => prof.loreIds.includes(k.toLowerCase()));
    };
    const loreEntryRankFor = (prof, bookName, e) => {
        if (!e || !prof) return 0;
        let isMem = false;
        if (bookName && loreMapObj && e.uid != null) {
            const mk = `${bookName}::${e.uid}`;
            const info = hasOwn(loreMapObj, mk) ? loreMapObj[mk] : null;
            if (info && !info.rolledBack && typeof info.charId === 'string' && prof.idSet.has(info.charId)) {
                if (info.source !== 'memories') return 3;
                isMem = true;
            }
        }
        if (!isMem && (matchesPrimaryHead(prof, e) || matchesSecondaryHead(prof, e))) return 2;
        if (isMem) return 1.5;
        const bodyHay = String(e.content || '');
        if (bodyHay && prof.names.some(n => EPI.wordMatch(bodyHay, n))) return 1;
        return 0;
    };
    const loreEntryRank = (bookName, e) => {
        if (focusProf) return loreEntryRankFor(focusProf, bookName, e);
        let best = 0;
        for (const p of focusProfiles) {
            const r = loreEntryRankFor(p, bookName, e);
            if (r > best) best = r;
            if (best >= 3) break;
        }
        return best;
    };
    const isExclusivePrimaryEntry = (prof, bookName, e) => {
        if (!e || !prof) return false;
        if (bookName && loreMapObj && e.uid != null) {
            const mk = `${bookName}::${e.uid}`;
            const info = hasOwn(loreMapObj, mk) ? loreMapObj[mk] : null;
            if (info && !info.rolledBack) {
                if (info.source === 'memories') return false;
                if (typeof info.charId === 'string' && info.charId) return prof.idSet.has(info.charId);
            }
        }
        if (!matchesPrimaryHead(prof, e)) return false;
        const comment = typeof e.comment === 'string' ? e.comment.trim() : '';
        const keys = loreKeyList(e.key);
        const hay = `${comment} ${keys.join(' ')}`;
        const keysLow = new Set(keys.map(k => k.toLowerCase()));
        for (const [ok, other] of castEntries) {
            if (other === prof.c || prof.idSet.has(ok) || (other.id && prof.idSet.has(other.id))) continue;
            if (other.kind === 'entity') continue;
            for (const nm of [other.name, other.handle]) {
                if (typeof nm === 'string' && nm.trim().length > 2 && EPI.wordMatch(hay, nm.trim())) return false;
            }
            if (ok.length >= 4 && keysLow.has(ok.toLowerCase())) return false;
            if (typeof other.id === 'string' && other.id.trim().length >= 4 && keysLow.has(other.id.trim().toLowerCase())) return false;
        }
        return true;
    };
    const rawLoreEntryCap = parseOptNum(o.loreEntryCap);
    const customLoreEntryCap = rawLoreEntryCap !== null ? Math.max(100, Math.min(4000, Math.round(rawLoreEntryCap))) : null;
    const loadedBooks = new Map();
    const loadBookCached = async b => {
        if (loadedBooks.has(b)) return loadedBooks.get(b);
        if (typeof c.loadWorldInfo !== 'function') return null;
        try {
            const book = await c.loadWorldInfo(b);
            loadedBooks.set(b, book || null);
            return book || null;
        } catch (e) {
            loadedBooks.set(b, null);
            return null;
        }
    };
    const maskOpts = { allowSecrets, allowHiddenMystery, publicOnly, host };
    const safeCheckOpts = { allowSecrets: false, allowHiddenMystery: false, publicOnly: false, host };
    const checkLore = makeLoreAccess(m, s, snap.chatId, { publicOnly, allowSecrets, charId, focusIds });
    const phoneSelected = selected.has('phone');

    const maskPart = (raw, maxLen, { preserveBunny = false } = {}) => {
        const str = String(raw == null ? '' : raw);
        if (!str) return { text: '', redacted: false, secret: false };
        const mk = maskSensitiveText(str, m, s, maskOpts);
        let secret = false;
        if ((allowSecrets || allowHiddenMystery) && mk.text) {
            secret = maskSensitiveText(mk.text, m, s, safeCheckOpts).redacted;
        }
        const sliced = maxLen > 0 ? (preserveBunny ? slicePreservingBunnyTags(mk.text, maxLen, { allowSecrets }) : BUD.sliceSafeHead(mk.text, maxLen)) : '';
        return { text: sliced, redacted: mk.redacted, secret };
    };

    let cardFields = null;
    const getCardFields = () => {
        if (cardFields !== null) return cardFields;
        try { cardFields = (c && typeof c.getCharacterCardFields === 'function' ? c.getCharacterCardFields() : null) || {}; }
        catch (e) { cardFields = {}; }
        return cardFields;
    };

    const results = [];
    let anyRedacted = redactLog;
    let anyContainsSecret = false;
    const abortOut = () => ({ sources: results, text: '', totalChars: 0, totalTokens: 0, redacted: anyRedacted, containsSecret: anyContainsSecret, publicOnly, aborted: true });

    for (const def of PROPOSE_SOURCES) {
        if (!snap.alive()) return abortOut();
        const isSel = selected.has(def.id);
        if (selectedOnly && !isSel) {
            results.push({ id: def.id, label: def.label, available: false, chars: 0, tokens: 0, snippet: '', text: '', count: 0, selected: false, redacted: false, containsSecret: false });
            continue;
        }
        let rawText = '';
        let count = 0;
        let containsSecret = false;
        let preRedacted = false;
        let hideSnippet = false;
        const sliceAndTrack = (raw, maxLen) => {
            const p = maskPart(raw, maxLen);
            if (p.redacted) preRedacted = true;
            if (p.secret) containsSecret = true;
            return p.text;
        };

        if (def.id === 'card') {
            const f = getCardFields();
            const parts = [];
            if (c.name2 && (f.description || f.personality || f.scenario)) parts.push(`Name: ${c.name2}`);
            if (f.description) { parts.push(`Description:\n${f.description}`); count++; }
            if (f.personality) { parts.push(`Personality:\n${f.personality}`); count++; }
            if (f.scenario) { parts.push(`Scenario:\n${f.scenario}`); count++; }
            if (c.groupId && Array.isArray(c.groups) && Array.isArray(c.characters)) {
                const grp = c.groups.find(g => g && String(g.id) === String(c.groupId));
                for (const av of (grp && Array.isArray(grp.members) ? grp.members : []).slice(0, 8)) {
                    const ch = c.characters.find(x => x && x.avatar === av);
                    if (!ch) continue;
                    const desc = ch.description || (ch.data && ch.data.description) || '';
                    if (desc) { parts.push(`Group member ${ch.name || av}:\n${sliceAndTrack(desc, 1200)}`); count++; }
                }
            }
            rawText = parts.join('\n\n');
        } else if (def.id === 'persona') {
            const f = getCardFields();
            const pDesc = f.persona || (c.powerUserSettings && c.powerUserSettings.persona_description) || '';
            const parts = [];
            if (c.name1 && pDesc) parts.push(`Name: ${c.name1}`);
            if (pDesc) { parts.push(String(pDesc)); count = 1; }
            rawText = parts.join('\n');
        } else if (def.id === 'lore') {
            const books = discoverLoreBooks(host, c, m, o);
            const parts = [];
            const bookGroups = [];
            const seenBooks = new Set();
            const seenLoreEntries = new Set();
            const seenAnonLore = new Set();
            const filterByChar = o.filterLoreByChar === true && !!(focusProf ? (focusNames.length > 0 || focusProf.loreIds.length > 0) : focusProfiles.length > 0);
            const rankByFocus = filterByChar || (customLoreEntryCap !== null && focusProfiles.length > 0);
            const entryCapFor = (rank, baseCap) => {
                if (customLoreEntryCap === null) return baseCap;
                if (!rankByFocus || rank >= 2) return customLoreEntryCap;
                return Math.min(customLoreEntryCap, baseCap);
            };
            if (typeof c.loadWorldInfo === 'function') {
                for (const b of books) {
                    const book = await loadBookCached(b);
                    if (!snap.alive()) return abortOut();
                    if (!book || !book.entries) continue;
                    try {
                        seenBooks.add(b.trim());
                        const cands = [];
                        let idx = 0;
                        for (const e of Object.values(book.entries)) {
                            if (!e || e.disable) continue;
                            if (e.uid != null) seenLoreEntries.add(`${b.trim()}::${e.uid}`);
                            const acc = checkLore(b, e);
                            if (!acc.ok) continue;
                            const rank = rankByFocus ? loreEntryRank(b, e) : 1;
                            if (filterByChar && !rank) continue;
                            cands.push({ e, acc, rank, idx: idx++ });
                        }
                        if (rankByFocus) cands.sort((a, z) => (z.rank - a.rank) || (a.idx - z.idx));
                        const primaryRows = [];
                        const secondaryRows = [];
                        const maxRows = filterByChar ? 12 : 30;
                        for (const { e, acc, rank } of cands) {
                            const cap = entryCapFor(rank, filterByChar ? 800 : 500);
                            const bodyP = maskPart(e.content || '', cap, { preserveBunny: true });
                            if (!bodyP.text.trim()) {
                                if (bodyP.redacted) preRedacted = true;
                                continue;
                            }
                            const titleP = maskPart(e.comment || (Array.isArray(e.key) ? e.key.join(', ') : '') || 'entry', 60);
                            if (bodyP.redacted || titleP.redacted) preRedacted = true;
                            if (acc.secret || bodyP.secret || titleP.secret) containsSecret = true;
                            const line = `- ${titleP.text || 'entry'}: ${bodyP.text}`;
                            if (rankByFocus && rank >= 2) primaryRows.push(line);
                            else secondaryRows.push(line);
                            count++;
                            if (primaryRows.length + secondaryRows.length >= maxRows) break;
                        }
                        if (primaryRows.length || secondaryRows.length) {
                            bookGroups.push({ label: `Lorebook "${b}":`, primaryRows, secondaryRows });
                        }
                    } catch (e) { /* skip unreadable book */ }
                }
            }
            const activeLore = host.state && Array.isArray(host.state.activeLore) ? host.state.activeLore : [];
            const activeCands = [];
            let aIdx = 0;
            for (const e of activeLore) {
                if (!e || e.disable) continue;
                const w = typeof e.world === 'string' ? e.world.trim() : '';
                if (w && e.uid != null) {
                    const ek = `${w}::${e.uid}`;
                    if (seenLoreEntries.has(ek)) continue;
                    seenLoreEntries.add(ek);
                } else if (w && seenBooks.has(w)) {
                    continue;
                } else {
                    const ak = `${w}\0${e.uid ?? ''}\0${e.comment || ''}\0${e.content || ''}`;
                    if (seenAnonLore.has(ak)) continue;
                    seenAnonLore.add(ak);
                }
                const acc = w ? checkLore(w, e) : { ok: true, secret: false };
                if (!acc.ok) continue;
                const rank = rankByFocus ? loreEntryRank(w, e) : 1;
                if (filterByChar && !rank) continue;
                activeCands.push({ e, acc, rank, idx: aIdx++ });
            }
            if (rankByFocus) activeCands.sort((a, z) => (z.rank - a.rank) || (a.idx - z.idx));
            const activePrimary = [];
            const activeSecondary = [];
            for (const { e, acc, rank } of activeCands) {
                const cap = entryCapFor(rank, 400);
                const bodyP = maskPart(e.content || '', cap, { preserveBunny: true });
                if (!bodyP.text.trim()) {
                    if (bodyP.redacted) preRedacted = true;
                    continue;
                }
                const titleP = maskPart(e.comment || e.world || 'entry', 60);
                if (bodyP.redacted || titleP.redacted) preRedacted = true;
                if (acc.secret || bodyP.secret || titleP.secret) containsSecret = true;
                const line = `- ${titleP.text || 'entry'}: ${bodyP.text}`;
                if (rankByFocus && rank >= 2) activePrimary.push(line);
                else activeSecondary.push(line);
                count++;
                if (activePrimary.length + activeSecondary.length >= 20) break;
            }
            if (activePrimary.length || activeSecondary.length) {
                bookGroups.push({ label: 'Active lore:', primaryRows: activePrimary, secondaryRows: activeSecondary });
            }
            if (rankByFocus && bookGroups.length > 1) {
                for (const g of bookGroups) if (g.primaryRows.length) parts.push(`${g.label}\n${g.primaryRows.join('\n')}`);
                for (const g of bookGroups) if (g.secondaryRows.length) parts.push(`${g.label}\n${g.secondaryRows.join('\n')}`);
            } else {
                for (const g of bookGroups) parts.push(`${g.label}\n${[...g.primaryRows, ...g.secondaryRows].join('\n')}`);
            }
            rawText = parts.join('\n\n');
        } else if (def.id === 'messages') {
            const cfgN = s && s.ai && s.ai.contextMessages != null ? Number(s.ai.contextMessages) : 8;
            const n = o.maxMessages != null ? Math.max(0, Math.round(Number(o.maxMessages) || 0)) : Math.max(0, Math.round(Number.isFinite(cfgN) ? cfgN : 8));
            const chat = Array.isArray(c.chat) ? c.chat : [];
            const viewer = publicOnly
                ? 'public'
                : (o.viewer !== undefined
                    ? o.viewer
                    : ((!phoneSelected || focusIds.length > 1)
                        ? 'public'
                        : (focusIds.length === 1 ? [focusIds[0]] : (strictPov && !allowSecrets ? 'public' : null))));
            if (n > 0) {
                count = Math.min(n, chat.filter(x => x && !x.is_system).length);
                if (typeof host.storyContext === 'function') {
                    rawText = String(host.storyContext(n, null, { kind, tierOverride: o.tierOverride, viewer }) || '');
                } else {
                    rawText = chat.slice(-n).filter(x => x && !x.is_system).map(x => `${x.name || 'Speaker'}: ${EPI.stripHiddenText(String(x.mes || ''), { phoneMode: (publicOnly || viewer === 'public') ? 'strip' : 'tag', viewer })}`).join('\n\n');
                }
            }
        } else if (def.id === 'world') {
            const parts = [];
            if (m && m.worldSheet) {
                const sh = normalizeSheet(m.worldSheet);
                const wb = worldBlock(sh, o.worldUse || null, { includeHidden: allowSecrets, rawHidden: allowSecrets });
                if (wb && wb !== '(no world sheet yet)') {
                    parts.push(wb);
                    count += Object.values(sh.sections || {}).filter(sec => sec && String(sec.text || '').trim() && (!sec.hidden || allowSecrets)).length;
                    if (allowSecrets && Object.values(sh.sections || {}).some(sec => sec && sec.hidden && String(sec.text || '').trim())) containsSecret = true;
                }
            }
            const wm = (m && isPlain(m.world)) ? m.world : {};
            const labels = [
                wm.networkName && `carrier: ${wm.networkName}`,
                wm.chatAppName && `chat app: ${wm.chatAppName}`,
                wm.socialAppName && `social app: ${wm.socialAppName}`,
                wm.defaultWork && `work portal: ${wm.defaultWork}`,
                Array.isArray(wm.locations) && wm.locations[0] && wm.locations[0].label && `location: ${wm.locations[0].label}`,
            ].filter(Boolean);
            if (labels.length) { parts.push('In-world labels: ' + labels.join('; ')); if (!count) count = 1; }
            if (m && m.clock && (m.clock.date || m.clock.day || m.clock.time)) {
                parts.push(`Clock: ${[m.clock.day ? `Day ${m.clock.day}` : '', m.clock.date || '', m.clock.time || ''].filter(Boolean).join(' ')}`);
            }
            rawText = parts.join('\n');
        } else if (def.id === 'phone') {
            if (!publicOnly && typeof host.historySheet === 'function' && (focusIds.length > 0 || !strictPov || allowSecrets)) {
                const txt = String(host.historySheet(focusIds.length ? focusIds : null, 4, 12, { requireAll: focusIds.length > 1 }) || '');
                if (txt && txt !== '(no earlier texts)') {
                    rawText = txt;
                    count = (txt.match(/^Chat "/gm) || []).length || 1;
                    if (!focusIds.length && !isSel) hideSnippet = true;
                }
            }
        } else if (def.id === 'tags') {
            if (tagsExplicit || bmEnabled) {
                try {
                    const tagBooks = discoverLoreBooks(host, c, m, o);
                    const isTagKeyAllowed = k => {
                        if (!isSafeKey(k) || isBadKey(k)) return false;
                        const kl = k.trim().toLowerCase();
                        for (const [ck, ch] of castEntries) {
                            if (!allowSecrets && (NAMES.isSecretName(ch, k) || NAMES.containsSecretName(ch, k))) return false;
                            const isHid = ch.hideFromMe === true || !!(ch.mystery && ch.mystery.hideFromMe === true);
                            const isUnrev = isUnrevMystery(ch);
                            if (isHid || isUnrev) {
                                const matchName = [ck, ch.id, ch.name, ch.handle, ...(Array.isArray(ch.aliases) ? ch.aliases : [])]
                                    .some(nm => nm && String(nm).trim().toLowerCase() === kl);
                                if (!matchName) continue;
                                if (isHid && (publicOnly || !allowHiddenMystery)) return false;
                                if (isUnrev && (publicOnly || !(isHiddenMystery(ch) ? allowHiddenMystery : allowSecrets))) return false;
                            }
                        }
                        return true;
                    };
                    const filterSafeTagString = (raw, { allowPlain = false } = {}) => {
                        if (typeof raw !== 'string' || !raw.trim()) return { angle: '', plain: [] };
                        const stripped = stripHiddenTags(EPI.stripHiddenText(stripUnsafeTagBlocks(raw), { phoneMode: 'strip' }));
                        const isUnsafeTok = tok => {
                            if (!tok) return true;
                            if (!allowSecrets && SPOILER_TAG_RE.test(tok)) return true;
                            if ((!allowSecrets || publicOnly) && containsArcPremise(m, tok)) return true;
                            if (!allowSecrets && castObj) {
                                if (EPI.detectSecretLeaks(tok, castObj, { isPublic: true }).length > 0) return true;
                                if (castVals.some(ch => !ch.id && (NAMES.isSecretName(ch, tok) || NAMES.containsSecretName(ch, tok)))) return true;
                            }
                            return false;
                        };
                        const angleRaw = mergeBunnyTags('', stripped);
                        const angleKept = [];
                        for (const tok of (angleRaw.match(/<[^<>\r\n]+>/g) || [])) {
                            if (isUnsafeTok(tok)) { preRedacted = true; continue; }
                            angleKept.push(tok);
                        }
                        const plain = [];
                        if (allowPlain) {
                            const rest = stripped.replace(/<[^<>\r\n]*>/g, ',');
                            for (const part of rest.split(/[,;\r\n]+/)) {
                                const pt = part.trim();
                                if (!pt) continue;
                                if (isUnsafeTok(pt)) { preRedacted = true; continue; }
                                plain.push(BUD.sliceSafeHead(pt, 80));
                                if (plain.length >= 30) break;
                            }
                        }
                        return { angle: angleKept.join(', '), plain };
                    };
                    let tagLoreSecret = false;
                    const secretTagKeys = new Set();
                    const allowedMap = Object.create(null);
                    if (typeof host.bunnyTags === 'function') {
                        const t = await host.bunnyTags({
                            stripHidden: true,
                            books: tagBooks,
                            loadBook: loadBookCached,
                            canReadEntry: (b, e) => {
                                const acc = checkLore(b, e);
                                const body = String((e && e.content) || '');
                                if (acc.ok && acc.secret && /<BunnymoTags\b/i.test(body)) {
                                    const parsed = parseBunnyBlocks(stripHiddenTags(EPI.stripHiddenText(stripUnsafeTagBlocks(body), { phoneMode: 'strip' })), Object.create(null));
                                    for (const pk of Object.keys(parsed)) secretTagKeys.add(pk.trim().toLowerCase());
                                }
                                return acc.ok;
                            },
                        });
                        if (!snap.alive()) return abortOut();
                        if (isPlain(t)) {
                            for (const [k, v] of Object.entries(t)) {
                                if (v && isTagKeyAllowed(k)) allowedMap[k] = v;
                            }
                        }
                    }
                    const isProfAllowed = ch => {
                        const isHid = ch.hideFromMe === true || !!(ch.mystery && ch.mystery.hideFromMe === true);
                        if (isHid && (publicOnly || !allowHiddenMystery)) return false;
                        if (isUnrevMystery(ch) && (publicOnly || !(isHiddenMystery(ch) ? allowHiddenMystery : allowSecrets))) return false;
                        return true;
                    };
                    if (focusChar || focusIds.length > 0) {
                        const targets = (focusProf ? [focusProf] : focusProfiles).filter(p => p && isProfAllowed(p.c));
                        const primaryPool = [];
                        if (targets.length) {
                            const seenTagBooks = new Set();
                            const seenTagEntries = new Set();
                            const seenTagAnon = new Set();
                            if (typeof c.loadWorldInfo === 'function') {
                                for (const b of tagBooks) {
                                    const book = await loadBookCached(b);
                                    if (!snap.alive()) return abortOut();
                                    if (!book || !book.entries) continue;
                                    try {
                                        const bt = b.trim();
                                        seenTagBooks.add(bt);
                                        for (const e of Object.values(book.entries)) {
                                            if (!e || e.disable) continue;
                                            if (e.uid != null) seenTagEntries.add(`${bt}::${e.uid}`);
                                            const acc = checkLore(b, e);
                                            if (acc.ok) primaryPool.push({ bookName: b, e, acc });
                                        }
                                    } catch (e) { /* skip unreadable book */ }
                                }
                            }
                            const activeLore = host.state && Array.isArray(host.state.activeLore) ? host.state.activeLore : [];
                            for (const e of activeLore) {
                                if (!e || e.disable) continue;
                                const w = typeof e.world === 'string' ? e.world.trim() : '';
                                if (w && e.uid != null) {
                                    const ek = `${w}::${e.uid}`;
                                    if (seenTagEntries.has(ek)) continue;
                                    seenTagEntries.add(ek);
                                } else if (w && seenTagBooks.has(w)) {
                                    continue;
                                } else {
                                    const ak = `${w}\0${e.uid ?? ''}\0${e.comment || ''}\0${e.content || ''}`;
                                    if (seenTagAnon.has(ak)) continue;
                                    seenTagAnon.add(ak);
                                }
                                const acc = w ? checkLore(w, e) : { ok: true, secret: false };
                                if (acc.ok) primaryPool.push({ bookName: w, e, acc });
                            }
                        }
                        const lines = [];
                        for (const prof of targets) {
                            if (lines.length >= 30) break;
                            const matchedKeys = prof.tagSafeNames.length
                                ? matchBunnyTagKeys(prof.c, allowedMap, { cast: castObj, safeNames: prof.tagSafeNames })
                                : [];
                            let mergedAngle = '';
                            const plainSeen = new Set();
                            const plainList = [];
                            const addPlain = arr => {
                                for (const p of arr) {
                                    const low = p.toLowerCase();
                                    if (!plainSeen.has(low)) { plainSeen.add(low); plainList.push(p); }
                                }
                            };
                            for (const k of matchedKeys) {
                                const f = filterSafeTagString(String(allowedMap[k] || ''), { allowPlain: true });
                                if (f.angle || f.plain.length) {
                                    if (secretTagKeys.has(k.trim().toLowerCase())) tagLoreSecret = true;
                                }
                                if (f.angle) mergedAngle = mergeBunnyTags(mergedAngle, f.angle);
                                addPlain(f.plain);
                            }
                            for (const { bookName, e, acc } of primaryPool) {
                                if (!isExclusivePrimaryEntry(prof, bookName, e)) continue;
                                const cleaned = stripHiddenTags(EPI.stripHiddenText(stripUnsafeTagBlocks(String(e.content || '')), { phoneMode: 'strip' }));
                                const ext = extractEntryBunnyTags(cleaned);
                                if (!ext) continue;
                                const f = filterSafeTagString(ext);
                                if (!f.angle) continue;
                                if (acc.secret) tagLoreSecret = true;
                                mergedAngle = mergeBunnyTags(mergedAngle, f.angle);
                            }
                            if (typeof prof.c.tags === 'string' && prof.c.tags.trim()) {
                                const sf = filterSafeTagString(prof.c.tags, { allowPlain: true });
                                if (sf.angle) mergedAngle = mergeBunnyTags(mergedAngle, sf.angle);
                                addPlain(sf.plain);
                            }
                            const combined = [mergedAngle, ...plainList].filter(Boolean).join(', ');
                            const labelKey = matchedKeys[0]
                                || [prof.c.name, prof.c.handle, prof.c.id, prof.cid].find(nm => typeof nm === 'string' && nm.trim() && isTagKeyAllowed(nm.trim()))
                                || '';
                            if (combined && labelKey) {
                                count += Math.max(1, matchedKeys.length);
                                lines.push(`${labelKey.trim()}: ${combined}`);
                            }
                        }
                        if (lines.length) {
                            if (tagLoreSecret) containsSecret = true;
                            rawText = lines.join('\n');
                        }
                    } else {
                        const lines = [];
                        for (const [k, v] of Object.entries(allowedMap)) {
                            if (lines.length >= 30) break;
                            const f = filterSafeTagString(String(v || ''), { allowPlain: true });
                            const combined = [f.angle, ...f.plain].filter(Boolean).join(', ');
                            if (!combined) continue;
                            if (secretTagKeys.has(k.trim().toLowerCase())) tagLoreSecret = true;
                            lines.push(`${k}: ${combined}`);
                        }
                        count = lines.length;
                        if (count > 0 && tagLoreSecret) containsSecret = true;
                        rawText = lines.join('\n');
                    }
                } catch (e) { /* ignore */ }
            }
        } else if (def.id === 'cast') {
            const built = buildCastSource(m, { allowSecrets, allowHiddenMystery, publicOnly, focusIds, sliceText: sliceAndTrack });
            rawText = built.text;
            count = built.count;
            containsSecret = containsSecret || built.containsSecret;
        } else if (def.id === 'arcs') {
            const built = buildArcsSource(m, { allowSecrets, allowHiddenMystery, publicOnly, sliceText: sliceAndTrack });
            rawText = built.text;
            count = built.count;
            containsSecret = containsSecret || built.containsSecret;
        } else if (def.id === 'design') {
            const parts = [];
            if (m && isPlain(m.worldDesign)) {
                const d = normalizeWorldDesign(m.worldDesign);
                parts.push(`Era: ${d.era} | Tech: ${d.techLevel} | Motif: ${d.motif} | Surface: ${d.surfaceMode}`);
                parts.push(`Palette: bg ${d.palette.bg}, surface ${d.palette.surface}, ink ${d.palette.ink}, accent ${d.palette.accent}`);
                parts.push(`Fonts: ${d.fonts.heading}/${d.fonts.body}/${d.fonts.mono} | Radius: ${d.shape.radius}px | Texture: ${d.shape.texture}`);
                parts.push(`Idioms: ${d.idioms.currency}, ${d.idioms.units}, ${d.idioms.dateFormat}, ${d.idioms.tld}; brand: ${d.idioms.brandRegister}; tone: ${d.idioms.microcopyTone}`);
                count++;
            }
            if (s && s.images && s.images.style) {
                parts.push(`Image style: ${sliceAndTrack(s.images.style, 300)}`);
                if (!count) count = 1;
            }
            rawText = parts.join('\n');
        }

        const masked = maskSensitiveText(rawText, m, s, maskOpts);
        let safeForSnippet = masked.text;
        if ((allowSecrets || allowHiddenMystery) && masked.text) {
            const safeChk = maskSensitiveText(masked.text, m, s, safeCheckOpts);
            if (safeChk.redacted) containsSecret = true;
            safeForSnippet = safeChk.text;
        }
        const cap = capForSource(def.id, o);
        let text = masked.text.trim();
        let snipBase = safeForSnippet.trim();
        if (cap === 0) {
            text = '';
            snipBase = '';
            containsSecret = false;
        } else if (text.length > cap) {
            text = def.id === 'messages' ? BUD.sliceSafeTail(text, cap) : BUD.sliceSafeHead(text, cap);
            snipBase = def.id === 'messages' ? BUD.sliceSafeTail(snipBase, cap) : BUD.sliceSafeHead(snipBase, cap);
        }
        const srcRedacted = !!(containsSecret || preRedacted || masked.redacted);
        if (isSel && srcRedacted) anyRedacted = true;
        if (isSel && containsSecret) anyContainsSecret = true;
        const chars = text.length;
        const tokens = BUD.tokGuess(text);
        const snippet = !chars
            ? ''
            : ((containsSecret || hideSnippet)
                ? REDACTED_TEXT
                : (snipBase ? BUD.sliceSafeHead(snipBase.replace(/\s+/g, ' ').trim(), 180) : ''));
        results.push({
            id: def.id,
            label: def.label,
            available: chars > 0,
            chars,
            tokens,
            snippet,
            text,
            count,
            selected: isSel,
            redacted: srcRedacted,
            containsSecret: !!containsSecret,
        });
    }

    const blocks = [];
    for (const r of results) {
        if (r.selected && r.text) blocks.push(`${r.label.toUpperCase()}:\n${r.text}`);
    }
    let joined = blocks.join('\n\n');
    let totalCap = Number(o.maxChars) > 0 ? Math.round(Number(o.maxChars)) : 0;
    if (Number(o.maxTokens) > 0) {
        const tc = Math.round(Number(o.maxTokens) * 4);
        totalCap = totalCap > 0 ? Math.min(totalCap, tc) : tc;
    }
    if (totalCap > 0 && joined.length > totalCap) {
        joined = BUD.sliceSafeHead(joined, totalCap);
    }
    const out = {
        sources: results,
        text: joined,
        totalChars: joined.length,
        totalTokens: BUD.tokGuess(joined),
        redacted: anyRedacted,
        containsSecret: anyContainsSecret,
        publicOnly,
        includeSecrets: allowSecrets,
        includeHiddenMystery: allowHiddenMystery,
    };
    _collectedMeta.set(out, {
        publicOnly, allowSecrets, allowHiddenMystery, redactLog,
        containsSecret: anyContainsSecret,
        epoch: snap.epoch, m, text: joined, sourcesRef: results,
        rows: results.map(r => ({ id: r.id, selected: r.selected, text: r.text, snippet: r.snippet, containsSecret: r.containsSecret })),
    });
    return out;
}

/* ------------------------------------------------------------------ live token estimate (0 AI calls) */

function resolveProfileLabel(route, c) {
    if (!route) return 'vision settings';
    if (route.source === 'profile') {
        const pid = route.profileId || '';
        if (pid) {
            try {
                const profs = (c && c.extensionSettings && c.extensionSettings.connectionManager && c.extensionSettings.connectionManager.profiles) || [];
                const hit = profs.find(p => p && p.id === pid);
                if (hit && hit.name) return String(hit.name);
            } catch (e) { /* ignore */ }
            return pid;
        }
        return 'profile';
    }
    if (route.source === 'custom') return route.customModel ? String(route.customModel) : 'custom';
    return route.source || 'main';
}

/** Estimate input/output tokens, tier, profile, cost, and context-cap warnings with zero AI calls. */
export function estimateProposalTokens(host, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const s = readHostSettings(host);
    const m = readHostMem(host);
    const c = readHostCtx(host);
    const kind = BUD.normalizeKind(o.kind || 'suggest');
    const tierOverride = String(o.tierOverride || o.tier || '').trim();
    const profileIdOverride = String(o.profileIdOverride || o.profileId || '').trim();
    const calls = Math.max(1, Math.round(Number(o.calls) || 1));
    const sysStr = String(o.system || '');
    const userStr = String(o.user || '');

    const srcList = Array.isArray(o.sources)
        ? o.sources
        : (isPlain(o.sources) && Array.isArray(o.sources.sources) ? o.sources.sources : []);
    const perSource = {};
    let srcTokens = 0;
    let srcChars = 0;
    for (const row of srcList) {
        if (!row || !isSafeKey(row.id)) continue;
        const isSel = row.selected !== false;
        const t = row.tokens != null && Number.isFinite(Number(row.tokens))
            ? Math.max(0, Math.round(Number(row.tokens)))
            : BUD.tokGuess(row.text || '');
        const ch = row.chars != null && Number.isFinite(Number(row.chars))
            ? Math.max(0, Math.round(Number(row.chars)))
            : String(row.text || '').length;
        perSource[row.id] = isSel ? t : 0;
        if (isSel) { srcTokens += t; srcChars += ch; }
    }

    const hasSrcObj = isPlain(o.sources);
    const joinedSrc = hasSrcObj && typeof o.sources.text === 'string' ? o.sources.text : '';
    const totChars = hasSrcObj ? parseOptNum(o.sources.totalChars) : null;
    const totTokens = hasSrcObj ? parseOptNum(o.sources.totalTokens) : null;
    const effSrcChars = (totChars !== null && totChars >= 0) ? Math.round(totChars) : srcChars;
    const effSrcTokens = (totTokens !== null && totTokens >= 0) ? Math.round(totTokens) : srcTokens;
    const userHasSources = o.userIncludesSources === true
        || (o.userIncludesSources === undefined && !!joinedSrc && userStr.includes(joinedSrc));
    const oneInChars = sysStr.length + userStr.length + (userHasSources ? 0 : effSrcChars);
    const hasExplicitText = !!(sysStr || userStr || Object.keys(perSource).length > 0 || joinedSrc.length > 0);
    const oneIn = hasExplicitText
        ? (BUD.tokGuess(sysStr) + BUD.tokGuess(userStr) + (userHasSources ? 0 : effSrcTokens))
        : undefined;
    const reqMax = Number(o.maxTokens) > 0 ? Math.round(Number(o.maxTokens)) : 0;
    const est = BUD.estimateCall(kind, s, m, {
        inTok: oneIn,
        fallbackCap: reqMax,
        preferFallback: reqMax > 0,
        count: calls,
        tierOverride,
        profileIdOverride,
    });
    const route = kind === 'vision' ? null : BUD.resolveAiRoute(s, kind, { tierOverride, profileIdOverride });
    const limits = kind === 'vision'
        ? { tier: 'vision', maxContextChars: 0, maxPromptChars: 0 }
        : BUD.getTierLimits(s, kind, { tierOverride, asKind: true });
    const effInChars = hasExplicitText ? oneInChars : Math.round((est.inTok / calls) * 4);
    let overContext = false;
    let warning = '';
    if (kind !== 'vision') {
        if (limits.maxPromptChars > 0 && effInChars > limits.maxPromptChars) {
            overContext = true;
            warning = `Prompt (~${effInChars} chars) exceeds the ${limits.tier} tier prompt cap (${limits.maxPromptChars} chars) and will be trimmed.`;
        } else if (limits.maxContextChars > 0 && Math.max(effSrcChars, effInChars) > limits.maxContextChars) {
            overContext = true;
            warning = `Context (~${Math.max(effSrcChars, effInChars)} chars) exceeds the ${limits.tier} tier context cap (${limits.maxContextChars} chars); untick sources to fit.`;
        }
    }
    return {
        kind,
        inputTokens: est.inTok,
        outputTokens: est.outCap,
        totalTokens: est.total,
        perCallInputTokens: Math.round(est.inTok / calls),
        perCallOutputTokens: Math.round(est.outCap / calls),
        inputChars: effInChars,
        tier: est.tier,
        profile: resolveProfileLabel(route, c),
        profileId: route ? (route.profileId || '') : '',
        source: route ? (route.source || 'main') : 'vision',
        cost: est.cost,
        isFree: !!est.isFree,
        calls,
        perSource,
        maxContextChars: limits.maxContextChars,
        maxPromptChars: limits.maxPromptChars,
        overContext,
        warning,
        badge: est.badge,
    };
}

/* ------------------------------------------------------------------ typed proposal items & summaries */

export const PROPOSAL_ITEM_TYPES = Object.freeze([
    'text', 'textarea', 'number', 'range', 'boolean', 'select', 'multiselect', 'color', 'tags', 'list',
    'bubbles', 'aliases', 'networks', 'activity', 'outreach', 'beliefs', 'work', 'entity', 'secret',
    'memories', 'feeling', 'knows', 'thread', 'network', 'group', 'npc', 'mystery', 'rule', 'event',
    'feed', 'arc', 'stage', 'appSkin', 'appIdea', 'appBlueprint', 'appActivity', 'triggers', 'onViewed',
    'lockedLine', 'kv', 'record',
]);
const ITEM_TYPE_SET = new Set(PROPOSAL_ITEM_TYPES);
const EMPTY_TEXT_TYPES = new Set(['text', 'textarea', 'select', 'color', 'work']);
const EMPTY_LIST_TYPES = new Set(['multiselect', 'tags', 'list', 'aliases', 'beliefs', 'triggers', 'networks']);

function canonicalize(val, type = '', seen = new WeakSet()) {
    if (val === undefined || val === null) {
        if (EMPTY_TEXT_TYPES.has(type)) return '';
        if (EMPTY_LIST_TYPES.has(type)) return [];
        return null;
    }
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    if (typeof val !== 'object') return val;
    if (seen.has(val)) return '[Circular]';
    seen.add(val);
    try {
        if (Array.isArray(val)) return val.map(x => canonicalize(x, '', seen));
        const out = {};
        for (const k of Object.keys(val).sort()) {
            if (BAD_KEYS.has(k) || val[k] === undefined) continue;
            out[k] = canonicalize(val[k], '', seen);
        }
        return out;
    } finally {
        seen.delete(val);
    }
}

function deepEqual(a, b) {
    if (a === b) return true;
    if (a == null || b == null || typeof a !== typeof b) return false;
    if (typeof a !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
        return true;
    }
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) if (!hasOwn(b, k) || !deepEqual(a[k], b[k])) return false;
    return true;
}

/** True when an item's `proposed` value differs from its `now` value. */
export function hasItemChanged(item) {
    if (!item || typeof item !== 'object') return false;
    const type = String(item.type || 'text');
    return !deepEqual(canonicalize(item.now, type), canonicalize(item.proposed, type));
}

function normalizeOptions(opts) {
    if (!Array.isArray(opts)) return [];
    const out = [];
    for (const o of opts) {
        if (Array.isArray(o) && o.length) {
            out.push({ value: cloneSanitized(o[0]), label: String(o[1] ?? o[0]), desc: o[2] != null ? String(o[2]) : '' });
        } else if (isPlain(o)) {
            out.push({ value: cloneSanitized(o.value), label: String(o.label ?? o.value ?? ''), desc: o.desc != null ? String(o.desc) : '' });
        } else if (o != null) {
            out.push({ value: cloneSanitized(o), label: String(o), desc: '' });
        }
    }
    return out;
}

/** Normalize and sanitize a single typed proposal item (returns null for unsafe/invalid keys). */
export function normalizeProposalItem(item, index = 0) {
    if (!isPlain(item)) return null;
    const hasKey = item.key != null && String(item.key).trim() !== '';
    const hasId = item.id != null && String(item.id).trim() !== '';
    const rawKey = hasKey ? String(item.key).trim() : (hasId ? String(item.id).trim() : (item.key == null && item.id == null ? `item_${index}` : ''));
    if (!rawKey || BAD_KEYS.has(rawKey)) return null;
    const rawId = hasId ? String(item.id).trim() : rawKey;
    if (!rawId || BAD_KEYS.has(rawId)) return null;
    const type = ITEM_TYPE_SET.has(item.type) ? item.type : 'text';
    const now = item.now === undefined ? null : cloneSanitized(item.now);
    const proposed = item.proposed === undefined ? null : cloneSanitized(item.proposed);
    const guess = !!item.guess;
    const disabled = !!item.disabled;
    const redacted = !!item.redacted;
    const norm = {
        id: rawId,
        key: rawKey,
        label: String(item.label || rawKey),
        type,
        group: String(item.group || ''),
        now,
        proposed,
        checked: false,
        guess,
        reason: String(item.reason || ''),
        options: normalizeOptions(item.options),
        min: parseOptNum(item.min),
        max: parseOptNum(item.max),
        step: parseOptNum(item.step),
        fields: Array.isArray(item.fields) ? cloneSanitized(item.fields) : null,
        meta: isPlain(item.meta) ? cloneSanitized(item.meta) : {},
        redacted,
        disabled,
    };
    norm.checked = item.checked !== undefined ? (!!item.checked && !disabled) : (!guess && !disabled && hasItemChanged(norm));
    return norm;
}

/** Normalize and sanitize a full proposal envelope. */
export function normalizeProposal(raw = {}) {
    const r = isPlain(raw) ? raw : {};
    const seenIds = new Set();
    const items = [];
    for (let i = 0; i < (Array.isArray(r.items) ? r.items.length : 0); i++) {
        const it = normalizeProposalItem(r.items[i], i);
        if (!it) continue;
        if (seenIds.has(it.id)) {
            let n = 2;
            while (seenIds.has(`${it.id}_${n}`)) n++;
            it.id = `${it.id}_${n}`;
        }
        seenIds.add(it.id);
        items.push(it);
    }
    return {
        id: String(r.id || randId('pr')),
        kind: String(r.kind || 'custom'),
        callKind: BUD.normalizeKind(r.callKind || 'suggest'),
        title: String(r.title || r.kind || 'AI Proposal'),
        subtitle: String(r.subtitle || ''),
        summary: String(r.summary || ''),
        why: String(r.why || ''),
        items,
        sources: Array.isArray(r.sources) ? r.sources.map(s => isPlain(s) ? {
            id: String(s.id || ''), label: String(s.label || s.id || ''),
            available: !!s.available, chars: Number(s.chars) || 0, tokens: Number(s.tokens) || 0,
            snippet: s.containsSecret ? REDACTED_TEXT : String(s.snippet || ''),
            count: Number(s.count) || 0, selected: !!s.selected, redacted: !!s.redacted,
            containsSecret: !!s.containsSecret,
        } : null).filter(Boolean) : [],
        estimate: isPlain(r.estimate) ? cloneSanitized(r.estimate) : null,
        target: r.target != null ? String(r.target) : '',
        meta: isPlain(r.meta) ? cloneSanitized(r.meta) : {},
        redacted: !!r.redacted,
        warnings: Array.isArray(r.warnings) ? r.warnings.map(x => String(x || '')).filter(Boolean) : [],
        createdAt: Number(r.createdAt) || Date.now(),
        chatEpoch: r.chatEpoch != null && Number.isFinite(Number(r.chatEpoch)) ? Number(r.chatEpoch) : null,
        chatId: r.chatId != null ? String(r.chatId) : '',
    };
}

function fmtPlain(v, depth = 0) {
    if (v == null || v === '') return '';
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    if (typeof v === 'number') return String(v);
    if (typeof v === 'string') return v;
    if (depth >= 2) return Array.isArray(v) ? `${v.length} items` : `${Object.keys(v).length} fields`;
    if (Array.isArray(v)) return v.map(x => fmtPlain(x, depth + 1)).filter(Boolean).join(', ');
    if (isPlain(v)) {
        return Object.entries(v)
            .filter(([k, x]) => !BAD_KEYS.has(k) && x != null && x !== '' && !(Array.isArray(x) && !x.length))
            .slice(0, 8)
            .map(([k, x]) => `${k}: ${fmtPlain(x, depth + 1)}`)
            .join(' · ');
    }
    return String(v);
}

/** Human-readable summary of a typed proposal item value (never emits raw JSON). */
export function summarizeValue(item, val) {
    const it = isPlain(item) ? item : { type: typeof item === 'string' ? item : 'text' };
    const type = it.type || 'text';
    if (val === undefined || val === null || val === '') return '(empty)';
    if (it.redacted && type !== 'mystery') return REDACTED_TEXT;
    const join = arr => arr.filter(Boolean).join(' · ') || '(empty)';
    switch (type) {
        case 'boolean': return val ? 'On' : 'Off';
        case 'number':
        case 'range': return String(val);
        case 'select': {
            const opts = Array.isArray(it.options) ? it.options : [];
            for (const o of opts) {
                if (o == null) continue;
                if (Array.isArray(o)) {
                    if (o.length && String(o[0]) === String(val)) return String(o[1] ?? o[0]);
                } else if (isPlain(o)) {
                    if (String(o.value) === String(val)) return String(o.label ?? o.value ?? val);
                } else if (String(o) === String(val)) {
                    return String(o);
                }
            }
            return String(val);
        }
        case 'multiselect':
        case 'tags':
        case 'list':
        case 'aliases': {
            const arr = Array.isArray(val) ? val : (typeof val === 'string' ? val.split(',') : [val]);
            const txt = arr.map(x => fmtPlain(x).trim()).filter(Boolean).join(', ');
            return txt || '(empty)';
        }
        case 'bubbles':
            return isPlain(val) ? join([val.own && `own ${val.own}`, val.theirs && `theirs ${val.theirs}`, val.why]) : String(val);
        case 'networks': {
            const list = Array.isArray(val)
                ? val
                : (isPlain(val) ? Object.entries(val).filter(([id]) => !BAD_KEYS.has(id)).map(([id, r]) => safeAssign({ id }, isPlain(r) ? r : null)) : []);
            return list.map(n => {
                if (n == null) return '';
                if (typeof n === 'string') return n.trim();
                if (typeof n !== 'object') return String(n);
                const label = n.name || n.id || '';
                return label ? `${label}${n.role ? ` (${n.role})` : ''}` : '';
            }).filter(Boolean).join(', ') || '(empty)';
        }
        case 'activity':
            return isPlain(val) ? `groups ${val.groups ?? 50}%, social ${val.social ?? 50}%, reacts ${val.reacts ?? 50}%` : String(val);
        case 'outreach':
            if (!isPlain(val)) return String(val);
            return join([
                val.enabled ? 'on' : 'off',
                val.schedule === 'every' ? `every ${val.every || 6} turns` : `${val.chance ?? 20}% chance`,
                Array.isArray(val.channels) && val.channels.length ? val.channels.join('/') : '',
                val.target ? `to ${val.target}` : '',
                val.prompt ? BUD.sliceSafeHead(String(val.prompt), 80) : '',
            ]);
        case 'beliefs': {
            const list = Array.isArray(val) ? val : [val];
            return list.map(b => isPlain(b) ? `${b.wrong ? '(mistaken) ' : ''}${b.text || ''}` : String(b || '')).filter(Boolean).join('; ') || '(empty)';
        }
        case 'work':
            return isPlain(val) ? (val.portal || val.name || val.company || val.title || '(empty)') : String(val);
        case 'entity':
            return isPlain(val) ? join([val.type, val.reach && `audience: ${val.reach}`, val.style && `voice: ${val.style}`, val.topics && `covers: ${val.topics}`]) : String(val);
        case 'secret': {
            if (!isPlain(val)) return String(val);
            const names = Array.isArray(val.names) ? val.names.filter(Boolean) : [];
            const kb = Array.isArray(val.knownBy) ? val.knownBy.filter(Boolean) : [];
            return join([names.length ? names.join(', ') : '(no secret names)', kb.length ? `known by ${kb.join(', ')}` : 'known by nobody', val.revealed ? 'revealed' : 'hidden']);
        }
        case 'memories':
            return isPlain(val) ? (val.on ? `On (${val.tokens || 400} tok/run)` : 'Off') : String(val);
        case 'feeling':
            return isPlain(val) ? join([val.a && val.b ? `${val.a} → ${val.b}` : '', `trust ${val.trust ?? 50}, warmth ${val.warmth ?? 50}, tension ${val.tension ?? 0}`, val.rel && `rel: ${val.rel}`]) : String(val);
        case 'knows': {
            if (!isPlain(val)) return String(val);
            const origin = val.from || (typeof val.source === 'string' ? val.source : '');
            return join([val.a && val.b ? `${val.a} about ${val.b}` : '', val.text, origin && `via ${origin}`]);
        }
        case 'thread':
            if (!isPlain(val)) return String(val);
            return join([(Array.isArray(val.parties) && val.parties.length ? val.parties : [val.a, val.b]).filter(Boolean).join(' & '), val.text, val.locked ? 'locked' : '']);
        case 'network':
            return isPlain(val) ? join([val.name || val.id, val.type && `[${val.type}]`, Array.isArray(val.members) && val.members.length ? `${val.members.length} members` : '', val.about]) : String(val);
        case 'group':
            return isPlain(val) ? join([`${val.icon ? val.icon + ' ' : ''}${val.name || ''}`.trim(), val.vibe && `[${val.vibe}]`, Array.isArray(val.members) ? val.members.join(', ') : '', val.desc]) : String(val);
        case 'npc':
            return isPlain(val) ? join([`${val.emoji ? val.emoji + ' ' : ''}${val.name || val.id || ''}`.trim(), val.kind && `[${val.kind}]`, val.role, val.area, val.bio && BUD.sliceSafeHead(String(val.bio), 80)]) : String(val);
        case 'mystery': {
            if (!isPlain(val)) return (it.redacted || (it.meta && (it.meta.sealed || it.meta.sealedToken || it.meta.hideFromMe))) ? REDACTED_TEXT : String(val);
            const y = isPlain(val.mystery) ? val.mystery : val;
            const sealed = !!(val.hideFromMe || y.hideFromMe || (it.meta && (it.meta.sealed || it.meta.sealedToken || it.meta.hideFromMe)) || it.redacted);
            return join([
                val.name || val.id || 'Mystery',
                y.hints && `hints: ${y.hints}`,
                y.voice && `voice: ${y.voice}`,
                sealed ? 'identity sealed (spoiler-safe)' : (y.linkedTo ? `linked: ${y.linkedTo}` : (y.truth && BUD.sliceSafeHead(String(y.truth), 80))),
            ]);
        }
        case 'rule':
            if (!isPlain(val)) return String(val);
            try {
                const sum = (val.when && val.then && val.often && val.scope) ? ruleSummary(val) : '';
                return join([val.name, val.enabled ? 'on' : 'off', sum]);
            } catch (e) {
                return join([val.name, val.enabled ? 'on' : 'off', val.then && val.then.action]);
            }
        case 'event':
            return isPlain(val) ? join([val.name, val.enabled ? 'on' : 'off', val.type && `[${val.type}]`, val.chance != null ? `${val.chance}%` : '', val.prompt && BUD.sliceSafeHead(String(val.prompt), 80)]) : String(val);
        case 'feed':
            if (!isPlain(val)) return String(val);
            return join([
                val.key || val.label,
                val.mode === 'off' || val.enabled === false ? `off${val.suggestedMode && val.suggestedMode !== 'off' ? ` (suggested: ${val.suggestedMode})` : ''}` : (val.mode === 'day' ? 'daily' : `every ${val.every || 10} msgs`),
                val.tokens && `${val.tokens} tok`,
                val.focus && `focus: ${BUD.sliceSafeHead(String(val.focus), 60)}`,
            ]);
        case 'arc':
            return isPlain(val) ? join([val.name, val.status || (val.enabled ? 'seeding' : 'dormant'), Array.isArray(val.stages) ? `${val.stages.length} stages` : '', val.lockLabel && `lock: ${val.lockLabel}`]) : String(val);
        case 'stage':
            return isPlain(val) ? join([val.name || 'Stage', val.obviousness, val.every && `every ${val.every}`, val.brief && BUD.sliceSafeHead(String(val.brief), 100)]) : String(val);
        case 'appSkin':
            return isPlain(val) ? join([`${val.icon ? val.icon + ' ' : ''}${val.label || val.id || ''}`.trim(), val.color]) : String(val);
        case 'appIdea':
        case 'appBlueprint':
            return isPlain(val) ? join([
                `${val.icon ? val.icon + ' ' : ''}${val.label || ''}`.trim(),
                val.vibe,
                Array.isArray(val.capabilities) ? (val.capabilities.length ? `perms: ${val.capabilities.join(', ')}` : 'no extra perms') : '',
                val.summary && BUD.sliceSafeHead(String(val.summary), 90),
            ]) : String(val);
        case 'appActivity':
            if (!isPlain(val)) return String(val);
            if (val.space) return join([val.space, val.enabled ? 'on' : 'off', `every ${val.every || 5} msgs`, val.who && val.who !== 'ai' ? val.who : 'AI picks', val.prompt && BUD.sliceSafeHead(String(val.prompt), 70)]);
            return join([val.context && `context: ${BUD.sliceSafeHead(String(val.context), 60)}`, val.triggers && `when: ${val.triggers}`, val.conditions && `if: ${val.conditions}`]);
        case 'triggers': {
            const list = Array.isArray(val) ? val : [];
            return list.map(t => (isPlain(t) && t.type ? triggerText(t) : '')).filter(Boolean).join('; ') || '(none)';
        }
        case 'onViewed':
            if (!isPlain(val) || val.enabled === false) return '(none)';
            return join([val.flag && `flag: ${val.flag}`, val.knows && `knows: ${BUD.sliceSafeHead(String(val.knows), 60)}`, val.eventId && `event: ${val.eventId}`, val.beat && `beat: ${BUD.sliceSafeHead(String(val.beat), 60)}`]);
        case 'lockedLine':
            if (typeof val === 'string') return val;
            return isPlain(val) ? (val.premise ? `${val.label || ''} :: ${val.premise}` : (val.label || val.line || '(empty)')) : String(val);
        case 'kv':
        case 'record':
            return fmtPlain(val) || '(empty)';
        default:
            return typeof val === 'object' ? (fmtPlain(val) || '(empty)') : String(val);
    }
}

/** Produce structured `now vs proposed` diff summaries for a list of proposal items. */
export function diffProposalItems(items) {
    const list = Array.isArray(items) ? items : [];
    const textTypes = new Set(['text', 'textarea', 'work', 'lockedLine']);
    return list.map((raw, i) => {
        const it = normalizeProposalItem(raw, i);
        if (!it) return null;
        const changed = hasItemChanged(it);
        const nowSummary = summarizeValue(it, it.now);
        const proposedSummary = summarizeValue(it, it.proposed);
        const rawTextOf = (val, summary) => {
            if (val === undefined || val === null || val === '') return '';
            if (typeof val === 'string') return val;
            if (it.type === 'work' && isPlain(val)) return String(val.portal || val.name || val.company || val.title || '');
            if (it.type === 'lockedLine' && isPlain(val)) return val.premise ? `${val.label || ''} :: ${val.premise}` : String(val.label || val.line || '');
            return summary === '(empty)' ? '' : summary;
        };
        const textDiff = (changed && !it.redacted && textTypes.has(it.type))
            ? computeTextDiff(rawTextOf(it.now, nowSummary), rawTextOf(it.proposed, proposedSummary))
            : null;
        return {
            id: it.id,
            key: it.key,
            label: it.label,
            type: it.type,
            group: it.group,
            changed,
            checked: it.checked,
            redacted: it.redacted,
            nowSummary,
            proposedSummary,
            textDiff,
        };
    }).filter(Boolean);
}

/* ------------------------------------------------------------------ epoch-guarded undo stack */

function matchesUndoCtx(entry, ctx) {
    const hasGuard = entry.chatEpoch != null || (entry.mem !== undefined && entry.mem !== null) || !!entry.chatId;
    if (!ctx || typeof ctx !== 'object') return !hasGuard;
    if (entry.chatEpoch != null) {
        if (!hasOwn(ctx, 'chatEpoch')) return false;
        const curEpoch = typeof ctx.chatEpoch === 'function' ? ctx.chatEpoch() : ctx.chatEpoch;
        if (curEpoch == null || Number(curEpoch) !== Number(entry.chatEpoch)) return false;
    }
    if (entry.mem !== undefined && entry.mem !== null) {
        if (!hasOwn(ctx, 'mem')) return false;
        const curMem = typeof ctx.mem === 'function' ? ctx.mem() : ctx.mem;
        if (curMem !== entry.mem) return false;
    }
    if (entry.chatId) {
        if (!hasOwn(ctx, 'chatId')) return false;
        const curChatId = typeof ctx.chatId === 'function' ? ctx.chatId() : ctx.chatId;
        if (String(curChatId ?? '') !== String(entry.chatId)) return false;
    }
    return true;
}

/** Create a bounded, chatEpoch/mem-guarded undo stack supporting sync and async undo handlers. */
export function createProposalUndoStack({ max = 25 } = {}) {
    const limit = Math.max(1, Math.min(200, Math.round(Number(max) || 25)));
    let entries = [];
    const busy = new Set();
    let queue = Promise.resolve();

    return {
        push(rec = {}) {
            if (!rec || typeof rec.undo !== 'function') return '';
            const id = String(rec.id || randId('pu'));
            entries.push({
                id,
                label: String(rec.label || rec.kind || 'AI proposal'),
                kind: String(rec.kind || 'custom'),
                chatId: rec.chatId != null ? String(rec.chatId) : '',
                chatEpoch: rec.chatEpoch != null && Number.isFinite(Number(rec.chatEpoch)) ? Number(rec.chatEpoch) : null,
                mem: rec.mem !== undefined ? rec.mem : null,
                undo: rec.undo,
                meta: isPlain(rec.meta) ? cloneSanitized(rec.meta) : {},
                at: Date.now(),
            });
            if (entries.length > limit) entries = entries.slice(entries.length - limit);
            return id;
        },
        async undo(id = null, ctx = {}) {
            const idx = id
                ? entries.findIndex(e => e.id === id)
                : entries.length - 1;
            if (idx < 0) return { ok: false, reason: 'not-found', error: 'Nothing to undo.' };
            const entry = entries[idx];
            if (busy.has(entry)) return { ok: false, reason: 'busy', error: 'Undo is already in progress.' };
            if (!matchesUndoCtx(entry, ctx)) {
                return { ok: false, aborted: true, reason: 'chat-changed', error: 'Chat changed; cannot undo this change.' };
            }
            const settings = ctx && typeof ctx === 'object' ? (typeof ctx.settings === 'function' ? ctx.settings() : ctx.settings) : null;
            busy.add(entry);
            const run = async () => {
                try {
                    if (!entries.includes(entry)) {
                        return { ok: false, reason: 'not-found', error: 'Nothing to undo.' };
                    }
                    if (!matchesUndoCtx(entry, ctx)) {
                        return { ok: false, aborted: true, reason: 'chat-changed', error: 'Chat changed; cannot undo this change.' };
                    }
                    const res = await entry.undo(ctx);
                    if (!matchesUndoCtx(entry, ctx)) {
                        entries = entries.filter(e => e !== entry);
                        return { ok: false, aborted: true, reason: 'chat-changed', error: 'Chat changed during undo.' };
                    }
                    if (isPlain(res) && res.ok === false) {
                        if (res.aborted) entries = entries.filter(e => e !== entry);
                        const out = safeAssign({ id: entry.id, label: entry.label, kind: entry.kind }, res, { ok: false });
                        if (out.error != null) out.error = scrubCredentials(String(out.error), settings);
                        return out;
                    }
                    entries = entries.filter(e => e !== entry);
                    return { ok: true, id: entry.id, label: entry.label, kind: entry.kind };
                } catch (err) {
                    if (isProposalAbort(err) || !matchesUndoCtx(entry, ctx)) {
                        entries = entries.filter(e => e !== entry);
                        return { ok: false, aborted: true, reason: 'chat-changed', error: 'Chat changed during undo.' };
                    }
                    return { ok: false, reason: 'error', error: scrubCredentials(String((err && err.message) || err), settings) };
                } finally {
                    busy.delete(entry);
                }
            };
            const task = queue.then(run, run);
            queue = task.then(() => {}, () => {});
            return task;
        },
        list(ctx = null) {
            return entries
                .filter(e => ctx === null || ctx === undefined || matchesUndoCtx(e, ctx))
                .slice()
                .reverse()
                .map(e => ({ id: e.id, label: e.label, kind: e.kind, chatId: e.chatId, at: e.at, meta: cloneSanitized(e.meta) }));
        },
        clear() {
            const n = entries.length;
            entries = [];
            return n;
        },
    };
}

/* ------------------------------------------------------------------ scope-aware settings snapshot */

function hasOwnPath(obj, parts) {
    let cur = obj;
    for (const k of parts) {
        if (!cur || typeof cur !== 'object' || BAD_KEYS.has(k) || !hasOwn(cur, k)) return false;
        cur = cur[k];
    }
    return true;
}

function deleteOwnPath(obj, parts) {
    if (!obj || !parts.length) return;
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        const k = parts[i];
        if (!cur || typeof cur !== 'object' || BAD_KEYS.has(k) || !hasOwn(cur, k)) return;
        cur = cur[k];
    }
    const leaf = parts[parts.length - 1];
    if (cur && typeof cur === 'object' && !BAD_KEYS.has(leaf)) delete cur[leaf];
}

/** Snapshot non-secret leaf setting paths across both chat overrides and global settings, returning an epoch-guarded restore fn. */
export function snapshotSettingPaths(host, paths, { scope = '', forceRawPaths = null } = {}) {
    const snap = hostSnapshot(host);
    const m = snap.m;
    const s = readHostSettings(host);
    const raw = typeof host.rawSettings === 'function' ? host.rawSettings() : s;
    const isOvFn = typeof host.isOverridden === 'function' ? host.isOverridden : null;
    const ovRoot = m && isPlain(m.settingsOverride) ? m.settingsOverride : null;
    const effScope = (scope === 'chat' || scope === 'global') ? scope : ((host && host.state && host.state.settingsScope) || 'global');
    const forceRaw = forceRawPaths ? new Set(forceRawPaths) : null;
    const snaps = [];
    const seen = new Set();
    for (const p of paths || []) {
        const path = String(p || '').trim();
        if (!path || seen.has(path) || isForbiddenSettingPath(path)) continue;
        const parts = path.split('.');
        const hadRaw = hasOwnPath(raw, parts);
        const rawCur = hadRaw ? BUD.readPath(raw, path) : undefined;
        if (hasForbiddenNestedKey(rawCur, parts)) continue;
        seen.add(path);
        const wasOv = isOvFn ? !!isOvFn(path) : (ovRoot ? hasOwnPath(ovRoot, parts) : false);
        const ovVal = wasOv && ovRoot ? stripForbiddenSettingValue(cloneSanitized(BUD.readPath(ovRoot, path)), parts) : undefined;
        const rawVal = hadRaw ? stripForbiddenSettingValue(cloneSanitized(rawCur), parts) : undefined;
        snaps.push({ path, parts, wasOv, ovVal, hadRaw, rawVal, forceRaw: !!(forceRaw && forceRaw.has(path)) });
    }
    return () => {
        if (!snap.alive()) {
            return { ok: false, aborted: true, reason: 'chat-changed', error: 'Chat changed; cannot restore settings.' };
        }
        const curRaw = typeof host.rawSettings === 'function' ? host.rawSettings() : readHostSettings(host);
        const curM = readHostMem(host);
        const hasOvApi = typeof host.ovSet === 'function' && typeof host.ovClear === 'function';
        for (const sn of snaps) {
            const curRawVal = hasOwnPath(curRaw, sn.parts) ? BUD.readPath(curRaw, sn.path) : undefined;
            const isLeaf = !isPlain(sn.rawVal) && !isPlain(sn.ovVal) && !isPlain(curRawVal);
            const wroteOnlyOv = hasOvApi && isLeaf && (effScope === 'chat' || (sn.wasOv && !sn.forceRaw));
            if (!wroteOnlyOv && !hasForbiddenNestedKey(curRawVal, sn.parts)) {
                if (sn.hadRaw) BUD.writePath(curRaw, sn.path, cloneSanitized(sn.rawVal));
                else deleteOwnPath(curRaw, sn.parts);
            }
            if (hasOvApi) {
                if (sn.wasOv) host.ovSet(sn.parts, cloneSanitized(sn.ovVal));
                else if (isOvFn ? isOvFn(sn.path) : (curM && isPlain(curM.settingsOverride) && hasOwnPath(curM.settingsOverride, sn.parts))) {
                    host.ovClear(sn.parts);
                }
            } else if (curM && isPlain(curM.settingsOverride)) {
                if (sn.wasOv) BUD.writePath(curM.settingsOverride, sn.path, cloneSanitized(sn.ovVal));
                else deleteOwnPath(curM.settingsOverride, sn.parts);
            }
        }
        if (typeof host.saveSettings === 'function') host.saveSettings();
        if (typeof host.saveMemory === 'function' && curM) host.saveMemory();
        if (typeof host.updateInjection === 'function') host.updateInjection();
        if (typeof host.syncSettingsUi === 'function') { try { host.syncSettingsUi(); } catch (e) { /* ignore */ } }
        return { ok: true };
    };
}

function withSettingsScope(host, scope, fn) {
    const hasScope = !!(host && host.state && (scope === 'chat' || scope === 'global'));
    const prevScope = hasScope ? host.state.settingsScope : undefined;
    if (hasScope) host.state.settingsScope = scope;
    try {
        return fn();
    } finally {
        if (hasScope) host.state.settingsScope = prevScope;
    }
}

/** Write non-secret leaf setting entries through `host.S()` (honoring `settingsScope`), returning `{ count, restore }`. */
export function applySettingPaths(host, entries, { scope = '' } = {}) {
    const s = readHostSettings(host);
    const raw = typeof host.rawSettings === 'function' ? host.rawSettings() : s;
    const effScope = (scope === 'chat' || scope === 'global') ? scope : ((host && host.state && host.state.settingsScope) || 'global');
    const valid = [];
    for (const [path, val] of entries || []) {
        const p = String(path || '').trim();
        if (!p || isForbiddenSettingPath(p)) continue;
        const parts = p.split('.');
        if (hasOwnPath(raw, parts) && hasForbiddenNestedKey(BUD.readPath(raw, p), parts)) continue;
        valid.push([p, stripForbiddenSettingValue(cloneSanitized(val), parts)]);
    }
    const restore = snapshotSettingPaths(host, valid.map(([p]) => p), { scope });
    if (!valid.length) return { count: 0, restore };
    if (effScope === 'chat' && !readHostMem(host) && typeof host.ovSet === 'function') {
        return { count: 0, restore };
    }
    withSettingsScope(host, scope, () => {
        for (const [p, v] of valid) {
            if (v === undefined) deleteOwnPath(s, p.split('.'));
            else BUD.writePath(s, p, v);
        }
    });
    if (typeof host.saveSettings === 'function') host.saveSettings();
    if (typeof host.updateInjection === 'function') host.updateInjection();
    if (typeof host.syncSettingsUi === 'function') { try { host.syncSettingsUi(); } catch (e) { /* ignore */ } }
    return { count: valid.length, restore };
}

/* ------------------------------------------------------------------ API-mix & budget presets */

const PRESET_LABELS = Object.assign({}, SETTING_LABEL, {
    'ai.maxContextChars': 'Max story context (chars)',
    'ai.maxPromptChars': 'Max prompt cap (chars, 0 = off)',
    'ai.appTokens': 'Custom app build max tokens',
    'ai.tiers.fast.maxContextChars': 'Fast tier context cap (chars)',
    'ai.tiers.fast.maxPromptChars': 'Fast tier prompt cap (chars)',
    'ai.tiers.fast.retry429': 'Fast tier 429 retries',
    'ai.tiers.fast.backoffMs': 'Fast tier retry backoff (ms)',
    'ai.tiers.standard.maxContextChars': 'Standard tier context cap (chars)',
    'ai.tiers.strong.maxContextChars': 'Strong tier context cap (chars)',
    'ai.tiers.coding.maxContextChars': 'Coding tier context cap (chars)',
    'budget.perMessage': 'Background ceiling per message (tokens, 0 = off)',
    'budget.maxCallsPerTurn': 'Max background calls per turn (0 = off)',
    'budget.overflow': 'When over background ceiling',
    'copilot.ai': 'Co-pilot AI ideas',
    'images.enabled': 'Image generation',
    'offscreenLife.enabled': 'Live off-screen phones',
    'automations.combine': 'Combine due automations',
    'automations.combinedMax': 'Combined automation max tokens',
    'context.castScope': 'Cast sent to phone AI',
    'web.hintTokens': 'Relationship dynamics hint (tokens)',
    'canon.check': 'Canon conflict checks',
    'events.tokens': 'Event reply max tokens',
    'outreach.tokens': 'Outreach reply max tokens',
    'rules.tokens': 'Rule reply max tokens',
});

const FREE_TIERS = {
    expand: 'fast', replies: 'fast', calls: 'fast', search: 'fast', actions: 'fast',
    appfill: 'fast', profiles: 'fast', suggest: 'fast', scan: 'fast', pictures: 'fast', 'app-ai': 'fast',
    world: 'fast', quests: 'fast', 'secret-brief': 'fast', mystery: 'fast',
    weave: 'fast', events: 'fast', combined: 'fast', outreach: 'fast', presence: 'fast',
    rules: 'fast', watcher: 'fast', canon: 'fast', memories: 'fast', cadence: 'fast',
    'offscreen-life': 'fast', offscreen: 'fast', news: 'fast', forum: 'fast',
    'feed:social': 'fast', 'feed:world': 'fast', 'feed:calendar': 'fast', 'feed:jobs': 'fast', lore: 'fast',
    // Route apps/app-edit and other to fast so an unset coding tier does not inherit a paid strong tier.
    copilot: 'fast', backlog: 'fast', other: 'fast', apps: 'fast', 'app-edit': 'fast',
};

const HYBRID_TIERS = {
    weave: 'fast', events: 'fast', combined: 'fast', outreach: 'fast', presence: 'fast',
    rules: 'fast', watcher: 'fast', canon: 'fast', memories: 'fast', cadence: 'fast',
    'offscreen-life': 'fast', offscreen: 'fast', news: 'fast', forum: 'fast',
    'feed:social': 'fast', 'feed:world': 'fast', 'feed:calendar': 'fast', 'feed:jobs': 'fast', lore: 'fast',
    copilot: 'fast', backlog: 'fast', search: 'fast', scan: 'fast', pictures: 'fast', 'app-ai': 'fast',
    expand: 'standard', replies: 'standard', calls: 'standard', actions: 'standard',
    appfill: 'standard', profiles: 'standard', suggest: 'standard', other: 'standard',
    world: 'strong', quests: 'strong', mystery: 'strong', 'secret-brief': 'strong',
    apps: 'coding', 'app-edit': 'coding',
};

const FULL_TIERS = {
    search: 'fast', scan: 'fast', pictures: 'fast', 'app-ai': 'fast', weave: 'fast',
    watcher: 'fast', canon: 'fast', cadence: 'fast', offscreen: 'fast',
    news: 'fast', forum: 'fast', 'feed:social': 'fast', 'feed:world': 'fast', 'feed:calendar': 'fast', 'feed:jobs': 'fast',
    copilot: 'fast', backlog: 'fast',
    expand: 'standard', replies: 'standard', calls: 'standard', actions: 'standard',
    appfill: 'standard', suggest: 'standard', events: 'standard', combined: 'standard',
    outreach: 'standard', presence: 'standard', rules: 'standard', lore: 'standard', 'offscreen-life': 'standard', other: 'standard',
    profiles: 'strong', memories: 'strong', world: 'strong', quests: 'strong', mystery: 'strong', 'secret-brief': 'strong',
    apps: 'coding', 'app-edit': 'coding',
};

export const API_MIX_PRESETS = Object.freeze({
    free: Object.freeze({
        key: 'free',
        label: 'Free / Low-Context',
        about: 'Tight context and reply caps, conservative background cadence, and fast/low-cost routing with 429 retries.',
        set: Object.freeze(Object.assign({}, TIER_SET.light, {
            'ai.maxContextChars': 12000,
            'ai.maxPromptChars': 16000,
            'ai.appTokens': 4000,
            'ai.tiers.fast.maxContextChars': 10000,
            'ai.tiers.fast.maxPromptChars': 14000,
            'ai.tiers.fast.retry429': 2,
            'ai.tiers.fast.backoffMs': 1500,
            'ai.tiers.standard.maxContextChars': 12000,
            'ai.tiers.strong.maxContextChars': 12000,
            'ai.tiers.coding.maxContextChars': 12000,
            'budget.perMessage': 6000,
            'budget.maxCallsPerTurn': 1,
            'budget.overflow': 'defer',
            'watcher.every': 8,
            'copilot.ai': false,
            'images.enabled': false,
            'offscreenLife.enabled': false,
            'automations.combine': true,
            'automations.combinedMax': 1400,
            'context.castScope': 'scene',
            'web.hintTokens': 100,
            'canon.check': false,
            'events.tokens': 800,
            'outreach.tokens': 600,
            'rules.tokens': 600,
        })),
        tierByKind: Object.freeze(FREE_TIERS),
    }),
    hybrid: Object.freeze({
        key: 'hybrid',
        label: 'Hybrid: free background + paid strong/coding',
        about: 'Lean fast tier for background tasks, standard for daily phone play, strong for complex narrative, and coding for custom apps.',
        set: Object.freeze(Object.assign({}, TIER_SET.balanced, {
            'ai.maxContextChars': 24000,
            'ai.maxPromptChars': 0,
            'ai.appTokens': 8000,
            'ai.tiers.fast.maxContextChars': 12000,
            'ai.tiers.fast.maxPromptChars': 18000,
            'ai.tiers.fast.retry429': 2,
            'ai.tiers.fast.backoffMs': 1500,
            'ai.tiers.standard.maxContextChars': 24000,
            'ai.tiers.strong.maxContextChars': 40000,
            'ai.tiers.coding.maxContextChars': 48000,
            'budget.perMessage': 12000,
            'budget.maxCallsPerTurn': 2,
            'budget.overflow': 'defer',
            'watcher.every': 5,
            'copilot.ai': false,
            'automations.combine': true,
            'automations.combinedMax': 2400,
            'context.castScope': 'scene',
            'web.hintTokens': 150,
            'canon.check': true,
            'events.tokens': 1200,
            'outreach.tokens': 900,
            'rules.tokens': 900,
        })),
        tierByKind: Object.freeze(HYBRID_TIERS),
    }),
    full: Object.freeze({
        key: 'full',
        label: 'Full Quality',
        about: 'Richer context and reply caps, frequent continuity tracking, and strong/coding tiers for narrative depth and apps.',
        set: Object.freeze(Object.assign({}, TIER_SET.max, {
            'ai.maxContextChars': 48000,
            'ai.maxPromptChars': 0,
            'ai.appTokens': 12000,
            'ai.tiers.fast.maxContextChars': 24000,
            'ai.tiers.fast.maxPromptChars': null,
            'ai.tiers.standard.maxContextChars': 40000,
            'ai.tiers.strong.maxContextChars': 64000,
            'ai.tiers.coding.maxContextChars': 64000,
            'budget.perMessage': 0,
            'budget.maxCallsPerTurn': 4,
            'budget.overflow': 'defer',
            'watcher.every': 3,
            'copilot.ai': true,
            'automations.combine': true,
            'automations.combinedMax': 3600,
            'context.castScope': 'scene',
            'web.hintTokens': 250,
            'canon.check': true,
            'events.tokens': 1600,
            'outreach.tokens': 1200,
            'rules.tokens': 1200,
        })),
        tierByKind: Object.freeze(FULL_TIERS),
    }),
});
export const API_MIX_PRESET_KEYS = Object.freeze(Object.keys(API_MIX_PRESETS));

const PRESET_SELECT_OPTS = {
    'ai.expansion': [['faithful', 'Faithful'], ['light', 'Light'], ['rich', 'Rich']],
    'budget.overflow': [['defer', 'Defer to next turn'], ['allow', 'Allow and warn']],
    'context.castScope': [['scene', 'Scene only'], ['all', 'Whole cast']],
};

/** Return typed `now vs proposed` items for an API-mix & budget preset (never exposes API keys/URLs). */
export function previewApiMixPreset(key, settings = {}, opts = {}) {
    const k = String(key || '').trim().toLowerCase();
    if (!hasOwn(API_MIX_PRESETS, k)) return [];
    const preset = API_MIX_PRESETS[k];
    const o = isPlain(opts) ? opts : {};
    const items = [];
    for (const [path, val] of Object.entries(preset.set)) {
        if (isForbiddenSettingPath(path)) continue;
        const now = BUD.readPath(settings, path);
        const type = typeof val === 'boolean' ? 'boolean'
            : (hasOwn(PRESET_SELECT_OPTS, path) ? 'select' : (typeof val === 'number' || val === null ? 'number' : 'text'));
        items.push(normalizeProposalItem({
            id: path,
            key: path,
            label: PRESET_LABELS[path] || path,
            type,
            group: path.startsWith('budget.') ? 'Budget' : (path.startsWith('ai.tiers.') ? 'Tier limits' : 'Context & cadence'),
            now: now === undefined ? null : now,
            proposed: val,
            options: hasOwn(PRESET_SELECT_OPTS, path) ? PRESET_SELECT_OPTS[path] : [],
        }));
    }
    if (o.includeRouting !== false) {
        const curMap = {};
        const rawTbk = (settings && settings.ai && isPlain(settings.ai.tierByKind)) ? settings.ai.tierByKind : {};
        for (const ck of Object.keys(preset.tierByKind)) {
            curMap[ck] = (hasOwn(rawTbk, ck) && BUD.AI_TIERS.includes(rawTbk[ck])) ? rawTbk[ck] : BUD.kindMeta(ck).tier;
        }
        items.push(normalizeProposalItem({
            id: 'ai.tierByKind',
            key: 'ai.tierByKind',
            label: 'Call-kind tier routing',
            type: 'kv',
            group: 'Routing',
            now: curMap,
            proposed: Object.assign({}, preset.tierByKind),
            options: BUD.AI_TIERS.map(t => [t, (BUD.TIER_META[t] && BUD.TIER_META[t].label) || t]),
        }));
    }
    if (isPlain(o.tierProfiles)) {
        for (const tier of BUD.AI_TIERS) {
            if (!hasOwn(o.tierProfiles, tier) || o.tierProfiles[tier] === undefined) continue;
            const pid = String(o.tierProfiles[tier] || '').trim();
            const isInherit = !pid || pid === 'inherit';
            const srcPath = `ai.tiers.${tier}.source`;
            const pidPath = `ai.tiers.${tier}.profileId`;
            items.push(normalizeProposalItem({
                id: srcPath, key: srcPath,
                label: `${tier} tier source`, type: 'select', group: 'Tier profiles',
                now: BUD.readPath(settings, srcPath) || 'inherit',
                proposed: isInherit ? 'inherit' : 'profile',
                options: [['inherit', 'Inherit'], ['profile', 'Connection profile'], ['main', 'Main AI'], ['custom', 'Custom endpoint']],
            }));
            items.push(normalizeProposalItem({
                id: pidPath, key: pidPath,
                label: `${tier} tier profile`, type: 'text', group: 'Tier profiles',
                now: BUD.readPath(settings, pidPath) || '',
                proposed: isInherit ? '' : pid,
            }));
        }
    }
    return items.filter(Boolean);
}

const TIER_SOURCE_SET = new Set(['inherit', 'profile', 'main', 'custom']);
const TIER_PROFILE_PATHS = new Map(BUD.AI_TIERS.flatMap(tier => [
    [`ai.tiers.${tier}.source`, 'source'],
    [`ai.tiers.${tier}.profileId`, 'profileId'],
]));
const NULLABLE_TIER_LIMIT_RE = /^ai\.tiers\.[^.]+\.(?:maxContextChars|maxPromptChars)$/;
const PATH_TO_CAP_KIND = new Map(
    BUD.CALL_KIND_LIST.filter(km => km && km.settingsPath).map(km => [km.settingsPath, km.key]),
);

function validatePresetValue(path, val, preset) {
    const tpKind = TIER_PROFILE_PATHS.get(path);
    if (tpKind === 'source') {
        const sv = typeof val === 'string' ? val.trim() : '';
        return TIER_SOURCE_SET.has(sv) ? { ok: true, value: sv } : { ok: false };
    }
    if (tpKind === 'profileId') {
        if (val === null || val === undefined) return { ok: true, value: '' };
        if (typeof val !== 'string') return { ok: false };
        return { ok: true, value: val.trim().slice(0, 120) };
    }
    if (hasOwn(PRESET_SELECT_OPTS, path)) {
        return typeof val === 'string' && PRESET_SELECT_OPTS[path].some(opt => opt[0] === val)
            ? { ok: true, value: val }
            : { ok: false };
    }
    if (!hasOwn(preset.set, path)) return { ok: false };
    const defVal = preset.set[path];
    if (typeof defVal === 'boolean') {
        return typeof val === 'boolean' ? { ok: true, value: val } : { ok: false };
    }
    if (typeof defVal === 'number' || defVal === null) {
        if (NULLABLE_TIER_LIMIT_RE.test(path) && (val === null || (typeof val === 'string' && !val.trim()))) {
            return { ok: true, value: null };
        }
        const n = parseOptNum(val);
        if (n === null || n < 0) return { ok: false };
        let r = Math.round(n);
        if (path.endsWith('.retry429')) r = Math.min(BUD.MAX_RETRY_429, r);
        else if (path.endsWith('.backoffMs')) r = Math.min(BUD.MAX_BACKOFF_MS, r);
        return { ok: true, value: r };
    }
    return typeof val === 'string' ? { ok: true, value: val } : { ok: false };
}

/** Apply an API-mix & budget preset honoring `settingsScope`, preserving all credentials, and pushing an undo entry. */
export function applyApiMixPreset(host, key, opts = {}) {
    const k = String(key || '').trim().toLowerCase();
    if (!hasOwn(API_MIX_PRESETS, k)) return { ok: false, appliedCount: 0, undoId: '', error: `Unknown API-mix preset "${String(key || '')}".` };
    const o = isPlain(opts) ? opts : {};
    const snap = hostSnapshot(host);
    const effScope = (o.scope === 'chat' || o.scope === 'global')
        ? o.scope
        : ((host && host.state && host.state.settingsScope) || 'global');
    if (effScope === 'chat' && !snap.m) {
        return { ok: false, preset: k, appliedCount: 0, undoId: '', error: 'No active chat for chat-scoped settings.' };
    }
    const s = readHostSettings(host);
    const preset = API_MIX_PRESETS[k];
    const preview = previewApiMixPreset(k, s, o);
    const allowedPaths = new Set(preview.map(it => it.key));
    const chosen = Array.isArray(o.items)
        ? o.items.filter(it => {
            if (!it || it.checked === false) return false;
            const p = String(it.key || it.id);
            return allowedPaths.has(p) || TIER_PROFILE_PATHS.has(p);
        })
        : preview.filter(it => o.onlyChanged ? it.checked : true);

    const plainEntries = [];
    const capEntries = [];
    for (const it of chosen) {
        const path = String(it.key || it.id);
        if (isForbiddenSettingPath(path)) continue;
        if (path === 'ai.tierByKind') {
            if (!isPlain(it.proposed)) continue;
            for (const [ck, tier] of Object.entries(it.proposed)) {
                if (!isSafeKey(ck) || !hasOwn(BUD.CALL_KINDS, ck) || !BUD.AI_TIERS.includes(tier)) continue;
                plainEntries.push([`ai.tierByKind.${ck}`, tier]);
            }
            continue;
        }
        const checked = validatePresetValue(path, it.proposed, preset);
        if (!checked.ok) continue;
        const capKind = PATH_TO_CAP_KIND.get(path);
        if (capKind) capEntries.push([path, capKind, checked.value]);
        else plainEntries.push([path, checked.value]);
    }
    const tkPaths = capEntries.map(([, ck]) => `ai.tokensByKind.${ck}`);
    const allPaths = [...plainEntries.map(([p]) => p), ...capEntries.map(([p]) => p), ...tkPaths];
    const restore = snapshotSettingPaths(host, allPaths, { scope: effScope, forceRawPaths: tkPaths });
    const count = plainEntries.length + capEntries.length;
    if (count > 0) {
        withSettingsScope(host, effScope, () => {
            for (const [p, v] of plainEntries) {
                if (v === undefined) deleteOwnPath(s, p.split('.'));
                else BUD.writePath(s, p, v);
            }
            for (const [, ck, v] of capEntries) {
                BUD.setKindCap(s, snap.m, ck, v);
            }
        });
        if (typeof host.saveSettings === 'function') host.saveSettings();
        if (typeof host.updateInjection === 'function') host.updateInjection();
        if (typeof host.syncSettingsUi === 'function') { try { host.syncSettingsUi(); } catch (e) { /* ignore */ } }
    }
    let undoId = '';
    const stack = readHostUndoStack(host);
    if (count > 0 && o.recordUndo !== false && stack) {
        undoId = stack.push({
            label: `API-mix preset: ${preset.label}`,
            kind: 'apiMixPreset',
            chatId: snap.chatId,
            chatEpoch: snap.epoch,
            mem: snap.m,
            undo: restore,
            meta: { preset: k, appliedCount: count },
        });
    }
    return { ok: true, preset: k, appliedCount: count, undoId, undo: restore, items: preview };
}

/* ------------------------------------------------------------------ Phase 6A / 6C extension hooks */

let _themeProvider = null;
let _optInAppsProvider = null;

/** Register (or clear with `null`) the Phase 6A theme-proposal extension provider. */
export function registerThemeProposeProvider(provider) {
    if (provider === null || provider === undefined) { _themeProvider = null; return null; }
    if (typeof provider !== 'object' || Array.isArray(provider)) {
        throw new Error('Theme propose provider must be an object or null.');
    }
    _themeProvider = provider;
    return _themeProvider;
}

export function getThemeProposeProvider() {
    return _themeProvider;
}

/** Register (or clear with `null`) the Phase 6C opt-in base-apps provider callback. */
export function registerOptInAppsProvider(fn) {
    if (fn === null || fn === undefined) { _optInAppsProvider = null; return null; }
    if (typeof fn !== 'function') {
        throw new Error('Opt-in apps provider must be a function or null.');
    }
    _optInAppsProvider = fn;
    return _optInAppsProvider;
}

export function getOptInAppsProvider() {
    return _optInAppsProvider;
}

/** List toggleable built-in/opt-in base apps (defaults + any Phase 6C provider entries). */
export function listOptInApps(host) {
    const s = readHostSettings(host);
    const m = readHostMem(host);
    const ap = (m && isPlain(m.appProfiles)) ? m.appProfiles : {};
    const out = [];
    const seen = new Set();
    const push = row => {
        if (!row || !isSafeKey(row.id) || seen.has(row.id)) return;
        seen.add(row.id);
        out.push(row);
    };
    const calMode = (s && s.feeds && s.feeds.schedule && s.feeds.schedule.calendar && s.feeds.schedule.calendar.mode) || 'off';
    push({
        id: 'weather',
        label: 'Weather',
        icon: '🌤️',
        desc: 'Shared 7-day forecast (no AI call).',
        enabled: !(s && s.weather && s.weather.enabled === false),
        kind: 'setting',
        settingsPath: 'weather.enabled',
    });
    push({
        id: 'calendar',
        label: 'Calendar',
        icon: '🗓️',
        desc: 'Shared world dates and events feed.',
        enabled: calMode !== 'off',
        kind: 'calendar-feed',
        settingsPath: 'feeds.schedule.calendar.mode',
    });
    const base = typeof host?.homeApps === 'function' ? (host.homeApps() || []) : [];
    for (const a of base) {
        if (!a || !isSafeKey(a.id) || CORE_UNTOGGLEABLE_TYPES.has(a.type) || a.id === 'weather' || a.id === 'calendar' || a.type === 'weather' || a.type === 'calendar') continue;
        const prof = hasOwn(ap, a.id) && isPlain(ap[a.id]) ? ap[a.id] : null;
        push({
            id: a.id,
            label: String(a.label || a.id),
            icon: String(a.icon || '📱'),
            desc: `Base ${a.type || 'phone'} app.`,
            enabled: !(prof && prof.disabled),
            kind: 'base-app',
        });
    }
    if (typeof _optInAppsProvider === 'function') {
        try {
            const extra = _optInAppsProvider({ host, m, s });
            for (const row of Array.isArray(extra) ? extra : []) {
                if (!isPlain(row) || !isSafeKey(row.id)) continue;
                if (seen.has(row.id)) {
                    const idx = out.findIndex(x => x.id === row.id);
                    if (idx >= 0) out[idx] = safeAssign({}, out[idx], row);
                } else {
                    push(safeAssign({ kind: 'provider', enabled: !!row.enabled, label: row.id, icon: '📱', desc: '' }, row));
                }
            }
        } catch (e) { /* keep defaults if provider throws */ }
    }
    return out;
}

/* ------------------------------------------------------------------ generic runProposal & applyProposal */

const _appliersByKind = new Map();
const _appliersByProposal = new WeakMap();
const _memByProposal = new WeakMap();
const _memByProposalId = new Map();
const MAX_BOUND_PROPOSAL_IDS = 200;

const isAlwaysRedactedKind = (kind, callOpts) => (
    kind === 'secret-brief'
    || kind === 'quests'
    || (kind === 'mystery' && (!callOpts || callOpts.hideFromMe !== false))
);

export function registerProposalApplier(kind, fn) {
    const k = String(kind || '').trim();
    if (!k || BAD_KEYS.has(k)) return;
    if (typeof fn === 'function') _appliersByKind.set(k, fn);
    else _appliersByKind.delete(k);
}

export function getProposalApplier(kind) {
    return _appliersByKind.get(String(kind || '').trim()) || null;
}

export function bindProposalApplier(proposal, fn) {
    if (proposal && typeof proposal === 'object' && typeof fn === 'function') {
        _appliersByProposal.set(proposal, fn);
    }
    return proposal;
}

/** Bind a proposal object (and its ID via `WeakRef` for cloned copies) to the active chat memory instance. */
export function bindProposalMemory(proposal, mem) {
    if (proposal && typeof proposal === 'object' && mem && typeof mem === 'object') {
        _memByProposal.set(proposal, mem);
        if (typeof proposal.id === 'string' && proposal.id && typeof WeakRef === 'function') {
            _memByProposalId.delete(proposal.id);
            _memByProposalId.set(proposal.id, new WeakRef(mem));
            while (_memByProposalId.size > MAX_BOUND_PROPOSAL_IDS) {
                _memByProposalId.delete(_memByProposalId.keys().next().value);
            }
        }
    }
    return proposal;
}

/** Copy applier and memory `WeakMap` bindings from `from` onto a cloned proposal `to`. */
export function copyProposalBindings(from, to) {
    if (!from || typeof from !== 'object' || !to || typeof to !== 'object') return to;
    if (_appliersByProposal.has(from)) _appliersByProposal.set(to, _appliersByProposal.get(from));
    if (_memByProposal.has(from)) bindProposalMemory(to, _memByProposal.get(from));
    return to;
}

function isTrustedPublicCollection(col, snap) {
    const meta = _collectedMeta.get(col);
    return !!(
        meta
        && meta.publicOnly === true
        && !meta.allowSecrets
        && !meta.allowHiddenMystery
        && !meta.containsSecret
        && meta.epoch === snap.epoch
        && meta.m === snap.m
        && meta.text === col.text
        && meta.sourcesRef === col.sources
        && Array.isArray(col.sources)
        && col.sources.length === meta.rows.length
        && meta.rows.every((rt, i) => {
            const cur = col.sources[i];
            return cur && cur.id === rt.id && cur.selected === rt.selected && cur.text === rt.text && cur.snippet === rt.snippet && !cur.containsSecret;
        })
    );
}

/**
 * Run a user-triggered AI proposal spec with source collection, zero-call `estimateOnly`/`dryRun`,
 * `chatEpoch`/`mem()` guards, `BAD_KEYS` sanitization, and `redactLog` support.
 */
export async function runProposal(host, spec, opts = {}) {
    if (!spec || typeof spec !== 'object' || typeof spec.buildPrompt !== 'function' || typeof spec.parse !== 'function') {
        return { ok: false, proposal: null, error: 'Invalid proposal spec.', aborted: false };
    }
    const o = isPlain(opts) ? opts : {};
    const snap = hostSnapshot(host);
    const m = snap.m;
    const s = readHostSettings(host);
    if (!m && !spec.allowNoMem) {
        return { ok: false, proposal: null, error: 'No active chat.', aborted: false };
    }
    const callKind = BUD.normalizeKind(spec.callKind || 'suggest');
    const tierOverride = String(o.tierOverride || o.tier || '').trim();
    const profileIdOverride = String(o.profileIdOverride || o.profileId || '').trim();
    const isPreviewOnly = !!(o.estimateOnly || o.dryRun);
    const specSrcOpts = isPlain(spec.sourceOpts) ? spec.sourceOpts : {};
    const effPublicOnly = !!(spec.publicOnly || specSrcOpts.publicOnly || o.publicOnly);
    const baseRedact = !!(spec.redactLog || specSrcOpts.redactLog || o.redactLog);
    const wantSecrets = !effPublicOnly && !!(spec.includeSecrets || specSrcOpts.includeSecrets || o.includeSecrets);
    const wantHiddenMystery = !effPublicOnly && !!(spec.includeHiddenMystery || specSrcOpts.includeHiddenMystery || o.includeHiddenMystery);
    const secretsOptedIn = wantSecrets && baseRedact;
    const sigAborted = () => !!(o.signal && o.signal.aborted);
    const abortRes = (err = null) => {
        if (!snap.alive() || (err && err.chatChanged)) {
            return { ok: false, proposal: null, error: 'Chat changed.', aborted: true };
        }
        if (sigAborted() || (err && err.name === 'AbortError')) {
            return { ok: false, proposal: null, error: 'Request cancelled.', aborted: true, cancelled: true };
        }
        return { ok: false, proposal: null, error: 'Chat changed.', aborted: true };
    };
    if (sigAborted() || !snap.alive()) return abortRes();

    try {
        let collected = { sources: [], text: '', totalChars: 0, totalTokens: 0, redacted: baseRedact, containsSecret: false };
        if (!spec.skipSources) {
            const srcOpts = safeAssign({
                kind: callKind,
                tierOverride,
                sources: o.sources,
                defaultSources: spec.defaultSources,
                selectedOnly: !isPreviewOnly && !o.inspectAll,
                caps: o.caps,
                tokenCaps: o.tokenCaps,
                maxChars: o.maxSourceChars,
                maxTokens: o.maxSourceTokens,
                maxMessages: o.maxMessages,
                loreBooks: o.loreBooks,
                loreEntryCap: o.loreEntryCap,
                worldUse: spec.worldUse,
            }, specSrcOpts, {
                redactLog: baseRedact,
                includeSecrets: wantSecrets,
                includeHiddenMystery: wantHiddenMystery,
                publicOnly: effPublicOnly,
            });
            const hasPre = isPlain(o.collectedSources) && Array.isArray(o.collectedSources.sources);
            if (hasPre && (!effPublicOnly || isTrustedPublicCollection(o.collectedSources, snap))) {
                collected = o.collectedSources;
            } else {
                collected = await collectProposalSources(host, srcOpts);
            }
            if (collected.aborted || !snap.alive() || sigAborted()) return abortRes();
        }

        if (sigAborted() || !snap.alive()) return abortRes();
        const built = await spec.buildPrompt({ host, m, s, collected, opts: o, epoch: snap.epoch, chatId: snap.chatId });
        if (!snap.alive() || sigAborted()) return abortRes();
        if (!built || built.error) {
            return { ok: false, proposal: null, error: scrubCredentials(String((built && built.error) || 'Could not build proposal prompt.'), s), aborted: false };
        }
        const system = String(built.system || '');
        const user = String(built.user || '');
        const maxTokens = Number(o.maxTokens || built.maxTokens || spec.maxTokens) || 0;
        const calls = Math.max(1, Math.round(Number(built.calls || 1)));
        const builtCallOpts = isPlain(built.callOpts) ? built.callOpts : {};
        const effCallKind = builtCallOpts.kind ? BUD.normalizeKind(builtCallOpts.kind) : callKind;
        const colMeta = _collectedMeta.get(collected);
        const colHasSecret = !!(
            collected.containsSecret
            || collected.includeSecrets
            || collected.includeHiddenMystery
            || (colMeta && (colMeta.containsSecret || colMeta.allowSecrets || colMeta.allowHiddenMystery || colMeta.redactLog))
            || (Array.isArray(collected.sources) && collected.sources.some(r => r && r.selected !== false && r.containsSecret))
            || (!colMeta && !spec.skipSources && collected.redacted)
        );
        const redacted = !!(
            baseRedact
            || built.redactLog
            || builtCallOpts.redactLog
            || isAlwaysRedactedKind(callKind, builtCallOpts)
            || isAlwaysRedactedKind(effCallKind, builtCallOpts)
            || colHasSecret
            || (collected.redacted && (wantSecrets || wantHiddenMystery))
        );
        const estimate = estimateProposalTokens(host, {
            kind: callKind,
            system,
            user,
            sources: collected,
            userIncludesSources: built.userIncludesSources !== false,
            maxTokens,
            tierOverride,
            profileIdOverride,
            calls,
        });

        if (isPreviewOnly) {
            const proposal = normalizeProposal({
                kind: spec.kind,
                callKind,
                title: built.title || spec.title || spec.kind,
                subtitle: built.subtitle || spec.subtitle || '',
                items: [],
                sources: collected.sources,
                estimate,
                target: built.target || o.target || '',
                meta: safeAssign({}, isPlain(built.meta) ? cloneSanitized(built.meta) : null, { estimateOnly: true, dryRun: !!o.dryRun }),
                redacted,
                chatEpoch: snap.epoch,
                chatId: snap.chatId,
            });
            if (typeof spec.apply === 'function') bindProposalApplier(proposal, spec.apply);
            if (m) bindProposalMemory(proposal, m);
            const res = { ok: true, estimateOnly: true, dryRun: !!o.dryRun, estimate, sources: proposal.sources, proposal, aborted: false };
            if (o.dryRun) {
                res.prompt = {
                    system: redacted ? '[redacted]' : system,
                    user: redacted ? '[redacted]' : user,
                    redacted,
                };
            }
            return res;
        }

        if (typeof host.callPhoneAI !== 'function') {
            return { ok: false, proposal: null, error: 'Phone AI is not available.', aborted: false };
        }
        const effIsPublic = !!(effPublicOnly || builtCallOpts.isPublic);
        const effNoNames = !secretsOptedIn ? true : (builtCallOpts.noNames !== undefined ? !!builtCallOpts.noNames : false);
        const wantMeta = !!(spec.withMeta || builtCallOpts.withMeta || (!redacted && typeof host.redactPromptLogEntries === 'function'));
        const callOpts = safeAssign({
            maxTokens: maxTokens || undefined,
            kind: callKind,
            label: built.label || spec.label || spec.title || spec.kind,
            manual: true,
            noUndo: true,
            preview: true,
            noPhotos: true,
            noPsyche: true,
            noVoiceGuidance: true,
            redactLog: redacted,
            tierOverride: tierOverride || undefined,
            profileIdOverride: profileIdOverride || undefined,
            signal: o.signal,
            withMeta: wantMeta,
        }, builtCallOpts, {
            manual: true,
            redactLog: redacted,
            isPublic: effIsPublic,
            noNames: effNoNames,
            withMeta: wantMeta,
        });
        if (o.sleep) callOpts.sleep = o.sleep;

        const callRes = await host.callPhoneAI({ system, user }, s, callOpts);
        if (!snap.alive() || sigAborted()) return abortRes();
        const rawText = typeof callRes === 'string' ? callRes : String((callRes && callRes.text) || '');
        const callMeta = isPlain(callRes) ? callRes : null;
        const parsedRaw = spec.parseRaw ? rawText : parseJsonLoose(rawText);
        const json = spec.parseRaw ? parsedRaw : cloneSanitized(parsedRaw);

        const parsed = await spec.parse({
            json, raw: rawText, callMeta, host, m, s, collected, opts: o, built,
            epoch: snap.epoch, chatId: snap.chatId, redacted,
        });
        if (parsed && parsed.redacted && !redacted && typeof host.redactPromptLogEntries === 'function' && callMeta) {
            const logIds = Array.isArray(callMeta.promptLogIds)
                ? callMeta.promptLogIds
                : (callMeta.promptLogId ? [callMeta.promptLogId] : []);
            if (logIds.length) host.redactPromptLogEntries(logIds);
        }
        if (!snap.alive() || sigAborted()) return abortRes();
        if (!parsed || parsed.error) {
            return {
                ok: false,
                proposal: null,
                error: scrubCredentials(String((parsed && parsed.error) || 'Could not parse AI proposal.'), s),
                aborted: !!(parsed && parsed.aborted),
            };
        }
        const proposal = normalizeProposal({
            kind: spec.kind,
            callKind,
            title: parsed.title || built.title || spec.title || spec.kind,
            subtitle: parsed.subtitle || built.subtitle || spec.subtitle || '',
            summary: parsed.summary || '',
            why: parsed.why || '',
            items: parsed.items || [],
            sources: collected.sources,
            estimate,
            target: parsed.target !== undefined ? parsed.target : (built.target || o.target || ''),
            meta: safeAssign({}, isPlain(built.meta) ? cloneSanitized(built.meta) : null, isPlain(parsed.meta) ? cloneSanitized(parsed.meta) : null),
            redacted: !!(redacted || parsed.redacted),
            warnings: parsed.warnings || [],
            chatEpoch: snap.epoch,
            chatId: snap.chatId,
        });
        if (typeof spec.apply === 'function') bindProposalApplier(proposal, spec.apply);
        if (m) bindProposalMemory(proposal, m);
        return { ok: true, proposal, estimate, sources: proposal.sources, aborted: false };
    } catch (err) {
        if (isProposalAbort(err) || !snap.alive() || sigAborted()) return abortRes(err);
        return { ok: false, proposal: null, error: scrubCredentials(String((err && err.message) || err), s), aborted: false };
    }
}

function sanitizeSealedReplaced(val) {
    if (Array.isArray(val)) {
        const out = [];
        const seen = new Set();
        for (const x of val) {
            if (typeof x !== 'string') continue;
            const k = x.trim();
            if (!isSafeKey(k) || seen.has(k)) continue;
            seen.add(k);
            out.push(k);
            if (out.length >= 40) break;
        }
        return out;
    }
    if (isPlain(val)) {
        const out = {};
        for (const [k, v] of Object.entries(val)) {
            if (isSafeKey(k)) out[k] = !!v;
        }
        return out;
    }
    return undefined;
}

/**
 * Resolve `selectedItems` against `proposal.items`:
 * - `null`/`undefined`: all checked, non-disabled items from `proposal.items`.
 * - `Array` or `Set`: item ID/key strings or partial item objects (when `entry.id` is provided,
 *   only `byId` is matched so duplicate keys never mis-merge; `orig.disabled` cannot be cleared).
 * - Plain object: `{ [idOrKey]: proposedValue }` value-override map (NOT a `{ [id]: boolean }`
 *   toggle map like `normalizeSourceSelection`); falsy values such as `0`, `false`, and `''` apply.
 */
function resolveSelectedItems(proposal, selectedItems) {
    const baseItems = Array.isArray(proposal.items) ? proposal.items : [];
    const byId = new Map();
    const byKey = new Map();
    for (const it of baseItems) {
        if (!it) continue;
        byId.set(it.id, it);
        if (!byKey.has(it.key)) byKey.set(it.key, it);
    }
    const mergeMeta = (orig, cand) => {
        const origMeta = orig && isPlain(orig.meta) ? cloneSanitized(orig.meta) : {};
        const candMeta = isPlain(cand.meta) ? cloneSanitized(cand.meta) : {};
        const meta = safeAssign({}, origMeta, candMeta);
        if (origMeta.sealedToken) meta.sealedToken = origMeta.sealedToken;
        else delete meta.sealedToken;
        if (hasOwn(origMeta, 'hideFromMe')) meta.hideFromMe = !!origMeta.hideFromMe;
        else delete meta.hideFromMe;
        if (hasOwn(origMeta, 'sealed')) meta.sealed = !!origMeta.sealed;
        else delete meta.sealed;
        if (origMeta.sealed || origMeta.sealedToken) {
            if (hasOwn(origMeta, 'charId')) meta.charId = origMeta.charId;
            if (hasOwn(origMeta, 'isUpdate')) meta.isUpdate = !!origMeta.isUpdate;
        }
        if (hasOwn(candMeta, 'sealedReplaced')) {
            const sr = sanitizeSealedReplaced(candMeta.sealedReplaced);
            if (sr !== undefined) meta.sealedReplaced = sr;
            else delete meta.sealedReplaced;
        } else if (hasOwn(origMeta, 'sealedReplaced')) {
            const sr = sanitizeSealedReplaced(origMeta.sealedReplaced);
            if (sr !== undefined) meta.sealedReplaced = sr;
            else delete meta.sealedReplaced;
        }
        return safeAssign({}, cand, { meta });
    };
    if (selectedItems == null) {
        return baseItems.filter(it => it && it.checked && !it.disabled).map((it, i) => normalizeProposalItem(it, i)).filter(Boolean);
    }
    if (Array.isArray(selectedItems) || selectedItems instanceof Set) {
        const list = Array.isArray(selectedItems) ? selectedItems : [...selectedItems];
        const out = [];
        for (let i = 0; i < list.length; i++) {
            const entry = list[i];
            if (typeof entry === 'string') {
                const orig = byId.get(entry) || byKey.get(entry);
                if (orig && !orig.disabled) {
                    const n = normalizeProposalItem(safeAssign({}, orig, { checked: true }), i);
                    if (n) out.push(n);
                }
            } else if (isPlain(entry)) {
                if (entry.checked === false || entry.disabled) continue;
                const hasId = entry.id != null && String(entry.id).trim() !== '';
                const orig = hasId
                    ? byId.get(String(entry.id).trim())
                    : (entry.key != null && String(entry.key).trim() !== '' ? byKey.get(String(entry.key).trim()) : undefined);
                if (orig && orig.disabled) continue;
                const merged = orig
                    ? mergeMeta(orig, safeAssign({}, orig, entry, { checked: true, disabled: false }))
                    : mergeMeta(null, safeAssign({}, entry, { checked: true }));
                const n = normalizeProposalItem(merged, i);
                if (n) out.push(n);
            }
        }
        return out;
    }
    if (isPlain(selectedItems)) {
        const out = [];
        let i = 0;
        for (const [k, val] of Object.entries(selectedItems)) {
            if (!isSafeKey(k)) continue;
            const orig = byId.get(k) || byKey.get(k);
            if (!orig || orig.disabled) continue;
            const n = normalizeProposalItem(safeAssign({}, orig, { proposed: val, checked: true }), i++);
            if (n) out.push(n);
        }
        return out;
    }
    return [];
}

/**
 * Apply ticked (and optionally user-edited) items from a proposal with `chatEpoch`/`mem()` guards
 * and automatic registration on the host's undo stack.
 * `selectedItems` accepts `null`, an `Array`/`Set` of IDs or item objects, or a plain-object
 * `{ [idOrKey]: proposedValue }` override map (not a boolean selection map).
 */
export async function applyProposal(host, proposal, selectedItems = null, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    if (!isPlain(proposal)) {
        return { ok: false, appliedCount: 0, undoId: '', warnings: [], error: 'Missing proposal.', aborted: false };
    }
    const snap = hostSnapshot(host);
    const m = snap.m;
    const s = readHostSettings(host);
    if (!m && !o.allowNoMem) {
        return { ok: false, appliedCount: 0, undoId: '', warnings: [], error: 'No active chat.', aborted: false };
    }
    if (!o.ignoreEpoch) {
        if (proposal.chatEpoch != null && Number(proposal.chatEpoch) !== snap.epoch) {
            return { ok: false, appliedCount: 0, undoId: '', warnings: [], error: 'Chat changed.', aborted: true };
        }
        if (proposal.chatId && String(proposal.chatId) !== snap.chatId) {
            return { ok: false, appliedCount: 0, undoId: '', warnings: [], error: 'Chat changed.', aborted: true };
        }
        if (_memByProposal.has(proposal)) {
            if (_memByProposal.get(proposal) !== m) {
                return { ok: false, appliedCount: 0, undoId: '', warnings: [], error: 'Chat changed.', aborted: true };
            }
        } else if (typeof proposal.id === 'string' && _memByProposalId.has(proposal.id)) {
            const boundMem = _memByProposalId.get(proposal.id).deref();
            if (boundMem !== m) {
                return { ok: false, appliedCount: 0, undoId: '', warnings: [], error: 'Chat changed.', aborted: true };
            }
        }
    }
    const applier = typeof o.apply === 'function'
        ? o.apply
        : (_appliersByProposal.get(proposal) || getProposalApplier(proposal.kind));
    if (typeof applier !== 'function') {
        return { ok: false, appliedCount: 0, undoId: '', warnings: [], error: `No applier registered for proposal kind "${proposal.kind}".`, aborted: false };
    }
    const items = resolveSelectedItems(proposal, selectedItems);
    if (!items.length) {
        return { ok: true, appliedCount: 0, undoId: '', warnings: [], aborted: false };
    }
    try {
        const res = await applier({ host, m, s, proposal, items, opts: o, epoch: snap.epoch, chatId: snap.chatId, alive: snap.alive });
        if (!snap.alive() || (res && res.aborted)) {
            return { ok: false, appliedCount: (res && res.appliedCount) || 0, undoId: '', warnings: (res && res.warnings) || [], error: 'Chat changed.', aborted: true };
        }
        if (!res || res.ok === false) {
            const fail = {
                ok: false,
                appliedCount: (res && Number(res.appliedCount)) || 0,
                undoId: '',
                warnings: (res && Array.isArray(res.warnings)) ? res.warnings : [],
                error: scrubCredentials(String((res && res.error) || 'Failed to apply proposal.'), s),
                aborted: false,
            };
            if (res && res.unsupportedSchema !== undefined) fail.unsupportedSchema = !!res.unsupportedSchema;
            if (res && res.corrupt !== undefined) fail.corrupt = !!res.corrupt;
            if (res && res.needsForce !== undefined) fail.needsForce = !!res.needsForce;
            return fail;
        }
        const appliedCount = Math.max(0, Math.round(Number(res.appliedCount) || 0));
        let undoId = '';
        const stack = readHostUndoStack(host);
        if (appliedCount > 0 && o.recordUndo !== false && typeof res.undo === 'function' && stack) {
            undoId = stack.push({
                label: res.undoLabel || proposal.title || proposal.kind,
                kind: proposal.kind,
                chatId: snap.chatId,
                chatEpoch: snap.epoch,
                mem: m,
                undo: res.undo,
                meta: safeAssign({ appliedCount }, isPlain(res.undoMeta) ? cloneSanitized(res.undoMeta) : null),
            });
        }
        const out = {
            ok: true,
            appliedCount,
            undoId,
            warnings: Array.isArray(res.warnings) ? res.warnings : [],
            aborted: false,
        };
        if (res.result !== undefined) out.result = res.result;
        return out;
    } catch (err) {
        if (isProposalAbort(err) || !snap.alive()) {
            const cancelled = snap.alive() && !(err && err.chatChanged) && ((o.signal && o.signal.aborted) || (err && err.name === 'AbortError'));
            return { ok: false, appliedCount: 0, undoId: '', warnings: [], error: cancelled ? 'Request cancelled.' : 'Chat changed.', aborted: true };
        }
        return { ok: false, appliedCount: 0, undoId: '', warnings: [], error: scrubCredentials(String((err && err.message) || err), s), aborted: false };
    }
}

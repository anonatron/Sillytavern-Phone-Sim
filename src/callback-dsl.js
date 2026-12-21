// Pure, zero-import, non-backtracking O(n) parser and formatter for the [CALLBACK] DSL.
// Safe to import from engine.js, phone-apps-comms.js, and photo-callbacks.js with zero ESM cycles.

const BAD_KEYS = new Set([
    '__proto__', 'constructor', 'prototype', 'toString', 'valueOf',
    'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString',
    '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);
const BAD_KEYS_LOWER = new Set([...BAD_KEYS].map(k => k.toLowerCase()));

const MAX_REF_LEN = 120;
const MAX_STAMP_LEN = 48;
const MAX_CAPTION_LEN = 200;
const MAX_MEME_LEN = 160;
const MAX_SCAN_INNER = 200;
const MAX_SCAN_WS = 32;
const MAX_SCAN_QUOTE = 500;

const isQuote = ch => ch === '"' || ch === '\u201C' || ch === '\u201D';
const isHws = ch => ch === ' ' || ch === '\t';

function isBadKey(raw) {
    if (typeof raw !== 'string') return true;
    const t = raw.trim();
    if (!t) return true;
    if (BAD_KEYS.has(t) || BAD_KEYS_LOWER.has(t.toLowerCase())) return true;
    return t in Object.prototype;
}

function sliceSafe(str, maxLen) {
    const s = typeof str === 'string' ? str : String(str == null ? '' : str);
    let n = Math.max(0, Math.floor(maxLen));
    if (s.length <= n) return s;
    if (n > 0) {
        const hi = s.charCodeAt(n - 1);
        const lo = s.charCodeAt(n);
        if (hi >= 0xD800 && hi <= 0xDBFF && lo >= 0xDC00 && lo <= 0xDFFF) n -= 1;
    }
    return s.slice(0, n);
}

function skipQuotePrefix(str) {
    const n = str.length;
    let i = 0;
    while (i < n && isHws(str[i])) i++;
    if (i + 7 > n || str[i] !== '[') return null;
    if (str.slice(i, i + 7).toUpperCase() !== '[QUOTE:') return null;
    let pipe = -1;
    let close = -1;
    const limit = Math.min(n, i + 1024);
    for (let j = i + 7; j < limit; j++) {
        const ch = str[j];
        if (ch === '\r' || ch === '\n') return null;
        if (ch === '|' && pipe < 0) { pipe = j; continue; }
        if (ch === ']') { close = j; break; }
    }
    if (pipe < 0 || close < 0) return null;
    let end = close + 1;
    while (end < n && isHws(str[end])) end++;
    return {
        prefix: str.slice(0, end),
        who: str.slice(i + 7, pipe).trim(),
        text: str.slice(pipe + 1, close).trim(),
        rest: str.slice(end),
        offset: end,
    };
}

function readQuotedArg(str, start, requireWs = false) {
    const n = str.length;
    let p = start;
    let ws = 0;
    while (p < n && isHws(str[p])) {
        p++;
        if (++ws > MAX_SCAN_WS) return null;
    }
    if (requireWs && ws < 1) return null;
    if (p >= n) return null;
    const open = str[p];
    const close = open === '"' ? '"' : (open === '\u201C' ? '\u201D' : '');
    if (!close) return null;
    const limit = Math.min(n, p + 1 + MAX_SCAN_QUOTE);
    let value = '';
    for (let j = p + 1; j < limit; j++) {
        const ch = str[j];
        if (ch === '\r' || ch === '\n') return null;
        if (ch === '\\' && j + 1 < limit) {
            const nx = str[j + 1];
            if (nx === close || nx === '\\') {
                value += nx;
                j++;
                continue;
            }
        }
        if (ch === close) return { value, end: j + 1 };
        value += ch;
    }
    return null;
}

function hasBadRefChar(s) {
    for (let i = 0; i < s.length; i++) {
        const code = s.charCodeAt(i);
        if (code < 0x20 || code === 0x7f) return true;
        const ch = s[i];
        if (ch === '[' || ch === ']' || ch === '|' || isQuote(ch)) return true;
    }
    return false;
}

function scanCallbackAt(str, start, requireWs = false) {
    const n = str.length;
    if (start + 10 > n || str[start] !== '[') return null;
    if (str.slice(start + 1, start + 9).toUpperCase() !== 'CALLBACK') return null;
    const sep = str[start + 9];
    let bare = false;
    let ref = '';
    let stamp = '';
    let pos = start + 10;
    if (sep === ']') {
        bare = true;
    } else if (sep === ':' || sep === '-') {
        const limit = Math.min(n, start + 10 + MAX_SCAN_INNER);
        let close = -1;
        for (let j = start + 10; j < limit; j++) {
            const ch = str[j];
            if (ch === '\r' || ch === '\n' || ch === '[') return null;
            if (ch === ']') { close = j; break; }
        }
        if (close < 0) return null;
        const inner = str.slice(start + 10, close);
        if (sep === ':') {
            const pipe = inner.indexOf('|');
            if (pipe >= 0) {
                if (inner.indexOf('|', pipe + 1) >= 0) return null;
                ref = inner.slice(0, pipe).trim();
                stamp = inner.slice(pipe + 1).trim();
                if (stamp.length > MAX_STAMP_LEN || hasBadRefChar(stamp)) return null;
            } else {
                ref = inner.trim();
            }
        } else {
            ref = inner.trim();
        }
        if (!ref || ref.length > MAX_REF_LEN || hasBadRefChar(ref)) return null;
        pos = close + 1;
    } else {
        return null;
    }

    const q1 = readQuotedArg(str, pos, requireWs);
    let q2 = null;
    if (q1) {
        pos = q1.end;
        q2 = readQuotedArg(str, pos, requireWs);
        if (q2) pos = q2.end;
    }
    const rawCap = (q1 && !q2) ? q1.value.trim() : '';
    const rawTop = (q1 && q2) ? q1.value.trim() : '';
    const rawBot = (q1 && q2) ? q2.value.trim() : '';
    const caption = rawCap ? sliceSafe(rawCap, MAX_CAPTION_LEN).trim() : '';
    const top = rawTop ? sliceSafe(rawTop, MAX_MEME_LEN).trim() : '';
    const bottom = rawBot ? sliceSafe(rawBot, MAX_MEME_LEN).trim() : '';
    const mode = (top || bottom) ? 'meme' : (caption ? 'caption' : 'plain');
    return {
        raw: str.slice(start, pos),
        start,
        end: pos,
        bare,
        ref,
        id: ref,
        stamp,
        caption,
        top,
        bottom,
        mode,
    };
}

/** Find all `[CALLBACK...]` tokens in `text` in strict O(n) time (no backtracking). */
export function findCallbackTokens(text) {
    if (typeof text !== 'string' || text.length < 10) return [];
    const out = [];
    let i = text.indexOf('[');
    while (i >= 0) {
        const tok = scanCallbackAt(text, i, true);
        if (tok) {
            out.push(tok);
            i = text.indexOf('[', tok.end);
        } else {
            i = text.indexOf('[', i + 1);
        }
    }
    return out;
}

/**
 * Non-backtracking O(n) parser for a `[CALLBACK]` DSL message:
 * `[CALLBACK]`, `[CALLBACK:id-or-tag]`, `[CALLBACK-id]`, `[CALLBACK:id|stamp]`,
 * `[CALLBACK:id] "caption"`, and `[CALLBACK:id] "top" "bottom"` (matching straight or curly quotes).
 * Returned `start` and `end` are always indices into the original `text`.
 */
export function parseCallbackToken(text, opts = {}) {
    if (typeof text !== 'string') return null;
    const o = opts && typeof opts === 'object' ? opts : {};
    const allowQuotePrefix = o.allowQuotePrefix !== false;
    const allowInline = o.allowInline === true;
    const leadTrimmed = text.trimStart();
    let baseOffset = text.length - leadTrimmed.length;
    const trimmed = leadTrimmed.trimEnd();
    if (trimmed.length < 10) return null;
    let quote = null;
    let body = trimmed;
    if (allowQuotePrefix) {
        const qp = skipQuotePrefix(trimmed);
        if (qp) {
            quote = { who: qp.who, text: qp.text, prefix: qp.prefix };
            const restLead = qp.rest.trimStart();
            baseOffset += qp.offset + (qp.rest.length - restLead.length);
            body = restLead.trimEnd();
        }
    }
    if (allowInline) {
        const found = findCallbackTokens(body);
        if (!found.length) return null;
        const hit = found[0];
        return Object.assign({}, hit, { start: hit.start + baseOffset, end: hit.end + baseOffset, quote });
    }
    const tok = scanCallbackAt(body, 0, false);
    if (!tok || tok.end !== body.length) return null;
    return Object.assign({}, tok, { start: tok.start + baseOffset, end: tok.end + baseOffset, quote });
}

/** Extract unique lowercase non-empty callback IDs/refs from `text` (including after `[QUOTE:who|text] `). */
export function extractCallbackIds(text) {
    if (typeof text !== 'string' || text.length < 10) return [];
    const seen = new Set();
    const out = [];
    for (const tok of findCallbackTokens(text)) {
        if (tok.bare || !tok.ref) continue;
        const low = tok.ref.toLowerCase();
        if (!isBadKey(low) && !seen.has(low)) {
            seen.add(low);
            out.push(low);
        }
    }
    return out;
}

function sanitizeTokenText(val, maxLen) {
    if (typeof val !== 'string' && typeof val !== 'number') return '';
    const cleaned = String(val)
        .replace(/[\u0000-\u001f\u007f|\[\]"“”\r\n]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return sliceSafe(cleaned, maxLen).trim();
}

const escapeQuoted = s => s.replace(/\\/g, '\\\\');

/**
 * Format a canonical `[CALLBACK...]` DSL token, sanitizing `[|\[\]"\r\n]`, curly quotes, and control chars.
 * Returns `''` when a non-empty `id` is invalid, sanitizes to empty (e.g. `'|||'`), or matches a prototype key.
 */
export function formatCallbackToken(opts = {}) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const { id = '', top = '', bottom = '', caption = '', stamp = '' } = o;
    let cleanId = '';
    if (id !== null && id !== undefined) {
        if (typeof id !== 'string' && typeof id !== 'number') return '';
        const rawId = String(id);
        const rawTrim = rawId.trim();
        if (rawTrim) {
            if (isBadKey(rawTrim)) return '';
            cleanId = sliceSafe(
                rawId
                    .replace(/[\u0000-\u001f\u007f|\[\]"“”\r\n]+/g, '')
                    .trim()
                    .replace(/\s+/g, '-'),
                MAX_REF_LEN,
            );
            if (!cleanId || isBadKey(cleanId)) return '';
        }
    }
    const cleanStamp = cleanId ? sanitizeTokenText(stamp, MAX_STAMP_LEN) : '';
    const head = cleanId ? (cleanStamp ? `[CALLBACK:${cleanId}|${cleanStamp}]` : `[CALLBACK:${cleanId}]`) : '[CALLBACK]';
    const cTop = sanitizeTokenText(top, MAX_MEME_LEN);
    const cBot = sanitizeTokenText(bottom, MAX_MEME_LEN);
    if (cTop || cBot) return `${head} "${escapeQuoted(cTop)}" "${escapeQuoted(cBot)}"`;
    const cCap = sanitizeTokenText(caption, MAX_CAPTION_LEN);
    if (cCap) return `${head} "${escapeQuoted(cCap)}"`;
    return head;
}

// Surgical diff parsing/applying, parse-only code validation, static warning scan,
// token-lean edit/retry prompts, bounded unified diff, revision history, and app
// package export/import. Pure, zero-DOM module.
import { parseJsonLoose } from './ai.js';
import { sliceSafeHead, sliceSafeTail, tokGuess } from './budget.js';
import { safeDesignColor } from './world-design.js';

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SECRET_KEYS = new Set(['customKey', 'apiKey', 'customUrl']);
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const normNl = s => String(s == null ? '' : s).replace(/\r\n?/g, '\n');
const cleanSlug = s => String(s || '').toLowerCase().replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 40);

export const APP_SECTIONS = Object.freeze(['html', 'css', 'js']);
export const VALID_KITS = Object.freeze(['forum', 'game', 'shop', 'wiki', 'tracker', 'bookings']);
export const MAX_APP_REVISIONS = 10;
export const APP_PACKAGE_SCHEMA = 'phonesim-app/v1';
export const MAX_APP_PACKAGE_BYTES = 1024 * 1024;
export const MAX_SECTION_CHARS = 250_000;
export const MAX_PACKAGE_STATE_BYTES = 200_000;
export const MAX_PERMISSION_KEYS = 64;
export const KNOWN_APP_CAPABILITIES = Object.freeze([
    'schedule', 'lore', 'automations', 'subscribe',
    'images', 'images.generate', 'reply', 'web',
    'flags', 'notify', 'ai', 'wallet',
]);
const DEFAULT_OFF_CAPS = Object.freeze(['wallet']);
const MAX_VALIDATION_ERRORS = 10;
const MAX_BREAKOUTS = 10;
const MAX_SNIPPET_LINE_CHARS = 240;
const MAX_MATCH_LINES_MSG = 12;
const MAX_MATCH_LINES_STORE = 50;
const MAX_FAILED_PAYLOAD_CHARS = 600;
const MAX_RETRY_SECTION_CHARS = 2500;

const CAP_KEY_RE = /^[a-z][a-z0-9._-]{0,39}$/;
const META_FIELDS = ['id', 'label', 'icon', 'color', 'about', 'vibe', 'capabilities', 'permissions', 'context', 'triggers', 'conditions', 'levers', 'note'];
let _revSeq = 0;

function findUnsafeJsonKey(val, depth = 0, seen = new WeakSet()) {
    if (!val || typeof val !== 'object') return null;
    if (depth > 32) return '(max-depth-exceeded)';
    if (seen.has(val)) return '(circular-reference)';
    seen.add(val);
    if (Array.isArray(val)) {
        for (const it of val) {
            const hit = findUnsafeJsonKey(it, depth + 1, seen);
            if (hit) return hit;
        }
        return null;
    }
    for (const k of Object.getOwnPropertyNames(val)) {
        if (BAD_KEYS.has(k)) return k;
        const hit = findUnsafeJsonKey(val[k], depth + 1, seen);
        if (hit) return hit;
    }
    return null;
}

function sanitizeJsonClone(val, { stripSecrets = false, depth = 0, seen = new WeakSet() } = {}) {
    if (val === null || val === undefined || typeof val !== 'object') return val;
    if (depth > 32 || seen.has(val)) return null;
    seen.add(val);
    if (Array.isArray(val)) {
        const arr = val.map(x => sanitizeJsonClone(x, { stripSecrets, depth: depth + 1, seen }));
        seen.delete(val);
        return arr;
    }
    if (!isPlain(val)) { seen.delete(val); return null; }
    const out = {};
    for (const k of Object.keys(val)) {
        if (BAD_KEYS.has(k)) continue;
        if (stripSecrets && SECRET_KEYS.has(k)) continue;
        out[k] = sanitizeJsonClone(val[k], { stripSecrets, depth: depth + 1, seen });
    }
    seen.delete(val);
    return out;
}

/* ---------- capabilities & permissions ---------- */

/** Normalize a list of capability identifiers (drops invalid and prototype keys). */
export function normalizeCapabilities(list) {
    const out = [];
    const seen = new Set();
    for (const raw of Array.isArray(list) ? list : []) {
        const k = String(isPlain(raw) ? (raw.id || raw.name || '') : (raw || '')).trim().toLowerCase();
        if (!k || BAD_KEYS.has(k) || !CAP_KEY_RE.test(k) || seen.has(k)) continue;
        seen.add(k);
        out.push(k);
        if (out.length >= 32) break;
    }
    return out;
}

const CAP_DETECT_RULES = [
    ['schedule', /\bPHX\s*\.\s*(?:schedule|unschedule)\b/],
    ['lore', /\bPHX\s*\.\s*lore\b/],
    ['automations', /\bPHX\s*\.\s*automations\b/],
    ['subscribe', /\bPHX\s*\.\s*(?:subscribe|unsubscribe|subscriptions)\b/],
    ['images.generate', /\bPHX\s*\.\s*images\s*\.\s*generate\b/],
    ['images', [/\bPHX\s*\.\s*images\b/, /\bdata-phx-img\s*=/i]],
    ['reply', /\bPHX\s*\.\s*reply\b/],
    ['web', /\bPHX\s*\.\s*web\b/],
    ['flags', /\bPHX\s*\.\s*flags\b/],
    ['notify', /\bPHX\s*\.\s*notify\b/],
    ['ai', /\bPHX\s*\.\s*ai\b/],
    ['wallet', /\bPHX\s*\.\s*wallet\b/],
];

/** Detect `PHX.*` capability usage in custom app HTML/JS (informational summary). */
export function detectAppCapabilities({ html = '', js = '' } = {}) {
    const hay = `${String(html || '')}\n${String(js || '')}`;
    const found = [];
    for (const [cap, re] of CAP_DETECT_RULES) {
        const matched = Array.isArray(re) ? re.some(r => r.test(hay)) : re.test(hay);
        if (matched) found.push(cap);
    }
    return found;
}

/**
 * Normalize per-app capability permissions (capped to `maxKeys`, default 64).
 * When `allowAllow` is false, entries are `'ask'` or `'off'` except keys in `allowCaps`
 * (used for local-build read-only defaults such as `images`). Keys in `offCaps` are
 * always clamped to `'off'`.
 */
export function sanitizePermissions(raw, { capabilities = [], defaultMode = 'ask', allowAllow = false, offCaps = null, allowCaps = null, maxKeys = MAX_PERMISSION_KEYS } = {}) {
    const dflt = defaultMode === 'off' ? 'off' : 'ask';
    const limit = Math.max(1, Math.round(Number(maxKeys) || MAX_PERMISSION_KEYS));
    const toSet = v => {
        if (!v) return new Set();
        return new Set([...v].map(x => String(x || '').trim().toLowerCase()).filter(Boolean));
    };
    const offSet = toSet(offCaps);
    const allowSet = toSet(allowCaps);
    const defaultFor = key => (offSet.has(key) ? 'off' : (allowSet.has(key) ? 'allow' : dflt));
    const normVal = (key, v) => {
        if (offSet.has(key)) return 'off';
        if (v === false) return 'off';
        const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
        if (s === 'off' || s === 'deny' || s === 'disabled') return 'off';
        if (s === 'ask' || s === 'prompt') return 'ask';
        if (s === 'allow' || s === 'always' || v === true) return (allowAllow || allowSet.has(key)) ? 'allow' : 'ask';
        return defaultFor(key);
    };
    const rawMap = new Map();
    if (isPlain(raw)) {
        for (const k of Object.keys(raw)) {
            const key = k.trim().toLowerCase();
            if (!key || BAD_KEYS.has(key) || !CAP_KEY_RE.test(key)) continue;
            rawMap.set(key, raw[k]);
        }
    }
    const out = {};
    let count = 0;
    const put = (key, val) => {
        if (hasOwn(out, key) || count >= limit) return;
        out[key] = val;
        count++;
    };
    for (const cap of normalizeCapabilities(capabilities)) {
        put(cap, rawMap.has(cap) ? normVal(cap, rawMap.get(cap)) : defaultFor(cap));
    }
    for (const cap of KNOWN_APP_CAPABILITIES) {
        if (rawMap.has(cap)) put(cap, normVal(cap, rawMap.get(cap)));
    }
    for (const [key, val] of rawMap.entries()) {
        if (count >= limit) break;
        put(key, normVal(key, val));
    }
    return out;
}

/* ---------- patch & reply parsing ---------- */

function parseLineAnchor(str) {
    const s = String(str || '').trim();
    if (!s) return null;
    // Matches: @L12, @L12-20, @L12-L20, @12, :12-20, L12, line 12, lines 12-20, @@ line 12 @@, @@ -12,5 +12,6 @@, (line 12)
    let m = /^@@\s*-(\d+)(?:,(\d+))?(?:\s+\+\d+(?:,\d+)?)?\s*@@$/.exec(s);
    if (m) {
        const start = Number(m[1]);
        const cnt = m[2] != null ? Math.max(1, Number(m[2])) : 1;
        return start >= 1 ? { lineStart: start, lineEnd: start + cnt - 1 } : null;
    }
    m = /^(?:@@\s*)?\(?\s*(?:@|:|at\s+)?(?:lines?\s+|L)?(\d+)(?:\s*[-–..]+\s*L?(\d+))?\s*\)?(?:\s*@@)?$/i.exec(s);
    if (m) {
        const start = Number(m[1]);
        const end = m[2] != null ? Math.max(start, Number(m[2])) : start;
        return start >= 1 ? { lineStart: start, lineEnd: end } : null;
    }
    return null;
}

function stripOuterFence(chunk) {
    const s = String(chunk || '');
    const m = /^```[a-zA-Z0-9_-]*[ \t]*\n([\s\S]*?)\n```[ \t]*$/.exec(s.trim());
    if (m) return m[1];
    const mEmpty = /^```[a-zA-Z0-9_-]*[ \t]*\n?```[ \t]*$/.exec(s.trim());
    if (mEmpty) return '';
    return s;
}

/** Strip any leading `<think>...</think>` reasoning blocks from a model reply chunk. */
export function stripLeadingThink(raw) {
    let s = String(raw == null ? '' : raw);
    while (true) {
        const m = /^\s*<think\b[^>]*>([\s\S]*?)(?:<\/think>|$)/i.exec(s);
        if (!m) break;
        s = s.slice(m[0].length);
    }
    return s;
}

/**
 * Parse patch blocks inside a `===PATCH HTML|CSS|JS===` section.
 * Supports SEARCH/REPLACE (with optional line anchors), APPEND, INSERT BEFORE,
 * INSERT AFTER, and INSERT AT LINE.
 */
export function parsePatchBlocks(text) {
    const lines = normNl(text).split('\n');
    const hunks = [];
    const malformed = [];
    let unclosed = false;
    let pendingAnchor = null;
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();
        if (!trimmed) { i++; continue; }

        // Standalone anchor line immediately before a hunk
        if (/^(?:@@\s*(?:lines?\s+\d+|-\d+)|@L?\d+(?:\s*[-–]\s*L?\d+)?$)/i.test(trimmed)) {
            const anc = parseLineAnchor(trimmed);
            if (anc) { pendingAnchor = anc; i++; continue; }
        }

        const startSearch = /^<{5,}\s*SEARCH\b(.*)$/i.exec(trimmed);
        const startAppend = !startSearch && /^<{5,}\s*APPEND[ \t]*$/i.exec(trimmed);
        const startInsertAt = !startSearch && !startAppend && /^<{5,}\s*INSERT\s+(?:AT\s+(?:LINE\s+)?|@L?|:\s*)(\d+)[ \t]*$/i.exec(trimmed);
        const startInsertRel = !startSearch && !startAppend && !startInsertAt && /^<{5,}\s*INSERT\s+(BEFORE|AFTER)\b(.*)$/i.exec(trimmed);

        if (startAppend) {
            pendingAnchor = null;
            const startIdx = i + 1;
            let j = startIdx;
            while (j < lines.length && !/^>{5,}\s*(?:APPEND|END|REPLACE|INSERT)[ \t]*$/i.test(lines[j].trim())) j++;
            if (j >= lines.length) {
                unclosed = true;
                malformed.push({ line: i + 1, reason: 'unclosed-append', message: `Unclosed APPEND block at line ${i + 1}` });
                break;
            }
            hunks.push({ op: 'append', content: lines.slice(startIdx, j).join('\n') });
            i = j + 1;
            continue;
        }

        if (startInsertAt) {
            pendingAnchor = null;
            const targetLine = Number(startInsertAt[1]);
            const startIdx = i + 1;
            let j = startIdx;
            while (j < lines.length && !/^>{5,}\s*(?:INSERT|END|REPLACE)[ \t]*$/i.test(lines[j].trim())) j++;
            if (j >= lines.length) {
                unclosed = true;
                malformed.push({ line: i + 1, reason: 'unclosed-insert', message: `Unclosed INSERT AT LINE block at line ${i + 1}` });
                break;
            }
            hunks.push({ op: 'insert-at', line: targetLine, content: lines.slice(startIdx, j).join('\n') });
            i = j + 1;
            continue;
        }

        if (startSearch || startInsertRel) {
            const isSearch = !!startSearch;
            const op = isSearch ? 'replace' : (startInsertRel[1].toUpperCase() === 'BEFORE' ? 'insert-before' : 'insert-after');
            const tail = (isSearch ? startSearch[1] : startInsertRel[2]).trim();
            const anchor = parseLineAnchor(tail) || pendingAnchor;
            pendingAnchor = null;
            let sep = -1;
            let j = i + 1;
            while (j < lines.length) {
                const lt = lines[j].trim();
                if (/^={5,}$/.test(lt)) { sep = j; break; }
                if (/^<{5,}\s*(?:SEARCH|APPEND|INSERT)\b/i.test(lt)) break;
                j++;
            }
            if (sep < 0) {
                unclosed = true;
                malformed.push({ line: i + 1, reason: 'missing-separator', message: `Missing ======= separator for ${op} block at line ${i + 1}` });
                i = j;
                continue;
            }
            const endRe = isSearch ? /^>{5,}\s*REPLACE[ \t]*$/i : /^>{5,}\s*(?:INSERT|END|REPLACE)[ \t]*$/i;
            let end = -1;
            j = sep + 1;
            while (j < lines.length) {
                const lt = lines[j].trim();
                if (endRe.test(lt)) { end = j; break; }
                if (/^<{5,}\s*(?:SEARCH|APPEND|INSERT)\b/i.test(lt)) break;
                j++;
            }
            if (end < 0) {
                unclosed = true;
                malformed.push({ line: i + 1, reason: 'unclosed-hunk', message: `Unclosed ${op} block starting at line ${i + 1}` });
                i = j;
                continue;
            }
            const search = lines.slice(i + 1, sep).join('\n');
            const body = lines.slice(sep + 1, end).join('\n');
            const hunk = isSearch
                ? { op: 'replace', search, replace: body }
                : { op, search, content: body };
            if (anchor) { hunk.lineStart = anchor.lineStart; hunk.lineEnd = anchor.lineEnd; }
            hunks.push(hunk);
            i = end + 1;
            continue;
        }

        // Ignore stray markdown fence or blank commentary lines outside hunks
        if (!/^```/.test(trimmed)) pendingAnchor = null;
        i++;
    }

    return { hunks, unclosed, malformed };
}

/** Convenience wrapper returning only the parsed hunk array from a patch section. */
export function parsePatches(text) {
    return parsePatchBlocks(text).hunks;
}

function parseHeader(rawHeader) {
    const h = rawHeader.trim().replace(/\s+/g, ' ');
    let m = /^(META|HTML|CSS|JS|END)$/i.exec(h);
    if (m) return { kind: m[1].toUpperCase() };
    m = /^(PATCH|APPEND|PREPEND)\s+(HTML|CSS|JS)$/i.exec(h);
    if (m) return { kind: m[1].toUpperCase(), section: m[2].toLowerCase() };
    m = /^INSERT\s+(HTML|CSS|JS)\s*(?:AT\s+(?:LINE\s+)?|@L?|:)\s*(\d+)$/i.exec(h);
    if (m) return { kind: 'INSERT_AT', section: m[1].toLowerCase(), line: Number(m[2]) };
    m = /^INSERT\s+(BEFORE|AFTER)\s+(HTML|CSS|JS)(?:\s+(.*))?$/i.exec(h);
    if (m) return { kind: 'INSERT_REL', dir: m[1].toLowerCase(), section: m[2].toLowerCase(), anchor: parseLineAnchor(m[3] || '') };
    m = /^INSERT\s+(HTML|CSS|JS)\s+(BEFORE|AFTER)(?:\s+(.*))?$/i.exec(h);
    if (m) return { kind: 'INSERT_REL', dir: m[2].toLowerCase(), section: m[1].toLowerCase(), anchor: parseLineAnchor(m[3] || '') };
    return null;
}

function copySafeMeta(src, dst, { allowCaps = null } = {}) {
    if (!isPlain(src)) return;
    for (const k of META_FIELDS) {
        if (!hasOwn(src, k) || src[k] === undefined) continue;
        if (k === 'capabilities') dst.capabilities = normalizeCapabilities(src[k]);
        else if (k === 'permissions') dst.permissions = sanitizePermissions(src[k], { allowAllow: false, allowCaps });
        else if (k === 'levers') dst.levers = isPlain(src[k]) ? sanitizeJsonClone(src[k], { stripSecrets: true }) : undefined;
        else dst[k] = src[k];
    }
}

/**
 * Parse an AI app build/edit reply (`===META===` / `===HTML===` / `===PATCH JS===` / `===APPEND JS===` / `===INSERT ...===` / `===END===`,
 * or legacy JSON). Repeated `===PATCH/APPEND/INSERT===` headers are concatenated in order.
 * In strict `mode: 'patch'`, unexpected full-section rewrites of non-empty sections are flagged in
 * `rejectedFullSections` and omitted from `out.html`/`out.css`/`out.js` unless `allowFullSection` is true.
 */
export function parseAppReply(text, { partial = false, mode = 'build', base = null, allowFullSection = false, maxTokensHint = 0, truncated = false, allowCaps = null } = {}) {
    const raw = stripLeadingThink(normNl(text));
    const strictPatch = mode === 'patch' && !allowFullSection;
    const isEmptyBase = sec => !!(base && typeof base === 'object' && String(base[sec] || '').trim() === '');

    const re = /^[ \t]*===[ \t]*([A-Za-z][A-Za-z0-9_:@ \t-]{0,48}?)[ \t]*===[ \t]*$/gm;
    const marks = [];
    let mm;
    while ((mm = re.exec(raw))) {
        const parsed = parseHeader(mm[1]);
        if (parsed) marks.push(Object.assign(parsed, { label: mm[1].trim().toUpperCase(), at: mm.index, end: mm.index + mm[0].length }));
    }

    if (!marks.length) {
        const j = parseJsonLoose(raw);
        const out = { ok: true, complete: true, mode, rejectedFullSections: [], allowedEmptySections: [], malformed: [], strictViolation: false };
        copySafeMeta(j, out, { allowCaps });
        if (isPlain(j)) {
            for (const sec of APP_SECTIONS) {
                if (!hasOwn(j, sec) || j[sec] == null) continue;
                const val = String(j[sec]);
                if (strictPatch && !isEmptyBase(sec)) {
                    out.rejectedFullSections.push(sec);
                    out.strictViolation = true;
                    out.ok = false;
                } else {
                    out[sec] = val;
                    if (strictPatch) out.allowedEmptySections.push(sec);
                }
            }
        }
        return out;
    }

    const fullParts = Object.create(null);
    const patches = Object.create(null);
    const malformed = [];
    let metaRaw = '';
    let hasEnd = false;
    let lastNonEnd = null;
    let lastBody = '';
    let lastPatchInfo = null;

    for (let i = 0; i < marks.length; i++) {
        const mk = marks[i];
        if (mk.kind === 'END') { hasEnd = true; break; }
        const sliceEnd = i + 1 < marks.length ? marks[i + 1].at : raw.length;
        let body = raw.slice(mk.end, sliceEnd).replace(/^[ \t]*\n/, '').replace(/\n[ \t]*$/, '');
        body = stripOuterFence(body);
        lastNonEnd = mk;
        lastBody = body;
        lastPatchInfo = null;

        if (mk.kind === 'META') {
            metaRaw = body;
        } else if (mk.kind === 'HTML' || mk.kind === 'CSS' || mk.kind === 'JS') {
            fullParts[mk.kind.toLowerCase()] = body;
        } else if (mk.kind === 'PATCH') {
            const info = parsePatchBlocks(body);
            lastPatchInfo = info;
            if (!patches[mk.section]) patches[mk.section] = [];
            patches[mk.section].push(...info.hunks);
            for (const mf of info.malformed) malformed.push(Object.assign({ section: mk.section }, mf));
            if (info.hunks.length === 0 && info.malformed.length === 0 && body.trim() !== '') {
                malformed.push({
                    section: mk.section,
                    line: 1,
                    reason: 'no-hunks',
                    message: `===PATCH ${mk.section.toUpperCase()}=== contained no recognized patch hunks.`,
                });
            }
        } else if (mk.kind === 'APPEND' || mk.kind === 'PREPEND') {
            if (!patches[mk.section]) patches[mk.section] = [];
            patches[mk.section].push({ op: mk.kind === 'APPEND' ? 'append' : 'prepend', content: body });
        } else if (mk.kind === 'INSERT_AT') {
            if (!patches[mk.section]) patches[mk.section] = [];
            patches[mk.section].push({ op: 'insert-at', line: mk.line, content: body });
        } else if (mk.kind === 'INSERT_REL') {
            if (!patches[mk.section]) patches[mk.section] = [];
            const info = parsePatchBlocks(body);
            if (info.hunks.length || info.malformed.length) {
                patches[mk.section].push(...info.hunks);
                for (const mf of info.malformed) malformed.push(Object.assign({ section: mk.section }, mf));
                lastPatchInfo = info;
            } else {
                const bLines = body.split('\n');
                const sepIdx = bLines.findIndex(l => /^={5,}$/.test(l.trim()));
                if (sepIdx < 0) {
                    malformed.push({ section: mk.section, line: 1, reason: 'missing-separator', message: `Missing ======= separator in ===${mk.label}===` });
                } else {
                    const hunk = {
                        op: mk.dir === 'before' ? 'insert-before' : 'insert-after',
                        search: bLines.slice(0, sepIdx).join('\n'),
                        content: bLines.slice(sepIdx + 1).join('\n'),
                    };
                    if (mk.anchor) { hunk.lineStart = mk.anchor.lineStart; hunk.lineEnd = mk.anchor.lineEnd; }
                    patches[mk.section].push(hunk);
                }
            }
        }
    }

    const out = {
        ok: true,
        complete: hasEnd,
        hasEnd,
        mode,
        rejectedFullSections: [],
        allowedEmptySections: [],
        malformed,
        strictViolation: false,
    };
    if (metaRaw) {
        try { copySafeMeta(parseJsonLoose(metaRaw), out, { allowCaps }); } catch (e) { /* ignore malformed meta */ }
    }

    const rejectedSections = Object.create(null);
    for (const sec of APP_SECTIONS) {
        if (fullParts[sec] === undefined) continue;
        if (strictPatch && !isEmptyBase(sec)) {
            out.rejectedFullSections.push(sec);
            rejectedSections[sec] = fullParts[sec];
            out.strictViolation = true;
            out.ok = false;
        } else {
            out[sec] = fullParts[sec];
            if (strictPatch) out.allowedEmptySections.push(sec);
        }
    }
    if (out.rejectedFullSections.length) out.rejectedSections = Object.assign({}, rejectedSections);

    const patchKeys = Object.keys(patches);
    if (patchKeys.length) {
        out.patches = {};
        for (const k of APP_SECTIONS) if (patches[k]) out.patches[k] = patches[k];
    }
    if (malformed.length) out.ok = false;

    if (!out.complete && !truncated && lastNonEnd) {
        if (lastNonEnd.kind === 'PATCH' && lastPatchInfo && lastPatchInfo.hunks.length > 0 && !lastPatchInfo.unclosed) {
            out.complete = true;
        } else if ((lastNonEnd.kind === 'HTML' || lastNonEnd.kind === 'CSS' || lastNonEnd.kind === 'JS') && sectionWhole(lastNonEnd.kind, lastBody)) {
            out.complete = true;
        } else if ((lastNonEnd.kind === 'APPEND' || lastNonEnd.kind === 'PREPEND' || lastNonEnd.kind === 'INSERT_AT') && sectionWhole(lastNonEnd.section.toUpperCase(), lastBody)) {
            out.complete = true;
        }
    }

    if (!out.complete && !partial) {
        const capNote = maxTokensHint > 0 ? ` (${maxTokensHint})` : '';
        throw new Error(`The app reply stopped in the middle of its ${(lastNonEnd && lastNonEnd.label) || 'code'} section after about ${tokGuess(raw)} tokens. If SillyTavern's console shows finish_reason "length", your API or model capped the reply below your limit${capNote}; if it shows "stop", the model ended early, so ask for a smaller change or try again.`);
    }
    return out;
}

/* ---------- snippet & atomic patch application ---------- */

/** Format a 1-based numbered snippet around `line` (±`radius` lines), truncating long lines. */
export function extractSnippet(code, line, radius = 6, { maxLineChars = MAX_SNIPPET_LINE_CHARS } = {}) {
    const lines = Array.isArray(code) ? code : normNl(code).split('\n');
    if (!lines.length || (lines.length === 1 && !lines[0])) return '(empty section)';
    const lineCap = Math.max(16, Math.round(Number(maxLineChars) || MAX_SNIPPET_LINE_CHARS));
    const center = Math.max(1, Math.min(lines.length, Math.round(Number(line) || 1)));
    const from = Math.max(1, center - radius);
    const to = Math.min(lines.length, center + radius);
    const width = String(to).length;
    const out = [];
    for (let i = from; i <= to; i++) {
        const raw = String(lines[i - 1] ?? '');
        const shown = raw.length > lineCap ? sliceSafeHead(raw, lineCap) + '…' : raw;
        out.push(`${String(i).padStart(width, ' ')}| ${shown}`);
    }
    return out.join('\n');
}

/** Prefix every line of `code` with a 1-based `N| ` reference label. */
export function numberLines(code) {
    const s = normNl(code);
    if (!s) return '';
    const lines = s.split('\n');
    const width = String(lines.length).length;
    return lines.map((l, i) => `${String(i + 1).padStart(width, ' ')}| ${l}`).join('\n');
}

function countLinesBefore(str, idx) {
    let n = 1;
    for (let i = 0; i < idx; i++) if (str.charCodeAt(i) === 10) n++;
    return n;
}

function countNewlines(str) {
    let n = 0;
    for (let i = 0; i < str.length; i++) if (str.charCodeAt(i) === 10) n++;
    return n;
}

function leadingWs(line) {
    const m = /^[ \t]*/.exec(line);
    return m ? m[0] : '';
}

function commonIndent(lines) {
    let best = null;
    for (const l of lines) {
        if (!l.trim()) continue;
        const ws = leadingWs(l);
        if (best === null || ws.length < best.length) best = ws;
    }
    return best || '';
}

function reindentLines(payload, searchBase, targetBase) {
    if (payload === '') return [];
    const lines = payload.split('\n');
    if (searchBase === targetBase) return lines;
    return lines.map(l => {
        if (!l.trim()) return '';
        if (!searchBase) return targetBase + l;
        if (l.startsWith(searchBase)) return targetBase + l.slice(searchBase.length);
        const ws = leadingWs(l);
        const drop = Math.min(ws.length, searchBase.length);
        return targetBase + l.slice(drop);
    });
}

function anchorDist(c, anchor) {
    const aStart = anchor.lineStart;
    const aEnd = anchor.lineEnd || aStart;
    if (c.startLine <= aEnd && c.endLine >= aStart) return 0;
    return Math.min(Math.abs(c.startLine - aStart), Math.abs(c.endLine - aEnd));
}

function minAnchorDist(cands, anchor) {
    let best = Infinity;
    for (let i = 0; i < cands.length; i++) {
        const d = anchorDist(cands[i], anchor);
        if (d < best) best = d;
    }
    return best;
}

function pickByAnchor(cands, anchor, tolerance) {
    if (!anchor || !cands.length) return null;
    const aStart = anchor.lineStart;
    const aEnd = anchor.lineEnd || aStart;
    const exactStart = cands.filter(c => c.startLine === aStart);
    if (exactStart.length === 1) return exactStart[0];
    const inside = cands.filter(c => c.startLine <= aEnd && c.endLine >= aStart);
    if (inside.length === 1) return inside[0];
    const scored = cands.map(c => ({ c, d: anchorDist(c, anchor) })).filter(x => x.d <= tolerance).sort((a, b) => a.d - b.d);
    if (scored.length === 1) return scored[0].c;
    if (scored.length >= 2 && scored[0].d < scored[1].d) return scored[0].c;
    return null;
}

function pickAnchoredWithPref(pool, prefPools, anchor, tolerance) {
    const aAll = pickByAnchor(pool, anchor, tolerance);
    const minD = minAnchorDist(pool, anchor);
    let pref = null;
    for (const sub of prefPools) {
        if (!sub || !sub.length) continue;
        const cand = pickByAnchor(sub, anchor, tolerance);
        if (!cand) continue;
        const cd = anchorDist(cand, anchor);
        if (cd > minD) continue;
        if (!pref || cd < anchorDist(pref, anchor)) pref = cand;
    }
    if (aAll && pref) {
        const dAll = anchorDist(aAll, anchor);
        const dPref = anchorDist(pref, anchor);
        if (dAll < dPref) return aAll;
        if (dPref < dAll) return pref;
        if (aAll.startLine === anchor.lineStart && pref.startLine !== anchor.lineStart) return aAll;
        return pref;
    }
    return aAll || pref;
}

function replaceSlice(arr, start, deleteCount, items) {
    return arr.slice(0, start).concat(items, arr.slice(start + deleteCount));
}

function formatMatchLines(matchLines, totalCount = matchLines.length) {
    const shown = matchLines.slice(0, MAX_MATCH_LINES_MSG).join(', ');
    return totalCount > MAX_MATCH_LINES_MSG ? `${shown}, … (+${totalCount - MAX_MATCH_LINES_MSG} more)` : shown;
}

function boundFailedPayload(op, payload) {
    const s = sliceSafeHead(String(payload == null ? '' : payload), MAX_FAILED_PAYLOAD_CHARS);
    return op === 'replace' ? { replace: s } : { content: s };
}

function bestGuessLine(lines, search, anchor) {
    if (anchor && anchor.lineStart >= 1) return Math.min(Math.max(1, lines.length), anchor.lineStart);
    const rawProbe = normNl(search).split('\n').map(l => l.trim()).filter(Boolean).sort((a, b) => b.length - a.length)[0] || '';
    const probe = rawProbe.length > 240 ? sliceSafeHead(rawProbe, 240) : rawProbe;
    if (!probe || !lines.length) return 1;
    const tokens = [...new Set(probe.toLowerCase().split(/[^a-z0-9_$-]+/).filter(t => t.length >= 2))].slice(0, 32);
    const lowProbe = probe.toLowerCase();
    let bestIdx = 0;
    let bestScore = -1;
    for (let i = 0; i < lines.length; i++) {
        const low = lines[i].trim().toLowerCase();
        if (!low) continue;
        let score = 0;
        if (low === lowProbe) score = 1000;
        else if (low.includes(lowProbe) || (low.length >= 6 && lowProbe.includes(low))) score = 500;
        else if (tokens.length) {
            for (const tk of tokens) if (low.includes(tk)) score += tk.length;
        }
        if (score > bestScore) { bestScore = score; bestIdx = i; }
    }
    return bestIdx + 1;
}

function formatAmbiguousNear(code, matchLines) {
    return matchLines.slice(0, 3).map(ln => `--- candidate near line ${ln} ---\n${extractSnippet(code, ln, 2)}`).join('\n');
}

function findLineMatches(lines, wantRaw, normalizeFn) {
    const want = wantRaw.map(normalizeFn);
    const norm = lines.map(normalizeFn);
    const hits = [];
    for (let k = 0; k + want.length <= norm.length; k++) {
        let ok = true;
        for (let q = 0; q < want.length; q++) {
            if (norm[k + q] !== want[q]) { ok = false; break; }
        }
        if (ok) hits.push({ at: k, len: want.length, startLine: k + 1, endLine: k + want.length });
    }
    return hits;
}

/**
 * Atomically apply an array of patch hunks to one code section.
 * Exact match runs first, then indentation/whitespace-tolerant matching (re-indenting
 * replacements to match target base indent). Ambiguous multi-matches are rejected unless
 * disambiguated by exact full-line indentation or a line-number anchor.
 * Never returns a half-applied `text` when any hunk fails.
 */
export function applySectionPatches(source, hunks, opts = {}) {
    const orig = normNl(source);
    const list = Array.isArray(hunks) ? hunks : [];
    if (!list.length) return { ok: true, text: orig, applied: 0, failed: [], succeededIndices: [] };
    const section = String(opts.section || '');
    const tolerance = opts.anchorTolerance != null && Number.isFinite(Number(opts.anchorTolerance))
        ? Math.max(0, Math.round(Number(opts.anchorTolerance)))
        : 10;

    let cur = orig;
    const edits = [];
    const mapLineFrom = (line, startIdx = 0, inclusive = false) => {
        let pos = line;
        for (let ei = startIdx; ei < edits.length; ei++) {
            const e = edits[ei];
            if (e.inclusive || inclusive ? pos >= e.atCur : pos > e.atCur) {
                pos = e.delta < 0 ? Math.max(e.atCur, pos + e.delta) : pos + e.delta;
            }
        }
        return pos;
    };
    const mapLine = (origLine, inclusive = false) => mapLineFrom(origLine, 0, inclusive);
    const failed = [];
    const failedMeta = [];
    const pushFailed = (rec, meta = {}) => {
        failed.push(rec);
        failedMeta.push(Object.assign({ rec, editIdx: edits.length }, meta));
    };
    const succeededIndices = [];

    for (let i = 0; i < list.length; i++) {
        const h = list[i];
        if (!h || typeof h !== 'object') {
            failed.push({ index: i, section, op: 'unknown', reason: 'invalid-hunk', message: 'Invalid patch hunk.', search: '', lineHint: 1, nearLines: '' });
            continue;
        }
        const op = String(h.op || 'replace').toLowerCase();
        const rawAnchor = (h.lineStart != null && Number(h.lineStart) >= 1)
            ? { lineStart: Math.round(Number(h.lineStart)), lineEnd: Math.round(Number(h.lineEnd || h.lineStart)) }
            : null;
        const mappedAnchor = rawAnchor
            ? { lineStart: mapLine(rawAnchor.lineStart), lineEnd: mapLine(rawAnchor.lineEnd) }
            : null;

        if (op === 'append') {
            const content = normNl(h.content ?? h.replace ?? '');
            const beforeLines = cur === '' ? 0 : countNewlines(cur) + 1;
            cur = cur ? (cur + (cur.endsWith('\n') ? '' : '\n') + content) : content;
            const afterLines = cur === '' ? 0 : countNewlines(cur) + 1;
            edits.push({ atCur: beforeLines + 1, delta: afterLines - beforeLines, inclusive: false });
            succeededIndices.push(i);
            continue;
        }

        if (op === 'prepend') {
            const content = normNl(h.content ?? h.replace ?? '');
            const beforeLines = cur === '' ? 0 : countNewlines(cur) + 1;
            cur = cur ? (content + (content.endsWith('\n') ? '' : '\n') + cur) : content;
            const afterLines = cur === '' ? 0 : countNewlines(cur) + 1;
            edits.push({ atCur: 1, delta: afterLines - beforeLines, inclusive: true });
            succeededIndices.push(i);
            continue;
        }

        if (op === 'insert-at') {
            const rawLine = Number(h.line ?? h.lineStart);
            const lines = cur === '' ? [] : cur.split('\n');
            const content = normNl(h.content ?? h.replace ?? '');
            const targetLine = Number.isInteger(rawLine) && rawLine >= 1 ? mapLine(rawLine) : NaN;
            if (!Number.isInteger(rawLine) || rawLine < 1 || targetLine < 1 || targetLine > lines.length + 1) {
                const maxLn = Math.max(1, lines.length);
                const hintSrc = Number.isFinite(targetLine) ? targetLine : rawLine;
                const hint = Number.isFinite(hintSrc) ? Math.max(1, Math.min(maxLn, Math.round(hintSrc))) : 1;
                pushFailed(Object.assign({
                    index: i, section, op, reason: 'line-out-of-range',
                    message: `Line ${h.line ?? h.lineStart} is outside valid range 1..${lines.length + 1}.`,
                    search: '', lineHint: hint, nearLines: extractSnippet(lines.length ? lines : [''], hint, 5),
                }, boundFailedPayload(op, content)), { radius: 5 });
                continue;
            }
            const ins = content.split('\n');
            cur = replaceSlice(lines, targetLine - 1, 0, ins).join('\n');
            edits.push({ atCur: targetLine, delta: ins.length, inclusive: true });
            succeededIndices.push(i);
            continue;
        }

        if (op !== 'replace' && op !== 'insert-before' && op !== 'insert-after') {
            failed.push({ index: i, section, op, reason: 'unknown-op', message: `Unsupported patch op "${op}".`, search: '', lineHint: 1, nearLines: '' });
            continue;
        }

        const search = normNl(h.search ?? '');
        const payload = normNl(op === 'replace' ? (h.replace ?? h.content ?? '') : (h.content ?? h.replace ?? ''));
        if (!search.trim()) {
            if (op === 'replace' && !rawAnchor) {
                // Legacy compatibility: unanchored empty SEARCH appends to the section.
                const beforeLines = cur === '' ? 0 : countNewlines(cur) + 1;
                cur = cur ? (cur + (cur.endsWith('\n') ? '' : '\n') + payload) : payload;
                const afterLines = cur === '' ? 0 : countNewlines(cur) + 1;
                edits.push({ atCur: beforeLines + 1, delta: afterLines - beforeLines, inclusive: false });
                succeededIndices.push(i);
            } else {
                const hint = mappedAnchor ? Math.max(1, mappedAnchor.lineStart) : 1;
                const msg = op === 'replace'
                    ? 'Empty SEARCH cannot be combined with a line anchor; provide SEARCH lines or use INSERT AT LINE.'
                    : `${op} requires a non-empty target anchor.`;
                pushFailed(Object.assign({
                    index: i, section, op, reason: 'empty-anchor', message: msg,
                    search: '', lineHint: hint, nearLines: extractSnippet(cur, hint, 5),
                }, boundFailedPayload(op, payload)), { radius: 5 });
            }
            continue;
        }

        // 1. Exact substring matches (prefer line anchor, then exact full-line indentation)
        const exact = [];
        const searchNl = countNewlines(search);
        let prevPos = 0;
        let curLine = 1;
        let pos = cur.indexOf(search);
        while (pos >= 0) {
            for (let k = prevPos; k < pos; k++) if (cur.charCodeAt(k) === 10) curLine++;
            prevPos = pos;
            const end = pos + search.length;
            const startLine = curLine;
            const endLine = startLine + searchNl;
            const fullLine = (pos === 0 || cur.charCodeAt(pos - 1) === 10) && (end === cur.length || cur.charCodeAt(end) === 10);
            exact.push({ start: pos, end, startLine, endLine, fullLine });
            pos = cur.indexOf(search, pos + 1);
        }
        if (exact.length > 0) {
            let chosen = null;
            let pool = exact;
            if (pool.length === 1) {
                chosen = pool[0];
            } else {
                const fullOnly = pool.filter(m => m.fullLine);
                if (mappedAnchor) {
                    chosen = pickAnchoredWithPref(pool, [fullOnly], mappedAnchor, tolerance);
                } else if (fullOnly.length === 1) {
                    chosen = fullOnly[0];
                } else if (fullOnly.length > 1) {
                    pool = fullOnly;
                }
            }
            if (!chosen) {
                const matchLines = pool.slice(0, MAX_MATCH_LINES_STORE).map(m => m.startLine);
                pushFailed(Object.assign({
                    index: i, section, op, reason: 'ambiguous',
                    message: `SEARCH matched ${pool.length} places (lines ${formatMatchLines(matchLines, pool.length)}). Add surrounding context or an @L<line> anchor.`,
                    search, matchCount: pool.length, matchLines,
                    lineHint: (mappedAnchor && mappedAnchor.lineStart) || matchLines[0],
                    nearLines: formatAmbiguousNear(cur, matchLines),
                }, boundFailedPayload(op, payload)), { ws: false });
                continue;
            }
            const beforeNl = countNewlines(cur);
            const lineStartIdx = cur.lastIndexOf('\n', chosen.start - 1) + 1;
            const prefixWs = cur.slice(lineStartIdx, chosen.start);
            const atLineEnd = chosen.end === cur.length || cur.charCodeAt(chosen.end) === 10;
            const singleLineIndented = !chosen.fullLine && !search.includes('\n') && atLineEnd && /^[ \t]+$/.test(prefixWs);
            if (singleLineIndented && (op !== 'replace' || payload.includes('\n') || payload === '')) {
                const indented = reindentLines(payload, '', prefixWs).join('\n');
                if (op === 'replace') {
                    cur = cur.slice(0, lineStartIdx) + indented + cur.slice(chosen.end);
                } else if (op === 'insert-before') {
                    cur = cur.slice(0, lineStartIdx) + indented + '\n' + cur.slice(lineStartIdx);
                } else {
                    cur = cur.slice(0, chosen.end) + '\n' + indented + cur.slice(chosen.end);
                }
            } else if (op === 'replace') {
                cur = cur.slice(0, chosen.start) + payload + cur.slice(chosen.end);
            } else if (op === 'insert-before') {
                const sep = (chosen.start === 0 || cur.charCodeAt(chosen.start - 1) === 10) && !payload.endsWith('\n') ? '\n' : '';
                cur = cur.slice(0, chosen.start) + payload + sep + cur.slice(chosen.start);
            } else {
                const sep = atLineEnd && !payload.startsWith('\n') ? '\n' : '';
                cur = cur.slice(0, chosen.end) + sep + payload + cur.slice(chosen.end);
            }
            const delta = countNewlines(cur) - beforeNl;
            edits.push({ atCur: op === 'insert-after' ? chosen.endLine : chosen.startLine, delta, inclusive: op === 'insert-before' });
            succeededIndices.push(i);
            continue;
        }

        // 2. Indentation / whitespace-tolerant line matching
        const wantRaw = search.split('\n');
        while (wantRaw.length && !wantRaw[0].trim()) wantRaw.shift();
        while (wantRaw.length && !wantRaw[wantRaw.length - 1].trim()) wantRaw.pop();
        const curLines = cur.split('\n');
        let cands = findLineMatches(curLines, wantRaw, l => l.trim());
        if (!cands.length) {
            cands = findLineMatches(curLines, wantRaw, l => l.trim().replace(/[ \t]+/g, ' '));
        }
        if (cands.length > 0) {
            let chosen = null;
            let pool = cands;
            const searchBase = commonIndent(wantRaw);
            if (pool.length === 1) {
                chosen = pool[0];
            } else {
                const exactIndent = pool.filter(c => wantRaw.every((wl, q) => !wl.trim() || leadingWs(curLines[c.at + q]) === leadingWs(wl)));
                const relIndent = pool.filter(c => {
                    const tb = commonIndent(curLines.slice(c.at, c.at + c.len));
                    return wantRaw.every((wl, q) => !wl.trim() || (leadingWs(curLines[c.at + q]).length - tb.length) === (leadingWs(wl).length - searchBase.length));
                });
                if (mappedAnchor) {
                    chosen = pickAnchoredWithPref(pool, [exactIndent, relIndent], mappedAnchor, tolerance);
                } else if (exactIndent.length === 1) {
                    chosen = exactIndent[0];
                } else if (exactIndent.length > 1) {
                    pool = exactIndent;
                } else if (relIndent.length === 1) {
                    chosen = relIndent[0];
                } else if (relIndent.length > 1) {
                    pool = relIndent;
                }
            }
            if (!chosen) {
                const matchLines = pool.slice(0, MAX_MATCH_LINES_STORE).map(c => c.startLine);
                pushFailed(Object.assign({
                    index: i, section, op, reason: 'ambiguous',
                    message: `SEARCH matched ${pool.length} places (whitespace-tolerant, lines ${formatMatchLines(matchLines, pool.length)}). Add surrounding context or an @L<line> anchor.`,
                    search, matchCount: pool.length, matchLines,
                    lineHint: (mappedAnchor && mappedAnchor.lineStart) || matchLines[0],
                    nearLines: formatAmbiguousNear(curLines, matchLines),
                }, boundFailedPayload(op, payload)), { ws: true });
                continue;
            }
            const targetBase = commonIndent(curLines.slice(chosen.at, chosen.at + chosen.len));
            const repLines = reindentLines(payload, searchBase, targetBase);
            let nextLines;
            let delta = 0;
            if (op === 'replace') {
                nextLines = replaceSlice(curLines, chosen.at, chosen.len, repLines);
                delta = repLines.length - chosen.len;
            } else if (op === 'insert-before') {
                nextLines = replaceSlice(curLines, chosen.at, 0, repLines);
                delta = repLines.length;
            } else {
                nextLines = replaceSlice(curLines, chosen.at + chosen.len, 0, repLines);
                delta = repLines.length;
            }
            cur = nextLines.join('\n');
            edits.push({ atCur: op === 'insert-after' ? chosen.endLine : chosen.startLine, delta, inclusive: op === 'insert-before' });
            succeededIndices.push(i);
            continue;
        }

        // 3. No match (snippet and hint grounded in post-edit `cur` for retry alignment)
        const hint = bestGuessLine(curLines, search, mappedAnchor);
        pushFailed(Object.assign({
            index: i, section, op, reason: 'not-found',
            message: 'SEARCH block was not found in the current section.',
            search, lineHint: hint, nearLines: extractSnippet(curLines, hint, 6),
        }, boundFailedPayload(op, payload)), { radius: 6, rawAnchor });
    }

    if (failed.length > 0) {
        if (edits.length > 0 && failedMeta.some(fm => fm.editIdx < edits.length)) {
            const finalLines = cur.split('\n');
            for (const fm of failedMeta) {
                if (fm.editIdx >= edits.length) continue;
                const rec = fm.rec;
                if (rec.reason === 'ambiguous' && Array.isArray(rec.matchLines)) {
                    rec.matchLines = rec.matchLines.map(ln => mapLineFrom(ln, fm.editIdx));
                    rec.lineHint = mapLineFrom(rec.lineHint, fm.editIdx);
                    const wsNote = fm.ws ? 'whitespace-tolerant, ' : '';
                    rec.message = `SEARCH matched ${rec.matchCount} places (${wsNote}lines ${formatMatchLines(rec.matchLines, rec.matchCount)}). Add surrounding context or an @L<line> anchor.`;
                    rec.nearLines = formatAmbiguousNear(finalLines, rec.matchLines);
                } else if (rec.reason === 'not-found') {
                    const anc = fm.rawAnchor ? { lineStart: mapLine(fm.rawAnchor.lineStart), lineEnd: mapLine(fm.rawAnchor.lineEnd) } : null;
                    rec.lineHint = bestGuessLine(finalLines, rec.search, anc);
                    rec.nearLines = extractSnippet(finalLines, rec.lineHint, fm.radius || 6);
                } else if (fm.radius) {
                    rec.lineHint = Math.max(1, Math.min(finalLines.length, mapLineFrom(rec.lineHint, fm.editIdx)));
                    rec.nearLines = extractSnippet(finalLines, rec.lineHint, fm.radius);
                }
            }
        }
        return { ok: false, text: orig, partialText: cur, applied: 0, failed, succeededIndices };
    }
    return { ok: true, text: cur, partialText: cur, applied: succeededIndices.length, failed: [], succeededIndices };
}

/**
 * Atomically apply a parsed app reply across `html`, `css`, and `js`, then run `validateAppCode`.
 * `next` is the candidate code (preserved even on validation failure so a targeted retry can
 * inspect it); `ok` is true only when every section applied cleanly with zero rejections,
 * zero malformed hunks, and valid code.
 */
export function applyAppReply(base, parsed, { mode = 'patch', allowFullSection = false, validate = true } = {}) {
    const src = { html: normNl(base && base.html), css: normNl(base && base.css), js: normNl(base && base.js) };
    const strictPatch = mode === 'patch' && !allowFullSection;
    const rejectedFullSections = [...(Array.isArray(parsed && parsed.rejectedFullSections) ? parsed.rejectedFullSections : [])];
    const malformed = [...(Array.isArray(parsed && parsed.malformed) ? parsed.malformed : [])];
    const candidate = Object.assign({}, src);
    const partial = Object.assign({}, src);
    const failed = [];
    const succeededHunks = {};
    const changedSections = [];

    for (const sec of APP_SECTIONS) {
        if (parsed && parsed[sec] != null) {
            if (strictPatch && src[sec].trim() !== '') {
                if (!rejectedFullSections.includes(sec)) rejectedFullSections.push(sec);
            } else {
                candidate[sec] = normNl(parsed[sec]);
                partial[sec] = candidate[sec];
            }
        }
        const hunks = parsed && parsed.patches && Array.isArray(parsed.patches[sec]) ? parsed.patches[sec] : [];
        if (hunks.length) {
            const r = applySectionPatches(candidate[sec], hunks, { section: sec });
            if (r.succeededIndices.length) succeededHunks[sec] = r.succeededIndices.map(idx => hunks[idx]);
            if (r.ok) {
                candidate[sec] = r.text;
                partial[sec] = r.text;
            } else {
                partial[sec] = r.partialText !== undefined ? r.partialText : candidate[sec];
                failed.push(...r.failed);
            }
        }
        if (candidate[sec] !== src[sec]) changedSections.push(sec);
    }

    if (rejectedFullSections.length || malformed.length || failed.length) {
        return {
            ok: false,
            text: src,
            next: src,
            partial,
            failed,
            succeededHunks,
            rejectedFullSections,
            malformed,
            validation: null,
            changedSections: [],
        };
    }

    const validation = validate ? validateAppCode(candidate) : { ok: true, errors: [], jsCheckSkipped: false, breakouts: [] };
    return {
        ok: validation.ok,
        text: validation.ok ? candidate : src,
        next: candidate,
        partial: candidate,
        failed: [],
        succeededHunks,
        rejectedFullSections: [],
        malformed: [],
        validation,
        changedSections,
    };
}

/* ---------- validation & static warnings ---------- */

const VOID_TAGS = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title']);
const OPTIONAL_END_TAGS = new Set(['li', 'option', 'p', 'tr', 'td', 'th', 'dt', 'dd']);
const P_CLOSERS = new Set([
    'address', 'article', 'aside', 'blockquote', 'details', 'dialog', 'dd', 'div', 'dl', 'dt',
    'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'header', 'hgroup', 'hr', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'search', 'section', 'table', 'ul',
]);
const P_NO_AUTO_CLOSE_PARENTS = new Set(['a', 'audio', 'del', 'ins', 'map', 'noscript', 'video']);
const SCRIPT_BREAKOUT_RE = /<\/script(?=[>\s/]|$)/i;
const STYLE_BREAKOUT_RE = /<\/style(?=[>\s/]|$)/i;
const JS_REGEX_OP_RE = /^[([{:;,=!?&|+\-*%^~<>]$/;
const JS_REGEX_KW_RE = /^(return|typeof|void|delete|in|instanceof|case|throw|new|else|do|yield|await)$/;
const JS_COND_KW_RE = /^(if|while|for|with)$/;
const JS_BLOCK_PAREN_KW_RE = /^(if|while|for|with|catch|switch)$/;
const JS_BLOCK_KW_RE = /^(else|do|try|finally|catch)$/;

function canAutoCloseOnParent(openTag, closeTag) {
    if (openTag === 'p') return !P_NO_AUTO_CLOSE_PARENTS.has(closeTag);
    if (openTag === 'li') return closeTag === 'ul' || closeTag === 'ol' || closeTag === 'menu';
    if (openTag === 'option') return closeTag === 'select' || closeTag === 'optgroup' || closeTag === 'datalist';
    if (openTag === 'dt' || openTag === 'dd') return closeTag === 'dl' || closeTag === 'div';
    if (openTag === 'td' || openTag === 'th') return closeTag === 'tr' || closeTag === 'tbody' || closeTag === 'thead' || closeTag === 'tfoot' || closeTag === 'table';
    if (openTag === 'tr') return closeTag === 'tbody' || closeTag === 'thead' || closeTag === 'tfoot' || closeTag === 'table';
    return false;
}

function checkJsBalance(js, { balance = true, topLevelReturn = true } = {}) {
    const errors = [];
    const stack = [];
    const pairs = { '{': '}', '(': ')', '[': ']' };
    const closers = { '}': '{', ')': '(', ']': '[' };
    let cachedLines = null;
    const snip = (ln, r = 3) => {
        if (!cachedLines) cachedLines = js.split('\n');
        return extractSnippet(cachedLines, ln, r);
    };
    const pushErr = (ln, message) => {
        if (errors.length >= MAX_VALIDATION_ERRORS) return false;
        errors.push({ section: 'js', kind: 'syntax', message, line: ln, snippet: snip(ln, 3) });
        return errors.length < MAX_VALIDATION_ERRORS;
    };
    let line = 1;
    let i = 0;
    let prevSig = '';
    let prevWasProp = false;
    let sawNewline = false;
    let fnDepth = 0;
    const n = js.length;
    const setPrev = (sig, isProp = false) => { prevSig = sig; prevWasProp = isProp; sawNewline = false; };
    const isRegexStart = () => !prevSig
        || prevSig === ')cond'
        || prevSig === '}block'
        || prevSig === '=>'
        || JS_REGEX_OP_RE.test(prevSig)
        || (!prevWasProp && JS_REGEX_KW_RE.test(prevSig));

    const scanTemplate = () => {
        const startLine = line;
        i++; // skip ` or }
        while (i < n) {
            const ch = js[i];
            if (ch === '\\') { if (js[i + 1] === '\n') line++; i += 2; continue; }
            if (ch === '\n') { line++; i++; continue; }
            if (ch === '`') { i++; setPrev('`'); return true; }
            if (ch === '$' && js[i + 1] === '{') {
                stack.push({ ch: '${', line, isBlock: false });
                fnDepth++;
                i += 2;
                setPrev('{');
                return true;
            }
            i++;
        }
        if (balance) pushErr(startLine, `Unclosed template literal starting at line ${startLine}.`);
        return false;
    };

    while (i < n && errors.length < MAX_VALIDATION_ERRORS) {
        const ch = js[i];
        if (ch === '\n') { line++; sawNewline = true; i++; continue; }
        if (ch === ' ' || ch === '\t' || ch === '\r') { i++; continue; }
        if (ch === '/' && js[i + 1] === '/') {
            i += 2;
            while (i < n && js[i] !== '\n') i++;
            continue;
        }
        if (ch === '/' && js[i + 1] === '*') {
            const startLine = line;
            i += 2;
            let closed = false;
            while (i < n) {
                if (js[i] === '\n') { line++; sawNewline = true; }
                if (js[i] === '*' && js[i + 1] === '/') { i += 2; closed = true; break; }
                i++;
            }
            if (!closed && balance) pushErr(startLine, `Unclosed block comment starting at line ${startLine}.`);
            continue;
        }
        if (ch === '"' || ch === "'") {
            const startLine = line;
            const q = ch;
            i++;
            let closed = false;
            while (i < n) {
                if (js[i] === '\\') { if (js[i + 1] === '\n') line++; i += 2; continue; }
                if (js[i] === '\n') break;
                if (js[i] === q) { i++; closed = true; break; }
                i++;
            }
            if (!closed && balance && !pushErr(startLine, `Unclosed string literal at line ${startLine}.`)) break;
            setPrev(q);
            continue;
        }
        if (ch === '`') {
            if (!scanTemplate()) break;
            continue;
        }
        if (ch === '/' && isRegexStart()) {
            const startLine = line;
            i++;
            let inCls = false;
            let closed = false;
            while (i < n && js[i] !== '\n') {
                if (js[i] === '\\') {
                    if (i + 1 >= n || js[i + 1] === '\n') break;
                    i += 2;
                    continue;
                }
                if (js[i] === '[') inCls = true;
                else if (js[i] === ']') inCls = false;
                else if (js[i] === '/' && !inCls) { i++; closed = true; break; }
                i++;
            }
            if (!closed) {
                if (balance && !pushErr(startLine, `Unclosed regular expression literal at line ${startLine}.`)) break;
                while (i < n && js[i] !== '\n') i++;
            } else {
                while (i < n && /[A-Za-z]/.test(js[i])) i++;
            }
            setPrev('regex');
            continue;
        }
        if ((ch === '+' && js[i + 1] === '+') || (ch === '-' && js[i + 1] === '-')) {
            setPrev(ch + ch);
            i += 2;
            continue;
        }
        if (ch === '=' && js[i + 1] === '>') {
            setPrev('=>');
            i += 2;
            continue;
        }
        if (pairs[ch]) {
            if (ch === '(') {
                const isCond = !prevWasProp && JS_COND_KW_RE.test(prevSig);
                const isBlockParen = !prevWasProp && JS_BLOCK_PAREN_KW_RE.test(prevSig);
                stack.push({ ch, line, isCond, isBlockParen });
            } else if (ch === '{') {
                const isBlock = fnDepth === 0 && (
                    !prevSig || prevSig === ';' || prevSig === '{' || prevSig === '}block'
                    || prevSig === ')cond' || prevSig === ')block'
                    || (!prevWasProp && JS_BLOCK_KW_RE.test(prevSig))
                );
                if (!isBlock) fnDepth++;
                stack.push({ ch, line, isBlock });
            } else {
                stack.push({ ch, line });
            }
            setPrev(ch);
            i++;
            continue;
        }
        if (closers[ch]) {
            const top = stack[stack.length - 1];
            if (ch === '}' && top && top.ch === '${') {
                stack.pop();
                if (fnDepth > 0) fnDepth--;
                if (!scanTemplate()) break;
                continue;
            }
            if (!top || top.ch !== closers[ch]) {
                if (balance) pushErr(line, `Unexpected "${ch}" at line ${line}.`);
                return errors;
            }
            stack.pop();
            if (ch === '}' && !top.isBlock) {
                if (fnDepth > 0) fnDepth--;
            }
            if (ch === ')' && top.isCond) setPrev(')cond');
            else if (ch === ')' && top.isBlockParen) setPrev(')block');
            else if (ch === '}' && top.isBlock) setPrev('}block');
            else setPrev(ch);
            i++;
            continue;
        }
        if (/[A-Za-z_$]/.test(ch)) {
            let j = i + 1;
            while (j < n && /[A-Za-z0-9_$]/.test(js[j])) j++;
            const word = js.slice(i, j);
            const isProp = prevSig === '.';
            if (topLevelReturn && word === 'return' && !isProp && fnDepth === 0) {
                const stmtStart = !prevSig || sawNewline || prevSig === ';' || prevSig === '{' || prevSig === '}'
                    || prevSig === '}block' || prevSig === ')cond' || prevSig === ':'
                    || (!prevWasProp && (prevSig === 'else' || prevSig === 'do'));
                if (stmtStart && !pushErr(line, `Illegal top-level return statement at line ${line} (app JS runs inside a <script>, not a function).`)) {
                    break;
                }
            }
            setPrev(word, isProp);
            i = j;
            continue;
        }
        setPrev(ch);
        i++;
    }
    if (balance && stack.length && errors.length < MAX_VALIDATION_ERRORS) {
        for (const top of stack.slice(-5).reverse()) {
            if (!pushErr(top.line, `Unclosed "${top.ch}" from line ${top.line}.`)) break;
        }
    }
    return errors;
}

function checkCss(css) {
    const errors = [];
    const breakouts = [];
    let cachedLines = null;
    const snip = (ln, r = 3) => {
        if (!cachedLines) cachedLines = css.split('\n');
        return extractSnippet(cachedLines, ln, r);
    };
    const pushErr = (kind, ln, message, r = 3) => {
        if (errors.length >= MAX_VALIDATION_ERRORS) return false;
        errors.push({ section: 'css', kind, message, line: ln, snippet: snip(ln, r) });
        return errors.length < MAX_VALIDATION_ERRORS;
    };
    const bm = STYLE_BREAKOUT_RE.exec(css);
    if (bm) {
        const line = countLinesBefore(css, bm.index);
        const message = 'Forbidden </style> breakout sequence in CSS.';
        pushErr('breakout', line, message, 2);
        breakouts.push({ section: 'css', message, line });
    }
    const stack = [];
    let line = 1;
    let i = 0;
    const n = css.length;
    while (i < n && errors.length < MAX_VALIDATION_ERRORS) {
        const ch = css[i];
        if (ch === '\n') { line++; i++; continue; }
        if (ch === '/' && css[i + 1] === '*') {
            const startLine = line;
            i += 2;
            let closed = false;
            while (i < n) {
                if (css[i] === '\n') line++;
                if (css[i] === '*' && css[i + 1] === '/') { i += 2; closed = true; break; }
                i++;
            }
            if (!closed) pushErr('balance', startLine, `Unclosed CSS comment starting at line ${startLine}.`);
            continue;
        }
        if (ch === '"' || ch === "'") {
            const startLine = line;
            const q = ch;
            i++;
            let closed = false;
            while (i < n) {
                if (css[i] === '\\') { if (css[i + 1] === '\n') line++; i += 2; continue; }
                if (css[i] === '\n') break;
                if (css[i] === q) { i++; closed = true; break; }
                i++;
            }
            if (!closed) pushErr('balance', startLine, `Unclosed CSS string at line ${startLine}.`);
            continue;
        }
        if (ch === '{') { stack.push(line); i++; continue; }
        if (ch === '}') {
            if (!stack.length) pushErr('balance', line, `Unexpected "}" in CSS at line ${line}.`);
            else stack.pop();
            i++;
            continue;
        }
        i++;
    }
    if (errors.length < MAX_VALIDATION_ERRORS) {
        for (const ln of stack.slice(-3)) {
            if (!pushErr('balance', ln, `Unclosed "{" in CSS from line ${ln}.`)) break;
        }
    }
    return { errors, breakouts };
}

function checkHtml(html, { breakoutsOnly = false } = {}) {
    const errors = [];
    const breakouts = [];
    const stack = [];
    let foreignDepth = 0;
    let balanceErrs = 0;
    let cachedLines = null;
    const snip = (ln, r = 3) => {
        if (!cachedLines) cachedLines = html.split('\n');
        return extractSnippet(cachedLines, ln, r);
    };
    const pushBalance = (ln, message) => {
        if (breakoutsOnly || balanceErrs >= MAX_VALIDATION_ERRORS) return;
        balanceErrs++;
        errors.push({ section: 'html', kind: 'balance', message, line: ln, snippet: snip(ln, 3) });
    };
    const pushBreakout = (ln, message) => {
        if (breakouts.length >= MAX_BREAKOUTS) return;
        breakouts.push({ section: 'html', message, line: ln });
        if (!breakoutsOnly) {
            errors.push({ section: 'html', kind: 'breakout', message, line: ln, snippet: snip(ln, 2) });
        }
    };
    const popStack = () => {
        const s = stack.pop();
        if (s && (s.tag === 'svg' || s.tag === 'math') && foreignDepth > 0) foreignDepth--;
        return s;
    };
    const popTo = idx => {
        while (stack.length > idx) popStack();
    };
    const trackBalance = () => !breakoutsOnly && balanceErrs < MAX_VALIDATION_ERRORS;
    let line = 1;
    let i = 0;
    const n = html.length;

    while (i < n) {
        if (!trackBalance() && breakouts.length >= MAX_BREAKOUTS) break;
        const lt = html.indexOf('<', i);
        if (lt < 0) break;
        for (let k = i; k < lt; k++) if (html.charCodeAt(k) === 10) line++;
        i = lt;

        if (html.startsWith('<!--', i)) {
            const startLine = line;
            const end = html.indexOf('-->', i + 4);
            if (end < 0) {
                pushBalance(startLine, `Unclosed HTML comment starting at line ${startLine}.`);
                break;
            }
            for (let k = i; k < end + 3; k++) if (html.charCodeAt(k) === 10) line++;
            i = end + 3;
            continue;
        }
        if (html[i + 1] === '!' || html[i + 1] === '?') {
            const end = html.indexOf('>', i + 2);
            if (end < 0) break;
            for (let k = i; k <= end; k++) if (html.charCodeAt(k) === 10) line++;
            i = end + 1;
            continue;
        }

        const isClose = html[i + 1] === '/';
        const nameStart = i + (isClose ? 2 : 1);
        if (nameStart >= n || !/[A-Za-z]/.test(html[nameStart])) { i++; continue; }
        let j = nameStart + 1;
        while (j < n && /[A-Za-z0-9:-]/.test(html[j])) j++;
        const tag = html.slice(nameStart, j).toLowerCase();
        const tagLine = line;

        // Scan to closing '>', skipping quoted attribute values.
        let quote = '';
        let closed = false;
        while (j < n) {
            const ch = html[j];
            if (ch === '\n') line++;
            if (quote) {
                if (ch === quote) quote = '';
            } else if (ch === '"' || ch === "'") {
                quote = ch;
            } else if (ch === '>') {
                closed = true;
                break;
            }
            j++;
        }
        if (!closed) {
            if (isClose && (tag === 'script' || tag === 'style')) {
                pushBreakout(tagLine, `Stray </${tag} breakout in HTML at line ${tagLine}.`);
            } else {
                pushBalance(tagLine, `Unclosed <${isClose ? '/' : ''}${tag}> tag at line ${tagLine}.`);
            }
            break;
        }
        let hasSlash = false;
        if (!isClose) {
            let b = j - 1;
            while (b > i && (html[b] === ' ' || html[b] === '\t' || html[b] === '\n' || html[b] === '\r')) b--;
            hasSlash = html[b] === '/';
        }
        const selfClose = hasSlash && (foreignDepth > 0 || tag === 'svg' || tag === 'math');
        const rawTag = (!isClose && tag === 'meta') ? html.slice(i, j + 1) : '';
        i = j + 1;

        if (rawTag) {
            const hm = /\bhttp-equiv\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'/]+))/i.exec(rawTag);
            if (hm) {
                const hv = (hm[1] ?? hm[2] ?? hm[3] ?? '')
                    .replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCharCode(parseInt(h, 16) || 0))
                    .replace(/&#(\d+);?/g, (_, d) => String.fromCharCode(parseInt(d, 10) || 0))
                    .replace(/[\u0000-\u0020]+/g, ' ').trim().toLowerCase();
                if (hv === 'refresh') {
                    pushBreakout(tagLine, `Forbidden <meta http-equiv="refresh"> tag in HTML at line ${tagLine} (navigation is blocked inside the sandbox).`);
                }
            }
        }

        if (isClose) {
            if (VOID_TAGS.has(tag)) continue;
            if (tag === 'script' || tag === 'style') {
                pushBreakout(tagLine, `Stray </${tag}> breakout in HTML at line ${tagLine}.`);
                continue;
            }
            if (!trackBalance()) {
                if ((tag === 'svg' || tag === 'math') && foreignDepth > 0) foreignDepth--;
                continue;
            }
            const top = stack[stack.length - 1];
            if (top && top.tag === tag) {
                popStack();
            } else {
                let matchedOpt = -1;
                if (foreignDepth === 0 && stack.length) {
                    let k = stack.length - 1;
                    while (k >= 0 && stack[k].tag !== tag && canAutoCloseOnParent(stack[k].tag, tag)) k--;
                    if (k >= 0 && stack[k].tag === tag) matchedOpt = k;
                }
                if (matchedOpt >= 0) {
                    popTo(matchedOpt);
                } else {
                    pushBalance(tagLine, top ? `Mismatched </${tag}> at line ${tagLine} (expected </${top.tag}> from line ${top.line}).` : `Unexpected closing </${tag}> at line ${tagLine}.`);
                    if (trackBalance()) {
                        let idx = -1;
                        for (let k = stack.length - 1; k >= 0; k--) { if (stack[k].tag === tag) { idx = k; break; } }
                        if (idx >= 0) popTo(idx);
                    }
                }
            }
            continue;
        }

        if (trackBalance() && foreignDepth === 0 && stack.length) {
            const topTag = () => (stack.length ? stack[stack.length - 1].tag : '');
            if (tag === 'li') {
                if (topTag() === 'p') popStack();
                if (topTag() === 'li') popStack();
            } else if (tag === 'dt' || tag === 'dd') {
                if (topTag() === 'p') popStack();
                if (topTag() === 'dt' || topTag() === 'dd') popStack();
            } else if (tag === 'option' || tag === 'optgroup') {
                if (topTag() === 'option') popStack();
            } else if (tag === 'tr') {
                if (topTag() === 'p') popStack();
                if (topTag() === 'td' || topTag() === 'th') popStack();
                if (topTag() === 'tr') popStack();
            } else if (tag === 'td' || tag === 'th') {
                if (topTag() === 'p') popStack();
                if (topTag() === 'td' || topTag() === 'th') popStack();
            } else if (tag === 'tbody' || tag === 'thead' || tag === 'tfoot') {
                if (topTag() === 'p') popStack();
                if (topTag() === 'td' || topTag() === 'th') popStack();
                if (topTag() === 'tr') popStack();
            } else if (P_CLOSERS.has(tag) && topTag() === 'p') {
                popStack();
            }
        }

        if (selfClose || VOID_TAGS.has(tag)) continue;
        if (RAW_TEXT_TAGS.has(tag)) {
            const closeRe = new RegExp(`<\\/${tag}(?=[>\\s/])[^>]*>`, 'ig');
            closeRe.lastIndex = i;
            const cm = closeRe.exec(html);
            if (!cm) {
                pushBalance(tagLine, `Unclosed <${tag}> starting at line ${tagLine}.`);
                break;
            }
            for (let k = i; k < cm.index + cm[0].length; k++) if (html.charCodeAt(k) === 10) line++;
            i = cm.index + cm[0].length;
            continue;
        }
        if (tag === 'svg' || tag === 'math') foreignDepth++;
        if (trackBalance()) stack.push({ tag, line: tagLine });
    }

    if (trackBalance()) {
        while (stack.length && foreignDepth === 0 && OPTIONAL_END_TAGS.has(stack[stack.length - 1].tag)) popStack();
        for (const s of stack.slice(-5)) {
            pushBalance(s.line, `Unclosed <${s.tag}> from line ${s.line}.`);
        }
    }
    return { errors, breakouts };
}

function extractSyntaxLine(err, js) {
    const lineCount = countNewlines(js) + 1;
    const adjust = rawLn => Math.max(1, Math.min(lineCount, rawLn > 2 ? rawLn - 2 : rawLn));
    const stack = String((err && err.stack) || '');
    const m = /<anonymous>:(\d+):(\d+)/.exec(stack);
    if (m) {
        // `new Function(body)` wraps body with 2 leading lines in V8 (`function anonymous(\n) {\n`).
        return adjust(Number(m[1]));
    }
    if (err && Number.isFinite(Number(err.lineNumber)) && Number(err.lineNumber) >= 1) {
        return adjust(Math.round(Number(err.lineNumber)));
    }
    const bal = checkJsBalance(js);
    return bal.length ? bal[0].line : 1;
}

/**
 * Parse-only validation of custom app HTML, CSS, and JS. Never executes user code.
 * If CSP blocks `new Function` (e.g. `EvalError`), sets `jsCheckSkipped: true` and falls
 * back to a lightweight bracket/quote/comment balance scan.
 */
export function validateAppCode({ html = '', css = '', js = '' } = {}, { functionCtor = Function } = {}) {
    const h = normNl(html);
    const c = normNl(css);
    const j = normNl(js);
    const errors = [];
    const breakouts = [];
    let jsCheckSkipped = false;

    if (h) {
        const hr = checkHtml(h);
        errors.push(...hr.errors);
        breakouts.push(...hr.breakouts);
    }
    if (c) {
        const cr = checkCss(c);
        errors.push(...cr.errors);
        breakouts.push(...cr.breakouts);
    }
    if (j) {
        const bm = SCRIPT_BREAKOUT_RE.exec(j);
        if (bm) {
            const line = countLinesBefore(j, bm.index);
            const item = { section: 'js', kind: 'breakout', message: 'Forbidden </script> breakout sequence in JS (escape as <\\/script>).', line, snippet: extractSnippet(j, line, 2) };
            errors.push(item);
            breakouts.push({ section: 'js', message: item.message, line });
        }
        let parsedOk = false;
        try {
            // Parse only — never invoke the returned function.
            void new functionCtor(j + '\n');
            parsedOk = true;
        } catch (err) {
            if (err instanceof SyntaxError || (err && err.name === 'SyntaxError')) {
                const line = extractSyntaxLine(err, j);
                errors.push({ section: 'js', kind: 'syntax', message: String(err.message || 'JS syntax error'), line, snippet: extractSnippet(j, line, 4) });
            } else {
                jsCheckSkipped = true;
                errors.push(...checkJsBalance(j, { balance: true, topLevelReturn: true }));
            }
        }
        if (parsedOk && /\breturn\b/.test(j)) {
            errors.push(...checkJsBalance(j, { balance: false, topLevelReturn: true }));
        }
    }

    return { ok: errors.length === 0, errors, jsCheckSkipped, breakouts };
}

/** Check whether a single code section looks syntactically complete (for missing `===END===`). */
export function sectionWhole(kind, code) {
    const t = normNl(code).trim();
    if (!t) return false;
    const k = String(kind || '').toUpperCase();
    if (k === 'JS') return validateAppCode({ js: t }).errors.every(e => e.kind === 'breakout');
    if (k === 'CSS') return checkCss(t).errors.every(e => e.kind === 'breakout') && /}\s*$/.test(t);
    if (k === 'HTML') return checkHtml(t).errors.every(e => e.kind === 'breakout') && />\s*$/.test(t);
    return false;
}

const WARNING_RULES = [
    { code: 'breakout-script', severity: 'high', sections: ['js'], re: /<\/script(?=[>\s/]|$)/gi, message: 'Contains </script> breakout sequence in JS.' },
    { code: 'breakout-style', severity: 'high', sections: ['css'], re: /<\/style(?=[>\s/]|$)/gi, message: 'Contains </style> breakout sequence in CSS.' },
    { code: 'top-postmessage', severity: 'high', sections: ['js', 'html'], re: /\btop\s*(?:\??\.\s*postMessage|(?:\?\.)?\s*\[\s*['"]postMessage['"]\s*\])/g, message: 'Calls top.postMessage directly; use the PHX.* bridge instead.' },
    { code: 'parent-postmessage', severity: 'warn', sections: ['js', 'html'], re: /\bparent\s*(?:\??\.\s*postMessage|(?:\?\.)?\s*\[\s*['"]postMessage['"]\s*\])/g, message: 'Calls parent.postMessage directly; use the PHX.* bridge instead.' },
    { code: 'eval', severity: 'high', sections: ['js', 'html'], re: /\beval\s*\(/g, message: 'Uses eval(), which is blocked by the sandbox CSP.' },
    { code: 'new-function', severity: 'high', sections: ['js', 'html'], re: /(?<!\bfunction\s)\b(?:new\s+)?Function\s*\(/g, message: 'Uses Function(), which is blocked by the sandbox CSP.' },
    { code: 'fetch', severity: 'warn', sections: ['js', 'html'], re: /\bfetch\s*\(/g, message: 'Calls fetch(); network access is blocked inside the sandbox.' },
    { code: 'xhr', severity: 'warn', sections: ['js', 'html'], re: /\bXMLHttpRequest\b/g, message: 'References XMLHttpRequest; network access is blocked inside the sandbox.' },
    { code: 'websocket', severity: 'warn', sections: ['js', 'html'], re: /\bWebSocket\b/g, message: 'References WebSocket; network access is blocked inside the sandbox.' },
    { code: 'eventsource', severity: 'warn', sections: ['js', 'html'], re: /\bEventSource\b/g, message: 'References EventSource; network access is blocked inside the sandbox.' },
    { code: 'send-beacon', severity: 'warn', sections: ['js', 'html'], re: /\bsendBeacon\s*\(/g, message: 'Calls sendBeacon(); network access is blocked inside the sandbox.' },
    { code: 'cookie', severity: 'warn', sections: ['js', 'html'], re: /\bdocument\s*\.\s*cookie\b/g, message: 'Accesses document.cookie; unavailable in the opaque-origin sandbox.' },
    { code: 'local-storage', severity: 'warn', sections: ['js', 'html'], re: /\b(?:localStorage|sessionStorage)\b/g, message: 'Uses localStorage/sessionStorage; use PHX.save() instead.' },
    { code: 'dynamic-import', severity: 'warn', sections: ['js', 'html'], re: /\bimport\s*\(/g, message: 'Uses dynamic import(); external modules are blocked inside the sandbox.' },
    { code: 'css-import', severity: 'warn', sections: ['css', 'html'], re: /@import\b/gi, message: 'Uses CSS @import; external stylesheets are blocked.' },
    { code: 'javascript-url', severity: 'high', sections: ['html', 'css', 'js'], re: /javascript\s*:/gi, message: 'Contains a javascript: URL.' },
    { code: 'document-write', severity: 'warn', sections: ['js', 'html'], re: /\bdocument\s*\.\s*write(?:ln)?\s*\(/g, message: 'Uses document.write().' },
    { code: 'inline-script', severity: 'warn', sections: ['html'], re: /<script\b/gi, message: 'Contains an inline <script> tag in HTML; place JS in the JS section.' },
    { code: 'meta-refresh', severity: 'high', sections: ['html'], re: /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*\bhttp-equiv\s*=\s*(?:"\s*refresh\s*"|'\s*refresh\s*'|refresh(?=[>\s/]))/gi, message: 'Contains <meta http-equiv="refresh">; self-navigation is blocked inside the sandbox.' },
    {
        code: 'external-url', severity: 'warn', sections: ['html', 'css', 'js'],
        re: /https?:\/\/[^\s"'`)<>]+/gi,
        message: 'Contains an external http(s):// URL; external resources are blocked by CSP.',
        skip: m => /^https?:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xlink)\/?$/i.test(m),
    },
];

/** Lightweight pre-save static warning scan (informational; deduplicated per rule and section). */
export function scanAppWarnings({ html = '', css = '', js = '' } = {}, { breakouts = null } = {}) {
    const src = { html: normNl(html), css: normNl(css), js: normNl(js) };
    const out = [];
    for (const rule of WARNING_RULES) {
        for (const sec of rule.sections) {
            const text = src[sec];
            if (!text) continue;
            rule.re.lastIndex = 0;
            let m; let count = 0; let first = null; let firstLine = 1;
            while ((m = rule.re.exec(text))) {
                if (rule.skip && rule.skip(m[0])) continue;
                count++;
                if (!first) { first = sliceSafeHead(m[0], 80); firstLine = countLinesBefore(text, m.index); }
            }
            if (count > 0) {
                out.push({ code: rule.code, section: sec, severity: rule.severity, message: rule.message, line: firstLine, match: first, count });
            }
        }
    }
    if (src.html) {
        const htmlBreakouts = Array.isArray(breakouts)
            ? breakouts.filter(b => b && b.section === 'html')
            : ((SCRIPT_BREAKOUT_RE.test(src.html) || STYLE_BREAKOUT_RE.test(src.html))
                ? checkHtml(src.html, { breakoutsOnly: true }).breakouts
                : []);
        const byCode = new Map();
        for (const b of htmlBreakouts) {
            const code = String(b.message || '').includes('style') ? 'breakout-style' : 'breakout-script';
            const prev = byCode.get(code);
            if (prev) prev.count += 1;
            else byCode.set(code, { code, section: 'html', severity: 'high', message: b.message, line: b.line, match: code === 'breakout-style' ? '</style>' : '</script>', count: 1 });
        }
        for (const item of byCode.values()) out.push(item);
    }
    return out;
}

/* ---------- token-lean edit prompt helpers ---------- */

/** Produce a compact key/type/sample summary of `PHX.state` instead of raw JSON. */
export function summarizeStateShape(state, maxChars = 600) {
    if (state === null || state === undefined) return '(empty)';
    const seen = new WeakSet();
    const fmt = (v, depth) => {
        if (v === null) return 'null';
        if (v === undefined) return 'undefined';
        if (typeof v === 'boolean') return `bool(${v})`;
        if (typeof v === 'number') return Number.isFinite(v) ? `num(${v})` : 'num';
        if (typeof v === 'string') {
            const clean = v.replace(/\s+/g, ' ').trim();
            const sample = clean.length > 24 ? sliceSafeHead(clean, 24) + '…' : clean;
            return `str(${JSON.stringify(sample)})`;
        }
        if (typeof v !== 'object') return typeof v;
        if (seen.has(v)) return '[circular]';
        seen.add(v);
        if (Array.isArray(v)) {
            if (!v.length) return '[]';
            if (depth >= 3) return `Array(${v.length})`;
            return `Array(${v.length})<${fmt(v[0], depth + 1)}>`;
        }
        const keys = Object.keys(v).filter(k => !BAD_KEYS.has(k));
        if (!keys.length) return '{}';
        if (depth >= 3) return `{${keys.slice(0, 6).join(', ')}${keys.length > 6 ? `, +${keys.length - 6}` : ''}}`;
        const shown = keys.slice(0, 12).map(k => `${k}: ${fmt(v[k], depth + 1)}`);
        if (keys.length > 12) shown.push(`…+${keys.length - 12} more`);
        return `{ ${shown.join(', ')} }`;
    };
    const out = fmt(state, 0);
    const cap = Math.round(Number(maxChars) || 0);
    if (cap > 0 && out.length > cap) return sliceSafeHead(out, Math.max(1, cap - 1)) + '…';
    return out;
}

function uniqCap(items, limit = 24) {
    const out = [];
    const seen = new Set();
    for (const it of items) {
        const s = String(it || '').trim();
        if (!s || seen.has(s)) continue;
        seen.add(s);
        out.push(s);
        if (out.length >= limit) break;
    }
    return out;
}

/** Produce a compact structural outline of an HTML, CSS, or JS section. */
export function outlineSection(kind, code, maxChars = 800) {
    const k = String(kind || '').toLowerCase();
    const s = normNl(code);
    const lines = s ? s.split('\n').length : 0;
    const head = `${k.toUpperCase()} (${lines} lines, ${s.length} chars)`;
    if (!s.trim()) return `${head} — empty`;
    const parts = [];
    if (k === 'html') {
        const ids = uniqCap([...s.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map(m => '#' + m[1]), 24);
        const classes = uniqCap([...s.matchAll(/\bclass\s*=\s*["']([^"']+)["']/gi)].flatMap(m => m[1].split(/\s+/)).filter(Boolean).map(c => '.' + c), 28);
        const datas = uniqCap([...s.matchAll(/\b(data-[a-z0-9_-]+)\b/gi)].map(m => m[1]), 20);
        if (ids.length) parts.push(`ids: ${ids.join(', ')}`);
        if (classes.length) parts.push(`classes: ${classes.join(', ')}`);
        if (datas.length) parts.push(`data-*: ${datas.join(', ')}`);
    } else if (k === 'css') {
        const noCom = s.replace(/\/\*[\s\S]*?\*\//g, '');
        const vars = uniqCap([...noCom.matchAll(/(--[a-z0-9_-]+)\s*:/gi)].map(m => m[1]), 20);
        const sels = uniqCap([...noCom.matchAll(/(?:^|[};])\s*([^{};@][^{};]{0,60}?)\s*\{/g)].map(m => m[1].replace(/\s+/g, ' ').trim()).filter(x => x && !/^\d+%$/.test(x)), 28);
        const kf = uniqCap([...noCom.matchAll(/@keyframes\s+([a-z0-9_-]+)/gi)].map(m => m[1]), 10);
        if (vars.length) parts.push(`vars: ${vars.join(', ')}`);
        if (sels.length) parts.push(`selectors: ${sels.join(', ')}`);
        if (kf.length) parts.push(`keyframes: ${kf.join(', ')}`);
    } else {
        const fns = uniqCap([
            ...[...s.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[1]),
            ...[...s.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/g)].map(m => m[1]),
        ], 24);
        const fnSet = new Set(fns);
        const bindings = uniqCap([...s.matchAll(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\b/gm)].map(m => m[1]).filter(x => !fnSet.has(x)), 20);
        const events = uniqCap([...s.matchAll(/addEventListener\s*\(\s*['"]([^'"]+)['"]/g)].map(m => m[1]), 12);
        const phx = uniqCap([...s.matchAll(/\bPHX\.([A-Za-z_][\w.]*)/g)].map(m => m[1]), 16);
        if (fns.length) parts.push(`functions: ${fns.join(', ')}`);
        if (bindings.length) parts.push(`bindings: ${bindings.join(', ')}`);
        if (events.length) parts.push(`events: ${events.join(', ')}`);
        if (phx.length) parts.push(`PHX: ${phx.join(', ')}`);
    }
    const out = parts.length ? `${head} — ${parts.join(' | ')}` : head;
    const cap = Math.round(Number(maxChars) || 0);
    if (cap > 0 && out.length > cap) return sliceSafeHead(out, Math.max(1, cap - 1)) + '…';
    return out;
}

function resolveSectionScope(sections) {
    if (!sections) return new Set(APP_SECTIONS);
    if (Array.isArray(sections)) {
        const set = new Set(sections.map(s => String(s || '').trim().toLowerCase()).filter(s => APP_SECTIONS.includes(s)));
        return set.size ? set : new Set(APP_SECTIONS);
    }
    if (typeof sections === 'object') {
        const set = new Set(APP_SECTIONS.filter(s => !!sections[s]));
        return set.size ? set : new Set(APP_SECTIONS);
    }
    return new Set(APP_SECTIONS);
}

function formatErrorContext(errorContext, app) {
    if (!errorContext) return '';
    if (typeof errorContext === 'string') return `CAPTURED ERROR TO FIX:\n${sliceSafeHead(errorContext.trim(), 1500)}`;
    if (typeof errorContext !== 'object') return '';
    const sec = APP_SECTIONS.includes(String(errorContext.section || '').toLowerCase()) ? String(errorContext.section).toLowerCase() : 'js';
    const line = Number(errorContext.line) > 0 ? Math.round(Number(errorContext.line)) : 0;
    const col = Number(errorContext.col) > 0 ? Math.round(Number(errorContext.col)) : 0;
    const loc = line ? ` (${sec.toUpperCase()}:${line}${col ? ':' + col : ''})` : '';
    const snippet = errorContext.snippet
        ? String(errorContext.snippet)
        : (line && app && app[sec] ? extractSnippet(app[sec], line, 6) : '');
    const lines = [`CAPTURED ERROR TO FIX${loc}: ${sliceSafeHead(String(errorContext.message || errorContext.error || 'Runtime error'), 400)}`];
    if (errorContext.stack) lines.push(`Stack: ${sliceSafeHead(String(errorContext.stack), 400)}`);
    if (snippet) lines.push(`Surrounding code:\n${sliceSafeHead(snippet, 1200)}`);
    return lines.join('\n');
}

/**
 * Build a token-lean edit prompt for `editApp`.
 * `includeStory` and `includeOwner` default to `false`. Omitted sections emit compact outlines.
 */
export function buildEditPrompt({
    app = {}, request = '', mode = 'patch', sections = null, state = null,
    includeStory = false, includeOwner = false, storyText = '', ownerText = '',
    worldDesignText = '', errorContext = null, maxChars = 0, numbered = false,
} = {}) {
    const scope = resolveSectionScope(sections);
    const effMode = mode === 'rewrite' ? 'rewrite' : 'patch';
    const meta = { label: app.label || '', icon: app.icon || '', color: app.color || '', about: app.about || '' };
    if (app.vibe) meta.vibe = app.vibe;
    if (app.kit) meta.kit = app.kit;

    const secBlocks = APP_SECTIONS.map(sec => {
        const code = normNl(app[sec] || '');
        const tag = sec.toUpperCase();
        if (!scope.has(sec)) {
            return `===${tag} (outline only — untouched scope)===\n${outlineSection(sec, code, 600)}`;
        }
        const body = numbered ? numberLines(code) : code;
        return `===${tag}===\n${body}`;
    });

    const numNote = numbered
        ? '\n(Line numbers "N| " are for @LN reference only. Never include "N| " inside SEARCH/REPLACE/INSERT code.)'
        : '';
    const appBlock = `CURRENT APP:${numNote}\n===META===\n${JSON.stringify(meta)}\n${secBlocks.join('\n')}\n===END===`;
    const stateLabel = app.kit ? 'PHX.data & PHX.levers' : 'PHX.state';
    const stateBlock = `SAVED DATA SHAPE (${stateLabel}; keep existing keys compatible):\n${summarizeStateShape(state, 600)}`;
    const errBlock = formatErrorContext(errorContext, app);
    const tail = effMode === 'rewrite'
        ? 'Rewrite the requested sections cleanly using ===META=== (only if changed), ===HTML===, ===CSS===, ===JS===, and end with ===END===.'
        : 'Reply with ONLY surgical ===PATCH ...=== / ===APPEND ...=== / ===INSERT ...=== blocks for the requested change (plus ===META=== only if metadata changes). Do NOT emit full ===HTML===, ===CSS===, or ===JS=== sections for non-empty sections. End with ===END===.';
    const reqBlock = `CHANGE: ${String(request || '').trim()}\n\n${tail}`;

    let wdPart = worldDesignText ? String(worldDesignText).trim() : '';
    let ownerPart = includeOwner === true && ownerText ? `OWNER:\n${String(ownerText).trim()}` : '';
    let storyPart = includeStory === true && storyText ? `STORY RIGHT NOW:\n${String(storyText).trim()}` : '';

    const assemble = curApp => [curApp, stateBlock, wdPart, ownerPart, storyPart, errBlock, reqBlock].filter(Boolean).join('\n\n');
    const cap = Math.round(Number(maxChars) || 0);
    let out = assemble(appBlock);
    if (!(cap > 0) || out.length <= cap) return out;

    // Trim optional context first (story -> owner -> worldDesign), keeping app code & request intact.
    const shrink = (val, over, minKeep = 0) => {
        if (!val || over <= 0) return val;
        const nextLen = val.length - over;
        if (nextLen <= minKeep) return '';
        return sliceSafeHead(val, nextLen - 1) + '…';
    };
    if (storyPart) {
        const nextLen = storyPart.length - (out.length - cap);
        const hdr = 'STORY RIGHT NOW:\n';
        if (nextLen <= 120) storyPart = '';
        else storyPart = `${hdr}…${sliceSafeTail(storyPart.slice(hdr.length), Math.max(1, nextLen - hdr.length - 1))}`;
        out = assemble(appBlock);
    }
    if (out.length > cap && ownerPart) { ownerPart = shrink(ownerPart, out.length - cap, 80); out = assemble(appBlock); }
    if (out.length > cap && wdPart) { wdPart = shrink(wdPart, out.length - cap, 120); out = assemble(appBlock); }
    if (out.length > cap) {
        const fixedLen = assemble('').length + 2;
        const room = Math.max(200, cap - fixedLen);
        const marker = '\n[… trimmed to fit context cap …]\n';
        if (appBlock.length > room && room > marker.length + 20) {
            const avail = room - marker.length;
            const head = Math.floor(avail * 0.45);
            const trimmedApp = sliceSafeHead(appBlock, head) + marker + sliceSafeTail(appBlock, avail - head);
            out = assemble(trimmedApp);
        }
    }
    return out;
}

/** Build a tiny targeted retry prompt containing ONLY failed hunks and/or validation errors plus nearby lines. */
export function buildRetryPrompt({ failed = [], validationErrors = [], rejectedFullSections = [], malformed = [], sections = {}, request = '' } = {}) {
    const parts = [
        'Your previous surgical edit could not be applied atomically. Fix ONLY the items listed below (do not repeat hunks that already succeeded).',
        `ORIGINAL CHANGE: ${sliceSafeHead(String(request || '').trim(), 600)}`,
    ];
    const ctxSecs = new Set();
    if (Array.isArray(rejectedFullSections) && rejectedFullSections.length) {
        parts.push(`REJECTED FULL-SECTION REWRITE: ${rejectedFullSections.map(s => String(s).toUpperCase()).join(', ')}. Surgical patch mode forbids replacing non-empty sections whole. Emit ===PATCH ...=== blocks instead.`);
        for (const s of rejectedFullSections) ctxSecs.add(String(s || '').toLowerCase());
    }
    if (Array.isArray(malformed) && malformed.length) {
        parts.push('MALFORMED PATCH BLOCKS:\n' + malformed.slice(0, 6).map(m => `- ${(m.section || '').toUpperCase()}: ${m.message || m.reason}`).join('\n'));
        for (const m of malformed.slice(0, 6)) if (m && m.section) ctxSecs.add(String(m.section).toLowerCase());
    }
    for (const sec of ctxSecs) {
        if (!APP_SECTIONS.includes(sec) || !sections || !hasOwn(sections, sec)) continue;
        const code = normNl(sections[sec] || '');
        const numbered = code ? numberLines(code) : '(empty section)';
        const shown = numbered.length > MAX_RETRY_SECTION_CHARS
            ? sliceSafeHead(numbered, MAX_RETRY_SECTION_CHARS) + '\n… (section truncated)'
            : numbered;
        parts.push(`CURRENT ${sec.toUpperCase()} (strip "N| " prefix in your patch):\n${shown}`);
    }
    if (Array.isArray(failed) && failed.length) {
        const rows = failed.slice(0, 8).map((f, idx) => {
            const sec = String(f.section || '').toLowerCase();
            const op = String(f.op || 'replace');
            const near = f.nearLines || (sections && hasOwn(sections, sec) && sections[sec] ? extractSnippet(sections[sec], f.lineHint || 1, 6) : '');
            const search = f.search ? sliceSafeHead(String(f.search), 600) : '';
            const intended = f.replace !== undefined ? String(f.replace) : (f.content !== undefined ? String(f.content) : null);
            const intendedLabel = op === 'replace' ? 'Intended REPLACE' : 'Intended CONTENT';
            const intendedText = intended !== null
                ? `${intendedLabel}:\n${intended === '' ? '(empty — delete matched lines)' : sliceSafeHead(intended, MAX_FAILED_PAYLOAD_CHARS)}`
                : '';
            return [
                `[${idx + 1}] ${sec.toUpperCase() || 'SECTION'} [${op}] (${f.reason || 'failed'}${f.lineHint ? `, near line ${f.lineHint}` : ''}): ${f.message || ''}`,
                search ? `Failed SEARCH:\n${search}` : '',
                intendedText,
                near ? `Actual nearby lines (strip "N| " prefix in your patch):\n${sliceSafeHead(near, 1200)}` : '',
            ].filter(Boolean).join('\n');
        });
        parts.push('FAILED HUNKS:\n' + rows.join('\n\n'));
    }
    if (Array.isArray(validationErrors) && validationErrors.length) {
        const rows = validationErrors.slice(0, 6).map((e, idx) => {
            const sec = String(e.section || '').toLowerCase();
            const snip = e.snippet || (sections && sections[sec] ? extractSnippet(sections[sec], e.line || 1, 6) : '');
            return `[${idx + 1}] ${sec.toUpperCase()} ${e.kind || 'error'}${e.line ? ` at line ${e.line}` : ''}: ${e.message}${snip ? `\nNearby lines (strip "N| " prefix):\n${sliceSafeHead(snip, 1000)}` : ''}`;
        });
        parts.push('VALIDATION ERRORS:\n' + rows.join('\n\n'));
    }
    parts.push('Reply with ONLY the corrected ===PATCH HTML|CSS|JS=== (with exact unique SEARCH lines or @LN anchors), ===APPEND ...===, or ===INSERT ...=== block(s), ending with ===END===');
    return parts.join('\n\n');
}

/* ---------- bounded unified diff ---------- */

const MAX_LCS_CELLS = 200_000;
const MAX_MYERS_D = 200;
const MAX_MYERS_LINES = 40_000;

function myersDiff(a, b, maxD = MAX_MYERS_D) {
    const m = a.length;
    const n = b.length;
    if (Math.abs(m - n) > maxD || m + n > MAX_MYERS_LINES) return null;
    const offset = maxD + 1;
    const v = new Int32Array(2 * maxD + 3);
    v[offset + 1] = 0;
    const trace = [];
    let foundD = -1;
    for (let d = 0; d <= maxD; d++) {
        trace.push(v.slice());
        for (let k = -d; k <= d; k += 2) {
            let x;
            if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
                x = v[offset + k + 1];
            } else {
                x = v[offset + k - 1] + 1;
            }
            let y = x - k;
            while (x < m && y < n && a[x] === b[y]) { x++; y++; }
            v[offset + k] = x;
            if (x >= m && y >= n) { foundD = d; break; }
        }
        if (foundD >= 0) break;
    }
    if (foundD < 0) return null;
    const rev = [];
    let x = m;
    let y = n;
    for (let d = foundD; d > 0; d--) {
        const prev = trace[d];
        const k = x - y;
        const down = k === -d || (k !== d && prev[offset + k - 1] < prev[offset + k + 1]);
        const prevK = down ? k + 1 : k - 1;
        const prevX = prev[offset + prevK];
        const prevY = prevX - prevK;
        while (x > prevX && y > prevY) {
            x--; y--;
            rev.push({ type: ' ', i: x, j: y });
        }
        if (down) { y--; rev.push({ type: '+', i: -1, j: y }); }
        else { x--; rev.push({ type: '-', i: x, j: -1 }); }
    }
    while (x > 0 && y > 0) {
        x--; y--;
        rev.push({ type: ' ', i: x, j: y });
    }
    rev.reverse();
    return rev;
}

function diffLines(beforeStr, afterStr, { context = 2, maxLines = 800, maxHunks = 40 } = {}) {
    const aStr = normNl(beforeStr);
    const bStr = normNl(afterStr);
    if (aStr === bStr) return { changed: false, added: 0, removed: 0, hunks: [], truncated: false };
    const a = aStr === '' ? [] : aStr.split('\n');
    const b = bStr === '' ? [] : bStr.split('\n');

    let pre = 0;
    while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
    let suf = 0;
    while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;

    const aMid = a.slice(pre, a.length - suf);
    const bMid = b.slice(pre, b.length - suf);
    const m = aMid.length;
    const n = bMid.length;

    const ops = []; // { type: ' '|'+'|'-', text, oldLine, newLine }
    let added = 0;
    let removed = 0;
    let truncated = false;

    let omittedOld = 0;
    let omittedNew = 0;
    if (m === 0 || n === 0) {
        const capPreview = 80;
        removed = m; added = n;
        const aShow = m > capPreview ? aMid.slice(0, capPreview) : aMid;
        const bShow = n > capPreview ? bMid.slice(0, capPreview) : bMid;
        if (m > capPreview || n > capPreview) truncated = true;
        for (let i = 0; i < aShow.length; i++) ops.push({ type: '-', text: aShow[i], oldLine: pre + i + 1, newLine: null });
        if (m > capPreview) {
            omittedOld = m - capPreview;
            ops.push({ type: ' ', text: `… (${omittedOld} more removed lines omitted) …`, oldLine: null, newLine: null });
        }
        for (let j = 0; j < bShow.length; j++) ops.push({ type: '+', text: bShow[j], oldLine: null, newLine: pre + j + 1 });
        if (n > capPreview) {
            omittedNew = n - capPreview;
            ops.push({ type: ' ', text: `… (${omittedNew} more added lines omitted) …`, oldLine: null, newLine: null });
        }
    } else if (m * n > MAX_LCS_CELLS || m + n > maxLines * 2) {
        const script = myersDiff(aMid, bMid, MAX_MYERS_D);
        if (script) {
            for (const step of script) {
                if (step.type === ' ') ops.push({ type: ' ', text: aMid[step.i], oldLine: pre + step.i + 1, newLine: pre + step.j + 1 });
                else if (step.type === '-') { ops.push({ type: '-', text: aMid[step.i], oldLine: pre + step.i + 1, newLine: null }); removed++; }
                else { ops.push({ type: '+', text: bMid[step.j], oldLine: null, newLine: pre + step.j + 1 }); added++; }
            }
        } else {
            // Huge diff fallback: O(1) preview, zero O(N^2) hang.
            removed = m; added = n; truncated = true;
            const sample = 20;
            const lines = [];
            for (let i = 0; i < Math.min(sample, m); i++) lines.push({ type: '-', text: aMid[i], oldLine: pre + i + 1, newLine: null });
            if (m > sample) lines.push({ type: ' ', text: `… (${m - sample} more removed lines omitted) …`, oldLine: null, newLine: null });
            for (let j = 0; j < Math.min(sample, n); j++) lines.push({ type: '+', text: bMid[j], oldLine: null, newLine: pre + j + 1 });
            if (n > sample) lines.push({ type: ' ', text: `… (${n - sample} more added lines omitted) …`, oldLine: null, newLine: null });
            const oldStart = pre + 1;
            const newStart = pre + 1;
            return {
                changed: true, added, removed, truncated: true,
                hunks: [{ oldStart, oldCount: m, newStart, newCount: n, header: `@@ -${oldStart},${m} +${newStart},${n} @@`, lines }],
            };
        }
    } else {
        const cols = n + 1;
        const dp = new Uint32Array((m + 1) * cols);
        for (let i = m - 1; i >= 0; i--) {
            const row = i * cols;
            const nextRow = (i + 1) * cols;
            const ai = aMid[i];
            for (let j = n - 1; j >= 0; j--) {
                dp[row + j] = ai === bMid[j]
                    ? dp[nextRow + j + 1] + 1
                    : (dp[nextRow + j] >= dp[row + j + 1] ? dp[nextRow + j] : dp[row + j + 1]);
            }
        }
        let i = 0; let j = 0;
        while (i < m && j < n) {
            if (aMid[i] === bMid[j]) {
                ops.push({ type: ' ', text: aMid[i], oldLine: pre + i + 1, newLine: pre + j + 1 });
                i++; j++;
            } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
                ops.push({ type: '-', text: aMid[i], oldLine: pre + i + 1, newLine: null });
                removed++; i++;
            } else {
                ops.push({ type: '+', text: bMid[j], oldLine: null, newLine: pre + j + 1 });
                added++; j++;
            }
        }
        while (i < m) { ops.push({ type: '-', text: aMid[i], oldLine: pre + i + 1, newLine: null }); removed++; i++; }
        while (j < n) { ops.push({ type: '+', text: bMid[j], oldLine: null, newLine: pre + j + 1 }); added++; j++; }
    }

    // Wrap with bounded prefix/suffix context and group into unified hunks.
    const ctx = Math.max(0, Math.round(Number(context) || 0));
    const preCtx = [];
    for (let k = Math.max(0, pre - ctx); k < pre; k++) preCtx.push({ type: ' ', text: a[k], oldLine: k + 1, newLine: k + 1 });
    const sufCtx = [];
    for (let k = 0; k < Math.min(ctx, suf); k++) sufCtx.push({ type: ' ', text: a[a.length - suf + k], oldLine: a.length - suf + k + 1, newLine: b.length - suf + k + 1 });
    const all = [...preCtx, ...ops, ...sufCtx];

    const hunks = [];
    let idx = 0;
    while (idx < all.length) {
        if (all[idx].type === ' ') { idx++; continue; }
        const start = Math.max(0, idx - ctx);
        let end = idx;
        let lastChange = idx;
        while (end < all.length) {
            const isMarker = all[end].oldLine === null && all[end].newLine === null;
            if (all[end].type !== ' ' || isMarker) lastChange = end;
            else if (end - lastChange > ctx * 2) break;
            end++;
        }
        const stop = Math.min(all.length, lastChange + ctx + 1);
        const slice = all.slice(start, stop);
        const oldCount = slice.filter(x => x.oldLine != null).length + omittedOld;
        const newCount = slice.filter(x => x.newLine != null).length + omittedNew;
        const firstOld = slice.find(x => x.oldLine != null);
        const firstNew = slice.find(x => x.newLine != null);
        const oldStart = firstOld ? firstOld.oldLine : (pre + 1);
        const newStart = firstNew ? firstNew.newLine : (pre + 1);
        if (hunks.length < maxHunks) {
            hunks.push({ oldStart, oldCount, newStart, newCount, header: `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`, lines: slice });
        } else {
            truncated = true;
        }
        idx = stop;
    }

    return { changed: true, added, removed, hunks, truncated };
}

/** Compute concise per-section unified-style diff hunks and `{ added, removed, sections }` stats. */
export function computeAppDiff(before = {}, after = {}, opts = {}) {
    const sections = {};
    let added = 0;
    let removed = 0;
    let truncated = false;
    const textParts = [];
    for (const sec of APP_SECTIONS) {
        const d = diffLines(before && before[sec], after && after[sec], {
            context: opts.context ?? 2,
            maxLines: opts.maxLines ?? 800,
            maxHunks: opts.maxHunksPerSection ?? 40,
        });
        sections[sec] = Object.assign({ section: sec }, d);
        added += d.added;
        removed += d.removed;
        if (d.truncated) truncated = true;
        if (d.changed) {
            textParts.push(`--- ${sec}\n+++ ${sec}`);
            for (const h of d.hunks) {
                textParts.push(h.header);
                for (const l of h.lines) textParts.push(`${l.type}${l.text}`);
            }
        }
    }
    return {
        changed: added > 0 || removed > 0,
        added,
        removed,
        truncated,
        summary: `+${added} / -${removed}`,
        sections,
        text: textParts.join('\n'),
    };
}

/* ---------- revision history (m.appHistory[appId]) ---------- */

function normMeta(meta) {
    const m = isPlain(meta) ? meta : {};
    const out = {};
    for (const k of ['label', 'icon', 'color', 'about', 'vibe', 'kit']) {
        if (hasOwn(m, k) && m[k] != null) out[k] = sliceSafeHead(String(m[k]), k === 'about' ? 400 : 160);
    }
    return out;
}

function normRevision(r) {
    if (!isPlain(r)) return null;
    const id = String(r.id || '').trim() || `rev_${Date.now().toString(36)}_${(++_revSeq).toString(36)}`;
    const at = Number.isFinite(Number(r.at)) && Number(r.at) > 0 ? Math.round(Number(r.at)) : Date.now();
    const stats = isPlain(r.stats)
        ? { added: Math.max(0, Math.round(Number(r.stats.added) || 0)), removed: Math.max(0, Math.round(Number(r.stats.removed) || 0)) }
        : { added: 0, removed: 0 };
    return {
        id: sliceSafeHead(id, 64),
        at,
        label: sliceSafeHead(String(r.label || 'Revision').trim() || 'Revision', 120),
        mode: sliceSafeHead(String(r.mode || 'edit').trim() || 'edit', 32),
        html: sliceSafeHead(String(r.html || ''), MAX_SECTION_CHARS),
        css: sliceSafeHead(String(r.css || ''), MAX_SECTION_CHARS),
        js: sliceSafeHead(String(r.js || ''), MAX_SECTION_CHARS),
        meta: normMeta(r.meta),
        stats,
    };
}

/** Normalize `m.appHistory` (idempotent, skips prototype keys, caps each app to `MAX_APP_REVISIONS`). */
export function normalizeAppHistory(raw, max = MAX_APP_REVISIONS) {
    const out = {};
    if (!isPlain(raw)) return out;
    const cap = Math.max(1, Math.round(Number(max) || MAX_APP_REVISIONS));
    for (const k of Object.keys(raw)) {
        if (!k || BAD_KEYS.has(k) || !Array.isArray(raw[k])) continue;
        const list = raw[k].map(normRevision).filter(Boolean).slice(-cap);
        if (list.length) out[k] = list;
    }
    return out;
}

/** Append a revision to `m.appHistory[appId]` (chronological, capped to last `max` entries). */
export function pushAppRevision(m, appId, entry, { max = MAX_APP_REVISIONS } = {}) {
    const key = String(appId || '').trim();
    if (!m || typeof m !== 'object' || !key || BAD_KEYS.has(key)) return null;
    if (!isPlain(m.appHistory)) m.appHistory = {};
    const cap = Math.max(1, Math.round(Number(max) || MAX_APP_REVISIONS));
    const list = hasOwn(m.appHistory, key) && Array.isArray(m.appHistory[key]) ? m.appHistory[key].slice() : [];
    const rev = normRevision(Object.assign({}, entry, {
        id: (entry && entry.id) || `rev_${Date.now().toString(36)}_${(++_revSeq).toString(36)}`,
        at: (entry && entry.at) || Date.now(),
    }));
    if (!rev) return null;
    list.push(rev);
    m.appHistory[key] = list.slice(-cap);
    return JSON.parse(JSON.stringify(rev));
}

/** Return cloned revisions for `appId`, newest first. */
export function getAppRevisions(m, appId) {
    const key = String(appId || '').trim();
    if (!m || !isPlain(m.appHistory) || !key || BAD_KEYS.has(key) || !hasOwn(m.appHistory, key)) return [];
    const list = m.appHistory[key];
    if (!Array.isArray(list)) return [];
    return list.slice().reverse().map(r => JSON.parse(JSON.stringify(r)));
}

/** Find a single revision by ID (returns a clone, or null). */
export function findAppRevision(m, appId, revId) {
    const key = String(appId || '').trim();
    const rid = String(revId || '').trim();
    if (!m || !isPlain(m.appHistory) || !key || !rid || BAD_KEYS.has(key) || !hasOwn(m.appHistory, key)) return null;
    const list = m.appHistory[key];
    if (!Array.isArray(list)) return null;
    const hit = list.find(r => r && r.id === rid);
    return hit ? JSON.parse(JSON.stringify(hit)) : null;
}

/** True when two app snapshots have identical HTML, CSS, JS, and core metadata. */
export function sameAppSnapshot(a, b) {
    if (!a || !b) return false;
    if (normNl(a.html) !== normNl(b.html) || normNl(a.css) !== normNl(b.css) || normNl(a.js) !== normNl(b.js)) return false;
    const ma = a.meta || a;
    const mb = b.meta || b;
    for (const k of ['label', 'icon', 'color', 'about', 'vibe']) {
        if (mb[k] !== undefined && String(ma[k] || '') !== String(mb[k] || '')) return false;
    }
    return true;
}

/** Delete stored revision history for one app. */
export function pruneAppHistory(m, appId) {
    const key = String(appId || '').trim();
    if (!m || !isPlain(m.appHistory) || !key || BAD_KEYS.has(key)) return false;
    if (!hasOwn(m.appHistory, key)) return false;
    delete m.appHistory[key];
    return true;
}

/** Remove `m.appHistory` entries whose app no longer exists in `m.appProfiles` or any phone. */
export function pruneOrphanAppHistory(m, slugFn = cleanSlug) {
    if (!m || !isPlain(m.appHistory)) return 0;
    const live = new Set();
    if (isPlain(m.appProfiles)) {
        for (const k of Object.keys(m.appProfiles)) if (m.appProfiles[k]) live.add(k);
    }
    for (const ph of Object.values(m.phones || {})) {
        for (const a of (ph && Array.isArray(ph.apps) ? ph.apps : [])) {
            if (!a || !a.id) continue;
            const sid = slugFn(a.id);
            live.add((a.html || a.js || a.kit) ? 'x-' + sid : sid);
        }
    }
    let removed = 0;
    for (const k of Object.keys(m.appHistory)) {
        if (BAD_KEYS.has(k) || !live.has(k)) { delete m.appHistory[k]; removed++; }
    }
    return removed;
}

/* ---------- app export / import (.json) ---------- */

function hasNonEmptyGate(obj) {
    if (!isPlain(obj)) return false;
    return (typeof obj.passphrase === 'string' && obj.passphrase.trim() !== '')
        || (typeof obj.passphrase === 'number' && Number.isFinite(obj.passphrase))
        || (typeof obj.passHash === 'string' && obj.passHash.trim() !== '');
}

function stripBoardPassphrases(boards) {
    if (!Array.isArray(boards)) return boards;
    return boards.map(b => {
        if (!isPlain(b) || (!hasOwn(b, 'passphrase') && !hasOwn(b, 'passHash'))) return b;
        const cp = Object.assign({}, b);
        if (hasNonEmptyGate(cp)) cp.gated = true;
        delete cp.passphrase;
        delete cp.passHash;
        return cp;
    });
}

function buildDataTemplate(kit, data, includeData) {
    if (!isPlain(data)) return null;
    const clean = sanitizeJsonClone(data, { stripSecrets: true });
    if (Array.isArray(clean.boards)) clean.boards = stripBoardPassphrases(clean.boards);
    if (includeData) return clean;
    if (kit === 'shop') {
        return { catalog: Array.isArray(clean.catalog) ? clean.catalog : [], orders: [] };
    }
    if (kit === 'forum') {
        const boards = Array.isArray(clean.boards)
            ? clean.boards.filter(isPlain).map(b => Object.assign(
                { id: String(b.id || ''), name: String(b.name || ''), about: String(b.about || ''), threads: [] },
                b.gated ? { gated: true } : {},
            ))
            : [];
        return { boards };
    }
    if (kit === 'game') return { scores: [] };
    if (kit === 'wiki') {
        return {
            entries: Array.isArray(clean.entries) ? clean.entries.filter(e => isPlain(e) && !e.by) : [],
            categories: Array.isArray(clean.categories) ? clean.categories.filter(c => typeof c === 'string') : [],
        };
    }
    if (kit === 'tracker') {
        return { meters: Array.isArray(clean.meters) ? clean.meters.filter(isPlain) : [], logs: [] };
    }
    if (kit === 'bookings') {
        return { services: Array.isArray(clean.services) ? clean.services.filter(isPlain) : [], bookings: [] };
    }
    return null;
}

function validateKitDataShape(kit, data) {
    if (data === null || data === undefined) return '';
    if (!isPlain(data)) return 'Package "data" must be a JSON object or null.';
    if (hasOwn(data, 'boards') && data.boards !== undefined) {
        if (!Array.isArray(data.boards) || !data.boards.every(isPlain)) return 'Package "data.boards" must be an array of objects.';
        for (const b of data.boards) {
            if (b.threads === undefined) {
                if (kit === 'forum') b.threads = [];
            } else if (!Array.isArray(b.threads) || !b.threads.every(isPlain)) {
                return 'Forum board "threads" must be an array of objects.';
            }
            if (Array.isArray(b.threads)) {
                for (const th of b.threads) {
                    if (th.posts === undefined) {
                        if (kit === 'forum') th.posts = [];
                    } else if (!Array.isArray(th.posts) || !th.posts.every(isPlain)) {
                        return 'Forum thread "posts" must be an array of objects.';
                    }
                }
            }
        }
    }
    if (hasOwn(data, 'catalog') && data.catalog !== undefined) {
        if (!Array.isArray(data.catalog) || !data.catalog.every(isPlain)) return 'Package "data.catalog" must be an array of objects.';
    }
    if (hasOwn(data, 'orders') && data.orders !== undefined) {
        if (!Array.isArray(data.orders) || !data.orders.every(isPlain)) return 'Package "data.orders" must be an array of objects.';
        if (kit === 'shop') {
            for (const o of data.orders) {
                if (o.items === undefined) o.items = [];
                else if (!Array.isArray(o.items) || !o.items.every(isPlain)) return 'Shop order "items" must be an array of objects.';
            }
        }
    }
    if (hasOwn(data, 'scores') && data.scores !== undefined) {
        if (!Array.isArray(data.scores) || !data.scores.every(isPlain)) return 'Package "data.scores" must be an array of objects.';
    }
    if (kit === 'wiki') {
        if (hasOwn(data, 'entries') && data.entries !== undefined) {
            if (!Array.isArray(data.entries) || !data.entries.every(isPlain)) return 'Package "data.entries" must be an array of objects.';
        }
        if (hasOwn(data, 'categories') && data.categories !== undefined) {
            if (!Array.isArray(data.categories) || !data.categories.every(c => typeof c === 'string')) return 'Package "data.categories" must be an array of strings.';
        }
    }
    if (kit === 'tracker') {
        if (hasOwn(data, 'meters') && data.meters !== undefined) {
            if (!Array.isArray(data.meters) || !data.meters.every(isPlain)) return 'Package "data.meters" must be an array of objects.';
        }
        if (hasOwn(data, 'logs') && data.logs !== undefined) {
            if (!Array.isArray(data.logs) || !data.logs.every(isPlain)) return 'Package "data.logs" must be an array of objects.';
        }
        if (hasOwn(data, 'metersByOwner') && data.metersByOwner !== undefined) {
            if (!isPlain(data.metersByOwner)) return 'Package "data.metersByOwner" must be an object.';
            for (const [k, v] of Object.entries(data.metersByOwner)) {
                if (BAD_KEYS.has(k) || (k in Object.prototype) || !isPlain(v)) {
                    return 'Package "data.metersByOwner" entries must be plain objects with safe keys.';
                }
            }
        }
    }
    if (kit === 'bookings') {
        if (hasOwn(data, 'services') && data.services !== undefined) {
            if (!Array.isArray(data.services) || !data.services.every(isPlain)) return 'Package "data.services" must be an array of objects.';
        }
        if (hasOwn(data, 'bookings') && data.bookings !== undefined) {
            if (!Array.isArray(data.bookings) || !data.bookings.every(isPlain)) return 'Package "data.bookings" must be an array of objects.';
        }
    }
    return '';
}

/**
 * Export a custom or kit app as a portable `phonesim-app/v1` JSON-serializable package.
 * Strips secrets and owner-private runtime state (orders, scores, threads, appState) unless opted in.
 * Exported permissions are always reset to `'ask'` or `'off'` (never `'allow'`).
 */
export function exportAppPackage(app, { includeData = false, includeState = false, state = null, includeContext = true } = {}) {
    if (!app || typeof app !== 'object') throw new Error('No app to export.');
    const kit = VALID_KITS.includes(String(app.kit || '')) ? String(app.kit) : '';
    const html = String(app.html || '');
    const css = String(app.css || '');
    const js = String(app.js || '');
    const rawId = cleanSlug(String(app.id || '').replace(/^x-/, '') || app.label) || 'app';
    const color = safeDesignColor(app.color, '#3b82f6');
    const feedsStory = ['off', 'minor', 'story'].includes(app.feedsStory) ? app.feedsStory : 'minor';
    const declared = normalizeCapabilities([
        ...(Array.isArray(app.capabilities) ? app.capabilities : []),
        ...(isPlain(app.permissions) ? Object.keys(app.permissions) : []),
    ]);
    const detected = detectAppCapabilities({ html, js });
    const capabilities = normalizeCapabilities([...detected, ...declared]);
    const permissions = sanitizePermissions(app.permissions, { capabilities, allowAllow: false, offCaps: DEFAULT_OFF_CAPS });
    const warnings = scanAppWarnings({ html, css, js });
    const levers = isPlain(app.levers) ? sanitizeJsonClone(app.levers, { stripSecrets: true }) : {};
    const hadLeverGate = hasNonEmptyGate(levers);
    if (hasOwn(levers, 'passphrase')) delete levers.passphrase;
    if (hasOwn(levers, 'passHash')) delete levers.passHash;
    if (hadLeverGate && kit === 'forum') levers.gated = true;
    if (!includeData && hasOwn(levers, 'activeIds')) levers.activeIds = '';

    const pkg = {
        schema: APP_PACKAGE_SCHEMA,
        exportedAt: Date.now(),
        meta: {
            id: rawId,
            label: sliceSafeHead(String(app.label || rawId).trim() || rawId, 18),
            icon: sliceSafeHead(String(app.icon || '✨').trim() || '✨', 8),
            color,
            about: sliceSafeHead(String(app.about || ''), 400),
            context: includeContext ? sliceSafeHead(String(app.context || ''), 1000) : '',
            triggers: includeContext ? sliceSafeHead(String(app.triggers || ''), 400) : '',
            conditions: includeContext ? sliceSafeHead(String(app.conditions || ''), 400) : '',
            feedsStory,
        },
        vibe: sliceSafeHead(String(app.vibe || ''), 160),
        kit,
        levers,
        html,
        css,
        js,
        data: buildDataTemplate(kit, app.data, !!includeData),
        capabilities,
        permissions,
        warnings: {
            count: warnings.length,
            high: warnings.filter(w => w.severity === 'high').length,
            codes: [...new Set(warnings.map(w => w.code))],
            items: warnings,
        },
    };
    if (includeState && state != null && isPlain(state)) {
        pkg.state = sanitizeJsonClone(state, { stripSecrets: true });
    }
    return pkg;
}

/**
 * Validate and inspect an untrusted `phonesim-app/v1` package (JSON string or object).
 * Rejects prototype keys, oversized/invalid payloads, and `</script>`/`</style>` breakouts.
 * Forces every permission to `'ask'` or `'off'` (never `'allow'`).
 */
export function parseAppPackage(raw, { maxBytes = MAX_APP_PACKAGE_BYTES, maxStateBytes = MAX_PACKAGE_STATE_BYTES, offCaps = DEFAULT_OFF_CAPS } = {}) {
    const fail = (error, extra = {}) => Object.assign({ ok: false, error, errors: [error] }, extra);
    const limit = Math.max(1024, Math.round(Number(maxBytes) || MAX_APP_PACKAGE_BYTES));
    const enc = new TextEncoder();
    let parsed;

    if (typeof raw === 'string') {
        if (raw.length > limit || enc.encode(raw).length > limit) {
            return fail(`App package exceeds the maximum size of ${Math.round(limit / 1024)} KB.`);
        }
        try {
            parsed = JSON.parse(raw);
        } catch (err) {
            return fail(`Invalid JSON in app package: ${err.message || err}`);
        }
    } else if (isPlain(raw)) {
        const badEarly = findUnsafeJsonKey(raw);
        if (badEarly) return fail(`App package contains forbidden key "${badEarly}".`);
        let json;
        try { json = JSON.stringify(raw); } catch (err) { return fail(`Could not serialize app package: ${err.message || err}`); }
        if (json.length > limit || enc.encode(json).length > limit) {
            return fail(`App package exceeds the maximum size of ${Math.round(limit / 1024)} KB.`);
        }
        parsed = JSON.parse(json);
    } else {
        return fail('App package must be a JSON string or plain object.');
    }

    if (!isPlain(parsed)) return fail('App package root must be a JSON object.');
    const badKey = findUnsafeJsonKey(parsed);
    if (badKey) return fail(`App package contains forbidden key "${badKey}".`);

    const clean = sanitizeJsonClone(parsed, { stripSecrets: true });
    if (clean.schema !== APP_PACKAGE_SCHEMA) {
        return fail(`Unsupported app package schema "${String(clean.schema || '')}" (expected "${APP_PACKAGE_SCHEMA}").`);
    }
    if (!isPlain(clean.meta)) return fail('App package is missing a valid "meta" object.');

    if (clean.meta.id !== undefined && clean.meta.id !== null && typeof clean.meta.id !== 'string') {
        return fail('App package "meta.id" must be a string.');
    }
    if (clean.meta.label !== undefined && clean.meta.label !== null && typeof clean.meta.label !== 'string') {
        return fail('App package "meta.label" must be a string.');
    }
    const rawIdStr = String(clean.meta.id || '').trim().replace(/^x-/, '');
    if (BAD_KEYS.has(rawIdStr)) return fail(`App package contains forbidden app id "${rawIdStr}".`);
    const labelRaw = String(clean.meta.label || '').trim();
    const id = cleanSlug(rawIdStr || labelRaw);
    if (!id || BAD_KEYS.has(id)) return fail('App package "meta" must include a valid "id" or "label".');

    const kit = clean.kit == null || clean.kit === '' ? '' : String(clean.kit).trim();
    if (kit && !VALID_KITS.includes(kit)) return fail(`Unsupported app kit "${kit}".`);

    for (const sec of APP_SECTIONS) {
        if (clean[sec] !== undefined && clean[sec] !== null && typeof clean[sec] !== 'string') {
            return fail(`App package "${sec}" must be a string.`);
        }
        if (typeof clean[sec] === 'string' && clean[sec].length > MAX_SECTION_CHARS) {
            return fail(`App package "${sec}" exceeds the ${MAX_SECTION_CHARS}-character limit.`);
        }
    }
    const html = clean.html || '';
    const css = clean.css || '';
    const js = clean.js || '';
    if (!html.trim() && !js.trim() && !kit) {
        return fail('App package must contain HTML, JS, or a valid kit.');
    }

    const dataErr = validateKitDataShape(kit, clean.data);
    if (dataErr) return fail(dataErr);

    const validation = validateAppCode({ html, css, js });
    const warnings = scanAppWarnings({ html, css, js }, { breakouts: validation.breakouts });
    if (validation.breakouts.length > 0) {
        return fail('App package contains a forbidden </script> or </style> breakout.', {
            errors: validation.breakouts.map(b => b.message),
            validation,
            warnings,
        });
    }

    const offSet = new Set([...(offCaps || [])].map(x => String(x || '').trim().toLowerCase()).filter(Boolean));
    const rawPerms = isPlain(clean.permissions) ? clean.permissions : {};
    const detectedCapabilities = detectAppCapabilities({ html, js });
    const declaredCapabilities = normalizeCapabilities([
        ...(Array.isArray(clean.capabilities) ? clean.capabilities : []),
        ...Object.keys(rawPerms),
    ]);
    const capabilities = normalizeCapabilities([...detectedCapabilities, ...declaredCapabilities]);
    const normRawPerms = new Map();
    for (const k of Object.keys(rawPerms)) {
        const key = k.trim().toLowerCase();
        if (!BAD_KEYS.has(key) && CAP_KEY_RE.test(key)) normRawPerms.set(key, rawPerms[k]);
    }
    const downgradedSet = new Set();
    const checkDowngrade = key => {
        if (downgradedSet.size >= MAX_PERMISSION_KEYS || !normRawPerms.has(key)) return;
        const v = normRawPerms.get(key);
        const isAllow = v === true || (typeof v === 'string' && /^(allow|always)$/i.test(v.trim()));
        const isAsk = typeof v === 'string' && /^(ask|prompt)$/i.test(v.trim());
        if (isAllow || (offSet.has(key) && isAsk)) downgradedSet.add(key);
    };
    for (const key of detectedCapabilities) checkDowngrade(key);
    for (const key of KNOWN_APP_CAPABILITIES) checkDowngrade(key);
    for (const key of normRawPerms.keys()) {
        if (downgradedSet.size >= MAX_PERMISSION_KEYS) break;
        checkDowngrade(key);
    }
    const downgradedPermissions = [...downgradedSet];
    const permissions = sanitizePermissions(rawPerms, { capabilities, allowAllow: false, offCaps: offSet });

    const label = sliceSafeHead(labelRaw || id, 18);
    const icon = sliceSafeHead(String(clean.meta.icon || '✨').trim() || '✨', 8);
    const color = safeDesignColor(clean.meta.color, '#3b82f6');
    const about = sliceSafeHead(String(clean.meta.about || ''), 400);
    const vibe = sliceSafeHead(String(clean.vibe || ''), 160);
    const feedsStory = ['off', 'minor', 'story'].includes(clean.meta.feedsStory) ? clean.meta.feedsStory : (kit === 'shop' ? 'story' : 'minor');
    const levers = isPlain(clean.levers) ? clean.levers : {};
    const data = isPlain(clean.data) ? clean.data : null;
    const state = isPlain(clean.state) ? clean.state : null;
    if (state !== null) {
        const stateLimit = Math.max(1024, Math.round(Number(maxStateBytes) || MAX_PACKAGE_STATE_BYTES));
        const stateJson = JSON.stringify(state);
        if (stateJson.length > stateLimit || enc.encode(stateJson).length > stateLimit) {
            return fail(`App package "state" exceeds the maximum size of ${Math.round(stateLimit / 1024)} KB.`);
        }
    }

    const app = {
        id,
        label,
        icon,
        color,
        about,
        vibe,
        context: sliceSafeHead(String(clean.meta.context || ''), 1000),
        triggers: sliceSafeHead(String(clean.meta.triggers || ''), 400),
        conditions: sliceSafeHead(String(clean.meta.conditions || ''), 400),
        feedsStory,
        kit,
        levers,
        html,
        css,
        js,
        data,
        capabilities,
        permissions,
        warnings,
    };

    const lineCount = s => (s ? normNl(s).split('\n').length : 0);
    const summary = {
        id,
        key: 'x-' + id,
        label,
        icon,
        color,
        about,
        vibe,
        kit,
        sizes: {
            html: html.length,
            css: css.length,
            js: js.length,
            total: html.length + css.length + js.length,
            lines: { html: lineCount(html), css: lineCount(css), js: lineCount(js) },
        },
        declaredCapabilities,
        detectedCapabilities,
        capabilities,
        downgradedPermissions,
        warningCount: warnings.length,
        highWarningCount: warnings.filter(w => w.severity === 'high').length,
        hasData: data !== null,
        hasState: state !== null,
        valid: validation.ok,
    };

    return {
        ok: true,
        schema: APP_PACKAGE_SCHEMA,
        app,
        state,
        summary,
        capabilities,
        permissions,
        warnings,
        validation,
        errors: [],
    };
}

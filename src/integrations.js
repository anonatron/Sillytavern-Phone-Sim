// Integrations (v4.13): BunnyMo / CarrotKernel tags, TunnelVision lorebook retrieval, Doom's Enhancement Suite tracker.
// Read-only helpers; index.js decides what to do with what they return.

import { isBadKey } from './phone-interactions.js';
import { isSecretName, containsSecretName } from './names.js';

const ctx = () => SillyTavern.getContext();
const asObj = v => { if (!v) return null; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch (e) { return null; } };
const val = v => (v && typeof v === 'object' && 'value' in v ? v.value : v);

export function defaultIntegrationSettings() {
    return {
        bunnymo: { enabled: true, autoAttach: true, useInPrompts: true, writeForNew: true },
        tunnel: { mode: 'auto', titles: true, share: 'auto' }, // mode: on = skip keyword writing (auto/off keep keywords since 4.60); share: reuse TunnelVision's post-turn pass (auto | on | off)
        des: { enabled: true, clock: true, scene: true, weather: true, location: true },
    };
}

/* ---------- BunnyMo: <BunnymoTags>Name: <TAG:VALUE>, …</BunnymoTags> */
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isSafeKey = k => typeof k === 'string' && k.length > 0 && !isBadKey(k);
const MAX_BUNNY_TAGS = 80;
const MAX_BUNNY_CHARS = 1600;
const UNSAFE_SCAN_RE = /<!--|<(\/?)(think|thinking|filter|script|style|system)(?=[\s>/=]|$)/gi;
const BUNNY_BLOCK_OPEN_RE = /<BunnymoTags\b[^>]*>[\s\S]*?(?:<\/BunnymoTags>|$)/gi;
const STANDALONE_TAG_RE = /<([A-Z][A-Z0-9_-]{1,31})\s*:\s*([^<>\r\n]{1,80})>/g;
const BUNNY_HEADER_RE = /^\s*([^:<\n]{1,60}?)\s*:\s*(<[\s\S]*|)$/;
const BUNNY_HEADER_TEST_RE = /^\s*[^:<\n]{1,60}?\s*:\s*(?:<|$)/;
const ALWAYS_EXCLUDED_PREFIXES = new Set([
    'HTML', 'HEAD', 'BODY', 'DIV', 'SPAN', 'SCRIPT', 'THINK', 'THINKING', 'FILTER', 'SYSTEM',
    'XML', 'XMLNS', 'XLINK', 'SVG', 'MATH', 'DOCTYPE', 'CDATA', 'BUNNYMOTAGS',
    'HTTP', 'HTTPS', 'MAILTO', 'FTP', 'FTPS', 'TEL', 'DATA', 'JAVASCRIPT', 'VBSCRIPT',
    'FILE', 'BLOB', 'URN', 'URL', 'URI', 'CID', 'MID', 'UUID', 'ABOUT', 'WS', 'WSS',
    'SMS', 'GEO', 'MAGNET', 'SIP', 'SIPS', 'IRC', 'VIEW-SOURCE', 'CHROME',
    'IMG', 'LINK', 'META', 'INPUT', 'BUTTON', 'IFRAME', 'OBJECT', 'EMBED', 'SOURCE', 'AUDIO', 'VIDEO',
    'BASE', 'TEMPLATE', 'TEXTAREA', 'MARQUEE', 'DIALOG', 'DETAILS', 'SUMMARY', 'NOSCRIPT', 'NOFRAMES',
    'FRAME', 'FRAMESET', 'APPLET', 'PORTAL', 'SLOT', 'CANVAS', 'SELECT', 'OPTION', 'OPTGROUP',
    'DATALIST', 'FIELDSET', 'LEGEND', 'KEYGEN', 'PARAM', 'TRACK', 'PICTURE',
    'BR', 'HR', 'PRE', 'CODE', 'A', 'P', 'B', 'I', 'U', 'S', 'EM', 'STRONG', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'UL', 'OL', 'LI', 'TABLE', 'TR', 'TD', 'TH', 'THEAD', 'TBODY', 'TFOOT',
    'SECTION', 'ARTICLE', 'ASIDE', 'NAV', 'HEADER', 'FOOTER', 'MAIN', 'LABEL',
    'PROGRESS', 'METER', 'OUTPUT', 'FIGURE', 'FIGCAPTION', 'BLOCKQUOTE', 'SMALL', 'MARK',
    'DEL', 'INS', 'SUB', 'SUP', 'FONT', 'CENTER', 'BLINK', 'ISINDEX', 'MENU',
    'PHONE', 'POV', 'INTERNAL', 'CALLBACK', 'MEME', 'EMOJI', 'CALL', 'ALERT', 'OOC', 'NOTE', 'NOTES', 'DRAFT', 'UNSENT', 'QUOTE',
    'ASSISTANT', 'USER', 'PROMPT',
]);
// HTML element names that remain allowed as uppercase BunnyMo `<STYLE:Value>` / `<FORM:Value>` tags.
const HTML_ONLY_PREFIXES = new Set(['STYLE', 'FORM']);

/** Linear-time, nesting-aware stripper for HTML comments and hidden/script/style/system blocks. */
export function stripUnsafeTagBlocks(text) {
    const s = String(text || '');
    if (!s || !s.includes('<')) return s;
    const stack = [];
    let out = '';
    let pos = 0;
    let changed = false;
    UNSAFE_SCAN_RE.lastIndex = 0;
    while (pos < s.length) {
        UNSAFE_SCAN_RE.lastIndex = pos;
        const mm = UNSAFE_SCAN_RE.exec(s);
        if (!mm) {
            if (!stack.length) out += s.slice(pos);
            break;
        }
        const idx = mm.index;
        if (mm[0] === '<!--') {
            if (stack.length) {
                pos = idx + 4;
                continue;
            }
            changed = true;
            out += s.slice(pos, idx) + ' ';
            const end = s.indexOf('-->', idx + 4);
            if (end < 0) break;
            pos = end + 3;
            continue;
        }
        const isClose = mm[1] === '/';
        const tag = mm[2].toLowerCase();
        const after = s[idx + mm[0].length] || '';
        if (tag === 'style' && after === '=') {
            if (!stack.length) out += s.slice(pos, idx + mm[0].length);
            pos = idx + mm[0].length;
            continue;
        }
        if (!stack.length) out += s.slice(pos, idx);
        changed = true;
        const gt = s.indexOf('>', idx + mm[0].length);
        if (gt < 0) {
            if (!stack.length) out += ' ';
            break;
        }
        const isSelfClose = !isClose && s[gt - 1] === '/';
        if (isSelfClose) {
            if (!stack.length) out += ' ';
        } else if (isClose) {
            const at = stack.lastIndexOf(tag);
            if (at >= 0) {
                stack.length = at;
                if (!stack.length) out += ' ';
            } else if (!stack.length) {
                out += ' ';
            }
        } else {
            stack.push(tag);
        }
        pos = gt + 1;
    }
    return changed ? out : s;
}

/** Linear-time scanner for closed `<BunnymoTags ...>...</BunnymoTags>` blocks (avoids O(N²) on unclosed tags). */
export function findBunnyBlocks(text) {
    const s = String(text || '');
    if (!s || s.length < 26) return [];
    const low = s.toLowerCase();
    const blocks = [];
    let pos = 0;
    while (pos < s.length) {
        const start = low.indexOf('<bunnymotags', pos);
        if (start < 0) break;
        const ch = low[start + 12] || '';
        if (ch && ch !== '>' && ch !== '/' && !/\s/.test(ch)) {
            pos = start + 12;
            continue;
        }
        const gt = s.indexOf('>', start + 12);
        if (gt < 0) break;
        if (s[gt - 1] === '/') {
            pos = gt + 1;
            continue;
        }
        let searchClose = gt + 1;
        let close = -1;
        let closeGt = -1;
        while (searchClose < s.length) {
            const cIdx = low.indexOf('</bunnymotags', searchClose);
            if (cIdx < 0) break;
            const cGt = s.indexOf('>', cIdx + 13);
            if (cGt < 0) break;
            if (/^\s*$/.test(s.slice(cIdx + 13, cGt))) {
                close = cIdx;
                closeGt = cGt;
                break;
            }
            searchClose = cIdx + 13;
        }
        if (close < 0) break;
        blocks.push({ index: start, end: closeGt + 1, block: s.slice(start, closeGt + 1), body: s.slice(gt + 1, close) });
        pos = closeGt + 1;
    }
    return blocks;
}

function isSafeBunnyToken(tok) {
    if (typeof tok !== 'string') return false;
    const t = tok.trim();
    if (t.length < 3 || t.length > 120 || !t.startsWith('<') || !t.endsWith('>')) return false;
    const inner = t.slice(1, -1).trim();
    if (!inner || inner.startsWith('/') || inner.startsWith('!') || inner.startsWith('?')) return false;
    const headMatch = /^([A-Za-z][A-Za-z0-9_-]*)(?:\s*([:=\s/])([\s\S]*))?$/.exec(inner);
    if (!headMatch) return false;
    const rawPrefix = headMatch[1];
    const prefix = rawPrefix.toUpperCase();
    const sep = headMatch[2] || '';
    const rest = (headMatch[3] || '').trim();
    if (ALWAYS_EXCLUDED_PREFIXES.has(prefix) || prefix.startsWith('XML')) return false;
    if (HTML_ONLY_PREFIXES.has(prefix) && !(sep === ':' && rawPrefix === prefix)) return false;
    if (sep === ':') {
        if (!rest || rest.startsWith('//') || /^on[a-z]+\s*=/i.test(rest)) return false;
        return true;
    }
    if (sep) return false;
    return true;
}

/** Merge, deduplicate, and bound two BunnyMo `<TAG:...>` strings while rejecting HTML/hidden/URI tags. */
export function mergeBunnyTags(a, b, { maxTags = MAX_BUNNY_TAGS, maxChars = MAX_BUNNY_CHARS } = {}) {
    const capN = Math.max(1, Math.min(200, Math.round(Number(maxTags) || MAX_BUNNY_TAGS)));
    const capC = Math.max(20, Math.min(4000, Math.round(Number(maxChars) || MAX_BUNNY_CHARS)));
    const seen = new Set();
    const kept = [];
    let len = 0;
    const pushFrom = raw => {
        if (!raw) return;
        const clean = stripUnsafeTagBlocks(raw);
        const matches = clean.match(/<[^<>\r\n]+>/g) || [];
        for (const m of matches) {
            const tok = m.trim();
            if (!isSafeBunnyToken(tok) || seen.has(tok)) continue;
            if (kept.length >= capN) return;
            const addLen = kept.length ? tok.length + 2 : tok.length;
            if (len + addLen > capC) continue;
            seen.add(tok);
            kept.push(tok);
            len += addLen;
        }
    };
    pushFrom(a);
    pushFrom(b);
    return kept.join(', ');
}

/** "Sam_Rivera" -> ["Sam Rivera"]; "Ash (Alex Reed)" -> ["Ash", "Alex Reed"]; "Alex Reed (AU)" -> ["Alex Reed"]. */
function nameTagOwners(raw) {
    const t = String(raw || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    const m = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(t);
    const names = m ? (/\s/.test(m[1].trim()) ? [m[1].trim()] : [m[1].trim(), m[2].trim()]) : [t]; // "Alias (Real Name)"; a note after a full name is not a name
    const ok = names.filter(n => n && isSafeKey(n));
    return ok.length ? ok : null;
}
const NAME_TAG_RE = /<NAME\s*:\s*([^<>\r\n]{1,60})>/gi;
/**
 * Parse BunnyMo blocks into { owner: tags }. The owner comes from a <NAME:Full Name> tag (tags after it, until the next
 * NAME, belong to that name; several NAMEs may share a block) or from an older "Name:" line header.
 */
export function parseBunnyBlocks(text, out = {}, { defaultOwner = '' } = {}) {
    const target = out && typeof out === 'object' ? out : {};
    const rawDef = typeof defaultOwner === 'string' ? defaultOwner.trim() : '';
    const safeDefault = isSafeKey(rawDef) ? rawDef : '';
    const clean = stripUnsafeTagBlocks(text);
    for (const { body } of findBunnyBlocks(clean)) {
        let cur = safeDefault || null;
        const assign = chunk => {
            if (!cur || !/<[^>]+>/.test(chunk)) return;
            for (const who of (Array.isArray(cur) ? cur : [cur])) {
                if (!isSafeKey(who)) continue;
                const prev = hasOwn(target, who) ? target[who] : '';
                const merged = mergeBunnyTags(prev, chunk);
                if (merged) target[who] = merged;
            }
        };
        const route = chunk => {
            NAME_TAG_RE.lastIndex = 0; let last = 0; let mm;
            while ((mm = NAME_TAG_RE.exec(chunk)) !== null) {
                assign(chunk.slice(last, mm.index));
                cur = nameTagOwners(mm[1]);
                last = NAME_TAG_RE.lastIndex;
            }
            assign(chunk.slice(last));
        };
        body.split(/\r?\n+/).forEach(line => {
            const mm = BUNNY_HEADER_RE.exec(line);
            if (mm) {
                const name = mm[1].trim();
                if (!isSafeKey(name)) { cur = null; return; }
                cur = name;
                if (mm[2]) route(mm[2]);
            } else if (/<[^>]+>/.test(line)) route(line);
        });
    }
    return target;
}

/**
 * Extract headerless `<BunnymoTags>...</BunnymoTags>` lines (before any `Name:` header)
 * and standalone uppercase `<TAG:Value>` trait tags from a single character-owned entry.
 */
export function extractEntryBunnyTags(text, { includeStandalone = true } = {}) {
    if (typeof text !== 'string' || !text.trim()) return '';
    const clean = stripUnsafeTagBlocks(text);
    const headerless = [];
    for (const { body } of findBunnyBlocks(clean)) {
        NAME_TAG_RE.lastIndex = 0;
        if (NAME_TAG_RE.test(body)) continue; // owned by <NAME:…>: parseBunnyBlocks reads it
        for (const line of body.split(/\r?\n+/)) {
            if (BUNNY_HEADER_TEST_RE.test(line)) break;
            if (/<[^>]+>/.test(line)) headerless.push(line);
        }
    }
    const standalone = [];
    if (includeStandalone) {
        const withoutBlocks = clean.replace(BUNNY_BLOCK_OPEN_RE, ' ');
        let mm;
        STANDALONE_TAG_RE.lastIndex = 0;
        while ((mm = STANDALONE_TAG_RE.exec(withoutBlocks)) !== null) {
            const tag = mm[1];
            const valText = mm[2].trim();
            const cand = `<${tag}:${valText}>`;
            if (!isSafeBunnyToken(cand)) continue;
            standalone.push(cand);
            if (standalone.length >= MAX_BUNNY_TAGS) break;
        }
    }
    return mergeBunnyTags(headerless.join(', '), standalone.join(', '));
}

const firstWordOf = s => (typeof s === 'string' ? (s.trim().toLowerCase().split(/\s+/)[0] || '') : '');
const isNameWordTok = t => /^[\p{L}\p{N}'.-]+$/u.test(t);

function isSecretForCast(term, c, cast) {
    if (typeof term !== 'string' || !term.trim()) return false;
    if (c && typeof c === 'object' && (isSecretName(c, term) || containsSecretName(c, term))) return true;
    if (cast && typeof cast === 'object') {
        const list = Array.isArray(cast) ? cast : Object.values(cast);
        for (const ch of list) {
            if (!ch || typeof ch !== 'object' || ch === c) continue;
            if (isSecretName(ch, term) || containsSecretName(ch, term)) return true;
        }
    }
    return false;
}

/**
 * Match own, prototype-safe keys in a BunnyMo tag map for profile `c`.
 * Uses exact `id`/`name`/`handle`/safe `aliases`, with an unambiguous first-name fallback
 * when `first.length > 2` (blocking ambiguity against all non-entity cast including
 * pending, hideFromMe, and mystery profiles).
 */
export function matchBunnyTagKeys(c, all, { cast = null, safeNames = null } = {}) {
    if (!c || typeof c !== 'object' || !all || typeof all !== 'object') return [];
    const keys = Object.keys(all).filter(k => isSafeKey(k) && hasOwn(all, k) && all[k]);
    if (!keys.length) return [];
    const hasSafeNames = Array.isArray(safeNames);
    const rawNames = hasSafeNames
        ? safeNames
        : [c.name, c.handle, ...(Array.isArray(c.aliases) ? c.aliases : []), c.id]
            .filter(x => typeof x === 'string' && x.trim() && !isSecretForCast(x.trim(), c, cast));
    const nameSet = new Set(rawNames.filter(x => typeof x === 'string').map(x => x.trim().toLowerCase()).filter(Boolean));
    const exact = keys.filter(k => nameSet.has(k.trim().toLowerCase()));
    if (exact.length) return exact;

    const cNameRaw = typeof c.name === 'string' ? c.name.trim() : '';
    const cNameLow = cNameRaw.toLowerCase();
    if (!cNameLow || !nameSet.has(cNameLow)) return [];
    const cParts = cNameLow.split(/\s+/);
    const first = cParts[0] || '';
    if (first.length <= 2) return [];
    if (!hasSafeNames && isSecretForCast(first, c, cast)) return [];

    if (cast && typeof cast === 'object') {
        const list = Array.isArray(cast) ? cast : Object.values(cast);
        const selfId = typeof c.id === 'string' ? c.id : '';
        for (const ch of list) {
            if (!ch || typeof ch !== 'object' || ch.kind === 'entity') continue;
            if (ch === c || (selfId && ch.id === selfId)) continue;
            if (firstWordOf(ch.name) === first) return [];
        }
    }
    const firstKeys = keys.filter(k => firstWordOf(k) === first);
    if (firstKeys.length !== 1) return [];
    const kParts = firstKeys[0].trim().toLowerCase().split(/\s+/);
    if (kParts.length >= 2) {
        if (cParts.length === 1) {
            if (kParts.slice(1).some(isNameWordTok)) return [];
        } else {
            const cWords = cParts.filter(isNameWordTok);
            const kWords = kParts.filter(isNameWordTok);
            if (kWords.length >= 2 && (kWords.length !== cWords.length || kWords.some((w, i) => w !== cWords[i]))) {
                return [];
            }
        }
    }
    return firstKeys;
}

/** Find the tag line for a profile by name / handle / aliases (2-arg compatible; pass `opts` for strict unambiguous matching). */
export function tagsFor(c, all, opts = undefined) {
    if (!c || typeof c !== 'object' || !all || typeof all !== 'object') return '';
    if (opts && typeof opts === 'object') {
        const matched = matchBunnyTagKeys(c, all, opts);
        return matched.reduce((acc, k) => mergeBunnyTags(acc, hasOwn(all, k) ? all[k] : ''), '');
    }
    const keys = Object.keys(all).filter(k => isSafeKey(k) && hasOwn(all, k));
    const names = [c.name, c.handle, ...(Array.isArray(c.aliases) ? c.aliases : []), c.id]
        .filter(x => typeof x === 'string' && x.trim() && !isSecretForCast(x.trim(), c, null))
        .map(x => x.trim().toLowerCase());
    const cNameSafe = typeof c.name === 'string' && c.name.trim() && !isSecretForCast(c.name.trim(), c, null);
    const first = cNameSafe ? firstWordOf(c.name) : '';
    const firstSafe = first.length > 2 && !isSecretForCast(first, c, null);
    const wordSet = x => x.trim().toLowerCase().split(/\s+/).sort().join(' ');
    const nameSets = names.filter(n => /\s/.test(n)).map(wordSet);
    const k = keys.find(n => names.includes(n.trim().toLowerCase()))
        || keys.find(n => /\s/.test(n.trim()) && nameSets.includes(wordSet(n))) // "Rivera Sam" = "Sam Rivera"
        || (firstSafe ? keys.find(n => firstWordOf(n) === first) : '');
    return k && hasOwn(all, k) ? all[k] : '';
}

/* ---------- TunnelVision */
export function tunnelVisionInstalled() {
    const es = ctx().extensionSettings || {};
    if (Object.keys(es).some(k => /tunnel.?vision/i.test(k))) return true;
    try { return !!document.querySelector('[id*="tunnelvision" i], [class*="tunnelvision" i]'); } catch (e) { return false; }
}
export function skipKeywords(settings) { const m = settings.integrations.tunnel.mode; return m === 'on' || (m === 'auto' && tunnelVisionInstalled()); }

/* ---------- Doom's Enhancement Suite */
export function desInstalled() { const md = ctx().chatMetadata || {}; return !!(md.dooms_tracker || Object.values(ctx().extensionSettings || {}).some(v => v && typeof v === 'object' && v.npcAvatars && v.quests)); }
/** { time:'HH:MM', date, weather, temperature, location, present:[names] } from DES's scene tracker for this chat, or null. */
export function desTracker() {
    const md = ctx().chatMetadata || {}; const t = md.dooms_tracker; if (!t) return null;
    const src = [t.committedTrackerData, t.lastGeneratedData, t].find(x => x && (x.infoBox || x.characterThoughts)) || {};
    const ib = asObj(src.infoBox) || {}; const th = asObj(src.characterThoughts) || {};
    const time = ib.time ? (val(ib.time.end) || val(ib.time.start) || val(ib.time)) : null;
    const hm = /(\d{1,2}):(\d{2})(?:\s*(a\.?m\.?|p\.?m\.?))?/i.exec(String(time || ''));
    let time24 = null;
    if (hm) {
        let hh = +hm[1]; const mm = +hm[2]; const ap = (hm[3] || '').replace(/\./g, '').toLowerCase();
        if (ap === 'pm' && hh < 12) hh += 12;
        else if (ap === 'am' && hh === 12) hh = 0;
        if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) time24 = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
    const w = ib.weather ? [val(ib.weather.emoji), val(ib.weather.forecast) || val(ib.weather)].filter(x => typeof x === 'string').join(' ') : '';
    const present = (Array.isArray(th.characters) ? th.characters : []).map(c => (typeof c === 'string' ? c : c && (c.name || c.character))).filter(Boolean);
    return {
        time: time24, date: val(ib.date) || null, weather: w.trim(), temperature: ib.temperature ? `${val(ib.temperature)}${ib.temperature.unit ? '°' + ib.temperature.unit : ''}` : '',
        location: val(ib.location) || '', present,
    };
}
export const DES_EVENT = 'dooms_tracker_update_complete';

// Epistemic firewall: hidden-text stripping, active POV & scene presence, premise -> safe brief directives,
// unified knowledge ledger, and conservative secret-leak detection. Pure module (no DOM or SillyTavern globals).

import { slug } from './engine.js';
import { secretOf, containsSecretName } from './names.js';

const THINK_RE = /<think\b[^>]*>[\s\S]*?(?:<\/think>|$)/gi;
const NOTES_RE = /<filter\s*=?\s*["']?notes["']?(?:\s[^<>]*?)?\s*\/>|<filter\s*=?\s*["']?notes["']?(?:\s[^<>]*?)?\s*>[\s\S]*?(?:<\/filter>|$)/gi;
const PHONE_RE = /<phone\b([^>]*)>([\s\S]*?)(?:<\/phone>|$)/gi;
// v4.63: hidden continuity lines in any tag/attribute format (<narrative note="…" context="…">, <filter event="…"/>,
// <offscreen who="…">, <x="notes">…</x>). POV lines (<pov="…" …>) are kept: they carry no secrets and set the POV.
export const MARKUP_TAGS = new Set(['phone', 'pov', 'a', 'img', 'span', 'div', 'p', 'font', 'b', 'i', 'u', 's', 'em', 'strong', 'small', 'br', 'hr', 'table', 'tr', 'td', 'th', 'thead', 'tbody', 'ul', 'ol', 'li', 'details', 'summary', 'audio', 'video', 'source', 'iframe', 'style', 'script', 'link', 'meta', 'input', 'button', 'label', 'svg', 'path', 'g', 'rect', 'circle', 'q', 'blockquote', 'code', 'pre', 'center', 'mark', 'sub', 'sup', 'section', 'article', 'header', 'footer', 'figure', 'figcaption', 'picture', 'canvas', 'select', 'option', 'textarea', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'bunnymotags']);
const HIDDEN_LINE_RE = /<([A-Za-z][\w-]*)((?:\s*=\s*(?:"[^"]*"|'[^']*')|\s+[\w-]+\s*=\s*(?:"[^"]*"|'[^']*'))+)\s*\/?>/g;
export function stripHiddenLines(text) {
    let s = String(text == null ? '' : text);
    if (!s.includes('=')) return s;
    s = s.replace(/<([A-Za-z][\w-]*)((?:\s*=\s*(?:"[^"]*"|'[^']*')|\s+[\w-]+\s*=\s*(?:"[^"]*"|'[^']*'))+)\s*>([\s\S]*?)<\/\1\s*>/g, (all, tag) => (MARKUP_TAGS.has(tag.toLowerCase()) ? all : ''));
    return s.replace(HIDDEN_LINE_RE, (all, tag) => (MARKUP_TAGS.has(tag.toLowerCase()) ? all : ''));
}
const LEGACY_PHONE_RE = /```[^\n]*\n\s*\[\[(?:PHONE|INTERNAL):[\s\S]*?(?:```|$)/gi;
const escRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function attrOf(attrs, key) {
    const m = new RegExp(`\\b${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(String(attrs || ''));
    return m ? (m[1] ?? m[2] ?? m[3] ?? '').trim() : '';
}

/**
 * Strip reasoning blocks (<think>) and hidden narrator notes (<filter="notes">), including unclosed tags.
 * Optionally strip or tag/scope <phone> blocks to a viewer (id, array/Set of ids, or 'public').
 */
export function stripHiddenText(text, { stripPhone = false, phoneMode = 'keep', viewer = null, resolveId = null } = {}) {
    let out = stripHiddenLines(String(text == null ? '' : text).replace(THINK_RE, '').replace(NOTES_RE, ''));
    const mode = stripPhone ? 'strip' : phoneMode;
    if (mode === 'strip') {
        out = out.replace(PHONE_RE, ' ').replace(LEGACY_PHONE_RE, ' ');
    } else if (mode === 'tag' || viewer != null) {
        const res = v => { const s = String(v || '').trim(); if (!s) return ''; return (resolveId && resolveId(s)) || slug(s); };
        const allowed = viewer == null ? null : new Set((Array.isArray(viewer) || viewer instanceof Set ? [...viewer] : [viewer]).map(res).filter(Boolean));
        const pubOnly = !!(allowed && allowed.has('public'));
        out = out.replace(PHONE_RE, (_, attrs, body) => {
            if (pubOnly) return '';
            const povRaw = attrOf(attrs, 'pov');
            const withRaw = attrOf(attrs, 'with');
            if (allowed) {
                const members = [povRaw, ...withRaw.split(/[,;+]/)].map(res).filter(Boolean);
                if (!members.length || !members.some(id => allowed.has(id))) return '';
            }
            const cleanBody = String(body || '').trim();
            if (!cleanBody) return '';
            return `[phone (${povRaw || 'unknown'}): ${cleanBody}]`;
        });
        if (allowed != null) out = out.replace(LEGACY_PHONE_RE, ' ');
    }
    return out;
}

/** Case-insensitive whole-word/phrase match using Unicode letter/number boundaries. */
export function wordMatch(text, term) {
    const hay = String(text || '');
    const p = String(term || '').trim();
    if (!hay || !p) return false;
    const pat = escRe(p).replace(/\s+/g, '\\s+');
    return new RegExp(`(?<![\\p{L}\\p{N}])${pat}(?![\\p{L}\\p{N}])`, 'iu').test(hay);
}

/** Resolve the story's active POV character id. Never consults the pop-out phone's viewer. */
export function resolveActivePov({ mem, style = {}, personaId = '', groupSpeakerId = '', mode = '' } = {}) {
    const cast = (mem && mem.cast) || {};
    const valid = id => {
        if (!id || !cast[id]) return false;
        const k = cast[id].kind || 'character';
        return k !== 'entity' && k !== 'mystery';
    };
    if (mode === 'impersonate') return valid(personaId) ? personaId : (personaId || '');
    if (mem && mem.povLocked && valid(mem.currentPov)) return mem.currentPov;
    if (style && style.perspective === 'group' && valid(groupSpeakerId)) return groupSpeakerId;
    if (mem && valid(mem.currentPov)) return mem.currentPov;
    if (valid(personaId)) return personaId;
    return '';
}

/** Split ranked scene characters into physically present vs merely mentioned. Never uses pop-out POV. */
export function scenePresence({ ranked = [], desIds = [], pins = [], excludes = [], activePov = '', desStrict = false, topK = 5 } = {}) {
    const ex = new Set((excludes || []).filter(Boolean));
    const pinList = (pins || []).filter(id => id && !ex.has(id));
    const desList = (desIds || []).filter(id => id && !ex.has(id));
    const povList = activePov && !ex.has(activePov) ? [activePov] : [];
    const idOf = x => (typeof x === 'string' ? x : (x && x.id) || '');
    const rankedIds = [...new Set((ranked || []).map(idOf).filter(id => id && !ex.has(id)))];
    let present;
    if (desStrict && desList.length) {
        present = [...new Set([...pinList, ...povList, ...desList])];
    } else {
        const cap = Math.max(1, Number(topK) || 5);
        const active = (ranked || []).filter(x => {
            const id = idOf(x); if (!id || ex.has(id)) return false;
            if (typeof x === 'string') return true;
            return !!(x.pinned || x.spoke || (x.mentions || 0) >= 2 || (x.score || 0) >= 1.5);
        }).map(idOf).slice(0, cap);
        present = [...new Set([...pinList, ...povList, ...desList, ...active])];
        if (!present.length && rankedIds.length) present = [rankedIds[0]];
    }
    const pSet = new Set(present);
    const mentioned = rankedIds.filter(id => !pSet.has(id));
    return { present, mentioned };
}

/** Compute the epistemic visibility policy for a single prompt/injection turn. */
export function epistemicView({ style = {}, activePov = '', present = [], mode = 'normal', rawSecrets = false, allowSecrets = true } = {}) {
    const narr = style.narrator || 'limited';
    const persp = style.perspective || 'second';
    const isImpersonate = mode === 'impersonate';
    const strictPov = !!style.strictPov;
    const isLimited = isImpersonate || strictPov || narr === 'limited' || narr === 'unreliable'
        || persp === 'first' || persp === 'deep1st' || persp === 'thirdLimited' || persp === 'deep3rd';
    const isUnreliable = !isImpersonate && narr === 'unreliable';
    const isOmniscient = !isLimited && narr === 'omniscient';
    const strict = isImpersonate || strictPov || (isLimited && !!activePov);
    const presentList = (present || []).filter(Boolean);
    const knowers = new Set(isImpersonate ? (activePov ? [activePov] : []) : (isLimited && activePov ? [activePov] : (strictPov ? [] : presentList)));
    const allowNarrator = !isImpersonate && !(strictPov && isLimited && !isUnreliable);
    const canSee = list => {
        if (!Array.isArray(list) || !list.length) return !isImpersonate && !strictPov;
        if (list.includes('__none__')) return false;
        if (list.includes('public')) return true;
        if (allowNarrator && list.includes('narrator')) return true;
        if (!isLimited) return !presentList.length || list.some(id => knowers.has(id));
        if (activePov) return list.includes(activePov);
        if (isImpersonate || strictPov) return false;
        return list.some(id => knowers.has(id));
    };
    const allowInnerFor = id => {
        if (!id) return false;
        if (isImpersonate) return !!activePov && id === activePov;
        if (!isLimited) return true;
        if (activePov) return id === activePov;
        return !strictPov;
    };
    return {
        activePov, isLimited, isUnreliable, isOmniscient, isImpersonate, strict, strictPov,
        allowNarrator,
        allowSecrets: !isImpersonate && !!allowSecrets,
        allowRawSecrets: !isImpersonate && !!allowSecrets && !!rawSecrets,
        knowers, canSee, allowInnerFor,
    };
}

/** Safe behavioral directive for a character's secret (prefers compiled secretBrief over raw premise). */
export function secretDirective(c, { name = '', rawSecrets = false, isPov = false } = {}) {
    const p = (c && c.persona) || {};
    const brief = String(p.secretBrief || '').trim();
    const raw = String(p.secrets || '').trim();
    if (!brief && !raw) return '';
    const who = name || (c && (c.name || c.id)) || 'They';
    if (rawSecrets && raw && (isPov || !brief)) {
        return `${who} keeps hidden (never confess, expose, or let others guess it): ${raw}`;
    }
    if (brief) return `${who} (guarded behaviour only; never reveal what lies behind it): ${brief}`;
    return `${who} is guarding an undisclosed personal secret; show only subtle, deniable restraint if pressed, and never invent, name, or confess it.`;
}

/** Safe directive for a mystery profile; withholds raw truth/linkedTo when hints === 'none' or !rawSecrets. */
export function mysteryDirective(c, { name = '', rawSecrets = false, nameOf = id => id } = {}) {
    const y = (c && c.mystery) || {};
    const who = name || (c && (c.name || c.id)) || 'Unknown';
    const hints = y.hints || 'subtle';
    const brief = String(y.brief || '').trim();
    if (hints === 'none') {
        return brief
            ? `${who}: ${brief} Give ZERO clues or hints about their identity, motive, or ties.`
            : `${who}: Keep their identity, motive, and ties completely concealed. Give ZERO clues or hints.`;
    }
    const parts = [];
    if (brief) parts.push(`Surface brief: ${brief}`);
    if (rawSecrets) {
        if (y.linkedTo) parts.push(`Engine-only real identity (NEVER write in texts, summary, or notes): ${nameOf(y.linkedTo)}`);
        else if (y.truth) parts.push(`Engine-only truth (NEVER write in texts, summary, or notes): ${y.truth}`);
        if (y.motive) parts.push(`Motive (keep hidden): ${y.motive}`);
        if (y.endgame) parts.push(`End game (keep hidden): ${y.endgame}`);
    } else if (!brief && (y.truth || y.linkedTo || y.motive)) {
        parts.push('Their real identity and motive are withheld; stay enigmatic and do not invent or reveal who they are.');
    }
    if (y.nextHint && (hints !== 'none')) parts.push(`Optional ${hints} clue (deniable, never confirming identity): ${y.nextHint}`);
    return parts.length ? `${who}: ${parts.join(' ')}` : '';
}

/** Parse a locked-thread entry: string ("label" or "label :: premise") or { label, premise, brief, locked }. */
export function parseLockedThread(item) {
    if (!item) return null;
    if (typeof item === 'string') {
        const s = item.trim(); if (!s) return null;
        const idx = s.indexOf('::');
        if (idx >= 0) {
            const label = s.slice(0, idx).trim();
            const premise = s.slice(idx + 2).trim();
            return label || premise ? { label: label || 'Locked plot thread', premise, brief: '', locked: true } : null;
        }
        return { label: s, premise: '', brief: '', locked: true };
    }
    if (typeof item === 'object') {
        const label = String(item.label || item.name || item.text || '').trim();
        const premise = String(item.premise || '').trim();
        const brief = String(item.brief || '').trim();
        const locked = item.locked !== false;
        if (!label && !premise && !brief) return null;
        return { label: label || 'Locked plot thread', premise, brief, locked };
    }
    return null;
}

/** Render non-spoiler locked-thread labels (premise included only when rawSecrets is true). */
export function lockedThreadDirective(items, { rawSecrets = false } = {}) {
    const list = (Array.isArray(items) ? items : []).map(parseLockedThread).filter(x => x && x.locked);
    if (!list.length) return '';
    return list.map(x => {
        if (rawSecrets && x.premise) return `${x.label} (${x.premise})`;
        if (x.brief) return `${x.label} (${x.brief})`;
        return x.label;
    }).join('; ');
}

/** Render a hidden world-sheet section via its brief unless rawSecrets is enabled. */
export function worldSectionDirective(sec, label = '', { rawSecrets = false } = {}) {
    if (!sec || typeof sec !== 'object') return '';
    const brief = String(sec.brief || '').trim();
    const text = String(sec.text || '').trim();
    const body = sec.hidden ? (rawSecrets ? (text || brief) : brief) : text;
    if (!body) return '';
    return label ? `${label}: ${body}` : body;
}

/**
 * Unify m.minds, c.knows (honoring .with co-knowers), c.beliefs, c.secret.knownBy, and m.loreMap
 * into a single read-only ledger keyed by character id plus a flat entries array.
 */
export function knowledgeLedger(mem, nameOf = id => id) {
    const byChar = Object.create(null);
    const entries = [];
    if (!mem || typeof mem !== 'object') return { byChar, entries };
    const ensure = id => {
        if (!id || id === '__none__') return null;
        if (!byChar[id]) byChar[id] = { id, name: nameOf(id), facts: [], knows: [], beliefs: [], secretNames: [], lore: [] };
        return byChar[id];
    };
    for (const id of Object.keys(mem.cast || {})) ensure(id);
    for (const [id, mind] of Object.entries(mem.minds || {})) {
        const b = ensure(id); if (!b) continue;
        for (const f of (mind && mind.facts) || []) {
            if (!f || !f.text) continue;
            const row = { source: 'mind', holder: id, about: '', text: String(f.text), sharedWith: [], wrong: false, mesId: f.mesId ?? null, ref: f.from || null };
            b.facts.push(row); entries.push(row);
        }
    }
    for (const [id, c] of Object.entries(mem.cast || {})) {
        if (!c || typeof c !== 'object') continue;
        const b = ensure(id);
        for (const [about, list] of Object.entries(c.knows || {})) {
            if (!Array.isArray(list)) continue;
            for (const k of list) {
                const text = typeof k === 'string' ? k : (k && k.text) || '';
                if (!text) continue;
                const sharedWith = (k && Array.isArray(k.with)) ? [...new Set(k.with.filter(Boolean))] : [];
                const row = { source: 'knows', holder: id, about, text: String(text), sharedWith, wrong: false, mesId: (k && k.mesId) ?? null, ref: null };
                if (b) b.knows.push(row);
                entries.push(row);
                for (const co of sharedWith) {
                    if (co === id) continue;
                    const cb = ensure(co);
                    if (cb && !cb.knows.some(x => x.about === about && x.text === row.text)) {
                        cb.knows.push(Object.assign({}, row, { holder: co, sharedWith: [...new Set([id, ...sharedWith.filter(x => x !== co)])] }));
                    }
                }
            }
        }
        for (const bl of Array.isArray(c.beliefs) ? c.beliefs : []) {
            const text = typeof bl === 'string' ? bl : (bl && bl.text) || '';
            if (!text) continue;
            const row = { source: 'belief', holder: id, about: (bl && bl.about) || '', text: String(text), sharedWith: [], wrong: !!(bl && bl.wrong), mesId: (bl && bl.mesId) ?? null, ref: null };
            if (b) b.beliefs.push(row);
            entries.push(row);
        }
        const sec = secretOf(c);
        if (sec) {
            for (const kid of sec.knownBy) {
                const kb = ensure(kid); if (!kb) continue;
                const row = { source: 'secret', holder: kid, about: id, text: `Knows ${nameOf(id)}'s secret name`, sharedWith: sec.knownBy.slice(), wrong: false, mesId: null, ref: null };
                kb.secretNames.push(row); entries.push(row);
            }
        }
    }
    for (const [key, info] of Object.entries(mem.loreMap || {})) {
        if (!info || !Array.isArray(info.knowers) || info.knowers.includes('__none__') || info.rolledBack) continue;
        for (const kid of info.knowers) {
            if (kid === 'public' || kid === 'narrator' || kid === '__none__') continue;
            const kb = ensure(kid); if (!kb) continue;
            const row = { source: 'lore', holder: kid, about: info.charId || '', text: key, sharedWith: info.knowers.slice(), wrong: false, mesId: info.mesId ?? null, ref: info.ref || null };
            kb.lore.push(row); entries.push(row);
        }
    }
    return { byChar, entries };
}

/**
 * Detect unrevealed secret-name leaks (and explicit mystery alter-ego reveals) in visible text.
 * Never mutates text; hidden <think> and <filter="notes"> blocks are stripped before scanning.
 */
export function detectSecretLeaks(text, cast, { audience = [], isPublic = false, partial = true } = {}) {
    const clean = stripHiddenText(text);
    if (!clean.trim() || !cast) return [];
    const aud = [...new Set((Array.isArray(audience) ? audience : [audience]).filter(Boolean))];
    const leaks = [];
    for (const c of Object.values(cast)) {
        if (!c || !c.id) continue;
        const sec = secretOf(c);
        if (sec) {
            const allowed = !isPublic && sec.knowersMayUse && aud.length > 0 && aud.every(id => id === c.id || sec.knownBy.includes(id));
            if (!allowed) {
                const match = containsSecretName(c, clean, { partial });
                if (match) leaks.push({ kind: 'secret-name', charId: c.id, name: c.name || c.id, match, isPublic: !!isPublic, audience: aud });
            }
        }
        if (c.kind === 'mystery' && c.mystery && c.mystery.linkedTo && !c.mystery.revealed) {
            const linked = cast[c.mystery.linkedTo];
            const mName = String(c.name || '').trim();
            const lName = String((linked && linked.name) || c.mystery.linkedTo || '').trim();
            if (mName.length >= 3 && lName.length >= 3 && mName.toLowerCase() !== lName.toLowerCase()) {
                const lb = '(?<![\\p{L}\\p{N}])', rb = '(?![\\p{L}\\p{N}])';
                const a = `${lb}${escRe(mName)}${rb}`, b = `${lb}${escRe(lName)}${rb}`;
                const genericM = /^(unknown|anonymous|stranger|someone|mystery)$/i.test(mName);
                const bare = genericM ? '' : `|${b}\\s+is\\s+${a}`;
                const pairRe = new RegExp(`(?:${a}(?:\\s*\\(\\s*(?:really\\s+|actually\\s+)?${b}\\s*\\)|\\s+(?:is|was)\\s+(?:really|actually|secretly)\\s+${b}|\\s*=\\s*${b})|${b}\\s+(?:is|was)\\s+(?:really|actually|secretly|the one behind)\\s+${a}${bare})`, 'iu');
                const hit = pairRe.exec(clean);
                if (hit) leaks.push({ kind: 'mystery-link', charId: c.id, name: mName, match: hit[0], isPublic: !!isPublic, audience: aud });
            }
        }
    }
    return leaks;
}

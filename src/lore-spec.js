// Lorebook entry standards (v4.60): every entry Phone Sim proposes is one of three types (CANON, PLOT, CHARACTER),
// dated with an "As of" line, keyed by a topic regex, and an existing entry on the same subject is patched instead of
// duplicated. The AI proposes operations (add / patch / prepend / append / edit / delete); this module checks and
// applies them. Pure functions, so they can be tested without SillyTavern.

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const ENTRY_TYPES = ['CANON', 'PLOT', 'CHARACTER'];
export const LORE_ACTIONS = ['add', 'patch', 'prepend', 'append', 'edit', 'delete'];
export const TAG_KINDS = ['LING', 'DERE', 'MBTI', 'TRAIT', 'ATTACHMENT', 'CONFLICT', 'BOUNDARIES', 'TRAUMA', 'POWER', 'SEXY', 'KINK', 'CHEMISTRY', 'AROUSAL'];
export const MAX_ENTRY_WORDS = 200;
export const EDIT_MAX_WORDS = 300;
export const CHARACTER_SCAN_DEPTH = 8;

const BAD = new Set(['__proto__', 'constructor', 'prototype']);
const str = v => (v == null ? '' : String(v));
const reEsc = t => str(t).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** "Day 2, November 19, 2026" from the story clock ({ day, date: 'YYYY-MM-DD' }); "Day unknown" when there is no day. */
export function asOfText(clock) {
    const c = clock || {};
    const day = Number.isFinite(Number(c.day)) && str(c.day).trim() !== '' ? `Day ${Number(c.day)}` : 'Day unknown';
    const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(c.date));
    return d ? `${day}, ${MONTHS[Number(d[2]) - 1] || d[2]} ${String(Number(d[3])).padStart(2, '0')}, ${d[1]}` : day;
}
export const asOfLine = clock => `As of ${asOfText(clock)}:`;
export const dateKnown = clock => !!(clock && str(clock.day).trim() !== '' && Number.isFinite(Number(clock.day)));
const AS_OF_RE = /As of Day (?:\d+|unknown)(?:, [A-Z][a-z]+ \d{1,2}, \d{4})?:/;
export const hasAsOf = content => AS_OF_RE.test(str(content));
/** Point an entry's "As of" line at today (only entries that are dated; CANON entries have none). */
export function refreshAsOf(content, clock) { return hasAsOf(content) ? str(content).replace(AS_OF_RE, asOfLine(clock)) : str(content); }

export const isCanonEntry = e => /<ANCHOR:CANON>/i.test(str(e && typeof e === 'object' ? e.content : e));
export function topicOf(content) { const m = /<TOPIC:([^>]*)>/i.exec(str(content)); return m ? m[1].trim() : ''; }
export function entryTypeOf(content, hint = '') {
    const h = str(hint).toUpperCase();
    if (ENTRY_TYPES.includes(h)) return h;
    if (isCanonEntry(content)) return 'CANON';
    if (/<BunnymoTags>/i.test(str(content))) return 'CHARACTER';
    return 'PLOT';
}
export const wordCount = s => str(s).replace(/<[^>]*>/g, ' ').split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;

/** Normalise a tag list (["TRAIT:loyal", "<CONFLICT:avoidant>"]) to "<TRAIT:loyal>, <CONFLICT:avoidant>". */
export function tagList(tags) {
    const arr = Array.isArray(tags) ? tags : str(tags).split(/,(?![^<]*>)/);
    return arr.map(t => str(t).trim().replace(/^<|>$/g, '').trim()).filter(t => /^[A-Za-z_]+\s*:\s*\S/.test(t)).map(t => { const i = t.indexOf(':'); return `<${t.slice(0, i).trim().toUpperCase()}:${t.slice(i + 1).trim()}>`; });
}

/**
 * Make sure a new entry has the header its type needs, adding only what is missing (never removing text):
 * CANON "<TOPIC:x><ANCHOR:CANON>", PLOT/CHARACTER "<TOPIC:x> As of Day #, Month DD, YYYY:", and for CHARACTER a
 * <BunnymoTags> block that starts with <NAME:Full Name>.
 */
export function formatEntryContent({ type, topic = '', content = '', clock = null, name = '', tags = [] } = {}) {
    let body = str(content).trim();
    const t = entryTypeOf(body, type);
    const topicTxt = topicOf(body) || str(topic).trim() || 'subject';
    if (!/<TOPIC:[^>]*>/i.test(body)) body = `<TOPIC:${topicTxt}>` + (t === 'CANON' ? '' : ' ') + body;
    if (t === 'CANON') return (isCanonEntry(body) ? body : body.replace(/(<TOPIC:[^>]*>)\s*/i, '$1<ANCHOR:CANON> ')).trim();
    if (!hasAsOf(body)) body = body.replace(/(<TOPIC:[^>]*>)\s*/i, (_m, t1) => `${t1} ${asOfLine(clock)} `);
    if (t === 'CHARACTER') {
        const tl = tagList(tags);
        if (!/<BunnymoTags>/i.test(body)) {
            const nm = str(name).trim();
            body = `${body}\n<BunnymoTags>${[nm ? `<NAME:${nm}>` : '', ...tl].filter(Boolean).join(', ')}</BunnymoTags>`;
        } else if (str(name).trim() && !/<NAME:[^>]*>/i.test(body)) {
            body = body.replace(/<BunnymoTags>\s*/i, m => `${m}<NAME:${str(name).trim()}>, `);
        }
    }
    return body.trim();
}

/** Build a whitespace-tolerant regex for a verbatim snippet. */
const looseRe = s => new RegExp(str(s).trim().split(/\s+/).map(reEsc).join('\\s+'), 'g');
/**
 * Find the one span a patch anchor points at. "First words || last words" spans from the first words to the nearest
 * following last words; an anchor without "||" is an exact snippet. Must match exactly one place.
 */
export function findAnchorSpan(content, anchor) {
    const text = str(content); const a = str(anchor).trim();
    if (!a) return { ok: false, error: 'The patch has no anchor.' };
    const parts = a.split('||').map(x => x.trim());
    if (parts.length > 2 || parts.some(p => !p)) return { ok: false, error: `Anchor "${a}" must be "First words || last words".` };
    const spans = [];
    const firstRe = looseRe(parts[0]); let m;
    while ((m = firstRe.exec(text))) {
        const start = m.index; let end = start + m[0].length;
        if (parts.length === 2) {
            const lastRe = looseRe(parts[1]); lastRe.lastIndex = end; const n = lastRe.exec(text);
            if (!n) continue; end = n.index + n[0].length;
        }
        spans.push({ start, end });
        if (m[0].length === 0) firstRe.lastIndex++;
    }
    if (spans.length === 1) return { ok: true, ...spans[0] };
    return { ok: false, error: spans.length ? `Anchor "${a}" matches ${spans.length} places; it must match exactly one.` : `Anchor "${a}" was not found in the entry.` };
}

const num = (v, lo, hi) => { if (v == null || v === '' || typeof v === 'boolean') return undefined; const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : undefined; };
const triBool = v => (v === null ? null : v === true || v === 'true' ? true : v === false || v === 'false' ? false : undefined);
const keyList = v => (Array.isArray(v) ? v : (v == null || v === '' ? [] : [v])).map(k => str(k).replace(/\x08/g, '\\b').trim()).filter(Boolean).slice(0, 20);
const GEN_TRIGGERS = ['normal', 'continue', 'impersonate', 'swipe', 'regenerate', 'quiet'];
/** Native SillyTavern entry settings named in a proposal (only the fields it sets; everything else is left alone). */
export function nativeFields(op) {
    const o = op && typeof op === 'object' ? op : {}; const out = {};
    const has = k => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined;
    if (has('triggers') || has('keys') || has('key')) out.key = keyList(o.triggers ?? o.keys ?? o.key);
    if (has('keysecondary') || has('secondary')) out.keysecondary = keyList(o.keysecondary ?? o.secondary);
    if (has('selectiveLogic')) { const n = num(o.selectiveLogic, 0, 3); if (n !== undefined) out.selectiveLogic = n; }
    if (has('trigger') || has('strategy')) {
        const t = str(o.trigger ?? o.strategy).toLowerCase();
        if (t === 'constant') Object.assign(out, { constant: true, vectorized: false });
        else if (t === 'vectorized' || t === 'vector') Object.assign(out, { constant: false, vectorized: true });
        else if (t === 'selective' || t === 'keyword') Object.assign(out, { constant: false, vectorized: false });
    }
    if (has('generationTriggers')) out.triggers = keyList(o.generationTriggers).filter(t => GEN_TRIGGERS.includes(t));
    if (has('position')) { const n = num(o.position, 0, 7); if (n !== undefined) out.position = n; }
    if (o.outlet === true || has('outlet_name') || has('outletName')) { out.position = 7; const nm = str(o.outlet_name ?? o.outletName).trim(); if (nm) out.outletName = nm; }
    else if (o.outlet === false && out.position === undefined) out.position = 0;
    for (const [k, lo, hi] of [['order', -9999, 9999], ['depth', 0, 9999], ['role', 0, 2], ['probability', 0, 100], ['groupWeight', 0, 1000], ['sticky', 0, 9999], ['cooldown', 0, 9999], ['delay', 0, 9999], ['scanDepth', 0, 1000]]) {
        if (has(k)) { if (k === 'scanDepth' && o[k] === null) { out.scanDepth = null; continue; } const n = num(o[k], lo, hi); if (n !== undefined) out[k] = n; }
    }
    if (out.probability !== undefined) out.useProbability = true;
    for (const k of ['excludeRecursion', 'preventRecursion', 'groupOverride', 'ignoreBudget']) if (has(k)) { const b = triBool(o[k]); if (typeof b === 'boolean') out[k] = b; }
    if (has('delayUntilRecursion')) { const v = o.delayUntilRecursion; out.delayUntilRecursion = typeof v === 'number' ? Math.max(0, Math.round(v)) : !!(v && v !== 'false' && v !== '0'); }
    for (const k of ['caseSensitive', 'matchWholeWords']) if (has(k)) { const b = triBool(o[k]); if (b !== undefined) out[k] = b; }
    if (has('group')) out.group = str(o.group).slice(0, 200);
    if (has('comment') || has('title')) out.comment = str(o.comment ?? o.title).slice(0, 120);
    if (out.keysecondary) out.selective = out.keysecondary.length > 0;
    for (const k of Object.keys(out)) if (BAD.has(k)) delete out[k];
    return out;
}

/** Keys that are "/regex/flags" strings but do not compile. */
export function badRegexKeys(keys) {
    return (keys || []).filter(k => { const m = /^\/([\s\S]+)\/([a-z]*)$/.exec(str(k)); if (!m) return false; try { new RegExp(m[1], m[2]); return false; } catch (e) { return true; } });
}

/**
 * Apply one proposed change to an existing entry. Returns { ok, entry (a new object with every field kept),
 * deleted, warnings, error }. CANON entries are refused unless allowCanon. Every content change also moves the
 * entry's "As of" line to today.
 */
export function applyLoreOp(entry, op, { clock = null, allowCanon = false } = {}) {
    const action = str(op && op.action).toLowerCase();
    const warnings = [];
    if (!LORE_ACTIONS.includes(action) || action === 'add') return { ok: false, error: `Unknown change "${action}".` };
    if (!entry || typeof entry !== 'object') return { ok: false, error: 'The entry to change was not found.' };
    if (isCanonEntry(entry) && !allowCanon) return { ok: false, canon: true, error: 'This entry is marked <ANCHOR:CANON>; it only changes when you ask for it.' };
    if (action === 'delete') return { ok: true, deleted: true, entry: Object.assign({}, entry), warnings };
    const old = str(entry.content); let content = old;
    const text = str(op.text ?? op.content);
    if (action === 'edit') {
        if (wordCount(old) >= EDIT_MAX_WORDS) return { ok: false, error: `A full rewrite is only for entries under ${EDIT_MAX_WORDS} words; patch this one instead.` };
        if (!text.trim()) return { ok: false, error: 'The rewrite is empty.' };
        content = text.trim();
    } else if (action === 'patch') {
        const sp = findAnchorSpan(old, op.anchor);
        if (!sp.ok) return { ok: false, error: sp.error };
        content = old.slice(0, sp.start) + text.trim() + old.slice(sp.end);
    } else if (action === 'prepend') {
        if (!text.trim()) return { ok: false, error: 'Nothing to insert.' };
        content = text.trim() + (/\s$/.test(text) ? '' : ' ') + old;
    } else if (action === 'append') {
        if (!text.trim()) return { ok: false, error: 'Nothing to insert.' };
        content = old + (/^\s/.test(text) || !old ? '' : ' ') + text.trim();
    }
    content = refreshAsOf(content, clock);
    const nat = nativeFields(op); delete nat.comment;
    const out = Object.assign({}, entry, nat, { content });
    if (wordCount(content) > MAX_ENTRY_WORDS) warnings.push(`The entry is now ${wordCount(content)} words (aim for ${MAX_ENTRY_WORDS} or fewer).`);
    return { ok: true, entry: out, warnings };
}

const tokens = s => new Set(str(s).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []);
/**
 * The lorebook context the AI checks before proposing: existing entries ranked by how much they share with the new
 * facts. The closest ones are shown in full (patch anchors must be copied verbatim), the rest by title.
 */
export function lorebookContext(entries, facts, { full = 12, max = 60 } = {}) {
    const want = tokens(facts);
    const rows = (entries || []).filter(e => e && !e.disable && e.world != null && e.uid != null).map(e => {
        const hay = tokens(`${str(e.comment)} ${keyList(e.key).join(' ')} ${str(e.content)}`);
        let score = 0; for (const w of want) if (hay.has(w)) score++;
        return { e, score };
    }).sort((a, b) => b.score - a.score).slice(0, max);
    if (!rows.length) return '(no entries in the active lorebooks)';
    return rows.map(({ e }, i) => {
        const head = `[book "${str(e.world)}" uid ${e.uid}] ${str(e.comment).slice(0, 100)}${isCanonEntry(e) ? ' (CANON: do not change)' : ''} | keys: ${keyList(e.key).join(', ').slice(0, 120) || '-'}`;
        return i < full ? `${head}\n${str(e.content).slice(0, 2000)}` : head;
    }).join('\n\n');
}

/** A topic regex built from plain words, for entries the AI left without triggers. */
export function topicRegex(topic) {
    const words = str(topic).replace(/<[^>]*>/g, ' ').trim();
    if (!words) return '';
    return `/\\b${words.split(/\s+/).map(reEsc).join('\\s+')}\\b/i`;
}

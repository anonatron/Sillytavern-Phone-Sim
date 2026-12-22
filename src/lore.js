// Lorebook automation: turn confirmed phone facts into SillyTavern World Info entries, routed into one book per source
// (World, Events, Quests, and one per character) so nothing bleeds, plus a scan-time gate that hides an entry unless
// someone who knows it is the POV or in the scene.

export const LORE_SOURCES = [['world', '🌍 World'], ['events', '📣 Events'], ['quests', '🧩 Quests'], ['characters', '👤 Characters']];
export const STRATEGIES = [['auto', 'Auto (AI picks per entry)'], ['keyword', 'Keyword (normal)'], ['constant', 'Constant (always on)'], ['vector', 'Vectorized']];
export const POSITIONS = [['auto', 'Auto'], ['before', 'Before character defs'], ['after', 'After character defs'], ['ANTop', "Top of author's note"], ['ANBottom', "Bottom of author's note"], ['atDepth', 'In chat at depth']];
export const LOGICS = [['auto', 'Auto (AI picks)'], ['AND_ANY', 'AND ANY'], ['AND_ALL', 'AND ALL'], ['NOT_ANY', 'NOT ANY'], ['NOT_ALL', 'NOT ALL']];
export const RECURSION = [['auto', 'Auto'], ['allow', 'Allow recursion'], ['prevent', 'Prevent further recursion'], ['exclude', 'Exclude from recursion'], ['both', 'Exclude & prevent recursion'], ['delay', 'Delay until recursion']];
export const LORE_ROLES = [[0, 'System'], [1, 'User'], [2, 'Assistant']];
export const LORE_LEVER_FIELDS = Object.freeze([
    'comment', 'title', 'content', 'keys', 'key', 'secondaryKeys', 'keysecondary', 'secondary',
    'strategy', 'position', 'depth', 'role', 'order', 'logic', 'selectiveLogic',
    'recursion', 'probability', 'sticky', 'cooldown', 'delay', 'scanDepth',
    'wholeWords', 'matchWholeWords', 'caseSensitive', 'knowers', 'book', 'enabled', 'disable',
]);
const LOGIC_NUM = { AND_ANY: 0, NOT_ALL: 1, NOT_ANY: 2, AND_ALL: 3 };
const LOGIC_BY_NUM = ['AND_ANY', 'NOT_ALL', 'NOT_ANY', 'AND_ALL'];
const POS_NUM = { before: 0, after: 1, ANTop: 2, ANBottom: 3, atDepth: 4 };
const POS_BY_NUM = ['before', 'after', 'ANTop', 'ANBottom', 'atDepth'];
const ROLE_NUM = { system: 0, user: 1, assistant: 2 };
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const fixKey = k => String(k == null ? '' : k).replace(/\x08/g, '\\b').trim();
const parseKeyList = v => {
    const raw = Array.isArray(v) ? v : String(v == null ? '' : v).split(',');
    const out = [];
    const seen = new Set();
    for (const x of raw) {
        const s = fixKey(x).slice(0, 160).trim();
        if (!s || seen.has(s)) continue;
        seen.add(s);
        out.push(s);
        if (out.length >= 20) break;
    }
    return out;
};
const isBlank = v => v === null || v === '' || (typeof v === 'string' && !v.trim());
const clampInt = (v, min, max, { integerOnly = false } = {}) => {
    if (v == null || typeof v === 'boolean' || typeof v === 'object' || typeof v === 'symbol') return null;
    if (typeof v === 'string' && !v.trim()) return null;
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    if (integerOnly && !Number.isInteger(n)) return null;
    return Math.max(min, Math.min(max, Math.round(n)));
};
const copySafeDict = obj => {
    const out = Object.create(null);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
    for (const k of Object.keys(obj)) {
        if (!BAD_KEYS.has(k)) out[k] = obj[k];
    }
    return out;
};
const parseTri = v => {
    if (v === true || v === 'yes' || v === 'true') return true;
    if (v === false || v === 'no' || v === 'false') return false;
    if (v === null || v === '' || v === 'auto' || v === 'inherit') return null;
    return undefined;
};

export function defaultLoreSettings() {
    const d = () => ({ on: false, book: '', autoApprove: false, strategy: 'auto', position: 'auto', depth: '', order: '', recursion: 'auto', sticky: '', cooldown: '', delay: '', probability: '', scanDepth: '', wholeWords: 'auto', caseSensitive: 'auto', secondary: false, logic: 'auto' });
    return { gate: true, sources: { world: d(), events: d(), quests: d(), characters: d() } };
}
/** Merge defaults: character override -> source settings. Blank / 'auto' means "AI decides". */
export function effectiveDefaults(sourceCfg, charCfg) {
    const out = Object.assign({}, sourceCfg);
    for (const [k, v] of Object.entries(charCfg || {})) {
        if (v === '' || v == null || v === 'inherit') continue;
        if ((k === 'on' || k === 'autoApprove') && (v === 'yes' || v === 'no')) out[k] = v === 'yes';
        else out[k] = v;
    }
    return out;
}
const clean = s => String(s || '').replace(/[^\w\s'·\-]+/g, ' ').replace(/\s+/g, ' ').trim();
export function bookName(chatLabel, part) { return `PhoneSim · ${clean(chatLabel).slice(0, 40)} · ${clean(part).slice(0, 40)}`; }

/** Describe the user's preferences to the AI, field by field ("auto" = choose yourself). */
export function defaultsText(d) {
    const v = x => (x === '' || x == null || x === 'auto') ? 'AUTO (choose per entry)' : String(x);
    return [`strategy: ${v(d.strategy)}`, `position: ${v(d.position)}`, `depth: ${v(d.depth)}`, `order: ${v(d.order)}`, `recursion: ${v(d.recursion)}`, `sticky: ${v(d.sticky)}`, `cooldown: ${v(d.cooldown)}`, `delay: ${v(d.delay)}`,
        `probability: ${v(d.probability)}`, `scanDepth: ${v(d.scanDepth)}`, `wholeWords: ${v(d.wholeWords)}`, `caseSensitive: ${v(d.caseSensitive)}`,
        `secondary keywords: ${d.secondary ? 'ON' : 'OFF (leave "secondary" empty)'}`, d.secondary ? `secondary logic: ${v(d.logic)}` : ''].filter(Boolean).join('\n');
}

const num = (x, dflt) => {
    if (x == null || typeof x === 'boolean' || typeof x === 'object' || typeof x === 'symbol') return dflt;
    if (typeof x === 'string' && !x.trim()) return dflt;
    const n = Number(x);
    return Number.isFinite(n) ? n : dflt;
};
const tri = (x, aiVal) => x === 'yes' || x === true ? true : x === 'no' || x === false ? false : (aiVal == null ? null : !!aiVal);
/** AI draft + user defaults -> a World Info entry body (without uid). User defaults always win over the AI. */
export function toEntry(ai, d) {
    const strategy = d.strategy && d.strategy !== 'auto' ? d.strategy : (ai.strategy || 'keyword');
    const position = d.position && d.position !== 'auto' ? d.position : (ai.position || 'before');
    const recursion = d.recursion && d.recursion !== 'auto' ? d.recursion : (ai.recursion || (ai.preventRecursion ? 'prevent' : 'allow'));
    const logic = d.logic && d.logic !== 'auto' ? d.logic : (ai.logic || 'AND_ANY');
    const fixRe = k => String(k).replace(/\x08/g, '\\b').trim(); // a "\b" the AI forgot to escape in JSON arrives as a backspace
    const secondary = d.secondary ? (ai.secondary || []).map(fixRe).filter(Boolean) : [];
    return {
        key: (ai.keys || []).map(fixRe).filter(Boolean).slice(0, 20), keysecondary: secondary.slice(0, 20), comment: '[PhoneSim] ' + String(ai.comment || 'entry').slice(0, 100), content: String(ai.content || ''),
        constant: strategy === 'constant', vectorized: strategy === 'vector', selective: secondary.length > 0, selectiveLogic: LOGIC_NUM[logic] ?? 0, addMemo: true,
        order: num(d.order, num(ai.order, 100)), position: POS_NUM[position] ?? 0, depth: num(d.depth, num(ai.depth, 4)), disable: false, ignoreBudget: false,
        excludeRecursion: recursion === 'exclude' || recursion === 'both', preventRecursion: recursion === 'prevent' || recursion === 'both', delayUntilRecursion: recursion === 'delay',
        probability: num(d.probability, num(ai.probability, 100)), useProbability: true, sticky: num(d.sticky, num(ai.sticky, 0)), cooldown: num(d.cooldown, num(ai.cooldown, 0)), delay: num(d.delay, num(ai.delay, 0)),
        scanDepth: d.scanDepth !== '' && d.scanDepth != null ? num(d.scanDepth, null) : (ai.scanDepth == null ? null : num(ai.scanDepth, null)),
        matchWholeWords: tri(d.wholeWords === 'auto' ? null : d.wholeWords, ai.wholeWords), caseSensitive: tri(d.caseSensitive === 'auto' ? null : d.caseSensitive, ai.caseSensitive),
        group: '', groupOverride: false, groupWeight: 100, useGroupScoring: null, automationId: '', role: 0, vectorizedNote: undefined,
    };
}

/**
 * Scan-time gate. Removes managed entries whose knowers are not the POV or in the scene, and makes sure this chat's
 * managed books are scanned even when they are not activated. Mutates the arrays SillyTavern passes in.
 */
export function gateEntries(lists, { managedBooks, knowersOf, present, extraEntries, allowNarrator = true }) {
    const isManaged = w => managedBooks.has(w);
    const allowed = k => {
        if (!k || !k.length) return true;
        if (k.includes('__none__')) return false;
        return k.includes('public') || (allowNarrator && k.includes('narrator')) || k.some(id => present.has(id));
    };
    const seen = new Set();
    for (const arr of lists) {
        for (let i = arr.length - 1; i >= 0; i--) {
            const e = arr[i]; if (!e || !isManaged(e.world)) continue;
            seen.add(e.world);
            if (!allowed(knowersOf(e.world, e.uid))) arr.splice(i, 1);
        }
    }
    const add = (extraEntries || []).filter(e => !seen.has(e.world)).filter(e => allowed(knowersOf(e.world, e.uid)));
    return add;
}

/** Read a Lore inbox draft's World Info levers in a clean, normalized UI-friendly shape. */
export function readLoreDraftLevers(item) {
    if (!item || typeof item !== 'object') return null;
    const e = (item.entry && typeof item.entry === 'object') ? item.entry : {};
    const rawComment = String(e.comment || '');
    const title = rawComment.replace(/^\[PhoneSim\]\s*/, '');
    const strategy = e.constant ? 'constant' : (e.vectorized ? 'vector' : 'keyword');
    const posNum = Number.isInteger(e.position) && e.position >= 0 && e.position < POS_BY_NUM.length ? e.position : 0;
    const logicNum = Number.isInteger(e.selectiveLogic) && e.selectiveLogic >= 0 && e.selectiveLogic < LOGIC_BY_NUM.length ? e.selectiveLogic : 0;
    const recursion = (e.excludeRecursion && e.preventRecursion) ? 'both' : e.excludeRecursion ? 'exclude' : e.preventRecursion ? 'prevent' : e.delayUntilRecursion ? 'delay' : 'allow';
    const roleNum = Number.isInteger(e.role) && e.role >= 0 && e.role <= 2 ? e.role : 0;
    const keys = Array.isArray(e.key) ? e.key.map(String) : [];
    const secondaryKeys = Array.isArray(e.keysecondary) ? e.keysecondary.map(String) : [];
    return {
        id: String(item.id || ''),
        book: String(item.book || ''),
        comment: rawComment,
        title,
        content: String(e.content || ''),
        keys,
        secondaryKeys,
        strategy,
        position: POS_BY_NUM[posNum],
        positionNum: posNum,
        depth: num(e.depth, 4),
        role: roleNum,
        order: num(e.order, 100),
        logic: LOGIC_BY_NUM[logicNum],
        selectiveLogic: logicNum,
        selective: e.selective !== undefined ? !!e.selective : secondaryKeys.length > 0,
        recursion,
        probability: num(e.probability, 100),
        sticky: num(e.sticky, 0),
        cooldown: num(e.cooldown, 0),
        delay: num(e.delay, 0),
        scanDepth: num(e.scanDepth, null),
        wholeWords: e.matchWholeWords == null ? null : !!e.matchWholeWords,
        caseSensitive: e.caseSensitive == null ? null : !!e.caseSensitive,
        knowers: Array.isArray(item.knowers) ? item.knowers.map(String) : ['public'],
        enabled: !e.disable,
    };
}

/**
 * Validate and apply a patch of editable World Info levers to a Lore inbox draft item in place.
 * Accepts both friendly names (`title`, `keys`, `secondaryKeys`, `strategy`, `logic`, `enabled`)
 * and SillyTavern WI field names (`comment`, `key`, `keysecondary`, `selectiveLogic`, `disable`).
 */
export function applyLoreDraftPatch(item, patch, { cast = null } = {}) {
    if (!item || typeof item !== 'object') return { ok: false, error: 'Lore draft not found.', warnings: [], changed: [] };
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        return { ok: false, error: 'Patch must be a plain object.', warnings: [], changed: [] };
    }
    if (!item.entry || typeof item.entry !== 'object') item.entry = {};
    const e = item.entry;
    const top = copySafeDict(patch);
    const nested = (hasOwn(top, 'entry') && top.entry && typeof top.entry === 'object' && !Array.isArray(top.entry))
        ? copySafeDict(top.entry)
        : Object.create(null);
    const pick = (...names) => {
        for (const n of names) if (hasOwn(top, n)) return { has: true, key: n, val: top[n] };
        for (const n of names) if (hasOwn(nested, n)) return { has: true, key: n, val: nested[n] };
        return { has: false, key: '', val: undefined };
    };
    const changed = [];
    const warnings = [];
    const mark = k => { if (!changed.includes(k)) changed.push(k); };

    const titlePick = pick('title', 'comment');
    if (titlePick.has) {
        const stripped = String(titlePick.val == null ? '' : titlePick.val).replace(/[\x00-\x1f\x7f]+/g, ' ').trim().replace(/^(\[PhoneSim\]\s*)+/i, '').trim();
        e.comment = '[PhoneSim] ' + (stripped || 'entry').slice(0, 100);
        mark('comment');
    }
    const contentPick = pick('content');
    if (contentPick.has) {
        e.content = String(contentPick.val == null ? '' : contentPick.val).slice(0, 50000);
        mark('content');
    }
    const keyPick = pick('keys', 'key');
    if (keyPick.has) {
        e.key = parseKeyList(keyPick.val);
        mark('key');
    }
    const secPick = pick('secondaryKeys', 'keysecondary', 'secondary');
    if (secPick.has) {
        e.keysecondary = parseKeyList(secPick.val);
        e.selective = e.keysecondary.length > 0;
        mark('keysecondary');
    }
    const stratPick = pick('strategy');
    if (stratPick.has) {
        const st = String(stratPick.val || '').trim().toLowerCase();
        if (st === 'keyword' || st === 'constant' || st === 'vector') {
            e.constant = st === 'constant';
            e.vectorized = st === 'vector';
            mark('strategy');
        } else {
            warnings.push(`Ignored invalid strategy "${String(stratPick.val)}".`);
        }
    }
    const posPick = pick('position');
    if (posPick.has) {
        const pv = posPick.val;
        if (typeof pv === 'string' && hasOwn(POS_NUM, pv.trim())) {
            e.position = POS_NUM[pv.trim()];
            mark('position');
        } else {
            const pn = clampInt(pv, 0, POS_BY_NUM.length - 1, { integerOnly: true });
            if (pn !== null && Number(pv) === pn) {
                e.position = pn;
                mark('position');
            } else {
                warnings.push(`Ignored invalid position "${String(pv)}".`);
            }
        }
    }
    const rolePick = pick('role');
    if (rolePick.has) {
        const rv = rolePick.val;
        const rk = typeof rv === 'string' ? rv.trim().toLowerCase() : '';
        if (rk && hasOwn(ROLE_NUM, rk)) {
            e.role = ROLE_NUM[rk];
            mark('role');
        } else {
            const rn = clampInt(rv, 0, 2, { integerOnly: true });
            if (rn !== null && Number(rv) === rn) {
                e.role = rn;
                mark('role');
            } else {
                warnings.push(`Ignored invalid role "${String(rv)}".`);
            }
        }
    }
    const logicPick = pick('logic', 'selectiveLogic');
    if (logicPick.has) {
        const lv = logicPick.val;
        const lk = typeof lv === 'string' ? lv.trim().toUpperCase() : '';
        if (lk && hasOwn(LOGIC_NUM, lk)) {
            e.selectiveLogic = LOGIC_NUM[lk];
            mark('selectiveLogic');
        } else {
            const ln = clampInt(lv, 0, LOGIC_BY_NUM.length - 1, { integerOnly: true });
            if (ln !== null && Number(lv) === ln) {
                e.selectiveLogic = ln;
                mark('selectiveLogic');
            } else {
                warnings.push(`Ignored invalid logic "${String(lv)}".`);
            }
        }
    }
    const recPick = pick('recursion');
    if (recPick.has) {
        const rec = String(recPick.val || '').trim().toLowerCase();
        if (rec === 'allow' || rec === 'prevent' || rec === 'exclude' || rec === 'both' || rec === 'delay') {
            e.excludeRecursion = rec === 'exclude' || rec === 'both';
            e.preventRecursion = rec === 'prevent' || rec === 'both';
            e.delayUntilRecursion = rec === 'delay';
            mark('recursion');
        } else {
            warnings.push(`Ignored invalid recursion "${String(recPick.val)}".`);
        }
    }
    const intSpecs = [
        ['depth', 0, 999, false],
        ['order', -10000, 100000, false],
        ['probability', 0, 100, false],
        ['sticky', 0, 9999, true],
        ['cooldown', 0, 9999, true],
        ['delay', 0, 9999, true],
    ];
    for (const [field, min, max, blankZero] of intSpecs) {
        const fp = pick(field);
        if (!fp.has) continue;
        if (blankZero && isBlank(fp.val)) {
            e[field] = 0;
            mark(field);
            continue;
        }
        const v = clampInt(fp.val, min, max);
        if (v === null) { warnings.push(`Ignored invalid ${field} "${String(fp.val)}".`); continue; }
        e[field] = v;
        if (field === 'probability') e.useProbability = true;
        mark(field);
    }
    const sdPick = pick('scanDepth');
    if (sdPick.has) {
        if (isBlank(sdPick.val) || sdPick.val === 'auto') {
            e.scanDepth = null;
            mark('scanDepth');
        } else {
            const sd = clampInt(sdPick.val, 0, 9999);
            if (sd === null) warnings.push(`Ignored invalid scanDepth "${String(sdPick.val)}".`);
            else { e.scanDepth = sd; mark('scanDepth'); }
        }
    }
    const wwPick = pick('wholeWords', 'matchWholeWords');
    if (wwPick.has) {
        const tv = parseTri(wwPick.val);
        if (tv !== undefined) { e.matchWholeWords = tv; mark('matchWholeWords'); }
        else warnings.push('Ignored invalid wholeWords value.');
    }
    const csPick = pick('caseSensitive');
    if (csPick.has) {
        const tv = parseTri(csPick.val);
        if (tv !== undefined) { e.caseSensitive = tv; mark('caseSensitive'); }
        else warnings.push('Ignored invalid caseSensitive value.');
    }
    const enPick = pick('enabled', 'disable');
    if (enPick.has) {
        const tv = parseTri(enPick.val);
        if (typeof tv === 'boolean') {
            e.disable = enPick.key === 'enabled' ? !tv : tv;
            mark('disable');
        } else {
            warnings.push(`Ignored invalid ${enPick.key} "${String(enPick.val)}".`);
        }
    }
    const bkPick = pick('book');
    if (bkPick.has) {
        const bk = String(bkPick.val == null ? '' : bkPick.val)
            .replace(/[\x00-\x1f\x7f\\/:*?"<>|]+/g, ' ')
            .replace(/\.\.+/g, '.')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 120)
            .trim();
        if (bk && !/^[.\s]+$/.test(bk) && !BAD_KEYS.has(bk)) {
            item.book = bk;
            mark('book');
        } else {
            warnings.push('Ignored empty or invalid book name.');
        }
    }
    const knPick = pick('knowers');
    if (knPick.has) {
        const raw = Array.isArray(knPick.val) ? knPick.val : String(knPick.val == null ? '' : knPick.val).split(/[,;\n]+/);
        const hasCast = !!(cast && typeof cast === 'object');
        const out = [];
        const seen = new Set();
        for (const x of raw) {
            const id = String(x == null ? '' : x).trim();
            if (!id || BAD_KEYS.has(id) || seen.has(id)) continue;
            const special = id === 'public' || id === 'narrator' || id === '__none__';
            if (!special && hasCast && !hasOwn(cast, id)) {
                warnings.push(`Ignored unknown knower "${id}".`);
                continue;
            }
            seen.add(id);
            out.push(id);
            if (out.length >= 40) break;
        }
        if (out.includes('__none__')) item.knowers = ['__none__'];
        else if (out.length) item.knowers = out;
        else {
            item.knowers = ['__none__'];
            warnings.push('Empty knowers defaulted to nobody (__none__) to avoid leaking private lore.');
        }
        mark('knowers');
    }
    return { ok: true, item, levers: readLoreDraftLevers(item), changed, warnings };
}

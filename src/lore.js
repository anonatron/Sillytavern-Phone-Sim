// Lorebook automation: turn confirmed phone facts into SillyTavern World Info entries, routed into one book per source
// (World, Events, Quests, and one per character) so nothing bleeds, plus a scan-time gate that hides an entry unless
// someone who knows it is the POV or in the scene.

export const LORE_SOURCES = [['world', '🌍 World'], ['events', '📣 Events'], ['quests', '🧩 Quests'], ['characters', '👤 Characters']];
export const STRATEGIES = [['auto', 'Auto (AI picks per entry)'], ['keyword', 'Keyword (normal)'], ['constant', 'Constant (always on)'], ['vector', 'Vectorized']];
export const POSITIONS = [['auto', 'Auto'], ['before', 'Before character defs'], ['after', 'After character defs'], ['ANTop', "Top of author's note"], ['ANBottom', "Bottom of author's note"], ['atDepth', 'In chat at depth']];
export const LOGICS = [['auto', 'Auto (AI picks)'], ['AND_ANY', 'AND ANY'], ['AND_ALL', 'AND ALL'], ['NOT_ANY', 'NOT ANY'], ['NOT_ALL', 'NOT ALL']];
export const RECURSION = [['auto', 'Auto'], ['allow', 'Allow recursion'], ['prevent', 'Prevent further recursion'], ['exclude', 'Exclude from recursion'], ['delay', 'Delay until recursion']];
const LOGIC_NUM = { AND_ANY: 0, NOT_ALL: 1, NOT_ANY: 2, AND_ALL: 3 };
const POS_NUM = { before: 0, after: 1, ANTop: 2, ANBottom: 3, atDepth: 4 };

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

const num = (x, dflt) => { const n = Number(x); return x === '' || x == null || !Number.isFinite(n) ? dflt : n; };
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
        excludeRecursion: recursion === 'exclude', preventRecursion: recursion === 'prevent', delayUntilRecursion: recursion === 'delay',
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
    const allowed = k => !k || !k.length || k.includes('public') || (allowNarrator && k.includes('narrator')) || k.some(id => present.has(id));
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

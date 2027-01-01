// Studio hub registry, legacy tab routing, spoiler-safe Quick Search,
// declarative settings catalog, and zero-cost automation trigger explanations.
import { esc } from './engine.js';
import { isSecretName, containsSecretName, secretOf } from './names.js';
import { detectSecretLeaks, wordMatch } from './epistemic.js';
import { arcLinkedMysteries } from './arcs.js';
import { ruleUsesAi } from './rules.js';
import { STYLE_DIALS } from './style.js';
import { IMAGE_USES } from './images.js';
import { isSubscriptionCadence, appSourceIdOf } from './app-bridge.js';
import { resolveAssetOwner, resolveAssetSubjects, resolveCharRef, getPhotoState } from './asset-manifest.js';
import { MAX_STORM_STREAK } from './weather.js';

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);

/** Guard for rendered Studio tab hosts: allows initial pre-mount render, then fails closed once closed or detached. */
export function hostAliveGuard(host, ui = null) {
    let wasConnected = !!(host && host.isConnected === true);
    return () => {
        if (ui && ui.isClosed) return false;
        if (host && host.isConnected === true) wasConnected = true;
        else if (wasConnected && host && host.isConnected === false) return false;
        return true;
    };
}

/** Scope pills rendered in the Studio header (extensible for per-card scope in 6A). */
export const SCOPE_OPTIONS = [
    { id: 'global', label: 'All chats', needsChat: false },
    { id: 'chat', label: 'This chat only', needsChat: true },
];

/** The 6 grouped Studio hubs and their sub-tabs. */
export const STUDIO_HUBS = [
    {
        id: 'overview', label: '📥 Overview & Inbox', short: 'Overview', chatOnly: true,
        subs: [
            { id: 'inbox', label: '📥 Review Inbox' },
        ],
    },
    {
        id: 'cast', label: '👤 Cast & World', short: 'Cast', chatOnly: true,
        subs: [
            { id: 'cast', label: '👤 Characters' },
            { id: 'web', label: '🔗 Web' },
            { id: 'networks', label: '🕸 Networks' },
            { id: 'groups', label: '👥 Groups' },
            { id: 'world', label: '🌍 World' },
            { id: 'npcs', label: '🧍 NPCs & Scene' },
        ],
    },
    {
        id: 'plot', label: '🧩 Plot & Automations', short: 'Plot', chatOnly: true,
        subs: [
            { id: 'quests', label: '🧩 Plot Arcs & Timeline' },
            { id: 'events', label: '⚡ Automations' },
            { id: 'hotlines', label: '📞 Hotlines' },
            { id: 'immersion', label: '🕵️ Immersion' },
            { id: 'copilot', label: '🧭 Co-pilot' },
        ],
    },
    {
        id: 'continuity', label: '🧠 Continuity & Lore', short: 'Continuity', chatOnly: true,
        subs: [
            { id: 'ledger', label: '📖 Knowledge Ledger' },
            { id: 'watcher', label: '📝 Watcher' },
            { id: 'canon', label: '⚖ Canon' },
            { id: 'lore', label: '🗂 Lorebooks' },
            { id: 'memories', label: '🧠 Character Memories' },
            { id: 'names', label: '🕶 Names & Secrets' },
            { id: 'state', label: '🔎 State Inspector' },
        ],
    },
    {
        id: 'apps', label: '📲 Apps & Pictures', short: 'Apps', chatOnly: true,
        subs: [
            { id: 'apps', label: '📲 Apps' },
            { id: 'images', label: '🎨 Pictures' },
            { id: 'themes', label: '🖌 Theme Studio' },
        ],
    },
    {
        id: 'settings', label: '💰 Budget & Settings', short: 'Settings', chatOnly: false,
        subs: [
            { id: 'costs', label: '💰 Cost Center' },
            { id: 'api', label: '🤖 Phone AI & API' },
            { id: 'style', label: '🎭 Style & Narrator' },
            { id: 'weather', label: '🌤 Weather & Start Date' },
            { id: 'display', label: '📱 Display & Notifications' },
            { id: 'integrations', label: '🔌 Integrations' },
            { id: 'library', label: '📚 Library & Data' },
        ],
    },
];

const HUB_BY_ID = Object.create(null);
for (const h of STUDIO_HUBS) HUB_BY_ID[h.id] = h;

const LEGACY_ROUTES = Object.assign(Object.create(null), {
    overview: { hub: 'overview', sub: 'inbox' },
    inbox: { hub: 'overview', sub: 'inbox' },
    cast: { hub: 'cast', sub: 'cast' },
    chars: { hub: 'cast', sub: 'cast' },
    characters: { hub: 'cast', sub: 'cast' },
    web: { hub: 'cast', sub: 'web' },
    networks: { hub: 'cast', sub: 'networks' },
    groups: { hub: 'cast', sub: 'groups' },
    world: { hub: 'cast', sub: 'world' },
    npcs: { hub: 'cast', sub: 'npcs' },
    npc: { hub: 'cast', sub: 'npcs' },
    scene: { hub: 'cast', sub: 'npcs' },
    plot: { hub: 'plot', sub: 'quests' },
    quests: { hub: 'plot', sub: 'quests' },
    arcs: { hub: 'plot', sub: 'quests' },
    timeline: { hub: 'plot', sub: 'quests', arcSub: 'timeline' },
    threads: { hub: 'plot', sub: 'quests', arcSub: 'threads' },
    mysteries: { hub: 'plot', sub: 'quests', arcSub: 'mysteries' },
    events: { hub: 'plot', sub: 'events' },
    rules: { hub: 'plot', sub: 'events' },
    automations: { hub: 'plot', sub: 'events' },
    feeds: { hub: 'plot', sub: 'events', dkey: 'auto-feeds' },
    offscreen: { hub: 'plot', sub: 'events', dkey: 'auto-offscreen' },
    hotlines: { hub: 'plot', sub: 'hotlines' },
    hotline: { hub: 'plot', sub: 'hotlines' },
    immersion: { hub: 'plot', sub: 'immersion' },
    snoop: { hub: 'plot', sub: 'immersion', immSub: 'snoop' },
    snooping: { hub: 'plot', sub: 'immersion', immSub: 'snoop' },
    burners: { hub: 'plot', sub: 'immersion', immSub: 'burners' },
    burner: { hub: 'plot', sub: 'immersion', immSub: 'burners' },
    alerts: { hub: 'plot', sub: 'immersion', immSub: 'alerts' },
    alert: { hub: 'plot', sub: 'immersion', immSub: 'alerts' },
    clues: { hub: 'plot', sub: 'immersion', immSub: 'clues' },
    clue: { hub: 'plot', sub: 'immersion', immSub: 'clues' },
    evidence: { hub: 'plot', sub: 'immersion', immSub: 'clues' },
    optin: { hub: 'apps', sub: 'apps', app: '__optin' },
    series: { hub: 'settings', sub: 'library' },
    carryforward: { hub: 'settings', sub: 'library' },
    copilot: { hub: 'plot', sub: 'copilot' },
    continuity: { hub: 'continuity', sub: 'ledger' },
    ledger: { hub: 'continuity', sub: 'ledger' },
    knowledge: { hub: 'continuity', sub: 'ledger' },
    watcher: { hub: 'continuity', sub: 'watcher' },
    canon: { hub: 'continuity', sub: 'canon' },
    conflicts: { hub: 'continuity', sub: 'canon' },
    lore: { hub: 'continuity', sub: 'lore' },
    lorebooks: { hub: 'continuity', sub: 'lore' },
    memories: { hub: 'continuity', sub: 'memories' },
    memory: { hub: 'continuity', sub: 'state' },
    names: { hub: 'continuity', sub: 'names' },
    secrets: { hub: 'continuity', sub: 'names' },
    state: { hub: 'continuity', sub: 'state' },
    inspector: { hub: 'continuity', sub: 'state' },
    apps: { hub: 'apps', sub: 'apps' },
    images: { hub: 'apps', sub: 'images' },
    pictures: { hub: 'apps', sub: 'images' },
    photos: { hub: 'apps', sub: 'images' },
    themes: { hub: 'apps', sub: 'themes' },
    theme: { hub: 'apps', sub: 'themes' },
    costs: { hub: 'settings', sub: 'costs' },
    cost: { hub: 'settings', sub: 'costs' },
    budget: { hub: 'settings', sub: 'costs' },
    inspect: { hub: 'settings', sub: 'costs', costSub: 'inspect' },
    prompts: { hub: 'settings', sub: 'costs', costSub: 'inspect' },
    settings: { hub: 'settings', sub: 'costs' },
    api: { hub: 'settings', sub: 'api' },
    ai: { hub: 'settings', sub: 'api' },
    style: { hub: 'settings', sub: 'style' },
    narrator: { hub: 'settings', sub: 'style' },
    weather: { hub: 'settings', sub: 'weather' },
    date: { hub: 'settings', sub: 'weather' },
    display: { hub: 'settings', sub: 'display' },
    notifications: { hub: 'settings', sub: 'display', dkey: 'display-notif' },
    integrations: { hub: 'settings', sub: 'integrations' },
    library: { hub: 'settings', sub: 'library' },
    data: { hub: 'settings', sub: 'library' },
});

const IMM_SUB_ALIASES = Object.assign(Object.create(null), {
    snoop: 'snoop', snooping: 'snoop',
    burner: 'burners', burners: 'burners',
    alert: 'alerts', alerts: 'alerts',
    clue: 'clues', clues: 'clues', evidence: 'clues',
});
const normImmSub = v => {
    if (typeof v !== 'string') return '';
    const k = v.trim().toLowerCase();
    return IMM_SUB_ALIASES[k] || k;
};

export const hubById = id => (typeof id === 'string' && !BAD_KEYS.has(id) ? HUB_BY_ID[id] || null : null);

/** Resolve `{ hub, sub, tab, costSub, arcSub }` (including legacy tab names) to a valid Studio route. */
export function resolveRoute(opts = {}, { hasChat = true, focusId = null } = {}) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const rawHub = typeof o.hub === 'string' ? o.hub.trim().toLowerCase() : '';
    const rawSub = typeof o.sub === 'string' ? o.sub.trim().toLowerCase() : '';
    const rawTab = typeof o.tab === 'string' ? o.tab.trim().toLowerCase() : '';
    let out = null;

    if (rawHub && HUB_BY_ID[rawHub]) {
        const h = HUB_BY_ID[rawHub];
        const matchSub = h.subs.find(s => s.id === rawSub)
            || (rawSub && LEGACY_ROUTES[rawSub] && LEGACY_ROUTES[rawSub].hub === h.id ? h.subs.find(s => s.id === LEGACY_ROUTES[rawSub].sub) : null);
        out = { hub: h.id, sub: matchSub ? matchSub.id : h.subs[0].id };
        if (rawSub && LEGACY_ROUTES[rawSub] && LEGACY_ROUTES[rawSub].hub === h.id) {
            if (LEGACY_ROUTES[rawSub].arcSub) out.arcSub = LEGACY_ROUTES[rawSub].arcSub;
            if (LEGACY_ROUTES[rawSub].immSub) out.immSub = LEGACY_ROUTES[rawSub].immSub;
            if (LEGACY_ROUTES[rawSub].costSub) out.costSub = LEGACY_ROUTES[rawSub].costSub;
            if (LEGACY_ROUTES[rawSub].picView) out.picView = LEGACY_ROUTES[rawSub].picView;
            if (LEGACY_ROUTES[rawSub].dkey) out.dkey = LEGACY_ROUTES[rawSub].dkey;
            if (LEGACY_ROUTES[rawSub].app) out.app = LEGACY_ROUTES[rawSub].app;
        }
    } else if (rawTab && LEGACY_ROUTES[rawTab]) {
        out = Object.assign({}, LEGACY_ROUTES[rawTab]);
        const h = HUB_BY_ID[out.hub];
        if (rawSub && h) {
            const ms = h.subs.find(s => s.id === rawSub);
            if (ms) out.sub = ms.id;
            else if (out.sub === 'costs') out.costSub = rawSub;
            else if (out.sub === 'quests') out.arcSub = rawSub;
            else if (out.sub === 'immersion') out.immSub = normImmSub(rawSub);
            else if (out.sub === 'images') out.picView = rawSub;
        }
    } else if (rawSub && LEGACY_ROUTES[rawSub]) {
        out = Object.assign({}, LEGACY_ROUTES[rawSub]);
    } else {
        out = focusId ? { hub: 'cast', sub: 'cast' } : { hub: 'overview', sub: 'inbox' };
    }

    if (o.costSub) out.costSub = o.costSub;
    if (o.arcSub) out.arcSub = o.arcSub;
    if (o.immSub) out.immSub = normImmSub(o.immSub);
    if (o.picView) out.picView = o.picView;
    if (o.dkey) out.dkey = o.dkey;
    if (typeof o.app === 'string' && o.app) out.app = o.app;
    if (typeof o.themeScope === 'string' && o.themeScope) out.themeScope = o.themeScope;
    if (typeof o.themeOwner === 'string' && o.themeOwner) out.themeOwner = o.themeOwner;

    if (!hasChat) {
        const h = HUB_BY_ID[out.hub];
        if (!h || h.chatOnly) {
            let fallbackSub = 'costs';
            let fallbackDkey = out.dkey;
            if (out.hub === 'apps' && (out.sub === 'themes' || (out.sub === 'apps' && out.app === '__home'))) {
                fallbackSub = 'display';
                if (!fallbackDkey) fallbackDkey = 'display-theme-studio';
            } else if ((out.hub === 'apps' && (out.sub === 'images' || out.sub === 'apps'))
                || (out.hub === 'plot' && out.sub === 'events')
                || (out.hub === 'continuity' && out.sub === 'memories')) {
                fallbackSub = 'api';
                if (out.hub === 'apps' && out.sub === 'apps' && out.app === '__optin' && !fallbackDkey) {
                    fallbackDkey = 'api-optin-apps';
                }
            } else if ((out.hub === 'continuity' && out.sub === 'names')
                || (out.hub === 'cast' && (out.sub === 'cast' || out.sub === 'npcs'))) {
                fallbackSub = 'style';
            }
            const next = { hub: 'settings', sub: fallbackSub, costSub: out.costSub, redirected: true };
            if (fallbackDkey) next.dkey = fallbackDkey;
            if (out.themeScope === 'global' || out.themeScope === 'card') next.themeScope = out.themeScope;
            out = next;
        }
        delete out.themeOwner;
        if (out.themeScope !== 'global' && out.themeScope !== 'card') delete out.themeScope;
    }
    return out;
}

/** Parse a `hub:sub[:extra]` jump descriptor. */
export function parseJump(spec) {
    const parts = String(spec || '').split(':').map(x => x.trim()).filter(Boolean);
    if (!parts.length) return { tab: 'overview' };
    if (parts.length === 1) return { tab: parts[0] };
    const a = parts[0];
    const b = parts[1];
    const c = parts.slice(2).join(':');
    if (!HUB_BY_ID[a]) {
        const rest = parts.slice(1).join(':');
        if (a === 'events' || a === 'rules') return { tab: 'events', event: rest };
        if (a === 'images' || a === 'pictures' || a === 'photos') return { tab: 'images', picView: rest };
        if (a === 'costs' || a === 'budget') return { tab: 'costs', costSub: b };
        if (a === 'quests' || a === 'arcs') return { tab: 'quests', arcSub: b };
        if (a === 'immersion') return { tab: 'immersion', immSub: normImmSub(b) };
        return c ? { tab: a, sub: b, dkey: c } : { tab: a, sub: b };
    }
    const out = { hub: a, sub: b };
    if (c) {
        if (b === 'costs') out.costSub = c;
        else if (b === 'quests') out.arcSub = c;
        else if (b === 'immersion') out.immSub = normImmSub(c);
        else if (b === 'events' || b === 'rules') out.event = c;
        else if (b === 'apps') out.app = c;
        else if (b === 'images') out.picView = c;
        else out.dkey = c;
    }
    return out;
}

/** Fail-closed confirmation dialog wrapper. */
export async function confirmDialog(html, opts = {}) {
    try {
        const c = typeof SillyTavern !== 'undefined' && SillyTavern.getContext ? SillyTavern.getContext() : null;
        if (c && typeof c.callGenericPopup === 'function') {
            return !!(await c.callGenericPopup(html, c.POPUP_TYPE.CONFIRM, '', Object.assign({ allowVerticalScrolling: true }, opts)));
        }
    } catch (e) { /* fail closed */ }
    return false;
}

/* ------------------------------------------------------------------ spoiler safety */
/** True when a cast entry is an unrevealed mystery with `hideFromMe` enabled. */
export function isHiddenMystery(c) {
    return !!(c && typeof c === 'object' && c.kind === 'mystery' && c.mystery && c.mystery.hideFromMe && !c.mystery.revealed);
}

/** Return deduplicated IDs from `ids` that refer to unrevealed `hideFromMe` mysteries. */
export function hiddenMysteryIds(m, ids) {
    const cast = m && m.cast && typeof m.cast === 'object' ? m.cast : null;
    if (!cast || !ids) return [];
    const list = Array.isArray(ids) ? ids : [ids];
    const out = [];
    for (const raw of list) {
        const id = String(raw || '').trim();
        if (id && !BAD_KEYS.has(id) && hasOwn(cast, id) && isHiddenMystery(cast[id]) && !out.includes(id)) out.push(id);
    }
    return out;
}

/** Return unrevealed `hideFromMe` mystery IDs linked to a plot arc (either direction). */
export function arcHiddenMysteryIds(m, arc) {
    if (!m || !arc) return [];
    const found = arcLinkedMysteries(m, arc).filter(isHiddenMystery).map(c => c.id).filter(Boolean);
    return [...new Set([...found, ...hiddenMysteryIds(m, arc.linkedMysteries || [])])];
}

/** Collect unrevealed `hideFromMe` mystery profiles and their secret text phrases. */
function hiddenMysteries(m) {
    const cast = m && m.cast && typeof m.cast === 'object' ? m.cast : null;
    if (!cast) return [];
    const out = [];
    for (const [id, c] of Object.entries(cast)) {
        if (!isHiddenMystery(c)) continue;
        const y = c.mystery;
        const phrases = [];
        for (const k of ['truth', 'motive', 'endgame', 'knows', 'nextHint']) {
            const v = String(y[k] || '').trim();
            if (v.length >= 3) phrases.push(v.toLowerCase());
        }
        if (Array.isArray(y.clues)) {
            for (const cl of y.clues) {
                const v = String((cl && typeof cl === 'object' ? (cl.text || cl.note) : cl) || '').trim();
                if (v.length >= 4) phrases.push(v.toLowerCase());
            }
        } else if (y.clues) {
            const full = String(y.clues).trim();
            if (full.length >= 3) phrases.push(full.toLowerCase());
            for (const part of full.split(/[;\n]+/)) {
                const v = part.trim();
                if (v.length >= 4 && v.toLowerCase() !== full.toLowerCase()) phrases.push(v.toLowerCase());
            }
        }
        for (const lg of Array.isArray(y.log) ? y.log : []) {
            const v = String((lg && lg.note) || '').trim();
            if (v.length >= 4) phrases.push(v.toLowerCase());
        }
        const aboutTerms = new Set();
        const addTerm = raw => {
            const t = String(raw || '').trim();
            if (t.length >= 2) aboutTerms.add(t);
        };
        const addCastRef = refId => {
            const rid = String(refId || '').trim();
            if (!rid) return;
            addTerm(rid);
            if (!BAD_KEYS.has(rid) && hasOwn(cast, rid) && cast[rid]) addTerm(cast[rid].name);
        };
        for (const cd of Array.isArray(y.candidates) ? y.candidates : []) {
            if (typeof cd === 'string') { addCastRef(cd); continue; }
            if (!cd || typeof cd !== 'object') continue;
            const v = String(cd.why || '').trim();
            if (v.length >= 4) phrases.push(v.toLowerCase());
            addCastRef(cd.id);
            addTerm(cd.name);
        }
        const linkedId = String(y.linkedTo || '').trim();
        const linked = linkedId && !BAD_KEYS.has(linkedId) && hasOwn(cast, linkedId) ? cast[linkedId] : null;
        const linkedName = linked ? String(linked.name || '').trim() : '';
        addTerm(linkedId);
        addTerm(linkedName);
        addCastRef(y.leaning);
        out.push({ key: id, id: c.id || id, name: String(c.name || id).trim(), phrases, linkedId, linkedName, aboutTerms: [...aboutTerms], c });
    }
    return out;
}

/**
 * True if `text` contains an unrevealed `hideFromMe` mystery secret phrase or
 * explicit mystery-to-alter-ego pairing. When `aboutId` (string or array of IDs)
 * includes a hidden mystery, also flags whole-word mentions of its `linkedTo`,
 * `leaning`, and `candidates` IDs/names.
 * Does NOT flag ordinary standalone mentions of the linked character in unrelated text.
 */
export function containsHiddenSpoiler(m, text, { aboutId = '', aboutIds = null, includeSecretNames = false } = {}) {
    const raw = String(text == null ? '' : text);
    if (!raw.trim() || !m || !m.cast) return false;
    const low = raw.toLowerCase();
    const aboutSet = new Set(
        (Array.isArray(aboutId) ? aboutId : aboutId ? [aboutId] : [])
            .concat(Array.isArray(aboutIds) ? aboutIds : [])
            .map(x => String(x || '').trim())
            .filter(Boolean),
    );
    const hms = hiddenMysteries(m);
    for (const hm of hms) {
        for (const p of hm.phrases) if (low.includes(p)) return true;
        if (aboutSet.size && (aboutSet.has(hm.id) || aboutSet.has(hm.key))) {
            for (const term of hm.aboutTerms) if (wordMatch(raw, term)) return true;
        }
    }
    if (hms.length || includeSecretNames) {
        const subset = Object.create(null);
        for (const hm of hms) {
            subset[hm.id] = hm.c.id ? hm.c : Object.assign({ id: hm.id }, hm.c);
            if (hm.linkedId && !BAD_KEYS.has(hm.linkedId) && hasOwn(m.cast, hm.linkedId)) subset[hm.linkedId] = m.cast[hm.linkedId];
        }
        // Replace angle brackets so detectSecretLeaks does not strip <think> or <filter="notes">
        // content that the Studio UI renders visibly via esc().
        const targetCast = includeSecretNames ? m.cast : subset;
        const flat = raw.replace(/[<>]/g, ' ');
        const untagged = raw.replace(/<\/?(?:think|filter)\b[^>]*>/gi, ' ').replace(/[<>]/g, ' ');
        const variants = untagged !== flat ? [flat, untagged] : [flat];
        for (const sample of variants) {
            const leaks = detectSecretLeaks(sample, targetCast, { isPublic: true });
            if (leaks.some(l => l.kind === 'mystery-link' || (includeSecretNames && l.kind === 'secret-name'))) return true;
        }
    }
    if (includeSecretNames) {
        for (const c of Object.values(m.cast)) {
            if (c && secretOf(c) && (isSecretName(c, raw) || containsSecretName(c, raw))) return true;
        }
    }
    return false;
}

/** Return a safe placeholder when `text` would spoil a `hideFromMe` mystery. */
export function redactForAuthor(m, text, opts = {}) {
    const raw = String(text == null ? '' : text);
    return containsHiddenSpoiler(m, raw, opts) ? '[Hidden — spoiler-safe mystery]' : raw;
}

function decodePercentRun(run) {
    try { return decodeURIComponent(run); } catch (_e) { /* fall through to byte-safe scan */ }
    let out = '';
    for (let p = 0; p < run.length;) {
        let decoded = false;
        for (let n = 4; n >= 1; n--) {
            const end = p + n * 3;
            if (end > run.length) continue;
            try {
                out += decodeURIComponent(run.slice(p, end));
                p = end;
                decoded = true;
                break;
            } catch (_e2) { /* try shorter UTF-8 sequence */ }
        }
        if (!decoded) {
            out += run.slice(p, p + 3);
            p += 3;
        }
    }
    return out;
}

/** Decode percent-encoded text safely (up to two passes), preserving bare `%` and invalid byte sequences. */
export function safeDecodeText(raw) {
    let cur = String(raw == null ? '' : raw);
    for (let i = 0; i < 2; i++) {
        if (!cur.includes('%')) break;
        const escaped = cur.replace(/%(?![0-9a-fA-F]{2})/g, '%25');
        const next = escaped.replace(/(?:%[0-9a-fA-F]{2})+/g, decodePercentRun);
        if (next === cur) break;
        cur = next;
    }
    return cur;
}

/**
 * True when `text` (raw, URL-decoded, or with `[_/\\+.:-]+` delimiters spaced)
 * contains an unrevealed `hideFromMe` mystery spoiler or (by default) secret name.
 */
export function containsPathSpoiler(m, text, opts = {}) {
    const raw = String(text == null ? '' : text);
    if (!raw.trim() || !m || !m.cast) return false;
    const o = Object.assign({ includeSecretNames: true }, opts && typeof opts === 'object' ? opts : {});
    if (containsHiddenSpoiler(m, raw, o)) return true;
    const dec = safeDecodeText(raw);
    if (dec !== raw && containsHiddenSpoiler(m, dec, o)) return true;
    const spaced = dec.replace(/[_/\\+.:-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (spaced && spaced !== dec && spaced !== raw && containsHiddenSpoiler(m, spaced, o)) return true;
    return false;
}

/** Redact a file path, filename, or error/reason string using URL-decoding and delimiter spacing. */
export function redactPathForAuthor(m, text, opts = {}) {
    const raw = String(text == null ? '' : text);
    return containsPathSpoiler(m, raw, opts) ? '[Hidden — spoiler-safe mystery]' : raw;
}

/** Warning banner shown when the active chat was loaded from its rolling backup. */
export function recoveredBackupBannerHtml(api, { showJump = true } = {}) {
    const M = api && api.state && api.state.memory;
    if (!M || !M.recoveredFromBackup) return '';
    const m = M.mem || null;
    const info = (M.recoveryInfo && typeof M.recoveryInfo === 'object') ? M.recoveryInfo : {};
    const bits = [];
    if (info.from) bits.push(redactPathForAuthor(m, String(info.from)));
    const atNum = Number(info.at);
    if (Number.isFinite(atNum) && atNum > 0) {
        try { bits.push(new Date(atNum).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'); } catch (_e) { /* ignore */ }
    }
    if (info.checksum) bits.push(`sha256 ${String(info.checksum).slice(0, 12)}`);
    if (info.reason) bits.push(redactPathForAuthor(m, String(info.reason)));
    return `<div class="phx-note phx-recovery-banner" role="status" data-recovered-banner>
      <div class="phx-row">
        <span style="flex:1">⚠ <b>Recovered from rolling backup.</b> <small>This chat’s phone memory was restored from its last-known-good backup snapshot. Review your data and export or save once everything looks right.${bits.length ? ` (${esc(bits.join(' · '))})` : ''}</small></span>
        ${showJump ? '<button type="button" class="menu_button phx-mini" data-jump="apps:images:storage">🗄 Storage &amp; Backup</button>' : ''}
      </div>
    </div>`;
}

/* ------------------------------------------------------------------ settings catalog */
const cat = (path, label, hub, sub, desc = '', tip = '', extra = {}) => Object.assign({ path, label, hub, sub, desc, tip }, extra);

export const SETTINGS_CATALOG = [
    // Phone AI & API
    cat('enabled', 'Enable Phone Sim', 'settings', 'api', 'Master switch for Phone Sim', 'Turns phone rendering, narrator injection, and AI calls on or off.'),
    cat('ai.enabled', 'Use the phone AI', 'settings', 'api', 'Enable separate phone AI calls', 'Controls whether Phone Sim makes AI calls to expand tags, reply, or automate.'),
    cat('ai.auto', 'Auto-expand new <phone> tags', 'settings', 'api', 'Run phone AI automatically on new <phone> tags', 'Separate from Pause all background AI. One expand call per new tag.'),
    cat('ai.pauseBackground', 'Pause all background AI', 'settings', 'api', 'Hold background automations, watcher, feeds, memories, outreach, and off-screen calls', 'Manual clicks and <phone> tag expansion remain independent. 0 background tokens while paused.'),
    cat('ai.source', 'API for phone calls', 'settings', 'api', 'Same as chat, Connection profile, or Custom OpenAI-compatible endpoint', 'Default endpoint inherited by Cost Center tiers.'),
    cat('ai.usePreset', 'Use profile sampler preset', 'settings', 'api', 'Apply the Connection Manager profile sampler preset'),
    cat('ai.customUrl', 'Custom endpoint URL', 'settings', 'api', 'OpenAI-compatible base URL (stored globally, never exported in chat memory)'),
    cat('ai.customModel', 'Custom model', 'settings', 'api', 'Model identifier for the custom phone AI endpoint'),
    cat('ai.customKey', 'Custom API key', 'settings', 'api', 'API key for the custom phone AI endpoint (stored globally)'),
    cat('ai.expansion', 'Expansion level', 'settings', 'api', 'Faithful, Light, or Rich phone tag expansion', 'Rich adds extra texts, calls, and app content and uses more output tokens.'),
    cat('ai.contextMessages', 'Story messages sent', 'settings', 'api', 'Recent story messages included in phone AI calls', 'Higher values give better continuity at higher input token cost.'),
    cat('ai.maxTokens', 'Max reply tokens', 'settings', 'api', 'Default output token ceiling for phone AI calls', 'Per-kind caps live in Cost Center → Calls & Caps.'),
    cat('ai.appTokens', 'Max tokens for building apps', 'apps', 'apps', 'Output token cap for creating or editing custom apps', 'Larger custom apps need more tokens; also editable in Phone AI & API.', { globalSub: 'api' }),
    cat('', 'Coding tier (Custom apps API)', 'settings', 'costs', 'Dedicated API tier, context caps, pricing, and 429 fallback for building and editing custom apps', 'Inherits Strong (then default Phone AI) when unset.', { costSub: 'routing', selector: '[data-cc-set="ai.tiers.coding.source"]' }),
    cat('apps.limits.maxTokensPerCall', 'Custom apps: max tokens per AI call', 'apps', 'apps', 'Default output token ceiling for PHX.ai.ask and PHX.reply calls', 'Each app can override this under its own AI & rate limits.', { globalSub: 'api' }),
    cat('apps.limits.maxPromptChars', 'Custom apps: max prompt chars', 'apps', 'apps', 'Default prompt character cap for in-app AI calls', 'Prevents oversized custom-app prompts.', { globalSub: 'api' }),
    cat('apps.limits.maxCallsPerTurn', 'Custom apps: max AI calls per turn', 'apps', 'apps', 'Default per-turn limit on runtime AI calls per custom app', '0 blocks runtime AI calls for the turn.', { globalSub: 'api' }),
    cat('apps.limits.cooldownSec', 'Custom apps: AI cooldown (seconds)', 'apps', 'apps', 'Minimum seconds between runtime AI calls from the same custom app', 'Helps prevent rapid-click or timer loops.', { globalSub: 'api' }),
    cat('apps.limits.requireUserGesture', 'Custom apps: require user gesture for AI', 'apps', 'apps', 'Block silent onload or timer-driven AI calls inside custom apps', 'Requires a recent click or tap inside the app before running AI.', { globalSub: 'api' }),
    cat('apps.limits.maxAutomations', 'Custom apps: max automations', 'apps', 'apps', 'Default cap on events and IF/THEN rules created by one custom app', '', { globalSub: 'api' }),
    cat('apps.limits.maxSubscriptions', 'Custom apps: max subscriptions', 'apps', 'apps', 'Default cap on recurring newsletters or subscriptions per custom app', '', { globalSub: 'api' }),
    cat('apps.limits.maxBookings', 'Custom apps: max bookings', 'apps', 'apps', 'Default cap on active scheduled bookings owned by one custom app', '0 blocks new bookings from custom apps.', { globalSub: 'api' }),
    cat('apps.limits.maxNotifyPerMin', 'Custom apps: max notifications per minute', 'apps', 'apps', 'Default rate limit on PHX.notify calls per custom app', '', { globalSub: 'api' }),
    cat('apps.limits.maxLoreEntries', 'Custom apps: max lore entries', 'apps', 'apps', 'Default cap on Lore Inbox drafts owned by one custom app', '', { globalSub: 'api' }),
    cat('apps.allowedFlags', 'Custom apps: allowed story flags', 'apps', 'apps', 'Comma-separated global story flags custom apps may read or write', 'Apps always have isolated app:<appId>:* flags; app: and fired: prefixes are reserved.', { globalSub: 'api' }),
    cat('ai.temperature', 'Temperature (custom)', 'settings', 'api', 'Sampling temperature for custom OpenAI-compatible endpoints'),
    cat('ai.replies', 'Contacts answer texts', 'settings', 'api', 'Contacts reply when you text from the phone', 'One phone AI call per sent message.'),
    cat('ai.calls', 'Contacts pick up calls', 'settings', 'api', 'Contacts can answer when you call them', 'One phone AI call per call turn.'),
    cat('ai.search', 'In-story browser search', 'settings', 'api', 'Browser searches return in-story results', 'One phone AI call per search.'),
    // Style & Narrator
    ...Object.entries(STYLE_DIALS).map(([k, d]) => cat(`style.${k}`, `Style: ${d.label}`, 'settings', 'style', d.options.map(o => o[1]).join(', '), d.options.map(o => o[2]).join(' '))),
    cat('style.inject', 'Send style guide to narrator', 'settings', 'style', 'Inject compact narrative style guidance into the narrator prompt'),
    cat('style.formats', 'POV line & hidden-note format', 'settings', 'style', 'Use the story prompt’s own POV/notes format, or give Phone Sim’s'),
    cat('style.strictPov', 'Strict POV firewall', 'settings', 'style', 'No head-hopping or off-POV leaks', 'Withholds other characters’ private texts, inner worlds, and narrator-only lore outside the active POV.'),
    cat('web.psychology', 'Psychology & beliefs mode', 'settings', 'style', 'Auto (follows style), Always on, or Off', 'Controls whether outer/inner persona and beliefs guide the narrator.'),
    cat('web.beliefs', 'Inject POV beliefs hint', 'settings', 'style', 'Include the active POV character’s beliefs and misunderstandings', 'Keeps mistaken beliefs alive when psychology is active. Small narrator prompt cost.'),
    cat('narrator.inject', 'Teach narrator the <phone> tag', 'settings', 'style', 'Inject the narrator direction block'),
    cat('narrator.recap', 'Recent texts recap', 'settings', 'style', 'Remind the narrator of recent texts and continuity notes'),
    cat('narrator.recapLines', 'Recap lines', 'settings', 'style', 'Number of recent text lines shown to the narrator'),
    cat('narrator.legacyTags', 'Render legacy v3 tags', 'settings', 'style', 'Also render [[PHONE:…]] and [[INTERNAL:…]] blocks'),
    cat('narrator.tiered', 'Tiered injection depths', 'settings', 'style', 'Split static rules, world/dynamics, and immediate updates across three depths', 'Keeps deeper prompt blocks cache-friendly.'),
    cat('narrator.depth', 'Immediate injection depth', 'settings', 'style', 'Chat depth for immediate phone updates'),
    cat('narrator.worldDepth', 'World / dynamics depth', 'settings', 'style', 'Chat depth for world, weather, canon, and relationship dynamics'),
    cat('narrator.staticDepth', 'Static rules depth', 'settings', 'style', 'Chat depth for stable narrator rules and style guide'),
    cat('narrator.groupBeat', 'Group chat beats in scene', 'settings', 'style', 'Periodically show latest lines of a present character’s group chat'),
    cat('narrator.groupBeatEvery', 'Group chat beat interval', 'settings', 'style', 'Show a group chat beat every N replies'),
    cat('narrator.groupBeatLines', 'Group chat beat lines', 'settings', 'style', 'Number of group chat lines shown per beat'),
    cat('narrator.direction', 'Narrator direction', 'settings', 'style', 'Editable system prompt teaching the narrator how to write <phone> tags'),
    cat('narrator.povHandoff.enabled', 'Narrative voice & POV handoff', 'settings', 'style', 'Inject active POV interiority and present characters’ external spoken voice and demeanor into the narrator prompt', 'Independent of Phone Comms voice handoff. 0 extra AI calls; 0 tokens when blank.', { globalSub: 'style' }),
    cat('narrator.povHandoff.tier', 'POV handoff: injection tier', 'settings', 'style', 'Choose Immediate (now), World / dynamics, or Static rules depth for the narrator voice handoff', 'Immediate keeps voice closest to the latest reply; deeper tiers favor prompt caching.', { globalSub: 'style' }),
    cat('narrator.povHandoff.maxTokens', 'POV handoff: narrator max tokens', 'settings', 'style', 'Token budget (80–1200) for the narrator voice and POV handoff block', 'Prioritizes the active POV first, then present characters in scene-rank order.', { globalSub: 'style' }),
    cat('narrator.povHandoff.phoneComms', 'Phone Comms voice handoff', 'settings', 'style', 'Add channel-aware Txt Voice, spoken voice, and demeanor guidance to phone AI comms calls', 'Works independently of the narrator handoff toggle. 0 extra AI calls; 0 tokens when blank.', { globalSub: 'style' }),
    cat('narrator.povHandoff.phoneCommsMaxTokens', 'Phone Comms voice: max tokens', 'settings', 'style', 'Token budget (60–900) for voice guidance added to each phone AI comms call', 'Avoids duplicating Txt Voice when already present in the cast sheet.', { globalSub: 'style' }),
    cat('narrator.povHandoff.autoDetectHeader', 'POV handoff: auto-detect POV headers', 'settings', 'style', 'Detect standalone **[POV Name]** or [POV: Name] shift headers when active POV is unlocked', 'Explicit <pov> marks still take priority. 0 tokens.', { globalSub: 'style' }),
    cat('narrator.povHandoff.includePov', 'POV handoff: include active POV', 'settings', 'style', 'Include the active POV character’s external and POV-only narrative fields in the narrator handoff', '', { globalSub: 'style' }),
    cat('narrator.povHandoff.includePresent', 'POV handoff: include present characters', 'settings', 'style', 'Include external-only spoken voice and demeanor for non-POV characters in the scene', 'Never sends POV-only interiority for non-POV characters.', { globalSub: 'style' }),
    cat('narrator.povHandoff.maxPresent', 'POV handoff: max present characters', 'settings', 'style', 'Maximum non-POV present characters (0–8) included in the narrator handoff', '0 disables present-character entries.', { globalSub: 'style' }),
    cat('narrator.povHandoff.includeUserAsPresent', 'POV handoff: include user persona when present', 'settings', 'style', 'Include your persona’s external spoken voice and demeanor when present under another active POV', '', { globalSub: 'style' }),
    cat('narrator.povHandoff.usePersonaFallback', 'POV handoff: Psychology fallback', 'settings', 'style', 'Fall back to Psychology Outer persona and Inner world when demeanor or POV internal world is blank', 'Narrator handoff only; off by default.', { globalSub: 'style' }),
    cat('narrator.povHandoff.phoneCommsInner', 'Phone Comms voice: private inner cues', 'settings', 'style', 'Include compact internal world, blind spots, self-image, and quirks on private phone comms calls', 'Never sent on public feeds, social posts, or forum replies.', { globalSub: 'style' }),
    cat('narrator.povHandoff.phoneCommsMaxChars', 'Phone Comms voice: max characters', 'settings', 'style', 'Maximum characters (1–10) receiving voice guidance in a single phone AI comms call', '', { globalSub: 'style' }),
    cat('story.countTexts', 'Texts & calls count as story', 'settings', 'style', 'Record texts and calls you make into the Story Queue'),
    cat('story.countMinor', 'Likes, shares & searches always count', 'settings', 'style', 'Otherwise recorded only when Act as character is on'),
    cat('story.queue', 'Story Queue hand-off', 'settings', 'style', 'Hand phone activity to the narrator before your next turn'),
    cat('story.holdOffScene', 'Hold off-scene queue items', 'settings', 'style', 'Wait until a participant is present in the scene before handing off'),
    cat('story.desStrict', 'Strict DES presence', 'settings', 'style', 'Only DES-listed, pinned, and POV characters count as present'),
    cat('story.notesMarks', 'Read hidden notes', 'settings', 'style', 'POV, day, time and date in <filter="notes"> drive the phone'),
    cat('story.queueStyle', 'Hand-off style', 'settings', 'style', 'Compact notes (no extra call) or Woven prose (one small AI call)', 'Woven prose spends one small phone AI call when the queue changes.'),
    cat('story.queueBudget', 'Hand-off budget', 'settings', 'style', 'Maximum Story Queue items handed off per turn'),
    cat('story.sceneWindow', 'Scene window', 'settings', 'style', 'Recent messages scanned to rank who is in the scene'),
    cat('story.sceneTopK', 'Characters ranked into context', 'settings', 'style', 'Top K scene characters kept in context'),
    cat('story.recapScope', 'Recap covers', 'settings', 'style', 'Scene characters only or all recent chats'),
    cat('story.badge', 'Show queue count on send badge', 'settings', 'style', 'Display pending Story Queue count on the send-bar phone badge'),
    // Weather & Start Date
    cat('weather.enabled', 'Weather app on every phone', 'settings', 'weather', 'Deterministic seasonal forecast with zero AI calls'),
    cat('weather.inject', 'Tell narrator the weather', 'settings', 'weather', 'Inject today’s weather and upcoming forecast'),
    cat('weather.every', 'Weather update interval', 'settings', 'weather', 'Update weather every N turns'),
    cat('weather.ahead', 'Forecast days ahead', 'settings', 'weather', 'Days ahead included in the narrator weather note'),
    cat('weather.units', 'Weather units', 'settings', 'weather', 'Celsius (°C) or Fahrenheit (°F)'),
    cat('weather.climate', 'Climate', 'settings', 'weather', 'Auto, temperate, coastal, continental, desert, tropical, or subarctic'),
    cat('weather.hemisphere', 'Hemisphere', 'settings', 'weather', 'Northern or Southern hemisphere for seasons, forecast, and season triggers', '', { globalSub: 'weather' }),
    cat('weather.multiDayStorms', 'Multi-day storms & monsoons', 'settings', 'weather', `Allow rain, storms, snow, and inclement weather to persist for up to ${MAX_STORM_STREAK} consecutive days`, `Off prevents back-to-back inclement days. On allows up to ${MAX_STORM_STREAK}-day storm or monsoon streaks with zero AI calls.`, { globalSub: 'weather' }),
    cat('weather.autoWeatherAlerts', 'Auto weather broadcast alerts', 'settings', 'weather', 'Automatically turn warning and extreme Weather advisories into zero-token broadcast alerts (off by default)', 'Strictly opt-in and idempotent. Manage or manually sync alerts in Plot → Immersion → Alerts.', { globalSub: 'weather' }),
    cat('weather.askStart', 'Ask for story start date', 'settings', 'weather', 'Prompt for MM-DD, 24 h time, and weekday when a chat has none'),
    cat('', 'Story start date', 'settings', 'weather', 'Set MM-DD, time, weekday, and year for this chat', '', { selector: '[data-ui="setstart"]' }),
    cat('', 'Pin / override weather days', 'settings', 'weather', 'Author-pin or override forecast days, areas, temperatures, notes, and advisories (0 tokens)', 'Pinned days survive forecast refreshes, climate changes, and DES updates. Open a chat to edit.', { globalSub: 'weather', selector: '[data-wx-pins]' }),
    cat('', 'Custom genre weather conditions', 'settings', 'weather', 'Add, edit, or remove up to 24 custom fantasy, sci-fi, or world weather conditions alongside 8 built-in genre conditions', 'Zero AI tokens. Open a chat to edit.', { globalSub: 'weather', selector: '[data-wx-custom]' }),
    // Display & Notifications
    cat('showLauncher', 'Show send-bar phone launcher', 'settings', 'display', 'Keep the 📱 launcher visible next to the Send button even when Story Queue is off'),
    cat('dateStamps', 'Date stamps between messages', 'settings', 'display', 'Story day and date, day only, date only, or off'),
    cat('phoneLook.textSize', 'Phone text size', 'settings', 'display', 'Scale factor for phone text (0.8 to 1.8; 1 = original)'),
    cat('phoneLook.frost', 'Bubble frost', 'settings', 'display', 'Opacity of frosted message bubbles (0 = clear glass, 0.9 = nearly solid)'),
    cat('phoneLook.externalFonts', 'Load external Google Fonts', 'settings', 'display', 'Load open-source external Google Fonts for phones, custom apps, and theme previews (on by default)', 'Turn off to switch to offline/local system fonts only.', { globalSub: 'display' }),
    cat('phoneLook.sounds', 'Phone UI sounds', 'settings', 'display', 'Play subtle synthesized Web Audio notification and tap tones (off by default)', 'Zero network requests or audio files; respects Do Not Disturb.', { globalSub: 'display' }),
    cat('phoneLook.popMode', 'Pop-out phone layout mode', 'settings', 'display', 'Floating window, compact minimal chrome, or docked side panel', '', { globalSub: 'display' }),
    cat('phoneLook.shortcut', 'Pop-out keyboard shortcut', 'settings', 'display', 'Global hotkey to toggle the pop-out phone (e.g. Alt+P or F9; blank = off)', 'Requires Ctrl, Alt, or Meta plus a key, or F1–F24.', { globalSub: 'display' }),
    cat('', 'Theme Studio', 'apps', 'themes', '4-tier phone themes (Global, card/group, chat, phone), era/genre packs, app skins, palette, fonts, terms, custom CSS, and live preview', 'Zero AI tokens for packs, manual edits, and live preview.', { globalSub: 'display', selector: '[data-theme-studio], [data-theme-studio-host]' }),
    cat('fx', 'Screen effects', 'settings', 'display', 'Rain, cracks, glitch, overlays, and buzz'),
    cat('inline', 'Inline phones in chat', 'settings', 'display', 'Show phones inside chat messages'),
    cat('showChip', 'Show card above each phone', 'settings', 'display', 'Display the compact 📱 summary chip above inline phones'),
    cat('autoPopout', 'Auto pop-out phone', 'settings', 'display', 'Pop the phone out on new phone events'),
    cat('liveReveal', 'Live delivery', 'settings', 'display', 'Newest texts arrive one by one'),
    cat('autoWeather', 'Narration weather FX', 'settings', 'display', 'Rain or snow in narration shows on the phone screen'),
    cat('autoHackFx', 'Unknown sender hack FX', 'settings', 'display', 'Unknown senders add the hacked screen effect'),
    cat('inlineLast', 'Inline phones in last N messages', 'settings', 'display', 'Limit how many recent messages render live inline iframes'),
    cat('phoneLinesVisible', 'Texts visible before Show earlier', 'settings', 'display', 'Initial message count shown in a phone thread'),
    cat('readReceipts', 'Read receipts', 'settings', 'display', 'Show read/delivered status on phone messages'),
    cat('historyLines', 'Prior history lines per thread', 'settings', 'display', 'How many earlier messages load behind Show earlier'),
    cat('flavorChats', 'Background chats in Messages', 'settings', 'display', 'Number of ambient background threads in Messages'),
    cat('fillerMode', 'Older chats on each phone', 'settings', 'display', 'AI-written per character, quick canned lines, or none', 'AI mode makes one phone AI call per phone when generating backlog.'),
    cat('defaultPov', 'Default phone (POV)', 'settings', 'display', 'Character id to open by default (blank = auto)'),
    cat('notifications.sharedRead', 'Shared read-state for public apps', 'settings', 'display', 'Reading a shared app on one phone clears its badge on all phones', 'Author UI only — never tells the AI an absent character read the post.'),
    cat('notifications.sharedApps.news', 'Shared read: News', 'settings', 'display', 'Sync News unread badge across all phones'),
    cat('notifications.sharedApps.forum', 'Shared read: Forum', 'settings', 'display', 'Sync Forum unread badge across all phones'),
    cat('notifications.sharedApps.weather', 'Shared read: Weather', 'settings', 'display', 'Sync Weather unread badge across all phones'),
    cat('notifications.sharedApps.social', 'Shared read: Social public posts', 'settings', 'display', 'Sync public Social unread badge across all phones'),
    cat('notifications.sharedApps.calendar', 'Shared read: Calendar', 'settings', 'display', 'Sync Calendar world-event unread badge across all phones'),
    cat('notifications.sharedApps.jobs', 'Shared read: Jobs', 'settings', 'display', 'Sync Jobs unread badge across all phones'),
    cat('', 'Reset home screen folders', 'settings', 'display', 'Restore the default home screen folder layout for this chat', '', { selector: '[data-ui="homereset"]' }),
    cat('', 'Custom pop-out actions', 'settings', 'display', 'Buttons under the pop-out phone (label | prompt)', '', { selector: '[data-ui="actions"]' }),
    cat('onboarding.newChatPrompt', 'Show new-chat setup on fresh chats', 'settings', 'display', 'Automatically offer the zero-token new-chat setup and same-card carry-over popup on brand-new, empty chats (applies to all chats)', 'Global-only setting; never stored in chat overrides. 0 AI tokens.', { globalSub: 'display' }),
    cat('', '🧭 First-time walkthrough', 'settings', 'display', 'Re-open the 6-step guided onboarding walkthrough for surfaces, API tiers, POV, fonts, integrations, and Studio features', 'Zero AI calls; edits global (all-chats) settings.', { globalSub: 'display', selector: '[data-ui="walkthrough"]' }),
    cat('', 'New-chat setup & carry-over', 'settings', 'display', 'Carry over settings, themes, opt-in apps, world, cast, apps, or rules from another chat on the same card, or set up this chat fresh', 'Zero AI calls; open a chat to run.', { globalSub: 'display', selector: '[data-ui="newchatsetup"]' }),
    // Integrations
    cat('integrations.bunnymo.enabled', 'BunnyMo / CarrotKernel', 'settings', 'integrations', 'Read <BunnymoTags> from chat and active lorebooks'),
    cat('integrations.bunnymo.autoAttach', 'BunnyMo: auto-attach tags', 'settings', 'integrations', 'Attach tags to matching profiles automatically'),
    cat('integrations.bunnymo.useInPrompts', 'BunnyMo: use in prompts', 'settings', 'integrations', 'Pass tags to the phone AI for voice, outreach, and fills'),
    cat('integrations.bunnymo.writeForNew', 'BunnyMo: write for new contacts', 'settings', 'integrations', 'Generate tags for newly generated contacts'),
    cat('integrations.tunnel.mode', 'TunnelVision keyword mode', 'settings', 'integrations', 'Skip lorebook keywords automatically, always, or never'),
    cat('integrations.tunnel.share', 'Reuse TunnelVision turn pass', 'settings', 'integrations', 'Memories and watcher only call the AI when TunnelVision found a lasting change'),
    cat('integrations.des.enabled', 'Doom’s Enhancement Suite (DES)', 'settings', 'integrations', 'Read the DES scene tracker'),
    cat('integrations.des.clock', 'DES: drive story clock', 'settings', 'integrations', 'Use DES time and date for the story clock'),
    cat('integrations.des.scene', 'DES: scene presence', 'settings', 'integrations', 'Characters listed by DES count as present'),
    cat('integrations.des.weather', 'DES: weather', 'settings', 'integrations', 'Feed DES weather into events, rules, and picture variants'),
    cat('integrations.des.location', 'DES: location', 'settings', 'integrations', 'Feed DES location into events and rules'),
    // Cast & NPCs
    cat('autoAcceptCast', 'Auto-accept new characters', 'cast', 'cast', 'Add newly detected characters without waiting in the Review Inbox', '', { globalSub: 'style' }),
    cat('npcs.promoteAfter', 'NPC promote threshold', 'cast', 'npcs', 'Suggest promoting an NPC after being named in N replies', '', { globalSub: 'style' }),
    cat('npcs.offscreenMax', 'Daily off-screen summary max people', 'plot', 'events', 'Maximum absent core characters summarized per story day', '', { globalSub: 'api' }),
    cat('npcs.offscreen', 'Daily off-screen summary mode', 'plot', 'events', 'Auto (Immersive), On, or Off — 1 short line per absent core character per day', 'Separate from live off-screen phone activity; skips anyone already covered that day.', { globalSub: 'api' }),
    // Automations, Shared Feeds & Off-screen Life
    cat('automations.combine', 'Combine due automations', 'plot', 'events', 'Automations due on the same message share one AI call', 'Saves prompt overhead; photo-sharing rules still run separately.', { globalSub: 'api' }),
    cat('automations.afterReply', 'Run heavy background jobs after reply', 'plot', 'events', 'Run off-screen life, memories, and shared feeds after the narrator reply arrives', '', { globalSub: 'api' }),
    cat('automations.combinedMax', 'Max tokens for a shared call', 'plot', 'events', '0 = sum of each due automation’s limit', '', { globalSub: 'api' }),
    cat('events.enabled', 'Enable events', 'plot', 'events', 'Let events fire before your turns', '', { globalSub: 'api' }),
    cat('events.perTurn', 'Events per turn', 'plot', 'events', 'Maximum events per turn', '', { globalSub: 'api' }),
    cat('events.perDay', 'Events per story day', 'plot', 'events', 'Maximum events per story day (0 = no cap)', '', { globalSub: 'api' }),
    cat('events.tokens', 'New events: token limit', 'plot', 'events', 'Default max reply tokens for new events', '', { globalSub: 'api' }),
    cat('events.mode', 'New events: mode', 'plot', 'events', 'Approve, Surprise me, or Suggest only', '', { globalSub: 'api' }),
    cat('events.chance', 'New events: chance %', 'plot', 'events', 'Default trigger roll chance', '', { globalSub: 'api' }),
    cat('events.chanceStep', 'New events: +% per miss', 'plot', 'events', 'Chance bonus added after each missed roll', '', { globalSub: 'api' }),
    cat('rules.enabled', 'Enable rules', 'plot', 'events', 'Let IF/THEN rules run before your turns', '', { globalSub: 'api' }),
    cat('rules.perTurn', 'Rules per turn', 'plot', 'events', 'Maximum rules per turn', '', { globalSub: 'api' }),
    cat('rules.tokens', 'Rule token limit', 'plot', 'events', 'Max reply tokens per AI rule', '', { globalSub: 'api' }),
    cat('rules.mode', 'Rules: ask first', 'plot', 'events', 'Run silently or ask before each rule', '', { globalSub: 'api' }),
    cat('outreach.enabled', 'Enable outreach', 'plot', 'events', 'Let profiles with outreach enabled message or post on their own', '', { globalSub: 'api' }),
    cat('outreach.perTurn', 'Outreach per turn', 'plot', 'events', 'Maximum outreach sends per turn', '', { globalSub: 'api' }),
    cat('outreach.tokens', 'Outreach token limit', 'plot', 'events', 'Default max reply tokens per outreach', '', { globalSub: 'api' }),
    cat('outreach.mode', 'Outreach: ask first', 'plot', 'events', 'Send silently or ask before each outreach', '', { globalSub: 'api' }),
    cat('outreach.contactsCount', 'Contact generator default count', 'plot', 'events', 'Default number of contacts to generate', '', { globalSub: 'api' }),
    cat('outreach.fillMessages', 'AI fill: story messages to read', 'plot', 'events', 'Messages read when filling a profile from the story', '', { globalSub: 'api' }),
    ...[['news', 'News'], ['forum', 'Forum'], ['social', 'Social'], ['calendar', 'Calendar'], ['jobs', 'Jobs']].map(([k, l]) =>
        cat(`feeds.schedule.${k}.mode`, `Shared feed: ${l}`, 'plot', 'events', `Schedule, interval, max tokens, and focus for the shared ${l} feed`, 'Runs off, once per story day, or every N messages.', { globalSub: 'api' })),
    cat('worldVoice.enabled', 'World voice (living world)', 'plot', 'events', 'Ambient public posts from the society around the story: news, forum, social, newsletters, faction channels, story apps', 'One background call per run, public knowledge only.', { globalSub: 'api' }),
    cat('offscreenLife.enabled', 'Live off-screen phone activity', 'plot', 'events', 'Absent characters send isolated texts, group replies, and posts', 'Separate from Daily off-screen summary. One background call per run.', { globalSub: 'api' }),
    cat('offscreenLife.every', 'Live off-screen: every N messages', 'plot', 'events', 'Interval between live off-screen phone runs', '', { globalSub: 'api' }),
    cat('offscreenLife.maxPeople', 'Live off-screen: people per run', 'plot', 'events', 'Maximum absent characters per run', '', { globalSub: 'api' }),
    cat('offscreenLife.minAbsent', 'Live off-screen: min messages away', 'plot', 'events', 'How long a character must be absent to qualify', '', { globalSub: 'api' }),
    cat('offscreenLife.tokens', 'Live off-screen: max tokens', 'plot', 'events', 'Output token cap for live off-screen phone activity', '', { globalSub: 'api' }),
    cat('offscreenLife.networks', 'Live off-screen: networks join in', 'plot', 'events', 'Allow NPCs and entities in their networks to participate', '', { globalSub: 'api' }),
    cat('offscreenLife.images', 'Live off-screen: allow a picture', 'plot', 'events', 'Allow off-screen activity to include a picture', '', { globalSub: 'api' }),
    // Continuity: Memories & Names/Secrets
    cat('memories.enabled', 'Write character memories', 'continuity', 'memories', 'Extract biased per-character lorebook memories of scenes they attended', 'Works for characters and NPCs even without a phone.', { globalSub: 'api' }),
    cat('memories.every', 'Memories: every N messages', 'continuity', 'memories', 'Interval between memory extraction runs', '', { globalSub: 'api' }),
    cat('memories.maxMessages', 'Memories: look-back window', 'continuity', 'memories', 'Maximum recent messages read per memory run', '', { globalSub: 'api' }),
    cat('memories.approve', 'Memories: ask me first', 'continuity', 'memories', 'Hold new memories in the Review Inbox before writing to the lorebook', '', { globalSub: 'api' }),
    cat('memories.perChar', 'Memories: isolated call per character', 'continuity', 'memories', 'One separate call per character to prevent cross-leaking inner worlds', 'Uses more tokens (one call per character in the scene).', { globalSub: 'api' }),
    cat('memories.timeFormat', 'Memories: timestamp format', 'continuity', 'memories', '24-hour (21:30) or 12-hour (9:30 PM) timestamps in memory entry titles', '', { globalSub: 'api' }),
    cat('names.tellReal', 'Tell AIs exact secret real names to avoid', 'continuity', 'names', 'Global secret-name rule across all characters', 'Off (recommended) keeps the real name out of prompts; On helps when a card or lorebook already prints it.', { globalSub: 'style' }),
    cat('names.leakToast', 'Secret-name leak warning toast', 'continuity', 'names', 'Warn with a toast if a secret name or mystery identity slips', '', { globalSub: 'style' }),
    cat('web.secrets', 'Inject safe secret guidance', 'continuity', 'names', 'Include non-spoiler secret briefs for characters in the scene', '', { globalSub: 'style' }),
    cat('web.rawSecrets', 'Send raw secrets & mystery truths', 'continuity', 'names', 'Higher leak risk; off sends only compiled non-spoiler safe briefs', 'Leave off to keep raw secrets, mystery truths, and locked-thread premises out of prompts.', { globalSub: 'style' }),
    // Pictures, Vision & Paths
    cat('images.enabled', 'Generate pictures', 'apps', 'images', 'Generate chat photos, social/news images, portraits, and wallpapers', '', { globalSub: 'api' }),
    cat('images.backend', 'Image generator backend', 'apps', 'images', 'SillyTavern Image Generation or custom OpenAI-compatible endpoint', '', { globalSub: 'api' }),
    cat('images.approval', 'Before generating pictures', 'apps', 'images', 'Ask, auto, or queue for manual generation', '', { globalSub: 'api' }),
    cat('images.customUrl', 'Image endpoint URL', 'apps', 'images', 'Custom OpenAI-compatible image endpoint URL', '', { globalSub: 'api' }),
    cat('images.customModel', 'Image model', 'apps', 'images', 'Custom image generation model', '', { globalSub: 'api' }),
    cat('images.customKey', 'Image API key', 'apps', 'images', 'Custom image endpoint API key (stored globally)', '', { globalSub: 'api' }),
    cat('images.size', 'Image size', 'apps', 'images', 'Image dimensions for custom endpoint', '', { globalSub: 'api' }),
    cat('images.perTurn', 'Pictures per turn', 'apps', 'images', 'Maximum generated pictures per turn', '', { globalSub: 'api' }),
    cat('images.perDay', 'Pictures per story day', 'apps', 'images', 'Maximum generated pictures per story day (0 = no cap)', '', { globalSub: 'api' }),
    cat('images.promptMode', 'Image prompts written by', 'apps', 'images', 'Phone AI or template', '', { globalSub: 'api' }),
    cat('images.style', 'Image style prompt', 'apps', 'images', 'Style text appended to every generated image prompt', '', { globalSub: 'api' }),
    cat('images.negative', 'Image negative prompt', 'apps', 'images', 'Negative prompt for image generation', '', { globalSub: 'api' }),
    cat('images.queue', 'Add new photos to Story Queue', 'apps', 'images', 'Also queue each generated photo for the narrator', '', { globalSub: 'api' }),
    ...IMAGE_USES.map(([v, l]) => cat(`images.uses.${v}`, `Generate: ${l}`, 'apps', 'images', 'Toggle automatic/on-request generation for this image use', '', { globalSub: 'api' })),
    cat('vision.enabled', 'Read pictures (vision)', 'apps', 'images', 'Send a small copy of each picture to a vision model when naming with AI', 'Costs one vision call per picture.', { globalSub: 'api' }),
    cat('vision.source', 'Picture reader source', 'apps', 'images', 'Custom endpoint, Connection profile, or ST Image Captioning', '', { globalSub: 'api' }),
    cat('vision.customUrl', 'Vision endpoint URL', 'apps', 'images', 'Custom OpenAI-compatible vision endpoint', '', { globalSub: 'api' }),
    cat('vision.customModel', 'Vision model', 'apps', 'images', 'Model used to read pictures', '', { globalSub: 'api' }),
    cat('vision.customKey', 'Vision API key', 'apps', 'images', 'API key for vision endpoint (stored globally)', '', { globalSub: 'api' }),
    cat('photos.offerToAI', 'Offer existing photos to phone AI', 'apps', 'images', 'Show a short list of your saved photos so the AI can reuse them', '', { globalSub: 'api' }),
    cat('photos.maxOffered', 'Max photos offered to AI', 'apps', 'images', 'Cap how many existing photos are listed in each phone AI prompt', 'Lower values trim input tokens.', { globalSub: 'api' }),
    cat('photos.autoScan', 'Auto-scan pictures on chat open', 'apps', 'images', 'Automatically scan user/images and cards when opening a chat', '', { globalSub: 'api' }),
    cat('photos.scope', 'New camera-roll photo scope', 'apps', 'images', 'Save new uploads to this chat only or the shared library', '', { globalSub: 'api' }),
    cat('photos.eventScope', 'New event photo scope', 'apps', 'images', 'Save new event photos to this chat only or the shared library', '', { globalSub: 'api' }),
    cat('photos.rollLibrary', 'Photos app shows saved pictures', 'apps', 'images', 'Include each character’s saved folder photos in their Photos app', '', { globalSub: 'api' }),
    cat('photos.callbacks.enabled', 'Photo-bank callbacks (throwbacks)', 'apps', 'images', 'Occasionally offer eligible saved or shared photos via [CALLBACK:…] with zero extra AI calls', '0 tokens when the roll misses; never triggers image generation.', { globalSub: 'api' }),
    cat('photos.callbacks.groupChance', 'Photo callbacks: group chat chance', 'apps', 'images', 'Probability (0–1) of offering throwback photo candidates in group chats', '', { globalSub: 'api' }),
    cat('photos.callbacks.dmChance', 'Photo callbacks: DM chance', 'apps', 'images', 'Probability (0–1) of offering throwback photo candidates in DMs and outreach', '', { globalSub: 'api' }),
    cat('photos.callbacks.socialChance', 'Photo callbacks: Social feed chance', 'apps', 'images', 'Probability (0–1) of offering public-only throwback photos on Social refreshes', '', { globalSub: 'api' }),
    cat('photos.callbacks.cooldownTurns', 'Photo callbacks: cooldown turns', 'apps', 'images', 'Minimum turns (0–50) before reusing a photo or surface after an emitted callback', '', { globalSub: 'api' }),
    cat('photos.callbacks.maxPicks', 'Photo callbacks: max candidates', 'apps', 'images', 'Maximum compact candidate lines (1–3) injected when a callback roll hits', '', { globalSub: 'api' }),
    cat('photos.callbacks.includeShared', 'Photo callbacks: include shared photos', 'apps', 'images', 'Include photos shared with or held by the sender, not only owned photos', '', { globalSub: 'api' }),
    cat('photos.callbacks.includeMemes', 'Photo callbacks: include memes', 'apps', 'images', 'Allow meme and reaction images in photo-bank callbacks', '', { globalSub: 'api' }),
    cat('photos.callbacks.minAgeTurns', 'Photo callbacks: minimum age (turns)', 'apps', 'images', 'Skip photos sent more recently than this many turns (0–50)', '', { globalSub: 'api' }),
    cat('photos.callbacks.allowUnusedBank', 'Photo callbacks: allow unused bank photos', 'apps', 'images', 'Include eligible saved bank photos not yet sent in a thread', '', { globalSub: 'api' }),
    cat('photos.callbacks.badge', 'Photo callbacks: Throwback badge', 'apps', 'images', 'Show a subtle ↩ Throwback chip on rendered callback photos and Social posts', '', { globalSub: 'api' }),
    cat('', 'Preview photo callback candidates', 'apps', 'images', 'Read-only, zero-AI-call preview of eligible photo-bank callback candidates by sender and mode', 'Never mutates memory or records cooldowns.', { globalSub: 'api', selector: '[data-cb-preview-box]' }),
    cat('imgBase', 'Image base URL & fallback paths', 'apps', 'images', 'Custom base URL and fallback file paths under user/images/', '', { globalSub: 'api' }),
    cat('', 'Storage Health & Safe Migrate', 'apps', 'images', 'Audit duplicates, orphans, broken refs, legacy folders, manifest drift, rebuild index from disk, and rolling backup recovery', 'Dry-run preview before applying; SHA-256 write-verified before delete.', { picView: 'storage', selector: '[data-sh="audit"]' }),
    cat('', 'Export pictures as nested ZIP', 'apps', 'images', 'Download chat or library pictures organized by virtual folder tree with optional manifest.json', 'Zero-dependency store-only ZIP archive.', { selector: '[data-mi="exportzip"]' }),
    cat('', '✨ Story Setup Wizard', 'overview', 'inbox', 'Non-blocking 5-step guided setup for start date, style, API-mix preset, world, cast, social, and apps', 'Zero AI calls until you click Propose.', { globalSub: 'weather', selector: '[data-storysetup]' }),
    cat('', 'API-mix & Budget presets', 'settings', 'costs', 'Free / Low-Context, Hybrid, and Full Quality presets with optional per-tier Connection Manager profiles, preview, and undo', 'Zero AI tokens; preserves API keys and custom URLs.', { costSub: 'routing', selector: '[data-apimix-panel]' }),
    cat('', 'Hotlines & secret plot numbers', 'plot', 'hotlines', 'Dialable in-world phone numbers, zero-token scripted hotlines, secret or unlisted plot numbers, story flags, and linked events', 'Dialing a hotline uses 0 tokens unless a linked AI event fires. Pair with phone → dial triggers.', { selector: '[data-hotlines-panel]' }),
    cat('', 'Opt-in built-in apps', 'apps', 'apps', 'Toggle Wallet, Maps, Voice Memos, Music, and Clock per card, chat, or phone with optional AI fill (Clock is 0-token)', 'All 5 start off with a zero-token core; precedence is phone > chat > card > default. Card scope is also available without an open chat.', { globalSub: 'api', app: '__optin', selector: '[data-optin-apps-panel]' }),
    cat('', 'Snooping & borrowed-phone mode', 'plot', 'immersion', 'View another character’s phone with leave-trace toggle, author lock bypass, per-app locks, passcode hint, and audit log', 'Zero AI calls; sending and mutating apps stay blocked while snooping.', { immSub: 'snoop', selector: '[data-imm-pane="snoop"]' }),
    cat('', 'Burner lines & alt-accounts', 'plot', 'immersion', 'Dual-SIM numbers, aliases, and alt handles linked safely to mysteries or secret names with hide-from-me masking', 'Outgoing burner sends omit the real owner ID.', { immSub: 'burners', selector: '[data-imm-pane="burners"]' }),
    cat('', 'Emergency & broadcast alerts', 'plot', 'immersion', 'Send and manage WEA, curfew, storm, decree, lockdown, and amber alerts, and sync severe weather advisories', 'Zero AI calls; supports lock-screen, pinned, and targeted alerts.', { immSub: 'alerts', selector: '[data-imm-pane="alerts"]' }),
    cat('', 'Clues & evidence tray', 'plot', 'immersion', 'Filter, add, edit, resolve, and link pinned clues and evidence to Plot Arcs without exposing hidden premises', 'Supports POV and author-only scopes plus hide-from-me masking.', { immSub: 'clues', selector: '[data-imm-pane="clues"]' }),
    cat('', 'Start next book / Series carry-forward', 'settings', 'library', 'Export, inspect, and import multi-book series snapshots with cast UIDs, world, themes, lore map, arcs, apps, and library media', 'Strips API keys and resets message indices; Undo is available on import.', { globalSub: 'library', selector: '[data-series-card]' }),
];

/* ------------------------------------------------------------------ Quick Search */
function scoreMatch(tokens, primary, secondary) {
    const p = String(primary || '').toLowerCase();
    const s = String(secondary || '').toLowerCase();
    const all = p + ' ' + s;
    for (const tk of tokens) if (!all.includes(tk)) return 0;
    let sc = 1;
    const joined = tokens.join(' ');
    if (p === joined) sc += 100;
    else if (p.startsWith(joined)) sc += 50;
    else if (p.includes(joined)) sc += 25;
    for (const tk of tokens) if (p.includes(tk)) sc += 8;
    return sc;
}

/**
 * Spoiler-safe Studio Quick Search across settings (incl. tooltip text & data-s path),
 * hubs/sub-tabs, characters, plot arcs, automations, apps, and photos.
 * Never indexes or reveals `mystery.linkedTo`/`truth`/`motive`/`endgame`/`knows`,
 * `secret.names`, `persona.secrets`, `arc.premise`, or `lockedThreads[*].premise`.
 */
export function searchStudio(query, api, { hasChat = null, limit = 24 } = {}) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean).slice(0, 8);
    if (!tokens.length) return [];
    const m = api && api.state && api.state.memory ? api.state.memory.mem : null;
    const chatOn = hasChat == null ? !!m : !!(hasChat && m);
    const hits = [];
    const push = (sc, item) => { if (sc > 0) hits.push(Object.assign({ score: sc }, item)); };

    // 1. Hubs & sub-tabs
    for (const h of STUDIO_HUBS) {
        if (!chatOn && h.chatOnly) continue;
        for (const sb of h.subs) {
            push(scoreMatch(tokens, sb.label, `${h.label} ${h.id} ${sb.id}`), {
                kind: 'tab', icon: '🧭', label: sb.label, meta: h.short,
                hub: h.id, sub: sb.id,
            });
        }
    }

    // 2. Settings catalog (label, desc, tooltip text, data-s path)
    for (const it of SETTINGS_CATALOG) {
        let hub = it.hub, sub = it.sub;
        if (!chatOn && hub !== 'settings') {
            if (!it.globalSub) continue;
            hub = 'settings'; sub = it.globalSub;
        }
        const sc = scoreMatch(tokens, it.label, `${it.path} ${it.desc} ${it.tip}`);
        if (sc > 0) {
            const h = HUB_BY_ID[hub];
            const sb = h && h.subs.find(x => x.id === sub);
            push(sc + 2, Object.assign({
                kind: 'setting', icon: '⚙', label: it.label,
                meta: `${sb ? sb.label : sub}${it.path ? ' · ' + it.path : ''}`,
                hub, sub, path: it.path || '', selector: it.selector || (it.path ? `[data-s="${it.path}"]` : ''),
            }, it.costSub ? { costSub: it.costSub } : {}, it.immSub ? { immSub: it.immSub } : {}, it.picView ? { picView: it.picView } : {}, it.app ? { app: it.app } : {}));
        }
    }

    if (chatOn && m) {
        const hasSpoil = (txt, aboutId = '') => !!txt && containsHiddenSpoiler(m, txt, { aboutId, includeSecretNames: true });
        // 3. Characters (strictly public fields only; never secret.names, mystery secrets, bio, or persona)
        for (const [id, c] of Object.entries(m.cast || {})) {
            if (!c || typeof c !== 'object' || BAD_KEYS.has(id)) continue;
            const cid = String(c.id || id);
            const hid = isHiddenMystery(c);
            const about = hid ? cid : '';
            const safeCid = hasSpoil(cid, about) ? '' : cid;
            const rawName = c.name ? String(c.name) : '';
            const safeName = (rawName && !hasSpoil(rawName, about)) ? rawName : (!rawName ? safeCid : '');
            const dispName = safeName || safeCid;
            if (!dispName) continue;
            const safeHandle = c.handle && !hasSpoil(c.handle, about) ? String(c.handle) : '';
            const pubAliases = hid ? [] : (Array.isArray(c.aliases) ? c.aliases : [])
                .filter(a => a && !isSecretName(c, a) && !containsSecretName(c, a) && !hasSpoil(a));
            const safeRole = !hid && c.role && !hasSpoil(c.role) ? String(c.role) : '';
            const safePubBio = !hid && c.publicBio && !hasSpoil(c.publicBio) ? String(c.publicBio) : '';
            const sc = scoreMatch(tokens, dispName, `${safeCid} ${safeHandle} ${pubAliases.join(' ')} ${safeRole} ${safePubBio}`);
            if (sc > 0) {
                push(sc + 4, {
                    kind: 'character', icon: c.kind === 'entity' ? '🏢' : c.kind === 'mystery' ? '🎭' : c.kind === 'npc' ? '🧍' : '👤',
                    label: dispName, meta: `Character${safeRole ? ' · ' + safeRole : ''}`,
                    hub: 'cast', sub: 'cast', charId: cid,
                });
            }
        }

        // 4. Plot arcs (name, id, status, stage names ONLY — never premise, revealBrief, or stage notes)
        for (const arc of Array.isArray(m.quests) ? m.quests : []) {
            if (!arc || typeof arc !== 'object') continue;
            const arcAbout = arcHiddenMysteryIds(m, arc);
            const name = String(arc.name || arc.id || '');
            if (!name || hasSpoil(name, arcAbout)) continue;
            const safeId = arc.id && !hasSpoil(arc.id, arcAbout) ? String(arc.id) : '';
            const stageNames = (Array.isArray(arc.stages) ? arc.stages : [])
                .map(st => String((st && st.name) || ''))
                .filter(n => n && !hasSpoil(n, arcAbout))
                .join(' ');
            const sc = scoreMatch(tokens, name, `${safeId} ${arc.status || ''} ${stageNames}`);
            if (sc > 0) {
                push(sc + 3, {
                    kind: 'arc', icon: '🧩', label: name, meta: `Plot arc${arc.status ? ' · ' + arc.status : ''}`,
                    hub: 'plot', sub: 'quests', arcSub: 'arcs', questId: arc.id,
                });
            }
        }

        // 5. Automations (events, rules, cadences, outreach)
        for (const ev of Array.isArray(m.events) ? m.events : []) {
            if (!ev || typeof ev !== 'object') continue;
            const evAbout = hiddenMysteryIds(m, ev.targets || []);
            const name = String(ev.name || ev.id || '');
            if (!name || hasSpoil(name, evAbout)) continue;
            const safeId = ev.id && !hasSpoil(ev.id, evAbout) ? String(ev.id) : '';
            const sc = scoreMatch(tokens, name, `${safeId} ${ev.type || ''} event`);
            if (sc > 0) push(sc + 2, { kind: 'automation', icon: '📣', label: name, meta: `Event · ${ev.enabled ? 'on' : 'off'}`, hub: 'plot', sub: 'events', event: ev.id });
        }
        for (const r of Array.isArray(m.rules) ? m.rules : []) {
            if (!r || typeof r !== 'object') continue;
            const rAbout = r.scope && r.scope.kind === 'profile' ? hiddenMysteryIds(m, r.scope.id) : [];
            const name = String(r.name || r.id || '');
            if (!name || hasSpoil(name, rAbout)) continue;
            const safeId = r.id && !hasSpoil(r.id, rAbout) ? String(r.id) : '';
            const act = (r.then && r.then.action) || '';
            const sc = scoreMatch(tokens, name, `${safeId} ${act} rule`);
            if (sc > 0) push(sc + 2, { kind: 'automation', icon: '⚡', label: name, meta: `Rule · ${r.enabled ? 'on' : 'off'}`, hub: 'plot', sub: 'events', event: 'rule:' + r.id });
        }
        for (const cd of Array.isArray(m.appCadence) ? m.appCadence : []) {
            if (!cd || typeof cd !== 'object') continue;
            const isSub = isSubscriptionCadence(cd);
            const cdAbout = hiddenMysteryIds(m, [cd.target, cd.owner, cd.who]);
            const space = String(cd.space || 'app');
            const who = cd.who && cd.who !== 'ai' ? String(cd.who) : '';
            if (isSub && cdAbout.length) continue;
            if (hasSpoil(space, cdAbout) || (who && hasSpoil(who, cdAbout))) continue;
            const label = isSub ? String(cd.name || cd.label || space) : `${space}${who ? ' · ' + who : ''}`;
            if (hasSpoil(label, cdAbout)) continue;
            const safeId = cd.id && !hasSpoil(cd.id, cdAbout) ? String(cd.id) : '';
            const srcApp = appSourceIdOf(cd) || '';
            const safeApp = srcApp && !hasSpoil(srcApp, cdAbout) ? srcApp : '';
            const on = !!cd.enabled && !cd.paused;
            const sc = scoreMatch(tokens, label, `${safeId} ${safeApp} ${isSub ? 'newsletter subscription' : ''} cadence app activity`);
            if (sc > 0) push(sc + 1, { kind: 'automation', icon: isSub ? '📬' : '🔁', label, meta: `${isSub ? 'Newsletter' : 'App activity'} · ${on ? 'on' : cd.paused ? 'paused' : 'off'}`, hub: 'plot', sub: 'events', event: '__cadence' });
        }
        for (const [id, c] of Object.entries(m.cast || {})) {
            if (!c || typeof c !== 'object' || BAD_KEYS.has(id) || !c.outreach) continue;
            const cid = String(c.id || id);
            const about = isHiddenMystery(c) ? cid : '';
            const safeCid = hasSpoil(cid, about) ? '' : cid;
            const safeName = c.name && !hasSpoil(c.name, about) ? String(c.name) : '';
            const dispName = safeName || safeCid;
            if (!dispName) continue;
            const label = `${dispName} outreach`;
            const sc = scoreMatch(tokens, label, `outreach ${safeCid} ${(c.outreach.channels || []).join(' ')}`);
            if (sc > 0) push(sc + 1, { kind: 'automation', icon: '📤', label, meta: `Outreach · ${c.outreach.enabled ? 'on' : 'off'}`, hub: 'plot', sub: 'events', event: 'outreach:' + cid });
        }

        // 6. Apps
        push(scoreMatch(tokens, 'Home & Look', 'home screen names & icons app skins rename theme theme studio'), {
            kind: 'app', icon: '🏠', label: 'Home & Look', meta: 'Apps', hub: 'apps', sub: 'apps', app: '__home',
        });
        push(scoreMatch(tokens, 'World Design Brief', 'palette motif fonts tokens aesthetic texture theme apps'), {
            kind: 'app', icon: '🎨', label: 'World Design Brief', meta: 'Apps', hub: 'apps', sub: 'apps', app: '__design',
        });
        if (typeof api.appProfiles === 'function') {
            let apps = []; try { apps = api.appProfiles() || []; } catch (e) { apps = []; }
            for (const a of apps) {
                if (!a) continue;
                const label = String(a.label || a.id || '');
                if (!label || hasSpoil(label)) continue;
                const safeId = a.id && !hasSpoil(a.id) ? String(a.id) : '';
                const safeAbout = a.about && !hasSpoil(a.about) ? String(a.about) : '';
                const sc = scoreMatch(tokens, label, `${safeId} ${safeAbout} ${a.kind || ''} app`);
                if (sc > 0) push(sc + 2, { kind: 'app', icon: a.icon || '📲', label, meta: `App · ${a.source || a.kind || ''}`, hub: 'apps', sub: 'apps', app: a.id });
            }
        }

        // 7. Photos (non-hidden, in-chat, non-ignored, non-dup, non-sprite, spoiler-checked; never indexes narrativeNote)
        const mediaLib = api.state && api.state.media;
        const mediaItems = (mediaLib && Array.isArray(mediaLib.items)) ? mediaLib.items : [];
        const aliasesByTarget = new Map();
        const storeAliases = mediaLib && mediaLib.store && mediaLib.store.aliases && typeof mediaLib.store.aliases === 'object' ? mediaLib.store.aliases : null;
        if (storeAliases) {
            for (const [ak, av] of Object.entries(storeAliases)) {
                if (typeof ak !== 'string' || !ak || typeof av !== 'string' || !av || BAD_KEYS.has(ak) || BAD_KEYS.has(av)) continue;
                const list = aliasesByTarget.get(av) || [];
                list.push(ak);
                aliasesByTarget.set(av, list);
                const avl = av.toLowerCase();
                if (avl !== av) {
                    const llist = aliasesByTarget.get(avl) || [];
                    llist.push(ak);
                    aliasesByTarget.set(avl, llist);
                }
            }
        }
        const hasPhotoSpoil = (txt, aboutId = '') => containsPathSpoiler(m, txt, { aboutId, includeSecretNames: true });
        for (const it of mediaItems) {
            if (!it || it.hidden || it.notHere || it.circuit === 'other' || it.ignore || it.dupOf || it.src === 'sprite' || it.kind === 'ignore' || it.role === 'ignore' || it.role === 'hidden') continue;
            const ownerId = resolveAssetOwner(it, m);
            const ownerCheckIds = ownerId ? [ownerId] : [it.ownerUid, it.owner].map(r => (r ? (resolveCharRef(m, r) || String(r)) : '')).filter(Boolean);
            if (ownerCheckIds.some(oid => oid && !BAD_KEYS.has(oid) && hasOwn(m.cast || {}, oid) && isHiddenMystery(m.cast[oid]))) continue;
            const subjIds = resolveAssetSubjects(it, m);
            if (subjIds.some(sid => sid && !BAD_KEYS.has(sid) && hasOwn(m.cast || {}, sid) && isHiddenMystery(m.cast[sid]))) continue;
            const ps = getPhotoState(m, it);
            const holders = Array.isArray(ps && ps.holders) ? ps.holders : (Array.isArray(it.holders) ? it.holders : []);
            const never = Array.isArray(ps && ps.never) ? ps.never : (Array.isArray(it.never) ? it.never : []);
            const holderRefs = [];
            for (const h of holders) {
                if (h && typeof h === 'object') { if (h.uid) holderRefs.push(h.uid); if (h.id) holderRefs.push(h.id); }
                else if (h) holderRefs.push(h);
            }
            const extraRefs = [
                ...holderRefs,
                ...never,
                ...(Array.isArray(it.triggerTargets) ? it.triggerTargets : []),
                it.onViewed && it.onViewed.knowsAbout,
            ].map(r => (r ? (resolveCharRef(m, r) || String(r)) : '')).filter(Boolean);
            const arc = it.arcId && Array.isArray(m.quests) ? m.quests.find(q => q && q.id === it.arcId) : null;
            const about = [...new Set([...hiddenMysteryIds(m, [...ownerCheckIds, ...subjIds, ...extraRefs]), ...(arc ? arcHiddenMysteryIds(m, arc) : [])])];
            const desc = String(it.desc || it.id || it.assetId || it.file || '');
            const file = String(it.file || '');
            const combined = `${desc} ${it.id || ''} ${file}`;
            if (hasPhotoSpoil(combined, about)) continue;
            const safeAssetId = it.assetId && !hasPhotoSpoil(it.assetId, about) ? String(it.assetId) : '';
            const idStr = typeof it.id === 'string' ? it.id : '';
            const idLow = idStr.toLowerCase();
            const rawAliases = [
                ...(Array.isArray(it.aliases) ? it.aliases : []),
                ...(it.assetId && aliasesByTarget.get(it.assetId) ? aliasesByTarget.get(it.assetId) : []),
                ...(it.key && aliasesByTarget.get(it.key) ? aliasesByTarget.get(it.key) : []),
                ...(idStr && aliasesByTarget.get(idStr) ? aliasesByTarget.get(idStr) : []),
                ...(idLow && idLow !== idStr && aliasesByTarget.get(idLow) ? aliasesByTarget.get(idLow) : []),
            ];
            const safeAliases = [...new Set(rawAliases.map(a => String(a || '').trim()).filter(a => a && !hasPhotoSpoil(a, about)))];
            const sc = scoreMatch(tokens, desc, `${it.id || ''} ${safeAssetId} ${safeAliases.join(' ')} ${it.kind || ''} ${file} photo picture`);
            if (sc > 0) push(sc, { kind: 'photo', icon: '🖼', label: desc.slice(0, 60), meta: `Picture · ${it.kind || 'photo'}${safeAssetId ? ' · ' + safeAssetId : ''}`, hub: 'apps', sub: 'images', photo: it.key || it.assetId || it.id });
        }
    }

    hits.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
    return hits.slice(0, Math.max(1, Number(limit) || 24));
}

/** Expand every ancestor `<details>` around `el`, persist into `openMap`, highlight, and focus. */
export function revealSearchTarget(root, hit, openMap = null) {
    if (!root || !hit || typeof root.querySelector !== 'function') return null;
    let el = null;
    if (hit.path) {
        el = Array.from(root.querySelectorAll('[data-s]')).find(n => n.dataset && n.dataset.s === hit.path) || null;
    }
    if (!el && hit.selector) {
        try { el = root.querySelector(hit.selector); } catch (e) { el = null; }
    }
    if (!el && hit.dkey) {
        el = Array.from(root.querySelectorAll('details[data-dkey]')).find(n => n.dataset && n.dataset.dkey === hit.dkey) || null;
        if (el) el.open = true;
    }
    if (!el) return null;
    const openAncestors = node => {
        let cur = node;
        while (cur && cur !== root) {
            if (String(cur.tagName || '').toUpperCase() === 'DETAILS') {
                cur.open = true;
                const k = cur.dataset && (cur.dataset.dkey || cur.dataset.key);
                if (k && openMap) {
                    if (openMap instanceof Map) openMap.set(k, true);
                    else if (!BAD_KEYS.has(k)) openMap[k] = true;
                }
            }
            cur = cur.parentElement || cur.parentNode;
        }
    };
    openAncestors(el);
    let target = el;
    let hintText = '';
    let scan = el;
    while (scan && scan !== root) {
        const cl = scan.classList;
        const isSrc = !!(cl && cl.contains('phx-src'));
        const isVsrc = !!(cl && cl.contains('phx-vsrc'));
        if ((isSrc || isVsrc) && ((scan.style && scan.style.display === 'none') || scan.hidden)) {
            const srcPath = isVsrc ? 'vision.source' : 'ai.source';
            const srcEl = Array.from(root.querySelectorAll('[data-s]')).find(n => n.dataset && n.dataset.s === srcPath) || null;
            if (srcEl) {
                const modeMap = { main: 'Same as chat', profile: 'Connection profile', custom: 'Custom OpenAI-compatible endpoint', st: 'SillyTavern Image Captioning' };
                const clsStr = typeof scan.className === 'string' ? scan.className : '';
                const mm = new RegExp(`\\bphx-${isVsrc ? 'vsrc' : 'src'}-([a-z0-9_-]+)\\b`).exec(clsStr);
                const modeKey = mm ? mm[1] : '';
                const modeLabel = (modeKey && hasOwn(modeMap, modeKey) ? modeMap[modeKey] : modeKey) || 'the matching source';
                hintText = `Switch ${isVsrc ? 'Picture reader' : 'API for phone calls'} to “${modeLabel}” to edit ${hit.label || hit.path || 'this setting'}.`;
                target = srcEl;
                openAncestors(srcEl);
            }
            break;
        }
        scan = scan.parentElement || scan.parentNode;
    }
    if (target === el && el.dataset && el.dataset.newchatBtn !== undefined && (el.hidden || (el.style && el.style.display === 'none'))) {
        const isVis = n => !!(n && !n.hidden && !(n.style && n.style.display === 'none'));
        const card = typeof el.closest === 'function' ? el.closest('[data-ob-settings]') : null;
        const hint = (card && typeof card.querySelector === 'function' ? card.querySelector('[data-newchat-hint]') : null)
            || root.querySelector('[data-newchat-hint]');
        const alt = isVis(hint) ? hint : (isVis(card) ? card : null);
        if (alt) {
            target = alt;
            openAncestors(alt);
        }
    }
    const box = (typeof target.closest === 'function' && (target.closest('.phx-fld, .phx-chk') || target.closest('label'))) || target;
    let hintEl = null;
    if (hintText) {
        const doc = root.ownerDocument || (typeof document !== 'undefined' ? document : null);
        if (box && typeof box.querySelectorAll === 'function') {
            box.querySelectorAll('[data-reveal-hint]').forEach(n => { if (typeof n.remove === 'function') n.remove(); });
        }
        if (doc && typeof doc.createElement === 'function' && box && box !== target && typeof box.appendChild === 'function') {
            hintEl = doc.createElement('small');
            hintEl.className = 'phx-warn';
            if (hintEl.dataset) hintEl.dataset.revealHint = '1';
            hintEl.textContent = hintText;
            box.appendChild(hintEl);
        }
        if (typeof toastr !== 'undefined' && toastr && typeof toastr.info === 'function') {
            try { toastr.info(hintText, 'Phone Sim', { escapeHtml: true }); } catch (e) { /* */ }
        }
    }
    if (box.classList) {
        box.classList.add('phx-hl-flash');
        const tm = setTimeout(() => {
            try { box.classList.remove('phx-hl-flash'); } catch (e) { /* */ }
            if (hintEl && typeof hintEl.remove === 'function') { try { hintEl.remove(); } catch (e) { /* */ } }
        }, 2200);
        if (tm && typeof tm.unref === 'function') tm.unref();
    }
    if (typeof target.scrollIntoView === 'function') { try { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* */ } }
    if (typeof target.focus === 'function') { try { target.focus({ preventScroll: true }); } catch (e) { try { target.focus(); } catch (e2) { /* */ } } }
    return target;
}

/* ------------------------------------------------------------------ zero-cost "Why didn't this fire?" */
/** Evaluate why an event, rule, cadence, outreach, or off-screen job would or wouldn't fire (0 AI calls). */
export function explainAutomation(api, kind, id) {
    const s = api && typeof api.S === 'function' ? api.S() : {};
    const m = api && api.state && api.state.memory ? api.state.memory.mem : null;
    if (!m) return { ok: false, title: 'No chat open', summary: 'Open a chat to check triggers.', reasons: [], triggers: [], triggerMode: 'all', deferred: false, capKind: 'events' };
    const ai = s.ai || {};
    const reasons = [];
    const add = (ok, text) => reasons.push({ ok: !!ok, text: String(text || '') });
    add(s.enabled !== false, s.enabled !== false ? 'Phone Sim is enabled' : 'Phone Sim is disabled');

    let dry = null;
    try { if (typeof api.dryRunAutomations === 'function') dry = api.dryRunAutomations(); } catch (e) { dry = null; }

    let title = `${kind}: ${id}`;
    let usesAi = true;
    let itemOk = false;
    let summary = '';
    let deferred = false;
    let triggers = [];
    let triggerMode = 'all';
    let capKind = 'events';

    if (kind === 'event') {
        capKind = 'events';
        const ev = (m.events || []).find(x => x && x.id === id);
        if (!ev) return { ok: false, title: 'Event not found', summary: 'Event no longer exists.', reasons, triggers, triggerMode, deferred, capKind };
        title = ev.name || ev.id;
        usesAi = (ev.mode || (s.events && s.events.mode)) !== 'suggest';
        add((s.events || {}).enabled !== false, (s.events || {}).enabled !== false ? 'Events master switch is on' : 'Events master switch is off');
        add(!!ev.enabled, ev.enabled ? 'This event is switched on' : 'This event is switched off');
        const perDay = Number((s.events || {}).perDay) || 0;
        const firedToday = dry ? Number(dry.firedToday) || 0 : 0;
        if (perDay > 0) add(firedToday < perDay, `Daily event cap: ${firedToday} / ${perDay} fired today`);
        const row = dry && (dry.events || []).find(x => x.id === id);
        if (row) {
            itemOk = !!row.due; summary = row.why || ''; deferred = !!row.deferred;
            if (row.triggers) { triggers = row.triggers.items || []; triggerMode = row.triggers.mode || 'all'; }
        } else if (typeof api.isDue === 'function' && typeof api.eventEnv === 'function') {
            const d = api.isDue(ev, api.eventEnv());
            itemOk = !!d.due; summary = d.why || (d.due ? 'due now' : 'not due');
        }
        add(itemOk, `Conditions & timing: ${summary || (itemOk ? 'due now' : 'not due')}`);
        if (!usesAi) add(true, 'Suggest-only mode (no AI call until you fire the suggestion)');
    } else if (kind === 'rule') {
        capKind = 'rules';
        const r = (m.rules || []).find(x => x && x.id === id);
        if (!r) return { ok: false, title: 'Rule not found', summary: 'Rule no longer exists.', reasons, triggers, triggerMode, deferred, capKind };
        title = r.name || r.id;
        usesAi = ruleUsesAi(r);
        add((s.rules || {}).enabled !== false, (s.rules || {}).enabled !== false ? 'Rules master switch is on' : 'Rules master switch is off');
        add(r.enabled !== false, r.enabled !== false ? 'This rule is switched on' : 'This rule is switched off');
        const row = dry && (dry.rules || []).find(x => x.id === id);
        if (row) {
            itemOk = !!row.ok; summary = row.why || ''; deferred = !!row.deferred;
            if (row.triggers) { triggers = row.triggers.items || []; triggerMode = row.triggers.mode || 'all'; }
        } else if (typeof api.ruleStatus === 'function') {
            summary = api.ruleStatus(r);
            itemOk = /^conditions hold/i.test(summary);
        }
        add(itemOk, `Rule check: ${summary || (itemOk ? 'holds now' : 'not met')}`);
        if (!usesAi) add(true, 'No AI call needed (runs even while background AI is paused)');
    } else if (kind === 'cadence') {
        capKind = 'cadence';
        const c = (m.appCadence || []).find(x => x && x.id === id);
        if (!c) return { ok: false, title: 'App activity not found', summary: 'Row no longer exists.', reasons, triggers, triggerMode, deferred, capKind };
        const isSub = isSubscriptionCadence(c);
        const isDay = c.unit === 'days' || c.unit === 'day' || c.unit === 'storyDays';
        const cdAbout = hiddenMysteryIds(m, [c.target, c.owner, c.who]);
        title = isSub
            ? `Newsletter: ${redactForAuthor(m, c.name || c.label || c.id, { aboutId: cdAbout, includeSecretNames: true })}`
            : `${c.space || 'app'}${c.who && c.who !== 'ai' ? ' · ' + c.who : ''}`;
        add(!!c.enabled, c.enabled ? `This ${isSub ? 'subscription' : 'app activity row'} is on` : `This ${isSub ? 'subscription' : 'app activity row'} is off`);
        if (c.paused) add(false, `This ${isSub ? 'subscription' : 'app activity row'} is paused`);
        const row = dry && (dry.cadences || []).find(x => x.id === id);
        if (row) {
            itemOk = !!row.due; summary = row.why || ''; deferred = !!row.deferred;
            if (row.triggers) { triggers = row.triggers.items || []; triggerMode = row.triggers.mode || 'all'; }
        } else {
            const every = Number(c.every) || 0;
            const turn = m.turn || 0;
            const curDay = m.clock && m.clock.day != null ? Number(m.clock.day) : null;
            if (!c.enabled || c.paused || !(every > 0)) summary = c.paused ? 'paused' : 'off';
            else if (isDay) {
                if (curDay == null) summary = 'waiting on story day';
                else if (c.lastDay == null) summary = `starts counting next day (every ${every})`;
                else if (curDay - c.lastDay < every) summary = `in ${every - (curDay - c.lastDay)} day(s)`;
                else { itemOk = true; summary = 'due now'; }
            } else if (c.last == null) summary = `starts counting next turn (every ${every})`;
            else if (turn - c.last < every) summary = `in ${every - (turn - c.last)} turn(s)`;
            else { itemOk = true; summary = 'due now'; }
        }
        add(itemOk, `Schedule: ${summary}`);
    } else if (kind === 'outreach') {
        capKind = 'outreach';
        const c = hasOwn(m.cast, id) ? m.cast[id] : null;
        if (!c || !c.outreach) return { ok: false, title: 'Outreach not found', summary: 'No outreach configured on this profile.', reasons, triggers, triggerMode, deferred, capKind };
        title = `${c.name || c.id} outreach`;
        add((s.outreach || {}).enabled !== false, (s.outreach || {}).enabled !== false ? 'Outreach master switch is on' : 'Outreach master switch is off');
        add(!!c.outreach.enabled, c.outreach.enabled ? 'Profile outreach is switched on' : 'Profile outreach is switched off');
        const row = dry && (dry.outreach || []).find(x => x.id === id);
        if (row) {
            itemOk = !!row.due; summary = row.why || ''; deferred = !!row.deferred;
        } else if (typeof api.outreachStatus === 'function') {
            summary = api.outreachStatus(id);
            itemOk = /^due\b/i.test(summary);
        }
        add(itemOk, `Outreach check: ${summary || (itemOk ? 'due now' : 'off')}`);
    } else if (kind === 'offlife') {
        capKind = 'offscreen-life';
        const o = s.offscreenLife || {};
        const defList = Array.isArray(m.deferred) ? m.deferred : [];
        title = 'Live off-screen phones';
        add(!!o.enabled, o.enabled ? 'Live off-screen phones is on' : 'Live off-screen phones is off');
        const cands = typeof api.offscreenCandidates === 'function' ? api.offscreenCandidates() : [];
        const every = Math.max(1, Number(o.every) || 6);
        const left = Math.max(0, every - ((m.turn || 0) - (m.offLifeLast ?? m.turn ?? 0)));
        add(left === 0, left === 0 ? 'Interval reached' : `Next in ${left} message(s) (every ${every})`);
        add(cands.length > 0, cands.length ? `${cands.length} eligible absent character(s)` : `Nobody away for ${o.minAbsent || 4}+ messages yet`);
        deferred = defList.some(x => x && (x.dedupeKey === 'offscreen-life:all' || x.kind === 'offscreen-life' || x.type === 'offscreen-life'));
        itemOk = !!o.enabled && left === 0 && cands.length > 0 && !deferred;
        summary = itemOk ? 'eligible now' : 'waiting';
    } else if (kind === 'offday') {
        capKind = 'offscreen';
        const ns = typeof api.npcSettings === 'function' ? api.npcSettings() : (s.npcs || {});
        const st = typeof api.npcStatus === 'function' ? api.npcStatus() : null;
        const defList = Array.isArray(m.deferred) ? m.deferred : [];
        const on = st ? !!st.offscreenOn : ns.offscreen === 'on';
        title = 'Daily off-screen summary';
        add(on, on ? `Mode: ${ns.offscreen || 'auto'} (active)` : `Mode: ${ns.offscreen || 'off'} (inactive)`);
        const maxOff = ns.offscreenMax != null && ns.offscreenMax !== '' && Number.isFinite(Number(ns.offscreenMax))
            ? Math.max(0, Number(ns.offscreenMax)) : 3;
        add(maxOff > 0, maxOff > 0 ? `Max people per day: ${maxOff}` : 'Max people per day is 0 (disabled)');
        const day = Number((m.clock && m.clock.day) || 1);
        add(day > 1, day > 1 ? `Current story day: Day ${day} (runs on day rollover)` : 'Starts on Day 2 (summarizes the previous story day)');
        const doneMap = m.feedsDoneDay && typeof m.feedsDoneDay === 'object' ? m.feedsDoneDay : null;
        const doneDay = doneMap && doneMap.__offscreen != null ? Number(doneMap.__offscreen) : (m.feedsDay != null ? Number(m.feedsDay) : 0);
        const notDone = !(Number.isFinite(doneDay) && doneDay >= day);
        if (day > 1) {
            add(notDone, notDone ? `Day ${day - 1} summary has not run yet` : `Already completed for Day ${day - 1} (runs on next story-day change)`);
        }
        deferred = defList.some(x => x && (x.dedupeKey === 'offday:' + day || x.kind === 'offscreen' || x.type === 'offscreen'));
        itemOk = on && maxOff > 0 && day > 1 && notDone && !deferred;
        summary = itemOk ? 'eligible now' : 'waiting';
    } else {
        add(false, `Unknown automation kind: ${kind}`);
        return { ok: false, title: `Unknown automation: ${kind}`, summary: `Unknown automation kind “${kind}”.`, reasons, triggers, triggerMode, deferred: false, capKind: '' };
    }

    if (usesAi) {
        add(ai.enabled !== false, ai.enabled !== false ? 'Phone AI is enabled' : 'Phone AI is disabled');
        add(!ai.pauseBackground, !ai.pauseBackground ? 'Background AI is active' : 'Background AI is paused');
    }
    if (deferred) add(false, 'Currently waiting in the deferred budget queue');

    const ok = reasons.every(r => r.ok);
    const firstFail = reasons.find(r => !r.ok);
    return {
        ok, title,
        summary: ok ? (summary || 'Eligible to run on the next turn') : (firstFail ? firstFail.text : summary || 'Blocked'),
        reasons, triggers, triggerMode, deferred, capKind,
    };
}

/** Render the inline result box for `explainAutomation(...)`. */
export function explainAutomationHtml(info) {
    if (!info) return '';
    const trigHtml = (info.triggers && info.triggers.length)
        ? `<div class="phx-why-trigs"><small class="phx-dim">Triggers (match ${esc(info.triggerMode || 'all')}):</small> ${info.triggers.map(it => `<span class="${it.ok ? 'phx-ok' : 'phx-warn'}">${it.ok ? '✓' : '✕'} ${esc(it.text || it.type)}</span>`).join(' · ')}</div>`
        : '';
    return `<div class="phx-why-box ${info.ok ? 'is-ok' : 'is-wait'}" data-why-result>
      <div class="phx-row"><b>${info.ok ? '✓ Ready' : '✕ Not firing'}: ${esc(info.title)}</b><span class="phx-est">0 tokens</span><small style="flex:1">${esc(info.summary)}</small>
        <button type="button" class="menu_button phx-mini" data-jump="settings:costs:caps">💰 Cap</button>
        <button type="button" class="menu_button phx-mini" data-jump="settings:costs:log">📜 Call log</button>
        ${info.deferred ? '<button type="button" class="menu_button phx-mini" data-jump="settings:costs:queue">⏳ Queue</button>' : ''}
      </div>
      <ul class="phx-why-list">${(info.reasons || []).map(r => `<li class="${r.ok ? 'phx-ok' : 'phx-warn'}">${r.ok ? '✓' : '✕'} ${esc(r.text)}</li>`).join('')}</ul>
      ${trigHtml}
    </div>`;
}

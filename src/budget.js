// Token budget, single call-kind registry, per-tier routing, usage accounting,
// synchronous turn reservations, persistent deferred queue, and projections.
// Pure, zero-DOM module shared by src/ai.js, index.js, and the Cost Center UI.

export const AI_TIERS = ['fast', 'standard', 'strong', 'coding'];
export const TIER_META = {
    fast: { label: 'Fast / cheap', desc: 'Watcher, feeds, search, canon checks, weave, picture prompts, custom-app runtime AI, and routine chatter.' },
    standard: { label: 'Standard', desc: 'Phone screens, replies, events, outreach, rules, memories, profiles, blueprints, and AI suggestions.' },
    strong: { label: 'Strong', desc: 'Mystery planning, world sheet pulls, quest stages, and secret briefs.' },
    coding: { label: 'Custom apps', desc: 'Building and surgically editing custom phone apps. Inherits Strong (then default Phone AI) when unset.' },
};

export const MAX_RETRY_429 = 3;
export const MAX_BACKOFF_MS = 60000;
export const DEFAULT_BACKOFF_MS = 1000;
export const DEFAULT_MAX_CONTEXT_CHARS = 24000;

export const defaultTierConfig = () => ({
    source: 'inherit', profileId: '', usePreset: false,
    customUrl: '', customModel: '', customKey: '', temperature: '',
    maxContextChars: null, maxPromptChars: null,
    inPrice: null, outPrice: null, cachedPrice: null,
    retry429: 0, backoffMs: DEFAULT_BACKOFF_MS, fallbackTier: '', fallbackProfileId: '',
});
export const defaultTiers = () => ({
    fast: defaultTierConfig(),
    standard: defaultTierConfig(),
    strong: defaultTierConfig(),
    coding: defaultTierConfig(),
});

const K = (key, label, defaultCap, defaultIn, tier, isBackground, priority, desc, extra = {}) => Object.assign({
    key, label, desc, defaultCap, defaultIn, tier, isBackground, priority,
    settingsPath: '', isPublic: false, photoCall: false, skipLeak: false,
    batchable: false, multiCallNote: '',
}, extra);

export const CALL_KIND_LIST = [
    // On-request / narrator-triggered (not gated by background ceiling)
    K('expand', 'Expand <phone> tags', 1600, 3000, 'standard', false, 10, 'Turns a narrator <phone> tag into a full phone screen.', { settingsPath: 'ai.maxTokens', photoCall: true }),
    K('replies', 'Text replies', 700, 2500, 'standard', false, 10, 'Replies when you send a text from a phone.', { photoCall: true }),
    K('calls', 'Phone calls', 400, 2200, 'standard', false, 10, 'Live voice-call beats when you call a contact.', { photoCall: true }),
    K('search', 'Web search', 600, 1800, 'fast', false, 10, 'In-world browser search results.', { isPublic: true }),
    K('actions', 'Custom phone actions', 1600, 2800, 'standard', false, 15, 'Director buttons, social posts, and co-pilot actions.', { photoCall: true }),
    K('apps', 'Build apps', 8000, 3500, 'coding', false, 15, 'Creates interactive custom phone apps and kit profiles.', { settingsPath: 'ai.appTokens', multiCallNote: 'Up to 4 calls (1 build + up to 3 continuations if cut off).' }),
    K('app-edit', 'Edit apps (patch)', 3000, 2200, 'coding', false, 15, 'Surgically patches or edits existing custom phone apps and kits.', { multiCallNote: 'Up to 3 calls (1 patch + up to 1 continuation if cut off + up to 1 targeted retry on a missed hunk or syntax error).' }),
    K('app-ai', 'Custom app AI calls', 600, 1200, 'fast', false, 20, 'Runtime AI calls made by interactive custom phone apps.'),
    K('appfill', 'App content fills', 2200, 2800, 'standard', false, 15, 'Fills built-in or kit apps with fresh items.', { photoCall: true }),
    K('profiles', 'Profiles & contacts', 1200, 2500, 'standard', false, 20, 'AI profile fill and contact generator.', { skipLeak: true }),
    K('suggest', 'Suggest / Generate', 900, 2200, 'standard', false, 20, 'Field assist, event/rule/automation ideas, and app theming.', { skipLeak: true }),
    K('scan', 'Detect cast', 2500, 4000, 'fast', false, 20, 'Scans recent story messages for characters.', { skipLeak: true }),
    K('world', 'World sheet pull', 2000, 3500, 'strong', false, 20, 'Extracts setting facts into the World sheet.', { skipLeak: true }),
    K('quests', 'Plot arc beat drafts', 900, 1800, 'strong', false, 20, 'Drafts subtle foreshadowing beats from a hidden plot arc premise.', { skipLeak: true }),
    K('secret-brief', 'Secret brief compiler', 300, 900, 'strong', false, 20, 'Compiles a non-spoiling behavioral brief from a secret.', { skipLeak: true }),
    K('pictures', 'Picture prompts & naming', 900, 1800, 'fast', false, 25, 'Writes image prompts or matches filenames without vision.', { isPublic: true }),
    K('vision', 'Picture reading (vision)', 500, 1200, 'fast', false, 25, 'Inspects an image with a multimodal model.', { skipLeak: true, multiCallNote: '1 vision call per picture (up to 20 per batch).' }),
    // Background (gated by per-message ceiling, maxCallsPerTurn, and pauseBackground)
    K('weave', 'Woven hand-off', 300, 1200, 'fast', true, 10, 'Turns queued phone events into short prose for the narrator.'),
    K('events', 'Events', 1200, 3500, 'standard', true, 20, 'Scheduled or triggered story phone events.', { settingsPath: 'events.tokens', photoCall: true, batchable: true }),
    K('combined', 'Combined automation batch', 2400, 3800, 'standard', true, 20, 'Shared call when multiple due automations match in reach.', { settingsPath: 'automations.combinedMax', photoCall: true }),
    K('outreach', 'Outreach', 900, 3000, 'standard', true, 30, 'Profiles and entities reaching out on their own.', { settingsPath: 'outreach.tokens', photoCall: true, batchable: true }),
    K('presence', 'Off-scene outreach', 900, 3000, 'standard', true, 30, 'Isolated outreach from someone away from the current scene.', { photoCall: true }),
    K('rules', 'IF/THEN rules', 900, 3000, 'standard', true, 35, 'Rule-driven group, social, reaction, photo, or content beats.', { settingsPath: 'rules.tokens', photoCall: true, batchable: true }),
    K('watcher', 'Continuity watcher', 1600, 3000, 'fast', true, 40, 'Reads story replies for relationship and profile changes.', { skipLeak: true }),
    K('canon', 'Conflict check', 1500, 1500, 'fast', true, 45, 'Checks new story facts against older lorebook/card notes.', { skipLeak: true }),
    K('memories', 'Character memories', 1000, 3000, 'standard', true, 50, 'Writes per-character lorebook memories from recent messages.'),
    K('mystery', 'Mystery planning', 900, 2500, 'strong', true, 55, 'Writer-level call planning a mystery profile and next clue.', { skipLeak: true }),
    K('cadence', 'App activity', 900, 3000, 'fast', true, 60, 'Routine network or group activity in an app every N turns.', { photoCall: true, batchable: true }),
    K('offscreen-life', 'Live off-screen phones', 1500, 3500, 'standard', true, 65, 'Every N turns: isolated texts, group chats, and posts for absent characters.', { settingsPath: 'offscreenLife.tokens', photoCall: true }),
    K('offscreen', 'Daily off-screen summary', 400, 1200, 'fast', true, 70, 'Once per story day: 1 short summary line per absent core character (no phone screens).', { photoCall: true }),
    K('news', 'News feed', 1800, 2500, 'fast', true, 75, 'Shared public news articles.', { settingsPath: 'feeds.schedule.news.tokens', isPublic: true }),
    K('forum', 'Forum feed', 2600, 2500, 'fast', true, 75, 'Shared public forum threads and comments.', { settingsPath: 'feeds.schedule.forum.tokens', isPublic: true }),
    K('feed:world', 'World voice', 1800, 2500, 'fast', true, 78, 'Every N turns: ambient public posts from the world around the story (news, forum, social, newsletters, group and story apps).', { settingsPath: 'worldVoice.tokens', isPublic: true, photoCall: true }),
    K('feed:social', 'Social feed', 1200, 2500, 'fast', true, 80, 'Shared public social media posts.', { settingsPath: 'feeds.schedule.social.tokens', isPublic: true }),
    K('feed:calendar', 'Calendar feed', 900, 2200, 'fast', true, 80, 'Shared public world dates and events.', { settingsPath: 'feeds.schedule.calendar.tokens', isPublic: true }),
    K('feed:jobs', 'Jobs feed', 1000, 2200, 'fast', true, 80, 'Shared public job and task postings.', { settingsPath: 'feeds.schedule.jobs.tokens', isPublic: true }),
    K('lore', 'Lorebook drafts', 1500, 1800, 'standard', true, 85, 'Drafts lorebook entries from confirmed events, world, or quests.', { skipLeak: true }),
    K('copilot', 'Co-pilot ideas', 700, 2500, 'fast', true, 90, 'Suggests subtle next phone moves for the story.', { skipLeak: true }),
    K('backlog', 'Older chat history', 1600, 2200, 'fast', true, 95, 'One-time everyday text backlog when opening a phone.'),
    K('other', 'Other calls', 1600, 2000, 'standard', true, 100, 'Fallback bucket for uncategorized phone AI calls.'),
];

export const CALL_KINDS = Object.fromEntries(CALL_KIND_LIST.map(k => [k.key, k]));
const KIND_ALIASES = { assist: 'suggest', 'world-design': 'world', 'app-blueprint': 'suggest' };
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);

export const BACKGROUND_KINDS = new Set(CALL_KIND_LIST.filter(k => k.isBackground).map(k => k.key));
export const PHOTO_CALLS = new Set(CALL_KIND_LIST.filter(k => k.photoCall).map(k => k.key));
export const PUBLIC_KINDS = new Set(CALL_KIND_LIST.filter(k => k.isPublic).map(k => k.key));
export const SKIP_LEAK_KINDS = new Set(CALL_KIND_LIST.filter(k => k.skipLeak).map(k => k.key));

export function normalizeKind(kind) {
    const raw = String(kind || 'other').trim();
    if (raw.startsWith('cadence:')) return 'cadence';
    if (raw === 'copilot:auto') return 'actions';
    const mapped = hasOwn(KIND_ALIASES, raw) ? KIND_ALIASES[raw] : raw;
    return hasOwn(CALL_KINDS, mapped) ? mapped : 'other';
}
export const kindMeta = kind => CALL_KINDS[normalizeKind(kind)] || CALL_KINDS.other;

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export function readPath(obj, path) {
    if (!obj || !path) return undefined;
    let cur = obj;
    for (const k of String(path).split('.')) {
        if (cur == null || BAD_KEYS.has(k)) return undefined;
        cur = cur[k];
    }
    return cur;
}
export function writePath(obj, path, val) {
    if (!obj || !path) return false;
    const ks = String(path).split('.');
    if (ks.some(k => BAD_KEYS.has(k))) return false;
    let cur = obj;
    for (let i = 0; i < ks.length - 1; i++) {
        const k = ks[i];
        if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
        cur = cur[k];
    }
    cur[ks[ks.length - 1]] = val;
    return true;
}

const isBlankVal = v => v === null || v === undefined || typeof v === 'boolean' || (typeof v === 'string' && v.trim() === '');
const parseOptPrice = v => {
    if (isBlankVal(v)) return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
};
const parseOptPosInt = v => {
    if (isBlankVal(v)) return 0;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};
const parseGlobalCap = (v, dflt) => {
    if (isBlankVal(v)) return dflt;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : dflt;
};
const parseOptTemp = tc => {
    if (!tc || isBlankVal(tc.temperature)) return null;
    const n = Number(tc.temperature);
    return Number.isFinite(n) ? n : null;
};
const parseRetry429 = v => {
    if (isBlankVal(v)) return 0;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(MAX_RETRY_429, Math.floor(n)) : 0;
};
const parseBackoffMs = (v, dflt = DEFAULT_BACKOFF_MS) => {
    if (isBlankVal(v)) return dflt;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.min(MAX_BACKOFF_MS, Math.round(n)) : dflt;
};
const tierCfgOf = (base, tier) => {
    const tiers = base && base.tiers;
    if (!tiers || typeof tiers !== 'object' || !AI_TIERS.includes(tier) || !hasOwn(tiers, tier)) return null;
    const tc = tiers[tier];
    return tc && typeof tc === 'object' ? tc : null;
};
const isConfiguredTier = tc => !!(tc && tc.source && tc.source !== 'inherit');
const pickTier = (s, kindOrTier, opts = {}) => {
    const base = (s && s.ai) || {};
    const ov = opts && typeof opts.tierOverride === 'string' ? opts.tierOverride.trim() : '';
    if (ov && AI_TIERS.includes(ov)) return { tier: ov, tierOverridden: true };
    const raw = String(kindOrTier || '').trim();
    if (!(opts && opts.asKind) && AI_TIERS.includes(raw)) return { tier: raw, tierOverridden: false };
    const meta = kindMeta(raw);
    const customTier = base.tierByKind && hasOwn(base.tierByKind, meta.key) ? base.tierByKind[meta.key] : '';
    return { tier: AI_TIERS.includes(customTier) ? customTier : meta.tier, tierOverridden: false };
};
const codingStrongLevers = (base, tier, tc) => {
    if (tier !== 'coding' || isConfiguredTier(tc)) return null;
    return tierCfgOf(base, 'strong');
};
const codingInheritsStrong = (base, tier, tc) => {
    const st = codingStrongLevers(base, tier, tc);
    return isConfiguredTier(st) ? st : null;
};

/** Surrogate-safe head slice (never leaves a trailing unpaired high surrogate). */
export function sliceSafeHead(text, maxLen) {
    const s = String(text == null ? '' : text);
    let n = Math.floor(Number(maxLen) || 0);
    if (n <= 0) return '';
    if (n >= s.length) return s;
    const hi = s.charCodeAt(n - 1);
    const lo = s.charCodeAt(n);
    if (hi >= 0xD800 && hi <= 0xDBFF && lo >= 0xDC00 && lo <= 0xDFFF) n -= 1;
    return n > 0 ? s.slice(0, n) : '';
}

/** Surrogate-safe tail slice (never leaves a leading unpaired low surrogate). */
export function sliceSafeTail(text, maxLen) {
    const s = String(text == null ? '' : text);
    const n = Math.floor(Number(maxLen) || 0);
    if (n <= 0) return '';
    if (n >= s.length) return s;
    let start = s.length - n;
    const lo = s.charCodeAt(start);
    const hi = start > 0 ? s.charCodeAt(start - 1) : 0;
    if (lo >= 0xDC00 && lo <= 0xDFFF && hi >= 0xD800 && hi <= 0xDBFF) start += 1;
    return start < s.length ? s.slice(start) : '';
}

export const PROMPT_TRIM_MARKER = '\n\n[… trimmed to maxPromptChars …]\n\n';

/**
 * Trim `p.user` to fit `maxChars` without dropping `p.system` or slicing mid-surrogate.
 * When `p.system` alone leaves less room than the marker plus a tiny margin, a small
 * bounded slice of `p.user` is retained so the request remains coherent.
 */
export function trimPromptToChars(p, maxChars) {
    if (!p || typeof p !== 'object') return p;
    const cap = Math.round(Number(maxChars) || 0);
    const sys = String(p.system || '');
    const u = String(p.user || '');
    if (!(cap > 0) || sys.length + u.length <= cap) return p;
    const marker = PROMPT_TRIM_MARKER;
    const rawRoom = cap - sys.length;
    const minRoom = marker.length + 16;
    const room = Math.max(rawRoom, minRoom);
    if (u.length <= room) return p;
    const avail = room - marker.length;
    const head = Math.floor(avail * 0.25);
    const tail = avail - head;
    return Object.assign({}, p, { user: sliceSafeHead(u, head) + marker + sliceSafeTail(u, tail) });
}

/**
 * Resolve effective context/prompt character caps for a call kind or tier.
 * Positive per-tier values override global settings; unset/null/''/0 inherit.
 */
export function getTierLimits(s, kindOrTier, opts = {}) {
    const base = (s && s.ai) || {};
    const { tier } = pickTier(s, kindOrTier, opts);
    const tc = tierCfgOf(base, tier);
    const strongTc = codingStrongLevers(base, tier, tc);
    const gCtx = parseGlobalCap(base.maxContextChars, DEFAULT_MAX_CONTEXT_CHARS);
    const gPrm = parseGlobalCap(base.maxPromptChars, 0);
    const tCtx = parseOptPosInt(tc && tc.maxContextChars);
    const sCtx = strongTc ? parseOptPosInt(strongTc.maxContextChars) : 0;
    const tPrm = parseOptPosInt(tc && tc.maxPromptChars);
    const sPrm = strongTc ? parseOptPosInt(strongTc.maxPromptChars) : 0;
    return {
        tier,
        maxContextChars: tCtx || sCtx || gCtx,
        maxPromptChars: tPrm || sPrm || gPrm,
        contextSource: tCtx ? 'tier' : (sCtx ? 'strong' : 'global'),
        promptSource: tPrm ? 'tier' : (sPrm ? 'strong' : 'global'),
    };
}

/** True when any configured tier defines an explicit inPrice, outPrice, or cachedPrice (including 0). */
export function hasAnyTierPricing(s) {
    const base = (s && s.ai) || {};
    for (const t of AI_TIERS) {
        const tc = tierCfgOf(base, t);
        if (!tc) continue;
        if (parseOptPrice(tc.inPrice) !== null || parseOptPrice(tc.outPrice) !== null || parseOptPrice(tc.cachedPrice) !== null) return true;
    }
    return false;
}

/**
 * Resolve effective $/1M pricing for a tier or call kind.
 * Explicit `0` (or `'0'`) means `$0` (overrides global); `null`/`''`/`undefined` inherit global.
 * When a tier sets `inPrice: 0` without setting `cachedPrice`, cached input also resolves to `0`.
 */
export function resolveTierPricing(s, kindOrTier, opts = {}) {
    const g = (s && s.usage) || {};
    const gIn = Math.max(0, Number(g.inPrice) || 0);
    const gOut = Math.max(0, Number(g.outPrice) || 0);
    const gCached = Math.max(0, Number(g.cachedPrice) || 0);
    const imagePrice = Math.max(0, Number(g.imagePrice) || 0);
    const raw = String(kindOrTier || '').trim();
    const globalPricing = tierLabel => ({
        tier: tierLabel, inPrice: gIn, outPrice: gOut, cachedPrice: gCached,
        hasCachedPrice: gCached > 0, imagePrice, isFree: false, hasOverride: false,
    });
    if (raw === 'vision' || raw === 'vision settings') {
        return globalPricing('vision');
    }
    const base = (s && s.ai) || {};
    const { tier } = pickTier(s, raw, opts);
    if (opts && opts.useGlobalPricing) {
        return globalPricing(tier);
    }
    const tc = tierCfgOf(base, tier);
    const strongTc = codingStrongLevers(base, tier, tc);
    const tIn = parseOptPrice(tc && tc.inPrice);
    const sIn = strongTc ? parseOptPrice(strongTc.inPrice) : null;
    const tOut = parseOptPrice(tc && tc.outPrice);
    const sOut = strongTc ? parseOptPrice(strongTc.outPrice) : null;
    const tCached = parseOptPrice(tc && tc.cachedPrice);
    const sCached = strongTc ? parseOptPrice(strongTc.cachedPrice) : null;
    const oIn = tIn !== null ? tIn : sIn;
    const oOut = tOut !== null ? tOut : sOut;
    const inPrice = oIn !== null ? oIn : gIn;
    const outPrice = oOut !== null ? oOut : gOut;
    let cachedPrice;
    let hasCachedPrice;
    if (tCached !== null) {
        cachedPrice = tCached;
        hasCachedPrice = true;
    } else if (tIn !== null && tIn === 0) {
        cachedPrice = 0;
        hasCachedPrice = true;
    } else if (sCached !== null) {
        cachedPrice = tIn !== null ? Math.min(sCached, inPrice) : sCached;
        hasCachedPrice = true;
    } else if (oIn !== null && inPrice === 0) {
        cachedPrice = 0;
        hasCachedPrice = true;
    } else {
        cachedPrice = oIn !== null ? Math.min(gCached, inPrice) : gCached;
        hasCachedPrice = gCached > 0;
    }
    const hasOverride = oIn !== null || oOut !== null || tCached !== null || sCached !== null;
    const isFree = (oIn !== null || oOut !== null) && inPrice === 0 && outPrice === 0 && cachedPrice === 0;
    return { tier, inPrice, outPrice, cachedPrice, hasCachedPrice, imagePrice, isFree, hasOverride };
}

/** Resolve the effective AI connection config for a call kind using optional per-tier routing and one-off overrides. */
export function resolveAiRoute(s, kind, opts = {}) {
    const base = (s && s.ai) || {};
    const { tier, tierOverridden } = pickTier(s, kind, Object.assign({}, opts, { asKind: true }));
    const tc = tierCfgOf(base, tier);
    const configured = isConfiguredTier(tc);
    const strongConn = configured ? null : codingInheritsStrong(base, tier, tc);
    const strongLev = configured ? null : codingStrongLevers(base, tier, tc);
    const conn = configured ? tc : (strongConn || base);
    const inheritedFrom = configured ? '' : (strongConn ? 'strong' : 'default');
    const tTemp = parseOptTemp(tc);
    const sTemp = strongLev ? parseOptTemp(strongLev) : null;
    const hasTemp = tTemp !== null || sTemp !== null;
    const temp = tTemp !== null ? tTemp : (sTemp !== null ? sTemp : base.temperature);
    const limits = getTierLimits(s, tier);
    const pricing = resolveTierPricing(s, tier);
    const ownRetry = parseRetry429(tc && tc.retry429);
    const retry429 = ownRetry > 0 ? ownRetry : (strongLev ? parseRetry429(strongLev.retry429) : 0);
    const ownBackoff = parseBackoffMs(tc && tc.backoffMs, DEFAULT_BACKOFF_MS);
    const backoffMs = (tc && !isBlankVal(tc.backoffMs) && (ownRetry > 0 || !strongLev))
        ? ownBackoff
        : (strongLev ? parseBackoffMs(strongLev.backoffMs, ownBackoff) : ownBackoff);
    const rawFbTier = String((tc && tc.fallbackTier) || (strongLev && strongLev.fallbackTier) || '').trim();
    const fallbackTier = AI_TIERS.includes(rawFbTier) && rawFbTier !== tier ? rawFbTier : '';
    const fallbackProfileId = String((tc && tc.fallbackProfileId) || (strongLev && strongLev.fallbackProfileId) || '').trim();
    const pidOv = opts && typeof opts.profileIdOverride === 'string' ? opts.profileIdOverride.trim() : '';
    const common = {
        tier, tierOverridden,
        temperature: temp, hasExplicitTemp: hasTemp,
        maxContextChars: limits.maxContextChars,
        maxPromptChars: limits.maxPromptChars,
        retry429, backoffMs, fallbackTier, fallbackProfileId,
        pricing,
    };
    if (pidOv) {
        const sameProfile = (conn.source === 'profile') && conn.profileId === pidOv;
        const usePreset = opts.usePresetOverride != null ? !!opts.usePresetOverride : (sameProfile ? !!conn.usePreset : false);
        const effPricing = sameProfile ? pricing : resolveTierPricing(s, tier, { useGlobalPricing: true });
        return Object.assign(common, {
            inherited: false, inheritedFrom: '', profileOverridden: true, profileChanged: !sameProfile,
            pricing: effPricing,
            source: 'profile', profileId: pidOv, usePreset,
            customUrl: '', customModel: '', customKey: '',
        });
    }
    return Object.assign(common, {
        inherited: !configured, inheritedFrom, profileOverridden: false, profileChanged: false,
        source: conn.source || 'main',
        profileId: conn.profileId || '',
        usePreset: !!conn.usePreset,
        customUrl: conn.customUrl || '',
        customModel: conn.customModel || '',
        customKey: conn.customKey || '',
    });
}

const pos = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const isSubCadence = c => !!(c && (c.isSubscription || c.kind === 'newsletter' || c.kind === 'subscription' || c.subscription));
const memPeopleOf = m => (m && m.cast ? Object.values(m.cast).filter(c => c && c.memories && c.memories.on && !c.pending) : []);
const memDefaultCap = (s, ppl, memoryTokensFn = null) => {
    if (!ppl || !ppl.length) return 0;
    if (s && s.memories && s.memories.perChar) {
        return Math.min(8000, Math.round(ppl.reduce((a, c) => a + (Number(c.memories && c.memories.tokens) || 400), 0) / ppl.length) + 150);
    }
    return typeof memoryTokensFn === 'function'
        ? memoryTokensFn()
        : Math.min(8000, ppl.reduce((a, c) => a + (Number(c.memories && c.memories.tokens) || 400), 0) + 150);
};
/** Read effective combined batch cap, preserving explicit 0 ("no cap / sum of parts") vs blank/null default. */
export function readCombinedMax(s) {
    const tk = (s && s.ai && s.ai.tokensByKind) || {};
    if (pos(tk.combined) > 0) return pos(tk.combined);
    const raw = s && s.automations ? s.automations.combinedMax : undefined;
    if (raw !== '' && raw != null && String(raw).trim() !== '') {
        const n = Number(raw);
        if (Number.isFinite(n) && n === 0) return 0;
        if (Number.isFinite(n) && n > 0) return Math.round(n);
    }
    return CALL_KINDS.combined.defaultCap;
}
/** Clear a tokensByKind entry, masking any still-visible global override with 0 in chat scope. */
const clearTk = (tk, key) => {
    delete tk[key];
    if (pos(tk[key]) > 0) delete tk[key];
    if (pos(tk[key]) > 0) tk[key] = 0;
};

/** Read the effective reply-token cap for a call kind (respects tokensByKind overrides and canonical settingsPath). */
export function getKindCap(s, kind, fallback = 0, { m = null, preferFallback = false } = {}) {
    const raw = String(kind || 'other').trim();
    const tk = (s && s.ai && s.ai.tokensByKind) || {};
    if (raw.startsWith('cadence:')) {
        const id = raw.slice(8);
        const c = m && Array.isArray(m.appCadence) ? m.appCadence.find(x => x && x.id === id) : null;
        const hardMax = pos(c && c.maxTokens);
        const ownTok = pos(c && c.tokens);
        if (isSubCadence(c)) {
            const effHard = (ownTok > 0 && hardMax > 0) ? Math.min(ownTok, hardMax) : (hardMax || ownTok || pos(fallback) || 400);
            const appAiOv = pos(tk['app-ai']);
            return appAiOv > 0 ? Math.min(appAiOv, effHard) : effHard;
        }
        const cap = pos(tk.cadence) || ownTok || hardMax || pos(fallback) || CALL_KINDS.cadence.defaultCap;
        return hardMax > 0 ? Math.min(cap, hardMax) : cap;
    }
    const norm = normalizeKind(raw);
    const meta = CALL_KINDS[norm];
    const ov = pos(tk[norm]) || (norm === 'suggest' ? pos(tk.assist) : 0);
    if (ov) return ov;
    if (preferFallback && pos(fallback)) return pos(fallback);
    if (norm === 'memories' && !pos(fallback) && m) {
        const mc = memDefaultCap(s, memPeopleOf(m));
        if (mc) return mc;
    }
    if (meta.settingsPath) {
        const sv = pos(readPath(s, meta.settingsPath));
        if (sv) return sv;
    }
    return pos(fallback) || meta.defaultCap;
}

/**
 * Write a reply-token cap to its single canonical location and clear any stale conflicting
 * tokensByKind override so UI inputs never snap back. Blank/0 resets to the default
 * (except `combined`, where explicit 0 means "no cap / sum of parts").
 * For `events` and `outreach`, a positive cap also writes `tokensByKind` so existing
 * per-event / per-profile `tokens` fields are capped instead of bypassing the Cost Center.
 */
export function setKindCap(s, m, kind, val) {
    const raw = String(kind || 'other').trim();
    const isBlank = val === '' || val == null || String(val).trim() === '';
    const num = isBlank ? 0 : Number(val);
    const n = Number.isFinite(num) && num > 0 ? Math.min(200000, Math.max(50, Math.round(num))) : 0;
    const ai = s.ai || (s.ai = {});
    const tk = ai.tokensByKind || (ai.tokensByKind = {});
    if (raw.startsWith('cadence:')) {
        const id = raw.slice(8);
        const list = m && Array.isArray(m.appCadence) ? m.appCadence : [];
        const c = list.find(x => x && x.id === id) || null;
        const isSub = isSubCadence(c);
        const hardMax = pos(c && c.maxTokens);
        const prevCad = !isSub ? pos(tk.cadence) : 0;
        if (prevCad > 0) list.forEach(x => {
            if (!x || x.id === id || isSubCadence(x)) return;
            const xMax = pos(x.maxTokens);
            x.tokens = xMax > 0 ? Math.min(prevCad, xMax) : prevCad;
        });
        const dflt = isSub ? (hardMax || 400) : CALL_KINDS.cadence.defaultCap;
        let v = n || dflt;
        if (hardMax > 0) v = Math.min(v, hardMax);
        if (c) c.tokens = v;
        if (!isSub && tk.cadence !== undefined) clearTk(tk, 'cadence');
        return { target: isSub ? (c ? 'memory' : 'settings') : ((c || (prevCad > 0 && list.length)) ? 'both' : 'settings'), path: raw, value: v };
    }
    const norm = normalizeKind(raw);
    const meta = CALL_KINDS[norm];
    if (norm === 'memories') {
        const ppl = memPeopleOf(m);
        if (ppl.length) {
            const perChar = !!(s.memories && s.memories.perChar);
            const each = n ? Math.max(100, Math.round((n - 150) / (perChar ? 1 : ppl.length))) : 400;
            ppl.forEach(c => { c.memories.tokens = each; });
            clearTk(tk, 'memories');
            const total = perChar ? Math.min(8000, each + 150) : Math.min(8000, each * ppl.length + 150);
            return { target: 'both', path: 'cast.*.memories.tokens', value: total };
        }
    }
    if (norm === 'combined' && !isBlank && Number.isFinite(num) && num === 0) {
        writePath(s, meta.settingsPath, 0);
        clearTk(tk, 'combined');
        return { target: 'settings', path: meta.settingsPath, value: 0 };
    }
    if (meta.settingsPath) {
        const v = n || meta.defaultCap;
        writePath(s, meta.settingsPath, v);
        if ((norm === 'events' || norm === 'outreach') && n > 0) tk[norm] = n;
        else clearTk(tk, norm);
        if (norm === 'suggest') clearTk(tk, 'assist');
        return { target: 'settings', path: meta.settingsPath, value: v };
    }
    if (n) tk[norm] = n; else clearTk(tk, norm);
    if (norm === 'suggest') clearTk(tk, 'assist');
    return { target: 'settings', path: `ai.tokensByKind.${norm}`, value: n || meta.defaultCap };
}

/* ---------- token counting, usage extraction, pricing & estimates ---------- */
export const tokGuess = t => Math.ceil(String(t || '').length / 4);
const nn = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };

export async function countTokens(text, getTokenCountAsync) {
    const str = String(text || '');
    if (!str) return { tokens: 0, source: typeof getTokenCountAsync === 'function' ? 'tokenizer' : 'est' };
    if (typeof getTokenCountAsync === 'function') {
        try {
            const n = Number(await getTokenCountAsync(str));
            if (Number.isFinite(n) && n >= 0) return { tokens: Math.round(n), source: 'tokenizer' };
        } catch (e) { /* fall back to estimate */ }
    }
    return { tokens: tokGuess(str), source: 'est' };
}

/** Extract real API-reported token usage (OpenAI, Anthropic, Gemini, Ollama), or null if absent. */
export function extractUsage(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const inner = raw.data && typeof raw.data === 'object' ? raw.data : null;
    const u = (raw.usage && typeof raw.usage === 'object' ? raw.usage : null)
        || (inner && inner.usage && typeof inner.usage === 'object' ? inner.usage : null);
    if (u) {
        if (u.prompt_tokens != null || u.completion_tokens != null) {
            const inTok = nn(u.prompt_tokens);
            const outTok = nn(u.completion_tokens);
            const cachedTok = Math.min(inTok, nn((u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) ?? u.cached_tokens ?? u.cache_read_input_tokens));
            const reasoningTok = nn((u.completion_tokens_details && u.completion_tokens_details.reasoning_tokens) ?? u.reasoning_tokens);
            return { inTok, outTok, cachedTok, reasoningTok, totalTok: inTok + outTok, source: 'actual' };
        }
        if (u.input_tokens != null || u.output_tokens != null) {
            const cacheRead = nn(u.cache_read_input_tokens);
            const cacheCreate = nn(u.cache_creation_input_tokens);
            const inTok = nn(u.input_tokens) + cacheRead + cacheCreate;
            const outTok = nn(u.output_tokens);
            const reasoningTok = nn((u.output_tokens_details && u.output_tokens_details.reasoning_tokens) ?? u.thinking_tokens);
            return { inTok, outTok, cachedTok: cacheRead, reasoningTok, totalTok: inTok + outTok, source: 'actual' };
        }
    }
    const gm = (raw.usageMetadata && typeof raw.usageMetadata === 'object' ? raw.usageMetadata : null)
        || (inner && inner.usageMetadata && typeof inner.usageMetadata === 'object' ? inner.usageMetadata : null);
    if (gm && (gm.promptTokenCount != null || gm.candidatesTokenCount != null)) {
        const inTok = nn(gm.promptTokenCount);
        const reasoningTok = nn(gm.thoughtsTokenCount);
        const outTok = nn(gm.candidatesTokenCount) + reasoningTok;
        const cachedTok = Math.min(inTok, nn(gm.cachedContentTokenCount));
        return { inTok, outTok, cachedTok, reasoningTok, totalTok: inTok + outTok, source: 'actual' };
    }
    const ol = (raw.prompt_eval_count != null || raw.eval_count != null) ? raw
        : (inner && (inner.prompt_eval_count != null || inner.eval_count != null) ? inner : null);
    if (ol) {
        const inTok = nn(ol.prompt_eval_count);
        const outTok = nn(ol.eval_count);
        return { inTok, outTok, cachedTok: 0, reasoningTok: 0, totalTok: inTok + outTok, source: 'actual' };
    }
    return null;
}

export function calcCost({ inTok = 0, outTok = 0, cachedTok = 0, images = 0 } = {}, pricing = {}) {
    const p = pricing || {};
    const inP = Math.max(0, Number(p.inPrice) || 0);
    const outP = Math.max(0, Number(p.outPrice) || 0);
    const imgP = Math.max(0, Number(p.imagePrice) || 0);
    const cpRaw = Number(p.cachedPrice);
    const hasCachedP = p.cachedPrice !== '' && p.cachedPrice != null && Number.isFinite(cpRaw) && (cpRaw > 0 || (cpRaw === 0 && p.hasCachedPrice === true));
    const totalIn = Math.max(0, Number(inTok) || 0);
    const cached = hasCachedP ? Math.min(totalIn, Math.max(0, Number(cachedTok) || 0)) : 0;
    const uncached = totalIn - cached;
    return ((uncached * inP + cached * (hasCachedP ? cpRaw : inP) + Math.max(0, Number(outTok) || 0) * outP) / 1e6)
        + Math.max(0, Number(images) || 0) * imgP;
}

/** Estimate dollar cost for a token usage object using the effective pricing of a kind or tier. */
export function estimateCost(kindOrTier, usage = {}, s = null, opts = {}) {
    return calcCost(usage, resolveTierPricing(s, kindOrTier, opts));
}

const USAGE_TIER_KEYS = [...AI_TIERS, 'override'];
const isObjRec = v => !!v && typeof v === 'object' && !Array.isArray(v);
function sumByTierCost(byTier, s) {
    const g = (s && s.usage) || {};
    let cost = 0; let seenIn = 0; let seenOut = 0; let seenCached = 0;
    if (!isObjRec(byTier)) return { cost, seenIn, seenOut, seenCached };
    for (const t of USAGE_TIER_KEYS) {
        if (!hasOwn(byTier, t)) continue;
        const bt = byTier[t];
        if (!isObjRec(bt)) continue;
        const bi = Math.max(0, Number(bt.inTok) || 0);
        const bo = Math.max(0, Number(bt.outTok) || 0);
        const bc = Math.min(bi, Math.max(0, Number(bt.cachedTok) || 0));
        seenIn += bi; seenOut += bo; seenCached += bc;
        cost += calcCost({ inTok: bi, outTok: bo, cachedTok: bc }, t === 'override' ? g : resolveTierPricing(s, t));
    }
    return { cost, seenIn, seenOut, seenCached };
}

function calcKindStatCost(kind, stat, s) {
    if (!stat || typeof stat !== 'object') return 0;
    const totalIn = Math.max(0, Number(stat.inTok) || 0);
    const totalOut = Math.max(0, Number(stat.outTok) || 0);
    const totalCached = Math.min(totalIn, Math.max(0, Number(stat.cachedTok) || 0));
    if (kind === 'vision') return calcCost({ inTok: totalIn, outTok: totalOut, cachedTok: totalCached }, (s && s.usage) || {});
    const tierSum = sumByTierCost(stat.byTier, s);
    let cost = tierSum.cost;
    const remIn = Math.max(0, totalIn - tierSum.seenIn);
    const remOut = Math.max(0, totalOut - tierSum.seenOut);
    const remCached = Math.min(remIn, Math.max(0, totalCached - tierSum.seenCached));
    if (remIn > 0 || remOut > 0) {
        cost += calcCost({ inTok: remIn, outTok: remOut, cachedTok: remCached }, resolveTierPricing(s, kind, { asKind: true }));
    }
    return cost;
}

/** Compute total usage-ledger cost respecting per-tier pricing (including explicit $0 tiers and legacy saves). */
export function calcUsageCost(usage, s) {
    const u = usage || {};
    const g = (s && s.usage) || {};
    const totalIn = Math.max(0, Number(u.inTok) || 0);
    const totalOut = Math.max(0, Number(u.outTok) || 0);
    const totalCached = Math.min(totalIn, Math.max(0, Number(u.cachedTok) || 0));
    const images = Math.max(0, Number(u.images) || 0);
    if (!hasAnyTierPricing(s)) {
        return calcCost({ inTok: totalIn, outTok: totalOut, cachedTok: totalCached, images }, g);
    }
    let cost = calcCost({ images }, g);
    let seenIn = 0; let seenOut = 0; let seenCached = 0;
    const by = isObjRec(u.byKind) ? u.byKind : null;
    if (by) {
        for (const [rawK, st] of Object.entries(by)) {
            if (BAD_KEYS.has(rawK) || !isObjRec(st)) continue;
            const k = normalizeKind(rawK);
            const bi = Math.max(0, Number(st.inTok) || 0);
            const bo = Math.max(0, Number(st.outTok) || 0);
            const bc = Math.min(bi, Math.max(0, Number(st.cachedTok) || 0));
            seenIn += bi; seenOut += bo; seenCached += bc;
            cost += calcKindStatCost(k, st, s);
        }
    }
    if (seenIn === 0 && seenOut === 0 && isObjRec(u.byTier)) {
        const tierSum = sumByTierCost(u.byTier, s);
        cost += tierSum.cost;
        seenIn += tierSum.seenIn;
        seenOut += tierSum.seenOut;
        seenCached += tierSum.seenCached;
    }
    const remIn = Math.max(0, totalIn - seenIn);
    const remOut = Math.max(0, totalOut - seenOut);
    const remCached = Math.min(remIn, Math.max(0, totalCached - seenCached));
    if (remIn > 0 || remOut > 0) {
        cost += calcCost({ inTok: remIn, outTok: remOut, cachedTok: remCached }, g);
    }
    return cost;
}

export function formatTokens(n) {
    const v = Math.max(0, Math.round(Number(n) || 0));
    if (v >= 1000000) return (v / 1000000).toFixed(2) + 'M';
    if (v >= 10000) return Math.round(v / 1000) + 'k';
    if (v >= 1000) return (v / 1000).toFixed(1) + 'k';
    return String(v);
}

export function formatCost(cost) {
    const c = Number(cost) || 0;
    if (!(c > 0)) return '';
    if (c < 0.01) return '$' + c.toFixed(4);
    if (c < 1) return '$' + c.toFixed(3);
    return '$' + c.toFixed(2);
}

export function estimateCall(kind, s, m, opts = {}) {
    const norm = normalizeKind(kind);
    const meta = CALL_KINDS[norm];
    const by = (m && m.usage && m.usage.byKind) || {};
    const stat = by[norm];
    let oneIn; let source = 'est';
    if (opts.inTok != null && Number(opts.inTok) >= 0) {
        oneIn = Math.round(Number(opts.inTok));
        source = opts.source || 'est';
    } else if (stat && stat.calls > 0) {
        oneIn = Math.round(stat.inTok / stat.calls);
        source = stat.actualCalls > 0 ? 'avg' : 'est';
    } else {
        oneIn = meta.defaultIn;
    }
    const oneOut = pos(opts.outCap) || getKindCap(s, kind, opts.fallbackCap, { m, preferFallback: !!opts.preferFallback });
    const autoCount = (opts.count == null && norm === 'memories' && s && s.memories && s.memories.perChar && m)
        ? Math.max(1, Math.min(8, memPeopleOf(m).length))
        : (Number(opts.count) || 1);
    const count = Math.max(1, Math.round(autoCount));
    const inTok = oneIn * count;
    const outCap = oneOut * count;
    const images = Math.max(0, Number(opts.images) || 0);
    const route = norm === 'vision' ? null : resolveAiRoute(s, norm, { tierOverride: opts.tierOverride, profileIdOverride: opts.profileIdOverride });
    const tier = norm === 'vision' ? 'vision settings' : route.tier;
    const pricing = norm === 'vision' ? resolveTierPricing(s, 'vision') : route.pricing;
    const cost = calcCost({ inTok, outTok: outCap, images }, pricing);
    const isFree = !!(pricing && pricing.isFree && !(route && route.profileChanged) && images === 0 && cost === 0);
    const costTag = cost > 0 ? ` (≈${formatCost(cost)})` : (isFree ? ' (≈$0)' : '');
    const multiCallNote = opts.multiCallNote !== undefined ? opts.multiCallNote : (meta.multiCallNote || '');
    const badge = `~${formatTokens(inTok)} in / ≤${formatTokens(outCap)} out tok${costTag}${count > 1 ? ` · ${count} calls` : ''}`;
    return { kind: norm, label: meta.label, inTok, outCap, total: inTok + outCap, cost, isFree, pricing, source, tier, count, multiCallNote, badge };
}

/* ---------- usage ledger (backward-compatible with legacy m.usage) ---------- */
export const emptyUsage = (since = Date.now()) => ({
    calls: 0, failedCalls: 0, retries: 0,
    inTok: 0, outTok: 0, cachedTok: 0, reasoningTok: 0,
    actualCalls: 0, estCalls: 0,
    bgInTok: 0, bgOutTok: 0, bgCalls: 0,
    userInTok: 0, userOutTok: 0, userCalls: 0,
    images: 0, visionCalls: 0,
    byKind: {}, since,
});

const mergeKindStat = (a, b) => {
    const out = Object.assign({ calls: 0, inTok: 0, outTok: 0, cachedTok: 0, reasoningTok: 0, actualCalls: 0, estCalls: 0, failedCalls: 0, retries: 0, last: 0 }, isObjRec(a) ? a : {});
    delete out.byTier;
    if (isObjRec(b)) {
        for (const f of ['calls', 'inTok', 'outTok', 'cachedTok', 'reasoningTok', 'actualCalls', 'estCalls', 'failedCalls', 'retries']) out[f] = (Number(out[f]) || 0) + (Number(b[f]) || 0);
        out.last = Math.max(Number(out.last) || 0, Number(b.last) || 0);
    }
    const mergedTiers = {};
    for (const src of [a && a.byTier, b && b.byTier]) {
        if (!isObjRec(src)) continue;
        for (const t of USAGE_TIER_KEYS) {
            if (!hasOwn(src, t) || !isObjRec(src[t])) continue;
            const dst = mergedTiers[t] || (mergedTiers[t] = { calls: 0, inTok: 0, outTok: 0, cachedTok: 0 });
            for (const f of ['calls', 'inTok', 'outTok', 'cachedTok']) dst[f] += Math.max(0, Number(src[t][f]) || 0);
        }
    }
    if (Object.keys(mergedTiers).length) out.byTier = mergedTiers;
    const calls = Number(out.calls) || 0; const act = Number(out.actualCalls) || 0;
    if (act + (Number(out.estCalls) || 0) < calls) out.estCalls = Math.max(0, calls - act);
    return out;
};

export function ensureUsage(m) {
    if (!m) return emptyUsage();
    const base = emptyUsage();
    if (!m.usage || typeof m.usage !== 'object') { m.usage = base; return m.usage; }
    for (const [k, v] of Object.entries(base)) {
        if (m.usage[k] == null) m.usage[k] = k === 'byKind' ? {} : v;
    }
    if (typeof m.usage.byKind !== 'object' || !m.usage.byKind) m.usage.byKind = {};
    if (m.usage.byKind.assist && typeof m.usage.byKind.assist === 'object') {
        m.usage.byKind.suggest = mergeKindStat(m.usage.byKind.suggest, m.usage.byKind.assist);
        delete m.usage.byKind.assist;
    }
    const calls = Number(m.usage.calls) || 0; const act = Number(m.usage.actualCalls) || 0;
    if (act + (Number(m.usage.estCalls) || 0) < calls) m.usage.estCalls = Math.max(0, calls - act);
    for (const b of Object.values(m.usage.byKind)) {
        if (!b || typeof b !== 'object') continue;
        const bc = Number(b.calls) || 0; const ba = Number(b.actualCalls) || 0;
        if (ba + (Number(b.estCalls) || 0) < bc) b.estCalls = Math.max(0, bc - ba);
    }
    return m.usage;
}

export function recordUsage(m, entry = {}) {
    if (!m) return null;
    const u = ensureUsage(m);
    const k = normalizeKind(entry.kind);
    const inTok = nn(entry.inTok);
    const outTok = nn(entry.outTok);
    const cachedTok = Math.min(inTok, nn(entry.cachedTok));
    const reasoningTok = nn(entry.reasoningTok);
    const images = nn(entry.images);
    const countCall = entry.countCall !== false;
    const isActual = entry.source === 'actual';
    const isBg = !!entry.isBackground;
    if (countCall) {
        u.calls += 1;
        if (entry.failed) u.failedCalls += 1;
        if (entry.retry) u.retries += 1;
        if (isActual) u.actualCalls += 1; else u.estCalls += 1;
        if (isBg) u.bgCalls += 1; else u.userCalls += 1;
        if (entry.vision || k === 'vision') u.visionCalls += 1;
    }
    u.inTok += inTok; u.outTok += outTok; u.cachedTok += cachedTok; u.reasoningTok += reasoningTok;
    if (isBg) { u.bgInTok += inTok; u.bgOutTok += outTok; }
    else { u.userInTok += inTok; u.userOutTok += outTok; }
    u.images += images;
    if (countCall || inTok || outTok) {
        const b = hasOwn(u.byKind, k) && isObjRec(u.byKind[k])
            ? u.byKind[k]
            : (u.byKind[k] = { calls: 0, inTok: 0, outTok: 0, cachedTok: 0, reasoningTok: 0, actualCalls: 0, estCalls: 0, failedCalls: 0, retries: 0, last: 0 });
        if (countCall) {
            b.calls = (Number(b.calls) || 0) + 1;
            if (isActual) b.actualCalls = (Number(b.actualCalls) || 0) + 1; else b.estCalls = (Number(b.estCalls) || 0) + 1;
            if (entry.failed) b.failedCalls = (Number(b.failedCalls) || 0) + 1;
            if (entry.retry) b.retries = (Number(b.retries) || 0) + 1;
        }
        b.inTok = (Number(b.inTok) || 0) + inTok;
        b.outTok = (Number(b.outTok) || 0) + outTok;
        b.cachedTok = (Number(b.cachedTok) || 0) + cachedTok;
        b.reasoningTok = (Number(b.reasoningTok) || 0) + reasoningTok;
        b.last = Date.now();
        const tierKey = entry.profileOverridden === true
            ? 'override'
            : (typeof entry.tier === 'string' && AI_TIERS.includes(entry.tier) ? entry.tier : '');
        if (tierKey) {
            if (!isObjRec(b.byTier)) b.byTier = {};
            const bt = hasOwn(b.byTier, tierKey) && isObjRec(b.byTier[tierKey]) ? b.byTier[tierKey] : (b.byTier[tierKey] = { calls: 0, inTok: 0, outTok: 0, cachedTok: 0 });
            if (countCall) bt.calls = (Number(bt.calls) || 0) + 1;
            bt.inTok = (Number(bt.inTok) || 0) + inTok;
            bt.outTok = (Number(bt.outTok) || 0) + outTok;
            bt.cachedTok = (Number(bt.cachedTok) || 0) + cachedTok;
            if (!isObjRec(u.byTier)) u.byTier = {};
            const ut = hasOwn(u.byTier, tierKey) && isObjRec(u.byTier[tierKey]) ? u.byTier[tierKey] : (u.byTier[tierKey] = { calls: 0, inTok: 0, outTok: 0, cachedTok: 0 });
            if (countCall) ut.calls = (Number(ut.calls) || 0) + 1;
            ut.inTok = (Number(ut.inTok) || 0) + inTok;
            ut.outTok = (Number(ut.outTok) || 0) + outTok;
            ut.cachedTok = (Number(ut.cachedTok) || 0) + cachedTok;
        }
    }
    return u;
}

/* ---------- per-(chatId, turn) spend & synchronous reservation ---------- */
export function getTurnSpend(holder, chatId, turn) {
    const cid = String(chatId || '');
    const t = Number(turn) || 0;
    const cur = holder && holder.spend;
    if (!cur || cur.turn !== t || cur.chatId !== cid || cur.bgReserved === undefined) {
        const fresh = {
            chatId: cid, turn: t,
            tokens: 0, calls: 0, waited: 0, warned: false,
            bgTokens: 0, bgReserved: 0, bgCalls: 0, bgReservedCalls: 0,
            appReserved: 0,
            userTokens: 0, userCalls: 0,
        };
        if (holder) holder.spend = fresh;
        return fresh;
    }
    if (cur.appReserved === undefined) cur.appReserved = 0;
    return cur;
}

/**
 * Synchronously check and reserve estimated background tokens before awaiting an AI call.
 * Callers MUST pass the returned `token` to `reconcileBudget` in a `finally` block.
 * Anti-starvation: an oversized single call (estimate > perMessage) is allowed only on an
 * otherwise-empty background turn AND after it has already been deferred at least once.
 */
export function reserveBudget(sp, budget, { kind, estimate = 0, isBackground, manual = false, deferredCount = 0, allowOversize = false, isRetry = false } = {}) {
    const bg = !manual && (isBackground !== undefined ? !!isBackground : BACKGROUND_KINDS.has(normalizeKind(kind)));
    const est = Math.max(0, Math.round(Number(estimate) || 0));
    if (!bg) {
        return { ok: true, isBackground: false, reserved: 0, oversize: false, warn: false, reason: '', sp, token: { sp, isBackground: false, reserved: 0, done: false } };
    }
    const b = budget || {};
    const lim = Math.max(0, Number(b.perMessage) || 0);
    const maxCalls = Math.max(0, Math.round(Number(b.maxCallsPerTurn) || 0));
    const overflow = b.overflow || 'defer';
    const gated = !isRetry || b.retryInBudget !== false;
    const appRes = Math.max(0, Number(sp.appReserved) || 0);
    const overTokens = gated && lim > 0 && (sp.bgTokens + sp.bgReserved + appRes + est > lim);
    const overCalls = gated && maxCalls > 0 && (sp.bgCalls + sp.bgReservedCalls + 1 > maxCalls);
    let oversize = false; let warn = false; let reason = '';
    if (overTokens || overCalls) {
        reason = overCalls ? 'calls' : 'tokens';
        const emptyTurn = sp.bgCalls === 0 && sp.bgReservedCalls === 0 && sp.bgTokens === 0 && sp.bgReserved === 0 && appRes === 0;
        if (overflow === 'allow') {
            warn = !sp.warned;
            sp.warned = true;
        } else if (overTokens && !overCalls && est > lim && emptyTurn && (allowOversize || Number(deferredCount) >= 1)) {
            oversize = true;
        } else {
            sp.waited = (sp.waited || 0) + 1;
            return { ok: false, isBackground: true, reason, limit: lim, maxCalls, estimate: est, firstWait: sp.waited === 1, sp, token: null };
        }
    }
    sp.bgReserved += est;
    sp.bgReservedCalls += 1;
    return { ok: true, isBackground: true, reserved: est, oversize, warn, reason, limit: lim, maxCalls, sp, token: { sp, isBackground: true, reserved: est, done: false } };
}

export function reconcileBudget(token, { usedTokens = 0, counted = true } = {}) {
    if (!token || token.done) return;
    token.done = true;
    const sp = token.sp; if (!sp) return;
    const used = Math.max(0, Math.round(Number(usedTokens) || 0));
    if (token.isBackground) {
        sp.bgReserved = Math.max(0, sp.bgReserved - token.reserved);
        sp.bgReservedCalls = Math.max(0, sp.bgReservedCalls - 1);
        if (counted) { sp.bgTokens += used; sp.bgCalls += 1; }
    } else if (counted) {
        sp.userTokens += used;
        sp.userCalls += 1;
    }
    if (counted) { sp.tokens += used; sp.calls += 1; }
}

/* ---------- persistent deferred queue (m.deferred) ---------- */
const sortDeferred = list => list.sort((a, b) => ((a.priority ?? 100) - (b.priority ?? 100)) || ((a.queuedAt || 0) - (b.queuedAt || 0)));

export function sortedDeferred(m) {
    if (!m || !Array.isArray(m.deferred)) return [];
    return sortDeferred(m.deferred.slice());
}

export function enqueueDeferred(m, item = {}, maxLen = 40) {
    if (!m) return null;
    if (!Array.isArray(m.deferred)) m.deferred = [];
    const kind = normalizeKind(item.kind || item.type);
    const type = String(item.type || kind);
    const dedupeKey = String(item.dedupeKey || `${type}:${item.refId || item.charId || item.label || ''}`);
    const turn = Number(m.turn) || 0;
    const existing = m.deferred.find(x => x && x.dedupeKey === dedupeKey);
    if (existing) {
        existing.attempts = Math.max(1, Number(existing.attempts) || 1) + 1;
        existing.lastDeferredTurn = turn;
        if (Number(item.est) > 0) existing.est = Math.round(Number(item.est));
        if (item.approvedPrompt != null && item.approvedPrompt !== '') existing.approvedPrompt = String(item.approvedPrompt);
        if (item.payload && typeof item.payload === 'object') {
            const nextP = Object.assign({}, existing.payload || {});
            const inc = JSON.parse(JSON.stringify(item.payload));
            for (const [pk, pv] of Object.entries(inc)) {
                if (pk === 'day') {
                    if (pv == null) continue;
                    nextP.day = nextP.day != null ? Math.max(Number(nextP.day), Number(pv)) : Number(pv);
                } else {
                    nextP[pk] = pv;
                }
            }
            existing.payload = nextP;
        }
        if (item.label) existing.label = String(item.label).slice(0, 120);
        sortDeferred(m.deferred);
        return existing;
    }
    const row = {
        id: item.id || ('df' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
        dedupeKey, type, kind,
        label: String(item.label || kindMeta(kind).label).slice(0, 120),
        priority: item.priority != null && Number.isFinite(Number(item.priority)) ? Number(item.priority) : kindMeta(kind).priority,
        attempts: Math.max(1, Math.round(Number(item.attempts) || 1)),
        queuedAt: Number(item.queuedAt) || Date.now(),
        queuedTurn: item.queuedTurn != null ? Number(item.queuedTurn) : turn,
        lastDeferredTurn: turn,
        est: Math.max(0, Math.round(Number(item.est) || 0)),
        approvedPrompt: item.approvedPrompt != null && item.approvedPrompt !== '' ? String(item.approvedPrompt) : null,
        charId: item.charId ? String(item.charId) : '',
        payload: item.payload && typeof item.payload === 'object' ? JSON.parse(JSON.stringify(item.payload)) : {},
    };
    m.deferred.push(row);
    sortDeferred(m.deferred);
    if (m.deferred.length > maxLen) m.deferred.length = maxLen;
    return row;
}

export function popDeferred(m, predicate = null) {
    if (!m || !Array.isArray(m.deferred) || !m.deferred.length) return null;
    sortDeferred(m.deferred);
    const idx = typeof predicate === 'function' ? m.deferred.findIndex(predicate) : 0;
    if (idx < 0) return null;
    return m.deferred.splice(idx, 1)[0];
}

export function removeDeferred(m, id) {
    if (!m || !Array.isArray(m.deferred)) return false;
    const before = m.deferred.length;
    m.deferred = m.deferred.filter(x => x && x.id !== id);
    return m.deferred.length !== before;
}

/* ---------- phase-aware budget projection & proportional/spacing planner ---------- */
const dueFromLast = (period, last, turn, armIfNull = true) => {
    const p = Math.max(1, Math.round(period));
    if (last == null) return armIfNull ? p + 1 : 1;
    return Math.max(1, p - Math.max(0, turn - Number(last)));
};
const dueFromModulo = (period, turn) => {
    const p = Math.max(1, Math.round(period));
    const rem = (turn + 1) % p;
    return rem === 0 ? 1 : p - rem + 1;
};

export function simulateTurns(rows, { horizon = 12, combine = true, combinedMax = 2400, combinedIn = 3800, pricing = {}, combinedPricing = null } = {}) {
    const H = Math.min(60, Math.max(1, Math.round(Number(horizon) || 12)));
    const active = (rows || []).filter(r => r && !r.paused && r.period > 0 && r.count > 0);
    const perTurn = [];
    for (let t = 1; t <= H; t++) {
        let inT = 0; let outT = 0; let calls = 0; let bgCalls = 0; let bgInT = 0; let bgOutT = 0; let bgTotal = 0;
        let batchCount = 0; let batchIn = 0; let batchOut = 0; let singleBatchPricing = null;
        let turnCost = 0;
        const due = [];
        for (const r of active) {
            const first = Math.max(1, Math.round(r.nextDueIn || r.period));
            if (t < first || (t - first) % r.period !== 0) continue;
            due.push(r.key);
            if (combine && r.batchable) {
                batchCount += r.count;
                batchIn += r.inTok * r.count;
                batchOut += r.outCap * r.count;
                singleBatchPricing = r.pricing || pricing;
            } else {
                const ri = r.inTok * r.count; const ro = r.outCap * r.count;
                inT += ri; outT += ro; calls += r.count;
                turnCost += calcCost({ inTok: ri, outTok: ro }, r.pricing || pricing);
                if (r.isBackground !== false) { bgCalls += r.count; bgInT += ri; bgOutT += ro; bgTotal += ri + ro; }
            }
        }
        let combinedSaved = 0;
        if (batchCount === 1) {
            inT += batchIn; outT += batchOut; calls += 1; bgCalls += 1; bgInT += batchIn; bgOutT += batchOut; bgTotal += batchIn + batchOut;
            turnCost += calcCost({ inTok: batchIn, outTok: batchOut }, singleBatchPricing || pricing);
        } else if (batchCount >= 2) {
            const cIn = Math.max(combinedIn, Math.round(batchIn / batchCount));
            const cOut = combinedMax > 0 ? Math.min(combinedMax, batchOut) : batchOut;
            combinedSaved = Math.max(0, (batchIn + batchOut) - (cIn + cOut));
            inT += cIn; outT += cOut; calls += 1; bgCalls += 1; bgInT += cIn; bgOutT += cOut; bgTotal += cIn + cOut;
            turnCost += calcCost({ inTok: cIn, outTok: cOut }, combinedPricing || pricing);
        }
        const total = inT + outT;
        perTurn.push({ t, inT, outT, total, calls, bgCalls, bgInT, bgOutT, bgTotal, combined: batchCount >= 2, combinedSaved, uncombinedTotal: total + combinedSaved, cost: turnCost, due });
    }
    const empty = { t: 0, inT: 0, outT: 0, total: 0, calls: 0, bgCalls: 0, bgInT: 0, bgOutT: 0, bgTotal: 0, cost: 0, due: [] };
    const worst = perTurn.reduce((a, b) => b.total > a.total ? b : a, empty);
    const worstBg = perTurn.reduce((a, b) => b.bgTotal > a.bgTotal ? b : a, empty);
    return { perTurn, worst, worstBg };
}

export function buildBudgetModel({
    s, m = null, chatLen = 0, sharedFeeds = [], memoryPeople = null, memoryTokensFn = null,
    offscreenOn = false, offscreenMax = 0, ruleUsesAi = null, injected = 0, spend = null,
    presentIds = [], activePov = '', loreSourcesOn = 0, styleWorld = '',
} = {}) {
    const ai = (s && s.ai) || {};
    const bCfg = (s && s.budget) || {};
    const pricing = (s && s.usage) || {};
    const rawBy = (m && m.usage && m.usage.byKind) || {};
    const by = rawBy.assist ? Object.assign({}, rawBy, { suggest: mergeKindStat(rawBy.suggest, rawBy.assist) }) : rawBy;
    const turn = (m && Number(m.turn)) || 0;
    const paused = !!ai.pauseBackground;
    const aiOn = !!(s && ai.enabled !== false && s.enabled !== false);
    const dayTurns = Math.max(1, Math.round(Number(bCfg.dayTurns) || 10));
    const combine = ((s && s.automations) || {}).combine !== false;
    const effCombinedMax = readCombinedMax(s);
    const avgIn = k => { const b = by[normalizeKind(k)]; return b && b.calls ? Math.round(b.inTok / b.calls) : kindMeta(k).defaultIn; };
    const appSourceId = x => (x && x.source && typeof x.source === 'object' ? String(x.source.appId || x.source.app || '').trim() : '');
    const effItemCap = (x, baseCap, hasGlobalOv = false) => {
        const hardMax = pos(x && x.maxTokens);
        const ownTok = pos(x && x.tokens);
        const raw = hasGlobalOv ? baseCap : (hardMax > 0 ? (ownTok || hardMax) : Math.max(baseCap, ownTok));
        return hardMax > 0 ? Math.min(raw, hardMax) : raw;
    };
    const usesAi = typeof ruleUsesAi === 'function' ? ruleUsesAi : r => !['flag', 'notify'].includes((r && r.then && r.then.action) || '') && !((r && r.then && r.then.action) === 'photo' && r.then.where === 'roll');
    const rows = [];
    const add = (key, label, period, count, outCap, extra = {}) => {
        const p = Math.max(1, Math.round(Number(period) || 0));
        const cnt = Math.round(Number(count) || 0);
        if (!(p > 0) || !(cnt > 0)) return;
        const meta = kindMeta(key);
        const isBg = extra.isBackground !== undefined ? !!extra.isBackground : meta.isBackground;
        const inTok = extra.inTok != null ? extra.inTok : avgIn(key);
        const stat = by[meta.key] || {};
        const rt = resolveAiRoute(s, meta.key);
        const rowPricing = extra.pricing || rt.pricing;
        rows.push(Object.assign({
            key, kind: meta.key, label, period: p, count: cnt, inTok, outCap,
            worst: (inTok + outCap) * cnt,
            nextDueIn: extra.nextDueIn != null ? Math.max(1, Math.round(extra.nextDueIn)) : p,
            tier: rt.tier,
            pricing: rowPricing,
            isFree: !!(rowPricing && rowPricing.isFree),
            isBackground: isBg,
            batchable: extra.batchable !== undefined ? !!extra.batchable : meta.batchable,
            paused: isBg && paused,
            inSource: stat.calls > 0 ? (stat.actualCalls > 0 ? 'avg' : 'est') : 'default',
            cost: calcCost({ inTok: inTok * cnt, outTok: outCap * cnt }, rowPricing),
        }, extra));
    };

    if (aiOn) {
        if (ai.auto) {
            add('expand', 'Phone screens from <phone> tags', 1, 1, getKindCap(s, 'expand', 0, { m }), { nextDueIn: 1, isBackground: false, note: 'each narrator reply with a phone tag (not paused by background pause)' });
        }
        const ws = s.watcher || {};
        if ((ws.mode || 'auto') !== 'off') {
            const wp = Math.max(1, Number(ws.every) || 5);
            const wSince = (m && m.watcher && Number(m.watcher.since)) || 0;
            const wNext = Math.max(1, wp - wSince);
            add('watcher', 'Continuity watcher', wp, 1, getKindCap(s, 'watcher', 0, { m }), { nextDueIn: wNext, periodPath: 'watcher.every', schedKind: 'elapsed', elapsed: wSince });
            if ((s.canon || {}).check !== false && styleWorld !== 'whimsical') {
                add('canon', 'Conflict check', wp, 1, getKindCap(s, 'canon', 0, { m }), { nextDueIn: wNext, schedKind: 'elapsed', elapsed: wSince, note: 'only when watcher applies a change' });
            }
        }
        const enEvents = ((m && m.events) || []).filter(e => e && e.enabled && e.mode !== 'suggest');
        if (s.events && s.events.enabled && enEvents.length) {
            const cnt = Math.min(enEvents.length, Math.max(1, Number(s.events.perTurn) || 1));
            const baseEvCap = getKindCap(s, 'events', 0, { m });
            const hasEvOv = pos((ai.tokensByKind || {}).events) > 0;
            const evCap = Math.max(...enEvents.map(e => effItemCap(e, baseEvCap, hasEvOv)));
            const appEvCount = enEvents.filter(e => !!appSourceId(e)).length;
            add('events', 'Events', 1, cnt, evCap, {
                nextDueIn: 1, appCount: appEvCount,
                note: `${enEvents.length} enabled${appEvCount ? ` (${appEvCount} from apps)` : ''} · only when due`,
            });
            if (loreSourcesOn > 0) {
                add('lore', 'Lorebook drafts', 1, 1, getKindCap(s, 'lore', 0, { m }), { nextDueIn: 1, note: `${loreSourcesOn} source${loreSourcesOn === 1 ? '' : 's'} on · after events/quests` });
            }
        }
        const castList = m && m.cast ? Object.values(m.cast).filter(Boolean) : [];
        const outProfiles = castList.filter(c => c.outreach && c.outreach.enabled);
        if (s.outreach && s.outreach.enabled && outProfiles.length) {
            const presSet = new Set(presentIds || []);
            const isOff = c => (c.kind || 'character') !== 'entity' && !presSet.has(c.id) && c.id !== activePov;
            const offList = outProfiles.filter(isOff);
            const onList = outProfiles.filter(c => !isOff(c));
            const perTurn = Math.max(1, Number(s.outreach.perTurn) || 1);
            if (onList.length) {
                const baseOutCap = getKindCap(s, 'outreach', 0, { m });
                const outCap = pos((ai.tokensByKind || {}).outreach) > 0 ? baseOutCap : Math.max(baseOutCap, ...onList.map(c => pos(c.outreach && c.outreach.tokens)));
                add('outreach', 'Outreach', 1, Math.min(perTurn, onList.length), outCap, { nextDueIn: 1, note: `${onList.length} in-scene/entity profile${onList.length === 1 ? '' : 's'}` });
            }
            if (offList.length) {
                const rem = onList.length ? Math.max(0, perTurn - Math.min(perTurn, onList.length)) : Math.min(perTurn, offList.length);
                if (rem > 0) {
                    add('presence', 'Off-scene outreach', 1, rem, getKindCap(s, 'presence', getKindCap(s, 'outreach', 0, { m }), { m }), { nextDueIn: 1, batchable: false, note: `${offList.length} off-scene profile${offList.length === 1 ? '' : 's'} (isolated, not batched)` });
                } else {
                    const last = rows[rows.length - 1];
                    if (last && last.key === 'outreach') last.note += ` · +${offList.length} off-scene (shares cap of ${perTurn}/turn)`;
                }
            }
            const myst = outProfiles.filter(c => c.kind === 'mystery' && c.mystery && c.mystery.decide === 'ai' && Number(c.mystery.developEvery) > 0);
            if (myst.length) {
                const minDev = Math.min(...myst.map(c => {
                    const o = c.outreach || {};
                    const op = o.schedule === 'every' ? Math.max(1, Number(o.every) || 6) : Math.max(1, Number(o.cooldownTurns) || 4);
                    return op * Math.max(1, Number(c.mystery.developEvery) || 3);
                }));
                add('mystery', 'Mystery planning', minDev, 1, getKindCap(s, 'mystery', 0, { m }), { nextDueIn: minDev, note: `${myst.length} AI-planned mystery profile${myst.length === 1 ? '' : 's'}` });
            }
        }
        const aiRules = ((m && m.rules) || []).filter(r => r && r.enabled !== false && usesAi(r));
        if (s.rules && s.rules.enabled && aiRules.length) {
            const cnt = Math.min(aiRules.length, Math.max(1, Number(s.rules.perTurn) || 1));
            const baseRuleCap = getKindCap(s, 'rules', 0, { m });
            const hasRuleOv = pos((ai.tokensByKind || {}).rules) > 0;
            const ruleCap = Math.max(...aiRules.map(r => effItemCap(r, baseRuleCap, hasRuleOv)));
            const appRuleCount = aiRules.filter(r => !!appSourceId(r)).length;
            add('rules', 'IF/THEN rules (AI)', 1, cnt, ruleCap, {
                nextDueIn: 1, appCount: appRuleCount,
                note: `${aiRules.length} AI rule${aiRules.length === 1 ? '' : 's'}${appRuleCount ? ` (${appRuleCount} from apps)` : ''} · no-AI rules excluded`,
            });
        }
        const curDay = (m && m.clock && m.clock.day != null && Number.isFinite(Number(m.clock.day))) ? Number(m.clock.day) : null;
        ((m && m.appCadence) || []).filter(c => c && c.enabled && !c.paused && Number(c.every) > 0).forEach(c => {
            const isDay = c.unit === 'days' || c.unit === 'day' || c.unit === 'storyDays';
            const rawEvery = Math.max(1, Math.round(Number(c.every) || (isDay ? 1 : 5)));
            const cp = isDay ? rawEvery * dayTurns : Math.max(1, Number(c.every) || 5);
            const srcApp = appSourceId(c);
            const isSub = isSubCadence(c);
            const hardMax = pos(c.maxTokens);
            const label = isSub
                ? `Newsletter: ${c.label || c.name || c.space || srcApp || c.id}`
                : `App activity: ${c.space}${c.who && c.who !== 'ai' ? ' · ' + String(c.who).replace(/^(net|grp):/, '') : ''}`;
            const noteParts = [];
            if (srcApp) noteParts.push(`from app ${srcApp}`);
            if (isDay) noteParts.push(`every ${rawEvery} day${rawEvery === 1 ? '' : 's'} (~${cp} msgs)`);
            if (hardMax > 0) noteParts.push(`cap ≤${hardMax} tok`);
            let dayNextDue = cp;
            if (isDay && curDay !== null && c.lastDay != null && Number.isFinite(Number(c.lastDay))) {
                const remDays = rawEvery - Math.max(0, curDay - Number(c.lastDay));
                dayNextDue = remDays <= 0 ? 1 : Math.max(1, Math.round(remDays * dayTurns));
            }
            const subRt = isSub ? resolveAiRoute(s, 'app-ai') : null;
            const subStat = isSub ? (by['app-ai'] || {}) : null;
            const subExtra = isSub ? {
                batchable: false,
                tier: subRt.tier,
                pricing: subRt.pricing,
                inTok: avgIn('app-ai'),
                inSource: subStat.calls > 0 ? (subStat.actualCalls > 0 ? 'avg' : 'est') : 'default',
                isSubscription: true,
            } : {};
            add('cadence:' + c.id, label, cp, 1, getKindCap(s, 'cadence:' + c.id, c.tokens, { m }), Object.assign({
                cadence: c.id, nextDueIn: isDay ? dayNextDue : dueFromLast(cp, c.last, turn, true), periodPath: isDay ? '' : 'cadence:' + c.id, schedKind: isDay ? '' : 'last', last: c.last,
            }, subExtra, srcApp ? { sourceAppId: srcApp, isAppOwned: true, isSubscription: isSub } : {}, hardMax > 0 ? { maxTokens: hardMax } : {}, noteParts.length ? { note: noteParts.join(' · ') } : {}));
        });
        const cp = s.copilot || {};
        if (cp.mode && cp.mode !== 'off') {
            const cEvery = Math.max(1, Number(cp.every) || 3);
            const cNext = dueFromModulo(cEvery, turn);
            if (cp.ai) {
                add('copilot', 'Co-pilot ideas (AI)', cEvery, 1, getKindCap(s, 'copilot', 0, { m }), { nextDueIn: cNext, periodPath: 'copilot.every', schedKind: 'modulo', note: cp.mode === 'auto' ? 'autopilot also runs the top idea' : '' });
            }
            if (cp.mode === 'auto') {
                add('copilot:auto', 'Co-pilot autopilot action', cEvery, 1, getKindCap(s, 'actions', 0, { m }), { nextDueIn: cNext, periodPath: cp.ai ? '' : 'copilot.every', schedKind: 'modulo', isBackground: true, note: 'runs the top idea automatically' });
            }
        }
        const mo = s.memories || {};
        const mPeople = Array.isArray(memoryPeople) ? memoryPeople : memPeopleOf(m);
        if (mo.enabled && mPeople.length) {
            const everyMsgs = Math.max(1, Number(mo.every) || 6);
            const mPeriod = Math.max(1, Math.ceil(everyMsgs / 2));
            const cursor = m && m.memCursor != null ? Math.min(Number(m.memCursor), chatLen) : Math.max(0, chatLen - 1);
            const elapsedMsgs = Math.max(0, chatLen - cursor);
            const remMsgs = Math.max(0, everyMsgs - elapsedMsgs);
            const mNext = Math.max(1, Math.ceil(remMsgs / 2));
            const perChar = !!mo.perChar;
            const cnt = perChar ? Math.min(8, mPeople.length) : 1;
            const fallbackCap = memDefaultCap(s, mPeople, memoryTokensFn);
            add('memories', `Character memories (${mPeople.length} ${mPeople.length === 1 ? 'person' : 'people'})`, mPeriod, cnt, getKindCap(s, 'memories', fallbackCap, { m }), {
                memOff: true, nextDueIn: mNext, periodPath: 'memories.every', periodScale: 2, schedKind: 'msgs', elapsedMsgs,
                minCap: 100 * (perChar ? 1 : mPeople.length) + 150,
                note: `${everyMsgs} chat msgs ≈ every ${mPeriod} turn${mPeriod === 1 ? '' : 's'}${perChar ? ' · 1 call/person' : ''}`,
            });
        }
        const ol = s.offscreenLife || {};
        if (ol.enabled) {
            const op = Math.max(1, Number(ol.every) || 6);
            add('offscreen-life', `Live off-screen phones (${ol.maxPeople || 2} away)`, op, 1, getKindCap(s, 'offscreen-life', 0, { m }), {
                feedOff: true, nextDueIn: dueFromLast(op, m && m.offLifeLast, turn, true), periodPath: 'offscreenLife.every', schedKind: 'last', last: m ? m.offLifeLast : null,
            });
        }
        const wv = s.worldVoice || {};
        if (wv.enabled) {
            const wp = Math.max(1, Number(wv.every) || 4);
            add('feed:world', 'World voice', wp, 1, getKindCap(s, 'feed:world', 0, { m }), {
                feedOff: true, nextDueIn: dueFromLast(wp, m && m.worldLast, turn, true), periodPath: 'worldVoice.every', schedKind: 'last', last: m ? m.worldLast : null,
            });
        }
        const sched = (s.feeds && s.feeds.schedule) || {};
        const feedLast = (m && m.feedLast) || {};
        for (const [k, lab] of sharedFeeds) {
            const f = sched[k]; if (!f || f.mode === 'off') continue;
            const kk = k === 'news' || k === 'forum' ? k : 'feed:' + k;
            const isDay = f.mode === 'day';
            const fp = isDay ? dayTurns : Math.max(1, Number(f.every) || 10);
            add(kk, `${lab} (${isDay ? 'daily' : 'every ' + fp + ' msgs'})`, fp, 1, getKindCap(s, kk, f.tokens, { m }), {
                feed: k,
                nextDueIn: isDay ? dayTurns : dueFromLast(fp, feedLast[k], turn, true),
                periodPath: isDay ? '' : `feeds.schedule.${k}.every`,
                schedKind: isDay ? '' : 'last', last: feedLast[k],
                note: isDay ? `counted as every ${dayTurns} messages` : '',
            });
        }
        if (offscreenOn && Number(offscreenMax) > 0) {
            add('offscreen', 'Daily off-screen summary', dayTurns, Math.round(Number(offscreenMax)), getKindCap(s, 'offscreen', 0, { m }), { nextDueIn: dayTurns, note: `once per story day (~${dayTurns} messages), no phone screens` });
        }
        if (s.story && s.story.queueStyle === 'woven') {
            add('weave', 'Woven hand-off', 1, 1, getKindCap(s, 'weave', 0, { m }), { nextDueIn: 1, note: 'when the Story Queue changes' });
        }
        const im = s.images || {};
        if (im.enabled && im.approval !== 'manual' && im.promptMode === 'ai') {
            add('pictures', 'Auto picture prompts', 1, 1, getKindCap(s, 'pictures', 0, { m }), { nextDueIn: 1, isBackground: true, note: im.approval === 'ask' ? 'only after you approve a picture' : 'when a new photo slot appears' });
        }
    }

    const appAutomations = [];
    {
        const cadRt = resolveAiRoute(s, 'cadence');
        const cadIn = avgIn('cadence');
        const subRt = resolveAiRoute(s, 'app-ai');
        const subIn = avgIn('app-ai');
        for (const c of (m && m.appCadence) || []) {
            const appId = appSourceId(c); if (!appId) continue;
            const isSub = isSubCadence(c);
            const isDay = c.unit === 'days' || c.unit === 'day' || c.unit === 'storyDays';
            const outCap = getKindCap(s, 'cadence:' + c.id, c.tokens, { m });
            const rawP = Number(c.every) > 0 ? Math.max(1, Math.round(Number(c.every))) : 0;
            const period = isDay ? rawP * dayTurns : rawP;
            const rt = isSub ? subRt : cadRt;
            const inTok = isSub ? subIn : cadIn;
            appAutomations.push({
                kind: isSub ? 'newsletter' : 'cadence', id: c.id, appId,
                label: String(c.label || c.name || c.space || c.id || appId),
                enabled: !!c.enabled && Number(c.every) > 0,
                paused: !!c.paused || paused, itemPaused: !!c.paused, bgPaused: !!paused,
                batchable: !isSub,
                period, maxTokens: pos(c.maxTokens) || 0, inTok, outCap,
                tier: rt.tier, cost: calcCost({ inTok, outTok: outCap }, rt.pricing),
                rowKey: 'cadence:' + c.id,
            });
        }
        const evRt = resolveAiRoute(s, 'events');
        const evIn = avgIn('events');
        const baseEvCap = getKindCap(s, 'events', 0, { m });
        const hasEvOv = pos((ai.tokensByKind || {}).events) > 0;
        for (const e of (m && m.events) || []) {
            const appId = appSourceId(e); if (!appId) continue;
            const outCap = effItemCap(e, baseEvCap, hasEvOv);
            appAutomations.push({
                kind: 'event', id: e.id, appId,
                label: String(e.name || e.id || appId),
                enabled: !!(e.enabled && e.mode !== 'suggest' && s && s.events && s.events.enabled),
                paused, itemPaused: !!e.paused, bgPaused: !!paused,
                period: 1, maxTokens: pos(e.maxTokens) || 0, outCap,
                tier: evRt.tier, cost: calcCost({ inTok: evIn, outTok: outCap }, evRt.pricing),
                rowKey: 'events',
            });
        }
        const ruRt = resolveAiRoute(s, 'rules');
        const ruIn = avgIn('rules');
        const baseRuCap = getKindCap(s, 'rules', 0, { m });
        const hasRuOv = pos((ai.tokensByKind || {}).rules) > 0;
        for (const r of (m && m.rules) || []) {
            const appId = appSourceId(r); if (!appId || !usesAi(r)) continue;
            const outCap = effItemCap(r, baseRuCap, hasRuOv);
            appAutomations.push({
                kind: 'rule', id: r.id, appId,
                label: String(r.name || r.id || appId),
                enabled: !!(r.enabled !== false && s && s.rules && s.rules.enabled),
                paused, itemPaused: !!r.paused, bgPaused: !!paused,
                period: 1, maxTokens: pos(r.maxTokens) || 0, outCap,
                tier: ruRt.tier, cost: calcCost({ inTok: ruIn, outTok: outCap }, ruRt.pricing),
                rowKey: 'rules',
            });
        }
    }

    const horizon = Math.min(60, Math.max(1, Math.round(Number(bCfg.horizon) || 12)));
    const combinedIn = avgIn('combined');
    const combinedPricing = resolveTierPricing(s, 'combined', { asKind: true });
    const simOpts = { horizon, combine, combinedMax: effCombinedMax, combinedIn, pricing, combinedPricing };
    const { perTurn, worst, worstBg } = simulateTurns(rows, simOpts);
    const beyondHorizon = rows.filter(r => !r.paused && (r.period > horizon || r.nextDueIn > horizon));
    const sum = (n, field = 'total') => perTurn.slice(0, n).reduce((a, b) => a + (b[field] || 0), 0);
    const total = sum(horizon, 'total');
    const totalCost = sum(horizon, 'cost');
    const after1 = perTurn[0] ? perTurn[0].total : 0;
    const after1Bg = perTurn[0] ? perTurn[0].bgTotal : 0;
    const after1Cost = perTurn[0] ? perTurn[0].cost : 0;

    const tk = ai.tokensByKind || {};
    const mPeopleAll = Array.isArray(memoryPeople) ? memoryPeople : memPeopleOf(m);
    const allKindRows = CALL_KIND_LIST.map(meta => {
        const st = by[meta.key] || {};
        const runs = Number(st.calls) || 0;
        const actualCalls = Number(st.actualCalls) || 0;
        const estCalls = Math.max(Number(st.estCalls) || 0, Math.max(0, runs - actualCalls));
        const inTok = st.inTok || 0; const outTok = st.outTok || 0; const cachedTok = st.cachedTok || 0;
        const cap = meta.key === 'combined'
            ? effCombinedMax
            : getKindCap(s, meta.key, meta.key === 'memories' ? memDefaultCap(s, mPeopleAll, memoryTokensFn) : 0, { m });
        const hasOverride = meta.key === 'memories'
            ? (pos(tk.memories) > 0 || mPeopleAll.some(c => (Number(c.memories && c.memories.tokens) || 400) !== 400))
            : (meta.settingsPath ? (cap !== meta.defaultCap || pos(tk[meta.key]) > 0) : pos(tk[meta.key]) > 0);
        const kTier = meta.key === 'vision' ? 'vision settings' : resolveAiRoute(s, meta.key).tier;
        const kPricing = resolveTierPricing(s, meta.key === 'vision' ? 'vision' : kTier);
        return {
            key: meta.key, label: meta.label, desc: meta.desc,
            isBackground: meta.isBackground, defaultCap: meta.defaultCap, cap, hasOverride,
            settingsPath: meta.settingsPath, tier: kTier, isFree: !!kPricing.isFree,
            multiCallNote: meta.multiCallNote,
            runs, inTok, outTok, cachedTok, reasoningTok: st.reasoningTok || 0,
            avgIn: runs ? Math.round(inTok / runs) : meta.defaultIn,
            avgOut: runs ? Math.round(outTok / runs) : 0,
            actualCalls, estCalls,
            failedCalls: st.failedCalls || 0, retries: st.retries || 0,
            cost: calcKindStatCost(meta.key, st, s),
        };
    });
    const onRequestRows = allKindRows.filter(r => !r.isBackground || r.key === 'backlog');
    const u = m && m.usage ? Object.assign(emptyUsage(m.usage.since), m.usage) : emptyUsage();
    u.estCalls = Math.max(Number(u.estCalls) || 0, Math.max(0, (Number(u.calls) || 0) - (Number(u.actualCalls) || 0)));
    const usageCost = calcUsageCost(u, s);
    const tierPricing = Object.fromEntries(AI_TIERS.map(t => [t, resolveTierPricing(s, t)]));

    return {
        rows, onRequestRows, allKindRows, beyondHorizon, appAutomations,
        perTurn, worst, worstBg, turn,
        after1, after1Bg, after1Cost, after2: sum(2),
        horizon, dayTurns, total, totalCost,
        avg: Math.round(total / Math.max(1, horizon)),
        avgCost: totalCost / Math.max(1, horizon),
        worstCost: worst.cost || 0,
        limit: Math.max(0, Number(bCfg.perMessage) || 0),
        maxCallsPerTurn: Math.max(0, Math.round(Number(bCfg.maxCallsPerTurn) || 0)),
        overflow: bCfg.overflow || 'defer',
        combine, combinedMax: effCombinedMax, combinedIn,
        paused, pausedCount: rows.filter(r => r.paused).length,
        afterReply: !!((s && s.automations) || {}).afterReply,
        injected: Math.max(0, Math.round(Number(injected) || 0)),
        injectedCost: calcCost({ inTok: injected }, pricing),
        pricing, tierPricing, combinedPricing,
        usage: Object.assign({}, u, { cost: usageCost }),
        spend: Object.assign({ tokens: 0, calls: 0, waited: 0, bgTokens: 0, bgReserved: 0, bgCalls: 0, userTokens: 0, userCalls: 0 }, spend || {}),
        deferredCount: m && Array.isArray(m.deferred) ? m.deferred.length : 0,
        log: ((m && m.callLog) || []).slice(-50).reverse(),
    };
}

/**
 * Preview (without mutating) proportional reply-cap scaling and optional cadence spacing
 * so the busiest projected message fits within `model.limit`.
 */
const nextDueForPeriod = (r, cand, origP, origNext, turn) => {
    if (r.schedKind === 'modulo') return dueFromModulo(cand, turn);
    if (r.schedKind === 'last') return dueFromLast(cand, r.last, turn, true);
    if (r.schedKind === 'elapsed') return Math.max(1, cand - (Number(r.elapsed) || 0));
    if (r.schedKind === 'msgs') {
        const sc = r.periodScale || 2;
        return Math.max(1, Math.ceil(Math.max(0, cand * sc - (Number(r.elapsedMsgs) || 0)) / sc));
    }
    return origNext + (cand - origP);
};
const pairedKeyOf = key => (key === 'watcher' ? 'canon' : key === 'copilot' ? 'copilot:auto' : '');

export function planBudgetAdjust(model, { allowSpacing = false } = {}) {
    const L = Math.max(0, Number(model && model.limit) || 0);
    const simOpts = { horizon: model && model.horizon, combine: model && model.combine, combinedMax: model && model.combinedMax, combinedIn: model && model.combinedIn, pricing: (model && model.pricing) || {}, combinedPricing: (model && model.combinedPricing) || null };
    const work = ((model && model.rows) || []).map(r => Object.assign({}, r));
    const turn = (model && Number(model.turn)) || 0;
    const beforeWorst = (model && model.worstBg && model.worstBg.bgTotal != null)
        ? model.worstBg.bgTotal
        : (work.length ? simulateTurns(work, simOpts).worstBg.bgTotal : ((model && model.worst && (model.worst.bgTotal ?? model.worst.total)) || 0));
    if (!L) return { ok: false, fits: false, factor: 1, changes: [], spacingChanges: [], beforeWorst, afterWorst: beforeWorst, reason: 'Set a ceiling per message first.' };
    if (!beforeWorst || beforeWorst <= L) return { ok: true, fits: true, factor: 1, changes: [], spacingChanges: [], beforeWorst, afterWorst: beforeWorst, reason: 'Background calls are already under the ceiling: nothing to change.' };

    const spacingMap = new Map();

    if (allowSpacing) {
        for (let iter = 0; iter < 12; iter++) {
            const cur = simulateTurns(work, simOpts).worstBg;
            if (cur.bgTotal <= L) break;
            const dueKeys = new Set(cur.due || []);
            let best = null;
            for (const r of work) {
                if (r.paused || r.isBackground === false || !r.periodPath || !dueKeys.has(r.key)) continue;
                const origP = r.period; const origNext = r.nextDueIn;
                const maxP = Math.min(60, Math.max(origP * 2, origP + 6));
                const pk = pairedKeyOf(r.key);
                const paired = pk ? work.find(x => x.key === pk) : null;
                for (let cand = origP + 1; cand <= maxP; cand++) {
                    const delta = cand - origP;
                    const candNext = nextDueForPeriod(r, cand, origP, origNext, turn);
                    if (origNext <= simOpts.horizon && candNext > simOpts.horizon) continue;
                    r.period = cand; r.nextDueIn = candNext;
                    const pP = paired && paired.period; const pN = paired && paired.nextDueIn;
                    if (paired) { paired.period = cand; paired.nextDueIn = candNext; }
                    const w2 = simulateTurns(work, simOpts).worstBg.bgTotal;
                    if (paired) { paired.period = pP; paired.nextDueIn = pN; }
                    r.period = origP; r.nextDueIn = origNext;
                    if (w2 < cur.bgTotal && (!best || w2 < best.worst || (w2 === best.worst && delta < best.delta))) {
                        best = { row: r, cand, candNext, delta, worst: w2 };
                    }
                }
            }
            if (!best) break;
            const r = best.row;
            const prev = spacingMap.get(r.key) || { key: r.key, label: r.label, path: r.periodPath, scale: r.periodScale || 1, from: r.period, to: r.period };
            r.period = best.cand; r.nextDueIn = best.candNext;
            prev.to = best.cand;
            prev.fromValue = prev.from * prev.scale;
            prev.toValue = prev.to * prev.scale;
            spacingMap.set(r.key, prev);
            const pk = pairedKeyOf(r.key);
            if (pk) {
                const paired = work.find(x => x.key === pk);
                if (paired) { paired.period = r.period; paired.nextDueIn = r.nextDueIn; }
            }
        }
    }

    const afterSpace = simulateTurns(work, simOpts).worstBg;
    const changes = [];
    let factor = 1;
    let nextCombinedMax = simOpts.combinedMax;
    if (afterSpace.bgTotal > L) {
        const dueSet = new Set(afterSpace.due || []);
        const fixedOut = work.filter(r => !r.paused && r.isBackground !== false && r.key === 'copilot:auto' && dueSet.has(r.key)).reduce((a, r) => a + r.outCap * r.count, 0);
        const scalableOut = Math.max(0, afterSpace.bgOutT - fixedOut);
        const rawF = scalableOut > 0 ? (L - afterSpace.bgInT - fixedOut) / scalableOut : 0;
        if (rawF > 0.15 && rawF < 1) {
            factor = rawF;
            const seen = new Set();
            for (const r of work) {
                if (r.paused || r.isBackground === false || r.key === 'copilot:auto') continue;
                const floor = Math.max(200, Number(r.minCap) || 200);
                const nv = Math.max(floor, Math.floor(r.outCap * factor / 50) * 50);
                if (nv < r.outCap) {
                    if (!seen.has(r.key)) { seen.add(r.key); changes.push({ key: r.key, label: r.label, from: r.outCap, to: nv }); }
                    r.outCap = nv;
                }
            }
            if (simOpts.combine && simOpts.combinedMax > 0) {
                const nc = Math.max(400, Math.floor(simOpts.combinedMax * factor / 50) * 50);
                if (nc < simOpts.combinedMax) {
                    changes.push({ key: 'combined', label: 'Combined automation batch', from: simOpts.combinedMax, to: nc });
                    nextCombinedMax = nc;
                }
            }
        } else if (rawF <= 0.15) {
            factor = Math.max(0, rawF);
        }
    }

    const finalSim = simulateTurns(work, Object.assign({}, simOpts, { combinedMax: nextCombinedMax }));
    const afterWorst = finalSim.worstBg.bgTotal;
    const fits = afterWorst <= L;
    const spacingChanges = [...spacingMap.values()];
    let reason = '';
    if (fits) {
        const parts = [];
        if (spacingChanges.length) parts.push(`spaced ${spacingChanges.length} cadence${spacingChanges.length === 1 ? '' : 's'}`);
        if (changes.length) parts.push(`scaled ${changes.length} reply cap${changes.length === 1 ? '' : 's'} to ~${Math.round(factor * 100)}%`);
        reason = `Fits under ${L} background tokens (${parts.join(' and ') || 'no changes'}).`;
    } else if (!changes.length) {
        reason = `Background prompts alone on the busiest message take ~${afterSpace.bgInT} tokens, so reply caps cannot bring it under ${L}.${allowSpacing ? ' Raise the ceiling, lower context messages, or turn off some calls.' : ' Try enabling "Also space out cadences", lowering context messages, or raising the ceiling.'}`;
    } else {
        reason = `After the minimum reply floor, the busiest background message is still ~${afterWorst} tokens (ceiling ${L}).${allowSpacing ? ' Raise the ceiling or turn off a call.' : ' Try enabling "Also space out cadences" or raising the ceiling.'}`;
    }
    return { ok: fits || changes.length > 0 || spacingChanges.length > 0, fits, factor, changes, spacingChanges, beforeWorst, afterWorst, reason };
}

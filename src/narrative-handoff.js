// Narrative Voice, POV & Unreliable-Narrator Prompt Handoff:
// per-character `c.narrative` normalization, narrator injection, channel-aware
// Phone Comms guidance, standalone POV-header detection, 0-token previews, and
// lean host-level helpers (keeping index.js compact and ESM imports acyclic).

import { stripHiddenText, detectSecretLeaks, resolveActivePov, wordMatch } from './epistemic.js';
import { containsArcPremise, isBadKey } from './phone-interactions.js';
import { tokGuess, PUBLIC_KINDS, normalizeKind, sliceSafeHead } from './budget.js';
import { isSecretName, containsSecretName, revealedNames, secretOf } from './names.js';
import {
    scrubProseCredentials, stripHiddenTags, flattenHiddenTags,
    maskSensitiveText, collectProposalSources, hiddenMysteryPhrases,
    SPOILER_TAG_RE,
} from './ai-propose.js';
import { parseBunnyBlocks, extractEntryBunnyTags, mergeBunnyTags, matchBunnyTagKeys, stripUnsafeTagBlocks } from './integrations.js';

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)
    && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isSafeKey = k => typeof k === 'string' && k.length > 0 && !isBadKey(k);
const VALID_KINDS = new Set(['character', 'npc', 'entity', 'mystery']);
const kindOfChar = c => (c && VALID_KINDS.has(c.kind) ? c.kind : 'character');

/* ------------------------------------------------------------------ Constants & Field Specs */

export const TXT_VOICE_CAP = 400;
export const NARRATIVE_LORE_ENTRY_CAP = 2000;
export const NARRATIVE_FILL_DEFAULT_SOURCES = Object.freeze(['card', 'lore', 'world', 'tags']);

export const TXT_VOICE_SPEC = Object.freeze({
    key: 'texting',
    label: 'Txt Voice',
    shortLabel: 'Txt Voice',
    promptLabel: 'Txt voice',
    group: 'phone',
    cap: TXT_VOICE_CAP,
    desc: 'How they write on a phone: DMs, group chats, emails, social posts, and forum replies (capitalization, punctuation, abbreviations, emoji/kaomoji, message length, reply pacing, tone). Distinct from spoken voice; sent in written Phone Comms only, never the main narrator prompt.',
    placeholder: 'e.g. lowercase, rapid 3-word bursts, no periods unless annoyed, rare dry emoji',
});

export const NARRATIVE_FIELDS = Object.freeze([
    Object.freeze({
        key: 'voice',
        label: 'Spoken voice & dialogue style',
        shortLabel: 'Spoken voice',
        promptLabel: 'Spoken voice',
        group: 'external',
        cap: 360,
        desc: 'Out-loud dialogue: cadence, diction, register, directness, and verbal habits (distinct from Txt Voice). Shared for active POV and present characters.',
        placeholder: 'e.g. clipped, formal phrasing; answers questions with shorter questions; rarely raises volume',
    }),
    Object.freeze({
        key: 'demeanor',
        label: 'Overall demeanor',
        shortLabel: 'Demeanor',
        promptLabel: 'Demeanor',
        group: 'external',
        cap: 360,
        desc: 'Bearing, energy, posture, outward physical tells, and how they come across to others. Shared for active POV and present characters.',
        placeholder: 'e.g. still posture, watches exits, warm smile that stops short of the eyes, taps thumb when impatient',
    }),
    Object.freeze({
        key: 'proseStyle',
        label: 'Narrative voice & style',
        shortLabel: 'Narrative style',
        promptLabel: 'Prose style',
        group: 'pov',
        cap: 400,
        desc: 'How their "I" writes the page: cadence, syntax, verbosity, tone, humor, and punctuation. Active POV only.',
        placeholder: 'e.g. brisk declarative sentences, dry understated asides, sparse adjectives, tightens under stress',
    }),
    Object.freeze({
        key: 'internalWorld',
        label: 'Internal world',
        shortLabel: 'Internal world',
        promptLabel: 'Internal world',
        group: 'pov',
        cap: 420,
        desc: 'Core drives, preoccupations, fears, emotional defenses, and somatic/inner register (non-spoiler). Active POV only.',
        placeholder: 'e.g. counts debts and obligations; anger registers first as a cold jaw; retreats into logistics',
    }),
    Object.freeze({
        key: 'blindSpots',
        label: 'Blind spots & biases',
        shortLabel: 'Blind spots',
        promptLabel: 'Blind spots',
        group: 'pov',
        cap: 400,
        desc: 'What they misread, deny, minimize, exaggerate, or rationalize (unreliable-narrator distortion). Active POV only.',
        placeholder: 'e.g. reads kindness as leverage, minimizes own exhaustion, assumes quiet people are judging them',
    }),
    Object.freeze({
        key: 'selfImage',
        label: 'Self-image & spin',
        shortLabel: 'Self-image',
        promptLabel: 'Self-image',
        group: 'pov',
        cap: 380,
        desc: 'The story they tell themselves about who they are, and the gap they will not admit. Active POV only.',
        placeholder: 'e.g. insists they are the reluctant realist only helping out, never admits craving approval',
    }),
    Object.freeze({
        key: 'lens',
        label: 'Attention lens & metaphors',
        shortLabel: 'Attention lens',
        promptLabel: 'Lens',
        group: 'pov',
        cap: 380,
        desc: 'What they notice first, what they gloss over, and the lived domain their imagery draws from. Active POV only.',
        placeholder: 'e.g. clocks wear on boots, rust, and load-bearing joints; misses decor; thinks in harbor/rigging terms',
    }),
    Object.freeze({
        key: 'quirks',
        label: 'Narrative quirks',
        shortLabel: 'Narrative quirks',
        promptLabel: 'Quirks',
        group: 'pov',
        cap: 360,
        desc: 'Thought loops, digressions, fixations, omissions, pet peeves, and memory/framing habits. Active POV only.',
        placeholder: 'e.g. mentally edits awkward lines afterward, skips past compliments, tracks exact timestamps',
    }),
]);

export const NARRATIVE_EXTERNAL_KEYS = Object.freeze(['voice', 'demeanor']);
export const NARRATIVE_POV_KEYS = Object.freeze(['proseStyle', 'internalWorld', 'blindSpots', 'selfImage', 'lens', 'quirks']);
export const NARRATIVE_FIELD_KEYS = Object.freeze([...NARRATIVE_EXTERNAL_KEYS, ...NARRATIVE_POV_KEYS]);
export const NARRATIVE_FIELD_CAPS = Object.freeze(Object.fromEntries(NARRATIVE_FIELDS.map(f => [f.key, f.cap])));
const NARRATIVE_FIELD_SET = new Set(NARRATIVE_FIELD_KEYS);
const FIELD_BY_KEY = new Map(NARRATIVE_FIELDS.map(f => [f.key, f]));
const POV_DISPLAY_ORDER = Object.freeze(['proseStyle', 'voice', 'demeanor', 'internalWorld', 'blindSpots', 'selfImage', 'lens', 'quirks']);
const POV_DROP_ORDER = Object.freeze(['quirks', 'lens', 'selfImage', 'demeanor', 'blindSpots', 'internalWorld', 'voice', 'proseStyle']);

export const POV_HANDOFF_TIERS = Object.freeze(['now', 'world', 'static']);
export const VOICE_CHANNELS = Object.freeze(['written', 'mixed', 'audio', 'voicememo', 'personal', 'public', 'public-audio', 'none']);
const VOICE_CHANNEL_SET = new Set(VOICE_CHANNELS);

export const DEFAULT_POV_HANDOFF = Object.freeze({
    enabled: true,
    tier: 'now',
    includePov: true,
    includePresent: true,
    maxPresent: 4,
    maxTokens: 320,
    usePersonaFallback: false,
    includeUserAsPresent: true,
    autoDetectHeader: true,
    phoneComms: true,
    phoneCommsInner: true,
    phoneCommsMaxTokens: 260,
    phoneCommsMaxChars: 6,
});

export const defaultPovHandoff = () => Object.assign({}, DEFAULT_POV_HANDOFF);

export const POV_HANDOFF_LIMITS = Object.freeze({
    maxPresent: Object.freeze({ min: 0, max: 8, step: 1 }),
    maxTokens: Object.freeze({ min: 80, max: 1200, step: 20 }),
    phoneCommsMaxTokens: Object.freeze({ min: 60, max: 900, step: 20 }),
    phoneCommsMaxChars: Object.freeze({ min: 1, max: 10, step: 1 }),
});

export const NARRATIVE_VOICE_CONTRAST_GUIDE = [
    'Keep the three voice registers sharply distinct:',
    '- Txt Voice ("texting"): digital writing habits on a phone (capitalization, punctuation, abbreviations, emoji/kaomoji, message length, reply pacing, tone).',
    '- Spoken voice ("voice"): out-loud dialogue (cadence, diction, register, directness, verbal habits).',
    '- Narrative voice & style ("proseStyle"): internal page prose and how their "I" writes (cadence, syntax, verbosity, tone, humor, punctuation).',
    'Translate any BunnyMo/CarrotKernel tags (archetype/dere, species, temperament, flaws, speech, role) alongside lorebook prose into concrete, lived-in details. Let lorebook prose refine broad tags so two characters sharing a tag stay distinct. NEVER paste raw <TAG:...> syntax or bare trope labels into output. NEVER leak secret/spoiler tags, hidden lore entries, locked plot-arc premises, or unrevealed secret names.',
].join('\n');

/* ------------------------------------------------------------------ Text & Slicing Helpers */

const THINK_BLOCK_RE = /<think\b[^>]*\/>|<think\b[^>]*>[\s\S]*?(?:<\/think>|$)/gi;
const THINKING_BLOCK_RE = /<thinking\b[^>]*\/>|<thinking\b[^>]*>[\s\S]*?(?:<\/thinking>|$)/gi;
const FILTER_BLOCK_RE = /<filter\b[^>]*\/>|<filter\b[^>]*>[\s\S]*?(?:<\/filter>|$)/gi;
const HIDDEN_MARKER_ALL_RE = /<\/?(?:think|thinking|filter)\b[^>]*>?/gi;
const COMMENT_BLOCK_RE = /<!--[\s\S]*?(?:-->|$)/g;
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
const BUNNY_BLOCK_ANY_RE = /<BunnymoTags\b[^>]*>[\s\S]*?(?:<\/BunnymoTags>|$)|<\/?BunnymoTags\b[^>]*>/gi;
const RAW_TRAIT_TAG_RE = /<[A-Z][A-Z0-9_-]{1,31}\s*:[^<>\r\n]*>/g;
const ANGLE_TAG_RE = /<[A-Za-z][A-Za-z0-9_-]*:[^<>]*>|<\/?[A-Za-z][A-Za-z0-9_:-]*(?:\s+[^<>]*)?\/?>/g;
const CODE_FENCE_RE = /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g;
const INLINE_PHONE_BLOCK_RE = /^[ \t]*\[\[(?:PHONE|INTERNAL):[^\r\n]*(?:\r?\n(?![ \t]*(?:\r?\n|$))[^\r\n]*)*/gim;
const COMBINING_RE = /[\u0300-\u036f]/g;
const foldText = s => String(s || '').normalize('NFKD').replace(COMBINING_RE, '').toLowerCase();
const TRIVIAL_SECRET_RE = /^(?:none|n\/a|nothing|unknown|tbd|null)$/i;

/** Code-point-safe head slice (never splits a UTF-16 surrogate pair). */
export function sliceCodePoints(str, max) {
    if (typeof str !== 'string' || !str || !(max > 0)) return '';
    const limit = Math.floor(max);
    if (str.length <= limit) return str;
    const pts = Array.from(str);
    return pts.length <= limit ? str : pts.slice(0, limit).join('');
}

function truncateUtf16(str, maxUnits) {
    if (str.length <= maxUnits) return str;
    if (maxUnits <= 1) return maxUnits === 1 ? '…' : '';
    const head = sliceSafeHead(str, maxUnits - 1).trimEnd();
    return head ? `${head}…` : '…';
}

function flattenAllHidden(raw) {
    let out = flattenHiddenTags(String(raw || ''));
    for (let i = 0; i < 16; i++) {
        const next = out.replace(HIDDEN_MARKER_ALL_RE, ' ').replace(/<!--|-->/g, ' ');
        if (next === out) break;
        out = next;
    }
    return out;
}

/**
 * Strip `<think>`, `<thinking>`, `<filter>`, and HTML comment blocks (up to 16 nesting passes),
 * then neutralize any leftover hidden-tag/comment markers. Preserves newlines when requested.
 */
export function stripHiddenBlocks(raw, { preserveNewlines = false } = {}) {
    if (typeof raw !== 'string' || !raw) return '';
    let out = raw;
    for (let i = 0; i < 16; i++) {
        const next = stripHiddenText(out)
            .replace(THINK_BLOCK_RE, '')
            .replace(FILTER_BLOCK_RE, '')
            .replace(THINKING_BLOCK_RE, '')
            .replace(COMMENT_BLOCK_RE, '');
        if (next === out) break;
        out = next;
    }
    out = flattenAllHidden(stripHiddenTags(out)).replace(CONTROL_RE, ' ');
    if (preserveNewlines) return out.replace(/\r\n?/g, '\n');
    return out.replace(/\s+/g, ' ').trim();
}

const cleanHiddenAndControl = raw => stripHiddenBlocks(raw, { preserveNewlines: false });

/** Strip `<think>`, `<thinking>`, and HTML comments while preserving `<filter="notes">` for `readStyleMarks`. */
export function stripReasoningBlocks(raw) {
    if (typeof raw !== 'string' || !raw) return '';
    let out = raw;
    for (let i = 0; i < 12; i++) {
        const next = out
            .replace(COMMENT_BLOCK_RE, ' ')
            .replace(THINKING_BLOCK_RE, ' ')
            .replace(THINK_BLOCK_RE, ' ');
        if (next === out) break;
        out = next;
    }
    return out.replace(/<\/?(?:think|thinking)\b[^>]*>?/gi, ' ').replace(/<!--|-->/g, ' ');
}

function stripHiddenForPov(raw) {
    if (typeof raw !== 'string' || !raw) return '';
    let out = raw;
    for (let i = 0; i < 12; i++) {
        const next = stripHiddenText(
            out
                .replace(CODE_FENCE_RE, ' ')
                .replace(COMMENT_BLOCK_RE, ' ')
                .replace(THINKING_BLOCK_RE, ' ')
                .replace(THINK_BLOCK_RE, ' ')
                .replace(FILTER_BLOCK_RE, ' '),
            { stripPhone: true },
        );
        if (next === out) break;
        out = next;
    }
    return flattenAllHidden(stripHiddenTags(out));
}

function stripAngleTagsLoop(text) {
    let out = String(text || '').replace(BUNNY_BLOCK_ANY_RE, ' ');
    for (let i = 0; i < 16; i++) {
        const next = out.replace(ANGLE_TAG_RE, ' ');
        if (next === out) break;
        out = next;
    }
    ANGLE_TAG_RE.lastIndex = 0;
    if (ANGLE_TAG_RE.test(out)) {
        out = out.replace(/<(?=\/?[A-Za-z])/g, ' ');
    }
    return out;
}

/** Strip raw `<BunnymoTags>` blocks and uppercase `<TAG:Value>` tokens from prose without altering unrelated punctuation/emoticons. */
export function stripRawTraitTags(text) {
    if (typeof text !== 'string' || !text) return '';
    BUNNY_BLOCK_ANY_RE.lastIndex = 0;
    RAW_TRAIT_TAG_RE.lastIndex = 0;
    if (!BUNNY_BLOCK_ANY_RE.test(text) && !RAW_TRAIT_TAG_RE.test(text)) {
        return text.replace(/\s+/g, ' ').trim();
    }
    return text
        .replace(/\u0000/g, ' ')
        .replace(BUNNY_BLOCK_ANY_RE, '\u0000')
        .replace(RAW_TRAIT_TAG_RE, '\u0000')
        .replace(/([,;])\s*(?:\u0000\s*)+([,;])(?=\s|$)/g, '$1')
        .replace(/^\s*(?:\u0000\s*)+[,.;:!?\-–—]+(?=\s|$)\s*/g, '')
        .replace(/\s*[,;]+\s*(?:\u0000\s*)+$/g, '')
        .replace(/\s*(?:\u0000\s*)+([,.;:!?])(?=\s|$)/g, '$1')
        .replace(/\u0000/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/* ------------------------------------------------------------------ Normalization */

/**
 * Normalize a character's `c.narrative` object. Scalar-guarded, `BAD_KEYS`-safe,
 * hidden-tag/control-char cleaned, surrogate-safe capped, and idempotent.
 * Returns `null` when all 8 fields are blank and `enabled !== false` (unless `keepEmpty`).
 */
export function normalizeNarrativeProfile(raw, { keepEmpty = false } = {}) {
    if (!isPlain(raw)) return keepEmpty ? { enabled: true } : null;
    const enabled = !(hasOwn(raw, 'enabled') && raw.enabled === false);
    const out = { enabled };
    let filled = 0;
    for (const f of NARRATIVE_FIELDS) {
        if (!hasOwn(raw, f.key)) continue;
        const v = raw[f.key];
        if (typeof v !== 'string') continue;
        const cleaned = sliceCodePoints(cleanHiddenAndControl(v), f.cap).trim();
        if (cleaned) {
            out[f.key] = cleaned;
            filled++;
        }
    }
    if (!filled && enabled) return keepEmpty ? { enabled: true } : null;
    return out;
}

/** Merge two narrative profiles: `keepRaw` wins on non-blank fields and explicit `enabled`; `dropRaw` fills blanks. */
export function mergeNarrativeProfiles(keepRaw, dropRaw) {
    const k = normalizeNarrativeProfile(keepRaw);
    const d = normalizeNarrativeProfile(dropRaw);
    if (!k && !d) return null;
    const keepExplicit = isPlain(keepRaw) && hasOwn(keepRaw, 'enabled') && typeof keepRaw.enabled === 'boolean';
    const enabled = keepExplicit ? keepRaw.enabled : (k ? k.enabled : (d ? d.enabled : true));
    const merged = { enabled };
    for (const key of NARRATIVE_FIELD_KEYS) {
        const kv = k && hasOwn(k, key) ? k[key] : '';
        const dv = d && hasOwn(d, key) ? d[key] : '';
        if (kv || dv) merged[key] = kv || dv;
    }
    return normalizeNarrativeProfile(merged);
}

/** Normalize `c.narrative` across every cast entry of an imported memory object (stripping entities). */
export function normalizeImportedCastNarrative(target) {
    if (!target || !isPlain(target.cast)) return;
    for (const k of Object.keys(target.cast)) {
        if (!isSafeKey(k)) continue;
        const c = target.cast[k];
        if (!c || typeof c !== 'object' || Array.isArray(c) || !hasOwn(c, 'narrative') || c.narrative === undefined) continue;
        if (kindOfChar(c) === 'entity') { delete c.narrative; continue; }
        const nn = normalizeNarrativeProfile(c.narrative);
        if (nn) c.narrative = nn;
        else delete c.narrative;
    }
}

/** Validate and clamp `DEFAULTS.narrator.povHandoff`. */
export function normalizePovHandoffSettings(raw) {
    const src = isPlain(raw) ? raw : {};
    const bool = (k, d) => (hasOwn(src, k) && typeof src[k] === 'boolean' ? src[k] : d);
    const clampInt = (k, d, lim) => {
        if (!hasOwn(src, k)) return d;
        const v = src[k];
        if (v == null || typeof v === 'boolean' || typeof v === 'object' || typeof v === 'symbol') return d;
        if (typeof v === 'string' && !v.trim()) return d;
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(lim.min, Math.min(lim.max, Math.round(n))) : d;
    };
    const rawTier = hasOwn(src, 'tier') && typeof src.tier === 'string' ? src.tier.trim() : '';
    const tier = POV_HANDOFF_TIERS.includes(rawTier) ? rawTier : DEFAULT_POV_HANDOFF.tier;
    return {
        enabled: bool('enabled', DEFAULT_POV_HANDOFF.enabled),
        tier,
        includePov: bool('includePov', DEFAULT_POV_HANDOFF.includePov),
        includePresent: bool('includePresent', DEFAULT_POV_HANDOFF.includePresent),
        maxPresent: clampInt('maxPresent', DEFAULT_POV_HANDOFF.maxPresent, POV_HANDOFF_LIMITS.maxPresent),
        maxTokens: clampInt('maxTokens', DEFAULT_POV_HANDOFF.maxTokens, POV_HANDOFF_LIMITS.maxTokens),
        usePersonaFallback: bool('usePersonaFallback', DEFAULT_POV_HANDOFF.usePersonaFallback),
        includeUserAsPresent: bool('includeUserAsPresent', DEFAULT_POV_HANDOFF.includeUserAsPresent),
        autoDetectHeader: bool('autoDetectHeader', DEFAULT_POV_HANDOFF.autoDetectHeader),
        phoneComms: bool('phoneComms', DEFAULT_POV_HANDOFF.phoneComms),
        phoneCommsInner: bool('phoneCommsInner', DEFAULT_POV_HANDOFF.phoneCommsInner),
        phoneCommsMaxTokens: clampInt('phoneCommsMaxTokens', DEFAULT_POV_HANDOFF.phoneCommsMaxTokens, POV_HANDOFF_LIMITS.phoneCommsMaxTokens),
        phoneCommsMaxChars: clampInt('phoneCommsMaxChars', DEFAULT_POV_HANDOFF.phoneCommsMaxChars, POV_HANDOFF_LIMITS.phoneCommsMaxChars),
    };
}

const cfgFrom = settings => normalizePovHandoffSettings(
    settings && typeof settings === 'object' && settings.narrator && typeof settings.narrator === 'object'
        ? settings.narrator.povHandoff
        : null,
);

/* ------------------------------------------------------------------ Eligibility */

/** True when a profile must be hidden/excluded from narrative UI, preview, and AI narrative fill. */
export function isNarrativeMasked(c, { id = '' } = {}) {
    if (id && isBadKey(id)) return true;
    if (!c || typeof c !== 'object' || Array.isArray(c)) return true;
    if (typeof c.id === 'string' && c.id && isBadKey(c.id)) return true;
    if (c.hideFromMe === true) return true;
    const k = kindOfChar(c);
    if (k === 'entity') return true;
    if (k === 'mystery' && !(c.mystery && c.mystery.revealed === true)) return true;
    if (c.mystery && c.mystery.hideFromMe === true) return true;
    return false;
}

/** True when a profile may participate in narrative/phone-comms handoff (fail-closed). */
export function isNarrativeEligible(c, { id = '', allowDisabled = false, allowPending = false } = {}) {
    if (isNarrativeMasked(c, { id })) return false;
    if (!allowPending && c.pending === true) return false;
    if (!allowDisabled && isPlain(c.narrative) && c.narrative.enabled === false) return false;
    return true;
}

/* ------------------------------------------------------------------ Sanitization & Spoiler Firewall */

function matchesFoldedPhrase(foldedFlat, phrase, { minLen = 3, skipTrivial = false, alwaysWord = false } = {}) {
    const p = foldText(String(phrase || '')).replace(/\s+/g, ' ').trim();
    if (p.length < minLen) return false;
    if (skipTrivial && TRIVIAL_SECRET_RE.test(p)) return false;
    if (alwaysWord || (p.length <= 6 && !/\s/.test(p))) return wordMatch(foldedFlat, p);
    return foldedFlat.includes(p);
}

function matchesSecretValue(foldedFlat, rawVal, { minFull = 3, skipTrivial = false, alwaysWord = false } = {}) {
    if (!rawVal) return false;
    const list = Array.isArray(rawVal) ? rawVal : [rawVal];
    for (const it of list) {
        const rawStr = String((it && typeof it === 'object' ? (it.text || it.note || '') : it) || '');
        const full = rawStr.replace(/\s+/g, ' ').trim();
        if (matchesFoldedPhrase(foldedFlat, full, { minLen: minFull, skipTrivial, alwaysWord })) return true;
        for (const seg of rawStr.split(/[;\n]+/)) {
            const part = seg.replace(/\s+/g, ' ').trim();
            if (part.length < 4 || part.toLowerCase() === full.toLowerCase()) continue;
            if (matchesFoldedPhrase(foldedFlat, part, { minLen: 4, skipTrivial, alwaysWord })) return true;
        }
    }
    return false;
}

function hasHiddenCharSecret(text, foldedFlat, cast, { audience = [], isPublic = false } = {}) {
    if (!text || !cast || typeof cast !== 'object') return false;
    const aud = Array.isArray(audience) ? audience : [];
    for (const [ck, ch] of Object.entries(cast)) {
        if (!ch || typeof ch !== 'object' || Array.isArray(ch)) continue;
        const isHid = ch.hideFromMe === true || !!(ch.mystery && ch.mystery.hideFromMe === true);
        if (isHid) {
            if (isSecretName(ch, text) || containsSecretName(ch, text)) return true;
        } else if (!ch.id) {
            const sec = secretOf(ch);
            if (sec) {
                const allowed = !isPublic && sec.knowersMayUse && aud.length > 0 && aud.every(id => id === ck || sec.knownBy.includes(id));
                if (!allowed && (isSecretName(ch, text) || containsSecretName(ch, text))) return true;
            }
        }
        if (ch.hideFromMe === true) {
            if (matchesSecretValue(foldedFlat, ch.name, { minFull: 3, skipTrivial: true, alwaysWord: true })) return true;
            if (matchesSecretValue(foldedFlat, ch.handle, { minFull: 3, skipTrivial: true, alwaysWord: true })) return true;
        }
        if (isPublic && ch.persona && ch.persona.secrets) {
            if (matchesSecretValue(foldedFlat, ch.persona.secrets, { minFull: 3, skipTrivial: true })) return true;
        }
    }
    return false;
}

function checkSpoiler(text, m, { audience, isPublic, checkPremise, checkLeaks, checkHidden }) {
    if (!text || !String(text).trim() || !m) return '';
    const premiseFn = typeof checkPremise === 'function' ? checkPremise : containsArcPremise;
    if (premiseFn(m, text)) return 'arc-premise';
    const cast = isPlain(m.cast) ? m.cast : null;
    if (cast) {
        const leakFn = typeof checkLeaks === 'function' ? checkLeaks : detectSecretLeaks;
        const leaks = leakFn(text, cast, { audience, isPublic });
        if (Array.isArray(leaks) && leaks.length > 0) return 'secret-leak';
        const foldedFlat = foldText(text).replace(/\s+/g, ' ').trim();
        if (hasHiddenCharSecret(text, foldedFlat, cast, { audience, isPublic })) return 'secret-leak';
        for (const phrase of hiddenMysteryPhrases(m)) {
            if (matchesFoldedPhrase(foldedFlat, phrase, { minLen: 3 })) return 'secret-leak';
        }
    }
    if (typeof checkHidden === 'function' && checkHidden(m, text)) return 'secret-leak';
    return '';
}

/**
 * Sanitize a single narrative/voice field with fail-closed spoiler checks on both
 * raw (including flattened hidden tags) and cleaned text, plus prose credential scrubbing.
 */
export function sanitizeNarrativeText(raw, {
    m = null,
    settings = null,
    cap = 400,
    audience = [],
    isPublic = false,
    scrub = null,
    checkPremise = null,
    checkLeaks = null,
    checkHidden = null,
    stripTraitTags = false,
    neutralizeBrackets = true,
    stripAngleTags = true,
} = {}) {
    if (typeof raw !== 'string' || !raw.trim()) return { text: '', redacted: false, blocked: false, reason: '' };
    const rawAud = Array.isArray(audience) ? audience : [audience];
    const hasBadAud = rawAud.some(x => !isSafeKey(x));
    const aud = [...new Set(rawAud.filter(isSafeKey))];
    const effPub = !!isPublic || hasBadAud || aud.length === 0;
    const chkOpts = { audience: effPub ? [] : aud, isPublic: effPub, checkPremise, checkLeaks, checkHidden };

    const rawHit = checkSpoiler(raw, m, chkOpts);
    if (rawHit) return { text: '', redacted: true, blocked: true, reason: rawHit };
    const flatRaw = flattenAllHidden(raw);
    if (flatRaw !== raw) {
        const flatHit = checkSpoiler(flatRaw, m, chkOpts);
        if (flatHit) return { text: '', redacted: true, blocked: true, reason: flatHit };
    }

    let out = cleanHiddenAndControl(raw);
    if (!out) return { text: '', redacted: false, blocked: false, reason: '' };
    const postCleanHit = checkSpoiler(out, m, chkOpts);
    if (postCleanHit) return { text: '', redacted: true, blocked: true, reason: postCleanHit };
    if (stripTraitTags) out = stripRawTraitTags(out);

    const scrubFn = typeof scrub === 'function' ? scrub : scrubProseCredentials;
    const beforeScrub = out;
    out = String(scrubFn(out, settings) ?? '');
    let credScrubbed = out !== beforeScrub;

    if (stripAngleTags) {
        out = stripAngleTagsLoop(out);
    }
    out = out.replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim();
    if (!out) return { text: '', redacted: credScrubbed, blocked: false, reason: credScrubbed ? 'credential' : '' };

    // Re-scrub and re-check the full string before bracket neutralization and capping.
    const afterScrub = String(scrubFn(out, settings) ?? '');
    if (afterScrub !== out) {
        credScrubbed = true;
        out = afterScrub.replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim();
    }
    if (!out) return { text: '', redacted: credScrubbed, blocked: false, reason: credScrubbed ? 'credential' : '' };
    const preSliceHit = checkSpoiler(out, m, chkOpts);
    if (preSliceHit) return { text: '', redacted: true, blocked: true, reason: preSliceHit };

    if (neutralizeBrackets) {
        const nb = out.replace(/\[+/g, '(').replace(/\]+/g, ')');
        if (nb !== out) {
            out = nb;
            const nbHit = checkSpoiler(out, m, chkOpts);
            if (nbHit) return { text: '', redacted: true, blocked: true, reason: nbHit };
        }
    }
    const beforeSlice = out;
    if (cap > 0) out = sliceCodePoints(out, cap).trim();
    if (!out) return { text: '', redacted: credScrubbed, blocked: false, reason: credScrubbed ? 'credential' : '' };
    if (out !== beforeSlice) {
        const postSliceHit = checkSpoiler(out, m, chkOpts);
        if (postSliceHit) return { text: '', redacted: true, blocked: true, reason: postSliceHit };
    }
    if (credScrubbed && /^(?:\(redacted\)|\[redacted\])$/i.test(out)) {
        return { text: '', redacted: true, blocked: false, reason: 'credential' };
    }
    return { text: out, redacted: credScrubbed, blocked: false, reason: credScrubbed ? 'credential' : '' };
}

/** Validate and sanitize an AI-proposed narrative field (or `texting` alongside narrative fill). */
export function sanitizeProposedNarrativeField(key, raw, {
    m = null,
    settings = null,
    isTexting = false,
    scrub = null,
    checkPremise = null,
    checkLeaks = null,
    checkHidden = null,
} = {}) {
    if (typeof key !== 'string' || (key && isBadKey(key))) return { ok: false, text: '', reason: 'invalid' };
    const isTxt = !!(isTexting || key === 'texting');
    const cap = isTxt
        ? TXT_VOICE_CAP
        : (hasOwn(NARRATIVE_FIELD_CAPS, key) ? NARRATIVE_FIELD_CAPS[key] : 0);
    if (!cap) return { ok: false, text: '', reason: 'invalid' };
    if (typeof raw !== 'string') return { ok: false, text: '', reason: 'invalid' };
    if (!raw.trim()) return { ok: true, text: '', reason: '' };
    const res = sanitizeNarrativeText(raw, {
        m, settings, cap,
        audience: [], isPublic: true,
        scrub, checkPremise, checkLeaks, checkHidden,
        stripTraitTags: true,
        neutralizeBrackets: isTxt,
        stripAngleTags: true,
    });
    if (res.blocked) return { ok: false, text: '', reason: res.reason };
    return { ok: true, text: res.text, reason: res.reason, redacted: res.redacted };
}

function safeDisplayName(c, id, { m, settings, scrub, checkPremise, checkLeaks, checkHidden }) {
    const cands = [c && c.name, c && c.handle, id];
    let sawRedacted = false;
    let reason = '';
    const rank = r => (r === 'arc-premise' ? 3 : r === 'secret-leak' ? 2 : r === 'credential' ? 1 : 0);
    for (const cand of cands) {
        if (typeof cand !== 'string' || !cand.trim()) continue;
        const r = sanitizeNarrativeText(cand, {
            m, settings, cap: 60, audience: [], isPublic: true,
            scrub, checkPremise, checkLeaks, checkHidden, neutralizeBrackets: true, stripAngleTags: true,
        });
        if (r.redacted) sawRedacted = true;
        if (!r.blocked && r.text) return { name: r.text, redacted: sawRedacted, reason: '' };
        const curR = r.reason || 'empty';
        if (!reason || rank(curR) > rank(reason)) reason = curR;
    }
    return { name: '', redacted: sawRedacted, reason: reason || 'empty' };
}

function rawNarrativeValue(c, key, { usePersonaFallback = false, allowInnerFallback = false } = {}) {
    const n = isPlain(c.narrative) ? c.narrative : null;
    if (n && hasOwn(n, key) && typeof n[key] === 'string' && n[key].trim()) return n[key];
    if (usePersonaFallback && isPlain(c.persona)) {
        if (key === 'demeanor' && typeof c.persona.outer === 'string' && c.persona.outer.trim()) return c.persona.outer;
        if (allowInnerFallback && key === 'internalWorld' && typeof c.persona.inner === 'string' && c.persona.inner.trim()) return c.persona.inner;
    }
    return '';
}

/* ------------------------------------------------------------------ Budget Fitting Helpers */

function fitPovSection(povName, items, budgetChars, povId, omitted) {
    if (!items.length || budgetChars <= 0) return { text: '', truncated: false };
    const fullHead = `POV — ${povName} (inhabit as their lived, subjective voice; no self-aware disclaimers, bias announcements, or meta-commentary):`;
    const shortHead = `POV — ${povName} (lived voice; no meta or bias disclaimers):`;
    const render = (head, list) => `${head}\n${list.map(x => `- ${x.label}: ${x.text}`).join('\n')}`;
    const work = items.map(x => ({ key: x.key, label: x.label, text: x.text, orig: x.text }));
    const full = render(fullHead, work);
    if (full.length <= budgetChars) return { text: full, truncated: false };

    let truncated = true;
    const head = (fullHead.length + 120 <= budgetChars) ? fullHead : shortHead;
    if (render(head, work).length <= budgetChars) return { text: render(head, work), truncated: false };

    const shrinkTo = floor => {
        let guard = 0;
        while (render(head, work).length > budgetChars && guard++ < 32) {
            const over = render(head, work).length - budgetChars;
            let bestLen = floor;
            for (const x of work) if (x.text.length > bestLen) bestLen = x.text.length;
            if (bestLen <= floor) break;
            const tied = [];
            let nextBelow = floor;
            for (let i = 0; i < work.length; i++) {
                const len = work[i].text.length;
                if (len === bestLen) tied.push(i);
                else if (len > nextBelow) nextBelow = len;
            }
            if (!tied.length) break;
            const perItem = Math.max(1, Math.ceil(over / tied.length));
            const step = Math.min(perItem, bestLen - nextBelow);
            const target = Math.max(floor, bestLen - step);
            for (const i of tied) {
                if (render(head, work).length <= budgetChars) break;
                work[i].text = truncateUtf16(work[i].text, target);
            }
        }
    };

    shrinkTo(48);
    if (render(head, work).length > budgetChars) {
        let droppedAny = false;
        for (const dropKey of POV_DROP_ORDER) {
            if (work.length <= 1 || render(head, work).length <= budgetChars) break;
            const idx = work.findIndex(x => x.key === dropKey);
            if (idx >= 0) {
                work.splice(idx, 1);
                omitted.push({ id: povId, field: dropKey, reason: 'budget' });
                droppedAny = true;
            }
        }
        if (droppedAny && render(head, work).length < budgetChars) {
            for (const x of work) x.text = x.orig;
            shrinkTo(48);
        }
    }
    if (render(head, work).length > budgetChars && work.length === 1) {
        const prefixLen = head.length + 1 + 2 + work[0].label.length + 2;
        const avail = budgetChars - prefixLen;
        if (avail >= 12) {
            work[0].text = truncateUtf16(work[0].text, avail);
        } else {
            omitted.push({ id: povId, field: work[0].key, reason: 'budget' });
            return { text: '', truncated: true };
        }
    }
    const finalText = render(head, work);
    if (finalText.length > budgetChars) {
        for (const x of work) omitted.push({ id: povId, field: x.key, reason: 'budget' });
        return { text: '', truncated: true };
    }
    return { text: finalText, truncated };
}

function fitPresentSection(entries, budgetChars, omitted) {
    if (!entries.length) return { text: '', ids: [], truncated: false };
    const fullHead = 'Present (external/observable only; never enter their head):';
    const shortHead = 'Present (external only; never enter their head):';
    const head = budgetChars >= fullHead.length + 48 ? fullHead : shortHead;
    if (budgetChars <= head.length + 20) {
        for (const e of entries) omitted.push({ id: e.id, field: '*', reason: 'budget' });
        return { text: '', ids: [], truncated: true };
    }
    const lines = [];
    const ids = [];
    let used = head.length;
    let truncated = false;
    for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const prefix = `- ${e.name}: `;
        const body = e.parts.map(p => `${p.label}: ${p.text}`).join(' | ');
        const line = prefix + body;
        const avail = budgetChars - used - 1;
        if (line.length <= avail) {
            lines.push(line);
            ids.push(e.id);
            used += 1 + line.length;
        } else if (avail >= prefix.length + Math.max(28, e.parts[0].label.length + 14)) {
            const cut = prefix + truncateUtf16(body, avail - prefix.length);
            lines.push(cut);
            ids.push(e.id);
            used += 1 + cut.length;
            truncated = true;
        } else {
            truncated = true;
            for (let j = i; j < entries.length; j++) omitted.push({ id: entries[j].id, field: '*', reason: 'budget' });
            break;
        }
    }
    if (!lines.length) return { text: '', ids: [], truncated: true };
    return { text: `${head}\n${lines.join('\n')}`, ids, truncated };
}

/* ------------------------------------------------------------------ Narrator Prompt Handoff */

/**
 * Build the 0-AI-call narrator prompt handoff block (key `'narrative'`).
 * Never injects `c.texting` (`Txt Voice`). Active POV gets all 8 fields;
 * present non-POV characters get strictly `voice` and `demeanor`.
 */
export function buildNarrativeInjection(m, settings, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const cfg = cfgFrom(settings);
    const omitted = [];
    let redacted = 0;
    const empty = (truncated = false) => ({ text: '', tier: cfg.tier, tokens: 0, redacted, povId: '', presentIds: [], omitted, truncated });
    if (!cfg.enabled || !m || !isPlain(m.cast)) return empty();

    const mode = typeof o.mode === 'string' ? o.mode : 'normal';
    const personaId = typeof o.personaId === 'string' ? o.personaId.trim() : '';
    const scrub = o.scrub || o.scrubProseCredentials || null;
    const checkPremise = o.checkPremise || o.containsArcPremise || null;
    const checkLeaks = o.checkLeaks || o.detectSecretLeaks || null;
    const checkHidden = o.checkHidden || null;
    const allowSec = mode !== 'impersonate' && !(settings && settings.web && settings.web.secrets === false);

    let rawPov = '';
    if (o.activePov !== undefined && o.activePov !== null) {
        rawPov = typeof o.activePov === 'string' ? o.activePov.trim() : '';
    } else {
        rawPov = resolveActivePov({
            mem: m,
            style: isPlain(o.style) ? o.style : ((settings && settings.style) || {}),
            personaId,
            groupSpeakerId: typeof o.groupSpeakerId === 'string' ? o.groupSpeakerId : '',
            mode,
        });
    }
    if (mode === 'impersonate') rawPov = personaId;

    const rawExcludes = Array.isArray(o.excludes)
        ? o.excludes
        : (m.scene && Array.isArray(m.scene.excludes) ? m.scene.excludes : []);
    const excludes = new Set(rawExcludes.filter(x => typeof x === 'string' && x));

    let povName = '';
    const povItems = [];
    if (cfg.includePov && isSafeKey(rawPov) && hasOwn(m.cast, rawPov)) {
        const pc = m.cast[rawPov];
        if (isNarrativeEligible(pc, { id: rawPov }) && kindOfChar(pc) !== 'mystery') {
            const otherPres = Array.isArray(o.present)
                ? o.present.filter(pid => isSafeKey(pid) && pid !== rawPov && !excludes.has(pid))
                : [];
            const extAud = allowSec ? [rawPov, ...otherPres] : [];
            for (const key of POV_DISPLAY_ORDER) {
                const rawVal = rawNarrativeValue(pc, key, { usePersonaFallback: cfg.usePersonaFallback, allowInnerFallback: true });
                if (!rawVal) continue;
                const spec = FIELD_BY_KEY.get(key);
                const isExt = spec.group === 'external';
                const res = sanitizeNarrativeText(rawVal, {
                    m, settings, cap: spec.cap,
                    audience: allowSec ? (isExt ? extAud : [rawPov]) : [],
                    isPublic: !allowSec,
                    scrub, checkPremise, checkLeaks, checkHidden,
                });
                if (res.redacted) redacted++;
                if (res.blocked) { omitted.push({ id: rawPov, field: key, reason: res.reason }); continue; }
                if (res.text) povItems.push({ key, label: spec.promptLabel, text: res.text });
            }
            if (povItems.length) {
                const nm = safeDisplayName(pc, rawPov, { m, settings, scrub, checkPremise, checkLeaks, checkHidden });
                if (nm.redacted) redacted++;
                if (nm.name) {
                    povName = nm.name;
                } else {
                    omitted.push({ id: rawPov, field: 'name', reason: nm.reason });
                    povItems.length = 0;
                }
            }
        }
    }

    const presentEntries = [];
    if (cfg.includePresent && cfg.maxPresent > 0 && Array.isArray(o.present)) {
        const seen = new Set();
        for (const id of o.present) {
            if (presentEntries.length >= cfg.maxPresent) break;
            if (!isSafeKey(id) || seen.has(id)) continue;
            seen.add(id);
            if (id === rawPov || excludes.has(id)) continue;
            if (!cfg.includeUserAsPresent && personaId && id === personaId) continue;
            if (!hasOwn(m.cast, id)) continue;
            const c = m.cast[id];
            if (!isNarrativeEligible(c, { id })) continue;
            const parts = [];
            for (const key of NARRATIVE_EXTERNAL_KEYS) {
                const rawVal = rawNarrativeValue(c, key, { usePersonaFallback: cfg.usePersonaFallback, allowInnerFallback: false });
                if (!rawVal) continue;
                const spec = FIELD_BY_KEY.get(key);
                const res = sanitizeNarrativeText(rawVal, {
                    m, settings, cap: spec.cap,
                    audience: [], isPublic: true,
                    scrub, checkPremise, checkLeaks, checkHidden,
                });
                if (res.redacted) redacted++;
                if (res.blocked) { omitted.push({ id, field: key, reason: res.reason }); continue; }
                if (res.text) parts.push({ key, label: spec.promptLabel, text: res.text });
            }
            if (!parts.length) continue;
            const nm = safeDisplayName(c, id, { m, settings, scrub, checkPremise, checkLeaks, checkHidden });
            if (nm.redacted) redacted++;
            if (!nm.name) { omitted.push({ id, field: 'name', reason: nm.reason }); continue; }
            presentEntries.push({ id, name: nm.name, parts });
        }
    }

    // v4.63: the POV line (who narrates now, switch candidates) and each candidate's own narration style lead the block
    const lead = typeof o.lead === 'string' ? o.lead.trim() : '';
    const switchLines = [];
    if (Array.isArray(o.switchTo)) {
        for (const id of o.switchTo.slice(0, 3)) {
            if (!isSafeKey(id) || id === rawPov || !hasOwn(m.cast, id)) continue;
            const c = m.cast[id]; if (!isNarrativeEligible(c, { id }) || kindOfChar(c) === 'mystery') continue;
            const rawVal = rawNarrativeValue(c, 'proseStyle', {}); if (!rawVal) continue;
            const res = sanitizeNarrativeText(rawVal, { m, settings, cap: 240, audience: [], isPublic: true, scrub, checkPremise, checkLeaks, checkHidden });
            if (res.redacted) redacted++;
            if (res.blocked || !res.text) continue;
            const nm = safeDisplayName(c, id, { m, settings, scrub, checkPremise, checkLeaks, checkHidden }); if (!nm.name) continue;
            switchLines.push(`- If the POV passes to ${nm.name}, their narration: ${res.text}`);
        }
    }
    if (!povItems.length && !presentEntries.length && !lead) return empty();

    const wrapOpen = '[Narrative voice & POV:\n';
    const wrapClose = ']';
    const maxChars = cfg.maxTokens * 4;
    const innerBudget = maxChars - wrapOpen.length - wrapClose.length;
    if (innerBudget <= 0) return empty(true);

    const sections = [];
    let includedPovId = '';
    let includedPresentIds = [];
    let truncated = false;
    let remaining = innerBudget;
    if (lead) { const l = lead.slice(0, Math.max(0, remaining - 1)); sections.push(l); remaining -= l.length + 1; }

    if (povItems.length) {
        const pf = fitPovSection(povName, povItems, remaining, rawPov, omitted);
        if (pf.truncated) truncated = true;
        if (pf.text) {
            sections.push(pf.text);
            includedPovId = rawPov;
            remaining -= pf.text.length;
        }
    }
    if (presentEntries.length) {
        const sep = sections.length ? 1 : 0;
        const pr = fitPresentSection(presentEntries, remaining - sep, omitted);
        if (pr.truncated) truncated = true;
        if (pr.text) {
            sections.push(pr.text);
            includedPresentIds = pr.ids;
        }
    }

    for (const line of switchLines) { if (line.length + 1 > remaining) { truncated = true; break; } sections.push(line); remaining -= line.length + 1; }
    if (!includedPovId && !includedPresentIds.length && !lead) return empty(truncated);
    const text = `${wrapOpen}${sections.join('\n')}${wrapClose}`;
    return {
        text,
        tier: cfg.tier,
        tokens: tokGuess(text),
        redacted,
        povId: includedPovId,
        presentIds: includedPresentIds,
        omitted,
        truncated,
    };
}

/* ------------------------------------------------------------------ Phone Comms Prompt Handoff */

const HARD_SKIP_KINDS = new Set([
    'memories', 'profiles', 'suggest', 'assist', 'scan', 'world', 'world-design',
    'quests', 'secret-brief', 'pictures', 'vision', 'apps', 'app-edit', 'app-ai',
    'app-blueprint', 'search', 'lore', 'watcher', 'canon', 'weave', 'mystery', 'copilot',
]);
const SOFT_SKIP_KINDS = new Set(['feed:calendar', 'feed:jobs', 'other']);
const KIND_TO_CHANNEL = Object.assign(Object.create(null), {
    reply: 'written', replies: 'written', mail: 'written', outreach: 'written',
    presence: 'written', backlog: 'written', 'offscreen-life': 'written', offscreen: 'written',
    events: 'written', combined: 'written', rules: 'written', cadence: 'written',
    actions: 'written', appfill: 'written',
    expand: 'mixed',
    call: 'audio', calls: 'audio', voicemail: 'audio',
    voicememo: 'voicememo', voicememos: 'voicememo',
    notes: 'personal', internal: 'personal', personal: 'personal',
    'feed:social': 'public', 'feed:world': 'public', socialpost: 'public', social: 'public', forum: 'public', news: 'public',
    music: 'public-audio',
});

function downgradeToPublic(ch) {
    if (ch === 'none') return 'none';
    return (ch === 'audio' || ch === 'voicememo' || ch === 'public-audio') ? 'public-audio' : 'public';
}

/** Resolve the Phone Comms voice channel for a call kind and options. */
export function resolveVoiceChannel(kind, { voiceChannel = '', isPublic = false, viewer = null, noVoiceGuidance = false } = {}) {
    if (noVoiceGuidance === true) return 'none';
    const rawVc = typeof voiceChannel === 'string' ? voiceChannel.trim().toLowerCase() : '';
    if (rawVc === 'none') return 'none';
    const rawKind = typeof kind === 'string' ? kind.trim().toLowerCase() : '';
    if (rawKind && HARD_SKIP_KINDS.has(rawKind)) return 'none';
    const normKind = rawKind ? normalizeKind(rawKind) : '';
    if (normKind && HARD_SKIP_KINDS.has(normKind)) return 'none';
    const kindCh = (rawKind && hasOwn(KIND_TO_CHANNEL, rawKind) ? KIND_TO_CHANNEL[rawKind] : '')
        || (normKind && hasOwn(KIND_TO_CHANNEL, normKind) ? KIND_TO_CHANNEL[normKind] : '');
    const isPub = !!(
        isPublic
        || viewer === 'public'
        || (rawKind && PUBLIC_KINDS.has(rawKind))
        || (normKind && PUBLIC_KINDS.has(normKind))
        || kindCh === 'public'
        || kindCh === 'public-audio'
    );

    let ch = '';
    if (rawVc && VOICE_CHANNEL_SET.has(rawVc)) {
        ch = rawVc;
    } else if (kindCh) {
        ch = kindCh;
    } else if (!rawKind || SOFT_SKIP_KINDS.has(rawKind) || SOFT_SKIP_KINDS.has(normKind)) {
        return 'none';
    } else {
        return 'none';
    }
    return isPub ? downgradeToPublic(ch) : ch;
}

const APP_NONE_KEYS = new Set([
    'calendar', 'jobs', 'board', 'browser', 'weather', 'wallet', 'maps', 'clock',
    'shop', 'game', 'tracker', 'bookings', 'gallery', 'camera', 'contacts',
    'phone', 'settings', 'plot',
]);
const APP_PUBLIC_KEYS = new Set(['social', 'forum', 'news', 'wiki']);
const APP_WRITTEN_KEYS = new Set(['mail', 'work', 'login', 'chats', 'chat']);

/** Map a built-in/kit app profile in `fillApp` to its voice channel (unknown apps fail closed to `'none'`). */
export function appFillVoiceChannel(appProfile, isShared = false) {
    const stripKit = v => String(v || '').trim().toLowerCase().replace(/^kit:/, '');
    const rawKey = appProfile && (appProfile.kit || appProfile.kind || appProfile.type || appProfile.id);
    const id = stripKit(appProfile && appProfile.id);
    const key = stripKit(rawKey) || id;
    if (key === 'notes' || id === 'notes') return isShared ? 'public' : 'personal';
    if (key === 'voicememos' || id === 'voicememos') return isShared ? 'public-audio' : 'voicememo';
    if (key === 'music' || id === 'music' || key === 'radio' || id === 'radio') return 'public-audio';
    if (APP_NONE_KEYS.has(key) || APP_NONE_KEYS.has(id)) return 'none';
    if (APP_PUBLIC_KEYS.has(key) || APP_PUBLIC_KEYS.has(id)) return 'public';
    if (APP_WRITTEN_KEYS.has(key) || APP_WRITTEN_KEYS.has(id)) return isShared ? 'public' : 'written';
    return 'none';
}

const normCompact = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const normDedup = s => String(s || '')
    .toLowerCase()
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const SHEET_ID_LINE_RE = /^\s*id\s*:\s*([^\s|]+)\s*$/i;
const SECTION_HEAD_RE = /^[A-Z][A-Z0-9 _()/-]{2,}:\s*$/;
const TEXTING_SEG_RE = /(?:^|\|)\s*(?:texts like|texts|txt voice)\s*:\s*([^|\r\n]+)/i;
const BULLET_TXT_VOICE_RE = /^\s*-\s*([^:|\r\n]{1,60}?)\s*:\s*txt voice\s*:\s*([^|\r\n]+)/i;
const PIPE_OWNER_RE = /^\s*(?:-\s*|OWNER\s*:\s*)?([^|\r\n]{1,60}?)\s*\|/i;

function indexPromptTexting(userText) {
    const raw = typeof userText === 'string' ? userText : '';
    if (!raw.trim()) return null;
    const lines = raw.split(/\r?\n/);
    const owned = [];
    const freeLines = [];
    let blockOwner = '';
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) { blockOwner = ''; continue; }
        const idm = SHEET_ID_LINE_RE.exec(trimmed);
        if (idm) { blockOwner = idm[1].trim().toLowerCase(); continue; }
        if (SECTION_HEAD_RE.test(trimmed)) { blockOwner = ''; continue; }
        let owner = '';
        let seg = '';
        const bm = BULLET_TXT_VOICE_RE.exec(line);
        if (bm) {
            owner = bm[1].trim().toLowerCase();
            seg = bm[2].trim();
        } else {
            const sm = TEXTING_SEG_RE.exec(line);
            if (sm) {
                seg = sm[1].trim();
                if (blockOwner) {
                    owner = blockOwner;
                } else {
                    const pm = PIPE_OWNER_RE.exec(line);
                    if (pm) owner = pm[1].trim().toLowerCase();
                }
            }
        }
        if (seg && owner) {
            const truncated = /(?:…|\.\.\.)$/.test(seg);
            const stripped = seg.replace(/(?:…|\.\.\.)\s*$/, '').trim();
            owned.push({ owner, compact: normCompact(stripped), norm: normDedup(stripped), truncated });
        } else {
            freeLines.push(line);
        }
    }
    const freeJoined = freeLines.join('\n');
    const freeCompact = normCompact(freeJoined);
    const freeNorm = freeCompact ? normDedup(freeJoined) : '';
    return { owned, freeCompact, freeNorm };
}

function isTextingInPrompt(rawTxt, cleanTxt, c, id, idx) {
    if (!idx) return false;
    const ownerKeys = new Set(
        [id, c && c.id, c && c.name, c && c.handle]
            .filter(x => typeof x === 'string' && x.trim())
            .map(x => x.trim().toLowerCase()),
    );
    const mySegs = idx.owned.filter(row => ownerKeys.has(row.owner));
    for (const cand of [rawTxt, cleanTxt]) {
        if (typeof cand !== 'string' || !cand.trim()) continue;
        const rc = normCompact(cand);
        if (!rc) continue;
        const rn = normDedup(cand);
        const prefRaw = cand.length > 50 ? sliceSafeHead(cand, 50) : '';
        const prefC = prefRaw ? normCompact(prefRaw) : '';
        const prefN = prefRaw ? normDedup(prefRaw) : '';
        for (const seg of mySegs) {
            if (!seg.compact) continue;
            if (seg.compact === rc) return true;
            if (rn && seg.norm && seg.norm === rn) return true;
            if (seg.truncated && seg.compact.length >= 12 && rc.startsWith(seg.compact)) return true;
            if (seg.truncated && seg.norm.length >= 12 && rn.startsWith(seg.norm)) return true;
            if (prefC.length >= 24 && seg.compact.startsWith(prefC)) return true;
            if (prefN.length >= 20 && seg.norm.startsWith(prefN)) return true;
        }
        if (idx.freeCompact) {
            if (rc.length >= 24 && idx.freeCompact.includes(rc)) return true;
            if (rn.length >= 24 && idx.freeNorm.includes(rn)) return true;
            if (prefC.length >= 24 && idx.freeCompact.includes(prefC)) return true;
            if (prefN.length >= 24 && idx.freeNorm.includes(prefN)) return true;
        }
    }
    return false;
}

const PHONE_INNER_LABELS = Object.assign(Object.create(null), {
    proseStyle: 'Prose style',
    lens: 'Lens',
    internalWorld: 'Internal',
    blindSpots: 'Blind spots',
    selfImage: 'Self-image',
    quirks: 'Quirks',
});

function phoneHeaderFor(effPublic, hasInner, compact) {
    if (effPublic) {
        return compact
            ? 'VOICE GUIDANCE (public/external only):'
            : 'CHARACTER VOICE GUIDANCE (public/external only; never expose private thoughts or secrets):';
    }
    if (hasInner) {
        return compact
            ? 'VOICE GUIDANCE (inner cues are private; never stated aloud):'
            : 'CHARACTER VOICE & TONE GUIDANCE (inner cues are private writer guidance shaping tone, misreads, and avoidance; never stated aloud or known by recipients):';
    }
    return compact
        ? 'VOICE GUIDANCE:'
        : 'CHARACTER VOICE GUIDANCE (match each speaker\'s voice and demeanor):';
}

function renderPhoneEntry(e) {
    const ext = e.ext.map(p => `${p.label}: ${p.text}`);
    const inn = e.inner.map(p => `${p.label}: ${p.text}`);
    const bits = inn.length ? [...ext, `(private) ${inn.join('; ')}`] : ext;
    return `- ${e.name}: ${bits.join(' | ')}`;
}

/**
 * Build channel-aware, spoiler-safe, 0-AI-call voice guidance for `callPhoneAI`.
 * Returns `text: ''` (0 tokens) when disabled, skipped, or nothing un-emitted remains.
 */
export function buildPhoneCommsGuidance(m, settings, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const cfg = cfgFrom(settings);
    const omitted = [];
    let redacted = 0;
    const channel = resolveVoiceChannel(o.kind, o);
    const empty = (truncated = false) => ({ text: '', channel, tokens: 0, ids: [], redacted, omitted, truncated });
    if (!cfg.phoneComms || channel === 'none' || !m || !isPlain(m.cast)) return empty();

    const effPublic = channel === 'public' || channel === 'public-audio' || !!o.isPublic || o.viewer === 'public';
    const pubScope = effPublic || !!o.mayPublish;
    const strict = !!(o.isolated || o.psycheOnly || o.namesOnly);
    const hasIds = Array.isArray(o.ids);
    const hasPsycheIds = Array.isArray(o.psycheIds);
    const hasVoiceIds = Array.isArray(o.voiceIds);
    const getMentionHay = () => cleanHiddenAndControl(typeof o.mentionText === 'string' ? o.mentionText : (o.user || ''));

    let candidateIds = [];
    if (strict) {
        if (effPublic) {
            candidateIds = hasVoiceIds ? o.voiceIds : (hasIds ? o.ids : []);
        } else if (o.psycheOnly && hasPsycheIds) {
            candidateIds = o.psycheIds;
        } else if (hasVoiceIds) {
            candidateIds = o.voiceIds;
        } else if (hasPsycheIds || hasIds) {
            candidateIds = [...(hasPsycheIds ? o.psycheIds : []), ...(hasIds ? o.ids : [])];
        }
    } else if (effPublic) {
        if (hasVoiceIds) {
            candidateIds = o.voiceIds;
        } else if (hasIds) {
            candidateIds = o.ids;
        } else if (Array.isArray(o.mentionedIds)) {
            candidateIds = o.mentionedIds;
        } else if (typeof o.getMentionedIds === 'function') {
            candidateIds = o.getMentionedIds(getMentionHay()) || [];
        }
    } else if (hasVoiceIds) {
        candidateIds = o.voiceIds;
    } else if (hasPsycheIds || hasIds) {
        candidateIds = [...(hasPsycheIds ? o.psycheIds : []), ...(hasIds ? o.ids : [])];
    } else if (o.mayPublish) {
        if (Array.isArray(o.mentionedIds)) {
            candidateIds = o.mentionedIds;
        } else if (typeof o.getMentionedIds === 'function') {
            candidateIds = o.getMentionedIds(getMentionHay()) || [];
        }
    } else if (Array.isArray(o.fallbackIds)) {
        candidateIds = o.fallbackIds;
    } else if (typeof o.getFallbackIds === 'function') {
        candidateIds = o.getFallbackIds() || [];
    }
    if (!Array.isArray(candidateIds)) candidateIds = [];

    const innerIdSet = hasPsycheIds ? new Set(o.psycheIds.filter(isSafeKey)) : null;
    const allowInnerBase = !pubScope && !o.noPsyche && cfg.phoneCommsInner;
    const allowSec = !(settings && settings.web && settings.web.secrets === false);
    const rawAud = Array.isArray(o.voiceAudience)
        ? o.voiceAudience
        : (Array.isArray(o.audience)
            ? o.audience
            : (hasIds ? [...o.ids, ...(hasPsycheIds ? o.psycheIds : []), ...(hasVoiceIds ? o.voiceIds : [])] : []));
    const hasBadAud = rawAud.some(x => !isSafeKey(x));
    const aud = [...new Set(rawAud.filter(isSafeKey))];
    const leakPublic = pubScope || !allowSec || hasBadAud || aud.length === 0;

    const scrub = o.scrub || o.scrubProseCredentials || null;
    const checkPremise = o.checkPremise || o.containsArcPremise || null;
    const checkLeaks = o.checkLeaks || o.detectSecretLeaks || null;
    const checkHidden = o.checkHidden || null;

    const promptIdx = indexPromptTexting(o.user);

    const wantTxt = channel === 'written' || channel === 'mixed' || channel === 'personal' || channel === 'public' || channel === 'public-audio';
    const wantVoice = channel === 'mixed' || channel === 'audio' || channel === 'voicememo' || channel === 'public-audio';
    const wantLongInner = channel === 'voicememo' || channel === 'personal';
    const innerKeys = wantLongInner
        ? ['proseStyle', 'lens', 'internalWorld', 'blindSpots', 'selfImage', 'quirks']
        : ['internalWorld', 'blindSpots', 'selfImage', 'quirks'];
    const innerCap = wantLongInner ? 240 : 180;

    const entries = [];
    const seen = new Set();
    for (const id of candidateIds) {
        if (entries.length >= cfg.phoneCommsMaxChars) break;
        if (!isSafeKey(id) || seen.has(id)) continue;
        seen.add(id);
        if (!hasOwn(m.cast, id)) continue;
        const c = m.cast[id];
        if (!isNarrativeEligible(c, { id })) continue;

        const ext = [];
        const inner = [];
        const san = (rawVal, cap, fieldKey, forcePub = false) => {
            const res = sanitizeNarrativeText(rawVal, {
                m, settings, cap,
                audience: (leakPublic || forcePub) ? [] : aud,
                isPublic: leakPublic || forcePub,
                scrub, checkPremise, checkLeaks, checkHidden,
            });
            if (res.redacted) redacted++;
            if (res.blocked) { omitted.push({ id, field: fieldKey, reason: res.reason }); return ''; }
            return res.text;
        };

        if (wantTxt && typeof c.texting === 'string' && c.texting.trim()) {
            if (!isTextingInPrompt(c.texting, '', c, id, promptIdx)) {
                const cleanTxt = san(c.texting, TXT_VOICE_CAP, 'texting', pubScope);
                if (cleanTxt && !isTextingInPrompt('', cleanTxt, c, id, promptIdx)) {
                    ext.push({ key: 'texting', label: 'Txt voice', text: cleanTxt });
                }
            }
        }
        const n = isPlain(c.narrative) ? c.narrative : null;
        if (wantVoice && n && typeof n.voice === 'string' && n.voice.trim()) {
            const v = san(n.voice, NARRATIVE_FIELD_CAPS.voice, 'voice', pubScope);
            if (v) ext.push({ key: 'voice', label: 'Spoken voice', text: v });
        }
        if (n && typeof n.demeanor === 'string' && n.demeanor.trim()) {
            const d = san(n.demeanor, NARRATIVE_FIELD_CAPS.demeanor, 'demeanor', pubScope);
            if (d) ext.push({ key: 'demeanor', label: 'Demeanor', text: d });
        }
        const canInner = allowInnerBase && (!innerIdSet || innerIdSet.has(id));
        if (canInner && n) {
            for (const key of innerKeys) {
                if (typeof n[key] !== 'string' || !n[key].trim()) continue;
                const v = san(n[key], innerCap, key, false);
                if (v) inner.push({ key, label: PHONE_INNER_LABELS[key], text: v });
            }
        }
        if (!ext.length && !inner.length) continue;
        const nm = safeDisplayName(c, id, { m, settings, scrub, checkPremise, checkLeaks, checkHidden });
        if (nm.redacted) redacted++;
        if (!nm.name) { omitted.push({ id, field: 'name', reason: nm.reason }); continue; }
        entries.push({ id, name: nm.name, ext, inner });
    }

    if (!entries.length) return empty();

    const maxChars = cfg.phoneCommsMaxTokens * 4;
    const anyInnerInit = entries.some(e => e.inner.length > 0);
    const fullHead = phoneHeaderFor(pubScope, anyInnerInit, false);
    const fullLines = entries.map(renderPhoneEntry);
    const fullText = `${fullHead}\n${fullLines.join('\n')}`;
    if (fullText.length <= maxChars) {
        return { text: fullText, channel, tokens: tokGuess(fullText), ids: entries.map(e => e.id), redacted, omitted, truncated: false };
    }

    const packEntries = (useInnerHead, allowInner) => {
        const head = phoneHeaderFor(pubScope, useInnerHead, true);
        const keptLines = [];
        const keptIds = [];
        const packOmitted = [];
        let keptHasInner = false;
        let used = head.length;
        let truncated = false;
        for (let i = 0; i < entries.length; i++) {
            const src = entries[i];
            const e = { id: src.id, name: src.name, ext: src.ext.slice(), inner: allowInner ? src.inner.slice() : [] };
            const entryDropped = [];
            if (!allowInner && src.inner.length) {
                truncated = true;
                if (!e.ext.length) {
                    packOmitted.push({ id: e.id, field: '*', reason: 'budget' });
                    continue;
                }
                for (let k = src.inner.length - 1; k >= 0; k--) {
                    entryDropped.push({ id: e.id, field: src.inner[k].key, reason: 'budget' });
                }
            }
            const avail = maxChars - used - 1;
            if (avail <= 20) {
                truncated = true;
                for (let j = i; j < entries.length; j++) packOmitted.push({ id: entries[j].id, field: '*', reason: 'budget' });
                break;
            }
            let line = renderPhoneEntry(e);
            if (line.length > avail) {
                truncated = true;
                while (e.inner.length > 0 && line.length > avail && (e.ext.length > 0 || e.inner.length > 1)) {
                    const dropped = e.inner.pop();
                    entryDropped.push({ id: e.id, field: dropped.key, reason: 'budget' });
                    line = renderPhoneEntry(e);
                }
            }
            if (line.length > avail) {
                const prefix = `- ${e.name}: `;
                const firstLabel = e.ext.length
                    ? `${e.ext[0].label}: `
                    : (e.inner.length ? `(private) ${e.inner[0].label}: ` : '');
                if (avail >= prefix.length + firstLabel.length + 12) {
                    line = prefix + truncateUtf16(line.slice(prefix.length), avail - prefix.length);
                } else {
                    for (let j = i; j < entries.length; j++) packOmitted.push({ id: entries[j].id, field: '*', reason: 'budget' });
                    break;
                }
            }
            packOmitted.push(...entryDropped);
            keptLines.push(line);
            keptIds.push(e.id);
            if (e.inner.length > 0) keptHasInner = true;
            used += 1 + line.length;
        }
        return { head, keptLines, keptIds, packOmitted, keptHasInner, truncated };
    };

    let packed = packEntries(anyInnerInit, true);
    if (anyInnerInit && !packed.keptHasInner && packed.truncated && !pubScope) {
        const reclaimed = packEntries(false, false);
        if (reclaimed.keptLines.length >= packed.keptLines.length) packed = reclaimed;
    }
    omitted.push(...packed.packOmitted);
    if (!packed.keptLines.length) return empty(packed.truncated);
    const finalHead = phoneHeaderFor(pubScope, packed.keptHasInner, true);
    const text = `${finalHead}\n${packed.keptLines.join('\n')}`;
    if (text.length > maxChars) return empty(true);
    return { text, channel, tokens: tokGuess(text), ids: packed.keptIds, redacted, omitted, truncated: packed.truncated };
}

/* ------------------------------------------------------------------ POV Header Detection */

const RESERVED_HEADER_PREFIXES = new Set([
    'PHONE', 'INTERNAL', 'CALLBACK', 'MEME', 'EMOJI', 'CALL', 'VOICE', 'ALERT', 'NOTIFICATION',
    'OOC', 'SYSTEM', 'NOTE', 'NOTES', 'DRAFT', 'UNSENT', 'QUOTE', 'END', 'SCENE',
    'TIME', 'DATE', 'DAY', 'CHAPTER', 'ACT', 'PART', 'LOCATION', 'STATUS',
    'WARNING', 'ERROR', 'INFO', 'LOCK', 'NEWS', 'MAIL', 'EVENT', 'QUEST',
    'RECAP', 'SUMMARY', 'AUTHOR', 'META', 'TRIGGER', 'CW', 'TW', 'NSFW', 'TLDR',
    'EDIT', 'UPDATE', 'FLASHBACK', 'INTERLUDE', 'PROLOGUE', 'EPILOGUE',
    'LATER', 'EARLIER', 'MEANWHILE', 'NEXT', 'PREV', 'TODO', 'REDACTED', 'HIDDEN',
    'UNKNOWN', 'ANON', 'ANONYMOUS',
]);
const EXPLICIT_RESERVED_PREFIXES = new Set([
    'PHONE', 'INTERNAL', 'CALLBACK', 'SYSTEM', 'OOC', 'NOTIFICATION',
    'REDACTED', 'HIDDEN', 'UNKNOWN', 'ANON', 'ANONYMOUS',
]);

const POV_BRACKET_PREFIX_RE = /^(?:#{1,6}\s+)?(?:(\*{1,3}|_{1,3})\[\s*POV\s*:\s*([^\[\]\r\n]{1,60}?)\s*\]\1|\[\s*POV\s*:\s*([^\[\]\r\n]{1,60}?)\s*\])$/i;
const POV_EMPH_PREFIX_RE = /^(?:#{1,6}\s+)?(?:(\*{1,3})POV\s*:\s*([^\[\]*\r\n]{1,60}?)\1|(_{1,3})POV\s*:\s*([^\[\]*_\r\n]{1,60}?)\3)$/i;
const POV_BOLD_LABEL_RE = /^(?:#{1,6}\s+)?(\*{1,3})POV(?:\s*:\1|\1\s*:)\s*([^\[\]*\r\n]{1,60}?)$/i;
const POV_HEADING_PREFIX_RE = /^#{1,6}\s+POV\s*:\s*([^\[\]*\r\n]{1,60}?)$/i;
const POV_EMPH_BRACKET_RE = /^(\*{1,3}|_{1,3})\[\s*([^\[\]\r\n]{1,60}?)\s*\]\1$/;
const POV_HEADING_BRACKET_RE = /^#{1,6}\s+(?:(\*{1,3}|_{1,3})\[\s*([^\[\]\r\n]{1,60}?)\s*\]\1|\[\s*([^\[\]\r\n]{1,60}?)\s*\])$/;

function buildPublicCastResolver(cast, { allowRevealedMystery = false } = {}) {
    if (!isPlain(cast)) return null;
    const allCast = Object.values(cast).filter(ch => ch && typeof ch === 'object' && !Array.isArray(ch));
    const isAnySecret = val => allCast.some(ch => isSecretName(ch, val) || !!containsSecretName(ch, val));
    const nameMap = new Map();
    const idMap = new Map();
    const firstMap = new Map();
    const addKey = (map, key, id) => {
        if (!key) return;
        let set = map.get(key);
        if (!set) { set = new Set(); map.set(key, set); }
        set.add(id);
    };
    for (const [id, c] of Object.entries(cast)) {
        if (!isSafeKey(id) || !isNarrativeEligible(c, { id, allowDisabled: true })) continue;
        if (!allowRevealedMystery && kindOfChar(c) === 'mystery') continue;
        const idTrim = id.trim();
        if (idTrim && !isAnySecret(idTrim)) addKey(idMap, idTrim.toLowerCase(), id);
        const nameCands = [c.name, c.handle, ...(Array.isArray(c.aliases) ? c.aliases : []), ...revealedNames(c)];
        for (const raw of nameCands) {
            if (typeof raw !== 'string') continue;
            const t = raw.trim();
            if (!t || isAnySecret(t)) continue;
            addKey(nameMap, t.toLowerCase(), id);
        }
        if (typeof c.name === 'string') {
            const fullName = c.name.trim();
            if (fullName && !isAnySecret(fullName)) {
                const first = fullName.split(/\s+/)[0];
                if (first.length > 2 && !isAnySecret(first)) addKey(firstMap, first.toLowerCase(), id);
            }
        }
    }
    if (!nameMap.size && !idMap.size) return null;
    return (raw, { explicit = false, checkReserved = true } = {}) => {
        const t = String(raw || '').replace(/^[*_\s]+|[*_\s]+$/g, '').trim();
        if (!t || isBadKey(t) || t.includes(':') || /^\d+(?:[:.,/-]\d+)*$/.test(t)) return '';
        if (checkReserved) {
            const firstTok = t.split(/[\s\-–—]+/)[0].toUpperCase();
            if ((explicit ? EXPLICIT_RESERVED_PREFIXES : RESERVED_HEADER_PREFIXES).has(firstTok)) return '';
        }
        if (isAnySecret(t)) return '';
        const low = t.toLowerCase();
        const nm = nameMap.get(low);
        if (nm) return nm.size === 1 ? [...nm][0] : '';
        const fm = (!/\s/.test(low) && low.length > 2) ? firstMap.get(low) : null;
        const idHit = idMap.get(low);
        if (idHit) {
            if (idHit.size !== 1) return '';
            const onlyId = [...idHit][0];
            if (fm && (fm.size > 1 || !fm.has(onlyId))) return '';
            return onlyId;
        }
        if (fm && fm.size === 1) return [...fm][0];
        return '';
    };
}

/**
 * Detect standalone POV-shift headers (e.g. `**[Alice]**`, `*[Alice]*`, `[POV: Alice]`,
 * `**[POV: Alice]**`, `**POV: Alice**`, `**POV**: Alice`, `### [Alice]`) in order of appearance.
 * Returns an array of eligible non-mystery cast IDs (or the last ID string when `opts.last === true`).
 */
export function detectPovHeader(text, cast, opts = {}) {
    const wantLast = !!(opts && opts.last === true);
    const none = () => (wantLast ? '' : []);
    if (typeof text !== 'string' || !text.trim() || !isPlain(cast)) return none();
    const resolveName = buildPublicCastResolver(cast, { allowRevealedMystery: false });
    if (!resolveName) return none();

    const cleaned = stripHiddenForPov(text).replace(INLINE_PHONE_BLOCK_RE, ' ');

    const found = [];
    for (const rawLine of cleaned.split(/\r?\n/)) {
        if (/^(?: {4}|\t)/.test(rawLine)) continue;
        const line = rawLine.trim();
        if (!line || line.length > 100 || line.startsWith('[[') || line.startsWith('>') || line.startsWith('|') || line.startsWith('`')) continue;
        let cand = '';
        let explicit = false;
        let mm = POV_BRACKET_PREFIX_RE.exec(line);
        if (mm) { cand = mm[2] || mm[3] || ''; explicit = true; }
        else if ((mm = POV_EMPH_PREFIX_RE.exec(line))) { cand = mm[2] || mm[4] || ''; explicit = true; }
        else if ((mm = POV_BOLD_LABEL_RE.exec(line))) { cand = mm[2] || ''; explicit = true; }
        else if ((mm = POV_HEADING_PREFIX_RE.exec(line))) { cand = mm[1] || ''; explicit = true; }
        else if ((mm = POV_EMPH_BRACKET_RE.exec(line))) { cand = mm[2] || ''; }
        else if ((mm = POV_HEADING_BRACKET_RE.exec(line))) { cand = mm[2] || mm[3] || ''; }
        if (!cand) continue;
        let id = resolveName(cand, { explicit });
        if (!id && !explicit && !cand.includes(':')) {
            const trimmed = cand.trim();
            const alt = trimmed
                .replace(/^POV\s*(?:[-–—]\s*|\s+)/i, '')
                .replace(/(?:\s*[-–—]\s*|\s*(?:'s|’s)?\s+)POV$/i, '')
                .trim();
            if (alt && alt !== trimmed) id = resolveName(alt, { explicit: true });
        }
        if (id) found.push(id);
    }
    return wantLast ? (found.length ? found[found.length - 1] : '') : found;
}

function isEligiblePovMark(raw, cast, resolver, resolveId) {
    if (!isPlain(cast) || !isSafeKey(raw)) return false;
    const isOk = cid => isSafeKey(cid) && hasOwn(cast, cid)
        && isNarrativeEligible(cast[cid], { id: cid, allowDisabled: true })
        && kindOfChar(cast[cid]) !== 'mystery';
    if (isOk(raw)) return true;
    if (typeof resolveId === 'function') {
        const rid = resolveId(raw);
        if (isOk(rid)) return true;
    }
    return !!(resolver && resolver(raw, { explicit: true, checkReserved: false }));
}

/** Combine explicit `<pov>` style marks with optional standalone POV-header detection. */
export function extractMessagePovs(text, stylePovs, cast, settings, opts = {}) {
    const base = (Array.isArray(stylePovs) ? stylePovs : [])
        .map(x => (typeof x === 'string' ? x.trim() : ''))
        .filter(isSafeKey);
    const resolveId = opts && typeof opts.resolveId === 'function' ? opts.resolveId : null;
    if (base.length) {
        const resolver = buildPublicCastResolver(cast, { allowRevealedMystery: false });
        const valid = base.filter(r => isEligiblePovMark(r, cast, resolver, resolveId));
        if (valid.length) return valid;
        if (cfgFrom(settings).autoDetectHeader) {
            const detected = detectPovHeader(text, cast);
            if (detected.length) return detected;
        }
        return base;
    }
    if (!cfgFrom(settings).autoDetectHeader) return [];
    return detectPovHeader(text, cast);
}

/** Strip hidden reasoning/comment blocks before reading style marks; preserves `<filter="notes">` for notes only. */
export function readSafeStyleMarks(text, readStyleMarksFn, cast, settings, opts = {}) {
    const raw = typeof text === 'string' ? text : '';
    const notes = readStyleMarksFn(stripReasoningBlocks(raw)).notes;
    const rawPovs = readStyleMarksFn(stripHiddenForPov(raw)).povs;
    const cleanRaw = (Array.isArray(rawPovs) ? rawPovs : [])
        .map(x => (typeof x === 'string' ? x.trim() : ''))
        .filter(isSafeKey);
    const resolveId = opts && typeof opts.resolveId === 'function' ? opts.resolveId : null;
    const resolver = cleanRaw.length ? buildPublicCastResolver(cast, { allowRevealedMystery: false }) : null;
    const validRaw = cleanRaw.filter(r => isEligiblePovMark(r, cast, resolver, resolveId));
    const povs = extractMessagePovs(raw, rawPovs, cast, settings, opts);
    return { povs, notes, explicitPov: validRaw.length > 0 };
}

/** Roll back marker-derived `m.currentPov` synchronously before `rbFrom` on swipe/regenerate. */
export function rollbackPovBefore(m, chat, rbFrom, readStyleMarksFn, settings, resolveId) {
    if (!m || m.povLocked || m.povFromMesId == null || !(m.povFromMesId >= rbFrom)) return false;
    const list = Array.isArray(chat) ? chat : [];
    const beforePov = m.currentPov;
    const beforeFrom = m.povFromMesId;
    let found = null;
    for (let i = Math.min(rbFrom, list.length) - 1; i >= 0; i--) {
        const x = list[i];
        if (!x || x.is_system || x.is_user) continue;
        const { povs } = readSafeStyleMarks(x.mes || '', readStyleMarksFn, m.cast, settings, { resolveId });
        if (povs.length) {
            const raw = povs[povs.length - 1];
            const rid = typeof resolveId === 'function' ? resolveId(raw) : '';
            found = { id: rid || raw, mesId: i };
            break;
        }
    }
    if (found) { m.currentPov = found.id; m.povFromMesId = found.mesId; }
    else { m.currentPov = ''; m.povFromMesId = null; }
    return m.currentPov !== beforePov || m.povFromMesId !== beforeFrom;
}

const PHONE_BODY_SKIP_LABELS = new Set([
    'CALL', 'VOICE', 'VOICEMAIL', 'ALERT', 'NOTIFICATION', 'NOTE', 'NOTES', 'TIME', 'DATE', 'DAY',
    'GROUP', 'WITH', 'POV', 'TO', 'FROM', 'SUBJECT', 'POST', 'NEWS', 'SEARCH', 'DRAFT', 'UNSENT',
    'QUOTE', 'MEME', 'EMOJI', 'CALLBACK', 'SYSTEM', 'APP', 'LOCK', 'STATUS', 'HTTP', 'HTTPS',
    'IMG', 'IMAGE', 'PHOTO', 'PIC', 'REACTION', 'REACT', 'TYPING', 'READ', 'DELIVERED', 'EVENT',
    'WORK', 'JOBS', 'GUILD', 'MAIL', 'FORUM', 'SOCIAL', 'TITLE', 'BODY', 'SUMMARY', 'HEADER',
]);
const PHONE_BODY_SPEAKER_RE = /^\s*(?:\[([^\[\]\r\n]{1,40})\]|([\p{L}\p{N}][\p{L}\p{N}_ .'-]{0,39}?)\s*:)/u;

/** Extract public-safe speaker cast IDs from `Name:` / `[name]` lines inside `<phone>` tag bodies. */
export function extractPhoneBodySpeakers(blocks, cast) {
    if (!Array.isArray(blocks) || !blocks.length || !isPlain(cast)) return [];
    const resolve = buildPublicCastResolver(cast, { allowRevealedMystery: true });
    if (!resolve) return [];
    const out = [];
    const seen = new Set();
    for (const b of blocks) {
        if (!b || typeof b !== 'object') continue;
        const body = typeof b.body === 'string'
            ? b.body
            : String(b.raw || '').replace(/^\s*<phone\b[^>]*>/i, '').replace(/<\/phone>\s*$/i, '');
        const clean = stripHiddenBlocks(body, { preserveNewlines: true });
        for (const line of clean.split('\n')) {
            const mm = PHONE_BODY_SPEAKER_RE.exec(line);
            if (!mm) continue;
            const label = (mm[1] || mm[2] || '').trim();
            if (!label || label.includes(':')) continue;
            if (PHONE_BODY_SKIP_LABELS.has(label.toUpperCase())) continue;
            const id = resolve(label, { explicit: true, checkReserved: true });
            if (id && !seen.has(id)) {
                seen.add(id);
                out.push(id);
                if (out.length >= 16) return out;
            }
        }
    }
    return out;
}

/** Derive `voiceChannel` / `noVoiceGuidance` / `voiceIds` for `fireEvent` without leaking mystery `linkedTo`. */
export function eventVoiceOpts(ev, { cast = null, isPubEv = false, isPrivEv = false, isIso = false, isAppEv = false, senderIds = null, privIds = null, fallbackIds = null } = {}) {
    if (!ev || typeof ev !== 'object' || ev.noVoiceGuidance === true) {
        return { voiceChannel: 'none', noVoiceGuidance: true };
    }
    const isUnrevOrHidden = id => {
        if (!isPlain(cast) || !isSafeKey(id) || !hasOwn(cast, id)) return false;
        const c = cast[id];
        if (!c || typeof c !== 'object') return false;
        if (c.hideFromMe === true || (c.mystery && c.mystery.hideFromMe === true)) return true;
        return kindOfChar(c) === 'mystery' && !(c.mystery && c.mystery.revealed === true);
    };
    const senders = Array.isArray(senderIds) ? senderIds.filter(isSafeKey) : [];
    if (senders.length && senders.every(isUnrevOrHidden)) {
        return { voiceChannel: 'none', noVoiceGuidance: true, voiceIds: [] };
    }
    const outs = (Array.isArray(ev.outputs) ? ev.outputs : []).map(x => String(x || '').trim().toLowerCase()).filter(Boolean);
    const chs = (Array.isArray(ev.channels) ? ev.channels : []).map(x => String(x || '').trim().toLowerCase()).filter(Boolean);
    const nonVoiceOut = outs.length > 0 && outs.every(x => ['news', 'alert', 'search', 'calendar', 'jobs'].includes(x));
    const nonVoiceCh = chs.length > 0 && chs.every(x => ['news', 'alert', 'appupdate'].includes(x));
    if (nonVoiceOut || nonVoiceCh) {
        return { voiceChannel: 'none', noVoiceGuidance: true };
    }
    const hasAudio = outs.some(x => x === 'call' || x === 'calls' || x === 'voicemail' || x === 'voicememo') || chs.includes('call');
    const hasWritten = outs.some(x => ['dm', 'group', 'social', 'forum', 'mail', 'app'].includes(x))
        || chs.some(x => ['text', 'group', 'email', 'newsletter', 'social', 'forum'].includes(x));
    const voiceChannel = isPubEv
        ? (hasAudio ? 'public-audio' : 'public')
        : (hasAudio && hasWritten ? 'mixed' : (hasAudio ? 'audio' : 'written'));
    const res = { voiceChannel };
    if (senders.length) {
        res.voiceIds = senders.filter(id => !isUnrevOrHidden(id));
    } else if (isPrivEv && !isIso && !isAppEv && (!Array.isArray(privIds) || !privIds.length) && typeof fallbackIds === 'function') {
        const fb = fallbackIds();
        if (Array.isArray(fb)) res.voiceIds = fb.filter(isSafeKey);
    }
    return res;
}

/** Derive target-aware voice-guidance options for `runCustomAction` / Director `onPlotAction`. */
export function actionVoiceOpts(action, opt = null) {
    const o = isPlain(opt) ? opt : {};
    const target = typeof o.target === 'string' && o.target.trim()
        ? o.target.trim().toLowerCase()
        : (action && typeof action.target === 'string' ? action.target.trim().toLowerCase() : '');
    let res;
    if (target === 'news') res = { voiceChannel: 'none', noVoiceGuidance: true, mayPublish: true };
    else if (target === 'post') res = { voiceChannel: 'public', mayPublish: true };
    else if (target === 'call') res = { voiceChannel: 'audio' };
    else if (target === 'text') res = { voiceChannel: 'written' };
    else if (target === 'app' || target === 'storm') res = { voiceChannel: 'mixed' };
    else {
        const lbl = String((action && action.label) || '').toLowerCase();
        if (lbl.includes('breaking news')) res = { voiceChannel: 'none', noVoiceGuidance: true, mayPublish: true };
        else if (lbl.includes('social drama')) res = { voiceChannel: 'public', mayPublish: true };
        else if (lbl.includes('unknown sender')) res = { voiceChannel: 'none', noVoiceGuidance: true };
        else res = { voiceChannel: 'mixed' };
    }
    if (typeof o.voiceChannel === 'string' && o.voiceChannel.trim()) res.voiceChannel = o.voiceChannel.trim();
    if (typeof o.noVoiceGuidance === 'boolean') res.noVoiceGuidance = o.noVoiceGuidance;
    if (typeof o.mayPublish === 'boolean') res.mayPublish = o.mayPublish;
    return res;
}

/* ------------------------------------------------------------------ 0-Token UI & Mutation Helpers */

/** Count filled narrative fields (8 `c.narrative` fields + unified `c.texting` = 9 total). */
export function countNarrativeFilled(c) {
    if (isNarrativeMasked(c)) {
        return { filled: 0, total: 9, narrativeFilled: 0, hasTxtVoice: false };
    }
    const norm = normalizeNarrativeProfile(c.narrative);
    let narrativeFilled = 0;
    if (norm) {
        for (const k of NARRATIVE_FIELD_KEYS) if (norm[k]) narrativeFilled++;
    }
    const hasTxtVoice = typeof c.texting === 'string' && cleanHiddenAndControl(c.texting).length > 0;
    return { filled: narrativeFilled + (hasTxtVoice ? 1 : 0), total: 9, narrativeFilled, hasTxtVoice };
}

function sanitizePreviewDraft(raw) {
    if (!isPlain(raw)) return null;
    const out = Object.create(null);
    let any = false;
    if (hasOwn(raw, 'enabled') && typeof raw.enabled === 'boolean') { out.enabled = raw.enabled; any = true; }
    if (hasOwn(raw, 'texting') && (raw.texting === null || typeof raw.texting === 'string')) {
        out.texting = raw.texting === null ? '' : raw.texting;
        any = true;
    }
    for (const k of NARRATIVE_FIELD_KEYS) {
        if (!hasOwn(raw, k)) continue;
        const v = raw[k];
        if (v === null || typeof v === 'string') { out[k] = v === null ? '' : v; any = true; }
    }
    return any ? out : null;
}

/** 0-token preview of exact sanitized POV, present, and Phone Comms (text/call/public) handoff for `id`. */
export function previewNarrativeHandoff(m, id, settings, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const cfg = cfgFrom(settings);
    const personaId = typeof o.personaId === 'string' ? o.personaId.trim() : '';
    const emptyInj = () => ({ text: '', tier: cfg.tier, tokens: 0, redacted: 0, povId: '', presentIds: [], omitted: [], truncated: false });
    const emptyPh = channel => ({ text: '', channel, tokens: 0, ids: [], redacted: 0, omitted: [], truncated: false });
    const rawC = (isSafeKey(id) && m && isPlain(m.cast) && hasOwn(m.cast, id)) ? m.cast[id] : null;
    if (!rawC || isNarrativeMasked(rawC, { id })) {
        return {
            masked: true, disabled: false, pending: false, povEligible: false, excluded: false,
            isPersona: false, personaId,
            pov: emptyInj(), present: emptyInj(),
            phoneText: emptyPh('written'), phoneCall: emptyPh('audio'), phonePublic: emptyPh('public'),
            counts: { filled: 0, total: 9, narrativeFilled: 0, hasTxtVoice: false },
            tokens: { pov: 0, present: 0, phoneText: 0, phoneCall: 0, phonePublic: 0 },
        };
    }
    const draft = sanitizePreviewDraft(o.draft);
    let c = rawC;
    let pm = m;
    if (draft) {
        const draftC = Object.assign(Object.create(null), rawC);
        if (hasOwn(draft, 'texting')) draftC.texting = draft.texting;
        const draftNarr = Object.assign(Object.create(null), isPlain(rawC.narrative) ? rawC.narrative : { enabled: true });
        if (hasOwn(draft, 'enabled')) draftNarr.enabled = draft.enabled;
        for (const k of NARRATIVE_FIELD_KEYS) {
            if (hasOwn(draft, k)) draftNarr[k] = draft[k];
        }
        draftC.narrative = draftNarr;
        const draftCast = Object.assign(Object.create(null), m.cast);
        draftCast[id] = draftC;
        pm = Object.assign(Object.create(null), m, { cast: draftCast });
        c = draftC;
    }
    const base = {
        scrub: o.scrub || o.scrubProseCredentials || null,
        checkPremise: o.checkPremise || o.containsArcPremise || null,
        checkLeaks: o.checkLeaks || o.detectSecretLeaks || null,
        checkHidden: o.checkHidden || null,
    };
    const pending = c.pending === true;
    const povEligible = kindOfChar(c) !== 'mystery' && !pending;
    const excluded = !!(pm.scene && Array.isArray(pm.scene.excludes) && pm.scene.excludes.includes(id));
    const isPersona = !!(personaId && personaId === id);
    const pov = povEligible
        ? buildNarrativeInjection(pm, settings, Object.assign({}, base, { activePov: id, present: [], mode: 'normal', personaId }))
        : emptyInj();
    const present = buildNarrativeInjection(pm, settings, Object.assign({}, base, { activePov: '', present: [id], mode: 'normal', personaId: isPersona ? personaId : '' }));
    const phoneText = buildPhoneCommsGuidance(pm, settings, Object.assign({}, base, { kind: 'replies', voiceChannel: 'written', ids: [id], psycheIds: [id], psycheOnly: true, audience: [id], isPublic: false, noPsyche: false, system: '', user: '' }));
    const phoneCall = buildPhoneCommsGuidance(pm, settings, Object.assign({}, base, { kind: 'calls', voiceChannel: 'audio', ids: [id], psycheIds: [id], psycheOnly: true, audience: [id], isPublic: false, noPsyche: false, system: '', user: '' }));
    const phonePublic = buildPhoneCommsGuidance(pm, settings, Object.assign({}, base, { kind: 'feed:social', voiceChannel: 'public', ids: [id], isPublic: true, noPsyche: true, system: '', user: '' }));
    const counts = countNarrativeFilled(c);
    const tokens = {
        pov: pov.tokens,
        present: present.tokens,
        phoneText: phoneText.tokens,
        phoneCall: phoneCall.tokens,
        phonePublic: phonePublic.tokens,
    };
    const disabled = isPlain(c.narrative) && c.narrative.enabled === false;
    return { masked: false, disabled, pending, povEligible, excluded, isPersona, personaId, pov, present, phoneText, phoneCall, phonePublic, counts, tokens };
}

/** 0-token estimated handoff token counts for `id`. */
export function estimateNarrativeTokens(m, id, settings, opts = {}) {
    return previewNarrativeHandoff(m, id, settings, opts).tokens;
}

/** Set one field on `c.narrative` (`enabled` or one of the 8 keys) or unified `texting`. */
export function setNarrativeField(c, key, value) {
    if (!c || typeof c !== 'object' || isNarrativeMasked(c)) return false;
    if (key === 'texting') {
        if (value === null) { c.texting = ''; return true; }
        if (typeof value !== 'string') return false;
        c.texting = sliceCodePoints(cleanHiddenAndControl(value), TXT_VOICE_CAP).trim();
        return true;
    }
    const base = normalizeNarrativeProfile(c.narrative, { keepEmpty: true });
    if (key === 'enabled') {
        if (typeof value !== 'boolean') return false;
        base.enabled = value;
    } else if (NARRATIVE_FIELD_SET.has(key)) {
        if (value !== null && typeof value !== 'string') return false;
        base[key] = value === null ? '' : value;
    } else {
        return false;
    }
    const next = normalizeNarrativeProfile(base);
    if (next) c.narrative = next;
    else delete c.narrative;
    return true;
}

/** Copy `c.persona.outer` -> `demeanor` and `c.persona.inner` -> `internalWorld` (no-op & spoiler-safe). */
export function copyPersonaToNarrative(c, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const warnings = [];
    const omitted = [];
    if (!c || typeof c !== 'object' || isNarrativeMasked(c) || !isPlain(c.persona)) {
        return { changed: false, copied: [], warnings, omitted };
    }
    const overwrite = !!o.overwrite;
    const doSanitize = !!(o.sanitize || o.m || o.settings || o.scrub || o.checkPremise || o.checkLeaks || o.checkHidden);
    const cur = normalizeNarrativeProfile(c.narrative, { keepEmpty: true });
    const copied = [];
    for (const [srcKey, dstKey] of [['outer', 'demeanor'], ['inner', 'internalWorld']]) {
        const raw = typeof c.persona[srcKey] === 'string' ? c.persona[srcKey] : '';
        if (!raw.trim()) continue;
        if (!overwrite && cur[dstKey]) continue;
        const spec = FIELD_BY_KEY.get(dstKey);
        let capped = '';
        if (doSanitize) {
            const res = sanitizeNarrativeText(raw, {
                m: o.m || null, settings: o.settings || null, cap: spec.cap,
                audience: [], isPublic: true,
                scrub: o.scrub || null, checkPremise: o.checkPremise || null,
                checkLeaks: o.checkLeaks || null, checkHidden: o.checkHidden || null,
                stripTraitTags: false, neutralizeBrackets: false, stripAngleTags: true,
            });
            if (res.blocked) {
                const why = res.reason === 'arc-premise' ? 'matched a hidden plot-arc premise' : 'matched an unrevealed secret';
                warnings.push(`Skipped "${spec.label}" (${why}).`);
                omitted.push({ field: dstKey, reason: res.reason });
                continue;
            }
            if (res.redacted && res.reason === 'credential') {
                if (!res.text) {
                    warnings.push(`Skipped "${spec.label}" (contained only a credential).`);
                    omitted.push({ field: dstKey, reason: 'credential' });
                    continue;
                }
                warnings.push(`Redacted a credential while copying "${spec.label}".`);
            }
            capped = res.text;
        } else {
            capped = sliceCodePoints(cleanHiddenAndControl(raw), spec.cap).trim();
        }
        if (!capped) continue;
        if (capped === (cur[dstKey] || '')) continue;
        cur[dstKey] = capped;
        copied.push(dstKey);
    }
    if (!copied.length) return { changed: false, copied: [], warnings, omitted };
    if (!o.dryRun) {
        const next = normalizeNarrativeProfile(cur);
        if (next) c.narrative = next;
        else delete c.narrative;
    }
    return { changed: true, copied, warnings, omitted };
}

/* ------------------------------------------------------------------ Host-Level Glue */

/** Compact adapter called from `callPhoneAI` in `index.js`. Returns guidance string or `''`. */
export function phoneCommsForCall(m, s, p, origUser, kind, isPub, o, { mentionedIds, activeIds, scrub } = {}) {
    if (!m || !o || o.noVoiceGuidance === true) return '';
    const res = buildPhoneCommsGuidance(m, s, {
        kind,
        voiceChannel: o.voiceChannel,
        noVoiceGuidance: o.noVoiceGuidance,
        isPublic: !!(isPub || o.viewer === 'public'),
        viewer: o.viewer,
        mayPublish: !!o.mayPublish,
        noPsyche: !!o.noPsyche,
        isolated: !!o.isolated,
        psycheOnly: !!o.psycheOnly,
        namesOnly: !!o.namesOnly,
        ids: o.ids,
        psycheIds: o.psycheIds,
        voiceIds: o.voiceIds,
        audience: o.audience,
        voiceAudience: o.voiceAudience,
        system: p && p.system,
        user: p && p.user,
        mentionText: origUser,
        getMentionedIds: typeof mentionedIds === 'function' ? mentionedIds : null,
        getFallbackIds: typeof activeIds === 'function' ? () => [...activeIds(origUser, o.pov ? [o.pov] : [])] : null,
        scrub,
    });
    return res.text || '';
}

function defaultLoreEntryAllowed(m, loreMap, curChatId, bookName, e) {
    if (!loreMap || !bookName || !e || e.uid == null) return true;
    const k = `${bookName}::${e.uid}`;
    if (!hasOwn(loreMap, k)) return true;
    const info = loreMap[k];
    if (!info || typeof info !== 'object') return true;
    if (info.rolledBack) return false;
    if (Array.isArray(info.knowers) && info.knowers.includes('__none__')) return false;
    if (info.chatId && curChatId && info.chatId !== curChatId) {
        if (!Array.isArray(m && m.ancestorChatIds) || !m.ancestorChatIds.includes(info.chatId)) return false;
    }
    return true;
}

/** Collect BunnyMo / CarrotKernel tag blocks from chat, lorebooks (`opts.books` or `activeBooks`), and `state.activeLore`. */
export async function collectBunnyTagsWith(host, opts = {}) {
    const out = Object.create(null);
    if (!host || typeof host !== 'object') return out;
    const o = isPlain(opts) ? opts : {};
    const c = typeof host.ctx === 'function' ? host.ctx() : {};
    const m0 = typeof host.mem === 'function' ? host.mem() : null;
    const epoch0 = host.state ? host.state.chatEpoch : undefined;
    const activeLore0 = host.state && Array.isArray(host.state.activeLore) ? host.state.activeLore.slice() : [];
    const curChatId = (m0 && m0.chatId) || (host.state && host.state.memory && host.state.memory.chatId) || '';
    const loreMap0 = m0 && isPlain(m0.loreMap) ? m0.loreMap : null;
    const alive = () => (!host.state || host.state.chatEpoch === epoch0) && (typeof host.mem !== 'function' || host.mem() === m0);

    const strip = !!o.stripHidden;
    const canRead = typeof o.canReadEntry === 'function' ? o.canReadEntry : null;
    const allowEntry = (b, e) => (canRead ? canRead(b, e) : defaultLoreEntryAllowed(m0, loreMap0, curChatId, b, e));
    const clean = txt => (strip ? stripHiddenTags(stripHiddenText(stripUnsafeTagBlocks(txt), { phoneMode: 'strip' })) : String(txt || ''));
    const add = txt => parseBunnyBlocks(clean(txt), out);

    const castObj = m0 && isPlain(m0.cast) ? m0.cast : null;
    const rawFocusId = typeof o.focusId === 'string' && isSafeKey(o.focusId.trim()) ? o.focusId.trim() : '';
    const focusChar = isPlain(o.focusChar) && !isNarrativeMasked(o.focusChar, { id: rawFocusId }) ? o.focusChar : null;
    const allCast = castObj
        ? Object.values(castObj).filter(ch => ch && typeof ch === 'object' && !Array.isArray(ch))
        : (focusChar ? [focusChar] : []);
    if (focusChar && !allCast.includes(focusChar)) allCast.push(focusChar);
    const isAnySec = val => allCast.some(ch => isSecretName(ch, val) || !!containsSecretName(ch, val));
    const focusIds = new Set();
    if (focusChar) {
        if (rawFocusId) focusIds.add(rawFocusId);
        if (typeof focusChar.id === 'string' && isSafeKey(focusChar.id.trim())) focusIds.add(focusChar.id.trim());
    }
    const focusNames = [];
    if (focusChar) {
        const seenN = new Set();
        const rawList = [focusChar.name, focusChar.handle, ...(Array.isArray(focusChar.aliases) ? focusChar.aliases : []), ...focusIds];
        for (const x of rawList) {
            if (typeof x !== 'string') continue;
            const t = x.trim();
            const low = t.toLowerCase();
            if (!isSafeKey(t) || seenN.has(low) || isAnySec(t)) continue;
            seenN.add(low);
            focusNames.push(t);
        }
    }
    const focusKey = focusNames[0] || '';
    const focusHeadNames = focusChar
        ? [focusChar.name, focusChar.handle, ...(Array.isArray(focusChar.aliases) ? focusChar.aliases : [])]
            .filter(x => typeof x === 'string' && isSafeKey(x.trim()) && !isAnySec(x.trim()))
            .map(x => x.trim())
        : [];
    const focusLoreIds = [...focusIds].filter(x => x.length >= 4 && !isAnySec(x)).map(x => x.toLowerCase());
    let focusExtra = '';
    const filterFocusTags = raw => {
        if (!strip || !raw) return raw;
        const kept = [];
        for (const tok of (raw.match(/<[^<>\r\n]+>/g) || [])) {
            if (SPOILER_TAG_RE.test(tok)) continue;
            if (m0 && checkSpoiler(tok, m0, { audience: [], isPublic: true })) continue;
            if (!m0 && isAnySec(tok)) continue;
            kept.push(tok);
        }
        return kept.join(', ');
    };
    const addEntry = (bookName, e) => {
        const cleaned = clean(e.content);
        { const k0 = bookName && e.uid != null ? `${bookName}::${e.uid}` : ''; const r0 = loreMap0 && k0 && hasOwn(loreMap0, k0) ? loreMap0[k0] : null; if (r0 && !r0.rolledBack && r0.source === 'memories') return; } // a memory's topic tags are not the profile's tags
        parseBunnyBlocks(cleaned, out);
        if (focusKey && (focusHeadNames.length || focusIds.size)) {
            const lmKey = bookName && e.uid != null ? `${bookName}::${e.uid}` : '';
            const lm = loreMap0 && lmKey && hasOwn(loreMap0, lmKey) ? loreMap0[lmKey] : null;
            let isPrimary = false;
            if (lm && !lm.rolledBack) {
                if (lm.source === 'memories') return;
                if (typeof lm.charId === 'string' && lm.charId) {
                    isPrimary = focusIds.has(lm.charId);
                }
            }
            if (!isPrimary && !(lm && typeof lm.charId === 'string' && lm.charId)) {
                const keys = Array.isArray(e.key)
                    ? e.key.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean)
                    : (typeof e.key === 'string' ? e.key.split(',').map(x => x.trim()).filter(Boolean) : []);
                const comment = typeof e.comment === 'string' ? e.comment.trim() : '';
                const head = `${comment} ${keys.join(' ')}`;
                isPrimary = (head.trim() && focusHeadNames.some(n => wordMatch(head, n)))
                    || (focusLoreIds.length > 0 && (focusLoreIds.includes(comment.toLowerCase()) || keys.some(k => focusLoreIds.includes(k.toLowerCase()))));
            }
            if (isPrimary) {
                const ext = filterFocusTags(extractEntryBunnyTags(cleaned));
                if (ext) focusExtra = mergeBunnyTags(focusExtra, ext);
            }
        }
    };

    ((c && c.chat) || []).slice(-200).forEach(x => { if (x && (!strip || !x.is_system)) add(x.mes); });

    const rawBooks = Array.isArray(o.books) ? o.books : (typeof host.activeBooks === 'function' ? host.activeBooks() : []);
    const books = [...new Set((rawBooks || []).filter(b => typeof b === 'string' && b.trim()).map(b => b.trim()))].slice(0, 24);
    const seenBooks = new Set();
    const seenEntries = new Set();
    const seenAnon = new Set();
    const loadFn = typeof o.loadBook === 'function'
        ? o.loadBook
        : (c && typeof c.loadWorldInfo === 'function' ? b => c.loadWorldInfo(b) : null);
    if (loadFn) {
        for (const b of books) {
            let book = null;
            try { book = await loadFn(b); } catch (e) { /* skip unreadable book */ }
            if (!alive()) return Object.create(null);
            if (!book || !book.entries) continue;
            try {
                seenBooks.add(b);
                for (const e of Object.values(book.entries)) {
                    if (!e || e.disable) continue;
                    if (e.uid != null) seenEntries.add(`${b}::${e.uid}`);
                    if (allowEntry(b, e)) addEntry(b, e);
                }
            } catch (e) { /* skip unreadable book */ }
        }
    }
    if (!alive()) return Object.create(null);
    for (const e of activeLore0) {
        if (!e || e.disable) continue;
        const w = typeof e.world === 'string' ? e.world.trim() : '';
        if (w && e.uid != null) {
            const ek = `${w}::${e.uid}`;
            if (seenEntries.has(ek)) continue;
            seenEntries.add(ek);
        } else if (w && seenBooks.has(w)) {
            continue;
        } else {
            const ak = `${w}\0${e.uid ?? ''}\0${e.comment || ''}\0${e.content || ''}`;
            if (seenAnon.has(ak)) continue;
            seenAnon.add(ak);
        }
        if (!allowEntry(w, e)) continue;
        addEntry(w, e);
    }
    if (focusExtra && focusKey) {
        const existing = matchBunnyTagKeys(focusChar, out, { cast: castObj, safeNames: focusNames });
        const targetKey = existing[0] || focusKey;
        const prev = hasOwn(out, targetKey) ? out[targetKey] : '';
        const merged = mergeBunnyTags(prev, focusExtra);
        if (merged) out[targetKey] = merged;
    }
    return out;
}

/** Epoch-guarded, loreMap-gated `attachBunnyTags` implementation for `index.js`. */
export async function attachBunnyTagsWith(host) {
    if (!host || typeof host.mem !== 'function' || typeof host.bunnyTags !== 'function') return 0;
    const m = host.mem();
    if (!m || !isPlain(m.cast)) return 0;
    const epoch = host.state ? host.state.chatEpoch : undefined;
    const curChatId = m.chatId || (host.state && host.state.memory && host.state.memory.chatId) || '';
    const lm = isPlain(m.loreMap) ? m.loreMap : null;
    const all = await host.bunnyTags({
        stripHidden: true,
        canReadEntry: (b, e) => defaultLoreEntryAllowed(m, lm, curChatId, b, e),
    });
    if ((host.state && host.state.chatEpoch !== epoch) || host.mem() !== m) return 0;
    let n = 0;
    for (const c of Object.values(m.cast)) {
        if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
        const t = host.tagsFor(c, all, { cast: m.cast });
        if (t && t !== c.tags) { c.tags = t; n++; }
    }
    if (n) {
        if (typeof host.saveMemory === 'function') host.saveMemory();
        if (typeof host.rebuildEngine === 'function') host.rebuildEngine();
    }
    return n;
}

function dropPremiseLines(m, lines) {
    if (!m || !lines.length) return { lines, dropped: false };
    let dropped = false;
    const kept = [];
    for (const ln of lines) {
        if (!ln.trim()) continue;
        if (containsArcPremise(m, ln)) { dropped = true; continue; }
        kept.push(ln);
    }
    if (kept.length > 1 && containsArcPremise(m, kept.join('\n'))) {
        dropped = true;
        const bad = new Set();
        for (let i = 0; i < kept.length - 1; i++) {
            if (containsArcPremise(m, `${kept[i]}\n${kept[i + 1]}`)) { bad.add(i); bad.add(i + 1); }
        }
        const rem = kept.filter((_, i) => !bad.has(i));
        if (!rem.length || containsArcPremise(m, rem.join('\n'))) return { lines: [], dropped: true };
        return { lines: rem, dropped: true };
    }
    return { lines: kept, dropped };
}

function stripHiddenLinkClauses(line, hiddenTerms) {
    if (!hiddenTerms.length) return { line, dropped: false };
    const mm = /^(Relationships|Phone contacts):\s*([\s\S]*)$/.exec(line);
    if (!mm) return { line, dropped: false };
    const clauses = mm[2].split(/;\s*/).filter(Boolean);
    const kept = clauses.filter(cl => {
        const fl = foldText(cl).replace(/\s+/g, ' ').trim();
        return !hiddenTerms.some(t => wordMatch(fl, t));
    });
    const dropped = kept.length !== clauses.length;
    return { line: kept.length ? `${mm[1]}: ${kept.join('; ')}` : '', dropped };
}

/** Build spoiler-safe `charLoreFacts` + BunnyMo tag context for `assistField` on narrative fields (and `texting`). */
export async function buildAssistNarrativeContext(host, { charId = '', field = '', m = null, s = null } = {}) {
    const h = host && typeof host === 'object' ? host : {};
    const fKey = typeof field === 'string' ? field.trim() : '';
    const isNarrKey = NARRATIVE_FIELD_SET.has(fKey);
    const isTexting = fKey === 'texting';
    if (!isNarrKey && !isTexting) {
        return { isNarrative: false, blocked: false, aborted: false, text: '', redactLog: false, storyOpts: { kind: 'suggest' }, castOpts: undefined, clean: v => v, finish: null };
    }

    const cid = typeof charId === 'string' ? charId.trim() : '';
    const scrub = typeof h.scrub === 'function' ? h.scrub : scrubProseCredentials;
    let droppedLeak = false;
    const clean = v => {
        if (typeof v !== 'string') return '';
        const chk = sanitizeProposedNarrativeField(fKey, v, { m, settings: s, isTexting, scrub });
        if (!chk.ok) {
            if (chk.reason === 'secret-leak' || chk.reason === 'arc-premise') droppedLeak = true;
            return '';
        }
        if (chk.redacted) droppedLeak = true;
        return chk.text;
    };
    const finish = (j, wantList, promptLogIds) => {
        const rawOpts = (j && Array.isArray(j.options)) ? j.options.filter(x => typeof x === 'string') : [];
        const opts = rawOpts.map(clean).filter(Boolean);
        const val = (j && typeof j.value === 'string') ? clean(j.value) : '';
        if (droppedLeak && typeof h.redactPromptLogEntries === 'function' && Array.isArray(promptLogIds) && promptLogIds.length) {
            try { h.redactPromptLogEntries(promptLogIds); } catch (e) { /* ignore */ }
        }
        return wantList ? opts : (val || opts[0] || '');
    };
    const blockedRes = () => ({ isNarrative: true, blocked: true, aborted: false, text: '', redactLog: false, storyOpts: { kind: 'suggest', viewer: 'public' }, castOpts: undefined, clean, finish });
    if (cid && isBadKey(cid)) return blockedRes();

    const parts = [];
    let redactLog = false;
    let validCid = '';
    if (cid && m && isPlain(m.cast) && hasOwn(m.cast, cid)) {
        const c = m.cast[cid];
        const masked = isNarrativeMasked(c, { id: cid });
        const allowEntityTxt = isTexting && c && typeof c === 'object' && !Array.isArray(c)
            && !(typeof c.id === 'string' && c.id && isBadKey(c.id))
            && kindOfChar(c) === 'entity' && c.hideFromMe !== true
            && !(c.mystery && c.mystery.hideFromMe === true);
        if (masked && !allowEntityTxt) return blockedRes();
        validCid = cid;
        if (typeof h.charLoreFacts === 'function') {
            try {
                const rawFacts = String(h.charLoreFacts(cid) || '');
                if (rawFacts.trim()) {
                    const hiddenTerms = [];
                    for (const [ok, ch] of Object.entries(m.cast)) {
                        if (!ch || typeof ch !== 'object' || Array.isArray(ch) || ok === cid) continue;
                        const isHidOrUnrev = ch.hideFromMe === true
                            || !!(ch.mystery && ch.mystery.hideFromMe === true)
                            || (kindOfChar(ch) === 'mystery' && !(ch.mystery && ch.mystery.revealed === true));
                        if (!isHidOrUnrev) continue;
                        for (const nm of [ok, ch.id, ch.name, ch.handle]) {
                            const ft = typeof nm === 'string' ? foldText(nm).replace(/\s+/g, ' ').trim() : '';
                            if (ft.length >= 3) hiddenTerms.push(ft);
                        }
                    }
                    const stripped = stripHiddenBlocks(rawFacts, { preserveNewlines: true });
                    const preLines = [];
                    for (const rawLn of stripped.split('\n')) {
                        const ln = rawLn.trim();
                        if (!ln) continue;
                        const cl = stripHiddenLinkClauses(ln, hiddenTerms);
                        if (cl.dropped) redactLog = true;
                        if (cl.line) preLines.push(cl.line);
                    }
                    const prePrem = dropPremiseLines(m, preLines);
                    if (prePrem.dropped) redactLog = true;
                    if (prePrem.lines.length) {
                        const mk = maskSensitiveText(prePrem.lines.join('\n'), m, s, {
                            allowSecrets: false, allowHiddenMystery: false, publicOnly: true, host: h,
                        });
                        if (mk.redacted) redactLog = true;
                        const postLines = [];
                        for (const rawLn of stripHiddenBlocks(mk.text, { preserveNewlines: true }).split('\n')) {
                            const ln = rawLn.trim();
                            if (!ln) continue;
                            if (checkSpoiler(ln, m, { audience: [], isPublic: true })) { redactLog = true; continue; }
                            postLines.push(ln);
                        }
                        const postPrem = dropPremiseLines(m, postLines);
                        if (postPrem.dropped) redactLog = true;
                        const joined = postPrem.lines.join('\n');
                        if (joined && !checkSpoiler(joined, m, { audience: [], isPublic: true })) {
                            const scrubbed = String(scrub(joined, s) ?? '');
                            if (scrubbed !== joined) redactLog = true;
                            if (!containsArcPremise(m, scrubbed)) {
                                const factsText = sliceSafeHead(scrubbed, 1200).trim();
                                if (factsText) parts.push(`CHARACTER FACTS:\n${factsText}`);
                            }
                        } else if (joined) {
                            redactLog = true;
                        }
                    }
                }
            } catch (e) { /* ignore */ }
        }
        const bm = s && s.integrations && s.integrations.bunnymo;
        const bmOn = !bm || (bm.enabled !== false && bm.useInPrompts !== false);
        if (bmOn && typeof h.proposeHost === 'function') {
            try {
                const col = await collectProposalSources(h.proposeHost(), {
                    sources: ['tags'], selectedOnly: true, charId: cid,
                    filterLoreByChar: true, includeSecrets: false, redactLog: false,
                });
                if (col && col.aborted) {
                    return { isNarrative: true, blocked: false, aborted: true, text: '', redactLog, storyOpts: { kind: 'suggest', viewer: [validCid] }, castOpts: { ids: [validCid] }, clean, finish };
                }
                if (col) {
                    const row = Array.isArray(col.sources) ? col.sources.find(r => r && r.id === 'tags') : null;
                    if (row && row.text && row.text.trim()) {
                        const tagLines = stripHiddenBlocks(row.text, { preserveNewlines: true }).split('\n').map(l => l.trim()).filter(Boolean);
                        const tagPrem = dropPremiseLines(m, tagLines);
                        if (tagPrem.dropped) redactLog = true;
                        const scrubbedTags = tagPrem.lines.length ? String(scrub(tagPrem.lines.join('\n'), s) ?? '') : '';
                        const safeTags = (scrubbedTags && !containsArcPremise(m, scrubbedTags)) ? sliceSafeHead(scrubbedTags, 800).trim() : '';
                        if (safeTags) parts.push(`BUNNYMO TAGS (translate into concrete prose; never copy raw <TAG:...>):\n${safeTags}`);
                        if (row.containsSecret) redactLog = true;
                    }
                }
            } catch (e) { /* ignore */ }
        }
    }
    const spec = isTexting ? TXT_VOICE_SPEC : FIELD_BY_KEY.get(fKey);
    parts.push(`NARRATIVE FIELD GUIDE (${spec.label}, max ${spec.cap} chars):\n${spec.desc}\n${NARRATIVE_VOICE_CONTRAST_GUIDE}`);
    return {
        isNarrative: true,
        blocked: false,
        aborted: false,
        text: `\n\n${parts.join('\n\n')}`,
        redactLog,
        storyOpts: { kind: 'suggest', viewer: validCid ? [validCid] : 'public' },
        castOpts: validCid ? { ids: [validCid] } : undefined,
        clean,
        finish,
    };
}

/** Create the host-bound `api.*` surface for `index.js` (mirrors `PEH.createExtraApi`). */
export function createNarrativeApi(getHost, { NARRATIVE_FILL_FIELDS = [], ALL_FILL_FIELDS = [], self = null } = {}) {
    const pinField = (c, key) => {
        if (!c || typeof c !== 'object') return;
        if (!isPlain(c.userSet)) c.userSet = {};
        c.userSet[key === 'texting' ? 'texting' : `narrative:${key}`] = 1;
    };
    const previewOptsFor = (h, opts) => {
        const out = { personaId: h.personaIdNow(), scrub: h.scrub };
        if (isPlain(opts)) {
            if (hasOwn(opts, 'personaId') && typeof opts.personaId === 'string') out.personaId = opts.personaId;
            if (hasOwn(opts, 'draft')) {
                const d = sanitizePreviewDraft(opts.draft);
                if (d) out.draft = d;
            }
        }
        return out;
    };
    const isStaleCall = (h, m, o) => {
        if (hasOwn(o, 'chatEpoch') && o.chatEpoch !== undefined && h.state && o.chatEpoch !== h.state.chatEpoch) return true;
        if (hasOwn(o, 'chatId') && o.chatId !== undefined && o.chatId !== null) {
            const curChatId = (m && m.chatId) || (h.state && h.state.memory && h.state.memory.chatId) || '';
            if (String(o.chatId) !== String(curChatId)) return true;
        }
        return false;
    };
    const snapLabelFor = (h, m, c, id) => {
        const nm = safeDisplayName(c, id, { m, settings: typeof h.S === 'function' ? h.S() : null, scrub: h.scrub });
        return nm.name || 'profile';
    };
    return {
        NARRATIVE_HANDOFF: self,
        NARRATIVE_FIELDS,
        NARRATIVE_EXTERNAL_KEYS,
        NARRATIVE_POV_KEYS,
        NARRATIVE_FIELD_KEYS,
        NARRATIVE_FIELD_CAPS,
        TXT_VOICE_CAP,
        TXT_VOICE_SPEC,
        DEFAULT_POV_HANDOFF,
        defaultPovHandoff,
        POV_HANDOFF_LIMITS,
        POV_HANDOFF_TIERS,
        VOICE_CHANNELS,
        NARRATIVE_FILL_DEFAULT_SOURCES,
        NARRATIVE_LORE_ENTRY_CAP,
        NARRATIVE_VOICE_CONTRAST_GUIDE,
        NARRATIVE_FILL_FIELDS,
        ALL_FILL_FIELDS,
        normalizeNarrativeProfile,
        normalizePovHandoffSettings,
        isNarrativeEligible,
        isNarrativeMasked,
        countNarrativeFilled,
        detectPovHeader,
        buildNarrativeInjection,
        buildPhoneCommsGuidance,
        personaIdNow: () => {
            const h = getHost();
            return typeof h.personaIdNow === 'function' ? h.personaIdNow() : '';
        },
        previewNarrativeHandoff: (id, opts = {}) => {
            const h = getHost();
            return previewNarrativeHandoff(h.mem(), id, h.S(), previewOptsFor(h, opts));
        },
        estimateNarrativeTokens: (id, opts = {}) => {
            const h = getHost();
            return estimateNarrativeTokens(h.mem(), id, h.S(), previewOptsFor(h, opts));
        },
        updateNarrativeProfile: (id, patch, opts = {}) => {
            const h = getHost();
            const m = h.mem();
            const o = isPlain(opts) ? opts : {};
            if (isStaleCall(h, m, o)) return { ok: false, aborted: true, error: 'Chat changed.' };
            if (!m || !isPlain(m.cast) || !isSafeKey(id) || !hasOwn(m.cast, id)) return { ok: false, error: 'Profile not found.' };
            const c = m.cast[id];
            if (isNarrativeMasked(c, { id })) return { ok: false, error: 'Narrative fields are unavailable for this profile.' };
            if (!isPlain(patch)) return { ok: false, error: 'Invalid narrative patch.' };
            const keys = ['enabled', 'texting', ...NARRATIVE_FIELD_KEYS].filter(k => hasOwn(patch, k) && patch[k] !== undefined);
            if (!keys.length) return { ok: false, error: 'No narrative fields provided.' };
            const validKeys = keys.filter(k => {
                if (k === 'enabled') return typeof patch[k] === 'boolean';
                return patch[k] === null || typeof patch[k] === 'string';
            });
            if (!validKeys.length) return { ok: false, error: 'No valid narrative values provided.' };
            if (o.snapshot && typeof h.snapshot === 'function') h.snapshot(`narrative: ${snapLabelFor(h, m, c, id)}`);
            let touched = false;
            let contentTouched = false;
            let textingChanged = false;
            const prevTexting = typeof c.texting === 'string' ? c.texting : '';
            for (const k of validKeys) {
                if (!setNarrativeField(c, k, patch[k])) continue;
                touched = true;
                if (k !== 'enabled') contentTouched = true;
                if (k === 'texting' && c.texting !== prevTexting) textingChanged = true;
                if (o.pin !== false && k !== 'enabled') pinField(c, k);
            }
            if (!touched) return { ok: false, error: 'No valid narrative values provided.' };
            if (o.lock !== false && contentTouched) c.locked = true;
            if (typeof h.saveMemory === 'function') h.saveMemory();
            if (textingChanged && typeof h.rebuildEngine === 'function') h.rebuildEngine();
            if (typeof h.updateInjection === 'function') h.updateInjection();
            return { ok: true, narrative: c.narrative ? Object.assign({}, c.narrative) : null, counts: countNarrativeFilled(c) };
        },
        copyPersonaToNarrative: (id, opts = {}) => {
            const h = getHost();
            const m = h.mem();
            const o = isPlain(opts) ? opts : {};
            const fail = (error, extra = {}) => Object.assign({ ok: false, changed: false, copied: [], warnings: [], omitted: [], error }, extra);
            if (isStaleCall(h, m, o)) return fail('Chat changed.', { aborted: true });
            if (!m || !isPlain(m.cast) || !isSafeKey(id) || !hasOwn(m.cast, id)) return fail('Profile not found.');
            const c = m.cast[id];
            if (isNarrativeMasked(c, { id })) return fail('Narrative fields are unavailable for this profile.');
            const copyOpts = { overwrite: !!o.overwrite, m, settings: h.S(), scrub: h.scrub, sanitize: true };
            const wantSnap = o.snapshot === true || (o.overwrite === true && o.snapshot !== false);
            if (wantSnap && typeof h.snapshot === 'function') {
                const plan = copyPersonaToNarrative(c, Object.assign({}, copyOpts, { dryRun: true }));
                if (plan.changed) h.snapshot(`narrative: ${snapLabelFor(h, m, c, id)}`);
            }
            const res = copyPersonaToNarrative(c, copyOpts);
            if (res.changed) {
                if (o.pin !== false) for (const k of res.copied) pinField(c, k);
                if (o.lock !== false) c.locked = true;
                if (typeof h.saveMemory === 'function') h.saveMemory();
                if (typeof h.updateInjection === 'function') h.updateInjection();
            }
            return {
                ok: true, changed: res.changed, copied: res.copied,
                warnings: res.warnings, omitted: res.omitted,
                narrative: c.narrative ? Object.assign({}, c.narrative) : null,
                counts: countNarrativeFilled(c),
            };
        },
        setActivePov: (id, opts = {}) => {
            const h = getHost();
            const m = h.mem();
            const o = isPlain(opts) ? opts : {};
            if (!m || !isPlain(m.cast)) return { ok: false, error: 'No active chat.' };
            const clearing = id === '' || id === null;
            if (clearing) {
                m.currentPov = '';
                m.povFromMesId = null;
            } else {
                const cid = typeof id === 'string' ? id.trim() : '';
                if (!isSafeKey(cid) || !hasOwn(m.cast, cid)) return { ok: false, error: 'Profile not found.' };
                const c = m.cast[cid];
                if (!isNarrativeEligible(c, { id: cid, allowDisabled: true }) || kindOfChar(c) === 'mystery') {
                    return { ok: false, error: 'This profile cannot be set as active POV.' };
                }
                m.currentPov = cid;
                m.povFromMesId = null;
            }
            if (typeof o.lock === 'boolean') m.povLocked = o.lock;
            else if (clearing) m.povLocked = false;
            if (typeof h.saveMemory === 'function') h.saveMemory();
            if (typeof h.updateInjection === 'function') h.updateInjection();
            if (typeof h.syncSettingsUi === 'function') { try { h.syncSettingsUi(); } catch (e) { /* ignore */ } }
            return { ok: true, currentPov: m.currentPov, povLocked: !!m.povLocked };
        },
    };
}

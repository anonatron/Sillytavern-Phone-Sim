// Narrative Voice & POV Handoff section inside the Character editor's Identity & Voice tab.
import { esc } from './engine.js';
import {
    TXT_VOICE_CAP, TXT_VOICE_SPEC, NARRATIVE_FIELDS,
    NARRATIVE_POV_KEYS, NARRATIVE_FIELD_KEYS, NARRATIVE_FIELD_CAPS,
    normalizeNarrativeProfile, normalizePovHandoffSettings,
    isNarrativeMasked, countNarrativeFilled,
    previewNarrativeHandoff, estimateNarrativeTokens,
} from './narrative-handoff.js';
import { kindOf } from './profiles.js';
import { scrubProseCredentials } from './ai-propose.js';
import { tip } from './ui-helpers.js';
import { confirmDialog } from './ui-studio.js';
import { openFillPopup } from './ui-profiles.js';
import { makeAlive, hasOverriddenApiMethod, safeText, safeToast, isHiddenProfile } from './ui-propose.js';

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const NARRATIVE_KEY_SET = new Set(NARRATIVE_FIELD_KEYS);
const EXTERNAL_SPECS = NARRATIVE_FIELDS.filter(f => f.group === 'external');
const POV_SPECS = NARRATIVE_FIELDS.filter(f => f.group === 'pov');
const FIELD_LABEL_MAP = new Map([
    ['texting', TXT_VOICE_SPEC.shortLabel],
    ...NARRATIVE_FIELDS.map(f => [f.key, f.shortLabel]),
]);
const FIELD_FULL_LABEL_MAP = new Map([
    ['texting', TXT_VOICE_SPEC.label],
    ...NARRATIVE_FIELDS.map(f => [f.key, f.label]),
]);
const OMIT_REASON_LABELS = Object.assign(Object.create(null), {
    'secret-leak': 'secret/spoiler',
    'arc-premise': 'locked arc premise',
    credential: 'credential',
    empty: 'empty',
    budget: 'token budget',
});
const FALLBACK_HINTS = Object.assign(Object.create(null), {
    demeanor: 'Blank: falls back to Psychology’s Outer persona in narrator prompts.',
    internalWorld: 'Blank: falls back to Psychology’s Inner world in narrator prompts.',
});
export const NARRATIVE_PREVIEW_TABS = Object.freeze([
    Object.freeze(['pov', 'As POV']),
    Object.freeze(['present', 'When present']),
    Object.freeze(['phoneText', 'Phone: text']),
    Object.freeze(['phoneCall', 'Phone: call']),
    Object.freeze(['phonePublic', 'Phone: public']),
]);
const PREVIEW_TAB_SET = new Set(NARRATIVE_PREVIEW_TABS.map(([k]) => k));
const _busySections = new WeakSet();
const _busyButtons = new WeakSet();

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)
    && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isSafeId = k => typeof k === 'string' && k.length > 0 && !BAD_KEYS.has(k);
const sanitizeDomToken = s => String(s || '').replace(/[^a-zA-Z0-9-]/gu, ch => `_${ch.codePointAt(0).toString(16)}_`);
const getMem = api => (api && api.state && api.state.memory ? api.state.memory.mem : null);
const readChatId = (api, m) => {
    if (m && m.chatId !== undefined && m.chatId !== null && m.chatId !== '') return m.chatId;
    const M = api && api.state ? api.state.memory : null;
    if (M && M.chatId !== undefined && M.chatId !== null && M.chatId !== '') return M.chatId;
    if (m && m.chatId !== undefined) return m.chatId;
    return M && M.chatId !== undefined ? M.chatId : undefined;
};
const readSettingsSafe = api => {
    if (!api || typeof api.S !== 'function') return { ok: true, s: {} };
    try {
        const v = api.S();
        return { ok: true, s: (v && typeof v === 'object') ? v : {} };
    } catch (_e) {
        return { ok: false, s: {} };
    }
};
const getCast = (m, id) => (isSafeId(id) && m && m.cast && typeof m.cast === 'object' && hasOwn(m.cast, id)) ? m.cast[id] : null;
const isUnrevealedMystery = c => !!(c && typeof c === 'object' && kindOf(c) === 'mystery' && !(c.mystery && c.mystery.revealed === true));
const normPreviewTab = k => (typeof k === 'string' && PREVIEW_TAB_SET.has(k) ? k : 'pov');

/** Return the expected Identity-tab render mode for `c` (`none` | `entity` | `entity-masked` | `masked` | `unrevealed` | `full`). */
export function narrativeSectionMode(c, id) {
    if (!c || typeof c !== 'object' || !isSafeId(id)) return 'none';
    if (kindOf(c) === 'entity') return isHiddenProfile(c) ? 'entity-masked' : 'entity';
    if (isHiddenProfile(c)) return 'masked';
    if (isUnrevealedMystery(c)) return 'unrevealed';
    if (isNarrativeMasked(c, { id })) return 'masked';
    return 'full';
}

/** Exact Unicode code-point length (surrogate-pair safe, zero array allocation). */
export function codePointLen(str) {
    if (typeof str !== 'string' || !str) return 0;
    let n = 0;
    for (const _ch of str) n++;
    return n;
}

function isOpenIn(openMap, key, fallback = false) {
    if (openMap instanceof Map && openMap.has(key)) return !!openMap.get(key);
    if (openMap && typeof openMap === 'object' && !BAD_KEYS.has(key) && hasOwn(openMap, key)) return !!openMap[key];
    return !!fallback;
}

function cfgOf(s) {
    const nr = s && typeof s === 'object' && s.narrator && typeof s.narrator === 'object' ? s.narrator : null;
    return normalizePovHandoffSettings(nr ? nr.povHandoff : null);
}

function makeScrubber(api, s) {
    const rawS = (api && typeof api.rawSettings === 'function') ? api.rawSettings() : null;
    return (txt, st) => {
        const first = scrubProseCredentials(txt, st || s);
        return rawS ? scrubProseCredentials(first, rawS) : first;
    };
}

function inferPersonaId(api) {
    try {
        if (api && typeof api.personaIdNow === 'function') {
            const pid = api.personaIdNow();
            return typeof pid === 'string' ? pid.trim() : '';
        }
        const c = typeof SillyTavern !== 'undefined' && SillyTavern.getContext ? SillyTavern.getContext() : null;
        const name1 = c && typeof c.name1 === 'string' ? c.name1.trim() : '';
        if (!name1 || !api || typeof api.E !== 'function') return '';
        const e = api.E();
        const hit = e && typeof e.getCharKnown === 'function' ? e.getCharKnown(name1) : null;
        return hit && typeof hit.id === 'string' ? hit.id : '';
    } catch (_e) {
        return '';
    }
}

function unavailablePreview(cfg) {
    const tier = (cfg && cfg.tier) || 'now';
    const emptyInj = () => ({ text: '', tier, tokens: 0, redacted: 0, povId: '', presentIds: [], omitted: [], truncated: false });
    const emptyPh = channel => ({ text: '', channel, tokens: 0, ids: [], redacted: 0, omitted: [], truncated: false });
    return {
        masked: true, unavailable: true, disabled: false, pending: false, povEligible: false, excluded: false,
        isPersona: false, personaId: '',
        pov: emptyInj(), present: emptyInj(),
        phoneText: emptyPh('written'), phoneCall: emptyPh('audio'), phonePublic: emptyPh('public'),
        counts: null,
        tokens: { pov: 0, present: 0, phoneText: 0, phoneCall: 0, phonePublic: 0 },
    };
}

function readSceneStatus(id, m, api) {
    let activePov = '';
    try {
        if (api && typeof api.activePov === 'function') activePov = String(api.activePov() || '');
        else if (m && typeof m.currentPov === 'string') activePov = m.currentPov;
    } catch (_e) {
        activePov = (m && typeof m.currentPov === 'string') ? m.currentPov : '';
    }
    const excludes = (m && m.scene && Array.isArray(m.scene.excludes)) ? m.scene.excludes : [];
    const excluded = excludes.includes(id);
    let inScene = false;
    if (activePov !== id && !excluded) {
        try {
            const sc = (api && typeof api.scene === 'function') ? api.scene() : null;
            const pres = sc && Array.isArray(sc.present) ? sc.present : [];
            inScene = pres.includes(id);
        } catch (_e) { inScene = false; }
    }
    const explicitPov = !!(m && m.currentPov === id);
    const povLocked = !!(m && m.povLocked);
    return { activePov, isActivePov: activePov === id, explicitPov, povLocked, inScene, excluded };
}

function formatTokensSummary(tokens) {
    const t = tokens && typeof tokens === 'object' ? tokens : {};
    const pov = Math.max(0, Math.round(Number(t.pov) || 0));
    const present = Math.max(0, Math.round(Number(t.present) || 0));
    const pText = Math.max(0, Math.round(Number(t.phoneText) || 0));
    const pCall = Math.max(0, Math.round(Number(t.phoneCall) || 0));
    const pPub = Math.max(0, Math.round(Number(t.phonePublic) || 0));
    const phone = Math.max(pText, pCall, pPub);
    return {
        text: `~${pov} tok as POV · ~${present} tok present · ~${phone} tok phone`,
        title: `Estimated prompt tokens (0 extra AI calls). Phone peak: ~${pText} text · ~${pCall} call · ~${pPub} public.`,
    };
}

function statusBadgesHtml(c, cfg, st) {
    const bits = [];
    if (st.isActivePov) {
        const ttl = st.explicitPov
            ? (st.povLocked ? 'Active story POV (locked)' : 'Active story POV')
            : 'Active story POV (auto)';
        bits.push(`<span class="phx-badge phx-badge-act" data-nr-badge="pov" title="${esc(ttl)}">Active POV</span>`);
    } else if (st.inScene) {
        bits.push('<span class="phx-badge phx-badge-est" data-nr-badge="scene" title="Present in the current scene (external voice &amp; demeanor only)">In scene</span>');
    }
    if (isPlain(c.narrative) && c.narrative.enabled === false) {
        bits.push('<span class="phx-badge phx-badge-warn" data-nr-badge="paused" title="Paused for this character (0 tokens injected)">Paused</span>');
    }
    if (c.pending === true) {
        bits.push('<span class="phx-badge phx-badge-warn" data-nr-badge="pending" title="Pending character (excluded from handoff until accepted)">Pending</span>');
    }
    if (!cfg.enabled && !cfg.phoneComms) {
        bits.push('<small class="phx-dim phx-nr-offnote" data-nr-badge="off">narrator &amp; phone off</small>');
    } else if (!cfg.enabled) {
        bits.push('<small class="phx-dim phx-nr-offnote" data-nr-badge="off">narrator off</small>');
    } else if (!cfg.phoneComms) {
        bits.push('<small class="phx-dim phx-nr-offnote" data-nr-badge="off">phone off</small>');
    }
    return bits.join(' ');
}

function globalOffBannerHtml(cfg) {
    if (cfg.enabled && cfg.phoneComms) return '';
    const msg = (!cfg.enabled && !cfg.phoneComms)
        ? 'Both narrator and Phone Comms handoff are currently turned off.'
        : !cfg.enabled
            ? 'Narrator handoff is currently turned off (Phone Comms handoff remains on).'
            : 'Phone Comms handoff is currently turned off (narrator handoff remains on).';
    return `<div class="phx-nr-notice" data-nr-offbanner><small class="phx-dim">${esc(msg)} <button type="button" class="phx-sw-link" data-jump="settings:style">Style &amp; Narrator settings</button></small></div>`;
}

function povButtonHtml(c, st, prev = null) {
    const kind = kindOf(c);
    if (kind === 'mystery') {
        return '<button type="button" class="menu_button phx-mini" data-nr-act="set-pov" data-focus-key="nr-pov" disabled title="Mystery profiles cannot be set as active POV">Set as active POV</button>';
    }
    if (c.pending === true) {
        return '<button type="button" class="menu_button phx-mini" data-nr-act="set-pov" data-focus-key="nr-pov" disabled title="Accept this pending character before setting as active POV">Set as active POV</button>';
    }
    if (prev && !prev.unavailable && prev.povEligible === false) {
        return '<button type="button" class="menu_button phx-mini" data-nr-act="set-pov" data-focus-key="nr-pov" disabled title="This profile cannot be set as active POV">Set as active POV</button>';
    }
    if (st.explicitPov) {
        const ttl = `Currently set as active POV${st.povLocked ? ' (locked)' : ''}. Click to clear and return to auto.`;
        return `<button type="button" class="menu_button phx-mini is-on" data-nr-act="clear-pov" data-focus-key="nr-pov" title="${esc(ttl)}">✓ Active POV · Clear POV</button>`;
    }
    const ttl = st.isActivePov
        ? 'Currently active POV (auto). Click to set explicitly as the active story POV.'
        : 'Set as the active story POV (matches the header POV picker; use 🔒 in the header to lock).';
    return `<button type="button" class="menu_button phx-mini" data-nr-act="set-pov" data-focus-key="nr-pov" title="${esc(ttl)}">Set as active POV</button>`;
}

function personaFlags(c) {
    const p = c && isPlain(c.persona) ? c.persona : null;
    if (!p) return { hasOuter: false, hasInner: false, any: false };
    const norm = normalizeNarrativeProfile({
        demeanor: typeof p.outer === 'string' ? p.outer : '',
        internalWorld: typeof p.inner === 'string' ? p.inner : '',
    });
    const hasOuter = !!(norm && norm.demeanor);
    const hasInner = !!(norm && norm.internalWorld);
    return { hasOuter, hasInner, any: hasOuter || hasInner };
}

function computePreview(id, m, s, api, { draft = null, draftMem = null, settingsOk = true, tokensOnly = false } = {}) {
    const fail = () => {
        const unavail = unavailablePreview(cfgOf(s));
        return { prev: unavail, tokens: unavail.tokens };
    };
    if (!settingsOk) return fail();
    if (api && typeof api.rawSettings === 'function') {
        try { api.rawSettings(); } catch (_e) { return fail(); }
    }
    const hasHostPrev = !!(api && typeof api.previewNarrativeHandoff === 'function');
    const hasHostEst = !!(api && typeof api.estimateNarrativeTokens === 'function');
    if (hasHostPrev) {
        if (tokensOnly && hasHostEst && !hasOverriddenApiMethod(api, 'previewNarrativeHandoff')) {
            try {
                const tok = draft ? api.estimateNarrativeTokens(id, { draft }) : api.estimateNarrativeTokens(id);
                if (tok && typeof tok === 'object') return { prev: null, tokens: tok };
                return fail();
            } catch (_e) {
                return fail();
            }
        }
        let prev = null;
        try {
            prev = draft ? api.previewNarrativeHandoff(id, { draft }) : api.previewNarrativeHandoff(id);
        } catch (_e) {
            return fail();
        }
        if (!prev || typeof prev !== 'object') return fail();
        const zeroTok = { pov: 0, present: 0, phoneText: 0, phoneCall: 0, phonePublic: 0 };
        if (prev.masked) return { prev, tokens: (prev.tokens && typeof prev.tokens === 'object') ? prev.tokens : zeroTok };
        let tokens = (prev.tokens && typeof prev.tokens === 'object') ? prev.tokens : null;
        if ((!tokens || hasOverriddenApiMethod(api, 'estimateNarrativeTokens')) && hasHostEst) {
            try {
                const est = draft ? api.estimateNarrativeTokens(id, { draft }) : api.estimateNarrativeTokens(id);
                if (est && typeof est === 'object') tokens = est;
            } catch (_e) { /* keep preview tokens */ }
        }
        return { prev, tokens: tokens || zeroTok };
    }
    try {
        const scrub = makeScrubber(api, s);
        const personaId = inferPersonaId(api);
        const localOpts = draft ? { personaId, scrub, draft } : { personaId, scrub };
        const srcMem = draftMem || m;
        if (tokensOnly) {
            const tok = estimateNarrativeTokens(srcMem, id, s, localOpts);
            if (tok && typeof tok === 'object') return { prev: null, tokens: tok };
            return fail();
        }
        const prev = previewNarrativeHandoff(srcMem, id, s, localOpts);
        if (!prev || typeof prev !== 'object') return fail();
        let tokens = (prev.tokens && typeof prev.tokens === 'object') ? prev.tokens : null;
        if (!tokens && hasHostEst) {
            const est = draft ? api.estimateNarrativeTokens(id, { draft }) : api.estimateNarrativeTokens(id);
            if (est && typeof est === 'object') tokens = est;
        }
        if (!tokens) tokens = estimateNarrativeTokens(srcMem, id, s, localOpts);
        return { prev, tokens };
    } catch (_e) {
        return fail();
    }
}

function previewNoticeText(view) {
    if (!view || typeof view !== 'object') return '';
    const parts = [];
    const omitted = Array.isArray(view.omitted) ? view.omitted : [];
    if (omitted.length) {
        const seen = new Set();
        const items = [];
        for (const o of omitted) {
            if (!o || typeof o !== 'object') continue;
            const fKey = String(o.field || '');
            const fLbl = fKey === '*' ? 'All fields' : (FIELD_LABEL_MAP.get(fKey) || 'Field');
            const rKey = String(o.reason || '');
            const rLbl = hasOwn(OMIT_REASON_LABELS, rKey) ? OMIT_REASON_LABELS[rKey] : 'filtered';
            const label = `${fLbl} (${rLbl})`;
            if (!seen.has(label)) { seen.add(label); items.push(label); }
        }
        if (items.length) parts.push(`Omitted: ${items.join(', ')}.`);
    }
    const red = Math.max(0, Math.floor(Number(view.redacted) || 0));
    if (red > 0) parts.push(`${red} field${red === 1 ? '' : 's'} redacted or withheld for safety.`);
    if (view.truncated) parts.push('Truncated to fit the token budget.');
    return parts.join(' ');
}

function safeCountFilled(c, id, prev = null) {
    if (!c || isNarrativeMasked(c, { id })) {
        return { filled: 0, total: 9, narrativeFilled: 0, hasTxtVoice: false };
    }
    const pc = prev && prev.counts && typeof prev.counts === 'object' ? prev.counts : null;
    if (pc && typeof pc.filled === 'number' && Number.isFinite(pc.filled)) {
        const total = (typeof pc.total === 'number' && Number.isFinite(pc.total) && pc.total > 0)
            ? Math.max(1, Math.floor(pc.total))
            : 9;
        const filled = Math.min(total, Math.max(0, Math.floor(pc.filled)));
        const narrativeFilled = (typeof pc.narrativeFilled === 'number' && Number.isFinite(pc.narrativeFilled))
            ? Math.max(0, Math.floor(pc.narrativeFilled))
            : 0;
        return { filled, total, narrativeFilled, hasTxtVoice: !!pc.hasTxtVoice };
    }
    return countNarrativeFilled(c);
}

function previewEmptyText(tabKey, prev, view, cfg, { kind = 'character', excluded = false, isPersona = false } = {}) {
    if (prev && prev.disabled) return 'Paused for this character (0 tokens injected; Txt Voice stays in the standard cast sheet). Turn on “Include in narrator & phone handoff” to enable.';
    if (prev && prev.pending) return 'Pending character — accept them into the cast to enable handoff (0 tokens injected).';
    if (tabKey === 'pov' && kind === 'mystery') return 'Mystery profiles cannot be selected as the active story POV, even after reveal (0 tokens injected as POV).';
    if (tabKey === 'pov' && prev && prev.povEligible === false) return 'This profile is not eligible to be the active story POV (0 tokens injected as POV).';
    if ((tabKey === 'pov' || tabKey === 'present') && !cfg.enabled) return 'Narrator handoff is turned off in Style & Narrator settings (0 tokens injected).';
    if (tabKey === 'pov' && !cfg.includePov) return 'Active POV handoff is turned off in Style & Narrator settings (0 tokens injected).';
    if (tabKey === 'present' && (!cfg.includePresent || cfg.maxPresent === 0)) return 'Present-character handoff is turned off or capped at 0 in Style & Narrator settings (0 tokens injected).';
    if (tabKey === 'present' && isPersona && !cfg.includeUserAsPresent) return 'User persona is excluded when present because “Include user persona when present” is turned off in Style & Narrator settings (0 tokens injected).';
    if (tabKey === 'present' && (excluded || (prev && prev.excluded === true))) return 'Excluded from the current scene (0 tokens injected as a present character).';
    if ((tabKey === 'phoneText' || tabKey === 'phoneCall' || tabKey === 'phonePublic') && !cfg.phoneComms) return 'Phone Comms handoff is turned off in Style & Narrator settings (0 tokens injected).';
    if (view && Array.isArray(view.omitted) && view.omitted.length) return 'All matching fields for this view were omitted (0 tokens injected).';
    return 'No fields filled for this view yet (0 tokens injected).';
}

function renderPreviewBodyHtml(prev, cfg, activeTab, { id = '', kind = 'character', excluded = false, personaId = '' } = {}) {
    if (!prev || prev.masked) {
        return '<div class="phx-nr-empty" data-nr-empty><small class="phx-dim">Preview unavailable for this profile.</small></div>';
    }
    const tab = normPreviewTab(activeTab);
    const isExcluded = !!(excluded || prev.excluded === true);
    const effPersonaId = (typeof prev.personaId === 'string' && prev.personaId.trim()) ? prev.personaId.trim() : personaId;
    const isPersona = typeof prev.isPersona === 'boolean' ? prev.isPersona : !!(id && effPersonaId && effPersonaId === id);
    const povIneligible = kind === 'mystery' || prev.povEligible === false;
    const tabsHtml = NARRATIVE_PREVIEW_TABS.map(([k, lbl]) => {
        const v = prev[k] && typeof prev[k] === 'object' ? prev[k] : null;
        const tok = Math.max(0, Math.round(Number(v && v.tokens) || 0));
        const on = k === tab;
        const ttl = (k === 'pov' && povIneligible)
            ? (kind === 'mystery'
                ? ' title="Mystery profiles cannot be selected as the active story POV"'
                : ' title="This profile cannot be selected as the active story POV"')
            : '';
        return `<button type="button" role="tab" aria-selected="${on ? 'true' : 'false'}" class="menu_button phx-mini${on ? ' is-on' : ''}" data-nr-ptab="${esc(k)}"${ttl}>${esc(lbl)} <small>(~${tok} tok)</small></button>`;
    }).join('');
    const view = prev[tab] && typeof prev[tab] === 'object' ? prev[tab] : { text: '', tokens: 0, omitted: [], redacted: 0, truncated: false };
    const tok = Math.max(0, Math.round(Number(view.tokens) || 0));
    const metaBits = [`~${tok} tok`];
    if ((tab === 'pov' || tab === 'present') && view.tier) metaBits.push(`tier: ${view.tier}`);
    if (view.channel) metaBits.push(`channel: ${view.channel}`);
    const notice = previewNoticeText(view);
    const text = typeof view.text === 'string' ? view.text : '';
    const isMystPov = kind === 'mystery' && tab === 'pov';
    const emptyCarriesMyst = isMystPov && !text && !prev.disabled && !prev.pending;
    const mysteryNote = (isMystPov && !emptyCarriesMyst)
        ? '<small class="phx-dim phx-nr-pnote" data-nr-pnote="mystery">Note: Mystery profiles cannot be selected as the active story POV (even after reveal).</small>'
        : '';
    const content = text
        ? `<pre class="phx-inspect-pre phx-nr-pre" data-nr-pre>${esc(text)}</pre>`
        : `<div class="phx-nr-empty" data-nr-empty${emptyCarriesMyst ? ' data-nr-pnote="mystery"' : ''}><small class="phx-dim">${esc(previewEmptyText(tab, prev, view, cfg, { kind, excluded: isExcluded, isPersona }))}</small></div>`;
    return `<div class="phx-row phx-nr-ptabs" role="tablist" aria-label="Handoff preview views">${tabsHtml}</div>
      <div class="phx-nr-ppane" role="tabpanel" data-nr-ppane="${esc(tab)}">
        <div class="phx-nr-pmeta"><small class="phx-dim" data-nr-ptok>${esc(metaBits.join(' · '))}</small></div>
        ${mysteryNote}
        ${notice ? `<div class="phx-nr-pwarn" data-nr-prev-notice><small class="phx-warn">⚠ ${esc(notice)}</small></div>` : ''}
        ${content}
      </div>`;
}

function renderFieldHtml(spec, val, { id, fid, isTexting = false, allowFill = true, noAssist = false, fallbackHint = '', fallbackActive = false } = {}) {
    const str = typeof val === 'string' ? val : '';
    const len = codePointLen(str);
    const over = len > spec.cap;
    const dataAttrs = isTexting
        ? `data-f="texting" data-nr-field="texting" data-nr-char="${esc(id)}"`
        : `data-nr="${esc(spec.key)}" data-nr-char="${esc(id)}"`;
    const noAssistAttr = noAssist ? ' data-no-assist="1"' : '';
    const fillBtn = allowFill
        ? `<button type="button" class="menu_button phx-mini phx-nr-fbtn" data-nr-fill="${esc(spec.key)}" title="${esc(`AI fill ${spec.shortLabel}`)}" aria-label="${esc(`AI fill ${spec.label}`)}">✨</button>`
        : '';
    const overHint = isTexting
        ? `<small class="phx-warn phx-nr-over" data-nr-over="texting"${over ? '' : ' hidden'}>Over ${spec.cap}-char Phone Comms cap; full text is kept here, first ${spec.cap} chars are sent.</small>`
        : `<small class="phx-warn phx-nr-over" data-nr-over="${esc(spec.key)}"${over ? '' : ' hidden'}>Over ${spec.cap}-char cap; trims to ${spec.cap} chars on save.</small>`;
    const fbHtml = fallbackHint
        ? `<small class="phx-dim phx-nr-fb" data-nr-fb="${esc(spec.key)}" data-nr-fb-on="${fallbackActive ? '1' : '0'}"${(fallbackActive && !str.trim()) ? '' : ' hidden'}>${esc(fallbackHint)}</small>`
        : '';
    const elId = fid(spec.key);
    return `<div class="phx-fld phx-nr-fld">
      <div class="phx-fld-head">
        <label for="${esc(elId)}">${esc(spec.label)}</label>
        ${tip(spec.desc, { cost: '0 tokens when blank', label: `About ${spec.shortLabel}` })}
        <span class="phx-nr-len${over ? ' is-over' : ''}" data-nr-len="${esc(spec.key)}" data-nr-cap="${spec.cap}">${len}/${spec.cap}</span>
        ${fillBtn}
      </div>
      <textarea class="text_pole" id="${esc(elId)}" rows="2" ${dataAttrs}${noAssistAttr} placeholder="${esc(spec.placeholder)}">${esc(str)}</textarea>
      ${overHint}${fbHtml}
    </div>`;
}

function maskedSectionHtml(id, openMap) {
    const dkey = `prof-narr:${id}`;
    const openAttr = isOpenIn(openMap, dkey, false) ? ' open' : '';
    return `<details class="phx-sec phx-nr is-masked" data-dkey="${esc(dkey)}" data-nr-section="${esc(id)}" data-nr-masked="1"${openAttr}>
      <summary class="phx-nr-sum"><b>🎭 Narrative Voice &amp; POV Handoff</b> <span class="phx-badge phx-badge-est">Hidden</span></summary>
      <div class="phx-nr-masked" data-nr-masked="1"><small class="phx-dim">🔒 Narrative voice, Txt Voice, AI fill, and handoff preview are hidden for this spoiler-safe profile (0 tokens injected).</small></div>
    </details>`;
}

/** Render the collapsible Narrative Voice & POV Handoff section for a non-entity character. */
export function narrativeSectionHtml(c, m, api, { idSuffix = '', openMap = null, previewTab = 'pov' } = {}) {
    if (!c || typeof c !== 'object') return '';
    const id = typeof c.id === 'string' ? c.id : '';
    if (!isSafeId(id)) return '';
    const kind = kindOf(c);
    if (kind === 'entity') return '';

    if (isHiddenProfile(c)) return maskedSectionHtml(id, openMap);

    const sfx = sanitizeDomToken(idSuffix);
    const cidTok = sanitizeDomToken(id) || 'char';
    const fid = key => `phx-nr${sfx}-${key}-${cidTok}`;
    const dkey = `prof-narr:${id}`;
    const openAttr = isOpenIn(openMap, dkey, true) ? ' open' : '';

    if (isUnrevealedMystery(c)) {
        return `<details class="phx-sec phx-nr is-unrevealed" data-dkey="${esc(dkey)}" data-nr-section="${esc(id)}" data-nr-unrevealed="1"${openAttr}>
          <summary class="phx-nr-sum"><b>🎭 Narrative Voice &amp; POV Handoff</b> <span class="phx-badge phx-badge-est">Unrevealed mystery</span></summary>
          <div class="phx-nr-body">
            <div class="phx-nr-masked" data-nr-masked="1"><small class="phx-dim">Unrevealed mysteries use their Mystery Voice (under Mystery → How they write) until revealed. The 8 narrative handoff fields, AI fill, and preview stay hidden until the identity is revealed (0 narrator handoff tokens).</small></div>
            <div class="phx-nr-group" data-nr-group="phone">
              <div class="phx-nr-ghead"><b>📱 Phone-only written voice</b> <small class="phx-dim">Kept editable on this profile; inline AI assist is disabled until revealed</small></div>
              ${renderFieldHtml(TXT_VOICE_SPEC, c.texting || '', { id, fid, isTexting: true, allowFill: false, noAssist: true })}
            </div>
          </div>
        </details>`;
    }

    if (isNarrativeMasked(c, { id })) return maskedSectionHtml(id, openMap);

    const { ok: settingsOk, s } = readSettingsSafe(api);
    const cfg = cfgOf(s);
    const narr = normalizeNarrativeProfile(c.narrative, { keepEmpty: true });
    const isEnabled = narr.enabled !== false;
    const { prev, tokens } = computePreview(id, m, s, api, { settingsOk });
    const counts = safeCountFilled(c, id, prev);
    const tokSum = formatTokensSummary(tokens);
    const st = readSceneStatus(id, m, api);
    const personaId = (prev && typeof prev.personaId === 'string' && prev.personaId) ? prev.personaId : inferPersonaId(api);
    const pf = personaFlags(c);
    const prevDkey = `prof-narr-prev:${id}`;
    const prevOpenAttr = isOpenIn(openMap, prevDkey, false) ? ' open' : '';
    const activeTab = normPreviewTab(previewTab);
    const enId = fid('enabled');

    const extHtml = EXTERNAL_SPECS.map(spec => renderFieldHtml(spec, narr[spec.key] || '', {
        id, fid,
        fallbackHint: hasOwn(FALLBACK_HINTS, spec.key) ? FALLBACK_HINTS[spec.key] : '',
        fallbackActive: spec.key === 'demeanor' && cfg.usePersonaFallback && pf.hasOuter,
    })).join('');
    const povHtml = POV_SPECS.map(spec => renderFieldHtml(spec, narr[spec.key] || '', {
        id, fid,
        fallbackHint: hasOwn(FALLBACK_HINTS, spec.key) ? FALLBACK_HINTS[spec.key] : '',
        fallbackActive: spec.key === 'internalWorld' && cfg.usePersonaFallback && pf.hasInner,
    })).join('');

    return `<details class="phx-sec phx-nr${isEnabled ? '' : ' is-paused'}" data-dkey="${esc(dkey)}" data-nr-section="${esc(id)}"${openAttr}>
      <summary class="phx-nr-sum">
        <b>🎭 Narrative Voice &amp; POV Handoff</b>
        <span class="phx-badge phx-badge-est phx-nr-count" data-nr-count>${esc(counts.filled)}/${esc(counts.total)} filled</span>
        <small class="phx-dim phx-nr-tok" data-nr-tok title="${esc(tokSum.title)}">${esc(tokSum.text)}</small>
        <span class="phx-nr-badges" data-nr-badges>${statusBadgesHtml(c, cfg, st)}</span>
      </summary>
      <div class="phx-nr-body">
        <div data-nr-offslot>${globalOffBannerHtml(cfg)}</div>
        <div class="phx-row phx-nr-toolbar">
          <div class="phx-chk">
            <label class="checkbox_label" for="${esc(enId)}"><input type="checkbox" id="${esc(enId)}" data-nr-enabled="${esc(id)}" data-nr-char="${esc(id)}" ${isEnabled ? 'checked' : ''}> Include in narrator &amp; phone handoff</label>
            ${tip('Pause this character’s narrator and Phone Comms voice handoff without deleting any saved text. Note: Txt Voice stays in the standard phone cast sheet while paused. Blank fields always inject 0 tokens.', { cost: '0 extra AI calls', label: 'About handoff toggle' })}
          </div>
          <div class="phx-row phx-nr-acts">
            <span data-nr-povslot>${povButtonHtml(c, st, prev)}</span>
            ${pf.any ? '<button type="button" class="menu_button phx-mini" data-nr-act="copy-psych" title="Copy Psychology Outer persona → Overall demeanor and Inner world → Internal world (asks before overwriting filled fields)">Copy from Psychology</button>' : ''}
          </div>
        </div>
        <div class="phx-row phx-nr-fillbar">
          <button type="button" class="menu_button phx-mini" data-nr-fill="all" title="Propose Txt Voice and all 8 narrative fields">✨ AI fill narrative</button>
          <button type="button" class="menu_button phx-mini" data-nr-fill="voices" title="Propose Txt Voice, Spoken voice, and Overall demeanor">✨ Voices &amp; demeanor</button>
          <button type="button" class="menu_button phx-mini" data-nr-fill="pov" title="Propose the 6 POV-only fields">✨ POV lens</button>
          <small class="phx-dim phx-nr-fillnote">Reads lorebook entries &amp; BunnyMo tags by default; review before applying (0 tokens injected when blank).</small>
        </div>

        <div class="phx-nr-group" data-nr-group="phone">
          <div class="phx-nr-ghead"><b>📱 Phone-only written voice</b> <small class="phx-dim">DMs, group chats, mail, social &amp; forum — never injected into the main narrator prompt</small></div>
          ${renderFieldHtml(TXT_VOICE_SPEC, c.texting || '', { id, fid, isTexting: true })}
        </div>

        <div class="phx-nr-group" data-nr-group="external">
          <div class="phx-nr-ghead"><b>🗣 Shared when present (external only)</b> <small class="phx-dim">Observable voice &amp; bearing — sent for both active POV and present characters</small></div>
          <div class="phx-nr-grid">${extHtml}</div>
        </div>

        <div class="phx-nr-group" data-nr-group="pov">
          <div class="phx-nr-ghead"><b>👁 POV-only (never sent for non-POV characters)</b> <small class="phx-dim">Active POV interiority &amp; unreliable-narrator lens; excluded from public Phone Comms</small></div>
          <div class="phx-nr-grid">${povHtml}</div>
        </div>

        <details class="phx-autosec phx-nr-prev" data-dkey="${esc(prevDkey)}" data-nr-prev-wrap${prevOpenAttr}>
          <summary><b>🔍 Live handoff preview</b> <small class="phx-dim">0 tokens · exact sanitized output</small></summary>
          <div class="phx-nr-prev-body" data-nr-prev data-nr-ptab-active="${esc(activeTab)}">${renderPreviewBodyHtml(prev, cfg, activeTab, { id, kind, excluded: st.excluded, personaId })}</div>
        </details>
      </div>
    </details>`;
}

function findSection(root, id) {
    if (!root || !isSafeId(id)) return null;
    if (root.dataset && root.dataset.nrSection === id) return root;
    if (typeof root.querySelectorAll !== 'function') return null;
    for (const el of root.querySelectorAll('[data-nr-section]')) {
        if (el && el.dataset && el.dataset.nrSection === id) return el;
    }
    return null;
}

function updateCounter(sec, key, value, fallbackActive = undefined) {
    if (!sec || typeof sec.querySelector !== 'function') return;
    const cap = key === 'texting' ? TXT_VOICE_CAP : (hasOwn(NARRATIVE_FIELD_CAPS, key) ? NARRATIVE_FIELD_CAPS[key] : 0);
    if (!cap) return;
    const str = typeof value === 'string' ? value : String(value ?? '');
    const len = codePointLen(str);
    const over = len > cap;
    const cnt = sec.querySelector(`[data-nr-len="${key}"]`);
    if (cnt) {
        cnt.textContent = `${len}/${cap}`;
        if (cnt.classList) cnt.classList.toggle('is-over', over);
    }
    const ov = sec.querySelector(`[data-nr-over="${key}"]`);
    if (ov) ov.hidden = !over;
    const fb = sec.querySelector(`[data-nr-fb="${key}"]`);
    if (fb) {
        const on = fallbackActive !== undefined
            ? !!fallbackActive
            : !!(fb.dataset && fb.dataset.nrFbOn === '1');
        if (fallbackActive !== undefined && fb.dataset) fb.dataset.nrFbOn = on ? '1' : '0';
        fb.hidden = !(on && !str.trim());
    }
}

function buildDraftFromSection(sec, m, id, c) {
    const baseNarr = normalizeNarrativeProfile(c.narrative, { keepEmpty: true });
    const draftNarr = Object.assign(Object.create(null), baseNarr);
    const draft = Object.create(null);
    let dirty = false;
    const enEl = sec.querySelector('[data-nr-enabled]');
    if (enEl && typeof enEl.checked === 'boolean' && enEl.checked !== (baseNarr.enabled !== false)) {
        draftNarr.enabled = !!enEl.checked;
        draft.enabled = !!enEl.checked;
        dirty = true;
    }
    for (const k of NARRATIVE_FIELD_KEYS) {
        const el = sec.querySelector(`[data-nr="${k}"]`);
        if (!el) continue;
        const raw = String(el.value ?? '');
        if (raw !== (baseNarr[k] || '')) {
            draftNarr[k] = raw;
            draft[k] = raw;
            dirty = true;
        }
    }
    let texting = typeof c.texting === 'string' ? c.texting : '';
    const txtEl = sec.querySelector('[data-nr-field="texting"]');
    if (txtEl) {
        const rawTxt = String(txtEl.value ?? '');
        if (rawTxt !== texting) {
            texting = rawTxt;
            draft.texting = rawTxt;
            dirty = true;
        }
    }
    if (!dirty) return { dirty: false, draft: null, draftChar: c, draftMem: null };
    const draftChar = Object.assign(Object.create(null), c, { texting });
    const norm = normalizeNarrativeProfile(draftNarr);
    if (norm) draftChar.narrative = norm;
    else delete draftChar.narrative;
    const draftCast = Object.assign(Object.create(null), m.cast);
    draftCast[id] = draftChar;
    const draftMem = Object.assign(Object.create(null), m, { cast: draftCast });
    return { dirty: true, draft, draftChar, draftMem };
}

/** Refresh live counters, `N/9`, token estimate, badges, POV button, and preview in-place without losing focus. */
export function refreshNarrativeSection(root, id, api, { fromDom = false, onlyIfPreviewOpen = false, previewTab = null } = {}) {
    const m = getMem(api);
    const c = getCast(m, id);
    const sec = findSection(root, id);
    if (!sec || !c) return false;
    const mode = narrativeSectionMode(c, id);
    const mountedMode = (sec.dataset && sec.dataset.nrMasked === '1')
        ? 'masked'
        : ((sec.dataset && sec.dataset.nrUnrevealed === '1') ? 'unrevealed' : 'full');
    if (mode !== mountedMode) return false;
    if (mode === 'unrevealed') {
        const txtEl = sec.querySelector('[data-nr-field="texting"]');
        if (txtEl) updateCounter(sec, 'texting', fromDom ? txtEl.value : (c.texting || ''));
        return true;
    }
    if (mode !== 'full') return false;

    const { ok: settingsOk, s } = readSettingsSafe(api);
    const cfg = cfgOf(s);
    const draftInfo = fromDom ? buildDraftFromSection(sec, m, id, c) : { dirty: false, draft: null, draftChar: c, draftMem: null };
    const targetC = draftInfo.draftChar;
    const prevBody = sec.querySelector('[data-nr-prev]');
    const prevWrap = sec.querySelector('[data-nr-prev-wrap]');
    const wantPreview = !!(prevBody && (!onlyIfPreviewOpen || (prevWrap && prevWrap.open)));
    const { prev, tokens } = computePreview(id, m, s, api, {
        draft: draftInfo.draft,
        draftMem: draftInfo.draftMem,
        settingsOk,
        tokensOnly: !wantPreview && fromDom && onlyIfPreviewOpen,
    });
    const counts = safeCountFilled(targetC, id, prev);
    const tokSum = formatTokensSummary(tokens);
    const st = readSceneStatus(id, m, api);
    const pf = personaFlags(c);
    const fbActive = k => k === 'demeanor' ? (cfg.usePersonaFallback && pf.hasOuter)
        : k === 'internalWorld' ? (cfg.usePersonaFallback && pf.hasInner)
        : false;
    const isEnabled = !(isPlain(targetC.narrative) && targetC.narrative.enabled === false);

    if (sec.classList) sec.classList.toggle('is-paused', !isEnabled);
    const countEl = sec.querySelector('[data-nr-count]');
    if (countEl) countEl.textContent = `${counts.filled}/${counts.total} filled`;
    const tokEl = sec.querySelector('[data-nr-tok]');
    if (tokEl) { tokEl.textContent = tokSum.text; tokEl.title = tokSum.title; }
    const badgesEl = sec.querySelector('[data-nr-badges]');
    if (badgesEl) badgesEl.innerHTML = statusBadgesHtml(targetC, cfg, st);
    const offSlot = sec.querySelector('[data-nr-offslot]');
    if (offSlot) offSlot.innerHTML = globalOffBannerHtml(cfg);
    if (!onlyIfPreviewOpen) {
        const povSlot = sec.querySelector('[data-nr-povslot]');
        if (povSlot) {
            const doc = povSlot.ownerDocument || (typeof document !== 'undefined' ? document : null);
            const ae = doc && doc.activeElement;
            const hadPovFocus = !!(ae && typeof povSlot.contains === 'function' && povSlot.contains(ae));
            povSlot.innerHTML = povButtonHtml(c, st, prev);
            if (hadPovFocus) {
                const nextBtn = povSlot.querySelector('[data-focus-key="nr-pov"]');
                if (nextBtn && !nextBtn.disabled && typeof nextBtn.focus === 'function') nextBtn.focus();
            }
        }
    }
    if (!fromDom) {
        if (sec.dataset) delete sec.dataset.nrDirty;
        const txtEl = sec.querySelector('[data-nr-field="texting"]');
        if (txtEl) updateCounter(sec, 'texting', txtEl.value);
        for (const k of NARRATIVE_FIELD_KEYS) {
            const el = sec.querySelector(`[data-nr="${k}"]`);
            if (el) updateCounter(sec, k, el.value, fbActive(k));
        }
    } else {
        for (const k of ['demeanor', 'internalWorld']) {
            const el = sec.querySelector(`[data-nr="${k}"]`);
            if (el) updateCounter(sec, k, el.value, fbActive(k));
        }
    }

    if (wantPreview) {
        const tab = normPreviewTab(previewTab || (prevBody.dataset && prevBody.dataset.nrPtabActive) || 'pov');
        if (prevBody.dataset) prevBody.dataset.nrPtabActive = tab;
        const personaId = (prev && typeof prev.personaId === 'string' && prev.personaId) ? prev.personaId : inferPersonaId(api);
        prevBody.innerHTML = renderPreviewBodyHtml(prev, cfg, tab, { id, kind: kindOf(c), excluded: st.excluded, personaId });
    }
    return true;
}

/** Handle `input` events on narrative textareas and unified `Txt Voice` without losing focus or mutating memory. */
export function handleNarrativeInput(t, id, api, root) {
    if (!t || !t.dataset || !isSafeId(id)) return false;
    const key = t.dataset.nr !== undefined ? String(t.dataset.nr) : (t.dataset.nrField === 'texting' ? 'texting' : '');
    if (!key || (key !== 'texting' && !NARRATIVE_KEY_SET.has(key))) return false;
    if (t.dataset.nrChar && t.dataset.nrChar !== id) return false;
    const sec = (typeof t.closest === 'function' ? t.closest('[data-nr-section]') : null) || findSection(root, id);
    if (!sec || (sec.dataset && sec.dataset.nrSection !== id)) return false;
    const m = getMem(api);
    const c = getCast(m, id);
    if (!c || isHiddenProfile(c) || kindOf(c) === 'entity') return false;
    updateCounter(sec, key, t.value);
    if (isUnrevealedMystery(c) || isNarrativeMasked(c, { id })) return true;
    if (sec.dataset) sec.dataset.nrDirty = '1';
    refreshNarrativeSection(sec, id, api, { fromDom: true, onlyIfPreviewOpen: true });
    return true;
}

/**
 * Handle `change` events on `data-nr` and `data-nr-enabled`.
 * Returns `false` when unrelated, `true` when consumed without saving, or `'saved'` when persisted.
 * Unified `data-f="texting"` intentionally returns `false` so `ui.js` runs its existing
 * save/pin/rebuild path and then calls `refreshNarrativeSection`.
 */
export function handleNarrativeChange(t, id, api, root, { alive = null, chatEpoch = undefined, chatId = undefined } = {}) {
    if (!t || !t.dataset || !isSafeId(id)) return false;
    const isToggle = t.dataset.nrEnabled !== undefined;
    const hasNr = !isToggle && t.dataset.nr !== undefined;
    if (!isToggle && !hasNr) return false;
    const key = hasNr ? String(t.dataset.nr) : '';
    if (isToggle && t.dataset.nrEnabled && t.dataset.nrEnabled !== id) return true;
    if (t.dataset.nrChar && t.dataset.nrChar !== id) return true;
    if (!isToggle && !NARRATIVE_KEY_SET.has(key)) return true;
    if (typeof alive === 'function' && !alive()) return true;

    const m = getMem(api);
    const curEpoch = api && api.state ? api.state.chatEpoch : undefined;
    const curChatId = readChatId(api, m);
    if (chatEpoch !== undefined && curEpoch !== chatEpoch) return true;
    if (chatId !== undefined && chatId !== null && String(curChatId ?? '') !== String(chatId)) return true;
    const c = getCast(m, id);
    if (!c || isNarrativeMasked(c, { id })) return true;
    if (!api || typeof api.updateNarrativeProfile !== 'function') return true;

    const prevNarr = normalizeNarrativeProfile(c.narrative, { keepEmpty: true });
    const nextStr = isToggle ? '' : String(t.value ?? '');
    const isClear = !isToggle && !!prevNarr[key] && !normalizeNarrativeProfile({ [key]: nextStr })?.[key];
    const patch = isToggle ? { enabled: !!t.checked } : { [key]: nextStr };
    const opts = isClear ? { snapshot: true } : {};
    const effEpoch = chatEpoch !== undefined ? chatEpoch : curEpoch;
    const effChatId = chatId !== undefined ? chatId : curChatId;
    if (effEpoch !== undefined) opts.chatEpoch = effEpoch;
    if (effChatId !== undefined) opts.chatId = effChatId;
    const res = api.updateNarrativeProfile(id, patch, opts);
    if (getMem(api) !== m || (api.state && api.state.chatEpoch !== curEpoch)) return true;
    if (typeof alive === 'function' && !alive()) return true;
    const sec = (typeof t.closest === 'function' ? t.closest('[data-nr-section]') : null) || findSection(root, id);
    if (!res || !res.ok) {
        if (isToggle) t.checked = !(isPlain(c.narrative) && c.narrative.enabled === false);
        else t.value = prevNarr[key] || '';
        if (sec) refreshNarrativeSection(sec, id, api);
        safeToast('warning', (res && res.error) || 'Could not save narrative field.', api);
        return true;
    }
    const nextNarr = res.narrative === null
        ? null
        : (res.narrative && typeof res.narrative === 'object' ? res.narrative : (isPlain(c.narrative) ? c.narrative : null));
    if (isToggle) {
        t.checked = !(nextNarr && nextNarr.enabled === false);
    } else {
        const normVal = (nextNarr && typeof nextNarr[key] === 'string') ? nextNarr[key] : '';
        if (t.value !== normVal) t.value = normVal;
    }
    if (sec) refreshNarrativeSection(sec, id, api);
    return 'saved';
}

function resolveFillSpec(mode, safeName) {
    if (mode === 'all') {
        return {
            fields: ['texting', ...NARRATIVE_FIELD_KEYS],
            title: `✨ AI fill narrative: ${safeName}`,
            subtitle: 'Drafts Txt Voice and all 8 narrative voice & POV-lens fields. Review before applying.',
        };
    }
    if (mode === 'voices') {
        return {
            fields: ['texting', 'voice', 'demeanor'],
            title: `✨ AI fill voices & demeanor: ${safeName}`,
            subtitle: 'Drafts Txt Voice, Spoken voice, and Overall demeanor. Review before applying.',
        };
    }
    if (mode === 'pov') {
        return {
            fields: [...NARRATIVE_POV_KEYS],
            title: `✨ AI fill POV lens: ${safeName}`,
            subtitle: 'Drafts the 6 POV-only narrative and unreliable-narrator fields. Review before applying.',
        };
    }
    if (mode === 'texting' || NARRATIVE_KEY_SET.has(mode)) {
        const lbl = FIELD_FULL_LABEL_MAP.get(mode) || mode;
        return {
            fields: [mode],
            title: `✨ AI fill ${lbl}: ${safeName}`,
            subtitle: 'Reads card, lorebook entries, world sheet, and BunnyMo tags by default. Review before applying.',
        };
    }
    return null;
}

/**
 * Handle clicks inside the narrative section (`data-nr-ptab`, `data-nr-act`, `data-nr-fill`).
 * Returns `false` when unrelated, `true` when handled in-place, or `'redraw'` when caller should redraw.
 */
export async function handleNarrativeClick(t, id, api, { root = null, alive = null, chatEpoch = undefined, chatId = undefined, syncToken = null, onPreviewTab = null, onSync = null, openFill = openFillPopup } = {}) {
    if (!t || typeof t.closest !== 'function') return false;
    const ptab = t.closest('[data-nr-ptab]');
    const actBtn = !ptab ? t.closest('[data-nr-act]') : null;
    const fillBtn = (!ptab && !actBtn) ? t.closest('[data-nr-fill]') : null;
    const btn = ptab || actBtn || fillBtn;
    if (!btn) return false;

    const sec = btn.closest('[data-nr-section]') || findSection(root, id);
    if (!isSafeId(id) || (sec && sec.dataset && sec.dataset.nrSection && sec.dataset.nrSection !== id)) return true;
    const isAlive = makeAlive(api, typeof alive === 'function' ? alive : null);
    if (!isAlive()) return true;
    const m = getMem(api);
    const curEpoch = api && api.state ? api.state.chatEpoch : undefined;
    const curChatId = readChatId(api, m);
    if (chatEpoch !== undefined && curEpoch !== chatEpoch) return true;
    if (chatId !== undefined && chatId !== null && String(curChatId ?? '') !== String(chatId)) return true;
    const c = getCast(m, id);
    if (!c || isNarrativeMasked(c, { id })) return true;

    if (ptab) {
        const doc = ptab.ownerDocument || (typeof document !== 'undefined' ? document : null);
        const hadFocus = !!(doc && doc.activeElement === ptab);
        const tab = normPreviewTab(ptab.dataset.nrPtab);
        if (typeof onPreviewTab === 'function') onPreviewTab(tab);
        const useDraft = !!(sec && sec.dataset && sec.dataset.nrDirty === '1');
        if (sec) {
            refreshNarrativeSection(sec, id, api, { fromDom: useDraft, previewTab: tab });
            if (hadFocus && typeof sec.querySelector === 'function') {
                const nextBtn = sec.querySelector(`[data-nr-ptab="${tab}"]`);
                if (nextBtn && typeof nextBtn.focus === 'function') nextBtn.focus();
            }
        }
        return true;
    }

    if (btn.disabled || _busyButtons.has(btn) || (sec && _busySections.has(sec))) return true;
    const lock = () => {
        btn.disabled = true;
        _busyButtons.add(btn);
        if (sec) _busySections.add(sec);
    };
    const unlock = () => {
        btn.disabled = false;
        _busyButtons.delete(btn);
        if (sec) _busySections.delete(sec);
    };

    if (actBtn) {
        const act = String(actBtn.dataset.nrAct || '');
        if (act === 'set-pov' || act === 'clear-pov') {
            if (act === 'set-pov' && (kindOf(c) === 'mystery' || c.pending === true)) return true;
            if (!api || typeof api.setActivePov !== 'function') return true;
            lock();
            try {
                const beforeSync = typeof syncToken === 'function' ? syncToken() : null;
                const res = act === 'set-pov'
                    ? await api.setActivePov(id, {})
                    : await api.setActivePov('', { lock: false });
                if (!isAlive()) return true;
                if (!res || !res.ok) {
                    safeToast('warning', (res && res.error) || 'Could not update active POV.', api);
                    return true;
                }
                if (typeof onSync === 'function' && (beforeSync === null || syncToken() === beforeSync)) onSync();
                return 'redraw';
            } catch (err) {
                if (isAlive()) safeToast('error', (err && err.message) || err, api);
                return true;
            } finally {
                unlock();
            }
        }
        if (act === 'copy-psych') {
            if (!api || typeof api.copyPersonaToNarrative !== 'function') return true;
            const pf = personaFlags(c);
            if (!pf.any) return true;
            const prevNarr = normalizeNarrativeProfile(c.narrative, { keepEmpty: true });
            const copyMeta = {};
            const effEpoch = chatEpoch !== undefined ? chatEpoch : curEpoch;
            const effChatId = chatId !== undefined ? chatId : curChatId;
            if (effEpoch !== undefined) copyMeta.chatEpoch = effEpoch;
            if (effChatId !== undefined) copyMeta.chatId = effChatId;
            const omittedSetOf = r => {
                const set = new Set();
                for (const o of (r && Array.isArray(r.omitted) ? r.omitted : [])) {
                    if (typeof o === 'string' && o) set.add(o);
                    else if (o && typeof o === 'object' && typeof o.field === 'string' && o.field) set.add(o.field);
                }
                return set;
            };
            const toastWarnings = r => {
                const ws = (r && Array.isArray(r.warnings)) ? r.warnings.filter(w => typeof w === 'string' && w.trim()) : [];
                if (ws.length) {
                    safeToast('warning', ws.join(' '), api);
                    return ws.length;
                }
                const om = (r && Array.isArray(r.omitted)) ? r.omitted : [];
                if (om.length) {
                    const labels = [];
                    for (const o of om) {
                        const fk = typeof o === 'string' ? o : (o && typeof o === 'object' ? String(o.field || '') : '');
                        const fl = FIELD_FULL_LABEL_MAP.get(fk) || 'Field';
                        const rk = (o && typeof o === 'object') ? String(o.reason || '') : '';
                        const rl = hasOwn(OMIT_REASON_LABELS, rk) ? OMIT_REASON_LABELS[rk] : 'filtered';
                        labels.push(`${fl} (${rl})`);
                    }
                    if (labels.length) {
                        safeToast('warning', `Skipped ${labels.join(', ')}.`, api);
                        return labels.length;
                    }
                }
                return 0;
            };
            lock();
            try {
                const res = await api.copyPersonaToNarrative(id, Object.assign({ overwrite: false, snapshot: true }, copyMeta));
                if (!isAlive()) return true;
                const curC1 = getCast(getMem(api), id);
                if (!curC1 || isNarrativeMasked(curC1, { id })) return 'redraw';
                if (!res || !res.ok) {
                    safeToast('warning', (res && res.error) || 'Could not copy from Psychology.', api);
                    return true;
                }
                const omitted1 = omittedSetOf(res);
                const warned = toastWarnings(res);
                const labelList = keys => (Array.isArray(keys) ? keys : []).map(k => FIELD_FULL_LABEL_MAP.get(k) || k).join(' and ');
                if (res.changed) {
                    const copied = Array.isArray(res.copied) ? res.copied : [];
                    const kept = [];
                    if (pf.hasOuter && prevNarr.demeanor && !copied.includes('demeanor') && !omitted1.has('demeanor')) kept.push('Overall demeanor');
                    if (pf.hasInner && prevNarr.internalWorld && !copied.includes('internalWorld') && !omitted1.has('internalWorld')) kept.push('Internal world');
                    const suffix = kept.length ? ` (kept existing ${kept.join(' and ')})` : '';
                    safeToast('success', `Copied ${labelList(copied)} from Psychology${suffix}.`, api);
                    return 'redraw';
                }
                const curPf = personaFlags(curC1);
                const curNarr = normalizeNarrativeProfile(curC1.narrative, { keepEmpty: true });
                const targets = [
                    (curPf.hasOuter && curNarr.demeanor && !omitted1.has('demeanor')) ? 'Overall demeanor' : '',
                    (curPf.hasInner && curNarr.internalWorld && !omitted1.has('internalWorld')) ? 'Internal world' : '',
                ].filter(Boolean);
                if (!targets.length) {
                    if (!warned) safeToast('info', 'Nothing new to copy from Psychology.', api);
                    return true;
                }
                const ok = await confirmDialog(
                    `${esc(targets.join(' and '))} already ${targets.length === 1 ? 'has' : 'have'} text. Overwrite with Psychology’s saved persona text?`,
                    { okButton: 'Overwrite', cancelButton: 'Keep current' },
                );
                if (!isAlive()) return true;
                const curC = getCast(getMem(api), id);
                if (!curC || isNarrativeMasked(curC, { id })) return 'redraw';
                if (!ok) {
                    safeToast('info', 'Kept existing narrative fields.', api);
                    return true;
                }
                const ow = await api.copyPersonaToNarrative(id, Object.assign({ overwrite: true, snapshot: true }, copyMeta));
                if (!isAlive()) return true;
                const curC2 = getCast(getMem(api), id);
                if (!curC2 || isNarrativeMasked(curC2, { id })) return 'redraw';
                const owWarned = toastWarnings(ow);
                if (ow && ow.ok && ow.changed) {
                    safeToast('success', `Overwrote ${labelList(ow.copied)} from Psychology.`, api);
                    return 'redraw';
                }
                if (ow && !ow.ok) safeToast('warning', ow.error || 'Could not copy from Psychology.', api);
                else if (!owWarned) safeToast('info', 'Nothing new to copy from Psychology.', api);
                return true;
            } catch (err) {
                if (isAlive()) safeToast('error', (err && err.message) || err, api);
                return true;
            } finally {
                unlock();
            }
        }
        return true;
    }

    if (fillBtn) {
        const mode = String(fillBtn.dataset.nrFill || '').trim();
        const safeName = safeText(m, c.name || id, { includeSecretNames: true });
        const spec = resolveFillSpec(mode, safeName);
        if (!spec) return true;
        lock();
        try {
            const r = await openFill(id, api, {
                fields: spec.fields,
                narrativeMode: true,
                title: spec.title,
                subtitle: spec.subtitle,
            });
            return (isAlive() && r && (r.applied || r.undone)) ? 'redraw' : true;
        } catch (err) {
            if (isAlive()) safeToast('error', (err && err.message) || err, api);
            return true;
        } finally {
            unlock();
        }
    }
    return false;
}

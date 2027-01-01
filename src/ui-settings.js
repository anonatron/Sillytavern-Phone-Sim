// Thin Extensions Drawer, in-context Studio settings panels, and shared
// single-fire settings synchronization/binding (no double-fire, no blank->0 coercion).
import { esc } from './engine.js';
import { DEFAULT_NARRATOR_DIRECTION } from './prompts.js';
import { IMAGE_USES, IMAGE_BACKENDS, IMAGE_APPROVAL } from './images.js';
import { STYLE_DIALS } from './style.js';
import { NPC_DEFAULTS } from './npcs.js';
import { WORLD_VOICE_DEFAULTS, WORLD_SPACES, DEFAULT_WORLD_PROMPT } from './world-voice.js';
import { AI_TIERS, defaultTierConfig, resolveAiRoute } from './budget.js';
import { DEFAULT_APP_LIMITS, APP_LIMIT_BOUNDS, normalizeAllowedFlags, appSourceIdOf, isSubscriptionCadence } from './app-bridge.js';
import { DEFAULT_PHONE_LOOK, isExternalFontsEnabled } from './phone-theme.js';
import { DEFAULT_PHOTO_CALLBACKS, normalizeCallbackSettings } from './photo-callbacks.js';
import { DEFAULT_POV_HANDOFF, POV_HANDOFF_LIMITS, POV_HANDOFF_TIERS, normalizePovHandoffSettings } from './narrative-handoff.js';
import { POP_MODES, parseShortcut } from './phone-shell.js';
import { MAX_STORM_STREAK, parseIso } from './weather.js';
import { isSafeKey, isPlain, isHiddenChar, safeOwnerId } from './phone-interactions.js';
import { estBadge, estTitle } from './ui-budget.js';
import { tip, advGroup, setAdvBadge, resetBtn, getByPath, setByPath, countChanged, valuesEqual } from './ui-helpers.js';
import { confirmDialog, explainAutomation, explainAutomationHtml, parseJump, redactForAuthor, redactPathForAuthor, containsPathSpoiler, hiddenMysteryIds, recoveredBackupBannerHtml } from './ui-studio.js';
import { openAiPropose, makeAlive, safeProseText, safeToast } from './ui-propose.js';
import { openStorySetup } from './ui-setup.js';
import { openSeriesCarry } from './ui-series.js';
import { DEFAULT_ONBOARDING, normalizeOnboardingSettings } from './onboarding.js';
import { openWelcomeWalkthrough, openNewChatSetup } from './ui-onboarding.js';

const setupPendingOf = api => {
    try { return !!(api && typeof api.setupStatus === 'function' && api.setupStatus()?.pending); }
    catch (_e) { return false; }
};
const hasChatOf = api => !!(api && api.state && api.state.memory && api.state.memory.mem);
const activeChatIdOf = api => {
    const M = api && api.state ? api.state.memory : null;
    const m = M ? M.mem : null;
    if (m && m.chatId != null && m.chatId !== '') return String(m.chatId);
    if (M && M.chatId != null && M.chatId !== '') return String(M.chatId);
    return '';
};
const NEWCHAT_TITLE_ON = 'Carry over setup from this card’s chats or set up this chat fresh (0 AI calls)';
const NEWCHAT_TITLE_OFF = 'Open a chat first';
/** Keep `[data-newchat-btn]` visibility, disabled state, title, and `[data-newchat-hint]` in sync. */
export function syncNewChatButtons(container, hasChat) {
    if (!container || typeof container.querySelectorAll !== 'function') return;
    const on = !!hasChat;
    container.querySelectorAll('[data-newchat-btn]').forEach(el => {
        el.hidden = !on;
        if (!on) el.disabled = true;
        else if (!(el.dataset && el.dataset.obBusy === '1')) el.disabled = false;
        el.title = on ? NEWCHAT_TITLE_ON : NEWCHAT_TITLE_OFF;
    });
    container.querySelectorAll('[data-newchat-hint]').forEach(el => { el.hidden = on; });
}
const isOnboardingKey = k => k === 'onboarding' || String(k || '').startsWith('onboarding.');
const readRawOnboarding = (api, s = null) => {
    let raw = null;
    if (api && typeof api.rawSettings === 'function') {
        try { raw = api.rawSettings(); } catch (_e) { raw = null; }
    }
    const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : s;
    return normalizeOnboardingSettings(src && typeof src === 'object' && !Array.isArray(src) ? src.onboarding : undefined);
};
const writeNewChatPromptSetting = (api, next, fallbackErr) => {
    if (api && typeof api.setOnboardingSettings === 'function') {
        try {
            const res = api.setOnboardingSettings({ newChatPrompt: next === true });
            if (res && res.ok === false) return { ok: false, level: 'error', error: res.error || fallbackErr };
            return { ok: true };
        } catch (err) {
            return { ok: false, level: 'error', error: (err && err.message) || fallbackErr };
        }
    }
    let raw = null;
    if (api && typeof api.rawSettings === 'function') {
        try { raw = api.rawSettings(); } catch (err) {
            return { ok: false, level: 'error', error: (err && err.message) || fallbackErr };
        }
    }
    if (!isPlain(raw)) {
        return { ok: false, level: 'warning', error: 'Global settings are unavailable.' };
    }
    try {
        const curOb = normalizeOnboardingSettings(raw.onboarding);
        raw.onboarding = Object.assign({}, curOb, { newChatPrompt: next === true });
        if (typeof api.saveSettings === 'function') api.saveSettings();
        return { ok: true };
    } catch (err) {
        return { ok: false, level: 'error', error: (err && err.message) || fallbackErr };
    }
};

const ctx = () => SillyTavern.getContext();
const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(cur ?? '') === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
const rst = (k, l = '') => resetBtn(k, l);
const defsOf = api => (api && api.DEFAULTS) || {};
const isDiscrete = t => !!t && (String(t.tagName || '').toUpperCase() === 'SELECT' || ['checkbox', 'radio', 'color', 'file'].includes(t.type));
const splitPipe = raw => { const s = String(raw || ''); const i = s.indexOf('|'); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)]; };
const isSharedReadKey = k => k === 'notifications.sharedRead' || String(k || '').startsWith('notifications.sharedApps.');
const SHARED_READ_KEYS = ['notifications.sharedRead', 'notifications.sharedApps.news', 'notifications.sharedApps.forum', 'notifications.sharedApps.weather', 'notifications.sharedApps.social', 'notifications.sharedApps.calendar', 'notifications.sharedApps.jobs'];
const APP_LIMIT_PATHS = [
    'apps.limits.maxTokensPerCall', 'apps.limits.maxPromptChars', 'apps.limits.maxCallsPerTurn',
    'apps.limits.cooldownSec', 'apps.limits.requireUserGesture', 'apps.limits.maxAutomations',
    'apps.limits.maxSubscriptions', 'apps.limits.maxBookings', 'apps.limits.maxNotifyPerMin', 'apps.limits.maxLoreEntries',
    'apps.allowedFlags',
];
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const CB_REDACTED = '[Hidden — spoiler-safe mystery]';
const PHOTO_CB_PATHS = [
    'photos.callbacks.enabled', 'photos.callbacks.groupChance', 'photos.callbacks.dmChance',
    'photos.callbacks.socialChance', 'photos.callbacks.cooldownTurns', 'photos.callbacks.maxPicks',
    'photos.callbacks.includeShared', 'photos.callbacks.includeMemes', 'photos.callbacks.minAgeTurns',
    'photos.callbacks.allowUnusedBank', 'photos.callbacks.badge',
];
const PHOTO_CB_BOUNDS = Object.assign(Object.create(null), {
    groupChance: [0, 1, false],
    dmChance: [0, 1, false],
    socialChance: [0, 1, false],
    cooldownTurns: [0, 50, true],
    maxPicks: [1, 3, true],
    minAgeTurns: [0, 50, true],
});
const cbScalar = raw => (typeof raw === 'string' ? raw : (typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : ''));
const cbSafeText = (m, raw, s) => {
    const str = cbScalar(raw);
    if (!str) return '';
    if (m && containsPathSpoiler(m, str, { includeSecretNames: true })) return CB_REDACTED;
    return safeProseText(m, str, s);
};
const POV_HANDOFF_PREFIX = 'narrator.povHandoff.';
const POV_HANDOFF_ADV_PATHS = [
    'narrator.povHandoff.includePov',
    'narrator.povHandoff.includePresent',
    'narrator.povHandoff.maxPresent',
    'narrator.povHandoff.includeUserAsPresent',
    'narrator.povHandoff.usePersonaFallback',
    'narrator.povHandoff.phoneCommsInner',
    'narrator.povHandoff.phoneCommsMaxChars',
];
const settingDefault = (api, key) => {
    let def = getByPath(defsOf(api), key);
    if (def === undefined && key && key.startsWith('photos.callbacks.')) {
        def = getByPath(DEFAULT_PHOTO_CALLBACKS, key.slice(17));
    }
    if (def === undefined && key && key.startsWith(POV_HANDOFF_PREFIX)) {
        def = getByPath(DEFAULT_POV_HANDOFF, key.slice(POV_HANDOFF_PREFIX.length));
    }
    if (def === undefined && key && key.startsWith('onboarding.')) {
        def = getByPath(DEFAULT_ONBOARDING, key.slice(11));
    }
    return def;
};
const countPovHandoffChanged = (s, api, paths) => {
    if (!paths || !paths.length) return 0;
    const norm = normalizePovHandoffSettings(s && s.narrator ? s.narrator.povHandoff : undefined);
    let n = 0;
    for (const p of paths) {
        const pk = p.startsWith(POV_HANDOFF_PREFIX) ? p.slice(POV_HANDOFF_PREFIX.length) : '';
        const cur = (pk && hasOwn(norm, pk)) ? norm[pk] : getByPath(s, p);
        if (cur === undefined) continue;
        if (!valuesEqual(cur, settingDefault(api, p))) n++;
    }
    return n;
};
const povTierLabels = nr => {
    const o = nr && typeof nr === 'object' ? nr : {};
    const num = (v, fb) => Math.max(0, (v != null && v !== '' && Number.isFinite(Number(v))) ? Number(v) : fb);
    return Object.assign(Object.create(null), {
        now: `Immediate — now (depth ${num(o.depth, 1)}, strongest voice)`,
        world: `World / dynamics (depth ${num(o.worldDepth, 4)})`,
        static: `Static rules (depth ${num(o.staticDepth, 6)}, cache-friendly)`,
    });
};
const settingRestoreValue = (s, api, key) => {
    if (key && key.startsWith('photos.callbacks.')) {
        const ck = key.slice(17);
        const norm = normalizeCallbackSettings(s && s.photos ? s.photos.callbacks : undefined);
        if (hasOwn(norm, ck)) return norm[ck];
        return getByPath(DEFAULT_PHOTO_CALLBACKS, ck) ?? '';
    }
    if (key && key.startsWith(POV_HANDOFF_PREFIX)) {
        const pk = key.slice(POV_HANDOFF_PREFIX.length);
        const norm = normalizePovHandoffSettings(s && s.narrator ? s.narrator.povHandoff : undefined);
        if (hasOwn(norm, pk)) return norm[pk];
        return getByPath(DEFAULT_POV_HANDOFF, pk) ?? '';
    }
    return getByPath(s, key) ?? settingDefault(api, key) ?? '';
};
function cbSenderOptions(m, s) {
    if (!m || !isPlain(m.cast)) return [];
    const out = [];
    for (const [k, c] of Object.entries(m.cast)) {
        if (!isSafeKey(k) || !isPlain(c) || c.pending || isHiddenChar(c) || c.hideFromMe === true) continue;
        if (c.kind === 'entity' || c.kind === 'mystery' || c.kind === 'npc' || c.hasPhone === false || c.noPhoneContent === true) continue;
        const id = (cbScalar(c.id) || k).trim();
        if (!isSafeKey(id) || containsPathSpoiler(m, id, { includeSecretNames: true })) continue;
        const lbl = cbSafeText(m, cbScalar(c.name) || id, s);
        if (!lbl || lbl === CB_REDACTED) continue;
        out.push([id, lbl]);
    }
    out.sort((a, b) => a[1].localeCompare(b[1]));
    return out;
}
const POP_MODE_LABELS = Object.freeze({
    float: 'Floating window',
    compact: 'Compact (minimal chrome)',
    docked: 'Docked (side panel)',
});
function shortcutStatus(raw, api) {
    const s = String(raw ?? '').trim();
    if (!s) return { state: 'empty', text: 'Off (no shortcut)', parsed: null };
    const fn = (api && typeof api.parseShortcut === 'function') ? api.parseShortcut : parseShortcut;
    let parsed = null;
    try { parsed = fn(s); } catch (_e) { parsed = null; }
    if (parsed && parsed.label) return { state: 'valid', text: `✓ Active: ${parsed.label}`, parsed };
    return { state: 'invalid', text: '⚠ Use Ctrl/Alt/Meta + key or F1–F24 (e.g. Alt+P).', parsed: null };
}
function syncShortcutHints(wrap, api, { pendingEl = null } = {}) {
    if (!wrap || typeof wrap.querySelectorAll !== 'function') return;
    let saved = '';
    if (api && typeof api.S === 'function') {
        try { saved = String(getByPath(api.S(), 'phoneLook.shortcut') ?? '').trim(); } catch (_e) { saved = ''; }
    }
    wrap.querySelectorAll('input[data-s="phoneLook.shortcut"]').forEach(inp => {
        const st = shortcutStatus(inp.value, api);
        if (typeof inp.setAttribute === 'function') inp.setAttribute('aria-invalid', st.state === 'invalid' ? 'true' : 'false');
        const fldEl = typeof inp.closest === 'function' ? inp.closest('.phx-fld') : null;
        const hint = fldEl && typeof fldEl.querySelector === 'function' ? fldEl.querySelector('[data-shortcut-hint]') : null;
        if (hint) {
            let text = st.text;
            if (st.state === 'invalid' && saved) {
                text = `${st.text} (Still active: ${saved}.)`;
            } else if (st.state === 'valid' && pendingEl === inp) {
                const lbl = String(st.parsed.label || '').trim();
                const cand = (lbl && shortcutStatus(lbl, api).state === 'valid') ? lbl : String(inp.value ?? '').trim();
                if (cand !== saved) text = `✓ Valid: ${cand} (saves on blur/Enter)`;
            }
            hint.textContent = text;
            if (typeof hint.setAttribute === 'function') hint.setAttribute('data-shortcut-state', st.state);
            else if (hint.dataset) hint.dataset.shortcutState = st.state;
            hint.className = st.state === 'invalid' ? 'phx-warn' : (st.state === 'valid' ? 'phx-ok' : 'phx-dim');
        }
    });
}
function profilePathOf(kind) {
    const k = String(kind || '').trim();
    if (k === 'ai') return 'ai.profileId';
    if (k === 'vision') return 'vision.profileId';
    if (k === 'coding') return 'ai.tiers.coding.profileId';
    const m = /^ai\.tiers\.([a-z]+)\.(profileId|fallbackProfileId)$/.exec(k);
    if (m && AI_TIERS.includes(m[1])) return k;
    return '';
}
let _profSeq = 0;

const fldId = (prefix, key) => `${prefix || 'phx-s'}-${String(key || '').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
const fld = (prefix, key, caption, control, extras = '', { cls = '', after = '' } = {}) => {
    const id = fldId(prefix, key);
    const ctrl = String(control).replace(/^(\s*<(?:input|select|textarea)\b)/i, `$1 id="${esc(id)}"`);
    return `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><label for="${esc(id)}">${caption}</label>${extras ? ' ' + extras : ''}</div>${ctrl}${after}</div>`;
};
const chk = (input, caption, extras = '', { cls = '' } = {}) =>
    `<div class="phx-chk${cls ? ' ' + cls : ''}"><label class="checkbox_label">${input} ${caption}</label>${extras ? ' ' + extras : ''}</div>`;

function inboxCountOf(api) {
    try {
        const m = api && api.state && api.state.memory && api.state.memory.mem;
        return m && api.NOTIF && typeof api.NOTIF.pendingInboxCount === 'function' ? api.NOTIF.pendingInboxCount(m) : 0;
    } catch (e) { return 0; }
}

function apiEndpointFields(s, profileId, pfx = 'phx-s') {
    const ai = s.ai || {};
    return `
      ${chk(`<input type="checkbox" data-s="ai.enabled" ${ai.enabled ? 'checked' : ''}>`, 'Use the phone AI', rst('ai.enabled'))}
      ${chk(`<input type="checkbox" data-s="ai.auto" ${ai.auto ? 'checked' : ''}>`, 'Run automatically on new &lt;phone&gt; tags', `${tip('Expands narrator <phone> tags into full screens. Independent of Pause all background AI.', { cost: '1 expand call per new tag' })} ${rst('ai.auto')}`)}
      ${fld(pfx, 'ai.source', 'API for phone calls', `<select class="text_pole" data-s="ai.source">${opt('main', ai.source, 'Same as chat (current API)')}${opt('profile', ai.source, 'Connection profile')}${opt('custom', ai.source, 'Custom OpenAI-compatible endpoint')}</select>`, rst('ai.source'))}
      <div class="phx-src phx-src-profile">
        <label>Connection profile <select class="text_pole" id="${esc(profileId)}" data-profile-sel="ai"></select></label>
        ${chk(`<input type="checkbox" data-s="ai.usePreset" ${ai.usePreset ? 'checked' : ''}>`, 'Use the profile’s sampler preset', rst('ai.usePreset'))}
      </div>
      <div class="phx-src phx-src-custom">
        <label>Endpoint URL <input class="text_pole" data-s="ai.customUrl" placeholder="https://openrouter.ai/api/v1" value="${esc(ai.customUrl || '')}"></label>
        <label>Model <input class="text_pole" data-s="ai.customModel" placeholder="e.g. anthropic/claude-sonnet-4.5" value="${esc(ai.customModel || '')}"></label>
        <label>API key <input class="text_pole" type="password" autocomplete="off" data-s="ai.customKey" value="${esc(ai.customKey || '')}"></label>
        <small class="phx-dim">Stored globally in SillyTavern settings (never inside chat overrides or memory exports).</small>
      </div>`;
}

/* ------------------------------------------------------------------ Thin Drawer */
export function drawerHtml(s, api) {
    const n = inboxCountOf(api);
    const suPending = setupPendingOf(api);
    const hasChat = hasChatOf(api);
    return `
<div class="phx-settings inline-drawer">
  <div class="inline-drawer-toggle inline-drawer-header"><b>📱 Phone Sim</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
  <div class="inline-drawer-content">
    <div class="phx-scope">
      <label><input type="radio" name="phx-scope" value="global" checked> All chats</label>
      <label><input type="radio" name="phx-scope" value="chat"> This chat only</label>
      <small data-ovcount></small>
      <button type="button" class="menu_button phx-mini" data-ui="ovclear" title="Clear all chat-only overrides">↺ Clear</button>
    </div>
    <div class="phx-row">
      <label class="checkbox_label"><input type="checkbox" data-s="enabled" ${s.enabled ? 'checked' : ''}> Enable Phone Sim</label>
      ${chk(`<input type="checkbox" data-s="ai.pauseBackground" ${s.ai && s.ai.pauseBackground ? 'checked' : ''}>`, 'Pause background AI', tip('Pauses background automations, watcher, feeds, memories, outreach, and off-screen calls. Manual clicks and <phone> tag expansion stay independent.', { cost: '0 bg tokens while paused' }))}
    </div>
    <div class="phx-row phx-drawer-launch">
      <button type="button" class="menu_button" data-ui="open">📱 Open Phone</button>
      <button type="button" class="menu_button" data-ui="manage">⚙ Open Studio</button>
      <button type="button" class="menu_button phx-mini" data-ui="storysetup" data-setup-btn ${suPending ? '' : 'hidden'} title="Open the non-blocking 5-step Story Setup Wizard">✨ Story Setup</button>
    </div>
    <div class="phx-row phx-drawer-jumps">
      <button type="button" class="menu_button phx-mini" data-jump="overview:inbox">📥 Inbox<span class="phx-hub-badge" data-inbox-badge ${n ? '' : 'hidden'}>${esc(n || '')}</span></button>
      <button type="button" class="menu_button phx-mini" data-ui="autoedit">⚡ Plot &amp; Automations</button>
      <button type="button" class="menu_button phx-mini" data-jump="settings:costs">💰 Budget &amp; Settings</button>
      <button type="button" class="menu_button phx-mini" data-ui="walkthrough" title="Open the 6-step first-time walkthrough (0 AI calls)">🧭 Walkthrough</button>
      <button type="button" class="menu_button phx-mini" data-ui="newchatsetup" data-newchat-btn ${hasChat ? '' : 'hidden disabled'} title="${hasChat ? NEWCHAT_TITLE_ON : NEWCHAT_TITLE_OFF}">New-chat setup</button>
    </div>
    <h4>💰 Cost Center</h4>
    <div id="phx-budget"></div>
    <h4>🤖 API setup</h4>
    ${apiEndpointFields(s, 'phx_profile', 'phx-d')}
    <div class="phx-row">
      <button type="button" class="menu_button phx-mini" data-jump="settings:costs:routing">🔀 Per-tier routing</button>
      <button type="button" class="menu_button phx-mini" data-jump="settings:api">⚙ All AI settings</button>
    </div>
  </div>
</div>`;
}

/* ------------------------------------------------------------------ Studio: Budget & Settings */
export function apiSettingsHtml(s, api, { simple = false, openMap = null, hasChat = true, idSuffix = '' } = {}) {
    const ai = s.ai || {}; const D = defsOf(api); const pfx = 'phx-s' + idSuffix;
    const advPaths = ['ai.temperature', 'ai.appTokens', 'ai.replies', 'ai.calls', 'ai.search'];
    return `<div data-settings-pane="api">
      <small>Default Phone AI connection and call behavior. Route individual call kinds to fast, standard, strong, or coding models in Cost Center.</small>
      <div class="phx-row" style="margin:6px 0">
        ${chk(`<input type="checkbox" data-s="enabled" ${s.enabled ? 'checked' : ''}>`, 'Enable Phone Sim', rst('enabled'))}
        ${chk(`<input type="checkbox" data-s="ai.pauseBackground" ${ai.pauseBackground ? 'checked' : ''}>`, 'Pause all background AI', `${tip('Holds scheduled background calls while leaving manual clicks and <phone> tag expansion controlled separately.', { cost: '0 bg tokens while paused' })} ${rst('ai.pauseBackground')}`)}
      </div>
      <div class="phx-sec">
        ${apiEndpointFields(s, 'phx_studio_profile' + idSuffix, pfx)}
        <div class="phx-row" style="margin-top:6px">
          <button type="button" class="menu_button phx-mini" data-jump="settings:costs:routing">🔀 Per-tier model routing</button>
          <button type="button" class="menu_button phx-mini" data-jump="settings:costs:routing">🎛 API-mix &amp; Budget presets</button>
          <button type="button" class="menu_button phx-mini" data-jump="settings:costs:caps">🎚 Calls &amp; Caps</button>
        </div>
      </div>
      <div class="phx-grid2">
        ${fld(pfx, 'ai.expansion', 'Expansion', `<select class="text_pole" data-s="ai.expansion">${opt('faithful', ai.expansion, 'Faithful (only the narrator’s texts)')}${opt('light', ai.expansion, 'Light (small realistic touches)')}${opt('rich', ai.expansion, 'Rich (extra texts, calls, app content)')}</select>`, `${tip('Controls how much the phone AI adds beyond the narrator’s <phone> tag.', { example: 'Light adds small realistic touches; Rich adds extra texts and app content.', cost: 'Higher = more output tokens' })} ${rst('ai.expansion')}`)}
        ${fld(pfx, 'ai.contextMessages', 'Story messages sent', `<input class="text_pole" type="number" min="0" max="40" data-s="ai.contextMessages" value="${esc(ai.contextMessages)}">`, `${tip('Recent chat messages sent to phone AI calls.', { cost: 'Higher = more input tokens per call' })} ${rst('ai.contextMessages')}`)}
        ${fld(pfx, 'ai.maxTokens', 'Max reply tokens', `<input class="text_pole" type="number" min="300" max="200000" step="100" data-s="ai.maxTokens" value="${esc(ai.maxTokens)}">`, rst('ai.maxTokens'))}
      </div>
      ${advGroup('api-adv', 'Advanced AI & interactive calls', `
        <div class="phx-grid2">
          ${fld(pfx, 'ai.appTokens', 'Max tokens for building apps', `<input class="text_pole" type="number" min="1000" max="200000" step="1000" data-s="ai.appTokens" value="${esc(ai.appTokens)}">`, rst('ai.appTokens'))}
          ${fld(pfx, 'ai.temperature', 'Temperature (custom)', `<input class="text_pole" type="number" min="0" max="2" step="0.05" data-s="ai.temperature" value="${esc(ai.temperature)}">`, rst('ai.temperature'))}
        </div>
        ${chk(`<input type="checkbox" data-s="ai.replies" ${ai.replies ? 'checked' : ''}>`, 'Contacts answer when you text from the phone', rst('ai.replies'))}
        ${chk(`<input type="checkbox" data-s="ai.calls" ${ai.calls ? 'checked' : ''}>`, 'Contacts can pick up when you call', rst('ai.calls'))}
        ${chk(`<input type="checkbox" data-s="ai.search" ${ai.search ? 'checked' : ''}>`, 'Browser searches return in-story results', rst('ai.search'))}
      `, { changed: countChanged(s, D, advPaths), openMap, simple })}
      ${!hasChat ? `<h4>📲 Global Custom App Defaults</h4>${appsSettingsHtml(s, api, { simple, openMap, hasChat: false, idSuffix, includeAppTokens: false })}
      <h4>🧩 Card Opt-in Built-in Apps</h4><details class="phx-sec" data-dkey="api-optin-apps"><summary><b>Opt-in built-in apps</b> <small>Active card/group defaults (0 tokens)</small></summary><div data-optin-apps-host></div></details>
      <h4>🎨 Global Pictures &amp; Vision</h4>${picturesSettingsHtml(s, api, { simple, openMap, hasChat: false, idSuffix })}
      <h4>⚡ Global Automations, Feeds &amp; Off-screen Life</h4>${automationsSettingsHtml(s, api, { simple, openMap, hasChat: false, idSuffix })}
      <h4>🧠 Global Character Memories</h4>${memoriesSettingsHtml(s, api, { simple, openMap, hasChat: false, idSuffix })}` : ''}
    </div>`;
}

export function styleNarratorHtml(s, api, { simple = false, openMap = null, hasChat = true, idSuffix = '' } = {}) {
    const D = defsOf(api); const pfx = 'phx-s' + idSuffix; const st = s.style || {}; const wb = s.web || {}; const nr = s.narrator || {}; const sy = s.story || {};
    const styleAdv = ['web.beliefs'];
    const narAdv = ['narrator.tiered', 'narrator.depth', 'narrator.worldDepth', 'narrator.staticDepth', 'narrator.legacyTags', 'narrator.groupBeatEvery', 'narrator.groupBeatLines'];
    const ph = normalizePovHandoffSettings(nr.povHandoff);
    const phL = POV_HANDOFF_LIMITS;
    const tierLbls = povTierLabels(nr);
    const storyAdv = ['story.countMinor', 'story.holdOffScene', 'story.desStrict', 'story.notesMarks', 'story.sceneWindow', 'story.sceneTopK', 'story.recapScope'];
    return `<div data-settings-pane="style">
      <div class="phx-row"><h4 style="margin:0;flex:1">🎭 Narrative style</h4><button type="button" class="menu_button phx-mini" data-ui="detectstyle" ${hasChat ? 'title="Propose narrative style dials from this story"' : 'disabled title="Open a chat first"'}>✨ Detect style</button></div>
      <small>Shapes the compact style guide sent to the narrator and aligns recommended defaults with Cost Center presets.</small>
      <div class="phx-grid2 phx-style">${Object.entries(STYLE_DIALS).map(([k, d]) => fld(pfx, 'style.' + k, esc(d.label), `<select class="text_pole" data-s="style.${esc(k)}">${d.options.map(([v, l]) => opt(v, st[k], l)).join('')}</select>`, rst('style.' + k), { after: `<small class="phx-dim" data-stdesc="${esc(k)}"></small>` })).join('')}</div>
      <div class="phx-note" data-styletier></div>
      <div class="phx-grid2">
        ${chk(`<input type="checkbox" data-s="style.inject" ${st.inject !== false ? 'checked' : ''}>`, 'Send the style guide to the narrator', rst('style.inject'))}
        ${fld(pfx, 'style.formats', 'POV line &amp; hidden-note format', `<select class="text_pole" data-s="style.formats">${opt('auto', st.formats || 'auto', 'Use my prompt’s format (ask only if the chat has none)')}${opt('phone', st.formats || 'auto', 'Always give Phone Sim’s format')}${opt('off', st.formats || 'auto', 'Never give a format')}</select>`, rst('style.formats'))}
        ${chk(`<input type="checkbox" data-s="style.strictPov" ${st.strictPov ? 'checked' : ''}>`, 'Strict POV firewall', `${tip('Withholds other characters’ private texts, inner worlds, narrator-only lore, and hidden continuity outside the active POV.', { cost: '0 extra calls; may shrink prompt' })} ${rst('style.strictPov')}`)}
        ${fld(pfx, 'web.psychology', 'Psychology &amp; beliefs', `<select class="text_pole" data-s="web.psychology">${opt('auto', wb.psychology || 'auto', 'Auto (follows style)')}${opt('on', wb.psychology || 'auto', 'Always on')}${opt('off', wb.psychology || 'auto', 'Off')}</select>`, rst('web.psychology'))}
        ${hasChat ? `<label>Active POV <small>(this chat; also in header)</small><select class="text_pole" data-ui="activePov"><option value="">(auto)</option></select></label>` : '<div><small class="phx-dim">Open a chat to pick or lock its active POV.</small></div>'}
      </div>
      ${hasChat ? `<label class="checkbox_label"><input type="checkbox" data-ui="povLocked"> Lock active POV (ignore POV markers in new replies)</label>` : ''}
      ${advGroup('style-adv', 'Advanced psychology', `
        ${chk(`<input type="checkbox" data-s="web.beliefs" ${wb.beliefs !== false ? 'checked' : ''}>`, 'Inject active POV beliefs hint', `${tip('Sends the active POV character’s stored beliefs (including mistaken ones) when psychology is active.', { cost: 'Small narrator prompt block' })} ${rst('web.beliefs')}`)}
      `, { changed: countChanged(s, D, styleAdv), openMap, simple })}
      <div class="phx-row" style="margin:6px 0">
        ${hasChat ? `<button type="button" class="menu_button phx-mini" data-jump="plot:quests:threads">🔒 Locked plot lines (Plot Arcs → Threads &amp; Locks)</button>
        <button type="button" class="menu_button phx-mini" data-ui="extractlocked">✨ Extract locked plot</button>
        <button type="button" class="menu_button phx-mini" data-jump="continuity:names">🕶 Secret names &amp; raw-secret policy</button>` : '<small class="phx-dim">Locked plot lines are per-chat and live in Plot Arcs → Threads &amp; Locks.</small>'}
      </div>

      <h4>🖊 Narrator</h4>
      <div class="phx-grid2">
        ${chk(`<input type="checkbox" data-s="narrator.inject" ${nr.inject ? 'checked' : ''}>`, 'Teach the narrator the &lt;phone&gt; tag', rst('narrator.inject'))}
        ${chk(`<input type="checkbox" data-s="narrator.recap" ${nr.recap ? 'checked' : ''}>`, 'Remind narrator of recent texts + notes', rst('narrator.recap'))}
        ${fld(pfx, 'narrator.recapLines', 'Recap lines', `<input class="text_pole" type="number" min="0" max="40" data-s="narrator.recapLines" value="${esc(nr.recapLines)}">`, rst('narrator.recapLines'))}
        ${chk(`<input type="checkbox" data-s="narrator.groupBeat" ${nr.groupBeat ? 'checked' : ''}>`, 'Group chat beats in the scene', `${tip('Every N replies, shows the latest lines of a present character’s group chat so they can react on screen.')} ${rst('narrator.groupBeat')}`)}
      </div>
      ${advGroup('narrator-adv', 'Advanced narrator depths & legacy tags', `
        ${chk(`<input type="checkbox" data-s="narrator.tiered" ${nr.tiered !== false ? 'checked' : ''}>`, 'Tiered injection depths (static / world / immediate)', `${tip('Splits stable rules, world/dynamics, and immediate updates across three depths for better prompt caching.')} ${rst('narrator.tiered')}`)}
        ${chk(`<input type="checkbox" data-s="narrator.legacyTags" ${nr.legacyTags ? 'checked' : ''}>`, 'Also render v3 <code>[[PHONE:…]]</code> / <code>[[INTERNAL:…]]</code> blocks', rst('narrator.legacyTags'))}
        <div class="phx-grid2">
          ${fld(pfx, 'narrator.depth', 'Immediate depth', `<input class="text_pole" type="number" min="0" max="20" data-s="narrator.depth" value="${esc(nr.depth)}">`, rst('narrator.depth'))}
          ${fld(pfx, 'narrator.worldDepth', 'World / dynamics depth', `<input class="text_pole" type="number" min="0" max="30" data-s="narrator.worldDepth" value="${esc(nr.worldDepth ?? 4)}">`, rst('narrator.worldDepth'))}
          ${fld(pfx, 'narrator.staticDepth', 'Static rules depth', `<input class="text_pole" type="number" min="0" max="40" data-s="narrator.staticDepth" value="${esc(nr.staticDepth ?? 6)}">`, rst('narrator.staticDepth'))}
          ${fld(pfx, 'narrator.groupBeatEvery', 'Group beat: every N replies', `<input class="text_pole" type="number" min="1" max="50" data-s="narrator.groupBeatEvery" value="${esc(nr.groupBeatEvery)}">`, rst('narrator.groupBeatEvery'))}
          ${fld(pfx, 'narrator.groupBeatLines', 'Group beat: lines shown', `<input class="text_pole" type="number" min="2" max="15" data-s="narrator.groupBeatLines" value="${esc(nr.groupBeatLines)}">`, rst('narrator.groupBeatLines'))}
        </div>
      `, { changed: countChanged(s, D, narAdv), openMap, simple })}
      ${fld(pfx, 'narrator.direction', 'Narrator direction', `<textarea class="text_pole" rows="6" data-s="narrator.direction">${esc(nr.direction || '')}</textarea>`, rst('narrator.direction'))}
      <div class="phx-row"><button type="button" class="menu_button phx-mini" data-ui="resetdir">↺ Reset direction</button></div>

      <div class="phx-sec phx-nr-settings" data-nr-settings>
        <h4>🎭 Narrative Voice &amp; POV Handoff</h4>
        <small class="phx-dim">Automatically sends each character’s voice and POV-lens fields from their Identity &amp; Voice tab. Narrator handoff and Phone Comms handoff work independently; both cost 0 extra AI calls and inject 0 tokens when blank.</small>
        <div class="phx-grid2" style="margin-top:6px">
          ${chk(`<input type="checkbox" data-s="narrator.povHandoff.enabled" ${ph.enabled ? 'checked' : ''}>`, 'Narrator voice &amp; POV handoff', `${tip('Injects active POV interiority plus external-only spoken voice & demeanor for present characters into the narrator prompt. Independent of Phone Comms handoff.', { cost: '0 extra AI calls; 0 tokens when blank' })} ${rst('narrator.povHandoff.enabled', 'narrator voice & POV handoff')}`)}
          ${chk(`<input type="checkbox" data-s="narrator.povHandoff.phoneComms" ${ph.phoneComms ? 'checked' : ''}>`, 'Phone Comms voice handoff', `${tip('Adds channel-aware voice guidance (Txt Voice, spoken voice, demeanor, and optional private inner cues) to phone AI comms calls. Works independently of the narrator toggle.', { cost: '0 extra AI calls; 0 tokens when blank' })} ${rst('narrator.povHandoff.phoneComms', 'Phone Comms voice handoff')}`)}
          ${fld(pfx, 'narrator.povHandoff.tier', 'Narrator injection tier', `<select class="text_pole" data-s="narrator.povHandoff.tier">${opt('now', ph.tier, tierLbls.now)}${opt('world', ph.tier, tierLbls.world)}${opt('static', ph.tier, tierLbls.static)}</select>`, `${tip('Controls which tiered narrator depth receives the handoff block. Immediate (now) keeps voice closest to the latest reply; World and Static sit deeper for prompt caching. Uses Immediate depth when tiered injection is off.')} ${rst('narrator.povHandoff.tier', 'narrator injection tier')}`)}
          ${fld(pfx, 'narrator.povHandoff.maxTokens', `Narrator max tokens <small>(${phL.maxTokens.min}–${phL.maxTokens.max})</small>`, `<input class="text_pole" type="number" min="${phL.maxTokens.min}" max="${phL.maxTokens.max}" step="${phL.maxTokens.step}" data-s="narrator.povHandoff.maxTokens" value="${esc(ph.maxTokens)}">`, `${tip('Token budget for the narrator handoff block. Prioritizes the active POV first, then present characters in scene-rank order.', { cost: '0 tokens when blank' })} ${rst('narrator.povHandoff.maxTokens', 'narrator max tokens')}`)}
          ${fld(pfx, 'narrator.povHandoff.phoneCommsMaxTokens', `Phone Comms max tokens <small>(${phL.phoneCommsMaxTokens.min}–${phL.phoneCommsMaxTokens.max})</small>`, `<input class="text_pole" type="number" min="${phL.phoneCommsMaxTokens.min}" max="${phL.phoneCommsMaxTokens.max}" step="${phL.phoneCommsMaxTokens.step}" data-s="narrator.povHandoff.phoneCommsMaxTokens" value="${esc(ph.phoneCommsMaxTokens)}">`, `${tip('Token budget for voice guidance added to each phone AI comms call. Txt Voice already present in the cast sheet is not duplicated.', { cost: '0 tokens when blank' })} ${rst('narrator.povHandoff.phoneCommsMaxTokens', 'Phone Comms max tokens')}`)}
          ${chk(`<input type="checkbox" data-s="narrator.povHandoff.autoDetectHeader" ${ph.autoDetectHeader ? 'checked' : ''}>`, 'Auto-detect POV shift headers', `${tip('When active POV is unlocked, detects standalone **[POV Name]** or [POV: Name] headers in replies (explicit <pov> marks still win).', { cost: '0 tokens' })} ${rst('narrator.povHandoff.autoDetectHeader', 'auto-detect POV shift headers')}`)}
        </div>
        ${advGroup('narrator-pov-adv', 'Advanced voice & POV handoff', `
          <div class="phx-grid2">
            ${chk(`<input type="checkbox" data-s="narrator.povHandoff.includePov" ${ph.includePov ? 'checked' : ''}>`, 'Include active POV fields', `${tip('Send the active POV character’s external and POV-only interiority fields in the narrator handoff.')} ${rst('narrator.povHandoff.includePov', 'include active POV fields')}`)}
            ${chk(`<input type="checkbox" data-s="narrator.povHandoff.includePresent" ${ph.includePresent ? 'checked' : ''}>`, 'Include present characters', `${tip('Send strictly external spoken voice and demeanor for non-POV characters in the scene (never POV-only fields).')} ${rst('narrator.povHandoff.includePresent', 'include present characters')}`)}
            ${chk(`<input type="checkbox" data-s="narrator.povHandoff.includeUserAsPresent" ${ph.includeUserAsPresent ? 'checked' : ''}>`, 'Include user persona when present', `${tip('Allow your persona’s external spoken voice and demeanor when present and another character holds the active POV.')} ${rst('narrator.povHandoff.includeUserAsPresent', 'include user persona when present')}`)}
            ${chk(`<input type="checkbox" data-s="narrator.povHandoff.usePersonaFallback" ${ph.usePersonaFallback ? 'checked' : ''}>`, 'Fall back to Psychology when blank', `${tip('Narrator only: when Overall demeanor or POV Internal world is blank, fall back to Psychology’s Outer persona or Inner world.', { cost: 'May inject tokens when Psychology is filled' })} ${rst('narrator.povHandoff.usePersonaFallback', 'Psychology fallback')}`)}
            ${chk(`<input type="checkbox" data-s="narrator.povHandoff.phoneCommsInner" ${ph.phoneCommsInner ? 'checked' : ''}>`, 'Private inner cues in Phone Comms', `${tip('Include compact internal world, blind spots, self-image, and quirks as private writer cues on private phone comms. Never sent on public feeds or posts.')} ${rst('narrator.povHandoff.phoneCommsInner', 'private inner cues in Phone Comms')}`, { cls: 'phx-span2' })}
            ${fld(pfx, 'narrator.povHandoff.maxPresent', `Max present characters <small>(${phL.maxPresent.min}–${phL.maxPresent.max})</small>`, `<input class="text_pole" type="number" min="${phL.maxPresent.min}" max="${phL.maxPresent.max}" step="${phL.maxPresent.step}" data-s="narrator.povHandoff.maxPresent" value="${esc(ph.maxPresent)}">`, `${tip('Maximum non-POV present characters included in the narrator handoff (0 disables present-character entries).')} ${rst('narrator.povHandoff.maxPresent', 'max present characters')}`)}
            ${fld(pfx, 'narrator.povHandoff.phoneCommsMaxChars', `Phone Comms max characters <small>(${phL.phoneCommsMaxChars.min}–${phL.phoneCommsMaxChars.max})</small>`, `<input class="text_pole" type="number" min="${phL.phoneCommsMaxChars.min}" max="${phL.phoneCommsMaxChars.max}" step="${phL.phoneCommsMaxChars.step}" data-s="narrator.povHandoff.phoneCommsMaxChars" value="${esc(ph.phoneCommsMaxChars)}">`, `${tip('Maximum characters whose voice guidance may be included in a single phone AI comms call.')} ${rst('narrator.povHandoff.phoneCommsMaxChars', 'Phone Comms max characters')}`)}
          </div>
        `, { changed: countPovHandoffChanged(s, api, POV_HANDOFF_ADV_PATHS), openMap, simple })}
      </div>

      <h4>📖 Story Queue &amp; context</h4>
      <div class="phx-grid2">
        ${chk(`<input type="checkbox" data-s="story.countTexts" ${sy.countTexts ? 'checked' : ''}>`, 'Texts and calls I make count as story', rst('story.countTexts'))}
        ${chk(`<input type="checkbox" data-s="story.queue" ${sy.queue ? 'checked' : ''}>`, 'Hand phone activity to narrator (Story Queue)', rst('story.queue'))}
        ${fld(pfx, 'story.queueStyle', 'Hand-off style', `<select class="text_pole" data-s="story.queueStyle">${opt('compact', sy.queueStyle, 'Compact notes (no extra call)')}${opt('woven', sy.queueStyle, 'Woven prose (one small phone AI call)')}</select>`, `${tip('Compact sends concise bullets for free; Woven turns them into prose.', { cost: 'Woven: 1 small phone AI call' })} ${rst('story.queueStyle')}`)}
        ${fld(pfx, 'story.queueBudget', 'Hand-off budget (items/turn)', `<input class="text_pole" type="number" min="0" max="30" data-s="story.queueBudget" value="${esc(sy.queueBudget)}">`, rst('story.queueBudget'))}
        ${chk(`<input type="checkbox" data-s="story.badge" ${sy.badge ? 'checked' : ''}>`, 'Show Story Queue count on the send-bar badge', rst('story.badge'), { cls: 'phx-span2' })}
      </div>
      ${advGroup('story-adv', 'Advanced scene ranking & queue', `
        ${chk(`<input type="checkbox" data-s="story.countMinor" ${sy.countMinor ? 'checked' : ''}>`, 'Likes, shares, searches always count (else only with 🎭 Act as character)', rst('story.countMinor'))}
        ${chk(`<input type="checkbox" data-s="story.holdOffScene" ${sy.holdOffScene ? 'checked' : ''}>`, 'Hold off-scene queue items until a participant is present', rst('story.holdOffScene'))}
        ${chk(`<input type="checkbox" data-s="story.desStrict" ${sy.desStrict ? 'checked' : ''}>`, 'Strict DES presence (only DES-listed + pinned + POV)', rst('story.desStrict'))}
        ${chk(`<input type="checkbox" data-s="story.notesMarks" ${sy.notesMarks !== false ? 'checked' : ''}>`, 'Read POV, day, time and date from hidden notes (&lt;filter="notes"&gt;)', rst('story.notesMarks'))}
        <div class="phx-grid2">
          ${fld(pfx, 'story.sceneWindow', 'Scene window (messages read)', `<input class="text_pole" type="number" min="1" max="30" data-s="story.sceneWindow" value="${esc(sy.sceneWindow)}">`, rst('story.sceneWindow'))}
          ${fld(pfx, 'story.sceneTopK', 'Characters ranked into context', `<input class="text_pole" type="number" min="1" max="15" data-s="story.sceneTopK" value="${esc(sy.sceneTopK)}">`, rst('story.sceneTopK'))}
          ${fld(pfx, 'story.recapScope', 'Recap covers', `<select class="text_pole" data-s="story.recapScope">${opt('scene', sy.recapScope, 'Chats of characters in the scene')}${opt('all', sy.recapScope, 'All recent chats')}</select>`, rst('story.recapScope'))}
        </div>
      `, { changed: countChanged(s, D, storyAdv), openMap, simple })}
      ${!hasChat ? `<h4>🕶 Global Names &amp; Secrets</h4>${namesSecretsHtml(s)}
      <h4>👤 Global Cast &amp; NPC Defaults</h4>
      <div class="phx-sec">${chk(`<input type="checkbox" data-s="autoAcceptCast" ${s.autoAcceptCast ? 'checked' : ''}>`, 'Auto-accept new cast', rst('autoAcceptCast'))}</div>
      ${npcAdvHtml(s, api, { simple, openMap, hasChat: false, idSuffix })}` : ''}
    </div>`;
}

export function weatherSettingsHtml(s, api, { simple = false, openMap = null, hasChat = true, idSuffix = '' } = {}) {
    const D = defsOf(api); const pfx = 'phx-s' + idSuffix; const w = s.weather || {};
    const m = api.state && api.state.memory && api.state.memory.mem;
    const clk = (m && m.clock) || {};
    const cur = [clk.day ? `Day ${clk.day}` : '', clk.date || clk.dateText || '', clk.time || ''].filter(Boolean).join(' · ') || 'not set';
    return `<div data-settings-pane="weather">
      <div class="phx-dash-top">
        <div><b>📅 Story start date</b><br><small class="phx-dim">${hasChat ? `Current clock: ${esc(cur)}` : 'Open a chat to set its start date.'}</small></div>
        <div class="phx-row">
          <button type="button" class="menu_button" data-ui="setstart" ${hasChat ? '' : 'disabled'}>📅 Story start date</button>
          <button type="button" class="menu_button phx-mini" data-ui="storysetup" data-storysetup="1" title="Open the 5-step Story Setup Wizard">✨ Story Setup Wizard</button>
        </div>
      </div>
      <small>No AI call: today follows the DES tracker when it has weather, and the forecast shifts gradually with the season.</small>
      <div class="phx-grid2" style="margin-top:6px">
        ${chk(`<input type="checkbox" data-s="weather.enabled" ${w.enabled !== false ? 'checked' : ''}>`, 'Weather app on every phone', rst('weather.enabled'))}
        ${chk(`<input type="checkbox" data-s="weather.inject" ${w.inject !== false ? 'checked' : ''}>`, 'Tell the narrator today’s weather &amp; forecast', rst('weather.inject'))}
        ${fld(pfx, 'weather.units', 'Units', `<select class="text_pole" data-s="weather.units">${opt('C', w.units, '°C')}${opt('F', w.units, '°F')}</select>`, rst('weather.units'))}
        ${fld(pfx, 'weather.climate', 'Climate', `<select class="text_pole" data-s="weather.climate">${[['auto', 'Guess from the location'], ['temperate', 'Temperate'], ['coastal', 'Coastal / mild'], ['continental', 'Continental (cold winters)'], ['desert', 'Desert'], ['tropical', 'Tropical'], ['subarctic', 'Subarctic']].map(([v, l]) => opt(v, w.climate, l)).join('')}</select>`, rst('weather.climate'))}
        ${chk(`<input type="checkbox" data-s="weather.multiDayStorms" ${w.multiDayStorms ? 'checked' : ''}>`, 'Allow multi-day storms &amp; monsoons', `${tip(`Allows rain, storms, snow, and other inclement weather to persist for up to ${MAX_STORM_STREAK} consecutive days. When off, inclement weather never occurs on back-to-back days.`, { cost: '0 tokens' })} ${rst('weather.multiDayStorms')}`, { cls: 'phx-span2' })}
        ${chk(`<input type="checkbox" data-s="weather.autoWeatherAlerts" ${w.autoWeatherAlerts === true ? 'checked' : ''}>`, 'Auto-create broadcast alerts for severe weather advisories', `${tip('Off by default. When enabled, warning and extreme Weather advisories are synced into zero-token broadcast alerts (idempotent). Manage active alerts in Plot → Immersion → Alerts.', { cost: '0 tokens' })} ${rst('weather.autoWeatherAlerts')}`, { cls: 'phx-span2' })}
        ${chk(`<input type="checkbox" data-s="weather.askStart" ${w.askStart !== false ? 'checked' : ''}>`, 'Ask for the story’s start date (MM-DD, 24 h time, weekday) when a chat has none', rst('weather.askStart'), { cls: 'phx-span2' })}
      </div>
      ${advGroup('weather-adv', 'Advanced forecast cadence & hemisphere', `
        <div class="phx-grid2">
          ${fld(pfx, 'weather.every', 'Update every (turns)', `<input class="text_pole" type="number" min="1" max="50" data-s="weather.every" value="${esc(w.every ?? 1)}">`, rst('weather.every'))}
          ${fld(pfx, 'weather.ahead', 'Days ahead in narrator note', `<input class="text_pole" type="number" min="0" max="6" data-s="weather.ahead" value="${esc(w.ahead ?? 3)}">`, rst('weather.ahead'))}
          ${fld(pfx, 'weather.hemisphere', 'Hemisphere <small>(seasons &amp; forecast)</small>', `<select class="text_pole" data-s="weather.hemisphere">${opt('north', w.hemisphere, 'Northern')}${opt('south', w.hemisphere, 'Southern')}</select>`, rst('weather.hemisphere'))}
        </div>
      `, { changed: countChanged(s, D, ['weather.every', 'weather.ahead', 'weather.hemisphere']), openMap, simple })}
      ${hasChat
          ? '<div data-weather-tools-host></div>'
          : '<div class="phx-note phx-wt-empty" data-weather-tools-host data-wx-pins data-wx-custom><small class="phx-dim">📌 <b>Pinned forecast days &amp; custom genre conditions:</b> Open a chat to pin per-day weather overrides or add custom weather conditions for that story.</small></div>'}
    </div>`;
}

export function displaySettingsHtml(s, api, { simple = false, openMap = null, hasChat = true, idSuffix = '' } = {}) {
    const D = defsOf(api); const pfx = 'phx-s' + idSuffix; const pl = s.phoneLook || {}; const nf = s.notifications || {}; const sa = nf.sharedApps || {};
    const popMode = POP_MODES.includes(pl.popMode) ? pl.popMode : (DEFAULT_PHONE_LOOK.popMode || 'float');
    const scVal = String(pl.shortcut ?? '');
    const scSt = shortcutStatus(scVal, api);
    const scId = fldId(pfx, 'phoneLook.shortcut');
    const scHintId = `${scId}-hint`;
    const scCls = scSt.state === 'invalid' ? 'phx-warn' : (scSt.state === 'valid' ? 'phx-ok' : 'phx-dim');
    const notifPaths = SHARED_READ_KEYS;
    const advPaths = ['autoWeather', 'autoHackFx', 'inlineLast', 'phoneLinesVisible', 'flavorChats', 'readReceipts', 'historyLines'];
    const ob = readRawOnboarding(api, s);
    return `<div data-settings-pane="display">
      <div class="phx-grid2">
        ${chk(`<input type="checkbox" data-s="showLauncher" ${s.showLauncher !== false ? 'checked' : ''}>`, 'Show 📱 phone launcher next to Send', `${tip('Keeps the send-bar phone button visible even when Story Queue is off. The Extensions wand menu entry is always available.')} ${rst('showLauncher')}`)}
        ${chk(`<input type="checkbox" data-s="inline" ${s.inline ? 'checked' : ''}>`, 'Show phones inside chat messages', rst('inline'))}
        ${chk(`<input type="checkbox" data-s="showChip" ${s.showChip ? 'checked' : ''}>`, 'Show the 📱 card above each phone', rst('showChip'))}
        ${chk(`<input type="checkbox" data-s="autoPopout" ${s.autoPopout ? 'checked' : ''}>`, 'Pop the phone out on new phone events', rst('autoPopout'))}
        ${chk(`<input type="checkbox" data-s="liveReveal" ${s.liveReveal ? 'checked' : ''}>`, 'Live delivery (texts arrive one by one)', rst('liveReveal'))}
        ${chk(`<input type="checkbox" data-s="fx" ${s.fx ? 'checked' : ''}>`, 'Screen effects (rain, cracks, glitch, buzz)', rst('fx'))}
        ${chk(`<input type="checkbox" data-s="phoneLook.sounds" ${pl.sounds ? 'checked' : ''}>`, 'Phone UI sounds', `${tip('Plays subtle synthesized Web Audio tones for phone alerts and taps (off by default, no external audio files).')} ${rst('phoneLook.sounds')}`)}
        ${chk(`<input type="checkbox" data-s="phoneLook.externalFonts" ${isExternalFontsEnabled(pl.externalFonts) ? 'checked' : ''}>`, 'Load external Google Fonts (open-source web fonts)', `${tip('On by default. Loads open-source Google Fonts (Plus Jakarta Sans, Playfair Display, Space Grotesk, Quicksand, and JetBrains Mono) for phones, custom apps, and theme previews. Turn off to use offline/local system fonts only.')} ${rst('phoneLook.externalFonts')}`)}
        ${fld(pfx, 'dateStamps', 'Date stamps between messages', `<select class="text_pole" data-s="dateStamps">${opt('both', s.dateStamps, 'Story day and date (Day 3 · Fri, Mar 6)')}${opt('day', s.dateStamps, 'Story day only (Day 3)')}${opt('date', s.dateStamps, 'Date only (when given)')}${opt('off', s.dateStamps, 'Off')}</select>`, rst('dateStamps'))}
        ${fld(pfx, 'defaultPov', 'Default phone (POV)', `<input class="text_pole" data-s="defaultPov" placeholder="auto" value="${esc(s.defaultPov || '')}">`, rst('defaultPov'))}
        ${fld(pfx, 'phoneLook.textSize', 'Phone text size <small>(1 = original)</small>', `<input class="text_pole" type="number" min="0.8" max="1.8" step="0.05" data-s="phoneLook.textSize" value="${esc(pl.textSize ?? 1.15)}">`, rst('phoneLook.textSize'))}
        ${fld(pfx, 'phoneLook.frost', 'Bubble frost <small>(0 clear – 0.9 solid)</small>', `<input class="text_pole" type="number" min="0" max="0.9" step="0.05" data-s="phoneLook.frost" value="${esc(pl.frost ?? 0.55)}">`, rst('phoneLook.frost'))}
        ${fld(pfx, 'phoneLook.popMode', 'Pop-out layout mode', `<select class="text_pole" data-s="phoneLook.popMode">${POP_MODES.map(pm => opt(pm, popMode, POP_MODE_LABELS[pm] || pm)).join('')}</select>`, rst('phoneLook.popMode'))}
        <div class="phx-fld"><div class="phx-fld-head"><label for="${esc(scId)}">Pop-out keyboard shortcut</label> ${tip('Toggle the pop-out phone with Ctrl/Alt/Meta + key or F1–F24 (e.g. Alt+P). Ignored while typing in inputs.')} ${rst('phoneLook.shortcut')}</div><div class="phx-row"><input class="text_pole" type="text" id="${esc(scId)}" name="shortcut" data-s="phoneLook.shortcut" data-no-assist="1" maxlength="40" autocomplete="off" placeholder="e.g. Alt+P (blank = off)" value="${esc(scVal)}" aria-invalid="${scSt.state === 'invalid' ? 'true' : 'false'}" aria-describedby="${esc(scHintId)}"><button type="button" class="menu_button phx-mini" data-ui="clearshortcut">Clear</button></div><small id="${esc(scHintId)}" class="${scCls}" data-shortcut-hint data-shortcut-state="${esc(scSt.state)}" aria-live="polite">${esc(scSt.text)}</small></div>
        ${fld(pfx, 'fillerMode', 'Older chats on each phone', `<select class="text_pole" data-s="fillerMode">${opt('ai', s.fillerMode || 'ai', '✨ Written per character by the phone AI (one call per phone)')}${opt('canned', s.fillerMode || 'ai', 'Quick generic lines (no AI)')}${opt('off', s.fillerMode || 'ai', 'None')}</select>`, `${tip('Generates ambient prior chat history for a phone.', { cost: 'AI mode: 1 call per phone; Canned/None: 0 tokens' })} ${rst('fillerMode')}`, { cls: 'phx-span2' })}
      </div>
      <div class="phx-row" style="margin:6px 0">
        ${hasChat ? '<button type="button" class="menu_button phx-mini" data-jump="apps:themes">🖌 Open Theme Studio</button>' : ''}
        <button type="button" class="menu_button phx-mini" data-ui="homereset" ${hasChat ? '' : 'disabled title="Open a chat first"'}>🏠 Reset home screen folders</button>
      </div>
      <div class="phx-sec phx-ob-settings" data-ob-settings>
        <div class="phx-row"><b style="flex:1">🧭 Guided setup &amp; onboarding</b><span class="phx-badge phx-badge-act">0 AI tokens</span></div>
        <small class="phx-dim">Re-open the global first-time walkthrough or configure the active chat with same-card carry-over. Neither popup makes AI calls.</small>
        <div class="phx-row phx-ob-acts" style="margin:6px 0">
          <button type="button" class="menu_button phx-mini" data-ui="walkthrough" title="Open the 6-step first-time walkthrough (0 AI calls)">🧭 Run first-time walkthrough</button>
          <button type="button" class="menu_button phx-mini" data-ui="newchatsetup" data-newchat-btn ${hasChat ? '' : 'hidden disabled'} title="${hasChat ? NEWCHAT_TITLE_ON : NEWCHAT_TITLE_OFF}">New-chat setup</button>
          <small class="phx-dim" data-newchat-hint tabindex="-1" ${hasChat ? 'hidden' : ''}>Open a chat to run New-chat setup.</small>
        </div>
        ${chk(`<input type="checkbox" data-s="onboarding.newChatPrompt" data-scope-global="1" ${ob.newChatPrompt ? 'checked' : ''}>`, 'Show new-chat setup automatically on fresh chats <small class="phx-dim">(Applies to all chats)</small>', `${tip('Applies to all chats (global-only; never stored in chat overrides). Offers a zero-token prompt on brand-new, empty chats to carry over setup from another chat on the same card or configure the chat fresh.', { cost: '0 AI tokens' })} ${rst('onboarding.newChatPrompt', 'automatic new-chat setup prompt (all chats)')}`)}
      </div>
      ${advGroup('display-notif', '🔔 Notifications & shared read-state', `
        <small>Checking a shared public app on any phone clears its unread badge across all phones. Personal DMs, group chats, mentions, and private feeds always stay per character. Clearing a badge is author-only and never tells the AI an absent character read it.</small>
        ${chk(`<input type="checkbox" data-s="notifications.sharedRead" ${nf.sharedRead !== false ? 'checked' : ''}>`, 'Sync unread badges for shared apps', rst('notifications.sharedRead'))}
        <div class="phx-chips">
          ${[['news', '📰 News'], ['forum', '🗨️ Forum'], ['weather', '🌤 Weather'], ['social', '📸 Social (public)'], ['calendar', '🗓️ Calendar'], ['jobs', '💼 Jobs']].map(([k, l]) => chk(`<input type="checkbox" data-s="notifications.sharedApps.${k}" ${sa[k] ? 'checked' : ''}>`, l, rst('notifications.sharedApps.' + k))).join('')}
        </div>
      `, { changed: countChanged(s, D, notifPaths), openMap, simple: false })}
      ${advGroup('display-adv', 'Advanced display & chat history', `
        ${chk(`<input type="checkbox" data-s="readReceipts" ${s.readReceipts !== false ? 'checked' : ''}>`, 'Show read receipts on messages', rst('readReceipts'))}
        ${chk(`<input type="checkbox" data-s="autoWeather" ${s.autoWeather ? 'checked' : ''}>`, 'Rain/snow in the narration shows on the screen', rst('autoWeather'))}
        ${chk(`<input type="checkbox" data-s="autoHackFx" ${s.autoHackFx ? 'checked' : ''}>`, '‘unknown’ senders add the hacked effect', rst('autoHackFx'))}
        <div class="phx-grid2">
          ${fld(pfx, 'inlineLast', 'Inline phones in last N messages', `<input class="text_pole" type="number" min="1" max="20" data-s="inlineLast" value="${esc(s.inlineLast)}">`, rst('inlineLast'))}
          ${fld(pfx, 'phoneLinesVisible', 'Texts visible before “Show earlier”', `<input class="text_pole" type="number" min="2" max="30" data-s="phoneLinesVisible" value="${esc(s.phoneLinesVisible)}">`, rst('phoneLinesVisible'))}
          ${fld(pfx, 'historyLines', 'Prior history lines per thread', `<input class="text_pole" type="number" min="0" max="200" data-s="historyLines" value="${esc(s.historyLines ?? 24)}">`, rst('historyLines'))}
          ${fld(pfx, 'flavorChats', 'Background chats in Messages', `<input class="text_pole" type="number" min="0" max="8" data-s="flavorChats" value="${esc(s.flavorChats)}">`, rst('flavorChats'))}
        </div>
      `, { changed: countChanged(s, D, advPaths), openMap, simple })}
      ${advGroup('display-actions', 'Custom pop-out actions', `
        <small>Buttons under the pop-out phone. One per line: <code>label | what should happen</code>. <code>{{pov}}</code> = whose phone is open.</small>
        <textarea class="text_pole" rows="6" data-ui="actions">${esc((s.actions || []).map(a => a.label + ' | ' + a.prompt).join('\n'))}</textarea>
      `, { changed: countChanged(s, D, ['actions']), openMap, simple })}
      ${!hasChat ? `<h4>🖌 Global &amp; Card Theme Studio</h4><details class="phx-sec" data-dkey="display-theme-studio" open><summary><b>Theme Studio</b> <small>Global &amp; active card/group themes</small></summary><div data-plot-host data-theme-studio-host></div></details>` : ''}
    </div>`;
}

export function integrationsSettingsHtml(s, api, { hasChat = true, idSuffix = '' } = {}) {
    const pfx = 'phx-s' + idSuffix;
    const ig = s.integrations || {}; const bm = ig.bunnymo || {}; const tv = ig.tunnel || {}; const des = ig.des || {};
    let statusHtml = '';
    if (hasChat && typeof api.integrationStatus === 'function') {
        try {
            const st = api.integrationStatus(); const t = st.des && st.des.tracker;
            statusHtml = `<div class="phx-note"><small>🐰 BunnyMo: ${esc(st.bunnymo.found)} tagged profile(s) · 🔭 TunnelVision: ${st.tunnel.installed ? 'found' : 'not found'} (keywords ${st.tunnel.skipping ? 'skipped' : 'written'}) · 💀 DES: ${st.des.installed ? 'found' : 'not found'}${t ? ' (' + esc([t.time, t.date, t.weather, t.location].filter(Boolean).join(' · ')) + ')' : ''}</small></div>`;
        } catch (e) { /* */ }
    }
    return `<div data-settings-pane="integrations">
      ${statusHtml}
      <div class="phx-sec">
        ${chk(`<input type="checkbox" data-s="integrations.bunnymo.enabled" ${bm.enabled ? 'checked' : ''}>`, '<b>🐰 BunnyMo / CarrotKernel</b>: read &lt;BunnymoTags&gt; from chat and active lorebooks', rst('integrations.bunnymo.enabled'))}
        <div class="phx-grid2">
          <label class="checkbox_label"><input type="checkbox" data-s="integrations.bunnymo.autoAttach" ${bm.autoAttach ? 'checked' : ''}> Attach tags to matching profiles automatically</label>
          <label class="checkbox_label"><input type="checkbox" data-s="integrations.bunnymo.useInPrompts" ${bm.useInPrompts ? 'checked' : ''}> Give tags to the phone AI (voice, outreach, fills)</label>
          <label class="checkbox_label"><input type="checkbox" data-s="integrations.bunnymo.writeForNew" ${bm.writeForNew ? 'checked' : ''}> Write tags for generated contacts</label>
        </div>
      </div>
      <div class="phx-sec">
        ${fld(pfx, 'integrations.tunnel.mode', '<b>🔭 TunnelVision</b>: skip lorebook keywords', `<select class="text_pole" data-s="integrations.tunnel.mode">${opt('auto', tv.mode, 'No (keywords are kept)')}${opt('on', tv.mode, 'Always')}${opt('off', tv.mode, 'Never (always write keywords)')}</select>`, rst('integrations.tunnel.mode'))}
        ${fld(pfx, 'integrations.tunnel.share', 'Reuse TunnelVision’s after-each-reply pass (memories and the Continuity Watcher only call the AI when it found a lasting change, and see the facts it stored)', `<select class="text_pole" data-s="integrations.tunnel.share">${opt('auto', tv.share || 'auto', 'Automatically when its post-turn processor is on')}${opt('off', tv.share || 'auto', 'Off (Phone Sim checks every stretch itself)')}</select>`, rst('integrations.tunnel.share'))}
      </div>
      <div class="phx-sec">
        ${chk(`<input type="checkbox" data-s="integrations.des.enabled" ${des.enabled ? 'checked' : ''}>`, '<b>💀 Doom’s Enhancement Suite</b>: read its scene tracker', rst('integrations.des.enabled'))}
        <div class="phx-grid2">
          <label class="checkbox_label"><input type="checkbox" data-s="integrations.des.clock" ${des.clock ? 'checked' : ''}> Time and date drive the story clock</label>
          <label class="checkbox_label"><input type="checkbox" data-s="integrations.des.scene" ${des.scene ? 'checked' : ''}> Listed characters count as in the scene</label>
          <label class="checkbox_label"><input type="checkbox" data-s="integrations.des.weather" ${des.weather ? 'checked' : ''}> Weather feeds events, rules, and picture variants</label>
          <label class="checkbox_label"><input type="checkbox" data-s="integrations.des.location" ${des.location ? 'checked' : ''}> Location feeds events and rules</label>
        </div>
        <small class="phx-dim">DES portraits act as avatar fallbacks. Phone plot arcs are never copied into DES’s quest list.</small>
      </div>
    </div>`;
}

export function libraryDataHtml(s, api, { hasChat = true } = {}) {
    const M = api.state && api.state.memory; const m = M && M.mem;
    const storeId = (api.state && api.state.store && api.state.store.chatId) || (api.state && api.state.media && api.state.media.chatId) || '';
    let cf = null;
    try { if (hasChat && m && m.chatId && typeof api.chatFiles === 'function') cf = api.chatFiles(m.chatId, { storeId }); } catch (_e) { cf = null; }
    const red = txt => (m ? redactPathForAuthor(m, String(txt || '')) : String(txt || ''));
    const chatBox = hasChat && m ? `${recoveredBackupBannerHtml(api)}<div class="phx-sec" style="margin-bottom:10px">
      <b>💾 This chat’s phone memory</b>
      <small class="phx-dim phx-break" style="display:block">File: user/files/${esc(red(M.file || ''))} · API keys and custom endpoint URLs are stripped on export and import; imported custom-app permissions reset to Ask / Off.</small>
      <div class="phx-row" style="margin-top:6px">
        <button type="button" class="menu_button" data-act="export">⬇ Export memory</button>
        <label class="menu_button">⬆ Import<input type="file" accept=".json" data-import hidden></label>
        <button type="button" class="menu_button" data-act="prune">🧹 Drop screens from deleted messages</button>
        <button type="button" class="menu_button redWarningBG phx-red" data-act="wipe">Wipe this chat’s phone memory</button>
      </div>
    </div>
    <div class="phx-sec" style="margin-bottom:10px" data-lib-backup>
      <b>🗄 Backup &amp; Storage Health</b>
      <small class="phx-dim phx-break" style="display:block">${cf ? `Layout: <code>${esc(red(cf.memory))}</code> · <code>${esc(red(cf.apps))}</code> · <code>${esc(red(cf.media))}</code> · <code>${esc(red(cf.backup))}</code>` : 'Checksum-verified rolling backup, storage audit, safe migration, and index rebuild.'}</small>
      <div class="phx-row" style="margin-top:6px">
        <button type="button" class="menu_button phx-mini" data-jump="apps:images:storage">🗄 Storage Health &amp; Safe Migrate</button>
        <button type="button" class="menu_button phx-mini" data-act="bk-write">💾 Write backup now</button>
        <button type="button" class="menu_button phx-mini" data-act="bk-check">🔍 Check backup</button>
        <button type="button" class="menu_button phx-mini phx-red" data-act="bk-recover">♻ Recover from backup</button>
      </div>
      <small class="phx-dim phx-break" data-bk-status style="display:block;margin-top:4px"></small>
    </div>` : '<div class="phx-note"><small>Open a chat to export, import, prune, or wipe chat-specific phone memory. The global library below can still be edited.</small></div>';
    const seriesBox = `<div class="phx-sec" style="margin-bottom:10px" data-series-card>
      <b>📖 Start next book / carry forward</b>
      <small class="phx-dim" style="display:block">Export a clean multi-book snapshot (cast with permanent UIDs, world, themes, relationships, knowledge &amp; lore map, unresolved arcs, custom apps, and chosen library media) and import it into a fresh chat without message backlog or API keys.</small>
      <div class="phx-row" style="margin-top:6px">
        ${hasChat && m
            ? '<button type="button" class="menu_button" data-ui="seriescarry" data-series-tab="export">📖 Start next book / carry forward</button><button type="button" class="menu_button phx-mini" data-ui="seriescarry" data-series-tab="import">⬆ Import / inspect snapshot</button>'
            : '<button type="button" class="menu_button phx-mini" data-ui="seriescarry" data-series-tab="import">🔍 Inspect snapshot</button><small class="phx-dim">Open a chat to export or import a series snapshot.</small>'}
      </div>
    </div>`;
    return `<div class="phx-lib-pane">${chatBox}${seriesBox}
      <h4>📚 Story-wide library</h4>
      <small>When a story mentions someone from the library, they join that chat’s phones with their details (portraits, colors, nicknames, groups).</small>
      <label>Library <select class="text_pole" data-lib>${opt('default', s.library === 'custom' ? 'custom' : 'default', 'Default (fresh: the AI detects everyone)')}${opt('custom', s.library === 'custom' ? 'custom' : 'default', 'Custom (edit or import below)')}</select></label>
      <label>Custom library JSON <small data-lib-dirty class="phx-warn" hidden>● unsaved changes</small><textarea class="text_pole phx-mono" rows="14" data-libjson>${esc(JSON.stringify(s.customLibrary || api.DEFAULT_LIBRARY, null, 1))}</textarea></label>
      <div class="phx-row">
        <button type="button" class="menu_button" data-act="savelib">💾 Save as custom library</button>
        ${hasChat && m ? '<button type="button" class="menu_button" data-act="castToLib">Copy this chat’s cast into custom library</button>' : ''}
        <label class="menu_button">⬆ Import library file<input type="file" accept=".json" data-libfile hidden></label>
        <button type="button" class="menu_button" data-act="exportlib">⬇ Export library</button>
      </div></div>`;
}

/* ------------------------------------------------------------------ In-context panels */
export function autosHtml(api) {
    let rows = []; try { rows = api.automationRows(); } catch (e) { return '<small>Open a chat to see its automations.</small>'; }
    if (!rows.length) return '<small>No automations in this chat yet. Add one below, start from a template, or ask the AI for ideas.</small>';
    const m = api && api.state && api.state.memory ? api.state.memory.mem : null;
    const kinds = { event: '📣 Event', rule: '⚡ Rule', cadence: '🔁 App activity', outreach: '📤 Outreach', offlife: '🌒 Live phones', offday: '📝 Daily summary' };
    return `<div class="phx-table-wrap"><table class="phx-dash phx-autotab"><tr><th></th><th>Automation</th><th>Runs when</th><th>Now</th><th>Max tok</th><th></th></tr>${rows.map(r => {
        const raw = !m ? null
            : r.kind === 'event' ? (m.events || []).find(x => x && x.id === r.id)
            : r.kind === 'rule' ? (m.rules || []).find(x => x && x.id === r.id)
            : r.kind === 'cadence' ? (m.appCadence || []).find(x => x && x.id === r.id)
            : null;
        const srcApp = r.sourceAppId || appSourceIdOf(raw);
        const isSub = !!(r.isSubscription || isSubscriptionCadence(raw));
        const about = m && raw
            ? hiddenMysteryIds(m, r.kind === 'cadence' ? [raw.target, raw.owner, raw.who, raw.source && raw.source.owner]
                : r.kind === 'event' ? [...(raw.targets || []), raw.source && raw.source.owner]
                : r.kind === 'rule' ? [raw.scope && raw.scope.kind === 'profile' ? raw.scope.id : '', raw.source && raw.source.owner]
                : [])
            : [];
        const dispName = (m && (isSub || srcApp)) ? redactForAuthor(m, r.name, { aboutId: about, includeSecretNames: true }) : r.name;
        const dispWhen = (m && (isSub || srcApp)) ? redactForAuthor(m, r.when, { aboutId: about, includeSecretNames: true }) : r.when;
        const safeSrcApp = (m && srcApp) ? redactForAuthor(m, srcApp, { aboutId: about, includeSecretNames: true }) : srcApp;
        const maxTok = Number(r.maxTokens) || (raw ? Number(raw.maxTokens) || 0 : 0);
        const badges = `${isSub ? ' <span class="phx-badge phx-badge-app">newsletter</span>' : ''}${srcApp ? ` <span class="phx-badge phx-badge-app">📲 ${esc(safeSrcApp)}</span>` : ''}${srcApp && maxTok > 0 ? ` <span class="phx-badge phx-badge-est" title="Hard token cap">≤${esc(Math.round(maxTok))} tok</span>` : ''}`;
        return `<tr class="${r.on ? '' : 'is-off'}">
      <td><input type="checkbox" data-auton="${esc(r.kind + '|' + r.id)}" ${r.on ? 'checked' : ''} aria-label="Toggle ${esc(dispName)}"></td>
      <td><a href="#" data-autoopen="${esc(r.kind + '|' + r.id)}">${esc(r.icon)} ${esc(dispName)}</a>${badges}<br><small class="phx-dim">${esc(isSub ? '📬 Newsletter' : (kinds[r.kind] || r.kind))}${r.runs ? ` · ran ${esc(r.runs)}×` : ''}</small></td>
      <td><small>${esc(dispWhen)}</small></td><td><small>${esc(r.on ? r.status : 'off')}</small></td><td><small>${esc(r.tokens)}</small></td>
      <td><button type="button" class="menu_button phx-mini" data-autowhy="${esc(r.kind + '|' + r.id)}" title="Zero-cost trigger check (0 tokens)">Why?</button></td>
    </tr>`;
    }).join('')}</table></div>
    <div data-why-slot="overview"></div>
    <div class="phx-row"><button type="button" class="menu_button phx-mini" data-ui="autorefresh">↻ Refresh</button></div>`;
}

export function automationsSettingsHtml(s, api, { simple = false, openMap = null, hasChat = true, idSuffix = '' } = {}) {
    const D = defsOf(api); const pfx = 'phx-s' + idSuffix; const ev = s.events || {}; const rl = s.rules || {}; const ou = s.outreach || {}; const au = s.automations || {};
    const ol = s.offscreenLife || {};
    const ns = api && typeof api.npcSettings === 'function' ? api.npcSettings() : Object.assign({}, NPC_DEFAULTS, s.npcs || {});
    const limPaths = ['automations.combinedMax', 'events.perTurn', 'events.perDay', 'events.tokens', 'events.mode', 'events.chance', 'events.chanceStep', 'outreach.perTurn', 'outreach.tokens', 'outreach.mode', 'outreach.contactsCount', 'outreach.fillMessages', 'rules.perTurn', 'rules.tokens', 'rules.mode'];
    const feedKeys = [['news', '📰 News'], ['forum', '🗨️ Forum'], ['social', '📸 Social'], ['calendar', '🗓️ Calendar'], ['jobs', '💼 Jobs']];
    const feedPaths = feedKeys.flatMap(([k]) => ['mode', 'every', 'tokens', 'focus'].map(f => `feeds.schedule.${k}.${f}`));
    const offPaths = ['offscreenLife.enabled', 'offscreenLife.every', 'offscreenLife.maxPeople', 'offscreenLife.minAbsent', 'offscreenLife.tokens', 'offscreenLife.networks', 'offscreenLife.images', 'offscreenLife.photoPosts', 'npcs.offscreen', 'npcs.offscreenMax'];
    const sched = (s.feeds && s.feeds.schedule) || {};
    const runDis = hasChat ? '' : ' disabled title="Open a chat first"';
    return `<div data-settings-pane="automations" style="margin-bottom:8px">
      <div class="phx-dash-top">
        <div class="phx-row">
          ${chk(`<input type="checkbox" data-s="events.enabled" ${ev.enabled ? 'checked' : ''}>`, 'Events', rst('events.enabled'))}
          ${chk(`<input type="checkbox" data-s="rules.enabled" ${rl.enabled ? 'checked' : ''}>`, 'Rules', rst('rules.enabled'))}
          ${chk(`<input type="checkbox" data-s="outreach.enabled" ${ou.enabled ? 'checked' : ''}>`, 'Outreach', rst('outreach.enabled'))}
          ${chk(`<input type="checkbox" data-s="automations.combine" ${au.combine !== false ? 'checked' : ''}>`, 'Share one call', `${tip('Automations due on the same message share one combined AI call. Photo-sharing rules still run separately.', { cost: 'Saves duplicate prompt tokens' })} ${rst('automations.combine')}`)}
          ${chk(`<input type="checkbox" data-s="automations.afterReply" ${au.afterReply ? 'checked' : ''}>`, 'Heavy jobs after reply', `${tip('Runs off-screen life, character memories, and shared feeds after the narrator reply arrives instead of before send.')} ${rst('automations.afterReply')}`)}
        </div>
        <div class="phx-row">
          <button type="button" class="menu_button phx-mini" data-jump="settings:costs:caps">💰 Caps</button>
          <button type="button" class="menu_button phx-mini" data-jump="settings:costs:log">📜 Call log</button>
          <button type="button" class="menu_button phx-mini" data-jump="settings:costs:queue">🧪 Dry-run</button>
        </div>
      </div>
      ${hasChat ? advGroup('auto-overview', '📋 All automations & quick toggles', `<div id="phx-autos">${autosHtml(api)}</div>`, { openMap, simple: false }) : ''}
      ${advGroup('auto-feeds', '📰 Shared feeds', `
        <div class="phx-row"><small style="flex:1">Apps every phone shares. Each runs on its own schedule and token limit with everyday world-building (never reveals plot unless an event made it public).</small><button type="button" class="menu_button phx-mini" data-ui="suggestfeeds" ${hasChat ? '' : 'disabled title="Open a chat first"'}>✨ Suggest shared feeds</button></div>
        ${feedKeys.map(([k, l]) => { const ek = k === 'news' || k === 'forum' ? k : 'feed:' + k; const fc = sched[k] || {}; return `<div class="phx-cadrow phx-feedrow"><div class="phx-row"><b style="flex:1">${l}</b>${estBadge(api, ek, { liveKey: ek })}<button type="button" class="menu_button phx-mini" data-feedrun="${k}" data-est-title="${ek}" ${hasChat ? `title="${esc(estTitle(api, ek) || 'Run now')}"` : 'disabled title="Open a chat first"'}>▶ Run now</button></div>
          <div class="phx-grid2">
            ${fld(pfx, `feeds.schedule.${k}.mode`, 'When', `<select class="text_pole" data-s="feeds.schedule.${k}.mode">${opt('off', fc.mode, 'Off')}${opt('day', fc.mode, 'Once per story day')}${opt('every', fc.mode, 'Every N messages')}</select>`, rst(`feeds.schedule.${k}.mode`))}
            ${fld(pfx, `feeds.schedule.${k}.every`, 'Every N messages', `<input class="text_pole" type="number" min="1" max="200" data-s="feeds.schedule.${k}.every" value="${esc(fc.every ?? 10)}">`, rst(`feeds.schedule.${k}.every`))}
            ${fld(pfx, `feeds.schedule.${k}.tokens`, 'Max tokens', `<input class="text_pole" type="number" min="200" max="200000" step="100" data-s="feeds.schedule.${k}.tokens" value="${esc(fc.tokens ?? 1000)}">`, rst(`feeds.schedule.${k}.tokens`))}
            ${fld(pfx, `feeds.schedule.${k}.focus`, 'Focus <small>(optional)</small>', `<input class="text_pole" data-s="feeds.schedule.${k}.focus" value="${esc(fc.focus || '')}" placeholder="e.g. the upcoming festival">`, rst(`feeds.schedule.${k}.focus`))}
          </div></div>`; }).join('')}
      `, { changed: countChanged(s, D, feedPaths), openMap, simple: false })}
      ${advGroup('auto-offscreen', '🌒 Off-screen life (Live phones & Daily summary)', `
        <small>Two separate systems keep absent core characters moving. Untick “Include in off-screen life” on a character’s Autonomy &amp; Memories tab to exclude them from both.</small>
        <div class="phx-arc-subbox">
          <b>📱 Live off-screen phone activity</b>
          <small>Every N messages, absent characters (and optionally their networks) send isolated texts, group replies, and posts using only what they saw, were told, or read publicly.</small>
          ${chk(`<input type="checkbox" data-s="offscreenLife.enabled" ${ol.enabled ? 'checked' : ''}>`, 'Enable live off-screen phone activity', rst('offscreenLife.enabled'))}
          <div class="phx-grid2">
            ${fld(pfx, 'offscreenLife.every', 'Every N messages', `<input class="text_pole" type="number" min="1" max="200" data-s="offscreenLife.every" value="${esc(ol.every ?? 6)}">`, rst('offscreenLife.every'))}
            ${fld(pfx, 'offscreenLife.maxPeople', 'People per run', `<input class="text_pole" type="number" min="1" max="6" data-s="offscreenLife.maxPeople" value="${esc(ol.maxPeople ?? 4)}">`, rst('offscreenLife.maxPeople'))}
            ${fld(pfx, 'offscreenLife.minAbsent', 'Away at least (messages)', `<input class="text_pole" type="number" min="1" max="200" data-s="offscreenLife.minAbsent" value="${esc(ol.minAbsent ?? 4)}">`, rst('offscreenLife.minAbsent'))}
            ${fld(pfx, 'offscreenLife.tokens', 'Max tokens', `<input class="text_pole" type="number" min="300" max="20000" step="100" data-s="offscreenLife.tokens" value="${esc(ol.tokens ?? 1500)}">`, rst('offscreenLife.tokens'))}
            <label class="checkbox_label"><input type="checkbox" data-s="offscreenLife.networks" ${ol.networks ? 'checked' : ''}> Their networks join in</label>
            <label class="checkbox_label" title="Each photo post is made on its own after the run: post and picture prompt, then the picture, then it goes up with the post."><input type="checkbox" data-s="offscreenLife.images" ${ol.images ? 'checked' : ''}> Photo posts</label>
            ${fld(pfx, 'offscreenLife.photoPosts', 'Photo posts per run', `<input class="text_pole" type="number" min="0" max="4" data-s="offscreenLife.photoPosts" value="${esc(ol.photoPosts ?? 1)}">`, rst('offscreenLife.photoPosts'))}
          </div>
          <div class="phx-row"><button type="button" class="menu_button phx-mini" data-ui="offrun" data-est-title="offscreen-life"${runDis || ` title="${esc(estTitle(api, 'offscreen-life'))}"`}>▶ Run live off-screen phones now</button>${estBadge(api, 'offscreen-life', { liveKey: 'offscreen-life' })}<small data-offwho class="phx-dim"></small></div>
        </div>
        <div class="phx-arc-subbox">
          <b>📝 Daily off-screen summary</b>
          <small>Once per story day, writes 1 short continuity line per absent core character (no phone screens or texts). Automatically skips anyone already covered that day by live off-screen phone activity.</small>
          <div class="phx-grid2">
            ${fld(pfx, 'npcs.offscreen', 'Mode', `<select class="text_pole" data-s="npcs.offscreen">${opt('auto', ns.offscreen, 'Auto (with Immersive style)')}${opt('on', ns.offscreen, 'On')}${opt('off', ns.offscreen, 'Off')}</select>`, rst('npcs.offscreen'))}
            ${fld(pfx, 'npcs.offscreenMax', 'Max people per day', `<input class="text_pole" type="number" min="0" max="12" data-s="npcs.offscreenMax" value="${esc(ns.offscreenMax ?? 3)}">`, rst('npcs.offscreenMax'))}
          </div>
          <div class="phx-row"><button type="button" class="menu_button phx-mini" data-ui="offdayrun" data-est-title="offscreen"${runDis || ` title="${esc(estTitle(api, 'offscreen'))}"`}>▶ Run daily summary now</button>${estBadge(api, 'offscreen', { liveKey: 'offscreen' })}<small data-offdaywho class="phx-dim"></small></div>
        </div>
      `, { changed: countChanged(s, D, offPaths), openMap, simple: false })}
      ${(() => { const wv = Object.assign({}, WORLD_VOICE_DEFAULTS, s.worldVoice || {}); const sp = Object.assign({}, WORLD_VOICE_DEFAULTS.spaces, wv.spaces || {}); const wvPaths = ['enabled', 'every', 'items', 'tokens', 'factions', 'images', 'photoPosts', 'prompt', ...WORLD_SPACES.map(([k]) => 'spaces.' + k)].map(k => 'worldVoice.' + k); return advGroup('auto-world', '🌍 World voice (living world)', `
        <small>A wild-card voice for the society around the story. Every N messages one call, using public knowledge only, fills public spaces with ambient posts from many different people and accounts: randos, working people, public figures, background NPCs, entities and the factions your characters belong to. It never moves the plot or touches secrets.</small>
        ${chk(`<input type="checkbox" data-s="worldVoice.enabled" ${wv.enabled ? 'checked' : ''}>`, 'Enable the World voice', rst('worldVoice.enabled'))}
        <div class="phx-grid2">
          ${fld(pfx, 'worldVoice.every', 'Every N messages', `<input class="text_pole" type="number" min="1" max="200" data-s="worldVoice.every" value="${esc(wv.every ?? 4)}">`, rst('worldVoice.every'))}
          ${fld(pfx, 'worldVoice.items', 'Items per run', `<input class="text_pole" type="number" min="1" max="12" data-s="worldVoice.items" value="${esc(wv.items ?? 6)}">`, rst('worldVoice.items'))}
          ${fld(pfx, 'worldVoice.tokens', 'Max tokens', `<input class="text_pole" type="number" min="300" max="20000" step="100" data-s="worldVoice.tokens" value="${esc(wv.tokens ?? 1800)}">`, rst('worldVoice.tokens'))}
          ${fld(pfx, 'worldVoice.photoPosts', 'Photos per run', `<input class="text_pole" type="number" min="0" max="4" data-s="worldVoice.photoPosts" value="${esc(wv.photoPosts ?? 1)}">`, rst('worldVoice.photoPosts'))}
          <label class="checkbox_label" title="News photos and slice-of-life public posts. Each is painted on its own before its post goes up. Needs pictures on."><input type="checkbox" data-s="worldVoice.images" ${wv.images !== false ? 'checked' : ''}> Photos</label>
          <label class="checkbox_label" title="Admin, PR or work channels of the networks your characters belong to post routine, low-stakes things."><input type="checkbox" data-s="worldVoice.factions" ${wv.factions !== false ? 'checked' : ''}> Factions can speak</label>
        </div>
        <div>Where it posts <div class="phx-chipsrow">${WORLD_SPACES.map(([k, l]) => `<label class="checkbox_label"><input type="checkbox" data-s="worldVoice.spaces.${esc(k)}" ${sp[k] !== false ? 'checked' : ''}>${esc(l)}</label>`).join('')}</div>
          <small class="phx-dim">Group chats need an NPC or entity member to speak in them. Story apps are the ones you made.</small></div>
        ${fld(pfx, 'worldVoice.prompt', 'The World brief <small>(who the world is and how it sounds; blank = the default)</small>', `<textarea class="text_pole" rows="8" data-s="worldVoice.prompt" placeholder="${esc(DEFAULT_WORLD_PROMPT)}">${esc(wv.prompt || '')}</textarea>`, rst('worldVoice.prompt'))}
        <div class="phx-row"><button type="button" class="menu_button phx-mini" data-ui="wvtailor"${runDis}>✨ Tailor to this story</button><button type="button" class="menu_button phx-mini" data-ui="wvdefault">Start from the default</button><button type="button" class="menu_button phx-mini" data-ui="wvrun" data-est-title="feed:world"${runDis}>▶ Run now</button>${estBadge(api, 'feed:world', { liveKey: 'feed:world' })}<small data-wvwho class="phx-dim"></small></div>
      `, { changed: countChanged(s, D, wvPaths), openMap, simple: false }); })()}
      ${advGroup('auto-limits', 'Advanced: automation limits & defaults', `
        ${fld(pfx, 'automations.combinedMax', 'Max tokens for a shared call <small>(0 = their total)</small>', `<input class="text_pole" type="number" min="0" max="200000" step="100" data-s="automations.combinedMax" value="${esc(au.combinedMax ?? 2400)}">`, rst('automations.combinedMax'))}
        <b>📣 Events</b>
        <div class="phx-grid2">
          ${fld(pfx, 'events.perTurn', 'Events per turn (max)', `<input class="text_pole" type="number" min="1" max="5" data-s="events.perTurn" value="${esc(ev.perTurn)}">`, rst('events.perTurn'))}
          ${fld(pfx, 'events.perDay', 'Events per story day (0 = no cap)', `<input class="text_pole" type="number" min="0" max="20" data-s="events.perDay" value="${esc(ev.perDay)}">`, rst('events.perDay'))}
          ${fld(pfx, 'events.tokens', 'New events: token limit', `<input class="text_pole" type="number" min="200" max="200000" step="100" data-s="events.tokens" value="${esc(ev.tokens)}">`, rst('events.tokens'))}
          ${fld(pfx, 'events.mode', 'New events: mode', `<select class="text_pole" data-s="events.mode">${opt('approve', ev.mode, 'Activate with approval')}${opt('surprise', ev.mode, 'Surprise me')}${opt('suggest', ev.mode, 'Suggest only')}</select>`, rst('events.mode'))}
          ${fld(pfx, 'events.chance', 'New events: chance %', `<input class="text_pole" type="number" min="1" max="100" data-s="events.chance" value="${esc(ev.chance)}">`, rst('events.chance'))}
          ${fld(pfx, 'events.chanceStep', 'New events: +% per miss', `<input class="text_pole" type="number" min="0" max="100" data-s="events.chanceStep" value="${esc(ev.chanceStep)}">`, rst('events.chanceStep'))}
        </div>
        <b>📤 Outreach &amp; contacts</b>
        <div class="phx-grid2">
          ${fld(pfx, 'outreach.perTurn', 'Outreach per turn (max)', `<input class="text_pole" type="number" min="1" max="5" data-s="outreach.perTurn" value="${esc(ou.perTurn)}">`, rst('outreach.perTurn'))}
          ${fld(pfx, 'outreach.tokens', 'Token limit per outreach', `<input class="text_pole" type="number" min="200" max="4000" step="100" data-s="outreach.tokens" value="${esc(ou.tokens)}">`, rst('outreach.tokens'))}
          ${fld(pfx, 'outreach.mode', 'Ask first?', `<select class="text_pole" data-s="outreach.mode">${opt('surprise', ou.mode, 'No, send silently')}${opt('approve', ou.mode, 'Yes, ask before each one')}</select>`, rst('outreach.mode'))}
          ${fld(pfx, 'outreach.contactsCount', 'Contact generator: default count', `<input class="text_pole" type="number" min="1" max="15" data-s="outreach.contactsCount" value="${esc(ou.contactsCount)}">`, rst('outreach.contactsCount'))}
          ${fld(pfx, 'outreach.fillMessages', 'AI fill: story messages to read', `<input class="text_pole" type="number" min="0" max="200" data-s="outreach.fillMessages" value="${esc(ou.fillMessages)}">`, rst('outreach.fillMessages'))}
        </div>
        <b>⚡ Rules</b>
        <div class="phx-grid2">
          ${fld(pfx, 'rules.perTurn', 'Rules per turn (max)', `<input class="text_pole" type="number" min="1" max="5" data-s="rules.perTurn" value="${esc(rl.perTurn)}">`, rst('rules.perTurn'))}
          ${fld(pfx, 'rules.tokens', 'Token limit per rule', `<input class="text_pole" type="number" min="200" max="4000" step="100" data-s="rules.tokens" value="${esc(rl.tokens)}">`, rst('rules.tokens'))}
          ${fld(pfx, 'rules.mode', 'Ask first?', `<select class="text_pole" data-s="rules.mode">${opt('surprise', rl.mode, 'No, run silently')}${opt('approve', rl.mode, 'Yes, ask before each one')}</select>`, rst('rules.mode'))}
        </div>
      `, { changed: countChanged(s, D, limPaths), openMap, simple })}
    </div>`;
}

export function memoriesSettingsHtml(s, api, { simple = false, openMap = null, hasChat = true, idSuffix = '' } = {}) {
    const D = defsOf(api); const pfx = 'phx-s' + idSuffix; const mm = s.memories || {};
    return `<div data-settings-pane="memories" class="phx-sec">
      <small>Every N messages, characters and NPCs with Memories switched on get biased lorebook entries for what they perceived in scenes they attended (even without a phone). Entries go into this chat’s lorebook.</small>
      <div class="phx-grid2" style="margin-top:6px">
        ${chk(`<input type="checkbox" data-s="memories.enabled" ${mm.enabled ? 'checked' : ''}>`, 'Write character memories', rst('memories.enabled'))}
        ${chk(`<input type="checkbox" data-s="memories.approve" ${mm.approve ? 'checked' : ''}>`, 'Ask me first (review in inbox)', rst('memories.approve'))}
        ${fld(pfx, 'memories.every', 'Every N messages', `<input class="text_pole" type="number" min="1" max="200" data-s="memories.every" value="${esc(mm.every ?? 6)}">`, rst('memories.every'))}
        ${chk(`<input type="checkbox" data-s="memories.perChar" ${mm.perChar ? 'checked' : ''}>`, 'One isolated call per character', `${tip('Prevents cross-leaking inner worlds and phone views between characters.', { cost: '1 call per present character' })} ${rst('memories.perChar')}`)}
      </div>
      ${advGroup('mem-adv', 'Advanced memory window & timestamps', `
        <div class="phx-grid2">
          ${fld(pfx, 'memories.maxMessages', 'Look back at most (messages)', `<input class="text_pole" type="number" min="2" max="60" data-s="memories.maxMessages" value="${esc(mm.maxMessages ?? 16)}">`, rst('memories.maxMessages'))}
          ${fld(pfx, 'memories.timeFormat', 'Title time format', `<select class="text_pole" data-s="memories.timeFormat">${opt('24', mm.timeFormat || '24', '24-hour (21:30)')}${opt('12', mm.timeFormat || '24', '12-hour (9:30 PM)')}</select>`, rst('memories.timeFormat'))}
        </div>
      `, { changed: countChanged(s, D, ['memories.maxMessages', 'memories.timeFormat']), openMap, simple })}
      <div class="phx-row" style="margin-top:6px"><button type="button" class="menu_button phx-mini" data-ui="memrun" data-est-title="memories" ${hasChat ? `title="${esc(estTitle(api, 'memories'))}"` : 'disabled title="Open a chat first"'}>▶ Write memories now</button>${estBadge(api, 'memories', { liveKey: 'memories' })}<small data-memwho class="phx-dim"></small></div>
    </div>`;
}

export function namesSecretsHtml(s) {
    const nm = s.names || {}; const wb = s.web || {};
    return `<div data-settings-pane="names" class="phx-sec">
      <b>Global secret-name &amp; spoiler policy</b>
      <small class="phx-dim" style="display:block">Applies across all characters in the active settings scope (All chats or This chat only).</small>
      ${chk(`<input type="checkbox" data-s="names.tellReal" ${nm.tellReal === true ? 'checked' : ''}>`, 'Tell AIs exact secret real names to avoid', `${tip('Off (recommended) keeps real names out of prompts. Turn on only if a card or lorebook already prints the real name and the model keeps using it.')} ${rst('names.tellReal')}`)}
      ${chk(`<input type="checkbox" data-s="names.leakToast" ${nm.leakToast !== false ? 'checked' : ''}>`, 'Warn with a toast if a secret name or mystery identity slips', rst('names.leakToast'))}
      ${chk(`<input type="checkbox" data-s="web.secrets" ${wb.secrets !== false ? 'checked' : ''}>`, 'Inject safe secret guidance for scene characters', rst('web.secrets'))}
      ${chk(`<input type="checkbox" data-s="web.rawSecrets" ${wb.rawSecrets ? 'checked' : ''}>`, 'Send raw secrets &amp; mystery truths to prompts (higher leak risk)', `${tip('Off (recommended): prompts receive only compiled non-spoiler safe briefs, never raw secrets, mystery truths, or locked-thread premises.')} ${rst('web.rawSecrets')}`)}
    </div>`;
}

export function npcAdvHtml(s, api, { simple = false, openMap = null, hasChat = true, idSuffix = '' } = {}) {
    const D = defsOf(api); const pfx = 'phx-npc' + idSuffix;
    const ns = api && typeof api.npcSettings === 'function' ? api.npcSettings() : Object.assign({}, NPC_DEFAULTS, s.npcs || {});
    return `<div data-settings-pane="npcs">${advGroup('npcs-adv', 'Advanced NPC thresholds', `
      <div class="phx-grid2">
        ${fld(pfx, 'npcs.promoteAfter', 'Suggest promoting after N replies', `<input class="text_pole" type="number" min="1" max="100" data-s="npcs.promoteAfter" value="${esc(ns.promoteAfter ?? 5)}">`, rst('npcs.promoteAfter'))}
        ${fld(pfx, 'npcs.offscreenMax', 'Daily off-screen summary max people', `<input class="text_pole" type="number" min="0" max="12" data-s="npcs.offscreenMax" value="${esc(ns.offscreenMax ?? 3)}">`, rst('npcs.offscreenMax'))}
      </div>
      <div class="phx-row"><button type="button" class="menu_button phx-mini" data-jump="${hasChat ? 'plot:offscreen' : 'settings:api:auto-offscreen'}">🌒 Open Off-screen life settings</button></div>
    `, { changed: countChanged(s, D, ['npcs.promoteAfter', 'npcs.offscreenMax']), openMap, simple })}</div>`;
}

export function appsSettingsHtml(s, api, { simple = false, openMap = null, hasChat = true, idSuffix = '', includeAppTokens = true } = {}) {
    const D = defsOf(api); const pfx = 'phx-app' + idSuffix;
    const apps = (s && s.apps) || {};
    const lim = Object.assign({}, DEFAULT_APP_LIMITS, apps.limits || {});
    const flags = Array.isArray(apps.allowedFlags) ? apps.allowedFlags.join(', ') : '';
    const B = APP_LIMIT_BOUNDS;
    const buildBox = includeAppTokens ? advGroup('apps-settings', '⚙ App build & AI settings', `
      <div class="phx-grid2">
        ${fld(pfx, 'ai.appTokens', 'Max tokens for building apps', `<input class="text_pole" type="number" min="1000" max="200000" step="1000" data-s="ai.appTokens" value="${esc((s.ai || {}).appTokens ?? 8000)}">`, `${tip('Output token ceiling for initial custom app builds and full rewrites. Surgical edits use the separate app-edit cap in Cost Center.', { cost: 'Up to 4 calls (1 + up to 3 continuations)' })} ${rst('ai.appTokens')}`)}
      </div>
      <div class="phx-row">
        <button type="button" class="menu_button phx-mini" data-jump="settings:costs:routing">🔀 Coding tier &amp; routing</button>
        <button type="button" class="menu_button phx-mini" data-jump="settings:costs:caps">🎚 Calls &amp; Caps</button>
        ${hasChat ? '<button type="button" class="menu_button phx-mini" data-jump="plot:feeds">📰 Shared feed schedules</button>' : ''}
      </div>
    `, { changed: countChanged(s, D, ['ai.appTokens']), openMap, simple }) : '';
    const limitsBox = advGroup('apps-limits', '🛡 Default custom-app AI & sandbox limits', `
      <small class="phx-dim">Default quotas and rate limits for interactive custom apps using the sandboxed <code>PHX.*</code> bridge. Individual apps can override these in the Apps tab. Mutating, recurring, and AI capabilities default to Ask or Off.</small>
      <div class="phx-grid2">
        ${fld(pfx, 'apps.limits.maxTokensPerCall', 'Max tokens per AI call', `<input class="text_pole" type="number" min="${B.maxTokensPerCall[0]}" max="${B.maxTokensPerCall[1]}" step="50" data-s="apps.limits.maxTokensPerCall" value="${esc(lim.maxTokensPerCall)}">`, `${tip('Default output token cap for PHX.ai.ask and PHX.reply.', { cost: `${B.maxTokensPerCall[0]}–${B.maxTokensPerCall[1]} tok` })} ${rst('apps.limits.maxTokensPerCall')}`)}
        ${fld(pfx, 'apps.limits.maxPromptChars', 'Max prompt chars', `<input class="text_pole" type="number" min="${B.maxPromptChars[0]}" max="${B.maxPromptChars[1]}" step="100" data-s="apps.limits.maxPromptChars" value="${esc(lim.maxPromptChars)}">`, `${tip('Maximum prompt length accepted from an in-app AI call.')} ${rst('apps.limits.maxPromptChars')}`)}
        ${fld(pfx, 'apps.limits.maxCallsPerTurn', 'Max AI calls per turn', `<input class="text_pole" type="number" min="${B.maxCallsPerTurn[0]}" max="${B.maxCallsPerTurn[1]}" step="1" data-s="apps.limits.maxCallsPerTurn" value="${esc(lim.maxCallsPerTurn)}">`, `${tip('Maximum runtime AI calls per custom app per chat turn (0 blocks runtime AI calls).')} ${rst('apps.limits.maxCallsPerTurn')}`)}
        ${fld(pfx, 'apps.limits.cooldownSec', 'AI cooldown (seconds)', `<input class="text_pole" type="number" min="${B.cooldownSec[0]}" max="${B.cooldownSec[1]}" step="1" data-s="apps.limits.cooldownSec" value="${esc(lim.cooldownSec)}">`, `${tip('Minimum pause between runtime AI calls from the same custom app.')} ${rst('apps.limits.cooldownSec')}`)}
        ${fld(pfx, 'apps.limits.maxAutomations', 'Max automations per app', `<input class="text_pole" type="number" min="${B.maxAutomations[0]}" max="${B.maxAutomations[1]}" step="1" data-s="apps.limits.maxAutomations" value="${esc(lim.maxAutomations)}">`, `${tip('Maximum events and IF/THEN rules one custom app may own at once.')} ${rst('apps.limits.maxAutomations')}`)}
        ${fld(pfx, 'apps.limits.maxSubscriptions', 'Max subscriptions per app', `<input class="text_pole" type="number" min="${B.maxSubscriptions[0]}" max="${B.maxSubscriptions[1]}" step="1" data-s="apps.limits.maxSubscriptions" value="${esc(lim.maxSubscriptions)}">`, `${tip('Maximum recurring newsletters or mailing-list cadences per custom app.')} ${rst('apps.limits.maxSubscriptions')}`)}
        ${B.maxBookings ? fld(pfx, 'apps.limits.maxBookings', 'Max bookings per app', `<input class="text_pole" type="number" min="${B.maxBookings[0]}" max="${B.maxBookings[1]}" step="1" data-s="apps.limits.maxBookings" value="${esc(lim.maxBookings)}">`, `${tip('Maximum active scheduled bookings owned by one custom app (0 blocks).')} ${rst('apps.limits.maxBookings')}`) : ''}
        ${fld(pfx, 'apps.limits.maxNotifyPerMin', 'Max notifications / min', `<input class="text_pole" type="number" min="${B.maxNotifyPerMin[0]}" max="${B.maxNotifyPerMin[1]}" step="1" data-s="apps.limits.maxNotifyPerMin" value="${esc(lim.maxNotifyPerMin)}">`, `${tip('Rate limit on plain-text PHX.notify calls per custom app.')} ${rst('apps.limits.maxNotifyPerMin')}`)}
        ${fld(pfx, 'apps.limits.maxLoreEntries', 'Max lore entries per app', `<input class="text_pole" type="number" min="${B.maxLoreEntries[0]}" max="${B.maxLoreEntries[1]}" step="1" data-s="apps.limits.maxLoreEntries" value="${esc(lim.maxLoreEntries)}">`, `${tip('Maximum Lore Inbox drafts owned by one custom app.')} ${rst('apps.limits.maxLoreEntries')}`)}
      </div>
      ${chk(`<input type="checkbox" data-s="apps.limits.requireUserGesture" ${lim.requireUserGesture !== false ? 'checked' : ''}>`, 'Require a recent click/tap before in-app AI calls', `${tip('Blocks silent onload or timer-driven AI loops inside custom apps.')} ${rst('apps.limits.requireUserGesture')}`)}
      ${fld(pfx, 'apps.allowedFlags', 'Allowed shared story flags <small>(comma-separated)</small>', `<input class="text_pole" data-s="apps.allowedFlags" data-s-list="flags" value="${esc(flags)}" placeholder="e.g. festival_open, guild_member">`, `${tip('Apps always get isolated app:<appId>:* flags. Only list extra story flags every custom app may access; app: and fired: prefixes are rejected.')} ${rst('apps.allowedFlags')}`)}
    `, { changed: countChanged(s, D, APP_LIMIT_PATHS), openMap, simple });
    return `<div data-settings-pane="apps" style="margin-bottom:6px">${buildBox}${limitsBox}</div>`;
}

export function picturesSettingsHtml(s, api, { simple = false, openMap = null, hasChat = true, idSuffix = '' } = {}) {
    const D = defsOf(api); const pfx = 'phx-s' + idSuffix; const im = s.images || {}; const uses = im.uses || {}; const vi = s.vision || {}; const ph = s.photos || {};
    const imgPaths = ['images.enabled', 'images.backend', 'images.approval', 'images.customUrl', 'images.customModel', 'images.customKey', 'images.size', 'images.perTurn', 'images.perDay', 'images.promptMode', 'images.style', 'images.negative', 'images.queue', ...IMAGE_USES.map(([v]) => `images.uses.${v}`)];
    const visPaths = ['vision.enabled', 'vision.source', 'vision.profileId', 'vision.customUrl', 'vision.customModel', 'vision.customKey'];
    const phPaths = ['photos.offerToAI', 'photos.maxOffered', 'photos.autoScan', 'photos.scope', 'photos.eventScope', 'photos.rollLibrary', 'imgBase', 'paths'];
    const cb = normalizeCallbackSettings(ph.callbacks);
    const m = (hasChat && api && api.state && api.state.memory) ? api.state.memory.mem : null;
    const cbHasChat = !!(hasChat && m);
    const cbSenders = cbHasChat ? cbSenderOptions(m, s) : [];
    return `<div data-settings-pane="pictures" style="margin-bottom:8px">
      ${advGroup('pic-gen', '🎨 Picture generation settings', `
        <small>Uses SillyTavern’s Image Generation extension or an OpenAI-compatible image endpoint. Off by default.</small>
        ${chk(`<input type="checkbox" data-s="images.enabled" ${im.enabled ? 'checked' : ''}>`, 'Generate pictures', rst('images.enabled'))}
        <div class="phx-grid2">
          ${fld(pfx, 'images.backend', 'Generator', `<select class="text_pole" data-s="images.backend">${IMAGE_BACKENDS.map(([v, l]) => opt(v, im.backend, l)).join('')}</select>`, rst('images.backend'))}
          ${fld(pfx, 'images.approval', 'Before generating', `<select class="text_pole" data-s="images.approval">${IMAGE_APPROVAL.map(([v, l]) => opt(v, im.approval, l)).join('')}</select>`, rst('images.approval'))}
          <label>Image endpoint URL (custom) <input class="text_pole" data-s="images.customUrl" placeholder="https://api.openai.com/v1" value="${esc(im.customUrl || '')}"></label>
          <label>Image model (custom) <input class="text_pole" data-s="images.customModel" placeholder="e.g. gpt-image-1" value="${esc(im.customModel || '')}"></label>
          <label>Image API key (custom) <input class="text_pole" type="password" autocomplete="off" data-s="images.customKey" value="${esc(im.customKey || '')}"></label>
          ${fld(pfx, 'images.size', 'Size (custom)', `<input class="text_pole" data-s="images.size" value="${esc(im.size || '')}">`, rst('images.size'))}
          ${fld(pfx, 'images.perTurn', 'Pictures per turn (max)', `<input class="text_pole" type="number" min="0" max="10" data-s="images.perTurn" value="${esc(im.perTurn ?? 1)}">`, rst('images.perTurn'))}
          ${fld(pfx, 'images.perDay', 'Pictures per story day (0 = no cap)', `<input class="text_pole" type="number" min="0" max="50" data-s="images.perDay" value="${esc(im.perDay ?? 0)}">`, rst('images.perDay'))}
          ${fld(pfx, 'images.promptMode', 'Prompts written by', `<select class="text_pole" data-s="images.promptMode">${opt('ai', im.promptMode, 'The phone AI (uses looks + story)')}${opt('template', im.promptMode, 'A template (style + photo id + look)')}</select>`, rst('images.promptMode'))}
        </div>
        ${fld(pfx, 'images.style', 'Style (added to every prompt)', `<input class="text_pole" data-s="images.style" value="${esc(im.style || '')}">`, `<button type="button" class="menu_button phx-mini" data-ui="imgstyle" ${hasChat ? '' : 'disabled title="Open a chat first"'}>✨ Suggest image style</button> ${rst('images.style')}`)}
        ${chk(`<input type="checkbox" data-s="images.autoMissing" ${im.autoMissing ? 'checked' : ''}>`, 'Make pictures for photo tags that have none ([SOCIAL:id], [EMOJI:id]) after each message', rst('images.autoMissing'))}
        ${fld(pfx, 'images.autoMissingMax', 'Missing pictures per message (max)', `<input class="text_pole" type="number" min="1" max="6" data-s="images.autoMissingMax" value="${esc(im.autoMissingMax ?? 2)}">`, rst('images.autoMissingMax'))}
        ${fld(pfx, 'images.negative', 'Negative prompt', `<input class="text_pole" data-s="images.negative" value="${esc(im.negative || '')}">`, rst('images.negative'))}
        <span class="phx-chips">${IMAGE_USES.map(([v, l]) => `<label class="checkbox_label"><input type="checkbox" data-s="images.uses.${esc(v)}" ${uses[v] ? 'checked' : ''}>${esc(l)}</label>`).join('')}</span>
        ${chk(`<input type="checkbox" data-s="images.queue" ${im.queue ? 'checked' : ''}>`, 'Also add each new photo to the Story Queue', rst('images.queue'))}
      `, { changed: countChanged(s, D, imgPaths), openMap, simple: false })}
      ${advGroup('pic-vision', '👁 Read pictures (vision for naming)', `
        <small>When on, ✨ Name with AI sends a small copy of each picture to a vision-capable model.</small>
        ${chk(`<input type="checkbox" data-s="vision.enabled" ${vi.enabled ? 'checked' : ''}>`, 'Images in AI calls (read pictures to name them)', `${tip('Reads image pixels instead of guessing from file names.', { cost: '1 vision call per picture' })} ${rst('vision.enabled')}`)}
        <div class="phx-grid2">
          ${fld(pfx, 'vision.source', 'Picture reader', `<select class="text_pole" data-s="vision.source">${opt('custom', vi.source, 'Custom OpenAI-compatible endpoint')}${opt('profile', vi.source, 'Connection profile')}${opt('st', vi.source, 'SillyTavern Image Captioning (Multimodal)')}</select>`, rst('vision.source'))}
          <div class="phx-vsrc phx-vsrc-profile"><label>Connection profile <select id="${esc('phx_vprofile' + idSuffix)}" class="text_pole" data-profile-sel="vision"></select></label></div>
          <label class="phx-vsrc phx-vsrc-custom">Endpoint URL <input class="text_pole" data-s="vision.customUrl" placeholder="${esc((s.ai && s.ai.customUrl) || 'https://api.openai.com/v1')} (blank = phone AI’s)" value="${esc(vi.customUrl || '')}"></label>
          <label class="phx-vsrc phx-vsrc-custom">Model <input class="text_pole" data-s="vision.customModel" placeholder="e.g. gpt-4o-mini" value="${esc(vi.customModel || '')}"></label>
          <label class="phx-vsrc phx-vsrc-custom">API key <input class="text_pole" type="password" autocomplete="off" data-s="vision.customKey" value="${esc(vi.customKey || '')}"></label>
        </div>
        <div class="phx-row"><span class="phx-vstat"></span><button type="button" class="menu_button phx-mini" data-ui="vtest">Test</button></div>
      `, { changed: countChanged(s, D, visPaths), openMap, simple: false })}
      ${advGroup('pic-paths', '📁 Photo scope, AI offer & fallback paths', `
        <div class="phx-grid2">
          ${chk(`<input type="checkbox" data-s="photos.offerToAI" ${ph.offerToAI ? 'checked' : ''}>`, 'Offer existing photos to phone AI', rst('photos.offerToAI'))}
          ${chk(`<input type="checkbox" data-s="photos.autoScan" ${ph.autoScan !== false ? 'checked' : ''}>`, 'Auto-scan pictures on chat open', rst('photos.autoScan'))}
          ${chk(`<input type="checkbox" data-s="photos.rollLibrary" ${ph.rollLibrary !== false ? 'checked' : ''}>`, 'Photos app shows saved pictures', rst('photos.rollLibrary'))}
          ${fld(pfx, 'photos.maxOffered', 'Max photos offered to AI', `<input class="text_pole" type="number" min="0" max="100" data-s="photos.maxOffered" value="${esc(ph.maxOffered ?? 15)}">`, `${tip('Caps how many existing photos are listed per phone AI call.', { cost: 'Lower = fewer input tokens' })} ${rst('photos.maxOffered')}`)}
          ${fld(pfx, 'photos.scope', 'New camera-roll photo scope', `<select class="text_pole" data-s="photos.scope">${opt('chat', ph.scope, 'This chat only')}${opt('story', ph.scope, 'Library (every chat)')}</select>`, rst('photos.scope'))}
          ${fld(pfx, 'photos.eventScope', 'New event photo scope', `<select class="text_pole" data-s="photos.eventScope">${opt('chat', ph.eventScope, 'This chat only')}${opt('story', ph.eventScope, 'Library (every chat)')}</select>`, rst('photos.eventScope'))}
        </div>
        <small class="phx-dim">Blank base = <code>user/images/</code>. Fallback paths below are only checked after <code>PhoneSim_chat_&lt;id&gt;/</code> and <code>PhoneSim_library/</code>.</small>
        <div class="phx-row"><button type="button" class="menu_button phx-mini" data-ui="resetpaths">↺ Reset paths to standard layout</button></div>
        ${fld(pfx, 'imgBase', 'Image base URL', `<input class="text_pole" data-s="imgBase" placeholder="(auto)" value="${esc(s.imgBase || '')}">`, rst('imgBase'))}
        <div class="phx-grid2">${Object.entries(s.paths || {}).map(([k, v]) => `<label>${esc(k)} <input class="text_pole" data-path="${esc(k)}" value="${esc(v)}"></label>`).join('')}</div>
      `, { changed: countChanged(s, D, phPaths), openMap, simple })}
      ${advGroup('pic-callbacks', '↩ Photo-bank callbacks (throwbacks)', `
        <small class="phx-dim">Occasionally nudges the phone AI to reuse eligible saved or shared photos via <code>[CALLBACK:…]</code> with <b>0 extra AI calls</b> (0 tokens when the roll misses; never triggers image generation). Respects <code>Offer existing photos to phone AI</code>, share gates, <code>never</code> lists, and spoiler boundaries.</small>
        <div class="phx-grid2" style="margin-top:6px">
          ${chk(`<input type="checkbox" data-s="photos.callbacks.enabled" ${cb.enabled ? 'checked' : ''}>`, 'Enable photo-bank callbacks', `${tip('Rolls for optional throwback photo nudges in group chats, DMs, outreach, off-screen life, and Social feeds. Requires Offer existing photos to phone AI.', { cost: '0 extra AI calls; 0 tokens on miss' })} ${rst('photos.callbacks.enabled')}`, { cls: 'phx-span2' })}
          ${fld(pfx, 'photos.callbacks.groupChance', 'Group chat chance <small>(0–1)</small>', `<input class="text_pole" type="number" min="0" max="1" step="0.05" data-s="photos.callbacks.groupChance" value="${esc(cb.groupChance)}">`, `${tip('Probability (0 to 1) of offering callback candidates on a group-chat call.', { example: '0.25 = 25%' })} ${rst('photos.callbacks.groupChance')}`)}
          ${fld(pfx, 'photos.callbacks.dmChance', 'DM / outreach chance <small>(0–1)</small>', `<input class="text_pole" type="number" min="0" max="1" step="0.05" data-s="photos.callbacks.dmChance" value="${esc(cb.dmChance)}">`, `${tip('Probability (0 to 1) of offering callback candidates on a DM or outreach call.', { example: '0.15 = 15%' })} ${rst('photos.callbacks.dmChance')}`)}
          ${fld(pfx, 'photos.callbacks.socialChance', 'Social feed chance <small>(0–1)</small>', `<input class="text_pole" type="number" min="0" max="1" step="0.05" data-s="photos.callbacks.socialChance" value="${esc(cb.socialChance)}">`, `${tip('Probability (0 to 1) of offering public-only callback photos when refreshing Social.', { example: '0.3 = 30%' })} ${rst('photos.callbacks.socialChance')}`)}
          ${fld(pfx, 'photos.callbacks.cooldownTurns', 'Cooldown (turns, 0–50)', `<input class="text_pole" type="number" min="0" max="50" step="1" data-s="photos.callbacks.cooldownTurns" value="${esc(cb.cooldownTurns)}">`, `${tip('Minimum turns before the same photo or surface is offered again. Recorded only when a callback is actually emitted.')} ${rst('photos.callbacks.cooldownTurns')}`)}
          ${fld(pfx, 'photos.callbacks.maxPicks', 'Max candidates offered <small>(1–3)</small>', `<input class="text_pole" type="number" min="1" max="3" step="1" data-s="photos.callbacks.maxPicks" value="${esc(cb.maxPicks)}">`, `${tip('How many compact candidate lines to inject when a roll hits (1 to 3).', { cost: '1–3 short lines on hit' })} ${rst('photos.callbacks.maxPicks')}`)}
          ${fld(pfx, 'photos.callbacks.minAgeTurns', 'Min photo age (turns, 0–50)', `<input class="text_pole" type="number" min="0" max="50" step="1" data-s="photos.callbacks.minAgeTurns" value="${esc(cb.minAgeTurns)}">`, `${tip('Skip photos sent more recently than this many turns ago so throwbacks feel earned.')} ${rst('photos.callbacks.minAgeTurns')}`)}
          ${chk(`<input type="checkbox" data-s="photos.callbacks.includeShared" ${cb.includeShared ? 'checked' : ''}>`, 'Include photos shared with sender', `${tip('Lets characters call back photos they hold or received in past visible chats, not only photos they own.')} ${rst('photos.callbacks.includeShared')}`)}
          ${chk(`<input type="checkbox" data-s="photos.callbacks.includeMemes" ${cb.includeMemes ? 'checked' : ''}>`, 'Include memes &amp; reactions', `${tip('Allows meme and reaction images from the photo bank alongside regular photos.')} ${rst('photos.callbacks.includeMemes')}`)}
          ${chk(`<input type="checkbox" data-s="photos.callbacks.allowUnusedBank" ${cb.allowUnusedBank ? 'checked' : ''}>`, 'Allow unused bank photos', `${tip('Includes eligible saved bank photos that have not yet appeared in a chat thread.')} ${rst('photos.callbacks.allowUnusedBank')}`)}
          ${chk(`<input type="checkbox" data-s="photos.callbacks.badge" ${cb.badge ? 'checked' : ''}>`, 'Show “↩ Throwback” badge', `${tip('Displays a subtle throwback chip (with optional original stamp) on rendered callback photos and Social posts.')} ${rst('photos.callbacks.badge')}`)}
        </div>
        <div class="phx-cb-box" data-cb-preview-box>
          <div class="phx-row">
            ${fld(pfx, 'cb-preview-sender', 'Sender', `<select class="text_pole" data-cb-sender="1"${cbHasChat ? '' : ' disabled'}>${cbHasChat ? `<option value="">(all eligible)</option>${cbSenders.map(([id, lbl]) => opt(id, '', lbl)).join('')}` : '<option value="">(open a chat)</option>'}</select>`)}
            ${fld(pfx, 'cb-preview-mode', 'Mode', `<select class="text_pole" data-cb-mode="1"${cbHasChat ? '' : ' disabled'}>${opt('group', 'group', 'Group chat')}${opt('dm', 'group', 'DM')}${opt('social', 'group', 'Social (public)')}</select>`)}
            ${fld(pfx, 'cb-preview-recipient', 'DM recipient <small>(DM mode)</small>', `<select class="text_pole" data-cb-recipient="1"${cbHasChat ? '' : ' disabled'}>${cbHasChat ? `<option value="">(none / unspecified)</option>${cbSenders.map(([id, lbl]) => opt(id, '', lbl)).join('')}` : '<option value="">(open a chat)</option>'}</select>`)}
            <button type="button" class="menu_button phx-mini" data-ui="cbpreview"${cbHasChat ? '' : ' disabled title="Open a chat first"'}>🔍 Preview candidates</button>
          </div>
          <small class="phx-dim">${cbHasChat ? '0 AI calls · read-only preview (ignores surface cooldown and never records usage or mutates memory).' : 'Open a chat to preview eligible photo-bank callback candidates (0 AI calls).'}</small>
          <div class="phx-cb-preview" data-cb-preview-out role="status" aria-live="polite" hidden></div>
        </div>
      `, { changed: countChanged(s, D, PHOTO_CB_PATHS), openMap, simple: false })}
    </div>`;
}

/* ------------------------------------------------------------------ sync & binding */
export function showSrcIn(wrap, api) {
    if (!wrap || !api || typeof wrap.querySelectorAll !== 'function') return;
    const s = api.S();
    const aiSrc = (s.ai && s.ai.source) || 'main';
    const vSrc = (s.vision && s.vision.source) || 'custom';
    wrap.querySelectorAll('.phx-src').forEach(el => { el.style.display = el.classList.contains('phx-src-' + aiSrc) ? '' : 'none'; });
    wrap.querySelectorAll('.phx-vsrc').forEach(el => { el.style.display = el.classList.contains('phx-vsrc-' + vSrc) ? '' : 'none'; });
    wrap.querySelectorAll('.phx-vstat').forEach(st => {
        if (typeof api.visionStatus !== 'function') return;
        const v = api.visionStatus(s);
        st.textContent = v.text;
        if (st.classList) { st.classList.toggle('phx-ok', v.ok === true); st.classList.toggle('phx-warn', v.ok === false); }
    });
}

export function markOverridesIn(wrap, api) {
    if (!wrap || !api || typeof wrap.querySelectorAll !== 'function') return;
    const hasChat = !!(api.state && api.state.memory && api.state.memory.mem);
    if (!hasChat && api.state.settingsScope === 'chat') api.state.settingsScope = 'global';
    const scope = api.state.settingsScope || 'global';
    const doc = wrap.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const markOne = (el, key) => {
        if (!el || !key) return;
        const fldBox = typeof el.closest === 'function' ? el.closest('.phx-fld') : null;
        const chkBox = typeof el.closest === 'function' ? el.closest('.phx-chk') : null;
        const lbl = typeof el.closest === 'function' ? el.closest('label') : null;
        const host = (fldBox && typeof fldBox.querySelector === 'function' && fldBox.querySelector('.phx-fld-head'))
            || chkBox || lbl || el.parentNode;
        if (!host || !host.children) return;
        const dot = Array.from(host.children).find(ch => ch.classList && ch.classList.contains('phx-ovdot') && ch.dataset && ch.dataset.ovclear === key);
        const on = hasChat && !isOnboardingKey(key) && typeof api.isOverridden === 'function' && api.isOverridden(key);
        if (on && !dot && doc && typeof doc.createElement === 'function' && typeof host.insertBefore === 'function') {
            const d = doc.createElement('span');
            d.className = 'phx-ovdot'; d.dataset.ovclear = key;
            d.title = 'Set for this chat only. Click to use the all-chats value.';
            d.textContent = '●';
            host.insertBefore(d, host === el.parentNode && !lbl ? el : (host.firstChild || null));
        }
        if (!on && dot && typeof dot.remove === 'function') dot.remove();
    };
    wrap.querySelectorAll('[data-s]').forEach(el => markOne(el, el.dataset && el.dataset.s));
    wrap.querySelectorAll('#phx_profile').forEach(el => markOne(el, 'ai.profileId'));
    wrap.querySelectorAll('#phx_vprofile').forEach(el => markOne(el, 'vision.profileId'));
    wrap.querySelectorAll('[data-profile-sel]').forEach(el => { const p = profilePathOf(el.dataset && el.dataset.profileSel); if (p) markOne(el, p); });
    wrap.querySelectorAll('[data-cc-set]').forEach(el => markOne(el, el.dataset && el.dataset.ccSet));
    wrap.querySelectorAll('[data-cc-temp]').forEach(el => markOne(el, el.dataset && el.dataset.ccTemp));
    wrap.querySelectorAll('[data-cc-optprice]').forEach(el => markOne(el, el.dataset && el.dataset.ccOptprice));
    wrap.querySelectorAll('[data-cc-optint]').forEach(el => markOne(el, el.dataset && el.dataset.ccOptint));
    wrap.querySelectorAll('[data-cc-tier]').forEach(el => { if (el.dataset && el.dataset.ccTier) markOne(el, 'ai.tierByKind.' + el.dataset.ccTier); });
    wrap.querySelectorAll('[data-coding-src]').forEach(el => markOne(el, 'ai.tiers.coding.source'));
    wrap.querySelectorAll('[data-coding-prof]').forEach(el => markOne(el, 'ai.tiers.coding.profileId'));
    wrap.querySelectorAll('[data-path]').forEach(el => { if (el.dataset && el.dataset.path) markOne(el, 'paths.' + el.dataset.path); });
    wrap.querySelectorAll('[data-ui="actions"]').forEach(el => markOne(el, 'actions'));
    wrap.querySelectorAll('[data-lib]').forEach(el => markOne(el, 'library'));
    wrap.querySelectorAll('[data-libjson]').forEach(el => markOne(el, 'customLibrary'));
    const n = hasChat && typeof api.overrideCount === 'function' ? api.overrideCount() : 0;
    wrap.querySelectorAll('[data-ovcount]').forEach(c => { c.textContent = n ? `${n} override${n === 1 ? '' : 's'}` : ''; });
    wrap.querySelectorAll('[data-ui="ovclear"]').forEach(b => { b.disabled = !hasChat || !n; });
    wrap.querySelectorAll('input[name="phx-scope"], input[name="phx-studio-scope"]').forEach(r => {
        r.checked = r.value === scope;
        if (r.value === 'chat') r.disabled = !hasChat;
    });
    wrap.querySelectorAll('[data-scope-btn]').forEach(b => {
        const v = b.dataset.scopeBtn;
        b.classList.toggle('is-on', v === scope);
        if (typeof b.setAttribute === 'function') b.setAttribute('aria-pressed', v === scope ? 'true' : 'false');
        if (v === 'chat') b.disabled = !hasChat;
    });
    if (wrap.classList) wrap.classList.toggle('is-chatscope', hasChat && scope === 'chat');
}

export function styleNoteIn(wrap, api) {
    if (!wrap || !api || typeof wrap.querySelectorAll !== 'function') return;
    const ae = typeof document !== 'undefined' ? document.activeElement : null;
    const el = wrap.querySelector('[data-styletier]');
    if (el && typeof api.styleInfo === 'function') {
        const i = api.styleInfo();
        Object.entries(STYLE_DIALS).forEach(([k, d]) => {
            const o = d.options.find(x => x[0] === i.style[k]);
            const sm = wrap.querySelector(`[data-stdesc="${k}"]`);
            if (sm) sm.textContent = o ? o[2] : '';
        });
        el.innerHTML = `<b>Cost tier: ${esc(i.tierLabel)}</b>` + (i.changes.length
            ? `<br><small>Recommended for this style: ${i.changes.map(c => `${esc(c.label)} ${esc(String(c.from))} → <b>${esc(String(c.to))}</b>`).join(' · ')}</small><div class="phx-row"><button type="button" class="menu_button phx-mini" data-ui="stylerec">Use the recommended settings (${esc(i.changes.length)})</button></div>`
            : '<br><small>Your settings already match this style.</small>');
    }
    const m = api.state && api.state.memory && api.state.memory.mem;
    const cur = (m && m.currentPov) || '';
    const ppl = Object.values((m && m.cast) || {}).filter(x => x && x.id && !x.pending && x.kind !== 'entity' && x.kind !== 'mystery' && x.hideFromMe !== true && !(x.mystery && x.mystery.hideFromMe === true));
    wrap.querySelectorAll('[data-ui="activePov"]').forEach(povSel => {
        if (ae === povSel) return;
        povSel.innerHTML = `<option value="">(auto)</option>${ppl.map(x => `<option value="${esc(x.id)}" ${x.id === cur ? 'selected' : ''}>${esc(x.name || x.id)}</option>`).join('')}`;
        povSel.value = ppl.some(x => x.id === cur) ? cur : '';
    });
    wrap.querySelectorAll('[data-ui="povLocked"]').forEach(chk => { chk.checked = !!(m && m.povLocked); });
}

const isBlankOpt = v => v === null || v === undefined || typeof v === 'boolean' || (typeof v === 'string' && v.trim() === '');

function refreshAdvBadgesIn(wrap, api, s) {
    if (!wrap || typeof wrap.querySelectorAll !== 'function') return;
    const D = defsOf(api);
    const tierDef = defaultTierConfig();
    wrap.querySelectorAll('details.phx-adv').forEach(det => {
        const pathSet = new Set();
        const ccSet = new Set();
        const optPrices = new Set();
        const optInts = new Set();
        det.querySelectorAll('[data-s]').forEach(el => { if (el.dataset && el.dataset.s) pathSet.add(el.dataset.s); });
        if (det.querySelector('[data-path]')) pathSet.add('paths');
        if (det.querySelector('[data-ui="actions"]')) pathSet.add('actions');
        det.querySelectorAll('[data-profile-sel]').forEach(el => { const p = profilePathOf(el.dataset && el.dataset.profileSel); if (p) pathSet.add(p); });
        det.querySelectorAll('[data-cc-set]').forEach(el => { if (el.dataset && el.dataset.ccSet && !pathSet.has(el.dataset.ccSet)) ccSet.add(el.dataset.ccSet); });
        det.querySelectorAll('[data-cc-optprice]').forEach(el => { if (el.dataset && el.dataset.ccOptprice) optPrices.add(el.dataset.ccOptprice); });
        det.querySelectorAll('[data-cc-optint]').forEach(el => { if (el.dataset && el.dataset.ccOptint) optInts.add(el.dataset.ccOptint); });
        if (!pathSet.size && !ccSet.size && !optPrices.size && !optInts.size) return;
        const phPaths = [];
        const otherPaths = [];
        for (const p of pathSet) {
            if (p.startsWith(POV_HANDOFF_PREFIX)) phPaths.push(p);
            else otherPaths.push(p);
        }
        let n = countChanged(s, D, otherPaths) + countPovHandoffChanged(s, api, phPaths);
        for (const p of ccSet) {
            const cur = getByPath(s, p);
            if (cur === undefined) continue;
            let def = getByPath(D, p);
            if (def === undefined) {
                const tm = /^ai\.tiers\.[^.]+\.([a-zA-Z0-9_]+)$/.exec(p);
                if (tm && hasOwn(tierDef, tm[1])) def = tierDef[tm[1]];
            }
            if (!valuesEqual(cur, def)) n++;
        }
        for (const p of optPrices) {
            const v = getByPath(s, p);
            if (!isBlankOpt(v) && Number.isFinite(Number(v)) && Number(v) >= 0) n++;
        }
        for (const p of optInts) {
            const v = getByPath(s, p);
            if (!isBlankOpt(v) && Number.isFinite(Number(v)) && Number(v) > 0) n++;
        }
        setAdvBadge(det, n);
    });
}

export function syncSettingsContainer(wrap, api) {
    if (!wrap || !api || typeof wrap.querySelectorAll !== 'function') return;
    const s = api.S();
    const ae = typeof document !== 'undefined' ? document.activeElement : null;
    let normCb = null;
    let normPh = null;
    const readNormPh = () => {
        if (!normPh) normPh = normalizePovHandoffSettings(s && s.narrator ? s.narrator.povHandoff : undefined);
        return normPh;
    };
    wrap.querySelectorAll('[data-s]').forEach(el => {
        const key = el.dataset.s;
        let v = getByPath(s, key);
        if (key === 'onboarding.newChatPrompt') {
            v = readRawOnboarding(api, s).newChatPrompt;
        } else if (key && key.startsWith('photos.callbacks.')) {
            if (!normCb) normCb = normalizeCallbackSettings(s && s.photos ? s.photos.callbacks : undefined);
            const ck = key.slice(17);
            if (hasOwn(normCb, ck)) v = normCb[ck];
        } else if (key && key.startsWith(POV_HANDOFF_PREFIX)) {
            const pk = key.slice(POV_HANDOFF_PREFIX.length);
            const np = readNormPh();
            if (hasOwn(np, pk)) v = np[pk];
            if (key === 'narrator.povHandoff.tier' && typeof el.querySelectorAll === 'function') {
                const labels = povTierLabels(s && s.narrator);
                el.querySelectorAll('option').forEach(op => {
                    const ov = typeof op.getAttribute === 'function' ? op.getAttribute('value') : op.value;
                    if (ov && hasOwn(labels, ov) && op.textContent !== labels[ov]) op.textContent = labels[ov];
                });
            }
        }
        if (el.type === 'checkbox') {
            el.checked = key === 'phoneLook.externalFonts' ? isExternalFontsEnabled(v)
                : key === 'weather.autoWeatherAlerts' ? v === true
                : !!v;
        } else if (ae !== el) {
            if (el.dataset.sList === 'flags' && Array.isArray(v)) el.value = v.join(', ');
            else if (key === 'phoneLook.popMode') el.value = POP_MODES.includes(v) ? v : (DEFAULT_PHONE_LOOK.popMode || 'float');
            else el.value = v ?? '';
        }
    });
    wrap.querySelectorAll('[data-path]').forEach(el => {
        if (ae !== el) el.value = (s.paths && Object.prototype.hasOwnProperty.call(s.paths, el.dataset.path) ? s.paths[el.dataset.path] : '') ?? '';
    });
    wrap.querySelectorAll('[data-ui="actions"]').forEach(el => {
        if (ae !== el) el.value = (s.actions || []).map(a => a.label + ' | ' + a.prompt).join('\n');
    });
    const aiPid = (s.ai && s.ai.profileId) || '';
    const vPid = (s.vision && s.vision.profileId) || '';
    wrap.querySelectorAll('#phx_profile').forEach(el => { if (ae !== el) el.value = aiPid; });
    wrap.querySelectorAll('#phx_vprofile').forEach(el => { if (ae !== el) el.value = vPid; });
    wrap.querySelectorAll('[data-profile-sel]').forEach(el => {
        const p = profilePathOf(el.dataset && el.dataset.profileSel);
        if (p && ae !== el) el.value = getByPath(s, p) || '';
    });
    wrap.querySelectorAll('[data-coding-src]').forEach(el => { if (ae !== el) el.value = getByPath(s, 'ai.tiers.coding.source') || 'inherit'; });
    wrap.querySelectorAll('[data-coding-prof]').forEach(el => { if (ae !== el) el.value = getByPath(s, 'ai.tiers.coding.profileId') || ''; });
    wrap.querySelectorAll('[data-cc-set]').forEach(el => {
        const ck = el.dataset.ccSet;
        let v = getByPath(s, ck);
        if (ck && ck.startsWith(POV_HANDOFF_PREFIX)) {
            const pk = ck.slice(POV_HANDOFF_PREFIX.length);
            const np = readNormPh();
            if (hasOwn(np, pk)) v = np[pk];
        }
        if (el.type === 'checkbox') el.checked = !!v;
        else if (ae !== el && v !== undefined) el.value = v ?? '';
    });
    wrap.querySelectorAll('[data-cc-temp]').forEach(el => {
        if (ae === el) return;
        const v = getByPath(s, el.dataset.ccTemp);
        el.value = (v === '' || v == null) ? '' : String(v);
    });
    wrap.querySelectorAll('[data-cc-optprice]').forEach(el => {
        if (ae === el) return;
        const v = getByPath(s, el.dataset.ccOptprice);
        el.value = isBlankOpt(v) ? '' : String(v);
    });
    wrap.querySelectorAll('[data-cc-optint]').forEach(el => {
        if (ae === el) return;
        const v = getByPath(s, el.dataset.ccOptint);
        el.value = (!isBlankOpt(v) && Number(v) > 0) ? String(Math.round(Number(v))) : '';
    });
    wrap.querySelectorAll('[data-cc-tier]').forEach(el => {
        if (ae === el || !el.dataset || !el.dataset.ccTier) return;
        el.value = resolveAiRoute(s, el.dataset.ccTier).tier;
    });
    wrap.querySelectorAll('[data-est]').forEach(el => {
        try { const e = api.estimateCall(el.dataset.est); if (e) { el.textContent = e.badge; el.title = estTitle(api, el.dataset.est); } } catch (x) { /* */ }
    });
    wrap.querySelectorAll('[data-est-title]').forEach(el => {
        const t = estTitle(api, el.dataset.estTitle); if (t) el.title = t;
    });
    wrap.querySelectorAll('[data-lib]').forEach(el => {
        if (ae !== el) el.value = s.library === 'custom' ? 'custom' : 'default';
    });
    const ix = inboxCountOf(api);
    wrap.querySelectorAll('[data-inbox-badge]').forEach(el => { el.textContent = ix ? String(ix) : ''; el.hidden = !ix; });
    const suPend = setupPendingOf(api);
    wrap.querySelectorAll('[data-setup-btn]').forEach(el => { el.hidden = !suPend; });
    syncNewChatButtons(wrap, hasChatOf(api));
    syncShortcutHints(wrap, api);
    refreshAdvBadgesIn(wrap, api, s);
    showSrcIn(wrap, api);
    markOverridesIn(wrap, api);
    styleNoteIn(wrap, api);
}

export function bindProfileDropdowns(wrap, api, { onSync = null } = {}) {
    if (!wrap || !api || typeof wrap.querySelectorAll !== 'function') return;
    const s = api.S();
    const doc = wrap.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const bindOne = (el, kind) => {
        const path = profilePathOf(kind);
        if (!el || !el.id || !path || el.dataset.cmBound) return;
        el.dataset.cmBound = '1';
        if (doc && typeof doc.getElementById === 'function') {
            const existing = doc.getElementById(el.id);
            if (existing && existing !== el) el.id = `${el.id}_${++_profSeq}`;
        }
        const cur = getByPath(s, path) || '';
        const emptyLabel = path.endsWith('.fallbackProfileId') ? '(none)' : '(pick a profile)';
        try {
            const svc = ctx().ConnectionManagerRequestService;
            if (!svc || typeof svc.handleDropdown !== 'function') throw new Error('no cm');
            svc.handleDropdown('#' + el.id, cur, p => {
                const live = api.S();
                const next = p ? p.id : '';
                const prev = getByPath(live, path) || '';
                if (prev !== next) {
                    setByPath(live, path, next);
                    api.saveSettings();
                }
                if (typeof onSync === 'function') onSync();
                else { showSrcIn(wrap, api); markOverridesIn(wrap, api); }
            });
            el.dataset.cmManaged = '1';
        } catch (e) {
            if (el.tagName === 'SELECT') {
                // Populate from extensionSettings.connectionManager.profiles if available; otherwise show note.
                let list = [];
                try { list = ctx().extensionSettings.connectionManager.profiles || []; } catch (x) { list = []; }
                const clean = Array.isArray(list) ? list.filter(p => p && p.id) : [];
                if (clean.length) {
                    const hasSaved = !cur || clean.some(p => p.id === cur);
                    el.innerHTML = `<option value="">${esc(emptyLabel)}</option>${!hasSaved ? opt(cur, cur, cur) : ''}${clean.map(p => opt(p.id, cur, p.name || p.id)).join('')}`;
                    el.value = cur || '';
                } else if (el.dataset.keepSelect !== '1') {
                    el.outerHTML = '<small class="phx-dim">Connection Manager is not available in this SillyTavern.</small>';
                }
            }
        }
    };
    wrap.querySelectorAll('#phx_profile').forEach(el => bindOne(el, 'ai'));
    wrap.querySelectorAll('#phx_vprofile').forEach(el => bindOne(el, 'vision'));
    wrap.querySelectorAll('[data-profile-sel]').forEach(el => bindOne(el, el.dataset && el.dataset.profileSel));
}

function pruneNonUserWeather(api) {
    const M = api && api.state && api.state.memory;
    const m0 = M && M.mem;
    if (!m0 || !isPlain(m0.weather)) return;
    const prevDays = m0.weather.days;
    const kept = {};
    if (isPlain(prevDays)) {
        for (const dk of Object.keys(prevDays)) {
            if (!isSafeKey(dk) || !parseIso(dk) || !hasOwn(prevDays, dk)) continue;
            const rec = prevDays[dk];
            if (isPlain(rec) && rec.src === 'user') kept[dk] = rec;
        }
    }
    m0.weather.days = kept;
    if (hasOwn(m0.weather, 'areaDays')) {
        const prevAreas = m0.weather.areaDays;
        const keptAreas = {};
        if (isPlain(prevAreas)) {
            for (const ak of Object.keys(prevAreas)) {
                if (!isSafeKey(ak) || !hasOwn(prevAreas, ak)) continue;
                const bucket = prevAreas[ak];
                if (!isPlain(bucket)) continue;
                const keptBucket = {};
                for (const dk of Object.keys(bucket)) {
                    if (!isSafeKey(dk) || !parseIso(dk) || !hasOwn(bucket, dk)) continue;
                    const rec = bucket[dk];
                    if (isPlain(rec) && rec.src === 'user') keptBucket[dk] = rec;
                }
                if (Object.keys(keptBucket).length) keptAreas[ak] = keptBucket;
            }
        }
        m0.weather.areaDays = keptAreas;
    }
    m0.weather.climate = null;
    if (typeof M.save === 'function') M.save();
}

export function applySettingSideEffects(key, api, wrap, { onPhoneLookChange = null, onWeatherChange = null } = {}) {
    const s = api.S();
    if (key === 'ai.source' || /^vision\./.test(key)) showSrcIn(wrap, api);
    if (/^style\./.test(key)) styleNoteIn(wrap, api);
    if (/^feeds\.schedule\./.test(key)) {
        const sc = s.feeds && s.feeds.schedule;
        if (key === 'feeds.schedule.news.mode' && sc && sc.news) {
            const want = sc.news.mode === 'day';
            if (s.feeds.newsDaily !== want) { s.feeds.newsDaily = want; api.saveSettings(); }
        } else if (key === 'feeds.schedule.forum.mode' && sc && sc.forum) {
            const want = sc.forum.mode === 'day';
            if (s.feeds.forumDaily !== want) { s.feeds.forumDaily = want; api.saveSettings(); }
        }
        api.rebuildEngine(); api.refreshPopout();
    }
    if (/^(notifications\.|showLauncher$)/.test(key)) {
        if (isSharedReadKey(key) && typeof api.syncSharedReadToggle === 'function') {
            api.syncSharedReadToggle(key, !!getByPath(s, key));
        }
        api.rebuildEngine(); api.refreshPopout();
        if (typeof api.updateBadge === 'function') api.updateBadge();
    }
    if (/^(narrator|enabled|story|style|web|names|npcs)/.test(key)) {
        if (typeof api.refreshQueueUi === 'function') {
            api.updateInjection({ skipBadge: true });
            api.refreshQueueUi();
        } else {
            api.updateInjection();
        }
    }
    if (key === 'fx') { api.decorateAll(); api.refreshPopout(); }
    if (/^weather\./.test(key)) {
        if (key === 'weather.climate' || key === 'weather.enabled') {
            pruneNonUserWeather(api);
        }
        api.runWeather(true); api.rebuildEngine(); api.updateInjection({ skipBadge: true }); api.refreshPopout();
        if (typeof onWeatherChange === 'function') onWeatherChange(key);
    }
    if (key === 'phoneLook.shortcut') { syncShortcutHints(wrap, api); }
    else if (key === 'phoneLook.popMode') { api.refreshPopout(); api.placePopout?.(); }
    else if (/^phoneLook\./.test(key)) {
        api.rebuildEngine(); api.decorateAll(); api.refreshPopout();
        if (typeof onPhoneLookChange === 'function') onPhoneLookChange(key);
    }
    if (/^(phoneLinesVisible|historyLines|readReceipts|dateStamps|liveReveal|autoWeather|autoHackFx|flavorChats|fillerMode|imgBase|inline|showChip|inlineLast|enabled|narrator\.legacyTags|photos\.rollLibrary|photos\.callbacks\.badge)$/.test(key)) {
        api.rebuildEngine(); api.decorateAll(); api.refreshPopout();
    }
    if (key === 'ai.pauseBackground' || /^feeds\.|^offscreenLife\.|^memories\.|^npcs\.offscreen|^events\.|^rules\.|^outreach\.|^automations\.|^narrator\.povHandoff\./.test(key)) {
        if (api.redrawBudget) api.redrawBudget();
    }
}

/**
 * Bind single-fire settings, scope, reset (`data-sreset`), and automation-runner
 * handlers on either the Thin Drawer or the Studio root.
 */
export function bindSettingsEvents(wrap, api, { onSync = () => {}, syncToken = null, onOpenManager = () => {}, onJump = null, onRedraw = null, onAutosDraw = null, onEventsRedraw = null, onOverrideClear = null, onPhoneLookChange = null, onWeatherChange = null } = {}) {
    if (!wrap || typeof wrap.addEventListener !== 'function') return;
    const fxOpts = { onPhoneLookChange, onWeatherChange };
    const runSetPopMode = mode => {
        const before = typeof syncToken === 'function' ? syncToken() : null;
        api.setPopMode(mode);
        if (before === null || syncToken() === before) onSync();
    };
    const jump = spec => {
        if (typeof onJump === 'function') onJump(spec);
        else onOpenManager(null, parseJump(spec));
    };

    const commitSetting = (t, { fromChange = false } = {}) => {
        if (!t || !t.dataset) return false;
        const s = api.S();
        if (t.name === 'phx-scope' || t.name === 'phx-studio-scope') {
            const hasChat = !!(api.state.memory && api.state.memory.mem);
            api.state.settingsScope = (t.value === 'chat' && hasChat) ? 'chat' : 'global';
            onSync();
            return true;
        }
        if (t.dataset.profileSel && fromChange) {
            if (t.dataset.cmManaged === '1') { onSync(); return true; }
            const path = profilePathOf(t.dataset.profileSel);
            if (!path) return true;
            const prev = getByPath(s, path) || '';
            if (prev === t.value) return true;
            setByPath(s, path, t.value);
            api.saveSettings();
            if (path === 'vision.profileId') showSrcIn(wrap, api);
            onSync();
            return true;
        }
        if (t.dataset.s) {
            const key = t.dataset.s;
            if (isOnboardingKey(key)) {
                if (key !== 'onboarding.newChatPrompt') return true;
                const next = !!t.checked;
                const before = typeof syncToken === 'function' ? syncToken() : null;
                const wr = writeNewChatPromptSetting(api, next, 'Could not update onboarding setting.');
                if (!wr.ok) {
                    t.checked = readRawOnboarding(api, s).newChatPrompt;
                    safeToast(wr.level, wr.error, api);
                    return true;
                }
                if (before === null || syncToken() === before) onSync();
                return true;
            }
            const cur = getByPath(s, key);
            const def = settingDefault(api, key);
            if (key === 'phoneLook.shortcut') {
                if (!fromChange) {
                    syncShortcutHints(wrap, api, { pendingEl: t });
                    return true;
                }
                const st = shortcutStatus(t.value, api);
                if (st.state === 'invalid') {
                    syncShortcutHints(wrap, api);
                    return true;
                }
                let next = '';
                if (st.state === 'valid') {
                    const lbl = String(st.parsed.label || '').trim();
                    next = (lbl && shortcutStatus(lbl, api).state === 'valid') ? lbl : String(t.value ?? '').trim();
                }
                t.value = next;
                syncShortcutHints(wrap, api);
                if (String(cur ?? '') === next) return true;
                if (!setByPath(s, key, next)) return true;
                api.saveSettings();
                applySettingSideEffects(key, api, wrap, fxOpts);
                onSync();
                return true;
            }
            if (key === 'phoneLook.popMode') {
                const next = String(t.value || '').trim().toLowerCase();
                if (!POP_MODES.includes(next)) {
                    if (fromChange) t.value = POP_MODES.includes(cur) ? cur : (DEFAULT_PHONE_LOOK.popMode || 'float');
                    return true;
                }
                if (Object.is(cur, next)) return true;
                if (typeof api.setPopMode === 'function') {
                    runSetPopMode(next);
                    return true;
                }
                if (!setByPath(s, key, next)) return true;
                api.saveSettings();
                applySettingSideEffects(key, api, wrap, fxOpts);
                onSync();
                return true;
            }
            if (t.dataset.sList === 'flags') {
                const v = normalizeAllowedFlags(String(t.value || '').split(',').map(x => x.trim()).filter(Boolean));
                if (fromChange) t.value = v.join(', ');
                if (valuesEqual(Array.isArray(cur) ? cur : [], v)) return true;
                if (!setByPath(s, key, v)) return true;
                api.saveSettings();
                applySettingSideEffects(key, api, wrap, fxOpts);
                onSync();
                return true;
            }
            const isNum = t.type === 'number' || t.type === 'range' || typeof cur === 'number' || typeof def === 'number';
            let v;
            if (t.type === 'checkbox') {
                v = !!t.checked;
            } else if (isNum && t.tagName !== 'SELECT') {
                const raw = String(t.value ?? '').trim();
                if (raw === '' || !Number.isFinite(Number(raw))) {
                    if (fromChange) t.value = settingRestoreValue(s, api, key);
                    return true; // never coerce cleared number input to 0
                }
                v = Number(raw);
                if (key.startsWith('apps.limits.')) {
                    const lk = key.slice(12);
                    if (hasOwn(APP_LIMIT_BOUNDS, lk)) {
                        const [min, max] = APP_LIMIT_BOUNDS[lk];
                        if (!fromChange && (v < min || v > max)) return true;
                        v = Math.max(min, Math.min(max, Math.round(v)));
                        if (fromChange) t.value = String(v);
                    }
                } else if (key.startsWith('photos.callbacks.')) {
                    const ck = key.slice(17);
                    if (hasOwn(PHOTO_CB_BOUNDS, ck)) {
                        const [min, max, isInt] = PHOTO_CB_BOUNDS[ck];
                        if (!fromChange && (v < min || v > max)) return true;
                        v = Math.max(min, Math.min(max, isInt ? Math.round(v) : v));
                        if (fromChange) t.value = String(v);
                    }
                } else if (key.startsWith(POV_HANDOFF_PREFIX)) {
                    const pk = key.slice(POV_HANDOFF_PREFIX.length);
                    if (hasOwn(POV_HANDOFF_LIMITS, pk)) {
                        const { min, max } = POV_HANDOFF_LIMITS[pk];
                        if (!fromChange && (v < min || v > max)) return true;
                        v = Math.max(min, Math.min(max, Math.round(v)));
                        if (v === 0) v = 0;
                        if (fromChange) t.value = String(v);
                    }
                }
            } else if (key === 'narrator.povHandoff.tier') {
                const next = String(t.value || '').trim();
                if (!POV_HANDOFF_TIERS.includes(next)) {
                    if (fromChange) t.value = POV_HANDOFF_TIERS.includes(cur) ? cur : DEFAULT_POV_HANDOFF.tier;
                    return true;
                }
                v = next;
            } else {
                v = t.value;
            }
            if (Object.is(cur, v)) return true; // skip duplicate commit (e.g. change after input)
            if (!setByPath(s, key, v)) return true;
            api.saveSettings();
            applySettingSideEffects(key, api, wrap, fxOpts);
            onSync();
            return true;
        }
        if (t.dataset.path) {
            const k = t.dataset.path;
            if (k === '__proto__' || k === 'constructor' || k === 'prototype') return true;
            if (s.paths[k] === t.value) return true;
            s.paths[k] = t.value; api.saveSettings(); api.rebuildEngine(); onSync();
            return true;
        }
        if (t.dataset.ui === 'activePov') {
            const M = api.state.memory;
            if (M && M.mem) {
                if (typeof api.setActivePov === 'function') {
                    const before = typeof syncToken === 'function' ? syncToken() : null;
                    const res = api.setActivePov(t.value, {});
                    if (!res || !res.ok) {
                        t.value = M.mem.currentPov || '';
                        safeToast('warning', (res && res.error) || 'Could not update active POV.', api);
                        return true;
                    }
                    if (before === null || syncToken() === before) onSync();
                } else {
                    const next = String(t.value || '');
                    if (next) {
                        const ch = (M.mem.cast && isSafeKey(next) && hasOwn(M.mem.cast, next)) ? M.mem.cast[next] : null;
                        if (!ch || ch.pending || ch.kind === 'entity' || ch.kind === 'mystery' || ch.hideFromMe === true || (ch.mystery && ch.mystery.hideFromMe === true)) {
                            t.value = M.mem.currentPov || '';
                            return true;
                        }
                    }
                    M.mem.currentPov = next; M.mem.povFromMesId = null; M.save(); api.updateInjection(); onSync();
                }
            }
            return true;
        }
        if (t.dataset.ui === 'povLocked') {
            const M = api.state.memory;
            if (M && M.mem) { M.mem.povLocked = !!t.checked; M.save(); api.updateInjection(); onSync(); }
            return true;
        }
        if (t.dataset.ui === 'actions') {
            const next = String(t.value || '').split('\n').map(l => l.split('|')).filter(p => p.length >= 2 && p[0].trim()).map(p => ({ label: p[0].trim(), prompt: p.slice(1).join('|').trim() }));
            if (JSON.stringify(next) === JSON.stringify(s.actions || [])) return true;
            s.actions = next; api.saveSettings(); api.refreshPopout(); onSync();
            return true;
        }
        return false;
    };

    wrap.addEventListener('input', e => {
        const t = e && e.target;
        if (!t || isDiscrete(t)) return;
        commitSetting(t, { fromChange: false });
    });

    wrap.addEventListener('change', e => {
        const t = e && e.target; if (!t) return;
        if (t.dataset && t.dataset.auton) {
            api.setAutomationOn(t.dataset.auton, !!t.checked);
            if (onAutosDraw) onAutosDraw();
            onSync();
            if (api.redrawBudget) api.redrawBudget({ skipAutos: !!onAutosDraw });
            if (typeof onEventsRedraw === 'function') onEventsRedraw();
            return;
        }
        commitSetting(t, { fromChange: true });
    });

    wrap.addEventListener('focusout', e => {
        const t = e && e.target;
        if (!t || !t.dataset || !t.dataset.s || t.type !== 'number') return;
        if (String(t.value ?? '').trim() === '' || !Number.isFinite(Number(t.value))) {
            t.value = settingRestoreValue(api.S(), api, t.dataset.s);
        }
    });

    wrap.addEventListener('click', async e => {
        const t = e && e.target; if (!t || typeof t.closest !== 'function') return;
        const scBtn = t.closest('[data-scope-btn]');
        if (scBtn) {
            e.preventDefault();
            const hasChat = !!(api.state.memory && api.state.memory.mem);
            const v = scBtn.dataset.scopeBtn;
            api.state.settingsScope = (v === 'chat' && hasChat) ? 'chat' : 'global';
            onSync();
            return;
        }
        const ov = t.closest('[data-ovclear]');
        if (ov) {
            e.preventDefault(); e.stopPropagation();
            const key = ov.dataset.ovclear;
            if (isOnboardingKey(key)) return;
            const prevVal = getByPath(api.S(), key);
            api.ovClear(key.split('.'));
            const nextVal = getByPath(api.S(), key);
            if (isSharedReadKey(key) && !!prevVal !== !!nextVal && typeof api.syncSharedReadToggle === 'function') {
                api.syncSharedReadToggle(key, !!nextVal);
            }
            if (key === 'customLibrary') {
                const ta = wrap.querySelector('[data-libjson]');
                const d = wrap.querySelector('[data-lib-dirty]');
                if (ta && (!d || d.hidden)) ta.value = JSON.stringify(api.S().customLibrary || api.DEFAULT_LIBRARY, null, 1);
            }
            const isWxKey = /^weather(\.|$)/.test(key);
            if (key === 'weather.climate' || key === 'weather.enabled' || key === 'weather') {
                pruneNonUserWeather(api);
            }
            if (isWxKey && typeof api.runWeather === 'function') api.runWeather(true);
            onSync();
            api.rebuildEngine(); api.updateInjection({ skipBadge: true }); api.refreshPopout(); api.decorateAll();
            if (typeof onOverrideClear === 'function') onOverrideClear(key);
            if (isWxKey && typeof onWeatherChange === 'function') onWeatherChange(key);
            if (key === 'phoneLook.popMode' || key === 'phoneLook') api.placePopout?.();
            if (/^phoneLook(\.|$)/.test(key) && key !== 'phoneLook.shortcut' && key !== 'phoneLook.popMode' && typeof onPhoneLookChange === 'function') onPhoneLookChange(key);
            if (api.redrawBudget) api.redrawBudget();
            return;
        }
        const sr = t.closest('[data-sreset]');
        if (sr) {
            e.preventDefault(); e.stopPropagation();
            const k = sr.dataset.sreset;
            if (isOnboardingKey(k)) {
                if (k !== 'onboarding.newChatPrompt') return;
                const rawDef = settingDefault(api, 'onboarding.newChatPrompt');
                const defVal = typeof rawDef === 'boolean' ? rawDef : DEFAULT_ONBOARDING.newChatPrompt;
                const before = typeof syncToken === 'function' ? syncToken() : null;
                const wr = writeNewChatPromptSetting(api, defVal, 'Could not reset onboarding setting.');
                if (!wr.ok) {
                    safeToast(wr.level, wr.error, api);
                    return;
                }
                if (before === null || syncToken() === before) onSync();
                safeToast('info', 'Restored the default.', api);
                return;
            }
            let def = getByPath(defsOf(api), k);
            if (def === undefined && k.startsWith('npcs.')) def = getByPath(NPC_DEFAULTS, k.slice(5));
            if (def === undefined && k.startsWith('apps.limits.')) def = getByPath(DEFAULT_APP_LIMITS, k.slice(12));
            if (def === undefined && k === 'apps.allowedFlags') def = [];
            if (def === undefined && k.startsWith('phoneLook.')) def = getByPath(DEFAULT_PHONE_LOOK, k.slice(10));
            if (def === undefined && k.startsWith('photos.callbacks.')) def = getByPath(DEFAULT_PHOTO_CALLBACKS, k.slice(17));
            if (def === undefined && k.startsWith(POV_HANDOFF_PREFIX)) def = getByPath(DEFAULT_POV_HANDOFF, k.slice(POV_HANDOFF_PREFIX.length));
            if (def === undefined && k === 'weather.autoWeatherAlerts') def = false;
            if (def === undefined) return;
            const copy = def && typeof def === 'object' ? JSON.parse(JSON.stringify(def)) : def;
            const hasChat = !!(api.state && api.state.memory && api.state.memory.mem);
            const inChatScope = hasChat && api.state.settingsScope === 'chat' && typeof api.ovClear === 'function';
            const raw = inChatScope && typeof api.rawSettings === 'function' ? api.rawSettings() : null;
            let gVal = raw ? getByPath(raw, k) : undefined;
            if (raw && k.startsWith(POV_HANDOFF_PREFIX)) {
                const pk = k.slice(POV_HANDOFF_PREFIX.length);
                const gNorm = normalizePovHandoffSettings(raw.narrator ? raw.narrator.povHandoff : undefined);
                if (hasOwn(gNorm, pk)) gVal = gNorm[pk];
            }
            let usedSetPopMode = false;
            if (inChatScope && (gVal === undefined || valuesEqual(gVal, def))) {
                api.ovClear(k.split('.'));
                if (k === 'feeds.schedule.news.mode' || k === 'feeds.schedule.forum.mode') {
                    const legacyKey = k.includes('.news.') ? 'newsDaily' : 'forumDaily';
                    const gLegacy = raw ? getByPath(raw, `feeds.${legacyKey}`) : undefined;
                    if (gLegacy === undefined || gLegacy === (def === 'day')) api.ovClear(['feeds', legacyKey]);
                }
            } else if (k === 'phoneLook.popMode' && typeof api.setPopMode === 'function') {
                runSetPopMode(copy);
                usedSetPopMode = true;
            } else {
                setByPath(api.S(), k, copy);
                api.saveSettings();
            }
            if (k === 'phoneLook.shortcut') {
                wrap.querySelectorAll('input[data-s="phoneLook.shortcut"]').forEach(el => { el.value = String(copy ?? ''); });
            }
            if (!usedSetPopMode) {
                applySettingSideEffects(k, api, wrap, fxOpts);
                onSync();
            }
            toastr.info('Restored the default.', 'Phone Sim');
            return;
        }
        const why = t.closest('[data-autowhy]');
        if (why && !why.closest('[data-plot-host]')) {
            e.preventDefault();
            const [k, id] = splitPipe(why.dataset.autowhy);
            const info = explainAutomation(api, k, id);
            const scopeEl = why.closest('.phx-sec, #phx-autos, .phx-cast-edit') || wrap;
            const slot = scopeEl.querySelector('[data-why-slot]') || wrap.querySelector('[data-why-slot]');
            if (slot) slot.innerHTML = explainAutomationHtml(info);
            return;
        }
        const jp = t.closest('[data-jump]');
        if (jp && !jp.closest('[data-plot-host]')) {
            e.preventDefault();
            jump(jp.dataset.jump);
            return;
        }
        const f = t.closest('[data-feedrun]');
        if (f) {
            e.preventDefault();
            f.disabled = true;
            try { await api.runSharedFeed(f.dataset.feedrun, { manual: true }); }
            finally { f.disabled = false; if (api.redrawBudget) api.redrawBudget(); }
            return;
        }
        const ae = t.closest('[data-autoopen]');
        if (ae) {
            e.preventDefault();
            const [k, id] = splitPipe(ae.dataset.autoopen);
            if (k === 'offlife' || k === 'offday') {
                const d = wrap.querySelector('details[data-dkey="auto-offscreen"]');
                if (d) { d.open = true; if (typeof d.scrollIntoView === 'function') d.scrollIntoView({ behavior: 'smooth' }); }
                else jump('plot:offscreen');
                return;
            }
            if (k === 'outreach') onOpenManager(null, { tab: 'events', event: 'outreach:' + id });
            else onOpenManager(null, { tab: 'events', event: k === 'event' ? id : k === 'rule' ? 'rule:' + id : '__cadence' });
            return;
        }
        const b = t.closest('[data-ui]');
        if (!b || ['TEXTAREA', 'SELECT', 'INPUT'].includes(String(b.tagName || '').toUpperCase())) return;
        const u = b.dataset.ui;
        const s = api.S();
        if (u === 'open') { api.openPopout(); return; }
        if (u === 'manage') { onOpenManager(); return; }
        if (u === 'autoedit') { onOpenManager(null, { tab: 'events' }); return; }
        if (u === 'scan') {
            if (b.disabled) return;
            const epoch = api.state.chatEpoch; const m0 = api.state.memory && api.state.memory.mem;
            b.disabled = true;
            try { await api.scanCast(); }
            finally { b.disabled = false; }
            if (api.state.chatEpoch === epoch && (api.state.memory && api.state.memory.mem) === m0 && onRedraw) onRedraw();
            return;
        }
        if (u === 'autorefresh') { if (onAutosDraw) onAutosDraw(); return; }
        if (u === 'ovclear') {
            const M = api.state.memory; const m0 = M && M.mem; if (!m0) return;
            const n = typeof api.overrideCount === 'function' ? api.overrideCount() : 0;
            if (!n) return;
            const epoch = api.state.chatEpoch;
            if (!(await confirmDialog(`Clear all ${n} chat-only setting override${n === 1 ? '' : 's'} and return to the all-chats values?`))) return;
            if (api.state.chatEpoch !== epoch || M.mem !== m0) return;
            const beforeShared = SHARED_READ_KEYS.map(k => [k, !!getByPath(api.S(), k)]);
            const prevPopMode = getByPath(api.S(), 'phoneLook.popMode');
            const ovPl = m0.settingsOverride && m0.settingsOverride.phoneLook;
            const hadPopModeOv = !!(ovPl && hasOwn(ovPl, 'popMode'));
            const hadPhoneLookOv = !!(ovPl && typeof ovPl === 'object');
            const ovWx = m0.settingsOverride && m0.settingsOverride.weather;
            const hadWeatherOv = !!(ovWx && typeof ovWx === 'object');
            const hadWeatherResetOv = !!(hadWeatherOv && (hasOwn(ovWx, 'climate') || hasOwn(ovWx, 'enabled')));
            const prevWxClimate = getByPath(api.S(), 'weather.climate');
            const prevWxEnabled = getByPath(api.S(), 'weather.enabled');
            const prevWxUnits = getByPath(api.S(), 'weather.units');
            const prevWxHemi = getByPath(api.S(), 'weather.hemisphere');
            const prevWxStorms = getByPath(api.S(), 'weather.multiDayStorms');
            api.ovClear([]);
            const nextWxClimate = getByPath(api.S(), 'weather.climate');
            const nextWxEnabled = getByPath(api.S(), 'weather.enabled');
            const wxChanged = hadWeatherOv
                || prevWxClimate !== nextWxClimate
                || prevWxEnabled !== nextWxEnabled
                || prevWxUnits !== getByPath(api.S(), 'weather.units')
                || prevWxHemi !== getByPath(api.S(), 'weather.hemisphere')
                || prevWxStorms !== getByPath(api.S(), 'weather.multiDayStorms');
            if (hadWeatherResetOv || prevWxClimate !== nextWxClimate || prevWxEnabled !== nextWxEnabled) {
                pruneNonUserWeather(api);
            }
            if (wxChanged && typeof api.runWeather === 'function') api.runWeather(true);
            if (typeof api.syncSharedReadToggle === 'function') {
                for (const [k, prev] of beforeShared) {
                    const next = !!getByPath(api.S(), k);
                    if (prev !== next) api.syncSharedReadToggle(k, next);
                }
            }
            const ta = wrap.querySelector('[data-libjson]');
            const d = wrap.querySelector('[data-lib-dirty]');
            if (ta && (!d || d.hidden)) ta.value = JSON.stringify(api.S().customLibrary || api.DEFAULT_LIBRARY, null, 1);
            onSync();
            api.rebuildEngine(); api.updateInjection({ skipBadge: true }); api.refreshPopout(); api.decorateAll();
            if (typeof onOverrideClear === 'function') onOverrideClear('');
            if (hadPopModeOv || prevPopMode !== getByPath(api.S(), 'phoneLook.popMode')) api.placePopout?.();
            if (hadPhoneLookOv && typeof onPhoneLookChange === 'function') onPhoneLookChange('');
            if (wxChanged && typeof onWeatherChange === 'function') onWeatherChange('');
            if (api.redrawBudget) api.redrawBudget();
            toastr.info('This chat uses the all-chats settings again.', 'Phone Sim');
            return;
        }
        if (u === 'clearshortcut') {
            const hasChat = !!(api.state && api.state.memory && api.state.memory.mem);
            const inChatScope = hasChat && api.state.settingsScope === 'chat' && typeof api.ovClear === 'function';
            const raw = inChatScope && typeof api.rawSettings === 'function' ? api.rawSettings() : null;
            const gVal = raw ? getByPath(raw, 'phoneLook.shortcut') : undefined;
            const curVal = String(getByPath(api.S(), 'phoneLook.shortcut') ?? '');
            let changed = false;
            if (inChatScope && (gVal === undefined || String(gVal || '') === '')) {
                const ovObj = api.state.memory.mem.settingsOverride;
                const hasOv = !!(ovObj && ovObj.phoneLook && hasOwn(ovObj.phoneLook, 'shortcut'));
                if (hasOv || curVal !== '') { api.ovClear(['phoneLook', 'shortcut']); changed = true; }
            } else if (curVal !== '') {
                setByPath(api.S(), 'phoneLook.shortcut', '');
                api.saveSettings();
                changed = true;
            }
            wrap.querySelectorAll('input[data-s="phoneLook.shortcut"]').forEach(el => { el.value = ''; });
            syncShortcutHints(wrap, api);
            if (changed) onSync();
            return;
        }
        if (u === 'stylerec') {
            const i = api.styleInfo();
            i.changes.forEach(c => setByPath(s, c.path, c.to));
            api.saveSettings(); onSync(); api.updateInjection(); api.rebuildEngine();
            toastr.success(`${i.changes.length} setting${i.changes.length === 1 ? '' : 's'} set for this style.`, 'Phone Sim');
            return;
        }
        if (u === 'resetdir') {
            const epoch = api.state.chatEpoch; const m0 = api.state.memory && api.state.memory.mem;
            if (!(await confirmDialog('Reset the narrator direction to the built-in default?'))) return;
            if (api.state.chatEpoch !== epoch || (api.state.memory && api.state.memory.mem) !== m0) return;
            api.S().narrator.direction = DEFAULT_NARRATOR_DIRECTION;
            api.saveSettings(); api.updateInjection(); onSync();
            toastr.info('Narrator direction reset.', 'Phone Sim');
            return;
        }
        if (u === 'resetpaths') {
            const epoch = api.state.chatEpoch; const m0 = api.state.memory && api.state.memory.mem;
            if (!(await confirmDialog('Reset all fallback image paths to the standard layout?'))) return;
            if (api.state.chatEpoch !== epoch || (api.state.memory && api.state.memory.mem) !== m0) return;
            api.S().paths = JSON.parse(JSON.stringify(api.DEFAULTS.paths));
            api.saveSettings(); api.rebuildEngine(); api.decorateAll(); api.refreshPopout(); onSync();
            toastr.info('Image paths reset.', 'Phone Sim');
            return;
        }
        if (u === 'vtest') {
            if (b.disabled) return;
            const epoch = api.state.chatEpoch;
            const m0 = api.state.memory && api.state.memory.mem;
            const st = wrap.querySelector('.phx-vstat'); if (st) st.textContent = 'Testing…';
            b.disabled = true;
            let res = null;
            try { res = await api.testVision(s); }
            finally { b.disabled = false; }
            if (!res || res.aborted || res.stale) return;
            if (api.state.chatEpoch !== epoch || (api.state.memory && api.state.memory.mem) !== m0) return;
            api.saveSettings(); showSrcIn(wrap, api); onSync();
            return;
        }
        if (u === 'setstart') {
            const epoch = api.state.chatEpoch;
            await api.askStoryStart({ force: true });
            if (api.state.chatEpoch === epoch && onRedraw) onRedraw();
            return;
        }
        if (u === 'cbpreview') {
            e.preventDefault();
            if (b.disabled) return;
            const box = b.closest('[data-cb-preview-box]') || wrap;
            const out = box.querySelector('[data-cb-preview-out]');
            const m0 = api.state && api.state.memory ? api.state.memory.mem : null;
            if (!out) return;
            out.hidden = false;
            if (!m0) {
                out.innerHTML = '<small class="phx-dim">Open a chat to preview eligible callback candidates.</small>';
                return;
            }
            if (typeof api.previewCallbackCandidates !== 'function') {
                out.innerHTML = '<small class="phx-dim">Callback preview is unavailable.</small>';
                return;
            }
            const senderEl = box.querySelector('[data-cb-sender]');
            const modeEl = box.querySelector('[data-cb-mode]');
            const recEl = box.querySelector('[data-cb-recipient]');
            const curS = api.S() || s;
            const rawSender = senderEl ? String(senderEl.value || '').trim() : '';
            const senderOpts = cbSenderOptions(m0, curS);
            const allowedSenders = senderOpts.map(([id]) => id);
            const senderLabels = new Map(senderOpts);
            if (rawSender && !allowedSenders.includes(rawSender)) {
                out.innerHTML = '<small class="phx-warn" data-cb-stale-sender>Selected sender is no longer available in this chat. Pick another sender and try again.</small>';
                return;
            }
            const sender = rawSender;
            const modeRaw = modeEl ? String(modeEl.value || 'group') : 'group';
            const mode = (modeRaw === 'dm' || modeRaw === 'social') ? modeRaw : 'group';
            const isPublic = mode === 'social';
            const rawRec = recEl ? String(recEl.value || '').trim() : '';
            const req = {
                mode,
                isPublic,
                senders: sender ? [sender] : allowedSenders,
            };
            if (sender) req.sender = sender;
            let audienceNote = 'Audience: public (Social).';
            if (!isPublic) {
                if (mode === 'group') {
                    req.audience = allowedSenders;
                    audienceNote = `Audience: all ${allowedSenders.length} visible eligible phone owner${allowedSenders.length === 1 ? '' : 's'}.`;
                } else {
                    if (rawRec && !allowedSenders.includes(rawRec)) {
                        out.innerHTML = '<small class="phx-warn" data-cb-stale-recipient>Selected DM recipient is no longer available in this chat. Pick another recipient and try again.</small>';
                        return;
                    }
                    if (rawRec && rawRec === sender) {
                        out.innerHTML = '<small class="phx-warn" data-cb-same-recipient>Pick a DM recipient different from the sender.</small>';
                        return;
                    }
                    if (rawRec) {
                        req.audience = [rawRec];
                        if (!sender) req.senders = allowedSenders.filter(id => id !== rawRec);
                        audienceNote = `Audience: DM to ${senderLabels.get(rawRec) || rawRec}.`;
                    } else {
                        req.audience = [];
                        audienceNote = 'Audience: none selected (private and never-gated photos fail closed; pick a DM recipient to preview a specific peer).';
                    }
                }
            }
            let res = null;
            try {
                res = api.previewCallbackCandidates(req);
            } catch (err) {
                out.innerHTML = `<small class="phx-warn">${esc(cbSafeText(m0, (err && cbScalar(err.message)) || 'Preview failed.', curS))}</small>`;
                return;
            }
            const findCastByRef = byRaw => {
                if (!byRaw || !m0.cast || !isPlain(m0.cast)) return null;
                if (isSafeKey(byRaw) && hasOwn(m0.cast, byRaw) && isPlain(m0.cast[byRaw])) return m0.cast[byRaw];
                const bySlug = safeOwnerId(byRaw);
                if (!bySlug) return null;
                for (const [ck, cv] of Object.entries(m0.cast)) {
                    if (!isSafeKey(ck) || !isPlain(cv)) continue;
                    if (safeOwnerId(ck) === bySlug || (typeof cv.id === 'string' && safeOwnerId(cv.id) === bySlug)) return cv;
                }
                return null;
            };
            const isHiddenCbRow = it => {
                if (!isPlain(it)) return true;
                if (it.hideFromMe === true || it.hidden === true || it.userHidden === true) return true;
                const byRaw = cbScalar(it.by).trim();
                if (byRaw) {
                    const byChar = findCastByRef(byRaw);
                    if (byChar && (isHiddenChar(byChar) || byChar.hideFromMe === true)) return true;
                }
                return false;
            };
            const cbRowKey = it => {
                if (!isPlain(it)) return '';
                const id = cbScalar(it.id).trim().toLowerCase();
                if (!id) return '';
                const byRaw = cbScalar(it.by).trim();
                const by = safeOwnerId(byRaw) || byRaw.toLowerCase();
                return `${id}\0${by}`;
            };
            const picks = (res && Array.isArray(res.picks)) ? res.picks : [];
            const pool = (res && Array.isArray(res.pool)) ? res.pool : [];
            const visPool = pool.filter(it => !isHiddenCbRow(it));
            const visPicks = picks.filter(it => !isHiddenCbRow(it));
            const allRows = pool.length ? visPool : visPicks;
            const rawTotal = res ? res.total : undefined;
            const hasTotal = rawTotal != null && (typeof rawTotal === 'number' || (typeof rawTotal === 'string' && rawTotal.trim() !== '')) && Number.isFinite(Number(rawTotal));
            const distinctIds = new Set(allRows.map(it => cbScalar(it.id).trim().toLowerCase()).filter(Boolean)).size;
            const droppedHidden = pool.length > visPool.length;
            const total = (hasTotal && !droppedHidden) ? Math.max(0, Math.trunc(Number(rawTotal))) : distinctIds;
            const pickKeys = new Set(visPicks.map(cbRowKey).filter(Boolean));
            const rows = allRows.slice(0, 12);
            const surf = (res && cbScalar(res.surface)) ? cbSafeText(m0, res.surface, curS) : mode;
            const curCb = normalizeCallbackSettings(curS && curS.photos ? curS.photos.callbacks : undefined);
            const offReasons = [];
            if (curS && curS.photos && curS.photos.offerToAI === false) offReasons.push('Offer existing photos to phone AI is off');
            if (!curCb.enabled) offReasons.push('Photo-bank callbacks are off');
            const offNote = offReasons.length
                ? `<small class="phx-warn" data-cb-off-note>Note: ${esc(offReasons.join(' and '))}; live AI calls will not offer callbacks.</small>`
                : '';
            const listHtml = rows.length ? rows.map(it => {
                const rk = cbRowKey(it);
                const isPick = !!(rk && pickKeys.has(rk));
                const idTxt = cbSafeText(m0, it.id, curS);
                const descTxt = cbSafeText(m0, cbScalar(it.desc) || 'Photo', curS);
                const kindTxt = cbSafeText(m0, cbScalar(it.kind) || 'photo', curS);
                const stampTxt = cbScalar(it.stamp) ? cbSafeText(m0, it.stamp, curS) : '';
                const whereTxt = cbScalar(it.where) ? cbSafeText(m0, it.where, curS) : '';
                let byTxt = '';
                const byRaw = cbScalar(it.by).trim();
                if (byRaw) {
                    const byChar = findCastByRef(byRaw);
                    byTxt = cbSafeText(m0, byChar ? (cbScalar(byChar.name) || byRaw) : byRaw, curS);
                }
                return `<div class="phx-cb-row" data-cb-row>
                  ${isPick ? '<span class="phx-badge phx-badge-act">picked</span>' : ''}
                  <code class="phx-wt-code">${esc(idTxt)}</code>
                  <span class="phx-badge phx-badge-est">${esc(kindTxt)}</span>
                  ${it.shared ? '<span class="phx-badge phx-badge-est">shared</span>' : ''}
                  <small class="phx-break" style="flex:1">${esc(descTxt)}${byTxt ? ` · by ${esc(byTxt)}` : ''}${stampTxt ? ` · ${esc(stampTxt)}` : ''}${whereTxt ? ` · ${esc(whereTxt)}` : ''}</small>
                </div>`;
            }).join('') : '<small class="phx-dim">No eligible callback photos for this sender and mode.</small>';
            const rowCountNote = allRows.length !== total ? ` (${esc(allRows.length)} candidate row${allRows.length === 1 ? '' : 's'})` : '';
            const truncNote = allRows.length > rows.length
                ? `<small class="phx-dim">Showing ${rows.length} of ${esc(allRows.length)} candidate rows (${esc(total)} distinct photo${total === 1 ? '' : 's'}).</small>`
                : (total > rows.length ? `<small class="phx-dim">Showing ${rows.length} of ${esc(total)}.</small>` : '');
            out.innerHTML = `${offNote}<div class="phx-row"><small><b>${esc(total)} eligible photo${total === 1 ? '' : 's'}</b>${rowCountNote} · ${esc(visPicks.length)} sampled pick${visPicks.length === 1 ? '' : 's'} · surface: <code>${esc(surf)}</code> · 0 AI calls</small></div><small class="phx-dim" data-cb-audience>${esc(audienceNote)}</small>${listHtml}${truncNote}`;
            return;
        }
        if (u === 'seriescarry') {
            if (b.disabled) return;
            const m0 = api.state && api.state.memory ? api.state.memory.mem : null;
            const chatId0 = m0 ? String(m0.chatId || '') : '';
            let expectedEpoch = api.state ? api.state.chatEpoch : 0;
            const tab = b.dataset.seriesTab === 'import' ? 'import' : (m0 ? 'export' : 'import');
            b.disabled = true;
            try {
                const res = await openSeriesCarry(api, {
                    tab,
                    onImported: () => {
                        const curM = api.state && api.state.memory ? api.state.memory.mem : null;
                        if (curM === m0 && String(curM?.chatId || '') === chatId0) {
                            expectedEpoch = api.state ? api.state.chatEpoch : expectedEpoch;
                        }
                    },
                });
                const curM = api.state && api.state.memory ? api.state.memory.mem : null;
                const curEp = api.state ? api.state.chatEpoch : 0;
                if (res && res.imported && curM === m0 && String(curM?.chatId || '') === chatId0 && curEp === expectedEpoch) {
                    onSync();
                    if (onRedraw) onRedraw();
                }
            } catch (err) {
                const curM = api.state && api.state.memory ? api.state.memory.mem : null;
                const curEp = api.state ? api.state.chatEpoch : 0;
                if (curM === m0 && String(curM?.chatId || '') === chatId0 && curEp === expectedEpoch) {
                    safeToast('error', (err && err.message) || err, api);
                }
            } finally { b.disabled = false; }
            return;
        }
        if (u === 'walkthrough' || u === 'newchatsetup') {
            if (b.disabled) return;
            const isWelcome = u === 'walkthrough';
            const m0 = api.state && api.state.memory ? api.state.memory.mem : null;
            const chatId0 = activeChatIdOf(api);
            const epoch0 = api.state ? api.state.chatEpoch : 0;
            const isNewChatBtn = !!(b.dataset && b.dataset.newchatBtn !== undefined);
            const toastObFailure = (fail, welcomeFlag) => {
                if (fail.reason === 'already-open') {
                    const msg = fail.active === 'welcome'
                        ? 'The first-time walkthrough is already open.'
                        : (fail.active === 'newChat' ? 'New-chat setup is already open.' : 'A guided setup popup is already open.');
                    safeToast('info', msg, api);
                } else if (fail.reason === 'no-chat') {
                    safeToast('info', 'Open a chat first to run new-chat setup.', api);
                } else if (fail.reason === 'chat-changed') {
                    safeToast('warning', 'Chat changed before new-chat setup could open.', api);
                } else if (fail.reason === 'no-dom') {
                    safeToast('warning', 'Guided setup could not open because the popup UI is not ready yet.', api);
                } else if (fail.reason === 'no-opener') {
                    safeToast('warning', 'Guided setup is not ready yet. Reload SillyTavern and try again.', api);
                } else if (fail.reason === 'error' || (!fail.aborted && fail.error)) {
                    safeToast('error', fail.error || (welcomeFlag ? 'Could not open walkthrough.' : 'Could not open new-chat setup.'), api);
                }
            };
            const handleObResult = (res, welcomeFlag, baseM, baseId, baseEp) => {
                const inner = (res && isPlain(res.result)) ? res.result : res;
                const failed = (res && res.ok === false)
                    ? res
                    : ((res && res.ok && inner && inner.ok === false) ? inner : null);
                if (failed) {
                    toastObFailure(failed, welcomeFlag);
                    return { ok: false, inner };
                }
                if (res && res.ok) {
                    const curM = api.state && api.state.memory ? api.state.memory.mem : null;
                    const curEp = api.state ? api.state.chatEpoch : 0;
                    const resEp = (typeof res.chatEpoch === 'number' && Number.isFinite(res.chatEpoch))
                        ? res.chatEpoch
                        : (inner && typeof inner.chatEpoch === 'number' && Number.isFinite(inner.chatEpoch) ? inner.chatEpoch : null);
                    const sameChat = curM === baseM && activeChatIdOf(api) === baseId
                        && (curEp === baseEp || (resEp !== null && curEp === resEp));
                    if (welcomeFlag || sameChat) onSync();
                    const didChange = !!(inner && (
                        (typeof inner.changedCount === 'number' && inner.changedCount > 0)
                        || inner.applied === true
                        || (inner.saved === true && inner.changed !== false)
                    ));
                    const didJump = !!(inner && inner.jumped === true);
                    if (sameChat && onRedraw && didChange && !didJump) onRedraw();
                    return { ok: true, inner };
                }
                return { ok: false, inner: null };
            };
            b.disabled = true;
            if (b.dataset) b.dataset.obBusy = '1';
            try {
                let res = null;
                let usedFallback = false;
                if (isWelcome) {
                    if (typeof api.openWelcomeWalkthrough === 'function') {
                        res = await api.openWelcomeWalkthrough({ auto: false });
                    } else {
                        usedFallback = true;
                        res = await openWelcomeWalkthrough(api, { auto: false, onOpenManager, onSync, syncToken, onRedraw, onPhoneLookChange });
                    }
                } else {
                    res = typeof api.openNewChatSetup === 'function'
                        ? await api.openNewChatSetup({ auto: false })
                        : await openNewChatSetup(api, { auto: false, onOpenManager, onSync, syncToken, onRedraw, onWeatherChange });
                }
                const handled = handleObResult(res, isWelcome, m0, chatId0, epoch0);
                if (isWelcome && usedFallback && handled.ok && handled.inner && handled.inner.openNewChat === true && hasChatOf(api)) {
                    const wantEp = (typeof handled.inner.chatEpoch === 'number' && Number.isFinite(handled.inner.chatEpoch))
                        ? handled.inner.chatEpoch
                        : epoch0;
                    const curEp = api.state ? api.state.chatEpoch : 0;
                    if (curEp === wantEp) {
                        const hm = api.state && api.state.memory ? api.state.memory.mem : null;
                        const hid = activeChatIdOf(api);
                        const hRes = typeof api.openNewChatSetup === 'function'
                            ? await api.openNewChatSetup({ auto: false, fromWelcome: true, chatEpoch: wantEp })
                            : await openNewChatSetup(api, { auto: false, fromWelcome: true, chatEpoch: wantEp, onOpenManager, onSync, syncToken, onRedraw, onWeatherChange });
                        handleObResult(hRes, false, hm, hid, wantEp);
                    }
                }
            } catch (err) {
                safeToast('error', (err && err.message) || err, api);
            } finally {
                if (b.dataset) delete b.dataset.obBusy;
                b.disabled = (!isWelcome && isNewChatBtn && !hasChatOf(api));
            }
            return;
        }
        if (u === 'storysetup') {
            if (b.disabled) return;
            const alive = makeAlive(api);
            b.disabled = true;
            try {
                if (typeof api.openStorySetup === 'function') await api.openStorySetup();
                else await openStorySetup(api);
                if (alive()) { onSync(); if (onRedraw) onRedraw(); }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api);
            } finally { b.disabled = false; }
            return;
        }
        if (u === 'detectstyle' || u === 'extractlocked' || u === 'suggestfeeds' || u === 'imgstyle') {
            if (b.disabled || !(api.state && api.state.memory && api.state.memory.mem)) return;
            const map = {
                detectstyle: ['style', '✨ Detect narrative style', 'Proposes narrative style dials matching this story.'],
                extractlocked: ['lockedPlot', '✨ Extract locked plot lines', 'Finds unresolved plot lines to lock with safe non-spoiler labels.'],
                suggestfeeds: ['sharedFeeds', '✨ Suggest shared feeds', 'Proposes schedules and focus angles for shared feeds (OFF until enabled).'],
                imgstyle: ['imageStyle', '✨ Suggest image style', 'Proposes a shared visual style prompt for generated pictures.'],
            };
            const [kind, title, subtitle] = map[u];
            const alive = makeAlive(api);
            b.disabled = true;
            try {
                const pOpts = kind === 'sharedFeeds' ? { title, subtitle, forceOff: true } : { title, subtitle };
                const res = await openAiPropose(api, kind, pOpts);
                if (alive() && res && (res.applied || res.undone)) { onSync(); if (onRedraw) onRedraw(); }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api);
            } finally { b.disabled = false; }
            return;
        }
        if (u === 'homereset') {
            const M = api.state.memory; const m0 = M && M.mem; if (!m0) return;
            const epoch = api.state.chatEpoch;
            if (!(await confirmDialog('Reset home screen folders to the default layout for this chat?'))) return;
            if (api.state.chatEpoch !== epoch || M.mem !== m0) return;
            if (typeof api.resetHomeLayout === 'function') api.resetHomeLayout();
            else { delete m0.homeLayout; M.save(); api.rebuildEngine(); api.refreshPopout(); }
            toastr.success('Home screen folders reset.', 'Phone Sim');
            return;
        }
        if (u === 'memrun') {
            e.preventDefault();
            if (b.disabled) return;
            const epoch = api.state.chatEpoch; const m0 = api.state.memory && api.state.memory.mem;
            b.disabled = true;
            let n = 0;
            try { n = await api.runMemories({ force: true, manual: true }); }
            finally { b.disabled = false; }
            if (api.state.chatEpoch !== epoch || (api.state.memory && api.state.memory.mem) !== m0) return;
            if (api.redrawBudget) api.redrawBudget();
            if (onRedraw && n) onRedraw();
            const w = wrap.querySelector('[data-memwho]');
            if (w) w.textContent = n ? `${n} memor${n === 1 ? 'y' : 'ies'} ${api.S().memories.approve ? 'waiting for approval' : 'written'}.` : 'Nothing new to remember (switch Memories on for someone in the scene first).';
            return;
        }
        if (u === 'offrun') {
            e.preventDefault();
            const epoch = api.state.chatEpoch; const m0 = api.state.memory && api.state.memory.mem;
            const n = await api.runOffscreenLife({ force: true, manual: true });
            if (api.state.chatEpoch !== epoch || (api.state.memory && api.state.memory.mem) !== m0) return;
            const w = wrap.querySelector('[data-offwho]');
            if (w) w.textContent = n ? `Ran for ${n}.` : 'Nobody is off-screen long enough yet.';
            if (api.redrawBudget) api.redrawBudget();
            return;
        }
        if (u === 'wvrun' || u === 'wvtailor' || u === 'wvdefault') {
            e.preventDefault();
            const ta = wrap.querySelector('[data-s="worldVoice.prompt"]'); const w = wrap.querySelector('[data-wvwho]');
            if (u === 'wvdefault') { if (ta) { ta.value = DEFAULT_WORLD_PROMPT; ta.dispatchEvent(new Event('change', { bubbles: true })); } return; }
            const epoch = api.state.chatEpoch; const m0 = api.state.memory && api.state.memory.mem; const b = e.target.closest('button'); if (b) b.disabled = true;
            try {
                if (u === 'wvrun') { const n = await api.runWorldVoice({ manual: true }); if (api.state.chatEpoch !== epoch || (api.state.memory && api.state.memory.mem) !== m0) return; if (w) w.textContent = n ? `${n} new.` : 'Nothing new this time.'; if (api.redrawBudget) api.redrawBudget(); }
                else { const v = await api.tailorWorldVoicePrompt(ta ? ta.value : ''); if (api.state.chatEpoch !== epoch || (api.state.memory && api.state.memory.mem) !== m0) return; if (v && ta) { ta.value = v; ta.dispatchEvent(new Event('change', { bubbles: true })); if (w) w.textContent = 'Brief tailored; edit it as you like.'; } else if (w) w.textContent = 'No brief came back.'; }
            } finally { if (b) b.disabled = false; }
            return;
        }
        if (u === 'offdayrun') {
            e.preventDefault();
            const w = wrap.querySelector('[data-offdaywho]');
            const m0 = api.state.memory && api.state.memory.mem;
            const curDay = Number((m0 && m0.clock && m0.clock.day) || 1);
            if (!m0) { if (w) w.textContent = 'Open a chat first.'; return; }
            if (curDay <= 1) { if (w) w.textContent = 'Starts on Day 2 (summarizes the previous story day).'; return; }
            const epoch = api.state.chatEpoch;
            const st = {};
            if (w) w.textContent = 'Running…';
            const n = await api.offscreenDay(curDay, { manual: true, _status: st });
            if (api.state.chatEpoch !== epoch || (api.state.memory && api.state.memory.mem) !== m0) return;
            if (w) {
                if (st.busy) w.textContent = 'Daily summary is already running.';
                else if (n) w.textContent = `Summarized Day ${curDay - 1} for ${n}${st.error ? ` (some failed: ${st.error})` : ''}.`;
                else if (st.budget) w.textContent = 'Blocked by token budget.';
                else if (st.error) w.textContent = `Failed: ${st.error}`;
                else w.textContent = `Nobody left to summarize for Day ${curDay - 1}.`;
            }
            if (api.redrawBudget) api.redrawBudget();
        }
    });
}

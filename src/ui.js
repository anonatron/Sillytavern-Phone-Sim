// Thin Extensions drawer + unified 6-hub Phone Sim Studio (cast, 5-tab character editor,
// groups, plot, automations, continuity, apps, pictures, budget & global settings).
import { esc, slug, safeColor, GROUP_VIBES } from './engine.js';
import { emptyMemory, sanitizeJsonObject } from './memory.js';
import { validateAppCode } from './app-patch.js';
import { renderWorldTab, renderEventsTab } from './ui-plot.js';
import { renderQuestsTab, renderLoreTab } from './ui-lore.js';
import { renderImagesTab } from './ui-images.js';
import { profileKindBar, profileIdentityBlocks, profilePeopleBlocks, profileAutonomyBlocks, profileChange, profileClick, renderNetworksTab, openFillPopup } from './ui-profiles.js';
import { peopleSection, peopleChange, peopleClick, duplicatesNote, duplicatesClick } from './ui-people.js';
import { kindIcon, kindOf, paletteFrom } from './profiles.js';
import { renderAppsTab, installedChips } from './ui-apps.js';
import { renderCopilotTab } from './ui-copilot.js';
import { enhanceAssist, pruneAssistUndo } from './ui-assist.js';
import { watcherPanel, watcherClick, watcherChange, relHistorySection } from './ui-watcher.js';
import { canonPanel, canonClick, canonChange, canonFocusOut } from './ui-canon.js';
import { npcPanel, npcClick, npcChange } from './ui-npcs.js';
import { renderWebTab, psychSection, psychChange, psychClick } from './ui-web.js';
import { pinDiff } from './watcher.js';
import { scrubAliases } from './names.js';
import { mountBudgetStrip, renderCostCenterTab, estBadge, estTitle } from './ui-budget.js';
import { bindTooltips, captureUiState, restoreUiState, bindDetailsMemory, resetBtn } from './ui-helpers.js';
import { STUDIO_HUBS, SCOPE_OPTIONS, hubById, resolveRoute, parseJump, searchStudio, revealSearchTarget, confirmDialog, isHiddenMystery, containsHiddenSpoiler, redactPathForAuthor, hiddenMysteryIds } from './ui-studio.js';
import { renderOverviewTab } from './ui-inbox.js';
import { renderLedgerTab, renderMemoriesBody, namesOverviewHtml, renderStateTab } from './ui-state.js';
import {
    drawerHtml, apiSettingsHtml, styleNarratorHtml, weatherSettingsHtml, displaySettingsHtml,
    integrationsSettingsHtml, libraryDataHtml, automationsSettingsHtml, autosHtml,
    memoriesSettingsHtml, namesSecretsHtml, npcAdvHtml, appsSettingsHtml, picturesSettingsHtml,
    syncSettingsContainer, syncNewChatButtons, markOverridesIn, bindProfileDropdowns, bindSettingsEvents,
} from './ui-settings.js';
import {
    renderThemeStudio, phoneLookSectionHtml,
    handlePhoneLookChange, handlePhoneLookClick, handlePhoneLookFocusOut,
} from './ui-theme.js';
import { openAiPropose, renderUndoBarHtml, bindUndoBar, hasOverriddenApiMethod, safeText, safeToast, isHiddenProfile } from './ui-propose.js';
import { openStorySetup, setupBannerHtml, handleSetupBannerClick } from './ui-setup.js';
import { openWelcomeWalkthrough, openNewChatSetup, syncOnboardingPopups } from './ui-onboarding.js';
import { renderWeatherTools, renderHotlinesPanel } from './ui-world-tools.js';
import {
    renderImmersionPanel, renderOptInAppsPanel, phoneOptInSectionHtml, phoneLockedAppsSectionHtml,
    handlePhoneOptInChange, handlePhoneOptInClick,
} from './ui-immersion.js';
import { normalizeNarrativeProfile } from './narrative-handoff.js';
import {
    narrativeSectionHtml, narrativeSectionMode, refreshNarrativeSection,
    handleNarrativeInput, handleNarrativeChange, handleNarrativeClick,
} from './ui-narrative.js';

const ctx = () => SillyTavern.getContext();
let API = null;
let activeStudio = null;
const openStudios = new Set();
let _studioSeq = 0;
let _syncSeq = 0;

const FX = ['RAIN', 'SNOW', 'TEARS', 'BROKEN', 'HACK', 'GLITCH', 'EMO', 'FIGHT', 'LOWBATT', 'NOSIGNAL'];
export const CHAR_TABS = [
    ['identity', '🪪 Identity & Voice'],
    ['people', '👥 People & Psychology'],
    ['phone', '📱 Phone & Look'],
    ['autonomy', '⚡ Autonomy & Memories'],
    ['data', '🗄 Data'],
];
const UI_MODE_KEY = 'phx-ui-mode';
const readUiMode = () => { try { return localStorage.getItem(UI_MODE_KEY) === 'advanced' ? 'advanced' : 'simple'; } catch (e) { return 'simple'; } };
const writeUiMode = v => { try { localStorage.setItem(UI_MODE_KEY, v === 'advanced' ? 'advanced' : 'simple'); } catch (e) { /* */ } };
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const KV_KEYS = new Set(['rel', 'nick', 'num']);
const PROFILE_ACTS = new Set(['enttype', 'mydevelop', 'mybrief', 'newmystery', 'addnet', 'outnow', 'aifill', 'gencontacts']);
const clearProposalUndo = api => {
    if (api && api.state && api.state.proposalUndo && typeof api.state.proposalUndo.clear === 'function') api.state.proposalUndo.clear();
    else if (api && api.propose && typeof api.propose.clearUndo === 'function') api.propose.clearUndo();
};
const UP_NAMES = Object.assign(Object.create(null), { avatar: 'profile__avatar', bgDay: 'profile__wallpaper-day', bgNight: 'profile__wallpaper-night' });
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const textToKv = t => Object.fromEntries(String(t || '').split('\n').map(l => l.split('=')).filter(p => p.length >= 2 && p[0].trim()).map(p => [slug(p[0]), p.slice(1).join('=').trim()]).filter(([k]) => k && !BAD_KEYS.has(k)));
const hexOf = c => { const m = String(c || '').match(/#([0-9a-f]{6})/i); if (m) return '#' + m[1]; const r = String(c || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/); return r ? '#' + [r[1], r[2], r[3]].map(n => (+n).toString(16).padStart(2, '0')).join('') : '#5aa9ff'; };
const stripSecretKeys = (o, path = []) => {
    if (!o || typeof o !== 'object') return o;
    for (const k of Object.keys(o)) {
        const cp = [...path, k];
        if (k === 'customKey' || k === 'apiKey' || k === 'customUrl' || (cp.length === 2 && cp[0] === 'vision' && cp[1] === 'check')) delete o[k];
        else stripSecretKeys(o[k], cp);
    }
    return o;
};
function validateLibrary(j) {
    if (!isPlain(j)) throw new Error('Expected a JSON object.');
    sanitizeJsonObject(j);
    if (!Array.isArray(j.characters) || !j.characters.every(isPlain)) throw new Error('Expected a "characters" array of objects.');
    if (j.groups !== undefined && (!Array.isArray(j.groups) || !j.groups.every(isPlain))) throw new Error('Expected "groups" to be an array of objects.');
    if (j.apps !== undefined && (!Array.isArray(j.apps) || !j.apps.every(isPlain))) throw new Error('Expected "apps" to be an array of objects.');
    return j;
}

function collapseSections(root) {
    const box = root.querySelector('.inline-drawer-content'); if (!box) return;
    let saved = Object.create(null);
    try { const raw = JSON.parse(localStorage.getItem('phx-drawer-open') || '{}'); if (raw && typeof raw === 'object') Object.assign(saved, raw); } catch (e) { /* */ }
    let cur = null;
    for (const el of [...box.children]) {
        if (el.tagName === 'H4') {
            const d = document.createElement('details'); d.className = 'phx-dsec';
            const key = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40);
            d.dataset.key = key;
            d.open = hasOwn(saved, key) ? !!saved[key] : /Budget|Cost Center/.test(key);
            const sm = document.createElement('summary'); sm.innerHTML = el.innerHTML;
            d.appendChild(sm); el.replaceWith(d); cur = d; continue;
        }
        if (cur) cur.appendChild(el);
    }
    box.addEventListener('toggle', e => {
        const d = e.target; if (!d || !d.classList || !d.classList.contains('phx-dsec')) return;
        saved[d.dataset.key] = d.open;
        try { localStorage.setItem('phx-drawer-open', JSON.stringify(saved)); } catch (x) { /* */ }
    }, true);
}

function refreshStudiosOnOverrideClear(key = '') {
    for (const st of [...openStudios]) {
        if (st && typeof st.onOverrideClear === 'function') { try { st.onOverrideClear(key); } catch (e) { /* */ } }
    }
}

function refreshStudiosThemePreview() {
    for (const st of [...openStudios]) {
        if (st && typeof st.refreshThemePreview === 'function') { try { st.refreshThemePreview(); } catch (e) { /* */ } }
    }
}

function refreshStudiosWeather() {
    for (const st of [...openStudios]) {
        if (st && typeof st.refreshWeather === 'function') { try { st.refreshWeather(); } catch (e) { /* */ } }
    }
}

function refreshStaleStudios(except = null) {
    for (const st of [...openStudios]) {
        if (st && st !== except && typeof st.redrawIfStale === 'function') {
            try { st.redrawIfStale(); } catch (e) { /* */ }
        }
    }
}

/** Re-read every drawer and open-Studio settings control from `api.S()`. */
export function syncSettingsUi() {
    if (!API) return;
    _syncSeq++;
    for (const st of [...openStudios]) {
        if (st && typeof st.checkChat === 'function') { try { st.checkChat(); } catch (e) { /* */ } }
    }
    pruneAssistUndo();
    const wrap = typeof document !== 'undefined' ? document.getElementById('phx-settings-root') : null;
    if (wrap) syncSettingsContainer(wrap, API);
    if (activeStudio && activeStudio.root) syncSettingsContainer(activeStudio.root, API);
    for (const st of [...openStudios]) {
        if (st && typeof st.syncPhoneLook === 'function') { try { st.syncPhoneLook(); } catch (e) { /* */ } }
        if (st && typeof st.syncNarrative === 'function') { try { st.syncNarrative(); } catch (e) { /* */ } }
    }
    try { syncOnboardingPopups(); } catch (_e) { /* */ }
}

function openOrNavigateManager(fid, o = {}) {
    const st = activeStudio;
    if (st && openStudios.has(st) && !(typeof st.isClosed === 'function' && st.isClosed()) && typeof st.navigate === 'function') {
        return st.navigate(Object.assign({}, o, fid ? { charId: fid } : {}));
    }
    return openManager(fid, o);
}

function ensureOnboardingOpeners(api, { onlyMissing = false } = {}) {
    if (!api || typeof api.registerOnboardingOpeners !== 'function') return;
    let needWelcome = true;
    let needNewChat = true;
    if (onlyMissing && typeof api.getOnboardingOpeners === 'function') {
        try {
            const cur = api.getOnboardingOpeners();
            needWelcome = !(cur && typeof cur.welcome === 'function');
            needNewChat = !(cur && typeof cur.newChat === 'function');
        } catch (_e) { /* register both */ }
    }
    if (!needWelcome && !needNewChat) return;
    const patch = {};
    if (needWelcome) {
        patch.welcome = (apiRef, o) => openWelcomeWalkthrough(apiRef, Object.assign({}, o, {
            markSeen: false,
            onOpenManager: openOrNavigateManager,
            onSync: syncSettingsUi,
            syncToken: () => _syncSeq,
            onRedraw: () => refreshStaleStudios(null),
            onPhoneLookChange: refreshStudiosThemePreview,
        }));
    }
    if (needNewChat) {
        patch.newChat = (apiRef, o) => openNewChatSetup(apiRef, Object.assign({}, o, {
            onOpenManager: openOrNavigateManager,
            onSync: syncSettingsUi,
            syncToken: () => _syncSeq,
            onRedraw: () => refreshStaleStudios(null),
            onWeatherChange: refreshStudiosWeather,
        }));
    }
    try { api.registerOnboardingOpeners(patch); } catch (_e) { /* */ }
}

export async function initSettingsUi(api) {
    API = api;
    if (typeof api.registerStorySetupOpener === 'function') {
        try { api.registerStorySetupOpener(openStorySetup); } catch (_e) { /* */ }
    }
    ensureOnboardingOpeners(api);
    const s = api.S();
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host) return;
    const wrap = document.createElement('div');
    wrap.id = 'phx-settings-root';
    wrap.innerHTML = drawerHtml(s, api);
    host.appendChild(wrap);
    collapseSections(wrap);
    const autosDraw = () => {
        const target = activeStudio && activeStudio.root ? activeStudio.root.querySelector('#phx-autos') : null;
        if (target) target.innerHTML = autosHtml(api);
    };
    API.redrawAutos = autosDraw;
    bindSettingsEvents(wrap, api, { onSync: syncSettingsUi, syncToken: () => _syncSeq, onOpenManager: openManager, onRedraw: () => refreshStaleStudios(null), onAutosDraw: autosDraw, onOverrideClear: refreshStudiosOnOverrideClear, onPhoneLookChange: refreshStudiosThemePreview, onWeatherChange: refreshStudiosWeather });
    bindTooltips(wrap);
    enhanceAssist(wrap, api);
    const budgetDraw = mountBudgetStrip(wrap.querySelector('#phx-budget'), api, { onOpen: sub => openManager(null, { tab: 'costs', costSub: sub }) });
    API.redrawBudget = (opts = {}) => {
        try {
            if (budgetDraw) budgetDraw();
            if (!(opts && opts.skipAutos)) autosDraw();
            const ix = (api.state.memory && api.state.memory.mem && api.NOTIF) ? api.NOTIF.pendingInboxCount(api.state.memory.mem) : 0;
            wrap.querySelectorAll('[data-inbox-badge]').forEach(el => { el.textContent = ix ? String(ix) : ''; el.hidden = !ix; });
        } catch (x) { /* */ }
    };
    bindProfileDropdowns(wrap, api, { onSync: syncSettingsUi });
    syncSettingsUi();
    if (typeof api.ensureWandMenu === 'function') api.ensureWandMenu();
}

/** Reset the current chat's memory cleanly via `emptyMemory()`, preserving `chatId`. */
export function wipeChatMemory(api) {
    const M = api && api.state && api.state.memory;
    if (!M || !M.mem) return false;
    const chatId = M.mem.chatId;
    const fresh = emptyMemory(chatId);
    Object.keys(M.mem).forEach(k => delete M.mem[k]);
    Object.assign(M.mem, fresh);
    if (typeof api.resetChatTransientState === 'function') {
        api.resetChatTransientState({ resetScope: true, keepOtherChatUndo: chatId || '' });
    } else {
        api.state.chatEpoch = (Number(api.state.chatEpoch) || 0) + 1;
        api.state.popScreens = Object.create(null);
        api.state.sceneCache = null;
        api.state.promptLog = [];
        api.state.spend = null;
        api.state.pendingAfterReply = false;
        if (api.state.scriptCache && typeof api.state.scriptCache.clear === 'function') api.state.scriptCache.clear();
        if (Array.isArray(api.state.undo)) api.state.undo = api.state.undo.filter(x => x && x.chatId && x.chatId !== chatId);
        clearProposalUndo(api);
        if (api.state.pop) Object.assign(api.state.pop, { pov: '', ckey: null, key: null, screen: null, activeScreen: null });
    }
    for (const st of [...openStudios]) {
        if (st && typeof st.cleanupHost === 'function') { try { st.cleanupHost(); } catch (e) { /* */ } }
    }
    M.save();
    api.rebuildEngine();
    api.refreshPopout();
    api.decorateAll();
    syncSettingsUi();
    api.updateInjection({ skipBadge: true });
    if (typeof api.updateBadge === 'function') api.updateBadge();
    if (api.redrawBudget) api.redrawBudget();
    return true;
}

/* ------------------------------------------------------------------ 5-tab Character editor */
export function characterEditorHtml(sel, api, charTab = 'identity', { idSuffix = '', openMap = null, narrPreviewTab = 'pov' } = {}) {
    const M = api.state.memory; const m = M.mem; const e = api.E(); const s = api.S();
    const c = sel && hasOwn(m.cast, sel) ? m.cast[sel] : null;
    if (!c) return '<small>Pick a character on the left, or add one.</small>';
    const full = e.charById(sel);
    const kind = kindOf(c);
    const isEntity = kind === 'entity';
    const hasPhone = c.hasPhone !== false && !isEntity;
    const ph = hasPhone ? M.phone(sel) : { apps: [] };
    const cObj = Object.assign({}, c, { id: sel, name: c.name || full.name });
    const lib = api.library();
    const bunnyOn = !!(s.integrations && s.integrations.bunnymo && s.integrations.bunnymo.enabled);
    const tab = CHAR_TABS.some(([k]) => k === charTab) ? charTab : 'identity';

    let pane = '';
    if (tab === 'identity') {
        pane = `
          ${profileIdentityBlocks(cObj, m, api)}
          <div class="phx-grid2">
            <label>Other names (comma) <input class="text_pole" data-f="aliases" value="${esc((c.aliases || []).join(', '))}"></label>
            <label>Icon emoji <input class="text_pole" data-f="emoji" value="${esc(c.emoji || '')}"></label>
            <label>Role <small>(${isEntity ? 'e.g. city transit, café' : 'barista, rival’s manager…'})</small><input class="text_pole" data-f="role" value="${esc(c.role || '')}"></label>
            ${isEntity ? '' : `<label>Hangs out at <small>(places, comma)</small><input class="text_pole" data-f="places" value="${esc(c.places || '')}" placeholder="the café on 5th, the gym"></label>`}
            ${isEntity ? '' : `<label>Birthday <small>(MM-DD or YYYY-MM-DD; shows in their friends' calendars)</small><input class="text_pole" data-f="birthday" maxlength="24" value="${esc(c.birthday || '')}" placeholder="MM-DD"></label>`}
            <label>${isEntity ? 'Based in' : 'Lives in'} <small>(city or area, for local news)</small><input class="text_pole" data-f="area" value="${esc(c.area || '')}"></label>
          </div>
          ${isEntity
              ? (isHiddenProfile(c)
                  ? '<div class="phx-nr-masked" data-nr-masked="1" data-nr-entity-masked="1"><small class="phx-dim">🔒 How they write is hidden for this spoiler-safe profile.</small></div>'
                  : `<label>How they write (voice, emoji/kaomoji habits) <textarea class="text_pole" rows="2" data-f="texting" data-nr-char="${esc(sel)}">${esc(c.texting || '')}</textarea></label>`)
              : narrativeSectionHtml(cObj, m, api, { idSuffix, openMap, previewTab: narrPreviewTab })}
          <label>Who they are (private, used by the phone AI) <textarea class="text_pole" rows="2" data-f="bio">${esc(c.bio || '')}</textarea></label>
          <label>Public bio <small>(shown on contact cards, social profiles, and public feeds; blank = hidden)</small><textarea class="text_pole" rows="2" data-f="publicBio">${esc(c.publicBio || '')}</textarea></label>
          ${isEntity ? '' : `<label>Look, for pictures (hair, eyes, build, usual clothes) <textarea class="text_pole" rows="2" data-f="look" placeholder="1girl/1boy, Name (Franchise), adult woman/man, 2 distinctive features, casual clothes… Blank = the phone AI fills it from the story when pictures are on">${esc(c.look || '')}</textarea></label>`}
          ${bunnyOn && !isEntity ? `<label>🐰 BunnyMo tags <small>(found in chat or lorebooks, or your own)</small><textarea class="text_pole" rows="2" data-f="tags" placeholder="<SPECIES:Human>, <DERE:Kuudere>, …">${esc(c.tags || '')}</textarea></label>` : ''}
          ${isEntity ? '' : secretSection(cObj, m)}`;
    } else if (tab === 'people') {
        pane = `
          ${profilePeopleBlocks(cObj, m, api, { showGroups: hasPhone })}
          ${isEntity ? '<small class="phx-dim">Entities connect through networks and outreach; personal relationships and psychology are hidden.</small>' : `
            ${peopleSection(cObj, m, api)}
            ${relHistorySection(cObj, M, api)}
            ${psychSection(cObj, m, api, api.psychologyOn ? api.psychologyOn() : false)}`}`;
    } else if (tab === 'phone') {
        const upId = k => `phx-ch${idSuffix}-${k}-${String(sel).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        const upField = (k, label, val, phPath) => `<div class="phx-fld"><div class="phx-fld-head"><label for="${esc(upId(k))}">${label}</label></div><span class="phx-row"><input class="text_pole" id="${esc(upId(k))}" data-f="${k}" value="${esc(val || '')}" placeholder="${esc(phPath.replace('{id}', sel))}"><button type="button" class="menu_button" data-up="${k}">⬆</button></span></div>`;
        pane = `
          <div class="phx-grid2">
            ${upField('avatar', isEntity ? 'Avatar / logo' : 'Portrait', c.avatar, s.paths.avatar)}
            ${hasPhone ? `<label>Secure work portal <input class="text_pole" data-f="work" value="${esc(c.work || full.work || '')}"></label>
            ${upField('bgDay', 'Wallpaper (day)', c.bgDay, s.paths.bgDay)}
            ${upField('bgNight', 'Wallpaper (night)', c.bgNight, s.paths.bgNight)}` : ''}
            <label class="checkbox_label phx-span2"><input type="checkbox" data-upall> ⬆ uploads go to the library for every chat (otherwise this chat only)</label>
            <small class="phx-span2 phx-dim phx-break">Pictures: <code>${esc(api.imageFolder(sel, 'chat'))}/${esc(sel)}__…</code> · library <code>PhoneSim_library/${esc(sel)}__…</code>. Variants: <code>__night</code>, <code>__rain</code>, app id, event id, or quest stage.</small>
            ${hasPhone ? `<label>Their bubbles (others) <input type="color" data-col="l" value="${hexOf(full.palette.leftBorder)}"></label>
            <label>Own bubbles <input type="color" data-col="r" value="${hexOf(full.palette.rightBorder)}"></label>` : ''}
          </div>
          ${s.images.enabled ? `<div class="phx-row"><button type="button" class="menu_button" data-act="genportrait">🎨 Generate portrait</button>${hasPhone ? '<button type="button" class="menu_button" data-act="genwall">🎨 Generate wallpaper</button>' : ''}</div>` : ''}
          ${hasPhone ? `
            <div class="phx-grid2">
              <label>Screen effects on this phone <select class="text_pole" data-f="fxMode">${['', 'on', 'off'].map(v => `<option value="${v}" ${(c.fxMode || '') === v ? 'selected' : ''}>${v === '' ? 'Use the global switch' : v === 'on' ? 'Always on' : 'Always off'}</option>`).join('')}</select></label>
              <label>Texts/calls from this phone count as story <select class="text_pole" data-f="countTexts">${['', 'yes', 'no'].map(v => `<option value="${v}" ${(c.countTexts || '') === v ? 'selected' : ''}>${v === '' ? 'Use the global setting' : v === 'yes' ? 'Yes' : 'No'}</option>`).join('')}</select></label>
            </div>
            <label>Always-on screen effects <span class="phx-chips">${[...FX, ...Object.keys(lib.overlayFiles || {})].filter((v, i, a) => a.indexOf(v) === i).map(f => `<label><input type="checkbox" data-fx="${esc(f)}" ${(c.overlays || []).includes(f) ? 'checked' : ''}>${esc(f)}</label>`).join('')}</span></label>
            ${phoneLookSectionHtml(sel, api, { idSuffix, openMap })}
            ${phoneOptInSectionHtml(sel, api, { idSuffix, openMap })}
            ${phoneLockedAppsSectionHtml(sel, api, { idSuffix, openMap })}
            <div class="phx-row" style="margin-top:8px"><h4 style="margin:0;flex:1">Apps on ${esc(full.name)}’s phone</h4><button type="button" class="menu_button phx-mini" data-jump="apps:apps">📲 Open Apps Studio</button></div>
            ${installedChips(api, sel)}
            <div class="phx-apps">${(ph.apps || []).map((a, i) => `<div class="phx-app-row"><span class="phx-app-ic" style="background:${esc(safeColor(a.color, '#64748b'))}">${esc(a.icon)}</span><b>${esc(a.label)}</b><small>${esc(a.about || (a.html ? 'AI app' : a.type || ''))}</small>
                <button type="button" class="menu_button phx-mini" data-app-edit="${i}">Edit</button><button type="button" class="menu_button phx-mini phx-red" data-app-del="${i}">🗑</button></div>`).join('') || '<small class="phx-dim">Only the standard apps so far.</small>'}</div>
            <div class="phx-row"><input class="text_pole" data-appreq placeholder="Describe an app (blank = AI picks from personality)"><button type="button" class="menu_button" data-act="buildapp" title="${esc(estTitle(api, 'apps', { multiCallNote: 'up to 4 calls (1 + up to 3 continuations)' }))}">✨ Build app</button></div>
            <div>${estBadge(api, 'apps', { showMulti: true, multiCallNote: 'up to 4 calls' })}</div>
            <div class="phx-row"><button type="button" class="menu_button" data-act="refreshapps" title="${esc(estTitle(api, 'appfill'))}">🔄 Refresh app content</button>${estBadge(api, 'appfill')}<button type="button" class="menu_button" data-act="openphone">📱 Open this phone</button></div>
          ` : `<div class="phx-note"><small>${isEntity ? 'Entities have no phone screen — only their avatar/logo is configured here.' : 'This profile has no phone screen (tick “Has a phone profile” above to configure wallpapers, bubbles, screen effects, and apps). Character Memories remain available under Autonomy &amp; Memories.'}</small></div>`}`;
    } else if (tab === 'autonomy') {
        pane = `
          ${profileAutonomyBlocks(cObj, m, api)}
          <div class="phx-row" style="margin-top:8px">
            <button type="button" class="menu_button" data-act="profrules">⚡ New rule for ${esc(full.name)} <small>(${(m.rules || []).filter(r => r.scope && r.scope.kind === 'profile' && r.scope.id === sel).length} so far)</small></button>
            <button type="button" class="menu_button" data-act="charlore">🗂 Lorebook settings for ${esc(full.name)}</button>
          </div>`;
    } else {
        const chats = hasPhone ? api.phoneChats(sel) : [];
        const hiddenN = Object.keys(((m.hiddenChats || {})[sel]) || {}).length;
        pane = `
          <div class="phx-sec">
            <b>Profile identifier</b>
            <div class="phx-row phx-idrow" style="margin-top:4px"><small class="phx-dim phx-break">Id: <code>${esc(sel)}</code></small><input class="text_pole" data-rekeyid value="${esc(sel)}" style="max-width:14em"><button type="button" class="menu_button phx-mini" data-act="rekey">Change id</button>${api.staleIds().find(x => x.id === sel) ? ' <small class="phx-warn">⚠ left over from an earlier name</small>' : ''}</div>
            <small class="phx-dim">Used for file names (<code>${esc(sel)}__…</code>), chat keys, and AI lists.</small>
          </div>
          ${hasPhone ? `<details class="phx-sec" data-dkey="char-chats:${esc(sel)}" open><summary><b>💬 Chats on ${esc(full.name)}’s phone</b> <small>${chats.length}</small></summary>
            ${chats.map(ch => `<div class="phx-chatrow"><span style="flex:1"><b>${esc(ch.title)}</b><br><small>${ch.count} message${ch.count === 1 ? '' : 's'}${ch.stamp ? ' · last ' + esc(ch.stamp) : ''}${ch.last ? ' · “' + esc(String(ch.last.text).slice(0, 50)) + '”' : ''}</small></span><button type="button" class="menu_button phx-mini" data-delchat="${esc(ch.ckey)}" title="Only this phone; others keep their copy">🗑 This phone</button><button type="button" class="menu_button phx-mini phx-red" data-delchatall="${esc(ch.ckey)}" title="Every member's phone">🗑 Everyone</button></div>`).join('') || '<small class="phx-dim">No chats yet.</small>'}
            ${hiddenN ? `<div class="phx-row"><small style="flex:1">${hiddenN} deleted chat(s) hidden on this phone.</small><button type="button" class="menu_button phx-mini" data-act="restorechats">↺ Bring them back</button></div>` : ''}
            <small class="phx-dim">Deleting never changes your story messages.</small></details>` : ''}
          <details class="phx-danger" data-dkey="char-danger:${esc(sel)}" open><summary>Reset or delete ${esc(full.name)}</summary>
            <small>Your story messages are never changed. Narrator-made phone screens are only hidden from the phones.</small>
            ${hasPhone ? `<div class="phx-row" style="margin:6px 0"><button type="button" class="menu_button" data-reset="history">Clear texts &amp; calls</button><button type="button" class="menu_button" data-reset="apps">Clear apps &amp; app content</button><button type="button" class="menu_button" data-reset="all">Clear everything but the profile</button></div>` : ''}
            <div class="phx-row" style="margin-top:6px"><button type="button" class="menu_button phx-red" data-act="delete">Delete ${esc(full.name)} from this chat</button><label class="checkbox_label"><input type="checkbox" data-blockrejoin> Don’t add them back automatically</label></div>
          </details>`;
    }

    return `
      ${c.pending ? `<div class="phx-note">🆕 Found in the story. Keep ${esc(full.name)} in the cast? <button type="button" class="menu_button phx-mini" data-act="keepone">✓ Keep</button><button type="button" class="menu_button phx-mini" data-act="dismissone">✕ Dismiss</button></div>` : ''}
      <div class="phx-row"><img class="phx-big-ava" src="${esc(e.avatarUrl(full))}" alt="" data-hide-err="vis"><div style="flex:1;min-width:0">
        <div class="phx-grid2">
          <label>Name <input class="text_pole" data-f="name" value="${esc(c.name || full.name)}"></label>
          <label>Chat handle <input class="text_pole" data-f="handle" value="${esc(c.handle || full.handle)}"></label>
        </div>
        ${isEntity ? '' : `<label class="checkbox_label"><input type="checkbox" data-f="hasPhone" ${c.hasPhone !== false ? 'checked' : ''}> Has a phone profile (shows up as a phone you can open)</label>`}
      </div></div>
      ${profileKindBar(cObj)}
      <div class="phx-ctabs" role="tablist">${CHAR_TABS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${tab === k ? 'true' : 'false'}" class="menu_button phx-mini ${tab === k ? 'is-on' : ''}" data-ctab="${k}">${l}</button>`).join('')}</div>
      <div class="phx-ctab-body" data-ctab-pane="${esc(tab)}">${pane}</div>
      <small class="phx-dim" style="display:block;margin-top:8px">Saved to this chat’s phone memory. Edited profiles are locked so the phone AI only fills blank fields.</small>`;
}

/* ------------------------------------------------------------------ Studio popup */
/** Build a `navigate()` route request from `plotUi.openTab(tab, extra, more)` before chat-availability redirection. */
export function buildOpenTabRequest(t, extra, more = null) {
    const req = Object.assign({}, more && typeof more === 'object' ? more : {}, { tab: t });
    if (extra !== undefined && extra !== null) {
        const r = resolveRoute(req, { hasChat: true });
        if (r.sub === 'costs') req.costSub = extra;
        else if (r.sub === 'events') req.event = extra;
        else if (r.sub === 'quests') req.arcSub = extra;
        else if (r.sub === 'immersion') req.immSub = extra;
        else if (r.sub === 'apps') req.app = extra;
        else if (r.sub === 'images') req.picView = extra;
        else req.sub = extra;
    }
    return req;
}

export async function openManager(focusId, opts = {}) {
    const api = API || (typeof window !== 'undefined' ? window.PhoneSim : null);
    if (!api) return;
    API = api;
    if (typeof api.registerStorySetupOpener === 'function' && !(typeof api.getStorySetupOpener === 'function' && api.getStorySetupOpener())) {
        try { api.registerStorySetupOpener(openStorySetup); } catch (_e) { /* */ }
    }
    ensureOnboardingOpeners(api, { onlyMissing: true });
    const M = api.state.memory;
    const hasChatNow = () => !!(M && M.mem);
    if (!hasChatNow()) api.state.settingsScope = 'global';

    const initRoute = resolveRoute(opts, { hasChat: hasChatNow(), focusId });
    const root = document.createElement('div');
    root.className = 'phx-manager';
    let uiMode = readUiMode();
    root.classList.toggle('is-simple-mode', uiMode === 'simple');

    let hub = initRoute.hub;
    let sub = initRoute.sub;
    let lastViewKey = '';
    const lastSubByHub = Object.create(null);
    lastSubByHub[hub] = sub;
    let sel = hasChatNow() ? (focusId || Object.keys(M.mem.cast)[0] || null) : null;
    let charTab = CHAR_TABS.some(([k]) => k === opts.charTab) ? opts.charTab : 'identity';
    let narrPreviewTab = 'pov';
    let gsel = opts.group || null, gdraft = null, dragId = null, kindFilter = '';
    const prevStudio = activeStudio;
    const idSuffix = prevStudio ? '_' + (++_studioSeq) : '';
    const readChatIdNow = memObj => {
        if (memObj && memObj.chatId !== undefined && memObj.chatId !== null && memObj.chatId !== '') return memObj.chatId;
        if (M && M.chatId !== undefined && M.chatId !== null && M.chatId !== '') return M.chatId;
        if (memObj && memObj.chatId !== undefined) return memObj.chatId;
        return M && M.chatId !== undefined ? M.chatId : undefined;
    };
    let lastChatMem = M && M.mem;
    let lastChatEpoch = api.state.chatEpoch;
    let lastChatId = readChatIdNow(lastChatMem);
    const initDkey = (initRoute.dkey === 'weather-pins' && idSuffix) ? `weather-pins${idSuffix}` : initRoute.dkey;
    let pendingReveal = initDkey ? { dkey: initDkey } : null;
    let searchHits = [];
    let leavePromise = null;
    let mountTimer = null;
    let revealTimer = null;
    const openMap = new Map();
    const dirty = new Set();
    let closed = false;
    let hostCleanup = null;
    let themeCtrl = null;
    let weatherCtrl = null;
    let immCtrl = null;
    let lastPreviewLook = '';
    const snapPhoneLook = () => {
        try { const cur = api.S(); return JSON.stringify((cur && cur.phoneLook) || null); } catch (_e) { return ''; }
    };
    const runHostCleanup = () => {
        const fn = hostCleanup;
        hostCleanup = null;
        themeCtrl = null;
        weatherCtrl = null;
        immCtrl = null;
        lastPreviewLook = '';
        if (typeof fn === 'function') { try { fn(); } catch (e) { /* */ } }
    };

    const setDirty = (k, on) => { if (on) dirty.add(k); else dirty.delete(k); };
    const clearChatDirty = () => {
        dirty.delete('group'); dirty.delete('app-code'); dirty.delete('app-data'); dirty.delete('app-draft'); dirty.delete('app-blueprint');
        dirty.delete('weather-pin'); dirty.delete('weather-cond'); dirty.delete('hotline');
        dirty.delete('burner'); dirty.delete('clue');
        for (const k of [...dirty]) {
            if (k === 'theme-css' || k.startsWith('theme-css-')) dirty.delete(k);
        }
        gdraft = null;
    };
    const captureLibDraft = () => {
        if (!dirty.has('library JSON')) return null;
        const ta = root.querySelector('[data-libjson]');
        return ta ? ta.value : null;
    };
    const restoreLibDraft = val => {
        if (val === null) return;
        const ta = root.querySelector('[data-libjson]');
        if (ta) {
            ta.value = val;
            dirty.add('library JSON');
            const d = root.querySelector('[data-lib-dirty]');
            if (d) d.hidden = false;
        }
    };
    const confirmLeave = async () => {
        if (!dirty.size) return true;
        if (leavePromise) return leavePromise;
        leavePromise = (async () => {
            const ok = await confirmDialog(`You have unsaved changes (${esc([...dirty].join(', '))}). Discard them and leave?`, { okButton: 'Discard', cancelButton: 'Stay' });
            if (ok) {
                if ((dirty.has('weather-pin') || dirty.has('weather-cond')) && plotUi.wxState) {
                    if (dirty.has('weather-pin')) plotUi.wxState.pin = null;
                    if (dirty.has('weather-cond')) plotUi.wxState.cond = null;
                }
                if (dirty.has('hotline') && plotUi.hlState) {
                    plotUi.hlState.selId = '';
                    plotUi.hlState.draft = null;
                }
                if ((dirty.has('burner') || dirty.has('clue')) && plotUi.immState) {
                    if (dirty.has('burner')) { plotUi.immState.bnSelId = ''; plotUi.immState.bnDraft = null; }
                    if (dirty.has('clue')) { plotUi.immState.clSelId = ''; plotUi.immState.clDraft = null; }
                }
                dirty.clear(); gdraft = null;
            }
            return ok;
        })();
        try { return await leavePromise; }
        finally { leavePromise = null; }
    };

    const runReveal = hit => {
        if (closed || !hit) return;
        if (root.isConnected !== false) { revealSearchTarget(root, hit, openMap); return; }
        clearTimeout(revealTimer);
        revealTimer = setTimeout(() => {
            revealTimer = null;
            if (!closed && activeStudio && activeStudio.root === root && root.isConnected !== false) revealSearchTarget(root, hit, openMap);
        }, 0);
        if (revealTimer && typeof revealTimer.unref === 'function') revealTimer.unref();
    };

    const navigate = async (target, { skipDirty = false, reveal = null } = {}) => {
        if (closed) return false;
        const next = resolveRoute(target, { hasChat: hasChatNow(), focusId: target && target.charId });
        const nextPicView = (target && target.picView !== undefined) ? target.picView : next.picView;
        const nextApp = next.redirected ? next.app : ((target && target.app !== undefined) ? target.app : next.app);
        const nextThemeScope = next.themeScope;
        const nextThemeOwner = next.themeOwner;
        const changing = next.hub !== hub || next.sub !== sub;
        const subChanging = !!(
            (next.costSub && next.costSub !== plotUi.costSub)
            || (next.arcSub && next.arcSub !== plotUi.arcSub)
            || (next.immSub && next.immSub !== plotUi.immSub)
            || (target && target.event !== undefined)
            || (nextApp !== undefined && nextApp !== plotUi.appSel)
            || (nextThemeScope !== undefined && nextThemeScope !== plotUi.themeScope)
            || (nextThemeOwner !== undefined && nextThemeOwner !== plotUi.themeOwner)
            || (target && target.photo !== undefined)
            || (nextPicView !== undefined && nextPicView !== plotUi.picView)
            || (target && target.questId !== undefined && target.questId !== plotUi.questSel)
            || (target && target.group !== undefined && target.group !== gsel)
            || (target && target.charId !== undefined && target.charId !== sel)
            || (target && target.charTab && target.charTab !== charTab)
            || (target && target.ruleScope !== undefined)
            || (target && target.loreSrc !== undefined)
        );
        if (!skipDirty && dirty.size) {
            if (!changing && !subChanging) {
                const rv = reveal || (next.dkey ? { dkey: next.dkey } : null);
                if (rv) runReveal(rv);
                return true;
            }
            if (!(await confirmLeave()) || closed) return false;
        }
        resetIfChatChanged();
        hub = next.hub; sub = next.sub; lastSubByHub[hub] = sub;
        if (next.costSub) plotUi.costSub = next.costSub;
        if (next.arcSub) plotUi.arcSub = next.arcSub;
        if (next.immSub) plotUi.immSub = next.immSub;
        if (target && target.event !== undefined) plotUi.focusEvent = target.event;
        if (nextApp !== undefined) plotUi.appSel = nextApp;
        if (nextThemeScope !== undefined) plotUi.themeScope = nextThemeScope;
        if (nextThemeOwner !== undefined) plotUi.themeOwner = nextThemeOwner;
        if (target && target.photo !== undefined) plotUi.focusPhoto = target.photo;
        if (nextPicView !== undefined) plotUi.picView = nextPicView;
        if (target && target.questId !== undefined) plotUi.questSel = target.questId;
        if (target && target.ruleScope !== undefined) plotUi.ruleScope = target.ruleScope;
        if (target && target.loreSrc !== undefined) plotUi.loreSrc = target.loreSrc;
        if (target && target.group !== undefined) { gsel = target.group; gdraft = null; }
        if (target && target.charId !== undefined) sel = target.charId;
        if (target && target.charTab && CHAR_TABS.some(([k]) => k === target.charTab)) charTab = target.charTab;
        pendingReveal = reveal || (next.dkey ? { dkey: next.dkey } : null);
        draw();
        return true;
    };

    const refreshBadges = () => {
        const m = M && M.mem;
        const ix = m && api.NOTIF && typeof api.NOTIF.pendingInboxCount === 'function' ? api.NOTIF.pendingInboxCount(m) : 0;
        root.querySelectorAll('[data-inbox-badge]').forEach(el => { el.textContent = ix ? String(ix) : ''; el.hidden = !ix; });
        syncNewChatButtons(root, !!m);
        const dw = typeof document !== 'undefined' ? document.getElementById('phx-settings-root') : null;
        if (dw) {
            dw.querySelectorAll('[data-inbox-badge]').forEach(el => { el.textContent = ix ? String(ix) : ''; el.hidden = !ix; });
            let suPend = false;
            try { suPend = !!(typeof api.setupStatus === 'function' && api.setupStatus()?.pending); } catch (_e) { suPend = false; }
            dw.querySelectorAll('[data-setup-btn]').forEach(el => { el.hidden = !suPend; });
            syncNewChatButtons(dw, !!m);
        }
        const uBtn = root.querySelector('[data-st-undo]');
        if (uBtn) {
            const uInfo = undoInfo();
            uBtn.disabled = !uInfo.count;
            uBtn.textContent = `↶ Undo${uInfo.count ? ` (${uInfo.count})` : ''}`;
            uBtn.title = uInfo.count ? `Undo: ${uInfo.label} (${uInfo.count})` : 'Nothing to undo';
        }
        const uSlot = root.querySelector('[data-st-aiundo]');
        if (uSlot) uSlot.innerHTML = renderUndoBarHtml(api, { dkey: 'st-ai-undo', compact: true });
    };

    const redrawKeepingLib = () => {
        if (closed) return;
        const libDraft = captureLibDraft();
        draw();
        restoreLibDraft(libDraft);
    };
    const plotUi = {
        focusEvent: opts.event, costSub: initRoute.costSub, arcSub: initRoute.arcSub, immSub: initRoute.immSub,
        appSel: opts.app !== undefined ? opts.app : initRoute.app,
        themeScope: initRoute.themeScope,
        themeOwner: initRoute.themeOwner || (hasChatNow() ? (focusId || '') : ''),
        focusPhoto: opts.photo, picView: opts.picView !== undefined ? opts.picView : initRoute.picView, questSel: opts.questId,
        hideCombineBox: true, openMap, idSuffix, get simple() { return uiMode === 'simple'; },
        get isClosed() { return closed; },
        setDirty, confirmLeave, refreshBadges,
        redrawStudio: redrawKeepingLib,
        setCleanup: fn => {
            if (hostCleanup && hostCleanup !== fn) runHostCleanup();
            hostCleanup = typeof fn === 'function' ? fn : null;
        },
        markOverrides: el => {
            markOverridesIn(root, api);
            if (el && el !== root && (typeof root.contains !== 'function' || !root.contains(el))) markOverridesIn(el, api);
        },
        bindProfiles: el => { if (root.isConnected) bindProfileDropdowns(el || root, api, { onSync: syncSettingsUi }); },
        openProfile: (id, extra = {}) => { navigate(Object.assign({ hub: 'cast', sub: 'cast', charId: id }, extra)); },
        openTab: (t, extra, more = null) => navigate(buildOpenTabRequest(t, extra, more)),
        jump: spec => navigate(parseJump(spec)),
    };

    const undoInfo = () => {
        const m = M && M.mem;
        if (!m || !Array.isArray(api.state.undo)) return { count: 0, label: '' };
        const list = api.state.undo.filter(x => x && (!x.chatId || !m.chatId || x.chatId === m.chatId));
        return { count: list.length, label: list.length ? String(list[list.length - 1].label || '') : '' };
    };

    const readDraft = () => { if (!gdraft) return; root.querySelectorAll('[data-g]').forEach(x => { gdraft[x.dataset.g] = x.type === 'checkbox' ? x.checked : x.value.trim(); }); };
    const save = () => { if (hasChatNow()) M.save(); api.rebuildEngine(); api.refreshPopout(); api.decorateAll(); };

    const HOST_RENDERERS = Object.assign(Object.create(null), {
        inbox: renderOverviewTab,
        web: renderWebTab,
        networks: renderNetworksTab,
        world: renderWorldTab,
        quests: renderQuestsTab,
        events: renderEventsTab,
        hotlines: renderHotlinesPanel,
        immersion: renderImmersionPanel,
        copilot: renderCopilotTab,
        ledger: renderLedgerTab,
        lore: renderLoreTab,
        memories: renderMemoriesBody,
        state: renderStateTab,
        apps: renderAppsTab,
        images: renderImagesTab,
        themes: renderThemeStudio,
        costs: renderCostCenterTab,
    });

    const resetIfChatChanged = () => {
        const curMem = M && M.mem;
        const curEpoch = api.state.chatEpoch;
        if (curMem === lastChatMem && curEpoch === lastChatEpoch) return false;
        runHostCleanup();
        openMap.clear();
        clearChatDirty();
        sel = null;
        gsel = null;
        narrPreviewTab = 'pov';
        plotUi.sh = null;
        plotUi.storage = null;
        plotUi.picked = null;
        plotUi.pf = null;
        plotUi.vfOpen = null;
        plotUi.picWho = null;
        plotUi.ovViewer = null;
        plotUi.metaKey = null;
        plotUi.trigResult = null;
        plotUi.ovPreview = null;
        plotUi.zipLast = null;
        plotUi.amxState = null;
        plotUi.homeThemeTarget = null;
        plotUi.themeOwner = null;
        plotUi.wxState = null;
        plotUi.hlState = null;
        plotUi.wxFocus = null;
        plotUi.immState = null;
        plotUi.optInState = null;
        plotUi.evAlertRevealed = null;
        plotUi.ruleAlertRevealed = null;
        if (plotUi.themeScope === 'phone' || (!curMem && plotUi.themeScope === 'chat')) plotUi.themeScope = null;
        if (plotUi.shRecoverNotice && (plotUi.shRecoverNotice.mem !== curMem || plotUi.shRecoverNotice.epoch !== curEpoch)) {
            plotUi.shRecoverNotice = null;
        }
        lastViewKey = '';
        lastChatMem = curMem;
        lastChatEpoch = curEpoch;
        lastChatId = readChatIdNow(curMem);
        return true;
    };

    const draw = () => {
        if (closed) return;
        const hasChat = hasChatNow();
        const chatChanged = resetIfChatChanged();
        searchHits = [];
        if (!hasChat && hub !== 'settings') {
            const fb = resolveRoute({ hub, sub, app: plotUi.appSel, themeScope: plotUi.themeScope }, { hasChat: false });
            hub = fb.hub;
            sub = fb.sub;
            lastSubByHub[hub] = sub;
            if (fb.dkey && !pendingReveal) pendingReveal = { dkey: fb.dkey };
            plotUi.themeScope = fb.themeScope || null;
            plotUi.themeOwner = '';
        }
        if (hasChat && sub === 'groups' && gdraft && root.querySelector('[data-g]')) readDraft();
        const subKey = sub === 'cast' ? `${sel}:${charTab}`
            : sub === 'groups' ? String(gsel ?? '')
            : sub === 'apps' ? String(plotUi.appSel ?? '')
            : sub === 'events' ? String(plotUi.focusEvent ?? plotUi.eventSel ?? '')
            : sub === 'quests' ? String(plotUi.questSel ?? '')
            : sub === 'immersion' ? String(plotUi.immSub ?? '')
            : '';
        const viewKey = `${hub}:${sub}:${subKey}`;
        const sameView = !chatChanged && viewKey === lastViewKey;
        const snap = sameView ? captureUiState(root) : null;
        const prevCastList = (!sameView && !chatChanged && lastViewKey && sub === 'cast') ? root.querySelector('[data-scroll-key="cast-list"]') : null;
        const castListTop = prevCastList ? (Number(prevCastList.scrollTop) || 0) : 0;
        lastViewKey = viewKey;
        plotUi.redrawEvents = null;
        plotUi.redrawCosts = null;
        plotUi.refreshAppsRouting = null;

        const s = api.S();
        const m = hasChat ? M.mem : null;
        const e = hasChat ? api.E() : null;
        const simple = uiMode === 'simple';
        const sOpts = { simple, openMap, hasChat, idSuffix };
        const ix = hasChat && api.NOTIF && typeof api.NOTIF.pendingInboxCount === 'function' ? api.NOTIF.pendingInboxCount(m) : 0;
        const uInfo = undoInfo();
        const scope = hasChat ? (api.state.settingsScope || 'global') : 'global';
        const curHub = hubById(hub) || STUDIO_HUBS[STUDIO_HUBS.length - 1];

        const header = `
          <div class="phx-st-head">
            <div class="phx-st-bar">
              <div class="phx-st-search">
                <input class="text_pole" type="search" data-st-search placeholder="🔍 Jump to setting, character, arc, automation, app, photo…" aria-label="Studio Quick Search" autocomplete="off">
                <div class="phx-st-results" data-st-results hidden role="listbox"></div>
              </div>
              <div class="phx-scope-pill" role="group" aria-label="Settings scope">
                ${SCOPE_OPTIONS.map(o => `<button type="button" class="menu_button phx-mini ${scope === o.id ? 'is-on' : ''}" data-scope-btn="${o.id}" aria-pressed="${scope === o.id ? 'true' : 'false'}" ${o.needsChat && !hasChat ? 'disabled title="Open a chat to save chat-only overrides"' : ''}>${esc(o.label)}</button>`).join('')}
                <small data-ovcount class="phx-dim"></small>
                <button type="button" class="menu_button phx-mini" data-ui="ovclear" title="Clear all chat-only overrides (●)">↺</button>
              </div>
              <button type="button" class="menu_button phx-mini ${simple ? '' : 'is-on'}" data-st-mode aria-pressed="${simple ? 'false' : 'true'}" title="Toggle Simple (hides unchanged advanced groups) vs Advanced (shows all groups)">${simple ? 'Simple' : 'Advanced'}</button>
              <button type="button" class="menu_button phx-mini" data-st-undo ${uInfo.count ? '' : 'disabled'} title="${uInfo.count ? esc(`Undo: ${uInfo.label} (${uInfo.count})`) : 'Nothing to undo'}">↶ Undo${uInfo.count ? ` (${uInfo.count})` : ''}</button>
              <span data-st-aiundo>${renderUndoBarHtml(api, { dkey: 'st-ai-undo', compact: true })}</span>
              ${hasChat ? `<div class="phx-st-pov" title="Active story POV (separate from the pop-out phone)">
                <small>POV</small><select class="text_pole" data-ui="activePov" aria-label="Active POV"><option value="">(auto)</option></select>
                <label class="checkbox_label" title="Lock active POV (ignore POV markers in new replies)"><input type="checkbox" data-ui="povLocked" aria-label="Lock active POV">🔒</label>
              </div>` : ''}
            </div>
            <div class="phx-hubs" role="tablist" aria-label="Studio hubs">
              ${STUDIO_HUBS.map(h => {
                  const dis = !hasChat && h.chatOnly;
                  const badge = h.id === 'overview' ? `<span class="phx-hub-badge" data-inbox-badge ${ix ? '' : 'hidden'}>${esc(ix || '')}</span>` : '';
                  return `<button type="button" role="tab" aria-selected="${hub === h.id ? 'true' : 'false'}" class="menu_button ${hub === h.id ? 'is-on' : ''}" data-hub="${h.id}" ${dis ? 'disabled title="Open a chat to use this hub"' : ''}>${h.label}${badge}</button>`;
              }).join('')}
            </div>
            ${curHub.subs.length > 1 ? `<div class="phx-mtabs phx-subnav" role="tablist" aria-label="${esc(curHub.short)} sections">
              ${curHub.subs.map(sb => `<button type="button" role="tab" aria-selected="${sub === sb.id ? 'true' : 'false'}" class="menu_button phx-mini ${sub === sb.id ? 'is-on' : ''}" data-sub="${sb.id}" data-tab="${sb.id}">${sb.label}${sb.badge ? ` <span class="phx-badge phx-badge-est">${esc(sb.badge)}</span>` : ''}</button>`).join('')}
            </div>` : ''}
            ${!hasChat ? '<div class="phx-note"><small>No chat is open — editing <b>All chats</b> global settings. Chat-only hubs unlock when you open a chat.</small></div>' : (sub !== 'inbox' ? setupBannerHtml(api, { compact: true }) : '')}
          </div>`;

        let body = '';
        if (sub === 'cast' && hasChat) {
            const castIds = Object.keys(m.cast).sort((a, b) => (m.cast[a].name || a).localeCompare(m.cast[b].name || b));
            const libOnly = (api.library().characters || []).filter(x => x && typeof x.id === 'string' && !BAD_KEYS.has(x.id) && !hasOwn(m.cast, x.id) && !e.SYSTEM_IDS.has(x.id));
            const pend = api.pendingCast();
            body = `<div class="phx-cast">
              <div class="phx-cast-list" data-scroll-key="cast-list">${staleIdsNote(api)}${duplicatesNote(M, api)}
                ${pend.length ? `<div class="phx-note">🆕 ${pend.length} new character${pend.length === 1 ? '' : 's'}: ${esc(pend.slice(0, 4).map(c => c.name || c.id).join(', '))}${pend.length > 4 ? '…' : ''}<div class="phx-row"><button type="button" class="menu_button phx-mini" data-act="keepnew">✓ Keep all</button><button type="button" class="menu_button phx-mini" data-tab="inbox">Review</button></div></div>` : ''}
                <select class="text_pole" data-kindfilter>${[['', 'Everyone'], ['character', '👤 Characters'], ['npc', '🧍 NPCs'], ['bgnpc', '🫥 Background NPCs'], ['entity', '🏢 Entities'], ['mystery', '🎭 Mysteries']].map(([k, l]) => `<option value="${k}" ${kindFilter === k ? 'selected' : ''}>${l} (${k ? castIds.filter(id => (k === 'bgnpc' ? m.cast[id] && m.cast[id].kind === 'npc' && m.cast[id].background === true : kindOf(m.cast[id]) === k)).length : castIds.length})</option>`).join('')}</select>
                ${castIds.filter(id => !kindFilter || (kindFilter === 'bgnpc' ? m.cast[id] && m.cast[id].background === true && m.cast[id].kind === 'npc' : kindOf(m.cast[id]) === kindFilter)).map(id => { const x = e.charById(id); return `<div class="phx-cast-item ${id === sel ? 'is-on' : ''}" data-sel="${esc(id)}"><img src="${esc(e.avatarUrl(x))}" alt="" data-hide-err="vis"><span>${esc(x.name)}${m.cast[id].pending ? '<span class="phx-pendbadge" title="Waiting for your OK">new</span>' : ''}<small>${kindIcon(m.cast[id])} ${m.cast[id].hasPhone === false ? 'no phone' : esc(x.handle)}${m.cast[id].outreach && m.cast[id].outreach.enabled ? ' · 📤' : ''}</small></span></div>`; }).join('') || '<small>No characters yet. They appear as the story introduces them, or use Detect.</small>'}
                <div class="phx-row"><input class="text_pole" data-new placeholder="Add character (name)"><button type="button" class="menu_button" data-act="add">＋</button></div>
                ${libOnly.length ? `<select class="text_pole" data-addlib><option value="">＋ from library…</option>${libOnly.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
                <button type="button" class="menu_button" data-ui="scan" data-est-title="scan" title="${esc(estTitle(api, 'scan'))}">🔍 Detect from story</button>${estBadge(api, 'scan')}
                <button type="button" class="menu_button phx-mini" data-act="castscan">✨ Scan cast (card &amp; lore)</button>
                <button type="button" class="menu_button phx-mini" data-act="batchfill">✨ Batch fill</button>
                <button type="button" class="menu_button phx-mini" data-act="newmystery">✨ New mystery</button>
                <button type="button" class="menu_button" data-act="gencontacts" title="${esc(estTitle(api, 'profiles'))}">🎲 Generate contacts</button>
                ${s.integrations.bunnymo.enabled ? '<button type="button" class="menu_button" data-act="bunny">🐰 Find BunnyMo tags</button>' : ''}
                <div class="phx-chk" style="font-size:.85em;margin-top:4px"><label class="checkbox_label"><input type="checkbox" data-s="autoAcceptCast" ${s.autoAcceptCast ? 'checked' : ''}> Auto-accept new cast</label> ${resetBtn('autoAcceptCast')}</div>
              </div>
              <div class="phx-cast-edit" data-scroll-key="cast-edit">${characterEditorHtml(sel, api, charTab, { idSuffix, openMap, narrPreviewTab })}</div>
            </div>`;
        } else if (sub === 'groups' && hasChat) {
            const all = api.buildStory().groups || [];
            if (!gdraft || gdraft._for !== gsel) {
                const g = all.find(x => String(x.name).toLowerCase() === String(gsel || '').toLowerCase());
                gdraft = g ? Object.assign({ vibe: '', desc: '', rules: '', icon: '', muted: false, descLocked: false }, JSON.parse(JSON.stringify(g)), { _for: gsel, _old: g.name }) : (gsel === '__new' ? { _for: '__new', name: '', members: [], vibe: 'friends', desc: '', rules: '' } : null);
            }
            const sceneIds = api.scene().ranked.map(x => x.id);
            const everyone = e.CHARACTERS.filter(c => !e.SYSTEM_IDS.has(c.id)).sort((a, b) => { const ia = sceneIds.indexOf(a.id), ib = sceneIds.indexOf(b.id); return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || (m.cast[b.id] ? 1 : 0) - (m.cast[a.id] ? 1 : 0) || a.name.localeCompare(b.name); });
            const own = new Set(m.groups.map(g => String(g.name).toLowerCase()));
            const chip = id => { const x = e.charById(id); return `<span class="phx-mchip" draggable="true" data-mid="${esc(id)}"><img src="${esc(e.avatarUrl(x))}" alt="" data-hide-err="none">${esc(x.name)}<small>${esc(id)}</small><b data-mrm="${esc(id)}" title="Remove">✕</b></span>`; };
            const d = gdraft;
            body = `<div class="phx-cast">
              <div class="phx-cast-list">
                <button type="button" class="menu_button" data-gnew>＋ New group chat</button>
                <button type="button" class="menu_button phx-mini" data-act="suggestnets">✨ Suggest networks &amp; groups</button>
                ${all.map(g => `<div class="phx-cast-item ${d && d._old === g.name ? 'is-on' : ''}" data-gsel="${esc(g.name)}"><span class="phx-gico">${esc(g.icon || '👥')}</span><span>${esc(g.name)}<small>${esc([(GROUP_VIBES.find(v => v[0] === g.vibe) || [, ''])[1], (g.members || []).length + ' members', own.has(String(g.name).toLowerCase()) ? '' : 'library'].filter(Boolean).join(' · '))}</small></span></div>`).join('') || '<small>No group chats yet.</small>'}
              </div>
              <div class="phx-cast-edit">${d ? `
                <label>Group name <small data-grp-dirty class="phx-warn" ${dirty.has('group') ? '' : 'hidden'}>● unsaved</small><input class="text_pole" data-g="name" value="${esc(d.name)}" placeholder="e.g. Roomies 🏠"></label>
                <label>Members <small>(drag to reorder · two members is fine)</small></label>
                <div class="phx-mchips" data-mchips>${(d.members || []).map(chip).join('') || '<small>No members yet.</small>'}</div>
                <div class="phx-row"><input class="text_pole" list="phx-allchars" data-madd placeholder="Type a name or id, or a new name…"><button type="button" class="menu_button" data-act="madd">Add</button></div>
                <datalist id="phx-allchars">${everyone.map(c => `<option value="${esc(c.name)} (${esc(c.id)})">${sceneIds.includes(c.id) ? 'in scene' : m.cast[c.id] ? 'in this chat' : 'library'}</option>`).join('')}</datalist>
                ${sceneIds.filter(id => !(d.members || []).includes(id)).length ? `<div class="phx-row"><small>In this scene:</small>${sceneIds.filter(id => !(d.members || []).includes(id)).slice(0, 6).map(id => `<button type="button" class="menu_button phx-mini" data-mquick="${esc(id)}">＋ ${esc(e.charById(id).name)}</button>`).join('')}</div>` : ''}
                ${(m.networks || []).length ? `<label>Networks <small>(tick to add all members at once)</small></label>
                <div class="phx-chips">${(m.networks || []).map(n => { const on = d._old && M.netsOfGroup(d._old).some(x => x.id === n.id); return `<label><input type="checkbox" data-glink="${esc(n.id)}" ${on ? 'checked' : ''} ${own.has(String(d._old || '').toLowerCase()) ? '' : 'disabled title="Save the group first"'}>🕸 ${esc(n.name)}</label>`; }).join('')}</div>` : ''}
                <div class="phx-grid2">
                  <label>Vibe <select class="text_pole" data-g="vibe">${GROUP_VIBES.map(([v, l]) => `<option value="${v}" ${d.vibe === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
                  <label>Icon <input class="text_pole" data-g="icon" value="${esc(d.icon || '')}" placeholder="👥"></label>
                </div>
                <label>Description <textarea class="text_pole" rows="3" data-g="desc">${esc(d.desc || '')}</textarea></label>
                <label class="checkbox_label"><input type="checkbox" data-g="descLocked" ${d.descLocked ? 'checked' : ''}> Lock the description</label>
                <label>House rules <textarea class="text_pole" rows="2" data-g="rules">${esc(d.rules || '')}</textarea></label>
                <label class="checkbox_label"><input type="checkbox" data-g="muted" ${d.muted ? 'checked' : ''}> Muted (fewer background messages)</label>
                <div class="phx-row"><button type="button" class="menu_button" data-act="gsave">💾 Save group</button>${own.has(String(d._old || '').toLowerCase()) ? '<button type="button" class="menu_button phx-red" data-act="gdel">Delete group</button>' : ''}</div>
                <small class="phx-dim">${d._old && !own.has(String(d._old).toLowerCase()) ? 'From the library; saving makes a copy for this chat.' : 'Saved to this chat’s phone memory.'}</small>
              ` : '<small>Pick a group or make a new one.</small>'}</div></div>`;
        } else if (sub === 'npcs' && hasChat) {
            body = `${npcPanel(M, api, { open: true })}${npcAdvHtml(s, api, sOpts)}`;
        } else if (sub === 'watcher' && hasChat) {
            body = watcherPanel(M, api, { open: true });
        } else if (sub === 'canon' && hasChat) {
            body = canonPanel(M, api, { open: true, idSuffix });
        } else if (sub === 'names' && hasChat) {
            body = `${namesSecretsHtml(s)}${namesOverviewHtml(m, api)}`;
        } else if (sub === 'events' && hasChat) {
            body = `${automationsSettingsHtml(s, api, sOpts)}<div data-plot-host></div>`;
        } else if (sub === 'memories' && hasChat) {
            body = `${memoriesSettingsHtml(s, api, sOpts)}<div data-plot-host></div>`;
        } else if (sub === 'apps' && hasChat) {
            body = `${appsSettingsHtml(s, api, sOpts)}<div data-plot-host></div>`;
        } else if (sub === 'images' && hasChat) {
            body = `${picturesSettingsHtml(s, api, sOpts)}<div data-plot-host></div>`;
        } else if (sub === 'themes') {
            body = '<div data-plot-host></div>';
        } else if (sub === 'api') {
            body = apiSettingsHtml(s, api, sOpts);
        } else if (sub === 'style') {
            body = styleNarratorHtml(s, api, sOpts);
        } else if (sub === 'weather') {
            body = weatherSettingsHtml(s, api, sOpts);
        } else if (sub === 'display') {
            body = displaySettingsHtml(s, api, sOpts);
        } else if (sub === 'integrations') {
            body = integrationsSettingsHtml(s, api, sOpts);
        } else if (sub === 'library') {
            body = libraryDataHtml(s, api, sOpts);
        } else if (HOST_RENDERERS[sub]) {
            body = '<div data-plot-host></div>';
        }

        runHostCleanup();
        root.innerHTML = `${header}<div class="phx-mbody" data-hub-pane="${esc(hub)}" data-sub-pane="${esc(sub)}">${body}</div>`;
        const ph = root.querySelector('[data-plot-host]');
        if (ph && HOST_RENDERERS[sub]) {
            const ret = HOST_RENDERERS[sub](ph, api, plotUi);
            if (sub === 'themes' && ret && typeof ret.refreshPreview === 'function') {
                themeCtrl = ret;
                lastPreviewLook = snapPhoneLook();
            }
            if (sub === 'immersion' && ret && typeof ret.refresh === 'function') immCtrl = ret;
            if (!hostCleanup && ret && typeof ret.destroy === 'function') hostCleanup = () => ret.destroy();
        } else if (sub === 'weather' && hasChat) {
            const wh = root.querySelector('[data-weather-tools-host]');
            if (wh) {
                const ret = renderWeatherTools(wh, api, plotUi);
                if (ret && typeof ret.refresh === 'function') weatherCtrl = ret;
                if (!hostCleanup && ret && typeof ret.destroy === 'function') hostCleanup = () => ret.destroy();
            }
        } else if (sub === 'display' && !hasChat) {
            const th = root.querySelector('[data-theme-studio-host]');
            if (th) {
                const ret = renderThemeStudio(th, api, plotUi, { idTag: 'thd' });
                if (ret && typeof ret.refreshPreview === 'function') {
                    themeCtrl = ret;
                    lastPreviewLook = snapPhoneLook();
                }
                if (!hostCleanup && ret && typeof ret.destroy === 'function') hostCleanup = () => ret.destroy();
            }
        } else if (sub === 'api' && !hasChat) {
            const oh = root.querySelector('[data-optin-apps-host]');
            if (oh) {
                const ret = renderOptInAppsPanel(oh, api, plotUi);
                if (!hostCleanup && ret && typeof ret.destroy === 'function') hostCleanup = () => ret.destroy();
            }
        }
        bindDetailsMemory(root, openMap, { apply: true });
        syncSettingsContainer(root, api);
        if (root.isConnected) bindProfileDropdowns(root, api, { onSync: syncSettingsUi });
        else {
            clearTimeout(mountTimer);
            mountTimer = setTimeout(() => { mountTimer = null; if (!closed && activeStudio && activeStudio.root === root) bindProfileDropdowns(root, api, { onSync: syncSettingsUi }); }, 0);
            if (mountTimer && typeof mountTimer.unref === 'function') mountTimer.unref();
        }
        if (snap) restoreUiState(root, snap);
        else if (castListTop > 0) {
            const nextCastList = root.querySelector('[data-scroll-key="cast-list"]');
            if (nextCastList) nextCastList.scrollTop = castListTop;
        }
        if (pendingReveal) { const hit = pendingReveal; pendingReveal = null; runReveal(hit); }
    };

    const addMember = raw => {
        const v = String(raw || '').trim(); if (!v || !gdraft || !hasChatNow()) return;
        readDraft();
        const e = api.E(); const mt = v.match(/\(([^)]+)\)\s*$/);
        let id = mt ? slug(mt[1]) : null;
        if (!id) { const known = e.getCharKnown(v); id = known ? known.id : null; }
        if (!id) { const c = M.upsertChar({ id: slug(v), name: v, handle: v, hasPhone: true }, 'user'); if (c) { c.locked = true; id = c.id; M.save(); api.rebuildEngine(); } }
        if (id && !gdraft.members.includes(id)) { gdraft.members.push(id); setDirty('group', true); }
        draw(); setTimeout(() => root.querySelector('[data-madd]')?.focus(), 0);
    };

    const renderSearchResults = q => {
        const box = root.querySelector('[data-st-results]'); if (!box) return;
        const val = String(q || '').trim();
        if (!val) { searchHits = []; box.hidden = true; box.innerHTML = ''; return; }
        searchHits = searchStudio(val, api, { hasChat: hasChatNow() });
        box.innerHTML = searchHits.length
            ? searchHits.map((h, i) => `<button type="button" class="phx-st-hit" role="option" data-st-hit="${i}"><span>${esc(h.icon || '•')} <b>${esc(h.label)}</b></span><small class="phx-dim">${esc(h.meta || '')}</small></button>`).join('')
            : '<div class="phx-sw-empty">No matching settings or story items.</div>';
        box.hidden = false;
    };
    const pickSearchHit = async idx => {
        const hit = searchHits[idx]; if (!hit) return;
        searchHits = [];
        const box = root.querySelector('[data-st-results]'); if (box) { box.hidden = true; box.innerHTML = ''; }
        await navigate(hit, { reveal: hit });
    };

    // Hide broken images cleanly without inline onerror handlers.
    root.addEventListener('error', ev => {
        const t = ev && ev.target;
        if (!t || t.tagName !== 'IMG' || !t.dataset || !t.dataset.hideErr) return;
        if (t.dataset.hideErr === 'none') t.style.display = 'none'; else t.style.visibility = 'hidden';
    }, true);

    bindSettingsEvents(root, api, {
        onSync: syncSettingsUi,
        syncToken: () => _syncSeq,
        onOpenManager: (fid, o = {}) => navigate(Object.assign({}, o, fid ? { charId: fid } : {})),
        onJump: spec => navigate(parseJump(spec)),
        onRedraw: () => {
            redrawKeepingLib();
            refreshStaleStudios(studioEntry);
        },
        onAutosDraw: () => { const el = root.querySelector('#phx-autos'); if (el) el.innerHTML = autosHtml(api); },
        onEventsRedraw: () => { if (sub === 'events' && typeof plotUi.redrawEvents === 'function') plotUi.redrawEvents(); },
        onOverrideClear: refreshStudiosOnOverrideClear,
        onPhoneLookChange: refreshStudiosThemePreview,
        onWeatherChange: refreshStudiosWeather,
    });

    root.addEventListener('input', e => {
        const t = e && e.target; if (!t || !t.dataset) return;
        if (t.dataset.stSearch !== undefined) { renderSearchResults(t.value); return; }
        if (t.dataset.libjson !== undefined) { setDirty('library JSON', true); const d = root.querySelector('[data-lib-dirty]'); if (d) d.hidden = false; }
        if (t.dataset.g !== undefined) { setDirty('group', true); const d = root.querySelector('[data-grp-dirty]'); if (d) d.hidden = false; }
        if (sub === 'cast' && charTab === 'identity' && sel && hasChatNow() && M.mem === lastChatMem && api.state.chatEpoch === lastChatEpoch && (t.dataset.nr !== undefined || t.dataset.nrField !== undefined)) {
            handleNarrativeInput(t, sel, api, root);
        }
    });

    const onNarrToggle = e => {
        const t = e && e.target;
        if (closed || !t || !t.open || typeof t.matches !== 'function' || !t.matches('[data-nr-prev-wrap]')) return;
        if (sub !== 'cast' || charTab !== 'identity' || !sel || !hasChatNow()) return;
        if (M.mem !== lastChatMem || api.state.chatEpoch !== lastChatEpoch) return;
        const sec = typeof t.closest === 'function' ? t.closest('[data-nr-section]') : null;
        if (!sec || !sec.dataset || sec.dataset.nrSection !== sel || sec.dataset.nrDirty !== '1') return;
        refreshNarrativeSection(sec, sel, api, { fromDom: true });
    };
    root.addEventListener('toggle', onNarrToggle, true);

    root.addEventListener('keydown', e => {
        const t = e.target;
        if (e.key === 'Enter' && t && t.matches && t.matches('[data-madd]')) { e.preventDefault(); addMember(t.value); return; }
        if (t && t.dataset && (t.dataset.stSearch !== undefined || t.dataset.stHit !== undefined)) {
            const box = root.querySelector('[data-st-results]');
            if (e.key === 'Escape' && box && !box.hidden) {
                e.preventDefault();
                if (typeof e.stopPropagation === 'function') e.stopPropagation();
                searchHits = []; box.hidden = true; box.innerHTML = '';
                if (t.dataset.stHit !== undefined) root.querySelector('[data-st-search]')?.focus();
                return;
            }
            const items = box && !box.hidden ? Array.from(box.querySelectorAll('[data-st-hit]')) : [];
            if (e.key === 'ArrowDown' && items.length) {
                e.preventDefault();
                const i = items.indexOf(t); items[i < 0 ? 0 : (i + 1) % items.length].focus();
            } else if (e.key === 'ArrowUp' && items.length) {
                e.preventDefault();
                const i = items.indexOf(t);
                if (i <= 0) root.querySelector('[data-st-search]')?.focus(); else items[i - 1].focus();
            } else if (e.key === 'Enter' && t.dataset.stSearch !== undefined && box && !box.hidden && searchHits.length) {
                e.preventDefault(); pickSearchHit(0);
            }
        }
    });

    root.addEventListener('dragstart', e => { const c = e.target.closest('[data-mid]'); if (c) { dragId = c.dataset.mid; e.dataTransfer.effectAllowed = 'move'; } });
    root.addEventListener('dragover', e => { if (dragId && e.target.closest('[data-mchips]')) e.preventDefault(); });
    root.addEventListener('drop', e => {
        if (!dragId || !gdraft) return; e.preventDefault();
        const over = e.target.closest('[data-mid]'); readDraft();
        const arr = gdraft.members.filter(x => x !== dragId); const i = over ? arr.indexOf(over.dataset.mid) : arr.length;
        arr.splice(i < 0 ? arr.length : i, 0, dragId); gdraft.members = arr; dragId = null; setDirty('group', true); draw();
    });

    root.addEventListener('click', async e => {
        const t = e.target; if (!t || typeof t.closest !== 'function') return;
        const hitBtn = t.closest('[data-st-hit]');
        if (hitBtn) { e.preventDefault(); await pickSearchHit(Number(hitBtn.dataset.stHit)); return; }
        if (!t.closest('.phx-st-search')) { const box = root.querySelector('[data-st-results]'); if (box && !box.hidden) box.hidden = true; }
        if (t.closest('[data-plot-host]')) return;
        if (t.closest('[data-st-mode]')) {
            if (!(await confirmLeave())) return;
            uiMode = uiMode === 'simple' ? 'advanced' : 'simple'; writeUiMode(uiMode); root.classList.toggle('is-simple-mode', uiMode === 'simple'); draw(); return;
        }
        if (t.closest('[data-st-undo]')) {
            const ep0 = api.state.chatEpoch; const mm0 = M && M.mem;
            if (!(await confirmLeave())) return;
            if (api.state.chatEpoch !== ep0 || (M && M.mem) !== mm0) return;
            if (api.undoLast()) { draw(); refreshBadges(); }
            return;
        }
        const hb = t.closest('[data-hub]');
        if (hb && !hb.disabled) { const hid = hb.dataset.hub; await navigate({ hub: hid, sub: lastSubByHub[hid] || '' }); return; }
        const tb = t.closest('[data-sub], [data-tab]');
        if (tb) { await navigate(tb.dataset.sub ? { hub, sub: tb.dataset.sub } : { tab: tb.dataset.tab }); return; }
        const ct = t.closest('[data-ctab]');
        if (ct) { charTab = ct.dataset.ctab; draw(); return; }
        const op = t.closest('[data-open-prof]');
        if (op) { await navigate({ hub: 'cast', sub: 'cast', charId: op.dataset.openProf, charTab: 'identity' }); return; }

        // Global library actions work with or without an open chat.
        const act = t.closest('[data-act]');
        const a = act ? act.dataset.act : '';
        if (a === 'savelib') {
            try { const parsed = validateLibrary(JSON.parse(root.querySelector('[data-libjson]').value)); api.S().customLibrary = parsed; api.S().library = 'custom'; api.saveSettings(); setDirty('library JSON', false); save(); draw(); toastr.success('Custom library saved.', 'Phone Sim'); }
            catch (err) { toastr.error('That JSON has an error: ' + err.message, 'Phone Sim', { escapeHtml: true }); }
            return;
        }
        if (a === 'exportlib') {
            const j = api.library(); const b = new Blob([JSON.stringify(j, null, 1)], { type: 'application/json' });
            const u = URL.createObjectURL(b); const l = document.createElement('a'); l.href = u; l.download = `phonesim-library-${j.id || 'custom'}.json`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); return;
        }

        if (!hasChatNow()) return;
        const epoch = api.state.chatEpoch; const m0 = M.mem;
        const alive = () => !closed && M.mem === m0 && api.state.chatEpoch === epoch;

        const si = t.closest('[data-sel]');
        if (si) { resetIfChatChanged(); sel = (M.mem.cast && hasOwn(M.mem.cast, si.dataset.sel)) ? si.dataset.sel : null; draw(); return; }
        if (t.closest('[data-setup-act]')) {
            await handleSetupBannerClick(t, api, { alive, onChange: () => { draw(); refreshBadges(); syncSettingsUi(); } });
            return;
        }
        if (t.closest('[data-wact]')) {
            const wc = await watcherClick(t, M, api);
            if (!alive()) return;
            if (wc) { if (typeof api.updateBadge === 'function') api.updateBadge(); draw(); refreshBadges(); }
            return;
        }
        const cBtn = t.closest('[data-cact]');
        if (cBtn && cBtn.closest('.phx-canon')) {
            const cc = await canonClick(t, M, api);
            if (!alive()) return;
            if (cc) { if (typeof api.updateBadge === 'function') api.updateBadge(); draw(); refreshBadges(); }
            return;
        }
        const nBtn = t.closest('[data-nact]');
        if (nBtn && nBtn.closest('.phx-npcs')) {
            const nc = await npcClick(t, api);
            if (!alive()) return;
            if (nc) { draw(); refreshBadges(); }
            return;
        }
        if (t.closest('button[data-dup]')) {
            const dup = await duplicatesClick(t, M, api);
            if (!alive()) return;
            if (dup) { if (dup.sel) sel = dup.sel; save(); draw(); }
            return;
        }
        const pb = t.closest('[data-psybrief]');
        if (pb && sel && hasOwn(M.mem.cast, sel) && M.mem.cast[sel]) {
            if (pb.disabled) return;
            const about = hiddenMysteryIds(M.mem, [sel]);
            const safeName = safeText(M.mem, M.mem.cast[sel].name || sel, { aboutIds: about, includeSecretNames: true });
            pb.disabled = true;
            try {
                if (!hasOverriddenApiMethod(api, 'compileSecretBrief') && api.propose && typeof api.propose.run === 'function') {
                    const r = await openAiPropose(api, 'secretBrief', {
                        title: `✨ Compile safe brief: ${safeName}`,
                        subtitle: 'Compiles a non-spoiler behavioural cue from persona secrets with leak checks.',
                        target: 'persona',
                        charId: sel,
                        aboutIds: [sel],
                    });
                    if (alive() && r && (r.applied || r.undone)) { draw(); refreshBadges(); }
                } else {
                    const b = await api.compileSecretBrief(sel, { target: 'persona' });
                    if (b && alive()) { toastr.success('Safe secret brief compiled.', 'Phone Sim', { escapeHtml: true }); draw(); }
                }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about });
            } finally { pb.disabled = false; }
            return;
        }
        const nrClick = t.closest('[data-nr-section]');
        if (nrClick && t.closest('[data-nr-ptab],[data-nr-act],[data-nr-fill]')) {
            const origSel = sel;
            if (sub !== 'cast' || !origSel || M.mem !== lastChatMem || api.state.chatEpoch !== lastChatEpoch) return;
            if (!hasOwn(M.mem.cast, origSel) || !M.mem.cast[origSel] || nrClick.dataset.nrSection !== origSel) return;
            const nrAlive = () => alive() && M.mem === lastChatMem && api.state.chatEpoch === lastChatEpoch && hasOwn(M.mem.cast, origSel) && !!M.mem.cast[origSel];
            const res = await handleNarrativeClick(t, origSel, api, {
                root,
                alive: nrAlive,
                chatEpoch: lastChatEpoch,
                chatId: lastChatId,
                syncToken: () => _syncSeq,
                onPreviewTab: k => { narrPreviewTab = k; },
                onSync: syncSettingsUi,
            });
            if (nrAlive() && res === 'redraw') {
                if (sub === 'cast' && sel === origSel && charTab === 'identity') draw();
                refreshBadges();
            }
            return;
        }
        const pf = t.closest('[data-psyfill]');
        if (pf && sel && hasOwn(M.mem.cast, sel) && M.mem.cast[sel]) {
            if (pf.disabled) return;
            const about = hiddenMysteryIds(M.mem, [sel]);
            pf.disabled = true;
            try {
                await openFillPopup(sel, api, { fields: pf.dataset.psyfill.split(',') });
                if (alive()) { draw(); refreshBadges(); }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about });
            } finally { pf.disabled = false; }
            return;
        }
        if (sel && hasOwn(M.mem.cast, sel) && M.mem.cast[sel]) { const pz = psychClick(t, M.mem.cast[sel], root); if (pz) { M.mem.cast[sel].locked = true; save(); draw(); return; } }
        const paBtn = t.closest('button[data-pa]');
        if (paBtn && paBtn.closest('[data-people]') && sel && hasOwn(M.mem.cast, sel) && M.mem.cast[sel]) {
            const pc0 = M.mem.cast[sel]; const snap0 = JSON.parse(JSON.stringify(pc0));
            const pk = await peopleClick(t, pc0, M, api);
            if (!alive()) return;
            if (pk === 'refresh') { draw(); refreshBadges(); }
            else if (pk) { pc0.locked = true; pinDiff(pc0, snap0); save(); if (pk === 'redraw') draw(); }
            return;
        }
        const plClick = t.closest('[data-phonelook]');
        if (plClick && t.closest('[data-pl-treset],[data-pl-unblock],[data-pl-act]')) {
            const origSel = sel;
            if (sub !== 'cast' || !origSel || !hasOwn(M.mem.cast, origSel) || !M.mem.cast[origSel] || plClick.dataset.phonelook !== origSel) return;
            const plAlive = () => alive() && hasOwn(M.mem.cast, origSel) && !!M.mem.cast[origSel];
            const changed = await handlePhoneLookClick(t, origSel, api, {
                alive: plAlive,
                onOpenThemeStudio: oid => navigate({ hub: 'apps', sub: 'themes', themeScope: 'phone', themeOwner: oid }),
            });
            if (plAlive() && changed) {
                if (sub === 'cast' && sel === origSel && charTab === 'phone') draw();
                refreshBadges();
            }
            return;
        }
        const coiClick = t.closest('[data-char-optin]');
        if (coiClick && t.closest('[data-oi-inherit],[data-oi-fill]')) {
            const origSel = sel;
            const ownerAttr = coiClick.dataset && coiClick.dataset.charOptin;
            const ownerObj = (origSel && M.mem && M.mem.cast && hasOwn(M.mem.cast, origSel)) ? M.mem.cast[origSel] : null;
            if (sub !== 'cast' || !origSel || !ownerAttr || ownerAttr !== origSel || !ownerObj || isHiddenMystery(ownerObj) || ownerObj.hideFromMe === true) return;
            const coiAlive = () => alive() && hasOwn(M.mem.cast, origSel) && !!M.mem.cast[origSel] && !isHiddenMystery(M.mem.cast[origSel]) && M.mem.cast[origSel].hideFromMe !== true;
            const changed = await handlePhoneOptInClick(t, origSel, api, { alive: coiAlive });
            if (coiAlive() && changed && sub === 'cast' && sel === origSel && charTab === 'phone') draw();
            return;
        }
        if (t.closest('.phx-oi-char,.phx-la-char') && t.closest('[data-oi-inherit],[data-oi-fill]')) return;
        const up = t.closest('[data-up]');
        if (up && sel) {
            const field = up.dataset.up;
            if (!hasOwn(UP_NAMES, field)) return;
            const owner = sel;
            const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
            inp.onchange = async () => {
                const file = inp.files && inp.files[0];
                if (!file || !alive()) return;
                try {
                    const all = !!root.querySelector('[data-upall]')?.checked;
                    await api.uploadPicture(file, { owner, name: UP_NAMES[field], scope: all ? 'library' : 'chat', replace: true });
                    if (!alive() || !hasOwn(M.mem.cast, owner) || !M.mem.cast[owner]) return;
                    delete M.mem.cast[owner][field]; M.mem.cast[owner].locked = true;
                    await api.state.store.refresh(); if (!alive()) return;
                    save(); draw(); toastr.success(all ? 'Saved to the library (every chat).' : 'Saved for this chat.', 'Phone Sim');
                } catch (err) { if (alive()) toastr.error(String(err.message || err), 'Phone Sim', { escapeHtml: true }); }
            };
            inp.click(); return;
        }
        const ed = t.closest('[data-app-edit]');
        if (ed && sel) {
            const idx = +ed.dataset.appEdit;
            const ph = M.phone(sel); const ap = ph.apps[idx]; if (!ap) return;
            const rawSlug = slug(ap.id || '');
            const appKey = rawSlug ? ((ap.html || ap.js || ap.kit) ? 'x-' + rawSlug : rawSlug) : '';
            const ta = document.createElement('div');
            ta.innerHTML = `<label>Label <input class="text_pole" data-k="label" value="${esc(ap.label)}"></label><label>Icon <input class="text_pole" data-k="icon" value="${esc(ap.icon)}"></label><label>Color <input class="text_pole" data-k="color" value="${esc(ap.color)}"></label><label>HTML<textarea class="text_pole phx-mono" rows="10" data-k="html">${esc(ap.html || '')}</textarea></label><label>CSS<textarea class="text_pole phx-mono" rows="6" data-k="css">${esc(ap.css || '')}</textarea></label><label>JS<textarea class="text_pole phx-mono" rows="6" data-k="js">${esc(ap.js || '')}</textarea></label>`;
            const ok = await ctx().callGenericPopup(ta, ctx().POPUP_TYPE.CONFIRM, '', { wide: true, large: true, allowVerticalScrolling: true, okButton: 'Save', cancelButton: 'Cancel' });
            if (!ok || !alive() || ph.apps[idx] !== ap) return;
            const g = k => ta.querySelector(`[data-k="${k}"]`)?.value ?? '';
            const code = { html: g('html'), css: g('css'), js: g('js') };
            const meta = { label: g('label'), icon: g('icon'), color: g('color') };
            if (appKey.startsWith('x-') && typeof api.saveAppCode === 'function') {
                const res = api.saveAppCode(appKey, code);
                if (!res || !res.ok) {
                    toastr.error((res && res.error) || 'Could not save app code.', 'Phone Sim', { escapeHtml: true });
                    return;
                }
                if (typeof api.saveAppProfile === 'function') api.saveAppProfile(appKey, meta);
                draw();
                return;
            }
            const valFn = (api.APP_PATCH && typeof api.APP_PATCH.validateAppCode === 'function') ? api.APP_PATCH.validateAppCode : validateAppCode;
            const val = valFn(code);
            if (!val || !val.ok || (Array.isArray(val.breakouts) && val.breakouts.length)) {
                const msg = (val && val.breakouts && val.breakouts[0] && val.breakouts[0].message)
                    || (val && val.errors && val.errors[0] && val.errors[0].message)
                    || 'Could not save app code.';
                toastr.error(msg, 'Phone Sim', { escapeHtml: true });
                return;
            }
            Object.assign(ap, meta, code);
            save(); draw();
            return;
        }
        const del = t.closest('[data-app-del]');
        if (del && sel) {
            const ph = M.phone(sel); const ap = ph.apps[+del.dataset.appDel]; if (!ap) return;
            if (!(await confirmDialog(`Remove app “${esc(ap.label || ap.id || 'app')}” from ${esc(api.E().charById(sel).name)}’s phone?`)) || !alive()) return;
            ph.apps.splice(+del.dataset.appDel, 1); save(); draw(); return;
        }
        const gs = t.closest('[data-gsel]');
        if (gs) { resetIfChatChanged(); if (gs.dataset.gsel === gsel) return; if (!(await confirmLeave()) || !alive()) return; gsel = gs.dataset.gsel; gdraft = null; draw(); return; }
        if (t.closest('[data-gnew]')) { resetIfChatChanged(); if (!(await confirmLeave()) || !alive()) return; gsel = '__new'; gdraft = null; draw(); return; }
        const mrm = t.closest('[data-mrm]'); if (mrm && gdraft) { gdraft.members = gdraft.members.filter(x => x !== mrm.dataset.mrm); setDirty('group', true); draw(); return; }
        const mq = t.closest('[data-mquick]'); if (mq && gdraft) { gdraft.members.push(mq.dataset.mquick); setDirty('group', true); draw(); return; }
        const dc = t.closest('[data-delchat],[data-delchatall]');
        if (dc && sel) {
            const all = dc.dataset.delchatall !== undefined; const ck = all ? dc.dataset.delchatall : dc.dataset.delchat; const ch = api.phoneChats(sel).find(x => x.ckey === ck);
            const ok = await confirmDialog(all ? `Delete “${esc(ch ? ch.title : ck)}” from every phone in it? Texts made on the phones are removed; narrator-written ones are only hidden.` : `Delete “${esc(ch ? ch.title : ck)}” from ${esc(api.E().charById(sel).name)}’s phone? Others keep their copy.`);
            if (ok && alive()) { api.deleteChat(sel, ck, all); draw(); }
            return;
        }
        const rs = t.closest('[data-reset]');
        if (rs && sel && ['history', 'apps', 'all'].includes(rs.dataset.reset)) {
            const what = { history: 'texts and calls', apps: 'apps and app content', all: 'everything except the profile' }[rs.dataset.reset];
            if ((await confirmDialog(`Clear ${esc(what)} on ${esc(api.E().charById(sel).name)}’s phone in this chat?`)) && alive()) { M.resetChar(sel, rs.dataset.reset); save(); api.updateInjection(); draw(); toastr.success('Done.', 'Phone Sim'); }
            return;
        }
        if (!a) return;
        if (a === 'castscan' || a === 'batchfill' || a === 'suggestnets' || (a === 'secbrief' && sel && hasOwn(M.mem.cast, sel) && M.mem.cast[sel])) {
            const btn = t.closest('[data-act]');
            if (btn && btn.disabled) return;
            const about = a === 'secbrief' ? hiddenMysteryIds(M.mem, [sel]) : null;
            if (btn) btn.disabled = true;
            try {
                let r = null;
                if (a === 'castscan') r = await openAiPropose(api, 'castScan', { title: '✨ Scan cast (card, persona, lore & chat)' });
                else if (a === 'batchfill') r = await openAiPropose(api, 'batchProfiles', { title: '✨ Batch fill character profiles' });
                else if (a === 'suggestnets') r = await openAiPropose(api, 'networksGroups', { title: '✨ Suggest networks & group chats' });
                else {
                    const safeName = safeText(M.mem, M.mem.cast[sel].name || sel, { aboutIds: about, includeSecretNames: true });
                    r = await openAiPropose(api, 'secretBrief', { title: `✨ Compile secret brief: ${safeName}`, target: 'secret', charId: sel, aboutIds: [sel] });
                }
                if (alive() && r && (r.applied || r.undone)) { draw(); refreshBadges(); }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about });
            } finally { if (btn) btn.disabled = false; }
            return;
        }
        if (PROFILE_ACTS.has(a)) {
            const handledProf = await profileClick(a, root, sel, M, api, () => { if (alive()) { save(); draw(); refreshBadges(); } }, act);
            if (handledProf || !alive()) return;
        }
        if ((a === 'delete' || a === 'remove') && sel) {
            const block = !!root.querySelector('[data-blockrejoin]')?.checked; const nm = api.E().charById(sel).name;
            if ((await confirmDialog(`Delete ${esc(nm)} and their phone from this chat? ${block ? 'They will not be added back automatically.' : 'They can join again if the story brings them back.'}`)) && alive()) {
                M.deleteChar(sel, block); sel = Object.keys(M.mem.cast)[0] || null; save(); api.updateInjection({ skipBadge: true }); if (api.updateBadge) api.updateBadge(); draw(); refreshBadges();
            }
            return;
        }
        if ((a === 'genportrait' || a === 'genwall') && sel) { api.generateCharImage(sel, a === 'genportrait' ? 'portraits' : 'wallpapers').then(() => { if (alive()) draw(); }); return; }
        if (a === 'usagereset') { api.resetUsage(); draw(); return; }
        if (a === 'restorechats' && sel) { api.restoreChats(sel); draw(); return; }
        if (a === 'keepnew') { api.acceptCast(api.pendingCast().map(c => c.id)); if (typeof api.updateInjection === 'function') api.updateInjection({ skipBadge: true }); if (api.updateBadge) api.updateBadge(); draw(); refreshBadges(); return; }
        if (a === 'keepone' && sel) { api.acceptCast([sel]); if (typeof api.updateInjection === 'function') api.updateInjection({ skipBadge: true }); if (api.updateBadge) api.updateBadge(); draw(); refreshBadges(); return; }
        if (a === 'dismissone' && sel) { api.dismissCast([sel]); sel = null; if (api.updateBadge) api.updateBadge(); draw(); refreshBadges(); return; }
        if (a === 'rekey' && sel) {
            const want = (root.querySelector('[data-rekeyid]') || {}).value || ''; if (!want.trim() || slug(want) === sel) return;
            if (!(await confirmDialog(`<h3>Change ${esc(sel)} → ${esc(slug(want))}?</h3><p>Every reference in this chat’s phone memory moves to the new id. Old records and picture files under the old id still find this person.</p>`)) || !alive()) return;
            const nid = await api.renameCharacterId(sel, want);
            if (nid && alive()) { sel = nid; toastr.success('Id changed to ' + nid + '.', 'Phone Sim', { escapeHtml: true }); draw(); }
            return;
        }
        if (a === 'rekeyall') {
            const list = api.staleIds(); if (!list.length) return;
            if (!(await confirmDialog(`<h3>Update ${list.length} ids to match the names?</h3><p>${list.map(x => `<code>${esc(x.id)}</code> → <code>${esc(x.suggest)}</code> (${esc(x.name)})`).join('<br>')}</p>`)) || !alive()) return;
            for (const x of list) { if (!alive()) return; const nid = await api.renameCharacterId(x.id, x.suggest); if (sel === x.id) sel = nid; }
            if (alive()) { toastr.success(`${list.length} ids updated.`, 'Phone Sim'); draw(); }
            return;
        }
        if (a === 'bunny') { const n = await api.attachBunnyTags(); if (alive()) { toastr.info(n ? `Tags attached to ${n} profile${n > 1 ? 's' : ''}.` : 'No new BunnyMo tags found.', 'Phone Sim'); draw(); } return; }
        if (a === 'profrules' && sel) { await navigate({ hub: 'plot', sub: 'events', ruleScope: { kind: 'profile', id: sel } }); return; }
        if (a === 'charlore' && sel) { await navigate({ hub: 'continuity', sub: 'lore', loreSrc: 'char:' + sel }); return; }
        if (a === 'madd' && gdraft) { addMember(root.querySelector('[data-madd]').value); return; }
        if (a === 'gsave' && gdraft) {
            readDraft();
            if (!gdraft.name) { toastr.warning('Give the group a name.', 'Phone Sim'); return; }
            if ((gdraft.members || []).length < 2) { toastr.warning('A group needs at least two members.', 'Phone Sim'); return; }
            const v = M.setGroup(gdraft, gdraft._old); gsel = v.name; gdraft = null; setDirty('group', false); save(); draw(); toastr.success('Group saved.', 'Phone Sim'); return;
        }
        if (a === 'gdel' && gdraft) {
            if ((await confirmDialog(`Delete the group “${esc(gdraft._old)}” from this chat? Its messages stay in the story.`)) && alive()) { M.removeGroup(gdraft._old); gsel = null; gdraft = null; setDirty('group', false); save(); draw(); }
            return;
        }
        if (a === 'add') {
            const n = root.querySelector('[data-new]').value.trim(); if (!n) return;
            const id = slug(n); if (!id) { toastr.warning('Include at least one letter or number in the name.', 'Phone Sim'); return; }
            const c = M.upsertChar({ id, name: n, handle: n, hasPhone: true }, 'user'); if (!c) return;
            c.locked = true; sel = c.id; save(); syncSettingsUi(); draw(); return;
        }
        if (a === 'buildapp' && sel) { await api.buildAppFor(sel, root.querySelector('[data-appreq]').value); if (alive()) draw(); return; }
        if (a === 'refreshapps' && sel) { await api.refreshAppContent(sel); return; }
        if (a === 'openphone' && sel) { api.openPopout({ pov: sel }); return; }
        if (a === 'export') {
            const copy = JSON.parse(JSON.stringify(M.mem));
            if (copy.settingsOverride && typeof copy.settingsOverride === 'object') {
                copy.settingsOverride = typeof api.stripSettingsSecrets === 'function'
                    ? api.stripSettingsSecrets(copy.settingsOverride)
                    : stripSecretKeys(copy.settingsOverride);
            }
            const blob = new Blob([JSON.stringify(copy, null, 1)], { type: 'application/json' });
            const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = M.file; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); return;
        }
        if (a === 'prune') {
            const keep = new Set(api.validRecords().map(r => r.key));
            const drop = Object.keys(M.mem.blocks || {}).filter(k => !keep.has(k));
            if (!drop.length) { toastr.info('No old screens to drop.', 'Phone Sim'); return; }
            if (!(await confirmDialog(`Drop ${drop.length} phone screen${drop.length === 1 ? '' : 's'} from deleted or swiped-away messages? This cannot be undone.`)) || !alive()) return;
            const libDraft = captureLibDraft();
            drop.forEach(k => delete M.mem.blocks[k]); save(); draw(); restoreLibDraft(libDraft);
            toastr.info(`${drop.length} old screens dropped.`, 'Phone Sim'); return;
        }
        if (a === 'wipe') {
            const ok = await confirmDialog('Wipe all phone memory for this chat? Texts, characters, apps, events, rules, plot arcs, and notes in it are deleted. Your chat messages stay.');
            if (ok && alive()) {
                const libDraft = captureLibDraft();
                wipeChatMemory(api);
                sel = null; gsel = null; clearChatDirty();
                plotUi.wxState = null; plotUi.hlState = null; plotUi.wxFocus = null;
                plotUi.immState = null; plotUi.optInState = null; plotUi.evAlertRevealed = null;
                draw(); restoreLibDraft(libDraft); refreshBadges();
                toastr.info('Chat phone memory wiped.', 'Phone Sim');
            }
            return;
        }
        if (a === 'bk-write' || a === 'bk-check' || a === 'bk-recover') {
            if (act.disabled) return;
            act.disabled = true;
            const statusEl = root.querySelector('[data-bk-status]');
            const setStatus = txt => {
                if (closed) return;
                const el = root.querySelector('[data-bk-status]') || statusEl;
                if (el) el.textContent = txt;
            };
            const redBoth = txt => {
                const s1 = redactPathForAuthor(m0, String(txt ?? ''));
                return (M.mem && M.mem !== m0) ? redactPathForAuthor(M.mem, s1) : s1;
            };
            const sh = h => { const s0 = String(h || ''); return s0.length > 12 ? s0.slice(0, 12) + '…' : s0; };
            try {
                if (a === 'bk-write') {
                    const r = await api.writeBackup();
                    if (!alive()) return;
                    if (r && r.ok) {
                        const msg = `Backup written (${sh(r.checksum) || 'ok'}).`;
                        setStatus(msg);
                        toastr.success(msg, 'Phone Sim', { escapeHtml: true });
                    } else {
                        const rawWhy = (r && (r.skipped || r.error)) || 'skipped';
                        const msg = rawWhy === 'empty' ? 'Backup skipped: chat memory is empty.' : `Backup not written (${redBoth(rawWhy)}).`;
                        setStatus(msg);
                        toastr.info(msg, 'Phone Sim', { escapeHtml: true });
                    }
                } else if (a === 'bk-check') {
                    const bk = await api.inspectBackup();
                    if (!alive()) return;
                    let when = '';
                    const atNum = bk ? Number(bk.at) : NaN;
                    if (Number.isFinite(atNum) && atNum > 0) {
                        try { when = new Date(atNum).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'; } catch (_e) { when = ''; }
                    }
                    if (bk && bk.exists && bk.valid) {
                        const msg = `Valid backup${when ? ' · ' + when : ''}${bk.checksum ? ' · sha256 ' + sh(bk.checksum) : ''}`;
                        setStatus(msg);
                        toastr.success(msg, 'Phone Sim', { escapeHtml: true });
                    } else if (bk && bk.exists) {
                        const msg = `Invalid backup: ${redBoth(bk.error || 'checksum mismatch')}`;
                        setStatus(msg);
                        toastr.warning(msg, 'Phone Sim', { escapeHtml: true });
                    } else {
                        setStatus('No rolling backup file found for this chat.');
                        toastr.info('No rolling backup file found for this chat.', 'Phone Sim', { escapeHtml: true });
                    }
                } else {
                    const ok = await confirmDialog('Recover this chat’s phone memory from its rolling backup? Current in-memory changes since the backup will be replaced (loaded into memory only until your next save).', { okButton: 'Recover from backup', cancelButton: 'Cancel' });
                    if (!ok || !alive()) return;
                    const r = await api.recoverFromBackup({ save: false });
                    const restored = !!(r && (r.ok || r.restoredInMemory));
                    if (restored) {
                        const expectedEpoch = Number.isInteger(r.chatEpoch) ? r.chatEpoch : epoch;
                        if (api.state.chatEpoch !== expectedEpoch) return;
                        if (r.mem && M.mem !== r.mem) return;
                        if (closed) return;
                        const libDraft = captureLibDraft();
                        if (typeof api.rebuildEngine === 'function') api.rebuildEngine();
                        if (typeof api.refreshPopout === 'function') api.refreshPopout();
                        if (typeof api.updateBadge === 'function') { try { api.updateBadge(); } catch (_e) { /* ignore */ } }
                        sel = null; gsel = null; clearChatDirty();
                        draw(); restoreLibDraft(libDraft); refreshBadges();
                        if (r.ok) {
                            const msg = `Recovered from rolling backup${r.saved ? ' and saved to disk' : ' (in memory)'}.`;
                            setStatus(msg);
                            toastr.success(msg, 'Phone Sim', { escapeHtml: true });
                        } else {
                            const msg = `Backup restored in memory, but saving to disk failed: ${redBoth(r.error || 'save failed')}`;
                            setStatus(msg);
                            toastr.warning(msg, 'Phone Sim', { escapeHtml: true });
                        }
                    } else if (alive()) {
                        const msg = redBoth((r && r.error) || 'Backup recovery failed.');
                        setStatus(msg);
                        toastr.error(msg, 'Phone Sim', { escapeHtml: true });
                    }
                }
            } catch (err) {
                if (alive()) toastr.error(redBoth((err && err.message) || err), 'Phone Sim', { escapeHtml: true });
            } finally {
                act.disabled = false;
            }
            return;
        }
        if (a === 'castToLib') {
            if (dirty.has('library JSON') && !(await confirmLeave())) return;
            if (!alive()) return;
            const s = api.S();
            const base = s.customLibrary || api.library();
            const L = JSON.parse(JSON.stringify(base && typeof base === 'object' ? base : { characters: [] }));
            sanitizeJsonObject(L);
            L.characters = Array.isArray(L.characters) ? L.characters.filter(isPlain) : [];
            L.groups = Array.isArray(L.groups) ? L.groups.filter(isPlain) : [];
            let strippedMysteries = 0;
            Object.values(M.mem.cast || {}).forEach(c => {
                if (!c || typeof c !== 'object') return;
                const copy = JSON.parse(JSON.stringify(c));
                sanitizeJsonObject(copy);
                delete copy.locked; delete copy.firstSeen; delete copy.source;
                const hid = isHiddenMystery(c);
                const hidMyst = hid || !!(c.mystery && c.mystery.hideFromMe === true);
                const isHidden = hid || isHiddenProfile(c);
                const dropNarr = isHidden || kindOf(c) === 'entity';
                const hasHiddenSpoiler = txt => {
                    if (containsHiddenSpoiler(M.mem, txt, { aboutId: c.id, includeSecretNames: true })) return true;
                    if (hidMyst && !hid && typeof c.id === 'string' && c.id && !BAD_KEYS.has(c.id)) {
                        const tmpCast = Object.assign(Object.create(null), M.mem.cast);
                        tmpCast[c.id] = Object.assign(Object.create(null), c, {
                            kind: 'mystery',
                            mystery: Object.assign(Object.create(null), c.mystery, { revealed: false }),
                        });
                        return containsHiddenSpoiler(Object.assign(Object.create(null), M.mem, { cast: tmpCast }), txt, { aboutId: c.id, includeSecretNames: true });
                    }
                    return false;
                };
                if (hidMyst) {
                    delete copy.mystery;
                    strippedMysteries++;
                }
                if (isHidden) {
                    delete copy.texting;
                    if (copy.bio && hasHiddenSpoiler(copy.bio)) delete copy.bio;
                    if (copy.persona && hasHiddenSpoiler(JSON.stringify(copy.persona))) delete copy.persona;
                }
                if (dropNarr) {
                    delete copy.narrative;
                    if (isPlain(copy.userSet)) {
                        for (const uk of Object.keys(copy.userSet)) {
                            if (uk.startsWith('narrative:')) delete copy.userSet[uk];
                        }
                    }
                } else if (copy.narrative !== undefined) {
                    const nn = normalizeNarrativeProfile(copy.narrative);
                    if (nn) copy.narrative = nn;
                    else delete copy.narrative;
                }
                const i = L.characters.findIndex(x => x.id === c.id);
                if (i >= 0) {
                    const merged = Object.assign({}, L.characters[i], copy);
                    if (hidMyst) delete merged.mystery;
                    if (isHidden) {
                        delete merged.texting;
                        if (!hasOwn(copy, 'bio') && merged.bio && hasHiddenSpoiler(merged.bio)) delete merged.bio;
                        if (!hasOwn(copy, 'persona') && merged.persona && hasHiddenSpoiler(JSON.stringify(merged.persona))) delete merged.persona;
                    }
                    if (dropNarr || !hasOwn(copy, 'narrative')) delete merged.narrative;
                    if (dropNarr && isPlain(merged.userSet)) {
                        const us = Object.assign({}, merged.userSet);
                        for (const uk of Object.keys(us)) {
                            if (uk.startsWith('narrative:')) delete us[uk];
                        }
                        merged.userSet = us;
                    }
                    L.characters[i] = merged;
                } else {
                    L.characters.push(copy);
                }
            });
            (M.mem.groups || []).forEach(g => {
                if (!g || typeof g !== 'object') return;
                if (!L.groups.some(x => x.name === g.name)) L.groups.push(sanitizeJsonObject(JSON.parse(JSON.stringify(g))));
            });
            s.customLibrary = L; s.library = 'custom'; api.saveSettings(); setDirty('library JSON', false); save(); draw();
            toastr.success(strippedMysteries ? `Copied into your custom library (${strippedMysteries} hidden mystery secret block${strippedMysteries === 1 ? '' : 's'} stripped).` : 'Copied into your custom library.', 'Phone Sim', { escapeHtml: true });
        }
    });

    root.addEventListener('change', async e => {
        const t = e.target; if (!t || !t.dataset) return;
        if (t.closest && (t.closest('[data-plot-host]') || t.closest('[data-settings-pane]'))) return;
        if (t.dataset.s || t.dataset.path || t.dataset.ui || t.dataset.auton || t.dataset.profileSel || t.dataset.stSearch !== undefined) return;
        if (t.name === 'phx-scope' || t.name === 'phx-studio-scope') return;
        if (t.dataset.libfile !== undefined && t.files && t.files[0]) {
            const epoch0 = api.state.chatEpoch; const mm0 = M && M.mem;
            const alive0 = () => (M && M.mem) === mm0 && api.state.chatEpoch === epoch0;
            if (dirty.has('library JSON') && !(await confirmLeave())) { t.value = ''; return; }
            if (!alive0()) return;
            try {
                const raw = await t.files[0].text();
                if (!alive0()) return;
                const j = validateLibrary(JSON.parse(raw));
                api.S().customLibrary = j; api.S().library = 'custom'; api.saveSettings(); setDirty('library JSON', false); save(); draw();
                toastr.success(`Imported “${j.name || 'library'}” as your custom library.`, 'Phone Sim', { escapeHtml: true });
            } catch (err) { if (alive0()) toastr.error('Not a Phone Sim library file: ' + err.message, 'Phone Sim', { escapeHtml: true }); }
            return;
        }
        if (t.dataset.lib !== undefined) {
            const libDraft = captureLibDraft();
            api.S().library = t.value; api.saveSettings(); save(); draw(); restoreLibDraft(libDraft);
            return;
        }
        if (!hasChatNow()) return;
        const epoch = api.state.chatEpoch; const m0 = M.mem;
        const alive = () => !closed && M.mem === m0 && api.state.chatEpoch === epoch;
        if (t.dataset.addlib !== undefined && t.value) {
            const x = (api.library().characters || []).find(k => k && k.id === t.value);
            if (x && typeof x.id === 'string' && x.id && !BAD_KEYS.has(x.id)) {
                const existing = (M.mem.cast && hasOwn(M.mem.cast, x.id)) ? M.mem.cast[x.id] : null;
                if (existing && (isHiddenMystery(existing) || isHiddenProfile(existing))) return;
                const cp = Object.assign({}, x, { hasPhone: true });
                const cpHidden = isHiddenMystery(cp) || isHiddenProfile(cp);
                if (kindOf(cp) === 'entity' || cpHidden || (existing && kindOf(existing) === 'entity')) delete cp.narrative;
                else if (cp.narrative !== undefined) {
                    const nn = normalizeNarrativeProfile(cp.narrative);
                    if (nn) cp.narrative = nn;
                    else delete cp.narrative;
                }
                if (cpHidden) delete cp.texting;
                M.upsertChar(cp, 'library');
                sel = x.id;
                save();
                if (typeof api.updateInjection === 'function') api.updateInjection({ skipBadge: true });
                draw();
            }
            return;
        }
        if (t.dataset.import !== undefined && t.files && t.files[0]) {
            try {
                const j = JSON.parse(await t.files[0].text());
                if (!alive()) return;
                if (!isPlain(j)) throw new Error('Expected a JSON object.');
                const hasAppPerms = isPlain(j.appProfiles) || (isPlain(j.settingsOverride) && isPlain(j.settingsOverride.apps));
                const libDraft = captureLibDraft();
                if (typeof api.migrateImportedMemory === 'function') {
                    if (!api.migrateImportedMemory(j, M.mem)) throw new Error('Expected a JSON object.');
                } else {
                    sanitizeJsonObject(j);
                    if (j.settingsOverride && typeof j.settingsOverride === 'object') {
                        j.settingsOverride = typeof api.stripSettingsSecrets === 'function'
                            ? api.stripSettingsSecrets(j.settingsOverride)
                            : stripSecretKeys(j.settingsOverride);
                    }
                    const id = M.mem.chatId; const prevId = j.chatId;
                    Object.assign(M.mem, j); M.mem.chatId = id;
                    if (prevId && prevId !== id) M.mem.ancestorChatIds = [...new Set([...(Array.isArray(M.mem.ancestorChatIds) ? M.mem.ancestorChatIds : []), prevId])];
                    api.state.sceneCache = null;
                }
                clearProposalUndo(api);
                openMap.clear(); clearChatDirty();
                plotUi.wxState = null; plotUi.hlState = null; plotUi.wxFocus = null;
                plotUi.immState = null; plotUi.optInState = null; plotUi.evAlertRevealed = null;
                save(); syncSettingsUi(); api.updateInjection({ skipBadge: true }); if (api.updateBadge) api.updateBadge();
                draw(); restoreLibDraft(libDraft); refreshBadges();
                toastr.success(hasAppPerms ? 'Memory imported. Custom-app permissions were reset to safe defaults (Ask / Off).' : 'Memory imported.', 'Phone Sim', { escapeHtml: true });
            } catch (err) { if (alive()) toastr.error(String(err.message || err), 'Phone Sim', { escapeHtml: true }); }
            return;
        }
        if (t.dataset.glink !== undefined && gdraft) {
            readDraft(); const v = M.setGroup(gdraft, gdraft._old); M.linkGroup(t.dataset.glink, v.name, t.checked);
            gsel = v.name; gdraft = null; setDirty('group', false); save(); draw();
            toastr.success(t.checked ? 'Network linked: its members are in the group now.' : 'Network unlinked. Members stay until you remove them.', 'Phone Sim'); return;
        }
        if (t.dataset.g !== undefined) { setDirty('group', true); const d = root.querySelector('[data-grp-dirty]'); if (d) d.hidden = false; return; }
        if (t.dataset.kindfilter !== undefined) { kindFilter = t.value; draw(); return; }
        if (watcherChange(t, api)) { draw(); return; }
        if (t.dataset.cset || t.dataset.cbset) { if (canonChange(t, api)) draw(); return; }
        if (npcChange(t, api)) { draw(); return; }
        if (t.dataset.inst !== undefined && sel) { api.setAppInstalled(t.dataset.inst, sel, t.checked); draw(); return; }
        const plChange = t.closest ? t.closest('[data-phonelook]') : null;
        if (plChange) {
            const origSel = sel;
            if (sub !== 'cast' || !origSel || !hasOwn(M.mem.cast, origSel) || !M.mem.cast[origSel] || plChange.dataset.phonelook !== origSel) return;
            const plAlive = () => alive() && hasOwn(M.mem.cast, origSel) && !!M.mem.cast[origSel];
            const res = await handlePhoneLookChange(t, origSel, api, { alive: plAlive });
            if (plAlive() && res) {
                if ((res === true || res.redraw) && sub === 'cast' && sel === origSel && charTab === 'phone') draw();
                refreshBadges();
            }
            return;
        }

        const coiChange = t.closest ? t.closest('[data-char-optin],[data-char-locked-apps]') : null;
        if (coiChange) {
            const origSel = sel;
            const ownerAttr = (coiChange.dataset && (coiChange.dataset.charOptin || coiChange.dataset.charLockedApps)) || '';
            const ownerObj = (origSel && M.mem && M.mem.cast && hasOwn(M.mem.cast, origSel)) ? M.mem.cast[origSel] : null;
            if (sub !== 'cast' || !origSel || !ownerAttr || ownerAttr !== origSel || !ownerObj || isHiddenMystery(ownerObj) || ownerObj.hideFromMe === true) return;
            const coiAlive = () => alive() && hasOwn(M.mem.cast, origSel) && !!M.mem.cast[origSel] && !isHiddenMystery(M.mem.cast[origSel]) && M.mem.cast[origSel].hideFromMe !== true;
            const changed = await handlePhoneOptInChange(t, origSel, api, { alive: coiAlive });
            if (coiAlive() && changed && sub === 'cast' && sel === origSel && charTab === 'phone') draw();
            return;
        }
        if (t.closest && t.closest('.phx-oi-char,.phx-la-char')) return;
        const c = sub === 'cast' && sel && hasOwn(M.mem.cast, sel) ? M.mem.cast[sel] : null;
        if (!c) return;
        const nrRes = handleNarrativeChange(t, sel, api, root, {
            alive: () => alive() && M.mem === lastChatMem && api.state.chatEpoch === lastChatEpoch,
            chatEpoch: lastChatEpoch,
            chatId: lastChatId,
        });
        if (nrRes) {
            if (nrRes === 'saved') {
                refreshBadges();
                if (api.redrawBudget) { try { api.redrawBudget(); } catch (_e) { /* */ } }
            }
            return;
        }
        const snap = JSON.parse(JSON.stringify(c)); const pinNow = () => pinDiff(c, snap);
        const pz = psychChange(t, c); if (pz) { c.locked = true; save(); api.updateInjection(); if (pz === 'redraw') draw(); return; }
        const pc = profileChange(t, c, M, api); if (pc) { c.locked = true; pinNow(); save(); api.updateInjection(); if (pc === 'redraw') draw(); return; }
        if (t.closest && t.closest('[data-people]') && (t.dataset.kv || t.dataset.pp)) {
            const pe = await peopleChange(t, c, M, api);
            if (!alive()) return;
            if (pe) { c.locked = true; pinNow(); save(); if (pe === 'redraw') draw(); }
            return;
        }
        if (t.dataset.sec) {
            const sc = c.secret = Object.assign({ names: [], knownBy: [] }, c.secret || {}); const k = t.dataset.sec;
            if (!Array.isArray(sc.names)) sc.names = String(sc.names || '').split(',').map(x => x.trim()).filter(Boolean);
            if (k === 'names') { sc.names = t.value.split(',').map(x => x.trim()).filter(Boolean); scrubAliases(c); }
            else if (k === 'knownBy') { const set = new Set(sc.knownBy); t.checked ? set.add(t.value) : set.delete(t.value); sc.knownBy = [...set]; }
            else if (k === 'knowersMayUse' || k === 'revealed') sc[k] = !!t.checked;
            else return;
            if (!sc.names.length && !sc.knownBy.length) delete c.secret;
            c.locked = true; save(); api.updateInjection(); if (k === 'names' || k === 'revealed') draw(); return;
        }
        let changed = false;
        if (t.dataset.f && !BAD_KEYS.has(t.dataset.f)) {
            const f = t.dataset.f;
            if (f === 'texting' && (t.dataset.nrField === 'texting' || t.dataset.nrChar !== undefined || isHiddenProfile(c))) {
                if (M.mem !== lastChatMem || api.state.chatEpoch !== lastChatEpoch) return;
                if (t.dataset.nrChar && t.dataset.nrChar !== sel) return;
                if (isHiddenProfile(c)) return;
            }
            c[f] = t.type === 'checkbox' ? t.checked : f === 'aliases' ? t.value.split(',').map(x => x.trim()).filter(Boolean) : t.value;
            if (f === 'aliases') scrubAliases(c);
            changed = true;
        }
        else if (t.dataset.kv && KV_KEYS.has(t.dataset.kv)) {
            const kv = textToKv(t.value);
            c[t.dataset.kv] = t.dataset.kv === 'num' ? Object.fromEntries(Object.entries(kv).map(([k, v]) => [k, /^(y|yes|true|1|on)$/i.test(v)])) : kv;
            changed = true;
        }
        else if (t.dataset.col) { const l = root.querySelector('[data-col="l"]').value, r = root.querySelector('[data-col="r"]').value; c.colors = paletteFrom(l, r); changed = true; }
        else if (t.dataset.fx) { c.overlays = [...root.querySelectorAll('[data-fx]:checked')].map(x => x.dataset.fx); changed = true; }
        if (!changed) return; // never fall through and save on unrelated inputs
        c.locked = true; pinNow(); save();
        if (t.dataset.f === 'texting') {
            refreshNarrativeSection(root, sel, api);
        }
        if (t.dataset.f === 'handle' && t.dataset.aiApplying === '1') {
            const item = [...root.querySelectorAll('.phx-cast-item[data-sel]')].find(x => x.dataset.sel === sel);
            const sm = item && item.querySelector('small');
            if (sm) {
                const x = api.E().charById(sel);
                sm.textContent = `${kindIcon(c)} ${c.hasPhone === false ? 'no phone' : x.handle}${c.outreach && c.outreach.enabled ? ' · 📤' : ''}`;
            }
        } else if (['name', 'avatar', 'hasPhone', 'handle'].includes(t.dataset.f)) draw();
    });

    root.addEventListener('focusout', e => {
        const t = e && e.target;
        if (!t || !t.dataset || t.type !== 'number' || !hasChatNow()) return;
        if (t.dataset.cset === 'tokens') { canonFocusOut(t, api); return; }
        if (sub !== 'cast') return;
        if (t.dataset.plDev && sel && hasOwn(M.mem.cast, sel) && M.mem.cast[sel]) {
            const pl = t.closest ? t.closest('[data-phonelook]') : null;
            if (!pl || pl.dataset.phonelook === sel) handlePhoneLookFocusOut(t, sel, api);
            return;
        }
        if (t.dataset.o === undefined && t.dataset.mem === undefined && t.dataset.my === undefined) return;
        if (!(t.validity && t.validity.badInput) && String(t.value ?? '').trim() !== '' && Number.isFinite(Number(t.value))) return;
        const c = sel && hasOwn(M.mem.cast, sel) ? M.mem.cast[sel] : null;
        if (c) profileChange(t, c, M, api);
    });

    const onBeforeUnload = ev => { if (!dirty.size) return; ev.preventDefault(); ev.returnValue = ''; };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('beforeunload', onBeforeUnload);
    const tipsCtrl = bindTooltips(root);
    const detailsCtrl = bindDetailsMemory(root, openMap);
    let aiT = null, mo = null;
    if (typeof MutationObserver === 'function') {
        mo = new MutationObserver(() => { clearTimeout(aiT); aiT = setTimeout(() => enhanceAssist(root, api), 60); });
        try { mo.observe(root, { childList: true, subtree: true }); } catch (e) { mo = null; }
    }
    const studioEntry = {
        root, navigate, draw,
        isClosed: () => closed,
        cleanupHost: () => { runHostCleanup(); clearChatDirty(); },
        checkChat: () => {
            const curMem = M && M.mem;
            if (curMem !== lastChatMem || api.state.chatEpoch !== lastChatEpoch) {
                const hadChat = !!lastChatMem;
                const hasChat = !!curMem;
                runHostCleanup();
                clearChatDirty();
                plotUi.amxState = null;
                plotUi.homeThemeTarget = null;
                plotUi.themeOwner = null;
                plotUi.wxState = null;
                plotUi.hlState = null;
                plotUi.wxFocus = null;
                plotUi.immState = null;
                plotUi.optInState = null;
                const hadRevealedAlert = !!(
                    (plotUi.evAlertRevealed instanceof Set && plotUi.evAlertRevealed.size)
                    || (plotUi.ruleAlertRevealed instanceof Set && plotUi.ruleAlertRevealed.size)
                );
                plotUi.evAlertRevealed = null;
                plotUi.ruleAlertRevealed = null;
                if (plotUi.themeScope === 'phone' || (!curMem && plotUi.themeScope === 'chat')) plotUi.themeScope = null;
                pruneAssistUndo(root);
                const uSlot = root.querySelector('[data-st-aiundo]');
                if (uSlot) uSlot.innerHTML = renderUndoBarHtml(api, { dkey: 'st-ai-undo', compact: true });
                const needRedraw = (hub === 'settings' && (((sub === 'display' || sub === 'library') && hadChat !== hasChat) || (sub === 'api' && (hadChat !== hasChat || !hasChat)) || sub === 'weather'))
                    || (hub === 'plot' && (sub === 'hotlines' || sub === 'immersion' || (sub === 'events' && hadRevealedAlert)))
                    || (hub === 'apps' && ((sub === 'apps' && plotUi.appSel === '__optin') || sub === 'images'));
                if (!closed && needRedraw) redrawKeepingLib();
                else if (!closed) {
                    root.querySelectorAll('[data-cb-preview-out]').forEach(el => { el.innerHTML = ''; el.hidden = true; });
                }
            }
        },
        redrawIfStale: () => {
            if (closed) return;
            const curMem = M && M.mem;
            if (curMem !== lastChatMem || api.state.chatEpoch !== lastChatEpoch) redrawKeepingLib();
        },
        refreshWeather: () => {
            if (closed) return;
            if (weatherCtrl && typeof weatherCtrl.refresh === 'function') weatherCtrl.refresh();
            if (immCtrl && typeof immCtrl.refresh === 'function') immCtrl.refresh();
        },
        refreshThemePreview: () => {
            if (closed || !themeCtrl || typeof themeCtrl.refreshPreview !== 'function') return;
            lastPreviewLook = snapPhoneLook();
            themeCtrl.refreshPreview();
        },
        syncPhoneLook: () => {
            if (closed || !themeCtrl || typeof themeCtrl.refreshPreview !== 'function') return;
            const cur = snapPhoneLook();
            if (cur === lastPreviewLook) return;
            lastPreviewLook = cur;
            themeCtrl.refreshPreview();
        },
        syncNarrative: () => {
            if (closed || sub !== 'cast' || charTab !== 'identity' || !sel || !hasChatNow()) return;
            if ((M && M.mem) !== lastChatMem || api.state.chatEpoch !== lastChatEpoch) return;
            const curC = (M.mem.cast && hasOwn(M.mem.cast, sel)) ? M.mem.cast[sel] : null;
            const expected = narrativeSectionMode(curC, sel);
            const sec = [...root.querySelectorAll('[data-nr-section]')].find(el => el && el.dataset && el.dataset.nrSection === sel) || null;
            const mounted = sec
                ? (sec.dataset.nrMasked === '1' ? 'masked' : (sec.dataset.nrUnrevealed === '1' ? 'unrevealed' : 'full'))
                : (root.querySelector('[data-nr-entity-masked="1"]') ? 'entity-masked'
                    : (root.querySelector('[data-f="texting"]') ? 'entity' : 'none'));
            if (mounted !== expected) { draw(); return; }
            if (expected === 'full' || expected === 'unrevealed') {
                const ok = refreshNarrativeSection(root, sel, api, { fromDom: sec.dataset.nrDirty === '1' });
                if (!ok) draw();
            }
        },
        onOverrideClear: () => {
            if (sub === 'costs' && typeof plotUi.redrawCosts === 'function') plotUi.redrawCosts();
            else if (sub === 'apps' && typeof plotUi.refreshAppsRouting === 'function') plotUi.refreshAppsRouting();
            else if (sub === 'themes') {
                const hSlot = root.querySelector('[data-hometheme-est]');
                if (hSlot) hSlot.innerHTML = estBadge(api, 'suggest');
            }
        },
    };
    const unbindAiUndo = bindUndoBar(root, api, {
        alive: () => !closed,
        beforeUndo: () => confirmLeave(),
        onUndo: () => { if (!closed) { draw(); refreshBadges(); syncSettingsUi(); } },
    });
    openStudios.add(studioEntry);
    activeStudio = studioEntry;
    try {
        draw();
        await ctx().callGenericPopup(root, ctx().POPUP_TYPE.TEXT, '', {
            wide: true, large: true, allowVerticalScrolling: true, okButton: 'Done',
            onClosing: () => (dirty.size ? confirmLeave() : true),
        });
    } finally {
        closed = true;
        runHostCleanup();
        openStudios.delete(studioEntry);
        clearTimeout(aiT);
        clearTimeout(mountTimer);
        clearTimeout(revealTimer);
        if (mo) mo.disconnect();
        pruneAssistUndo(root, { force: true });
        unbindAiUndo();
        tipsCtrl.destroy();
        detailsCtrl.destroy();
        if (typeof root.removeEventListener === 'function') root.removeEventListener('toggle', onNarrToggle, true);
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('beforeunload', onBeforeUnload);
        if (activeStudio && activeStudio.root === root) {
            activeStudio = (prevStudio && openStudios.has(prevStudio)) ? prevStudio : ([...openStudios].pop() || null);
        }
        syncSettingsUi();
    }
}

export const formatLockedLine = x => (typeof x === 'string' ? x : (x && x.premise ? `${x.label || x.name || x.text || ''} :: ${x.premise}` : (x && (x.label || x.name || x.text)) || '')).trim();
export function mergeLockedLines(prevList, rawText) {
    const all = Array.isArray(prevList) ? prevList : [];
    const unlocked = all.filter(x => x && typeof x === 'object' && x.locked === false);
    const active = all.filter(x => !(x && typeof x === 'object' && x.locked === false));
    const lines = String(rawText || '').split('\n').map(x => x.trim()).filter(Boolean);
    const claimed = new Set();
    const byLine = new Map();
    active.forEach((x, idx) => {
        const k = formatLockedLine(x);
        if (!k) return;
        if (!byLine.has(k)) byLine.set(k, []);
        byLine.get(k).push(idx);
    });
    const out = new Array(lines.length).fill(null);
    lines.forEach((line, i) => {
        const q = byLine.get(line);
        if (q && q.length) { const idx = q.shift(); claimed.add(idx); out[i] = active[idx]; }
    });
    const byLabel = new Map();
    active.forEach((x, idx) => {
        if (claimed.has(idx) || !x || typeof x !== 'object') return;
        const lbl = String(x.label || x.name || x.text || '').trim().toLowerCase();
        if (!lbl) return;
        if (!byLabel.has(lbl)) byLabel.set(lbl, []);
        byLabel.get(lbl).push(idx);
    });
    lines.forEach((line, i) => {
        if (out[i] != null) return;
        const sep = line.indexOf('::');
        const lbl = (sep >= 0 ? line.slice(0, sep) : line).trim();
        let idx = null;
        const q = byLabel.get(lbl.toLowerCase());
        while (q && q.length) { const cand = q.shift(); if (!claimed.has(cand)) { idx = cand; break; } }
        if (idx == null && lines.length === active.length && !claimed.has(i) && active[i] && typeof active[i] === 'object') idx = i;
        if (idx == null) { out[i] = line; return; }
        claimed.add(idx);
        const next = Object.assign({}, active[idx], { label: lbl });
        if (sep >= 0) next.premise = line.slice(sep + 2).trim(); else delete next.premise;
        out[i] = next;
    });
    return [...out, ...unlocked];
}

/** Per-character secret real name block (global `names.tellReal` lives in Continuity & Lore → Names & Secrets). */
function secretSection(c, m) {
    const sc = c.secret || {};
    const names = (Array.isArray(sc.names) ? sc.names : String(sc.names || '').split(',').map(x => x.trim()).filter(Boolean)).join(', ');
    const kb = new Set(sc.knownBy || []);
    const others = Object.values(m.cast || {}).filter(o => o.id !== c.id && o.kind !== 'entity');
    return `<details class="phx-sec phx-secret" data-dkey="prof-secret:${esc(c.id)}" ${names ? 'open' : ''}><summary>🕶 Secret real name${names ? (sc.revealed ? ' · revealed' : ' · hidden') : ''}</summary>
      <small class="phx-dim">Everyone sees “${esc(c.name || c.id)}”. The real name below still matches this person internally, while staying out of public lists. <button type="button" class="phx-sw-link" data-jump="continuity:names">⚙ Global secret-name settings</button></small>
      <label>Real name(s) <small>(comma, e.g. full name and first name)</small><input class="text_pole" data-sec="names" value="${esc(names)}" placeholder="their real full name, first name"></label>
      ${names ? `<div class="phx-dim">Who knows it in the story:</div>
      <div class="phx-row" style="flex-wrap:wrap">${others.map(o => `<label class="checkbox_label"><input type="checkbox" data-sec="knownBy" value="${esc(o.id)}" ${kb.has(o.id) ? 'checked' : ''}> ${esc(o.name || o.id)}</label>`).join('') || '<small>No one else in the cast yet.</small>'}</div>
      <label class="checkbox_label"><input type="checkbox" data-sec="knowersMayUse" ${sc.knowersMayUse ? 'checked' : ''}> People who know may use it, only when alone with ${esc(c.name || c.id)}</label>
      <label class="checkbox_label"><input type="checkbox" data-sec="revealed" ${sc.revealed ? 'checked' : ''}> Revealed: the secret is out, treat these as normal other names</label>
      <div class="phx-row"><button type="button" class="menu_button phx-mini" data-act="secbrief">✨ Compile brief</button></div>` : ''}
    </details>`;
}

function staleIdsNote(api) {
    const list = api.staleIds(); if (!list.length) return '';
    return `<div class="phx-note">⚠ ${list.length === 1 ? 'One person still uses' : list.length + ' people still use'} an id from an earlier name: ${list.map(x => `<code>${esc(x.id)}</code> (now ${esc(x.name)})`).join(', ')}. <button type="button" class="menu_button phx-mini" data-act="rekeyall">Update ids</button></div>`;
}

// Non-blocking 5-step Story Setup Wizard (zero auto-fired AI calls) and dismissible setup banner.
import { esc } from './engine.js';
import { isSafeKey, isProposalAbort } from './ai-propose.js';
import { SETUP_STEPS, normalizeSetupStep } from './ai-generators.js';
import { ALL_FILL_FIELDS } from './profiles.js';
import { THEME_PACK_LIST, THEME_PACKS } from './phone-theme.js';
import { bindTooltips, bindDetailsMemory } from './ui-helpers.js';
import { renderThemePackCardsHtml, runThemeOp } from './ui-theme.js';
import { createFieldContext, resetFieldContextTokens, tokValue, untokValue, isPlain, hasOwn } from './ui-propose-fields.js';
import {
    readMem, readSettings, makeAlive, safeToast, safeText, safeErrorText, safeProseText,
    hasOverriddenApiMethod, isCadenceItem,
    renderSourcePickerHtml, renderEstimateHtml,
    renderThemeTargetHtml, renderThemeProviderNoteHtml,
    allowedThemeProviderFields, sanitizeThemeProviderOpts,
    renderUndoBarHtml, bindUndoBar,
    createReviewState, refreshReviewContext, renderProposalReview, bindProposalReview,
    renderApiMixPanelHtml, bindApiMixPanel,
    visibleCastList, renderFillFieldsPickerHtml, coreFillFields, narrativeFillFields, hasNarrativeFillField,
    defaultNarrativeFillSources,
} from './ui-propose.js';

const stCtx = () => (typeof SillyTavern !== 'undefined' && SillyTavern.getContext ? SillyTavern.getContext() : null);

export const SETUP_STEP_META = Object.freeze([
    { id: 'basics', num: 1, label: 'Basics & Budget', icon: '🕰', desc: 'Start date, time, weekday, climate, units, narrative style dials, and a zero-token API-mix & budget preset.' },
    { id: 'world', num: 2, label: 'World & Style', icon: '🌍', desc: 'World sheet, World Design Brief, carrier/app names, and image generation style.' },
    { id: 'cast', num: 3, label: 'Cast & Web', icon: '👥', desc: 'Detect characters from card, persona, lorebooks, and chat; batch-fill profiles; seed initial Web links.' },
    { id: 'social', num: 4, label: 'Social & NPCs', icon: '🕸', desc: 'Networks, group chats, and starter NPCs or entities with roles, places, areas, and entity details.' },
    { id: 'apps', num: 5, label: 'Apps & Starters', icon: '📲', desc: 'App theme (chat or card/group), opt-in base apps, and starter automations, shared feeds, and plot arcs (OFF by default).' },
]);

let _setupSeq = 0;

function readSetupStatus(api) {
    try {
        if (api && typeof api.setupStatus === 'function') return api.setupStatus() || null;
        if (api && api.propose && typeof api.propose.setupStatus === 'function') return api.propose.setupStatus() || null;
    } catch (_e) { /* */ }
    return null;
}

function isStepDone(status, stepId, localDone) {
    if (localDone && localDone.has(stepId)) return true;
    if (!status) return false;
    const sd = status.stepsDone;
    if (Array.isArray(sd)) return sd.includes(stepId);
    if (isPlain(sd)) return !!sd[stepId];
    return false;
}

function readOptInApps(api) {
    try {
        if (api && api.propose && typeof api.propose.optInApps === 'function') return api.propose.optInApps() || [];
    } catch (_e) { /* */ }
    return [];
}

/** Render a non-blocking, dismissible Story Setup banner when `api.setupStatus().pending` is true. */
export function setupBannerHtml(api, { compact = false } = {}) {
    const st = readSetupStatus(api);
    if (!st || !st.pending) return '';
    const doneCount = SETUP_STEPS.filter(k => isStepDone(st, k, null)).length;
    return `<div class="phx-setup-banner${compact ? ' is-compact' : ''}" data-setup-banner>
      <div class="phx-setup-banner-txt">
        <b>✨ Story Setup Wizard</b>
        <small class="phx-dim">${doneCount ? `${doneCount}/${SETUP_STEPS.length} steps done · ` : ''}Set up clock, style, budget, world, cast, and apps step by step. Nothing runs until you click.</small>
      </div>
      <div class="phx-row">
        <button type="button" class="menu_button phx-mini" data-setup-act="open">✨ Open setup</button>
        <button type="button" class="menu_button phx-mini" data-setup-act="later">Later</button>
        <button type="button" class="menu_button phx-mini" data-setup-act="never">Don’t ask again</button>
      </div>
    </div>`;
}

/** Handle a click on a `[data-setup-act]` banner button. Returns `true` when consumed. */
export async function handleSetupBannerClick(target, api, { alive = null, onChange = null } = {}) {
    const btn = target && typeof target.closest === 'function' ? target.closest('[data-setup-act]') : null;
    if (!btn || btn.disabled) return false;
    const isAlive = alive || makeAlive(api);
    if (!isAlive()) return true;
    const act = btn.dataset.setupAct;
    btn.disabled = true;
    try {
        if (act === 'open') {
            if (typeof api.openStorySetup === 'function') await api.openStorySetup();
            else await openStorySetup(api);
        } else if (act === 'later' || act === 'never') {
            const permanent = act === 'never';
            if (typeof api.dismissStorySetup === 'function') await api.dismissStorySetup({ permanent });
            else if (api.propose && typeof api.propose.dismissSetup === 'function') await api.propose.dismissSetup({ permanent });
        } else {
            return false;
        }
        if (isAlive() && typeof onChange === 'function') await onChange(act);
    } catch (err) {
        if (isAlive()) safeToast('error', (err && err.message) || err, api);
    } finally {
        btn.disabled = false;
    }
    return true;
}

function makeSlotState() {
    return {
        sources: null,
        selectedSources: null,
        baseSelectedSources: null,
        sourcesTouched: false,
        estimate: null,
        estLoading: false,
        estError: '',
        estNote: '',
        direction: '',
        proposal: null,
        rState: null,
        busy: false,
        error: '',
    };
}

function readChatId(api) {
    const m = readMem(api);
    if (m && m.chatId) return String(m.chatId);
    const M = api && api.state ? api.state.memory : null;
    if (M && M.chatId) return String(M.chatId);
    return '';
}

/** Open the non-blocking 5-step Story Setup Wizard modal. */
export async function openStorySetup(api, opts = {}) {
    const o = isPlain(opts) ? opts : {};
    const outcome = { ok: true, completed: false, dismissed: false, permanent: false, appliedSteps: [] };
    const doc = typeof document !== 'undefined' ? document : null;
    const c0 = stCtx();
    if (!doc || typeof doc.createElement !== 'function' || !c0 || typeof c0.callGenericPopup !== 'function' || !c0.POPUP_TYPE) {
        return Object.assign(outcome, { ok: false, aborted: true });
    }
    const prefix = `phx-su${++_setupSeq}`;
    const openMap = new Map();
    const abortCtrl = typeof AbortController === 'function' ? new AbortController() : null;
    let closed = false;
    let estTimer = null;
    let estSeq = 0;
    let footBusy = false;
    let revCtrl = null;
    let amxCleanup = null;
    let undoCleanup = null;
    let detailsCtrl = null;
    let unbindTips = null;
    const m = readMem(api);
    const hasChat = !!m;
    const initEpoch = api && api.state ? api.state.chatEpoch : 0;
    const initChatId = readChatId(api);
    const alive = makeAlive(api, () => !closed && readChatId(api) === initChatId);

    const initialStep = normalizeSetupStep(o.step) || 'basics';
    let step = initialStep;
    let castSub = 'detect'; // 'detect' | 'profiles' | 'web'
    let status = readSetupStatus(api);
    const localDone = new Set();
    const manualDone = new Set();
    const skipped = new Set();
    const stepUndoIds = new Map();
    const undoToStep = new Map();
    const slots = Object.create(null);
    const slotKey = () => (step === 'cast' ? `cast:${castSub}` : step);
    const getSlot = (k = slotKey()) => { if (!slots[k]) slots[k] = makeSlotState(); return slots[k]; };
    const recordStepUndo = (stepId, undoId) => {
        const uid = undoId ? String(undoId) : '';
        if (!stepId || !uid) return;
        let set = stepUndoIds.get(stepId);
        if (!set) { set = new Set(); stepUndoIds.set(stepId, set); }
        set.add(uid);
        undoToStep.set(uid, stepId);
    };

    const readCardInfo = () => {
        if (api && typeof api.cardThemeInfo === 'function') {
            try { return api.cardThemeInfo() || null; } catch (_e) { return null; }
        }
        if (api && typeof api.getThemeModel === 'function') {
            try { return api.getThemeModel('')?.cardInfo || null; } catch (_e) { return null; }
        }
        return null;
    };
    const readLayerPack = target => {
        let model = null;
        if (api && typeof api.getThemeModel === 'function') {
            try { model = api.getThemeModel(''); } catch (_e) { model = null; }
        }
        const layers = (model && isPlain(model.layers)) ? model.layers : {};
        const layer = target === 'card' ? layers.card : layers.chat;
        return typeof layer?.pack === 'string' ? layer.pack : '';
    };
    const amxState = { selected: 'hybrid', tierProfiles: {}, lastUndoId: '' };
    const cardInfo0 = readCardInfo();
    const cfg = {
        includeWeb: true,
        batchIds: visibleCastList(api).map(([id]) => id),
        batchIdsTouched: false,
        batchFields: coreFillFields(),
        batchMode: 'per-char',
        webFeelings: true,
        webKnows: true,
        webThreads: true,
        themeTarget: (o.target === 'card' && cardInfo0 && cardInfo0.available) ? 'card' : 'chat',
        providerOpts: sanitizeThemeProviderOpts(api, o.providerOpts),
        enableTicked: false,
        optAppsDraft: Object.create(null),
        optAppsBusy: false,
        packBusy: false,
    };
    const syncOptAppsDraft = () => {
        for (const a of readOptInApps(api)) {
            if (a && isSafeKey(a.id)) cfg.optAppsDraft[a.id] = !!a.enabled;
        }
    };
    syncOptAppsDraft();

    const visibleBatchIds = () => {
        const cast = visibleCastList(api);
        if (!cfg.batchIdsTouched) {
            cfg.batchIds = cast.map(([id]) => id);
            return cfg.batchIds.slice();
        }
        const allowed = new Set(cast.map(([id]) => id));
        cfg.batchIds = [...new Set(cfg.batchIds.filter(id => allowed.has(id)))];
        return cfg.batchIds.slice();
    };

    let tokCtx = createFieldContext(api, { prefix: `${prefix}-tk`, dkeyPrefix: prefix });

    const runKindFor = () => `setup:${step}`;

    const buildRunOpts = (estimateOnly = false) => {
        const sl = getSlot();
        const ro = {};
        if (sl.direction.trim()) ro.direction = sl.direction.trim();
        if (sl.sourcesTouched && Array.isArray(sl.selectedSources)) ro.sources = sl.selectedSources.slice();
        if (step === 'cast' && castSub === 'detect') {
            ro.includeWeb = !!cfg.includeWeb;
            if (!cfg.includeWeb) ro.mode = 'detect';
        }
        if (step === 'cast' && castSub === 'profiles') {
            ro.mode = 'profiles';
            ro.batchMode = cfg.batchMode;
            ro.ids = visibleBatchIds();
            ro.fields = cfg.batchFields.slice();
            if (!sl.sourcesTouched && hasNarrativeFillField(cfg.batchFields)) {
                ro.sources = defaultNarrativeFillSources(api);
            }
        }
        if (step === 'cast' && castSub === 'web') {
            ro.mode = 'web';
            ro.includeFeelings = cfg.webFeelings;
            ro.includeKnows = cfg.webKnows;
            ro.includeThreads = cfg.webThreads;
        }
        if (step === 'apps') {
            ro.target = cfg.themeTarget;
            const po = sanitizeThemeProviderOpts(api, cfg.providerOpts);
            if (Object.keys(po).length) ro.providerOpts = po;
        }
        if (abortCtrl) ro.signal = abortCtrl.signal;
        if (estimateOnly) ro.estimateOnly = true;
        return ro;
    };

    const invokeRun = (kind, ro) => {
        if (kind.startsWith('setup:') && hasOverriddenApiMethod(api, 'proposeSetupStep')) {
            return api.proposeSetupStep(kind.slice(6), ro);
        }
        if (api && api.propose && typeof api.propose.run === 'function') return api.propose.run(kind, ro);
        if (kind.startsWith('setup:')) {
            const stKey = kind.slice(6);
            if (api && typeof api.proposeSetupStep === 'function') return api.proposeSetupStep(stKey, ro);
            if (api && api.propose && typeof api.propose.setupStep === 'function') return api.propose.setupStep(stKey, ro);
        }
        return Promise.resolve({ ok: false, error: 'Proposal engine is unavailable.' });
    };

    const blockedReason = () => {
        if (!hasChat) return 'Open a chat to run AI setup steps.';
        if (step === 'cast' && castSub === 'profiles') {
            if (!visibleBatchIds().length) return 'Select at least one character to batch-fill.';
            if (!cfg.batchFields.length) return 'Select at least one field to fill.';
        }
        if (step === 'cast' && castSub === 'web' && !cfg.webFeelings && !cfg.webKnows && !cfg.webThreads) {
            return 'Select at least one of feelings, knowledge, or open threads.';
        }
        return '';
    };

    const box = doc.createElement('div');
    box.className = 'phx-setup-modal';

    const refreshStatus = () => { status = readSetupStatus(api); };
    const stepNavInnerHtml = sm => {
        const d = isStepDone(status, sm.id, localDone);
        const sk = !d && skipped.has(sm.id);
        return `<span>${sm.num}. ${sm.icon} ${esc(sm.label)}</span>${d ? '<span class="phx-badge phx-badge-act">✓</span>' : (sk ? '<small class="phx-dim">skipped</small>' : '')}`;
    };
    const stepBadgeHtml = done => (done ? '<span class="phx-badge phx-badge-act" data-su-done>✓ Done</span>' : '<span class="phx-badge phx-badge-est">Optional</span>');
    const refreshStepDoneDom = stepId => {
        const sm = SETUP_STEP_META.find(x => x.id === stepId);
        if (!sm) return;
        const d = isStepDone(status, stepId, localDone);
        const sk = !d && skipped.has(stepId);
        const navBtn = box.querySelector(`[data-su-step="${stepId}"]`);
        if (navBtn) {
            if (navBtn.classList) {
                navBtn.classList.toggle('is-done', d);
                navBtn.classList.toggle('is-skip', sk);
            }
            navBtn.innerHTML = stepNavInnerHtml(sm);
        }
        if (step === stepId) {
            const hb = box.querySelector('[data-su-step-badge]');
            if (hb) hb.innerHTML = stepBadgeHtml(d);
        }
    };
    const refreshOptAppsDom = () => {
        syncOptAppsDraft();
        const wrap = box.querySelector('[data-su-optapps]');
        if (!wrap) return;
        for (const cb of wrap.querySelectorAll('[data-su-oa]')) {
            const id = cb.dataset && cb.dataset.suOa;
            if (id && hasOwn(cfg.optAppsDraft, id)) cb.checked = !!cfg.optAppsDraft[id];
        }
    };
    const pruneOnUndo = res => {
        const uid = res && res.id ? String(res.id) : '';
        if (uid && amxState.lastUndoId === uid) amxState.lastUndoId = '';
        if (uid) {
            for (const k of Object.keys(slots)) {
                const rs = slots[k] && slots[k].rState;
                if (rs && rs.lastUndoId === uid) {
                    rs.lastUndoId = '';
                    rs.lastApply = null;
                    rs.lastAppliedCount = 0;
                    rs.undone = true;
                }
            }
        }
        refreshStatus();
        let stId = uid ? (undoToStep.get(uid) || '') : '';
        if (stId) {
            undoToStep.delete(uid);
            const set = stepUndoIds.get(stId);
            if (set) {
                set.delete(uid);
                if (!set.size) stepUndoIds.delete(stId);
            }
        } else if (res && typeof res.kind === 'string' && res.kind.startsWith('setup:')) {
            stId = normalizeSetupStep(res.kind.slice(6)) || '';
        }
        if (stId && !manualDone.has(stId) && !stepUndoIds.has(stId) && !isStepDone(status, stId, null)) {
            localDone.delete(stId);
            const oi = outcome.appliedSteps.indexOf(stId);
            if (oi >= 0) outcome.appliedSteps.splice(oi, 1);
        }
        return stId;
    };
    const syncFootBtns = () => {
        for (const act of ['later', 'never', 'finish']) {
            const b = box.querySelector(`[data-su-act="${act}"]`);
            if (b) b.disabled = footBusy || !hasChat;
        }
    };
    const leaveSlot = () => {
        if (estTimer) { clearTimeout(estTimer); estTimer = null; }
        ++estSeq;
        const prev = slots[slotKey()];
        if (prev) prev.estLoading = false;
    };
    const updateEstSlots = () => {
        const sl = getSlot();
        const s = readSettings(api);
        const srcEl = box.querySelector('[data-su-sources]');
        if (srcEl) srcEl.innerHTML = renderSourcePickerHtml(sl.sources, sl.selectedSources, { prefix: `${prefix}-${slotKey().replace(':', '-')}-s`, disabled: sl.busy || !hasChat, loading: sl.estLoading });
        const estEl = box.querySelector('[data-su-est]');
        if (estEl) estEl.innerHTML = renderEstimateHtml(sl.estimate, { loading: sl.estLoading, error: sl.estError, note: sl.estNote, m, settings: s });
        const goBtn = box.querySelector('[data-su-act="propose"]');
        if (goBtn) goBtn.disabled = sl.busy || !!blockedReason();
    };

    const refreshEstimate = async () => {
        if (!alive()) return;
        const mySeq = ++estSeq;
        const key = slotKey();
        const sl = getSlot(key);
        const blocked = blockedReason();
        if (blocked) {
            sl.estimate = null; sl.estError = ''; sl.estNote = blocked; sl.estLoading = false;
            updateEstSlots();
            return;
        }
        sl.estLoading = true; sl.estError = ''; sl.estNote = '';
        updateEstSlots();
        try {
            const res = await invokeRun(runKindFor(), buildRunOpts(true));
            if (!alive() || mySeq !== estSeq || slotKey() !== key) return;
            if (res && res.ok !== false) {
                if (Array.isArray(res.sources) && res.sources.length) {
                    sl.sources = res.sources;
                    if (sl.selectedSources === null) {
                        const picked = res.sources.filter(s => s && s.selected).map(s => s.id);
                        sl.selectedSources = picked;
                        if (!sl.sourcesTouched && !(key === 'cast:profiles' && hasNarrativeFillField(cfg.batchFields))) {
                            sl.baseSelectedSources = picked.slice();
                        }
                    }
                }
                sl.estimate = res.estimate || null;
            } else if (res && !res.aborted && !res.cancelled) {
                sl.estError = res.error || 'Could not estimate tokens.';
            }
        } catch (err) {
            if (alive() && mySeq === estSeq && slotKey() === key && !isProposalAbort(err) && !(abortCtrl && abortCtrl.signal.aborted)) {
                sl.estError = (err && err.message) || String(err);
            }
        } finally {
            if (slotKey() !== key) sl.estLoading = false;
            else if (alive() && mySeq === estSeq) {
                sl.estLoading = false;
                updateEstSlots();
            }
        }
    };

    const scheduleEstimate = () => {
        if (estTimer) { clearTimeout(estTimer); estTimer = null; }
        ++estSeq;
        if (blockedReason()) { refreshEstimate(); return; }
        const goBtn = box.querySelector('[data-su-act="propose"]');
        if (goBtn) goBtn.disabled = getSlot().busy;
        estTimer = setTimeout(() => { estTimer = null; refreshEstimate(); }, 180);
        if (estTimer && typeof estTimer.unref === 'function') estTimer.unref();
    };

    const runStep = async () => {
        if (!alive()) return;
        const key = slotKey();
        const sl = getSlot(key);
        if (sl.busy) return;
        const blocked = blockedReason();
        if (blocked) { safeToast('warning', blocked, api); return; }
        sl.busy = true; sl.error = '';
        updateEstSlots();
        const goBtn = box.querySelector('[data-su-act="propose"]');
        if (goBtn) { goBtn.disabled = true; goBtn.textContent = '⏳ Proposing…'; }
        try {
            const res = await invokeRun(runKindFor(), buildRunOpts(false));
            if (!alive()) return;
            if (res && res.ok && res.proposal) {
                // Guarantee starter automations, feeds, cadences, calendar-feed, and arcs in step 5 start unchecked & OFF.
                if (key === 'apps' && Array.isArray(res.proposal.items)) {
                    for (const it of res.proposal.items) {
                        if (!it || typeof it !== 'object') continue;
                        if (isPlain(it.meta) && it.meta.appKind === 'calendar-feed') {
                            it.checked = false;
                            continue;
                        }
                        if (it.type === 'event' || it.type === 'rule' || it.type === 'feed' || it.type === 'arc' || isCadenceItem(it)) {
                            it.checked = false;
                            if (isPlain(it.proposed)) {
                                it.proposed.enabled = false;
                                if (it.type === 'feed') {
                                    if (!['day', 'every'].includes(it.proposed.suggestedMode) && ['day', 'every'].includes(it.proposed.mode)) {
                                        it.proposed.suggestedMode = it.proposed.mode;
                                    }
                                    it.proposed.mode = 'off';
                                }
                                if (it.type === 'arc') it.proposed.status = 'dormant';
                            }
                        }
                    }
                }
                sl.proposal = res.proposal;
                sl.rState = null;
            } else if (res && !res.aborted && !res.cancelled) {
                sl.error = res.error || 'No proposal returned.';
                safeToast('error', sl.error, api);
            }
        } catch (err) {
            if (alive() && !isProposalAbort(err) && !(abortCtrl && abortCtrl.signal.aborted)) {
                sl.error = (err && err.message) || String(err);
                safeToast('error', sl.error, api);
            }
        } finally {
            sl.busy = false;
            if (alive() && slotKey() === key) render({ keepEstimate: true });
        }
    };

    const castScopeHtml = () => {
        const tabs = [
            ['detect', '1. Detect cast'],
            ['profiles', '2. Batch fill profiles'],
            ['web', '3. Seed Web'],
        ].map(([k, l]) => `<button type="button" class="menu_button phx-mini ${castSub === k ? 'is-on' : ''}" data-su-csub="${k}">${l}</button>`).join('');
        let body = '';
        if (castSub === 'detect') {
            body = `<label class="checkbox_label" for="${prefix}-iw"><input type="checkbox" id="${prefix}-iw" data-su-opt="includeWeb" ${cfg.includeWeb ? 'checked' : ''}> Also suggest initial Web feelings &amp; links</label>`;
        } else if (castSub === 'profiles') {
            resetFieldContextTokens(tokCtx);
            const cast = visibleCastList(api);
            const idSet = new Set(visibleBatchIds());
            body = `<div class="phx-fld">
              <div class="phx-fld-head"><span>Characters (${idSet.size}/${cast.length})</span>
                <button type="button" class="menu_button phx-mini" data-su-ids="all">All</button>
                <button type="button" class="menu_button phx-mini" data-su-ids="none">None</button>
              </div>
              <div class="phx-chips">${cast.map(([id, lbl], i) => `<label class="checkbox_label" for="${prefix}-bc-${i}"><input type="checkbox" id="${prefix}-bc-${i}" data-su-cid="${esc(tokValue(tokCtx, id, { force: true }))}" ${idSet.has(id) ? 'checked' : ''}> ${esc(lbl)}</label>`).join('') || '<small class="phx-dim">No characters yet — run Detect cast first.</small>'}</div>
            </div>
            <div class="phx-fld"><div class="phx-fld-head"><label for="${prefix}-bm">Batch mode</label></div>
              <select class="text_pole" id="${prefix}-bm" data-su-opt="batchMode" data-no-assist="1" style="max-width:280px">
                <option value="per-char" ${cfg.batchMode === 'per-char' ? 'selected' : ''}>One call per character (multi-call, deeper)</option>
                <option value="compact" ${cfg.batchMode === 'compact' ? 'selected' : ''}>Single compact call (cheaper)</option>
              </select></div>
            ${renderFillFieldsPickerHtml(cfg.batchFields, { prefix: `${prefix}-ff` })}`;
        } else {
            body = `<div class="phx-row">
              <label class="checkbox_label" for="${prefix}-wf"><input type="checkbox" id="${prefix}-wf" data-su-opt="webFeelings" ${cfg.webFeelings ? 'checked' : ''}> Feelings</label>
              <label class="checkbox_label" for="${prefix}-wk"><input type="checkbox" id="${prefix}-wk" data-su-opt="webKnows" ${cfg.webKnows ? 'checked' : ''}> Knowledge</label>
              <label class="checkbox_label" for="${prefix}-wt"><input type="checkbox" id="${prefix}-wt" data-su-opt="webThreads" ${cfg.webThreads ? 'checked' : ''}> Open threads</label>
            </div>`;
        }
        return `<div class="phx-row phx-setup-subtabs">${tabs}</div><div class="phx-prop-stack">${body}</div>`;
    };

    const themePackPickerInnerHtml = cardInfoArg => {
        const cardInfo = cardInfoArg ?? readCardInfo();
        const cAvail = !!(cardInfo && cardInfo.available);
        const effTarget = (cfg.themeTarget === 'card' && cAvail) ? 'card' : 'chat';
        const targetLbl = effTarget === 'card'
            ? (cardInfo && cardInfo.kind === 'group' ? 'This group' : 'This card')
            : 'This chat';
        let model = null;
        if (api && typeof api.getThemeModel === 'function') {
            try { model = api.getThemeModel(''); } catch (_e) { model = null; }
        }
        const layers = (model && isPlain(model.layers)) ? model.layers : {};
        const gPack = typeof layers.global?.pack === 'string' ? layers.global.pack : '';
        const cPack = typeof layers.card?.pack === 'string' ? layers.card.pack : '';
        const chPack = typeof layers.chat?.pack === 'string' ? layers.chat.pack : '';
        const layerPack = effTarget === 'card' ? cPack : chPack;
        const parentPack = effTarget === 'card' ? gPack : (cPack || gPack);
        const activePack = layerPack || parentPack;
        const packs = (model && Array.isArray(model.packs) && model.packs.length) ? model.packs : THEME_PACK_LIST;
        const canSave = !cfg.packBusy && (effTarget === 'card' ? cAvail : hasChat) && !!(api && typeof api.setThemeField === 'function');
        return `<div class="phx-row"><b style="flex:1">🎨 Quick Theme Pack</b><small class="phx-dim" data-su-pack-target="${esc(effTarget)}">Saves to: <b>${esc(targetLbl)}</b></small><span class="phx-badge phx-badge-act">0 AI tokens</span></div>
          <small class="phx-dim">Pick an instant era/genre look, or customize further with AI below. Change the target scope in the AI theme card below.</small>
          ${renderThemePackCardsHtml({ packs, activePack, layerPack, parentPack, attr: 'data-su-pack', compact: true, disabled: !canSave })}`;
    };

    const themePackPickerHtml = cardInfo => `<div class="phx-sec phx-setup-packs" data-su-packs>${themePackPickerInnerHtml(cardInfo)}</div>`;

    const refreshThemePacksDom = ({ focusPack = null } = {}) => {
        const slot = box.querySelector('[data-su-packs]');
        if (!slot) return;
        slot.innerHTML = themePackPickerInnerHtml();
        if (focusPack !== null && typeof slot.querySelectorAll === 'function') {
            const btn = [...slot.querySelectorAll('[data-su-pack]')].find(el => String(el.dataset?.suPack ?? '') === focusPack);
            if (btn && !btn.disabled && typeof btn.focus === 'function') btn.focus();
        }
    };
    const refreshCardThemeInfoDom = (info = readCardInfo()) => {
        const tSlot = box.querySelector('[data-su-target-slot]');
        if (tSlot) {
            tSlot.innerHTML = renderThemeTargetHtml(info, cfg.themeTarget, { id: `${prefix}-tgt`, attr: 'data-su-target', m, settings: readSettings(api) });
        }
        if (revCtrl && typeof revCtrl.redraw === 'function') revCtrl.redraw();
    };

    const optInAppsHtml = () => {
        const list = readOptInApps(api);
        if (!list.length) return '';
        return `<div class="phx-sec phx-setup-optapps" data-su-optapps>
          <div class="phx-row"><b style="flex:1">🧩 Opt-in base apps</b><span class="phx-badge phx-badge-act">0 AI tokens</span></div>
          <div class="phx-grid2">${list.map((a, i) => {
              const id = `${prefix}-oa-${i}`;
              const on = hasOwn(cfg.optAppsDraft, a.id) ? !!cfg.optAppsDraft[a.id] : !!a.enabled;
              const isOptIn = a.kind === 'opt-in-app';
              const desc = safeText(m, a.desc || '');
              const lblHtml = `<label class="checkbox_label" for="${esc(id)}" title="${esc(desc)}"><input type="checkbox" id="${esc(id)}" data-su-oa="${esc(a.id)}" ${on ? 'checked' : ''} ${cfg.optAppsBusy || !hasChat ? 'disabled' : ''}> ${esc((a.icon ? a.icon + ' ' : '') + safeText(m, a.label || a.id))}</label>`;
              if (!isOptIn) return lblHtml;
              const isClock = String(a.id || '').trim().toLowerCase() === 'clock'
                  || (typeof a.type === 'string' && a.type.trim().toLowerCase() === 'clock');
              const canFill = !isClock && a.fillable !== false
                  && (typeof api?.canFillApp !== 'function' || !!api.canFillApp({ id: a.id, type: a.type || a.id }));
              const note = !canFill
                  ? '<span class="phx-badge phx-badge-act">0-token</span>'
                  : '<small class="phx-dim">0-token · optional AI fill</small>';
              const srcKey = typeof a.source === 'string' ? a.source.trim().toLowerCase() : '';
              const src = (srcKey === 'phone' || srcKey === 'chat' || srcKey === 'card')
                  ? ` <span class="phx-badge phx-badge-est">${esc(srcKey)}</span>`
                  : '';
              return `<div class="phx-chk" data-su-optin="${esc(a.id)}">${lblHtml} ${note}${src}</div>`;
          }).join('')}</div>
          <div class="phx-row"><button type="button" class="menu_button phx-mini" data-su-act="save-optapps" ${cfg.optAppsBusy || !hasChat ? 'disabled' : ''}>Save base apps</button></div>
        </div>`;
    };

    const render = ({ keepEstimate = false } = {}) => {
        if (revCtrl) { revCtrl.destroy(); revCtrl = null; }
        if (amxCleanup) { amxCleanup(); amxCleanup = null; }
        if (undoCleanup) { undoCleanup(); undoCleanup = null; }
        refreshStatus();
        tokCtx = createFieldContext(api, { prefix: `${prefix}-tk`, dkeyPrefix: prefix });
        const idx = Math.max(0, SETUP_STEP_META.findIndex(x => x.id === step));
        const meta = SETUP_STEP_META[idx];
        const key = slotKey();
        const sl = getSlot(key);
        const cardInfo = step === 'apps' ? readCardInfo() : null;
        const done = isStepDone(status, step, localDone);

        const s = readSettings(api);
        const navHtml = SETUP_STEP_META.map(sm => {
            const d = isStepDone(status, sm.id, localDone);
            const sk = !d && skipped.has(sm.id);
            return `<button type="button" class="menu_button phx-setup-step${sm.id === step ? ' is-on' : ''}${d ? ' is-done' : ''}${sk ? ' is-skip' : ''}" data-su-step="${sm.id}">${stepNavInnerHtml(sm)}</button>`;
        }).join('');

        let extraTop = '';
        let stepScope = '';
        if (step === 'basics') {
            extraTop = `<div data-su-amx>${renderApiMixPanelHtml(api, { prefix: `${prefix}-amx`, selected: amxState.selected, tierProfiles: amxState.tierProfiles, lastUndoId: amxState.lastUndoId, compact: true })}</div>`;
        } else if (step === 'cast') {
            stepScope = castScopeHtml();
        } else if (step === 'apps') {
            extraTop = themePackPickerHtml(cardInfo) + optInAppsHtml();
            stepScope = `<div data-su-target-slot>${renderThemeTargetHtml(cardInfo, cfg.themeTarget, { id: `${prefix}-tgt`, attr: 'data-su-target', m, settings: s })}</div>
              ${renderThemeProviderNoteHtml(api, cfg.providerOpts, { prefix: `${prefix}-tp` })}
              <div class="phx-note"><small>🔕 <b>Starters default OFF:</b> proposed starter automations, shared feeds, and plot arcs start unchecked and disabled until you tick them. Turn on the option below only if you want ticked starters enabled immediately on apply.</small></div>
              <label class="checkbox_label" for="${prefix}-en"><input type="checkbox" id="${prefix}-en" data-su-opt="enableTicked" ${cfg.enableTicked ? 'checked' : ''}> Enable ticked starters on apply</label>`;
        }

        const blocked = blockedReason();
        const keySlug = key.replace(':', '-');
        const proposeCard = `<div class="phx-sec phx-setup-propose">
          ${stepScope ? `<div data-su-scope>${stepScope}</div>` : ''}
          <div class="phx-fld"><div class="phx-fld-head"><span>Sources to read</span><small class="phx-dim">0 AI calls until you click Propose.</small></div>
            <div data-su-sources>${renderSourcePickerHtml(sl.sources, sl.selectedSources, { prefix: `${prefix}-${keySlug}-s`, disabled: sl.busy || !hasChat, loading: sl.estLoading })}</div>
          </div>
          <div class="phx-fld"><div class="phx-fld-head"><label for="${prefix}-dir">Direction <small>(optional)</small></label></div>
            <input class="text_pole" type="text" id="${prefix}-dir" data-su-dir data-no-assist="1" value="${esc(sl.direction)}" placeholder="e.g. cozy rainy autumn, keep names grounded" ${hasChat ? '' : 'disabled'}>
          </div>
          <div data-su-est>${renderEstimateHtml(sl.estimate, { loading: sl.estLoading, error: sl.estError, note: sl.estNote || blocked, m, settings: s })}</div>
          ${sl.error ? `<div class="phx-prop-warn"><small class="phx-warn">⚠ ${esc(safeErrorText(m, sl.error, s))}</small></div>` : ''}
          <div class="phx-row">
            <button type="button" class="menu_button phx-prop-go" data-su-act="propose" ${sl.busy || blocked ? 'disabled' : ''}>${sl.busy ? '⏳ Proposing…' : '✨ Propose this step'}</button>
          </div>
        </div>`;

        box.innerHTML = `<div class="phx-setup-head">
            <div class="phx-row"><h3 style="margin:0;flex:1">✨ Story Setup Wizard</h3><div data-su-undo>${renderUndoBarHtml(api, { dkey: `${prefix}-undo`, compact: true })}</div></div>
            <small class="phx-dim">Every step is independent, optional, and skippable. No AI calls fire automatically.</small>
          </div>
          ${!hasChat ? '<div class="phx-note phx-warn"><small>No chat is open. You can still apply an API-mix &amp; Budget preset globally in Step 1; open a chat to run the AI setup steps.</small></div>' : ''}
          <nav class="phx-setup-nav" aria-label="Setup steps">${navHtml}</nav>
          <div class="phx-setup-body" data-su-step-pane="${meta.id}">
            <div class="phx-row"><h4 style="margin:0;flex:1">${meta.icon} Step ${meta.num}: ${esc(meta.label)}</h4><span data-su-step-badge>${stepBadgeHtml(done)}</span></div>
            <small class="phx-dim">${esc(meta.desc)}</small>
            ${extraTop}
            ${proposeCard}
            <div data-su-review></div>
          </div>
          <div class="phx-setup-foot">
            <div class="phx-row">
              <button type="button" class="menu_button phx-mini" data-su-act="prev" ${idx === 0 ? 'disabled' : ''}>← Previous</button>
              ${idx < SETUP_STEP_META.length - 1 ? '<button type="button" class="menu_button phx-mini" data-su-act="skip">Skip step →</button><button type="button" class="menu_button phx-mini" data-su-act="next">Next →</button>' : ''}
              <span style="flex:1"></span>
              <button type="button" class="menu_button phx-mini" data-su-act="later" ${hasChat && !footBusy ? '' : 'disabled'}>Later</button>
              <button type="button" class="menu_button phx-mini" data-su-act="never" ${hasChat && !footBusy ? '' : 'disabled'}>Don’t ask again for this chat</button>
              <button type="button" class="menu_button phx-prop-apply" data-su-act="finish" ${hasChat && !footBusy ? '' : 'disabled'}>✓ Finish setup</button>
            </div>
            <div data-su-foot-status></div>
          </div>`;

        const amxSlot = box.querySelector('[data-su-amx]');
        if (amxSlot) {
            amxCleanup = bindApiMixPanel(amxSlot, api, {
                state: amxState,
                alive,
                prefix: `${prefix}-amx`,
                onApplied: () => {
                    if (typeof o.onChange === 'function') o.onChange();
                    if (alive()) {
                        if (estTimer) { clearTimeout(estTimer); estTimer = null; }
                        render({ keepEstimate: false });
                    }
                },
                onUndo: () => {
                    if (typeof o.onChange === 'function') o.onChange();
                    if (alive()) {
                        if (estTimer) { clearTimeout(estTimer); estTimer = null; }
                        render({ keepEstimate: false });
                    }
                },
            });
        }

        const uSlot = box.querySelector('[data-su-undo]');
        if (uSlot) {
            undoCleanup = bindUndoBar(uSlot, api, {
                alive,
                onUndo: res => {
                    const wasPreset = !!(res && (res.kind === 'apiMixPreset' || (res.id && res.id === amxState.lastUndoId)));
                    pruneOnUndo(res);
                    refreshOptAppsDom();
                    if (typeof o.onChange === 'function') o.onChange();
                    if (alive()) {
                        if (wasPreset && estTimer) { clearTimeout(estTimer); estTimer = null; }
                        render({ keepEstimate: !wasPreset });
                    }
                },
            });
        }

        const revSlot = box.querySelector('[data-su-review]');
        if (revSlot && sl.proposal) {
            const boundStep = step;
            const boundSub = castSub;
            const boundKey = key;
            const isApps = boundStep === 'apps';
            let rState = (sl.rState && sl.rState.proposal === sl.proposal) ? sl.rState : null;
            if (rState) {
                rState.enableTicked = cfg.enableTicked;
                rState.target = cfg.themeTarget;
                refreshReviewContext(rState, api);
            } else {
                rState = createReviewState(sl.proposal, api, {
                    prefix: `${prefix}-${keySlug}-rv`,
                    dkeyPrefix: `${prefix}-${keySlug}-rv`,
                    showEnableTicked: isApps,
                    enableTicked: cfg.enableTicked,
                    showTarget: isApps,
                    target: cfg.themeTarget,
                    canRerun: true,
                    showUndoBar: false,
                    starterNote: isApps ? 'Starter events, rules, shared feeds, and plot arcs default OFF and unchecked until you tick them.' : '',
                });
                sl.rState = rState;
            }
            const hasDirectApply = (api && typeof api.applyProposal === 'function') || (api && api.propose && typeof api.propose.apply === 'function');
            const applyStepFallback = !hasDirectApply && (typeof api?.applySetupStep === 'function' || typeof api?.propose?.applySetupStep === 'function')
                ? ({ proposal, items, opts: ao }) => {
                    const fn = typeof api.applySetupStep === 'function' ? api.applySetupStep.bind(api) : api.propose.applySetupStep.bind(api.propose);
                    return fn(boundStep, proposal, Object.assign({}, ao, { items, chatEpoch: initEpoch, chatId: initChatId }));
                }
                : undefined;
            revSlot.innerHTML = renderProposalReview(sl.proposal, api, { state: rState });
            revCtrl = bindProposalReview(revSlot, api, rState, {
                alive,
                openMap,
                apply: applyStepFallback,
                onEnableChange: v => {
                    cfg.enableTicked = v;
                    const el = box.querySelector('[data-su-opt="enableTicked"]');
                    if (el) el.checked = v;
                },
                onTargetChange: v => {
                    cfg.themeTarget = v;
                    const el = box.querySelector('[data-su-target]');
                    if (el) el.value = v;
                    if (isApps) refreshThemePacksDom();
                    if (slotKey() === boundKey) scheduleEstimate();
                },
                onRerun: () => (slotKey() === boundKey ? runStep() : undefined),
                onApplied: res => {
                    localDone.add(boundStep);
                    skipped.delete(boundStep);
                    if (!outcome.appliedSteps.includes(boundStep)) outcome.appliedSteps.push(boundStep);
                    recordStepUndo(boundStep, res && res.undoId);
                    if (boundStep === 'cast' && boundSub === 'detect' && !cfg.batchIdsTouched) {
                        cfg.batchIds = visibleCastList(api).map(([id]) => id);
                    }
                    if (isApps) { refreshOptAppsDom(); refreshThemePacksDom(); }
                    refreshStatus();
                    const us = box.querySelector('[data-su-undo]');
                    if (us) us.innerHTML = renderUndoBarHtml(api, { dkey: `${prefix}-undo`, compact: true });
                    refreshStepDoneDom(boundStep);
                    if (typeof o.onChange === 'function') o.onChange();
                },
                onUndo: res => {
                    const pruned = pruneOnUndo(res);
                    if (boundStep === 'cast' && boundSub === 'detect' && !cfg.batchIdsTouched) {
                        cfg.batchIds = visibleCastList(api).map(([id]) => id);
                    }
                    if (isApps) { refreshOptAppsDom(); refreshThemePacksDom(); }
                    const us = box.querySelector('[data-su-undo]');
                    if (us) us.innerHTML = renderUndoBarHtml(api, { dkey: `${prefix}-undo`, compact: true });
                    refreshStepDoneDom(pruned || boundStep);
                    if (typeof o.onChange === 'function') o.onChange();
                },
            });
        }

        if (detailsCtrl && typeof detailsCtrl.destroy === 'function') detailsCtrl.destroy();
        detailsCtrl = bindDetailsMemory(box, openMap, { apply: true });
        if (!keepEstimate && hasChat) refreshEstimate();
    };

    const setFootStatus = msg => {
        const el = box.querySelector('[data-su-foot-status]');
        if (el) el.innerHTML = `<small class="phx-ok">${esc(safeProseText(readMem(api), msg, readSettings(api)))}</small>`;
    };

    const onInput = ev => {
        const t = ev && ev.target;
        if (!t || !t.dataset) return;
        if (t.dataset.suDir !== undefined) { getSlot().direction = String(t.value ?? ''); scheduleEstimate(); }
    };
    const onChange = ev => {
        const t = ev && ev.target;
        if (!t || !t.dataset) return;
        if (t.dataset.propSrc !== undefined && t.closest('[data-su-sources]')) {
            const sl = getSlot();
            let seed;
            if (Array.isArray(sl.selectedSources)) {
                seed = sl.selectedSources;
            } else {
                const allEls = typeof box.querySelectorAll === 'function' ? [...box.querySelectorAll('[data-su-sources] [data-prop-src]')] : [];
                seed = allEls.length
                    ? allEls.filter(x => x.checked).map(x => x.dataset && x.dataset.propSrc).filter(Boolean)
                    : (Array.isArray(sl.sources) ? sl.sources.filter(r => r && r.selected).map(r => r.id) : []);
            }
            const set = new Set(seed);
            if (t.checked) set.add(t.dataset.propSrc); else set.delete(t.dataset.propSrc);
            sl.selectedSources = [...set];
            sl.sourcesTouched = true;
            scheduleEstimate();
        } else if (t.dataset.suOpt) {
            const k = t.dataset.suOpt;
            if (k === 'includeWeb') cfg.includeWeb = !!t.checked;
            else if (k === 'batchMode') cfg.batchMode = t.value === 'compact' ? 'compact' : 'per-char';
            else if (k === 'webFeelings') cfg.webFeelings = !!t.checked;
            else if (k === 'webKnows') cfg.webKnows = !!t.checked;
            else if (k === 'webThreads') cfg.webThreads = !!t.checked;
            else if (k === 'enableTicked') {
                cfg.enableTicked = !!t.checked;
                if (revCtrl) revCtrl.state.enableTicked = cfg.enableTicked;
                const rEl = box.querySelector('[data-su-review] [data-prop-enable]');
                if (rEl) rEl.checked = cfg.enableTicked;
                return;
            }
            scheduleEstimate();
        } else if (t.dataset.suCid !== undefined) {
            const cid = untokValue(tokCtx, t.dataset.suCid);
            if (cid === undefined) return;
            cfg.batchIdsTouched = true;
            const set = new Set(cfg.batchIds);
            if (t.checked) set.add(cid); else set.delete(cid);
            cfg.batchIds = [...set];
            const sc = box.querySelector('[data-su-scope]');
            if (sc) sc.innerHTML = castScopeHtml();
            scheduleEstimate();
        } else if (t.dataset.propField !== undefined && t.closest('[data-su-scope]')) {
            const prev = cfg.batchFields;
            const set = new Set(cfg.batchFields);
            if (t.checked) set.add(t.dataset.propField); else set.delete(t.dataset.propField);
            cfg.batchFields = [...set];
            syncBatchNarrSources(prev, cfg.batchFields);
            const sc = box.querySelector('[data-su-scope]');
            if (sc) sc.innerHTML = castScopeHtml();
            scheduleEstimate();
        } else if (t.dataset.suTarget !== undefined) {
            cfg.themeTarget = t.value === 'card' ? 'card' : 'chat';
            if (revCtrl) revCtrl.state.target = cfg.themeTarget;
            const rEl = box.querySelector('[data-su-review] [data-prop-rev-target]');
            if (rEl) rEl.value = cfg.themeTarget;
            refreshThemePacksDom();
            scheduleEstimate();
        } else if (t.dataset.propTp !== undefined && t.closest('[data-su-scope]')) {
            const pk = t.dataset.propTp;
            const f = allowedThemeProviderFields(api).get(pk);
            if (!f) return;
            cfg.providerOpts[pk] = (f.type === 'boolean' || t.type === 'checkbox') ? !!t.checked : String(t.value ?? '');
            scheduleEstimate();
        } else if (t.dataset.suOa !== undefined && isSafeKey(t.dataset.suOa)) {
            cfg.optAppsDraft[t.dataset.suOa] = !!t.checked;
        }
    };
    const syncBatchNarrSources = (prevFields, nextFields) => {
        const sl = getSlot();
        if (!sl || sl.sourcesTouched) return;
        const had = hasNarrativeFillField(prevFields);
        const has = hasNarrativeFillField(nextFields);
        if (had === has) return;
        if (has) {
            if (Array.isArray(sl.selectedSources)) {
                sl.baseSelectedSources = sl.selectedSources.slice();
            } else if (Array.isArray(sl.sources)) {
                sl.baseSelectedSources = sl.sources.filter(r => r && r.selected).map(r => r.id);
            }
            sl.selectedSources = defaultNarrativeFillSources(api);
        } else {
            sl.selectedSources = Array.isArray(sl.baseSelectedSources) ? sl.baseSelectedSources.slice() : null;
        }
        updateEstSlots();
    };
    const onClick = async ev => {
        const t = ev && ev.target;
        if (!t || typeof t.closest !== 'function') return;
        const stBtn = t.closest('[data-su-step]');
        if (stBtn && SETUP_STEPS.includes(stBtn.dataset.suStep)) {
            leaveSlot();
            step = stBtn.dataset.suStep;
            render();
            return;
        }
        const csBtn = t.closest('[data-su-csub]');
        if (csBtn && ['detect', 'profiles', 'web'].includes(csBtn.dataset.suCsub)) {
            leaveSlot();
            castSub = csBtn.dataset.suCsub;
            render();
            return;
        }
        const idsBtn = t.closest('[data-su-ids]');
        if (idsBtn) {
            cfg.batchIdsTouched = true;
            cfg.batchIds = idsBtn.dataset.suIds === 'all' ? visibleCastList(api).map(([id]) => id) : [];
            const sc = box.querySelector('[data-su-scope]');
            if (sc) sc.innerHTML = castScopeHtml();
            scheduleEstimate();
            return;
        }
        const ffBtn = t.closest('[data-prop-ff]');
        if (ffBtn && ffBtn.closest('[data-su-scope]')) {
            const mode = ffBtn.dataset.propFf;
            if (mode !== 'all' && mode !== 'core' && mode !== 'narrative' && mode !== 'none') return;
            const prev = cfg.batchFields;
            cfg.batchFields = mode === 'all' ? ALL_FILL_FIELDS.map(([k]) => k)
                : mode === 'core' ? coreFillFields()
                : mode === 'narrative' ? narrativeFillFields()
                : [];
            syncBatchNarrSources(prev, cfg.batchFields);
            const sc = box.querySelector('[data-su-scope]');
            if (sc) sc.innerHTML = castScopeHtml();
            scheduleEstimate();
            return;
        }
        const pkBtn = t.closest('[data-su-pack]');
        if (pkBtn) {
            if (pkBtn.disabled || cfg.packBusy || !alive() || !api || typeof api.setThemeField !== 'function') return;
            const pid = String(pkBtn.dataset.suPack || '').trim();
            if (pid && !hasOwn(THEME_PACKS, pid)) return;
            const renderedTarget = box.querySelector('[data-su-pack-target]')?.dataset?.suPackTarget || '';
            const cInfo = readCardInfo();
            const cAvail = !!(cInfo && cInfo.available);
            if (renderedTarget === 'card' && !cAvail) {
                safeToast('warning', 'The active card/group theme is no longer available. Target updated — please try again.', api);
                refreshThemePacksDom();
                refreshCardThemeInfoDom(cInfo);
                return;
            }
            const target = (cfg.themeTarget === 'card' && cAvail) ? 'card' : 'chat';
            if (target === 'chat' && !hasChat) return;
            const curLayerPack = readLayerPack(target);
            if (!pid && !curLayerPack) return;
            const cardFile = target === 'card' ? String(cInfo?.file || '') : '';
            const kindWord = cInfo && cInfo.kind === 'group' ? 'group' : 'card';
            const targetLbl = target === 'card' ? `This ${kindWord}` : 'This chat';
            const packAlive = () => alive() && (target !== 'card' || !cardFile || String(readCardInfo()?.file || '') === cardFile);
            cfg.packBusy = true;
            refreshThemePacksDom();
            try {
                const res = await runThemeOp(api, extra => {
                    const callOpts = {};
                    if (target === 'card' && cardFile) callOpts.expectedFile = cardFile;
                    if (extra.force) callOpts.force = true;
                    if (!pid && typeof api.resetThemeField === 'function') return api.resetThemeField(target, 'pack', callOpts);
                    return api.setThemeField(target, 'pack', pid || null, callOpts);
                }, {
                    alive: packAlive,
                    kindLabel: kindWord,
                    fallbackError: 'Could not save theme pack.',
                    successMsg: pid ? `Applied ${THEME_PACKS[pid].label} to ${targetLbl}.` : `Cleared theme pack on ${targetLbl}.`,
                });
                if (!packAlive()) return;
                if (res && res.ok) {
                    manualDone.add('apps');
                    localDone.add('apps');
                    skipped.delete('apps');
                    if (!outcome.appliedSteps.includes('apps')) outcome.appliedSteps.push('apps');
                    if (allowedThemeProviderFields(api).has('packHint')) {
                        cfg.providerOpts.packHint = pid;
                        const phEl = box.querySelector('[data-su-scope] [data-prop-tp="packHint"]');
                        if (phEl) phEl.value = pid;
                    }
                    let revUpdated = false;
                    const rs = slots.apps && slots.apps.rState;
                    if (rs && (rs.target || 'chat') === target && Array.isArray(rs.drafts)) {
                        const isPackItem = it => it && (it.key === 'theme:pack' || (isPlain(it.meta) && it.meta.themePath === 'pack'));
                        for (const d of rs.drafts) { if (isPackItem(d)) { d.now = pid; revUpdated = true; } }
                        if (Array.isArray(rs.origItems)) { for (const oi of rs.origItems) { if (isPackItem(oi)) oi.now = pid; } }
                    }
                    if (target === 'card') refreshCardThemeInfoDom();
                    else if (revUpdated && revCtrl && typeof revCtrl.redraw === 'function') revCtrl.redraw();
                    refreshStatus();
                    refreshStepDoneDom('apps');
                    if (typeof o.onChange === 'function') o.onChange();
                }
            } finally {
                cfg.packBusy = false;
                if (alive()) {
                    const ae = doc && doc.activeElement;
                    const slot = box.querySelector('[data-su-packs]');
                    const shouldRefocus = !ae || ae === doc.body || ae === pkBtn || ae.parentNode === null || !!(slot && typeof slot.contains === 'function' && slot.contains(ae));
                    refreshThemePacksDom({ focusPack: shouldRefocus ? pid : null });
                }
            }
            return;
        }
        const actBtn = t.closest('[data-su-act]');
        if (!actBtn || actBtn.disabled) return;
        const a = actBtn.dataset.suAct;
        const idx = SETUP_STEPS.indexOf(step);
        if (a === 'prev' && idx > 0) { leaveSlot(); step = SETUP_STEPS[idx - 1]; render(); return; }
        if ((a === 'next' || a === 'skip') && idx < SETUP_STEPS.length - 1) {
            if (a === 'skip') skipped.add(step);
            leaveSlot();
            step = SETUP_STEPS[idx + 1];
            render();
            return;
        }
        if (a === 'propose') { await runStep(); return; }
        if (a === 'save-optapps') {
            if (!alive() || cfg.optAppsBusy || !hasChat) return;
            const applyStepFn = (api && typeof api.applySetupStep === 'function')
                ? (stKey, its, ao) => api.applySetupStep(stKey, its, ao)
                : (api && api.propose && typeof api.propose.applySetupStep === 'function' ? (stKey, its, ao) => api.propose.applySetupStep(stKey, its, ao) : null);
            if (!applyStepFn) return;
            const list = readOptInApps(api);
            const items = list.filter(x => x && isSafeKey(x.id)).map(x => ({
                id: `optApp:${x.id}`, key: `optApp:${x.id}`,
                label: x.label || x.id, type: 'boolean',
                now: !!x.enabled,
                proposed: hasOwn(cfg.optAppsDraft, x.id) ? !!cfg.optAppsDraft[x.id] : !!x.enabled,
                checked: true,
                meta: { appId: x.id, appKind: x.kind },
            }));
            cfg.optAppsBusy = true;
            actBtn.disabled = true;
            try {
                const res = await applyStepFn('apps', items, { chatEpoch: initEpoch, chatId: initChatId });
                if (!alive()) return;
                if (res && res.ok) {
                    refreshOptAppsDom();
                    localDone.add('apps');
                    skipped.delete('apps');
                    recordStepUndo('apps', res.undoId);
                    refreshStatus();
                    refreshStepDoneDom('apps');
                    safeToast('success', 'Saved opt-in base apps.', api, { timeOut: 2000 });
                    if (typeof o.onChange === 'function') o.onChange();
                } else if (res && !res.aborted && !res.cancelled) {
                    safeToast('error', res.error || 'Could not save base apps.', api);
                }
            } catch (err) {
                if (alive() && !isProposalAbort(err)) safeToast('error', (err && err.message) || err, api);
            } finally {
                cfg.optAppsBusy = false;
                if (alive() && step === 'apps') render({ keepEstimate: true });
            }
            return;
        }
        if (a === 'later' || a === 'never' || a === 'finish') {
            if (!alive() || footBusy || !hasChat) return;
            const completeFn = (api && typeof api.completeStorySetup === 'function')
                ? arg => api.completeStorySetup(arg)
                : (api && api.propose && typeof api.propose.completeSetup === 'function' ? arg => api.propose.completeSetup(arg) : null);
            const dismissFn = (api && typeof api.dismissStorySetup === 'function')
                ? arg => api.dismissStorySetup(arg)
                : (api && api.propose && typeof api.propose.dismissSetup === 'function' ? arg => api.propose.dismissSetup(arg) : null);
            if (a === 'finish' ? !completeFn : !dismissFn) return;
            footBusy = true;
            syncFootBtns();
            try {
                let res;
                if (a === 'finish') {
                    const steps = [...new Set([...localDone])];
                    res = await completeFn(steps.length ? { steps } : {});
                    if (!alive() || (isPlain(res) && (res.ok === false || res.aborted))) return;
                    outcome.completed = true;
                    safeToast('success', 'Story setup marked complete.', api, { timeOut: 2000 });
                    setFootStatus('✓ Story setup complete. You can close this window or revisit any step anytime.');
                } else {
                    const permanent = a === 'never';
                    res = await dismissFn({ permanent });
                    if (!alive() || (isPlain(res) && (res.ok === false || res.aborted))) return;
                    outcome.dismissed = true;
                    outcome.permanent = permanent;
                    setFootStatus(permanent ? '✓ Setup banner hidden for this chat. Click Close to return.' : '✓ Snoozed for this session. Click Close to return.');
                }
                if (alive() && typeof o.onChange === 'function') o.onChange();
            } catch (err) {
                if (alive() && !isProposalAbort(err)) safeToast('error', (err && err.message) || err, api);
            } finally {
                footBusy = false;
                if (alive()) syncFootBtns();
            }
        }
    };

    let cleaned = false;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        closed = true;
        if (abortCtrl && !abortCtrl.signal.aborted) { try { abortCtrl.abort(); } catch (_e) { /* */ } }
        if (estTimer) { clearTimeout(estTimer); estTimer = null; }
        if (revCtrl) { revCtrl.destroy(); revCtrl = null; }
        if (amxCleanup) { amxCleanup(); amxCleanup = null; }
        if (undoCleanup) { undoCleanup(); undoCleanup = null; }
        if (detailsCtrl && typeof detailsCtrl.destroy === 'function') { try { detailsCtrl.destroy(); } catch (_e) { /* */ } detailsCtrl = null; }
        if (unbindTips && typeof unbindTips.destroy === 'function') { try { unbindTips.destroy(); } catch (_e) { /* */ } }
        else if (typeof unbindTips === 'function') { try { unbindTips(); } catch (_e) { /* */ } }
        if (typeof box.removeEventListener === 'function') {
            box.removeEventListener('input', onInput);
            box.removeEventListener('change', onChange);
            box.removeEventListener('click', onClick);
        }
    };

    try {
        box.addEventListener('input', onInput);
        box.addEventListener('change', onChange);
        box.addEventListener('click', onClick);
        unbindTips = bindTooltips(box);
        render();
        const c = stCtx();
        if (!alive() || !c || typeof c.callGenericPopup !== 'function' || !c.POPUP_TYPE) {
            return Object.assign(outcome, { ok: false, aborted: true });
        }
        await c.callGenericPopup(box, c.POPUP_TYPE.TEXT, '', {
            okButton: 'Close',
            wide: true,
            large: true,
            allowVerticalScrolling: true,
            onClosing: () => { cleanup(); return true; },
        });
    } finally {
        cleanup();
    }
    return outcome;
}

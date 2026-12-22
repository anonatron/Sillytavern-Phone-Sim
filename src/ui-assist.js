// ✨ Suggest, ⚡ Generate, and 1-click ↶ Undo next to eligible free-text fields in Phone Sim.
import { esc } from './engine.js';
import { estBadge } from './ui-budget.js';
import { NARRATIVE_FIELD_KEYS, NARRATIVE_POV_KEYS, isNarrativeMasked } from './narrative-handoff.js';
import { makeAlive, readMem, readSettings, renderEstimateHtml, safeToast } from './ui-propose.js';

const ctx = () => SillyTavern.getContext();
const SKIP = '.phx-mono,[data-libjson],[data-adata],[data-st-notes],[data-s="narrator.direction"],[data-ui="actions"],[data-acode],[data-aedit],[data-abp-state],[data-abp],[data-an="request"],[data-wd],[data-wd-note],[data-wd-hex],[data-aimport],[data-import],[data-libfile],[data-qs-note],[data-qf="premise"],[data-qf="revealBrief"],[data-my],[data-psy="secrets"],[data-wsec="offlimits"],[data-pm="virtualPath"],[data-pm="tags"],[data-pm="appId"],[data-pm-ov="flag"],[data-ptg-f="words"],[data-ptg-f="flag"],[data-pm-redacted="1"],[data-mf-redacted="1"],[data-nf-redacted="1"],[data-no-assist],[data-kv],[data-prop-dir],[data-su-dir],[data-dir],[data-fp],[data-rsp],[data-ideadir],[data-evdir],[data-gc="prompt"],[data-appreq],[data-hnote],[data-afill],[data-r-redacted="1"],[data-e-redacted="1"],[data-cf-redacted="1"],[data-wd-redacted="1"],[data-le-redacted="1"],[data-cf-rw-redacted="1"],[data-pf-redacted="1"],[data-pf-kind],[data-pf-newkey],[data-search],[data-filter],[data-st-search],[data-b],[data-hf],[data-lc],[data-le],[data-ltlabel],[data-ltnew-label],[data-th-css],[data-th-path],[data-th-hex],[data-th-icon-url],[data-th-icon-sel],[data-th-import],[data-th-export-mode],[data-th-pack],[data-th-ai-note],[data-th-redacted="1"],[data-th-list],[data-pl-th],[data-pl-th-hex],[data-pl-dev="passcode"],[data-pl-dev="passcodeHint"],[data-s="phoneLook.shortcut"],[data-s$="shortcut"],[data-s$="passcode"],[data-s$="passcodeHint"],[data-s$="customCss"],[data-s$="tld"],[data-s$="iconImage"],[data-set="device.passcode"],[data-set="device.passcodeHint"],[data-col],[data-theme-pack],[data-su-pack],input[type="color"],input[type="file"],[name="customCss"],[name="passcode"],[name="passcodeHint"],[name="shortcut"],[name="tld"],[name="iconImage"],[data-alv="passphrase"],[name="passphrase"],[data-s$="passphrase"],[data-hl-f="number"],[data-hl-f="setFlag"],[data-hl-secret="1"],[data-hl-hidden="1"],[data-hl-redacted="1"],[data-wx-redacted="1"],[data-wxc-f="id"],[data-ptg-f="number"],[data-ptg-f="target"],[data-ptg-f="hotlineId"],[data-tgf="number"],[data-tgf="target"],[data-tgf="hotlineId"],[data-tg-redacted="1"],[data-alv-redacted="1"],[data-bn-f],[data-bn-hidden="1"],[data-bn-redacted="1"],[data-sn-f],[data-sn-redacted="1"],[data-al-hidden="1"],[data-al-redacted="1"],[data-al-filter],[data-cl-hidden="1"],[data-cl-redacted="1"],[data-cl-scope="author"],[data-cl-f="img"],[data-cl-f="tags"],[data-cl-filter],[data-ealert-hidden="1"],[data-ealert-redacted="1"],[data-nr-masked="1"],[data-sr-json],[data-sr-file],[data-sr-ef],[data-sr-if],[data-ob-clk],[data-s$="pin"],[data-s$="Pin"],[data-s$="PIN"],[data-s$="secretName"],[data-s$="SecretName"],[name="pin"],[name$="pin"],[name$="Pin"],[name="secretName"]';
const labelOf = el => { const fld = el.closest('.phx-fld'); const l = el.closest('label') || (fld && fld.querySelector('.phx-fld-head label')); const t = l ? [...l.childNodes].filter(n => n.nodeType === 3 || (n.tagName === 'SMALL')).map(n => n.textContent).join(' ').trim() : ''; return t || el.placeholder || el.dataset.f || 'text'; };
const PRIVATE_FIELD = 'input[type="password"],[data-s$="customUrl"],[data-cc-set$="customUrl"],[data-s$="customKey"],[data-cc-set$="customKey"],[data-my],[data-sec],[data-psy="secrets"],[data-qf="premise"],[data-ltpremise],[data-qs-note],[data-qf="revealBrief"],[data-st-notes],[data-wsec="offlimits"],.phx-wsec.is-hidden [data-wf="text"],[data-pm="narrativeNote"],[data-pm-ov="knows"],[data-pm-ov="beat"],[data-pm-ov="flag"],[data-ptg-f="words"],[data-ptg-f="flag"],[data-pm-redacted="1"],[data-mf-redacted="1"],[data-nf-redacted="1"],[data-r-redacted="1"],[data-e-redacted="1"],[data-cf-redacted="1"],[data-wd-redacted="1"],[data-le-redacted="1"],[data-cf-rw-redacted="1"],[data-pf-redacted="1"],[data-pl-dev="passcode"],[data-pl-dev="passcodeHint"],[data-set="device.passcode"],[data-set="device.passcodeHint"],[data-s$="passcode"],[data-s$="passcodeHint"],[name="passcode"],[name="passcodeHint"],[data-th-redacted="1"],[data-alv="passphrase"],[name="passphrase"],[data-s$="passphrase"],[data-hl-f="number"],[data-hl-f="setFlag"],[data-hl-secret="1"],[data-hl-hidden="1"],[data-hl-redacted="1"],[data-wx-redacted="1"],[data-tg-redacted="1"],[data-alv-redacted="1"],[data-ptg-f="number"],[data-ptg-f="target"],[data-ptg-f="hotlineId"],[data-tgf="number"],[data-tgf="target"],[data-tgf="hotlineId"],[data-bn-f],[data-bn-hidden="1"],[data-bn-redacted="1"],[data-sn-f],[data-sn-redacted="1"],[data-al-hidden="1"],[data-al-redacted="1"],[data-cl-hidden="1"],[data-cl-redacted="1"],[data-cl-scope="author"],[data-ealert-hidden="1"],[data-ealert-redacted="1"],[data-nr-masked="1"],[data-sr-json],[data-sr-ef="notes"],[data-s$="pin"],[data-s$="Pin"],[data-s$="PIN"],[data-s$="secretName"],[data-s$="SecretName"],[name="pin"],[name$="pin"],[name$="Pin"],[name="secretName"]';
const FORM_SKIP = '[data-acode],[data-adata],[data-libjson],[data-abp-state],[data-s$="customModel"],[data-cc-set$="customModel"],[data-s="imgBase"],[data-s^="paths."],[data-path],[data-profile-sel],[data-th-path="customCss"],[data-th-css],[data-th-path="tld"],[data-th-path^="palette."],[data-th-path$=".color"],[data-th-path$=".iconImage"],[data-th-icon-url],[data-th-icon-sel],[data-th-import],[data-th-hex],[data-pl-th="palette.accent"],[data-pl-th-hex],[data-s="phoneLook.shortcut"],[data-s$="customCss"],[data-s$="shortcut"],[data-s$="iconImage"],[data-s$="tld"],[name="customCss"],[name="shortcut"],[name="iconImage"],[name="tld"],[data-theme-pack],input[type="color"],[data-alv="passphrase"],[name="passphrase"],[data-s$="passphrase"],[data-hl-f="number"],[data-hl-f="setFlag"],[data-hl-f="eventId"],[data-hl-secret="1"],[data-hl-hidden="1"],[data-tgf="number"],[data-tgf="target"],[data-tgf="hotlineId"],[data-ptg-f="hotlineId"],[data-pf-kind],[data-bn-f],[data-bn-hidden="1"],[data-sn-f],[data-sn-opt],[data-al-hidden="1"],[data-al-redacted="1"],[data-al-filter],[data-cl-hidden="1"],[data-cl-scope="author"],[data-cl-f="img"],[data-cl-f="tags"],[data-cl-f="ownerId"],[data-cl-f="arcId"],[data-cl-filter],[data-ealert-hidden="1"],[data-ealert-redacted="1"],[data-nr-masked="1"],[data-sr-json],[data-sr-file],[data-sr-ef],[data-sr-if],[data-ob-clk],[data-s$="pin"],[data-s$="Pin"],[data-s$="PIN"],[data-s$="secretName"],[data-s$="SecretName"],[name="pin"],[name$="pin"],[name$="Pin"],[name="secretName"],[data-oi-val],[data-oi-owner],[data-cb-sender],[data-cb-mode],[data-cb-recipient]';
const PRIVATE_CONTAINER = '.phx-theme-import-modal, .phx-series-modal, [data-series-panel], [data-hl-secret="1"], [data-hl-hidden="1"], [data-bn-hidden="1"], [data-bn-editor], [data-al-hidden="1"], [data-cl-hidden="1"], [data-cl-scope="author"], [data-ealert-hidden="1"], [data-nr-masked="1"]';
const SKIP_CONTAINER = `.phx-prop-modal, .phx-setup-modal, .phx-ob-root, [data-no-assist="1"], [data-prop-review], ${PRIVATE_CONTAINER}`;
const PROSE_KEYS = new Set(['role', 'vibe', 'title', 'desc', 'style', 'places', 'area', 'work', 'goal', 'hook', 'handle', 'about', 'reach', 'topics', 'focus', 'texting', 'look']);
const PROSE_DATA_ATTRS = ['f', 'gf', 'nf', 'ent', 'ef', 'cf', 'qf', 'st', 'mf'];
const _activeUndos = new Set();
const _bars = new WeakMap();
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const NARRATIVE_KEY_SET = new Set(NARRATIVE_FIELD_KEYS);
const NARRATIVE_POV_SET = new Set(NARRATIVE_POV_KEYS);
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);

function narrativeMetaOf(el) {
    const ds = (el && el.dataset) || {};
    const rawNr = typeof ds.nr === 'string' ? ds.nr.trim() : '';
    const rawNrField = typeof ds.nrField === 'string' ? ds.nrField.trim() : '';
    const rawF = typeof ds.f === 'string' ? ds.f.trim() : '';
    const rawChar = typeof ds.nrChar === 'string' ? ds.nrChar.trim() : '';
    let field = '';
    if (rawNr && NARRATIVE_KEY_SET.has(rawNr)) field = rawNr;
    else if (rawNrField && (NARRATIVE_KEY_SET.has(rawNrField) || rawNrField === 'texting')) field = rawNrField;
    else if (rawF === 'texting' && rawChar) field = 'texting';
    let charId = rawChar;
    if (!charId && field && typeof el.closest === 'function') {
        const sec = el.closest('[data-nr-section]');
        if (sec && sec.dataset && typeof sec.dataset.nrSection === 'string') charId = sec.dataset.nrSection.trim();
    }
    if (!field && !charId) return null;
    return { charId, field };
}

function isNarrativeAssistBlocked(el, api) {
    const ds = (el && el.dataset) || {};
    if (ds.nr === undefined && ds.nrField === undefined && ds.nrChar === undefined) return false;
    const meta = narrativeMetaOf(el);
    if (!meta || !meta.charId || BAD_KEYS.has(meta.charId)) return true;
    if (ds.nr !== undefined && !NARRATIVE_KEY_SET.has(String(ds.nr).trim())) return true;
    if (ds.nrField !== undefined) {
        const nf = String(ds.nrField).trim();
        if (nf !== 'texting' && !NARRATIVE_KEY_SET.has(nf)) return true;
    }
    const m = readMem(api);
    if (!m || !m.cast || typeof m.cast !== 'object' || !hasOwn(m.cast, meta.charId)) return true;
    const c = m.cast[meta.charId];
    if (!c || typeof c !== 'object' || Array.isArray(c)) return true;
    const kind = String(c.kind || 'character').trim().toLowerCase();
    if (kind === 'entity' && meta.field === 'texting') {
        return isNarrativeMasked(Object.assign(Object.create(null), c, { kind: 'character' }), { id: meta.charId });
    }
    return isNarrativeMasked(c, { id: meta.charId });
}

function isLiveBlocked(el, api) {
    if (!el) return true;
    if (typeof el.closest === 'function' && el.closest(SKIP_CONTAINER)) return true;
    return isNarrativeAssistBlocked(el, api);
}

function hideBtn(btn) {
    if (!btn) return;
    btn.hidden = true;
    if (typeof btn.setAttribute === 'function') btn.setAttribute('hidden', '');
}

/** Clear and hide stale (chat-switched or detached) assist undo snapshots; `force` clears all inside `root`. */
export function pruneAssistUndo(root = null, { force = false } = {}) {
    for (const rec of [..._activeUndos]) {
        const el = rec.elRef ? rec.elRef.deref() : rec.el;
        const inRoot = !root || (el && typeof root.contains === 'function' && root.contains(el));
        if (!el || !isConnectedEl(el) || !rec.isAlive() || (force && inRoot)) {
            rec.clear();
            _activeUndos.delete(rec);
        }
    }
}

function inClosedSpoiler(x) {
    let d = x.closest('details');
    while (d) {
        if (d.classList.contains('phx-secret')) return true;
        if (!d.open) { const sm = d.querySelector(':scope > summary'); if (d.classList.contains('phx-spoiler') || (sm && /spoiler|secret/i.test(sm.textContent))) return true; }
        d = d.parentElement && d.parentElement.closest('details');
    }
    return false;
}

function isDisabledOrReadonly(el) {
    if (el.disabled || el.readOnly) return true;
    if (typeof el.hasAttribute === 'function' && (el.hasAttribute('disabled') || el.hasAttribute('readonly'))) return true;
    if (typeof el.getAttribute === 'function' && (el.getAttribute('disabled') !== null || el.getAttribute('readonly') !== null)) return true;
    return false;
}

function isEligibleInput(el) {
    const rawType = (typeof el.getAttribute === 'function' ? el.getAttribute('type') : null) || el.type || 'text';
    if (String(rawType).toLowerCase() !== 'text') return false;
    if (isDisabledOrReadonly(el)) return false;
    if (el.matches(SKIP) || el.matches(PRIVATE_FIELD) || inClosedSpoiler(el)) return false;
    if (el.closest(SKIP_CONTAINER)) return false;
    const ds = el.dataset || {};
    if (ds.assist === '0' || ds.assist === 'false') return false;
    if (ds.assist === '1') return true;
    if (ds.s) return ds.s === 'images.style';
    if (ds.ap) return ds.ap === 'about' || ds.ap === 'vibe';
    if (ds.an) return ds.an === 'vibe';
    for (const a of PROSE_DATA_ATTRS) {
        const v = ds[a];
        if (v && PROSE_KEYS.has(String(v).toLowerCase())) return true;
    }
    const nm = (typeof el.getAttribute === 'function' ? el.getAttribute('name') : el.name) || '';
    if (nm && PROSE_KEYS.has(String(nm).toLowerCase())) return true;
    return false;
}

function isConnectedEl(el) {
    return !!el && el.isConnected !== false;
}

function formText(el, api) {
    const box = el.closest('.phx-rule-ed, .phx-wsec, .phx-adv, .phx-hl-editor, .phx-wt-form, [data-al-form], [data-settings-pane], .phx-cast-edit, .phx-sec, .phx-mbody') || el.parentElement;
    if (!box || typeof box.querySelectorAll !== 'function') return '';
    const elDs = (el && el.dataset) || {};
    const elMeta = narrativeMetaOf(el);
    const elIsNarr = !!(elMeta && elMeta.field && (NARRATIVE_KEY_SET.has(elMeta.field) || elMeta.field === 'texting'));
    const elNrKey = typeof elDs.nr === 'string' ? elDs.nr.trim() : '';
    const elIsPovNr = !!(elNrKey && NARRATIVE_POV_SET.has(elNrKey));
    return [...box.querySelectorAll('input.text_pole, textarea, select')].filter(x => {
        if (x === el || !x.value || x.type === 'file' || x.type === 'color' || x.type === 'password') return false;
        if (typeof x.closest === 'function' && x.closest(PRIVATE_CONTAINER)) return false;
        if (x.matches(PRIVATE_FIELD) || x.matches(FORM_SKIP) || inClosedSpoiler(x)) return false;
        if (isNarrativeAssistBlocked(x, api)) return false;
        const xDs = x.dataset || {};
        if (xDs.nrField !== undefined && typeof x.closest === 'function' && x.closest('[data-nr-unrevealed="1"]')) return false;
        const xIsNr = xDs.nr !== undefined || x.matches('[data-nr]');
        if (xIsNr) {
            if (!elIsNarr) return false;
            const xNrKey = typeof xDs.nr === 'string' ? xDs.nr.trim() : '';
            const xIsPov = NARRATIVE_POV_SET.has(xNrKey) || !!(typeof x.closest === 'function' && x.closest('[data-nr-group="pov"]'));
            if (xIsPov && !elIsPovNr) return false;
        }
        return true;
    }).slice(0, 30).map(x => `${labelOf(x)}: ${x.value}`).join('\n');
}

function dispatchEdited(el) {
    if (el.dataset) el.dataset.aiApplying = '1';
    try {
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    } finally {
        if (el.dataset) delete el.dataset.aiApplying;
    }
}

function placeBar(el, bar) {
    const lbl = typeof el.closest === 'function' ? el.closest('label') : null;
    if (lbl) {
        const parent = lbl.parentElement;
        if (parent && parent.classList && parent.classList.contains('phx-grid2') && typeof parent.insertBefore === 'function') {
            const doc = lbl.ownerDocument || (typeof document !== 'undefined' ? document : null);
            const wrap = doc && typeof doc.createElement === 'function' ? doc.createElement('div') : null;
            if (wrap && typeof wrap.appendChild === 'function') {
                wrap.className = 'phx-fld';
                if (lbl.classList && lbl.classList.contains('phx-span2')) {
                    lbl.classList.remove('phx-span2');
                    if (wrap.classList) wrap.classList.add('phx-span2');
                    else wrap.className = 'phx-fld phx-span2';
                }
                parent.insertBefore(wrap, lbl);
                wrap.appendChild(lbl);
                wrap.appendChild(bar);
                return;
            }
        }
        if (typeof lbl.insertAdjacentElement === 'function') {
            lbl.insertAdjacentElement('afterend', bar);
            return;
        }
    }
    el.insertAdjacentElement('afterend', bar);
}

export function enhanceAssist(root, api) {
    if (!root || typeof root.querySelectorAll !== 'function' || !api || typeof api.assistField !== 'function') return;
    pruneAssistUndo(root);
    const textareas = [...root.querySelectorAll('textarea.text_pole')];
    const inputs = [...root.querySelectorAll('input.text_pole')];
    const targets = [...textareas, ...inputs];
    targets.forEach(el => {
        if (!el || !el.dataset) return;
        if (el.dataset.aienh) {
            if (isLiveBlocked(el, api)) {
                const rec = _bars.get(el);
                if (rec) {
                    rec.clearUndo();
                    hideBtn(rec.bar);
                    if (typeof rec.bar.remove === 'function') rec.bar.remove();
                    _bars.delete(el);
                }
                delete el.dataset.aienh;
            }
            return;
        }
        const isInput = String(el.tagName || '').toUpperCase() === 'INPUT';
        if (isInput) {
            if (!isEligibleInput(el)) return;
        } else {
            if (el.dataset.assist === '0' || el.dataset.assist === 'false') return;
            if (isDisabledOrReadonly(el) || el.matches(SKIP) || inClosedSpoiler(el)) return;
            if (el.closest(SKIP_CONTAINER)) return;
        }
        if (isNarrativeAssistBlocked(el, api)) return;
        el.dataset.aienh = '1';
        const bar = document.createElement('span');
        bar.className = 'phx-aibar';
        bar.innerHTML = '<button type="button" class="phx-aibtn" data-ai="suggest" title="✨ Suggest: the AI offers options to pick from">✨</button><button type="button" class="phx-aibtn" data-ai="generate" title="⚡ Generate: the AI writes it now">⚡</button><button type="button" class="phx-aibtn phx-aiundo" data-ai="undo" title="↶ Undo last AI edit" hidden>↶</button>';
        placeBar(el, bar);

        let busy = false;
        let undoSnap = null;
        const undoBtn = () => bar.querySelector('[data-ai="undo"]');
        const undoRec = {
            elRef: typeof WeakRef === 'function' ? new WeakRef(el) : null,
            el: typeof WeakRef === 'function' ? null : el,
            isAlive: () => !!(undoSnap && undoSnap.alive() && !isLiveBlocked(el, api)),
            clear: () => { undoSnap = null; hideBtn(undoBtn()); },
        };
        const clearUndo = () => { undoRec.clear(); _activeUndos.delete(undoRec); };
        _bars.set(el, { bar, clearUndo });
        const setBusy = on => {
            busy = !!on;
            if (bar.classList) bar.classList.toggle('is-busy', busy);
            if (typeof bar.setAttribute === 'function') {
                if (busy) bar.setAttribute('aria-busy', 'true');
                else if (typeof bar.removeAttribute === 'function') bar.removeAttribute('aria-busy');
            }
            for (const btn of bar.querySelectorAll('button')) {
                btn.disabled = busy;
                if (btn.classList) btn.classList.toggle('is-busy', busy);
                if (typeof btn.setAttribute === 'function') {
                    if (busy) btn.setAttribute('aria-busy', 'true');
                    else if (typeof btn.removeAttribute === 'function') btn.removeAttribute('aria-busy');
                }
            }
        };
        const applyVal = (next, alive) => {
            if (isLiveBlocked(el, api)) { clearUndo(); return false; }
            if (!next || !alive() || !isConnectedEl(el)) return false;
            const prev = el.value;
            if (prev === next) return false;
            undoSnap = { value: prev, alive: makeAlive(api) };
            _activeUndos.add(undoRec);
            el.value = next;
            const ub = undoBtn();
            if (ub) { ub.hidden = false; if (typeof ub.removeAttribute === 'function') ub.removeAttribute('hidden'); }
            dispatchEdited(el);
            return true;
        };

        bar.addEventListener('click', async e => {
            const b = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-ai]') : null;
            if (!b || b.disabled || busy) return;
            e.preventDefault();
            e.stopPropagation();
            const act = b.dataset.ai;
            if (act === 'undo') {
                if (!undoSnap || !undoSnap.alive() || !isConnectedEl(el) || isLiveBlocked(el, api)) {
                    clearUndo();
                    hideBtn(b);
                    return;
                }
                const prev = undoSnap.value;
                clearUndo();
                hideBtn(b);
                el.value = prev;
                dispatchEdited(el);
                return;
            }
            if (isDisabledOrReadonly(el) || el.matches(SKIP) || inClosedSpoiler(el) || isLiveBlocked(el, api)) return;
            const nrMeta = narrativeMetaOf(el);
            const nrArgs = (nrMeta && nrMeta.field && nrMeta.charId) ? { charId: nrMeta.charId, field: nrMeta.field } : {};
            const alive = makeAlive(api);
            const label = labelOf(el);
            const form = formText(el, api);
            const redactLog = el.matches(PRIVATE_FIELD) || !!(typeof el.closest === 'function' && el.closest(PRIVATE_CONTAINER));
            if (act === 'generate') {
                setBusy(true);
                try {
                    const v = await api.assistField({ label, value: el.value, form, mode: 'generate', redactLog, ...nrArgs });
                    if (typeof v === 'string' && v) applyVal(v, alive);
                } catch (err) {
                    if (alive() && !isLiveBlocked(el, api)) safeToast('error', (err && err.message) || err, api);
                } finally {
                    setBusy(false);
                }
                return;
            }
            if (act !== 'suggest') return;
            setBusy(true);
            let popupClosed = false;
            let estTimer = null;
            let estSeq = 0;
            const pAlive = () => !popupClosed && alive();
            const cleanupPopup = () => {
                popupClosed = true;
                if (estTimer) { clearTimeout(estTimer); estTimer = null; }
            };
            try {
                const box = document.createElement('div');
                box.className = 'phx-fill';
                const fallbackEst = estBadge(api, 'suggest');
                box.innerHTML = `<h3>✨ ${esc(label)}</h3><label>Direction (optional) <input class="text_pole" data-dir data-no-assist="1" placeholder="e.g. more formal, shorter, add a secret"></label><div data-ai-est>${fallbackEst || '<small class="phx-dim">Estimating…</small>'}</div><button type="button" class="menu_button" data-go>Get ideas</button><div data-opts></div>`;
                const refreshEst = async () => {
                    if (!pAlive() || isLiveBlocked(el, api)) return;
                    const mySeq = ++estSeq;
                    const dirEl = box.querySelector('[data-dir]');
                    const direction = dirEl ? String(dirEl.value || '').trim() : '';
                    try {
                        const est = await api.assistField({ label, value: el.value, form, mode: 'suggest', direction, redactLog, estimateOnly: true, ...nrArgs });
                        if (!pAlive() || mySeq !== estSeq || isLiveBlocked(el, api)) return;
                        const slot = box.querySelector('[data-ai-est]');
                        if (slot && est && typeof est === 'object' && !Array.isArray(est) && ('inputTokens' in est || 'totalTokens' in est)) {
                            slot.innerHTML = renderEstimateHtml(est, { m: readMem(api), settings: readSettings(api) });
                        } else if (slot && fallbackEst) {
                            slot.innerHTML = fallbackEst;
                        } else if (slot) {
                            slot.innerHTML = renderEstimateHtml(null, { m: readMem(api), settings: readSettings(api) });
                        }
                    } catch (_e) { /* keep fallback badge */ }
                };
                box.addEventListener('input', ev => {
                    if (ev.target && ev.target.dataset && ev.target.dataset.dir !== undefined) {
                        if (estTimer) clearTimeout(estTimer);
                        estTimer = setTimeout(() => { estTimer = null; refreshEst(); }, 180);
                        if (estTimer && typeof estTimer.unref === 'function') estTimer.unref();
                    }
                });
                box.addEventListener('click', async ev => {
                    const go = ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('[data-go]') : null;
                    if (!go || go.disabled || !pAlive() || isLiveBlocked(el, api)) return;
                    go.disabled = true;
                    if (go.classList) go.classList.add('is-busy');
                    try {
                        const dir = box.querySelector('[data-dir]')?.value.trim() || '';
                        const raw = await api.assistField({ label, value: el.value, form, mode: 'suggest', direction: dir, redactLog, ...nrArgs });
                        if (!pAlive() || isLiveBlocked(el, api)) return;
                        const opts = Array.isArray(raw) ? raw : [];
                        const slot = box.querySelector('[data-opts]');
                        if (slot) {
                            slot.innerHTML = opts.map((o, i) => `<div class="phx-fillrow"><label class="checkbox_label"><input type="checkbox" data-pick="${i}" ${i === 0 ? 'checked' : ''}> Option ${i + 1}</label><textarea class="text_pole" rows="2" data-opt="${i}" data-no-assist="1">${esc(o)}</textarea></div>`).join('') + (opts.length ? '<small>Tick one to use it as is, or several to have the AI combine them.</small>' : '<small>No ideas came back.</small>');
                        }
                    } catch (err) {
                        if (pAlive() && !isLiveBlocked(el, api)) safeToast('error', (err && err.message) || err, api);
                    } finally {
                        go.disabled = false;
                        if (go.classList) go.classList.remove('is-busy');
                    }
                });
                refreshEst();
                const ok = await ctx().callGenericPopup(box, ctx().POPUP_TYPE.CONFIRM, '', {
                    okButton: 'Use ticked',
                    cancelButton: 'Cancel',
                    wide: true,
                    allowVerticalScrolling: true,
                    onClosing: () => { cleanupPopup(); return true; },
                });
                cleanupPopup();
                if (!ok || !alive() || !isConnectedEl(el) || isLiveBlocked(el, api)) return;
                const picks = [...box.querySelectorAll('[data-pick]:checked')].map(x => box.querySelector(`[data-opt="${x.dataset.pick}"]`)?.value.trim() || '').filter(Boolean);
                if (!picks.length) return;
                const v = picks.length === 1 ? picks[0] : await api.assistField({ label, value: el.value, form, mode: 'generate', picks, redactLog, ...nrArgs });
                if (typeof v === 'string' && v) applyVal(v, alive);
            } catch (err) {
                if (alive() && !isLiveBlocked(el, api)) safeToast('error', (err && err.message) || err, api);
            } finally {
                cleanupPopup();
                setBusy(false);
            }
        });
    });
}

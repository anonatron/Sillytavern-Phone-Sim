// In-tab 327x560 sandboxed live preview mount and compact Action & Console log
// for Custom App Studio. Strictly keeps <iframe sandbox="allow-scripts"> with no
// extra sandbox tokens and updates only the log container on incoming log rows.
import { esc } from './engine.js';
import { kitCode } from './appkits.js';
import { extractSnippet } from './app-patch.js';
import { formatTokens, formatCost } from './budget.js';
import { confirmDialog, isHiddenMystery, containsHiddenSpoiler, redactForAuthor } from './ui-studio.js';

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const NON_FIXABLE_CODES = new Set([
    'permission_denied', 'denied', 'user_denied', 'chat_changed',
    'rate_limited', 'cooldown', 'gesture_required',
    'budget_exceeded', 'cancelled', 'unavailable', 'no_chat',
    'inline_readonly', 'secret_leak', 'limit_reached', 'busy',
]);
const CONSOLE_SECTIONS = new Set(['js', 'html', 'shim']);
const normSection = s => {
    const v = String(s || '').trim().toLowerCase();
    return CONSOLE_SECTIONS.has(v) ? v : '';
};
const _popKeys = new WeakMap();
let _popSeq = 0;
const popKeyOf = raw => {
    if (!raw || typeof raw !== 'object') return '';
    if (raw.id) return 'id:' + String(raw.id);
    let k = _popKeys.get(raw);
    if (!k) { k = 'p' + (++_popSeq); _popKeys.set(raw, k); }
    return k;
};
const entryKeyOf = entry => {
    if (!entry || typeof entry !== 'object') return '';
    if (entry.key) return String(entry.key);
    if (entry.id) return 'id:' + String(entry.id);
    return `${Number(entry.at) || 0}:${normSection(entry.section)}:${Number(entry.line) || 0}:${Number(entry.col) || 0}:${String(entry.message || entry.error || '').slice(0, 80)}`;
};
const canTestLiveFor = (m, ownerId) => {
    const owners = previewOwners(m);
    const id = String(ownerId || '').trim();
    return owners.length > 0 && !!id && id !== 'preview' && owners.some(o => o.id === id);
};
export const MAX_VISIBLE_PREVIEW_LOG = 50;
const MAX_STORED_PREVIEW_LOG = 200;

/** Spoiler-safe display label for a cast entry (returns '' for unrevealed hideFromMe mysteries). */
export function safeOwnerLabel(m, c) {
    if (!c || typeof c !== 'object') return '';
    if (isHiddenMystery(c)) return '';
    const cid = String(c.id || '').trim();
    const rawName = String(c.name || '').trim();
    if (rawName && !containsHiddenSpoiler(m, rawName, { includeSecretNames: true })) return rawName;
    if (cid && !containsHiddenSpoiler(m, cid, { includeSecretNames: true })) return cid;
    return 'Character';
}

/** Spoiler-safe display label for a character ID referenced in logs/subscriptions. */
export function safeOwnerRef(m, ownerId) {
    const id = String(ownerId || '').trim();
    if (!id) return '';
    const cast = m && m.cast && typeof m.cast === 'object' ? m.cast : null;
    if (cast && !BAD_KEYS.has(id) && hasOwn(cast, id) && cast[id]) {
        const c = cast[id];
        if (isHiddenMystery(c)) return '[Hidden mystery]';
        return safeOwnerLabel(m, c) || '[Hidden]';
    }
    return redactForAuthor(m, id, { includeSecretNames: true });
}

/** Phone-owning cast eligible for the `Preview as` picker (excludes entities and hideFromMe mysteries). */
export function previewOwners(m) {
    const cast = m && m.cast && typeof m.cast === 'object' ? m.cast : null;
    if (!cast) return [];
    const out = [];
    for (const [key, c] of Object.entries(cast)) {
        if (BAD_KEYS.has(key) || !c || typeof c !== 'object') continue;
        if (c.hasPhone === false || (c.kind || 'character') === 'entity') continue;
        if (isHiddenMystery(c)) continue;
        const id = String(c.id || key).trim();
        if (!id || BAD_KEYS.has(id)) continue;
        const label = safeOwnerLabel(m, Object.assign({ id }, c));
        if (!label) continue;
        out.push({ id, label });
    }
    out.sort((a, b) => a.label.localeCompare(b.label));
    return out;
}

/** Recent pop-out runtime/console errors captured in `state.appBridge.consoleLog` for one app. */
export function popoutErrorsForApp(api, appId, { since = 0, limit = 10 } = {}) {
    const key = String(appId || '').trim();
    const list = api && api.state && api.state.appBridge && Array.isArray(api.state.appBridge.consoleLog)
        ? api.state.appBridge.consoleLog
        : [];
    if (!key || !list.length) return [];
    const cutoff = Number(since) || 0;
    return list
        .filter(x => {
            if (!x || x.appId !== key || String(x.level || '') !== 'error') return false;
            const at = Number(x.at) || 0;
            return cutoff > 0 ? at > cutoff : at >= 0;
        })
        .slice(-Math.max(1, limit))
        .map(x => ({
            key: popKeyOf(x),
            at: Number(x.at) || 0,
            kind: 'console',
            level: 'error',
            fromPopout: true,
            owner: String(x.owner || ''),
            section: normSection(x.section),
            message: String(x.message || 'Runtime error'),
            line: Number(x.line) || 0,
            col: Number(x.col) || 0,
            stack: String(x.stack || ''),
        }));
}

/** True when a preview/pop-out log entry represents an error eligible for 1-click `Fix with AI`. */
export function isFixableError(entry) {
    if (!entry || typeof entry !== 'object') return false;
    if (entry.kind === 'console') return String(entry.level || '') === 'error';
    if (entry.ok === false && entry.kind === 'rpc') {
        return !NON_FIXABLE_CODES.has(String(entry.code || ''));
    }
    return false;
}

/** Build the structured, spoiler-redacted `errorContext` payload expected by `api.editApp`. */
export function buildErrorContext(api, entry, code = {}, m = null) {
    const e = entry && typeof entry === 'object' ? entry : {};
    const js = String((code && code.js) || '');
    const html = String((code && code.html) || '');
    const rawSec = normSection(e.section);
    const section = rawSec || (js ? 'js' : 'html');
    const rawLine = Number(e.line) > 0 ? Math.round(Number(e.line)) : 0;
    const rawCol = Number(e.col) > 0 ? Math.round(Number(e.col)) : 0;
    const isShim = section === 'shim';
    const target = isShim ? '' : (section === 'html' ? html : js);
    // Keep line/col at 0 for shim errors so app-patch does not pull a misleading JS snippet for a raw doc line.
    const line = isShim ? 0 : rawLine;
    const col = isShim ? 0 : rawCol;
    const fn = (api && api.APP_PATCH && typeof api.APP_PATCH.extractSnippet === 'function')
        ? api.APP_PATCH.extractSnippet
        : extractSnippet;
    const snippet = !isShim && line > 0 && target ? fn(target, line, 8) : '';
    const owner = String(e.owner || '');
    const red = txt => (m ? redactForAuthor(m, txt, { aboutId: owner, includeSecretNames: true }) : String(txt ?? ''));
    const rawMsg = String(e.message || e.error || e.summary || 'Runtime error').trim();
    const out = {
        section,
        line,
        col,
        message: red(rawMsg),
        stack: red(String(e.stack || '')),
        snippet,
    };
    if (isShim && rawLine > 0) out.shimLine = rawLine;
    return out;
}

function fmtEst(entry) {
    if (entry.estBadge) return String(entry.estBadge);
    const tok = Number(entry.estTokens) || 0;
    const cost = Number(entry.estCost) || 0;
    const cs = formatCost(cost);
    if (tok > 0 && cs) return `~${formatTokens(tok)} tok (≈${cs})`;
    if (tok > 0) return `~${formatTokens(tok)} tok`;
    if (cs) return `≈${cs}`;
    return '';
}

function fmtClock(at) {
    const n = Number(at) || 0;
    if (!n) return '';
    const d = new Date(n);
    return Number.isFinite(d.getTime()) ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
}

/** Pure HTML renderer for the compact Action & Console log under the preview iframe. */
export function renderPreviewLogHtml(entries = [], { m = null, popoutErrors = [], max = MAX_VISIBLE_PREVIEW_LOG, editBusy = false } = {}) {
    const all = Array.isArray(entries) ? entries : [];
    const pops = Array.isArray(popoutErrors) ? popoutErrors : [];
    const cap = Math.max(1, Math.round(Number(max) || MAX_VISIBLE_PREVIEW_LOG));
    const start = Math.max(0, all.length - cap);
    const fixDis = editBusy ? ' disabled' : '';
    const red = (txt, owner = '') => {
        const raw = String(txt == null ? '' : txt);
        return m ? redactForAuthor(m, raw, { aboutId: owner, includeSecretNames: true }) : raw;
    };

    const merged = [];
    let order = 0;
    for (let i = all.length - 1; i >= start; i--) merged.push({ src: 'log', idx: i, entry: all[i], order: order++ });
    for (let i = pops.length - 1; i >= 0; i--) merged.push({ src: 'pop', idx: i, entry: pops[i], order: order++ });
    merged.sort((a, b) => {
        const atA = a.entry ? (Number(a.entry.at) || 0) : 0;
        const atB = b.entry ? (Number(b.entry.at) || 0) : 0;
        return (atB - atA) || (a.order - b.order);
    });

    const errCount = merged.filter(x => isFixableError(x.entry)).length;
    const totalShown = merged.length;
    const totalAll = all.length + pops.length;

    const renderRow = ({ src, idx, entry }) => {
        if (!entry || typeof entry !== 'object') return '';
        const owner = String(entry.owner || '');
        const tm = fmtClock(entry.at);
        const fixable = isFixableError(entry);
        const keyAttr = entry.key || entry.id ? ` data-fix-key="${esc(entryKeyOf(entry))}"` : '';
        const fixBtn = fixable
            ? `<button type="button" class="menu_button phx-mini phx-apv-fix" data-apv="fix" data-fix-src="${esc(src)}" data-fix-idx="${idx}"${keyAttr}${fixDis}>🔧 Fix with AI</button>`
            : '';
        if (entry.kind === 'console') {
            const lvl = ['error', 'warn', 'info', 'log'].includes(String(entry.level)) ? String(entry.level) : 'log';
            const cls = lvl === 'error' ? 'is-error' : lvl === 'warn' ? 'is-warn' : '';
            const badgeCls = lvl === 'error' ? 'phx-badge-err' : lvl === 'warn' ? 'phx-badge-warn' : 'phx-badge-est';
            const sec = normSection(entry.section);
            const numLoc = Number(entry.line) > 0 ? `${Math.round(Number(entry.line))}${Number(entry.col) > 0 ? ':' + Math.round(Number(entry.col)) : ''}` : '';
            const locLabel = sec === 'shim'
                ? (numLoc ? `shim L${numLoc}` : 'shim')
                : sec === 'html'
                    ? (numLoc ? `HTML L${numLoc}` : 'HTML')
                    : sec === 'js'
                        ? (numLoc ? `JS L${numLoc}` : 'JS')
                        : (numLoc ? `L${numLoc}` : '');
            const locTitle = sec === 'shim' ? ' title="Preview runtime shim (raw document line)"' : '';
            const msg = red(entry.message || '', owner);
            return `<div class="phx-app-log-row ${cls}" data-apv-row="console" data-level="${esc(lvl)}">
              <div class="phx-row" style="gap:4px">
                <span class="phx-badge ${badgeCls}">${esc(lvl)}</span>
                ${entry.fromPopout ? '<span class="phx-badge phx-badge-warn" title="Captured from the pop-out phone">pop-out</span>' : ''}
                ${locLabel ? `<small class="phx-mono phx-dim" data-apv-loc${locTitle}>${esc(locLabel)}</small>` : ''}
                ${tm ? `<small class="phx-dim">${esc(tm)}</small>` : ''}
                <span style="flex:1"></span>${fixBtn}
              </div>
              <div class="phx-mono phx-break">${esc(msg)}</div>
            </div>`;
        }
        const ok = entry.ok !== false;
        const method = entry.method ? `PHX.${String(entry.method)}` : `PHX.${String(entry.kind || 'call')}`;
        const permBadge = entry.wouldAsk
            ? '<span class="phx-badge phx-badge-warn" title="Would prompt for approval in live mode">would ask</span>'
            : entry.perm
                ? `<span class="phx-badge phx-badge-est">perm: ${esc(entry.perm)}</span>`
                : '';
        const est = fmtEst(entry);
        const summary = red(entry.summary || '', owner);
        const errTxt = !ok && entry.error ? red(entry.error, owner) : '';
        const showErr = errTxt && !summary.includes(errTxt);
        return `<div class="phx-app-log-row ${ok ? 'is-ok' : 'is-error'}" data-apv-row="${esc(entry.kind || 'rpc')}">
          <div class="phx-row" style="gap:4px">
            <span class="phx-badge ${ok ? 'phx-badge-act' : 'phx-badge-err'}">${ok ? 'ok' : 'error'}</span>
            <b class="phx-mono">${esc(method)}</b>
            ${permBadge}
            ${est ? `<span class="phx-est">${esc(est)}</span>` : ''}
            ${entry.code && !ok ? `<small class="phx-dim">(${esc(entry.code)})</small>` : ''}
            ${tm ? `<small class="phx-dim">${esc(tm)}</small>` : ''}
            <span style="flex:1"></span>${fixBtn}
          </div>
          ${summary ? `<small class="phx-break">${esc(summary)}</small>` : ''}
          ${showErr ? `<small class="phx-warn phx-break">${esc(errTxt)}</small>` : ''}
        </div>`;
    };

    return `<div class="phx-row phx-app-log-head">
        <b style="flex:1">Action &amp; Console log <small class="phx-dim">(${esc(totalShown)}${totalAll > totalShown ? ` of ${esc(totalAll)}` : ''})</small></b>
        ${errCount > 0 ? `<button type="button" class="menu_button phx-mini phx-apv-fix" data-apv="fix-latest"${fixDis}>🔧 Fix with AI (${esc(errCount)})</button>` : ''}
        <button type="button" class="menu_button phx-mini" data-apv="clear" ${totalShown ? '' : 'disabled'}>Clear</button>
      </div>
      <div class="phx-app-log-list">
        ${merged.map(renderRow).join('')}
        ${totalShown ? '' : '<small class="phx-dim">No PHX.* calls or console output yet. Interact with the preview above.</small>'}
      </div>`;
}

/** Pure HTML shell for the 327x560 in-tab preview pane. */
export function previewPaneHtml({ m = null, ownerId = '', dryRun = true, hasDraft = false, draftLabel = 'Draft', source = 'saved', collapsed = false, logHtml = '' } = {}) {
    if (collapsed) {
        return `<div class="phx-app-preview-bar phx-row">
          <small class="phx-dim" style="flex:1">Live preview (327×560) is hidden.</small>
          <button type="button" class="menu_button phx-mini" data-apv="toggle">👁 Show preview</button>
        </div>`;
    }
    const owners = previewOwners(m);
    const effOwner = ownerId || (owners[0] ? owners[0].id : 'preview');
    const canLive = owners.length > 0 && effOwner !== 'preview' && owners.some(o => o.id === effOwner);
    const liveDis = dryRun && !canLive;
    const effSrc = hasDraft && source === 'draft' ? 'draft' : 'saved';
    const modeBadge = dryRun
        ? '<span class="phx-badge phx-badge-dry" data-apv-mode-badge>Dry-run · 0 tokens · no story changes</span>'
        : '<span class="phx-badge phx-badge-live" data-apv-mode-badge>LIVE · uses real permissions &amp; story state</span>';
    const srcCtrl = hasDraft
        ? `<span class="phx-row" style="gap:3px" role="group" aria-label="Preview source">
            <button type="button" class="menu_button phx-mini ${effSrc === 'saved' ? 'is-on' : ''}" data-apv="src" data-src="saved" aria-pressed="${effSrc === 'saved' ? 'true' : 'false'}">Saved</button>
            <button type="button" class="menu_button phx-mini ${effSrc === 'draft' ? 'is-on' : ''}" data-apv="src" data-src="draft" aria-pressed="${effSrc === 'draft' ? 'true' : 'false'}">${esc(draftLabel || 'Draft')}</button>
          </span>`
        : '<span class="phx-badge phx-badge-est" data-apv-src-badge>Saved</span>';
    return `<div class="phx-app-preview" data-apv-pane>
      <div class="phx-row">
        <b style="flex:1">📱 Live preview <small class="phx-dim">327×560</small></b>
        ${srcCtrl}
        <button type="button" class="menu_button phx-mini" data-apv="toggle" title="Hide preview">Hide</button>
      </div>
      <div class="phx-row" style="gap:4px">${modeBadge}</div>
      <div class="phx-row phx-app-preview-ctl">
        <label class="phx-apv-owner-lbl">Preview as
          <select class="text_pole" data-apv-owner aria-label="Preview as character">
            ${owners.length
                ? owners.map(o => `<option value="${esc(o.id)}" ${o.id === ownerId ? 'selected' : ''}>${esc(o.label)}</option>`).join('')
                : '<option value="preview">(preview)</option>'}
          </select>
        </label>
      </div>
      <div class="phx-row" style="gap:4px">
        <button type="button" class="menu_button phx-mini ${dryRun ? '' : 'is-on phx-red'}" data-apv="live" aria-pressed="${dryRun ? 'false' : 'true'}"${liveDis ? ' disabled title="Add a phone-owning character to test live"' : ''}>${dryRun ? '⚡ Test live' : '🛡 Back to dry-run'}</button>
        <button type="button" class="menu_button phx-mini" data-apv="reload" title="Reload preview iframe">↻ Reload</button>
        <button type="button" class="menu_button phx-mini" data-apv="reset" ${dryRun ? '' : 'disabled title="Only available in dry-run sandbox mode"'}>↺ Reset sandbox state</button>
      </div>
      <div class="phx-app-preview-bezel${dryRun ? '' : ' is-live'}" data-apv-bezel>
        <iframe class="phx-app-preview-frame" sandbox="allow-scripts" width="327" height="560" title="App preview" data-apv-frame></iframe>
      </div>
      <div class="phx-app-log" data-apv-log>${logHtml}</div>
    </div>`;
}

function fallbackKitDraft(app) {
    // Imported kit apps carry empty-string html/js rather than undefined; supply kitCode
    // so buildCustomAppPreview does not render a blank document when no custom code exists.
    if (app && app.kit && !app.html && !app.js && (app.html === '' || app.js === '')) {
        const code = kitCode(app.kit, app.levers);
        if (code && (code.html || code.js)) return code;
    }
    return null;
}

/**
 * Stateful lifecycle wrapper around `api.createAppPreviewSession`.
 * Guarantees at most one active session and detaches all listeners on `destroy()`.
 */
export function createAppPreviewMount({ api, alive, getMem, onSourceChange = null } = {}) {
    let session = null;
    let appId = '';
    let activeApp = null;
    let activeDraft = null;
    let ownerId = '';
    let dryRun = true;
    let source = 'saved';
    let collapsed = false;
    let editBusy = false;
    let logs = [];
    let clearedPopoutAt = 0;
    let iframe = null;
    let logEl = null;
    let paneHost = null;

    const currentPopoutErrors = () => popoutErrorsForApp(api, appId, { since: clearedPopoutAt });
    const canLiveNow = () => canTestLiveFor(typeof getMem === 'function' ? getMem() : null, ownerId);

    const destroy = () => {
        const s = session;
        const f = iframe;
        session = null;
        if (s && typeof s.destroy === 'function') {
            try { s.destroy(); } catch (e) { /* */ }
        } else if (s && typeof s.detach === 'function') {
            try { s.detach(); } catch (e) { /* */ }
        }
        if (f) {
            try { f.srcdoc = ''; } catch (e) { /* */ }
        }
        iframe = null;
        logEl = null;
        paneHost = null;
    };

    const pickOwner = (app, m) => {
        const owners = previewOwners(m);
        if (!owners.length) return 'preview';
        const valid = new Set(owners.map(o => o.id));
        if (ownerId && valid.has(ownerId)) return ownerId;
        const popPov = api && api.state && api.state.pop ? String(api.state.pop.pov || '') : '';
        const inst = Array.isArray(app && app.installedOn) ? app.installedOn.filter(id => valid.has(id)) : [];
        if (popPov && inst.includes(popPov)) return popPov;
        if (inst.length) return inst[0];
        if (popPov && valid.has(popPov)) return popPov;
        return owners[0].id;
    };

    const effDraft = () => (source === 'draft' && activeDraft) ? activeDraft : fallbackKitDraft(activeApp);

    const paintLog = () => {
        if (!logEl) return;
        logEl.innerHTML = renderPreviewLogHtml(logs, {
            m: typeof getMem === 'function' ? getMem() : null,
            popoutErrors: currentPopoutErrors(),
            editBusy,
        });
    };

    const syncModeUi = () => {
        if (!paneHost || typeof paneHost.querySelector !== 'function') return;
        const badge = paneHost.querySelector('[data-apv-mode-badge]');
        if (badge) {
            badge.className = `phx-badge ${dryRun ? 'phx-badge-dry' : 'phx-badge-live'}`;
            badge.textContent = dryRun
                ? 'Dry-run · 0 tokens · no story changes'
                : 'LIVE · uses real permissions & story state';
        }
        const liveBtn = paneHost.querySelector('[data-apv="live"]');
        if (liveBtn) {
            const dis = dryRun && !canLiveNow();
            liveBtn.textContent = dryRun ? '⚡ Test live' : '🛡 Back to dry-run';
            liveBtn.disabled = dis;
            liveBtn.title = dis ? 'Add a phone-owning character to test live' : '';
            if (liveBtn.classList) {
                liveBtn.classList.toggle('is-on', !dryRun);
                liveBtn.classList.toggle('phx-red', !dryRun);
            }
            if (typeof liveBtn.setAttribute === 'function') liveBtn.setAttribute('aria-pressed', dryRun ? 'false' : 'true');
        }
        const resetBtn = paneHost.querySelector('[data-apv="reset"]');
        if (resetBtn) {
            resetBtn.disabled = !dryRun;
            resetBtn.title = dryRun ? '' : 'Only available in dry-run sandbox mode';
        }
        const bezel = paneHost.querySelector('[data-apv-bezel]');
        if (bezel && bezel.classList) bezel.classList.toggle('is-live', !dryRun);
    };

    const syncSourceUi = () => {
        if (!paneHost || typeof paneHost.querySelectorAll !== 'function') return;
        paneHost.querySelectorAll('[data-apv="src"]').forEach(btn => {
            const on = btn.dataset && btn.dataset.src === source;
            if (btn.classList) btn.classList.toggle('is-on', !!on);
            if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        if (typeof onSourceChange === 'function') onSourceChange(source);
    };

    const writeDoc = (opts = {}) => {
        if (!session || !iframe || (typeof alive === 'function' && !alive())) return false;
        const built = session.build(opts);
        if (built && typeof built.doc === 'string') {
            iframe.srcdoc = built.doc;
            return true;
        }
        return false;
    };

    const replaceFrame = () => {
        const old = iframe;
        if (!old) return null;
        const doc = old.ownerDocument || (typeof document !== 'undefined' ? document : null);
        const parent = old.parentNode;
        if (!doc || typeof doc.createElement !== 'function' || !parent) return old;
        const fresh = doc.createElement('iframe');
        fresh.className = 'phx-app-preview-frame';
        if (typeof fresh.setAttribute === 'function') {
            fresh.setAttribute('sandbox', 'allow-scripts');
            fresh.setAttribute('width', '327');
            fresh.setAttribute('height', '560');
            fresh.setAttribute('title', 'App preview');
            fresh.setAttribute('data-apv-frame', '');
        } else {
            fresh.sandbox = 'allow-scripts';
        }
        if (session && typeof session.detach === 'function') session.detach();
        try { old.srcdoc = ''; } catch (e) { /* */ }
        if (typeof parent.replaceChild === 'function') {
            parent.replaceChild(fresh, old);
        } else if (typeof parent.insertBefore === 'function') {
            parent.insertBefore(fresh, old);
            if (typeof old.remove === 'function') old.remove();
        } else if (typeof old.replaceWith === 'function') {
            old.replaceWith(fresh);
        } else {
            if (session && typeof session.attach === 'function') session.attach(old);
            return old;
        }
        iframe = fresh;
        if (session && typeof session.attach === 'function') session.attach(fresh);
        return fresh;
    };

    /** Prepare state and return the preview pane HTML before `host.innerHTML` is assigned. */
    const renderHtml = ({ app, draft = null, draftLabel = 'Draft', forceSource = null } = {}) => {
        const m = typeof getMem === 'function' ? getMem() : null;
        const nextId = app ? String(app.id || '') : '';
        const prevDraft = activeDraft;
        const prevSource = source;
        if (nextId !== appId) {
            appId = nextId;
            dryRun = true;
            logs = [];
            clearedPopoutAt = 0;
            ownerId = '';
            source = draft ? 'draft' : 'saved';
        }
        activeApp = app || null;
        activeDraft = draft || null;
        if (forceSource === 'draft' && activeDraft) source = 'draft';
        else if (forceSource === 'saved' || !activeDraft) source = 'saved';
        if (source === 'draft' && activeDraft && (prevSource !== 'draft' || prevDraft !== activeDraft)) {
            dryRun = true;
        }
        ownerId = pickOwner(activeApp, m);
        if (!canTestLiveFor(m, ownerId)) dryRun = true;
        const logHtml = collapsed ? '' : renderPreviewLogHtml(logs, { m, popoutErrors: currentPopoutErrors(), editBusy });
        return previewPaneHtml({
            m, ownerId, dryRun,
            hasDraft: !!activeDraft,
            draftLabel,
            source,
            collapsed,
            logHtml,
        });
    };

    /** Attach a fresh preview session to the newly rendered `[data-apv-frame]` inside `host`. */
    const mount = (host, { app, draft = null } = {}) => {
        destroy();
        if (!host || !app || collapsed || (typeof alive === 'function' && !alive())) return null;
        if (!api || typeof api.createAppPreviewSession !== 'function') return null;
        const frame = typeof host.querySelector === 'function' ? host.querySelector('[data-apv-frame]') : null;
        if (!frame) return null;
        const m = typeof getMem === 'function' ? getMem() : null;
        const nextId = String(app.id || '');
        if (nextId !== appId) {
            appId = nextId;
            dryRun = true;
            logs = [];
            clearedPopoutAt = 0;
            ownerId = '';
        }
        const prevDraft = activeDraft;
        activeApp = app;
        activeDraft = draft || null;
        if (!activeDraft) source = 'saved';
        else if (source === 'draft' && prevDraft !== activeDraft) dryRun = true;
        ownerId = pickOwner(activeApp, m);
        if (!canTestLiveFor(m, ownerId)) dryRun = true;
        if (typeof frame.setAttribute === 'function') frame.setAttribute('sandbox', 'allow-scripts');
        paneHost = host;
        iframe = frame;
        logEl = typeof host.querySelector === 'function' ? host.querySelector('[data-apv-log]') : null;
        const created = api.createAppPreviewSession({
            appId,
            draft: effDraft(),
            ownerId,
            dryRun,
            captureConsole: true,
            onLog: entry => {
                if (session !== created) return;
                if (typeof alive === 'function' && !alive()) { destroy(); return; }
                logs.push(entry);
                if (logs.length > MAX_STORED_PREVIEW_LOG) logs = logs.slice(-MAX_STORED_PREVIEW_LOG);
                paintLog();
            },
            onStateChange: () => {
                if (session !== created) return;
                if (typeof alive === 'function' && !alive()) destroy();
            },
        });
        session = created;
        if (session && typeof session.attach === 'function') session.attach(frame);
        writeDoc();
        return session;
    };

    const setOwner = id => {
        if (typeof alive === 'function' && !alive()) { destroy(); return false; }
        const m = typeof getMem === 'function' ? getMem() : null;
        const next = String(id || '').trim();
        const valid = previewOwners(m);
        if (!valid.length) {
            if (next && next !== 'preview') return false;
            ownerId = 'preview';
        } else {
            if (!valid.some(o => o.id === next)) return false;
            ownerId = next;
        }
        if (!canTestLiveFor(m, ownerId) && !dryRun) {
            dryRun = true;
            if (session && typeof session.setDryRun === 'function') session.setDryRun(true);
        }
        syncModeUi();
        if (session && typeof session.setOwner === 'function') session.setOwner(ownerId);
        return writeDoc();
    };

    const setSource = (nextSrc, draft = activeDraft) => {
        if (typeof alive === 'function' && !alive()) { destroy(); return false; }
        const prevDraft = activeDraft;
        const prevSource = source;
        activeDraft = draft || null;
        source = (nextSrc === 'draft' && activeDraft) ? 'draft' : 'saved';
        if (source === 'draft' && (prevSource !== 'draft' || prevDraft !== activeDraft) && !dryRun) {
            dryRun = true;
            if (session && typeof session.setDryRun === 'function') session.setDryRun(true);
            syncModeUi();
        }
        if (session && typeof session.setDraft === 'function') session.setDraft(effDraft());
        syncSourceUi();
        return writeDoc();
    };

    const updateApp = app => {
        if (typeof alive === 'function' && !alive()) { destroy(); return false; }
        if (!app || String(app.id || '') !== appId) return false;
        activeApp = app;
        if (session && typeof session.setDraft === 'function') session.setDraft(effDraft());
        return writeDoc();
    };

    const toggleLive = async () => {
        if (typeof alive === 'function' && !alive()) { destroy(); return false; }
        const wantLive = dryRun;
        if (wantLive) {
            if (!canLiveNow()) { syncModeUi(); return false; }
            const snapAppId = appId;
            const snapSession = session;
            const snapOwner = ownerId;
            const ok = await confirmDialog(
                '<h3>Switch preview to LIVE mode?</h3><p>In LIVE mode, this preview uses real per-app permissions, can modify this chat’s story state/queue, and can spend real AI tokens (including while testing an unapplied draft).</p>',
                { okButton: 'Enable LIVE preview', cancelButton: 'Stay in dry-run' },
            );
            if (!ok || (typeof alive === 'function' && !alive())) return false;
            if (appId !== snapAppId || session !== snapSession || ownerId !== snapOwner || !dryRun || !canLiveNow()) return false;
            // Swap the iframe before flipping dryRun off so queued messages from the dry-run window are dropped.
            replaceFrame();
        }
        dryRun = !wantLive;
        if (session && typeof session.setDryRun === 'function') session.setDryRun(dryRun);
        syncModeUi();
        writeDoc();
        return true;
    };

    const reload = () => {
        if (typeof alive === 'function' && !alive()) { destroy(); return false; }
        return writeDoc();
    };

    const resetSandbox = () => {
        if (!dryRun || (typeof alive === 'function' && !alive())) return false;
        if (session && typeof session.resetSandbox === 'function') session.resetSandbox();
        return writeDoc({ reset: true });
    };

    const clearLog = () => {
        if (session && typeof session.clearLog === 'function') session.clearLog();
        logs = [];
        const pops = popoutErrorsForApp(api, appId, { since: 0, limit: 100 });
        const maxPopAt = pops.reduce((mx, x) => Math.max(mx, Number(x.at) || 0), 0);
        clearedPopoutAt = Math.max(1, Date.now(), maxPopAt);
        paintLog();
    };

    const getErrorEntry = (src, idx, key = '') => {
        const k = String(key || '').trim();
        if (src === 'pop') {
            if (k) {
                const hit = popoutErrorsForApp(api, appId, { since: clearedPopoutAt, limit: 100 }).find(x => entryKeyOf(x) === k);
                return hit || null;
            }
            const i = Number(idx);
            return (Number.isInteger(i) && i >= 0) ? (currentPopoutErrors()[i] || null) : null;
        }
        if (k) {
            const hit = logs.find(x => entryKeyOf(x) === k);
            return hit || null;
        }
        const i = Number(idx);
        return (Number.isInteger(i) && i >= 0) ? (logs[i] || null) : null;
    };

    const getLatestError = () => {
        let best = null;
        let bestAt = -1;
        for (let i = logs.length - 1; i >= 0; i--) {
            const e = logs[i];
            if (!isFixableError(e)) continue;
            const at = Number(e.at) || 0;
            if (!best || at > bestAt) { best = e; bestAt = at; }
        }
        const pops = currentPopoutErrors();
        for (let i = pops.length - 1; i >= 0; i--) {
            const e = pops[i];
            if (!isFixableError(e)) continue;
            const at = Number(e.at) || 0;
            if (!best || at > bestAt) { best = e; bestAt = at; }
        }
        return best;
    };

    const setEditBusy = flag => {
        const next = !!flag;
        if (editBusy === next) return;
        editBusy = next;
        paintLog();
    };

    return {
        renderHtml,
        mount,
        destroy,
        setOwner,
        setSource,
        updateApp,
        toggleLive,
        reload,
        resetSandbox,
        clearLog,
        getErrorEntry,
        getLatestError,
        setEditBusy,
        canTestLive: canLiveNow,
        isCollapsed: () => collapsed,
        setCollapsed: v => { collapsed = !!v; if (collapsed) destroy(); },
        isDryRun: () => dryRun,
        getSource: () => source,
        getOwnerId: () => ownerId,
        getAppId: () => appId,
        resetApp: () => { destroy(); appId = ''; activeApp = null; activeDraft = null; logs = []; dryRun = true; source = 'saved'; editBusy = false; },
    };
}

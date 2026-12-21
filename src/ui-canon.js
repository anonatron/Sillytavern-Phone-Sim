/** ⚖ Canon & conflicts: source ranking, optional Canon block, rewrite diffs, and undoable conflict fixes. */
import { esc } from './engine.js';
import { canUndoConflict } from './canon.js';
import { isSafeKey } from './ai-propose.js';
import { estBadge, estTitle } from './ui-budget.js';
import { confirmDialog, hiddenMysteryIds } from './ui-studio.js';
import { renderTextDiffHtml, makeAlive, readMem, readSettings, safeErrorText, safeToast, safeText, hasTextSpoiler, REDACTED_TEXT } from './ui-propose.js';

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isBadNum = t => !!(t && t.validity && t.validity.badInput) || String(t.value ?? '').trim() === '' || !Number.isFinite(Number(t.value));
const CSET_BOOL = new Set(['block', 'check']);
const CSET_NUM = new Set(['tokens']);
const CBSET_BOOL = new Set(['allowEdit', 'auto']);
const CBSET_MODES = new Set(['override', 'edit']);
const CBOOK_TOK_PREFIX = '__cb_';
const CBOOK_MAP_LIMIT = 128;
const _bookTokByPanel = new Map();
let _bookMapSeq = 0;

const conflictAbout = (m, x) => (m && x ? hiddenMysteryIds(m, [x.a, x.b]) : []);
const findConflict = (m, id) => (m && id && Array.isArray(m.conflicts) ? (m.conflicts.find(x => x && x.id === id) || null) : null);

function storeBookMap(mapId, tokMap) {
    if (_bookTokByPanel.has(mapId)) _bookTokByPanel.delete(mapId);
    _bookTokByPanel.set(mapId, tokMap);
    while (_bookTokByPanel.size > CBOOK_MAP_LIMIT) {
        _bookTokByPanel.delete(_bookTokByPanel.keys().next().value);
    }
}

function resolveCanonBook(t) {
    const row = typeof t.closest === 'function' ? t.closest('[data-cbook]') : null;
    const raw = row && row.dataset ? String(row.dataset.cbook || '') : '';
    if (!raw) return '';
    const panel = typeof row.closest === 'function' ? row.closest('[data-cbook-map]') : null;
    if (panel && panel.dataset && panel.dataset.cbookMap) {
        const tokMap = _bookTokByPanel.get(String(panel.dataset.cbookMap));
        return (tokMap && tokMap.has(raw)) ? tokMap.get(raw) : '';
    }
    if (raw.startsWith(CBOOK_TOK_PREFIX)) return '';
    return raw;
}

export function conflictCanUndo(api, x) {
    if (!x) return false;
    try {
        return typeof api?.canUndoConflict === 'function' ? !!api.canUndoConflict(x) : !!canUndoConflict(x);
    } catch (_e) { return false; }
}

/** Render a spoiler-safe rewrite diff and editable rewrite textarea for a lore conflict. */
export function conflictRewriteHtml(x, api, { dkeyPrefix = 'canon-rw', idPrefix = 'phx-cf-rw', open = false } = {}) {
    if (!x || x.src !== 'lore' || !x.rewrite) return '';
    const m = readMem(api);
    const about = conflictAbout(m, x);
    let diff = null;
    try {
        if (api && typeof api.conflictDiff === 'function') diff = api.conflictDiff(x.id);
    } catch (_e) { diff = null; }
    const rawBefore = String((diff && diff.before != null) ? diff.before : (x.excerpt || ''));
    const rawAfter = String((diff && diff.after != null) ? diff.after : (x.rewrite || ''));
    const diffHtml = Array.isArray(diff?.ops)
        ? renderTextDiffHtml(diff, { m, rawBefore, rawAfter, aboutIds: about, includeSecretNames: true })
        : renderTextDiffHtml(String(x.excerpt || ''), String(x.rewrite || ''), { m, aboutIds: about, includeSecretNames: true });
    const rwHid = hasTextSpoiler(m, x.rewrite, { aboutIds: about, includeSecretNames: true });
    const shown = rwHid ? REDACTED_TEXT : String(x.rewrite || '');
    const safeId = String(x.id || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const taId = `${idPrefix}-${safeId}`;
    return `<details class="phx-canon-rw" data-dkey="${esc(dkeyPrefix)}-${esc(x.id)}"${open ? ' open' : ''}>
      <summary><small>Preview &amp; edit entry rewrite (${x.excerptFull ? 'full entry' : 'replaces matched passage only'})</small></summary>
      ${diffHtml}
      <div class="phx-fld" style="margin-top:6px">
        <div class="phx-fld-head"><label for="${esc(taId)}">Editable rewrite</label></div>
        <textarea class="text_pole" rows="3" id="${esc(taId)}" data-cf-rewrite data-no-assist="1"${rwHid ? ' data-cf-rw-redacted="1"' : ''}>${esc(shown)}</textarea>
      </div>
    </details>`;
}

/** Read an optional edited rewrite from a conflict card without overwriting redacted placeholders. */
export function readConflictRewrite(card) {
    if (!card || typeof card.querySelector !== 'function') return undefined;
    const ta = card.querySelector('[data-cf-rewrite]');
    if (!ta) return undefined;
    const raw = String(ta.value ?? '');
    if (ta.dataset && ta.dataset.cfRwRedacted === '1' && raw.trim() === REDACTED_TEXT) return undefined;
    return raw;
}

/** Undo a handled conflict with `modified-since` confirmation and redacted toasts. */
export async function runConflictUndo(id, api, { alive = null, aboutIds = null } = {}) {
    const isAlive = alive || makeAlive(api);
    if (!id || !api || typeof api.conflictAction !== 'function' || !isAlive()) return { ok: false, aborted: true };
    const m0 = readMem(api);
    const item0 = findConflict(m0, id);
    const about = Array.isArray(aboutIds) ? aboutIds : conflictAbout(m0, item0);
    let res = await api.conflictAction(id, 'undo', { quiet: true });
    if (!isAlive()) return { ok: false, aborted: true };
    if (res && !res.ok && res.reason === 'modified-since') {
        const isOverride = !!(item0 && (item0.fixMode === 'override' || (!item0.fixMode && ((item0.overrideBook && item0.overrideUid != null) || (item0.loreKey && item0.before === undefined)))));
        const missingAfter = !!(item0 && (isOverride ? item0.overrideAfter === undefined : (item0.before !== undefined && item0.after === undefined)));
        const fallback = missingAfter
            ? 'No post-fix snapshot was saved to verify whether this lorebook entry changed.'
            : 'The lorebook entry was modified after this fix was applied.';
        const msg = safeErrorText(readMem(api), res.error || fallback, readSettings(api), { aboutIds: about });
        const tail = missingAfter ? 'Restore the saved earlier state anyway?' : 'Undo anyway and overwrite the newer edit?';
        const ok = await confirmDialog(`<p>${esc(msg)}</p><p>${tail}</p>`, { okButton: 'Undo anyway', cancelButton: 'Cancel' });
        if (!isAlive() || !ok) return { ok: false, cancelled: true, reason: 'modified-since' };
        res = await api.conflictAction(id, 'undo', { force: true, quiet: true });
        if (!isAlive()) return { ok: false, aborted: true };
    }
    if (res && res.ok) {
        const note = res.reason === 'removed-override' ? 'Removed chat-only override entry.' : 'Restored previous lorebook entry.';
        safeToast('info', note, api, { aboutIds: about, timeOut: 2500 });
    } else if (res && res.ok === false && !res.aborted && res.reason !== 'chat-changed') {
        if (res.reason === 'busy') {
            safeToast('info', res.error || 'Undo is already in progress for this conflict.', api, { aboutIds: about, isError: true });
        } else if (res.reason === 'no-snapshot') {
            safeToast('warning', res.error || 'No saved snapshot is available to restore for this conflict.', api, { aboutIds: about, isError: true });
        } else {
            safeToast('warning', res.error || 'Could not undo this conflict fix.', api, { aboutIds: about, isError: true });
        }
    }
    return res === false ? { ok: false } : (res || { ok: true });
}

export function canonPanel(M, api, { open: forceOpen = false, idSuffix = '' } = {}) {
    const cs = api.canonSettings(); const m = M.mem;
    const red = (v, about = null) => safeText(m, v, { aboutIds: about, includeSecretNames: true });
    const all = Array.isArray(m.conflicts) ? m.conflicts.filter(Boolean) : [];
    const list = all.filter(x => !x.status || x.status === 'open');
    const done = all.filter(x => x.status && x.status !== 'open').slice(-5).reverse();
    const label = Object.assign(Object.create(null), Object.fromEntries(api.CANON_SOURCES));
    const srcName = (x, about) => x.src === 'lore' ? `lorebook “${red(x.book, about)}” · ${red(x.comment || 'entry ' + x.uid, about)}` : x.src === 'card' ? 'character card' : 'DES tracker';
    const books = [...new Set(all.filter(x => x.src === 'lore' && isSafeKey(x.book)).map(x => x.book))];
    const bookMapId = books.length ? `cb${++_bookMapSeq}` : '';
    const bookTokMap = books.length ? new Map() : null;
    const bookRows = books.map((b, bi) => {
        const tok = `${CBOOK_TOK_PREFIX}${bi}`;
        bookTokMap.set(tok, b);
        const bAbout = [...new Set(all.filter(x => x.src === 'lore' && x.book === b).flatMap(x => conflictAbout(m, x)))];
        const o = (cs.books && hasOwn(cs.books, b) && cs.books[b]) || {};
        return `<div class="phx-row" data-cbook="${esc(tok)}"><b>${esc(red(b, bAbout))}</b><label>Fix with <select class="text_pole" data-cbset="mode"><option value="override" ${o.mode !== 'edit' ? 'selected' : ''}>chat-only override entry</option><option value="edit" ${o.mode === 'edit' ? 'selected' : ''}>edit the entry (all chats)</option></select></label>${o.mode === 'edit' ? `<label title="Allow editing entries in this shared lorebook without a confirmation prompt (required for automatic edits)"><input type="checkbox" data-cbset="allowEdit" ${o.allowEdit ? 'checked' : ''}> allow direct edits (all chats)</label>` : ''}<label><input type="checkbox" data-cbset="auto" ${o.auto ? 'checked' : ''}> fix automatically</label></div>`;
    }).join('');
    if (bookTokMap) storeBookMap(bookMapId, bookTokMap);
    return `<details class="phx-watch phx-canon" data-dkey="canon-panel"${bookMapId ? ` data-cbook-map="${esc(bookMapId)}"` : ''} ${forceOpen || list.length ? 'open' : ''}><summary>⚖ Canon &amp; conflicts${list.length ? ` <b>${list.length} to fix</b>` : ''}<small> · Canon block ${cs.block ? 'on' : 'off'}, checks ${cs.check ? 'on' : 'off'}</small></summary>
      <div class="phx-row phx-wctl">
        <label><input type="checkbox" data-cset="block" ${cs.block ? 'checked' : ''}> Canon block for the narrator</label>
        <label>max <input class="text_pole" type="number" min="50" max="1000" step="10" data-cset="tokens" value="${esc(cs.tokens)}" style="width:5em"> tokens</label>
        <label><input type="checkbox" data-cset="check" ${cs.check ? 'checked' : ''}> Look for disagreements after story updates</label>
        <button type="button" class="menu_button" data-cact="scan" title="${esc(estTitle(api, 'canon'))}">🔍 Check this scene</button>${estBadge(api, 'canon')}
      </div>
      <small>The Canon block gives the narrator a short list of current facts about the people in the scene (only what they know) and says these win over older notes. After the watcher changes a fact, Phone Sim checks only the lorebook entries, card and tracker that name the same people and topic. History (Memory Books, “what happened”) is never treated as wrong.</small>
      <h4>Which source wins</h4><ol class="phx-canon-rank">${cs.ranking.map((k, i) => `<li data-ck="${esc(k)}">${esc(hasOwn(label, k) ? label[k] : k)} <span class="phx-mini-btns"><button type="button" class="menu_button phx-mini" data-cact="up" ${i ? '' : 'disabled'}>↑</button><button type="button" class="menu_button phx-mini" data-cact="down" ${i < cs.ranking.length - 1 ? '' : 'disabled'}>↓</button></span></li>`).join('')}</ol>
      ${list.length ? `<h4>Disagreements</h4>${list.map((x, idx) => {
        const about = conflictAbout(m, x);
        const storyWins = x.winner === x.factSrc;
        const exRaw = String(x.excerpt || '');
        const exShown = red(exRaw, about);
        const exShort = exShown === REDACTED_TEXT ? exShown : `${exShown.slice(0, 320)}${exShown.length > 320 ? '…' : ''}`;
        const sn = srcName(x, about);
        return `<div class="phx-witem phx-conflict" data-cid="${esc(x.id)}"><div><b>Now:</b> ${esc(red(x.fact, about))}${x.day ? ` <small>(Day ${esc(x.day)})</small>` : ''}</div>
        <div class="phx-wquote"><b>${esc(sn)}:</b> “${esc(exShort)}”</div>
        ${x.why ? `<small>${esc(red(x.why, about))}</small>` : ''}<div><small>By your ranking, <b>${storyWins ? 'the story' : esc(sn.split(' ·')[0])}</b> wins.</small></div>
        ${storyWins ? `<div class="phx-wquote"><b>Fix:</b> ${esc(red(x.fix, about))}</div>${conflictRewriteHtml(x, api, { dkeyPrefix: 'canon-rw', idPrefix: `phx-cf-rw${idSuffix}-${idx}` })}` : ''}
        <div class="phx-row">${storyWins ? (x.src === 'lore' ? `<button type="button" class="menu_button phx-mini" data-cact="override">＋ Add chat-only override</button>${x.rewrite ? '<button type="button" class="menu_button phx-mini" data-cact="edit">✎ Edit the entry</button>' : ''}` : '') + `<button type="button" class="menu_button phx-mini" data-cact="copy">📋 Copy fix text</button>` : ''}
          <button type="button" class="menu_button phx-mini" data-cact="keep">↩ Keep the older note (undo story update)</button><button type="button" class="menu_button phx-mini" data-cact="dismiss">Dismiss</button></div></div>`; }).join('')}` : '<div class="phx-note">No disagreements to fix.</div>'}
      ${books.length ? `<h4>Per lorebook</h4>${bookRows}` : ''}
      ${done.length ? `<h4>Recently handled</h4>${done.map(x => { const about = conflictAbout(m, x); return `<div class="phx-witem phx-row" data-cid="${esc(x.id)}"><span style="flex:1"><small>${esc(x.status)}</small> ${esc(red(x.fact, about))} <small>vs ${esc(srcName(x, about))}${x.fixedIn ? ` → ${esc(red(x.fixedIn, about))}` : ''}</small></span>${conflictCanUndo(api, x) ? '<button type="button" class="menu_button phx-mini" data-cact="undo">↶ Undo</button>' : ''}</div>`; }).join('')}` : ''}
    </details>`;
}

export async function canonClick(t, M, api) {
    const b = t.closest('[data-cact]'); if (!b || !b.closest('.phx-canon')) return false;
    if (b.disabled) return false;
    const act = b.dataset.cact; const cs = api.canonSettings();
    const alive = makeAlive(api);
    if (act === 'up' || act === 'down') {
        const ck = b.closest('[data-ck]'); if (!ck) return false;
        const k = ck.dataset.ck; const r = cs.ranking.slice(); const i = r.indexOf(k);
        const j = act === 'up' ? i - 1 : i + 1;
        if (i < 0 || j < 0 || j >= r.length) return false;
        [r[i], r[j]] = [r[j], r[i]]; api.setDashboard('canon.ranking', r); return true;
    }
    const card = b.closest('[data-cid]');
    const id = card?.dataset.cid;
    const m0 = (M && M.mem) || readMem(api);
    const about = conflictAbout(m0, findConflict(m0, id));
    b.disabled = true;
    try {
        if (act === 'scan') {
            await api.checkConflicts(null, { quiet: false, manual: true });
            return alive();
        }
        if (!id) return false;
        if (act === 'undo') {
            const res = await runConflictUndo(id, api, { alive, aboutIds: about });
            if (!alive()) return false;
            return !!(res && res.ok !== false && !res.cancelled && !res.aborted);
        }
        const res = act === 'edit'
            ? (() => {
                const rewrite = readConflictRewrite(card);
                return rewrite !== undefined
                    ? api.conflictAction(id, 'edit', { rewrite })
                    : api.conflictAction(id, 'edit');
            })()
            : api.conflictAction(id, act);
        const out = await res;
        if (!alive()) return false;
        if (out === false || (out && out.ok === false)) {
            if (out && !out.aborted && !out.cancelled && out.error) {
                safeToast(out.reason === 'busy' ? 'info' : 'warning', out.error, api, { aboutIds: about, isError: true });
            }
            return false;
        }
        return true;
    } catch (err) {
        if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about });
        return false;
    } finally {
        b.disabled = false;
    }
}

/** Restore `[data-cset="tokens"]` on `focusout` when blank or `validity.badInput`. */
export function canonFocusOut(t, api) {
    if (!t || !t.dataset || t.dataset.cset !== 'tokens' || !isBadNum(t)) return false;
    t.value = String(api.canonSettings().tokens ?? 250);
    return true;
}

export function canonChange(t, api) {
    if (!t || !t.dataset) return false;
    if (t.dataset.cset) {
        const k = t.dataset.cset;
        if (CSET_BOOL.has(k)) {
            api.setDashboard('canon.' + k, !!t.checked);
            return true;
        }
        if (CSET_NUM.has(k)) {
            if (isBadNum(t)) { t.value = String(api.canonSettings().tokens ?? 250); return false; }
            api.setDashboard('canon.' + k, Math.max(50, Math.min(1000, Number(t.value))));
            return true;
        }
        return false;
    }
    if (t.dataset.cbset) {
        const field = t.dataset.cbset;
        let val;
        if (field === 'mode') {
            if (!CBSET_MODES.has(t.value)) return false;
            val = t.value;
        } else if (CBSET_BOOL.has(field)) {
            val = !!t.checked;
        } else {
            return false;
        }
        const book = resolveCanonBook(t);
        if (!isSafeKey(book)) return false;
        const cs = api.canonSettings();
        const books = Object.assign({}, cs.books);
        const prev = hasOwn(books, book) && books[book] ? books[book] : {};
        books[book] = Object.assign({}, prev, { [field]: val });
        api.setDashboard('canon.books', books);
        return true;
    }
    return false;
}

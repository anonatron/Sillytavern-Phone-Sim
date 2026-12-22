/** 📝 Story updates (v4.23): what the continuity watcher changed or wants to change, plus relationship history. */
import { esc } from './engine.js';
import { describe, watchState } from './watcher.js';
import { estBadge, estTitle } from './ui-budget.js';

const ctx = () => SillyTavern.getContext();

export function watcherPanel(M, api, { open: forceOpen = false } = {}) {
    const m = M.mem; const s = api.S(); const ws = s.watcher || {}; const w = watchState(m);
    const nameOf = id => { try { return api.E().charById(id).name; } catch (e) { return ''; } }; const pend = w.pending; const flags = w.flags || []; const recent = w.log.slice(-8).reverse();
    const open = forceOpen || pend.length || (w.flags || []).length ? 'open' : '';
    const q = x => x.quote ? `<div class="phx-wquote">“${esc(x.quote)}”${Number.isFinite(x.mesId) ? ` <small>#${x.mesId}</small>` : ''}</div>` : '';
    const tag = x => `<span class="phx-wcert is-${esc(x.certainty || 'implied')}">${esc(x.certainty || 'implied')}</span>`;
    return `<details class="phx-watch" data-dkey="watcher-panel" ${open}><summary>📝 Story updates${pend.length ? ` <b>${pend.length} to review</b>` : ''}${flags.length ? ` <b class="phx-wflagc">⚠ ${flags.length}</b>` : ''}<small> · ${ws.mode === 'off' ? 'off' : `${ws.mode === 'ask' ? 'asks first' : 'auto with undo'}, every ${ws.every || 5} replies`}</small></summary>
      <div class="phx-row phx-wctl">
        <label>Mode <select class="text_pole" data-wset="mode">${[['auto', 'Auto with undo (implied changes ask)'], ['ask', 'Ask about every change'], ['off', 'Off']].map(([v, l]) => `<option value="${v}" ${(ws.mode || 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Every <input class="text_pole" type="number" min="1" max="50" data-wset="every" value="${esc(ws.every || 5)}" style="width:5em"> replies</label>
        <button class="menu_button" data-wact="run" title="${esc(estTitle(api, 'watcher'))}">🔍 Check now</button>${estBadge(api, 'watcher')}
      </div>
      <small>Reads new story replies and updates relationships, numbers, saved names, profile details and networks. Changes the story states or shows are applied (undo below); implied ones and anything you set by hand wait here. Swiping, editing or deleting a message undoes what it caused.</small>
      ${pend.length ? `<h4>To review</h4>${pend.map(p => `<div class="phx-witem" data-wid="${esc(p.id)}"><div>${tag(p)} ${esc(describe(M, p, nameOf))}${p.why ? ` <small>(${esc(p.why)})</small>` : ''}</div>${q(p)}
        <div class="phx-row"><button class="menu_button phx-mini" data-wact="accept">✓ Apply</button>${!['num', 'network', 'feel', 'thread', 'met'].includes(p.kind) ? '<button class="menu_button phx-mini" data-wact="edit">✎ Edit, then apply</button>' : ''}<button class="menu_button phx-mini" data-wact="dismiss">✕ Dismiss</button></div></div>`).join('')}
        ${pend.length > 1 ? '<button class="menu_button phx-mini" data-wact="dismissall">Dismiss all</button>' : ''}` : ''}
      ${flags.length ? `<h4>⚠ Possible continuity slips <small>(shown to you, never fixed for you)</small></h4>${flags.slice().reverse().map(f => `<div class="phx-witem phx-wflag" data-wid="${esc(f.id)}"><div>${esc(f.value)}</div>${q(f)}<div class="phx-row"><button class="menu_button phx-mini" data-wact="dismissflag">✓ Noted</button></div></div>`).join('')}${flags.length > 1 ? '<button class="menu_button phx-mini" data-wact="clearflags">Clear all</button>' : ''}` : ''}
      ${recent.length ? `<h4>Recent changes</h4>${recent.map(e => `<div class="phx-witem" data-wid="${esc(e.id)}"><div>${e.how === 'you' ? '<span class="phx-wcert">you</span>' : tag(e)} ${esc(describe(M, e, nameOf))}</div>${q(e)}<div class="phx-row"><button class="menu_button phx-mini" data-wact="undo">↶ Undo</button></div></div>`).join('')}` : (pend.length ? '' : '<p><small>Nothing yet.</small></p>')}
    </details>`;
}

/** Relationship history for one profile (shown under People). */
export function relHistorySection(c, M, api) {
    const h = c.relHistory || {}; const ids = Object.keys(h).filter(k => (h[k] || []).length); if (!ids.length) return '';
    const nm = id => { try { return api.E().charById(id).name || id; } catch (e) { return id; } };
    return `<details class="phx-relhist" data-dkey="rel-history:${esc(c.id || '')}"><summary>📜 Relationship history (${ids.length})</summary>${ids.map(id => `<div><b>${esc(c.name || c.id)} → ${esc(nm(id))}</b><ul>${h[id].slice(-8).map(x => `<li>${x.prev ? `${esc(x.prev)} → ` : ''}<b>${esc(x.type)}</b>${x.day ? ` · Day ${esc(x.day)}` : ''}${x.quote ? ` · <i>“${esc(x.quote)}”</i>` : ''}</li>`).join('')}</ul></div>`).join('')}</details>`;
}

/** Returns true when it handled the click (caller redraws). */
export async function watcherClick(t, M, api) {
    const b = t.closest('[data-wact]'); if (!b) return false;
    const act = b.dataset.wact; const id = b.closest('[data-wid]')?.dataset.wid;
    if (act === 'run') { await api.runWatcher({ manual: true }); return true; }
    if (act === 'dismissall' || act === 'clearflags') return api.watcherAction(act);
    if (act === 'edit') {
        const p = watchState(M.mem).pending.find(x => x.id === id); if (!p) return false;
        const label = p.kind === 'rel' ? 'Relationship type (what the first person is to the second):' : p.kind === 'nick' ? 'Saved as:' : p.kind === 'person' ? 'Name:' : 'New value:';
        const v = await ctx().callGenericPopup(label, ctx().POPUP_TYPE.INPUT, String(p.value || ''), { rows: p.kind === 'detail' && p.field !== 'aliases' && p.field !== 'emoji' ? 4 : 1 });
        if (v == null || !String(v).trim()) return false;
        const ok = api.watcherAction('accept', id, { value: p.kind === 'rel' ? String(v).trim().toLowerCase() : String(v).trim() });
        if (ok) toastr.success('Applied.', 'Phone Sim', { timeOut: 1500 }); return true;
    }
    if (!id) return false;
    const ok = api.watcherAction(act, id);
    if (!ok && act === 'accept') toastr.info('That change is already in place.', 'Phone Sim', { timeOut: 2000 });
    return true;
}
export function watcherChange(t, api) {
    const k = t.dataset.wset; if (!k) return false;
    if (k === 'every' && String(t.value || '').trim() === '') return true;
    api.setDashboard('watcher.' + k, k === 'every' ? Math.max(1, Math.min(50, Number(t.value) || 5)) : t.value); return true;
}

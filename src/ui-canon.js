/** ⚖ Canon & conflicts (v4.28): source ranking, the optional Canon block, and conflict cards with fixes. */
import { esc } from './engine.js';
import { estBadge, estTitle } from './ui-budget.js';

export function canonPanel(M, api, { open: forceOpen = false } = {}) {
    const cs = api.canonSettings(); const m = M.mem; const list = (m.conflicts || []).filter(x => x && (!x.status || x.status === 'open'));
    const done = (m.conflicts || []).filter(x => x && x.status && x.status !== 'open').slice(-5).reverse();
    const label = Object.fromEntries(api.CANON_SOURCES);
    const srcName = x => x.src === 'lore' ? `lorebook “${x.book}” · ${x.comment || 'entry ' + x.uid}` : x.src === 'card' ? 'character card' : 'DES tracker';
    const books = [...new Set((m.conflicts || []).filter(x => x && x.src === 'lore').map(x => x.book))];
    return `<details class="phx-watch phx-canon" data-dkey="canon-panel" ${forceOpen || list.length ? 'open' : ''}><summary>⚖ Canon &amp; conflicts${list.length ? ` <b>${list.length} to fix</b>` : ''}<small> · Canon block ${cs.block ? 'on' : 'off'}, checks ${cs.check ? 'on' : 'off'}</small></summary>
      <div class="phx-row phx-wctl">
        <label><input type="checkbox" data-cset="block" ${cs.block ? 'checked' : ''}> Canon block for the narrator</label>
        <label>max <input class="text_pole" type="number" min="50" max="1000" step="10" data-cset="tokens" value="${esc(cs.tokens)}" style="width:5em"> tokens</label>
        <label><input type="checkbox" data-cset="check" ${cs.check ? 'checked' : ''}> Look for disagreements after story updates</label>
        <button class="menu_button" data-cact="scan" title="${esc(estTitle(api, 'canon'))}">🔍 Check this scene</button>${estBadge(api, 'canon')}
      </div>
      <small>The Canon block gives the narrator a short list of current facts about the people in the scene (only what they know) and says these win over older notes. After the watcher changes a fact, Phone Sim checks only the lorebook entries, card and tracker that name the same people and topic. History (Memory Books, “what happened”) is never treated as wrong.</small>
      <h4>Which source wins</h4><ol class="phx-canon-rank">${cs.ranking.map((k, i) => `<li data-ck="${esc(k)}">${esc(label[k] || k)} <span class="phx-mini-btns"><button class="menu_button phx-mini" data-cact="up" ${i ? '' : 'disabled'}>↑</button><button class="menu_button phx-mini" data-cact="down" ${i < cs.ranking.length - 1 ? '' : 'disabled'}>↓</button></span></li>`).join('')}</ol>
      ${list.length ? `<h4>Disagreements</h4>${list.map(x => {
        const storyWins = x.winner === x.factSrc;
        return `<div class="phx-witem phx-conflict" data-cid="${esc(x.id)}"><div><b>Now:</b> ${esc(x.fact)}${x.day ? ` <small>(Day ${esc(x.day)})</small>` : ''}</div>
        <div class="phx-wquote"><b>${esc(srcName(x))}:</b> “${esc(String(x.excerpt || '').slice(0, 320))}${String(x.excerpt || '').length > 320 ? '…' : ''}”</div>
        ${x.why ? `<small>${esc(x.why)}</small>` : ''}<div><small>By your ranking, <b>${storyWins ? 'the story' : esc(srcName(x).split(' ·')[0])}</b> wins.</small></div>
        ${storyWins ? `<div class="phx-wquote"><b>Fix:</b> ${esc(x.fix)}</div>${x.src === 'lore' && x.rewrite ? `<details data-dkey="canon-rw-${esc(x.id)}"><summary><small>Preview entry rewrite (${x.excerptFull ? 'full entry' : 'replaces matched passage only'})</small></summary><div class="phx-wquote">${esc(x.rewrite)}</div></details>` : ''}` : ''}
        <div class="phx-row">${storyWins ? (x.src === 'lore' ? `<button class="menu_button phx-mini" data-cact="override">＋ Add chat-only override</button>${x.rewrite ? '<button class="menu_button phx-mini" data-cact="edit">✎ Edit the entry</button>' : ''}` : '') + `<button class="menu_button phx-mini" data-cact="copy">📋 Copy fix text</button>` : ''}
          <button class="menu_button phx-mini" data-cact="keep">↩ Keep the older note (undo story update)</button><button class="menu_button phx-mini" data-cact="dismiss">Dismiss</button></div></div>`; }).join('')}` : '<div class="phx-note">No disagreements to fix.</div>'}
      ${books.length ? `<h4>Per lorebook</h4>${books.map(b => { const o = cs.books[b] || {}; return `<div class="phx-row" data-cbook="${esc(b)}"><b>${esc(b)}</b><label>Fix with <select class="text_pole" data-cbset="mode"><option value="override" ${o.mode !== 'edit' ? 'selected' : ''}>chat-only override entry</option><option value="edit" ${o.mode === 'edit' ? 'selected' : ''}>edit the entry (all chats)</option></select></label>${o.mode === 'edit' ? `<label title="Allow editing entries in this shared lorebook without a confirmation prompt (required for automatic edits)"><input type="checkbox" data-cbset="allowEdit" ${o.allowEdit ? 'checked' : ''}> allow direct edits (all chats)</label>` : ''}<label><input type="checkbox" data-cbset="auto" ${o.auto ? 'checked' : ''}> fix automatically</label></div>`; }).join('')}` : ''}
      ${done.length ? `<h4>Recently handled</h4>${done.map(x => `<div class="phx-witem"><small>${esc(x.status)}</small> ${esc(x.fact)} <small>vs ${esc(srcName(x))}${x.fixedIn ? ` → ${esc(x.fixedIn)}` : ''}</small></div>`).join('')}` : ''}
    </details>`;
}
export async function canonClick(t, M, api) {
    const b = t.closest('[data-cact]'); if (!b || !b.closest('.phx-canon')) return false;
    const act = b.dataset.cact; const cs = api.canonSettings();
    if (act === 'scan') { await api.checkConflicts(null, { quiet: false, manual: true }); return true; }
    if (act === 'up' || act === 'down') { const k = b.closest('[data-ck]').dataset.ck; const r = cs.ranking.slice(); const i = r.indexOf(k); const j = act === 'up' ? i - 1 : i + 1; if (j < 0 || j >= r.length) return false; [r[i], r[j]] = [r[j], r[i]]; api.setDashboard('canon.ranking', r); return true; }
    const id = b.closest('[data-cid]')?.dataset.cid; if (!id) return false;
    await api.conflictAction(id, act); return true;
}
export function canonChange(t, api) {
    if (t.dataset.cset) { const k = t.dataset.cset; if (t.type !== 'checkbox' && String(t.value || '').trim() === '') return true; api.setDashboard('canon.' + k, t.type === 'checkbox' ? t.checked : Math.max(50, Math.min(1000, Number(t.value) || 250))); return true; }
    if (t.dataset.cbset) { const book = t.closest('[data-cbook]').dataset.cbook; const cs = api.canonSettings(); const books = Object.assign({}, cs.books); books[book] = Object.assign({}, books[book] || {}, { [t.dataset.cbset]: t.type === 'checkbox' ? t.checked : t.value }); api.setDashboard('canon.books', books); return true; }
    return false;
}

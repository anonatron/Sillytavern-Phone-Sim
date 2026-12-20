// Manager tabs for Quests and the Lorebook automation (settings per source/character + the Lore inbox).
import { esc } from './engine.js';
import { SEED_KINDS, OBVIOUSNESS } from './quests.js';
import { triggersBlock, bindTriggers, triggerOptions } from './ui-triggers.js';
import { LORE_SOURCES, STRATEGIES, POSITIONS, LOGICS, RECURSION } from './lore.js';
import { estBadge } from './ui-budget.js';

const ctx = () => SillyTavern.getContext();
const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;

/* ------------------------------------------------------------------ Quests */
export function renderQuestsTab(host, api, ui) {
    const M = api.state.memory; const m = M.mem;
    let sel = ui.questSel || (m.quests[0] && m.quests[0].id) || null;
    const cur = () => m.quests.find(x => x.id === sel);
    const draw = () => {
        const q = cur();
        host.innerHTML = `<div class="phx-cast"><div class="phx-cast-list">
        <button class="menu_button" data-q="new">＋ New quest</button>
        ${m.quests.map(x => `<div class="phx-cast-item ${x.id === sel ? 'is-on' : ''}" data-qsel="${esc(x.id)}"><span class="phx-gico">🧩</span><span>${esc(x.name)}<small>${x.enabled ? 'stage ' + (x.stage + 1) + '/' + x.stages.length : 'off'} · ${x.journal.length} clue${x.journal.length === 1 ? '' : 's'}</small></span></div>`).join('') || '<small>No quests yet.</small>'}
        <small>Quests plant rare, subtle clues in ordinary phone content (ads, spam, trending tags, news blurbs, search history, offhand jokes) for you to spot as the reader. They never reveal anything, never give characters knowledge, and never move the plot on their own.</small>
      </div><div class="phx-cast-edit">${q ? `
        <div class="phx-row"><label style="flex:1">Name <input class="text_pole" data-qf="name" value="${esc(q.name)}"></label><label class="checkbox_label"><input type="checkbox" data-qf="enabled" ${q.enabled ? 'checked' : ''}> On</label></div>
        <label>Hidden premise <small>(what is really going on. Never sent with phone content and never to the narrator; only used if you ask the AI to draft stage briefs.)</small><textarea class="text_pole" rows="3" data-qf="premise">${esc(q.premise)}</textarea></label>
        <div class="phx-row"><button class="menu_button" data-q="draft">✨ Draft stages from the premise</button>${estBadge(api, 'quests')}</div>
        <h4>Stages <small>(the current one is highlighted; only its brief is ever sent)</small></h4>
        ${q.stages.map((st, i) => `<div class="phx-wsec ${i === q.stage ? 'is-cur' : ''}">
          <div class="phx-row"><b>${i + 1}.</b><input class="text_pole" data-qs="${i}" data-k="name" value="${esc(st.name)}" placeholder="Stage name" style="flex:1">${i === q.stage ? '<small>current</small>' : `<button class="menu_button phx-mini" data-q="goto" data-i="${i}">Make current</button>`}<button class="menu_button phx-mini" data-q="delstage" data-i="${i}">✕</button></div>
          <label>Seed brief <small>(vague hint, never the answer)</small><textarea class="text_pole" rows="2" data-qs="${i}" data-k="brief">${esc(st.brief)}</textarea></label>
          <div class="phx-grid2"><label>How obvious <select class="text_pole" data-qs="${i}" data-k="obviousness">${OBVIOUSNESS.map(([v, l]) => opt(v, st.obviousness, l)).join('')}</select></label>
          <label>At most one clue every N turns <input class="text_pole" type="number" min="1" max="100" data-qs="${i}" data-k="every" value="${esc(st.every)}"></label>
          <label>Advances when the story says <small>(comma; or move it yourself)</small><input class="text_pole" data-qs="${i}" data-k="advance" value="${esc(st.advance)}"></label></div>
          ${i < q.stages.length - 1 ? `<details class="phx-sec" ${(st.triggers || []).length ? 'open' : ''}><summary><small>⏰ …or advances when these triggers hold (${(st.triggers || []).length})</small></summary>${triggersBlock('qs:' + q.id + ':' + i, st, triggerOptions(api))}</details>` : ''}</div>`).join('')}
        <div class="phx-row"><button class="menu_button" data-q="addstage">＋ Add stage</button><button class="menu_button" data-q="advance">⏭ Advance to the next stage</button></div>
        <h4>Where clues may appear</h4>
        <div class="phx-chipsrow">${SEED_KINDS.map(([v, l]) => `<label class="checkbox_label"><input type="checkbox" data-qseed="${v}" ${q.seeds.includes(v) ? 'checked' : ''}>${esc(l)}</label>`).join('')}</div>
        <div class="phx-grid2"><label>Minimum turns between clues <input class="text_pole" type="number" min="1" max="100" data-qf="pace" value="${esc(q.pace)}"></label>
        <label>Max clues per story day (0 = no cap) <input class="text_pole" type="number" min="0" max="10" data-qf="perDay" value="${esc(q.perDay)}"></label></div>
        <label class="checkbox_label"><input type="checkbox" data-qf="narratorHint" ${q.narratorHint ? 'checked' : ''}> Also let the narrator slip in one faint background detail per stage</label>
        <h4>Clue journal <label class="checkbox_label" style="display:inline-flex"><input type="checkbox" data-qf="journalHidden" ${q.journalHidden ? 'checked' : ''}> hide (no spoilers)</label></h4>
        ${q.journalHidden ? '<small>Hidden.</small>' : (q.journal.slice().reverse().map(j => `<div class="phx-evlog"><small>turn ${j.turn} · stage ${j.stage + 1} · ${esc(j.where)}</small><br>${esc(j.text)}</div>`).join('') || '<small>No clues planted yet.</small>')}
        <div class="phx-row"><button class="menu_button" data-q="lore">📚 Send stage briefs to the Quests lorebook</button>${estBadge(api, 'lore')}<button class="menu_button phx-red" data-q="del">Delete quest</button></div>
      ` : '<small>Make a quest: a long-term plot hook the phones will hint at.</small>'}</div></div>`;
    };
    host.onclick = async e => {
        const si = e.target.closest('[data-qsel]'); if (si) { sel = ui.questSel = si.dataset.qsel; draw(); return; }
        const b = e.target.closest('[data-q]'); if (!b) return; const a = b.dataset.q; const q = cur();
        if (a === 'new') { const n = api.newQuest({ stageTurn: m.turn || 0 }); m.quests.push(n); sel = ui.questSel = n.id; M.save(); draw(); return; }
        if (!q) return;
        if (a === 'draft') { if (!q.premise.trim()) { toastr.info('Write the premise first.', 'Phone Sim'); return; } const t = toastr.info('Drafting stages…', 'Phone Sim', { timeOut: 0 }); try { const st = await api.draftQuestStages(q); if (st.length) { q.stages = st; q.stage = 0; q.stageTurn = m.turn || 0; M.save(); draw(); } } catch (err) { toastr.error(String(err.message || err)); } finally { toastr.clear(t); } }
        if (a === 'addstage') { q.stages.push({ name: '', brief: '', every: 8, obviousness: 'faint', advance: '' }); M.save(); draw(); }
        if (a === 'delstage' && q.stages.length > 1) { q.stages.splice(+b.dataset.i, 1); q.stage = Math.min(q.stage, q.stages.length - 1); M.save(); draw(); }
        if (a === 'goto') { q.stage = +b.dataset.i; q.stageTurn = m.turn || 0; M.save(); draw(); }
        if (a === 'advance') { if (q.stage < q.stages.length - 1) { q.stage++; q.stageTurn = m.turn || 0; M.save(); draw(); } else toastr.info('Already at the last stage.', 'Phone Sim'); }
        if (a === 'lore') { const facts = q.stages.slice(0, (Number(q.stage) || 0) + 1).map((st, i) => `Stage ${i + 1}${i === q.stage ? ' (current)' : ''}: background texture — ${st.brief}`).join('\n'); await api.draftLore('quests', facts, { knowers: ['narrator'], ref: q.id, force: true, manual: true }); }
        if (a === 'del') { if (await ctx().callGenericPopup(`Delete the quest "${esc(q.name)}"?`, ctx().POPUP_TYPE.CONFIRM)) { m.quests = m.quests.filter(x => x.id !== q.id); sel = ui.questSel = m.quests[0] ? m.quests[0].id : null; M.save(); draw(); } }
    };
    host.onchange = e => {
        const t = e.target; const q = cur(); if (!q) return;
        const val = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
        if (t.dataset.qf) { q[t.dataset.qf] = val; if (['enabled', 'journalHidden', 'name'].includes(t.dataset.qf)) { M.save(); draw(); return; } }
        if (t.dataset.qs !== undefined) q.stages[+t.dataset.qs][t.dataset.k] = val;
        if (t.dataset.qseed) q.seeds = t.checked ? [...new Set([...q.seeds, t.dataset.qseed])] : q.seeds.filter(x => x !== t.dataset.qseed);
        M.save();
    };
    bindTriggers(host, key => { const [, qid, i] = key.split(':'); const q = m.quests.find(x => x.id === qid); return { holder: q && q.stages[+i], save: () => M.save(), redraw: draw }; });
    draw();
}

/* ------------------------------------------------------------------ Lorebooks */
export function renderLoreTab(host, api, ui) {
    const M = api.state.memory; const m = M.mem; const s = api.S(); const e = api.E();
    let src = ui.loreSrc || 'world';
    const draw = () => {
        const isChar = src.startsWith('char:'); const cid = isChar ? src.slice(5) : null;
        const cfg = isChar ? Object.assign({ on: '', book: '', autoApprove: '', strategy: 'inherit', position: 'inherit', depth: '', order: '', recursion: 'inherit', sticky: '', cooldown: '', delay: '', probability: '', scanDepth: '', wholeWords: 'inherit', caseSensitive: 'inherit', secondary: 'inherit', logic: 'inherit' }, (m.cast[cid] && m.cast[cid].lore) || {}) : s.lore.sources[src];
        const inh = isChar ? [['inherit', 'Same as 👤 Characters']] : [];
        const sel = (k, list) => `<select class="text_pole" data-lc="${k}">${[...inh, ...list].map(([v, l]) => opt(v, cfg[k], l)).join('')}</select>`;
        const tri = k => sel(k, [['auto', 'Auto'], ['yes', 'Yes'], ['no', 'No']]);
        const numIn = (k, ph) => `<input class="text_pole" type="number" data-lc="${k}" value="${esc(cfg[k])}" placeholder="${esc(ph || 'auto')}">`;
        const inbox = m.loreInbox || [];
        host.innerHTML = `<small>Confirmed phone facts can be written into SillyTavern lorebooks so the narrator keeps them even outside the phone. Each source writes to its own book, and a <b>knowledge gate</b> hides an entry unless someone who knows it is the POV or in the scene. Settings left on <b>Auto</b> are chosen by the AI for that kind of lore.</small>
      <label class="checkbox_label"><input type="checkbox" data-lg="gate" ${s.lore.gate ? 'checked' : ''}> Knowledge gate (recommended)</label>
      <div class="phx-row"><label>Source <select class="text_pole" data-lsrc>${LORE_SOURCES.map(([v, l]) => opt(v, src, l)).join('')}<optgroup label="Per character">${Object.keys(m.cast).filter(id => !e.SYSTEM_IDS.has(id)).map(id => opt('char:' + id, src, '👤 ' + e.charById(id).name)).join('')}</optgroup></select></label></div>
      <div class="phx-wsec">
        <div class="phx-grid2">
          <label class="checkbox_label"><input type="checkbox" data-lc="on" ${cfg.on === true ? 'checked' : ''}> Write lore for ${isChar ? esc(e.charById(cid).name) : 'this source'}${isChar ? ' (or when 👤 Characters is on)' : ''}</label>
          <label class="checkbox_label"><input type="checkbox" data-lc="autoApprove" ${cfg.autoApprove === true ? 'checked' : ''}> Auto-approve (skip the inbox)</label>
          <label>Book <input class="text_pole" data-lc="book" value="${esc(cfg.book)}" placeholder="${esc(api.loreBookFor(isChar ? 'characters' : src, cid))}"></label>
          <label>Strategy ${sel('strategy', STRATEGIES)}</label>
          <label>Position ${sel('position', POSITIONS)}</label>
          <label>Depth ${numIn('depth')}</label>
          <label>Order ${numIn('order')}</label>
          <label>Recursion ${sel('recursion', RECURSION)}</label>
          <label>Sticky ${numIn('sticky')}</label><label>Cooldown ${numIn('cooldown')}</label><label>Delay ${numIn('delay')}</label>
          <label>Probability % ${numIn('probability')}</label><label>Scan depth ${numIn('scanDepth')}</label>
          <label>Whole words ${tri('wholeWords')}</label><label>Case-sensitive ${tri('caseSensitive')}</label>
          <label>Secondary keywords ${isChar ? sel('secondary', [['true', 'On'], ['false', 'Off']]) : `<select class="text_pole" data-lc="secondary">${opt('false', String(cfg.secondary), 'Off')}${opt('true', String(cfg.secondary), 'On')}</select>`}</label>
          <label>Secondary logic ${sel('logic', LOGICS)}</label>
        </div>
        <div class="phx-row">${src === 'world' ? '<button class="menu_button" data-lo="world">📚 Draft entries from the World sheet</button>' : ''}${isChar ? `<button class="menu_button" data-lo="char">📚 Draft entries for ${esc(e.charById(cid).name)}</button>` : ''}</div>
        ${src === 'events' ? '<small>Fired public events are drafted automatically when this is on. Private events go to the character book of the first person who knows.</small>' : ''}${src === 'quests' ? '<small>Off unless you send stage briefs from a quest. Only the vague briefs are written, never the premise.</small>' : ''}
      </div>
      <h4>Lore inbox ${inbox.length ? `(${inbox.length})` : ''}</h4>
      ${inbox.map(it => `<div class="phx-wsec" data-li="${esc(it.id)}">
        <div class="phx-row"><b>${esc(it.entry.comment.replace('[PhoneSim] ', ''))}</b><small>→ ${esc(it.book)} · ${it.knowers.includes('public') ? 'public' : 'known to ' + esc(it.knowers.map(k => k === 'narrator' ? 'narrator only' : e.charById(k).name).join(', '))}</small></div>
        <textarea class="text_pole" rows="3" data-le="content">${esc(it.entry.content)}</textarea>
        <div class="phx-grid2"><label>Keywords <input class="text_pole" data-le="key" value="${esc(it.entry.key.join(', '))}"></label>
        <label>Secondary <input class="text_pole" data-le="keysecondary" value="${esc(it.entry.keysecondary.join(', '))}" placeholder="(none)"></label></div>
        <small>${esc([it.entry.constant ? 'constant' : it.entry.vectorized ? 'vector' : 'keyword', 'pos ' + it.entry.position + (it.entry.position === 4 ? ' @' + it.entry.depth : ''), 'order ' + it.entry.order, it.entry.selective ? ['AND ANY', 'NOT ALL', 'NOT ANY', 'AND ALL'][it.entry.selectiveLogic] : '', it.entry.preventRecursion ? 'no recursion' : '', it.entry.sticky ? 'sticky ' + it.entry.sticky : '', it.entry.probability !== 100 ? it.entry.probability + '%' : ''].filter(Boolean).join(' · '))}</small>
        <div class="phx-row"><button class="menu_button" data-lo="approve">✔ Approve & write</button><button class="menu_button" data-lo="reject">✕ Reject</button></div></div>`).join('') || '<small>Nothing waiting.</small>'}
      ${Object.keys(m.loreMap || {}).length ? `<details><summary>Written by Phone Sim (${Object.keys(m.loreMap).length})</summary><pre class="phx-pre">${esc(Object.entries(m.loreMap).map(([k, v]) => `${k}  [${(v.knowers || []).join(', ')}]`).join('\n'))}</pre></details>` : ''}`;
    };
    host.onchange = e2 => {
        const t = e2.target;
        if (t.dataset.lsrc !== undefined) { src = ui.loreSrc = t.value; draw(); return; }
        if (t.dataset.lg) { s.lore.gate = t.checked; api.saveSettings(); return; }
        if (t.dataset.lc) {
            const isChar = src.startsWith('char:'); const k = t.dataset.lc;
            let v = t.type === 'checkbox' ? t.checked : t.value;
            if (k === 'secondary' && (v === 'true' || v === 'false')) v = v === 'true';
            if (isChar) { const c = m.cast[src.slice(5)]; if (!c) return; c.lore = c.lore || {}; c.lore[k] = v; M.save(); }
            else { s.lore.sources[src][k] = v; api.saveSettings(); }
            return;
        }
        const li = t.closest('[data-li]');
        if (li && t.dataset.le) { const it = m.loreInbox.find(x => x.id === li.dataset.li); if (!it) return; const k = t.dataset.le; it.entry[k] = k === 'content' ? t.value : t.value.split(',').map(x => x.trim()).filter(Boolean); if (k === 'keysecondary') it.entry.selective = it.entry.keysecondary.length > 0; M.save(); }
    };
    host.onclick = async e2 => {
        const b = e2.target.closest('[data-lo]'); if (!b) return; const a = b.dataset.lo;
        if (a === 'world') { await api.draftLore('world', api.worldLoreFacts(), { knowers: ['public'], ref: 'world', force: true, manual: true }); draw(); }
        if (a === 'char') { const id = src.slice(5); await api.draftLore('characters', api.charLoreFacts(id), { charId: id, knowers: [id], ref: 'char:' + id, force: true, manual: true }); draw(); }
        const li = b.closest('[data-li]'); const it = li && m.loreInbox.find(x => x.id === li.dataset.li);
        if (a === 'approve' && it) { try { await api.writeLore(it); toastr.success(`Written to ${it.book}.`, 'Phone Sim'); } catch (err) { toastr.error(String(err.message || err), 'Phone Sim'); } draw(); }
        if (a === 'reject' && it) { m.loreInbox = m.loreInbox.filter(x => x.id !== it.id); M.save(); draw(); }
    };
    draw();
}

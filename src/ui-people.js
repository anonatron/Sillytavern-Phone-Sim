// People & contacts editor (v4.18): one row per person in a character's life, picked from the cast, with a
// relationship type, a "has their number" switch and the name they are saved as. The old id = value text
// boxes stay behind "Advanced: edit as text".
import { esc, slug } from './engine.js';
import { relTypes, peopleRows, setPeopleRows, hasNumber, REL_NO_NUMBER, REL_REVERSE, kindOf } from './profiles.js';
import { hiddenMysteryIds } from './ui-studio.js';
import { openAiPropose, safeToast } from './ui-propose.js';

const ctx = () => SillyTavern.getContext();
const blanks = Object.create(null); // unsaved empty rows per character
const pendingGrp = Object.create(null); // v4.36: a group chat picked in a row, waiting for "add each member"
const groupMembers = (api, name, selfId) => { const g = (api.E().GROUPS || []).find(x => String(x.name).toLowerCase() === String(name).toLowerCase()); return g ? [...new Set(g.real || [...(g.set || [])])].filter(id => id && id !== selfId) : []; };
const KIND_GROUPS = [['character', 'Characters'], ['npc', 'NPCs'], ['entity', 'Entities'], ['mystery', 'Mysteries']];

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const KV_KEYS = new Set(['rel', 'nick', 'num']);
const makeAlive = (M, api) => {
    const m0 = M && M.mem;
    const ep = api && api.state ? api.state.chatEpoch : undefined;
    return () => (M && M.mem) === m0 && (api && api.state ? api.state.chatEpoch : undefined) === ep;
};
const kvToText = o => Object.entries(o || {}).map(([k, v]) => `${k} = ${v}`).join('\n');
const textToKv = t => Object.fromEntries(String(t || '').split('\n').map(l => l.split('=')).filter(p => p.length >= 2 && p[0].trim()).map(p => [slug(p[0]), p.slice(1).join('=').trim()]).filter(([k]) => k && !BAD_KEYS.has(k)));

function personOptions(m, api, selfId, cur, taken) {
    const e = api.E(); const ids = Object.keys(m.cast).filter(id => id !== selfId);
    const groups = KIND_GROUPS.map(([k, l]) => {
        const list = ids.filter(id => kindOf(m.cast[id]) === k && (id === cur || !taken.has(id))).sort((a, b) => e.charById(a).name.localeCompare(e.charById(b).name));
        return list.length ? `<optgroup label="${l}">${list.map(id => `<option value="${esc(id)}" ${id === cur ? 'selected' : ''}>${esc(e.charById(id).name)}</option>`).join('')}</optgroup>` : '';
    }).join('');
    const nets = (m.networks || []).filter(n => cur === 'net:' + n.id || !taken.has('net:' + n.id));
    const netGroup = nets.length ? `<optgroup label="Networks (everyone in it)">${nets.map(n => { const k = Object.values(m.cast).filter(x => x.id !== selfId && x.networks && x.networks[n.id]).length; return `<option value="net:${esc(n.id)}" ${cur === 'net:' + n.id ? 'selected' : ''}>🕸 ${esc(n.name)} (${k})</option>`; }).join('')}</optgroup>` : '';
    const grps = (e.GROUPS || []).filter(g => groupMembers(api, g.name, selfId).length);
    const grpGroup = grps.length ? `<optgroup label="Group chats (add each member)">${grps.map(g => `<option value="grp:${esc(g.name)}" ${cur === 'grp:' + g.name ? 'selected' : ''}>👥 ${esc(g.name)} (${groupMembers(api, g.name, selfId).length})</option>`).join('')}</optgroup>` : '';
    const missing = cur && cur !== '__new' && !String(cur).startsWith('net:') && !String(cur).startsWith('grp:') && !Object.prototype.hasOwnProperty.call(m.cast, cur)
        ? `<option value="${esc(cur)}" selected>${esc(e.charById(cur).name || cur)}</option>` : '';
    return `<option value="">Choose a person, network or group chat…</option>${missing}${groups}${netGroup}${grpGroup}<option value="__new">＋ New person…</option>`;
}

export function peopleSection(c, m, api) {
    const rows = peopleRows(c); const n = blanks[c.id] || 0; const types = relTypes(m, api.S());
    const taken = new Set(rows.map(r => r.id)); const e = api.E();
    const netName = id => ((m.networks || []).find(n => 'net:' + n.id === id) || {}).name || id.slice(4);
    const netMembersOf = id => Object.values(m.cast).filter(x => x.id !== c.id && x.networks && x.networks[id.slice(4)]);
    const row = (r, i) => String(r.id).startsWith('net:') ? `<div class="phx-prow is-net" data-prow="${i}">
        <select class="text_pole" data-pp="id" data-prev="${esc(r.id || '')}">${personOptions(m, api, c.id, r.id, taken)}</select>
        <select class="text_pole" data-pp="type" data-prev="${esc(r.type || '')}" title="What each of them is to ${esc(c.name || c.id)}"><option value="">They are ${esc(c.name || c.id)}'s…</option>${[...new Set([...types, ...(r.type ? [r.type] : [])])].map(t => `<option value="${esc(t)}" ${t === r.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}<option value="__custom">＋ Custom…</option></select>
        <label class="checkbox_label phx-pnum" title="Everyone in this network is in their contacts"><input type="checkbox" data-pp="number" ${r.number ? 'checked' : ''}> has numbers</label>
        <input class="text_pole" data-pp="savedAs" disabled placeholder="saved as: each person's own name">
        <span></span>
        <button class="menu_button phx-mini" data-pa="expand" title="Give every member their own row, starting with this relationship and number setting, so you can adjust nicknames and relationships per person">＋ Each member</button>
        <button class="menu_button phx-mini" data-pa="remove" title="Remove this network row">✕</button>
        <small class="phx-pnetwho">Everyone in ${esc(netName(r.id))}: ${netMembersOf(r.id).map(x => esc(x.name || x.id) + (rows.some(o => o.id === x.id) ? ' <i>(own row)</i>' : '')).join(', ') || 'no members yet'}. A row for one person below overrides this.</small></div>` : `<div class="phx-prow" data-prow="${i}">
        <select class="text_pole" data-pp="id" data-prev="${esc(r.id || '')}">${personOptions(m, api, c.id, r.id, taken)}</select>
        <select class="text_pole" data-pp="type" data-prev="${esc(r.type || '')}" title="What they are to ${esc(c.name || c.id)}"><option value="">What they are to ${esc(c.name || c.id)}…</option>${[...new Set([...types, ...(r.type ? [r.type] : [])])].map(t => `<option value="${esc(t)}" ${t === r.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}<option value="__custom">＋ Custom…</option></select>
        <label class="checkbox_label phx-pnum" title="They have each other's number: shows in Contacts, can text and call"><input type="checkbox" data-pp="number" ${r.number ? 'checked' : ''}> has number</label>
        <input class="text_pole" data-pp="savedAs" placeholder="saved as: ${esc(r.id ? e.charById(r.id).name : 'name')}" value="${esc(r.savedAs)}" ${r.number ? '' : 'disabled'} title="The name ${esc(c.name || c.id)} saved them under">
        <button class="menu_button phx-mini" data-pa="mirror" title="Give the other person the matching row (reverse type, same number status)" ${r.id ? '' : 'disabled'}>⇄</button>
        <button class="menu_button phx-mini" data-pa="remove" title="Remove this row">✕</button></div>`;
    const pg = pendingGrp[c.id];
    const grpRow = pg ? `<div class="phx-prow is-net" data-prow="grp" data-grp="${esc(pg.id)}">
        <select class="text_pole" data-pp="id" data-prev="${esc(pg.id || '')}">${personOptions(m, api, c.id, pg.id, taken)}</select>
        <select class="text_pole" data-pp="type" title="What the members are to ${esc(c.name || c.id)}"><option value="">They are ${esc(c.name || c.id)}'s…</option>${types.map(t => `<option value="${esc(t)}" ${t === pg.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <label class="checkbox_label phx-pnum"><input type="checkbox" data-pp="number" ${pg.number ? 'checked' : ''}> has numbers</label>
        <span></span><span></span><button class="menu_button phx-mini" data-pa="expand">＋ Add each member</button>
        <button class="menu_button phx-mini" data-pa="remove" title="Cancel">✕</button>
        <small class="phx-pnetwho">Set the relationship for the whole group first, then add everyone as their own row and adjust each person. Members: ${groupMembers(api, pg.id.slice(4), c.id).map(id => esc(e.charById(id).name) + (rows.some(o => o.id === id) ? ' <i>(has a row)</i>' : '')).join(', ')}</small></div>` : '';
    const all = [...rows, ...Array.from({ length: n }, () => ({ id: '', type: '', number: true, savedAs: '' }))];
    return `<div class="phx-people" data-people="${esc(c.id)}">
      <b>People in ${esc(c.name || c.id)}'s life</b> <small>Each row reads “they are ${esc(c.name || c.id)}'s ___”: what that person is TO ${esc(c.name || c.id)}, from ${esc(c.name || c.id)}'s side. How they see ${esc(c.name || c.id)} goes on their own profile. Only people with “has number” are phone contacts. Pick a 🕸 network to add everyone in it at once; a row for one person overrides the network row for them.</small>
      <div class="phx-prows">${all.map(row).join('')}${grpRow}${all.length || grpRow ? '' : '<small>No one yet.</small>'}</div>
      <div class="phx-row"><button class="menu_button phx-mini" data-pa="add">＋ Add person or network</button><button type="button" class="menu_button phx-mini" data-pa="suggest-nets">✨ Suggest networks &amp; groups</button>${api.S().fillerMode === 'ai' && c.hasPhone !== false ? `<button class="menu_button phx-mini" data-pa="backlog" title="Rewrite the older chats on this phone from these people">↻ Rewrite older chats</button>` : ''}</div>
      <details class="phx-padv" data-dkey="people-adv:${esc(c.id || '')}"><summary>Advanced: edit as text</summary>
        <div class="phx-grid2">
          <label>Relationships <small>(id = what they are to ${esc(c.name || c.id)})</small><textarea class="text_pole" rows="4" data-kv="rel">${esc(kvToText(c.rel))}</textarea></label>
          <label>Saved in their phone as <small>(id = name)</small><textarea class="text_pole" rows="4" data-kv="nick">${esc(kvToText(c.nick))}</textarea></label>
          <label>Has number <small>(id = yes / no)</small><textarea class="text_pole" rows="4" data-kv="num">${esc(Object.keys(Object.assign({}, c.rel || {}, c.nick || {}, c.num || {})).map(id => `${id} = ${hasNumber(c, id) ? 'yes' : 'no'}`).join('\n'))}</textarea></label>
          <small>Ids: ${Object.keys(m.cast).filter(id => id !== c.id).map(id => `<code>${esc(id)}</code> ${esc(e.charById(id).name)}`).join(' · ')}</small>
        </div></details></div>`;
}

function readRows(box) {
    return [...box.querySelectorAll('[data-prow]')].filter(r => !r.dataset.grp).map(r => {
        const tp = r.querySelector('[data-pp="type"]').value;
        return { id: r.querySelector('[data-pp="id"]').value, type: tp === '__custom' ? '' : tp, number: r.querySelector('[data-pp="number"]').checked, savedAs: r.querySelector('[data-pp="savedAs"]').value.trim() };
    }).filter(r => r.id && r.id !== '__new' && !String(r.id).startsWith('grp:'));
}
function dropBacklog(M, id) { const p = M.mem.phones && M.mem.phones[id]; if (p) { delete p.backlog; delete p.backlogAt; } } // new contacts get older chats next time; shared threads stay

/** change events inside the editor. Returns 'redraw', true (saved) or false (not ours). */
export async function peopleChange(t, c, M, api) {
    const box = t.closest('[data-people]'); if (!box) return false;
    const alive = makeAlive(M, api);
    if (t.dataset.kv) { // advanced text boxes
        if (!KV_KEYS.has(t.dataset.kv)) return false;
        if (t.dataset.kv === 'num') c.num = Object.fromEntries(Object.entries(textToKv(t.value)).map(([k, v]) => [k, /^(y|yes|true|1|on)$/i.test(v)]));
        else c[t.dataset.kv] = textToKv(t.value);
        dropBacklog(M, c.id); return 'redraw';
    }
    const pp = t.dataset.pp; if (!pp) return false;
    const rowEl = t.closest('[data-prow]');
    if (rowEl && rowEl.dataset.grp) {
        const pg = pendingGrp[c.id]; if (!pg) return 'redraw';
        if (pp === 'id') {
            if (String(t.value).startsWith('grp:')) pg.id = t.value;
            else if (t.value === '__new') {
                delete pendingGrp[c.id];
                t.value = '';
                const name = await ctx().callGenericPopup('Name of the new person:', ctx().POPUP_TYPE.INPUT, '');
                if (!alive()) return false;
                if (name && String(name).trim()) {
                    const p = M.upsertChar({ name: String(name).trim(), kind: 'npc' }, 'user');
                    if (p && p.id && p.id !== '__new') { const rows0 = readRows(box); rows0.push({ id: p.id, type: '', number: true, savedAs: '' }); setPeopleRows(c, rows0); }
                }
            } else {
                delete pendingGrp[c.id];
                if (t.value && t.value !== '__new' && !String(t.value).startsWith('grp:')) { const rows0 = readRows(box); rows0.push({ id: t.value, type: '', number: true, savedAs: '' }); setPeopleRows(c, rows0); }
            }
            return 'redraw';
        }
        if (pp === 'type') pg.type = t.value;
        if (pp === 'number') pg.number = t.checked;
        return true;
    }
    if (pp === 'id' && String(t.value).startsWith('grp:')) { pendingGrp[c.id] = { id: t.value, type: '', number: true }; t.value = ''; blanks[c.id] = Math.max(0, [...box.querySelectorAll('[data-prow]')].filter(r => !r.dataset.grp && !r.querySelector('[data-pp="id"]').value).length - 1); const rows0 = readRows(box); setPeopleRows(c, rows0); return 'redraw'; }
    if (pp === 'id' && t.value === '__new') {
        const prev = t.dataset.prev || '';
        const name = await ctx().callGenericPopup('Name of the new person:', ctx().POPUP_TYPE.INPUT, '');
        if (!alive() || !name || !String(name).trim()) { t.value = prev; return false; }
        const p = M.upsertChar({ name: String(name).trim(), kind: 'npc' }, 'user');
        if (!p || !p.id || p.id === '__new') { t.value = prev; return false; }
        const o = document.createElement('option'); o.value = p.id; o.textContent = p.name || p.id; t.appendChild(o); t.value = p.id;
    }
    if (pp === 'type' && t.value === '__custom') {
        const prev = t.dataset.prev || '';
        const name = await ctx().callGenericPopup('New relationship type (one or two words). It is added to this chat\'s list.', ctx().POPUP_TYPE.INPUT, '');
        if (!alive()) { t.value = prev; return false; }
        const v = String(name || '').trim().toLowerCase().slice(0, 30);
        if (!v) { t.value = prev; return false; }
        const all = await ctx().callGenericPopup(`Also offer “${esc(v)}” in all your other chats?`, ctx().POPUP_TYPE.CONFIRM, '', { okButton: 'All chats', cancelButton: 'This chat only' });
        if (!alive()) { t.value = prev; return false; }
        if (all) { const s = api.S(); s.relTypes = [...new Set([...(s.relTypes || []), v])]; api.saveSettings(); }
        else M.mem.relTypes = [...new Set([...(M.mem.relTypes || []), v])];
        const o = document.createElement('option'); o.value = v; o.textContent = v; t.insertBefore(o, t.lastElementChild); t.value = v;
    }
    if (pp === 'id' || pp === 'type') t.dataset.prev = t.value;
    if (pp === 'type' && rowEl && t.value) { // new rows: enemies and rivals usually don't swap numbers
        const sel = rowEl.querySelector('[data-pp="id"]'); const num = rowEl.querySelector('[data-pp="number"]');
        if (sel.value && !Object.prototype.hasOwnProperty.call(c.num || {}, sel.value) && !(c.rel || {})[sel.value]) num.checked = !REL_NO_NUMBER.includes(t.value);
    }
    const rows = readRows(box);
    const unsaved = [...box.querySelectorAll('[data-prow]')].filter(r => !r.querySelector('[data-pp="id"]').value).length;
    blanks[c.id] = unsaved;
    setPeopleRows(c, rows); dropBacklog(M, c.id);
    return pp === 'number' || pp === 'id' ? 'redraw' : true;
}

/** click events inside the editor. Returns 'redraw', 'refresh', true or false. */
export async function peopleClick(t, c, M, api) {
    const b = t.closest('button[data-pa]'); if (!b || !b.closest('[data-people]')) return false;
    const a = b.dataset.pa; const rowEl = b.closest('[data-prow]'); const box = b.closest('[data-people]');
    if (a === 'add') { blanks[c.id] = (blanks[c.id] || 0) + 1; return 'redraw'; }
    if (a === 'suggest-nets') {
        if (b.disabled) return false;
        const alive = makeAlive(M, api);
        const about = hiddenMysteryIds(M && M.mem, [c && c.id]);
        b.disabled = true;
        try {
            const res = await openAiPropose(api, 'networksGroups', {
                title: '✨ Suggest networks & group chats',
                charId: c.id,
            });
            return alive() && res && (res.applied || res.undone) ? 'refresh' : false;
        } catch (err) {
            if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about });
            return false;
        } finally { b.disabled = false; }
    }
    if (a === 'expand' && rowEl) {
        const isGrp = !!rowEl.dataset.grp; const sel = rowEl.querySelector('[data-pp="id"]').value || (isGrp ? pendingGrp[c.id].id : '');
        const type = rowEl.querySelector('[data-pp="type"]').value; const number = rowEl.querySelector('[data-pp="number"]').checked;
        const ids = isGrp ? groupMembers(api, String(sel).slice(4), c.id) : Object.values(M.mem.cast).filter(x => x.id !== c.id && x.networks && x.networks[String(sel).slice(4)]).map(x => x.id);
        const rows0 = readRows(box); const have = new Set(rows0.map(r => r.id)); let added = 0;
        for (const id of ids) { if (have.has(id) || !M.mem.cast[id]) continue; rows0.push({ id, type, number, savedAs: '' }); added++; }
        setPeopleRows(c, rows0); if (isGrp) delete pendingGrp[c.id]; dropBacklog(M, c.id);
        toastr.success(added ? `${added} ${added === 1 ? 'person' : 'people'} added${type ? ' as ' + type : ''}. Adjust each row as you like.` : 'Everyone already has a row.', 'Phone Sim', { escapeHtml: true });
        return 'redraw';
    }
    if (a === 'remove' && rowEl && rowEl.dataset.grp) { delete pendingGrp[c.id]; return 'redraw'; }
    if (a === 'remove' && rowEl) {
        const id = rowEl.querySelector('[data-pp="id"]').value;
        if (!id) { blanks[c.id] = Math.max(0, (blanks[c.id] || 0) - 1); return 'redraw'; }
        rowEl.remove(); setPeopleRows(c, readRows(box)); dropBacklog(M, c.id); return 'redraw';
    }
    if (a === 'mirror' && rowEl) {
        const id = rowEl.querySelector('[data-pp="id"]').value; const o = M.mem.cast[id]; if (!o) return false;
        const type = rowEl.querySelector('[data-pp="type"]').value; const number = rowEl.querySelector('[data-pp="number"]').checked;
        o.rel = o.rel || {}; o.num = o.num || {};
        if (type) o.rel[c.id] = REL_REVERSE[type] || type;
        o.num[c.id] = number; o.locked = true; dropBacklog(M, id);
        toastr.success(`${c.name || c.id} is now ${o.name || id}'s ${type ? (REL_REVERSE[type] || type) : 'contact'}${number ? ', with their number' : ''}.`, 'Phone Sim', { escapeHtml: true });
        return true;
    }
    if (a === 'backlog') {
        const alive = makeAlive(M, api);
        api.state.memory.save();
        const r = await api.generateBacklog(c.id, { force: true, manual: true });
        if (!alive()) return false;
        if (r) toastr.success(`Older chats rewritten for ${c.name || c.id}.`, 'Phone Sim', { escapeHtml: true }); api.refreshPopout(); return true;
    }
    return false;
}

/** "Same person?" notices for the cast list. */
export function duplicatesNote(M, api) {
    const d = M.possibleDuplicates(); if (!d.length) return '';
    const e = api.E();
    return `<div class="phx-note phx-dupes"><b>Same person?</b>${d.slice(0, 5).map(x => `<div class="phx-row"><span>${esc(e.charById(x.a).name)} <small>(${esc(x.a)})</small> and ${esc(e.charById(x.b).name)} <small>(${esc(x.b)}) · ${esc(x.why)}</small></span>
        <button class="menu_button phx-mini" data-dup="merge" data-a="${esc(x.a)}" data-b="${esc(x.b)}">Merge</button><button class="menu_button phx-mini" data-dup="no" data-a="${esc(x.a)}" data-b="${esc(x.b)}">Not the same</button></div>`).join('')}</div>`;
}
export async function duplicatesClick(t, M, api) {
    const b = t.closest('button[data-dup]'); if (!b) return false;
    const { a, b: bb } = b.dataset;
    if (b.dataset.dup === 'no') { M.notDuplicate(a, bb); return 'redraw'; }
    const e = api.E(); const na = e.charById(a).name, nb = e.charById(bb).name;
    const box = document.createElement('div');
    box.innerHTML = `<h3>Merge ${esc(na)} and ${esc(nb)}</h3><p>Keep which one? The other's texts, chats, apps, pictures and relationships move to it, and its name becomes another name for the one you keep.</p>
      <label class="checkbox_label"><input type="radio" name="phxkeep" value="${esc(a)}" checked> Keep ${esc(na)} <small>(${esc(a)})</small></label>
      <label class="checkbox_label"><input type="radio" name="phxkeep" value="${esc(bb)}"> Keep ${esc(nb)} <small>(${esc(bb)})</small></label>`;
    const alive = makeAlive(M, api);
    const ok = await ctx().callGenericPopup(box, ctx().POPUP_TYPE.CONFIRM, '', { okButton: 'Merge', cancelButton: 'Cancel', allowVerticalScrolling: true });
    if (!ok || !alive()) return false;
    const keep = box.querySelector('input[name="phxkeep"]:checked').value; const drop = keep === a ? bb : a;
    await api.mergeCharacters(keep, drop);
    if (!alive()) return false;
    toastr.success(`Merged into ${e.charById(keep).name}.`, 'Phone Sim', { escapeHtml: true });
    return { redraw: true, sel: keep };
}

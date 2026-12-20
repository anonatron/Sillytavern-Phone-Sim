// Manager tabs for the World sheet and Events.
import { esc } from './engine.js';
import { WORLD_SECTIONS, WORLD_USES, mergePulled } from './world.js';
import { EVENT_TYPES, EVENT_OUTPUTS, EVENT_MODES, TIMING_KINDS, EVERY_UNITS, EVENT_TEMPLATES, newEvent } from './events.js';

const ctx = () => SillyTavern.getContext();
const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;

/* ------------------------------------------------------------------ World */
export function renderWorldTab(host, api, ui) {
    const M = api.state.memory; const sheet = api.worldSheet(); const src = sheet.sources;
    let preview = ui.worldPreview || null;
    const books = (() => { try { return ctx().getWorldInfoNames() || []; } catch (e) { return []; } })();
    const active = new Set([ctx().chatMetadata && ctx().chatMetadata.world_info, (() => { try { const c = ctx(); return c.characters[c.characterId].data.extensions.world; } catch (e) { return null; } })()].filter(Boolean));
    if (!src.lore.length && active.size && !src._init) { src.lore = [...active]; src._init = true; }
    const draw = () => {
        host.innerHTML = `<small>The world sheet makes every phone generation fit your setting. Pull it with AI from the sources you pick, then edit, hide or lock each section. <b>Hidden</b> facts are true but unknown to the characters: the AI uses them for consistency and never shows them on screen.</small>
      <details class="phx-wsrc" ${sheet.updated ? '' : 'open'}><summary><b>Sources for "Pull world details"</b></summary>
        <div class="phx-chipsrow">${[['description', 'Card description'], ['personality', 'Personality'], ['scenario', 'Scenario'], ['persona', 'Your persona'], ['notes', "Creator's notes"], ['authorsNote', "Author's note"], ['phoneMemory', 'Phone memory']].map(([k, l]) => `<label class="checkbox_label"><input type="checkbox" data-wsrc="${k}" ${src[k] ? 'checked' : ''}>${l}</label>`).join('')}</div>
        <label>Story messages to read <input class="text_pole" type="number" min="0" max="200" data-wsrc="messages" value="${esc(src.messages)}" style="width:80px"></label>
        <div><small>Lorebooks:</small><div class="phx-chipsrow">${books.map(b => `<label class="checkbox_label"><input type="checkbox" data-wlore="${esc(b)}" ${src.lore.includes(b) ? 'checked' : ''}>${esc(b)}${active.has(b) ? ' <small>(active)</small>' : ''}</label>`).join('') || '<small>none</small>'}</div></div>
      </details>
      <div class="phx-row"><button class="menu_button" data-w="pull">🌍 Pull world details</button><button class="menu_button" data-w="refresh">➕ Refresh (only add new facts)</button></div>
      ${preview ? `<div class="phx-wprev"><b>Preview</b> <small>tick what to keep</small>${WORLD_SECTIONS.filter(([k]) => preview[k]).map(([k, l]) => `<label class="checkbox_label"><input type="checkbox" data-wkeep="${k}" ${sheet.sections[k].locked ? 'disabled' : 'checked'}><span><b>${esc(l)}</b>${sheet.sections[k].locked ? ' <small>(locked)</small>' : ''}<br><small>${esc(Array.isArray(preview[k]) ? preview[k].join('; ') : preview[k])}</small></span></label>`).join('')}
        <div class="phx-row"><button class="menu_button" data-w="accept">✔ Accept ticked</button><button class="menu_button" data-w="discard">✕ Discard</button></div></div>` : ''}
      ${WORLD_SECTIONS.map(([k, l]) => { const sec = sheet.sections[k]; return `<div class="phx-wsec ${sec.hidden ? 'is-hidden' : ''}">
        <div class="phx-row"><b>${esc(l)}</b><label class="checkbox_label"><input type="checkbox" data-wsec="${k}" data-wf="hidden" ${sec.hidden ? 'checked' : ''}>hidden</label><label class="checkbox_label"><input type="checkbox" data-wsec="${k}" data-wf="locked" ${sec.locked ? 'checked' : ''}>🔒 lock</label></div>
        <textarea class="text_pole" rows="2" data-wsec="${k}" data-wf="text" placeholder="(empty)">${esc(sec.text)}</textarea>
        <div class="phx-uses"><small>Used by:</small>${WORLD_USES.map(([u, ul]) => `<label><input type="checkbox" data-wsec="${k}" data-wuse="${u}" ${sec.uses.includes(u) ? 'checked' : ''}>${esc(ul)}</label>`).join('')}</div></div>`; }).join('')}`;
    };
    host.onclick = async e => {
        const b = e.target.closest('[data-w]'); if (!b) return;
        const a = b.dataset.w;
        if (a === 'pull' || a === 'refresh') { const j = await api.pullWorld({ preview: true }); if (j) { preview = ui.worldPreview = Object.assign(j, { _refresh: a === 'refresh' }); draw(); } }
        if (a === 'accept' && preview) { const only = [...host.querySelectorAll('[data-wkeep]:checked')].map(x => x.dataset.wkeep); mergePulled(sheet, preview, { refresh: !!preview._refresh, only }); preview = ui.worldPreview = null; M.save(); draw(); toastr.success('World sheet updated.', 'Phone Sim'); api.draftLore('world', api.worldLoreFacts(only), { knowers: ['public'], ref: 'world' }); }
        if (a === 'discard') { preview = ui.worldPreview = null; draw(); }
    };
    host.onchange = host.oninput = e => {
        const t = e.target;
        if (t.dataset.wsrc) { src[t.dataset.wsrc] = t.type === 'checkbox' ? t.checked : Number(t.value); M.save(); return; }
        if (t.dataset.wlore) { const n = t.dataset.wlore; src.lore = t.checked ? [...new Set([...src.lore, n])] : src.lore.filter(x => x !== n); M.save(); return; }
        if (t.dataset.wsec) {
            const sec = sheet.sections[t.dataset.wsec];
            if (t.dataset.wuse) sec.uses = t.checked ? [...new Set([...sec.uses, t.dataset.wuse])] : sec.uses.filter(x => x !== t.dataset.wuse);
            else if (t.dataset.wf === 'text') { sec.text = t.value; if (e.type === 'change') sec.locked = sec.locked || false; }
            else { sec[t.dataset.wf] = t.checked; t.closest('.phx-wsec').classList.toggle('is-hidden', !!sec.hidden); }
            sheet.updated = Date.now(); M.save();
        }
    };
    draw();
}

/* ------------------------------------------------------------------ Events */
export function renderEventsTab(host, api, ui) {
    const M = api.state.memory; const m = M.mem; const e = api.E(); const s = api.S();
    let sel = ui.eventSel || (m.events[0] && m.events[0].id) || null;
    const chars = () => e.CHARACTERS.filter(c => !e.SYSTEM_IDS.has(c.id) && (m.cast[c.id] || api.scene().ranked.some(r => r.id === c.id)));
    const draw = () => {
        const ev = m.events.find(x => x.id === sel);
        const env = api.eventEnv();
        host.innerHTML = `<div class="phx-cast">
      <div class="phx-cast-list">
        <button class="menu_button" data-ev="new">＋ New event</button>
        <select class="text_pole" data-evtpl><option value="">＋ From a template…</option>${EVENT_TEMPLATES.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('')}</select>
        <button class="menu_button" data-ev="suggest">✨ AI ideas from the story</button>
        ${m.events.map(x => { return `<div class="phx-cast-item ${x.id === sel ? 'is-on' : ''}" data-evsel="${esc(x.id)}"><span class="phx-gico">${esc((EVENT_TYPES.find(t => t[0] === x.type) || ['', '📣'])[1].split(' ')[0])}</span><span>${esc(x.name)}<small>${x.enabled ? (x.mode === 'surprise' ? 'surprise' : x.mode === 'suggest' ? 'suggest' : 'ask first') : 'off'}${x.recurring ? ' · recurring' : ''}${x.runs ? ' · ' + x.runs + '×' : ''}</small></span></div>`; }).join('') || '<small>No events yet.</small>'}
        ${(m.eventLog || []).length ? `<details><summary>Fired (${m.eventLog.length})</summary>${m.eventLog.slice(-15).reverse().map(l => `<div class="phx-evlog"><b>${esc(l.name)}</b> <small>turn ${l.turn}</small><br><small>${esc(l.summary)}</small> <button class="menu_button phx-mini" data-evundo="${esc(l.id)}">↶ Undo</button></div>`).join('')}</details>` : ''}
      </div>
      <div class="phx-cast-edit">${ev ? evForm(ev, env) : '<small>Pick an event, start from a template, or let the AI suggest some from your story.</small>'}</div></div>`;
    };
    const evForm = (ev, env) => {
        const c = ev.conditions, t = ev.timing;
        let due = ''; try { due = isDueText(ev, env); } catch (x) { /* ignore */ }
        return `
      <div class="phx-row"><label style="flex:1">Name <input class="text_pole" data-e="name" value="${esc(ev.name)}"></label><label class="checkbox_label"><input type="checkbox" data-e="enabled" ${ev.enabled ? 'checked' : ''}> On</label></div>
      <small class="phx-evstat">${esc(due)}</small>
      <div class="phx-grid2">
        <label>Type <select class="text_pole" data-e="type">${EVENT_TYPES.map(([v, l]) => opt(v, ev.type, l)).join('')}</select></label>
        <label>Mode <select class="text_pole" data-e="mode">${EVENT_MODES.map(([v, l]) => opt(v, ev.mode, l)).join('')}</select></label>
        <label>Reach <select class="text_pole" data-e="reach">${[['public', 'Public: every phone'], ['private', 'Private: only the phones involved'], ['mixed', 'Mixed: public headline + private reactions']].map(([v, l]) => opt(v, ev.reach, l)).join('')}</select></label>
        <label>Token limit for the event call <input class="text_pole" type="number" min="200" max="200000" step="100" data-e="tokens" value="${esc(ev.tokens)}"></label>
      </div>
      <label>What happens <small>({{target}} = the characters below, {{pov}} = the current phone)</small><textarea class="text_pole" rows="3" data-e="prompt">${esc(ev.prompt)}</textarea></label>
      <label>About / reaches <small>(leave empty: the AI picks from the event and the scene)</small></label>
      <div class="phx-chipsrow">${chars().map(x => `<label class="checkbox_label"><input type="checkbox" data-etarget="${esc(x.id)}" ${ev.targets.includes(x.id) ? 'checked' : ''}>${esc(x.name)}</label>`).join('')}</div>
      <label>Outputs</label><div class="phx-chipsrow">${EVENT_OUTPUTS.map(([v, l]) => `<label class="checkbox_label"><input type="checkbox" data-eout="${v}" ${ev.outputs.includes(v) ? 'checked' : ''}>${esc(l)}</label>`).join('')}</div>
      <h4>Timing</h4>
      <div class="phx-grid2">
        <label>When <select class="text_pole" data-t="kind">${TIMING_KINDS.map(([v, l]) => opt(v, t.kind, l)).join('')}</select></label>
        ${t.kind === 'timeOfDay' ? `<label>Between <span class="phx-row"><input class="text_pole" type="time" data-t="from" value="${esc(t.from)}"> and <input class="text_pole" type="time" data-t="to" value="${esc(t.to)}"></span></label>` : ''}
        ${t.kind === 'date' ? `<label>Day or date <input class="text_pole" data-t="when" value="${esc(t.when)}" placeholder="Day 1 · 2026-11-22 · Feb 14 · 02-14"><small>Matched against the story clock, dates written in the story, or the keywords below.</small></label>` : ''}
        ${t.kind === 'every' ? `<label>Every <span class="phx-row"><input class="text_pole" type="number" min="1" data-t="everyN" value="${esc(t.everyN)}" style="width:70px"><select class="text_pole" data-t="everyUnit">${EVERY_UNITS.map(([v, l]) => opt(v, t.everyUnit, l)).join('')}</select></span></label>` : ''}
        ${t.kind === 'random' ? `<label>Sometime in the next <span class="phx-row"><input class="text_pole" type="number" min="1" data-t="randMin" value="${esc(t.randMin)}" style="width:60px"> to <input class="text_pole" type="number" min="1" data-t="randMax" value="${esc(t.randMax)}" style="width:60px"> turns</span><small>No conditions, no chance roll.</small></label>` : ''}
      </div>
      ${t.kind !== 'random' ? `<h4>Conditions <small>(all must be met unless "any")</small></h4>
      <div class="phx-grid2">
        <label>Keywords in the story <small>(comma; /regex/ ok)</small><input class="text_pole" data-c="keywords" value="${esc(c.keywords)}" placeholder="storm, blackout, /power ?cut/"></label>
        <label>Keyword match <select class="text_pole" data-c="keywordMode">${opt('any', c.keywordMode, 'any of them')}${opt('all', c.keywordMode, 'all of them')}</select></label>
        <label>Location words <input class="text_pole" data-c="location" value="${esc(c.location)}" placeholder="the station, downtown"></label>
        <label>Weather words <input class="text_pole" data-c="weather" value="${esc(c.weather)}" placeholder="rain, storm, RAIN"></label>
        <label>Characters <select class="text_pole" data-c="charMode">${opt('present', c.charMode, 'are in the scene')}${opt('top', c.charMode, 'are among the most prominent')}${opt('absent', c.charMode, 'are NOT in the scene')}</select></label>
        <label>Match <select class="text_pole" data-c="match">${opt('all', c.match, 'all conditions')}${opt('any', c.match, 'any condition')}</select></label>
        <label>Needs flags <small>(comma; "fired:&lt;event id&gt;" works)</small><input class="text_pole" data-c="requires" value="${esc(c.requires)}"></label>
        <label>Sets flags when it fires <input class="text_pole" data-c="sets" value="${esc(c.sets)}"></label>
      </div>
      <div class="phx-chipsrow">${chars().map(x => `<label class="checkbox_label"><input type="checkbox" data-cchar="${esc(x.id)}" ${c.chars.includes(x.id) ? 'checked' : ''}>${esc(x.name)}</label>`).join('')}</div>
      <h4>Chance</h4>
      <div class="phx-grid2">
        <label>Chance per eligible turn (%) <input class="text_pole" type="number" min="1" max="100" data-e="chance" value="${esc(ev.chance)}"></label>
        <label>+% each turn it misses <input class="text_pole" type="number" min="0" max="100" data-e="chanceStep" value="${esc(ev.chanceStep)}"></label>
        <label>Cooldown (turns) <input class="text_pole" type="number" min="0" max="200" data-e="cooldownTurns" value="${esc(ev.cooldownTurns)}"></label>
      </div>` : ''}
      <h4>After it fires</h4>
      <div class="phx-grid2">
        <label class="checkbox_label"><input type="checkbox" data-e="recurring" ${ev.recurring ? 'checked' : ''}> Recurring (otherwise it switches off)</label>
        <label>Stop after N runs <small>(0 = never)</small><input class="text_pole" type="number" min="0" data-e="maxRuns" value="${esc(ev.maxRuns)}"></label>
        <label class="checkbox_label"><input type="checkbox" data-e="escalate" ${ev.escalate ? 'checked' : ''}> Escalate each time</label>
        <label>Then arm <select class="text_pole" data-ch="eventId"><option value="">(nothing)</option>${m.events.filter(x => x.id !== ev.id).map(x => opt(x.id, ev.chain.eventId, x.name)).join('')}</select></label>
        ${ev.chain.eventId ? `<label>…in <span class="phx-row"><input class="text_pole" type="number" min="1" data-ch="minTurns" value="${esc(ev.chain.minTurns)}" style="width:60px"> to <input class="text_pole" type="number" min="1" data-ch="maxTurns" value="${esc(ev.chain.maxTurns)}" style="width:60px"> turns</span></label>` : ''}
      </div>
      <div class="phx-row"><button class="menu_button" data-ev="fire">⚡ Fire now</button><button class="menu_button" data-ev="test">🧪 Test (preview, nothing saved)</button><button class="menu_button" data-ev="dup">⧉ Duplicate</button><button class="menu_button phx-red" data-ev="del">Delete</button></div>
      <small>Event id: <code>${esc(ev.id)}</code> · fired ${ev.runs || 0}×</small>`;
    };
    const isDueText = (ev, env) => { const d = api.isDue(ev, env); if (!ev.enabled) return 'Off.'; if (d.due) return `Eligible now: ${ev.timing.kind === 'random' ? 'fires at the next turn' : 'rolls ' + Math.min(100, ev.chance + (ev.state.bonus || 0)) + '% at the next turn'}.`; return 'Waiting: ' + (d.why || ''); };
    const cur = () => m.events.find(x => x.id === sel);
    const save = () => { M.save(); };
    host.onclick = async ev0 => {
        const t = ev0.target;
        const si = t.closest('[data-evsel]'); if (si) { sel = ui.eventSel = si.dataset.evsel; draw(); return; }
        const un = t.closest('[data-evundo]'); if (un) { if (await ctx().callGenericPopup('Undo this event? Its phone screens and public posts are removed.', ctx().POPUP_TYPE.CONFIRM)) { api.undoEvent(un.dataset.evundo); draw(); } return; }
        const b = t.closest('[data-ev]'); if (!b) return; const a = b.dataset.ev; const ev = cur();
        if (a === 'new') { const n = newEvent({ mode: s.events.mode, tokens: s.events.tokens, chance: s.events.chance, chanceStep: s.events.chanceStep }); m.events.push(n); sel = ui.eventSel = n.id; save(); draw(); }
        if (a === 'suggest') { const out = await api.suggestEvents(); if (out.length) sel = ui.eventSel = out[0].id; draw(); }
        if (!ev) return;
        if (a === 'fire') { await api.fireEvent(ev, { prompt: ev.prompt }); draw(); }
        if (a === 'test') {
            const r = await api.fireEvent(ev, { prompt: ev.prompt, preview: true });
            if (r && r.scripts) {
                const box = document.createElement('div'); box.innerHTML = `<h3>Preview: ${esc(ev.name)}</h3><small>${esc((r.j && r.j.summary) || '')}</small>${r.scripts.map(sc => `<pre class="phx-pre">${esc(sc)}</pre>`).join('')}${(r.j.public || []).map(p => `<pre class="phx-pre">[public ${esc(p.app)}] ${esc(JSON.stringify(p.items, null, 1))}</pre>`).join('')}`;
                await ctx().callGenericPopup(box, ctx().POPUP_TYPE.TEXT, '', { wide: true, large: true, allowVerticalScrolling: true });
            }
        }
        if (a === 'dup') { const n = newEvent(Object.assign({}, JSON.parse(JSON.stringify(ev)), { id: undefined, name: ev.name + ' (copy)', runs: 0, state: {} })); delete n.id; const nn = newEvent(n); m.events.push(nn); sel = ui.eventSel = nn.id; save(); draw(); }
        if (a === 'del') { if (await ctx().callGenericPopup(`Delete the event "${ev.name}"?`, ctx().POPUP_TYPE.CONFIRM)) { m.events = m.events.filter(x => x.id !== ev.id); sel = ui.eventSel = m.events[0] ? m.events[0].id : null; save(); draw(); } }
    };
    host.onchange = ev0 => {
        const t = ev0.target;
        if (t.dataset.evtpl !== undefined) { if (t.value !== '') { const n = api.addEventFromTemplate(+t.value); if (n) sel = ui.eventSel = n.id; draw(); } return; }
        const ev = cur(); if (!ev) return;
        const val = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
        let redraw = false;
        if (t.dataset.e) { ev[t.dataset.e] = val; if (t.dataset.e === 'enabled' && val) ev.state.delayedUntil = null; redraw = ['name', 'enabled', 'mode', 'recurring', 'type'].includes(t.dataset.e); }
        if (t.dataset.t) { ev.timing[t.dataset.t] = val; if (t.dataset.t === 'kind') { ev.state.nextDue = null; redraw = true; } }
        if (t.dataset.c) ev.conditions[t.dataset.c] = val;
        if (t.dataset.ch) { ev.chain[t.dataset.ch] = val; redraw = t.dataset.ch === 'eventId'; }
        if (t.dataset.etarget) ev.targets = t.checked ? [...new Set([...ev.targets, t.dataset.etarget])] : ev.targets.filter(x => x !== t.dataset.etarget);
        if (t.dataset.eout) ev.outputs = t.checked ? [...new Set([...ev.outputs, t.dataset.eout])] : ev.outputs.filter(x => x !== t.dataset.eout);
        if (t.dataset.cchar) ev.conditions.chars = t.checked ? [...new Set([...ev.conditions.chars, t.dataset.cchar])] : ev.conditions.chars.filter(x => x !== t.dataset.cchar);
        save(); if (redraw) draw(); else { const st = host.querySelector('.phx-evstat'); if (st) st.textContent = isDueText(ev, api.eventEnv()); }
    };
    if (ui.focusEvent !== undefined) { if (ui.focusEvent) sel = ui.eventSel = ui.focusEvent; ui.focusEvent = undefined; }
    draw();
}

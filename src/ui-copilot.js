// Phones manager, v4.12: 🧭 Co-pilot & context tab (one list of every injection and AI call, presets, co-pilot ideas).
import { esc } from './engine.js';

const k = n => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n));
export function renderCopilotTab(host, api, ui) {
    const draw = () => {
        const s = api.S(); const rows = api.contextDashboard(); const est = api.turnEstimate(); const ideas = api.copilotIdeas();
        const tr = r => `<tr class="${r.on ? '' : 'is-off'}"><td>${r.toggle ? `<input type="checkbox" data-dt="${esc(r.toggle)}" ${r.on ? 'checked' : ''}>` : '<span title="always on or set elsewhere">•</span>'}</td>
          <td><b>${esc(r.label)}</b><br><small>${esc(r.when)}${r.note ? ' · ' + esc(r.note) : ''}</small></td>
          <td>${r.budget ? `<input class="text_pole" type="number" min="${r.budget.min}" max="${r.budget.max}" step="${r.budget.step}" data-db="${esc(r.budget.path)}" value="${esc(r.budget.value)}" style="width:76px"> <small>${esc(r.budget.label)}</small>` : ''}</td>
          ${r.kind === 'call' ? `<td><input class="text_pole" type="number" min="100" max="200000" step="100" data-dtok="${esc(r.key)}" value="${esc(r.cap)}" placeholder="default" title="Max reply tokens for this kind of call. Blank = the built-in default for it." style="width:86px"> <small>max tok</small></td>` : ''}
          <td>${r.kind === 'inject' ? `≈ ${k(r.tokens)} tok now` : `${r.ran} run${r.ran === 1 ? '' : 's'}${r.ran ? ` · ~${k(Math.round((r.inTok + r.outTok) / r.ran))} tok each` : ''}`}</td></tr>`;
        host.innerHTML = `<small>Everything the phone adds to your story and every AI call it makes, in one place. Switch things off, set budgets, or pick a preset. Counts are for this chat (reset them in 🧠 Memory).</small>
      <div class="phx-dash-top"><div><b>≈ ${k(est.inj)} tokens</b> added to every narrator turn · background calls: up to <b>${est.maxCalls}</b> per turn${est.perCall ? ` (~${k(est.perCall)} tok each)` : ''}${est.expand ? ` · each phone tag ~${k(est.expand)} tok` : ''}</div>
        <div class="phx-row">${Object.entries(api.CONTEXT_PRESETS).map(([key, p]) => `<button class="menu_button" data-dp="${key}" title="${esc(p.about)}">${esc(p.label)}</button>`).join('')}</div></div>
      <h4>Added to the narrator prompt</h4><table class="phx-dash">${rows.filter(r => r.kind === 'inject').map(tr).join('')}</table>
      <div class="phx-row"><label>People in each call <select class="text_pole" data-dc="context.castScope">${[['scene', 'Only who the call needs (scene, POV, named lately, event people) and links among them'], ['all', 'Everyone in the cast, with all their links']].map(([v, l]) => `<option value="${v}" ${((api.S().context || {}).castScope || 'scene') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <h4>Phone AI calls</h4><small>How often each call runs, its reply cap and the projected total per message now live in one place: <b>Extensions panel → 📱 Phone Sim → 💰 Budget &amp; calls</b>. Automations are listed under <b>⚡ Automations</b> there too.</small>
      <h4>🔌 Integrations</h4>${(() => { const st = api.integrationStatus(); const t = st.des.tracker; return `<div class="phx-idea">🐰 <span style="flex:1">BunnyMo: ${st.bunnymo.found} profile${st.bunnymo.found === 1 ? '' : 's'} with tags.</span></div>
        <div class="phx-idea">🔭 <span style="flex:1">TunnelVision ${st.tunnel.installed ? 'found' : 'not found'}; lorebook keywords ${st.tunnel.skipping ? 'skipped' : 'written'}.</span></div>
        <div class="phx-idea">💀 <span style="flex:1">Doom's Enhancement Suite ${st.des.installed ? 'found' : 'not found'}${t ? `: ${esc([t.time, t.date, t.weather, t.temperature, t.location].filter(Boolean).join(' · '))}${st.des.present.length ? ' · present: ' + esc(st.des.present.join(', ')) : ''}` : '.'}</span></div>`; })()}
      <h4>🧭 Co-pilot</h4>
      <small>Using your levers, the phone notices good moments for phone moves: someone close who has gone quiet, outreach that is due, a rule that fits, an event idea, a quiet spot for a quest clue. It never reveals or rushes the plot.</small>
      <div class="phx-grid2">
        <label>Mode <select class="text_pole" data-dc="copilot.mode">${[['off', 'Off'], ['ask', 'Ask me (a note I can click)'], ['auto', 'Autopilot (runs the top idea)']].map(([v, l]) => `<option value="${v}" ${s.copilot.mode === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Check every N turns <input class="text_pole" type="number" min="1" max="50" data-dc="copilot.every" value="${esc(s.copilot.every)}"></label>
        <label>"Gone quiet" after N messages <input class="text_pole" type="number" min="2" max="200" data-dc="copilot.quietMessages" value="${esc(s.copilot.quietMessages)}"></label>
        <label class="checkbox_label"><input type="checkbox" data-dc="copilot.ai" ${s.copilot.ai ? 'checked' : ''}> Also ask the AI for ideas (one small call per check)</label>
      </div>
      <div class="phx-row"><button class="menu_button" data-dx="askai">🧭 Ask the AI for ideas now</button><button class="menu_button" data-dx="refresh">↻ Refresh</button></div>
      ${ideas.map(i => `<div class="phx-idea"><span>${esc(i.icon)}</span><span style="flex:1">${esc(i.text)}</span><button class="menu_button" data-di="${esc(i.id)}">▶ Do it</button><button class="menu_button" data-dd="${esc(i.id)}" title="Not now">✕</button></div>`).join('') || '<small>No ideas right now.</small>'}`;
    };
    host.addEventListener('change', e => {
        e.stopPropagation(); const t = e.target;
        if (t.dataset.dt) { api.setDashboard(t.dataset.dt, t.checked); draw(); }
        if (t.dataset.db) { api.setDashboard(t.dataset.db, Number(t.value)); draw(); }
        if (t.dataset.dtok) { const s = api.S(); s.ai.tokensByKind = s.ai.tokensByKind || {}; const v = Number(t.value); if (v > 0) s.ai.tokensByKind[t.dataset.dtok] = v; else delete s.ai.tokensByKind[t.dataset.dtok]; api.saveSettings(); }
        if (t.dataset.dc) { api.setDashboard(t.dataset.dc, t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value); }
    });
    host.addEventListener('click', async e => {
        const p = e.target.closest('[data-dp]'); if (p) { e.stopPropagation(); api.applyContextPreset(p.dataset.dp); toastr.success(`${api.CONTEXT_PRESETS[p.dataset.dp].label} preset applied.`, 'Phone Sim'); draw(); return; }
        const i = e.target.closest('[data-di]'); if (i) { e.stopPropagation(); const idea = api.copilotIdeas().find(x => x.id === i.dataset.di); api.dismissIdea(i.dataset.di); draw(); await api.runIdea(idea); draw(); return; }
        const d = e.target.closest('[data-dd]'); if (d) { e.stopPropagation(); api.dismissIdea(d.dataset.dd); draw(); return; }
        const x = e.target.closest('[data-dx]'); if (x) { e.stopPropagation(); if (x.dataset.dx === 'askai') await api.copilotAskAI(); draw(); }
    });
    draw();
}

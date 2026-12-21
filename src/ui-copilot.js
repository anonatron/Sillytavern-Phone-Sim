// Phones manager: 🧭 Co-pilot & integrations tab (narrator injections and budgets live in 💰 Cost Center).
import { esc } from './engine.js';
import { estBadge } from './ui-budget.js';
import { getByPath } from './ui-helpers.js';

const badNum = t => String(t.value ?? '').trim() === '' || !Number.isFinite(Number(t.value));

const k = n => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n || 0));
export function renderCopilotTab(host, api, ui = {}) {
    let lastIdeas = [];
    const draw = () => {
        const s = api.S(); const est = api.turnEstimate(); const ideas = api.copilotIdeas();
        lastIdeas = Array.isArray(ideas) ? ideas.slice() : [];
        const st = api.integrationStatus(); const t = st.des.tracker;
        host.innerHTML = `
      <div class="phx-dash-top">
        <div><b>≈ ${esc(k(est.inj))} tokens</b> injected per narrator turn · up to <b>${esc(est.maxCalls)}</b> bg call${est.maxCalls === 1 ? '' : 's'}/turn${est.paused ? ' <span class="phx-badge phx-badge-warn">paused</span>' : ''}${est.worst ? ` · worst ~${esc(k(est.worst))} tok` : ''}. <small class="phx-dim">Presets, injections, caps, and usage live in Cost Center.</small></div>
        <button class="menu_button" type="button" data-dx="costs">💰 Open Cost Center</button>
      </div>
      <div class="phx-row"><h4 style="margin:0;flex:1">🔌 Integrations</h4><button class="menu_button phx-mini" type="button" data-dx="integrations">⚙ Configure</button></div>
      <div class="phx-idea">🐰 <span style="flex:1">BunnyMo: ${esc(st.bunnymo.found)} profile${st.bunnymo.found === 1 ? '' : 's'} with tags.</span></div>
      <div class="phx-idea">🔭 <span style="flex:1">TunnelVision ${st.tunnel.installed ? 'found' : 'not found'}; lorebook keywords ${st.tunnel.skipping ? 'skipped' : 'written'}.</span></div>
      <div class="phx-idea">💀 <span style="flex:1">Doom's Enhancement Suite ${st.des.installed ? 'found' : 'not found'}${t ? `: ${esc([t.time, t.date, t.weather, t.temperature, t.location].filter(Boolean).join(' · '))}${st.des.present.length ? ' · present: ' + esc(st.des.present.join(', ')) : ''}` : '.'}</span></div>
      <h4>🧭 Co-pilot</h4>
      <small>Using your levers, the phone notices good moments for phone moves: someone close who has gone quiet, outreach that is due, a rule that fits, an event idea, a quiet spot for a plot arc clue. It never reveals or rushes the plot.</small>
      <div class="phx-grid2">
        <label>Mode <select class="text_pole" data-dc="copilot.mode">${[['off', 'Off'], ['ask', 'Ask me (a note I can click)'], ['auto', 'Autopilot (runs the top idea)']].map(([v, l]) => `<option value="${v}" ${s.copilot.mode === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Check every N turns <input class="text_pole" type="number" min="1" max="50" data-dc="copilot.every" value="${esc(s.copilot.every)}"></label>
        <label>"Gone quiet" after N messages <input class="text_pole" type="number" min="2" max="200" data-dc="copilot.quietMessages" value="${esc(s.copilot.quietMessages)}"></label>
        <label class="checkbox_label"><input type="checkbox" data-dc="copilot.ai" ${s.copilot.ai ? 'checked' : ''}> Also ask the AI for ideas (one small call per check)</label>
      </div>
      <div class="phx-row"><button class="menu_button" data-dx="askai">🧭 Ask the AI for ideas now</button>${estBadge(api, 'copilot')}<button class="menu_button" data-dx="refresh">↻ Refresh</button></div>
      ${ideas.map(i => `<div class="phx-idea"><span>${esc(i.icon)}</span><span style="flex:1">${esc(i.text)}</span><button class="menu_button" data-di="${esc(i.id)}">▶ Do it</button><button class="menu_button" data-dd="${esc(i.id)}" title="Not now">✕</button></div>`).join('') || '<small>No ideas right now.</small>'}`;
    };
    const restoreDc = t => { t.value = getByPath(api.S(), t.dataset.dc) ?? getByPath(api.DEFAULTS || {}, t.dataset.dc) ?? ''; };
    host.addEventListener('change', e => {
        e.stopPropagation(); const t = e.target;
        if (t.dataset.dc) {
            if (t.type === 'number' && badNum(t)) { restoreDc(t); return; }
            api.setDashboard(t.dataset.dc, t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value);
        }
    });
    host.addEventListener('focusout', e => {
        const t = e && e.target;
        if (t && t.dataset && t.dataset.dc && t.type === 'number' && badNum(t)) restoreDc(t);
    });
    host.addEventListener('click', async e => {
        const i = e.target.closest('[data-di]'); if (i) { e.stopPropagation(); const idea = lastIdeas.find(x => x.id === i.dataset.di) || api.copilotIdeas().find(x => x.id === i.dataset.di); api.dismissIdea(i.dataset.di); draw(); if (idea) await api.runIdea(idea, { manual: true }); draw(); return; }
        const d = e.target.closest('[data-dd]'); if (d) { e.stopPropagation(); api.dismissIdea(d.dataset.dd); draw(); return; }
        const x = e.target.closest('[data-dx]');
        if (x) {
            e.stopPropagation();
            if (x.dataset.dx === 'costs') {
                if (ui && typeof ui.openTab === 'function') ui.openTab('costs', 'inject');
                else api.openManager(null, { tab: 'costs', costSub: 'inject' });
                return;
            }
            if (x.dataset.dx === 'integrations') {
                if (ui && typeof ui.openTab === 'function') ui.openTab('integrations');
                else api.openManager(null, { tab: 'integrations' });
                return;
            }
            if (x.dataset.dx === 'askai') await api.copilotAskAI({ manual: true });
            draw();
        }
    });
    draw();
}

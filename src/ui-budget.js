// 💰 Budget & calls (v4.33): every call Phone Sim can make after one of your messages, how often, what it costs at most,
// a ceiling per message, projections over several messages, Adjust proportionally, and a log of recent calls.
import { esc } from './engine.js';

const k = n => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n || 0);
const every = p => p === 1 ? 'every message' : `every ${p} messages`;

export function budgetHtml(api) {
    let b; try { b = api.budgetModel(); } catch (e) { return `<small>Open a chat to see the budget. (${esc(e.message || e)})</small>`; }
    const L = b.limit; const max = Math.max(L || 0, ...b.perTurn.map(t => t.total), 1);
    const over = L && b.worst.total > L;
    const bars = b.perTurn.map(t => `<div class="phx-bud-bar${L && t.total > L ? ' is-over' : ''}" title="Message ${t.t}: ~${t.total} tokens (${t.inT} prompt + up to ${t.outT} reply)" style="height:${Math.max(3, Math.round(t.total / max * 60))}px"></div>`).join('');
    return `<div class="phx-bud">
      <div class="phx-bud-sum${over ? ' is-over' : ''}">
        <div><b>~${k(b.after1)}</b><small>after 1 message (worst case)</small></div>
        <div><b>~${k(b.after2)}</b><small>over 2 messages</small></div>
        <div><b>~${k(b.total)}</b><small>over ${b.horizon} messages (avg ${k(b.avg)} each)</small></div>
        <div><b>${L ? k(L) : 'none'}</b><small>your ceiling per message</small></div>
      </div>
      <div class="phx-bud-chart" title="Each bar is one of your next messages: the most the phone's own calls could use after it.">${bars}${L ? `<div class="phx-bud-line" style="bottom:${Math.round(L / max * 60)}px" title="ceiling"></div>` : ''}</div>
      <small>${over ? `⚠ The busiest message (#${b.worst.t}) could use ~${b.worst.total} tokens, over your ceiling. With “wait”, the extra background calls simply run after your next message.` : L ? '✓ Every message fits your ceiling at worst case.' : 'No ceiling set: every due call runs.'} The narrator prompt also carries ~${k(b.injected)} tokens of phone context each turn (counted by your main model, not here). Spent after this message so far: ${k(b.spend.tokens)} in ${b.spend.calls} call${b.spend.calls === 1 ? '' : 's'}${b.spend.waited ? `, ${b.spend.waited} waiting` : ''}.</small>
      <div class="phx-row"><button class="menu_button" data-bud="adjust" ${L ? '' : 'disabled title="Set a ceiling first"'}>⚖ Adjust levels proportionally</button><button class="menu_button" data-bud="refresh">↻</button></div>
      <details><summary>Calls that can run after a message (${b.rows.length})</summary>
        <table class="phx-dash"><tr><th>Call</th><th>How often</th><th>Prompt</th><th>Max reply</th><th>Worst</th></tr>
        ${b.rows.map(r => `<tr><td>${esc(r.label)}${r.count > 1 ? ` <small>×${r.count}</small>` : ''}${r.note ? `<br><small class="phx-dim">${esc(r.note)}</small>` : ''}</td><td>${every(r.period)}</td><td>~${k(r.inTok)}</td><td>${r.cadence ? `${k(r.outCap)}` : `<input class="text_pole" type="number" min="100" max="200000" step="50" data-budcap="${esc(r.key)}" value="${esc(r.outCap)}" style="width:80px">`}</td><td>~${k(r.worst)}</td></tr>`).join('') || '<tr><td colspan="5"><small>No background calls are on.</small></td></tr>'}
        </table><small>Prompt sizes are averages measured in this chat (estimates until a call has run). On-request calls (texting, calls, search, app building) aren't counted here and never wait. Change how often things run in their own sections; App activity rows are edited in ⚡ Automations → 🔁 App activity. Automations due on the same message share one "combined" call.</small></details>
      <details><summary>Recent calls (${b.log.length})</summary><table class="phx-dash"><tr><th>When</th><th>Call</th><th>Prompt</th><th>Reply</th></tr>
        ${b.log.map(l => `<tr><td><small>msg ${l.turn} · ${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></td><td>${esc(l.kind)}${l.label ? ` <small>${esc(String(l.label).slice(0, 40))}</small>` : ''}</td><td>${l.waited ? '<i>waited</i>' : '~' + k(l.in)}</td><td>${l.waited ? `~${k(l.est)} est.` : '~' + k(l.out) + (l.cap ? ` / ${k(l.cap)}` : '')}</td></tr>`).join('') || '<tr><td colspan="4"><small>None yet.</small></td></tr>'}</table></details>
    </div>`;
}
export function mountBudget(host, api) {
    if (!host) return;
    const draw = () => { host.innerHTML = budgetHtml(api); };
    host.onclick = e => {
        const b = e.target.closest('[data-bud]'); if (!b) return;
        if (b.dataset.bud === 'adjust') { try { const f = api.adjustBudget(); toastr.success(f >= 1 ? 'Already under the ceiling: nothing changed.' : `Every reply cap scaled to ${Math.round(f * 100)}%.`, 'Phone Sim budget'); } catch (x) { toastr.warning(String(x.message || x), 'Phone Sim budget'); } }
        draw();
    };
    host.onchange = e => {
        const t = e.target; if (!t.dataset.budcap) return; const s = api.S(); s.ai.tokensByKind = s.ai.tokensByKind || {};
        const v = Number(t.value); if (v > 0) s.ai.tokensByKind[t.dataset.budcap] = v; else delete s.ai.tokensByKind[t.dataset.budcap]; api.saveSettings(); draw();
    };
    draw();
    return draw;
}

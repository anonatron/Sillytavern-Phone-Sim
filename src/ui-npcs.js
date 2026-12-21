/** 👥 NPCs & scene (v4.29): scene privacy, who fits right now (and why), narrator presence, off-screen life, promote. */
import { esc } from './engine.js';
import { openAiPropose, makeAlive, safeToast } from './ui-propose.js';

const RATING = { private: '🔒 Private', semi: '🚪 Semi-public', public: '🌆 Public', unknown: '❔ Unknown (treated as private)' };
export function npcPanel(M, api, { open: forceOpen = false } = {}) {
    const st = api.npcStatus(); if (!st) return ''; const ns = api.npcSettings();
    const sel = (k, cur, opts) => `<select class="text_pole" data-nset="${k}">${opts.map(([v, l]) => `<option value="${v}" ${String(cur) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    return `<details class="phx-watch phx-npcs" data-dkey="npc-panel" ${forceOpen || st.promote.length ? 'open' : ''}><summary>👥 NPCs &amp; scene${st.promote.length ? ` <b>${st.promote.length} to promote?</b>` : ''}<small> · ${esc(RATING[st.rating.rating] || st.rating.rating)} · ${st.roster} NPC${st.roster === 1 ? '' : 's'}</small></summary>
      <div class="phx-row phx-wctl">
        <label>This scene is ${sel('privacy', ns.privacy, [['auto', 'rated automatically'], ['private', 'private'], ['semi', 'semi-public'], ['public', 'public']])}</label>
        <small>Now: <b>${esc(RATING[st.rating.rating] || st.rating.rating)}</b> · ${esc(st.rating.why)}</small>
      </div>
      <div class="phx-row phx-wctl">
        <label><input type="checkbox" data-nset="enabled" ${ns.enabled ? 'checked' : ''}> Pick NPCs for phone content</label>
        <label>up to <input class="text_pole" type="number" min="0" max="10" data-nset="phoneMax" value="${esc(ns.phoneMax)}" style="width:4em"> per call</label>
        <label>Narrator hints ${sel('narrator', ns.narrator, [['auto', 'follow the style dials'], ['on', 'on'], ['off', 'off']])}</label>
        <label>max <input class="text_pole" type="number" min="1" max="3" data-nset="narratorMax" value="${esc(ns.narratorMax)}" style="width:4em"> per reply</label>
        <label title="Writes 1 short line per story day for absent core characters (no phone screens). Separate from live off-screen phone activity in Plot &amp; Automations → Automations.">Daily off-screen summary (core cast) ${sel('offscreen', ns.offscreen, [['auto', 'with Immersive'], ['on', 'on'], ['off', 'off']])}</label>
        <button type="button" class="menu_button phx-mini" data-nact="suggest-social">✨ Suggest starter NPCs &amp; networks</button>
      </div>
      <small>NPCs are people of kind “npc”: a role, places they hang out (in their profile) and networks. A quick score, with no AI call, picks the few that fit: same network, this place, in the news, mentioned lately, not used lately. They show up on phones freely. The narrator only hears “may be around” in public scenes at a place they frequent (semi-public: only people linked to those present), never in private ones. Narrator hints are ${st.narratorOn ? 'on' : 'off'} now; daily off-screen summary is ${st.offscreenOn ? 'on' : 'off'} (1 short line/day per absent core character, separate from live off-screen phone activity in Plot &amp; Automations → Automations).</small>
      <h4>Who fits right now</h4>${st.picks.length ? st.picks.map(x => `<div class="phx-witem"><b>${esc(x.name)}</b>${x.role ? ` <small>${esc(x.role)}</small>` : ''} <small>· score ${x.score} · ${esc(x.why.join(', '))}</small></div>`).join('') : '<div class="phx-note">No NPC fits this moment. Give NPCs places and networks in their profiles, or add some with the contact generator.</div>'}
      ${st.hint ? `<div class="phx-wquote"><b>Narrator sees:</b> ${esc(st.hint)}</div>` : ''}
      ${st.promote.length ? `<h4>Keeps coming back</h4>${st.promote.map(p => `<div class="phx-witem" data-nid="${esc(p.id)}">${esc(p.name)} <small>named in ${p.n} replies</small><div class="phx-row"><button class="menu_button phx-mini" data-nact="promote">⬆ Make a main character</button><button class="menu_button phx-mini" data-nact="nopromote">Keep as NPC</button></div></div>`).join('')}` : ''}
    </details>`;
}
export function npcClick(t, api) {
    const b = t.closest('[data-nact]'); if (!b || !b.closest('.phx-npcs')) return false;
    if (b.disabled) return false;
    if (b.dataset.nact === 'suggest-social') {
        const alive = makeAlive(api);
        b.disabled = true;
        return openAiPropose(api, 'setup:social', {
            title: '✨ Suggest starter NPCs, networks & groups',
            subtitle: 'Proposes networks, group chats, and starter NPCs or entities with roles, places, and areas.',
        }).then(r => alive() && !!(r && (r.applied || r.undone))).catch(err => {
            if (alive()) safeToast('error', (err && err.message) || err, api);
            return false;
        }).finally(() => { b.disabled = false; });
    }
    const id = b.closest('[data-nid]')?.dataset.nid; if (!id) return false;
    const ok = api.npcAction(b.dataset.nact, id); if (ok && b.dataset.nact === 'promote') toastr.success('Promoted to a main character.', 'Phone Sim', { timeOut: 2000, escapeHtml: true });
    return true;
}
export function npcChange(t, api) {
    const k = t.dataset.nset; if (!k) return false;
    if (t.type === 'number' && String(t.value || '').trim() === '') return true;
    const v = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Math.max(0, Number(t.value) || 0) : t.value;
    api.setDashboard('npcs.' + k, v); return true;
}

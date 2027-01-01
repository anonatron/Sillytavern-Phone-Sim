// Phones manager, v4.9: profile kind, networks, activity, outreach, AI fill, the contact generator and the Networks tab.
import { esc, safeColor } from './engine.js';
import { isSafeKey, normalizeProposal } from './ai-propose.js';
import { readProfileField } from './ai-generators.js';
import { estBadge } from './ui-budget.js';
import { HINT_LEVELS, defaultMystery, ENTITY_TYPES, KINDS, KIND_CHOICES, kindChoiceOf, setKindChoice, isBackgroundNpc, NETWORK_TYPES, CHANNELS, TARGET_MODES, FILL_FIELDS, ALL_FILL_FIELDS, NARRATIVE_FIELD_KEYS, FILL_SOURCES, defaultOutreach, defaultActivity, kindOf, kindIcon, sharedNetworks } from './profiles.js';
import { isNarrativeMasked } from './narrative-handoff.js';
import { effectiveMysteryHints, arcsForMystery, arcStatus } from './arcs.js';
import { captureUiState, restoreUiState } from './ui-helpers.js';
import { hiddenMysteryIds, isHiddenMystery, hostAliveGuard } from './ui-studio.js';
import {
    openAiPropose, hasOverriddenApiMethod, makeAlive, cloneClean, safeText, safeToast,
    isHiddenProfile, defaultNarrativeFillSources, isProfileFillFieldBlocked, filterProfileFillItems,
} from './ui-propose.js';

const ctx = () => SillyTavern.getContext();
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const getCast = (m, id) => (m && m.cast && isSafeKey(id) && hasOwn(m.cast, id)) ? m.cast[id] : null;
const badNum = t => !!(t && t.validity && t.validity.badInput) || String(t.value ?? '').trim() === '' || !Number.isFinite(Number(t.value));
const chip = (attr, val, on, label) => `<label><input type="checkbox" ${attr}="${esc(val)}" ${on ? 'checked' : ''}>${label}</label>`;

/** Kind selector + AI fill button (shown in the Character editor header). */
export function profileKindBar(c) {
    const kind = kindChoiceOf(c);
    return `<div class="phx-row"><label>Kind <select class="text_pole" data-f="kind">${KIND_CHOICES.map(([k, l]) => `<option value="${esc(k)}" ${kind === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <small style="flex:1">${esc((KIND_CHOICES.find(k => k[0] === kind) || [])[2] || '')}</small>
      <button type="button" class="menu_button phx-mini" data-act="newmystery" title="Create a new mystery profile (with optional spoiler-safe sealing)">✨ Create mystery</button>
      <button type="button" class="menu_button" data-act="aifill" title="Fill or update this profile from the story, card, lorebooks and more">✨ AI fill / update</button></div>`;
}

/** Group chats + networks blocks (People & Psychology sub-tab). */
export function profilePeopleBlocks(c, m, api, { showGroups = true } = {}) {
    const id = c.id; const nets = m.networks || []; const shared = sharedNetworks(m.cast, id);
    const gs = showGroups ? (api.buildStory().groups || []) : [];
    const mine = gs.filter(g => (g.members || []).includes(id));
    const grpHtml = showGroups ? `<details class="phx-sec" data-dkey="prof-groups:${esc(id)}" ${mine.length ? 'open' : ''}><summary><b>👥 Group chats</b> <small>in ${mine.length} of ${gs.length}</small></summary>
        <small>Tick the group chats ${esc(c.name || id)} is in. Ticking a network below adds them to every group chat linked to it; you can still untick single groups here.</small>
        <div class="phx-netlist">${gs.map(g => { const n = (M => M ? M.netsOfGroup(g.name)[0] : null)(api.state && api.state.memory); return `<div class="phx-netrow"><label class="checkbox_label"><input type="checkbox" data-ingroup="${esc(g.name)}" ${(g.members || []).includes(id) ? 'checked' : ''}><span>${esc(g.icon || '👥')} ${esc(g.name)}</span></label><small>${(g.members || []).length} members${n ? ' · from network ' + esc(n.name) : ''}</small></div>`; }).join('') || '<small>No group chats yet. Make one in the Groups tab, or from a network.</small>'}</div>
      </details>` : '';
    return `${grpHtml}
      <details class="phx-sec" data-dkey="prof-nets:${esc(id)}" ${nets.length ? 'open' : ''}><summary><b>🕸 Networks</b> <small>${Object.keys(c.networks || {}).length} · shares a network with ${shared.length}</small></summary>
        <small>Tick the networks ${esc(c.name || id)} belongs to. Members are linked automatically and receive the network’s group texts, emails, and newsletters.</small>
        <div class="phx-netlist">${nets.map(n => { const on = !!(c.networks || {})[n.id]; return `<div class="phx-netrow"><label class="checkbox_label"><input type="checkbox" data-net="${esc(n.id)}" ${on ? 'checked' : ''}><span class="phx-netdot" style="background:${esc(safeColor(n.color, '#8b5cf6'))}"></span>${esc(n.name)} <small>${esc(n.type)}</small></label>${on ? `<input class="text_pole" data-netrole="${esc(n.id)}" placeholder="role (optional)" value="${esc((c.networks[n.id] || {}).role || '')}">` : ''}</div>`; }).join('') || '<small>No networks yet.</small>'}</div>
        <div class="phx-row"><input class="text_pole" data-newnet placeholder="New network (e.g. Riverside Book Club)"><select class="text_pole" data-newnettype>${NETWORK_TYPES.map(t => `<option>${esc(t)}</option>`).join('')}</select><button type="button" class="menu_button" data-act="addnet">＋ Add and join</button></div>
        ${shared.length ? `<small>Linked through networks: ${shared.map(x => `${esc((m.cast[x.id] || {}).name || x.id)} (${esc(x.nets.join(', '))})`).join(' · ')}</small>` : ''}
      </details>`;
}

/** Entity type, Mystery, and non-hidden alter-ego note (Identity & Voice sub-tab). */
export function profileIdentityBlocks(c, m, api) {
    const id = c.id; const kind = kindOf(c); const quests = m.quests || [];
    const entHtml = kind === 'entity' ? (() => { const en = c.entity || {}; const et = ENTITY_TYPES.find(t => t[0] === en.type); return `<details class="phx-sec" data-dkey="prof-entity:${esc(id)}" open><summary><b>🏢 Entity type</b> <small>${et ? esc(et[1]) : 'not set'}</small></summary>
        <small>What this account is. The type sets its voice and the channels it uses, so admin notices, news outlets, forums and app developers each behave like themselves.</small>
        <div class="phx-grid2">
          <label>Type <select class="text_pole" data-ent="type"><option value="">(choose)</option>${ENTITY_TYPES.map(([k, l]) => `<option value="${esc(k)}" ${en.type === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          <label>Audience <input class="text_pole" data-ent="reach" value="${esc(en.reach || '')}" placeholder="e.g. all registered members, the whole city"></label>
          <label>Voice <input class="text_pole" data-ent="style" value="${esc(en.style || '')}" placeholder="${esc(et ? et[3] : 'e.g. formal and terse')}"></label>
          <label>Covers <input class="text_pole" data-ent="topics" value="${esc(en.topics || '')}" placeholder="e.g. rankings, incidents, policy changes"></label>
        </div>
        ${et ? `<div class="phx-row"><button type="button" class="menu_button" data-act="enttype">Use ${esc(et[1])} channels (${esc(et[2].join(', '))})</button></div>` : ''}
      </details>`; })() : '';
    const myHtml = kind === 'mystery' ? (() => { const y = Object.assign(defaultMystery(), c.mystery || {}); const ppl = Object.values(m.cast).filter(x => x.id !== id && ['character', 'npc'].includes(kindOf(x))); const lk = y.linkedTo && m.cast[y.linkedTo];
        const ta = (k, label, ph, rows = 2) => `<label>${label} <textarea class="text_pole" rows="${rows}" data-my="${k}" placeholder="${esc(ph)}">${esc(y[k] || '')}</textarea></label>`;
        const linkSel = `<label>Alter ego of <select class="text_pole" data-my="linkedTo"><option value="">(not known yet)</option>${ppl.map(x => `<option value="${esc(x.id)}" ${y.linkedTo === x.id ? 'selected' : ''}>${esc(x.name || x.id)}</option>`).join('')}</select></label>`;
        const revChk = `<label class="checkbox_label"><input type="checkbox" data-my="revealed" ${y.revealed ? 'checked' : ''} ${y.linkedTo ? '' : 'disabled'}> Identity revealed in the story</label>`;
        const secret = `${y.hideFromMe ? `<div class="phx-grid2">${linkSel}${revChk}</div>` : ''}${ta('truth', 'Who they really are', lk ? 'Linked: ' + (lk.name || lk.id) : 'Blank = undecided. The AI keeps it open, or develops it over time if you let it.')}
          ${ta('brief', 'Safe surface brief (non-spoiler, sent instead of raw truth)', 'Observable habits, tone, or vague boundaries only; never names the real identity.')}
          ${y.candidates && y.candidates.length ? `<small>AI is weighing: ${y.candidates.map(x => esc((m.cast[x.id] || {}).name || x.id) + (x.why ? ' (' + esc(x.why) + ')' : '')).join(' · ')}</small>` : ''}
          <div class="phx-grid2">${ta('motive', 'What they want', 'e.g. to warn someone without being traced')}${ta('endgame', 'Where it is heading', 'e.g. a reveal at the gala')}${ta('knows', 'What they know that they shouldn\'t', '')}${ta('nextHint', 'Next clue to weave in', 'Filled by the AI; used once, then moved to the clue list')}</div>
          ${ta('clues', 'Clues given so far', 'Added automatically as clues are used', 2)}`;
        const sumLabel = y.revealed && lk ? 'revealed: ' + esc(lk.name || lk.id) : y.hideFromMe ? 'hidden (spoiler-safe)' : lk ? 'linked (secret)' : y.decide === 'ai' ? 'identity develops over time' : 'you decide';
        return `<details class="phx-sec" data-dkey="prof-mystery:${esc(id)}" open><summary><b>🎭 Mystery</b> <small>${sumLabel}</small></summary>
        <small>An anonymous sender or hidden agent. Their messages stay in their own thread and voice. Raw truth stays withheld unless “Send raw secrets” is on; compile a safe brief so the AI keeps the mystery alive without leaking it.</small>
        <div class="phx-grid2">
          ${y.hideFromMe ? '' : linkSel}
          <label>Who decides the identity <select class="text_pole" data-my="decide"><option value="ai" ${y.decide !== 'me' ? 'selected' : ''}>The AI develops it over time</option><option value="me" ${y.decide === 'me' ? 'selected' : ''}>I write it</option></select></label>
          <label>Hints <select class="text_pole" data-my="hints">${HINT_LEVELS.map(([k, l, d]) => `<option value="${esc(k)}" title="${esc(d)}" ${y.hints === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          <label>Re-plan every N messages they send (0 = only when I ask) <input class="text_pole" type="number" min="0" max="100" data-my="developEvery" value="${esc(y.developEvery)}"></label>
          <label>How they write <input class="text_pole" data-my="voice" value="${esc(y.voice || '')}" placeholder="e.g. lowercase, no punctuation, never uses names"></label>
          <label>Linked plot arc <select class="text_pole" data-my="arcId"><option value="">(none)</option>${quests.map(q => `<option value="${esc(q.id)}" ${(y.arcId || '') === q.id ? 'selected' : ''}>${esc(q.name || q.id)}</option>`).join('')}</select></label>
          <label class="checkbox_label"><input type="checkbox" data-my="hideFromMe" ${y.hideFromMe ? 'checked' : ''}> Keep it a mystery to me too</label>
          ${y.hideFromMe ? '' : revChk}
        </div>
        ${(() => { const eff = effectiveMysteryHints(m, c); const synced = arcsForMystery(m, id).filter(q => q.syncMysteryPace && arcStatus(q) !== 'resolved'); return synced.length ? `<small class="phx-dim">Effective hint pace: <b>${esc(eff)}</b> (synced from ${esc(synced.map(q => q.name || q.id).join(', '))}${y.hints === 'none' ? '; muted because Hints is set to none' : ''}).</small>` : ''; })()}
        ${y.hideFromMe ? `<details class="phx-spoiler"><summary>Show spoilers</summary>${secret}</details>` : secret}
        <div class="phx-row"><button type="button" class="menu_button" data-act="mydevelop">✨ Develop now</button>${estBadge(api, 'mystery')}<button type="button" class="menu_button" data-act="mybrief">✨ Compile safe brief</button><small>${esc(y.sent || 0)} sent${y.log && y.log.length && !y.hideFromMe ? ' · last: ' + esc(y.log[y.log.length - 1].note || '') : ''}</small></div>
      </details>`; })() : '';
    const alt = Object.values(m.cast).filter(x => kindOf(x) === 'mystery' && x.mystery && x.mystery.linkedTo === id && !x.mystery.hideFromMe);
    const altHtml = alt.length ? `<small>🎭 Secretly also: ${alt.map(x => esc(x.name || x.id) + (x.mystery.revealed ? ' (revealed)' : ' (hidden from the story)')).join(', ')}</small>` : '';
    return `${entHtml}${myHtml}${altHtml}`;
}

/** Activity, Character Memories (even when hasPhone is false), off-screen life, and Outreach (Autonomy & Memories sub-tab). */
export function profileAutonomyBlocks(c, m, api) {
    const id = c.id; const kind = kindOf(c); const nets = m.networks || [];
    const act = Object.assign(defaultActivity(), c.activity || {});
    const o = Object.assign(defaultOutreach(), c.outreach || {});
    const others = Object.values(m.cast).filter(x => x.id !== id && x.hasPhone !== false && kindOf(x) !== 'entity');
    const quests = m.quests || [], events = m.events || [];
    const slider = (k, label) => `<label>${label} <input type="range" min="0" max="100" step="5" data-actlvl="${k}" value="${esc(act[k])}"> <small data-actval="${k}">${esc(act[k])}%</small></label>`;
    return `
      ${['character', 'npc'].includes(kind) && !isBackgroundNpc(c) ? (() => { const mm = Object.assign({ on: false, tokens: 400 }, c.memories || {}); return `<details class="phx-sec" data-dkey="prof-mem:${esc(id)}" ${mm.on ? 'open' : ''}><summary><b>🧠 Memories</b> <small>${mm.on ? 'on · up to ' + esc(mm.tokens) + ' tokens a run' : 'off'}</small></summary>
        <small>Writes short lorebook entries of what ${esc(c.name || id)} remembers about scenes they were physically in, in their own biased view (works even without a phone). Timing and approvals live in <button type="button" class="phx-sw-link" data-jump="continuity:memories">Continuity &amp; Lore → Character Memories</button>.</small>
        <div class="phx-grid2"><label class="checkbox_label"><input type="checkbox" data-mem="on" ${mm.on ? 'checked' : ''}> Remember scenes for ${esc(c.name || id)}</label>
        <label>Token limit per run <input class="text_pole" type="number" min="100" max="3000" step="50" data-mem="tokens" value="${esc(mm.tokens)}"></label></div>
      </details>`; })() : ''}
      ${kind === 'character' ? `<label class="checkbox_label"><input type="checkbox" data-offlife ${c.offLifeOff ? '' : 'checked'}> 🌒 Include in off-screen life <small>(${c.hasPhone === false ? 'daily off-screen summaries' : 'live off-screen phones & daily summaries'}, set in Plot &amp; Automations → Automations)</small></label>` : ''}
      <details class="phx-sec" data-dkey="prof-act:${esc(id)}"><summary><b>📶 Activity</b> <small>how often they show up in shared spaces</small></summary>
        <div class="phx-grid2">${slider('groups', 'Joins group chats')}${slider('social', 'Posts and comments on social')}${slider('reacts', 'Reacts to texts and posts')}</div>
        <small>Used as hints for the phone AI. Exact conditions live in Plot &amp; Automations → Automations.</small>
      </details>
      <details class="phx-sec" data-dkey="prof-outreach:${esc(id)}" ${o.enabled ? 'open' : ''}><summary><b>📤 ${kind === 'character' ? 'Outreach' : 'Presence and outreach'}</b> <small>${o.enabled ? `on · ${o.schedule === 'every' ? (Number(o.every) === 1 ? 'every turn' : 'every ' + esc(o.every) + ' turns') : esc(o.chance) + '% per turn'} · ${esc(api.outreachStatus(id))}` : 'off'}</small></summary>
        <label class="checkbox_label"><input type="checkbox" data-o="enabled" ${o.enabled ? 'checked' : ''}> ${esc(c.name || id)} ${kind === 'character' ? 'reaches out on their own' : 'keeps posting, messaging and replying on their own'}</label>
        <small>When they are not in the current scene they act from their own life and only know what they have seen, heard or read in public news.</small>
        <div class="phx-grid2">
          <label>Schedule <select class="text_pole" data-o="schedule"><option value="chance" ${o.schedule !== 'every' ? 'selected' : ''}>A chance each turn</option><option value="every" ${o.schedule === 'every' ? 'selected' : ''}>Every N turns</option></select></label>
          ${o.schedule === 'every' ? `<label>Every (turns) <input class="text_pole" type="number" min="1" max="200" data-o="every" value="${esc(o.every)}"></label>` : `<label>Chance per turn (%) <input class="text_pole" type="number" min="0" max="100" data-o="chance" value="${esc(o.chance)}"></label>`}
          <label class="checkbox_label"><input type="checkbox" data-o="images" ${o.images ? 'checked' : ''}> Include a picture</label>
          <label>Tokens per send (0 = default) <input class="text_pole" type="number" min="0" max="6000" step="100" data-o="tokens" value="${esc(o.tokens || 0)}"></label>
          <label>At most per story day (0 = no limit) <input class="text_pole" type="number" min="0" max="20" data-o="perDay" value="${esc(o.perDay)}"></label>
          ${o.schedule === 'every' ? '' : `<label>Wait at least (turns) <input class="text_pole" type="number" min="0" max="100" data-o="cooldownTurns" value="${esc(o.cooldownTurns)}"></label>`}
          <label>Quiet hours <span class="phx-row"><input class="text_pole" data-o="quietFrom" value="${esc(o.quietFrom)}" style="width:70px"> to <input class="text_pole" data-o="quietTo" value="${esc(o.quietTo)}" style="width:70px"></span></label>
        </div>
        <label>Channels <span class="phx-chips">${CHANNELS.map(([k, l]) => chip('data-och', k, (o.channels || []).includes(k), esc(l))).join('')}</span></label>
        ${(o.channels || []).includes('appupdate') ? `<label>Which app <select class="text_pole" data-o="app"><option value="">(its own, AI picks)</option>${((api.library && api.library().apps) || []).map(a => `<option value="${esc(a.id)}" ${o.app === a.id ? 'selected' : ''}>${esc(a.icon || '')} ${esc(a.label || a.id)}</option>`).join('')}</select></label>` : ''}
        <label>Sends to <select class="text_pole" data-o="target">${TARGET_MODES.map(([k, l]) => `<option value="${esc(k)}" ${o.target === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        ${o.target === 'networks' ? `<label>Which networks <small>(none ticked = all of theirs)</small><span class="phx-chips">${Object.keys(c.networks || {}).map(n => chip('data-onet', n, (o.nets || []).includes(n), esc((nets.find(x => x.id === n) || {}).name || n))).join('') || '<small>Join a network first.</small>'}</span></label>` : ''}
        ${o.target === 'picked' ? `<label>People <span class="phx-chips">${others.map(x => chip('data-opick', x.id, (o.picked || []).includes(x.id), esc(x.name || x.id))).join('') || '<small>No one with a phone yet.</small>'}</span></label>` : ''}
        <label>What they send <textarea class="text_pole" rows="2" data-o="prompt" placeholder="Blank = routine outreach that fits who they are. E.g. Monthly club newsletter with upcoming meetups and new postings; reminders before events.">${esc(o.prompt || '')}</textarea></label>
        <details data-dkey="prof-outreach-cond:${esc(id)}"><summary>Conditions and links</summary>
          <div class="phx-grid2">
            <label>Only when the scene mentions <small>(comma, /regex/)</small><input class="text_pole" data-o="requireKeywords" value="${esc(o.requireKeywords)}"></label>
            <label>Only while flag is set <input class="text_pole" data-o="requireFlag" value="${esc(o.requireFlag)}"></label>
            <label>Only while plot arc is active <select class="text_pole" data-o="requireQuest"><option value="">(any)</option>${quests.map(q => `<option value="${esc(q.id)}" ${o.requireQuest === q.id ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</select></label>
            <label>Only after event fired <select class="text_pole" data-o="requireEvent"><option value="">(any)</option>${events.map(e => `<option value="${esc(e.id)}" ${o.requireEvent === e.id ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>
            <label>Ask first? <select class="text_pole" data-o="mode">${[['', 'Use the global setting'], ['surprise', 'No, send silently'], ['approve', 'Yes, ask before sending']].map(([k, l]) => `<option value="${k}" ${o.mode === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          </div>
        </details>
        <div class="phx-row"><button type="button" class="menu_button" data-act="outnow">📤 Send one now</button>${estBadge(api, 'outreach', { fallbackCap: o.tokens || 0, preferFallback: Number(o.tokens) > 0 })}${c.outreach ? `<button type="button" class="menu_button phx-mini" data-autowhy="outreach|${esc(id)}">❓ Why didn’t this fire?</button>` : ''}<small>Sent ${esc(o.state && o.state.runs ? o.state.runs : 0)} so far in this chat.</small></div>
        <div data-why-slot="outreach"></div>
      </details>`;
}

/** Combined profile blocks (kept for backward compatibility). */
export function profileSection(c, m, api) {
    return `<div class="phx-prof">${profileKindBar(c)}${profilePeopleBlocks(c, m, api)}${profileIdentityBlocks(c, m, api)}${profileAutonomyBlocks(c, m, api)}</div>`;
}

/** change events for the blocks above. Returns true when handled. */
export function profileChange(t, c, M, api) {
    if (t.dataset.ingroup !== undefined) { const g = ((api && api.buildStory().groups) || []).find(x => x.name === t.dataset.ingroup) || (M.mem.groups || []).find(x => x.name === t.dataset.ingroup); if (g) M.setInGroup(c.id, g, t.checked); return 'redraw'; }
    if (t.dataset.net !== undefined) { if (t.checked) M.join(c.id, t.dataset.net, ''); else M.leave(c.id, t.dataset.net); return 'redraw'; }
    if (t.dataset.netrole !== undefined) { M.join(c.id, t.dataset.netrole, t.value.trim()); return true; }
    if (t.dataset.actlvl !== undefined) {
        const k = t.dataset.actlvl;
        if (BAD_KEYS.has(k) || !isSafeKey(k)) return false;
        c.activity = Object.assign(defaultActivity(), c.activity || {}, { [k]: Number(t.value) });
        const lbl = typeof t.closest === 'function' ? t.closest('label') : null;
        const v = lbl && lbl.querySelector('[data-actval]');
        if (v) v.textContent = t.value + '%';
        return true;
    }
    const o = () => (c.outreach = Object.assign(defaultOutreach(), c.outreach || {}));
    if (t.dataset.o !== undefined) {
        const k = t.dataset.o;
        if (BAD_KEYS.has(k)) return false;
        if (t.type === 'number' && badNum(t)) { const curO = Object.assign(defaultOutreach(), c.outreach || {}); t.value = curO[k] ?? 0; return false; }
        o()[k] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
        return ['enabled', 'target', 'schedule'].includes(k) ? 'redraw' : true;
    }
    if (t.dataset.och !== undefined) { const set = new Set(o().channels || []); t.checked ? set.add(t.dataset.och) : set.delete(t.dataset.och); c.outreach.channels = [...set]; return t.dataset.och === 'appupdate' ? 'redraw' : true; }
    if (t.dataset.mem !== undefined) {
        if (BAD_KEYS.has(t.dataset.mem)) return false;
        if (t.type !== 'checkbox' && badNum(t)) { t.value = (c.memories && c.memories.tokens) ?? 400; return false; }
        c.memories = Object.assign({ on: false, tokens: 400 }, c.memories || {}, { [t.dataset.mem]: t.type === 'checkbox' ? t.checked : Number(t.value) || 400 });
        return t.dataset.mem === 'on' ? 'redraw' : true;
    }
    if (t.dataset.my !== undefined) {
        const k = t.dataset.my;
        if (BAD_KEYS.has(k)) return false;
        if (t.type === 'number' && badNum(t)) { const curY = Object.assign(defaultMystery(), c.mystery || {}); t.value = curY[k] ?? 0; return false; }
        const y = c.mystery = Object.assign(defaultMystery(), c.mystery || {});
        if (k === 'arcId') {
            const prev = y.arcId || '';
            if (prev && prev !== t.value) { const pq = (M.mem.quests || []).find(q => q && q.id === prev); if (pq && Array.isArray(pq.linkedMysteries)) pq.linkedMysteries = pq.linkedMysteries.filter(x => x !== c.id); }
            if (t.value) { const nq = (M.mem.quests || []).find(q => q && q.id === t.value); if (nq) nq.linkedMysteries = [...new Set([...(nq.linkedMysteries || []), c.id])]; }
        }
        y[k] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
        if (k === 'linkedTo' && !t.value) y.revealed = false;
        return ['linkedTo', 'decide', 'hideFromMe', 'revealed', 'arcId', 'hints'].includes(k) ? 'redraw' : true;
    }
    if (t.dataset.ent !== undefined) {
        const k = t.dataset.ent;
        if (BAD_KEYS.has(k) || !isSafeKey(k)) return false;
        c.entity = Object.assign({}, c.entity || {}, { [k]: t.value });
        return k === 'type' ? 'redraw' : true;
    }
    if (t.hasAttribute && t.hasAttribute('data-offlife')) { c.offLifeOff = !t.checked; return true; }
    if (t.dataset.onet !== undefined) { const set = new Set(o().nets || []); t.checked ? set.add(t.dataset.onet) : set.delete(t.dataset.onet); c.outreach.nets = [...set]; return true; }
    if (t.dataset.opick !== undefined) { const set = new Set(o().picked || []); t.checked ? set.add(t.dataset.opick) : set.delete(t.dataset.opick); c.outreach.picked = [...set]; return true; }
    if (t.dataset.f === 'kind') { setKindChoice(c, t.value); if (t.value === 'bgnpc') return 'redraw'; if (t.value === 'entity' || t.value === 'mystery') c.hasPhone = false; if (t.value === 'mystery') { c.mystery = Object.assign(defaultMystery(), c.mystery || {}); if (!c.outreach) c.outreach = Object.assign(defaultOutreach(), { target: 'pov' }); } return 'redraw'; }
    return false;
}

/** click actions for the blocks above. Returns true when handled. */
export async function profileClick(a, root, sel, M, api, redraw, btn = null) {
    if (a === 'enttype') { const c = getCast(M && M.mem, sel); const et = c && ENTITY_TYPES.find(t => t[0] === (c.entity || {}).type); if (!et) return true; c.outreach = Object.assign(defaultOutreach(), c.outreach || {}, { channels: [...et[2]] }); M.save(); redraw(); return true; }
    const alive = makeAlive(api);
    const runGuarded = async (fn, aboutIds = null) => {
        const b = btn || (root && typeof root.querySelector === 'function' && isSafeKey(a) ? root.querySelector(`[data-act="${a}"]`) : null);
        if (b && b.disabled) return true;
        if (b) b.disabled = true;
        try { await fn(); }
        catch (err) { if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds }); }
        finally { if (b) b.disabled = false; }
        return true;
    };
    const selAbout = sel ? hiddenMysteryIds(M && M.mem, [sel]) : null;
    if (a === 'mydevelop' && sel) {
        return runGuarded(async () => { await api.developMystery(sel, { manual: true }); if (alive()) redraw(); }, selAbout);
    }
    if (a === 'mybrief' && sel) {
        return runGuarded(async () => {
            if (!hasOverriddenApiMethod(api, 'compileSecretBrief') && api.propose && typeof api.propose.run === 'function') {
                const r = await openAiPropose(api, 'secretBrief', {
                    title: '✨ Compile safe mystery brief',
                    subtitle: 'Turns hidden mystery truth into a non-spoiler behavioural cue with leak checks.',
                    target: 'mystery',
                    charId: sel,
                    aboutIds: [sel],
                });
                if (alive() && r && (r.applied || r.undone)) redraw();
                return;
            }
            const brief = await api.compileSecretBrief(sel, { target: 'mystery' });
            if (alive() && brief) { toastr.success('Safe surface brief compiled.', '🎭 Phone Sim', { escapeHtml: true }); redraw(); }
        }, selAbout);
    }
    if (a === 'newmystery') {
        return runGuarded(async () => {
            const r = await openAiPropose(api, 'mystery', {
                title: '✨ Create mystery profile',
                subtitle: 'Draft an anonymous sender or hidden agent. Enable “Keep it a mystery to me too” to seal spoilers.',
                hideFromMe: true,
            });
            if (alive() && r && (r.applied || r.undone)) redraw();
        });
    }
    if (a === 'addnet') {
        const name = root.querySelector('[data-newnet]').value.trim(); if (!name) return true;
        const n = M.setNetwork({ name, type: root.querySelector('[data-newnettype]').value }); if (n && sel) M.join(sel, n.id, '');
        M.save(); api.rebuildEngine(); redraw(); return true;
    }
    if (a === 'outnow' && sel) { await api.sendOutreach(sel, { manual: true }); if (alive()) redraw(); return true; }
    if (a === 'aifill' && sel) {
        return runGuarded(async () => { await openFillPopup(sel, api); if (alive()) redraw(); }, selAbout);
    }
    if (a === 'gencontacts') { await openContactsPopup(api); if (alive()) redraw(); return true; }
    return false;
}

/* ------------------------------------------------------------------ AI fill popup */
const FILL_FIELD_TYPE = Object.assign(Object.create(null), {
    name: 'text', handle: 'text', emoji: 'text', role: 'text', places: 'text', area: 'text',
    kind: 'select', bio: 'textarea', texting: 'textarea', look: 'textarea',
    outer: 'textarea', inner: 'textarea', secrets: 'textarea',
    voice: 'textarea', demeanor: 'textarea', proseStyle: 'textarea', internalWorld: 'textarea',
    blindSpots: 'textarea', selfImage: 'textarea', lens: 'textarea', quirks: 'textarea',
    aliases: 'aliases', tags: 'tags', bubbles: 'bubbles', networks: 'networks',
    activity: 'activity', outreach: 'outreach', beliefs: 'beliefs', work: 'work',
    entity: 'entity', secret: 'secret', memories: 'memories', offLifeOff: 'boolean',
    rel: 'kv', num: 'kv', nick: 'kv',
});
const NARRATIVE_KEY_SET = new Set(NARRATIVE_FIELD_KEYS);
const FILL_LABEL = new Map(ALL_FILL_FIELDS);

export async function openFillPopup(id, api, opt = {}) {
    const M = api.state.memory; const m = M && M.mem; const c = getCast(m, id); if (!c) return null;
    const o = (opt && typeof opt === 'object') ? opt : {};
    const kind = kindOf(c);
    const narrativeMode = o.narrativeMode === true;
    const includeNarrative = !isNarrativeMasked(c, { id });
    const includeTexting = !isHiddenProfile(c) && !isHiddenMystery(c) && !(narrativeMode && !includeNarrative);
    const about = hiddenMysteryIds(m, [id]);
    const safeName = safeText(m, c.name || id, { aboutIds: about, includeSecretNames: true });
    const rawDefault = Array.isArray(o.fields)
        ? o.fields.slice()
        : FILL_FIELDS.map(([k]) => k).filter(k => k !== 'name' && k !== 'secret' && !(k === 'outreach' && kind === 'character') && !(k === 'entity' && kind !== 'entity'));
    const defaultFields = rawDefault.filter(k => (includeNarrative || !NARRATIVE_KEY_SET.has(k)) && (includeTexting || k !== 'texting'));
    if ((!includeNarrative && narrativeMode) || (Array.isArray(o.fields) && o.fields.length > 0 && !defaultFields.length)) {
        safeToast('info', 'Narrative voice fields are unavailable for this profile.', api);
        return null;
    }
    const optSources = Array.isArray(o.sources) ? o.sources.slice() : undefined;
    const title = (typeof o.title === 'string' && o.title.trim())
        ? safeText(m, o.title.trim(), { aboutIds: about, includeSecretNames: true })
        : `✨ AI fill / update: ${safeName}`;
    const hasCustomSub = typeof o.subtitle === 'string' && o.subtitle.trim().length > 0;
    const subtitle = hasCustomSub
        ? safeText(m, o.subtitle.trim(), { aboutIds: about, includeSecretNames: true })
        : 'Pick sources and fields, check the live token estimate, then review typed diffs before applying.';
    const useLegacy = hasOverriddenApiMethod(api, 'fillProfile')
        || hasOverriddenApiMethod(api, 'applyProfile')
        || !(api.propose && typeof api.propose.run === 'function');
    if (!useLegacy) {
        return openAiPropose(api, 'profileFill', {
            title,
            subtitle,
            id,
            charId: id,
            fields: defaultFields,
            includeNarrative,
            narrativeMode,
            sources: optSources,
            direction: o.direction || '',
            aboutIds: [id],
        });
    }
    const alive = makeAlive(api);
    const checkedSources = new Set(Array.isArray(o.sources) ? o.sources : defaultNarrativeFillSources(api));
    const fieldList = (includeNarrative ? ALL_FILL_FIELDS : FILL_FIELDS).filter(([k]) => includeTexting || k !== 'texting');
    const box = document.createElement('div'); box.className = 'phx-fill';
    box.innerHTML = `<h3>${esc(title)}</h3>${hasCustomSub ? `<small class="phx-dim">${esc(subtitle)}</small>` : ''}${estBadge(api, 'profiles')}
      <b>Read from</b><div class="phx-chips">${FILL_SOURCES.map(([k, l]) => chip('data-src', k, checkedSources.has(k), esc(l))).join('')}</div><small class="phx-dim">By default the AI reads who they are in the world (card, their lorebook entries, world sheet), not this chat. Tick the story or phone history to include this chat.</small>
      <b>Fields</b> <small>(only these are proposed; you choose what to keep next)</small><div class="phx-chips">${fieldList.map(([k, l]) => chip('data-fld', k, defaultFields.includes(k), esc(l))).join('')}</div>
      <label>Your direction (optional) <textarea class="text_pole" rows="2" data-fp data-no-assist="1" placeholder="e.g. She's the café's cheerful manager; make her texts formal.">${esc(o.direction || '')}</textarea></label>`;
    const ok = await ctx().callGenericPopup(box, ctx().POPUP_TYPE.CONFIRM, '', { okButton: 'Ask the AI', cancelButton: 'Cancel', wide: true, allowVerticalScrolling: true });
    if (!ok || !alive()) return null;
    const liveM = api.state && api.state.memory ? api.state.memory.mem : null;
    const liveC = getCast(liveM, id);
    if (!liveC) return null;
    const liveNarrOk = !isNarrativeMasked(liveC, { id });
    if (narrativeMode && !liveNarrOk) {
        safeToast('info', 'Narrative voice fields are unavailable for this profile.', api);
        return null;
    }
    const liveTxtOk = !isHiddenProfile(liveC) && !isHiddenMystery(liveC) && !(narrativeMode && !liveNarrOk);
    const sources = Object.fromEntries([...box.querySelectorAll('[data-src]')].map(x => [x.dataset.src, x.checked]));
    const rawPicked = [...box.querySelectorAll('[data-fld]:checked')].map(x => x.dataset.fld);
    const fields = rawPicked.filter(k => (liveNarrOk || !NARRATIVE_KEY_SET.has(k)) && (liveTxtOk || k !== 'texting'));
    if (!fields.length && (rawPicked.length > 0 || (Array.isArray(o.fields) && o.fields.length))) return null;
    const fillOpts = { sources, fields, prompt: box.querySelector('[data-fp]').value.trim() };
    if (narrativeMode) fillOpts.narrativeMode = true;
    const res = await api.fillProfile(id, fillOpts);
    if (!res || !alive()) return null;
    return reviewFill(id, res, api, { narrativeMode });
}

/** Review a `fillProfile` result (or pre-built proposal) using typed `openAiPropose` controls (no raw JSON). */
export async function reviewFill(id, res, api, opt = {}) {
    const M = api.state.memory;
    const m = M && M.mem;
    const c = getCast(m, id);
    if (!c || !res) return null;
    const o = (opt && typeof opt === 'object') ? opt : {};
    const narrativeMode = o.narrativeMode === true
        || res.narrativeMode === true
        || !!(res.meta && typeof res.meta === 'object' && res.meta.narrativeMode === true)
        || !!(res.proposal && res.proposal.meta && typeof res.proposal.meta === 'object' && res.proposal.meta.narrativeMode === true);
    const narrMasked = isNarrativeMasked(c, { id });
    const hidden = isHiddenProfile(c) || isHiddenMystery(c);
    const about = hiddenMysteryIds(m, [id]);
    const safeName = safeText(m, c.name || id, { aboutIds: about, includeSecretNames: true });
    const warns = Array.isArray(res.warnings) ? res.warnings.filter(w => typeof w === 'string' && w.trim()) : [];
    if (narrativeMode && narrMasked) {
        if (warns.length) safeToast('warning', warns.join(' '), api, { aboutIds: about });
        else safeToast('info', 'Narrative voice fields are unavailable for this profile.', api, { aboutIds: about });
        return null;
    }
    if (res.proposal && Array.isArray(res.proposal.items) && !hasOverriddenApiMethod(api, 'applyProfile')) {
        const origItems = res.proposal.items;
        const filteredItems = filterProfileFillItems(origItems, m, {
            kind: 'profileFill',
            targetId: id,
            narrativeMode,
            allowNarrative: !narrMasked,
        });
        const rawPropWarns = Array.isArray(res.proposal.warnings) ? res.proposal.warnings : [];
        const propWarns = rawPropWarns.filter(w => typeof w === 'string' && w.trim());
        const mergedWarns = [...propWarns, ...warns.filter(w => !propWarns.includes(w))];
        if (!filteredItems.length && (origItems.length > 0 || mergedWarns.length > 0 || narrMasked || hidden)) {
            if (mergedWarns.length) safeToast('warning', mergedWarns.join(' '), api, { aboutIds: about });
            else safeToast('info', 'The AI had nothing to add.', api, { aboutIds: about });
            return null;
        }
        const nextProposal = (filteredItems.length === origItems.length && mergedWarns.length === rawPropWarns.length)
            ? res.proposal
            : Object.assign({}, res.proposal, { items: filteredItems, warnings: mergedWarns });
        return openAiPropose(api, 'profileFill', {
            title: `✨ Keep which values? — ${safeName}`,
            proposal: nextProposal,
            noRerun: true,
            id,
            charId: id,
            narrativeMode,
            aboutIds: [id],
        });
    }
    const rawFields = (res.fields && typeof res.fields === 'object') ? res.fields : {};
    const keys = Object.keys(rawFields).filter(k => isSafeKey(k) && rawFields[k] != null && !isProfileFillFieldBlocked(c, id, k, { narrativeMode, allowNarrative: !narrMasked }));
    if (!keys.length) {
        if (warns.length) safeToast('warning', warns.join(' '), api, { aboutIds: about });
        else toastr.info('The AI had nothing to add.', 'Phone Sim', { escapeHtml: true });
        return null;
    }
    const unsure = new Set(Array.isArray(res.unsure) ? res.unsure : []);
    const items = keys.map(k => {
        const isNarr = NARRATIVE_KEY_SET.has(k);
        const type = FILL_FIELD_TYPE[k] || (typeof rawFields[k] === 'boolean' ? 'boolean' : (typeof rawFields[k] === 'number' ? 'number' : (Array.isArray(rawFields[k]) ? 'list' : (typeof rawFields[k] === 'object' ? 'record' : 'text'))));
        const meta = { charId: id };
        if (k === 'num') meta.valueType = 'boolean';
        if (k === 'rel') meta.valueType = 'rel';
        let nowVal = null;
        if (isNarr) {
            nowVal = (c.narrative && typeof c.narrative === 'object' && hasOwn(c.narrative, k) && typeof c.narrative[k] === 'string') ? c.narrative[k] : '';
        } else {
            try { nowVal = readProfileField(c, k); } catch (_e) { nowVal = null; }
        }
        const guess = unsure.has(k);
        const item = {
            id: k,
            key: k,
            label: FILL_LABEL.get(k) || k,
            type,
            now: cloneClean(nowVal),
            proposed: cloneClean(rawFields[k]),
            checked: !guess,
            guess,
            options: k === 'kind' ? KINDS.map(([v, l]) => [v, l]) : [],
            meta,
        };
        if (isNarr) item.group = 'Narrative Voice & POV';
        return item;
    });
    const proposal = normalizeProposal({
        kind: 'profileFill',
        title: `Keep which values? — ${safeName}`,
        why: res.why || '',
        warnings: warns,
        items,
    });
    const applyAlive = makeAlive(api);
    return openAiPropose(api, 'profileFill', {
        title: `Keep which values? — ${safeName}`,
        proposal,
        noRerun: true,
        confirmOnOk: true,
        id,
        charId: id,
        narrativeMode,
        aboutIds: [id],
        apply: async ({ items: chosen }) => {
            if (!applyAlive()) return { ok: false, aborted: true, appliedCount: 0, undoId: '' };
            const liveM = api.state && api.state.memory ? api.state.memory.mem : null;
            const liveC = getCast(liveM, id);
            if (!liveC) return { ok: false, appliedCount: 0, error: 'Profile not found.' };
            const liveNarrOk = !isNarrativeMasked(liveC, { id });
            const vals = {};
            for (const it of chosen) {
                if (!it || !isSafeKey(it.key)) continue;
                if (isProfileFillFieldBlocked(liveC, id, it.key, { narrativeMode, allowNarrative: liveNarrOk })) continue;
                vals[it.key] = cloneClean(it.proposed);
            }
            const valKeys = Object.keys(vals);
            if (!valKeys.length) {
                return { ok: false, appliedCount: 0, error: 'Selected fields are no longer available for this profile.' };
            }
            const applied = narrativeMode
                ? await api.applyProfile(id, vals, { narrativeMode: true })
                : await api.applyProfile(id, vals);
            const appliedCount = (typeof applied === 'number' && Number.isFinite(applied)) ? applied : valKeys.length;
            return { ok: true, appliedCount, undoId: '' };
        },
    });
}

/* ------------------------------------------------------------------ contact generator */
export async function openContactsPopup(api) {
    const M = api.state.memory; const s = api.S();
    const box = document.createElement('div'); box.className = 'phx-fill';
    box.innerHTML = `<h3>🎲 Generate contacts</h3>${estBadge(api, 'profiles')}<small>Businesses, organisations, admin accounts and minor NPCs that text, email, post and send newsletters. Each becomes a profile you can edit.</small>
      <div class="phx-grid2">
        <label>Kind <select class="text_pole" data-gc="kind"><option value="mix">Mix</option><option value="entity">Entities (businesses, groups)</option><option value="npc">Minor NPCs</option></select></label>
        <label>How many <input class="text_pole" type="number" min="1" max="15" data-gc="count" value="${esc(s.outreach.contactsCount || 5)}"></label>
        <label>For network <select class="text_pole" data-gc="network"><option value="">(any / let the AI decide)</option>${(M.mem.networks || []).map(n => `<option value="${esc(n.id)}">${esc(n.name)}</option>`).join('')}</select></label>
        <label>How <select class="text_pole" data-gc="mode"><option value="suggest">✨ Suggest: show me a list to pick from</option><option value="generate">⚡ Generate: add them all now</option></select></label>
      </div>
      <label>Direction (optional) <textarea class="text_pole" rows="2" data-gc="prompt" placeholder="e.g. the club's admin account, a ramen delivery app, two nosy neighbours"></textarea></label>`;
    const ok = await ctx().callGenericPopup(box, ctx().POPUP_TYPE.CONFIRM, '', { okButton: 'Go', cancelButton: 'Cancel', wide: true, allowVerticalScrolling: true });
    if (!ok) return [];
    const v = k => box.querySelector(`[data-gc="${k}"]`).value;
    const list = await api.generateContacts({ kind: v('kind'), count: Number(v('count')) || 5, network: v('network'), prompt: v('prompt').trim() });
    if (!list.length) { toastr.info('No contacts came back.', 'Phone Sim', { escapeHtml: true }); return []; }
    let keep = list;
    if (v('mode') === 'suggest') {
        const pick = document.createElement('div'); pick.className = 'phx-fill';
        pick.innerHTML = `<h3>Keep which contacts?</h3>${list.map((x, i) => `<div class="phx-fillrow"><label class="checkbox_label"><input type="checkbox" data-gk="${i}" checked>${x.kind === 'entity' ? '🏢' : '🧍'} <b>${esc(x.name || x.id)}</b> <small>@${esc(x.handle || x.id)}</small></label>
          <small>${esc(x.bio || '')}${x.why ? ' · ' + esc(x.why) : ''}</small>
          <small>${(x.networks || []).map(n => esc(n.name || n.id || n)).join(', ')}${x.outreach && x.outreach.enabled ? ` · reaches out: ${esc((x.outreach.channels || []).join('/'))} – ${esc(x.outreach.prompt || '')}` : ''}</small>
          <label class="checkbox_label"><input type="checkbox" data-gko="${i}" ${x.outreach && x.outreach.enabled ? 'checked' : ''}> switch outreach on</label></div>`).join('')}`;
        const ok2 = await ctx().callGenericPopup(pick, ctx().POPUP_TYPE.CONFIRM, '', { okButton: 'Add ticked', cancelButton: 'Discard', wide: true, allowVerticalScrolling: true });
        if (!ok2) return [];
        keep = list.filter((x, i) => pick.querySelector(`[data-gk="${i}"]`).checked).map(x => { const i = list.indexOf(x); x.outreach = Object.assign({}, x.outreach || {}, { enabled: pick.querySelector(`[data-gko="${i}"]`).checked }); return x; });
    } else keep = list.map(x => Object.assign(x, { outreach: Object.assign({}, x.outreach || {}, { enabled: false }) }));
    const ids = api.addContacts(keep);
    toastr.success(`${ids.length} contacts added${v('mode') === 'generate' ? ' (outreach off until you switch it on)' : ''}.`, 'Phone Sim', { escapeHtml: true });
    return ids;
}

/* ------------------------------------------------------------------ Networks tab */
export function renderNetworksTab(host, api, ui) {
    const M = api.state.memory; const m = M.mem;
    const alive = makeAlive(api, hostAliveGuard(host, ui));
    const draw = () => {
        if (!alive()) return;
        const snap = captureUiState(host);
        const nets = m.networks || []; const people = Object.values(m.cast).sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
        host.innerHTML = `<small>Networks group people and entities that belong together: a family, a club, a company, a class, a fandom. Ticking someone here is the same as ticking the network on their profile. Members get the network's outreach (an entity's texts, emails, newsletters) and the phone AI knows who belongs together.</small>
        <div class="phx-row"><input class="text_pole" data-nn placeholder="New network name"><select class="text_pole" data-nt>${NETWORK_TYPES.map(t => `<option>${t}</option>`).join('')}</select><button type="button" class="menu_button" data-na="new">＋ Add network</button><button type="button" class="menu_button" data-na="suggest">✨ Suggest networks &amp; groups</button><button type="button" class="menu_button" data-na="gen">🎲 Generate contacts</button></div>
        ${nets.map(n => { const mem = people.filter(c => c.networks && c.networks[n.id]);
            return `<details class="phx-sec" data-dkey="net-${esc(n.id)}" ${ui.openNet === n.id ? 'open' : ''} data-nid="${esc(n.id)}"><summary><span class="phx-netdot" style="background:${esc(safeColor(n.color, '#8b5cf6'))}"></span><b>${esc(n.name)}</b> <small>${esc(n.type)} · ${mem.length} members${M.netGroups(n).length ? ' · group chats: ' + esc(M.netGroups(n).join(', ')) : ''}</small></summary>
            <div class="phx-grid2"><label>Name <input class="text_pole" data-nf="name" value="${esc(n.name)}"></label><label>Type <select class="text_pole" data-nf="type">${NETWORK_TYPES.map(t => `<option ${n.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
              <label class="phx-span2">About (one line for the phone AI) <input class="text_pole" data-nf="about" value="${esc(n.about || '')}"></label><label>Colour <input type="color" data-nf="color" value="${esc(n.color || '#8b5cf6')}"></label></div>
            <b>Members</b><div class="phx-chips">${people.map(c => chip('data-nm', c.id, !!(c.networks || {})[n.id], `${kindIcon(c)} ${esc(c.name || c.id)}`)).join('') || '<small>No one in this chat yet.</small>'}</div>
            <b>Group chats for members</b> <small>(ticking links the group: everyone in the network joins it, and anyone who joins the network later too. Take single people out on their profile or in the Group chats tab.)</small>
            <div class="phx-chips">${(M.mem.groups || []).map(g => chip('data-nlink', g.name, M.netGroups(n).some(x => String(x).toLowerCase() === String(g.name).toLowerCase()), `👥 ${esc(g.name)}`)).join('') || '<small>No group chats yet.</small>'}</div>
            <div class="phx-row"><input class="text_pole" data-nglnew placeholder="New group chat for ${esc(n.name)}"><button class="menu_button" data-na="newgroup">＋ Make and link</button><button class="menu_button" data-na="contacts">🎲 Generate contacts for it</button><button class="menu_button phx-red" data-na="del">Delete network</button></div>
            </details>`; }).join('') || '<small>No networks yet. Add one here or on a profile.</small>'}`;
        restoreUiState(host, snap);
    };
    const net = el => { const d = el.closest('[data-nid]'); return d && (m.networks || []).find(n => n.id === d.dataset.nid); };
    host.addEventListener('change', e => {
        e.stopPropagation();
        if (!alive()) return;
        const t = e.target; const n = net(t);
        if (n && t.dataset.nlink) { M.linkGroup(n.id, t.dataset.nlink, t.checked); ui.openNet = n.id; M.save(); api.rebuildEngine(); draw(); return; }
        if (n && t.dataset.nf) {
            const k = t.dataset.nf;
            if (BAD_KEYS.has(k) || !isSafeKey(k)) return;
            n[k] = t.value; ui.openNet = n.id; M.save(); api.rebuildEngine();
            if (k !== 'about') draw();
            return;
        }
        if (n && t.dataset.nm) { if (t.checked) M.join(t.dataset.nm, n.id, ''); else M.leave(t.dataset.nm, n.id); ui.openNet = n.id; M.save(); api.rebuildEngine(); api.updateInjection(); draw(); }
    });
    host.addEventListener('click', async e => {
        if (!alive()) return;
        const b = e.target.closest('[data-na]'); if (!b) return; e.stopPropagation(); const n = net(b);
        if (b.dataset.na === 'new') { const name = host.querySelector('[data-nn]').value.trim(); if (!name) return; const x = M.setNetwork({ name, type: host.querySelector('[data-nt]').value }); ui.openNet = x.id; M.save(); draw(); return; }
        if (b.dataset.na === 'suggest') {
            if (b.disabled) return;
            b.disabled = true;
            try {
                const r = await openAiPropose(api, 'networksGroups', {
                    title: '✨ Suggest networks & group chats',
                    subtitle: 'Proposes networks, memberships, and linked group chats for this story.',
                });
                if (alive() && r && (r.applied || r.undone)) {
                    if (ui && typeof ui.refreshBadges === 'function') ui.refreshBadges();
                    draw();
                }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api);
            } finally { b.disabled = false; }
            return;
        }
        if (b.dataset.na === 'gen') { await openContactsPopup(api); draw(); return; }
        if (!n) return; ui.openNet = n.id;
        if (b.dataset.na === 'newgroup') { const inp = b.closest('[data-nid]').querySelector('[data-nglnew]'); const name = (inp.value || '').trim() || n.name; const members = M.netMembers(n.id); if (!M.mem.groups.some(g => String(g.name).toLowerCase() === name.toLowerCase())) M.setGroup({ name, members, vibe: 'open', desc: n.about || '', _fromNet: true }); M.linkGroup(n.id, name, true); M.save(); api.rebuildEngine(); toastr.success(`“${name}” linked to ${n.name}.`, 'Phone Sim', { escapeHtml: true }); draw(); return; }
        if (b.dataset.na === 'group') { const g = api.networkGroup(n.id); if (g) toastr.success(`Group chat “${g.name}” has ${g.members.length} members.`, 'Phone Sim', { escapeHtml: true }); draw(); }
        if (b.dataset.na === 'contacts') { await openContactsPopupFor(api, n.id); draw(); }
        if (b.dataset.na === 'del' && await ctx().callGenericPopup(`Delete the network “${esc(n.name)}”? Members stay; they just stop being linked through it.`, ctx().POPUP_TYPE.CONFIRM)) { M.removeNetwork(n.id); M.save(); api.rebuildEngine(); draw(); }
    });
    draw();
}
async function openContactsPopupFor(api, netId) {
    // same popup, with the network pre-selected
    const p = openContactsPopup(api);
    setTimeout(() => { const sel = document.querySelector('.phx-fill [data-gc="network"]'); if (sel) sel.value = netId; }, 50);
    return p;
}

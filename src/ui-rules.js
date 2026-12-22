// Phones manager, v4.10: the ⚡ Rules tab (IF … THEN … HOW OFTEN).
import { esc } from './engine.js';
import { newRule, ruleSummary, ruleUsesAi, RULE_ACTIONS, OFTEN_MODES, SCOPES, WEEKDAYS, PHOTO_WHERE } from './rules.js';
import { EVENT_ALERT_KINDS, EVENT_ALERT_SEVERITIES } from './events.js';
import { triggersBlock, bindTriggers, triggerOptions } from './ui-triggers.js';
import { estBadge, estTitle } from './ui-budget.js';
import { captureUiState, restoreUiState, getByPath } from './ui-helpers.js';
import { appSourceIdOf } from './app-bridge.js';
import { isHiddenChar } from './phone-interactions.js';
import { explainAutomation, explainAutomationHtml, confirmDialog, isHiddenMystery, containsHiddenSpoiler, hiddenMysteryIds, redactForAuthor, hostAliveGuard } from './ui-studio.js';
import { openAiPropose, hasOverriddenApiMethod, makeAlive, safeText, safeToast } from './ui-propose.js';

const ctx = () => SillyTavern.getContext();
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const REDACTED_TEXT = '[Hidden — spoiler-safe mystery]';
const ALERT_KIND_OPTS = EVENT_ALERT_KINDS.map(k => [k, ({ wea: 'WEA / Emergency', curfew: 'Curfew', storm: 'Storm / Weather', decree: 'Decree / Notice', lockdown: 'Lockdown', amber: 'Missing / Amber', custom: 'Custom' })[k] || k]);
const ALERT_SEV_OPTS = EVENT_ALERT_SEVERITIES.map(k => [k, k.charAt(0).toUpperCase() + k.slice(1)]);
const badNum = t => !!(t && t.validity && t.validity.badInput) || String(t.value ?? '').trim() === '' || !Number.isFinite(Number(t.value));
const cleanAlertExpires = raw => {
    if (typeof raw !== 'number' && typeof raw !== 'string') return '';
    if (typeof raw === 'string' && raw.trim() === '') return '';
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return '';
    return Math.max(1, Math.min(525600, Math.round(n)));
};

/** Shared HTML for the recent photo-shares log with 1-click undo. */
export function recentPhotoSharesHtml(m) {
    const list = (m && Array.isArray(m.activityLog)) ? m.activityLog : [];
    if (!list.length) return '';
    return `<details class="phx-sec" data-dkey="rules-photos"><summary>📷 Recent photo shares (${list.length})</summary>${list.slice(-15).reverse().map(a => {
        const about = a && a.holder && m.cast && Object.prototype.hasOwnProperty.call(m.cast, a.holder) && isHiddenMystery(m.cast[a.holder]) ? a.holder : '';
        return `<div class="phx-row"><small style="flex:1">${esc(redactForAuthor(m, a && a.text, { aboutId: about }))}</small><button type="button" class="menu_button phx-mini" data-ra="undoac" data-ac="${esc(a && a.id)}">↶ Undo</button></div>`;
    }).join('')}</details>`;
}

/** Shared AI rule-suggestion popup flow (reused by Rules and Automations). */
export async function suggestRulesFlow(api, direction = '', opts = {}) {
    const M = api.state.memory; const m = M.mem; if (!m) return [];
    const epoch = api.state.chatEpoch;
    const dir = String(direction || '').trim();
    if (!hasOverriddenApiMethod(api, 'suggestRules') && api.propose && typeof api.propose.run === 'function') {
        const beforeIds = new Set((m.rules || []).filter(Boolean).map(r => r.id));
        const res = await openAiPropose(api, 'rules', {
            title: '✨ Suggest rules',
            subtitle: 'Review, edit, and tick rules to add. Starters begin OFF unless you enable them on apply.',
            direction: dir,
        });
        if (api.state.chatEpoch !== epoch || M.mem !== m) return [];
        if (opts && typeof opts.onDone === 'function') opts.onDone(res);
        if (!res || !res.applied) return [];
        if (res.result && Array.isArray(res.result.rules)) return res.result.rules;
        return (m.rules || []).filter(r => r && r.id && !beforeIds.has(r.id));
    }
    const list = await api.suggestRules(dir);
    if (!list || !list.length || api.state.chatEpoch !== epoch || M.mem !== m) return [];
    const nm = Object.fromEntries([...Object.values(m.cast || {}).map(c => [c.id, c.name || c.id]), ...(m.networks || []).map(n => [n.id, n.name])]);
    const box = document.createElement('div'); box.className = 'phx-fill';
    box.innerHTML = `<h3>Keep which rules?</h3>${list.map((x, i) => `<div class="phx-fillrow"><label class="checkbox_label"><input type="checkbox" data-k="${i}" checked><b>${esc(x.name)}</b></label><small>${esc(ruleSummary(x, nm))}</small>${x.why ? `<small><i>${esc(x.why)}</i></small>` : ''}</div>`).join('')}<small>Kept rules start switched on; open one to edit it.</small>`;
    const ok = await ctx().callGenericPopup(box, ctx().POPUP_TYPE.CONFIRM, '', { okButton: 'Add ticked', cancelButton: 'Discard', wide: true, allowVerticalScrolling: true });
    if (!ok || api.state.chatEpoch !== epoch || M.mem !== m) return [];
    const keep = list.filter((x, i) => box.querySelector(`[data-k="${i}"]`)?.checked);
    keep.forEach(x => { delete x.why; x.state = Object.assign({}, x.state || {}, { armedTurn: m.turn || 0 }); });
    m.rules = m.rules || []; m.rules.push(...keep); M.save();
    toastr.success(`${keep.length} rule${keep.length === 1 ? '' : 's'} added.`, 'Phone Sim', { escapeHtml: true });
    return keep;
}

export function renderRulesTab(host, api, ui) {
    const M = api.state.memory; const m = M.mem; m.rules = m.rules || [];
    const alive = makeAlive(api, hostAliveGuard(host, ui));
    if (ui.ruleScope) { const r = newRule({ name: 'New rule', scope: ui.ruleScope, state: { armedTurn: m.turn || 0 } }); m.rules.push(r); ui.openRule = r.id; ui.ruleScope = null; M.save(); }
    const names = () => Object.fromEntries([...Object.values(m.cast).map(c => [c.id, c.name || c.id]), ...(m.networks || []).map(n => [n.id, n.name])]);
    const sel = (attr, opts, cur) => `<select class="text_pole" ${attr}>${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    const people = () => Object.values(m.cast).sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
    const alertVisPeople = () => people().filter(c => (
        c && typeof c.id === 'string' && c.id && !BAD_KEYS.has(c.id)
        && !c.pending && !isHiddenMystery(c) && !isHiddenChar(c) && c.hideFromMe !== true
        && c.kind !== 'entity' && c.hasPhone !== false
    ));
    const alertVisNets = () => (m.networks || [])
        .filter(n => n && typeof n.id === 'string' && n.id && !BAD_KEYS.has(n.id) && !n.hideFromMe && !containsHiddenSpoiler(m, n.id, { includeSecretNames: true }))
        .map(n => [n.id, redactForAuthor(m, n.name || n.id, { includeSecretNames: true })]);
    const isRuleAlertLocked = r => !!(r && r.hideFromMe === true && r.then && r.then.action === 'alert'
        && !(ui && ui.ruleAlertRevealed instanceof Set && ui.ruleAlertRevealed.has(r.id)));
    const apps = () => { const s = api.buildStory(); const base = (s.apps || []).filter(a => !['chats', 'contacts', 'settings'].includes(a.type)).map(a => [a.id, a.label]); let mine = []; try { mine = (api.storyApps ? api.storyApps() : []).filter(a => !base.some(b => b[0] === a.id)).map(a => [a.id, a.label + ' (story app)']); } catch (x) { /* */ } return [...base, ...mine]; };
    const ruleAbout = r => hiddenMysteryIds(m, [r && r.scope && r.scope.kind === 'profile' ? r.scope.id : '', r && r.source && r.source.owner]);
    const editor = r => {
        const w = r.when, t = r.then, o = r.often;
        const isApp = !!appSourceIdOf(r);
        const about = isApp ? ruleAbout(r) : [];
        const nameHid = isApp && containsHiddenSpoiler(m, r.name || '', { aboutId: about, includeSecretNames: true });
        const safeName = nameHid ? REDACTED_TEXT : (r.name || '');
        const textHid = isApp && containsHiddenSpoiler(m, t.text || '', { aboutId: about, includeSecretNames: true });
        const safeThenText = textHid ? REDACTED_TEXT : (t.text || '');
        const promptHid = isApp && containsHiddenSpoiler(m, t.prompt || '', { aboutId: about, includeSecretNames: true });
        const safePrompt = promptHid ? REDACTED_TEXT : (t.prompt || '');
        const scopeTargets = r.scope.kind === 'profile' ? people().map(c => [c.id, c.name || c.id]) : r.scope.kind === 'network' ? (m.networks || []).map(n => [n.id, n.name]) : r.scope.kind === 'app' ? apps() : [];
        return `<div class="phx-rule-ed" data-rid="${esc(r.id)}">
        <div class="phx-grid2"><label>Name <input class="text_pole" data-r="name"${nameHid ? ' data-r-redacted="1"' : ''} value="${esc(safeName)}"></label>
          <label>Belongs to <span class="phx-row">${sel('data-r="scope.kind"', SCOPES, r.scope.kind)}${scopeTargets.length ? sel('data-r="scope.id"', [['', '(pick)'], ...scopeTargets], r.scope.id) : ''}</span></label></div>
        <h4>WHEN</h4>${triggersBlock('rule:' + r.id, r, Object.assign(triggerOptions(api), { hint: 'Shared triggers (weather, dates, relationships, phone activity…). The fields below still work too.' }))}
        <details class="phx-sec" data-dkey="rule-more-${esc(r.id)}" ${['keywords', 'present', 'network', 'kind', 'timeFrom', 'weekdays', 'date', 'location', 'weather', 'flag', 'notFlag', 'quest', 'event', 'app'].some(k => Array.isArray(w[k]) ? w[k].length : w[k]) ? 'open' : ''}><summary><small>More conditions (all filled ones must hold) and chance</small></summary>
        <div class="phx-grid2">
          <label>The scene mentions <small>(comma, /regex/)</small><span class="phx-row"><input class="text_pole" data-r="when.keywords" value="${esc(w.keywords)}">${sel('data-r="when.keywordMode"', [['any', 'any'], ['all', 'all']], w.keywordMode)}</span></label>
          <label>In the scene <span class="phx-row">${sel('data-r="when.presentMode"', [['any', 'any of'], ['all', 'all of']], w.presentMode)}</span><span class="phx-chips">${people().map(c => `<label><input type="checkbox" data-rpresent="${esc(c.id)}" ${(w.present || []).includes(c.id) ? 'checked' : ''}>${esc(c.name || c.id)}</label>`).join('')}</span></label>
          <label>A member of this network is in the scene ${sel('data-r="when.network"', [['', '(any)'], ...(m.networks || []).map(n => [n.id, n.name])], w.network)}</label>
          <label>Someone of this kind is in the scene ${sel('data-r="when.kind"', [['', '(any)'], ['character', 'Character'], ['npc', 'NPC'], ['entity', 'Entity'], ['mystery', 'Mystery']], w.kind)}</label>
          <label>Story time <span class="phx-row"><input class="text_pole" data-r="when.timeFrom" value="${esc(w.timeFrom)}" placeholder="18:00" style="width:70px"> to <input class="text_pole" data-r="when.timeTo" value="${esc(w.timeTo)}" placeholder="23:00" style="width:70px"></span></label>
          <label>Weekdays <span class="phx-chips">${WEEKDAYS.map(d => `<label><input type="checkbox" data-rwd="${d}" ${(w.weekdays || []).includes(d) ? 'checked' : ''}>${d}</label>`).join('')}</span></label>
          <label>Date <small>(Day 3, 02-14, Nov 22)</small><input class="text_pole" data-r="when.date" value="${esc(w.date)}"></label>
          <label>Location mentions <input class="text_pole" data-r="when.location" value="${esc(w.location)}"></label>
          <label>Weather <input class="text_pole" data-r="when.weather" value="${esc(w.weather)}" placeholder="rain, storm"></label>
          <label>Flag is set <input class="text_pole" data-r="when.flag" value="${esc(w.flag)}"></label>
          <label>Flag is NOT set <input class="text_pole" data-r="when.notFlag" value="${esc(w.notFlag)}"></label>
          <label>Quest is active ${sel('data-r="when.quest"', [['', '(any)'], ...(m.quests || []).map(q => [q.id, q.name])], w.quest)}</label>
          <label>After event fired ${sel('data-r="when.event"', [['', '(any)'], ...(m.events || []).map(e => [e.id, e.name])], w.event)}</label>
          <label>App open on the phone ${sel('data-r="when.app"', [['', '(any)'], ...apps()], w.app)}</label>
          <label>Chance (%) <input class="text_pole" type="number" min="1" max="100" data-r="when.chance" value="${esc(w.chance)}"></label>
        </div></details>
        <h4>THEN</h4>
        <div class="phx-grid2">
          <label>Do ${sel('data-r="then.action"', RULE_ACTIONS.filter(a => !isApp || a[0] !== 'alert' || t.action === 'alert').map(a => [a[0], a[1]]), t.action)}</label>
          ${['group', 'social', 'outreach', 'react'].includes(t.action) ? `<label>Who ${sel('data-r="then.who"', [['scope', r.scope.kind === 'chat' ? 'Whoever fits in the scene' : 'The profile / network members above'], ['scene', 'Someone in the scene'], ['picked', 'People I pick']], t.who)}</label>` : ''}
          ${t.who === 'picked' && ['group', 'social', 'outreach', 'react'].includes(t.action) ? `<label class="phx-span2">People <span class="phx-chips">${people().map(c => `<label><input type="checkbox" data-rwho="${esc(c.id)}" ${(t.whoIds || []).includes(c.id) ? 'checked' : ''}>${esc(c.name || c.id)}</label>`).join('')}</span></label>` : ''}
          ${t.action === 'group' ? `<label>Group chat ${sel('data-r="then.group"', [['', '(a fitting one)'], ...api.buildStory().groups.map(g => [g.name, g.name])], t.group)}</label>` : ''}
          ${t.action === 'photo' ? (() => {
            const lib = api.state.media; const pics = (lib.items || []).filter(it => !it.hidden && !it.dupOf && !['profile', 'wallpaper', 'expression', 'overlay'].includes(it.kind)).sort((a, b) => (b.role === 'event') - (a.role === 'event'));
            const chips = (attr, list) => `<span class="phx-chips">${people().map(c => `<label><input type="checkbox" ${attr}="${esc(c.id)}" ${(list || []).includes(c.id) ? 'checked' : ''}>${esc(c.name || c.id)}</label>`).join('')}</span>`;
            const nets = [['', '(no network)'], ...(m.networks || []).map(n => [n.id, n.name])];
            const cur = lib.byKey && lib.byKey.get(t.photo);
            return `<label class="phx-span2">Photo ${sel('data-r="then.photo"', [['', '(pick a picture)'], ...pics.map(it => [it.key, `${it.role === 'event' ? '⏳ ' : '📁 '}${it.owner && it.owner !== 'shared' ? (m.cast[it.owner] || {}).name || it.owner : 'shared'}: ${String(it.desc).replace(/^[^:]*:\s*/, '')}`])], t.photo)}${cur ? `<img class="phx-rpic" src="${esc(cur.url)}" alt="">` : ''}</label>
            <label>Sent by ${sel('data-r="then.who"', [['owner', 'The photo\'s owner'], ['picked', 'People I pick'], ['scene', 'Someone in the scene']], t.who === 'scope' ? 'owner' : t.who)}</label>
            <label>Where ${sel('data-r="then.where"', PHOTO_WHERE.map(x => [x[0], x[1]]), t.where || 'dm')}</label>
            ${t.who === 'picked' ? `<label class="phx-span2">Sender ${chips('data-rwho', t.whoIds)}</label>` : ''}
            ${t.where === 'group' ? `<label>Group chat ${sel('data-r="then.group"', [['', '(one the sender shares with them)'], ...api.buildStory().groups.map(g => [g.name, g.name])], t.group)}</label>` : ''}
            ${['dm', 'group', 'email'].includes(t.where || 'dm') ? `<label class="phx-span2">Send to <small>(blank = the main character)</small>${chips('data-rto', t.sendTo)}</label><label>…or a network ${sel('data-r="then.sendToNet"', nets, t.sendToNet)}</label>` : ''}
            <label class="phx-span2">Never share with <small>(they never receive it or see the post; enforced by the extension)</small>${chips('data-rnever', t.never)}</label><label>…or a network ${sel('data-r="then.neverNet"', nets, t.neverNet)}</label>`;
          })() : ''}
          ${t.action === 'event' ? `<label>Event ${sel('data-r="then.eventId"', [['', '(pick)'], ...(m.events || []).map(e => [e.id, e.name])], t.eventId)}</label>` : ''}
          ${t.action === 'flag' ? `<label>Flag <input class="text_pole" data-r="then.flag" value="${esc(t.flag)}"></label><label class="checkbox_label"><input type="checkbox" data-r="then.unset" ${t.unset ? 'checked' : ''}> clear it instead</label>` : ''}
          ${t.action === 'notify' ? `<label>App name <input class="text_pole" data-r="then.app" value="${esc(t.app)}"></label><label>Text <input class="text_pole" data-r="then.text"${textHid ? ' data-r-redacted="1"' : ''} value="${esc(safeThenText)}"></label>` : ''}
          ${t.action === 'alert' ? (() => {
            const rHid = r.hideFromMe === true;
            if (isRuleAlertLocked(r)) {
                return `<div class="phx-note phx-span2" data-ralert-locked="1"><small class="phx-dim">🔒 This rule’s broadcast alert has “Hide from me” enabled.</small> <button type="button" class="menu_button phx-mini" data-ra="alertreveal">👁 Reveal</button></div>`;
            }
            const titleHid = isApp && containsHiddenSpoiler(m, t.alertTitle || '', { aboutId: about, includeSecretNames: true });
            const safeAlertTitle = titleHid ? REDACTED_TEXT : (t.alertTitle || '');
            const issuerHid = isApp && containsHiddenSpoiler(m, t.alertIssuer || '', { aboutId: about, includeSecretNames: true });
            const safeIssuer = issuerHid ? REDACTED_TEXT : (t.alertIssuer || '');
            const areaHid = isApp && containsHiddenSpoiler(m, t.alertArea || '', { aboutId: about, includeSecretNames: true });
            const safeArea = areaHid ? REDACTED_TEXT : (t.alertArea || '');
            const visPeople = alertVisPeople();
            const visIds = new Set(visPeople.map(c => c.id));
            const dis = isApp ? ' disabled' : '';
            const chips = (attr, list) => `<span class="phx-chips">${visPeople.map(c => `<label><input type="checkbox" ${attr}="${esc(c.id)}" ${(list || []).includes(c.id) ? 'checked' : ''}${dis}>${esc(redactForAuthor(m, c.name || c.id, { includeSecretNames: true }))}</label>`).join('')}</span>`;
            const visNets = alertVisNets();
            const visNetIds = new Set(visNets.map(([id]) => id));
            const nets = [['', '(no network)'], ...visNets];
            const sfx = String((ui && ui.idSuffix) || '').replace(/[^a-zA-Z0-9_-]/g, '');
            const expVal = cleanAlertExpires(t.alertExpiresMin);
            const visSendTo = (Array.isArray(t.sendTo) ? t.sendTo : []).filter(id => visIds.has(id));
            const visNever = (Array.isArray(t.never) ? t.never : []).filter(id => visIds.has(id));
            const sendNetStr = typeof t.sendToNet === 'string' ? t.sendToNet.trim() : '';
            const neverNetStr = typeof t.neverNet === 'string' ? t.neverNet.trim() : '';
            const hasSend = visSendTo.length > 0 || (!!sendNetStr && visNetIds.has(sendNetStr));
            const hasNever = visNever.length > 0 || (!!neverNetStr && visNetIds.has(neverNetStr));
            const hasLegacyWho = !hasSend && t.who === 'picked' && Array.isArray(t.whoIds) && t.whoIds.some(id => visIds.has(id));
            const appScopeEmpty = !!(r.scope && r.scope.kind === 'app' && !hasSend && !hasLegacyWho);
            const tgSummary = (hasSend || hasLegacyWho) && hasNever ? 'scoped · with exclusions'
                : (hasSend || hasLegacyWho) ? 'scoped'
                : hasNever ? 'with exclusions'
                : appScopeEmpty ? 'app scope — pick targets'
                : 'rule scope / all phones';
            return `<div class="phx-grid2 phx-span2" data-ralert-box${rHid ? ' data-ealert-hidden="1"' : ''}>
            ${isApp ? '<small class="phx-warn phx-span2">App-owned rules cannot fire broadcast alerts.</small>' : ''}
            ${appScopeEmpty ? '<small class="phx-warn phx-span2" data-r-alert-appscope-warn>App-scoped rules have no default phone recipients. Pick at least one phone or network under Target phones, or this alert will fail closed and not send.</small>' : ''}
            ${hasLegacyWho ? '<small class="phx-warn phx-span2" data-r-alert-who-warn>Legacy picked recipients from a previous action are still active; pick explicit targets below or switch actions to clear them.</small>' : ''}
            <label>Alert kind ${sel(`data-r="then.alertKind"${dis}`, ALERT_KIND_OPTS, t.alertKind || 'wea')}</label>
            <label>Severity ${sel(`data-r="then.alertSeverity"${dis}`, ALERT_SEV_OPTS, t.alertSeverity || 'warning')}</label>
            <label class="phx-span2">Alert title <small>(blank = rule name; supports {{pov}}, {{user}}, {{char}})</small><input class="text_pole" maxlength="120" data-r="then.alertTitle"${titleHid ? ' data-r-redacted="1"' : ''} value="${esc(safeAlertTitle)}" placeholder="e.g. Emergency Curfew"${dis}></label>
            <label class="phx-span2">Alert body <small>(0 AI calls; supports {{pov}}, {{user}}, {{char}})</small><textarea class="text_pole" rows="2" maxlength="600" data-r="then.text"${textHid ? ' data-r-redacted="1"' : ''} placeholder="Stay indoors until further notice."${dis}>${esc(safeThenText)}</textarea></label>
            <label>Issuer <small>(optional)</small><input class="text_pole" maxlength="80" data-r="then.alertIssuer"${issuerHid ? ' data-r-redacted="1"' : ''} value="${esc(safeIssuer)}" placeholder="Emergency Alert"${dis}></label>
            <label>Area <small>(blank = all areas)</small><input class="text_pole" maxlength="80" data-r="then.alertArea"${areaHid ? ' data-r-redacted="1"' : ''} value="${esc(safeArea)}" placeholder="e.g. Harbor District"${dis}></label>
            <label>Expires after (story min) <small>(blank = until cleared)</small><input class="text_pole" type="number" min="1" max="525600" data-r="then.alertExpiresMin" value="${esc(expVal)}" placeholder="No expiry"${dis}></label>
            <div class="phx-hl-flags phx-span2">
              <label class="checkbox_label"><input type="checkbox" data-r="then.alertShowOnLock" ${t.alertShowOnLock !== false ? 'checked' : ''}${dis}> Show on lock screen</label>
              <label class="checkbox_label"><input type="checkbox" data-r="then.alertPinned" ${t.alertPinned ? 'checked' : ''}${dis}> Pinned</label>
              <label class="checkbox_label"><input type="checkbox" data-r="then.alertSound" ${t.alertSound !== false ? 'checked' : ''}${dis}> Alert tone</label>
              <label class="checkbox_label"><input type="checkbox" data-r="hideFromMe" ${rHid ? 'checked' : ''}${dis}> Hide from me</label>
              ${rHid ? '<button type="button" class="menu_button phx-mini" data-ra="alertreveal">🙈 Hide</button>' : ''}
            </div>
            <details class="phx-sec phx-span2" data-dkey="rule-alert-tg-${esc(r.id)}${esc(sfx)}"><summary><small>🎯 Target phones &amp; exclusions (${esc(tgSummary)})</small></summary>
              <small class="phx-dim">Leave blank to use the rule’s scope (or broadcast to every phone for whole-chat rules). App-scoped rules require explicit targets. Targeted alerts never appear on passcode-locked screens.</small>
              <div class="phx-grid2">
                <div class="phx-fld phx-span2"><div class="phx-fld-head"><span>Send to</span></div>${chips('data-rto', t.sendTo)}</div>
                <label>…or a network ${sel(`data-r="then.sendToNet"${dis}`, nets, visNetIds.has(sendNetStr) ? sendNetStr : '')}</label>
                <label>Exclude network ${sel(`data-r="then.neverNet"${dis}`, nets, visNetIds.has(neverNetStr) ? neverNetStr : '')}</label>
                <div class="phx-fld phx-span2"><div class="phx-fld-head"><span>Never send to</span></div>${chips('data-rnever', t.never)}</div>
              </div>
            </details>
            </div>`;
          })() : ''}
          ${!['flag', 'notify', 'alert'].includes(t.action) ? `<label class="phx-span2">${t.action === 'photo' ? 'Caption / mood <small>(optional; blank = the phone AI writes it in the sender\'s voice)</small>' : 'What happens <small>(optional direction)</small>'}<textarea class="text_pole" rows="2" data-r="then.prompt"${promptHid ? ' data-r-redacted="1"' : ''}>${esc(safePrompt)}</textarea></label>` : ''}
        </div>
        <h4>HOW OFTEN</h4>
        <div class="phx-grid2"><label>${sel('data-r="often.mode"', OFTEN_MODES, o.mode)}</label>${['everyN', 'perDay'].includes(o.mode) ? `<label>N <input class="text_pole" type="number" min="1" max="100" data-r="often.n" value="${esc(o.n)}"></label>` : ''}
          <label>Ask first? ${sel('data-r="mode"', [['', 'Use the global setting'], ['surprise', 'No'], ['approve', 'Yes']], r.mode)}</label></div>
        <div class="phx-row"><button class="menu_button" data-ra="test"${isApp && t.action === 'alert' ? ' disabled title="App-owned rules cannot fire broadcast alerts."' : ''}>▶ Run now</button>${ruleUsesAi(r) ? estBadge(api, t.action === 'event' ? 'events' : t.action === 'outreach' ? 'outreach' : 'rules') : '<span class="phx-est">no AI call</span>'}<button type="button" class="menu_button phx-mini" data-ra="fill"${isApp && t.action === 'alert' ? ' disabled title="App-owned rules cannot fire broadcast alerts."' : ' title="Propose conditions, triggers, and action details for this rule"'}>✨ Fill rule</button><button type="button" class="menu_button phx-mini" data-ra="why" title="Zero-cost trigger check (0 tokens)">❓ Why didn’t this fire?</button><button type="button" class="menu_button phx-mini" data-ra="cap">💰 Cap</button><button type="button" class="menu_button phx-mini" data-ra="log">📜 Call log</button><button class="menu_button" data-ra="dup">⧉ Duplicate</button><button class="menu_button phx-red" data-ra="del">Delete</button><small>Ran ${r.state.runs || 0}× · ${esc(api.ruleStatus(r))}</small></div>
        <div data-rwhy></div>
      </div>`;
    };
    const draw = () => {
        if (!alive()) return;
        const snap = captureUiState(host);
        const nm = names();
        const rRed = (r, txt) => appSourceIdOf(r) ? redactForAuthor(m, txt, { aboutId: ruleAbout(r), includeSecretNames: true }) : String(txt ?? '');
        const rAppBadge = r => {
            const appId = appSourceIdOf(r);
            if (!appId) return '';
            const safeApp = redactForAuthor(m, appId, { aboutId: ruleAbout(r), includeSecretNames: true });
            const cap = Number(r.maxTokens) > 0 ? ` <span class="phx-badge phx-badge-est" title="Hard token cap">≤${esc(Math.round(Number(r.maxTokens)))} tok</span>` : '';
            return ` <span class="phx-badge phx-badge-app" data-app-badge="${esc(safeApp)}" title="Created by custom app ${esc(safeApp)}">📲 ${esc(safeApp)}</span>${cap}`;
        };
        const rSum = r => isRuleAlertLocked(r)
            ? ruleSummary(Object.assign({}, r, { then: Object.assign({}, r.then, { alertTitle: '' }) }), nm)
            : ruleSummary(r, nm);
        if (ui.onlyRule) { const r = m.rules.find(x => x.id === ui.onlyRule); host.innerHTML = r ? `<div data-rid="${esc(r.id)}"><div class="phx-row"><label class="checkbox_label"><input type="checkbox" data-ron="${esc(r.id)}" ${r.enabled ? 'checked' : ''}> On</label><b>⚡ ${esc(rRed(r, r.name))}</b>${rAppBadge(r)}<small class="phx-dim">${esc(api.ruleStatus(r))}</small></div><small>${esc(rRed(r, rSum(r)))}</small>${editor(r)}</div>` : '<small>Rule not found.</small>'; restoreUiState(host, snap); return; }
        host.innerHTML = `<small>Rules say <b>when</b>, <b>how</b> and <b>how often</b> people, entities, networks and apps show up in shared phone spaces, and when non-character content (ads, system alerts, app updates) appears. They run before your turns, after events and outreach.</small>
      <div class="phx-row"><button class="menu_button" data-ra="new">＋ New rule</button><input class="text_pole" data-rsp placeholder="Direction for ideas (optional)"><button class="menu_button" data-ra="suggest" title="${esc(estTitle(api, 'suggest'))}">✨ Suggest rules</button></div>
      ${recentPhotoSharesHtml(m)}
      ${m.rules.map(r => `<details class="phx-sec" data-rid="${esc(r.id)}" ${ui.openRule === r.id ? 'open' : ''}><summary><label class="checkbox_label" style="display:inline-flex"><input type="checkbox" data-ron="${esc(r.id)}" ${r.enabled ? 'checked' : ''}></label> <b>${esc(rRed(r, r.name))}</b>${rAppBadge(r)} <small>${esc(rRed(r, rSum(r)))}${r.scope.kind !== 'chat' ? ` · on ${esc(r.scope.kind)} ${esc(rRed(r, nm[r.scope.id] || r.scope.id || '?'))}` : ''}</small></summary>${ui.openRule === r.id ? editor(r) : ''}</details>`).join('') || '<small>No rules yet. Add one, or let the AI suggest some from the story.</small>'}`;
        if (snap && snap.details) {
            for (const k of Object.keys(snap.details)) if (k.startsWith('r:')) delete snap.details[k];
        }
        restoreUiState(host, snap);
    };
    const rule = el => { const d = el.closest('[data-rid]'); return d && m.rules.find(r => r.id === d.dataset.rid); };
    const set = (r, path, v) => {
        const ks = String(path || '').split('.');
        if (!ks.length || ks.some(k => !k || BAD_KEYS.has(k))) return false;
        let o = r;
        while (ks.length > 1) {
            const k = ks.shift();
            if (!o || typeof o !== 'object' || !Object.prototype.hasOwnProperty.call(o, k)) return false;
            o = o[k];
        }
        if (!o || typeof o !== 'object') return false;
        o[ks[0]] = v;
        return true;
    };
    host.addEventListener('toggle', e => { if (!alive()) return; const d = e.target; if (!d.matches || !d.matches('details[data-rid]')) return; if (d.open && ui.openRule !== d.dataset.rid) { ui.openRule = d.dataset.rid; draw(); } }, true);
    const restoreRuleField = (el, r, p) => {
        if (el.dataset && el.dataset.rRedacted === '1') { el.value = REDACTED_TEXT; return; }
        if (p === 'then.alertExpiresMin') { el.value = String(cleanAlertExpires(getByPath(r, p))); return; }
        const cur = getByPath(r, p);
        if (el.type === 'checkbox') {
            el.checked = (p === 'then.alertShowOnLock' || p === 'then.alertSound') ? cur !== false : !!cur;
            return;
        }
        if (p === 'then.alertKind') el.value = cur || 'wea';
        else if (p === 'then.alertSeverity') el.value = cur || 'warning';
        else if ((p === 'then.sendToNet' || p === 'then.neverNet') && r.then.action === 'alert') {
            const s = typeof cur === 'string' ? cur.trim() : '';
            el.value = alertVisNets().some(([id]) => id === s) ? s : '';
        } else el.value = cur ?? '';
    };
    host.addEventListener('change', e => {
        e.stopPropagation(); if (!alive()) return; const t = e.target; const r = rule(t); if (!r) return;
        let touched = false;
        if (t.dataset.ron) { r.enabled = t.checked; touched = true; }
        else if (t.dataset.r) {
            if (t.dataset.rRedacted === '1' && t.value === REDACTED_TEXT) return;
            const p = t.dataset.r;
            if (appSourceIdOf(r) && (p.startsWith('then.alert') || (r.then.action === 'alert' && (p === 'then.text' || p === 'then.sendToNet' || p === 'then.neverNet' || p === 'hideFromMe')))) {
                restoreRuleField(t, r, p);
                return;
            }
            let nextVal;
            if (p === 'then.alertExpiresMin') {
                const raw = String(t.value ?? '').trim();
                if (raw === '' && !(t.validity && t.validity.badInput)) {
                    nextVal = null;
                } else if (badNum(t) || Number(raw) < 1) {
                    t.value = String(cleanAlertExpires(getByPath(r, p)));
                    return;
                } else {
                    nextVal = Math.max(1, Math.min(525600, Math.round(Number(raw))));
                    t.value = String(nextVal);
                }
            } else {
                if (t.type === 'number' && badNum(t)) { t.value = getByPath(r, p) ?? ''; return; }
                nextVal = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
                if (p === 'then.alertKind' && !EVENT_ALERT_KINDS.includes(String(nextVal))) { t.value = r.then.alertKind || 'wea'; return; }
                if (p === 'then.alertSeverity' && !EVENT_ALERT_SEVERITIES.includes(String(nextVal))) { t.value = r.then.alertSeverity || 'warning'; return; }
                if (p === 'then.action' && nextVal === 'alert' && appSourceIdOf(r)) { t.value = r.then.action; return; }
                if (r.then.action === 'alert' && (p === 'then.sendToNet' || p === 'then.neverNet')) {
                    const nv = String(nextVal || '').trim();
                    if (nv && (BAD_KEYS.has(nv) || !alertVisNets().some(([id]) => id === nv))) {
                        restoreRuleField(t, r, p);
                        return;
                    }
                    nextVal = nv;
                }
            }
            if (!set(r, p, nextVal)) return;
            delete t.dataset.rRedacted;
            touched = true;
            if (p === 'scope.kind') r.scope.id = '';
            if (p === 'then.photo') { const it = api.state.media.byKey.get(t.value); r.then.photoLabel = it ? String(it.desc).replace(/^[^:]*:\s*/, '') : ''; }
            if (p === 'then.action' && t.value === 'photo' && r.then.who === 'scope') r.then.who = 'owner';
            if (p === 'then.action' && nextVal === 'alert') { r.then.who = 'scope'; r.then.whoIds = []; }
            if (p === 'hideFromMe' && nextVal === true && ui && ui.ruleAlertRevealed instanceof Set) ui.ruleAlertRevealed.delete(r.id);
        }
        else if (t.dataset.rpresent) { const s = new Set(r.when.present || []); t.checked ? s.add(t.dataset.rpresent) : s.delete(t.dataset.rpresent); r.when.present = [...s]; touched = true; }
        else if (t.dataset.rwd) { const s = new Set(r.when.weekdays || []); t.checked ? s.add(t.dataset.rwd) : s.delete(t.dataset.rwd); r.when.weekdays = WEEKDAYS.filter(d => s.has(d)); touched = true; }
        else if (t.dataset.rto !== undefined || t.dataset.rnever !== undefined) {
            const isTo = t.dataset.rto !== undefined;
            const id = String((isTo ? t.dataset.rto : t.dataset.rnever) || '').trim();
            const field = isTo ? 'sendTo' : 'never';
            const curList = Array.isArray(r.then[field]) ? r.then[field] : [];
            const isAlert = r.then.action === 'alert';
            const isBad = !id || BAD_KEYS.has(id);
            const isAllowed = !isBad && (isAlert
                ? alertVisPeople().some(c => c.id === id)
                : !(m.cast && Object.prototype.hasOwnProperty.call(m.cast, id) && (isHiddenMystery(m.cast[id]) || (m.cast[id] && m.cast[id].hideFromMe === true))));
            if (!isAllowed) { t.checked = false; return; }
            if (isAlert && appSourceIdOf(r)) { t.checked = curList.includes(id); return; }
            const s = new Set(curList);
            t.checked ? s.add(id) : s.delete(id);
            r.then[field] = [...s];
            touched = true;
        }
        else if (t.dataset.rwho) { const s = new Set(r.then.whoIds || []); t.checked ? s.add(t.dataset.rwho) : s.delete(t.dataset.rwho); r.then.whoIds = [...s]; touched = true; }
        if (!touched) return;
        if (appSourceIdOf(r)) r.userEdited = true;
        M.save();
        if ((t.dataset.ron || t.dataset.r === 'then.action') && api.redrawBudget) { try { api.redrawBudget(); } catch (_e) { /* */ } }
        if (t.tagName === 'SELECT' || t.type === 'checkbox') { const y = host.scrollTop; draw(); host.scrollTop = y; }
    });
    host.addEventListener('focusout', e => {
        if (!alive()) return;
        const t = e && e.target;
        if (!t || !t.dataset || !t.dataset.r || t.type !== 'number' || !badNum(t)) return;
        if (t.dataset.r === 'then.alertExpiresMin' && String(t.value ?? '').trim() === '' && !(t.validity && t.validity.badInput)) return;
        const r = rule(t);
        if (r) t.value = t.dataset.r === 'then.alertExpiresMin' ? String(cleanAlertExpires(getByPath(r, t.dataset.r))) : (getByPath(r, t.dataset.r) ?? '');
    });
    host.addEventListener('click', async e => {
        if (!alive()) return;
        const jp = e.target.closest('[data-jump]'); if (jp && ui && typeof ui.jump === 'function') { e.stopPropagation(); e.preventDefault(); ui.jump(jp.dataset.jump); return; }
        const b = e.target.closest('[data-ra]'); if (!b) return; e.stopPropagation(); e.preventDefault(); const r = rule(b);
        const a = b.dataset.ra;
        if (a === 'undoac') { await api.undoActivity(b.dataset.ac); draw(); return; }
        if (a === 'new') { const x = newRule({ state: { armedTurn: m.turn || 0 } }); m.rules.push(x); ui.openRule = x.id; M.save(); draw(); return; }
        if (a === 'suggest') {
            if (b.disabled) return;
            const beforeSig = (m.rules || []).map(x => (x && x.id) || '').join('\0');
            let undone = false;
            b.disabled = true;
            try {
                const added = await suggestRulesFlow(api, (host.querySelector('[data-rsp]') || {}).value || '', {
                    onDone: r0 => { if (r0 && r0.undone) undone = true; },
                });
                if (!alive()) return;
                const afterSig = (m.rules || []).map(x => (x && x.id) || '').join('\0');
                if (ui && typeof ui.refreshBadges === 'function') ui.refreshBadges();
                if (added.length || undone || afterSig !== beforeSig) draw();
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api);
            } finally { b.disabled = false; }
            return;
        }
        if (a === 'cap') { if (ui && ui.openTab) ui.openTab('costs', 'caps'); return; }
        if (a === 'log') { if (ui && ui.openTab) ui.openTab('costs', 'log'); return; }
        if (!r) return;
        if (a === 'alertreveal') {
            if (!ui || typeof ui !== 'object') return;
            if (!(ui.ruleAlertRevealed instanceof Set)) ui.ruleAlertRevealed = new Set();
            if (ui.ruleAlertRevealed.has(r.id)) { ui.ruleAlertRevealed.delete(r.id); draw(); return; }
            const ok = await confirmDialog('Reveal this hidden rule broadcast alert in Studio until you hide it again or switch chats?', { okButton: 'Reveal', cancelButton: 'Keep hidden' });
            if (!ok || !alive()) return;
            ui.ruleAlertRevealed.add(r.id);
            draw();
            return;
        }
        if (a === 'fill') {
            if (b.disabled || (appSourceIdOf(r) && r.then && r.then.action === 'alert')) return;
            const about = ruleAbout(r);
            const safeTitle = safeText(m, r.name || r.id, { aboutIds: about, includeSecretNames: true });
            b.disabled = true;
            try {
                const res = await openAiPropose(api, 'fillRule', {
                    title: `✨ Fill rule: ${safeTitle}`,
                    ruleId: r.id,
                    aboutIds: about,
                });
                if (alive() && res && (res.applied || res.undone)) {
                    if (ui && typeof ui.refreshBadges === 'function') ui.refreshBadges();
                    if (ui.onlyRule && ui.afterRule) { ui.afterRule('rule:' + r.id); return; }
                    draw();
                }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about });
            } finally { b.disabled = false; }
            return;
        }
        if (a === 'why') { const slot = (b.closest('.phx-rule-ed') || host).querySelector('[data-rwhy]'); if (slot) slot.innerHTML = explainAutomationHtml(explainAutomation(api, 'rule', r.id)); return; }
        if (a === 'test') { if (b.disabled || (appSourceIdOf(r) && r.then && r.then.action === 'alert')) return; await api.runRule(r, { force: true, manual: true }); draw(); }
        if (a === 'dup') { const x = newRule(Object.assign(JSON.parse(JSON.stringify(r)), { id: undefined, name: r.name + ' (copy)', state: { armedTurn: m.turn || 0 } })); x.id = 'ru' + Date.now().toString(36); m.rules.push(x); ui.openRule = x.id; M.save(); if (ui.onlyRule && ui.afterRule) { ui.afterRule('rule:' + x.id); return; } draw(); }
        if (a === 'del' && await ctx().callGenericPopup(`Delete the rule “${esc(r.name)}”?`, ctx().POPUP_TYPE.CONFIRM)) { m.rules = m.rules.filter(x => x !== r); M.save(); if (ui.onlyRule && ui.afterRule) { ui.afterRule(null); return; } draw(); }
    });
    bindTriggers(host, key => {
        const holder = key.startsWith('rule:') ? m.rules.find(x => x.id === key.slice(5)) : null;
        return { holder, save: () => { if (holder && appSourceIdOf(holder)) holder.userEdited = true; M.save(); }, redraw: draw };
    });
    draw();
}

// Continuity & Lore panels: Knowledge Ledger, Character Memories body,
// spoiler-safe Names & Secrets overview, and Memory & State Inspector.
import { esc } from './engine.js';
import { secretOf } from './names.js';
import { captureUiState, restoreUiState } from './ui-helpers.js';
import { isHiddenMystery, containsHiddenSpoiler, redactForAuthor, hiddenMysteryIds, confirmDialog } from './ui-studio.js';

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const REDACTED = '[Hidden — spoiler-safe mystery]';
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isSafe = k => typeof k === 'string' && k.length > 0 && !BAD_KEYS.has(k);
const badNum = t => String(t.value ?? '').trim() === '' || !Number.isFinite(Number(t.value));
const deferredAbout = (m, it) => {
    const pl = (it && it.payload && typeof it.payload === 'object') ? it.payload : {};
    return hiddenMysteryIds(m, [it && it.charId, pl.charId, ...(Array.isArray(pl.ids) ? pl.ids : []), ...(Array.isArray(pl.knowers) ? pl.knowers : [])]);
};
const syncBadges = (api, ui) => {
    if (api && typeof api.updateBadge === 'function') { try { api.updateBadge(); } catch (e) { /* */ } }
    if (ui && typeof ui.refreshBadges === 'function') { try { ui.refreshBadges(); } catch (e) { /* */ } }
};
const fmtTime = at => {
    const d = new Date(Number(at) || 0);
    return at && Number.isFinite(d.getTime()) ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
};
function safeName(api, m, id) {
    if (!id) return '';
    try { const c = api.E().charById(id); if (c && c.name) return c.name; } catch (e) { /* */ }
    return (m && hasOwn(m.cast, id) && m.cast[id] && m.cast[id].name) || String(id);
}

/* ------------------------------------------------------------------ Knowledge Ledger */
export function renderLedgerTab(host, api, ui = {}) {
    const M = api.state.memory; const m = M.mem;
    if (!m) { host.innerHTML = '<small>Open a chat first.</small>'; return; }
    const st = ui.ledger || (ui.ledger = { who: '', src: '', q: '' });
    const nm = id => safeName(api, m, id);
    const draw = () => {
        const snap = captureUiState(host);
        const led = typeof api.knowledgeLedger === 'function' ? api.knowledgeLedger() : { byChar: {}, entries: [] };
        const ids = Object.keys(led.byChar || {}).filter(isSafe).sort((a, b) => nm(a).localeCompare(nm(b)));
        const q = String(st.q || '').trim().toLowerCase();
        const allEntries = Array.isArray(led.entries) ? led.entries : [];
        const rows = allEntries.filter(r => {
            if (!r) return false;
            const holderHid = hasOwn(m.cast, r.holder) && isHiddenMystery(m.cast[r.holder]);
            const aboutHid = !!(r.about && hasOwn(m.cast, r.about) && isHiddenMystery(m.cast[r.about]));
            const canShowShared = !holderHid && !aboutHid;
            const sharedList = Array.isArray(r.sharedWith) ? r.sharedWith : [];
            if (st.who && r.holder !== st.who) {
                const isCo = canShowShared && sharedList.includes(st.who)
                    && !allEntries.some(o => o && o !== r && o.holder === st.who && o.source === r.source && o.about === r.about && o.text === r.text);
                if (!isCo) return false;
            }
            if (st.src && r.source !== st.src) return false;
            const shown = holderHid ? REDACTED : redactForAuthor(m, r.text, { aboutId: aboutHid ? r.about : '' });
            const aboutSearch = holderHid ? '' : (r.about ? nm(r.about) : '');
            if (q && !`${nm(r.holder)} ${aboutSearch} ${r.source} ${shown}`.toLowerCase().includes(q)) return false;
            return true;
        });
        host.innerHTML = `
          <small>Read-only view of who knows what across phone facts, relationship knowledge, beliefs, secret-name knowers, and gated lorebook entries. Author unread badges never appear here.</small>
          <div class="phx-row" style="margin:6px 0">
            <select class="text_pole" data-lg-who style="max-width:14em"><option value="">All characters (${ids.length})</option>${ids.map(id => `<option value="${esc(id)}" ${st.who === id ? 'selected' : ''}>${esc(nm(id))}</option>`).join('')}</select>
            <select class="text_pole" data-lg-src style="max-width:12em">${[['', 'All sources'], ['mind', 'Phone facts (minds)'], ['knows', 'Knows about'], ['belief', 'Beliefs'], ['secret', 'Secret-name knowers'], ['lore', 'Lorebook entries']].map(([v, l]) => `<option value="${v}" ${st.src === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
            <input class="text_pole" data-lg-q value="${esc(st.q)}" placeholder="Filter visible entries…">
            <button type="button" class="menu_button phx-mini" data-jump="cast:web">🔗 Web</button>
            <button type="button" class="menu_button phx-mini" data-jump="continuity:state">🔎 Edit in State Inspector</button>
          </div>
          <div class="phx-table-wrap"><table class="phx-dash">
            <tr><th>Holder</th><th>Source</th><th>About</th><th>Entry</th></tr>
            ${rows.slice(0, 200).map(r => {
                const holderHid = hasOwn(m.cast, r.holder) && isHiddenMystery(m.cast[r.holder]);
                const aboutHid = !!(r.about && hasOwn(m.cast, r.about) && isHiddenMystery(m.cast[r.about]));
                const txt = holderHid ? REDACTED : redactForAuthor(m, r.text, { aboutId: aboutHid ? r.about : '' });
                const shared = !holderHid && !aboutHid && Array.isArray(r.sharedWith) && r.sharedWith.length ? ` <small class="phx-dim">(with ${esc(r.sharedWith.map(nm).join(', '))})</small>` : '';
                const aboutCell = holderHid ? (r.about ? '[hidden]' : '—') : (r.about ? esc(nm(r.about)) : '—');
                return `<tr>
                  <td><button type="button" class="phx-sw-link" data-lg-open="${esc(r.holder)}">${esc(nm(r.holder))}</button></td>
                  <td><span class="phx-badge phx-badge-est">${esc(r.source)}</span>${r.wrong ? ' <span class="phx-badge phx-badge-warn">mistaken</span>' : ''}</td>
                  <td><small>${aboutCell}</small></td>
                  <td class="${r.source === 'lore' ? 'phx-break' : ''}">${esc(txt)}${shared}${r.mesId != null ? ` <small class="phx-dim">#${esc(r.mesId)}</small>` : ''}</td>
                </tr>`;
            }).join('') || '<tr><td colspan="4"><small class="phx-dim">No matching knowledge entries.</small></td></tr>'}
          </table></div>
          ${rows.length > 200 ? `<small class="phx-dim">Showing first 200 of ${esc(rows.length)} entries.</small>` : ''}`;
        restoreUiState(host, snap);
    };
    host.onchange = e => {
        const t = e.target;
        if (t.dataset.lgWho !== undefined) { st.who = t.value; draw(); }
        else if (t.dataset.lgSrc !== undefined) { st.src = t.value; draw(); }
    };
    host.oninput = e => {
        if (e.target.dataset.lgQ !== undefined) { st.q = e.target.value; draw(); }
    };
    host.onclick = e => {
        const j = e.target.closest('[data-jump]'); if (j && ui.jump) { e.preventDefault(); e.stopPropagation(); ui.jump(j.dataset.jump); return; }
        const op = e.target.closest('[data-lg-open]'); if (op && ui.openProfile) { e.preventDefault(); ui.openProfile(op.dataset.lgOpen); }
    };
    draw();
}

/* ------------------------------------------------------------------ Character Memories body */
export function renderMemoriesBody(host, api, ui = {}) {
    const M = api.state.memory; const m = M.mem;
    const epoch = api.state.chatEpoch;
    const alive = () => M.mem === m && api.state.chatEpoch === epoch;
    const nm = id => safeName(api, m, id);
    const draw = () => {
        if (!alive()) return;
        const snap = captureUiState(host);
        const enabled = Object.values(m.cast || {}).filter(c => c && c.memories && c.memories.on && !c.pending);
        const inbox = typeof api.memoryInbox === 'function' ? api.memoryInbox() : (m.memoryInbox || []);
        const log = (typeof api.memoryLog === 'function' ? api.memoryLog() : (m.memoryLog || [])).filter(Boolean);
        const by = Object.create(null);
        let renderedCount = 0;
        for (const x of inbox) { if (!x || !isSafe(x.who)) continue; (by[x.who] = by[x.who] || []).push(x); renderedCount++; }
        host.innerHTML = `
          <div class="phx-sec">
            <b>Enabled on ${esc(enabled.length)} profile${enabled.length === 1 ? '' : 's'}</b> <small class="phx-dim">(characters &amp; NPCs, including profiles without a phone)</small>
            <div class="phx-chips">${enabled.map(c => `<button type="button" class="menu_button phx-mini" data-mm-prof="${esc(c.id)}">${esc(c.name || c.id)}${c.hasPhone === false ? ' · no phone' : ''} (${esc(c.memories.tokens || 400)} tok)</button>`).join('') || '<small class="phx-dim">None yet. Switch Memories on in a character’s Autonomy &amp; Memories tab.</small>'}</div>
          </div>
          <h4>Memory inbox ${renderedCount ? `<span class="phx-badge phx-badge-warn">${esc(renderedCount)}</span>` : ''}</h4>
          ${Object.keys(by).length ? Object.entries(by).map(([who, list]) => `<details open class="phx-sec phx-memgrp" data-dkey="memgrp-${esc(who)}">
            <summary><b>${esc(nm(who))}</b> <small>${esc(list.length)}</small> <button type="button" class="menu_button phx-mini" data-memall="${esc(who)}">✔ Approve all</button></summary>
            ${list.map(x => {
                const rawContent = String((x.entry && x.entry.content) || '');
                const rawComment = String((x.entry && x.entry.comment) || '');
                const hidWho = hasOwn(m.cast, who) && isHiddenMystery(m.cast[who]);
                const hideBody = hidWho || containsHiddenSpoiler(m, rawContent, { aboutId: who });
                const keys = ((x.entry && x.entry.key) || []).join(', ');
                const secKeys = ((x.entry && x.entry.keysecondary) || []).join(', ');
                const isRed = hideBody || containsHiddenSpoiler(m, rawComment, { aboutId: who }) || containsHiddenSpoiler(m, keys, { aboutId: who }) || containsHiddenSpoiler(m, secKeys, { aboutId: who });
                return `<div class="phx-memitem" data-memid="${esc(x.id)}"${isRed ? ' data-memred="1"' : ''}>
              <b>${esc(hidWho ? REDACTED : redactForAuthor(m, rawComment, { aboutId: who }))}</b>
              ${hideBody ? '<div class="phx-dim"><small>[Hidden — spoiler-safe mystery; text kept intact if approved]</small></div>' : `<textarea class="text_pole" rows="2" data-memtext>${esc(rawContent)}</textarea>`}
              <small class="phx-dim phx-break">Keys: ${esc(hidWho ? '[hidden]' : redactForAuthor(m, keys, { aboutId: who }))} · AND ANY: ${esc(hidWho ? '[hidden]' : redactForAuthor(m, secKeys, { aboutId: who }))}</small>
              <div class="phx-row"><button type="button" class="menu_button phx-mini" data-memact="ok">✔ Add to lorebook</button><button type="button" class="menu_button phx-mini" data-memact="drop">✕ Discard</button></div>
            </div>`;
            }).join('')}
          </details>`).join('') : `<small class="phx-dim">${api.S().memories.approve ? 'No memories waiting for approval.' : 'Memories go straight into this chat’s lorebook. Enable “Ask me first” above to review them here.'}</small>`}
          <details class="phx-sec" data-dkey="mem-log" style="margin-top:8px">
            <summary><b>Recent written memories</b> <small>(${esc(log.length)})</small></summary>
            ${log.slice(-30).reverse().map(l => {
                const hidWho = !!(l.who && hasOwn(m.cast, l.who) && isHiddenMystery(m.cast[l.who]));
                return `<div class="phx-witem"><small class="phx-dim">${esc(fmtTime(l.at))}${l.mesId != null ? ` · #${esc(l.mesId)}` : ''}</small> <b>${esc(nm(l.who))}</b>: ${esc(hidWho ? REDACTED : redactForAuthor(m, l.title || '', { aboutId: l.who }))}</div>`;
            }).join('') || '<small class="phx-dim">Nothing written in this chat yet.</small>'}
          </details>`;
        restoreUiState(host, snap);
        syncBadges(api, ui);
    };
    host.onclick = async e => {
        if (!alive()) return;
        const pr = e.target.closest('[data-mm-prof]');
        if (pr && ui.openProfile) { e.preventDefault(); ui.openProfile(pr.dataset.mmProf, { charTab: 'autonomy' }); return; }
        const ma = e.target.closest('[data-memact]');
        if (ma) {
            e.preventDefault();
            if (ma.disabled) return;
            const it = ma.closest('[data-memid]'); if (!it) return;
            const ta = it.querySelector('[data-memtext]');
            const act = ma.dataset.memact;
            const btns = Array.from(it.querySelectorAll('[data-memact]'));
            btns.forEach(x => { x.disabled = true; });
            try {
                if (ta && act !== 'drop') {
                    if (!alive()) return;
                    await api.memoryAction(it.dataset.memid, 'edit', ta.value);
                }
                if (!alive()) return;
                await api.memoryAction(it.dataset.memid, act);
            } catch (err) { if (alive()) toastr.error(String((err && err.message) || err), 'Phone Sim', { escapeHtml: true }); }
            finally { btns.forEach(x => { x.disabled = false; }); }
            if (!alive()) return;
            draw(); return;
        }
        const mall = e.target.closest('[data-memall]');
        if (mall) {
            e.preventDefault();
            if (mall.disabled) return;
            const grp = mall.closest('.phx-memgrp'); if (!grp) return;
            const allItems = [...grp.querySelectorAll('[data-memid]')];
            const visible = allItems.filter(it => !it.dataset.memred);
            const skipped = allItems.length - visible.length;
            if (!visible.length) {
                if (skipped) toastr.info(`${skipped} spoiler-redacted memor${skipped === 1 ? 'y' : 'ies'} skipped — review individually.`, 'Phone Sim');
                return;
            }
            mall.disabled = true;
            const msg = `Approve ${visible.length} memor${visible.length === 1 ? 'y' : 'ies'} for ${esc(nm(mall.dataset.memall))}?${skipped ? ` (${skipped} spoiler-redacted item${skipped === 1 ? '' : 's'} will be skipped for individual review.)` : ''}`;
            if (!(await confirmDialog(msg)) || !alive()) { mall.disabled = false; return; }
            try {
                for (const it of visible) {
                    if (!alive()) return;
                    const ta = it.querySelector('[data-memtext]');
                    try {
                        if (ta) await api.memoryAction(it.dataset.memid, 'edit', ta.value);
                        if (!alive()) return;
                        await api.memoryAction(it.dataset.memid, 'ok');
                    } catch (err) { if (alive()) toastr.error(String((err && err.message) || err), 'Phone Sim', { escapeHtml: true }); break; }
                }
            } finally { mall.disabled = false; }
            if (!alive()) return;
            draw();
        }
    };
    draw();
}

/* ------------------------------------------------------------------ Names & Secrets overview */
export function namesOverviewHtml(m, api) {
    if (!m) return '';
    const nm = id => safeName(api, m, id);
    const secs = Object.values(m.cast || {}).filter(c => c && c.secret && (Array.isArray(c.secret.names) ? c.secret.names.length : String(c.secret.names || '').trim()));
    const mysts = Object.values(m.cast || {}).filter(c => c && c.kind === 'mystery');
    return `
      <div class="phx-sec">
        <b>Profiles with secret real names (${esc(secs.length)})</b>
        <small class="phx-dim" style="display:block">Real names are intentionally omitted here; open a profile’s Identity &amp; Voice tab to edit them.</small>
        ${secs.map(c => {
            const active = secretOf(c);
            const kb = active ? active.knownBy.filter(id => hasOwn(m.cast, id)).map(nm) : [];
            return `<div class="phx-witem phx-row"><span style="flex:1"><b>${esc(c.name || c.id)}</b> <span class="phx-badge ${active ? 'phx-badge-warn' : 'phx-badge-act'}">${active ? 'hidden' : 'revealed'}</span>${active ? ` <small class="phx-dim">${kb.length ? `known to ${esc(kb.join(', '))}` : 'known to nobody yet'}</small>` : ''}</span>
              <button type="button" class="menu_button phx-mini" data-open-prof="${esc(c.id)}">Open profile</button></div>`;
        }).join('') || '<small class="phx-dim">No secret real names configured in this chat.</small>'}
      </div>
      <div class="phx-sec">
        <b>Mystery profiles (${esc(mysts.length)})</b>
        ${mysts.map(c => {
            const y = c.mystery || {};
            const hid = isHiddenMystery(c);
            const status = y.revealed ? 'revealed' : hid ? 'hidden (spoiler-safe)' : y.linkedTo ? 'linked (secret)' : 'unlinked';
            return `<div class="phx-witem phx-row"><span style="flex:1">🎭 <b>${esc(c.name || c.id)}</b> <small class="phx-dim">${esc(status)}${y.brief ? ' · safe brief set' : ' · no safe brief'}</small></span>
              <button type="button" class="menu_button phx-mini" data-open-prof="${esc(c.id)}">Open profile</button></div>`;
        }).join('') || '<small class="phx-dim">No mystery profiles in this chat.</small>'}
      </div>`;
}

/* ------------------------------------------------------------------ Memory & State Inspector */
export function stateInspectorHtml(api) {
    const M = api.state.memory; const m = M && M.mem;
    if (!m) return '<small>Open a chat first.</small>';
    const nm = id => safeName(api, m, id);
    const castIds = Object.keys(m.cast || {}).filter(isSafe).sort((a, b) => nm(a).localeCompare(nm(b)));
    const recs = typeof api.validRecords === 'function' ? api.validRecords() : [];
    const sums = typeof api.threadSummaries === 'function' ? api.threadSummaries() : [];
    const usage = typeof api.usageText === 'function' ? api.usageText().text : '';
    const w = (m.world && typeof m.world === 'object') ? m.world : {};
    const libW = (typeof api.library === 'function' && api.library() && api.library().world) || {};
    const flags = Array.isArray(m.flags) ? m.flags : [];
    const blocked = Array.isArray(m.blocked) ? m.blocked : [];
    const inv = (m.inventory && typeof m.inventory === 'object') ? m.inventory : {};
    const invKeys = Object.keys(inv).filter(k => isSafe(k) && Array.isArray(inv[k]) && inv[k].length);
    const minds = (m.minds && typeof m.minds === 'object') ? m.minds : {};
    const mindKeys = Object.keys(minds).filter(k => isSafe(k) && minds[k] && Array.isArray(minds[k].facts) && minds[k].facts.length);
    const nNotes = Array.isArray(m.narratorNotes) ? m.narratorNotes : [];
    const ruleLog = Array.isArray(m.ruleLog) ? m.ruleLog.filter(Boolean) : [];
    const outLog = Array.isArray(m.outreachLog) ? m.outreachLog.filter(Boolean) : [];
    const actLog = Array.isArray(m.activityLog) ? m.activityLog.filter(Boolean) : [];
    const allNotes = Array.isArray(m.notes) ? m.notes : [];
    const visNotes = [];
    const hidNotes = [];
    allNotes.forEach(x => { if (containsHiddenSpoiler(m, x)) hidNotes.push(x); else visNotes.push(x); });
    let deferred = [];
    try { deferred = typeof api.deferredQueue === 'function' ? (api.deferredQueue() || []) : (Array.isArray(m.deferred) ? m.deferred : []); } catch (e) { deferred = Array.isArray(m.deferred) ? m.deferred : []; }
    deferred = (Array.isArray(deferred) ? deferred : []).filter(Boolean);

    return `
      <div class="phx-dash-top">
        <div><b>${esc(recs.length)}</b> screens · <b>${esc(sums.length)}</b> chats · <b>${esc(sums.reduce((a, x) => a + ((x.lines && x.lines.length) || 0), 0))}</b> texts · <b>${esc(castIds.length)}</b> cast
          <br><small class="phx-dim phx-break">File: user/files/${esc(M.file || '')}</small>
          ${usage ? `<br><small>📊 ${esc(usage)}</small>` : ''}</div>
        <div class="phx-row">
          <button type="button" class="menu_button phx-mini" data-jump="settings:costs">💰 Cost Center</button>
          <button type="button" class="menu_button phx-mini" data-jump="continuity:memories">🧠 Memories</button>
          <button type="button" class="menu_button phx-mini" data-jump="settings:library">📚 Export / Wipe</button>
        </div>
      </div>

      <details class="phx-sec" data-dkey="st-world" open>
        <summary><b>🌐 World branding (<code>m.world</code>)</b> <small>carrier &amp; built-in app names (blank = library default)</small></summary>
        <div class="phx-grid2">
          <label>Carrier / network name <input class="text_pole" data-stw="networkName" value="${esc(w.networkName || '')}" placeholder="${esc(libW.networkName || 'Carrier')}"></label>
          <label>Chat app name <input class="text_pole" data-stw="chatAppName" value="${esc(w.chatAppName || '')}" placeholder="${esc(libW.chatAppName || 'Messages')}"></label>
          <label>Social app name <input class="text_pole" data-stw="socialAppName" value="${esc(w.socialAppName || '')}" placeholder="${esc(libW.socialAppName || 'Social')}"></label>
          <label>Default work portal <input class="text_pole" data-stw="defaultWork" value="${esc(w.defaultWork || '')}" placeholder="${esc(libW.defaultWork || 'Work Portal')}"></label>
        </div>
      </details>

      <details class="phx-sec" data-dkey="st-notes" open>
        <summary><b>📝 Continuity notes &amp; Story Queue</b> <small>${esc(allNotes.length)} notes</small></summary>
        <label>Continuity notes <small>(one per line; visible to phone AI &amp; narrator)</small><textarea class="text_pole" rows="5" data-st-notes>${esc(visNotes.join('\n'))}</textarea></label>
        ${hidNotes.length ? `<div data-st-hnotes><small class="phx-dim">Locked spoiler-safe notes (preserved when editing above; remove individually):</small>${hidNotes.map((_, hi) => `<div class="phx-witem phx-row" data-st-hnote="${hi}"><span class="phx-dim" style="flex:1">🔒 ${esc(REDACTED)} #${hi + 1}</span><button type="button" class="menu_button phx-mini phx-red" data-sta="note-del" data-hi="${hi}" title="Delete hidden note" aria-label="Delete hidden note ${hi + 1}">✕</button></div>`).join('')}</div>` : ''}
        <label>Story Queue (waiting for the narrator)</label>
        <pre class="phx-pre">${esc((m.queue || []).filter(q => q && q.status === 'new').map(q => {
            const about = hiddenMysteryIds(m, [q.by, ...(Array.isArray(q.chars) ? q.chars : []), ...(Array.isArray(q.knowers) ? q.knowers : [])]);
            return (q.checked ? '☑ ' : '☐ ') + redactForAuthor(m, q.text || '', { aboutId: about });
        }).join('\n') || '(empty)')}</pre>
      </details>

      <details class="phx-sec" data-dkey="st-flags" ${flags.length ? 'open' : ''}>
        <summary><b>🚩 Story flags (<code>m.flags</code>)</b> <small>(${esc(flags.length)})</small></summary>
        <div class="phx-chips">${flags.map((f, i) => `<span class="phx-mchip"><code>${esc(redactForAuthor(m, f))}</code><button type="button" class="phx-reset" data-sta="flag-del" data-i="${i}" title="Remove flag" aria-label="Remove flag">✕</button></span>`).join('') || '<small class="phx-dim">No flags set.</small>'}</div>
        <div class="phx-row"><input class="text_pole" data-st-flagnew placeholder="Add flag (e.g. met_captain, fired:ev1)"><button type="button" class="menu_button phx-mini" data-sta="flag-add">＋ Add</button></div>
      </details>

      <details class="phx-sec" data-dkey="st-blocked" ${blocked.length ? 'open' : ''}>
        <summary><b>🚫 Blocked IDs (<code>m.blocked</code>)</b> <small>(${esc(blocked.length)})</small></summary>
        <small class="phx-dim">Deleted characters prevented from being re-added automatically.</small>
        <div class="phx-chips">${blocked.map(id => `<span class="phx-mchip"><code>${esc(id)}</code><button type="button" class="menu_button phx-mini" data-sta="unblock" data-id="${esc(id)}">Unblock</button></span>`).join('') || '<small class="phx-dim">None blocked.</small>'}</div>
      </details>

      <details class="phx-sec" data-dkey="st-inv" ${invKeys.length ? 'open' : ''}>
        <summary><b>🎒 Inventory (<code>m.inventory</code>)</b> <small>(${esc(invKeys.reduce((a, k) => a + inv[k].length, 0))} items)</small></summary>
        ${invKeys.map(cid => {
            if (hasOwn(m.cast, cid) && isHiddenMystery(m.cast[cid])) {
                return `<div class="phx-witem"><b>${esc(nm(cid))}</b> <small class="phx-dim">[Hidden — spoiler-safe mystery · ${esc(inv[cid].length)} item(s)]</small></div>`;
            }
            return `<div class="phx-witem"><b>${esc(nm(cid))}</b>${inv[cid].map((it, i) => {
                const rawNm = String((it && it.name) || '');
                const hidNm = containsHiddenSpoiler(m, rawNm);
                return `<div class="phx-row" style="margin:3px 0" data-inv-row="${esc(cid)}" data-i="${i}">
          <input class="text_pole" data-invf="emoji" value="${esc((it && it.emoji) || '')}" placeholder="📦" style="max-width:3.2em;flex:0 0 3.2em">
          ${hidNm ? '<span class="phx-dim" style="flex:1">[Hidden — spoiler-safe mystery]</span>' : `<input class="text_pole" data-invf="name" value="${esc(rawNm)}" placeholder="Item name">`}
          <input class="text_pole" type="number" min="1" data-invf="n" value="${esc((it && it.n) ?? 1)}" style="max-width:5em;flex:0 0 5em">
          <button type="button" class="menu_button phx-mini phx-red" data-sta="inv-del" data-cid="${esc(cid)}" data-i="${i}">✕</button>
        </div>`;
            }).join('')}</div>`;
        }).join('') || '<small class="phx-dim">No inventory items yet.</small>'}
        ${castIds.length ? `<div class="phx-row" style="margin-top:6px">
          <select class="text_pole" data-st-invwho style="max-width:12em">${castIds.map(id => `<option value="${esc(id)}">${esc(nm(id))}</option>`).join('')}</select>
          <input class="text_pole" data-st-invname placeholder="New item name">
          <input class="text_pole" type="number" min="1" value="1" data-st-invn style="max-width:4.5em;flex:0 0 4.5em">
          <button type="button" class="menu_button phx-mini" data-sta="inv-add">＋ Add</button>
        </div>` : ''}
      </details>

      <details class="phx-sec" data-dkey="st-minds" ${mindKeys.length ? 'open' : ''}>
        <summary><b>💭 Phone-learned facts (<code>m.minds</code>)</b> <small>(${esc(mindKeys.reduce((a, k) => a + minds[k].facts.length, 0))})</small></summary>
        ${mindKeys.map(cid => {
            const hid = hasOwn(m.cast, cid) && isHiddenMystery(m.cast[cid]);
            if (hid) return `<div class="phx-witem"><b>${esc(nm(cid))}</b> <small class="phx-dim">[Hidden — spoiler-safe mystery · ${esc(minds[cid].facts.length)} fact(s)]</small></div>`;
            return `<div class="phx-witem"><b>${esc(nm(cid))}</b>${minds[cid].facts.map((f, i) => `<div class="phx-row" style="margin:2px 0">
              <span style="flex:1">${esc(redactForAuthor(m, (f && f.text) || ''))}${f && f.from ? ` <small class="phx-dim">(${esc(f.from)})</small>` : ''}</span>
              <button type="button" class="menu_button phx-mini phx-red" data-sta="mind-del" data-cid="${esc(cid)}" data-i="${i}">✕</button>
            </div>`).join('')}</div>`;
        }).join('') || '<small class="phx-dim">No recorded phone facts yet.</small>'}
        ${castIds.length ? `<div class="phx-row" style="margin-top:6px">
          <select class="text_pole" data-st-mindwho style="max-width:12em">${castIds.map(id => `<option value="${esc(id)}">${esc(nm(id))}</option>`).join('')}</select>
          <input class="text_pole" data-st-mindtext placeholder="Add a fact this character learned on their phone…">
          <button type="button" class="menu_button phx-mini" data-sta="mind-add">＋ Add</button>
        </div>` : ''}
      </details>

      <details class="phx-sec" data-dkey="st-nnotes" ${nNotes.length ? 'open' : ''}>
        <summary><b>🗒 Hidden narrator notes (<code>m.narratorNotes</code>)</b> <small>(${esc(nNotes.length)})</small></summary>
        ${nNotes.map((n, i) => `<div class="phx-witem phx-row"><span style="flex:1"><small class="phx-dim">#${esc(n && n.mesId != null ? n.mesId : '?')}</small> ${esc(redactForAuthor(m, (n && n.text) || ''))}</span>
          <button type="button" class="menu_button phx-mini phx-red" data-sta="nn-del" data-i="${i}">✕</button></div>`).join('') || '<small class="phx-dim">No hidden narrator notes.</small>'}
      </details>

      <details class="phx-sec" data-dkey="st-deferred" ${deferred.length ? 'open' : ''}>
        <summary><b>⏳ Deferred AI queue (<code>m.deferred</code>)</b> <small>(${esc(deferred.length)})</small></summary>
        <div class="phx-row" style="margin-bottom:4px">
          <button type="button" class="menu_button phx-mini" data-jump="settings:costs:queue">Open in Cost Center</button>
          ${deferred.length ? '<button type="button" class="menu_button phx-mini phx-red" data-sta="def-clear">🗑 Clear all</button>' : ''}
        </div>
        ${deferred.map(it => `<div class="phx-witem phx-row"><span style="flex:1"><b>${esc(redactForAuthor(m, it.label || it.kind || 'Job', { aboutId: deferredAbout(m, it) }))}</b> <small class="phx-dim">${esc(it.kind || '')} · p${esc(it.priority ?? 50)} · ~${esc(it.est || 0)} tok</small></span>
          <button type="button" class="menu_button phx-mini" data-sta="def-run" data-id="${esc(it.id)}">▶ Run</button>
          <button type="button" class="menu_button phx-mini" data-sta="def-drop" data-id="${esc(it.id)}">✕ Drop</button></div>`).join('') || '<small class="phx-dim">Queue is empty.</small>'}
      </details>

      <details class="phx-sec" data-dkey="st-actlog">
        <summary><b>📷 Activity log (<code>m.activityLog</code>)</b> <small>(${esc(actLog.length)})</small></summary>
        ${actLog.slice(-30).reverse().map(a => {
            const about = a && a.holder && hasOwn(m.cast, a.holder) && isHiddenMystery(m.cast[a.holder]) ? a.holder : '';
            return `<div class="phx-witem phx-row"><span style="flex:1"><small class="phx-dim">t${esc(a.turn ?? '?')} · ${esc(fmtTime(a.at))}</small> ${esc(redactForAuthor(m, a.text || a.kind || '', { aboutId: about }))}</span>
              ${a && a.id && typeof api.undoActivity === 'function' ? `<button type="button" class="menu_button phx-mini" data-sta="act-undo" data-id="${esc(a.id)}">↶ Undo</button>` : ''}</div>`;
        }).join('') || '<small class="phx-dim">No activity logged.</small>'}
      </details>

      <details class="phx-sec" data-dkey="st-rulelog">
        <summary><b>⚡ Rule log (<code>m.ruleLog</code>)</b> <small>(${esc(ruleLog.length)})</small></summary>
        ${ruleLog.length ? '<div class="phx-row"><button type="button" class="menu_button phx-mini phx-red" data-sta="rlog-clear">🗑 Clear log</button></div>' : ''}
        ${ruleLog.slice(-40).reverse().map(r => {
            const rl = (m.rules || []).find(x => x && x.id === r.rule);
            const about = hiddenMysteryIds(m, [r.from, r.charId, ...(Array.isArray(r.to) ? r.to : []), rl && rl.scope && rl.scope.kind === 'profile' ? rl.scope.id : '', ...(rl && rl.then && Array.isArray(rl.then.whoIds) ? rl.then.whoIds : [])]);
            return `<div class="phx-witem"><small class="phx-dim">t${esc(r.turn ?? '?')} · ${esc(fmtTime(r.at))}</small> <b>${esc(redactForAuthor(m, r.name || r.rule || '', { aboutId: about }))}</b>${r.summary ? ` — ${esc(redactForAuthor(m, r.summary, { aboutId: about }))}` : ''}</div>`;
        }).join('') || '<small class="phx-dim">No rule runs logged.</small>'}
      </details>

      <details class="phx-sec" data-dkey="st-outlog">
        <summary><b>📤 Outreach log (<code>m.outreachLog</code>)</b> <small>(${esc(outLog.length)})</small></summary>
        ${outLog.length ? '<div class="phx-row"><button type="button" class="menu_button phx-mini phx-red" data-sta="olog-clear">🗑 Clear log</button></div>' : ''}
        ${outLog.slice(-40).reverse().map(o => {
            const about = hiddenMysteryIds(m, [o.from, ...(Array.isArray(o.to) ? o.to : [])]);
            return `<div class="phx-witem"><small class="phx-dim">t${esc(o.turn ?? '?')} · ${esc(fmtTime(o.at))}</small> <b>${esc(nm(o.from))}</b>${Array.isArray(o.to) && o.to.length ? ` → ${esc(o.to.map(nm).join(', '))}` : ''}${Array.isArray(o.channels) && o.channels.length ? ` <small class="phx-dim">[${esc(o.channels.join(', '))}]</small>` : ''}${o.summary ? `<br><small>${esc(redactForAuthor(m, o.summary, { aboutId: about }))}</small>` : ''}</div>`;
        }).join('') || '<small class="phx-dim">No outreach logged.</small>'}
      </details>

      <details class="phx-sec" data-dkey="st-chats">
        <summary><b>💬 Chat transcripts</b> <small>(${esc(sums.length)})</small></summary>
        <div class="phx-chatlist">${sums.slice().reverse().map((su, idx) => {
            const suAbout = hiddenMysteryIds(m, [...(Array.isArray(su.members) ? su.members : []), ...(Array.isArray(su.lines) ? su.lines.map(l => l && l.sid) : [])]);
            const safeTitle = redactForAuthor(m, su.title || '', { aboutId: suAbout });
            const key = su.ckey && !containsHiddenSpoiler(m, su.ckey, { aboutId: suAbout }) ? su.ckey : String(idx);
            return `<details data-dkey="st-ch-${esc(key)}"><summary>${esc(safeTitle)} <small>(${esc((su.members || []).join(', '))}) · ${esc((su.lines || []).length)} texts</small></summary><pre class="phx-pre">${esc((su.lines || []).filter(Boolean).map(l => `[${l.sid}] ${l.time} ${redactForAuthor(m, l.text, { aboutId: suAbout })}`).join('\n'))}</pre></details>`;
        }).join('') || '<small class="phx-dim">No chats yet.</small>'}</div>
      </details>`;
}

export function renderStateTab(host, api, ui = {}) {
    const M = api.state.memory; const m = M.mem;
    const epoch = api.state.chatEpoch;
    const alive = () => M.mem === m && api.state.chatEpoch === epoch;
    const WORLD_KEYS = new Set(['networkName', 'chatAppName', 'socialAppName', 'defaultWork']);
    const draw = () => {
        if (!alive()) return;
        const snap = captureUiState(host);
        host.innerHTML = stateInspectorHtml(api);
        restoreUiState(host, snap);
    };
    host.onchange = e => {
        const t = e.target; if (!t || !alive()) return;
        if (t.dataset.stw && WORLD_KEYS.has(t.dataset.stw)) {
            m.world = (m.world && typeof m.world === 'object') ? m.world : {};
            const v = String(t.value || '').trim();
            if (v) m.world[t.dataset.stw] = v; else delete m.world[t.dataset.stw];
            M.save(); api.rebuildEngine(); api.refreshPopout(); api.decorateAll();
            return;
        }
        if (t.dataset.stNotes !== undefined) {
            const prev = Array.isArray(m.notes) ? m.notes : [];
            const hidden = prev.filter(x => containsHiddenSpoiler(m, x));
            const lines = String(t.value || '').split('\n').map(x => x.trim()).filter(Boolean);
            m.notes = [...lines, ...hidden];
            M.save(); api.updateInjection();
            return;
        }
        if (t.dataset.invf) {
            const row = t.closest('[data-inv-row]'); if (!row) return;
            const cid = row.dataset.invRow; const i = Number(row.dataset.i);
            if (!isSafe(cid) || !hasOwn(m.inventory, cid) || !Array.isArray(m.inventory[cid])) return;
            const it = m.inventory[cid][i]; if (!it) return;
            const k = t.dataset.invf;
            if (k === 'n') {
                if (badNum(t)) { t.value = it.n ?? 1; return; }
                it.n = Math.max(1, Math.round(Number(t.value)));
                t.value = it.n;
            }
            else if (k === 'name' || k === 'emoji') it[k] = String(t.value || '').trim();
            M.save();
        }
    };
    if (typeof host.addEventListener === 'function') {
        host.addEventListener('focusout', e => {
            const t = e && e.target;
            if (!t || !t.dataset || t.dataset.invf !== 'n' || !alive() || !badNum(t)) return;
            const row = t.closest('[data-inv-row]'); if (!row) return;
            const cid = row.dataset.invRow; const i = Number(row.dataset.i);
            if (!isSafe(cid) || !hasOwn(m.inventory, cid) || !Array.isArray(m.inventory[cid])) return;
            const it = m.inventory[cid][i];
            if (it) t.value = it.n ?? 1;
        });
    }
    host.onclick = async e => {
        const j = e.target.closest('[data-jump]');
        if (j && ui.jump) { e.preventDefault(); e.stopPropagation(); ui.jump(j.dataset.jump); return; }
        const b = e.target.closest('[data-sta]'); if (!b || !alive()) return;
        e.preventDefault();
        const a = b.dataset.sta;
        if (a === 'note-del') {
            const hi = Number(b.dataset.hi);
            if (!Array.isArray(m.notes) || !Number.isInteger(hi) || hi < 0) return;
            const findIdx = () => {
                let seen = 0;
                for (let i = 0; i < m.notes.length; i++) {
                    if (containsHiddenSpoiler(m, m.notes[i])) {
                        if (seen === hi) return i;
                        seen++;
                    }
                }
                return -1;
            };
            const idx0 = findIdx();
            if (idx0 < 0) return;
            const targetNote = m.notes[idx0];
            if (!(await confirmDialog(`Remove hidden spoiler-safe continuity note #${hi + 1}?`)) || !alive()) return;
            const idx1 = m.notes[idx0] === targetNote ? idx0 : m.notes.indexOf(targetNote);
            if (idx1 >= 0 && containsHiddenSpoiler(m, m.notes[idx1])) {
                m.notes.splice(idx1, 1);
                M.save(); api.updateInjection();
            }
            draw(); return;
        }
        if (a === 'flag-add') {
            const inp = host.querySelector('[data-st-flagnew]');
            const v = String((inp && inp.value) || '').trim();
            if (!v || BAD_KEYS.has(v)) return;
            m.flags = Array.isArray(m.flags) ? m.flags : [];
            if (!m.flags.includes(v)) m.flags.push(v);
            M.save(); draw(); return;
        }
        if (a === 'flag-del') {
            const i = Number(b.dataset.i); const cur = (m.flags || [])[i];
            if (cur === undefined) return;
            if (!(await confirmDialog(`Remove story flag <code>${esc(redactForAuthor(m, cur))}</code>?`)) || !alive()) return;
            m.flags.splice(i, 1); M.save(); draw(); return;
        }
        if (a === 'unblock') {
            const id = b.dataset.id;
            m.blocked = (m.blocked || []).filter(x => x !== id);
            M.save(); draw(); return;
        }
        if (a === 'inv-add') {
            const cid = (host.querySelector('[data-st-invwho]') || {}).value;
            const name = String(((host.querySelector('[data-st-invname]') || {}).value) || '').trim();
            const n = Math.max(1, Math.round(Number(((host.querySelector('[data-st-invn]') || {}).value) || 1) || 1));
            if (!isSafe(cid) || !name) return;
            m.inventory = (m.inventory && typeof m.inventory === 'object') ? m.inventory : {};
            if (!hasOwn(m.inventory, cid) || !Array.isArray(m.inventory[cid])) m.inventory[cid] = [];
            m.inventory[cid].push({ name, n, emoji: '📦', from: 'manual', at: Date.now(), day: (m.clock && m.clock.day) || null });
            M.save(); draw(); return;
        }
        if (a === 'inv-del') {
            const cid = b.dataset.cid; const i = Number(b.dataset.i);
            if (!isSafe(cid) || !hasOwn(m.inventory, cid) || !m.inventory[cid][i]) return;
            if (!(await confirmDialog(`Remove “${esc(redactForAuthor(m, m.inventory[cid][i].name || 'item'))}” from ${esc(safeName(api, m, cid))}’s inventory?`)) || !alive()) return;
            m.inventory[cid].splice(i, 1);
            if (!m.inventory[cid].length) delete m.inventory[cid];
            M.save(); draw(); return;
        }
        if (a === 'mind-add') {
            const cid = (host.querySelector('[data-st-mindwho]') || {}).value;
            const text = String(((host.querySelector('[data-st-mindtext]') || {}).value) || '').trim();
            if (!isSafe(cid) || !text) return;
            m.minds = (m.minds && typeof m.minds === 'object') ? m.minds : {};
            if (!hasOwn(m.minds, cid) || !m.minds[cid]) m.minds[cid] = { facts: [] };
            if (!Array.isArray(m.minds[cid].facts)) m.minds[cid].facts = [];
            m.minds[cid].facts.push({ text: text.slice(0, 400), at: Date.now(), from: 'manual' });
            M.save(); api.updateInjection(); draw(); return;
        }
        if (a === 'mind-del') {
            const cid = b.dataset.cid; const i = Number(b.dataset.i);
            if (!isSafe(cid) || !hasOwn(m.minds, cid) || !Array.isArray(m.minds[cid].facts) || !m.minds[cid].facts[i]) return;
            if (!(await confirmDialog('Remove this phone-learned fact?')) || !alive()) return;
            m.minds[cid].facts.splice(i, 1);
            M.save(); api.updateInjection(); draw(); return;
        }
        if (a === 'nn-del') {
            const i = Number(b.dataset.i);
            if (!Array.isArray(m.narratorNotes) || !m.narratorNotes[i]) return;
            if (!(await confirmDialog('Remove this hidden narrator note?')) || !alive()) return;
            m.narratorNotes.splice(i, 1);
            M.save(); api.updateInjection(); draw(); return;
        }
        if (a === 'def-run') {
            b.disabled = true;
            try { await api.runDeferredNow(b.dataset.id); }
            catch (err) { if (alive()) toastr.warning(String((err && err.message) || err), 'Phone Sim', { escapeHtml: true }); }
            if (!alive()) return;
            syncBadges(api, ui); draw(); return;
        }
        if (a === 'def-drop') { api.dropDeferred(b.dataset.id); syncBadges(api, ui); draw(); return; }
        if (a === 'def-clear') {
            if (!(await confirmDialog('Clear all deferred background AI jobs?')) || !alive()) return;
            api.clearDeferred(); syncBadges(api, ui); draw(); return;
        }
        if (a === 'act-undo') {
            b.disabled = true;
            try { await api.undoActivity(b.dataset.id); }
            catch (err) { if (alive()) toastr.error(String((err && err.message) || err), 'Phone Sim', { escapeHtml: true }); }
            draw(); return;
        }
        if (a === 'rlog-clear') {
            if (!(await confirmDialog('Clear the rule run log?')) || !alive()) return;
            m.ruleLog = []; M.save(); draw(); return;
        }
        if (a === 'olog-clear') {
            if (!(await confirmDialog('Clear the outreach log?')) || !alive()) return;
            m.outreachLog = []; M.save(); draw(); return;
        }
    };
    draw();
}

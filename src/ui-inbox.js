// Studio Hub 1: Overview & unified badged Review Inbox covering all 8+ queues.
import { esc } from './engine.js';
import { describe, watchState } from './watcher.js';
import { isArcLive } from './arcs.js';
import { resolveCharRef } from './asset-manifest.js';
import { captureUiState, restoreUiState } from './ui-helpers.js';
import { isHiddenMystery, containsHiddenSpoiler, containsPathSpoiler, redactForAuthor, redactPathForAuthor, hiddenMysteryIds, arcHiddenMysteryIds, confirmDialog, recoveredBackupBannerHtml, hostAliveGuard } from './ui-studio.js';
import { findMediaItem, isAssetOwnerHidden, hasHiddenSubject, photoAboutIds, hasStorageSpoiler } from './ui-images-meta.js';
import { conflictRewriteHtml, readConflictRewrite } from './ui-canon.js';
import { loreDraftLeversHtml, applyLoreDraftInput, restoreLoreDraftInput, approveLoreDraftFromCard } from './ui-lore.js';
import { makeAlive, safeToast } from './ui-propose.js';
import { setupBannerHtml, handleSetupBannerClick } from './ui-setup.js';
const LORE_OP_LABEL = { patch: '✏️ Patch', prepend: '⤴ Prepend to', append: '⤵ Append to', edit: '📝 Rewrite', delete: '🗑 Delete' };
const loreOpNote = (it, red = x => x) => { const op = it && it.op; if (!op || !op.action || op.action === 'add') return ''; return `${LORE_OP_LABEL[op.action] || op.action} existing entry #${op.uid}${op.title ? ` “${red(String(op.title).slice(0, 60))}”` : ''}${op.anchor ? ` · anchor “${red(op.anchor)}”` : ''}${op.canon ? ' · ⚓ CANON' : ''}`; };

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const REDACTED = '[Hidden — spoiler-safe mystery]';

function watcherView(M, m, p, nm) {
    const about = hiddenMysteryIds(m, [p && p.a, p && p.b, p && p.id, ...(Array.isArray(p && p.parties) ? p.parties : [])]);
    const rawVal = p && p.value != null ? (typeof p.value === 'object' ? JSON.stringify(p.value) : String(p.value)) : '';
    const rawBio = p && p.bio ? String(p.bio) : '';
    const rawWhy = p && p.why ? String(p.why) : '';
    const rawQuote = p && p.quote ? String(p.quote) : '';
    const rawHid = containsHiddenSpoiler(m, rawVal, { aboutId: about })
        || containsHiddenSpoiler(m, rawBio, { aboutId: about })
        || containsHiddenSpoiler(m, rawWhy, { aboutId: about });
    const desc = rawHid ? '' : describe(M, p, nm);
    const textHid = rawHid || containsHiddenSpoiler(m, desc, { aboutId: about });
    const quoteHid = !!rawQuote && containsHiddenSpoiler(m, rawQuote, { aboutId: about });
    return {
        text: textHid ? REDACTED : desc,
        quote: rawQuote ? (quoteHid ? REDACTED : rawQuote) : '',
        redacted: textHid || quoteHid,
    };
}

function loreView(m, it) {
    const en = (it && it.entry) || {};
    const title = String(en.comment || 'Entry').replace('[PhoneSim] ', '');
    const content = String(en.content || '');
    const book = String((it && it.book) || '');
    const about = hiddenMysteryIds(m, [it && it.charId, ...(Array.isArray(it && it.knowers) ? it.knowers : [])]);
    const sp = { aboutIds: about, includeSecretNames: true };
    const titleHid = containsPathSpoiler(m, title, sp);
    const bodyHid = containsPathSpoiler(m, content, sp);
    const bookHid = containsPathSpoiler(m, book, sp);
    const keysHid = containsPathSpoiler(m, (en.key || []).join(', '), sp)
        || containsPathSpoiler(m, (en.keysecondary || []).join(', '), sp);
    return {
        title: titleHid ? REDACTED : title,
        content: bodyHid ? REDACTED : content,
        book: bookHid ? REDACTED : book,
        redacted: titleHid || bodyHid || bookHid || keysHid,
    };
}

function memView(m, it, nm) {
    const en = (it && it.entry) || {};
    const hidWho = !!(it && it.who && hasOwn(m.cast, it.who) && isHiddenMystery(m.cast[it.who]));
    const about = hiddenMysteryIds(m, [it && it.who, ...(Array.isArray(it && it.about) ? it.about : [])]);
    const rawTitle = String(en.comment || nm(it && it.who));
    const rawContent = String(en.content || '');
    const titleHid = hidWho || containsHiddenSpoiler(m, rawTitle, { aboutId: about });
    const bodyHid = hidWho || containsHiddenSpoiler(m, rawContent, { aboutId: about });
    const keysHid = hidWho
        || containsHiddenSpoiler(m, (en.key || []).join(', '), { aboutId: about })
        || containsHiddenSpoiler(m, (en.keysecondary || []).join(', '), { aboutId: about });
    return {
        title: titleHid ? REDACTED : rawTitle,
        content: bodyHid ? REDACTED : rawContent,
        redacted: titleHid || bodyHid || keysHid,
    };
}

function deferredAbout(m, it) {
    const pl = (it && it.payload && typeof it.payload === 'object') ? it.payload : {};
    return hiddenMysteryIds(m, [it && it.charId, pl.charId, ...(Array.isArray(pl.ids) ? pl.ids : []), ...(Array.isArray(pl.knowers) ? pl.knowers : [])]);
}

function readPhotoSuggestions(api, m) {
    let list = [];
    try {
        list = typeof api.photoSuggestions === 'function'
            ? (api.photoSuggestions() || [])
            : (Array.isArray(m && m.photoSuggestions) ? m.photoSuggestions : []);
    } catch (_e) {
        list = Array.isArray(m && m.photoSuggestions) ? m.photoSuggestions : [];
    }
    return Array.isArray(list) ? list.filter(x => x && typeof x === 'object') : [];
}

function photoSugView(api, m, sg) {
    const jumpRef = (sg && (sg.assetId || sg.key || sg.photoId)) || '';
    const it = (sg && ((sg.key && findMediaItem(api, sg.key)) || (sg.assetId && findMediaItem(api, sg.assetId)) || (sg.photoId && findMediaItem(api, sg.photoId)))) || null;
    const tgtIds = (Array.isArray(sg && sg.triggerTargets) ? sg.triggerTargets : []).map(r => resolveCharRef(m, r) || r);
    const arcId = (sg && sg.arcId) || (it && it.arcId) || '';
    const arc = arcId && Array.isArray(m.quests) ? m.quests.find(q => q && q.id === arcId) : null;
    const about = [...new Set([...(it ? photoAboutIds(m, it) : []), ...hiddenMysteryIds(m, tgtIds), ...(arc ? arcHiddenMysteryIds(m, arc) : [])])];
    const hid = !!(it && (isAssetOwnerHidden(m, it) || hasHiddenSubject(m, it)));
    const rawName = String((sg && (sg.name || sg.photoId || sg.assetId)) || 'Photo');
    const rawDesc = String((sg && sg.desc) || '');
    const rawReason = String((sg && sg.reason) || '');
    const name = (hid || hasStorageSpoiler(m, rawName, about)) ? REDACTED : rawName;
    const desc = rawDesc ? ((hid || hasStorageSpoiler(m, rawDesc, about)) ? REDACTED : rawDesc) : '';
    const reason = rawReason ? ((hid || hasStorageSpoiler(m, rawReason, about)) ? REDACTED : rawReason) : '';
    return { name, desc, reason, hasRef: !!jumpRef };
}

function safeName(api, m, id) {
    if (!id) return '';
    if (id === 'shared') return 'Shared';
    if (id === 'public') return 'public';
    if (id === 'narrator') return 'narrator only';
    try { const c = api.E().charById(id); if (c && c.name) return c.name; } catch (e) { /* */ }
    return (m && hasOwn(m.cast, id) && m.cast[id] && m.cast[id].name) || String(id);
}

/** Pure HTML renderer for the Overview & Review Inbox hub (exported for tests). */
export function overviewHtml(api, { idSuffix = '' } = {}) {
    const M = api.state && api.state.memory;
    const m = M && M.mem;
    if (!m) return '<div class="phx-note">Open a chat to view its Overview &amp; Review Inbox.</div>';
    const s = api.S();
    const nm = id => safeName(api, m, id);
    const clk = m.clock || {};
    const clockStr = [clk.day ? `Day ${clk.day}` : 'Day 1', clk.date || clk.dateText || '', clk.time || ''].filter(Boolean).join(' · ');
    const povId = m.currentPov || (typeof api.activePov === 'function' ? api.activePov() : '') || '';
    const povLabel = povId ? `${nm(povId)}${m.povLocked ? ' 🔒' : ''}` : 'Auto';

    let unread = { personalTotal: 0, sharedTotal: 0, total: 0 };
    try { if (typeof api.unreadSummary === 'function') unread = api.unreadSummary({ persist: false }) || unread; } catch (e) { /* */ }

    const quests = Array.isArray(m.quests) ? m.quests : [];
    const liveArcs = quests.filter(q => q && isArcLive(q)).length;
    let autoRows = [];
    try { if (typeof api.automationRows === 'function') autoRows = api.automationRows() || []; } catch (e) { /* */ }
    const autoOn = autoRows.filter(r => r && r.on).length;
    const inboxCount = (api.NOTIF && typeof api.NOTIF.pendingInboxCount === 'function') ? api.NOTIF.pendingInboxCount(m) : 0;

    // 8+ queues
    const pendCast = Object.values(m.cast || {}).filter(c => c && typeof c === 'object' && c.pending);
    const ws = watchState(m);
    const wPend = Array.isArray(ws.pending) ? ws.pending : [];
    const wFlags = Array.isArray(ws.flags) ? ws.flags : [];
    const conflicts = (Array.isArray(m.conflicts) ? m.conflicts : []).filter(x => x && (!x.status || x.status === 'open'));
    const loreInbox = Array.isArray(m.loreInbox) ? m.loreInbox : [];
    const memInbox = Array.isArray(m.memoryInbox) ? m.memoryInbox : [];
    const arcPend = quests.filter(q => q && q.pendingAdvance && q.pendingAdvance.from === q.stage);
    const suggestions = Array.isArray(m.suggestions) ? m.suggestions : [];
    const photoSugs = readPhotoSuggestions(api, m);
    const imageSlots = Array.isArray(m.imageSlots) ? m.imageSlots : [];
    let needed = [];
    try { if (typeof api.neededPhotos === 'function') needed = api.neededPhotos() || []; } catch (e) { /* */ }
    let deferred = [];
    try { deferred = typeof api.deferredQueue === 'function' ? (api.deferredQueue() || []) : (Array.isArray(m.deferred) ? m.deferred : []); } catch (e) { deferred = Array.isArray(m.deferred) ? m.deferred : []; }
    let npcPromote = [];
    try { const ns = typeof api.npcStatus === 'function' ? api.npcStatus() : null; if (ns && Array.isArray(ns.promote)) npcPromote = ns.promote; } catch (e) { /* */ }

    const sec = (key, title, count, actionsHtml, bodyHtml, openDef = true) => `
      <details class="phx-sec phx-inbox-sec" data-dkey="ix-${esc(key)}" ${count && openDef ? 'open' : ''}>
        <summary><span style="flex:1"><b>${title}</b> <span class="phx-badge ${count ? 'phx-badge-warn' : 'phx-badge-est'}">${esc(count)}</span></span>${actionsHtml || ''}</summary>
        ${bodyHtml || '<small class="phx-dim">Nothing waiting.</small>'}
      </details>`;

    const castSec = sec('cast', '🆕 Pending cast', pendCast.length,
        `<span class="phx-row">${pendCast.length > 1 ? '<button type="button" class="menu_button phx-mini" data-ix="cast-all">✓ Keep all</button>' : ''}<button type="button" class="menu_button phx-mini" data-jump="cast:cast">Open</button></span>`,
        pendCast.map(c => {
            const hid = isHiddenMystery(c);
            const sub = hid ? 'mystery · hidden (spoiler-safe)' : [c.kind || 'character', c.role ? redactForAuthor(m, c.role) : ''].filter(Boolean).join(' · ');
            return `<div class="phx-witem phx-row"><span style="flex:1"><b>${esc(c.name || c.id)}</b> <small class="phx-dim">${esc(sub)}</small></span>
              <button type="button" class="menu_button phx-mini" data-ix="cast-keep" data-id="${esc(c.id)}">✓ Keep</button>
              <button type="button" class="menu_button phx-mini" data-ix="cast-drop" data-id="${esc(c.id)}">✕ Dismiss</button>
              <button type="button" class="menu_button phx-mini" data-ix="open-char" data-id="${esc(c.id)}">Profile</button></div>`;
        }).join(''));

    const watchSec = sec('watcher', '📝 Watcher updates &amp; flags', wPend.length + wFlags.length,
        `<span class="phx-row">${wPend.length > 1 ? '<button type="button" class="menu_button phx-mini" data-ix="w-all">✓ Approve all</button><button type="button" class="menu_button phx-mini" data-ix="w-dropall">Dismiss all</button>' : ''}${wFlags.length > 1 ? '<button type="button" class="menu_button phx-mini" data-ix="wf-clear">Clear flags</button>' : ''}<button type="button" class="menu_button phx-mini" data-jump="continuity:watcher">Open</button></span>`,
        [
            ...wPend.map(p => {
                const v = watcherView(M, m, p, nm);
                return `<div class="phx-witem"><div class="phx-row"><span style="flex:1"><span class="phx-wcert is-${esc(p.certainty || 'implied')}">${esc(p.certainty || 'implied')}</span> ${esc(v.text)}</span>
                  <button type="button" class="menu_button phx-mini" data-ix="w-ok" data-id="${esc(p.id)}">✓ Apply</button>
                  <button type="button" class="menu_button phx-mini" data-ix="w-drop" data-id="${esc(p.id)}">✕ Dismiss</button></div>
                  ${v.quote ? `<div class="phx-wquote">“${esc(v.quote)}”</div>` : ''}</div>`;
            }),
            ...wFlags.map(f => {
                const about = hiddenMysteryIds(m, [f && f.a, f && f.b, ...(Array.isArray(f && f.parties) ? f.parties : [])]);
                return `<div class="phx-witem phx-wflag phx-row"><span style="flex:1">⚠ ${esc(redactForAuthor(m, f.value || '', { aboutId: about }))}</span>
              <button type="button" class="menu_button phx-mini" data-ix="wf-ok" data-id="${esc(f.id)}">✓ Noted</button></div>`;
            }),
        ].join(''));

    const canonSec = sec('canon', '⚖ Canon conflicts', conflicts.length,
        '<button type="button" class="menu_button phx-mini" data-jump="continuity:canon">Open</button>',
        conflicts.map((x, ci) => {
            const storyWins = x.winner === x.factSrc;
            const about = hiddenMysteryIds(m, [x.a, x.b]);
            const sp = { aboutIds: about, includeSecretNames: true };
            const src = x.src === 'lore' ? `lorebook “${redactPathForAuthor(m, x.book || '', sp)}”` : x.src === 'card' ? 'character card' : 'DES tracker';
            return `<div class="phx-witem phx-conflict" data-ix-cid="${esc(x.id)}"><div><b>${esc(redactPathForAuthor(m, x.fact || '', sp))}</b> <small class="phx-dim">vs ${esc(src)}</small></div>
              ${x.excerpt ? `<div class="phx-wquote">“${esc(redactPathForAuthor(m, String(x.excerpt), sp).slice(0, 220))}”</div>` : ''}
              ${storyWins ? conflictRewriteHtml(x, api, { dkeyPrefix: 'ix-canon-rw', idPrefix: `phx-ix-cf${idSuffix}-${ci}` }) : ''}
              <div class="phx-row">${storyWins && x.src === 'lore' ? `<button type="button" class="menu_button phx-mini" data-ix="cf-override" data-id="${esc(x.id)}">＋ Chat override</button>${x.rewrite ? `<button type="button" class="menu_button phx-mini" data-ix="cf-edit" data-id="${esc(x.id)}">✎ Edit entry</button>` : ''}` : ''}${storyWins ? `<button type="button" class="menu_button phx-mini" data-ix="cf-copy" data-id="${esc(x.id)}">📋 Copy fix</button>` : ''}
                <button type="button" class="menu_button phx-mini" data-ix="cf-keep" data-id="${esc(x.id)}">↩ Keep older</button>
                <button type="button" class="menu_button phx-mini" data-ix="cf-dismiss" data-id="${esc(x.id)}">✕ Dismiss</button></div></div>`;
        }).join(''));

    const loreSec = sec('lore', '🗂 Lore inbox', loreInbox.length,
        `<span class="phx-row">${loreInbox.length > 1 ? '<button type="button" class="menu_button phx-mini" data-ix="lore-all">✓ Approve all</button>' : ''}<button type="button" class="menu_button phx-mini" data-jump="continuity:lore">Open</button></span>`,
        loreInbox.map((it, li) => {
            const v = loreView(m, it);
            return `<div class="phx-witem" data-ix-li="${esc(it.id)}"><div class="phx-row"><span style="flex:1"><b>${esc(v.title)}</b> <small class="phx-dim">→ ${esc(v.book)}</small></span>
              <button type="button" class="menu_button phx-mini" data-ix="lore-ok" data-id="${esc(it.id)}">✓ Approve</button>
              <button type="button" class="menu_button phx-mini" data-ix="lore-drop" data-id="${esc(it.id)}">✕ Reject</button></div>
              <small class="phx-dim">${esc(v.content.slice(0, 200))}</small>
              <details data-dkey="ix-lore-ed-${esc(it.id)}"><summary><small>Edit World Info levers</small></summary>${loreDraftLeversHtml(it, api, { dkeyPrefix: 'ix-lore-wi', idPrefix: `phx-ix-lw${idSuffix}-${li}` })}</details></div>`;
        }).join(''));

    const memSec = sec('memories', '🧠 Memory inbox', memInbox.length,
        `<span class="phx-row">${memInbox.length > 1 ? '<button type="button" class="menu_button phx-mini" data-ix="mem-all">✓ Approve all</button>' : ''}<button type="button" class="menu_button phx-mini" data-jump="continuity:memories">Open</button></span>`,
        memInbox.map(it => {
            const v = memView(m, it, nm);
            return `<div class="phx-witem"><div class="phx-row"><span style="flex:1"><b>${esc(v.title)}</b> <small class="phx-dim">${esc(nm(it.who))}</small></span>
              <button type="button" class="menu_button phx-mini" data-ix="mem-ok" data-id="${esc(it.id)}">✓ Approve</button>
              <button type="button" class="menu_button phx-mini" data-ix="mem-drop" data-id="${esc(it.id)}">✕ Discard</button></div>
              ${loreOpNote(it) && !v.redacted ? `<small>${esc(loreOpNote(it))}</small>` : ''}<small class="phx-dim">${esc(v.content.slice(0, 200))}</small></div>`;
        }).join(''));

    const arcSec = sec('arcs', '🧩 Pending arc beat advances', arcPend.length,
        '<button type="button" class="menu_button phx-mini" data-jump="plot:quests">Open</button>',
        arcPend.map(q => {
            const p = q.pendingAdvance || {};
            const about = arcHiddenMysteryIds(m, q);
            const nextSt = (q.stages || [])[p.to];
            const nextName = (nextSt && nextSt.name) || `Beat ${(Number(p.to) || 0) + 1}`;
            const needsUnlock = !!(nextSt && nextSt.phase === 'climax' && !q.revealUnlocked);
            return `<div class="phx-witem phx-row"><span style="flex:1"><b>${esc(redactForAuthor(m, q.name || q.id, { aboutId: about }))}</b> → <b>${esc(redactForAuthor(m, nextName, { aboutId: about }))}</b> <small class="phx-dim">(${esc(redactForAuthor(m, p.reason || 'ready', { aboutId: about }))})</small></span>
              ${needsUnlock
                  ? `<button type="button" class="menu_button phx-mini" data-ix="arc-unlock" data-id="${esc(q.id)}">🔓 Unlock &amp; advance</button>`
                  : `<button type="button" class="menu_button phx-mini" data-ix="arc-ok" data-id="${esc(q.id)}">✓ Advance</button>`}
              <button type="button" class="menu_button phx-mini" data-ix="arc-drop" data-id="${esc(q.id)}">✕ Not yet</button>
              <button type="button" class="menu_button phx-mini" data-ix="open-arc" data-id="${esc(q.id)}">Arc</button></div>`;
        }).join(''));

    const sugSec = sec('suggestions', '📣 Event suggestions', suggestions.length,
        `<span class="phx-row">${suggestions.length > 1 ? '<button type="button" class="menu_button phx-mini" data-ix="sug-dropall">Dismiss all</button>' : ''}<button type="button" class="menu_button phx-mini" data-jump="plot:events">Open</button></span>`,
        suggestions.map(sg => `<div class="phx-witem"><div class="phx-row"><span style="flex:1"><b>${esc(redactForAuthor(m, sg.name || sg.eventId || 'Suggestion'))}</b></span>
            <button type="button" class="menu_button phx-mini" data-ix="sug-run" data-id="${esc(sg.id)}">▶ Fire</button>
            <button type="button" class="menu_button phx-mini" data-ix="sug-drop" data-id="${esc(sg.id)}">✕ Dismiss</button>
            ${sg.eventId ? `<button type="button" class="menu_button phx-mini" data-ix="open-ev" data-id="${esc(sg.eventId)}">Event</button>` : ''}</div>
            ${sg.prompt ? `<small class="phx-dim">${esc(redactForAuthor(m, String(sg.prompt)).slice(0, 180))}</small>` : ''}</div>`).join(''));

    const photoSugSec = sec('photosugs', '🖼 Photo trigger suggestions', photoSugs.length,
        `<span class="phx-row">${photoSugs.length > 1 ? '<button type="button" class="menu_button phx-mini" data-ix="psg-dropall">Dismiss all</button>' : ''}<button type="button" class="menu_button phx-mini" data-jump="apps:images">Open</button></span>`,
        photoSugs.map(sg => {
            const v = photoSugView(api, m, sg);
            const showDesc = v.desc && v.desc !== v.name;
            return `<div class="phx-witem" data-psg-id="${esc(sg.id)}"><div class="phx-row"><span style="flex:1"><b>${esc(v.name)}</b>${v.reason ? ` <small class="phx-dim">(${esc(v.reason)})</small>` : ''}</span>
              <button type="button" class="menu_button phx-mini" data-ix="psg-unlock" data-id="${esc(sg.id)}">🔓 Unlock</button>
              <button type="button" class="menu_button phx-mini" data-ix="psg-offer" data-id="${esc(sg.id)}">🤖 Offer to AI</button>
              <button type="button" class="menu_button phx-mini" data-ix="psg-deliver" data-id="${esc(sg.id)}">📥 Deliver</button>
              <button type="button" class="menu_button phx-mini" data-ix="psg-dismiss" data-id="${esc(sg.id)}">✕ Dismiss</button>
              ${v.hasRef ? `<button type="button" class="menu_button phx-mini" data-ix="open-photo" data-id="${esc(sg.id)}">View</button>` : ''}</div>
              ${showDesc ? `<small class="phx-dim">${esc(v.desc.slice(0, 200))}</small>` : ''}</div>`;
        }).join(''));

    const picSec = sec('images', '📷 Waiting &amp; needed pictures', imageSlots.length + needed.length,
        `<span class="phx-row">${imageSlots.length > 1 ? '<button type="button" class="menu_button phx-mini" data-ix="img-dropall">Dismiss waiting</button>' : ''}<button type="button" class="menu_button phx-mini" data-jump="apps:images:generated">Pictures</button></span>`,
        [
            ...imageSlots.map((x, i) => {
                const about = x && x.owner && hasOwn(m.cast, x.owner) && isHiddenMystery(m.cast[x.owner]) ? x.owner : '';
                return `<div class="phx-witem phx-row"><span style="flex:1">🎨 <b>${esc(redactForAuthor(m, x.desc || x.id || 'Picture', { aboutId: about }))}</b> <small class="phx-dim">${esc(x.use || '')}${x.owner ? ' · ' + esc(nm(x.owner)) : ''}${x.reason ? ' · ' + esc(redactForAuthor(m, x.reason, { aboutId: about })) : ''}</small></span>
              <button type="button" class="menu_button phx-mini" data-ix="img-gen" data-i="${i}">🎨 Generate</button>
              <button type="button" class="menu_button phx-mini" data-ix="img-drop" data-i="${i}">✕ Dismiss</button></div>`;
            }),
            ...needed.slice(0, 10).map(x => {
                const about = x && x.owner && hasOwn(m.cast, x.owner) && isHiddenMystery(m.cast[x.owner]) ? x.owner : '';
                return `<div class="phx-witem phx-row"><span style="flex:1">📷 <b>${esc(redactForAuthor(m, x.desc || x.id || 'Photo', { aboutId: about }))}</b> <small class="phx-dim">needed · ${esc(nm(x.owner))}</small></span>
              <button type="button" class="menu_button phx-mini" data-jump="apps:images:needed">Assign / Generate</button></div>`;
            }),
            needed.length > 10 ? `<small class="phx-dim">…and ${esc(needed.length - 10)} more needed photos in Pictures.</small>` : '',
        ].join(''));

    const defSec = sec('deferred', '⏳ Deferred AI queue', deferred.length,
        '<button type="button" class="menu_button phx-mini" data-jump="settings:costs:queue">Open queue</button>',
        deferred.slice(0, 8).map(it => `<div class="phx-witem phx-row"><span style="flex:1"><b>${esc(redactForAuthor(m, it.label || it.kind || 'Job', { aboutId: deferredAbout(m, it) }))}</b> <small class="phx-dim">${esc(it.kind || '')} · ~${esc(it.est || 0)} tok</small></span>
          <button type="button" class="menu_button phx-mini" data-ix="def-run" data-id="${esc(it.id)}">▶ Run</button>
          <button type="button" class="menu_button phx-mini" data-ix="def-drop" data-id="${esc(it.id)}">✕ Drop</button></div>`).join(''),
        false);

    const npcSec = npcPromote.length ? sec('npcs', '🧍 NPCs ready to promote', npcPromote.length,
        '<button type="button" class="menu_button phx-mini" data-jump="cast:npcs">Open</button>',
        npcPromote.map(p => `<div class="phx-witem phx-row"><span style="flex:1"><b>${esc(p.name)}</b> <small class="phx-dim">named in ${esc(p.n)} replies</small></span>
          <button type="button" class="menu_button phx-mini" data-ix="npc-promote" data-id="${esc(p.id)}">⬆ Promote</button>
          <button type="button" class="menu_button phx-mini" data-ix="npc-keep" data-id="${esc(p.id)}">Keep NPC</button></div>`).join('')) : '';

    const hasSetup = typeof api.openStorySetup === 'function';
    return `
      ${recoveredBackupBannerHtml(api)}
      ${setupBannerHtml(api)}
      <div class="phx-status-grid">
        <div><b>${esc(clockStr)}</b><small>Story clock · turn ${esc(m.turn || 0)}</small></div>
        <div><b>${esc(povLabel)}</b><small>Active POV</small></div>
        <div><b>${esc(unread.total || 0)}</b><small>Unread (${esc(unread.personalTotal || 0)} personal · ${esc(unread.sharedTotal || 0)} shared)</small></div>
        <div><b>${esc(liveArcs)}</b><small>Active plot arc${liveArcs === 1 ? '' : 's'}</small></div>
        <div><b>${esc(autoOn)} / ${esc(autoRows.length)}</b><small>Automations on${s.ai && s.ai.pauseBackground ? ' · ⏸ paused' : ''}</small></div>
        <div><b>${esc(inboxCount)}</b><small>Pending review</small></div>
      </div>
      <div class="phx-row" style="margin:6px 0 10px">
        <button type="button" class="menu_button" data-ix="setup" data-storysetup="1" title="${hasSetup ? 'Run the 5-step Story Setup wizard' : 'Set this story’s start date'}">✨ Story Setup</button>
        <button type="button" class="menu_button" data-ix="openphone">📱 Open phone</button>
        <button type="button" class="menu_button" data-ix="scan">🔍 Detect cast</button>
        ${unread.total ? '<button type="button" class="menu_button phx-mini" data-ix="markread">✓ Mark all read</button>' : ''}
        <button type="button" class="menu_button phx-mini" data-ix="refresh">↻ Refresh</button>
      </div>
      ${inboxCount === 0 && !wFlags.length && !needed.length && !deferred.length && !npcPromote.length && !photoSugs.length ? '<div class="phx-note">✓ All review queues are clear.</div>' : ''}
      ${castSec}${watchSec}${canonSec}${loreSec}${memSec}${arcSec}${sugSec}${photoSugSec}${picSec}${npcSec}${defSec}`;
}

export function renderOverviewTab(host, api, ui = {}) {
    const M = api.state.memory;
    const m = M.mem;
    const alive = makeAlive(api, hostAliveGuard(host, ui));
    const idSuffix = (ui && ui.idSuffix) || '';
    const draw = () => {
        if (!alive()) return;
        const snap = captureUiState(host);
        host.innerHTML = overviewHtml(api, { idSuffix });
        restoreUiState(host, snap);
        if (typeof api.updateBadge === 'function') { try { api.updateBadge(); } catch (e) { /* */ } }
        if (typeof ui.refreshBadges === 'function') { try { ui.refreshBadges(); } catch (e) { /* */ } }
    };
    if (host._phxIxFoCleanup) { try { host._phxIxFoCleanup(); } catch (_e) { /* */ } }
    if (typeof host.addEventListener === 'function') {
        const onFo = e => {
            if (!alive()) return;
            const t = e && e.target;
            if (!t || !t.dataset || t.dataset.le === undefined || typeof t.closest !== 'function') return;
            const card = t.closest('[data-ix-li]');
            const it = card && (m.loreInbox || []).find(x => x && x.id === card.dataset.ixLi);
            if (it) restoreLoreDraftInput(t, it, api);
        };
        host.addEventListener('focusout', onFo);
        const cleanupFo = () => {
            if (typeof host.removeEventListener === 'function') host.removeEventListener('focusout', onFo);
            if (host._phxIxFoCleanup === cleanupFo) host._phxIxFoCleanup = null;
        };
        host._phxIxFoCleanup = cleanupFo;
        if (ui && typeof ui.setCleanup === 'function') ui.setCleanup(cleanupFo);
    }
    host.onchange = e => {
        if (!alive()) return;
        const t = e && e.target;
        const card = t && typeof t.closest === 'function' ? t.closest('[data-ix-li]') : null;
        if (!card) return;
        const it = (m.loreInbox || []).find(x => x.id === card.dataset.ixLi);
        if (it) applyLoreDraftInput(card, t, it, api);
    };
    host.onclick = async e => {
        if (!alive()) return;
        if (e.target && typeof e.target.closest === 'function' && e.target.closest('[data-setup-act]')) {
            e.preventDefault(); e.stopPropagation();
            await handleSetupBannerClick(e.target, api, { alive, onChange: () => draw() });
            return;
        }
        const j = e.target.closest('[data-jump]');
        if (j) { e.preventDefault(); e.stopPropagation(); if (typeof ui.jump === 'function') ui.jump(j.dataset.jump); return; }
        const b = e.target.closest('[data-ix]');
        if (!b || b.disabled) return;
        e.preventDefault(); e.stopPropagation();
        const a = b.dataset.ix; const id = b.dataset.id;
        const nm = x => safeName(api, m, x);
        const confirmBulkApprove = async (items, isRed, noun, plural) => {
            const visible = items.filter(x => !isRed(x));
            const skipped = items.length - visible.length;
            if (!visible.length) {
                if (skipped) toastr.info(`${skipped} spoiler-redacted ${skipped === 1 ? noun : plural} skipped — review individually.`, 'Phone Sim', { escapeHtml: true });
                return null;
            }
            const msg = `Approve ${visible.length} ${visible.length === 1 ? noun : plural}?${skipped ? ` (${skipped} spoiler-redacted item${skipped === 1 ? '' : 's'} will be skipped for individual review.)` : ''}`;
            b.disabled = true;
            const ok = await confirmDialog(msg);
            if (!ok || !alive()) { b.disabled = false; return null; }
            return visible;
        };
        try {
            if (a === 'refresh') { draw(); return; }
            if (a === 'openphone') { api.openPopout(); return; }
            if (a === 'scan') { b.disabled = true; await api.scanCast(); if (!alive()) return; draw(); return; }
            if (a === 'markread') { if (typeof api.markAllRead === 'function') api.markAllRead(null); draw(); return; }
            if (a === 'setup') {
                b.disabled = true;
                if (typeof api.openStorySetup === 'function') await api.openStorySetup();
                else if (typeof api.askStoryStart === 'function') {
                    await api.askStoryStart({ force: true });
                    if (alive()) toastr.info('Start date check complete.', 'Phone Sim', { escapeHtml: true });
                }
                if (!alive()) return;
                draw(); return;
            }
            if (a === 'open-char' && ui.openProfile) { ui.openProfile(id); return; }
            if (a === 'open-arc' && ui.openTab) { ui.openTab('quests', 'arcs', { questId: id }); return; }
            if (a === 'open-ev' && ui.openTab) { ui.openTab('events', id); return; }
            if (a === 'open-photo') {
                const sg = readPhotoSuggestions(api, m).find(x => x.id === id);
                const ref = sg && (sg.assetId || sg.key || sg.photoId);
                if (!ref) return;
                if (typeof ui.openTab === 'function') ui.openTab('images', null, { photo: ref });
                else if (typeof api.openManager === 'function') api.openManager(null, { tab: 'images', photo: ref });
                return;
            }
            if (a === 'psg-unlock' || a === 'psg-offer' || a === 'psg-deliver' || a === 'psg-dismiss') {
                const act = a.slice(4);
                const row = typeof b.closest === 'function' ? b.closest('[data-psg-id]') : null;
                const sibs = row && typeof row.querySelectorAll === 'function'
                    ? Array.from(row.querySelectorAll('button[data-ix]')).filter(x => x.dataset && String(x.dataset.ix || '').startsWith('psg-'))
                    : [b];
                if (!sibs.includes(b)) sibs.push(b);
                for (const x of sibs) x.disabled = true;
                let ok = false;
                try {
                    ok = await api.photoSuggestionAction(id, act);
                } finally {
                    for (const x of sibs) x.disabled = false;
                }
                if (!alive()) return;
                if (!ok) {
                    const msg = act === 'deliver'
                        ? 'Could not deliver that photo (picture missing, in inbox/other chat, a sprite, or no allowed recipient).'
                        : act === 'dismiss'
                            ? 'Could not dismiss that photo suggestion.'
                            : 'Could not apply that photo suggestion (picture missing or could not be saved).';
                    toastr.warning(msg, 'Phone Sim', { escapeHtml: true });
                }
                draw(); return;
            }
            if (a === 'psg-dropall') {
                const list = readPhotoSuggestions(api, m).slice();
                if (!list.length) return;
                const allBtns = typeof host.querySelectorAll === 'function'
                    ? Array.from(host.querySelectorAll('button[data-ix]')).filter(x => x.dataset && String(x.dataset.ix || '').startsWith('psg-'))
                    : [b];
                if (!allBtns.includes(b)) allBtns.push(b);
                for (const x of allBtns) x.disabled = true;
                let failed = 0;
                try {
                    if (!(await confirmDialog(`Dismiss all ${list.length} photo trigger suggestion${list.length === 1 ? '' : 's'}?`)) || !alive()) return;
                    for (const sg of list) {
                        if (!alive()) return;
                        const ok = await api.photoSuggestionAction(sg.id, 'dismiss');
                        if (!ok) failed++;
                    }
                } finally {
                    for (const x of allBtns) x.disabled = false;
                }
                if (!alive()) return;
                if (failed) toastr.warning(`Could not dismiss ${failed} photo suggestion${failed === 1 ? '' : 's'}.`, 'Phone Sim', { escapeHtml: true });
                draw(); return;
            }
            if (a === 'cast-keep') { api.acceptCast([id]); draw(); return; }
            if (a === 'cast-drop') { api.dismissCast([id]); draw(); return; }
            if (a === 'cast-all') { api.acceptCast(api.pendingCast().map(c => c.id)); draw(); return; }
            if (a === 'w-ok') { api.watcherAction('accept', id); draw(); return; }
            if (a === 'w-drop') { api.watcherAction('dismiss', id); draw(); return; }
            if (a === 'w-all') {
                const visible = await confirmBulkApprove([...(watchState(m).pending || [])], p => watcherView(M, m, p, nm).redacted, 'watcher update', 'watcher updates');
                if (!visible) return;
                for (const p of visible) { if (!alive()) return; api.watcherAction('accept', p.id); }
                draw(); return;
            }
            if (a === 'w-dropall') {
                const n = (watchState(m).pending || []).length;
                if (!n) return;
                b.disabled = true;
                if (!(await confirmDialog(`Dismiss all ${n} pending watcher update${n === 1 ? '' : 's'}?`)) || !alive()) { b.disabled = false; return; }
                api.watcherAction('dismissall'); draw(); return;
            }
            if (a === 'wf-ok') { api.watcherAction('dismissflag', id); draw(); return; }
            if (a === 'wf-clear') {
                const n = (watchState(m).flags || []).length;
                if (!n) return;
                b.disabled = true;
                if (!(await confirmDialog(`Clear all ${n} watcher continuity flag${n === 1 ? '' : 's'}?`)) || !alive()) { b.disabled = false; return; }
                api.watcherAction('clearflags'); draw(); return;
            }
            if (a.startsWith('cf-')) {
                const act = a.slice(3);
                const cf = (m.conflicts || []).find(x => x && x.id === id);
                const about = cf ? hiddenMysteryIds(m, [cf.a, cf.b]) : [];
                b.disabled = true;
                let res;
                try {
                    if (act === 'edit') {
                        const rw = readConflictRewrite(b.closest('[data-ix-cid]'));
                        res = await (rw !== undefined ? api.conflictAction(id, 'edit', { rewrite: rw }) : api.conflictAction(id, 'edit'));
                    } else {
                        res = await api.conflictAction(id, act);
                    }
                } catch (err) {
                    if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about });
                    return;
                } finally { b.disabled = false; }
                if (!alive()) return;
                if (res === false || (res && res.ok === false)) {
                    if (res && !res.aborted && !res.cancelled && res.error) {
                        safeToast(res.reason === 'busy' ? 'info' : 'warning', res.error, api, { aboutIds: about, isError: true });
                    }
                    return;
                }
                draw(); return;
            }
            if (a === 'lore-ok') {
                const it = (m.loreInbox || []).find(x => x.id === id);
                if (it) {
                    const about = hiddenMysteryIds(m, [it.charId, ...(Array.isArray(it.knowers) ? it.knowers : [])]);
                    b.disabled = true;
                    let res = null;
                    try { res = await approveLoreDraftFromCard(b.closest('[data-ix-li]'), it, api, { alive }); }
                    catch (err) {
                        if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about });
                        return;
                    } finally { b.disabled = false; }
                    if (!alive() || (res && res.ok === false)) return;
                }
                draw(); return;
            }
            if (a === 'lore-drop') { m.loreInbox = (m.loreInbox || []).filter(x => x.id !== id); M.save(); draw(); return; }
            if (a === 'lore-all') {
                const visible = await confirmBulkApprove([...(m.loreInbox || [])], it => loreView(m, it).redacted, 'lore entry', 'lore entries');
                if (!visible) return;
                for (const it of visible) { if (!alive()) return; await api.writeLore(it); }
                if (!alive()) return;
                draw(); return;
            }
            if (a === 'mem-ok') { b.disabled = true; await api.memoryAction(id, 'ok'); if (!alive()) return; draw(); return; }
            if (a === 'mem-drop') { b.disabled = true; await api.memoryAction(id, 'drop'); if (!alive()) return; draw(); return; }
            if (a === 'mem-all') {
                const visible = await confirmBulkApprove([...(m.memoryInbox || [])], it => memView(m, it, nm).redacted, 'memory', 'memories');
                if (!visible) return;
                for (const it of visible) { if (!alive()) return; await api.memoryAction(it.id, 'ok'); }
                if (!alive()) return;
                draw(); return;
            }
            if (a === 'arc-ok') { api.arcAdvanceAction(id, 'approve'); draw(); return; }
            if (a === 'arc-unlock') {
                b.disabled = true;
                const ok = await confirmDialog('Unlock this arc’s climax/reveal and advance to the next beat?');
                if (!ok || !alive()) { b.disabled = false; return; }
                api.arcAdvanceAction(id, 'approve', { unlock: true }); draw(); return;
            }
            if (a === 'arc-drop') { api.arcAdvanceAction(id, 'dismiss'); draw(); return; }
            if (a === 'sug-drop') {
                m.suggestions = (m.suggestions || []).filter(x => x.id !== id);
                M.save(); draw(); return;
            }
            if (a === 'sug-run') {
                const sg = (m.suggestions || []).find(x => x.id === id);
                if (!sg) return;
                const ev = (m.events || []).find(x => x.id === sg.eventId);
                if (!ev) { toastr.warning('That event no longer exists. Dismiss the suggestion to remove it.', 'Phone Sim', { escapeHtml: true }); return; }
                b.disabled = true;
                const ok = await api.fireEvent(ev, { prompt: sg.prompt, manual: true });
                if (!alive()) return;
                if (ok) {
                    m.suggestions = (m.suggestions || []).filter(x => x.id !== id);
                    M.save();
                }
                draw(); return;
            }
            if (a === 'sug-dropall') {
                const n = (m.suggestions || []).length;
                if (!n) return;
                b.disabled = true;
                if (!(await confirmDialog(`Dismiss all ${n} event suggestion${n === 1 ? '' : 's'}?`)) || !alive()) { b.disabled = false; return; }
                m.suggestions = []; M.save(); draw(); return;
            }
            if (a === 'img-drop') {
                const i = Number(b.dataset.i);
                if (Array.isArray(m.imageSlots) && i >= 0 && i < m.imageSlots.length) { m.imageSlots.splice(i, 1); M.save(); }
                draw(); return;
            }
            if (a === 'img-dropall') {
                b.disabled = true;
                if (!(await confirmDialog('Dismiss all waiting picture generation slots?')) || !alive()) { b.disabled = false; return; }
                m.imageSlots = []; M.save(); draw(); return;
            }
            if (a === 'img-gen') {
                const i = Number(b.dataset.i);
                const slot = Array.isArray(m.imageSlots) ? m.imageSlots[i] : null;
                if (slot) { b.disabled = true; await api.generateImages([slot], { ask: api.S().images.approval === 'ask' }); }
                if (!alive()) return;
                draw(); return;
            }
            if (a === 'def-run') { b.disabled = true; await api.runDeferredNow(id); if (!alive()) return; draw(); return; }
            if (a === 'def-drop') { api.dropDeferred(id); draw(); return; }
            if (a === 'npc-promote') { api.npcAction('promote', id); draw(); return; }
            if (a === 'npc-keep') { api.npcAction('nopromote', id); draw(); return; }
        } catch (err) {
            b.disabled = false;
            if (alive()) toastr.error(redactPathForAuthor(m, String((err && err.message) || err)), 'Phone Sim', { escapeHtml: true });
            draw();
        }
    };
    draw();
}

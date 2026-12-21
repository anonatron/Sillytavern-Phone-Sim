// Manager tab for 🧩 Plot Arcs (v4.42): unified Arcs board, Story Timeline,
// multi-party Threads & Locks, and spoiler-safe Mysteries pacing overview.
import { esc } from './engine.js';
import { parseLockedThread } from './epistemic.js';
import { HINT_LEVELS, defaultMystery } from './profiles.js';
import { condCatalog, parseIso } from './weather.js';
import { triggersBlock, bindTriggers, triggerOptions } from './ui-triggers.js';
import { estBadge } from './ui-budget.js';
import { arcHiddenMysteryIds, hostAliveGuard, parseJump } from './ui-studio.js';
import { findMediaItem, isAssetOwnerHidden, hasHiddenSubject, photoAboutIds, hasStorageSpoiler } from './ui-images-meta.js';
import { openAiPropose, hasOverriddenApiMethod, makeAlive, safeText, safeToast } from './ui-propose.js';
import {
    SEED_KINDS, OBVIOUSNESS, ARC_STATUSES, BEAT_KINDS, STAGE_PHASES, ADVANCE_MODES,
    PLANNED_SEED_SURFACES, TIMELINE_LAYERS, listSeedSurfaces,
    newStage, normalizeArc, arcStatus, isArcLive, setArcStatus, stageSeedCount,
    applyAdvance, toggleArcLock, setLockedThreadLock, promoteLockedThreadToArc,
    threadParties, normalizeThread,
    arcLinkedEvents, arcLinkedThreads, arcLinkedMysteries, arcsForMystery, effectiveMysteryHints,
    unifiedLockDirective,
} from './arcs.js';

const ctx = () => SillyTavern.getContext();
const opt = (v, cur, label, title = '') => `<option value="${esc(v)}"${title ? ` title="${esc(title)}"` : ''} ${String(cur ?? '') === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
const STATUS_LABEL = Object.fromEntries(ARC_STATUSES.map(([k, l]) => [k, l]));
const STATUS_DESC = Object.fromEntries(ARC_STATUSES.map(([k, , d]) => [k, d]));
const tokEst = s => (s ? Math.max(1, Math.ceil(String(s).length / 4)) : 0);
const parseCsv = s => [...new Set(String(s || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean))];
const posIntOrNull = v => {
    if (v === '' || v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : null;
};

function knowerModeOf(t) {
    const kn = Array.isArray(t && t.knowers) && t.knowers.length ? t.knowers : null;
    if (!kn) return 'parties';
    if (kn.includes('__none__')) return 'none';
    if (kn.includes('public')) return 'public';
    return 'picked';
}

function formatKnowers(t, nm) {
    const mode = knowerModeOf(t);
    if (mode === 'parties') return 'all parties';
    if (mode === 'public') return 'public';
    if (mode === 'none') return 'nobody';
    return (t.knowers || []).map(nm).join(', ');
}

function syncEventArc(m, evId, arcId, linked) {
    const ev = (m.events || []).find(x => x && x.id === evId);
    const q = (m.quests || []).find(x => x && x.id === arcId);
    if (q) {
        const set = new Set(q.linkedEvents || []);
        if (linked) set.add(evId); else set.delete(evId);
        q.linkedEvents = [...set];
        if (!linked) (q.stages || []).forEach(st => { if (st && st.linkedEventId === evId) st.linkedEventId = ''; });
    }
    if (ev) {
        if (linked && !ev.arcId) ev.arcId = arcId;
        else if (!linked && ev.arcId === arcId) ev.arcId = '';
    }
}

function syncMysteryArc(m, charId, arcId, linked) {
    const c = (m.cast || {})[charId];
    const q = (m.quests || []).find(x => x && x.id === arcId);
    if (q) {
        const set = new Set(q.linkedMysteries || []);
        if (linked) set.add(charId); else set.delete(charId);
        q.linkedMysteries = [...set];
    }
    if (c) {
        const y = c.mystery = Object.assign(defaultMystery(), c.mystery || {});
        if (linked && !y.arcId) y.arcId = arcId;
        else if (!linked && y.arcId === arcId) y.arcId = '';
    }
}

async function confirmDialog(html) {
    try {
        const c = ctx();
        if (c && typeof c.callGenericPopup === 'function') return !!(await c.callGenericPopup(html, c.POPUP_TYPE.CONFIRM));
    } catch (e) { /* fail closed */ }
    return false;
}

export function renderQuestsTab(host, api, ui = {}) {
    const M = api.state.memory;
    const m = M.mem;
    const alive = makeAlive(api, hostAliveGuard(host, ui));
    const idSuffix = (ui && ui.idSuffix) || '';
    const sfx = String(idSuffix).replace(/[^a-zA-Z0-9_-]/g, '');
    const isAbort = err => !!(err && (err.chatChanged || err.aborted || err.name === 'AbortError'));
    if (!m) { host.innerHTML = '<small>Open a chat first.</small>'; return; }
    m.quests = Array.isArray(m.quests) ? m.quests : [];
    m.quests.forEach((q, i) => {
        if (q && (!q.status || !Array.isArray(q.clues) || !Array.isArray(q.stages) || q.stages.some(s => !s || !s.id))) {
            m.quests[i] = normalizeArc(q);
        }
    });
    m.threads = Array.isArray(m.threads) ? m.threads : [];
    m.lockedThreads = Array.isArray(m.lockedThreads) ? m.lockedThreads : [];

    let sub = ['arcs', 'timeline', 'threads', 'mysteries'].includes(ui.arcSub) ? ui.arcSub : 'arcs';
    let sel = ui.questSel || (m.quests[0] && m.quests[0].id) || null;
    let filter = ui.arcFilter || 'all';
    let thrFilter = ui.thrFilter || 'open';
    let newThrKnMode = ui.newThrKnMode || 'parties';
    const tlState = ui.tlState || (ui.tlState = {
        range: '6:14',
        layers: TIMELINE_LAYERS.map(([k]) => k),
        showDisabled: false,
        hideEmpty: false,
    });
    ui.arcOpen = ui.arcOpen || {};

    const nm = id => {
        if (!id) return '';
        if (id === 'public') return 'public';
        if (id === '__none__') return 'nobody';
        try { const c = api.E().charById(id); if (c && c.name) return c.name; } catch (e) { /* ignore */ }
        const raw = (m.cast || {})[id];
        return (raw && (raw.name || raw.handle)) || id;
    };
    const castList = () => {
        let sys = new Set();
        try { sys = api.E().SYSTEM_IDS || sys; } catch (e) { /* ignore */ }
        return Object.values(m.cast || {})
            .filter(c => c && c.id && !sys.has(c.id))
            .sort((a, b) => nm(a.id).localeCompare(nm(b.id)));
    };
    const cur = () => m.quests.find(x => x && x.id === sel) || null;
    const save = (inject = false) => {
        if (!alive()) return;
        M.save();
        if (inject && typeof api.updateInjection === 'function') api.updateInjection();
    };
    const lockPreviewText = () => (typeof api.unifiedLockDirective === 'function'
        ? api.unifiedLockDirective({ rawSecrets: false, forPreview: true })
        : unifiedLockDirective(m, { rawSecrets: false, forPreview: true, nameOf: nm }));
    const refreshLockPreview = () => {
        const pre = host.querySelector('[data-lock-pre]');
        if (!pre) return;
        const txt = lockPreviewText();
        pre.textContent = txt || '(no active locks)';
        const tok = host.querySelector('[data-lock-tok]');
        if (tok) tok.textContent = `~${tokEst(txt)} tok`;
    };
    const sec = (key, summaryHtml, bodyHtml, openDef = false) => {
        const isOpen = Object.prototype.hasOwnProperty.call(ui.arcOpen, key) ? !!ui.arcOpen[key] : openDef;
        return `<details class="phx-sec" data-arcsec="${esc(key)}" ${isOpen ? 'open' : ''}><summary>${summaryHtml}</summary>${bodyHtml}</details>`;
    };
    const safeTrigOpts = () => {
        try { return triggerOptions(api); } catch (e) { return { people: castList().map(c => [c.id, nm(c.id)]), networks: [], automations: [], quests: [], apps: [], m }; }
    };
    const jumpToEvents = target => {
        if (ui && typeof ui.openTab === 'function') ui.openTab('events', target);
        else if (typeof api.openManager === 'function') api.openManager(null, { tab: 'events', event: target });
    };
    const jumpToProfile = id => {
        if (ui && typeof ui.openProfile === 'function') ui.openProfile(id);
        else if (typeof api.openManager === 'function') api.openManager(id);
    };
    const jumpToPhoto = ref => {
        if (!ref) return;
        if (ui && typeof ui.openTab === 'function') ui.openTab('images', null, { photo: ref });
        else if (typeof api.openManager === 'function') api.openManager(null, { tab: 'images', photo: ref });
    };
    const photoJumpRefs = new Map();
    const wxJumpToTok = new Map();
    const wxJumpToRef = new Map();
    let wxTokSeq = 0;
    const parseWxRef = raw => {
        const rest = String(raw || '');
        if (!rest) return { date: '', area: '' };
        const colon = rest.lastIndexOf(':');
        if (colon >= 0) return { area: rest.slice(0, colon), date: rest.slice(colon + 1) };
        return { date: rest, area: '' };
    };
    const tokWxJump = it => {
        const rk = typeof it.refKey === 'string' && it.refKey.startsWith('wx:') ? it.refKey.slice(3) : '';
        const parsed = rk ? parseWxRef(rk) : { date: '', area: '' };
        const date = String(it.date || parsed.date || '');
        const area = String(it.area != null ? it.area : parsed.area || '');
        const key = `${area}\u0000${date}`;
        if (wxJumpToTok.has(key)) return wxJumpToTok.get(key);
        const tok = `__w${wxTokSeq++}`;
        wxJumpToTok.set(key, tok);
        wxJumpToRef.set(tok, { date, area });
        return tok;
    };

    /* ------------------------------------------------------------ sub-tab: Arcs */
    const renderArcs = () => {
        const people = castList();
        const pending = m.quests.filter(x => x && x.pendingAdvance && x.pendingAdvance.from === x.stage);
        const banner = pending.length ? `<div class="phx-arc-banner">
          <b>⏳ Beat advance${pending.length === 1 ? '' : 's'} waiting for your OK</b>
          ${pending.map(x => {
              const p = x.pendingAdvance;
              const nextSt = (x.stages || [])[p.to];
              const nextName = (nextSt && nextSt.name) || `Beat ${(Number(p.to) || 0) + 1}`;
              const needsUnlock = !!(nextSt && nextSt.phase === 'climax' && !x.revealUnlocked);
              return `<div class="phx-arc-banner-row">
                <span><a href="#" data-qsel="${esc(x.id)}"><b>${esc(x.name)}</b></a> → <b>${esc(nextName)}</b> <small class="phx-dim">(${esc(p.reason || 'ready')})</small></span>
                <span class="phx-row">
                  ${needsUnlock
                      ? `<button type="button" class="menu_button phx-mini" data-padv="unlock" data-id="${esc(x.id)}" title="Unlock climax/reveal and advance to this beat">🔓 Unlock &amp; advance</button>`
                      : `<button type="button" class="menu_button phx-mini" data-padv="approve" data-id="${esc(x.id)}">✔ Advance</button>`}
                  <button type="button" class="menu_button phx-mini" data-padv="dismiss" data-id="${esc(x.id)}" title="Snooze for 3 turns">✕ Not yet</button>
                </span>
              </div>`;
          }).join('')}
        </div>` : '';

        const filtered = m.quests.filter(x => {
            if (!x) return false;
            const st = arcStatus(x);
            if (filter === 'live') return isArcLive(x);
            if (filter === 'dormant') return st === 'dormant' || (!isArcLive(x) && st !== 'resolved');
            if (filter === 'resolved') return st === 'resolved';
            return true;
        });
        const q = cur();
        const listHtml = `<div class="phx-cast-list">
          <div class="phx-row">
            <button type="button" class="menu_button" data-q="new">＋ New arc</button>
            <button type="button" class="menu_button phx-mini" data-q="ideas" title="Propose new plot arc ideas (start dormant/OFF until enabled)">✨ Arc ideas</button>
            <select class="text_pole" data-arcfilter style="flex:1" title="Filter arcs by lifecycle">
              ${[['all', `All (${m.quests.length})`], ['live', 'Live'], ['dormant', 'Dormant'], ['resolved', 'Resolved']].map(([v, l]) => opt(v, filter, l)).join('')}
            </select>
          </div>
          ${filtered.map(x => {
              const st = arcStatus(x);
              const hasPend = !!(x.pendingAdvance && x.pendingAdvance.from === x.stage);
              const planted = (x.journal || []).length;
              const pinned = (x.clues || []).length;
              return `<div class="phx-cast-item ${x.id === sel ? 'is-on' : ''} ${isArcLive(x) ? '' : 'is-off'}" data-qsel="${esc(x.id)}">
                <span class="phx-gico">${x.locked ? '🔒' : '🧩'}</span>
                <span><div><span data-arc-name="${esc(x.id)}">${esc(x.name)}</span>${hasPend ? '<span class="phx-arc-dot" title="Advance waiting for review"></span>' : ''}</div>
                  <small><span class="phx-arc-st phx-arc-st-${esc(st)}">${esc(STATUS_LABEL[st] || st)}</span> · beat ${(Number(x.stage) || 0) + 1}/${(x.stages || []).length}</small>
                  <small class="phx-dim">${planted} seeded${pinned ? ` · ${pinned} pinned` : ''}</small>
                </span>
              </div>`;
          }).join('') || '<small>No matching plot arcs.</small>'}
          <small class="phx-dim">Plot arcs plant subtle, oblique clues in ordinary phone and feed content. Hidden premises never reach the narrator, phone AI, or watcher; only the safe lock label and current beat brief are sent.</small>
        </div>`;

        if (!q) {
            return `${banner}<div class="phx-cast">${listHtml}<div class="phx-cast-edit"><small>Create a plot arc (or promote a locked plot line under <b>🧵 Threads &amp; Locks</b>) to plan beats, lock secrets against early reveals, and seed clues across phones and feeds.</small></div></div>`;
        }

        const stKey = arcStatus(q);
        const trigOpts = safeTrigOpts();
        const events = m.events || [];
        const mysteries = Object.values(m.cast || {}).filter(c => c && c.kind === 'mystery');
        const linkedEvs = arcLinkedEvents(m, q);
        const linkedEvIds = new Set(linkedEvs.map(ev => ev.id));
        const linkedThs = arcLinkedThreads(m, q);
        const linkedMys = arcLinkedMysteries(m, q);
        const linkedMyIds = new Set(linkedMys.map(c => c.id));
        const surfaces = listSeedSurfaces();
        const activeSurfs = Array.isArray(q.surfaces) ? q.surfaces : [];
        const plannedNote = PLANNED_SEED_SURFACES.filter(ps => !surfaces.some(s => s.key === ps.key)).map(ps => ps.label).join(', ');
        const chipPeople = (attr, chosen, extra = '') => people.map(c => `<label class="checkbox_label"><input type="checkbox" ${attr}="${esc(c.id)}" ${extra} ${(chosen || []).includes(c.id) ? 'checked' : ''}>${esc(nm(c.id))}</label>`).join('') || '<small class="phx-dim">No characters yet.</small>';

        const beatsHtml = (q.stages || []).map((st, i) => {
            const isCur = i === q.stage && stKey !== 'resolved';
            const isDone = stKey === 'resolved' || i < q.stage;
            const planted = stageSeedCount(q, i);
            const winBits = [];
            if (st.targetDay != null) winBits.push(st.windowEnd != null && st.windowEnd > st.targetDay ? `Days ${st.targetDay}–${st.windowEnd}` : `Day ${st.targetDay}`);
            if (st.targetDate) winBits.push(st.targetDate);
            const advBody = `
              <div class="phx-grid2">
                <label title="Optionally shifts the arc lifecycle when this beat becomes current. Climax beats always require your unlock.">Lifecycle phase <select class="text_pole" data-qs="${i}" data-k="phase">${STAGE_PHASES.map(([v, l]) => opt(v, st.phase || '', l)).join('')}</select></label>
                <label title="How this beat advances to the next one when its keywords or triggers match.">Advance mode <select class="text_pole" data-qs="${i}" data-k="advanceMode">${ADVANCE_MODES.map(([v, l]) => opt(v, st.advanceMode || 'auto', l)).join('')}</select></label>
                <label>Target story day <small>(blank = any)</small><input class="text_pole" type="number" min="1" data-qs="${i}" data-k="targetDay" value="${esc(st.targetDay ?? '')}" placeholder="e.g. 5"></label>
                <label>Window end day <small>(optional)</small><input class="text_pole" type="number" min="1" data-qs="${i}" data-k="windowEnd" value="${esc(st.windowEnd ?? '')}" placeholder="e.g. 8"></label>
                <label>Target date <small>(optional)</small><input class="text_pole" data-qs="${i}" data-k="targetDate" value="${esc(st.targetDate || '')}" placeholder="YYYY-MM-DD or MM-DD"></label>
                <label class="checkbox_label" title="When ticked, seeds and narrator hints pause outside the target day window."><input type="checkbox" data-qs="${i}" data-k="enforceWindow" ${st.enforceWindow !== false ? 'checked' : ''}> Only seed inside day window</label>
                <label title="0 = no cap for this beat.">Max seeds in this beat <small>(0 = no cap)</small><input class="text_pole" type="number" min="0" max="50" data-qs="${i}" data-k="maxSeeds" value="${esc(st.maxSeeds || 0)}"></label>
                <label title="Minimum turns spent on this beat before it may advance.">Min turns before advancing <input class="text_pole" type="number" min="0" max="200" data-qs="${i}" data-k="minTurns" value="${esc(st.minTurns || 0)}"></label>
                <label>Advance keywords <small>(comma; /regex/ ok)</small><input class="text_pole" data-qs="${i}" data-k="advance" value="${esc(st.advance || '')}" placeholder="e.g. harbor key, dock nine"></label>
                <label>Keyword match <select class="text_pole" data-qs="${i}" data-k="advanceMatch">${opt('any', st.advanceMatch || 'any', 'Any keyword')}${opt('all', st.advanceMatch || 'any', 'All keywords')}</select></label>
                <label>Combine keywords &amp; triggers <select class="text_pole" data-qs="${i}" data-k="advanceCombine">${opt('any', st.advanceCombine || 'any', 'Either keywords or triggers')}${opt('all', st.advanceCombine || 'any', 'Both keywords and triggers')}</select></label>
                <label>POV override <select class="text_pole" data-qs="${i}" data-k="pov"><option value="">(inherit arc / any)</option>${people.map(c => opt(c.id, st.pov || '', nm(c.id))).join('')}</select></label>
                <label>Places override <small>(comma)</small><input class="text_pole" data-qs="${i}" data-k="places" value="${esc((st.places || []).join(', '))}" placeholder="e.g. harbor, east dock"></label>
                <label>Linked event <select class="text_pole" data-qs="${i}" data-k="linkedEventId"><option value="">(none)</option>${events.map(ev => opt(ev.id, st.linkedEventId || '', ev.name || ev.id)).join('')}</select></label>
              </div>
              <div>Involved characters override <small>(none ticked = inherit arc)</small><div class="phx-chipsrow">${chipPeople('data-qstarget', st.targets, `data-i="${i}"`)}</div></div>
              <label>Author-only note <small>(never sent to any AI)</small><textarea class="text_pole" rows="2" data-qs="${i}" data-k="note" data-qs-note="1" placeholder="Private planning note for this beat">${esc(st.note || '')}</textarea></label>
              ${i < q.stages.length - 1 ? `<div class="phx-arc-subbox"><small><b>⏰ Shared advance triggers</b> (${(st.triggers || []).length})</small>${triggersBlock(`qs:${q.id}:${i}`, st, trigOpts)}</div>` : '<small class="phx-dim">Final beat — mark the arc Resolved when this thread finishes.</small>'}`;
            const advSummary = `<small>⚙️ Beat pacing, scope &amp; advance${(st.triggers || []).length ? ` · ${st.triggers.length} trigger${st.triggers.length === 1 ? '' : 's'}` : ''}${st.advance ? ' · keywords' : ''}${winBits.length ? ' · ' + esc(winBits.join(' / ')) : ''}</small>`;
            return `<div class="phx-arc-beat ${isCur ? 'is-cur' : ''} ${isDone ? 'is-done' : ''}" data-beat-id="${esc(st.id)}">
              <div class="phx-row">
                <b>${i + 1}.</b>
                <input class="text_pole" data-qs="${i}" data-k="name" value="${esc(st.name)}" placeholder="Beat name" style="flex:1">
                <select class="text_pole" data-qs="${i}" data-k="kind" style="width:auto" title="Where this beat applies">${BEAT_KINDS.map(([v, l]) => opt(v, st.kind || 'both', l)).join('')}</select>
                ${i === q.stage ? '<span class="phx-badge phx-badge-act">current</span>' : `<button type="button" class="menu_button phx-mini" data-q="goto" data-i="${i}">Make current</button>`}
                <button type="button" class="menu_button phx-mini" data-q="delstage" data-i="${i}" title="Remove beat" ${q.stages.length <= 1 ? 'disabled' : ''}>✕</button>
              </div>
              <div class="phx-arc-meta">
                <span><code>${esc(st.id)}</code></span>
                <span data-beat-seed="${i}">seeded ${planted}${st.maxSeeds ? `/${esc(st.maxSeeds)}` : ''}</span>
                ${st.phase ? `<span class="phx-arc-st phx-arc-st-${esc(st.phase)}">${esc(st.phase)}${st.phase === 'climax' && !q.revealUnlocked ? ' 🔒' : ''}</span>` : ''}
                <span>advance: ${esc(st.advanceMode || 'auto')}</span>
                <span data-beat-win="${i}" ${winBits.length ? '' : 'hidden'}>${winBits.length ? `📅 ${esc(winBits.join(' · '))}` : ''}</span>
              </div>
              <label>Beat brief <small>(vague, oblique hint — never the answer or culprit; only the current beat is sent)</small><textarea class="text_pole" rows="2" data-qs="${i}" data-k="brief">${esc(st.brief)}</textarea></label>
              <div class="phx-grid2">
                <label>How obvious <select class="text_pole" data-qs="${i}" data-k="obviousness">${OBVIOUSNESS.map(([v, l]) => opt(v, st.obviousness, l)).join('')}</select></label>
                <label>At most one seed every N turns <input class="text_pole" type="number" min="1" max="100" data-qs="${i}" data-k="every" value="${esc(st.every)}"></label>
              </div>
              ${sec(`beat:${q.id}:${st.id}`, advSummary, advBody, false)}
            </div>`;
        }).join('');

        const seedBody = `
          <div>Allowed clue forms <div class="phx-chipsrow">${SEED_KINDS.map(([v, l]) => `<label class="checkbox_label"><input type="checkbox" data-qseed="${esc(v)}" ${(q.seeds || []).includes(v) ? 'checked' : ''}>${esc(l)}</label>`).join('')}</div></div>
          <div>Allowed surfaces <small>(none ticked = any matching surface; tick a public feed to let a character-scoped arc seed there too)</small>
            <div class="phx-chipsrow">${surfaces.map(sf => `<label class="checkbox_label" title="${esc(sf.hint || '')}"><input type="checkbox" data-qsurf="${esc(sf.key)}" ${activeSurfs.includes(sf.key) ? 'checked' : ''}>${esc(sf.label)}${sf.isPublic ? ' <small class="phx-dim">(public)</small>' : ''}</label>`).join('')}</div>
            ${plannedNote ? `<small class="phx-dim">Reserved for future apps: ${esc(plannedNote)}.</small>` : ''}
          </div>
          <div>Involved characters <small>(none ticked = story-wide; isolated calls only receive arcs explicitly matching their people, POV, or places)</small>
            <div class="phx-chipsrow">${chipPeople('data-qtarget', q.targets)}</div>
          </div>
          <div class="phx-grid2">
            <label>Only during POV <select class="text_pole" data-qf="pov"><option value="">(any POV)</option>${people.map(c => opt(c.id, q.pov || '', nm(c.id))).join('')}</select></label>
            <label>Only in places <small>(comma)</small><input class="text_pole" data-qf="places" value="${esc((q.places || []).join(', '))}" placeholder="e.g. old quarter, station"></label>
            <label>Min turns between seeds (arc-wide) <input class="text_pole" type="number" min="1" max="100" data-qf="pace" value="${esc(q.pace)}"></label>
            <label>Max seeds per story day <small>(0 = no cap)</small><input class="text_pole" type="number" min="0" max="20" data-qf="perDay" value="${esc(q.perDay)}"></label>
            <label class="checkbox_label"><input type="checkbox" data-qf="narratorHint" ${q.narratorHint ? 'checked' : ''}> Also give the narrator paced background hints (honors beat obviousness)</label>
            <label title="0 = once per beat. Greater than 0 repeats at most every N turns while on the same beat.">Repeat narrator hint every N turns <small>(0 = once/beat)</small><input class="text_pole" type="number" min="0" max="100" data-qf="hintEvery" value="${esc(q.hintEvery || 0)}" ${q.narratorHint ? '' : 'disabled'}></label>
          </div>`;

        const linksBody = `
          <div><small><b>📣 Events</b> (${linkedEvs.length} linked)</small>
            <div class="phx-chipsrow">${events.map(ev => `<label class="checkbox_label"><input type="checkbox" data-qev="${esc(ev.id)}" ${linkedEvIds.has(ev.id) ? 'checked' : ''}>${esc(ev.name || ev.id)}</label>${linkedEvIds.has(ev.id) ? `<button type="button" class="menu_button phx-mini" data-open-ev="${esc(ev.id)}" title="Open event">↗</button>` : ''}`).join('') || '<small class="phx-dim">No events yet.</small>'}</div>
          </div>
          <div><small><b>🧵 Threads</b> (${linkedThs.length} linked)</small>
            ${linkedThs.map(t => `<div class="phx-evlog">${t.locked ? '🔒 ' : ''}${esc(t.text)} <small class="phx-dim">(${esc(threadParties(t).map(nm).join(', '))}${t.open === false ? ' · settled' : ''})</small></div>`).join('') || '<small class="phx-dim">None linked yet.</small>'}
            <div class="phx-row"><button type="button" class="menu_button phx-mini" data-arcsub="threads">Manage in Threads &amp; Locks →</button></div>
          </div>
          <div><small><b>🎭 Mysteries</b> (${linkedMys.length} linked; spoiler-safe)</small>
            <div class="phx-chipsrow">${mysteries.map(mc => `<label class="checkbox_label"><input type="checkbox" data-qmy="${esc(mc.id)}" ${linkedMyIds.has(mc.id) ? 'checked' : ''}>${esc(mc.name || mc.id)} <small class="phx-dim">(pace: ${esc(effectiveMysteryHints(m, mc))})</small></label>`).join('') || '<small class="phx-dim">No mystery profiles yet.</small>'}</div>
            <label class="checkbox_label" title="Maps this arc's status to linked mysteries' hint level (dormant=none, seeding=faint, breadcrumbing=subtle, active=noticeable, climax=closing). A mystery set to 'none' stays muted."><input type="checkbox" data-qf="syncMysteryPace" ${q.syncMysteryPace ? 'checked' : ''}> Sync linked mystery hint pace to this arc's lifecycle</label>
          </div>`;

        const clues = Array.isArray(q.clues) ? q.clues : [];
        const cluesBody = `
          <small class="phx-dim">Lightweight evidence board for clues spotted in the story or pinned from apps. Never exposes the hidden premise.</small>
          ${clues.slice().reverse().map(cl => `<div class="phx-evlog">
            <div class="phx-row"><b style="flex:1">${esc(cl.title || cl.text)}</b><small class="phx-dim">${esc([cl.source || '', cl.appId || '', cl.day ? 'Day ' + cl.day : '', cl.turn != null ? 'turn ' + cl.turn : ''].filter(Boolean).join(' · '))}</small><button type="button" class="menu_button phx-mini" data-q="delclue" data-cid="${esc(cl.id)}" title="Remove clue">✕</button></div>
            ${cl.text && cl.text !== cl.title ? `<small>${esc(cl.text)}</small>` : ''}
          </div>`).join('') || '<small class="phx-dim">No pinned clues yet.</small>'}
          <div class="phx-grid2">
            <input class="text_pole" data-clue-title placeholder="Short clue title (optional)">
            <input class="text_pole" data-clue-src placeholder="Source (e.g. news, forum, manual)">
          </div>
          <div class="phx-row">
            <input class="text_pole" data-clue-text placeholder="Clue text or quote to pin…" style="flex:1">
            <button type="button" class="menu_button phx-mini" data-q="addclue">＋ Pin clue</button>
          </div>`;

        const journal = Array.isArray(q.journal) ? q.journal : [];
        const journalBody = `
          <label class="checkbox_label"><input type="checkbox" data-qf="journalHidden" ${q.journalHidden ? 'checked' : ''}> Hide planted clues (no spoilers)</label>
          ${q.journalHidden ? '<small class="phx-dim">Hidden.</small>' : (journal.slice().reverse().map(j => `<div class="phx-evlog"><small>turn ${esc(j.turn ?? '–')}${j.day ? ` · Day ${esc(j.day)}` : ''} · beat ${esc((Number(j.stage) || 0) + 1)} · ${esc(j.where || j.surface || j.kind || '')}</small><br>${esc(j.text)}</div>`).join('') || '<small class="phx-dim">No clues planted yet.</small>')}`;

        const llId = `phx-arc-ll${idSuffix}-${String(q.id || '').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        const useProposeStages = !hasOverriddenApiMethod(api, 'draftQuestStages') && !!(api.propose && typeof api.propose.run === 'function');
        const editHtml = `<div class="phx-cast-edit">
          <div class="phx-row">
            <label style="flex:1">Name <input class="text_pole" data-qf="name" value="${esc(q.name)}"></label>
            <label>Status <select class="text_pole" data-qf="status">${ARC_STATUSES.map(([v, l, d]) => opt(v, stKey, v === 'climax' && !q.revealUnlocked ? `${l} 🔒` : l, d)).join('')}</select></label>
            <button type="button" class="menu_button phx-mini" data-q="togglelock" title="When locked, the safe lock label is sent to the narrator, phone AI, and watcher so they keep this arc open and unresolved.">${q.locked ? '🔒 Locked' : '🔓 Unlocked'}</button>
            ${stKey !== 'resolved' ? (q.revealUnlocked
                ? `<button type="button" class="menu_button phx-mini" data-q="relockreveal" title="Re-lock the climax/reveal gate">🔒 Re-lock reveal</button>`
                : `<button type="button" class="menu_button phx-mini" data-q="unlockreveal" title="Allow this arc to enter Climax / Reveal">🔓 Unlock climax/reveal</button>`) : ''}
          </div>
          <div class="phx-arc-meta"><span class="phx-arc-st phx-arc-st-${esc(stKey)}">${esc(STATUS_LABEL[stKey] || stKey)}</span><span>${esc(STATUS_DESC[stKey] || '')}</span><span>id: <code>${esc(q.id)}</code></span></div>

          <div class="phx-fld">
            <div class="phx-fld-head"><label for="${esc(llId)}">Safe lock label <small>(non-spoiler, 3–8 words; sent to narrator, phone AI &amp; watcher when locked)</small></label></div>
            <div class="phx-row">
              <input class="text_pole" id="${esc(llId)}" data-qf="lockLabel" value="${esc(q.lockLabel || '')}" placeholder="e.g. the missing harbor ledger" style="flex:1">
              <button type="button" class="menu_button phx-mini" data-q="compilelabel">✨ Compile safe label</button>
              <button type="button" class="menu_button phx-mini" data-q="compilebrief" title="Compile a non-spoiler brief/label from this arc's premise with leak check &amp; diff review">✨ Compile brief</button>${estBadge(api, 'secret-brief')}
            </div>
          </div>
          <small class="phx-warn" data-lock-warn ${q.locked && !String(q.lockLabel || '').trim() ? '' : 'hidden'}>⚠️ Locked without a safe lock label: the arc name is sent to prompts. Add or compile a vague label if the name hints at the twist.</small>

          ${stKey === 'climax' || q.revealUnlocked ? `<div class="phx-arc-subbox">
            <b>🔓 Climax / Reveal gate</b>
            <small class="phx-dim">Pick who may learn the reveal (none ticked = everyone). Even while unlocked, the raw hidden premise is never sent — only the reveal cue below (or the current beat brief).</small>
            <div class="phx-chipsrow">${chipPeople('data-qrevto', q.revealTo)}</div>
            <label>Reveal cue <small>(optional; sent to narrator only when this arc is in Climax / Reveal)</small><textarea class="text_pole" rows="2" data-qf="revealBrief" placeholder="What may surface naturally in this scene, without rushing it">${esc(q.revealBrief || '')}</textarea></label>
          </div>` : ''}

          <label>Hidden premise <small>(never sent to the narrator, phone AI, or watcher; only used when you click Draft beats or Compile safe label)</small>
            <textarea class="text_pole" rows="3" data-qf="premise">${esc(q.premise || '')}</textarea>
          </label>
          <div class="phx-row">
            ${useProposeStages
                ? '<button type="button" class="menu_button" data-q="previewstages" title="Preserves your current stage position, completed stages, journal, and clues (untick the current stage or choose append to keep its text untouched)">✨ Preview stages</button>'
                : '<button type="button" class="menu_button" data-q="draft" title="Draft beats from the hidden premise">✨ Draft beats from premise</button>'}${estBadge(api, 'quests')}
          </div>
          ${useProposeStages ? '<small class="phx-dim">🛡 <b>Preview stages</b> keeps your current stage position, completed stages, journal, and clues. In default <i>upcoming</i> mode the current stage’s text is editable and untickable; choose <i>append</i> to leave it untouched.</small>' : ''}

          <h4>Planned beats <small>(${q.stages.length}; only the current beat's brief is ever sent)</small></h4>
          ${beatsHtml}
          <div class="phx-row">
            <button type="button" class="menu_button" data-q="addstage">＋ Add beat</button>
            <button type="button" class="menu_button" data-q="advance">⏭ Advance to next beat</button>
          </div>

          ${sec(`seed:${q.id}`, `<b>🌱 Seeding &amp; scoping</b> <small>(${(q.seeds || []).length} forms · ${activeSurfs.length ? activeSurfs.length + ' surfaces' : 'all matching surfaces'}${q.narratorHint ? ' · narrator hints on' : ''})</small>`, seedBody, false)}
          ${sec(`links:${q.id}`, `<b>🔗 Linked story pieces</b> <small>(${linkedEvs.length} events · ${linkedThs.length} threads · ${linkedMys.length} mysteries)</small>`, linksBody, false)}
          ${sec(`clues:${q.id}`, `<b>📌 Pinned clues</b> <small>(${clues.length})</small>`, cluesBody, false)}
          ${sec(`journal:${q.id}`, `<b>📓 Clue journal</b> <small>(${q.journalHidden ? 'hidden' : journal.length + ' planted'})</small>`, journalBody, !q.journalHidden && journal.length > 0)}

          <div class="phx-row">
            <button type="button" class="menu_button" data-q="lore">📚 Send beat briefs to Quests lorebook</button>${estBadge(api, 'lore')}
            <button type="button" class="menu_button phx-red" data-q="del">Delete arc</button>
          </div>
        </div>`;

        return `${banner}<div class="phx-cast">${listHtml}${editHtml}</div>`;
    };

    /* ------------------------------------------------------------ sub-tab: Timeline */
    const renderTimeline = () => {
        const [back, ahead] = String(tlState.range || '6:14').split(':').map(n => Number(n) || 0);
        const tl = api.storyTimeline({
            back, ahead, includeDisabled: !!tlState.showDisabled, includeUnscheduled: true,
            weatherConds: condCatalog(m && m.weather && m.weather.customConditions),
        });
        const active = new Set(tlState.layers || []);
        photoJumpRefs.clear();
        let photoTokSeq = 0;
        const REDACTED_PHOTO = '[Hidden — spoiler-safe mystery]';
        const photoMetaOf = it => {
            const ref = String(it.assetId || it.photoId || it.key || '');
            const asset = (it.key && findMediaItem(api, String(it.key)))
                || (it.assetId && findMediaItem(api, String(it.assetId)))
                || (it.photoId && findMediaItem(api, String(it.photoId)))
                || null;
            const arcId = it.arcId || (asset && asset.arcId) || '';
            const arc = arcId && Array.isArray(m.quests) ? m.quests.find(q => q && q.id === arcId) : null;
            const about = [...new Set([...(asset ? photoAboutIds(m, asset) : []), ...(arc ? arcHiddenMysteryIds(m, arc) : [])])];
            const hid = !!(asset && (isAssetOwnerHidden(m, asset) || hasHiddenSubject(m, asset)));
            return { ref, about, hid };
        };
        const jumpAttr = (it, pm = null) => {
            if (it.layer === 'photo') {
                const info = pm || photoMetaOf(it);
                if (info.ref) {
                    if (info.hid || info.ref.startsWith('__p') || hasStorageSpoiler(m, info.ref, info.about)) {
                        let tok = `__p${photoTokSeq++}`;
                        while (photoJumpRefs.has(tok)) tok = `__p${photoTokSeq++}`;
                        photoJumpRefs.set(tok, info.ref);
                        return `photo:${tok}`;
                    }
                    photoJumpRefs.set(info.ref, info.ref);
                    return `photo:${info.ref}`;
                }
                return '';
            }
            if (it.layer === 'weather') return `wx:${tokWxJump(it)}`;
            if (it.layer === 'beat' && it.arcId) return `arc:${it.arcId}:${it.stageId || ''}`;
            if (it.eventId) {
                const eid = String(it.eventId);
                if (eid.startsWith('rule:')) return eid;
                if (eid.startsWith('cad:')) return 'cad:__cadence';
                if (eid.startsWith('outreach:')) return `prof:${eid.slice(9)}`;
                if ((m.events || []).some(ev => ev && ev.id === eid)) return `ev:${eid}`;
            }
            if (it.ruleId) return `rule:${it.ruleId}`;
            if (it.cadenceId) return 'cad:__cadence';
            if (it.arcId) return `arc:${it.arcId}:${it.stageId || ''}`;
            return '';
        };
        const itemHtml = (it, prefix = '') => {
            const isPhoto = it.layer === 'photo';
            const isWx = it.layer === 'weather';
            const pm = isPhoto ? photoMetaOf(it) : null;
            const jmp = jumpAttr(it, pm);
            const rawTitle = it.title || it.t || '';
            const rawSub = it.sub || '';
            const rawArea = isWx ? String(it.area || '') : '';
            const areaSpoil = isWx && !!rawArea && hasStorageSpoiler(m, rawArea);
            const title = isPhoto && (pm.hid || hasStorageSpoiler(m, rawTitle, pm.about))
                ? REDACTED_PHOTO
                : (isWx && ((!it.title && areaSpoil) || hasStorageSpoiler(m, rawTitle)) ? REDACTED_PHOTO : rawTitle);
            const subTxt = isPhoto && rawSub && (pm.hid || hasStorageSpoiler(m, rawSub, pm.about))
                ? REDACTED_PHOTO
                : (isWx && rawSub && (areaSpoil || hasStorageSpoiler(m, rawSub)) ? REDACTED_PHOTO : rawSub);
            const itemIcon = (isWx && it.icon && hasStorageSpoiler(m, it.icon)) ? '🌦' : (it.icon || '');
            const isWxPinned = isWx && (it.status === 'pinned' || it.src === 'user' || it.pinned === true);
            const badge = isPhoto
                ? ` <span class="phx-badge ${it.status === 'fired' ? 'phx-badge-est' : 'phx-badge-app'}">${esc(it.status || 'armed')}</span>`
                : (isWxPinned ? ' <span class="phx-badge phx-badge-pin" data-tl-wx-pinned>Pinned</span>' : '');
            const cls = ['phx-tl-item', `l-${esc(it.layer || 'history')}`, jmp ? 'is-link' : '', it.disabled ? 'is-off' : '', it.status === 'overdue' ? 'is-overdue' : ''].filter(Boolean).join(' ');
            return `<div class="${cls}"${jmp ? ` data-tljump="${esc(jmp)}" title="Click to open"` : ''}>
              ${prefix ? `<small class="phx-dim">${esc(prefix)}</small>` : ''}
              <span>${esc(itemIcon)} <b>${esc(title)}</b>${badge}</span>
              ${subTxt ? `<small class="phx-dim">${esc(subTxt)}</small>` : ''}
            </div>`;
        };
        const dayRows = (tl.days || []).map(d => {
            const items = (d.items || []).filter(it => active.has(it.layer));
            const wx = d.weather;
            const wxPinned = !!(wx && (wx.pinned || wx.src === 'user'));
            if (tlState.hideEmpty && !items.length && !d.today && !wxPinned) return '';
            const wxLabel = wx ? (hasStorageSpoiler(m, wx.label || '') ? REDACTED_PHOTO : String(wx.label || '')) : '';
            const wxIcon = wx ? (hasStorageSpoiler(m, wx.icon || '') ? '🌦' : String(wx.icon || '')) : '';
            const wxTemp = (wx && wx.tempText) ? (hasStorageSpoiler(m, wx.tempText) ? REDACTED_PHOTO : String(wx.tempText)) : '';
            const wxHtml = wx ? `<span class="phx-tl-wx ${wxPinned ? 'is-pinned' : ''}" title="${esc((wxPinned ? 'Author-pinned: ' : '') + wxLabel)}">${wxPinned ? '📌 ' : ''}${esc(wxIcon)} ${esc(wxTemp || wxLabel)}${wxPinned ? ' <span class="phx-badge phx-badge-pin" data-tl-wx-pinned>Pinned</span>' : ''}</span>` : '';
            return `<div class="phx-tl-day ${d.today ? 'is-today' : ''} ${d.past ? 'is-past' : ''} ${items.length ? '' : 'is-empty'}">
              <div class="phx-tl-head">
                <div><b>Day ${esc(d.day)}</b>${d.today ? ' <span class="phx-badge phx-badge-act">today</span>' : ''}</div>
                ${d.date ? `<small class="phx-dim">${esc(d.label)} · ${esc(d.date)}</small>` : ''}
                ${wxHtml}
              </div>
              <div class="phx-tl-items">${items.length ? items.map(it => itemHtml(it)).join('') : '<small class="phx-dim">—</small>'}</div>
            </div>`;
        }).filter(Boolean).join('');
        const beyond = (tl.beyond || []).filter(it => active.has(it.layer));
        const unsched = (tl.unscheduled || []).filter(it => it && active.has(it.layer || 'beat'));
        const unschedTitle = unsched.some(it => it.layer === 'photo') ? 'Unscheduled live beats &amp; armed photos' : 'Unscheduled live beats';
        return `
          <div class="phx-row">
            <label>Window <select class="text_pole" data-tl="range">${[['6:14', '−6 / +14 days'], ['6:30', '−6 / +30 days'], ['14:60', '−14 / +60 days']].map(([v, l]) => opt(v, tlState.range, l)).join('')}</select></label>
            <label class="checkbox_label"><input type="checkbox" data-tl="showDisabled" ${tlState.showDisabled ? 'checked' : ''}> Show disabled / resolved</label>
            <label class="checkbox_label"><input type="checkbox" data-tl="hideEmpty" ${tlState.hideEmpty ? 'checked' : ''}> Hide empty days</label>
          </div>
          <div class="phx-tl-filters">${TIMELINE_LAYERS.map(([k, l]) => `<button type="button" class="menu_button phx-tl-chip ${active.has(k) ? 'is-on' : ''}" data-tllayer="${esc(k)}">${esc(l)} <small>(${esc((tl.counts && tl.counts[k]) || 0)})</small></button>`).join('')}</div>
          <div class="phx-tl-list">${dayRows || '<small class="phx-dim">No days match the current filters.</small>'}</div>
          ${beyond.length ? sec('tl:beyond', `<b>Later (beyond window)</b> <small>(${beyond.length})</small>`, `<div class="phx-tl-items">${beyond.map(it => itemHtml(it, it.day != null ? `Day ${it.day}${it.date ? ' · ' + it.date : ''}` : (it.date || ''))).join('')}</div>`, true) : ''}
          ${unsched.length ? sec('tl:unsched', `<b>${unschedTitle}</b> <small>(${unsched.length})</small>`, `<div class="phx-tl-items">${unsched.map(it => itemHtml(it)).join('')}</div>`, false) : ''}
          ${(tl.recurring || []).length ? `<div class="phx-note"><small><b>🔁 Repeating events:</b> ${esc(tl.recurring.join(' · '))}</small></div>` : ''}
          ${tl.note ? `<div class="phx-note"><small>${esc(tl.note)}</small></div>` : ''}
          ${!((tl.counts && tl.counts.photo) > 0) ? '<small class="phx-dim">🖼 Armed photos slot: none scheduled yet. Pictures with a “not before” day or date/storyDay trigger appear here automatically.</small>' : ''}`;
    };

    /* ------------------------------------------------------------ sub-tab: Threads & Locks */
    const renderThreads = () => {
        const people = castList();
        const lockPreview = lockPreviewText();
        const lts = m.lockedThreads.map((raw, i) => ({ i, p: parseLockedThread(raw) })).filter(x => x.p);
        const threads = m.threads.filter(t => {
            if (!t) return false;
            if (thrFilter === 'open') return t.open !== false;
            if (thrFilter === 'locked') return !!t.locked && t.open !== false;
            return true;
        });
        const newThrBody = `
          <label>Unresolved thread <input class="text_pole" data-thnew-text placeholder="e.g. Nobody has explained who changed the lock on the archive"></label>
          <div>Parties <small>(tick 2 or more)</small><div class="phx-chipsrow">${people.map(c => `<label class="checkbox_label"><input type="checkbox" data-thnew-party="${esc(c.id)}">${esc(nm(c.id))}</label>`).join('') || '<small class="phx-dim">No characters yet.</small>'}</div></div>
          <div class="phx-grid2">
            <label>Who knows about it <select class="text_pole" data-thnew-knmode>${[['parties', 'All parties'], ['public', 'Public'], ['none', 'Nobody yet'], ['picked', 'Picked people']].map(([v, l]) => opt(v, newThrKnMode, l)).join('')}</select></label>
            <label>Linked plot arc <select class="text_pole" data-thnew-arc><option value="">(none)</option>${m.quests.map(q => opt(q.id, '', q.name || q.id)).join('')}</select></label>
            <label>Safe lock label <small>(optional; non-spoiler)</small><input class="text_pole" data-thnew-label placeholder="e.g. the archive lock"></label>
            <label class="checkbox_label"><input type="checkbox" data-thnew-lock> 🔒 Lock (keep open; watcher asks before closing)</label>
          </div>
          <div data-thnew-knbox ${newThrKnMode === 'picked' ? '' : 'hidden'}>Picked knowers <div class="phx-chipsrow">${people.map(c => `<label class="checkbox_label"><input type="checkbox" data-thnew-kn="${esc(c.id)}">${esc(nm(c.id))}</label>`).join('')}</div></div>
          <div class="phx-row"><button type="button" class="menu_button" data-th="add">＋ Add thread</button></div>`;

        return `
          <div class="phx-arc-subbox">
            <div class="phx-row"><b style="flex:1">🔒 Active non-spoiler lock directive</b><span class="phx-est" data-lock-tok>~${esc(tokEst(lockPreview))} tok</span></div>
            <small class="phx-dim">Author preview of all active locks (filtered automatically per call for public feeds, isolated calls, and limited POV). Arc premises are never included; standalone locked-line premises stay hidden unless “Send raw secrets” is on.</small>
            <pre class="phx-inspect-pre" data-lock-pre>${esc(lockPreview || '(no active locks)')}</pre>
          </div>

          <div class="phx-row"><h4 style="margin:0;flex:1">Standalone locked plot lines <small>(${lts.length})</small></h4><button type="button" class="menu_button phx-mini" data-lt="extract">✨ Extract locked plot</button></div>
          ${lts.map(({ i, p }) => `<div class="phx-arc-card ${p.locked ? '' : 'is-closed'}">
            <div class="phx-row">
              <button type="button" class="menu_button phx-mini" data-lt="lock" data-i="${i}" title="${p.locked ? 'Click to unlock' : 'Click to lock'}">${p.locked ? '🔒' : '🔓'}</button>
              <input class="text_pole" data-ltlabel="${i}" value="${esc(p.label)}" placeholder="Safe non-spoiler label" style="flex:1">
              <button type="button" class="menu_button phx-mini" data-lt="promote" data-i="${i}" title="Move into a full Plot Arc (starts dormant)">⬆ Promote to Arc</button>
              <button type="button" class="menu_button phx-mini phx-red" data-lt="del" data-i="${i}" title="Remove">✕</button>
            </div>
            <input class="text_pole" data-ltpremise="${i}" value="${esc(p.premise || '')}" placeholder="Hidden premise (optional; kept out of prompts unless Send raw secrets is on)">
          </div>`).join('') || '<small class="phx-dim">No standalone locked plot lines yet.</small>'}
          <div class="phx-row">
            <input class="text_pole" data-ltnew-label placeholder="New safe lock label (e.g. The anonymous letters)" style="flex:1">
            <input class="text_pole" data-ltpremise="new" placeholder="Hidden premise (optional)" style="flex:1">
            <button type="button" class="menu_button phx-mini" data-lt="add">＋ Add</button>
          </div>

          <h4>Multi-party threads <small>(${threads.length})</small></h4>
          <div class="phx-row">
            ${[['open', 'Open'], ['all', 'All'], ['locked', 'Locked']].map(([v, l]) => `<button type="button" class="menu_button phx-mini ${thrFilter === v ? 'is-on' : ''}" data-thrfilter="${v}">${l}</button>`).join('')}
          </div>
          ${sec('thr:new', '<b>＋ New multi-party thread</b>', newThrBody, false)}
          ${threads.map(t => {
              const ps = threadParties(t);
              const km = knowerModeOf(t);
              const detailBody = `
                <div>Parties <small>(keep at least 2)</small><div class="phx-chipsrow">${people.map(c => `<label class="checkbox_label"><input type="checkbox" data-thparty="${esc(t.id)}" data-cid="${esc(c.id)}" ${ps.includes(c.id) ? 'checked' : ''}>${esc(nm(c.id))}</label>`).join('')}</div></div>
                <div class="phx-grid2">
                  <label>Who knows about it <select class="text_pole" data-thknmode="${esc(t.id)}">${[['parties', 'All parties'], ['public', 'Public'], ['none', 'Nobody yet'], ['picked', 'Picked people']].map(([v, l]) => opt(v, km, l)).join('')}</select></label>
                  <label>Linked plot arc <select class="text_pole" data-thf="${esc(t.id)}" data-k="arcId"><option value="">(none)</option>${m.quests.map(q => opt(q.id, t.arcId || '', q.name || q.id)).join('')}</select></label>
                  <label class="phx-span2">Safe lock label <small>(optional; without one, private locked thread text stays hidden from non-knowers and public feeds)</small><input class="text_pole" data-thf="${esc(t.id)}" data-k="lockLabel" value="${esc(t.lockLabel || '')}" placeholder="e.g. the dispute over the archive"></label>
                </div>
                ${km === 'picked' ? `<div>Picked knowers <div class="phx-chipsrow">${people.map(c => `<label class="checkbox_label"><input type="checkbox" data-thkn="${esc(t.id)}" data-cid="${esc(c.id)}" ${(t.knowers || []).includes(c.id) ? 'checked' : ''}>${esc(nm(c.id))}</label>`).join('')}</div></div>` : ''}`;
              return `<div class="phx-arc-card ${t.open === false ? 'is-closed' : ''}">
                <div class="phx-row">
                  <button type="button" class="menu_button phx-mini" data-th="lock" data-id="${esc(t.id)}" title="${t.locked ? 'Locked: click to unlock' : 'Lock to keep open'}">${t.locked ? '🔒' : '🔓'}</button>
                  <input class="text_pole" data-thf="${esc(t.id)}" data-k="text" value="${esc(t.text || '')}" style="flex:1">
                  <button type="button" class="menu_button phx-mini" data-th="toggle" data-id="${esc(t.id)}">${t.open === false ? '↺ Reopen' : '✓ Settled'}</button>
                  <button type="button" class="menu_button phx-mini phx-red" data-th="del" data-id="${esc(t.id)}" title="Delete thread">✕</button>
                </div>
                <div class="phx-arc-meta">
                  <span>👥 ${esc(ps.map(nm).join(', '))}</span>
                  <span class="phx-badge phx-badge-est">known to: ${esc(formatKnowers(t, nm))}</span>
                  ${t.since ? `<span>since Day ${esc(t.since)}</span>` : ''}
                  ${t.open === false && t.closed ? `<span>settled Day ${esc(t.closed)}</span>` : ''}
                  ${t.arcId ? `<span>🧩 ${esc(((m.quests.find(q => q && q.id === t.arcId) || {}).name) || t.arcId)}</span>` : ''}
                </div>
                ${sec(`thr:${t.id}`, '<small>Parties, knowers &amp; arc link</small>', detailBody, false)}
              </div>`;
          }).join('') || '<small class="phx-dim">No threads in this view.</small>'}`;
    };

    /* ------------------------------------------------------------ sub-tab: Mysteries */
    const renderMysteries = () => {
        const list = Object.values(m.cast || {}).filter(c => c && c.kind === 'mystery');
        const newMyBtn = '<button type="button" class="menu_button phx-mini" data-myact="new">✨ New mystery</button>';
        if (!list.length) return `<div class="phx-row"><small class="phx-dim" style="flex:1">No mystery profiles yet. Create a character in <b>👤 Characters &amp; phones</b> and set its Kind to <b>Mystery</b>, or generate one.</small>${newMyBtn}</div>`;
        return `<div class="phx-row"><small class="phx-dim" style="flex:1">Spoiler-safe pacing overview. Profiles marked “Keep it a mystery to me too” never reveal their identity, truth, motive, or log here. Open a profile to edit hidden details.</small>${newMyBtn}</div>
          ${list.map(c => {
              const y = Object.assign(defaultMystery(), c.mystery || {});
              const linked = arcsForMystery(m, c.id);
              const eff = effectiveMysteryHints(m, c);
              const primaryArcId = y.arcId || (linked[0] ? linked[0].id : '');
              const badge = y.hideFromMe
                  ? 'hidden (spoiler-safe)'
                  : (y.revealed && y.linkedTo ? `revealed: ${nm(y.linkedTo)}` : (y.linkedTo ? 'linked (secret)' : (y.decide === 'ai' ? 'AI-developed' : 'author-written')));
              return `<div class="phx-arc-card">
                <div class="phx-row">
                  <b style="flex:1">🎭 ${esc(c.name || c.id)}</b>
                  <span class="phx-badge phx-badge-est">${esc(badge)}</span>
                  <span class="phx-badge ${eff === 'none' ? 'phx-badge-est' : 'phx-badge-act'}" title="Effective hint level after synced arc pacing">effective: ${esc(eff)}</span>
                  <small class="phx-dim">${esc(y.sent || 0)} sent</small>
                </div>
                <div class="phx-grid2">
                  <label>Own hint level <select class="text_pole" data-myid="${esc(c.id)}" data-myk="hints">${HINT_LEVELS.map(([k, l, d]) => opt(k, y.hints || 'subtle', l, d)).join('')}</select></label>
                  <label>Re-plan every N sent <small>(0 = manual)</small><input class="text_pole" type="number" min="0" max="100" data-myid="${esc(c.id)}" data-myk="developEvery" value="${esc(y.developEvery ?? 0)}"></label>
                  <label class="phx-span2">Linked plot arc <select class="text_pole" data-myid="${esc(c.id)}" data-myk="arcId"><option value="">(none)</option>${m.quests.map(q => opt(q.id, primaryArcId, `${q.name || q.id} (${arcStatus(q)})`)).join('')}</select></label>
                </div>
                ${linked.length ? `<div class="phx-chipsrow">${linked.map(q => `<label class="checkbox_label"><input type="checkbox" data-mysync="${esc(q.id)}" ${q.syncMysteryPace ? 'checked' : ''}> Sync pace with ${esc(q.name || q.id)} <small class="phx-dim">(${esc(arcStatus(q))})</small></label>`).join('')}</div>` : ''}
                <div class="phx-row">
                  <button type="button" class="menu_button phx-mini" data-myact="develop" data-id="${esc(c.id)}">✨ Develop now</button>${estBadge(api, 'mystery')}
                  <button type="button" class="menu_button phx-mini" data-myact="open" data-id="${esc(c.id)}">Open profile</button>
                </div>
              </div>`;
          }).join('')}`;
    };

    /* ------------------------------------------------------------ draw & events */
    const draw = () => {
        if (!alive()) return;
        photoJumpRefs.clear();
        const pendN = m.quests.filter(x => x && x.pendingAdvance && x.pendingAdvance.from === x.stage).length;
        const mystN = Object.values(m.cast || {}).filter(c => c && c.kind === 'mystery').length;
        const tabs = `<div class="phx-cost-tabs">
          ${[
              ['arcs', `🧩 Arcs (${m.quests.length})${pendN ? ` · ${pendN}⏳` : ''}`],
              ['timeline', '📅 Timeline'],
              ['threads', '🧵 Threads & Locks'],
              ['mysteries', `🎭 Mysteries (${mystN})`],
          ].map(([k, l]) => `<button type="button" class="menu_button ${sub === k ? 'is-on' : ''}" data-arcsub="${k}">${esc(l)}</button>`).join('')}
        </div>`;
        const body = sub === 'timeline' ? renderTimeline() : sub === 'threads' ? renderThreads() : sub === 'mysteries' ? renderMysteries() : renderArcs();
        host.innerHTML = `${tabs}${body}`;
    };

    host.onclick = async e => {
        if (!alive()) return;
        const t = e.target;
        const stBtn = t.closest('[data-arcsub]');
        if (stBtn) { e.preventDefault(); sub = ui.arcSub = stBtn.dataset.arcsub; draw(); return; }

        const padv = t.closest('[data-padv]');
        if (padv) {
            const act = padv.dataset.padv;
            const targetQ = m.quests.find(x => x && x.id === padv.dataset.id);
            const hadPend = !!(targetQ && targetQ.pendingAdvance);
            const ok = api.arcAdvanceAction(padv.dataset.id, act === 'dismiss' ? 'dismiss' : 'approve', { unlock: act === 'unlock' });
            if (ok || (hadPend && !(targetQ && targetQ.pendingAdvance))) draw();
            return;
        }

        const tll = t.closest('[data-tllayer]');
        if (tll) {
            const k = tll.dataset.tllayer;
            const set = new Set(tlState.layers || []);
            if (set.has(k)) set.delete(k); else set.add(k);
            tlState.layers = [...set];
            draw();
            return;
        }

        const tlj = t.closest('[data-tljump]');
        if (tlj) {
            const raw = tlj.dataset.tljump || '';
            if (raw.startsWith('arc:')) {
                const rest = raw.slice(4);
                const cIdx = rest.lastIndexOf(':');
                const arcId = cIdx >= 0 ? rest.slice(0, cIdx) : rest;
                const stageId = cIdx >= 0 ? rest.slice(cIdx + 1) : '';
                sel = ui.questSel = arcId;
                if (stageId) ui.arcOpen[`beat:${arcId}:${stageId}`] = true;
                sub = ui.arcSub = 'arcs';
                draw();
            } else if (raw.startsWith('ev:')) jumpToEvents(raw.slice(3));
            else if (raw.startsWith('rule:')) jumpToEvents(raw);
            else if (raw.startsWith('cad:')) jumpToEvents('__cadence');
            else if (raw.startsWith('prof:')) jumpToProfile(raw.slice(5));
            else if (raw.startsWith('photo:')) { const tok = raw.slice(6); if (photoJumpRefs.has(tok)) jumpToPhoto(photoJumpRefs.get(tok)); }
            else if (raw.startsWith('wx:')) {
                const rest = raw.slice(3);
                let ref = null;
                if (rest.startsWith('__w')) {
                    if (!wxJumpToRef.has(rest)) return;
                    ref = wxJumpToRef.get(rest);
                } else {
                    ref = parseWxRef(rest);
                }
                if (ui && typeof ui === 'object' && ref && ref.date && parseIso(ref.date)) {
                    ui.wxFocus = { date: ref.date, area: String(ref.area || '') };
                }
                const spec = `settings:weather:weather-pins${sfx}`;
                if (ui && typeof ui.jump === 'function') ui.jump(spec);
                else if (api && typeof api.openManager === 'function') api.openManager(null, parseJump(spec));
            }
            return;
        }

        const oev = t.closest('[data-open-ev]');
        if (oev) { jumpToEvents(oev.dataset.openEv); return; }

        const tf = t.closest('[data-thrfilter]');
        if (tf) { thrFilter = ui.thrFilter = tf.dataset.thrfilter; draw(); return; }

        const ltb = t.closest('[data-lt]');
        if (ltb) {
            const act = ltb.dataset.lt; const i = Number(ltb.dataset.i);
            if (act === 'extract') {
                if (ltb.disabled) return;
                ltb.disabled = true;
                try {
                    const r = await openAiPropose(api, 'lockedPlot', {
                        title: '✨ Extract locked plot lines',
                        subtitle: 'Finds unresolved plot lines to lock with safe non-spoiler labels.',
                    });
                    if (alive() && r && (r.applied || r.undone)) { if (typeof ui.refreshBadges === 'function') ui.refreshBadges(); draw(); }
                } catch (err) {
                    if (alive()) safeToast('error', (err && err.message) || err, api);
                } finally { ltb.disabled = false; }
                return;
            }
            if (act === 'lock') { setLockedThreadLock(m, i); save(true); draw(); return; }
            if (act === 'del') { if (i >= 0 && i < m.lockedThreads.length) { m.lockedThreads.splice(i, 1); save(true); draw(); } return; }
            if (act === 'promote') {
                const arc = promoteLockedThreadToArc(m, i, { status: 'dormant', turn: m.turn || 0 });
                if (arc) { sel = ui.questSel = arc.id; sub = ui.arcSub = 'arcs'; save(true); toastr.success(`Promoted "${arc.name}" to a dormant Plot Arc.`, '🧩 Phone Sim', { escapeHtml: true }); draw(); }
                return;
            }
            if (act === 'add') {
                const lInp = host.querySelector('[data-ltnew-label]');
                const pInp = host.querySelector('[data-ltpremise="new"]');
                const label = String((lInp && lInp.value) || '').trim();
                const premise = String((pInp && pInp.value) || '').trim();
                if (!label) { toastr.info('Write a safe lock label first.', 'Phone Sim'); return; }
                if (label.includes('::')) { toastr.info('Avoid "::" in a lock label (it separates the hidden premise in the drawer).', 'Phone Sim'); return; }
                m.lockedThreads.push({ label, premise, brief: '', locked: true });
                save(true); draw(); return;
            }
        }

        const thb = t.closest('[data-th]');
        if (thb) {
            const act = thb.dataset.th;
            if (act === 'add') {
                const text = String((host.querySelector('[data-thnew-text]') || {}).value || '').trim();
                const parties = [...host.querySelectorAll('[data-thnew-party]:checked')].map(x => x.dataset.thnewParty);
                if (!text) { toastr.info('Write the thread text first.', 'Phone Sim'); return; }
                if (parties.length < 2) { toastr.info('Pick at least 2 parties.', 'Phone Sim'); return; }
                let knowers = null;
                if (newThrKnMode === 'public') knowers = ['public'];
                else if (newThrKnMode === 'none') knowers = ['__none__'];
                else if (newThrKnMode === 'picked') {
                    const pk = [...host.querySelectorAll('[data-thnew-kn]:checked')].map(x => x.dataset.thnewKn);
                    knowers = pk.length ? pk : ['__none__'];
                }
                const locked = !!((host.querySelector('[data-thnew-lock]') || {}).checked);
                const lockLabel = String((host.querySelector('[data-thnew-label]') || {}).value || '').trim();
                const arcId = String((host.querySelector('[data-thnew-arc]') || {}).value || '').trim();
                m.threads.push(normalizeThread({ parties, knowers, text, locked, lockLabel, arcId, open: true, since: (m.clock || {}).day || null, by: 'you', userSet: true }));
                save(true); draw(); return;
            }
            const id = thb.dataset.id;
            const th = m.threads.find(x => x && x.id === id);
            if (!th) return;
            if (act === 'lock') { th.locked = !th.locked; save(true); draw(); return; }
            if (act === 'toggle') { th.open = th.open === false; if (!th.open) th.closed = (m.clock || {}).day || null; else delete th.closed; save(true); draw(); return; }
            if (act === 'del') { m.threads = m.threads.filter(x => x && x.id !== id); save(true); draw(); return; }
        }

        const myb = t.closest('[data-myact]');
        if (myb) {
            const id = myb.dataset.id;
            if (myb.dataset.myact === 'new') {
                if (myb.disabled) return;
                myb.disabled = true;
                try {
                    const r = await openAiPropose(api, 'mystery', { title: '✨ Create mystery profile', hideFromMe: true });
                    if (alive() && r && (r.applied || r.undone)) { if (typeof ui.refreshBadges === 'function') ui.refreshBadges(); draw(); }
                } catch (err) {
                    if (alive()) safeToast('error', (err && err.message) || err, api);
                } finally { myb.disabled = false; }
                return;
            }
            if (myb.dataset.myact === 'open') { jumpToProfile(id); return; }
            if (myb.dataset.myact === 'develop') {
                try { await api.developMystery(id, { manual: true }); if (alive()) draw(); }
                catch (err) { if (alive() && !isAbort(err)) toastr.error(String(err.message || err), 'Phone Sim', { escapeHtml: true }); }
                return;
            }
        }

        const si = t.closest('[data-qsel]');
        if (si) { e.preventDefault(); sel = ui.questSel = si.dataset.qsel; draw(); return; }

        const b = t.closest('[data-q]');
        if (!b) return;
        const a = b.dataset.q;
        if (a === 'ideas') {
            if (b.disabled) return;
            b.disabled = true;
            try {
                const r = await openAiPropose(api, 'arcIdeas', {
                    title: '✨ Plot arc ideas',
                    subtitle: 'Proposed arcs start dormant (OFF) unless you enable ticked starters on apply.',
                });
                if (alive() && r && (r.applied || r.undone)) { if (typeof ui.refreshBadges === 'function') ui.refreshBadges(); draw(); }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api);
            } finally { b.disabled = false; }
            return;
        }
        if (a === 'new') {
            const n = api.newQuest({ name: 'New plot arc', status: 'seeding', stageTurn: m.turn || 0, stages: [newStage({ name: 'Opening beat', advanceMode: 'ask' })] });
            m.quests.push(n); sel = ui.questSel = n.id;
            if (filter === 'dormant' || filter === 'resolved') filter = ui.arcFilter = 'all';
            save(true); draw(); return;
        }
        const q = cur();
        if (!q) return;
        if (a === 'togglelock') { toggleArcLock(q); save(true); draw(); return; }
        if (a === 'unlockreveal') {
            if (await confirmDialog(`Unlock Climax / Reveal for "${esc(q.name)}"? You can scope who may learn it and re-lock it anytime.`)) {
                if (!alive()) return;
                q.revealUnlocked = true; save(true); draw();
            }
            return;
        }
        if (a === 'relockreveal') {
            q.revealUnlocked = false;
            if (arcStatus(q) === 'climax') setArcStatus(q, 'active');
            save(true); draw(); return;
        }
        if (a === 'compilelabel') {
            const toast = toastr.info('Compiling safe lock label…', 'Phone Sim', { timeOut: 0 });
            try {
                const lab = await api.compileArcLockLabel(q.id);
                if (!alive()) return;
                if (lab) { toastr.success(`Safe lock label: "${lab}"`, '🧩 Phone Sim', { escapeHtml: true }); draw(); }
            } catch (err) { if (alive() && !isAbort(err)) toastr.error(String(err.message || err), 'Phone Sim', { escapeHtml: true }); }
            finally { toastr.clear(toast); }
            return;
        }
        if (a === 'compilebrief') {
            if (b.disabled) return;
            const about = arcHiddenMysteryIds(m, q);
            const safeName = safeText(m, q.name || q.id, { aboutIds: about, includeSecretNames: true });
            b.disabled = true;
            try {
                const r = await openAiPropose(api, 'secretBrief', {
                    title: `✨ Compile brief: ${safeName}`,
                    subtitle: 'Compiles a non-spoiler label/brief from this arc’s hidden premise with leak checks.',
                    target: 'arc',
                    arcId: q.id,
                    aboutIds: about,
                });
                if (alive() && r && (r.applied || r.undone)) { if (typeof ui.refreshBadges === 'function') ui.refreshBadges(); draw(); }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about });
            } finally { b.disabled = false; }
            return;
        }
        if (a === 'previewstages' || (a === 'draft' && !hasOverriddenApiMethod(api, 'draftQuestStages') && api.propose && typeof api.propose.run === 'function')) {
            if (b.disabled) return;
            if (a === 'draft' && !String(q.premise || '').trim()) { toastr.info('Write the hidden premise first.', 'Phone Sim', { escapeHtml: true }); return; }
            const about = arcHiddenMysteryIds(m, q);
            const safeName = safeText(m, q.name || q.id, { aboutIds: about, includeSecretNames: true });
            b.disabled = true;
            try {
                const r = await openAiPropose(api, 'arcStages', {
                    title: `✨ Preview stages: ${safeName}`,
                    subtitle: 'Preserves your current stage position, completed stages, journal, and clues. In upcoming mode, untick the current stage or choose append to keep its text untouched.',
                    arcId: q.id,
                    aboutIds: about,
                });
                if (alive() && r && (r.applied || r.undone)) { if (typeof ui.refreshBadges === 'function') ui.refreshBadges(); draw(); }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about });
            } finally { b.disabled = false; }
            return;
        }
        if (a === 'draft') {
            if (!String(q.premise || '').trim()) { toastr.info('Write the hidden premise first.', 'Phone Sim'); return; }
            const hasBriefs = (q.stages || []).some(st => st && String(st.brief || '').trim());
            if (hasBriefs && !(await confirmDialog(`Replace the existing ${(q.stages || []).length} beat(s) on "${esc(q.name)}" with freshly drafted beats?`))) return;
            if (!alive()) return;
            const toast = toastr.info('Drafting beats…', 'Phone Sim', { timeOut: 0 });
            try {
                const st = await api.draftQuestStages(q);
                if (!alive()) return;
                if (st && st.length) { q.stages = st; q.stage = 0; q.stageTurn = m.turn || 0; q.lastHintStage = null; q.lastHintTurn = null; q.pendingAdvance = null; q.dismissedAdvance = null; save(true); draw(); }
            } catch (err) { if (alive() && !isAbort(err)) toastr.error(String(err.message || err), 'Phone Sim', { escapeHtml: true }); }
            finally { toastr.clear(toast); }
            return;
        }
        if (a === 'addstage') { q.stages.push(newStage({ advanceMode: 'ask' })); save(); draw(); return; }
        if (a === 'delstage' && q.stages.length > 1) {
            const idx = Number(b.dataset.i);
            q.stages.splice(idx, 1);
            if (idx < q.stage) q.stage = Math.max(0, q.stage - 1);
            else q.stage = Math.min(q.stage, q.stages.length - 1);
            if (q.lastHintStage != null) {
                if (idx === q.lastHintStage) q.lastHintStage = null;
                else if (idx < q.lastHintStage) q.lastHintStage = Math.max(0, q.lastHintStage - 1);
            }
            q.pendingAdvance = null;
            q.dismissedAdvance = null;
            save(true); draw(); return;
        }
        if (a === 'goto' || a === 'advance') {
            const target = a === 'goto' ? Number(b.dataset.i) : (Number(q.stage) || 0) + 1;
            if (target >= q.stages.length) { toastr.info('Already at the last beat.', 'Phone Sim'); return; }
            const nextSt = q.stages[target];
            let unlock = false;
            if (nextSt && nextSt.phase === 'climax' && !q.revealUnlocked) {
                unlock = await confirmDialog(`Beat "${esc(nextSt.name || `Beat ${target + 1}`)}" is a Climax / Reveal beat. Unlock reveal and move to it?`);
                if (!unlock || !alive()) return;
            }
            if (applyAdvance(q, { to: target, turn: m.turn || 0, unlock, manual: true })) { save(true); draw(); }
            return;
        }
        if (a === 'addclue') {
            const title = String((host.querySelector('[data-clue-title]') || {}).value || '').trim();
            const text = String((host.querySelector('[data-clue-text]') || {}).value || '').trim();
            const source = String((host.querySelector('[data-clue-src]') || {}).value || '').trim() || 'manual';
            if (!title && !text) { toastr.info('Enter clue text or a title first.', 'Phone Sim'); return; }
            const row = api.pinArcClue(q.id, { title, text, source });
            if (!row) toastr.info('That clue is already pinned on this arc.', 'Phone Sim');
            else { ui.arcOpen[`clues:${q.id}`] = true; draw(); }
            return;
        }
        if (a === 'delclue') { if (api.removeArcClue(q.id, b.dataset.cid)) draw(); return; }
        if (a === 'lore') {
            const facts = q.stages.slice(0, (Number(q.stage) || 0) + 1).map((st, i) => `Beat ${i + 1}${i === q.stage ? ' (current)' : ''}: background texture — ${st.brief}`).join('\n');
            await api.draftLore('quests', facts, { knowers: ['narrator'], ref: q.id, force: true, manual: true });
            return;
        }
        if (a === 'del') {
            if (await confirmDialog(`Delete the plot arc "${esc(q.name)}"?`)) {
                if (!alive()) return;
                const dead = q.id;
                m.quests = m.quests.filter(x => x && x.id !== dead);
                (m.events || []).forEach(ev => { if (ev && ev.arcId === dead) ev.arcId = ''; });
                (m.threads || []).forEach(th => { if (th && th.arcId === dead) th.arcId = ''; });
                Object.values(m.cast || {}).forEach(c => { if (c && c.mystery && c.mystery.arcId === dead) c.mystery.arcId = ''; });
                sel = ui.questSel = m.quests[0] ? m.quests[0].id : null;
                save(true); draw();
            }
        }
    };

    host.oninput = e => {
        if (!alive()) return;
        const t = e.target;
        if (!t || !t.dataset || t.tagName === 'SELECT' || t.type === 'checkbox') return;
        if (t.dataset.ltpremise !== undefined && t.dataset.ltpremise !== 'new') {
            const i = Number(t.dataset.ltpremise); const p = parseLockedThread(m.lockedThreads[i]);
            if (p) { p.premise = t.value.trim(); m.lockedThreads[i] = p; save(); }
            return;
        }
        if (t.dataset.thf && (t.dataset.k === 'text' || t.dataset.k === 'lockLabel')) {
            const th = m.threads.find(x => x && x.id === t.dataset.thf);
            if (th) { th[t.dataset.k] = t.value.trim().slice(0, t.dataset.k === 'text' ? 240 : 120); save(); }
            return;
        }
        const q = cur();
        if (!q) return;
        if (t.dataset.qf && ['premise', 'revealBrief', 'name', 'lockLabel'].includes(t.dataset.qf)) {
            const k = t.dataset.qf;
            q[k] = k === 'lockLabel' ? t.value.trim() : t.value;
            save();
            return;
        }
        if (t.dataset.qs !== undefined && ['name', 'brief', 'note', 'advance'].includes(t.dataset.k)) {
            const st = (q.stages || [])[Number(t.dataset.qs)];
            if (st) { st[t.dataset.k] = t.value; save(); }
        }
    };

    host.onchange = async e => {
        if (!alive()) return;
        const t = e.target;
        if (t.dataset.arcfilter !== undefined) { filter = ui.arcFilter = t.value; draw(); return; }
        if (t.dataset.tl) {
            const k = t.dataset.tl;
            tlState[k] = t.type === 'checkbox' ? t.checked : t.value;
            draw(); return;
        }
        if (t.dataset.thnewKnmode !== undefined) {
            newThrKnMode = ui.newThrKnMode = t.value;
            const box = host.querySelector('[data-thnew-knbox]');
            if (box) box.hidden = newThrKnMode !== 'picked';
            return;
        }
        if (t.dataset.ltlabel !== undefined) {
            const i = Number(t.dataset.ltlabel); const p = parseLockedThread(m.lockedThreads[i]);
            const v = t.value.trim();
            if (p && v.includes('::')) { t.value = p.label; toastr.info('Avoid "::" in a lock label (it separates the hidden premise in the drawer).', 'Phone Sim'); return; }
            if (p && v) { p.label = v; m.lockedThreads[i] = p; save(true); refreshLockPreview(); }
            return;
        }
        if (t.dataset.ltpremise !== undefined && t.dataset.ltpremise !== 'new') {
            const i = Number(t.dataset.ltpremise); const p = parseLockedThread(m.lockedThreads[i]);
            if (p) { p.premise = t.value.trim(); m.lockedThreads[i] = p; save(true); }
            return;
        }
        if (t.dataset.thf) {
            const th = m.threads.find(x => x && x.id === t.dataset.thf);
            if (!th) return;
            const k = t.dataset.k;
            if (k === 'text') th.text = t.value.trim().slice(0, 240);
            else if (k === 'lockLabel') th.lockLabel = t.value.trim().slice(0, 120);
            else if (k === 'arcId') th.arcId = t.value;
            save(true);
            if (k === 'arcId') draw();
            else if (k === 'lockLabel' || th.locked) refreshLockPreview();
            return;
        }
        if (t.dataset.thparty) {
            const th = m.threads.find(x => x && x.id === t.dataset.thparty);
            if (!th) return;
            const set = new Set(threadParties(th));
            if (t.checked) set.add(t.dataset.cid);
            else if (set.size > 2) set.delete(t.dataset.cid);
            else { t.checked = true; toastr.info('A thread needs at least 2 parties.', 'Phone Sim'); return; }
            const ps = [...set]; th.parties = ps; th.a = ps[0]; th.b = ps[1];
            save(true); draw(); return;
        }
        if (t.dataset.thknmode) {
            const th = m.threads.find(x => x && x.id === t.dataset.thknmode);
            if (!th) return;
            const v = t.value;
            if (v === 'parties') th.knowers = null;
            else if (v === 'public') th.knowers = ['public'];
            else if (v === 'none') th.knowers = ['__none__'];
            else th.knowers = threadParties(th).slice();
            save(true); draw(); return;
        }
        if (t.dataset.thkn) {
            const th = m.threads.find(x => x && x.id === t.dataset.thkn);
            if (!th) return;
            const set = new Set((th.knowers || []).filter(x => x !== '__none__' && x !== 'public'));
            if (t.checked) set.add(t.dataset.cid); else set.delete(t.dataset.cid);
            th.knowers = set.size ? [...set] : ['__none__'];
            save(true); draw(); return;
        }
        if (t.dataset.myid) {
            const c = (m.cast || {})[t.dataset.myid];
            if (!c) return;
            const y = c.mystery = Object.assign(defaultMystery(), c.mystery || {});
            const k = t.dataset.myk;
            if (k === 'arcId') {
                const linked0 = arcsForMystery(m, c.id);
                const prev = y.arcId || (linked0[0] ? linked0[0].id : '');
                if (prev && prev !== t.value) syncMysteryArc(m, c.id, prev, false);
                if (!t.value) { for (const q0 of arcsForMystery(m, c.id)) syncMysteryArc(m, c.id, q0.id, false); }
                else { y.arcId = t.value; syncMysteryArc(m, c.id, t.value, true); }
            } else if (k === 'developEvery') y.developEvery = Math.max(0, Math.floor(Number(t.value) || 0));
            else if (k === 'hints') y.hints = t.value;
            save(true); draw(); return;
        }
        if (t.dataset.mysync) {
            const q0 = m.quests.find(x => x && x.id === t.dataset.mysync);
            if (q0) { q0.syncMysteryPace = t.checked; save(true); draw(); }
            return;
        }

        const q = cur();
        if (!q) return;
        if (t.dataset.qf) {
            const k = t.dataset.qf;
            if (k === 'status') {
                let res = setArcStatus(q, t.value);
                if (!res.ok && res.reason === 'locked') {
                    const ok = await confirmDialog(`Unlock and move "${esc(q.name)}" to Climax / Reveal?`);
                    if (!alive()) return;
                    if (ok) res = setArcStatus(q, 'climax', { unlock: true });
                }
                if (res.ok) save(true);
                draw(); return;
            }
            if (k === 'places') q.places = parseCsv(t.value);
            else if (k === 'pace') q.pace = Math.max(1, Math.round(Number(t.value) || 1));
            else if (k === 'perDay' || k === 'hintEvery') q[k] = Math.max(0, Math.floor(Number(t.value) || 0));
            else if (t.type === 'checkbox') q[k] = t.checked;
            else q[k] = k === 'lockLabel' ? t.value.trim() : t.value;
            const needsInject = ['name', 'lockLabel', 'revealBrief', 'narratorHint', 'hintEvery', 'pov', 'places', 'syncMysteryPace'].includes(k);
            save(needsInject);
            if (k === 'name') {
                host.querySelectorAll('[data-arc-name]').forEach(el => { if (el.dataset.arcName === q.id) el.textContent = q.name; });
            } else if (k === 'lockLabel') {
                const warn = host.querySelector('[data-lock-warn]');
                if (warn) warn.hidden = !(q.locked && !String(q.lockLabel || '').trim());
            } else if (['journalHidden', 'narratorHint', 'syncMysteryPace'].includes(k)) draw();
            return;
        }
        if (t.dataset.qs !== undefined) {
            const st = (q.stages || [])[Number(t.dataset.qs)];
            if (!st) return;
            const k = t.dataset.k;
            if (k === 'targetDay' || k === 'windowEnd') {
                st[k] = posIntOrNull(t.value);
                if (st.targetDay != null && st.windowEnd != null && st.windowEnd < st.targetDay) st.windowEnd = st.targetDay;
            } else if (k === 'every') st.every = Math.max(1, Math.round(Number(t.value) || 8));
            else if (k === 'maxSeeds' || k === 'minTurns') st[k] = Math.max(0, Math.floor(Number(t.value) || 0));
            else if (k === 'places') st.places = parseCsv(t.value);
            else if (t.type === 'checkbox') st[k] = t.checked;
            else st[k] = k === 'targetDate' ? t.value.trim() : t.value;
            save(['brief', 'kind', 'obviousness', 'targetDay', 'windowEnd', 'enforceWindow', 'pov', 'places'].includes(k));
            if (['targetDay', 'windowEnd', 'targetDate'].includes(k)) {
                const bi = Number(t.dataset.qs);
                if (k === 'targetDay' && st.windowEnd != null) {
                    const weEl = host.querySelector(`[data-qs="${bi}"][data-k="windowEnd"]`);
                    if (weEl) weEl.value = st.windowEnd;
                }
                const wb = [];
                if (st.targetDay != null) wb.push(st.windowEnd != null && st.windowEnd > st.targetDay ? `Days ${st.targetDay}–${st.windowEnd}` : `Day ${st.targetDay}`);
                else if (st.windowEnd != null) wb.push(`by Day ${st.windowEnd}`);
                if (st.targetDate) wb.push(st.targetDate);
                const wEl = host.querySelector(`[data-beat-win="${bi}"]`);
                if (wEl) { wEl.hidden = !wb.length; wEl.textContent = wb.length ? `📅 ${wb.join(' · ')}` : ''; }
            } else if (k === 'maxSeeds') {
                const bi = Number(t.dataset.qs);
                const sEl = host.querySelector(`[data-beat-seed="${bi}"]`);
                if (sEl) {
                    const planted = (q.journal || []).filter(j => j && (st.id && j.stageId ? j.stageId === st.id : j.stage === bi)).length;
                    sEl.textContent = `seeded ${planted}${st.maxSeeds ? `/${st.maxSeeds}` : ''}`;
                }
            } else if (['phase', 'advanceMode', 'linkedEventId'].includes(k)) draw();
            return;
        }
        if (t.dataset.qseed) {
            q.seeds = t.checked ? [...new Set([...(q.seeds || []), t.dataset.qseed])] : (q.seeds || []).filter(x => x !== t.dataset.qseed);
            save(); return;
        }
        if (t.dataset.qsurf) {
            q.surfaces = t.checked ? [...new Set([...(q.surfaces || []), t.dataset.qsurf])] : (q.surfaces || []).filter(x => x !== t.dataset.qsurf);
            save(); return;
        }
        if (t.dataset.qtarget) {
            q.targets = t.checked ? [...new Set([...(q.targets || []), t.dataset.qtarget])] : (q.targets || []).filter(x => x !== t.dataset.qtarget);
            save(true); return;
        }
        if (t.dataset.qstarget) {
            const st = (q.stages || [])[Number(t.dataset.i)];
            if (!st) return;
            st.targets = t.checked ? [...new Set([...(st.targets || []), t.dataset.qstarget])] : (st.targets || []).filter(x => x !== t.dataset.qstarget);
            save(true); return;
        }
        if (t.dataset.qrevto) {
            q.revealTo = t.checked ? [...new Set([...(q.revealTo || []), t.dataset.qrevto])] : (q.revealTo || []).filter(x => x !== t.dataset.qrevto);
            save(true); return;
        }
        if (t.dataset.qev) { syncEventArc(m, t.dataset.qev, q.id, t.checked); save(); draw(); return; }
        if (t.dataset.qmy) { syncMysteryArc(m, t.dataset.qmy, q.id, t.checked); save(true); draw(); return; }
    };

    if (typeof host.addEventListener === 'function') {
        host._arcOpenRef = ui.arcOpen;
        if (!host._arcToggleBound) {
            host._arcToggleBound = true;
            host.addEventListener('toggle', e0 => {
                const d = e0.target;
                if (d && d.matches && d.matches('details[data-arcsec]') && host._arcOpenRef) {
                    host._arcOpenRef[d.dataset.arcsec] = !!d.open;
                }
            }, true);
        }
        bindTriggers(host, key => {
            const colon = key.lastIndexOf(':');
            const qid = key.slice(3, colon);
            const idx = Number(key.slice(colon + 1));
            const q = m.quests.find(x => x && x.id === qid);
            return { holder: q && q.stages && q.stages[idx], save: () => save(), redraw: draw };
        });
    }
    draw();
    return {
        destroy() {
            wxJumpToTok.clear();
            wxJumpToRef.clear();
            photoJumpRefs.clear();
        },
    };
}

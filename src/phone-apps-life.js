// Base-app renderers: Work, Notes, Calendar, Weather, Photos, and Camera.
// Zero circular imports.

import {
    NOTE_TINTS, CAMERA_MODES, RASTER_MIMES,
    hasOwn, isPlain, safeCopy, slugId, stableItemId, legacyNoteKey,
} from './phone-interactions.js';
import { weekdayLabel, monthLabel } from './phone-theme.js';
import { parseTimeMin } from './events.js';
import { CONDS, GENRE_CONDS, condMeta } from './weather.js';
import {
    esc, safeJsonAttr, safeImgSrc, finiteNum, isScopedOn, stampOf,
    isHiddenPerson, isValidFeedRaw, isHiddenItem,
    photoKeysOf, photoStateSets, isPhotoNeverFor, isPhotoVisible,
    shareAttrs, visiblePhotosFor, photoOptionsHtml,
    isAppTypeSnoopLocked, hasVisibleShareArcs, countVisibleClues,
} from './phone-apps-comms.js';

const uniq = arr => [...new Set(arr)];

/* ------------------------------------------------------------------ Work (qwk-*) */

const WORK_ICONS = Object.freeze({
    corporate: '🏢', school: '🎓', hospital: '🏥', guild: '⚜️', agency: '🕵️', 'ship-console': '🚀',
});

export function renderWorkApp(env) {
    const { app, th, ctx, story, owner, W, variant, allApps, items, fresh, wrap, hint, T, asObj, ava, charById, avatarUrl, photoUrl, isNeverFor } = env;
    const A = app.id;
    const firstLogin = (Array.isArray(allApps) ? allApps : []).find(a => isPlain(a) && (a.type === 'login' || a.id === 'work'));
    const isPrimaryWork = !firstLogin || firstLogin.id === A || A === 'work';
    const wm = (isPrimaryWork && isPlain(ctx.workModel)) ? ctx.workModel : null;
    const inter = isPlain(ctx.interactions) ? ctx.interactions : null;
    const readMap = (inter && isPlain(inter.read)) ? inter.read : {};
    const wState = (inter && isPlain(inter.work)) ? inter.work : null;
    const portal = app.portal || (wm && wm.portalName) || owner.work || W.defaultWork;
    const signedIn = wm ? !!wm.signedIn : !!(wState && wState.signedIn);
    const vIcon = hasOwn(WORK_ICONS, variant) ? WORK_ICONS[variant] : '🔐';

    const normMemo = (it, isFreshItem) => {
        if (!isValidFeedRaw(it)) return null;
        if (isPlain(it) && isHiddenItem(it, { checkLocked: true, checkDeleted: true })) return null;
        const id = stableItemId('work', it);
        const o = asObj(it, ['title', 'body']);
        return {
            id,
            title: String(o.title || o.subject || o.text || 'Notice'),
            body: String(o.body || ''),
            from: String(o.from || o.by || ''),
            tag: String(o.tag || ''),
            img: (o.img && !isNeverFor(o.img, owner.id)) ? o.img : '',
            read: inter ? isScopedOn(readMap, 'work', id) : !isFreshItem,
            stamp: stampOf(o, story.clock),
        };
    };
    let memos;
    let hasFreshTh = false;
    if (wm && Array.isArray(wm.memos)) {
        const baseMemos = wm.memos.filter(m => isPlain(m) && !isHiddenItem(m, { checkLocked: true, checkDeleted: true })).slice().reverse();
        const seenM = new Set(baseMemos.map(m => String(m.id || '')).filter(Boolean));
        const tf = (th && th.feeds && hasOwn(th.feeds, A) && Array.isArray(th.feeds[A])) ? th.feeds[A] : [];
        const freshMemos = tf.slice().reverse().map(it => normMemo(it, true)).filter(m => m && !seenM.has(m.id) && (seenM.add(m.id), true));
        hasFreshTh = freshMemos.length > 0;
        memos = [...freshMemos, ...baseMemos];
    } else {
        memos = (Array.isArray(items) ? items : []).map((it, i) => normMemo(it, i < fresh)).filter(Boolean);
    }
    const tdMap = (wState && isPlain(wState.taskDone)) ? wState.taskDone : {};
    const tasks = (wm && Array.isArray(wm.tasks))
        ? wm.tasks.filter(t => isPlain(t) && !isHiddenItem(t, { checkDeleted: true }))
        : (Array.isArray(wState && wState.tasks) ? wState.tasks : [])
            .filter(t => isPlain(t) && !isHiddenItem(t, { checkDeleted: true }))
            .map(t => ({ ...safeCopy(t), done: !!(t.done || (t.id && hasOwn(tdMap, t.id) && tdMap[t.id])) }));
    const shifts = ((wm && Array.isArray(wm.shifts)) ? wm.shifts : (Array.isArray(wState && wState.shifts) ? wState.shifts : []))
        .filter(s => isPlain(s) && !isHiddenItem(s, { checkDeleted: true }));
    const directory = (wm && Array.isArray(wm.directory) ? wm.directory : []).filter(d => {
        if (!isPlain(d) || !d.id || isHiddenItem(d)) return false;
        const ch = charById(d.id);
        return !(!ch.virtual && isHiddenPerson(ch));
    });
    const fmtKpi = v => (v != null && v !== '') ? String(v) : '—';
    const disp = (wm && isPlain(wm.kpis) && isPlain(wm.kpis.display)) ? wm.kpis.display : null;
    const kpiNotices = (disp && !hasFreshTh) ? fmtKpi(disp.unreadMemos) : (memos.length ? String(memos.filter(m => !m.read).length) : '—');
    const kpiTasks = disp ? fmtKpi(disp.openTasks) : (tasks.length ? String(tasks.filter(t => !t.done).length) : '—');
    const kpiClear = disp ? fmtKpi(disp.clearance) : fmtKpi(owner.clearance);
    const badge = (wm && isPlain(wm.badge)) ? wm.badge : {
        id: owner.id, name: owner.name || owner.id,
        role: owner.role || owner.job || '—', org: portal, clearance: kpiClear,
    };

    const memosHtml = memos.length ? memos.map(n => {
        const safeImg = (n.img && !isNeverFor(n.img, owner.id)) ? n.img : '';
        const u = safeImg ? safeImgSrc(photoUrl(safeImg, owner.id)) : '';
        const sAttr = shareAttrs({ app: A, appLabel: app.label, kind: 'work', id: n.id, title: n.title, body: n.body || '', source: portal, img: safeImg });
        return `<div class="qwk-row${n.read ? '' : ' is-unread'}" data-act="expand" data-work-id="${esc(n.id)}" data-read="${n.read ? 1 : 0}"><span>📄 ${esc(n.title)}</span><i class="${n.read ? 'is-low' : ''}">${n.read ? 'READ' : 'NEW'}</i></div>
        <div class="qwk-open">${(n.from || n.stamp) ? `<div class="qa-sub">${esc([n.from, n.stamp].filter(Boolean).join(' · '))}</div>` : ''}<div>${n.body ? esc(n.body) : '—'}</div>${u ? `<img class="qwk-img" src="${esc(u)}" alt="" data-fallback-hide="1" data-act="view" data-src="${esc(u)}" data-photo-id="${esc(safeImg)}" data-cap="${esc(n.title)}">` : ''}${ctx.interactive ? `<div class="qx-btnrow"><button type="button" class="qx-mini-btn" data-act="work-unread" data-id="${esc(n.id)}">Mark unread</button><button type="button" class="qx-mini-btn" ${sAttr}>↗ Share</button></div>` : ''}</div>`;
    }).join('') : `<div class="qt-notice">${esc(T('work', 'empty', 'No new notices.'))}</div>`;

    const tasksHtml = `<div class="qwk-sec">
      <div class="qx-sublbl">${esc(T('work', 'tasks', 'Tasks'))}</div>
      ${tasks.length ? tasks.map(t => `<div class="qwk-task${t.done ? ' is-done' : ''}">${ctx.interactive ? `<button type="button" class="qx-icbtn" data-act="work-task-toggle" data-id="${esc(t.id)}" data-done="${t.done ? 1 : 0}" aria-label="Toggle task" aria-pressed="${t.done ? 'true' : 'false'}">${t.done ? '☑' : '☐'}</button>` : `<span class="qx-icbtn" aria-hidden="true">${t.done ? '☑' : '☐'}</span>`}<div class="qwk-tmain"><span>${esc(t.title)}</span>${(t.due || (t.priority && t.priority !== 'normal')) ? `<small>${esc([t.priority !== 'normal' ? t.priority : '', t.due && `Due ${t.due}`].filter(Boolean).join(' · '))}</small>` : ''}</div>${ctx.interactive ? `<button type="button" class="qx-icbtn is-danger" data-act="work-task-del" data-id="${esc(t.id)}" aria-label="Delete task">×</button>` : ''}</div>`).join('') : hint('No tasks assigned.')}
      ${ctx.interactive ? `<div class="qx-form qwk-add" data-work-task-form><input class="qx-in" type="text" maxlength="140" data-wt="title" placeholder="New task…"><div class="qx-row-inline"><input class="qx-in" type="text" maxlength="32" data-wt="due" placeholder="Due (optional)"><select class="qx-in qx-in-sm" data-wt="priority"><option value="normal">Normal</option><option value="low">Low</option><option value="high">High</option><option value="urgent">Urgent</option></select><button type="button" class="qx-mini-btn is-accent" data-act="work-task-add">Add</button></div></div>` : ''}
      <div class="qx-sublbl">Shifts</div>
      ${shifts.length ? shifts.map(s => `<div class="qwk-shift"><div><b>${esc(s.title || 'Shift')}</b><small>${esc([s.date || (s.day != null ? `Day ${s.day}` : ''), [s.start, s.end].filter(Boolean).join('–'), s.location].filter(Boolean).join(' · '))}</small></div>${ctx.interactive ? `<button type="button" class="qx-icbtn is-danger" data-act="work-shift-del" data-id="${esc(s.id)}" aria-label="Delete shift">×</button>` : ''}</div>`).join('') : hint('No shifts scheduled.')}
      ${ctx.interactive ? `<div class="qx-form qwk-add" data-work-shift-form><input class="qx-in" type="text" maxlength="100" data-ws="title" placeholder="Shift title"><div class="qx-row-inline"><input class="qx-in" type="text" maxlength="16" data-ws="date" placeholder="YYYY-MM-DD"><input class="qx-in qx-in-sm" type="number" min="1" data-ws="day" placeholder="Day #" aria-label="Day number"><input class="qx-in qx-in-sm" type="text" maxlength="16" data-ws="start" placeholder="09:00"><input class="qx-in qx-in-sm" type="text" maxlength="16" data-ws="end" placeholder="17:00"></div><div class="qx-row-inline"><input class="qx-in" type="text" maxlength="100" data-ws="location" placeholder="Location (optional)"><button type="button" class="qx-mini-btn is-accent" data-act="work-shift-add">Add shift</button></div></div>` : ''}
    </div>`;

    const dirHtml = directory.length ? directory.map(d => {
        const ch = charById(d.id);
        const dName = String(d.name || d.id);
        return `<div class="qwk-dir">${ava(ch, 'qt-li-ava')}<div class="qwk-tmain"><b>${esc(dName)}</b><small>${esc(d.role || d.work || '—')}</small>${d.publicBio ? `<small>${esc(d.publicBio)}</small>` : ''}</div>${ctx.interactive ? `<button type="button" class="qx-icbtn" data-act="newchat" data-cid="${esc(d.id)}" title="Message" aria-label="Message ${esc(dName)}">💬</button><button type="button" class="qx-icbtn" data-act="dial" data-cid="${esc(d.id)}" data-name="${esc(dName)}" data-ava="${esc(safeImgSrc(avatarUrl(ch)))}" title="Call" aria-label="Call ${esc(dName)}">📞</button>` : ''}</div>`;
    }).join('') : hint('No colleagues listed.');

    const badgeHtml = `<div class="qwk-badge">
      <div class="qwk-badge-top"><span>${esc(vIcon)} ${esc(badge.org || portal)}</span><small>ID</small></div>
      <div class="qwk-badge-mid">${ava(owner, 'qwk-badge-ava')}<div><b>${esc(badge.name)}</b><span>${esc(badge.role || '—')}</span><small>${esc(T('work', 'clearance', 'Clearance'))}: ${esc(fmtKpi(badge.clearance))}</small></div></div>
      <div class="qwk-badge-code">ID · ${esc(String(badge.id || owner.id).toUpperCase())}</div>
    </div>`;

    const body = `<div class="qt-card glass qt-work${signedIn ? ' is-in' : ''}" style="margin:8px">
      <div class="qt-work-form"><div class="qt-lock">${esc(vIcon)}</div><div class="qt-work-name">${esc(portal)}</div><div class="qt-field">${esc(owner.handle)}</div><div class="qt-field">••••••••••</div><button type="button" class="qt-signin" data-act="signin" data-label="${esc(T('work', 'signIn', 'Sign in'))}">${esc(T('work', 'signIn', 'Sign in'))}</button></div>
      <div class="qwk-dash">
        <div class="qwk-head"><div class="qt-work-name">✔ ${esc(portal)}</div><div class="qx-hero-acts">${ctx.interactive ? `<button type="button" class="qx-icbtn" data-act="refreshfeed" data-app="${esc(A)}" data-kind="work" data-busy-kind="refreshfeed" title="Refresh" aria-label="Refresh">↻</button>` : ''}<button type="button" class="qx-mini-btn" data-act="signout">Sign out</button></div></div>
        <div class="qwk-kpis">
          <div class="qwk-kpi"><b>${esc(kpiNotices)}</b>${esc(T('work', 'notices', 'Notices'))}</div>
          <div class="qwk-kpi"><b>${esc(kpiTasks)}</b>${esc(T('work', 'tasks', 'Tasks'))}</div>
          <div class="qwk-kpi"><b>${esc(kpiClear)}</b>${esc(T('work', 'clearance', 'Clearance'))}</div>
        </div>
        <div class="qa-tabs qwk-tabs">
          <span class="qa-tab is-on" data-tab="${esc(A)}-memos">Memos</span>
          <span class="qa-tab" data-tab="${esc(A)}-tasks">Tasks/Shifts</span>
          <span class="qa-tab" data-tab="${esc(A)}-dir">Directory</span>
          <span class="qa-tab" data-tab="${esc(A)}-id">ID Badge</span>
        </div>
        <div class="qa-tabpane is-on" data-pane="${esc(A)}-memos">${memosHtml}</div>
        <div class="qa-tabpane" data-pane="${esc(A)}-tasks">${tasksHtml}</div>
        <div class="qa-tabpane" data-pane="${esc(A)}-dir">${dirHtml}</div>
        <div class="qa-tabpane" data-pane="${esc(A)}-id">${badgeHtml}</div>
      </div>
    </div>`;
    return wrap(body);
}

/* ------------------------------------------------------------------ Notes */

export function renderNotesApp(env) {
    const { app, ctx, story, owner, items, wrap, detailScreen, search, hint, T, asObj, photoUrl, isNeverFor } = env;
    const A = app.id;
    const inter = isPlain(ctx.interactions) ? ctx.interactions : null;
    const nm = isPlain(ctx.notesModel) ? ctx.notesModel : (inter && isPlain(inter.notes) ? inter.notes : null);
    const snoop = (isPlain(env.snoop) && env.snoop.active === true)
        ? env.snoop
        : ((isPlain(ctx.snoop) && ctx.snoop.active === true) ? ctx.snoop : null);
    const snooping = ctx.snooping === true || !!snoop;
    const isLocked = !!env.isLocked;
    const canEdit = !!(ctx.interactive && !snooping);
    const canUnlock = !!(ctx.interactive && !isLocked && (!snooping || !!snoop));
    const allowSnoopDel = !!(snoop && snoop.allowDeleted === true && !isLocked);
    const snoopUnlockedNotes = new Set(snoop && Array.isArray(snoop.unlockedNotes) ? snoop.unlockedNotes.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean) : []);
    const cluesLocked = isAppTypeSnoopLocked('clues', { ctx, snoop, isSnoopLocked: env.isSnoopLocked, allApps: env.allApps, story });
    const hasArcs = hasVisibleShareArcs(ctx, env.hasSpoiler);
    const modById = new Map();
    if (nm && Array.isArray(nm.items)) {
        for (const n of nm.items) if (isPlain(n) && n.id) modById.set(String(n.id), n);
    }
    const delIds = new Set();
    if (nm && Array.isArray(nm.deleted)) {
        for (const d of nm.deleted) {
            if (!isPlain(d)) continue;
            if (d.id) delIds.add(String(d.id));
            if (d.legacyKey) delIds.add(`nt_${String(d.legacyKey)}`);
        }
    }
    const hasNonEmptyPin = src => {
        if (src.hasPin === true) return true;
        if (typeof src.pin === 'string') return src.pin.replace(/[\u0000-\u001f\u007f]+/g, '').trim().length > 0;
        if (typeof src.pin === 'number') return Number.isFinite(src.pin);
        return false;
    };
    const norm = (raw, idx, { isDeleted = false } = {}) => {
        if (!isValidFeedRaw(raw)) return null;
        if (isPlain(raw)) {
            if (isHiddenItem(raw, { checkDeleted: !isDeleted, ownerId: owner.id })) return null;
            if (isDeleted && raw.purged === true) return null;
        }
        const rawLk = legacyNoteKey(raw);
        const rawLegacyId = `nt_${rawLk}`;
        const o = asObj(raw, ['title', 'body']);
        const candId = o.id ? String(o.id) : rawLegacyId;
        const mod = !isDeleted ? (modById.get(candId) || (o.legacyKey ? modById.get(`nt_${String(o.legacyKey)}`) : null) || null) : null;
        if (mod && isHiddenItem(mod, { checkDeleted: true, ownerId: owner.id })) return null;
        if (!isDeleted && (delIds.has(candId) || (o.legacyKey && delIds.has(`nt_${String(o.legacyKey)}`)))) return null;
        const src = mod ? { ...safeCopy(o), ...safeCopy(mod) } : safeCopy(o);
        const id = String(src.id || rawLegacyId);
        let title = String(src.title || '');
        const locked = !!src.locked;
        const unlockedFlag = snoop ? (snoopUnlockedNotes.has(id) || snoopUnlockedNotes.has(candId)) : (src.unlocked === true);
        const unlocked = locked ? (canUnlock && (!isDeleted || allowSnoopDel) && unlockedFlag) : true;
        const lockedOut = locked && !unlocked;
        if (isDeleted && locked && snooping && !allowSnoopDel) return null;
        let body = lockedOut ? '' : String(src.body || '');
        if (!lockedOut && !body && title && title.length > 28 && !src.id) {
            body = title;
            title = title.slice(0, 26) + '…';
        }
        if (lockedOut && snooping) title = 'Locked note';
        const tint = NOTE_TINTS.includes(String(src.tint || '')) ? String(src.tint || '') : '';
        const img = (!lockedOut && src.img && !isNeverFor(src.img, owner.id)) ? String(src.img) : '';
        const checklist = (!lockedOut && Array.isArray(src.checklist))
            ? src.checklist.filter(isPlain).map((c, ci) => ({ id: String(c.id || `ck_${ci}`), text: String(c.text || ''), done: !!c.done }))
            : [];
        return {
            idx, id,
            key: lockedOut ? '' : legacyNoteKey({ title, body }),
            title: title || (lockedOut ? 'Locked note' : 'Note'),
            body,
            pinned: !!src.pinned,
            locked, unlocked, lockedOut,
            hasPin: hasNonEmptyPin(src), // boolean only — NEVER embed src.pin!
            checklist,
            tags: (!lockedOut && Array.isArray(src.tags))
                ? src.tags.filter(t => typeof t === 'string' || (typeof t === 'number' && Number.isFinite(t))).map(String).filter(Boolean).slice(0, 12)
                : [],
            folder: lockedOut ? '' : String(src.folder || ''),
            tint, img,
            stamp: stampOf(src, story.clock),
        };
    };
    // Keep `idx` aligned with `pushed.slice(-cap).reverse()` so phone-shell.js pinned-note & search `data-go` match 100%.
    const safeItems = Array.isArray(items) ? items : [];
    const ns = safeItems.map((it, i) => norm(it, i)).filter(Boolean);
    const seenIds = new Set(ns.map(n => n.id));
    let nextIdx = safeItems.length;
    if (nm && Array.isArray(nm.items)) {
        for (const n of nm.items.slice().reverse()) {
            if (!isPlain(n) || !n.id || seenIds.has(String(n.id))) continue;
            const parsed = norm(n, nextIdx);
            if (!parsed) continue;
            seenIds.add(parsed.id);
            nextIdx++;
            ns.push(parsed);
        }
    }
    const showDel = !snoop || allowSnoopDel;
    const deleted = showDel ? (nm && Array.isArray(nm.deleted) ? nm.deleted : [])
        .filter(isPlain).slice().reverse()
        .map((d, i) => norm(d, i, { isDeleted: true }))
        .filter(Boolean) : [];
    const ordered = ns.slice().sort((a, b) => (a.pinned === b.pinned ? a.idx - b.idx : (a.pinned ? -1 : 1)));
    const folders = uniq(ns.map(n => n.folder).filter(Boolean)).slice(0, 12);
    const tags = uniq(ns.flatMap(n => n.tags)).slice(0, 12);
    const photos = ctx.interactive ? visiblePhotosFor(ctx, owner.id, isNeverFor) : [];

    const cardHtml = n => {
        const doneN = n.checklist.filter(c => c.done).length;
        const preview = n.lockedOut ? '🔒 Locked note' : (n.body ? String(n.body).slice(0, 90) : (n.checklist.length ? `☑ ${doneN}/${n.checklist.length} items` : ''));
        return `<div class="qn-card" data-fitem data-note-card="${esc(n.id)}" data-tag="${esc(n.tags.join(','))}" data-tags="${esc(n.tags.join(','))}" data-folder="${esc(n.folder)}"${n.tint ? ` data-tint="${esc(n.tint)}"` : ''} data-go="${esc(A)}-${n.idx}">
          <b>${n.pinned ? '📌 ' : ''}${n.locked ? '🔒 ' : ''}${esc(n.title)}</b>
          <div class="qn-cprev">${esc(preview)}</div>
          ${(n.folder || n.tags.length || n.stamp) ? `<small class="qn-cmeta">${esc([n.folder && `📁 ${n.folder}`, ...n.tags.slice(0, 2).map(t => `#${t}`), n.stamp].filter(Boolean).join(' · '))}</small>` : ''}
        </div>`;
    };

    const showCluesBtn = !!(ctx.interactive || countVisibleClues(ctx.clues, env.hasSpoiler) > 0) && !cluesLocked;
    const heroActs = [
        showCluesBtn ? '<button type="button" class="qx-mini-btn" data-go="phxclues">📁 Clues</button>' : '',
        canEdit ? `<button type="button" class="qa-btn is-ghost" data-act="newnote" data-app="${esc(A)}">＋ ${esc(T('notes', 'newNote', 'New note'))}</button>` : '',
    ].filter(Boolean).join('');
    const body = `<div class="qa">
      <div class="qa-hero qx-hero-row"><div><h2>${esc(app.label)}</h2><small>${ns.length} notes</small></div>${heroActs ? `<div class="qx-hero-acts">${heroActs}</div>` : ''}</div>
      <div class="qa-tabs"><span class="qa-tab is-on" data-tab="${esc(A)}-all">Notes</span>${showDel ? `<span class="qa-tab" data-tab="${esc(A)}-del">Recently Deleted${deleted.length ? ` · ${deleted.length}` : ''}</span>` : ''}</div>
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-all">
        ${ns.length > 2 ? search('Search notes') : ''}
        ${(folders.length || tags.length) ? `<div class="qn-facets">${folders.length ? `<select class="qx-in qx-in-sm" data-facet="folder" aria-label="Filter by folder"><option value="">All folders</option>${folders.map(f => `<option value="${esc(f)}">${esc(f)}</option>`).join('')}</select>` : ''}${tags.length ? `<select class="qx-in qx-in-sm" data-facet="tags" aria-label="Filter by tag"><option value="">All tags</option>${tags.map(t => `<option value="${esc(t)}">#${esc(t)}</option>`).join('')}</select>` : ''}</div>` : ''}
        <div class="qn-grid">${ordered.map(cardHtml).join('') || hint(esc(T('notes', 'empty', 'No notes.')))}</div>
      </div>
      ${showDel ? `<div class="qa-tabpane" data-pane="${esc(A)}-del">
        <div class="qa-list">${deleted.length ? deleted.map(d => {
            const lockAttr = d.locked ? ' data-locked="1"' : '';
            if (snoop) {
                if (d.lockedOut) {
                    const sActs = (canUnlock && d.hasPin)
                        ? `<div class="qx-form qn-del-lock" data-note-lockbox><input class="qx-in qx-in-sm" type="password" autocomplete="off" maxlength="32" data-note-pin-input placeholder="Enter PIN" aria-label="Note PIN"><div class="qn-err" data-note-err></div><div class="qx-btnrow"><button type="button" class="qx-mini-btn" data-act="note-unlock" data-app="${esc(A)}" data-id="${esc(d.id)}" data-locked="1">Unlock</button></div></div>`
                        : `<div class="qn-err" data-note-err>${!canUnlock ? 'This note is locked.' : 'No PIN set — unlock in Studio'}</div>`;
                    return `<div class="qa-item qn-delrow" data-note-wrap data-app="${esc(A)}" data-note-id="${esc(d.id)}"${lockAttr}><div class="qa-main"><div class="qa-title">🔒 ${esc(d.title)}</div><div class="qa-snip">Locked note</div><div class="qn-unlocked" data-note-unlocked hidden></div></div>${sActs}</div>`;
                }
                const dImgSrc = d.img ? safeImgSrc(photoUrl(d.img, owner.id)) : '';
                const dImgHtml = dImgSrc ? `<div class="qn-photo"><img src="${esc(dImgSrc)}" alt="${esc(d.title)}" data-fallback-hide="1" data-act="view" data-src="${esc(dImgSrc)}" data-photo-id="${esc(d.img)}" data-cap="${esc(d.title)}"></div>` : '';
                const dChkHtml = d.checklist.length ? `<div class="qn-checks">${d.checklist.map(ci => `<div class="qn-chk${ci.done ? ' is-done' : ''}"><span class="qx-icbtn" aria-hidden="true">${ci.done ? '☑' : '☐'}</span><span>${esc(ci.text)}</span></div>`).join('')}</div>` : '';
                const discText = `Deleted note "${d.title}": ${String(d.body || '').replace(/\s+/g, ' ').trim()}`.slice(0, 200);
                const discBtn = (ctx.interactive && !isLocked) ? `<div class="qx-btnrow"><button type="button" class="qx-mini-btn" data-act="snoop-discover-open" data-kind="note" data-ref-id="${esc(d.id)}" data-about="${esc(owner.id)}" data-text="${esc(discText)}">📝 Record discovery</button></div>` : '';
                return `<div class="qa-item qn-delrow" data-app="${esc(A)}" data-note-id="${esc(d.id)}"${lockAttr}><div class="qa-main"><div class="qa-title">${d.locked ? '🔒 ' : ''}${esc(d.title)}</div><div class="qa-body">${esc(String(d.body || ''))}</div>${dImgHtml}${dChkHtml}${discBtn}</div></div>`;
            }
            const acts = !canEdit ? '' : (d.locked
                ? (!canUnlock ? '' : (d.hasPin
                    ? `<div class="qx-form qn-del-lock"><input class="qx-in qx-in-sm" type="password" autocomplete="off" maxlength="32" data-note-pin-input placeholder="Enter PIN" aria-label="Note PIN"><div class="qn-err" data-note-err></div><div class="qx-btnrow"><button type="button" class="qx-mini-btn" data-act="note-restore" data-app="${esc(A)}" data-id="${esc(d.id)}" data-locked="1">Restore</button><button type="button" class="qx-mini-btn is-danger" data-act="note-purge" data-app="${esc(A)}" data-id="${esc(d.id)}" data-locked="1">Delete forever</button></div></div>`
                    : '<div class="qn-err" data-note-err>This locked note has no PIN set and cannot be unlocked here.</div>'))
                : `<div class="qx-btnrow"><button type="button" class="qx-mini-btn" data-act="note-restore" data-app="${esc(A)}" data-id="${esc(d.id)}">Restore</button><button type="button" class="qx-mini-btn is-danger" data-act="note-purge" data-app="${esc(A)}" data-id="${esc(d.id)}">Delete forever</button></div>`);
            return `<div class="qa-item qn-delrow" data-app="${esc(A)}" data-note-id="${esc(d.id)}"${lockAttr}><div class="qa-main"><div class="qa-title">${d.locked ? '🔒 ' : ''}${esc(d.title)}</div><div class="qa-snip">${esc(d.locked ? 'Locked note' : String(d.body || '').slice(0, 80))}</div></div>${acts}</div>`;
        }).join('') : hint('Recently Deleted is empty.')}</div>
      </div>` : ''}
    </div>`;

    const extra = ns.map(n => {
        if (n.lockedOut) {
            const lockMsg = (snooping && !snoop)
                ? 'Locked notes are unavailable while snooping.'
                : (!canUnlock
                    ? 'This note is locked.'
                    : (n.hasPin ? 'This note is locked. Enter PIN to view.' : (snoop ? 'No PIN set — unlock in Studio' : 'This locked note has no PIN set and cannot be unlocked here.')));
            const lockControls = (canUnlock && n.hasPin)
                ? `<input class="qx-in" type="password" autocomplete="off" maxlength="32" data-note-pin-input placeholder="Enter PIN" aria-label="Note PIN"><div class="qn-err" data-note-err></div><div class="qx-btnrow"><button type="button" class="qa-btn" data-act="note-unlock" data-app="${esc(A)}" data-id="${esc(n.id)}" data-locked="1">Unlock</button>${snoop ? '' : `<button type="button" class="qa-btn is-ghost is-danger" data-act="note-delete" data-app="${esc(A)}" data-id="${esc(n.id)}" data-locked="1">Delete</button>`}</div>`
                : (canUnlock ? '<div class="qn-err" data-note-err></div>' : '');
            return detailScreen(`${A}-${n.idx}`, n.title, `<div class="qn-wrap" data-note-wrap data-app="${esc(A)}" data-note-id="${esc(n.id)}" data-locked="1"${n.tint ? ` data-tint="${esc(n.tint)}"` : ''}>
              <div class="qn-lockbox" data-note-lockbox>
                <div class="qt-lock">🔒</div>
                <b>${esc(n.title)}</b>
                <small>${esc(lockMsg)}</small>
                ${lockControls}
              </div>
              <div class="qn-unlocked" data-note-unlocked hidden></div>
            </div>`);
        }
        const imgSrc = n.img ? safeImgSrc(photoUrl(n.img, owner.id)) : '';
        const sBase = { app: A, appLabel: app.label, kind: 'notes', id: n.id, title: n.title, body: n.body, source: app.label, img: n.img };
        const nLockAttr = n.locked ? ' data-locked="1"' : '';
        return detailScreen(`${A}-${n.idx}`, n.title, `<div class="qn-wrap" data-note-wrap data-app="${esc(A)}" data-note-id="${esc(n.id)}" data-note-key="${esc(n.key)}"${nLockAttr}${n.tint ? ` data-tint="${esc(n.tint)}"` : ''}>
          ${n.stamp ? `<div class="qa-sub qn-stamp">${esc(n.stamp)}</div>` : ''}
          <input class="qx-in qn-title-in" type="text" maxlength="120" data-note-title value="${esc(n.title)}"${canEdit ? '' : ' readonly'} placeholder="Note title">
          <textarea class="qn-edit" rows="8" maxlength="8000" data-note="${esc(A)}" data-id="${esc(n.id)}" data-key="${esc(n.key)}" data-title="${esc(n.title)}"${canEdit ? '' : ' readonly'} placeholder="Write a note…">${esc(n.body)}</textarea>
          ${imgSrc ? `<div class="qn-photo"><img src="${esc(imgSrc)}" alt="${esc(n.title)}" data-fallback-hide="1" data-act="view" data-src="${esc(imgSrc)}" data-photo-id="${esc(n.img)}" data-cap="${esc(n.title)}"></div>` : ''}${n.img && typeof env.missPic === 'function' ? env.missPic(n.img, owner.id) : ''}
          <div class="qn-checks" data-note-checks>
            ${n.checklist.map(ci => `<div class="qn-chk${ci.done ? ' is-done' : ''}" data-chk-id="${esc(ci.id)}">${canEdit ? `<button type="button" class="qx-icbtn" data-act="note-chk-toggle" data-check-id="${esc(ci.id)}" data-done="${ci.done ? 1 : 0}" aria-label="Toggle checklist item" aria-pressed="${ci.done ? 'true' : 'false'}">${ci.done ? '☑' : '☐'}</button>` : `<span class="qx-icbtn" aria-hidden="true">${ci.done ? '☑' : '☐'}</span>`}<span data-chk-text>${esc(ci.text)}</span>${canEdit ? `<button type="button" class="qx-icbtn" data-act="note-chk-del" data-check-id="${esc(ci.id)}" aria-label="Remove item">×</button>` : ''}</div>`).join('')}
            ${canEdit ? '<div class="qx-row-inline"><input class="qx-in" type="text" maxlength="160" data-chk-new placeholder="＋ Add checklist item…"><button type="button" class="qx-mini-btn" data-act="note-chk-add">Add</button></div>' : ''}
          </div>
          ${canEdit ? `<div class="qn-meta-form">
            <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="40" data-note-folder value="${esc(n.folder)}" placeholder="Folder"><input class="qx-in" type="text" maxlength="160" data-note-tags value="${esc(n.tags.join(', '))}" placeholder="Tags (comma-separated)"></div>
            ${photos.length || n.img ? `<select class="qx-in" data-note-img>${photoOptionsHtml(photos, n.img)}</select>` : ''}
            <div class="qn-tints" data-note-tint="${esc(n.tint)}">${NOTE_TINTS.map(t => `<button type="button" class="qn-tdot${n.tint === t ? ' is-on' : ''}" data-tint="${esc(t)}" data-act="note-tint" aria-label="${esc(t || 'default')} tint"></button>`).join('')}</div>
            ${!snooping ? `<div class="qn-pinbox"><input class="qx-in" type="password" autocomplete="off" maxlength="32" data-note-setpin placeholder="${n.hasPin ? 'New PIN (optional)' : 'Set PIN to lock'}" aria-label="Note PIN"><button type="button" class="qx-mini-btn" data-act="note-lock">🔒 Lock</button>${n.locked ? '<button type="button" class="qx-mini-btn" data-act="note-unlock-clear">Remove lock</button>' : ''}</div>` : ''}
            <div class="qn-err" data-note-err></div>
            <div class="qx-btnrow">
              <button type="button" class="qa-btn" data-act="note-save">Save</button>
              <button type="button" class="qa-btn is-ghost" data-act="note-pin" data-pinned="${n.pinned ? 1 : 0}"${nLockAttr} aria-pressed="${n.pinned ? 'true' : 'false'}">${n.pinned ? '📌 Unpin' : '📌 Pin'}</button>
              <button type="button" class="qa-btn is-ghost" ${shareAttrs(sBase)}>↗ Share</button>
              ${hasArcs ? `<button type="button" class="qa-btn is-ghost" ${shareAttrs({ ...sBase, target: 'clue' })}>📌 Pin as Clue</button>` : ''}
              <button type="button" class="qa-btn is-ghost is-danger" data-act="note-delete" data-app="${esc(A)}" data-id="${esc(n.id)}"${nLockAttr}>Delete</button>
            </div>
          </div>` : ((snoop && ctx.interactive) ? `<div class="qx-btnrow"><button type="button" class="qa-btn is-ghost" data-act="snoop-discover-open" data-kind="note" data-ref-id="${esc(n.id)}" data-about="${esc(owner.id)}" data-text="${esc(`Note "${n.title}": ${String(n.body || '').replace(/\s+/g, ' ').trim()}`.slice(0, 200))}">📝 Record discovery</button><button type="button" class="qa-btn is-ghost" ${shareAttrs(sBase)}>↗ Share</button></div>` : '')}
        </div>`);
    }).join('');
    return wrap(body, extra);
}

/* ------------------------------------------------------------------ Calendar (qcal-*) */

const CAL_ICO = Object.freeze({
    holiday: '🎉', sports: '🏟️', school: '🎓', work: '💼', shift: '🕒',
    local: '📍', culture: '🎭', deadline: '⏰', booking: '📌', birthday: '🎂', personal: '📅',
});
const CAL_LAYERS = Object.freeze([
    ['world', 'World'], ['personal', 'Personal'], ['apps', 'Apps'],
    ['jobs', 'Jobs'], ['work', 'Work'], ['birthdays', 'Birthdays'],
]);

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function makeUtcDate(y, mIdx, d) {
    const dt = new Date(0);
    dt.setUTCFullYear(y, mIdx, d);
    dt.setUTCHours(0, 0, 0, 0);
    return dt;
}
function validIsoDate(v) {
    if (typeof v !== 'string') return '';
    const s = v.trim();
    const m = ISO_DATE_RE.exec(s);
    if (!m) return '';
    const y = parseInt(m[1], 10), mo = parseInt(m[2], 10), dd = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || dd < 1 || dd > 31) return '';
    const dt = makeUtcDate(y, mo - 1, dd);
    if (Number.isNaN(dt.getTime()) || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== dd) return '';
    return s;
}

export function renderCalendarApp(env) {
    const { app, th, ctx, story, owner, theme, items, fresh, wrap, hint, T, asObj, dateLabel } = env;
    const A = app.id;
    const ck = isPlain(story && story.clock) ? story.clock : {};
    const today = validIsoDate(ck.date);
    const todayDay = Math.max(0, Math.trunc(finiteNum(ck.day) || 0));
    const era = (theme && typeof theme.era === 'string') ? theme.era.trim() : '';
    const wxModel = isPlain(ctx.weatherModel) ? ctx.weatherModel : (isPlain(story && story.weather) ? story.weather : {});
    const wxCustom = Array.isArray(wxModel.customConditions) ? wxModel.customConditions : [];
    const wxCat = isPlain(wxModel.conditions) ? wxModel.conditions : null;
    const wxByDate = Object.create(null);
    const wxRows = [
        ...(Array.isArray(wxModel.week) ? wxModel.week : []),
        ...(Array.isArray(wxModel.next) ? wxModel.next : []),
    ];
    for (const r of wxRows) {
        if (!isPlain(r) || !r.cond) continue;
        const dIso = validIsoDate(r.date);
        if (!dIso) continue;
        const ckKey = String(r.cond);
        const catIc = (wxCat && hasOwn(wxCat, ckKey) && isPlain(wxCat[ckKey]) && wxCat[ckKey].icon) || '';
        wxByDate[dIso] = r.icon || catIc || condMeta(ckKey, { custom: wxCustom }).icon || '';
    }

    const ownerSlug = slugId(owner.id);
    const calItemOk = (it, { allowGuest = false } = {}) => {
        if (isHiddenItem(it, { checkLocked: true, checkDeleted: true })) return false;
        if (it.owner && slugId(it.owner) !== ownerSlug) {
            if (!allowGuest || !Array.isArray(it.with) || !it.with.some(w => slugId(w) === ownerSlug)) return false;
        }
        return true;
    };
    const safeItems = Array.isArray(items) ? items : [];
    // Track freshness from original recency / _seq BEFORE sorting.
    const freshIds = new Set();
    const freshFeed = [];
    for (const it of safeItems.slice(0, Math.max(0, fresh || 0))) {
        if (!isValidFeedRaw(it)) continue;
        if (isPlain(it) && !calItemOk(it)) continue;
        const rawId = isPlain(it) ? stableItemId('cal', it) : '';
        const o = asObj(it, ['title', 'body']);
        const id = rawId || stableItemId('cal', o);
        freshIds.add(id);
        freshFeed.push({ id, o });
    }
    const badge = (ctx.badges && hasOwn(ctx.badges, A) && isPlain(ctx.badges[A])) ? ctx.badges[A] : null;
    const seenSeq = (badge && Number.isFinite(badge.total) && Number.isFinite(badge.unread) && badge.unread > 0)
        ? Math.max(0, badge.total - badge.unread) : null;

    const bookingDate = b => {
        const direct = validIsoDate(b.date);
        if (direct) return direct;
        const bd = finiteNum(b.day) || 0;
        if (bd && today && todayDay) {
            const tm = ISO_DATE_RE.exec(today);
            if (tm) {
                const dt = makeUtcDate(+tm[1], +tm[2] - 1, +tm[3] + (Math.trunc(bd) - todayDay));
                if (!Number.isNaN(dt.getTime()) && dt.getUTCFullYear() >= 0 && dt.getUTCFullYear() <= 9999) {
                    return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
                }
            }
        }
        return '';
    };

    let rawEvs = [];
    if (Array.isArray(ctx.calendarItems) && (ctx.calendarItems.length || ctx.interactions)) {
        rawEvs = ctx.calendarItems.filter(e => isPlain(e) && calItemOk(e, { allowGuest: true })).map(e => {
            const id = String(e.id || stableItemId('cal', e));
            const isNew = freshIds.has(id) || !!(seenSeq != null && Number.isFinite(e._seq) && e._seq > seenSeq);
            const dIso = bookingDate(e);
            return {
                ...safeCopy(e),
                id,
                date: dIso,
                _day: finiteNum(e.day) || 0,
                layer: e.layer || 'world',
                weatherIcon: e.weatherIcon || (isPlain(e.weather) && e.weather.icon) || (dIso && hasOwn(wxByDate, dIso) ? wxByDate[dIso] : ''),
                _isNew: isNew,
            };
        });
        const seen = new Set(rawEvs.map(e => e.id));
        for (const { id, o: f } of freshFeed) {
            const dIso = bookingDate(f);
            if (!seen.has(id) && (dIso || f.title)) {
                seen.add(id);
                rawEvs.push({ ...safeCopy(f), id, date: dIso, layer: 'world', _day: finiteNum(f.day) || 0, _isNew: true, weatherIcon: dIso && hasOwn(wxByDate, dIso) ? wxByDate[dIso] : '' });
            }
        }
    } else {
        const bookings = (Array.isArray(story && story.appSchedule) ? story.appSchedule : [])
            .filter(b => isPlain(b) && b.owner === owner.id && b.status !== 'cancelled' && !isHiddenItem(b, { checkLocked: true, checkDeleted: true }))
            .map(b => ({
                id: String(b.id || stableItemId('cal', b)),
                date: bookingDate(b),
                _day: finiteNum(b.day) || 0,
                day: finiteNum(b.day),
                time: String(b.time || ''),
                where: String(b.where || ''),
                title: String(b.title || 'Booking'),
                body: String(b.details || b.body || (b.appId ? String(b.appId).replace(/^x-/, '') : '')),
                kind: String(b.kind || (b.appId === 'calendar' ? 'personal' : 'booking')),
                with: (Array.isArray(b.with) ? b.with : []).filter(w => typeof w === 'string' && w.trim()).map(w => w.trim()),
                remind: !!b.remind,
                layer: b.appId === 'calendar' ? 'personal' : (b.appId === 'jobs' ? 'jobs' : 'apps'),
                editable: b.appId === 'calendar',
                _isNew: false,
            }));
        rawEvs = [
            ...safeItems.map((it, origIdx) => {
                if (!isValidFeedRaw(it)) return null;
                if (isPlain(it) && !calItemOk(it)) return null;
                const rawId = isPlain(it) ? stableItemId('cal', it) : '';
                const o = asObj(it, ['title', 'body']);
                const id = rawId || stableItemId('cal', o);
                const dIso = bookingDate(o);
                const isNew = origIdx < fresh || !!(seenSeq != null && Number.isFinite(o._seq) && o._seq > seenSeq);
                return { ...safeCopy(o), id, date: dIso, layer: o.layer || 'world', _day: finiteNum(o.day) || 0, _isNew: isNew, weatherIcon: dIso && hasOwn(wxByDate, dIso) ? wxByDate[dIso] : '' };
            }).filter(Boolean),
            ...bookings,
        ];
    }

    const evs = rawEvs.filter(e => e && (e.date || e._day || e.title)).sort((a, b) => {
        const da = validIsoDate(a.date), db = validIsoDate(b.date);
        const ka = da || (a._day ? `9999-D${String(a._day).padStart(5, '0')}` : '9999-Z');
        const kb = db || (b._day ? `9999-D${String(b._day).padStart(5, '0')}` : '9999-Z');
        return ka.localeCompare(kb) || String(a.time || '').localeCompare(String(b.time || ''));
    });

    const lab = (d, dayNum = 0) => {
        const dIso = validIsoDate(d);
        if (!dIso) {
            if (dayNum > 0) return { wd: 'Day', dd: String(dayNum), mo: '', iso: false };
            return { wd: '', dd: 'TBD', mo: '', iso: false };
        }
        const m = ISO_DATE_RE.exec(dIso);
        const y = +m[1], mo = +m[2], dd = +m[3];
        const dt = makeUtcDate(y, mo - 1, dd);
        return { wd: weekdayLabel((dt.getUTCDay() + 6) % 7, theme), dd: String(dd), mo: monthLabel(mo - 1, theme, { short: true }), iso: true, y, m: mo - 1 };
    };
    const isPastEv = e => {
        const dIso = validIsoDate(e.date);
        return (dIso && today) ? dIso < today : !!(e._day && todayDay && e._day < todayDay);
    };
    const up = evs.filter(e => !isPastEv(e));
    const past = evs.filter(isPastEv).slice(-5);

    const row = (e, old) => {
        const dIso = validIsoDate(e.date);
        const L = lab(dIso, e._day);
        const ic = hasOwn(CAL_ICO, e.kind) ? CAL_ICO[e.kind] : '•';
        const sub = [e.time, e.where, e.body].filter(Boolean).join(' · ');
        const evWith = (Array.isArray(e.with) ? e.with : []).filter(w => typeof w === 'string' && w.trim()).map(w => w.trim());
        const editBtns = (ctx.interactive && e.editable)
            ? `<div class="qcal-eacts"><button type="button" class="qx-icbtn" data-act="cal-edit" data-ev="${safeJsonAttr({ id: e.id, title: e.title, date: dIso, day: e._day || '', time: e.time || '', where: e.where || '', details: e.body || '', kind: String(e.kind || 'personal'), with: evWith, remind: !!e.remind })}" title="Edit" aria-label="Edit event">✎</button><button type="button" class="qx-icbtn is-danger" data-act="cal-del" data-id="${esc(e.id)}" title="Delete" aria-label="Delete event">×</button></div>`
            : '';
        return `<div class="qcal-row${old ? ' is-past' : ''}${today && dIso === today ? ' is-today' : ''}" data-cal-layer="${esc(e.layer || 'world')}" data-cal-date="${esc(dIso)}"><div class="qcal-date">${L.wd ? `<small>${esc(L.wd)}</small>` : ''}<b>${esc(L.dd)}</b>${L.mo ? `<small>${esc(L.mo)}</small>` : ''}</div><div class="qcal-main"><b>${ic} ${esc(e.title || '')}${e.weatherIcon ? ` <span class="qcal-wx">${esc(e.weatherIcon)}</span>` : ''}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>${e._isNew && !old ? '<span class="qa-chip is-new">new</span>' : ''}${editBtns}</div>`;
    };

    const tl = lab(today, todayDay);
    const dateText = (typeof ck.dateText === 'string') ? ck.dateText.trim() : '';
    const thDay = Math.max(0, Math.trunc(finiteNum(th && th.day) || 0));
    const heroTitle = tl.iso
        ? `${tl.mo} ${tl.dd}`
        : (todayDay > 0 ? `Day ${todayDay}` : (dateText ? dateText : (thDay > 0 ? (dateLabel(thDay, true) || `Day ${thDay}`) : 'No date set')));
    const showEra = (era && !heroTitle.includes(era)) ? era : '';
    const heroSub = [tl.iso ? tl.wd : '', showEra].filter(Boolean).join(' · ');

    // Initial Month grid (Monday-first using themed weekday/month labels).
    const firstIso = evs.find(e => validIsoDate(e.date));
    const anchorIso = today || (firstIso && validIsoDate(firstIso.date)) || '2026-01-01';
    const ayRaw = parseInt(anchorIso.slice(0, 4), 10);
    const ay = Number.isFinite(ayRaw) ? Math.max(0, Math.min(9999, ayRaw)) : 2026;
    const am = Math.min(11, Math.max(0, (parseInt(anchorIso.slice(5, 7), 10) || 1) - 1));
    const wdNames = Array.from({ length: 7 }, (_, i) => weekdayLabel(i, theme));
    const moNames = Array.from({ length: 12 }, (_, i) => monthLabel(i, theme));
    const firstDt = makeUtcDate(ay, am, 1);
    const startOff = (firstDt.getUTCDay() + 6) % 7;
    const daysInMo = makeUtcDate(ay, am + 1, 0).getUTCDate();
    const evByDate = Object.create(null);
    for (const e of evs) {
        const dIso = validIsoDate(e.date);
        if (!dIso) continue;
        if (!evByDate[dIso]) evByDate[dIso] = [];
        evByDate[dIso].push({ title: e.title || '', layer: e.layer || 'world', time: e.time || '', kind: e.kind || '', wx: e.weatherIcon || '' });
    }
    const cells = [];
    for (let i = 0; i < startOff; i++) cells.push('<div class="qcal-cell is-pad"></div>');
    for (let d = 1; d <= daysInMo; d++) {
        const iso = `${String(ay).padStart(4, '0')}-${String(am + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const list = evByDate[iso] || [];
        const wx = hasOwn(wxByDate, iso) ? wxByDate[iso] : '';
        cells.push(`<button type="button" class="qcal-cell${iso === today ? ' is-today' : ''}${list.length ? ' has-ev' : ''}" data-act="cal-day" data-date="${esc(iso)}"><span>${d}</span>${wx ? `<em>${esc(wx)}</em>` : ''}${list.length ? `<i class="qcal-dots">${list.slice(0, 3).map(x => `<b data-cal-layer="${esc(x.layer)}"></b>`).join('')}</i>` : ''}</button>`);
    }
    const calMeta = { y: ay, m: am, today, era, weekdays: wdNames, months: moNames, events: evByDate, wx: wxByDate };
    const earlierTerm = T('calendar', 'earlier', 'Earlier');

    const body = `<div class="qa qcal" data-qcal data-cal-today="${esc(today)}">
      <div class="qcal-hero"><div>${heroSub ? `<small>${esc(heroSub)}</small>` : ''}<h2>${esc(heroTitle)}</h2></div><div class="qcal-hright"><small>${up.length} ${esc(T('calendar', 'upcoming', 'coming up'))}</small>${ctx.interactive ? `<div class="qx-hero-acts"><button type="button" class="qx-icbtn" data-act="refreshfeed" data-app="${esc(A)}" data-kind="calendar" data-busy-kind="refreshfeed" title="Refresh" aria-label="Refresh">↻</button><button type="button" class="qx-icbtn" data-act="cal-new" title="New event" aria-label="New event">＋</button></div>` : ''}</div></div>
      <div class="qa-tabs qcal-vtabs"><span class="qa-tab is-on" data-tab="${esc(A)}-agenda">Agenda</span><span class="qa-tab" data-tab="${esc(A)}-month">Month</span></div>
      <div class="qcal-layers">${CAL_LAYERS.map(([k, lbl]) => `<button type="button" class="qx-chip is-on" data-act="cal-layer" data-layer="${k}" aria-pressed="true">${lbl}</button>`).join('')}</div>
      ${ctx.interactive ? `<div class="qx-form qcal-form" data-cal-form data-cal-today="${esc(today)}" hidden>
        <div class="qx-row-between"><b data-cal-ftitle>New event</b><button type="button" class="qx-icbtn" data-act="cal-cancel" aria-label="Close">✕</button></div>
        <input type="hidden" data-calf="id" value="">
        <input type="hidden" data-calf="kind" value="">
        <input type="hidden" data-calf="with" value="">
        <input class="qx-in" type="text" maxlength="140" data-calf="title" placeholder="Event title">
        <div class="qx-row-inline"><input class="qx-in" type="text" maxlength="16" data-calf="date" value="${esc(today)}" placeholder="YYYY-MM-DD"><input class="qx-in qx-in-sm" type="number" min="1" data-calf="day" placeholder="Day #"><input class="qx-in qx-in-sm" type="text" maxlength="16" data-calf="time" placeholder="HH:MM"></div>
        <input class="qx-in" type="text" maxlength="100" data-calf="where" placeholder="Location (optional)">
        <textarea class="qx-in" rows="2" maxlength="600" data-calf="details" placeholder="Details (optional)"></textarea>
        <label class="qcal-rem"><input type="checkbox" data-calf="remind"> Add reminder (approve-mode event)</label>
        <button type="button" class="qa-btn" data-act="cal-save">Save event</button>
      </div>` : ''}
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-agenda">
        <div class="qa-list">${up.length ? up.map(e => row(e, false)).join('') : hint('Nothing on the calendar yet.')}
        ${past.length ? `<div class="qcal-sep"><div class="qc-sep">${esc(earlierTerm)}</div></div>${past.map(e => row(e, true)).join('')}` : ''}</div>
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-month" data-cal-month="${safeJsonAttr(calMeta)}">
        <div class="qcal-mhead"><button type="button" class="qx-icbtn" data-act="cal-step" data-dir="-1" aria-label="Previous month">‹</button><b data-cal-mlabel>${esc(moNames[am])} ${ay}${era ? ` · ${esc(era)}` : ''}</b><button type="button" class="qx-icbtn" data-act="cal-step" data-dir="1" aria-label="Next month">›</button></div>
        <div class="qcal-wds">${wdNames.map(w => `<span>${esc(String(w).slice(0, 3))}</span>`).join('')}</div>
        <div class="qcal-grid" data-cal-grid>${cells.join('')}</div>
        <div class="qcal-daylist" data-cal-daylist></div>
      </div>
    </div>`;
    return wrap(body);
}

/* ------------------------------------------------------------------ Weather (0-token) */

export function renderWeatherApp(env) {
    const { ctx, story, wrap } = env;
    const W = isPlain(ctx.weatherModel) ? ctx.weatherModel : (isPlain(story && story.weather) ? story.weather : {});
    const wk = (Array.isArray(W.week) ? W.week : []).filter(isPlain);
    const nextWk = (Array.isArray(W.next) ? W.next : []).filter(isPlain);
    const td = wk.find(d => d.today) || null;
    const cur = isPlain(W.current) ? W.current : null;
    const units = String(W.units || 'F').toUpperCase() === 'C' ? 'C' : 'F';
    const fmtT = f => {
        const n = finiteNum(f);
        return n == null ? '–' : (units === 'C' ? Math.round((n - 32) * 5 / 9) + '°' : Math.round(n) + '°');
    };
    const cond = (cur && cur.cond) || (td && td.cond) || '';
    if (!W.today || !cond) {
        return wrap(`<div class="qw qw-none" data-wx-root><div class="qw-hero"><div class="qw-big">🗓️</div><div class="qw-cond">No story date yet</div><small>Set when the story starts to see the weather and the week ahead.</small>${ctx.interactive ? '<button type="button" class="qw-btn" data-act="setaction" data-a="setstart">Set the start date</button>' : ''}</div></div>`);
    }
    const cat = isPlain(W.conditions) ? W.conditions : null;
    const customConds = Array.isArray(W.customConditions) ? W.customConditions : [];
    const metaOf = (k, night = false, row = null) => {
        if (row && row.icon && row.label) return { icon: row.icon, label: row.label };
        if (cat && hasOwn(cat, k) && isPlain(cat[k])) {
            const c = cat[k];
            return { icon: (night && c.nightIcon) || c.icon || '', label: (night && c.nightLabel) || c.label || k };
        }
        if (hasOwn(CONDS, k) || hasOwn(GENRE_CONDS, k)) {
            const m = condMeta(k, { night });
            return { icon: m.icon, label: m.label };
        }
        if (customConds.length && typeof k === 'string') {
            const m = condMeta(k, { custom: customConds, night });
            if (m && m.custom) return { icon: m.icon, label: m.label };
        }
        return { icon: (row && row.icon) || '·', label: (row && row.label) || String(k || '') };
    };
    const isNight = !!(W.isNight || (cur && cur.isNight));
    const curMeta = metaOf(cond, isNight, cur || td);
    const curTemp = finiteNum(td && td.now) ?? finiteNum(cur && cur.f) ?? finiteNum(td && td.hi);
    const hi = finiteNum(cur && cur.hi) ?? finiteNum(td && td.hi);
    const lo = finiteNum(cur && cur.lo) ?? finiteNum(td && td.lo);
    const pinned = ((cur && cur.src) || (td && td.src)) === 'user';
    const dd = String(W.today).slice(5).replace('-', '/');
    const areas = (Array.isArray(W.areas) ? W.areas : [])
        .filter(a => typeof a === 'string' || (typeof a === 'number' && Number.isFinite(a)))
        .map(a => String(a).trim()).filter(Boolean);
    const activeArea = String(W.area || W.location || '');
    const advisories = (Array.isArray(W.advisories) ? W.advisories : []).filter(isPlain);
    const hourly = (Array.isArray(W.hourly) ? W.hourly : []).filter(isPlain);
    const curMin = parseTimeMin(W.time);
    const curH = curMin != null ? Math.floor(curMin / 60) : -1;
    const wind = isPlain(W.wind) ? W.wind : (cur && isPlain(cur.wind) ? cur.wind : null);
    const fmtSpd = (v, unit) => { const n = finiteNum(v); return n != null ? `${Math.round(n)} ${unit}` : '—'; };
    const windMain = wind ? (units === 'C' ? fmtSpd(wind.kph, 'km/h') : fmtSpd(wind.mph, 'mph')) : '—';
    const windGust = wind ? (units === 'C' ? fmtSpd(wind.gustKph, 'km/h') : fmtSpd(wind.gustMph, 'mph')) : '—';
    const hum = finiteNum(W.humidity != null ? W.humidity : (cur ? cur.humidity : null));
    const feels = finiteNum(W.feelsLike != null ? W.feelsLike : (cur ? cur.feelsLikeF : null));
    const sun = isPlain(W.sun) ? W.sun : null;
    const moon = isPlain(W.moon) ? W.moon : null;
    const moonIll = moon ? finiteNum(moon.illumination) : null;
    let minF = Infinity, maxF = -Infinity;
    for (const h of hourly) {
        const hf = finiteNum(h.f);
        if (hf == null) continue;
        if (hf < minF) minF = hf;
        if (hf > maxF) maxF = hf;
    }
    if (!Number.isFinite(minF)) { minF = 0; maxF = 1; }
    const spanF = Math.max(1, maxF - minF);
    const safeCondCls = String(cond).replace(/[^a-z0-9_-]/gi, '');

    const body = `<div class="qw qw-${esc(safeCondCls)}${isNight ? ' is-night' : ''}" data-wx-root data-units="${esc(units)}">
      <div class="qw-fx"><i></i><i></i><i></i></div>
      <div class="qw-bar">
        ${(ctx.interactive && areas.length > 1) ? `<select class="qw-area" data-wx-area aria-label="Area">${areas.map(a => `<option value="${esc(a)}"${a.toLowerCase() === activeArea.toLowerCase() ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select>` : '<span></span>'}
        ${ctx.interactive ? `<div class="qw-units"><button type="button" class="${units === 'F' ? 'is-on' : ''}" data-act="wx-unit" data-unit="F" aria-pressed="${units === 'F' ? 'true' : 'false'}">°F</button><button type="button" class="${units === 'C' ? 'is-on' : ''}" data-act="wx-unit" data-unit="C" aria-pressed="${units === 'C' ? 'true' : 'false'}">°C</button></div>` : `<div class="qw-units"><span class="is-on">°${esc(units)}</span></div>`}
      </div>
      <div class="qw-hero">
        <div class="qw-place" data-wx-place>${esc(W.location || 'Current location')}</div>
        ${pinned ? '<span class="qw-pin" title="Pinned in Studio">📌 Pinned</span>' : ''}
        <div class="qw-temp" data-wx-temp>${fmtT(curTemp)}</div>
        <div class="qw-cond" data-wx-cond>${esc(curMeta.icon)} ${esc(curMeta.label)}</div>
        <div class="qw-hilo" data-wx-hilo>H ${fmtT(hi)} · L ${fmtT(lo)}${feels != null ? ` · Feels ${fmtT(feels)}` : ''}</div>
        <div class="qw-date">${esc((td && td.day) || '')}${dd ? ` · ${esc(dd)}` : ''}${W.time ? ' · ' + esc(W.time) : ''}</div>
        ${(cur && cur.note) ? `<div class="qw-note">${esc(cur.note)}</div>` : ''}
      </div>
      ${advisories.length ? `<div class="qw-advs">${advisories.map(a => `<div class="qw-advisory is-${esc(String(a.severity || 'advisory').replace(/[^a-z-]/gi, ''))}"><b>⚠ ${esc(a.title || 'Advisory')}</b><span>${esc(a.text || '')}</span></div>`).join('')}</div>` : ''}
      ${hourly.length ? `<div class="qw-week glass"><div class="qw-wtitle">Hourly</div><div class="qw-hourly">${hourly.map(h => { const hf = finiteNum(h.f); const pct = hf != null ? Math.max(10, Math.min(100, Math.round(18 + ((hf - minF) / spanF) * 70))) : 18; const pp = finiteNum(h.precipPct); return `<div class="qw-hr${h.hour === curH ? ' is-now' : ''}"><small>${esc(h.hour === curH ? 'Now' : h.time)}</small><span>${esc(h.icon || '')}</span><div class="qw-hbar"><i style="height:${pct}%"></i></div><b>${fmtT(hf)}</b>${pp != null && pp > 0 ? `<em>${Math.round(pp)}%</em>` : ''}</div>`; }).join('')}</div></div>` : ''}
      ${(feels != null || wind || hum != null || sun || moon) ? `<div class="qw-metrics">
        ${feels != null ? `<div class="qw-mcard glass"><small>Feels like</small><b>${fmtT(feels)}</b></div>` : ''}
        ${wind ? `<div class="qw-mcard glass"><small>Wind</small><b>${esc(windMain)}${wind.dir ? ` ${esc(wind.dir)}` : ''}</b><span>Gusts ${esc(windGust)}</span></div>` : ''}
        ${hum != null ? `<div class="qw-mcard glass"><small>Humidity</small><b>${Math.round(hum)}%</b></div>` : ''}
        ${sun ? `<div class="qw-mcard glass"><small>Sun</small><b>↑ ${esc(sun.sunrise)}</b><span>↓ ${esc(sun.sunset)}</span></div>` : ''}
        ${moon ? `<div class="qw-mcard glass"><small>Moon</small><b>${esc(moon.icon)} ${esc(moon.label)}</b><span>${moonIll != null ? `${Math.round(moonIll)}% lit` : '—'}</span></div>` : ''}
      </div>` : ''}
      ${[['This week', wk], ['Next week', nextWk]].filter(([, l]) => l.length && l.some(d => d.cond)).map(([title, list]) => `<div class="qw-week glass"><div class="qw-wtitle">${title}</div>${list.map(d => { const dm = metaOf(d.cond, d.today && isNight, d); return `<div class="qw-day${d.today ? ' is-today' : ''}${d.past ? ' is-past' : ''}"><b>${esc(d.today ? 'Today' : String(d.day || '').slice(0, 3))}</b><span class="qw-ic">${esc(dm.icon || '·')}</span><small>${esc(dm.label)}${d.src === 'user' ? ' 📌' : ''}</small><span class="qw-t"><b>${fmtT(d.hi)}</b> ${fmtT(d.lo)}</span></div>`; }).join('')}</div>`).join('')}
      ${(W.climate || pinned) ? `<div class="qw-foot">${esc([W.climate && `${W.climate} climate`, pinned && 'Pinned day (edit in Studio)'].filter(Boolean).join(' · '))}</div>` : ''}
    </div>`;
    return wrap(body);
}

/* ------------------------------------------------------------------ Photos (gallery) */

const TAG_ICON = Object.freeze({
    Taken: '📷', Received: '📥', Posted: '🌐', Saved: '🗂', 'Shared with them': '🤝',
});

function safeExifOf(p) {
    const ex = isPlain(p && p.exif) ? p.exif : {};
    return {
        stamp: String(ex.stamp || p.stamp || ''),
        day: ex.day != null ? ex.day : (p.day != null ? p.day : null),
        date: String(ex.date || p.date || ''),
        location: String(ex.location || ''),
        kind: String(ex.kind || ''),
        mode: String(ex.mode || ''),
        facing: String(ex.facing || ''),
        by: String(ex.by || p.by || ''),
        share: String(ex.share || ''),
        tags: Array.isArray(ex.tags) ? ex.tags.map(String).slice(0, 12) : [],
    };
}

export function renderGalleryApp(env) {
    const { app, ctx, owner, device, isLocked = false, socials, items, wrap, hint, T, asObj, imgStyle, photoUrls, isNeverFor, hasSpoiler } = env;
    const A = app.id;
    const gLib = T('gallery', 'library', 'Library'), gAlb = T('gallery', 'albums', 'Albums'), gEmp = T('gallery', 'empty', 'No photos yet.');
    const snoop = (isPlain(env.snoop) && env.snoop.active === true)
        ? env.snoop
        : ((isPlain(ctx.snoop) && ctx.snoop.active === true) ? ctx.snoop : null);
    const snooping = ctx.snooping === true || !!snoop;
    const pSets = photoStateSets(ctx);
    const albSets = photoStateSets(ctx, { includeAlbums: true });
    const { favSet, hidSet, delSet } = albSets;
    const anyIn = (p, set) => photoKeysOf(p).some(k => set.has(k));
    const safeItems = Array.isArray(items) ? items : [];

    let auto = !!ctx.openPhoto;
    const cellData = p => {
        const pid = String(p.id || p.img || '');
        const pImg = String(p.img || pid);
        const by = p.by || owner.id;
        const urls = (pImg && !isPhotoNeverFor(p, owner.id, isNeverFor)) ? photoUrls(pImg, by).map(u => safeImgSrc(u)).filter(Boolean) : [];
        const rawCap = String(p.caption || '');
        const whereTxt = Array.isArray(p.where)
            ? p.where.filter(Boolean).map(String).join(', ')
            : (typeof p.where === 'string' ? p.where.trim() : '');
        const cap = [rawCap, p.tag, whereTxt ? 'in ' + whereTxt : '', p.stamp].filter(Boolean).join(' · ');
        const fav = !!(p.favorite || anyIn(p, favSet));
        return {
            id: pid, img: pImg, key: String(p.key || ''), src: urls[0] || '', fb: urls[1] || '',
            cap, rawCap, fav,
            hidden: !!(p.hidden || p.userHidden || p.locked || anyIn(p, hidSet)),
            deleted: !!(p.deleted === true || p.deletedAt != null || p.status === 'deleted' || anyIn(p, delSet)),
            tag: String(p.tag || ''), by, exif: safeExifOf(p),
        };
    };
    const cellHtml = (p, i, { allowAuto = false, showDelBtns = false, canMut = true } = {}) => {
        const d = cellData(p);
        const autoAttr = (allowAuto && auto && (d.img === ctx.openPhoto || d.id === ctx.openPhoto)) ? (auto = false, 'data-autoview="1" ') : '';
        const mutAttr = (canMut && !snoop && (d.id || d.img)) ? ' data-photo-mut="1"' : '';
        const tagIc = hasOwn(TAG_ICON, d.tag) ? TAG_ICON[d.tag] : '';
        const delBar = (showDelBtns && ctx.interactive && !snooping)
            ? `<div class="qg-delbar"><button type="button" data-act="photo-op" data-op="restore" data-id="${esc(d.id)}" title="Restore" aria-label="Restore">↩</button><button type="button" data-act="photo-op" data-op="purge" data-id="${esc(d.id)}" title="Delete forever" aria-label="Delete forever">✕</button></div>`
            : '';
        return `<div class="qg-cell" ${autoAttr}style="${imgStyle(d.img, (d.rawCap || '') + i, d.by)}" data-act="view"${mutAttr} data-src="${esc(d.src)}" data-fb="${esc(d.fb)}" data-photo-id="${esc(d.id)}" data-photo-key="${esc(d.key)}" data-photo-img="${esc(d.img)}" data-cap="${esc(d.cap)}" data-raw-cap="${esc(d.rawCap)}" data-fav="${d.fav ? 1 : 0}" data-hidden="${d.hidden ? 1 : 0}" data-deleted="${d.deleted ? 1 : 0}" data-exif="${safeJsonAttr(d.exif)}">${d.img ? '' : esc(d.rawCap)}${d.fav ? '<span class="qg-fav">♥</span>' : ''}<span class="qg-tag" title="${esc(d.tag)}">${tagIc}</span>${delBar}</div>`;
    };

    const isRawGalleryOk = (it, sets) => {
        if (!isValidFeedRaw(it)) return false;
        if (isPlain(it)) return isPhotoVisible(it, owner.id, isNeverFor, sets);
        const first = Array.isArray(it) ? it[0] : it;
        if (typeof first === 'string' && first.trim()) return isPhotoVisible({ img: first.trim() }, owner.id, isNeverFor, sets);
        return true;
    };

    if (!Array.isArray(ctx.photoRoll) && !isPlain(ctx.photoAlbums)) {
        const seen = new Set();
        const legacyRaw = [
            ...(Array.isArray(socials) ? socials : []).filter(t => typeof t === 'string' && t.trim()).map(t => ({ p: { img: t, caption: String(t).replace(/[-_]+/g, ' ') }, canMut: false })),
            ...safeItems.filter(it => isRawGalleryOk(it, pSets)).map(it => ({ p: asObj(it, ['img', 'caption']), canMut: true })),
        ];
        const pics = legacyRaw.filter(({ p }) => {
            if (!isPhotoVisible(p, owner.id, isNeverFor, pSets)) return false;
            const ks = photoKeysOf(p);
            const fbKey = String(p.caption || '').trim().toLowerCase();
            const keys = ks.length ? ks : (fbKey ? [`cap:${fbKey}`] : []);
            if (!keys.length || keys.some(k => seen.has(k))) return false;
            for (const k of keys) seen.add(k);
            return true;
        });
        return wrap(`<div class="qa"><div class="qa-hero"><h2>${esc(app.label)}</h2><small>Recents · ${pics.length}</small></div><div class="qg-grid">${pics.map((x, i) => cellHtml(x.p, i, { canMut: x.canMut })).join('') || hint(esc(gEmp))}</div></div>`);
    }

    const pa = isPlain(ctx.photoAlbums) ? ctx.photoAlbums : null;
    const canShowHidden = !!(ctx.interactive && !isLocked && (!snooping || !!snoop));
    const hiddenUnlocked = !!(canShowHidden && (snoop ? snoop.unlockedHidden === true : !!(pa && pa.hiddenUnlocked === true)));
    const allowDel = !snooping || !!(snoop && snoop.allowDeleted === true && !isLocked);
    const rawHiddenList = (pa && Array.isArray(pa.hidden) ? pa.hidden : [])
        .filter(p => isPhotoVisible(p, owner.id, isNeverFor, albSets, { allowHidden: true, allowDeleted: false }));
    const deletedList = !allowDel ? [] : (pa && Array.isArray(pa.deleted) ? pa.deleted : [])
        .filter(p => isPhotoVisible(p, owner.id, isNeverFor, albSets, { allowHidden: hiddenUnlocked, allowDeleted: true }));
    const okAlbPhoto = p => isPhotoVisible(p, owner.id, isNeverFor, albSets);
    const seen = new Set();
    for (const k of hidSet) seen.add(k);
    for (const k of delSet) seen.add(k);
    const roll = [];
    const addVis = p => {
        if (!okAlbPhoto(p)) return;
        const ks = photoKeysOf(p);
        if (ks.length && ks.some(k => seen.has(k))) return;
        for (const k of ks) seen.add(k);
        roll.push(p);
    };
    for (const p of (Array.isArray(ctx.photoRoll) ? ctx.photoRoll : (pa && Array.isArray(pa.all) ? pa.all : []))) addVis(p);
    for (const it of safeItems) {
        if (!isRawGalleryOk(it, albSets)) continue;
        addVis({ tag: 'Saved', where: [], ...safeCopy(asObj(it, ['img', 'caption'])) });
    }

    const groups = [];
    for (const p of roll) {
        const k = p.stamp || (p.tag === 'Saved' ? 'Saved' : 'Earlier');
        let g = groups.find(x => x.k === k);
        if (!g) groups.push(g = { k, list: [] });
        g.list.push(p);
    }
    const sharedList = (pa && Array.isArray(pa.sharedWithThem)) ? pa.sharedWithThem.filter(okAlbPhoto) : roll.filter(p => p.tag === 'Shared with them' || p.shared);
    const favList = (pa && Array.isArray(pa.favorites)) ? pa.favorites.filter(okAlbPhoto) : roll.filter(p => p.favorite || anyIn(p, favSet));
    const peopleAlbs = (pa && Array.isArray(pa.people) ? pa.people : []).filter(g => isPlain(g) && g.id && !isHiddenItem(g));
    const eventAlbs = (pa && Array.isArray(pa.events) ? pa.events : []).filter(g => isPlain(g) && g.id && !isHiddenItem(g));

    const stdAlbums = [
        { key: 'all', icon: '🖼️', label: 'All', list: roll },
        { key: 'shared', icon: '🤝', label: 'Shared with them', list: sharedList },
        { key: 'favorites', icon: '♥', label: 'Favorites', list: favList },
        ...peopleAlbs.map(g => ({ key: `person:${g.id}`, icon: '👤', label: g.label || g.id, list: (Array.isArray(g.items) ? g.items : []).filter(okAlbPhoto) })),
        ...eventAlbs.map(g => ({ key: `event:${g.id}`, icon: '📅', label: g.label || g.id, list: (Array.isArray(g.items) ? g.items : []).filter(okAlbPhoto) })),
        ...['Taken', 'Received', 'Posted', 'Saved'].map(t => ({ key: t, icon: TAG_ICON[t], label: t, list: roll.filter(p => p.tag === t) })),
    ].filter(a => a.list.length > 0);

    const rawCountHidden = (pa && isPlain(pa.counts)) ? finiteNum(pa.counts.hidden) : null;
    const hiddenCount = !canShowHidden ? 0 : (hiddenUnlocked ? rawHiddenList.length : (rawCountHidden != null ? Math.max(0, Math.floor(rawCountHidden)) : rawHiddenList.length));
    const hasPass = !!(canShowHidden && ((pa && pa.hiddenHasPasscode === true) || (snoop && snoop.hasPasscode === true) || !!(device && device.passcode)));
    const rawSnoopHint = (snoop && typeof snoop.passcodeHint === 'string') ? snoop.passcodeHint.trim() : '';
    const safeSnoopHint = (rawSnoopHint && !(typeof hasSpoiler === 'function' && hasSpoiler(rawSnoopHint))) ? rawSnoopHint.slice(0, 160).trim() : '';
    const hiddenGateMsg = hasPass
        ? 'Enter device passcode to reveal hidden photos.'
        : (snoop ? 'No passcode set — unlock in Studio' : 'Hidden photos are concealed. Tap to reveal.');
    const canRevealHidden = !(snoop && !hasPass);
    const extraCards = [
        hiddenCount > 0 ? `<div class="qg-album" data-act="album" data-album="hidden"><div class="qg-cover qg-cover-lock">🔒</div><b>🔒 Hidden / Locked</b><small>${hiddenCount}</small></div>` : '',
        deletedList.length ? `<div class="qg-album" data-act="album" data-album="deleted"><div class="qg-cover qg-cover-lock">🗑</div><b>🗑 Recently Deleted</b><small>${deletedList.length}</small></div>` : '',
    ].filter(Boolean).join('');

    let n = 0, m2 = 0;
    const body = `<div class="qa">
      <div class="qa-hero"><h2>${esc(app.label)}</h2><small>${roll.length} photos</small></div>
      <div class="qa-tabs"><span class="qa-tab is-on" data-tab="${esc(A)}-lib">${esc(gLib)}</span><span class="qa-tab" data-tab="${esc(A)}-alb">${esc(gAlb)}</span></div>
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-lib">${groups.map(g => `<div class="qg-day">${esc(g.k)}</div><div class="qg-grid">${g.list.map(p => cellHtml(p, n++, { allowAuto: true })).join('')}</div>`).join('') || hint(esc(gEmp))}</div>
      <div class="qa-tabpane" data-pane="${esc(A)}-alb">
        <div class="qg-albums">${stdAlbums.map(a => `<div class="qg-album" data-act="album" data-album="${esc(a.key)}"><div class="qg-cover" style="${imgStyle(a.list[0].img, a.key, a.list[0].by || owner.id)}"></div><b>${esc(a.icon)} ${esc(a.label)}</b><small>${a.list.length}</small></div>`).join('')}${extraCards}${(!stdAlbums.length && !extraCards) ? hint('No albums yet.') : ''}</div>
        ${stdAlbums.map(a => `<div class="qg-albsec" data-albsec="${esc(a.key)}"><div class="qg-albhead"><span class="qg-back" data-act="albback">‹ ${esc(gAlb)}</span><b>${esc(a.icon)} ${esc(a.label)}</b><small>${a.list.length}</small></div><div class="qg-grid">${a.list.map(p => cellHtml(p, m2++)).join('')}</div></div>`).join('')}
        ${hiddenCount > 0 ? `<div class="qg-albsec" data-albsec="hidden" data-hidden-has-pass="${hasPass ? 1 : 0}" data-hidden-unlocked="${hiddenUnlocked ? 1 : 0}"><div class="qg-albhead"><span class="qg-back" data-act="albback">‹ ${esc(gAlb)}</span><b>🔒 Hidden / Locked</b><small>${hiddenCount}</small>${canRevealHidden ? `<button type="button" class="qx-mini-btn" data-act="photo-lock-hidden"${hiddenUnlocked ? '' : ' hidden'}>Lock</button>` : ''}</div><div class="qg-gate" data-hidden-gate${hiddenUnlocked ? ' hidden' : ''}><div class="qt-lock">🔒</div><small>${esc(hiddenGateMsg)}</small>${(hasPass && safeSnoopHint) ? `<small class="qt-lock-phint">Hint: ${esc(safeSnoopHint)}</small>` : ''}${hasPass ? '<input class="qx-in" type="password" autocomplete="off" maxlength="32" data-hidden-pin placeholder="Passcode" aria-label="Passcode">' : ''}<div class="qn-err" data-hidden-err></div>${canRevealHidden ? '<button type="button" class="qa-btn" data-act="photo-reveal-hidden">Reveal</button>' : ''}</div><div class="qg-grid" data-hidden-grid${hiddenUnlocked ? '' : ' hidden'}>${hiddenUnlocked ? rawHiddenList.map(p => cellHtml(p, m2++)).join('') : ''}</div></div>` : ''}
        ${deletedList.length ? `<div class="qg-albsec" data-albsec="deleted"><div class="qg-albhead"><span class="qg-back" data-act="albback">‹ ${esc(gAlb)}</span><b>🗑 Recently Deleted</b><small>${deletedList.length}</small></div><div class="qg-grid">${deletedList.map(p => cellHtml(p, m2++, { showDelBtns: true })).join('')}</div></div>` : ''}
      </div>
    </div>`;
    return wrap(body);
}

/* ------------------------------------------------------------------ Camera */

const MODE_LABELS = Object.freeze({
    photo: 'PHOTO', selfie: 'SELFIE', portrait: 'PORTRAIT', scene: 'SCENE', scan: 'SCAN', candid: 'CANDID',
});

export function renderCameraApp(env) {
    const { app, extraFeeds, ctx, owner, allApps, wrap, appLabel, imgStyle, photoUrl, isNeverFor } = env;
    const A = app.id;
    const snoop = (isPlain(env.snoop) && env.snoop.active === true)
        ? env.snoop
        : ((isPlain(ctx.snoop) && ctx.snoop.active === true) ? ctx.snoop : null);
    const snooping = ctx.snooping === true || !!snoop;
    const canMut = !!(ctx.interactive && !snoop);
    const galleryLocked = isAppTypeSnoopLocked('gallery', { ctx, snoop, isSnoopLocked: env.isSnoopLocked, allApps, story: env.story });
    const galleryId = ((Array.isArray(allApps) ? allApps : []).find(a => isPlain(a) && a.type === 'gallery') || { id: 'gallery' }).id;
    const galleryLbl = appLabel(galleryId, 'Photos');
    const pSets = photoStateSets(ctx, { includeAlbums: true });
    const shots = (!galleryLocked && extraFeeds && hasOwn(extraFeeds, A) && Array.isArray(extraFeeds[A]) ? extraFeeds[A] : [])
        .filter(x => isPlain(x) && x.img && isPhotoVisible(x, owner.id, isNeverFor, pSets))
        .slice().reverse();
    const last = shots[0] || null;
    const lastUrl = last ? safeImgSrc(photoUrl(last.img, owner.id)) : '';
    const lastRawCap = last ? String(last.caption || '') : '';
    const lastCap = last ? [lastRawCap, last.stamp].filter(Boolean).join(' · ') : '';
    const lastAttrs = last
        ? `data-act="view"${snooping ? '' : ' data-photo-mut="1"'} data-src="${esc(lastUrl)}" data-photo-id="${esc(last.id || last.img)}" data-photo-img="${esc(last.img)}" data-photo-key="${esc(last.key || '')}" data-cap="${esc(lastCap)}" data-raw-cap="${esc(lastRawCap)}"`
        : '';

    const view = last
        ? `<div class="qc-grid-on qc-view" data-cam-view style="${imgStyle(last.img, lastRawCap || 'shot', owner.id)}" ${lastAttrs}></div>`
        : `<div class="qc-grid-on qc-view qc-empty" data-cam-view><span>${canMut ? 'Point and shoot.<br><small>' + esc(owner.name) + ' decides what to photograph.</small>' : (snoop ? 'Read-only while viewing this phone.' : 'Open the pop-out phone to take photos.')}</span></div>`;

    const body = `<div class="qc" data-cam-root data-mode="photo" data-facing="rear">
      <div class="qc-top">
        <button type="button" class="qc-tbtn" data-act="cam-flip" title="Flip camera">🔄 <span data-cam-facing-lbl>Rear</span></button>
        ${canMut ? `<label class="qc-tbtn" title="Upload an existing photo (no AI, max 5 MB)">⬆ Upload<input type="file" accept="${esc(RASTER_MIMES.join(','))}" data-cam-upload hidden></label>` : ''}
      </div>
      ${view}
      <div class="qc-modes">${CAMERA_MODES.map(m => `<button type="button" class="qc-mode${m === 'photo' ? ' is-on' : ''}" data-act="cam-mode" data-mode="${m}" aria-pressed="${m === 'photo' ? 'true' : 'false'}">${MODE_LABELS[m]}</button>`).join('')}</div>
      ${canMut ? `<input class="qc-hint" data-camhint placeholder="Optional: what to shoot (or let ${esc(owner.name)} decide)">` : ''}
      <div class="qc-bar">
        <div class="qc-thumb" ${last ? `${lastAttrs} style="${imgStyle(last.img, 'thumb', owner.id)}"` : `data-go="${esc(galleryId)}"`} title="${esc(galleryLbl)}">${last ? '' : '🖼️'}</div>
        ${canMut ? '<button type="button" class="qc-shutter" data-act="snap" data-busy-kind="snap" title="Take a photo" aria-label="Take a photo"></button>' : '<div class="qc-shutter is-off"></div>'}
        <div class="qc-photos" data-go="${esc(galleryId)}" title="Open ${esc(galleryLbl)}">🖼️<small>${esc(galleryLbl)}${shots.length ? ' · ' + shots.length : ''}</small></div>
      </div>
      <div class="qc-preview" data-cam-preview hidden>
        <img alt="Captured photo" data-cam-pimg data-fallback-hide="1">
        <div class="qc-pcap" data-cam-pcap></div>
        <div class="qx-btnrow">
          ${canMut ? '<button type="button" class="qa-btn" data-act="cam-send">↗ Send</button><button type="button" class="qa-btn is-ghost" data-act="cam-retake">↻ Retake</button>' : ''}
          <button type="button" class="qa-btn is-ghost" data-act="cam-done">✔ Done</button>
        </div>
      </div>
    </div>`;
    return wrap(body);
}

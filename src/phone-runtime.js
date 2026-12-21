// Runs INSIDE each phone iframe (stringified). Must not use anything from outside this function.
export function iframeMain() {
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const frame = $('.qt-phone-frame'); if (!frame) return;
  const ownerKey = frame.dataset.owner || '';
  const fxT = (frame.dataset.fx || '').split(/\s+/).filter(Boolean);
  const scroller = $('.qt-thread-scroll');
  const R = (a, b) => a + Math.random() * (b - a);
  const pad = n => String(n).padStart(2, '0');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const toBottom = () => { if (scroller) scroller.scrollTop = scroller.scrollHeight; };
  const buzz = () => { if (frame.dataset.nofx === '1') return; frame.classList.remove('qt-buzz'); void frame.offsetWidth; frame.classList.add('qt-buzz'); setTimeout(() => frame.classList.remove('qt-buzz'), 500); };
  const stack = [$('.qt-screen.is-active') ? $('.qt-screen.is-active').dataset.screen : 'chat'];
  let revealStarted = false;
  const PHX = window.__PHX__ || {};
  const interactive = frame.classList.contains('is-interactive');
  const post = (action, data) => { try { parent.postMessage(Object.assign({ phx: action, frameId: PHX.id, owner: ownerKey, ckey: frame.dataset.ckey }, data || {}), '*'); } catch (e) {} };
  const toast = t => { let el = $('.qt-toast'); if (!el) { el = document.createElement('div'); el.className = 'qt-toast'; $('.qt-phone-shell').appendChild(el); } el.textContent = t; el.classList.add('is-on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('is-on'), 1800); };
  const escH = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---- badge sync + navigation
  let syncFolderBadges = () => {};
  let lastReportedScreen = '';
  const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const paintBadge = (el, n, sharedOnly) => {
    const count = Math.max(0, Number(n) || 0);
    el.dataset.badge = String(count);
    let b = el.querySelector('.qt-badge');
    if (!count) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('span'); b.className = 'qt-badge'; el.appendChild(b); }
    b.textContent = String(count);
    b.classList.toggle('is-shared', !!sharedOnly);
  };
  const setTileBadge = (appId, unread, personal, shared) => {
    const u = Math.max(0, Number(unread) || 0);
    const p = personal == null ? u : Math.max(0, Number(personal) || 0);
    const sh = shared == null ? 0 : Math.max(0, Number(shared) || 0);
    const shOnly = u > 0 && p === 0 && sh > 0;
    $$('.qt-app[data-seen]').forEach(t => {
      if (t.dataset.seen !== appId) return;
      t.dataset.personal = String(p);
      t.dataset.shared = String(sh);
      paintBadge(t, u, shOnly);
    });
  };
  const appOfScreen = name => {
    if (!name || name === 'apps' || name === 'lock') return '';
    if (name === 'chat' || name === 'chats' || /^convo-\d+$/.test(name)) return 'chats';
    if (name === 'contacts' || /^contact-\d+$/.test(name)) return 'contacts';
    const scr = $$('.qt-screen').find(s => s.dataset.screen === name);
    if (scr && scr.dataset.app) return scr.dataset.app;
    if (name.startsWith('x-')) return name;
    if ($$('.qt-app[data-seen]').some(t => t.dataset.seen === name)) return name;
    return name.replace(/-(?:t-\d+|b-\d+|u-\d+|me|\d+)$/, '');
  };
  const reportScreen = name => {
    if (!interactive || !name) return;
    const key = name + '|' + (frame.dataset.ckey || '');
    if (key === lastReportedScreen) return;
    lastReportedScreen = key;
    post('screen', { screen: name, app: appOfScreen(name), ckey: frame.dataset.ckey || '' });
  };
  const applyBadgePayload = payload => {
    if (!payload || typeof payload !== 'object') return;
    const apps = payload.apps && typeof payload.apps === 'object' ? payload.apps : null;
    if (apps) {
      Object.keys(apps).forEach(id => {
        if (id === 'phone' || id === '__proto__' || id === 'constructor' || id === 'prototype') return;
        const v = apps[id];
        if (v && typeof v === 'object') setTileBadge(id, v.unread, v.personal, v.shared);
        else setTileBadge(id, v, v, 0);
      });
    }
    if (payload.clearPhone) setTileBadge('phone', 0, 0, 0);
    const chats = payload.chats && typeof payload.chats === 'object' ? payload.chats : null;
    if (chats) {
      $$('.qt-li[data-ckey]').forEach(li => {
        const ck = li.dataset.ckey;
        if (!ck || !hasOwn(chats, ck)) return;
        const u = Math.max(0, Number(chats[ck]) || 0);
        const tm = li.querySelector('.qt-li-time'); if (!tm) return;
        let ub = tm.querySelector('.qt-unread');
        if (u > 0) {
          const dot = tm.querySelector('.qt-dot'); if (dot) dot.remove();
          if (!ub) { ub = document.createElement('span'); ub.className = 'qt-unread'; tm.appendChild(ub); }
          ub.textContent = String(u);
        } else if (ub) {
          ub.remove();
          if (li.dataset.go === 'chat' && !tm.querySelector('.qt-dot')) { const dot = document.createElement('span'); dot.className = 'qt-dot'; tm.appendChild(dot); }
        }
      });
    }
    syncFolderBadges();
  };
  function show(name, push) {
    if (!$$('.qt-screen').some(s => s.dataset.screen === name)) return;
    $$('.qt-folder-pop').forEach(p => p.remove());
    $$('.qt-screen').forEach(s => s.classList.toggle('is-active', s.dataset.screen === name));
    if (push !== false && stack[stack.length - 1] !== name) stack.push(name);
    if (interactive) {
      const appId = appOfScreen(name);
      if (name === 'chat' && frame.dataset.ckey) {
        const curLi = $$('.qt-li[data-go="chat"]').find(li => li.dataset.ckey === frame.dataset.ckey);
        const ub = curLi && curLi.querySelector('.qt-unread');
        if (ub) {
          const cleared = Math.max(0, Number(ub.textContent) || 0);
          const tm = ub.parentNode; ub.remove();
          if (tm && !tm.querySelector('.qt-dot')) { const dot = document.createElement('span'); dot.className = 'qt-dot'; tm.appendChild(dot); }
          const ct = $$('.qt-app[data-seen]').find(x => x.dataset.seen === 'chats');
          if (ct) setTileBadge('chats', Math.max(0, (+ct.dataset.badge || 0) - cleared));
          syncFolderBadges();
          post('seen', { key: 'c:' + frame.dataset.ckey });
        }
      } else if (appId && appId !== 'chats') {
        const matches = $$('.qt-app[data-seen]').filter(x => x.dataset.seen === appId);
        const withBadge = matches.find(x => x.dataset.total !== '' && (+x.dataset.badge || 0) > 0);
        if (withBadge) {
          post('seen', { key: appId, n: +withBadge.dataset.total || 0 });
          setTileBadge(appId, 0, 0, 0);
          syncFolderBadges();
        }
      }
      reportScreen(name);
    }
    if (name === 'chat') { toBottom(); if (scroller) scroller.dispatchEvent(new Event('scroll')); startReveal(); }
  }
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-go]'); if (!t || t.disabled) return;
    const inner = e.target.closest('[data-act]'); if (inner && inner !== t && t.contains(inner)) return; // a button inside a tappable row
    const g = t.dataset.go; if (!g) return;
    if (g === 'back') { if (stack.length > 1) stack.pop(); show(stack[stack.length - 1] === 'lock' ? 'chat' : stack[stack.length - 1], false); return; }
    show(g);
  });

  // ---- long-press (or right-click) a message: edit / delete / regenerate
  if (interactive) {
    let pressT = null;
    const openMenu = b => {
      $$('.qt-msgmenu').forEach(x => x.remove());
      const m = document.createElement('div'); m.className = 'qt-msgmenu glass';
      const isText = !/^\[SOCIAL:/.test(b.dataset.raw || '');
      m.innerHTML = (isText ? '<textarea class="qt-msgedit" rows="3"></textarea><button data-mop="edit">💾 Save edit</button>' : '') + '<button data-mop="delete">🗑 Delete message</button><button data-mop="regen">↻ Regenerate this screen</button><button data-mop="undo">↶ Undo last phone AI result</button><button data-mop="close">Cancel</button>';
      if (isText) m.querySelector('textarea').value = b.dataset.raw || '';
      m.addEventListener('click', ev => {
        const o = ev.target.closest('[data-mop]'); if (!o) return; ev.stopPropagation();
        const op = o.dataset.mop;
        if (op !== 'close') post('msgop', { op, who: b.dataset.who, raw: b.dataset.raw, text: isText ? m.querySelector('textarea').value : null });
        m.remove();
      });
      $('.qt-phone-shell').appendChild(m);
    };
    const openChatMenu = li => {
      $$('.qt-msgmenu').forEach(x => x.remove());
      const m = document.createElement('div'); m.className = 'qt-msgmenu glass';
      m.innerHTML = `<b style="padding:4px 6px">${escH(li.dataset.chatname || 'Chat')}</b><button data-cop="mine">🗑 Delete chat on this phone</button><button data-cop="all">🗑 Delete for everyone in it</button><button data-cop="close">Cancel</button>`;
      m.addEventListener('click', ev => { const o = ev.target.closest('[data-cop]'); if (!o) return; ev.stopPropagation(); if (o.dataset.cop !== 'close') post('delchat', { ckey: li.dataset.ckey, everyone: o.dataset.cop === 'all', name: li.dataset.chatname || '' }); m.remove(); });
      $('.qt-phone-shell').appendChild(m);
    };
    let chatPressed = false;
    document.addEventListener('contextmenu', e => { const li = e.target.closest('.qt-li[data-ckey]'); if (li && li.dataset.ckey) { e.preventDefault(); openChatMenu(li); return; } const b = e.target.closest('.qt-bubble[data-raw]'); if (!b) return; e.preventDefault(); openMenu(b); });
    document.addEventListener('pointerdown', e => { const li = e.target.closest('.qt-li[data-ckey]'); if (li && li.dataset.ckey) { clearTimeout(pressT); chatPressed = false; pressT = setTimeout(() => { chatPressed = true; openChatMenu(li); }, 550); return; } const b = e.target.closest('.qt-bubble[data-raw]'); if (!b) return; clearTimeout(pressT); pressT = setTimeout(() => openMenu(b), 550); });
    document.addEventListener('click', e => { if (chatPressed && e.target.closest('.qt-li')) { e.stopPropagation(); e.preventDefault(); chatPressed = false; } }, true);
    ['pointerup', 'pointerleave', 'pointercancel', 'scroll'].forEach(t => document.addEventListener(t, () => clearTimeout(pressT), true));
  }

  // ---- in-phone Settings app
  document.addEventListener('change', e => {
    const t = e.target.closest('[data-set]'); if (!t) return;
    post('setting', { key: t.dataset.set, value: t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value });
  });

  // ---- actions
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (!a) return; const act = a.dataset.act;
    if (act === 'setaction') { post('setaction', { a: a.dataset.a }); return; }
    if (act === 'plot') {
      const d = { a: a.dataset.a, id: a.dataset.id, i: a.dataset.i };
      if (d.a === 'direct') { const tx = $('[data-plot="text"]'); d.text = tx ? tx.value.trim() : ''; if (!d.text) { toast('Describe what happens'); return; } d.pov = ($('[data-plot="pov"]') || {}).value; d.target = ($('[data-plot="target"]') || {}).value; tx.value = ''; toast('Directing…'); }
      if (d.a === 'fire') toast('Firing…');
      post('plot', d); return;
    }
    if (act === 'editgroup') { post('editgroup', { title: a.dataset.title || '' }); return; }
    if (act === 'older') { $$('.qt-oldwrap').forEach(w => w.classList.add('is-shown')); a.remove(); if (scroller) scroller.scrollTop = 0; }
    if (act === 'unlock') { stack.length = 0; show('chat'); }
    if (act === 'signin') { a.textContent = 'Verifying…'; setTimeout(() => a.closest('.qt-work').classList.add('is-in'), 1100); }
    if (act === 'like') { const on = a.classList.toggle('is-on'); const n = +a.dataset.n + (on ? 1 : 0);
      if (a.closest('.qs-acts')) { a.textContent = on ? '♥' : '♡'; const l = $('[data-likes]', a.closest('.qs-post')); if (l) l.textContent = n.toLocaleString() + ' likes'; }
      else a.textContent = (on ? '♥ ' : '♡ ') + n.toLocaleString();
      if (on && interactive) { const pp = a.closest('.qs-post,.qa-item,.qa-detail'); const who = pp && $('.qs-head > b', pp); let what = pp && $('.qs-cap,.qs-media,.qa-title', pp); if (what) { what = what.cloneNode(true); what.querySelectorAll('.qs-heart,b').forEach(x => x.remove()); what = what.textContent.trim(); } post('action', { minor: true, text: 'liked ' + (who ? who.textContent + "'s post" : 'a post') + (what ? ' ("' + what.slice(0, 60) + '")' : '') }); } }
    if (act === 'dbl') { const p = a.closest('.qs-post'), h = $('.qs-heart', a), lk = p && $('[data-act="like"]', p); if (h) { h.classList.remove('is-on'); void h.offsetWidth; h.classList.add('is-on'); } if (lk && !lk.classList.contains('is-on')) lk.click(); }
    if (act === 'comments') { const c = $('.qs-comments', a.closest('.qs-post')); if (c) c.classList.toggle('is-on'); else toast('No comments yet'); }
    if (act === 'share') { toast('Link copied'); if (interactive) post('action', { minor: true, text: 'shared "' + (a.dataset.text || '').slice(0, 80) + '"' }); }
    if (act === 'accept') { if (a.classList.contains('is-done')) return; a.classList.add('is-done'); a.textContent = '✔ Accepted'; toast('Posting accepted');
      const box = $('[data-accepted]'); if (box) { if (!box.dataset.has) { box.innerHTML = ''; box.dataset.has = 1; } const d = document.createElement('div'); d.className = 'qa-item'; d.innerHTML = '<div class="qa-main"><div class="qa-title">✔ ' + escH(a.dataset.text || '') + '</div><div class="qa-sub">Accepted just now</div></div>'; box.appendChild(d); }
      if (interactive) post('action', { minor: true, text: 'accepted the posting "' + (a.dataset.text || '') + '"' }); }
    if (act === 'nc') { const nc = $('.qt-nc'); if (nc) nc.classList.toggle('is-on'); return; }
    if (act === 'album') { const pane = a.closest('.qa-tabpane') || document; const al = $('.qg-albums', pane); if (al) al.style.display = 'none'; $$('.qg-albsec', pane).forEach(x => x.classList.toggle('is-on', x.dataset.albsec === a.dataset.album)); return; }
    if (act === 'albback') { const pane = a.closest('.qa-tabpane') || document; const al = $('.qg-albums', pane); if (al) al.style.display = ''; $$('.qg-albsec', pane).forEach(x => x.classList.remove('is-on')); return; }
    if (act === 'view') { const scope = a.closest('.qg-albsec, .qa-tabpane') || a.closest('.qa') || document; viewer().open($$('[data-act="view"]', scope), a); }
    if (act === 'expand') { const n = a.nextElementSibling; if (n) n.classList.toggle('is-on'); const i = $('i', a); if (i) { i.textContent = 'READ'; i.classList.add('is-low'); } }
    if (act === 'key') { const n = $('[data-num]'); if (n) n.textContent = (n.textContent + a.dataset.k).slice(-14); }
    if (act === 'postattach') { const inp = $('[data-compose="' + a.dataset.app + '"]'); post('postattach', { app: a.dataset.app, text: inp ? inp.value.trim() : '' }); if (inp) inp.value = ''; return; }
    if (act === 'post') { const inp = $('[data-compose="' + a.dataset.app + '"]'); const t = inp && inp.value.trim(); if (!t) return; inp.value = ''; toast('Posted'); post('post', { app: a.dataset.app, text: t }); }
    if (act === 'snap') { if (a.classList.contains('is-busy')) return; a.classList.add('is-busy'); const f = document.createElement('div'); f.className = 'qc-flash'; ($('.qt-phone-shell') || document.body).appendChild(f); setTimeout(() => f.remove(), 600); const h = $('[data-camhint]'); toast('📷 Developing…'); post('snap', { hint: h ? h.value.trim() : '' }); }
    if (act === 'refreshfeed') { if (a.classList.contains('is-busy')) return; a.classList.add('is-busy'); toast(a.dataset.kind === 'forum' ? 'Loading new threads…' : 'Getting the latest edition…'); post('refreshfeed', { app: a.dataset.app, kind: a.dataset.kind }); return; }
    if (act === 'favboard') { const on = !a.classList.contains('is-on'); $$('[data-act="favboard"]').forEach(x => { if (x.dataset.board === a.dataset.board) { x.classList.toggle('is-on', on); x.textContent = on ? '★' : '☆'; } }); toast(on ? 'Following ' + a.dataset.board : 'Unfollowed ' + a.dataset.board); if (interactive) post('forumfav', { board: a.dataset.board, on }); return; }
    if (act === 'vote') { const on = a.classList.toggle('is-on'); const n = +a.dataset.n + (on ? 1 : 0); const b = a.parentNode.querySelector('b'); if (b && a.closest('.qf-vote')) b.textContent = n.toLocaleString(); else a.textContent = '▲ ' + n.toLocaleString(); return; }
    if (act === 'newnote') post('note', { app: a.dataset.app, idx: -1, body: 'New note' });
    if (act === 'openchat') post('openchat', { target: a.dataset.ckey });
    if (act === 'newchat') post('newchat', { cid: a.dataset.cid });
    if (act === 'send') sendText();
    if (act === 'block') { const on = a.classList.toggle('is-on'); a.innerHTML = on ? '✅<small>Unblock</small>' : '🚫<small>Block</small>'; $$('.qt-li[data-cid="' + a.dataset.cid + '"]').forEach(li => li.classList.toggle('is-blocked', on)); }
    if (act === 'dial') { call.open(a.dataset.name, a.dataset.ava, '', 'dial'); if (interactive && a.dataset.cid) post('call', { cid: a.dataset.cid }); }
    if (act === 'opencall') { const c = a.closest('.qt-call'); call.open(c.dataset.name, c.dataset.ava, c.dataset.transcript, 'ring', c); }
    if (act === 'answer') call.answer(); if (act === 'decline') call.end('Call declined'); if (act === 'hangup') call.end();
  });
  $$('.qt-unsent').forEach(u => u.addEventListener('click', () => { if (!u.dataset.ghost || $('.qt-ghost', u)) return; const g = document.createElement('span'); g.className = 'qt-ghost'; g.textContent = u.dataset.ghost; u.appendChild(g); }));

  // ---- home screen folders (v4.27): tap a folder to open it; drag apps to reorder, hold one over another for 5 s to make a folder
  const grid = $('.qt-grid[data-home]');
  if (grid) {
    const homeScr = grid.closest('.qt-screen');
    const tiles = Object.create(null); $$('.qt-tiles .qt-app[data-hid]').forEach(t => { tiles[t.dataset.hid.slice(2)] = t; });
    let model = []; try { model = JSON.parse(grid.dataset.home || '[]'); } catch (e) { model = []; }
    const HOLD = 5000;
    const save = () => { if (interactive) post('homelayout', { layout: model }); };
    const folderCounts = f => {
      let n = 0, p = 0, sh = 0;
      (f.apps || []).forEach(id => {
        const ds = tiles[id] && tiles[id].dataset; if (!ds) return;
        const u = +ds.badge || 0;
        n += u;
        p += ds.personal != null ? (+ds.personal || 0) : u;
        sh += +ds.shared || 0;
      });
      return { n, sharedOnly: n > 0 && p === 0 && sh > 0 };
    };
    syncFolderBadges = () => {
      $$('.qt-folder[data-folder]', grid).forEach(el => {
        const f = model[+el.dataset.folder];
        if (!f || typeof f === 'string') return;
        const fc = folderCounts(f);
        paintBadge(el, fc.n, fc.sharedOnly);
      });
    };
    const folderTile = (f, i) => {
      const d = document.createElement('div'); d.className = 'qt-app qt-folder'; d.dataset.folder = i; d.dataset.hid = 'f:' + i;
      const ic = document.createElement('div'); ic.className = 'qt-app-ic qt-folder-ic';
      f.apps.slice(0, 9).forEach(id => { const t = tiles[id]; if (!t) return; const src = $('.qt-app-ic', t); const m = document.createElement('i'); m.style.background = src.style.background; m.textContent = src.textContent; ic.appendChild(m); });
      const lb = document.createElement('div'); lb.className = 'qt-app-lb'; lb.textContent = f.name; d.append(ic, lb);
      const fc = folderCounts(f); paintBadge(d, fc.n, fc.sharedOnly);
      return d;
    };
    const render = () => { grid.innerHTML = ''; model.forEach((x, i) => { if (typeof x === 'string') { if (tiles[x]) grid.appendChild(tiles[x].cloneNode(true)); } else grid.appendChild(folderTile(x, i)); }); };
    const closeFolder = () => $$('.qt-folder-pop').forEach(p => p.remove());
    const openFolder = (i, rename) => {
      closeFolder(); const f = model[i]; if (!f || typeof f === 'string') return;
      const p = document.createElement('div'); p.className = 'qt-folder-pop'; p.dataset.fpop = i;
      p.innerHTML = '<div class="qt-folder-box"><input class="qt-folder-name" maxlength="24" aria-label="Folder name"><div class="qt-grid qt-folder-grid"></div>' + (interactive ? '<small class="qt-folder-tip">Drag an app out to remove it</small>' : '') + '</div>';
      const inp = $('input', p); inp.value = f.name; inp.readOnly = !interactive;
      f.apps.forEach(id => { if (tiles[id]) $('.qt-folder-grid', p).appendChild(tiles[id].cloneNode(true)); });
      p.addEventListener('click', e => { if (e.target === p) closeFolder(); });
      inp.addEventListener('change', () => { f.name = inp.value.trim().slice(0, 24) || 'Folder'; render(); save(); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
      homeScr.appendChild(p); if (rename && interactive) setTimeout(() => { inp.focus(); inp.select(); }, 30);
    };
    let justDragged = false;
    document.addEventListener('click', e => { if (justDragged) { e.stopPropagation(); e.preventDefault(); justDragged = false; return; } const f = e.target.closest('[data-folder]'); if (f && grid.contains(f)) openFolder(+f.dataset.folder); }, true);
    if (interactive) {
      homeScr.classList.add('is-editable');
      let pend = null, drag = null, pressT = null;
      const entryOf = hid => hid.startsWith('f:') ? model[+hid.slice(2)] : hid.slice(2);
      const take = id => { const i = model.indexOf(id); if (i >= 0) { model.splice(i, 1); return; } model.forEach(f => { if (typeof f !== 'string') { const k = f.apps.indexOf(id); if (k >= 0) f.apps.splice(k, 1); } }); };
      const clearHover = () => { clearTimeout(drag.holdT); if (drag.target) drag.target.classList.remove('is-hover', 'is-merge'); drag.target = null; drag.merge = false; };
      const begin = (p, e) => {
        clearTimeout(pressT); pend = null;
        const g = p.t.cloneNode(true); g.className += ' qt-drag-ghost'; const r = p.t.getBoundingClientRect(); g.style.width = r.width + 'px';
        document.body.appendChild(g); p.t.classList.add('is-dragging');
        drag = { hid: p.t.dataset.hid, el: p.t, ghost: g, dx: r.width / 2, dy: r.height / 2, inFolder: !!p.t.closest('.qt-folder-pop'), target: null, merge: false };
        move(e);
      };
      const move = e => {
        drag.ghost.style.left = (e.clientX - drag.dx) + 'px'; drag.ghost.style.top = (e.clientY - drag.dy) + 'px';
        const under = document.elementFromPoint(e.clientX, e.clientY);
        if (drag.inFolder) { const box = $('.qt-folder-box'); if (box && under && !box.contains(under)) { // dragged out of the folder: it becomes a loose app on the home screen
          const id = drag.hid.slice(2); take(id); model.push(id); model = model.filter(x => typeof x === 'string' || x.apps.length); closeFolder(); render(); save();
          drag.inFolder = false; drag.el = $('[data-hid="a:' + id + '"]', grid); if (drag.el) drag.el.classList.add('is-dragging'); } }
        let t = under && under.closest('.qt-app[data-hid]'); if (t && (t === drag.el || t.classList.contains('qt-drag-ghost') || !homeScr.contains(t))) t = null;
        if (t !== drag.target) {
          clearHover(); drag.target = t;
          if (t && !drag.hid.startsWith('f:') && !(drag.inFolder && t.closest('.qt-folder-pop'))) { t.classList.add('is-hover'); drag.holdT = setTimeout(() => { if (drag && drag.target === t) { drag.merge = true; t.classList.add('is-merge'); buzz(); } }, HOLD); }
        }
        drag.over = !!(under && (grid.contains(under) || under === grid));
      };
      const finish = ok => {
        const d = drag; drag = null; if (!d) return; clearTimeout(d.holdT); d.ghost.remove(); if (d.el) d.el.classList.remove('is-dragging'); if (d.target) d.target.classList.remove('is-hover', 'is-merge'); justDragged = true; setTimeout(() => { justDragged = false; }, 60);
        if (!ok) return;
        const src = entryOf(d.hid), tgt = d.target ? entryOf(d.target.dataset.hid) : null; const pop = d.target && d.target.closest('.qt-folder-pop'); const folder = pop ? model[+pop.dataset.fpop] : null;
        let reopen = null, rename = false;
        if (tgt == null) { if (!d.over || d.inFolder) return; if (typeof src === 'string') take(src); else model.splice(model.indexOf(src), 1); model.push(src); }
        else if (tgt === src) return;
        else if (folder) { if (typeof src !== 'string' || typeof tgt !== 'string') return; take(src); folder.apps.splice(Math.max(0, folder.apps.indexOf(tgt)), 0, src); reopen = folder; }
        else if (d.merge && typeof src === 'string') { take(src); if (typeof tgt === 'string') { const f = { name: 'Folder', apps: [tgt, src] }; model.splice(model.indexOf(tgt), 1, f); reopen = f; rename = true; } else { tgt.apps.push(src); reopen = tgt; } }
        else { if (typeof src === 'string') take(src); else model.splice(model.indexOf(src), 1); const i = model.indexOf(tgt); model.splice(i < 0 ? model.length : i, 0, src); }
        model = model.filter(x => typeof x === 'string' || x.apps.length);
        render(); save(); if (reopen && model.includes(reopen)) openFolder(model.indexOf(reopen), rename);
      };
      document.addEventListener('pointerdown', e => {
        const t = e.target.closest('.qt-app[data-hid]'); if (!t || !homeScr.contains(t) || e.button > 0) return;
        pend = { x: e.clientX, y: e.clientY, t, type: e.pointerType };
        if (e.pointerType !== 'mouse') { clearTimeout(pressT); pressT = setTimeout(() => { if (pend) begin(pend, e); }, 380); }
      });
      document.addEventListener('pointermove', e => {
        if (drag) { e.preventDefault(); move(e); return; }
        if (!pend) return; const dist = Math.hypot(e.clientX - pend.x, e.clientY - pend.y);
        if (pend.type === 'mouse' ? dist > 6 : dist > 12 && !drag) { if (pend.type === 'mouse') begin(pend, e); else { clearTimeout(pressT); pend = null; } }
      }, { passive: false });
      document.addEventListener('pointerup', () => { clearTimeout(pressT); pend = null; if (drag) finish(true); });
      document.addEventListener('pointercancel', () => { clearTimeout(pressT); pend = null; if (drag) finish(false); });
    }
  }

  // ---- app tabs
  document.addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (!t) return; const bar = t.parentNode; $$('[data-tab]', bar).forEach(x => x.classList.toggle('is-on', x === t));
    const scr = t.closest('.qt-screen'); $$('[data-pane]', scr).forEach(p => p.classList.toggle('is-on', p.dataset.pane === t.dataset.tab)); });
  // ---- filters: a [data-filter] box hides non-matching [data-fitem] rows on its screen; [data-ftag] chips filter by data-tag
  document.addEventListener('input', e => { const f = e.target.closest && e.target.closest('[data-filter]'); if (!f) return; const scr = f.closest('.qt-screen') || document; const q = f.value.trim().toLowerCase();
    $$('[data-fitem]', scr).forEach(r => { r.style.display = !q || r.textContent.toLowerCase().includes(q) ? '' : 'none'; });
    $$('.qco-letter', scr).forEach(h => { h.style.display = q ? 'none' : ''; }); });
  document.addEventListener('click', e => { const t = e.target.closest('[data-ftag]'); if (!t) return; const scr = t.closest('.qt-screen'); const tag = t.dataset.ftag;
    $$('[data-ftag]', t.parentNode).forEach(x => x.classList.toggle('is-on', x === t));
    $$('[data-fitem]', scr).forEach(r => { r.style.display = !tag || r.dataset.tag === tag ? '' : 'none'; }); });
  // ---- photo viewer (v4.39): arrows / keys step through the open album or day list
  function viewer() {
    let v = $('.qg-viewer');
    if (!v) { v = document.createElement('div'); v.className = 'qg-viewer'; v.innerHTML = '<button class="qg-nav qg-prev" aria-label="Previous">‹</button><img alt=""><button class="qg-nav qg-next" aria-label="Next">›</button><div class="qg-cap"></div><small class="qg-count"></small>';
      v.addEventListener('click', e => { const n = e.target.closest('.qg-nav'); if (n) { e.stopPropagation(); v.step(n.classList.contains('qg-prev') ? -1 : 1); return; } v.classList.remove('is-on'); });
      v.show = () => { const a = v.list[v.i]; if (!a) return; const im = $('img', v); im.style.display = a.dataset.src ? '' : 'none'; if (a.dataset.src) im.src = a.dataset.src; $('.qg-cap', v).textContent = a.dataset.cap || ''; $('.qg-count', v).textContent = v.list.length > 1 ? (v.i + 1) + ' / ' + v.list.length : ''; $$('.qg-nav', v).forEach(b => { b.style.visibility = v.list.length > 1 ? '' : 'hidden'; }); };
      v.step = d => { if (!v.list || v.list.length < 2) return; v.i = (v.i + d + v.list.length) % v.list.length; v.show(); };
      v.open = (list, a) => { v.list = list.filter(x => x.dataset.src || x.dataset.cap); v.i = Math.max(0, v.list.indexOf(a)); if (!v.list.length) { v.list = [a]; v.i = 0; } v.show(); v.classList.add('is-on'); };
      ($('.qt-phone-shell') || document.body).appendChild(v); }
    return v;
  }
  document.addEventListener('keydown', e => {
    const v = $('.qg-viewer.is-on'); if (!v || (e.target.closest && e.target.closest('input,textarea,[contenteditable]'))) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); v.step(1); } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); v.step(-1); } else if (e.key === 'Escape') v.classList.remove('is-on');
  });
  // ---- search boxes
  document.addEventListener('keydown', e => {
    const s = e.target.closest && e.target.closest('[data-search]');
    if (s && e.key === 'Enter') { const q = s.value.trim(); if (!q) return; const out = $('[data-results="' + s.dataset.search + '"]');
      if (out) out.innerHTML = '<div class="qt-hint">Searching…</div>';
      if (interactive) post('search', { app: s.dataset.search, q }); else if (out) setTimeout(() => { out.innerHTML = '<div class="qb-result"><small>www.search.jp</small><b>' + escH(q) + '</b><div>About 1,240,000 results. Nothing useful on the first page.</div></div>'; }, 700); }
    const c = e.target.closest && e.target.closest('[data-compose]'); if (c && e.key === 'Enter') { const b = c.parentNode.querySelector('[data-act="post"]'); if (b) b.click(); }
    if (e.target.classList && e.target.classList.contains('qt-input-real') && e.key === 'Enter') sendText();
  });
  document.addEventListener('focusout', e => { const n = e.target.closest && e.target.closest('[data-note]'); if (n) post('note', { app: n.dataset.note, key: n.dataset.key, title: n.dataset.title, body: n.innerText }); });
  function sendText() {
    const inp = $('.qt-input-real'); const t = inp && inp.value.trim(); if (!t) return; inp.value = '';
    const row = document.createElement('div'); row.className = 'qt-row qt-row--right qt-sending'; row.innerHTML = '<div class="qt-bubble"><div class="qt-text">' + escH(t) + '</div></div>';
    const meta = document.createElement('div'); meta.className = 'qt-row-meta qt-row-meta--right'; meta.textContent = 'Sending…';
    scroller.appendChild(row); scroller.appendChild(meta); toBottom(); post('send', { text: t });
  }
  // custom apps run in a sandbox that SillyTavern's image headers block: pictures from SillyTavern are fetched here and handed over as data
  const IMG_CACHE = new Map();
  function allowSet(appFrame) {
    if (!appFrame._allowImgs) {
      let arr = []; try { arr = JSON.parse(appFrame.dataset.allowImgs || '[]'); } catch (e) { arr = []; }
      appFrame._allowImgs = new Set(Array.isArray(arr) ? arr : []);
    }
    return appFrame._allowImgs;
  }
  function imgData(url, appFrame) {
    if (typeof url !== 'string' || !/^https?:/i.test(url) || !appFrame) return Promise.resolve('');
    let u; try { u = new URL(url); } catch (e) { return Promise.resolve(''); }
    if (!u.origin || u.origin === 'null' || /^\/proxy(\/|$)/i.test(u.pathname)) return Promise.resolve('');
    let same = false;
    try { same = u.origin === location.origin; } catch (e) {}
    if (!same) { try { same = !!(parent && parent.location && u.origin === parent.location.origin); } catch (e) {} }
    if (!same || !allowSet(appFrame).has(u.href)) return Promise.resolve('');
    const key = u.href;
    if (!IMG_CACHE.has(key)) IMG_CACHE.set(key, fetch(key).then(r => r.ok ? r.blob() : null).then(b => !b || !/^image\/(?!svg)/i.test(b.type) ? '' : new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result || '')); fr.onerror = () => res(''); fr.readAsDataURL(b); })).catch(() => ''));
    return IMG_CACHE.get(key);
  }
  // messages from SillyTavern (replies) and from nested AI apps
  window.addEventListener('message', ev => {
    const d = ev.data; if (!d || typeof d !== 'object') return;
    if (d.phxImg || d.phxApp) {
      const appFrame = $$('iframe.qt-appframe').find(f => f.contentWindow && f.contentWindow === ev.source);
      if (!appFrame) return;
      if (d.phxImg) { const src = ev.source; const reqUrl = d.phxImg; imgData(reqUrl, appFrame).then(data => { try { src.postMessage({ phxImgUrl: reqUrl, data }, '*'); } catch (e) { /* frame gone */ } }); return; }
      post('app', { appId: appFrame.dataset.appid || '', kind: String(d.phxApp), state: d.state, text: d.text, data: d.data }); return;
    }
    if (ev.source !== parent) return;
    if (d.phxBadges) { applyBadgePayload(d.phxBadges); return; }
    if (d.phxSearch) { const out = $$('[data-results]').find(x => x.dataset.results === String(d.app || '')); if (out) out.innerHTML = (d.answer ? '<div class="qb-result" style="background:rgba(232,240,254,.95)"><div>' + escH(d.answer) + '</div></div>' : '') + (d.results || []).map(r => '<div class="qb-result"><small>' + escH(r.url || '') + '</small><b>' + escH(r.title || '') + '</b><div>' + escH(r.snippet || '') + '</div></div>').join(''); }
    if (d.phxCall) { if (cs.dataset.state === 'dial') { cs.dataset.transcript = d.transcript || ''; if (d.answered === false) { st0('No answer'); setTimeout(() => call.end('No answer'), 1200); } else call.answer(); } }
    if (d.phxStatus) { $$('.qt-sending').forEach(r => r.classList.remove('qt-sending')); const m = $$('.qt-row-meta--right').pop(); if (m) m.textContent = d.phxStatus; }
    if (d.phxTyping) { let t = $('.qt-remote-typing'); if (!t) { t = document.createElement('div'); t.className = 'qt-row qt-row--left qt-remote-typing'; t.innerHTML = '<div class="qt-dots"><i></i><i></i><i></i></div>'; scroller.appendChild(t); } toBottom(); }
  });
  const st0 = t => { const el = $('.qt-cs-status'); if (el) el.textContent = t; };

  // ---- call screen (incoming ring, answer with live captions, outgoing dial)
  const cs = $('.qt-callscreen');
  const call = (() => {
    let timer = null, secs = 0, row = null, caps = [];
    const st = t => { $('.qt-cs-status', cs).textContent = t; };
    function open(name, ava, transcript, mode, r) {
      clearInterval(timer); caps.forEach(clearTimeout); caps = []; row = r || null;
      $('.qt-cs-name', cs).textContent = name || 'Unknown'; $('.qt-cs-ava b', cs).textContent = (name || '?').trim().charAt(0).toUpperCase(); const im = $('.qt-cs-ava img', cs); im.style.visibility = ''; im.src = ava || '';
      $('.qt-cs-caption', cs).textContent = ''; cs.dataset.transcript = transcript || ''; cs.dataset.state = mode;
      if (mode === 'ring') { st('incoming call…'); [0, 1400, 2800].forEach(t => caps.push(setTimeout(buzz, t))); }
      else { st('calling…'); caps.push(setTimeout(() => { if (cs.dataset.state === 'dial') { st('No answer'); caps.push(setTimeout(() => end('No answer'), 1400)); } }, interactive ? 45000 : 7000)); }
    }
    function answer() {
      cs.dataset.state = 'live'; secs = 0; st('00:00'); timer = setInterval(() => { secs++; st(pad(secs / 60 | 0) + ':' + pad(secs % 60)); }, 1000);
      const words = (cs.dataset.transcript || '').split(/(?<=[.!?…])\s+/).filter(Boolean); const cap = $('.qt-cs-caption', cs);
      words.forEach((w, i) => caps.push(setTimeout(() => { cap.textContent = '“' + words.slice(0, i + 1).join(' ') + '”'; }, 1200 + i * 2200)));
      if (row) { row.classList.add('is-done'); $('.qt-call-status', row).textContent = 'On call…'; }
    }
    function end(label) {
      clearInterval(timer); caps.forEach(clearTimeout); caps = [];
      const msg = label || ('Call ended · ' + pad(secs / 60 | 0) + ':' + pad(secs % 60)); st(msg); cs.dataset.state = 'ended';
      if (row) { row.classList.add('is-done'); $('.qt-call-status', row).textContent = msg; const b = $('[data-act="opencall"]', row); if (b) b.remove(); }
      setTimeout(() => { cs.dataset.state = 'off'; }, 1300);
    }
    return { open, answer, end };
  })();
  if (cs && cs.dataset.autoring) setTimeout(() => call.open(cs.dataset.name, cs.dataset.ava, cs.dataset.transcript, 'ring', $$('.qt-call').pop()), 900);

  // ---- alert banners
  $$('.qt-banner').forEach((b, i) => {
    setTimeout(() => { b.classList.add('is-on'); buzz(); setTimeout(() => b.classList.remove('is-on'), 5200); }, 900 + i * 6000);
    b.addEventListener('click', () => b.classList.remove('is-on'));
  });

  // ---- dice
  $$('.qt-mech-chip').forEach(ch => {
    const code = ch.dataset.mechCode, max = code === 'D20' ? 20 : code === 'D100' ? 100 : 0; if (!max) return;
    const tx = $('.qt-mech-text', ch), base = tx.textContent; tx.textContent = base + ' — tap to roll'; ch.style.cursor = 'pointer';
    ch.addEventListener('click', () => { if (ch.dataset.mechRoll === 'done') return; ch.dataset.mechRoll = 'done'; const n = 1 + Math.floor(Math.random() * max);
      tx.textContent = base + ' → ' + n + (max === 20 && n === 20 ? ' ★ CRIT' : max === 20 && n === 1 ? ' ✖ FUMBLE' : ''); });
  });

  // ---- weather / damage fx
  const fx = $('.qt-fx');
  const add = (cls, n, setup) => { for (let i = 0; i < n; i++) { const el = document.createElement('i'); el.className = cls; setup(el, i); fx.appendChild(el); } };
  if (fxT.includes('RAIN')) {
    add('qt-rain', 40, el => { el.style.left = R(0, 100) + '%'; el.style.animationDuration = R(.5, 1) + 's'; el.style.animationDelay = R(0, 1.5) + 's'; });
    add('qt-drop', 26, el => { const s = R(3, 11); el.style.width = s + 'px'; el.style.height = s * R(.9, 1.2) + 'px'; el.style.left = R(2, 98) + '%'; el.style.top = R(2, 96) + '%'; el.style.animationDelay = R(0, 9) + 's'; el.style.animationDuration = R(6, 12) + 's'; });
  }
  if (fxT.includes('TEARS')) {
    add('qt-smear', 1, () => {});
    add('qt-tear', 7, el => { const s = R(7, 12); el.style.left = R(6, 94) + '%'; el.style.width = s + 'px'; el.style.height = s * 1.4 + 'px'; el.style.animationDuration = R(7, 13) + 's'; el.style.animationDelay = R(0, 8) + 's'; });
  }
  if (fxT.includes('SNOW')) add('qt-snow', 34, el => { el.style.left = R(0, 100) + '%'; el.style.animationDuration = R(5, 10) + 's'; el.style.animationDelay = R(0, 6) + 's'; });
  if (fxT.includes('BROKEN')) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 339 659" preserveAspectRatio="none"><g fill="none" stroke="rgba(255,255,255,.85)" stroke-width="1.2" stroke-linecap="round"><path d="M240 150 L190 205 L128 226 L66 310 L20 330"/><path d="M240 150 L292 196 L318 262 L339 280"/><path d="M240 150 L226 88 L248 30 L240 0"/><path d="M240 150 L196 120 L150 128 L98 84 L60 90"/><path d="M190 205 L206 292 L178 372 L190 450"/><path d="M128 226 L112 300 L70 380"/><path d="M240 150 L276 232 L254 318"/><path d="M206 292 L260 340 L300 420"/><path d="M226 172 L214 160 M250 140 L262 128 M232 140 L244 160" stroke-width=".7"/><circle cx="240" cy="150" r="6"/></g><g fill="rgba(255,255,255,.07)"><path d="M240 150 L190 205 L206 292 L276 232 Z"/><path d="M240 150 L196 120 L226 88 Z"/></g></svg>';
    const el = document.createElement('div'); el.className = 'qt-crack'; el.style.backgroundImage = 'url("data:image/svg+xml;utf8,' + encodeURIComponent(svg) + '")'; fx.appendChild(el);
    add('qt-deadpx', 2, el => { el.style.left = R(8, 92) + '%'; });
  }
  if (fxT.includes('HACK') || fxT.includes('GLITCH')) {
    add('qt-scan', 1, () => {});
    const glitch = () => { frame.classList.add('qt-glitching'); setTimeout(() => frame.classList.remove('qt-glitching'), 700); setTimeout(glitch, R(3500, 9000)); };
    setTimeout(glitch, R(1500, 4000));
  }
  const gl = $('.qt-overlay-glitch'); if (gl) setInterval(() => { gl.classList.add('is-visible'); setTimeout(() => gl.classList.remove('is-visible'), R(150, 600)); }, R(4000, 9000));

  // ---- DRAFT: owner types something, hesitates, deletes it
  async function playDraft() {
    const f = $('.qt-input-field[data-draft]'); if (!f || f.dataset.busy) return; f.dataset.busy = '1';
    const out = $('.qt-input-typed', f), text = f.dataset.draft; if (!out) { delete f.dataset.busy; return; } f.classList.add('is-typing');
    for (let i = 1; i <= text.length; i++) { out.textContent = text.slice(Math.max(0, i - 34), i); await wait(R(55, 140)); }
    await wait(1900);
    for (let i = text.length; i >= 0; i--) { out.textContent = text.slice(Math.max(0, i - 34), i); await wait(28); }
    f.classList.remove('is-typing'); delete f.dataset.busy;
  }
  const df = $('.qt-input-field[data-draft]'); if (df) df.addEventListener('click', playDraft);

  // ---- DEAD: phone dies after the last text; tap the black screen to see it flicker back
  function die(delay) {
    const d = $('.qt-dead'); if (!d || !fxT.includes('DEAD')) return;
    setTimeout(() => { d.classList.add('is-on'); requestAnimationFrame(() => d.classList.add('is-vis')); }, delay);
    d.onclick = () => { d.classList.remove('is-vis'); setTimeout(() => { d.classList.remove('is-on'); die(3500); }, 400); };
  }

  // ---- live reveal: newest texts arrive one by one
  async function startReveal() {
    if (revealStarted) return; revealStarted = true;
    const lives = $$('.qt-live');
    if (frame.dataset.live === '1' && lives.length) {
      lives.forEach(l => l.classList.add('is-hidden')); toBottom();
      await wait(700);
      for (const l of lives) {
        const side = l.dataset.side; let dots = null;
        if (side !== 'center') { dots = document.createElement('div'); dots.className = 'qt-row qt-row--' + side; dots.innerHTML = '<div class="qt-dots"><i></i><i></i><i></i></div>'; l.parentNode.insertBefore(dots, l); toBottom(); }
        await wait(side === 'right' ? R(700, 1200) : R(1200, 2200));
        if (dots) dots.remove(); l.classList.remove('is-hidden'); toBottom(); if (l.dataset.buzz === '1') buzz();
        await wait(350);
      }
    }
    if (df) setTimeout(playDraft, 1200);
    die(df ? 8000 : 3000);
  }

  // ---- TXTT: typing indicator -> reveal messages -> loop (only while on screen)
  const toMs = (raw, fb) => { const n = parseInt(raw, 10); return isFinite(n) ? (n <= 600 ? n * 1000 : n) : fb; };
  const inView = (el, sc) => { if (!el || !sc) return false; const a = el.getBoundingClientRect(), b = sc.getBoundingClientRect(); return a.bottom > b.top + 20 && a.top < b.bottom - 20 && b.height > 0; };
  function setTyping(row, speakerKey, avatar) {
    const own = speakerKey && speakerKey === ownerKey;
    row.classList.toggle('qt-row--right', !!own); row.classList.toggle('qt-row--left', !own);
    const av = $('[data-role="txtt-typing-avatar"]', row); if (av && avatar) av.src = avatar;
    const ti = $('[data-role="txtt-typing-img"]', row); if (ti) ti.style.transform = own ? 'scaleX(-1)' : '';
  }
  function initBlock(block) {
    const row = $('[data-role="txtt-typing-row"]', block), anchor = $('[data-role="txtt-anchor"]', block) || block;
    const wraps = $$('[data-role="txtt-message"]', block); if (!row) return;
    const typingMs = toMs(block.dataset.typingMs, 60000), interMs = toMs(block.dataset.interMessageMs, 30000), lastMs = toMs(block.dataset.messageMs, 180000);
    const sKey = block.dataset.initialSpeakerKey || ownerKey, sAva = block.dataset.initialAvatarSrc || '';
    let timers = [], running = false;
    const clear = () => { timers.forEach(clearTimeout); timers = []; };
    const later = (fn, ms) => timers.push(setTimeout(fn, ms));
    function reset() { clear(); wraps.forEach(w => w.style.display = 'none'); row.style.display = 'flex'; block.insertBefore(row, block.firstChild); setTyping(row, sKey, sAva); }
    function step(i) {
      if (!running) return; wraps[i].style.display = 'block'; if (wraps[i].dataset.speakerKey !== ownerKey) buzz();
      const next = i + 1;
      if (next < wraps.length) { setTyping(row, wraps[next].dataset.speakerKey || '', wraps[next].dataset.avatarSrc || ''); row.style.display = 'flex'; wraps[i].parentNode.insertBefore(row, wraps[i].nextSibling); later(() => step(next), toMs(wraps[i].dataset.delayMs, interMs)); }
      else { row.style.display = 'none'; later(() => { if (!scroller || inView(block, scroller)) loop(); else { running = false; reset(); } }, toMs(wraps[i].dataset.delayMs, lastMs)); }
    }
    function loop() { reset(); running = true; if (!wraps.length) { later(() => { row.style.display = 'none'; later(loop, 30000); }, 30000); return; } later(() => { setTyping(row, wraps[0].dataset.speakerKey || '', wraps[0].dataset.avatarSrc || ''); step(0); }, typingMs); }
    function tick() { if (!scroller) return; const v = inView(anchor, scroller); if (v && !running) loop(); else if (!v && running) { running = false; reset(); } }
    if (scroller) { scroller.addEventListener('scroll', tick, { passive: true }); setTimeout(tick, 80); } else loop();
  }
  $$('.qt-txtt-block[data-txtt-id]').forEach(initBlock);

  toBottom(); setTimeout(toBottom, 250);
  if (!($('.qt-screen.is-active[data-screen="lock"]'))) {
    const hasScr = s => !!s && $$('.qt-screen').some(el => el.dataset.screen === s);
    const want = frame.dataset.start || '';
    const base = want ? appOfScreen(want) : '';
    const target = hasScr(want) ? want : (hasScr(base) ? base : (!$('.qt-screen.is-active') ? (hasScr('apps') ? 'apps' : 'chat') : ''));
    if (target) {
      stack.length = 0;
      stack.push('apps');
      if (base && base !== target && base !== 'apps' && hasScr(base)) stack.push(base);
      show(target);
    } else {
      const cur = $('.qt-screen.is-active');
      if (cur && cur.dataset.screen) reportScreen(cur.dataset.screen);
    }
  }
  { const av = $('.qt-screen.is-active [data-autoview]'); if (av) setTimeout(() => av.click(), 300); }
  if ($('.qt-screen.is-active[data-screen="chat"]')) startReveal();
  else if ($('.qt-screen.is-active[data-screen="lock"]')) { [400, 1500].forEach(t => setTimeout(buzz, t)); }
  try { parent.postMessage({ type: PHX.ready, id: PHX.id }, '*'); } catch (e) {}
}

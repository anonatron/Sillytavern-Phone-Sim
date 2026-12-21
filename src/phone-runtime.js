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
  const hash32 = str => { const s = String(str || ''); let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; } return ('00000000' + h.toString(16)).slice(-8); };
  // Hide broken custom icon / widget images so the emoji fallback shows (no inline onerror).
  const hideBrokenImg = t => {
    if (!t || !t.dataset) return;
    if (t.dataset.iconImg || t.dataset.fallbackHide) {
      if (t.style) t.style.display = 'none';
      t.hidden = true;
      if (typeof t.setAttribute === 'function') t.setAttribute('hidden', '');
    }
  };
  document.addEventListener('error', ev => hideBrokenImg(ev && ev.target), true);
  $$('img[data-icon-img],img[data-fallback-hide]').forEach(im => {
    if (im && im.complete === true && im.naturalWidth === 0) hideBrokenImg(im);
  });
  // Optional zero-asset Web Audio micro-sounds (default OFF; gated on sounds === true, !dnd, user gesture, AudioContext).
  let soundsOn = PHX.sounds === true || frame.dataset.sounds === '1';
  let hadGesture = false;
  let audioCtx = null;
  const markGesture = ev => { if (!ev || ev.isTrusted === false) return; hadGesture = true; };
  ['pointerdown', 'keydown', 'click'].forEach(tp => document.addEventListener(tp, markGesture, true));
  const TONES = {
    tap: [[520, 0.028, 'triangle', 0.025]],
    send: [[440, 0.05, 'sine', 0.035], [660, 0.07, 'sine', 0.03]],
    receive: [[620, 0.06, 'sine', 0.035], [480, 0.08, 'sine', 0.03]],
    lock: [[320, 0.05, 'triangle', 0.03], [220, 0.06, 'triangle', 0.025]],
    notify: [[587, 0.07, 'sine', 0.035], [880, 0.09, 'sine', 0.03]],
  };
  const playSound = kind => {
    if (soundsOn !== true || frame.dataset.dnd === '1' || !hadGesture) return;
    try {
      const AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
      if (typeof AC !== 'function') return;
      if (!audioCtx || audioCtx.state === 'closed') audioCtx = new AC();
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') Promise.resolve(audioCtx.resume()).catch(() => {});
      const seq = TONES[kind] || TONES.tap;
      let at = audioCtx.currentTime || 0;
      seq.forEach(([freq, dur, type, vol]) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, at);
        gain.gain.setValueAtTime(vol, at);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(at);
        osc.stop(at + dur + 0.01);
        at += dur;
      });
    } catch (e) { /* audio blocked or unsupported */ }
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => {
      const ctxToClose = audioCtx;
      audioCtx = null;
      if (ctxToClose && ctxToClose.state !== 'closed' && typeof ctxToClose.close === 'function') {
        try { Promise.resolve(ctxToClose.close()).catch(() => {}); } catch (e) { /* ignore */ }
      }
    }, { once: true });
  }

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
    if (!name || name === 'apps' || name === 'lock' || name === 'phxsearch') return '';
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
    if (g !== 'lock' && $('.qt-screen.is-active[data-screen="lock"]')) return;
    playSound('tap');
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

  // ---- in-phone Settings app & Control Center sliders
  const applyLookVar = (k, v) => {
    const n = Number(v); if (!isFinite(n)) return;
    const setVar = (name, val) => {
      if (frame.style && frame.style.setProperty) frame.style.setProperty(name, val);
      if (document.documentElement && document.documentElement.style && document.documentElement.style.setProperty) document.documentElement.style.setProperty(name, val);
    };
    if (k === 'textSize') setVar('--phx-fs', String(Math.min(1.8, Math.max(0.8, n))));
    if (k === 'frost') { const fr = Math.min(0.9, Math.max(0, n)); setVar('--phx-frost', String(fr)); setVar('--phx-blur', Math.round(8 + fr * 14) + 'px'); }
  };
  const isLockActive = () => !!$('.qt-screen.is-active[data-screen="lock"]');
  document.addEventListener('input', e => {
    const r = e.target && e.target.closest && e.target.closest('[data-cc-range]');
    if (r && !isLockActive()) applyLookVar(r.dataset.ccRange, r.value);
  });
  document.addEventListener('change', e => {
    const r = e.target && e.target.closest && e.target.closest('[data-cc-range]');
    if (r) { if (isLockActive()) { toast('Unlock phone first'); return; } const v = Number(r.value); applyLookVar(r.dataset.ccRange, v); post('setting', { key: 'phoneLook.' + r.dataset.ccRange, value: v }); return; }
    const t = e.target.closest('[data-set]'); if (!t || isLockActive()) return;
    const val = t.type === 'checkbox' ? t.checked : (t.type === 'number' || t.type === 'range') ? Number(t.value) : t.value;
    if (t.dataset.set === 'phoneLook.sounds') {
      soundsOn = !!val;
      frame.dataset.sounds = soundsOn ? '1' : '0';
      $$('[data-act="cc-toggle"][data-k="sounds"]').forEach(b => b.classList.toggle('is-on', soundsOn));
    }
    if (t.dataset.set === 'phoneLook.textSize') applyLookVar('textSize', val);
    if (t.dataset.set === 'phoneLook.frost') applyLookVar('frost', val);
    post('setting', { key: t.dataset.set, value: val });
  });
  const ncHiddenWhileLocked = () => {
    const ls = $('.qt-screen.is-active[data-screen="lock"]');
    return !!(ls && (ls.dataset.hasPasscode === '1' || frame.dataset.dnd === '1'));
  };
  const setNcTab = (nc, tab) => {
    if (!nc) return;
    if (tab === 'nc' && ncHiddenWhileLocked()) { toast('Unlock to view notifications'); return; }
    nc.dataset.ncView = tab;
    $$('[data-nc-tab]', nc).forEach(b => b.classList.toggle('is-on', b.dataset.ncTab === tab));
    $$('[data-nc-pane]', nc).forEach(p => p.classList.toggle('is-on', p.dataset.ncPane === tab));
    const markBtn = $('[data-act="nc-markall"]', nc);
    if (markBtn) markBtn.hidden = (tab !== 'nc') || isLockActive();
  };
  const syncNcEmpty = nc => {
    if (!nc) return;
    let total = 0;
    $$('[data-nc-section]', nc).forEach(sec => {
      const n = $$('.qt-nc-row', sec).length;
      sec.hidden = n === 0;
      total += n;
    });
    const emp = $('.qt-nc-empty', nc);
    if (emp) emp.hidden = total > 0;
  };
  const finishUnlock = (code, notifyHost, needRefresh) => {
    playSound('lock');
    if (interactive && notifyHost) post('devicestate', { patch: { locked: false }, code: code || '', refresh: !!needRefresh });
    const want = frame.dataset.start || '';
    const dst = (want && want !== 'lock' && $$('.qt-screen').some(s => s.dataset.screen === want)) ? want : 'chat';
    stack.length = 0;
    if (interactive && needRefresh) {
      $$('.qt-folder-pop').forEach(p => p.remove());
      $$('.qt-screen').forEach(s => s.classList.toggle('is-active', s.dataset.screen === dst));
      stack.push(dst);
      return;
    }
    show(dst);
    const nc = $('.qt-nc');
    if (nc) {
      $$('[data-act="cc-toggle"],[data-act="cc-launcher"],[data-cc-range]', nc).forEach(el => { el.disabled = false; if (el.removeAttribute) el.removeAttribute('disabled'); });
      const markBtn = $('[data-act="nc-markall"]', nc);
      if (markBtn) markBtn.hidden = (nc.dataset.ncView || 'nc') !== 'nc';
    }
  };
  const tryUnlock = () => {
    const ls = $('.qt-screen[data-screen="lock"]');
    if (ls && ls.dataset.hasPasscode === '1') {
      const inp = $('[data-lock-input]', ls);
      const err = $('[data-lock-err]', ls);
      const code = inp ? String(inp.value || '').trim() : '';
      if (hash32('phx-pin:' + code) !== ls.dataset.passHash) {
        if (err) err.textContent = 'Wrong passcode';
        if (inp) inp.value = '';
        buzz();
        return;
      }
      if (err) err.textContent = '';
      if (inp) inp.value = '';
      finishUnlock(code, true, true);
      return;
    }
    finishUnlock('', true, frame.dataset.dnd === '1');
  };

  // ---- actions
  const LOCK_ALLOWED_ACTS = new Set(['unlock', 'nc', 'cc', 'cc-lock', 'answer', 'decline', 'hangup']);
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (!a) return; const act = a.dataset.act;
    if (isLockActive() && !LOCK_ALLOWED_ACTS.has(act)) {
      if (act === 'cc-toggle' || act === 'cc-launcher' || act === 'nc-markall' || act === 'nc-dismiss') toast('Unlock phone first');
      return;
    }
    if (act === 'setaction') { post('setaction', { a: a.dataset.a }); return; }
    if (act === 'editgroup') { post('editgroup', { title: a.dataset.title || '' }); return; }
    if (act === 'older') { $$('.qt-oldwrap').forEach(w => w.classList.add('is-shown')); a.remove(); if (scroller) scroller.scrollTop = 0; }
    if (act === 'unlock') { tryUnlock(); return; }
    if (act === 'signin') { a.textContent = 'Verifying…'; setTimeout(() => a.closest('.qt-work').classList.add('is-in'), 1100); }
    if (act === 'like') { const on = a.classList.toggle('is-on'); const n = +a.dataset.n + (on ? 1 : 0);
      if (a.closest('.qs-acts')) { a.textContent = on ? '♥' : '♡'; const l = $('[data-likes]', a.closest('.qs-post')); if (l) l.textContent = n.toLocaleString() + ' ' + (l.dataset.likesLabel || 'likes'); }
      else a.textContent = (on ? '♥ ' : '♡ ') + n.toLocaleString();
      if (on && interactive) { const pp = a.closest('.qs-post,.qa-item,.qa-detail'); const who = pp && $('.qs-head > b', pp); let what = pp && $('.qs-cap,.qs-media,.qa-title', pp); if (what) { what = what.cloneNode(true); what.querySelectorAll('.qs-heart,b').forEach(x => x.remove()); what = what.textContent.trim(); } post('action', { minor: true, text: 'liked ' + (who ? who.textContent + "'s post" : 'a post') + (what ? ' ("' + what.slice(0, 60) + '")' : '') }); } }
    if (act === 'dbl') { const p = a.closest('.qs-post'), h = $('.qs-heart', a), lk = p && $('[data-act="like"]', p); if (h) { h.classList.remove('is-on'); void h.offsetWidth; h.classList.add('is-on'); } if (lk && !lk.classList.contains('is-on')) lk.click(); }
    if (act === 'comments') { const c = $('.qs-comments', a.closest('.qs-post')); if (c) c.classList.toggle('is-on'); else toast('No comments yet'); }
    if (act === 'share') { const sl = a.dataset.shareLabel || ''; toast(sl ? 'Copied from ' + sl : 'Link copied'); if (interactive) post('action', { minor: true, app: a.dataset.shareApp || '', appLabel: sl, text: 'shared "' + (a.dataset.text || '').slice(0, 80) + '"' + (sl ? ' from ' + sl : '') }); }
    if (act === 'accept') { if (a.classList.contains('is-done')) return; a.classList.add('is-done'); a.textContent = '✔ Accepted'; toast('Posting accepted');
      const box = $('[data-accepted]'); if (box) { if (!box.dataset.has) { box.innerHTML = ''; box.dataset.has = 1; } const d = document.createElement('div'); d.className = 'qa-item'; d.innerHTML = '<div class="qa-main"><div class="qa-title">✔ ' + escH(a.dataset.text || '') + '</div><div class="qa-sub">Accepted just now</div></div>'; box.appendChild(d); }
      if (interactive) post('action', { minor: true, text: 'accepted the posting "' + (a.dataset.text || '') + '"' }); }
    if (act === 'nc' || act === 'cc') {
      const nc = $('.qt-nc'); if (!nc) return;
      const want = act === 'cc' ? 'cc' : 'nc';
      if (nc.classList.contains('is-on') && (a.closest('.qt-nc-head') || nc.dataset.ncView === want)) nc.classList.remove('is-on');
      else {
        if (want === 'nc' && ncHiddenWhileLocked()) { toast('Unlock to view notifications'); return; }
        setNcTab(nc, want); nc.classList.add('is-on');
      }
      playSound('tap');
      return;
    }
    if (act === 'nc-open') {
      const nc = $('.qt-nc'); if (nc) nc.classList.remove('is-on');
      if ($('.qt-screen.is-active[data-screen="lock"]')) return;
      if (a.dataset.ckey && interactive && !a.dataset.goScreen) post('openchat', { target: a.dataset.ckey });
      else if (a.dataset.goScreen) show(a.dataset.goScreen);
      return;
    }
    if (act === 'nc-dismiss') {
      const nc = $('.qt-nc');
      const row = a.closest('.qt-nc-row'); if (row) row.remove();
      syncNcEmpty(nc);
      if (interactive && a.dataset.nid) post('devicestate', { dismissNotif: a.dataset.nid });
      return;
    }
    if (act === 'nc-markall') {
      const nc = $('.qt-nc');
      const dismissIds = [];
      if (nc) {
        $$('.qt-nc-row', nc).forEach(r => {
          const nid = r.dataset && r.dataset.nid;
          if (nid && /^(?:msg|call|alert):/.test(nid)) dismissIds.push(nid);
          r.remove();
        });
        syncNcEmpty(nc);
      }
      if (interactive) post('markallread', { includeShared: true, dismissIds });
      toast('All marked read');
      return;
    }
    if (act === 'cc-toggle') {
      const k = a.dataset.k;
      const on = a.classList.toggle('is-on');
      if (k === 'sounds') { soundsOn = on; frame.dataset.sounds = on ? '1' : '0'; $$('[data-set="phoneLook.sounds"]').forEach(el => { el.checked = on; }); if (on) playSound('tap'); post('setting', { key: 'phoneLook.sounds', value: on }); return; }
      if (k === 'dnd' || k === 'airplane') { frame.dataset[k] = on ? '1' : '0'; playSound('tap'); post('devicestate', { patch: { [k]: on }, refresh: true }); }
      return;
    }
    if (act === 'cc-lock') {
      const nc = $('.qt-nc'); if (nc) nc.classList.remove('is-on');
      playSound('lock');
      if ($$('.qt-screen').some(s => s.dataset.screen === 'lock')) show('lock', false);
      if (interactive) post('devicestate', { patch: { locked: true }, refresh: true });
      return;
    }
    if (act === 'cc-launcher' || act === 'home-launcher') {
      const v = a.dataset.v;
      if (v !== 'grid' && v !== 'folders' && v !== 'list') return;
      frame.dataset.launcher = v;
      if (interactive) post('homelayout', { patch: { launcher: v }, refresh: true });
      return;
    }
    if (act === 'home-edit') {
      const hs = a.closest('.qt-screen') || $('.qt-screen[data-screen="apps"]');
      const panel = hs && $('[data-edit-panel]', hs);
      if (hs && panel) { const on = !hs.classList.contains('is-editing'); hs.classList.toggle('is-editing', on); panel.hidden = !on; }
      return;
    }
    if (act === 'home-widget') {
      const panel = a.closest('[data-edit-panel]'); if (!panel || !a.dataset.w) return;
      let list = []; try { list = JSON.parse(panel.dataset.widgets || '[]'); } catch (e2) { list = []; }
      const set = new Set(Array.isArray(list) ? list : []);
      if (set.has(a.dataset.w)) set.delete(a.dataset.w); else set.add(a.dataset.w);
      const next = Array.from(set); panel.dataset.widgets = JSON.stringify(next); a.classList.toggle('is-on', set.has(a.dataset.w));
      if (interactive) post('homelayout', { patch: { widgets: next }, refresh: true });
      return;
    }
    if (act === 'home-dock') {
      const panel = a.closest('[data-edit-panel]'); if (!panel || !a.dataset.app) return;
      let list = []; try { list = JSON.parse(panel.dataset.dock || '[]'); } catch (e2) { list = []; }
      const arr = Array.isArray(list) ? list.slice() : [];
      const idx = arr.indexOf(a.dataset.app);
      if (idx >= 0) arr.splice(idx, 1);
      else if (arr.length < 5) arr.push(a.dataset.app);
      else { toast('Dock holds up to 5 apps'); return; }
      panel.dataset.dock = JSON.stringify(arr); a.classList.toggle('is-on', arr.includes(a.dataset.app));
      if (interactive) post('homelayout', { patch: { dock: arr }, refresh: true });
      return;
    }
    if (act === 'home-reset') { if (interactive) post('setaction', { a: 'homereset' }); return; }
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
    if (act === 'block') { const on = a.classList.toggle('is-on'); a.innerHTML = on ? '✅<small>Unblock</small>' : '🚫<small>Block</small>'; $$('.qt-li[data-cid]').forEach(li => { if (li.dataset.cid === a.dataset.cid) li.classList.toggle('is-blocked', on); }); if (interactive && a.dataset.cid) post('devicestate', { block: { cid: a.dataset.cid, on } }); }
    if (act === 'dial') { call.open(a.dataset.name, a.dataset.ava, '', 'dial'); if (interactive && a.dataset.cid) post('call', { cid: a.dataset.cid }); }
    if (act === 'opencall') { const c = a.closest('.qt-call'); call.open(c.dataset.name, c.dataset.ava, c.dataset.transcript, 'ring', c); }
    if (act === 'answer') call.answer(); if (act === 'decline') call.end('Call declined'); if (act === 'hangup') call.end();
  });
  $$('.qt-unsent').forEach(u => u.addEventListener('click', () => { if (!u.dataset.ghost || $('.qt-ghost', u)) return; const g = document.createElement('span'); g.className = 'qt-ghost'; g.textContent = u.dataset.ghost; u.appendChild(g); }));

  // ---- home screen folders: tap a folder to open it; drag apps to reorder, hold one over another for 750 ms to make a folder
  const grid = $('.qt-grid[data-home]');
  if (grid) {
    const homeScr = grid.closest('.qt-screen');
    const tiles = Object.create(null); $$('.qt-tiles .qt-app[data-hid]').forEach(t => { tiles[t.dataset.hid.slice(2)] = t; });
    let model = []; try { model = JSON.parse(grid.dataset.home || '[]'); } catch (e) { model = []; }
    const HOLD = 750;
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
      f.apps.slice(0, 9).forEach(id => { const t = tiles[id]; if (!t) return; const src = $('.qt-app-ic', t); const m = document.createElement('i'); m.style.background = src.style.background; const im = $('img', src); if (im && im.cloneNode) m.appendChild(im.cloneNode(true)); const fb = document.createElement('span'); fb.className = 'qt-app-ic-fb'; fb.textContent = src.textContent; m.appendChild(fb); ic.appendChild(m); });
      const lb = document.createElement('div'); lb.className = 'qt-app-lb'; lb.textContent = f.name; d.append(ic, lb);
      const fc = folderCounts(f); paintBadge(d, fc.n, fc.sharedOnly);
      return d;
    };
    const isFoldersMode = () => (grid.dataset.launcher || frame.dataset.launcher || 'folders') === 'folders';
    const syncEditFolders = () => {
      if (!homeScr) return;
      const box = $('.qt-edit-folders', homeScr);
      const wrap = $('[data-edit-folders-wrap]', homeScr);
      if (!box) return;
      box.innerHTML = '';
      let count = 0;
      model.forEach((x, i) => {
        if (!x || typeof x === 'string' || !Array.isArray(x.apps)) return;
        count++;
        const row = document.createElement('div'); row.className = 'qt-edit-frow';
        const sp = document.createElement('span'); sp.textContent = (x.name || 'Folder') + ' (' + x.apps.length + ')';
        const rb = document.createElement('button'); rb.type = 'button'; rb.className = 'qt-echip'; rb.dataset.act = 'home-rename'; rb.dataset.i = String(i); rb.textContent = 'Rename';
        const db = document.createElement('button'); db.type = 'button'; db.className = 'qt-echip'; db.dataset.act = 'home-dissolve'; db.dataset.i = String(i); db.textContent = 'Dissolve';
        row.append(sp, rb, db);
        box.appendChild(row);
      });
      if (wrap) wrap.hidden = count === 0;
    };
    const render = () => {
      grid.innerHTML = '';
      if (isFoldersMode()) {
        model.forEach((x, i) => { if (typeof x === 'string') { if (tiles[x]) grid.appendChild(tiles[x].cloneNode(true)); } else grid.appendChild(folderTile(x, i)); });
      } else {
        const addFlat = id => { if (!tiles[id]) return; const cp = tiles[id].cloneNode(true); if (typeof cp.removeAttribute === 'function') cp.removeAttribute('data-hid'); grid.appendChild(cp); };
        model.forEach(x => { if (typeof x === 'string') addFlat(x); else if (x && Array.isArray(x.apps)) x.apps.forEach(addFlat); });
      }
      syncEditFolders();
    };
    const closeFolder = () => $$('.qt-folder-pop').forEach(p => p.remove());
    const openFolder = (i, rename) => {
      if (isLockActive()) return;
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
    document.addEventListener('click', e => {
      if (justDragged) { e.stopPropagation(); e.preventDefault(); justDragged = false; return; }
      const rn = e.target.closest('[data-act="home-rename"]');
      if (rn && interactive) { e.stopPropagation(); if (!isLockActive()) openFolder(+rn.dataset.i, true); return; }
      const ds = e.target.closest('[data-act="home-dissolve"]');
      if (ds && interactive) {
        e.stopPropagation();
        if (isLockActive()) return;
        const idx = +ds.dataset.i; const fl = model[idx];
        if (fl && typeof fl !== 'string' && Array.isArray(fl.apps)) {
          model.splice(idx, 1, ...fl.apps);
          render();
          post('homelayout', { layout: model, refresh: true });
        }
        return;
      }
      const f = e.target.closest('[data-folder]'); if (f && grid.contains(f) && !isLockActive()) openFolder(+f.dataset.folder);
    }, true);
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
        if (isLockActive()) return;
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
      window.addEventListener('blur', () => { clearTimeout(pressT); pend = null; if (drag) finish(false); });
    }
  }

  // ---- app tabs & NC tabs
  document.addEventListener('click', e => {
    const nt = e.target.closest('[data-nc-tab]'); if (nt) { setNcTab(nt.closest('.qt-nc'), nt.dataset.ncTab); return; }
    const t = e.target.closest('[data-tab]'); if (!t) return; const bar = t.parentNode; $$('[data-tab]', bar).forEach(x => x.classList.toggle('is-on', x === t));
    const scr = t.closest('.qt-screen') || t.closest('.qt-nc'); if (scr) $$('[data-pane]', scr).forEach(p => p.classList.toggle('is-on', p.dataset.pane === t.dataset.tab));
  });
  // ---- POV-scoped in-phone global search (0-token, pre-filtered index)
  let gsIndex = null, gsKind = '';
  const runGlobalSearch = scr => {
    if (!scr) return;
    if (gsIndex === null) { try { gsIndex = JSON.parse(scr.dataset.searchIndex || '[]'); } catch (e) { gsIndex = []; } }
    const inp = $('[data-gsearch]', scr), out = $('[data-gsearch-out]', scr);
    if (!out) return;
    const q = inp ? String(inp.value || '').trim().toLowerCase() : '';
    out.innerHTML = '';
    if (!q) { const h = document.createElement('div'); h.className = 'qt-hint'; h.textContent = 'Type to search this phone.'; out.appendChild(h); return; }
    const hits = [];
    for (let i = 0; i < gsIndex.length && hits.length < 40; i++) {
      const it = gsIndex[i];
      if (!it || (gsKind && it.kind !== gsKind)) continue;
      if (((it.title || '') + ' ' + (it.snippet || '') + ' ' + (it.app || '')).toLowerCase().includes(q)) hits.push(it);
    }
    if (!hits.length) { const h = document.createElement('div'); h.className = 'qt-hint'; h.textContent = 'No matches on this phone.'; out.appendChild(h); return; }
    hits.forEach(it => {
      const row = document.createElement('div'); row.className = 'qt-gs-row';
      if (it.ckey && interactive && !it.go) { row.dataset.act = 'openchat'; row.dataset.ckey = it.ckey; }
      else if (it.go) row.dataset.go = it.go;
      const ic = document.createElement('span'); ic.className = 'qt-gs-ic'; ic.textContent = it.icon || '•';
      const main = document.createElement('div'); main.className = 'qt-gs-main';
      const sm = document.createElement('small'); sm.textContent = it.app || '';
      const b = document.createElement('b'); b.textContent = it.title || '';
      const dv = document.createElement('div'); dv.textContent = it.snippet || '';
      main.appendChild(sm); main.appendChild(b); if (it.snippet) main.appendChild(dv);
      row.appendChild(ic); row.appendChild(main);
      out.appendChild(row);
    });
  };
  document.addEventListener('input', e => { const g = e.target && e.target.closest && e.target.closest('[data-gsearch]'); if (g) runGlobalSearch(g.closest('.qt-screen')); });
  document.addEventListener('click', e => { const c = e.target.closest('[data-gs-kind]'); if (!c) return; gsKind = c.dataset.gsKind || ''; $$('[data-gs-kind]', c.parentNode).forEach(x => x.classList.toggle('is-on', x === c)); runGlobalSearch(c.closest('.qt-screen')); });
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
      const tld = String(PHX.tld || frame.dataset.tld || '.com');
      if (interactive) post('search', { app: s.dataset.search, q }); else if (out) setTimeout(() => { out.innerHTML = '<div class="qb-result"><small>www.search' + escH(tld) + '</small><b>' + escH(q) + '</b><div>About 1,240,000 results. Nothing useful on the first page.</div></div>'; }, 700); }
    const li = e.target.closest && e.target.closest('[data-lock-input]'); if (li && e.key === 'Enter') { e.preventDefault(); tryUnlock(); }
    const c = e.target.closest && e.target.closest('[data-compose]'); if (c && e.key === 'Enter') { const b = c.parentNode.querySelector('[data-act="post"]'); if (b) b.click(); }
    if (e.target.classList && e.target.classList.contains('qt-input-real') && e.key === 'Enter') sendText();
  });
  document.addEventListener('focusout', e => { const n = e.target.closest && e.target.closest('[data-note]'); if (n) post('note', { app: n.dataset.note, key: n.dataset.key, title: n.dataset.title, body: n.innerText }); });
  function sendText() {
    if (!scroller || isLockActive()) return;
    const inp = $('.qt-input-real'); const t = inp && inp.value.trim(); if (!t) return; inp.value = '';
    const row = document.createElement('div'); row.className = 'qt-row qt-row--right qt-sending'; row.innerHTML = '<div class="qt-bubble"><div class="qt-text">' + escH(t) + '</div></div>';
    const meta = document.createElement('div'); meta.className = 'qt-row-meta qt-row-meta--right'; meta.textContent = 'Sending…';
    scroller.appendChild(row); scroller.appendChild(meta); toBottom(); playSound('send'); post('send', { text: t });
  }
  // custom apps run in a sandbox that SillyTavern's image headers block: pictures from SillyTavern are fetched here and handed over as data
  const IMG_CACHE = new Map();
  const MAX_IMG_CACHE = 48;
  const MAX_IMG_BYTES = 8 * 1024 * 1024;
  const MAX_ALLOW_IMGS = 500;
  const RASTER_EXT = /\.(?:png|jpe?g|gif|webp|avif|bmp)$/i;
  const RASTER_MIME = /^image\/(?!svg)(?:png|jpe?g|gif|webp|avif|bmp)(?:\s*;|$)/i;
  const RASTER_DATA = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,/i;
  const BAD_IMG_RAW = /[\x00-\x1f\x7f]|\\|\.\.|%(?:2e|2f|5c|00|25(?:2e|2f|5c|00))/i;
  function expectedParentOrigin() {
    let o = '';
    try { if (typeof window !== 'undefined' && window.origin && window.origin !== 'null') o = window.origin; } catch (e) {}
    if (!o) { try { if (typeof location !== 'undefined' && location.origin && location.origin !== 'null') o = location.origin; } catch (e) {} }
    if (!o) { try { if (parent && parent.location && parent.location.origin && parent.location.origin !== 'null') o = parent.location.origin; } catch (e) {} }
    return o;
  }
  function detectRasterMime(bytes) {
    if (!bytes || !bytes.length) return '';
    const n = bytes.length;
    if (n >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
    if (n >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (n >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) return 'image/gif';
    if (n >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
    if (n >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
      const br = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
      if (br === 'avif' || br === 'avis' || br === 'mif1') return 'image/avif';
    }
    if (n >= 14 && bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
    return '';
  }
  function encodeB64(bytes) {
    if (typeof btoa === 'function') {
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    }
    const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const b0 = bytes[i], b1 = i + 1 < bytes.length ? bytes[i + 1] : 0, b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
      const t = (b0 << 16) | (b1 << 8) | b2;
      out += abc[(t >> 18) & 63] + abc[(t >> 12) & 63] + (i + 1 < bytes.length ? abc[(t >> 6) & 63] : '=') + (i + 2 < bytes.length ? abc[t & 63] : '=');
    }
    return out;
  }
  function parseSafeSameOriginImg(url) {
    if (typeof url !== 'string' || !url || url.length > 2048 || !/^https?:/i.test(url)) return null;
    if (BAD_IMG_RAW.test(url)) return null;
    let u; try { u = new URL(url); } catch (e) { return null; }
    if (!u.origin || u.origin === 'null' || /^\/proxy(\/|$)/i.test(u.pathname)) return null;
    let decP = '', decS = '';
    try { decP = decodeURIComponent(u.pathname); decS = decodeURIComponent(u.search || ''); } catch (e) { return null; }
    if (/[\x00-\x1f\x7f\\%]|\.\./.test(decP) || /[\x00-\x1f\x7f\\%]|\.\./.test(decS)) return null;
    if (/\.svgz?(?:$|[?#&/])/i.test(decP) || /\.svgz?(?:$|[?#&/])/i.test(decS)) return null;
    if (u.pathname === '/thumbnail') {
      const f = u.searchParams.get('file') || '';
      if (!f || /[/\\]|\.\.|[\x00-\x1f\x7f%]/.test(f) || !RASTER_EXT.test(f)) return null;
    } else if (!RASTER_EXT.test(decP)) {
      return null;
    }
    const exp = expectedParentOrigin();
    return (exp && u.origin === exp) ? u : null;
  }
  function allowSet(appFrame) {
    if (!appFrame._allowImgs) {
      let arr = []; try { arr = JSON.parse(appFrame.dataset.allowImgs || '[]'); } catch (e) { arr = []; }
      appFrame._allowImgs = new Set(Array.isArray(arr) ? arr : []);
    }
    return appFrame._allowImgs;
  }
  function avatarSet(appFrame) {
    if (!appFrame._avatarImgs) {
      let arr = []; try { arr = JSON.parse((appFrame.dataset && appFrame.dataset.avatarImgs) || '[]'); } catch (e) { arr = []; }
      appFrame._avatarImgs = new Set(Array.isArray(arr) ? arr : []);
    }
    return appFrame._avatarImgs;
  }
  function appendAllowImg(appFrame, urls) {
    if (!appFrame) return;
    const set = allowSet(appFrame);
    const avas = avatarSet(appFrame);
    let changed = false;
    (Array.isArray(urls) ? urls : [urls]).forEach(raw => {
      const u = parseSafeSameOriginImg(raw);
      if (!u) return;
      if (set.has(u.href)) { set.delete(u.href); set.add(u.href); return; }
      while (set.size >= MAX_ALLOW_IMGS) {
        let victim = '';
        for (const cur of set) { if (!avas.has(cur)) { victim = cur; break; } }
        if (!victim) victim = set.values().next().value;
        if (!victim) break;
        set.delete(victim);
      }
      set.add(u.href); changed = true;
    });
    if (changed && appFrame.dataset) appFrame.dataset.allowImgs = JSON.stringify(Array.from(set));
  }
  function imgData(url, appFrame) {
    if (!appFrame) return Promise.resolve('');
    const u = parseSafeSameOriginImg(url);
    if (!u || !allowSet(appFrame).has(u.href)) return Promise.resolve('');
    const key = u.href;
    if (IMG_CACHE.has(key)) {
      const hit = IMG_CACHE.get(key);
      IMG_CACHE.delete(key);
      IMG_CACHE.set(key, hit);
      return hit;
    }
    const job = Promise.resolve().then(() => fetch(key, { redirect: 'error' })).then(async r => {
      if (!r || !r.ok || r.redirected || r.type === 'opaqueredirect') return '';
      let hdrType = '';
      if (r.headers && typeof r.headers.get === 'function') {
        const cl = Number(r.headers.get('content-length'));
        if (Number.isFinite(cl) && cl > MAX_IMG_BYTES) return '';
        hdrType = String(r.headers.get('content-type') || '').trim();
        if (hdrType && !RASTER_MIME.test(hdrType)) return '';
      }
      let bytes = null;
      let rawMime = hdrType;
      if (r.body && typeof r.body.getReader === 'function') {
        const reader = r.body.getReader();
        const chunks = [];
        let total = 0;
        while (true) {
          const step = await reader.read();
          if (!step || step.done) break;
          const v = step.value;
          const ch = v instanceof Uint8Array ? v : new Uint8Array(v.buffer || v, v.byteOffset || 0, v.byteLength != null ? v.byteLength : v.length);
          total += ch.byteLength;
          if (total > MAX_IMG_BYTES) { try { await reader.cancel(); } catch (e) {} return ''; }
          chunks.push(ch);
        }
        bytes = new Uint8Array(total);
        let off = 0;
        for (const ch of chunks) { bytes.set(ch, off); off += ch.byteLength; }
      } else if (typeof r.blob === 'function') {
        const b = await r.blob();
        if (!b || (Number.isFinite(b.size) && b.size > MAX_IMG_BYTES)) return '';
        rawMime = String(b.type || hdrType || '').trim();
        if (!RASTER_MIME.test(rawMime)) return '';
        const buf = await b.arrayBuffer();
        if (!buf || buf.byteLength > MAX_IMG_BYTES) return '';
        bytes = new Uint8Array(buf);
      } else {
        return '';
      }
      rawMime = String(rawMime || '').trim().toLowerCase();
      if (!RASTER_MIME.test(rawMime)) return '';
      const cleanMime = rawMime.split(';')[0].trim().replace(/^image\/jpg$/, 'image/jpeg');
      const sniffed = detectRasterMime(bytes);
      if (!sniffed || sniffed !== cleanMime) return '';
      const s = 'data:' + cleanMime + ';base64,' + encodeB64(bytes);
      return RASTER_DATA.test(s) ? s : '';
    }).catch(() => '').then(data => {
      if (!data && IMG_CACHE.get(key) === job) IMG_CACHE.delete(key);
      return data;
    });
    while (IMG_CACHE.size >= MAX_IMG_CACHE) IMG_CACHE.delete(IMG_CACHE.keys().next().value);
    IMG_CACHE.set(key, job);
    return job;
  }
  // track user interaction with nested custom-app iframes so onload scripts cannot spoof gestures
  const frameGestureAt = new WeakMap();
  const frameInteracted = new WeakSet();
  const markAppFrame = el => {
    if (el && el.tagName === 'IFRAME' && el.classList && el.classList.contains('qt-appframe')) {
      frameInteracted.add(el);
      frameGestureAt.set(el, Date.now());
    }
  };
  window.addEventListener('blur', () => { markAppFrame(document.activeElement); setTimeout(() => markAppFrame(document.activeElement), 0); });
  document.addEventListener('pointerdown', ev => { const f = ev && ev.target && ev.target.closest && ev.target.closest('iframe.qt-appframe'); if (f) markAppFrame(f); }, true);
  const hostGestureFor = appFrame => {
    const scr = appFrame.closest && appFrame.closest('.qt-screen');
    const visible = !!(!scr || (scr.classList && scr.classList.contains('is-active')));
    const focused = document.activeElement === appFrame;
    const interacted = frameInteracted.has(appFrame);
    const hasUa = !!(typeof navigator !== 'undefined' && navigator.userActivation);
    const ua = hasUa && navigator.userActivation.isActive === true;
    const at = frameGestureAt.get(appFrame) || 0;
    const recent = at > 0 && (Date.now() - at) <= 10000;
    const uaOk = visible && focused && interacted && ua;
    const activated = hasUa ? uaOk : (visible && interacted && recent);
    return { activated, focused, visible, interacted, userActivation: uaOk, hasUserActivationApi: hasUa, interactedAt: at };
  };
  const cleanGesture = g => {
    if (g === true) return { active: true, at: 0, ageMs: 0, type: '', seq: 0 };
    if (!g || typeof g !== 'object' || Array.isArray(g)) return { active: false, at: 0, ageMs: null, type: '', seq: 0 };
    return { active: g.active === true, at: Number.isFinite(Number(g.at)) ? Number(g.at) : 0, ageMs: g.ageMs != null && Number.isFinite(Number(g.ageMs)) ? Number(g.ageMs) : null, type: String(g.type || '').slice(0, 20), seq: Number.isFinite(Number(g.seq)) ? Math.round(Number(g.seq)) : 0 };
  };
  // messages from SillyTavern (replies) and from nested AI apps
  window.addEventListener('message', ev => {
    const d = ev.data; if (!d || typeof d !== 'object') return;
    if (d.phxImg || d.phxApp) {
      if (ev.origin !== 'null') return;
      const appFrame = $$('iframe.qt-appframe').find(f => f.contentWindow && f.contentWindow === ev.source);
      if (!appFrame) return;
      if (d.phxImg) { const src = ev.source; const reqUrl = d.phxImg; imgData(reqUrl, appFrame).then(data => { try { src.postMessage({ phxImgUrl: reqUrl, data }, '*'); } catch (e) { /* frame gone */ } }); return; }
      const kind = String(d.phxApp);
      const appId = appFrame.dataset.appid || '';
      if (!interactive) {
        if (kind === 'rpc' && typeof d.requestId === 'string' && d.requestId) {
          try { ev.source.postMessage({ phxAppRes: true, requestId: d.requestId.slice(0, 80), ok: false, code: 'inline_readonly', error: 'Open the pop-out phone to run interactive app actions.' }, '*'); } catch (e) { /* frame gone */ }
        }
        return;
      }
      const msg = { appId, kind, state: d.state, text: d.text, data: d.data, story: !!d.story };
      if (kind === 'rpc') {
        msg.requestId = typeof d.requestId === 'string' ? d.requestId.slice(0, 80) : '';
        msg.method = typeof d.method === 'string' ? d.method.slice(0, 80) : '';
        msg.payload = d.payload;
        msg.gesture = cleanGesture(d.gesture);
        msg.hostGesture = hostGestureFor(appFrame);
      } else if (kind === 'console') {
        const sec = String(d.section || '');
        msg.level = String(d.level || 'log').slice(0, 16);
        msg.message = String(d.message || '').slice(0, 600);
        msg.section = (sec === 'js' || sec === 'html' || sec === 'shim') ? sec : '';
        msg.line = Number(d.line) || 0;
        msg.col = Number(d.col) || 0;
        msg.stack = String(d.stack || '').slice(0, 1200);
      } else if (kind === 'schedule' || kind === 'unschedule') {
        msg.gesture = cleanGesture(d.gesture);
        msg.hostGesture = hostGestureFor(appFrame);
      }
      post('app', msg); return;
    }
    if (ev.source !== parent) return;
    if (d.phxAllowImg || d.phxRevokeImg || d.phxAppRes) {
      if (!ev.origin || ev.origin === 'null') return;
      const expOrigin = expectedParentOrigin();
      if (!expOrigin || ev.origin !== expOrigin) return;
      const targetId = String(d.appId || '');
      const appFrame = targetId ? $$('iframe.qt-appframe').find(f => f.dataset.appid === targetId) : null;
      if (!appFrame) return;
      if (d.phxRevokeImg) {
        appFrame._allowImgs = new Set();
        appFrame._avatarImgs = new Set();
        if (appFrame.dataset) { appFrame.dataset.allowImgs = '[]'; appFrame.dataset.avatarImgs = '[]'; }
        return;
      }
      if (d.phxAllowImg) { appendAllowImg(appFrame, Array.isArray(d.urls) ? d.urls : [d.url]); return; }
      if (Array.isArray(d.allowImgs) && d.allowImgs.length) appendAllowImg(appFrame, d.allowImgs);
      if (appFrame.contentWindow) {
        try { appFrame.contentWindow.postMessage({ phxAppRes: true, requestId: d.requestId, ok: !!d.ok, result: d.result, error: d.error, code: d.code }, '*'); } catch (e) { /* frame gone */ }
      }
      return;
    }
    if (d.phxBadges) { applyBadgePayload(d.phxBadges); return; }
    if (d.phxUnlock) { finishUnlock('', false); return; }
    if (d.phxSearch) { const out = $$('[data-results]').find(x => x.dataset.results === String(d.app || '')); if (out) out.innerHTML = (d.answer ? '<div class="qb-result is-answer"><div>' + escH(d.answer) + '</div></div>' : '') + (d.results || []).map(r => '<div class="qb-result"><small>' + escH(r.url || '') + '</small><b>' + escH(r.title || '') + '</b><div>' + escH(r.snippet || '') + '</div></div>').join(''); }
    if (d.phxCall) { if (cs.dataset.state === 'dial') { cs.dataset.transcript = d.transcript || ''; if (d.answered === false) { st0('No answer'); setTimeout(() => call.end('No answer'), 1200); } else call.answer(); } }
    if (d.phxStatus) { $$('.qt-sending').forEach(r => r.classList.remove('qt-sending')); const m = $$('.qt-row-meta--right').pop(); if (m) m.textContent = d.phxStatus; }
    if (d.phxTyping && scroller) { let t = $('.qt-remote-typing'); if (!t) { t = document.createElement('div'); t.className = 'qt-row qt-row--left qt-remote-typing'; t.innerHTML = '<div class="qt-dots"><i></i><i></i><i></i></div>'; scroller.appendChild(t); } toBottom(); }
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
    setTimeout(() => { if (frame.dataset.dnd === '1' || ncHiddenWhileLocked()) return; b.classList.add('is-on'); buzz(); playSound('notify'); setTimeout(() => b.classList.remove('is-on'), 5200); }, 900 + i * 6000);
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
        if (dots) dots.remove(); l.classList.remove('is-hidden'); toBottom(); if (l.dataset.buzz === '1') { buzz(); playSound('receive'); }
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

// Runs INSIDE each sandboxed custom-app iframe (stringified). Must not reference outer-scope bindings.
export function phxAppShim(boot, cfg) {
  var PHX = boot;
  window.PHX = PHX;
  cfg = cfg || {};
  var _now = Date.now;
  var _uaObj = null, _uaGet = null;
  try {
    if (typeof navigator !== 'undefined' && navigator && navigator.userActivation) {
      _uaObj = navigator.userActivation;
      var _uaProto = Object.getPrototypeOf(_uaObj);
      var _uaDesc = (_uaProto && Object.getOwnPropertyDescriptor(_uaProto, 'isActive')) || Object.getOwnPropertyDescriptor(_uaObj, 'isActive');
      if (_uaDesc && typeof _uaDesc.get === 'function') _uaGet = _uaDesc.get;
    }
  } catch (e) { _uaObj = null; _uaGet = null; }
  var readUa = function () {
    if (!_uaObj) return false;
    try { return _uaGet ? _uaGet.call(_uaObj) === true : _uaObj.isActive === true; } catch (e) { return false; }
  };
  var htmlStartLine = Number(cfg.htmlStartLine) > 0 ? Math.floor(Number(cfg.htmlStartLine)) : 0;
  var jsStartLine = Number(cfg.jsStartLine) > 0 ? Math.floor(Number(cfg.jsStartLine)) : 0;
  var mapLoc = function (rawLine, rawCol, stack) {
    var ln = Number(rawLine) > 0 ? Math.floor(Number(rawLine)) : 0;
    var cl = Number(rawCol) > 0 ? Math.floor(Number(rawCol)) : 0;
    if (!ln && stack) {
      var sm = /(?:about:srcdoc|<anonymous>):(\d+):(\d+)/.exec(String(stack));
      if (sm) {
        ln = parseInt(sm[1], 10) || 0;
        if (!cl) cl = parseInt(sm[2], 10) || 0;
      }
    }
    if (!ln) return { section: '', line: 0, col: cl };
    if (!htmlStartLine && !jsStartLine) return { section: '', line: ln, col: cl };
    if (jsStartLine > 0 && ln >= jsStartLine) return { section: 'js', line: ln - jsStartLine + 1, col: cl };
    if (htmlStartLine > 0 && ln >= htmlStartLine) return { section: 'html', line: ln - htmlStartLine + 1, col: cl };
    return { section: 'shim', line: ln, col: cl };
  };
  var slugId = function (s) { return String(s == null ? '' : s).toLowerCase().replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 40); };
  var isBadKey = function (k) { return k === '__proto__' || k === 'constructor' || k === 'prototype'; };
  var hasOwn = function (o, k) { return !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k); };
  var SAFE_DATA_OR_BLOB = /^(?:data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[A-Za-z0-9+/=]+|blob:[^\s"'()\\\x00-\x1f]+)$/i;
  var isSafeImgData = function (u) { return typeof u === 'string' && SAFE_DATA_OR_BLOB.test(u); };
  var postParent = function (msg) { try { parent.postMessage(msg, '*'); } catch (e) { /* detached */ } };

  // 1. Bounded, rate-limited console & runtime error forwarding
  var logWinStart = 0, logCount = 0;
  var fmtVal = function (v) {
    if (v == null) return String(v);
    if (typeof v === 'string') return v.slice(0, 300);
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (v instanceof Error) return (v.name ? v.name + ': ' : '') + String(v.message || v).slice(0, 300);
    try {
      var seen = typeof WeakSet === 'function' ? new WeakSet() : null;
      return JSON.stringify(v, function (_k, x) {
        if (x && typeof x === 'object' && seen) { if (seen.has(x)) return '[Circular]'; seen.add(x); }
        if (typeof x === 'function') return '[Function]';
        return x;
      }).slice(0, 300);
    } catch (e) {
      try { return String(v).slice(0, 300); } catch (e2) { return '[Unprintable]'; }
    }
  };
  var emitConsole = function (level, message, line, col, stack, section) {
    try {
      var now = _now();
      if (now - logWinStart > 5000) { logWinStart = now; logCount = 0; }
      if (++logCount > 40) return;
      var sec = (section === 'js' || section === 'html' || section === 'shim') ? section : '';
      postParent({
        phxApp: 'console',
        level: String(level || 'log').slice(0, 16),
        message: String(message == null ? '' : message).slice(0, 500),
        section: sec,
        line: Number(line) || 0,
        col: Number(col) || 0,
        stack: String(stack || '').slice(0, 1000),
      });
    } catch (e) { /* never throw */ }
  };
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('error', function (ev) {
      try {
        var err = ev && ev.error;
        var st = err && err.stack;
        var loc = mapLoc(ev && ev.lineno, ev && ev.colno, st);
        emitConsole('error', (ev && ev.message) || fmtVal(err) || 'Script error', loc.line, loc.col, st, loc.section);
      } catch (e) { /* */ }
    });
    window.addEventListener('unhandledrejection', function (ev) {
      try {
        var r = ev && ev.reason;
        var st = r && r.stack;
        var loc = mapLoc(0, 0, st);
        emitConsole('error', 'Unhandled rejection: ' + fmtVal(r), loc.line, loc.col, st, loc.section);
      } catch (e) { /* */ }
    });
  }
  if (typeof console !== 'undefined' && console) {
    var levels = (cfg.captureConsole || cfg.preview) ? ['error', 'warn', 'log', 'info'] : ['error', 'warn'];
    levels.forEach(function (lv) {
      var orig = typeof console[lv] === 'function' ? console[lv].bind(console) : null;
      try {
        console[lv] = function () {
          var parts = [];
          for (var i = 0; i < arguments.length && i < 8; i++) parts.push(fmtVal(arguments[i]));
          emitConsole(lv, parts.join(' '), 0, 0, '');
          if (orig) return orig.apply(console, arguments);
        };
      } catch (e) { /* read-only console */ }
    });
  }

  // 2. Trusted user-gesture tracking (closure-private)
  var lastGestureAt = 0, lastGestureType = '', gestureSeq = 0;
  var onGesture = function (ev) {
    if (!ev || ev.isTrusted !== true) return;
    lastGestureAt = _now();
    lastGestureType = String(ev.type || '');
    gestureSeq++;
  };
  if (typeof window !== 'undefined' && window.addEventListener) {
    ['pointerdown', 'mousedown', 'touchstart', 'click', 'keydown', 'submit', 'change'].forEach(function (tp) {
      window.addEventListener(tp, onGesture, true);
    });
  }
  var gestureSnap = function () {
    var now = _now();
    var age = lastGestureAt > 0 ? Math.max(0, now - lastGestureAt) : null;
    var ua = readUa();
    if (ua && (age === null || age > 10000)) age = 0;
    return { active: !!((age !== null && age <= 5000) || ua), at: lastGestureAt, ageMs: age, type: lastGestureType, seq: gestureSeq };
  };

  // 3. requestId Promise RPC + phxImg relay (closure-private)
  var pending = Object.create(null), pendingCount = 0, reqSeq = 0;
  var defaultTimeout = Number(cfg.rpcTimeoutMs) > 0 ? Number(cfg.rpcTimeoutMs) : 15000;
  var longTimeout = Number(cfg.longTimeoutMs) > 0 ? Number(cfg.longTimeoutMs) : 60000;
  var FAST_METHODS = { capabilities: 1, 'images.list': 1, 'images.get': 1, 'flags.get': 1, 'automations.list': 1, subscriptions: 1 };
  var cache = Object.create(null), cacheKeys = [], wait = Object.create(null);
  var keyCache = Object.create(null), keyCacheOrder = [], keyWait = Object.create(null);
  var putBounded = function (map, order, k, v, max) {
    if (!hasOwn(map, k)) {
      if (order.length >= max) { var old = order.shift(); delete map[old]; }
      order.push(k);
    }
    map[k] = v;
  };
  var baseRef = function () { return PHX.baseHref || (PHX.origin ? PHX.origin + '/' : ''); };
  var abs = function (u) {
    var b = baseRef();
    try { return b ? new URL(u, b).href : new URL(u).href; } catch (e) { return ''; }
  };
  var ours = function (u) {
    if (!PHX.origin) return false;
    var b = baseRef();
    try { return (b ? new URL(u, b) : new URL(u)).origin === PHX.origin; } catch (e) { return false; }
  };
  var fix = function (img) {
    if (!img || !img.getAttribute) return;
    var s = img.getAttribute('src');
    if (!s || /^(data:|blob:)/i.test(s) || !ours(s)) return;
    var u = abs(s);
    if (!u) return;
    if (hasOwn(cache, u)) { img.src = cache[u]; return; }
    img.removeAttribute('src');
    (wait[u] = wait[u] || []).push(img);
    if (wait[u].length === 1) postParent({ phxImg: u });
  };

  var rpc = function (method, payload) {
    return new Promise(function (resolve, reject) {
      var m = String(method || '');
      if (!m) { var e0 = new Error('Missing method'); e0.code = 'invalid_payload'; return reject(e0); }
      if (pendingCount >= 128) { var e1 = new Error('Too many pending PHX requests'); e1.code = 'rate_limited'; return reject(e1); }
      var body;
      try { body = payload == null ? {} : JSON.parse(JSON.stringify(payload)); } catch (err) {
        var e2 = new Error('Payload must be JSON-serializable'); e2.code = 'invalid_payload'; return reject(e2);
      }
      var id = 'r' + (++reqSeq).toString(36) + '_' + _now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      var ms = hasOwn(FAST_METHODS, m) ? defaultTimeout : longTimeout;
      var timer = setTimeout(function () {
        if (!hasOwn(pending, id)) return;
        delete pending[id];
        pendingCount = Math.max(0, pendingCount - 1);
        var et = new Error('PHX request timed out: ' + m);
        et.code = 'timeout';
        reject(et);
      }, ms);
      pending[id] = { resolve: resolve, reject: reject, timer: timer };
      pendingCount++;
      postParent({ phxApp: 'rpc', requestId: id, method: m, payload: body, gesture: gestureSnap() });
    });
  };

  var getImage = function (idOrKey) {
    var k = String(idOrKey == null ? '' : idOrKey).trim();
    if (!k) return Promise.resolve('');
    if (isSafeImgData(k)) return Promise.resolve(k);
    if (hasOwn(keyCache, k)) return Promise.resolve(keyCache[k]);
    if (hasOwn(keyWait, k)) return keyWait[k];
    var p = rpc('images.get', { id: k }).then(function (res) {
      delete keyWait[k];
      var u = typeof res === 'string' ? res : (res && typeof res.url === 'string' ? res.url : '');
      if (u && isSafeImgData(u)) { putBounded(keyCache, keyCacheOrder, k, u, 64); return u; }
      return '';
    }, function (err) {
      delete keyWait[k];
      throw err;
    });
    keyWait[k] = p;
    return p;
  };

  var boundKeys = typeof WeakMap === 'function' ? new WeakMap() : null;
  var bindPhxImg = function (el) {
    if (!el || !el.getAttribute) return;
    var k = String(el.getAttribute('data-phx-img') || '').trim();
    if (!k) return;
    if (boundKeys && boundKeys.get(el) === k) return;
    if (boundKeys) boundKeys.set(el, k);
    getImage(k).then(function (url) {
      if (!url || !isSafeImgData(url)) return;
      if (String(el.getAttribute('data-phx-img') || '').trim() !== k) return;
      if (el.tagName === 'IMG') el.src = url;
      else if (el.style) el.style.backgroundImage = 'url("' + url + '")';
    }).catch(function () { /* permission off/denied or inline readonly */ });
  };

  var scanNode = function (root) {
    if (!root) return;
    if (root.nodeType === 1) {
      if (root.tagName === 'IMG') fix(root);
      if (root.hasAttribute && root.hasAttribute('data-phx-img')) bindPhxImg(root);
    }
    if (root.querySelectorAll) {
      root.querySelectorAll('img').forEach(fix);
      root.querySelectorAll('[data-phx-img]').forEach(bindPhxImg);
    }
  };

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('message', function (ev) {
      if (!ev || ev.source !== parent) return;
      var d = ev.data;
      if (!d || typeof d !== 'object') return;
      if (d.phxImgUrl && hasOwn(wait, d.phxImgUrl)) {
        var l = wait[d.phxImgUrl];
        delete wait[d.phxImgUrl];
        var safeData = isSafeImgData(d.data) ? d.data : '';
        if (safeData) putBounded(cache, cacheKeys, d.phxImgUrl, safeData, 64);
        l.forEach(function (im) { im.src = safeData || 'data:,'; });
        return;
      }
      if (d.phxAppRes && typeof d.requestId === 'string' && hasOwn(pending, d.requestId)) {
        var entry = pending[d.requestId];
        delete pending[d.requestId];
        pendingCount = Math.max(0, pendingCount - 1);
        clearTimeout(entry.timer);
        if (d.ok) entry.resolve(d.result);
        else {
          var err = new Error(String(d.error || 'Request failed'));
          err.code = String(d.code || 'error');
          entry.reject(err);
        }
      }
    });
  }

  if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document.documentElement) {
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        if (m.type === 'attributes') {
          if (m.attributeName === 'src' && m.target.tagName === 'IMG') fix(m.target);
          else if (m.attributeName === 'data-phx-img') bindPhxImg(m.target);
        } else {
          m.addedNodes.forEach(function (nd) { if (nd && nd.nodeType === 1) scanNode(nd); });
        }
      });
    }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'data-phx-img'] });
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading' && document.addEventListener) {
      document.addEventListener('DOMContentLoaded', function () { scanNode(document); }, { once: true });
    } else {
      scanNode(document);
    }
  }

  // 4. Backward-compatible PHX v1 + typed PHX v2 API
  PHX.person = function (x) {
    if (x && typeof x === 'object') x = x.id || x.name;
    var n = function (v) { return String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]+/g, ''); };
    var k = n(x);
    if (!k) return null;
    var keys = function (c) { return [c.id, c.name, c.handle, c.savedAs].concat(c.aliases || []); };
    return PHX.cast.find(function (c) { return keys(c).some(function (v) { return n(v) === k; }); })
      || PHX.cast.find(function (c) { return keys(c).some(function (v) { return String(v || '').toLowerCase().split(/[^a-z0-9]+/).some(function (w) { return w.length > 2 && w === k; }); }); })
      || null;
  };
  PHX.avatar = function (x) { var p = PHX.person(x); return p ? p.avatar : ''; };
  PHX.save = function (st) { PHX.state = st; postParent({ phxApp: 'save', appId: PHX.app.id, state: st }); };
  PHX.act = function (text, opts) {
    var story = !!(opts && (opts === true || opts.story));
    postParent({ phxApp: 'act', appId: PHX.app.id, text: String(text == null ? '' : text), story: story });
  };
  PHX.send = function (kind, data) {
    postParent({ phxApp: String(kind), appId: PHX.app.id, data: JSON.parse(JSON.stringify(data || {})), gesture: gestureSnap() });
  };
  PHX.schedule = function (it) {
    var copy = JSON.parse(JSON.stringify(it || {}));
    if (!copy.id) copy.id = 's' + _now().toString(36) + Math.random().toString(36).slice(2, 5);
    var sid = slugId(copy.id) || ('s' + _now().toString(36) + Math.random().toString(36).slice(2, 5));
    if (typeof copy.id !== 'string' || copy.id.length <= 64) copy.id = sid;
    var p = rpc('schedule', copy).then(function (res) {
      if (res && Array.isArray(PHX.scheduled)) {
        PHX.scheduled = PHX.scheduled.filter(function (x) { return x && x.id !== res.id; }).concat([res]);
      }
      return res;
    });
    // Prevent unhandledrejection for legacy fire-and-forget callers while keeping `await p` rejecting.
    p.catch(function () {});
    p.id = sid;
    p.toString = function () { return sid; };
    p.valueOf = function () { return sid; };
    p.toJSON = function () { return sid; };
    return p;
  };
  PHX.unschedule = function (id) {
    var raw = id && typeof id === 'object' && id.id != null ? id.id : id;
    var p = rpc('unschedule', { id: String(raw == null ? '' : raw) }).then(function (res) {
      if (res && Array.isArray(PHX.scheduled)) {
        PHX.scheduled.forEach(function (x) { if (x && x.id === res.id) x.status = 'cancelled'; });
      }
      return res;
    });
    p.catch(function () {});
    return p;
  };
  PHX.lore = { upsert: function (p) { return rpc('lore.upsert', p || {}); } };
  PHX.automations = {
    createEvent: function (spec) { return rpc('automations.createEvent', spec || {}); },
    createRule: function (spec) { return rpc('automations.createRule', spec || {}); },
    cancel: function (id) { return rpc('automations.cancel', id && typeof id === 'object' ? id : { id: String(id == null ? '' : id) }); },
    list: function () { return rpc('automations.list', {}); },
  };
  PHX.subscribe = function (spec) { return rpc('subscribe', spec || {}); };
  PHX.unsubscribe = function (idOrName) {
    return rpc('unsubscribe', idOrName && typeof idOrName === 'object' ? idOrName : { id: String(idOrName == null ? '' : idOrName) });
  };
  PHX.subscriptions = function () { return rpc('subscriptions', {}); };
  PHX.images = {
    list: function (opts) { return rpc('images.list', opts || {}); },
    get: getImage,
    pick: function (opts) {
      return rpc('images.pick', opts || {}).then(function (res) {
        if (res && res.id && isSafeImgData(res.url)) putBounded(keyCache, keyCacheOrder, res.id, res.url, 64);
        return res;
      });
    },
    generate: function (opts) {
      return rpc('images.generate', opts || {}).then(function (res) {
        if (res && res.id && isSafeImgData(res.url)) putBounded(keyCache, keyCacheOrder, res.id, res.url, 64);
        if (res && res.key && isSafeImgData(res.url)) putBounded(keyCache, keyCacheOrder, res.key, res.url, 64);
        return res;
      });
    },
  };
  PHX.reply = function (opts) { return rpc('reply', opts || {}); };
  PHX.web = { adjust: function (opts) { return rpc('web.adjust', opts || {}); } };
  PHX.flags = {
    get: function (name) { return rpc('flags.get', name && typeof name === 'object' ? name : { name: String(name == null ? '' : name) }); },
    set: function (name, value) { return rpc('flags.set', { name: String(name == null ? '' : name), value: value === undefined ? null : value }); },
  };
  PHX.notify = function (opts) { return rpc('notify', typeof opts === 'string' ? { body: opts } : (opts || {})); };
  PHX.ai = { ask: function (opts) { return rpc('ai.ask', opts || {}); } };
  PHX.capabilities = function () { return rpc('capabilities', {}); };
  PHX.invoke = function (method, payload) { return rpc(String(method || ''), payload || {}); };

  // 5. Open registered extension capability namespaces (e.g. PHX.wallet)
  (Array.isArray(cfg.namespaces) ? cfg.namespaces : []).forEach(function (entry) {
    if (!entry || typeof entry !== 'object') return;
    var ns = String(entry.namespace || '');
    if (!/^[a-z][a-zA-Z0-9_]{1,31}$/.test(ns) || isBadKey(ns) || hasOwn(PHX, ns)) return;
    var api = {};
    (Array.isArray(entry.methods) ? entry.methods : []).forEach(function (mn) {
      var part = String(mn || '');
      if (!/^[a-z][a-zA-Z0-9_]{0,39}$/.test(part) || isBadKey(part)) return;
      api[part] = function (payload) { return rpc(ns + '.' + part, payload || {}); };
    });
    PHX[ns] = api;
  });
}

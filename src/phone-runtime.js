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
  const cleanupFns = [];
  const trackedTimers = new Set();
  const trackedIntervals = new Set();
  const schedule = (fn, ms) => {
    let done = false, id;
    id = setTimeout(() => {
      done = true;
      if (id !== undefined && id !== null) trackedTimers.delete(id);
      fn();
    }, ms);
    if (!done && id !== undefined && id !== null) trackedTimers.add(id);
    return id;
  };
  const cancelTimer = id => {
    if (id === undefined || id === null) return;
    trackedTimers.delete(id);
    clearTimeout(id);
  };
  const scheduleEvery = (fn, ms) => {
    const id = setInterval(fn, ms);
    if (id !== undefined && id !== null) trackedIntervals.add(id);
    return id;
  };
  const cancelEvery = id => {
    if (id === undefined || id === null) return;
    trackedIntervals.delete(id);
    clearInterval(id);
  };
  cleanupFns.push(() => {
    trackedTimers.forEach(id => clearTimeout(id));
    trackedTimers.clear();
    trackedIntervals.forEach(id => clearInterval(id));
    trackedIntervals.clear();
  });
  const wait = ms => new Promise(r => schedule(r, ms));
  const toBottom = () => { if (scroller) scroller.scrollTop = scroller.scrollHeight; };
  const buzz = () => { if (frame.dataset.nofx === '1') return; frame.classList.remove('qt-buzz'); void frame.offsetWidth; frame.classList.add('qt-buzz'); schedule(() => frame.classList.remove('qt-buzz'), 500); };
  const stack = [$('.qt-screen.is-active') ? $('.qt-screen.is-active').dataset.screen : 'chat'];
  let revealStarted = false;
  const PHX = window.__PHX__ || {};
  const interactive = frame.classList.contains('is-interactive');
  const ownerId = frame.dataset.ownerId || ownerKey.toLowerCase();
  const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && Object.prototype.toString.call(v) === '[object Object]';
  const finiteNum = v => {
    if (v == null || typeof v === 'boolean' || typeof v === 'object') return null;
    if (typeof v === 'string' && !v.trim()) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const isSnooping = () => frame.dataset.snooping === '1';
  const isSnoopSession = () => frame.dataset.snoopActive === '1';
  const isSnoopLeaveTrace = () => frame.dataset.snoopTrace === '1';
  const scalarStr = (v, fb = '') => (typeof v === 'string' ? v : (typeof v === 'number' && Number.isFinite(v) ? String(v) : fb));
  const isLockActive = () => !!$('.qt-screen.is-active[data-screen="lock"]');
  const post = (action, data) => {
    if (!interactive) return;
    try {
      const fid = PHX.id || 'popout';
      const target = expectedParentOrigin() || '*';
      parent.postMessage(Object.assign({ ckey: frame.dataset.ckey }, data || {}, { phx: action, frameId: fid, owner: ownerKey }), target);
    } catch (e) {}
  };
  const toast = t => { const sh = $('.qt-phone-shell') || document.body; if (!sh) return; let el = $('.qt-toast'); if (!el) { el = document.createElement('div'); el.className = 'qt-toast'; sh.appendChild(el); } el.textContent = String(t == null ? '' : t); el.classList.add('is-on'); cancelTimer(el._t); el._t = schedule(() => el.classList.remove('is-on'), 2200); };
  const hash32 = str => { const s = String(str || ''); let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; } return ('00000000' + h.toString(16)).slice(-8); };
  const mk = (tag, cls, txt) => { const el = document.createElement(tag); if (cls) el.className = cls; if (txt != null) el.textContent = String(txt); return el; };
  const setHidden = (el, on) => { if (!el) return; el.hidden = !!on; if (on && typeof el.setAttribute === 'function') el.setAttribute('hidden', ''); else if (!on && typeof el.removeAttribute === 'function') el.removeAttribute('hidden'); };
  const setPressed = (el, on) => { if (el && typeof el.setAttribute === 'function') el.setAttribute('aria-pressed', on ? 'true' : 'false'); };
  const clearEl = el => { if (!el) return; if (typeof el.replaceChildren === 'function') el.replaceChildren(); else el.textContent = ''; };
  const clearImgSrc = im => { if (!im) return; if (typeof im.removeAttribute === 'function') im.removeAttribute('src'); else im.src = ''; };
  const parseJson = (raw, fb) => { try { const v = JSON.parse(raw || ''); return v == null ? fb : v; } catch (e) { return fb; } };
  const snoopLockedSet = new Set((() => {
    const arr = parseJson(frame.dataset.snoopLockedApps, []);
    return Array.isArray(arr) ? arr.filter(x => typeof x === 'string' && x) : [];
  })());
  const isSnoopAppLocked = id => {
    if (!id || !snoopLockedSet.size) return false;
    return snoopLockedSet.has(id)
      || (id === 'chat' && snoopLockedSet.has('chats'))
      || (id === 'chats' && snoopLockedSet.has('chat'))
      || (id === 'phxclues' && snoopLockedSet.has('clues'))
      || (id === 'clues' && snoopLockedSet.has('phxclues'));
  };
  const DETAIL_SUFFIX_RE = /-(?:t-\d+|b-\d+|u-\d+|s-\d+|d-\d+|c-\d+|p-\d+|m-\d+|e-\d+|a-\d+|tx-\d+|pl-\d+|st-\d+|cd-\d+|me|new|compose|reader|detail|\d+)$/;
  const EXTRA_APP_SCREEN_RE = /^(?:(wallet)-(?:send|transfer|passes|inventory)|(maps)-(?:pins|places)|(voicememos)-player|(music)-(?:player|radio|podcasts|playlists)|(clock)-(?:alarms|zones|countdowns))$/;
  const EXTRA_SUB_SUFFIX_RE = /-(?:send|transfer|passes|inventory|pins|places|player|radio|podcasts|playlists|alarms|zones|countdowns)$/;
  const CANON_EXTRA_SET = new Set(['wallet', 'maps', 'voicememos', 'music', 'clock']);
  const stripScreenSuffix = raw => {
    const s = String(raw || '');
    const em = EXTRA_APP_SCREEN_RE.exec(s);
    if (em) return em[1] || em[2] || em[3] || em[4] || em[5] || s;
    return s.replace(DETAIL_SUFFIX_RE, '');
  };
  const disabledAppSet = new Set((() => {
    const arr = parseJson(frame.dataset.disabledApps, []);
    return Array.isArray(arr) ? arr.filter(x => typeof x === 'string' && x).map(x => x.toLowerCase()) : [];
  })());
  const isAppDisabled = name => {
    if (!name || !disabledAppSet.size) return false;
    const k = String(name).trim().toLowerCase();
    if (!k) return false;
    if (disabledAppSet.has(k)) return true;
    if ($$('.qt-app[data-seen]').some(t => String((t.dataset && t.dataset.seen) || '').toLowerCase() === k)) return false;
    const base = stripScreenSuffix(k);
    if (base !== k && disabledAppSet.has(base)) return true;
    const subBase = k.replace(EXTRA_SUB_SUFFIX_RE, '');
    if (subBase !== k && !CANON_EXTRA_SET.has(subBase) && disabledAppSet.has(subBase)) return true;
    return false;
  };
  const RASTER_UPLOAD_MIMES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp'];
  const RASTER_DATA_RE = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[a-z0-9+/=]+$/i;
  const SVG_EXT_RE = /\.svgz?(?:$|[?#&/;,])/i;
  const decodePct = str => {
    let cur = String(str || '');
    for (let i = 0; i < 3; i++) {
      const next = cur.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
      if (next === cur) break;
      cur = next;
    }
    return cur;
  };
  const safeImg = v => {
    if (typeof v !== 'string') return '';
    const s = v.trim();
    if (!s || /[\x00-\x1f\x7f\\]/.test(s) || s.startsWith('//')) return '';
    const compact = s.replace(/\s+/g, '');
    if (!compact || compact.startsWith('//')) return '';
    if (/^data:/i.test(compact)) return RASTER_DATA_RE.test(s) ? s : '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(compact)) {
      if (/^blob:/i.test(s) && !/\s/.test(s)) {
        const decB = decodePct(s);
        return (/[\x00-\x1f\x7f\\]/.test(decB) || SVG_EXT_RE.test(decB)) ? '' : s;
      }
      if (!/^https?:/i.test(s)) return '';
    }
    const dec = decodePct(s);
    if (/[\x00-\x1f\x7f\\]/.test(dec)) return '';
    if (SVG_EXT_RE.test(s) || SVG_EXT_RE.test(dec)) return '';
    return s;
  };
  const safeUrl = v => {
    if (typeof v !== 'string') return '';
    const s = v.trim();
    if (!s || /[\x00-\x1f\x7f\\]/.test(s) || s.startsWith('//')) return '';
    const compact = s.replace(/\s+/g, '');
    if (!compact || compact.startsWith('//')) return '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(compact) && !/^https?:/i.test(s)) return '';
    return s;
  };
  const HEX_COL_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  const RGB_COL_RE = /^rgba?\(\s*(\d{1,3}(?:\.\d+)?)(%?)\s*[, ]\s*(\d{1,3}(?:\.\d+)?)(%?)\s*[, ]\s*(\d{1,3}(?:\.\d+)?)(%?)(?:\s*[,/]\s*(\d+(?:\.\d+)?|\.\d+)(%?))?\s*\)$/i;
  const HSL_COL_RE = /^hsla?\(\s*([+-]?\d{1,4}(?:\.\d+)?)(?:deg)?\s*[, ]\s*(\d{1,3}(?:\.\d+)?)%\s*[, ]\s*(\d{1,3}(?:\.\d+)?)%(?:\s*[,/]\s*(\d+(?:\.\d+)?|\.\d+)(%?))?\s*\)$/i;
  const safeColor = v => {
    if (typeof v !== 'string') return '';
    const s = v.trim();
    if (!s || s.length > 48) return '';
    const low = s.toLowerCase();
    if (low === 'transparent' || low === 'white' || low === 'black') return low;
    if (HEX_COL_RE.test(s)) return s;
    const rm = RGB_COL_RE.exec(s);
    if (rm) {
      const okCh = (n, pct) => { const x = Number(n); return Number.isFinite(x) && x >= 0 && x <= (pct ? 100 : 255); };
      const okA = rm[7] == null || (Number.isFinite(Number(rm[7])) && Number(rm[7]) >= 0 && Number(rm[7]) <= (rm[8] ? 100 : 1));
      return (okCh(rm[1], rm[2]) && okCh(rm[3], rm[4]) && okCh(rm[5], rm[6]) && okA) ? s : '';
    }
    const lm = HSL_COL_RE.exec(s);
    if (lm) {
      const h = Number(lm[1]), sat = Number(lm[2]), lit = Number(lm[3]);
      const okA = lm[4] == null || (Number.isFinite(Number(lm[4])) && Number(lm[4]) >= 0 && Number(lm[4]) <= (lm[5] ? 100 : 1));
      return (Number.isFinite(h) && sat >= 0 && sat <= 100 && lit >= 0 && lit <= 100 && okA) ? s : '';
    }
    return '';
  };
  const normDial = v => {
    const s = String(v == null ? '' : v).trim();
    const lead = s.startsWith('+') ? '+' : '';
    const rest = s.replace(/[^0-9*#]/g, '');
    return rest ? (lead + rest).slice(0, 32) : '';
  };
  const fmtDur = sec => { const s = Math.max(0, Math.round(Number(sec) || 0)); return Math.floor(s / 60) + ':' + pad(s % 60); };
  const findByData = (sel, key, val, root) => $$(sel, root).find(el => el.dataset && el.dataset[key] === String(val || ''));
  const findAllByData = (sel, key, val, root) => $$(sel, root).filter(el => el.dataset && el.dataset[key] === String(val || ''));
  const busyTimers = new Map();
  const dropBusy = el => {
    if (!el || !el.classList) return;
    el.classList.remove('is-busy');
    if (el.dataset) delete el.dataset.busyId;
    if (busyTimers.has(el)) { cancelTimer(busyTimers.get(el)); busyTimers.delete(el); }
  };
  const setBusy = (el, kind, id) => {
    if (!el || !el.classList) return;
    el.classList.add('is-busy');
    if (el.dataset) {
      if (kind) el.dataset.busyKind = kind;
      if (id != null && String(id) !== '') el.dataset.busyId = String(id);
      else delete el.dataset.busyId;
    }
    if (busyTimers.has(el)) cancelTimer(busyTimers.get(el));
    busyTimers.set(el, schedule(() => { busyTimers.delete(el); el.classList.remove('is-busy'); if (el.dataset) delete el.dataset.busyId; }, 45000));
  };
  const clearBusy = (kind, id) => {
    const k = String(kind || '');
    const bid = id == null ? '' : String(id);
    $$('.is-busy').forEach(el => {
      const ek = (el.dataset && el.dataset.busyKind) || '';
      const eid = (el.dataset && el.dataset.busyId) || '';
      if (!k || ek === k || (!ek && ((k === 'snap' && el.dataset.act === 'snap') || (k === 'refreshfeed' && el.dataset.act === 'refreshfeed') || (k === 'post' && (el.dataset.act === 'post' || el.dataset.act === 'postattach'))))) {
        if (!bid || eid === bid) dropBusy(el);
      }
    });
  };
  const clearBusyReply = (kind, r) => {
    const bid = (isPlain(r) && typeof r.busyId === 'string') ? r.busyId.trim() : '';
    if (bid && $$('.is-busy').some(el => el.dataset && el.dataset.busyKind === kind && el.dataset.busyId === bid)) {
      clearBusy(kind, bid);
      return;
    }
    clearBusy(kind);
  };
  cleanupFns.push(() => { busyTimers.forEach(t => cancelTimer(t)); busyTimers.clear(); });
  // Handle broken images without inline onerror handlers.
  const hideBrokenImg = t => {
    if (!t || !t.dataset) return;
    const ds = t.dataset;
    if (ds.viewerImg) {
      if (ds.fb) { const next = safeImg(ds.fb); ds.fb = ''; if (next) { t.src = next; return; } }
      if (t.style) t.style.display = 'none';
      const v = t.closest && t.closest('.qg-viewer');
      const fb = v && $('.qg-vfb', v);
      if (fb) setHidden(fb, false);
      return;
    }
    if (ds.socialImg) {
      if (ds.fb) { const next = safeImg(ds.fb); ds.fb = ''; if (next) { t.src = next; return; } }
      const b = t.closest && t.closest('.qt-bubble, .qt-mini');
      if (b && b.classList) b.classList.add('qt-photo-missing');
      // v4.59: say plainly that the picture doesn't exist yet, and offer to make it (instead of an empty grey box)
      const fig = t.closest && t.closest('.qt-social-card');
      const pid = fig && fig.dataset ? (fig.dataset.photoId || '') : '';
      if (fig && pid && /^[\w-]{1,80}$/.test(pid) && !fig.querySelector('.qt-tagpic-miss')) { const btn = mk('button', 'qt-tagpic-miss', '📷 No picture yet · tap to make it'); btn.type = 'button'; btn.dataset.tagpic = '[SOCIAL:' + pid + ']'; fig.appendChild(btn); }
      if (typeof t.remove === 'function') t.remove();
      return;
    }
    if (ds.fba !== undefined || ds.fbb !== undefined) {
      if (!ds.a && ds.fba) { ds.a = '1'; const u = safeImg(ds.fba); if (u) { t.src = u; return; } }
      if (!ds.b && ds.fbb) { ds.b = '1'; const u = safeImg(ds.fbb); if (u) { t.src = u; return; } }
      if (t.style) t.style.visibility = 'hidden';
      return;
    }
    if (ds.typingFb) {
      const p = t.parentNode;
      if (p && typeof p.appendChild === 'function') {
        const dots = mk('div', 'qt-dots');
        for (let i = 0; i < 3; i++) dots.appendChild(mk('i'));
        p.appendChild(dots);
      }
      if (typeof t.remove === 'function') t.remove();
      return;
    }
    if (ds.fallbackVis) {
      if (t.style) t.style.visibility = 'hidden';
      return;
    }
    if (ds.iconImg || ds.fallbackHide) {
      if (t.style) t.style.display = 'none';
      t.hidden = true;
      if (typeof t.setAttribute === 'function') t.setAttribute('hidden', '');
    }
  };
  document.addEventListener('error', ev => hideBrokenImg(ev && ev.target), true);
  $$('img[data-icon-img],img[data-fallback-hide],img[data-fallback-vis],img[data-social-img],img[data-typing-fb],img[data-fba],img[data-fbb]').forEach(im => {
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
  const pauseAll = () => {
    try { stopAllVoice(); } catch (e) { /* ignore */ }
    try { stopAllMemos(); } catch (e) { /* ignore */ }
    try { stopMusicTick(); $$('[data-mu-np]').forEach(box => { if (box && box.dataset) box.dataset.playing = '0'; }); } catch (e) { /* ignore */ }
    try { clearBusy(); } catch (e) { /* ignore */ }
    cleanupFns.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } });
    const ctxToClose = audioCtx;
    audioCtx = null;
    if (ctxToClose && ctxToClose.state !== 'closed') {
      if (typeof ctxToClose.close === 'function') {
        try { Promise.resolve(ctxToClose.close()).catch(() => {}); } catch (e) { /* ignore */ }
      } else if (typeof ctxToClose.suspend === 'function') {
        try { Promise.resolve(ctxToClose.suspend()).catch(() => {}); } catch (e) { /* ignore */ }
      }
    }
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', pauseAll);
  }

  // ---- badge sync + navigation
  let syncFolderBadges = () => {};
  let lastReportedScreen = '';
  let activeFileReader = null;
  let hiddenUnlockPending = false;
  let hiddenUnlockCancelled = false;
  const abortFileReader = () => {
    const fr = activeFileReader;
    activeFileReader = null;
    if (fr && typeof fr.abort === 'function') {
      try { fr.abort(); } catch (e) {}
    }
  };
  cleanupFns.push(abortFileReader);
  const closeMenus = () => { $$('.qt-msgmenu').forEach(x => x.remove()); };
  const closeViewer = () => {
    const v = $('.qg-viewer');
    if (!v) return;
    if (typeof v.close === 'function') v.close();
    else {
      v.classList.remove('is-on', 'is-zoom');
      clearImgSrc($('img', v));
      v.list = [];
      v.i = 0;
    }
  };
  const wipePinInputs = () => {
    $$('[data-hidden-pin],[data-note-pin-input],[data-note-setpin],[data-snoop-app-code],[data-snoop-dev-code],[data-vm-pin],[data-vm-setpin]').forEach(el => { el.value = ''; });
  };
  function regateHiddenPhotos(notifyHost, root) {
    if (hiddenUnlockPending) { hiddenUnlockPending = false; hiddenUnlockCancelled = true; clearBusy('photo', 'unlockHidden'); }
    const secs = (root && root.dataset && root.dataset.albsec === 'hidden')
      ? [root]
      : $$('[data-albsec="hidden"]', root || document);
    let wasUnlocked = false;
    secs.forEach(sec => {
      const g = $('[data-hidden-grid]', sec);
      const hasCells = !!(g && $$('.qg-cell', g).length);
      if (sec.dataset.hiddenUnlocked === '1' || hasCells) wasUnlocked = true;
      sec.dataset.hiddenUnlocked = '0';
      if (typeof sec.removeAttribute === 'function') sec.removeAttribute('data-hidden-photos');
      if (g) { clearEl(g); setHidden(g, true); }
      const gate = $('[data-hidden-gate]', sec);
      if (gate) setHidden(gate, false);
      const lbtn = $('[data-act="photo-lock-hidden"]', sec);
      if (lbtn) setHidden(lbtn, true);
      const inp = $('[data-hidden-pin]', sec);
      if (inp) inp.value = '';
      const err = $('[data-hidden-err]', sec);
      if (err) err.textContent = '';
    });
    if (wasUnlocked && notifyHost && interactive && (!isSnooping() || isSnoopSession())) {
      post('photo', { op: 'lockHidden', refresh: false });
    }
  }
  function clearUnlockedNotes() {
    $$('[data-note-unlocked]').forEach(ub => { clearEl(ub); setHidden(ub, true); });
    $$('[data-note-lockbox]').forEach(lb => setHidden(lb, false));
    $$('[data-note-err]').forEach(er => {
      const row = er.closest && er.closest('.qn-delrow');
      if (row && !$('[data-note-pin-input]', row)) return;
      er.textContent = '';
    });
  }
  function dismissOverlays() {
    closeViewer();
    closeStoryViewer();
    closeShare();
    closeDiscSheet();
    closeMenus();
    stopAllVoice();
    stopAllMemos();
  }
  function lockCleanup(notifyHidden) {
    abortFileReader();
    dismissOverlays();
    stopMusicTick();
    snoopViaNote = false;
    snoopViaPhoto = false;
    snoopViaMemo = false;
    const ao = $('[data-alerts-overlay]');
    if (ao) setHidden(ao, true);
    regateHiddenPhotos(notifyHidden);
    clearUnlockedNotes();
    wipePinInputs();
  }
  function syncMailUnread(aid) {
    const mailScr = findByData('.qt-screen', 'screen', aid || 'mail');
    const inPane = mailScr && findByData('[data-pane]', 'pane', (aid || 'mail') + '-in', mailScr);
    if (!inPane) return;
    const total = $$('[data-mail-id]', inPane).length;
    const unread = $$('.qm-row.is-unread', inPane).length;
    const inTab = findByData('[data-tab]', 'tab', (aid || 'mail') + '-in', mailScr);
    if (inTab) {
      const base = String(inTab.textContent || 'Inbox').replace(/\s*·\s*\d+$/, '');
      inTab.textContent = base + (unread ? ' · ' + unread : '');
    }
    const heroSm = $('.qa-hero small', mailScr);
    if (heroSm) heroSm.textContent = total + ' messages' + (unread ? ' · ' + unread + ' unread' : '');
  }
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
    if (name === 'chat' || name === 'chats' || name === 'chats-new' || /^convo-\d+$/.test(name)) return 'chats';
    if (name === 'contacts' || name === 'contact-new' || /^contact-(?:c-)?\d+$/.test(name)) return 'contacts';
    const scr = $$('.qt-screen').find(s => s.dataset.screen === name);
    if (scr && scr.dataset.app) return scr.dataset.app;
    if (name.startsWith('x-')) return name;
    if ($$('.qt-app[data-seen]').some(t => t.dataset.seen === name)) return name;
    return stripScreenSuffix(name);
  };
  const reportScreen = name => {
    if (!interactive || !name) return;
    const key = name + '|' + (frame.dataset.ckey || '');
    if (key === lastReportedScreen) return;
    lastReportedScreen = key;
    post('screen', { screen: name, app: appOfScreen(name), ckey: frame.dataset.ckey || '' });
  };
  const applyBadgePayload = payload => {
    if (!isPlain(payload)) return;
    const apps = isPlain(payload.apps) ? payload.apps : null;
    if (apps) {
      Object.keys(apps).forEach(id => {
        if (id === 'phone' || id === '__proto__' || id === 'constructor' || id === 'prototype') return;
        const v = apps[id];
        if (isPlain(v)) setTileBadge(id, v.unread, v.personal, v.shared);
        else setTileBadge(id, v, v, 0);
      });
    }
    if (payload.clearPhone) setTileBadge('phone', 0, 0, 0);
    const chats = isPlain(payload.chats) ? payload.chats : null;
    if (chats) {
      let chatsChanged = false;
      $$('.qt-li[data-ckey]').forEach(li => {
        const ck = li.dataset.ckey;
        if (!ck || !hasOwn(chats, ck)) return;
        const u = Math.max(0, Number(chats[ck]) || 0);
        li.dataset.unread = u > 0 ? '1' : '0';
        chatsChanged = true;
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
      if (chatsChanged) {
        const chatsScr = findByData('.qt-screen', 'screen', 'chats');
        if (chatsScr && $('[data-chat-filter="unread"].is-on', chatsScr)) applyScopeFilter(chatsScr);
      }
    }
    syncFolderBadges();
  };
  const hydrateLazyScreen = name => {
    if (!name || isAppDisabled(name)) return;
    const base = stripScreenSuffix(name);
    $$('template[data-lazy-screen]').forEach(tpl => {
      if (!tpl || !tpl.dataset) return;
      const k = tpl.dataset.lazyScreen || '';
      if ((k !== name && k !== base) || isAppDisabled(k)) return;
      if (!tpl.content || !tpl.parentNode || typeof tpl.parentNode.insertBefore !== 'function') return;
      tpl.parentNode.insertBefore(tpl.content, tpl);
      if (typeof tpl.remove === 'function') tpl.remove();
    });
  };
  const mountLazyFrames = scr => {
    if (!scr || isLockActive() || typeof scr.querySelectorAll !== 'function') return;
    if (scr.dataset && (scr.dataset.snoopLocked === '1' || isSnoopAppLocked(scr.dataset.screen || '') || isAppDisabled(scr.dataset.screen || ''))) return;
    Array.from(scr.querySelectorAll('iframe.qt-appframe[data-lazy-srcdoc]')).forEach(f => {
      if (!f) return;
      const aid = (f.dataset && f.dataset.appid) || '';
      if (aid && (isSnoopAppLocked(aid) || isAppDisabled(aid))) return;
      const attrDoc = typeof f.getAttribute === 'function' ? f.getAttribute('data-lazy-srcdoc') : null;
      const doc = typeof attrDoc === 'string' ? attrDoc : (f.dataset && typeof f.dataset.lazySrcdoc === 'string' ? f.dataset.lazySrcdoc : null);
      if (doc === null) return;
      if (typeof f.setAttribute === 'function') f.setAttribute('srcdoc', doc);
      else f.srcdoc = doc;
      if (f.dataset) delete f.dataset.lazySrcdoc;
      if (typeof f.removeAttribute === 'function') f.removeAttribute('data-lazy-srcdoc');
    });
  };
  function show(name, push) {
    if (isAppDisabled(name)) return;
    hydrateLazyScreen(name);
    if (!$$('.qt-screen').some(s => s.dataset.screen === name)) return;
    const prevScr = $('.qt-screen.is-active');
    const prevName = prevScr ? prevScr.dataset.screen : '';
    $$('.qt-folder-pop').forEach(p => p.remove());
    if (name === 'lock') {
      lockCleanup(true);
    } else {
      dismissOverlays();
      const nextScr = $$('.qt-screen').find(s => s.dataset.screen === name);
      if (prevName !== name && ((prevScr && $('[data-albsec="hidden"]', prevScr)) || !nextScr || !$('[data-albsec="hidden"]', nextScr))) regateHiddenPhotos(true);
    }
    $$('.qt-screen').forEach(s => s.classList.toggle('is-active', s.dataset.screen === name));
    if (name !== 'lock') {
      const openedNow = $$('.qt-screen').find(s => s.dataset.screen === name);
      if (openedNow) mountLazyFrames(openedNow);
    }
    if (push !== false && stack[stack.length - 1] !== name) stack.push(name);
    if (interactive) {
      const appId = appOfScreen(name);
      const opened = $$('.qt-screen').find(s => s.dataset.screen === name);
      const skipSeen = isSnoopAppLocked(appId) || isSnoopAppLocked(name)
        || !!(opened && opened.dataset && opened.dataset.snoopLocked === '1')
        || (isSnoopSession() && !isSnoopLeaveTrace());
      if (!skipSeen && name === 'chat' && frame.dataset.ckey) {
        const curLi = $$('.qt-li[data-go="chat"]').find(li => li.dataset.ckey === frame.dataset.ckey);
        if (curLi && !isSnooping()) curLi.dataset.unread = '0';
        const ub = curLi && curLi.querySelector('.qt-unread');
        if (ub) {
          const cleared = Math.max(0, Number(ub.textContent) || 0);
          const tm = ub.parentNode; ub.remove();
          if (curLi) curLi.dataset.unread = '0';
          if (tm && !tm.querySelector('.qt-dot')) { const dot = document.createElement('span'); dot.className = 'qt-dot'; tm.appendChild(dot); }
          const ct = $$('.qt-app[data-seen]').find(x => x.dataset.seen === 'chats');
          if (ct) setTileBadge('chats', Math.max(0, (+ct.dataset.badge || 0) - cleared));
          syncFolderBadges();
          post('seen', { key: 'c:' + frame.dataset.ckey });
        }
        const chatsScr = curLi && curLi.closest && curLi.closest('.qt-screen');
        if (chatsScr && $('[data-chat-filter="unread"].is-on', chatsScr)) applyScopeFilter(chatsScr);
      } else if (!skipSeen && appId && appId !== 'chats') {
        const matches = $$('.qt-app[data-seen]').filter(x => x.dataset.seen === appId);
        const withBadge = matches.find(x => x.dataset.total !== '' && (+x.dataset.badge || 0) > 0);
        if (withBadge) {
          post('seen', { key: appId, n: +withBadge.dataset.total || 0 });
          setTileBadge(appId, 0, 0, 0);
          syncFolderBadges();
        }
      }
      const md = opened && $('[data-mail-detail]', opened);
      if (!isSnooping() && md && md.dataset.mailRead === '0' && md.dataset.mailDetail) {
        const mid = md.dataset.mailDetail;
        md.dataset.mailRead = '1';
        $$('[data-mail-id]').forEach(r => { if (r.dataset.mailId === mid) r.classList.remove('is-unread'); });
        const rb = $('[data-act="mail-read"]', md);
        if (rb) { rb.dataset.read = '1'; rb.textContent = 'Mark unread'; }
        syncMailUnread((opened && opened.dataset.app) || appId || 'mail');
        post('mail', { op: 'markRead', id: mid, busyId: 'markRead:' + mid, refresh: false });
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

  // ---- v4.52 photo tags inside app text: show the picture, or a chip that offers to make it
  (function tagPics() {
    const map = (window.__PHX__ && window.__PHX__.tagpics) || {};
    const RE = /\[(?:SOCIAL[:\-]|EMOJI:|GIF:)\s*([^\]\n]{1,80})\]/gi;
    const SKIP = 'textarea,input,script,style,[contenteditable],.qt-bubble,.qt-msgmenu,.qt-social-card,.qt-tagpic,.qt-tagpic-miss,.qt-thread-scroll';
    const fix = root => {
      const tw = document.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.nodeValue && n.nodeValue.indexOf('[') >= 0 && /\[(?:SOCIAL|EMOJI|GIF)/i.test(n.nodeValue) && !(n.parentElement && n.parentElement.closest(SKIP))) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
      const nodes = []; while (tw.nextNode()) nodes.push(tw.currentNode);
      nodes.forEach(node => {
        const txt = node.nodeValue; const frag = document.createDocumentFragment(); let last = 0, mt; RE.lastIndex = 0;
        while ((mt = RE.exec(txt))) {
          if (mt.index > last) frag.appendChild(document.createTextNode(txt.slice(last, mt.index)));
          last = RE.lastIndex;
          const id = mt[1].trim().replace(/\s+/g, '-'); const k = id.toLowerCase(); const url = Object.prototype.hasOwnProperty.call(map, k) ? map[k] : '';
          if (url === null) continue; // hidden from this phone
          const cap = id.replace(/[-_]+/g, ' ');
          if (url) {
            const fig = mk('span', 'qt-tagpic'); fig.dataset.act = 'view'; fig.dataset.src = url; fig.dataset.cap = cap;
            const im = document.createElement('img'); im.alt = cap; im.loading = 'lazy'; im.src = url; fig.appendChild(im); frag.appendChild(fig);
          } else {
            const b = mk('button', 'qt-tagpic-miss', '📷 ' + cap); b.type = 'button'; b.dataset.tagpic = mt[0]; b.title = interactive ? 'No picture yet. Tap to make one.' : 'No picture yet'; frag.appendChild(b);
          }
        }
        if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
        if (node.parentNode) node.parentNode.replaceChild(frag, node);
      });
    };
    try { fix(document.body); } catch (e) {}
    // v4.55: emoji cues ([OK], [happy]) typed inside app text become the same emoji the chat bubbles use
    const emo = (window.__PHX__ && window.__PHX__.emojis) || {};
    const EMO_RE = /\[([A-Za-z][\w -]{0,30})\]/g;
    const ESKIP = 'textarea,input,script,style,code,pre,[contenteditable],.qt-bubble,.qt-msgmenu,.qt-emo';
    const fixEmo = root => {
      if (!Object.keys(emo).length) return;
      const tw = document.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.nodeValue && n.nodeValue.indexOf('[') >= 0 && !(n.parentElement && n.parentElement.closest(ESKIP))) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
      const nodes = []; while (tw.nextNode()) nodes.push(tw.currentNode);
      nodes.forEach(node => {
        const txt = node.nodeValue; let last = 0, mt, hit = false; const frag = document.createDocumentFragment(); EMO_RE.lastIndex = 0;
        while ((mt = EMO_RE.exec(txt))) {
          const k = mt[1].trim().toLowerCase(); if (!Object.prototype.hasOwnProperty.call(emo, k)) continue;
          hit = true;
          if (mt.index > last) frag.appendChild(document.createTextNode(txt.slice(last, mt.index)));
          frag.appendChild(mk('span', 'qt-emo', emo[k])); last = EMO_RE.lastIndex;
        }
        if (!hit) return;
        if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
        if (node.parentNode) node.parentNode.replaceChild(frag, node);
      });
    };
    try { fixEmo(document.body); } catch (e) {}
    // app pictures whose photo id has no file yet (a tag lifted into the item's picture): offer to make it
    const missChip = img => {
      if (!img || img.dataset.tagpicDone) return; const id = img.dataset.photoImg || img.dataset.photoId; if (!id || !/^[\w-]{1,80}$/.test(id)) return;
      img.dataset.tagpicDone = '1';
      const b = mk('button', 'qt-tagpic-miss', '📷 ' + id.replace(/[-_]+/g, ' ')); b.type = 'button'; b.dataset.tagpic = '[SOCIAL:' + id + ']'; b.title = interactive ? 'No picture yet. Tap to make one.' : 'No picture yet';
      const host = img.closest('.qn-photo, figure') || img; if (host.parentNode) host.parentNode.insertBefore(b, host.nextSibling);
    };
    document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG' && (t.dataset.photoId || t.dataset.photoImg) && !(t.closest && t.closest('.qt-bubble, .qt-social-card'))) schedule(() => { if (!t.dataset.fb) missChip(t); }, 60); }, true);
    try { $$('img[data-photo-id], img[data-photo-img]').forEach(im => { if (im.complete && !im.naturalWidth && !im.dataset.fb && !(im.closest('.qt-bubble, .qt-social-card'))) missChip(im); }); } catch (e) {}
    let pend = null;
    try { const mo = new MutationObserver(recs => { if (pend) return; if (!recs.some(r => r.addedNodes && r.addedNodes.length)) return; pend = schedule(() => { pend = null; try { fix(document.body); } catch (e) {} try { fixEmo(document.body); } catch (e) {} }, 120); }); mo.observe(document.body, { childList: true, subtree: true }); cleanupFns.push(() => mo.disconnect()); } catch (e) {}
    window.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('[data-tagpic]'); if (!b || !interactive) return;
      e.preventDefault(); e.stopPropagation();
      $$('.qt-msgmenu').forEach(x => x.remove());
      const sh = $('.qt-phone-shell'); if (!sh) return;
      const m = mk('div', 'qt-msgmenu glass');
      const g = mk('button', '', '🎨 Generate this picture'); g.type = 'button';
      const c = mk('button', '', 'Cancel'); c.type = 'button';
      g.addEventListener('click', ev => { ev.stopPropagation(); post('msgop', { op: 'genpic', raw: b.dataset.tagpic }); b.textContent = '⏳ ' + b.textContent.replace(/^\S+\s/, ''); m.remove(); });
      c.addEventListener('click', ev => { ev.stopPropagation(); m.remove(); });
      m.appendChild(g); m.appendChild(c); sh.appendChild(m);
    }, true);
  })();
  // ---- shared helpers: clipboard, Share Sheet, voice playback, stories viewer, message & chat menus
  const copyText = (txt, done) => {
    const s = String(txt || '');
    const cb = typeof done === 'function' ? done : null;
    if (!s) { if (cb) cb(false); return; }
    const fallback = () => {
      let ta = null, ok = false;
      try {
        if (document.body && typeof document.execCommand === 'function') {
          ta = mk('textarea');
          ta.value = s;
          if (ta.style) { ta.style.position = 'fixed'; ta.style.opacity = '0'; }
          document.body.appendChild(ta);
          if (typeof ta.select === 'function') ta.select();
          ok = document.execCommand('copy') !== false;
        }
      } catch (e) {
        ok = false;
      } finally {
        if (ta && typeof ta.remove === 'function') { try { ta.remove(); } catch (e2) {} }
      }
      return ok;
    };
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        Promise.resolve(navigator.clipboard.writeText(s)).then(
          () => { if (cb) cb(true); },
          () => { const ok = fallback(); if (cb) cb(ok); }
        );
        return;
      }
    } catch (e) { /* fallback below */ }
    const ok = fallback();
    if (cb) cb(ok);
  };
  let curShareItem = null;
  function closeShare() {
    const sh = $('[data-share-sheet]');
    if (sh) {
      const cChk = $('[data-share-clue-confirm]', sh);
      if (cChk) cChk.checked = false;
      setHidden(sh, true);
    }
    curShareItem = null;
  }
  const selectShareSub = (sh, target) => {
    const tgt = String(target || '');
    const btn = tgt ? findByData('[data-act="share-pick"]', 'target', tgt, sh) : null;
    const subTarget = (btn && btn.dataset.shareSubTarget) || ((tgt === 'dm' || tgt === 'group') ? 'chats' : tgt);
    $$('[data-share-sub]', sh).forEach(p => setHidden(p, !subTarget || p.dataset.shareSub !== subTarget));
    $$('[data-act="share-pick"]', sh).forEach(b => {
      const on = !!tgt && b.dataset.target === tgt;
      b.classList.toggle('is-on', on);
      setPressed(b, on);
    });
    const sel = $('[data-share-recip]', sh);
    if (sel) {
      const kindFilter = (tgt === 'dm' || tgt === 'group') ? tgt : '';
      let curHidden = false;
      $$('option', sel).forEach(o => {
        const ok = o.dataset && o.dataset.shareKind;
        if (!ok) return;
        const hide = !!(kindFilter && ok !== kindFilter);
        setHidden(o, hide);
        o.disabled = hide;
        if (hide && sel.value === o.value) curHidden = true;
      });
      if (curHidden) sel.value = '';
    }
  };
  const SHARE_KEYS = ['kind', 'id', 'refId', 'title', 'body', 'snippet', 'url', 'source', 'img'];
  const openShare = (item, appLabel, preTarget) => {
    if (isLockActive()) return;
    const sh = $('[data-share-sheet]');
    const clean = { kind: 'link', id: '', refId: '', title: '', body: '', snippet: '', url: '', source: appLabel || '', img: '' };
    if (isPlain(item)) {
      SHARE_KEYS.forEach(k => {
        if (hasOwn(item, k) && item[k] != null) clean[k] = k === 'url' ? safeUrl(String(item[k])) : String(item[k]);
      });
    }
    if (!clean.kind) clean.kind = 'link';
    if (!clean.title) clean.title = clean.snippet || 'Shared item';
    if (!sh || !interactive) {
      const txt = [clean.title, clean.snippet && clean.snippet !== clean.title ? clean.snippet : '', clean.url].filter(Boolean).join(' — ');
      copyText(txt, ok => toast(ok ? (appLabel ? 'Copied from ' + appLabel : 'Copied') : 'Could not copy'));
      return;
    }
    curShareItem = clean;
    const ps = $('[data-share-psrc]', sh), pt = $('[data-share-ptitle]', sh), pn = $('[data-share-psnip]', sh);
    if (ps) ps.textContent = clean.source || appLabel || clean.kind || 'Share';
    if (pt) pt.textContent = clean.title;
    if (pn) pn.textContent = clean.snippet || clean.url || '';
    const note = $('[data-share-note]', sh); if (note) note.value = '';
    const mTo = $('[data-share-mail-to]', sh); if (mTo) mTo.value = '';
    const rec = $('[data-share-recip]', sh); if (rec) rec.value = '';
    const st = $('[data-share-status]', sh); if (st) st.textContent = '';
    const cChk = $('[data-share-clue-confirm]', sh); if (cChk) cChk.checked = false;
    selectShareSub(sh, preTarget || '');
    setHidden(sh, false);
  };
  const sendShare = (target, extra) => {
    if (!curShareItem || !interactive || isLockActive()) return;
    const sh = $('[data-share-sheet]');
    const noteEl = sh && $('[data-share-note]', sh);
    const st = sh && $('[data-share-status]', sh);
    if (st) st.textContent = 'Sharing…';
    const payload = Object.assign({ ckey: '', target, note: noteEl ? noteEl.value.trim() : '', item: curShareItem }, extra || {});
    const ch = (target === 'dm' || target === 'group') ? 'chats' : ((target === 'mail' || target === 'social') ? target : '');
    post('share', ch ? withBurner(payload, ch, sh) : payload);
  };

  // Zero-audio timed-transcript voice bubbles (all timers cleaned on pagehide).
  const voiceTimers = new Map();
  const memoTimers = new Map();
  const memoMarked = new Set();
  const memoPrevPlayed = new Map();
  const clueImgCache = new Map();
  const isDirectImgUrl = v => /^(?:https?:|data:|blob:|\/(?!\/))/i.test(v);
  let musicTimer = null;
  let musicPct = 0;
  let snoopViaNote = false;
  let snoopViaPhoto = false;
  let snoopViaMemo = false;
  let lastSnoopAppId = '';
  let lastDismissedAlertId = '';
  let lastVmMemoId = '';
  let shareCluePending = false;
  let lastExtraErr = '';
  let pendingMusicNp = null;
  let curMusicNp = null;
  let hasCurMusicNp = false;
  let prevMusicNp = null;
  let hasPrevMusicNp = false;
  function closeDiscSheet() {
    const ds = $('[data-disc-sheet]');
    if (ds) setHidden(ds, true);
  }
  const openDiscSheet = opts => {
    if (!interactive || isLockActive() || !isSnoopSession()) return;
    const ds = $('[data-disc-sheet]');
    if (!ds) return;
    const o = isPlain(opts) ? opts : {};
    const kEl = $('[data-disc-kind]', ds), rEl = $('[data-disc-ref]', ds);
    const aEl = $('[data-disc-about]', ds), tEl = $('[data-disc-text]', ds);
    const qEl = $('[data-disc-queue]', ds), eEl = $('[data-disc-err]', ds);
    if (kEl) kEl.value = scalarStr(o.kind, '');
    if (rEl) rEl.value = scalarStr(o.refId, '');
    if (aEl && o.aboutId) aEl.value = scalarStr(o.aboutId, ownerId);
    if (tEl) tEl.value = scalarStr(o.text, '').slice(0, 200);
    if (qEl) qEl.checked = false;
    if (eEl) eEl.textContent = '';
    setHidden(ds, false);
    if (tEl && typeof tEl.focus === 'function') tEl.focus();
  };
  const stopMemo = card => {
    const rec = memoTimers.get(card);
    if (rec) { cancelEvery(rec.id); memoTimers.delete(card); }
    if (card && card.classList) card.classList.remove('is-playing');
    const btn = card && $('[data-act="vm-play"]', card);
    if (btn) btn.textContent = '▶';
  };
  function stopAllMemos() { Array.from(memoTimers.keys()).forEach(stopMemo); }
  const toggleMemo = card => {
    if (!card || isLockActive()) return;
    if (memoTimers.has(card)) { stopMemo(card); return; }
    stopAllMemos();
    stopAllVoice();
    const id = card.dataset.vmCard || '';
    const dur = Math.max(1, finiteNum(card.dataset.dur) || 10);
    const btn = $('[data-act="vm-play"]', card);
    const tm = $('[data-vm-time]', card);
    const bars = $$('[data-vm-wave] i', card);
    const lines = $$('[data-vm-line]', card);
    let elapsed = finiteNum(card.dataset.elapsed) || 0;
    if (elapsed >= dur) elapsed = 0;
    card.classList.add('is-playing');
    if (btn) btn.textContent = '⏸';
    if (interactive && id && !memoMarked.has(id) && (card.dataset.played !== '1' || isSnoopSession())) {
      memoMarked.add(id);
      lastVmMemoId = id;
      if (!isSnooping()) {
        memoPrevPlayed.set(id, card.dataset.played || '0');
        findAllByData('[data-vm-card]', 'vmCard', id).forEach(c => { c.dataset.played = '1'; });
      }
      post('voicememos', { op: 'markPlayed', id, refresh: false });
    }
    const paint = () => {
      const frac = Math.min(1, elapsed / dur);
      if (tm) tm.textContent = fmtDur(elapsed) + ' / ' + fmtDur(dur);
      const lit = Math.round(frac * bars.length);
      bars.forEach((b, i) => b.classList.toggle('is-lit', i < lit));
      if (lines.length) {
        const cur = Math.min(lines.length - 1, Math.floor(frac * lines.length));
        lines.forEach((ln, i) => {
          ln.classList.toggle('is-done', i < cur || frac >= 1);
          ln.classList.toggle('is-active', frac < 1 && i === cur);
          ln.classList.toggle('is-pending', frac < 1 && i > cur);
        });
      }
    };
    paint();
    const tid = scheduleEvery(() => {
      if (isLockActive()) { stopMemo(card); return; }
      elapsed = Math.min(dur, elapsed + 0.25);
      card.dataset.elapsed = String(elapsed);
      paint();
      if (elapsed >= dur) {
        card.dataset.elapsed = '0';
        stopMemo(card);
      }
    }, 250);
    memoTimers.set(card, { id: tid });
  };
  function stopMusicTick() {
    if (musicTimer !== null) { cancelEvery(musicTimer); musicTimer = null; }
  }
  const startMusicTick = () => {
    stopMusicTick();
    if (isLockActive()) return;
    musicTimer = scheduleEvery(() => {
      if (isLockActive()) { stopMusicTick(); return; }
      musicPct = (musicPct + 2) % 100;
      $$('[data-mu-prog]').forEach(el => { if (el.style) el.style.width = musicPct + '%'; });
    }, 500);
  };
  const readDomNowPlaying = () => {
    if (hasCurMusicNp) return curMusicNp ? Object.assign({}, curMusicNp) : null;
    const box = $('[data-mu-np]');
    const tEl = box ? $('[data-mu-title]', box) : $('[data-mu-title]');
    const title = tEl ? String(tEl.textContent || '').trim() : '';
    if (!title || title === 'Nothing playing') return null;
    const sEl = box ? $('[data-mu-sub]', box) : $('[data-mu-sub]');
    const rawSub = sEl ? String(sEl.textContent || '').trim() : '';
    const parts = rawSub ? rawSub.split(' · ').map(s => s.trim()).filter(Boolean) : [];
    if (parts.length && (parts[parts.length - 1] === 'Playing' || parts[parts.length - 1] === 'Paused')) parts.pop();
    return {
      id: '',
      kind: '',
      title,
      artist: parts[0] || '',
      album: parts.slice(1).join(' · '),
      playing: !!(box && box.dataset && box.dataset.playing === '1'),
    };
  };
  const paintNowPlaying = np => {
    const has = isPlain(np) && !!(scalarStr(np.title) || scalarStr(np.artist));
    const playing = !!(has && np.playing !== false);
    const title = has ? (scalarStr(np.title) || 'Untitled') : 'Nothing playing';
    const artist = has ? scalarStr(np.artist) : '';
    const album = has ? scalarStr(np.album) : '';
    curMusicNp = has ? { id: scalarStr(np.id), kind: scalarStr(np.kind), title, artist, album, playing } : null;
    hasCurMusicNp = true;
    const sub = has
      ? [artist, album, playing ? 'Playing' : 'Paused'].filter(Boolean).join(' · ')
      : 'Pick a track, station, or episode';
    $$('[data-mu-np]').forEach(box => {
      box.dataset.playing = playing ? '1' : '0';
      const tEl = $('[data-mu-title]', box), sEl = $('[data-mu-sub]', box);
      if (tEl) tEl.textContent = title;
      if (sEl) sEl.textContent = sub;
    });
    const w = $('[data-widget="now-playing"]');
    if (w) {
      const wb = $('b', w), ws = $('small', w);
      let wsp = $('span', w);
      if (ws) ws.textContent = !has ? '♪ Stopped' : (playing ? '♪ Now playing' : '♪ Paused');
      if (wb) wb.textContent = title;
      if (has && artist) {
        if (!wsp) { wsp = mk('span'); w.appendChild(wsp); }
        wsp.textContent = artist;
        setHidden(wsp, false);
      } else if (wsp) {
        wsp.textContent = '';
        setHidden(wsp, true);
      }
    }
    if (!has) {
      musicPct = 0;
      $$('[data-mu-prog]').forEach(el => { if (el.style) el.style.width = '0%'; });
      stopMusicTick();
    } else if (playing) {
      startMusicTick();
    } else {
      stopMusicTick();
    }
  };
  cleanupFns.push(() => { stopAllMemos(); stopMusicTick(); });
  const setExtraErr = (kind, msg) => {
    const el = findByData('[data-extra-err]', 'extraErr', kind);
    if (el) el.textContent = scalarStr(msg, '');
  };
  const paintBurnerBar = sel => {
    if (!sel) return;
    const bar = sel.closest && sel.closest('[data-burner-bar]');
    const val = String(sel.value || '');
    if (!bar) return;
    bar.classList.toggle('is-active', !!val);
    const badge = $('[data-burner-badge]', bar);
    if (badge) {
      let lbl = val;
      if (val) {
        const opt = $$('option', sel).find(o => String(o.value || '') === val);
        if (opt) lbl = (opt.dataset && opt.dataset.label) || String(opt.textContent || val).trim();
      }
      badge.classList.toggle('is-on', !!val);
      badge.textContent = val ? ('🎭 ' + lbl) : 'SIM 1';
    }
  };
  const syncBurnerSelects = activeId => {
    const id = scalarStr(activeId, '');
    frame.dataset.activeBurner = id;
    $$('[data-burner-select]').forEach(sel => {
      const has = id && $$('option', sel).some(o => String(o.value || '') === id);
      sel.value = has ? id : '';
      paintBurnerBar(sel);
    });
  };
  const withBurner = (payload, channel, scopeEl) => {
    if (isSnooping()) return payload;
    const hasAny = frame.dataset.hasBurners === '1' || !!frame.dataset.activeBurner || !!$('[data-burner-select]');
    if (!hasAny) return payload;
    const ch = String(channel || '');
    const pickIn = root => {
      if (!root || typeof root.querySelectorAll !== 'function') return null;
      return $$('[data-burner-select]', root).find(s => !ch || s.dataset.channel === ch) || null;
    };
    const scr = scopeEl && scopeEl.closest ? scopeEl.closest('.qt-screen') : null;
    const sel = pickIn(scopeEl) || pickIn(scr) || pickIn(document);
    if (sel) payload.burnerId = String(sel.value || '');
    else payload.burnerId = '';
    return payload;
  };
  const isHostDismissibleAlert = c => {
    if (!interactive || !c || !c.dataset) return false;
    if (!String(c.dataset.alertId || '').trim()) return false;
    const btn = $('[data-act="alert-dismiss"]', c);
    return !!(btn && btn.dataset && btn.dataset.local !== '1' && String(btn.dataset.id || '').trim());
  };
  const syncAlertsOverlay = () => {
    const ov = $('[data-alerts-overlay]');
    if (!ov) return;
    const cards = $$('[data-alert-card]', ov);
    const hostDismissible = cards.filter(isHostDismissibleAlert);
    const allWrap = $('[data-alert-all-wrap]', ov);
    if (allWrap) setHidden(allWrap, hostDismissible.length <= 1);
    const hasModal = hostDismissible.some(c => c.dataset.alertSeverity === 'extreme' || c.dataset.alertSeverity === 'warning');
    ov.classList.toggle('is-modal', hasModal);
    const bd = $('.qt-alerts-backdrop', ov);
    if (bd) setHidden(bd, !hasModal);
    setHidden(ov, cards.length === 0 || isLockActive());
  };
  const renderCluesDom = list => {
    const scr = findByData('.qt-screen', 'screen', 'phxclues');
    const box = scr && $('[data-clue-list]', scr);
    if (!scr || !box) return;
    $$('img[data-photo-id]', box).forEach(im => {
      const pid = im && im.dataset ? String(im.dataset.photoId || '').trim() : '';
      if (!pid) return;
      const rawSrc = (typeof im.getAttribute === 'function' ? im.getAttribute('src') : '') || im.src || im.dataset.src || '';
      const cleanSrc = safeImg(rawSrc);
      if (cleanSrc) clueImgCache.set(pid, cleanSrc);
    });
    const canEdit = interactive && !isSnooping();
    const rawArcs = parseJson(scr.dataset.shareArcs, []);
    const arcs = (Array.isArray(rawArcs) ? rawArcs : []).filter(a => isPlain(a) && !a.hideFromMe && !a.hidden && scalarStr(a.id).trim());
    const arcMap = new Map(arcs.map(a => [scalarStr(a.id).trim(), scalarStr(a.label).trim() || 'Plot arc']));
    const arcOpts = new Map(arcMap);
    const tagSet = new Set();
    const clean = (Array.isArray(list) ? list : []).filter(c => isPlain(c) && c.hideFromMe !== true && c.hidden !== true && c.scope !== 'author' && scalarStr(c.id).trim());
    const cnt = $('[data-clue-count]', scr);
    if (cnt) cnt.textContent = String(clean.length);
    const rebuildFacet = (sel, emptyLabel, entries) => {
      if (!sel) return;
      const prev = String(sel.value || '');
      clearEl(sel);
      const o0 = mk('option', '', emptyLabel); o0.value = ''; sel.appendChild(o0);
      let keep = false;
      entries.forEach(([val, lbl]) => {
        const op = mk('option', '', lbl); op.value = val;
        if (val === prev) { op.selected = true; keep = true; }
        sel.appendChild(op);
      });
      sel.value = keep ? prev : '';
    };
    clearEl(box);
    if (!clean.length) {
      box.appendChild(mk('div', 'qt-hint', 'No clues pinned yet.'));
      rebuildFacet($('[data-facet="arc"]', scr), 'All arcs', Array.from(arcOpts.entries()));
      rebuildFacet($('[data-facet="tags"]', scr), 'All tags', []);
      applyScopeFilter(scr);
      return;
    }
    clean.forEach(c => {
      const id = scalarStr(c.id).trim();
      const title = scalarStr(c.title).trim() || 'Clue';
      const snippet = scalarStr(c.snippet).trim();
      const note = scalarStr(c.note);
      const source = scalarStr(c.source).trim();
      const rawArcId = scalarStr(c.arcId).trim();
      const arcLabel = rawArcId ? (scalarStr(c.arcLabel).trim() || arcMap.get(rawArcId) || '') : '';
      const arcId = (rawArcId && arcLabel) ? rawArcId : '';
      if (arcId && !arcOpts.has(arcId)) arcOpts.set(arcId, arcLabel);
      const stRaw = scalarStr(c.status).trim().toLowerCase();
      const status = (stRaw === 'open' || stRaw === 'linked' || stRaw === 'resolved') ? stRaw : (arcId ? 'linked' : 'open');
      const tags = (Array.isArray(c.tags) ? c.tags : []).map(t => scalarStr(t).trim()).filter(Boolean).slice(0, 12);
      tags.forEach(t => tagSet.add(t));
      const card = mk('div', 'qcl-card is-' + status);
      card.dataset.fitem = '';
      card.dataset.clueId = id;
      card.dataset.status = status;
      card.dataset.arc = arcId;
      card.dataset.tags = tags.join(',');
      const hd = mk('div', 'qcl-head');
      hd.appendChild(mk('b', '', title));
      hd.appendChild(mk('span', 'qcl-st', status));
      card.appendChild(hd);
      const cDay = finiteNum(c.day);
      const cDate = scalarStr(c.date).trim();
      const cTime = scalarStr(c.time).trim();
      const stampParts = [];
      if (cDay != null) stampParts.push('Day ' + Math.round(cDay));
      else if (cDate) stampParts.push(cDate);
      if (cTime) stampParts.push(cTime);
      const stampTxt = stampParts.join(' · ') || scalarStr(c.stamp).trim();
      const meta = [arcLabel ? '🔗 ' + arcLabel : '', source, stampTxt].filter(Boolean).join(' · ');
      if (meta) card.appendChild(mk('div', 'qa-sub', meta));
      if (snippet) card.appendChild(mk('div', 'qa-snip', snippet));
      const u = safeUrl(scalarStr(c.url));
      if (u) card.appendChild(mk('div', 'qa-sub', u));
      const imgRef = scalarStr(c.img).trim();
      let imgSrc = '';
      if (hasOwn(c, 'imgUrl') && c.imgUrl != null) {
        const hostUrl = scalarStr(c.imgUrl).trim();
        imgSrc = hostUrl ? safeImg(hostUrl) : '';
      } else if (imgRef && clueImgCache.has(imgRef)) {
        imgSrc = clueImgCache.get(imgRef);
      } else if (imgRef && isDirectImgUrl(imgRef)) {
        imgSrc = safeImg(imgRef);
      }
      if (imgSrc) {
        const im = mk('img', 'qcl-img');
        im.src = imgSrc;
        if (typeof im.setAttribute === 'function' && (typeof im.getAttribute !== 'function' || !im.getAttribute('src'))) {
          im.setAttribute('src', imgSrc);
        }
        im.alt = title; im.dataset.fallbackHide = '1';
        im.dataset.act = 'view'; im.dataset.src = imgSrc; im.dataset.photoId = imgRef; im.dataset.cap = title;
        card.appendChild(im);
      }
      if (tags.length) {
        const tw = mk('div', 'qcl-tags');
        tags.forEach(t => {
          const sp = mk('span', 'qcl-tag', '#' + t);
          if (canEdit) {
            const db = mk('button', '', '×'); db.type = 'button';
            db.dataset.act = 'clue-tag-del'; db.dataset.id = id; db.dataset.tag = t; db.dataset.busyKind = 'clue';
            sp.appendChild(db);
          }
          tw.appendChild(sp);
        });
        card.appendChild(tw);
      }
      if (canEdit) {
        const nr = mk('div', 'qx-row-inline');
        const ni = mk('textarea', 'qx-in'); ni.rows = 1; ni.maxLength = 600;
        if (typeof ni.setAttribute === 'function') { ni.setAttribute('rows', '1'); ni.setAttribute('maxlength', '600'); }
        ni.value = note; ni.placeholder = 'Add investigation note…'; ni.dataset.clueNote = '';
        const nb = mk('button', 'qx-mini-btn', 'Save'); nb.type = 'button'; nb.dataset.act = 'clue-save-note'; nb.dataset.id = id; nb.dataset.busyKind = 'clue';
        nr.appendChild(ni); nr.appendChild(nb); card.appendChild(nr);
        const tr = mk('div', 'qx-row-inline');
        const ti = mk('input', 'qx-in'); ti.type = 'text'; ti.maxLength = 32;
        if (typeof ti.setAttribute === 'function') ti.setAttribute('maxlength', '32');
        ti.placeholder = 'Add tag…'; ti.dataset.clueTagIn = '';
        const tb = mk('button', 'qx-mini-btn', '＋ Tag'); tb.type = 'button'; tb.dataset.act = 'clue-tag-add'; tb.dataset.id = id; tb.dataset.busyKind = 'clue';
        tr.appendChild(ti); tr.appendChild(tb); card.appendChild(tr);
        if (arcs.length) {
          const ar = mk('div', 'qx-row-inline');
          const sel = mk('select', 'qx-in'); sel.dataset.clueArcSel = '';
          if (typeof sel.setAttribute === 'function') sel.setAttribute('aria-label', 'Link plot arc');
          const inArcs = !!(arcId && arcMap.has(arcId));
          if (arcId && !inArcs) {
            const curOp = mk('option', '', arcLabel + ' (current)');
            curOp.value = arcId; curOp.disabled = true; curOp.selected = true;
            if (typeof curOp.setAttribute === 'function') curOp.setAttribute('disabled', '');
            sel.appendChild(curOp);
          }
          const o0 = mk('option', '', 'No arc'); o0.value = ''; sel.appendChild(o0);
          arcs.forEach(ac => {
            const aid = scalarStr(ac.id).trim();
            const op = mk('option', '', (ac.locked ? '🔒 ' : '') + (scalarStr(ac.label).trim() || 'Plot arc'));
            op.value = aid;
            if (aid === arcId) op.selected = true;
            sel.appendChild(op);
          });
          sel.value = arcId || '';
          const lb = mk('button', 'qx-mini-btn', 'Link'); lb.type = 'button'; lb.dataset.act = 'clue-link-arc'; lb.dataset.id = id; lb.dataset.busyKind = 'clue';
          ar.appendChild(sel); ar.appendChild(lb);
          if (arcId) {
            const ub = mk('button', 'qx-mini-btn', 'Unlink'); ub.type = 'button'; ub.dataset.act = 'clue-unlink-arc'; ub.dataset.id = id; ub.dataset.busyKind = 'clue';
            ar.appendChild(ub);
          }
          card.appendChild(ar);
        } else if (arcId) {
          const ar = mk('div', 'qx-btnrow');
          const ub = mk('button', 'qx-mini-btn', 'Unlink arc'); ub.type = 'button'; ub.dataset.act = 'clue-unlink-arc'; ub.dataset.id = id; ub.dataset.busyKind = 'clue';
          ar.appendChild(ub);
          card.appendChild(ar);
        }
        const br = mk('div', 'qx-btnrow');
        const isRes = status === 'resolved';
        const sb = mk('button', 'qx-mini-btn', isRes ? '↩ Reopen' : '✔ Mark solved');
        sb.type = 'button'; sb.dataset.act = 'clue-toggle-solved'; sb.dataset.id = id; sb.dataset.solved = isRes ? '1' : '0'; sb.dataset.busyKind = 'clue';
        const rb = mk('button', 'qx-mini-btn is-danger', 'Remove');
        rb.type = 'button'; rb.dataset.act = 'clue-remove'; rb.dataset.id = id; rb.dataset.busyKind = 'clue';
        br.appendChild(sb); br.appendChild(rb); card.appendChild(br);
      } else if (note) {
        card.appendChild(mk('div', 'qa-snip', '📝 ' + note));
      }
      box.appendChild(card);
    });
    rebuildFacet($('[data-facet="arc"]', scr), 'All arcs', Array.from(arcOpts.entries()));
    rebuildFacet($('[data-facet="tags"]', scr), 'All tags', Array.from(tagSet).slice(0, 20).map(t => [t, '#' + t]));
    applyScopeFilter(scr);
  };
  const stopVoice = box => {
    const rec = voiceTimers.get(box);
    if (rec) { cancelEvery(rec.id); voiceTimers.delete(box); }
    if (box && box.classList) box.classList.remove('is-playing');
    const btn = box && $('[data-act="voice-play"]', box);
    if (btn) btn.textContent = '▶';
  };
  function stopAllVoice() { Array.from(voiceTimers.keys()).forEach(stopVoice); }
  const toggleVoice = box => {
    if (!box || isLockActive()) return;
    if (voiceTimers.has(box)) { stopVoice(box); return; }
    stopAllVoice();
    const dur = Math.max(1, Number(box.dataset.dur) || 5);
    const tx = String(box.dataset.transcript || '');
    const words = tx ? tx.split(/\s+/).filter(Boolean) : [];
    const btn = $('[data-act="voice-play"]', box);
    const prog = $('[data-voice-prog]', box);
    const tm = $('[data-voice-time]', box);
    const txEl = $('[data-voice-tx]', box);
    const bars = $$('.qt-voice-wave i', box);
    let elapsed = Number(box.dataset.elapsed) || 0;
    if (elapsed >= dur) elapsed = 0;
    box.classList.add('is-playing');
    if (btn) btn.textContent = '⏸';
    const paint = () => {
      const frac = Math.min(1, elapsed / dur);
      if (prog && prog.style) prog.style.width = Math.round(frac * 100) + '%';
      if (tm) tm.textContent = fmtDur(elapsed) + ' / ' + fmtDur(dur);
      const lit = Math.round(frac * bars.length);
      bars.forEach((b, i) => b.classList.toggle('is-lit', i < lit));
      if (txEl && words.length) {
        const wn = Math.max(1, Math.ceil(frac * words.length));
        txEl.textContent = words.slice(0, wn).join(' ');
      }
    };
    paint();
    const id = scheduleEvery(() => {
      if (isLockActive()) { stopAllVoice(); return; }
      elapsed += 0.25;
      box.dataset.elapsed = String(elapsed);
      if (elapsed >= dur) {
        elapsed = dur;
        paint();
        box.dataset.elapsed = '0';
        if (txEl && tx) txEl.textContent = tx;
        if (tm) tm.textContent = fmtDur(dur);
        stopVoice(box);
        return;
      }
      paint();
    }, 250);
    voiceTimers.set(box, { id });
  };
  cleanupFns.push(stopAllVoice);

  // Ephemeral Social Stories viewer (timer cleaned on close & pagehide).
  let storyTimer = null;
  function closeStoryViewer() { if (storyTimer !== null) { cancelEvery(storyTimer); storyTimer = null; } $$('.qs-story-viewer').forEach(x => x.remove()); }
  cleanupFns.push(closeStoryViewer);
  const openStoryViewer = (list, appId, snooping, onAllViewed) => {
    if (isLockActive()) return;
    const items = (Array.isArray(list) ? list : []).filter(isPlain);
    if (!items.length) return;
    const snoop = !!(snooping || isSnooping());
    closeStoryViewer();
    const sh = $('.qt-phone-shell') || document.body;
    const v = mk('div', 'qs-story-viewer');
    const barsWrap = mk('div', 'qs-sv-bars');
    const fills = items.map(() => { const b = mk('div', 'qs-sv-bar'); const i = mk('i'); b.appendChild(i); barsWrap.appendChild(b); return i; });
    const head = mk('div', 'qs-sv-head');
    const whoEl = mk('b'); const stEl = mk('small');
    const delBtn = mk('button', '', '🗑'); delBtn.type = 'button'; if (delBtn.style) delBtn.style.marginLeft = 'auto';
    if (typeof delBtn.setAttribute === 'function') delBtn.setAttribute('aria-label', 'Delete story');
    const xBtn = mk('button', '', '✕'); xBtn.type = 'button';
    if (typeof xBtn.setAttribute === 'function') xBtn.setAttribute('aria-label', 'Close story');
    head.appendChild(whoEl); head.appendChild(stEl); head.appendChild(delBtn); head.appendChild(xBtn);
    const body = mk('div', 'qs-sv-body');
    const im = mk('img'); im.dataset.fallbackHide = '1';
    const txt = mk('div', 'qs-sv-txt');
    body.appendChild(im); body.appendChild(txt);
    const foot = mk('div', 'qs-sv-foot');
    const prevBtn = mk('button', '', '‹ Prev'); prevBtn.type = 'button';
    const vcEl = mk('span');
    const nextBtn = mk('button', '', 'Next ›'); nextBtn.type = 'button';
    foot.appendChild(prevBtn); foot.appendChild(vcEl); foot.appendChild(nextBtn);
    v.appendChild(barsWrap); v.appendChild(head); v.appendChild(body); v.appendChild(foot);
    let idx = 0, pct = 0;
    const seenIdx = new Set();
    items.forEach((it, i) => { if (it.viewed === true) seenIdx.add(i); });
    const paint = () => {
      const s = items[idx]; if (!s || isLockActive()) { closeStoryViewer(); return false; }
      pct = 0;
      if (v.style) v.style.backgroundColor = safeColor(s.bg) || '';
      whoEl.textContent = s.handle || s.by || '';
      stEl.textContent = s.stamp || '';
      const u = safeImg(s.img || '');
      if (u) { im.src = u; setHidden(im, false); if (im.style) im.style.display = ''; }
      else { clearImgSrc(im); setHidden(im, true); }
      txt.textContent = s.text || '';
      const canDel = !!(interactive && !snoop && s.own);
      setHidden(delBtn, !canDel);
      if (xBtn.style) xBtn.style.marginLeft = canDel ? '0' : 'auto';
      vcEl.textContent = (s.own && !snoop && s.viewCount != null) ? ('👁 ' + s.viewCount) : '';
      fills.forEach((f, i) => { if (f.style) f.style.width = i < idx ? '100%' : '0%'; });
      seenIdx.add(idx);
      if (!snoop && typeof onAllViewed === 'function' && seenIdx.size >= items.length) onAllViewed();
      if (interactive && s.id) {
        const vsMsg = { op: 'viewStory', app: appId, id: s.id, busyId: 'viewStory:' + s.id };
        if (!isSnoopSession()) vsMsg.snooping = snoop;
        post('social', vsMsg);
      }
      return true;
    };
    const step = d => { if (isLockActive()) { closeStoryViewer(); return; } idx += d; if (idx < 0) idx = 0; if (idx >= items.length) { closeStoryViewer(); return; } paint(); };
    prevBtn.addEventListener('click', () => step(-1));
    nextBtn.addEventListener('click', () => step(1));
    xBtn.addEventListener('click', closeStoryViewer);
    delBtn.addEventListener('click', () => { if (!interactive || snoop || isLockActive()) return; const s = items[idx]; if (s && s.own) { post('social', { op: 'deleteStory', app: appId, id: s.id, busyId: 'deleteStory:' + s.id }); closeStoryViewer(); } });
    sh.appendChild(v);
    if (!paint()) return;
    storyTimer = scheduleEvery(() => {
      if (isLockActive()) { closeStoryViewer(); return; }
      pct += 2;
      if (fills[idx] && fills[idx].style) fills[idx].style.width = Math.min(100, pct) + '%';
      if (pct >= 100) step(1);
    }, 100);
  };

  let activeQuote = null;
  const setQuote = (who, text) => {
    const bar = $('[data-quote-bar]');
    if (!who && !text) { activeQuote = null; if (bar) setHidden(bar, true); return; }
    activeQuote = { who: String(who || '').slice(0, 40), text: String(text || '').slice(0, 120) };
    if (bar) {
      const w = $('[data-quote-who]', bar), t = $('[data-quote-text]', bar);
      if (w) w.textContent = 'Replying to ' + (activeQuote.who || 'message');
      if (t) t.textContent = activeQuote.text;
      setHidden(bar, false);
    }
    const inp = $('.qt-input-real'); if (inp && typeof inp.focus === 'function') inp.focus();
  };
  let draftTimer = null;
  const flushDraft = inp => {
    if (!interactive || isLockActive() || isSnoopSession() || !inp || !frame.dataset.ckey) return;
    post('chat', { op: 'draft', ckey: frame.dataset.ckey, draft: String(inp.value || '') });
  };
  cleanupFns.push(() => { if (draftTimer !== null) { cancelTimer(draftTimer); draftTimer = null; } });

  let openChatMenu = () => {};
  // ---- tap / long-press / right-click a message: react, quote, forward, unsend, edit, delete, regen
  if (interactive) {
    let pressT = null;
    const reactions = parseJson(frame.dataset.reactions, ['❤️', '👍', '😂', '😮', '😢', '🔥']);
    const openMenu = b => {
      if (isLockActive()) return;
      closeMenus();
      const sh = $('.qt-phone-shell'); if (!sh) return;
      const m = mk('div', 'qt-msgmenu glass');
      const raw = b.dataset.raw || '';
      const ckey = b.dataset.ckey || frame.dataset.ckey || '';
      const isOwn = b.dataset.own === '1';
      const isText = !/^\[(?:SOCIAL[:\-]|CALLBACK(?:\s*[:\-]|\])|(?:SHARE|VOICE|LOC):)/i.test(raw);
      const rbar = mk('div', 'qt-msgmenu-reacts');
      (Array.isArray(reactions) ? reactions : []).slice(0, 8).forEach(em => {
        const rb = mk('button', '', em); rb.type = 'button'; rb.dataset.react = String(em);
        rbar.appendChild(rb);
      });
      m.appendChild(rbar);
      const addBtn = (op, label) => { const bt = mk('button', '', label); bt.type = 'button'; bt.dataset.mop = op; m.appendChild(bt); };
      addBtn('quote', '↩ Quote reply');
      addBtn('forward', '↗ Forward');
      if (isOwn) addBtn('unsend', '↩ Unsend');
      let ta = null;
      if (isText) { ta = mk('textarea', 'qt-msgedit'); ta.rows = 2; ta.value = raw; m.appendChild(ta); addBtn('edit', '💾 Save edit'); }
      if (/^\[(?:SOCIAL[:\-]|EMOJI:|GIF:)\s*[^\]]+\]$/i.test(raw.trim())) addBtn('genpic', '🎨 Generate this picture');
      addBtn('delete', '🗑 Delete message');
      addBtn('regen', '↻ Regenerate this screen');
      addBtn('undo', '↶ Undo last phone AI result');
      addBtn('close', 'Cancel');
      m.addEventListener('click', ev => {
        if (isLockActive()) { m.remove(); return; }
        const rb = ev.target.closest('[data-react]');
        if (rb) {
          ev.stopPropagation();
          post('chat', { op: 'react', ckey, msgKey: b.dataset.msgKey || '', who: b.dataset.who || '', time: b.dataset.time || '', raw, emoji: rb.dataset.react });
          m.remove();
          return;
        }
        const o = ev.target.closest('[data-mop]'); if (!o) return; ev.stopPropagation();
        const op = o.dataset.mop;
        if (op === 'quote') setQuote(b.dataset.handle || b.dataset.who || '', raw);
        else if (op === 'forward') {
          const sm = /^\[SOCIAL[:\-]\s*([^\]]+)\]$/i.exec(raw.trim());
          const cbBody = raw.trim().replace(/^\[QUOTE:[^|\]]*\|[^\]]*\]\s*/i, '');
          const cm = !sm ? /^\[CALLBACK\s*[:\-]\s*([^|\]\s]+)/i.exec(cbBody) : null;
          openShare({ kind: 'message', title: 'Forwarded from ' + (b.dataset.handle || b.dataset.who || 'chat'), body: raw, snippet: raw.slice(0, 180), img: sm ? sm[1].trim() : (cm ? cm[1].trim() : ''), source: 'Messages' }, 'Messages');
        } else if (op === 'unsend' && isOwn) post('chat', { op: 'unsend', ckey, who: b.dataset.who, raw });
        else if (op !== 'close') post('msgop', { op, ckey, who: b.dataset.who, raw, text: ta ? ta.value : null });
        m.remove();
      });
      sh.appendChild(m);
    };
    openChatMenu = li => {
      if (isLockActive()) return;
      closeMenus();
      const sh = $('.qt-phone-shell'); if (!sh || !li) return;
      const m = mk('div', 'qt-msgmenu glass');
      const title = mk('b', '', li.dataset.chatname || 'Chat'); if (title.style) title.style.padding = '4px 6px';
      m.appendChild(title);
      const pinned = li.dataset.pinned === '1', muted = li.dataset.muted === '1', archived = li.dataset.archived === '1';
      const addBtn = (op, label) => { const bt = mk('button', '', label); bt.type = 'button'; bt.dataset.cop = op; m.appendChild(bt); };
      addBtn('pin', pinned ? '📌 Unpin chat' : '📌 Pin chat');
      addBtn('mute', muted ? '🔔 Unmute chat' : '🔕 Mute chat');
      addBtn('archive', archived ? '📥 Unarchive chat' : '📦 Archive chat');
      addBtn('mine', '🗑 Delete chat on this phone');
      addBtn('all', '🗑 Delete for everyone in it');
      addBtn('close', 'Cancel');
      m.addEventListener('click', ev => {
        if (isLockActive()) { m.remove(); return; }
        const o = ev.target.closest('[data-cop]'); if (!o) return; ev.stopPropagation();
        const op = o.dataset.cop;
        if (op === 'pin' || op === 'mute' || op === 'archive') {
          const next = op === 'pin' ? !pinned : (op === 'mute' ? !muted : !archived);
          li.dataset[op === 'pin' ? 'pinned' : (op === 'mute' ? 'muted' : 'archived')] = next ? '1' : '0';
          post('chat', { op, ckey: li.dataset.ckey, on: next });
        } else if (op === 'mine' || op === 'all') {
          post('delchat', { ckey: li.dataset.ckey, everyone: op === 'all', name: li.dataset.chatname || '' });
        }
        m.remove();
      });
      sh.appendChild(m);
    };
    let chatPressed = false, bubPressed = false;
    document.addEventListener('contextmenu', e => {
      if (isLockActive()) return;
      const li = e.target.closest('.qt-li[data-ckey]');
      if (li && li.dataset.ckey) { e.preventDefault(); openChatMenu(li); return; }
      const b = e.target.closest('.qt-bubble[data-raw]');
      if (!b) return;
      e.preventDefault(); openMenu(b);
    });
    document.addEventListener('pointerdown', e => {
      if (isLockActive()) return;
      const li = e.target.closest('.qt-li[data-ckey]');
      if (li && li.dataset.ckey) {
        cancelTimer(pressT); chatPressed = false; bubPressed = false;
        pressT = schedule(() => { if (!isLockActive()) { chatPressed = true; openChatMenu(li); } }, 550);
        return;
      }
      const b = e.target.closest('.qt-bubble[data-raw]');
      if (!b) return;
      cancelTimer(pressT); bubPressed = false;
      pressT = schedule(() => { if (!isLockActive()) { bubPressed = true; openMenu(b); } }, 550);
    });
    document.addEventListener('click', e => {
      if (chatPressed && e.target.closest('.qt-li')) { e.stopPropagation(); e.preventDefault(); chatPressed = false; return; }
      if (bubPressed && e.target.closest('.qt-bubble')) { e.stopPropagation(); e.preventDefault(); bubPressed = false; return; }
      chatPressed = false; bubPressed = false;
      if (!e.target.closest('.qt-msgmenu')) closeMenus();
      if (e.target.closest('[data-act]') || e.target.closest('.qt-msgmenu')) return;
      if (isLockActive()) return;
      const b = e.target.closest('.qt-bubble[data-raw]');
      if (!b) return;
      try {
        const sel = (typeof window !== 'undefined' && typeof window.getSelection === 'function') ? window.getSelection() : null;
        if (sel && String(typeof sel.toString === 'function' ? sel.toString() : '').trim()) return;
      } catch (e2) {}
      openMenu(b);
    }, true);
    ['pointerup', 'pointerleave', 'pointercancel', 'scroll'].forEach(t => document.addEventListener(t, () => { cancelTimer(pressT); pressT = null; }, true));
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
  document.addEventListener('input', e => {
    const r = e.target && e.target.closest && e.target.closest('[data-cc-range]');
    if (r && !isLockActive()) applyLookVar(r.dataset.ccRange, r.value);
    if (interactive && !isLockActive() && e.target && e.target.classList && e.target.classList.contains('qt-input-real')) {
      cancelTimer(draftTimer);
      const inp = e.target;
      draftTimer = schedule(() => { draftTimer = null; flushDraft(inp); }, 450);
    }
  });
  document.addEventListener('change', e => {
    const bSel = e.target && e.target.closest && e.target.closest('[data-burner-select]');
    if (bSel) {
      if (isLockActive() || isSnooping()) return;
      const val = String(bSel.value || '');
      paintBurnerBar(bSel);
      if (interactive) {
        setBusy(bSel, 'burner', 'select');
        post('burner', { op: 'select', id: val, refresh: false });
      }
      return;
    }
    const wxSel = e.target && e.target.closest && e.target.closest('[data-wx-area]');
    if (wxSel && !isLockActive()) { if (interactive) post('weather', { op: 'setArea', area: wxSel.value, refresh: false }); return; }
    const fac = e.target && e.target.closest && e.target.closest('[data-facet]');
    if (fac) { applyScopeFilter(fac.closest('.qa-tabpane') || fac.closest('.qt-screen') || document); return; }
    const up = e.target && e.target.closest && e.target.closest('[data-cam-upload]');
    if (up) {
      if (!interactive || isLockActive()) { up.value = ''; return; }
      const file = up.files && up.files[0];
      if (!file) return;
      const cam = up.closest('[data-cam-root]');
      const shutter = cam && $('[data-act="snap"]', cam);
      if (activeFileReader || (shutter && shutter.classList.contains('is-busy'))) { up.value = ''; return; }
      const mime = String(file.type || '').trim().toLowerCase();
      const fname = String(file.name || '');
      const decName = decodePct(fname);
      if ((mime && !RASTER_UPLOAD_MIMES.includes(mime)) || /\.svgz?(?:$|\.)/i.test(fname) || /\.svgz?(?:$|\.)/i.test(decName)) {
        toast('Only PNG, JPEG, GIF, WebP, AVIF, or BMP images are allowed.'); up.value = ''; return;
      }
      const sz = finiteNum(file.size);
      if (sz == null || !(sz > 0 && sz <= 5242880)) {
        toast(sz != null && sz > 5242880 ? 'Image must be 5 MB or smaller.' : 'Invalid image file.'); up.value = ''; return;
      }
      const mode = (cam && cam.dataset.mode) || 'photo';
      const facing = (cam && cam.dataset.facing) || 'rear';
      const hintEl = cam && $('[data-camhint]', cam);
      const caption = hintEl ? hintEl.value.trim() : '';
      if (typeof FileReader !== 'function') { toast('File upload unavailable.'); up.value = ''; return; }
      if (shutter) setBusy(shutter, 'snap', 'upload');
      const fr = new FileReader();
      activeFileReader = fr;
      fr.onload = () => {
        if (activeFileReader !== fr) return;
        activeFileReader = null;
        up.value = '';
        if (!interactive || isLockActive()) { clearBusy('snap', 'upload'); return; }
        const dataUrl = typeof fr.result === 'string' ? fr.result.trim() : '';
        if (!RASTER_DATA_RE.test(dataUrl)) { clearBusy('snap', 'upload'); toast('Invalid image file.'); return; }
        post('camera', { op: 'upload', id: 'upload', busyId: 'upload', dataUrl, name: fname || 'photo', caption, mode, facing, stayOnCamera: true });
      };
      fr.onerror = () => { if (activeFileReader === fr) activeFileReader = null; up.value = ''; clearBusy('snap', 'upload'); toast('Could not read image.'); };
      fr.onabort = () => { if (activeFileReader === fr) activeFileReader = null; up.value = ''; clearBusy('snap', 'upload'); };
      fr.readAsDataURL(file);
      return;
    }
    const r = e.target && e.target.closest && e.target.closest('[data-cc-range]');
    if (r) { if (isLockActive()) { toast('Unlock phone first'); return; } const v = Number(r.value); applyLookVar(r.dataset.ccRange, v); if (interactive) post('setting', { key: 'phoneLook.' + r.dataset.ccRange, value: v }); return; }
    const t = e.target.closest('[data-set]'); if (!t || isLockActive()) return;
    const val = t.type === 'checkbox' ? t.checked : (t.type === 'number' || t.type === 'range') ? Number(t.value) : t.value;
    if (t.dataset.set === 'phoneLook.sounds') {
      soundsOn = !!val;
      frame.dataset.sounds = soundsOn ? '1' : '0';
      $$('[data-act="cc-toggle"][data-k="sounds"]').forEach(b => b.classList.toggle('is-on', soundsOn));
    }
    if (t.dataset.set === 'phoneLook.textSize') applyLookVar('textSize', val);
    if (t.dataset.set === 'phoneLook.frost') applyLookVar('frost', val);
    if (interactive) post('setting', { key: t.dataset.set, value: val });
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
    if (want && want !== 'lock' && !isAppDisabled(want)) hydrateLazyScreen(want);
    const dst = (want && want !== 'lock' && !isAppDisabled(want) && $$('.qt-screen').some(s => s.dataset.screen === want)) ? want : 'chat';
    stack.length = 0;
    if (interactive && needRefresh) {
      $$('.qt-folder-pop').forEach(p => p.remove());
      $$('.qt-screen').forEach(s => s.classList.toggle('is-active', s.dataset.screen === dst));
      stack.push(dst);
      return;
    }
    show(dst);
    syncAlertsOverlay();
    if ($('[data-mu-np][data-playing="1"]')) startMusicTick();
    const nc = $('.qt-nc');
    if (nc) {
      $$('[data-act="cc-toggle"],[data-act="cc-launcher"],[data-cc-range]', nc).forEach(el => { el.disabled = false; if (el.removeAttribute) el.removeAttribute('disabled'); });
      const markBtn = $('[data-act="nc-markall"]', nc);
      if (markBtn) markBtn.hidden = (nc.dataset.ncView || 'nc') !== 'nc';
    }
    if (call && typeof call.restoreActive === 'function') call.restoreActive();
  };
  const tryUnlock = btn => {
    const ls = $('.qt-screen[data-screen="lock"]');
    if (isSnoopSession()) {
      if (!interactive) return;
      const uBtn = btn || (ls && ($('[data-act="snoop-unlock-device"]', ls) || $('[data-act="unlock"]', ls)));
      if (uBtn && uBtn.classList && uBtn.classList.contains('is-busy')) return;
      const inp = ls && ($('[data-snoop-dev-code]', ls) || $('[data-lock-input]', ls));
      const err = ls && ($('[data-snoop-dev-err]', ls) || $('[data-lock-err]', ls));
      const code = inp ? String(inp.value || '').trim() : '';
      if (inp) inp.value = '';
      if (err) err.textContent = '';
      if (uBtn) setBusy(uBtn, 'snoop', 'unlockDevice');
      post('snoop', { op: 'unlockDevice', code });
      return;
    }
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

  // ---- action helpers (browser, notes, calendar, phone keypad, double-tap, camera)
  const safeCssUrl = u => 'url("' + String(u).replace(/["'()\\]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase()) + '")';
  let lastTapEl = null, lastTapAt = 0, lastDblEl = null, lastDblAt = 0;
  let lastSearchOut = null, lastSearchQ = '', lastSearchApp = '', inlineSearchTimer = null;
  let lastReaderPage = null, lastShot = null, camDirty = false, prevCamSnap = null;
  const pendingPosts = new Map();
  const pendingNoteOps = [];
  const noteSavedSnap = new WeakMap();
  const noteSnapOf = wrap => {
    const tEl = $('[data-note-title]', wrap), bEl = $('[data-note]', wrap);
    const t = tEl ? String(tEl.value || '').trim() : '';
    const b = bEl ? String(bEl.value != null ? bEl.value : (bEl.innerText || '')) : '';
    return t + '\n\0' + b;
  };
  $$('[data-note-wrap]').forEach(w => {
    noteSavedSnap.set(w, noteSnapOf(w));
    const iEl = $('[data-note-img]', w);
    if (iEl) w.dataset.savedImg = String(iEl.value || '');
  });
  const takeNotePin = scope => {
    const pEl = scope && $('[data-note-pin-input]', scope);
    if (!pEl) return { has: false, pin: '' };
    const pin = String(pEl.value || '').trim();
    pEl.value = '';
    return { has: true, pin };
  };
  const syncNoteCard = (wrap, payload) => {
    if (!wrap || !payload) return;
    const nid = payload.id || wrap.dataset.noteId || '';
    const card = nid ? findByData('[data-note-card]', 'noteCard', nid) : null;
    if (card) {
      if (hasOwn(payload, 'title')) {
        const b = $('b', card);
        if (b) {
          const pinBtn = $('[data-act="note-pin"]', wrap);
          const isPinned = pinBtn ? pinBtn.dataset.pinned === '1' : String(b.textContent || '').startsWith('📌 ');
          const isLocked = wrap.dataset.locked === '1';
          b.textContent = (isPinned ? '📌 ' : '') + (isLocked ? '🔒 ' : '') + (payload.title || (isLocked ? 'Locked note' : 'Untitled'));
        }
      }
      if (hasOwn(payload, 'body')) {
        const pv = $('.qn-cprev', card);
        if (pv) pv.textContent = String(payload.body || '').slice(0, 90);
      }
      if (hasOwn(payload, 'tint')) {
        if (payload.tint) card.dataset.tint = payload.tint;
        else if (typeof card.removeAttribute === 'function') card.removeAttribute('data-tint');
        else delete card.dataset.tint;
      }
      if (hasOwn(payload, 'folder')) card.dataset.folder = payload.folder || '';
      if (hasOwn(payload, 'tags') && Array.isArray(payload.tags)) {
        const tj = payload.tags.join(',');
        card.dataset.tags = tj; card.dataset.tag = tj;
      }
      if (hasOwn(payload, 'folder') || hasOwn(payload, 'tags')) {
        const fld = card.dataset.folder || '';
        const tgs = String(card.dataset.tags || '').split(',').filter(Boolean);
        const stEl = $('.qn-stamp', wrap);
        const stamp = stEl ? String(stEl.textContent || '').trim() : '';
        const metaTxt = [fld ? '📁 ' + fld : ''].concat(tgs.slice(0, 2).map(t => '#' + t)).concat([stamp]).filter(Boolean).join(' · ');
        let cm = $('.qn-cmeta', card);
        if (metaTxt) { if (!cm) { cm = mk('small', 'qn-cmeta'); card.appendChild(cm); } cm.textContent = metaTxt; }
        else if (cm) cm.remove();
      }
    }
    $$('[data-act="share"]', wrap).forEach(sb => {
      const cur = parseJson(sb.dataset.shareItem, null);
      if (!isPlain(cur)) return;
      const next = {};
      SHARE_KEYS.forEach(k => { if (hasOwn(cur, k)) next[k] = cur[k]; });
      if (hasOwn(payload, 'title')) next.title = payload.title || 'Note';
      if (hasOwn(payload, 'body')) { next.body = payload.body || ''; next.snippet = String(payload.body || '').slice(0, 220); }
      if (hasOwn(payload, 'img')) next.img = payload.img || '';
      sb.dataset.shareItem = JSON.stringify(next);
    });
  };
  const syncWorkKpis = scr => {
    if (!scr) return;
    const kpis = $$('.qwk-kpi b', scr);
    if (kpis[0] && /^\d+$/.test(String(kpis[0].textContent || '').trim())) {
      kpis[0].textContent = String($$('[data-work-id]', scr).filter(r => r.dataset.read === '0').length);
    }
    if (kpis[1] && /^\d+$/.test(String(kpis[1].textContent || '').trim())) {
      kpis[1].textContent = String($$('[data-act="work-task-toggle"]', scr).filter(b => b.dataset.done !== '1').length);
    }
  };
  const syncTabCount = (scr, tabKey, count, fallbackBase) => {
    const tab = scr && findByData('[data-tab]', 'tab', tabKey, scr);
    if (!tab) return;
    const base = String(tab.textContent || fallbackBase).replace(/\s*·\s*\d+$/, '') || fallbackBase;
    tab.textContent = base + (count > 0 ? ' · ' + count : '');
  };
  const syncPhotoFav = (pid, on, srcCell) => {
    const low = String(pid || '').toLowerCase();
    if (!low) return;
    const idOf = c => String((c && c.dataset && (c.dataset.photoId || c.dataset.photoImg || c.dataset.photoKey)) || '').toLowerCase();
    $$('.qg-cell').forEach(c => {
      if (idOf(c) !== low) return;
      c.dataset.fav = on ? '1' : '0';
      const h = $('.qg-fav', c);
      if (on && !h) c.appendChild(mk('span', 'qg-fav', '♥'));
      else if (!on && h) h.remove();
    });
    const favSec = $('[data-albsec="favorites"]');
    const fg = favSec && $('.qg-grid', favSec);
    if (fg && (!srcCell || (srcCell.dataset.hidden !== '1' && srcCell.dataset.deleted !== '1'))) {
      const existing = $$('.qg-cell', fg).find(c => idOf(c) === low);
      if (on && !existing && srcCell && typeof srcCell.cloneNode === 'function') fg.appendChild(srcCell.cloneNode(true));
      else if (!on && existing) existing.remove();
      const cnt = $$('.qg-cell', fg).length;
      const hs = $('.qg-albhead small', favSec); if (hs) hs.textContent = String(cnt);
      const cs2 = $('[data-album="favorites"] small'); if (cs2) cs2.textContent = String(cnt);
    }
  };
  const CAM_DS_KEYS = ['act', 'go', 'src', 'photoId', 'photoImg', 'photoKey', 'photoMut', 'cap', 'rawCap'];
  const snapCamEl = el => {
    if (!el) return null;
    const ds = {};
    CAM_DS_KEYS.forEach(k => { ds[k] = el.dataset && el.dataset[k] !== undefined ? el.dataset[k] : null; });
    const clone = typeof el.cloneNode === 'function' ? el.cloneNode(true) : null;
    return {
      className: el.className || '',
      styleAttr: typeof el.getAttribute === 'function' ? el.getAttribute('style') : null,
      bgImg: (el.style && el.style.backgroundImage) || '',
      text: el.textContent || '',
      children: clone && clone.childNodes ? Array.from(clone.childNodes) : (clone && clone.children ? Array.from(clone.children) : []),
      ds,
    };
  };
  const restoreCamEl = (el, snap) => {
    if (!el || !snap) return;
    el.className = snap.className;
    if (snap.styleAttr != null && typeof el.setAttribute === 'function') el.setAttribute('style', snap.styleAttr);
    else if (typeof el.removeAttribute === 'function') el.removeAttribute('style');
    if (el.style) el.style.backgroundImage = snap.bgImg;
    clearEl(el);
    if (snap.children.length) snap.children.forEach(ch => el.appendChild(ch));
    else if (snap.text) el.textContent = snap.text;
    CAM_DS_KEYS.forEach(k => {
      if (snap.ds[k] != null) el.dataset[k] = snap.ds[k];
      else if (el.dataset) delete el.dataset[k];
    });
  };
  const cleanMailAtts = raw => {
    const arr = typeof raw === 'string' ? parseJson(raw, []) : raw;
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (let i = 0; i < arr.length && out.length < 8; i++) {
      const it = arr[i];
      if (!isPlain(it)) continue;
      out.push({
        kind: hasOwn(it, 'kind') && it.kind != null ? String(it.kind) : '',
        name: hasOwn(it, 'name') && it.name != null ? String(it.name) : '',
        img: hasOwn(it, 'img') && it.img != null ? String(it.img) : '',
        url: hasOwn(it, 'url') && it.url != null ? safeUrl(String(it.url)) : '',
        snippet: hasOwn(it, 'snippet') && it.snippet != null ? String(it.snippet) : '',
      });
    }
    return out;
  };
  const triggerDblLike = el => {
    const now = Date.now();
    if (lastDblEl === el && now - lastDblAt < 250) return;
    lastDblEl = el; lastDblAt = now;
    const p = el.closest('.qs-post'), h = $('.qs-heart', el), lk = p && $('[data-act="like"]', p);
    if (h) { h.classList.remove('is-on'); void h.offsetWidth; h.classList.add('is-on'); }
    if (lk && !lk.classList.contains('is-on')) lk.click();
  };
  document.addEventListener('dblclick', e => {
    if (!e.target || !e.target.closest) return;
    if (e.target.closest('.qs-cb-view,[data-act="view"]')) return;
    const a = e.target.closest('[data-act="dbl"]');
    if (!a || isLockActive()) return;
    const inner = e.target.closest('[data-act]');
    if (inner && inner !== a && a.contains(inner)) return;
    triggerDblLike(a);
  });
  const openMailCompose = (appId, vals) => {
    const aid = appId || (($('[data-mail-form]') || {}).dataset || {}).app || 'mail';
    const scr = findByData('.qt-screen', 'screen', aid + '-compose');
    const form = scr && $('[data-mail-form]', scr);
    if (!form) { toast('Mail is unavailable.'); return; }
    const v = isPlain(vals) ? vals : {};
    const atts = cleanMailAtts(v.attachments);
    $$('[data-mf]', form).forEach(el => {
      const k = el.dataset.mf;
      if (k === 'img') {
        const want = v.img != null ? String(v.img) : '';
        if (el.tagName === 'SELECT') {
          $$('option[data-temp-img="1"]', el).forEach(o => o.remove());
          if (want && !$$('option', el).some(o => o.value === want)) {
            const opt = mk('option', '', '📎 ' + want);
            if (typeof opt.setAttribute === 'function') opt.setAttribute('value', want);
            opt.value = want;
            opt.dataset.tempImg = '1';
            el.appendChild(opt);
          }
        }
        el.value = want;
      } else if (k === 'attachments') {
        el.value = atts.length ? JSON.stringify(atts) : '';
      } else if (k === 'draftId' || k === 'replyTo' || k === 'to' || k === 'subject' || k === 'body') {
        el.value = v[k] != null ? String(v[k]) : '';
      }
    });
    const attBox = $('[data-mail-atts]', form);
    if (attBox) {
      clearEl(attBox);
      if (atts.length) {
        atts.forEach(at => attBox.appendChild(mk('span', '', '📎 ' + (at.name || at.img || at.url || 'Attachment'))));
        setHidden(attBox, false);
      } else {
        setHidden(attBox, true);
      }
    }
    show(aid + '-compose');
  };
  const openSaveUnknown = num => {
    const scr = findByData('.qt-screen', 'screen', 'contact-new');
    const form = scr && $('[data-contact-form]', scr);
    if (!form) return;
    $$('[data-cf]', form).forEach(el => { el.value = ''; });
    const n = String(num || '').trim();
    const nEl = $('[data-new-number]', form);
    if (nEl) nEl.value = n;
    form.dataset.saveUnknown = n ? '1' : '0';
    show('contact-new');
  };
  const openPhoneQuick = (mode, cid, number, name) => {
    const box = $('[data-qp-quick]');
    if (!box) return;
    const scr = box.closest('.qt-screen');
    if (scr && scr.dataset.screen && !scr.classList.contains('is-active')) show(scr.dataset.screen);
    box.dataset.mode = mode;
    box.dataset.cid = cid || '';
    box.dataset.number = number || '';
    const t = $('[data-qp-qtitle]', box);
    if (t) t.textContent = (mode === 'vm' ? '📼 Voicemail for ' : '💬 Text ') + (name || number || cid || 'contact');
    const ta = $('[data-qp-qtext]', box);
    setHidden(box, false);
    if (ta) { ta.value = ''; if (typeof ta.focus === 'function') ta.focus(); }
  };
  const syncKeypadMatch = pane => {
    if (!pane) return;
    const nEl = $('[data-num]', pane), mEl = $('[data-qp-match]', pane), sBtn = $('[data-act="keypad-save"]', pane);
    const raw = nEl ? String(nEl.textContent || '') : '';
    const norm = normDial(raw);
    if (!norm) { if (mEl) mEl.textContent = ''; if (sBtn) setHidden(sBtn, true); return; }
    const dir = parseJson(pane.dataset.qpDir, []);
    const list = Array.isArray(dir) ? dir : [];
    const exact = list.find(d => d && d.norm === norm);
    const partial = !exact && norm.length >= 2 ? list.find(d => d && String(d.norm || '').includes(norm)) : null;
    const hit = exact || partial;
    if (mEl) mEl.textContent = hit ? ((hit.kind === 'hotline' ? '☎ ' : '👤 ') + hit.label + (exact ? '' : ' · ' + hit.number)) : '';
    if (sBtn) setHidden(sBtn, !!exact || norm.length < 2);
  };
  const findReader = appId => {
    if (appId) {
      const r = findByData('[data-br-reader]', 'app', appId);
      if (r) return r;
    }
    return $('[data-br-reader]');
  };
  const paintReader = (rd, page, metaExtra, opts) => {
    if (!rd || !isPlain(page)) return;
    const loading = !!(opts && opts.loading);
    const aid = rd.dataset.app || 'browser';
    const url = safeUrl(page.url || '');
    const title = String(page.title || url || 'Page');
    const body = String(page.body != null ? page.body : (page.snippet || ''));
    const snippet = String(page.snippet || body).slice(0, 220);
    const source = String(page.source || '');
    const kind = String(page.kind || 'web');
    const refId = String(page.refId || page.id || '');
    lastReaderPage = { app: aid, id: String(page.id || ''), refId, kind, url, title, body, snippet, source };
    rd.dataset.page = JSON.stringify(lastReaderPage);
    rd.dataset.loading = loading ? '1' : '0';
    const uEl = $('[data-br-rurl]', rd), mEl = $('[data-br-rmeta]', rd), tEl = $('[data-br-rtitle]', rd), bEl = $('[data-br-rbody]', rd);
    if (uEl) uEl.textContent = url;
    if (mEl) mEl.textContent = [source, metaExtra || (page.local === false ? 'AI expanded' : '')].filter(Boolean).join(' · ');
    if (tEl) tEl.textContent = title;
    if (bEl) bEl.textContent = body || (loading ? 'Loading…' : '');
    const bmBtn = $('[data-act="br-bookmark"]', rd);
    if (bmBtn) {
      const brScr = findByData('.qt-screen', 'screen', aid);
      const isBm = !!(brScr && $$('.qbr-bm', brScr).some(b => (url && b.dataset.url === url) || (!url && title && b.dataset.title === title)));
      bmBtn.classList.toggle('is-on', isBm);
    }
  };
  const openReader = (appId, info) => {
    const rd = findReader(appId);
    const aid = (rd && rd.dataset.app) || appId || 'browser';
    if (!rd) { toast('Browser is unavailable.'); return; }
    const url = safeUrl(info.url || '');
    const snip = String(info.snippet || '');
    paintReader(rd, { id: info.id || '', refId: info.refId || '', kind: info.kind || 'web', url, title: info.title || url || 'Page', snippet: snip, body: snip, source: info.source || '' }, interactive ? 'Loading local page…' : '', { loading: interactive && !snip });
    show(aid + '-reader');
    if (interactive) {
      post('browser', { op: 'open', app: aid, id: info.id || '', refId: info.refId || '', kind: info.kind || '', url, title: info.title || '' });
    }
  };
  const renderSearchResults = (out, appId, answer, results) => {
    if (!out) return;
    if (out.dataset) delete out.dataset.searching;
    clearEl(out);
    const ansTxt = answer ? String(answer) : '';
    if (ansTxt) {
      const ans = mk('div', 'qb-result is-answer');
      ans.appendChild(mk('div', '', ansTxt));
      out.appendChild(ans);
    }
    const list = Array.isArray(results) ? results : [];
    let count = 0;
    list.forEach(r => {
      if (!isPlain(r)) return;
      count++;
      const url = safeUrl(r.url || '');
      const row = mk('div', 'qb-result');
      row.dataset.act = 'br-open';
      row.dataset.app = appId || 'browser';
      row.dataset.id = String(r.id || '');
      row.dataset.refId = String(r.refId || '');
      row.dataset.kind = String(r.kind || 'web');
      row.dataset.url = url;
      row.dataset.title = String(r.title || '');
      row.dataset.snippet = String(r.snippet || '');
      row.dataset.source = String(r.source || '');
      row.appendChild(mk('small', '', url));
      row.appendChild(mk('b', '', r.title || ''));
      row.appendChild(mk('div', '', r.snippet || ''));
      out.appendChild(row);
    });
    if (!ansTxt && !count) out.appendChild(mk('div', 'qt-hint', 'No results found.'));
  };
  const runSearch = (inp, useAi, btn) => {
    if (!inp || isLockActive()) return;
    if (btn && btn.classList && btn.classList.contains('is-busy')) return;
    const q = String(inp.value || '').trim();
    if (!q) return;
    const appId = inp.dataset.search || 'browser';
    const scr = inp.closest('.qt-screen');
    const out = (scr && findByData('[data-results]', 'results', appId, scr)) || (scr && $('[data-results]', scr)) || findByData('[data-results]', 'results', appId);
    lastSearchOut = out || null;
    lastSearchQ = q;
    lastSearchApp = appId;
    if (out) {
      if (out.dataset) { out.dataset.searching = '1'; out.dataset.searchQ = q; }
      clearEl(out);
      out.appendChild(mk('div', 'qt-hint', useAi ? 'Searching with AI…' : 'Searching…'));
    }
    const rawTld = String(PHX.tld || frame.dataset.tld || '.com').trim() || '.com';
    const tld = rawTld.startsWith('.') ? rawTld : '.' + rawTld;
    if (interactive) {
      const bid = 'search:' + appId;
      if (btn) setBusy(btn, 'search', bid);
      post('browser', { op: 'search', app: appId, id: appId, busyId: bid, q, useAi: !!useAi });
    } else if (out) {
      cancelTimer(inlineSearchTimer);
      inlineSearchTimer = schedule(() => {
        inlineSearchTimer = null;
        renderSearchResults(out, appId, '', [{ url: 'www.search' + tld, title: q, snippet: 'About 1,240,000 results. Nothing useful on the first page.' }]);
      }, 700);
    }
  };
  const collectNote = wrap => {
    const tEl = $('[data-note-title]', wrap);
    const bEl = $('[data-note]', wrap);
    const fEl = $('[data-note-folder]', wrap);
    const gEl = $('[data-note-tags]', wrap);
    const iEl = $('[data-note-img]', wrap);
    const tnEl = $('[data-note-tint]', wrap);
    const checklist = $$('.qn-chk', wrap).map(r => {
      const tb = $('[data-act="note-chk-toggle"]', r);
      const tx = $('[data-chk-text]', r);
      return { id: r.dataset.chkId || '', text: tx ? tx.textContent : '', done: !!(tb && tb.dataset.done === '1') };
    }).filter(c => c.id && c.text);
    const out = {
      app: wrap.dataset.app || 'notes',
      id: wrap.dataset.noteId || '',
      key: wrap.dataset.noteKey || '',
      title: tEl ? tEl.value.trim() : '',
      body: bEl ? (bEl.value != null ? bEl.value : (bEl.innerText || '')) : '',
      checklist,
    };
    if (fEl) out.folder = fEl.value.trim();
    if (gEl) out.tags = gEl.value.split(',').map(x => x.trim()).filter(Boolean).slice(0, 12);
    if (tnEl) out.tint = tnEl.dataset.noteTint || '';
    if (iEl) out.img = iEl.value || '';
    return out;
  };
  const activeCalLayers = root => {
    const set = new Set();
    $$('[data-act="cal-layer"]', root).forEach(b => { if (b.classList.contains('is-on') && b.dataset.layer) set.add(b.dataset.layer); });
    return set;
  };
  const paintCalDay = (pane, iso) => {
    const meta = parseJson(pane && pane.dataset.calMonth, null);
    const out = pane && $('[data-cal-daylist]', pane);
    if (!isPlain(meta) || !out) return;
    pane.dataset.selDate = iso || '';
    clearEl(out);
    const root = pane.closest('[data-qcal]') || pane;
    const on = activeCalLayers(root);
    const evs = (isPlain(meta.events) && hasOwn(meta.events, iso) && Array.isArray(meta.events[iso])) ? meta.events[iso].filter(x => isPlain(x) && on.has(x.layer || 'world')) : [];
    const hd = mk('div', 'qx-sublbl', iso);
    out.appendChild(hd);
    if (!evs.length) { out.appendChild(mk('div', 'qt-hint', 'No events on this day.')); return; }
    evs.forEach(ev => {
      const r = mk('div', 'qcal-row');
      r.dataset.calLayer = ev.layer || 'world';
      const main = mk('div', 'qcal-main');
      main.appendChild(mk('b', '', (ev.title || '') + (ev.wx ? ' ' + ev.wx : '')));
      if (ev.time || ev.layer) main.appendChild(mk('small', '', [ev.time, ev.layer].filter(Boolean).join(' · ')));
      r.appendChild(main);
      out.appendChild(r);
    });
  };
  const syncCalLayers = root => {
    if (!root) return;
    const on = activeCalLayers(root);
    $$('[data-cal-layer]', root).forEach(el => {
      if (el.dataset.act === 'cal-layer') return;
      const showIt = on.has(el.dataset.calLayer || 'world');
      setHidden(el, !showIt);
      if (el.style) el.style.display = showIt ? '' : 'none';
    });
    $$('[data-cal-month]', root).forEach(pane => {
      const sel = pane.dataset.selDate || (($('.qcal-cell.is-sel', pane) || {}).dataset || {}).date || '';
      if (sel) paintCalDay(pane, sel);
    });
  };
  const paintCalMonth = (pane, meta) => {
    if (!pane || !isPlain(meta)) return;
    const yNum = finiteNum(meta.y);
    const y = yNum != null ? Math.trunc(yNum) : 2026, m = Number(meta.m) || 0;
    const lbl = $('[data-cal-mlabel]', pane);
    const moName = (Array.isArray(meta.months) && meta.months[m]) || String(m + 1);
    if (lbl) lbl.textContent = moName + ' ' + y + (meta.era ? ' · ' + meta.era : '');
    const g = $('[data-cal-grid]', pane);
    if (!g) return;
    clearEl(g);
    const firstDt = new Date(0); firstDt.setUTCFullYear(y, m, 1);
    const startOff = (firstDt.getUTCDay() + 6) % 7;
    const endDt = new Date(0); endDt.setUTCFullYear(y, m + 1, 0);
    const daysInMo = endDt.getUTCDate();
    for (let i = 0; i < startOff; i++) g.appendChild(mk('div', 'qcal-cell is-pad'));
    for (let d = 1; d <= daysInMo; d++) {
      const iso = String(y).padStart(4, '0') + '-' + pad(m + 1) + '-' + pad(d);
      const list = (meta.events && hasOwn(meta.events, iso) && Array.isArray(meta.events[iso])) ? meta.events[iso] : [];
      const wx = (meta.wx && hasOwn(meta.wx, iso)) ? meta.wx[iso] : '';
      const btn = mk('button', 'qcal-cell' + (iso === meta.today ? ' is-today' : '') + (list.length ? ' has-ev' : ''));
      btn.type = 'button'; btn.dataset.act = 'cal-day'; btn.dataset.date = iso;
      btn.appendChild(mk('span', '', String(d)));
      if (wx) btn.appendChild(mk('em', '', wx));
      if (list.length) {
        const dots = mk('i', 'qcal-dots');
        list.slice(0, 3).forEach(x => { const b = mk('b'); b.dataset.calLayer = x.layer || 'world'; dots.appendChild(b); });
        btn.appendChild(dots);
      }
      g.appendChild(btn);
    }
    delete pane.dataset.selDate;
    const dl = $('[data-cal-daylist]', pane); if (dl) clearEl(dl);
    syncCalLayers(pane.closest('[data-qcal]'));
  };
  const openSocialMenu = btn => {
    if (!interactive || isLockActive()) return;
    closeMenus();
    const sh = $('.qt-phone-shell'); if (!sh || !btn) return;
    const appId = btn.dataset.app || 'social';
    const id = btn.dataset.id || '';
    const by = btn.dataset.by || '';
    const isOwn = btn.dataset.own === '1';
    const pinned = btn.dataset.pinned === '1';
    const muted = btn.dataset.muted === '1';
    const m = mk('div', 'qt-msgmenu glass');
    const addBtn = (op, label) => { const b = mk('button', '', label); b.type = 'button'; b.dataset.sop = op; m.appendChild(b); };
    addBtn('pin', pinned ? '📌 Unpin post' : '📌 Pin post');
    if (!isOwn) {
      addBtn('mute', muted ? '🔔 Unmute author' : '🔕 Mute author');
      addBtn('report', '🚩 Report post');
    } else {
      addBtn('delete', '🗑 Delete post');
    }
    addBtn('close', 'Cancel');
    m.addEventListener('click', ev => {
      if (!interactive || isLockActive()) { m.remove(); return; }
      const o = ev.target.closest('[data-sop]'); if (!o) return; ev.stopPropagation();
      const op = o.dataset.sop;
      if (op === 'pin') post('social', { op: 'pinPost', app: appId, id, busyId: 'pin:' + id, on: !pinned });
      else if (op === 'mute' && !isOwn) post('social', { op: 'muteAuthor', app: appId, cid: by, busyId: 'mute:' + by, on: !muted });
      else if (op === 'report' && !isOwn) post('social', { op: 'reportPost', app: appId, id, busyId: 'report:' + id, reason: 'Reported' });
      else if (op === 'delete' && isOwn) post('social', { op: 'deleteOwnPost', app: appId, id, busyId: 'del:' + id });
      m.remove();
    });
    sh.appendChild(m);
  };
  const WX_FALLBACK = {
    sunny: ['☀️', 'Sunny', '🌙', 'Clear'], partly: ['⛅', 'Partly cloudy', '☁️', 'Partly cloudy'],
    cloudy: ['☁️', 'Cloudy'], windy: ['💨', 'Windy'], fog: ['🌫️', 'Fog'],
    drizzle: ['🌦️', 'Drizzle'], rain: ['🌧️', 'Rain'], storm: ['⛈️', 'Storm'],
    snow: ['❄️', 'Snow'], sleet: ['🌨️', 'Sleet'], hail: ['🧊', 'Hail'],
    heat: ['🔥', 'Heat'], cold: ['🥶', 'Cold'], acid_rain: ['☢️', 'Acid rain'],
    ashfall: ['🌋', 'Ashfall'], mana_storm: ['🔮', 'Mana storm'], eclipse: ['🌑', 'Eclipse'],
    blood_moon: ['🔴', 'Blood moon'], dust_storm: ['🏜️', 'Dust storm'],
    aurora: ['🌌', 'Aurora'], aether_fog: ['✨', 'Aether fog'],
  };
  const parseHourOf = raw => {
    const m = /^\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(a\.?m\.?|p\.?m\.?)?\s*$/i.exec(String(raw || ''));
    if (!m) return -1;
    let h = parseInt(m[1], 10);
    const mi = parseInt(m[2], 10);
    if (mi > 59) return -1;
    if (m[3]) {
      if (h < 1 || h > 12) return -1;
      const pm = /^p/i.test(m[3]);
      h = (h % 12) + (pm ? 12 : 0);
    } else if (h > 23) return -1;
    return h;
  };
  const applyWeatherModel = (W, unitHint) => {
    if (!isPlain(W)) return;
    const wk = (Array.isArray(W.week) ? W.week : []).filter(isPlain);
    const td = wk.find(d => d.today) || null;
    const cur = isPlain(W.current) ? W.current : null;
    const units = String(W.units || unitHint || 'F').toUpperCase() === 'C' ? 'C' : 'F';
    const fmtT = f => { const n = finiteNum(f); return n == null ? '–' : (units === 'C' ? Math.round((n - 32) * 5 / 9) + '°' : Math.round(n) + '°'); };
    const cond = (cur && cur.cond) || (td && td.cond) || '';
    const isNight = !!(W.isNight || (cur && cur.isNight));
    const cat = isPlain(W.conditions) ? W.conditions : null;
    const metaOf = (k, night, row) => {
      if (row && row.icon && row.label) return { icon: row.icon, label: row.label };
      if (cat && hasOwn(cat, k) && isPlain(cat[k])) {
        const c = cat[k];
        return { icon: (night && c.nightIcon) || c.icon || '', label: (night && c.nightLabel) || c.label || k };
      }
      if (typeof k === 'string' && hasOwn(WX_FALLBACK, k)) {
        const fb = WX_FALLBACK[k];
        return { icon: (row && row.icon) || (night && fb[2]) || fb[0], label: (row && row.label) || (night && fb[3]) || fb[1] };
      }
      return { icon: (row && row.icon) || '·', label: (row && row.label) || String(k || '') };
    };
    const curMeta = metaOf(cond, isNight, cur || td);
    const curTemp = finiteNum(td && td.now) ?? finiteNum(cur && cur.f) ?? finiteNum(td && td.hi);
    const hi = finiteNum(cur && cur.hi) ?? finiteNum(td && td.hi);
    const lo = finiteNum(cur && cur.lo) ?? finiteNum(td && td.lo);
    const feels = finiteNum(W.feelsLike != null ? W.feelsLike : (cur ? cur.feelsLikeF : null));
    const pinned = ((cur && cur.src) || (td && td.src)) === 'user';
    // Update home-screen clock-weather widget if present.
    const hw = $('.qt-w-wx');
    if (hw && cond) {
      const sp = $('span', hw), hb = $('b', hw), sm = $('small', hw);
      if (sp) sp.textContent = curMeta.icon;
      if (hb) hb.textContent = fmtT(curTemp);
      if (sm) sm.textContent = curMeta.label;
    }
    const root = $('[data-wx-root]');
    if (!root || !cond) return;
    const safeCond = String(cond).replace(/[^a-z0-9_-]/gi, '');
    root.className = 'qw qw-' + safeCond + (isNight ? ' is-night' : '');
    root.dataset.units = units;
    $$('[data-act="wx-unit"]', root).forEach(b => { const on = b.dataset.unit === units; b.classList.toggle('is-on', on); setPressed(b, on); });
    const sel = $('[data-wx-area]', root);
    const activeArea = String(W.area || W.location || '');
    if (sel && activeArea) {
      const low = activeArea.toLowerCase();
      const opt = $$('option', sel).find(o => String(o.value || '').toLowerCase() === low);
      if (opt) sel.value = opt.value;
    }
    const pEl = $('[data-wx-place]', root), tEl = $('[data-wx-temp]', root), cEl = $('[data-wx-cond]', root), hEl = $('[data-wx-hilo]', root);
    if (pEl) pEl.textContent = W.location || activeArea || 'Current location';
    if (tEl) tEl.textContent = fmtT(curTemp);
    if (cEl) cEl.textContent = (curMeta.icon ? curMeta.icon + ' ' : '') + curMeta.label;
    if (hEl) hEl.textContent = 'H ' + fmtT(hi) + ' · L ' + fmtT(lo) + (feels != null ? ' · Feels ' + fmtT(feels) : '');
    const hero = $('.qw-hero', root);
    if (hero) {
      let pinEl = $('.qw-pin', hero);
      if (pinned && !pinEl) {
        pinEl = mk('span', 'qw-pin', '📌 Pinned');
        if (pEl && pEl.parentNode === hero && typeof hero.insertBefore === 'function') hero.insertBefore(pinEl, pEl.nextSibling);
        else hero.appendChild(pinEl);
      } else if (!pinned && pinEl) pinEl.remove();
      const dtEl = $('.qw-date', hero);
      if (dtEl && W.today) {
        const dd = String(W.today).slice(5).replace('-', '/');
        dtEl.textContent = [(td && td.day) || '', dd, W.time || ''].filter(Boolean).join(' · ');
      }
      let ntEl = $('.qw-note', hero);
      if (cur && cur.note) { if (!ntEl) { ntEl = mk('div', 'qw-note'); hero.appendChild(ntEl); } ntEl.textContent = cur.note; }
      else if (ntEl) ntEl.remove();
    }
    $$('.qw-advs,.qw-week,.qw-metrics,.qw-foot', root).forEach(x => x.remove());
    const advs = (Array.isArray(W.advisories) ? W.advisories : []).filter(isPlain);
    if (advs.length) {
      const aw = mk('div', 'qw-advs');
      advs.forEach(a => {
        const sev = String(a.severity || 'advisory').replace(/[^a-z-]/gi, '');
        const box = mk('div', 'qw-advisory is-' + sev);
        box.appendChild(mk('b', '', '⚠ ' + (a.title || 'Advisory')));
        box.appendChild(mk('span', '', a.text || ''));
        aw.appendChild(box);
      });
      root.appendChild(aw);
    }
    const hourly = (Array.isArray(W.hourly) ? W.hourly : []).filter(isPlain).slice(0, 72);
    if (hourly.length) {
      const curH = parseHourOf(W.time);
      let minF = Infinity, maxF = -Infinity;
      for (let i = 0; i < hourly.length; i++) {
        const hf = finiteNum(hourly[i].f);
        if (hf == null) continue;
        if (hf < minF) minF = hf;
        if (hf > maxF) maxF = hf;
      }
      if (!Number.isFinite(minF)) { minF = 0; maxF = 1; }
      const spanF = Math.max(1, maxF - minF);
      const card = mk('div', 'qw-week glass');
      card.appendChild(mk('div', 'qw-wtitle', 'Hourly'));
      const row = mk('div', 'qw-hourly');
      hourly.forEach(h => {
        const hf = finiteNum(h.f);
        const pct = hf != null ? Math.max(10, Math.min(100, Math.round(18 + ((hf - minF) / spanF) * 70))) : 18;
        const pp = finiteNum(h.precipPct);
        const col = mk('div', 'qw-hr' + (h.hour === curH ? ' is-now' : ''));
        col.appendChild(mk('small', '', h.hour === curH ? 'Now' : (h.time || '')));
        col.appendChild(mk('span', '', h.icon || ''));
        const bar = mk('div', 'qw-hbar'); const fill = mk('i'); if (fill.style) fill.style.height = pct + '%'; bar.appendChild(fill); col.appendChild(bar);
        col.appendChild(mk('b', '', fmtT(hf)));
        if (pp != null && pp > 0) col.appendChild(mk('em', '', Math.round(pp) + '%'));
        row.appendChild(col);
      });
      card.appendChild(row);
      root.appendChild(card);
    }
    const wind = isPlain(W.wind) ? W.wind : (cur && isPlain(cur.wind) ? cur.wind : null);
    const fmtSpd = (v, unit) => { const n = finiteNum(v); return n != null ? Math.round(n) + ' ' + unit : '—'; };
    const hum = finiteNum(W.humidity != null ? W.humidity : (cur ? cur.humidity : null));
    const sun = isPlain(W.sun) ? W.sun : null;
    const moon = isPlain(W.moon) ? W.moon : null;
    const moonIll = moon ? finiteNum(moon.illumination) : null;
    if (wind || hum != null || sun || moon || feels != null) {
      const mw = mk('div', 'qw-metrics');
      const addM = (lbl, val, sub) => { const c = mk('div', 'qw-mcard glass'); c.appendChild(mk('small', '', lbl)); c.appendChild(mk('b', '', val)); if (sub) c.appendChild(mk('span', '', sub)); mw.appendChild(c); };
      if (feels != null) addM('Feels like', fmtT(feels));
      if (wind) addM('Wind', (units === 'C' ? fmtSpd(wind.kph, 'km/h') : fmtSpd(wind.mph, 'mph')) + (wind.dir ? ' ' + wind.dir : ''), 'Gusts ' + (units === 'C' ? fmtSpd(wind.gustKph, 'km/h') : fmtSpd(wind.gustMph, 'mph')));
      if (hum != null) addM('Humidity', Math.round(hum) + '%');
      if (sun) addM('Sun', '↑ ' + (sun.sunrise || ''), '↓ ' + (sun.sunset || ''));
      if (moon) addM('Moon', (moon.icon ? moon.icon + ' ' : '') + (moon.label || ''), (moonIll != null ? Math.round(moonIll) : 0) + '% lit');
      root.appendChild(mw);
    }
    const nextWk = (Array.isArray(W.next) ? W.next : []).filter(isPlain);
    [['This week', wk], ['Next week', nextWk]].forEach(([title, list]) => {
      if (!list.length || !list.some(d => d.cond)) return;
      const card = mk('div', 'qw-week glass');
      card.appendChild(mk('div', 'qw-wtitle', title));
      list.forEach(d => {
        const dm = metaOf(d.cond, d.today && isNight, d);
        const r = mk('div', 'qw-day' + (d.today ? ' is-today' : '') + (d.past ? ' is-past' : ''));
        r.appendChild(mk('b', '', d.today ? 'Today' : String(d.day || '').slice(0, 3)));
        r.appendChild(mk('span', 'qw-ic', dm.icon || '·'));
        r.appendChild(mk('small', '', dm.label + (d.src === 'user' ? ' 📌' : '')));
        const ts = mk('span', 'qw-t'); ts.appendChild(mk('b', '', fmtT(d.hi))); ts.appendChild(mk('span', '', ' ' + fmtT(d.lo)));
        r.appendChild(ts);
        card.appendChild(r);
      });
      root.appendChild(card);
    });
    if (W.climate || pinned) {
      root.appendChild(mk('div', 'qw-foot', [W.climate ? W.climate + ' climate' : '', pinned ? 'Pinned day (edit in Studio)' : ''].filter(Boolean).join(' · ')));
    }
  };

  // ---- actions
  const LOCK_ALLOWED_ACTS = new Set(['unlock', 'snoop-unlock-device', 'snoop-end', 'nc', 'cc', 'cc-lock', 'answer', 'decline', 'hangup', 'cs-close']);
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]');
    if (!a) {
      const mc = e.target && e.target.closest && e.target.closest('[data-map-canvas]');
      if (mc && interactive && !isSnooping() && !isLockActive() && typeof mc.getBoundingClientRect === 'function') {
        const rect = mc.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.height > 0 && typeof e.clientX === 'number' && typeof e.clientY === 'number') {
          const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
          const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
          const scr = mc.closest('.qt-screen') || document;
          const pf = $('[data-mp-pin-form]', scr);
          if (pf) {
            const xEl = findByData('[data-mpf]', 'mpf', 'x', pf);
            const yEl = findByData('[data-mpf]', 'mpf', 'y', pf);
            if (xEl) xEl.value = x.toFixed(1);
            if (yEl) yEl.value = y.toFixed(1);
            const fold = $('[data-mp-pin-fold]', scr);
            if (fold) fold.open = true;
          }
        }
      }
      return;
    }
    const act = a.dataset.act;
    if (isLockActive() && !LOCK_ALLOWED_ACTS.has(act)) {
      if (act === 'cc-toggle' || act === 'cc-launcher' || act === 'nc-markall' || act === 'nc-dismiss') toast('Unlock phone first');
      return;
    }
    if (act === 'setaction') { if (!interactive) return; post('setaction', { a: a.dataset.a }); return; }
    if (act === 'editgroup') { if (!interactive) return; post('editgroup', { title: a.dataset.title || '' }); return; }
    if (act === 'older') { $$('.qt-oldwrap').forEach(w => w.classList.add('is-shown')); a.remove(); if (scroller) scroller.scrollTop = 0; return; }
    if (act === 'unlock' || act === 'snoop-unlock-device') { tryUnlock(a); return; }
    if (act === 'snoop-end') {
      if (!interactive || a.classList.contains('is-busy')) return;
      setBusy(a, 'snoop', 'end');
      post('snoop', { op: 'end', restorePov: true });
      return;
    }
    if (act === 'snoop-unlock-app') {
      if (!interactive || !isSnoopSession() || a.classList.contains('is-busy')) return;
      const gate = a.closest('[data-snoop-gate]');
      const appId = a.dataset.appId || (gate && gate.dataset.appId) || '';
      const inp = gate && $('[data-snoop-app-code]', gate);
      const err = gate && $('[data-snoop-app-err]', gate);
      const code = inp ? String(inp.value || '').trim() : '';
      if (inp) inp.value = '';
      if (appId) {
        findAllByData('[data-snoop-gate]', 'appId', appId).forEach(g => { const er = $('[data-snoop-app-err]', g); if (er) er.textContent = ''; });
      } else if (err) {
        err.textContent = '';
      }
      if (!appId) return;
      lastSnoopAppId = appId;
      setBusy(a, 'snoop', 'unlockApp:' + appId);
      post('snoop', { op: 'unlockApp', appId, code });
      return;
    }
    if (act === 'snoop-discover-open') {
      openDiscSheet({
        kind: a.dataset.kind || '',
        refId: a.dataset.refId || '',
        aboutId: a.dataset.about || ownerId,
        text: a.dataset.text || '',
      });
      return;
    }
    if (act === 'snoop-discover-close') { closeDiscSheet(); return; }
    if (act === 'snoop-discover-send') {
      if (!interactive || !isSnoopSession() || a.classList.contains('is-busy')) return;
      const ds = a.closest('[data-disc-sheet]'); if (!ds) return;
      const tEl = $('[data-disc-text]', ds), eEl = $('[data-disc-err]', ds);
      const text = tEl ? String(tEl.value || '').trim().slice(0, 200) : '';
      if (!text) { if (eEl) eEl.textContent = 'Enter a discovery note.'; return; }
      if (eEl) eEl.textContent = '';
      const aEl = $('[data-disc-about]', ds), kEl = $('[data-disc-kind]', ds), rEl = $('[data-disc-ref]', ds), qEl = $('[data-disc-queue]', ds);
      setBusy(a, 'snoop', 'recordDiscovery');
      post('snoop', {
        op: 'recordDiscovery',
        confirmed: true,
        text,
        aboutId: aEl ? String(aEl.value || ownerId) : ownerId,
        kind: kEl ? String(kEl.value || '') : '',
        refId: rEl ? String(rEl.value || '') : '',
        queue: !!(qEl && qEl.checked),
      });
      return;
    }
    if (act === 'alert-dismiss') {
      if (isLockActive() || a.classList.contains('is-busy')) return;
      const id = String(a.dataset.id || '').trim();
      if (!interactive || !id || a.dataset.local === '1') {
        const card = a.closest('[data-alert-card]');
        if (card && typeof card.remove === 'function') card.remove();
        syncAlertsOverlay();
        return;
      }
      lastDismissedAlertId = id;
      setBusy(a, 'alert', 'dismiss:' + id);
      post('alert', { op: 'dismiss', id });
      return;
    }
    if (act === 'alert-dismiss-all') {
      if (!interactive || isLockActive() || a.classList.contains('is-busy')) return;
      setBusy(a, 'alert', 'dismissAll');
      post('alert', { op: 'dismissAll' });
      return;
    }
    if (act === 'clues-open') { closeShare(); show('phxclues'); return; }
    if (act === 'signin') {
      const wk = a.closest('.qt-work');
      a.textContent = 'Verifying…';
      if (wk) wk.classList.add('is-in');
      if (interactive) post('work', { op: 'signIn', refresh: false });
      return;
    }
    if (act === 'signout') {
      const wk = a.closest('.qt-work');
      if (wk) {
        wk.classList.remove('is-in');
        const sb = $('[data-act="signin"]', wk);
        if (sb) sb.textContent = sb.dataset.label || 'Sign in';
      }
      if (interactive) post('work', { op: 'signOut', refresh: false });
      return;
    }
    if (act === 'like') {
      const on = !a.classList.contains('is-on');
      const lid = a.dataset.id || '';
      const lapp = a.dataset.app || 'social';
      const paintLike = btn => {
        btn.classList.toggle('is-on', on);
        setPressed(btn, on);
        const n = (+btn.dataset.n || 0) + (on ? 1 : 0);
        if (btn.closest('.qs-acts')) {
          btn.textContent = on ? '♥' : '♡';
          const l = $('[data-likes]', btn.closest('.qs-post'));
          if (l) l.textContent = n.toLocaleString() + ' ' + (l.dataset.likesLabel || 'likes');
        } else {
          btn.textContent = (on ? '♥ ' : '♡ ') + n.toLocaleString();
        }
      };
      if (lid) {
        $$('[data-act="like"]').forEach(b => { if (b.dataset.id === lid && (b.dataset.app || 'social') === lapp) paintLike(b); });
      } else {
        paintLike(a);
      }
      if (interactive && lid) {
        post('social', { op: 'like', app: lapp, id: lid, busyId: 'like:' + lid, on, refresh: false });
      }
      if (on && interactive) {
        const pp = a.closest('.qs-post,.qa-item,.qa-detail');
        let who = null;
        if (pp) {
          try { who = $('.qs-who > b', pp); } catch (e2) { who = null; }
          if (!who) { const wb = $('.qs-who', pp); who = wb && $('b', wb); }
        }
        let what = pp && ($('.qs-cap', pp) || $('.qs-media', pp) || $('.qa-title', pp));
        if (what) {
          if (typeof what.cloneNode === 'function') {
            const cp = what.cloneNode(true);
            if (typeof cp.querySelectorAll === 'function') cp.querySelectorAll('.qs-heart,b').forEach(x => x.remove());
            what = String(cp.textContent || '').trim();
          } else {
            what = String(what.textContent || '').trim();
          }
        }
        post('action', { minor: true, text: 'liked ' + (who ? who.textContent + "'s post" : 'a post') + (what ? ' ("' + what.slice(0, 60) + '")' : '') });
      }
      return;
    }
    if (act === 'dbl') {
      const now = Date.now();
      if (lastTapEl === a && now - lastTapAt <= 350) { lastTapEl = null; lastTapAt = 0; triggerDblLike(a); }
      else { lastTapEl = a; lastTapAt = now; }
      return;
    }
    if (act === 'comments') { const c = $('.qs-comments', a.closest('.qs-post')); if (c) c.classList.toggle('is-on'); else toast('No comments yet'); return; }
    if (act === 'share') {
      const sl = a.dataset.shareLabel || '';
      const parsed = parseJson(a.dataset.shareItem, null);
      const item = (parsed && typeof parsed === 'object') ? parsed : { title: a.dataset.text || '', kind: a.dataset.shareApp || 'link', source: sl };
      openShare(item, sl, a.dataset.shareTarget || '');
      return;
    }
    if (act === 'share-close') { closeShare(); return; }
    if (act === 'share-pick') {
      const sh = a.closest('[data-share-sheet]');
      const tgt = a.dataset.target || '';
      if (tgt === 'chats' || tgt === 'dm' || tgt === 'group' || tgt === 'mail' || tgt === 'clue') { if (sh) selectShareSub(sh, tgt); return; }
      if (tgt === 'social' || tgt === 'notes' || tgt === 'queue' || tgt === 'copy') sendShare(tgt);
      return;
    }
    if (act === 'share-send-chat') {
      const sh = a.closest('[data-share-sheet]');
      const sel = sh && $('[data-share-recip]', sh);
      const val = sel ? String(sel.value || '') : '';
      if (!val) { const st = sh && $('[data-share-status]', sh); if (st) st.textContent = 'Choose a recipient first.'; return; }
      if (val.startsWith('group:')) sendShare('group', { group: val.slice(6) });
      else if (val.startsWith('dm:')) sendShare('dm', { to: val.slice(3) });
      return;
    }
    if (act === 'share-send-mail') {
      const sh = a.closest('[data-share-sheet]');
      const toEl = sh && $('[data-share-mail-to]', sh);
      const to = toEl ? toEl.value.trim() : '';
      const doSend = a.dataset.send === '1';
      if (doSend && !to) { const st = sh && $('[data-share-status]', sh); if (st) st.textContent = 'Enter a recipient to send.'; return; }
      sendShare('mail', { to, send: doSend });
      return;
    }
    if (act === 'share-send-clue') {
      const sh = a.closest('[data-share-sheet]');
      const sel = sh && $('[data-share-arc]', sh);
      const arcId = sel ? String(sel.value || '') : '';
      const st = sh && $('[data-share-status]', sh);
      const allowEmpty = !!(sel && $$('option', sel).some(o => String(o.value || '') === ''));
      if (isSnoopSession() || (!arcId && allowEmpty)) {
        if (!curShareItem || !interactive || (isSnooping() && !isSnoopSession()) || a.classList.contains('is-busy')) return;
        if (isSnoopSession()) {
          const chk = sh && $('[data-share-clue-confirm]', sh);
          if (!chk || !chk.checked) { if (st) st.textContent = 'Confirm saving to your own case folder.'; return; }
        }
        const noteEl = sh && $('[data-share-note]', sh);
        const imgVal = String(curShareItem.img || '').trim();
        shareCluePending = true;
        if (st) st.textContent = 'Saving clue…';
        setBusy(a, 'clue', 'add');
        post('clue', {
          op: 'add',
          title: curShareItem.title || 'Clue',
          snippet: curShareItem.snippet || curShareItem.body || '',
          note: noteEl ? noteEl.value.trim() : '',
          source: curShareItem.source || '',
          img: imgVal,
          url: curShareItem.url || '',
          arcId,
          kind: curShareItem.kind || '',
          refId: curShareItem.refId || curShareItem.id || '',
          confirmed: true,
          refresh: !!(imgVal && !isDirectImgUrl(imgVal)),
        });
        return;
      }
      if (!arcId) { if (st) st.textContent = 'Choose a plot arc.'; return; }
      sendShare('clue', { arcId });
      return;
    }
    if (act === 'load-more') {
      const scope = a.closest('[data-page-scope]') || a.closest('.qa-tabpane') || a.closest('.qt-screen') || document;
      const step = Math.max(1, parseInt(a.dataset.pageSize, 10) || 20);
      const pending = $$('[data-paged="1"]', scope);
      pending.slice(0, step).forEach(el => { el.dataset.paged = '0'; setHidden(el, false); if (el.style) el.style.display = ''; });
      const rem = Math.max(0, pending.length - step);
      a.dataset.remaining = String(rem);
      const wrap = a.closest('[data-more-wrap]');
      if (rem > 0) a.textContent = 'Load more (' + rem + ' more)';
      else if (wrap) setHidden(wrap, true);
      return;
    }
    if (act === 'accept') {
      if (a.classList.contains('is-done')) return;
      a.classList.add('is-done'); a.textContent = '✔ Accepted'; toast('Posting accepted');
      const box = $('[data-accepted]');
      if (box) {
        if (!box.dataset.has) { clearEl(box); box.dataset.has = '1'; }
        const d = mk('div', 'qa-item'); const mn = mk('div', 'qa-main');
        mn.appendChild(mk('div', 'qa-title', '✔ ' + (a.dataset.text || '')));
        mn.appendChild(mk('div', 'qa-sub', 'Accepted just now'));
        d.appendChild(mn); box.appendChild(d);
      }
      if (interactive) post('action', { minor: true, text: 'accepted the posting "' + (a.dataset.text || '') + '"' });
      return;
    }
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
      if (k === 'sounds') { soundsOn = on; frame.dataset.sounds = on ? '1' : '0'; $$('[data-set="phoneLook.sounds"]').forEach(el => { el.checked = on; }); if (on) playSound('tap'); if (interactive) post('setting', { key: 'phoneLook.sounds', value: on }); return; }
      if (k === 'dnd' || k === 'airplane') { frame.dataset[k] = on ? '1' : '0'; playSound('tap'); if (interactive) post('devicestate', { patch: { [k]: on }, refresh: true }); }
      return;
    }
    if (act === 'cc-lock') {
      const nc = $('.qt-nc'); if (nc) nc.classList.remove('is-on');
      lockCleanup(true);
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
    if (act === 'album') { const pane = a.closest('.qa-tabpane') || a.closest('.qt-screen') || document; const al = $('.qg-albums', pane); if (al) al.style.display = 'none'; $$('.qg-albsec', pane).forEach(x => x.classList.toggle('is-on', x.dataset.albsec === a.dataset.album)); return; }
    if (act === 'albback') { const pane = a.closest('.qa-tabpane') || a.closest('.qt-screen') || document; closeViewer(); regateHiddenPhotos(true, pane); const al = $('.qg-albums', pane); if (al) al.style.display = ''; $$('.qg-albsec', pane).forEach(x => x.classList.remove('is-on')); return; }
    if (act === 'view') {
      const inCam = a.closest('.qc');
      const scope = inCam || a.closest('.qg-albsec, .qa-tabpane, .qt-thread-scroll, .qa-detail, .qs-grid, .qf-thread, .qco-photos') || a.closest('.qt-screen') || a;
      const isViewable = el => {
        if (el === a) return true;
        for (let c = el; c && c !== scope; c = c.parentNode) {
          if (c.hidden || (c.dataset && c.dataset.paged === '1')) return false;
          if (c.style && c.style.display === 'none') return false;
          if (c.classList && c.classList.contains('qt-oldwrap') && !c.classList.contains('is-shown')) return false;
        }
        return true;
      };
      const list = (inCam || scope === a) ? [a] : $$('[data-act="view"]', scope).filter(isViewable);
      viewer().open(list, a);
      return;
    }
    if (act === 'photo-op') {
      if (interactive && !isSnooping() && a.dataset.op && a.dataset.id) post('photo', { op: a.dataset.op, id: a.dataset.id });
      return;
    }
    if (act === 'photo-reveal-hidden') {
      const sec = a.closest('[data-albsec="hidden"]'); if (!sec) return;
      const inp = $('[data-hidden-pin]', sec);
      const code = inp ? String(inp.value || '').trim() : '';
      if (inp) inp.value = '';
      if (!interactive || (isSnooping() && !isSnoopSession()) || isLockActive()) return;
      if (a.classList.contains('is-busy')) return;
      const err = $('[data-hidden-err]', sec);
      if (err) err.textContent = '';
      hiddenUnlockPending = true;
      hiddenUnlockCancelled = false;
      if (isSnoopSession()) snoopViaPhoto = true;
      setBusy(a, 'photo', 'unlockHidden');
      post('photo', { op: 'unlockHidden', code });
      return;
    }
    if (act === 'photo-lock-hidden') {
      const sec = a.closest('[data-albsec="hidden"]');
      closeViewer();
      regateHiddenPhotos(false, sec || document);
      if (interactive && (!isSnooping() || isSnoopSession())) post('photo', { op: 'lockHidden', refresh: false });
      return;
    }
    // ---- Messages
    if (act === 'chat-menu') { const li = a.closest('.qt-li[data-ckey]'); if (li) openChatMenu(li); return; }
    if (act === 'chat-attach-toggle') { const m = $('[data-attach-menu]'); if (m) setHidden(m, !m.hidden); return; }
    if (act === 'attach-tab') {
      const m = a.closest('[data-attach-menu]'); if (!m) return;
      const k = a.dataset.kind || 'photo';
      $$('[data-act="attach-tab"]', m).forEach(b => b.classList.toggle('is-on', b === a));
      $$('[data-attach-pane]', m).forEach(p => p.classList.toggle('is-on', p.dataset.attachPane === k));
      return;
    }
    if (act === 'attach-send') {
      if (!interactive) return;
      const m = a.closest('[data-attach-menu]'); if (!m) return;
      const k = a.dataset.kind || '';
      let attach = null;
      if (k === 'photo') {
        const sel = $('[data-att-photo]', m); const img = sel ? sel.value : '';
        if (!img) { toast('Pick a photo first.'); return; }
        attach = { kind: 'photo', img };
      } else if (k === 'location') {
        const el = $('[data-att-place]', m); const place = el ? el.value.trim() : '';
        if (!place) { toast('Enter a location.'); return; }
        attach = { kind: 'location', place };
      } else if (k === 'voice') {
        const el = $('[data-att-voice]', m), dEl = $('[data-att-dur]', m);
        const transcript = el ? el.value.trim() : '';
        if (!transcript) { toast('Enter a voice-memo transcript.'); return; }
        attach = { kind: 'voice', transcript };
        const dur = dEl ? Number(dEl.value) : 0;
        if (Number.isFinite(dur) && dur > 0) attach.durationSec = Math.round(dur);
        if (el) el.value = '';
      } else if (k === 'contact') {
        const sel = $('[data-att-contact]', m); const cid = sel ? sel.value : '';
        if (!cid) { toast('Pick a contact first.'); return; }
        attach = { kind: 'contact', cid };
      } else if (k === 'share') {
        const te = $('[data-att-stitle]', m), se = $('[data-att-ssnip]', m), ue = $('[data-att-surl]', m);
        const title = te ? te.value.trim() : '';
        if (!title) { toast('Enter a title.'); return; }
        attach = { kind: 'share', item: { shareKind: 'link', title, snippet: se ? se.value.trim() : '', url: safeUrl(ue ? ue.value.trim() : '') } };
        if (te) te.value = ''; if (se) se.value = ''; if (ue) ue.value = '';
      }
      if (!attach) return;
      setHidden(m, true);
      post('chat', withBurner({ op: 'attach', ckey: frame.dataset.ckey || '', attach }, 'chats', a));
      return;
    }
    if (act === 'insert-emoji') {
      const inp = $('.qt-input-real');
      if (inp && a.dataset.emoji) { inp.value = String(inp.value || '') + a.dataset.emoji; if (typeof inp.focus === 'function') inp.focus(); flushDraft(inp); }
      return;
    }
    if (act === 'draft-use') {
      const inp = $('.qt-input-real');
      if (inp) { inp.value = a.dataset.text || ''; if (typeof inp.focus === 'function') inp.focus(); flushDraft(inp); }
      const bar = a.closest('[data-draft-bar]'); if (bar) setHidden(bar, true);
      return;
    }
    if (act === 'draft-dismiss') { const bar = a.closest('[data-draft-bar]'); if (bar) setHidden(bar, true); return; }
    if (act === 'quote-cancel') { setQuote(); return; }
    if (act === 'chat-compose-go') {
      const form = a.closest('[data-chat-compose]'); if (!form || !interactive) return;
      const members = $$('[data-compose-member]', form).filter(x => x.checked).map(x => x.value).filter(Boolean);
      const gEl = $('[data-compose-group]', form), vEl = $('[data-compose-vibe]', form);
      const group = gEl ? gEl.value.trim() : '';
      const vibe = vEl ? vEl.value.trim() : '';
      if (!members.length) { toast('Pick at least one contact.'); return; }
      if (members.length === 1 && !group) post('chat', { op: 'compose', cid: members[0] });
      else post('chat', { op: 'compose', members, group, vibe });
      return;
    }
    if (act === 'chat-jump-group') {
      if (!interactive) return;
      const members = Array.from(new Set(String(a.dataset.members || '').split(',').map(s => s.trim()).filter(Boolean)));
      const group = a.dataset.group || '';
      if (!group && !members.length) return;
      post('chat', { op: 'compose', members, group, vibe: a.dataset.vibe || '' });
      return;
    }
    if (act === 'voice-play') { toggleVoice(a.closest('[data-voice]')); return; }
    // ---- Contacts
    if (act === 'contact-fav') {
      const on = a.classList.toggle('is-on');
      setPressed(a, on);
      a.textContent = on ? '★' : '☆';
      if (interactive) {
        if (a.dataset.custom === '1') post('contact', { op: 'add', patch: { id: a.dataset.id || '', name: a.dataset.name || '', fav: on } });
        else if (a.dataset.cid) post('contact', { op: 'fav', cid: a.dataset.cid, on });
      }
      return;
    }
    if (act === 'contact-save') {
      const form = a.closest('[data-contact-form]'); if (!form || !interactive) return;
      const patch = {};
      const allowed = new Set(['name', 'savedAs', 'number', 'email', 'role', 'birthday', 'address', 'note']);
      $$('[data-cf]', form).forEach(el => { const k = el.dataset.cf; if (allowed.has(k)) patch[k] = String(el.value || '').trim(); });
      if (form.dataset.custom === '1') {
        if (form.dataset.id) patch.id = form.dataset.id;
        if (!patch.name && !patch.savedAs && !patch.number && !patch.email) { toast('Enter a name, number, or email.'); return; }
        const op = form.dataset.saveUnknown === '1' ? 'saveUnknown' : 'add';
        post('contact', { op, patch });
        toast('Contact saved');
      } else if (form.dataset.cid) {
        post('contact', { op: 'update', cid: form.dataset.cid, patch });
        toast('Contact updated');
      }
      return;
    }
    if (act === 'contact-delete') { if (interactive && a.dataset.id) { post('contact', { op: 'delete', id: a.dataset.id }); toast('Contact deleted'); } return; }
    if (act === 'save-unknown') { openSaveUnknown(a.dataset.number || ''); return; }
    if (act === 'mail-to') { openMailCompose(a.dataset.app, { to: a.dataset.to || '' }); return; }
    // ---- Phone & Call screen
    if (act === 'qp-expand') { const it = a.closest('.qp-item'); const det = it && $('.qp-detail', it); if (det) det.classList.toggle('is-on'); return; }
    if (act === 'key') {
      const pane = a.closest('[data-qp-dir]') || a.closest('.qt-screen') || document;
      const n = $('[data-num]', pane) || $('[data-num]');
      if (n) n.textContent = (String(n.textContent || '') + String(a.dataset.k || '')).slice(0, 20);
      syncKeypadMatch(a.closest('[data-qp-dir]'));
      return;
    }
    if (act === 'key-back') {
      const pane = a.closest('[data-qp-dir]') || a.closest('.qt-screen') || document;
      const n = $('[data-num]', pane) || $('[data-num]');
      if (n) n.textContent = String(n.textContent || '').slice(0, -1);
      syncKeypadMatch(a.closest('[data-qp-dir]'));
      return;
    }
    if (act === 'keypad-save') {
      const pane = a.closest('[data-qp-dir]') || document;
      const n = $('[data-num]', pane);
      openSaveUnknown(n ? n.textContent : '');
      return;
    }
    if (act === 'keypad-dial') {
      if (a.classList.contains('is-busy')) return;
      const pane = a.closest('[data-qp-dir]');
      const nEl = pane ? $('[data-num]', pane) : $('[data-num]');
      const number = String(a.dataset.number || (nEl ? nEl.textContent : '') || '').trim();
      if (!number) { toast('Enter a number to dial.'); return; }
      const label = a.dataset.name || number;
      call.open(label, '', '', 'dial', null, { number, busyId: interactive ? 'dial' : '', timeoutMs: interactive ? 8000 : 3000 });
      if (interactive) { setBusy(a, 'call', 'dial'); post('phone', withBurner({ op: 'dial', id: 'dial', busyId: 'dial', number, refresh: false }, 'phone', a)); }
      return;
    }
    if (act === 'call-with-ai') {
      if (!interactive || a.classList.contains('is-busy')) return;
      const meta = call.meta();
      const number = String(a.dataset.number || meta.number || '').trim();
      const cid = String(a.dataset.cid || meta.cid || '').trim();
      if (!number && !cid) { toast('No contact or number to call.'); return; }
      const bid = number ? 'dial' : ('call:' + cid);
      call.open(meta.name || number || cid, meta.ava || '', '', 'dial', null, { cid, number, busyId: bid, timeoutMs: 30000 });
      setBusy(a, 'call', bid);
      if (number) post('phone', withBurner({ op: 'dial', id: 'dial', busyId: bid, number, useAi: true, refresh: false }, 'phone', a));
      else post('call', withBurner({ cid, busyId: bid }, 'phone', a));
      return;
    }
    if (act === 'call-live-start') {
      if (!interactive || !a.dataset.cid || a.classList.contains('is-busy')) return;
      const cid = a.dataset.cid;
      const bid = 'callStart:' + cid;
      call.open(a.dataset.name || cid, a.dataset.ava || '', '', 'dial', null, { cid, live: true, busyId: bid, timeoutMs: 35000 });
      setBusy(a, 'call', bid);
      post('phone', withBurner({ op: 'callStart', cid, busyId: bid }, 'phone', a));
      return;
    }
    if (act === 'call-live-send') { call.sendTurn(a); return; }
    if (act === 'cs-close') { call.cancelRemote(); call.close(); return; }
    if (act === 'cs-vm') { const meta = call.meta(); call.close(); openPhoneQuick('vm', meta.cid, meta.number, meta.name); return; }
    if (act === 'cs-txt') { const meta = call.meta(); call.close(); if (meta.cid) openPhoneQuick('txt', meta.cid, meta.number, meta.name); return; }
    if (act === 'qp-vm-open') { openPhoneQuick('vm', a.dataset.cid || '', a.dataset.number || '', a.dataset.name || ''); return; }
    if (act === 'qp-txt-open') { openPhoneQuick('txt', a.dataset.cid || '', '', a.dataset.name || ''); return; }
    if (act === 'qp-quick-close') { const box = a.closest('[data-qp-quick]'); if (box) setHidden(box, true); return; }
    if (act === 'qp-quick-send') {
      const box = a.closest('[data-qp-quick]'); if (!box || !interactive) return;
      const ta = $('[data-qp-qtext]', box); const text = ta ? ta.value.trim() : '';
      if (!text) { toast('Write a message first.'); return; }
      if (box.dataset.mode === 'vm') {
        post('phone', withBurner({ op: 'leaveVoicemail', cid: box.dataset.cid || '', number: box.dataset.number || '', transcript: text }, 'phone', box));
        toast('Voicemail sent');
      } else {
        post('phone', withBurner({ op: 'replyWithText', cid: box.dataset.cid || '', text }, 'phone', box));
        toast('Text sent');
      }
      if (ta) ta.value = '';
      setHidden(box, true);
      return;
    }
    if (act === 'vm-read') {
      const next = a.dataset.read !== '1';
      a.dataset.read = next ? '1' : '0';
      a.textContent = next ? 'Mark unread' : 'Mark read';
      const row = a.closest('[data-vm-id]');
      if (row) {
        row.classList.toggle('is-unread', !next);
        const sm = $('.qp-rmain small', row);
        if (sm) {
          const base = String(sm.textContent || '').replace(/\s*·\s*Unread$/, '');
          sm.textContent = next ? base : (base + ' · Unread');
        }
      }
      if (interactive && a.dataset.id) post('phone', { op: next ? 'vmRead' : 'vmUnread', id: a.dataset.id, refresh: false });
      return;
    }
    if (act === 'vm-delete') { if (interactive && a.dataset.id) post('phone', { op: 'vmDelete', id: a.dataset.id }); return; }
    // ---- Mail
    if (act === 'mail-compose') {
      openMailCompose(a.dataset.app, {
        draftId: a.dataset.draftId || '', replyTo: a.dataset.replyTo || '',
        to: a.dataset.to || '', subject: a.dataset.subject || '',
        body: a.dataset.body || '', img: a.dataset.img || '',
        attachments: a.dataset.attachments || '',
      });
      return;
    }
    if (act === 'mail-pick-to') {
      const form = a.closest('[data-mail-form]');
      const toEl = form && findByData('[data-mf]', 'mf', 'to', form);
      if (toEl) toEl.value = a.dataset.to || '';
      return;
    }
    if (act === 'mail-send' || act === 'mail-save-draft') {
      const form = a.closest('[data-mail-form]'); if (!form || !interactive) return;
      if (act === 'mail-send' && (a.classList.contains('is-busy') || $('[data-act="mail-send"].is-busy', form))) return;
      const getF = k => { const el = findByData('[data-mf]', 'mf', k, form); return el ? String(el.value || '') : ''; };
      const draftId = getF('draftId').trim(), replyTo = getF('replyTo').trim();
      const to = getF('to').trim(), subject = getF('subject').trim(), body = getF('body'), img = getF('img').trim();
      const attachments = cleanMailAtts(getF('attachments'));
      if (act === 'mail-save-draft') {
        const dMsg = { op: 'saveDraft', id: draftId || undefined, busyId: 'saveDraft:' + (draftId || 'new'), to, subject, body, replyTo, img };
        if (attachments.length) dMsg.attachments = attachments;
        post('mail', dMsg);
        toast('Draft saved');
        return;
      }
      if (!to || (!body.trim() && !img && !attachments.length)) { toast('Enter a recipient and message.'); return; }
      const useAi = a.dataset.ai === '1';
      setBusy(a, 'mail', 'send');
      const sMsg = { op: replyTo ? 'reply' : 'send', id: 'send', busyId: 'send', draftId, replyTo, to, subject, body, img, requestReply: useAi };
      if (attachments.length) sMsg.attachments = attachments;
      post('mail', withBurner(sMsg, 'mail', form));
      toast(useAi ? 'Sending & asking AI reply…' : 'Sending…');
      return;
    }
    if (act === 'mail-del-draft') { if (interactive && a.dataset.id) post('mail', { op: 'deleteDraft', id: a.dataset.id, busyId: 'delDraft:' + a.dataset.id }); return; }
    if (act === 'mail-star') {
      const id = a.dataset.id || ''; if (!id) return;
      const on = !a.classList.contains('is-on');
      $$('[data-act="mail-star"]').forEach(b => {
        if (b.dataset.id !== id) return;
        b.classList.toggle('is-on', on);
        setPressed(b, on);
        b.textContent = b.classList.contains('qm-star') ? (on ? '★' : '☆') : (on ? '★ Starred' : '☆ Star');
      });
      const curScr = a.closest('.qt-screen');
      const aid = (curScr && curScr.dataset.app) || 'mail';
      const mailScr = findByData('.qt-screen', 'screen', aid);
      const starPane = mailScr && findByData('[data-pane]', 'pane', aid + '-star', mailScr);
      const starList = starPane && ($('.qa-list', starPane) || starPane);
      if (starList) {
        const trashPane = findByData('[data-pane]', 'pane', aid + '-trash', mailScr);
        const inTrash = !!(trashPane && findByData('[data-mail-id]', 'mailId', id, trashPane));
        const existing = findByData('[data-mail-id]', 'mailId', id, starList);
        if (on && !inTrash && !existing) {
          const srcRow = $$('[data-mail-id]', mailScr).find(r => r.dataset.mailId === id && !starPane.contains(r));
          if (srcRow && typeof srcRow.cloneNode === 'function') {
            $$('.qt-hint', starList).forEach(h => h.remove());
            const cp = srcRow.cloneNode(true);
            cp.dataset.paged = '0'; setHidden(cp, false); if (cp.style) cp.style.display = '';
            starList.appendChild(cp);
          }
        } else if (!on && existing) {
          existing.remove();
        }
        const cnt = $$('[data-mail-id]', starList).length;
        if (!cnt && !$('.qt-hint', starList)) starList.appendChild(mk('div', 'qt-hint', 'No starred mail.'));
        syncTabCount(mailScr, aid + '-star', cnt, 'Starred');
      }
      if (interactive) post('mail', { op: 'star', id, busyId: 'star:' + id, on, refresh: false });
      return;
    }
    if (act === 'mail-read') {
      const id = a.dataset.id || ''; if (!id) return;
      const next = a.dataset.read !== '1';
      a.dataset.read = next ? '1' : '0';
      a.textContent = next ? 'Mark unread' : 'Mark read';
      const md = a.closest('[data-mail-detail]'); if (md) md.dataset.mailRead = next ? '1' : '0';
      $$('[data-mail-id]').forEach(r => { if (r.dataset.mailId === id) r.classList.toggle('is-unread', !next); });
      const curScr = a.closest('.qt-screen');
      syncMailUnread((curScr && curScr.dataset.app) || 'mail');
      const op = next ? 'markRead' : 'markUnread';
      if (interactive) post('mail', { op, id, busyId: op + ':' + id, refresh: false });
      return;
    }
    if (act === 'mail-move') { if (interactive && a.dataset.id && a.dataset.folder) { post('mail', { op: 'moveFolder', id: a.dataset.id, busyId: 'move:' + a.dataset.id, folder: a.dataset.folder }); toast('Moved to ' + a.dataset.folder); } return; }
    if (act === 'mail-unsub') {
      if (interactive && a.dataset.subId && !a.disabled && !a.classList.contains('is-busy')) {
        const bid = 'unsub:' + a.dataset.subId;
        a.dataset.prevLabel = a.textContent || 'Unsubscribe';
        a.disabled = true;
        a.textContent = 'Unsubscribing…';
        setBusy(a, 'mail', bid);
        post('mail', { op: 'unsubscribe', subId: a.dataset.subId, busyId: bid });
      }
      return;
    }
    if (act === 'mail-ai-reply') {
      if (interactive && a.dataset.id && !a.classList.contains('is-busy')) {
        const bid = 'aiReply:' + a.dataset.id;
        setBusy(a, 'mail', bid);
        post('mail', { op: 'aiReply', id: a.dataset.id, busyId: bid });
        toast('Asking for AI reply…');
      }
      return;
    }
    // ---- News
    if (act === 'news-save') {
      const id = a.dataset.id || '';
      const aid = a.dataset.app || 'news';
      const on = !a.classList.contains('is-on');
      $$('[data-act="news-save"]').forEach(b => {
        if (b !== a && (!id || b.dataset.id !== id || (b.dataset.app || 'news') !== aid)) return;
        b.classList.toggle('is-on', on);
        setPressed(b, on);
        b.textContent = on ? '🔖 Saved' : '🔖 Save';
      });
      const detScr = a.closest('.qt-screen');
      const goKey = detScr && detScr.dataset.screen !== aid ? detScr.dataset.screen : '';
      const newsScr = findByData('.qt-screen', 'screen', aid);
      const allPane = newsScr && findByData('[data-pane]', 'pane', aid + '-all', newsScr);
      const savedPane = newsScr && findByData('[data-pane]', 'pane', aid + '-saved', newsScr);
      const savedList = savedPane && ($('.qa-list', savedPane) || savedPane);
      const srcRow = (allPane && goKey) ? findByData('[data-go]', 'go', goKey, allPane) : null;
      if (srcRow) srcRow.dataset.saved = on ? '1' : '0';
      if (savedList && goKey) {
        const existing = findByData('[data-go]', 'go', goKey, savedList);
        if (on && !existing) {
          $$('.qt-hint', savedList).forEach(h => h.remove());
          if (srcRow && !srcRow.classList.contains('qn-hero') && typeof srcRow.cloneNode === 'function') {
            const cp = srcRow.cloneNode(true);
            cp.dataset.paged = '0'; cp.dataset.saved = '1'; setHidden(cp, false); if (cp.style) cp.style.display = '';
            savedList.appendChild(cp);
          } else {
            const row = mk('div', 'qa-item');
            row.dataset.fitem = ''; row.dataset.saved = '1'; row.dataset.go = goKey;
            const mn = mk('div', 'qa-main');
            const h3 = (detScr && $('h3', detScr)) || (srcRow && $('b', srcRow));
            mn.appendChild(mk('div', 'qa-title', h3 ? h3.textContent : 'Saved article'));
            row.appendChild(mn);
            savedList.appendChild(row);
          }
        } else if (!on && existing) {
          existing.remove();
        }
        const cnt = $$('[data-go]', savedList).length;
        if (!cnt && !$('.qt-hint', savedList)) savedList.appendChild(mk('div', 'qt-hint', 'No saved articles yet.'));
        syncTabCount(newsScr, aid + '-saved', cnt, 'Saved');
      }
      if (interactive && id) post('news', { op: 'save', app: aid, id, busyId: 'save:' + id, on, refresh: false });
      return;
    }
    if (act === 'news-comment') {
      const wrap = a.closest('.qn-cform') || a.parentNode;
      const inp = wrap && $('[data-news-cinput]', wrap);
      const text = inp ? inp.value.trim() : '';
      if (!text || !interactive) return;
      inp.value = '';
      post('news', { op: 'comment', app: a.dataset.app || 'news', id: a.dataset.id || '', text });
      return;
    }
    if (act === 'news-ai') {
      if (!interactive || a.classList.contains('is-busy')) return;
      const id = a.dataset.id || '';
      const op = a.dataset.op === 'aiFollowup' ? 'aiFollowup' : 'aiComment';
      const bid = op + ':' + id;
      setBusy(a, 'refreshfeed', bid);
      post('news', { op, app: a.dataset.app || 'news', id, busyId: bid });
      toast(op === 'aiFollowup' ? 'Writing AI follow-up…' : 'Generating AI comments…');
      return;
    }
    // ---- Social
    if (act === 'follow') {
      const next = a.dataset.following !== '1';
      a.dataset.following = next ? '1' : '0';
      a.classList.toggle('is-on', !next);
      a.textContent = next ? (a.dataset.followingLabel || 'Following') : (a.dataset.followLabel || 'Follow');
      const prof = a.closest('.qs-prof');
      const fc = prof && $('[data-fol-count]', prof);
      if (fc) fc.textContent = ((+fc.dataset.base || 0) + (next ? 1 : 0)).toLocaleString();
      if (interactive && a.dataset.cid) post('social', { op: 'follow', app: a.dataset.app || 'social', cid: a.dataset.cid, busyId: 'follow:' + a.dataset.cid, on: next, refresh: false });
      return;
    }
    if (act === 'social-save') {
      const id = a.dataset.id || '';
      const aid = a.dataset.app || 'social';
      const on = !a.classList.contains('is-on');
      $$('[data-act="social-save"]').forEach(b => {
        if (b !== a && (!id || b.dataset.id !== id || (b.dataset.app || 'social') !== aid)) return;
        b.classList.toggle('is-on', on);
        setPressed(b, on);
      });
      if (id) {
        const socScr = findByData('.qt-screen', 'screen', aid);
        const savedPane = socScr && findByData('[data-pane]', 'pane', aid + '-saved', socScr);
        if (savedPane) {
          const existing = findByData('.qs-post', 'postId', id, savedPane);
          if (on && !existing) {
            const feedPane = findByData('[data-pane]', 'pane', aid + '-feed', socScr);
            const srcPost = (feedPane && findByData('.qs-post', 'postId', id, feedPane)) || a.closest('.qs-post');
            if (srcPost && typeof srcPost.cloneNode === 'function') {
              $$('.qt-hint', savedPane).forEach(h => h.remove());
              const cp = srcPost.cloneNode(true);
              cp.dataset.paged = '0'; setHidden(cp, false); if (cp.style) cp.style.display = '';
              const mw = $('[data-more-wrap]', savedPane);
              if (mw && typeof savedPane.insertBefore === 'function') savedPane.insertBefore(cp, mw);
              else savedPane.appendChild(cp);
            }
          } else if (!on && existing) {
            existing.remove();
          }
          const cnt = $$('.qs-post', savedPane).length;
          if (!cnt && !$('.qt-hint', savedPane)) savedPane.appendChild(mk('div', 'qt-hint', 'No saved posts yet.'));
          syncTabCount(socScr, aid + '-saved', cnt, 'Saved');
        }
      }
      if (interactive && id) post('social', { op: 'save', app: aid, id, busyId: 'save:' + id, on, refresh: false });
      return;
    }
    if (act === 'social-menu') { if (interactive) openSocialMenu(a); return; }
    if (act === 'social-mute') { if (interactive && a.dataset.cid) post('social', { op: 'muteAuthor', app: a.dataset.app || 'social', cid: a.dataset.cid, busyId: 'mute:' + a.dataset.cid, on: a.dataset.on !== '0' }); return; }
    if (act === 'social-comment') {
      const wrap = a.closest('.qs-cform') || a.parentNode;
      const inp = wrap && $('[data-soc-cinput]', wrap);
      const text = inp ? inp.value.trim() : '';
      if (!text || !interactive) return;
      inp.value = '';
      const id = a.dataset.id || '';
      post('social', withBurner({ op: 'comment', app: a.dataset.app || 'social', id, busyId: 'comment:' + id, text }, 'social', a));
      return;
    }
    if (act === 'social-ai-reply') {
      if (!interactive || a.classList.contains('is-busy')) return;
      const id = a.dataset.id || '';
      const bid = 'aiReply:' + id;
      setBusy(a, 'social', bid);
      post('social', { op: 'aiReply', app: a.dataset.app || 'social', id, busyId: bid });
      toast('Generating AI replies…');
      return;
    }
    if (act === 'postattach') {
      if (!interactive || a.classList.contains('is-busy')) return;
      const appId = a.dataset.app || 'social';
      const bid = 'attach:' + appId;
      const inp = findByData('[data-compose]', 'compose', appId);
      setBusy(a, 'post', bid);
      post('postattach', withBurner({ app: appId, id: appId, busyId: bid, text: inp ? inp.value.trim() : '' }, 'social', a));
      return;
    }
    if (act === 'post') {
      if (!interactive || a.classList.contains('is-busy')) return;
      const appId = a.dataset.app || 'social';
      const inp = findByData('[data-compose]', 'compose', appId);
      const t = inp && inp.value.trim(); if (!t) return;
      const bid = 'post:' + appId;
      inp.value = '';
      pendingPosts.set(bid, { appId, text: t });
      setBusy(a, 'post', bid);
      toast('Posting…');
      post('post', withBurner({ app: appId, id: appId, busyId: bid, text: t }, 'social', a));
      return;
    }
    if (act === 'story-open') {
      const list = parseJson(a.dataset.stories, []);
      const root = a.closest('[data-snooping]');
      const snooping = isSnooping() || !!(root && root.dataset.snooping === '1');
      openStoryViewer(list, a.dataset.app || 'social', snooping, () => { if (!snooping) a.classList.add('is-viewed'); });
      return;
    }
    if (act === 'story-compose-toggle') {
      const scr = a.closest('.qt-screen') || document;
      const f = $('[data-story-form]', scr);
      if (f) setHidden(f, !f.hidden);
      return;
    }
    if (act === 'story-bg') {
      const f = a.closest('[data-story-form]');
      if (f) $$('[data-act="story-bg"]', f).forEach(b => b.classList.toggle('is-on', b === a));
      return;
    }
    if (act === 'story-post') {
      const f = a.closest('[data-story-form]'); if (!f || !interactive) return;
      const te = $('[data-st-text]', f), ie = $('[data-st-img]', f), bgEl = $('[data-act="story-bg"].is-on', f);
      const text = te ? te.value.trim() : '', img = ie ? ie.value : '';
      if (!text && !img) { toast('Add text or a photo.'); return; }
      post('social', withBurner({ op: 'postStory', app: a.dataset.app || 'social', text, img, bg: (bgEl && bgEl.dataset.bg) || '#1e293b' }, 'social', f));
      if (te) te.value = '';
      setHidden(f, true);
      return;
    }
    // ---- Forum
    if (act === 'favboard') { const on = !a.classList.contains('is-on'); $$('[data-act="favboard"]').forEach(x => { if (x.dataset.board === a.dataset.board) { x.classList.toggle('is-on', on); setPressed(x, on); x.textContent = on ? '★' : '☆'; } }); toast(on ? 'Following ' + a.dataset.board : 'Unfollowed ' + a.dataset.board); if (interactive) post('forumfav', { board: a.dataset.board, on }); return; }
    if (act === 'vote') {
      const box = a.closest('[data-vote-box]');
      if (box) {
        const dir = Number(a.dataset.dir) === -1 ? -1 : 1;
        const cur = Number(box.dataset.vote) || 0;
        const next = cur === dir ? 0 : dir;
        const id = box.dataset.voteBox || a.dataset.id || '';
        $$('[data-vote-box]').forEach(bx => {
          if (bx.dataset.voteBox !== id) return;
          bx.dataset.vote = String(next);
          const b = $('b', bx);
          if (b) b.textContent = ((Number(bx.dataset.base) || 0) + next).toLocaleString();
          $$('[data-act="vote"]', bx).forEach(vb => { const on = Number(vb.dataset.dir) === next; vb.classList.toggle('is-on', on); setPressed(vb, on); });
        });
        if (interactive && id) post('forum', { op: 'vote', app: a.dataset.app || 'forum', id, busyId: 'vote:' + id, vote: next, refresh: false });
        return;
      }
      const on = a.classList.toggle('is-on'); setPressed(a, on); const n = (+a.dataset.n || 0) + (on ? 1 : 0);
      const b = a.parentNode && a.parentNode.querySelector('b');
      if (b && a.closest('.qf-vote')) b.textContent = n.toLocaleString(); else a.textContent = '▲ ' + n.toLocaleString();
      return;
    }
    if (act === 'forum-save') {
      const id = a.dataset.id || '';
      const aid = a.dataset.app || 'forum';
      const on = !a.classList.contains('is-on');
      $$('[data-act="forum-save"]').forEach(b => { if (b.dataset.id === id && (b.dataset.app || 'forum') === aid) { b.classList.toggle('is-on', on); setPressed(b, on); b.textContent = on ? '🔖 Saved' : '🔖 Save'; } });
      if (id) {
        const fScr = findByData('.qt-screen', 'screen', aid);
        const savedPane = fScr && findByData('[data-pane]', 'pane', aid + '-saved', fScr);
        if (savedPane) {
          const exBox = findByData('[data-vote-box]', 'voteBox', id, savedPane);
          const existing = exBox && exBox.closest('.qf-post');
          if (on && !existing) {
            const srcBox = $$('[data-vote-box]', fScr).find(bx => bx.dataset.voteBox === id && !savedPane.contains(bx));
            const srcRow = srcBox && srcBox.closest('.qf-post');
            if (srcRow && typeof srcRow.cloneNode === 'function') {
              $$('.qt-hint', savedPane).forEach(h => h.remove());
              const cp = srcRow.cloneNode(true);
              cp.dataset.paged = '0'; setHidden(cp, false); if (cp.style) cp.style.display = '';
              const mw = $('[data-more-wrap]', savedPane);
              if (mw && typeof savedPane.insertBefore === 'function') savedPane.insertBefore(cp, mw);
              else savedPane.appendChild(cp);
            }
          } else if (!on && existing) {
            existing.remove();
          }
          const cnt = $$('.qf-post', savedPane).length;
          if (!cnt && !$('.qt-hint', savedPane)) savedPane.appendChild(mk('div', 'qt-hint', 'No saved threads yet.'));
          syncTabCount(fScr, aid + '-saved', cnt, 'Saved');
        }
      }
      if (interactive && id) post('forum', { op: 'save', app: aid, id, busyId: 'save:' + id, on, refresh: false });
      return;
    }
    if (act === 'forum-pick-board') {
      const form = a.closest('[data-forum-nform]') || a.closest('.qt-screen');
      const cEl = form && findByData('[data-fn]', 'fn', 'community', form);
      if (cEl) cEl.value = a.dataset.board || '';
      return;
    }
    if (act === 'forum-reply-to') {
      const th = a.closest('.qf-thread'); const form = th && $('[data-forum-rform]', th); if (!form) return;
      const pIn = findByData('[data-fr]', 'fr', 'parentId', form);
      const bar = $('[data-reply-parent-bar]', form), who = $('[data-reply-parent-who]', form);
      if (pIn) pIn.value = a.dataset.parent || '';
      if (who) who.textContent = a.dataset.who || 'comment';
      if (bar) setHidden(bar, false);
      const ta = findByData('[data-fr]', 'fr', 'text', form);
      if (ta && typeof ta.focus === 'function') ta.focus();
      return;
    }
    if (act === 'forum-reply-cancel') {
      const form = a.closest('[data-forum-rform]'); if (!form) return;
      const pIn = findByData('[data-fr]', 'fr', 'parentId', form); if (pIn) pIn.value = '';
      const bar = $('[data-reply-parent-bar]', form); if (bar) setHidden(bar, true);
      return;
    }
    if (act === 'forum-reply') {
      const form = a.closest('[data-forum-rform]'); if (!form || !interactive) return;
      const getF = k => { const el = findByData('[data-fr]', 'fr', k, form); return el ? String(el.value || '') : ''; };
      const text = getF('text').trim();
      if (!text) { toast('Write a reply first.'); return; }
      const fid = form.dataset.id || '';
      post('forum', withBurner({ op: 'reply', app: form.dataset.app || 'forum', id: fid, busyId: 'reply:' + fid, parentId: getF('parentId').trim(), text, anonHandle: getF('anonHandle').trim() }, 'forum', form));
      const ta = findByData('[data-fr]', 'fr', 'text', form); if (ta) ta.value = '';
      return;
    }
    if (act === 'forum-ai-reply') {
      if (!interactive || a.classList.contains('is-busy')) return;
      const id = a.dataset.id || '';
      const bid = 'aiReply:' + id;
      setBusy(a, 'forum', bid);
      post('forum', { op: 'aiReply', app: a.dataset.app || 'forum', id, busyId: bid });
      toast('Generating AI replies…');
      return;
    }
    if (act === 'forum-new-submit') {
      const form = a.closest('[data-forum-nform]'); if (!form || !interactive) return;
      const getF = k => { const el = findByData('[data-fn]', 'fn', k, form); return el ? String(el.value || '') : ''; };
      const title = getF('title').trim();
      if (!title) { toast('Enter a thread title.'); return; }
      post('forum', withBurner({
        op: 'newThread', app: form.dataset.app || 'forum',
        community: getF('community').trim() || 'general',
        title, flair: getF('flair').trim(), body: getF('body').trim(),
        img: getF('img').trim(), anonHandle: getF('anonHandle').trim(),
      }, 'forum', form));
      toast('Thread posted');
      return;
    }
    // ---- Jobs
    if (act === 'job-status') {
      if (!interactive || !a.dataset.id) return;
      const op = a.dataset.op === 'remove' ? 'remove' : 'status';
      const jMsg = { op, status: a.dataset.status || '', id: a.dataset.id, title: a.dataset.title || '', app: a.dataset.app || 'jobs' };
      if (a.dataset.deadline !== undefined && String(a.dataset.deadline).trim() !== '') jMsg.deadline = String(a.dataset.deadline).trim();
      if (a.dataset.payout !== undefined && String(a.dataset.payout).trim() !== '') {
        const pRaw = String(a.dataset.payout).trim();
        jMsg.payout = /^\d+(?:\.\d+)?$/.test(pRaw) ? Number(pRaw) : pRaw;
      }
      post('job', jMsg);
      toast(op === 'remove' ? 'Removed from tracked' : 'Status: ' + (a.textContent || a.dataset.status));
      return;
    }
    // ---- Browser
    if (act === 'br-search' || act === 'br-search-ai') {
      if (a.classList.contains('is-busy')) return;
      const scr = a.closest('.qt-screen') || document;
      const inp = $('[data-search]', scr);
      runSearch(inp, act === 'br-search-ai', a);
      return;
    }
    if (act === 'br-rerun') {
      const scr = a.closest('.qt-screen') || document;
      const inp = $('[data-search]', scr);
      if (inp) { inp.value = a.dataset.q || ''; runSearch(inp, false, null); }
      return;
    }
    if (act === 'br-open') {
      openReader(a.dataset.app || '', { id: a.dataset.id, refId: a.dataset.refId, kind: a.dataset.kind, url: a.dataset.url, title: a.dataset.title, snippet: a.dataset.snippet, source: a.dataset.source });
      return;
    }
    if (act === 'br-ai-read') {
      if (!interactive || a.classList.contains('is-busy')) return;
      const rd = a.closest('[data-br-reader]');
      const pg = (rd && parseJson(rd.dataset.page, null)) || lastReaderPage;
      if (!pg) return;
      setBusy(a, 'search', 'reader');
      post('browser', { op: 'aiRead', app: a.dataset.app || pg.app || 'browser', id: 'reader', busyId: 'reader', title: pg.title, url: pg.url, snippet: pg.snippet });
      toast('Expanding page with AI…');
      return;
    }
    if (act === 'br-bookmark') {
      if (!interactive) return;
      const rd = a.closest('[data-br-reader]');
      const pg = (rd && parseJson(rd.dataset.page, null)) || lastReaderPage;
      if (!pg) return;
      const aid = a.dataset.app || pg.app || 'browser';
      const url = safeUrl(pg.url || '');
      const title = String(pg.title || url || '');
      post('browser', { op: 'bookmark', app: aid, title: pg.title, url, snippet: pg.snippet, kind: pg.kind, refId: pg.refId, refresh: false });
      a.classList.add('is-on');
      const brScr = findByData('.qt-screen', 'screen', aid);
      const brRoot = brScr && $('[data-br-root]', brScr);
      if (brRoot && (url || title)) {
        let bms = $('.qbr-bms', brRoot);
        if (!bms) {
          brRoot.appendChild(mk('small', 'qt-sub qbr-sh', 'Bookmarks'));
          const wrap = mk('div'); wrap.dataset.pageScope = '';
          bms = mk('div', 'qbr-bms');
          wrap.appendChild(bms); brRoot.appendChild(wrap);
        }
        const dup = $$('.qbr-bm', bms).some(b => (url && b.dataset.url === url) || (!url && b.dataset.title === title));
        if (!dup) {
          const row = mk('div', 'qbr-bm');
          row.dataset.act = 'br-open'; row.dataset.app = aid; row.dataset.refId = String(pg.refId || '');
          row.dataset.kind = String(pg.kind || 'web'); row.dataset.url = url; row.dataset.title = title; row.dataset.snippet = String(pg.snippet || '');
          row.appendChild(mk('span', '', '★ ' + (title || url)));
          const rm = mk('button', 'qx-icbtn', '×'); rm.type = 'button'; rm.dataset.act = 'br-unbookmark'; rm.dataset.app = aid; rm.dataset.url = url;
          if (typeof rm.setAttribute === 'function') rm.setAttribute('aria-label', 'Remove bookmark');
          row.appendChild(rm); bms.appendChild(row);
        }
      }
      toast('Bookmarked');
      return;
    }
    if (act === 'br-unbookmark') {
      if (!interactive) return;
      post('browser', { op: 'unbookmark', app: a.dataset.app || 'browser', id: a.dataset.id || '', url: a.dataset.url || '' });
      return;
    }
    if (act === 'br-tab-open') {
      if (!interactive) return;
      const scr = a.closest('.qt-screen') || document;
      const inp = $('[data-search]', scr);
      const q = inp ? inp.value.trim() : '';
      post('browser', { op: 'tabOpen', app: a.dataset.app || 'browser', title: q || 'New tab', q, refresh: true });
      return;
    }
    if (act === 'br-tab-select') {
      const strip = a.closest('[data-br-tabs]');
      if (strip) $$('.qbr-tab', strip).forEach(t => t.classList.toggle('is-on', t === a));
      if (interactive && a.dataset.id) post('browser', { op: 'tabSelect', app: a.dataset.app || 'browser', id: a.dataset.id });
      if (a.dataset.url) openReader(a.dataset.app || '', { url: a.dataset.url, title: a.dataset.title, kind: a.dataset.kind, refId: a.dataset.refId });
      else if (a.dataset.q) {
        const scr = a.closest('.qt-screen') || document;
        const inp = $('[data-search]', scr);
        if (inp) { inp.value = a.dataset.q; runSearch(inp, false, null); }
      }
      return;
    }
    if (act === 'br-tab-close') {
      const tab = a.closest('.qbr-tab'); if (tab) tab.remove();
      if (interactive && a.dataset.id) post('browser', { op: 'tabClose', app: a.dataset.app || 'browser', id: a.dataset.id });
      return;
    }
    if (act === 'br-tab-from-reader') {
      if (!interactive) return;
      const rd = a.closest('[data-br-reader]');
      const pg = (rd && parseJson(rd.dataset.page, null)) || lastReaderPage;
      if (!pg) return;
      post('browser', { op: 'tabOpen', app: a.dataset.app || pg.app || 'browser', title: pg.title, url: pg.url, kind: pg.kind, refId: pg.refId, refresh: true });
      toast('Saved to new tab');
      return;
    }
    if (act === 'br-incognito') {
      const next = a.dataset.on !== '1';
      a.dataset.on = next ? '1' : '0';
      a.classList.toggle('is-on', next);
      setPressed(a, next);
      a.textContent = next ? '🕶 Incognito' : '🕶 Private';
      const root = a.closest('[data-br-root]');
      if (root) {
        root.dataset.incognito = next ? '1' : '0';
        root.classList.toggle('is-incognito', next);
        const bg = $('[data-br-incog-badge]', root);
        if (bg) setHidden(bg, !next);
      }
      if (interactive) post('browser', { op: 'incognito', app: a.dataset.app || 'browser', on: next, refresh: false });
      return;
    }
    if (act === 'br-clear-history') {
      if (interactive) post('browser', { op: 'clearHistory', app: a.dataset.app || 'browser' });
      toast('History cleared');
      return;
    }
    if (act === 'br-share') {
      const rd = a.closest('[data-br-reader]');
      const pg = (rd && parseJson(rd.dataset.page, null)) || lastReaderPage || {};
      const sl = a.dataset.shareLabel || (rd && rd.dataset.appLabel) || 'Browser';
      openShare({ kind: 'browser', id: pg.refId || pg.id || '', refId: pg.refId || '', title: pg.title || pg.url || 'Page', body: pg.body || pg.snippet || '', snippet: pg.snippet || '', url: pg.url || '', source: pg.source || sl }, sl);
      return;
    }
    // ---- Work
    if (act === 'expand') {
      const n = a.nextElementSibling; if (n) n.classList.toggle('is-on');
      if (isSnooping()) return;
      const i = $('i', a); if (i) { i.textContent = 'READ'; i.classList.add('is-low'); }
      a.classList.remove('is-unread');
      if (a.dataset.workId && a.dataset.read === '0') {
        a.dataset.read = '1';
        syncWorkKpis(a.closest('.qt-screen'));
        if (interactive) post('work', { op: 'markRead', id: a.dataset.workId, refresh: false });
      }
      return;
    }
    if (act === 'work-unread') {
      const id = a.dataset.id || ''; if (!id) return;
      const scr = a.closest('.qt-screen');
      const row = findByData('[data-work-id]', 'workId', id, scr || document);
      if (row) { row.dataset.read = '0'; row.classList.add('is-unread'); const i = $('i', row); if (i) { i.textContent = 'NEW'; i.classList.remove('is-low'); } }
      syncWorkKpis(scr);
      if (interactive) post('work', { op: 'markUnread', id, refresh: false });
      return;
    }
    if (act === 'work-task-add') {
      const form = a.closest('[data-work-task-form]'); if (!form || !interactive) return;
      const getF = k => { const el = findByData('[data-wt]', 'wt', k, form); return el ? String(el.value || '').trim() : ''; };
      const title = getF('title'); if (!title) { toast('Enter a task title.'); return; }
      post('work', { op: 'addTask', title, due: getF('due'), priority: getF('priority') || 'normal' });
      return;
    }
    if (act === 'work-task-toggle') {
      const next = a.dataset.done !== '1';
      a.dataset.done = next ? '1' : '0';
      setPressed(a, next);
      a.textContent = next ? '☑' : '☐';
      const row = a.closest('.qwk-task'); if (row) row.classList.toggle('is-done', next);
      syncWorkKpis(a.closest('.qt-screen'));
      if (interactive && a.dataset.id) post('work', { op: 'toggleTask', id: a.dataset.id, done: next, refresh: false });
      return;
    }
    if (act === 'work-task-del') { if (interactive && a.dataset.id) post('work', { op: 'deleteTask', id: a.dataset.id }); return; }
    if (act === 'work-shift-add') {
      const form = a.closest('[data-work-shift-form]'); if (!form || !interactive) return;
      const getF = k => { const el = findByData('[data-ws]', 'ws', k, form); return el ? String(el.value || '').trim() : ''; };
      const dayRaw = getF('day');
      const dayNum = dayRaw ? finiteNum(dayRaw) : null;
      post('work', { op: 'addShift', title: getF('title') || 'Shift', date: getF('date'), day: dayNum != null ? dayNum : undefined, start: getF('start'), end: getF('end'), location: getF('location') });
      return;
    }
    if (act === 'work-shift-del') { if (interactive && a.dataset.id) post('work', { op: 'deleteShift', id: a.dataset.id }); return; }
    // ---- Notes
    if (act === 'newnote') { if (!interactive) return; post('note', { op: 'save', app: a.dataset.app || 'notes', title: 'New note', body: '' }); return; }
    if (act === 'note-save') {
      const wrap = a.closest('[data-note-wrap]'); if (!wrap || !interactive) return;
      const payload = collectNote(wrap);
      const prevImg = wrap.dataset.savedImg || '';
      const imgChanged = hasOwn(payload, 'img') && payload.img !== prevImg;
      if (hasOwn(payload, 'img')) {
        wrap.dataset.savedImg = payload.img;
        if (!payload.img) { const ph = $('.qn-photo', wrap); if (ph) ph.remove(); }
      }
      noteSavedSnap.set(wrap, noteSnapOf(wrap));
      syncNoteCard(wrap, payload);
      post('note', Object.assign({ op: 'save', refresh: !!(imgChanged && payload.img) }, payload));
      toast('Note saved');
      return;
    }
    if (act === 'note-pin') {
      const wrap = a.closest('[data-note-wrap]'); if (!wrap || !interactive) return;
      const isLocked = a.dataset.locked === '1' || wrap.dataset.locked === '1';
      const pinInfo = isLocked ? takeNotePin(wrap) : { has: false, pin: '' };
      const prev = a.dataset.pinned === '1';
      const next = !prev;
      const applyPin = on => {
        a.dataset.pinned = on ? '1' : '0';
        a.classList.toggle('is-on', on);
        setPressed(a, on);
        a.textContent = on ? '📌 Unpin' : '📌 Pin';
      };
      applyPin(next);
      const nid = wrap.dataset.noteId || '';
      pendingNoteOps.push({ op: 'pin', id: nid, revert: () => applyPin(prev) });
      if (pendingNoteOps.length > 50) pendingNoteOps.shift();
      const msg = { op: 'pin', app: wrap.dataset.app || 'notes', id: nid, key: wrap.dataset.noteKey || '', on: next };
      if (isLocked && (pinInfo.has || pinInfo.pin)) msg.currentPin = pinInfo.pin;
      post('note', msg);
      return;
    }
    if (act === 'note-delete') {
      if (!interactive) return;
      const hostEl = a.closest('[data-note-wrap], .qn-delrow');
      const pinInfo = takeNotePin(hostEl);
      const err = hostEl && $('[data-note-err]', hostEl);
      if (err && pinInfo.has) err.textContent = '';
      const msg = { op: 'delete', app: a.dataset.app || (hostEl && hostEl.dataset.app) || 'notes', id: a.dataset.id || (hostEl && hostEl.dataset.noteId) || '', key: (hostEl && hostEl.dataset.noteKey) || '' };
      if (pinInfo.has || pinInfo.pin) msg.currentPin = pinInfo.pin;
      post('note', msg);
      return;
    }
    if (act === 'note-restore' || act === 'note-purge') {
      if (!interactive || !a.dataset.id) return;
      const hostEl = a.closest('[data-note-wrap], .qn-delrow');
      const pinInfo = takeNotePin(hostEl);
      const err = hostEl && $('[data-note-err]', hostEl);
      if (err && pinInfo.has) err.textContent = '';
      const msg = { op: act === 'note-restore' ? 'restore' : 'purge', app: a.dataset.app || (hostEl && hostEl.dataset.app) || 'notes', id: a.dataset.id };
      if (pinInfo.has || pinInfo.pin) msg.currentPin = pinInfo.pin;
      post('note', msg);
      return;
    }
    if (act === 'note-chk-toggle') {
      const wrap = a.closest('[data-note-wrap]');
      const prev = a.dataset.done === '1';
      const next = !prev;
      const row = a.closest('.qn-chk');
      const applyChk = on => {
        a.dataset.done = on ? '1' : '0';
        setPressed(a, on);
        a.textContent = on ? '☑' : '☐';
        if (row) row.classList.toggle('is-done', on);
      };
      applyChk(next);
      if (interactive && wrap && a.dataset.checkId) {
        const nid = wrap.dataset.noteId || '';
        pendingNoteOps.push({ op: 'toggleCheck', id: nid, checkId: a.dataset.checkId, revert: () => applyChk(prev) });
        if (pendingNoteOps.length > 50) pendingNoteOps.shift();
        post('note', { op: 'toggleCheck', app: wrap.dataset.app || 'notes', id: nid, key: wrap.dataset.noteKey || '', checkId: a.dataset.checkId, on: next, refresh: false });
      }
      return;
    }
    if (act === 'note-chk-add') {
      const wrap = a.closest('[data-note-wrap]'); if (!wrap || !interactive) return;
      const inp = $('[data-chk-new]', wrap); const text = inp ? inp.value.trim() : '';
      if (!text) return;
      inp.value = '';
      const cid = 'ck_' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
      const row = mk('div', 'qn-chk'); row.dataset.chkId = cid;
      const tb = mk('button', 'qx-icbtn', '☐'); tb.type = 'button'; tb.dataset.act = 'note-chk-toggle'; tb.dataset.checkId = cid; tb.dataset.done = '0'; setPressed(tb, false);
      const sp = mk('span', '', text); sp.dataset.chkText = '1';
      const db = mk('button', 'qx-icbtn', '×'); db.type = 'button'; db.dataset.act = 'note-chk-del'; db.dataset.checkId = cid;
      row.appendChild(tb); row.appendChild(sp); row.appendChild(db);
      const box = $('[data-note-checks]', wrap);
      const addRow = inp.parentNode;
      if (box) { if (addRow && typeof box.insertBefore === 'function') box.insertBefore(row, addRow); else box.appendChild(row); }
      const payload = collectNote(wrap);
      post('note', { op: 'save', app: payload.app, id: payload.id, key: payload.key, checklist: payload.checklist, refresh: false });
      return;
    }
    if (act === 'note-chk-del') {
      const wrap = a.closest('[data-note-wrap]'); if (!wrap || !interactive) return;
      const row = a.closest('.qn-chk'); if (row) row.remove();
      const payload = collectNote(wrap);
      post('note', { op: 'save', app: payload.app, id: payload.id, key: payload.key, checklist: payload.checklist, refresh: false });
      return;
    }
    if (act === 'note-tint') {
      const wrap = a.closest('[data-note-wrap]'); if (!wrap) return;
      const tint = a.dataset.tint || '';
      const bar = a.closest('[data-note-tint]');
      if (bar) { bar.dataset.noteTint = tint; $$('[data-act="note-tint"]', bar).forEach(b => b.classList.toggle('is-on', b === a)); }
      if (tint) wrap.dataset.tint = tint; else if (typeof wrap.removeAttribute === 'function') wrap.removeAttribute('data-tint');
      syncNoteCard(wrap, { id: wrap.dataset.noteId || '', tint });
      if (interactive) post('note', { op: 'save', app: wrap.dataset.app || 'notes', id: wrap.dataset.noteId || '', key: wrap.dataset.noteKey || '', tint, refresh: false });
      return;
    }
    if (act === 'note-lock') {
      const wrap = a.closest('[data-note-wrap]'); if (!wrap) return;
      const pEl = $('[data-note-setpin]', wrap);
      const pin = pEl ? String(pEl.value || '').trim() : '';
      if (pEl) pEl.value = '';
      if (!interactive || isSnooping()) return;
      const msg = { op: 'lock', app: wrap.dataset.app || 'notes', id: wrap.dataset.noteId || '', key: wrap.dataset.noteKey || '' };
      if (pin) msg.pin = pin;
      post('note', msg);
      return;
    }
    if (act === 'note-unlock') {
      const wrap = a.closest('[data-note-wrap]'); if (!wrap) return;
      const pinInfo = takeNotePin(wrap);
      if (!interactive || (isSnooping() && !isSnoopSession())) return;
      const err = $('[data-note-err]', wrap); if (err) err.textContent = '';
      if (isSnoopSession()) snoopViaNote = true;
      post('note', { op: 'unlock', app: a.dataset.app || wrap.dataset.app || 'notes', id: a.dataset.id || wrap.dataset.noteId || '', pin: pinInfo.pin });
      return;
    }
    if (act === 'note-unlock-clear') {
      const wrap = a.closest('[data-note-wrap]'); if (!wrap) return;
      const pEl = $('[data-note-setpin]', wrap); if (pEl) pEl.value = '';
      if (!interactive || isSnooping()) return;
      post('note', { op: 'save', app: wrap.dataset.app || 'notes', id: wrap.dataset.noteId || '', key: wrap.dataset.noteKey || '', locked: false, pin: '', refresh: true });
      return;
    }
    // ---- Calendar
    if (act === 'cal-layer') { const on = a.classList.toggle('is-on'); setPressed(a, on); syncCalLayers(a.closest('[data-qcal]')); return; }
    if (act === 'cal-new' || act === 'cal-edit') {
      const root = a.closest('[data-qcal]'); const form = root && $('[data-cal-form]', root); if (!form) return;
      const isEdit = act === 'cal-edit';
      const rawEv = isEdit ? parseJson(a.dataset.ev, null) : null;
      const ev = isPlain(rawEv) ? rawEv : {};
      const ft = $('[data-cal-ftitle]', form); if (ft) ft.textContent = isEdit ? 'Edit event' : 'New event';
      $$('[data-calf]', form).forEach(el => {
        const k = el.dataset.calf;
        if (k === 'remind') el.checked = isEdit && hasOwn(ev, 'remind') ? !!ev.remind : false;
        else if (k === 'with') el.value = (isEdit && hasOwn(ev, 'with') && Array.isArray(ev.with)) ? JSON.stringify(ev.with.map(String).filter(Boolean)) : '';
        else if (k === 'kind') el.value = (isEdit && hasOwn(ev, 'kind') && ev.kind != null) ? String(ev.kind) : '';
        else if (!isEdit && k === 'date') el.value = form.dataset.calToday || (root && root.dataset.calToday) || '';
        else el.value = (isEdit && hasOwn(ev, k) && ev[k] != null) ? String(ev[k]) : '';
      });
      setHidden(form, false);
      return;
    }
    if (act === 'cal-cancel') { const form = a.closest('[data-cal-form]'); if (form) setHidden(form, true); return; }
    if (act === 'cal-save') {
      const form = a.closest('[data-cal-form]'); if (!form || !interactive) return;
      const getEl = k => findByData('[data-calf]', 'calf', k, form);
      const val = k => { const el = getEl(k); return el ? String(el.value || '').trim() : ''; };
      const id = val('id'), title = val('title');
      if (!title) { toast('Enter an event title.'); return; }
      const date = val('date');
      const dayRaw = val('day');
      const dayNum = dayRaw ? finiteNum(dayRaw) : null;
      if (!date && !(dayNum != null && dayNum >= 1)) { toast('Enter a date or day number.'); return; }
      const remEl = getEl('remind');
      const cMsg = {
        op: id ? 'update' : 'create', id: id || undefined, title,
        date, day: dayNum != null ? dayNum : undefined,
        time: val('time'), where: val('where'), details: val('details'),
        remind: !!(remEl && remEl.checked),
      };
      const kind = val('kind');
      if (kind) cMsg.kind = kind;
      const withRaw = val('with');
      if (withRaw) {
        const parsed = parseJson(withRaw, null);
        const wArr = Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : withRaw.split(',').map(s => s.trim()).filter(Boolean);
        if (wArr.length) cMsg.with = wArr;
      }
      post('calendar', cMsg);
      setHidden(form, true);
      toast(id ? 'Event updated' : 'Event saved');
      return;
    }
    if (act === 'cal-del') { if (interactive && a.dataset.id) { post('calendar', { op: 'delete', id: a.dataset.id }); toast('Event deleted'); } return; }
    if (act === 'cal-step') {
      const pane = a.closest('[data-cal-month]'); if (!pane) return;
      const meta = parseJson(pane.dataset.calMonth, null); if (!meta) return;
      const dir = Number(a.dataset.dir) < 0 ? -1 : 1;
      const yNum = finiteNum(meta.y);
      let m = (Number(meta.m) || 0) + dir, y = yNum != null ? Math.trunc(yNum) : 2026;
      if (m < 0) { m = 11; y -= 1; } else if (m > 11) { m = 0; y += 1; }
      meta.y = y; meta.m = m;
      pane.dataset.calMonth = JSON.stringify(meta);
      paintCalMonth(pane, meta);
      return;
    }
    if (act === 'cal-day') {
      const pane = a.closest('[data-cal-month]'); if (!pane) return;
      $$('.qcal-cell', pane).forEach(c => c.classList.toggle('is-sel', c === a));
      paintCalDay(pane, a.dataset.date || '');
      return;
    }
    // ---- Weather
    if (act === 'wx-unit') {
      if (!interactive) return;
      const unit = a.dataset.unit === 'F' ? 'F' : 'C';
      const root = a.closest('[data-wx-root]');
      if (root) $$('[data-act="wx-unit"]', root).forEach(b => { const on = b.dataset.unit === unit; b.classList.toggle('is-on', on); setPressed(b, on); });
      post('weather', { op: 'setUnit', unit, refresh: false });
      return;
    }
    // ---- Camera
    if (act === 'cam-flip') {
      const cam = a.closest('[data-cam-root]'); if (!cam) return;
      const next = cam.dataset.facing === 'front' ? 'rear' : 'front';
      cam.dataset.facing = next;
      const lbl = $('[data-cam-facing-lbl]', cam); if (lbl) lbl.textContent = next === 'front' ? 'Front' : 'Rear';
      return;
    }
    if (act === 'cam-mode') {
      const cam = a.closest('[data-cam-root]'); if (!cam) return;
      const mode = a.dataset.mode || 'photo';
      cam.dataset.mode = mode;
      $$('[data-act="cam-mode"]', cam).forEach(b => { const on = b === a; b.classList.toggle('is-on', on); setPressed(b, on); });
      if (mode === 'selfie') {
        cam.dataset.facing = 'front';
        const lbl = $('[data-cam-facing-lbl]', cam); if (lbl) lbl.textContent = 'Front';
      }
      return;
    }
    if (act === 'snap') {
      if (!interactive || a.classList.contains('is-busy')) return;
      const cam = a.closest('[data-cam-root]');
      const mode = (cam && cam.dataset.mode) || 'photo';
      const facing = (cam && cam.dataset.facing) || 'rear';
      setBusy(a, 'snap', 'snap');
      const f = mk('div', 'qc-flash'); ($('.qt-phone-shell') || document.body).appendChild(f); schedule(() => f.remove(), 600);
      const h = (cam && $('[data-camhint]', cam)) || $('[data-camhint]');
      toast('📷 Developing…');
      post('snap', { op: 'snap', id: 'snap', busyId: 'snap', hint: h ? h.value.trim() : '', mode, facing, stayOnCamera: true });
      return;
    }
    if (act === 'cam-send') {
      if (!lastShot) return;
      openShare({ kind: 'photo', id: lastShot.id || lastShot.key || '', refId: lastShot.assetId || lastShot.id || '', title: lastShot.caption || 'Photo', snippet: lastShot.caption || '', img: lastShot.id || lastShot.key || '', source: 'Camera' }, 'Camera');
      return;
    }
    if (act === 'cam-retake') {
      const cam = a.closest('[data-cam-root]');
      const pv = cam && $('[data-cam-preview]', cam);
      if (pv) { clearImgSrc($('[data-cam-pimg]', pv)); setHidden(pv, true); }
      const shotId = lastShot && lastShot.id;
      if (interactive && shotId) post('photo', { op: 'delete', id: shotId, refresh: false });
      if (cam && prevCamSnap) {
        restoreCamEl($('.qc-thumb', cam), prevCamSnap.thumb);
        restoreCamEl($('[data-cam-view]', cam), prevCamSnap.view);
        const cntEl = $('.qc-photos small', cam);
        if (cntEl && prevCamSnap.countText != null) cntEl.textContent = prevCamSnap.countText;
        camDirty = !!prevCamSnap.prevDirty;
        prevCamSnap = null;
      }
      lastShot = null;
      return;
    }
    if (act === 'cam-done') {
      const cam = a.closest('[data-cam-root]');
      const pv = cam && $('[data-cam-preview]', cam);
      if (pv) setHidden(pv, true);
      prevCamSnap = null;
      toast('Saved to Photos');
      if (interactive && camDirty) { camDirty = false; post('camera', { op: 'refresh' }); }
      return;
    }
    if (act === 'refreshfeed') {
      if (!interactive || a.classList.contains('is-busy')) return;
      const rid = a.dataset.app || a.dataset.kind || '';
      const bid = 'refresh:' + rid;
      setBusy(a, 'refreshfeed', bid);
      toast(a.dataset.kind === 'forum' ? 'Loading new threads…' : 'Refreshing…');
      post('refreshfeed', { app: a.dataset.app, kind: a.dataset.kind, id: rid, busyId: bid });
      return;
    }
    if (act === 'openchat') { if (!interactive) return; post('openchat', { target: a.dataset.ckey }); return; }
    if (act === 'newchat') { if (!interactive) return; post('newchat', { cid: a.dataset.cid }); return; }
    if (act === 'send') { sendText(); return; }
    if (act === 'block') {
      const on = a.classList.toggle('is-on');
      setPressed(a, on);
      clearEl(a);
      a.appendChild(mk('span', '', on ? '✅' : '🚫'));
      a.appendChild(mk('small', '', on ? 'Unblock' : 'Block'));
      $$('.qt-li[data-cid]').forEach(li => { if (li.dataset.cid === a.dataset.cid) li.classList.toggle('is-blocked', on); });
      if (interactive && a.dataset.cid) post('contact', { op: 'block', cid: a.dataset.cid, on });
      return;
    }
    if (act === 'dial') {
      if (a.classList.contains('is-busy')) return;
      const cid = a.dataset.cid || '';
      const hasCid = !!(interactive && cid);
      const bid = hasCid ? ('call:' + cid) : '';
      call.open(a.dataset.name, a.dataset.ava, '', 'dial', null, { cid, number: a.dataset.number || '', busyId: bid, timeoutMs: hasCid ? 30000 : 3000 });
      if (hasCid) { setBusy(a, 'call', bid); post('call', withBurner({ cid, busyId: bid }, 'phone', a)); }
      return;
    }
    if (act === 'opencall') { const c = a.closest('.qt-call'); call.open(c.dataset.name, c.dataset.ava, c.dataset.transcript, 'ring', c); return; }
    if (act === 'answer') { call.answer(); return; }
    if (act === 'decline') { call.end('Call declined'); return; }
    if (act === 'hangup') {
      call.cancelRemote();
      call.end();
      return;
    }
    // ---- Clue / Evidence Case Folder
    if (act === 'clue-add') {
      if (!interactive || (isSnooping() && !isSnoopSession()) || a.classList.contains('is-busy')) return;
      const form = a.closest('[data-clue-form]'); if (!form) return;
      const getF = k => { const el = findByData('[data-clf]', 'clf', k, form); return el ? String(el.value || '').trim() : ''; };
      const title = getF('title');
      if (!title) { setExtraErr('clue', 'Enter a clue title.'); return; }
      const imgVal = getF('img');
      const msg = {
        op: 'add', title, snippet: getF('snippet'), note: getF('note'),
        source: getF('source'), url: safeUrl(getF('url')), arcId: getF('arcId'),
        img: imgVal,
        tags: getF('tags').split(',').map(s => s.trim()).filter(Boolean),
        refresh: !!(imgVal && !isDirectImgUrl(imgVal)),
      };
      if (isSnoopSession()) {
        const chk = $('[data-clue-confirm]', form);
        if (!chk || !chk.checked) { setExtraErr('clue', 'Confirm saving to the viewer’s case folder.'); return; }
        msg.confirmed = true;
      }
      setExtraErr('clue', '');
      setBusy(a, 'clue', 'add');
      post('clue', msg);
      return;
    }
    if (act === 'clue-save-note' || act === 'clue-tag-add' || act === 'clue-tag-del' || act === 'clue-link-arc' || act === 'clue-unlink-arc' || act === 'clue-toggle-solved' || act === 'clue-remove') {
      if (!interactive || isSnooping() || a.classList.contains('is-busy')) return;
      const id = a.dataset.id || ''; if (!id) return;
      const card = a.closest('[data-clue-id]');
      let msg = null;
      if (act === 'clue-save-note') {
        const el = card && $('[data-clue-note]', card);
        msg = { op: 'updateNote', id, note: el ? String(el.value || '') : '', refresh: false };
      } else if (act === 'clue-tag-add') {
        const el = card && $('[data-clue-tag-in]', card);
        const tag = el ? String(el.value || '').trim() : '';
        if (!tag) return;
        el.value = '';
        msg = { op: 'tag', id, tag, on: true, refresh: false };
      } else if (act === 'clue-tag-del') {
        const tag = a.dataset.tag || ''; if (!tag) return;
        msg = { op: 'tag', id, tag, on: false, refresh: false };
      } else if (act === 'clue-link-arc') {
        const sel = card && $('[data-clue-arc-sel]', card);
        const selOpt = sel && $$('option', sel).find(o => o.selected);
        if (selOpt && selOpt.disabled) return;
        const arcId = sel ? String(sel.value || '').trim() : '';
        msg = arcId ? { op: 'linkArc', id, arcId, refresh: false } : { op: 'unlinkArc', id, refresh: false };
      } else if (act === 'clue-unlink-arc') {
        msg = { op: 'unlinkArc', id, refresh: false };
      } else if (act === 'clue-toggle-solved') {
        msg = { op: 'toggleSolved', id, on: a.dataset.solved !== '1', refresh: false };
      } else if (act === 'clue-remove') {
        msg = { op: 'remove', id, refresh: false };
      }
      if (!msg) return;
      setBusy(a, 'clue', act + ':' + id);
      post('clue', msg);
      return;
    }
    // ---- Opt-in apps: shared AI fill (never clock)
    if (act === 'extra-ai-fill') {
      const appId = a.dataset.app || '';
      if (!interactive || isSnooping() || a.classList.contains('is-busy')) return;
      if (appId !== 'wallet' && appId !== 'maps' && appId !== 'voicememos' && appId !== 'music') return;
      setExtraErr(appId, '');
      setBusy(a, appId, 'aiFill');
      toast('Filling…');
      post(appId, { op: 'aiFill', manual: true, busyId: 'aiFill' });
      return;
    }
    // ---- Wallet
    if (act.startsWith('wl-')) {
      if (!interactive || isSnooping() || a.classList.contains('is-busy')) return;
      const valIn = (root, k) => { const el = root && findByData('[data-wlf]', 'wlf', k, root); return el ? String(el.value || '').trim() : ''; };
      let msg = null;
      if (act === 'wl-currency') {
        const f = a.closest('[data-wl-cur]'); const currency = valIn(f, 'currency');
        if (!currency) { setExtraErr('wallet', 'Enter a currency.'); return; }
        msg = { op: 'setCurrency', currency };
      } else if (act === 'wl-transfer') {
        const f = a.closest('[data-wl-transfer]');
        const to = valIn(f, 'to'), amount = finiteNum(valIn(f, 'amount'));
        if (!to || amount == null || amount <= 0) { setExtraErr('wallet', 'Choose a recipient and positive amount.'); return; }
        msg = { op: 'transfer', to, amount, note: valIn(f, 'note'), accountId: valIn(f, 'accountId') };
      } else if (act === 'wl-add-tx') {
        const f = a.closest('[data-wl-tx]');
        const amount = finiteNum(valIn(f, 'amount'));
        if (amount == null || amount <= 0) { setExtraErr('wallet', 'Enter a positive amount.'); return; }
        const rcEl = f && findByData('[data-wlf]', 'wlf', 'receipt', f);
        msg = { op: 'addTx', amount, direction: valIn(f, 'direction') === 'in' ? 'in' : 'out', title: valIn(f, 'title'), note: valIn(f, 'note'), accountId: valIn(f, 'accountId'), receipt: !!(rcEl && rcEl.checked) };
      } else if (act === 'wl-adjust') {
        const f = a.closest('[data-wl-adj]');
        const balance = finiteNum(valIn(f, 'balance'));
        if (balance == null) { setExtraErr('wallet', 'Enter a valid balance.'); return; }
        msg = { op: 'adjustBalance', balance, accountId: valIn(f, 'accountId') };
      } else if (act === 'wl-add-pass') {
        const f = a.closest('[data-wl-pass]'); const title = valIn(f, 'title');
        if (!title) { setExtraErr('wallet', 'Enter a pass title.'); return; }
        msg = { op: 'addPass', title, kind: valIn(f, 'kind') || 'pass', issuer: valIn(f, 'issuer'), code: valIn(f, 'code'), detail: valIn(f, 'detail'), expires: valIn(f, 'expires'), emoji: valIn(f, 'emoji') };
      } else if (act === 'wl-del-pass' && a.dataset.id) {
        msg = { op: 'removePass', id: a.dataset.id };
      } else if (act === 'wl-add-item') {
        const f = a.closest('[data-wl-add-item]'); const name = valIn(f, 'name');
        if (!name) { setExtraErr('wallet', 'Enter an item name.'); return; }
        msg = { op: 'addItem', name, n: Math.max(1, Math.floor(finiteNum(valIn(f, 'n')) || 1)), emoji: valIn(f, 'emoji'), note: valIn(f, 'note') };
      } else if (act === 'wl-use-item' || act === 'wl-edit-item' || act === 'wl-del-item') {
        const itemId = String(a.dataset.id || '').trim();
        let ref = itemId ? { id: itemId } : null;
        if (!ref) {
          const row = a.closest ? (a.closest('[data-wl-item]') || a.closest('.qwl-inv')) : null;
          const rawIdx = (a.dataset.index !== undefined && a.dataset.index !== '')
            ? a.dataset.index
            : (row && row.dataset && row.dataset.index !== undefined ? row.dataset.index : '');
          const idx = finiteNum(rawIdx);
          if (idx != null && Number.isInteger(idx) && idx >= 0) ref = { index: idx };
        }
        if (ref) {
          if (act === 'wl-use-item') {
            msg = Object.assign({ op: 'useItem', n: 1 }, ref);
          } else if (act === 'wl-edit-item') {
            const f = a.closest('[data-wl-item-edit]'); const name = valIn(f, 'name');
            if (!name) { setExtraErr('wallet', 'Enter an item name.'); return; }
            const rawN = valIn(f, 'n');
            const nVal = finiteNum(rawN);
            if (rawN !== '' && (nVal == null || Math.floor(nVal) < 1)) {
              setExtraErr('wallet', 'Quantity must be at least 1.');
              return;
            }
            msg = Object.assign({ op: 'updateItem', name, note: valIn(f, 'note'), n: nVal != null ? Math.max(1, Math.floor(nVal)) : 1 }, ref);
          } else {
            msg = Object.assign({ op: 'removeItem' }, ref);
          }
        }
      }
      if (!msg) return;
      setExtraErr('wallet', '');
      setBusy(a, 'wallet', msg.op);
      post('wallet', msg);
      return;
    }
    // ---- Maps (personal pins/places only; shared pins are author-only in Studio)
    if (act.startsWith('mp-')) {
      const scr = a.closest('.qt-screen') || document;
      const valIn = (root, k) => { const el = root && findByData('[data-mpf]', 'mpf', k, root); return el ? String(el.value || '').trim() : ''; };
      const setIn = (root, k, v) => { const el = root && findByData('[data-mpf]', 'mpf', k, root); if (el) el.value = v; };
      if (act === 'mp-pin-pick') {
        $$('.qmp-pin', scr).forEach(p => p.classList.toggle('is-sel', p.dataset.id === a.dataset.id));
        const info = $('[data-mp-pin-info]', scr);
        if (info) {
          const ro = a.dataset.readonly === '1';
          info.textContent = [a.dataset.label || 'Pin', ro ? '(World pin)' : '', a.dataset.note || ''].filter(Boolean).join(' · ');
          setHidden(info, false);
        }
        if (a.dataset.readonly !== '1' && interactive && !isSnooping()) {
          const pf = $('[data-mp-pin-form]', scr);
          if (pf) {
            setIn(pf, 'id', a.dataset.id || '');
            setIn(pf, 'label', a.dataset.label || '');
            setIn(pf, 'x', a.dataset.x || '50');
            setIn(pf, 'y', a.dataset.y || '50');
            setIn(pf, 'kind', a.dataset.kind || 'pin');
            setIn(pf, 'note', a.dataset.note || '');
            const fold = $('[data-mp-pin-fold]', scr); if (fold) fold.open = true;
          }
        }
        return;
      }
      if (act === 'mp-pin-clear') {
        const pf = $('[data-mp-pin-form]', scr);
        if (pf) { setIn(pf, 'id', ''); setIn(pf, 'label', ''); setIn(pf, 'x', '50'); setIn(pf, 'y', '50'); setIn(pf, 'kind', 'pin'); setIn(pf, 'note', ''); }
        return;
      }
      if (!interactive || isSnooping() || a.classList.contains('is-busy')) return;
      let msg = null;
      if (act === 'mp-pin-save') {
        const pf = a.closest('[data-mp-pin-form]'); const label = valIn(pf, 'label');
        if (!label) { setExtraErr('maps', 'Enter a pin label.'); return; }
        const id = valIn(pf, 'id');
        const x = Math.max(0, Math.min(100, finiteNum(valIn(pf, 'x')) ?? 50));
        const y = Math.max(0, Math.min(100, finiteNum(valIn(pf, 'y')) ?? 50));
        msg = id
          ? { op: 'updatePin', id, label, x, y, kind: valIn(pf, 'kind') || 'pin', note: valIn(pf, 'note') }
          : { op: 'addPin', label, x, y, kind: valIn(pf, 'kind') || 'pin', note: valIn(pf, 'note') };
      } else if (act === 'mp-pin-del' && a.dataset.id) {
        msg = { op: 'removePin', id: a.dataset.id };
      } else if (act === 'mp-place-save') {
        const f = a.closest('[data-mp-place-form]'); const label = valIn(f, 'label');
        if (!label) { setExtraErr('maps', 'Enter a place name.'); return; }
        const favEl = f && findByData('[data-mpf]', 'mpf', 'favorite', f);
        msg = { op: 'savePlace', label, area: valIn(f, 'area'), kind: valIn(f, 'kind'), desc: valIn(f, 'desc'), favorite: !!(favEl && favEl.checked) };
      } else if (act === 'mp-place-del' && a.dataset.id) {
        msg = { op: 'removePlace', id: a.dataset.id };
      } else if (act === 'mp-set-img') {
        const f = a.closest('[data-mp-img-form]');
        msg = { op: 'setMapImage', img: valIn(f, 'img') };
      } else if (act === 'mp-sharing-save') {
        const f = a.closest('[data-mp-sharing]');
        const shareMode = valIn(f, 'shareMode') || 'off';
        const shareLocationWith = f ? $$('[data-mp-share-with]', f).filter(c => c.checked).map(c => String(c.value || '')).filter(Boolean) : [];
        msg = { op: 'setSharing', shareMode, shareLocationWith };
      } else if (act === 'mp-checkin') {
        const f = a.closest('[data-mp-checkin]'); const place = valIn(f, 'place');
        if (!place) { setExtraErr('maps', 'Enter a place to check in.'); return; }
        const uaEl = f && findByData('[data-mpf]', 'mpf', 'updateArea', f);
        const tgt = valIn(f, 'target');
        msg = { op: 'checkIn', place, updateArea: !!(uaEl && uaEl.checked) };
        if (tgt.startsWith('group:')) { msg.target = 'group'; msg.group = tgt.slice(6); }
        else if (tgt.startsWith('dm:')) { msg.to = tgt.slice(3); }
      }
      if (!msg) return;
      setExtraErr('maps', '');
      setBusy(a, 'maps', msg.op);
      post('maps', msg);
      return;
    }
    // ---- Voice Memos
    if (act === 'vm-play') { const card = a.closest('[data-vm-card]'); if (card) toggleMemo(card); return; }
    if (act === 'vm-unlock') {
      const card = a.closest('[data-vm-card]'); if (!card) return;
      if (a.classList.contains('is-busy')) return;
      const inp = $('[data-vm-pin]', card);
      const pin = inp ? String(inp.value || '').trim() : '';
      if (inp) inp.value = '';
      if (!interactive || (isSnooping() && !isSnoopSession())) return;
      const id = a.dataset.id || card.dataset.vmCard || ''; if (!id) return;
      findAllByData('[data-vm-card]', 'vmCard', id).forEach(c => { const er = $('[data-vm-err]', c); if (er) er.textContent = ''; });
      lastVmMemoId = id;
      if (isSnoopSession()) {
        setBusy(a, 'snoop', 'unlockMemo:' + id);
        post('snoop', { op: 'unlockMemo', id, code: pin });
        return;
      }
      setBusy(a, 'voicememos', 'unlock:' + id);
      post('voicememos', { op: 'unlock', id, pin });
      return;
    }
    if (act === 'vm-edit-toggle') {
      const card = a.closest('[data-vm-card]');
      const f = card && $('[data-vm-edit-form]', card);
      if (f) setHidden(f, !f.hidden);
      return;
    }
    if (act === 'vm-create' || act === 'vm-update' || act === 'vm-delete-memo' || act === 'vm-lock' || act === 'vm-share') {
      const card = a.closest('[data-vm-card]');
      if (act === 'vm-lock') {
        const inp = card && $('[data-vm-setpin]', card);
        const pin = inp ? String(inp.value || '').trim() : '';
        if (inp) inp.value = '';
        if (!interactive || isSnooping() || a.classList.contains('is-busy') || !a.dataset.id) return;
        if (pin.length > 32) { setExtraErr('voicememos', 'PIN must be 32 characters or fewer.'); return; }
        const msg = { op: 'lock', id: a.dataset.id };
        if (pin) msg.pin = pin;
        setBusy(a, 'voicememos', 'lock:' + a.dataset.id);
        post('voicememos', msg);
        return;
      }
      if (!interactive || isSnooping() || a.classList.contains('is-busy')) return;
      const valIn = (root, k) => { const el = root && findByData('[data-vmf]', 'vmf', k, root); return el ? String(el.value || '').trim() : ''; };
      let msg = null;
      if (act === 'vm-create') {
        const f = a.closest('[data-vm-create]');
        const title = valIn(f, 'title'), transcript = valIn(f, 'transcript');
        const pEl = f && findByData('[data-vmf]', 'vmf', 'pin', f);
        const pin = pEl ? String(pEl.value || '').trim() : '';
        if (pEl) pEl.value = '';
        if (pin.length > 32) { setExtraErr('voicememos', 'PIN must be 32 characters or fewer.'); return; }
        if (!title && !transcript) { setExtraErr('voicememos', 'Enter a title or transcript.'); return; }
        const foundEl = f && findByData('[data-vmf]', 'vmf', 'found', f);
        const dur = finiteNum(valIn(f, 'durationSec'));
        msg = {
          op: 'create', title: title || 'Voice memo', transcript,
          tags: valIn(f, 'tags').split(',').map(s => s.trim()).filter(Boolean),
          found: !!(foundEl && foundEl.checked),
        };
        if (dur != null && dur > 0) msg.durationSec = Math.round(dur);
        if (pin) { msg.locked = true; msg.pin = pin; }
      } else if (act === 'vm-update' && a.dataset.id) {
        const f = a.closest('[data-vm-edit-form]');
        const dur = finiteNum(valIn(f, 'durationSec'));
        msg = {
          op: 'update', id: a.dataset.id, title: valIn(f, 'title'), transcript: valIn(f, 'transcript'),
          tags: valIn(f, 'tags').split(',').map(s => s.trim()).filter(Boolean),
        };
        if (dur != null && dur > 0) msg.durationSec = Math.round(dur);
      } else if (act === 'vm-delete-memo' && a.dataset.id) {
        msg = { op: 'delete', id: a.dataset.id };
      } else if (act === 'vm-share' && a.dataset.id) {
        const sel = card && $('[data-vm-share-to]', card);
        const tgt = sel ? String(sel.value || '') : '';
        if (!tgt) { setExtraErr('voicememos', 'Choose a chat to share to.'); return; }
        msg = { op: 'shareAsVoice', id: a.dataset.id };
        if (tgt.startsWith('group:')) { msg.target = 'group'; msg.group = tgt.slice(6); }
        else if (tgt.startsWith('dm:')) { msg.to = tgt.slice(3); }
      }
      if (!msg) return;
      setExtraErr('voicememos', '');
      setBusy(a, 'voicememos', msg.op);
      post('voicememos', msg);
      return;
    }
    // ---- Music (stations are read-only; no shared mutations from iframe)
    if (act.startsWith('mu-')) {
      if (!interactive || a.classList.contains('is-busy')) return;
      if (act === 'mu-play' || act === 'mu-pause' || act === 'mu-stop' || act === 'mu-prev' || act === 'mu-next') {
        const op = act.slice(3);
        const msg = { op, refresh: false };
        if (op === 'play') {
          if (a.dataset.id) msg.id = a.dataset.id;
          if (a.dataset.kind) msg.kind = a.dataset.kind;
        }
        if (isSnooping() && !isSnoopLeaveTrace()) {
          if (op === 'play' && a.dataset.title) {
            prevMusicNp = readDomNowPlaying(); hasPrevMusicNp = true;
            pendingMusicNp = { id: a.dataset.id || '', kind: a.dataset.kind || 'track', title: a.dataset.title, artist: a.dataset.artist || '', album: a.dataset.album || '', playing: true };
            paintNowPlaying(pendingMusicNp);
          } else if (op === 'pause') {
            const base = readDomNowPlaying();
            if (base && (base.title || base.artist)) {
              prevMusicNp = base; hasPrevMusicNp = true;
              pendingMusicNp = Object.assign({}, base, { playing: false });
              paintNowPlaying(pendingMusicNp);
            }
          } else if (op === 'stop') {
            prevMusicNp = readDomNowPlaying(); hasPrevMusicNp = true;
            pendingMusicNp = null;
            paintNowPlaying(null);
          }
        }
        setExtraErr('music', '');
        setBusy(a, 'music', op);
        post('music', msg);
        return;
      }
      if (isSnooping()) return;
      const valIn = (root, k) => { const el = root && findByData('[data-muf]', 'muf', k, root); return el ? String(el.value || '').trim() : ''; };
      let msg = null;
      if (act === 'mu-add-track') {
        const f = a.closest('[data-mu-track-form]'); const title = valIn(f, 'title');
        if (!title) { setExtraErr('music', 'Enter a track title.'); return; }
        msg = { op: 'addTrack', title, artist: valIn(f, 'artist'), album: valIn(f, 'album'), genre: valIn(f, 'genre') };
        const pid = valIn(f, 'playlistId'); if (pid) msg.playlistId = pid;
      } else if (act === 'mu-del-track' && a.dataset.id) {
        msg = { op: 'removeTrack', id: a.dataset.id };
      } else if (act === 'mu-like' && a.dataset.id) {
        msg = { op: 'likeTrack', id: a.dataset.id, on: a.dataset.liked !== '1' };
      } else if (act === 'mu-add-pl') {
        const f = a.closest('[data-mu-pl-form]'); const name = valIn(f, 'name');
        if (!name) { setExtraErr('music', 'Enter a playlist name.'); return; }
        msg = { op: 'addPlaylist', name, desc: valIn(f, 'desc') };
      } else if (act === 'mu-del-pl' && a.dataset.id) {
        msg = { op: 'removePlaylist', id: a.dataset.id };
      } else if (act === 'mu-add-ep') {
        const f = a.closest('[data-mu-ep-form]'); const title = valIn(f, 'title');
        if (!title) { setExtraErr('music', 'Enter an episode title.'); return; }
        msg = { op: 'addEpisode', show: valIn(f, 'show'), title, host: valIn(f, 'host'), summary: valIn(f, 'summary'), transcript: valIn(f, 'transcript') };
      } else if (act === 'mu-del-ep' && a.dataset.id) {
        msg = { op: 'removeEpisode', id: a.dataset.id };
      }
      if (!msg) return;
      setExtraErr('music', '');
      setBusy(a, 'music', msg.op);
      post('music', msg);
      return;
    }
    // ---- Clock (pure 0-token)
    if (act.startsWith('ck-')) {
      const scr = a.closest('.qt-screen') || document;
      const valIn = (root, k) => { const el = root && findByData('[data-ckf]', 'ckf', k, root); return el ? String(el.value || '').trim() : ''; };
      const setIn = (root, k, v) => { const el = root && findByData('[data-ckf]', 'ckf', k, root); if (el) el.value = v; };
      if (act === 'ck-alarm-edit') {
        const f = $('[data-ck-alarm-form]', scr); if (!f) return;
        setIn(f, 'id', a.dataset.id || '');
        setIn(f, 'time', a.dataset.time || '07:00');
        setIn(f, 'label', a.dataset.label || '');
        const ds = new Set(String(a.dataset.days || '').split(',').filter(Boolean));
        $$('[data-ck-day]', f).forEach(c => { c.checked = ds.has(c.value); });
        const rep = findByData('[data-ckf]', 'ckf', 'repeat', f);
        if (rep) rep.checked = a.dataset.repeat === '1';
        const fold = $('[data-ck-alarm-fold]', scr); if (fold) fold.open = true;
        return;
      }
      if (act === 'ck-alarm-clear') {
        const f = $('[data-ck-alarm-form]', scr); if (!f) return;
        setIn(f, 'id', ''); setIn(f, 'time', '07:00'); setIn(f, 'label', '');
        $$('[data-ck-day]', f).forEach(c => { c.checked = false; });
        const rep = findByData('[data-ckf]', 'ckf', 'repeat', f); if (rep) rep.checked = false;
        return;
      }
      if (!interactive || isSnooping() || a.classList.contains('is-busy')) return;
      let msg = null;
      if (act === 'ck-alarm-save') {
        const f = a.closest('[data-ck-alarm-form]');
        const time = valIn(f, 'time');
        if (!time) { setExtraErr('clock', 'Enter an alarm time.'); return; }
        const id = valIn(f, 'id');
        const days = f ? $$('[data-ck-day]', f).filter(c => c.checked).map(c => String(c.value || '')) : [];
        const rep = f && findByData('[data-ckf]', 'ckf', 'repeat', f);
        const repeat = !!(rep && rep.checked) || days.length > 0;
        msg = id
          ? { op: 'updateAlarm', id, time, label: valIn(f, 'label'), days, repeat }
          : { op: 'addAlarm', time, label: valIn(f, 'label'), days, repeat };
      } else if (act === 'ck-alarm-toggle' && a.dataset.id) {
        msg = { op: 'toggleAlarm', id: a.dataset.id, on: a.dataset.on !== '1' };
      } else if (act === 'ck-alarm-snooze' && a.dataset.id) {
        msg = { op: 'snoozeAlarm', id: a.dataset.id, minutes: Math.max(1, Math.round(finiteNum(a.dataset.minutes) || 10)) };
      } else if (act === 'ck-alarm-del' && a.dataset.id) {
        msg = { op: 'deleteAlarm', id: a.dataset.id };
      } else if (act === 'ck-zone-add') {
        const f = a.closest('[data-ck-zone-form]'); const label = valIn(f, 'label');
        if (!label) { setExtraErr('clock', 'Enter a zone label.'); return; }
        msg = { op: 'addZone', label, offsetMin: Math.round(finiteNum(valIn(f, 'offsetMin')) ?? 0) };
      } else if (act === 'ck-zone-del' && a.dataset.id) {
        msg = { op: 'removeZone', id: a.dataset.id };
      } else if (act === 'ck-cd-add') {
        const f = a.closest('[data-ck-cd-form]'); const label = valIn(f, 'label');
        const targetDate = valIn(f, 'targetDate'), targetTime = valIn(f, 'targetTime');
        const rawTd = valIn(f, 'targetDay');
        const td = finiteNum(rawTd);
        if (rawTd !== '' && (td == null || td < 1)) { setExtraErr('clock', 'Target day must be 1 or greater.'); return; }
        const hasTd = td != null && td >= 1;
        if (!label || (!targetDate && !hasTd && !targetTime)) { setExtraErr('clock', 'Enter a label and target date, day, or time.'); return; }
        msg = { op: 'addCountdown', label, targetDate, targetTime };
        if (hasTd) msg.targetDay = Math.round(td);
      } else if (act === 'ck-cd-del' && a.dataset.id) {
        msg = { op: 'removeCountdown', id: a.dataset.id };
      }
      if (!msg) return;
      setExtraErr('clock', '');
      setBusy(a, 'clock', msg.op);
      post('clock', msg);
      return;
    }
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
      clearEl(box);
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
      clearEl(grid);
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
      const fBox = mk('div', 'qt-folder-box');
      const inp = mk('input', 'qt-folder-name'); inp.maxLength = 24;
      if (typeof inp.setAttribute === 'function') { inp.setAttribute('maxlength', '24'); inp.setAttribute('aria-label', 'Folder name'); }
      const fGrid = mk('div', 'qt-grid qt-folder-grid');
      fBox.appendChild(inp); fBox.appendChild(fGrid);
      if (interactive) fBox.appendChild(mk('small', 'qt-folder-tip', 'Drag an app out to remove it'));
      p.appendChild(fBox);
      inp.value = f.name; inp.readOnly = !interactive;
      f.apps.forEach(id => { if (tiles[id]) $('.qt-folder-grid', p).appendChild(tiles[id].cloneNode(true)); });
      p.addEventListener('click', e => { if (e.target === p) closeFolder(); });
      inp.addEventListener('change', () => { f.name = inp.value.trim().slice(0, 24) || 'Folder'; render(); save(); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
      homeScr.appendChild(p); if (rename && interactive) schedule(() => { inp.focus(); inp.select(); }, 30);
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
      const clearHover = () => { cancelTimer(drag.holdT); if (drag.target) drag.target.classList.remove('is-hover', 'is-merge'); drag.target = null; drag.merge = false; };
      const begin = (p, e) => {
        cancelTimer(pressT); pend = null;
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
          drag.inFolder = false; drag.el = findByData('[data-hid]', 'hid', 'a:' + id, grid); if (drag.el) drag.el.classList.add('is-dragging'); } }
        let t = under && under.closest('.qt-app[data-hid]'); if (t && (t === drag.el || t.classList.contains('qt-drag-ghost') || !homeScr.contains(t))) t = null;
        if (t !== drag.target) {
          clearHover(); drag.target = t;
          if (t && !drag.hid.startsWith('f:') && !(drag.inFolder && t.closest('.qt-folder-pop'))) { t.classList.add('is-hover'); drag.holdT = schedule(() => { if (drag && drag.target === t) { drag.merge = true; t.classList.add('is-merge'); buzz(); } }, HOLD); }
        }
        drag.over = !!(under && (grid.contains(under) || under === grid));
      };
      const finish = ok => {
        const d = drag; drag = null; if (!d) return; cancelTimer(d.holdT); d.ghost.remove(); if (d.el) d.el.classList.remove('is-dragging'); if (d.target) d.target.classList.remove('is-hover', 'is-merge'); justDragged = true; schedule(() => { justDragged = false; }, 60);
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
        if (e.pointerType !== 'mouse') { cancelTimer(pressT); pressT = schedule(() => { if (pend) begin(pend, e); }, 380); }
      });
      document.addEventListener('pointermove', e => {
        if (drag) { e.preventDefault(); move(e); return; }
        if (!pend) return; const dist = Math.hypot(e.clientX - pend.x, e.clientY - pend.y);
        if (pend.type === 'mouse' ? dist > 6 : dist > 12 && !drag) { if (pend.type === 'mouse') begin(pend, e); else { cancelTimer(pressT); pend = null; } }
      }, { passive: false });
      document.addEventListener('pointerup', () => { cancelTimer(pressT); pend = null; if (drag) finish(true); });
      document.addEventListener('pointercancel', () => { cancelTimer(pressT); pend = null; if (drag) finish(false); });
      window.addEventListener('blur', () => { cancelTimer(pressT); pend = null; if (drag) finish(false); });
    }
  }

  // ---- app tabs & NC tabs
  document.addEventListener('click', e => {
    const nt = e.target.closest('[data-nc-tab]'); if (nt) { setNcTab(nt.closest('.qt-nc'), nt.dataset.ncTab); return; }
    const t = e.target.closest('[data-tab]'); if (!t) return; const bar = t.parentNode; $$('[data-tab]', bar).forEach(x => x.classList.toggle('is-on', x === t));
    const scr = t.closest('.qt-screen') || t.closest('.qt-nc');
    if (scr) {
      $$('[data-pane]', scr).forEach(p => {
        const on = p.dataset.pane === t.dataset.tab;
        if (!on && p.classList.contains('is-on') && $('[data-albsec="hidden"]', p)) regateHiddenPhotos(true, p);
        p.classList.toggle('is-on', on);
      });
    }
  });
  // ---- POV-scoped in-phone global search (0-token, pre-filtered index)
  let gsIndex = null, gsKind = '';
  const runGlobalSearch = scr => {
    if (!scr) return;
    if (gsIndex === null) { try { gsIndex = JSON.parse(scr.dataset.searchIndex || '[]'); } catch (e) { gsIndex = []; } }
    const inp = $('[data-gsearch]', scr), out = $('[data-gsearch-out]', scr);
    if (!out) return;
    const q = inp ? String(inp.value || '').trim().toLowerCase() : '';
    clearEl(out);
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
  // ---- filters: combines [data-filter], [data-ftag], [data-facet], [data-chat-filter], [data-co-filter] with pagination
  function applyScopeFilter(scope) {
    if (!scope) return;
    const fInp = $('[data-filter]', scope);
    const q = fInp ? String(fInp.value || '').trim().toLowerCase() : '';
    const tagEl = $('[data-ftag].is-on', scope);
    const tag = tagEl ? String(tagEl.dataset.ftag || '') : '';
    const facets = $$('[data-facet]', scope).map(s => ({ k: s.dataset.facet || '', v: String(s.value || '') })).filter(x => x.k && x.v);
    const cfEl = $('[data-chat-filter].is-on', scope);
    const cf = cfEl ? String(cfEl.dataset.chatFilter || 'all') : '';
    const coEl = $('[data-co-filter].is-on', scope);
    const co = coEl ? String(coEl.dataset.coFilter || 'all') : '';
    const hasFilter = !!(q || tag || facets.length || (cf && cf !== 'all') || (co && co !== 'all'));
    const items = $$('[data-fitem]', scope);
    let shown = 0;
    items.forEach(r => {
      let ok = true;
      if (q && !String(r.textContent || '').toLowerCase().includes(q)) ok = false;
      if (ok && tag && (r.dataset.tag || '') !== tag) ok = false;
      if (ok && facets.length) {
        for (let i = 0; i < facets.length; i++) {
          const fk = facets[i].k, fv = facets[i].v;
          if (fk === 'tags') {
            const arr = String(r.dataset.tags || '').split(',').map(s => s.trim()).filter(Boolean);
            if (!arr.includes(fv.trim())) { ok = false; break; }
          } else if (fk === 'area' || fk === 'outlet' || fk === 'flair' || fk === 'folder' || fk === 'status' || fk === 'arc' || fk === 'source') {
            if (String(r.dataset[fk] || '').trim() !== fv.trim()) { ok = false; break; }
          }
        }
      }
      if (ok && r.dataset.chatRow !== undefined) {
        const isArch = r.dataset.archived === '1';
        if (cf === 'archived') ok = isArch;
        else {
          if (isArch) ok = false;
          else if (cf === 'unread') ok = r.dataset.unread === '1';
          else if (cf === 'groups') ok = r.dataset.group === '1';
        }
      }
      if (ok && r.dataset.coRow !== undefined && co && co !== 'all') {
        if (co === 'fav') ok = r.dataset.fav === '1';
        else if (co.startsWith('net:')) {
          const nid = co.slice(4);
          ok = String(r.dataset.nets || '').split(',').filter(Boolean).includes(nid);
        }
      }
      if (ok) shown++;
      if (hasFilter) {
        setHidden(r, !ok);
        if (r.style) r.style.display = ok ? '' : 'none';
      } else {
        const paged = r.dataset.paged === '1';
        setHidden(r, !ok || paged);
        if (r.style) r.style.display = (ok && !paged) ? '' : 'none';
      }
    });
    const host = (scope.classList && scope.classList.contains('qt-screen') && $('.qt-pane', scope)) || scope;
    let emp = $('[data-filter-empty]', host);
    if (items.length > 0 && hasFilter && shown === 0) {
      if (!emp && typeof host.appendChild === 'function') { emp = mk('div', 'qt-hint', 'No matching items.'); emp.dataset.filterEmpty = '1'; host.appendChild(emp); }
      if (emp) setHidden(emp, false);
    } else if (emp) {
      setHidden(emp, true);
    }
    $$('[data-more-wrap]', scope).forEach(w => {
      const rem = $$('[data-paged="1"]', w.closest('[data-page-scope]') || scope).length;
      setHidden(w, hasFilter || rem === 0);
    });
    $$('.qco-letter', scope).forEach(h => { if (h.style) h.style.display = (q || (co && co !== 'all')) ? 'none' : ''; });
  }
  document.addEventListener('input', e => {
    const f = e.target && e.target.closest && e.target.closest('[data-filter]');
    if (!f) return;
    applyScopeFilter(f.closest('.qa-tabpane') || f.closest('.qt-screen') || document);
  });
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-ftag]');
    if (t) {
      $$('[data-ftag]', t.parentNode).forEach(x => x.classList.toggle('is-on', x === t));
      applyScopeFilter(t.closest('.qa-tabpane') || t.closest('.qt-screen') || document);
      return;
    }
    const cf = e.target.closest('[data-chat-filter]');
    if (cf) {
      $$('[data-chat-filter]', cf.parentNode).forEach(x => x.classList.toggle('is-on', x === cf));
      applyScopeFilter(cf.closest('.qt-screen') || document);
      return;
    }
    const co = e.target.closest('[data-co-filter]');
    if (co) {
      $$('[data-co-filter]', co.parentNode).forEach(x => x.classList.toggle('is-on', x === co));
      applyScopeFilter(co.closest('.qt-screen') || document);
      return;
    }
    const qp = e.target.closest('[data-qp-filter]');
    if (qp) {
      $$('[data-qp-filter]', qp.parentNode).forEach(x => x.classList.toggle('is-on', x === qp));
      const pane = qp.closest('.qa-tabpane') || qp.closest('.qt-screen') || document;
      const onlyMiss = qp.dataset.qpFilter === 'missed';
      const rows = $$('[data-qp-row]', pane);
      let shown = 0;
      rows.forEach(r => {
        const hide = onlyMiss && r.dataset.missed !== '1';
        if (!hide) shown++;
        setHidden(r, hide);
        if (r.style) r.style.display = hide ? 'none' : '';
      });
      let emp = $('[data-filter-empty]', pane);
      if (rows.length > 0 && onlyMiss && shown === 0) {
        if (!emp && typeof pane.appendChild === 'function') { emp = mk('div', 'qt-hint', 'No missed calls.'); emp.dataset.filterEmpty = '1'; pane.appendChild(emp); }
        if (emp) setHidden(emp, false);
      } else if (emp) {
        setHidden(emp, true);
      }
    }
  });
  // ---- scoped photo viewer: fallback, zoom, share, fav, wallpaper, avatar, hide, delete/restore/purge, caption, safe EXIF
  const EXIF_FIELDS = [
    ['stamp', 'When'], ['day', 'Day'], ['date', 'Date'], ['location', 'Location'],
    ['kind', 'Kind'], ['mode', 'Mode'], ['facing', 'Camera'], ['by', 'By'],
    ['share', 'Visibility'], ['tags', 'Tags'],
  ];
  function viewer() {
    let v = $('.qg-viewer');
    if (!v) {
      v = mk('div', 'qg-viewer');
      const top = mk('div', 'qg-vtop');
      const cnt = mk('small', 'qg-count');
      const topBtns = mk('div');
      const zoomBtn = mk('button', '', '🔍 Zoom'); zoomBtn.type = 'button'; zoomBtn.dataset.vop = 'zoom';
      const infoBtn = mk('button', '', 'ⓘ Info'); infoBtn.type = 'button'; infoBtn.dataset.vop = 'info';
      const closeBtn = mk('button', '', '✕'); closeBtn.type = 'button'; closeBtn.dataset.vop = 'close';
      if (typeof closeBtn.setAttribute === 'function') closeBtn.setAttribute('aria-label', 'Close viewer');
      topBtns.appendChild(zoomBtn); topBtns.appendChild(infoBtn); topBtns.appendChild(closeBtn);
      top.appendChild(cnt); top.appendChild(topBtns);
      const stage = mk('div', 'qg-vstage');
      const prev = mk('button', 'qg-nav qg-prev', '‹'); prev.type = 'button';
      if (typeof prev.setAttribute === 'function') prev.setAttribute('aria-label', 'Previous photo');
      const im = mk('img'); im.alt = ''; im.dataset.viewerImg = '1';
      const fb = mk('div', 'qg-vfb', '🖼️ Image preview unavailable'); setHidden(fb, true);
      const next = mk('button', 'qg-nav qg-next', '›'); next.type = 'button';
      if (typeof next.setAttribute === 'function') next.setAttribute('aria-label', 'Next photo');
      stage.appendChild(prev); stage.appendChild(im); stage.appendChild(fb); stage.appendChild(next);
      const cap = mk('div', 'qg-cap');
      const panel = mk('div', 'qg-vpanel'); setHidden(panel, true);
      const bar = mk('div', 'qg-vbar');
      const mkB = (op, lbl) => { const b = mk('button', '', lbl); b.type = 'button'; b.dataset.vop = op; bar.appendChild(b); return b; };
      const bShare = mkB('share', '↗ Share');
      const bFav = mkB('fav', '♡ Fav');
      const bCap = mkB('cap', '✎ Caption');
      const bWall = mkB('wall', '🖼 Wallpaper');
      const bAva = mkB('ava', '👤 Avatar');
      const bHide = mkB('hide', '🙈 Hide');
      const bDel = mkB('del', '🗑 Delete');
      const bRest = mkB('restore', '↩ Restore');
      const bPurge = mkB('purge', '✕ Delete forever');
      v.appendChild(top); v.appendChild(stage); v.appendChild(cap); v.appendChild(panel); v.appendChild(bar);
      let panelMode = '';
      const curItem = () => (v.list && v.list[v.i]) || null;
      const curPid = a => (a && (a.dataset.photoId || a.dataset.photoImg || a.dataset.photoKey)) || '';
      const canMutOf = a => !!(interactive && !isSnooping() && a && a.dataset && a.dataset.photoMut === '1' && curPid(a));
      const closePanel = () => { panelMode = ''; clearEl(panel); setHidden(panel, true); };
      v.close = () => {
        v.classList.remove('is-on', 'is-zoom');
        closePanel();
        clearImgSrc(im);
        im.dataset.fb = '';
        if (im.style) im.style.display = 'none';
        setHidden(fb, true);
        cap.textContent = '';
        cnt.textContent = '';
        v.list = [];
        v.i = 0;
      };
      const openInfo = a => {
        if (panelMode === 'info') { closePanel(); return; }
        panelMode = 'info'; clearEl(panel);
        const ex = parseJson(a.dataset.exif, {});
        let rows = 0;
        EXIF_FIELDS.forEach(([k, lbl]) => {
          if (!hasOwn(ex, k) || ex[k] == null || ex[k] === '') return;
          const val = Array.isArray(ex[k]) ? ex[k].map(String).filter(Boolean).join(', ') : String(ex[k]);
          if (!val) return;
          const r = mk('div'); r.appendChild(mk('b', '', lbl + ': ')); r.appendChild(mk('span', '', val));
          panel.appendChild(r); rows++;
        });
        if (!rows) panel.appendChild(mk('div', '', 'No metadata recorded.'));
        setHidden(panel, false);
      };
      const openWall = pid => {
        if (panelMode === 'wall') { closePanel(); return; }
        panelMode = 'wall'; clearEl(panel);
        panel.appendChild(mk('b', '', 'Set as wallpaper'));
        const row = mk('div', 'qg-vbar');
        [['day', 'Day'], ['night', 'Night'], ['both', 'Both']].forEach(([slot, lbl]) => {
          const b = mk('button', '', lbl); b.type = 'button';
          b.addEventListener('click', ev => { ev.stopPropagation(); if (!interactive || isSnooping() || isLockActive()) return; post('photo', { op: 'setWallpaper', id: pid, slot }); closePanel(); });
          row.appendChild(b);
        });
        panel.appendChild(row); setHidden(panel, false);
      };
      const openCap = (a, pid) => {
        if (panelMode === 'cap') { closePanel(); return; }
        panelMode = 'cap'; clearEl(panel);
        const inp = mk('input'); inp.type = 'text'; inp.maxLength = 280; inp.value = a.dataset.rawCap || a.dataset.cap || '';
        const sv = mk('button', 'qa-btn', 'Save caption'); sv.type = 'button';
        sv.addEventListener('click', ev => {
          ev.stopPropagation();
          if (!interactive || isSnooping() || isLockActive()) return;
          const txt = inp.value.trim();
          a.dataset.rawCap = txt; a.dataset.cap = txt; cap.textContent = txt;
          post('photo', { op: 'editCaption', id: pid, caption: txt, refresh: false });
          toast('Caption saved'); closePanel();
        });
        panel.appendChild(inp); panel.appendChild(sv); setHidden(panel, false);
      };
      v.addEventListener('click', e => {
        if (isLockActive()) { v.close(); return; }
        const n = e.target.closest('.qg-nav');
        if (n) { e.stopPropagation(); v.step(n.classList.contains('qg-prev') ? -1 : 1); return; }
        const vb = e.target.closest('[data-vop]');
        if (vb) {
          e.stopPropagation();
          const op = vb.dataset.vop, a = curItem(); if (!a && op !== 'close') return;
          const pid = curPid(a);
          if (op === 'close') { v.close(); return; }
          if (op === 'zoom') { v.classList.toggle('is-zoom'); return; }
          if (op === 'info') { openInfo(a); return; }
          if (op === 'share') {
            v.close();
            openShare({ kind: 'photo', id: pid, refId: pid, title: a.dataset.rawCap || a.dataset.cap || 'Photo', snippet: a.dataset.cap || '', img: a.dataset.photoImg || pid, source: 'Photos' }, 'Photos');
            return;
          }
          if (!canMutOf(a)) return;
          if (op === 'fav') {
            const on = a.dataset.fav !== '1';
            a.dataset.fav = on ? '1' : '0';
            bFav.classList.toggle('is-on', on); setPressed(bFav, on); bFav.textContent = on ? '♥ Fav' : '♡ Fav';
            syncPhotoFav(pid, on, a);
            post('photo', { op: 'favorite', id: pid, on, refresh: false });
          } else if (op === 'wall') openWall(pid);
          else if (op === 'cap') openCap(a, pid);
          else if (op === 'ava') { post('photo', { op: 'setAvatar', id: pid }); }
          else if (op === 'hide') {
            const isHid = a.dataset.hidden === '1';
            post('photo', { op: isHid ? 'unhide' : 'hide', id: pid });
            v.close();
          } else if (op === 'del') { post('photo', { op: 'delete', id: pid }); v.close(); }
          else if (op === 'restore') { post('photo', { op: 'restore', id: pid }); v.close(); }
          else if (op === 'purge') { post('photo', { op: 'purge', id: pid }); v.close(); }
          return;
        }
        if (e.target === im) { v.classList.toggle('is-zoom'); return; }
        if (e.target === v || e.target === stage) v.close();
      });
      v.show = () => {
        if (isLockActive()) { v.close(); return; }
        const a = curItem(); if (!a) return;
        v.classList.remove('is-zoom'); closePanel();
        const src = safeImg(a.dataset.src || '');
        const fbUrl = safeImg(a.dataset.fb || '');
        const dispSrc = src || fbUrl;
        im.dataset.fb = src ? fbUrl : '';
        if (dispSrc) { if (im.style) im.style.display = ''; im.src = dispSrc; setHidden(fb, true); }
        else { if (im.style) im.style.display = 'none'; clearImgSrc(im); setHidden(fb, false); }
        cap.textContent = a.dataset.cap || '';
        cnt.textContent = v.list.length > 1 ? (v.i + 1) + ' / ' + v.list.length : '';
        $$('.qg-nav', v).forEach(b => { if (b.style) b.style.visibility = v.list.length > 1 ? '' : 'hidden'; });
        const pid = curPid(a);
        const pkey = a.dataset.photoKey || '';
        const isDel = a.dataset.deleted === '1';
        const isHid = a.dataset.hidden === '1';
        const isFav = a.dataset.fav === '1';
        const canMut = canMutOf(a);
        setHidden(bShare, isDel || (!pid && !dispSrc && !a.dataset.cap));
        setHidden(bFav, !canMut || isDel);
        setHidden(bCap, !canMut || isDel);
        setHidden(bWall, !canMut || isDel);
        setHidden(bAva, !canMut || isDel);
        setHidden(bHide, !canMut || isDel);
        setHidden(bDel, !canMut || isDel);
        setHidden(bRest, !canMut || !isDel);
        setHidden(bPurge, !canMut || !isDel);
        bFav.classList.toggle('is-on', isFav); setPressed(bFav, isFav); bFav.textContent = isFav ? '♥ Fav' : '♡ Fav';
        bHide.textContent = isHid ? '👁 Unhide' : '🙈 Hide';
        const viewSrc = /^data:/i.test(dispSrc) ? '' : dispSrc;
        if (interactive && (!isSnooping() || (isSnoopSession() && isSnoopLeaveTrace())) && (pid || pkey || viewSrc)) {
          const pvMsg = { id: pid, key: pkey, src: viewSrc };
          if (a.dataset.callback === '1') pvMsg.callback = true;
          post('photoview', pvMsg);
        }
      };
      v.step = d => { if (isLockActive() || !v.list || v.list.length < 2) return; v.i = (v.i + d + v.list.length) % v.list.length; v.show(); };
      v.open = (list, a) => {
        if (isLockActive()) return;
        v.list = (Array.isArray(list) ? list : []).filter(x => x && x.dataset && (x.dataset.src || x.dataset.fb || x.dataset.cap || x.dataset.photoId));
        v.i = Math.max(0, v.list.indexOf(a));
        if (!v.list.length && a) { v.list = [a]; v.i = 0; }
        if (!v.list.length) return;
        v.show(); v.classList.add('is-on');
      };
      ($('.qt-phone-shell') || document.body).appendChild(v);
    }
    return v;
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if ($('.qt-msgmenu')) { e.preventDefault(); closeMenus(); return; }
      const ds = $('[data-disc-sheet]');
      if (ds && !ds.hidden) { e.preventDefault(); closeDiscSheet(); return; }
      const sh = $('[data-share-sheet]');
      if (sh && !sh.hidden) { e.preventDefault(); closeShare(); return; }
      if ($('.qs-story-viewer')) { e.preventDefault(); closeStoryViewer(); return; }
      if ($('.qg-viewer.is-on')) { e.preventDefault(); closeViewer(); return; }
      return;
    }
    if (isLockActive()) return;
    const v = $('.qg-viewer.is-on'); if (!v || (e.target && e.target.closest && e.target.closest('input,textarea,[contenteditable]'))) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); v.step(1); } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); v.step(-1); }
  });
  // ---- search boxes & keyboard submits
  document.addEventListener('keydown', e => {
    const li = e.target && e.target.closest && e.target.closest('[data-lock-input],[data-snoop-dev-code]');
    if (li && e.key === 'Enter') { e.preventDefault(); tryUnlock(); return; }
    if (isLockActive()) return;
    const s = e.target && e.target.closest && e.target.closest('[data-search]');
    if (s && e.key === 'Enter') { runSearch(s, false, null); return; }
    const ci = e.target && e.target.closest && e.target.closest('[data-cs-input]');
    if (ci && e.key === 'Enter') { e.preventDefault(); call.sendTurn($('[data-act="call-live-send"]', cs)); return; }
    const hp = e.target && e.target.closest && e.target.closest('[data-hidden-pin]');
    if (hp && e.key === 'Enter') {
      e.preventDefault();
      const sec = hp.closest('[data-albsec="hidden"]');
      const b = sec && $('[data-act="photo-reveal-hidden"]', sec);
      if (b) b.click();
      return;
    }
    const np = e.target && e.target.closest && e.target.closest('[data-note-pin-input]');
    if (np && e.key === 'Enter') {
      const nw = np.closest('[data-note-wrap]');
      const b = nw && $('[data-act="note-unlock"]', nw);
      if (b) { e.preventDefault(); b.click(); }
      return;
    }
    const sa = e.target && e.target.closest && e.target.closest('[data-snoop-app-code]');
    if (sa && e.key === 'Enter') {
      const g = sa.closest('[data-snoop-gate]');
      const b = g && $('[data-act="snoop-unlock-app"]', g);
      if (b) { e.preventDefault(); b.click(); }
      return;
    }
    const vp = e.target && e.target.closest && e.target.closest('[data-vm-pin]');
    if (vp && e.key === 'Enter') {
      const card = vp.closest('[data-vm-card]');
      const b = card && $('[data-act="vm-unlock"]', card);
      if (b) { e.preventDefault(); b.click(); }
      return;
    }
    const c = e.target && e.target.closest && e.target.closest('[data-compose]'); if (c && e.key === 'Enter') { const b = c.parentNode.querySelector('[data-act="post"]'); if (b) b.click(); }
    if (e.target && e.target.classList && e.target.classList.contains('qt-input-real') && e.key === 'Enter') sendText();
  });
  document.addEventListener('focusout', e => {
    if (isLockActive()) { cancelTimer(draftTimer); draftTimer = null; return; }
    if (interactive && e.target && e.target.classList && e.target.classList.contains('qt-input-real')) {
      cancelTimer(draftTimer); draftTimer = null;
      flushDraft(e.target);
      return;
    }
    const n = e.target && e.target.closest && e.target.closest('[data-note],[data-note-title]');
    if (!n || !interactive || isSnoopSession()) return;
    const wrap = n.closest('[data-note-wrap]');
    if (wrap) {
      const rt = e.relatedTarget;
      if (rt && typeof rt.closest === 'function' && rt.closest('[data-act="note-delete"],[data-act="note-lock"],[data-act="note-unlock-clear"],[data-act="note-save"]')) return;
      const curSnap = noteSnapOf(wrap);
      if (noteSavedSnap.get(wrap) === curSnap) return;
      noteSavedSnap.set(wrap, curSnap);
      const tEl = $('[data-note-title]', wrap), bEl = $('[data-note]', wrap);
      const title = tEl ? tEl.value.trim() : '';
      const body = bEl ? (bEl.value != null ? bEl.value : (bEl.innerText || '')) : '';
      const id = wrap.dataset.noteId || '';
      syncNoteCard(wrap, { id, title, body });
      post('note', {
        op: 'save',
        app: wrap.dataset.app || 'notes',
        id,
        key: wrap.dataset.noteKey || '',
        title,
        body,
        refresh: false,
      });
      return;
    }
    if (n.dataset && n.dataset.note) {
      post('note', { app: n.dataset.note, key: n.dataset.key, title: n.dataset.title, body: n.value != null ? n.value : n.innerText });
    }
  });
  function sendText() {
    if (!interactive || !scroller || isLockActive() || isSnoopSession()) return;
    const sBtn = $('[data-act="send"]');
    if (sBtn && sBtn.classList && sBtn.classList.contains('is-busy')) return;
    const inp = $('.qt-input-real'); const t = inp && inp.value.trim(); if (!t) return;
    cancelTimer(draftTimer); draftTimer = null;
    inp.value = '';
    const q = activeQuote;
    const row = mk('div', 'qt-row qt-row--right qt-sending');
    const bub = mk('div', 'qt-bubble');
    if (q) {
      const qb = mk('div', 'qt-quote');
      if (q.who) qb.appendChild(mk('b', '', q.who));
      qb.appendChild(mk('span', '', q.text));
      bub.appendChild(qb);
    }
    bub.appendChild(mk('div', 'qt-text', t));
    row.appendChild(bub);
    const meta = mk('div', 'qt-row-meta qt-row-meta--right', 'Sending…');
    scroller.appendChild(row); scroller.appendChild(meta); toBottom(); playSound('send');
    if (sBtn) setBusy(sBtn, 'send', 'send');
    if (q) {
      post('chat', withBurner({ op: 'quote', ckey: frame.dataset.ckey || '', busyId: 'send', quote: q, text: t }, 'chats', inp));
      setQuote();
    } else {
      post('send', withBurner({ text: t, busyId: 'send' }, 'chats', inp));
    }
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
    return o === '*' ? '' : o;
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
  window.addEventListener('blur', () => { markAppFrame(document.activeElement); schedule(() => markAppFrame(document.activeElement), 0); });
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
    if (!ev) return;
    const d = ev.data; if (!isPlain(d)) return;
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
    const expParentOrigin = expectedParentOrigin();
    if (expParentOrigin && ev.origin !== expParentOrigin) return;
    if (d.phxPause === true) { pauseAll(); return; }
    if (isPlain(d.phxBadges)) { applyBadgePayload(d.phxBadges); return; }
    if (d.phxUnlock === true) { finishUnlock('', false); return; }
    if (d.phxBusy === false) {
      const bk = String(d.kind || '');
      const bid = d.id == null ? '' : String(d.id);
      const bop = String(d.op || '');
      clearBusy(bk, bid);
      if (bk === 'mail' && d.ok === false && (bop === 'unsubscribe' || bid.startsWith('unsub:'))) {
        const subId = bid.startsWith('unsub:') ? bid.slice(6) : '';
        $$('[data-act="mail-unsub"]').forEach(b => {
          if (subId && b.dataset.subId !== subId) return;
          if (!b.disabled && !b.dataset.prevLabel) return;
          b.disabled = false;
          if (typeof b.removeAttribute === 'function') b.removeAttribute('disabled');
          b.textContent = b.dataset.prevLabel || 'Unsubscribe';
          delete b.dataset.prevLabel;
        });
      }
      const isPostAttach = bk === 'post' && (bop === 'postattach' || bid.startsWith('attach:'));
      if (bk === 'post' && !isPostAttach) {
        const pend = pendingPosts.get(bid);
        if (pend) pendingPosts.delete(bid);
        if (d.ok === true && (bop === 'post' || bid.startsWith('post:'))) {
          toast('Posted');
        } else if (d.ok === false) {
          if (pend) {
            const inp = findByData('[data-compose]', 'compose', pend.appId);
            if (inp && !inp.value) inp.value = pend.text;
          }
          if (d.error) toast(String(d.error));
        }
      }
      if (d.ok === false) {
        if (bk === 'search' && bid !== 'reader' && bop !== 'aiRead') {
          const out = lastSearchOut;
          if (out && out.dataset && out.dataset.searching === '1') {
            delete out.dataset.searching;
            clearEl(out);
            out.appendChild(mk('div', 'qt-hint', String(d.error || 'Search failed.')));
          }
        }
        if (bk === 'send') {
          $$('.qt-remote-typing').forEach(x => x.remove());
          $$('.qt-sending').forEach(r => {
            r.classList.remove('qt-sending');
            const nx = r.nextElementSibling;
            if (nx && nx.classList && nx.classList.contains('qt-row-meta--right')) {
              nx.textContent = 'Failed';
              nx.classList.add('is-fail');
            }
          });
        }
        if (d.error) {
          if (bk === 'call') {
            if (cs && cs.dataset.state === 'dial') call.handle({ answered: false, status: 'no_answer', error: String(d.error) });
            else toast(String(d.error));
          } else if (bk !== 'post' && bk !== 'snap') {
            const errStr = String(d.error);
            if ((bk === 'wallet' || bk === 'maps' || bk === 'voicememos' || bk === 'music') && (bop === 'aiFill' || bid === 'aiFill') && lastExtraErr === errStr) {
              lastExtraErr = '';
            } else {
              toast(errStr);
            }
          }
        }
      }
    }
    if (isPlain(d.phxShare)) {
      const r = d.phxShare;
      if (r.ok) {
        closeShare();
        if (r.target === 'copy' && r.copyText) {
          copyText(r.copyText, ok => toast(ok ? 'Copied to clipboard' : 'Could not copy to clipboard'));
        } else {
          if (r.copyText) copyText(r.copyText);
          toast(r.target === 'copy' ? 'Copied to clipboard' : (r.target === 'clue' ? 'Pinned as clue' : 'Shared'));
        }
      } else {
        const msg = String(r.error || (r.blocked === true ? 'Recipient is blocked.' : (r.reason === 'unavailable' ? 'Recipient is currently unavailable.' : 'Could not share.')));
        const sh = $('[data-share-sheet]');
        const st = sh && $('[data-share-status]', sh);
        if (st && !sh.hidden) st.textContent = msg; else toast(msg);
      }
    }
    if (isPlain(d.phxPostAttach)) {
      const r = d.phxPostAttach;
      const pk = String(r.app || r.id || '');
      if (pk) clearBusy('post', 'attach:' + pk);
      else $$('[data-act="postattach"].is-busy').forEach(dropBusy);
      if (r.ok === true && r.clear === true) {
        const inp = (r.app && findByData('[data-compose]', 'compose', r.app)) || $('[data-compose]');
        if (inp) inp.value = '';
        toast('Posted');
      } else if (!r.ok && !r.cancelled && r.error) {
        toast(String(r.error));
      }
    }
    if (isPlain(d.phxPhoto)) {
      const r = d.phxPhoto;
      const op = String(r.op || '');
      if (op === 'unlockHidden') {
        if (!isPlain(d.phxSnoop)) snoopViaPhoto = false;
        clearBusy('photo', 'unlockHidden');
        const sec = $('[data-albsec="hidden"]');
        if (!r.ok) {
          hiddenUnlockPending = false;
          const msg = String(r.error || 'Could not unlock hidden photos.');
          const err = sec && $('[data-hidden-err]', sec);
          if (err) err.textContent = msg; else toast(msg);
          buzz();
        } else if (!interactive || (isSnooping() && !isSnoopSession()) || isLockActive() || hiddenUnlockCancelled) {
          hiddenUnlockPending = false;
          hiddenUnlockCancelled = false;
          regateHiddenPhotos(false);
          if (interactive && (!isSnooping() || isSnoopSession())) post('photo', { op: 'lockHidden', refresh: false });
        } else {
          hiddenUnlockPending = false;
          if (sec) {
            const err = $('[data-hidden-err]', sec); if (err) err.textContent = '';
            const gate = $('[data-hidden-gate]', sec);
            const g = $('[data-hidden-grid]', sec);
            const lbtn = $('[data-act="photo-lock-hidden"]', sec);
            const items = (Array.isArray(r.items) ? r.items : []).filter(isPlain);
            if (g) {
              clearEl(g);
              items.forEach(it => {
                const u = safeImg(it.src || it.url || '');
                const fb = safeImg(it.fb || '');
                const bgUrl = u || fb;
                const pid = String(it.id || it.img || '');
                const pImg = String(it.img || pid);
                const rawCap = String(it.rawCap != null ? it.rawCap : (it.caption || ''));
                const whereTxt = Array.isArray(it.where)
                  ? it.where.filter(Boolean).map(String).join(', ')
                  : (typeof it.where === 'string' ? it.where.trim() : '');
                const cap = String(it.cap != null ? it.cap : [rawCap, it.tag, whereTxt ? 'in ' + whereTxt : '', it.stamp].filter(Boolean).join(' · '));
                const isFav = !!(it.fav || it.favorite);
                const cell = mk('div', 'qg-cell');
                if (bgUrl && cell.style) cell.style.backgroundImage = safeCssUrl(bgUrl);
                else if (rawCap) cell.textContent = rawCap;
                cell.dataset.act = 'view';
                if (pid && !isSnooping()) cell.dataset.photoMut = '1';
                cell.dataset.src = u;
                cell.dataset.fb = fb;
                cell.dataset.photoId = pid;
                cell.dataset.photoKey = String(it.key || '');
                cell.dataset.photoImg = pImg;
                cell.dataset.cap = cap;
                cell.dataset.rawCap = rawCap;
                cell.dataset.fav = isFav ? '1' : '0';
                cell.dataset.hidden = '1';
                cell.dataset.deleted = '0';
                const safeEx = {};
                if (isPlain(it.exif)) {
                  EXIF_FIELDS.forEach(([ek]) => { if (hasOwn(it.exif, ek) && it.exif[ek] != null) safeEx[ek] = it.exif[ek]; });
                }
                cell.dataset.exif = JSON.stringify(safeEx);
                if (isFav) cell.appendChild(mk('span', 'qg-fav', '♥'));
                g.appendChild(cell);
              });
              setHidden(g, false);
            }
            sec.dataset.hiddenUnlocked = '1';
            if (gate) setHidden(gate, true);
            if (lbtn) setHidden(lbtn, false);
            const hs = $('.qg-albhead small', sec); if (hs) hs.textContent = String(items.length);
            const ac = $('[data-album="hidden"] small'); if (ac) ac.textContent = String(items.length);
          }
        }
      } else if (op === 'lockHidden') {
        if (r.ok) regateHiddenPhotos(false);
        else toast(String(r.error || 'Could not lock hidden photos.'));
      } else if (op === 'setWallpaper') {
        if (r.ok) {
          const sl = r.slot === 'night' ? 'Night' : (r.slot === 'both' ? 'Both' : 'Day');
          toast('Wallpaper updated (' + sl + ')');
        } else {
          toast(String(r.error || 'Could not update wallpaper.'));
        }
      } else if (op === 'setAvatar') {
        if (r.ok) toast('Avatar updated');
        else toast(String(r.error || 'Could not update avatar.'));
      } else if (!r.ok) {
        toast(String(r.error || 'Could not update photo.'));
      }
    }
    if (isPlain(d.phxShot)) {
      const r = d.phxShot;
      clearBusy('snap', r.uploaded ? 'upload' : 'snap');
      if (r.ok) {
        const u = safeImg(r.url || '');
        const sid = String(r.id || r.key || '');
        const skey = String(r.key || r.id || '');
        const simg = String(r.img || sid || skey);
        lastShot = { id: sid, key: skey, img: simg, assetId: String(r.assetId || ''), url: u, caption: String(r.caption || ''), mode: String(r.mode || ''), facing: String(r.facing || '') };
        const cam = $('[data-cam-root]');
        if (cam) {
          const th = $('.qc-thumb', cam);
          const vw = $('[data-cam-view]', cam);
          const cntEl = $('.qc-photos small', cam);
          prevCamSnap = {
            thumb: snapCamEl(th),
            view: snapCamEl(vw),
            countText: cntEl ? cntEl.textContent : null,
            prevDirty: camDirty,
          };
          const pv = $('[data-cam-preview]', cam);
          if (pv) {
            const im = $('[data-cam-pimg]', pv), cp = $('[data-cam-pcap]', pv);
            if (im) { if (u) { im.src = u; setHidden(im, false); if (im.style) im.style.display = ''; } else { clearImgSrc(im); setHidden(im, true); } }
            if (cp) cp.textContent = lastShot.caption || (r.uploaded ? 'Uploaded photo' : 'Photo captured');
            setHidden(pv, false);
          }
          if (u) {
            const applyShotEl = el => {
              if (!el) return;
              if (el.style) el.style.backgroundImage = safeCssUrl(u);
              clearEl(el);
              if (el.classList) el.classList.remove('qc-empty');
              el.dataset.act = 'view';
              if (sid) el.dataset.photoMut = '1';
              el.dataset.src = u;
              el.dataset.photoId = sid;
              el.dataset.photoImg = simg;
              el.dataset.photoKey = skey;
              el.dataset.cap = lastShot.caption;
              el.dataset.rawCap = lastShot.caption;
              if (typeof el.removeAttribute === 'function') el.removeAttribute('data-go');
              else delete el.dataset.go;
            };
            applyShotEl(th);
            applyShotEl(vw);
          }
          if (cntEl) {
            const cm = /^(.*?)(?:\s*·\s*(\d+))?$/.exec(String(cntEl.textContent || 'Photos'));
            const base = (cm && cm[1]) || 'Photos';
            const n = cm && cm[2] ? (parseInt(cm[2], 10) + 1) : 1;
            cntEl.textContent = base + ' · ' + n;
          }
        }
        camDirty = true;
      } else {
        toast(String(r.error || 'Could not capture photo.'));
      }
    }
    if (d.phxSearch === true) {
      const appId = String(d.app || 'browser');
      const dq = typeof d.q === 'string' ? d.q : '';
      const isStale = !!(dq && lastSearchApp === appId && lastSearchQ && dq !== lastSearchQ);
      if (!isStale) {
        clearBusy('search', 'search:' + appId);
        clearBusy('search', appId);
        const actScr = $('.qt-screen.is-active');
        const out = (lastSearchOut && (!lastSearchOut.dataset || !lastSearchOut.dataset.results || lastSearchOut.dataset.results === appId) && lastSearchOut)
          || (actScr && findByData('[data-results]', 'results', appId, actScr))
          || findByData('[data-results]', 'results', appId);
        renderSearchResults(out, appId, d.answer || '', Array.isArray(d.results) ? d.results : []);
      }
    }
    if (isPlain(d.phxReader)) {
      const r = d.phxReader;
      clearBusy('search', 'reader');
      const actScr = $('.qt-screen.is-active');
      const rd = (actScr && $('[data-br-reader]', actScr)) || $('[data-br-reader]');
      if (r.ok && isPlain(r.page)) {
        paintReader(rd, r.page, r.incognito ? '🕶 Incognito' : '');
      } else if (rd) {
        const mEl = $('[data-br-rmeta]', rd);
        if (mEl) mEl.textContent = String(r.error || 'Page unavailable.');
        const bEl = $('[data-br-rbody]', rd);
        if (bEl && (rd.dataset.loading === '1' || bEl.textContent === 'Loading…')) bEl.textContent = '';
        rd.dataset.loading = '0';
      }
    }
    if (isPlain(d.phxNote)) {
      const r = d.phxNote;
      const op = String(r.op || '');
      if ((op === 'unlock' || !op) && !isPlain(d.phxSnoop)) snoopViaNote = false;
      const rid = r.id != null ? String(r.id) : '';
      const rChk = r.checkId != null ? String(r.checkId) : '';
      if (op === 'pin' || op === 'toggleCheck') {
        const pi = pendingNoteOps.findIndex(p => p.op === op && (!rid || p.id === rid) && (!rChk || p.checkId === rChk));
        if (pi >= 0) {
          const [pend] = pendingNoteOps.splice(pi, 1);
          if (!r.ok && pend && typeof pend.revert === 'function') pend.revert();
        }
      }
      const actScr = $('.qt-screen.is-active');
      let wrap = null;
      if (rid) {
        const preferDel = !!(r.isDeleted || op === 'restore' || op === 'purge');
        wrap = preferDel
          ? (findByData('.qn-delrow', 'noteId', rid) || findByData('[data-note-wrap]', 'noteId', rid))
          : (findByData('[data-note-wrap]', 'noteId', rid) || findByData('.qn-delrow', 'noteId', rid));
        if (!wrap && op === 'save' && actScr) {
          const cand = $('[data-note-wrap]', actScr);
          if (cand && !cand.dataset.noteId) wrap = cand;
        }
      } else if (actScr) {
        wrap = $('[data-note-wrap]', actScr);
      }
      if (!r.ok) {
        const msg = String(r.error || 'Could not update note.');
        const err = wrap && $('[data-note-err]', wrap);
        if (err) err.textContent = msg;
        const inActive = !!(wrap && actScr && typeof actScr.contains === 'function' && actScr.contains(wrap));
        if (!err || !inActive || !r.error) toast(msg);
      } else if (wrap) {
        if (rid && wrap.dataset && wrap.dataset.noteWrap !== undefined && !wrap.dataset.noteId) wrap.dataset.noteId = rid;
        const err = $('[data-note-err]', wrap); if (err) err.textContent = '';
        if (r.unlocked && isPlain(r.note) && (!isSnooping() || isSnoopSession()) && !isLockActive()) {
          if (r.isDeleted && !isSnoopSession()) {
            toast('Deleted note unlocked. You can now restore or delete it.');
          } else {
            const lb = $('[data-note-lockbox]', wrap), ub = $('[data-note-unlocked]', wrap);
            if (lb) setHidden(lb, true);
            if (ub) {
              clearEl(ub);
              ub.appendChild(mk('h3', '', r.note.title || 'Note'));
              ub.appendChild(mk('div', 'qa-body', r.note.body || ''));
              const imgU = safeImg(r.note.imgUrl || r.note.img || '');
              if (imgU) {
                const pw = mk('div', 'qn-photo');
                const im = mk('img');
                im.src = imgU; im.alt = String(r.note.title || 'Note');
                im.dataset.fallbackHide = '1';
                pw.appendChild(im);
                ub.appendChild(pw);
              }
              if (Array.isArray(r.note.checklist)) {
                r.note.checklist.forEach(ci => { if (isPlain(ci)) ub.appendChild(mk('div', 'qn-chk' + (ci.done ? ' is-done' : ''), (ci.done ? '☑ ' : '☐ ') + (ci.text || ''))); });
              }
              if (isSnoopSession()) {
                const db = mk('button', 'qx-mini-btn', '📝 Record discovery');
                db.type = 'button';
                db.dataset.act = 'snoop-discover-open';
                db.dataset.kind = 'note';
                db.dataset.refId = rid || wrap.dataset.noteId || '';
                db.dataset.about = ownerId;
                db.dataset.text = ('Note "' + scalarStr(r.note.title, 'Note') + '": ' + scalarStr(r.note.body, '').replace(/\s+/g, ' ').trim()).slice(0, 200);
                ub.appendChild(db);
              }
              setHidden(ub, false);
            }
          }
        }
      }
    }
    if (isPlain(d.phxWeather)) {
      if (d.phxWeather.ok && isPlain(d.phxWeather.model)) {
        applyWeatherModel(d.phxWeather.model, d.phxWeather.unit);
      } else {
        const wxRoot = $('[data-wx-root]');
        if (wxRoot) {
          const prevU = String(wxRoot.dataset.units || 'F').toUpperCase() === 'C' ? 'C' : 'F';
          $$('[data-act="wx-unit"]', wxRoot).forEach(b => { const on = b.dataset.unit === prevU; b.classList.toggle('is-on', on); setPressed(b, on); });
        }
        toast(String(d.phxWeather.error || 'Could not update weather.'));
      }
    }
    if (isPlain(d.phxSnoop)) {
      const r = d.phxSnoop;
      const op = scalarStr(r.op);
      const msg = scalarStr(r.error, 'Could not complete action.');
      clearBusyReply('snoop', r);
      if (op === 'unlockDevice') {
        const ls = $('.qt-screen[data-screen="lock"]');
        const err = ls && ($('[data-snoop-dev-err]', ls) || $('[data-lock-err]', ls));
        if (r.ok) {
          if (err) err.textContent = '';
          finishUnlock('', false, !!(ls && ls.dataset.hasPasscode === '1'));
        } else {
          if (err) err.textContent = msg; else toast(msg);
          buzz();
        }
      } else if (op === 'unlockApp') {
        const aid = scalarStr(r.appId) || lastSnoopAppId;
        const gates = aid ? findAllByData('[data-snoop-gate]', 'appId', aid) : [];
        const errs = gates.map(g => $('[data-snoop-app-err]', g)).filter(Boolean);
        if (r.ok) {
          errs.forEach(er => { er.textContent = ''; });
          if (aid) {
            snoopLockedSet.delete(aid);
            if (aid === 'clues') snoopLockedSet.delete('phxclues');
            else if (aid === 'phxclues') snoopLockedSet.delete('clues');
            else if (aid === 'chat') snoopLockedSet.delete('chats');
            else if (aid === 'chats') snoopLockedSet.delete('chat');
            frame.dataset.snoopLockedApps = JSON.stringify(Array.from(snoopLockedSet));
          }
          toast('App unlocked');
        } else {
          if (errs.length) errs.forEach(er => { er.textContent = msg; }); else toast(msg);
          buzz();
        }
      } else if (op === 'unlockNote') {
        const via = snoopViaNote; snoopViaNote = false;
        if (!via && !r.ok) {
          const nw = (r.id && findByData('[data-note-wrap]', 'noteId', scalarStr(r.id))) || $('[data-note-wrap]');
          const err = nw && $('[data-note-err]', nw);
          if (err) err.textContent = msg; else toast(msg);
        }
      } else if (op === 'unlockHidden') {
        const via = snoopViaPhoto; snoopViaPhoto = false;
        if (!via && !r.ok) {
          const err = $('[data-albsec="hidden"] [data-hidden-err]');
          if (err) err.textContent = msg; else toast(msg);
        }
      } else if (op === 'unlockMemo') {
        const via = snoopViaMemo; snoopViaMemo = false;
        if (!via) {
          const mid = scalarStr(r.id) || lastVmMemoId;
          const cards = mid ? findAllByData('[data-vm-card]', 'vmCard', mid) : [];
          const errs = cards.map(c => $('[data-vm-err]', c)).filter(Boolean);
          if (r.ok) {
            errs.forEach(er => { er.textContent = ''; });
          } else {
            if (errs.length) errs.forEach(er => { er.textContent = msg; }); else toast(msg);
            buzz();
          }
        }
      } else if (op === 'recordDiscovery') {
        const ds = $('[data-disc-sheet]');
        const err = ds && $('[data-disc-err]', ds);
        if (r.ok) { closeDiscSheet(); toast('Discovery recorded'); }
        else if (err && !ds.hidden) err.textContent = msg;
        else toast(msg);
      } else if (!r.ok) {
        toast(msg);
      }
    }
    if (isPlain(d.phxBurner)) {
      const r = d.phxBurner;
      clearBusyReply('burner', r);
      if (r.ok) {
        syncBurnerSelects(r.activeBurnerId || '');
      } else {
        syncBurnerSelects(frame.dataset.activeBurner || '');
        toast(scalarStr(r.error, 'Could not switch line.'));
      }
    }
    if (isPlain(d.phxAlert)) {
      const r = d.phxAlert;
      const op = scalarStr(r.op);
      clearBusyReply('alert', r);
      if (r.ok) {
        setExtraErr('alert', '');
        const ov = $('[data-alerts-overlay]');
        if (ov) {
          if (op === 'dismissAll') {
            $$('[data-alert-card]', ov).forEach(c => c.remove());
          } else {
            const did = scalarStr(r.id) || lastDismissedAlertId;
            if (op === 'dismiss' && did) {
              $$('[data-alert-card]', ov).forEach(c => { if (c.dataset.alertId === did) c.remove(); });
              lastDismissedAlertId = '';
            }
            if (Array.isArray(r.alerts) && !isSnooping()) {
              const keep = new Set(r.alerts.filter(x => isPlain(x) && x.active !== false && x.dismissed !== true).map(x => scalarStr(x.id)).filter(Boolean));
              $$('[data-alert-card]', ov).forEach(c => { if (c.dataset.alertId && !keep.has(c.dataset.alertId)) c.remove(); });
            }
          }
          syncAlertsOverlay();
        }
      } else {
        const msg = scalarStr(r.error, 'Could not dismiss alert.');
        setExtraErr('alert', msg);
        toast(msg);
      }
    }
    if (isPlain(d.phxClue)) {
      const r = d.phxClue;
      const op = scalarStr(r.op);
      clearBusyReply('clue', r);
      if (r.ok) {
        setExtraErr('clue', '');
        const wasShare = shareCluePending;
        if (wasShare) { shareCluePending = false; closeShare(); }
        if (op === 'add') {
          if (!wasShare) {
            const cf = $('[data-clue-form]');
            if (cf) {
              $$('[data-clf]', cf).forEach(el => { el.value = ''; });
              const chk = $('[data-clue-confirm]', cf); if (chk) chk.checked = false;
            }
          }
          if (isSnoopSession()) {
            const vn = scalarStr(frame.dataset.snoopViewer).trim();
            const txt = 'Saved to ' + (vn ? vn + '’s' : 'the viewer’s') + ' case folder.';
            const nt = $('[data-clue-notice]');
            if (nt) { nt.textContent = txt; setHidden(nt, false); }
            toast(txt);
          } else {
            toast(r.duplicate ? 'Clue already saved' : 'Clue saved');
          }
        }
        if (Array.isArray(r.clues)) renderCluesDom(r.clues);
      } else {
        const msg = scalarStr(r.error, 'Could not update clue.');
        if (shareCluePending) {
          shareCluePending = false;
          const sh = $('[data-share-sheet]'), st = sh && $('[data-share-status]', sh);
          if (st && !sh.hidden) st.textContent = msg;
        }
        setExtraErr('clue', msg);
        toast(msg);
      }
    }
    if (isPlain(d.phxWallet)) {
      const r = d.phxWallet;
      const op = scalarStr(r.op);
      clearBusyReply('wallet', r);
      if (!r.ok) { const msg = scalarStr(r.error, 'Wallet action failed.'); if (op === 'aiFill') lastExtraErr = msg; setExtraErr('wallet', msg); toast(msg); }
      else setExtraErr('wallet', '');
    }
    if (isPlain(d.phxMaps)) {
      const r = d.phxMaps;
      const op = scalarStr(r.op);
      clearBusyReply('maps', r);
      if (!r.ok) { const msg = scalarStr(r.error, 'Maps action failed.'); if (op === 'aiFill') lastExtraErr = msg; setExtraErr('maps', msg); toast(msg); }
      else setExtraErr('maps', '');
    }
    if (isPlain(d.phxVoiceMemos)) {
      const r = d.phxVoiceMemos;
      const op = scalarStr(r.op);
      snoopViaMemo = false;
      clearBusyReply('voicememos', r);
      if (!r.ok) {
        const msg = scalarStr(r.error, 'Voice memo action failed.');
        if (op === 'aiFill') lastExtraErr = msg;
        const mid = scalarStr(r.id) || lastVmMemoId;
        const cards = mid ? findAllByData('[data-vm-card]', 'vmCard', mid) : [];
        if (op === 'markPlayed' && mid) {
          memoMarked.delete(mid);
          if (memoPrevPlayed.has(mid)) {
            const prev = memoPrevPlayed.get(mid);
            memoPrevPlayed.delete(mid);
            cards.forEach(c => { c.dataset.played = prev; });
          } else if (!isSnooping()) {
            cards.forEach(c => { c.dataset.played = '0'; });
          }
        }
        const errs = cards.map(c => $('[data-vm-err]', c)).filter(Boolean);
        if (op === 'unlock' && errs.length) errs.forEach(er => { er.textContent = msg; });
        else setExtraErr('voicememos', msg);
        toast(msg);
      } else {
        setExtraErr('voicememos', '');
        if (op === 'markPlayed') {
          const doneId = scalarStr(r.id) || lastVmMemoId;
          if (doneId) memoPrevPlayed.delete(doneId);
        }
        if (op === 'markPlayed' && isPlain(r.discoveryCandidate) && isSnoopSession()) {
          const dc = r.discoveryCandidate;
          const mid = scalarStr(dc.refId || r.id) || lastVmMemoId;
          const cards = mid ? findAllByData('[data-vm-card]', 'vmCard', mid) : [];
          cards.forEach(card => {
            const slot = $('[data-vm-disc]', card);
            if (!slot) return;
            clearEl(slot);
            slot.appendChild(mk('span', '', 'New clue in memo — record discovery?'));
            const btn = mk('button', 'qx-mini-btn is-accent', 'Record');
            btn.type = 'button';
            btn.dataset.act = 'snoop-discover-open';
            btn.dataset.kind = scalarStr(dc.kind, 'voicememo');
            btn.dataset.refId = scalarStr(dc.refId || mid);
            btn.dataset.about = scalarStr(dc.aboutId, ownerId);
            btn.dataset.text = scalarStr(dc.text || dc.title, '').slice(0, 200);
            slot.appendChild(btn);
            setHidden(slot, false);
          });
        }
      }
    }
    if (isPlain(d.phxMusic)) {
      const r = d.phxMusic;
      const op = scalarStr(r.op);
      const isPlayOp = !op || op === 'play' || op === 'pause' || op === 'stop' || op === 'prev' || op === 'next';
      clearBusyReply('music', r);
      if (!r.ok) {
        const msg = scalarStr(r.error, 'Music action failed.');
        if (op === 'aiFill') lastExtraErr = msg;
        if (isPlayOp) {
          if (hasPrevMusicNp) {
            const rev = prevMusicNp;
            prevMusicNp = null; hasPrevMusicNp = false; pendingMusicNp = null;
            paintNowPlaying(rev);
          } else {
            pendingMusicNp = null;
          }
        }
        setExtraErr('music', msg);
        toast(msg);
      } else {
        setExtraErr('music', '');
        if (hasOwn(r, 'nowPlaying')) {
          if (r.skipped && op === 'pause' && pendingMusicNp) {
            paintNowPlaying(pendingMusicNp);
          } else if (isPlain(r.nowPlaying) || !(isSnooping() && !isSnoopLeaveTrace() && pendingMusicNp)) {
            paintNowPlaying(isPlain(r.nowPlaying) ? r.nowPlaying : null);
          }
        }
        if (isPlayOp) { prevMusicNp = null; hasPrevMusicNp = false; pendingMusicNp = null; }
      }
    }
    if (isPlain(d.phxClock)) {
      const r = d.phxClock;
      clearBusyReply('clock', r);
      if (!r.ok) { const msg = scalarStr(r.error, 'Clock action failed.'); setExtraErr('clock', msg); toast(msg); }
      else setExtraErr('clock', '');
    }
    if (d.phxCall === true) {
      if (d.callId) { clearBusy('call', 'callTurn:' + d.callId); clearBusy('call', String(d.callId)); }
      if (d.cid) { clearBusy('call', 'callStart:' + d.cid); clearBusy('call', 'call:' + d.cid); clearBusy('call', String(d.cid)); }
      if (!d.live && !d.callId) clearBusy('call', 'dial');
      call.handle(d);
    }
    if (typeof d.phxStatus === 'string' && d.phxStatus) {
      clearBusy('send');
      const statusTxt = d.phxStatus;
      const isBlocked = statusTxt === 'Blocked' || d.blocked === true;
      const isUnavail = !isBlocked && (statusTxt === 'Unavailable' || d.reason === 'unavailable');
      const isErr = !isBlocked && !isUnavail && statusTxt === 'Error';
      const isFail = isBlocked || isUnavail || isErr;
      const sending = $$('.qt-sending');
      const lastSending = sending.length ? sending[sending.length - 1] : null;
      sending.forEach(r => r.classList.remove('qt-sending'));
      if (lastSending) {
        const nx = lastSending.nextElementSibling;
        if (nx && nx.classList && nx.classList.contains('qt-row-meta--right')) {
          nx.textContent = statusTxt;
          nx.classList.toggle('is-fail', isFail);
        }
      }
      const notice = $('[data-chat-notice]');
      if (isFail) {
        $$('.qt-remote-typing').forEach(x => x.remove());
        const fbMsg = isBlocked
          ? '🚫 This contact is blocked. Message not delivered.'
          : (isUnavail ? 'Recipient is currently unavailable. Message not delivered.' : 'Message could not be sent.');
        const msg = String(d.error || fbMsg);
        if (notice) { notice.textContent = msg; setHidden(notice, false); }
        else toast(msg);
      } else if (statusTxt === 'Delivered' && notice) {
        notice.textContent = '';
        setHidden(notice, true);
      }
    }
    if (d.phxTyping === true && scroller) {
      let t = $('.qt-remote-typing');
      if (!t) {
        t = mk('div', 'qt-row qt-row--left qt-remote-typing');
        const dots = mk('div', 'qt-dots');
        for (let i = 0; i < 3; i++) dots.appendChild(mk('i'));
        t.appendChild(dots); scroller.appendChild(t);
      }
      toBottom();
    }
  });

  // ---- call screen (incoming ring, scripted hotline, no-answer + AI option, live multi-turn AI call)
  const cs = $('.qt-callscreen');
  const call = (() => {
    let timer = null, secs = 0, row = null, caps = [], liveCallId = '', liveTurns = [];
    let pendingLive = false, activeBusyId = '', callGen = 0, cancelledPending = false, statusErrUntil = 0;
    const cancelledCallIds = new Set();
    let curMeta = { name: '', ava: '', cid: '', number: '' };
    const clearTimers = () => { if (timer !== null) { cancelEvery(timer); timer = null; } caps.forEach(cancelTimer); caps = []; };
    const clearActiveBusy = () => {
      if (activeBusyId) { clearBusy('call', activeBusyId); activeBusyId = ''; }
      if (liveCallId) clearBusy('call', 'callTurn:' + liveCallId);
    };
    const clearActiveAttr = () => {
      if (!cs) return;
      if (typeof cs.removeAttribute === 'function') cs.removeAttribute('data-active-call');
      else if (cs.dataset) delete cs.dataset.activeCall;
    };
    const cancelRemote = () => {
      if (!interactive) return;
      if (liveCallId) {
        cancelledCallIds.add(liveCallId);
        const msg = { op: 'callEnd', callId: liveCallId };
        if (curMeta.cid) msg.cid = curMeta.cid;
        post('phone', msg);
      } else if (pendingLive) {
        const msg = { op: 'callEnd' };
        if (curMeta.cid) msg.cid = curMeta.cid;
        post('phone', msg);
      }
    };
    cleanupFns.push(clearTimers);
    const st = t => { const el = cs && $('.qt-cs-status', cs); if (el) el.textContent = String(t || ''); };
    const setHead = (name, ava) => {
      if (!cs) return;
      const nm = name || curMeta.name || 'Unknown';
      curMeta.name = nm;
      const nEl = $('.qt-cs-name', cs); if (nEl) nEl.textContent = nm;
      const bEl = $('.qt-cs-ava b', cs); if (bEl) bEl.textContent = nm.trim().charAt(0).toUpperCase() || '?';
      const im = $('.qt-cs-ava img', cs);
      const u = safeImg(ava != null ? ava : curMeta.ava);
      if (ava != null) curMeta.ava = u;
      if (im) { if (u) { if (im.style) im.style.visibility = ''; im.src = u; } else { if (im.style) im.style.visibility = 'hidden'; clearImgSrc(im); } }
    };
    const hideExtras = () => {
      if (!cs) return;
      setHidden($('[data-cs-badge]', cs), true);
      setHidden($('[data-cs-log]', cs), true);
      setHidden($('[data-cs-live]', cs), true);
      setHidden($('[data-cs-extra]', cs), true);
      cs.dataset.live = '0';
    };
    const paintTurns = (turns, calleeName) => {
      const log = cs && $('[data-cs-log]', cs); if (!log) return;
      clearEl(log);
      (Array.isArray(turns) ? turns : []).forEach(t => {
        if (!isPlain(t)) return;
        const isMe = String(t.by || '').toLowerCase() === ownerId;
        const div = mk('div', 'qt-cs-turn' + (isMe ? ' is-me' : ''));
        div.appendChild(mk('b', '', isMe ? 'You' : (calleeName || curMeta.name || t.by || '')));
        div.appendChild(mk('span', '', t.text || ''));
        log.appendChild(div);
      });
      log.scrollTop = log.scrollHeight;
      setHidden(log, false);
    };
    function open(name, ava, transcript, mode, r, opts) {
      if (!cs) return;
      clearTimers(); clearActiveBusy();
      callGen++; const myGen = callGen;
      secs = 0; statusErrUntil = 0; row = r || null; liveCallId = ''; liveTurns = [];
      const o = opts || {};
      pendingLive = !!(o.live && mode === 'dial');
      cancelledPending = false;
      activeBusyId = o.busyId ? String(o.busyId) : '';
      curMeta = { name: name || 'Unknown', ava: safeImg(ava || ''), cid: o.cid || '', number: o.number || '' };
      hideExtras();
      setHead(curMeta.name, curMeta.ava);
      const cap = $('.qt-cs-caption', cs); if (cap) cap.textContent = '';
      cs.dataset.transcript = transcript || ''; cs.dataset.state = mode;
      if (o.live) {
        const bg = $('[data-cs-badge]', cs), tl = $('[data-cs-turns]', cs);
        if (tl) tl.textContent = 'connecting…';
        if (bg) setHidden(bg, false);
      }
      if (mode === 'ring') {
        st('incoming call…');
        [0, 1400, 2800].forEach(t => caps.push(schedule(buzz, t)));
      } else {
        st(o.live ? 'starting AI call…' : 'calling…');
        const waitMs = Number.isFinite(o.timeoutMs) ? o.timeoutMs : (interactive ? 8000 : 3000);
        caps.push(schedule(() => {
          if (myGen !== callGen || cs.dataset.state !== 'dial') return;
          cancelRemote();
          clearActiveBusy();
          pendingLive = false;
          liveCallId = '';
          cancelledPending = true;
          clearActiveAttr();
          if (interactive) showResult({ statusText: 'No answer', caption: '', cid: curMeta.cid, number: curMeta.number, canCallAi: false });
          else { st('No answer'); caps.push(schedule(() => end('No answer'), 1200)); }
        }, waitMs));
      }
    }
    function showResult(info) {
      if (!cs) return;
      clearTimers(); clearActiveBusy(); liveCallId = ''; pendingLive = false; statusErrUntil = 0;
      if (info.cid != null) curMeta.cid = info.cid;
      if (info.number != null) curMeta.number = info.number;
      hideExtras();
      setHead(info.name || curMeta.name, null);
      cs.dataset.state = 'result';
      st(info.statusText || 'No answer');
      const cap = $('.qt-cs-caption', cs);
      if (cap) cap.textContent = info.caption ? String(info.caption) : '';
      const ex = $('[data-cs-extra]', cs);
      if (ex) {
        const bAi = $('[data-act="call-with-ai"]', ex);
        const bVm = $('[data-act="cs-vm"]', ex);
        const bTx = $('[data-act="cs-txt"]', ex);
        if (bAi) { setHidden(bAi, !(interactive && info.canCallAi && !info.blocked && !info.unavailable)); bAi.dataset.cid = curMeta.cid || ''; bAi.dataset.number = curMeta.number || ''; }
        if (bVm) setHidden(bVm, !(interactive && !info.blocked && !info.isHotline && (curMeta.cid || curMeta.number)));
        if (bTx) setHidden(bTx, !(interactive && !info.blocked && !info.isHotline && curMeta.cid));
        setHidden(ex, false);
      }
    }
    function showLive(d) {
      if (!cs) return;
      caps.forEach(cancelTimer); caps = [];
      pendingLive = false; cancelledPending = false; statusErrUntil = 0;
      if (d.cid) curMeta.cid = d.cid;
      if (d.name) setHead(d.name, null);
      const turnsLeft = finiteNum(d.turnsLeft);
      const ended = !!d.ended;
      liveCallId = ended ? '' : (d.callId || liveCallId);
      if (ended) clearActiveAttr();
      if (Array.isArray(d.turns)) liveTurns = d.turns.filter(isPlain);
      cs.dataset.live = '1';
      cs.dataset.state = ended ? 'result' : 'live';
      const bg = $('[data-cs-badge]', cs), tl = $('[data-cs-turns]', cs);
      if (bg) setHidden(bg, false);
      if (tl) tl.textContent = ended ? 'ended' : (turnsLeft != null ? turnsLeft + ' turns left' : 'live');
      paintTurns(liveTurns, d.name || curMeta.name);
      setHidden($('[data-cs-live]', cs), ended || (turnsLeft != null && turnsLeft <= 0));
      const ex = $('[data-cs-extra]', cs);
      if (ended) {
        if (timer !== null) { cancelEvery(timer); timer = null; }
        st(d.error ? String(d.error) : (d.reason === 'turn_limit' ? 'Call ended · turn limit' : 'Call ended'));
        if (ex) {
          setHidden($('[data-act="call-with-ai"]', ex), true);
          setHidden($('[data-act="cs-vm"]', ex), true);
          setHidden($('[data-act="cs-txt"]', ex), true);
          setHidden(ex, false);
        }
      } else {
        if (ex) setHidden(ex, true);
        if (timer === null) {
          secs = 0; st('00:00');
          timer = scheduleEvery(() => { secs++; if (Date.now() >= statusErrUntil) st(pad(secs / 60 | 0) + ':' + pad(secs % 60)); }, 1000);
        }
      }
    }
    function sendTurn(btn) {
      if (!cs || !interactive || !liveCallId || isLockActive()) return;
      const sendBtn = btn || $('[data-act="call-live-send"]', cs);
      if (sendBtn && sendBtn.classList && sendBtn.classList.contains('is-busy')) return;
      const inp = $('[data-cs-input]', cs);
      const text = inp ? inp.value.trim() : '';
      if (!text) return;
      inp.value = '';
      liveTurns = liveTurns.concat([{ by: ownerId, text }]);
      paintTurns(liveTurns, curMeta.name);
      const bid = 'callTurn:' + liveCallId;
      if (sendBtn) setBusy(sendBtn, 'call', bid);
      post('phone', { op: 'callTurn', callId: liveCallId, busyId: bid, text });
    }
    function handle(d, opts) {
      if (!cs || !isPlain(d)) return;
      const isRestore = !!(opts && opts.restore);
      const dCallId = d.callId ? String(d.callId) : '';
      if (!isRestore) {
        if (dCallId && cancelledCallIds.has(dCallId)) return;
        const stNow = cs.dataset.state;
        if (cancelledPending && (stNow === 'ended' || stNow === 'off' || stNow === 'result')) {
          if (d.live && dCallId && !d.ended && interactive) {
            cancelledCallIds.add(dCallId);
            post('phone', { op: 'callEnd', callId: dCallId });
          }
          return;
        }
        if (d.live && !d.ended && stNow === 'off' && !pendingLive && !liveCallId) return;
      }
      clearActiveBusy();
      const isBlocked = !!(d.blocked === true || d.status === 'blocked');
      const isUnavail = !isBlocked && d.reason === 'unavailable';
      if (d.live) {
        if (d.answered === false || isBlocked || (d.ended && d.error && !(Array.isArray(d.turns) && d.turns.length))) {
          clearActiveAttr();
          showResult({ name: d.name, statusText: isBlocked ? 'Blocked' : (isUnavail ? 'No answer' : (d.error ? 'Call failed' : 'No answer')), caption: d.error || '', cid: d.cid || curMeta.cid, number: d.number || curMeta.number, blocked: isBlocked, unavailable: isUnavail, canCallAi: false });
        } else if (d.error && !d.ended) {
          toast(String(d.error));
          statusErrUntil = Date.now() + 3000;
          st(String(d.error));
          if (Array.isArray(d.turns)) { liveTurns = d.turns.filter(isPlain); paintTurns(liveTurns, d.name || curMeta.name); }
        } else {
          showLive(d);
        }
        return;
      }
      if (d.kind === 'hotline') {
        showResult({ name: d.label || d.name || d.number, statusText: '☎ ' + (d.number || 'Hotline'), caption: d.transcript || '', cid: '', number: d.number || '', isHotline: true, canCallAi: false });
        return;
      }
      if (d.answered === false || isBlocked || d.status === 'no_answer') {
        showResult({ name: d.name || d.label, statusText: isBlocked ? 'Blocked' : 'No answer', caption: d.error || d.transcript || '', cid: d.cid || curMeta.cid, number: d.number || curMeta.number, blocked: isBlocked, unavailable: isUnavail, canCallAi: !isBlocked && !isUnavail && !!d.canCallAi });
        return;
      }
      if (d.name) setHead(d.name, null);
      cs.dataset.transcript = d.transcript || '';
      if (cs.dataset.state === 'dial' || cs.dataset.state === 'ring') answer();
    }
    function answer() {
      if (!cs) return;
      clearTimers(); clearActiveBusy(); pendingLive = false;
      cs.dataset.state = 'live'; secs = 0; st('00:00');
      timer = scheduleEvery(() => { secs++; st(pad(secs / 60 | 0) + ':' + pad(secs % 60)); }, 1000);
      const words = (cs.dataset.transcript || '').split(/(?<=[.!?…])\s+/).filter(Boolean);
      const cap = $('.qt-cs-caption', cs);
      if (cap) words.forEach((w, i) => caps.push(schedule(() => { cap.textContent = '“' + words.slice(0, i + 1).join(' ') + '”'; }, 1200 + i * 2200)));
      if (row) { row.classList.add('is-done'); const rs = $('.qt-call-status', row); if (rs) rs.textContent = 'On call…'; }
    }
    function end(label) {
      if (!cs) return;
      clearTimers(); clearActiveBusy(); callGen++;
      if (liveCallId) cancelledCallIds.add(liveCallId);
      liveCallId = ''; pendingLive = false; cancelledPending = true; statusErrUntil = 0;
      clearActiveAttr();
      const msg = label || ('Call ended · ' + pad(secs / 60 | 0) + ':' + pad(secs % 60)); st(msg); cs.dataset.state = 'ended';
      setHidden($('[data-cs-live]', cs), true);
      if (row) { row.classList.add('is-done'); const rs = $('.qt-call-status', row); if (rs) rs.textContent = msg; const b = $('[data-act="opencall"]', row); if (b) b.remove(); }
      caps.push(schedule(() => { cs.dataset.state = 'off'; hideExtras(); }, 1300));
    }
    function close() {
      if (!cs) return;
      clearTimers(); clearActiveBusy(); callGen++;
      if (liveCallId) cancelledCallIds.add(liveCallId);
      liveCallId = ''; pendingLive = false; cancelledPending = true; statusErrUntil = 0;
      clearActiveAttr();
      hideExtras(); cs.dataset.state = 'off';
    }
    function restoreActive() {
      if (!cs || !cs.dataset.activeCall || isLockActive() || cs.dataset.state !== 'off') return false;
      const ac = parseJson(cs.dataset.activeCall, null);
      if (!isPlain(ac) || !ac.callId) return false;
      const turns = (Array.isArray(ac.turns) ? ac.turns : []).filter(isPlain);
      const maxT = finiteNum(ac.maxTurns) || 12;
      const aiTurns = turns.filter(t => String(t.by || '').toLowerCase() !== ownerId).length;
      const explicitLeft = finiteNum(ac.turnsLeft);
      const turnsLeft = explicitLeft != null ? Math.max(0, explicitLeft) : Math.max(0, maxT - aiTurns);
      if (!turns.length && turnsLeft > 0) {
        open(ac.name || ac.cid || 'Unknown', '', '', 'dial', null, { cid: ac.cid || '', live: true, timeoutMs: 35000 });
        liveCallId = String(ac.callId);
        pendingLive = true;
        return true;
      }
      handle({ live: true, callId: String(ac.callId), cid: ac.cid, name: ac.name, answered: true, ended: turnsLeft === 0, reason: turnsLeft === 0 ? 'turn_limit' : '', turns, turnsLeft }, { restore: true });
      return true;
    }
    return { open, answer, end, close, handle, sendTurn, cancelRemote, restoreActive, isLive: () => !!(liveCallId || pendingLive), liveId: () => liveCallId, meta: () => Object.assign({}, curMeta) };
  })();
  if (cs && cs.dataset.activeCall && !isLockActive()) {
    call.restoreActive();
  } else if (cs && cs.dataset.autoring) {
    schedule(() => call.open(cs.dataset.name, cs.dataset.ava, cs.dataset.transcript, 'ring', $$('.qt-call').pop(), { cid: cs.dataset.cid || '' }), 900);
  }

  // ---- alert banners
  $$('.qt-banner').forEach((b, i) => {
    schedule(() => { if (frame.dataset.dnd === '1' || ncHiddenWhileLocked()) return; b.classList.add('is-on'); buzz(); playSound('notify'); schedule(() => b.classList.remove('is-on'), 5200); }, 900 + i * 6000);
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
    const glitch = () => { frame.classList.add('qt-glitching'); schedule(() => frame.classList.remove('qt-glitching'), 700); schedule(glitch, R(3500, 9000)); };
    schedule(glitch, R(1500, 4000));
  }
  const gl = $('.qt-overlay-glitch'); if (gl) scheduleEvery(() => { gl.classList.add('is-visible'); schedule(() => gl.classList.remove('is-visible'), R(150, 600)); }, R(4000, 9000));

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
  let deadRaf = null;
  cleanupFns.push(() => { if (deadRaf !== null && typeof cancelAnimationFrame === 'function') { try { cancelAnimationFrame(deadRaf); } catch (e) {} deadRaf = null; } });
  function die(delay) {
    const d = $('.qt-dead'); if (!d || !fxT.includes('DEAD')) return;
    schedule(() => {
      d.classList.add('is-on');
      if (typeof requestAnimationFrame === 'function' && typeof cancelAnimationFrame === 'function') {
        deadRaf = requestAnimationFrame(() => { deadRaf = null; d.classList.add('is-vis'); });
      } else {
        schedule(() => d.classList.add('is-vis'), 16);
      }
    }, delay);
    d.onclick = () => { d.classList.remove('is-vis'); schedule(() => { d.classList.remove('is-on'); die(3500); }, 400); };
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
        if (side !== 'center') { dots = mk('div', 'qt-row qt-row--' + (side === 'right' ? 'right' : 'left')); const inner = mk('div', 'qt-dots'); for (let di = 0; di < 3; di++) inner.appendChild(mk('i')); dots.appendChild(inner); l.parentNode.insertBefore(dots, l); toBottom(); }
        await wait(side === 'right' ? R(700, 1200) : R(1200, 2200));
        if (dots) dots.remove(); l.classList.remove('is-hidden'); toBottom(); if (l.dataset.buzz === '1') { buzz(); playSound('receive'); }
        await wait(350);
      }
    }
    if (df) schedule(playDraft, 1200);
    die(df ? 8000 : 3000);
  }

  // ---- TXTT: typing indicator -> reveal messages -> loop (only while on screen)
  const toMs = (raw, fb) => { const n = parseInt(raw, 10); return (isFinite(n) && n >= 0) ? n : fb; };
  const inView = (el, sc) => { if (!el || !sc) return false; const a = el.getBoundingClientRect(), b = sc.getBoundingClientRect(); return a.bottom > b.top + 20 && a.top < b.bottom - 20 && b.height > 0; };
  function setTyping(row, speakerKey, avatar) {
    const own = speakerKey && speakerKey === ownerKey;
    row.classList.toggle('qt-row--right', !!own); row.classList.toggle('qt-row--left', !own);
    const av = $('[data-role="txtt-typing-avatar"]', row);
    if (av && avatar) { const u = safeImg(avatar); if (u) av.src = u; else clearImgSrc(av); }
    const ti = $('[data-role="txtt-typing-img"]', row); if (ti) ti.style.transform = own ? 'scaleX(-1)' : '';
  }
  function initBlock(block) {
    const row = $('[data-role="txtt-typing-row"]', block), anchor = $('[data-role="txtt-anchor"]', block) || block;
    const wraps = $$('[data-role="txtt-message"]', block); if (!row) return;
    const typingMs = toMs(block.dataset.typingMs, 1800), interMs = toMs(block.dataset.interMessageMs, 2200), lastMs = toMs(block.dataset.messageMs, 60000);
    const sKey = block.dataset.initialSpeakerKey || ownerKey, sAva = block.dataset.initialAvatarSrc || '';
    let timers = [], running = false;
    const clear = () => { timers.forEach(cancelTimer); timers = []; };
    const later = (fn, ms) => timers.push(schedule(fn, ms));
    function reset() { clear(); wraps.forEach(w => w.style.display = 'none'); row.style.display = 'flex'; block.insertBefore(row, block.firstChild); setTyping(row, sKey, sAva); }
    function step(i) {
      if (!running) return; wraps[i].style.display = 'block'; if (wraps[i].dataset.speakerKey !== ownerKey) buzz();
      const next = i + 1;
      if (next < wraps.length) { setTyping(row, wraps[next].dataset.speakerKey || '', wraps[next].dataset.avatarSrc || ''); row.style.display = 'flex'; wraps[i].parentNode.insertBefore(row, wraps[i].nextSibling); later(() => step(next), toMs(wraps[i].dataset.delayMs, interMs)); }
      else { row.style.display = 'none'; later(() => { if (!scroller || inView(block, scroller)) loop(); else { running = false; reset(); } }, toMs(wraps[i].dataset.delayMs, lastMs)); }
    }
    function loop() { reset(); running = true; if (!wraps.length) { later(() => { row.style.display = 'none'; later(loop, 30000); }, 30000); return; } later(() => { setTyping(row, wraps[0].dataset.speakerKey || '', wraps[0].dataset.avatarSrc || ''); step(0); }, typingMs); }
    function tick() { if (!scroller) return; const v = inView(anchor, scroller); if (v && !running) loop(); else if (!v && running) { running = false; reset(); } }
    if (scroller) { scroller.addEventListener('scroll', tick, { passive: true }); schedule(tick, 80); } else loop();
  }
  $$('.qt-txtt-block[data-txtt-id]').forEach(initBlock);

  toBottom(); schedule(toBottom, 250);
  if (!($('.qt-screen.is-active[data-screen="lock"]'))) {
    const hasScr = s => { if (!s || isAppDisabled(s)) return false; hydrateLazyScreen(s); return $$('.qt-screen').some(el => el.dataset.screen === s); };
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
      if (cur) mountLazyFrames(cur);
      if (cur && cur.dataset.screen) reportScreen(cur.dataset.screen);
    }
    syncAlertsOverlay();
    if ($('[data-mu-np][data-playing="1"]')) startMusicTick();
  }
  { const av = $('.qt-screen.is-active [data-autoview]'); if (av) schedule(() => { if (!isLockActive()) av.click(); }, 300); }
  if ($('.qt-screen.is-active[data-screen="chat"]')) startReveal();
  else if ($('.qt-screen.is-active[data-screen="lock"]')) { [400, 1500].forEach(t => schedule(buzz, t)); }
  try { parent.postMessage({ type: PHX.ready, id: PHX.id }, expectedParentOrigin() || '*'); } catch (e) {}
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

// Reusable UI primitives: accessible ? tooltips, progressive-disclosure groups,
// per-field reset buttons, settings diff counters, redraw state capture/restore,
// and WCAG contrast-aware ink selection. Zero imports to avoid circular graphs.

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

let _tipSeq = 0;
const _boundTips = new WeakMap();
const _boundDetails = new WeakMap();

/**
 * Render an accessible `?` tooltip button + popover (hover, focus, and tap/click).
 * Exposes `data-tip-text` for Studio Quick Search. Zero inline event handlers.
 */
export function tip(text, { example = '', cost = '', id = '', label = 'More info' } = {}) {
    const body = String(text == null ? '' : text).trim();
    const ex = String(example == null ? '' : example).trim();
    const cs = String(cost == null ? '' : cost).trim();
    const cleanId = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const popId = cleanId || `phx-tip-${++_tipSeq}`;
    const searchText = [body, ex, cs].filter(Boolean).join(' ');
    const aria = String(label || 'More info').trim() || 'More info';
    return `<span class="phx-tip" data-tip-wrap data-tip-text="${esc(searchText)}">`
        + `<button type="button" class="phx-tip-btn" data-tip-btn aria-label="${esc(aria)}" aria-expanded="false" aria-controls="${esc(popId)}" aria-describedby="${esc(popId)}">?</button>`
        + `<span class="phx-tip-pop" id="${esc(popId)}" role="tooltip" data-tip-pop hidden>`
        + `<span class="phx-tip-body">${esc(body)}</span>`
        + (ex ? `<span class="phx-tip-ex"><b>Example:</b> ${esc(ex)}</span>` : '')
        + (cs ? `<span class="phx-tip-cost"><b>Cost:</b> ${esc(cs)}</span>` : '')
        + `</span></span>`;
}

function positionTip(wrap, pop) {
    if (!wrap || !pop || typeof wrap.getBoundingClientRect !== 'function') return;
    const vw = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 0;
    const vh = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 0;
    if (!vw && !vh) return;
    const r = wrap.getBoundingClientRect();
    if (vw) {
        wrap.classList.toggle('is-right', r.left > vw * 0.6);
        wrap.classList.toggle('is-left', r.left < Math.min(140, vw * 0.3));
    }
    if (vh) wrap.classList.toggle('is-above', r.bottom > vh - 160 && r.top > 160);
}

/**
 * Bind delegated hover, keyboard-focus, tap/click, Escape, and outside-click
 * behavior for `.phx-tip` popovers inside `root`. Idempotent per `root`.
 */
export function bindTooltips(root) {
    if (!root || typeof root.addEventListener !== 'function') return { closeAll() {}, destroy() {} };
    if (_boundTips.has(root)) return _boundTips.get(root);
    const doc = root.ownerDocument || (typeof document !== 'undefined' ? document : null);
    let lastTouch = false;
    let wasConnected = root.isConnected === true;
    const syncConnected = () => { if (root.isConnected === true) wasConnected = true; };
    const checkDetached = () => {
        if (root.isConnected === true) { wasConnected = true; return false; }
        if (wasConnected && root.isConnected === false) { destroy(); return true; }
        return false;
    };

    const contains = (parent, node) => {
        if (!parent || !node) return false;
        if (parent === node) return true;
        return typeof parent.contains === 'function' ? parent.contains(node) : false;
    };
    const allWraps = () => (typeof root.querySelectorAll === 'function' ? Array.from(root.querySelectorAll('[data-tip-wrap]')) : []);

    const setOne = (wrap, open, pinned = false) => {
        if (!wrap) return;
        const btn = typeof wrap.querySelector === 'function' ? wrap.querySelector('[data-tip-btn]') : null;
        const pop = typeof wrap.querySelector === 'function' ? wrap.querySelector('[data-tip-pop]') : null;
        if (pop) pop.hidden = !open;
        if (btn && typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (wrap.classList) {
            wrap.classList.toggle('is-open', !!open);
            wrap.classList.toggle('is-pinned', !!(open && pinned));
        }
        if (open) positionTip(wrap, pop);
    };

    const closeAll = (except = null) => {
        let closed = false;
        for (const w of allWraps()) {
            if (w === except) continue;
            if (w.classList && w.classList.contains('is-open')) { setOne(w, false, false); closed = true; }
        }
        return closed;
    };

    const openOne = (wrap, pinned = false) => {
        closeAll(wrap);
        setOne(wrap, true, pinned);
    };

    const onPointerDown = e => { syncConnected(); lastTouch = !!(e && e.pointerType === 'touch'); };
    const onPointerOver = e => { syncConnected(); if (e && e.pointerType && e.pointerType !== 'touch') lastTouch = false; };
    const onClick = e => {
        syncConnected();
        const t = e && e.target;
        const btn = t && typeof t.closest === 'function' ? t.closest('[data-tip-btn]') : null;
        if (btn && contains(root, btn)) {
            if (typeof e.preventDefault === 'function') e.preventDefault();
            if (typeof e.stopPropagation === 'function') e.stopPropagation();
            const wrap = typeof btn.closest === 'function' ? btn.closest('[data-tip-wrap]') : null;
            if (!wrap) return;
            const isPinned = !!(wrap.classList && wrap.classList.contains('is-pinned'));
            if (isPinned) setOne(wrap, false, false);
            else openOne(wrap, true);
            return;
        }
        const pop = t && typeof t.closest === 'function' ? t.closest('[data-tip-pop]') : null;
        if (pop && contains(root, pop)) {
            if (typeof pop.closest === 'function' && pop.closest('label') && typeof e.preventDefault === 'function') e.preventDefault();
            return;
        }
        const inside = t && typeof t.closest === 'function' ? t.closest('[data-tip-wrap]') : null;
        if (!inside) closeAll();
    };
    const onMouseOver = e => {
        syncConnected();
        if (lastTouch) return;
        const t = e && e.target;
        const wrap = t && typeof t.closest === 'function' ? t.closest('[data-tip-wrap]') : null;
        if (!wrap || !contains(root, wrap)) return;
        const pinned = !!(wrap.classList && wrap.classList.contains('is-pinned'));
        openOne(wrap, pinned);
    };
    const onMouseOut = e => {
        const t = e && e.target;
        const wrap = t && typeof t.closest === 'function' ? t.closest('[data-tip-wrap]') : null;
        if (!wrap || !contains(root, wrap)) return;
        if (contains(wrap, e.relatedTarget)) return;
        if (wrap.classList && wrap.classList.contains('is-pinned')) return;
        if (doc && doc.activeElement && contains(wrap, doc.activeElement)) return;
        setOne(wrap, false, false);
    };
    const onFocusIn = e => {
        syncConnected();
        const t = e && e.target;
        const wrap = t && typeof t.closest === 'function' ? t.closest('[data-tip-wrap]') : null;
        if (!wrap || !contains(root, wrap)) return;
        const pinned = !!(wrap.classList && wrap.classList.contains('is-pinned'));
        openOne(wrap, pinned);
    };
    const onFocusOut = e => {
        const t = e && e.target;
        const wrap = t && typeof t.closest === 'function' ? t.closest('[data-tip-wrap]') : null;
        if (!wrap || !contains(root, wrap)) return;
        if (contains(wrap, e.relatedTarget)) return;
        if (wrap.classList && wrap.classList.contains('is-pinned')) return;
        setOne(wrap, false, false);
    };
    const onKeyDown = e => {
        if (!e || e.key !== 'Escape') return;
        if (checkDetached()) return;
        const ae = doc && doc.activeElement;
        const activeWrap = ae && typeof ae.closest === 'function' ? ae.closest('[data-tip-wrap]') : null;
        if (closeAll()) {
            if (typeof e.preventDefault === 'function') e.preventDefault();
            if (typeof e.stopPropagation === 'function') e.stopPropagation();
            if (activeWrap && contains(root, activeWrap)) {
                const btn = typeof activeWrap.querySelector === 'function' ? activeWrap.querySelector('[data-tip-btn]') : null;
                if (btn && btn !== ae && typeof btn.focus === 'function') btn.focus();
            }
        }
    };
    const onDocClick = e => {
        if (checkDetached()) return;
        const t = e && e.target;
        if (!t || !contains(root, t)) { closeAll(); return; }
        const inside = typeof t.closest === 'function' ? t.closest('[data-tip-wrap]') : null;
        if (!inside) closeAll();
    };

    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('pointerover', onPointerOver);
    root.addEventListener('click', onClick);
    root.addEventListener('mouseover', onMouseOver);
    root.addEventListener('mouseout', onMouseOut);
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    root.addEventListener('keydown', onKeyDown);
    if (doc && doc !== root && typeof doc.addEventListener === 'function') {
        doc.addEventListener('click', onDocClick);
        doc.addEventListener('keydown', onKeyDown);
    }

    function destroy() {
        closeAll();
        if (typeof root.removeEventListener === 'function') {
            root.removeEventListener('pointerdown', onPointerDown);
            root.removeEventListener('pointerover', onPointerOver);
            root.removeEventListener('click', onClick);
            root.removeEventListener('mouseover', onMouseOver);
            root.removeEventListener('mouseout', onMouseOut);
            root.removeEventListener('focusin', onFocusIn);
            root.removeEventListener('focusout', onFocusOut);
            root.removeEventListener('keydown', onKeyDown);
        }
        if (doc && doc !== root && typeof doc.removeEventListener === 'function') {
            doc.removeEventListener('click', onDocClick);
            doc.removeEventListener('keydown', onKeyDown);
        }
        _boundTips.delete(root);
    }

    const ctrl = { closeAll: () => closeAll(), destroy };
    _boundTips.set(root, ctrl);
    return ctrl;
}

function splitPath(path) {
    if (Array.isArray(path)) return path.map(String).filter(Boolean);
    if (typeof path !== 'string' || !path.trim()) return [];
    return path.trim().split('.').filter(Boolean);
}

/** Prototype-safe nested property read (works with plain objects and S() Proxy). */
export function getByPath(obj, path) {
    const parts = splitPath(path);
    if (!parts.length) return undefined;
    let cur = obj;
    for (const k of parts) {
        if (BAD_KEYS.has(k) || !cur || typeof cur !== 'object' || !hasOwn(cur, k)) return undefined;
        cur = cur[k];
    }
    return cur;
}

/** Prototype-safe nested property write. Returns true when written. */
export function setByPath(obj, path, value) {
    const parts = splitPath(path);
    if (!parts.length || !obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    if (parts.some(k => BAD_KEYS.has(k))) return false;
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        const k = parts[i];
        if (!hasOwn(cur, k) || !cur[k] || typeof cur[k] !== 'object' || Array.isArray(cur[k])) cur[k] = {};
        cur = cur[k];
        if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return false;
    }
    cur[parts[parts.length - 1]] = value;
    return true;
}

/** Order-independent deep equality for settings values (ignores internal `_` migration flags absent from `b`). */
export function valuesEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (a === undefined && b !== undefined) return false;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (!valuesEqual(a[i], b[i])) return false;
        return true;
    }
    if (!isPlain(a) || !isPlain(b)) return false;
    const kb = Object.keys(b).filter(k => !BAD_KEYS.has(k));
    const ka = Object.keys(a).filter(k => !BAD_KEYS.has(k) && !(k.startsWith('_') && !hasOwn(b, k)));
    if (ka.length !== kb.length) return false;
    for (const k of kb) {
        if (!hasOwn(a, k) || !valuesEqual(a[k], b[k])) return false;
    }
    return true;
}

/** True when `s` has a value at `path` that differs from `defaults`. */
export function isChanged(s, defaults, path) {
    const parts = splitPath(path);
    if (!parts.length || parts.some(k => BAD_KEYS.has(k))) return false;
    const cur = getByPath(s, parts);
    if (cur === undefined) return false;
    const def = getByPath(defaults, parts);
    return !valuesEqual(cur, def);
}

/** Count how many setting paths in `paths` differ from `defaults`. */
export function countChanged(s, defaults, paths) {
    if (!Array.isArray(paths) || !paths.length) return 0;
    let n = 0;
    for (const p of paths) if (isChanged(s, defaults, p)) n++;
    return n;
}

/**
 * Render a collapsible `<details class="phx-sec phx-adv" data-dkey="...">` group
 * showing a `· N changed` badge when `changed > 0`.
 */
export function advGroup(key, label, bodyHtml, { changed = 0, open = false, openMap = null, simple = false, hint = '' } = {}) {
    const k = String(key == null ? '' : key).trim();
    let isOpen = simple ? false : !!open;
    if (k && openMap instanceof Map && openMap.has(k)) isOpen = !!openMap.get(k);
    else if (k && !BAD_KEYS.has(k) && openMap && typeof openMap === 'object' && hasOwn(openMap, k)) isOpen = !!openMap[k];
    const n = Math.max(0, Math.floor(Number(changed) || 0));
    const cls = `phx-sec phx-adv${n > 0 ? ' has-changed' : ''}${simple ? ' is-simple' : ''}`;
    const badge = n > 0 ? ` <span class="phx-adv-badge" data-adv-changed="${n}">· ${n} changed</span>` : '';
    const hintHtml = hint ? ` <small class="phx-adv-hint">${esc(hint)}</small>` : '';
    return `<details class="${cls}" data-dkey="${esc(k)}"${simple ? ' data-adv-simple="1"' : ''}${isOpen ? ' open' : ''}>`
        + `<summary><span class="phx-adv-label">${esc(label || 'Advanced')}</span>${badge}${hintHtml}</summary>`
        + `<div class="phx-adv-body">${bodyHtml || ''}</div></details>`;
}

/** Update an existing `advGroup` `<details class="phx-adv">` changed-count badge in place. */
export function setAdvBadge(det, count) {
    if (!det) return;
    const n = Math.max(0, Math.floor(Number(count) || 0));
    if (det.classList) det.classList.toggle('has-changed', n > 0);
    const sm = Array.from(det.children || []).find(ch => String(ch.tagName || '').toUpperCase() === 'SUMMARY');
    if (!sm) return;
    const kids = Array.from(sm.children || []);
    let badge = kids.find(ch => ch.classList && ch.classList.contains('phx-adv-badge'));
    const doc = det.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (n > 0) {
        if (!badge && doc && typeof doc.createElement === 'function' && typeof sm.insertBefore === 'function') {
            badge = doc.createElement('span');
            badge.className = 'phx-adv-badge';
            const hint = kids.find(ch => ch.classList && ch.classList.contains('phx-adv-hint')) || null;
            sm.insertBefore(badge, hint);
        }
        if (badge) {
            if (badge.dataset) badge.dataset.advChanged = String(n);
            badge.textContent = `· ${n} changed`;
        }
    } else if (badge && typeof badge.remove === 'function') {
        badge.remove();
    }
}

/**
 * Render a keyboard-accessible per-field `↺` reset-to-default button.
 * Uses `data-sreset` so it never collides with character-wipe `data-reset` buttons.
 */
export function resetBtn(path, label = '') {
    const p = String(path == null ? '' : path).trim();
    const lb = String(label == null ? '' : label).trim();
    const title = lb ? `Reset ${lb} to default` : 'Reset to default';
    return `<button type="button" class="phx-reset" data-sreset="${esc(p)}" title="${esc(title)}" aria-label="${esc(title)}">↺</button>`;
}

function explicitDetailsKey(el) {
    const ds = el && el.dataset;
    if (ds) {
        if (ds.dkey) return String(ds.dkey);
        if (ds.key) return String(ds.key);
        if (ds.rid) return String(ds.rid);
    }
    if (el && el.id) return String(el.id);
    return '';
}

function detailsKey(el, idx, counts) {
    const ds = el && el.dataset;
    let base = '';
    if (ds && ds.dkey) base = 'd:' + ds.dkey;
    else if (ds && ds.key) base = 'k:' + ds.key;
    else if (ds && ds.rid) base = 'r:' + ds.rid;
    else if (el && el.id) base = 'i:' + el.id;
    else {
        const sm = el && typeof el.querySelector === 'function' ? el.querySelector('summary') : null;
        const txt = sm && sm.textContent ? String(sm.textContent).trim().replace(/\s+/g, ' ').slice(0, 60) : '';
        base = txt ? 's:' + txt : 'n:' + idx;
    }
    const occ = counts.get(base) || 0;
    counts.set(base, occ + 1);
    return occ ? `${base}#${occ}` : base;
}

function classString(el) {
    if (!el) return '';
    if (typeof el.className === 'string') return el.className;
    if (typeof el.getAttribute === 'function') return String(el.getAttribute('class') || '');
    if (el.className && typeof el.className.baseVal === 'string') return el.className.baseVal;
    return '';
}

function scrollKey(el, counts) {
    const ds = el && el.dataset;
    let base = '';
    if (ds && ds.scrollKey) base = 'sk:' + ds.scrollKey;
    else if (el && el.id) base = 'i:' + el.id;
    else {
        const tag = String((el && el.tagName) || 'EL').toLowerCase();
        const cls = classString(el).trim().split(/\s+/).filter(Boolean).sort().join('.');
        base = `c:${tag}.${cls}`;
    }
    const occ = counts.get(base) || 0;
    counts.set(base, occ + 1);
    return `${base}#${occ}`;
}

const FOCUS_ATTRS = ['data-focus-key', 'data-s', 'data-path', 'data-f', 'data-r', 'data-rto', 'data-rnever', 'data-ui', 'data-dkey', 'data-sreset', 'data-aperm', 'data-alim', 'data-wd', 'data-wd-hex', 'data-ae', 'data-cc-set', 'data-cc-optprice', 'data-cc-optint', 'data-cc-temp', 'data-cc-tier', 'data-th-path', 'data-th-hex', 'data-th-range', 'data-th-icon-url', 'data-th-icon-sel', 'data-th-list', 'data-th-reset', 'data-th-pack', 'data-th-scope', 'data-th-screen', 'data-th-act', 'data-pl-th', 'data-pl-th-hex', 'data-pl-treset', 'data-pl-act', 'data-pl-dev', 'data-pl-home', 'data-pl-widget', 'data-su-pack', 'data-alv', 'data-alv-clear', 'data-wx-f', 'data-wx-act', 'data-wx-clr', 'data-wx-edit', 'data-wx-unpin', 'data-wxc-f', 'data-wxc-act', 'data-wxc-clr', 'data-wxc-edit', 'data-wxc-del', 'data-hl-f', 'data-hl-act', 'data-hl-clr', 'data-hl-sel', 'data-hl-del', 'data-hl-reveal', 'data-hl-toggle', 'data-imm-tab', 'data-sn-f', 'data-sn-opt', 'data-sn-act', 'data-sn-bypass', 'data-sn-lock', 'data-sn-caught', 'data-sn-clr', 'data-bn-f', 'data-bn-ch', 'data-bn-kn', 'data-bn-act', 'data-bn-clr', 'data-bn-sel', 'data-bn-use', 'data-bn-toggle', 'data-bn-reveal', 'data-bn-del', 'data-al-f', 'data-al-tg', 'data-al-filter', 'data-al-act', 'data-al-dismiss', 'data-al-clear', 'data-al-reveal', 'data-al-del', 'data-cl-f', 'data-cl-filter', 'data-cl-act', 'data-cl-clr', 'data-cl-sel', 'data-cl-solve', 'data-cl-unlink', 'data-cl-reveal', 'data-cl-del', 'data-oi-tab', 'data-oi-owner', 'data-oi-val', 'data-oi-inherit', 'data-oi-fill', 'data-oi-fill-shared', 'data-la-app', 'data-sr-tab', 'data-sr-ef', 'data-sr-esec', 'data-sr-eopt', 'data-sr-emedia', 'data-sr-if', 'data-sr-isec', 'data-sr-iopt', 'data-sr-imedia', 'data-sr-act', 'data-ealert', 'data-cb-sender', 'data-cb-mode', 'data-cb-recipient', 'data-nr', 'data-nr-field', 'data-nr-enabled', 'data-nr-act', 'data-nr-fill', 'data-nr-ptab', 'data-ob-step', 'data-ob-act', 'data-ob-s', 'data-ob-preset', 'data-ob-jump', 'data-ob-tab', 'data-ob-chat', 'data-ob-sec', 'data-ob-opt', 'data-ob-noprompt', 'data-ob-clk', 'data-ob-pov', 'data-ob-povlock', 'data-ob-fs', 'data-ob-oa', 'name'];
const attrToDataset = attr => attr.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
function readAttr(el, attr) {
    if (!el) return '';
    if (attr === 'id') return el.id ? String(el.id) : '';
    if (attr === 'name') return el.name ? String(el.name) : (typeof el.getAttribute === 'function' ? String(el.getAttribute('name') || '') : '');
    if (typeof el.getAttribute === 'function') {
        const v = el.getAttribute(attr);
        if (v != null && v !== '') return String(v);
    }
    if (attr.startsWith('data-') && el.dataset) {
        const dk = attrToDataset(attr);
        if (el.dataset[dk] != null && el.dataset[dk] !== '') return String(el.dataset[dk]);
    }
    return '';
}

function focusLocator(root, el, allNodes = null) {
    if (el === root) return { kind: 'root' };
    if (el.id) return { kind: 'id', value: String(el.id) };
    const all = allNodes || (typeof root.querySelectorAll === 'function' ? Array.from(root.querySelectorAll('*')) : []);
    for (const attr of FOCUS_ATTRS) {
        const val = readAttr(el, attr);
        if (!val) continue;
        const matches = all.filter(n => readAttr(n, attr) === val);
        const idx = Math.max(0, matches.indexOf(el));
        return { kind: 'attr', attr, value: val, idx };
    }
    const tag = String(el.tagName || '').toUpperCase();
    const cls = classString(el).trim();
    const matches = all.filter(n => String(n.tagName || '').toUpperCase() === tag && classString(n).trim() === cls);
    const idx = matches.indexOf(el);
    return idx >= 0 ? { kind: 'tag', tag, cls, idx } : null;
}

function findFocused(root, loc, allNodes = null) {
    if (!loc) return null;
    if (loc.kind === 'root') return root;
    const all = allNodes || (typeof root.querySelectorAll === 'function' ? Array.from(root.querySelectorAll('*')) : []);
    if (loc.kind === 'id') return all.find(n => String(n.id || '') === loc.value) || null;
    if (loc.kind === 'attr') {
        const matches = all.filter(n => readAttr(n, loc.attr) === loc.value);
        return matches[loc.idx || 0] || null;
    }
    if (loc.kind === 'tag') {
        const matches = all.filter(n => String(n.tagName || '').toUpperCase() === loc.tag && classString(n).trim() === loc.cls);
        return matches[loc.idx || 0] || null;
    }
    return null;
}

/** Capture `<details>` open state, scroll offsets, and focused element + selection range. */
export function captureUiState(root) {
    if (!root) return null;
    const details = Object.create(null);
    const dCounts = new Map();
    const dList = typeof root.querySelectorAll === 'function' ? Array.from(root.querySelectorAll('details')) : [];
    dList.forEach((el, i) => { details[detailsKey(el, i, dCounts)] = !!el.open; });

    const scroll = { rootTop: Number(root.scrollTop) || 0, rootLeft: Number(root.scrollLeft) || 0, items: Object.create(null) };
    const sCounts = new Map();
    const all = typeof root.querySelectorAll === 'function' ? Array.from(root.querySelectorAll('*')) : [];
    for (const el of all) {
        const key = scrollKey(el, sCounts);
        const top = Number(el.scrollTop) || 0;
        const left = Number(el.scrollLeft) || 0;
        if (top > 0 || left > 0) scroll.items[key] = { top, left };
    }

    let focus = null;
    const doc = root.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const ae = doc && doc.activeElement;
    const inRoot = !!(ae && (ae === root || (typeof root.contains === 'function' ? root.contains(ae) : all.includes(ae))));
    if (inRoot) {
        const loc = focusLocator(root, ae, all);
        if (loc) {
            focus = { loc, start: null, end: null, dir: undefined };
            try {
                if (typeof ae.selectionStart === 'number' && typeof ae.selectionEnd === 'number') {
                    focus.start = ae.selectionStart;
                    focus.end = ae.selectionEnd;
                    if (typeof ae.selectionDirection === 'string') focus.dir = ae.selectionDirection;
                }
            } catch (e) { /* inputs such as type="number" throw on selectionStart */ }
        }
    }
    return { details, scroll, focus };
}

/** Restore a snapshot previously produced by `captureUiState(root)`. */
export function restoreUiState(root, snap) {
    if (!root || !snap || typeof snap !== 'object') return false;
    if (snap.details && typeof root.querySelectorAll === 'function') {
        const dCounts = new Map();
        const dList = Array.from(root.querySelectorAll('details'));
        dList.forEach((el, i) => {
            const k = detailsKey(el, i, dCounts);
            if (hasOwn(snap.details, k)) el.open = !!snap.details[k];
        });
    }
    let allNodes = null;
    if (snap.scroll) {
        if (typeof snap.scroll.rootTop === 'number') root.scrollTop = snap.scroll.rootTop;
        if (typeof snap.scroll.rootLeft === 'number') root.scrollLeft = snap.scroll.rootLeft;
        const items = snap.scroll.items;
        if (items && typeof root.querySelectorAll === 'function' && Object.keys(items).length) {
            const sCounts = new Map();
            allNodes = Array.from(root.querySelectorAll('*'));
            for (const el of allNodes) {
                const k = scrollKey(el, sCounts);
                if (hasOwn(items, k)) {
                    el.scrollTop = items[k].top;
                    el.scrollLeft = items[k].left;
                }
            }
        }
    }
    if (snap.focus && snap.focus.loc) {
        const el = findFocused(root, snap.focus.loc, allNodes);
        if (el && typeof el.focus === 'function') {
            try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) { /* ignore */ } }
            if (typeof snap.focus.start === 'number' && typeof snap.focus.end === 'number' && typeof el.setSelectionRange === 'function') {
                try {
                    const max = typeof el.value === 'string' ? el.value.length : Infinity;
                    const s = Math.max(0, Math.min(max, snap.focus.start));
                    const e = Math.max(s, Math.min(max, snap.focus.end));
                    if (snap.focus.dir) el.setSelectionRange(s, e, snap.focus.dir);
                    else el.setSelectionRange(s, e);
                } catch (err) { /* ignore unsupported input types */ }
            }
        }
    }
    return true;
}

/**
 * Remember `<details>` open/closed toggles (by data-dkey / data-key / data-rid / id)
 * into a Map or plain object. Idempotent per `root`.
 */
export function bindDetailsMemory(root, map = null, { apply = false } = {}) {
    const store = map || Object.create(null);
    const read = (m, k) => {
        if (m instanceof Map) return m.has(k) ? m.get(k) : undefined;
        return !BAD_KEYS.has(k) && hasOwn(m, k) ? m[k] : undefined;
    };
    const write = (m, k, v) => {
        if (m instanceof Map) m.set(k, v);
        else if (!BAD_KEYS.has(k) && m && typeof m === 'object') m[k] = v;
    };
    const applyAll = m => {
        if (!root || typeof root.querySelectorAll !== 'function') return;
        for (const el of Array.from(root.querySelectorAll('details'))) {
            const k = explicitDetailsKey(el);
            if (!k) continue;
            const v = read(m, k);
            if (v !== undefined) el.open = !!v;
        }
    };
    if (!root || typeof root.addEventListener !== 'function') return { map: store, destroy() {} };
    const existing = _boundDetails.get(root);
    if (existing) {
        if (map) existing.setMap(map);
        if (apply) applyAll(existing.getMap());
        return existing.ctrl;
    }
    let current = store;
    const onToggle = e => {
        const el = e && e.target;
        if (!el || String(el.tagName || '').toUpperCase() !== 'DETAILS') return;
        const k = explicitDetailsKey(el);
        if (!k) return;
        write(current, k, !!el.open);
    };
    root.addEventListener('toggle', onToggle, true);
    if (apply) applyAll(current);
    const ctrl = {
        get map() { return current; },
        destroy() {
            if (typeof root.removeEventListener === 'function') root.removeEventListener('toggle', onToggle, true);
            _boundDetails.delete(root);
        },
    };
    _boundDetails.set(root, { ctrl, setMap: m => { current = m; }, getMap: () => current });
    return ctrl;
}

/** Parse hex, rgb(a), hsl(a), or 'white'/'black' into `{ r, g, b, a }`, or null when unparseable. */
export function parseColor(input) {
    const s = String(input == null ? '' : input).trim();
    if (!s) return null;
    const low = s.toLowerCase();
    if (low === 'white') return { r: 255, g: 255, b: 255, a: 1 };
    if (low === 'black') return { r: 0, g: 0, b: 0, a: 1 };
    const hm = /^#?([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
    if (hm) {
        let h = hm[1];
        if (h.length === 3 || h.length === 4) h = h.split('').map(c => c + c).join('');
        const r = parseInt(h.slice(0, 2), 16);
        const g = parseInt(h.slice(2, 4), 16);
        const b = parseInt(h.slice(4, 6), 16);
        const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
        return { r, g, b, a };
    }
    const rm = /^rgba?\(\s*([\d.]+)(%?)\s*[, ]\s*([\d.]+)(%?)\s*[, ]\s*([\d.]+)(%?)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i.exec(s);
    if (rm) {
        const ch = (v, pct) => Math.max(0, Math.min(255, pct ? (Number(v) / 100) * 255 : Number(v)));
        const r = ch(rm[1], rm[2]), g = ch(rm[3], rm[4]), b = ch(rm[5], rm[6]);
        const a = rm[7] == null ? 1 : Math.max(0, Math.min(1, rm[8] ? Number(rm[7]) / 100 : Number(rm[7])));
        if (![r, g, b, a].every(Number.isFinite)) return null;
        return { r, g, b, a };
    }
    const lm = /^hsla?\(\s*([+-]?[\d.]+)(?:deg)?\s*[, ]\s*([\d.]+)%\s*[, ]\s*([\d.]+)%(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i.exec(s);
    if (lm) {
        const rawH = Number(lm[1]);
        const sat = Math.max(0, Math.min(100, Number(lm[2]))) / 100;
        const lit = Math.max(0, Math.min(100, Number(lm[3]))) / 100;
        const a = lm[4] == null ? 1 : Math.max(0, Math.min(1, lm[5] ? Number(lm[4]) / 100 : Number(lm[4])));
        if (![rawH, sat, lit, a].every(Number.isFinite)) return null;
        const h = ((rawH % 360) + 360) % 360;
        const c = (1 - Math.abs(2 * lit - 1)) * sat;
        const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
        const m = lit - c / 2;
        let r1 = 0, g1 = 0, b1 = 0;
        if (h < 60) [r1, g1, b1] = [c, x, 0];
        else if (h < 120) [r1, g1, b1] = [x, c, 0];
        else if (h < 180) [r1, g1, b1] = [0, c, x];
        else if (h < 240) [r1, g1, b1] = [0, x, c];
        else if (h < 300) [r1, g1, b1] = [x, 0, c];
        else [r1, g1, b1] = [c, 0, x];
        return { r: Math.round((r1 + m) * 255), g: Math.round((g1 + m) * 255), b: Math.round((b1 + m) * 255), a };
    }
    return null;
}

function relLum({ r, g, b }) {
    const lin = v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const contrastRatio = (l1, l2) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

/**
 * Pick the higher-contrast text color (`dark` or `light`) for a hex, rgb(a), or hsl(a) background.
 * Optionally composites translucent colors over `backdrop`. Returns `fallback` (default `light`) when unparseable.
 */
export function contrastInk(hex, { light = '#fafdff', dark = '#111827', backdrop = null, fallback = undefined } = {}) {
    const fg = parseColor(hex);
    if (!fg) return fallback !== undefined ? fallback : light;
    let rgb = fg;
    if (fg.a < 1 && backdrop) {
        const bg = parseColor(backdrop);
        if (bg) {
            rgb = {
                r: fg.r * fg.a + bg.r * (1 - fg.a),
                g: fg.g * fg.a + bg.g * (1 - fg.a),
                b: fg.b * fg.a + bg.b * (1 - fg.a),
                a: 1,
            };
        }
    }
    const lBg = relLum(rgb);
    const lLight = relLum(parseColor(light) || { r: 255, g: 255, b: 255 });
    const lDark = relLum(parseColor(dark) || { r: 17, g: 24, b: 39 });
    return contrastRatio(lBg, lDark) >= contrastRatio(lBg, lLight) ? dark : light;
}

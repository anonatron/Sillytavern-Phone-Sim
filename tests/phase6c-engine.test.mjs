import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createEngine, CUSTOM_APP_CSP, CUSTOM_APP_CSP_FONTS } from '../src/engine.js';
import { PHONE_CSS_FN } from '../src/phone-css.js';
import { APPS_CSS } from '../src/phone-apps-css.js';
import { iframeMain } from '../src/phone-runtime.js';

/* ---------------- Compact HTML mini-DOM + VM harness ---------------- */

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const unesc = s => String(s || '')
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
const toKebab = k => k.replace(/([A-Z])/g, '-$1').toLowerCase();

function makeClassList(el) {
    const set = () => new Set(String(el._attrs.get('class') || '').split(/\s+/).filter(Boolean));
    const save = s => el._attrs.set('class', [...s].join(' '));
    return {
        add(...xs) { const s = set(); xs.filter(Boolean).forEach(x => s.add(x)); save(s); },
        remove(...xs) { const s = set(); xs.forEach(x => s.delete(x)); save(s); },
        contains(x) { return set().has(x); },
        toggle(x, force) {
            const s = set();
            const on = force === undefined ? !s.has(x) : !!force;
            if (on) s.add(x); else s.delete(x);
            save(s);
            return on;
        },
    };
}

function makeDataset(el) {
    return new Proxy({}, {
        get(_, prop) {
            if (typeof prop !== 'string') return undefined;
            const k = 'data-' + toKebab(prop);
            return el._attrs.has(k) ? el._attrs.get(k) : undefined;
        },
        set(_, prop, val) {
            if (typeof prop === 'string') el._attrs.set('data-' + toKebab(prop), String(val));
            return true;
        },
        deleteProperty(_, prop) {
            if (typeof prop === 'string') el._attrs.delete('data-' + toKebab(prop));
            return true;
        },
        has(_, prop) {
            return typeof prop === 'string' && el._attrs.has('data-' + toKebab(prop));
        },
    });
}

function matchSimple(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    let rest = sel.trim();
    if (!rest) return false;
    const tagM = /^([a-zA-Z0-9_-]+)/.exec(rest);
    if (tagM) {
        if (el.tagName !== tagM[1].toUpperCase()) return false;
        rest = rest.slice(tagM[0].length);
    }
    while (rest.length) {
        if (rest.startsWith('.')) {
            const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
            if (!m || !el.classList.contains(m[1])) return false;
            rest = rest.slice(m[0].length);
        } else if (rest.startsWith('[')) {
            const m = /^\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest);
            if (!m) return false;
            const attr = m[1].toLowerCase();
            if (!el._attrs.has(attr)) return false;
            if (m[2] !== undefined || m[3] !== undefined || m[4] !== undefined) {
                const want = m[2] ?? m[3] ?? m[4];
                if (el._attrs.get(attr) !== want) return false;
            }
            rest = rest.slice(m[0].length);
        } else if (rest.startsWith(':not(')) {
            const end = rest.indexOf(')');
            if (end < 0) return false;
            if (matchSimple(el, rest.slice(5, end))) return false;
            rest = rest.slice(end + 1);
        } else {
            return false;
        }
    }
    return true;
}

function matchOne(el, selector) {
    const parts = selector.trim().split(/\s+/);
    let idx = parts.length - 1;
    if (!matchSimple(el, parts[idx])) return false;
    let cur = el.parentNode;
    idx--;
    while (idx >= 0) {
        if (parts[idx] === '>') {
            idx--;
            if (!cur || !matchSimple(cur, parts[idx])) return false;
            cur = cur.parentNode;
            idx--;
        } else {
            while (cur && !matchSimple(cur, parts[idx])) cur = cur.parentNode;
            if (!cur) return false;
            cur = cur.parentNode;
            idx--;
        }
    }
    return true;
}

function matchSel(el, selector) {
    return selector.split(',').some(s => matchOne(el, s));
}

class MiniNode {
    constructor(tag, doc, { isFragment = false, isText = false, text = '' } = {}) {
        this.ownerDocument = doc;
        this.nodeType = isText ? 3 : (isFragment ? 11 : 1);
        this.tagName = isText ? '#text' : (isFragment ? '#fragment' : tag.toUpperCase());
        this._text = text;
        this._attrs = new Map();
        this.children = [];
        this.parentNode = null;
        this.style = { setProperty() {} };
        this.hidden = false;
        this.disabled = false;
        this.checked = false;
        this.selected = false;
        this.open = false;
        this._value = undefined;
        this._srcdoc = '';
        this._srcdocAttrSets = 0;
        this._srcdocPropSets = 0;
        this._listeners = new Map();
        if (this.nodeType === 1) {
            this.classList = makeClassList(this);
            this.dataset = makeDataset(this);
            if (this.tagName === 'TEMPLATE' && doc && doc._inertTemplates) {
                this.content = new MiniNode('#fragment', doc, { isFragment: true });
            }
        }
    }
    get srcdoc() { return this._srcdoc; }
    set srcdoc(v) {
        this._srcdocPropSets++;
        this._srcdoc = String(v ?? '');
        this._attrs.set('srcdoc', this._srcdoc);
    }
    get className() { return this._attrs.get('class') || ''; }
    set className(v) { this._attrs.set('class', String(v || '')); }
    get type() { return this._attrs.get('type') || ''; }
    set type(v) { this._attrs.set('type', String(v || '')); }
    get value() {
        if (this.tagName === 'SELECT') {
            if (this._value !== undefined) return this._value;
            const opts = this.children.filter(c => c.tagName === 'OPTION');
            const sel = opts.find(o => o.selected) || opts[0];
            return sel ? sel.value : '';
        }
        if (this.tagName === 'TEXTAREA') return this._value !== undefined ? this._value : this.textContent;
        if (this._value !== undefined) return this._value;
        return this._attrs.has('value') ? this._attrs.get('value') : '';
    }
    set value(v) {
        this._value = String(v == null ? '' : v);
        if (this.tagName === 'SELECT') {
            this.children.filter(c => c.tagName === 'OPTION').forEach(o => { o.selected = o.value === this._value; });
        }
    }
    get textContent() {
        if (this.nodeType === 3) return this._text;
        return this.children.map(c => c.textContent).join('');
    }
    set textContent(v) {
        if (this.nodeType === 3) { this._text = String(v ?? ''); return; }
        this.children.forEach(c => { c.parentNode = null; });
        this.children = [];
        const s = String(v ?? '');
        if (s) this.appendChild(new MiniNode('#text', this.ownerDocument, { isText: true, text: s }));
    }
    get nextElementSibling() {
        if (!this.parentNode) return null;
        const arr = this.parentNode.children;
        for (let i = arr.indexOf(this) + 1; i < arr.length; i++) if (arr[i].nodeType === 1) return arr[i];
        return null;
    }
    get firstChild() { return this.children[0] || null; }
    setAttribute(k, v) {
        const lk = String(k).toLowerCase();
        const sv = String(v ?? '');
        this._attrs.set(lk, sv);
        if (lk === 'hidden') this.hidden = true;
        if (lk === 'disabled') this.disabled = true;
        if (lk === 'checked') this.checked = true;
        if (lk === 'selected') this.selected = true;
        if (lk === 'open') this.open = true;
        if (lk === 'srcdoc') { this._srcdocAttrSets++; this._srcdoc = sv; }
    }
    getAttribute(k) {
        const lk = String(k).toLowerCase();
        return this._attrs.has(lk) ? this._attrs.get(lk) : null;
    }
    hasAttribute(k) { return this._attrs.has(String(k).toLowerCase()); }
    removeAttribute(k) {
        const lk = String(k).toLowerCase();
        this._attrs.delete(lk);
        if (lk === 'hidden') this.hidden = false;
        if (lk === 'disabled') this.disabled = false;
        if (lk === 'checked') this.checked = false;
        if (lk === 'selected') this.selected = false;
    }
    appendChild(node) {
        if (node.nodeType === 11) {
            const kids = node.children.slice();
            node.children = [];
            kids.forEach(k => this.appendChild(k));
            return node;
        }
        if (node.parentNode) node.remove();
        node.parentNode = this;
        this.children.push(node);
        return node;
    }
    insertBefore(node, ref) {
        if (!ref) return this.appendChild(node);
        const idx = this.children.indexOf(ref);
        if (idx < 0) return this.appendChild(node);
        if (node.nodeType === 11) {
            const kids = node.children.slice();
            node.children = [];
            kids.forEach((k, i) => { k.parentNode = this; this.children.splice(idx + i, 0, k); });
            return node;
        }
        if (node.parentNode) node.remove();
        node.parentNode = this;
        this.children.splice(idx, 0, node);
        return node;
    }
    replaceChildren(...nodes) {
        this.children.forEach(c => { c.parentNode = null; });
        this.children = [];
        nodes.forEach(n => this.appendChild(n));
    }
    remove() {
        if (!this.parentNode) return;
        const i = this.parentNode.children.indexOf(this);
        if (i >= 0) this.parentNode.children.splice(i, 1);
        this.parentNode = null;
    }
    contains(other) {
        for (let c = other; c; c = c.parentNode) if (c === this) return true;
        return false;
    }
    closest(sel) {
        for (let c = this; c && c.nodeType === 1; c = c.parentNode) if (matchSel(c, sel)) return c;
        return null;
    }
    querySelectorAll(sel) {
        const out = [];
        const walk = n => {
            for (const ch of n.children) {
                if (ch.nodeType !== 1) continue;
                if (matchSel(ch, sel)) out.push(ch);
                walk(ch);
            }
        };
        walk(this);
        return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(tp, fn) {
        if (!this._listeners.has(tp)) this._listeners.set(tp, []);
        this._listeners.get(tp).push(fn);
    }
    dispatchEvent(ev) {
        const e = Object.assign({
            target: this, isTrusted: true, _stopped: false,
            preventDefault() {},
            stopPropagation() { this._stopped = true; },
        }, ev);
        for (let c = this; c; c = c.parentNode) {
            const fns = (c._listeners && c._listeners.get(e.type)) || [];
            for (const fn of fns.slice()) fn(e);
            if (e._stopped) return true;
        }
        if (this.ownerDocument && this !== this.ownerDocument) {
            const dfns = this.ownerDocument._listeners.get(e.type) || [];
            for (const fn of dfns.slice()) fn(e);
        }
        return true;
    }
    click() { this.dispatchEvent({ type: 'click' }); }
    focus() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 200, height: 100, bottom: 100, right: 200 }; }
}

function parseHtml(html, { inertTemplates = true } = {}) {
    const doc = {
        _inertTemplates: inertTemplates,
        _listeners: new Map(),
        documentElement: { style: { setProperty() {} } },
        createElement(tag) { return new MiniNode(tag, doc); },
        addEventListener(tp, fn) {
            if (!doc._listeners.has(tp)) doc._listeners.set(tp, []);
            doc._listeners.get(tp).push(fn);
        },
        querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
        querySelector(sel) { return doc.body.querySelector(sel); },
    };
    doc.body = new MiniNode('body', doc);
    const stack = [doc.body];
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^\s"'=<>`]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)/g;
    const attrRe = /([^\s"'=<>`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m;
    while ((m = tokenRe.exec(html))) {
        if (m[0].startsWith('<!--')) continue;
        if (m[1]) {
            const closeTag = m[1].toUpperCase();
            const topTagOf = n => (n.nodeType === 11 ? n._tplTag : n.tagName);
            for (let i = stack.length - 1; i >= 1; i--) {
                if (topTagOf(stack[i]) === closeTag) { stack.length = i; break; }
            }
        } else if (m[2]) {
            const tag = m[2].toLowerCase();
            const el = new MiniNode(tag, doc);
            let am;
            attrRe.lastIndex = 0;
            while ((am = attrRe.exec(m[3] || ''))) {
                const val = am[2] !== undefined ? unesc(am[2]) : (am[3] !== undefined ? unesc(am[3]) : (am[4] !== undefined ? unesc(am[4]) : ''));
                el.setAttribute(am[1], val);
            }
            stack[stack.length - 1].appendChild(el);
            if (!m[4] && !VOID_TAGS.has(tag)) {
                if (el.content) { el.content._tplTag = 'TEMPLATE'; stack.push(el.content); }
                else stack.push(el);
            }
        } else if (m[5]) {
            stack[stack.length - 1].appendChild(new MiniNode('#text', doc, { isText: true, text: unesc(m[5]) }));
        }
    }
    return doc;
}

function bootRuntime(html, { origin = 'https://st.local', sounds = false, inertTemplates = true } = {}) {
    const doc = parseHtml(html, { inertTemplates });
    const posted = [];
    const winListeners = new Map();
    const winListenerOpts = new Map();
    const timers = new Map();
    const intervals = new Map();
    let nextId = 1;
    const parent = { postMessage(msg, target) { posted.push({ msg, target }); } };
    function FakeAudioContext() {
        this.state = 'running';
        this.currentTime = 0;
        this.destination = {};
        this.createOscillator = () => ({ frequency: { setValueAtTime() {} }, connect() {}, start() {}, stop() {} });
        this.createGain = () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} });
        this.close = () => { this.state = 'closed'; return Promise.resolve(); };
    }
    const win = {
        origin,
        __PHX__: { ready: 'phx_iframe_ready', id: 'f1', sounds, tld: '.com' },
        AudioContext: FakeAudioContext,
        addEventListener(tp, fn, opts) {
            if (!winListeners.has(tp)) winListeners.set(tp, []);
            if (!winListenerOpts.has(tp)) winListenerOpts.set(tp, []);
            winListeners.get(tp).push({ fn, once: !!(opts && typeof opts === 'object' && opts.once) });
            winListenerOpts.get(tp).push(opts);
        },
    };
    const sandbox = {
        window: win, document: doc, parent,
        location: { origin, href: origin + '/' },
        Event: function Event(type) { this.type = type; },
        setTimeout(fn, ms) { const id = nextId++; timers.set(id, { fn, ms }); return id; },
        clearTimeout(id) { timers.delete(id); },
        setInterval(fn, ms) { const id = nextId++; intervals.set(id, { fn, ms }); return id; },
        clearInterval(id) { intervals.delete(id); },
        Promise, Set, Map, WeakMap, Array, Object, String, Number, Math, JSON, RegExp, Date, isFinite, parseInt,
        navigator: {},
    };
    vm.runInNewContext(`(${iframeMain.toString()})()`, sandbox);
    const fireWin = (tp, ev) => {
        const list = winListeners.get(tp) || [];
        for (const rec of list.slice()) {
            if (rec.once) {
                const idx = list.indexOf(rec);
                if (idx >= 0) list.splice(idx, 1);
            }
            rec.fn(ev);
        }
    };
    return {
        doc, posted, timers, intervals, parent, winListenerOpts,
        msgs: () => posted.map(p => p.msg).filter(m => m && m.phx),
        clearMsgs: () => { posted.length = 0; },
        sendFrom: (data, { source = parent, evOrigin = origin } = {}) => fireWin('message', { data, source, origin: evOrigin }),
        firePagehide: () => fireWin('pagehide', { type: 'pagehide' }),
        tickIntervals: (times = 1) => {
            for (let t = 0; t < times; t++) for (const rec of [...intervals.values()]) rec.fn();
        },
    };
}

function baseStory(overrides = {}) {
    return {
        clock: { day: 3, date: '2026-10-12', time: '14:30' },
        characters: [
            { id: 'alice', name: 'Alice', handle: 'alice', rel: { bob: 'friend', cara: 'friend' }, num: { bob: true, cara: true } },
            { id: 'bob', name: 'Bob', handle: 'bobby', rel: { alice: 'friend' }, num: { alice: true } },
            { id: 'cara', name: 'Cara', handle: 'cara', rel: { alice: 'friend' }, num: { alice: true } },
            { id: 'dana', name: 'Dana', handle: 'dana', rel: {}, num: {} },
        ],
        groups: [{ name: 'Crew', members: ['alice', 'bob', 'cara'] }],
        apps: [
            { id: 'chats', label: 'Messages', icon: '💬', type: 'chats', color: '#34c759' },
            { id: 'contacts', label: 'Contacts', icon: '👤', type: 'contacts', color: '#0a84ff' },
            { id: 'phone', label: 'Phone', icon: '📞', type: 'phone', color: '#30d158' },
            { id: 'social', label: 'Social', icon: '📸', type: 'social', color: '#ec4899' },
            { id: 'forum', label: 'Forum', icon: '💬', type: 'forum', color: '#ff4500' },
            { id: 'mail', label: 'Mail', icon: '✉️', type: 'mail', color: '#0b57d0' },
            { id: 'notes', label: 'Notes', icon: '📝', type: 'notes', color: '#d97706' },
            { id: 'gallery', label: 'Photos', icon: '🖼️', type: 'gallery', color: '#0a84ff' },
            { id: 'camera', label: 'Camera', icon: '📷', type: 'camera', color: '#64748b' },
            { id: 'calendar', label: 'Calendar', icon: '📅', type: 'calendar', color: '#ef4444' },
            { id: 'weather', label: 'Weather', icon: '🌤️', type: 'weather', color: '#0ea5e9' },
            { id: 'settings', label: 'Settings', icon: '⚙️', type: 'settings', color: '#64748b' },
            { id: 'wallet', label: 'Wallet', icon: '💳', type: 'wallet', color: '#10b981' },
            { id: 'maps', label: 'Maps', icon: '🗺️', type: 'maps', color: '#22c55e' },
            { id: 'voicememos', label: 'Voice Memos', icon: '🎙️', type: 'voicememos', color: '#ef4444' },
            { id: 'music', label: 'Music', icon: '🎵', type: 'music', color: '#a855f7' },
            { id: 'clock', label: 'Clock', icon: '⏰', type: 'clock', color: '#f59e0b' },
        ],
        ...overrides,
    };
}

function makeThread(eng, body = '[bob] 14:20** Hey there', owner = 'alice') {
    return eng.parseThread(`[[PHONE:${owner}:DAY]]\n${body}`);
}

function extractBootJson(built) {
    const srcdoc = typeof built === 'string' ? built : built.doc;
    const m = /\}\)\((\{.*\}),(\{[^}]*\})\);<\/script>/.exec(srcdoc);
    assert.ok(m, 'expected phxAppShim boot JSON in customAppDoc');
    return JSON.parse(m[1]);
}

function specificityOf(sel) {
    const s = sel.trim();
    const ids = (s.match(/#[a-zA-Z0-9_-]+/g) || []).length;
    const attrs = (s.match(/\[[^\]]+\]/g) || []).length;
    const classes = (s.replace(/\[[^\]]+\]/g, '').match(/\.[a-zA-Z0-9_-]+/g) || []).length;
    const tags = (s.replace(/\[[^\]]+\]/g, '').replace(/[.#][a-zA-Z0-9_-]+/g, '').match(/\b[a-zA-Z][a-zA-Z0-9_-]*/g) || []).length;
    return [ids, attrs + classes, tags];
}

/* ---------------- T1: H1, M1a, L7 (snoop lock & passcode hash) ---------------- */

test('P6C-2A2 T1: 6C snoop omits data-pass-hash & device hint, fails closed on unlockedDevice, bare 6B compat, tryUnlock guards', () => {
    const eng = createEngine(baseStory());
    const th = makeThread(eng, '[bob] 14:20** SECRET_MSG_BODY');
    const dev = { passcode: '1234', passcodeHint: 'DEV_HINT_LEAK', locked: true };

    // Locked 6C snoop (unlockedDevice: false)
    const lockedHtml = eng.renderPhone(th, {
        interactive: true,
        deviceState: dev,
        snoop: { active: true, mode: 'snoop', viewerId: 'bob', targetId: 'alice', unlockedDevice: false, hasPasscode: true, passcodeHint: '' },
    });
    assert.ok(!lockedHtml.includes('data-pass-hash'), 'locked 6C snoop must not embed data-pass-hash');
    assert.ok(!lockedHtml.includes('DEV_HINT_LEAK'), 'locked 6C snoop must not fall back to device passcodeHint');
    assert.ok(!lockedHtml.includes('SECRET_MSG_BODY'), 'locked 6C snoop must not render chat body');
    const lockedDoc = parseHtml(lockedHtml);
    const lockedGate = lockedDoc.querySelector('[data-screen="lock"][data-snoop-lock="1"]');
    assert.ok(lockedGate && lockedGate.classList.contains('is-active'));
    assert.equal(lockedGate.dataset.hasPasscode, '1');

    // Missing unlockedDevice (undefined) fails closed to locked even when device.locked is false
    const undefHtml = eng.renderPhone(th, {
        interactive: true,
        deviceState: { passcode: '1234', passcodeHint: 'DEV_HINT_LEAK', locked: false },
        snoop: { active: true, mode: 'snoop', viewerId: 'bob', targetId: 'alice', hasPasscode: false, passcodeHint: '' },
    });
    assert.ok(!undefHtml.includes('data-pass-hash'));
    assert.ok(!undefHtml.includes('DEV_HINT_LEAK'));
    assert.ok(!undefHtml.includes('SECRET_MSG_BODY'), 'undefined unlockedDevice must fail closed');
    const undefGate = parseHtml(undefHtml).querySelector('[data-screen="lock"][data-snoop-lock="1"]');
    assert.ok(undefGate && undefGate.classList.contains('is-active'));
    assert.equal(undefGate.dataset.hasPasscode, '1', 'deviceState.passcode forces hasPasscode: true');

    // Unlocked 6C snoop (unlockedDevice: true) renders inactive snoop gate with no data-pass-hash
    const unlockedHtml = eng.renderPhone(th, {
        interactive: true,
        bypassLock: true,
        deviceState: dev,
        snoop: { active: true, mode: 'borrowed', viewerId: 'bob', targetId: 'alice', unlockedDevice: true, hasPasscode: true, passcodeHint: '' },
    });
    assert.ok(!unlockedHtml.includes('data-pass-hash'), 'unlocked 6C snoop must not embed data-pass-hash');
    assert.ok(!unlockedHtml.includes('DEV_HINT_LEAK'));
    assert.ok(unlockedHtml.includes('SECRET_MSG_BODY'));
    const unlockedGate = parseHtml(unlockedHtml).querySelector('[data-screen="lock"][data-snoop-lock="1"]');
    assert.ok(unlockedGate && !unlockedGate.classList.contains('is-active'), 'unlocked 6C snoop gate must be inactive');

    // Non-snoop and bare 6B keep data-pass-hash
    const normalHtml = eng.renderPhone(th, { interactive: true, deviceState: dev });
    assert.ok(normalHtml.includes('data-pass-hash'), 'non-snoop keeps data-pass-hash');
    const bare6bLocked = eng.renderPhone(th, { interactive: true, snooping: true, deviceState: dev });
    assert.ok(bare6bLocked.includes('data-pass-hash'), 'bare 6B keeps data-pass-hash');

    // Bare 6B deviceState.lockedApps locks apps and emits data-snoop-locked-apps without data-snoop-active
    const bare6bApps = eng.renderPhone(th, {
        interactive: true,
        snooping: true,
        deviceState: { lockedApps: ['notes'] },
        extraFeeds: { notes: [{ id: 'n1', title: 'BARE6B_SECRET_NOTE', text: 'hidden' }] },
    });
    const b6Doc = parseHtml(bare6bApps);
    const b6Frame = b6Doc.querySelector('.qt-phone-frame');
    assert.equal(b6Frame.dataset.snoopActive, undefined);
    assert.deepEqual(JSON.parse(b6Frame.dataset.snoopLockedApps), ['notes']);
    assert.ok(!bare6bApps.includes('BARE6B_SECRET_NOTE'));
    assert.ok(b6Doc.querySelector('[data-screen="notes"][data-snoop-locked="1"]'));

    // tryUnlock: non-interactive 6C snoop returns early (no unlock, no post)
    const inlineSnoopHtml = `<div class="qt-phone-frame" data-interactive="0" data-snooping="1" data-snoop-active="1" data-locked="1">
      <div class="qt-phone-shell">
        <div class="qt-screen is-active" data-screen="lock" data-snoop-lock="1">
          <button type="button" data-act="unlock">Unlock</button>
        </div>
        <div class="qt-screen" data-screen="chat"></div>
      </div></div>`;
    const rtInline = bootRuntime(inlineSnoopHtml);
    rtInline.doc.querySelector('[data-act="unlock"]').click();
    assert.equal(rtInline.msgs().length, 0);
    assert.ok(rtInline.doc.querySelector('[data-screen="lock"]').classList.contains('is-active'));

    // tryUnlock: does not wipe input while button is-busy
    const rtLocked = bootRuntime(lockedHtml);
    const inp = rtLocked.doc.querySelector('[data-snoop-dev-code]');
    const btn = rtLocked.doc.querySelector('[data-act="snoop-unlock-device"]');
    inp.value = '9999';
    btn.classList.add('is-busy');
    btn.click();
    assert.equal(inp.value, '9999', 'input must not be wiped while is-busy');
    assert.equal(rtLocked.msgs().length, 0);
    btn.classList.remove('is-busy');
    btn.click();
    assert.equal(inp.value, '');
    assert.deepEqual(rtLocked.msgs().map(m => ({ phx: m.phx, op: m.op, code: m.code })), [{ phx: 'snoop', op: 'unlockDevice', code: '9999' }]);
});

/* ---------------- T2: H2, M1b-d, L7 (stillLockedApps, renamed & custom apps) ---------------- */

test('P6C-2A2 T2: stillLockedApps blocks cross-app leaks, renamed-ID gates/sub-screens, empty allApps, and custom app types', () => {
    const story = baseStory({
        nowPlaying: { title: 'SECRET_STORY_SONG', artist: 'Artist X', playing: true },
        apps: [
            ...baseStory().apps.filter(a => a.id !== 'notes' && a.id !== 'calendar' && a.id !== 'wallet'),
            { id: 'journal', label: 'Journal', icon: '📓', type: 'notes', color: '#d97706' },
            { id: 'planner', label: 'Planner', icon: '📅', type: 'calendar', color: '#ef4444' },
            { id: 'x-wallet', label: 'CustomPay', icon: '🪙', type: 'wallet', custom: true, code: '<div>ok</div>' },
            { id: 'x-chats', label: 'CustomChat', icon: '🗨️', type: 'chats', custom: true, code: '<div>ok</div>' },
        ],
    });
    const eng = createEngine(story, {
        find: (owner, parts) => (parts[1] === 'shared-snap' || parts[1] === 'soc-leak' || parts[1] === 'cam-leak') ? `https://img.test/${parts[1]}.png` : '',
    });
    const th = makeThread(eng, [
        '[dana] 14:10** DANA_SECRET_CHAT',
        '[bob] 14:11** [SOCIAL:soc-leak]',
        '[CALL:bob|missed|09:15]',
        '[ALERT:journal|JOURNAL_ALERT_LEAK]',
        '[ALERT:journal-1|JOURNAL_SUB_ALERT_LEAK]',
        '[ALERT:convo-0|CONVO_ALERT_LEAK]',
        '[ALERT:contact-0|CONTACT_ALERT_LEAK]',
    ].join('\n'));

    const html = eng.renderPhone(th, {
        interactive: true,
        optInApps: { wallet: false, maps: true, voicememos: true, music: true, clock: true },
        deviceState: { nowPlaying: { title: 'SECRET_DEV_SONG', artist: 'Artist Y', playing: true } },
        snoop: {
            active: true, mode: 'snoop', viewerId: 'bob', targetId: 'alice', unlockedDevice: true, hasPasscode: true,
            stillLockedApps: ['chat', 'gallery', 'phone', 'notes', 'planner', 'music', 'phxclues'],
        },
        contactsModel: {
            items: [{
                id: 'bob',
                sharedGroups: ['SECRET_SHARED_GROUP'],
                sharedPhotos: [{ id: 'shared-snap', img: 'shared-snap', cap: 'SECRET_SHARED_PHOTO' }],
                recentCalls: [{ who: 'bob', state: 'missed', time: '03:33', note: 'SECRET_RECENT_CALL' }],
            }],
        },
        calendarItems: [{ id: 'ev1', title: 'SECRET_CAL_ITEM', day: 3 }],
        hotlines: [{ id: 'h1', name: 'SECRET_HOTLINE', number: '555-9999' }],
        clues: [{ id: 'cl1', title: 'SECRET_CLUE_TITLE', snippet: 'SECRET_CLUE_SNIP' }],
        appData: {
            calendarItems: [{ id: 'ev2', title: 'SECRET_APPDATA_CAL' }],
            hotlines: [{ id: 'h2', name: 'SECRET_APPDATA_HOTLINE' }],
            activeCall: { who: 'bob', name: 'SECRET_ACTIVE_CALL', state: 'active' },
            clues: [{ id: 'cl2', title: 'SECRET_APPDATA_CLUE' }],
        },
        extraFeeds: {
            camera: [{ id: 'cm1', img: 'cam-leak', cap: 'SECRET_CAM_FEED' }],
            journal: [{ id: 'j1', title: 'SECRET_JOURNAL_ENTRY', text: 'hidden' }],
            'x-wallet': [{ id: 'xw1', title: 'CUSTOM_WALLET_FEED_OK', body: 'kept' }],
        },
        extraApps: {
            maps: {
                places: [
                    { id: 'p1', label: 'SECRET_CHAT_PLACE', source: 'chat' },
                    { id: 'p2', label: 'SAVED_PLACE_OK', source: 'saved' },
                ],
            },
            clock: {
                countdowns: [
                    { id: 'cd1', label: 'SECRET_CAL_COUNTDOWN', source: 'calendar', targetDay: 5 },
                    { id: 'cd2', label: 'MANUAL_COUNTDOWN_OK', source: 'manual', targetDay: 6 },
                ],
            },
        },
        homeLayout: { widgets: ['now-playing'] },
    });

    for (const leak of [
        'DANA_SECRET_CHAT', 'soc-leak', 'SECRET_SHARED_GROUP', 'SECRET_SHARED_PHOTO', 'shared-snap',
        'SECRET_RECENT_CALL', '03:33', 'SECRET_CAL_ITEM', 'SECRET_APPDATA_CAL', 'SECRET_HOTLINE',
        'SECRET_APPDATA_HOTLINE', 'SECRET_ACTIVE_CALL', 'SECRET_CLUE_TITLE', 'SECRET_CLUE_SNIP',
        'SECRET_APPDATA_CLUE', 'SECRET_CAM_FEED', 'cam-leak', 'SECRET_JOURNAL_ENTRY',
        'JOURNAL_ALERT_LEAK', 'JOURNAL_SUB_ALERT_LEAK', 'CONVO_ALERT_LEAK',
        'SECRET_CHAT_PLACE', 'SECRET_CAL_COUNTDOWN', 'SECRET_STORY_SONG', 'SECRET_DEV_SONG',
    ]) {
        assert.ok(!html.includes(leak), `expected ${leak} to be suppressed`);
    }
    assert.ok(html.includes('SAVED_PLACE_OK'));
    assert.ok(html.includes('MANUAL_COUNTDOWN_OK'));
    assert.ok(html.includes('CUSTOM_WALLET_FEED_OK'), 'custom app with type:wallet keeps its extraFeeds when wallet is disabled');

    const doc = parseHtml(html);
    // Dana was only a non-contact sender in th.chat.members
    const contactsScr = doc.querySelector('[data-screen="contacts"]');
    assert.ok(contactsScr && !contactsScr.textContent.includes('Dana'), 'non-contact chat member must not leak into Contacts');
    // Exact matching lock key emitted on gates
    assert.equal(doc.querySelector('[data-screen="journal"] [data-snoop-gate]').dataset.appId, 'notes');
    assert.equal(doc.querySelector('[data-screen="planner"] [data-snoop-gate]').dataset.appId, 'planner');
    assert.equal(doc.querySelector('[data-screen="phxclues"] [data-snoop-gate]').dataset.appId, 'phxclues');
    assert.equal(doc.querySelector('[data-screen="chats"] [data-snoop-gate]').dataset.appId, 'chat');
    assert.equal(doc.querySelector('[data-screen="chat"] [data-snoop-gate]').dataset.appId, 'chat');
    // Custom app with type:chats still renders in appScreens and does not hijack chatsApp label
    assert.ok(doc.querySelector('[data-screen="x-chats"]'), 'custom type:chats app must render in appScreens');
    assert.ok(doc.querySelector('[data-screen="chats"]').textContent.includes('Messages'));
    // Share sheet omits Pin as Clue when clues are locked via phxclues
    const sh = doc.querySelector('[data-share-sheet]');
    assert.ok(!sh || !sh.querySelector('[data-target="clue"]'), 'share sheet must hide clue target when phxclues locked');

    // Chats-locked [SOCIAL:] omitted from unlocked legacy Gallery + contactsLocked hides customContacts & contact-0 alert
    const html2 = eng.renderPhone(th, {
        interactive: true,
        snoop: {
            active: true, mode: 'snoop', viewerId: 'bob', targetId: 'alice', unlockedDevice: true,
            stillLockedApps: ['chats', 'contacts'],
        },
        contactsModel: { custom: [{ id: 'cc1', name: 'SECRET_CUSTOM_CONTACT', number: '555-1212' }] },
        interactions: { customContacts: [{ id: 'cc2', name: 'SECRET_INTER_CONTACT', number: '555-3434' }] },
    });
    assert.ok(!html2.includes('soc-leak'), 'chats-locked [SOCIAL:] must not leak into unlocked legacy Gallery');
    assert.ok(!html2.includes('SECRET_CUSTOM_CONTACT'));
    assert.ok(!html2.includes('SECRET_INTER_CONTACT'));
    assert.ok(!html2.includes('CONTACT_ALERT_LEAK'));

    // Empty allApps still respects lockedApps in buildSearchIndex
    const emptyEng = createEngine(baseStory({ apps: [] }));
    const emptyTh = makeThread(emptyEng, '[bob] 14:20** EMPTY_APPS_CHAT_LEAK');
    const emptyHtml = emptyEng.renderPhone(emptyTh, {
        interactive: true,
        snoop: { active: true, mode: 'snoop', viewerId: 'bob', targetId: 'alice', unlockedDevice: true, stillLockedApps: ['chats', 'notes'] },
        extraFeeds: { notes: [{ id: 'n1', title: 'EMPTY_APPS_NOTE_LEAK', text: 'x' }] },
    });
    assert.ok(!emptyHtml.includes('EMPTY_APPS_CHAT_LEAK'));
    assert.ok(!emptyHtml.includes('EMPTY_APPS_NOTE_LEAK'));
});

/* ---------------- T3: H3, L3, L4, N4, 2A-1 :911/:918/:922/:1516 ---------------- */

test('P6C-2A2 T3: callback/photoNever scrubbing, data-raw safety, expandInternal, social meme callbackUrls, and snoop viewer photoNever', () => {
    const story = baseStory({
        photoNever: { secret: ['alice'] },
        settings: { fillerMode: 'canned', flavorChats: 3 },
        flavor: {
            friend: [[['m', 'hey [CALLBACK:secret] "FLAVOR_DM_CAP"']]],
            group: [[['a', 'yo [CALLBACK:secret] "FLAVOR_GRP_CAP"']]],
        },
        photoCallbacks: { badge: true },
    });
    const eng = createEngine(story, {
        paths: { social: '', socialShared: '' },
        find: (owner, parts) => {
            if (parts[0] === 'photo' && parts[1] === 'beach-1') return 'https://img.test/beach-1.png';
            if (parts[0] === 'photo' && parts[1] === 'secret-id') return 'https://img.test/secret-id.png';
            if (parts[0] === 'photo' && parts[1] === 'secret') return 'https://img.test/secret.png';
            if (parts[0] === 'photo' && parts[1] === 'late-secret') return 'https://img.test/late-secret.png';
            if (owner === 'shared' && parts[0] === 'meme' && parts[1] === 'cat-meme') return 'https://img.test/cat-meme.png';
            return '';
        },
        hasSpoiler: s => /SPOIL_STAMP|secret id/i.test(String(s || '')),
    });

    const th = makeThread(eng, [
        '[bob] [CALLBACK:missing-pic|Day 1] "MISSING_CAP"',
        '[bob] [QUOTE:Alice|hi] [CALLBACK:missing-pic] "QMISSING_CAP"',
        '[bob] [CALLBACK:beach-1|SPOIL_STAMP] "STAMP_CAP"',
        '[bob] [CALLBACK:secret-id] "HYPHEN_CAP"',
        '[bob] [CALLBACK-beach-1] \u201CNice\u201D',
        '[bob] [QUOTE:Bob|[CALLBACK:secret] "QCAP"] [SOCIAL:secret]',
        '[bob] [QUOTE:Bob|[CALLBACK:secret] "QCAP2"] [SHARE:social|t|s|u|secret|src]',
        '[bob] [CALLBACK:beach-1] "see [CALLBACK:secret] here"',
        '[bob] [CALLBACK:beach-1] "see [CALLBACK:secret] \u201CCURLY_CAP\u201D"',
        '[bob] [CALLBACK:beach-1] "see [CALLBACK:secret] \\"ESC_CAP\\""',
        '[bob] [CALLBACK:secret]"NOSPACE_CAP"',
        '[bob] [UNSENT:oops [CALLBACK:secret|Day 1] "GHOST_CAP"]',
        '[DRAFT:drafting [CALLBACK:secret|Day 1] "DRAFT_CAP"]',
        '[ALERT:[CALLBACK:secret|Day 1] "ALERT_CB_CAP"]',
    ].join('\n'));

    // Also inject a pre-parsed/synthetic message and mutate story.photoNever after createEngine (N4)
    th.messages.push({ cfg: eng.charById('bob'), kind: 'text', text: 'synth [CALLBACK:late-secret] "LATE_CAP"', src: 'synth [CALLBACK:late-secret] "LATE_CAP"' });
    story.photoNever = { secret: ['alice'], 'late-secret': ['alice'] };

    const html = eng.renderPhone(th, {
        interactive: true,
        prior: [{ sid: 'bob', text: 'old [CALLBACK:secret] "PRIOR_CAP"', time: '10:00' }],
        history: [{
            ckey: 'D:alice+dana', kind: 'dm', members: ['alice', 'dana'], time: '09:00',
            lines: [
                { sid: 'dana', text: 'hist1 [CALLBACK:secret] "HIST_LINE_CAP"' },
                { sid: 'dana', text: 'hist2 [CALLBACK:late-secret] "HIST_LATE_CAP"' },
            ],
        }],
        backlog: {
            dms: { cara: [{ from: 'them', text: 'bl [CALLBACK:secret] "BL_DM_CAP"' }] },
            groups: { [eng.GROUPS[0].key]: [{ by: 'bob', text: 'blg [CALLBACK:secret] "BL_GRP_CAP"' }] },
        },
        extraFeeds: {
            social: [{ id: 'sp1', by: 'bob', img: 'cat-meme', callback: true, text: 'throwback meme' }],
        },
    });

    for (const leak of [
        'missing-pic', 'MISSING_CAP', 'QMISSING_CAP', 'SPOIL_STAMP', 'secret-id',
        'QCAP', 'QCAP2', '[SOCIAL:secret]', '|secret|', 'CURLY_CAP', 'ESC_CAP',
        'NOSPACE_CAP', 'GHOST_CAP', 'DRAFT_CAP', 'ALERT_CB_CAP', 'LATE_CAP', 'late-secret',
        'PRIOR_CAP', 'HIST_LINE_CAP', 'HIST_LATE_CAP', 'BL_DM_CAP', 'BL_GRP_CAP',
        'CALLBACK:secret',
    ]) {
        assert.ok(!html.includes(leak), `expected ${leak} to be scrubbed/omitted`);
    }
    // L4: sanitized msg.src preserved verbatim (including hyphen form and curly quotes)
    const doc = parseHtml(html);
    const raws = doc.querySelectorAll('.qt-bubble[data-raw]').map(b => b.dataset.raw);
    assert.ok(raws.includes('[CALLBACK-beach-1] \u201CNice\u201D'), `expected preserved msg.src in ${JSON.stringify(raws)}`);
    // L3: social meme callback resolved via callbackUrls passed to APP_RENDERERS
    assert.ok(html.includes('https://img.test/cat-meme.png'), 'social app should resolve shared meme via callbackUrls');

    // Canned flavor DM/group preview & lines (no backlog)
    const flavorHtml = eng.renderPhone(makeThread(eng, '[bob] hi'), { interactive: true });
    assert.ok(!flavorHtml.includes('FLAVOR_DM_CAP'));
    assert.ok(!flavorHtml.includes('FLAVOR_GRP_CAP'));

    // expandInternal: standalone [CALLBACK:secret] is a body line (not CALLBACK:SECRET header), badge: false, and .qt-cb-* CSS
    story.photoCallbacks = { badge: false };
    const intHtml = eng.expandInternal('[[INTERNAL:alice:CALM]]\n[THOUGHT]\n[CALLBACK:secret] "INT_SECRET_CAP"\n[CALLBACK:beach-1|Day 1] "INT_OK_CAP"');
    assert.ok(intHtml);
    assert.ok(!intHtml.includes('CALLBACK:SECRET'));
    assert.ok(!intHtml.includes('INT_SECRET_CAP'));
    assert.ok(intHtml.includes('INT_OK_CAP'));
    assert.ok(!intHtml.includes('class="qt-cb-chip"'), 'story.photoCallbacks.badge === false must omit chip in expandInternal');
    assert.ok(intHtml.includes('.qt-cb-card') && intHtml.includes('.qt-cb-chip') && intHtml.includes('.qt-cb-cap'));

    // snoop.viewerId photoNever respected while CUR_VIEWER stays owner.id for canSee (held photos)
    const seenViewers = [];
    const snoopEng = createEngine(baseStory({
        photoNever: { 'bob-blocked': ['bob'] },
    }), {
        images: { 'alice-held': 'https://img.test/alice-held.png' },
        paths: { social: '', socialShared: '' },
        find: (owner, parts, _toks, viewer) => {
            if (parts[1] === 'bob-blocked') { seenViewers.push(['bob-blocked', viewer]); return 'https://img.test/bob-blocked.png'; }
            return '';
        },
        canSee: (id, viewer) => {
            seenViewers.push([id, viewer]);
            if (String(id).includes('alice-held')) return viewer === 'alice';
            return true;
        },
    });
    const snoopTh = makeThread(snoopEng, '[cara] [CALLBACK:alice-held] "HELD_OK"\n[cara] [CALLBACK:bob-blocked] "BOB_BLOCKED_CAP"');
    const snoopHtml = snoopEng.renderPhone(snoopTh, {
        interactive: true,
        snoop: { active: true, mode: 'snoop', viewerId: 'bob', targetId: 'alice', unlockedDevice: true },
    });
    assert.ok(snoopHtml.includes('https://img.test/alice-held.png'), 'target held photo stays visible (CUR_VIEWER === owner.id)');
    assert.ok(!snoopHtml.includes('bob-blocked') && !snoopHtml.includes('BOB_BLOCKED_CAP'), 'snoop.viewerId photoNever must be enforced');
    assert.ok(seenViewers.length > 0 && seenViewers.every(([, v]) => v === 'alice'));
});

/* ---------------- T4: H4, M10, L7, 2A-1 :1892/:1900-1901 ---------------- */

test('P6C-2A2 T4: inline & ID-less alerts local dismiss, safeAlerts filtering, burner gating, and wantClues visibility', () => {
    const eng = createEngine(baseStory(), { hasSpoiler: s => /SPOIL/.test(String(s || '')) });
    const th = makeThread(eng);

    // Inline warning/extreme alert is non-modal and dismisses locally with zero post()
    const inlineHtml = eng.renderPhone(th, {
        interactive: false,
        alerts: [
            { id: 'a1', severity: 'warning', title: 'Storm', body: 'Stay inside' },
            { id: 'a2', severity: 'extreme', title: 'Quake', body: 'Drop and cover' },
        ],
    });
    const rtIn = bootRuntime(inlineHtml);
    const ovIn = rtIn.doc.querySelector('[data-alerts-overlay]');
    assert.ok(ovIn && !ovIn.classList.contains('is-modal'));
    const closeBtns = rtIn.doc.querySelectorAll('[data-act="alert-dismiss"]');
    assert.equal(closeBtns.length, 2);
    assert.equal(closeBtns[0].dataset.local, '1');
    closeBtns[0].click();
    assert.equal(rtIn.doc.querySelectorAll('[data-alert-card]').length, 1);
    assert.equal(rtIn.msgs().length, 0);
    closeBtns[1].click();
    assert.equal(rtIn.doc.querySelectorAll('[data-alert-card]').length, 0);
    assert.equal(ovIn.hidden, true);
    assert.equal(rtIn.msgs().length, 0);

    // Interactive mixed host-dismissible + ID-less extreme alert drops is-modal after host alert is dismissed
    const mixHtml = eng.renderPhone(th, {
        interactive: true,
        alerts: [
            { id: 'h1', severity: 'warning', title: 'Host Alert', body: 'One' },
            { id: '', severity: 'extreme', title: 'Local Alert', body: 'Two' },
        ],
    });
    const rtMix = bootRuntime(mixHtml);
    rtMix.clearMsgs();
    const ovMix = rtMix.doc.querySelector('[data-alerts-overlay]');
    assert.ok(ovMix.classList.contains('is-modal'));
    rtMix.sendFrom({ phxAlert: { ok: true, op: 'dismiss', id: 'h1' } });
    assert.ok(!ovMix.classList.contains('is-modal'), 'remaining ID-less alert must not keep overlay modal');
    const remBtn = rtMix.doc.querySelector('[data-act="alert-dismiss"]');
    assert.ok(remBtn && remBtn.dataset.local === '1');
    remBtn.click();
    assert.equal(rtMix.msgs().length, 0);
    assert.equal(ovMix.hidden, true);

    // safeAlerts filters hidden, targets (non-array fail-closed), and dismissedBy
    const filtHtml = eng.renderPhone(th, {
        interactive: true,
        alerts: [
            { id: 'ok1', title: 'ALERT_KEEP_ALL', targets: [] },
            { id: 'ok2', title: 'ALERT_KEEP_ALICE', targets: ['alice'] },
            { id: 'bad1', title: 'ALERT_DROP_BOB', targets: ['bob'] },
            { id: 'bad2', title: 'ALERT_DROP_NONARR', targets: 'alice' },
            { id: 'bad3', title: 'ALERT_DROP_DISM', dismissedBy: ['alice'] },
            { id: 'bad4', title: 'ALERT_DROP_HID', hidden: true },
        ],
    });
    assert.ok(filtHtml.includes('ALERT_KEEP_ALL') && filtHtml.includes('ALERT_KEEP_ALICE'));
    for (const drop of ['ALERT_DROP_BOB', 'ALERT_DROP_NONARR', 'ALERT_DROP_DISM', 'ALERT_DROP_HID']) {
        assert.ok(!filtHtml.includes(drop), `expected ${drop} filtered out`);
    }

    // Burners: passLocked omits attrs, channels: [] ignored, explicit activeBurnerId: '' overrides b.selected
    const lockedBurner = parseHtml(eng.renderPhone(th, {
        interactive: true,
        deviceState: { locked: true, passcode: '1234' },
        burners: [{ id: 'b1', label: 'Ghost', selected: true }],
        activeBurnerId: 'b1',
    })).querySelector('.qt-phone-frame');
    assert.equal(lockedBurner.dataset.hasBurners, undefined);
    assert.equal(lockedBurner.dataset.activeBurner, undefined);

    const emptyCh = parseHtml(eng.renderPhone(th, {
        interactive: true,
        burners: [{ id: 'b1', label: 'Empty', channels: [], selected: true }],
    })).querySelector('.qt-phone-frame');
    assert.equal(emptyCh.dataset.hasBurners, undefined);

    const explicitEmpty = parseHtml(eng.renderPhone(th, {
        interactive: true,
        burners: [{ id: 'b1', label: 'Ghost', channels: ['chats'], selected: true }],
        activeBurnerId: '',
    })).querySelector('.qt-phone-frame');
    assert.equal(explicitEmpty.dataset.hasBurners, '1');
    assert.equal(explicitEmpty.dataset.activeBurner || '', '');

    // wantClues omits phxclues on inline phone when only author/hideFromMe/hidden/spoiler clues exist
    const noCluesHtml = eng.renderPhone(th, {
        interactive: false,
        clues: [
            { id: 'c1', title: 'Author', scope: 'author' },
            { id: 'c2', title: 'HideMe', hideFromMe: true },
            { id: 'c3', title: 'Hidden', hidden: true },
            { id: 'c4', title: 'SPOIL clue' },
        ],
    });
    assert.equal(parseHtml(noCluesHtml).querySelector('[data-screen="phxclues"]'), null);
    const visClueHtml = eng.renderPhone(th, {
        interactive: false,
        clues: [{ id: 'c5', title: 'Visible clue', img: 'data:image/png;base64,SPOIL' }],
    });
    assert.ok(parseHtml(visClueHtml).querySelector('[data-screen="phxclues"]'));
});

/* ---------------- T5: L6, L5 (phx* busy clearing, lastExtraErr, snoopVia*, pauseAll/pagehide) ---------------- */

test('P6C-2A2 T5: all 9 phx* replies clear busy (scoped & fallback), !r.ok, lastExtraErr, snoopVia*, pauseAll & repeated pagehide', () => {
    const pairs = [
        ['phxSnoop', 'snoop'],
        ['phxBurner', 'burner'],
        ['phxAlert', 'alert'],
        ['phxClue', 'clue'],
        ['phxWallet', 'wallet'],
        ['phxMaps', 'maps'],
        ['phxVoiceMemos', 'voicememos'],
        ['phxMusic', 'music'],
        ['phxClock', 'clock'],
    ];
    const btnsHtml = pairs.map(([, k]) => (
        `<button type="button" data-probe="${k}-a" data-busy-kind="${k}" data-busy-id="op1">A</button>`
        + `<button type="button" data-probe="${k}-b" data-busy-kind="${k}" data-busy-id="aiFill">B</button>`
        + `<div data-extra-err="${k}"></div>`
    )).join('');
    const html = `<div class="qt-phone-frame is-interactive" data-snooping="1" data-snoop-active="1">
      <div class="qt-phone-shell">
        <div class="qt-screen is-active" data-screen="chat">
          ${btnsHtml}
          <div data-mu-np data-playing="1"><b data-mu-title>Song</b><small data-mu-sub>Playing</small></div>
          <div data-note-wrap data-note-id="n1"><input data-note-pin value="1111"><button type="button" data-act="note-unlock" data-id="n1">U</button><div data-note-err></div></div>
          <div data-albsec="hidden"><input data-hidden-pin value="2222"><button type="button" data-act="photo-reveal-hidden">R</button><div data-hidden-err></div></div>
        </div>
      </div></div>`;
    const rt = bootRuntime(html);

    for (const [key, kind] of pairs) {
        const ba = rt.doc.querySelector(`[data-probe="${kind}-a"]`);
        const bb = rt.doc.querySelector(`[data-probe="${kind}-b"]`);
        const arm = () => {
            ba.dataset.busyId = 'op1'; bb.dataset.busyId = 'aiFill';
            ba.classList.add('is-busy'); bb.classList.add('is-busy');
        };
        // ok: true without busyId clears all of kind
        arm();
        rt.sendFrom({ [key]: { ok: true } });
        assert.ok(!ba.classList.contains('is-busy') && !bb.classList.contains('is-busy'), `${key} ok:true clears all`);
        // ok: false with matching busyId clears only that button
        arm();
        rt.sendFrom({ [key]: { ok: false, busyId: 'op1', error: 'err1' } });
        assert.ok(!ba.classList.contains('is-busy'), `${key} matching busyId clears op1`);
        assert.ok(bb.classList.contains('is-busy'), `${key} matching busyId keeps aiFill busy`);
        // missing ok with unmatched busyId falls back to clearing all of kind
        arm();
        rt.sendFrom({ [key]: { busyId: 'nonexistent', error: `missing-${kind}` } });
        assert.ok(!ba.classList.contains('is-busy') && !bb.classList.contains('is-busy'), `${key} unmatched busyId falls back`);
        if (['wallet', 'maps', 'voicememos', 'music', 'clock'].includes(kind)) {
            assert.equal(rt.doc.querySelector(`[data-extra-err="${kind}"]`).textContent, `missing-${kind}`);
        }
        if (kind === 'snoop') {
            assert.equal(rt.doc.querySelector('.qt-toast').textContent, 'missing-snoop');
        }
    }

    // lastExtraErr set only on op === 'aiFill'
    const toastEl = rt.doc.querySelector('.qt-toast');
    rt.sendFrom({ phxWallet: { ok: false, op: 'addItem', error: 'SAME_ERR' } });
    toastEl.textContent = '';
    rt.sendFrom({ phxBusy: false, ok: false, kind: 'wallet', op: 'aiFill', error: 'SAME_ERR' });
    assert.equal(toastEl.textContent, 'SAME_ERR', 'non-aiFill error must not suppress later aiFill toast');

    rt.sendFrom({ phxWallet: { ok: false, op: 'aiFill', error: 'AI_ERR' } });
    toastEl.textContent = '';
    rt.sendFrom({ phxBusy: false, ok: false, kind: 'wallet', op: 'aiFill', error: 'AI_ERR' });
    assert.equal(toastEl.textContent, '', 'aiFill error deduplicates matching phxBusy toast');

    // snoopViaNote / snoopViaPhoto reset on early phxNote / phxPhoto
    rt.doc.querySelector('[data-act="note-unlock"]').click();
    rt.sendFrom({ phxNote: { ok: false, op: 'unlock', id: 'n1', error: 'early' } });
    rt.doc.querySelector('[data-note-err]').textContent = '';
    rt.sendFrom({ phxSnoop: { ok: false, op: 'unlockNote', id: 'n1', error: 'LATER_NOTE_ERR' } });
    assert.equal(rt.doc.querySelector('[data-note-err]').textContent, 'LATER_NOTE_ERR');

    rt.doc.querySelector('[data-act="photo-reveal-hidden"]').click();
    rt.sendFrom({ phxPhoto: { ok: false, op: 'unlockHidden', error: 'early' } });
    rt.doc.querySelector('[data-hidden-err]').textContent = '';
    rt.sendFrom({ phxSnoop: { ok: false, op: 'unlockHidden', error: 'LATER_PHOTO_ERR' } });
    assert.equal(rt.doc.querySelector('[data-hidden-err]').textContent, 'LATER_PHOTO_ERR');

    // pagehide has no once:true and pauseAll resets is-busy and data-playing repeatedly
    const phOpts = rt.winListenerOpts.get('pagehide') || [];
    assert.ok(phOpts.length >= 1 && phOpts.every(o => !(o && o.once)), 'pagehide must not pass once:true');
    const np = rt.doc.querySelector('[data-mu-np]');
    const probe = rt.doc.querySelector('[data-probe="wallet-a"]');
    probe.classList.add('is-busy');
    np.dataset.playing = '1';
    rt.firePagehide();
    assert.ok(!probe.classList.contains('is-busy'));
    assert.equal(np.dataset.playing, '0');
    // Simulate bfcache restore + second pagehide
    probe.classList.add('is-busy');
    np.dataset.playing = '1';
    rt.firePagehide();
    assert.ok(!probe.classList.contains('is-busy'), 'second pagehide must still run pauseAll');
    assert.equal(np.dataset.playing, '0');
});

/* ---------------- T6a: H5, M6, N2, N3 (snoop vm-unlock, duplicate nodes, markPlayed rollback) ---------------- */

test('P6C-2A2 T6a: vm-unlock during snoop, duplicate data-vm-card/data-snoop-gate updates, and markPlayed rollback', () => {
    const snoopHtml = `<div class="qt-phone-frame is-interactive" data-owner="alice" data-snooping="1" data-snoop-active="1" data-snoop-locked-apps='["chats","clues","phxclues"]'>
      <div class="qt-phone-shell">
        <div class="qt-screen is-active" data-screen="voicememos">
          <div data-pane="all">
            <div data-vm-card="m1" data-played="0"><input data-vm-pin value="4321"><button type="button" data-act="vm-unlock" data-id="m1">Unlock</button><div data-vm-err></div><div data-vm-disc hidden></div></div>
            <div data-vm-card="m2" data-played="0"><div data-vm-err></div><div data-vm-disc hidden></div></div>
          </div>
          <div data-pane="found">
            <div data-vm-card="m1" data-played="0"><input data-vm-pin value=""><button type="button" data-act="vm-unlock" data-id="m1">Unlock</button><div data-vm-err></div><div data-vm-disc hidden></div></div>
          </div>
          <div data-extra-err="voicememos"></div>
        </div>
        <div class="qt-screen" data-screen="chat" data-snoop-locked="1"><div data-snoop-gate data-app-id="chats"><div data-snoop-app-err></div></div></div>
        <div class="qt-screen" data-screen="chats" data-snoop-locked="1"><div data-snoop-gate data-app-id="chats"><div data-snoop-app-err></div></div></div>
      </div></div>`;
    const rt = bootRuntime(snoopHtml);
    rt.clearMsgs();
    const uBtn = rt.doc.querySelector('[data-pane="all"] [data-act="vm-unlock"]');
    uBtn.click();
    assert.deepEqual(rt.msgs().map(m => ({ phx: m.phx, op: m.op, id: m.id, code: m.code })), [{ phx: 'snoop', op: 'unlockMemo', id: 'm1', code: '4321' }]);
    assert.equal(uBtn.dataset.busyKind, 'snoop');
    assert.equal(uBtn.dataset.busyId, 'unlockMemo:m1');

    // phxSnoop unlockMemo error updates BOTH All and Found cards
    rt.sendFrom({ phxSnoop: { ok: false, op: 'unlockMemo', id: 'm1', error: 'BAD_PIN' } });
    const m1Errs = rt.doc.querySelectorAll('[data-vm-card="m1"] [data-vm-err]').map(e => e.textContent);
    assert.deepEqual(m1Errs, ['BAD_PIN', 'BAD_PIN']);

    // discoveryCandidate updates BOTH m1 cards and unknown ID does NOT attach to m2
    rt.sendFrom({ phxVoiceMemos: { ok: true, op: 'markPlayed', id: 'm1', discoveryCandidate: { refId: 'm1', text: 'Found key' } } });
    const m1Disc = rt.doc.querySelectorAll('[data-vm-card="m1"] [data-vm-disc]');
    assert.equal(m1Disc.length, 2);
    assert.ok(m1Disc.every(d => !d.hidden && d.querySelector('[data-act="snoop-discover-open"]')));
    rt.sendFrom({ phxVoiceMemos: { ok: true, op: 'markPlayed', id: 'unknown-id', discoveryCandidate: { refId: 'unknown-id', text: 'Nope' } } });
    assert.equal(rt.doc.querySelector('[data-vm-card="m2"] [data-vm-disc]').hidden, true);

    // phxSnoop unlockApp updates BOTH chat and chats gates and clears clues/phxclues counterpart
    rt.sendFrom({ phxSnoop: { ok: false, op: 'unlockApp', appId: 'chats', error: 'WRONG_APP_PIN' } });
    assert.deepEqual(rt.doc.querySelectorAll('[data-snoop-app-err]').map(e => e.textContent), ['WRONG_APP_PIN', 'WRONG_APP_PIN']);
    rt.sendFrom({ phxSnoop: { ok: true, op: 'unlockApp', appId: 'clues' } });
    assert.deepEqual(JSON.parse(rt.doc.querySelector('.qt-phone-frame').dataset.snoopLockedApps), ['chats']);

    // markPlayed ok:false rolls back memoMarked and dataset.played across all matching cards
    const ownHtml = `<div class="qt-phone-frame is-interactive" data-owner="alice">
      <div class="qt-phone-shell"><div class="qt-screen is-active" data-screen="voicememos">
        <div data-vm-card="m1" data-played="0"><button type="button" data-act="vm-play">▶</button><div data-vm-line>hi</div></div>
        <div data-vm-card="m1" data-played="0"><button type="button" data-act="vm-play">▶</button><div data-vm-line>hi</div></div>
      </div></div></div>`;
    const rtOwn = bootRuntime(ownHtml);
    rtOwn.doc.querySelector('[data-act="vm-play"]').click();
    assert.equal(rtOwn.msgs().filter(m => m.phx === 'voicememos' && m.op === 'markPlayed').length, 1);
    assert.deepEqual(rtOwn.doc.querySelectorAll('[data-vm-card="m1"]').map(c => c.dataset.played), ['1', '1']);
    rtOwn.sendFrom({ phxVoiceMemos: { ok: false, op: 'markPlayed', id: 'm1', error: 'fail' } });
    assert.deepEqual(rtOwn.doc.querySelectorAll('[data-vm-card="m1"]').map(c => c.dataset.played), ['0', '0']);
    rtOwn.doc.querySelector('[data-act="vm-play"]').click(); // stop
    rtOwn.doc.querySelector('[data-act="vm-play"]').click(); // replay re-sends markPlayed
    assert.equal(rtOwn.msgs().filter(m => m.phx === 'voicememos' && m.op === 'markPlayed').length, 2);
});

/* ---------------- T6b: M3, M4 (renderCluesDom & share-send-clue) ---------------- */

test('P6C-2A2 T6b: renderCluesDom parity, photo-ID cache, wasShare guard, and share-send-clue snoop confirmation', () => {
    const html = `<div class="qt-phone-frame is-interactive" data-owner="alice">
      <div class="qt-phone-shell">
        <div class="qt-screen is-active" data-screen="phxclues" data-share-arcs='[{"id":"a1","label":"Arc One"}]'>
          <small data-clue-count>2</small>
          <div data-extra-err="clue"></div>
          <div data-clue-form>
            <input data-clf="title" value="Draft Title">
            <input data-clf="img" value="photo-99">
            <button type="button" data-act="clue-add">Save</button>
          </div>
          <select data-facet="arc"><option value="">All arcs</option></select>
          <select data-facet="tags"><option value="">All tags</option></select>
          <div data-clue-list>
            <div data-clue-id="c1"><img class="qcl-img" src="https://img.test/p1.png" data-photo-id="p1"></div>
            <div data-clue-id="c2"><img class="qcl-img" src="user/images/rel.png" data-photo-id="user/images/rel.png"></div>
          </div>
        </div>
        <button type="button" data-act="share" data-share-item='{"title":"Shared","img":"bank-7"}'>Share</button>
        <div data-share-sheet hidden>
          <div data-share-psrc></div><div data-share-ptitle></div><div data-share-psnip></div>
          <input data-share-note><select data-share-arc><option value="">Case folder</option></select>
          <div data-share-status></div>
          <button type="button" data-act="share-send-clue">Pin</button>
        </div>
      </div></div>`;
    const rt = bootRuntime(html);

    // clue-add with non-URL img sets refresh: true
    rt.doc.querySelector('[data-act="clue-add"]').click();
    assert.equal(rt.msgs().at(-1).refresh, true);
    rt.clearMsgs();

    // share-send-clue with non-URL img sets refresh: true and phxClue preserves [data-clue-form]
    rt.doc.querySelector('[data-act="share"]').click();
    rt.doc.querySelector('[data-act="share-send-clue"]').click();
    assert.equal(rt.msgs().at(-1).phx, 'clue');
    assert.equal(rt.msgs().at(-1).refresh, true);
    rt.clearMsgs();

    rt.sendFrom({
        phxClue: {
            ok: true, op: 'add',
            clues: [
                { id: 'c1', title: 'One', img: 'p1', note: 'line1\nline2', day: 4, time: '11:20', tags: ['alpha'], arcId: 'res-arc', arcLabel: 'Resolved arc' },
                { id: 'c2', title: 'Two', img: 'user/images/rel.png', date: '2026-10-10', arcId: 'HIDDEN_RAW_ARC' },
                { id: 'c3', title: 'Three', img: 'p1', imgUrl: '' },
                { id: 'c4', title: 'Four', img: 'p4', imgUrl: 'https://img.test/p4.png' },
                { id: 'c5', title: 'Five', img: 'p5', imgUrl: 'javascript:alert(1)' },
            ],
        },
    });
    assert.equal(rt.doc.querySelector('[data-clf="title"]').value, 'Draft Title', 'wasShare must not wipe [data-clue-form]');
    const c1 = rt.doc.querySelector('[data-clue-id="c1"]');
    assert.equal(c1.querySelector('img.qcl-img').getAttribute('src'), 'https://img.test/p1.png');
    assert.ok(c1.textContent.includes('Day 4') && c1.textContent.includes('11:20'));
    const noteEl = c1.querySelector('[data-clue-note]');
    assert.equal(noteEl.tagName, 'TEXTAREA');
    assert.equal(noteEl.value, 'line1\nline2');
    assert.equal(noteEl.getAttribute('maxlength'), '600');
    assert.equal(c1.querySelector('[data-clue-tag-in]').getAttribute('maxlength'), '32');
    const selOpt = c1.querySelectorAll('[data-clue-arc-sel] option').find(o => o.selected);
    assert.ok(selOpt && selOpt.disabled && selOpt.value === 'res-arc' && selOpt.textContent === 'Resolved arc (current)');
    c1.querySelector('[data-act="clue-link-arc"]').click();
    assert.equal(rt.msgs().length, 0, 'clue-link-arc must no-op on disabled current option');

    const c2 = rt.doc.querySelector('[data-clue-id="c2"]');
    assert.equal(c2.querySelector('img.qcl-img').getAttribute('src'), 'user/images/rel.png');
    assert.ok(c2.textContent.includes('2026-10-10'));
    assert.equal(c2.dataset.arc, '');
    assert.ok(!c2.textContent.includes('HIDDEN_RAW_ARC'));
    assert.equal(c2.querySelector('[data-act="clue-unlink-arc"]'), null);

    assert.equal(rt.doc.querySelector('[data-clue-id="c3"] img'), null, 'explicit empty imgUrl fails closed');
    assert.equal(rt.doc.querySelector('[data-clue-id="c4"] img').getAttribute('src'), 'https://img.test/p4.png');
    assert.equal(rt.doc.querySelector('[data-clue-id="c5"] img'), null, 'unsafe imgUrl rejected');

    // Facets rebuilt
    assert.deepEqual(rt.doc.querySelectorAll('[data-facet="arc"] option').map(o => o.value), ['', 'a1', 'res-arc']);
    assert.deepEqual(rt.doc.querySelectorAll('[data-facet="tags"] option').map(o => o.value), ['', 'alpha']);

    // Non-array data-share-arcs + Unlink arc button when arcs.length === 0 && arcId
    rt.doc.querySelector('[data-screen="phxclues"]').dataset.shareArcs = '{"bad":1}';
    rt.sendFrom({ phxClue: { ok: true, op: 'list', clues: [{ id: 'c1', title: 'One', arcId: 'res-arc', arcLabel: 'Resolved arc' }] } });
    const unlinkBtn = rt.doc.querySelector('[data-clue-id="c1"] [data-act="clue-unlink-arc"]');
    assert.ok(unlinkBtn && unlinkBtn.textContent === 'Unlink arc');

    // M4: share-send-clue fails closed when checkbox missing, resets on openShare, guards is-busy & bare 6B
    const snoopShareHtml = (withChk, is6c = true) => `<div class="qt-phone-frame is-interactive" data-snooping="1"${is6c ? ' data-snoop-active="1"' : ''}>
      <div class="qt-phone-shell">
        <button type="button" data-act="share" data-share-item='{"title":"Ev"}'>Share</button>
        <div data-share-sheet hidden>
          <select data-share-arc><option value="">Case folder</option></select>
          ${withChk ? '<input type="checkbox" data-share-clue-confirm>' : ''}
          <div data-share-status></div>
          <button type="button" data-act="share-send-clue">Pin</button>
        </div>
      </div></div>`;
    const rtNoChk = bootRuntime(snoopShareHtml(false));
    rtNoChk.doc.querySelector('[data-act="share"]').click();
    rtNoChk.doc.querySelector('[data-act="share-send-clue"]').click();
    assert.equal(rtNoChk.msgs().length, 0, 'missing confirm checkbox must fail closed');

    const rtChk = bootRuntime(snoopShareHtml(true));
    rtChk.doc.querySelector('[data-act="share"]').click();
    const chk = rtChk.doc.querySelector('[data-share-clue-confirm]');
    const pinBtn = rtChk.doc.querySelector('[data-act="share-send-clue"]');
    chk.checked = true;
    pinBtn.classList.add('is-busy');
    pinBtn.click();
    assert.equal(rtChk.msgs().length, 0, 'is-busy must block share-send-clue');
    pinBtn.classList.remove('is-busy');
    rtChk.doc.querySelector('[data-act="share"]').click();
    assert.equal(chk.checked, false, 'openShare must reset confirm checkbox');

    const rtBare = bootRuntime(snoopShareHtml(true, false));
    rtBare.doc.querySelector('[data-act="share"]').click();
    rtBare.doc.querySelector('[data-share-clue-confirm]').checked = true;
    rtBare.doc.querySelector('[data-act="share-send-clue"]').click();
    assert.equal(rtBare.msgs().length, 0, 'bare 6B must block share-send-clue');
});

/* ---------------- T6c: M5, M7, M10, M11, L2, L4, N3, 2A-1 :1583 ---------------- */

test('P6C-2A2 T6c: music widget/LNT/boot tick, wallet/clock validation, sendShare burner, seen, hidden/photoview, forward, dblclick', () => {
    // M7 + N3: boot starts music tick when playing; LNT pause preserves artist/album & ignores stale Track A; ok:false reverts
    const muHtml = `<div class="qt-phone-frame is-interactive" data-snooping="1" data-snoop-active="1" data-snoop-trace="0">
      <div class="qt-phone-shell">
        <div class="qt-screen is-active" data-screen="music">
          <div data-mu-np data-playing="1"><b data-mu-title>Track A</b><small data-mu-sub>Artist A · Album A · Playing</small><div data-mu-prog></div></div>
          <button type="button" data-act="mu-play" data-id="tb" data-title="Track B" data-artist="Artist B" data-album="Album B">Play B</button>
          <button type="button" data-act="mu-pause">Pause</button>
          <button type="button" data-act="mu-stop">Stop</button>
        </div>
        <div data-widget="now-playing"><small>♪ Now playing</small><b>Track A</b><span>Artist A</span></div>
      </div></div>`;
    const rtMu = bootRuntime(muHtml);
    assert.ok(rtMu.intervals.size >= 1, 'boot should start music tick when data-playing="1"');
    const w = rtMu.doc.querySelector('[data-widget="now-playing"]');
    rtMu.doc.querySelector('[data-act="mu-play"]').click();
    assert.equal(w.querySelector('small').textContent, '♪ Now playing');
    assert.equal(w.querySelector('b').textContent, 'Track B');
    assert.equal(w.querySelector('span').textContent, 'Artist B');
    rtMu.sendFrom({ phxMusic: { ok: true, op: 'play', skipped: true, nowPlaying: { title: 'Track B', artist: 'Artist B', album: 'Album B', playing: true } } });
    rtMu.doc.querySelector('[data-act="mu-pause"]').click();
    rtMu.sendFrom({ phxMusic: { ok: true, op: 'pause', skipped: true, nowPlaying: { title: 'Track A', artist: 'Artist A', playing: false } } });
    assert.equal(w.querySelector('small').textContent, '♪ Paused');
    assert.equal(w.querySelector('b').textContent, 'Track B');
    assert.equal(w.querySelector('span').textContent, 'Artist B');
    assert.ok(rtMu.doc.querySelector('[data-mu-sub]').textContent.includes('Album B'));
    // Revert on ok:false
    rtMu.doc.querySelector('[data-act="mu-stop"]').click();
    assert.equal(w.querySelector('small').textContent, '♪ Stopped');
    assert.equal(w.querySelector('span').textContent, '');
    assert.equal(w.querySelector('span').hidden, true);
    rtMu.sendFrom({ phxMusic: { ok: false, op: 'stop', error: 'nope' } });
    assert.equal(w.querySelector('b').textContent, 'Track B');
    assert.equal(w.querySelector('span').textContent, 'Artist B');

    // L2 + M10 + L4 + 2A-1 :1583
    const actHtml = `<div class="qt-phone-frame is-interactive" data-owner="alice" data-has-burners="1" data-active-burner="">
      <div class="qt-phone-shell">
        <div class="qt-screen is-active" data-screen="chat" data-ckey="D:alice+bob">
          <select data-burner-select data-channel="chats"><option value="">SIM</option><option value="b-chat" selected>BChat</option></select>
          <select data-burner-select data-channel="mail"><option value="">SIM</option><option value="b-mail" selected>BMail</option></select>
          <div class="qt-bubble" data-who="bob" data-handle="bobby" data-own="0" data-raw='[QUOTE:Alice|look] [CALLBACK:beach-1|Day 2] "hi"'>msg</div>
          <div data-extra-err="wallet"></div>
          <div data-wl-item-edit>
            <input data-wlf="name" value="Keycard"><input data-wlf="n" value="0"><input data-wlf="note" value="n">
            <button type="button" data-act="wl-edit-item" data-index="2">Save</button>
          </div>
          <button type="button" data-act="wl-use-item" data-index="0">Use</button>
          <button type="button" data-act="wl-del-item" data-index="3">Del</button>
          <div data-extra-err="clock"></div>
          <div data-ck-cd-form>
            <input data-ckf="label" value="Launch"><input data-ckf="targetDay" value="0">
            <button type="button" data-act="ck-cd-add">Add</button>
          </div>
          <div class="qs-post">
            <div data-act="dbl"><button type="button" class="qs-cb-view" data-act="view" data-src="https://img.test/x.png">View</button></div>
            <button type="button" data-act="like" data-id="p1" data-app="social" data-base="0">Like</button>
          </div>
        </div>
        <div data-share-sheet hidden>
          <input data-share-note>
          <select data-share-recip><option value="dm:bob">Bob</option><option value="group:Crew">Crew</option></select>
          <input data-share-mail-to value="bob@example.test">
          <div data-share-status></div>
          <button type="button" data-act="share-send-chat">Send chat</button>
          <button type="button" data-act="share-send-mail" data-send="1">Send mail</button>
          <button type="button" data-act="share-pick" data-target="social">Social</button>
        </div>
      </div></div>`;
    const rt = bootRuntime(actHtml);
    rt.clearMsgs();
    // Wallet n: 0 and -1 rejected; valid forwards numeric index
    rt.doc.querySelector('[data-act="wl-edit-item"]').click();
    assert.equal(rt.msgs().length, 0);
    assert.equal(rt.doc.querySelector('[data-extra-err="wallet"]').textContent, 'Quantity must be at least 1.');
    rt.doc.querySelector('[data-wlf="n"]').value = '-1';
    rt.doc.querySelector('[data-act="wl-edit-item"]').click();
    assert.equal(rt.msgs().length, 0);
    rt.doc.querySelector('[data-wlf="n"]').value = '4';
    rt.doc.querySelector('[data-act="wl-edit-item"]').click();
    rt.doc.querySelector('[data-act="wl-use-item"]').click();
    rt.doc.querySelector('[data-act="wl-del-item"]').click();
    assert.deepEqual(rt.msgs().map(m => ({ op: m.op, index: m.index, n: m.n })), [
        { op: 'updateItem', index: 2, n: 4 },
        { op: 'useItem', index: 0, n: 1 },
        { op: 'removeItem', index: 3, n: undefined },
    ]);
    rt.clearMsgs();

    // Clock targetDay: 0 and -1 rejected
    rt.doc.querySelector('[data-act="ck-cd-add"]').click();
    assert.equal(rt.msgs().length, 0);
    assert.equal(rt.doc.querySelector('[data-extra-err="clock"]').textContent, 'Target day must be 1 or greater.');
    rt.doc.querySelector('[data-ckf="targetDay"]').value = '-2';
    rt.doc.querySelector('[data-act="ck-cd-add"]').click();
    assert.equal(rt.msgs().length, 0);

    // L4 forward extracts img from [QUOTE:]-prefixed callback + M10 sendShare attaches withBurner (incl. '' when no picker)
    rt.doc.querySelector('.qt-bubble').dispatchEvent({ type: 'contextmenu' });
    rt.doc.querySelector('[data-mop="forward"]').click();
    rt.doc.querySelector('[data-share-recip]').value = 'dm:bob';
    rt.doc.querySelector('[data-act="share-send-chat"]').click();
    rt.doc.querySelector('[data-share-recip]').value = 'group:Crew';
    rt.doc.querySelector('[data-act="share-send-chat"]').click();
    rt.doc.querySelector('[data-share-mail-to]').value = 'bob@example.test';
    rt.doc.querySelector('[data-act="share-send-mail"]').click();
    rt.doc.querySelector('[data-act="share-pick"][data-target="social"]').click();
    const shares = rt.msgs().filter(m => m.phx === 'share');
    assert.deepEqual(shares.map(s => [s.target, s.burnerId, s.item.img]), [
        ['dm', 'b-chat', 'beach-1'],
        ['group', 'b-chat', 'beach-1'],
        ['mail', 'b-mail', 'beach-1'],
        ['social', '', 'beach-1'],
    ]);
    rt.clearMsgs();

    // dblclick on .qs-cb-view inside [data-act="dbl"] does not trigger like
    rt.doc.querySelector('.qs-cb-view').dispatchEvent({ type: 'dblclick' });
    assert.equal(rt.msgs().filter(m => m.phx === 'interact' || m.phx === 'like').length, 0);

    // M5 (show() seen/badge suppression) + M11 (lockHidden & photoview in 6C snoop vs bare 6B)
    const makeNavHtml = (attrs) => `<div class="qt-phone-frame is-interactive" data-owner="alice" ${attrs}>
      <div class="qt-phone-shell">
        <div class="qt-screen is-active" data-screen="gallery">
          <div data-albsec="hidden" data-hidden-unlocked="1"><div data-hidden-grid><div class="qg-cell"></div></div><button type="button" data-act="photo-lock-hidden">Lock</button></div>
          <button type="button" data-act="view" data-photo-id="p1" data-src="https://img.test/p1.png">View</button>
          <button type="button" class="qt-tile" data-go="notes" data-total="3"><span class="qt-badge">3</span></button>
          <button type="button" class="qt-tile" data-go="mail" data-total="2"><span class="qt-badge">2</span></button>
        </div>
        <div class="qt-screen" data-screen="notes" data-snoop-locked="1"></div>
        <div class="qt-screen" data-screen="mail"></div>
      </div></div>`;

    const rtLnt = bootRuntime(makeNavHtml('data-snooping="1" data-snoop-active="1" data-snoop-trace="0" data-snoop-locked-apps=\'["notes"]\''));
    rtLnt.doc.querySelector('[data-act="view"]').click();
    assert.equal(rtLnt.msgs().filter(m => m.phx === 'photoview').length, 0, 'LNT snoop skips photoview');
    rtLnt.doc.querySelector('[data-go="mail"]').click();
    assert.ok(rtLnt.msgs().some(m => m.phx === 'photo' && m.op === 'lockHidden'), '6C snoop regate posts lockHidden');
    assert.equal(rtLnt.msgs().filter(m => m.phx === 'seen').length, 0, 'LNT snoop skips seen');
    assert.ok(rtLnt.doc.querySelector('[data-go="mail"] .qt-badge'), 'LNT snoop keeps badge');

    const rtTrace = bootRuntime(makeNavHtml('data-snooping="1" data-snoop-active="1" data-snoop-trace="1" data-snoop-locked-apps=\'["notes"]\''));
    rtTrace.doc.querySelector('[data-act="view"]').click();
    assert.equal(rtTrace.msgs().filter(m => m.phx === 'photoview').length, 1, 'leaveTrace 6C snoop posts photoview');
    rtTrace.doc.querySelector('[data-act="photo-lock-hidden"]').click();
    assert.ok(rtTrace.msgs().some(m => m.phx === 'photo' && m.op === 'lockHidden'));
    rtTrace.doc.querySelector('[data-go="notes"]').click();
    assert.equal(rtTrace.msgs().filter(m => m.phx === 'seen').length, 0, 'locked app skips seen even with leaveTrace');
    assert.ok(rtTrace.doc.querySelector('[data-go="notes"] .qt-badge'), 'locked app keeps badge');

    const rtBare = bootRuntime(makeNavHtml('data-snooping="1"'));
    rtBare.doc.querySelector('[data-act="view"]').click();
    rtBare.doc.querySelector('[data-go="mail"]').click();
    assert.equal(rtBare.msgs().filter(m => m.phx === 'photoview').length, 0);
    assert.equal(rtBare.msgs().filter(m => m.phx === 'photo' && m.op === 'lockHidden').length, 0, 'bare 6B skips lockHidden');
});

/* ---------------- T7: M2, M8, M9, L1, M12, L8, N1 & invariants ---------------- */

test('P6C-2A2 T7: opt-in prefix/rename, lazy mount/deferral, customAppDoc guards, CSS rules, and invariants', () => {
    const story = baseStory({
        apps: [
            ...baseStory().apps.filter(a => a.id !== 'wallet' && a.id !== 'music' && a.id !== 'clock'),
            { id: 'pay', label: 'Pay', icon: '💳', type: 'wallet', color: '#10b981' },
            { id: 'music', label: 'Music', icon: '🎵', type: 'music', color: '#a855f7' },
            { id: 'clock', label: 'Clock', icon: '⏰', type: 'clock', color: '#f59e0b' },
            { id: 'music-news', label: 'Music News', icon: '📰', type: 'news', color: '#0ea5e9', pool: [{ id: 'mn1', title: 'POOL_HEADLINE_OK', body: 'hi' }] },
            { id: 'clock-tower', label: 'Clock Tower', icon: '🗼', type: 'custom', custom: true, code: '<div>tower</div>' },
        ],
    });
    const eng = createEngine(story);
    const th = makeThread(eng, '[bob] hi\n[ALERT:pay|PAY_ALERT_LEAK]\n[ALERT:pay-send|PAY_SUB_LEAK]');

    // M2: music-news & clock-tower unaffected when music/clock disabled; renamed pay disabled
    const disHtml = eng.renderPhone(th, {
        interactive: true,
        optInApps: { wallet: false, music: false, clock: false, maps: true, voicememos: true },
        startScreen: 'pay-send',
        extraFeeds: { pay: [{ id: 'p1', title: 'PAY_FEED_LEAK' }] },
    });
    const disDoc = parseHtml(disHtml);
    const disFrame = disDoc.querySelector('.qt-phone-frame');
    const disList = JSON.parse(disFrame.dataset.disabledApps);
    assert.ok(disList.includes('pay') && disList.includes('music') && disList.includes('clock'));
    assert.ok(!disList.includes('music-news') && !disList.includes('clock-tower'));
    assert.ok(!disHtml.includes('PAY_ALERT_LEAK') && !disHtml.includes('PAY_SUB_LEAK') && !disHtml.includes('PAY_FEED_LEAK'));
    assert.ok(disDoc.querySelector('[data-screen="apps"]').classList.contains('is-active'), 'disabled startScreen redirects to apps');
    const rtDis = bootRuntime(disHtml);
    rtDis.doc.querySelector('[data-go="music-news"]').click();
    assert.ok(rtDis.doc.querySelector('[data-screen="music-news"]').classList.contains('is-active'));

    // M8: single srcdoc assignment via setAttribute (no double property+attr write)
    const ctFrame = rtDis.doc.querySelector('[data-screen="clock-tower"] iframe[data-lazy-srcdoc]');
    assert.ok(ctFrame);
    rtDis.doc.querySelector('[data-go="clock-tower"]').click();
    assert.equal(ctFrame._srcdocAttrSets, 1, 'mountLazyFrames should call setAttribute("srcdoc") once');
    assert.equal(ctFrame._srcdocPropSets, 0, 'mountLazyFrames should not also assign f.srcdoc property');
    assert.ok(ctFrame.getAttribute('srcdoc'));

    // M8: eagerCustomApps while locked (no passcode) still defers to data-lazy-srcdoc
    const lockedEager = eng.renderPhone(th, {
        interactive: true,
        eagerCustomApps: true,
        deviceState: { locked: true },
    });
    const leFrame = parseHtml(lockedEager).querySelector('[data-screen="clock-tower"] iframe');
    assert.ok(leFrame && leFrame.hasAttribute('data-lazy-srcdoc') && !leFrame.hasAttribute('srcdoc'));

    // M8: hasScr & mountLazyFrames skip disabled app
    const disBoot = bootRuntime(`<div class="qt-phone-frame is-interactive" data-start="music" data-disabled-apps='["music"]'>
      <div class="qt-phone-shell">
        <div class="qt-screen is-active" data-screen="chat"></div>
        <div class="qt-screen" data-screen="music"><iframe data-appid="music" data-lazy-srcdoc="&lt;p&gt;x&lt;/p&gt;"></iframe></div>
      </div></div>`);
    assert.ok(!disBoot.doc.querySelector('[data-screen="music"]').classList.contains('is-active'));
    assert.equal(disBoot.doc.querySelector('iframe')._srcdocAttrSets, 0);

    // M9: inline phxsearch in <template> hydrates on click; app.pool & snoopLog not stubbed; finishUnlock hydrates lazy startScreen
    const inlineHtml = eng.renderPhone(th, {
        interactive: false,
        snoopLog: [{ kind: 'unlock', actorLabel: 'Unknown', detail: 'LOG_OK' }],
    });
    const rtIn = bootRuntime(inlineHtml);
    assert.ok(rtIn.doc.querySelector('template[data-lazy-screen="phxsearch"]'));
    assert.ok(rtIn.doc.querySelector('template[data-lazy-screen="music-news"]'), 'app.pool app must not be stubbed');
    assert.ok(rtIn.doc.querySelector('template[data-lazy-screen="settings"]'), 'settings with snoopLog must not be stubbed');
    rtIn.doc.querySelector('[data-go="phxsearch"]').click();
    assert.ok(rtIn.doc.querySelector('[data-screen="phxsearch"].is-active'));

    const lockedInline = eng.renderPhone(th, {
        interactive: false,
        deviceState: { locked: true },
        startScreen: 'social',
        extraFeeds: { social: [{ id: 's1', by: 'bob', text: 'SOCIAL_LAZY_OK' }] },
    });
    const rtLi = bootRuntime(lockedInline);
    assert.ok(rtLi.doc.querySelector('template[data-lazy-screen="social"]'));
    rtLi.doc.querySelector('[data-act="unlock"]').click();
    assert.ok(rtLi.doc.querySelector('[data-screen="social"].is-active'), 'finishUnlock must hydrate lazy startScreen');

    // M9: strictDefer emits deferred stubs for apps and phxsearch without leaking hidden posts
    const strictHtml = eng.renderPhone(th, {
        interactive: false,
        deferHidden: true,
        extraFeeds: { social: [{ id: 's1', by: 'bob', text: 'STRICT_HIDDEN_POST' }] },
    });
    assert.ok(!strictHtml.includes('STRICT_HIDDEN_POST'));
    const sDoc = parseHtml(strictHtml);
    assert.ok(sDoc.querySelector('[data-screen="apps"][data-deferred="1"]'));
    assert.ok(sDoc.querySelector('[data-screen="phxsearch"][data-deferred="1"]'));

    // L1: customAppDoc owner & data guards + exact 2 <style> tags + jsJson does not escape '>'
    const keysBefore = Object.keys(eng.CHAR_BY_KEY).sort();
    const protoRow = JSON.parse('{"by":"alice","item":"a>b","__proto__":{"polluted":1}}');
    const app = {
        id: 'shop', label: 'Shop', custom: true, code: '<div>shop</div>',
        data: {
            orders: [{ by: 'unknown', item: 'UNK' }, { by: 'toString', item: 'TS' }, protoRow],
            bookings: 'not-an-array',
            logs: { bad: true },
        },
    };
    for (const badOwner of ['unknown', { id: 'unknown' }, 'toString', '__proto__']) {
        const boot = extractBootJson(eng.customAppDoc(app, badOwner));
        assert.deepEqual(boot.data.orders, [], `expected empty orders for ${JSON.stringify(badOwner)}`);
        assert.deepEqual(boot.data.bookings, []);
        assert.deepEqual(boot.data.logs, []);
    }
    assert.deepEqual(Object.keys(eng.CHAR_BY_KEY).sort(), keysBefore, 'CHAR_BY_KEY must not be mutated by bad owners');
    const aliceDoc = eng.customAppDoc(app, { id: ' alice ', name: 'Alice' }).doc;
    assert.equal((aliceDoc.match(/<style\b/gi) || []).length, 2, 'customAppDoc must keep exact 2 <style> tags');
    assert.ok(aliceDoc.includes('"a>b"'), 'jsJson must not escape >');
    assert.ok(!aliceDoc.includes('polluted'), 'safeCopy must strip __proto__ from kept order rows');
    const aliceBoot = extractBootJson(aliceDoc);
    assert.equal(aliceBoot.data.orders.length, 1);
    assert.deepEqual(aliceBoot.data.bookings, []);
    assert.deepEqual(aliceBoot.data.logs, []);

    // CSP invariants
    assert.ok(CUSTOM_APP_CSP && !CUSTOM_APP_CSP.includes('fonts.googleapis.com'));
    assert.ok(CUSTOM_APP_CSP_FONTS.includes('fonts.googleapis.com') && CUSTOM_APP_CSP_FONTS.includes('fonts.gstatic.com'));
    const srcdoc = eng.buildSrcdoc('PHONE', '<div>hi</div>', 'f1');
    assert.ok(srcdoc.includes("frame-src 'none'"));

    // CSS assertions: M12, L8, N1, H4
    const css = PHONE_CSS_FN({});
    assert.ok(/:root\{[^}]*--phx-accent2-ink:#ffffff/.test(css), 'L8: :root defines --phx-accent2-ink');
    assert.ok(/\.qt-burner-badge\.is-on\{[^}]*var\(--phx-accent2-ink,#fff\)/.test(css), 'L8: burner badge uses --phx-accent2-ink');
    const warnRule = css.match(/\.qt-alert--warning\{[^}]+\}/);
    assert.ok(warnRule && !warnRule[0].includes('#f97316') && warnRule[0].includes('color-mix('), 'L8: warning alert mixes tokens');
    assert.ok(/\.qwl-amt\.is-in\{[^}]*color-mix\(in srgb,var\(--phx-ok/.test(APPS_CSS), 'L8: .qwl-amt.is-in mixes --phx-ok with fg');
    assert.ok(/\.qt-lock-alerts\{[^}]*max-height:40%;overflow-y:auto/.test(css), 'M12: .qt-lock-alerts caps height and scrolls');
    const glassSpec = specificityOf('.qt-phone-frame[data-surface="light"][data-themed="1"] .glass');
    assert.deepEqual(glassSpec, [0, 4, 0]);
    for (const sev of ['info', 'advisory', 'watch', 'warning', 'extreme']) {
        const sel = `.qt-phone-frame[data-surface][data-themed="1"] .qt-lock-alert.qt-alert--${sev}`;
        assert.ok(css.includes(sel), `M12: missing elevated selector ${sel}`);
        assert.deepEqual(specificityOf(sel), [0, 5, 0]);
    }
    assert.ok(/\.qt-cb-chip\{[^}]*display:inline-block/.test(css), 'N1: .qt-cb-chip uses inline-block');
    assert.ok(css.includes('.qt-cb-card.is-meme.has-cb-badge .qt-meme-caption-bottom{bottom:22px}'), 'N1: meme caption shift scoped to has-cb-badge');
    assert.ok(css.includes('.qt-alerts:not(.is-modal) .qt-alerts-backdrop{display:none}'), 'H4: non-modal alerts hide backdrop');
});

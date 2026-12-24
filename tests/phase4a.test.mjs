import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, windowObj, docObj, elements, prompts, toasts, readyCallbacks, events, setFetch } = mock;

// Track document listeners so we can dispatch pointerdown/click/keydown in tests.
const capturedDocListeners = new Map();
const origDocAdd = docObj.addEventListener.bind(docObj);
const origDocRem = docObj.removeEventListener.bind(docObj);
docObj.addEventListener = (type, fn, opts) => {
    if (!capturedDocListeners.has(type)) capturedDocListeners.set(type, []);
    capturedDocListeners.get(type).push(fn);
    origDocAdd(type, fn, opts);
};
docObj.removeEventListener = (type, fn, opts) => {
    capturedDocListeners.set(type, (capturedDocListeners.get(type) || []).filter(x => x !== fn));
    origDocRem(type, fn, opts);
};
const dispatchDoc = (type, ev) => {
    for (const fn of [...(capturedDocListeners.get(type) || [])]) fn(ev);
};

globalThis.innerWidth = 1280;
globalThis.innerHeight = 900;

const NOTIF = await import('../src/notifications.js');
const UIH = await import('../src/ui-helpers.js');
const MEM = await import('../src/memory.js');
const ENG = await import('../src/engine.js');
const RT = await import('../src/phone-runtime.js');
const RULES = await import('../src/rules.js');
const PROF = await import('../src/profiles.js');
const PCSS = await import('../src/phone-css.js');
const AI = await import('../src/ai.js');
const IDX = await import('../index.js');

const origCreateElement = docObj.createElement;
const origBodyAppend = docObj.body.appendChild;
const origGetById = docObj.getElementById;
const origQuerySel = docObj.querySelector;

function resetSt() {
    if (IDX.state.askStartTimer) { clearTimeout(IDX.state.askStartTimer); IDX.state.askStartTimer = null; }
    if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
    docObj.createElement = origCreateElement;
    docObj.body.appendChild = origBodyAppend;
    docObj.getElementById = origGetById;
    docObj.querySelector = origQuerySel;
    docObj.activeElement = null;
    elements.clear();
    globalThis.innerWidth = 1280;
    globalThis.innerHeight = 900;
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [];
    stCtx.characters = [];
    stCtx.characterId = 0;
    stCtx.groupId = '';
    stCtx.name1 = 'Alice';
    stCtx.name2 = 'Story';
    stCtx._chatId = 'chat-p4a';
    stCtx.generateRaw = async () => '{}';
    stCtx.callGenericPopup = async () => true;
    setFetch(async () => ({ ok: false, status: 404, text: async () => '', json: async () => ({}), blob: async () => new Blob() }));
    prompts.clear();
    toasts.length = 0;
    IDX.state.chatEpoch++;
    IDX.state.settingsScope = 'global';
    IDX.state.sceneCache = null;
    IDX.state.scriptCache.clear();
    IDX.state.undo = [];
    IDX.state.des = null;
    IDX.state.pop = { pov: null, ckey: null, key: null, screen: null, activeScreen: null, fresh: null, openPhoto: null, lockOnce: false, event: false };
    IDX.state.popScreens = Object.create(null);
    IDX.state.swQuery = '';
    IDX.state.swSummary = null;
    IDX.state.popFrame = null;
    IDX.state.trayOpen = false;
    IDX.state.engine = null;
    IDX.state.mediaReady = false;
    IDX.state.media.scannedAt = 0;
    IDX.state.media.scannedFor = null;
    IDX.state.memory.mem = null;
    IDX.state.memory.sharedFeeds = new Set(['news', 'forum', 'calendar']);
    IDX.state.memory.file = null;
    IDX.state.memory.loadError = null;
    IDX.state.memory.save = () => {};
    const s = IDX.S();
    s.ai.pauseBackground = true; // avoid unintended backlog AI calls during pop-out tests
    s.fillerMode = 'canned';
    s.flavorChats = 0;
    s.photos.autoScan = false;
    s.weather.askStart = false;
    return s;
}

function makeChat(castIds = ['alice', 'bob', 'carol']) {
    const m = MEM.emptyMemory('chat-p4a');
    for (const id of castIds) {
        m.cast[id] = { id, name: id[0].toUpperCase() + id.slice(1), handle: id, hasPhone: true, kind: 'character' };
    }
    IDX.state.memory.mem = m;
    IDX.rebuildEngine();
    return m;
}

function addBlock(m, key, pov, lines, { order = 1, ckey = null, kind = 'user', header = '' } = {}) {
    const script = `[[PHONE:${pov.toUpperCase()}${header ? ':' + header : ''}]]\n${lines.join('\n')}`;
    m.blocks[key] = { key, kind, order, pov, ckey: ckey || '', script, at: 1000 + order };
}

/** Lightweight DOM node supporting attributes, dataset, classList, events, and simple CSS selectors. */
function createMiniDom(ownerDoc = null) {
    const listenersMap = new WeakMap();
    const doc = ownerDoc || {
        activeElement: null,
        _ls: new Map(),
        addEventListener(t, fn) { if (!this._ls.has(t)) this._ls.set(t, []); this._ls.get(t).push(fn); },
        removeEventListener(t, fn) { this._ls.set(t, (this._ls.get(t) || []).filter(x => x !== fn)); },
        dispatch(t, ev) { for (const fn of [...(this._ls.get(t) || [])]) fn(ev); },
    };

    const matchesSimple = (el, sel) => {
        if (!el || el.nodeType !== 1) return false;
        const s = sel.trim();
        if (s === '*') return true;
        // Parse tag, #id, .class, [attr], [attr="val"]
        let rest = s;
        const tagM = /^([a-zA-Z0-9_-]+)/.exec(rest);
        if (tagM) {
            if (el.tagName !== tagM[1].toUpperCase()) return false;
            rest = rest.slice(tagM[0].length);
        }
        while (rest.length) {
            let m;
            if ((m = /^#([a-zA-Z0-9_-]+)/.exec(rest))) {
                if (el.id !== m[1]) return false;
            } else if ((m = /^\.([a-zA-Z0-9_-]+)/.exec(rest))) {
                if (!el.classList.contains(m[1])) return false;
            } else if ((m = /^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/.exec(rest))) {
                const attr = m[1];
                const has = el.hasAttribute(attr);
                if (!has) return false;
                if (m[2] !== undefined && el.getAttribute(attr) !== m[2]) return false;
            } else {
                return false;
            }
            rest = rest.slice(m[0].length);
        }
        return true;
    };

    const matchesSel = (el, selector) => {
        for (const part of selector.split(',')) {
            const tokens = part.trim().split(/\s+/).filter(Boolean);
            if (!tokens.length) continue;
            if (!matchesSimple(el, tokens[tokens.length - 1])) continue;
            let cur = el.parentNode;
            let ok = true;
            for (let i = tokens.length - 2; i >= 0; i--) {
                while (cur && !matchesSimple(cur, tokens[i])) cur = cur.parentNode;
                if (!cur) { ok = false; break; }
                cur = cur.parentNode;
            }
            if (ok) return true;
        }
        return false;
    };

    const VOID = new Set(['IMG', 'INPUT', 'BR', 'HR', 'META', 'LINK']);
    const decodeEnt = s => String(s)
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

    function setConnected(node, on) {
        node.isConnected = !!on;
        if (!on && doc.activeElement === node) doc.activeElement = null;
        for (const ch of node.children) setConnected(ch, on);
    }
    function detachChildren(parent) {
        for (const ch of parent.children) {
            ch.parentNode = null;
            setConnected(ch, false);
        }
        parent.children = [];
    }

    function parseInto(parent, html) {
        detachChildren(parent);
        parent._text = '';
        const str = String(html || '');
        const stack = [parent];
        const re = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^<>]*?)?)\s*(\/?)>|([^<]+)/g;
        let m;
        while ((m = re.exec(str))) {
            const top = stack[stack.length - 1];
            if (m[0].startsWith('<!--')) continue;
            if (m[1]) {
                const closeTag = m[1].toUpperCase();
                for (let i = stack.length - 1; i > 0; i--) {
                    if (stack[i].tagName === closeTag) { stack.length = i; break; }
                }
            } else if (m[2]) {
                const node = makeNode(m[2]);
                const attrStr = m[3] || '';
                const are = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
                let am;
                while ((am = are.exec(attrStr))) {
                    const name = am[1];
                    const val = am[2] !== undefined ? decodeEnt(am[2]) : am[3] !== undefined ? decodeEnt(am[3]) : am[4] !== undefined ? decodeEnt(am[4]) : '';
                    node.setAttribute(name, val);
                }
                top.appendChild(node);
                if (!m[4] && !VOID.has(node.tagName)) stack.push(node);
            } else if (m[5]) {
                top._text += decodeEnt(m[5]);
            }
        }
    }

    const toKebab = k => k.replace(/([A-Z])/g, '-$1').toLowerCase();

    function makeNode(tag = 'div') {
        const attrs = new Map();
        const classes = new Set();
        const styleMap = new Map();
        let _html = '';
        const node = {
            nodeType: 1,
            tagName: String(tag).toUpperCase(),
            ownerDocument: doc,
            parentNode: null,
            children: [],
            _text: '',
            hidden: false,
            disabled: false,
            open: false,
            value: '',
            srcdoc: '',
            tabIndex: -1,
            scrollTop: 0,
            scrollLeft: 0,
            scrollHeight: 100,
            offsetLeft: 0,
            offsetTop: 0,
            isConnected: String(tag).toUpperCase() === 'BODY',
            get parentElement() { return this.parentNode; },
            get id() { return attrs.get('id') || ''; },
            set id(v) { attrs.set('id', String(v)); },
            get title() { return attrs.get('title') || ''; },
            set title(v) { attrs.set('title', String(v)); },
            get name() { return attrs.get('name') || ''; },
            set name(v) { attrs.set('name', String(v)); },
            get className() { return [...classes].join(' '); },
            set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
            get firstChild() { return this.children[0] || null; },
            get textContent() { return this._text + this.children.map(c => c.textContent).join(''); },
            set textContent(v) { detachChildren(this); this._text = String(v == null ? '' : v); },
            get innerHTML() { return _html; },
            set innerHTML(v) { _html = String(v == null ? '' : v); parseInto(this, _html); },
            classList: {
                add(...cs) { cs.forEach(c => c && classes.add(c)); },
                remove(...cs) { cs.forEach(c => classes.delete(c)); },
                toggle(c, on) { if (on === undefined) on = !classes.has(c); if (on) classes.add(c); else classes.delete(c); return on; },
                contains(c) { return classes.has(c); },
            },
            style: {
                setProperty(k, v) { styleMap.set(k, String(v)); },
                getPropertyValue(k) { return styleMap.get(k) || ''; },
                removeProperty(k) { styleMap.delete(k); },
            },
            dataset: new Proxy({}, {
                get(_t, k) { if (typeof k !== 'string') return undefined; return attrs.get('data-' + toKebab(k)); },
                set(_t, k, v) { attrs.set('data-' + toKebab(String(k)), String(v)); return true; },
                has(_t, k) { return typeof k === 'string' && attrs.has('data-' + toKebab(k)); },
            }),
            setAttribute(k, v) {
                const sv = String(v);
                attrs.set(k, sv);
                if (k === 'class') this.className = sv;
                else if (k === 'hidden') this.hidden = true;
                else if (k === 'disabled') this.disabled = true;
                else if (k === 'open') this.open = true;
                else if (k === 'value') this.value = sv;
                else if (k === 'tabindex') this.tabIndex = Number(sv);
            },
            getAttribute(k) {
                if (k === 'class') return this.className;
                if (k === 'hidden') return this.hidden ? '' : null;
                if (k === 'disabled') return this.disabled ? '' : null;
                return attrs.has(k) ? attrs.get(k) : null;
            },
            hasAttribute(k) {
                if (k === 'hidden') return this.hidden;
                if (k === 'disabled') return this.disabled;
                if (k === 'open') return this.open;
                return attrs.has(k);
            },
            removeAttribute(k) {
                attrs.delete(k);
                if (k === 'hidden') this.hidden = false;
                if (k === 'disabled') this.disabled = false;
                if (k === 'open') this.open = false;
            },
            appendChild(ch) {
                if (ch.parentNode) ch.remove();
                ch.parentNode = this;
                this.children.push(ch);
                setConnected(ch, this.isConnected);
                return ch;
            },
            append(...chs) { chs.forEach(c => this.appendChild(c)); },
            insertBefore(ch, ref) {
                if (ch.parentNode) ch.remove();
                ch.parentNode = this;
                const i = ref ? this.children.indexOf(ref) : -1;
                if (i >= 0) this.children.splice(i, 0, ch);
                else this.children.push(ch);
                setConnected(ch, this.isConnected);
                return ch;
            },
            remove() {
                if (!this.parentNode) { setConnected(this, false); return; }
                this.parentNode.children = this.parentNode.children.filter(c => c !== this);
                this.parentNode = null;
                setConnected(this, false);
            },
            replaceWith(next) {
                if (!this.parentNode) return;
                const p = this.parentNode;
                const i = p.children.indexOf(this);
                if (i < 0) return;
                if (next.parentNode) next.remove();
                next.parentNode = p;
                p.children[i] = next;
                this.parentNode = null;
                setConnected(this, false);
                setConnected(next, p.isConnected);
            },
            cloneNode(deep = false) {
                const cp = makeNode(this.tagName);
                for (const [k, v] of attrs.entries()) cp.setAttribute(k, v);
                cp.className = this.className;
                cp.hidden = this.hidden;
                cp.disabled = this.disabled;
                cp.open = this.open;
                cp.value = this.value;
                cp._text = this._text;
                if (deep) for (const ch of this.children) cp.appendChild(ch.cloneNode(true));
                return cp;
            },
            contains(other) {
                let cur = other;
                while (cur) { if (cur === this) return true; cur = cur.parentNode; }
                return false;
            },
            matches(sel) { return matchesSel(this, sel); },
            closest(sel) {
                let cur = this;
                while (cur) { if (matchesSel(cur, sel)) return cur; cur = cur.parentNode; }
                return null;
            },
            querySelectorAll(sel) {
                const out = [];
                const walk = n => {
                    for (const ch of n.children) {
                        if (matchesSel(ch, sel)) out.push(ch);
                        walk(ch);
                    }
                };
                walk(this);
                return out;
            },
            querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
            focus() { doc.activeElement = this; },
            blur() { if (doc.activeElement === this) doc.activeElement = null; },
            setSelectionRange(s, e, d) { this.selectionStart = s; this.selectionEnd = e; this.selectionDirection = d; },
            setPointerCapture() {},
            scrollIntoView() {},
            getBoundingClientRect() { return { left: 100, top: 100, right: 465, bottom: 800, width: 365, height: 700 }; },
            addEventListener(type, fn, opts) {
                const capture = opts === true || !!(opts && opts.capture);
                if (!listenersMap.has(this)) listenersMap.set(this, []);
                listenersMap.get(this).push({ type, fn, capture });
            },
            removeEventListener(type, fn, opts) {
                const capture = opts === true || !!(opts && opts.capture);
                const list = listenersMap.get(this) || [];
                listenersMap.set(this, list.filter(x => !(x.type === type && x.fn === fn && x.capture === capture)));
            },
            dispatchEvent(ev) {
                const e = Object.assign({
                    target: this,
                    bubbles: true,
                    defaultPrevented: false,
                    _stopped: false,
                    preventDefault() { this.defaultPrevented = true; },
                    stopPropagation() { this._stopped = true; },
                }, ev);
                const path = [];
                let cur = this;
                while (cur) { path.push(cur); cur = cur.parentNode; }
                // Capture
                for (let i = path.length - 1; i >= 0 && !e._stopped; i--) {
                    for (const l of [...(listenersMap.get(path[i]) || [])]) {
                        if (l.type === e.type && l.capture) l.fn(e);
                    }
                }
                // Bubble
                for (let i = 0; i < path.length && !e._stopped; i++) {
                    if (i > 0 && !e.bubbles) break;
                    for (const l of [...(listenersMap.get(path[i]) || [])]) {
                        if (l.type === e.type && !l.capture) l.fn(e);
                    }
                }
                return !e.defaultPrevented;
            },
        };
        return node;
    }

    return { doc, makeNode };
}

test('1. monotonic sequence counters survive 40/60/120/200 slice caps & reject prototype keys', () => {
    resetSt();
    const m = makeChat(['alice', 'bob']);
    const M = IDX.state.memory;

    // Baseline both phones at 0.
    assert.equal(IDX.unreadFor('alice'), 0);
    assert.equal(IDX.unreadFor('bob'), 0);

    // Private feed (40 slice cap).
    M.addFeed('alice', 'notes', Array.from({ length: 40 }, (_, i) => ({ title: `Note ${i}` })));
    assert.equal(m.phones.alice.feeds.notes.length, 40);
    assert.equal(m.phones.alice.feedSeq.notes, 40);
    assert.equal(IDX.unreadFor('alice'), 40);
    assert.equal(IDX.markAppSeen('alice', 'notes'), true);
    assert.equal(IDX.unreadFor('alice'), 0);
    M.addFeed('alice', 'notes', Array.from({ length: 5 }, (_, i) => ({ title: `Extra ${i}` })));
    assert.equal(m.phones.alice.feeds.notes.length, 40);
    assert.equal(m.phones.alice.feedSeq.notes, 45);
    assert.equal(IDX.unreadFor('alice'), 5);
    assert.equal(IDX.unreadFor('bob'), 0);
    IDX.markAppSeen('alice', 'notes');

    // Public news feed (60 slice cap) + duplicate title does not bump.
    M.addPublic('news', Array.from({ length: 60 }, (_, i) => ({ title: `Headline ${i}` })));
    assert.equal(m.publicFeeds.news.length, 60);
    assert.equal(m.sharedSeq.news, 60);
    assert.equal(M.addPublic('news', [{ title: 'Headline 59' }]).length, 0);
    assert.equal(m.sharedSeq.news, 60);
    IDX.markAppSeen('alice', 'news');
    assert.equal(IDX.unreadFor('alice'), 0);
    M.addPublic('news', Array.from({ length: 4 }, (_, i) => ({ title: `Breaking ${i}` })));
    assert.equal(m.publicFeeds.news.length, 60);
    assert.equal(m.sharedSeq.news, 64);
    assert.equal(IDX.unreadFor('alice'), 4);
    assert.equal(IDX.unreadFor('bob'), 4);
    IDX.markAppSeen('bob', 'news');
    assert.equal(IDX.unreadFor('alice'), 0);

    // Public forum feed (120 slice cap).
    M.addPublic('forum', Array.from({ length: 120 }, (_, i) => ({ community: 'town', title: `Thread ${i}` })));
    assert.equal(m.publicFeeds.forum.length, 120);
    assert.equal(m.sharedSeq.forum, 120);
    IDX.markAppSeen('alice', 'forum');
    M.addPublic('forum', Array.from({ length: 3 }, (_, i) => ({ community: 'town', title: `Fresh ${i}` })));
    assert.equal(m.publicFeeds.forum.length, 120);
    assert.equal(m.sharedSeq.forum, 123);
    assert.equal(IDX.unreadFor('alice'), 3);
    assert.equal(IDX.unreadFor('bob'), 3);
    IDX.markAppSeen('alice', 'forum');

    // Chat threadSummaries (200 slice cap).
    addBlock(m, 'u:1', 'alice', Array.from({ length: 205 }, (_, i) => `[bob] 10:00** msg ${i}`), { order: 1, header: 'WITH=bob' });
    const sums1 = IDX.threadSummaries(Infinity, 'alice');
    assert.equal(sums1.length, 1);
    assert.equal(sums1[0].lines.length, 200);
    assert.equal(sums1[0].totalLines, 205);
    const ckey = sums1[0].ckey;
    assert.equal(IDX.unreadFor('alice'), 205);
    IDX.markAppSeen('alice', 'c:' + ckey);
    assert.equal(IDX.unreadFor('alice'), 0);
    addBlock(m, 'u:2', 'alice', ['[bob] 10:05** after cap 1', '[bob] 10:06** after cap 2'], { order: 2, header: 'WITH=bob' });
    const sums2 = IDX.threadSummaries(Infinity, 'alice');
    assert.equal(sums2[0].lines.length, 200);
    assert.equal(sums2[0].totalLines, 207);
    assert.equal(IDX.unreadFor('alice'), 2);
    // Bob's DM read state is independent.
    assert.equal(IDX.unreadFor('bob'), 207);
    IDX.markAppSeen('alice', 'c:' + ckey);

    // Camera roll / gallery past 40 camera feed cap.
    M.addFeed('alice', 'camera', Array.from({ length: 40 }, (_, i) => ({ img: `cam-${i}`, by: 'alice' })));
    IDX.markAppSeen('alice', 'camera');
    IDX.markAppSeen('alice', 'gallery');
    assert.equal(IDX.unreadFor('alice'), 0);
    M.addFeed('alice', 'camera', [{ img: 'cam-40', by: 'alice' }, { img: 'cam-41', by: 'alice' }]);
    const det = IDX.unreadFor('alice', { detail: true });
    assert.equal(det.apps.camera.unread, 2);
    assert.equal(det.apps.gallery.unread, 2);

    // Prototype-key rejection (including raw keys before slug() strips underscores).
    for (const bad of ['__proto__', 'constructor', 'prototype']) {
        assert.deepEqual(M.addFeed('alice', bad, [{ title: 'x' }]), []);
        assert.deepEqual(M.addFeed(bad, 'notes', [{ title: 'x' }]), []);
        assert.deepEqual(M.addPublic(bad, [{ title: 'x' }]), []);
        assert.equal(IDX.unreadFor(bad), 0);
        assert.equal(IDX.markAppSeen('alice', bad), false);
        assert.equal(IDX.markAppSeen(bad, 'notes'), false);
        assert.equal(IDX.markAppSeen('alice', 'c:' + bad), false);
        assert.equal(NOTIF.bumpSharedSeq(m, bad, 1), 0);
        assert.equal(NOTIF.bumpPrivateSeq(m.phones.alice, bad, 1), 0);
        NOTIF.onPublicRemoved(m, bad, [{ title: 'x', _seq: 1 }], []);
        NOTIF.onPrivateRemoved(m.phones.alice, bad, [{ title: 'x', _seq: 1 }], []);
        NOTIF.onShareFeedMove(m, m.phones.alice, bad, 1, 1);
    }
    const blank = {};
    assert.equal(NOTIF.markSeen(blank, 'alice', '__proto__'), false);
    assert.equal(Object.keys(blank).length, 0);
    assert.equal(M.shareFeeds(['__proto__', 'constructor', 'prototype']), false);
    assert.equal(NOTIF.computeUnreadSummary(m, { ids: ['__proto__'] }).byPhone.proto, undefined);
    assert.equal(NOTIF.markAllSeen(m, '__proto__'), false);
    NOTIF.markAllSeen(m, null, { ids: ['__proto__'] });
    assert.equal(Object.prototype.hasOwnProperty.call(m.phones, 'proto'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(m.sharedSeq, 'proto'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(m.sharedFeedsDone || {}, 'proto'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(m.phones.alice.feedSeq, 'proto'), false);
    assert.equal(({}).polluted, undefined);
});

test('2. idempotent non-destructive legacy ph.seen migration & shareFeeds without false flood', async () => {
    resetSt();
    const legacy = {
        version: 2,
        chatId: 'chat-legacy',
        relV: 3,
        cast: {
            alice: { id: 'alice', name: 'Alice', hasPhone: true, area: 'Tokyo' },
            bob: { id: 'bob', name: 'Bob', hasPhone: true },
            carol: { id: 'carol', name: 'Carol', hasPhone: true },
        },
        blocks: {},
        publicFeeds: {
            news: [
                { title: 'T1', area: 'Tokyo' },
                { title: 'T2', area: 'Tokyo' },
                { title: 'T3', area: 'global' },
                { title: 'P1', area: 'Paris' },
                { title: 'P2', area: 'Paris' },
            ],
            forum: Array.from({ length: 120 }, (_, i) => ({ title: `Old thread ${i}` })),
            social: Array.from({ length: 40 }, (_, i) => ({ text: `Pub ${i}` })),
        },
        weather: {
            climate: 'temperate',
            today: '2026-03-14',
            days: { '2026-03-14': { cond: 'sunny', hi: 60, lo: 45, src: 'model' } },
        },
        phones: {
            alice: {
                apps: [],
                feeds: {
                    notes: Array.from({ length: 40 }, (_, i) => ({ title: `N${i}` })),
                    social: Array.from({ length: 40 }, (_, i) => ({ text: `Priv ${i}` })),
                },
                appState: {},
                // Alice read all 3 Tokyo-visible news, all 120 forum, all 40 notes, capped 60/60 hybrid social, capped 200/200 chat.
                seen: { news: 3, forum: 120, notes: 40, social: 60, gallery: 0, 'c:D:alice+bob': 200 },
            },
            bob: {
                apps: [],
                feeds: { notes: [{ title: 'B1' }, { title: 'B2' }, { title: 'B3' }] },
                appState: {},
                // Bob had 1 unread news, 1 unread note, 3 unread chat lines.
                seen: { news: 4, forum: 120, notes: 2, social: 40, gallery: 0, 'c:D:alice+bob': 197 },
            },
            // Carol never opened her phone in legacy save.
            carol: { apps: [], feeds: { notes: [{ title: 'C1' }] }, appState: {} },
        },
    };
    addBlock(legacy, 'u:big', 'alice', Array.from({ length: 220 }, (_, i) => `[bob] 09:00** old ${i}`), { order: 1, ckey: 'D:alice+bob', header: 'WITH=bob' });

    const aliceSeenOrig = JSON.parse(JSON.stringify(legacy.phones.alice.seen));
    stCtx._chatId = 'chat-legacy';
    setFetch(async url => {
        if (String(url).includes('/user/files/phonesim-')) {
            return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(legacy)) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
    });

    const M = new MEM.PhoneMemory();
    M.save = () => {};
    const opened = await M.open();
    assert.ok(opened);
    assert.equal(opened.notifV, NOTIF.NOTIF_VERSION);
    // Non-destructive: legacy ph.seen untouched.
    assert.deepEqual(opened.phones.alice.seen, aliceSeenOrig);
    // Idempotent: second migration is a no-op.
    const snapBefore = JSON.stringify({ seq: opened.sharedSeq, seen: opened.sharedSeen, a: opened.phones.alice.seenSeq, b: opened.phones.bob.seenSeq });
    assert.equal(NOTIF.migrateNotifications(opened), false);
    assert.equal(JSON.stringify({ seq: opened.sharedSeq, seen: opened.sharedSeen, a: opened.phones.alice.seenSeq, b: opened.phones.bob.seenSeq }), snapBefore);

    IDX.state.memory.mem = opened;
    IDX.rebuildEngine();

    // Alice: zero fake unread flood across area-filtered news, 120 forum, 40+40 hybrid social, weather, and 220-line chat.
    assert.equal(IDX.unreadFor('alice'), 0);
    // Bob: 1 unread note + 3 unread chat lines (shared news already read by Alice).
    const bobDet = IDX.unreadFor('bob', { detail: true });
    assert.equal(bobDet.personal, 4);
    assert.equal(bobDet.shared, 0);
    // Carol (never opened): baselined to 0 unread.
    assert.equal(IDX.unreadFor('carol'), 0);
    // Under sharedRead: false, Bob retains his 1 legacy unread news item.
    IDX.S().notifications.sharedRead = false;
    assert.equal(IDX.unreadFor('bob'), 5);
    assert.equal(IDX.unreadFor('alice'), 0);
    IDX.S().notifications.sharedRead = true;

    // New message 221 increments Alice to 1 and Bob to 4+1=5.
    addBlock(opened, 'u:new', 'alice', ['[bob] 09:30** line 221'], { order: 2, ckey: 'D:alice+bob', header: 'WITH=bob' });
    assert.equal(IDX.unreadFor('alice'), 1);
    assert.equal(IDX.unreadFor('bob'), 5);

    // shareFeeds moving legacy private news into publicFeeds preserves read state.
    const oldPriv = MEM.emptyMemory('chat-sf');
    oldPriv.cast.a = { id: 'a', name: 'A', hasPhone: true };
    oldPriv.phones.a = { apps: [], feeds: { news: [{ title: 'Old 1' }, { title: 'Old 2' }] }, appState: {}, seen: { news: 2 } };
    delete oldPriv.notifV;
    NOTIF.migrateNotifications(oldPriv);
    const M2 = new MEM.PhoneMemory();
    M2.mem = oldPriv;
    assert.equal(M2.shareFeeds(['news']), true);
    assert.equal(oldPriv.sharedSeq.news, 2);
    assert.equal(oldPriv.sharedSeen.news, 2);
    assert.equal(oldPriv.phones.a.feeds.news, undefined);
    assert.equal(oldPriv.phones.a.feedSeq.news, undefined);
});

test('3. shared read-state (News/Forum/Weather), monotonic weather version & area filtering', () => {
    const s = resetSt();
    assert.deepEqual(IDX.api.DEFAULTS.notifications, {
        sharedRead: true,
        sharedApps: { news: true, forum: true, weather: true, social: false, calendar: false, jobs: false },
    });
    const m = makeChat(['alice', 'bob', 'carol']);
    m.cast.carol.area = 'Tokyo';
    m.clock = { day: 1, date: '2026-03-14', time: '09:00' };
    IDX.unreadSummary(); // baseline

    // News & Forum shared across all characters, with area filter for Carol.
    IDX.state.memory.addPublic('news', [
        { title: 'Global summit', area: 'global' },
        { title: 'Paris metro', area: 'Paris' },
    ]);
    IDX.state.memory.addPublic('forum', [{ community: 'gen', title: 'Hello world' }]);
    assert.equal(IDX.unreadFor('alice'), 3);
    assert.equal(IDX.unreadFor('bob'), 3);
    assert.equal(IDX.unreadFor('carol'), 2); // Paris excluded for Carol

    // Reading News on Alice clears News for everyone, leaving Forum unread.
    IDX.markAppSeen('alice', 'news');
    assert.equal(IDX.unreadFor('alice'), 1);
    assert.equal(IDX.unreadFor('bob'), 1);
    assert.equal(IDX.unreadFor('carol'), 1);
    IDX.markAppSeen('bob', 'forum');
    assert.equal(IDX.unreadSummary().total, 0);

    // Weather: first runWeather bumps to 1; unchanged re-run does NOT bump.
    assert.equal(IDX.runWeather(true), true);
    assert.equal(m.sharedSeq.weather, 1);
    assert.equal(IDX.unreadFor('alice'), 1);
    assert.equal(IDX.unreadFor('bob'), 1);
    assert.equal(IDX.runWeather(true), true);
    assert.equal(m.sharedSeq.weather, 1);

    // Checking Weather on Carol clears it on Alice, Bob, and Carol.
    IDX.markAppSeen('carol', 'weather');
    assert.equal(IDX.unreadFor('alice'), 0);
    assert.equal(IDX.unreadFor('bob'), 0);
    assert.equal(IDX.unreadFor('carol'), 0);

    // Unchanged runWeather stays read.
    IDX.runWeather(true);
    assert.equal(m.sharedSeq.weather, 1);
    assert.equal(IDX.unreadSummary().sharedTotal, 0);

    // Advancing story day bumps monotonically; weather unread badge stays 1 (versioned forecast).
    m.clock.date = '2026-03-15';
    IDX.runWeather(true);
    assert.equal(m.sharedSeq.weather, 2);
    m.clock.date = '2026-03-16';
    IDX.runWeather(true);
    assert.equal(m.sharedSeq.weather, 3);
    assert.equal(IDX.unreadFor('alice', { detail: true }).apps.weather.unread, 1);
    IDX.markAppSeen(null, 'weather', { sharedOnly: true });
    assert.equal(m.sharedSeen.weather, 3);
    assert.equal(IDX.unreadSummary().sharedTotal, 0);

    // Author-pinning a day in m.weather.days bumps on next check without false re-bump.
    m.weather.days['2026-03-18'] = { cond: 'storm', hi: 52, lo: 40, src: 'user' };
    assert.equal(IDX.unreadSummary().sharedByApp.weather, 1);
    assert.equal(m.sharedSeq.weather, 4);
    assert.equal(IDX.unreadSummary().sharedByApp.weather, 1);
    assert.equal(m.sharedSeq.weather, 4);

    // Disabling weather hides the weather unread badge.
    s.weather.enabled = false;
    assert.equal(IDX.unreadSummary().sharedTotal, 0);
    assert.equal(IDX.unreadFor('alice'), 0);
});

test('4. opt-in social/calendar/jobs shared vs private ph.feeds isolation & sharedRead: false', () => {
    const s = resetSt();
    s.feeds.schedule.calendar.mode = 'day';
    const m = makeChat(['alice', 'bob']);
    const M = IDX.state.memory;
    IDX.unreadSummary();

    // Default: social, calendar, jobs are NOT shared-read.
    M.addPublic('social', [{ by: 'carol', text: 'Public post 1' }]);
    M.addPublic('jobs', [{ title: 'Courier wanted' }]);
    M.addPublic('calendar', [{ date: '2026-04-01', title: 'Festival' }]);
    assert.equal(IDX.unreadFor('alice', { personalOnly: true }), 3);
    assert.equal(IDX.unreadFor('bob', { personalOnly: true }), 3);
    IDX.markAppSeen('bob', 'social');
    assert.equal(IDX.unreadFor('bob'), 2);
    assert.equal(IDX.unreadFor('alice'), 3);
    assert.equal(m.sharedSeen.social, 0); // untouched while not opted in

    // Opt in social, calendar, jobs.
    s.notifications.sharedApps.social = true;
    s.notifications.sharedApps.calendar = true;
    s.notifications.sharedApps.jobs = true;
    // Add private items on Alice's hybrid social & jobs feeds.
    M.addFeed('alice', 'social', [{ by: 'alice', text: 'Private draft/mention' }]);
    M.addFeed('alice', 'jobs', [{ title: 'Direct offer for Alice' }]);
    const aBefore = IDX.unreadFor('alice', { detail: true });
    assert.equal(aBefore.apps.social.personal, 1);
    assert.equal(aBefore.apps.social.shared, 1);
    assert.equal(aBefore.apps.social.unread, 2);
    assert.equal(aBefore.apps.jobs.personal, 1);
    assert.equal(aBefore.apps.jobs.shared, 1);

    // Bob opens social, jobs, calendar -> clears shared public items, NEVER Alice's private items.
    IDX.markAppSeen('bob', 'social');
    IDX.markAppSeen('bob', 'jobs');
    IDX.markAppSeen('bob', 'calendar');
    assert.equal(IDX.unreadFor('bob'), 0);
    const aAfter = IDX.unreadFor('alice', { detail: true });
    assert.equal(aAfter.shared, 0);
    assert.equal(aAfter.personal, 2);
    assert.equal(aAfter.apps.social.unread, 1);
    assert.equal(aAfter.apps.jobs.unread, 1);

    // sharedOnly mark on social also leaves Alice's private item unread.
    M.addPublic('social', [{ by: 'carol', text: 'Public post 2' }]);
    IDX.markAppSeen('alice', 'social', { sharedOnly: true });
    assert.equal(IDX.unreadFor('alice', { detail: true }).apps.social.personal, 1);
    assert.equal(IDX.unreadFor('alice', { detail: true }).apps.social.shared, 0);

    // sharedRead: false reverts News/Forum/Weather to per-character tracking.
    IDX.markAllRead(null);
    s.notifications.sharedRead = false;
    M.addPublic('news', [{ title: 'Local scoop' }]);
    M.addPublic('forum', [{ title: 'Board post' }]);
    m.clock = { day: 1, date: '2026-03-14' };
    IDX.runWeather(true);
    const prevSharedSeenNews = m.sharedSeen.news;
    assert.equal(IDX.unreadFor('alice', { personalOnly: true }), 3);
    assert.equal(IDX.unreadFor('bob', { personalOnly: true }), 3);
    assert.equal(IDX.unreadSummary().sharedTotal, 0);
    IDX.markAppSeen('alice', 'news');
    IDX.markAppSeen('alice', 'forum');
    IDX.markAppSeen('alice', 'weather');
    assert.equal(IDX.unreadFor('alice'), 0);
    assert.equal(IDX.unreadFor('bob'), 3);
    assert.equal(m.sharedSeen.news, prevSharedSeenNews);
});

test('5. fireEvent, undoEvent, undoLast, deleteChat/restoreChats, and undoActivity counters', async () => {
    const s = resetSt();
    s.ai.source = 'main';
    const m = makeChat(['alice', 'bob']);
    const M = IDX.state.memory;
    IDX.unreadSummary();

    // Fill news to 60 and mark read.
    M.addPublic('news', Array.from({ length: 60 }, (_, i) => ({ title: `Base ${i}` })));
    IDX.markAllRead(null);

    // fireEvent pushes 2 public news items + 1 DM script.
    stCtx.generateRaw = async () => JSON.stringify({
        summary: 'Bridge closed',
        knowers: ['public'],
        public: [{ app: 'alert', items: [{ title: 'Ev 1' }, { title: 'Ev 2' }] }],
        phones: ['[[PHONE:ALICE:WITH=bob]]\n[bob] 11:00** did you see?'],
    });
    const ev = { id: 'ev1', name: 'Bridge', prompt: 'Bridge closes', reach: 'public', outputs: ['news', 'dm'], enabled: true, state: {} };
    const fired = await IDX.fireEvent(ev, { manual: true, quiet: true });
    assert.equal(fired, true);
    assert.equal(m.publicFeeds.news.length, 60);
    assert.equal(m.sharedSeq.news, 62);
    assert.equal(IDX.unreadSummary().sharedByApp.news, 2);
    const logId = m.eventLog[m.eventLog.length - 1].id;

    // Alice reads the 2 event news items and the event DM, then a 3rd news item arrives.
    IDX.markAppSeen('alice', 'news');
    IDX.markAppSeen('alice', 'c:D:alice+bob');
    assert.equal(m.phones.alice.seenSeq['c:D:alice+bob'], 1);
    M.addPublic('news', [{ title: 'After event' }]);
    assert.equal(m.sharedSeq.news, 63);
    assert.equal(m.sharedSeen.news, 62);

    // undoEvent removes Ev 1 & Ev 2 (seqs 61, 62) and the DM; 'After event' remains 1 unread!
    IDX.undoEvent(logId);
    assert.equal(m.sharedSeq.news, 61);
    assert.equal(m.sharedSeen.news, 60);
    assert.equal(IDX.unreadSummary().sharedByApp.news, 1);
    assert.equal(m.phones.alice.seenSeq['c:D:alice+bob'], undefined);

    // A new DM after undoEvent is NOT swallowed.
    addBlock(m, 'u:dm1', 'alice', ['[bob] 11:10** hey 1', '[bob] 11:11** hey 2'], { order: 10, ckey: 'D:alice+bob', header: 'WITH=bob' });
    assert.equal(IDX.unreadFor('alice', { personalOnly: true }), 2);
    IDX.markAppSeen('alice', 'c:D:alice+bob');
    m.phones.alice.lastScreen = { screen: 'chat', ckey: 'D:alice+bob' };
    IDX.state.popScreens.alice = { screen: 'chat', app: 'chats', ckey: 'D:alice+bob' };

    // deleteChat clears watermark & lastScreen.ckey; new message after cutoff shows 1 unread.
    IDX.deleteChat('alice', 'D:alice+bob', false);
    assert.equal(m.phones.alice.seenSeq['c:D:alice+bob'], undefined);
    assert.equal(m.phones.alice.lastScreen.screen, 'chats');
    assert.equal(IDX.state.popScreens.alice.ckey, '');
    assert.equal(IDX.unreadFor('alice', { personalOnly: true }), 0);
    addBlock(m, 'u:dm2', 'alice', ['[bob] 11:20** fresh start'], { order: 20, ckey: 'D:alice+bob', header: 'WITH=bob' });
    assert.equal(IDX.unreadFor('alice', { personalOnly: true }), 1);

    // restoreChats baselines restored chat without flooding old messages.
    IDX.restoreChats('alice');
    assert.equal(IDX.unreadFor('alice', { personalOnly: true }), 0);

    // undoActivity reconciles camera feedSeq.
    M.addFeed('alice', 'camera', [{ img: 'snap-1', by: 'alice' }]);
    assert.equal(m.phones.alice.feedSeq.camera, 1);
    m.activityLog = [{ id: 'ac1', roll: { owner: 'alice', img: 'snap-1' } }];
    await IDX.undoActivity('ac1');
    assert.equal(m.phones.alice.feedSeq.camera, 0);
    assert.equal(IDX.unreadFor('alice', { detail: true }).apps.camera.unread, 0);

    // undoLast restores sharedSeq/sharedSeen/notifV (from UNDO_FIELDS).
    IDX.state.undo = [{
        label: 'notif-snap',
        at: 1,
        chatId: m.chatId,
        data: {
            cast: JSON.parse(JSON.stringify(m.cast)),
            blocks: {}, phones: {}, publicFeeds: { news: [{ title: 'Only 1' }] },
            sharedSeq: { news: 10 }, sharedSeen: { news: 9 }, notifV: 1,
            queue: [], groups: [], quests: [], events: [], rules: [],
        },
    }];
    IDX.state.popScreens.alice = { screen: 'news', app: 'news', ckey: '' };
    assert.equal(IDX.undoLast(), true);
    assert.equal(m.sharedSeq.news, 10);
    assert.equal(m.sharedSeen.news, 9);
    assert.equal(m.notifV, 1);
    assert.deepEqual(Object.keys(IDX.state.popScreens), []);
});

test('6. marking read never mutates knows, minds, queue, or AI prompts', () => {
    resetSt();
    const m = makeChat(['alice', 'bob']);
    m.cast.alice.knows = { bob: [{ text: 'likes tea' }] };
    m.cast.bob.knows = {};
    m.minds = { alice: { facts: [{ text: 'f1', at: 1 }] }, bob: { facts: [] } };
    m.queue = [{ id: 'q1', kind: 'text', text: 'existing', status: 'new', checked: true, chars: ['alice'] }];
    IDX.unreadSummary();
    IDX.state.memory.addPublic('news', [{ title: 'Secret-free headline' }]);
    IDX.state.memory.addFeed('bob', 'notes', [{ title: 'Private note' }]);
    IDX.updateInjection();

    const beforeKnows = JSON.stringify({ a: m.cast.alice.knows, b: m.cast.bob.knows });
    const beforeMinds = JSON.stringify(m.minds);
    const beforeQueue = JSON.stringify(m.queue);
    const beforePrompts = JSON.stringify([...prompts.entries()]);
    const beforeInj = IDX.state.injectionText;

    IDX.markAppSeen('alice', 'news');
    IDX.markAllRead('bob');
    IDX.markAllRead(null);
    IDX.updateInjection();

    assert.equal(JSON.stringify({ a: m.cast.alice.knows, b: m.cast.bob.knows }), beforeKnows);
    assert.equal(JSON.stringify(m.minds), beforeMinds);
    assert.equal(JSON.stringify(m.queue), beforeQueue);
    assert.equal(JSON.stringify([...prompts.entries()]), beforePrompts);
    assert.equal(IDX.state.injectionText, beforeInj);
});

test('7. rekeyChar, mergeChar, deleteChar, and resetChar maintain counters & lastScreen', async () => {
    resetSt();
    const m = makeChat(['alice', 'bob', 'carol']);
    const M = IDX.state.memory;
    IDX.unreadSummary();

    M.addPublic('news', [{ title: 'N1' }, { title: 'N2' }]);
    IDX.markAppSeen('alice', 'news');
    M.addFeed('alice', 'notes', [{ title: 'A1' }, { title: 'A2' }, { title: 'A3' }]);
    IDX.markAppSeen('alice', 'notes');
    M.addFeed('alice', 'notes', [{ title: 'A4' }]); // 1 unread
    M.addFeed('bob', 'notes', [{ title: 'B1' }, { title: 'B2' }]);
    IDX.markAppSeen('bob', 'notes');
    M.addFeed('bob', 'notes', [{ title: 'B3' }, { title: 'B4' }]); // 2 unread

    addBlock(m, 'u:ac', 'alice', ['[carol] 10:00** hi a', '[alice] 10:01** yo'], { order: 1, ckey: 'D:alice+carol', header: 'WITH=carol' });
    addBlock(m, 'u:bc', 'bob', ['[carol] 10:02** hi b'], { order: 2, ckey: 'D:bob+carol', header: 'WITH=carol' });
    IDX.markAppSeen('alice', 'c:D:alice+carol');
    IDX.markAppSeen('bob', 'c:D:bob+carol');
    m.phones.alice.lastScreen = { screen: 'chat', ckey: 'D:alice+carol' };
    IDX.state.popScreens.alice = { screen: 'chat', app: 'chats', ckey: 'D:alice+carol' };

    // Rename alice -> alicia.
    const renamed = await IDX.renameCharacterId('alice', 'alicia');
    assert.equal(renamed, 'alicia');
    assert.equal(m.phones.alice, undefined);
    assert.equal(m.phones.alicia.feedSeq.notes, 4);
    assert.equal(m.phones.alicia.seenSeq['f:notes'], 3);
    assert.equal(m.phones.alicia.seenSeq['c:D:alicia+carol'], 2);
    assert.equal(m.phones.alicia.lastScreen.ckey, 'D:alicia+carol');
    assert.equal(IDX.state.popScreens.alice, undefined);
    assert.equal(IDX.state.popScreens.alicia.ckey, 'D:alicia+carol');

    // Merge bob into alicia: notes 4+4=8, seen 3+2=5 (3 unread); colliding DMs with carol sum 2+1=3 (0 unread).
    assert.equal(await IDX.mergeCharacters('alicia', 'bob'), true);
    assert.equal(m.phones.bob, undefined);
    assert.equal(m.phones.alicia.feedSeq.notes, 8);
    assert.equal(m.phones.alicia.seenSeq['f:notes'], 5);
    assert.equal(m.phones.alicia.seenSeq['c:D:alicia+carol'], 3);
    assert.equal(IDX.unreadFor('alicia', { detail: true }).apps.notes.unread, 3);
    assert.equal(IDX.unreadFor('alicia', { detail: true }).chatTotal, 0);

    // Delete carol: removes carol phone/popScreen, clears DM lastScreen.ckey on alicia, keeps sharedSeq/sharedSeen.
    IDX.state.popScreens.carol = { screen: 'forum', app: 'forum', ckey: '' };
    M.deleteChar('carol', false);
    assert.equal(m.phones.carol, undefined);
    assert.equal(IDX.state.popScreens.carol, undefined);
    assert.equal(m.phones.alicia.lastScreen.ckey, '');
    assert.equal(m.phones.alicia.lastScreen.screen, 'chats');
    assert.equal(IDX.state.popScreens.alicia.ckey, '');
    assert.equal(m.sharedSeq.news, 2);
    assert.equal(m.sharedSeen.news, 2);

    // resetChar history clears c:* watermarks.
    m.phones.alicia.lastScreen = { screen: 'chat', ckey: 'D:alicia+x' };
    M.resetChar('alicia', 'history');
    assert.equal(Object.keys(m.phones.alicia.seenSeq).some(k => k.startsWith('c:')), false);
    assert.equal(m.phones.alicia.lastScreen.screen, 'chats');
});

test('8. markAllRead scopes and unreadSummary deduplication', () => {
    resetSt();
    const m = makeChat(['alice', 'bob', 'shared']);
    const M = IDX.state.memory;
    IDX.unreadSummary();

    M.addPublic('news', [{ title: 'N1' }, { title: 'N2' }]);
    M.addFeed('alice', 'notes', [{ title: 'A1' }]);
    M.addFeed('bob', 'notes', [{ title: 'B1' }, { title: 'B2' }]);
    M.addFeed('shared', 'notes', [{ title: 'S1' }]);

    const sum = IDX.unreadSummary();
    assert.equal(sum.personalTotal, 4);
    assert.equal(sum.sharedTotal, 2);
    assert.equal(sum.total, 6); // shared counted once, not 3x2

    // 'shared' matches cast member when a character is literally named 'shared'.
    IDX.markAllRead('shared');
    assert.equal(IDX.unreadFor('shared', { personalOnly: true }), 0);
    assert.equal(IDX.unreadSummary().sharedTotal, 2);

    // One phone (personal only, leaves shared & bob intact).
    IDX.markAllRead('alice');
    assert.equal(IDX.unreadFor('alice', { personalOnly: true }), 0);
    assert.equal(IDX.unreadFor('bob', { personalOnly: true }), 2);
    assert.equal(IDX.unreadSummary().sharedTotal, 2);

    // Shared-only via { sharedOnly: true } and '__shared__'.
    IDX.markAllRead({ sharedOnly: true });
    assert.equal(IDX.unreadSummary().sharedTotal, 0);
    assert.equal(IDX.unreadFor('bob', { personalOnly: true }), 2);

    M.addPublic('forum', [{ title: 'F1' }]);
    IDX.markAllRead('__shared__');
    assert.equal(IDX.unreadSummary().sharedTotal, 0);

    // When no cast member is named 'shared', markAllRead('shared') clears shared-only.
    delete m.cast.shared;
    M.addPublic('forum', [{ title: 'F2' }]);
    IDX.markAllRead('shared');
    assert.equal(IDX.unreadSummary().sharedTotal, 0);
    assert.equal(IDX.unreadFor('bob', { personalOnly: true }), 2);

    // One phone with includeShared: true.
    M.addPublic('news', [{ title: 'N3' }]);
    M.addFeed('alice', 'notes', [{ title: 'A2' }]);
    IDX.markAllRead('alice', { includeShared: true });
    assert.equal(IDX.unreadFor('alice'), 0);
    assert.equal(IDX.unreadSummary().sharedTotal, 0);
    assert.equal(IDX.unreadFor('bob', { personalOnly: true }), 2);

    // All phones + shared via null.
    M.addPublic('news', [{ title: 'N4' }]);
    IDX.markAllRead(null);
    assert.equal(IDX.unreadSummary().total, 0);
});

test('9. switcherModel grouping, search, 9+ pill, XSS safety & interactive pop-out keyboard nav', () => {
    resetSt();
    const ids = ['alice', 'bob', 'carol', 'dana', 'eli', 'fay'];
    const m = makeChat(ids);
    m.cast.bob.name = '<img src=x onerror=alert(1)> Bob';
    m.cast.bob.avatar = 'javascript:alert(1)';
    m.cast.carol.avatar = 'data:image/svg+xml,<svg onload=alert(1)>';
    m.cast.dana.avatar = 'data:image/png;base64,AAAA';
    m.cast.eli.secret = { names: ['ShadowKing'], revealed: false };
    m.scene.pins = ['alice', 'carol', 'dana'];
    IDX.rebuildEngine();
    IDX.unreadSummary();

    const M = IDX.state.memory;
    M.addFeed('bob', 'notes', Array.from({ length: 7 }, (_, i) => ({ title: `b${i}` })));
    M.addFeed('carol', 'notes', Array.from({ length: 5 }, (_, i) => ({ title: `c${i}` })));
    M.addFeed('alice', 'notes', [{ title: 'a0' }]); // active phone's own unread excluded from otherUnread
    M.addPublic('news', [{ title: 'Shared headline' }]);

    const mdl = IDX.switcherModel({ activePov: 'alice' });
    assert.equal(mdl.searchable, true); // 6 >= 6
    assert.equal(mdl.otherUnread, 12); // 7 + 5 (not alice's 1, not shared news)
    assert.equal(mdl.otherBadge, '9+');
    assert.equal(mdl.sharedTotal, 1);
    assert.deepEqual(mdl.groups.map(g => g.key), ['unread', 'scene', 'all']);
    // Zero duplicates across groups; carol is in unread (not also in scene).
    const flat = mdl.groups.flatMap(g => g.items.map(x => x.id));
    assert.equal(flat.length, 6);
    assert.equal(new Set(flat).size, 6);
    assert.deepEqual(mdl.groups[0].items.map(x => x.id), ['bob', 'carol', 'alice']);
    assert.deepEqual(mdl.groups[1].items.map(x => x.id), ['dana']);
    assert.deepEqual(mdl.groups[2].items.map(x => x.id), ['eli', 'fay']);

    // Search filters by name/handle/id and NEVER matches unrevealed secret names.
    assert.equal(IDX.switcherModel({ activePov: 'alice', query: 'ShadowKing' }).matchedCount, 0);
    assert.deepEqual(IDX.switcherModel({ activePov: 'alice', query: 'fay' }).groups.flatMap(g => g.items.map(x => x.id)), ['fay']);
    assert.equal(NOTIF.buildSwitcherModel({ ids: ['a', 'b', 'c', 'd', 'e'], activePov: 'a' }).searchable, false);
    assert.equal(NOTIF.formatBadge(3), '3');
    assert.equal(NOTIF.formatBadge(9), '9');
    assert.equal(NOTIF.formatBadge(10), '9+');
    assert.equal(NOTIF.safeAvatarUrl('javascript:alert(1)'), '');
    assert.equal(NOTIF.safeAvatarUrl('//evil.example/a.png'), '');
    assert.equal(NOTIF.safeAvatarUrl('data:image/svg+xml;base64,PHN2Zz4='), '');
    assert.equal(NOTIF.safeAvatarUrl('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');

    // XSS escaping & zero inline event handlers in rendered HTML.
    const btnHtml = NOTIF.renderSwitcherButtonHtml(IDX.switcherModel({ activePov: 'bob' }));
    const panelHtml = NOTIF.renderSwitcherPanelHtml(mdl);
    assert.ok(!btnHtml.includes('<img src=x'));
    assert.ok(!panelHtml.includes('<img src=x'));
    assert.ok(!panelHtml.includes('javascript:'));
    assert.ok(!panelHtml.includes('image/svg'));
    assert.ok(btnHtml.includes('&lt;img src=x onerror=alert(1)&gt; Bob'));
    assert.ok(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(btnHtml));
    assert.ok(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(panelHtml));

    // Interactive buildPopout with mini DOM.
    const mini = createMiniDom(docObj);
    const bodyRoot = mini.makeNode('body');
    docObj.createElement = tag => mini.makeNode(tag);
    docObj.body.appendChild = ch => { bodyRoot.appendChild(ch); return ch; };
    docObj.getElementById = id => bodyRoot.querySelector('#' + id) || elements.get('#' + id) || null;
    docObj.querySelector = sel => bodyRoot.querySelector(sel) || elements.get(sel) || null;

    IDX.openPopout({ pov: 'alice', screen: 'apps' });
    const host = docObj.getElementById('phx-popout');
    assert.ok(host);
    assert.equal(host.querySelector('.phx-pov'), null);
    assert.equal(host.querySelector('.phx-pop-unread'), null);
    assert.equal(host.querySelector('.phx-pop-title'), null);

    const swBtn = host.querySelector('[data-sw-toggle]');
    const swPop = host.querySelector('.phx-sw-pop');
    assert.equal(swBtn.getAttribute('aria-haspopup'), 'listbox');
    assert.equal(swBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(swPop.hidden, true);
    assert.equal(swBtn.querySelector('.phx-sw-pill').textContent, '9+');

    // Open via ArrowDown -> focuses first row.
    swBtn.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
    assert.equal(swPop.hidden, false);
    assert.equal(swBtn.getAttribute('aria-expanded'), 'true');
    const rows = swPop.querySelectorAll('[data-sw-pov]');
    assert.equal(docObj.activeElement, rows[0]);

    // ArrowDown, End, Home, ArrowUp (into search input).
    rows[0].dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
    assert.equal(docObj.activeElement, rows[1]);
    rows[1].dispatchEvent({ type: 'keydown', key: 'End' });
    assert.equal(docObj.activeElement, rows[rows.length - 1]);
    rows[rows.length - 1].dispatchEvent({ type: 'keydown', key: 'Home' });
    assert.equal(docObj.activeElement, rows[0]);
    rows[0].dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
    const q = swPop.querySelector('.phx-sw-q');
    assert.equal(docObj.activeElement, q);

    // Search keeps input focused and Enter picks first matching row.
    q.value = 'dana';
    q.dispatchEvent({ type: 'input' });
    assert.equal(docObj.activeElement, q);
    assert.equal(swPop.querySelectorAll('[data-sw-pov]').length, 1);
    q.dispatchEvent({ type: 'keydown', key: 'Enter' });
    assert.equal(IDX.state.pop.pov, 'dana');
    assert.equal(swPop.hidden, true);

    // Escape closes and returns focus to button.
    swBtn.dispatchEvent({ type: 'click' });
    assert.equal(swPop.hidden, false);
    swPop.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(swPop.hidden, true);
    assert.equal(docObj.activeElement, swBtn);

    // Click-outside closes; iframe blur closes.
    swBtn.dispatchEvent({ type: 'click' });
    dispatchDoc('pointerdown', { target: mini.makeNode('div') });
    assert.equal(swPop.hidden, true);

    swBtn.dispatchEvent({ type: 'click' });
    docObj.activeElement = host.querySelector('iframe.phx-pop-frame');
    windowObj.dispatch('blur', {});
    assert.equal(swPop.hidden, true);

    // Broken avatar image error listener hides the <img> cleanly.
    const avaImg = swBtn.querySelector('.phx-sw-ava img');
    assert.ok(avaImg);
    avaImg.dispatchEvent({ type: 'error', bubbles: false });
    assert.equal(avaImg.hidden, true);

    // Shared update click-to-mark-read and Mark all read button.
    swBtn.dispatchEvent({ type: 'click' });
    const seenNews = swPop.querySelector('[data-sw-seen="news"]');
    assert.ok(seenNews);
    seenNews.dispatchEvent({ type: 'click' });
    assert.equal(IDX.unreadSummary().sharedTotal, 0);
    const markAllBtn = swPop.querySelector('[data-sw-mark="all"]');
    assert.equal(markAllBtn.disabled, false);
    markAllBtn.dispatchEvent({ type: 'click' });
    assert.equal(IDX.unreadSummary().total, 0);
    assert.equal(swPop.querySelector('[data-sw-mark="all"]').disabled, true);
});

test('10. engine.js shared/personal badges & phone-runtime.js dynamic folder badges + fallback', () => {
    resetSt();
    const eng = ENG.createEngine({
        characters: [{ id: 'alice', name: 'Alice' }, { id: 'bob', name: 'Bob' }],
        apps: [
            { id: 'chats', icon: '💬', label: 'Messages', color: '#34c759', type: 'chats' },
            { id: 'news', icon: '📰', label: 'News', color: '#ff6b6b', type: 'news' },
            { id: 'weather', icon: '🌤️', label: 'Weather', color: '#0ea5e9', type: 'weather' },
            { id: 'social', icon: '📸', label: 'Social', color: '#e1306c', type: 'social' },
        ],
    }, { settings: { flavorChats: 0 } });
    const th = eng.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** ping', '', { allowEmpty: true });
    const html = eng.renderPhone(th, {
        interactive: true,
        startScreen: 'news-99', // stale detail screen -> should fall back to 'news'
        extraFeeds: { news: [{ title: 'Story 1', body: 'Body' }] },
        badges: {
            news: { unread: 2, personal: 0, shared: 2, total: 62 },
            weather: { unread: 1, personal: 0, shared: 1, total: 3 },
            social: { unread: 3, personal: 1, shared: 2, total: 10 },
            chats: { unread: 1, personal: 1, shared: 0, total: 1 },
        },
        chatUnread: { [th.ckey]: 1 },
        seen: { phone: 0 },
    });
    assert.ok(html.includes('data-screen="news-0" data-app="news"'));
    assert.ok(html.includes('data-seen="weather"'));
    assert.ok(html.includes('qt-badge is-shared'));
    // Current chat shows unread badge when starting away from 'chat'.
    assert.ok(html.includes('<span class="qt-unread">1</span>'));

    // Execute iframeMain inside a sandboxed VM with our mini DOM.
    const mini = createMiniDom();
    const root = mini.makeNode('body');
    root.innerHTML = html;
    const posted = [];
    const winLs = new Map();
    const parentObj = { postMessage: msg => posted.push(msg) };
    const fakeDoc = {
        body: root,
        querySelector: sel => root.querySelector(sel),
        querySelectorAll: sel => root.querySelectorAll(sel),
        createElement: tag => mini.makeNode(tag),
        addEventListener: (t, fn, opts) => root.addEventListener(t, fn, opts),
        elementFromPoint: () => null,
    };
    const fakeWin = {
        __PHX__: { id: 'popout', ready: 'phx_iframe_ready' },
        addEventListener: (t, fn) => { if (!winLs.has(t)) winLs.set(t, []); winLs.get(t).push(fn); },
    };
    const ctxObj = {
        window: fakeWin,
        document: fakeDoc,
        parent: parentObj,
        setTimeout: () => 0,
        clearTimeout: () => {},
        setInterval: () => 0,
        clearInterval: () => {},
        requestAnimationFrame: () => {},
        Event: class { constructor(type) { this.type = type; } },
        Map, Set, URL, Math, JSON, Object, Array, String, Number, isFinite, parseInt, encodeURIComponent, Promise,
    };
    vm.runInNewContext(`(${RT.iframeMain.toString()})()`, ctxObj);

    // Stale 'news-99' fell back to 'news', reported screen + seen, and updated World folder badge (2+1 -> 1).
    assert.ok(posted.some(p => p.phx === 'screen' && p.screen === 'news' && p.app === 'news'));
    assert.ok(posted.some(p => p.phx === 'seen' && p.key === 'news'));
    const worldFolder = root.querySelectorAll('.qt-grid .qt-folder').find(f => f.querySelector('.qt-app-lb')?.textContent === 'World');
    assert.ok(worldFolder);
    assert.equal(worldFolder.dataset.badge, '1');
    assert.equal(worldFolder.querySelector('.qt-badge').textContent, '1');
    assert.equal(worldFolder.querySelector('.qt-badge').classList.contains('is-shared'), true);

    // Parent phxBadges message clears weather and updates folder badge to 0 without reload.
    for (const fn of winLs.get('message') || []) {
        fn({
            source: parentObj,
            data: { phxBadges: { apps: { weather: { unread: 0, personal: 0, shared: 0 }, chats: { unread: 0, personal: 0, shared: 0 } }, chats: { [th.ckey]: 0 } } },
        });
    }
    assert.equal(worldFolder.dataset.badge, '0');
    assert.equal(worldFolder.querySelector('.qt-badge'), null);
    assert.equal(root.querySelector('.qt-li .qt-unread'), null);
    assert.ok(root.querySelector('.qt-li .qt-dot'));
});

test('11. postMessage validation, active-screen memory, rulesEnv().app & onChatChanged reset', async () => {
    resetSt();
    const m = makeChat(['alice', 'bob']);
    addBlock(m, 'u:1', 'alice', ['[bob] 10:00** hi'], { order: 1, ckey: 'D:alice+bob', header: 'WITH=bob' });
    IDX.unreadSummary();
    IDX.state.memory.addPublic('news', [{ title: 'N1' }]);
    IDX.state.pop.pov = 'alice';

    const popWin = {};
    elements.set('#phx-popout iframe.phx-pop-frame', { contentWindow: popWin });

    // Wrong source, wrong origin, missing/empty/stale owner, and prototype keys rejected.
    windowObj.dispatch('message', { source: {}, origin: 'http://127.0.0.1:8000', data: { phx: 'seen', frameId: 'popout', owner: 'ALICE', key: 'news' } });
    windowObj.dispatch('message', { source: popWin, origin: 'https://evil.example', data: { phx: 'seen', frameId: 'popout', owner: 'ALICE', key: 'news' } });
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'seen', frameId: 'popout', key: 'news' } });
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'seen', frameId: 'popout', owner: '', key: 'news' } });
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'seen', frameId: 'popout', owner: 'BOB', key: 'news' } });
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'seen', frameId: 'popout', owner: '__proto__', key: 'news' } });
    for (const bad of ['__proto__', 'constructor', 'prototype']) {
        windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'seen', frameId: 'popout', owner: 'ALICE', key: bad } });
        windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'screen', frameId: 'popout', owner: 'ALICE', screen: bad } });
    }
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'screen', frameId: 'popout', screen: 'forum' } });
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'screen', frameId: 'popout', owner: '', screen: 'forum' } });
    assert.equal(IDX.activeScreen('alice'), null);
    assert.equal(Object.prototype.hasOwnProperty.call(m.phones.alice.seenSeq, 'f:proto'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(m.phones.alice.seenSeq, 'p:proto'), false);
    assert.equal(IDX.unreadFor('alice'), 1);

    // Virtual POV (V_*) accepts seen/screen with its engine key and rejects mismatched owner.
    IDX.state.pop.pov = 'stranger';
    const vKey = IDX.api.E().charById('stranger').key;
    assert.ok(vKey.startsWith('V_'));
    IDX.unreadFor('stranger');
    IDX.state.memory.addFeed('stranger', 'notes', [{ title: 'V1' }]);
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'screen', frameId: 'popout', owner: vKey, screen: 'notes' } });
    assert.equal(IDX.activeScreen('stranger').screen, 'notes');
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'seen', frameId: 'popout', owner: vKey, key: 'notes' } });
    assert.equal(IDX.unreadFor('stranger', { personalOnly: true }), 0);
    IDX.state.pop.pov = 'alice';

    // Valid seen clears news and ignores spoofed huge n (stays at sharedSeq = 1).
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'seen', frameId: 'popout', owner: 'ALICE', key: 'news', n: 99999 } });
    assert.equal(m.sharedSeen.news, 1);
    assert.equal(IDX.unreadFor('bob'), 0);

    // Screen reporting populates activeScreen and rulesEnv().app (including detail screen -> base app).
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'screen', frameId: 'popout', owner: 'ALICE', screen: 'news-2', ckey: 'D:alice+bob' } });
    assert.equal(IDX.activeScreen('alice').screen, 'news-2');
    assert.equal(IDX.rulesEnv().app, 'news');
    const rule = RULES.newRule({ name: 'On news', when: { app: 'news', chance: 100 } });
    assert.match(IDX.ruleStatus(rule), /conditions hold now/);

    // Invalid screen string ignored; lock screen not persisted over news-2.
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'screen', frameId: 'popout', owner: 'ALICE', screen: '<script>' } });
    assert.equal(IDX.activeScreen('alice').screen, 'news-2');
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'screen', frameId: 'popout', owner: 'ALICE', screen: 'lock' } });
    assert.equal(IDX.activeScreen('alice').screen, 'news-2');
    assert.equal(IDX.rulesEnv().app, '');

    // Switching POV restores each character's screen; explicit openPopout({ screen/key/ckey }) overrides.
    const mini = createMiniDom(docObj);
    const bodyRoot = mini.makeNode('body');
    docObj.createElement = tag => mini.makeNode(tag);
    docObj.body.appendChild = ch => { bodyRoot.appendChild(ch); return ch; };
    docObj.getElementById = id => bodyRoot.querySelector('#' + id) || elements.get('#' + id) || null;
    docObj.querySelector = sel => bodyRoot.querySelector(sel) || elements.get(sel) || null;

    IDX.openPopout({ pov: 'bob', screen: 'forum' });
    assert.equal(IDX.rulesEnv().app, 'forum');
    IDX.openPopout({ pov: 'alice' }); // restores news-2
    assert.ok(docObj.querySelector('iframe.phx-pop-frame').srcdoc.includes('data-start="news-2"'));
    assert.equal(IDX.rulesEnv().app, 'news');
    IDX.openPopout({ pov: 'alice', ckey: 'D:alice+bob' }); // explicit ckey overrides to chat
    assert.ok(docObj.querySelector('iframe.phx-pop-frame').srcdoc.includes('data-start="chat"'));
    IDX.openPopout({ pov: 'bob', screen: 'weather' }); // explicit screen overrides
    assert.equal(IDX.rulesEnv().app, 'weather');
    IDX.openPopout({ key: 'u:1' }); // explicit key overrides to alice's chat
    assert.equal(IDX.state.pop.pov, 'alice');
    assert.ok(docObj.querySelector('iframe.phx-pop-frame').srcdoc.includes('data-start="chat"'));

    // closePopout clears activeScreen for rules while keeping per-character memory.
    IDX.closePopout();
    assert.equal(IDX.rulesEnv().app, '');
    assert.equal(IDX.activeScreen('bob').screen, 'weather');

    // onChatChanged resets state.popScreens and activeScreen.
    if (readyCallbacks.length && !events.has('chat_changed')) {
        const settingsHost = mini.makeNode('div');
        settingsHost.id = 'extensions_settings';
        elements.set('#extensions_settings', settingsHost);
        const prev = stCtx._chatId;
        stCtx._chatId = '';
        await readyCallbacks[0]();
        elements.delete('#extensions_settings');
        stCtx._chatId = prev;
    }
    stCtx._chatId = 'chat-p4a-2';
    IDX.S().popout.open = false;
    await stCtx.eventSource.emit('chat_changed');
    if (IDX.state.askStartTimer) { clearTimeout(IDX.state.askStartTimer); IDX.state.askStartTimer = null; }
    if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
    assert.deepEqual(Object.keys(IDX.state.popScreens), []);
    assert.equal(IDX.state.pop.activeScreen, null);
    assert.equal(IDX.activeScreen('bob'), null);
    assert.equal(IDX.rulesEnv().app, '');
});

test('12. always-on #phx-qbadge launcher, #extensionsMenu wand entry & style.css fixes', () => {
    const s = resetSt();
    const m = makeChat(['alice']);
    const mini = createMiniDom(docObj);
    const root = mini.makeNode('body');
    docObj.createElement = tag => mini.makeNode(tag);
    docObj.body.appendChild = ch => { root.appendChild(ch); return ch; };
    docObj.getElementById = id => root.querySelector('#' + id) || null;
    docObj.querySelector = sel => root.querySelector(sel) || null;

    // Wand entry gracefully no-ops when #extensionsMenu is absent.
    assert.equal(IDX.ensureWandMenu(), null);

    // Mount #extensionsMenu -> idempotent creation of Phone Sim & Phone Sim Studio.
    const menu = mini.makeNode('div'); menu.id = 'extensionsMenu'; root.appendChild(menu);
    const w1 = IDX.ensureWandMenu();
    const w2 = IDX.ensureWandMenu();
    assert.equal(w1, w2);
    assert.equal(menu.children.length, 1);
    const wandPhone = menu.querySelector('#phx-wand-phone');
    const wandStudio = menu.querySelector('#phx-wand-studio');
    assert.ok(wandPhone && wandStudio);
    assert.equal(wandPhone.textContent.trim(), 'Phone Sim');
    assert.equal(wandStudio.textContent.trim(), 'Phone Sim Studio');
    wandPhone.dispatchEvent({ type: 'click' });
    assert.equal(docObj.getElementById('phx-popout').classList.contains('is-open'), true);
    IDX.closePopout();
    const popups = [];
    stCtx.callGenericPopup = async (content, type, input, opts) => { popups.push({ content, type, input, opts }); return true; };
    wandStudio.dispatchEvent({ type: 'click' });
    assert.equal(popups.length, 1);

    // #phx-qbadge stays visible even when story.queue or story.badge is off.
    const sendForm = mini.makeNode('div'); sendForm.id = 'rightSendForm'; root.appendChild(sendForm);
    m.queue = [{ id: 'q1', kind: 'text', text: 'hi', status: 'new', checked: true }];
    IDX.updateBadge();
    let badge = docObj.getElementById('phx-qbadge');
    assert.ok(badge);
    assert.equal(badge.querySelector('.phx-qb-count').textContent, '1');
    assert.equal(badge.classList.contains('has-items'), true);

    s.story.badge = false;
    IDX.updateBadge();
    badge = docObj.getElementById('phx-qbadge');
    assert.ok(badge);
    assert.equal(badge.querySelector('.phx-qb-count'), null);

    s.story.badge = true;
    s.story.queue = false;
    IDX.updateBadge();
    assert.ok(docObj.getElementById('phx-qbadge'));
    assert.equal(docObj.getElementById('phx-qbadge').querySelector('.phx-qb-count'), null);

    // Unread dot and inbox dot.
    m.loreInbox = [{ id: 'l1' }];
    IDX.updateBadge();
    assert.ok(badge.querySelector('.phx-qb-dot.is-inbox'));
    IDX.state.memory.addPublic('news', [{ title: 'Alert' }]);
    IDX.refreshPopout(); // closed pop-out updates badge
    assert.ok(badge.querySelector('.phx-qb-dot.is-unread'));

    // Hidden when showLauncher === false or s.enabled === false (via updateInjection early return).
    s.showLauncher = false;
    IDX.updateBadge();
    assert.equal(docObj.getElementById('phx-qbadge'), null);
    s.showLauncher = true;
    IDX.updateBadge();
    assert.ok(docObj.getElementById('phx-qbadge'));
    s.enabled = false;
    IDX.updateInjection();
    assert.equal(docObj.getElementById('phx-qbadge'), null);

    // No-chat updateBadge keeps launcher visible without count/dot, and removes via host.querySelector fallback.
    s.enabled = true;
    IDX.state.memory.mem = null;
    IDX.updateBadge();
    const noChatBadge = docObj.getElementById('phx-qbadge');
    assert.ok(noChatBadge);
    assert.equal(noChatBadge.querySelector('.phx-qb-count'), null);
    assert.equal(noChatBadge.querySelector('.phx-qb-dot'), null);
    const prevGetById = docObj.getElementById;
    docObj.getElementById = id => (id === 'phx-qbadge' ? null : prevGetById(id));
    s.enabled = false;
    IDX.updateBadge();
    assert.equal(sendForm.querySelector('#phx-qbadge'), null);
    docObj.getElementById = prevGetById;

    // style.css fixes: #phx-popout 5px clip and .phx-pop-head nowrap (scoped to their rules).
    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
    const popRule = (/#phx-popout\{([^}]*)\}/.exec(css) || [])[1] || '';
    const headRule = (/\.phx-pop-head\{([^}]*)\}/.exec(css) || [])[1] || '';
    assert.ok(popRule.includes('width:calc(351px * var(--phx-scale) + 14px)'));
    assert.ok(popRule.includes('box-sizing:border-box'));
    assert.ok(headRule.includes('flex-wrap:nowrap'));
    assert.ok(!css.includes('.phx-pop-unread'));
    assert.ok(!/\.phx-pov\b/.test(css));
});

test('13. src/ui-helpers.js: tip, bindTooltips, advGroup, resetBtn, countChanged, capture/restore, contrastInk', () => {
    const s = resetSt();

    // tip escaping, metadata, zero inline handlers, no raw title=.
    const tHtml = UIH.tip('Controls <script>x</script>', { example: 'e.g. "3"', cost: '~120 tok', id: 'my-tip!' });
    assert.ok(tHtml.includes('data-tip-text='));
    assert.ok(tHtml.includes('id="my-tip"'));
    assert.ok(tHtml.includes('&lt;script&gt;'));
    assert.ok(tHtml.includes('~120 tok'));
    assert.ok(!tHtml.includes('<script>'));
    assert.ok(!/\son[a-z]+\s*=/i.test(tHtml));
    assert.ok(!/\stitle=/.test(tHtml));

    // bindTooltips: detached mount survival, hover, focus, tap/click pin, touch guard, Escape, outside click, label click, idempotency.
    const mini = createMiniDom();
    const body = mini.makeNode('body');
    const root = mini.makeNode('div');
    assert.equal(root.isConnected, false);
    root.innerHTML = `<label class="checkbox_label"><input type="checkbox">${UIH.tip('First', { id: 't1' })}</label>${UIH.tip('Second', { id: 't2' })}<span class="other">x</span>`;
    const c1 = UIH.bindTooltips(root);
    const c2 = UIH.bindTooltips(root);
    assert.equal(c1, c2);
    // Bubbling click/keydown while detached must NOT auto-destroy before mount.
    mini.doc.dispatch('click', { target: mini.makeNode('div') });
    mini.doc.dispatch('keydown', { key: 'Escape' });
    assert.equal(UIH.bindTooltips(root), c1);
    body.appendChild(root);
    assert.equal(root.isConnected, true);
    const [w1, w2] = root.querySelectorAll('[data-tip-wrap]');
    const b1 = w1.querySelector('[data-tip-btn]');
    const p1 = w1.querySelector('[data-tip-pop]');
    const b2 = w2.querySelector('[data-tip-btn]');
    const p2 = w2.querySelector('[data-tip-pop]');
    const other = root.querySelector('.other');

    b1.dispatchEvent({ type: 'mouseover' });
    assert.equal(p1.hidden, false);
    assert.equal(b1.getAttribute('aria-expanded'), 'true');
    b1.dispatchEvent({ type: 'mouseout', relatedTarget: other });
    assert.equal(p1.hidden, true);

    b1.focus();
    b1.dispatchEvent({ type: 'focusin' });
    assert.equal(p1.hidden, false);
    b1.blur();
    b1.dispatchEvent({ type: 'focusout', relatedTarget: other });
    assert.equal(p1.hidden, true);

    // Touch tap pins open (ignores synthetic mouseover); second tap closes; opening t2 closes t1.
    b1.dispatchEvent({ type: 'pointerdown', pointerType: 'touch' });
    b1.dispatchEvent({ type: 'mouseover' });
    assert.equal(p1.hidden, true);
    b1.dispatchEvent({ type: 'click' });
    assert.equal(p1.hidden, false);
    b1.dispatchEvent({ type: 'mouseout', relatedTarget: other });
    assert.equal(p1.hidden, false); // stays pinned
    // Clicking inside [data-tip-pop] nested in a <label> prevents toggling the label's control.
    assert.equal(p1.dispatchEvent({ type: 'click' }), false);
    assert.equal(p1.hidden, false);
    // Second tap closes p1; re-open before testing t2.
    b1.dispatchEvent({ type: 'click' });
    assert.equal(p1.hidden, true);
    b1.dispatchEvent({ type: 'click' });
    assert.equal(p1.hidden, false);
    b2.dispatchEvent({ type: 'click' });
    assert.equal(p1.hidden, true);
    assert.equal(p2.hidden, false);
    // Clicking inside [data-tip-pop] outside a <label> does not preventDefault.
    assert.equal(p2.dispatchEvent({ type: 'click' }), true);
    // Escape prevents default and stops propagation only when a tooltip actually closed.
    let escPrev = false, escStop = false;
    mini.doc.dispatch('keydown', { key: 'Escape', preventDefault() { escPrev = true; }, stopPropagation() { escStop = true; } });
    assert.equal(p2.hidden, true);
    assert.equal(escPrev, true);
    assert.equal(escStop, true);
    escPrev = false; escStop = false;
    mini.doc.dispatch('keydown', { key: 'Escape', preventDefault() { escPrev = true; }, stopPropagation() { escStop = true; } });
    assert.equal(escPrev, false);
    assert.equal(escStop, false);
    b2.dispatchEvent({ type: 'click' });
    mini.doc.dispatch('click', { target: mini.makeNode('div') });
    assert.equal(p2.hidden, true);
    // Unmounting after having been connected auto-destroys on next doc event.
    root.remove();
    assert.equal(root.isConnected, false);
    mini.doc.dispatch('click', { target: mini.makeNode('div') });
    b1.dispatchEvent({ type: 'click' });
    assert.equal(p1.hidden, true);
    const c3 = UIH.bindTooltips(root);
    assert.notEqual(c3, c1);
    c3.destroy();

    // advGroup & resetBtn.
    const openMap = new Map([['g1', true]]);
    const gHtml = UIH.advGroup('g1', 'Advanced', '<p>Body</p>', { changed: 2, open: false, openMap, simple: true });
    assert.ok(gHtml.includes('class="phx-sec phx-adv has-changed is-simple"'));
    assert.ok(gHtml.includes('data-dkey="g1"'));
    assert.ok(gHtml.includes(' open>'));
    assert.ok(gHtml.includes('· 2 changed'));
    const gSimple = UIH.advGroup('g2', 'Advanced', '<p>B</p>', { changed: 0, open: true, simple: true });
    assert.ok(!gSimple.includes(' open>'));
    assert.ok(!gSimple.includes('phx-adv-badge'));
    const rHtml = UIH.resetBtn('story.queueBudget', 'Queue "budget"');
    assert.ok(rHtml.includes('data-sreset="story.queueBudget"'));
    assert.ok(rHtml.includes('&quot;budget&quot;'));
    assert.ok(!rHtml.includes('data-reset='));

    // countChanged (works with S() Proxy, ignores _v436 migration flag, guards prototype keys).
    assert.equal(s.weather._v436, true);
    assert.equal(UIH.countChanged(s, IDX.api.DEFAULTS, ['weather']), 1); // resetSt set askStart = false
    s.weather.askStart = true;
    assert.equal(UIH.countChanged(s, IDX.api.DEFAULTS, ['weather', 'notifications', 'story.queueBudget']), 0);
    s.story.queueBudget = 10;
    s.notifications.sharedApps.social = true;
    assert.equal(UIH.countChanged(s, IDX.api.DEFAULTS, ['weather', 'notifications', 'story.queueBudget', '__proto__.x']), 2);
    assert.equal(UIH.setByPath({}, '__proto__.polluted', 1), false);
    assert.equal(UIH.getByPath({}, 'constructor.prototype'), undefined);
    // setByPath rejects array roots, replaces array intermediates, and returns false when a Proxy ignores writes.
    assert.equal(UIH.setByPath([], 'a.b', 1), false);
    const arrHolder = { a: [1, 2] };
    assert.equal(UIH.setByPath(arrHolder, 'a.b', 3), true);
    assert.deepEqual(arrHolder.a, { b: 3 });
    IDX.state.settingsScope = 'chat';
    IDX.state.memory.mem = null;
    assert.equal(UIH.setByPath(IDX.S(), 'nonexistentBranch.leaf', 42), false);
    // Chat-scope S() Proxy overrides work cleanly with setByPath/getByPath/countChanged.
    const mOv = makeChat(['alice']);
    assert.equal(UIH.setByPath(IDX.S(), 'notifications.sharedApps.jobs', true), true);
    assert.equal(UIH.getByPath(IDX.S(), 'notifications.sharedApps.jobs'), true);
    assert.equal(mOv.settingsOverride.notifications.sharedApps.jobs, true);
    assert.equal(UIH.countChanged(IDX.S(), IDX.api.DEFAULTS, ['notifications.sharedApps.social', 'notifications.sharedApps.jobs', 'notifications.sharedApps.calendar']), 2);
    IDX.state.settingsScope = 'global';

    // captureUiState / restoreUiState + bindDetailsMemory.
    const pane = mini.makeNode('div');
    pane.innerHTML = '<details data-dkey="secA"><summary>A</summary><input data-s="ai.customModel" value="hello world"></details><div class="scroller" data-scroll-key="list"></div>';
    pane.scrollTop = 120;
    pane.querySelector('[data-dkey="secA"]').open = true;
    pane.querySelector('[data-scroll-key="list"]').scrollTop = 55;
    const inp = pane.querySelector('[data-s="ai.customModel"]');
    inp.focus();
    inp.setSelectionRange(2, 7, 'forward');
    const snap = UIH.captureUiState(pane);

    // Redraw pane (innerHTML detaches old nodes and clears activeElement).
    pane.scrollTop = 0;
    pane.innerHTML = '<details data-dkey="secA"><summary>A</summary><input data-s="ai.customModel" value="hello world"></details><div class="scroller" data-scroll-key="list"></div>';
    assert.equal(inp.isConnected, false);
    assert.equal(mini.doc.activeElement, null);
    assert.equal(UIH.restoreUiState(pane, snap), true);
    assert.equal(pane.querySelector('[data-dkey="secA"]').open, true);
    assert.equal(pane.scrollTop, 120);
    assert.equal(pane.querySelector('[data-scroll-key="list"]').scrollTop, 55);
    const inp2 = pane.querySelector('[data-s="ai.customModel"]');
    assert.equal(mini.doc.activeElement, inp2);
    assert.equal(inp2.selectionStart, 2);
    assert.equal(inp2.selectionEnd, 7);

    // Throwing selectionStart (like input[type="number"]) and SVGAnimatedString className do not crash captureUiState.
    Object.defineProperty(inp2, 'selectionStart', { get() { throw new Error('InvalidStateError'); } });
    const svg = mini.makeNode('svg');
    Object.defineProperty(svg, 'className', { get() { return { baseVal: 'icon-svg', animVal: 'icon-svg' }; } });
    svg.scrollTop = 10;
    pane.appendChild(svg);
    svg.focus();
    const svgSnap = UIH.captureUiState(pane);
    assert.doesNotThrow(() => UIH.restoreUiState(pane, svgSnap));

    // bindDetailsMemory records toggles and ignores prototype keys.
    const memMap = {};
    const dm = UIH.bindDetailsMemory(pane, memMap);
    const det = pane.querySelector('[data-dkey="secA"]');
    det.open = false;
    det.dispatchEvent({ type: 'toggle', bubbles: false });
    assert.equal(memMap.secA, false);
    const badDet = mini.makeNode('details');
    badDet.setAttribute('data-dkey', '__proto__');
    badDet.open = true;
    pane.appendChild(badDet);
    badDet.dispatchEvent({ type: 'toggle', bubbles: false });
    assert.equal(Object.prototype.hasOwnProperty.call(memMap, '__proto__'), false);
    det.open = true;
    UIH.bindDetailsMemory(pane, memMap, { apply: true });
    assert.equal(det.open, false);
    dm.destroy();

    // contrastInk.
    assert.equal(UIH.contrastInk('#ffffff'), '#111827');
    assert.equal(UIH.contrastInk('#ffe066'), '#111827');
    assert.equal(UIH.contrastInk('#fff'), '#111827');
    assert.equal(UIH.contrastInk('#0f172a'), '#fafdff');
    assert.equal(UIH.contrastInk('#1d4ed8'), '#fafdff');
    assert.equal(UIH.contrastInk('rgb(240, 240, 240)'), '#111827');
    assert.equal(UIH.contrastInk('rgba(255, 255, 255, 0.2)', { backdrop: '#000000' }), '#fafdff');
    assert.equal(UIH.contrastInk('not-a-color'), '#fafdff');
    assert.equal(UIH.contrastInk('not-a-color', { fallback: null }), null);
    assert.equal(UIH.contrastInk('white', { fallback: null }), '#111827');
    assert.equal(UIH.contrastInk('black', { fallback: null }), '#fafdff');
    assert.equal(UIH.contrastInk('hsl(0, 0%, 95%)', { fallback: null }), '#111827');
    assert.equal(UIH.contrastInk('hsl(220, 40%, 10%)', { fallback: null }), '#fafdff');
    assert.equal(UIH.parseColor('rgb(1.2.3, 0, 0)'), null);
    assert.deepEqual(UIH.parseColor('white'), { r: 255, g: 255, b: 255, a: 1 });
});

function mountMiniDom() {
    const mini = createMiniDom(docObj);
    const bodyRoot = mini.makeNode('body');
    docObj.createElement = tag => mini.makeNode(tag);
    docObj.body.appendChild = ch => { bodyRoot.appendChild(ch); return ch; };
    docObj.getElementById = id => bodyRoot.querySelector('#' + id) || elements.get('#' + id) || null;
    docObj.querySelector = sel => bodyRoot.querySelector(sel) || elements.get(sel) || null;
    return { mini, bodyRoot };
}

test('14. H1/H2: batched chat scans, non-mutating dryRun/updateBadge, silent runWeather & engine reset', async () => {
    resetSt();
    const ids = ['alice', 'bob', 'carol', 'dana', 'eli', 'fay'];
    const m = makeChat(ids);
    const { mini, bodyRoot } = mountMiniDom();
    const sendForm = mini.makeNode('div'); sendForm.id = 'rightSendForm'; bodyRoot.appendChild(sendForm);

    // dryRun / inspectInjection / updateBadge never create m.phones entries or save.
    let saves = 0;
    IDX.state.memory.save = () => { saves++; };
    assert.deepEqual(Object.keys(m.phones), []);
    IDX.updateBadge();
    IDX.updateInjection({ dryRun: true });
    IDX.inspectInjection({ refresh: true });
    assert.deepEqual(Object.keys(m.phones), []);
    assert.equal(saves, 0);

    // Single ctx().chat scan across unreadSummary, markAllRead, and restoreChats with a story block.
    const rawScript = '[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** hi';
    const rawMes = `<phone>${rawScript}</phone>`;
    let mesReads = 0;
    stCtx.chat = [
        { name: 'Story', is_user: false, get mes() { mesReads++; return rawMes; } },
        { name: 'Story', is_user: false, mes: 'later turn' },
    ];
    m.blocks['s:1'] = { key: 's:1', kind: 'story', mesId: 0, order: 0, pov: 'alice', ckey: 'D:alice+bob', script: rawScript, at: 1 };
    addBlock(m, 'u:1', 'alice', ['[bob] 10:01** one'], { order: 1, ckey: 'D:alice+bob', header: 'WITH=bob' });
    addBlock(m, 'u:2', 'alice', ['[carol] 10:02** two'], { order: 2, ckey: 'D:alice+carol', header: 'WITH=carol' });

    mesReads = 0;
    IDX.unreadSummary();
    assert.equal(mesReads, 1);

    IDX.state.memory.addFeed('bob', 'notes', [{ title: 'n1' }]);
    mesReads = 0;
    IDX.markAllRead(null);
    assert.equal(mesReads, 1);

    IDX.deleteChat('alice', 'D:alice+bob', false);
    IDX.deleteChat('alice', 'D:alice+carol', false);
    mesReads = 0;
    IDX.restoreChats('alice');
    assert.equal(mesReads, 1);

    // Switcher listOnly search reuses cached swSummary (0 scans) and does not rewrite swBtn.innerHTML.
    IDX.openPopout({ pov: 'alice', screen: 'apps' });
    const host = docObj.getElementById('phx-popout');
    const swBtn = host.querySelector('[data-sw-toggle]');
    const swPop = host.querySelector('.phx-sw-pop');
    swBtn.dispatchEvent({ type: 'click' });
    const btnChildBefore = swBtn.firstChild;
    const q = swPop.querySelector('.phx-sw-q');
    mesReads = 0;
    q.value = 'bo';
    q.dispatchEvent({ type: 'input' });
    assert.equal(mesReads, 0);
    assert.equal(swBtn.firstChild, btnChildBefore);
    IDX.closePopout();

    // clampChatSeen skips totalForPov for phones lacking c:<ckey>.
    const calledFor = [];
    m.phones.alice.seenSeq['c:D:alice+bob'] = 5;
    delete m.phones.bob.seenSeq['c:D:alice+bob'];
    delete m.phones.carol.seenSeq['c:D:alice+bob'];
    NOTIF.clampChatSeen(m, 'D:alice+bob', pov => { calledFor.push(pov); return 1; });
    assert.deepEqual(calledFor, ['alice']);
    assert.equal(m.phones.alice.seenSeq['c:D:alice+bob'], 1);

    // H2: rebuildEngine clears sceneCache; runWeather(true, { silent: true }) skips rebuild/refresh.
    IDX.state.sceneCache = { stale: true };
    IDX.rebuildEngine();
    assert.equal(IDX.state.sceneCache, null);
    m.clock = { day: 1, date: '2026-05-01' };
    const engBefore = IDX.state.engine;
    assert.equal(IDX.runWeather(true, { silent: true }), true);
    assert.equal(IDX.state.engine, engBefore);

    // onChatChanged clears state.engine before memory.open() and builds a fresh engine afterward.
    const origOpen = IDX.state.memory.open.bind(IDX.state.memory);
    let engineDuringOpen = 'unset';
    IDX.state.memory.open = async () => {
        engineDuringOpen = IDX.state.engine;
        const next = MEM.emptyMemory('chat-h2');
        next.clock = { day: 1, date: '2026-05-02' };
        IDX.state.memory.mem = next;
        return next;
    };
    try {
        stCtx._chatId = 'chat-h2';
        stCtx.chat = [];
        IDX.S().popout.open = false;
        await stCtx.eventSource.emit('chat_changed');
    } finally {
        IDX.state.memory.open = origOpen;
        if (IDX.state.askStartTimer) { clearTimeout(IDX.state.askStartTimer); IDX.state.askStartTimer = null; }
        if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
    }
    assert.equal(engineDuringOpen, null);
    assert.notEqual(IDX.state.engine, engBefore);
    assert.ok(IDX.state.engine);
});

test('15. M1/M2: galleryReady clamping, scanMedia ordering, resetChar & vanished c:* pruning', async () => {
    const s = resetSt();
    s.photos.rollLibrary = true;
    const m = makeChat(['alice', 'bob', 'carol']);
    IDX.unreadSummary();
    m.phones.alice.seenSeq['g:gallery'] = 5;

    // Before scanMedia finishes, g:gallery is neither clamped nor shrunk by markAppSeen.
    assert.equal(IDX.state.mediaReady, false);
    IDX.unreadSummary();
    assert.equal(m.phones.alice.seenSeq['g:gallery'], 5);
    IDX.markAppSeen('alice', 'gallery');
    assert.equal(m.phones.alice.seenSeq['g:gallery'], 5);

    // Once mediaReady is true, a throwing photoRoll still skips clamping.
    IDX.state.mediaReady = true;
    const origOf = IDX.state.media.of;
    IDX.state.media.of = () => { throw new Error('boom'); };
    try {
        IDX.unreadSummary();
        assert.equal(m.phones.alice.seenSeq['g:gallery'], 5);
    } finally {
        IDX.state.media.of = origOf;
    }

    // After a real scanMedia(), g:gallery clamps down to actual count (0).
    IDX.state.mediaReady = false;
    await IDX.scanMedia();
    assert.equal(IDX.state.mediaReady, true);
    IDX.unreadSummary();
    assert.equal(m.phones.alice.seenSeq['g:gallery'], 0);

    // With rollLibrary off, clamping does not wait for mediaReady.
    s.photos.rollLibrary = false;
    IDX.state.mediaReady = false;
    m.phones.alice.seenSeq['g:gallery'] = 4;
    IDX.unreadSummary();
    assert.equal(m.phones.alice.seenSeq['g:gallery'], 0);

    // renameCharacterId and mergeCharacters finish scanMedia before updateInjection.
    const order = [];
    const origScan = IDX.state.media.scan.bind(IDX.state.media);
    const origSetPrompt = stCtx.setExtensionPrompt;
    IDX.state.media.scan = async (...args) => { order.push('scan'); return origScan(...args); };
    stCtx.setExtensionPrompt = (...args) => { order.push('inject'); return origSetPrompt(...args); };
    try {
        await IDX.renameCharacterId('carol', 'claire');
        assert.ok(order.indexOf('scan') >= 0 && order.indexOf('scan') < order.indexOf('inject'));
        order.length = 0;
        await IDX.mergeCharacters('bob', 'claire');
        assert.ok(order.indexOf('scan') >= 0 && order.indexOf('scan') < order.indexOf('inject'));
    } finally {
        IDX.state.media.scan = origScan;
        stCtx.setExtensionPrompt = origSetPrompt;
    }

    // M2: resetChar('history') keeps surviving group chat owned by bob, clears a:phone and popScreens.
    m.cast.dana = { id: 'dana', name: 'Dana', hasPhone: true, kind: 'character' };
    IDX.rebuildEngine();
    addBlock(m, 'u:dm', 'alice', ['[bob] 10:00** hi'], { order: 1, ckey: 'D:alice+bob', header: 'WITH=bob' });
    addBlock(m, 'u:grp', 'bob', ['[bob] 10:01** hey all', '[dana] 10:02** yo'], { order: 2, ckey: 'G:crew', header: 'GROUP=crew:WITH=alice,dana' });
    IDX.unreadSummary();
    IDX.markAppSeen('alice', 'c:D:alice+bob');
    m.phones.alice.seenSeq['c:G:crew'] = 2;
    m.phones.alice.seenSeq['a:phone'] = 3;
    IDX.state.popScreens.alice = { screen: 'chat', app: 'chats', ckey: 'D:alice+bob' };
    IDX.state.pop = { pov: 'alice', ckey: 'D:alice+bob', key: null, screen: 'chat', activeScreen: 'chat', fresh: null };
    IDX.state.memory.resetChar('alice', 'history');
    assert.equal(m.phones.alice.seenSeq['c:D:alice+bob'], undefined);
    assert.equal(m.phones.alice.seenSeq['c:G:crew'], 2);
    assert.equal(m.phones.alice.seenSeq['a:phone'], undefined);
    assert.equal(IDX.state.popScreens.alice, undefined);
    assert.equal(IDX.state.pop.screen, null);
    assert.equal(IDX.state.pop.activeScreen, null);
    assert.equal(IDX.state.pop.ckey, null);

    // ensurePhoneNotif prunes vanished c:* only when chats is an explicit array.
    m.phones.bob.seenSeq['c:D:bob+dana'] = 10;
    NOTIF.ensurePhoneNotif(m, 'bob', { mutate: true });
    assert.equal(m.phones.bob.seenSeq['c:D:bob+dana'], 10);
    NOTIF.ensurePhoneNotif(m, 'bob', { chats: null, mutate: true });
    assert.equal(m.phones.bob.seenSeq['c:D:bob+dana'], 10);
    NOTIF.ensurePhoneNotif(m, 'bob', { chats: [], mutate: true });
    assert.equal(m.phones.bob.seenSeq['c:D:bob+dana'], undefined);
    addBlock(m, 'u:bd', 'bob', ['[dana] 11:00** fresh'], { order: 3, ckey: 'D:bob+dana', header: 'WITH=dana' });
    assert.equal(IDX.unreadFor('bob', { detail: true }).chats['D:bob+dana'], 1);
});

test('16. M3: bubble ink contrast, frost floor, unparseable colors & phone-css overrides', () => {
    resetSt();
    const eng = ENG.createEngine({
        characters: [
            { id: 'alice', name: 'Alice', colors: { leftBg: '#ffffff', leftBorder: '#000000', rightBg: '#0f172a', rightBorder: '#ffffff' } },
            { id: 'bob', name: 'Bob', colors: { leftText: 'ivory', rightText: 'white' } },
            { id: 'carol', name: 'Carol', colors: { leftText: 'hsl(0, 0%, 95%)', rightText: '#111827' } },
        ],
        apps: [],
    }, { settings: { flavorChats: 0 } });
    const aPal = eng.charById('alice').palette;
    assert.equal(aPal.leftText, '#111827'); // prefers leftBg (#fff) over leftBorder (#000)
    assert.equal(aPal.rightText, '#fff5ff'); // prefers rightBg (#0f172a) over rightBorder (#fff)

    const aHtml = eng.renderPhone(eng.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** hi', '', { allowEmpty: true }));
    assert.ok(aHtml.includes('--bubble-left-frost:rgba(244,246,252,max(var(--phx-frost,.55),.65))'));
    assert.ok(aHtml.includes('--bubble-right-frost:rgba(14,16,28,var(--phx-frost,.55))'));

    const bHtml = eng.renderPhone(eng.parseThread('[[PHONE:BOB:WITH=alice]]\n[alice] 10:00** hi', '', { allowEmpty: true }));
    assert.ok(bHtml.includes('--bubble-left-frost:rgba(14,16,28,var(--phx-frost,.55))'));
    assert.ok(bHtml.includes('--bubble-right-frost:rgba(14,16,28,var(--phx-frost,.55))'));

    const cHtml = eng.renderPhone(eng.parseThread('[[PHONE:CAROL:WITH=alice]]\n[alice] 10:00** hi', '', { allowEmpty: true }));
    assert.ok(cHtml.includes('--bubble-left-frost:rgba(14,16,28,var(--phx-frost,.55))'));
    assert.ok(cHtml.includes('--bubble-right-frost:rgba(244,246,252,max(var(--phx-frost,.55),.65))'));

    const pcss = PCSS.PHONE_CSS_FN();
    assert.ok(pcss.includes('.qt-row--left .qt-bubble:not(.qt-bubble--meme):not(.qt-bubble--social):not(.qt-bubble--typing) .qt-author{color:inherit;opacity:.75}'));
    assert.ok(pcss.includes('.qt-row .qt-bubble--mech,.qt-row .qt-bubble--meme,.qt-row .qt-bubble--social,.qt-photo-missing .qt-social-card{color:var(--tx);text-shadow:0 1px 1px rgba(0,0,0,.55)}'));
});

test('17. M4/M5/M6: closed pop-out safety, deleteChar active POV cleanup & fresh screen memory', async () => {
    resetSt();
    const m = makeChat(['alice', 'bob', 'carol']);
    mountMiniDom();
    IDX.openPopout({ pov: 'alice', screen: 'news' });
    const frame = docObj.querySelector('iframe.phx-pop-frame');
    const srcBefore = frame.srcdoc;
    IDX.state.pop.screen = 'news';
    IDX.closePopout();
    assert.equal(IDX.state.pop.screen, null);
    assert.equal(IDX.state.pop.activeScreen, null);
    assert.equal(IDX.rulesEnv().app, '');

    // Closed renderPopout does not mark read, set activeScreen, or rewrite srcdoc.
    IDX.state.memory.addPublic('news', [{ title: 'While closed' }]);
    IDX.state.pop.screen = 'news';
    assert.equal(IDX.rulesEnv().app, '');
    IDX.renderPopout();
    assert.equal(IDX.unreadFor('alice'), 1);
    assert.equal(IDX.state.pop.activeScreen, null);
    assert.equal(frame.srcdoc, srcBefore);

    // Closed deleteChat, resetHomeLayout, socialPostPhoto, and undoLast do not set screen or mark read.
    IDX.state.pop.screen = null;
    addBlock(m, 'u:1', 'alice', ['[bob] 10:00** hi'], { order: 1, ckey: 'D:alice+bob', header: 'WITH=bob' });
    IDX.deleteChat('alice', 'D:alice+bob', false);
    assert.equal(IDX.state.pop.screen, null);
    IDX.resetHomeLayout({ showApps: true });
    assert.equal(IDX.state.pop.screen, null);
    await IDX.socialPostPhoto('alice', 'social', 'hello', { imgId: 'pic-1' });
    assert.equal(IDX.state.pop.screen, null);
    assert.equal(IDX.unreadSummary().sharedByApp.news, 1);

    IDX.state.popScreens.alice = { screen: 'news', app: 'news', ckey: '' };
    IDX.state.undo = [{
        label: 'closed-undo', at: 1, chatId: m.chatId,
        data: Object.assign(JSON.parse(JSON.stringify(MEM.emptyMemory(m.chatId))), {
            cast: JSON.parse(JSON.stringify(m.cast)), blocks: {}, phones: JSON.parse(JSON.stringify(m.phones)),
            publicFeeds: { news: [{ title: 'While closed' }] }, sharedSeq: { news: 1 }, sharedSeen: { news: 0 }, notifV: 1,
        }),
    }];
    assert.equal(IDX.undoLast(), true);
    assert.deepEqual(Object.keys(IDX.state.popScreens), []);
    assert.equal(m.sharedSeen.news, 0);

    // M5: deleting DM partner clears ckey; deleting active POV clears pop and does not recreate phone.
    IDX.openPopout({ pov: 'alice', screen: 'apps' });
    IDX.state.pop.ckey = 'D:alice+carol';
    IDX.state.memory.deleteChar('carol', false);
    assert.equal(IDX.state.pop.ckey, null);
    IDX.state.memory.deleteChar('alice', false);
    assert.equal(IDX.state.pop.pov, null);
    IDX.rebuildEngine();
    IDX.renderPopout();
    assert.equal(Object.prototype.hasOwnProperty.call(m.phones, 'alice'), false);
    assert.equal(IDX.state.pop.pov, 'bob');

    // M6: state.pop.fresh does not override remembered screen and clears once ckey exists in sums.
    m.cast.dana = { id: 'dana', name: 'Dana', hasPhone: true, kind: 'character' };
    IDX.rebuildEngine();
    IDX.openPopout({ pov: 'bob', screen: 'forum' });
    IDX.state.pop.fresh = 'WITH=dana';
    IDX.state.pop.ckey = 'D:bob+dana';
    IDX.refreshPopout();
    assert.ok(docObj.querySelector('iframe.phx-pop-frame').srcdoc.includes('data-start="forum"'));
    addBlock(m, 'u:bd', 'bob', ['[dana] 12:00** started'], { order: 5, ckey: 'D:bob+dana', header: 'WITH=dana' });
    IDX.refreshPopout();
    assert.equal(IDX.state.pop.fresh, null);
});

test('18. M7: syncSharedReadToggle, markAllRead(null) & sharedOnly per-phone sync', () => {
    const s = resetSt();
    const m = makeChat(['alice', 'bob']);
    const M = IDX.state.memory;
    IDX.unreadSummary();

    // markAllRead(null) advances sharedSeen even for non-opted-in social.
    M.addPublic('social', [{ by: 'alice', text: 'S1' }]);
    IDX.markAllRead(null);
    assert.equal(m.sharedSeen.social, 1);

    // syncSharedReadToggle advances to min of initialized phones' p:social.
    M.addPublic('social', [{ by: 'alice', text: 'S2' }]);
    IDX.markAppSeen('alice', 'social');
    s.notifications.sharedApps.social = true;
    assert.equal(IDX.syncSharedReadToggle('notifications.sharedApps.social', true), false);
    assert.equal(m.sharedSeen.social, 1);
    s.notifications.sharedApps.social = false;
    IDX.markAppSeen('bob', 'social');
    s.notifications.sharedApps.social = true;
    assert.equal(IDX.syncSharedReadToggle('notifications.sharedApps.social', false), false);
    assert.equal(IDX.syncSharedReadToggle('notifications.sharedApps.social', true), true);
    assert.equal(m.sharedSeen.social, 2);

    // sharedOnly markAppSeen and markAllRead update p:k on initialized phones without touching private f:k.
    M.addPublic('social', [{ by: 'bob', text: 'S3' }]);
    M.addFeed('alice', 'social', [{ by: 'alice', text: 'Priv' }]);
    IDX.markAppSeen(null, 'social', { sharedOnly: true });
    assert.equal(m.phones.alice.seenSeq['p:social'], 3);
    assert.equal(m.phones.bob.seenSeq['p:social'], 3);
    assert.equal(IDX.unreadFor('alice', { detail: true }).apps.social.personal, 1);

    M.addPublic('news', [{ title: 'N1' }]);
    IDX.markAllRead({ sharedOnly: true });
    s.notifications.sharedRead = false;
    assert.equal(IDX.unreadFor('bob'), 0);
    assert.equal(IDX.unreadFor('alice'), 1); // only Alice's private social item
});

test('19. M8 & Nits 1-4: switcher roving tabindex, focus restoration, IME, Escape, blur, grapheme, editapp', async () => {
    resetSt();
    const ids = ['alice', 'bob', 'carol', 'dana', 'eli', 'fay'];
    const m = makeChat(ids);
    m.cast.fay.name = '👩‍💻 Fay';
    m.phones.alice = { apps: [
        { id: 'contacts', label: 'Custom Contacts', icon: '📇', color: '#123456', html: '<p>x</p>' },
        { id: 'phxplot', label: 'Custom Plot', icon: '🎭', color: '#654321', html: '<p>y</p>' },
    ], feeds: {}, appState: {} };
    IDX.rebuildEngine();
    IDX.unreadSummary();
    IDX.state.memory.addPublic('news', [{ title: 'N1' }]);
    IDX.state.memory.addFeed('bob', 'notes', [{ title: 'B1' }]);

    // Nit 1 & 2: ZWJ grapheme initial and preserved raw query.
    const mdl = IDX.switcherModel({ activePov: 'alice', query: '  fay ' });
    assert.equal(mdl.query, '  fay ');
    assert.equal(mdl.matchedCount, 1);
    assert.equal(mdl.groups[0].items[0].initial, '👩‍💻');

    const { mini } = mountMiniDom();
    IDX.openPopout({ pov: 'alice', screen: 'apps' });
    const host = docObj.getElementById('phx-popout');
    const swBtn = host.querySelector('[data-sw-toggle]');
    const swPop = host.querySelector('.phx-sw-pop');

    // Roving tabindex="0" on active row (and updated on arrow navigation).
    swBtn.dispatchEvent({ type: 'click' });
    const rows = swPop.querySelectorAll('[data-sw-pov]');
    assert.deepEqual(rows.filter(r => r.getAttribute('tabindex') === '0').map(r => r.dataset.swPov), ['alice']);
    rows[0].focus();
    rows[0].dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
    assert.equal(rows[1].getAttribute('tabindex'), '0');
    assert.equal(rows[0].getAttribute('tabindex'), '-1');

    // IME Enter ignored; plain Enter selects and returns focus to swBtn.
    const q = swPop.querySelector('.phx-sw-q');
    q.value = 'dana';
    q.dispatchEvent({ type: 'input' });
    q.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true });
    assert.equal(IDX.state.pop.pov, 'alice');
    assert.equal(swPop.hidden, false);
    q.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false });
    assert.equal(IDX.state.pop.pov, 'dana');
    assert.equal(swPop.hidden, true);
    assert.equal(docObj.activeElement, swBtn);

    // Focus restored after clicking data-sw-seen and Mark all read (innerHTML clears activeElement).
    swBtn.dispatchEvent({ type: 'click' });
    const seenBtn = swPop.querySelector('[data-sw-seen="news"]');
    seenBtn.focus();
    seenBtn.dispatchEvent({ type: 'click' });
    assert.ok(docObj.activeElement && (swPop.contains(docObj.activeElement) || docObj.activeElement === swBtn));
    const markAll = swPop.querySelector('[data-sw-mark="all"]');
    markAll.focus();
    markAll.dispatchEvent({ type: 'click' });
    assert.ok(docObj.activeElement && (swPop.contains(docObj.activeElement) || docObj.activeElement === swBtn));

    // Document-level Escape closes switcher and returns focus to swBtn.
    docObj.activeElement = null;
    dispatchDoc('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(swPop.hidden, true);
    assert.equal(docObj.activeElement, swBtn);

    // focusout ignores null relatedTarget and closes on outside element.
    swBtn.dispatchEvent({ type: 'click' });
    swPop.dispatchEvent({ type: 'focusout', relatedTarget: null });
    assert.equal(swPop.hidden, false);
    swPop.dispatchEvent({ type: 'focusout', relatedTarget: mini.makeNode('button') });
    assert.equal(swPop.hidden, true);

    // window blur closes for any IFRAME (including deferred focus update).
    swBtn.dispatchEvent({ type: 'click' });
    docObj.activeElement = null;
    windowObj.dispatch('blur', {});
    docObj.activeElement = mini.makeNode('iframe');
    await new Promise(r => setTimeout(r, 10));
    assert.equal(swPop.hidden, true);

    // Nit 4: editapp opens 'contacts' directly (never 'x-contacts') and falls back to '__home' on excluded 'phxplot' (never 'x-phxplot').
    IDX.openPopout({ pov: 'alice', screen: 'contacts' });
    let openedEl = null;
    stCtx.callGenericPopup = async el => { openedEl = el; return true; };
    host.querySelector('[data-pop="editapp"]').dispatchEvent({ type: 'click' });
    assert.ok(openedEl);
    assert.ok(openedEl.querySelector('[data-asel="contacts"].is-on'));
    assert.equal(openedEl.querySelector('[data-asel="x-contacts"].is-on'), null);

    openedEl = null;
    IDX.openPopout({ pov: 'alice', screen: 'phxplot' });
    host.querySelector('[data-pop="editapp"]').dispatchEvent({ type: 'click' });
    assert.ok(openedEl);
    assert.ok(openedEl.querySelector('[data-asel="__home"].is-on'));
    assert.equal(openedEl.querySelector('[data-asel="x-phxplot"].is-on'), null);
});

test('20. L1-L10 & Nits 6/8: profiles, calendar/guild, merge, shareFeeds, secrets, ckeys, lock, weather, misc', async () => {
    const s = resetSt();
    const m = makeChat(['alice', 'bob']);
    const M = IDX.state.memory;

    // L1: setPeopleRows / effectiveLinks reject proto and empty network keys.
    const prof = { id: 'alice' };
    PROF.setPeopleRows(prof, [
        { id: 'net:__proto__', type: 'ally', number: true },
        { id: 'net:constructor', type: 'ally', number: true },
        { id: 'net:prototype', type: 'ally', number: true },
        { id: 'net:', type: 'ally', number: true },
        { id: 'net:guild', type: 'ally', number: true },
    ]);
    assert.deepEqual(Object.keys(prof.netRel), ['guild']);
    prof.netRel.constructor = { type: 'bad', number: true };
    const links = PROF.effectiveLinks(prof, {
        alice: prof,
        bob: { id: 'bob', networks: {} },
        carol: { id: 'carol', networks: { guild: true } },
    });
    assert.equal(links.rel.bob, undefined);
    assert.equal(links.rel.carol, 'ally');

    // L4: calendarEnabled off hides built-in calendar unread; guild maps to jobs; fireEvent weather -> news.
    s.feeds.schedule.calendar.mode = 'off';
    IDX.unreadSummary();
    M.addPublic('calendar', [{ date: '2026-06-01', title: 'Hidden' }]);
    assert.equal(IDX.unreadFor('alice'), 0);
    s.feeds.schedule.calendar.mode = 'day';
    assert.equal(IDX.unreadFor('alice'), 1);
    IDX.markAllRead(null);

    const guildApps = [{ id: 'guild', type: 'jobs', label: 'Guild' }];
    M.addPublic('jobs', [{ title: 'Quest 1' }]);
    const gDet = NOTIF.computePhoneUnread(m, 'alice', { apps: guildApps, settings: { notifications: { sharedRead: true, sharedApps: { jobs: true } } }, mutate: false });
    assert.equal(gDet.apps.guild.unread, 1);
    const gSh = NOTIF.computeSharedUpdates(m, { apps: guildApps, settings: { notifications: { sharedRead: true, sharedApps: { jobs: true } } }, mutate: false });
    assert.equal(gSh.byApp.guild, 1);
    IDX.markAllRead(null);

    s.ai.source = 'main';
    stCtx.generateRaw = async () => JSON.stringify({
        summary: 'Storm warning', knowers: ['public'],
        public: [{ app: 'weather', items: [{ title: 'Gale advisory' }] }],
    });
    assert.equal(await IDX.fireEvent({ id: 'evw', name: 'Storm', prompt: 'Storm', reach: 'public', outputs: ['news'], enabled: true, state: {} }, { manual: true, quiet: true }), true);
    assert.equal(m.publicFeeds.weather, undefined);
    assert.ok((m.publicFeeds.news || []).some(x => x.title === 'Gale advisory'));
    IDX.markAllRead(null);

    // L5: mergePhoneNotif preserves seenV=1 and avoids double-summing shared/dup gallery photos.
    const pk = { seenV: 1, feeds: { camera: [{ img: 'shared-1' }, { img: 'shared-1' }] }, feedSeq: { camera: 1 }, seenSeq: { 'g:gallery': 2, 'f:camera': 1 } };
    const pd = { feeds: { camera: [{ img: 'shared-1' }] }, seen: { gallery: 2 } };
    NOTIF.mergePhoneNotif(pk, pd, { camera: 1 });
    assert.equal(pk.seenV, NOTIF.NOTIF_VERSION);
    assert.equal(pk.seenSeq['g:gallery'], 2);
    const pk2 = { seenV: 1, feeds: { camera: [{ img: 'a1' }, { img: 'b1' }] }, feedSeq: { camera: 1 }, seenSeq: { 'g:gallery': 1 } };
    const pd2 = { seenV: 1, feeds: { camera: [{ img: 'b1' }] }, feedSeq: { camera: 1 }, seenSeq: { 'g:gallery': 1 } };
    NOTIF.mergePhoneNotif(pk2, pd2, { camera: 1 });
    assert.equal(pk2.seenSeq['g:gallery'], 2);
    // mergeCharacters does not baseline drop when keep is not in cast.
    m.phones.ghost = { seenV: 1, feeds: {}, seenSeq: {} };
    m.phones.bob.seenV = 0;
    assert.equal(await IDX.mergeCharacters('ghost', 'bob'), false);
    assert.equal(m.phones.bob.seenV, 0);
    delete m.phones.ghost;
    m.phones.bob.seenV = 1;

    // L6: shareFeeds preserves read status for deduplicated items on second initialized phone.
    const msf = MEM.emptyMemory('chat-l6');
    msf.cast = { a: { id: 'a', name: 'A', hasPhone: true }, b: { id: 'b', name: 'B', hasPhone: true } };
    msf.phones = {
        a: { seenV: 1, apps: [], feeds: { news: [{ title: 'Same' }] }, feedSeq: { news: 1 }, seenSeq: { 'f:news': 1 }, appState: {} },
        b: { seenV: 1, apps: [], feeds: { news: [{ title: 'Same' }] }, feedSeq: { news: 1 }, seenSeq: { 'f:news': 1 }, appState: {} },
    };
    const Msf = new MEM.PhoneMemory(); Msf.mem = msf;
    assert.equal(Msf.shareFeeds(['news']), true);
    assert.equal(msf.phones.b.seenSeq['p:news'], 1);

    // L7: buildSwitcherModel hides id and handle matching unrevealed secret.names.
    const secCast = {
        nightowl: { id: 'nightowl', name: 'Sam', handle: 'shadow_99', secret: { names: ['Nightowl', 'Shadow'], revealed: false } },
    };
    assert.equal(NOTIF.buildSwitcherModel({ ids: ['nightowl'], charFor: id => secCast[id], query: 'nightowl' }).matchedCount, 0);
    assert.equal(NOTIF.buildSwitcherModel({ ids: ['nightowl'], charFor: id => secCast[id], query: 'shadow' }).matchedCount, 0);
    assert.equal(NOTIF.buildSwitcherModel({ ids: ['nightowl'], charFor: id => secCast[id], query: 'sam' }).matchedCount, 1);
    secCast.nightowl.secret.revealed = true;
    assert.equal(NOTIF.buildSwitcherModel({ ids: ['nightowl'], charFor: id => secCast[id], query: 'nightowl' }).matchedCount, 1);

    // L8: empty 'G:' and 200-char 'G:...' ckeys can be marked read.
    const longG = 'G:' + 'x'.repeat(200);
    assert.equal(NOTIF.markSeen(m, 'alice', 'c:G:', { chats: [{ ckey: 'G:', totalLines: 2 }] }), true);
    assert.equal(m.phones.alice.seenSeq['c:G:'], 2);
    assert.equal(NOTIF.markSeen(m, 'alice', 'c:' + longG, { chats: [{ ckey: longG, totalLines: 3 }] }), true);
    assert.equal(m.phones.alice.seenSeq['c:' + longG], 3);

    // L9: (a) renderPopout skips markAppSeen when unread === 0; (b) owner.overlays LOCK keeps unread; (c) runWeather bump refreshes open pop-out.
    m.cast.alice.area = 'Tokyo';
    M.addPublic('news', [{ title: 'Paris only', area: 'Paris' }]);
    const seenBefore = m.sharedSeen.news;
    mountMiniDom();
    IDX.openPopout({ pov: 'alice', screen: 'news' });
    assert.equal(m.sharedSeen.news, seenBefore);
    m.cast.bob.overlays = ['LOCK'];
    IDX.rebuildEngine();
    M.addFeed('bob', 'notes', [{ title: 'Locked note' }]);
    IDX.openPopout({ pov: 'bob', screen: 'notes' });
    assert.equal(IDX.unreadFor('bob', { detail: true }).apps.notes.unread, 1);
    assert.equal(IDX.state.pop.activeScreen, 'lock');
    m.clock = { day: 1, date: '2026-07-01' };
    const eng0 = IDX.state.engine;
    const src0 = docObj.querySelector('iframe.phx-pop-frame').srcdoc;
    IDX.runWeather(true);
    assert.notEqual(IDX.state.engine, eng0);
    assert.notEqual(docObj.querySelector('iframe.phx-pop-frame').srcdoc, src0);
    IDX.closePopout();

    // L10: weatherSignature empty days & setStoryStart with weather disabled; syncWeatherSeq baseline; bumpSharedSeq seenV:0.
    assert.equal(NOTIF.weatherSignature({ today: '2026-07-01', days: {} }), '');
    const wxSeq = m.sharedSeq.weather;
    s.weather.enabled = false;
    IDX.setStoryStart({ mmdd: '08-01', year: 2026 });
    assert.equal(m.sharedSeq.weather, wxSeq);
    s.weather.enabled = true;

    const mwx = MEM.emptyMemory('chat-wx');
    mwx.weather = { today: '2026-07-01', days: { '2026-07-01': { cond: 'sunny', hi: 70, lo: 50 } } };
    mwx.phones.a = { seenV: 1, feeds: {}, seenSeq: {} };
    const ro = NOTIF.computePhoneUnread(mwx, 'a', { settings: { notifications: { sharedRead: false } }, mutate: false });
    assert.equal((ro.apps.weather && ro.apps.weather.unread) || 0, 0);
    assert.equal(mwx.phones.a.seenSeq['p:weather'], undefined);
    NOTIF.syncWeatherSeq(mwx, { baselineIfUnset: true, mutate: true });
    assert.equal(mwx.phones.a.seenSeq['p:weather'], 1);

    const mb = MEM.emptyMemory('chat-bs');
    mb.phones.a = { seenV: 0, feeds: {}, seenSeq: {} };
    NOTIF.bumpSharedSeq(mb, 'news', 1, { prevLen: 0 });
    assert.equal(mb.phones.a.seenSeq['p:news'], undefined);

    // L10: phone-runtime skips id === 'phone' unless clearPhone; markAllRead(null) clears a:phone across phones.
    const rtMini = createMiniDom();
    const rtRoot = rtMini.makeNode('body');
    rtRoot.innerHTML = '<div class="qt-phone-frame is-interactive" data-owner="ALICE" data-start="apps"><div class="qt-phone-shell"><div class="qt-screen is-active" data-screen="apps"><div class="qt-grid"><button class="qt-app" data-seen="phone" data-badge="2"><span class="qt-badge">2</span></button></div></div></div></div>';
    const rtLs = new Map();
    const rtParent = { postMessage() {} };
    vm.runInNewContext(`(${RT.iframeMain.toString()})()`, {
        window: { __PHX__: { id: 'popout', ready: 'r' }, addEventListener: (t, fn) => rtLs.set(t, [...(rtLs.get(t) || []), fn]) },
        document: { body: rtRoot, querySelector: q => rtRoot.querySelector(q), querySelectorAll: q => rtRoot.querySelectorAll(q), createElement: t => rtMini.makeNode(t), addEventListener: (t, fn, o) => rtRoot.addEventListener(t, fn, o), elementFromPoint: () => null },
        parent: rtParent, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => {},
        Event: class { constructor(type) { this.type = type; } },
        Map, Set, URL, Math, JSON, Object, Array, String, Number, isFinite, parseInt, encodeURIComponent, Promise,
    });
    assert.ok((rtLs.get('message') || []).length > 0);
    const phoneTile = rtRoot.querySelector('[data-seen="phone"]');
    for (const fn of rtLs.get('message') || []) fn({ source: rtParent, data: { phxBadges: { apps: { phone: { unread: 0, personal: 0, shared: 0 } } } } });
    assert.equal(phoneTile.querySelector('.qt-badge').textContent, '2');
    for (const fn of rtLs.get('message') || []) fn({ source: rtParent, data: { phxBadges: { clearPhone: true } } });
    assert.equal(phoneTile.querySelector('.qt-badge'), null);

    addBlock(m, 'u:call', 'bob', ['[CALL: alice:missed]'], { order: 30, ckey: 'D:alice+bob', header: 'WITH=alice' });
    IDX.state.pop.pov = 'alice';
    IDX.markAllRead(null);
    assert.equal(m.phones.bob.seenSeq['a:phone'], 1);

    // L10: galleryTotal past 40-cap ignores DM-shared evicted item, duplicates, and no-img entries.
    s.photos.rollLibrary = false;
    m.phones.alice.feeds.social = [{ by: 'alice', img: 'ev-0', text: 'still in roll' }];
    M.addFeed('alice', 'camera', [
        { img: 'ev-0', by: 'alice' },
        { title: 'no-img' },
        { img: 'ev-dup', by: 'alice' },
        { img: 'ev-dup', by: 'alice' },
        ...Array.from({ length: 36 }, (_, i) => ({ img: `k-${i}`, by: 'alice' })),
    ]);
    IDX.markAppSeen('alice', 'gallery');
    M.addFeed('alice', 'camera', Array.from({ length: 4 }, (_, i) => ({ img: `new-${i}`, by: 'alice' })));
    assert.equal(IDX.unreadFor('alice', { detail: true }).apps.gallery.unread, 4);

    // L10: pendingInboxCount & safeAvatarUrl.
    assert.equal(NOTIF.pendingInboxCount({
        watcher: { pending: [{}], flags: [{}, {}] },
        deferred: [{}],
        quests: [{ stage: 1, pendingAdvance: { from: 1 } }, { stage: 2, pendingAdvance: { from: 1 } }],
    }), 5);
    assert.equal(NOTIF.safeAvatarUrl('/\\evil.example/a.png'), '');
    assert.equal(NOTIF.safeAvatarUrl('\\\\evil.example/a.png'), '');
    assert.equal(NOTIF.safeAvatarUrl('data:image/x-unknown;base64,AA'), '');
    assert.equal(NOTIF.safeAvatarUrl('data:image/webp;base64,AA'), 'data:image/webp;base64,AA');

    // L10: memoryStamp parses AM/PM and normalizes 24:00 via runMemories.
    s.memories.approve = true;
    s.memories.timeFormat = '24';
    m.cast.alice.memories = { on: true, tokens: 200 };
    stCtx.chat = [{ name: 'Alice', is_user: false, mes: 'Alice walked in.' }];
    stCtx.generateRaw = async () => JSON.stringify({ memories: [{ who: 'alice', summary: 'walked', content: 'Walked in.' }] });
    for (const [rawTime, expected] of [['2:30 PM', '14:30'], ['12:05 AM', '00:05'], ['24:00', '00:00']]) {
        m.clock = { day: 1, date: '2026-08-01', time: rawTime };
        m.memCursor = 0;
        m.memoryInbox = [];
        assert.equal(await IDX.runMemories({ force: true, manual: true, ids: ['alice'] }), 1);
        assert.ok(m.memoryInbox[0].entry.comment.endsWith(`remembers walked as of Aug 1, 2026 ${expected} (Day 1)`), m.memoryInbox[0].entry.comment);
    }

    // L10: saveAppProfile includes SYSTEM_HOME_APPS, trims custom fields, and guards blank label.
    IDX.saveAppProfile('phxsettings', { label: '  Settings  ' });
    assert.equal(m.appSkins && m.appSkins.phxsettings, undefined);
    m.phones.alice.apps = [{ id: 'tool', label: 'Orig', icon: '🔧', color: '#111111' }];
    IDX.saveAppProfile('x-tool', { label: '  My Tool  ', icon: ' 🧰 ' });
    assert.equal(m.phones.alice.apps[0].label, 'My Tool');
    assert.equal(m.phones.alice.apps[0].icon, '🧰');
    IDX.saveAppProfile('x-tool', { label: '   ' });
    assert.equal(m.phones.alice.apps[0].label, 'My Tool');

    // Nit 6: d.phx === 'note' replaces non-array f[k].
    const popWin = {};
    docObj.querySelector = sel => (sel === '#phx-popout iframe.phx-pop-frame' ? { contentWindow: popWin } : null);
    IDX.state.pop.pov = 'alice';
    m.phones.alice.feeds.notes = 'corrupt';
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'note', frameId: 'popout', app: 'notes', title: 'T', body: 'B' } });
    assert.ok(Array.isArray(m.phones.alice.feeds.notes));
    assert.equal(m.phones.alice.feeds.notes.length, 1);

    // Nit 8: dryRunAutomations().outreach includes disabled outreach.
    m.cast.alice.outreach = { enabled: false, schedule: 'every', every: 3 };
    const dr = IDX.dryRunAutomations();
    const row = dr.outreach.find(x => x.id === 'alice');
    assert.ok(row);
    assert.equal(row.enabled, false);
    assert.equal(row.due, false);
});

test('21. UI M7/M8 & migrateImportedMemory: testVision redaction/isolation, resetChatTransientState, legacy import', async () => {
    const s = resetSt();
    const m = makeChat(['alice']);
    docObj.createElement = tag => {
        if (String(tag).toLowerCase() === 'canvas') {
            return { width: 0, height: 0, getContext: () => ({ fillRect() {} }), toDataURL: () => 'data:image/jpeg;base64,AAAA' };
        }
        return origCreateElement(tag);
    };

    // AI.testVision does not mutate input and redacts keys, URLs, tiers, and Bearer tokens.
    const cfg = {
        vision: { source: 'custom', customUrl: 'https://secret.example.test:8443/v1/', customModel: 'v-1', customKey: 'my-vis-secret' },
        ai: { source: 'custom', customKey: 'my-ai-secret', tiers: { fast: { customKey: 'tier-secret-9' } } },
    };
    const res = await AI.testVision(cfg, {
        caller: async () => { throw new Error('POST https://secret.example.test:8443/v1/chat failed: my-vis-secret tier-secret-9 Bearer tok12345'); },
    });
    assert.equal(res.ok, false);
    assert.equal(cfg.vision.check, undefined);
    assert.ok(!res.why.includes('secret.example.test'));
    assert.ok(!res.why.includes('my-vis-secret'));
    assert.ok(!res.why.includes('tier-secret-9'));
    assert.ok(!res.why.includes('tok12345'));
    assert.ok(res.why.includes('[redacted]'));

    // IDX.testVision in chat scope never writes settingsOverride.vision.check; overrideCount & stripSettingsSecrets ignore/strip it.
    s.vision.source = 'custom';
    s.vision.customUrl = 'https://vis.example.test/v1';
    s.vision.customModel = 'v-1';
    s.vision.customKey = 'k-secret';
    IDX.state.settingsScope = 'chat';
    const origProc = stCtx.ChatCompletionService.processRequest;
    try {
        stCtx.ChatCompletionService.processRequest = async () => ({ choices: [{ message: { content: 'Red' } }] });
        const okRes = await IDX.testVision(IDX.S());
        assert.equal(okRes.ok, true);
        assert.equal(m.settingsOverride && m.settingsOverride.vision, undefined);
        assert.equal(IDX.rawSettings().vision.check.ok, true);

        m.settingsOverride = { vision: { check: { ok: false, why: 'legacy' }, customModel: 'v-2' } };
        assert.equal(IDX.overrideCount(), 1);
        assert.deepEqual(IDX.stripSettingsSecrets(m.settingsOverride), { vision: { customModel: 'v-2' } });

        // Chat switch mid-await (both success and error) does not overwrite rawSettings().vision.check.
        const prevCheck = IDX.rawSettings().vision.check;
        stCtx.ChatCompletionService.processRequest = async () => {
            IDX.state.chatEpoch++;
            return { choices: [{ message: { content: 'Blue' } }] };
        };
        const abortedRes = await IDX.testVision(IDX.S());
        assert.equal(abortedRes.aborted, true);
        assert.equal(IDX.rawSettings().vision.check, prevCheck);

        stCtx.ChatCompletionService.processRequest = async () => {
            IDX.state.memory.mem = MEM.emptyMemory('chat-other');
            throw new Error('network error k-secret');
        };
        const staleRes = await IDX.testVision(IDX.S());
        assert.equal(staleRes.stale, true);
        assert.ok(!staleRes.why.includes('k-secret'));
        assert.equal(IDX.rawSettings().vision.check, prevCheck);
    } finally {
        stCtx.ChatCompletionService.processRequest = origProc;
    }

    // UI M8: resetChatTransientState aborts/replaces chatAbort, bumps chatEpoch, and clears transient fields.
    const prevAbort = IDX.state.chatAbort = new AbortController();
    const prevEpoch = IDX.state.chatEpoch;
    IDX.state.engine = { old: true };
    IDX.state.mediaReady = true;
    IDX.state.sceneCache = { x: 1 };
    IDX.state.npcHint = 'h';
    IDX.state.woven = { sig: 'a', text: 'b' };
    IDX.state.inflight = Promise.resolve();
    IDX.state.inflightOffscreen = true;
    IDX.state.forceHandoff = ['1'];
    IDX.state.forceOffscreen = true;
    IDX.state.copilotAi = [1];
    IDX.state.copilotDismissed = [2];
    IDX.state.attempted.add('x');
    IDX.state.generating.add('y');
    IDX.state.batch = { k: 1 };
    IDX.state.groupBeat = { b: 1 };
    IDX.state.handoff = { ids: ['1'], text: 't' };
    IDX.state.backlogBusy = { alice: true };
    IDX.state.newsBusy = true;
    IDX.state.feedBusy_social = true;
    IDX.state.pop.fresh = 'WITH=bob';
    IDX.state.popScreens.alice = { screen: 'news' };
    IDX.state.undo = [{ chatId: 'c1' }, { chatId: 'c2' }];
    IDX.state.settingsScope = 'chat';
    const nextEpoch = IDX.resetChatTransientState({ resetScope: false, keepOtherChatUndo: 'c1' });
    assert.equal(nextEpoch, prevEpoch + 1);
    assert.equal(prevAbort.signal.aborted, true);
    assert.notEqual(IDX.state.chatAbort, prevAbort);
    assert.equal(IDX.state.engine, null);
    assert.equal(IDX.state.mediaReady, false);
    assert.equal(IDX.state.sceneCache, null);
    assert.equal(IDX.state.npcHint, null);
    assert.deepEqual(IDX.state.woven, { sig: '', text: '' });
    assert.equal(IDX.state.inflight, null);
    assert.equal(IDX.state.inflightOffscreen, null);
    assert.equal(IDX.state.forceHandoff, null);
    assert.equal(IDX.state.forceOffscreen, null);
    assert.deepEqual(IDX.state.copilotAi, []);
    assert.deepEqual(IDX.state.copilotDismissed, []);
    assert.equal(IDX.state.attempted.size, 0);
    assert.equal(IDX.state.generating.size, 0);
    assert.equal(IDX.state.batch, null);
    assert.equal(IDX.state.groupBeat, null);
    assert.deepEqual(IDX.state.handoff, { ids: [], text: '' });
    assert.deepEqual(IDX.state.backlogBusy, {});
    assert.equal(IDX.state.newsBusy, false);
    assert.equal(IDX.state.feedBusy_social, false);
    assert.equal(IDX.state.pop.fresh, null);
    assert.deepEqual(Object.keys(IDX.state.popScreens), []);
    assert.deepEqual(IDX.state.undo, [{ chatId: 'c2' }]);
    assert.equal(IDX.state.settingsScope, 'chat');
    IDX.resetChatTransientState();
    assert.equal(IDX.state.settingsScope, 'global');
    assert.deepEqual(IDX.state.undo, []);

    // migrateImportedMemory resets stale notif fields, strips vision.check, migrates guild -> jobs and legacy ph.seen.
    const target = MEM.emptyMemory('chat-cur');
    target.notifV = 1;
    target.sharedSeq = { news: 99, forum: 50 };
    target.sharedSeen = { news: 99, forum: 50 };
    target.weather = { today: '2026-01-01', days: {} };
    const imported = {
        chatId: 'chat-old',
        cast: { alice: { id: 'alice', name: 'Alice', hasPhone: true } },
        publicFeeds: { news: [{ title: 'A' }, { title: 'B' }], guild: [{ title: 'G1' }] },
        phones: { alice: { apps: [], feeds: { guild: [{ title: 'PG1' }] }, seen: { news: 1, jobs: 1 }, appState: {} } },
        settingsOverride: { vision: { check: { ok: false, why: 'secret' }, customKey: 'x', customModel: 'm1' } },
    };
    assert.equal(IDX.migrateImportedMemory(imported, target), true);
    assert.equal(target.chatId, 'chat-cur');
    assert.deepEqual(target.ancestorChatIds, ['chat-old']);
    assert.equal(target.weather, undefined);
    assert.equal(target.sharedSeq.forum, undefined);
    assert.equal(target.sharedSeq.news, 2);
    assert.equal(target.sharedSeen.news, 1);
    assert.equal(target.publicFeeds.guild, undefined);
    assert.equal(target.publicFeeds.jobs.length, 1);
    assert.equal(target.phones.alice.feeds.guild, undefined);
    assert.equal(target.phones.alice.feeds.jobs.length, 1);
    assert.deepEqual(target.settingsOverride, { vision: { customModel: 'm1' } });
    assert.equal(target.notifV, NOTIF.NOTIF_VERSION);
});

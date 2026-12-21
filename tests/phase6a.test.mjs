import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installStMock } from './st-mock.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '..');

/* ------------------------------------------------------------------ Mini DOM */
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
                if (!el.hasAttribute(m[1])) return false;
                if (m[2] !== undefined && el.getAttribute(m[1]) !== m[2]) return false;
            } else {
                return false;
            }
            rest = rest.slice(m[0].length);
        }
        return true;
    };

    const matchesSel = (el, selector) => {
        for (const part of String(selector || '').split(',')) {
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
    const toKebab = k => k.replace(/([A-Z])/g, '-$1').toLowerCase();

    function detachChildren(parent) {
        for (const ch of parent.children) { ch.parentNode = null; ch.isConnected = false; }
        parent.children = [];
    }

    function parseInto(parent, html) {
        detachChildren(parent);
        parent._text = '';
        const stack = [parent];
        const re = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^<>]*?)?)\s*(\/?)>|([^<]+)/g;
        let m;
        while ((m = re.exec(String(html || '')))) {
            const top = stack[stack.length - 1];
            if (m[0].startsWith('<!--')) continue;
            if (m[1]) {
                const closeTag = m[1].toUpperCase();
                for (let i = stack.length - 1; i > 0; i--) {
                    if (stack[i].tagName === closeTag) { stack.length = i; break; }
                }
            } else if (m[2]) {
                const node = makeNode(m[2]);
                const are = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
                let am;
                while ((am = are.exec(m[3] || ''))) {
                    const val = am[2] !== undefined ? decodeEnt(am[2]) : am[3] !== undefined ? decodeEnt(am[3]) : am[4] !== undefined ? decodeEnt(am[4]) : '';
                    node.setAttribute(am[1], val);
                }
                top.appendChild(node);
                if (!m[4] && !VOID.has(node.tagName)) stack.push(node);
            } else if (m[5]) {
                top._text += decodeEnt(m[5]);
            }
        }
    }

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
            checked: false,
            value: '',
            srcdoc: '',
            scrollTop: 0,
            scrollHeight: 100,
            offsetLeft: 100,
            offsetTop: 50,
            offsetWidth: 350,
            isConnected: String(tag).toUpperCase() === 'BODY',
            get parentElement() { return this.parentNode; },
            get id() { return attrs.get('id') || ''; },
            set id(v) { attrs.set('id', String(v)); },
            get type() { return attrs.get('type') || ''; },
            set type(v) { attrs.set('type', String(v)); },
            get className() { return [...classes].join(' '); },
            set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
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
                left: '', top: '', display: '',
                setProperty(k, v) { styleMap.set(k, String(v)); },
                getPropertyValue(k) { return styleMap.get(k) || ''; },
                removeProperty(k) { styleMap.delete(k); },
            },
            dataset: new Proxy({}, {
                get(_t, k) { return typeof k === 'string' ? attrs.get('data-' + toKebab(k)) : undefined; },
                set(_t, k, v) { attrs.set('data-' + toKebab(String(k)), String(v)); return true; },
                has(_t, k) { return typeof k === 'string' && attrs.has('data-' + toKebab(k)); },
                deleteProperty(_t, k) { if (typeof k === 'string') attrs.delete('data-' + toKebab(k)); return true; },
            }),
            setAttribute(k, v) {
                const sv = String(v);
                attrs.set(k, sv);
                if (k === 'class') this.className = sv;
                else if (k === 'hidden') this.hidden = true;
                else if (k === 'disabled') this.disabled = true;
                else if (k === 'checked') this.checked = true;
                else if (k === 'value') this.value = sv;
            },
            getAttribute(k) {
                if (k === 'class') return this.className;
                if (k === 'hidden') return this.hidden ? '' : null;
                return attrs.has(k) ? attrs.get(k) : null;
            },
            hasAttribute(k) {
                if (k === 'hidden') return this.hidden;
                return attrs.has(k);
            },
            removeAttribute(k) {
                attrs.delete(k);
                if (k === 'hidden') this.hidden = false;
                else if (k === 'disabled') this.disabled = false;
            },
            appendChild(ch) {
                if (ch.parentNode) ch.remove();
                ch.parentNode = this;
                this.children.push(ch);
                ch.isConnected = this.isConnected;
                return ch;
            },
            append(...chs) { chs.forEach(c => this.appendChild(c)); },
            remove() {
                if (!this.parentNode) return;
                this.parentNode.children = this.parentNode.children.filter(c => c !== this);
                this.parentNode = null;
                this.isConnected = false;
            },
            cloneNode(deep = false) {
                const cp = makeNode(this.tagName);
                for (const [k, v] of attrs.entries()) cp.setAttribute(k, v);
                cp.className = this.className;
                cp.hidden = this.hidden;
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
                while (cur && cur.nodeType === 1) { if (matchesSel(cur, sel)) return cur; cur = cur.parentNode; }
                return null;
            },
            querySelector(sel) {
                for (const ch of this.children) {
                    if (matchesSel(ch, sel)) return ch;
                    const hit = ch.querySelector(sel);
                    if (hit) return hit;
                }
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
            addEventListener(type, fn, opts) {
                let map = listenersMap.get(this);
                if (!map) { map = new Map(); listenersMap.set(this, map); }
                if (!map.has(type)) map.set(type, []);
                const capture = opts === true || !!(opts && opts.capture);
                map.get(type).push({ fn, capture });
            },
            removeEventListener(type, fn) {
                const map = listenersMap.get(this);
                if (!map || !map.has(type)) return;
                map.set(type, map.get(type).filter(x => x.fn !== fn));
            },
            dispatchEvent(typeOrEv, init = {}) {
                const type = typeof typeOrEv === 'string' ? typeOrEv : String(typeOrEv?.type || '');
                const extra = typeof typeOrEv === 'object' && typeOrEv ? typeOrEv : init;
                let stopped = false;
                const ev = Object.assign({
                    type,
                    target: this,
                    bubbles: extra.bubbles !== false,
                    defaultPrevented: false,
                    preventDefault() { this.defaultPrevented = true; },
                    stopPropagation() { stopped = true; },
                }, extra);
                const path = [];
                let cur = this;
                while (cur) { path.push(cur); cur = cur.parentNode; }
                for (let i = path.length - 1; i >= 0 && !stopped; i--) {
                    const ls = listenersMap.get(path[i])?.get(type) || [];
                    for (const item of [...ls]) if (item.capture) { ev.currentTarget = path[i]; item.fn(ev); }
                }
                for (let i = 0; i < path.length && !stopped; i++) {
                    if (i > 0 && !ev.bubbles) break;
                    const ls = listenersMap.get(path[i])?.get(type) || [];
                    for (const item of [...ls]) if (!item.capture) { ev.currentTarget = path[i]; item.fn(ev); }
                }
                return ev;
            },
            click(init = {}) { return this.dispatchEvent('click', init); },
            focus() { doc.activeElement = this; },
            select() {},
            blur() { if (doc.activeElement === this) doc.activeElement = null; },
            getBoundingClientRect() { return { left: 0, top: 0, width: 380, height: 700, right: 380, bottom: 700 }; },
            setPointerCapture() {},
        };
        if (node.tagName === 'IFRAME') {
            node.contentWindow = { _msgs: [], postMessage(m) { this._msgs.push(m); } };
        }
        return node;
    }

    return { doc, makeNode };
}

/* ------------------------------------------------------------------ ST Harness */
const env = installStMock();
const { stCtx, windowObj, docObj, toasts, setFetch } = env;
globalThis.innerWidth = 1280;
globalThis.innerHeight = 900;

const docListeners = new Map();
const hostDom = createMiniDom(docObj);
docObj.body = hostDom.makeNode('body');
docObj.createElement = tag => hostDom.makeNode(tag);
docObj.getElementById = id => docObj.body.querySelector('#' + id);
docObj.querySelector = sel => docObj.body.querySelector(sel);
docObj.querySelectorAll = sel => docObj.body.querySelectorAll(sel);
docObj.addEventListener = (type, fn) => {
    if (!docListeners.has(type)) docListeners.set(type, []);
    docListeners.get(type).push(fn);
};
docObj.removeEventListener = (type, fn) => {
    docListeners.set(type, (docListeners.get(type) || []).filter(x => x !== fn));
};
docObj.dispatch = (type, ev) => {
    for (const fn of [...(docListeners.get(type) || [])]) fn(ev);
};

const PT = await import('../src/phone-theme.js');
const PSH = await import('../src/phone-shell.js');
const AIP = await import('../src/ai-propose.js');
const AIG = await import('../src/ai-generators.js');
const MEM = await import('../src/memory.js');
const MEDIA = await import('../src/media.js');
const AM = await import('../src/asset-manifest.js');
const NOTIF = await import('../src/notifications.js');
const { PHONE_CSS_FN } = await import('../src/phone-css.js');
const { APPS_CSS } = await import('../src/phone-apps-css.js');
const { createEngine } = await import('../src/engine.js');
const { iframeMain } = await import('../src/phone-runtime.js');
const { kitCode } = await import('../src/appkits.js');
const UIP = await import('../src/ui-propose.js');
const IDX = await import('../index.js');

const DEFAULT_PROVIDER = AIP.getThemeProposeProvider();

function makeDisk({ onReadFile = null, onUploadFile = null, onDeleteFile = null, supportDelete = true } = {}) {
    const files = new Map();
    const uploads = [];
    const deletes = [];
    const handler = async (url, init = {}) => {
        const u = String(url);
        const method = String(init.method || 'GET').toUpperCase();
        if (u === '/api/files/upload' && method === 'POST') {
            const body = JSON.parse(init.body);
            if (onUploadFile) {
                const custom = await onUploadFile(body);
                if (custom) return custom;
            }
            files.set(body.name, Buffer.from(body.data, 'base64').toString('utf8'));
            uploads.push(body.name);
            return { ok: true, status: 200, text: async () => '', json: async () => ({}) };
        }
        if (u === '/api/files/delete' && method === 'POST') {
            const body = JSON.parse(init.body || '{}');
            const p = String(body.path || '');
            const name = p.startsWith('user/files/') ? p.slice('user/files/'.length) : p;
            if (onDeleteFile) {
                const custom = await onDeleteFile(name);
                if (custom) return custom;
            }
            if (!supportDelete) return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
            files.delete(name);
            deletes.push(name);
            return { ok: true, status: 200, text: async () => '', json: async () => ({}) };
        }
        const fm = /\/user\/files\/([^?]+)/.exec(u);
        if (fm) {
            const name = decodeURIComponent(fm[1]);
            if (onReadFile) {
                const custom = await onReadFile(name);
                if (custom) return custom;
            }
            if (!files.has(name)) return { ok: false, status: 404, text: async () => '' };
            const raw = files.get(name);
            return { ok: true, status: 200, text: async () => raw, json: async () => JSON.parse(raw) };
        }
        return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
    };
    return {
        files, uploads, deletes, handler,
        putJson: (k, v) => files.set(k, JSON.stringify(v)),
        getJson: k => (files.has(k) ? JSON.parse(files.get(k)) : null),
    };
}

function resetSt({ chatId = 'p6a-chat-1', disk = null } = {}) {
    docObj.body.innerHTML = '';
    globalThis.innerWidth = 1280;
    globalThis.innerHeight = 900;
    toasts.length = 0;
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [];
    stCtx.characters = [{ name: 'Maya', avatar: 'maya_card.png', description: 'Clockwork courier in the Spire.' }];
    stCtx.characterId = 0;
    stCtx.groups = [];
    stCtx.groupId = '';
    stCtx.name1 = 'Alex';
    stCtx.name2 = 'Maya';
    stCtx._chatId = chatId;
    stCtx.getCharacterCardFields = () => ({ description: 'Clockwork courier in the Spire.', personality: 'Sharp', scenario: 'Rainy brass harbor', persona: 'Archivist' });
    stCtx.callGenericPopup = async () => true;
    stCtx.generateRaw = async () => '{}';
    const d = disk || makeDisk();
    setFetch(d.handler);
    AIP.registerThemeProposeProvider(DEFAULT_PROVIDER);
    IDX.resetChatTransientState();
    IDX.state.popFrame = null;
    const m = MEM.emptyMemory(chatId);
    m.cast = {
        alex: { id: 'alex', name: 'Alex', handle: 'Alex', hasPhone: true },
        maya: { id: 'maya', name: 'Maya', handle: 'Maya', hasPhone: true },
        bob: { id: 'bob', name: 'Bob', handle: 'Bob', hasPhone: true },
    };
    m.phones = {
        alex: { feeds: {}, apps: [], appState: {} },
        maya: { feeds: {}, apps: [], appState: {} },
        bob: { feeds: {}, apps: [], appState: {} },
    };
    IDX.state.memory.mem = m;
    IDX.state.memory.chatId = chatId;
    IDX.state.memory.save = async () => {};
    IDX.state.media.store = { items: {}, assets: {}, aliases: {}, redirects: {} };
    IDX.state.media.items = [];
    IDX.state.media.byKey = new Map();
    IDX.state.media.byId = new Map();
    const s = IDX.S();
    s.ai.enabled = true;
    s.ai.mode = 'current';
    s.fillerMode = 'off';
    s.flavorChats = 0;
    IDX.rebuildEngine();
    return { m, disk: d, s };
}

function sendPopMsg(data) {
    const pop = docObj.querySelector('#phx-popout iframe.phx-pop-frame') || IDX.state.popFrame;
    assert.ok(pop && pop.contentWindow, 'pop-out iframe must exist');
    windowObj.dispatch('message', {
        data: Object.assign({ frameId: 'popout' }, data),
        source: pop.contentWindow,
        origin: windowObj.location.origin,
    });
}

function runIframeVm(html, { phx = {}, AudioContext = undefined, elementFromPoint = null, beforeRun = null, useTimers = false } = {}) {
    const mini = createMiniDom();
    const root = mini.makeNode('body');
    root.innerHTML = html;
    if (typeof beforeRun === 'function') beforeRun(root);
    const posted = [];
    const winLs = new Map();
    const parentObj = { postMessage: msg => posted.push(msg) };
    let now = 0, nextTid = 1;
    const timers = new Map();
    const setT = useTimers ? (fn, ms = 0) => { const id = nextTid++; timers.set(id, { id, fn, at: now + Math.max(0, Number(ms) || 0) }); return id; } : () => 0;
    const clrT = useTimers ? id => { timers.delete(id); } : () => {};
    const advance = ms => {
        const target = now + Math.max(0, Number(ms) || 0);
        while (true) {
            let best = null;
            for (const t of timers.values()) if (t.at <= target && (!best || t.at < best.at || (t.at === best.at && t.id < best.id))) best = t;
            if (!best) break;
            timers.delete(best.id);
            now = best.at;
            best.fn();
        }
        now = target;
    };
    const fakeDoc = {
        body: root,
        querySelector: sel => root.querySelector(sel),
        querySelectorAll: sel => root.querySelectorAll(sel),
        createElement: tag => mini.makeNode(tag),
        addEventListener: (t, fn, opts) => root.addEventListener(t, fn, opts),
        elementFromPoint: (x, y) => (typeof elementFromPoint === 'function' ? elementFromPoint(x, y, root) : null),
    };
    const fakeWin = {
        __PHX__: Object.assign({ id: 'popout', ready: 'phx_iframe_ready' }, phx),
        addEventListener: (t, fn, opts) => { if (!winLs.has(t)) winLs.set(t, []); winLs.get(t).push({ fn, once: !!(opts && opts.once) }); },
    };
    if (AudioContext) fakeWin.AudioContext = AudioContext;
    const ctxObj = {
        window: fakeWin,
        document: fakeDoc,
        parent: parentObj,
        setTimeout: setT,
        clearTimeout: clrT,
        setInterval: () => 0,
        clearInterval: () => {},
        requestAnimationFrame: () => 0,
        Event: class Event { constructor(type, opts = {}) { this.type = type; this.bubbles = !!opts.bubbles; } },
        Math, Number, String, Array, Object, Set, Map, JSON, RegExp, Promise, isFinite,
    };
    vm.runInNewContext(`(${iframeMain.toString()})()`, ctxObj);
    return {
        root, posted, parent: parentObj, advance,
        emitWin(type, ev) {
            const list = [...(winLs.get(type) || [])];
            if (list.some(x => x.once)) winLs.set(type, list.filter(x => !x.once));
            for (const item of list) item.fn(ev);
        },
    };
}

const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBASc4s2YAAAAASUVORK5CYII=';

/* ------------------------------------------------------------------ 1. 4-Tier Cascade & Memory */
test('P6A: 4-tier cascade, worldDesign baseline, sources/overrides, per-field reset, and scope isolation', async () => {
    const { m, disk } = resetSt();
    const wd = { source: 'ai', palette: { accent: '#112233', bg: '#090909' }, surfaceMode: 'dark', shape: { radius: 10 } };

    // worldDesign applies when no explicit pack is set, and yields to an explicit pack unless syncWorldDesign is true.
    const rWd = PT.resolveTheme({ worldDesign: wd });
    assert.equal(rWd.theme.palette.accent, '#112233');
    assert.equal(rWd.theme.radius, 10);
    assert.equal(rWd.sources['palette.accent'], 'worldDesign');
    assert.equal(rWd.sources.radius, 'worldDesign');
    assert.equal(rWd.surfaceOverridden, true);

    const rPack = PT.resolveTheme({ worldDesign: wd, chat: { pack: 'arcane-parchment' } });
    assert.equal(rPack.theme.palette.accent, PT.THEME_PACKS['arcane-parchment'].palette.accent);
    assert.equal(rPack.sources['palette.accent'], 'pack');

    const rSync = PT.resolveTheme({ worldDesign: wd, chat: { pack: 'arcane-parchment' }, syncWorldDesign: true });
    assert.equal(rSync.theme.palette.accent, '#112233');
    assert.equal(rSync.sources['palette.accent'], 'worldDesign');

    // Unthemed phone keeps classic per-app surfaces (surfaceOverridden === false).
    const rClassic = PT.resolveTheme({});
    assert.equal(rClassic.surfaceOverridden, false);
    assert.equal(rClassic.cssVars['--phx-app-bg'], undefined);

    // Full 4-tier cascade via host API (global ignores settingsScope === 'chat').
    IDX.state.settingsScope = 'chat';
    await IDX.setThemeField('global', 'carrier', 'GlobalNet');
    await IDX.setThemeField('global', 'palette.accent', '#111111');
    assert.equal(IDX.rawSettings().phoneTheme.carrier, 'GlobalNet');
    assert.equal(m.settingsOverride?.phoneTheme, undefined);
    IDX.state.settingsScope = 'global';

    await IDX.patchThemeLayer('card', {
        carrier: 'CardNet',
        tld: '.spire',
        appSkins: { chats: { label: 'Whisper' }, 'x-secret': { label: 'Nope' } },
    });
    const info = IDX.cardThemeInfo();
    assert.ok(info.available && disk.files.has(info.file));
    assert.equal(disk.getJson(info.file).appSkins?.['x-secret'], undefined);

    // Legacy m.phoneTheme.appSkins is preserved when patching unrelated chat theme fields.
    m.phoneTheme = { appSkins: { mail: { label: 'OwlPost' } } };
    await IDX.setThemeField('chat', 'carrier', 'ChatNet');
    await IDX.setThemeField('chat', 'currency', '₵');
    assert.equal(IDX.getThemeModel('maya').resolved.appSkins.mail.label, 'OwlPost');

    await IDX.setThemeField('phone', 'carrier', 'MayaNet', { ownerId: 'maya' });
    await IDX.setThemeField('phone', 'appSkins.chats.label', 'MayaPing', { ownerId: 'maya' });

    const model = IDX.getThemeModel('maya');
    assert.equal(model.resolved.theme.carrier, 'MayaNet');
    assert.equal(model.resolved.sources.carrier, 'phone');
    assert.equal(model.resolved.theme.currency, '₵');
    assert.equal(model.resolved.sources.currency, 'chat');
    assert.equal(model.resolved.theme.tld, '.spire');
    assert.equal(model.resolved.sources.tld, 'card');
    assert.equal(model.resolved.theme.palette.accent, '#111111');
    assert.equal(model.resolved.sources['palette.accent'], 'global');
    assert.ok(model.resolved.overrides.phone.includes('carrier'));
    assert.ok(model.resolved.overrides.chat.includes('carrier'));
    assert.ok(model.resolved.overrides.card.includes('carrier'));
    assert.ok(model.resolved.overrides.global.includes('carrier'));

    // Per-field reset peels back one layer at a time.
    await IDX.resetThemeField('phone', 'carrier', { ownerId: 'maya' });
    assert.equal(IDX.getThemeModel('maya').resolved.theme.carrier, 'ChatNet');
    await IDX.resetThemeField('chat', 'carrier');
    assert.equal(IDX.getThemeModel('maya').resolved.theme.carrier, 'CardNet');
    await IDX.resetThemeField('card', 'carrier');
    assert.equal(IDX.getThemeModel('maya').resolved.theme.carrier, 'GlobalNet');

    // Card theme must fail closed if cardThemeMeta.file does not match active card file.
    IDX.state.cardThemeMeta = Object.assign({}, IDX.state.cardThemeMeta, { file: 'phonesim__card_other_00000000__theme.json' });
    assert.equal(IDX.getThemeModel('alex').resolved.theme.tld, '.com');
});

test('P6A: resetAppSkins preserves x-* unless includeCustom, and memory rewriteCharId/deleteChar/UNDO_FIELDS', async () => {
    const { m } = resetSt();
    IDX.setAppSkin('chats', { label: 'Chirp', color: '#22aa88' });
    IDX.setAppSkin('x-ledger', { label: 'Ledger', icon: '📒', color: '#334455' });
    m.phoneTheme = { carrier: 'NetX', appSkins: { news: { label: 'Wire' }, 'x-keep': { label: 'KeepMe' } } };
    m.appProfiles = {
        chats: { label: 'Chirp', context: 'main chat' },
        legacycustom: { source: 'custom', label: 'LegacyApp', icon: '🧩' },
    };

    IDX.resetAppSkins();
    assert.equal(m.appSkins.chats, undefined);
    assert.equal(m.appSkins['x-ledger'].label, 'Ledger');
    assert.equal(m.phoneTheme.appSkins.news, undefined);
    assert.equal(m.phoneTheme.appSkins['x-keep'].label, 'KeepMe');
    assert.equal(m.appProfiles.chats.label, undefined);
    assert.equal(m.appProfiles.legacycustom.label, 'LegacyApp');

    IDX.resetAppSkins({ includeCustom: true });
    assert.deepEqual(m.appSkins, {});
    assert.equal(m.phoneTheme.appSkins, undefined);
    assert.equal(m.phoneTheme.carrier, 'NetX');

    // UNDO_FIELDS restores phoneTheme, phoneThemes, homeLayouts, deviceState via undoLast().
    m.phoneThemes = { maya: { carrier: 'Before' } };
    m.homeLayouts = { maya: { launcher: 'grid' } };
    m.deviceState = { maya: PSH.normalizeDeviceState({ battery: 61, dnd: false }, 'maya') };
    await IDX.setThemeField('chat', 'carrier', 'AfterSnapshot'); // triggers snapshot()
    m.phoneThemes.maya = { carrier: 'After' };
    m.homeLayouts.maya = { launcher: 'list' };
    m.deviceState.maya.battery = 12;
    assert.equal(IDX.undoLast(), true);
    assert.equal(m.phoneTheme.carrier, 'NetX');
    assert.equal(m.phoneThemes.maya.carrier, 'Before');
    assert.equal(m.homeLayouts.maya.launcher, 'grid');
    assert.equal(m.deviceState.maya.battery, 61);

    // rewriteCharId (rename & merge) + deleteChar.
    m.deviceState.alex = PSH.normalizeDeviceState({ blocked: ['maya'], dismissed: ['chat:D:alex+maya', 'msg:1'] }, 'alex');
    m.deviceState.maya = PSH.normalizeDeviceState({ battery: 42, blocked: ['bob'] }, 'maya');
    MEM.rewriteCharId(m, 'maya', 'mira', { merge: false });
    assert.equal(m.phoneThemes.maya, undefined);
    assert.equal(m.phoneThemes.mira.carrier, 'Before');
    assert.equal(m.homeLayouts.mira.launcher, 'grid');
    assert.equal(m.deviceState.mira.battery, 42);
    assert.deepEqual(m.deviceState.alex.blocked, ['mira']);
    assert.ok(m.deviceState.alex.dismissed.some(x => x.includes('mira') && !x.includes('maya')));

    // Merge mira into bob: bob's existing entries survive, self-block removed.
    m.phoneThemes.bob = { tld: '.bob' };
    m.deviceState.bob = PSH.normalizeDeviceState({ battery: 90, blocked: ['mira'] }, 'bob');
    MEM.rewriteCharId(m, 'mira', 'bob', { merge: true });
    assert.equal(m.phoneThemes.mira, undefined);
    assert.equal(m.phoneThemes.bob.tld, '.bob');
    assert.ok(!m.deviceState.bob.blocked.includes('bob'));
    assert.ok(m.deviceState.alex.blocked.includes('bob'));

    // deleteChar clears maps and removes deleted id from other phones' blocked lists.
    IDX.state.memory.deleteChar('bob', false);
    assert.equal(m.phoneThemes.bob, undefined);
    assert.equal(m.homeLayouts.bob, undefined);
    assert.equal(m.deviceState.bob, undefined);
    assert.ok(!m.deviceState.alex.blocked.includes('bob'));
});

/* ------------------------------------------------------------------ 2. Packs, 3 Depths, Media, CSS Sanitizer */
test('P6A: 8 theme packs, 3 customization depths, MEDIA_KINDS icon/map, and iconImage safety', () => {
    const { m } = resetSt();
    const expected = [
        'modern-glass', 'clean-light', 'minimal-oled', 'retro-2000s',
        'cyberpunk-terminal', 'arcane-parchment', 'cozy-pastel', 'noir-editorial',
    ];
    assert.deepEqual([...PT.THEME_PACK_IDS], expected);
    assert.equal(PT.THEME_PACK_LIST.length, 8);
    for (const id of expected) {
        const res = PT.resolveTheme({ chat: { pack: id } });
        assert.equal(res.theme.pack, id);
        assert.ok(PT.SURFACE_MODES.includes(res.theme.surfaceMode));
        assert.ok(PT.ICON_SHAPES.includes(res.theme.iconShape));
        assert.ok(PT.BEZELS.includes(res.theme.bezel));
        assert.ok(PT.BUBBLE_STYLES.includes(res.theme.bubbleStyle));
        assert.ok(PT.EMOJI_BANKS[res.theme.emojiBank]);
        assert.ok(!/https?:\/\//i.test(res.cssText), `pack ${id} must have zero external URLs`);
        assert.ok(res.theme.palette.accentInk, `pack ${id} computes contrastInk`);
    }

    // Grapheme-safe icon (ZWJ family = 1 grapheme) and 16-grapheme label.
    const zwj = '👨\u200d👩\u200d👧\u200d👦';
    const skin = PT.sanitizeAppSkin({ icon: zwj + '🔥', label: '12345678901234567890', color: '#abc', hidden: true });
    assert.equal(skin.icon, zwj);
    assert.equal(skin.label, '1234567890123456');
    assert.equal(skin.hidden, true);

    // Styled + Deep validation.
    const layer = PT.sanitizeThemeLayer({
        radius: 99,
        tld: 'SPIRE',
        weekdays: ['Sol', 'Lun', 'Mar', 'Mer', 'Jov', 'Ven', 'Sat', 'Extra'],
        months: Array.from({ length: 14 }, (_, i) => `M${i + 1}`),
        era: '3E',
        variants: { social: 'microblog', jobs: 'guild-bounty', work: 'ship-console', news: 'bogus' },
        terms: { chats: { encrypted: 'Warded' } },
    });
    assert.equal(layer.radius, 28);
    assert.equal(layer.tld, '.spire');
    assert.equal(layer.weekdays.length, 7);
    assert.equal(layer.months.length, 12);
    assert.equal(layer.variants.social, 'microblog');
    assert.equal(layer.variants.jobs, 'guild-bounty');
    assert.equal(layer.variants.work, 'ship-console');
    assert.equal(layer.variants.news, undefined);
    assert.equal(PT.appTerm(layer, 'chats', 'encrypted', 'Encrypted'), 'Warded');
    assert.equal(PT.appTerm(layer, 'chats', 'missing', 'Fallback'), 'Fallback');

    // MEDIA_KINDS contains icon and map without duplicates.
    const kindKeys = MEDIA.MEDIA_KINDS.map(([k]) => k);
    assert.ok(kindKeys.includes('icon'));
    assert.ok(kindKeys.includes('map'));
    assert.equal(new Set(kindKeys).size, kindKeys.length);

    // iconImage URL safety.
    const origin = 'http://127.0.0.1:8000';
    for (const bad of [
        'javascript:alert(1)',
        '//evil.example/a.png',
        'https://evil.example/a.png',
        'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        'data:text/html;base64,PGI+eDwvYj4=',
        '/proxy?url=http://evil.example/a.png',
        'user/images/../secret.png',
        'blob:http://127.0.0.1:8000/123',
    ]) {
        assert.equal(PT.sanitizeIconImageRef(bad, { origin }), '', `must reject ${bad}`);
    }
    assert.equal(PT.sanitizeIconImageRef(PNG_1X1, { origin }), PNG_1X1);
    assert.equal(PT.sanitizeIconImageRef('user/images/PhoneSim_library/icon.png', { origin }), 'user/images/PhoneSim_library/icon.png');

    // resolveIconImage enforces ui bucket, pictureVisible, hideFromMe, and spoiler checks.
    const assets = {
        img_11111111: { id: 'img_11111111', bucket: 'ui', kind: 'icon', scope: 'library', key: 'PhoneSim_library/chirp.png', url: 'user/images/PhoneSim_library/chirp.png' },
        img_22222222: { id: 'img_22222222', bucket: 'char', kind: 'portrait', scope: 'library', key: 'PhoneSim_library/face.png', url: 'user/images/PhoneSim_library/face.png' },
        img_33333333: { id: 'img_33333333', bucket: 'ui', kind: 'icon', scope: 'library', hideFromMe: true, key: 'PhoneSim_library/hid.png', url: 'user/images/PhoneSim_library/hid.png' },
        img_44444444: { id: 'img_44444444', bucket: 'ui', kind: 'icon', scope: 'library', label: 'Vespera crest', key: 'PhoneSim_library/crest.png', url: 'user/images/PhoneSim_library/crest.png' },
    };
    const rOpts = {
        viewer: 'alex',
        resolveAsset: id => assets[id] || null,
        inferBucket: it => AM.inferBucket(it),
        pictureVisible: (ref, v) => !(ref.includes('chirp') && v === 'bob'),
        hasSpoiler: t => /vespera/i.test(t),
        origin,
    };
    assert.equal(PT.resolveIconImage('img_11111111', rOpts), 'user/images/PhoneSim_library/chirp.png');
    assert.equal(PT.resolveIconImage('img_11111111', Object.assign({}, rOpts, { viewer: 'bob' })), '');
    assert.equal(PT.resolveIconImage('img_22222222', rOpts), '');
    assert.equal(PT.resolveIconImage('img_33333333', rOpts), '');
    assert.equal(PT.resolveIconImage('img_44444444', rOpts), '');
    assert.ok(m); // unused guard

    // Rendered icon HTML has zero inline onerror= and includes emoji fallback.
    const icHtml = PSH.renderAppIconHtml({ icon: '💬' }, PNG_1X1);
    assert.ok(icHtml.includes('data-icon-img="1"'));
    assert.ok(icHtml.includes('qt-app-ic-fb'));
    assert.ok(!/onerror\s*=/i.test(icHtml));
});

test('P6A: sanitizeCustomCss blocks breakouts, escapes, unsafe URLs, and scopes selectors cleanly', () => {
    const evil = `
        </style><script>alert(1)</script><!-- hi -->
        /* comment */
        @import url("https://evil.example/x.css");
        \\40import "https://evil.example/y.css";
        @charset "utf-8";
        @namespace svg "http://www.w3.org/2000/svg";
        @font-face { font-family: "Bad"; src: url("https://evil.example/f.woff2"); }
        @font-face { font-family: "Good"; src: local("Georgia"); }
        :root { --my-col: #123456; }
        body .foo { color: red; background: u\\rl("https://evil.example/a.png"); }
        body.dark {
            background-image: url("data:image/svg+xml;base64,PHN2Zz4=");
            border-image: url("//evil.example/b.png");
            mask-image: url("javascript:alert(1)");
            list-style-image: url("\\6a avascript:alert(1)");
            cursor: url("blob:http://127.0.0.1/x"), auto;
            content: url("relative/pic.png");
            background: image-set(url("https://evil.example/c.png") 1x);
            width: expression(alert(1));
            height: e\\xpression(alert(1));
            behavior: url(x.htc);
            -moz-binding: url(x.xml#a);
            position: fixed;
            padding: 4px;
        }
        .safe-img { background-image: url("${PNG_1X1}"); }
        .safe-none { background: none; }
        .qt-phone-frame { border-width: 2px; }
        @media (max-width: 500px) { .card { gap: 8px; } }
        @supports (display: grid) { .grid { display: grid; } }
        @keyframes pulse { from { opacity: 0.5; } 100% { opacity: 1; } }
        .unclosed { margin: 2px;
    `;
    const res = PT.sanitizeCustomCss(evil);
    assert.ok(res.stripped > 0);
    assert.ok(res.warnings.length > 0);
    assert.ok(!/<|-->|alert\(|@import|@charset|@namespace|evil\.example|svg\+xml|javascript:|blob:|relative\/pic|expression|behavior|-moz-binding|position\s*:\s*fixed/i.test(res.css), res.css);
    assert.ok(res.css.includes('local("Georgia")'));
    assert.ok(res.css.includes('.qt-phone .foo'));
    assert.ok(!res.css.includes('.qt-phone.foo'));
    assert.ok(res.css.includes('.qt-phone.dark'));
    assert.ok(res.css.includes('padding: 4px') || res.css.includes('padding:4px'));
    assert.ok(res.css.includes(PNG_1X1));
    assert.ok(res.css.includes('background: none') || res.css.includes('background:none'));
    assert.ok(res.css.includes('.qt-phone .qt-phone-frame'));
    assert.ok(res.css.includes('@media'));
    assert.ok(res.css.includes('.qt-phone .card'));
    assert.ok(res.css.includes('@supports'));
    assert.ok(res.css.includes('@keyframes pulse'));
    assert.ok(!res.css.includes('.qt-phone from') && !res.css.includes('.qt-phone 100%'));
    // Balanced braces.
    const opens = (res.css.match(/\{/g) || []).length;
    const closes = (res.css.match(/\}/g) || []).length;
    assert.equal(opens, closes);

    // allowFixed and maxBytes cap.
    const fixedOk = PT.sanitizeCustomCss('.x { position: fixed; }', { allowFixed: true });
    assert.ok(/position\s*:\s*fixed/.test(fixedOk.css));
    const huge = PT.sanitizeCustomCss('.a { color: red; }\n'.repeat(200), { maxBytes: 128 });
    assert.ok(huge.warnings.some(w => /truncated/i.test(w)));
    assert.ok(Buffer.byteLength(huge.css, 'utf8') < 400);
});

/* ------------------------------------------------------------------ 3. Promote/Copy, Export/Import, Preview */
test('P6A: promoteChatThemeToCard, copyCardThemeToChat, export/inspect/importThemePack, and buildThemePreviewDoc', async () => {
    let abortOnUpload = false;
    let abortOnRead = false;
    const disk = makeDisk({
        onUploadFile: async () => { if (abortOnUpload) IDX.state.chatEpoch++; return null; },
        onReadFile: async () => { if (abortOnRead) IDX.state.chatEpoch++; return null; },
    });
    const { m } = resetSt({ disk });
    const info = IDX.cardThemeInfo();

    // Spoiler block (secret.names and hideFromMe).
    m.cast.maya.secret = { names: ['Vespera'], revealed: false };
    m.cast.ghost = { id: 'ghost', name: 'Nightshade', handle: 'Shade', hideFromMe: true };
    await IDX.setThemeField('chat', 'carrier', 'VesperaNet');
    const sp1 = await IDX.promoteChatThemeToCard();
    assert.equal(sp1.ok, false);
    assert.equal(sp1.spoiler, true);
    assert.equal(disk.files.has(info.file), false);

    await IDX.setThemeField('chat', 'carrier', 'Nightshade');
    const sp2 = await IDX.promoteChatThemeToCard();
    assert.equal(sp2.ok, false);
    assert.equal(sp2.spoiler, true);

    // Strips x-* custom apps and chat-only iconImage while keeping library iconImage.
    await IDX.patchThemeLayer('chat', {
        carrier: 'SpireTel',
        pack: 'arcane-parchment',
        appSkins: {
            chats: { label: 'Chirp', iconImage: 'user/images/PhoneSim_library/chirp.png' },
            news: { label: 'Gazette', iconImage: 'user/images/PhoneSim_chat_abc/secret.png' },
            'x-custom': { label: 'Mine' },
        },
    });
    const okProm = await IDX.promoteChatThemeToCard();
    assert.equal(okProm.ok, true);
    assert.deepEqual(okProm.stripped.customApps, ['x-custom']);
    assert.deepEqual(okProm.stripped.chatIcons, ['news']);
    const saved = disk.getJson(info.file);
    assert.equal(saved.schema, 'phonesim-theme/v1');
    assert.equal(saved.appSkins.chats.iconImage, 'user/images/PhoneSim_library/chirp.png');
    assert.equal(saved.appSkins.news.iconImage, undefined);
    assert.equal(saved.appSkins['x-custom'], undefined);

    // Forwards unsupportedSchema / corrupt / needsForce.
    disk.putJson(info.file, { schema: 'phonesim-theme/v99', carrier: 'Future' });
    const badSchema = await IDX.promoteChatThemeToCard();
    assert.equal(badSchema.ok, false);
    assert.equal(badSchema.unsupportedSchema, true);
    assert.equal(badSchema.needsForce, true);

    disk.files.set(info.file, '{not-json');
    const badJson = await IDX.promoteChatThemeToCard();
    assert.equal(badJson.ok, false);
    assert.equal(badJson.corrupt, true);
    assert.equal(badJson.needsForce, true);

    const forced = await IDX.promoteChatThemeToCard({ force: true, replace: true });
    assert.equal(forced.ok, true);

    // chatEpoch guard on promote.
    abortOnUpload = true;
    const abortedProm = await IDX.promoteChatThemeToCard();
    assert.equal(abortedProm.ok, false);
    assert.equal(abortedProm.aborted, true);
    abortOnUpload = false;

    // copyCardThemeToChat + undo + epoch guard.
    await IDX.resetThemeLayer('chat');
    assert.equal(m.phoneTheme, null);
    await IDX.readActiveCardTheme();
    const copied = await IDX.copyCardThemeToChat();
    assert.equal(copied.ok, true);
    assert.equal(m.phoneTheme.carrier, 'SpireTel');
    assert.equal(m.appSkins.chats.label, 'Chirp');
    assert.equal(copied.undo().ok, true);
    assert.equal(m.phoneTheme, null);
    assert.equal(m.appSkins.chats, undefined);

    abortOnRead = true;
    const abortedCopy = await IDX.copyCardThemeToChat({ reload: true });
    assert.equal(abortedCopy.ok, false);
    assert.equal(abortedCopy.aborted, true);
    abortOnRead = false;

    // exportThemePack strips spoilers, chat-only icons, x-*, and never leaks credentials.
    IDX.S().ai.customKey = 'sk-super-secret-key';
    await IDX.patchThemeLayer('chat', {
        carrier: 'VesperaTel',
        tld: '.brass',
        appSkins: {
            chats: { label: 'Chirp', iconImage: 'user/images/PhoneSim_chat_abc/p.png' },
            'x-priv': { label: 'Priv' },
        },
    });
    const exp = IDX.exportThemePack({ scope: 'chat', name: 'Vespera Pack', author: 'Author' });
    assert.equal(exp.ok, true);
    assert.equal(exp.pack.schema, 'phonesim-theme-pack/v1');
    assert.ok(!exp.json.includes('Vespera'));
    assert.ok(!exp.json.includes('sk-super-secret-key'));
    assert.ok(!exp.json.includes('PhoneSim_chat_'));
    assert.ok(!exp.json.includes('x-priv'));
    assert.equal(exp.pack.theme.tld, '.brass');

    // inspectThemePack rejects BAD_KEYS, credentials, JS, oversized payloads, and bad schema.
    const rawEvil = '{"schema":"phonesim-theme-pack/v1","name":"Test","apiKey":"sk-1","js":"alert(1)","__proto__":{"polluted":true},"theme":{"pack":"noir-editorial","token":"xyz","customCss":"</style><script>x()</script>.a{color:#fff}"}}';
    const insp = IDX.inspectThemePack(rawEvil);
    assert.equal(insp.ok, true);
    assert.equal(({}).polluted, undefined);
    assert.equal(insp.pack.apiKey, undefined);
    assert.equal(insp.pack.js, undefined);
    assert.equal(insp.pack.theme.token, undefined);
    assert.ok(!insp.pack.theme.customCss.includes('<script'));
    assert.equal(IDX.inspectThemePack('{"schema":"wrong","theme":{}}').ok, false);
    assert.equal(IDX.inspectThemePack('x'.repeat(2000), { maxBytes: 1024 }).ok, false);

    // importThemePack forwards needsForce on card and succeeds with force.
    disk.putJson(info.file, { schema: 'phonesim-theme/v99' });
    const impFail = await IDX.importThemePack(rawEvil, { scope: 'card' });
    assert.equal(impFail.ok, false);
    assert.equal(impFail.needsForce, true);
    const impOk = await IDX.importThemePack(rawEvil, { scope: 'card', force: true, replace: true });
    assert.equal(impOk.ok, true);
    assert.equal(disk.getJson(info.file).pack, 'noir-editorial');

    // buildThemePreviewDoc: strict CSP, zero <script>, zero inline on*=, all screens.
    for (const screen of ['home', 'chat', 'news', 'social', 'jobs', 'work']) {
        const doc = IDX.buildThemePreviewDoc({
            theme: { pack: 'cyberpunk-terminal', customCss: '</style><script>bad()</script>.qt-app{opacity:.9}', appSkins: { chats: { label: 'Ping', iconImage: PNG_1X1 } } },
            owner: { name: 'Maya <script>' },
            screen,
        });
        assert.ok(doc.includes(PT.THEME_PREVIEW_CSP_FONTS));
        assert.ok(doc.includes(PT.GOOGLE_FONTS_LINK));
        assert.ok(!/<script\b/i.test(doc), `screen ${screen} must have zero <script>`);
        assert.ok(!/\son[a-z]+\s*=/i.test(doc), `screen ${screen} must have zero inline handlers`);
        const docOff = IDX.buildThemePreviewDoc({
            theme: { pack: 'cyberpunk-terminal', customCss: '</style><script>bad()</script>.qt-app{opacity:.9}', appSkins: { chats: { label: 'Ping', iconImage: PNG_1X1 } } },
            owner: { name: 'Maya <script>' },
            screen,
            externalFonts: false,
        });
        assert.ok(docOff.includes(PT.THEME_PREVIEW_CSP));
        assert.ok(!docOff.includes('fonts.googleapis.com') && !docOff.includes('fonts.gstatic.com'));
    }
});

/* ------------------------------------------------------------------ 4. aiPropose Provider */
test('P6A: createThemeProposeProvider registered by default and works with proposeAppTheme & proposeSetupStep', async () => {
    const { m, disk } = resetSt();
    m.cast.maya.secret = { names: ['Vespera'], revealed: false };

    const prov = AIP.getThemeProposeProvider();
    assert.ok(prov && prov.id === 'phonesim-theme');
    const allowed = UIP.allowedThemeProviderFields(IDX.api);
    assert.deepEqual([...allowed.keys()], ['packHint', 'includeStyled', 'includeDeep']);
    const noteHtml = UIP.renderThemeProviderNoteHtml(IDX.api, { packHint: 'arcane-parchment', includeStyled: true, includeDeep: true });
    assert.ok(noteHtml.includes('packHint') && noteHtml.includes('includeDeep'));

    const promptsSeen = [];
    stCtx.generateRaw = async arg => {
        promptsSeen.push(typeof arg === 'string' ? arg : JSON.stringify(arg));
        return JSON.stringify({
            apps: [{ id: 'chats', label: 'Chirp', icon: '🪶', color: '#b45309' }],
            theme: {
                pack: 'arcane-parchment',
                carrier: 'AetherLine',
                era: 'Vespera Age', // spoiler -> must be dropped
                palette: { accent: '#c0842b' },
                variants: { jobs: 'guild-bounty' },
                terms: { chats: { encrypted: 'Warded' } },
                customCss: '.x{color:red}', // must be ignored
            },
        });
    };

    // Chat target with includeDeep: true + undo restoring both m.phoneTheme and m.appSkins.
    m.phoneTheme = { carrier: 'OldNet', appSkins: { chats: { label: 'OldChat' } } };
    const prop = await IDX.proposeAppTheme({
        target: 'chat',
        providerOpts: { packHint: 'arcane-parchment', includeStyled: true, includeDeep: true },
    });
    assert.equal(prop.ok, true);
    assert.ok(promptsSeen[0].includes('arcane-parchment'));
    const keys = prop.proposal.items.map(i => i.key || i.id);
    assert.ok(keys.includes('theme:pack'));
    assert.ok(keys.includes('theme:carrier'));
    assert.ok(keys.includes('theme:variants.jobs'));
    assert.ok(keys.includes('theme:terms.chats.encrypted'));
    assert.ok(!keys.includes('theme:era'), 'spoiler era must be dropped');
    assert.ok(!keys.includes('theme:customCss'), 'customCss must be ignored');

    const ap = await IDX.applyProposal(prop.proposal);
    assert.equal(ap.ok, true);
    assert.equal(m.appSkins.chats.label, 'Chirp');
    assert.equal(m.phoneTheme.pack, 'arcane-parchment');
    assert.equal(m.phoneTheme.carrier, 'AetherLine');
    assert.equal(m.phoneTheme.variants.jobs, 'guild-bounty');

    const un = await IDX.undoProposal(ap.undoId);
    assert.equal(un.ok, true);
    assert.equal(m.phoneTheme.carrier, 'OldNet');
    assert.equal(m.phoneTheme.pack, undefined);
    assert.equal(m.phoneTheme.appSkins?.chats?.label, 'OldChat');
    assert.equal(m.appSkins?.chats, undefined);

    // Card target via proposeSetupStep('apps') + undo removes/clears card file.
    const info = IDX.cardThemeInfo();
    const sProp = await IDX.proposeSetupStep('apps', {
        target: 'card',
        providerOpts: { includeStyled: true, includeDeep: false },
    });
    assert.equal(sProp.ok, true);
    assert.ok(sProp.proposal.items.some(i => (i.key || i.id) === 'theme:pack'));
    assert.ok(!sProp.proposal.items.some(i => (i.key || i.id) === 'theme:variants.jobs'));
    const sAp = await IDX.applySetupStep('apps', sProp.proposal);
    assert.equal(sAp.ok, true);
    const cardDoc = disk.getJson(info.file);
    assert.equal(cardDoc.pack, 'arcane-parchment');
    assert.equal(cardDoc.carrier, 'AetherLine');
    assert.equal(cardDoc.appSkins.chats.label, 'Chirp');
    const sUn = await IDX.undoProposal(sAp.undoId);
    assert.equal(sUn.ok, true);
    assert.ok(!disk.files.has(info.file) || !disk.getJson(info.file).pack);
});

/* ------------------------------------------------------------------ 5. Tokenization & Brand Propagation */
test('P6A: tokenization, externalFonts default ON, appLabel propagation, and appsSheet Brands line', async () => {
    const { m, s } = resetSt();
    const appsCssSrc = fs.readFileSync(path.join(REPO, 'src/phone-apps-css.js'), 'utf8');
    const phoneCssSrc = PHONE_CSS_FN();
    assert.ok(!appsCssSrc.includes('--qx-accent'), 'no --qx-accent typo in phone-apps-css.js');
    assert.ok(appsCssSrc.includes('qt-hold .75s'));
    assert.ok(/\.qa-btn\.is-ghost\{[^}]*var\(--qx-fg/.test(phoneCssSrc));
    const kit = kitCode('game');
    assert.ok(kit.css.includes('--phx-'));
    assert.ok(/\.btn\.ghost\{[^}]*var\(--/.test(kit.css));

    // Rename chats, news, and a spoiler-named mail + disabled forum + hidden jobs.
    m.cast.maya.secret = { names: ['Vespera'], revealed: false };
    m.world = { chatAppName: 'OldChatBrand' };
    await IDX.patchThemeLayer('chat', {
        pack: 'cyberpunk-terminal',
        customCss: '.qt-bubble { letter-spacing: 0.2px; }',
        appSkins: {
            chats: { label: 'Chirp', color: '#00cc88' },
            contacts: { color: '#ff4488' },
            news: { label: 'Spire Wire', color: '#3399ff' },
            mail: { label: 'VesperaMail' },
            forum: { label: 'HiddenForum' },
            jobs: { label: 'HiddenJobs', hidden: true },
        },
    });
    m.appProfiles = { forum: { disabled: true } };
    const sheet = IDX.appsSheet();
    assert.equal(sheet, 'Brands: chats="Chirp", news="Spire Wire"');

    // Render phone & inspect accents, variants, data-*, appLabel propagation, and srcdoc CSP/fonts.
    const e = IDX.rebuildEngine();
    const th = e.parseThread('[[PHONE:ALEX:WITH=MAYA]]\n[MAYA] [14:05] Hey there!\n[ALERT: news | Harbor gate closed]', '', { allowEmpty: true });
    assert.equal(th.messages.length, 2);
    const html = e.renderPhone(th, {
        interactive: true,
        extraFeeds: { news: [{ title: 'Harbor gate closed', body: 'Details inside.' }] },
        sharedUpdates: [{ id: 'news', label: 'News', unread: 1, seq: 1 }],
    });
    assert.ok(html.includes('data-pack="cyberpunk-terminal"'));
    assert.ok(html.includes('data-surface='));
    assert.ok(html.includes('data-bezel='));
    assert.ok(html.includes('data-icon-shape='));
    assert.ok(html.includes('data-bubble='));
    assert.ok(html.includes('data-launcher="folders"'));
    assert.ok(html.includes('data-variant="terminal"'));
    assert.ok(/data-screen="news-0" data-app="news"[^>]*--qa-accent:/.test(html));
    assert.ok(/data-screen="chats"[^>]*--qa-accent:#00cc88/.test(html));
    assert.ok(/data-screen="contacts"[^>]*--qa-accent:#ff4488/.test(html));
    assert.ok(html.includes('Chirp') && !html.includes('OldChatBrand'), 'renamed chats wins over W.chatAppName');
    assert.ok(html.includes('Spire Wire'));
    assert.ok(html.includes('<div class="qt-banner glass"><small>🔔 Spire Wire</small><div>Harbor gate closed</div></div>'), 'ALERT banner uses renamed appLabel');
    assert.ok(html.includes('🔔 Spire Wire · Harbor gate closed'), 'in-thread ALERT uses renamed appLabel');
    assert.ok(!html.includes('🔔 news'), 'no raw news label in ALERT');
    assert.ok(html.includes('data-share-label="Spire Wire"'));
    assert.ok(!html.includes('data-go="phxplot"'), 'phxplot removed from home screen');
    assert.ok(!html.includes('data-go="jobs"'), 'hidden app omitted from home screen');

    const targets = PT.shareSheetTargets(IDX.getThemeModel('alex').resolved, IDX.homeApps('alex'));
    assert.ok(targets.some(t => t.id === 'chats' && t.label === 'Chirp'));

    // externalFonts default ON (offline switch via false), frame-src 'none'-only CSP, scoped customCss, INTERNAL tokens.
    assert.equal(IDX.api.DEFAULTS.phoneLook.externalFonts, true);
    const docOn = e.buildSrcdoc('PHONE', html, 'popout');
    assert.ok(docOn.includes('fonts.googleapis.com'));
    assert.ok(docOn.includes('content="frame-src \'none\'"'));
    assert.ok(docOn.includes('<body class="qt-phone">'));
    assert.ok(docOn.includes('<style data-phx-custom>'));
    assert.ok(docOn.includes('.qt-phone .qt-bubble'));

    const internalHtml = e.expandInternal('[[INTERNAL:ALEX:CALM]]\nTHOUGHT: Quiet night.');
    assert.ok(internalHtml.includes('var(--phx-surface'));
    assert.ok(internalHtml.includes('var(--phx-font-body'));
    const intDocOn = e.buildSrcdoc('INTERNAL', internalHtml, 'int-1');
    assert.ok(intDocOn.includes('fonts.googleapis.com'));

    s.phoneLook.externalFonts = false;
    const eOff = IDX.rebuildEngine();
    const docOff = eOff.buildSrcdoc('PHONE', html, 'popout');
    assert.ok(!docOff.includes('fonts.googleapis.com'));
    const intDocOff = eOff.buildSrcdoc('INTERNAL', internalHtml, 'int-1');
    assert.ok(!intDocOff.includes('fonts.googleapis.com'));
});

/* ------------------------------------------------------------------ 6. OS Shell: Home, Widgets, NC/CC, Lock, Search */
test('P6A: status bar, dock, 5 widgets, 3 launcher modes, HOLD=750, and per-phone homeLayout', () => {
    const { m } = resetSt();
    assert.equal(PSH.FOLDER_HOLD_MS, 750);
    assert.ok(iframeMain.toString().includes('HOLD = 750'));

    // Status bar puts clock in left column before spacer and right icons.
    const sb = PSH.renderStatusBar({ time: '09:41', carrier: 'Spire', signal: 3, dnd: true, battery: 77, charging: true, interactive: true });
    assert.ok(sb.indexOf('qt-status-time') < sb.indexOf('qt-status-spacer'));
    assert.ok(sb.indexOf('qt-status-spacer') < sb.indexOf('qt-status-right'));
    assert.ok(sb.includes('data-status-dnd="1"'));
    assert.ok(sb.includes('⚡77%'));

    // 5 live widgets (photo-frame POV-gated; now-playing hidden when unset, shown when set).
    const baseWidgetArgs = {
        widgets: ['clock-weather', 'next-event', 'pinned-note', 'photo-frame', 'now-playing'],
        time: '09:41',
        dateText: 'Sol · Day 2',
        owner: { id: 'alex' },
        story: {
            clock: { day: 2, date: '2026-10-14' },
            weather: { units: 'C', week: [{ today: true, cond: 'rain', now: 59 }] },
            appSchedule: [
                { owner: 'bob', title: 'Bob Private', date: '2026-10-14' },
                { owner: 'alex', title: 'Harbor Briefing', date: '2026-10-15', time: '18:00' },
            ],
        },
        extraFeeds: {
            notes: [
                { title: 'Normal', body: 'Milk' },
                { title: 'SecretLocked', body: 'Nope', locked: true },
                { title: 'Pinned', body: 'Gate key in coat', pinned: true },
            ],
        },
        photoRoll: [
            { img: 'hid.png', caption: 'HiddenCap', hideFromMe: true },
            { img: 'lock.png', caption: 'LockedCap', locked: true },
            { img: 'blocked.png', caption: 'BlockedCap' },
            { img: 'ok.png', caption: 'Sunset Pier' },
        ],
        canSee: (ref, v) => v === 'alex' && ref !== 'blocked.png',
        photoUrl: img => `user/images/${img}`,
        device: {},
    };
    const w1 = PSH.renderHomeWidgets(baseWidgetArgs);
    assert.ok(w1.includes('data-widget="clock-weather"') && w1.includes('15°'));
    assert.ok(w1.includes('Harbor Briefing') && !w1.includes('Bob Private'));
    assert.ok(w1.includes('Gate key in coat') && !w1.includes('SecretLocked'));
    assert.ok(w1.includes('user/images/ok.png') && w1.includes('Sunset Pier'));
    assert.ok(!w1.includes('hid.png') && !w1.includes('lock.png') && !w1.includes('blocked.png'));
    assert.ok(!w1.includes('data-widget="now-playing"'));

    const w2 = PSH.renderHomeWidgets(Object.assign({}, baseWidgetArgs, { device: { nowPlaying: { title: 'Brass Nocturne', artist: 'K. Vale', playing: true } } }));
    assert.ok(w2.includes('data-widget="now-playing"') && w2.includes('Brass Nocturne'));

    // 3 launcher modes and dock capped at 5.
    const apps = IDX.homeApps('alex');
    for (const mode of ['folders', 'grid', 'list']) {
        const hs = PSH.renderHomeScreen({
            allApps: apps,
            layout: { launcher: mode, dock: ['chats', 'phone', 'browser', 'camera', 'news', 'mail'] },
            badgeInfo: () => ({ unread: 0, personal: 0, shared: 0 }),
            totalOf: () => 0,
            interactive: true,
        });
        assert.equal(hs.layout.launcher, mode);
        assert.equal(hs.layout.dock.length, 5);
        assert.ok(hs.paneHtml.includes(`qt-grid--${mode}`));
        assert.ok(hs.paneHtml.includes('data-edit-panel'));
        assert.ok(hs.dockHtml.includes('data-dock-bar'));
    }

    // Per-phone homeLayout with legacy fallback, resetHomeLayout variants, and ownerMatches() guard.
    m.homeLayout = ['news', 'chats'];
    assert.deepEqual(IDX.getHomeLayout('alex'), { items: ['news', 'chats'] });
    IDX.openPopout({ pov: 'alex', screen: 'apps' });
    sendPopMsg({ phx: 'homelayout', owner: 'BOB', patch: { launcher: 'list' } }); // wrong owner
    assert.equal(m.homeLayouts.alex, undefined);
    sendPopMsg({ phx: 'homelayout', owner: 'ALEX', patch: { launcher: 'list', dock: ['chats', 'news'] } });
    assert.equal(m.homeLayouts.alex.launcher, 'list');
    assert.deepEqual(IDX.getHomeLayout('maya'), { items: ['news', 'chats'] });

    IDX.resetHomeLayout('alex');
    assert.equal(m.homeLayouts.alex, undefined);
    assert.ok(m.homeLayout, 'legacy layout kept when resetting a single phone');
    IDX.closePopout();
    IDX.resetHomeLayout({ showApps: true });
    assert.equal(m.homeLayout, undefined);
    assert.equal(IDX.state.pop.screen, null);
});

test('P6A: NC/CC, lock screen (no April 1, custom calendar, passcode), and POV-scoped global search', () => {
    const { m } = resetSt();
    const theme = PT.resolveTheme({
        chat: {
            weekdays: ['Sol', 'Lun', 'Mar', 'Mer', 'Jov', 'Ven', 'Sat'],
            months: ['Frost', 'Thaw', 'Bloom', 'Rain', 'Sun', 'High', 'Gold', 'Reap', 'Mist', 'Ember', 'Dusk', 'Deep'],
            era: '4E',
            dateFormat: 'long',
            timeFormat: '12h',
            carrier: 'SpireTel',
        },
    }).theme;

    // No April 1 fallback when clock is unset.
    const lsUnset = PSH.renderLockScreen({ active: true, time: '9:41 AM', clock: {}, day: 3, carrier: 'SpireTel', theme });
    assert.ok(!lsUnset.includes('April 1'));
    assert.ok(lsUnset.includes('Mar · Day 3') && lsUnset.includes('4E'));

    // Custom month/weekday/era and 12h time format.
    const lsDated = PSH.renderLockScreen({
        active: true,
        time: PT.formatThemeTime('14:05', theme),
        clock: { date: '2026-10-14', day: 3 },
        carrier: 'SpireTel',
        notes: [{ id: 'm1', app: 'Chirp', title: 'Maya', text: 'Top secret rendezvous' }],
        device: { passcode: '4242', passcodeHint: 'Answer twice' },
        theme,
    });
    assert.ok(lsDated.includes('Ember') && lsDated.includes('4E') && lsDated.includes('2:05 PM'));
    assert.ok(!lsDated.includes('Top secret rendezvous'), 'passcode suppresses lock preview body');
    assert.ok(!lsDated.includes('4242'), 'raw passcode is not embedded in lock screen HTML');
    assert.ok(lsDated.includes('Answer twice'));

    // DND also suppresses preview body.
    const lsDnd = PSH.renderLockScreen({
        active: true,
        time: '09:00',
        notes: [{ id: 'm1', app: 'Chirp', title: 'Maya', text: 'Quiet preview' }],
        device: { dnd: true },
    });
    assert.ok(!lsDnd.includes('Quiet preview'));

    // NC separates Personal vs Shared world, dismiss persists & caps, Mark all read clears unread.
    const ncHtml = PSH.renderNotificationCenter({
        personal: [{ id: 'msg:1', app: 'Chirp', title: 'Maya', text: 'Ping', go: 'chat' }],
        shared: [{ id: 'shared:news:1', app: 'Spire Wire', title: 'Spire Wire', text: 'New edition', go: 'news', unread: 2 }],
        device: { battery: 73, signal: 3, dnd: false },
        carrier: 'SpireTel',
    });
    assert.ok(ncHtml.includes('data-nc-section="personal"') && ncHtml.includes('Personal'));
    assert.ok(ncHtml.includes('data-nc-section="shared"') && ncHtml.includes('Shared world'));
    assert.ok(ncHtml.includes('data-act="nc-markall"'));
    assert.ok(ncHtml.includes('data-cc-range="textSize"') && ncHtml.includes('data-cc-range="frost"'));

    m.publicFeeds = { news: [{ title: 'Headline', _seq: 1 }] };
    m.sharedSeq = { news: 1 };
    m.sharedSeen = { news: 0 };
    NOTIF.ensureNotifState(m, { mutate: true });
    IDX.openPopout({ pov: 'alex', screen: 'apps' });
    for (let i = 0; i < 210; i++) sendPopMsg({ phx: 'devicestate', owner: 'ALEX', dismissNotif: `n:${i}` });
    assert.equal(IDX.getDeviceState('alex').dismissed.length, PSH.MAX_DISMISSED);
    sendPopMsg({ phx: 'markallread', owner: 'BOB', includeShared: true }); // rejected
    assert.equal(m.sharedSeen.news, 0);
    sendPopMsg({ phx: 'markallread', owner: 'ALEX', includeShared: true });
    assert.equal(m.sharedSeen.news, 1);

    // POV-scoped global search.
    const idx = PSH.buildSearchIndex({
        ownerId: 'alex',
        th: {
            owner: { id: 'alex' },
            ckey: 'D:alex+maya',
            chat: { title: 'Maya', members: ['alex', 'maya'] },
            messages: [
                { kind: 'text', text: 'Meet at the lantern dock' },
                { kind: 'text', text: 'Hidden msg', hideFromMe: true },
            ],
        },
        history: [
            { ckey: 'D:bob+maya', members: ['bob', 'maya'], title: 'Bob', lines: [{ text: 'OtherPhoneSecret' }] },
            { ckey: 'D:nomembers', title: 'Unknown', lines: [{ text: 'MissingMembersLeak' }] },
            { ckey: 'D:alex+bob', members: ['alex', 'bob'], title: 'Bob', lines: [{ text: 'DeletedChatText' }] },
        ],
        hiddenChats: ['D:alex+bob'],
        extraFeeds: {
            notes: [
                { title: 'Grocery', body: 'Tea leaves' },
                { title: 'LockedNote', body: 'VaultCode', locked: true },
                { title: 'BobNote', body: 'BobOnly', owner: 'bob' },
                { title: 'SpoilerNote', body: 'Vespera is here' },
            ],
            mail: [{ subject: 'Invoice', from: 'Guild', body: 'Paid in full' }],
            news: [{ title: 'Festival Tonight', body: 'Lanterns afloat' }],
            forum: [{ title: 'Best tea stall', community: 'r/spire', body: 'Near pier 4' }],
        },
        photoRoll: [
            { img: 'ok.png', caption: 'Harbor lantern', narrativeNote: 'NEVER_LEAK_NARRATIVE', prompt: 'NEVER_LEAK_PROMPT' },
            { img: 'locked.png', caption: 'LockedPhotoCap', locked: true },
            { img: 'unseen.png', caption: 'UnseenPhotoCap', unseen: true },
            { img: 'denied.png', caption: 'DeniedPhotoCap' },
        ],
        canSee: ref => ref !== 'denied.png',
        hasSpoiler: t => /vespera/i.test(t),
    });
    assert.equal(PSH.searchPhoneIndex(idx, 'lantern').length, 3);
    assert.equal(PSH.searchPhoneIndex(idx, 'lantern', { kind: 'photos' }).length, 1);
    assert.equal(PSH.searchPhoneIndex(idx, 'invoice', { kind: 'mail' }).length, 1);
    assert.equal(PSH.searchPhoneIndex(idx, 'tea stall', { kind: 'forum' }).length, 1);
    for (const forbidden of [
        'Hidden msg', 'OtherPhoneSecret', 'MissingMembersLeak', 'DeletedChatText',
        'VaultCode', 'BobOnly', 'Vespera', 'NEVER_LEAK_NARRATIVE', 'NEVER_LEAK_PROMPT',
        'LockedPhotoCap', 'UnseenPhotoCap', 'DeniedPhotoCap',
    ]) {
        assert.equal(PSH.searchPhoneIndex(idx, forbidden).length, 0, `must not leak ${forbidden}`);
    }
});

/* ------------------------------------------------------------------ 7. Director, Settings, Device State, Audio, Pop-Out */
test('P6A: Director drawer, diegetic Settings, persistent deviceState + FX_TAGS, passcode unlock & author bypass', async () => {
    const { m } = resetSt();
    m.blocked = ['deleted_char']; // existing deleted-character blocklist must stay untouched
    m.events = [{ id: 'ev1', name: 'Storm Alert', type: 'manual', mode: 'ask', enabled: true, runs: 0 }];
    m.cast.ghost = { id: 'ghost', name: 'Ghost', hideFromMe: true };

    // Deterministic battery (no random 18-97% per render).
    const b1 = IDX.getDeviceState('alex').battery;
    const b2 = IDX.getDeviceState('alex').battery;
    assert.equal(b1, b2);
    assert.ok(b1 >= 0 && b1 <= 100);

    // syncDeviceFx covers all FX_TAGS.
    IDX.syncDeviceFx('alex', ['RAIN', 'LOWBATT', 'NOSIGNAL', 'BROKEN', 'LOCK']);
    let ds = IDX.getDeviceState('alex');
    assert.ok(ds.fx.includes('RAIN'));
    assert.ok(ds.battery <= 15);
    assert.equal(ds.signal, 0);
    assert.equal(ds.damage, 'broken');
    assert.equal(ds.locked, true);
    IDX.syncDeviceFx('alex', ['HACK', 'DEAD', 'SNOW', 'TEARS']);
    ds = IDX.getDeviceState('alex');
    assert.equal(ds.battery, 0);
    assert.equal(ds.damage, 'hacked');
    assert.ok(ds.fx.includes('SNOW') && ds.fx.includes('TEARS'));
    IDX.resetDeviceState('alex');
    IDX.syncDeviceFx('alex', ['GLITCH']);
    assert.equal(IDX.getDeviceState('alex').damage, 'glitch');
    IDX.resetDeviceState('alex');

    // Passcode lock: wrong code rejected in VM & on host; NC blocked while locked; right code unlocks; passcode stays out of prompts.
    IDX.setDeviceState('alex', { locked: true, passcode: '1337', passcodeHint: 'leet' });
    IDX.openPopout({ pov: 'alex', screen: 'phxsettings' });
    const host = docObj.getElementById('phx-popout');
    assert.equal(host.getAttribute('data-pop-locked'), '1');
    const bypassBtn = host.querySelector('.phx-pop-menu [data-pop="unlock-bypass"]');
    assert.equal(bypassBtn.hidden, false);

    // Host rejects wrong owner, wrong passcode, and passcode wipe while locked.
    sendPopMsg({ phx: 'devicestate', owner: 'BOB', patch: { dnd: true } });
    assert.equal(IDX.getDeviceState('alex').dnd, false);
    sendPopMsg({ phx: 'devicestate', owner: 'ALEX', patch: { locked: false }, code: '0000' });
    assert.equal(IDX.getDeviceState('alex').locked, true);
    sendPopMsg({ phx: 'setting', owner: 'ALEX', key: 'device.passcode', value: '' });
    assert.equal(IDX.getDeviceState('alex').passcode, '1337');

    // Passcode never appears in castSheet / appsSheet / injection.
    IDX.updateInjection();
    assert.ok(!IDX.api.E().castSheet().includes('1337'));
    assert.ok(!IDX.appsSheet().includes('1337'));
    assert.ok(!String(IDX.state.injectionText || '').includes('1337'));

    // VM lock screen + Web Audio gating (default OFF, gated on sounds === true && !dnd && gesture).
    const e = IDX.api.E();
    const th = e.parseThread('[[PHONE:ALEX:WITH=MAYA]]\n[MAYA] [10:00] Hello', '', { allowEmpty: true });
    assert.equal(th.messages.length, 1);
    const lockedHtml = e.renderPhone(th, {
        interactive: true,
        deviceState: IDX.getDeviceState('alex'),
        startScreen: 'apps',
    });
    let oscCount = 0;
    class FakeAudioContext {
        constructor() { this.currentTime = 0; this.state = 'running'; this.destination = {}; }
        createOscillator() { oscCount++; return { type: '', frequency: { setValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
        createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    }
    assert.equal(IDX.api.DEFAULTS.phoneLook.sounds, false);
    const vmOff = runIframeVm(lockedHtml, { phx: { sounds: false }, AudioContext: FakeAudioContext });
    vmOff.root.querySelector('[data-act="cc"]').click({ isTrusted: true });
    assert.equal(oscCount, 0, 'sounds default OFF produces zero oscillators');

    const vmOn = runIframeVm(lockedHtml, { phx: { sounds: true }, AudioContext: FakeAudioContext });
    // NC blocked while locked with passcode.
    vmOn.root.querySelector('.qt-status-left[data-act="nc"]').click({ isTrusted: true });
    assert.equal(vmOn.root.querySelector('.qt-nc').classList.contains('is-on'), false);
    // Untrusted click before gesture does not play audio; test with fresh VM.
    const vmNoGest = runIframeVm(lockedHtml, { phx: { sounds: true }, AudioContext: FakeAudioContext });
    vmNoGest.root.querySelector('[data-act="cc"]').click({ isTrusted: false });
    assert.equal(oscCount, 0, 'untrusted event does not trigger audio');
    // Trusted click on CC plays sound; wrong passcode fails; right passcode unlocks and posts code.
    vmOn.root.querySelector('[data-act="cc"]').click({ isTrusted: true });
    assert.ok(oscCount > 0, 'trusted click with sounds=true plays tone');
    const pin = vmOn.root.querySelector('[data-lock-input]');
    pin.value = '9999';
    vmOn.root.querySelector('[data-act="unlock"]').click({ isTrusted: true });
    assert.equal(vmOn.root.querySelector('[data-lock-err]').textContent, 'Wrong passcode');
    assert.ok(!vmOn.posted.some(p => p.phx === 'devicestate' && p.patch?.locked === false));
    pin.value = '1337';
    vmOn.root.querySelector('[data-act="unlock"]').click({ isTrusted: true });
    assert.ok(vmOn.posted.some(p => p.phx === 'devicestate' && p.patch?.locked === false && p.code === '1337'));
    assert.ok(vmOn.root.querySelector('.qt-screen[data-screen="apps"]').classList.contains('is-active'));

    // DND silences audio.
    const beforeDnd = oscCount;
    const dndHtml = e.renderPhone(th, { interactive: true, deviceState: { dnd: true }, startScreen: 'apps' });
    const vmDnd = runIframeVm(dndHtml, { phx: { sounds: true }, AudioContext: FakeAudioContext });
    vmDnd.root.querySelector('[data-act="cc"]').click({ isTrusted: true });
    assert.equal(oscCount, beforeDnd, 'DND silences Web Audio');

    // Author bypass unlocks in pop-out chrome.
    bypassBtn.click();
    assert.equal(IDX.getDeviceState('alex').locked, false);
    assert.equal(host.getAttribute('data-pop-locked'), '0');

    // Diegetic Settings: no author-only AI/extension/delete rows, discreet Open Studio, per-phone blocked list.
    IDX.openPopout({ pov: 'alex', screen: 'phxsettings' });
    const frameDoc = host.querySelector('iframe.phx-pop-frame').srcdoc;
    assert.ok(frameDoc.includes('Open Studio'));
    assert.ok(!frameDoc.includes('data-set="ai.replies"'));
    assert.ok(!frameDoc.includes('data-set="story.queue"'));
    assert.ok(!frameDoc.includes('data-a="delete"'));
    assert.ok(!frameDoc.includes('value="ghost"'), 'hideFromMe contact omitted from block picker');
    sendPopMsg({ phx: 'setting', owner: 'ALEX', key: 'device.blockAdd', value: 'bob' });
    assert.deepEqual(IDX.getDeviceState('alex').blocked, ['bob']);
    assert.deepEqual(m.blocked, ['deleted_char'], 'm.blocked array preserved');
    sendPopMsg({ phx: 'setaction', owner: 'ALEX', a: 'unblock:bob' });
    assert.deepEqual(IDX.getDeviceState('alex').blocked, []);

    // Director drawer (via openPopout screen: 'phxplot' and toggleDirectorDrawer) + working plot action.
    IDX.openPopout({ pov: 'alex', screen: 'phxplot' });
    assert.equal(IDX.state.directorOpen, true);
    assert.equal(host.getAttribute('data-pop-director-open'), '1');
    const drawer = host.querySelector('[data-pop-director]');
    assert.equal(drawer.hidden, false);
    drawer.querySelector('[data-pop-dir-tab="ev"]').click();
    assert.ok(drawer.textContent.includes('Storm Alert'));
    drawer.querySelector('[data-pop-plot="toggle"][data-id="ev1"]').click();
    await Promise.resolve();
    assert.equal(m.events[0].enabled, false);
    assert.equal(IDX.state.directorOpen, true);
    docObj.dispatch('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(IDX.state.directorOpen, false);
});

test('P6A: popMode (float/compact/docked) and optional keyboard shortcut parser/handler', () => {
    const { s } = resetSt();
    assert.equal(IDX.api.DEFAULTS.phoneLook.popMode, 'float');
    assert.equal(IDX.api.DEFAULTS.phoneLook.shortcut, '');

    // parseShortcut & matchesShortcut.
    assert.equal(PSH.parseShortcut(''), null);
    assert.equal(PSH.parseShortcut('p'), null, 'bare key rejected');
    assert.equal(PSH.parseShortcut('Shift+P'), null, 'shift-only rejected');
    assert.deepEqual(PSH.parseShortcut('Alt+P'), { ctrl: false, alt: true, shift: false, meta: false, key: 'p', label: 'Alt+P' });
    assert.equal(PSH.parseShortcut('Ctrl+Shift+P').label, 'Ctrl+Shift+P');
    assert.equal(PSH.parseShortcut('F9').label, 'F9');
    assert.equal(PSH.matchesShortcut({ key: 'p', altKey: true }, 'Alt+P'), true);
    assert.equal(PSH.matchesShortcut({ key: 'π', code: 'KeyP', altKey: true }, 'Alt+P'), true);
    assert.equal(PSH.matchesShortcut({ key: 'p', altKey: true, repeat: true }, 'Alt+P'), false);
    for (const target of [
        { tagName: 'INPUT' },
        { tagName: 'TEXTAREA' },
        { tagName: 'SELECT' },
        { tagName: 'DIV', isContentEditable: true },
        { tagName: 'DIV', contentEditable: 'true' },
    ]) {
        assert.equal(PSH.matchesShortcut({ key: 'p', altKey: true, target }, 'Alt+P'), false);
    }

    // Document keydown handler toggles pop-out and honors s.enabled === false & editable targets.
    s.phoneLook.shortcut = 'Alt+P';
    s.enabled = false;
    docObj.dispatch('keydown', { key: 'p', altKey: true, target: { tagName: 'DIV' }, preventDefault() {} });
    assert.equal(docObj.getElementById('phx-popout'), null);

    s.enabled = true;
    docObj.dispatch('keydown', { key: 'p', altKey: true, target: { tagName: 'INPUT' }, preventDefault() {} });
    assert.equal(docObj.getElementById('phx-popout'), null);

    let prevented = false;
    docObj.dispatch('keydown', { key: 'p', altKey: true, target: { tagName: 'DIV' }, preventDefault() { prevented = true; } });
    const host = docObj.getElementById('phx-popout');
    assert.ok(host && host.classList.contains('is-open') && prevented);

    // Cycle popMode via button and setPopMode.
    assert.equal(host.getAttribute('data-pop-mode'), 'float');
    host.querySelector('[data-pop="mode"]').click();
    assert.equal(host.getAttribute('data-pop-mode'), 'compact');
    assert.ok(host.classList.contains('is-compact'));
    host.querySelector('[data-pop="mode"]').click();
    assert.equal(host.getAttribute('data-pop-mode'), 'docked');
    assert.ok(host.classList.contains('is-docked'));
    assert.equal(host.style.left, '');
    assert.equal(host.style.top, '');
    assert.equal(IDX.setPopMode('bogus'), 'float');
    assert.equal(host.getAttribute('data-pop-mode'), 'float');

    // Second shortcut press closes pop-out.
    docObj.dispatch('keydown', { key: 'p', altKey: true, target: { tagName: 'DIV' }, preventDefault() {} });
    assert.equal(host.classList.contains('is-open'), false);
});

test('P6A: card reset, saveAppProfile hidden sync, homeApps/appProfiles, preview resolveIcon, and runtime shell interactions', async () => {
    const { m, disk } = resetSt();
    const info = IDX.cardThemeInfo();

    // homeApps exposes chats, contacts, phxsettings and omits phxplot; appProfiles(ownerId) stays synced.
    const ids = IDX.homeApps().map(a => a.id);
    assert.ok(ids.includes('chats') && ids.includes('contacts') && ids.includes('phxsettings'));
    assert.ok(!ids.includes('phxplot'));
    await IDX.setThemeField('phone', 'appSkins.chats.label', 'MayaTalk', { ownerId: 'maya' });
    assert.equal(IDX.appProfiles('maya').find(p => p.id === 'chats').label, 'MayaTalk');
    assert.equal(IDX.appProfiles('alex').find(p => p.id === 'chats').label, 'Messages');

    // saveAppProfile handles hidden boolean (including unhiding a card-hidden app) and clears shadowed m.phoneTheme.appSkins.
    await IDX.setThemeField('card', 'appSkins.news.hidden', true);
    assert.equal(IDX.homeApps('alex').find(a => a.id === 'news').hidden, true);
    m.phoneTheme = { appSkins: { news: { label: 'ShadowNews' } } };
    IDX.saveAppProfile('news', { hidden: false, label: 'Daily' });
    assert.equal(m.appSkins.news.hidden, false);
    assert.equal(m.appSkins.news.label, 'Daily');
    assert.equal(m.phoneTheme, null);
    assert.equal(IDX.homeApps('alex').find(a => a.id === 'news').hidden, false);

    // resetThemeLayer('card') deletes the active card theme file.
    const del = await IDX.resetThemeLayer('card');
    assert.equal(del.ok, true);
    assert.equal(del.deleted, true);
    assert.equal(disk.files.has(info.file), false);

    // buildThemePreviewDoc resolveIcon resolves safe raster URLs and drops unsafe ones.
    const prevDoc = IDX.buildThemePreviewDoc({
        theme: { appSkins: { chats: { iconImage: 'img_11111111' }, news: { iconImage: 'img_99999999' } } },
        resolveIcon: ref => (ref === 'img_11111111' ? PNG_1X1 : 'javascript:alert(1)'),
        screen: 'home',
    });
    assert.ok(prevDoc.includes(PNG_1X1));
    assert.ok(!prevDoc.includes('javascript:'));

    // iframeMain VM: icon error fallback, global search (XSS-safe textContent + tap-to-open), NC dismiss/markall, CC toggles/range/lock, home edit/dock cap.
    await IDX.setThemeField('chat', 'appSkins.chats.iconImage', PNG_1X1);
    const e = IDX.rebuildEngine();
    const th = e.parseThread('[[PHONE:ALEX:WITH=MAYA]]\n[MAYA] [11:00] Check <img src=x> lantern', '', { allowEmpty: true });
    assert.equal(th.messages.length, 1);
    const html = e.renderPhone(th, {
        interactive: true,
        startScreen: 'apps',
        extraFeeds: { notes: [{ title: 'Dock map', body: 'Lantern pier 2' }] },
        sharedUpdates: [{ id: 'news', label: 'News', unread: 1, seq: 1 }],
    });
    const run = runIframeVm(html);

    // Broken custom icon hides via capture-phase error listener (emoji fallback stays visible).
    const iconImg = run.root.querySelector('img[data-icon-img]');
    assert.ok(iconImg);
    iconImg.dispatchEvent('error', { bubbles: false });
    assert.equal(iconImg.hidden, true);
    assert.equal(iconImg.style.display, 'none');

    // Global search populates rows via textContent and navigates on click.
    const gs = run.root.querySelector('[data-gsearch]');
    gs.value = 'lantern';
    gs.dispatchEvent('input');
    const out = run.root.querySelector('[data-gsearch-out]');
    const rows = out.querySelectorAll('.qt-gs-row');
    assert.ok(rows.length >= 2);
    assert.equal(out.querySelectorAll('img').length, 0, 'search snippets must not inject HTML');
    rows[0].click();
    assert.ok(run.root.querySelector('.qt-screen[data-screen="chat"]').classList.contains('is-active'));

    // NC dismiss and mark all read.
    const disBtn = run.root.querySelector('[data-act="nc-dismiss"]');
    assert.ok(disBtn);
    const nid = disBtn.dataset.nid;
    disBtn.click();
    assert.ok(run.posted.some(p => p.phx === 'devicestate' && p.dismissNotif === nid));
    run.root.querySelector('[data-act="nc-markall"]').click();
    assert.ok(run.posted.some(p => p.phx === 'markallread' && p.includeShared === true));
    assert.equal(run.root.querySelector('.qt-nc-empty').hidden, false);

    // CC slider, toggle, and lock.
    const range = run.root.querySelector('[data-cc-range="textSize"]');
    range.value = '1.3';
    range.dispatchEvent('change');
    assert.ok(run.posted.some(p => p.phx === 'setting' && p.key === 'phoneLook.textSize' && p.value === 1.3));
    run.root.querySelector('[data-act="cc-toggle"][data-k="airplane"]').click();
    assert.ok(run.posted.some(p => p.phx === 'devicestate' && p.patch?.airplane === true));
    run.root.querySelector('[data-act="cc-lock"]').click();
    assert.ok(run.posted.some(p => p.phx === 'devicestate' && p.patch?.locked === true));
    assert.ok(run.root.querySelector('.qt-screen[data-screen="lock"]').classList.contains('is-active'));

    // Home edit is blocked while locked; unlock first, then test panel & dock max-5 enforcement.
    run.root.querySelector('[data-act="home-edit"]').click();
    const panel = run.root.querySelector('[data-edit-panel]');
    assert.equal(panel.hidden, true);
    run.root.querySelector('[data-act="unlock"]').click();
    run.root.querySelector('[data-act="home-edit"]').click();
    assert.equal(panel.hidden, false);
    panel.querySelector('[data-act="home-dock"][data-app="news"]').click(); // 4 -> 5
    assert.equal(JSON.parse(panel.dataset.dock).length, 5);
    panel.querySelector('[data-act="home-dock"][data-app="mail"]').click(); // capped at 5
    assert.equal(JSON.parse(panel.dataset.dock).length, 5);
});

/* ------------------------------------------------------------------ 8. P6A-1A Regression Tests (T1–T8) */
test('P6A-1A T1: sanitizeCustomCss bypasses, ReDoS, escapes, scoping, output cap, and stacked >16KB CSS', () => {
    resetSt();
    const evil = [
        '.decoy { --a: no-repeat; background: var(--a, "a\\url(data:image/png;base64,AA==)") u\\rl("https://evil.example/x.png"); }',
        '.decoy2::before { content: "a\\url(data:image/png;base64,AA==)" u\\rl("https://evil.example/y.png"); }',
        '.decoy3 { background: var(--a, "a\\image-set(data:image/png;base64,AA==)") image-\\set("https://evil.example/z.png" 1x); }',
        '.fns { background: src("https://evil.example/s.png"); background-image: image("https://evil.example/i.png"); mask-image: cross-fade(url("https://evil.example/c.png"), red); }',
        '.fns2 { background: -webkit-cross-fade(url("https://evil.example/cf.png"), red, 50%); }',
        '.iset-bad { background: -webkit-image-set("https://evil.example/w.png" 1x); background-image: -moz-image-set("https://evil.example/m.png" 1x); border-image: -o-image-set("https://evil.example/o.png" 1x); mask-image: -ms-image-set("https://evil.example/ms.png" 1x); }',
        `.iset-ok { background-image: -webkit-image-set(url("${PNG_1X1}") 1x); }`,
        '.attr-bad { background: attr(data-bg url); content: attr(href url, "x"); }',
        '.attr-ok::after { content: attr(data-url); }',
        `.flt { filter: url(#svg); backdrop-filter: url("https://evil.example/f.svg#a"); -webkit-filter: url("${PNG_1X1}"); }`,
        '.flt-ok { filter: blur(4px); }',
        '.split { background: u/*x*/rl("https://evil.example/sp.png"); }',
        '.nul { background: u\u0000rl("https://evil.example/nu.png"); }',
        '.pos { --p: fixed; position: var(--p); }',
        '.pos2 { position: fixed ! important; }',
        '.pos3 { position: f\\ixed; }',
        '.pos-ok { position: sticky ! important; }',
        '.qt-phone ~ div { color: red; }',
        '.qt-phone + div { color: red; }',
        '.qt-phone.dark ~ div { color: red; }',
        'body ~ div { color: red; }',
        '~ div { color: red; }',
        '+ div { color: red; }',
        '.qt-phone .inner ~ .sib { color: green; }',
        'html > body .nested { color: blue; }',
        'html > body.lit { color: navy; }',
        'html > .child { color: teal; }',
        ':is(.a, .b), :where(.c, .d), :not(.e, .f), [data-k="a,b"] { gap: 2px; }',
        '@layer base { .l { color: red; } }',
        '@property --x { syntax: "*"; inherits: false; }',
        '@scope (.a) { .b { color: red; } }',
        '@container (min-width: 300px) { .cq { padding: 3px; } }',
        '@supports (background: src("https://evil.example/sup.png")) { .s { color: red; } }',
        '@supports (background: image("https://evil.example/sup2.png")) { .s2 { color: red; } }',
        '@supports (background: attr(data-x url)) { .s3 { color: red; } }',
        '@font-face { font-family: "Good2"; src: local(Open Sans), local("Georgia"); }',
        '@font-face { font-family: "BadSrc"; src: src("https://evil.example/f.woff2"); }',
    ].join('\n');
    const res = PT.sanitizeCustomCss(evil);
    assert.ok(!/evil\.example|url\(#svg\)|attr\(data-bg|attr\(href|@layer|@property|@scope|BadSrc/i.test(res.css), res.css);
    assert.ok(!/position\s*:\s*(?:var\(|fixed|f\\ixed)/i.test(res.css), res.css);
    assert.ok(!/filter\s*:\s*url\(/i.test(res.css), res.css);
    assert.ok(!/\.qt-phone(?:\.dark)?\s*[+~]/.test(res.css), res.css);
    assert.ok(res.css.includes(`-webkit-image-set(url("${PNG_1X1}") 1x)`));
    assert.ok(res.css.includes('attr(data-url)'));
    assert.ok(res.css.includes('filter:blur(4px)'));
    assert.ok(res.css.includes('position:sticky ! important'));
    assert.ok(res.css.includes('.qt-phone .inner ~ .sib'));
    assert.ok(res.css.includes('.qt-phone .nested') && !res.css.includes('.qt-phone > body'));
    assert.ok(res.css.includes('.qt-phone.lit'));
    assert.ok(res.css.includes('.qt-phone > .child'));
    assert.ok(res.css.includes('.qt-phone :is(.a, .b)'));
    assert.ok(res.css.includes('.qt-phone :where(.c, .d)'));
    assert.ok(res.css.includes('.qt-phone :not(.e, .f)'));
    assert.ok(res.css.includes('.qt-phone [data-k="a,b"]'));
    assert.ok(res.css.includes('@container (min-width: 300px){.qt-phone .cq{padding:3px}}'));
    assert.ok(res.css.includes('local(Open Sans)'));

    // Unquoted backslash escapes: trailing `\` and `\"/*"` comment injection.
    const escBrace = PT.sanitizeCustomCss('.a{--x:foo\\} .b{color:red}');
    assert.ok(!escBrace.css.includes('foo\\}'), escBrace.css);
    const escTrail = PT.sanitizeCustomCss('.a{--x:foo\\ } .b{color:red}');
    assert.ok(!escTrail.css.includes('foo\\'), escTrail.css);
    assert.ok(escTrail.css.includes('.qt-phone .b{color:red}'));
    const escComment = PT.sanitizeCustomCss('.a{--x:\\"/*"} .b{color:red}');
    assert.ok(!escComment.css.includes('/*'), escComment.css);

    // @font-face local() ReDoS stays fast.
    const t0 = Date.now();
    const redos = PT.sanitizeCustomCss(`@font-face{font-family:x;src:local(${' '.repeat(16000)}!)}`);
    assert.ok(Date.now() - t0 < 500, 'font-face local() must not catastrophically backtrack');
    assert.equal(redos.css, '');

    // UTF-8 surrogate pair and dangling escape truncation.
    const sur = PT.sanitizeCustomCss(`.a{content:"${'😀'.repeat(30)}"}`, { maxBytes: 64 });
    assert.ok(!/[\uD800-\uDFFF]/.test(sur.css.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')));
    const truncEsc = PT.sanitizeCustomCss(`.a{--x:${'a'.repeat(55)}\\2022}`, { maxBytes: 64 });
    assert.ok(!truncEsc.css.includes('\\'), truncEsc.css);

    // Output expansion cap (idempotent on re-sanitization).
    const expanded = PT.sanitizeCustomCss(Array.from({ length: 500 }, () => 'a').join(',') + '{color:red}', { maxBytes: 1024 });
    assert.ok(Buffer.byteLength(expanded.css, 'utf8') <= 1024);
    assert.equal(PT.sanitizeCustomCss(expanded.css, { maxBytes: 1024 }).css, expanded.css);
    const manyRules = PT.sanitizeCustomCss('a{color:red}\n'.repeat(1200));
    assert.ok(Buffer.byteLength(manyRules.css, 'utf8') <= PT.MAX_CUSTOM_CSS_BYTES);
    assert.equal(PT.sanitizeCustomCss(manyRules.css).css, manyRules.css);

    // Stacked 4 layers > 16 KB survive in resolveTheme, buildThemePreviewDoc, and engine.buildSrcdoc.
    const mkLayerCss = tag => Array.from({ length: 400 }, (_, i) => `.${tag}-${String(i).padStart(3, '0')}{margin:${i % 9}px}`).join('\n');
    const gCss = mkLayerCss('glb');
    const cCss = mkLayerCss('crd');
    const chCss = mkLayerCss('cht');
    const pCss = mkLayerCss('phn') + '\n.phn-final{opacity:0.95}';
    const stacked = PT.resolveTheme({
        global: { customCss: gCss },
        card: { customCss: cCss },
        chat: { customCss: chCss },
        phone: { customCss: pCss },
    });
    assert.ok(Buffer.byteLength(stacked.customCss, 'utf8') > PT.MAX_CUSTOM_CSS_BYTES * 2);
    const pv = PT.buildThemePreviewDoc({ theme: stacked });
    assert.ok(pv.includes('.qt-phone .phn-final{opacity:0.95}'), 'preview must preserve narrowest stacked CSS');
    const srcdoc = IDX.api.E().buildSrcdoc('PHONE', '<div></div>', 'f1', { theme: stacked });
    assert.ok(srcdoc.includes('.qt-phone .phn-final{opacity:0.95}'), 'buildSrcdoc must preserve narrowest stacked CSS');

    // Export of stacked > 16 KB prioritizes narrowest layers and warns.
    IDX.rawSettings().phoneTheme = { customCss: gCss };
    IDX.state.memory.mem.phoneTheme = { customCss: chCss };
    IDX.state.memory.mem.phoneThemes = { maya: { customCss: pCss } };
    const exp = IDX.exportThemePack({ scope: 'resolved', ownerId: 'maya' });
    assert.equal(exp.ok, true);
    assert.ok(exp.pack.theme.customCss.includes('.phn-final'));
    assert.ok(exp.warnings.some(w => /Stacked custom CSS exceeded/i.test(w)));
    assert.ok(Buffer.byteLength(exp.pack.theme.customCss, 'utf8') <= PT.MAX_CUSTOM_CSS_BYTES);
});

test('P6A-1A T2: prototype-key safety (toString/valueOf/constructor/prototype/own __proto__), dotted paths, ownerId', async () => {
    const { m } = resetSt();
    const origToStringName = Object.prototype.toString.name;
    const origValueOfName = Object.prototype.valueOf.name;

    const imp = await IDX.importThemePack(JSON.stringify({
        schema: PT.THEME_PACK_SCHEMA,
        theme: {
            terms: { toString: { name: 'boom', length: '9' }, valueOf: { name: 'v' }, constructor: { a: 'x' }, prototype: { a: 'y' } },
            appSkins: { toString: { label: 'TS' }, valueOf: { label: 'VO' }, constructor: { label: 'C' }, prototype: { label: 'P' } },
        },
    }), { scope: 'chat' });
    assert.equal(imp.ok, true);
    assert.equal(Object.prototype.toString.name, origToStringName);
    assert.equal(Object.prototype.valueOf.name, origValueOfName);
    assert.equal(Object.prototype.toString.label, undefined);
    assert.equal(Object.prototype.valueOf.label, undefined);
    const story = IDX.buildStory();
    assert.equal(story.theme.theme.terms.toString.name, 'boom');
    assert.equal(story.appSkins.toString.label, 'TS');
    assert.equal(Object.prototype.hasOwnProperty.call(story.theme.theme.terms, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(story.theme.theme.terms, 'prototype'), false);

    // readChatLegacySkins with toString in m.appSkins and m.appProfiles.
    m.appProfiles = { toString: { label: 'P1' } };
    m.appSkins = { toString: { label: 'S1' } };
    assert.equal(IDX.getThemeModel('').resolved.appSkins.toString.label, 'S1');
    assert.equal(Object.prototype.toString.label, undefined);

    // Own __proto__ must not trigger setter or turn patch non-plain.
    const protoPatch = JSON.parse('{"__proto__":{"polluted":true},"carrier":"SafeNet"}');
    const pr = await IDX.patchThemeLayer('chat', protoPatch);
    assert.equal(pr.ok, true);
    assert.equal(m.phoneTheme.carrier, 'SafeNet');
    assert.equal(({}).polluted, undefined);

    const rProto = PT.resolveTheme({
        appSkins: JSON.parse('{"chats":{"__proto__":{"polluted":true},"label":"Ok"}}'),
        phoneLook: JSON.parse('{"__proto__":{"polluted":true},"frost":0.4}'),
    });
    assert.equal(rProto.appSkins.chats.label, 'Ok');
    assert.equal(rProto.cssVars['--phx-frost'], '0.4');
    assert.equal(({}).polluted, undefined);

    const prov = AIP.getThemeProposeProvider();
    const pItems = prov.parseItems(JSON.parse('{"theme":{"__proto__":{"polluted":true},"carrier":"ProtoOk"}}'), { m, opts: {} });
    assert.ok(pItems.some(i => i.key === 'theme:carrier' && i.proposed === 'ProtoOk'));
    assert.equal(({}).polluted, undefined);

    // Empty path segments rejected; ownerId '__proto__' rejected before slugging.
    assert.equal(PT.patchFromPath('.appSkins.chats.label', 'X'), null);
    assert.equal(PT.patchFromPath('palette..accent', '#fff'), null);
    assert.equal(PT.patchFromPath('carrier.', 'X'), null);
    for (const badOwner of ['__proto__', 'constructor', 'prototype']) {
        const res = await IDX.patchThemeLayer('phone', { carrier: 'Nope' }, { ownerId: badOwner });
        assert.equal(res.ok, false);
    }
    assert.equal(m.phoneThemes.proto, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(m.phoneThemes, '__proto__'), false);
});

test('P6A-1A T3: iconImage URL/encoding/scope safety, global stripping, MediaLibrary gating, and preview origin/CSP', async () => {
    const { m } = resetSt();
    const origin = 'http://127.0.0.1:8000';
    m.cast.maya.secret = { names: ['Vespera'], revealed: false };
    m.cast.ghost = { id: 'ghost', name: 'Élodie', handle: 'Wraith', aliases: ['Silencer'], hideFromMe: true };

    // MAX_ICON_DATA_BYTES boundary & unsafe URL variants.
    const prefix = 'data:image/png;base64,';
    const exactOk = prefix + 'A'.repeat(PT.MAX_ICON_DATA_BYTES - prefix.length);
    const overMax = prefix + 'A'.repeat(PT.MAX_ICON_DATA_BYTES - prefix.length + 1);
    assert.equal(PT.isSafeLocalRasterUrl(exactOk, { origin }), true);
    assert.equal(PT.isSafeLocalRasterUrl(overMax, { origin }), false);
    for (const bad of [
        'user/images/%2e%2e/secret.png',
        'user\\images\\a.png',
        `${origin}//proxy/a.png`,
        `${origin}/user//images/a.png`,
        'http://user:pass@127.0.0.1:8000/user/images/a.png',
        '/thumbnail?type=avatar&file=a.png&file=b.png',
        '/thumbnail?type=avatar&type=persona&file=a.png',
        '/thumbnail?type=evil&file=a.png',
        '/thumbnail?file=a.png',
        '/thumbnail?type=avatar&file=a.svg',
    ]) {
        assert.equal(PT.isSafeLocalRasterUrl(bad, { origin }), false, `must reject ${bad}`);
    }
    assert.equal(PT.isSafeLocalRasterUrl('/thumbnail?type=avatar&file=a.png', { origin }), true);
    assert.equal(PT.isSafeLocalRasterUrl('/thumbnail?type=persona&file=a.png', { origin }), true);
    assert.equal(PT.isSafeLocalRasterUrl('/thumbnail?type=bg&file=a.png', { origin }), true);

    // Percent-encoded and legacy PhoneSim_* folders fail closed in isChatScopedIconImage.
    assert.equal(PT.isChatScopedIconImage('user/images/PhoneSim%5Fchat%5Fabc/x.png'), true);
    assert.equal(PT.isChatScopedIconImage('user/images/PhoneSim_oldchat_alice/x.png'), true);
    assert.equal(PT.isChatScopedIconImage('user/images/PhoneSim_library_evil/x.png'), true);
    assert.equal(PT.isChatScopedIconImage('user/images/%E0%A4%A.png'), true);
    assert.equal(PT.isChatScopedIconImage('user/images/PhoneSim_library/x.png'), false);

    // Real MediaLibrary item shapes (scope: 'story', assetScope: 'library', circuit: 'library', desc/tags/narrativeNote).
    const libIcon = {
        assetId: 'img_aaaa1111', id: 'ui-chirp', kind: 'icon', bucket: 'ui',
        scope: 'story', assetScope: 'library', circuit: 'library',
        folder: 'PhoneSim_library', file: 'chirp.png', label: '',
        desc: 'clean brass bird', key: '/user/images/PhoneSim_library/chirp.png',
        url: '/user/images/PhoneSim_library/chirp.png',
    };
    const charByUrl = {
        assetId: 'img_bbbb2222', id: 'char-pic', kind: 'photo', bucket: 'char',
        scope: 'story', assetScope: 'library', circuit: 'library',
        folder: 'PhoneSim_library', file: 'face.png',
        key: '/user/images/PhoneSim_library/face.png', url: '/user/images/PhoneSim_library/face.png',
    };
    const descSpoiler = {
        assetId: 'img_cccc3333', id: 'ui-crest', kind: 'icon', bucket: 'ui',
        scope: 'story', assetScope: 'library', circuit: 'library',
        folder: 'PhoneSim_library', file: 'crest.png', label: '',
        desc: 'seal of Vespera', key: '/user/images/PhoneSim_library/crest.png',
        url: '/user/images/PhoneSim_library/crest.png',
    };
    const ghostOwned = {
        assetId: 'img_dddd4444', id: 'ui-mask', kind: 'icon', bucket: 'ui',
        scope: 'story', assetScope: 'library', circuit: 'library', owner: 'ghost',
        folder: 'PhoneSim_library', file: 'mask.png',
        key: '/user/images/PhoneSim_library/mask.png', url: '/user/images/PhoneSim_library/mask.png',
    };
    const otherCircuit = {
        assetId: 'img_eeee5555', kind: 'icon', bucket: 'ui', circuit: 'other',
        key: '/user/images/PhoneSim_library/o.png', url: '/user/images/PhoneSim_library/o.png',
    };
    const hiddenUrlItem = {
        kind: 'icon', bucket: 'ui', hidden: true, circuit: 'library',
        key: '/user/images/PhoneSim_library/hid.png', url: '/user/images/PhoneSim_library/hid.png',
    };
    const lockedItem = {
        assetId: 'img_ffff6666', kind: 'icon', bucket: 'ui', circuit: 'library', revealState: 'locked',
        key: '/user/images/PhoneSim_library/lk.png', url: '/user/images/PhoneSim_library/lk.png',
    };
    const byRef = new Map([
        [libIcon.assetId, libIcon], [libIcon.url, libIcon],
        [charByUrl.assetId, charByUrl], [charByUrl.url, charByUrl],
        [descSpoiler.assetId, descSpoiler], [descSpoiler.url, descSpoiler],
        [ghostOwned.assetId, ghostOwned], [ghostOwned.url, ghostOwned],
        [otherCircuit.assetId, otherCircuit], [otherCircuit.url, otherCircuit],
        [hiddenUrlItem.url, hiddenUrlItem],
        [lockedItem.assetId, lockedItem],
    ]);
    assert.equal(PT.isChatScopedIconImage(libIcon.assetId, { resolveAsset: r => byRef.get(r) }), false);
    assert.equal(PT.isChatScopedIconImage(hiddenUrlItem.url, { resolveAsset: r => byRef.get(r) }), true);
    assert.equal(PT.isChatScopedIconImage(otherCircuit.url, { resolveAsset: r => byRef.get(r) }), true);

    // URL-path bypass blocked, decoded %56espera blocked, revealState fallback when pictureVisible absent.
    const seenVis = [];
    assert.equal(PT.resolveIconImage(charByUrl.url, { resolveAsset: r => byRef.get(r), origin }), '');
    assert.equal(PT.resolveIconImage(otherCircuit.url, { resolveAsset: r => byRef.get(r), origin }), '');
    assert.equal(PT.resolveIconImage(lockedItem.assetId, { resolveAsset: r => byRef.get(r), origin }), '');
    assert.equal(PT.resolveIconImage('user/images/PhoneSim_library/%56espera.png', { hasSpoiler: t => /vespera/i.test(t), origin }), '');
    assert.equal(PT.resolveIconImage(`${origin}/thumbnail?type=avatar&file=bob.png`, {
        origin,
        pictureVisible: ref => { seenVis.push(ref); return true; },
    }), `${origin}/thumbnail?type=avatar&file=bob.png`);
    assert.deepEqual(seenVis, ['/thumbnail?type=avatar&file=bob.png']);

    // Custom baseImgPath honored for user/images/... (N4).
    assert.equal(PT.resolveIconImage('user/images/PhoneSim_library/a.png', { baseImgPath: '/custom/imgs/', origin }), '/custom/imgs/PhoneSim_library/a.png');

    // resolveIconImageWith catches desc spoiler & cast hideFromMe owner (and diacritic/alias fallback).
    const origResolve = IDX.state.media.resolve;
    IDX.state.media.resolve = r => byRef.get(r) || null;
    try {
        assert.equal(IDX.resolveIconImage(libIcon.assetId, 'alex'), libIcon.url);
        assert.equal(IDX.resolveIconImage(descSpoiler.assetId, 'alex'), '');
        assert.equal(IDX.resolveIconImage(ghostOwned.assetId, 'alex'), '');
        assert.equal(IDX.resolveIconImage(charByUrl.url, 'alex'), '');

        // Global scope strips chat-scoped icons, x-* skins/terms, and refuses spoilers (incl. alias & diacritic).
        const gRes = await IDX.patchThemeLayer('global', {
            carrier: 'WorldNet',
            terms: { 'x-priv': { a: 'b' }, chats: { encrypted: 'Safe' } },
            appSkins: {
                chats: { iconImage: libIcon.assetId },
                news: { iconImage: 'user/images/PhoneSim%5Fchat%5F1/a.png' },
                mail: { iconImage: 'img_99990000' },
                'x-priv': { label: 'Nope' },
            },
        });
        assert.equal(gRes.ok, true);
        assert.equal(IDX.rawSettings().phoneTheme.appSkins.chats.iconImage, libIcon.assetId);
        assert.equal(IDX.rawSettings().phoneTheme.appSkins.news, undefined);
        assert.equal(IDX.rawSettings().phoneTheme.appSkins.mail, undefined);
        assert.equal(IDX.rawSettings().phoneTheme.appSkins['x-priv'], undefined);
        assert.equal(IDX.rawSettings().phoneTheme.terms['x-priv'], undefined);

        const gSp1 = await IDX.patchThemeLayer('global', { carrier: 'ElodieNet' }); // folded Élodie
        assert.equal(gSp1.ok, false);
        assert.equal(gSp1.spoiler, true);
        const gSp2 = await IDX.patchThemeLayer('global', { carrier: 'Silencer' }); // hideFromMe alias
        assert.equal(gSp2.ok, false);
        assert.equal(gSp2.spoiler, true);

        // Unrelated global merge before scanMedia() preserves existing unresolved library img_*.
        IDX.state.media.resolve = () => null;
        await IDX.patchThemeLayer('global', { carrier: 'WorldNet2' });
        assert.equal(IDX.rawSettings().phoneTheme.appSkins.chats.iconImage, libIcon.assetId);
    } finally {
        IDX.state.media.resolve = origResolve;
    }

    // themeBaseImgPath tolerates about:blank / about:srcdoc without throwing.
    const prevBase = docObj.baseURI;
    docObj.baseURI = 'about:srcdoc';
    try {
        assert.equal(IDX.resolveIconImage('PhoneSim_library/ok.png', 'alex'), 'user/images/PhoneSim_library/ok.png');
    } finally {
        docObj.baseURI = prevBase;
    }

    // buildThemePreviewDoc accepts origin, forwards absolute same-origin URL to resolveIcon,
    // omits non-data: <img> (opaque-origin CSP), and renders <img> when converted to data: URI.
    const absUrl = `${origin}/user/images/PhoneSim_library/chirp.png`;
    const seenRefs = [];
    const docRaw = PT.buildThemePreviewDoc({
        origin,
        theme: { appSkins: { chats: { iconImage: absUrl } } },
        resolveIcon: r => { seenRefs.push(r); return r; },
    });
    assert.deepEqual(seenRefs, [absUrl]);
    assert.ok(!docRaw.includes('<img class="qt-app-ic-img"'), 'non-data: img omitted under img-src data:');
    const docData = PT.buildThemePreviewDoc({
        origin,
        theme: { appSkins: { chats: { iconImage: absUrl } } },
        resolveIcon: () => PNG_1X1,
    });
    assert.ok(docData.includes(`<img class="qt-app-ic-img" src="${PNG_1X1}"`));
});

test('P6A-1A T4: card theme 500/v99/corrupt, appSkins reset, rgba/hsla, unknown keys, mid-await switch, deep undo', async () => {
    let readMode = 'ok';
    let switchOnDelete = false;
    const disk = makeDisk({
        onReadFile: async name => {
            if (!name.endsWith('__theme.json')) return null;
            if (readMode === '500') return { ok: false, status: 500, text: async () => 'boom' };
            if (readMode === 'net') throw new Error('network down');
            return null;
        },
        onDeleteFile: async () => {
            if (switchOnDelete) stCtx.characterId = 1;
            return null;
        },
    });
    const { m } = resetSt({ disk });
    stCtx.characters.push({ name: 'Kai', avatar: 'kai_card.png' });
    const info = IDX.cardThemeInfo();

    // HTTP 500 and network error -> needsForce: false on save and reset/delete.
    for (const mode of ['500', 'net']) {
        readMode = mode;
        const sv = await IDX.patchThemeLayer('card', { carrier: 'X' });
        assert.equal(sv.ok, false);
        assert.equal(sv.needsForce, false);
        const dl = await IDX.resetThemeLayer('card');
        assert.equal(dl.ok, false);
        assert.equal(dl.needsForce, false);
    }
    readMode = 'ok';

    // rgba/hsla/8-digit hex/named colors preserved on card save/read; unknown keys preserved and not null-deletable.
    disk.putJson(info.file, {
        schema: 'phonesim-theme/v1',
        futureTop: { keep: 1 },
        palette: { futureSlot: '#123456', accent: '#112233' },
        appSkins: { chats: { label: 'Base', badgeStyle: 'glow' } },
    });
    const rev0 = IDX.state.themeRev;
    const colSave = await IDX.patchThemeLayer('card', {
        palette: { futureSlot: null },
        appSkins: {
            chats: { color: 'rgba(10, 20, 30, 0.5)', badgeStyle: null },
            news: { color: 'hsla(120, 50%, 40%, 0.8)' },
            mail: { color: '#11223380' },
            notes: { color: 'white' },
        },
    });
    assert.equal(colSave.ok, true);
    assert.ok(IDX.state.themeRev > rev0);
    const rd = await IDX.readActiveCardTheme({ silent: true, refresh: true });
    assert.equal(rd.data.appSkins.chats.color, 'rgba(10, 20, 30, 0.5)');
    assert.equal(rd.data.appSkins.news.color, 'hsla(120, 50%, 40%, 0.8)');
    assert.equal(rd.data.appSkins.mail.color, '#11223380');
    assert.equal(rd.data.appSkins.notes.color, 'white');
    assert.equal(rd.data.appSkins.chats.badgeStyle, 'glow');
    assert.equal(rd.data.palette.futureSlot, '#123456');
    assert.deepEqual(rd.data.futureTop, { keep: 1 });

    // resetThemeField('card', 'appSkins') deletes appSkins; deleting last skin also deletes appSkins.
    assert.equal((await IDX.resetThemeField('card', 'appSkins')).ok, true);
    assert.equal(Object.prototype.hasOwnProperty.call(disk.getJson(info.file), 'appSkins'), false);
    await IDX.setThemeField('card', 'appSkins.chats.label', 'OnlyOne');
    await IDX.resetThemeField('card', 'appSkins.chats');
    assert.equal(Object.prototype.hasOwnProperty.call(disk.getJson(info.file), 'appSkins'), false);

    // resetThemeLayer('card') refuses v99 & corrupt without force, succeeds with force.
    disk.putJson(info.file, { schema: 'phonesim-theme/v99', carrier: 'Future' });
    const dV99 = await IDX.resetThemeLayer('card');
    assert.equal(dV99.ok, false);
    assert.equal(dV99.unsupportedSchema, true);
    assert.equal(dV99.needsForce, true);
    assert.equal(disk.files.has(info.file), true);

    // copyCardThemeToChat forwards force: true to readActiveCardTheme on v99.
    IDX.state.cardTheme = null;
    const cpV99 = await IDX.copyCardThemeToChat({ reload: true, force: true });
    assert.equal(cpV99.ok, true);
    assert.equal(m.phoneTheme.carrier, 'Future');

    // Corrupt read returns needsForce: false; corrupt delete returns needsForce: true.
    disk.files.set(info.file, '{broken');
    const rCor = await IDX.readActiveCardTheme({ silent: true });
    assert.equal(rCor.ok, false);
    assert.equal(rCor.corrupt, true);
    assert.equal(rCor.needsForce, false);
    const dCor = await IDX.resetThemeLayer('card');
    assert.equal(dCor.ok, false);
    assert.equal(dCor.corrupt, true);
    assert.equal(dCor.needsForce, true);
    assert.equal(disk.files.has(info.file), true);
    const dForce = await IDX.resetThemeLayer('card', { force: true });
    assert.equal(dForce.ok, true);
    assert.equal(disk.files.has(info.file), false);

    // expectedFile mismatch refused on promoteChatThemeToCard and importThemePack.
    const badProm = await IDX.promoteChatThemeToCard({ expectedFile: 'phonesim__card_other__theme.json' });
    assert.equal(badProm.aborted, true);
    const badImp = await IDX.importThemePack({ schema: PT.THEME_PACK_SCHEMA, theme: { carrier: 'Z' } }, { scope: 'card', expectedFile: 'phonesim__card_other__theme.json' });
    assert.equal(badImp.aborted, true);

    // Mid-await card switch on delete returns aborted.
    disk.putJson(info.file, { schema: 'phonesim-theme/v1', carrier: 'Keep' });
    switchOnDelete = true;
    const dSw = await IDX.resetThemeLayer('card');
    assert.equal(dSw.ok, false);
    assert.equal(dSw.aborted, true);
    switchOnDelete = false;
    stCtx.characterId = 0;

    // supportDelete: false falls back to empty theme doc.
    const noDelDisk = makeDisk({ supportDelete: false });
    const { m: m2 } = resetSt({ disk: noDelDisk });
    const info2 = IDX.cardThemeInfo();
    noDelDisk.putJson(info2.file, { schema: 'phonesim-theme/v1', carrier: 'Old' });
    const dNoDel = await IDX.resetThemeLayer('card');
    assert.equal(dNoDel.ok, true);
    assert.equal(dNoDel.deleted, false);
    assert.deepEqual(noDelDisk.getJson(info2.file), { schema: 'phonesim-theme/v1', appSkins: {} });

    // copyCardThemeToChat undo preserves >8-deep appProfiles data and unrelated edits.
    let deep = { leaf: 'intact' };
    for (let i = 0; i < 12; i++) deep = { nested: deep };
    m2.appProfiles = {
        chats: { label: 'OrigChat', context: 'keep-ctx' },
        'x-kit': { source: 'custom', label: 'Kit', html: '<div>big</div>', data: deep },
    };
    noDelDisk.putJson(info2.file, { schema: 'phonesim-theme/v1', appSkins: { chats: { label: 'CardChat' } } });
    const cp = await IDX.copyCardThemeToChat({ reload: true });
    assert.equal(cp.ok, true);
    m2.appProfiles.chats.context = 'edited-after-copy';
    assert.equal(cp.undo().ok, true);
    assert.equal(m2.appProfiles.chats.label, 'OrigChat');
    assert.equal(m2.appProfiles.chats.context, 'edited-after-copy');
    let cur = m2.appProfiles['x-kit'].data;
    for (let i = 0; i < 12; i++) cur = cur.nested;
    assert.equal(cur.leaf, 'intact');
});

test('P6A-1A T5: export/import/promote spoilers, credential scrubbing, size caps, inspect parity, scope & undo', async () => {
    const { m, s, disk } = resetSt();
    m.cast.maya.secret = { names: ['Vespera', 'Elena Vance'], revealed: false };
    const secretKey = 'sk-secret-987654';
    const secretUrl = 'https://priv-llm.example.net/v1';
    s.ai.customKey = secretKey;
    s.ai.customUrl = secretUrl;

    const libOk = { assetId: 'img_1234abcd', kind: 'icon', bucket: 'ui', scope: 'story', circuit: 'library', assetScope: 'library', key: '/user/images/PhoneSim_library/ok.png', url: '/user/images/PhoneSim_library/ok.png' };
    const libSp = { assetId: 'img_5678ef01', kind: 'icon', bucket: 'ui', scope: 'story', circuit: 'library', assetScope: 'library', desc: 'Vespera emblem', key: '/user/images/PhoneSim_library/em.png', url: '/user/images/PhoneSim_library/em.png' };
    const origResolve = IDX.state.media.resolve;
    IDX.state.media.resolve = r => (r === libOk.assetId ? libOk : r === libSp.assetId ? libSp : null);
    try {
        await IDX.patchThemeLayer('chat', {
            tld: '.vespera',
            currency: 'Vespera',
            era: 'Age of Vespera',
            weekdays: ['Elena', 'Vance', 'Wed'],
            months: ['Elena', 'Vance'],
            customCss: '.a::before{content:"\\56 espera"}',
            terms: {
                vespera: { ok: 'hi' },
                chats: { vesperaKey: 'hi', encrypted: 'Vespera', delivered: 'Sent' },
                'x-only': { a: 'b' },
            },
            appSkins: {
                chats: { label: 'Chirp', iconImage: libSp.assetId },
                news: { iconImage: 'user/images/PhoneSim_library/%56espera.png' },
            },
        });
        const strict = IDX.exportThemePack({ scope: 'chat', strictSpoilers: true });
        assert.equal(strict.ok, false);
        assert.equal(strict.spoiler, true);

        const exp = IDX.exportThemePack({ scope: 'chat', name: 'Ok', description: 'By Vespera', author: 'Vespera' });
        assert.equal(exp.ok, true);
        assert.ok(!/vespera|56 espera|elena|vance|img_5678ef01|x-only/i.test(exp.json), exp.json);
        assert.ok(!exp.warnings.some(w => /vespera/i.test(w)), 'warnings must not echo spoiler keys');
        assert.equal(exp.pack.theme.terms.chats.delivered, 'Sent');
        assert.equal(exp.pack.theme.appSkins.chats.label, 'Chirp');
        assert.equal(exp.pack.description, '');
        assert.equal(exp.pack.author, '');

        // Credentials inside theme text/metadata/iconImage query/customCss are scrubbed (data: URI kept).
        await IDX.patchThemeLayer('chat', {
            carrier: secretKey,
            era: secretUrl,
            terms: { chats: { encrypted: `key ${secretKey}` } },
            customCss: `.a::before{content:"${secretKey} ${secretUrl}"}.b{background-image:url("${PNG_1X1}")}`,
            appSkins: {
                chats: { label: secretKey, iconImage: PNG_1X1 },
                news: { label: 'Wire', iconImage: `user/images/PhoneSim_library/w.png?api_key=${secretKey}` },
            },
        }, { replace: true });
        const cExp = IDX.exportThemePack({ scope: 'chat', name: `Pack ${secretKey}`, description: `Host ${secretUrl}`, author: secretKey });
        assert.equal(cExp.ok, true);
        assert.ok(!cExp.json.includes(secretKey), cExp.json);
        assert.ok(!cExp.json.includes('priv-llm.example.net'), cExp.json);
        assert.equal(cExp.pack.theme.appSkins.chats.iconImage, PNG_1X1);
        assert.ok(cExp.pack.theme.customCss.includes(PNG_1X1));
        assert.equal(cExp.pack.theme.appSkins.news.iconImage, undefined);

        const cProm = await IDX.promoteChatThemeToCard({ replace: true });
        assert.equal(cProm.ok, true);
        const cardRaw = disk.files.get(IDX.cardThemeInfo().file);
        assert.ok(!cardRaw.includes(secretKey) && !cardRaw.includes('priv-llm.example.net'));

        // api.inspectThemePack parity with api.importThemePack (origin + isChatIcon bound).
        const orig = windowObj.location.origin;
        const packObj = {
            schema: PT.THEME_PACK_SCHEMA,
            theme: {
                appSkins: {
                    chats: { iconImage: libOk.assetId },
                    news: { iconImage: `${orig}/user/images/PhoneSim_library/ok.png` },
                },
            },
        };
        const insp = IDX.api.inspectThemePack(packObj);
        assert.equal(insp.ok, true);
        assert.equal(insp.pack.theme.appSkins.chats.iconImage, libOk.assetId);
        assert.equal(insp.pack.theme.appSkins.news.iconImage, `${orig}/user/images/PhoneSim_library/ok.png`);
        // Caller override still honored.
        const inspOverride = IDX.api.inspectThemePack(packObj, { origin: '' });
        assert.equal(inspOverride.pack.theme.appSkins.news, undefined);

        // Getter/toJSON mismatch cannot bypass sizing; maxBytes clamped to MAX_THEME_PACK_BYTES.
        const tricky = {
            schema: PT.THEME_PACK_SCHEMA,
            theme: { carrier: 'Real' },
            toJSON() { return { schema: PT.THEME_PACK_SCHEMA, theme: { carrier: 'FromToJson' } }; },
        };
        assert.equal(PT.inspectThemePack(tricky).pack.theme.carrier, 'FromToJson');
        const multiByte = JSON.stringify({ schema: PT.THEME_PACK_SCHEMA, description: 'é'.repeat(140000), theme: {} });
        assert.ok(multiByte.length < PT.MAX_THEME_PACK_BYTES && Buffer.byteLength(multiByte, 'utf8') > PT.MAX_THEME_PACK_BYTES);
        assert.equal(PT.inspectThemePack(multiByte, { maxBytes: 99999999 }).ok, false);

        // Export > 256 KB fails cleanly with tooLarge: true.
        const bigPng = 'data:image/png;base64,' + 'A'.repeat(60000);
        await IDX.patchThemeLayer('chat', {
            appSkins: {
                chats: { iconImage: bigPng }, news: { iconImage: bigPng }, mail: { iconImage: bigPng },
                notes: { iconImage: bigPng }, jobs: { iconImage: bigPng },
            },
        }, { replace: true });
        const tooBig = IDX.exportThemePack({ scope: 'chat' });
        assert.equal(tooBig.ok, false);
        assert.equal(tooBig.tooLarge, true);

        // Unknown scope rejected; resolved export does not pin DEFAULT_THEME fields.
        assert.equal(IDX.exportThemePack({ scope: 'bogus' }).ok, false);
        assert.equal((await IDX.importThemePack(packObj, { scope: 'bogus' })).ok, false);
        await IDX.resetThemeLayer('card');
        await IDX.patchThemeLayer('chat', { carrier: 'OnlyCarrier' }, { replace: true });
        const rExp = IDX.exportThemePack({ scope: 'resolved' });
        assert.equal(rExp.ok, true);
        assert.deepEqual(rExp.pack.theme, { carrier: 'OnlyCarrier' });
        assert.equal(PT.resolveTheme({ chat: rExp.pack.theme }).surfaceOverridden, false);

        // importThemePack returns working undo for chat, phone, global, and card.
        const impChat = await IDX.importThemePack({ schema: PT.THEME_PACK_SCHEMA, theme: { carrier: 'ImpChat' } }, { scope: 'chat' });
        assert.equal(impChat.ok, true);
        assert.equal(m.phoneTheme.carrier, 'ImpChat');
        assert.equal((await impChat.undo()).ok, true);
        assert.equal(m.phoneTheme.carrier, 'OnlyCarrier');

        const impCard = await IDX.importThemePack({ schema: PT.THEME_PACK_SCHEMA, theme: { carrier: 'ImpCard' } }, { scope: 'card' });
        assert.equal(impCard.ok, true);
        assert.equal(disk.getJson(IDX.cardThemeInfo().file).carrier, 'ImpCard');
        assert.equal((await impCard.undo()).ok, true);
        assert.equal(disk.files.has(IDX.cardThemeInfo().file), false);
    } finally {
        IDX.state.media.resolve = origResolve;
    }
});

test('P6A-1A T6: cascade precedence, light defaults, sources, merge/reset drift, and saveAppProfile x-* sync', async () => {
    const { m } = resetSt();

    // Narrower pack overrides wider explicit palette (and clears older pack's terms/skins).
    const rNarrow = PT.resolveTheme({
        global: { pack: 'cyberpunk-terminal' },
        card: { palette: { bg: '#05090d' }, appSkins: { chats: { label: 'Whisper' } } },
        phone: { pack: 'clean-light' },
    });
    assert.equal(rNarrow.theme.palette.bg, PT.THEME_PACKS['clean-light'].palette.bg);
    assert.equal(rNarrow.theme.palette.fg, PT.THEME_PACKS['clean-light'].palette.fg);
    assert.equal(rNarrow.theme.terms.chats, undefined, 'prior pack terms cleared');
    assert.equal(rNarrow.theme.appSkins.chats.label, 'Whisper', 'explicit wider app label preserved');
    assert.equal(rNarrow.theme.appSkins.jobs, undefined, 'prior pack-only appSkin cleared');

    // global -> worldDesign -> card -> chat -> phone.
    const rGw = PT.resolveTheme({
        global: { pack: 'noir-editorial', palette: { accent: '#111111' } },
        worldDesign: { source: 'user', palette: { accent: '#22aa44' } },
    });
    assert.equal(rGw.theme.palette.accent, '#22aa44');
    assert.equal(rGw.sources['palette.accent'], 'worldDesign');

    // Normalized worldDesign with only era edited does not force surfaceOverridden; invalid source defaults to 'default'.
    const wdEra = IDX.saveWorldDesign({ era: '1920s' });
    assert.equal(PT.resolveTheme({ worldDesign: wdEra }).surfaceOverridden, false);
    assert.equal(PT.resolveTheme({ worldDesign: { source: 'bogus', palette: { bg: '#000' } } }).surfaceOverridden, false);
    IDX.saveWorldDesign(null);

    // Light-mode and palette.bg-only defaults avoid white-on-white; frost null/'' defaults to 0.55.
    const rLight = PT.resolveTheme({ chat: { surfaceMode: 'light' }, phoneLook: { frost: null } });
    assert.equal(rLight.theme.palette.bg, PT.THEME_PACKS['clean-light'].palette.bg);
    assert.equal(rLight.theme.palette.fg, PT.THEME_PACKS['clean-light'].palette.fg);
    assert.equal(rLight.sources['palette.bg'], 'default');
    assert.equal(rLight.cssVars['--phx-frost'], '0.55');
    const rBgWhite = PT.resolveTheme({ chat: { palette: { bg: '#ffffff' } }, phoneLook: { frost: '' } });
    assert.equal(rBgWhite.theme.palette.fg, '#111827');
    assert.equal(rBgWhite.theme.palette.surface, '#ffffff');
    assert.equal(rBgWhite.cssVars['--phx-frost'], '0.55');

    // sources include weekdays, months, terms, variants, iconImage, hidden.
    const rSrc = PT.resolveTheme({
        baseApps: [{ id: 'chats', label: 'Messages' }],
        chat: { weekdays: ['Sol'], months: ['Frost'], variants: { news: 'wire' }, terms: { chats: { encrypted: 'Sealed' } } },
    });
    assert.equal(rSrc.sources.weekdays, 'chat');
    assert.equal(rSrc.sources.months, 'chat');
    assert.equal(rSrc.sources['variants.news'], 'chat');
    assert.equal(rSrc.sources['terms.chats.encrypted'], 'chat');
    assert.equal(rSrc.sources['appSkins.chats.iconImage'], 'default');
    assert.equal(rSrc.sources['appSkins.chats.hidden'], 'default');

    // mergeThemeLayer preserves valid prior override when patched with invalid non-empty value.
    const merged = PT.mergeThemeLayer({ radius: 12, palette: { accent: '#112233' } }, { radius: 'bogus', palette: { accent: 'not-a-color' } });
    assert.equal(merged.radius, 12);
    assert.equal(merged.palette.accent, '#112233');

    // resetThemeLayer('chat') keeps x-* in m.phoneTheme.appSkins, skips source:'custom', returns warnings, clears empty m.phoneTheme.
    m.phoneTheme = { appSkins: { news: { label: 'Wire' }, 'x-keep': { label: 'Keep' } } };
    m.appProfiles = { legacyc: { source: 'custom', label: 'Leg', icon: '🧩' } };
    const warnPatch = await IDX.patchThemeLayer('chat', { appSkins: { chats: { iconImage: 'javascript:alert(1)' }, legacyc: null } });
    assert.ok(warnPatch.warnings.some(w => /unsafe icon image/i.test(w)));
    assert.equal(m.appProfiles.legacyc.label, 'Leg');
    assert.equal(IDX.getThemeModel('').layers.chat.appSkins?.legacyc, undefined);
    await IDX.resetThemeLayer('chat');
    assert.equal(m.phoneTheme.appSkins['x-keep'].label, 'Keep');
    assert.equal(m.phoneTheme.appSkins.news, undefined);
    await IDX.patchThemeLayer('chat', { appSkins: { 'x-keep': null } });
    assert.equal(m.phoneTheme, null);

    // resolveThemeWith preserves warnings from raw layers (single sanitization pass).
    m.phoneTheme = { customCss: '@import "https://evil.example/a.css"; .a{color:red}' };
    assert.ok(IDX.getThemeModel('').resolved.warnings.length > 0);
    m.phoneTheme = null;

    // saveAppProfile: card library img_* does not create phantom chat override; x-* syncs hidden & iconImage; sanitizes fields.
    const libIcon = { assetId: 'img_77778888', kind: 'icon', bucket: 'ui', scope: 'story', circuit: 'library', assetScope: 'library', key: '/user/images/PhoneSim_library/k.png', url: '/user/images/PhoneSim_library/k.png' };
    const origResolve = IDX.state.media.resolve;
    IDX.state.media.resolve = r => (r === libIcon.assetId ? libIcon : null);
    try {
        await IDX.setThemeField('card', 'appSkins.chats.iconImage', libIcon.assetId);
        IDX.saveAppProfile('chats', { iconImage: libIcon.assetId, label: '12345678901234567890', color: 'bad;x:1' });
        assert.equal(m.appSkins.chats.iconImage, undefined, 'no phantom override for inherited card library img_*');
        assert.equal(m.appSkins.chats.label, '1234567890123456');
        assert.equal(m.appSkins.chats.color, undefined);
    } finally {
        IDX.state.media.resolve = origResolve;
    }

    m.phones.alex.apps = [{ id: 'tool', label: 'Tool', icon: '🔧', color: '#112233', html: '<div>hi</div>' }];
    IDX.saveAppProfile('x-tool', { iconImage: PNG_1X1, hidden: true });
    assert.equal(m.phones.alex.apps[0].iconImage, PNG_1X1);
    assert.equal(m.phones.alex.apps[0].hidden, true);
    assert.equal(m.appSkins['x-tool'].iconImage, PNG_1X1);
    assert.equal(m.appSkins['x-tool'].hidden, true);
    IDX.saveAppProfile('x-tool', { iconImage: '', hidden: false });
    assert.equal(m.phones.alex.apps[0].iconImage, undefined);
    assert.equal(m.phones.alex.apps[0].hidden, undefined);
    assert.equal(m.appSkins['x-tool'], undefined);
});

test('P6A-1A T7: provider edge cases (empty card apply, object spoilers, .appSkins, customHost, flags, pack clear, themeAppsAI)', async () => {
    const { m, disk } = resetSt();
    m.cast.maya.secret = { names: ['Vespera'], revealed: false };
    const prov = AIP.getThemeProposeProvider();
    const info = IDX.cardThemeInfo();

    // .appSkins.* and customCss rejected; appliedCount === 0 returns themePatch: null and writes NO card file.
    const rEmpty = await prov.applyItems([
        { key: 'theme:.appSkins.chats.label', proposed: 'Hack' },
        { key: 'theme:customCss', proposed: '.a{color:red}' },
    ], { m, target: 'card' });
    assert.equal(rEmpty.ok, true);
    assert.equal(rEmpty.appliedCount, 0);
    assert.equal(rEmpty.themePatch, null);
    assert.equal(m.appSkins?.chats, undefined);

    const apEmpty = await IDX.applyProposal({
        id: 'p-empty', kind: 'appTheme', target: 'card',
        items: [{ id: 'theme:bogus', key: 'theme:.appSkins.chats.label', label: 'X', type: 'text', proposed: 'Hack', checked: true, meta: { themeProvider: true, themePath: '.appSkins.chats.label' } }],
    });
    assert.equal(apEmpty.ok, true);
    assert.equal(disk.files.has(info.file), false, 'empty provider patch must not write card file');

    // Object-valued proposed spoiler & path-key spoiler blocked on chat; warnings preserved on ok: false.
    const rObjSp = await prov.applyItems([{ key: 'theme:terms', proposed: { chats: { encrypted: 'Vespera' } } }], { m, target: 'chat' });
    assert.equal(rObjSp.ok, false);
    assert.ok(rObjSp.warnings.length > 0);
    const rKeySp = await prov.applyItems([{ key: 'theme:terms.vespera.ok', proposed: 'hi' }], { m, target: 'chat' });
    assert.equal(rKeySp.ok, false);
    assert.ok(!rKeySp.warnings.some(w => /vespera/i.test(w)));

    const apFailWarn = await IDX.applyProposal({
        id: 'p-sp', kind: 'appTheme', target: 'chat',
        items: [{ id: 'theme:terms', key: 'theme:terms', label: 'Terms', type: 'json', proposed: { chats: { encrypted: 'Vespera' } }, checked: true, meta: { themeProvider: true, themePath: 'terms' } }],
    });
    assert.equal(apFailWarn.ok, false);
    assert.ok((apFailWarn.warnings || []).length > 0);

    // pack: '' clears pack on chat and emits { pack: null } on card.
    m.phoneTheme = { pack: 'noir-editorial' };
    const rClr = await prov.applyItems([{ key: 'theme:pack', proposed: '' }], { m, target: 'chat' });
    assert.equal(rClr.ok, true);
    assert.equal(rClr.appliedCount, 1);
    assert.equal(m.phoneTheme, null);
    assert.equal(rClr.undo().ok, true);
    assert.equal(m.phoneTheme.pack, 'noir-editorial');
    const rClrCard = await prov.applyItems([{ key: 'theme:pack', proposed: '' }], { m, target: 'card' });
    assert.deepEqual(rClrCard.themePatch, { pack: null });

    // customHost isolation (does not read global IDX state and undo() succeeds).
    const customM = MEM.emptyMemory('custom-1');
    customM.phoneTheme = { carrier: 'CustomNow' };
    const customState = { chatEpoch: 7, themeRev: 0 };
    const customHost = { state: customState, mem: () => customM, S: () => ({}) };
    const cItems = prov.parseItems({ theme: { carrier: 'CustomNext' } }, { host: customHost, m: customM, opts: {} });
    assert.equal(cItems[0].now, 'CustomNow');
    const cAp = await prov.applyItems(cItems, { host: customHost, m: customM, target: 'chat' });
    assert.equal(customM.phoneTheme.carrier, 'CustomNext');
    assert.equal(cAp.undo().ok, true);
    assert.equal(customM.phoneTheme.carrier, 'CustomNow');

    // includeStyled: 'false' / false, invalid packHint, unknown terms dropped, spoiler calls onSpoiler + warnings.
    const hint = prov.promptHint({ providerOpts: { packHint: 'not-a-pack', includeStyled: 'false', includeDeep: 'false' } });
    assert.ok(!hint.includes('not-a-pack') && !hint.includes('"palette"') && !hint.includes('"variants"'));
    assert.ok(/already matches the chosen pack/i.test(hint));
    const pWarns = [];
    let spHits = 0;
    const fItems = prov.parseItems({
        theme: { pack: 'clean-light', carrier: 'Skip', era: 'Vespera', terms: { chats: { bogus: 'No', encrypted: 'Yes' } } },
    }, { m, opts: {}, providerOpts: { includeStyled: 'false', includeDeep: true }, warnings: pWarns, onSpoiler: () => { spHits++; } });
    assert.ok(fItems.some(i => i.key === 'theme:pack'));
    assert.ok(!fItems.some(i => i.key === 'theme:carrier'));
    assert.ok(fItems.some(i => i.key === 'theme:terms.chats.encrypted'));
    assert.ok(!fItems.some(i => i.key === 'theme:terms.chats.bogus'));
    assert.ok(spHits > 0);
    prov.parseItems({ theme: { era: 'Vespera' } }, { m, opts: {}, providerOpts: { includeStyled: true }, warnings: pWarns });
    assert.ok(pWarns.some(w => /Era label/i.test(w)));

    // includeDesign: true, needsForce on card apply, stale plot sentence removed, and themeAppsAI toast wording.
    const seenSys = [];
    stCtx.generateRaw = async req => {
        seenSys.push(typeof req === 'string' ? req : JSON.stringify(req));
        return JSON.stringify({
            apps: [{ id: 'chats', label: 'Chirp', icon: '💬', color: '#225588' }],
            theme: { pack: 'clean-light', carrier: 'Air' },
            worldDesign: { era: '2099', palette: { accent: '#00aaff' } },
        });
    };
    const propD = await IDX.proposeAppTheme({ target: 'card', includeDesign: true });
    assert.equal(propD.ok, true);
    assert.ok(!/The "plot" app is the author/i.test(seenSys[0]));
    assert.ok(propD.proposal.items.some(i => i.key.startsWith('design.')));
    disk.putJson(info.file, { schema: 'phonesim-theme/v99' });
    const apNf = await IDX.applyProposal(propD.proposal);
    assert.equal(apNf.ok, false);
    assert.equal(apNf.needsForce, true);

    // Skin-only chat apply removes empty m.phoneTheme.appSkins and bumps themeRev.
    m.phoneTheme = { appSkins: { chats: { label: 'Old' } } };
    const revBefore = IDX.state.themeRev;
    const skinOnly = await IDX.applyProposal({
        id: 'p-sk', kind: 'appTheme', target: 'chat',
        items: [{ id: 'skin:chats', key: 'skin:chats', label: 'Messages', type: 'appSkin', proposed: { id: 'chats', label: 'New', icon: '💬', color: '#112233' }, checked: true, meta: { appId: 'chats' } }],
    });
    assert.equal(skinOnly.ok, true);
    assert.equal(m.phoneTheme, null);
    assert.ok(IDX.state.themeRev > revBefore);
    assert.equal((await IDX.undoProposal(skinOnly.undoId)).ok, true);
    assert.equal(m.phoneTheme.appSkins.chats.label, 'Old');

    // themeAppsAI distinguishes apps vs theme settings in toast.
    toasts.length = 0;
    const count = await IDX.themeAppsAI('bright', { target: 'chat' });
    assert.equal(count, 3);
    assert.ok(toasts.some(t => t.level === 'success' && /1 app and 2 theme settings updated/i.test(t.msg)));
    assert.ok(AIG);
});

test('P6A-1A T8: preview untrusted theme/XSS, appsSheet, schema round-trip, migrateImportedMemory, memory L8, appkits contrast, nits', async () => {
    const { m } = resetSt();

    // Untrusted { theme, cssText } and mutated resolveTheme() output are re-resolved; XSS escaped everywhere.
    const untrusted = PT.buildThemePreviewDoc({
        theme: {
            theme: { palette: { accent: 'red;background:url(https://evil.example/a)', accentInk: 'x;y:z' } },
            cssText: '@import "https://evil.example/x.css"; --> body{background:url(data:image/svg+xml,x)}',
        },
        screen: 'news',
    });
    assert.ok(!/evil\.example|@import|svg\+xml|-->/.test(untrusted));
    assert.ok(untrusted.includes("base-uri 'none'") && untrusted.includes("form-action 'none'"));
    const mutated = PT.resolveTheme({ chat: { pack: 'clean-light', appSkins: { news: { color: '#123456' } } } });
    const goodNews = PT.buildThemePreviewDoc({ theme: mutated, screen: 'news' });
    assert.ok(goodNews.includes('--qa-accent:#123456'));
    assert.ok(goodNews.includes('qt-phone-shell--day'));
    mutated.cssText = '@import "https://evil.example/m.css";';
    assert.ok(!PT.buildThemePreviewDoc({ theme: mutated }).includes('evil.example'));

    const xss = '"><img src=x onerror=alert(1)><scr<script>ipt>';
    for (const screen of ['home', 'chat', 'news', 'social', 'jobs', 'work']) {
        const doc = PT.buildThemePreviewDoc({
            screen,
            theme: {
                carrier: xss, era: xss, currency: xss, tld: xss,
                weekdays: [xss], months: Array(12).fill(xss),
                terms: { chats: { encrypted: xss, placeholder: xss }, news: { breaking: xss }, social: { likes: xss }, jobs: { postings: xss }, work: { signIn: xss } },
            },
            sample: { contact: xss, left: xss, right: xss, headline: xss, story: xss, post: xss, job: xss, owner: xss },
        });
        assert.ok(!/<script\b/i.test(doc));
        assert.ok(!/<img\s+src=x/i.test(doc));
        assert.ok(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(doc));
    }
    assert.equal(PT.sanitizeThemeLayer({ era: 'a<scr<script>ipt>b<think>c<filter>d\u2028e' }).era, 'abcd e');

    // appsSheet empty, hidden app with context omitted, spoiler-named label falls back to base label.
    assert.equal(IDX.appsSheet(), '');
    m.cast.maya.secret = { names: ['Vespera'], revealed: false };
    await IDX.patchThemeLayer('chat', { appSkins: { jobs: { label: 'Gigs', hidden: true }, mail: { label: 'VesperaMail' } } });
    m.appProfiles = { jobs: { context: 'secret-jobs-ctx' }, mail: { context: 'city post' } };
    const sheet = IDX.appsSheet();
    assert.ok(!sheet.includes('secret-jobs-ctx') && !sheet.includes('VesperaMail'));
    assert.ok(sheet.includes('- mail "Mail" | context: city post'));

    // renamedBrandsLine sanitization & sk.hidden === false override; shareSheetTargets hidden/icon.
    const rbl = PT.renamedBrandsLine(
        [{ id: 'bad id!', label: 'A', baseLabel: 'B' }, { id: 'chats', label: 'Messages', hidden: true }],
        { appSkins: { chats: { label: 'Hi\u2028There\n123456789012345', hidden: false } } },
    );
    assert.ok(rbl.startsWith('Brands: chats="') && !rbl.includes('bad id') && !/[\n\u2028]/.test(rbl));
    const sst = PT.shareSheetTargets({ appSkins: { mail: { hidden: true }, chats: { icon: '🪶' } } });
    assert.ok(!sst.some(t => t.id === 'mail'));
    assert.equal(sst.find(t => t.id === 'chats').icon, '🪶');

    // ICON__ / MAP__ parseSchema round-trip & unowned canonical ui__icon__* matched as shared.
    const icName = MEDIA.schemaName({ kind: 'icon', desc: 'brass bird' }) + '.png';
    const mpName = MEDIA.schemaName({ kind: 'map', desc: 'harbor bay' }) + '.png';
    assert.equal(AM.parseSchema(icName, []).kind, 'icon');
    assert.equal(AM.parseSchema(mpName, []).kind, 'map');
    const ml = new MEDIA.MediaLibrary();
    ml.chatId = 'c1';
    ml.store = { items: {}, files: {}, redirects: {}, aliases: {}, tidied: {} };
    ml.raw = [
        { src: 'phonesim', folder: 'PhoneSim_library', file: 'ui__icon__chirp__a1b2c3d4.png', url: '/user/images/PhoneSim_library/ui__icon__chirp__a1b2c3d4.png' },
        { src: 'folder', folder: 'Misc', file: icName, url: `/user/images/Misc/${icName}` },
    ];
    ml.rebuild();
    assert.equal(ml.items[0].owner, 'shared');
    assert.equal(ml.items[0].status, 'matched');
    assert.equal(ml.items[1].kind, 'icon');
    assert.equal(ml.items[1].owner, 'shared');

    // migrateImportedMemory resets stale 6A fields on pre-6A import, normalizes 6A import, bumps themeRev, clears bypassLock.
    m.phoneTheme = { carrier: 'Stale' };
    m.phoneThemes = { alex: { carrier: 'StaleA' } };
    m.homeLayout = { items: ['news'] };
    m.homeLayouts = { alex: { launcher: 'list' } };
    m.deviceState = { alex: { locked: true, passcode: '9999', blocked: ['bob'] } };
    IDX.state.pop.bypassLock = true;
    const revImp0 = IDX.state.themeRev;
    IDX.migrateImportedMemory({ cast: m.cast, phones: m.phones }, m);
    assert.equal(m.phoneTheme, null);
    assert.deepEqual(m.phoneThemes, {});
    assert.equal(m.homeLayout, undefined);
    assert.deepEqual(m.homeLayouts, {});
    assert.deepEqual(m.deviceState, {});
    assert.equal(IDX.state.pop.bypassLock, false);
    assert.ok(IDX.state.themeRev > revImp0);

    IDX.migrateImportedMemory(JSON.parse(JSON.stringify({
        phoneTheme: { carrier: 'Imp', customCss: '</style><script>x()</script>.a{color:red}' },
        phoneThemes: { Maya: { carrier: 'M' } },
        homeLayout: ['chats', 'news'],
        homeLayouts: { alex: { launcher: 'list', dock: ['chats'] } },
        deviceState: { alex: { battery: 999, blocked: ['alex', 'bob'] } },
    })), m);
    assert.equal(m.phoneTheme.carrier, 'Imp');
    assert.ok(!m.phoneTheme.customCss.includes('<script'));
    assert.equal(m.phoneThemes.maya.carrier, 'M');
    assert.deepEqual(m.homeLayout, { items: ['chats', 'news'] });
    assert.equal(m.deviceState.alex.battery, 100);
    assert.deepEqual(m.deviceState.alex.blocked, ['bob']);

    // undoLast() bumps themeRev.
    await IDX.setThemeField('chat', 'carrier', 'UndoMe');
    const revU0 = IDX.state.themeRev;
    assert.equal(IDX.undoLast(), true);
    assert.ok(IDX.state.themeRev > revU0);

    // Memory L8: dismissed >200 keeps `keep` (incl. overlap), blocked slices after self-block removal, deleteChar & resetChar.
    const keepDis = Array.from({ length: 150 }, (_, i) => `k:${i}`);
    const dropDis = ['k:0', ...Array.from({ length: 100 }, (_, i) => `d:${i}`)];
    const keepBlk = [...Array.from({ length: 199 }, (_, i) => `u${i}`), 'maya'];
    m.deviceState.bob = { dismissed: keepDis, blocked: keepBlk };
    m.deviceState.maya = { dismissed: dropDis, blocked: ['bob', 'extra1'] };
    m.deviceState.alex = { dismissed: ['chat:D:alex+bob', 'chat:D:alex+zoe', 'msg:1', 'call:2', 'shared:news:1', 'app:mail:1'], blocked: ['bob'] };
    m.homeLayouts.alex = { launcher: 'list' };
    MEM.rewriteCharId(m, 'maya', 'bob', { merge: true });
    assert.equal(m.deviceState.bob.dismissed.length, 200);
    assert.ok(m.deviceState.bob.dismissed.includes('k:0') && m.deviceState.bob.dismissed.includes('k:149'));
    assert.ok(!m.deviceState.bob.dismissed.includes('d:0'));
    assert.equal(m.deviceState.bob.blocked.length, 200);
    assert.ok(m.deviceState.bob.blocked.includes('extra1') && !m.deviceState.bob.blocked.includes('bob'));

    IDX.state.memory.deleteChar('bob', false);
    assert.ok(!m.deviceState.alex.dismissed.includes('chat:D:alex+bob'));
    assert.ok(m.deviceState.alex.dismissed.includes('chat:D:alex+zoe'));

    IDX.state.memory.resetChar('alex', 'history');
    assert.deepEqual(m.deviceState.alex.dismissed, ['shared:news:1', 'app:mail:1']);
    assert.ok(m.homeLayouts.alex);
    IDX.state.memory.resetChar('alex', 'all');
    assert.equal(m.deviceState.alex, undefined);
    assert.equal(m.homeLayouts.alex, undefined);

    // Versioned chat:<ckey>:<ver> dismissed IDs in rewriteCharId, deleteChar, and resetChar (bare IDs stay compatible).
    m.cast.nora = { id: 'nora', name: 'Nora' };
    m.cast.zoe = { id: 'zoe', name: 'Zoe' };
    m.cast.sam = { id: 'sam', name: 'Sam' };
    m.deviceState.alex = {
        dismissed: [
            'chat:D:alex+nora:4-0a1b2c3d',
            'chat:D:alex+nora',
            'chat:D:nora:deadbeef',
            'chat:G:alex+nora+zoe:2-11223344',
            'chat:D:alex+zoe:7-cafe0001',
            'chat:D:alex+zoe:sam',
            'chat:D:alex+sam:3-feedface',
            'chat:G:CREW:5-aabbccdd',
            'chat:G:KEEP:1-00112233',
            'shared:news:2',
        ],
        blocked: [],
    };
    MEM.rewriteCharId(m, 'nora', 'sam', { merge: true });
    assert.ok(m.deviceState.alex.dismissed.includes('chat:D:alex+sam:4-0a1b2c3d'));
    assert.ok(m.deviceState.alex.dismissed.includes('chat:D:alex+sam'));
    assert.ok(m.deviceState.alex.dismissed.includes('chat:D:sam:deadbeef'));
    assert.ok(m.deviceState.alex.dismissed.includes('chat:G:alex+sam+zoe:2-11223344'));
    assert.ok(!m.deviceState.alex.dismissed.some(x => x.includes('nora')));

    IDX.state.memory.deleteChar('sam', false);
    assert.ok(!m.deviceState.alex.dismissed.includes('chat:D:alex+sam:4-0a1b2c3d'));
    assert.ok(!m.deviceState.alex.dismissed.includes('chat:D:alex+sam:3-feedface'));
    assert.ok(!m.deviceState.alex.dismissed.includes('chat:D:alex+sam'));
    assert.ok(!m.deviceState.alex.dismissed.includes('chat:D:sam:deadbeef'));
    assert.ok(m.deviceState.alex.dismissed.includes('chat:D:alex+zoe:sam'), 'version token matching deleted id must not drop unrelated DM');

    m.blocks = {
        b_crew: { id: 'b_crew', pov: 'alex', ckey: 'G:CREW', msgs: [{ by: 'alex', text: 'hi' }] },
        b_keep: { id: 'b_keep', pov: 'zoe', ckey: 'G:KEEP', msgs: [{ by: 'zoe', text: 'stay' }] },
    };
    m.deviceState.zoe = {
        dismissed: ['chat:D:alex+zoe:7-cafe0001', 'chat:D:alex+zoe', 'chat:D:zoe:9-12345678', 'app:mail:9'],
        blocked: [],
    };
    IDX.state.memory.resetChar('alex', 'history');
    assert.ok(!m.deviceState.alex.dismissed.includes('chat:D:alex+zoe:7-cafe0001'));
    assert.ok(!m.deviceState.alex.dismissed.includes('chat:D:alex+zoe:sam'));
    assert.ok(!m.deviceState.alex.dismissed.includes('chat:G:CREW:5-aabbccdd'));
    assert.ok(m.deviceState.alex.dismissed.includes('chat:G:KEEP:1-00112233'));
    assert.ok(m.deviceState.alex.dismissed.includes('shared:news:2'));
    // Second participant in D:alex+zoe:<ver> is cleared, while a group ckey with a surviving block is preserved.
    m.blocks.b_sh_zoe = { id: 'b_sh_zoe', pov: 'zoe', ckey: 'G:SHARED', msgs: [{ by: 'zoe', text: 'mine' }] };
    m.blocks.b_sh_alex = { id: 'b_sh_alex', pov: 'alex', ckey: 'G:SHARED', msgs: [{ by: 'alex', text: 'keep' }] };
    m.deviceState.zoe.dismissed.push('chat:G:SHARED:6-99887766');
    IDX.state.memory.resetChar('zoe', 'history');
    assert.deepEqual(m.deviceState.zoe.dismissed, ['app:mail:9', 'chat:G:SHARED:6-99887766']);
    delete m.blocks.b_sh_alex;
    m.blocks.b_sh_zoe2 = { id: 'b_sh_zoe2', pov: 'zoe', ckey: 'G:SHARED', msgs: [{ by: 'zoe', text: 'last' }] };
    IDX.state.memory.resetChar('zoe', 'history');
    assert.deepEqual(m.deviceState.zoe.dismissed, ['app:mail:9']);

    // appkits .top WCAG contrast >= 4.5:1 across all 8 packs for both ink and small text.
    const kitCss = kitCode('forum').css;
    const mixM = /\.top\{[^}]*color-mix\(in srgb,var\(--accent[^)]*\)\)\s*(\d+)%/.exec(kitCss);
    assert.ok(mixM, 'expected accent color-mix percentage in appkits .top');
    const pct = Number(mixM[1]) / 100;
    const hex = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
    const lum = ([r, g, b]) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
    const cr = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    const mix = (a, b, t) => a.map((v, i) => v * t + b[i] * (1 - t));
    for (const p of PT.THEME_PACK_LIST) {
        const bg = mix(hex(p.palette.accent), hex(p.palette.surface), pct);
        const fg = hex(p.palette.fg);
        assert.ok(cr(bg, fg) >= 7, `${p.id} .top fg contrast too low`);
        assert.ok(cr(bg, mix(fg, bg, 0.82)) >= 4.5, `${p.id} .top small contrast too low`);
    }

    // N1-N5 & L10 misc.
    assert.equal(PT.EMOJI_BANKS.kaomoji.shock[1], 'Σ(°△°)');
    assert.ok(PT.formatThemeDate({ date: '0042-01-01' }).includes('42'));
    // 0042-01-01 is Wednesday in proleptic Gregorian (1942-01-01 was Thursday).
    assert.ok(PT.formatThemeDate({ date: '0042-01-01' }).startsWith('Wed,'));
    assert.equal(PT.appTerm({}, 'chats', 'encrypted', 'CustomFallback'), 'Encrypted');
    assert.equal(PT.sanitizeThemeLayer({ radius: -5 }).radius, 0);
    assert.equal(PT.sanitizeThemeLayer({ radius: '-5' }).radius, 0);
    assert.deepEqual(PT.sanitizeAppSkin({ icon: 123, color: {}, iconImage: ['x'] }), {});
    assert.equal(AM.isMeaningfulMemory({ phoneTheme: { carrier: 'X' } }), true);
    assert.equal(AM.isMeaningfulMemory({ phoneThemes: { alex: { carrier: 'X' } } }), true);
    assert.equal(AM.isMeaningfulMemory({ phoneTheme: null, phoneThemes: {} }), false);
});

/* ------------------------------------------------------------------ 9. P6A-1B Regression Tests (T1–T8) */
const flushMicro = async (n = 4) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

test('P6A-1B T1: locked srcdoc redaction, write-only passcode, banner suppression, and lock-state gates', async () => {
    const { m } = resetSt();
    m.cast.ghost = { id: 'ghost', name: 'VesperaGhost', handle: 'vghost', hideFromMe: true };
    m.blocks['u:t1'] = {
        key: 'u:t1', kind: 'user', user: true, order: 1, pov: 'alex', ckey: 'D:alex+maya', at: 1000,
        script: '[[PHONE:ALEX:WITH=MAYA]]\n[MAYA] [14:05] SecretBody99\n[ALERT: news | BannerSecret88]',
    };
    m.phones.alex.feeds.notes = [{ title: 'PrivateNote77', body: 'VaultBody77' }];
    IDX.rebuildEngine();
    IDX.setDeviceState('alex', { locked: true, passcode: '1337', passcodeHint: 'year' }, { refresh: false });
    IDX.openPopout({ pov: 'alex', screen: 'apps' });
    const host = docObj.getElementById('phx-popout');
    const lockedDoc = host.querySelector('iframe.phx-pop-frame').srcdoc;
    assert.ok(!lockedDoc.includes('1337'), 'no plaintext passcode in locked srcdoc');
    assert.ok(!lockedDoc.includes('data-search-index='), 'no search index in locked srcdoc');
    assert.ok(!lockedDoc.includes('SecretBody99'), 'no chat body in locked srcdoc');
    assert.ok(!lockedDoc.includes('PrivateNote77') && !lockedDoc.includes('VaultBody77'), 'no app body in locked srcdoc');
    assert.ok(!lockedDoc.includes('BannerSecret88'), 'no alert banner text in locked srcdoc');
    assert.ok(!lockedDoc.includes('class="qt-banner '), 'no .qt-banner element while passcode-locked');
    assert.ok(!lockedDoc.includes('class="qt-nc-row'), 'no NC rows while passcode-locked');
    assert.ok(!lockedDoc.includes('data-set="device.passcode"'), 'no settingsModel while passcode-locked');
    assert.ok(lockedDoc.includes('data-has-passcode="1"'));
    assert.ok(lockedDoc.includes('data-screen="apps"') && lockedDoc.includes('data-screen="chat"'));

    // .qt-banner suppressed under DND and filtered by HAS_SPOILER.
    const e = IDX.api.E();
    const thAlert = e.parseThread('[[PHONE:ALEX:WITH=MAYA]]\n[ALERT: news | NormalAlert]\n[ALERT: news | VesperaGhost spotted]', '', { allowEmpty: true });
    const dndHtml = e.renderPhone(thAlert, { interactive: true, deviceState: { dnd: true } });
    assert.ok(!dndHtml.includes('class="qt-banner '));
    const spHtml = e.renderPhone(thAlert, { interactive: true, deviceState: {} });
    assert.ok(spHtml.includes('<div class="qt-banner glass"><small>🔔'));
    assert.ok(spHtml.includes('<div>NormalAlert</div>'));
    assert.ok(!spHtml.includes('<div>VesperaGhost spotted</div>'));

    // Mutations rejected while passcode-locked; piggybacked fields stripped on verified unlock; msg.code trimmed.
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'device.passcode', value: '' });
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'device.passcodeHint', value: 'hacked' });
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'device.dnd', value: true });
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'device.blockAdd', value: 'maya' });
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'char.handle', value: 'Pwned' });
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'theme.pack', value: 'clean-light' });
    sendPopMsg({ phx: 'homelayout', owner: 'alex', patch: { launcher: 'list' } });
    sendPopMsg({ phx: 'devicestate', owner: 'alex', patch: { dnd: true, airplane: true }, block: { cid: 'maya', on: true }, dismissNotif: 'x:1' });
    sendPopMsg({ phx: 'devicestate', owner: 'alex', patch: { locked: false }, code: '0000' });
    sendPopMsg({ phx: 'markallread', owner: 'alex', dismissIds: ['msg:1'] });
    sendPopMsg({ phx: 'openchat', owner: 'alex', target: 'D:alex+bob' });
    sendPopMsg({ phx: 'seen', owner: 'alex', key: 'notes' });
    await flushMicro();
    let dev = IDX.getDeviceState('alex');
    assert.equal(dev.locked, true);
    assert.equal(dev.passcode, '1337');
    assert.equal(dev.passcodeHint, 'year');
    assert.equal(dev.dnd, false);
    assert.equal(dev.airplane, false);
    assert.deepEqual(dev.blocked, []);
    assert.deepEqual(dev.dismissed, []);
    assert.equal(m.cast.alex.handle, 'Alex');
    assert.equal(m.phoneThemes?.alex?.pack, undefined);
    assert.equal(IDX.getHomeLayout('alex')?.launcher ?? 'folders', 'folders');
    assert.equal(IDX.state.pop.ckey, 'D:alex+maya');

    // Verified unlock with trimmed code + piggybacked dnd/block forces refresh and ignores piggyback.
    sendPopMsg({ phx: 'devicestate', owner: 'alex', patch: { locked: false, dnd: true }, block: { cid: 'maya', on: true }, code: ' 1337 ', refresh: false });
    await flushMicro();
    dev = IDX.getDeviceState('alex');
    assert.equal(dev.locked, false);
    assert.equal(dev.dnd, false);
    assert.deepEqual(dev.blocked, []);
    assert.ok(host.querySelector('iframe.phx-pop-frame').srcdoc.includes('SecretBody99'), 'host refreshed unlocked srcdoc');

    // VM passcode unlock sends refresh: true and does not clobber remembered screen.
    const lockedVmHtml = e.renderPhone(thAlert, { interactive: true, deviceState: { locked: true, passcode: '1337' }, startScreen: 'phxsettings' });
    const lvm = runIframeVm(lockedVmHtml);
    assert.equal(lvm.root.querySelector('[data-act="nc-markall"]').hidden, true);
    lvm.root.querySelector('[data-act="cc"]').click();
    assert.equal(lvm.root.querySelector('[data-act="nc-markall"]').hidden, true);
    lvm.root.querySelector('[data-lock-input]').value = ' 1337 ';
    lvm.root.querySelector('[data-act="unlock"]').click();
    assert.ok(lvm.posted.some(p => p.phx === 'devicestate' && p.patch?.locked === false && p.code === '1337' && p.refresh === true));
    assert.ok(!lvm.posted.some(p => p.phx === 'screen' && p.screen === 'chat'));

    // Unlocked Settings renders write-only passcode field + passcode-clear action.
    IDX.openPopout({ pov: 'alex', screen: 'phxsettings' });
    const setDoc = host.querySelector('iframe.phx-pop-frame').srcdoc;
    assert.ok(!setDoc.includes('1337'), 'passcode never echoed in unlocked Settings srcdoc');
    assert.ok(/type="password"[^>]*data-set="device\.passcode"|data-set="device\.passcode"[^>]*type="password"/.test(setDoc));
    assert.ok(setDoc.includes('Set (••••)'));
    assert.ok(setDoc.includes('autocomplete="new-password"'));
    assert.ok(setDoc.includes('data-a="passcode-clear"'));
    sendPopMsg({ phx: 'setaction', owner: 'alex', a: 'passcode-clear' });
    await flushMicro();
    assert.equal(IDX.getDeviceState('alex').passcode, '');

    // Empty-passcode lock blocks setting a passcode and re-enables CC controls on unlock without refresh.
    IDX.setDeviceState('alex', { locked: true, passcode: '' }, { refresh: true });
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'device.passcode', value: '4242' });
    await flushMicro();
    assert.equal(IDX.getDeviceState('alex').passcode, '');
    const noPinHtml = e.renderPhone(thAlert, { interactive: true, deviceState: { locked: true, passcode: '' }, startScreen: 'apps' });
    const npVm = runIframeVm(noPinHtml);
    const dndTile = npVm.root.querySelector('[data-act="cc-toggle"][data-k="dnd"]');
    const ccRange = npVm.root.querySelector('[data-cc-range="textSize"]');
    const markBtn = npVm.root.querySelector('[data-act="nc-markall"]');
    assert.equal(dndTile.disabled, true);
    assert.equal(ccRange.disabled, true);
    assert.equal(markBtn.hidden, true);
    npVm.root.querySelector('[data-act="unlock"]').click();
    assert.equal(dndTile.disabled, false);
    assert.equal(ccRange.disabled, false);
    assert.equal(markBtn.hidden, false);
    npVm.root.querySelector('[data-act="cc"]').click();
    assert.equal(markBtn.hidden, true, 'nc-markall hidden on CC tab');

    // Overlay LOCK (cur.locked === false) blocks wiping passcode; extLockedPov does not leak across POVs.
    IDX.setDeviceState('alex', { locked: false, passcode: '2468' }, { refresh: false });
    m.cast.alex.overlays = ['LOCK'];
    IDX.rebuildEngine();
    IDX.openPopout({ pov: 'alex', screen: 'apps', lock: true });
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'device.passcode', value: '' });
    sendPopMsg({ phx: 'setaction', owner: 'alex', a: 'passcode-clear' });
    await flushMicro();
    assert.equal(IDX.getDeviceState('alex').passcode, '2468');
    IDX.closePopout();
    IDX.state.pop.pov = 'bob';
    assert.equal(PSH.isPopLockedWith({ state: IDX.state, mem: () => m }, 'bob'), false);
    assert.equal(PSH.isPopLockedWith({ state: IDX.state, mem: () => m }, 'alex'), true);
});

test('P6A-1B T2: postMessage source/origin, non-parent phxUnlock, ownerOk, pruned legacy settings/actions, no plot', async () => {
    const { m, s } = resetSt();
    let popupCalls = 0;
    stCtx.callGenericPopup = async () => { popupCalls++; return true; };
    m.events = [{ id: 'ev1', name: 'Storm', type: 'text', enabled: true }];
    m.homeLayout = { items: ['chats', 'news'] };
    await IDX.setThemeField('phone', 'carrier', 'AlexNet', { ownerId: 'alex' });
    IDX.setDeviceState('alex', { passcode: '5555' }, { refresh: false });
    IDX.openPopout({ pov: 'alex', screen: 'apps' });
    const pop = docObj.querySelector('#phx-popout iframe.phx-pop-frame');
    const evilWin = {};
    const msgs = [
        { phx: 'devicestate', owner: 'alex', patch: { dnd: true } },
        { phx: 'homelayout', owner: 'alex', patch: { launcher: 'list' } },
        { phx: 'markallread', owner: 'alex', dismissIds: ['msg:evil'] },
        { phx: 'setting', owner: 'alex', key: 'char.handle', value: 'Evil' },
        { phx: 'setaction', owner: 'alex', a: 'lock-now' },
    ];
    for (const data of msgs) {
        windowObj.dispatch('message', { data: Object.assign({ frameId: 'popout' }, data), source: evilWin, origin: windowObj.location.origin });
        windowObj.dispatch('message', { data: Object.assign({ frameId: 'popout' }, data), source: pop.contentWindow, origin: 'null' });
    }
    await flushMicro();
    assert.equal(IDX.getDeviceState('alex').dnd, false);
    assert.equal(IDX.getDeviceState('alex').locked, false);
    assert.deepEqual(IDX.getDeviceState('alex').dismissed, []);
    assert.equal(IDX.getHomeLayout('alex')?.launcher ?? 'folders', 'folders');
    assert.equal(m.cast.alex.handle, 'Alex');

    // Non-parent phxUnlock ignored in VM; parent phxUnlock accepted.
    const e = IDX.api.E();
    const th = e.parseThread('[[PHONE:ALEX:WITH=MAYA]]', '', { allowEmpty: true });
    const lvm = runIframeVm(e.renderPhone(th, { interactive: true, deviceState: { locked: true }, startScreen: 'apps' }));
    lvm.emitWin('message', { source: {}, data: { phxUnlock: true } });
    assert.equal(lvm.root.querySelector('.qt-screen[data-screen="lock"]').classList.contains('is-active'), true);
    lvm.emitWin('message', { source: lvm.parent, data: { phxUnlock: true } });
    assert.equal(lvm.root.querySelector('.qt-screen[data-screen="apps"]').classList.contains('is-active'), true);

    // Wrong-owner char.*, phoneLook.*, actAs (explicit wrong rejected; omitted kept for Phase 0).
    s.actAs = false;
    const origSize = s.phoneLook.textSize;
    sendPopMsg({ phx: 'setting', owner: 'bob', key: 'char.handle', value: 'Stale' });
    sendPopMsg({ phx: 'setting', owner: 'bob', key: 'phoneLook.textSize', value: 1.5 });
    sendPopMsg({ phx: 'setting', owner: 'bob', key: 'actAs', value: true });
    sendPopMsg({ phx: 'setting', owner: '', key: 'actAs', value: true });
    await flushMicro();
    assert.equal(m.cast.alex.handle, 'Alex');
    assert.equal(s.phoneLook.textSize, origSize);
    assert.equal(s.actAs, false);
    sendPopMsg({ phx: 'setting', key: 'actAs', value: true });
    await flushMicro();
    assert.equal(s.actAs, true);

    // Wrong-owner setaction & pruned legacy setactions (even with matching owner).
    for (const a of ['theme-reset', 'lock-now', 'passcode-clear', 'setstart', 'extsettings', 'homereset']) {
        sendPopMsg({ phx: 'setaction', owner: 'bob', a });
    }
    for (const a of ['delete', 'reset-history', 'reset-apps', 'reset-all', 'buildapp', 'refreshapps', 'manage']) {
        sendPopMsg({ phx: 'setaction', owner: 'alex', a });
    }
    await flushMicro();
    assert.equal(popupCalls, 0);
    assert.ok(m.cast.alex);
    assert.equal(m.phoneThemes.alex.carrier, 'AlexNet');
    assert.equal(IDX.getDeviceState('alex').locked, false);
    assert.equal(IDX.getDeviceState('alex').passcode, '5555');

    // homereset with empty pov must not wipe legacy m.homeLayout.
    assert.equal(PSH.handleDiegeticSettingActionWith({ state: { pop: { pov: '' } }, mem: () => m }, 'homereset', { ownerOk: true }), true);
    assert.deepEqual(m.homeLayout, { items: ['chats', 'news'] });

    // Pruned author-only PHONE_BOOL_SETTINGS.
    const prevReplies = s.ai.replies;
    const prevQueue = s.story.queue;
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'ai.replies', value: !prevReplies });
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'story.queue', value: !prevQueue });
    await flushMicro();
    assert.equal(s.ai.replies, prevReplies);
    assert.equal(s.story.queue, prevQueue);

    // Removed d.phx === 'plot' and act === 'plot'.
    IDX.state.trayOpen = false;
    sendPopMsg({ phx: 'plot', owner: 'alex', a: 'toggle', id: 'ev1' });
    sendPopMsg({ phx: 'plot', owner: 'alex', a: 'queue' });
    await flushMicro();
    assert.equal(m.events[0].enabled, true);
    assert.equal(IDX.state.trayOpen, false);
    const pvm = runIframeVm('<div class="qt-phone-frame is-interactive" data-owner="ALEX" data-start="apps"><div class="qt-screen is-active" data-screen="apps"><button data-act="plot" data-a="queue">P</button></div></div>');
    pvm.root.querySelector('[data-act="plot"]').click();
    assert.ok(!pvm.posted.some(p => p.phx === 'plot'));
});

test('P6A-1B T3: Director XSS, redaction, async/epoch guards, double-click, idempotency, and drafts', async () => {
    const { m, s } = resetSt();
    // XSS & non-array guards.
    const evHtml = PSH.renderDirectorDrawerHtml({
        pov: 'alex', povs: 'bad', actions: null, suggestions: 'bad', log: 123,
        events: [{ id: 'e1', name: '<script>x</script>', type: '<b>t</b>', enabled: true, runs: '<img src=x onerror=1>', status: 'ok' }],
    }, { tab: 'ev' });
    assert.ok(!evHtml.includes('<img') && !evHtml.includes('<script>') && !evHtml.includes('fired'));
    const calHtml = PSH.renderDirectorDrawerHtml({
        pov: 'alex',
        calendar: { days: [{ label: 'Mon', items: [{ k: 'ev evil" onclick="1', t: '<img src=1>' }] }, { label: 'Tue', items: 'bad' }] },
    }, { tab: 'cal' });
    assert.ok(calHtml.includes('phx-dir-di--evevilonclick1'));
    assert.ok(!calHtml.includes('onclick="1') && !calHtml.includes('<img src=1>'));
    const pmInf = PSH.buildPlotModel({ m: { events: [{ id: 'e1', name: 'A', runs: Infinity }], eventLog: [{ id: 'l1', name: 'A', turn: Infinity }] }, pov: 'alex' });
    assert.equal(pmInf.events[0].runs, 0);
    assert.equal(pmInf.log[0].turn, 0);

    // runCustomAction error toast uses redactSecrets + escapeHtml: true.
    const origErr = globalThis.toastr.error;
    const errCalls = [];
    globalThis.toastr.error = (msg, title, opts) => { errCalls.push({ msg, title, opts }); return {}; };
    try {
        s.ai.apiKey = 'sk-secret-xyz-123456';
        stCtx.generateRaw = async () => { throw new Error('boom <b>sk-secret-xyz-123456</b>'); };
        await IDX.runCustomAction(-1, 'alex', 'Say hi');
    } finally {
        globalThis.toastr.error = origErr;
    }
    assert.equal(errCalls.length, 1);
    assert.equal(errCalls[0].opts?.escapeHtml, true);
    assert.ok(!errCalls[0].msg.includes('sk-secret-xyz-123456'));

    // hideFromMe filtering/redaction + hidden worldSheet.sections.calendar.
    m.cast.ghost = { id: 'ghost', name: 'VesperaGhost', handle: 'vghost', hideFromMe: true, hasPhone: true };
    const ws = IDX.worldSheet();
    ws.sections.calendar = { text: 'HiddenCalSecret', hidden: true };
    m.events = [
        { id: 'ev1', name: 'Public Storm', type: 'text', enabled: true, prompt: 'Rain' },
        { id: 'evHid', name: 'Secret Plot', type: 'text', enabled: true, hideFromMe: true },
        { id: 'evRef', name: 'Meet VesperaGhost tonight', type: 'text', enabled: true },
    ];
    m.suggestions = [
        { id: 'sgHid', eventId: 'evHid', name: 'Hidden Idea', prompt: 'Nope' },
        { id: 'sg1', eventId: 'ev1', name: 'Idea about VesperaGhost', prompt: 'Do it' },
    ];
    m.eventLog = [
        { id: 'lgHid', eventId: 'evHid', name: 'Hidden Log', summary: 'Nope', turn: 1 },
        { id: 'lg1', eventId: 'ev1', name: 'Fired', summary: 'Saw VesperaGhost', turn: 2 },
    ];
    IDX.openPopout({ pov: 'alex', screen: 'apps', director: true });
    const host = docObj.getElementById('phx-popout');
    const drawer = host.querySelector('[data-pop-director]');
    for (const tab of ['dir', 'ev', 'sg', 'cal', 'log']) {
        IDX.toggleDirectorDrawer(true, { tab });
        assert.ok(!drawer.innerHTML.includes('VesperaGhost'), `no hidden name in tab ${tab}`);
        assert.ok(!drawer.innerHTML.includes('Secret Plot') && !drawer.innerHTML.includes('Hidden Idea') && !drawer.innerHTML.includes('Hidden Log'));
        assert.ok(!drawer.innerHTML.includes('HiddenCalSecret'));
    }

    // Toggle ev1 OFF then back ON when ev1.state === undefined.
    assert.equal(m.events[0].state, undefined);
    IDX.toggleDirectorDrawer(true, { tab: 'ev' });
    drawer.querySelector('[data-pop-plot="toggle"][data-id="ev1"]').click();
    await flushMicro();
    assert.equal(m.events[0].enabled, false);
    drawer.querySelector('[data-pop-plot="toggle"][data-id="ev1"]').click();
    await flushMicro();
    assert.equal(m.events[0].enabled, true);
    assert.equal(m.events[0].state.delayedUntil, null);

    // direct with target: 'toString' falls back to DIRECTOR_TARGETS.text.
    let seenPrompt = '';
    stCtx.generateRaw = async arg => { seenPrompt = typeof arg === 'string' ? arg : JSON.stringify(arg); return JSON.stringify({ phones: [] }); };
    IDX.toggleDirectorDrawer(true, { tab: 'dir' });
    drawer.querySelector('[data-pop-field="text"]').value = 'Ping Maya';
    drawer.querySelector('[data-pop-field="target"]').value = 'toString';
    drawer.querySelector('[data-pop-plot="direct"]').click();
    await flushMicro(8);
    assert.ok(seenPrompt.includes('as texts in a chat Alex is in'));
    assert.ok(!seenPrompt.includes('function toString'));

    // Draft preservation across renderPopout / setPopMode, and clearing innerHTML when closed or !pov.
    IDX.toggleDirectorDrawer(true, { tab: 'dir' });
    drawer.querySelector('[data-pop-field="text"]').value = 'Keep this draft';
    IDX.renderPopout();
    assert.equal(drawer.querySelector('[data-pop-field="text"]').value, 'Keep this draft');
    IDX.setPopMode('compact');
    assert.equal(drawer.querySelector('[data-pop-field="text"]').value, 'Keep this draft');
    IDX.setPopMode('float');
    IDX.toggleDirectorDrawer(false);
    assert.equal(drawer.hidden, true);
    assert.equal(drawer.innerHTML, '');

    // Closing drawer mid-await on undo keeps it closed.
    let resolvePopup;
    stCtx.callGenericPopup = () => new Promise(r => { resolvePopup = r; });
    IDX.toggleDirectorDrawer(true, { tab: 'log' });
    drawer.querySelector('[data-pop-plot="undo"][data-id="lg1"]').click();
    IDX.toggleDirectorDrawer(false);
    resolvePopup(false);
    await flushMicro(6);
    assert.equal(IDX.state.directorOpen, false);

    // Chat switch mid-await on undo does not touch new chat's eventLog.
    IDX.toggleDirectorDrawer(true, { tab: 'log' });
    drawer.querySelector('[data-pop-plot="undo"][data-id="lg1"]').click();
    const m2 = MEM.emptyMemory('p6a-chat-2');
    m2.cast = { alex: { id: 'alex', name: 'Alex', hasPhone: true } };
    m2.phones = { alex: { feeds: {}, apps: [], appState: {} } };
    m2.eventLog = [{ id: 'lg1', name: 'Other chat log', summary: 'Stay', turn: 1 }];
    IDX.resetChatTransientState();
    IDX.state.memory.mem = m2;
    resolvePopup(true);
    await flushMicro(6);
    assert.equal(m2.eventLog.length, 1);

    // Double-click lock + bindDirectorDrawer idempotency + error forwarding.
    const mini = createMiniDom();
    const fakeHost = mini.makeNode('div');
    fakeHost.innerHTML = '<div data-pop-director><button type="button" data-pop-plot="fire" data-id="e1">Fire</button></div>';
    let calls = 0, rel;
    const errs = [];
    const h = { onPlotAction: () => { calls++; return new Promise((_res, rej) => { rel = rej; }); }, onError: err => errs.push(err.message) };
    PSH.bindDirectorDrawer(fakeHost, h);
    PSH.bindDirectorDrawer(fakeHost, h);
    const btn = fakeHost.querySelector('[data-pop-plot="fire"]');
    btn.click();
    btn.click();
    assert.equal(calls, 1);
    assert.equal(btn.disabled, true);
    rel(new Error('boom'));
    await flushMicro(6);
    assert.equal(btn.disabled, false);
    assert.deepEqual(errs, ['boom']);
});

test('P6A-1B T4: saveRecord explicit FX, replaceAmbient, inline isolation, battery & deviceState guards', async () => {
    const { m, s } = resetSt();
    s.ai.auto = false;
    s.autoPopout = false;
    // Auto-detected rain & unknown-sender HACK are excluded from persistent deviceState.
    stCtx.chat = [{
        name: 'Maya', is_user: false, send_date: 't1',
        mes: 'It was pouring rain outside.\n```phone\n[[PHONE:ALEX:WITH=UNKNOWN]]\n[UNKNOWN] [10:00] Hello\n```',
    }];
    await IDX.onReceived(0);
    assert.deepEqual(IDX.getDeviceState('alex').fx, []);
    assert.equal(IDX.getDeviceState('alex').damage, 'none');

    // Explicit RAIN -> SNOW -> none (replaceAmbient) and CRACK -> 'cracked'.
    stCtx.chat.push({ name: 'Maya', is_user: false, send_date: 't2', mes: '```phone\n[[PHONE:ALEX:WITH=MAYA:RAIN:CRACK]]\n[MAYA] [10:01] Wet\n```' });
    await IDX.onReceived(1);
    assert.deepEqual(IDX.getDeviceState('alex').fx, ['RAIN']);
    assert.equal(IDX.getDeviceState('alex').damage, 'cracked');

    stCtx.chat.push({ name: 'Maya', is_user: false, send_date: 't3', mes: '```phone\n[[PHONE:ALEX:WITH=MAYA:SNOW]]\n[MAYA] [10:02] Cold\n```' });
    await IDX.onReceived(2);
    assert.deepEqual(IDX.getDeviceState('alex').fx, ['SNOW']);

    stCtx.chat.push({ name: 'Maya', is_user: false, send_date: 't4', mes: '```phone\n[[PHONE:ALEX:WITH=MAYA]]\n[MAYA] [10:03] Clear\n```' });
    await IDX.onReceived(3);
    assert.deepEqual(IDX.getDeviceState('alex').fx, []);

    // Editing an older message does not overwrite current deviceState.
    stCtx.chat[0].mes = '```phone\n[[PHONE:ALEX:WITH=MAYA:RAIN:DEAD]]\n[MAYA] [10:00] Old\n```';
    await IDX.onReceived(3);
    assert.deepEqual(IDX.getDeviceState('alex').fx, []);
    assert.ok(IDX.getDeviceState('alex').battery > 0);

    // Historical non-interactive render ignores story.deviceState.
    IDX.setDeviceState('alex', { locked: true, battery: 0, fx: ['RAIN'], damage: 'hacked' }, { refresh: false });
    const e = IDX.rebuildEngine();
    const thPlain = e.parseThread('[[PHONE:ALEX:WITH=MAYA]]\n[MAYA] [10:05] Hi', '', { allowEmpty: true });
    const histHtml = e.renderPhone(thPlain, { interactive: false });
    assert.ok(!histHtml.includes('qt-lock-screen is-active'));
    assert.ok(/data-fx=""/.test(histHtml), `expected empty data-fx on historical inline render, got: ${(/data-fx="[^"]*"/.exec(histHtml) || [])[0]}`);

    // GLITCH cleared when damage set to 'none'.
    IDX.setDeviceState('alex', { damage: 'glitch', fx: ['GLITCH', 'RAIN'] }, { refresh: false });
    const cleared = IDX.setDeviceState('alex', { damage: 'none' }, { refresh: false });
    assert.ok(!cleared.fx.includes('GLITCH') && cleared.fx.includes('RAIN'));

    // BATTERY=0, BATTERY=80 overriding device DEAD, battery: 12 not clamped to 9.
    const thB0 = e.parseThread('[[PHONE:ALEX:WITH=MAYA:BATTERY=0]]', '', { allowEmpty: true });
    assert.equal(thB0.battery, 0);
    const thB80 = e.parseThread('[[PHONE:ALEX:WITH=MAYA:BATTERY=80]]', '', { allowEmpty: true });
    const b80Html = e.renderPhone(thB80, { interactive: true, deviceState: { battery: 0 } });
    assert.ok(b80Html.includes('80%'));
    const b12Html = e.renderPhone(thPlain, { interactive: true, deviceState: { battery: 12 } });
    assert.ok(b12Html.includes('12%'));

    // deviceFxTokens strict numeric guard, invalid patch keeps cur, normOwner rejects __proto__, MAX_BLOCKED = 200.
    assert.deepEqual(PSH.deviceFxTokens({ battery: null, signal: '' }), []);
    assert.deepEqual(PSH.deviceFxTokens({ battery: '0', signal: [] }), []);
    IDX.setDeviceState('alex', { battery: 64, signal: 3, damage: 'cracked' }, { refresh: false });
    const kept = IDX.setDeviceState('alex', { battery: 'bad', signal: null, damage: 'nope', dnd: 'yes' }, { refresh: false });
    assert.equal(kept.battery, 64);
    assert.equal(kept.signal, 3);
    assert.equal(kept.damage, 'cracked');
    assert.equal(IDX.setDeviceState('__proto__', { dnd: true }), null);
    assert.equal(Object.prototype.hasOwnProperty.call(m.deviceState, 'proto'), false);
    const many = Array.from({ length: 220 }, (_, i) => `u${i}`);
    assert.equal(IDX.setDeviceState('alex', { blocked: many }, { refresh: false }).blocked.length, 200);
});

test('P6A-1B T5: lock/passcode sync, sounds & widget refresh, decorateMessage sig, import & legacy phxplot', async () => {
    const { m, s } = resetSt();
    IDX.openPopout({ pov: 'alex', screen: 'phxsettings' });
    const host = docObj.getElementById('phx-popout');
    // Passcode edit refreshes hash -> cc-lock syncs data-pop-locked -> unlock syncs back.
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'device.passcode', value: '7788' });
    await flushMicro();
    assert.ok(host.querySelector('iframe.phx-pop-frame').srcdoc.includes('data-has-passcode="1"'));
    sendPopMsg({ phx: 'devicestate', owner: 'alex', patch: { locked: true }, refresh: true });
    await flushMicro();
    assert.equal(host.getAttribute('data-pop-locked'), '1');
    assert.equal(host.querySelector('.phx-pop-menu [data-pop="unlock-bypass"]').hidden, false);
    sendPopMsg({ phx: 'devicestate', owner: 'alex', patch: { locked: false }, code: '7788', refresh: true });
    await flushMicro();
    assert.equal(host.getAttribute('data-pop-locked'), '0');
    assert.equal(host.querySelector('.phx-pop-menu [data-pop="unlock-bypass"]').hidden, true);

    // setDeviceState with refresh: false still syncs chrome.
    IDX.setDeviceState('alex', { locked: true, passcode: '' }, { refresh: false });
    assert.equal(host.getAttribute('data-pop-locked'), '1');
    IDX.setDeviceState('alex', { locked: false }, { refresh: false });
    assert.equal(host.getAttribute('data-pop-locked'), '0');

    // Overlay LOCK unlock persists across renderPopout; openPopout({ lock: true }) resets bypassLock.
    m.cast.alex.overlays = ['LOCK'];
    IDX.rebuildEngine();
    IDX.openPopout({ pov: 'alex', screen: 'apps', lock: true });
    assert.equal(host.getAttribute('data-pop-locked'), '1');
    sendPopMsg({ phx: 'devicestate', owner: 'alex', patch: { locked: false }, refresh: false });
    await flushMicro();
    assert.equal(IDX.state.pop.bypassLock, true);
    IDX.renderPopout();
    assert.equal(host.getAttribute('data-pop-locked'), '0');
    IDX.openPopout({ pov: 'alex', screen: 'apps', lock: true });
    assert.equal(IDX.state.pop.bypassLock, false);
    assert.equal(host.getAttribute('data-pop-locked'), '1');
    delete m.cast.alex.overlays;
    IDX.rebuildEngine();

    // dev.fx: ['LOCK'] locks renderPopout and is cleared by unlock-bypass.
    IDX.setDeviceState('alex', { locked: false, fx: ['LOCK'] }, { refresh: true });
    assert.equal(host.getAttribute('data-pop-locked'), '1');
    host.querySelector('.phx-pop-menu [data-pop="unlock-bypass"]').click();
    assert.ok(!IDX.getDeviceState('alex').fx.includes('LOCK'));
    assert.equal(host.getAttribute('data-pop-locked'), '0');

    // phoneLook.sounds survives renderPopout + syncs frame.dataset.sounds and CC tile in VM.
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'phoneLook.sounds', value: true });
    await flushMicro();
    IDX.renderPopout();
    assert.ok(host.querySelector('iframe.phx-pop-frame').srcdoc.includes('data-sounds="1"'));
    const e = IDX.api.E();
    const th = e.parseThread('[[PHONE:ALEX:WITH=MAYA]]', '', { allowEmpty: true });
    const svm = runIframeVm(e.renderPhone(th, { interactive: true, startScreen: 'apps', settingsModel: PSH.buildDiegeticSettingsModel({ owner: m.cast.alex, settings: s }) }));
    const sChk = svm.root.querySelector('[data-set="phoneLook.sounds"]');
    sChk.checked = false;
    sChk.dispatchEvent('change');
    assert.equal(svm.root.querySelector('.qt-phone-frame').dataset.sounds, '0');
    assert.equal(svm.root.querySelector('[data-act="cc-toggle"][data-k="sounds"]').classList.contains('is-on'), false);

    // home.widget.* triggers refresh.
    const seq0 = IDX.state.popRenderSeq;
    sendPopMsg({ phx: 'setting', owner: 'alex', key: 'home.widget.pinned-note', value: true });
    await flushMicro();
    assert.ok(IDX.state.popRenderSeq > seq0);

    // decorateMessage sig reacts to phoneLook.
    stCtx.chat = [{ name: 'Maya', is_user: false, send_date: 'd1', mes: '```phone\n[[PHONE:ALEX:WITH=MAYA]]\n[MAYA] [11:00] Hi\n```' }];
    const chatEl = hostDom.makeNode('div');
    chatEl.id = 'chat';
    chatEl.innerHTML = '<div class="mes" mesid="0"><div class="mes_text"><div data-phx-slot="0"></div></div></div>';
    docObj.body.appendChild(chatEl);
    IDX.decorateMessage(0);
    const slot = chatEl.querySelector('[data-phx-slot="0"]');
    const sig1 = slot.dataset.sig;
    s.phoneLook.textSize = 1.4;
    IDX.decorateMessage(0);
    assert.notEqual(slot.dataset.sig, sig1);

    // migrateImportedMemory clears bypassLock and extLocked.
    IDX.state.pop.bypassLock = true;
    IDX.state.pop.extLocked = true;
    IDX.migrateImportedMemory({ cast: m.cast, phones: m.phones });
    assert.equal(IDX.state.pop.bypassLock, false);
    assert.equal(IDX.state.pop.extLocked, false);

    // Legacy phxplot lastScreen maps to apps.
    m.phones.alex.lastScreen = { screen: 'phxplot', ckey: '' };
    IDX.state.popScreens = Object.create(null);
    IDX.openPopout({ pov: 'alex' });
    assert.equal(IDX.state.pop.activeScreen, 'apps');
});

test('P6A-1B T6: search caps/spoilers, widgets, notifications, settingsModel, and input validation', async () => {
    const { m } = resetSt();
    // SEARCH_KIND_CAPS overflow (texts <= 100, other kinds not starved).
    const msgs = Array.from({ length: 60 }, (_, i) => ({ kind: 'text', text: `msg ${i}` }));
    const hist = Array.from({ length: 4 }, (_, h) => ({
        ckey: `D:alex+u${h}`, title: `U${h}`, members: ['alex', `u${h}`],
        lines: Array.from({ length: 20 }, (_, i) => ({ text: `h${h}-${i}` })),
    }));
    const idx = PSH.buildSearchIndex({
        ownerId: 'alex',
        th: { ckey: 'D:alex+maya', chat: { title: 'Maya', members: ['alex', 'maya'] }, messages: msgs },
        history: hist,
        extraFeeds: {
            notes: [{ title: 'KeepNote', body: 'ok' }],
            mail: [{ subject: 'KeepMail', body: 'ok' }],
            news: [{ title: 'KeepNews', body: 'ok' }, { title: 'LockedNews', locked: true }],
            forum: ['StrThread', ['ArrThread', 'body'], { title: 'ObjThread', body: 'hi' }],
        },
        photoRoll: [{ img: 'ok.png', caption: 'KeepPhoto' }, { img: 'secret_file.png', caption: 'Innocent' }],
        hasSpoiler: t => /SECRETWORD|secret file/i.test(t),
    });
    assert.equal(idx.filter(x => x.kind === 'texts').length, PSH.SEARCH_KIND_CAPS.texts);
    assert.ok(idx.some(x => x.title === 'KeepNote'));
    assert.ok(idx.some(x => x.title === 'KeepMail'));
    assert.ok(idx.some(x => x.title === 'KeepNews') && !idx.some(x => x.title === 'LockedNews'));
    assert.ok(idx.some(x => x.title === 'KeepPhoto') && !idx.some(x => x.title === 'Innocent'));
    // Forum index alignment matches asObj (reversed order: ObjThread=0, ArrThread=1, StrThread=2).
    assert.equal(idx.find(x => x.title === 'ObjThread').go, 'forum-t-0');
    assert.equal(idx.find(x => x.title === 'StrThread').go, 'forum-t-2');

    // Spoiler straddling char 160, non-array th.chat.members fail-closed, appOk('chats').
    const straddle = 'a'.repeat(156) + 'SECRETWORD';
    const idxSp = PSH.buildSearchIndex({
        ownerId: 'alex',
        th: { ckey: 'D:alex+maya', chat: { title: 'Maya', members: 'not-array' }, messages: [{ kind: 'text', text: 'LeakMe' }] },
        extraFeeds: { notes: [{ title: 'Safe', body: straddle }] },
        hasSpoiler: t => t.includes('SECRETWORD'),
    });
    assert.equal(idxSp.length, 0);
    const idxNoChats = PSH.buildSearchIndex({
        ownerId: 'alex',
        allApps: [{ id: 'chats', type: 'chats', disabled: true }],
        th: { ckey: 'D:alex+maya', chat: { title: 'Maya', members: ['alex', 'maya'] }, messages: [{ kind: 'text', text: 'Nope' }] },
    });
    assert.equal(idxNoChats.length, 0);

    // Real rebuildEngine hasSpoiler covers hideFromMe, unrevealed mystery, and quests[].premise.
    m.cast.ghost = { id: 'ghost', name: 'VesperaGhost', hideFromMe: true };
    m.cast.myst = { id: 'myst', name: '???', kind: 'mystery', mystery: { revealed: false, trueName: 'LordCinder' } };
    m.quests = [{ id: 'q1', name: 'Arc', premise: 'ObsidianVaultKey', hideFromMe: true }];
    const e = IDX.rebuildEngine();
    const thSp = e.parseThread('[[PHONE:ALEX:WITH=MAYA]]', '', { allowEmpty: true });
    const spHtml = e.renderPhone(thSp, {
        interactive: true,
        extraFeeds: { notes: [{ title: 'VesperaGhost' }, { title: 'LordCinder' }, { title: 'ObsidianVaultKey' }, { title: 'CleanNote' }] },
    });
    const siMatch = /data-search-index="([^"]*)"/.exec(spHtml);
    assert.ok(siMatch);
    assert.ok(siMatch[1].includes('CleanNote'));
    assert.ok(!siMatch[1].includes('VesperaGhost') && !siMatch[1].includes('ObsidianVaultKey'));

    // pinned-note owner + custom app ID + th.feeds offset; next-event hidden/locked/owner/when spoiler; cond: 'constructor'.
    const wHtml = PSH.renderHomeWidgets({
        widgets: ['clock-weather', 'next-event', 'pinned-note', 'photo-frame'],
        owner: { id: 'alex' },
        allApps: [{ id: 'my-notes', type: 'notes' }, { id: 'my-cal', type: 'calendar' }],
        story: { weather: { week: [{ today: true, cond: 'constructor', hi: 68 }] } },
        extraFeeds: {
            'my-notes': [{ title: 'AlexNote', body: 'Mine', owner: 'alex' }, { title: 'BobNote', body: 'His', owner: 'bob' }],
            'my-cal': [
                { title: 'HidEv', hidden: true },
                { title: 'LockEv', locked: true },
                { title: 'BobEv', owner: 'bob' },
                { title: 'BadWhen', time: 'SECRETWORD' },
                { title: 'GoodEv', time: '18:00' },
            ],
        },
        th: { feeds: { 'my-notes': [{ title: 'ThBob', owner: 'bob' }] } },
        photoRoll: [{ img: 'data:image/svg+xml;base64,PHN2Zz4=', caption: 'svg' }],
        photoUrl: u => u,
        hasSpoiler: t => t.includes('SECRETWORD'),
    });
    assert.ok(!wHtml.includes('function Object'));
    assert.ok(wHtml.includes('AlexNote') && !wHtml.includes('BobNote') && !wHtml.includes('ThBob'));
    assert.ok(wHtml.includes('data-go="my-notes-2"'));
    assert.ok(wHtml.includes('GoodEv') && !wHtml.includes('HidEv') && !wHtml.includes('LockEv') && !wHtml.includes('BobEv') && !wHtml.includes('BadWhen'));
    assert.ok(!wHtml.includes('data:image/svg+xml'));

    // hiddenChats watermark with newer messages remains searchable in renderPopout.
    m.blocks['u:old'] = { key: 'u:old', kind: 'user', user: true, order: 1, pov: 'alex', ckey: 'D:alex+maya', script: '[[PHONE:ALEX:WITH=MAYA]]\n[MAYA] [09:00] OldGone' };
    m.blocks['u:new'] = { key: 'u:new', kind: 'user', user: true, order: 5, pov: 'alex', ckey: 'D:alex+maya', script: '[[PHONE:ALEX:WITH=MAYA]]\n[MAYA] [10:00] FreshAfterDelete' };
    m.phones.alex.hidden = { 'D:alex+maya': 2 };
    IDX.openPopout({ pov: 'alex', screen: 'apps' });
    const popDoc = docObj.querySelector('#phx-popout iframe.phx-pop-frame').srcdoc;
    const popSi = /data-search-index="([^"]*)"/.exec(popDoc);
    assert.ok(popSi && popSi[1].includes('FreshAfterDelete'));

    // Notifications: chat: versioned, stable msg: ID, outgoing CALL skipped, latestSnippet owner/photo, sharedUpdates gated.
    const n1 = PSH.buildNotifications({
        ownerKey: 'ALEX', ownerId: 'alex',
        th: { messages: [
            { kind: 'text', cfg: { id: 'maya', key: 'MAYA', handle: 'Maya' }, text: 'First', time: '10:00' },
            { kind: 'text', cfg: { id: 'maya', key: 'MAYA', handle: 'Maya' }, text: 'Second', time: '10:01' },
            { kind: 'event', ev: 'CALL', state: 'outgoing', other: { id: 'maya', key: 'MAYA', name: 'Maya' } },
        ] },
        chats: [{ ckey: 'D:alex+bob', name: 'Bob', preview: 'Hey', unread: 1 }],
        badges: { news: { unread: 0, personal: 0, shared: 0 }, gallery: { unread: 1, personal: 1, shared: 0 } },
        sharedUpdates: [{ id: 'news', label: 'News', unread: 2, seq: 2 }],
        extraFeeds: { gallery: [{ title: 'BlockedPic', img: 'no.png', owner: 'alex' }] },
        canSee: u => u !== 'no.png',
    });
    assert.ok(!n1.all.some(x => x.id.startsWith('call:')), 'outgoing call skipped');
    assert.equal(n1.shared.length, 0, 'sharedUpdates gated by badges[id].shared');
    assert.ok(!n1.all.some(x => String(x.text).includes('BlockedPic')));
    const secondId = n1.all.find(x => x.text === 'Second').id;
    const chatId1 = n1.all.find(x => x.id.startsWith('chat:')).id;
    const n2 = PSH.buildNotifications({
        ownerKey: 'ALEX', ownerId: 'alex',
        th: { messages: [{ kind: 'text', cfg: { id: 'maya', key: 'MAYA', handle: 'Maya' }, text: 'Second', time: '10:01' }] },
        chats: [{ ckey: 'D:alex+bob', name: 'Bob', preview: 'New msg!', unread: 2 }],
        dismissed: [secondId, chatId1],
    });
    assert.ok(!n2.all.some(x => x.text === 'Second'), 'stable msg: ID survives earlier deletion');
    assert.ok(n2.all.some(x => x.id.startsWith('chat:')), 'new message in dismissed chat re-appears');

    // nc-markall persists dismissIds across renderPopout.
    const ncRun = runIframeVm(e.renderPhone(e.parseThread(m.blocks['u:new'].script, '', { allowEmpty: true }), { interactive: true, startScreen: 'apps' }));
    ncRun.root.querySelector('[data-act="nc-markall"]').click();
    const ma = ncRun.posted.find(p => p.phx === 'markallread');
    assert.ok(ma && ma.dismissIds.length > 0);
    sendPopMsg(ma);
    await flushMicro();
    IDX.renderPopout();
    assert.ok(!docObj.querySelector('#phx-popout iframe.phx-pop-frame').srcdoc.includes(`data-nid="${ma.dismissIds[0]}"`));

    // settingsModel: POV-known, non-pending, dmTitle, hidden blockedRows omitted, spoiler label redacted.
    m.cast.alex.nick = { maya: 'May' };
    m.cast.stranger = { id: 'stranger', name: 'StrangerDan' };
    m.cast.pend = { id: 'pend', name: 'PendingPat', pending: true };
    m.cast.alex.rel = { pend: 'friend' };
    IDX.setDeviceState('alex', { blocked: ['ghost', 'bob'] }, { refresh: false });
    IDX.rebuildEngine();
    IDX.openPopout({ pov: 'alex', screen: 'phxsettings' });
    const smDoc = docObj.querySelector('#phx-popout iframe.phx-pop-frame').srcdoc;
    const smIdx = smDoc.indexOf('data-screen="phxsettings"');
    const smNext = smDoc.indexOf('data-screen="', smIdx + 25);
    const smSec = smDoc.slice(smIdx, smNext > smIdx ? smNext : undefined);
    assert.ok(smIdx > 0, 'phxsettings screen rendered');
    assert.ok(smSec.includes('>May<'), 'dmTitle nickname shown in block picker');
    assert.ok(!smSec.includes('StrangerDan'), 'stranger excluded from block picker');
    assert.ok(!smSec.includes('PendingPat'), 'pending cast excluded from block picker');
    assert.ok(!smSec.includes('VesperaGhost') && !smSec.includes('unblock:ghost'), 'hideFromMe omitted from blockedRows');
    const smProto = PSH.buildDiegeticSettingsModel({
        owner: { id: 'alex' },
        device: { blocked: ['bob'] },
        resolvedTheme: { theme: { pack: 'constructor', bezel: 'toString' } },
        nameOf: () => 'SECRETWORD',
        hasSpoiler: t => t.includes('SECRETWORD'),
    });
    const smHtml = PSH.renderSettingsApp({ owner: { id: 'alex', name: 'Alex' }, model: smProto });
    assert.ok(smHtml.includes('Blocked contact') && !smHtml.includes('SECRETWORD') && !smHtml.includes('function '));

    // safeImgSrc, safeWallpaper, PHONE_RANGE_SETTINGS, resolveHomeLayout dupes, hiddenApps, N6 coercion.
    assert.ok(!PSH.renderAppIconHtml({ icon: '📰' }, 'javascript:alert(1)').includes('<img'));
    assert.ok(!PSH.renderAppIconHtml({ icon: '📰' }, 'data:image/svg+xml;base64,AA==').includes('<img'));
    assert.ok(!PSH.renderAppIconHtml({ icon: '📰' }, 'blob:http://x/1').includes('<img'));
    for (const bad of ['java\tscript:alert(1)', '\\\\evil/a.png', 'file:///etc/passwd', 'blob:http://x/1', 'data:image/svg+xml;base64,AA==']) {
        sendPopMsg({ phx: 'setting', owner: 'alex', key: 'char.bgDay', value: bad });
        assert.equal(m.cast.alex.bgDay || '', '');
    }
    const sz0 = IDX.S().phoneLook.textSize;
    for (const bad of [null, '', '  ', [], true]) {
        sendPopMsg({ phx: 'setting', owner: 'alex', key: 'phoneLook.textSize', value: bad });
    }
    assert.equal(IDX.S().phoneLook.textSize, sz0);
    const rl = PSH.resolveHomeLayout([{ id: 'chats' }, { id: 'chats' }, { id: 'news' }], { items: [] });
    assert.equal(rl.items.filter(x => x === 'chats').length, 1);
    const hidHtml = e.renderPhone(thSp, {
        interactive: true,
        ownerApps: [{ id: 'x-mine', label: 'MyHiddenApp', type: 'custom', html: '<p>hi</p>' }],
        hiddenApps: ['x-mine', 'phxsettings'],
        settingsModel: smProto,
    });
    assert.ok(!hidHtml.includes('data-go="x-mine"') && !hidHtml.includes('data-go="phxsettings"'));
    const ncN6 = PSH.renderNotificationCenter({ personal: [{ id: 'n1', app: 'A', title: 'T', text: 'B', unread: '<b>9</b>' }] });
    assert.ok(!ncN6.includes('<b>9</b>'));
});

test('P6A-1B T7: drag-merge/blur/edit-folders, AudioContext, L8, shortcuts, drag/zoom, CSS & contrast', async () => {
    const { s } = resetSt();
    const e = IDX.api.E();
    const th = e.parseThread('[[PHONE:ALEX:WITH=MAYA]]', '', { allowEmpty: true });

    // 750ms drag-merge, blur cancel, and updated .qt-edit-folders data-i.
    const flatLayout = { launcher: 'folders', items: ['news', 'mail', 'notes'], dock: ['chats', 'phone', 'contacts', 'browser'] };
    let underEl = null;
    const dvm = runIframeVm(e.renderPhone(th, { interactive: true, startScreen: 'apps', homeLayout: flatLayout }), {
        useTimers: true,
        elementFromPoint: () => underEl,
    });
    const grid = dvm.root.querySelector('.qt-grid[data-home]');
    const tNews = grid.querySelector('[data-hid="a:news"]');
    const tMail = grid.querySelector('[data-hid="a:mail"]');
    // Blur cancels drag without posting homelayout.
    underEl = tMail;
    tNews.dispatchEvent('pointerdown', { clientX: 0, clientY: 0, button: 0, pointerType: 'mouse' });
    tNews.dispatchEvent('pointermove', { clientX: 20, clientY: 0, pointerType: 'mouse' });
    assert.ok(dvm.root.querySelector('.qt-drag-ghost'));
    dvm.emitWin('blur', {});
    assert.equal(dvm.root.querySelector('.qt-drag-ghost'), null);
    assert.ok(!dvm.posted.some(p => p.phx === 'homelayout'));
    dvm.advance(100);

    // Hold 750ms merges news into mail -> folder appears in .qt-edit-folders.
    tNews.dispatchEvent('pointerdown', { clientX: 0, clientY: 0, button: 0, pointerType: 'mouse' });
    tNews.dispatchEvent('pointermove', { clientX: 20, clientY: 0, pointerType: 'mouse' });
    dvm.advance(750);
    assert.ok(tMail.classList.contains('is-merge'));
    dvm.root.dispatchEvent('pointerup', {});
    dvm.advance(100);
    const rnBtn = dvm.root.querySelector('.qt-edit-folders [data-act="home-rename"]');
    assert.ok(rnBtn, 'edit-folders rebuilt after drag-merge');
    assert.equal(dvm.root.querySelector('[data-edit-folders-wrap]').hidden, false);
    // Rename then dissolve.
    rnBtn.click();
    const fInp = dvm.root.querySelector('.qt-folder-name');
    fInp.value = 'Reads';
    fInp.dispatchEvent('change');
    assert.ok(dvm.root.querySelector('.qt-edit-folders').textContent.includes('Reads (2)'));
    // Unmerge by dragging news out of folder popup.
    const inTile = dvm.root.querySelector('.qt-folder-pop [data-hid="a:news"]');
    underEl = grid;
    inTile.dispatchEvent('pointerdown', { clientX: 0, clientY: 0, button: 0, pointerType: 'mouse' });
    inTile.dispatchEvent('pointermove', { clientX: 40, clientY: 0, pointerType: 'mouse' });
    dvm.root.dispatchEvent('pointerup', {});
    dvm.advance(100);
    assert.ok(dvm.root.querySelector('.qt-edit-folders').textContent.includes('Reads (1)'));
    dvm.root.querySelector('.qt-edit-folders [data-act="home-dissolve"]').click();
    assert.equal(dvm.root.querySelector('[data-edit-folders-wrap]').hidden, true);

    // Rename/dissolve in grid mode keeps flat tiles (no .qt-folder, no data-hid).
    const gvm = runIframeVm(e.renderPhone(th, {
        interactive: true, startScreen: 'apps',
        homeLayout: { launcher: 'grid', items: [{ name: 'Pack', apps: ['news', 'mail'] }] },
    }));
    gvm.root.querySelector('[data-act="home-rename"]').click();
    const gInp = gvm.root.querySelector('.qt-folder-name');
    gInp.value = 'Renamed';
    gInp.dispatchEvent('change');
    assert.equal(gvm.root.querySelector('.qt-grid[data-home] .qt-folder'), null);
    assert.equal(gvm.root.querySelector('.qt-grid[data-home] [data-hid]'), null);

    // AudioContext suspended/rejecting resume, pagehide close (once), recreate after closed, and throwing AC.
    const acInstances = [];
    class MockAC {
        constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; this.closed = 0; acInstances.push(this); }
        resume() { return Promise.reject(new Error('blocked')); }
        close() { this.closed++; this.state = 'closed'; return Promise.resolve(); }
        createOscillator() { return { frequency: { setValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
        createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    }
    const avm = runIframeVm(e.renderPhone(th, { interactive: true, startScreen: 'apps' }), { phx: { sounds: true }, AudioContext: MockAC });
    avm.root.querySelector('[data-act="cc"]').click({ isTrusted: true });
    assert.equal(acInstances.length, 1);
    avm.emitWin('pagehide', {});
    avm.emitWin('pagehide', {});
    assert.equal(acInstances[0].closed, 1);
    avm.root.querySelector('[data-act="cc"]').click({ isTrusted: true });
    assert.equal(acInstances.length, 2, 'recreated after pagehide/closed');
    const badAvm = runIframeVm(e.renderPhone(th, { interactive: true, startScreen: 'apps' }), { phx: { sounds: true }, AudioContext: function () { throw new Error('no audio'); } });
    badAvm.root.querySelector('[data-act="cc"]').click({ isTrusted: true });
    await flushMicro();

    // L8: early-failed img (complete && naturalWidth === 0) hidden on boot.
    const ivm = runIframeVm('<div class="qt-phone-frame" data-start="apps"><div class="qt-screen is-active" data-screen="apps"><img class="qt-app-ic-img" data-icon-img="1" src="x.png"><span class="qt-app-ic-fb">📰</span></div></div>', {
        beforeRun: r => { const im = r.querySelector('img'); im.complete = true; im.naturalWidth = 0; },
    });
    assert.equal(ivm.root.querySelector('img').hidden, true);
    assert.equal(ivm.root.querySelector('img').hasAttribute('hidden'), true);

    // Shortcuts & full parseShortcut(parsed.label) round-trip (2B M1 + L3).
    const samples = ['Ctrl+Plus', 'Alt+Up', 'Alt+Down', 'Alt+Left', 'Alt+Right', 'Alt+ArrowUp', 'Alt+Esc', 'Ctrl+Space', 'Ctrl+Enter', 'Alt+Backspace', 'Alt+Del', 'Alt+Ins', 'Alt+Tab', 'Ctrl+PgUp', 'Ctrl+PgDn', 'Ctrl+Home', 'Ctrl+End', 'Cmd+Shift+P', 'F9'];
    for (const raw of samples) {
        const p1 = PSH.parseShortcut(raw);
        assert.ok(p1, `should parse ${raw}`);
        const p2 = PSH.parseShortcut(p1.label);
        assert.deepEqual(p2, p1, `round-trip failed for ${raw} -> ${p1.label}`);
    }
    assert.equal(PSH.parseShortcut('Ctrl+Plus').label, 'Ctrl+Plus');
    assert.equal(PSH.parseShortcut('Alt+P+'), null);
    assert.equal(PSH.parseShortcut('+Alt+P'), null);
    assert.equal(PSH.matchesShortcut({ key: 'p', altKey: true, isComposing: true }, 'Alt+P'), false);
    assert.equal(PSH.matchesShortcut({ key: 'p', altKey: true, keyCode: 229 }, 'Alt+P'), false);
    assert.equal(PSH.matchesShortcut({ key: 'p', altKey: true, target: { tagName: 'DIV' }, composedPath: () => [{ tagName: 'INPUT' }] }, 'Alt+P'), false);
    const ceMini = createMiniDom();
    const ceWrap = ceMini.makeNode('div');
    ceWrap.innerHTML = '<div contenteditable="true"><span contenteditable="false"><b>ok</b></span></div>';
    assert.equal(PSH.matchesShortcut({ key: 'p', altKey: true, target: ceWrap.querySelector('b') }, 'Alt+P'), true);
    assert.equal(PSH.matchesShortcut({ key: 'p', metaKey: true }, 'Meta+P'), true);
    assert.equal(PSH.matchesShortcut({ key: 'q', code: 'KeyA', ctrlKey: true }, 'Ctrl+A'), false, 'AZERTY Ctrl+Q != Ctrl+A');
    assert.equal(PSH.matchesShortcut({ key: 'π', code: 'KeyP', altKey: true }, 'Alt+P'), true);

    // Escape respects ST modal, and Alt+Escape reaches shortcut toggle.
    s.phoneLook.shortcut = 'Alt+Escape';
    IDX.openPopout({ pov: 'alex', screen: 'apps', director: true });
    const host = docObj.getElementById('phx-popout');
    const dlg = hostDom.makeNode('dialog');
    dlg.setAttribute('open', '');
    docObj.body.appendChild(dlg);
    docObj.dispatch('keydown', { key: 'Escape' });
    assert.equal(IDX.state.directorOpen, true, 'Escape ignored while modal open');
    dlg.remove();
    docObj.dispatch('keydown', { key: 'Escape', altKey: true });
    assert.equal(host.classList.contains('is-open'), false, 'Alt+Escape toggles popout');

    // Drag ignored in docked & is-sheet, pointercancel cancels drag, zoom calls placePopout.
    IDX.openPopout({ pov: 'alex', screen: 'apps' });
    const head = host.querySelector('.phx-pop-head');
    IDX.setPopMode('docked');
    head.dispatchEvent('pointerdown', { clientX: 10, clientY: 10, pointerId: 1 });
    head.dispatchEvent('pointermove', { clientX: 80, clientY: 80 });
    assert.equal(host.style.left, '');
    IDX.setPopMode('float');
    host.classList.add('is-sheet');
    host.style.left = '0px';
    head.dispatchEvent('pointerdown', { clientX: 10, clientY: 10, pointerId: 1 });
    head.dispatchEvent('pointermove', { clientX: 80, clientY: 80 });
    assert.equal(host.style.left, '0px');
    host.classList.remove('is-sheet');
    const left0 = host.style.left;
    head.dispatchEvent('pointerdown', { clientX: 10, clientY: 10, pointerId: 1 });
    head.dispatchEvent('pointercancel', {});
    head.dispatchEvent('pointermove', { clientX: 90, clientY: 90 });
    assert.equal(host.style.left, left0);
    host.style.left = '';
    host.querySelector('[data-pop="zoom"]').click();
    assert.ok(host.style.left.endsWith('px'));

    // CSS brace balance & M10/N1/N2/L5/L8 checks.
    const css = PHONE_CSS_FN();
    let depth = 0;
    for (const ch of css) { if (ch === '{') depth++; else if (ch === '}') depth--; assert.ok(depth >= 0, 'unmatched } in CSS'); }
    assert.equal(depth, 0, 'unbalanced CSS braces');
    assert.ok(APPS_CSS.includes('.qx-login[data-variant="school"]') && APPS_CSS.includes('.qx-login[data-variant="hospital"]'));
    assert.ok(css.includes('3px double'));
    assert.ok(APPS_CSS.includes('.qx-contacts .qt-ccard-btns button.is-on'));
    assert.ok(css.includes(':not(.qt-bubble--meme):not(.qt-bubble--social):not(.qt-bubble--typing)'));
    assert.ok(APPS_CSS.includes('--qx-fg:#f3f4f6'));
    assert.ok(APPS_CSS.includes('.qt-app.is-hover::after'));
    assert.ok(css.includes('.qt-app-ic-img:not([hidden])+.qt-app-ic-fb{display:none}'));

    // 8-pack contrast + palette.accent override + data-screen="chat" chatsAccent + N3 skipStBg.
    const hex = h => { const c = h.replace('#', ''); const n = parseInt(c.length === 3 ? c.split('').map(x => x + x).join('') : c, 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
    const lum = ([r, g, b]) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
    const cr = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    const mix = (a, b, t) => a.map((v, i) => v * t + b[i] * (1 - t));
    for (const p of PT.THEME_PACK_LIST) {
        const res = PT.resolveTheme({ chat: { pack: p.id } });
        const ph = e.renderPhone(th, { interactive: true, theme: res });
        assert.ok(/data-screen="chat"[^>]*--qa-accent:/.test(ph), `${p.id} chat screen has chatsAccent`);
        const mAcc = /--qa-accent:(#[0-9a-f]{6});--qa-accent-ink:(#[0-9a-f]{6});--qa-accent-text:(#[0-9a-f]{6})/i.exec(ph);
        assert.ok(mAcc, `${p.id} emits accent/ink/text`);
        assert.ok(cr(hex(mAcc[1]), hex(mAcc[2])) >= 4.5, `${p.id} accent-ink contrast`);
        assert.ok(cr(hex(mAcc[3]), hex(p.palette.surface)) >= 4.5, `${p.id} accent-text vs surface`);
        assert.ok(cr(mix(hex(p.palette.accent), hex(p.palette.surface), 0.2), hex(p.palette.fg)) >= 4.5, `${p.id} qs-media contrast`);
        assert.ok(cr(hex(p.palette.surface2), hex(p.palette.fg)) >= 4.5, `${p.id} qa-rank D/E/X contrast`);
    }
    const overRes = PT.resolveTheme({ chat: { pack: 'minimal-oled', palette: { accent: '#22aa88' } } });
    const overHtml = e.renderPhone(th, { interactive: true, theme: overRes });
    assert.ok(/data-screen="news"[^>]*--qa-accent:#22aa88/.test(overHtml));
    const stEng = createEngine(IDX.buildStory(), { stBackground: 'https://example.test/dark-bg.png' });
    const lightHtml = stEng.renderPhone(th, { theme: PT.resolveTheme({ chat: { pack: 'clean-light' } }) });
    assert.ok(!lightHtml.includes('dark-bg.png'), 'light themed phone skips ST_BG');
});

test('P6A-1B T8: customAppDoc 6A tokens, appTerms, INTERNAL ownerId, popout/tray, applyItems clear, status & _ui__*', async () => {
    const { m, s, disk } = resetSt();
    // 1A M15: customAppDoc inherits 6A pack tokens without worldDesign, keeps 2 </style>, preserves texture & app.color.
    await IDX.patchThemeLayer('chat', { pack: 'cyberpunk-terminal' });
    const e = IDX.rebuildEngine();
    const cp = PT.THEME_PACKS['cyberpunk-terminal'];
    const doc1 = e.customAppDoc({ id: 'x-tool', label: 'Tool', html: '<p>Hi</p>', css: 'p{margin:0}' }, 'alex', {}).doc;
    assert.equal((doc1.match(/<\/style/gi) || []).length, 2);
    assert.ok(doc1.includes(`--phx-bg:${cp.palette.bg}`));
    assert.ok(doc1.includes('--phx-accent2:'));
    const doc2 = e.customAppDoc({ id: 'x-tool', label: 'Tool', color: '#e11d48', html: '<p>Hi</p>' }, 'alex', {}, [], {
        worldDesign: { palette: { bg: '#14110f', accent: '#e11d48' }, shape: { texture: 'scanlines' } },
    }).doc;
    assert.ok(doc2.includes('--phx-bg:#14110f'), 'explicit worldDesign without theme skips 6A override');
    m.worldDesign = { shape: { texture: 'scanlines' } };
    const doc3 = IDX.rebuildEngine().customAppDoc({ id: 'x-tool', label: 'Tool', color: '#e11d48', html: '<p>Hi</p>' }, 'alex', {}).doc;
    assert.ok(doc3.includes('--qx-accent:#e11d48') && doc3.includes('repeating-linear-gradient'));

    // 1A L11 + L5: social/forum/notes/gallery/calendar/work terms, like data-likes-label, custom weekdays/months, appLabel.
    m.clock = { day: 1, date: '2026-01-05' }; // Monday
    m.cast.alex.rel = { maya: 'friend' };
    s.feeds = Object.assign({}, s.feeds, { schedule: Object.assign({}, s.feeds?.schedule, { calendar: { mode: 'manual' } }) });
    await IDX.patchThemeLayer('chat', {
        weekdays: ['Moonday', 'Tueday', 'Wedday', 'Thuday', 'Friday', 'Satday', 'Sunday'],
        months: ['Frostfall', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
        appSkins: { contacts: { label: 'Roster' }, gallery: { label: 'VaultPics' } },
        terms: {
            social: { likes: 'sparks', feed: 'Stream', people: 'Folk', story: 'My reel', follow: 'Track', empty: 'Dead air.' },
            forum: { home: 'Hub', popular: 'Hot', boards: 'Decks', threads: 'wires', newThreads: 'Fresh wires', comments: 'replies' },
            notes: { newNote: 'New scroll', empty: 'Blank ledger.' },
            gallery: { library: 'Plates', albums: 'Folios', empty: 'No plates.' },
            calendar: { upcoming: 'ahead', earlier: 'Past' },
            work: { empty: 'Quiet desk.' },
        },
    });
    const et = IDX.rebuildEngine();
    const th = et.parseThread('[[PHONE:ALEX:WITH=MAYA]]', '', { allowEmpty: true });
    const tHtml = et.renderPhone(th, {
        interactive: true,
        photoRoll: [],
        extraFeeds: {
            social: [{ by: 'maya', text: 'Hello', likes: 3 }],
            forum: [{ title: 'T1', board: 'gen', body: 'B1', comments: [{ by: 'maya', text: 'c' }] }],
            calendar: [{ date: '2026-01-01', title: 'Old' }, { date: '2026-01-06', title: 'Soon' }],
        },
    });
    for (const want of ['data-likes-label="sparks"', 'Stream', 'Folk', 'My reel', 'Track', 'Hub', 'Hot', 'Decks', 'Fresh wires', 'New scroll', 'Blank ledger.', 'Plates', 'Folios', 'No plates.', 'Moonday', 'Fro', '1 ahead', '<div class="qc-sep">Past</div>', 'Quiet desk.', 'Roster', 'VaultPics']) {
        assert.ok(tHtml.includes(want), `missing wired term: ${want}`);
    }
    const emptySoc = et.renderPhone(th, { interactive: true, extraFeeds: { social: [] } });
    assert.ok(emptySoc.includes('Dead air.'));
    const likeVm = runIframeVm(tHtml);
    const likeBtn = likeVm.root.querySelector('.qs-acts [data-act="like"]');
    likeBtn.click();
    assert.ok(likeVm.root.querySelector('[data-likes]').textContent.endsWith(' sparks'));

    // L6: INTERNAL inline frame receives ownerId.
    await IDX.setThemeField('phone', 'palette.accent', '#123456', { ownerId: 'maya' });
    stCtx.chat = [{ name: 'Maya', is_user: false, send_date: 'i1', mes: '```internal\n[[INTERNAL:MAYA:CALM]]\n[THOUGHT] Quiet\n```' }];
    const chatEl = hostDom.makeNode('div');
    chatEl.id = 'chat';
    chatEl.innerHTML = '<div class="mes" mesid="0"><div class="mes_text"><div data-phx-slot="0"></div></div></div>';
    docObj.body.appendChild(chatEl);
    IDX.decorateMessage(0);
    const intFrame = chatEl.querySelector('iframe');
    assert.ok(intFrame && intFrame.srcdoc.includes('#123456'), 'INTERNAL frame uses owner phoneTheme');

    // N4: askStoryStart copy omits Settings app.
    let popupHtml = '';
    stCtx.callGenericPopup = async box => { popupHtml = box.innerHTML || ''; return false; };
    await IDX.api.askStoryStart(true);
    assert.ok(!popupHtml.includes("Settings app"));

    // N8: themeStyle strips --> and rejected setThemeField/resetThemeLayer are caught.
    const badRes = Object.assign({}, PT.resolveTheme({}), { cssText: ':root{--a:1-->2}' });
    assert.ok(!et.buildSrcdoc('PHONE', '<div></div>', 'x', { theme: badRes }).includes('1-->2'));
    const n8Errs = [];
    const n8Host = {
        state: { pop: { pov: 'alex' } }, mem: () => m, S: () => s,
        setThemeField: () => Promise.reject(new Error('set-fail')),
        resetThemeLayer: () => Promise.reject(new Error('reset-fail')),
        onError: err => n8Errs.push(err.message),
    };
    PSH.applyPhoneSettingWith(n8Host, 'theme.pack', 'clean-light', { ownerOk: true });
    PSH.handleDiegeticSettingActionWith(n8Host, 'theme-reset', { ownerOk: true });
    await flushMicro(6);
    assert.deepEqual(n8Errs.sort(), ['reset-fail', 'set-fail']);

    // 2B H1: renderPopout auto-places on mode change & empty left/top; api.placePopout safe wrapper.
    IDX.openPopout({ pov: 'alex', screen: 'apps' });
    const host = docObj.getElementById('phx-popout');
    s.phoneLook.popMode = 'docked';
    IDX.renderPopout();
    assert.equal(host.style.left, '');
    s.phoneLook.popMode = 'float';
    IDX.renderPopout();
    assert.ok(host.style.left.endsWith('px') && host.style.top.endsWith('px'));
    host.style.left = '';
    IDX.api.placePopout();
    assert.ok(host.style.left.endsWith('px'));
    IDX.closePopout();
    host.style.left = '';
    IDX.api.placePopout();
    assert.equal(host.style.left, '', 'api.placePopout no-ops when closed');

    // 2B L2: .phx-tray.is-open and data-open="1".
    s.story.queue = true;
    IDX.state.trayOpen = false;
    IDX.openPopout({ pov: 'alex', screen: 'apps', director: true });
    const tray = host.querySelector('.phx-tray');
    assert.equal(tray.classList.contains('is-open'), false);
    assert.equal(tray.getAttribute('data-open'), null);
    host.querySelector('[data-pop-plot="queue"]').click();
    await flushMicro();
    assert.equal(tray.classList.contains('is-open'), true);
    assert.equal(tray.getAttribute('data-open'), '1');
    s.story.queue = false;
    IDX.refreshQueueUi();
    assert.equal(tray.classList.contains('is-open'), false);
    assert.equal(tray.getAttribute('data-open'), null);

    // 2B M6(c): applyItems clears carrier/signalLabel/tld/currency/era/terms.* on chat + card + undo + spoiler path.
    m.phoneTheme = { carrier: 'C', signalLabel: '5G', tld: '.x', currency: '$', era: '2099', terms: { social: { likes: 'sparks', feed: 'Stream' } } };
    const prov = AIP.getThemeProposeProvider();
    const clearRes = await prov.applyItems([
        { key: 'theme:carrier', proposed: '' },
        { key: 'theme:signalLabel', proposed: null },
        { key: 'theme:tld', proposed: '   ' },
        { key: 'theme:currency', proposed: '' },
        { key: 'theme:era', proposed: null },
        { key: 'theme:terms.social.likes', proposed: '' },
        { key: 'theme:carrier', proposed: 'NewNet' },
    ], { m, target: 'chat' });
    assert.equal(clearRes.ok, true);
    assert.equal(m.phoneTheme.carrier, 'NewNet');
    for (const k of ['signalLabel', 'tld', 'currency', 'era']) assert.equal(m.phoneTheme[k], undefined);
    assert.equal(m.phoneTheme.terms.social.likes, undefined);
    assert.equal(m.phoneTheme.terms.social.feed, 'Stream');
    clearRes.undo();
    assert.equal(m.phoneTheme.carrier, 'C');
    assert.equal(m.phoneTheme.terms.social.likes, 'sparks');
    const cardClear = await prov.applyItems([
        { key: 'theme:carrier', proposed: '' },
        { key: 'theme:terms.social.likes', proposed: null },
        { key: 'theme:terms.x-priv.likes', proposed: '' },
    ], { m, target: 'card' });
    assert.equal(cardClear.themePatch.carrier, null);
    assert.equal(cardClear.themePatch.terms.social.likes, null);
    assert.equal(cardClear.themePatch.terms['x-priv'], undefined);
    m.cast.ghost = { id: 'ghost', name: 'VesperaGhost', hideFromMe: true };
    const spClear = await prov.applyItems([{ key: 'theme:terms.social.vesperaghost', proposed: '' }], { m, target: 'chat' });
    assert.equal(spClear.ok, false);

    // 2A / 2B L11: status forwarding and needsForce: false on read/write/delete errors.
    const errDisk = makeDisk({
        onReadFile: name => (name.includes('theme') ? { ok: false, status: 503, text: async () => 'down' } : null),
        onUploadFile: () => ({ ok: false, status: 500, text: async () => 'err' }),
        onDeleteFile: () => ({ ok: false, status: 502, text: async () => 'err' }),
    });
    setFetch(errDisk.handler);
    const rr = await IDX.readActiveCardTheme();
    assert.equal(rr.ok, false);
    assert.equal(rr.status, 503);
    const wrDisk = makeDisk({ onUploadFile: () => ({ ok: false, status: 500, text: async () => 'err' }) });
    setFetch(wrDisk.handler);
    const sr = await IDX.setThemeField('card', 'carrier', 'FailNet');
    assert.equal(sr.ok, false);
    assert.equal(sr.status, 500);
    assert.equal(sr.needsForce, false);
    const delDisk = makeDisk({ onDeleteFile: () => ({ ok: false, status: 502, text: async () => 'err' }) });
    delDisk.putJson(IDX.cardThemeInfo().file, { schema: IDX.THEME_SCHEMA, carrier: 'Old' });
    setFetch(delDisk.handler);
    const dr = await IDX.deleteActiveCardTheme();
    assert.equal(dr.ok, false);
    assert.equal(dr.status, 502);
    assert.equal(dr.needsForce, false);
    setFetch(disk.handler);

    // 2A H2(b): pictureVisible on _ui__* enforces revealState/never/cross-chat/explicit hidden while allowing normal _ui__.
    const lib = IDX.state.media;
    lib.chatId = 'p6a-chat-1';
    lib.byKey.set('PhoneSim/_ui__typing.gif', { key: 'PhoneSim/_ui__typing.gif', id: '_ui__typing', kind: 'ignore', bucket: 'ui', desc: 'interface picture', hidden: true });
    assert.equal(IDX.pictureVisible('PhoneSim/_ui__typing.gif', 'alex'), true);
    assert.equal(IDX.pictureVisible('PhoneSim/_ui__event_icon.png', 'alex'), true);
    assert.equal(IDX.pictureVisible('PhoneSim/_ui__state-locked.png', 'alex'), false);
    assert.equal(IDX.pictureVisible('PhoneSim_events/_ui__badge.png', 'alex'), false);
    assert.equal(IDX.pictureVisible('PhoneSim_chat_other/_ui__badge.png', 'alex'), false);
    lib.store.items['PhoneSim/_ui__typing.gif'] = { revealState: 'locked' };
    assert.equal(IDX.pictureVisible('PhoneSim/_ui__typing.gif', 'alex'), false);
    lib.store.items['PhoneSim/_ui__typing.gif'] = { revealState: 'held', holders: ['maya'] };
    assert.equal(IDX.pictureVisible('PhoneSim/_ui__typing.gif', 'alex'), false);
    assert.equal(IDX.pictureVisible('PhoneSim/_ui__typing.gif', 'maya'), true);
    lib.store.items['PhoneSim/_ui__typing.gif'] = { never: ['alex'] };
    assert.equal(IDX.pictureVisible('PhoneSim/_ui__typing.gif', 'alex'), false);
    assert.equal(IDX.pictureVisible('PhoneSim/_ui__typing.gif', 'maya'), true);
    lib.store.items['PhoneSim/_ui__typing.gif'] = { hidden: true };
    assert.equal(IDX.pictureVisible('PhoneSim/_ui__typing.gif', 'maya'), false);
});

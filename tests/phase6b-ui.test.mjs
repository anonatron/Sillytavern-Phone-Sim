import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, docObj, elements, prompts, toasts, setFetch } = mock;
for (const lvl of ['info', 'success', 'warning', 'error']) {
    globalThis.toastr[lvl] = (msg, title, opts) => { toasts.push({ level: lvl, msg, title, opts }); return {}; };
}

globalThis.innerWidth = 1280;
globalThis.innerHeight = 900;

const MEM = await import('../src/memory.js');
const AB = await import('../src/app-bridge.js');
const AIP = await import('../src/ai-propose.js');
const PT = await import('../src/phone-theme.js');
const WX = await import('../src/weather.js');
const EV = await import('../src/events.js');
const PI = await import('../src/phone-interactions.js');
const KITS_MOD = await import('../src/appkits.js');
const UIH = await import('../src/ui-helpers.js');
const STUDIO = await import('../src/ui-studio.js');
const SETUI = await import('../src/ui-settings.js');
const UI = await import('../src/ui.js');
const UIWT = await import('../src/ui-world-tools.js');
const UIPLOT = await import('../src/ui-plot.js');
const UIARCS = await import('../src/ui-arcs.js');
const UIAPPS = await import('../src/ui-apps.js');
const UITRIG = await import('../src/ui-triggers.js');
const UIMETA = await import('../src/ui-images-meta.js');
const UIPF = await import('../src/ui-propose-fields.js');
const UIASSIST = await import('../src/ui-assist.js');
const IDX = await import('../index.js');

const origCreateElement = docObj.createElement;
const origGetById = docObj.getElementById;
const STATIC_LEGACY_TOASTS = new Set(['Restored the default.', 'This chat uses the all-chats settings again.']);

test.afterEach(() => {
    docObj.createElement = origCreateElement;
    docObj.getElementById = origGetById;
    docObj.activeElement = null;
    const missingEsc = toasts.filter(t => !STATIC_LEGACY_TOASTS.has(t.msg) && !(t.opts && t.opts.escapeHtml === true));
    toasts.length = 0;
    assert.equal(missingEsc.length, 0, `toasts missing escapeHtml:true: ${JSON.stringify(missingEsc)}`);
});

/* ------------------------------------------------------------------ Minimal Fake DOM */
const VOID_TAGS = new Set(['INPUT', 'IMG', 'BR', 'HR', 'META', 'LINK', 'SOURCE', 'AREA', 'COL', 'WBR']);
const decodeEnt = s => String(s || '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const camelize = k => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const dasherize = k => k.replace(/([A-Z])/g, '-$1').toLowerCase();
const flush = async (n = 6) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

function makeNode(tag = 'div', attrs = {}, ownerDoc = docObj) {
    const ls = new Map();
    const classes = new Set();
    const attrMap = new Map();
    let rawHtml = '';
    let valueSet = false;
    let valueVal = '';
    let checkedVal = false;
    let openVal = false;
    let disabledVal = false;
    let hiddenVal = false;
    let readOnlyVal = false;
    let textVal = '';

    const dataset = new Proxy(Object.create(null), {
        get(t, p) { return typeof p === 'string' ? t[p] : undefined; },
        set(t, p, v) { const sv = String(v); t[p] = sv; attrMap.set('data-' + dasherize(p), sv); return true; },
        deleteProperty(t, p) { delete t[p]; attrMap.delete('data-' + dasherize(p)); return true; },
    });

    const el = {
        nodeType: 1,
        tagName: String(tag).toUpperCase(),
        ownerDocument: ownerDoc,
        parentNode: null,
        get parentElement() { return el.parentNode; },
        children: [],
        get childNodes() { return textVal ? [{ nodeType: 3, textContent: textVal }, ...el.children] : [...el.children]; },
        get firstChild() { return el.children[0] || null; },
        get lastElementChild() { return el.children[el.children.length - 1] || null; },
        style: {},
        validity: { badInput: false },
        dataset,
        scrollTop: 0,
        scrollLeft: 0,
        isConnected: true,
        focused: false,
        files: null,
        srcdoc: '',
        onclick: null,
        onchange: null,
        oninput: null,
        get id() { return attrMap.get('id') || ''; },
        set id(v) { el.setAttribute('id', v); },
        get name() { return attrMap.get('name') || ''; },
        set name(v) { el.setAttribute('name', v); },
        get placeholder() { return attrMap.get('placeholder') || ''; },
        get type() { return (attrMap.get('type') || (el.tagName === 'INPUT' ? 'text' : '')).toLowerCase(); },
        set type(v) { el.setAttribute('type', v); },
        get title() { return attrMap.get('title') || ''; },
        set title(v) { el.setAttribute('title', v); },
        get checked() { return checkedVal; },
        set checked(v) { checkedVal = !!v; },
        get open() { return openVal; },
        set open(v) { openVal = !!v; if (openVal) attrMap.set('open', ''); else attrMap.delete('open'); },
        get disabled() { return disabledVal; },
        set disabled(v) { disabledVal = !!v; if (disabledVal) attrMap.set('disabled', ''); else attrMap.delete('disabled'); },
        get readOnly() { return readOnlyVal; },
        set readOnly(v) { readOnlyVal = !!v; if (readOnlyVal) attrMap.set('readonly', ''); else attrMap.delete('readonly'); },
        get hidden() { return hiddenVal; },
        set hidden(v) { hiddenVal = !!v; if (hiddenVal) attrMap.set('hidden', ''); else attrMap.delete('hidden'); },
        get className() { return [...classes].join(' '); },
        set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
        classList: {
            add: (...cs) => cs.forEach(c => c && classes.add(c)),
            remove: (...cs) => cs.forEach(c => classes.delete(c)),
            contains: c => classes.has(c),
            toggle: (c, force) => { const on = force === undefined ? !classes.has(c) : !!force; if (on) classes.add(c); else classes.delete(c); return on; },
        },
        get value() {
            if (valueSet) return valueVal;
            if (el.tagName === 'SELECT') {
                const opts = el.querySelectorAll('option');
                const sel = opts.find(o => o.hasAttribute('selected')) || opts[0];
                return sel ? sel.value : '';
            }
            if (el.tagName === 'TEXTAREA') return textVal;
            return attrMap.get('value') ?? '';
        },
        set value(v) { valueSet = true; valueVal = v == null ? '' : String(v); },
        get textContent() { return el.children.length ? textVal + el.children.map(c => c.textContent).join('') : textVal; },
        set textContent(v) { el.children = []; textVal = String(v ?? ''); rawHtml = textVal; },
        _appendText(v) { textVal += String(v ?? ''); },
        _attrNames() { return [...attrMap.keys()]; },
        setAttribute(k, v) {
            const lk = String(k).toLowerCase();
            const sv = String(v ?? '');
            attrMap.set(lk, sv);
            if (lk === 'class') el.className = sv;
            else if (lk === 'checked') checkedVal = true;
            else if (lk === 'open') openVal = true;
            else if (lk === 'disabled') disabledVal = true;
            else if (lk === 'readonly') readOnlyVal = true;
            else if (lk === 'hidden') hiddenVal = true;
            else if (lk === 'value') { valueSet = true; valueVal = sv; }
            else if (lk.startsWith('data-')) dataset[camelize(lk.slice(5))] = sv;
        },
        getAttribute(k) { const lk = String(k).toLowerCase(); return attrMap.has(lk) ? attrMap.get(lk) : null; },
        hasAttribute(k) { return attrMap.has(String(k).toLowerCase()); },
        removeAttribute(k) {
            const lk = String(k).toLowerCase(); attrMap.delete(lk);
            if (lk === 'open') openVal = false;
            if (lk === 'disabled') disabledVal = false;
            if (lk === 'readonly') readOnlyVal = false;
            if (lk === 'hidden') hiddenVal = false;
            if (lk.startsWith('data-')) delete dataset[camelize(lk.slice(5))];
        },
        appendChild(ch) { if (ch.parentNode) ch.remove(); ch.parentNode = el; el.children.push(ch); return ch; },
        insertBefore(ch, ref) {
            if (ch.parentNode) ch.remove();
            ch.parentNode = el;
            const i = ref ? el.children.indexOf(ref) : -1;
            if (i < 0) el.children.push(ch); else el.children.splice(i, 0, ch);
            return ch;
        },
        insertAdjacentElement(pos, ch) {
            if (!el.parentNode) return null;
            const p = el.parentNode;
            const i = p.children.indexOf(el);
            if (pos === 'afterend') return p.insertBefore(ch, p.children[i + 1] || null);
            if (pos === 'beforebegin') return p.insertBefore(ch, el);
            return el.appendChild(ch);
        },
        replaceWith(ch) {
            if (!el.parentNode) return;
            const p = el.parentNode;
            p.insertBefore(ch, el);
            el.remove();
        },
        remove() {
            if (!el.parentNode) return;
            const i = el.parentNode.children.indexOf(el);
            if (i >= 0) el.parentNode.children.splice(i, 1);
            el.parentNode = null;
        },
        contains(n) { let c = n; while (c) { if (c === el) return true; c = c.parentNode; } return false; },
        focus() { el.focused = true; if (ownerDoc) ownerDoc.activeElement = el; },
        scrollIntoView() { el.scrolled = true; },
        _setRawHtml(h) { rawHtml = String(h ?? ''); },
        get innerHTML() { return rawHtml; },
        set innerHTML(h) {
            const next = String(h ?? '');
            rawHtml = next;
            for (const ch of el.children) ch.parentNode = null;
            el.children = [];
            textVal = '';
            valueSet = false;
            parseInto(el, next, ownerDoc);
            rawHtml = next;
        },
        matches(sel) { return matchSelector(el, sel); },
        closest(sel) { let c = el; while (c) { if (matchSelector(c, sel)) return c; c = c.parentNode; } return null; },
        querySelectorAll(sel) {
            if (String(sel).trim() === ':scope > summary') {
                return el.children.filter(ch => ch.tagName === 'SUMMARY');
            }
            const out = [];
            const walk = n => { for (const ch of n.children) { if (matchSelector(ch, sel)) out.push(ch); walk(ch); } };
            walk(el);
            return out;
        },
        querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
        addEventListener(type, fn, opts) {
            const cap = typeof opts === 'boolean' ? opts : !!(opts && opts.capture);
            if (!ls.has(type)) ls.set(type, []);
            ls.get(type).push({ fn, cap });
        },
        removeEventListener(type, fn, opts) {
            const cap = typeof opts === 'boolean' ? opts : !!(opts && opts.capture);
            ls.set(type, (ls.get(type) || []).filter(x => !(x.fn === fn && x.cap === cap)));
        },
        _listenerEntries(type) { return [...(ls.get(type) || [])]; },
        click() { return el.dispatch('click'); },
        dispatchEvent(ev) {
            const type = ev && ev.type ? ev.type : 'event';
            const bubbles = !!(ev && ev.bubbles);
            let stopped = false;
            const e = {
                type, target: el, bubbles, defaultPrevented: false,
                preventDefault() { e.defaultPrevented = true; },
                stopPropagation() { stopped = true; },
            };
            const path = [];
            for (let c = el; c; c = c.parentNode) path.push(c);
            for (let i = path.length - 1; i >= 0 && !stopped; i--) {
                const cur = path[i];
                for (const rec of cur._listenerEntries(type)) if (rec.cap) rec.fn.call(cur, e);
            }
            const limit = bubbles ? path.length : 1;
            for (let i = 0; i < limit && !stopped; i++) {
                const cur = path[i];
                const prop = cur['on' + type];
                if (typeof prop === 'function') prop.call(cur, e);
                for (const rec of cur._listenerEntries(type)) if (!rec.cap) rec.fn.call(cur, e);
            }
            return !e.defaultPrevented;
        },
        async dispatch(type, extra = {}) {
            let stopped = false;
            const bubbles = extra.bubbles !== undefined ? !!extra.bubbles : !['error', 'load', 'focus', 'blur'].includes(type);
            const ev = Object.assign({
                type, target: el, bubbles, defaultPrevented: false,
                preventDefault() { ev.defaultPrevented = true; },
                stopPropagation() { stopped = true; },
            }, extra);
            const path = [];
            for (let c = el; c; c = c.parentNode) path.push(c);
            const pending = [];
            const run = (fn, cur) => {
                const r = fn.call(cur, ev);
                if (r && typeof r.then === 'function') pending.push(r);
            };
            for (let i = path.length - 1; i >= 0 && !stopped; i--) {
                const cur = path[i];
                for (const rec of cur._listenerEntries(type)) if (rec.cap) run(rec.fn, cur);
            }
            const limit = bubbles ? path.length : 1;
            for (let i = 0; i < limit && !stopped; i++) {
                const cur = path[i];
                const prop = cur['on' + type];
                if (typeof prop === 'function') run(prop, cur);
                for (const rec of cur._listenerEntries(type)) if (!rec.cap) run(rec.fn, cur);
            }
            if (pending.length) await Promise.all(pending);
            return ev;
        },
    };
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    return el;
}

function parseInto(root, html, ownerDoc) {
    const stack = [root];
    const starts = [0];
    const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z0-9-]+)((?:\s+[^\s"'=<>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)/g;
    let m;
    while ((m = re.exec(html))) {
        if (m[0].startsWith('<!--')) continue;
        if (m[5] !== undefined) {
            const top = stack[stack.length - 1];
            if (['TEXTAREA', 'OPTION', 'H3', 'H4', 'SUMMARY', 'SMALL', 'SPAN', 'BUTTON', 'B', 'I', 'CODE', 'LABEL', 'LI', 'P', 'DIV'].includes(top.tagName)) {
                const decoded = decodeEnt(m[5]);
                if (top.tagName === 'TEXTAREA' || decoded.trim()) top._appendText(decoded);
            }
            continue;
        }
        const closing = m[1] === '/';
        const tag = m[2].toUpperCase();
        const attrStr = m[3] || '';
        const selfClose = m[4] === '/' || VOID_TAGS.has(tag);
        if (closing) {
            for (let i = stack.length - 1; i > 0; i--) {
                if (stack[i].tagName === tag) {
                    stack[i]._setRawHtml(html.slice(starts[i], m.index));
                    stack.length = i;
                    starts.length = i;
                    break;
                }
            }
            continue;
        }
        const node = makeNode(tag, {}, ownerDoc);
        const are = /([^\s"'=<>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
        let am;
        while ((am = are.exec(attrStr))) {
            const val = am[2] !== undefined ? am[2] : am[3] !== undefined ? am[3] : am[4] !== undefined ? am[4] : '';
            node.setAttribute(am[1], decodeEnt(val));
        }
        stack[stack.length - 1].appendChild(node);
        if (tag === 'TEXTAREA') {
            const end = html.toLowerCase().indexOf('</textarea>', re.lastIndex);
            if (end >= 0) { node.textContent = decodeEnt(html.slice(re.lastIndex, end)); re.lastIndex = end + 11; }
            continue;
        }
        if (!selfClose) { stack.push(node); starts.push(re.lastIndex); }
    }
}

function matchCompound(el, raw) {
    if (!el || el.nodeType !== 1) return false;
    let s = raw.trim();
    if (!s) return false;
    if (s === '*') return true;
    const attrs = [];
    s = s.replace(/\[([^\]=$^~|*]+)(?:(\^|\$|)?=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_, k, op, v1, v2, v3) => {
        attrs.push([k.trim().toLowerCase(), v1 !== undefined ? v1 : v2 !== undefined ? v2 : v3, op || '']);
        return '';
    });
    const pseudos = [];
    s = s.replace(/:([a-zA-Z-]+)/g, (_, p) => { pseudos.push(p.toLowerCase()); return ''; });
    const ids = [];
    s = s.replace(/#([a-zA-Z0-9_-]+)/g, (_, id) => { ids.push(id); return ''; });
    const clss = [];
    s = s.replace(/\.([a-zA-Z0-9_-]+)/g, (_, c) => { clss.push(c); return ''; });
    const tag = s.trim();
    if (tag && tag !== '*' && el.tagName !== tag.toUpperCase()) return false;
    for (const id of ids) if (el.id !== id) return false;
    for (const c of clss) if (!el.classList.contains(c)) return false;
    for (const [k, v, op] of attrs) {
        if (!el.hasAttribute(k)) return false;
        if (v !== undefined) {
            const actual = String(el.getAttribute(k) ?? '');
            if (op === '$') { if (!actual.endsWith(v)) return false; }
            else if (op === '^') { if (!actual.startsWith(v)) return false; }
            else if (actual !== v) return false;
        }
    }
    for (const p of pseudos) {
        if (p === 'checked' && !el.checked) return false;
        if (p === 'disabled' && !el.disabled) return false;
    }
    return true;
}

function splitChain(part) {
    const out = [];
    let cur = '';
    let inQuote = '';
    let inBracket = 0;
    for (let i = 0; i < part.length; i++) {
        const ch = part[i];
        if (inQuote) { cur += ch; if (ch === inQuote) inQuote = ''; continue; }
        if (ch === '"' || ch === "'") { inQuote = ch; cur += ch; continue; }
        if (ch === '[') { inBracket++; cur += ch; continue; }
        if (ch === ']') { inBracket = Math.max(0, inBracket - 1); cur += ch; continue; }
        if (!inBracket && /\s/.test(ch)) { if (cur) { out.push(cur); cur = ''; } continue; }
        cur += ch;
    }
    if (cur) out.push(cur);
    return out;
}

function matchSelector(el, sel) {
    return String(sel || '').split(',').some(part => {
        const chain = splitChain(part.trim());
        if (!chain.length) return false;
        let cur = el;
        if (!matchCompound(cur, chain[chain.length - 1])) return false;
        for (let i = chain.length - 2; i >= 0; i--) {
            cur = cur.parentNode;
            while (cur && !matchCompound(cur, chain[i])) cur = cur.parentNode;
            if (!cur) return false;
        }
        return true;
    });
}

function assertCleanTree(node, name) {
    for (const el of node.querySelectorAll('*')) {
        for (const a of el._attrNames()) {
            assert.ok(!/^on[a-z]+$/i.test(a), `${name}: inline handler attr "${a}" on <${el.tagName}>`);
            assert.notEqual(a, 'data-reset', `${name}: forbidden data-reset on <${el.tagName}>`);
        }
    }
    assert.equal(node.querySelectorAll('label button').length, 0, `${name}: <button> inside <label>`);
    assert.equal(node.querySelectorAll('label [data-tip-wrap]').length, 0, `${name}: tip() inside <label>`);
    assert.equal(node.querySelectorAll('label [data-sreset]').length, 0, `${name}: resetBtn() inside <label>`);
    const ids = new Set();
    for (const el of node.querySelectorAll('[id]')) {
        if (!el.id) continue;
        assert.ok(!ids.has(el.id), `${name}: duplicate id "${el.id}"`);
        ids.add(el.id);
    }
    for (const lbl of node.querySelectorAll('label[for]')) {
        const f = lbl.getAttribute('for');
        assert.ok(ids.has(f), `${name}: label[for="${f}"] missing target`);
    }
    const dkeys = new Set();
    for (const d of node.querySelectorAll('[data-dkey]')) {
        const k = d.getAttribute('data-dkey');
        assert.ok(!dkeys.has(k), `${name}: duplicate data-dkey "${k}"`);
        dkeys.add(k);
    }
    return { ids, dkeys };
}

function assertCleanHtml(html, name) {
    assert.ok(!/<[^>]*\son[a-z]+\s*=/i.test(html), `${name}: inline on*= handler found`);
    const node = makeNode('div');
    node.innerHTML = html;
    assertCleanTree(node, name);
    return node;
}

function readRepo(rel) {
    return readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
}

function wrapApi(overrides = {}) {
    return Object.assign(Object.create(IDX.api), overrides);
}

function deferred() {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

const findByText = (root, sel, needle) => root.querySelectorAll(sel).find(el => el.textContent.includes(needle)) || null;

function resetSt() {
    elements.clear();
    docObj.createElement = tag => makeNode(tag);
    stCtx.extensionSettings = {
        connectionManager: { profiles: [{ id: 'prof-1', name: 'Fast' }] },
    };
    stCtx.chatMetadata = {};
    stCtx.chat = [{ name: 'Alice', mes: 'Meet me at Pier 4.' }];
    stCtx.characters = [{ name: 'Story', avatar: 'story.png', description: 'Rainy harbor town.' }];
    stCtx.characterId = 0;
    stCtx.groupId = '';
    stCtx.name1 = 'Alice';
    stCtx.name2 = 'Story';
    stCtx._chatId = 'chat-p6b2b';
    stCtx.generateRaw = async () => { throw new Error('Unexpected AI call!'); };
    stCtx.callGenericPopup = async () => true;
    stCtx.getWorldInfoNames = () => [];
    setFetch(async () => ({ ok: false, status: 404, text: async () => '', json: async () => ({}), blob: async () => new Blob() }));
    prompts.clear();
    toasts.length = 0;
    IDX.state.chatEpoch++;
    IDX.state.settingsScope = 'global';
    IDX.state.sceneCache = null;
    IDX.state.scriptCache.clear();
    IDX.state.undo = [];
    IDX.state.des = { location: 'Old Harbor' };
    IDX.state.appBridge = AB.createBridgeRuntime();
    IDX.state.memory.file = 'phonesim-chat-p6b2b.json';
    IDX.state.memory.loadError = null;
    IDX.state.memory.save = () => {};
    IDX.state.memory.mem = null;
    IDX.state.pop = { pov: 'bob', screen: '', bypassLock: false };
    IDX.state.cardTheme = null;
    IDX.state.cardThemeMeta = null;
    IDX.state.media.loadError = null;
    IDX.state.media.items = [];
    IDX.state.media.byKey = new Map();
    if (IDX.state.media.byId instanceof Map) IDX.state.media.byId.clear();
    IDX.api.propose.clearUndo();
    const s = IDX.S();
    s.ai.pauseBackground = false;
    s.photos.autoScan = false;
    s.weather = Object.assign({}, IDX.api.DEFAULTS.weather, { askStart: false });
    s.phoneTheme = null;
    s.phoneLook = Object.assign({}, PT.DEFAULT_PHONE_LOOK);
    return s;
}

function makeChat() {
    const m = MEM.emptyMemory('chat-p6b2b');
    m.clock = { day: 3, date: '2026-10-14', time: '09:41' };
    m.turn = 5;
    m.cast.alice = {
        id: 'alice', name: 'Alice', handle: 'ali', hasPhone: true, kind: 'character',
        area: 'North Docks',
        rel: { bob: 'friend' },
        secret: { names: ['Aurelia Vance'], knownBy: ['bob'], revealed: false },
    };
    m.cast.bob = {
        id: 'bob', name: 'Bob', handle: 'bobby', hasPhone: true, kind: 'character',
        area: 'High Ridge',
        rel: { alice: 'friend' },
    };
    m.cast.ghost = {
        id: 'ghost', name: 'Nightcaller', handle: 'unk9', hasPhone: false, kind: 'mystery',
        area: 'obsidian_harbor_syndicate_boss',
        mystery: {
            hideFromMe: true, revealed: false, linkedTo: 'bob',
            truth: 'obsidian_harbor_syndicate_boss',
            motive: 'revenge_for_sunken_ferry',
        },
    };
    IDX.state.memory.mem = m;
    IDX.runWeather(true, { silent: true });
    IDX.rebuildEngine();
    return m;
}

/* ------------------------------------------------------------------ Tests */

test('P6B.2B: manifest semver >= 4.48.0, ui.js exports, and static UI invariants', () => {
    const manifest = JSON.parse(readRepo('manifest.json'));
    const [maj, min, pat] = String(manifest.version).split('.').map(Number);
    assert.ok(
        maj > 4 || (maj === 4 && (min > 48 || (min === 48 && pat >= 0))),
        `expected manifest.version >= 4.48.0, got ${manifest.version}`,
    );
    assert.equal(typeof UI.formatLockedLine, 'function');
    assert.equal(typeof UI.mergeLockedLines, 'function');

    const uiFiles = readdirSync(new URL('../src/', import.meta.url)).filter(f => /^ui.*\.js$/.test(f));
    assert.ok(uiFiles.includes('ui-world-tools.js'));
    for (const f of uiFiles) {
        const src = readRepo(`src/${f}`);
        assert.ok(!src.includes('onClosingCheck'), `${f}: must use onClosing, not onClosingCheck`);
        assert.ok(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(src), `${f}: inline on*= attribute found`);
        if (f !== 'ui.js') {
            assert.ok(!/\bdata-reset\s*=/.test(src), `${f}: must not use data-reset`);
            assert.ok(!/<[a-z][^>]*\sdata-reset(?:\s|>|=|\/)/i.test(src), `${f}: must not use valueless data-reset`);
        }
    }
    const wtSrc = readRepo('src/ui-world-tools.js');
    assert.ok(!/\btoastr\./.test(wtSrc), 'ui-world-tools.js must route all toasts through safeToast');
    assert.ok(!/\baboutIds\s*:/.test(wtSrc), 'ui-world-tools.js must omit aboutIds (no linkedTo oracle)');
    assert.ok(!/\baboutId\s*:/.test(wtSrc), 'ui-world-tools.js must omit aboutId (no linkedTo oracle)');
});

test('P6B.2B: style.css invariants, balanced braces/parens, and .phx-wt/.phx-wx/.phx-hl rules', () => {
    const css = readRepo('style.css');
    assert.ok(!/\.phx-pov\b/.test(css), 'style.css must not contain .phx-pov');
    assert.ok(css.includes('.phx-st-pov'), 'style.css must keep .phx-st-pov');
    assert.ok(!/rgba\(\s*255\s*,\s*255\s*,\s*255/i.test(css), 'style.css must not contain rgba(255, 255, 255');

    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    let braces = 0;
    let parens = 0;
    for (const ch of stripped) {
        if (ch === '{') braces++;
        else if (ch === '}') braces--;
        else if (ch === '(') parens++;
        else if (ch === ')') parens--;
        assert.ok(braces >= 0, 'unmatched } in style.css');
        assert.ok(parens >= 0, 'unmatched ) in style.css');
    }
    assert.equal(braces, 0, 'unbalanced {} in style.css');
    assert.equal(parens, 0, 'unbalanced () in style.css');

    for (const sel of [
        '.phx-wt-panel[hidden]', '.phx-wt-panel [hidden]', '.phx-wt-sec[hidden]', '.phx-wt-msg[hidden]',
        '.phx-hl-panel[hidden]', '.phx-hl-panel [hidden]', '.phx-hl-editor[hidden]', '.phx-hl-locked[hidden]',
        '.phx-wt-panel .menu_button[hidden]', '.phx-hl-panel .menu_button[hidden]',
        '.phx-badge-pin', '.phx-wx-temps-grid', '.phx-wx-row.is-pinned',
        '.phx-wt-sec>summary::before', '.phx-wt-sec>summary:focus-visible',
        '.phx-hl-layout', '.phx-hl-item.is-locked', '.phx-hl-flags',
    ]) {
        assert.ok(css.includes(sel), `style.css missing ${sel}`);
    }
    const pinRule = css.split('\n').find(l => l.startsWith('.phx-badge-pin{'));
    assert.ok(pinRule && pinRule.includes('color:var(--SmartThemeBodyColor,inherit)'), '.phx-badge-pin must use SmartThemeBodyColor');
    assert.ok(css.includes('.phx-tl-wx.is-pinned{flex-wrap:wrap'), '.phx-tl-wx.is-pinned must allow wrapping');
    assert.ok(!css.includes('.phx-hl-item.is-off{opacity:.68}'), '.phx-hl-item.is-off must not compound opacity with .phx-dim');
    const hiddenRule = css.split('\n').find(l => l.includes('.phx-wt-panel[hidden]'));
    assert.ok(hiddenRule && hiddenRule.includes('display:none!important'), 'new [hidden] rule must use display:none!important');
});

test('P6B.2B: weather.multiDayStorms, SETTINGS_CATALOG chat/no-chat reachability, and pin preservation on climate change', async () => {
    const s = resetSt();
    assert.equal(STUDIO.STUDIO_HUBS.length, 6);
    assert.ok(STUDIO.hubById('plot').subs.some(sb => sb.id === 'hotlines'));
    assert.deepEqual(STUDIO.resolveRoute({ tab: 'hotlines' }, { hasChat: true }), { hub: 'plot', sub: 'hotlines' });
    assert.deepEqual(STUDIO.resolveRoute({ tab: 'hotline' }, { hasChat: true }), { hub: 'plot', sub: 'hotlines' });
    assert.equal(STUDIO.resolveRoute({ tab: 'hotlines' }, { hasChat: false }).redirected, true);

    // Catalog entries
    const mds = STUDIO.SETTINGS_CATALOG.find(x => x.path === 'weather.multiDayStorms');
    assert.ok(mds && mds.hub === 'settings' && mds.sub === 'weather' && mds.globalSub === 'weather');
    const hemi = STUDIO.SETTINGS_CATALOG.find(x => x.path === 'weather.hemisphere');
    assert.ok(hemi && hemi.hub === 'settings' && hemi.sub === 'weather' && hemi.globalSub === 'weather');
    const pinCat = STUDIO.SETTINGS_CATALOG.find(x => x.selector === '[data-wx-pins]');
    assert.ok(pinCat && pinCat.globalSub === 'weather');
    const custCat = STUDIO.SETTINGS_CATALOG.find(x => x.selector === '[data-wx-custom]');
    assert.ok(custCat && custCat.globalSub === 'weather');
    const hlCat = STUDIO.SETTINGS_CATALOG.find(x => x.selector === '[data-hotlines-panel]');
    assert.ok(hlCat && hlCat.hub === 'plot' && hlCat.sub === 'hotlines');

    // No-chat mode
    const ncHtml = SETUI.weatherSettingsHtml(s, IDX.api, { hasChat: false, idSuffix: '_nc' });
    const ncNode = assertCleanHtml(ncHtml, 'weather:no-chat');
    assert.equal(ncNode.querySelectorAll('[data-s="weather.multiDayStorms"]').length, 1);
    assert.equal(ncNode.querySelectorAll('[data-sreset="weather.multiDayStorms"]').length, 1);
    assert.equal(ncNode.querySelectorAll('[data-s="weather.hemisphere"]').length, 1, 'no duplicate hemisphere');
    assert.ok(ncHtml.includes(`up to ${WX.MAX_STORM_STREAK} consecutive days`));
    assert.ok(STUDIO.searchStudio('multiDayStorms', IDX.api, { hasChat: false }).some(h => h.path === 'weather.multiDayStorms'));
    assert.ok(STUDIO.searchStudio('monsoon', IDX.api, { hasChat: false }).some(h => h.path === 'weather.multiDayStorms'));
    const ncPinHit = STUDIO.searchStudio('pin weather', IDX.api, { hasChat: false }).find(h => h.selector === '[data-wx-pins]');
    assert.ok(ncPinHit && STUDIO.revealSearchTarget(ncNode, ncPinHit));
    const ncCustHit = STUDIO.searchStudio('custom genre weather', IDX.api, { hasChat: false }).find(h => h.selector === '[data-wx-custom]');
    assert.ok(ncCustHit && STUDIO.revealSearchTarget(ncNode, ncCustHit));
    assert.equal(STUDIO.searchStudio('hotlines', IDX.api, { hasChat: false }).length, 0, 'chat-scoped hotlines hidden without chat');

    // Chat mode + binding + reset + preserving src:'user' days on climate/enabled toggle
    const m = makeChat();
    assert.ok(STUDIO.searchStudio('multiDayStorms', IDX.api, { hasChat: true }).some(h => h.path === 'weather.multiDayStorms'));
    assert.ok(STUDIO.searchStudio('secret plot numbers', IDX.api, { hasChat: true }).some(h => h.selector === '[data-hotlines-panel]' && h.hub === 'plot' && h.sub === 'hotlines'));
    assert.ok(STUDIO.searchStudio('hotlines', IDX.api, { hasChat: true }).some(h => h.hub === 'plot' && h.sub === 'hotlines'));

    const chHtml = SETUI.weatherSettingsHtml(s, IDX.api, { hasChat: true });
    const wrap = assertCleanHtml(chHtml, 'weather:chat');
    assert.ok(wrap.querySelector('[data-weather-tools-host]'));
    let saves = 0;
    const wxChanges = [];
    IDX.state.memory.save = () => { saves++; };
    SETUI.bindSettingsEvents(wrap, IDX.api, {
        onSync: () => SETUI.syncSettingsContainer(wrap, IDX.api),
        onWeatherChange: k => wxChanges.push(k),
    });

    const mdsEl = wrap.querySelector('[data-s="weather.multiDayStorms"]');
    assert.equal(mdsEl.checked, false);
    mdsEl.checked = true;
    await mdsEl.dispatch('change');
    assert.equal(IDX.S().weather.multiDayStorms, true);
    assert.ok(wxChanges.includes('weather.multiDayStorms'));

    await wrap.querySelector('[data-sreset="weather.multiDayStorms"]').dispatch('click');
    assert.equal(IDX.S().weather.multiDayStorms, false);

    // Pin a day, then change climate & disable weather — pinned day survives, model day is cleared
    IDX.api.setWeatherDay('2026-10-16', { cond: 'storm', hi: 18, lo: 10, units: 'C', note: 'Keep me' });
    m.weather.days['2026-10-17'] = { cond: 'sunny', hi: 70, lo: 55, src: 'model' };
    const savesBefore = saves;
    const clEl = wrap.querySelector('[data-s="weather.climate"]');
    clEl.value = 'desert';
    await clEl.dispatch('change');
    assert.ok(saves > savesBefore);
    assert.equal(m.weather.days['2026-10-16'].src, 'user');
    assert.equal(m.weather.days['2026-10-16'].note, 'Keep me');
    const enEl = wrap.querySelector('[data-s="weather.enabled"]');
    enEl.checked = false;
    await enEl.dispatch('change');
    assert.equal(m.weather.days['2026-10-16'].src, 'user');
    assert.equal(m.weather.days['2026-10-17'], undefined, 'non-user model day cleared when weather disabled');
});

test('P6B.2B: renderWeatherTools pin/override CRUD, area overrides, spoiler safety, idSuffix, and custom conditions cap', async () => {
    const s = resetSt();
    const m = makeChat();
    const openMap = new Map();
    const host1 = makeNode('div');
    const host2 = makeNode('div');
    const ctrl1 = UIWT.renderWeatherTools(host1, IDX.api, { idSuffix: '', openMap });
    const ctrl2 = UIWT.renderWeatherTools(host2, IDX.api, { idSuffix: '_2', openMap: new Map() });

    const t1 = assertCleanTree(host1, 'wx:1');
    const t2 = assertCleanTree(host2, 'wx:2');
    for (const id of t1.ids) assert.ok(!t2.ids.has(id), `colliding id across idSuffix: ${id}`);
    for (const dk of t1.dkeys) assert.ok(!t2.dkeys.has(dk), `colliding data-dkey across idSuffix: ${dk}`);
    assert.ok(t2.dkeys.has('weather-pins_2') && t2.dkeys.has('weather-custom_2'));
    assert.equal(host1.querySelector('[data-wx-custom]').open, false, 'custom conditions starts collapsed');
    ctrl2.destroy();

    // Built-in genre note lists all 8 GENRE_CONDS; count is 0 / 24
    const builtins = host1.querySelector('[data-wxc-builtins]').textContent;
    for (const g of Object.values(WX.GENRE_CONDS)) {
        assert.ok(builtins.includes(g.label), `missing built-in genre condition ${g.label}`);
    }
    assert.equal(host1.querySelector('[data-wxc-count]').textContent.trim(), `0 / ${WX.MAX_CUSTOM_CONDITIONS}`);

    // Area datalist excludes primary location and hidden-mystery spoiler area
    const areaVals = host1.querySelectorAll('datalist option').map(o => o.value);
    assert.ok(areaVals.includes('North Docks') && areaVals.includes('High Ridge'));
    assert.ok(!areaVals.includes('Old Harbor'), 'primary location omitted from secondary area datalist');
    assert.ok(!host1.innerHTML.includes('obsidian_harbor_syndicate_boss'), 'spoiler area must not leak');

    // Grouped optgroups: Standard & Genre (Custom appears once a custom condition exists)
    const groups0 = host1.querySelectorAll('[data-wx-f="cond"] optgroup').map(g => g.getAttribute('label'));
    assert.deepEqual(groups0, ['Standard', 'Genre']);

    // Add custom condition with all fields + XSS check
    host1.querySelector('[data-wxc-f="id"]').value = '';
    host1.querySelector('[data-wxc-f="label"]').value = 'Ember Fall';
    host1.querySelector('[data-wxc-f="icon"]').value = '🔥';
    host1.querySelector('[data-wxc-f="nightIcon"]').value = '✨';
    host1.querySelector('[data-wxc-f="nightLabel"]').value = 'Glowing Ash';
    host1.querySelector('[data-wxc-f="genre"]').value = 'fantasy';
    host1.querySelector('[data-wxc-f="severe"]').value = 'warning';
    host1.querySelector('[data-wxc-f="bad"]').checked = true;
    host1.querySelector('[data-wxc-f="sky"]').value = 'ember';
    host1.querySelector('[data-wxc-f="advisory"]').value = '<img src=x onerror=alert(1)> Watch roofs';
    await host1.querySelector('[data-wxc-act="save"]').click();
    assertCleanTree(host1, 'wx:after-add-cond');
    assert.equal(host1.querySelectorAll('img').length, 0, 'XSS in advisory must be escaped');
    assert.equal(host1.querySelector('[data-wxc-count]').textContent.trim(), '1 / 24');
    const savedCond = m.weather.customConditions[0];
    assert.equal(savedCond.id, 'ember_fall');
    assert.equal(savedCond.nightLabel, 'Glowing Ash');
    assert.equal(savedCond.bad, true);
    assert.equal(savedCond.severe, 'warning');
    assert.equal(savedCond.sky, 'ember');
    assert.deepEqual(
        host1.querySelectorAll('[data-wx-f="cond"] optgroup').map(g => g.getAttribute('label')),
        ['Standard', 'Genre', 'Custom'],
    );

    // Reject duplicate and reserved IDs
    host1.querySelector('[data-wxc-f="id"]').value = 'ember_fall';
    host1.querySelector('[data-wxc-f="label"]').value = 'Dup';
    await host1.querySelector('[data-wxc-act="save"]').click();
    assert.equal(m.weather.customConditions.length, 1);
    assert.ok(host1.querySelector('[data-wxc-msg]').textContent.includes('already exists'));

    host1.querySelector('[data-wxc-f="id"]').value = '__proto__';
    host1.querySelector('[data-wxc-f="label"]').value = 'Bad';
    await host1.querySelector('[data-wxc-act="save"]').click();
    assert.equal(m.weather.customConditions.length, 1);
    assert.ok(host1.querySelector('[data-wxc-msg]').textContent.includes('reserved'));

    // Edit existing custom condition (uniformly tokenized)
    const emberRow = findByText(host1, '[data-wxc-row]', 'Ember Fall');
    assert.ok(emberRow);
    const emberTok = emberRow.dataset.wxcRow;
    assert.ok(emberTok.startsWith('__wxc_'), 'custom condition ID must be uniformly tokenized');
    assert.equal(host1.querySelector('[data-wxc-edit="ember_fall"]'), null);
    await emberRow.querySelector('[data-wxc-edit]').click();
    assert.equal(host1.querySelector('[data-wx-custom]').open, true, 'edit forces custom details open');
    assert.equal(host1.querySelector('[data-wxc-f="label"]').value, 'Ember Fall');
    host1.querySelector('[data-wxc-f="label"]').value = 'Cinder Fall';
    await host1.querySelector('[data-wxc-act="save"]').click();
    assert.equal(m.weather.customConditions[0].label, 'Cinder Fall');
    assert.equal(findByText(host1, '[data-wxc-row]', 'Cinder Fall').dataset.wxcRow, emberTok, 'token stays stable across redraws');

    // Pin a global day (using custom condition, °F) & a secondary area day (using °C)
    const cinderOpt = findByText(host1, '[data-wx-f="cond"] option', 'Cinder Fall');
    assert.ok(cinderOpt && cinderOpt.value === emberTok);
    host1.querySelector('[data-wx-f="date"]').value = '2026-10-15';
    host1.querySelector('[data-wx-f="area"]').value = '';
    host1.querySelector('[data-wx-f="cond"]').value = cinderOpt.value;
    host1.querySelector('[data-wx-f="units"]').value = 'F';
    await host1.querySelector('[data-wx-f="units"]').dispatch('change');
    host1.querySelector('[data-wx-f="hi"]').value = '80';
    host1.querySelector('[data-wx-f="lo"]').value = '60';
    host1.querySelector('[data-wx-f="now"]').value = '72';
    host1.querySelector('[data-wx-f="note"]').value = 'Volcano <script>1</script>';
    host1.querySelector('[data-wx-f="advisory"]').value = 'Stay indoors';
    await host1.querySelector('[data-wx-act="save"]').click();
    assertCleanTree(host1, 'wx:after-pin');
    assert.equal(host1.querySelectorAll('script').length, 0);
    assert.equal(m.weather.days['2026-10-15'].src, 'user');
    assert.equal(m.weather.days['2026-10-15'].cond, 'ember_fall');
    assert.equal(m.weather.days['2026-10-15'].hi, 80);
    assert.equal(m.weather.days['2026-10-15'].now, 72);
    assert.ok(host1.querySelector('[data-wx-pinned-badge]'));

    // Area pin in °C
    host1.querySelector('[data-wx-f="date"]').value = '2026-10-15';
    host1.querySelector('[data-wx-f="area"]').value = 'North Docks';
    host1.querySelector('[data-wx-f="cond"]').value = 'acid_rain';
    host1.querySelector('[data-wx-f="units"]').value = 'C';
    host1.querySelector('[data-wx-f="hi"]').value = '20';
    host1.querySelector('[data-wx-f="lo"]').value = '10';
    host1.querySelector('[data-wx-f="now"]').value = '';
    await host1.querySelector('[data-wx-act="save"]').click();
    assert.equal(m.weather.areaDays['north docks']['2026-10-15'].cond, 'acid_rain');
    assert.equal(m.weather.areaDays['north docks']['2026-10-15'].hi, 68);
    assert.equal(m.weather.areaDays['north docks']['2026-10-15'].now, undefined);
    assert.ok(host1.querySelector('[data-wx-pin-count]').textContent.includes('2 pinned'));

    // 1-click edit loads and converts into display units (°C), clearing `now` deletes it without °F drift
    await host1.querySelector('[data-wx-edit="2026-10-15|"]').click();
    assert.equal(host1.querySelector('[data-wx-pins]').open, true, 'edit forces pins details open');
    assert.equal(host1.querySelector('[data-wx-f="units"]').value, 'C');
    assert.equal(host1.querySelector('[data-wx-f="hi"]').value, '27');
    host1.querySelector('[data-wx-f="now"]').value = '';
    await host1.querySelector('[data-wx-act="save"]').click();
    assert.equal(m.weather.days['2026-10-15'].now, undefined);
    assert.equal(m.weather.days['2026-10-15'].hi, 80, 'unchanged 80°F must not drift to 81°F when saved in °C');
    assert.equal(m.weather.days['2026-10-15'].lo, 60, 'unchanged 60°F must not drift when saved in °C');

    // Invalid date, bad number, reserved area, and setWeatherDay returning null
    host1.querySelector('[data-wx-f="date"]').value = '2026-02-30';
    await host1.querySelector('[data-wx-act="save"]').click();
    assert.ok(host1.querySelector('[data-wx-msg]').textContent.includes('YYYY-MM-DD'));

    host1.querySelector('[data-wx-f="date"]').value = '2026-10-18';
    host1.querySelector('[data-wx-f="hi"]').value = 'abc';
    await host1.querySelector('[data-wx-act="save"]').click();
    assert.ok(host1.querySelector('[data-wx-msg]').textContent.includes('valid numbers'));

    host1.querySelector('[data-wx-f="hi"]').value = '20';
    host1.querySelector('[data-wx-f="area"]').value = 'constructor';
    await host1.querySelector('[data-wx-act="save"]').click();
    assert.ok(host1.querySelector('[data-wx-msg]').textContent.includes('area name'));

    // Spoiler-bearing note preserved when editing another field (blank value + placeholder)
    m.weather.days['2026-10-19'] = { cond: 'fog', hi: 60, lo: 50, src: 'user', note: 'Aurelia Vance arrives' };
    ctrl1.refresh();
    assert.ok(!host1.innerHTML.includes('Aurelia Vance'));
    await host1.querySelector('[data-wx-edit="2026-10-19|"]').click();
    const redNote = host1.querySelector('[data-wx-f="note"]');
    assert.equal(redNote.dataset.wxRedacted, '1');
    assert.equal(redNote.value, '');
    assert.equal(redNote.placeholder, UIWT.REDACTED_TEXT);
    assert.ok(host1.querySelector('[data-wx-clr="note"]'));
    host1.querySelector('[data-wx-f="advisory"]').value = 'Dense fog';
    await host1.querySelector('[data-wx-act="save"]').click();
    assert.equal(m.weather.days['2026-10-19'].note, 'Aurelia Vance arrives');
    assert.equal(m.weather.days['2026-10-19'].advisory, 'Dense fog');

    // 1-click unpin (area + global); area key is uniformly tokenized
    const ndRow = findByText(host1, '[data-wx-pinned-list] [data-wx-row]', 'north docks');
    assert.ok(ndRow);
    const ndUnpin = ndRow.querySelector('[data-wx-unpin]');
    assert.ok(ndUnpin.dataset.wxArea.startsWith('__wxa_'), 'area must be uniformly tokenized');
    assert.equal(host1.querySelector('[data-wx-unpin="2026-10-15|north docks"]'), null);
    await ndUnpin.click();
    assert.equal(m.weather.areaDays['north docks'], undefined);
    await host1.querySelector('[data-wx-unpin="2026-10-15|"]').click();
    assert.notEqual(m.weather.days['2026-10-15']?.src, 'user');

    // Works when weather.enabled === false (fallback model keeps location/areas + warning)
    s.weather.enabled = false;
    ctrl1.refresh();
    assert.ok(host1.innerHTML.includes('currently turned off'));
    const offAreas = host1.querySelectorAll('datalist option').map(o => o.value);
    assert.ok(offAreas.includes('North Docks') && offAreas.includes('High Ridge'), 'fallback model keeps cast areas');
    assert.ok(!offAreas.includes('Old Harbor'), 'fallback model excludes primaryLocation');
    s.weather.enabled = true;

    // Remove custom condition, then verify 24 / 24 cap (add disabled, edit still allowed)
    await findByText(host1, '[data-wxc-row]', 'Cinder Fall').querySelector('[data-wxc-del]').click();
    assert.equal(m.weather.customConditions.length, 0);

    IDX.api.setWeatherCustomConditions(
        Array.from({ length: WX.MAX_CUSTOM_CONDITIONS }, (_, i) => ({ id: `c_${i}`, label: `Cond ${i}`, icon: '🌀' })),
    );
    ctrl1.refresh();
    assert.equal(host1.querySelector('[data-wxc-count]').textContent.trim(), '24 / 24');
    assert.equal(host1.querySelector('[data-wxc-act="save"]').disabled, true);
    await host1.querySelectorAll('[data-wxc-edit]')[0].click();
    assert.equal(host1.querySelector('[data-wxc-act="save"]').disabled, false, 'editing at cap remains allowed');
    host1.querySelector('[data-wxc-f="label"]').value = 'Cond Zero';
    await host1.querySelector('[data-wxc-act="save"]').click();
    assert.equal(m.weather.customConditions[0].label, 'Cond Zero');

    // Spoiler-bearing custom condition ID is unconditionally tokenized and redacted from DOM
    IDX.api.setWeatherCustomConditions([{ id: 'aurelia_vance', label: 'Aurelia Vance Mist', icon: '🌫️' }]);
    ctrl1.refresh();
    assert.ok(!host1.innerHTML.includes('Aurelia Vance'));
    assert.ok(!host1.innerHTML.includes('aurelia_vance'), 'spoiler custom condition id must be tokenized & redacted');

    // setWeatherDay returning null + chatEpoch guard
    const nullHost = makeNode('div');
    const nullCtrl = UIWT.renderWeatherTools(nullHost, wrapApi({ setWeatherDay: () => null }), {});
    nullHost.querySelector('[data-wx-f="date"]').value = '2026-10-20';
    await nullHost.querySelector('[data-wx-act="save"]').click();
    assert.ok(nullHost.querySelector('[data-wx-msg]').textContent.includes('Could not pin'));
    nullCtrl.destroy();

    const beforeEpoch = Object.keys(m.weather.days).length;
    IDX.state.chatEpoch++;
    host1.querySelector('[data-wx-f="date"]').value = '2026-10-25';
    await host1.querySelector('[data-wx-act="save"]').click();
    assert.equal(Object.keys(m.weather.days).length, beforeEpoch, 'stale chatEpoch must block mutation');
    ctrl1.destroy();
    assert.equal(host1._listenerEntries('click').length, 0);
});

test('P6B.2B: Phase 3 Timeline shows Pinned badge and genre/custom weather metadata and jumps to weather', async () => {
    resetSt();
    makeChat();
    IDX.api.setWeatherCustomConditions([{ id: 'ember_fall', label: 'Ember Fall', icon: '🔥', bad: true }]);
    IDX.api.setWeatherDay('2026-10-15', { cond: 'ember_fall', hi: 25, lo: 14, units: 'C' });

    const jumps = [];
    const host = makeNode('div');
    UIARCS.renderQuestsTab(host, IDX.api, { arcSub: 'timeline', jump: spec => jumps.push(spec) });
    assert.ok(host.querySelectorAll('[data-tl-wx-pinned]').length >= 2, 'Pinned badge on day header and weather layer item');
    assert.ok(host.innerHTML.includes('Ember Fall'), 'custom condition label resolved via condCatalog');
    assert.ok(host.innerHTML.includes('🔥'), 'custom condition icon resolved via condCatalog');
    const wxItem = host.querySelector('[data-tljump^="wx:"]');
    assert.ok(wxItem, 'pinned weather item is clickable');
    await wxItem.click();
    assert.deepEqual(jumps, ['settings:weather:weather-pins']);
});

test('P6B.2B: renderHotlinesPanel CRUD, duplicate/invalid feedback, event picker (no linkedTo oracle), hideFromMe, and guards', async () => {
    resetSt();
    const m = makeChat();
    m.events = [
        EV.newEvent({ id: 'ev_bob', name: 'Bob meets at pier', targets: ['ghost'] }),
        EV.newEvent({ id: 'ev_hidden', name: 'Top Secret Twist', hideFromMe: true }),
        EV.newEvent({ id: 'ev_hidden2', name: 'Quiet Hidden', hidden: true }),
        EV.newEvent({ id: 'ev_spoil', name: 'Aurelia Vance returns' }),
        EV.newEvent({ id: 'ev_obsidian_harbor_syndicate_boss', name: 'Harbor Signal' }),
    ];

    // Two instances with distinct idSuffix have disjoint IDs
    const host = makeNode('div');
    const host2 = makeNode('div');
    const ui = { idSuffix: '', isClosed: false };
    const ctrl = UIWT.renderHotlinesPanel(host, IDX.api, ui);
    const ctrl2 = UIWT.renderHotlinesPanel(host2, IDX.api, { idSuffix: '_9' });
    const t1 = assertCleanTree(host, 'hl:1');
    const t2 = assertCleanTree(host2, 'hl:2');
    for (const id of t1.ids) assert.ok(!t2.ids.has(id), `colliding hotline id: ${id}`);
    ctrl2.destroy();

    // Zero-token & trigger tip present
    const tipTxt = host.querySelector('[data-hl-tip]').textContent;
    assert.ok(tipTxt.includes('0 tokens') && tipTxt.includes('dial') && tipTxt.includes('hotlineId'));

    // Event picker: omits hidden events, redacts spoiler name, tokenizes spoiler id, keeps "Bob" (no linkedTo oracle!)
    const evSel = host.querySelector('[data-hl-f="eventId"]');
    const evLabels = evSel.querySelectorAll('option').map(o => o.textContent);
    const evVals = evSel.querySelectorAll('option').map(o => o.value);
    assert.ok(evLabels.includes('Bob meets at pier'), 'linkedTo target Bob must NOT be redacted (no aboutIds oracle)');
    assert.ok(!evLabels.some(l => l.includes('Top Secret Twist') || l.includes('Quiet Hidden')));
    assert.ok(!evLabels.some(l => l.includes('Aurelia Vance')));
    assert.ok(evLabels.includes(UIWT.REDACTED_TEXT));
    assert.ok(!evVals.some(v => v.includes('obsidian_harbor_syndicate_boss')), 'spoiler event id must be tokenized');
    assert.ok(!host.innerHTML.includes('obsidian_harbor_syndicate_boss'));

    // All non-empty event option values are uniformly tokenized
    for (const v of evVals.filter(Boolean)) {
        assert.ok(v.startsWith('__hle_'), `event option value must be uniformly tokenized: ${v}`);
    }
    const evBobOpt = findByText(evSel, 'option', 'Bob meets at pier');
    assert.ok(evBobOpt);
    assert.equal(host.querySelector('[data-hl-f="number"]').getAttribute('maxlength'), '64');

    // Create hotline via real IDX.api (with XSS payload)
    host.querySelector('[data-hl-f="number"]').value = '555-0199';
    host.querySelector('[data-hl-f="label"]').value = 'Harbor <img src=x onerror=1>';
    host.querySelector('[data-hl-f="category"]').value = 'transit';
    host.querySelector('[data-hl-f="setFlag"]').value = 'called_harbor';
    host.querySelector('[data-hl-f="eventId"]').value = evBobOpt.value;
    host.querySelector('[data-hl-f="response"]').value = 'Ferry departs at 22:00.';
    host.querySelector('[data-hl-f="secret"]').checked = true;
    await host.querySelector('[data-hl-f="secret"]').dispatch('change');
    assert.equal(host.querySelector('[data-hl-form]').dataset.hlSecret, '1');
    assert.equal(host.querySelector('[data-hl-f="response"]').dataset.hlSecret, '1');
    assert.equal(host.querySelector('[data-hl-f="response"]').dataset.noAssist, '1');
    host.querySelector('[data-hl-f="unlisted"]').checked = true;
    host.querySelector('[data-hl-f="once"]').checked = true;
    await host.querySelector('[data-hl-act="save"]').click();
    assertCleanTree(host, 'hl:after-create');
    assert.equal(host.querySelectorAll('img').length, 0);
    assert.equal(m.hotlines.length, 1);
    const created = m.hotlines[0];
    assert.equal(created.normNumber, '5550199');
    assert.equal(created.secret, true);
    assert.equal(created.unlisted, true);
    assert.equal(created.once, true);
    assert.equal(created.setFlag, 'called_harbor');
    assert.equal(created.eventId, 'ev_bob');

    // Duplicate number on create MUST fail (return null) and NOT overwrite existing hotline
    await host.querySelector('[data-hl-act="new"]').click();
    host.querySelector('[data-hl-f="number"]').value = '(555) 0199';
    host.querySelector('[data-hl-f="label"]').value = 'Overwrite Attempt';
    await host.querySelector('[data-hl-act="save"]').click();
    assert.equal(m.hotlines.length, 1);
    assert.ok(m.hotlines[0].label.startsWith('Harbor'));
    assert.ok(host.querySelector('[data-hl-msg]').textContent.includes('duplicate'));

    // Invalid number -> saveHotline returns null -> clear feedback
    host.querySelector('[data-hl-f="number"]').value = '---';
    await host.querySelector('[data-hl-act="save"]').click();
    assert.ok(host.querySelector('[data-hl-msg]').textContent.includes('invalid phone number'));

    // Reserved setFlag rejected
    host.querySelector('[data-hl-f="number"]').value = '555-0200';
    host.querySelector('[data-hl-f="setFlag"]').value = '__proto__';
    await host.querySelector('[data-hl-act="save"]').click();
    assert.equal(m.hotlines.length, 1);
    assert.ok(host.querySelector('[data-hl-msg]').textContent.includes('reserved'));

    // Edit hotline referencing a hidden event & spoiler response: preserves both on unrelated edit
    const h2 = IDX.api.saveHotline({
        id: 'hl_spoil', number: '555-0300', label: 'Archive Line', category: 'info',
        response: 'Ask for Aurelia Vance at dawn.', eventId: 'ev_hidden',
    });
    assert.ok(h2);
    ctrl.refresh();
    const spoilRow = findByText(host, '[data-hl-row]', 'Archive Line');
    assert.ok(spoilRow && spoilRow.dataset.hlRow.startsWith('__hl_'));
    assert.equal(host.querySelector('[data-hl-sel="hl_spoil"]'), null);
    await spoilRow.querySelector('[data-hl-sel]').click();
    assert.ok(!host.innerHTML.includes('Aurelia Vance'));
    assert.ok(!host.innerHTML.includes('ev_hidden'));
    assert.equal(host.querySelector('[data-hl-f="response"]').dataset.hlRedacted, '1');
    assert.equal(host.querySelector('[data-hl-f="response"]').value, '');
    assert.equal(host.querySelector('[data-hl-f="response"]').placeholder, UIWT.REDACTED_TEXT);
    assert.ok(host.querySelector('[data-hl-f="eventId"]').innerHTML.includes('linked hidden event'));
    host.querySelector('[data-hl-f="category"]').value = 'mystery';
    await host.querySelector('[data-hl-act="save"]').click();
    const h2After = m.hotlines.find(x => x.id === 'hl_spoil');
    assert.equal(h2After.category, 'mystery');
    assert.equal(h2After.response, 'Ask for Aurelia Vance at dawn.');
    assert.equal(h2After.eventId, 'ev_hidden');

    // Delete with confirmDialog: cancel keeps, confirm deletes, XSS escaped in prompt
    const popups = [];
    stCtx.callGenericPopup = async html => { popups.push(String(html)); return false; };
    await findByText(host, '[data-hl-row]', '555-0199').querySelector('[data-hl-del]').click();
    assert.equal(m.hotlines.length, 2, 'cancel must not delete');
    assert.ok(!popups[0].includes('<img'), 'delete popup must escape label');

    // Chat switch during confirmDialog aborts delete
    const gate = deferred();
    stCtx.callGenericPopup = () => gate.promise;
    const delP = findByText(host, '[data-hl-row]', '555-0199').querySelector('[data-hl-del]').click();
    IDX.state.chatEpoch++;
    gate.resolve(true);
    await delP;
    assert.equal(m.hotlines.length, 2, 'chatEpoch bump during confirm must abort delete');
    ctrl.destroy();

    // Fresh panel with hostAliveGuard (ui.isClosed) during confirmDialog
    const ui2 = { isClosed: false };
    const ctrlB = UIWT.renderHotlinesPanel(host, IDX.api, ui2);
    const gate2 = deferred();
    stCtx.callGenericPopup = () => gate2.promise;
    const delP2 = findByText(host, '[data-hl-row]', '555-0199').querySelector('[data-hl-del]').click();
    ui2.isClosed = true;
    gate2.resolve(true);
    await delP2;
    assert.equal(m.hotlines.length, 2, 'closed Studio during confirm must abort delete');
    ctrlB.destroy();

    // Confirmed delete succeeds
    const ctrlC = UIWT.renderHotlinesPanel(host, IDX.api, {});
    stCtx.callGenericPopup = async () => true;
    await findByText(host, '[data-hl-row]', '555-0199').querySelector('[data-hl-del]').click();
    assert.equal(m.hotlines.length, 1);
    ctrlC.destroy();

    // Fail-closed hideFromMe on raw m.hotlines (even if getHotlines strips hideFromMe)
    m.hotlines.push({
        id: 'hl_raw_secret_99', number: '555-9999', normNumber: '5559999',
        label: 'Vault Whisper', category: 'plot', response: 'Codeword is GLASS.',
        setFlag: 'vault_open', eventId: 'ev_bob', secret: true, enabled: true, hideFromMe: true,
    });
    const rawHost = makeNode('div');
    const rawCtrl = UIWT.renderHotlinesPanel(rawHost, IDX.api, {});
    for (const secret of ['hl_raw_secret_99', '555-9999', '5559999', 'Vault Whisper', 'GLASS', 'vault_open']) {
        assert.ok(!rawHost.innerHTML.includes(secret), `raw hideFromMe leaked ${secret}`);
    }
    rawCtrl.destroy();

    // Full hideFromMe lifecycle with a store preserving hideFromMe (forward-compatible with core fix)
    let store = [{
        id: 'hl_vault', number: '555-7777', normNumber: '5557777',
        label: 'Silent Broker', category: 'plot', response: 'Meet under the viaduct.',
        responses: [], secret: true, unlisted: true, enabled: true, once: true,
        hideFromMe: true, setFlag: 'broker_called', eventId: 'ev_hidden', dialedCount: 2,
    }];
    const savedPayloads = [];
    const hlApi = wrapApi({
        getHotlines: () => store.map(x => Object.assign({}, x)),
        saveHotline: data => {
            savedPayloads.push(Object.assign({}, data));
            const i = store.findIndex(x => x.id === data.id);
            const rec = Object.assign({}, i >= 0 ? store[i] : {}, data, { normNumber: EV.normalizeDialNumber(data.number) });
            if (i >= 0) store[i] = rec; else store.push(rec);
            return Object.assign({}, rec);
        },
        deleteHotline: id => {
            const n = store.length;
            store = store.filter(x => x.id !== id);
            return store.length < n;
        },
    });
    const hHost = makeNode('div');
    const hCtrl = UIWT.renderHotlinesPanel(hHost, hlApi, {});
    const lockedRow = hHost.querySelector('[data-hl-locked="1"]');
    assert.ok(lockedRow);
    await lockedRow.querySelector('[data-hl-sel]').click();
    assert.ok(hHost.querySelector('[data-hl-locked-card]'));
    for (const secret of ['hl_vault', '555-7777', 'Silent Broker', 'viaduct', 'broker_called', 'ev_hidden']) {
        assert.ok(!hHost.innerHTML.includes(secret), `locked hideFromMe leaked ${secret}`);
    }

    // Toggle enabled while locked preserves every masked field verbatim
    await hHost.querySelector('[data-hl-locked-card] [data-hl-toggle]').click();
    assert.equal(store[0].enabled, false);
    assert.equal(store[0].number, '555-7777');
    assert.equal(store[0].label, 'Silent Broker');
    assert.equal(store[0].response, 'Meet under the viaduct.');
    assert.equal(store[0].setFlag, 'broker_called');
    assert.equal(store[0].eventId, 'ev_hidden');
    assert.equal(store[0].hideFromMe, true);
    assert.ok(!hHost.innerHTML.includes('Silent Broker'));

    // Reveal requires confirmDialog, then exposes with data-hl-hidden="1", then Hide re-locks
    stCtx.callGenericPopup = async () => false;
    await hHost.querySelector('[data-hl-locked-card] [data-hl-reveal]').click();
    assert.ok(!hHost.innerHTML.includes('Silent Broker'));

    stCtx.callGenericPopup = async () => true;
    await hHost.querySelector('[data-hl-locked-card] [data-hl-reveal]').click();
    assert.equal(hHost.querySelector('[data-hl-f="label"]').value, 'Silent Broker');
    assert.equal(hHost.querySelector('[data-hl-form]').dataset.hlHidden, '1');
    assert.equal(hHost.querySelector('[data-hl-f="response"]').dataset.hlHidden, '1');
    assert.equal(hHost.querySelector('[data-hl-f="response"]').dataset.noAssist, '1');

    // Save with hideFromMe: true re-masks immediately
    hHost.querySelector('[data-hl-f="label"]').value = 'Silent Broker II';
    await hHost.querySelector('[data-hl-act="save"]').click();
    assert.equal(savedPayloads[savedPayloads.length - 1].hideFromMe, true);
    assert.ok(hHost.querySelector('[data-hl-locked-card]'));
    assert.ok(!hHost.innerHTML.includes('Silent Broker II'));

    // Explicit Reveal -> Hide button re-locks without saving
    await hHost.querySelector('[data-hl-locked-card] [data-hl-reveal]').click();
    assert.equal(hHost.querySelector('[data-hl-f="label"]').value, 'Silent Broker II');
    await hHost.querySelector('[data-hl-form] [data-hl-reveal]').click();
    assert.ok(hHost.querySelector('[data-hl-locked-card]'));
    assert.ok(!hHost.innerHTML.includes('Silent Broker II'));

    // Delete prompt for locked hotline never leaks label/number
    let delPrompt = '';
    stCtx.callGenericPopup = async html => { delPrompt = String(html); return true; };
    await hHost.querySelector('[data-hl-locked-card] [data-hl-del]').click();
    assert.ok(delPrompt.includes('this hidden hotline'));
    assert.ok(!delPrompt.includes('Silent Broker') && !delPrompt.includes('555-7777'));
    assert.equal(store.length, 0);
    hCtrl.destroy();

    // World tab contains jump links to Hotlines and Weather pins (with dkey suffix)
    const wHost = makeNode('div');
    UIPLOT.renderWorldTab(wHost, IDX.api, {});
    assert.ok(wHost.querySelector('[data-jump="plot:hotlines"]'));
    assert.ok(wHost.querySelector('[data-jump="settings:weather:weather-pins"]'));
});

test('P6B.2B: Studio openManager mounts Weather tools and Hotlines tab and cleans up on close', async () => {
    resetSt();
    makeChat();
    await UI.initSettingsUi(IDX.api);

    let popupRoot = null;
    let popupOpts = null;
    const closeGate = deferred();
    stCtx.callGenericPopup = async (el, _type, _def, opts) => {
        popupRoot = el;
        popupOpts = opts;
        return closeGate.promise;
    };

    const p = UI.openManager(null, { tab: 'weather' });
    await flush();
    assert.ok(popupRoot, 'Studio opened');
    assert.ok(popupRoot.querySelector('[data-weather-tools]'), 'Weather tools mounted in settings:weather');
    const pinHit = STUDIO.searchStudio('pin weather', IDX.api, { hasChat: true }).find(h => h.selector === '[data-wx-pins]');
    assert.ok(STUDIO.revealSearchTarget(popupRoot, pinHit));
    assert.equal(popupRoot.querySelector('[data-wx-pins]').open, true);

    // Changing weather.units refreshes mounted Weather tools
    const uSel = popupRoot.querySelector('[data-s="weather.units"]');
    uSel.value = 'F';
    await uSel.dispatch('change');
    assert.ok(popupRoot.querySelector('[data-wx-upcoming-list]').textContent.includes('°F'));

    // Navigate to plot -> hotlines via hub & sub-tab
    await popupRoot.querySelector('[data-hub="plot"]').click();
    await flush();
    await popupRoot.querySelector('[data-sub="hotlines"]').click();
    await flush();
    assert.ok(popupRoot.querySelector('[data-hotlines-panel]'), 'Hotlines panel mounted in plot:hotlines');

    if (popupOpts && typeof popupOpts.onClosing === 'function') await popupOpts.onClosing();
    closeGate.resolve(true);
    await p;
});

test('P6B.2B: trigger editors (ui-triggers, ui-images-meta, ui-propose-fields) render all 22 PHONE_ACTS + number/status/target', async () => {
    resetSt();
    const m = makeChat();
    assert.equal(EV.PHONE_ACTS.length, 22);
    assert.equal(EV.ALL_PHONE_ACTS.length, 28);
    const expectedTargetActs = [
        'dial', 'job', 'like', 'follow', 'save', 'vote', 'share', 'mail',
        'comment', 'forum', 'bookmark', 'note', 'photo', 'block', 'transfer',
        'voicemail', 'calendar',
    ];
    assert.equal(UITRIG.PHONE_TARGET_ACTS.size, expectedTargetActs.length);
    for (const a of expectedTargetActs) assert.ok(UITRIG.PHONE_TARGET_ACTS.has(a));

    // 1. ui-triggers.js
    const tOpts = UITRIG.triggerOptions(IDX.api);
    for (const [what] of EV.PHONE_ACTS) {
        const html = UITRIG.triggersBlock('ev:1', { triggers: [{ type: 'phone', what, who: '', to: '', app: '' }] }, tOpts);
        const n = assertCleanHtml(html, `trig:${what}`);
        assert.equal(n.querySelectorAll('[data-tgf="what"] option').length, EV.ALL_PHONE_ACTS.length);
        assert.equal(!!n.querySelector('[data-tgf="to"]'), what === 'text' || what === 'call', `to for ${what}`);
        assert.equal(!!n.querySelector('[data-tgf="app"]'), what === 'app' || what === 'post', `app for ${what}`);
        assert.equal(!!n.querySelector('[data-tgf="number"]'), what === 'dial', `number for ${what}`);
        assert.equal(!!n.querySelector('[data-tgf="hotlineId"]'), what === 'dial', `hotlineId for ${what}`);
        assert.equal(!!n.querySelector('[data-tgf="status"]'), what === 'job', `status for ${what}`);
        assert.equal(!!n.querySelector('[data-tgf="op"]'), what === 'photo', `op for ${what}`);
        assert.equal(!!n.querySelector('[data-tgf="target"]'), expectedTargetActs.includes(what), `target for ${what}`);
        if (what === 'job') {
            const stVals = n.querySelectorAll('[data-tgf="status"] option').map(o => o.value);
            assert.deepEqual(stVals, ['', ...PI.JOB_STATUSES]);
            assert.equal(n.querySelector('[data-tgf="status"]').getAttribute('aria-label'), 'Job status');
        }
        if (what === 'photo') {
            const opVals = n.querySelectorAll('[data-tgf="op"] option').map(o => o.value);
            assert.deepEqual(opVals, ['', 'snap', 'view', 'upload']);
            assert.equal(n.querySelector('[data-tgf="op"]').getAttribute('aria-label'), 'Photo action');
        }
    }

    const holder = { triggers: [{ type: 'phone', what: 'dial', who: 'alice', to: '', app: '' }] };
    const tHost = makeNode('div');
    const redraw = () => { tHost.innerHTML = UITRIG.triggersBlock('ev:1', holder, tOpts); };
    UITRIG.bindTriggers(tHost, () => ({ holder, save() {}, redraw }));
    redraw();
    const numEl = tHost.querySelector('[data-tgf="number"]');
    numEl.value = ' 555-0199 ';
    await numEl.dispatch('change');
    const tgtEl = tHost.querySelector('[data-tgf="target"]');
    tgtEl.value = 'hl_1';
    await tgtEl.dispatch('change');
    assert.equal(holder.triggers[0].number, '555-0199');
    assert.equal(holder.triggers[0].target, 'hl_1');
    assert.ok(tHost.querySelector('.phx-tsum').textContent.includes('555-0199'), '.phx-tsum refreshed on number change');
    assert.ok(tHost.querySelector('.phx-tsum').textContent.includes('hl_1'), '.phx-tsum refreshed on target change');
    const tgtEl2 = tHost.querySelector('[data-tgf="target"]');
    tgtEl2.value = '__proto__';
    await tgtEl2.dispatch('change');
    assert.equal(holder.triggers[0].target, 'hl_1', 'proto target rejected');
    assert.equal(tgtEl2.value, 'hl_1', 'rejected target restores input value');

    // Switch dial -> job clears number, keeps target; set status; switch job -> text clears status & target
    tHost.querySelector('[data-tgf="what"]').value = 'job';
    await tHost.querySelector('[data-tgf="what"]').dispatch('change');
    assert.equal(holder.triggers[0].number, undefined);
    assert.equal(holder.triggers[0].target, 'hl_1');
    tHost.querySelector('[data-tgf="status"]').value = 'accepted';
    await tHost.querySelector('[data-tgf="status"]').dispatch('change');
    assert.equal(holder.triggers[0].status, 'accepted');
    assert.ok(tHost.querySelector('.phx-tsum').textContent.toLowerCase().includes('accepted'));
    tHost.querySelector('[data-tgf="status"]').value = 'bogus';
    await tHost.querySelector('[data-tgf="status"]').dispatch('change');
    assert.equal(holder.triggers[0].status, 'accepted');
    tHost.querySelector('[data-tgf="what"]').value = 'text';
    await tHost.querySelector('[data-tgf="what"]').dispatch('change');
    assert.equal(holder.triggers[0].status, undefined);
    assert.equal(holder.triggers[0].target, undefined);

    // 2. ui-images-meta.js
    const photo = {
        key: 'char__alice__pic__11111111.png',
        id: 'img_11111111',
        assetId: 'img_11111111',
        url: 'user/images/phonesim/char__alice__pic__11111111.png',
        owner: 'alice',
        bucket: 'char',
        share: 'private',
        revealState: 'held',
        triggers: [{ id: 't1', type: 'phone', what: 'dial', who: 'alice', to: '', app: '', number: '555-0100', target: 'hl_a' }],
    };
    IDX.state.media.items = [photo];
    IDX.state.media.byKey.set(photo.key, photo);
    if (IDX.state.media.byId instanceof Map) IDX.state.media.byId.set(photo.id, photo);
    const metaUi = {};
    const mApi = wrapApi({
        setAssetMeta: async (_ref, patch) => { Object.assign(photo, patch); return { ok: true, item: photo }; },
        saveAssetMeta: async (_ref, patch) => { Object.assign(photo, patch); return { ok: true, item: photo }; },
        updateAssetMeta: async (_ref, patch) => { Object.assign(photo, patch); return { ok: true, item: photo }; },
    });
    const mHost = makeNode('div');
    const drawMeta = () => { mHost.innerHTML = UIMETA.photoMetaEditorHtml(photo, mApi, metaUi); };
    drawMeta();
    assertCleanTree(mHost, 'meta:dial');
    assert.equal(mHost.querySelectorAll('[data-ptg-f="what"] option').length, EV.ALL_PHONE_ACTS.length);
    assert.equal(mHost.querySelector('[data-ptg-f="number"]').value, '555-0100');
    assert.equal(mHost.querySelector('[data-ptg-f="target"]').value, 'hl_a');
    assert.equal(mHost.querySelector('[data-ptg-f="status"]'), null);

    // Update number, switch to job, set status, switch to text
    const mNum = mHost.querySelector('[data-ptg-f="number"]');
    mNum.value = '555-0123';
    await UIMETA.handlePhotoMetaChange({ target: mNum }, mApi, metaUi, { alive: () => true, after: () => drawMeta() });
    assert.equal(photo.triggers[0].number, '555-0123');

    const mWhat1 = mHost.querySelector('[data-ptg-f="what"]');
    mWhat1.value = 'job';
    await UIMETA.handlePhotoMetaChange({ target: mWhat1 }, mApi, metaUi, { alive: () => true, after: () => drawMeta() });
    assert.equal(photo.triggers[0].number, undefined);
    const mSt = mHost.querySelector('[data-ptg-f="status"]');
    assert.ok(mSt);
    mSt.value = 'paid';
    await UIMETA.handlePhotoMetaChange({ target: mSt }, mApi, metaUi, { alive: () => true, after: () => drawMeta() });
    assert.equal(photo.triggers[0].status, 'paid');

    const mWhat2 = mHost.querySelector('[data-ptg-f="what"]');
    mWhat2.value = 'text';
    await UIMETA.handlePhotoMetaChange({ target: mWhat2 }, mApi, metaUi, { alive: () => true, after: () => drawMeta() });
    assert.equal(photo.triggers[0].status, undefined);
    assert.equal(photo.triggers[0].target, undefined);

    // 3. ui-propose-fields.js (SUPPORTED_FIELD_TYPES preserved)
    assert.deepEqual([...UIPF.SUPPORTED_FIELD_TYPES].sort(), [...AIP.PROPOSAL_ITEM_TYPES].sort());
    const fCtx = UIPF.createFieldContext(IDX.api, { prefix: 'phx-pft', dkeyPrefix: 'pft' });
    const draft = UIPF.cloneDraftItem({
        id: 'it1', type: 'rule', label: 'Rule',
        proposed: {
            name: 'Dial rule',
            triggers: [{ id: 't1', type: 'phone', what: 'dial', who: 'alice', to: '', app: '', number: '555-0400', target: 'hl_z' }],
        },
    });
    const pfHost = makeNode('div');
    const drawPf = () => {
        UIPF.resetFieldContextTokens(fCtx);
        pfHost.innerHTML = UIPF.renderProposalField(draft, 0, fCtx);
    };
    drawPf();
    assertCleanTree(pfHost, 'pf:dial');
    const pfWhat = pfHost.querySelector('[aria-label="Action"]');
    assert.equal(pfWhat.querySelectorAll('option').length, EV.ALL_PHONE_ACTS.length);
    assert.equal(pfHost.querySelector('[aria-label="Phone number"]').value, '555-0400');
    assert.equal(pfHost.querySelector('[aria-label="Target ID"]').value, 'hl_z');
    assert.equal(pfHost.querySelector('[aria-label="Job status"]'), null);

    pfWhat.value = 'job';
    UIPF.applyFieldChange(draft, pfWhat, fCtx, { commit: true });
    assert.equal(draft.proposed.triggers[0].number, undefined);
    drawPf();
    const pfSt = pfHost.querySelector('[aria-label="Job status"]');
    assert.ok(pfSt);
    pfSt.value = 'in_progress';
    UIPF.applyFieldChange(draft, pfSt, fCtx, { commit: true });
    assert.equal(draft.proposed.triggers[0].status, 'in_progress');

    const pfWhat2 = pfHost.querySelector('[aria-label="Action"]');
    pfWhat2.value = 'search';
    UIPF.applyFieldChange(draft, pfWhat2, fCtx, { commit: true });
    assert.equal(draft.proposed.triggers[0].status, undefined);
    assert.equal(draft.proposed.triggers[0].target, undefined);
    drawPf();
    assert.equal(pfHost.querySelector('[aria-label="Target ID"]'), null);
    assert.equal(m.cast.alice.id, 'alice');
});

test('P6B.2B: ui-apps renders all KIT_LEVERS controls (incl. masked passphrase) and hides Fill content on non-fillable apps', async () => {
    resetSt();
    const m = makeChat();
    m.appProfiles = {
        'x-club': { id: 'x-club', label: 'Guild Board', icon: '🛡️', color: '#3b82f6', source: 'custom', kit: 'forum', levers: { preset: 'guild', allowAnon: true, gateLabel: 'Seal', passphrase: 'open sesame' }, data: KITS_MOD.kitDefaults('forum') },
        'x-arcade': { id: 'x-arcade', label: 'Arcade', icon: '🎮', color: '#8b5cf6', source: 'custom', kit: 'game', levers: { variant: 'cipher', difficulty: 'hard', seconds: 20 }, data: KITS_MOD.kitDefaults('game') },
        'x-mart': { id: 'x-mart', label: 'Night Mart', icon: '🛍️', color: '#10b981', source: 'custom', kit: 'shop', levers: { currency: '¥', priceLevel: 'cheap', delivery: '20 min', itemsPerFill: 6 }, data: KITS_MOD.kitDefaults('shop') },
        'x-radio': { id: 'x-radio', label: 'Radio', icon: '📻', color: '#64748b', source: 'custom', html: '<div>hi</div>', css: '', js: '' },
    };

    const host = makeNode('div');
    const ui = { appSel: 'x-club', idSuffix: '_a', openMap: new Map() };
    UIAPPS.renderAppsTab(host, IDX.api, ui);
    assertCleanTree(host, 'apps:forum');

    // Forum levers
    for (const k of Object.keys(KITS_MOD.KIT_LEVERS.forum)) {
        assert.ok(host.querySelector(`[data-alv="${k}"]`), `missing forum lever ${k}`);
    }
    const presetSel = host.querySelector('[data-alv="preset"]');
    assert.equal(presetSel.tagName, 'SELECT');
    assert.deepEqual(presetSel.querySelectorAll('option').map(o => o.value), [...KITS_MOD.FORUM_PRESETS]);
    assert.equal(presetSel.value, 'guild');
    const passEl = host.querySelector('[data-alv="passphrase"]');
    assert.equal(passEl.type, 'password');
    assert.equal(passEl.getAttribute('autocomplete'), 'off');
    assert.equal(passEl.getAttribute('data-no-assist'), '1');
    assert.equal(host.querySelector('[data-alv="allowAnon"]').type, 'checkbox');
    assert.equal(host.querySelector('[data-alv="gateLabel"]').getAttribute('maxlength'), '60');
    assert.ok(host.querySelector('[data-afill]') && host.querySelector('[data-aa="fill"]'));

    presetSel.value = 'darknet';
    await presetSel.dispatch('change');
    assert.equal(m.appProfiles['x-club'].levers.preset, 'darknet');
    presetSel.value = 'invalid_preset';
    await presetSel.dispatch('change');
    assert.equal(m.appProfiles['x-club'].levers.preset, 'darknet');
    assert.equal(presetSel.value, 'darknet');

    const anonEl = host.querySelector('[data-alv="allowAnon"]');
    anonEl.checked = false;
    await anonEl.dispatch('change');
    assert.equal(m.appProfiles['x-club'].levers.allowAnon, false);

    passEl.value = 'new-secret';
    await passEl.dispatch('change');
    assert.equal(m.appProfiles['x-club'].levers.passphrase, 'new-secret');

    // Game levers
    await host.querySelector('[data-asel="x-arcade"]').click();
    assertCleanTree(host, 'apps:game');
    for (const k of Object.keys(KITS_MOD.KIT_LEVERS.game)) {
        assert.ok(host.querySelector(`[data-alv="${k}"]`), `missing game lever ${k}`);
    }
    const varSel = host.querySelector('[data-alv="variant"]');
    assert.equal(varSel.tagName, 'SELECT');
    assert.deepEqual(varSel.querySelectorAll('option').map(o => o.value), [...KITS_MOD.GAME_VARIANTS]);
    assert.equal(varSel.value, 'cipher');
    varSel.value = 'dice';
    await varSel.dispatch('change');
    assert.equal(m.appProfiles['x-arcade'].levers.variant, 'dice');
    varSel.value = 'bogus';
    await varSel.dispatch('change');
    assert.equal(m.appProfiles['x-arcade'].levers.variant, 'dice');

    // Shop levers
    await host.querySelector('[data-asel="x-mart"]').click();
    assertCleanTree(host, 'apps:shop');
    for (const k of Object.keys(KITS_MOD.KIT_LEVERS.shop)) {
        assert.ok(host.querySelector(`[data-alv="${k}"]`), `missing shop lever ${k}`);
    }

    // Fill content hidden on camera, weather, phone, and non-kit custom apps (even if canFill: true is forced)
    const forcedApi = wrapApi({
        appProfiles: () => IDX.api.appProfiles().map(p => Object.assign({}, p, { canFill: true })),
    });
    const fHost = makeNode('div');
    const fUi = { appSel: 'news', openMap: new Map() };
    UIAPPS.renderAppsTab(fHost, forcedApi, fUi);
    assert.ok(fHost.querySelector('[data-afill]'), 'news shows Fill content');
    for (const id of ['camera', 'weather', 'phone', 'x-radio']) {
        await fHost.querySelector(`[data-asel="${id}"]`).click();
        assert.equal(fHost.querySelector('[data-afill]'), null, `data-afill must be hidden for ${id}`);
        assert.equal(fHost.querySelector('[data-aa="fill"]'), null, `fill button must be hidden for ${id}`);
    }
});

test('P6B.2B: ui-assist skips passphrase/hotline/trigger fields & omits secrets from formText; ui-helpers FOCUS_ATTRS', async () => {
    resetSt();
    makeChat();
    const seen = [];
    const api = wrapApi({
        assistField: async opts => { seen.push(opts); return 'Updated prose'; },
    });

    const box = makeNode('div', { class: 'phx-mbody' });
    box.innerHTML = `
      <input class="text_pole" type="text" data-assist="1" data-hl-f="number" value="555-SECRET-NUM">
      <input class="text_pole" type="text" data-assist="1" data-hl-f="setFlag" value="flag_secret_1">
      <input class="text_pole" type="password" data-assist="1" data-alv="passphrase" value="pw_kit_1">
      <input class="text_pole" type="text" data-assist="1" data-alv="passphrase" value="pw_kit_text">
      <input class="text_pole" type="text" data-assist="1" name="passphrase" value="pw_name_2">
      <input class="text_pole" type="text" data-assist="1" data-s="forum.passphrase" value="pw_setting_3">
      <input class="text_pole" type="text" data-assist="1" data-wxc-f="id" value="cond_slug">
      <input class="text_pole" type="text" data-assist="1" data-ptg-f="number" value="555-PTG-NUM">
      <input class="text_pole" type="text" data-assist="1" data-ptg-f="target" value="ptg_tgt_secret">
      <input class="text_pole" type="text" data-assist="1" data-ptg-f="hotlineId" value="ptg_hl_secret">
      <input class="text_pole" type="text" data-assist="1" data-tgf="number" value="555-TG-NUM">
      <input class="text_pole" type="text" data-assist="1" data-tgf="target" value="tg_tgt">
      <input class="text_pole" type="text" data-assist="1" data-tgf="hotlineId" value="tg_hl_secret">
      <input class="text_pole" type="text" data-assist="1" data-pf-kind="str" value="pf_kind_secret">
      <input class="text_pole" type="text" data-assist="1" data-tg-redacted="1" value="tg_red_secret">
      <input class="text_pole" type="text" data-assist="1" data-alv-redacted="1" value="alv_red_secret">
      <select class="text_pole" data-hl-f="eventId"><option value="ev_secret_tok" selected>Linked</option></select>
      <textarea class="text_pole" data-hl-f="response" data-hl-secret="1">direct_secret_script</textarea>
      <textarea class="text_pole" data-hl-f="response" data-hl-hidden="1">direct_hidden_script</textarea>
      <textarea class="text_pole" data-hl-redacted="1">redacted_hl_val</textarea>
      <textarea class="text_pole" data-wx-redacted="1">redacted_wx_val</textarea>
      <div data-hl-secret="1">
        <input class="text_pole" type="text" data-assist="1" value="nested_secret_label">
        <textarea class="text_pole">nested_secret_response</textarea>
      </div>
      <div data-hl-hidden="1">
        <input class="text_pole" type="text" data-assist="1" value="nested_hidden_label">
        <textarea class="text_pole">nested_hidden_response</textarea>
      </div>
      <input class="text_pole" type="text" data-f="role" value="Harbor pilot">
      <textarea class="text_pole" data-f="bio">Friendly sailor</textarea>
    `;
    UIASSIST.enhanceAssist(box, api);
    const enhanced = box.querySelectorAll('[data-aienh="1"]').map(el => el.dataset.f);
    assert.deepEqual(enhanced.sort(), ['bio', 'role'], 'only safe role & bio fields get AI assist');

    const bars = box.querySelectorAll('.phx-aibar');
    const bioBar = bars[bars.length - 1];
    await bioBar.querySelector('[data-ai="generate"]').click();
    await flush();
    assert.equal(seen.length, 1);
    const form = seen[0].form;
    assert.ok(form.includes('Harbor pilot'), 'safe sibling field stays in formText');
    for (const bad of [
        '555-SECRET-NUM', 'flag_secret_1', 'pw_kit_1', 'pw_kit_text', 'pw_name_2', 'pw_setting_3',
        '555-PTG-NUM', 'ptg_tgt_secret', 'ptg_hl_secret', '555-TG-NUM', 'tg_tgt', 'tg_hl_secret',
        'pf_kind_secret', 'tg_red_secret', 'alv_red_secret', 'ev_secret_tok',
        'direct_secret_script', 'direct_hidden_script',
        'redacted_hl_val', 'redacted_wx_val', 'nested_secret_label', 'nested_secret_response',
        'nested_hidden_label', 'nested_hidden_response',
    ]) {
        assert.ok(!form.includes(bad), `formText leaked excluded value: ${bad}`);
    }

    // FOCUS_ATTRS: no duplicates in source + restoration for all 15 original + 4 clear attrs (without id)
    const uihSrc = readRepo('src/ui-helpers.js');
    const faMatch = /const FOCUS_ATTRS = \[([^\]]+)\];/.exec(uihSrc);
    assert.ok(faMatch, 'FOCUS_ATTRS array found');
    const faList = [...faMatch[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
    assert.equal(new Set(faList).size, faList.length, 'FOCUS_ATTRS must have no duplicates');
    assert.equal(faList[faList.length - 1], 'name', 'name stays last in FOCUS_ATTRS');
    const expectedFocusAttrs = [
        'data-alv', 'data-alv-clear',
        'data-wx-f', 'data-wx-act', 'data-wx-clr', 'data-wx-edit', 'data-wx-unpin',
        'data-wxc-f', 'data-wxc-act', 'data-wxc-clr', 'data-wxc-edit', 'data-wxc-del',
        'data-hl-f', 'data-hl-act', 'data-hl-clr', 'data-hl-sel', 'data-hl-del', 'data-hl-reveal', 'data-hl-toggle',
    ];
    for (const attr of expectedFocusAttrs) {
        const root = makeNode('div');
        root.innerHTML = `<button type="button" ${attr}="k1">One</button><button type="button" ${attr}="k2">Two</button>`;
        root.querySelector(`[${attr}="k2"]`).focus();
        const snap = UIH.captureUiState(root);
        assert.equal(snap.focus && snap.focus.loc && snap.focus.loc.attr, attr, `expected FOCUS_ATTRS to match ${attr}`);
        root.innerHTML = `<button type="button" ${attr}="k0">Zero</button><button type="button" ${attr}="k1">One</button><button type="button" ${attr}="k2">Two</button>`;
        UIH.restoreUiState(root, snap);
        assert.equal(docObj.activeElement.getAttribute(attr), 'k2', `focus restored for ${attr}`);
    }
});

test('P6B.2B T1/T5: data-jump inside [data-plot-host], listener cleanup, checkChat redraw, and import state reset', async () => {
    resetSt();
    const m = makeChat();
    IDX.api.saveHotline({
        id: 'hl_keep_1', number: '555-1111', label: 'Secret Dock', response: 'Old chat secret',
        hideFromMe: true, secret: true, enabled: true,
    });
    const drawerHost = makeNode('div', { id: 'extensions_settings2' });
    docObj.getElementById = id => (id === 'extensions_settings2' ? drawerHost : (id === 'phx-settings-root' ? drawerHost.querySelector('#phx-settings-root') : null));
    await UI.initSettingsUi(IDX.api);

    let popupRoot = null;
    let popupOpts = null;
    const closeGate = deferred();
    stCtx.callGenericPopup = async (el, type, _def, opts) => {
        if (type === stCtx.POPUP_TYPE.CONFIRM) return true;
        popupRoot = el;
        popupOpts = opts;
        return closeGate.promise;
    };

    // Start in World tab inside openManager
    const p = UI.openManager(null, { hub: 'cast', sub: 'world' });
    await flush();
    assert.ok(popupRoot);

    // Click Weather pins data-jump inside [data-plot-host] -> navigates and expands weather-pins
    const wxJump = popupRoot.querySelector('[data-plot-host] [data-jump^="settings:weather"]');
    assert.ok(wxJump);
    await wxJump.click();
    await flush();
    assert.equal(popupRoot.querySelector('[data-sub-pane]').dataset.subPane, 'weather');
    assert.equal(popupRoot.querySelector('[data-wx-pins]').open, true, 'weather-pins expanded via jump');
    const wxHost1 = popupRoot.querySelector('[data-weather-tools-host]');
    assert.ok(wxHost1._listenerEntries('click').length > 0);

    // onWeatherChange keeps unsaved form edits (including via drawer ovclear)
    IDX.state.settingsScope = 'chat';
    UI.syncSettingsUi();
    popupRoot.querySelector('[data-wx-f="note"]').value = 'Keep my draft note';
    popupRoot.querySelector('[data-wxc-f="label"]').value = 'Keep my cond draft';
    const uSel = popupRoot.querySelector('[data-s="weather.units"]');
    uSel.value = 'F';
    await uSel.dispatch('change');
    assert.equal(popupRoot.querySelector('[data-wx-f="note"]').value, 'Keep my draft note');
    assert.equal(popupRoot.querySelector('[data-wxc-f="label"]').value, 'Keep my cond draft');
    assert.ok(popupRoot.querySelector('[data-wx-upcoming-list]').textContent.includes('°F'));

    // Drawer data-ui="ovclear" refreshes open Studio Weather tools
    const drawerRoot = drawerHost.querySelector('#phx-settings-root');
    const dOv = drawerRoot && drawerRoot.querySelector('[data-ui="ovclear"]');
    assert.ok(dOv, 'drawer renders data-ui="ovclear"');
    await dOv.click();
    await flush();
    assert.ok(popupRoot.querySelector('[data-wx-upcoming-list]').textContent.includes('°C'));
    assert.equal(popupRoot.querySelector('[data-wx-f="note"]').value, 'Keep my draft note');
    IDX.state.settingsScope = 'global';

    // Navigate back to World -> wxHost1 listeners removed on tab switch
    await popupRoot.querySelector('[data-hub="cast"]').click();
    await flush();
    await popupRoot.querySelector('[data-sub="world"]').click();
    await flush();
    assert.equal(wxHost1._listenerEntries('click').length, 0, 'weather listeners removed on tab switch');
    assert.equal(wxHost1._listenerEntries('toggle').length, 0);

    // Click Hotlines data-jump inside [data-plot-host]
    await popupRoot.querySelector('[data-plot-host] [data-jump="plot:hotlines"]').click();
    await flush();
    assert.equal(popupRoot.querySelector('[data-sub-pane]').dataset.subPane, 'hotlines');
    assert.ok(popupRoot.querySelector('[data-hotlines-panel]'));
    const hlHost1 = popupRoot.querySelector('[data-plot-host]');
    assert.ok(hlHost1._listenerEntries('click').length > 0);

    // Click Automations data-jump inside renderHotlinesPanel
    await popupRoot.querySelector('[data-plot-host] [data-jump="plot:events"]').click();
    await flush();
    assert.equal(popupRoot.querySelector('[data-sub-pane]').dataset.subPane, 'events');
    assert.equal(hlHost1._listenerEntries('click').length, 0, 'hotline listeners removed on tab switch');

    // Return to hotlines, reveal hidden hotline, then import memory -> hlState/wxState reset
    await popupRoot.querySelector('[data-sub="hotlines"]').click();
    await flush();
    await popupRoot.querySelector('[data-hl-locked="1"] [data-hl-reveal]').click();
    await flush();
    assert.ok(popupRoot.querySelector('[data-plot-host]').innerHTML.includes('Secret Dock'));

    await popupRoot.querySelector('[data-hub="settings"]').click();
    await flush();
    await popupRoot.querySelector('[data-sub="library"]').click();
    await flush();
    const imp = popupRoot.querySelector('[data-import]');
    assert.ok(imp);
    const snapJson = JSON.stringify(m);
    imp.files = [{ text: async () => snapJson }];
    await imp.dispatch('change');
    await flush();
    await popupRoot.querySelector('[data-hub="plot"]').click();
    await flush();
    await popupRoot.querySelector('[data-sub="hotlines"]').click();
    await flush();
    assert.ok(!popupRoot.querySelector('[data-plot-host]').innerHTML.includes('Secret Dock'), 'import resets revealed hlState');

    // Reveal again, then switch chat -> checkChat() redraws plot:hotlines and clears stale DOM + listeners
    await popupRoot.querySelector('[data-hl-locked="1"] [data-hl-reveal]').click();
    await flush();
    const hlHost2 = popupRoot.querySelector('[data-plot-host]');
    assert.ok(hlHost2.innerHTML.includes('Secret Dock'));
    const m2 = MEM.emptyMemory('chat-2');
    m2.clock = { day: 1, date: '2026-11-01', time: '08:00' };
    m2.hotlines = [{ id: 'hl_new', number: '555-2222', normNumber: '5552222', label: 'New Chat Line', enabled: true }];
    IDX.state.memory.mem = m2;
    IDX.state.chatEpoch++;
    IDX.runWeather(true, { silent: true });
    UI.syncSettingsUi();
    await flush();
    assert.equal(hlHost2._listenerEntries('click').length, 0, 'hotline listeners removed on chat change');
    const hlAfter = popupRoot.querySelector('[data-plot-host]');
    assert.ok(!hlAfter.innerHTML.includes('Secret Dock'), 'stale revealed hotline cleared on chat switch');
    assert.ok(hlAfter.innerHTML.includes('New Chat Line'), 'new chat hotline rendered by checkChat');

    // Switch to settings:weather, swap chat again -> checkChat() redraws settings:weather
    await popupRoot.querySelector('[data-hub="settings"]').click();
    await flush();
    await popupRoot.querySelector('[data-sub="weather"]').click();
    await flush();
    const wxHost2 = popupRoot.querySelector('[data-weather-tools-host]');
    assert.ok(wxHost2.innerHTML.includes('2026-11-01'));
    const m3 = MEM.emptyMemory('chat-3');
    m3.clock = { day: 1, date: '2026-12-05', time: '10:00' };
    IDX.state.memory.mem = m3;
    IDX.state.chatEpoch++;
    IDX.runWeather(true, { silent: true });
    UI.syncSettingsUi();
    await flush();
    assert.equal(wxHost2._listenerEntries('click').length, 0, 'weather listeners removed on chat change');
    const wxHost3 = popupRoot.querySelector('[data-weather-tools-host]');
    assert.ok(wxHost3.innerHTML.includes('2026-12-05'));

    // Close Studio -> active host listeners removed
    if (popupOpts && typeof popupOpts.onClosing === 'function') await popupOpts.onClosing();
    closeGate.resolve(true);
    await p;
    assert.equal(wxHost3._listenerEntries('click').length, 0, 'weather listeners removed on close');

    // api.openManager fallback when ui.jump is omitted (renderWorldTab & renderHotlinesPanel)
    const opened = [];
    const fbApi = wrapApi({ openManager: (_id, o) => opened.push(o) });
    const wHost = makeNode('div');
    UIPLOT.renderWorldTab(wHost, fbApi, { idSuffix: '_7' });
    await wHost.querySelector('[data-jump="settings:weather:weather-pins_7"]').click();
    const hHost = makeNode('div');
    const hCtrl = UIWT.renderHotlinesPanel(hHost, fbApi, {});
    await hHost.querySelector('[data-jump="plot:events"]').click();
    hCtrl.destroy();
    assert.deepEqual(opened, [
        { hub: 'settings', sub: 'weather', dkey: 'weather-pins_7' },
        { hub: 'plot', sub: 'events' },
    ]);
});

test('P6B.2B T2: enhanceAssist on real rendered Hotlines, Weather, and Trigger panels', async () => {
    resetSt();
    const m = makeChat();
    m.events = [EV.newEvent({ id: 'ev_public_9', name: 'Pier Bell' })];
    const seen = [];
    const api = wrapApi({ assistField: async opts => { seen.push(opts); return 'Polished script'; } });

    // Real non-secret Hotlines panel: response is enhanced; number/setFlag/eventId excluded from formText
    const hlHost = makeNode('div', { class: 'phx-mbody' });
    const hlCtrl = UIWT.renderHotlinesPanel(hlHost, api, {});
    hlHost.querySelector('[data-hl-f="number"]').value = '555-8888';
    hlHost.querySelector('[data-hl-f="label"]').value = 'Ferry Info';
    hlHost.querySelector('[data-hl-f="setFlag"]').value = 'flag_ferry_priv';
    const evOpt = findByText(hlHost, '[data-hl-f="eventId"] option', 'Pier Bell');
    hlHost.querySelector('[data-hl-f="eventId"]').value = evOpt.value;
    hlHost.querySelector('[data-hl-f="response"]').value = 'Welcome aboard.';
    UIASSIST.enhanceAssist(hlHost, api);
    assertCleanTree(hlHost, 'assist:hl-public');
    assert.equal(hlHost.querySelector('[data-hl-f="number"]').dataset.aienh, undefined);
    assert.equal(hlHost.querySelector('[data-hl-f="setFlag"]').dataset.aienh, undefined);
    assert.equal(hlHost.querySelector('[data-hl-f="response"]').dataset.aienh, '1');
    await hlHost.querySelector('.phx-aibar [data-ai="generate"]').click();
    await flush();
    assert.equal(seen.length, 1);
    assert.ok(seen[0].form.includes('Ferry Info'));
    assert.ok(!seen[0].form.includes('555-8888'));
    assert.ok(!seen[0].form.includes('flag_ferry_priv'));
    assert.ok(!seen[0].form.includes(evOpt.value));
    assert.ok(!seen[0].form.includes('ev_public_9'));

    // Secret hotline: zero AI assist bars
    hlHost.querySelector('[data-hl-f="secret"]').checked = true;
    await hlHost.querySelector('[data-hl-f="secret"]').dispatch('change');
    UIASSIST.enhanceAssist(hlHost, api);
    assert.equal(hlHost.querySelectorAll('.phx-aibar').length, 0);
    hlCtrl.destroy();

    // Real Weather tools panel: no assist on id/redacted inputs, clean tree
    const wxHost = makeNode('div', { class: 'phx-mbody' });
    const wxCtrl = UIWT.renderWeatherTools(wxHost, api, {});
    UIASSIST.enhanceAssist(wxHost, api);
    assertCleanTree(wxHost, 'assist:wx');
    assert.equal(wxHost.querySelector('[data-wxc-f="id"]').dataset.aienh, undefined);
    wxCtrl.destroy();

    // Real triggersBlock alongside a rule textarea: number/target/hotlineId excluded from formText
    const rHost = makeNode('div', { class: 'phx-rule-ed' });
    rHost.innerHTML = UITRIG.triggersBlock('r:1', {
        triggers: [{ type: 'phone', what: 'dial', who: 'alice', number: '555-4321', hotlineId: 'hl_trig_9', target: 'tgt_trig_9' }],
    }, UITRIG.triggerOptions(api)) + '<textarea class="text_pole" data-f="prompt">Draft rule</textarea>';
    UIASSIST.enhanceAssist(rHost, api);
    assert.equal(rHost.querySelectorAll('[data-aienh="1"]').length, 1);
    await rHost.querySelector('.phx-aibar [data-ai="generate"]').click();
    await flush();
    assert.equal(seen.length, 2);
    for (const bad of ['555-4321', 'hl_trig_9', 'tgt_trig_9']) {
        assert.ok(!seen[1].form.includes(bad), `rule formText leaked ${bad}`);
    }
});

test('P6B.2B T3: containsPathSpoiler, bare-% decoding, uniform tokenization, icon masking, dup-ID redaction, and Timeline wx spoilers/jumps', async () => {
    resetSt();
    const m = makeChat();
    m.cast.ghost.mystery.truth = 'sunken ferry';
    m.cast.alice.secret.names = ['Aurelia Vance', 'Zeph'];

    // safeDecodeText handles bare %, invalid %FF runs, and double encoding
    assert.equal(STUDIO.safeDecodeText('50% chance %41urelia'), '50% chance Aurelia');
    assert.equal(STUDIO.safeDecodeText('50% %FF %41urelia'), '50% %FF Aurelia');
    assert.equal(STUDIO.safeDecodeText('50% %FF%41urelia'), '50% %FFAurelia');
    assert.equal(STUDIO.safeDecodeText('%2541urelia'), 'Aurelia');
    assert.equal(STUDIO.containsPathSpoiler(m, 'sunken_ferry'), true);
    assert.equal(STUDIO.containsPathSpoiler(m, 'sunken%20ferry'), true);
    assert.equal(STUDIO.containsPathSpoiler(m, '50% chance %41urelia Vance'), true);
    assert.equal(STUDIO.containsPathSpoiler(m, '50% %FF %5Aeph'), true);

    // Custom conditions: space-separated truth ID, spoiler icon/nightIcon, genre/sky
    IDX.api.setWeatherCustomConditions([
        { id: 'sunken_ferry', label: '50% %41urelia Vance fog', icon: 'Zeph', nightIcon: 'sunken ferry', genre: 'sunken_ferry', sky: 'sunken_ferry', advisory: 'sunken%20ferry alert' },
        { id: 'plain_mist', label: 'Plain Mist', icon: '🌫️' },
    ]);
    m.weather.areaDays = {
        'sunken_ferry': { '2026-10-16': { cond: 'fog', hi: 58, lo: 48, src: 'user', advisory: '50% %41urelia Vance' } },
        'north docks': { '2026-10-16': { cond: 'rain', hi: 60, lo: 50, src: 'user' } },
    };

    const wxHost = makeNode('div');
    const wxCtrl = UIWT.renderWeatherTools(wxHost, IDX.api, {});
    for (const leak of ['sunken_ferry', 'sunken ferry', 'sunken%20ferry', 'Aurelia', '%41urelia', 'Zeph']) {
        assert.ok(!wxHost.innerHTML.includes(leak), `weather panel leaked ${leak}`);
    }
    // Uniform tokenization: BOTH custom conditions and BOTH areas use opaque prefixes
    for (const row of wxHost.querySelectorAll('[data-wxc-row]')) {
        assert.ok(row.dataset.wxcRow.startsWith('__wxc_'));
    }
    for (const btn of wxHost.querySelectorAll('[data-wx-pinned-list] [data-wx-edit]')) {
        assert.ok(btn.dataset.wxArea.startsWith('__wxa_'));
    }
    // Unknown / raw unprefixed tokens are rejected
    const fakeEdit = makeNode('button', { 'data-wxc-edit': 'plain_mist' });
    wxHost.appendChild(fakeEdit);
    await fakeEdit.click();
    assert.equal(wxHost.querySelector('[data-wxc-f="label"]').value, '', 'raw unprefixed cond ID rejected');
    const fakeUnpin = makeNode('button', { 'data-wx-unpin': '2026-10-16|north docks', 'data-wx-date': '2026-10-16', 'data-wx-area': 'north docks' });
    wxHost.appendChild(fakeUnpin);
    await fakeUnpin.click();
    assert.ok(m.weather.areaDays['north docks']['2026-10-16'], 'raw unprefixed area rejected');

    // Duplicate-ID error redacts spoiler ID
    wxHost.querySelector('[data-wxc-f="id"]').value = 'sunken_ferry';
    wxHost.querySelector('[data-wxc-f="label"]').value = 'Another';
    await wxHost.querySelector('[data-wxc-act="save"]').click();
    const dupMsg = wxHost.querySelector('[data-wxc-msg]');
    assert.equal(dupMsg.getAttribute('role'), 'alert');
    assert.ok(dupMsg.textContent.includes('already exists'));
    assert.ok(!dupMsg.textContent.includes('sunken_ferry'), 'duplicate-ID error must redact spoiler ID');
    assert.ok(dupMsg.textContent.includes(UIWT.REDACTED_TEXT));

    // Edit spoiler condition: icon, nightIcon, genre, sky all masked with value="" & placeholder=REDACTED_TEXT
    await wxHost.querySelectorAll('[data-wxc-edit]')[0].click();
    assertCleanTree(wxHost, 'wx:edit-spoiler-cond');
    for (const k of ['id', 'label', 'icon', 'nightIcon', 'genre', 'sky', 'advisory']) {
        const el = wxHost.querySelector(`[data-wxc-f="${k}"]`);
        assert.equal(el.dataset.wxRedacted, '1', `${k} must be marked redacted`);
        assert.equal(el.value, '', `${k} value must be empty (no maxlength overflow)`);
        assert.equal(el.placeholder, UIWT.REDACTED_TEXT);
        assert.ok(wxHost.querySelector(`[data-wxc-clr="${k}"]`), `${k} has explicit Clear button`);
    }
    // Whitespace-only in redacted fields preserves originals; saving REDACTED_TEXT is blocked
    wxHost.querySelector('[data-wxc-f="genre"]').value = UIWT.REDACTED_TEXT;
    await wxHost.querySelector('[data-wxc-act="save"]').click();
    assert.equal(m.weather.customConditions[0].genre, 'sunken_ferry');
    assert.ok(wxHost.querySelector('[data-wxc-msg]').textContent.includes('placeholder'));
    wxHost.querySelector('[data-wxc-f="genre"]').value = '   ';
    wxHost.querySelector('[data-wxc-f="sky"]').value = '  ';
    wxHost.querySelector('[data-wxc-f="bad"]').checked = true;
    await wxHost.querySelector('[data-wxc-act="save"]').click();
    assert.equal(m.weather.customConditions[0].icon, 'Zeph');
    assert.equal(m.weather.customConditions[0].nightIcon, 'sunken ferry');
    assert.equal(m.weather.customConditions[0].genre, 'sunken_ferry');
    assert.equal(m.weather.customConditions[0].sky, 'sunken_ferry');
    assert.equal(m.weather.customConditions[0].bad, true);

    // Explicit Clear clears redacted sky
    await wxHost.querySelectorAll('[data-wxc-edit]')[0].click();
    await wxHost.querySelector('[data-wxc-clr="sky"]').click();
    assert.equal(wxHost.querySelector('[data-wxc-f="sky"]').dataset.wxRedacted, undefined);
    await wxHost.querySelector('[data-wxc-act="save"]').click();
    assert.equal(m.weather.customConditions[0].sky, '');
    wxCtrl.destroy();

    // Hotline ID with space-separated truth & percent-encoded spoiler is hidden in idSafe/idHint
    m.hotlines = [
        { id: 'hl_sunken_ferry', number: '555-0101', normNumber: '5550101', label: '50% %41urelia Vance', category: 'info', enabled: true },
    ];
    const hlHost = makeNode('div');
    const hlCtrl = UIWT.renderHotlinesPanel(hlHost, IDX.api, {});
    await hlHost.querySelector('[data-hl-sel]').click();
    assert.ok(!hlHost.innerHTML.includes('sunken_ferry'));
    assert.ok(!hlHost.innerHTML.includes('%41urelia'));
    hlCtrl.destroy();

    // Timeline: spoiler custom weather (title, sub, area, wx.label, wx.icon -> '🌦') & wx:${ak}:${iso} jumps
    IDX.api.setWeatherDay('2026-10-15', { cond: 'sunken_ferry', hi: 65, lo: 52, units: 'F' });
    const jumps = [];
    const tlUi = { arcSub: 'timeline', idSuffix: '_3', jump: spec => jumps.push(spec) };
    const tlHost = makeNode('div');
    const tlCtrl = UIARCS.renderQuestsTab(tlHost, IDX.api, tlUi);
    for (const leak of ['sunken_ferry', 'sunken ferry', 'Aurelia', '%41urelia', 'Zeph']) {
        assert.ok(!tlHost.innerHTML.includes(leak), `timeline leaked ${leak}`);
    }
    const day15 = findByText(tlHost, '.phx-tl-day', '2026-10-15');
    assert.ok(day15);
    const wxChip = day15.querySelector('.phx-tl-wx');
    assert.ok(wxChip.textContent.includes('🌦'), 'spoiler wx.icon replaced with 🌦');
    assert.ok(wxChip.getAttribute('title').includes(UIWT.REDACTED_TEXT), 'spoiler wx.label redacted');
    // All wx data-tljump values are uniformly tokenized (no raw area in data-*)
    const wxJumps = tlHost.querySelectorAll('[data-tljump^="wx:"]');
    assert.ok(wxJumps.length >= 3, 'global + 2 area-pinned timeline rows');
    for (const el of wxJumps) {
        assert.ok(/^wx:__w\d+$/.test(el.dataset.tljump), `unexpected data-tljump ${el.dataset.tljump}`);
    }
    // Click tokenized area row (north docks) -> expands weather-pins_3 and sets ui.wxFocus
    const ndTl = findByText(tlHost, '[data-tljump^="wx:"]', 'north docks');
    assert.ok(ndTl);
    await ndTl.click();
    assert.deepEqual(jumps, ['settings:weather:weather-pins_3']);
    assert.deepEqual(tlUi.wxFocus, { date: '2026-10-16', area: 'north docks' });

    // Direct wx:${iso} and wx:${ak}:${iso} + api.openManager fallback
    const opened = [];
    const fbUi = { arcSub: 'timeline', idSuffix: '_4' };
    const fbHost = makeNode('div');
    const fbCtrl = UIARCS.renderQuestsTab(fbHost, wrapApi({ openManager: (_id, o) => opened.push(o) }), fbUi);
    const syn1 = makeNode('div', { 'data-tljump': 'wx:2026-10-15' });
    fbHost.appendChild(syn1);
    await syn1.click();
    assert.deepEqual(fbUi.wxFocus, { date: '2026-10-15', area: '' });
    const syn2 = makeNode('div', { 'data-tljump': 'wx:north docks:2026-10-16' });
    fbHost.appendChild(syn2);
    await syn2.click();
    assert.deepEqual(fbUi.wxFocus, { date: '2026-10-16', area: 'north docks' });
    assert.deepEqual(opened, [
        { hub: 'settings', sub: 'weather', dkey: 'weather-pins_4' },
        { hub: 'settings', sub: 'weather', dkey: 'weather-pins_4' },
    ]);
    // Unknown token rejected
    const synBad = makeNode('div', { 'data-tljump': 'wx:__w9999' });
    fbHost.appendChild(synBad);
    await synBad.click();
    assert.equal(opened.length, 2);
    tlCtrl.destroy();
    fbCtrl.destroy();

    // renderWeatherTools consumes ui.wxFocus cleanly
    const fHost = makeNode('div');
    const fCtrl = UIWT.renderWeatherTools(fHost, IDX.api, tlUi);
    assert.equal(tlUi.wxFocus, null);
    assert.equal(fHost.querySelector('[data-wx-f="date"]').value, '2026-10-16');
    assert.equal(fHost.querySelector('[data-wx-f="area"]').value, 'north docks');
    assert.equal(fHost.querySelector('[data-wx-pins]').open, true);
    fCtrl.destroy();
});

test('P6B.2B T4: areaDays pruning, ovclear, pinnedEntries/area-only pins, hi<lo, C<->F, collisions, MAX_WEATHER_AREAS, and redacted pin edits', async () => {
    const s = resetSt();
    const m = makeChat();
    m.cast.ghost.mystery.truth = 'sunken ferry';

    // 1. areaDays pruning on climate/enabled change (keeps src:'user' + valid ISO, drops model/empty/proto)
    m.weather.days['2026-10-16'] = { cond: 'storm', hi: 65, lo: 50, src: 'user' };
    m.weather.days['not-a-date'] = { cond: 'sunny', hi: 70, lo: 55, src: 'user' };
    Object.defineProperty(m.weather.days, 'toString', { value: { cond: 'sunny', src: 'user' }, enumerable: true, configurable: true });
    m.weather.areaDays = {
        'north docks': {
            '2026-10-16': { cond: 'rain', hi: 60, lo: 48, src: 'user' },
            '2026-10-17': { cond: 'sunny', hi: 66, lo: 52, src: 'model' },
            'bad-date': { cond: 'fog', hi: 55, lo: 45, src: 'user' },
        },
        'empty area': {
            '2026-10-17': { cond: 'cloudy', hi: 62, lo: 50, src: 'model' },
        },
    };
    Object.defineProperty(m.weather.areaDays, 'toString', { value: { '2026-10-16': { cond: 'fog', src: 'user' } }, enumerable: true, configurable: true });
    Object.defineProperty(m.weather.areaDays, 'valueOf', { value: { '2026-10-16': { cond: 'fog', src: 'user' } }, enumerable: true, configurable: true });

    let runWxCalls = 0;
    const wxChanges = [];
    const setApi = wrapApi({
        runWeather: (...args) => { runWxCalls++; return IDX.api.runWeather(...args); },
    });
    const wrap = makeNode('div');
    wrap.innerHTML = SETUI.weatherSettingsHtml(s, setApi, { hasChat: true })
        + '<button type="button" data-ovclear="weather.units">clr</button>'
        + '<button type="button" data-ui="ovclear">clr-all</button>';
    SETUI.bindSettingsEvents(wrap, setApi, {
        onSync: () => SETUI.syncSettingsContainer(wrap, setApi),
        onWeatherChange: k => wxChanges.push(k),
    });
    const enEl = wrap.querySelector('[data-s="weather.enabled"]');
    enEl.checked = false;
    await enEl.dispatch('change');
    assert.ok(m.weather.days['2026-10-16']);
    assert.equal(m.weather.days['not-a-date'], undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(m.weather.days, 'toString'), false);
    assert.deepEqual(Object.keys(m.weather.areaDays), ['north docks']);
    assert.deepEqual(Object.keys(m.weather.areaDays['north docks']), ['2026-10-16']);
    enEl.checked = true;
    await enEl.dispatch('change');

    // [data-ovclear] and data-ui="ovclear" both invoke runWeather(true) + onWeatherChange
    IDX.api.ovSet(['weather', 'units'], 'F');
    const before1 = runWxCalls;
    await wrap.querySelector('[data-ovclear="weather.units"]').click();
    assert.equal(runWxCalls, before1 + 1);
    assert.equal(wxChanges[wxChanges.length - 1], 'weather.units');

    IDX.api.ovSet(['weather', 'climate'], 'desert');
    const before2 = runWxCalls;
    stCtx.callGenericPopup = async () => true;
    await wrap.querySelector('[data-ui="ovclear"]').click();
    assert.equal(runWxCalls, before2 + 1);
    assert.equal(wxChanges[wxChanges.length - 1], '');

    // 2. Area-only pin (incl. legacy areaDays[primaryLocation]) is NOT shown as a global pin
    delete m.weather.days['2026-10-16'];
    IDX.runWeather(true, { silent: true });
    m.weather.areaDays['old harbor'] = { '2026-10-17': { cond: 'fog', hi: 58, lo: 46, src: 'user' } };
    const host = makeNode('div');
    const ctrl = UIWT.renderWeatherTools(host, IDX.api, {});
    const up16 = host.querySelector('[data-wx-upcoming-list] [data-wx-row="2026-10-16|"]');
    assert.ok(up16);
    assert.equal(up16.querySelector('[data-wx-pinned-badge]'), null, 'area-only pin must not badge upcoming row as global Pinned');
    assert.equal(up16.querySelector('[data-wx-unpin]'), null, 'area-only pin must not render global Unpin');
    assert.ok(up16.querySelector('[data-wx-area-pin-badge]'), 'area-only pin shows area-pin badge');
    const up17 = host.querySelector('[data-wx-upcoming-list] [data-wx-row="2026-10-17|"]');
    assert.ok(up17);
    assert.equal(up17.querySelector('[data-wx-pinned-badge]'), null, 'legacy primary areaDays pin not shown as global pin');
    assert.equal(host.querySelector('[data-wx-pinned-list] [data-wx-row="2026-10-17|"]'), null);
    assert.ok(host.querySelector('[data-wx-pin-count]').textContent.includes('2 pinned'));

    // Also verify model.pinnedEntries with area-only entry not in m.weather
    const peHost = makeNode('div');
    const baseModel = IDX.api.getWeatherModel({});
    const peCtrl = UIWT.renderWeatherTools(peHost, wrapApi({
        getWeatherModel: () => Object.assign({}, baseModel, {
            pinnedDates: [...new Set([...baseModel.pinnedDates, '2026-10-20'])].sort(),
            pinnedEntries: [...baseModel.pinnedEntries, { date: '2026-10-20', area: 'east pier' }],
        }),
    }), {});
    assert.equal(peHost.querySelector('[data-wx-pinned-list] [data-wx-row="2026-10-20|"]'), null);
    assert.ok(findByText(peHost, '[data-wx-pinned-list] [data-wx-row]', 'east pier'));
    peCtrl.destroy();

    // 3. C <-> F conversion keeps cond draft & avoids drift; hi < lo rejected; clamping synced
    IDX.api.setWeatherDay('2026-10-18', { cond: 'sunny', hi: 80, lo: 60, now: 72, units: 'F' });
    ctrl.refresh();
    await host.querySelector('[data-wx-edit="2026-10-18|"]').click();
    assert.equal(host.querySelector('[data-wx-f="hi"]').value, '27');
    host.querySelector('[data-wxc-f="label"]').value = 'Unsaved Cond';
    const unitSel = host.querySelector('[data-wx-f="units"]');
    unitSel.value = 'F';
    await unitSel.dispatch('change');
    assert.equal(host.querySelector('[data-wx-f="hi"]').value, '80', 'exact 80°F restored without drift');
    assert.equal(host.querySelector('[data-wx-f="lo"]').value, '60');
    assert.equal(host.querySelector('[data-wxc-f="label"]').value, 'Unsaved Cond', 'readCondInputs called on units change');

    // hi < lo rejected
    host.querySelector('[data-wx-f="hi"]').value = '40';
    host.querySelector('[data-wx-f="lo"]').value = '60';
    await host.querySelector('[data-wx-act="save"]').click();
    assert.ok(host.querySelector('[data-wx-msg]').textContent.includes('cannot be lower'));
    assert.equal(m.weather.days['2026-10-18'].hi, 80);

    // Clamping syncs st.pin from saved
    host.querySelector('[data-wx-f="hi"]').value = '500';
    host.querySelector('[data-wx-f="lo"]').value = '60';
    await host.querySelector('[data-wx-act="save"]').click();
    assert.equal(m.weather.days['2026-10-18'].hi, 200);
    assert.equal(host.querySelector('[data-wx-f="hi"]').value, '200');
    assert.ok(host.querySelector('[data-wx-msg]').textContent.includes('adjusted'));

    // 4. User-cleared pd.date is NOT silently refilled on refresh
    await host.querySelector('[data-wx-act="clear"]').click();
    const dtEl = host.querySelector('[data-wx-f="date"]');
    dtEl.value = '';
    await dtEl.dispatch('input');
    ctrl.refresh();
    assert.equal(host.querySelector('[data-wx-f="date"]').value, '');

    // 5. Reserved / control-char area rejected; primaryLocation normalized to ''
    host.querySelector('[data-wx-f="date"]').value = '2026-10-21';
    for (const bad of ['toString', 'valueOf', 'constructor\u0000', '\u0000']) {
        host.querySelector('[data-wx-f="area"]').value = bad;
        await host.querySelector('[data-wx-act="save"]').click();
        assert.ok(host.querySelector('[data-wx-msg]').textContent.includes('area name'), `rejected area ${JSON.stringify(bad)}`);
    }
    host.querySelector('[data-wx-f="area"]').value = '  old HARBOR ';
    host.querySelector('[data-wx-f="cond"]').value = 'cloudy';
    host.querySelector('[data-wx-f="note"]').value = 'Aurelia Vance sighting';
    await host.querySelector('[data-wx-act="save"]').click();
    assert.equal(m.weather.days['2026-10-21'].src, 'user', 'primaryLocation normalized to global pin');
    assert.equal(host.querySelector('[data-wx-f="area"]').value, '');
    // Newly saved spoiler is immediately re-masked in st.pin
    assert.equal(host.querySelector('[data-wx-f="note"]').dataset.wxRedacted, '1');
    assert.equal(host.querySelector('[data-wx-f="note"]').value, '');
    assert.ok(!host.innerHTML.includes('Aurelia Vance'));

    // Redacted area/advisory preservation + Clear
    m.weather.areaDays['sunken ferry'] = { '2026-10-22': { cond: 'fog', hi: 55, lo: 45, src: 'user', advisory: 'sunken ferry fog' } };
    m.weather.areaDays['MixedCase'] = { '2026-10-23': { cond: 'windy', hi: 62, lo: 49, src: 'user', note: 'Mixed note' } };
    ctrl.refresh();
    const mcRow = findByText(host, '[data-wx-pinned-list] [data-wx-row]', 'MixedCase');
    await mcRow.querySelector('[data-wx-edit]').click();
    assert.equal(host.querySelector('[data-wx-f="note"]').value, 'Mixed note', 'mixed-case areaDays key found');

    const sfRow = findByText(host, '[data-wx-pinned-list] [data-wx-row]', '2026-10-22');
    await sfRow.querySelector('[data-wx-edit]').click();
    assert.equal(host.querySelector('[data-wx-f="area"]').value, '');
    assert.equal(host.querySelector('[data-wx-f="advisory"]').value, '');
    host.querySelector('[data-wx-f="area"]').value = '   ';
    host.querySelector('[data-wx-f="advisory"]').value = '  ';
    host.querySelector('[data-wx-f="note"]').value = 'Safe note';
    await host.querySelector('[data-wx-act="save"]').click();
    assert.equal(m.weather.areaDays['sunken ferry']['2026-10-22'].advisory, 'sunken ferry fog');
    assert.equal(m.weather.areaDays['sunken ferry']['2026-10-22'].note, 'Safe note');
    await host.querySelector('[data-wx-clr="advisory"]').click();
    await host.querySelector('[data-wx-act="save"]').click();
    assert.equal(m.weather.areaDays['sunken ferry']['2026-10-22'].advisory, undefined);

    // 6. CONDS/GENRE_CONDS collision, blank-ID to.string/toString, HTML-only label, return-value rejection
    for (const [id, label, needle] of [
        ['sunny', 'My Sun', 'built-in'],
        ['acid-rain', 'My Acid', 'built-in'],
        ['', 'toString', 'reserved'],
        ['', 'to.string', 'reserved'],
        ['', '<b></b>', 'HTML tags'],
    ]) {
        host.querySelector('[data-wxc-f="id"]').value = id;
        host.querySelector('[data-wxc-f="label"]').value = label;
        await host.querySelector('[data-wxc-act="save"]').click();
        assert.ok(host.querySelector('[data-wxc-msg]').textContent.includes(needle), `expected "${needle}" for ${id}/${label}`);
    }
    const rejHost = makeNode('div');
    const rejCtrl = UIWT.renderWeatherTools(rejHost, wrapApi({ setWeatherCustomConditions: () => [] }), {});
    rejHost.querySelector('[data-wxc-f="label"]').value = 'Rejected Rain';
    await rejHost.querySelector('[data-wxc-act="save"]').click();
    assert.ok(rejHost.querySelector('[data-wxc-msg]').textContent.includes('rejected'));
    assert.equal(rejHost.querySelector('[data-wxc-f="label"]').value, 'Rejected Rain', 'draft kept on store rejection');
    rejCtrl.destroy();

    // 7. MAX_WEATHER_AREAS (24) cap
    m.weather.areaDays = {};
    for (let i = 0; i < WX.MAX_WEATHER_AREAS; i++) {
        m.weather.areaDays[`area_${i}`] = { '2026-10-16': { cond: 'fog', hi: 60, lo: 50, src: 'user' } };
    }
    ctrl.refresh();
    await host.querySelector('[data-wx-act="clear"]').click();
    host.querySelector('[data-wx-f="date"]').value = '2026-10-16';
    host.querySelector('[data-wx-f="area"]').value = 'area_overflow';
    await host.querySelector('[data-wx-act="save"]').click();
    assert.ok(host.querySelector('[data-wx-msg]').textContent.includes(`Maximum of ${WX.MAX_WEATHER_AREAS}`));
    assert.equal(m.weather.areaDays.area_overflow, undefined);
    ctrl.destroy();
});

test('P6B.2B T5: async races, mem swap, reveal abort, toast redaction, 100-cap, 64-char number, hideFromMe lifecycle, and no-chat fallbacks', async () => {
    resetSt();
    // No-chat fallbacks
    const ncWx = makeNode('div');
    const ncHl = makeNode('div');
    UIWT.renderWeatherTools(ncWx, IDX.api, {}).destroy();
    UIWT.renderHotlinesPanel(ncHl, IDX.api, {}).destroy();
    assert.ok(ncWx.textContent.includes('Open a chat'));
    assert.ok(ncHl.textContent.includes('Open a chat'));

    const m = makeChat();
    m.events = [
        EV.newEvent({ id: 'ev_a', name: 'Alpha' }),
        EV.newEvent({ id: 'ev_b', name: 'Beta' }),
    ];

    // Unified _hostCleanups when mounting Hotlines over Weather on same host
    const shared = makeNode('div');
    UIWT.renderWeatherTools(shared, IDX.api, {});
    assert.equal(shared._listenerEntries('toggle').length, 1);
    const sharedHl = UIWT.renderHotlinesPanel(shared, IDX.api, {});
    assert.equal(shared._listenerEntries('toggle').length, 0, 'mounting hotlines destroys prior weather listeners');
    assert.equal(shared._listenerEntries('click').length, 1);
    sharedHl.destroy();

    // 64-char hotline number cap + reserved/control-char setFlag + duplicate of hideFromMe hotline
    const longNum = '+1-' + '555-'.repeat(15) + '9999'; // > 64 chars
    const dirtyCalls = [];
    const hHost = makeNode('div');
    const hCtrl = UIWT.renderHotlinesPanel(hHost, IDX.api, { setDirty: (k, on) => dirtyCalls.push([k, on]) });
    const numIn = hHost.querySelector('[data-hl-f="number"]');
    numIn.value = longNum;
    await numIn.dispatch('input');
    assert.ok(dirtyCalls.some(([k, on]) => k === 'hotline' && on === true));
    for (const bad of ['toString', 'valueOf', 'constructor\u0000']) {
        hHost.querySelector('[data-hl-f="setFlag"]').value = bad;
        await hHost.querySelector('[data-hl-act="save"]').click();
        assert.ok(hHost.querySelector('[data-hl-msg]').textContent.includes('reserved'));
    }
    hHost.querySelector('[data-hl-f="setFlag"]').value = '';
    hHost.querySelector('[data-hl-f="label"]').value = 'Long Line';
    await hHost.querySelector('[data-hl-act="save"]').click();
    assert.equal(m.hotlines[0].number.length, 64);
    assert.equal(dirtyCalls[dirtyCalls.length - 1][1], false);

    // HIDDEN_EVENT_KEEP resolves to curEvId (not origEventId)
    const evBOpt = findByText(hHost, '[data-hl-f="eventId"] option', 'Beta');
    hHost.querySelector('[data-hl-f="eventId"]').value = evBOpt.value;
    await hHost.querySelector('[data-hl-f="eventId"]').dispatch('change');
    m.events[1].hideFromMe = true;
    hCtrl.refresh();
    await hHost.querySelector('[data-hl-act="save"]').click();
    assert.equal(m.hotlines[0].eventId, 'ev_b', 'HIDDEN_EVENT_KEEP preserved curEvId');

    // Externally deleted selId is NOT silently recreated
    m.hotlines.length = 0;
    await hHost.querySelector('[data-hl-act="save"]').click();
    assert.equal(m.hotlines.length, 0);
    assert.ok(hHost.querySelector('[data-hl-msg]').textContent.includes('removed elsewhere'));
    assert.equal(hHost.querySelector('[data-hl-f="label"]').value, 'Long Line', 'draft preserved for user');

    // Duplicate of hideFromMe hotline shows generic message without leaking label/id
    IDX.api.saveHotline({ id: 'hl_priv', number: '555-6666', label: 'TopSecretName', hideFromMe: true });
    hHost.querySelector('[data-hl-f="number"]').value = '555-6666';
    await hHost.querySelector('[data-hl-act="save"]').click();
    const dupTxt = hHost.querySelector('[data-hl-msg]').textContent;
    assert.equal(dupTxt, 'Could not save hotline (invalid or duplicate number).');
    assert.ok(!dupTxt.includes('TopSecretName'));
    hCtrl.destroy();

    // Locked row badges (only Hidden/Off), truthy hideFromMe: 1, memoized token, aria-pressed, title,
    // hideFromMe uncheck clearing st.revealed, rotating responses note, and err.message toast redaction
    let store = [{
        id: 'hl_v1', number: '555-7001', normNumber: '5557001', label: 'BrokerAlpha',
        response: 'r1', responses: ['rot1', 'rot2'], secret: true, unlisted: true,
        enabled: false, dialedCount: 5, hideFromMe: 1,
    }];
    let failMode = false;
    let saveCalls = 0;
    let delCalls = 0;
    let delGate = null;
    const api = wrapApi({
        getHotlines: () => store.map(x => Object.assign({}, x)),
        saveHotline: async data => {
            saveCalls++;
            if (failMode) throw new Error('LEAK_BrokerAlpha_5557001');
            const i = store.findIndex(x => x.id === data.id);
            const rec = Object.assign({}, i >= 0 ? store[i] : {}, data);
            if (i >= 0) store[i] = rec; else store.push(rec);
            return Object.assign({}, rec);
        },
        deleteHotline: async id => {
            delCalls++;
            if (delGate) await delGate.promise;
            if (failMode) throw new Error('LEAK_BrokerAlpha_5557001');
            store = store.filter(x => x.id !== id);
            return true;
        },
    });
    const host = makeNode('div');
    const ctrl = UIWT.renderHotlinesPanel(host, api, {});
    const row = host.querySelector('[data-hl-locked="1"]');
    assert.ok(row, 'truthy hideFromMe: 1 locks row');
    const badgeTxt = row.querySelector('.phx-hl-badges').textContent;
    assert.ok(badgeTxt.includes('Hidden') && badgeTxt.includes('Off'));
    assert.ok(!badgeTxt.includes('Secret') && !badgeTxt.includes('Unlisted') && !badgeTxt.includes('dialed'));
    assert.equal(row.querySelector('[data-hl-sel]').getAttribute('aria-pressed'), 'false');
    assert.equal(row.querySelector('[data-hl-del]').getAttribute('title'), 'Delete hidden hotline');
    const rowTok = row.dataset.hlRow;
    await row.querySelector('[data-hl-sel]').click();
    assert.equal(host.querySelector('[data-hl-locked="1"] [data-hl-sel]').getAttribute('aria-pressed'), 'true');
    assert.equal(host.querySelector('[data-hl-locked-card] [data-hl-del]').dataset.hlDel, rowTok, 'memoized token shared by row and card');

    // err.message toast redaction on toggle, delete, and save of hideFromMe hotline
    failMode = true;
    toasts.length = 0;
    await host.querySelector('[data-hl-locked-card] [data-hl-toggle]').click();
    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-hl-locked-card] [data-hl-del]').click();
    await host.querySelector('[data-hl-locked-card] [data-hl-reveal]').click();
    assert.ok(host.innerHTML.includes('override the single scripted response'));
    await host.querySelector('[data-hl-act="save"]').click();
    for (const ts of toasts) {
        assert.ok(!String(ts.msg).includes('LEAK_BrokerAlpha'), `toast leaked secret error: ${ts.msg}`);
    }
    failMode = false;

    // Uncheck hideFromMe -> clears st.revealed -> re-enabling externally starts locked again
    host.querySelector('[data-hl-f="hideFromMe"]').checked = false;
    await host.querySelector('[data-hl-f="hideFromMe"]').dispatch('change');
    await host.querySelector('[data-hl-act="save"]').click();
    assert.equal(store[0].hideFromMe, false);
    store[0].hideFromMe = true;
    ctrl.refresh();
    assert.ok(host.querySelector('[data-hl-locked-card]'), 're-enabled hideFromMe must be locked again');

    // Twin-button + mid-await refresh() during confirmDialog AND deleteHotline
    const cGate = deferred();
    delGate = deferred();
    delCalls = 0;
    saveCalls = 0;
    stCtx.callGenericPopup = () => cGate.promise;
    const delP = host.querySelector('[data-hl-locked-card] [data-hl-del]').click();
    await flush();
    assert.equal(host.querySelector('[data-hl-locked="1"] [data-hl-del]').disabled, true, 'twin delete disabled');
    assert.equal(host.querySelector('[data-hl-locked="1"] [data-hl-toggle]').disabled, true, 'twin toggle disabled');
    ctrl.refresh();
    assert.equal(host.querySelector('[data-hl-locked-card] [data-hl-del]').disabled, true, 'stays disabled after mid-await refresh');
    await host.querySelector('[data-hl-locked="1"] [data-hl-del]').click();
    await host.querySelector('[data-hl-locked="1"] [data-hl-toggle]').click();
    cGate.resolve(true);
    await flush();
    // Still disabled while deleteHotline is pending!
    assert.equal(host.querySelector('[data-hl-locked-card] [data-hl-del]').disabled, true, 'stays disabled during deleteHotline');
    await host.querySelector('[data-hl-locked-card] [data-hl-del]').click();
    delGate.resolve();
    await delP;
    assert.equal(delCalls, 1, 'no double delete');
    assert.equal(saveCalls, 0, 'no concurrent toggle');
    ctrl.destroy();

    // Reveal abort on mem swap WITHOUT chatEpoch bump
    store = [{ id: 'hl_v2', number: '555-7002', normNumber: '5557002', label: 'SwapSecret', hideFromMe: true, enabled: true }];
    const rHost = makeNode('div');
    const rCtrl = UIWT.renderHotlinesPanel(rHost, api, {});
    const rGate = deferred();
    stCtx.callGenericPopup = () => rGate.promise;
    const revP = rHost.querySelector('[data-hl-reveal]').click();
    IDX.state.memory.mem = MEM.emptyMemory('chat-swap'); // no chatEpoch bump!
    rGate.resolve(true);
    await revP;
    assert.ok(!rHost.innerHTML.includes('SwapSecret'), 'mem swap without chatEpoch bump aborts reveal');
    rCtrl.destroy();

    // 100-hotline cap: header New and editor "＋ New instead" both disabled; editing still enabled
    const capStore = Array.from({ length: 100 }, (_, i) => ({
        id: `hl_c${i}`, number: `555-${String(1000 + i)}`, normNumber: `555${1000 + i}`, label: `Line ${i}`, enabled: true,
    }));
    const capHost = makeNode('div');
    const capCtrl = UIWT.renderHotlinesPanel(capHost, wrapApi({ getHotlines: () => capStore }), {});
    assert.equal(capHost.querySelector('.phx-dash-top [data-hl-act="new"]').disabled, true);
    assert.equal(capHost.querySelector('[data-hl-form] [data-hl-act="save"]').disabled, true);
    assert.equal(capHost.querySelector('[data-hl-form] [data-hl-act="new"]').disabled, false, 'Clear remains enabled');
    await capHost.querySelectorAll('[data-hl-sel]')[0].click();
    assert.equal(capHost.querySelector('[data-hl-form] [data-hl-act="save"]').disabled, false, 'editing at cap allowed');
    assert.equal(capHost.querySelector('[data-hl-form] [data-hl-act="new"]').disabled, true, 'New instead disabled at cap');
    capCtrl.destroy();

    // Weather condBusy blocks concurrent cDelBtn/cActBtn
    IDX.state.memory.mem = m;
    IDX.api.setWeatherCustomConditions([{ id: 'c_a', label: 'Cond A', icon: '🌀' }]);
    const wGate = deferred();
    let wCalls = 0;
    const wbHost = makeNode('div');
    const wbCtrl = UIWT.renderWeatherTools(wbHost, wrapApi({
        setWeatherCustomConditions: async list => { wCalls++; await wGate.promise; return list; },
    }), {});
    const wp = wbHost.querySelector('[data-wxc-del]').click();
    wbCtrl.refresh();
    assert.equal(wbHost.querySelector('[data-wxc-act="save"]').disabled, true);
    await wbHost.querySelector('[data-wxc-del]').click();
    wGate.resolve();
    await wp;
    assert.equal(wCalls, 1);
    wbCtrl.destroy();
});

test('P6B.2B T6: trigger parity (null/legacy, 64-char number, hotlineId, photo op, job_done_1, condCatalog, hidden target & hotline masking)', async () => {
    resetSt();
    const m = makeChat();
    IDX.api.setWeatherCustomConditions([{ id: 'ember_fall', label: 'Ember Fall', icon: '🔥' }]);
    m.hotlines = [{ id: 'hl_secret_9', number: '555-9090', normNumber: '5559090', label: 'Ghost Line', hideFromMe: true, enabled: true }];
    const tOpts = UITRIG.triggerOptions(IDX.api);

    // 1. ui-triggers: null/legacy triggers preserve index, job_done_1 has no duplicate status, legacy dial t.to shown
    const h = {
        triggers: [
            null,
            { type: 'phone', what: 'job', who: 'alice', target: 'job_done_1', status: 'done' },
            { type: 'phone', what: 'dial', who: 'alice', to: '555-0001', number: '555-9090', hotlineId: 'hl_secret_9', target: 'ghost' },
            { type: 'phone', what: 'photo', who: 'alice', op: 'snap' },
            { type: 'weather', conds: ['ember_fall'] },
        ],
    };
    const tHost = makeNode('div');
    const redraw = () => { tHost.innerHTML = UITRIG.triggersBlock('ev:t6', h, tOpts); };
    UITRIG.bindTriggers(tHost, () => ({ holder: h, save() {}, redraw }));
    redraw();
    assertCleanTree(tHost, 't6:trig');
    const rows = tHost.querySelectorAll('.phx-trow');
    assert.equal(rows.length, 4);
    assert.equal(rows[0].querySelector('[data-tgdel]').dataset.tgdel, '1', 'original index preserved past null');
    const jobSum = rows[0].querySelector('.phx-tsum').textContent;
    assert.equal((jobSum.match(/status:\s*done/g) || []).length, 1, `expected single status: done in "${jobSum}"`);
    assert.ok(!jobSum.includes('· Done'), 'no duplicate status suffix');
    // Hidden hotline number/id and hidden mystery target masked
    assert.ok(!tHost.innerHTML.includes('555-9090'));
    assert.ok(!tHost.innerHTML.includes('hl_secret_9'));
    assert.equal(rows[1].querySelector('[data-tgf="target"]').value, '');
    assert.equal(rows[1].querySelector('[data-tgf="target"]').dataset.tgRedacted, '1');
    assert.equal(rows[1].querySelector('[data-tgf="to"]').value, '555-0001', 'legacy dial t.to visible');
    assert.ok(rows[1].querySelector('[data-tgf="number"]').getAttribute('maxlength') === '64');
    // Blank change on redacted field preserves original
    rows[1].querySelector('[data-tgf="hotlineId"]').value = '   ';
    await rows[1].querySelector('[data-tgf="hotlineId"]').dispatch('change');
    assert.equal(h.triggers[2].hotlineId, 'hl_secret_9');
    // condCatalog includes genre + custom
    assert.ok(tHost.innerHTML.includes('Ember Fall') && tHost.innerHTML.includes('Acid rain'));
    // photo op validation & clearing on what change
    const opSel = tHost.querySelector('[data-tgf="op"]');
    opSel.value = 'bogus';
    await opSel.dispatch('change');
    assert.equal(h.triggers[3].op, 'snap');
    assert.equal(opSel.value, 'snap');
    opSel.value = 'upload';
    await opSel.dispatch('change');
    assert.equal(h.triggers[3].op, 'upload');
    const pWhat = tHost.querySelectorAll('.phx-trow')[2].querySelector('[data-tgf="what"]');
    pWhat.value = 'text';
    await pWhat.dispatch('change');
    assert.equal(h.triggers[3].op, undefined);
    // data-tgf allowlist + toString/valueOf rejection + 64-char slice
    const badAttr = makeNode('input', { 'data-tgi': '1', 'data-tgf': 'evilProp' });
    tHost.querySelector('[data-tgk]').appendChild(badAttr);
    badAttr.value = 'x';
    await badAttr.dispatch('change');
    assert.equal(h.triggers[1].evilProp, undefined);
    const jTgt = tHost.querySelectorAll('.phx-trow')[0].querySelector('[data-tgf="target"]');
    jTgt.value = 'toString';
    await jTgt.dispatch('change');
    assert.equal(h.triggers[1].target, 'job_done_1');
    assert.equal(jTgt.value, 'job_done_1');
    const jNum = tHost.querySelectorAll('.phx-trow')[1].querySelector('[data-tgf="number"]');
    jNum.value = '5'.repeat(80);
    await jNum.dispatch('change');
    assert.equal(h.triggers[2].number.length, 64);

    // 2. ui-images-meta: null trigger, redacted number/hotlineId/target, L3 attrs, invalid status/op/BAD_KEYS restore, condCatalog
    const photo = {
        key: 'char__alice__t6__22222222.png', id: 'img_22222222', assetId: 'img_22222222',
        url: 'user/images/phonesim/char__alice__t6__22222222.png', owner: 'alice', bucket: 'char',
        triggers: [
            null,
            { id: 't1', type: 'phone', what: 'dial', who: 'alice', number: '555-9090', hotlineId: 'hl_secret_9', target: 'ghost' },
            { id: 't2', type: 'phone', what: 'job', who: 'alice', status: 'done', target: 'job_1' },
            { id: 't3', type: 'phone', what: 'photo', who: 'alice', op: 'view' },
            { id: 't4', type: 'weatherChange', from: '', to: 'ember_fall' },
        ],
    };
    IDX.state.media.items = [photo];
    IDX.state.media.byKey.set(photo.key, photo);
    const metaUi = {};
    const mApi = wrapApi({
        getAssetMeta: () => Object.assign({}, photo, { triggers: photo.triggers.slice() }),
        setAssetMeta: async (_r, patch) => { Object.assign(photo, patch); return { ok: true, item: photo }; },
        saveAssetMeta: async (_r, patch) => { Object.assign(photo, patch); return { ok: true, item: photo }; },
        updateAssetMeta: async (_r, patch) => { Object.assign(photo, patch); return { ok: true, item: photo }; },
    });
    const mHost = makeNode('div');
    const drawM = () => { mHost.innerHTML = UIMETA.photoMetaEditorHtml(photo, mApi, metaUi); };
    drawM();
    assertCleanTree(mHost, 't6:meta');
    assert.equal(mHost.querySelector('[data-ptg-row="0"]'), null, 'null trigger skipped');
    assert.ok(mHost.querySelector('[data-ptg-row="1"]'), 'index 1 kept past null');
    assert.ok(!mHost.innerHTML.includes('555-9090') && !mHost.innerHTML.includes('hl_secret_9'));
    assert.ok(mHost.innerHTML.includes('Ember Fall'));
    const mNum = mHost.querySelector('[data-ptg-row="1"] [data-ptg-f="number"]');
    assert.equal(mNum.getAttribute('maxlength'), '64');
    assert.equal(mNum.getAttribute('autocomplete'), 'off');
    assert.equal(mNum.getAttribute('data-no-assist'), '1');
    assert.equal(mNum.getAttribute('aria-label'), 'Phone number');
    assert.equal(mNum.dataset.pmRedacted, '1');
    const mTgtRed = mHost.querySelector('[data-ptg-row="1"] [data-ptg-f="target"]');
    assert.equal(mTgtRed.dataset.pmRedacted, '1');
    mTgtRed.value = 'valueOf';
    await UIMETA.handlePhotoMetaChange({ target: mTgtRed }, mApi, metaUi, { alive: () => true, after: drawM });
    assert.equal(photo.triggers[1].target, 'ghost');
    assert.equal(mTgtRed.value, UIMETA.REDACTED, 'rejected redacted target does not leak raw value');
    const mSt = mHost.querySelector('[data-ptg-row="2"] [data-ptg-f="status"]');
    assert.equal(mSt.getAttribute('aria-label'), 'Job status');
    mSt.value = 'invalid';
    await UIMETA.handlePhotoMetaChange({ target: mSt }, mApi, metaUi, { alive: () => true, after: drawM });
    assert.equal(photo.triggers[2].status, 'done');
    assert.equal(mSt.value, 'done');
    const mOp = mHost.querySelector('[data-ptg-row="3"] [data-ptg-f="op"]');
    mOp.value = 'invalid';
    await UIMETA.handlePhotoMetaChange({ target: mOp }, mApi, metaUi, { alive: () => true, after: drawM });
    assert.equal(photo.triggers[3].op, 'view');
    assert.equal(mOp.value, 'view');

    // 3. ui-propose-fields: trim/cap/BAD_KEYS/clear, invalid status/op, hidden target & hotline masking, autocomplete="off"
    const fCtx = UIPF.createFieldContext(IDX.api, { prefix: 'phx-t6', dkeyPrefix: 't6' });
    const draft = UIPF.cloneDraftItem({
        id: 'it_t6', type: 'rule', label: 'Rule',
        proposed: {
            name: 'R',
            triggers: [
                { id: 'p1', type: 'phone', what: 'dial', who: 'alice', number: '555-0100', hotlineId: 'hl_ok', target: 't_ok' },
                { id: 'p2', type: 'phone', what: 'dial', who: 'alice', number: '555-9090', hotlineId: 'hl_secret_9', target: 'ghost' },
                { id: 'p3', type: 'phone', what: 'job', who: 'alice', status: 'saved' },
                { id: 'p4', type: 'phone', what: 'photo', who: 'alice', op: 'snap' },
                { id: 'p5', type: 'weather', conds: ['ember_fall'] },
            ],
        },
    });
    const pfHost = makeNode('div');
    const drawPf = () => { UIPF.resetFieldContextTokens(fCtx); pfHost.innerHTML = UIPF.renderProposalField(draft, 0, fCtx); };
    drawPf();
    assertCleanTree(pfHost, 't6:pf');
    assert.ok(!pfHost.innerHTML.includes('555-9090') && !pfHost.innerHTML.includes('hl_secret_9'));
    assert.ok(pfHost.innerHTML.includes('Ember Fall'));
    const pfRows = pfHost.querySelectorAll('.phx-trow');
    const pfNum = pfRows[0].querySelector('[aria-label="Phone number"]');
    assert.equal(pfNum.getAttribute('maxlength'), '64');
    assert.equal(pfNum.getAttribute('autocomplete'), 'off');
    pfNum.value = '  ' + '7'.repeat(80) + '  ';
    UIPF.applyFieldChange(draft, pfNum, fCtx, { commit: true });
    assert.equal(draft.proposed.triggers[0].number, '7'.repeat(64));
    pfNum.value = '   ';
    UIPF.applyFieldChange(draft, pfNum, fCtx, { commit: true });
    assert.equal(Object.prototype.hasOwnProperty.call(draft.proposed.triggers[0], 'number'), false, 'cleared number deleted');
    const pfTgt = pfRows[0].querySelector('[aria-label="Target ID"]');
    for (const bad of ['__proto__', 'toString', 'valueOf', 'constructor\u0000']) {
        pfTgt.value = bad;
        const r = UIPF.applyFieldChange(draft, pfTgt, fCtx, { commit: true });
        assert.equal(r.changed, false);
        assert.equal(draft.proposed.triggers[0].target, 't_ok');
        assert.equal(pfTgt.value, 't_ok');
    }
    pfTgt.value = '  ' + 'a'.repeat(150) + '  ';
    UIPF.applyFieldChange(draft, pfTgt, fCtx, { commit: true });
    assert.equal(draft.proposed.triggers[0].target.length, 120);
    pfTgt.value = '';
    UIPF.applyFieldChange(draft, pfTgt, fCtx, { commit: true });
    assert.equal(Object.prototype.hasOwnProperty.call(draft.proposed.triggers[0], 'target'), false, 'cleared target deleted');
    // Hidden target & hotline on row 1
    assert.equal(pfRows[1].querySelector('[aria-label="Target ID"]').dataset.pfRedacted, '1');
    assert.equal(pfRows[1].querySelector('[aria-label="Target ID"]').value, '');
    assert.equal(pfRows[1].querySelector('[aria-label="Hotline ID"]').dataset.pfRedacted, '1');
    assert.ok(!pfRows[1].querySelector('.phx-tsum').textContent.includes('ghost'));
    // Invalid status & op rejected and restored; clearing deletes key
    const pfSt = pfRows[2].querySelector('[aria-label="Job status"]');
    pfSt.value = 'bogus';
    assert.equal(UIPF.applyFieldChange(draft, pfSt, fCtx, { commit: true }).changed, false);
    assert.equal(draft.proposed.triggers[2].status, 'saved');
    assert.equal(UIPF.untokValue(fCtx, pfSt.value), 'saved');
    pfSt.value = '';
    UIPF.applyFieldChange(draft, pfSt, fCtx, { commit: true });
    assert.equal(Object.prototype.hasOwnProperty.call(draft.proposed.triggers[2], 'status'), false);
    const pfOp = pfRows[3].querySelector('[aria-label="Photo action"]');
    pfOp.value = 'bogus';
    assert.equal(UIPF.applyFieldChange(draft, pfOp, fCtx, { commit: true }).changed, false);
    assert.equal(draft.proposed.triggers[3].op, 'snap');
    assert.equal(UIPF.untokValue(fCtx, pfOp.value), 'snap');
    pfOp.value = '';
    UIPF.applyFieldChange(draft, pfOp, fCtx, { commit: true });
    assert.equal(Object.prototype.hasOwnProperty.call(draft.proposed.triggers[3], 'op'), false);
});

test('P6B.2B T7: ui-apps passphrase/gateLabel/seconds/difficulty/KIT_LEVERS/Fill content, and focus stability after deleting tokenized row', async () => {
    resetSt();
    const m = makeChat();
    m.appProfiles = {
        'x-club': {
            id: 'x-club', label: 'Guild Board', icon: '🛡️', color: '#3b82f6', source: 'custom', kit: 'forum',
            levers: { preset: 'GUILD', allowAnon: true, gateLabel: 'Aurelia Vance only', passphrase: 'open sesame', passHash: 'deadbeef', extraUnknown: 'nope' },
            data: KITS_MOD.kitDefaults('forum'),
        },
        'x-arcade': {
            id: 'x-arcade', label: 'Arcade', icon: '🎮', color: '#8b5cf6', source: 'custom', kit: 'game',
            levers: { variant: 'CIPHER', difficulty: 'HARD', seconds: 20 },
            data: KITS_MOD.kitDefaults('game'),
        },
        'x-nofill': {
            id: 'x-nofill', label: 'Locked Kit', icon: '🛍️', color: '#10b981', source: 'custom', kit: 'shop',
            levers: {}, data: KITS_MOD.kitDefaults('shop'),
        },
    };

    const host = makeNode('div');
    const ui = { appSel: 'x-club', idSuffix: '_t7', openMap: new Map() };
    let allowNoFill = false;
    let fillCalls = 0;
    const appApi = wrapApi({
        appProfiles: () => IDX.api.appProfiles().map(p => (p.id === 'x-nofill' ? Object.assign({}, p, { canFill: allowNoFill }) : p)),
        fillApp: async () => { fillCalls++; },
    });
    UIAPPS.renderAppsTab(host, appApi, ui);
    assertCleanTree(host, 't7:forum');

    // No plaintext passphrase in DOM; unknown lever omitted; gateLabel spoiler-redacted
    assert.ok(!host.innerHTML.includes('open sesame'), 'plaintext passphrase must not appear in innerHTML');
    assert.ok(!host.innerHTML.includes('Aurelia Vance'), 'spoiler gateLabel must be redacted');
    assert.equal(host.querySelector('[data-alv="extraUnknown"]'), null);
    let passEl = host.querySelector('[data-alv="passphrase"]');
    assert.equal(passEl.value, '');
    assert.equal(passEl.placeholder, 'Set — enter new to replace');
    assert.ok(host.querySelector('[data-alv-clear="passphrase"]'));

    // Whitespace-only while set keeps existing and clears input
    passEl.value = '   ';
    await passEl.dispatch('change');
    assert.equal(m.appProfiles['x-club'].levers.passphrase, 'open sesame');
    assert.equal(passEl.value, '');

    // Trimmed + 120-char cap + drops stale passHash + no plaintext in DOM
    passEl.value = '  ' + 's'.repeat(130) + '  ';
    await passEl.dispatch('change');
    assert.equal(m.appProfiles['x-club'].levers.passphrase, 's'.repeat(120));
    assert.equal(m.appProfiles['x-club'].levers.passHash, undefined);
    assert.ok(!host.innerHTML.includes('s'.repeat(20)));

    // Explicit Clear removes passphrase; whitespace-only while unset stays ''
    await host.querySelector('[data-alv-clear="passphrase"]').click();
    assert.equal(m.appProfiles['x-club'].levers.passphrase, '');
    passEl = host.querySelector('[data-alv="passphrase"]');
    assert.equal(passEl.placeholder, 'Blank = open board');
    assert.equal(host.querySelector('[data-alv-clear="passphrase"]'), null);
    passEl.value = '   ';
    await passEl.dispatch('change');
    assert.equal(m.appProfiles['x-club'].levers.passphrase, '');

    // Redacted gateLabel preserves on blank and clears via Clear button
    const glEl = host.querySelector('[data-alv="gateLabel"]');
    assert.equal(glEl.dataset.alvRedacted, '1');
    glEl.value = '  ';
    await glEl.dispatch('change');
    assert.equal(m.appProfiles['x-club'].levers.gateLabel, 'Aurelia Vance only');
    await host.querySelector('[data-alv-clear="gateLabel"]').click();
    assert.equal(m.appProfiles['x-club'].levers.gateLabel, '');

    // Prototype/unknown data-alv rejected
    for (const bad of ['toString', 'valueOf', 'notALever']) {
        const fake = makeNode('input', { 'data-alv': bad });
        host.appendChild(fake);
        fake.value = 'x';
        await fake.dispatch('change');
        assert.equal(Object.prototype.hasOwnProperty.call(m.appProfiles['x-club'].levers, bad), false);
    }

    // Uppercase stored preset restores cleanly to lowercase on invalid input
    const pSel = host.querySelector('[data-alv="preset"]');
    pSel.value = 'nope';
    await pSel.dispatch('change');
    assert.equal(pSel.value, 'guild');

    // Game: seconds clamping (0, -5, 999, 12.6) + difficulty restore (uppercase & invalid)
    await host.querySelector('[data-asel="x-arcade"]').click();
    const secEl = host.querySelector('[data-alv="seconds"]');
    for (const [inp, exp] of [['0', 5], ['-5', 5], ['999', 60], ['12.6', 13]]) {
        secEl.value = inp;
        await secEl.dispatch('change');
        assert.equal(m.appProfiles['x-arcade'].levers.seconds, exp);
        assert.equal(secEl.value, String(exp));
    }
    const diffEl = host.querySelector('[data-alv="difficulty"]');
    diffEl.value = 'nightmare';
    await diffEl.dispatch('change');
    assert.equal(diffEl.value, 'hard');
    m.appProfiles['x-arcade'].levers.difficulty = 'BROKEN';
    diffEl.value = 'nightmare';
    await diffEl.dispatch('change');
    assert.equal(diffEl.value, 'normal');

    // Kit with canFill: false hides Fill content; re-checked after confirmWithBtn
    await host.querySelector('[data-asel="x-nofill"]').click();
    assert.equal(host.querySelector('[data-aa="fill"]'), null, 'kit with canFill:false hides Fill content');
    allowNoFill = true;
    UIAPPS.renderAppsTab(host, appApi, { appSel: 'x-nofill', idSuffix: '_t7b', openMap: new Map() });
    const dataTa = host.querySelector('[data-adata]');
    assert.ok(dataTa, 'kit app renders data-adata');
    dataTa.value = '{"items":[]}';
    await dataTa.dispatch('input');
    stCtx.callGenericPopup = async () => { allowNoFill = false; return true; };
    await host.querySelector('[data-aa="fill"]').click();
    assert.equal(fillCalls, 0, 'fillApp skipped when canFill flips false during confirm');

    // Focus stability after deleting a tokenized hotline row (must NOT shift to row 2's Delete!)
    IDX.api.saveHotline({ id: 'hl_f1', number: '555-3001', label: 'First', hideFromMe: true });
    IDX.api.saveHotline({ id: 'hl_f2', number: '555-3002', label: 'Second', hideFromMe: true });
    const fHost = makeNode('div');
    const fCtrl = UIWT.renderHotlinesPanel(fHost, IDX.api, {});
    const delsBefore = fHost.querySelectorAll('[data-hl-del]');
    const tok1 = delsBefore[0].dataset.hlDel;
    const tok2 = delsBefore[1].dataset.hlDel;
    assert.notEqual(tok1, tok2);
    delsBefore[0].focus();
    stCtx.callGenericPopup = async () => true;
    await delsBefore[0].click();
    const remDel = fHost.querySelector('[data-hl-del]');
    assert.equal(remDel.dataset.hlDel, tok2, 'surviving row keeps its original token');
    assert.notEqual(docObj.activeElement, remDel, 'focus must not shift onto surviving row Delete button');
    fCtrl.destroy();
});

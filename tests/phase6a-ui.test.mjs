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
const AIG = await import('../src/ai-generators.js');
const PT = await import('../src/phone-theme.js');
const PSH = await import('../src/phone-shell.js');
const MEDIA = await import('../src/media.js');
const AM = await import('../src/asset-manifest.js');
const UIH = await import('../src/ui-helpers.js');
const STUDIO = await import('../src/ui-studio.js');
const SETUI = await import('../src/ui-settings.js');
const UI = await import('../src/ui.js');
const UITH = await import('../src/ui-theme.js');
const UIAPPS = await import('../src/ui-apps.js');
const UIIMG = await import('../src/ui-images.js');
const UIASSIST = await import('../src/ui-assist.js');
const UISETUP = await import('../src/ui-setup.js');
const UIPROP = await import('../src/ui-propose.js');
const UIPF = await import('../src/ui-propose-fields.js');
const IDX = await import('../index.js');

const defaultThemeProvider = AIP.getThemeProposeProvider();
const origCreateElement = docObj.createElement;
const origGetById = docObj.getElementById;
const origCreateObjectURL = URL.createObjectURL;
const origRevokeObjectURL = URL.revokeObjectURL;

const STATIC_LEGACY_TOASTS = new Set(['Restored the default.', 'This chat uses the all-chats settings again.']);

test.afterEach(() => {
    docObj.createElement = origCreateElement;
    docObj.getElementById = origGetById;
    docObj.activeElement = null;
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
    AIP.registerThemeProposeProvider(defaultThemeProvider);
    AIP.registerOptInAppsProvider(null);
    AIG.registerStorySetupOpener(null);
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
const sleep = ms => new Promise(r => setTimeout(r, ms));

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
            if (['TEXTAREA', 'OPTION', 'H3', 'H4', 'SUMMARY', 'SMALL', 'SPAN', 'BUTTON', 'B', 'CODE', 'LABEL', 'LI', 'P', 'DIV'].includes(top.tagName)) {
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

function matchSelector(el, sel) {
    return String(sel || '').split(',').some(part => {
        const chain = part.trim().split(/\s+/).filter(Boolean);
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
    const all = node.querySelectorAll('*');
    for (const el of all) {
        for (const a of el._attrNames()) {
            assert.ok(!/^on[a-z]+$/i.test(a), `${name}: inline handler attr "${a}" on <${el.tagName}>`);
        }
    }
    assert.equal(node.querySelectorAll('label button').length, 0, `${name}: <button> inside <label>`);
    assert.equal(node.querySelectorAll('label [data-tip-wrap]').length, 0, `${name}: tip() inside <label>`);
    assert.equal(node.querySelectorAll('label [data-sreset]').length, 0, `${name}: resetBtn() inside <label>`);
    assert.equal(node.querySelectorAll('label [data-th-reset]').length, 0, `${name}: data-th-reset inside <label>`);
    assert.equal(node.querySelectorAll('label [data-pl-treset]').length, 0, `${name}: data-pl-treset inside <label>`);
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
    stCtx._chatId = 'chat-p6a2';
    stCtx.generateRaw = async () => { throw new Error('Unexpected AI call!'); };
    stCtx.callGenericPopup = async () => true;
    setFetch(async () => ({ ok: false, status: 404, text: async () => '', json: async () => ({}), blob: async () => new Blob() }));
    prompts.clear();
    toasts.length = 0;
    IDX.state.chatEpoch++;
    IDX.state.settingsScope = 'global';
    IDX.state.sceneCache = null;
    IDX.state.scriptCache.clear();
    IDX.state.undo = [];
    IDX.state.appBridge = AB.createBridgeRuntime();
    IDX.state.memory.file = 'phonesim-chat-p6a2.json';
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
    s.phoneTheme = null;
    s.phoneLook = Object.assign({}, PT.DEFAULT_PHONE_LOOK);
    return s;
}

function makeChat() {
    const m = MEM.emptyMemory('chat-p6a2');
    m.clock = { day: 3, date: '2026-10-14', time: '09:41' };
    m.turn = 5;
    m.cast.alice = {
        id: 'alice', name: 'Alice', handle: 'ali', hasPhone: true, kind: 'character',
        rel: { bob: 'friend' },
        secret: { names: ['Aurelia Vance'], knownBy: ['bob'], revealed: false },
    };
    m.cast.bob = { id: 'bob', name: 'Bob', handle: 'bobby', hasPhone: true, kind: 'character', rel: { alice: 'friend' } };
    m.cast.ghost = {
        id: 'ghost', name: 'Nightcaller', handle: 'unk9', hasPhone: false, kind: 'mystery',
        mystery: {
            hideFromMe: true, revealed: false, linkedTo: 'bob',
            truth: 'obsidian_harbor_syndicate_boss',
            motive: 'revenge_for_sunken_ferry',
        },
    };
    m.blocked = ['deleted_char_xyz'];
    IDX.state.memory.mem = m;
    IDX.rebuildEngine();
    return m;
}

function wrapApi(overrides = {}) {
    return Object.assign(Object.create(IDX.api), overrides);
}

function deferred() {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

function makeFile(content, { name = 'pack.json', size = null } = {}) {
    const bytes = content instanceof Uint8Array ? content : new TextEncoder().encode(String(content));
    return {
        name,
        size: size !== null ? size : bytes.byteLength,
        async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); },
        async text() { return new TextDecoder('utf-8').decode(bytes); },
    };
}

function readRepo(rel) {
    return readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
}

/* ------------------------------------------------------------------ Tests */

test('P6A.2: manifest semver >= 4.47.0, ui.js exports, and static UI invariants', () => {
    const manifest = JSON.parse(readRepo('manifest.json'));
    const [maj, min, pat] = String(manifest.version).split('.').map(Number);
    assert.ok(
        maj > 4 || (maj === 4 && (min > 47 || (min === 47 && pat >= 0))),
        `expected manifest.version >= 4.47.0, got ${manifest.version}`,
    );
    assert.equal(typeof UI.formatLockedLine, 'function');
    assert.equal(typeof UI.mergeLockedLines, 'function');

    const uiFiles = readdirSync(new URL('../src/', import.meta.url)).filter(f => /^ui.*\.js$/.test(f));
    assert.ok(uiFiles.includes('ui-theme.js'));
    for (const f of uiFiles) {
        const src = readRepo(`src/${f}`);
        assert.ok(!src.includes('onClosingCheck'), `${f}: must use onClosing, not onClosingCheck`);
        assert.ok(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(src), `${f}: inline on*= attribute found`);
        if (f !== 'ui.js') {
            assert.ok(!/\bdata-reset\s*=/.test(src), `${f}: must not use data-reset`);
            assert.ok(!/<[a-z][^>]*\sdata-reset(?:\s|>|=|\/)/i.test(src), `${f}: must not use valueless data-reset`);
        }
    }
    const thSrc = readRepo('src/ui-theme.js');
    assert.ok(!/\btoastr\./.test(thSrc), 'ui-theme.js should route all toasts through safeToast');
    assert.ok(thSrc.includes('sandbox=""'), 'ui-theme.js must use strictly empty sandbox=""');
    assert.ok(!/sandbox\s*=\s*"[^"]+"/.test(thSrc), 'ui-theme.js must not grant sandbox tokens');
    assert.ok(!/sandbox\s*=\s*'[^']+'/.test(thSrc), 'ui-theme.js must not grant single-quoted sandbox tokens');
    assert.ok(!/setAttribute\(\s*['"]sandbox['"]\s*,\s*['"][^'"]+['"]/.test(thSrc), 'ui-theme.js must not call setAttribute sandbox with tokens');
});

test('P6A.2: style.css invariants, pop-out chrome hooks, Director drawer, and .phx-theme-*', () => {
    const css = readRepo('style.css');
    assert.ok(!/\.phx-pov\b/.test(css), 'style.css must not contain .phx-pov');
    assert.ok(css.includes('.phx-st-pov'), 'style.css must keep .phx-st-pov');
    assert.ok(!/rgba\(\s*255\s*,\s*255\s*,\s*255/i.test(css), 'style.css must not contain rgba(255, 255, 255');

    const required = [
        '#phx-popout[data-pop-mode="float"]',
        '#phx-popout[data-pop-mode="compact"]',
        '#phx-popout[data-pop-mode="docked"]',
        '#phx-popout[data-pop-locked="0"]',
        '#phx-popout[data-pop-locked="1"]',
        '#phx-popout[data-pop-director-open="0"]',
        '#phx-popout[data-pop-director-open="1"]',
        '#phx-popout.is-compact',
        '#phx-popout.is-docked',
        '#phx-popout.is-director-open',
        '.phx-pop-head button.phx-btn[data-pop="director"]',
        '.phx-pop-head button.phx-btn[data-pop="director"].is-on',
        '.phx-pop-head button.phx-btn[data-pop="director"][aria-expanded="true"]',
        '.phx-pop-head button.phx-btn[data-pop="mode"]',
        '.phx-pop-head button.phx-btn[data-pop="mode"][data-mode="compact"]',
        '.phx-pop-head button.phx-btn[data-pop="mode"][data-mode="docked"]',
        '.phx-pop-menu [data-pop="theme"]',
        '.phx-pop-menu [data-pop="extsettings"]',
        '.phx-pop-menu [data-pop="unlock-bypass"]',
        '.phx-pop-director[data-pop-director]',
        '.phx-dir-head', '.phx-dir-hacts', '.phx-dir-tabs', '.phx-dir-tab', '.phx-dir-tab.is-on',
        '.phx-dir-body[data-pop-dir-pane]', '.phx-dir-h', '.phx-dir-in', '.phx-dir-row',
        '.phx-dir-go', '.phx-dir-note', '.phx-dir-chips', '.phx-dir-kv',
        '.phx-dir-card', '.phx-dir-card.is-off', '.phx-dir-top', '.phx-dir-st',
        '.phx-dir-btns', '.phx-dir-empty', '.phx-dir-day', '.phx-dir-day.is-today',
        '.phx-dir-day.is-empty', '.phx-dir-dlab', '.phx-dir-ditems', '.phx-dir-di',
        '.phx-theme-studio', '.phx-theme-bar', '.phx-theme-layout', '.phx-theme-preview-col',
        '.phx-theme-preview-frame', '.phx-theme-packs', '.phx-theme-pack', '.phx-theme-dot',
        '.phx-theme-import-modal', '.phx-theme-phonelook',
    ];
    for (const sel of required) assert.ok(css.includes(sel), `style.css missing selector: ${sel}`);

    const diKinds = ['weather', 'booking', 'soon', 'trig', 'cal', 'beat', 'clue', 'photo', 'fired', 'pic'];
    for (const k of diKinds) assert.ok(css.includes(`.phx-dir-di--${k}`), `style.css missing .phx-dir-di--${k}`);

    const hiddenBlock = css.match(/\.phx-pop-menu\[hidden\][\s\S]*?\{([^}]+)\}/g) || [];
    const impBlock = hiddenBlock.find(b => /display\s*:\s*none\s*!important/.test(b));
    assert.ok(impBlock, 'missing [hidden] { display: none !important } block');
    for (const s of ['.phx-pop-menu button[hidden]', '.phx-pop-director[hidden]', '.phx-manager .menu_button[hidden]', '.phx-theme-studio .menu_button[hidden]']) {
        assert.ok(impBlock.includes(s), `hidden !important block missing ${s}`);
    }

    for (const cls of ['.phx-pop-director[data-pop-director]', '.phx-theme-bar', '.phx-theme-preview']) {
        const idx = css.indexOf(cls + '{');
        assert.ok(idx >= 0, `missing rule ${cls}`);
        const body = css.slice(idx, css.indexOf('}', idx));
        assert.ok(/rgb\(from [^;]+r g b\s*\/\s*1\)/.test(body), `${cls} must use opaque rgb(from ... / 1)`);
        assert.ok(body.includes('backdrop-filter:blur('), `${cls} must set backdrop-filter`);
    }
});

test('P6A.2: 4-tier Theme Studio scopes, group label, no-chat/no-card, override dots, resets & delete', async () => {
    resetSt();
    makeChat();

    const layers = {
        global: { carrier: 'GlobalNet', signalLabel: '4G' },
        card: { carrier: 'CardNet', era: 'CardEra' },
        chat: { carrier: 'ChatNet', currency: '¢' },
        phone: { era: 'PhoneEra' },
    };
    let cardInfo = { available: true, kind: 'group', file: 'phonesim-group-g1.json', loaded: true, hasTheme: true };
    const calls = [];
    const api = wrapApi({
        getThemeModel(ownerId = '') {
            const ph = ownerId ? layers.phone : {};
            return {
                ownerId,
                layers: { global: layers.global, card: layers.card, chat: layers.chat, phone: ph },
                resolved: PT.resolveTheme({ global: layers.global, card: layers.card, chat: layers.chat, phone: ph }),
                cardInfo,
                apps: [],
                packs: PT.THEME_PACK_LIST,
            };
        },
        cardThemeInfo: () => cardInfo,
        async resetThemeField(sc, path, opts) { calls.push(['resetField', sc, path, opts]); return { ok: true }; },
        async resetThemeLayer(sc, opts) { calls.push(['resetLayer', sc, opts]); return { ok: true }; },
        async deleteActiveCardTheme(opts) { calls.push(['deleteCard', opts]); return { ok: true }; },
    });

    const host = makeNode('div');
    const ctrl = UITH.renderThemeStudio(host, api, { idSuffix: '-s1' });
    const t1 = assertCleanTree(host, 'theme-studio-chat');
    const nonTipIds = [...t1.ids].filter(id => !/^phx-tip-\d+$/.test(id));
    assert.ok(nonTipIds.length > 0 && nonTipIds.every(id => id.includes('-s1')), `non-tip IDs missing idSuffix: ${nonTipIds.filter(id => !id.includes('-s1')).join(', ')}`);
    assert.ok([...t1.dkeys].every(dk => dk.includes('-s1')), 'all data-dkeys must include idSuffix');
    const hostPeer = makeNode('div');
    const ctrlPeer = UITH.renderThemeStudio(hostPeer, api, { idSuffix: '-s9' });
    const tPeer = assertCleanTree(hostPeer, 'theme-studio-peer');
    for (const id of tPeer.ids) assert.ok(!t1.ids.has(id), `overlapping id across instances: ${id}`);
    for (const dk of tPeer.dkeys) assert.ok(!t1.dkeys.has(dk), `overlapping dkey across instances: ${dk}`);
    ctrlPeer.destroy();

    // Group label & scope buttons
    const cardBtn = host.querySelector('[data-th-scope="card"]');
    assert.ok(cardBtn.textContent.includes('This group'));
    assert.ok(host.querySelector('[data-th-act="delete-card"]'), 'delete button shown when card theme exists');

    // Override dots on chat scope: carrier is set here (winning), signalLabel inherited from global, era inherited from card
    const dot = p => host.querySelector(`[data-th-dot="${p}"]`);
    assert.equal(dot('carrier').dataset.thState, 'here');
    assert.equal(dot('carrier').dataset.thSrc, 'chat');
    assert.equal(dot('signalLabel').dataset.thState, 'inherited');
    assert.equal(dot('signalLabel').dataset.thSrc, 'global');
    assert.equal(dot('era').dataset.thState, 'inherited');
    assert.equal(dot('era').dataset.thSrc, 'card');
    assert.ok(host.querySelector('[data-th-reset="carrier"]'));
    assert.equal(host.querySelector('[data-th-reset="signalLabel"]'), null);

    // Switch to global scope: carrier is shadowed by chat, currency is overridden by chat
    await host.querySelector('[data-th-scope="global"]').click();
    assert.equal(dot('carrier').dataset.thState, 'shadowed');
    assert.equal(dot('carrier').dataset.thSrc, 'chat');
    assert.equal(dot('currency').dataset.thState, 'overridden');
    assert.equal(dot('currency').dataset.thSrc, 'chat');
    assert.equal(dot('signalLabel').dataset.thState, 'here');

    // Switch to phone scope: defaults to active POV (bob), options uniformly tokenized
    await host.querySelector('[data-th-scope="phone"]').click();
    const ownerSel = host.querySelector('[data-th-owner]');
    assert.ok(ownerSel);
    const opts = ownerSel.querySelectorAll('option');
    assert.ok(opts.length >= 2);
    for (const o of opts) assert.match(o.value, /^__tho_\d+$/);
    const selectedOpt = opts.find(o => o.value === ownerSel.value);
    assert.ok(selectedOpt.textContent.includes('Bob'), 'defaults to active POV bob');
    assert.ok(!opts.some(o => o.textContent.includes('Nightcaller')), 'hidden mystery without phone omitted');

    // Per-field reset on phone scope passes ownerId
    await host.querySelector('[data-th-reset="era"]').click();
    assert.deepEqual(calls.at(-1), ['resetField', 'phone', 'era', { ownerId: 'bob' }]);

    // Reset layer & Delete card theme are confirm-gated, and buttons re-enable after async action
    stCtx.callGenericPopup = async () => false;
    await host.querySelector('[data-th-act="reset-layer"]').click();
    await host.querySelector('[data-th-act="delete-card"]').click();
    assert.equal(calls.length, 1, 'cancelled confirms must not mutate');

    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-th-act="reset-layer"]').click();
    assert.equal(calls.at(-1)[0], 'resetLayer');
    assert.equal(host.querySelector('[data-th-act="reset-layer"]').disabled, false, 'reset-layer re-enabled after draw');
    assert.equal(host.querySelector('[data-th-act="promote"]').disabled, false, 'promote re-enabled after draw');

    await host.querySelector('[data-th-act="delete-card"]').click();
    assert.equal(calls.at(-1)[0], 'deleteCard');
    assert.equal(host.querySelector('[data-th-act="delete-card"]').disabled, false, 'delete-card re-enabled after draw');

    // When no card theme exists, delete button is omitted
    cardInfo = { available: true, kind: 'card', file: 'phonesim-card-c1.json', loaded: true, hasTheme: false };
    ctrl.redraw();
    assert.equal(host.querySelector('[data-th-act="delete-card"]'), null);
    assert.ok(host.querySelector('[data-th-scope="card"]').textContent.includes('This card'));
    ctrl.destroy();

    // No-chat & no-card mode disables card/chat/phone with explanations
    IDX.state.memory.mem = null;
    IDX.state.chatEpoch++;
    cardInfo = { available: false };
    const host2 = makeNode('div');
    const ctrl2 = UITH.renderThemeStudio(host2, api, { idSuffix: '-s2' });
    assertCleanTree(host2, 'theme-studio-nochat');
    assert.equal(host2.querySelector('[data-theme-studio]').dataset.thActiveScope, 'global');
    assert.equal(host2.querySelector('[data-th-scope="global"]').disabled, false);
    assert.equal(host2.querySelector('[data-th-scope="card"]').disabled, true);
    assert.equal(host2.querySelector('[data-th-scope="chat"]').disabled, true);
    assert.equal(host2.querySelector('[data-th-scope="phone"]').disabled, true);
    assert.equal(host2.querySelector('[data-th-act="ai-theme"]').disabled, true);
    assert.ok(host2.innerHTML.includes('No chat open'));
    assert.ok(host2.innerHTML.includes('No active card/group'));
    ctrl2.destroy();
});

test('P6A.2: needsForce === true vs false/missing/HTTP 500 across all card-theme ops, plus notices & stale guards', async () => {
    const ops = [
        'promoteChatThemeToCard',
        'copyCardThemeToChat',
        'setThemeField',
        'patchThemeLayer',
        'resetThemeField',
        'resetThemeLayer',
        'importThemePack',
        'deleteActiveCardTheme',
        'readActiveCardTheme',
    ];
    const validPack = JSON.stringify({ schema: PT.THEME_PACK_SCHEMA, name: 'Test Pack', theme: { carrier: 'Nova' } });

    const triggerOp = async (op, host, ctrl) => {
        if (op === 'promoteChatThemeToCard') return host.querySelector('[data-th-act="promote"]').click();
        if (op === 'copyCardThemeToChat') return host.querySelector('[data-th-act="copy-card"]').click();
        if (op === 'readActiveCardTheme') return host.querySelector('[data-th-act="reload-card"]').click();
        if (op === 'setThemeField') {
            const inp = host.querySelector('[data-th-path="carrier"]');
            inp.value = 'NewNet';
            return inp.dispatch('change');
        }
        if (op === 'patchThemeLayer') return ctrl.patchLayer({ carrier: 'Patched' });
        if (op === 'resetThemeField') return host.querySelector('[data-th-reset="carrier"]').click();
        if (op === 'resetThemeLayer') return host.querySelector('[data-th-act="reset-layer"]').click();
        if (op === 'deleteActiveCardTheme') return host.querySelector('[data-th-act="delete-card"]').click();
        if (op === 'importThemePack') {
            const fi = host.querySelector('[data-th-import]');
            fi.files = [makeFile(validPack)];
            return fi.dispatch('change');
        }
        throw new Error('unknown op ' + op);
    };

    const preConfirmOps = new Set(['resetThemeLayer', 'deleteActiveCardTheme', 'importThemePack']);

    for (const op of ops) {
        for (const mode of ['force-ok', 'force-cancel', 'http500-false', 'http500-true', 'missing-flag']) {
            resetSt();
            makeChat();
            const cardInfo = { available: true, kind: 'card', file: 'phonesim-card-story.json', loaded: true, hasTheme: true };
            const invocations = [];
            const popups = [];
            const api = wrapApi({
                getThemeModel: () => ({
                    ownerId: '',
                    layers: { global: {}, card: { carrier: 'Old' }, chat: { carrier: 'Chat' }, phone: {} },
                    resolved: PT.resolveTheme({ card: { carrier: 'Old' }, chat: { carrier: 'Chat' } }),
                    cardInfo,
                    apps: [],
                    packs: PT.THEME_PACK_LIST,
                }),
                cardThemeInfo: () => cardInfo,
                [op]: async (...args) => {
                    const last = args.at(-1);
                    const force = !!(last && typeof last === 'object' && last.force);
                    invocations.push(force);
                    if (force) return { ok: true, warnings: ['Stripped chat-only icon image for chats.'] };
                    if (mode === 'force-ok' || mode === 'force-cancel') {
                        return { ok: false, unsupportedSchema: true, needsForce: true, error: 'Schema v99 is unsupported.' };
                    }
                    if (mode === 'http500-false') {
                        return { ok: false, status: 500, needsForce: false, error: 'HTTP 500: corrupt schema overwrite failed' };
                    }
                    if (mode === 'http500-true') {
                        return { ok: false, status: 500, needsForce: true, error: 'HTTP 500 internal server error' };
                    }
                    return { ok: false, corrupt: true, error: 'Corrupt file without needsForce flag' };
                },
            });
            stCtx.callGenericPopup = async (content, type, _in, opts) => {
                popups.push({ content, type, opts });
                if (preConfirmOps.has(op) && popups.length === 1) return true;
                return mode === 'force-ok';
            };
            const host = makeNode('div');
            const ctrl = UITH.renderThemeStudio(host, api, { idSuffix: '-nf', themeScope: 'card' });
            await triggerOp(op, host, ctrl);
            const expectedPre = preConfirmOps.has(op) ? 1 : 0;
            if (mode === 'force-ok') {
                assert.equal(popups.length, expectedPre + 1, `${op}/${mode}: expected force confirm`);
                assert.deepEqual(invocations, [false, true], `${op}/${mode}: expected retry with force:true`);
                assert.equal(typeof popups.at(-1).opts.onClosing, 'function');
            } else if (mode === 'force-cancel') {
                assert.equal(popups.length, expectedPre + 1, `${op}/${mode}: expected force confirm`);
                assert.deepEqual(invocations, [false], `${op}/${mode}: cancel must not retry`);
            } else {
                assert.equal(popups.length, expectedPre, `${op}/${mode}: must NEVER prompt force confirm`);
                assert.deepEqual(invocations, [false], `${op}/${mode}: must NEVER retry with force:true`);
            }
            ctrl.destroy();
        }
    }

    // Spoiler-block error, secret redaction, and stripped chat-scoped icons notice
    resetSt();
    makeChat();
    const cardInfo = { available: true, kind: 'card', file: 'phonesim-card-story.json', loaded: true, hasTheme: true };
    let promoteRes = { ok: false, spoiler: true, error: 'Blocked Aurelia Vance and obsidian_harbor_syndicate_boss' };
    const api = wrapApi({
        getThemeModel: () => ({
            ownerId: '',
            layers: { global: {}, card: {}, chat: { carrier: 'Harbor' }, phone: {} },
            resolved: PT.resolveTheme({ chat: { carrier: 'Harbor' } }),
            cardInfo, apps: [], packs: PT.THEME_PACK_LIST,
        }),
        cardThemeInfo: () => cardInfo,
        promoteChatThemeToCard: async () => promoteRes,
    });
    const host = makeNode('div');
    const ctrl = UITH.renderThemeStudio(host, api, { idSuffix: '-sp' });
    await host.querySelector('[data-th-act="promote"]').click();
    const notice = host.querySelector('[data-th-notice="error"]');
    assert.ok(notice);
    assert.ok(notice.textContent.includes('Spoiler blocked'));
    assert.ok(!host.innerHTML.includes('Aurelia Vance'));
    assert.ok(!host.innerHTML.includes('obsidian_harbor_syndicate_boss'));
    assert.equal(host.querySelector('[data-th-act="promote"]').disabled, false);

    promoteRes = { ok: true, stripped: { chatIcons: ['chats'], customApps: ['x-club'] }, warnings: [] };
    await host.querySelector('[data-th-act="promote"]').click();
    const warnNotice = host.querySelector('[data-th-notice="warn"]');
    assert.ok(warnNotice && warnNotice.textContent.includes('chat-scoped icon image'));
    assert.ok(warnNotice.textContent.includes('x-club'));
    ctrl.destroy();

    // Stale chatEpoch, scope switch, and hostAliveGuard detachment never clobber UI
    for (const guard of ['epoch', 'scope', 'detach']) {
        resetSt();
        makeChat();
        const d = deferred();
        let changed = 0;
        const gApi = wrapApi({
            getThemeModel: () => ({
                ownerId: '',
                layers: { global: {}, card: {}, chat: { carrier: 'A' }, phone: {} },
                resolved: PT.resolveTheme({ chat: { carrier: 'A' } }),
                cardInfo, apps: [], packs: PT.THEME_PACK_LIST,
            }),
            cardThemeInfo: () => cardInfo,
            promoteChatThemeToCard: () => d.promise,
        });
        const gHost = makeNode('div');
        const gCtrl = UITH.renderThemeStudio(gHost, gApi, { idSuffix: '-g' }, { onThemeChange: () => { changed++; } });
        const p = gHost.querySelector('[data-th-act="promote"]').click();
        if (guard === 'epoch') IDX.state.chatEpoch++;
        else if (guard === 'scope') {
            await gHost.querySelector('[data-th-scope="global"]').click();
            for (const act of ['promote', 'copy-card', 'reload-card', 'pick-import', 'reset-layer', 'delete-card', 'ai-theme']) {
                assert.equal(gHost.querySelector(`[data-th-act="${act}"]`).disabled, true, `${act} disabled while busy`);
            }
            const busyAiTitle = gHost.querySelector('[data-th-act="ai-theme"]').getAttribute('title') || '';
            assert.ok(!busyAiTitle.includes('Open a chat'), `busy ai-theme tooltip should not claim no chat: ${busyAiTitle}`);
        } else gHost.isConnected = false;
        d.resolve({ ok: true });
        await p;
        assert.equal(changed, 0, `stale ${guard} must not fire onThemeChange`);
        assert.equal(gHost.querySelector('[data-th-notice="ok"]'), null, `stale ${guard} must not render notice`);
        if (guard === 'scope') {
            for (const act of ['promote', 'copy-card', 'reload-card', 'pick-import', 'reset-layer', 'delete-card', 'ai-theme']) {
                assert.equal(gHost.querySelector(`[data-th-act="${act}"]`).disabled, false, `${act} re-enabled after stale scope switch`);
            }
            assert.equal(gHost.querySelector('[data-th-act="ai-theme"]').getAttribute('title'), null);
        }
        gCtrl.destroy();
    }
});

test('P6A.2: Theme Pack JSON export (Blob + revoke) and import preview modal (no auto-apply)', async () => {
    resetSt();
    makeChat();
    const created = [];
    const revoked = [];
    const clickedLinks = [];
    URL.createObjectURL = blob => { const u = `blob:test-${created.length + 1}`; created.push({ u, blob }); return u; };
    URL.revokeObjectURL = u => { revoked.push(u); };
    docObj.createElement = tag => {
        const n = makeNode(tag);
        if (String(tag).toLowerCase() === 'a') n.click = () => { clickedLinks.push({ href: n.href, download: n.download }); };
        return n;
    };

    const imports = [];
    const api = wrapApi({
        exportThemePack: opts => ({
            ok: true,
            json: JSON.stringify({ schema: PT.THEME_PACK_SCHEMA, name: opts.name, theme: { carrier: 'Harbor' } }),
            warnings: ['Skipped chat-only icon image for chats.'],
        }),
        importThemePack: async (raw, opts) => { imports.push({ raw, opts }); return { ok: true }; },
    });

    const host = makeNode('div');
    const ctrl = UITH.renderThemeStudio(host, api, { idSuffix: '-io' });
    await host.querySelector('[data-th-act="export"]').click();
    assert.equal(created.length, 1);
    assert.equal(created[0].blob.type, 'application/json');
    assert.equal(clickedLinks.length, 1);
    assert.match(clickedLinks[0].download, /^phonesim-theme-chat\.json$/);
    assert.ok((await created[0].blob.text()).includes('Harbor'));

    // Oversized file rejected before popup
    let popupCount = 0;
    stCtx.callGenericPopup = async () => { popupCount++; return true; };
    const fi = host.querySelector('[data-th-import]');
    fi.files = [makeFile('{}', { size: PT.MAX_THEME_PACK_BYTES + 10 })];
    await fi.dispatch('change');
    assert.equal(popupCount, 0);
    assert.equal(imports.length, 0);
    assert.ok(host.querySelector('[data-th-notice="error"]').textContent.includes('too large'));

    // Invalid UTF-8 rejected before popup
    fi.files = [makeFile(new Uint8Array([0xff, 0xfe, 0x80]))];
    await fi.dispatch('change');
    assert.equal(popupCount, 0);
    assert.equal(imports.length, 0);
    assert.ok(host.querySelector('[data-th-notice="error"]').textContent.includes('UTF-8'));

    // Unsupported schema opens error modal (TEXT) and never calls importThemePack
    let lastModal = null;
    stCtx.callGenericPopup = async (box, type) => { lastModal = { box, type }; return true; };
    fi.files = [makeFile(JSON.stringify({ schema: 'phonesim.theme-pack/v999', name: 'Future', theme: {} }))];
    await fi.dispatch('change');
    assert.equal(imports.length, 0);
    assert.equal(lastModal.type, stCtx.POPUP_TYPE.TEXT);
    assert.ok(lastModal.box.querySelector('[data-th-imp-unsupported="1"]'));
    assertCleanTree(lastModal.box, 'import-error-modal');

    // Valid pack with stripped CSS & chat-scoped icon & XSS metadata: cancel does NOT apply
    const richPack = JSON.stringify({
        schema: PT.THEME_PACK_SCHEMA,
        name: '<img src=x onerror=alert(1)> Neon',
        author: 'Sable',
        description: 'Rainy neon pack',
        theme: {
            pack: PT.THEME_PACK_LIST[0].id,
            palette: { accent: '#22d3ee' },
            appSkins: { chats: { label: 'Ping', iconImage: 'PhoneSim_chat_abc/icon.png' } },
            customCss: '@import url("https://evil.example/x.css"); .qt-bubble { color: #fff; }',
        },
    });
    stCtx.callGenericPopup = async (box, type) => {
        lastModal = { box, type };
        assertCleanTree(box, 'import-preview-modal');
        assert.ok(box.querySelector('[data-th-import-preview="ok"]'));
        assert.ok(box.querySelector('[data-th-imp-warn="css"]'), 'shows stripped CSS warning');
        assert.ok(box.querySelector('[data-th-imp-warn="icons"]'), 'shows skipped icon warning');
        assert.ok(box.innerHTML.includes('Sable'));
        assert.ok(box.innerHTML.includes('chats'));
        assert.ok(!box.innerHTML.includes('<img src=x'), 'XSS metadata escaped');
        assert.equal(imports.length, 0, 'must not auto-apply before confirmation');
        return false;
    };
    fi.files = [makeFile(richPack)];
    await fi.dispatch('change');
    assert.equal(imports.length, 0);

    // Confirm with chosen target scope & replace
    stCtx.callGenericPopup = async box => {
        box.querySelector('[data-th-imp-scope]').value = 'global';
        box.querySelector('[data-th-imp-replace]').checked = true;
        return true;
    };
    fi.files = [makeFile(richPack)];
    await fi.dispatch('change');
    assert.equal(imports.length, 1);
    assert.equal(imports[0].opts.scope, 'global');
    assert.equal(imports[0].opts.replace, true);

    ctrl.destroy();
    assert.deepEqual(revoked, ['blob:test-1'], 'blob URL revoked cleanly on cleanup');
});

test('P6A.2: Quick (packs, graphemes, 4C ui iconImage picker & linkedTo oracle), Styled, and Deep (customCss)', async () => {
    resetSt();
    makeChat();

    // Seed 4C media items
    IDX.state.media.items = [
        { assetId: 'img_00000001', kind: 'icon', bucket: 'ui', scope: 'library', folder: 'PhoneSim_library', key: 'PhoneSim_library/bob_badge.png', url: '/user/images/PhoneSim_library/bob_badge.png', owner: 'bob', label: 'Bob badge' },
        { assetId: 'img_00000002', kind: 'icon', bucket: 'ui', scope: 'chat', folder: 'PhoneSim_chat_1', key: 'PhoneSim_chat_1/local.png', url: '/user/images/PhoneSim_chat_1/local.png', label: 'Local pin' },
        { assetId: 'img_00000003', kind: 'icon', bucket: 'ui', scope: 'library', key: 'PhoneSim_library/s.png', url: '/user/images/PhoneSim_library/s.png', label: 'Aurelia Vance crest' },
        { assetId: 'img_00000004', kind: 'icon', bucket: 'ui', scope: 'library', key: 'PhoneSim_library/obsidian_harbor_syndicate_boss.png', url: '/user/images/PhoneSim_library/t.png', label: 'Harbor' },
        { assetId: 'img_00000005', kind: 'icon', bucket: 'ui', scope: 'library', key: 'PhoneSim_library/g.png', url: '/user/images/PhoneSim_library/g.png', owner: 'ghost', label: 'Mask' },
        { assetId: 'img_00000006', kind: 'photo', bucket: 'photos', scope: 'library', key: 'PhoneSim_library/p.png', url: '/user/images/PhoneSim_library/p.png', label: 'Beach' },
        { assetId: 'img_00000007', kind: 'icon', bucket: 'ui', scope: 'library', key: 'PhoneSim_library/v.svg', url: '/user/images/PhoneSim_library/v.svg', label: 'Vector' },
        { assetId: 'img_00000008', kind: 'icon', bucket: 'ui', scope: 'library', key: 'PhoneSim_library/h.png', url: '/user/images/PhoneSim_library/h.png', hideFromMe: true, label: 'Hidden' },
        { assetId: 'img_00000009', kind: 'icon', bucket: 'ui', scope: 'library', key: 'PhoneSim_library/x.png', url: '/user/images/PhoneSim_library/x.png', label: 'BadProto' },
    ];

    const writes = [];
    const layers = { global: {}, card: {}, chat: {}, phone: {} };
    const resolveMedia = ref => IDX.state.media.items.find(x => x.assetId === ref || x.key === ref || x.url === ref) || null;
    const isChatIcon = ref => PT.isChatScopedIconImage(ref, { resolveAsset: resolveMedia });
    const api = wrapApi({
        resolveIconImage: ref => {
            if (ref === 'img_00000009' || ref === 'PhoneSim_library/x.png') return 'javascript:alert(1)';
            const hit = resolveMedia(ref);
            return hit ? hit.url : '';
        },
        getThemeModel: () => ({
            ownerId: '',
            layers,
            resolved: PT.resolveTheme(Object.assign({}, layers, { isChatIcon })),
            cardInfo: { available: true, kind: 'card', file: 'phonesim-card-story.json', loaded: true, hasTheme: false },
            apps: [
                { id: 'chats', type: 'chats', label: 'Messages', icon: '💬', color: 'blue;x:1', base: { label: 'Messages', icon: '💬', color: 'blue;x:1' } },
            ],
            packs: PT.THEME_PACK_LIST,
        }),
        async setThemeField(sc, path, val) {
            writes.push(['set', sc, path, val]);
            const warnings = [];
            layers[sc] = PT.mergeThemeLayer(layers[sc], PT.patchFromPath(path, val), { scope: sc, isChatIcon, warnings });
            return { ok: true, warnings };
        },
        async resetThemeField(sc, path) {
            writes.push(['reset', sc, path]);
            const warnings = [];
            layers[sc] = PT.mergeThemeLayer(layers[sc], PT.patchFromPath(path, null), { scope: sc, isChatIcon, warnings });
            return { ok: true, warnings };
        },
    });

    const host = makeNode('div');
    const ctrl = UITH.renderThemeStudio(host, api, { idSuffix: '-d', themeScope: 'global' });
    assertCleanTree(host, 'theme-depths');
    assert.ok(!host.innerHTML.includes('blue;x:1'), 'unsafe CSS color sanitized');
    assert.ok(!host.innerHTML.includes('javascript:'), 'unsafe icon URL blocked');

    // Depths: Quick open, Styled & Deep collapsed by default
    assert.equal(host.querySelector('details[data-dkey="ths:-d-quick"]').open, true);
    assert.equal(host.querySelector('details[data-dkey="ths:-d-styled"]').open, false);
    assert.equal(host.querySelector('details[data-dkey="ths:-d-deep"]').open, false);

    // 8 Theme Packs + clear/none + 0 AI tokens badge
    const packBtns = host.querySelectorAll('[data-th-pack]');
    assert.equal(packBtns.length, PT.THEME_PACK_LIST.length + 1);
    assert.equal(PT.THEME_PACK_LIST.length, 8);
    assert.ok(host.innerHTML.includes('0 AI tokens'));

    // Core apps: chats, contacts, phxsettings (type=settings)
    assert.ok(host.querySelector('[data-th-app="chats"]'));
    assert.ok(host.querySelector('[data-th-app="contacts"]'));
    assert.ok(host.querySelector('[data-th-app="phxsettings"][data-th-app-type="settings"]'));

    // 4C iconImage picker: spoiler-safe, no linkedTo oracle (Bob badge kept), tokenized, chat-only tagged in global
    const iconSel = host.querySelector('[data-th-icon-sel="chats"]');
    const iconOpts = iconSel.querySelectorAll('option').slice(1); // skip "None (emoji)"
    const labels = iconOpts.map(o => o.textContent);
    assert.ok(labels.some(l => l.includes('Bob badge')), 'Bob badge preserved (no linkedTo oracle)');
    assert.ok(labels.some(l => l.includes('Local pin') && l.includes('(chat-only)')), 'chat-scoped icon flagged in global');
    assert.equal(iconOpts.length, 2, `unexpected icon options: ${JSON.stringify(labels)}`);
    for (const o of iconOpts) assert.match(o.value, /^__thi_\d+$/);

    // Selecting chat-scoped icon in global scope strips it, surfaces core warning (no duplicate toast), and keeps inline warning
    const chatOpt = iconOpts.find(o => o.textContent.includes('Local pin'));
    iconSel.value = chatOpt.value;
    await iconSel.dispatch('change');
    assert.equal(layers.global.appSkins?.chats?.iconImage, undefined, 'global scope strips chat-scoped icon');
    const iconWarnToasts = toasts.filter(t => t.level === 'warning' && /chat-only|chat-scoped/i.test(t.msg));
    assert.equal(iconWarnToasts.length, 1, `expected single core strip warning toast, got ${JSON.stringify(iconWarnToasts)}`);
    const warnEl = host.querySelector('[data-th-icon-warn="chats"]');
    assert.equal(warnEl.hidden, false);
    assert.ok(warnEl.textContent.includes('stripped when saving to Global'));

    // Selecting a valid shared library icon saves on global and clears inline warning
    const iconSel2 = host.querySelector('[data-th-icon-sel="chats"]');
    const libOpt = iconSel2.querySelectorAll('option').find(o => o.textContent.includes('Bob badge'));
    iconSel2.value = libOpt.value;
    await iconSel2.dispatch('change');
    assert.equal(layers.global.appSkins?.chats?.iconImage, 'img_00000001');
    assert.equal(host.querySelector('[data-th-icon-warn="chats"]').hidden, true);

    // Grapheme-safe label cap (APP_LABEL_MAX) and ZWJ icon
    const lblIn = host.querySelector('[data-th-path="appSkins.chats.label"]');
    lblIn.value = '👨‍👩‍👧‍👦'.repeat(PT.APP_LABEL_MAX + 4);
    await lblIn.dispatch('change');
    assert.equal(writes.at(-1)[3], '👨‍👩‍👧‍👦'.repeat(PT.APP_LABEL_MAX));

    const icoIn = host.querySelector('[data-th-path="appSkins.chats.icon"]');
    icoIn.value = '👩‍💻🚀';
    await icoIn.dispatch('change');
    assert.equal(writes.at(-1)[3], '👩‍💻');

    // Hidden toggle
    const hidIn = host.querySelector('[data-th-path="appSkins.chats.hidden"]');
    hidIn.checked = true;
    await hidIn.dispatch('change');
    assert.deepEqual(writes.at(-1), ['set', 'global', 'appSkins.chats.hidden', true]);

    // Styled: all PALETTE_KEYS (hex + rgba), fonts, enums, radius (no blank->0), 7 weekdays, 12 months, era
    for (const k of PT.PALETTE_KEYS) {
        assert.ok(host.querySelector(`[data-th-path="palette.${k}"]`), `missing palette.${k}`);
        assert.ok(host.querySelector(`[data-th-hex="palette.${k}"]`), `missing hex picker palette.${k}`);
    }
    const lineIn = host.querySelector('[data-th-path="palette.line"]');
    lineIn.value = 'rgba(10, 20, 30, 0.45)';
    await lineIn.dispatch('change');
    assert.equal(writes.at(-1)[3], 'rgba(10, 20, 30, 0.45)');

    for (const p of ['surfaceMode', 'fonts.display', 'fonts.body', 'fonts.mono', 'radius', 'iconShape', 'bezel', 'bubbleStyle', 'emojiBank', 'carrier', 'signalLabel', 'tld', 'currency', 'dateFormat', 'timeFormat', 'era']) {
        assert.ok(host.querySelector(`[data-th-path="${p}"]`), `missing styled field ${p}`);
    }
    assert.equal(host.querySelectorAll('[data-th-list="weekdays"]').length, 7);
    assert.equal(host.querySelectorAll('[data-th-list="months"]').length, 12);

    const beforeWrites = writes.length;
    const radIn = host.querySelector('[data-th-path="radius"]');
    radIn.value = '';
    await radIn.dispatch('change');
    assert.equal(writes.length, beforeWrites, 'blank radius must not coerce to 0');
    assert.equal(radIn.value, String(PT.DEFAULT_THEME.radius));

    // Deep: APP_VARIANTS, DEFAULT_APP_TERMS, live customCss sanitizer warnings & UTF-8 byte counter
    for (const ak of Object.keys(PT.APP_VARIANTS)) {
        assert.ok(host.querySelector(`[data-th-path="variants.${ak}"]`), `missing variants.${ak}`);
    }
    for (const [ak, mp] of Object.entries(PT.DEFAULT_APP_TERMS)) {
        for (const tk of Object.keys(mp)) {
            assert.ok(host.querySelector(`[data-th-path="terms.${ak}.${tk}"]`), `missing terms.${ak}.${tk}`);
        }
    }
    const cssTa = host.querySelector('[data-th-css]');
    const sampleCss = '@import url("https://evil.example/a.css"); .qt-bubble { content: "é"; position: fixed; color: #abc; }';
    cssTa.value = sampleCss;
    await cssTa.dispatch('input');
    const bytesEl = host.querySelector('[data-th-css-bytes]');
    assert.equal(Number(bytesEl.dataset.thCssBytes), Buffer.byteLength(sampleCss, 'utf8'));
    assert.ok(Number(bytesEl.dataset.thCssBytes) > sampleCss.length, 'counts UTF-8 bytes, not UTF-16 length');
    assert.ok(Number(host.querySelector('[data-th-css-stripped]').dataset.thCssStripped) >= 1);
    assert.ok(host.querySelector('[data-th-css-warnings]'));

    // Over MAX_CUSTOM_CSS_BYTES (16384)
    const bigCss = '/* ' + 'é'.repeat(9000) + ' */'; // 18006 UTF-8 bytes, 9006 chars
    cssTa.value = bigCss;
    await cssTa.dispatch('input');
    const overEl = host.querySelector('[data-th-css-bytes]');
    assert.ok(Number(overEl.dataset.thCssBytes) > PT.MAX_CUSTOM_CSS_BYTES);
    assert.ok(overEl.classList.contains('is-over'));

    ctrl.destroy();
});

test('P6A.2: live preview <iframe sandbox="">, screen switcher, debounced focus-preserving refresh, destroy cancels timer', async () => {
    resetSt();
    makeChat();
    const builds = [];
    const api = wrapApi({
        buildThemePreviewDoc(arg) {
            builds.push(arg);
            return PT.buildThemePreviewDoc(arg);
        },
    });
    const host = makeNode('div');
    const ctrl = UITH.renderThemeStudio(host, api, { idSuffix: '-pv' });
    const frame = host.querySelector('[data-th-preview-frame]');
    assert.ok(frame);
    assert.equal(frame.getAttribute('sandbox'), '', 'sandbox attribute must be strictly empty');
    assert.ok(frame.srcdoc.includes('<html') || frame.srcdoc.includes('<!doctype') || frame.srcdoc.includes('<!DOCTYPE'));
    assert.ok(!/<script\b/i.test(frame.srcdoc), 'preview must be script-free');
    assert.equal(builds.length, 1);

    // Screen switcher
    const screens = ['home', 'chat', 'news', 'social', 'jobs', 'work'];
    assert.deepEqual(host.querySelectorAll('[data-th-screen]').map(b => b.dataset.thScreen), screens);
    for (const sc of screens.slice(1)) {
        await host.querySelector(`[data-th-screen="${sc}"]`).click();
        assert.equal(builds.at(-1).screen, sc);
        assert.equal(host.querySelector(`[data-th-screen="${sc}"]`).getAttribute('aria-pressed'), 'true');
    }

    // Debounced refresh preserves input DOM node & focus while typing
    const before = builds.length;
    const carIn = host.querySelector('[data-th-path="carrier"]');
    carIn.focus();
    carIn.value = 'No';
    await carIn.dispatch('input');
    carIn.value = 'Nova';
    await carIn.dispatch('input');
    assert.equal(builds.length, before, 'must debounce, not rebuild synchronously');
    await sleep(220);
    assert.equal(builds.length, before + 1, 'coalesces rapid input into 1 preview rebuild');
    assert.equal(host.querySelector('[data-th-path="carrier"]'), carIn, 'input node preserved');
    assert.equal(docObj.activeElement, carIn, 'focus preserved');
    assert.ok(frame.srcdoc.includes('Nova'));

    // destroy() cancels pending debounce timer and clears srcdoc
    const beforeDestroy = builds.length;
    carIn.value = 'Cancelled';
    await carIn.dispatch('input');
    ctrl.destroy();
    assert.equal(frame.srcdoc, '');
    await sleep(220);
    assert.equal(builds.length, beforeDestroy, 'pending preview timer cancelled on destroy');
});

test('P6A.2: resolveRoute, ui-apps __home & no-chat, and openManager routing', async () => {
    assert.deepEqual(STUDIO.resolveRoute({ tab: 'apps', app: '__home' }, { hasChat: true }), { hub: 'apps', sub: 'apps', app: '__home' });
    assert.deepEqual(STUDIO.resolveRoute({ tab: 'settings' }, { hasChat: true }), { hub: 'settings', sub: 'costs' });
    assert.deepEqual(STUDIO.resolveRoute({ tab: 'settings', sub: 'display' }, { hasChat: true }), { hub: 'settings', sub: 'display' });
    assert.deepEqual(STUDIO.resolveRoute({ tab: 'themes' }, { hasChat: true }), { hub: 'apps', sub: 'themes' });

    const rHomeNoChat = STUDIO.resolveRoute({ tab: 'apps', app: '__home' }, { hasChat: false });
    assert.equal(rHomeNoChat.hub, 'settings');
    assert.equal(rHomeNoChat.sub, 'display');
    assert.equal(rHomeNoChat.dkey, 'display-theme-studio');
    assert.equal(rHomeNoChat.redirected, true);

    const rThemeNoChat = STUDIO.resolveRoute({ tab: 'themes', themeScope: 'card', themeOwner: 'bob' }, { hasChat: false });
    assert.equal(rThemeNoChat.hub, 'settings');
    assert.equal(rThemeNoChat.sub, 'display');
    assert.equal(rThemeNoChat.themeScope, 'card');
    assert.equal(rThemeNoChat.themeOwner, undefined);

    const rAppsNoChat = STUDIO.resolveRoute({ tab: 'apps' }, { hasChat: false });
    assert.equal(rAppsNoChat.sub, 'api');

    const themesSub = STUDIO.hubById('apps').subs.find(s => s.id === 'themes');
    assert.ok(themesSub && !themesSub.badge, 'themes sub-tab has no soon badge');

    // ui-apps __home mounts Theme Studio without duplicate .phx-homeapps editor
    resetSt();
    makeChat();
    const appHost = makeNode('div');
    const aCtrl = UIAPPS.renderAppsTab(appHost, IDX.api, { appSel: '__home', idSuffix: '-ap' });
    assertCleanTree(appHost, 'ui-apps-home');
    assert.ok(appHost.querySelector('[data-asel="__home"].is-on'));
    assert.ok(appHost.querySelector('[data-theme-studio="1"]'));
    assert.equal(appHost.querySelector('.phx-homeapps'), null, 'no duplicate legacy skin editor');
    assert.ok(appHost.querySelector('[data-asel="__design"]'), 'World Design Brief preserved');
    aCtrl.destroy();

    // ui-apps no-chat mode mounts Theme Studio directly
    IDX.state.memory.mem = null;
    IDX.state.chatEpoch++;
    const ncHost = makeNode('div');
    const ncCtrl = UIAPPS.renderAppsTab(ncHost, IDX.api, { idSuffix: '-nc' });
    assertCleanTree(ncHost, 'ui-apps-nochat');
    assert.equal(ncHost.querySelector('[data-theme-studio="1"]').dataset.thActiveScope, 'global');
    assert.equal(ncHost.querySelector('[data-th-scope="card"]').disabled, false, 'active card scope available with no chat');
    ncCtrl.destroy();

    // openManager with no chat redirects { tab: 'apps', app: '__home' } to settings:display and mounts Theme Studio
    let seenRoot = null;
    stCtx.callGenericPopup = async root => {
        seenRoot = root;
        assert.equal(root.querySelector('[data-hub="apps"]').disabled, true);
        assert.equal(root.querySelector('[data-sub-pane]').dataset.subPane, 'display');
        assert.ok(root.querySelector('[data-theme-studio="1"]'));
        assertCleanTree(root, 'openManager-nochat-display');
        return true;
    };
    await UI.openManager(null, { tab: 'apps', app: '__home' });
    assert.ok(seenRoot);

    // openManager with chat mounts full Theme Studio on apps:themes
    makeChat();
    IDX.state.chatEpoch++;
    stCtx.callGenericPopup = async root => {
        assert.equal(root.querySelector('[data-sub-pane]').dataset.subPane, 'themes');
        assert.equal(root.querySelector('[data-theme-studio="1"]').dataset.thActiveScope, 'phone');
        assertCleanTree(root, 'openManager-themes');
        return true;
    };
    await UI.openManager('alice', { hub: 'apps', sub: 'themes', themeScope: 'phone', themeOwner: 'alice' });
});

test('P6A.2: Character editor Phone & Look (phone-tier theme, homeLayout, deviceState, blocked unblock)', async () => {
    resetSt();
    const m = makeChat();
    IDX.api.setDeviceState('alice', { battery: 73, signal: 3, locked: true, passcode: '1234', passcodeHint: 'year', damage: 'cracked', readReceipts: null });
    IDX.api.setContactBlocked('alice', 'bob', true);

    const html = UI.characterEditorHtml('alice', IDX.api, 'phone', { idSuffix: '-c1' });
    const root = assertCleanHtml(html, 'char-phone-look');
    assert.ok(root.querySelector('[data-phonelook="alice"]'));
    assert.ok(!html.includes('deleted_char_xyz'), 'must never display m.blocked (deleted char IDs)');
    const ubBtn = root.querySelector('[data-pl-unblock]');
    assert.ok(ubBtn);
    assert.match(ubBtn.dataset.plUnblock, /^__plb_\d+$/);
    assert.ok(root.querySelector('[data-pl-blocked]').textContent.includes('Bob'));

    // Phone-tier theme override + reset
    const packSel = root.querySelector('[data-pl-th="pack"]');
    packSel.value = PT.THEME_PACK_LIST[0].id;
    assert.equal(await UITH.handlePhoneLookChange(packSel, 'alice', IDX.api), true);
    assert.equal(IDX.api.getThemeModel('alice').layers.phone.pack, PT.THEME_PACK_LIST[0].id);

    const root2 = assertCleanHtml(UI.characterEditorHtml('alice', IDX.api, 'phone', { idSuffix: '-c1' }), 'char-phone-look-2');
    assert.equal(await UITH.handlePhoneLookClick(root2.querySelector('[data-pl-treset="pack"]'), 'alice', IDX.api), true);
    assert.equal(IDX.api.getThemeModel('alice').layers.phone.pack, undefined);

    // Open full Theme Studio callback
    let openedFor = '';
    await UITH.handlePhoneLookClick(root2.querySelector('[data-pl-act="open-studio"]'), 'alice', IDX.api, {
        onOpenThemeStudio: oid => { openedFor = oid; },
    });
    assert.equal(openedFor, 'alice');

    // homeLayout launcher + widget toggle + reset
    const lSel = root2.querySelector('[data-pl-home="launcher"]');
    lSel.value = 'list';
    assert.equal(await UITH.handlePhoneLookChange(lSel, 'alice', IDX.api), true);
    assert.equal(IDX.api.getHomeLayout('alice').launcher, 'list');

    const wid = PSH.WIDGET_IDS[0];
    const wChk = root2.querySelector(`[data-pl-widget="${wid}"]`);
    const nextW = !wChk.checked;
    wChk.checked = nextW;
    assert.equal(await UITH.handlePhoneLookChange(wChk, 'alice', IDX.api), true);
    assert.equal(IDX.api.getHomeLayout('alice').widgets.includes(wid), nextW);

    stCtx.callGenericPopup = async () => true;
    assert.equal(await UITH.handlePhoneLookClick(root2.querySelector('[data-pl-act="reset-home"]'), 'alice', IDX.api), true);
    assert.equal(IDX.api.getHomeLayout('alice')?.launcher || PSH.DEFAULT_LAUNCHER, PSH.DEFAULT_LAUNCHER);

    // deviceState: blank battery/signal does not coerce to 0, 3-state readReceipts, passcode change/clear while locked
    const batIn = root2.querySelector('[data-pl-dev="battery"]');
    batIn.value = '';
    assert.equal(await UITH.handlePhoneLookChange(batIn, 'alice', IDX.api), false);
    assert.equal(batIn.value, '73');
    batIn.value = 'bad';
    assert.equal(UITH.handlePhoneLookFocusOut(batIn, 'alice', IDX.api), true);
    assert.equal(batIn.value, '73');
    batIn.value = '42';
    await UITH.handlePhoneLookChange(batIn, 'alice', IDX.api);
    assert.equal(IDX.api.getDeviceState('alice').battery, 42);

    const rrSel = root2.querySelector('[data-pl-dev="readReceipts"]');
    for (const [val, exp] of [['off', false], ['on', true], ['', null]]) {
        rrSel.value = val;
        await UITH.handlePhoneLookChange(rrSel, 'alice', IDX.api);
        assert.equal(IDX.api.getDeviceState('alice').readReceipts, exp);
    }

    const pinIn = root2.querySelector('[data-pl-dev="passcode"]');
    pinIn.value = '9999';
    await UITH.handlePhoneLookChange(pinIn, 'alice', IDX.api);
    assert.equal(IDX.api.getDeviceState('alice').passcode, '9999');
    assert.equal(IDX.api.getDeviceState('alice').locked, true);
    pinIn.value = '';
    await UITH.handlePhoneLookChange(pinIn, 'alice', IDX.api);
    assert.equal(IDX.api.getDeviceState('alice').passcode, '');

    // Unblock via api.setContactBlocked leaves m.blocked untouched
    assert.equal(await UITH.handlePhoneLookClick(root2.querySelector('[data-pl-unblock]'), 'alice', IDX.api), true);
    assert.deepEqual(IDX.api.getDeviceState('alice').blocked, []);
    assert.deepEqual(m.blocked, ['deleted_char_xyz']);

    // Reset device state
    assert.equal(await UITH.handlePhoneLookClick(root2.querySelector('[data-pl-act="reset-device"]'), 'alice', IDX.api), true);
    assert.equal(IDX.api.getDeviceState('alice').damage, 'none');
    assert.equal(IDX.api.getDeviceState('alice').locked, false);
});

test('P6A.2: ui-settings phoneLook controls, SETTINGS_CATALOG chat/no-chat reachability, and live parseShortcut', async () => {
    const s = resetSt();
    const keys = ['phoneLook.externalFonts', 'phoneLook.sounds', 'phoneLook.popMode', 'phoneLook.shortcut'];

    for (const hasChat of [true, false]) {
        if (hasChat) makeChat();
        else IDX.state.memory.mem = null;
        const html = SETUI.displaySettingsHtml(s, IDX.api, { hasChat, idSuffix: hasChat ? '-c' : '-n' });
        const node = assertCleanHtml(html, `display-settings-${hasChat}`);
        assert.equal(node.querySelector('[data-s="phoneLook.textSize"]').value, '1.15');
        assert.equal(node.querySelector('[data-s="phoneLook.frost"]').value, '0.55');
        for (const k of keys) {
            assert.ok(node.querySelector(`[data-s="${k}"]`), `missing data-s="${k}" (hasChat=${hasChat})`);
            assert.ok(node.querySelector(`[data-sreset="${k}"]`), `missing data-sreset="${k}" (hasChat=${hasChat})`);
            const catEntry = STUDIO.SETTINGS_CATALOG.find(x => x.path === k);
            assert.ok(catEntry && catEntry.globalSub === 'display', `catalog entry missing globalSub for ${k}`);
            const hits = STUDIO.searchStudio(k, IDX.api, { hasChat });
            assert.ok(hits.some(h => h.path === k && h.sub === 'display'), `searchStudio missed ${k} (hasChat=${hasChat})`);
        }
        const tsHits = STUDIO.searchStudio('Theme Studio', IDX.api, { hasChat });
        const tsHit = tsHits.find(h => h.label === 'Theme Studio' && h.kind === 'setting');
        assert.ok(tsHit, `Theme Studio catalog entry missing (hasChat=${hasChat})`);
        assert.equal(tsHit.sub, hasChat ? 'themes' : 'display');
        if (!hasChat) assert.ok(node.querySelector(tsHit.selector), 'no-chat display renders Theme Studio selector');
    }

    // Live shortcut validation, clear, reset, and popMode
    const wrap = makeNode('div');
    wrap.innerHTML = SETUI.displaySettingsHtml(s, IDX.api, { hasChat: false, idSuffix: '-b' });
    let saves = 0;
    const popModes = [];
    const api = wrapApi({
        saveSettings: () => { saves++; },
        setPopMode: m => { popModes.push(m); s.phoneLook.popMode = m; return m; },
    });
    SETUI.bindSettingsEvents(wrap, api, { onSync: () => SETUI.syncSettingsContainer(wrap, api) });
    const scIn = wrap.querySelector('input[data-s="phoneLook.shortcut"]');
    const hint = wrap.querySelector('[data-shortcut-hint]');
    assert.equal(hint.getAttribute('data-shortcut-state'), 'empty');

    // Invalid input does not save and stays visible
    scIn.value = 'p';
    await scIn.dispatch('input');
    assert.equal(hint.getAttribute('data-shortcut-state'), 'invalid');
    assert.equal(scIn.getAttribute('aria-invalid'), 'true');
    assert.equal(saves, 0);
    assert.equal(s.phoneLook.shortcut, '');

    // Valid input saves and normalizes on change
    scIn.value = 'alt+p';
    await scIn.dispatch('change');
    assert.equal(hint.getAttribute('data-shortcut-state'), 'valid');
    assert.equal(scIn.getAttribute('aria-invalid'), 'false');
    assert.equal(s.phoneLook.shortcut, 'Alt+P');
    assert.equal(scIn.value, 'Alt+P');
    assert.equal(saves, 1);

    // Clear button
    await wrap.querySelector('[data-ui="clearshortcut"]').click();
    assert.equal(s.phoneLook.shortcut, '');
    assert.equal(scIn.value, '');
    assert.equal(hint.getAttribute('data-shortcut-state'), 'empty');

    // Reset button restores default from invalid text too
    scIn.value = 'bad';
    await scIn.dispatch('input');
    await wrap.querySelector('[data-sreset="phoneLook.shortcut"]').click();
    assert.equal(scIn.value, '');
    assert.equal(hint.getAttribute('data-shortcut-state'), 'empty');

    // popMode select
    const pmSel = wrap.querySelector('select[data-s="phoneLook.popMode"]');
    assert.deepEqual(pmSel.querySelectorAll('option').map(o => o.value), ['float', 'compact', 'docked']);
    pmSel.value = 'docked';
    await pmSel.dispatch('change');
    assert.deepEqual(popModes, ['docked']);
});

test('P6A.2: UI_MEDIA_KINDS has zero duplicates and clean icon/map labels', () => {
    const keys = UIIMG.UI_MEDIA_KINDS.map(([k]) => k);
    assert.equal(new Set(keys).size, keys.length, `duplicate keys in UI_MEDIA_KINDS: ${JSON.stringify(keys)}`);
    const map = Object.fromEntries(UIIMG.UI_MEDIA_KINDS);
    assert.equal(map.icon, 'Icon');
    assert.equal(map.map, 'Map');
    assert.equal(keys.at(-1), 'ignore', 'ignore stays last');
    for (const [k] of MEDIA.MEDIA_KINDS) assert.ok(keys.includes(k), `missing MEDIA_KINDS key ${k}`);
});

test('P6A.2: ui-assist skips customCss, passcode, shortcut, tld, iconImage, color, JSON/theme-pack, and omits passcode from formText', async () => {
    resetSt();
    makeChat();
    const seen = [];
    const api = wrapApi({
        assistField: async req => { seen.push(req); return 'Fresh bio'; },
    });
    const box = makeNode('div', { class: 'phx-cast-edit' });
    box.innerHTML = `
      <textarea class="text_pole" data-th-path="customCss" data-th-css="1">.a{color:red}</textarea>
      <textarea class="text_pole" name="customCss">.b{color:blue}</textarea>
      <textarea class="text_pole" data-s="theme.customCss">.c{color:green}</textarea>
      <textarea class="text_pole" data-libjson>{"a":1}</textarea>
      <textarea class="text_pole" data-theme-pack>{"pack":"noir"}</textarea>
      <input class="text_pole" type="text" data-assist="1" data-pl-dev="passcode" name="passcode" value="SECRET_PIN_7741">
      <input class="text_pole" type="text" data-assist="1" data-pl-dev="passcodeHint" value="SECRET_HINT_9921">
      <input class="text_pole" type="text" data-assist="1" name="passcodeHint" value="SECRET_HINT_NAME_11">
      <input class="text_pole" type="text" data-assist="1" data-s="device.passcodeHint" value="SECRET_HINT_DS_22">
      <input class="text_pole" type="text" data-assist="1" data-s="phoneLook.shortcut" name="shortcut" value="Alt+P">
      <input class="text_pole" type="text" data-assist="1" data-s="other.shortcut" value="Ctrl+K">
      <input class="text_pole" type="text" data-assist="1" name="shortcut" value="Alt+Q">
      <input class="text_pole" type="text" data-assist="1" data-th-path="tld" name="tld" value=".grid">
      <input class="text_pole" type="text" data-assist="1" data-s="theme.tld" value=".spire">
      <input class="text_pole" type="text" data-assist="1" name="tld" value=".arcane">
      <input class="text_pole" type="text" data-assist="1" data-th-path="appSkins.chats.iconImage" name="iconImage" value="img_1">
      <input class="text_pole" type="text" data-assist="1" data-s="theme.iconImage" value="img_ds_2">
      <input class="text_pole" type="text" data-assist="1" name="iconImage" value="img_nm_3">
      <input class="text_pole" type="text" data-assist="1" data-th-path="palette.bg" value="#abcdef">
      <input class="text_pole" type="text" data-assist="1" data-th-path="appSkins.chats.color" value="#fedcba">
      <input class="text_pole" type="text" data-assist="1" data-pl-th="palette.accent" value="#334455">
      <input class="text_pole" type="text" data-assist="1" data-th-hex="palette.accent" value="#123456">
      <input class="text_pole" type="color" data-assist="1" value="#123456">
      <div class="phx-theme-import-modal"><textarea class="text_pole">modal text</textarea></div>
      <textarea class="text_pole" data-f="bio">Friendly sailor</textarea>
    `;
    UIASSIST.enhanceAssist(box, api);
    const enhanced = box.querySelectorAll('[data-aienh="1"]');
    assert.equal(enhanced.length, 1, 'only the normal bio textarea should get AI assist');
    assert.equal(enhanced[0].dataset.f, 'bio');

    // Trigger generate on bio and verify passcode/hint/customCss/shortcut/iconImage/tld/color/modal are absent from formText
    const genBtn = box.querySelector('[data-ai="generate"]');
    await genBtn.click();
    await flush();
    assert.equal(seen.length, 1);
    assert.equal(enhanced[0].value, 'Fresh bio');
    const form = String(seen[0].form || '');
    for (const bad of [
        'SECRET_PIN_7741', 'SECRET_HINT_9921', 'SECRET_HINT_NAME_11', 'SECRET_HINT_DS_22',
        '.a{color:red}', '.b{color:blue}', '.c{color:green}',
        'Alt+P', 'Ctrl+K', 'Alt+Q', '.grid', '.spire', '.arcane',
        'img_1', 'img_ds_2', 'img_nm_3', '#abcdef', '#fedcba', '#334455', '#123456',
        'modal text', '{"pack":"noir"}',
    ]) {
        assert.ok(!form.includes(bad), `formText leaked excluded value: ${bad}`);
    }

    // T3: enhanceAssist on real characterEditorHtml(..., 'phone') and renderThemeStudio output
    IDX.api.setDeviceState('alice', { locked: true, passcode: 'PIN_8821', passcodeHint: 'HINT_8821' });
    await IDX.api.setThemeField('phone', 'palette.accent', '#22aa77', { ownerId: 'alice' });
    const ceBox = makeNode('div', { class: 'phx-cast-edit' });
    ceBox.innerHTML = UI.characterEditorHtml('alice', IDX.api, 'phone', { idSuffix: '-as' });
    UIASSIST.enhanceAssist(ceBox, api);
    assert.equal(ceBox.querySelectorAll('[data-phonelook] [data-aienh="1"]').length, 0, 'no Phone & Look control gets AI assist');
    const handleGen = ceBox.querySelector('[data-ai="generate"]');
    if (handleGen) {
        seen.length = 0;
        await handleGen.click();
        await flush();
        assert.equal(seen.length, 1);
        for (const bad of ['PIN_8821', 'HINT_8821', '#22aa77']) {
            assert.ok(!String(seen[0].form || '').includes(bad), `characterEditor formText leaked ${bad}`);
        }
    }

    const thBox = makeNode('div', { class: 'phx-cast-edit' });
    const thCtrl = UITH.renderThemeStudio(thBox, api, { idSuffix: '-as' });
    UIASSIST.enhanceAssist(thBox, api);
    assert.equal(thBox.querySelectorAll('[data-aienh="1"]').length, 0, 'no Theme Studio control gets AI assist');
    thCtrl.destroy();
});

test('P6A.2: ui-setup Step 5 zero-token Theme Pack picker (chat & card + needsForce) and ui-propose theme provider fields', async () => {
    resetSt();
    const m = makeChat();
    const saves = [];
    const layers = { global: {}, card: {}, chat: {}, phone: {} };
    const cardInfo = { available: true, kind: 'card', file: 'phonesim-card-story.json', loaded: true, hasTheme: true };
    let failCardOnce = true;
    const api = wrapApi({
        cardThemeInfo: () => cardInfo,
        getThemeModel: () => ({
            ownerId: '', layers, resolved: PT.resolveTheme(layers), cardInfo, apps: [], packs: PT.THEME_PACK_LIST,
        }),
        async setThemeField(sc, path, val, opts = {}) {
            saves.push({ sc, path, val, opts });
            if (sc === 'card' && failCardOnce && !opts.force) {
                failCardOnce = false;
                return { ok: false, unsupportedSchema: true, needsForce: true, error: 'Schema mismatch' };
            }
            layers[sc] = PT.mergeThemeLayer(layers[sc], PT.patchFromPath(path, val), { scope: sc });
            return { ok: true };
        },
        async resetThemeField(sc, path, opts = {}) {
            saves.push({ sc, path, val: null, opts });
            layers[sc] = {};
            return { ok: true };
        },
    });

    const packId = PT.THEME_PACK_LIST[1].id;
    let popupIdx = 0;
    stCtx.callGenericPopup = async (box, type) => {
        popupIdx++;
        if (popupIdx > 1) {
            assert.equal(type, stCtx.POPUP_TYPE.CONFIRM);
            return true; // confirm force overwrite
        }
        assertCleanTree(box, 'setup-step5');
        const packsBox = box.querySelector('[data-su-packs]');
        assert.ok(packsBox, 'Step 5 renders zero-token Theme Pack picker');
        assert.ok(packsBox.textContent.includes('0 AI tokens'));
        assert.equal(packsBox.querySelectorAll('[data-su-pack]').length, PT.THEME_PACK_LIST.length + 1);
        assert.equal(box.querySelector('[data-su-pack-target]').dataset.suPackTarget, 'chat');

        // Provider fields packHint, includeStyled, includeDeep rendered in Step 5
        assert.ok(box.querySelector('[data-prop-tp="packHint"]'));
        assert.ok(box.querySelector('[data-prop-tp="includeStyled"]'));
        assert.ok(box.querySelector('[data-prop-tp="includeDeep"]'));

        // Save to chat (0 AI calls — generateRaw throws if called)
        await box.querySelector(`[data-su-pack="${packId}"]`).click();
        assert.equal(saves.at(-1).sc, 'chat');
        assert.equal(saves.at(-1).val, packId);

        // Switch target to card and save (triggers needsForce confirm & retry)
        const tgt = box.querySelector('[data-su-target]');
        tgt.value = 'card';
        await tgt.dispatch('change');
        assert.equal(box.querySelector('[data-su-pack-target]').dataset.suPackTarget, 'card');
        await box.querySelector(`[data-su-pack="${packId}"]`).click();
        assert.equal(saves.at(-1).sc, 'card');
        assert.equal(saves.at(-1).opts.force, true);
        assert.equal(saves.at(-1).opts.expectedFile, 'phonesim-card-story.json');
        return true;
    };
    const outcome = await UISETUP.openStorySetup(api, { step: 'apps' });
    assert.ok(outcome.appliedSteps.includes('apps'));

    // ui-propose: createThemeProposeProvider parseItems renders & edits (including rgba palette item) and applies
    const provider = AIP.getThemeProposeProvider();
    assert.equal(provider.id, 'phonesim-theme');
    const items = provider.parseItems({
        theme: {
            pack: packId,
            palette: { accent: '#38bdf8', line: 'rgba(56, 189, 248, 0.35)' },
            radius: 10,
            carrier: 'SpireNet',
            variants: { news: PT.APP_VARIANTS.news[0] },
            terms: { chats: { placeholder: 'Transmit' } },
        },
    }, { m, opts: { target: 'chat' }, providerOpts: { includeStyled: true, includeDeep: true } });
    assert.ok(items.some(it => it.key === 'theme:palette.line' && it.type === 'text'));

    const proposal = { id: 'p-th-1', kind: 'appTheme', items };
    const rState = UIPROP.createReviewState(proposal, IDX.api, { prefix: 'phx-pt', dkeyPrefix: 'pt' });
    const revHtml = UIPROP.renderProposalReview(proposal, IDX.api, { state: rState });
    const revNode = assertCleanHtml(revHtml, 'theme-proposal-review');
    const alphaInputs = revNode.querySelectorAll('[data-pf-kind="colorhex"][data-pf-alpha="1"]');
    const alphaIn = alphaInputs.find(el => el.value === 'rgba(56, 189, 248, 0.35)');
    assert.ok(alphaIn, 'rgba palette item renders alpha color editor');
    const revCtrl = UIPROP.bindProposalReview(revNode, IDX.api, rState);
    alphaIn.value = 'rgba(56, 189, 248, 0.6)';
    await alphaIn.dispatch('change');
    revCtrl.destroy();

    const prepared = rState.drafts.map((d, i) => UIPF.prepareItemForApply(d, rState.origItems[i]));
    const applied = await provider.applyItems(prepared, { m, target: 'chat' });
    assert.equal(applied.ok, true);
    assert.equal(m.phoneTheme.palette.line, 'rgba(56, 189, 248, 0.6)');
    assert.equal(m.phoneTheme.carrier, 'SpireNet');
    assert.equal(m.phoneTheme.terms.chats.placeholder, 'Transmit');
});

test('P6A.2A T1: shared-scope global/card x-* filtering, chat-icon strip warning, global spoiler block, parent icon inherit & thumb fallback', async () => {
    resetSt();
    makeChat();
    IDX.state.media.items = [
        { assetId: 'img_00000011', kind: 'icon', bucket: 'ui', scope: 'library', folder: 'PhoneSim_library', key: 'PhoneSim_library/lib.png', url: '/user/images/PhoneSim_library/lib.png', label: 'Lib icon' },
        { assetId: 'img_00000012', kind: 'icon', bucket: 'ui', scope: 'chat', folder: 'PhoneSim_chat_1', key: 'PhoneSim_chat_1/loc.png', url: '/user/images/PhoneSim_chat_1/loc.png', label: 'Chat icon' },
    ];
    const resolveMedia = ref => IDX.state.media.items.find(x => x.assetId === ref || x.key === ref || x.url === ref) || null;
    const isChatIcon = ref => PT.isChatScopedIconImage(ref, { resolveAsset: resolveMedia });
    const layers = {
        global: { appSkins: { chats: { iconImage: 'img_00000011' } } },
        card: {},
        chat: {},
        phone: {},
    };
    const cardInfo = { available: true, kind: 'card', file: 'phonesim-card-t1.json', loaded: true, hasTheme: false };
    const api = wrapApi({
        cardThemeInfo: () => cardInfo,
        resolveIconImage: ref => resolveMedia(ref)?.url || '',
        getThemeModel: () => ({
            ownerId: '',
            layers,
            resolved: PT.resolveTheme(Object.assign({}, layers, { isChatIcon })),
            cardInfo,
            apps: [
                { id: 'chats', type: 'chats', label: 'Messages', icon: '💬', color: '#34c759' },
                { id: 'x-guild', type: 'custom', label: 'Guild', icon: '⚔️', color: '#6366f1' },
            ],
            packs: PT.THEME_PACK_LIST,
        }),
        async setThemeField(sc, path, val) {
            const warnings = [];
            layers[sc] = PT.mergeThemeLayer(layers[sc], PT.patchFromPath(path, val), { scope: sc, isChatIcon, warnings });
            return { ok: true, warnings };
        },
    });

    const host = makeNode('div');
    const ctrl = UITH.renderThemeStudio(host, api, { idSuffix: '-t1', themeScope: 'global' });
    assert.equal(host.querySelector('[data-th-app="x-guild"]'), null, 'x-* hidden on global');
    assert.ok(host.innerHTML.includes('shared Global layer'), 'global uses Global label for skipped custom apps');

    // Transparent PNG thumb hides fallback emoji until img error fires
    const icWrap = host.querySelector('[data-th-app-ic="chats"]');
    assert.ok(icWrap.classList.contains('has-img'));
    const fbSpan = icWrap.querySelector('[data-th-ic-fb]');
    assert.equal(fbSpan.hidden, true);
    const imgEl = icWrap.querySelector('img');
    await imgEl.dispatch('error');
    assert.equal(imgEl.style.display, 'none');
    assert.equal(icWrap.classList.contains('has-img'), false);
    assert.equal(fbSpan.hidden, false);

    // Card scope: x-* hidden, parent icon shows Inherit option, chat-scoped icon warns & strips
    await host.querySelector('[data-th-scope="card"]').click();
    assert.equal(host.querySelector('[data-th-app="x-guild"]'), null, 'x-* hidden on card');
    assert.ok(host.innerHTML.includes('shared This card layer'));
    const cardSel = host.querySelector('[data-th-icon-sel="chats"]');
    assert.ok(cardSel.querySelectorAll('option')[0].textContent.includes('Inherit'), 'parent iconImage labels empty option Inherit');
    const urlIn = host.querySelector('[data-th-icon-url="chats"]');
    urlIn.value = 'PhoneSim_chat_1/loc.png';
    await urlIn.dispatch('input');
    assert.equal(host.querySelector('[data-th-icon-warn="chats"]').hidden, false);
    assert.ok(host.querySelector('[data-th-icon-warn="chats"]').textContent.includes('stripped when saving to This card'));
    await urlIn.dispatch('change');
    assert.equal(layers.card.appSkins?.chats?.iconImage, undefined);
    assert.equal(host.querySelector('[data-th-icon-warn="chats"]').hidden, false);

    // Chat scope: x-* visible
    await host.querySelector('[data-th-scope="chat"]').click();
    assert.ok(host.querySelector('[data-th-app="x-guild"]'), 'x-* visible on chat');
    ctrl.destroy();

    // Real IDX.api global scope spoiler-block feedback
    const rHost = makeNode('div');
    const rCtrl = UITH.renderThemeStudio(rHost, IDX.api, { idSuffix: '-t1r', themeScope: 'global' });
    const carIn = rHost.querySelector('[data-th-path="carrier"]');
    carIn.value = 'Aurelia Vance Net';
    await carIn.dispatch('change');
    const errNotice = rHost.querySelector('[data-th-notice="error"]');
    assert.ok(errNotice && errNotice.getAttribute('role') === 'alert');
    assert.ok(errNotice.textContent.includes('Spoiler blocked'));
    assert.equal(IDX.rawSettings().phoneTheme?.carrier, undefined);
    rCtrl.destroy();
});

test('P6A.2A T2: live-preview spoiler redaction, gLen, isolation, toPreviewIconUrl, phoneLook refresh, and listener cleanup', async () => {
    const s = resetSt();
    const m = makeChat();
    m.clock.dateText = 'Aurelia_Vance%20Day';
    m.cast.alice.secret.names.push('Zeph');
    const chatLayer = {
        carrier: 'Aurelia Vance',
        signalLabel: 'Zeph',
        tld: '.zeph',
        currency: 'Zeph',
        era: 'Aurelia_Vance',
        weekdays: ['Aurelia', 'Vance', '', '', '', '', ''],
        months: ['obsidian_harbor_syndicate_boss', '', '', '', '', '', '', '', '', '', '', ''],
        terms: { chats: { encrypted: 'Aurelia Vance lock', placeholder: 'Ask Zeph' }, news: { breaking: 'Zeph' } },
        appSkins: { chats: { label: 'Aurelia Vance' } },
        customCss: '.qt-bubble::after { content: "Aurelia Vance"; }',
    };
    const origResolved = PT.resolveTheme({ chat: chatLayer });
    assert.equal(origResolved.surfaceOverridden, false);
    const builds = [];
    let throwBuild = false;
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBASc4yAAAAABJRU5ErkJggg==';
    const origLoc = globalThis.location;
    globalThis.location = { origin: 'http://127.0.0.1:8000' };
    try {
        const api = wrapApi({
            getThemeModel: () => ({
                ownerId: '',
                layers: { global: { carrier: 'GlobalOnly' }, card: { carrier: 'CardOnly' }, chat: chatLayer, phone: {} },
                resolved: origResolved,
                cardInfo: { available: true, kind: 'card', file: 'phonesim-card-t2.json', loaded: true, hasTheme: true },
                apps: [
                    { id: 'chats', type: 'chats', label: 'Aurelia Vance', icon: 'Zeph', color: '#34c759', base: { label: 'Aurelia Vance', icon: 'Aurelia Vance', color: '#34c759' } },
                    { id: 'news', type: 'news', label: 'News', icon: '📰🚀', color: '#0ea5e9', base: { label: 'News', icon: '📰🚀', color: '#0ea5e9' } },
                ],
                worldDesign: { source: 'ai', palette: { accent: '#ff00aa' } },
                hasWorldDesign: true,
                packs: PT.THEME_PACK_LIST,
            }),
            resolveIconImage: ref => (ref === 'img_data' ? tinyPng : 'http://127.0.0.1:8000/user/images/PhoneSim_library/a.png'),
            buildThemePreviewDoc(arg) {
                if (throwBuild) throw new Error('preview boom');
                builds.push(arg);
                return PT.buildThemePreviewDoc(arg);
            },
        });
        const host = makeNode('div');
        const ctrl = UITH.renderThemeStudio(host, api, { idSuffix: '-t2', themeScope: 'chat' });
        assert.equal(host.querySelector('[data-th-gcount="chats"]').textContent, `(0/${PT.APP_LABEL_MAX})`, 'redacted label leaks no grapheme length');
        assert.equal(host.querySelector('[data-th-path="appSkins.chats.icon"]').placeholder, '📱', 'spoiler base icon redacted');
        assert.equal(host.querySelector('[data-th-path="appSkins.news.icon"]').placeholder, '📰', 'base icon sliced to 1 grapheme');

        for (const scr of ['home', 'chat', 'news', 'social', 'jobs', 'work']) {
            await host.querySelector(`[data-th-screen="${scr}"]`).click();
            const srcdoc = host.querySelector('[data-th-preview-frame]').srcdoc;
            for (const leak of ['Aurelia', 'Vance', 'Zeph', 'zeph', 'obsidian_harbor']) {
                assert.ok(!srcdoc.includes(leak), `preview screen ${scr} leaked "${leak}"`);
            }
            assert.ok(srcdoc.includes('data-themed="0"'), `redacted preview must remain trusted resolveTheme output and keep surfaceOverridden=false on ${scr}`);
        }
        assert.equal(origResolved.theme.carrier, 'Aurelia Vance', 'must not mutate lastModel.resolved.theme');
        assert.equal(builds.at(-1).sample?.clock?.dateText, undefined, 'dateText with Aurelia_Vance%20 omitted');

        // toPreviewIconUrl strips matching location.origin and keeps data: URIs
        assert.equal(builds.at(-1).resolveIcon('PhoneSim_library/a.png'), '/user/images/PhoneSim_library/a.png');
        assert.equal(builds.at(-1).resolveIcon('img_data'), tinyPng);
        const nonDataDoc = PT.buildThemePreviewDoc({
            theme: PT.resolveTheme({ chat: { appSkins: { chats: { iconImage: '/user/images/PhoneSim_library/a.png' } } } }),
            resolveIcon: builds.at(-1).resolveIcon,
        });
        assert.ok(!nonDataDoc.includes('<img '), 'non-data icon omitted in favor of emoji fallback under img-src data:');
        const dataDoc = PT.buildThemePreviewDoc({
            theme: PT.resolveTheme({ chat: { appSkins: { chats: { iconImage: tinyPng } } } }),
            resolveIcon: () => tinyPng,
        });
        assert.ok(dataDoc.includes('data:image/png;base64,'), 'data: raster icon renders in preview');

        // Global/card preview isolation omits chat & worldDesign
        await host.querySelector('[data-th-scope="global"]').click();
        assert.equal(builds.at(-1).theme.theme.carrier, 'GlobalOnly');
        assert.notEqual(builds.at(-1).theme.theme.palette.accent, '#ff00aa');
        await host.querySelector('[data-th-scope="card"]').click();
        assert.equal(builds.at(-1).theme.theme.carrier, 'CardOnly');
        assert.notEqual(builds.at(-1).theme.theme.palette.accent, '#ff00aa');

        // buildThemePreviewDoc throw is caught and clears srcdoc
        throwBuild = true;
        assert.doesNotThrow(() => ctrl.refreshPreview());
        assert.equal(host.querySelector('[data-th-preview-frame]').srcdoc, '');
        ctrl.destroy();
    } finally {
        if (origLoc === undefined) delete globalThis.location;
        else globalThis.location = origLoc;
    }

    // 2B L10: refreshPreview() picks up phoneLook.* changes in no-chat mode without redrawing
    IDX.state.memory.mem = null;
    IDX.state.chatEpoch++;
    s.phoneLook.textSize = 1.0;
    const ncHost = makeNode('div');
    const ncCtrl = UITH.renderThemeStudio(ncHost, IDX.api, { idSuffix: '-t2nc' });
    const beforeDoc = ncHost.querySelector('[data-th-preview-frame]').srcdoc;
    const carNode = ncHost.querySelector('[data-th-path="carrier"]');
    s.phoneLook.textSize = 1.6;
    ncCtrl.refreshPreview();
    const afterDoc = ncHost.querySelector('[data-th-preview-frame]').srcdoc;
    assert.notEqual(afterDoc, beforeDoc, 'refreshPreview reflects updated phoneLook.textSize');
    assert.equal(ncHost.querySelector('[data-th-path="carrier"]'), carNode, 'refreshPreview preserves editor DOM');
    ncCtrl.destroy();

    // Listener cleanup, no duplicate binding on remount, and caller-owned bindTooltips/bindDetailsMemory preserved
    const sharedHost = makeNode('div');
    const callerMap = new Map();
    const callerTips = UIH.bindTooltips(sharedHost);
    const callerDetails = UIH.bindDetailsMemory(sharedHost, callerMap);
    const evTypes = ['input', 'focusout', 'change', 'click', 'error', 'pointerdown', 'mousedown', 'pointerup', 'pointercancel', 'mouseup', 'toggle', 'mouseover'];
    const snapCounts = () => Object.fromEntries(evTypes.map(t => [t, sharedHost._listenerEntries(t).length]));
    const baseCounts = snapCounts();
    assert.ok(baseCounts.toggle >= 1, 'caller details listener attached');
    const c1 = UITH.renderThemeStudio(sharedHost, IDX.api, { idSuffix: '-t2l' });
    const mountedCounts = snapCounts();
    const c2 = UITH.renderThemeStudio(sharedHost, IDX.api, { idSuffix: '-t2l' });
    assert.deepEqual(snapCounts(), mountedCounts, 'remount must not duplicate listeners');
    c1.destroy(); // already disposed; must not hurt c2
    assert.deepEqual(snapCounts(), mountedCounts, 'stale destroy must not remove remounted listeners');
    c2.destroy();
    assert.deepEqual(snapCounts(), baseCounts, 'destroy restores exact caller-owned listeners');
    assert.equal(callerDetails.map, callerMap, 'caller details map untouched');
    callerTips.destroy();
    callerDetails.destroy();
});

test('P6A.2A T3: listUiIconAssets & resolveIconWithApi strict ui-bucket, pictureGate, revealState, metadata & fallback checks', async () => {
    resetSt();
    const m = makeChat();
    const mk = (id, extra = {}) => Object.assign({
        assetId: id,
        kind: 'icon',
        bucket: 'ui',
        scope: 'library',
        folder: 'PhoneSim_library',
        file: `${id}.png`,
        key: `PhoneSim_library/${id}.png`,
        url: `/user/images/PhoneSim_library/${id}.png`,
        label: `Ok ${id}`,
    }, extra);
    const psLocked = mk('img_00000109', { file: '_ui__pslock.png', key: 'PhoneSim_library/_ui__pslock.png', url: '/user/images/PhoneSim_library/_ui__pslock.png' });
    const psHeld = mk('img_00000110');
    const nonUrlKey = { kind: 'icon', bucket: 'ui', scope: 'library', folder: 'PhoneSim_library', key: 'not a valid ref!@#', url: '/user/images/PhoneSim_library/fallback_ok.png', label: 'Fallback URL' };
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBASc4yAAAAABJRU5ErkJggg==';
    const items = [
        mk('img_00000100', { label: 'Valid Icon' }),
        mk('img_00000101', { hidden: true }),
        mk('img_00000102', { ignore: true }),
        mk('img_00000103', { circuit: 'other' }),
        mk('img_00000104', { notHere: true }),
        mk('img_00000105', { dupOf: 'img_00000100' }),
        mk('img_00000106', { src: 'sprite' }),
        mk('img_00000107', { bucket: 'evt', kind: 'icon' }),
        mk('img_00000108', { bucket: 'char', kind: 'icon' }),
        psLocked,
        psHeld,
        mk('img_00000111', { file: '_ui__locked.png', key: 'PhoneSim_library/_ui__locked.png', url: '/user/images/PhoneSim_library/_ui__locked.png', revealState: 'locked' }),
        mk('img_00000112', { file: '_ui__held.png', key: 'PhoneSim_library/_ui__held.png', url: '/user/images/PhoneSim_library/_ui__held.png', revealState: 'held' }),
        mk('img_00000113', { defaultRevealState: 'held' }),
        mk('img_00000114', { role: 'event' }),
        mk('img_00000115', { never: ['alice'] }),
        mk('img_00000116', { narrativeNote: 'Belongs to Aurelia Vance' }),
        mk('img_00000117', { tags: ['crest', 'obsidian_harbor_syndicate_boss'] }),
        mk('img_00000118', { id: 'aurelia_vance_id' }),
        mk('img_00000119', { virtualPath: '/ui/Aurelia_Vance/pin.png' }),
        mk('img_00000120', { label: '50% off', url: '/user/images/PhoneSim_library/%41urelia%20Vance.png' }),
        mk('img_00000121', { desc: '50% badge', key: 'PhoneSim_library/obsidian%5Fharbor%5Fsyndicate%5Fboss.png' }),
        mk('img_00000122', { subjects: ['ch_deadbeef0000'], subjectIds: ['ghost'] }),
        mk('img_00000123', { url: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', key: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }),
        mk('img_00000124', { bucket: '', kind: 'icon', label: 'Inferred UI' }),
        nonUrlKey,
    ];
    IDX.state.media.items = items;
    for (const it of items) {
        if (it.key) IDX.state.media.byKey.set(it.key, it);
        if (it.assetId && IDX.state.media.byId instanceof Map) IDX.state.media.byId.set(it.assetId, it);
    }
    m.photoState = m.photoState || {};
    m.photoState[AM.photoStateKey(psLocked)] = { revealState: 'locked' };
    m.photoState[AM.photoStateKey(psHeld)] = { revealState: 'held' };

    // Real IDX.api (resolveIconImage + pictureVisible + pictureGate)
    const pub = UITH.listUiIconAssets(IDX.api, { viewer: null });
    assert.deepEqual(pub.map(x => x.ref).sort(), [
        '/user/images/PhoneSim_library/fallback_ok.png',
        'img_00000100',
        'img_00000124',
    ].sort());

    // Viewer 'bob' may see img_00000115 (never: ['alice']); viewer 'alice' may not
    const forBob = UITH.listUiIconAssets(IDX.api, { viewer: 'bob' }).map(x => x.ref);
    assert.ok(forBob.includes('img_00000115'));
    const forAlice = UITH.listUiIconAssets(IDX.api, { viewer: 'alice' }).map(x => x.ref);
    assert.ok(!forAlice.includes('img_00000115'));

    // Fallback when resolveIconImage, pictureVisible, and pictureGate are all absent
    const bareApi = { state: IDX.state, S: () => IDX.S() };
    const barePub = UITH.listUiIconAssets(bareApi, { viewer: null });
    assert.deepEqual(barePub.map(x => x.ref).sort(), [
        '/user/images/PhoneSim_library/fallback_ok.png',
        'img_00000100',
        'img_00000124',
    ].sort());

    // Redirected URL spoiler & safeImgUrl.redacted blocked; data:image/png not spoiler-scanned; customOptLabel scrubbed
    const s = IDX.S();
    s.ai.customKey = 'sk-secret-token-9876543210abcdef';
    m.cast.alice.secret.names.push('iVBORw0KGgo');
    const redirApi = wrapApi({
        resolveIconImage: ref => {
            if (ref === 'img_00000100') return '/user/images/PhoneSim_library/Aurelia_Vance_redir.png';
            if (ref.startsWith('data:image/')) return ref;
            return '/user/images/PhoneSim_library/safe.png';
        },
        getThemeModel: () => ({
            ownerId: '',
            layers: {
                global: {}, card: {},
                chat: {
                    appSkins: {
                        chats: { iconImage: 'img_00000100' },
                        contacts: { iconImage: tinyPng },
                        phxsettings: { iconImage: `/user/images/PhoneSim_library/ic.png?key=${s.ai.customKey}` },
                    },
                },
                phone: {},
            },
            resolved: PT.resolveTheme({}),
            cardInfo: { available: false },
            apps: [],
            packs: PT.THEME_PACK_LIST,
        }),
    });
    const host = makeNode('div');
    const ctrl = UITH.renderThemeStudio(host, redirApi, { idSuffix: '-t3' });
    assert.equal(host.querySelector('[data-th-app-ic="chats"] img'), null, 'redirected spoiler URL blocked');
    assert.ok(host.querySelector('[data-th-app-ic="contacts"] img'), 'data:image/png skips base64 spoiler scan');
    assert.equal(host.querySelector('[data-th-icon-url="contacts"]').dataset.thRedacted, undefined);
    const setOpts = host.querySelector('[data-th-icon-sel="phxsettings"]').querySelectorAll('option').map(o => o.textContent).join(' ');
    assert.ok(!setOpts.includes(s.ai.customKey), 'customOptLabel scrubs credentials');
    ctrl.destroy();
});

test('P6A.2A T4: corrupt isRead, isDelete copy, 502/503, cardFile/owner drift, expectedFile, undo-copy, ai-theme, M8 & busyAction', async () => {
    resetSt();
    makeChat();
    let cardInfo = { available: true, kind: 'card', file: 'phonesim-card-t4.json', loaded: true, hasTheme: true };
    const seenOpts = [];
    const popups = [];
    let reloadRes = { ok: false, corrupt: true, needsForce: true, error: 'Corrupt JSON' };
    let copyRes = { ok: false, corrupt: true, needsForce: true, error: 'Corrupt JSON' };
    let deleteRes = { ok: false, corrupt: true, needsForce: true, error: 'Corrupt JSON' };
    let promoteRes = { ok: false, status: 502, needsForce: true, error: 'Bad gateway' };
    let resetRes = { ok: false, status: 503, needsForce: true, error: 'Unavailable' };

    const api = wrapApi({
        cardThemeInfo: () => cardInfo,
        getThemeModel: () => ({
            ownerId: '',
            layers: { global: {}, card: { carrier: 'C' }, chat: { carrier: 'H' }, phone: {} },
            resolved: PT.resolveTheme({ card: { carrier: 'C' }, chat: { carrier: 'H' } }),
            cardInfo, apps: [], packs: PT.THEME_PACK_LIST,
        }),
        readActiveCardTheme: async opts => { seenOpts.push(['reload', opts]); return reloadRes; },
        copyCardThemeToChat: async opts => { seenOpts.push(['copy', opts]); return copyRes; },
        deleteActiveCardTheme: async opts => { seenOpts.push(['delete', opts]); return opts.force ? { ok: true } : deleteRes; },
        promoteChatThemeToCard: async opts => { seenOpts.push(['promote', opts]); return promoteRes; },
        resetThemeLayer: async (sc, opts) => { seenOpts.push(['reset', sc, opts]); return opts.force ? { ok: true } : resetRes; },
    });
    stCtx.callGenericPopup = async (content, _t, _i, opts) => { popups.push({ content: String(content), opts }); return true; };

    const host = makeNode('div');
    const ctrl = UITH.renderThemeStudio(host, api, { idSuffix: '-t4', themeScope: 'card' });

    // Corrupt isRead must NOT prompt force retry
    await host.querySelector('[data-th-act="reload-card"]').click();
    await host.querySelector('[data-th-act="copy-card"]').click();
    assert.equal(popups.length, 0, 'corrupt read must skip force prompt');
    assert.equal(seenOpts.filter(x => x[0] === 'copy')[0][1].expectedFile, 'phonesim-card-t4.json');

    // 502 & 503 must NOT prompt force retry; expectedFile passed
    await host.querySelector('[data-th-act="promote"]').click();
    assert.equal(popups.length, 0, 'HTTP 502 must not prompt force');
    assert.equal(seenOpts.find(x => x[0] === 'promote')[1].expectedFile, 'phonesim-card-t4.json');
    await host.querySelector('[data-th-act="reset-layer"]').click();
    assert.equal(popups.length, 1, 'only pre-confirm, no force prompt on HTTP 503');
    assert.equal(seenOpts.find(x => x[0] === 'reset')[2].expectedFile, 'phonesim-card-t4.json');

    // isDelete wording & no "the saved This card theme file"
    popups.length = 0;
    await host.querySelector('[data-th-act="delete-card"]').click();
    assert.equal(popups.length, 2);
    assert.ok(popups[0].content.includes('the saved <b>card</b> theme file'));
    assert.ok(!popups[0].content.includes('This card'));
    assert.equal(popups[1].opts.okButton, 'Delete anyway');
    assert.ok(popups[1].content.includes('Delete the saved card theme file anyway?'));

    // cardFile change '' -> 'other.json' during confirmDialog aborts
    cardInfo = { available: true, kind: 'card', file: '', loaded: true, hasTheme: true };
    ctrl.redraw();
    const beforeDel = seenOpts.length;
    stCtx.callGenericPopup = async () => {
        cardInfo = { available: true, kind: 'card', file: 'phonesim-card-other.json', loaded: true, hasTheme: true };
        return true;
    };
    await host.querySelector('[data-th-act="delete-card"]').click();
    assert.equal(seenOpts.length, beforeDel, 'cardFile drift from empty string must abort');
    ctrl.redraw();

    // undo-copy: ok, fail without error, and throw (button removed on failure, draft cleared on ok)
    cardInfo = { available: true, kind: 'card', file: 'phonesim-card-t4.json', loaded: true, hasTheme: true };
    ctrl.redraw();
    let undoCalls = 0;
    copyRes = { ok: true, undo: () => { undoCalls++; return { ok: true }; } };
    await host.querySelector('[data-th-act="copy-card"]').click();
    const carIn = host.querySelector('[data-th-path="carrier"]');
    carIn.value = 'DraftBeforeUndo';
    await carIn.dispatch('input');
    await host.querySelector('[data-th-act="undo-copy"]').click();
    assert.equal(undoCalls, 1);
    assert.equal(host.querySelector('[data-th-act="undo-copy"]'), null);
    assert.equal(host.querySelector('[data-th-path="carrier"]').value, 'C', 'undo-copy clears draft');

    copyRes = { ok: true, undo: () => ({ ok: false }) };
    await host.querySelector('[data-th-act="copy-card"]').click();
    toasts.length = 0;
    await host.querySelector('[data-th-act="undo-copy"]').click();
    assert.equal(host.querySelector('[data-th-act="undo-copy"]'), null, 'dead undo-copy button removed on fail');
    assert.ok(toasts.some(t => t.level === 'warning' && /Could not undo/i.test(t.msg)));

    copyRes = { ok: true, undo: () => { throw new Error('undo exploded'); } };
    await host.querySelector('[data-th-act="copy-card"]').click();
    toasts.length = 0;
    await host.querySelector('[data-th-act="undo-copy"]').click();
    assert.equal(host.querySelector('[data-th-act="undo-copy"]'), null);
    assert.ok(toasts.some(t => t.level === 'warning' && /undo exploded/i.test(t.msg)));

    // Cancelled confirm after mid-await draw re-enables toolbar buttons
    stCtx.callGenericPopup = async () => { ctrl.redraw(); return false; };
    await host.querySelector('[data-th-act="reset-layer"]').click();
    assert.equal(host.querySelector('[data-th-act="reset-layer"]').disabled, false);
    assert.equal(host.querySelector('[data-th-act="promote"]').disabled, false);
    ctrl.destroy();

    // Un-overridden copyCardThemeToChat forwards force:true without calling readActiveCardTheme twice
    resetSt();
    const m2 = makeChat();
    const cardFile = IDX.api.cardThemeInfo().file;
    const futurePayload = { schema: 'phonesim.theme/v99', carrier: 'FutureCard' };
    setFetch(async url => {
        if (String(url).includes(encodeURIComponent(cardFile)) || String(url).includes(cardFile)) {
            return { ok: true, status: 200, text: async () => JSON.stringify(futurePayload), json: async () => futurePayload };
        }
        return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
    });
    let preReads = 0;
    let forcePopups = 0;
    const unOvApi = wrapApi({
        readActiveCardTheme: async opts => { preReads++; return IDX.api.readActiveCardTheme(opts); },
    });
    stCtx.callGenericPopup = async () => { forcePopups++; return true; };
    const uHost = makeNode('div');
    const uCtrl = UITH.renderThemeStudio(uHost, unOvApi, { idSuffix: '-t4u' });
    await uHost.querySelector('[data-th-act="copy-card"]').click();
    assert.equal(preReads, 0, 'no redundant UI pre-read workaround on copyCardThemeToChat');
    assert.equal(forcePopups, 1, 'unsupported schema prompted force confirm once');
    assert.equal(m2.phoneTheme?.carrier, 'FutureCard');
    uCtrl.destroy();

    // M8: plain-object api uses cheap cardThemeInfo() instead of getThemeModel('') during opAlive()
    let modelCalls = 0;
    let infoCalls = 0;
    const plainApi = {
        state: IDX.state,
        S: () => IDX.S(),
        cardThemeInfo: () => { infoCalls++; return cardInfo; },
        getThemeModel: () => {
            modelCalls++;
            return { ownerId: '', layers: { global: {}, card: {}, chat: { carrier: 'A' }, phone: {} }, resolved: PT.resolveTheme({ chat: { carrier: 'A' } }), cardInfo, apps: [], packs: PT.THEME_PACK_LIST };
        },
        promoteChatThemeToCard: async () => ({ ok: true }),
    };
    const pHost = makeNode('div');
    const pCtrl = UITH.renderThemeStudio(pHost, plainApi, { idSuffix: '-t4p' });
    assert.equal(modelCalls, 1);
    await pHost.querySelector('[data-th-act="promote"]').click();
    assert.equal(modelCalls, 2, 'only initial draw + post-op draw call getThemeModel');
    assert.ok(infoCalls >= 2, 'opAlive uses cheap cardThemeInfo');
    pCtrl.destroy();

    // ai-theme: cancel skips redraw & keeps draft; apply refreshes; error toasts; card unavailable -> chat; missing themeAppsAI
    resetSt();
    makeChat();
    let aiChanges = 0;
    let aiResult = { ok: true, applied: false, undone: false };
    const aiTargets = [];
    const aiApi = wrapApi({
        cardThemeInfo: () => ({ available: false }),
        getThemeModel: () => ({ ownerId: '', layers: { global: {}, card: {}, chat: {}, phone: {} }, resolved: PT.resolveTheme({}), cardInfo: { available: false }, apps: [], packs: PT.THEME_PACK_LIST }),
    });
    const aiHost = makeNode('div');
    const aiCtrl = UITH.renderThemeStudio(aiHost, aiApi, { idSuffix: '-t4a' }, {
        onThemeChange: () => { aiChanges++; },
        onAiTheme: async ({ target }) => {
            aiTargets.push(target);
            if (aiResult instanceof Error) throw aiResult;
            return aiResult;
        },
    });
    const draftNode = aiHost.querySelector('[data-th-path="carrier"]');
    draftNode.value = 'KeepMe';
    await draftNode.dispatch('input');
    aiHost.querySelector('[data-htarget]').value = 'card';
    await aiHost.querySelector('[data-th-act="ai-theme"]').click();
    assert.deepEqual(aiTargets, ['chat'], 'unavailable card target falls back to chat');
    assert.equal(aiChanges, 0, 'cancel must not call onThemeChange');
    assert.equal(aiHost.querySelector('[data-th-path="carrier"]'), draftNode, 'cancel must not redraw');
    aiResult = new Error('ai failed');
    await aiHost.querySelector('[data-th-act="ai-theme"]').click();
    assert.ok(toasts.some(t => t.level === 'error' && /ai failed/i.test(t.msg)));
    assert.equal(aiHost.querySelector('[data-th-act="ai-theme"]').disabled, false);
    aiResult = { ok: true, applied: true };
    await aiHost.querySelector('[data-th-act="ai-theme"]').click();
    assert.equal(aiChanges, 1);
    assert.equal(aiHost.querySelector('[data-th-path="carrier"]').value, '');
    aiCtrl.destroy();

    // Missing themeAppsAI and non-embedded vs embedded resetAppSkins gating (without overriding resetThemeLayer)
    let legacyResets = 0;
    let throwLegacy = false;
    const minApi = wrapApi({
        propose: null,
        themeAppsAI: null,
        resetAppSkins: async () => { legacyResets++; if (throwLegacy) throw new Error('legacy reset boom'); },
    });
    const mHost = makeNode('div');
    const mCtrl = UITH.renderThemeStudio(mHost, minApi, { idSuffix: '-t4m' });
    toasts.length = 0;
    await mHost.querySelector('[data-th-act="ai-theme"]').click();
    assert.ok(toasts.some(t => t.level === 'error' && /unavailable/i.test(t.msg)));
    stCtx.callGenericPopup = async () => true;
    await mHost.querySelector('[data-th-act="reset-layer"]').click();
    assert.equal(legacyResets, 0, 'resetAppSkins override ignored when not embeddedInApps');
    mCtrl.destroy();

    const eHost = makeNode('div');
    const eCtrl = UITH.renderThemeStudio(eHost, minApi, { idSuffix: '-t4e' }, { embeddedInApps: true });
    throwLegacy = true;
    toasts.length = 0;
    await eHost.querySelector('[data-th-act="reset-layer"]').click();
    assert.equal(legacyResets, 1, 'resetAppSkins override used when embeddedInApps');
    assert.ok(toasts.some(t => t.level === 'error' && /legacy reset boom/i.test(t.msg)));
    assert.equal(eHost.querySelector('[data-th-act="reset-layer"]').disabled, false);
    eCtrl.destroy();
});

test('P6A.2A T5: export edge cases (resolved/tooLarge/spoiler/throw/no-doc) & import hardening (pick-import/undo/scope/XSS/spoilers)', async () => {
    resetSt();
    const m = makeChat();
    const created = [];
    const revoked = [];
    const downloads = [];
    let throwClick = false;
    URL.createObjectURL = () => { const u = `blob:t5-${created.length + 1}`; created.push(u); return u; };
    URL.revokeObjectURL = u => { revoked.push(u); };
    docObj.createElement = tag => {
        const n = makeNode(tag);
        if (String(tag).toLowerCase() === 'a') {
            n.click = () => {
                if (throwClick) throw new Error('click blocked');
                downloads.push(n.download);
            };
        }
        return n;
    };

    let cardInfo = { available: true, kind: 'card', file: 'phonesim-card-t5.json', loaded: true, hasTheme: true, corrupt: true };
    let expRes = null;
    let inspOverride = null;
    const imports = [];
    let undoImportCalls = 0;
    const api = wrapApi({
        cardThemeInfo: () => cardInfo,
        getThemeModel: () => ({
            ownerId: '',
            layers: { global: {}, card: {}, chat: {}, phone: {} },
            resolved: PT.resolveTheme({}),
            cardInfo,
            apps: [{ id: 'aurelia-vance', type: 'custom', label: 'Safe', icon: '📱', color: '#333' }],
            packs: PT.THEME_PACK_LIST,
        }),
        exportThemePack: opts => (typeof expRes === 'function' ? expRes(opts) : expRes),
        inspectThemePack: (raw, opts) => (inspOverride ? inspOverride(raw, opts) : PT.inspectThemePack(raw, opts)),
        importThemePack: async (raw, opts) => {
            imports.push({ raw, opts });
            return { ok: true, undo: async () => { await Promise.resolve(); undoImportCalls++; return { ok: true }; } };
        },
    });

    const host = makeNode('div');
    const ctrl = UITH.renderThemeStudio(host, api, { idSuffix: '-t5' });
    // Displayed spoiler app.id redacted (M5)
    const appCode = host.querySelector('[data-th-app="aurelia-vance"] .phx-theme-app-title code');
    assert.ok(!appCode.textContent.includes('aurelia-vance'));

    // exportMode: resolved + >5 warnings toast
    const expSel = host.querySelector('[data-th-export-mode]');
    expSel.value = 'resolved';
    await expSel.dispatch('change');
    expRes = opts => ({ ok: true, json: JSON.stringify({ scope: opts.scope }), warnings: ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7'] });
    toasts.length = 0;
    await host.querySelector('[data-th-act="export"]').click();
    assert.deepEqual(downloads, ['phonesim-theme-resolved.json']);
    assert.ok(toasts.some(t => t.level === 'warning' && t.msg.includes('+2 more warning(s)')));

    // export tooLarge & spoiler
    expRes = { ok: false, tooLarge: true, error: 'Pack exceeds 256 KB.' };
    await host.querySelector('[data-th-act="export"]').click();
    assert.ok(host.querySelector('[data-th-notice="error"]').textContent.includes('Too large'));
    expRes = { ok: false, spoiler: true, error: 'Contains Aurelia Vance' };
    await host.querySelector('[data-th-act="export"]').click();
    assert.ok(host.querySelector('[data-th-notice="error"]').textContent.includes('Spoiler blocked'));
    assert.ok(!host.querySelector('[data-th-notice="error"]').textContent.includes('Aurelia Vance'));

    // link.click() throw revokes blob URL immediately
    expRes = { ok: true, json: '{}' };
    throwClick = true;
    await host.querySelector('[data-th-act="export"]').click();
    assert.ok(revoked.includes(created.at(-1)), 'blob URL revoked immediately on click throw');
    throwClick = false;

    // Missing doc.createElement does not create blob or toast success
    const savedCe = docObj.createElement;
    docObj.createElement = null;
    const beforeCreated = created.length;
    toasts.length = 0;
    await host.querySelector('[data-th-act="export"]').click();
    assert.equal(created.length, beforeCreated);
    assert.ok(!toasts.some(t => t.level === 'success'));
    docObj.createElement = savedCe;

    // Accessible pick-import button triggers hidden file input (not inside label)
    const pickBtn = host.querySelector('[data-th-act="pick-import"]');
    assert.ok(pickBtn && !pickBtn.closest('label'));
    const fi = host.querySelector('[data-th-import]');
    let fiClicked = 0;
    fi.click = () => { fiClicked++; };
    await pickBtn.click();
    assert.equal(fiClicked, 1);

    // fi.value cleared before await; file.text() fallback & multi-byte UTF-8 > MAX_THEME_PACK_BYTES
    const dRead = deferred();
    fi.value = 'C:\\fakepath\\pack.json';
    fi.files = [{ name: 'p.json', size: 10, text: () => dRead.promise }];
    const pImp = fi.dispatch('change');
    assert.equal(fi.value, '', 'file input value reset synchronously before await');
    dRead.resolve('{not json');
    let lastModal = null;
    stCtx.callGenericPopup = async (box, type) => { lastModal = { box, type }; return true; };
    await pImp;
    assert.equal(lastModal.type, stCtx.POPUP_TYPE.TEXT, 'malformed JSON shows error modal');
    assert.equal(imports.length, 0);

    // Multi-byte UTF-8 exceeding MAX_THEME_PACK_BYTES via arrayBuffer (even with spoofed small file.size)
    const bigMulti = 'é'.repeat(Math.floor(PT.MAX_THEME_PACK_BYTES / 2) + 10);
    fi.files = [makeFile(bigMulti, { size: 100 })];
    let popCount = 0;
    stCtx.callGenericPopup = async () => { popCount++; return true; };
    await fi.dispatch('change');
    assert.equal(popCount, 0);
    assert.ok(host.querySelector('[data-th-notice="error"]').textContent.includes('byte limit'));

    // { ok: true, pack: null } and throwing inspectThemePack
    inspOverride = () => ({ ok: true, pack: null });
    stCtx.callGenericPopup = async (box, type) => { lastModal = { box, type }; return true; };
    fi.files = [makeFile('{}')];
    await fi.dispatch('change');
    assert.equal(lastModal.type, stCtx.POPUP_TYPE.TEXT);
    assert.equal(imports.length, 0);

    inspOverride = () => { throw new Error('inspect crash'); };
    fi.files = [makeFile('{}')];
    await fi.dispatch('change');
    assert.equal(lastModal.type, stCtx.POPUP_TYPE.TEXT);
    assert.equal(imports.length, 0);
    inspOverride = null;

    // Spoiler keys, basePack, author/description XSS, and non-overlapping cssWarns vs iconWarns (N2)
    const prevHtml = UITH.renderImportPreviewHtml({
        ok: true,
        pack: {
            schema: PT.THEME_PACK_SCHEMA,
            name: 'Pack',
            author: '<script>alert(1)</script>',
            description: '<img src=x onerror=alert(2)>',
            theme: { appSkins: { 'aurelia-vance': { label: 'Hi' } }, terms: { chats: { 'aurelia-vance': 'X' } } },
        },
        summary: { basePack: 'aurelia-vance', fieldPaths: ['appSkins.aurelia-vance.label', 'terms.chats.aurelia-vance'] },
        warnings: ['Skipped icon image with url() mismatch.', 'Removed @import rule in CSS.'],
    }, { m });
    assert.ok(!prevHtml.includes('aurelia-vance'), 'spoiler keys and basePack redacted');
    assert.ok(!prevHtml.includes('<script>alert(1)') && !prevHtml.includes('<img src=x'));
    const prevNode = assertCleanHtml(prevHtml, 't5-import-preview');
    assert.equal(prevNode.querySelector('[data-th-imp-warn="icons"]').querySelectorAll('li').length, 1);
    assert.equal(prevNode.querySelector('[data-th-imp-warn="css"]').querySelectorAll('li').length, 1, 'iconWarn excluded from cssWarns');

    // Modal scope switch to card updates warning, captures in onClosing, passes expectedFile, and supports async Undo import
    const okPack = JSON.stringify({ schema: PT.THEME_PACK_SCHEMA, name: 'Clean', theme: { carrier: 'Spire' } });
    stCtx.callGenericPopup = async (box, _t, _i, opts) => {
        const sc = box.querySelector('[data-th-imp-scope]');
        sc.value = 'card';
        await sc.dispatch('change');
        const sw = box.querySelector('[data-th-imp-scope-warn]');
        assert.equal(sw.hidden, false);
        assert.ok(sw.textContent.includes('corrupt'));
        box.querySelector('[data-th-imp-replace]').checked = true;
        opts.onClosing();
        box.innerHTML = ''; // simulate popup DOM cleared after onClosing
        return true;
    };
    fi.files = [makeFile(okPack)];
    await fi.dispatch('change');
    assert.equal(imports.length, 1);
    assert.equal(imports[0].opts.scope, 'card');
    assert.equal(imports[0].opts.replace, true);
    assert.equal(imports[0].opts.expectedFile, 'phonesim-card-t5.json');
    await host.querySelector('[data-th-act="undo-import"]').click();
    assert.equal(undoImportCalls, 1);

    // Invalid/unavailable scope fails closed (no fallback to st.scope with replace:true)
    const fi2 = host.querySelector('[data-th-import]');
    stCtx.callGenericPopup = async box => {
        box.querySelector('[data-th-imp-scope]').value = 'bogus';
        box.querySelector('[data-th-imp-replace]').checked = true;
        return true;
    };
    fi2.files = [makeFile(okPack)];
    await fi2.dispatch('change');
    assert.equal(imports.length, 1);

    // Modal scope switch to phone succeeds when owner exists, fails closed when owner deleted mid-modal
    stCtx.callGenericPopup = async box => {
        box.querySelector('[data-th-imp-scope]').value = 'phone';
        return true;
    };
    fi2.files = [makeFile(okPack)];
    await fi2.dispatch('change');
    assert.equal(imports.length, 2);
    assert.equal(imports[1].opts.ownerId, 'bob');

    const fi3 = host.querySelector('[data-th-import]');
    stCtx.callGenericPopup = async box => {
        box.querySelector('[data-th-imp-scope]').value = 'phone';
        delete m.cast.bob;
        return true;
    };
    fi3.files = [makeFile(okPack)];
    await fi3.dispatch('change');
    assert.equal(imports.length, 2, 'deleted phone owner must cancel import');

    // Card drift '' -> 'other.json' during import modal cancels
    cardInfo = { available: false, file: '' };
    stCtx.callGenericPopup = async box => {
        cardInfo = { available: true, kind: 'card', file: 'phonesim-card-new.json', loaded: true, hasTheme: false };
        box.querySelector('[data-th-imp-scope]').value = 'card';
        return true;
    };
    fi3.files = [makeFile(okPack)];
    await fi3.dispatch('change');
    assert.equal(imports.length, 2, 'card file drift from empty string must cancel import');

    ctrl.destroy();
});

test('P6A.2A T6: hidden mystery owner, owner switch/fallback, N1 notes, overrideMeta & ARIA', async () => {
    resetSt();
    const m = makeChat();
    m.cast.ghost.hasPhone = true;
    m.phoneThemes = { bob: { carrier: 'BobNet', era: 'E1' } };
    const packA = PT.THEME_PACK_LIST[0].id;
    const packB = PT.THEME_PACK_LIST[1].id;
    const wd = { source: 'ai', palette: { accent: '#12ab34' } };
    const layers = {
        global: { customCss: '.qt-a { color: #111; }', carrier: 'G' },
        card: {},
        chat: { customCss: '.qt-b { color: #222; }' },
        phone: {},
    };
    let phoneWrites = 0;
    let usePack = false;
    let cardInfo = { available: true, kind: 'card', file: 'c.json', loaded: true, hasTheme: false };
    let forceNoWd = false;
    const api = wrapApi({
        cardThemeInfo: () => cardInfo,
        getThemeModel: ownerId => {
            const ch = usePack ? Object.assign({}, layers.chat, { pack: packB }) : layers.chat;
            const gl = usePack ? Object.assign({}, layers.global, { pack: packA }) : layers.global;
            const res = PT.resolveTheme({ global: gl, card: layers.card, chat: ch, phone: ownerId ? layers.phone : {}, worldDesign: forceNoWd ? null : wd });
            return {
                ownerId,
                layers: { global: gl, card: layers.card, chat: ch, phone: ownerId ? layers.phone : {} },
                resolved: res,
                cardInfo,
                worldDesign: wd,
                hasWorldDesign: !forceNoWd,
                apps: [],
                packs: PT.THEME_PACK_LIST,
            };
        },
        setThemeField: async sc => { if (sc === 'phone') phoneWrites++; return { ok: true }; },
    });

    // Explicit unavailable/hidden o.ownerId warns and switches from phone to chat
    const host = makeNode('div');
    const ctrl = UITH.renderThemeStudio(host, api, { idSuffix: '-t6' }, { scope: 'phone', ownerId: 'ghost' });
    assert.equal(host.querySelector('[data-theme-studio]').dataset.thActiveScope, 'chat');
    assert.ok(host.querySelector('[data-th-notice="warn"]').textContent.includes('unavailable'));
    assert.ok(!host.querySelector('[data-th-notice="warn"]').textContent.includes('ghost'));
    assert.ok(host.innerHTML.includes('World Design baseline'), 'shown on chat');
    assert.ok(host.querySelector('[data-th-scope="phone"]').textContent.includes('2'), 'scopeCounts.phone shown outside phone scope');

    // ARIA checks (L12)
    assert.equal(host.querySelector('[data-th-notice-slot]').getAttribute('aria-live'), 'polite');
    assert.equal(host.querySelector('[data-th-icon-warn="chats"]').getAttribute('aria-live'), 'polite');
    const cssTa = host.querySelector('[data-th-css]');
    const cssSt = host.querySelector('[data-th-css-status]');
    assert.equal(cssSt.getAttribute('aria-live'), 'polite');
    assert.equal(cssTa.getAttribute('aria-describedby'), cssSt.id);
    for (const ld of host.querySelectorAll('.phx-theme-legend .phx-theme-dot')) {
        assert.equal(ld.getAttribute('aria-hidden'), 'true');
    }

    // overrideMeta on global/card when worldDesign is active & stacked customCss
    await host.querySelector('[data-th-scope="global"]').click();
    assert.ok(!host.innerHTML.includes('World Design baseline'), 'hidden on global');
    const accDotG = host.querySelector('[data-th-dot="palette.accent"]');
    assert.equal(accDotG.dataset.thState, 'overridden');
    assert.equal(accDotG.getAttribute('role'), 'img');
    assert.equal(accDotG.textContent, '◆');
    const cssDotG = host.querySelector('[data-th-dot="customCss"]');
    assert.ok(cssDotG.getAttribute('title').includes('stacked with'));
    assert.equal(cssDotG.textContent, '◐');

    await host.querySelector('[data-th-scope="card"]').click();
    assert.ok(!host.innerHTML.includes('World Design baseline'), 'hidden on card');
    assert.equal(host.querySelector('[data-th-dot="palette.accent"]').dataset.thState, 'overridden');

    // Narrower chat pack marks pack-sourced fields overridden on global/card
    usePack = true;
    await host.querySelector('[data-th-scope="global"]').click();
    assert.equal(host.querySelector('[data-th-dot="palette.bg"]').dataset.thState, 'overridden');
    usePack = false;

    // hasWorldDesign: false respected even if m.worldDesign is set (L5)
    m.worldDesign = wd;
    forceNoWd = true;
    await host.querySelector('[data-th-scope="chat"]').click();
    assert.ok(!host.innerHTML.includes('World Design baseline'));
    delete m.worldDesign;
    forceNoWd = false;

    // Phone scope excludes hideFromMe mystery with hasPhone:true; owner switch & deleted owner fallback
    await host.querySelector('[data-th-scope="phone"]').click();
    const sel = host.querySelector('[data-th-owner]');
    assert.ok(!sel.querySelectorAll('option').some(o => o.textContent.includes('Nightcaller')));
    const aliceOpt = sel.querySelectorAll('option').find(o => o.textContent.includes('Alice'));
    const carIn = host.querySelector('[data-th-path="carrier"]');
    carIn.value = 'UnsavedBob';
    await carIn.dispatch('input');
    sel.value = aliceOpt.value;
    await sel.dispatch('change');
    assert.equal(host.querySelector('[data-th-path="carrier"]').value, 'G', 'owner switch clears draft');

    // Deleting active owner blocks write and clears draft on fallback
    const carIn2 = host.querySelector('[data-th-path="carrier"]');
    carIn2.value = 'UnsavedAlice';
    await carIn2.dispatch('input');
    delete m.cast.alice;
    await carIn2.dispatch('change');
    assert.equal(phoneWrites, 0, 'write to deleted phone owner blocked');
    assert.equal(host.querySelector('[data-th-path="carrier"]').value, 'G', 'fallback clears draft');

    // N1: hasChat && !cAvail && !owners.length shows both notes
    delete m.cast.bob;
    cardInfo = { available: false };
    ctrl.redraw();
    assert.ok(host.innerHTML.includes('No active card/group'));
    assert.ok(host.innerHTML.includes('No phone-owning characters yet'));
    ctrl.destroy();

    // isHere && winner === 'default' says "not active"
    resetSt();
    makeChat();
    const naApi = wrapApi({
        getThemeModel: () => ({
            ownerId: '',
            layers: { global: { carrier: 'Stripped' }, card: {}, chat: {}, phone: {} },
            resolved: PT.resolveTheme({}),
            cardInfo: { available: false }, apps: [], packs: PT.THEME_PACK_LIST,
        }),
    });
    const naHost = makeNode('div');
    const naCtrl = UITH.renderThemeStudio(naHost, naApi, { idSuffix: '-t6na', themeScope: 'global' });
    assert.ok(naHost.querySelector('[data-th-dot="carrier"]').getAttribute('title').includes('not active'));
    naCtrl.destroy();
});

test('P6A.2A T7: pack aria-pressed/focus-key, alpha hex, hsl, reverts, radius, calendar lists, CSS dedupe/dirty, serialized writes, app.id hygiene & mount IDs', async () => {
    resetSt();
    makeChat();
    const pack0 = PT.THEME_PACK_LIST[0].id;
    const pack1 = PT.THEME_PACK_LIST[1].id;
    const layers = {
        global: { pack: pack0 },
        card: {},
        chat: {
            palette: { line: 'rgba(10, 20, 30, 0.45)' },
            weekdays: ['Aurelia', 'Vance', 'Mid', '', '', '', ''],
            months: ['Aurelia Vance', 'Feb2', '', '', '', '', '', '', '', '', '', ''],
        },
        phone: {},
    };
    const writes = [];
    let gateWrite = null;
    const builds = [];
    const dirtyEvents = [];
    const api = wrapApi({
        getThemeModel: () => ({
            ownerId: '',
            layers,
            resolved: PT.resolveTheme(layers),
            cardInfo: { available: false },
            apps: [
                { id: 'toString', type: 'custom', label: 'Str', icon: '📄', color: '#333' },
                { id: 'valueOf', type: 'custom', label: 'Val', icon: '🔢', color: '#333' },
                { id: '__proto__', type: 'custom', label: 'Bad', icon: '💀', color: '#333' },
                { id: 'bad.dotted', type: 'custom', label: 'Dot', icon: '💀', color: '#333' },
            ],
            packs: PT.THEME_PACK_LIST,
        }),
        buildThemePreviewDoc(arg) { builds.push(arg); return PT.buildThemePreviewDoc(arg); },
        async setThemeField(sc, path, val) {
            writes.push(['set', sc, path, val]);
            if (gateWrite) await gateWrite(path, val);
            layers[sc] = PT.mergeThemeLayer(layers[sc], PT.patchFromPath(path, val), { scope: sc });
            return { ok: true };
        },
        async resetThemeField(sc, path) {
            writes.push(['reset', sc, path]);
            if (gateWrite) await gateWrite(path, null);
            layers[sc] = PT.mergeThemeLayer(layers[sc], PT.patchFromPath(path, null), { scope: sc });
            return { ok: true };
        },
    });

    const host = makeNode('div');
    const ctrl = UITH.renderThemeStudio(host, api, {
        idSuffix: '-t7',
        setDirty: (k, on) => dirtyEvents.push([k, on]),
    });
    assertCleanTree(host, 't7-studio');

    // app.id hygiene
    assert.ok(host.querySelector('[data-th-app="toString"]'));
    assert.ok(host.querySelector('[data-th-app="valueOf"]'));
    assert.equal(host.querySelector('[data-th-app="__proto__"]'), null);
    assert.equal(host.querySelector('[data-th-app="bad.dotted"]'), null);
    const tsIn = host.querySelector('[data-th-path="appSkins.toString.label"]');
    tsIn.value = 'Strings';
    await tsIn.dispatch('input');
    await tsIn.dispatch('change');
    assert.equal(layers.chat.appSkins.toString.label, 'Strings');

    // Pack role=group, data-focus-key, exclusive aria-pressed when inheriting parent pack
    assert.equal(host.querySelector('.phx-theme-packs').getAttribute('role'), 'group');
    const clearBtn = host.querySelector('[data-th-pack=""]');
    assert.equal(clearBtn.getAttribute('data-focus-key'), 'th-pack-clear');
    assert.equal(clearBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(host.querySelector(`[data-th-pack="${pack0}"]`).getAttribute('aria-pressed'), 'false');
    assert.ok(UITH.renderThemePackCardsHtml({ attr: 'data-su-pack' }).includes('data-focus-key="su-pack-clear"'));
    await host.querySelector(`[data-th-pack="${pack1}"]`).click();
    assert.equal(host.querySelector(`[data-th-pack="${pack1}"]`).getAttribute('aria-pressed'), 'true');
    assert.equal(host.querySelector('[data-th-pack=""]').getAttribute('aria-pressed'), 'false');
    await host.querySelector('[data-th-pack=""]').click();
    assert.equal(layers.chat.pack, undefined);

    // data-th-hex preserves alpha on rgba(...) and hsl(210deg, ...) works
    const lineHex = host.querySelector('[data-th-hex="palette.line"]');
    lineHex.value = '#ff0000';
    await lineHex.dispatch('input');
    assert.equal(host.querySelector('[data-th-path="palette.line"]').value, 'rgba(255, 0, 0, 0.45)');
    await lineHex.dispatch('change');
    assert.equal(layers.chat.palette.line, 'rgba(255, 0, 0, 0.45)');

    const accIn = host.querySelector('[data-th-path="palette.accent"]');
    accIn.value = 'hsl(210deg, 60%, 50%)';
    await accIn.dispatch('change');
    assert.equal(layers.chat.palette.accent, 'hsl(210deg, 60%, 50%)');

    // Invalid color, tld, iconImage revert without writing; tld maxlength=26
    const beforeInv = writes.length;
    const accBad = host.querySelector('[data-th-path="palette.accent"]');
    accBad.value = 'not-a-color';
    await accBad.dispatch('change');
    assert.equal(host.querySelector('[data-th-path="palette.accent"]').value, 'hsl(210deg, 60%, 50%)');
    const tldIn = host.querySelector('[data-th-path="tld"]');
    assert.equal(tldIn.getAttribute('maxlength'), '26');
    tldIn.value = 'bad tld!!!';
    await tldIn.dispatch('change');
    const imgIn = host.querySelector('[data-th-icon-url="chats"]');
    imgIn.value = 'https://evil.example/a.png';
    await imgIn.dispatch('change');
    assert.equal(writes.length, beforeInv);

    // radius valid -> blank -> blur resets slider, draftPatch, and preview
    const savedRad = Number(host.querySelector('[data-th-path="radius"]').value);
    const nextRad = savedRad === 24 ? 6 : 24;
    const radIn = host.querySelector('[data-th-path="radius"]');
    radIn.value = String(nextRad);
    await radIn.dispatch('input');
    assert.equal(host.querySelector('[data-th-range="radius"]').value, String(nextRad));
    radIn.value = '';
    await radIn.dispatch('input');
    await radIn.dispatch('focusout');
    assert.equal(radIn.value, String(savedRad));
    assert.equal(host.querySelector('[data-th-range="radius"]').value, String(savedRad));
    assert.equal(builds.at(-1).theme.theme.radius, savedRad);

    // weekdays split multi-word spoiler redacted; months single redacted slot preserved on partial edit
    const wkEls = host.querySelectorAll('[data-th-list="weekdays"]');
    assert.equal(wkEls[0].dataset.thRedacted, '1');
    assert.equal(wkEls[1].dataset.thRedacted, '1');
    const moEls = host.querySelectorAll('[data-th-list="months"]');
    assert.equal(moEls[0].dataset.thRedacted, '1');
    assert.equal(moEls[1].dataset.thRedacted, undefined);
    assert.equal(moEls[1].value, 'Feb2');
    moEls[2].value = 'Mar3';
    await moEls[2].dispatch('change');
    assert.equal(layers.chat.months[0], 'Aurelia Vance', 'redacted slot preserved');
    assert.equal(layers.chat.months[2], 'Mar3');
    await host.querySelector('[data-th-reset="months"]').click();
    assert.equal(layers.chat.months, undefined);

    // customCss: ui.setDirty, change + Save CSS double-fire dedupe, empty reset, redacted + REDACTED_TEXT ignored
    const cssTa = host.querySelector('[data-th-css]');
    cssTa.value = '.qt-bubble { color: #123456; }';
    await cssTa.dispatch('input');
    assert.equal(ctrl.isDirty(), true);
    assert.deepEqual(dirtyEvents.at(-1), ['theme-css', true]);
    const dCss = deferred();
    gateWrite = () => dCss.promise;
    const beforeCss = writes.length;
    const pChg = cssTa.dispatch('change');
    const pBtn = host.querySelector('[data-th-act="save-css"]').click();
    dCss.resolve();
    await Promise.all([pChg, pBtn]);
    gateWrite = null;
    assert.equal(writes.length - beforeCss, 1, 'change + Save CSS must dedupe to 1 write');
    assert.equal(ctrl.isDirty(), false);
    assert.deepEqual(dirtyEvents.at(-1), ['theme-css', false]);

    // Empty reset
    const cssTa2 = host.querySelector('[data-th-css]');
    cssTa2.value = '   ';
    await host.querySelector('[data-th-act="save-css"]').click();
    assert.equal(layers.chat.customCss, undefined);

    // Redacted customCss ignores REDACTED_TEXT on Save CSS
    layers.chat.customCss = '.qt-bubble::after { content: "Aurelia Vance"; }';
    ctrl.redraw();
    const beforeRed = writes.length;
    const cssRed = host.querySelector('[data-th-css]');
    assert.equal(cssRed.dataset.thRedacted, '1');
    cssRed.value = '[Hidden — spoiler-safe mystery]';
    await host.querySelector('[data-th-act="save-css"]').click();
    assert.equal(writes.length, beforeRed);
    delete layers.chat.customCss;
    ctrl.redraw();

    // Concurrent async commitField: serialized and preserves in-progress edit on field B
    const dA = deferred();
    const dB = deferred();
    const order = [];
    gateWrite = async path => {
        order.push('start:' + path);
        if (path === 'carrier') await dA.promise;
        if (path === 'signalLabel') await dB.promise;
        order.push('end:' + path);
    };
    const carA = host.querySelector('[data-th-path="carrier"]');
    carA.value = 'NetA';
    const pA = carA.dispatch('change');
    const eraB = host.querySelector('[data-th-path="era"]');
    eraB.focus();
    eraB.value = 'TypingEra';
    await eraB.dispatch('input');
    const sigC = host.querySelector('[data-th-path="signalLabel"]');
    sigC.value = '6G';
    const pC = sigC.dispatch('change');
    assert.deepEqual(order, ['start:carrier'], 'second write queued until first finishes');
    dA.resolve();
    await pA;
    await flush();
    assert.deepEqual(order, ['start:carrier', 'end:carrier', 'start:signalLabel']);
    dB.resolve();
    await pC;
    gateWrite = null;
    assert.equal(host.querySelector('[data-th-path="era"]').value, 'TypingEra', 'in-progress edit preserved across draw');
    assert.equal(builds.at(-1).theme.theme.era, 'TypingEra', 'preview matches preserved input');

    // Pointer-down defers draw until after click
    const carP = host.querySelector('[data-th-path="carrier"]');
    const scrBtn = host.querySelector('[data-th-screen="news"]');
    await scrBtn.dispatch('mousedown', { button: 0 });
    carP.value = 'NetPtr';
    await carP.dispatch('change');
    assert.equal(host.querySelector('[data-th-screen="news"]'), scrBtn, 'draw deferred while pointer is down');
    await scrBtn.dispatch('mouseup', { button: 0 });
    await scrBtn.click();
    assert.equal(host.querySelector('[data-th-screen="news"]').getAttribute('aria-pressed'), 'true');
    assert.equal(host.querySelector('[data-th-path="carrier"]').value, 'NetPtr');

    // Two simultaneous mounts sharing idSuffix + idTag (and a-b/'' vs a/-b) have disjoint IDs/dkeys
    const hSame = makeNode('div');
    const cSame = UITH.renderThemeStudio(hSame, api, { idSuffix: '-t7' });
    const tA = assertCleanTree(host, 't7-a');
    const tB = assertCleanTree(hSame, 't7-b');
    for (const id of tB.ids) assert.ok(!tA.ids.has(id), `duplicate id on shared mount key: ${id}`);
    for (const dk of tB.dkeys) assert.ok(!tA.dkeys.has(dk), `duplicate dkey on shared mount key: ${dk}`);
    cSame.destroy();

    const h1 = makeNode('div');
    const h2 = makeNode('div');
    const c1 = UITH.renderThemeStudio(h1, api, { idSuffix: '' }, { idTag: 'a-b' });
    const c2 = UITH.renderThemeStudio(h2, api, { idSuffix: '-b' }, { idTag: 'a' });
    const s1 = assertCleanTree(h1, 't7-ab1');
    const s2 = assertCleanTree(h2, 't7-ab2');
    for (const id of s2.ids) assert.ok(!s1.ids.has(id));
    for (const dk of s2.dkeys) assert.ok(!s1.dkeys.has(dk));
    c1.destroy();
    c2.destroy();
    ctrl.destroy();
});

test('P6A.2A T8: Phone & Look hidden mystery, slugged/renamed blocked, in-place dev commits, clears, errors & ID collisions', async () => {
    resetSt();
    const m = makeChat();
    m.cast.ghost.hasPhone = true;
    m.cast['Ghost.One'] = {
        id: 'Ghost.One', name: 'Phantom', hasPhone: false, kind: 'mystery',
        mystery: { hideFromMe: true, revealed: false, truth: 'secret_phantom_truth' },
    };
    m.renamedIds = { old_ghost_alias: 'ghost' };
    m.homeLayout = { launcher: 'grid', widgets: [PSH.WIDGET_IDS[0]] };
    m.homeLayouts = { alice: { launcher: 'list' } }; // partial: no widgets

    IDX.api.setDeviceState('alice', { battery: 50, signal: 2, locked: true, passcode: '774199', passcodeHint: 'Aurelia Vance', damage: 'none' });
    IDX.api.setContactBlocked('alice', 'Ghost.One', true);
    IDX.api.setContactBlocked('alice', 'old_ghost_alias', true);

    const html = UITH.phoneLookSectionHtml('alice', IDX.api, { idSuffix: '-t8' });
    const root = assertCleanHtml(html, 't8-alice');

    // Passcode absent from title, summary, and toasts
    for (const el of root.querySelectorAll('[title]')) {
        assert.ok(!el.getAttribute('title').includes('774199'));
    }
    for (const sm of root.querySelectorAll('summary')) {
        assert.ok(!sm.textContent.includes('774199'));
    }

    // Blocked slugged & renamed hideFromMe mysteries render [Hidden mystery]
    const blockedText = root.querySelector('[data-pl-blocked]').textContent;
    assert.ok(!blockedText.toLowerCase().includes('ghostone'));
    assert.ok(!blockedText.toLowerCase().includes('oldghostalias'));
    assert.equal((blockedText.match(/\[Hidden mystery\]/g) || []).length, 2);

    // Partial homeLayout inherits m.homeLayout.widgets
    for (const wid of PSH.WIDGET_IDS) {
        assert.equal(root.querySelector(`[data-pl-widget="${wid}"]`).checked, wid === PSH.WIDGET_IDS[0]);
    }

    // 2B M3: signal/battery/passcode/passcodeHint in-place updates return { changed: true, redraw: false }
    const sigIn = root.querySelector('[data-pl-dev="signal"]');
    sigIn.value = '';
    assert.equal(await UITH.handlePhoneLookChange(sigIn, 'alice', IDX.api), false);
    assert.equal(sigIn.value, '2');
    sigIn.value = '9';
    assert.deepEqual(await UITH.handlePhoneLookChange(sigIn, 'alice', IDX.api), { changed: true, redraw: false });
    assert.equal(sigIn.value, '4');
    assert.ok(root.querySelector('[data-pl-dev-summary]').textContent.includes('4/4'));

    const batIn = root.querySelector('[data-pl-dev="battery"]');
    batIn.value = '150';
    assert.deepEqual(await UITH.handlePhoneLookChange(batIn, 'alice', IDX.api), { changed: true, redraw: false });
    assert.equal(batIn.value, '100');
    assert.ok(root.querySelector('[data-pl-dev-summary]').textContent.includes('100%'));

    // charging, dnd, airplane, locked, damage
    for (const k of ['charging', 'dnd', 'airplane', 'locked']) {
        const chk = root.querySelector(`[data-pl-dev="${k}"]`);
        chk.checked = k !== 'locked';
        assert.equal(await UITH.handlePhoneLookChange(chk, 'alice', IDX.api), true);
        assert.equal(IDX.api.getDeviceState('alice')[k], k !== 'locked');
    }
    const dmgSel = root.querySelector('[data-pl-dev="damage"]');
    dmgSel.value = 'glitch';
    assert.equal(await UITH.handlePhoneLookChange(dmgSel, 'alice', IDX.api), true);
    assert.equal(IDX.api.getDeviceState('alice').damage, 'glitch');

    // Redacted passcodeHint clear button & redacted passcode clear button
    const hintIn = root.querySelector('[data-pl-dev="passcodeHint"]');
    assert.equal(hintIn.dataset.thRedacted, '1');
    assert.equal(await UITH.handlePhoneLookChange(hintIn, 'alice', IDX.api), false);
    assert.equal(await UITH.handlePhoneLookClick(root.querySelector('[data-pl-act="clear-passcode-hint"]'), 'alice', IDX.api), true);
    assert.equal(IDX.api.getDeviceState('alice').passcodeHint, '');

    m.cast.alice.secret.names.push('Vance9');
    IDX.api.setDeviceState('alice', { passcode: 'Vance9' });
    const rPin = assertCleanHtml(UITH.phoneLookSectionHtml('alice', IDX.api, { idSuffix: '-t8p' }), 't8-pin');
    assert.equal(rPin.querySelector('[data-pl-dev="passcode"]').dataset.thRedacted, '1');
    assert.equal(await UITH.handlePhoneLookClick(rPin.querySelector('[data-pl-act="clear-passcode"]'), 'alice', IDX.api), true);
    assert.equal(IDX.api.getDeviceState('alice').passcode, '');
    assert.ok(!toasts.some(t => t.msg.includes('774199') || t.msg.includes('Vance9')));

    // palette.accent with alpha preservation, data-pl-treset disabled + setThemeField fallback, reset-theme, force forwarding
    const accIn = root.querySelector('[data-pl-th="palette.accent"]');
    accIn.value = 'rgba(10, 20, 30, 0.5)';
    assert.equal(await UITH.handlePhoneLookChange(accIn, 'alice', IDX.api), true);
    const accHex = root.querySelector('[data-pl-th-hex="palette.accent"]');
    accHex.value = '#00ff00';
    assert.equal(await UITH.handlePhoneLookChange(accHex, 'alice', IDX.api), true);
    assert.equal(IDX.api.getThemeModel('alice').layers.phone.palette.accent, 'rgba(0, 255, 0, 0.5)');

    const rAcc = assertCleanHtml(UITH.phoneLookSectionHtml('alice', IDX.api, { idSuffix: '-t8a' }), 't8-acc');
    const trBtn = rAcc.querySelector('[data-pl-treset="palette.accent"]');
    const dTr = deferred();
    const trCalls = [];
    const trApi = wrapApi({
        resetThemeField: null,
        setThemeField: async (sc, path, val, opts) => {
            trCalls.push({ sc, path, val, opts });
            await dTr.promise;
            return opts.force ? { ok: true } : { ok: false, needsForce: true, error: 'confirm' };
        },
    });
    stCtx.callGenericPopup = async () => true;
    const pTr = UITH.handlePhoneLookClick(trBtn, 'alice', trApi);
    assert.equal(trBtn.disabled, true, 'data-pl-treset disabled while awaiting');
    dTr.resolve();
    assert.equal(await pTr, true);
    assert.equal(trBtn.disabled, false);
    assert.equal(trCalls.at(-1).opts.force, true);
    assert.equal(trCalls.at(-1).val, null);

    // Cancelled confirms, stale alive(), and reset-theme
    stCtx.callGenericPopup = async () => false;
    assert.equal(await UITH.handlePhoneLookClick(rAcc.querySelector('[data-pl-act="reset-theme"]'), 'alice', IDX.api), false);
    assert.equal(await UITH.handlePhoneLookClick(rAcc.querySelector('[data-pl-act="reset-home"]'), 'alice', IDX.api), false);
    assert.equal(await UITH.handlePhoneLookClick(rAcc.querySelector('[data-pl-act="reset-device"]'), 'alice', IDX.api), false);
    let isAlive = true;
    stCtx.callGenericPopup = async () => { isAlive = false; return true; };
    assert.equal(await UITH.handlePhoneLookClick(rAcc.querySelector('[data-pl-act="reset-theme"]'), 'alice', IDX.api, { alive: () => isAlive }), false);
    stCtx.callGenericPopup = async () => true;
    assert.equal(await UITH.handlePhoneLookClick(rAcc.querySelector('[data-pl-act="reset-theme"]'), 'alice', IDX.api), true);
    assert.equal(IDX.api.getThemeModel('alice').layers.phone.palette, undefined);

    // open-studio fallback to api.openManager
    const mgrCalls = [];
    await UITH.handlePhoneLookClick(root.querySelector('[data-pl-act="open-studio"]'), 'alice', wrapApi({
        openManager: async (...args) => { mgrCalls.push(args); },
    }));
    assert.deepEqual(mgrCalls, [['alice', { hub: 'apps', sub: 'themes', themeScope: 'phone', themeOwner: 'alice' }]]);

    // null/false returns, mismatched wrap.dataset.phonelook, and throwing getDeviceState
    const failApi = wrapApi({
        getDeviceState: () => { throw new Error('boom'); },
        setHomeLayout: () => null,
        setDeviceState: () => null,
        setContactBlocked: () => null,
        resetHomeLayout: () => false,
        resetDeviceState: () => false,
    });
    assert.equal(await UITH.handlePhoneLookChange(root.querySelector('[data-pl-home="launcher"]'), 'alice', failApi), false);
    assert.equal(await UITH.handlePhoneLookChange(root.querySelector(`[data-pl-widget="${PSH.WIDGET_IDS[0]}"]`), 'alice', failApi), false);
    assert.equal(await UITH.handlePhoneLookChange(batIn, 'alice', failApi), false);
    assert.equal(await UITH.handlePhoneLookClick(root.querySelector('[data-pl-unblock]'), 'alice', failApi), false);
    assert.equal(await UITH.handlePhoneLookClick(root.querySelector('[data-pl-unblock]'), 'bob', IDX.api), false, 'mismatched ownerId rejected');
    assert.equal(await UITH.handlePhoneLookClick(root.querySelector('[data-pl-act="reset-home"]'), 'alice', failApi), false);
    assert.equal(await UITH.handlePhoneLookClick(root.querySelector('[data-pl-act="reset-device"]'), 'alice', failApi), false);
    batIn.value = '';
    assert.equal(UITH.handlePhoneLookFocusOut(batIn, 'alice', failApi), true);

    // hideFromMe owner (hasPhone: true)
    await IDX.api.setThemeField('phone', 'carrier', 'Bob Net', { ownerId: 'ghost' });
    IDX.api.setDeviceState('ghost', { passcode: '4321', passcodeHint: 'Ask Bob' });
    IDX.api.setContactBlocked('ghost', 'alice', true);
    const gHtml = UITH.phoneLookSectionHtml('ghost', IDX.api, { idSuffix: '-t8g' });
    const gRoot = assertCleanHtml(gHtml, 't8-ghost');
    assert.ok(gRoot.querySelector('[data-pl-mystery-note]'));
    assert.equal(gRoot.querySelector('[data-pl-th="carrier"]').dataset.thRedacted, '1');
    assert.equal(gRoot.querySelector('[data-pl-dev="passcode"]').dataset.thRedacted, '1');
    assert.equal(gRoot.querySelector('[data-pl-dev="passcodeHint"]').dataset.thRedacted, '1');
    assert.ok(!gHtml.includes('4321') && !gHtml.includes('Ask Bob') && !gHtml.includes('Bob Net'));
    assert.ok(gRoot.querySelector('[data-pl-blocked-hidden="1"]'));
    assert.equal(gRoot.querySelector('[data-pl-unblock]'), null);
    const gOpen = gRoot.querySelector('[data-pl-act="open-studio"]');
    assert.equal(gOpen.disabled, true);
    gOpen.disabled = false; // even if forced in DOM, handler refuses
    let opened = false;
    await UITH.handlePhoneLookClick(gOpen, 'ghost', IDX.api, { onOpenThemeStudio: () => { opened = true; } });
    assert.equal(opened, false);

    // model.packs used & a.b vs a_b ID/dkey collision
    const customPackApi = wrapApi({
        getThemeModel: oid => ({
            ownerId: oid,
            layers: { global: {}, card: {}, chat: {}, phone: {} },
            resolved: PT.resolveTheme({}),
            cardInfo: { available: false },
            apps: [],
            packs: [PT.THEME_PACK_LIST[0]],
        }),
    });
    const rDot = makeNode('div');
    rDot.innerHTML = UITH.phoneLookSectionHtml('a.b', customPackApi, { idSuffix: '-c' });
    const rUnd = makeNode('div');
    rUnd.innerHTML = UITH.phoneLookSectionHtml('a_b', customPackApi, { idSuffix: '-c' });
    assert.equal(rDot.querySelector('[data-pl-th="pack"]').querySelectorAll('option').length, 2, 'uses model.packs (Inherit + 1)');
    const tDot = assertCleanTree(rDot, 't8-dot');
    const tUnd = assertCleanTree(rUnd, 't8-und');
    for (const id of tDot.ids) assert.ok(!tUnd.ids.has(id), `a.b vs a_b id collision: ${id}`);
    for (const dk of tDot.dkeys) assert.ok(!tUnd.dkeys.has(dk), `a.b vs a_b dkey collision: ${dk}`);
});

/* ------------------------------------------------------------------ P6A-2B Regression Tests (T1–T8) */

test('P6A.2B T1: popMode sreset (global & chat ovClear), data-ovclear, data-ui="ovclear", placePopout & syncToken', async () => {
    const s = resetSt();
    const m = makeChat();
    s.popout = { open: true, x: 420, y: 80 };

    const popHost = makeNode('div', { id: 'phx-popout', class: 'is-open' });
    popHost.style = { left: '420px', top: '80px', setProperty() {} };
    popHost.getBoundingClientRect = () => ({ width: 365, height: 700, left: 0, top: 0, right: 365, bottom: 700 });
    popHost.innerHTML = '<div class="phx-pop-head"><button type="button" class="phx-btn" data-pop="mode"></button></div><div class="phx-pop-body"></div><div class="phx-pop-director" data-pop-director hidden></div>';
    docObj.getElementById = id => (id === 'phx-popout' ? popHost : origGetById(id));

    let placeCalls = 0;
    let refreshCalls = 0;
    const api = wrapApi({
        refreshPopout: () => { refreshCalls++; },
        placePopout: () => { placeCalls++; IDX.api.placePopout(); },
    });

    const wrap = makeNode('div');
    wrap.innerHTML = SETUI.displaySettingsHtml(s, api, { hasChat: true, idSuffix: '-t1' })
        + '<button type="button" data-ovclear="phoneLook.popMode">clr</button>'
        + '<button type="button" data-ui="ovclear">clr-all</button>';
    SETUI.bindSettingsEvents(wrap, api, { onSync: () => SETUI.syncSettingsContainer(wrap, api) });

    // Global setPopMode -> docked, then global data-sreset -> float
    const pmSel = wrap.querySelector('select[data-s="phoneLook.popMode"]');
    pmSel.value = 'docked';
    await pmSel.dispatch('change');
    assert.equal(IDX.rawSettings().phoneLook.popMode, 'docked');
    assert.equal(popHost.style.left, '');
    assert.equal(popHost.style.top, '');
    assert.ok(popHost.classList.contains('is-docked'));

    await wrap.querySelector('[data-sreset="phoneLook.popMode"]').click();
    assert.equal(IDX.rawSettings().phoneLook.popMode, 'float');
    assert.equal(popHost.style.left, '420px');
    assert.equal(popHost.style.top, '80px');
    assert.ok(!popHost.classList.contains('is-docked'));

    // Chat-scoped setPopMode writes override only; data-sreset clears override and repositions via placePopout
    IDX.state.settingsScope = 'chat';
    pmSel.value = 'docked';
    await pmSel.dispatch('change');
    assert.equal(IDX.rawSettings().phoneLook.popMode, 'float');
    assert.equal(m.settingsOverride?.phoneLook?.popMode, 'docked');
    assert.equal(popHost.style.left, '');
    assert.equal(popHost.style.top, '');

    placeCalls = 0;
    await wrap.querySelector('[data-sreset="phoneLook.popMode"]').click();
    assert.equal(m.settingsOverride?.phoneLook?.popMode, undefined);
    assert.equal(IDX.S().phoneLook.popMode, 'float');
    assert.ok(placeCalls >= 1 && refreshCalls >= 1);
    assert.equal(popHost.style.left, '420px');
    assert.equal(popHost.style.top, '80px');

    // data-ovclear="phoneLook.popMode" repositions (and clamps compact -> float near right edge)
    IDX.rawSettings().popout.x = 1200;
    IDX.setPopMode('docked');
    assert.equal(popHost.style.left, '');
    placeCalls = 0;
    await wrap.querySelector('[data-ovclear="phoneLook.popMode"]').click();
    assert.equal(m.settingsOverride?.phoneLook?.popMode, undefined);
    assert.ok(placeCalls >= 1);
    assert.equal(popHost.style.left, `${1280 - 365}px`);
    assert.equal(popHost.style.top, '80px');

    // data-ui="ovclear" repositions when clearing all chat overrides
    IDX.setPopMode('docked');
    assert.equal(popHost.style.left, '');
    placeCalls = 0;
    stCtx.callGenericPopup = async () => true;
    await wrap.querySelector('[data-ui="ovclear"]').click();
    assert.equal(m.settingsOverride?.phoneLook?.popMode, undefined);
    assert.ok(placeCalls >= 1);
    assert.equal(popHost.style.left, `${1280 - 365}px`);

    // N2: syncToken skips redundant onSync when setPopMode already triggered sync
    let seq = 0;
    let onSyncCalls = 0;
    const w2 = makeNode('div');
    w2.innerHTML = SETUI.displaySettingsHtml(IDX.S(), IDX.api, { hasChat: false, idSuffix: '-t1b' });
    const syncApi = wrapApi({
        setPopMode: mode => { IDX.rawSettings().phoneLook.popMode = mode; seq++; return mode; },
    });
    SETUI.bindSettingsEvents(w2, syncApi, { onSync: () => { onSyncCalls++; }, syncToken: () => seq });
    const pm2 = w2.querySelector('select[data-s="phoneLook.popMode"]');
    pm2.value = 'compact';
    await pm2.dispatch('change');
    assert.equal(seq, 1);
    assert.equal(onSyncCalls, 0, 'onSync skipped when setPopMode already synced');
    await w2.querySelector('[data-sreset="phoneLook.popMode"]').click();
    assert.equal(seq, 2);
    assert.equal(onSyncCalls, 0, 'onSync skipped on sreset when setPopMode already synced');
});

test('P6A.2B T2: phoneLook.shortcut mid-typing input, aliases round-trip, chat scope, and externalFonts/sounds side effects', async () => {
    const s = resetSt();
    const m = makeChat();
    let saves = 0;
    let rebuilds = 0;
    let decorates = 0;
    let refreshes = 0;
    const lookChanges = [];
    const api = wrapApi({
        saveSettings: () => { saves++; },
        rebuildEngine: () => { rebuilds++; },
        decorateAll: () => { decorates++; },
        refreshPopout: () => { refreshes++; },
    });
    const wrap = makeNode('div');
    wrap.innerHTML = SETUI.displaySettingsHtml(s, api, { hasChat: true, idSuffix: '-t2' });
    SETUI.bindSettingsEvents(wrap, api, {
        onSync: () => SETUI.syncSettingsContainer(wrap, api),
        onPhoneLookChange: k => lookChanges.push(k),
    });
    const scIn = wrap.querySelector('input[data-s="phoneLook.shortcut"]');
    const hint = wrap.querySelector('[data-shortcut-hint]');
    assert.equal(hint.getAttribute('aria-live'), 'polite');

    // N2: clearshortcut when already '' does not call saveSettings
    await wrap.querySelector('[data-ui="clearshortcut"]').click();
    assert.equal(saves, 0);

    // Mid-typing input never persists intermediate valid keys (Alt+S, F1)
    for (const stepVal of ['Alt+S', 'Alt+Sp', 'Alt+Space', 'F1', 'F12']) {
        scIn.value = stepVal;
        await scIn.dispatch('input');
        assert.equal(saves, 0, `input "${stepVal}" must not save`);
        assert.equal(s.phoneLook.shortcut, '');
    }
    assert.equal(hint.getAttribute('data-shortcut-state'), 'valid');
    await scIn.dispatch('change');
    assert.equal(s.phoneLook.shortcut, 'F12');
    assert.equal(saves, 1);

    // Stopping at invalid Alt+Sp keeps F12 saved and notes it remains active
    scIn.value = 'Alt+Sp';
    await scIn.dispatch('change');
    assert.equal(s.phoneLook.shortcut, 'F12');
    assert.equal(scIn.getAttribute('aria-invalid'), 'true');
    assert.ok(hint.textContent.includes('F12'));
    assert.equal(saves, 1);

    // Alt+up and Alt+plus round-trip cleanly
    scIn.value = 'Alt+up';
    await scIn.dispatch('change');
    assert.equal(s.phoneLook.shortcut, 'Alt+ArrowUp');
    assert.equal(scIn.value, 'Alt+ArrowUp');
    assert.ok(PSH.parseShortcut(s.phoneLook.shortcut));
    assert.equal(hint.getAttribute('data-shortcut-state'), 'valid');

    scIn.value = 'Alt+plus';
    await scIn.dispatch('change');
    assert.equal(s.phoneLook.shortcut, 'Alt+Plus');
    assert.equal(scIn.value, 'Alt+Plus');
    assert.ok(PSH.parseShortcut(s.phoneLook.shortcut));
    assert.equal(hint.getAttribute('data-shortcut-state'), 'valid');

    // Defensive check: non-round-tripping parsed.label preserves trimmed input and re-syncs hint
    const wWeird = makeNode('div');
    wWeird.innerHTML = SETUI.displaySettingsHtml(s, api, { hasChat: false, idSuffix: '-t2w' });
    const weirdApi = wrapApi({
        saveSettings: () => { saves++; },
        parseShortcut: raw => (raw === 'Alt+weird' ? { label: 'Alt++' } : null),
    });
    SETUI.bindSettingsEvents(wWeird, weirdApi, { onSync: () => SETUI.syncSettingsContainer(wWeird, weirdApi) });
    const wIn = wWeird.querySelector('input[data-s="phoneLook.shortcut"]');
    wIn.value = '  Alt+weird  ';
    await wIn.dispatch('change');
    assert.equal(s.phoneLook.shortcut, 'Alt+weird');
    assert.equal(wIn.value, 'Alt+weird');
    assert.equal(wWeird.querySelector('[data-shortcut-hint]').getAttribute('data-shortcut-state'), 'valid');

    // Chat scope: clearshortcut & sreset when global is '' vs non-empty
    s.phoneLook.shortcut = '';
    IDX.state.settingsScope = 'chat';
    scIn.value = 'Alt+C';
    await scIn.dispatch('change');
    assert.equal(m.settingsOverride?.phoneLook?.shortcut, 'Alt+C');
    assert.equal(IDX.rawSettings().phoneLook.shortcut, '');
    await wrap.querySelector('[data-ui="clearshortcut"]').click();
    assert.equal(m.settingsOverride?.phoneLook?.shortcut, undefined);
    const savesBeforeNoop = saves;
    await wrap.querySelector('[data-ui="clearshortcut"]').click();
    assert.equal(saves, savesBeforeNoop);

    scIn.value = 'Alt+D';
    await scIn.dispatch('change');
    assert.equal(m.settingsOverride?.phoneLook?.shortcut, 'Alt+D');
    await wrap.querySelector('[data-sreset="phoneLook.shortcut"]').click();
    assert.equal(m.settingsOverride?.phoneLook?.shortcut, undefined);
    assert.equal(scIn.value, '');

    // When global is non-empty, chat-scope clearshortcut writes '' override
    IDX.rawSettings().phoneLook.shortcut = 'Alt+G';
    await wrap.querySelector('[data-ui="clearshortcut"]').click();
    assert.equal(m.settingsOverride?.phoneLook?.shortcut, '');
    assert.equal(IDX.rawSettings().phoneLook.shortcut, 'Alt+G');

    // externalFonts & sounds side effects
    IDX.state.settingsScope = 'global';
    const ef = wrap.querySelector('input[data-s="phoneLook.externalFonts"]');
    assert.equal(ef.checked, true);
    ef.checked = false;
    await ef.dispatch('change');
    assert.equal(IDX.rawSettings().phoneLook.externalFonts, false);
    assert.deepEqual([rebuilds, decorates, refreshes], [1, 1, 1]);
    assert.deepEqual(lookChanges, ['phoneLook.externalFonts']);

    const snd = wrap.querySelector('input[data-s="phoneLook.sounds"]');
    snd.checked = true;
    await snd.dispatch('change');
    assert.deepEqual([rebuilds, decorates, refreshes], [2, 2, 2]);
    assert.deepEqual(lookChanges, ['phoneLook.externalFonts', 'phoneLook.sounds']);
});

test('P6A.2B T4: no-chat routing/sanitization, display-theme-studio reveal, L9/L10, cleanup, and delegated Phone & Look', async () => {
    resetSt();
    IDX.state.memory.mem = null;

    // resolveRoute strips themeOwner and non-global/card themeScope whenever !hasChat
    const r1 = STUDIO.resolveRoute({ tab: 'apps', sub: 'themes', themeScope: 'phone', themeOwner: 'bob' }, { hasChat: false });
    assert.equal(r1.hub, 'settings');
    assert.equal(r1.sub, 'display');
    assert.equal(r1.themeScope, undefined);
    assert.equal(r1.themeOwner, undefined);
    assert.equal(r1.dkey, 'display-theme-studio');

    const r2 = STUDIO.resolveRoute({ tab: 'settings', sub: 'display', themeScope: 'phone', themeOwner: 'bob' }, { hasChat: false });
    assert.equal(r2.hub, 'settings');
    assert.equal(r2.sub, 'display');
    assert.equal(r2.themeScope, undefined);
    assert.equal(r2.themeOwner, undefined);

    const r3 = STUDIO.resolveRoute({ tab: 'settings', sub: 'display', themeScope: 'card', themeOwner: 'bob' }, { hasChat: false });
    assert.equal(r3.themeScope, 'card');
    assert.equal(r3.themeOwner, undefined);

    // openTab('apps', '__home') builds app: '__home' and redirects to settings:display in no-chat
    const otReq = UI.buildOpenTabRequest('apps', '__home');
    assert.equal(otReq.app, '__home');
    assert.equal(otReq.sub, undefined);
    const otResolved = STUDIO.resolveRoute(otReq, { hasChat: false });
    assert.equal(otResolved.hub, 'settings');
    assert.equal(otResolved.sub, 'display');
    assert.equal(SETUI.themeStudioSlotHtml, undefined);

    // openManager in no-chat: single [data-theme-studio], collapse + reopen via jump, L10 preview refresh, L9 hasChat flip, clearChatDirty
    let confirmCount = 0;
    let popupDepth = 0;
    const origBuildPreview = IDX.api.buildThemePreviewDoc;
    let previewBuilds = 0;
    IDX.api.buildThemePreviewDoc = (...args) => { previewBuilds++; return origBuildPreview(...args); };
    try {
        stCtx.callGenericPopup = async (root, _type, _msg, popOpts) => {
            popupDepth++;
            if (popupDepth > 1) { confirmCount++; return false; }
            assert.equal(root.querySelector('[data-sub-pane]').dataset.subPane, 'display');
            assert.equal(root.querySelectorAll('[data-theme-studio]').length, 1, 'no duplicate data-theme-studio wrapper');
            assert.equal(root.querySelector('[data-theme-studio]').dataset.thActiveScope, 'global');

            // Switch to card scope, make customCss dirty, collapse display-theme-studio, jump to apps:apps:__home -> reopens without confirmLeave
            await root.querySelector('[data-th-scope="card"]').click();
            assert.equal(root.querySelector('[data-theme-studio]').dataset.thActiveScope, 'card');
            const cssTa = root.querySelector('[data-th-css]');
            cssTa.value = '.qt-shell { opacity: 0.95; }';
            await cssTa.dispatch('input');
            const det = root.querySelector('details[data-dkey="display-theme-studio"]');
            det.open = false;
            await det.dispatch('toggle');
            const jmp = makeNode('button', { 'data-jump': 'apps:apps:__home' });
            root.appendChild(jmp);
            await jmp.click();
            assert.equal(confirmCount, 0, 'redirecting to same display pane must not falsely prompt confirmLeave');
            assert.equal(det.open, true, 'display-theme-studio reopens after collapse');
            assert.equal(root.querySelector('[data-theme-studio]').dataset.thActiveScope, 'card');

            // L10: changing phoneLook.textSize / frost / externalFonts refreshes inline Theme Studio preview iframe
            const beforeTs = previewBuilds;
            const tsIn = root.querySelector('input[data-s="phoneLook.textSize"]');
            tsIn.value = '1.4';
            await tsIn.dispatch('change');
            assert.ok(previewBuilds > beforeTs, 'textSize change refreshes inline preview');
            const beforeFr = previewBuilds;
            const frIn = root.querySelector('input[data-s="phoneLook.frost"]');
            frIn.value = '0.8';
            await frIn.dispatch('change');
            assert.ok(previewBuilds > beforeFr, 'frost change refreshes inline preview');
            const beforeEf = previewBuilds;
            const efIn = root.querySelector('input[data-s="phoneLook.externalFonts"]');
            assert.equal(efIn.checked, true);
            efIn.checked = false;
            await efIn.dispatch('change');
            assert.equal(IDX.rawSettings().phoneLook.externalFonts, false);
            assert.ok(previewBuilds > beforeEf, 'externalFonts change refreshes inline preview');

            // L9: switching no-chat -> chat on settings:display destroys host, clears theme-css dirty, and redraws (no stale blank studio)
            makeChat();
            IDX.state.chatEpoch++;
            UI.syncSettingsUi();
            assert.equal(root.querySelector('[data-theme-studio]'), null, 'redraws to chat-mode display');
            assert.ok(root.querySelector('[data-jump="apps:themes"]'));
            assert.equal(await popOpts.onClosing(), true, 'theme-css dirty cleared on chat change');

            // Navigate to apps:themes, trigger debounced preview input, verify L9 onOverrideClear & live chat close -> settings:display
            await root.querySelector('[data-jump="apps:themes"]').click();
            assert.equal(root.querySelector('[data-sub-pane]').dataset.subPane, 'themes');
            const estSlot = root.querySelector('[data-hometheme-est]');
            estSlot.innerHTML = 'STALE_EST';
            const ovBtn = makeNode('button', { 'data-ovclear': 'ai.source' });
            root.appendChild(ovBtn);
            await ovBtn.click();
            assert.notEqual(root.querySelector('[data-hometheme-est]').innerHTML, 'STALE_EST');

            // Debounce timer cancelled on sub-tab switch
            const carIn = root.querySelector('[data-th-path="carrier"]');
            carIn.value = 'PendingNet';
            await carIn.dispatch('input');
            const beforeSwitch = previewBuilds;
            await root.querySelector('[data-sub="apps"]').click();
            await sleep(220);
            assert.equal(previewBuilds, beforeSwitch, 'debounced preview cancelled after leaving themes sub-tab');

            // Return to apps:themes, switch to chat scope, close chat live, trigger mode redraw -> lands on settings:display (not costs) and clears chat scope
            await root.querySelector('[data-sub="themes"]').click();
            await root.querySelector('[data-th-scope="chat"]').click();
            assert.equal(root.querySelector('[data-theme-studio]').dataset.thActiveScope, 'chat');
            IDX.state.memory.mem = null;
            IDX.state.chatEpoch++;
            await root.querySelector('[data-st-mode]').click();
            assert.equal(root.querySelector('[data-sub-pane]').dataset.subPane, 'display');
            assert.equal(root.querySelector('[data-theme-studio]').dataset.thActiveScope, 'global');

            // Trigger debounced preview right before close -> cancelled by finally cleanup
            const carIn2 = root.querySelector('[data-th-path="carrier"]');
            carIn2.value = 'CloseNet';
            await carIn2.dispatch('input');
            return true;
        };
        await UI.openManager('bob', { tab: 'apps', sub: 'themes', themeScope: 'phone', themeOwner: 'bob' });
        const afterClose = previewBuilds;
        await sleep(220);
        assert.equal(previewBuilds, afterClose, 'debounced preview cancelled on close');

        // Also verify { tab: 'settings', sub: 'display', themeScope: 'phone', themeOwner: 'bob' } opens cleanly in no-chat
        stCtx.callGenericPopup = async root => {
            assert.equal(root.querySelector('[data-sub-pane]').dataset.subPane, 'display');
            assert.equal(root.querySelector('[data-theme-studio]').dataset.thActiveScope, 'global');
            return true;
        };
        await UI.openManager('bob', { tab: 'settings', sub: 'display', themeScope: 'phone', themeOwner: 'bob' });

        // Also verify openTab('apps', '__home') request via openManager in no-chat
        stCtx.callGenericPopup = async root => {
            assert.equal(root.querySelector('[data-sub-pane]').dataset.subPane, 'display');
            return true;
        };
        await UI.openManager(null, UI.buildOpenTabRequest('apps', '__home'));
    } finally {
        IDX.api.buildThemePreviewDoc = origBuildPreview;
    }

    // M3: real delegated DOM events for Phone & Look
    resetSt();
    const m = makeChat();
    IDX.api.setDeviceState('alice', { battery: 70, signal: 3, damage: 'cracked' });
    const origSetThemeField = IDX.api.setThemeField;
    let pendingSet = null;
    IDX.api.setThemeField = (...args) => (pendingSet ? pendingSet.promise : origSetThemeField(...args));
    try {
        let depth = 0;
        let onConfirm = null;
        stCtx.callGenericPopup = async root => {
            depth++;
            if (depth > 1) return onConfirm ? onConfirm(root) : true;

            // Plain battery change returns { changed: true, redraw: false } -> does NOT replace DOM
            const openBtnBefore = root.querySelector('[data-pl-act="open-studio"]');
            const batIn = root.querySelector('[data-pl-dev="battery"]');
            batIn.value = '55';
            await batIn.dispatch('change');
            assert.equal(IDX.api.getDeviceState('alice').battery, 55);
            assert.strictEqual(root.querySelector('[data-pl-act="open-studio"]'), openBtnBefore, 'battery change must not redraw and swallow click');

            // Mismatched data-phonelook is ignored
            const plWrap = root.querySelector('[data-phonelook]');
            plWrap.setAttribute('data-phonelook', 'bob');
            batIn.value = '12';
            await batIn.dispatch('change');
            assert.equal(IDX.api.getDeviceState('alice').battery, 55);
            assert.notEqual(IDX.api.getDeviceState('bob').battery, 12);
            plWrap.setAttribute('data-phonelook', 'alice');

            // Async setThemeField completing after switching to settings:library must NOT redraw over library tab
            pendingSet = deferred();
            const packSel = root.querySelector('[data-pl-th="pack"]');
            packSel.value = PT.THEME_PACK_LIST[0].id;
            const chgP = packSel.dispatch('change');
            await root.querySelector('[data-hub="settings"]').click();
            await root.querySelector('[data-sub="library"]').click();
            const libTa = root.querySelector('[data-libjson]');
            libTa.value = '{"unsaved":true}';
            pendingSet.resolve({ ok: true });
            await chgP;
            pendingSet = null;
            assert.strictEqual(root.querySelector('[data-libjson]'), libTa, 'stale Phone & Look change must not redraw over another tab');
            assert.equal(libTa.value, '{"unsaved":true}');

            // Deleting sel during confirmDialog on reset-device aborts mutation
            await root.querySelector('[data-hub="cast"]').click();
            const resetDevBtn = root.querySelector('[data-pl-act="reset-device"]');
            onConfirm = async () => { delete m.cast.alice; return true; };
            await resetDevBtn.click();
            assert.equal(m.deviceState.alice.damage, 'cracked', 'deleted character deviceState must not be reset');
            return true;
        };
        await UI.openManager('alice', { hub: 'cast', sub: 'cast', charTab: 'phone' });
    } finally {
        IDX.api.setThemeField = origSetThemeField;
    }
});

test('P6A.2B T5: ui-apps single-fire hometheme/homereset, syncLeftAppLabels redaction/hideFromMe/design, runHomeAiTheme & dirty guard', async () => {
    resetSt();
    const m = makeChat();
    m.cast.ghost.hasPhone = true; // unrevealed hideFromMe mystery with phone
    m.cast.shadow = { id: 'shadow', name: 'Shadow', hasPhone: true, kind: 'character', hideFromMe: true };
    m.cast.corp = { id: 'corp', name: 'Corp', hasPhone: true, kind: 'entity' };
    m.appProfiles['x-spy'] = {
        id: 'x-spy', label: 'Aurelia Vance Hub', icon: 'Aurelia Vance', color: '#0ea5e9',
        source: 'custom', kind: 'custom',
    };
    for (const oid of ['alice', 'ghost', 'shadow', 'corp', 'deleted_id']) {
        m.phones[oid] = { apps: [{ id: 'spy', label: 'Aurelia Vance Hub', html: '<p>x</p>' }], feeds: {}, appState: {} };
    }

    let themeCalls = 0;
    let resetCalls = 0;
    let badgeCalls = 0;
    let nextTheme = null;
    const api = wrapApi({
        themeAppsAI: async () => {
            themeCalls++;
            if (nextTheme) return nextTheme();
            return { ok: true };
        },
        resetThemeLayer: async () => { resetCalls++; return { ok: true }; },
    });

    const host = makeNode('div');
    const ui = { appSel: '__home', idSuffix: '-t5', refreshBadges: () => { badgeCalls++; } };
    const ctrl = UIAPPS.renderAppsTab(host, api, ui);
    try {
        // Initial draw & syncLeftAppLabels: spoiler redacted, hideFromMe/entity/deleted excluded (1/2 phones: alice & bob)
        const spyRow = host.querySelector('[data-asel="x-spy"]');
        assert.ok(spyRow);
        assert.ok(!spyRow.innerHTML.includes('Aurelia Vance'), 'app label/icon spoiler must be redacted');
        assert.ok(spyRow.textContent.includes('1/2 phones'), `expected 1/2 phones, got: ${spyRow.textContent}`);
        assert.equal(host.querySelector('[data-asel="__design"] small').textContent, 'default tokens');

        // Single-fire data-aa="hometheme"
        await host.querySelector('[data-aa="hometheme"]').click();
        assert.equal(themeCalls, 1, 'hometheme fires exactly once');

        // Single-fire data-aa="homereset"
        stCtx.callGenericPopup = async () => true;
        await host.querySelector('[data-aa="homereset"]').click();
        assert.equal(resetCalls, 1, 'homereset fires exactly once');

        // runHomeAiTheme: switch away and back to __home (remounted themeCtrl) on success + includeDesign subtitle update
        const d1 = deferred();
        nextTheme = () => d1.promise;
        const p1 = host.querySelector('[data-aa="hometheme"]').click();
        await host.querySelector('[data-asel="__design"]').click();
        await host.querySelector('[data-asel="__home"]').click();
        const remountedStudio = host.querySelector('[data-theme-studio="1"]');
        const badgesBefore = badgeCalls;
        m.worldDesign = { source: 'ai', motif: 'harbor' };
        m.appProfiles['x-spy'].label = 'obsidian_harbor_syndicate_boss';
        d1.resolve({ ok: true });
        await p1;
        assert.ok(badgeCalls > badgesBefore, 'refreshBadges called after remount');
        assert.notStrictEqual(host.querySelector('[data-theme-studio="1"]'), remountedStudio, 'remounted __home redrawn');
        assert.equal(host.querySelector('[data-asel="__design"] small').textContent, 'ai');
        assert.ok(!host.querySelector('[data-asel="x-spy"]').innerHTML.includes('obsidian_harbor_syndicate_boss'));

        // runHomeAiTheme: switch away and back to __home on error -> error toast NOT dropped (exactly 1)
        toasts.length = 0;
        const d2 = deferred();
        nextTheme = () => d2.promise;
        const p2 = host.querySelector('[data-aa="hometheme"]').click();
        await host.querySelector('[data-asel="__design"]').click();
        await host.querySelector('[data-asel="__home"]').click();
        d2.reject(new Error('Theme boom 42'));
        await p2;
        const errToasts = toasts.filter(t => t.level === 'error' && String(t.msg).includes('Theme boom 42'));
        assert.equal(errToasts.length, 1, 'error toast shown once after remount');

        // runHomeAiTheme: cancelled skips draw and preserves studio node
        const studioBeforeCancel = host.querySelector('[data-theme-studio="1"]');
        nextTheme = async () => ({ cancelled: true });
        await host.querySelector('[data-aa="hometheme"]').click();
        assert.strictEqual(host.querySelector('[data-theme-studio="1"]'), studioBeforeCancel, 'cancelled AI Theme skips redraw');

        // Standalone canLeave checks themeCtrl.isDirty() before leaving __home
        const cssTa = host.querySelector('[data-th-css]');
        cssTa.value = '.qt-shell { border-radius: 0; }';
        await cssTa.dispatch('input');
        let asked = 0;
        stCtx.callGenericPopup = async () => { asked++; return false; };
        await host.querySelector('[data-asel="__design"]').click();
        assert.equal(asked, 1);
        assert.equal(ui.appSel, '__home');
        stCtx.callGenericPopup = async () => true;
        await host.querySelector('[data-asel="__design"]').click();
        assert.equal(ui.appSel, '__design');
    } finally {
        ctrl.destroy();
    }
});

test('P6A.2B T6: ui-setup Step 5 group, cardInfo fallback, clear no-op, force/500, busy, aborts, badge refresh, focus & undo', async () => {
    resetSt();
    makeChat();
    const packId = PT.THEME_PACK_LIST[2].id;
    const layers = { global: {}, card: {}, chat: {}, phone: {} };
    let cardInfo = { available: true, kind: 'group', file: 'phonesim-group-1.json', loaded: true, hasTheme: false, unsupportedSchema: true };
    const saves = [];
    let nextSet = null;
    const undoList = [];
    let undoFn = null;

    // Omit api.cardThemeInfo to verify getThemeModel('').cardInfo fallback (M7b)
    const api = wrapApi({
        cardThemeInfo: undefined,
        getThemeModel: () => ({
            ownerId: '', layers, resolved: PT.resolveTheme(layers), cardInfo, apps: [], packs: PT.THEME_PACK_LIST,
        }),
        async setThemeField(sc, path, val, opts = {}) {
            saves.push({ op: 'set', sc, path, val, opts });
            if (nextSet) return nextSet(sc, path, val, opts);
            layers[sc] = PT.mergeThemeLayer(layers[sc], PT.patchFromPath(path, val), { scope: sc });
            if (sc === 'card') cardInfo = { available: true, kind: 'group', file: cardInfo.file, loaded: true, hasTheme: true, label: 'Crew' };
            return { ok: true };
        },
        async resetThemeField(sc, path, opts = {}) {
            saves.push({ op: 'reset', sc, path, opts });
            layers[sc] = {};
            return { ok: true };
        },
        proposeSetupStep: async (_step, ro) => {
            if (ro && ro.estimateOnly) return { ok: true, estimate: { inputTokens: 100, totalTokens: 200 }, sources: [] };
            return {
                ok: true,
                proposal: AIP.normalizeProposal({
                    kind: 'setup:apps',
                    target: ro.target || 'chat',
                    items: [{
                        id: 'tp', key: 'theme:pack', label: 'Theme pack', type: 'select',
                        now: '', proposed: PT.THEME_PACK_LIST[0].id,
                        options: [['', 'None (classic)'], ...PT.THEME_PACK_LIST.map(p => [p.id, p.label])],
                        meta: { themeProvider: 'phonesim-theme', themePath: 'pack' },
                        checked: true,
                    }],
                }),
            };
        },
        applyProposal: async () => {
            undoList.push({ id: 'u_apps_1', kind: 'setup:apps', label: 'Setup apps' });
            undoFn = () => { undoList.length = 0; return { ok: true, id: 'u_apps_1', kind: 'setup:apps' }; };
            return { ok: true, appliedCount: 1, undoId: 'u_apps_1' };
        },
        proposalUndoList: () => undoList.slice(),
        undoProposal: async () => (undoFn ? undoFn() : { ok: false }),
    });

    // 1. pid === '' when unset is a no-op (not in appliedSteps)
    stCtx.callGenericPopup = async box => {
        assert.ok(box.querySelector('[data-su-pack-target]').textContent.includes('This group'));
        assert.equal(box.querySelector('[data-su-scope] [data-card-theme-info]').dataset.cardThemeInfo, 'unsupported');
        await box.querySelector('[data-su-pack=""]').click();
        assert.equal(saves.length, 0, 'clearing unset pack must be a no-op');
        assert.equal(box.querySelector('[data-su-done]'), null);
        return true;
    };
    const outEmpty = await UISETUP.openStorySetup(api, { step: 'apps', target: 'card' });
    assert.deepEqual(outEmpty.appliedSteps, []);

    // 2. needsForce cancel (status 200), HTTP 500 (no prompt), double-click while packBusy, badge refresh, packHint, review now, focus, clear when set, cAvail flip, undo preservation
    let confirms = 0;
    let confirmReply = false;
    let depth = 0;
    stCtx.callGenericPopup = async box => {
        depth++;
        if (depth > 1) { confirms++; return confirmReply; }

        // Open a review so we can verify [data-su-review] badge & theme:pack now refresh
        await box.querySelector('[data-su-act="propose"]').click();
        await flush();
        assert.equal(box.querySelector('[data-su-review] [data-card-theme-info]').dataset.cardThemeInfo, 'unsupported');

        // status: 200 + needsForce: true -> prompts, cancel leaves unchanged
        nextSet = async () => ({ ok: false, status: 200, unsupportedSchema: true, needsForce: true, error: 'Newer schema' });
        confirmReply = false;
        await box.querySelector(`[data-su-pack="${packId}"]`).click();
        assert.equal(confirms, 1);
        assert.equal(saves.length, 1);
        assert.equal(box.querySelector('[data-su-done]'), null);

        // HTTP 500 -> NO force prompt even if needsForce: true
        confirms = 0;
        nextSet = async () => ({ ok: false, status: 500, needsForce: true, error: 'Server error' });
        await box.querySelector(`[data-su-pack="${packId}"]`).click();
        assert.equal(confirms, 0, 'HTTP 500 must never prompt force');

        // Double-click while packBusy + force-overwrite success refreshes [data-card-theme-info], packHint, review now, and focus
        const dSave = deferred();
        nextSet = async (_sc, path, val) => {
            await dSave.promise;
            layers.card = PT.mergeThemeLayer(layers.card, PT.patchFromPath(path, val), { scope: 'card' });
            cardInfo = { available: true, kind: 'group', file: 'phonesim-group-1.json', loaded: true, hasTheme: true, label: 'Crew' };
            return { ok: true };
        };
        const savesBefore = saves.length;
        const btn = box.querySelector(`[data-su-pack="${packId}"]`);
        btn.focus();
        const pSave = btn.click();
        await box.querySelector(`[data-su-pack="${packId}"]`).click();
        assert.equal(saves.length, savesBefore + 1, 'second click while packBusy ignored');
        dSave.resolve();
        await pSave;
        nextSet = null;
        assert.equal(box.querySelector('[data-su-scope] [data-card-theme-info]').dataset.cardThemeInfo, 'loaded');
        assert.equal(box.querySelector('[data-su-review] [data-card-theme-info]').dataset.cardThemeInfo, 'loaded');
        assert.equal(box.querySelector('[data-su-scope] [data-prop-tp="packHint"]').value, packId);
        assert.ok(box.querySelector('[data-su-review] .phx-prop-now').textContent.includes(PT.THEME_PACKS[packId].label), 'open review theme:pack now refreshed');
        assert.equal(docObj.activeElement?.dataset?.suPack, packId, 'focus restored to clicked pack card');

        // Clear when set calls resetThemeField
        await box.querySelector('[data-su-pack=""]').click();
        assert.equal(saves.at(-1).op, 'reset');
        assert.equal(layers.card.pack, undefined);

        // Apply pack again, then apply & undo AI proposal -> apps stays done (M7e)
        await box.querySelector(`[data-su-pack="${packId}"]`).click();
        await box.querySelector('[data-su-review] [data-prop-act="apply"]').click();
        await flush();
        await box.querySelector('[data-su-review] [data-prop-act="undo-last"]').click();
        await flush();
        assert.ok(box.querySelector('[data-su-done]'), 'apps stays done after undoing AI proposal because pack was applied');

        // cAvail flips false between render and click -> abort with toast, no fallback to chat
        toasts.length = 0;
        const savesBeforeFlip = saves.length;
        cardInfo = { available: false };
        await box.querySelector(`[data-su-pack="${packId}"]`).click();
        assert.equal(saves.length, savesBeforeFlip, 'must not silently fall back to chat');
        assert.ok(toasts.some(t => t.level === 'warning'));
        assert.equal(box.querySelector('[data-su-pack-target]').dataset.suPackTarget, 'chat');
        return true;
    };
    const out = await UISETUP.openStorySetup(api, { step: 'apps', target: 'card' });
    assert.ok(out.appliedSteps.includes('apps'));

    // 3. Abort on card-file change, chat-epoch change, and close
    for (const mode of ['cardfile', 'epoch', 'close']) {
        resetSt();
        makeChat();
        cardInfo = { available: true, kind: 'card', file: 'f1.json', loaded: true, hasTheme: false };
        let onChanges = 0;
        const dAb = deferred();
        const abApi = wrapApi({
            cardThemeInfo: () => cardInfo,
            getThemeModel: () => ({ ownerId: '', layers: { global: {}, card: {}, chat: {}, phone: {} }, resolved: PT.resolveTheme({}), cardInfo, apps: [], packs: PT.THEME_PACK_LIST }),
            setThemeField: async () => { await dAb.promise; return { ok: true }; },
        });
        let clickP = null;
        stCtx.callGenericPopup = async (box, _t, _m, popOpts) => {
            clickP = box.querySelector(`[data-su-pack="${packId}"]`).click();
            if (mode === 'cardfile') { cardInfo = { available: true, kind: 'card', file: 'f2.json', loaded: true, hasTheme: false }; dAb.resolve(); await clickP; }
            else if (mode === 'epoch') { IDX.state.chatEpoch++; dAb.resolve(); await clickP; }
            else { popOpts.onClosing(); dAb.resolve(); await clickP; }
            return true;
        };
        const abOut = await UISETUP.openStorySetup(abApi, { step: 'apps', target: 'card', onChange: () => { onChanges++; } });
        assert.equal(onChanges, 0, `${mode} abort must skip onChange`);
        assert.deepEqual(abOut.appliedSteps, [], `${mode} abort must not mark apps done`);
    }
});

test('P6A.2B T7: phonesim-theme proposal normalize/apply, palette colors, fixed weekdays/months, providerOpts & canForceRetry', async () => {
    resetSt();
    const m = makeChat();
    m.phoneTheme = { pack: 'noir-editorial' };
    const provider = AIP.getThemeProposeProvider();
    const rawItems = provider.parseItems({
        theme: {
            pack: 'cyberpunk-terminal',
            surfaceMode: 'dark',
            palette: {
                accent: 'hsl(200deg, 80%, 50%)',
                line: 'hsl(-10, 70%, 50%)',
                surface2: 'transparent',
                fg: 'white',
                bg: 'black',
            },
            fonts: { display: 'serif', body: 'humanist', mono: 'mono' },
            iconShape: PT.ICON_SHAPES[1],
            bezel: PT.BEZELS[1],
            bubbleStyle: PT.BUBBLE_STYLES[1],
            emojiBank: 'cyber',
            dateFormat: 'ymd',
            timeFormat: '12h',
            tld: '.net',
            currency: '₡',
            era: '2099',
            weekdays: ['Sol', 'Lun', 'Mar'],
            months: ['First', 'Second', 'Third'],
        },
    }, { m, opts: { target: 'chat' }, providerOpts: { includeStyled: true, includeDeep: true } });

    const proposal = AIP.normalizeProposal({ kind: 'appTheme', target: 'chat', items: rawItems });
    const rState = UIPROP.createReviewState(proposal, IDX.api, { prefix: 'phx-t7', dkeyPrefix: 't7' });
    const host = assertCleanHtml(UIPROP.renderProposalReview(proposal, IDX.api, { state: rState }), 't7-theme-review');
    const ctrl = UIPROP.bindProposalReview(host, IDX.api, rState);

    const idxOf = key => rState.drafts.findIndex(d => d.key === key);

    // Palette colors (hsl deg, negative hue, transparent, white, black) render b.col with aria-label on color picker and no word-diff
    for (const [k, exp] of [
        ['theme:palette.accent', 'hsl(200deg, 80%, 50%)'],
        ['theme:palette.line', 'hsl(-10, 70%, 50%)'],
        ['theme:palette.surface2', 'transparent'],
        ['theme:palette.fg', 'white'],
        ['theme:palette.bg', 'black'],
    ]) {
        const i = idxOf(k);
        assert.ok(i >= 0, `missing ${k}`);
        const card = host.querySelector(`[data-pi="${i}"]`);
        const hexIn = card.querySelector('[data-pf-kind="colorhex"]');
        const pickIn = card.querySelector('input[type="color"]');
        assert.ok(hexIn, `${k} must render colorhex`);
        assert.equal(hexIn.value, exp);
        assert.ok(pickIn && pickIn.getAttribute('aria-label'), `${k} color picker must have aria-label`);
        assert.equal(card.querySelector('.phx-diff-text'), null, `${k} must not render text word-diff`);
    }

    // Out-of-range hsla is rejected and reverted
    const accIdx = idxOf('theme:palette.accent');
    const accHex = host.querySelector(`[data-pi="${accIdx}"] [data-pf-kind="colorhex"]`);
    accHex.value = 'hsla(120, 150%, 50%, 2)';
    await accHex.dispatch('change');
    assert.equal(rState.drafts[accIdx].proposed, 'hsl(200deg, 80%, 50%)');
    assert.equal(accHex.value, 'hsl(200deg, 80%, 50%)');

    // Fixed-length weekdays (7) & months (12): labeled, no add button, clear sets '' without shifting
    const wdIdx = idxOf('theme:weekdays');
    const wdCard = host.querySelector(`[data-pi="${wdIdx}"]`);
    assert.equal(wdCard.querySelectorAll('input[data-pf-kind="str"]').length, 7);
    assert.equal(wdCard.querySelector('[data-pf-act="add"]'), null);
    assert.equal(wdCard.querySelector('[data-pf-act="del"]'), null);
    assert.ok(wdCard.textContent.includes('Mon') && wdCard.textContent.includes('Sun'));
    await wdCard.querySelector('[data-pf-act="clear"][data-pf-i="1"]').click();
    assert.deepEqual(rState.drafts[wdIdx].proposed, ['Sol', '', 'Mar', '', '', '', '']);
    const wdFri = host.querySelector(`[data-pi="${wdIdx}"]`).querySelectorAll('input[data-pf-kind="str"]')[4];
    wdFri.value = 'Ven';
    await wdFri.dispatch('change');
    assert.deepEqual(rState.drafts[wdIdx].proposed, ['Sol', '', 'Mar', '', 'Ven', '', '']);
    // Defensive add blocked & del clears instead of splicing
    assert.equal(UIPF.applyFieldAction(rState.drafts[wdIdx], { dataset: { pfAct: 'add', pfPath: '' } }, rState.ctx).changed, false);
    assert.equal(UIPF.applyFieldAction(rState.drafts[wdIdx], { dataset: { pfAct: 'del', pfPath: '', pfI: '0' } }, rState.ctx).changed, true);
    assert.equal(rState.drafts[wdIdx].proposed[0], '');
    assert.equal(rState.drafts[wdIdx].proposed[2], 'Mar');

    const moIdx = idxOf('theme:months');
    const moCard = host.querySelector(`[data-pi="${moIdx}"]`);
    assert.equal(moCard.querySelectorAll('input[data-pf-kind="str"]').length, 12);
    assert.equal(moCard.querySelector('[data-pf-act="add"]'), null);
    assert.ok(moCard.textContent.includes('January') && moCard.textContent.includes('December'));
    await moCard.querySelector('[data-pf-act="clear"][data-pf-i="0"]').click();
    assert.equal(rState.drafts[moIdx].proposed[0], '');
    assert.equal(rState.drafts[moIdx].proposed[1], 'Second');
    assert.equal(rState.drafts[moIdx].proposed.length, 12);

    // Pick pack: '' (None / classic) and apply through IDX.api.applyProposal
    const pkIdx = idxOf('theme:pack');
    const pkSel = host.querySelector(`[data-pi="${pkIdx}"] select`);
    const blankOpt = pkSel.querySelectorAll('option').find(o => o.textContent.includes('None'));
    assert.ok(blankOpt);
    pkSel.value = blankOpt.value;
    await pkSel.dispatch('change');
    assert.equal(rState.drafts[pkIdx].proposed, '');

    for (const d of rState.drafts) d.checked = true;
    const applyRes = await ctrl.applyTicked();
    ctrl.destroy();
    assert.equal(applyRes.ok, true);
    assert.equal(m.phoneTheme.pack, undefined, 'pack: "" clears existing pack');
    assert.equal(m.phoneTheme.palette.accent, 'hsl(200deg, 80%, 50%)');
    assert.equal(m.phoneTheme.palette.surface2, 'transparent');
    assert.equal(m.phoneTheme.surfaceMode, 'dark');
    assert.equal(m.phoneTheme.fonts.display, 'serif');
    assert.equal(m.phoneTheme.fonts.body, 'humanist');
    assert.equal(m.phoneTheme.fonts.mono, 'mono');
    assert.equal(m.phoneTheme.iconShape, PT.ICON_SHAPES[1]);
    assert.equal(m.phoneTheme.bezel, PT.BEZELS[1]);
    assert.equal(m.phoneTheme.bubbleStyle, PT.BUBBLE_STYLES[1]);
    assert.equal(m.phoneTheme.emojiBank, 'cyber');
    assert.equal(m.phoneTheme.dateFormat, 'ymd');
    assert.equal(m.phoneTheme.timeFormat, '12h');
    assert.equal(m.phoneTheme.tld, '.net');
    assert.equal(m.phoneTheme.currency, '₡');
    assert.equal(m.phoneTheme.era, '2099');
    assert.deepEqual(m.phoneTheme.weekdays, ['', '', 'Mar', '', 'Ven', '', '']);
    assert.equal(m.phoneTheme.months[0], '');
    assert.equal(m.phoneTheme.months[1], 'Second');

    // providerOpts forwarding (packHint, includeStyled: false, includeDeep: true)
    let seenRun = null;
    const fwdApi = wrapApi({
        propose: Object.assign({}, IDX.api.propose, {
            run: async (_kind, ro) => {
                if (ro && ro.estimateOnly) return { ok: true, estimate: { inputTokens: 10, totalTokens: 20 }, sources: [] };
                seenRun = ro;
                return { ok: true, proposal: AIP.normalizeProposal({ kind: 'appTheme', items: [] }) };
            },
        }),
    });
    stCtx.callGenericPopup = async box => {
        const ph = box.querySelector('[data-prop-tp="packHint"]');
        ph.value = 'arcane-parchment';
        await ph.dispatch('change');
        const stChk = box.querySelector('[data-prop-tp="includeStyled"]');
        stChk.checked = false;
        await stChk.dispatch('change');
        const dpChk = box.querySelector('[data-prop-tp="includeDeep"]');
        dpChk.checked = true;
        await dpChk.dispatch('change');
        await box.querySelector('[data-prop-go]').click();
        await flush();
        return false;
    };
    await UIPROP.openAiPropose(fwdApi, 'appTheme', {});
    assert.ok(seenRun && seenRun.providerOpts);
    assert.equal(seenRun.providerOpts.packHint, 'arcane-parchment');
    assert.equal(seenRun.providerOpts.includeStyled, false);
    assert.equal(seenRun.providerOpts.includeDeep, true);

    // L11: canForceRetry strictness
    const checkForce = async (resp, expectPrompt) => {
        let promptsN = 0;
        stCtx.callGenericPopup = async () => { promptsN++; return false; };
        const h = makeNode('div');
        const c = UIPROP.bindProposalReview(h, wrapApi({ applyProposal: async () => resp }),
            AIP.normalizeProposal({ kind: 'appTheme', target: 'card', items: [{ id: 'a', type: 'text', proposed: 'x', checked: true }] }));
        await c.applyTicked();
        c.destroy();
        assert.equal(promptsN, expectPrompt ? 1 : 0, `resp=${JSON.stringify(resp)}`);
    };
    await checkForce({ ok: false, status: 200, needsForce: true, unsupportedSchema: true, error: 'Schema v9' }, true);
    await checkForce({ ok: false, status: 200, corrupt: true, error: 'Bad JSON' }, true);
    await checkForce({ ok: false, status: 500, needsForce: true, corrupt: true, error: 'Server error' }, false);
    await checkForce({ ok: false, error: 'corrupt schema version overwrite force' }, false);
    await checkForce({ ok: false, needsForce: false, corrupt: true, error: 'Blocked' }, false);
});

test('P6A.2B T8: FOCUS_ATTRS restoration across class toggles, searchStudio label, and style.css 2B invariants', () => {
    // FOCUS_ATTRS restoration when is-on/is-here toggles
    const cases = [
        ['data-th-pack', 'noir-editorial'],
        ['data-th-scope', 'card'],
        ['data-th-screen', 'chat'],
        ['data-th-act', 'export'],
        ['data-th-range', 'radius'],
        ['data-pl-treset', 'pack'],
        ['data-pl-act', 'reset-home'],
        ['data-su-pack', 'cozy-pastel'],
    ];
    for (const [attr, val] of cases) {
        const root = makeNode('div');
        root.innerHTML = `<button class="btn is-on" ${attr}="other">A</button><button class="btn" ${attr}="${val}">B</button><button class="btn" ${attr}="third">C</button>`;
        root.querySelector(`[${attr}="${val}"]`).focus();
        const snap = UIH.captureUiState(root);
        root.innerHTML = `<button class="btn" ${attr}="other">A</button><button class="btn is-on is-here" ${attr}="${val}">B</button><button class="btn" ${attr}="third">C</button>`;
        UIH.restoreUiState(root, snap);
        assert.equal(docObj.activeElement?.getAttribute(attr), val, `focus restored for ${attr}`);
    }
    // Empty clear card restores via data-focus-key
    const pkRoot = makeNode('div');
    pkRoot.innerHTML = UITH.renderThemePackCardsHtml({ packs: PT.THEME_PACK_LIST, activePack: '', layerPack: '', attr: 'data-th-pack' });
    pkRoot.querySelector('[data-th-pack=""]').focus();
    const pkSnap = UIH.captureUiState(pkRoot);
    pkRoot.innerHTML = UITH.renderThemePackCardsHtml({ packs: PT.THEME_PACK_LIST, activePack: 'noir-editorial', layerPack: 'noir-editorial', attr: 'data-th-pack' });
    UIH.restoreUiState(pkRoot, pkSnap);
    assert.equal(docObj.activeElement?.getAttribute('data-focus-key'), 'th-pack-clear');

    // N5: searchStudio 'Home screen' matches renamed 'Home & Look'
    resetSt();
    makeChat();
    const hsHit = STUDIO.searchStudio('Home screen', IDX.api).find(h => h.kind === 'app' && h.app === '__home');
    assert.ok(hsHit && hsHit.label === 'Home & Look');

    // style.css balanced braces/parens and 2B/2A rules
    const css = readRepo('style.css');
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    let braces = 0;
    let parens = 0;
    for (const ch of stripped) {
        if (ch === '{') braces++;
        else if (ch === '}') { braces--; assert.ok(braces >= 0, 'unmatched } in style.css'); }
        else if (ch === '(') parens++;
        else if (ch === ')') { parens--; assert.ok(parens >= 0, 'unmatched ) in style.css'); }
    }
    assert.equal(braces, 0, 'style.css {} must be balanced');
    assert.equal(parens, 0, 'style.css () must be balanced');

    assert.ok(css.includes('#phx-popout[data-pop-mode="float"]:not(.is-sheet){'));
    assert.ok(css.includes('#phx-popout.is-compact:not(.is-sheet) .phx-tray:not(.is-open):not([data-open="1"]){display:none}'));
    assert.ok(css.includes('#phx-popout.is-docked:not(.is-sheet) .phx-pop-menu'));
    assert.ok(css.includes('#phx-popout.is-docked:not(.is-sheet) .phx-pop-actions{width:100%;box-sizing:border-box}'));
    assert.ok(css.includes('@container phx-pop (max-width:310px)'));
    const dirRule = (/\.phx-pop-director\[data-pop-director\]\{([^}]*)\}/.exec(css) || [])[1] || '';
    assert.ok(dirRule.includes('flex:0 0 auto'), '.phx-pop-director must set flex:0 0 auto');
    const barRule = (/\.phx-theme-bar\{([^}]*)\}/.exec(css) || [])[1] || '';
    assert.ok(barRule.includes('position:static'), '.phx-theme-bar must not overlap sticky preview');
    const pvRule = (/\.phx-theme-preview-col\{([^}]*)\}/.exec(css) || [])[1] || '';
    assert.ok(pvRule.includes('max-height:') && pvRule.includes('overflow-y:auto'));
    for (const sel of [
        '.phx-pop-director [hidden]',
        '.phx-theme-import-modal [hidden]',
        '.phx-setup-packs [hidden]',
        '.phx-theme-phonelook [hidden]',
        '.phx-theme-studio input[data-th-import][hidden]',
        '.phx-theme-studio [data-th-ic-fb][hidden]',
        '.phx-note[hidden]',
        '.phx-pl-lock-note[hidden]',
        '.phx-dir-tab:focus-visible',
        '.phx-dir-hacts [data-pop="unlock-bypass"]',
        '.phx-theme-blocked .phx-mchip .menu_button',
        '.phx-theme-import-btn',
        '.phx-theme-undo-btn',
        '.phx-theme-title',
        '.phx-theme-meta',
        '.phx-badge-warn',
    ]) {
        assert.ok(css.includes(sel), `style.css missing ${sel}`);
    }
});

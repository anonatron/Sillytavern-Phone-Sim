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
const PT = await import('../src/phone-theme.js');
const EV = await import('../src/events.js');
const RULES = await import('../src/rules.js');
const KITS_MOD = await import('../src/appkits.js');
const PM = await import('../src/phone-mechanics.js');
const PEA = await import('../src/phone-extra-apps.js');
const PC = await import('../src/photo-callbacks.js');
const SC = await import('../src/series-carry.js');
const UIH = await import('../src/ui-helpers.js');
const STUDIO = await import('../src/ui-studio.js');
const SETUI = await import('../src/ui-settings.js');
const UI = await import('../src/ui.js');
const UIIMM = await import('../src/ui-immersion.js');
const UISR = await import('../src/ui-series.js');
const UIPLOT = await import('../src/ui-plot.js');
const UIRULES = await import('../src/ui-rules.js');
const UIAPPS = await import('../src/ui-apps.js');
const UIAPPS_ST = await import('../src/ui-apps-studio.js');
const UITHEME = await import('../src/ui-theme.js');
const UISETUP = await import('../src/ui-setup.js');
const UITRIG = await import('../src/ui-triggers.js');
const UIMETA = await import('../src/ui-images-meta.js');
const UIPF = await import('../src/ui-propose-fields.js');
const UIASSIST = await import('../src/ui-assist.js');
const IDX = await import('../index.js');

const origCreateElement = docObj.createElement;
const origGetById = docObj.getElementById;
const STATIC_LEGACY_TOASTS = new Set([
    'Restored the default.',
    'This chat uses the all-chats settings again.',
    'Data saved.',
]);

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
        href: '',
        download: '',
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
        _totalListeners() {
            let n = 0;
            for (const arr of ls.values()) n += arr.length;
            return n;
        },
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
    assert.equal(node.querySelectorAll('script').length, 0, `${name}: unexpected <script> element`);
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

const readRepo = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const wrapApi = (overrides = {}) => Object.assign(Object.create(IDX.api), overrides);
const findByText = (root, sel, needle) => root.querySelectorAll(sel).find(el => el.textContent.includes(needle)) || null;
const optValByLabel = (selEl, needle) => {
    const o = selEl.querySelectorAll('option').find(x => x.textContent.includes(needle));
    assert.ok(o, `option containing "${needle}" not found`);
    return o.value;
};
function deferred() {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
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
    stCtx._chatId = 'chat-p6c2b';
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
    IDX.state.memory.file = 'phonesim-chat-p6c2b.json';
    IDX.state.memory.loadError = null;
    IDX.state.memory.save = () => {};
    IDX.state.memory.mem = null;
    IDX.state.pop = { pov: 'bob', screen: '', bypassLock: false };
    IDX.state.snoop = null;
    IDX.state.activeBurners = Object.create(null);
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
    s.photos.callbacks = Object.assign({}, PC.DEFAULT_PHOTO_CALLBACKS);
    s.weather = Object.assign({}, IDX.api.DEFAULTS.weather, { askStart: false, autoWeatherAlerts: false });
    s.phoneTheme = null;
    s.phoneLook = Object.assign({}, PT.DEFAULT_PHONE_LOOK);
    s.cardOptInApps = {};
    return s;
}

function makeChat(chatId = 'chat-p6c2b') {
    const m = MEM.emptyMemory(chatId);
    m.clock = { day: 3, date: '2026-10-14', time: '09:41' };
    m.turn = 8;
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
    m.cast.shadow_9 = {
        id: 'shadow_9', name: 'Veiled Agent', handle: 'veil9', hasPhone: false, kind: 'mystery',
        mystery: {
            hideFromMe: true, revealed: false,
            truth: 'crimson_lantern_cipher_key',
        },
    };
    m.quests = [
        {
            id: 'arc_ferry',
            title: 'Missing Ferry Log',
            name: 'Missing Ferry Log',
            status: 'active',
            premise: 'TOP_SECRET_ARC_PREMISE_NEVER_SHOW',
            clues: [],
        },
        {
            id: 'arc_hidden',
            title: 'Secret Vault Arc',
            status: 'active',
            hideFromMe: true,
            premise: 'HIDDEN_VAULT_PREMISE_NEVER_SHOW',
            clues: [],
        },
    ];
    IDX.state.memory.mem = m;
    IDX.runWeather(true, { silent: true });
    IDX.rebuildEngine();
    return m;
}

/* ------------------------------------------------------------------ 1. Manifest, Static & CSS */

test('P6C.2B: manifest semver >= 4.49.0, 6 hubs, ui.js exports, static UI & style.css invariants', () => {
    const manifest = JSON.parse(readRepo('manifest.json'));
    const [maj, min, pat] = String(manifest.version).split('.').map(Number);
    assert.ok(
        maj > 4 || (maj === 4 && (min > 49 || (min === 49 && pat >= 0))),
        `expected manifest.version >= 4.49.0, got ${manifest.version}`,
    );
    assert.equal(STUDIO.STUDIO_HUBS.length, 6, 'keep the 6 top-level Studio hubs intact');
    assert.equal(typeof UI.formatLockedLine, 'function');
    assert.equal(typeof UI.mergeLockedLines, 'function');

    const uiFiles = readdirSync(new URL('../src/', import.meta.url)).filter(f => /^ui.*\.js$/.test(f));
    assert.ok(uiFiles.includes('ui-immersion.js'));
    assert.ok(uiFiles.includes('ui-series.js'));
    for (const f of uiFiles) {
        const src = readRepo(`src/${f}`);
        assert.ok(!src.includes('onClosingCheck'), `${f}: must use onClosing, not onClosingCheck`);
        assert.ok(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(src), `${f}: inline on*= attribute found`);
        if (f !== 'ui.js') {
            assert.ok(!/\bdata-reset\s*=/.test(src), `${f}: must not use data-reset`);
            assert.ok(!/<[a-z][^>]*\sdata-reset(?:\s|>|=|\/)/i.test(src), `${f}: must not use valueless data-reset`);
        }
    }
    for (const f of ['src/ui-immersion.js', 'src/ui-series.js']) {
        const src = readRepo(f);
        assert.ok(!/\btoastr\./.test(src), `${f}: route all toasts through safeToast`);
        assert.ok(!/\baboutIds?\s*:/.test(src), `${f}: omit aboutId/aboutIds to prevent linkedTo oracles`);
    }
    assert.ok(readRepo('src/ui-series.js').includes('onClosing:'), 'openSeriesCarry uses onClosing');

    const css = readRepo('style.css');
    assert.ok(!/\.phx-pov\b/.test(css), 'style.css must not contain .phx-pov');
    assert.ok(css.includes('.phx-st-pov'), 'style.css keeps .phx-st-pov');
    assert.ok(!/rgba\(\s*255\s*,\s*255\s*,\s*255/i.test(css), 'style.css must not contain rgba(255, 255, 255');
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, 'balanced CSS braces');
    assert.equal((css.match(/\(/g) || []).length, (css.match(/\)/g) || []).length, 'balanced CSS parens');
    assert.ok(css.includes('.phx-imm-panel[hidden]') && css.includes('display:none!important'));
    assert.ok(css.includes('.phx-series-modal .phx-row > .menu_button'), 'N5: series modal row button natural width');
    for (const cls of ['phx-oi-char', 'phx-la-char', 'phx-cb-box']) {
        assert.ok(css.includes(`.phx-manager .${cls} .menu_button[hidden]`), `N5: missing ${cls} hidden parity selector`);
    }
    for (const cls of ['.phx-imm-panel', '.phx-oi-row', '.phx-sr-panel', '.phx-series-modal', '.phx-cb-preview', '.phx-sr-only']) {
        assert.ok(css.includes(cls), `style.css missing ${cls}`);
    }
});

/* ------------------------------------------------------------------ 2. Opt-In Built-In Apps */

test('P6C.2B: opt-in apps toggles (card/chat/phone), precedence, Inherit, Fill gating, clock 0-token, Phone & Look, ui-setup', async () => {
    resetSt();
    const m = makeChat();
    m.cast.alex_1 = { id: 'alex_1', name: 'Alex One', handle: 'alex1', hasPhone: true, kind: 'character' };

    const fillCalls = [];
    const api = wrapApi({
        fillExtraApp: async (appId, opts) => { fillCalls.push({ appId, opts }); return { ok: true, added: 2 }; },
    });

    const host = makeNode('div');
    const ui = { idSuffix: '-oi1', openMap: new Map() };
    const ctrl = UIIMM.renderOptInAppsPanel(host, api, ui);
    assertCleanTree(host, 'optin:chat');

    // All 5 apps present, default off, clock strictly 0-token and never fillable
    assert.deepEqual(
        host.querySelectorAll('[data-oi-row]').map(r => r.dataset.oiRow),
        [...PEA.OPT_IN_APP_IDS],
    );
    for (const id of PEA.OPT_IN_APP_IDS) {
        const row = host.querySelector(`[data-oi-row="${id}"]`);
        assert.equal(row.dataset.oiEffective, 'off');
        assert.equal(row.dataset.oiSource, 'default');
        assert.equal(row.querySelector(`[data-oi-inherit="${id}"]`).disabled, true);
        if (id === 'clock') {
            assert.equal(row.querySelector('[data-oi-fill]'), null, 'clock has no Fill button');
            assert.ok(row.querySelector('[data-oi-zerotok="1"]'), 'clock has 0-token badge');
        } else {
            const fb = row.querySelector(`[data-oi-fill="${id}"]`);
            assert.ok(fb, `${id} has Fill button`);
            assert.equal(fb.disabled, true, `${id} Fill disabled while off`);
        }
    }

    // Even if canFillApp is stubbed to return true for everything, clock stays non-fillable;
    // when canFillApp returns false for wallet, wallet Fill button disappears.
    const gatedHost = makeNode('div');
    const gatedCtrl = UIIMM.renderOptInAppsPanel(gatedHost, wrapApi({
        canFillApp: p => p.id !== 'wallet',
        fillExtraApp: async () => ({ ok: true, added: 1 }),
    }), { idSuffix: '-oig' });
    assert.equal(gatedHost.querySelector('[data-oi-fill="clock"]'), null);
    assert.equal(gatedHost.querySelector('[data-oi-fill="wallet"]'), null);
    assert.ok(gatedHost.querySelector('[data-oi-fill="maps"]'));
    gatedCtrl.destroy();

    // Card scope -> On
    await host.querySelector('[data-oi-tab="card"]').click();
    assertCleanTree(host, 'optin:card');
    const cardSel = host.querySelector('[data-oi-val="wallet"]');
    cardSel.value = 'on';
    await cardSel.dispatch('change');
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiEffective, 'on');
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiSource, 'card');

    // Chat scope inherits card, then overrides to Off
    await host.querySelector('[data-oi-tab="chat"]').click();
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiEffective, 'on');
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiSource, 'card');
    assert.equal(host.querySelector('[data-oi-val="wallet"]').value, 'inherit');
    const chatSel = host.querySelector('[data-oi-val="wallet"]');
    chatSel.value = 'off';
    await chatSel.dispatch('change');
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiEffective, 'off');
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiSource, 'chat');

    // Phone scope overrides chat to On for Bob (hidden mystery excluded from picker)
    await host.querySelector('[data-oi-tab="phone"]').click();
    assertCleanTree(host, 'optin:phone');
    const ownerSel = host.querySelector('[data-oi-owner]');
    assert.ok(!ownerSel.textContent.includes('Nightcaller'));
    assert.ok(!ownerSel.textContent.includes('Veiled Agent'));
    ownerSel.value = optValByLabel(ownerSel, 'Bob');
    await ownerSel.dispatch('change');
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiEffective, 'off');
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiSource, 'chat');
    const phSel = host.querySelector('[data-oi-val="wallet"]');
    phSel.value = 'on';
    await phSel.dispatch('change');
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiEffective, 'on');
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiSource, 'phone');

    // Fill enabled for wallet on Bob's phone
    const fillBtn = host.querySelector('[data-oi-fill="wallet"]');
    assert.equal(fillBtn.disabled, false);
    await fillBtn.click();
    assert.equal(fillCalls.length, 1);
    assert.equal(fillCalls[0].appId, 'wallet');
    assert.equal(fillCalls[0].opts.ownerId, 'bob');

    // Inherit resets phone -> chat, then chat -> card
    await host.querySelector('[data-oi-inherit="wallet"]').click();
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiSource, 'chat');
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiEffective, 'off');
    await host.querySelector('[data-oi-tab="chat"]').click();
    await host.querySelector('[data-oi-inherit="wallet"]').click();
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiSource, 'card');
    assert.equal(host.querySelector('[data-oi-row="wallet"]').dataset.oiEffective, 'on');

    ctrl.destroy();
    assert.equal(host._totalListeners(), 0, 'opt-in panel removes all listeners on destroy');

    // No-chat mode opens on card scope and disables chat/phone tabs
    const savedMem = IDX.state.memory.mem;
    IDX.state.memory.mem = null;
    IDX.state.chatEpoch++;
    const ncHost = makeNode('div');
    const ncCtrl = UIIMM.renderOptInAppsPanel(ncHost, api, { idSuffix: '-oinc' });
    assert.equal(ncHost.querySelector('[data-optin-apps-panel]').dataset.oiActiveScope, 'card');
    assert.equal(ncHost.querySelector('[data-oi-tab="chat"]').disabled, true);
    assert.equal(ncHost.querySelector('[data-oi-tab="phone"]').disabled, true);
    ncCtrl.destroy();
    IDX.state.memory.mem = savedMem;
    IDX.state.chatEpoch++;

    // ui-apps.js __optin sidebar mount & count badge
    const appsHost = makeNode('div');
    const appsUi = { appSel: '__optin', openMap: new Map(), idSuffix: '-ap1' };
    const appsCleanup = UIAPPS.renderAppsTab(appsHost, api, appsUi);
    assertCleanTree(appsHost, 'ui-apps:__optin');
    assert.ok(appsHost.querySelector('[data-asel="__optin"]').textContent.includes('1/5 on'));
    assert.ok(appsHost.querySelector('[data-optin-apps-panel]'));
    if (typeof appsCleanup === 'function') appsCleanup();
    else if (appsCleanup && typeof appsCleanup.destroy === 'function') appsCleanup.destroy();

    // Character editor Phone & Look helpers preserve raw non-slugged cast key & mask hidden owner
    const coiHtml = UIIMM.phoneOptInSectionHtml('alex_1', api, { idSuffix: '-c1' });
    const coiNode = assertCleanHtml(coiHtml, 'char-optin:alex_1');
    assert.equal(coiNode.querySelector('[data-char-optin]').dataset.charOptin, 'alex_1');
    assert.equal(coiNode.querySelector('[data-oi-fill="clock"]'), null);
    const mapsSel = coiNode.querySelector('[data-oi-val="maps"]');
    mapsSel.value = 'on';
    assert.equal(await UIIMM.handlePhoneOptInChange(mapsSel, 'alex_1', api), true);
    assert.equal(IDX.api.resolveOptInApps('alex1').maps, true);

    const claNode = assertCleanHtml(UIIMM.phoneLockedAppsSectionHtml('alex_1', api, { idSuffix: '-c1' }), 'char-la:alex_1');
    assert.equal(claNode.querySelector('[data-char-locked-apps]').dataset.charLockedApps, 'alex_1');
    const notesChk = claNode.querySelector('[data-la-app="notes"]');
    assert.ok(notesChk);
    notesChk.checked = true;
    assert.equal(await UIIMM.handlePhoneOptInChange(notesChk, 'alex_1', api), true);
    assert.ok(IDX.api.getDeviceState('alex1').lockedApps.includes('notes'));

    const hidLa = assertCleanHtml(UIIMM.phoneLockedAppsSectionHtml('shadow_9', api, { idSuffix: '-c2' }), 'char-la:hidden');
    assert.equal(hidLa.querySelectorAll('[data-la-app]').length, 0);
    assert.ok(hidLa.textContent.includes('Hidden while this mystery is hidden'));

    // ui-setup.js renders kind === 'opt-in-app' badges & notes cleanly on step 'apps'
    let setupBox = null;
    const setupGate = deferred();
    stCtx.callGenericPopup = async el => { setupBox = el; return setupGate.promise; };
    const setupApi = wrapApi({
        propose: Object.assign(Object.create(IDX.api.propose), {
            optInApps: () => [
                { id: 'wallet', kind: 'opt-in-app', label: 'Wallet', icon: '💳', desc: 'Balances', enabled: true, fillable: true, source: 'card' },
                { id: 'clock', kind: 'opt-in-app', label: 'Clock', icon: '⏰', desc: 'Alarms', enabled: false, source: 'default' },
                { id: 'maps', kind: 'opt-in-app', label: 'Maps', icon: '🗺', desc: 'Places', enabled: false, fillable: true, source: { bad: 1 } },
                { id: 'music', kind: 'opt-in-app', label: 'Music', icon: '🎵', desc: 'Tracks', enabled: false, fillable: true, source: 'bogus_src' },
                { id: 'news', kind: 'base', label: 'News', icon: '📰', desc: 'Feed', enabled: true },
            ],
        }),
        canFillApp: () => true,
    });
    const sp = UISETUP.openStorySetup(setupApi, { step: 'apps' });
    await flush();
    if (!setupBox.querySelector('[data-su-optin="wallet"]')) {
        await setupBox.querySelector('[data-su-step="apps"]').click();
        await flush();
    }
    assertCleanTree(setupBox, 'ui-setup:apps');
    const suWallet = setupBox.querySelector('[data-su-optin="wallet"]');
    const suClock = setupBox.querySelector('[data-su-optin="clock"]');
    const suMaps = setupBox.querySelector('[data-su-optin="maps"]');
    const suMusic = setupBox.querySelector('[data-su-optin="music"]');
    assert.ok(suWallet && suWallet.textContent.includes('0-token · optional AI fill') && suWallet.textContent.includes('card'));
    assert.ok(suClock && suClock.textContent.includes('0-token') && !suClock.textContent.includes('optional AI fill'));
    assert.ok(suMaps && !suMaps.textContent.includes('[object'));
    assert.ok(suMusic && !suMusic.textContent.includes('bogus_src'));
    assert.equal(setupBox.querySelector('[data-su-optin="news"]'), null);
    setupGate.resolve(true);
    await sp;
});

/* ------------------------------------------------------------------ 3. Snooping */

test('P6C.2B: Snooping launcher, options, bypass, app locks, passcodeHint masking, audit log & no-chat', async () => {
    resetSt();
    // No-chat fallback
    const ncHost = makeNode('div');
    const ncCtrl = UIIMM.renderImmersionPanel(ncHost, IDX.api, { idSuffix: '-nc' });
    assert.ok(ncHost.textContent.includes('Open a chat'));
    ncCtrl.destroy();

    const m = makeChat();
    IDX.api.setDeviceState('bob', { passcode: '4321', passcodeHint: 'obsidian_harbor_syndicate_boss', locked: true });
    IDX.api.setAppLocked('bob', 'notes', true);
    m.appState = m.appState || {};
    m.appState.bob = {
        notes: {
            items: [{ id: 'n_lock1', title: 'Safe code', body: '9999', locked: true }],
            deleted: [{ id: 'n_del1', title: 'Deleted draft', body: 'old', locked: true }],
        },
    };
    m.extraApps = m.extraApps || {};
    m.extraApps.bob = {
        voicememos: {
            items: [{ id: 'vm_lock1', title: 'Pier tape', locked: true, pin: '1234' }],
        },
    };

    const popCalls = [];
    const bypassCalls = [];
    const bypassResults = [];
    const api = wrapApi({
        openPopout: opts => popCalls.push(opts),
        bypassSnoop: payload => {
            bypassCalls.push(payload);
            const res = IDX.api.bypassSnoop(payload);
            bypassResults.push({ kind: payload && payload.kind, res });
            return res;
        },
    });

    const host = makeNode('div');
    const ui = { idSuffix: '-sn1', openMap: new Map(), immSub: 'snoop' };
    const ctrl = UIIMM.renderImmersionPanel(host, api, ui);
    assertCleanTree(host, 'snoop:init');

    // Hidden characters excluded from pickers; spoiler passcodeHint masked
    const vSel = host.querySelector('[data-sn-f="viewerId"]');
    const tSel = host.querySelector('[data-sn-f="targetId"]');
    assert.ok(!vSel.textContent.includes('Nightcaller'));
    assert.ok(!tSel.textContent.includes('Veiled Agent'));
    assert.ok(!host.innerHTML.includes('obsidian_harbor_syndicate_boss'));

    const hintEl = host.querySelector('[data-sn-f="passcodeHint"]');
    assert.equal(hintEl.dataset.snRedacted, '1');
    assert.equal(hintEl.value, '');
    assert.equal(hintEl.placeholder, UIIMM.REDACTED_TEXT);
    // Blank change preserves redacted hint; Clear button clears it
    hintEl.value = '';
    await hintEl.dispatch('change');
    assert.equal(IDX.api.getDeviceState('bob').passcodeHint, 'obsidian_harbor_syndicate_boss');
    await host.querySelector('[data-sn-clr="passcodeHint"]').click();
    assert.equal(IDX.api.getDeviceState('bob').passcodeHint, '');
    const hintEl2 = host.querySelector('[data-sn-f="passcodeHint"]');
    hintEl2.value = 'Birth year';
    await hintEl2.dispatch('change');
    assert.equal(IDX.api.getDeviceState('bob').passcodeHint, 'Birth year');

    // Toggle app lock for mail
    const mailLbl = findByText(host, '.phx-chips label', 'Mail');
    assert.ok(mailLbl);
    const mailChk = mailLbl.querySelector('[data-sn-lock]');
    mailChk.checked = true;
    await mailChk.dispatch('change');
    assert.ok(IDX.api.getDeviceState('bob').lockedApps.includes('mail'));

    // Launch session (Alice -> Bob) with leaveTrace on via Start & open phone
    const lt = host.querySelector('[data-sn-f="leaveTrace"]');
    lt.checked = true;
    await lt.dispatch('change');
    await host.querySelector('[data-sn-act="start-open"]').click();
    assertCleanTree(host, 'snoop:active');
    assert.ok(host.querySelector('[data-sn-active="1"]'));
    assert.equal(popCalls.length, 1);
    assert.equal(popCalls[0].pov, 'bob');

    // Bypass device while still in snoop mode (locked), then test options & remaining bypass kinds
    const devBtn = host.querySelector('[data-sn-bypass="device"]');
    assert.equal(devBtn.disabled, false, 'device starts locked in snoop mode');
    await devBtn.click();

    // Active session options (leaveTrace, allowDeleted, mode)
    const optAd = host.querySelector('[data-sn-opt="allowDeleted"]');
    optAd.checked = true;
    await optAd.dispatch('change');
    assert.equal(PM.publicSnoopState(m, IDX.state).allowDeleted, true);
    const optLt = host.querySelector('[data-sn-opt="leaveTrace"]');
    optLt.checked = false;
    await optLt.dispatch('change');
    assert.equal(PM.publicSnoopState(m, IDX.state).leaveTrace, false);
    const optMode = host.querySelector('[data-sn-opt="mode"]');
    optMode.value = 'borrowed';
    await optMode.dispatch('change');
    assert.equal(PM.publicSnoopState(m, IDX.state).mode, 'borrowed');

    // Bypass hidden, app, note, memo, all
    await host.querySelector('[data-sn-bypass="hidden"]').click();
    await host.querySelector('[data-sn-bypass="app"]').click();
    await host.querySelector('[data-sn-bypass="note"]').click();
    await host.querySelector('[data-sn-bypass="memo"]').click();
    await host.querySelector('[data-sn-bypass="all"]').click();
    const kinds = bypassCalls.map(c => c.kind);
    for (const k of ['device', 'hidden', 'app', 'note', 'memo', 'all']) {
        assert.ok(kinds.includes(k), `expected bypass kind ${k}, got ${kinds.join(',')}`);
        const hit = bypassResults.find(r => r.kind === k);
        assert.equal(hit?.res?.ok, true, `expected bypassSnoop(${k}) ok:true, got ${JSON.stringify(hit?.res)}`);
    }
    assert.ok(bypassCalls.find(c => c.kind === 'app').id);
    assert.ok(bypassCalls.find(c => c.kind === 'note').id);
    assert.equal(bypassCalls.find(c => c.kind === 'memo').id, 'vm_lock1');

    // Audit log & markSnoopCaught (also verify hidden underscore-key viewer stays masked)
    const logRows = host.querySelectorAll('[data-sn-log-row]');
    assert.ok(logRows.length >= 1, 'leaveTrace start created an audit row');
    const caughtBtn = logRows[0].querySelector('[data-sn-caught]');
    await caughtBtn.click();
    assert.ok(host.querySelector('[data-sn-log-list]').textContent.includes('Caught'));

    // End session
    await host.querySelector('[data-sn-act="end"]').click();
    assert.equal(host.querySelector('[data-sn-active="1"]'), null);
    ctrl.destroy();

    // Hidden character with slugged ID in audit log is masked
    const lHost = makeNode('div');
    const lCtrl = UIIMM.renderImmersionPanel(lHost, wrapApi({
        getSnoopLog: () => [{ id: 'lg_1', viewerId: 'shadow9', targetId: 'bob', kind: 'open', detail: 'Saw crimson_lantern_cipher_key', caught: false, caughtRisk: 'high' }],
    }), { idSuffix: '-snl', immSub: 'snoop' });
    const lText = lHost.querySelector('[data-sn-log-list]').textContent;
    assert.ok(lText.includes('Hidden character'));
    assert.ok(!lText.includes('shadow9') && !lText.includes('Veiled Agent') && !lText.includes('crimson_lantern_cipher_key'));
    lCtrl.destroy();
});

/* ------------------------------------------------------------------ 4. Burners */

test('P6C.2B: Burners CRUD, channels, hidden mystery/knower keep, secretName masking, hideFromMe reveal/hide', async () => {
    resetSt();
    const m = makeChat();
    const host = makeNode('div');
    const ctrl = UIIMM.renderImmersionPanel(host, IDX.api, { idSuffix: '-bn1', openMap: new Map(), immSub: 'burners' });
    assertCleanTree(host, 'burners:init');

    // Create burner with XSS-like label & specific channels
    const owSel = host.querySelector('[data-bn-f="ownerId"]');
    owSel.value = optValByLabel(owSel, 'Alice');
    await owSel.dispatch('change');
    host.querySelector('[data-bn-f="label"]').value = 'Harbor <img src=x onerror=alert(1)>';
    host.querySelector('[data-bn-f="handle"]').value = 'nightwire';
    host.querySelector('[data-bn-f="number"]').value = '555-0148';
    host.querySelector('[data-bn-f="email"]').value = 'wire@relay.example';
    host.querySelector('[data-bn-f="secretName"]').value = 'Aurelia Vance';
    for (const ch of host.querySelectorAll('[data-bn-ch]')) {
        ch.checked = ch.dataset.bnCh === 'chats' || ch.dataset.bnCh === 'mail';
    }
    const bobKn = findByText(host, 'label', 'Bob').querySelector('[data-bn-kn]');
    assert.ok(bobKn);
    bobKn.checked = true;
    await host.querySelector('[data-bn-act="save"]').click();
    assertCleanTree(host, 'burners:created');
    assert.equal(m.burners.length, 1);
    const b1 = m.burners[0];
    assert.equal(b1.handle, 'nightwire');
    assert.deepEqual(b1.channels, ['chats', 'mail']);
    assert.ok(b1.knowers.includes('bob'));
    assert.equal(b1.secretName, 'Aurelia Vance');
    // secretName is masked in editor (no spoiler leak)
    assert.ok(!host.innerHTML.includes('Aurelia Vance'));
    assert.equal(host.querySelector('[data-bn-f="secretName"]').dataset.bnRedacted, '1');
    // Raw burner ID is tokenized, not printed in DOM
    assert.ok(!host.innerHTML.includes(b1.id));

    // Select & clear active line
    await host.querySelector('[data-bn-use]').click();
    assert.equal(PM.getSelectedBurnerId(IDX.state, 'alice'), b1.id);
    assert.ok(host.querySelector('[data-bn-row]').textContent.includes('Selected'));
    await host.querySelector('[data-bn-use]').click();
    assert.equal(PM.getSelectedBurnerId(IDX.state, 'alice'), '');

    // Toggle disable & re-enable
    await host.querySelector('[data-bn-toggle]').click();
    assert.equal(m.burners[0].active, false);
    await host.querySelector('[data-bn-toggle]').click();
    assert.equal(m.burners[0].active, true);

    // Preserve linked hidden mystery & hidden knower & redacted secretName on update
    m.burners[0].linkedMysteryId = 'ghost';
    m.burners[0].knowers = ['bob', 'ghost'];
    await host.querySelector('[data-bn-act="new"]').click();
    await host.querySelector('[data-bn-sel]').click();
    assert.ok(!host.innerHTML.includes('Nightcaller'));
    assert.ok(host.querySelector('[data-bn-f="linkedMysteryId"]').textContent.includes('linked hidden mystery'));
    assert.ok(host.textContent.includes('1 hidden knower preserved'));
    host.querySelector('[data-bn-f="label"]').value = 'Harbor SIM 2';
    await host.querySelector('[data-bn-act="save"]').click();
    assert.equal(m.burners[0].label, 'Harbor SIM 2');
    assert.equal(m.burners[0].linkedMysteryId, 'ghost');
    assert.equal(m.burners[0].secretName, 'Aurelia Vance');
    assert.ok(m.burners[0].knowers.includes('ghost'));

    // hideFromMe masks immediately; cancel keeps masked; confirm reveals; Hide re-masks
    const hChk = host.querySelector('[data-bn-f="hideFromMe"]');
    hChk.checked = true;
    await hChk.dispatch('change');
    await host.querySelector('[data-bn-act="save"]').click();
    assert.ok(host.querySelector('[data-bn-locked="1"]'));
    assert.ok(host.querySelector('[data-bn-locked-editor="1"]'));
    assert.ok(!host.innerHTML.includes('Harbor SIM 2') && !host.innerHTML.includes('nightwire') && !host.innerHTML.includes('555-0148'));

    stCtx.callGenericPopup = async () => false;
    await host.querySelector('[data-bn-locked-editor] [data-bn-reveal]').click();
    assert.ok(host.querySelector('[data-bn-locked-editor="1"]'));

    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-bn-locked-editor] [data-bn-reveal]').click();
    assert.equal(host.querySelector('[data-bn-f="handle"]').value, 'nightwire');
    await host.querySelector('[data-bn-row] [data-bn-reveal]').click();
    assert.ok(host.querySelector('[data-bn-locked-editor="1"]'));

    // Delete prompt on locked burner never leaks label/handle
    let delPrompt = '';
    stCtx.callGenericPopup = async html => { delPrompt = String(html); return true; };
    await host.querySelector('[data-bn-del]').click();
    assert.ok(delPrompt.includes('hidden burner'));
    assert.ok(!delPrompt.includes('Harbor SIM') && !delPrompt.includes('nightwire'));
    assert.equal(m.burners.length, 0);
    ctrl.destroy();
});

/* ------------------------------------------------------------------ 5. Broadcast Alerts */

test('P6C.2B: Broadcast Alerts composer, viewer dismiss, clear/remove, weather sync, hideFromMe & autoWeatherAlerts', async () => {
    const s = resetSt();
    const m = makeChat();
    const syncCalls = [];
    const api = wrapApi({
        syncWeatherAdvisoryAlerts: (model, opts) => {
            syncCalls.push({ model, opts });
            return { created: [{ id: 'wx_a1' }] };
        },
    });
    const host = makeNode('div');
    const ctrl = UIIMM.renderImmersionPanel(host, api, { idSuffix: '-al1', openMap: new Map(), immSub: 'alerts' });
    assertCleanTree(host, 'alerts:init');

    // weather.autoWeatherAlerts default off + standalone toggle & data-sreset
    const autoChk = host.querySelector('[data-s="weather.autoWeatherAlerts"]');
    assert.ok(autoChk && autoChk.checked === false);
    autoChk.checked = true;
    await autoChk.dispatch('change');
    assert.equal(s.weather.autoWeatherAlerts, true);
    await host.querySelector('[data-sreset="weather.autoWeatherAlerts"]').click();
    assert.equal(s.weather.autoWeatherAlerts, false);

    // Sync weather advisories
    await host.querySelector('[data-al-act="sync-wx"]').click();
    assert.equal(syncCalls.length, 1);
    assert.equal(syncCalls[0].opts.autoWeatherAlerts, true);
    assert.equal(syncCalls[0].opts.enabled, undefined);
    assert.ok(host.querySelector('[data-al-msg]').textContent.includes('Synced 1 new weather alert'));

    // Validation on empty title/body
    await host.querySelector('[data-al-act="create"]').click();
    assert.ok(host.querySelector('[data-al-msg]').textContent.includes('Enter an alert title'));

    // Create targeted alert with XSS payload
    host.querySelector('[data-al-f="kind"]').value = 'curfew';
    host.querySelector('[data-al-f="severity"]').value = 'extreme';
    host.querySelector('[data-al-f="title"]').value = 'Curfew <script>x</script>';
    host.querySelector('[data-al-f="body"]').value = 'Stay indoors.';
    host.querySelector('[data-al-f="issuer"]').value = 'Harbor Watch';
    host.querySelector('[data-al-f="area"]').value = 'North Docks';
    host.querySelector('[data-al-f="expiresMin"]').value = '120';
    host.querySelector('[data-al-f="pinned"]').checked = true;
    const aliceTg = findByText(host, 'details label', 'Alice').querySelector('[data-al-tg]');
    aliceTg.checked = true;
    await aliceTg.dispatch('change');
    await host.querySelector('[data-al-act="create"]').click();
    assertCleanTree(host, 'alerts:created');
    assert.equal(m.alerts.length, 1);
    assert.equal(m.alerts[0].kind, 'curfew');
    assert.equal(m.alerts[0].severity, 'extreme');
    assert.deepEqual(m.alerts[0].targets, ['alice']);
    assert.ok(!host.innerHTML.includes(m.alerts[0].id));

    // View as Bob -> targeted alert hidden; View as Alice -> visible & dismissible
    const vSel = host.querySelector('[data-al-filter="viewer"]');
    vSel.value = optValByLabel(vSel, 'Bob');
    await vSel.dispatch('change');
    assert.equal(host.querySelectorAll('[data-al-row]').length, 0);

    const vSel2 = host.querySelector('[data-al-filter="viewer"]');
    vSel2.value = optValByLabel(vSel2, 'Alice');
    await vSel2.dispatch('change');
    assert.equal(host.querySelectorAll('[data-al-row]').length, 1);
    await host.querySelector('[data-al-dismiss]').click();
    assert.equal(host.querySelectorAll('[data-al-row]').length, 0);

    // Back to author view -> clear, include inactive, remove
    const vSel3 = host.querySelector('[data-al-filter="viewer"]');
    vSel3.value = '';
    await vSel3.dispatch('change');
    await host.querySelector('[data-al-clear]').click();
    assert.equal(m.alerts[0].active, false);
    assert.equal(host.querySelectorAll('[data-al-row]').length, 0);
    const inChk = host.querySelector('[data-al-filter="inactive"]');
    inChk.checked = true;
    await inChk.dispatch('change');
    assert.equal(host.querySelectorAll('[data-al-row]').length, 1);
    await host.querySelector('[data-al-del]').click();
    assert.equal(m.alerts.length, 0);

    // hideFromMe alert is masked until revealed
    host.querySelector('[data-al-f="title"]').value = 'Secret Lockdown';
    host.querySelector('[data-al-f="body"]').value = 'Code Amber 9';
    host.querySelector('[data-al-f="hideFromMe"]').checked = true;
    await host.querySelector('[data-al-act="create"]').click();
    assert.ok(host.querySelector('[data-al-locked="1"]'));
    assert.ok(!host.innerHTML.includes('Secret Lockdown') && !host.innerHTML.includes('Code Amber 9'));
    await host.querySelector('[data-al-reveal]').click();
    assert.ok(host.querySelector('[data-al-list]').textContent.includes('Secret Lockdown'));
    ctrl.destroy();
});

/* ------------------------------------------------------------------ 6. Clues, Tokenization, Multi-Mount & XSS */

test('P6C.2B: Clues CRUD, arc link/unlink without premise, filter-oracle safety, tokenization, idSuffix & destroy', async () => {
    resetSt();
    const m = makeChat();
    const host = makeNode('div');
    const ctrl = UIIMM.renderImmersionPanel(host, IDX.api, { idSuffix: '-cl1', openMap: new Map(), immSub: 'clues' });
    assertCleanTree(host, 'clues:init');

    // Never expose arc premise or hidden arc
    assert.ok(!host.innerHTML.includes('TOP_SECRET_ARC_PREMISE_NEVER_SHOW'));
    assert.ok(!host.innerHTML.includes('HIDDEN_VAULT_PREMISE_NEVER_SHOW'));
    assert.ok(!host.innerHTML.includes('Secret Vault Arc'));
    assert.ok(host.querySelector('[data-cl-f="arcId"]').textContent.includes('Missing Ferry Log'));

    // Add POV clue with unsafe img URL (must not render <img>) and tags
    host.querySelector('[data-cl-f="title"]').value = 'Torn ferry receipt';
    host.querySelector('[data-cl-f="snippet"]').value = 'Pier 4, 23:10';
    host.querySelector('[data-cl-f="note"]').value = 'Stamped twice';
    host.querySelector('[data-cl-f="tags"]').value = '#harbor, receipt';
    host.querySelector('[data-cl-f="img"]').value = 'javascript:alert(1)';
    await host.querySelector('[data-cl-act="save"]').click();
    assertCleanTree(host, 'clues:created');
    assert.equal(m.clues.length, 1);
    assert.equal(host.querySelectorAll('img.phx-imm-thumb').length, 0);
    // Create-only fields disabled while editing
    assert.equal(host.querySelector('[data-cl-f="scope"]').disabled, true);
    assert.equal(host.querySelector('[data-cl-f="ownerId"]').disabled, true);
    assert.equal(host.querySelector('[data-cl-f="snippet"]').disabled, true);
    assert.equal(host.querySelector('[data-cl-f="img"]').disabled, true);

    const firstTok = host.querySelector('[data-cl-row]').dataset.clRow;
    assert.ok(firstTok.startsWith('__imcl_'));
    assert.ok(!host.innerHTML.includes(m.clues[0].id));

    // Update note & link to arc
    host.querySelector('[data-cl-f="note"]').value = 'Matches manifest';
    const arcSel = host.querySelector('[data-cl-f="arcId"]');
    arcSel.value = optValByLabel(arcSel, 'Missing Ferry Log');
    await host.querySelector('[data-cl-act="save"]').click();
    assert.equal(m.clues[0].note, 'Matches manifest');
    assert.equal(m.clues[0].arcId, 'arc_ferry');
    assert.ok(!host.innerHTML.includes('TOP_SECRET_ARC_PREMISE_NEVER_SHOW'));
    // Token stays stable across redraws
    assert.equal(host.querySelector('[data-cl-row]').dataset.clRow, firstTok);

    // Toggle solved & unlink arc
    await host.querySelector('[data-cl-solve]').click();
    assert.equal(m.clues[0].status, 'resolved');
    await host.querySelector('[data-cl-unlink]').click();
    assert.equal(m.clues[0].arcId, '');

    // Add hidden author-scope clue linked to arc_ferry -> masked & no filter/search oracle
    await host.querySelector('[data-cl-act="new"]').click();
    host.querySelector('[data-cl-f="title"]').value = 'ZebraKeySecret';
    const scSel = host.querySelector('[data-cl-f="scope"]');
    scSel.value = 'author';
    await scSel.dispatch('change');
    const aSel2 = host.querySelector('[data-cl-f="arcId"]');
    aSel2.value = optValByLabel(aSel2, 'Missing Ferry Log');
    host.querySelector('[data-cl-f="hideFromMe"]').checked = true;
    await host.querySelector('[data-cl-act="save"]').click();
    assert.equal(host.querySelectorAll('[data-cl-row]').length, 2);
    assert.ok(host.querySelector('[data-cl-locked="1"]'));
    assert.ok(!host.innerHTML.includes('ZebraKeySecret'));

    const qEl = host.querySelector('[data-cl-filter="q"]');
    qEl.value = 'ZebraKeySecret';
    await qEl.dispatch('input');
    assert.equal(host.querySelectorAll('[data-cl-row]').length, 0, 'search must not match locked clue');
    const qEl2 = host.querySelector('[data-cl-filter="q"]');
    qEl2.value = '';
    await qEl2.dispatch('input');

    const fArc = host.querySelector('[data-cl-filter="arcId"]');
    fArc.value = optValByLabel(fArc, 'Missing Ferry Log');
    await fArc.dispatch('change');
    assert.equal(host.querySelectorAll('[data-cl-row]').length, 0, 'arc filter must not reveal locked clue link');
    const fArc2 = host.querySelector('[data-cl-filter="arcId"]');
    fArc2.value = '';
    await fArc2.dispatch('change');

    const fScope = host.querySelector('[data-cl-filter="scope"]');
    fScope.value = 'author';
    await fScope.dispatch('change');
    assert.equal(host.querySelectorAll('[data-cl-row]').length, 0, 'scope filter must not reveal locked clue scope');
    const fScope2 = host.querySelector('[data-cl-filter="scope"]');
    fScope2.value = 'all';
    await fScope2.dispatch('change');

    // Concurrent mount with distinct idSuffix has zero colliding IDs or data-dkeys
    const wrap = makeNode('div');
    const host2 = makeNode('div');
    const ctrl2 = UIIMM.renderImmersionPanel(host2, IDX.api, { idSuffix: '-cl2', openMap: new Map(), immSub: 'clues' });
    wrap.appendChild(host);
    wrap.appendChild(host2);
    assertCleanTree(wrap, 'clues:dual-mount');
    ctrl2.destroy();

    // Remove first clue & verify destroy removes all listeners
    await host.querySelector(`[data-cl-del="${firstTok}"]`).click();
    assert.equal(m.clues.length, 1);
    ctrl.destroy();
    assert.equal(host._totalListeners(), 0, 'immersion panel removes all listeners on destroy');

    // Error messages containing spoilers or credentials are masked in msgHtml and toasts
    const fakeCred = 'sk-test-secret-cred-9876543210';
    IDX.S().ai.customKey = fakeCred;
    const toastStart = toasts.length;
    const eHost = makeNode('div');
    const eCtrl = UIIMM.renderImmersionPanel(eHost, wrapApi({
        startSnoopSession: () => ({ ok: false, error: `Blocked by obsidian_harbor_syndicate_boss (${fakeCred})` }),
    }), { idSuffix: '-err', immSub: 'snoop' });
    await eHost.querySelector('[data-sn-act="start"]').click();
    const errMsg = eHost.querySelector('[data-sn-msg]').textContent;
    assert.ok(!errMsg.includes('obsidian_harbor_syndicate_boss'));
    assert.ok(!errMsg.includes(fakeCred), 'msgHtml must scrub credentials');
    const newToasts = toasts.slice(toastStart);
    for (const tw of newToasts) {
        const txt = `${tw.title || ''} ${tw.msg || ''}`;
        assert.ok(!txt.includes('obsidian_harbor_syndicate_boss'), 'toast must not leak spoiler');
        assert.ok(!txt.includes(fakeCred), 'toast must not leak credential');
    }
    IDX.S().ai.customKey = '';
    eCtrl.destroy();
});

/* ------------------------------------------------------------------ 7. Series Carry-Forward */

test('P6C.2B: Series Carry-Forward export, 8 MB guard, inspect preview, selectKey, trust/PIN defaults, async import & onClosing', async () => {
    resetSt();
    const m = makeChat();
    m.loreMap = { 'book::entry1': { charId: 'alice', knowers: ['alice'], source: 'cast' } };

    // Export with mocked Blob/URL & clipboard and library media picker
    const origCreateUrl = URL.createObjectURL;
    const origRevokeUrl = URL.revokeObjectURL;
    const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const createdUrls = [];
    const revokedUrls = [];
    const clickedLinks = [];
    let copiedText = '';
    URL.createObjectURL = blob => {
        const u = `blob:test-${createdUrls.length + 1}`;
        createdUrls.push({ u, size: blob.size, type: blob.type });
        return u;
    };
    URL.revokeObjectURL = u => revokedUrls.push(u);
    Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: { writeText: async txt => { copiedText = txt; } } },
    });
    docObj.createElement = tag => {
        const n = makeNode(tag);
        if (String(tag).toLowerCase() === 'a') n.click = () => { clickedLinks.push({ href: n.href, download: n.download }); };
        return n;
    };

    try {
        const exportCalls = [];
        const expApi = wrapApi({
            getLibraryMediaItems: () => [
                { key: 'lib/pier.png', id: 'p1', desc: 'Pier at dusk', kind: 'photo', share: 'public' },
                { assetId: 'ast_2', desc: 'Lighthouse', kind: 'photo', share: 'private' },
                { key: 'lib/hid.png', desc: 'Hidden', hideFromMe: true },
            ],
            exportSeriesSnapshot: opts => {
                exportCalls.push(opts);
                return IDX.api.exportSeriesSnapshot(opts);
            },
        });

        const host = makeNode('div');
        const ctrl = UISR.renderSeriesPanel(host, expApi, { idSuffix: '-sr1' }, { initialTab: 'export' });
        assertCleanTree(host, 'series:export');

        // All sections & all 12 export options rendered
        assert.deepEqual(
            host.querySelectorAll('[data-sr-esec]').map(x => x.dataset.srEsec),
            [...SC.CARRY_SECTION_KEYS],
        );
        for (const k of [
            'includePending', 'includeResolvedArcs', 'includePasscodes', 'includeVoiceMemoPins',
            'keepLedger', 'keepAppRuntime', 'resetClock', 'includeFlags',
            'includeAuthorNotes', 'includeMemoryLog', 'includeEvents', 'includeRules',
        ]) {
            assert.ok(host.querySelector(`[data-sr-eopt="${k}"]`), `missing export opt ${k}`);
        }
        assert.equal(host.querySelectorAll('[data-sr-emedia]').length, 2, 'hidden library item omitted');

        // Untouched media omits selectedMediaKeys (so hidden library items stay intact)
        const bt = host.querySelector('[data-sr-ef="bookTitle"]');
        bt.value = 'Book 1: Harbor Fog';
        await bt.dispatch('change');
        const nt = host.querySelector('[data-sr-ef="nextBookTitle"]');
        nt.value = 'Book 2: Low Tide';
        await nt.dispatch('change');
        await host.querySelector('[data-sr-act="download"]').click();
        assert.equal(exportCalls.length, 1);
        assert.equal(exportCalls[0].selectedMediaKeys, undefined);
        assert.equal(exportCalls[0].bookTitle, 'Book 1: Harbor Fog');
        assert.equal(createdUrls.length, 1);
        assert.equal(clickedLinks[0].download, 'phonesim-series-book-2-low-tide.json');

        // Touching media passes concrete key/assetId (not idx:<n>)
        const ems = host.querySelectorAll('[data-sr-emedia]');
        ems[0].checked = false;
        await ems[0].dispatch('change');
        await host.querySelector('[data-sr-act="copy"]').click();
        assert.deepEqual(exportCalls[1].selectedMediaKeys, ['ast_2']);
        assert.ok(copiedText.includes(SC.SERIES_SCHEMA));

        // 8 MB guard (file.size, file.text, pasted JSON)
        await host.querySelector('[data-sr-tab="import"]').click();
        assertCleanTree(host, 'series:import-empty');
        let inspectCount = 0;
        const origInspect = expApi.inspectSeriesSnapshot;
        expApi.inspectSeriesSnapshot = raw => { inspectCount++; return origInspect.call(expApi, raw); };

        const fInp = host.querySelector('[data-sr-file]');
        fInp.files = [{ name: 'huge.json', size: UISR.SERIES_MAX_BYTES + 1, text: async () => { throw new Error('must not read'); } }];
        await fInp.dispatch('change');
        assert.ok(host.querySelector('[data-sr-imsg]').textContent.includes('8 MB'));
        assert.equal(inspectCount, 0);

        const bigStr = 'a'.repeat(UISR.SERIES_MAX_BYTES + 1);
        const fInp2 = host.querySelector('[data-sr-file]');
        fInp2.files = [{ name: 'sneaky.json', size: 10, text: async () => bigStr }];
        await fInp2.dispatch('change');
        assert.ok(host.querySelector('[data-sr-imsg]').textContent.includes('8 MB'));
        assert.equal(inspectCount, 0);

        // Pasted JSON > 8 MB also blocked before inspectSeriesSnapshot
        const pBig = host.querySelector('[data-sr-json]');
        pBig.value = bigStr;
        await host.querySelector('[data-sr-act="inspect"]').click();
        assert.ok(host.querySelector('[data-sr-imsg]').textContent.includes('8 MB'));
        assert.equal(inspectCount, 0);

        // Real round-trip inspect + async importSeriesSnapshot (synchronous chatEpoch++ stays valid!)
        const jEl = host.querySelector('[data-sr-json]');
        jEl.value = copiedText;
        await host.querySelector('[data-sr-act="inspect"]').click();
        assertCleanTree(host, 'series:import-preview');
        const lmBadge = host.querySelector('[data-sr-count="loreMap"]');
        assert.ok(lmBadge, 'loreMap count shown');
        assert.equal(lmBadge.querySelector('b')?.textContent.trim(), '1', 'loreMap count equals 1');
        assert.ok(host.querySelector('[data-sr-existing-warn]'), 'hasExistingData warning shown');
        assert.ok(host.querySelector('[data-sr-hidden-counts]'), 'hiddenCounts shown');
        assert.ok(!host.querySelector('[data-sr-preview]').innerHTML.includes('obsidian_harbor_syndicate_boss'));
        assert.ok(!host.querySelector('[data-sr-preview]').innerHTML.includes('TOP_SECRET_ARC_PREMISE_NEVER_SHOW'));

        // Switch to merge, set valid startDate/startDay, verify invalid rejected first
        host.querySelector('[data-sr-if="startDate"]').value = '2026-13-99';
        await host.querySelector('[data-sr-act="import"]').click();
        assert.ok(host.querySelector('[data-sr-imsg]').textContent.includes('YYYY-MM-DD'));
        host.querySelector('[data-sr-if="startDate"]').value = '2027-01-15';
        host.querySelector('[data-sr-if="startDay"]').value = '0';
        await host.querySelector('[data-sr-act="import"]').click();
        assert.ok(host.querySelector('[data-sr-imsg]').textContent.includes('Start day'));
        host.querySelector('[data-sr-if="startDay"]').value = '1';
        const rcChk = host.querySelector('[data-sr-iopt="resetClock"]');
        rcChk.checked = true;
        await rcChk.dispatch('change');
        const epBefore = IDX.state.chatEpoch;
        await host.querySelector('[data-sr-act="import"]').click();
        assert.ok(host.querySelector('[data-sr-result]'), 'real import rendered result after sync chatEpoch bump');
        assert.ok(host.querySelector('[data-sr-result]').textContent.includes('Undo is available'));
        assert.equal(IDX.state.chatEpoch, epBefore + 1);

        // Destroy revokes pending Blob URL and cleans listeners
        ctrl.destroy();
        assert.deepEqual(revokedUrls, [createdUrls[0].u]);
        assert.equal(host._totalListeners(), 0);

        // Detailed mock: selectKey (idx:<n>), replace warning + confirm, trustPermissions defaults,
        // silent JSON change guard, double-submit, onClosing while busy, mid-await chat switch & destroy
        const mockIns = {
            ok: true,
            schema: SC.SERIES_SCHEMA,
            hasExistingData: true,
            meta: { bookTitle: 'B1 <img src=x onerror=1>', nextBookTitle: 'B2', notes: 'obsidian_harbor_syndicate_boss', exportedAt: 1700000000000 },
            sections: { cast: true, knowledge: true, media: true },
            counts: { cast: 2, loreMap: 0, media: 2 },
            hiddenCounts: { cast: 1 },
            conflicts: { castIds: ['alice', 'obsidian_harbor_syndicate_boss'] },
            warnings: ['Sample warning <script>bad</script>'],
            mediaItems: [
                { selectKey: 'idx:0', label: 'First', kind: 'photo', owner: 'alice' },
                { selectKey: 'idx:3', label: 'Secret', kind: 'photo', hidden: true },
            ],
        };
        const impCalls = [];
        let impGate = deferred();
        const mockApi = wrapApi({
            inspectSeriesSnapshot: () => mockIns,
            importSeriesSnapshot: (raw, opts) => { impCalls.push({ raw, opts }); return impGate.promise; },
        });

        let modalBox = null;
        let modalOpts = null;
        const modalGate = deferred();
        let confirmReply = false;
        stCtx.callGenericPopup = async (el, type, _def, opts) => {
            if (type === stCtx.POPUP_TYPE.CONFIRM) return confirmReply;
            modalBox = el;
            modalOpts = opts;
            return modalGate.promise;
        };

        const mp = UISR.openSeriesCarry(mockApi, { tab: 'import' });
        await flush();
        assert.ok(modalBox && typeof modalOpts.onClosing === 'function');
        assert.equal(modalOpts.onClosing(), true, 'idle modal may close');

        modalBox.querySelector('[data-sr-json]').value = '{"ok":1}';
        await modalBox.querySelector('[data-sr-act="inspect"]').click();
        assertCleanTree(modalBox, 'series:mock-preview');
        assert.ok(modalBox.querySelector('[data-sr-count="loreMap"]'));
        assert.ok(modalBox.querySelector('[data-sr-conflicts]'));
        assert.ok(modalBox.querySelector('[data-sr-warnings]'));
        assert.ok(!modalBox.innerHTML.includes('obsidian_harbor_syndicate_boss'));
        assert.ok(modalBox.textContent.includes('Hidden media item'));
        assert.ok(modalBox.textContent.includes('clears the story'));

        // trustPermissions defaults off -> includePasscodes & includeVoiceMemoPins follow until explicitly touched
        assert.equal(modalBox.querySelector('[data-sr-iopt="trustPermissions"]').checked, false);
        assert.equal(modalBox.querySelector('[data-sr-iopt="includePasscodes"]').checked, false);
        assert.equal(modalBox.querySelector('[data-sr-iopt="includeVoiceMemoPins"]').checked, false);
        assert.ok(modalBox.querySelector('[data-sr-pin-warn]'));

        const tp = modalBox.querySelector('[data-sr-iopt="trustPermissions"]');
        tp.checked = true;
        await tp.dispatch('change');
        assert.equal(modalBox.querySelector('[data-sr-iopt="includePasscodes"]').checked, true);
        assert.equal(modalBox.querySelector('[data-sr-iopt="includeVoiceMemoPins"]').checked, true);
        assert.equal(modalBox.querySelector('[data-sr-pin-warn]'), null);

        // Explicitly uncheck includeVoiceMemoPins -> survives toggling trustPermissions
        const vmp = modalBox.querySelector('[data-sr-iopt="includeVoiceMemoPins"]');
        vmp.checked = false;
        await vmp.dispatch('change');
        assert.ok(modalBox.querySelector('[data-sr-pin-warn]'));
        const tp2 = modalBox.querySelector('[data-sr-iopt="trustPermissions"]');
        tp2.checked = false;
        await tp2.dispatch('change');
        const tp3 = modalBox.querySelector('[data-sr-iopt="trustPermissions"]');
        tp3.checked = true;
        await tp3.dispatch('change');
        assert.equal(modalBox.querySelector('[data-sr-iopt="includePasscodes"]').checked, true);
        assert.equal(modalBox.querySelector('[data-sr-iopt="includeVoiceMemoPins"]').checked, false);

        // Uncheck first media item -> only idx:3 remains
        const ims = modalBox.querySelectorAll('[data-sr-imedia]');
        ims[0].checked = false;
        await ims[0].dispatch('change');

        // Replace mode shows prominent warning & confirms on existing data (cancel aborts)
        const modeSel = modalBox.querySelector('[data-sr-if="mode"]');
        modeSel.value = 'replace';
        await modeSel.dispatch('change');
        const rw = modalBox.querySelector('[data-sr-replace-warn]');
        assert.ok(rw && rw.textContent.includes('even when only one section is checked'));
        confirmReply = false;
        await modalBox.querySelector('[data-sr-act="import"]').click();
        assert.equal(impCalls.length, 0);

        // Silent JSON change after inspect requires re-inspect
        modalBox.querySelector('[data-sr-json]').value = '{"ok":2}';
        confirmReply = true;
        await modalBox.querySelector('[data-sr-act="import"]').click();
        assert.equal(impCalls.length, 0);
        assert.ok(modalBox.querySelector('[data-sr-imsg]').textContent.includes('Inspect it again'));

        // Re-inspect, select idx:3, confirm replace, verify double-submit & onClosing === false while busy
        await modalBox.querySelector('[data-sr-act="inspect"]').click();
        const ims2 = modalBox.querySelectorAll('[data-sr-imedia]');
        ims2[0].checked = false;
        await ims2[0].dispatch('change');
        const mSel2 = modalBox.querySelector('[data-sr-if="mode"]');
        mSel2.value = 'replace';
        await mSel2.dispatch('change');
        const p1 = modalBox.querySelector('[data-sr-act="import"]').click();
        await flush();
        assert.equal(impCalls.length, 1);
        assert.deepEqual(impCalls[0].opts.selectedMediaKeys, ['idx:3']);
        assert.equal(impCalls[0].opts.includePasscodes, false);
        assert.equal(impCalls[0].opts.includeVoiceMemoPins, false);
        assert.equal(modalOpts.onClosing(), false, 'onClosing blocks close while import is running');
        await modalBox.querySelector('[data-sr-act="import"]').click();
        assert.equal(impCalls.length, 1, 'double-submit blocked');

        impGate.resolve({ ok: true, mode: 'replace', applied: { cast: 2 }, skipped: { rules: 1 }, warnings: ['Note A'] });
        await p1;
        assert.equal(modalOpts.onClosing(), true);
        const resEl = modalBox.querySelector('[data-sr-result]');
        assert.ok(resEl && resEl.textContent.includes('Cast: 2') && resEl.textContent.includes('Rules: 1') && resEl.textContent.includes('Note A'));
        modalGate.resolve(true);
        const out = await mp;
        assert.equal(out.imported, true);

        // Truncated >500 media preview leaves selectedMediaKeys undefined when untouched
        // + mid-await chat switch guard + destroyed-mount guard
        let importedCb = 0;
        const swGate = deferred();
        const swCalls = [];
        const swHost = makeNode('div');
        const swCtrl = UISR.renderSeriesPanel(swHost, wrapApi({
            inspectSeriesSnapshot: () => Object.assign({}, mockIns, { hasExistingData: false, counts: { cast: 1, media: 600 } }),
            importSeriesSnapshot: (_r, o) => { swCalls.push(o); return swGate.promise; },
        }), { idSuffix: '-srsw' }, { initialTab: 'import', onImported: () => { importedCb++; } });
        swHost.querySelector('[data-sr-json]').value = '{}';
        await swHost.querySelector('[data-sr-act="inspect"]').click();
        const swP = swHost.querySelector('[data-sr-act="import"]').click();
        await flush();
        assert.equal(swCalls[0].selectedMediaKeys, undefined, 'truncated untouched preview keeps all 600 items');
        IDX.state.chatEpoch++; // mid-await chat switch
        swGate.resolve({ ok: true, mode: 'replace', applied: { cast: 1 } });
        await swP;
        assert.equal(importedCb, 0, 'mid-await chat switch suppresses onImported');
        assert.equal(swHost.querySelector('[data-sr-result]'), null);
        swCtrl.destroy();

        const dGate = deferred();
        const dHost = makeNode('div');
        const dCtrl = UISR.renderSeriesPanel(dHost, wrapApi({
            inspectSeriesSnapshot: () => Object.assign({}, mockIns, { hasExistingData: false }),
            importSeriesSnapshot: () => dGate.promise,
        }), { idSuffix: '-srd' }, { initialTab: 'import', onImported: () => { importedCb++; } });
        dHost.querySelector('[data-sr-json]').value = '{}';
        await dHost.querySelector('[data-sr-act="inspect"]').click();
        const dP = dHost.querySelector('[data-sr-act="import"]').click();
        await flush();
        dCtrl.destroy();
        dGate.resolve({ ok: true, mode: 'replace', applied: { cast: 1 } });
        await dP;
        assert.equal(importedCb, 0, 'destroyed mount suppresses onImported');
    } finally {
        URL.createObjectURL = origCreateUrl;
        URL.revokeObjectURL = origRevokeUrl;
        if (origNav) Object.defineProperty(globalThis, 'navigator', origNav);
        docObj.createElement = tag => makeNode(tag);
    }
});

/* ------------------------------------------------------------------ 8. Photo-Bank Callbacks */

test('P6C.2B: Photo-Bank Callbacks settings (11 controls, collapsed, clamp, reset, badge) & spoiler-safe preview', async () => {
    const s = resetSt();
    const m = makeChat();
    const cbKeys = [
        'enabled', 'groupChance', 'dmChance', 'socialChance', 'cooldownTurns',
        'maxPicks', 'includeShared', 'includeMemes', 'minAgeTurns', 'allowUnusedBank', 'badge',
    ];

    let rebuilds = 0;
    const reqs = [];
    const api = wrapApi({
        rebuildEngine: () => { rebuilds++; },
        decorateAll: () => {},
        refreshPopout: () => {},
        previewCallbackCandidates: req => {
            reqs.push(req);
            return {
                surface: req.mode,
                total: 3,
                picks: [{ id: 'p_1', by: 'shadow9' }, { id: 'p_3', by: 'bob' }],
                pool: [
                    { id: 'p_1', desc: 'Hidden sender photo', kind: 'photo', by: 'shadow9', stamp: 'Day 1', shared: true },
                    { id: 'p_2', desc: 'Saw obsidian_harbor_syndicate_boss', kind: 'meme', by: 'alice' },
                    { id: 'p_3', desc: 'Pier <img src=x onerror=1>', kind: 'photo', by: 'bob', stamp: 'Day 1', shared: true },
                ],
            };
        },
    });

    const wrap = makeNode('div');
    wrap.innerHTML = SETUI.picturesSettingsHtml(s, api, { hasChat: true, idSuffix: '-pc1' });
    assertCleanTree(wrap, 'pictures:callbacks');
    const det = wrap.querySelector('[data-dkey="pic-callbacks"]');
    assert.ok(det && det.open === false, 'pic-callbacks <details> collapsed by default');
    for (const k of cbKeys) {
        assert.ok(wrap.querySelector(`[data-s="photos.callbacks.${k}"]`), `missing photos.callbacks.${k}`);
        assert.ok(wrap.querySelector(`[data-sreset="photos.callbacks.${k}"]`), `missing sreset for photos.callbacks.${k}`);
    }

    SETUI.bindSettingsEvents(wrap, api, { onSync: () => SETUI.syncSettingsContainer(wrap, api) });
    const gc = wrap.querySelector('[data-s="photos.callbacks.groupChance"]');
    gc.value = '1.8';
    await gc.dispatch('change');
    assert.equal(s.photos.callbacks.groupChance, 1);
    const mp = wrap.querySelector('[data-s="photos.callbacks.maxPicks"]');
    mp.value = '9';
    await mp.dispatch('change');
    assert.equal(s.photos.callbacks.maxPicks, 3);
    await wrap.querySelector('[data-sreset="photos.callbacks.maxPicks"]').click();
    assert.equal(s.photos.callbacks.maxPicks, PC.DEFAULT_PHOTO_CALLBACKS.maxPicks);

    const badgeChk = wrap.querySelector('[data-s="photos.callbacks.badge"]');
    badgeChk.checked = !badgeChk.checked;
    await badgeChk.dispatch('change');
    assert.equal(rebuilds, 1, 'photos.callbacks.badge triggers rebuildEngine');

    // Preview candidates: hidden sender excluded, hidden `by` masked, spoiler masked, XSS escaped
    const sSel = wrap.querySelector('[data-cb-sender]');
    assert.ok(!sSel.textContent.includes('Nightcaller') && !sSel.textContent.includes('Veiled Agent'));
    sSel.value = 'alice';
    wrap.querySelector('[data-cb-mode]').value = 'social';
    await wrap.querySelector('[data-ui="cbpreview"]').click();
    assertCleanTree(wrap, 'pictures:cbpreview');
    assert.equal(reqs.length, 1);
    assert.equal(reqs[0].mode, 'social');
    assert.equal(reqs[0].isPublic, true);
    assert.equal(reqs[0].sender, 'alice');
    const out = wrap.querySelector('[data-cb-preview-out]');
    assert.equal(out.hidden, false);
    assert.ok(!out.textContent.includes('p_1') && !out.textContent.includes('Hidden sender photo'), 'hidden sender row skipped');
    assert.ok(out.textContent.includes('p_3') && out.textContent.includes('picked') && out.textContent.includes('2 eligible photos'));
    assert.ok(!out.textContent.includes('shadow9') && !out.textContent.includes('Veiled Agent'));
    assert.ok(!out.textContent.includes('obsidian_harbor_syndicate_boss'));
    assert.ok(out.textContent.includes('0 AI calls'));

    // Real previewCallbackCandidates makes 0 AI calls and never mutates memory
    const beforeJson = JSON.stringify(m);
    const rWrap = makeNode('div');
    rWrap.innerHTML = SETUI.picturesSettingsHtml(s, IDX.api, { hasChat: true, idSuffix: '-pc2' });
    SETUI.bindSettingsEvents(rWrap, IDX.api, {});
    await rWrap.querySelector('[data-ui="cbpreview"]').click();
    assert.equal(JSON.stringify(m), beforeJson, 'previewCallbackCandidates never mutates memory');

    // No-chat mode: disabled & informative
    IDX.state.memory.mem = null;
    const ncWrap = assertCleanHtml(SETUI.picturesSettingsHtml(s, IDX.api, { hasChat: false, idSuffix: '-pc3' }), 'pictures:nochat');
    assert.equal(ncWrap.querySelector('[data-ui="cbpreview"]').disabled, true);
    assert.equal(ncWrap.querySelector('[data-cb-sender]').disabled, true);
    assert.ok(ncWrap.querySelector('[data-cb-preview-box]').textContent.includes('Open a chat'));
});

/* ------------------------------------------------------------------ 9. External Google Fonts */

test('P6C.2B: externalFonts default-on copy, isExternalFontsEnabled & ui-theme.js preview forwarding', () => {
    const s = resetSt();
    makeChat();

    delete s.phoneLook.externalFonts;
    const d1 = assertCleanHtml(SETUI.displaySettingsHtml(s, IDX.api, { idSuffix: '-ef1' }), 'display:ef-undef');
    assert.equal(d1.querySelector('[data-s="phoneLook.externalFonts"]').checked, true);
    assert.ok(d1.innerHTML.includes('Google Fonts') && d1.innerHTML.includes('On by default') && d1.innerHTML.includes('offline/local system fonts'));

    SETUI.syncSettingsContainer(d1, IDX.api);
    assert.equal(d1.querySelector('[data-s="phoneLook.externalFonts"]').checked, true);
    s.phoneLook.externalFonts = false;
    SETUI.syncSettingsContainer(d1, IDX.api);
    assert.equal(d1.querySelector('[data-s="phoneLook.externalFonts"]').checked, false);
    s.phoneLook.externalFonts = 'false';
    const d2 = assertCleanHtml(SETUI.displaySettingsHtml(s, IDX.api, { idSuffix: '-ef2' }), 'display:ef-strfalse');
    assert.equal(d2.querySelector('[data-s="phoneLook.externalFonts"]').checked, false);

    const catEntry = STUDIO.SETTINGS_CATALOG.find(x => x.path === 'phoneLook.externalFonts');
    assert.ok(catEntry && /on by default/i.test(catEntry.desc) && /Google Fonts/i.test(catEntry.label));

    // ui-theme.js forwards externalFonts to api.buildThemePreviewDoc (including live draft changes)
    s.phoneLook.externalFonts = true;
    const seenArgs = [];
    const thHost = makeNode('div');
    const thCtrl = UITHEME.renderThemeStudio(thHost, wrapApi({
        buildThemePreviewDoc: args => { seenArgs.push(args); return `<!doctype html><title>ef=${args.externalFonts}</title>`; },
    }), { idSuffix: '-th1', openMap: new Map() });
    assert.ok(seenArgs.length >= 1);
    assert.equal(seenArgs[seenArgs.length - 1].externalFonts, true);
    s.phoneLook.externalFonts = false;
    thCtrl.refreshPreview();
    assert.equal(seenArgs[seenArgs.length - 1].externalFonts, false);
    thCtrl.destroy();

    // Fallback to bare buildThemePreviewDoc also receives externalFonts
    const bHost = makeNode('div');
    s.phoneLook.externalFonts = false;
    const bCtrl = UITHEME.renderThemeStudio(bHost, wrapApi({ buildThemePreviewDoc: undefined }), { idSuffix: '-th2', openMap: new Map() });
    const offDoc = bHost.querySelector('[data-th-preview-frame]').srcdoc;
    assert.ok(!offDoc.includes('fonts.googleapis.com'), 'bare preview omits Google Fonts when false');
    s.phoneLook.externalFonts = true;
    bCtrl.refreshPreview();
    const onDoc = bHost.querySelector('[data-th-preview-frame]').srcdoc;
    assert.ok(onDoc.includes('fonts.googleapis.com'), 'bare preview includes Google Fonts when true');
    bCtrl.destroy();
});

/* ------------------------------------------------------------------ 10. 3 New App Kits & wallet.pay Undo Note */

test('P6C.2B: wiki/tracker/bookings kits (presets, sharedMeters, clamping, validateKitData, summary), clock & wallet.pay note', async () => {
    resetSt();
    const m = makeChat();
    m.appProfiles['x-wiki'] = {
        id: 'x-wiki', label: 'Harbor Codex', icon: '📚', color: '#334155', source: 'custom', kit: 'wiki',
        code: KITS_MOD.kitCode('wiki'), levers: { preset: 'codex', allowNotes: true, itemsPerFill: 6 },
        data: { entries: [{ id: 'e1', title: 'Pier 4' }], categories: ['Places'] },
    };
    m.appProfiles['x-track'] = {
        id: 'x-track', label: 'Vitals', icon: '📊', color: '#0f766e', source: 'custom', kit: 'tracker',
        code: KITS_MOD.kitCode('tracker'), levers: { preset: 'vitals', allowEdit: true, syncFlags: true, step: 5, itemsPerFill: 4 },
        data: { meters: [{ id: 'hp', label: 'HP', value: 80 }], logs: [] },
    };
    m.appProfiles['x-book'] = {
        id: 'x-book', label: 'Ferry Desk', icon: '🎟', color: '#7c3aed', source: 'custom', kit: 'bookings',
        code: KITS_MOD.kitCode('bookings'), levers: { preset: 'venue', maxParty: 8, defaultTime: '18:00', currency: '$', itemsPerFill: 5 },
        data: { services: [{ id: 's1', name: 'Crossing' }], bookings: [] },
    };
    IDX.api.setOptInApp('clock', true, { scope: 'chat' });

    const host = makeNode('div');
    const ui = { appSel: 'x-wiki', openMap: new Map(), idSuffix: '-ak1' };
    const cleanup = UIAPPS.renderAppsTab(host, IDX.api, ui);
    assertCleanTree(host, 'apps:wiki');
    assert.deepEqual(host.querySelectorAll('[data-alv="preset"] option').map(o => o.value), [...KITS_MOD.WIKI_PRESETS]);
    assert.ok(host.textContent.includes('1 entry, 1 category'));
    const wItems = host.querySelector('[data-alv="itemsPerFill"]');
    wItems.value = '99';
    await wItems.dispatch('change');
    assert.equal(m.appProfiles['x-wiki'].levers.itemsPerFill, 30);
    // Invalid wiki data rejected; valid saved
    host.querySelector('[data-adata]').value = '{"entries":"nope"}';
    await host.querySelector('[data-aa="savedata"]').click();
    assert.ok(toasts.some(t => t.level === 'error' && String(t.msg).includes('entries')));
    host.querySelector('[data-adata]').value = '{"entries":[{"id":"e2","title":"Dock"}],"categories":["Places"]}';
    await host.querySelector('[data-aa="savedata"]').click();
    assert.equal(m.appProfiles['x-wiki'].data.entries[0].id, 'e2');

    // Tracker incl. sharedMeters checkbox & step clamp
    await host.querySelector('[data-asel="x-track"]').click();
    assertCleanTree(host, 'apps:tracker');
    assert.deepEqual(host.querySelectorAll('[data-alv="preset"] option').map(o => o.value), [...KITS_MOD.TRACKER_PRESETS]);
    assert.ok(host.textContent.includes('1 meter, 0 logs'));
    const sm = host.querySelector('[data-alv="sharedMeters"]');
    assert.ok(sm && sm.type === 'checkbox' && sm.checked === false);
    sm.checked = true;
    await sm.dispatch('change');
    assert.equal(m.appProfiles['x-track'].levers.sharedMeters, true);
    const stepEl = host.querySelector('[data-alv="step"]');
    assert.equal(stepEl.getAttribute('max'), '100');
    stepEl.value = '5000';
    await stepEl.dispatch('change');
    assert.equal(m.appProfiles['x-track'].levers.step, 100);
    const tPre = host.querySelector('[data-alv="preset"]');
    tPre.value = 'bogus';
    await tPre.dispatch('change');
    assert.equal(tPre.value, 'vitals');

    // Bookings levers & defaultTime restore
    await host.querySelector('[data-asel="x-book"]').click();
    assertCleanTree(host, 'apps:bookings');
    assert.deepEqual(host.querySelectorAll('[data-alv="preset"] option').map(o => o.value), [...KITS_MOD.BOOKINGS_PRESETS]);
    assert.ok(host.textContent.includes('1 service, 0 bookings'));
    const mpEl = host.querySelector('[data-alv="maxParty"]');
    mpEl.value = '120';
    await mpEl.dispatch('change');
    assert.equal(m.appProfiles['x-book'].levers.maxParty, 50);
    const dtEl = host.querySelector('[data-alv="defaultTime"]');
    dtEl.value = 'not-a-time';
    await dtEl.dispatch('change');
    assert.equal(dtEl.value, '18:00');
    dtEl.value = '09:30';
    await dtEl.dispatch('change');
    assert.equal(m.appProfiles['x-book'].levers.defaultTime, '09:30');

    // Creation form lists wiki, tracker, bookings
    await host.querySelector('[data-aa="newform"]').click();
    const kitVals = host.querySelectorAll('[data-an="kit"] option').map(o => o.value);
    for (const k of ['wiki', 'tracker', 'bookings']) assert.ok(kitVals.includes(k), `newform missing kit ${k}`);

    // Clock in ui-apps.js has no Fill button and shows 0-token badge (even when canFillApp returns true)
    const clkItem = host.querySelector('[data-asel="clock"]');
    assert.ok(clkItem, 'enabled clock app must appear in ui-apps sidebar');
    await clkItem.click();
    assert.equal(host.querySelector('[data-aa="fill"]'), null);
    assert.ok(host.textContent.includes('0-token'));
    if (typeof cleanup === 'function') cleanup();
    else if (cleanup && typeof cleanup.destroy === 'function') cleanup.destroy();

    const clkHost = makeNode('div');
    const clkCleanup = UIAPPS.renderAppsTab(clkHost, wrapApi({
        canFillApp: () => true,
        appProfiles: () => [{ id: 'my-clk', kind: 'CLOCK', type: 'CLOCK', label: 'Clock', icon: '⏰', color: '#334155', source: 'library' }],
    }), { appSel: 'my-clk', openMap: new Map(), idSuffix: '-clk1' });
    assert.equal(clkHost.querySelector('[data-aa="fill"]'), null, 'clock guard runs before api.canFillApp');
    assert.ok(clkHost.textContent.includes('0-token'));
    if (typeof clkCleanup === 'function') clkCleanup();
    else if (clkCleanup && typeof clkCleanup.destroy === 'function') clkCleanup.destroy();

    // wallet.pay undo note in ui-apps-studio.js
    const actHtml = UIAPPS_ST.activityHtml({ id: 'x-mart' }, wrapApi({
        getAppActivity: () => [
            { id: 'a1', method: 'wallet.pay', owner: 'alice', summary: 'Paid $12', undoable: true, undone: false },
            { id: 'a2', method: 'wallet.pay', owner: 'alice', summary: 'Paid $5', undoable: true, undone: true },
            { id: 'a3', method: 'flags.set', owner: 'alice', summary: 'Set flag', undoable: true, undone: false },
        ],
    }), m);
    const actNode = assertCleanHtml(actHtml, 'apps-studio:activity');
    assert.equal(actNode.querySelectorAll('[data-wallet-undo-note]').length, 1);
    const wNote = actNode.querySelector('[data-wallet-undo-note]');
    assert.ok(wNote && wNote.textContent.includes('refunded (not deleted)') && wNote.textContent.includes('inventory untouched'));
    const wTitle = actNode.querySelector('[data-actid="a1"]').title;
    assert.ok(wTitle.includes('refunded (not deleted)') && wTitle.includes('inventory untouched'));
});

/* ------------------------------------------------------------------ 11. Rules alert, Event ev.alert & ALL_PHONE_ACTS */

test('P6C.2B: rule then.action=alert editor, event ev.alert editor & ALL_PHONE_ACTS (28)', async () => {
    resetSt();
    const m = makeChat();

    // Rule alert editor
    const r = RULES.newRule({ id: 'r_al1', name: 'Storm Rule', then: { action: 'alert' } });
    const rApp = RULES.newRule({ id: 'r_app', name: 'App Rule', source: { appId: 'x-foo' }, then: { action: 'notify' } });
    const rAppAl = RULES.newRule({ id: 'r_appal', name: 'App Alert', source: { appId: 'x-foo' }, then: { action: 'alert', alertTitle: 'Orig' } });
    m.rules = [r, rApp, rAppAl];

    const rHost = makeNode('div');
    UIRULES.renderRulesTab(rHost, IDX.api, { onlyRule: 'r_al1', idSuffix: '-rl1' });
    assertCleanTree(rHost, 'rules:alert');
    assert.equal(rHost.querySelector('[data-r="then.prompt"]'), null, 'then.prompt hidden for alert');
    for (const f of ['alertKind', 'alertSeverity', 'alertTitle', 'text', 'alertIssuer', 'alertArea', 'alertExpiresMin', 'alertShowOnLock', 'alertPinned', 'alertSound']) {
        assert.ok(rHost.querySelector(`[data-r="then.${f}"]`), `missing rule field then.${f}`);
    }
    const tgDet = rHost.querySelector('[data-dkey="rule-alert-tg-r_al1-rl1"]');
    assert.ok(tgDet && !tgDet.innerHTML.includes('Nightcaller') && !tgDet.innerHTML.includes('Veiled Agent'));
    assert.equal(rHost.querySelector('[data-rto="ghost"]'), null);
    assert.equal(rHost.querySelector('[data-rnever="shadow_9"]'), null);
    const rt = rHost.querySelector('[data-r="then.text"]');
    rt.value = 'Take cover {{pov}}';
    await rt.dispatch('change');
    assert.equal(r.then.text, 'Take cover {{pov}}');
    const rex = rHost.querySelector('[data-r="then.alertExpiresMin"]');
    rex.value = '999999';
    await rex.dispatch('change');
    assert.equal(r.then.alertExpiresMin, 525600);
    rex.value = '';
    await rex.dispatch('change');
    assert.equal(r.then.alertExpiresMin, null);
    const rto = rHost.querySelector('[data-rto="alice"]');
    rto.checked = true;
    await rto.dispatch('change');
    assert.deepEqual(r.then.sendTo, ['alice']);

    // App-owned rule cannot switch to alert and cannot edit alert fields
    const raHost = makeNode('div');
    UIRULES.renderRulesTab(raHost, IDX.api, { onlyRule: 'r_app', idSuffix: '-rl2' });
    assert.ok(!raHost.querySelectorAll('[data-r="then.action"] option').some(o => o.value === 'alert'));
    const actSel = raHost.querySelector('[data-r="then.action"]');
    actSel.value = 'alert';
    await actSel.dispatch('change');
    assert.equal(rApp.then.action, 'notify');

    const raaHost = makeNode('div');
    UIRULES.renderRulesTab(raaHost, IDX.api, { onlyRule: 'r_appal', idSuffix: '-rl3' });
    assert.equal(raaHost.querySelector('[data-r="then.alertTitle"]').disabled, true);
    assert.equal(raaHost.querySelector('[data-rto="alice"]').disabled, true);
    const atEl = raaHost.querySelector('[data-r="then.alertTitle"]');
    atEl.value = 'Hacked';
    await atEl.dispatch('change');
    assert.equal(rAppAl.then.alertTitle, 'Orig');
    assert.equal(atEl.value, 'Orig', 'blocked app-owned alert edit restores DOM value');
    assert.equal(raaHost.querySelector('[data-ra="test"]').disabled, true);
    assert.equal(raaHost.querySelector('[data-ra="fill"]').disabled, true);

    // Event ev.alert editor (collapsed by default, reach: private note, hideFromMe reveal, app-owned disabled)
    const ev = EV.newEvent({ id: 'ev_1', name: 'Gale' });
    const evApp = EV.newEvent({ id: 'ev_app', name: 'App Ev', source: { appId: 'x-foo' } });
    m.events = [ev, evApp];
    const eHost = makeNode('div');
    const eUi = { eventSel: 'ev_1', openMap: new Map(), idSuffix: '-ev1' };
    UIPLOT.renderEventsTab(eHost, IDX.api, eUi);
    assertCleanTree(eHost, 'plot:ev-alert');
    const alBox = eHost.querySelector('[data-ealert-box]');
    assert.ok(alBox);
    assert.equal(alBox.closest('details').open, false, 'ev.alert collapsed by default');
    assert.ok(alBox.textContent.includes('private') && alBox.textContent.includes('ev.targets') && alBox.textContent.includes('fails closed'));

    const eaTitle = eHost.querySelector('[data-ealert="title"]');
    eaTitle.value = 'Gale Warning';
    await eaTitle.dispatch('change');
    assert.equal(ev.alert.title, 'Gale Warning');
    assert.equal(ev.alert.enabled, true);
    assert.equal(eHost.querySelector('[data-ealert="enabled"]').checked, true, 'enabled checkbox syncs after auto-enable');
    assert.ok(eHost.querySelector('details[data-sec="alert"] summary').textContent.includes('warning · wea'), 'summary syncs after auto-enable');
    const eaExp = eHost.querySelector('[data-ealert="expiresMin"]');
    eaExp.value = '45';
    await eaExp.dispatch('change');
    assert.equal(ev.alert.expiresMin, 45);
    eaExp.value = '';
    await eaExp.dispatch('change');
    assert.equal(ev.alert.expiresMin, null);

    const eaHid = eHost.querySelector('[data-ealert="hideFromMe"]');
    eaHid.checked = true;
    await eaHid.dispatch('change');
    assert.ok(eHost.querySelector('[data-ealert-locked="1"]'));
    assert.ok(!eHost.innerHTML.includes('Gale Warning'));
    await eHost.querySelector('[data-ev="alertreveal"]').click();
    assert.equal(eHost.querySelector('[data-ealert="title"]').value, 'Gale Warning');

    const eaHost = makeNode('div');
    UIPLOT.renderEventsTab(eaHost, IDX.api, { eventSel: 'ev_app', openMap: new Map(), idSuffix: '-ev2' });
    assert.equal(eaHost.querySelector('[data-ealert="enabled"]').disabled, true);
    const eaEn = eaHost.querySelector('[data-ealert="enabled"]');
    eaEn.checked = true;
    await eaEn.dispatch('change');
    assert.equal(evApp.alert, undefined);

    // ALL_PHONE_ACTS (28) in ui-triggers, ui-images-meta, ui-propose-fields (PHONE_ACTS stays 22)
    assert.equal(EV.PHONE_ACTS.length, 22);
    assert.equal(EV.ALL_PHONE_ACTS.length, 28);
    assert.equal(UITRIG.PHONE_TARGET_ACTS.size, 17);
    const expectedActs = EV.ALL_PHONE_ACTS.map(([k]) => k);
    const tNode = assertCleanHtml(UITRIG.triggersBlock('ev:1', { triggers: [{ type: 'phone', what: 'text' }] }, UITRIG.triggerOptions(IDX.api)), 'trig:28');
    assert.deepEqual(tNode.querySelectorAll('[data-tgf="what"] option').map(o => o.value), expectedActs);
    const mNode = assertCleanHtml(UIMETA.photoMetaEditorHtml({ key: 'k1', id: 'p1', kind: 'photo', share: 'private', revealState: 'held', triggers: [{ id: 't1', type: 'phone', what: 'text' }] }, IDX.api, {}), 'meta:28');
    assert.deepEqual(mNode.querySelectorAll('[data-ptg-f="what"] option').map(o => o.value), expectedActs);
    const fCtx = UIPF.createFieldContext(IDX.api, { prefix: 'phx-pf6c', dkeyPrefix: 'pf6c' });
    const pfDraft = UIPF.cloneDraftItem({ id: 'it1', type: 'rule', label: 'Rule', proposed: { name: 'R', triggers: [{ id: 't1', type: 'phone', what: 'text' }] } });
    UIPF.resetFieldContextTokens(fCtx);
    const pfNode = assertCleanHtml(UIPF.renderProposalField(pfDraft, 0, fCtx), 'pf:28');
    const pfOpts = pfNode.querySelector('[aria-label="Action"]').querySelectorAll('option');
    assert.equal(pfOpts.length, 28);
    assert.deepEqual(pfOpts.map(o => o.textContent.trim()), EV.ALL_PHONE_ACTS.map(([, l]) => l));
});

/* ------------------------------------------------------------------ 12. Catalog, Routing, Assist & Focus */

test('P6C.2B: SETTINGS_CATALOG chat & no-chat reachability, openManager routing, ui-assist & FOCUS_ATTRS', async () => {
    resetSt();
    const newPaths = [
        'weather.autoWeatherAlerts',
        'photos.callbacks.enabled', 'photos.callbacks.groupChance', 'photos.callbacks.dmChance',
        'photos.callbacks.socialChance', 'photos.callbacks.cooldownTurns', 'photos.callbacks.maxPicks',
        'photos.callbacks.includeShared', 'photos.callbacks.includeMemes', 'photos.callbacks.minAgeTurns',
        'photos.callbacks.allowUnusedBank', 'photos.callbacks.badge',
    ];
    for (const p of newPaths) {
        const entry = STUDIO.SETTINGS_CATALOG.find(x => x.path === p);
        assert.ok(entry, `SETTINGS_CATALOG missing ${p}`);
        assert.ok(entry.globalSub, `${p} must define globalSub for no-chat reachability`);
        const hitNoChat = STUDIO.searchStudio(p, IDX.api, { hasChat: false }).find(h => h.path === p);
        assert.ok(hitNoChat, `${p} searchable in no-chat mode`);
    }

    // No-chat openManager renders every new data-s and [data-series-card]
    await UI.initSettingsUi(IDX.api);
    const openOnce = async (opts, fn, focusId = null) => {
        let root = null;
        let pOpts = null;
        const gate = deferred();
        stCtx.callGenericPopup = async (el, _t, _d, o) => { root = el; pOpts = o; return gate.promise; };
        const p = UI.openManager(focusId, opts);
        await flush();
        try { await fn(root); }
        finally {
            if (pOpts && typeof pOpts.onClosing === 'function') await pOpts.onClosing();
            gate.resolve(true);
            await p;
        }
    };

    await openOnce({ hub: 'settings', sub: 'weather' }, root => {
        assert.ok(root.querySelector('[data-s="weather.autoWeatherAlerts"]'), 'no-chat weather.autoWeatherAlerts');
    });
    await openOnce({ hub: 'settings', sub: 'api' }, root => {
        for (const p of newPaths.filter(x => x.startsWith('photos.callbacks.'))) {
            assert.ok(root.querySelector(`[data-s="${p}"]`), `no-chat ${p}`);
        }
        assert.ok(root.querySelector('[data-cb-preview-box]'));
    });
    await openOnce({ tab: 'series' }, root => {
        assert.ok(root.querySelector('[data-series-card]'), 'no-chat series card');
    });

    // Chat mode routing: immersion + immSub, optin, series, world-tab jumps, character Phone & Look
    const m = makeChat();
    m.cast.alex_1 = { id: 'alex_1', name: 'Alex One', handle: 'alex1', hasPhone: true, kind: 'character' };
    for (const p of newPaths) {
        const hitChat = STUDIO.searchStudio(p, IDX.api, { hasChat: true }).find(h => h.path === p);
        assert.ok(hitChat, `${p} searchable in chat mode`);
    }
    const wHost = makeNode('div');
    UIPLOT.renderWorldTab(wHost, IDX.api, {});
    assert.ok(wHost.querySelector('[data-jump="plot:immersion"]'));
    assert.ok(wHost.querySelector('[data-jump="settings:library"]'));

    await openOnce({ tab: 'burners' }, root => {
        assert.ok(root.querySelector('[data-imm-pane="burners"]'), 'tab=burners opens Immersion -> Burners');
    });
    await openOnce({ tab: 'optin' }, root => {
        assert.ok(root.querySelector('[data-optin-apps-panel]'), 'tab=optin opens Apps -> __optin');
    });
    await openOnce({ tab: 'carryforward' }, root => {
        assert.ok(root.querySelector('[data-series-card] [data-series-tab="export"]'));
    });
    await openOnce({ hub: 'cast', sub: 'cast', charTab: 'phone' }, async root => {
        assert.ok(root.querySelector('[data-char-optin="alex_1"]'), 'Phone & Look shows opt-in apps for alex_1');
        assert.ok(root.querySelector('[data-char-locked-apps="alex_1"]'), 'Phone & Look shows locked apps for alex_1');
        const sel = root.querySelector('[data-char-optin="alex_1"] [data-oi-val="music"]');
        sel.value = 'on';
        await sel.dispatch('change');
        assert.equal(IDX.api.resolveOptInApps('alex1').music, true);
    }, 'alex_1');

    // ui-assist skips private/6C fields and omits them from formText
    const seen = [];
    const aApi = wrapApi({ assistField: async o => { seen.push(o); return 'Refined'; } });
    const box = makeNode('div', { class: 'phx-mbody' });
    box.innerHTML = `
      <input class="text_pole" type="text" data-assist="1" data-bn-f="handle" value="bn_secret_handle">
      <input class="text_pole" type="text" data-assist="1" data-bn-f="secretName" value="bn_secret_name">
      <input class="text_pole" type="text" data-assist="1" data-sn-f="passcodeHint" value="sn_hint_secret">
      <input class="text_pole" type="text" data-assist="1" name="pin" value="pin_9988">
      <input class="text_pole" type="text" data-assist="1" name="secretName" value="sec_name_77">
      <input class="text_pole" type="text" data-assist="1" data-s="memo.voicePin" value="vpin_1122">
      <input class="text_pole" type="text" data-assist="1" data-s="memo.voicePIN" value="vpin_upper_33">
      <input class="text_pole" type="text" data-assist="1" data-s="char.secretName" value="s_sec_name_1">
      <input class="text_pole" type="text" data-assist="1" data-s="char.altSecretName" value="s_sec_name_2">
      <input class="text_pole" type="text" data-assist="1" name="doorPin" value="door_pin_44">
      <input class="text_pole" type="text" data-assist="1" name="door_pin" value="door_pin_55">
      <input class="text_pole" type="text" data-assist="1" data-al-redacted="1" value="al_red_val">
      <input class="text_pole" type="text" data-assist="1" data-ealert-redacted="1" value="ea_red_val">
      <input class="text_pole" type="text" data-assist="1" data-cl-f="img" value="cl_img_ref">
      <input class="text_pole" type="text" data-assist="1" data-cl-f="tags" value="cl_tag_val">
      <input class="text_pole" type="text" data-assist="1" data-cl-filter="q" value="cl_q_val">
      <select class="text_pole" data-al-filter="viewer"><option value="__imc_0" selected>Alice</option></select>
      <select class="text_pole" data-cl-f="ownerId"><option value="__imc_9" selected>Hidden</option></select>
      <select class="text_pole" data-cl-f="arcId"><option value="__im_keep__" selected>Kept</option></select>
      <select class="text_pole" data-cb-recipient="1"><option value="cb_rec_tok" selected>Bob</option></select>
      <textarea class="text_pole" data-sr-json>sr_json_secret_blob</textarea>
      <textarea class="text_pole" data-sr-ef="notes">sr_notes_secret</textarea>
      <div data-bn-hidden="1"><textarea class="text_pole">nested_bn_hid</textarea></div>
      <div data-bn-editor><textarea class="text_pole">nested_bn_ed</textarea></div>
      <div data-al-hidden="1"><textarea class="text_pole">nested_al_hid</textarea></div>
      <div data-cl-hidden="1"><textarea class="text_pole">nested_cl_hid</textarea></div>
      <div data-cl-scope="author"><textarea class="text_pole">nested_cl_author</textarea></div>
      <div data-ealert-hidden="1"><textarea class="text_pole">nested_ea_hid</textarea></div>
      <div data-series-panel><textarea class="text_pole">nested_sr_panel</textarea></div>
      <input class="text_pole" type="text" data-f="role" value="Dockmaster">
      <textarea class="text_pole" data-f="bio">Keeps the lantern lit</textarea>
    `;
    UIASSIST.enhanceAssist(box, aApi);
    assert.deepEqual(box.querySelectorAll('[data-aienh="1"]').map(el => el.dataset.f).sort(), ['bio', 'role']);
    const bars = box.querySelectorAll('.phx-aibar');
    await bars[bars.length - 1].querySelector('[data-ai="generate"]').click();
    await flush();
    assert.equal(seen.length, 1);
    assert.ok(seen[0].form.includes('Dockmaster'));
    for (const bad of [
        'bn_secret_handle', 'bn_secret_name', 'sn_hint_secret', 'pin_9988', 'sec_name_77', 'vpin_1122',
        'vpin_upper_33', 's_sec_name_1', 's_sec_name_2', 'door_pin_44', 'door_pin_55',
        'al_red_val', 'ea_red_val', 'cl_img_ref', 'cl_tag_val', 'cl_q_val',
        '__imc_0', '__imc_9', '__im_keep__', 'cb_rec_tok',
        'sr_json_secret_blob', 'sr_notes_secret', 'nested_bn_hid', 'nested_bn_ed', 'nested_al_hid', 'nested_cl_hid',
        'nested_cl_author', 'nested_ea_hid', 'nested_sr_panel',
    ]) {
        assert.ok(!seen[0].form.includes(bad), `formText leaked ${bad}`);
    }

    // .phx-wt-form / [data-al-form] scopes formText, non-author clue still gets assist, and click re-checks container
    const alScope = makeNode('div', { class: 'phx-mbody' });
    alScope.innerHTML = `
      <input class="text_pole" type="text" data-f="outside" value="outside_mbody_noise">
      <select class="text_pole" data-al-filter="viewer"><option value="__imc_out" selected>Alice</option></select>
      <div class="phx-wt-form" data-al-form>
        <input class="text_pole" type="text" data-al-f="title" value="Harbor Fog">
        <textarea class="text_pole" data-al-f="body">Visibility low</textarea>
      </div>
      <div class="phx-hl-editor" data-cl-editor data-cl-scope="pov">
        <input class="text_pole" type="text" data-cl-f="title" value="Ticket">
        <select class="text_pole" data-cl-f="ownerId"><option value="__imc_1" selected>Alice</option></select>
        <select class="text_pole" data-cl-f="arcId"><option value="__imar_0" selected>Arc</option></select>
        <input class="text_pole" type="text" data-cl-f="tags" value="clue_tag_secret">
        <textarea class="text_pole" data-cl-f="note">Stamped</textarea>
      </div>
    `;
    UIASSIST.enhanceAssist(alScope, aApi);
    assert.equal(alScope.querySelector('[data-al-f="body"]').dataset.aienh, '1');
    assert.equal(alScope.querySelector('[data-cl-f="note"]').dataset.aienh, '1', 'POV clue note stays eligible');
    await alScope.querySelector('[data-al-form] [data-ai="generate"]').click();
    await flush();
    assert.ok(seen[1].form.includes('Harbor Fog'));
    assert.ok(!seen[1].form.includes('outside_mbody_noise') && !seen[1].form.includes('__imc_out'));
    await alScope.querySelector('[data-cl-editor] [data-ai="generate"]').click();
    await flush();
    assert.ok(seen[2].form.includes('Ticket'));
    assert.ok(!seen[2].form.includes('__imc_1') && !seen[2].form.includes('__imar_0') && !seen[2].form.includes('clue_tag_secret'));
    // Flipping container to author-only after enhanceAssist blocks click-time assist
    alScope.querySelector('[data-cl-editor]').setAttribute('data-cl-scope', 'author');
    await alScope.querySelector('[data-cl-editor] [data-ai="generate"]').click();
    await flush();
    assert.equal(seen.length, 3, 'click-time container re-check blocks author-only clue');

    // FOCUS_ATTRS includes new 6C attrs and restores focus cleanly
    for (const attr of [
        'data-imm-tab', 'data-sn-act', 'data-sn-bypass', 'data-bn-sel', 'data-bn-reveal',
        'data-al-act', 'data-cl-sel', 'data-oi-tab', 'data-oi-val', 'data-la-app',
        'data-sr-tab', 'data-sr-act', 'data-ealert', 'data-rto', 'data-rnever',
        'data-cb-sender', 'data-cb-mode', 'data-cb-recipient',
    ]) {
        const fr = makeNode('div');
        fr.innerHTML = `<button type="button" ${attr}="k1">One</button><button type="button" ${attr}="k2">Two</button>`;
        fr.querySelector(`[${attr}="k2"]`).focus();
        const snap = UIH.captureUiState(fr);
        assert.equal(snap.focus?.loc?.attr, attr, `FOCUS_ATTRS missing ${attr}`);
        fr.innerHTML = `<button type="button" ${attr}="k0">Zero</button><button type="button" ${attr}="k1">One</button><button type="button" ${attr}="k2">Two</button>`;
        UIH.restoreUiState(fr, snap);
        assert.equal(docObj.activeElement.getAttribute(attr), 'k2');
    }

    // T6: verify real rendered markup emits non-empty values for data-cb-sender/mode/recipient, data-oi-owner, data-rto/rnever
    const realCb = makeNode('div');
    realCb.innerHTML = SETUI.picturesSettingsHtml(IDX.S(), IDX.api, { hasChat: true, idSuffix: '-ft1' });
    for (const attr of ['data-cb-sender', 'data-cb-mode', 'data-cb-recipient']) {
        const el = realCb.querySelector(`[${attr}]`);
        assert.equal(el.getAttribute(attr), '1', `real ${attr} must be non-empty`);
        el.removeAttribute('id');
        el.focus();
        const snap = UIH.captureUiState(realCb);
        assert.equal(snap.focus?.loc?.attr, attr, `real ${attr} captured via FOCUS_ATTRS`);
        assert.equal(snap.focus?.loc?.value, '1');
    }
    const realOi = makeNode('div');
    const realOiCtrl = UIIMM.renderOptInAppsPanel(realOi, IDX.api, { idSuffix: '-ft2' });
    await realOi.querySelector('[data-oi-tab="phone"]').click();
    const oiOw = realOi.querySelector('[data-oi-owner]');
    assert.ok(oiOw && oiOw.getAttribute('data-oi-owner'), 'real data-oi-owner must be non-empty');
    oiOw.removeAttribute('id');
    oiOw.focus();
    assert.equal(UIH.captureUiState(realOi).focus?.loc?.attr, 'data-oi-owner');
    realOiCtrl.destroy();
    const rfRule = RULES.newRule({ id: 'r_foc', name: 'Foc', then: { action: 'alert' } });
    m.rules = [rfRule];
    const realRh = makeNode('div');
    UIRULES.renderRulesTab(realRh, IDX.api, { onlyRule: 'r_foc', idSuffix: '-ft3' });
    const rtoEl = realRh.querySelector('[data-rto="alice"]');
    rtoEl.focus();
    assert.equal(UIH.captureUiState(realRh).focus?.loc?.attr, 'data-rto');
    rtoEl.checked = true;
    await rtoEl.dispatch('change');
    assert.equal(docObj.activeElement?.getAttribute('data-rto'), 'alice');
    const rnvEl = realRh.querySelector('[data-rnever="bob"]');
    rnvEl.focus();
    assert.equal(UIH.captureUiState(realRh).focus?.loc?.attr, 'data-rnever');
});

/* ------------------------------------------------------------------ 13. P6C-2B-2 Regression Coverage (T7) */

test('P6C.2B-2: ui-plot ev.alert redaction, ev.hideFromMe, draft/scope preservation & expiresMin bounds (H1, M1)', async () => {
    resetSt();
    const m = makeChat();

    // H1: app-owned ev.alert redacts title/body/issuer/area with data-e-redacted="1" and is omitted from ui-assist formText
    const evApp = EV.newEvent({
        id: 'ev_app_sp', name: 'Safe Name', prompt: 'Public prompt',
        source: { appId: 'x-foo', owner: 'ghost' },
        alert: {
            enabled: true,
            title: 'Alert obsidian_harbor_syndicate_boss',
            body: 'Body Aurelia Vance',
            issuer: 'Issuer crimson_lantern_cipher_key',
            area: 'Area obsidian_harbor_syndicate_boss',
        },
    });
    // H1: ev.hideFromMe === true locks even when alert.hideFromMe is false
    const evHid = EV.newEvent({
        id: 'ev_hid', name: 'Hidden Ev', hideFromMe: true,
        alert: { enabled: true, title: 'Covert Siren', body: 'Do not show', hideFromMe: false },
    });
    // M1: no-op blank edits, showOnLock/sound uncheck, uncheck with blank title/body, scope preservation
    const evDraft = EV.newEvent({ id: 'ev_draft', name: 'Draft Ev' });
    const evScoped = EV.newEvent({ id: 'ev_scoped', name: 'Scoped Ev' });
    evScoped.alert = {
        enabled: true, kind: 'curfew', severity: 'extreme', title: '', body: '',
        issuer: 'Harbor Watch', area: 'Pier 4', expiresMin: 90, pinned: true,
        showOnLock: true, sound: true, hideFromMe: false,
        targets: ['alice'], sendToNet: 'net_a', never: ['bob'], neverNet: 'net_b',
    };
    m.events = [evApp, evHid, evDraft, evScoped];

    const hApp = makeNode('div');
    const seen = [];
    const aApi = wrapApi({ assistField: async o => { seen.push(o); return 'Ok'; } });
    UIPLOT.renderEventsTab(hApp, aApi, { eventSel: 'ev_app_sp', openMap: new Map(), idSuffix: '-p1' });
    for (const f of ['title', 'body', 'issuer', 'area']) {
        const el = hApp.querySelector(`[data-ealert="${f}"]`);
        assert.equal(el.dataset.eRedacted, '1', `app-owned ev.alert.${f} must be marked redacted`);
        assert.equal(el.value, '[Hidden — spoiler-safe mystery]');
    }
    assert.ok(!hApp.innerHTML.includes('obsidian_harbor_syndicate_boss'));
    assert.ok(!hApp.innerHTML.includes('Aurelia Vance'));
    assert.ok(!hApp.innerHTML.includes('crimson_lantern_cipher_key'));
    // Blocked edit restores redacted placeholder
    const appTitle = hApp.querySelector('[data-ealert="title"]');
    appTitle.value = 'Tampered';
    await appTitle.dispatch('change');
    assert.equal(appTitle.value, '[Hidden — spoiler-safe mystery]');
    UIASSIST.enhanceAssist(hApp, aApi);
    const promptBar = hApp.querySelector('[data-e="prompt"]').closest('.phx-fld, label')?.parentElement?.querySelector('.phx-aibar [data-ai="generate"]');
    assert.ok(promptBar, 'ev.prompt should have an assist generate button');
    await promptBar.click();
    await flush();
    assert.ok(!seen[0].form.includes('obsidian_harbor_syndicate_boss'));
    assert.ok(!seen[0].form.includes('Aurelia Vance'));

    // ev.hideFromMe cancel -> stays locked, confirm -> reveals with data-ealert-hidden="1", Hide -> re-locks
    const hHid = makeNode('div');
    const hidUi = { eventSel: 'ev_hid', openMap: new Map(), idSuffix: '-p2' };
    UIPLOT.renderEventsTab(hHid, IDX.api, hidUi);
    assert.ok(hHid.querySelector('[data-ealert-locked="1"]'));
    assert.ok(!hHid.innerHTML.includes('Covert Siren'));
    stCtx.callGenericPopup = async () => false;
    await hHid.querySelector('[data-ev="alertreveal"]').click();
    assert.ok(hHid.querySelector('[data-ealert-locked="1"]'), 'cancel keeps locked');
    stCtx.callGenericPopup = async () => true;
    await hHid.querySelector('[data-ev="alertreveal"]').click();
    assert.equal(hHid.querySelector('[data-ealert-box]').dataset.ealertHidden, '1');
    assert.equal(hHid.querySelector('[data-ealert="title"]').value, 'Covert Siren');
    assert.equal(hHid.querySelector('[data-ealert="hideFromMe"]').disabled, true);
    await hHid.querySelector('[data-ev="alertreveal"]').click();
    assert.ok(hHid.querySelector('[data-ealert-locked="1"]'), 'Hide re-locks');

    // M1: no-op blank edits & unchecking showOnLock/sound when !prevAl do not auto-enable
    const hDr = makeNode('div');
    UIPLOT.renderEventsTab(hDr, IDX.api, { eventSel: 'ev_draft', openMap: new Map(), idSuffix: '-p3' });
    for (const f of ['issuer', 'area', 'expiresMin', 'title', 'body']) {
        const el = hDr.querySelector(`[data-ealert="${f}"]`);
        el.value = '';
        await el.dispatch('change');
        assert.equal(evDraft.alert, undefined, `blank ${f} must not create/enable ev.alert`);
    }
    const sol = hDr.querySelector('[data-ealert="showOnLock"]');
    sol.checked = false;
    await sol.dispatch('change');
    assert.equal(evDraft.alert?.enabled, false, 'unchecking showOnLock must not auto-enable');
    assert.equal(evDraft.alert?.showOnLock, false);
    assert.equal(hDr.querySelector('[data-ealert="enabled"]').checked, false);

    // M1: unchecking enabled with blank title/body preserves fields & alert-level scoping; expiresMin bounds
    const hSc = makeNode('div');
    UIPLOT.renderEventsTab(hSc, IDX.api, { eventSel: 'ev_scoped', openMap: new Map(), idSuffix: '-p4' });
    const scExp = hSc.querySelector('[data-ealert="expiresMin"]');
    scExp.value = '0';
    await scExp.dispatch('change');
    assert.equal(evScoped.alert.expiresMin, 90);
    assert.equal(String(scExp.value), '90');
    scExp.value = '999999';
    await scExp.dispatch('change');
    assert.equal(evScoped.alert.expiresMin, 525600);
    scExp.value = 'abc';
    await scExp.dispatch('focusout');
    assert.equal(String(scExp.value), '525600');
    const scEn = hSc.querySelector('[data-ealert="enabled"]');
    scEn.checked = false;
    await scEn.dispatch('change');
    assert.equal(evScoped.alert.enabled, false);
    assert.equal(evScoped.alert.kind, 'curfew');
    assert.equal(evScoped.alert.severity, 'extreme');
    assert.equal(evScoped.alert.issuer, 'Harbor Watch');
    assert.equal(evScoped.alert.area, 'Pier 4');
    assert.equal(evScoped.alert.expiresMin, 525600);
    assert.equal(evScoped.alert.pinned, true);
    assert.deepEqual(evScoped.alert.targets, ['alice']);
    assert.equal(evScoped.alert.sendToNet, 'net_a');
    assert.deepEqual(evScoped.alert.never, ['bob']);
    assert.equal(evScoped.alert.neverNet, 'net_b');
    assert.equal(hSc.querySelector('[data-ealert="issuer"]').value, 'Harbor Watch');
    assert.ok(hSc.querySelector('details[data-sec="alert"] summary').textContent.includes('off · 0 tokens'));
});

test('P6C.2B-2: ui-rules alert targeting, redaction, hideFromMe, edge values & ui-propose-fields alert (M3, L6)', async () => {
    resetSt();
    const m = makeChat();
    m.cast.corp = { id: 'corp', name: 'Harbor Corp', kind: 'entity', hasPhone: false };
    m.cast.nophone = { id: 'nophone', name: 'No Phone', kind: 'character', hasPhone: false };
    m.networks = [
        { id: 'net_pub', name: 'Dock Crew' },
        { id: 'net_sp', name: 'Crew of obsidian_harbor_syndicate_boss' },
        { id: 'net_hid', name: 'Hidden Net', hideFromMe: true },
    ];
    const rPick = RULES.newRule({ id: 'r_pick', name: 'Pick', then: { action: 'group', who: 'picked', whoIds: ['alice'] } });
    const rAppScope = RULES.newRule({ id: 'r_asc', name: 'AppSc', scope: { kind: 'app', id: 'news' }, then: { action: 'alert', sendTo: ['ghost'] } });
    const rAppSp = RULES.newRule({
        id: 'r_asp', name: 'AppSp', source: { appId: 'x-foo', owner: 'ghost' },
        then: {
            action: 'alert',
            alertTitle: 'T obsidian_harbor_syndicate_boss',
            text: 'B Aurelia Vance',
            alertIssuer: 'I crimson_lantern_cipher_key',
            alertArea: 'A obsidian_harbor_syndicate_boss',
        },
    });
    const rEdge = RULES.newRule({ id: 'r_edge', name: 'Edge', then: { action: 'alert', alertExpiresMin: 0.4 } });
    const rHid = RULES.newRule({ id: 'r_hid', name: 'HidRule', hideFromMe: true, then: { action: 'alert', alertTitle: 'SecretRuleBanner', text: 'HiddenBody' } });
    m.rules = [rPick, rAppScope, rAppSp, rEdge, rHid];

    // M3: switching who: 'picked' -> alert resets who/whoIds
    const h1 = makeNode('div');
    UIRULES.renderRulesTab(h1, IDX.api, { onlyRule: 'r_pick', idSuffix: '-m3a' });
    const act = h1.querySelector('[data-r="then.action"]');
    act.value = 'alert';
    await act.dispatch('change');
    assert.equal(rPick.then.who, 'scope');
    assert.deepEqual(rPick.then.whoIds, []);
    // entity/hasPhone:false excluded; network spoiler masked & hidden net omitted
    assert.equal(h1.querySelector('[data-rto="corp"]'), null);
    assert.equal(h1.querySelector('[data-rto="nophone"]'), null);
    const netSel = h1.querySelector('[data-r="then.sendToNet"]');
    assert.ok(!netSel.textContent.includes('obsidian_harbor_syndicate_boss'));
    assert.ok(!netSel.textContent.includes('Hidden Net'));
    // never / neverNet reflected in summary
    const nv = h1.querySelector('[data-rnever="bob"]');
    nv.checked = true;
    await nv.dispatch('change');
    assert.ok(h1.querySelector('[data-dkey="rule-alert-tg-r_pick-m3a"] summary').textContent.includes('with exclusions'));
    // Reject BAD_KEYS and hidden IDs on rto/rnever
    const fakeChk = makeNode('input', { type: 'checkbox', 'data-rto': 'ghost' });
    fakeChk.checked = true;
    h1.querySelector('.phx-rule-ed').appendChild(fakeChk);
    await fakeChk.dispatch('change');
    assert.equal(fakeChk.checked, false);
    assert.ok(!rPick.then.sendTo.includes('ghost'));
    const badChk = makeNode('input', { type: 'checkbox', 'data-rnever': '__proto__' });
    badChk.checked = true;
    h1.querySelector('.phx-rule-ed').appendChild(badChk);
    await badChk.dispatch('change');
    assert.equal(badChk.checked, false);
    assert.ok(!rPick.then.never.includes('__proto__'));

    // M3: scope.kind === 'app' with only hidden sendTo warns and does not leak 'scoped'
    const h2 = makeNode('div');
    UIRULES.renderRulesTab(h2, IDX.api, { onlyRule: 'r_asc', idSuffix: '-m3b' });
    assert.ok(h2.querySelector('[data-r-alert-appscope-warn]'));
    assert.ok(!h2.querySelector('[data-dkey="rule-alert-tg-r_asc-m3b"] summary').textContent.includes('(scoped)'));
    const sn = h2.querySelector('[data-r="then.sendToNet"]');
    sn.value = 'net_pub';
    await sn.dispatch('change');
    assert.equal(h2.querySelector('[data-r-alert-appscope-warn]'), null);
    assert.ok(h2.querySelector('[data-dkey="rule-alert-tg-r_asc-m3b"] summary').textContent.includes('scoped'));

    // L6: app-owned spoiler redaction, blocked run/fill, DOM restore
    let ran = 0;
    const h3 = makeNode('div');
    UIRULES.renderRulesTab(h3, wrapApi({ runRule: async () => { ran++; } }), { onlyRule: 'r_asp', idSuffix: '-m3c' });
    const h3Box = h3.querySelector('[data-ralert-box]');
    for (const f of ['then.alertTitle', 'then.text', 'then.alertIssuer', 'then.alertArea']) {
        const el = h3Box.querySelector(`[data-r="${f}"]`);
        assert.equal(el.dataset.rRedacted, '1', `app-owned rule ${f} must be redacted`);
        assert.equal(el.value, '[Hidden — spoiler-safe mystery]');
    }
    assert.ok(!h3Box.innerHTML.includes('obsidian_harbor_syndicate_boss'));
    assert.ok(!h3.innerHTML.includes('T obsidian_harbor_syndicate_boss'));
    assert.ok(!h3.innerHTML.includes('A obsidian_harbor_syndicate_boss'));
    assert.ok(!h3.innerHTML.includes('Aurelia Vance'));
    assert.ok(!h3.innerHTML.includes('crimson_lantern_cipher_key'));
    const testBtn = h3.querySelector('[data-ra="test"]');
    testBtn.disabled = false;
    await testBtn.click();
    assert.equal(ran, 0, 'app-owned alert rule cannot run even if button re-enabled');
    const rtoApp = h3.querySelector('[data-rto="alice"]');
    rtoApp.checked = true;
    await rtoApp.dispatch('change');
    assert.equal(rtoApp.checked, false);
    assert.deepEqual(rAppSp.then.sendTo, []);

    // L6: alertExpiresMin edge values (0.4 -> 1, 999999 -> 525600, boolean/object/Symbol -> '')
    for (const [raw, want] of [[0.4, '1'], [999999, '525600'], [true, ''], [{}, ''], [Symbol('x'), ''], [-5, '']]) {
        rEdge.then.alertExpiresMin = raw;
        const he = makeNode('div');
        UIRULES.renderRulesTab(he, IDX.api, { onlyRule: 'r_edge', idSuffix: '-m3d' });
        assert.equal(String(he.querySelector('[data-r="then.alertExpiresMin"]').value), want);
    }
    rEdge.then.alertExpiresMin = 0.4;
    const he2 = makeNode('div');
    UIRULES.renderRulesTab(he2, IDX.api, { onlyRule: 'r_edge', idSuffix: '-m3e' });
    const exIn = he2.querySelector('[data-r="then.alertExpiresMin"]');
    exIn.value = '0';
    await exIn.dispatch('change');
    assert.equal(String(exIn.value), '1');

    // L6: r.hideFromMe masks alertTitle in summary and locks editor until revealed
    const h5 = makeNode('div');
    UIRULES.renderRulesTab(h5, IDX.api, { onlyRule: 'r_hid', idSuffix: '-m3f' });
    assert.ok(h5.querySelector('[data-ralert-locked="1"]'));
    assert.ok(!h5.innerHTML.includes('SecretRuleBanner') && !h5.innerHTML.includes('HiddenBody'));
    stCtx.callGenericPopup = async () => true;
    await h5.querySelector('[data-ra="alertreveal"]').click();
    assert.equal(h5.querySelector('[data-ralert-box]').dataset.ealertHidden, '1');
    assert.equal(h5.querySelector('[data-r="then.alertTitle"]').value, 'SecretRuleBanner');
    await h5.querySelector('[data-ra="alertreveal"]').click();
    assert.ok(h5.querySelector('[data-ralert-locked="1"]'));

    // L6: ui-propose-fields rule alert fields & app-owned filtering
    const fCtx = UIPF.createFieldContext(IDX.api, { prefix: 'phx-pfr', dkeyPrefix: 'pfr' });
    const dAlert = UIPF.cloneDraftItem({ id: 'pr1', type: 'rule', label: 'R', proposed: { name: 'R', then: { action: 'alert', alertKind: 'curfew', alertTitle: 'Curfew' } } });
    UIPF.resetFieldContextTokens(fCtx);
    const nAlert = assertCleanHtml(UIPF.renderProposalField(dAlert, 0, fCtx), 'pf:rule-alert');
    assert.ok(nAlert.textContent.includes('Alert kind') && nAlert.textContent.includes('Alert title'));
    const dApp = UIPF.cloneDraftItem({ id: 'pr2', type: 'rule', label: 'RA', proposed: { name: 'RA', source: { appId: 'x-foo' }, then: { action: 'notify' } } });
    UIPF.resetFieldContextTokens(fCtx);
    const nApp = assertCleanHtml(UIPF.renderProposalField(dApp, 0, fCtx), 'pf:rule-app');
    const appActLbl = findByText(nApp, 'label', 'Then action');
    const appActSel = (appActLbl && (appActLbl.querySelector('select') || appActLbl.closest('.phx-fld')?.querySelector('select')))
        || nApp.querySelectorAll('select').find(el => el.textContent.includes('Show a notification'));
    assert.ok(appActSel && !appActSel.textContent.includes('Broadcast alert'));
    appActSel.value = UIPF.tokValue(fCtx, 'alert', { force: true });
    const blockedRes = UIPF.applyFieldChange(dApp, appActSel, fCtx, { commit: true });
    assert.equal(blockedRes.changed, false);
    assert.equal(dApp.proposed.then.action, 'notify');
});

test('P6C.2B-2: EXTRA_PHONE_ACTS target inputs, preservation & slug/item masking across all 3 editors (M4)', async () => {
    resetSt();
    const m = makeChat();
    m.alerts = [{ id: 'al_hid_99', title: 'Hidden', hideFromMe: true }];
    m.clues = [{ id: 'cl_hid_99', title: 'Hidden', hideFromMe: true }];
    m.extraApps = { bob: { voicememos: { items: [{ id: 'vm_hid_99', title: 'Hidden', hideFromMe: true }] } } };

    assert.equal(UITRIG.PHONE_TARGET_ACTS.size, 17);
    assert.equal(UITRIG.EXTRA_PHONE_TARGET_ACTS.size, 6);
    assert.equal(UITRIG.ALL_PHONE_TARGET_ACTS.size, 23);

    // 1. ui-triggers.js: switch to each of the 6 EXTRA_PHONE_ACTS preserves target; text clears it
    const holder = { triggers: [{ type: 'phone', what: 'like', who: 'alice', target: 'keep_me' }] };
    const tHost = makeNode('div');
    const drawT = () => { tHost.innerHTML = UITRIG.triggersBlock('ev:1', holder, UITRIG.triggerOptions(IDX.api)); };
    UITRIG.bindTriggers(tHost, () => ({ holder, save: () => {}, redraw: drawT }));
    drawT();
    for (const [what] of EV.EXTRA_PHONE_ACTS) {
        const ws = tHost.querySelector('[data-tgf="what"]');
        ws.value = what;
        await ws.dispatch('change');
        assert.equal(holder.triggers[0].target, 'keep_me', `ui-triggers kept target for ${what}`);
        const ti = tHost.querySelector('[data-tgf="target"]');
        assert.ok(ti && ti.placeholder === UITRIG.phoneTargetPlaceholder(what), `placeholder for ${what}`);
    }
    const wsText = tHost.querySelector('[data-tgf="what"]');
    wsText.value = 'text';
    await wsText.dispatch('change');
    assert.equal(holder.triggers[0].target, undefined);

    // 2. ui-images-meta.js
    const photo = {
        key: 'k_m4', id: 'p_m4', kind: 'photo', share: 'private', revealState: 'held',
        triggers: [{ id: 't1', type: 'phone', what: 'like', who: 'alice', target: 'keep_meta' }],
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
    const drawM = () => { mHost.innerHTML = UIMETA.photoMetaEditorHtml(photo, mApi, metaUi); };
    drawM();
    for (const [what] of EV.EXTRA_PHONE_ACTS) {
        const ws = mHost.querySelector('[data-ptg-f="what"]');
        ws.value = what;
        await UIMETA.handlePhotoMetaChange({ target: ws }, mApi, metaUi, { alive: () => true, after: drawM });
        assert.equal(photo.triggers[0].target, 'keep_meta', `ui-images-meta kept target for ${what}`);
        assert.ok(mHost.querySelector('[data-ptg-f="target"]'), `ui-images-meta rendered target for ${what}`);
    }

    // 3. ui-propose-fields.js
    const fCtx = UIPF.createFieldContext(IDX.api, { prefix: 'phx-pfm4', dkeyPrefix: 'pfm4' });
    const draft = UIPF.cloneDraftItem({ id: 'it_m4', type: 'rule', label: 'R', proposed: { name: 'R', triggers: [{ id: 't1', type: 'phone', what: 'like', target: 'keep_pf' }] } });
    const pfHost = makeNode('div');
    const drawPf = () => { UIPF.resetFieldContextTokens(fCtx); pfHost.innerHTML = UIPF.renderProposalField(draft, 0, fCtx); };
    drawPf();
    for (const [what, lbl] of EV.EXTRA_PHONE_ACTS) {
        const ws = pfHost.querySelector('[aria-label="Action"]');
        ws.value = optValByLabel(ws, lbl);
        UIPF.applyFieldChange(draft, ws, fCtx, { commit: true });
        drawPf();
        assert.equal(draft.proposed.triggers[0].target, 'keep_pf', `ui-propose-fields kept target for ${what}`);
        assert.ok(pfHost.querySelector('[aria-label="Target ID"]'), `ui-propose-fields rendered target for ${what}`);
    }

    // Slug-safe hidden char (shadow9 -> shadow_9) & hideFromMe alert/clue/memo ID masking across all 3 editors
    for (const [what, secret, to] of [
        ['snoop', 'shadow9', 'shadow9'],
        ['alert', 'al_hid_99', ''],
        ['clue', 'cl_hid_99', ''],
        ['voicememo', 'vm_hid_99', ''],
    ]) {
        const tr = { id: 'tx', type: 'phone', what, target: secret, to };
        const masked = UITRIG.maskPhoneTriggerForDisplay(m, tr);
        assert.notEqual(masked.target, secret);
        if (to) assert.notEqual(masked.to, to);
        const hT = UITRIG.triggersBlock('ev:x', { triggers: [tr] }, UITRIG.triggerOptions(IDX.api));
        assert.ok(!hT.includes(secret), `ui-triggers leaked ${secret}`);
        const hM = UIMETA.photoMetaEditorHtml(Object.assign({}, photo, { triggers: [tr] }), mApi, {});
        assert.ok(!hM.includes(secret), `ui-images-meta leaked ${secret}`);
        const dX = UIPF.cloneDraftItem({ id: 'itx', type: 'rule', label: 'R', proposed: { name: 'R', triggers: [tr] } });
        UIPF.resetFieldContextTokens(fCtx);
        const hP = UIPF.renderProposalField(dX, 0, fCtx);
        assert.ok(!hP.includes(secret), `ui-propose-fields leaked ${secret}`);
    }
});

test('P6C.2B-2: settings sync, cbpreview, ui-theme externalFonts & ui-apps regressions (M7, M8, L1, L2, L4, L8, N2)', async () => {
    const s = resetSt();
    const m = makeChat();

    // M7: weather.autoWeatherAlerts strict === true + data-sreset
    const wWrap = makeNode('div');
    wWrap.innerHTML = SETUI.weatherSettingsHtml(s, IDX.api, { hasChat: true, idSuffix: '-wx1' });
    SETUI.bindSettingsEvents(wWrap, IDX.api, { onSync: () => SETUI.syncSettingsContainer(wWrap, IDX.api) });
    for (const [val, want] of [['false', false], [1, false], [true, true], [null, false]]) {
        s.weather.autoWeatherAlerts = val;
        SETUI.syncSettingsContainer(wWrap, IDX.api);
        assert.equal(wWrap.querySelector('[data-s="weather.autoWeatherAlerts"]').checked, want, `autoWeatherAlerts=${String(val)}`);
    }
    s.weather.autoWeatherAlerts = true;
    await wWrap.querySelector('[data-sreset="weather.autoWeatherAlerts"]').click();
    assert.equal(s.weather.autoWeatherAlerts, false);

    // M7 + L8: photos.callbacks normalizeCallbackSettings in sync, clamping & DEFAULT_PHOTO_CALLBACKS fallback
    m.cast.npc1 = { id: 'npc1', name: 'Baker NPC', kind: 'npc', hasPhone: true };
    m.cast.quiet = { id: 'quiet', name: 'Quiet One', kind: 'character', hasPhone: true, noPhoneContent: true };
    m.cast.alt_key = { id: 'other_id', name: 'Alt Hidden', kind: 'character', hasPhone: true, hideFromMe: true };
    const reqs = [];
    let mockRes = null;
    const cbApi = wrapApi({
        DEFAULTS: { photos: {} },
        previewCallbackCandidates: req => { reqs.push(req); return mockRes; },
    });
    const pWrap = makeNode('div');
    pWrap.innerHTML = SETUI.picturesSettingsHtml(s, cbApi, { hasChat: true, idSuffix: '-cb2' });
    SETUI.bindSettingsEvents(pWrap, cbApi, { onSync: () => SETUI.syncSettingsContainer(pWrap, cbApi) });

    s.photos.callbacks = { enabled: 'false', groupChance: 5, dmChance: null, maxPicks: 99, cooldownTurns: -3 };
    SETUI.syncSettingsContainer(pWrap, cbApi);
    assert.equal(pWrap.querySelector('[data-s="photos.callbacks.enabled"]').checked, PC.normalizeCallbackSettings({ enabled: 'false' }).enabled);
    assert.equal(String(pWrap.querySelector('[data-s="photos.callbacks.groupChance"]').value), '1');
    assert.equal(String(pWrap.querySelector('[data-s="photos.callbacks.dmChance"]').value), String(PC.DEFAULT_PHOTO_CALLBACKS.dmChance));
    assert.equal(String(pWrap.querySelector('[data-s="photos.callbacks.maxPicks"]').value), '3');
    assert.equal(String(pWrap.querySelector('[data-s="photos.callbacks.cooldownTurns"]').value), '0');

    // Clamp dmChance, socialChance, cooldownTurns, minAgeTurns, negative & blank fallback (change + focusout)
    for (const [k, raw, want] of [
        ['dmChance', '-0.5', 0], ['socialChance', '2.5', 1],
        ['cooldownTurns', '88', 50], ['minAgeTurns', '-4', 0],
    ]) {
        const el = pWrap.querySelector(`[data-s="photos.callbacks.${k}"]`);
        el.value = raw;
        await el.dispatch('change');
        assert.equal(s.photos.callbacks[k], want, `clamped ${k}`);
    }
    delete s.photos.callbacks.dmChance;
    const dmEl = pWrap.querySelector('[data-s="photos.callbacks.dmChance"]');
    dmEl.value = '';
    await dmEl.dispatch('change');
    assert.equal(String(dmEl.value), String(PC.DEFAULT_PHOTO_CALLBACKS.dmChance));
    dmEl.value = '';
    await dmEl.dispatch('focusout');
    assert.equal(String(dmEl.value), String(PC.DEFAULT_PHOTO_CALLBACKS.dmChance));

    // M8 + L8: npc/noPhoneContent excluded, stale sender fails closed, group/dm audience, shared-photo pool vs total/picked, null total, off note
    const sSel = pWrap.querySelector('[data-cb-sender]');
    assert.ok(!sSel.textContent.includes('Baker NPC') && !sSel.textContent.includes('Quiet One'));
    sSel.value = 'removed_char';
    await pWrap.querySelector('[data-ui="cbpreview"]').click();
    assert.equal(reqs.length, 0, 'stale sender must fail closed');
    assert.ok(pWrap.querySelector('[data-cb-stale-sender]'));

    // 14 rows across 7 distinct shared photos (total = 7 <= 12, pool = 14 > 12)
    const sharedPool = [];
    for (let i = 1; i <= 7; i++) {
        sharedPool.push({ id: `sp_${i}`, desc: `Shot ${i}`, kind: 'photo', by: 'alice', shared: true });
        sharedPool.push({ id: `sp_${i}`, desc: `Shot ${i}`, kind: 'photo', by: 'bob', shared: true });
    }
    mockRes = { surface: 'group', total: 7, picks: [{ id: 'sp_1', by: 'alice' }], pool: sharedPool };
    sSel.value = '';
    pWrap.querySelector('[data-cb-mode]').value = 'group';
    s.photos.offerToAI = false;
    s.photos.callbacks.enabled = false;
    await pWrap.querySelector('[data-ui="cbpreview"]').click();
    const out = pWrap.querySelector('[data-cb-preview-out]');
    assert.deepEqual(reqs[0].audience, ['alice', 'bob']);
    assert.ok(out.querySelector('[data-cb-off-note]'));
    assert.equal(out.querySelectorAll('.phx-badge-act').length, 1, 'picked keyed by (id, by), not id alone');
    assert.ok(out.textContent.includes('7 eligible photos') && out.textContent.includes('14 candidate rows'));
    assert.ok(out.textContent.includes('Showing 12 of 14 candidate rows'));

    // DM mode with recipient, without recipient, same recipient, and stale recipient
    pWrap.querySelector('[data-cb-mode]').value = 'dm';
    sSel.value = 'alice';
    const rSel = pWrap.querySelector('[data-cb-recipient]');
    rSel.value = '';
    mockRes = {
        surface: 'dm', total: null, picks: [],
        pool: [
            { id: 'ok1', desc: { bad: 1 }, kind: Symbol('k'), by: 'alice' },
            { id: 'hid1', desc: 'x', hideFromMe: true, by: 'alice' },
            { id: 'hid2', desc: 'y', hidden: true, by: 'alice' },
            { id: 'hid3', desc: 'z', by: 'altkey' }, // matches ck slug even though cv.id differs
        ],
    };
    await pWrap.querySelector('[data-ui="cbpreview"]').click();
    assert.deepEqual(reqs[1].audience, []);
    assert.ok(out.textContent.includes('1 eligible photo'), 'null total and hidden rows handled');
    assert.ok(!out.textContent.includes('hid1') && !out.textContent.includes('hid2') && !out.textContent.includes('hid3'));
    assert.ok(!out.textContent.includes('[object'));
    rSel.value = 'bob';
    await pWrap.querySelector('[data-ui="cbpreview"]').click();
    assert.deepEqual(reqs[2].audience, ['bob']);
    assert.ok(out.querySelector('[data-cb-audience]').textContent.includes('Bob'));
    rSel.value = 'alice';
    await pWrap.querySelector('[data-ui="cbpreview"]').click();
    assert.ok(out.querySelector('[data-cb-same-recipient]'));
    rSel.value = 'ghost';
    await pWrap.querySelector('[data-ui="cbpreview"]').click();
    assert.ok(out.querySelector('[data-cb-stale-recipient]'));

    // L1: ui-theme.js externalFonts when mounted with false, then deleted / undefined / 'false' / null phoneLook
    s.phoneLook = Object.assign({}, PT.DEFAULT_PHONE_LOOK, { externalFonts: false });
    const efSeen = [];
    const thHost = makeNode('div');
    const thCtrl = UITHEME.renderThemeStudio(thHost, wrapApi({
        buildThemePreviewDoc: args => { efSeen.push(args.externalFonts); return '<!doctype html>'; },
    }), { idSuffix: '-thl1', openMap: new Map() });
    assert.equal(efSeen.at(-1), false);
    delete s.phoneLook.externalFonts;
    thCtrl.refreshPreview();
    assert.equal(efSeen.at(-1), true, 'deleting externalFonts reverts to true');
    s.phoneLook.externalFonts = 'false';
    thCtrl.refreshPreview();
    assert.equal(efSeen.at(-1), false);
    s.phoneLook.externalFonts = undefined;
    thCtrl.refreshPreview();
    assert.equal(efSeen.at(-1), true);
    s.phoneLook.externalFonts = false;
    thCtrl.refreshPreview();
    assert.equal(efSeen.at(-1), false);
    s.phoneLook = null;
    thCtrl.refreshPreview();
    assert.equal(efSeen.at(-1), true, 'null phoneLook reverts to true');
    thCtrl.destroy();
    s.phoneLook = Object.assign({}, PT.DEFAULT_PHONE_LOOK);

    // L2, L4, N2, forum lv.gated: ui-apps.js
    m.appProfiles['x-w2'] = { id: 'x-w2', label: 'W', icon: '📚', color: '#334155', source: 'custom', kit: 'wiki', levers: {}, data: { entries: [], categories: [] } };
    m.appProfiles['x-t2'] = { id: 'x-t2', label: 'T', icon: '📊', color: '#334155', source: 'custom', kit: 'tracker', levers: {}, data: { meters: [], logs: [] } };
    m.appProfiles['x-b2'] = { id: 'x-b2', label: 'B', icon: '🎟', color: '#334155', source: 'custom', kit: 'bookings', levers: { defaultTime: '9:30', currency: '' }, data: { services: [], bookings: [] } };
    m.appProfiles['x-f2'] = { id: 'x-f2', label: 'F', icon: '💬', color: '#334155', source: 'custom', kit: 'forum', levers: { passphrase: '', passHash: 'h1', gated: true }, data: { boards: [] } };
    IDX.api.setOptInApp('wallet', true, { scope: 'chat' });
    IDX.api.setOptInApp('music', true, { scope: 'phone', ownerId: 'bob' });

    const fillGate = deferred();
    let fillCalls = 0;
    const aHost = makeNode('div');
    const aUi = { appSel: '__optin', openMap: new Map(), idSuffix: '-apl2' };
    const aClean = UIAPPS.renderAppsTab(aHost, wrapApi({
        fillExtraApp: () => { fillCalls++; return fillGate.promise; },
    }), aUi);
    // N2: phone-only override counted in sidebar
    assert.ok(aHost.querySelector('[data-asel="__optin"]').textContent.includes('2/5 on (1 phone-only)'));
    // L2: onChanged during in-flight Fill updates left list without destroying optInCtrl
    const oiSlot = aHost.querySelector('[data-optin-apps-host]');
    const fp = aHost.querySelector('[data-oi-fill="wallet"]').click();
    await flush();
    assert.equal(fillCalls, 1);
    const mapsSel = aHost.querySelector('[data-oi-val="maps"]');
    mapsSel.value = 'on';
    await mapsSel.dispatch('change');
    assert.equal(aHost.querySelector('[data-optin-apps-host]'), oiSlot, 'opt-in host not remounted mid-fill');
    assert.ok(aHost.querySelector('[data-asel="__optin"]').textContent.includes('3/5 on'));
    // Concurrent fill stays blocked
    const mapsFill = aHost.querySelector('[data-oi-fill="maps"]');
    if (mapsFill) await mapsFill.click();
    assert.equal(fillCalls, 1, 'concurrent fill stays blocked while first fill is in flight');
    fillGate.resolve({ ok: true, added: 2 });
    await fp;
    // Switching away destroys opt-in panel listeners
    await aHost.querySelector('[data-asel="x-w2"]').click();
    assert.equal(oiSlot._totalListeners(), 0, '__optin listeners cleaned on switch');

    // L4: validateKitData (wiki categories, tracker metersByOwner, bookings services/bookings)
    aHost.querySelector('[data-adata]').value = '{"categories":[{"bad":1}]}';
    await aHost.querySelector('[data-aa="savedata"]').click();
    assert.ok(toasts.some(t => t.level === 'error' && String(t.msg).includes('categories')));
    await aHost.querySelector('[data-asel="x-t2"]').click();
    aHost.querySelector('[data-adata]').value = '{"metersByOwner":{"alice":"bad"}}';
    await aHost.querySelector('[data-aa="savedata"]').click();
    assert.ok(toasts.some(t => t.level === 'error' && String(t.msg).includes('metersByOwner')));
    aHost.querySelector('[data-adata]').value = '{"meters":[],"logs":[],"metersByOwner":{"alice":{"hp":50}}}';
    await aHost.querySelector('[data-aa="savedata"]').click();
    assert.equal(m.appProfiles['x-t2'].data.metersByOwner.alice.hp, 50);

    // L4 + N2: bookings defaultTime 9:30 -> 09:30, 25:99 rejected, focusout restore, currency blank & surrogate-safe
    await aHost.querySelector('[data-asel="x-b2"]').click();
    const dt = aHost.querySelector('[data-alv="defaultTime"]');
    assert.equal(dt.value, '09:30');
    dt.value = '25:99';
    await dt.dispatch('change');
    assert.equal(dt.value, '09:30');
    dt.value = '8:05';
    await dt.dispatch('change');
    assert.equal(m.appProfiles['x-b2'].levers.defaultTime, '08:05');
    assert.equal(dt.value, '08:05');
    dt.value = '99:00';
    await dt.dispatch('focusout');
    assert.equal(dt.value, '08:05');
    const curEl = aHost.querySelector('[data-alv="currency"]');
    assert.equal(curEl.value, '$');
    curEl.value = '12345678901🪙'; // 11 ASCII + 2-unit emoji = 13 -> must not split surrogate pair
    await curEl.dispatch('change');
    assert.equal(m.appProfiles['x-b2'].levers.currency, '12345678901');
    curEl.value = '';
    await curEl.dispatch('change');
    assert.equal(m.appProfiles['x-b2'].levers.currency, '$');
    aHost.querySelector('[data-adata]').value = '{"services":["bad"]}';
    await aHost.querySelector('[data-aa="savedata"]').click();
    assert.ok(toasts.some(t => t.level === 'error' && String(t.msg).includes('services')));

    // Forum passphrase edit & clear remove both passHash and gated
    await aHost.querySelector('[data-asel="x-f2"]').click();
    const pp = aHost.querySelector('[data-alv="passphrase"]');
    pp.value = 'open-sesame';
    await pp.dispatch('change');
    assert.equal('passHash' in m.appProfiles['x-f2'].levers, false);
    assert.equal('gated' in m.appProfiles['x-f2'].levers, false);
    m.appProfiles['x-f2'].levers.passHash = 'h2';
    m.appProfiles['x-f2'].levers.gated = true;
    await aHost.querySelector('[data-alv-clear="passphrase"]').click();
    assert.equal('passHash' in m.appProfiles['x-f2'].levers, false);
    assert.equal('gated' in m.appProfiles['x-f2'].levers, false);
    if (typeof aClean === 'function') aClean();
    else if (aClean?.destroy) aClean.destroy();

    // L7: no-chat renderAppsTab with appSel: '__optin' mounts opt-in panel
    IDX.state.memory.mem = null;
    IDX.state.chatEpoch++;
    const ncHost = makeNode('div');
    const ncClean = UIAPPS.renderAppsTab(ncHost, IDX.api, { appSel: '__optin', openMap: new Map(), idSuffix: '-apnc' });
    assert.ok(ncHost.querySelector('[data-optin-apps-panel]'));
    if (typeof ncClean === 'function') ncClean();
    else if (ncClean?.destroy) ncClean.destroy();
});

test('P6C.2B-2: routing, no-chat optin, search click-through, seriescarry, library draft, checkChat & Phone/Look (M9, M10, L7, N3)', async () => {
    resetSt();

    // M9 & N3
    assert.deepEqual(STUDIO.resolveRoute({ hub: 'apps', sub: 'optin' }), { hub: 'apps', sub: 'apps', app: '__optin' });
    assert.deepEqual(STUDIO.resolveRoute(STUDIO.parseJump('apps:optin')), { hub: 'apps', sub: 'apps', app: '__optin' });
    assert.equal(STUDIO.parseJump('plot:immersion:burner').immSub, 'burners');
    assert.equal(STUDIO.parseJump('immersion:clue').immSub, 'clues');
    const ncOpt = STUDIO.resolveRoute({ hub: 'apps', sub: 'optin' }, { hasChat: false });
    assert.equal(ncOpt.hub, 'settings');
    assert.equal(ncOpt.sub, 'api');
    assert.equal(ncOpt.dkey, 'api-optin-apps');
    assert.ok(STUDIO.searchStudio('Opt-in built-in apps', IDX.api, { hasChat: false }).some(h => h.sub === 'api'));

    // [data-ui="seriescarry"] unit checks: no-chat opens import, chat import updates expectedEpoch -> onSync/onRedraw, mid-modal chat switch & catch chatId guard
    const scWrap = makeNode('div');
    scWrap.innerHTML = '<button type="button" data-ui="seriescarry">Carry</button>';
    let syncs = 0, redraws = 0;
    const scIns = { ok: true, schema: SC.SERIES_SCHEMA, hasExistingData: false, meta: {}, sections: { cast: true }, counts: { cast: 1 }, mediaItems: [] };
    const scApi = wrapApi({
        inspectSeriesSnapshot: () => scIns,
        importSeriesSnapshot: async () => { IDX.state.chatEpoch++; return { ok: true, mode: 'merge', applied: { cast: 1 }, chatEpoch: IDX.state.chatEpoch }; },
    });
    SETUI.bindSettingsEvents(scWrap, scApi, { onSync: () => { syncs++; }, onRedraw: () => { redraws++; } });
    let seenModal = null;
    let mGate = deferred();
    stCtx.callGenericPopup = async (el, type) => {
        if (type === stCtx.POPUP_TYPE.CONFIRM) return true;
        seenModal = el;
        return mGate.promise;
    };
    const ncP = scWrap.querySelector('[data-ui="seriescarry"]').click();
    await flush();
    assert.ok(seenModal.querySelector('[data-sr-json]'), 'no-chat seriescarry opens import tab');
    mGate.resolve(true);
    await ncP;
    assert.equal(syncs, 0);

    const m = makeChat('chat-sc1');
    mGate = deferred();
    const chP = scWrap.querySelector('[data-ui="seriescarry"]').click();
    await flush();
    await seenModal.querySelector('[data-sr-tab="import"]').click();
    seenModal.querySelector('[data-sr-json]').value = '{}';
    await seenModal.querySelector('[data-sr-act="inspect"]').click();
    await seenModal.querySelector('[data-sr-act="import"]').click();
    mGate.resolve(true);
    await chP;
    assert.equal(syncs, 1, 'onSync fired after expectedEpoch tracked import bump');
    assert.equal(redraws, 1, 'onRedraw fired after expectedEpoch tracked import bump');

    // Mid-modal chat switch after import suppresses onSync/onRedraw
    mGate = deferred();
    const swP = scWrap.querySelector('[data-ui="seriescarry"]').click();
    await flush();
    await seenModal.querySelector('[data-sr-tab="import"]').click();
    seenModal.querySelector('[data-sr-json]').value = '{}';
    await seenModal.querySelector('[data-sr-act="inspect"]').click();
    await seenModal.querySelector('[data-sr-act="import"]').click();
    IDX.state.memory.mem = MEM.emptyMemory('chat-sc2');
    IDX.state.chatEpoch++;
    mGate.resolve(true);
    await swP;
    assert.equal(syncs, 1);
    assert.equal(redraws, 1);

    // catch guard omits toast when chatId mutated on same mem object
    const tBefore = toasts.length;
    const curMem = IDX.state.memory.mem;
    stCtx.callGenericPopup = async () => { curMem.chatId = 'chat-sc3'; throw new Error('boom_after_switch'); };
    await scWrap.querySelector('[data-ui="seriescarry"]').click();
    assert.equal(toasts.slice(tBefore).filter(t => String(t.msg).includes('boom_after_switch')).length, 0);

    // Studio integration: no-chat optin mount, library JSON draft preservation (seriescarry + checkChat),
    // search click-through, chat-mode apps:images, __optin & cbpreview checkChat, Phone & Look, immersion dirty-leave/destroy
    const fillCalls = [];
    const stApi = wrapApi({
        inspectSeriesSnapshot: () => scIns,
        importSeriesSnapshot: async () => { IDX.state.chatEpoch++; return { ok: true, mode: 'merge', applied: { cast: 1 }, chatEpoch: IDX.state.chatEpoch }; },
        fillExtraApp: async (appId, opts) => { fillCalls.push({ appId, opts }); return { ok: true, added: 1 }; },
    });
    IDX.state.memory.mem = null;
    IDX.state.chatEpoch++;
    await UI.initSettingsUi(stApi);

    const openStudio = async (opts, fn, focusId = null) => {
        let root = null, pOpts = null;
        const gate = deferred();
        const popups = [];
        let confirmVal = true;
        const setConfirm = v => { confirmVal = v; };
        stCtx.callGenericPopup = async (el, type, _d, o) => {
            if (type === stCtx.POPUP_TYPE.CONFIRM) return confirmVal;
            if (!root) { root = el; pOpts = o; return gate.promise; }
            const g = deferred();
            popups.push({ el, o, g });
            return g.promise;
        };
        const p = UI.openManager(focusId, opts);
        await flush();
        try { await fn(root, { popups, setConfirm, pOpts }); }
        finally {
            confirmVal = true;
            if (pOpts && typeof pOpts.onClosing === 'function') await pOpts.onClosing();
            gate.resolve(true);
            await p;
        }
    };

    // L7: no-chat tab: 'optin' lands on settings:api with mounted [data-optin-apps-panel]
    await openStudio({ tab: 'optin' }, root => {
        assert.equal(root.querySelector('[data-sub-pane]').dataset.subPane, 'api');
        assert.ok(root.querySelector('[data-optin-apps-panel]'));
    });

    // M10: library JSON draft preserved across checkChat (no-chat -> chat) AND seriescarry onRedraw
    await openStudio({ hub: 'settings', sub: 'library' }, async (root, { popups }) => {
        const ta = root.querySelector('[data-libjson]');
        ta.value = '{"unsaved":true}';
        await ta.dispatch('input');
        makeChat('chat-lib1');
        IDX.state.chatEpoch++;
        UI.syncSettingsUi();
        assert.equal(root.querySelector('[data-libjson]').value, '{"unsaved":true}', 'checkChat preserves library JSON draft');
        assert.equal(root.querySelector('[data-lib-dirty]').hidden, false);

        // Also open a sibling Studio on plot:events (uses makeAlive) and verify seriescarry remounts it after epoch bump
        const sibP = UI.openManager(null, { hub: 'plot', sub: 'events' });
        await flush();
        const sib = popups.pop();
        const sibHostBefore = sib.el.querySelector('[data-plot-host]');
        assert.ok(sibHostBefore);

        const cp = root.querySelector('[data-ui="seriescarry"][data-series-tab="import"]').click();
        await flush();
        const modal = popups.pop();
        modal.el.querySelector('[data-sr-json]').value = '{}';
        await modal.el.querySelector('[data-sr-act="inspect"]').click();
        await modal.el.querySelector('[data-sr-act="import"]').click();
        modal.g.resolve(true);
        await cp;
        assert.equal(root.querySelector('[data-libjson]').value, '{"unsaved":true}', 'seriescarry onRedraw preserves library JSON draft');
        const sibHostAfter = sib.el.querySelector('[data-plot-host]');
        assert.ok(sibHostAfter && sibHostAfter !== sibHostBefore, 'sibling Studio remounted after seriescarry epoch bump');
        if (sib.o && typeof sib.o.onClosing === 'function') await sib.o.onClosing();
        sib.g.resolve(true);
        await sibP;
    });

    // Search click-through to immSub and __optin, plus __optin checkChat redraw & apps:images (11 controls + cbpreview clear)
    const m2 = makeChat('chat-st2');
    m2.events = [EV.newEvent({ id: 'ev_rev', name: 'RevEv', alert: { enabled: true, title: 'TopSecretEvAlert', hideFromMe: true } })];
    await openStudio({ hub: 'overview', sub: 'inbox' }, async (root, { setConfirm }) => {
        const srch = root.querySelector('[data-st-search]');
        srch.value = 'Clues & evidence tray';
        await srch.dispatch('input');
        await root.querySelector('[data-st-hit="0"]').click();
        await flush();
        assert.ok(root.querySelector('[data-imm-pane="clues"]'), 'search click-through opened immSub=clues');

        // Immersion dirty-leave & destroy
        const immHost = root.querySelector('[data-plot-host]');
        const clTitle = root.querySelector('[data-cl-f="title"]');
        clTitle.value = 'Unsaved clue';
        await clTitle.dispatch('input');
        setConfirm(false);
        const srch2 = root.querySelector('[data-st-search]');
        srch2.value = 'Opt-in built-in apps';
        await srch2.dispatch('input');
        await root.querySelector('[data-st-hit="0"]').click();
        await flush();
        assert.ok(root.querySelector('[data-imm-pane="clues"]'), 'dirty-leave cancel stayed on immersion');
        setConfirm(true);
        const srch3 = root.querySelector('[data-st-search]');
        srch3.value = 'Opt-in built-in apps';
        await srch3.dispatch('input');
        await root.querySelector('[data-st-hit="0"]').click();
        await flush();
        assert.ok(root.querySelector('[data-optin-apps-panel]'), 'search click-through opened __optin');
        assert.equal(immHost._totalListeners(), 0, 'immersion host destroyed on leave');

        // M10: chat switch redraws __optin so panel remains live
        const prevOiHost = root.querySelector('[data-optin-apps-host]');
        IDX.state.chatEpoch++;
        UI.syncSettingsUi();
        const nextOiHost = root.querySelector('[data-optin-apps-host]');
        assert.ok(nextOiHost && nextOiHost !== prevOiHost, 'checkChat remounted __optin');

        // Chat-mode apps:images has all 11 photos.callbacks.* controls; chat switch clears cbpreview & refreshes sender
        await root.querySelector('[data-sub="images"]').click();
        await flush();
        assert.equal(root.querySelectorAll('[data-s^="photos.callbacks."]').length, 11);
        await root.querySelector('[data-ui="cbpreview"]').click();
        assert.equal(root.querySelector('[data-cb-preview-out]').hidden, false);
        const m3 = makeChat('chat-st3');
        m3.cast.zoe = { id: 'zoe', name: 'Zoe', hasPhone: true, kind: 'character' };
        m3.events = [EV.newEvent({ id: 'ev_rev', name: 'RevEv', alert: { enabled: true, title: 'TopSecretEvAlert', hideFromMe: true } })];
        IDX.state.chatEpoch++;
        UI.syncSettingsUi();
        assert.equal(root.querySelector('[data-cb-preview-out]').hidden, true, 'checkChat cleared cbpreview');
        assert.ok(root.querySelector('[data-cb-sender]').textContent.includes('Zoe'), 'checkChat refreshed cb-sender');
    });

    // Revealed ev.alert is cleared & re-masked on chat switch
    await openStudio({ hub: 'plot', sub: 'events', event: 'ev_rev' }, async root => {
        assert.ok(root.querySelector('[data-ealert-locked="1"]'));
        await root.querySelector('[data-ev="alertreveal"]').click();
        assert.equal(root.querySelector('[data-ealert="title"]')?.value, 'TopSecretEvAlert');
        IDX.state.chatEpoch++;
        UI.syncSettingsUi();
        assert.ok(root.querySelector('[data-ealert-locked="1"]'), 'chat switch re-locked revealed ev.alert');
        assert.ok(!root.querySelector('[data-plot-host]').innerHTML.includes('TopSecretEvAlert'));
    });

    // ui.js Phone & Look: data-oi-fill, data-oi-inherit, data-la-app, and omitted data-char-* on hidden owner no-op
    await openStudio({ hub: 'cast', sub: 'cast', charTab: 'phone' }, async root => {
        const mSel = root.querySelector('[data-char-optin="alice"] [data-oi-val="music"]');
        mSel.value = 'on';
        await mSel.dispatch('change');
        assert.equal(IDX.api.resolveOptInApps('alice').music, true);
        await root.querySelector('[data-char-optin="alice"] [data-oi-fill="music"]').click();
        assert.equal(fillCalls.length, 1);
        await root.querySelector('[data-char-optin="alice"] [data-oi-inherit="music"]').click();
        assert.equal(IDX.api.resolveOptInApps('alice').music, false);
        const la = root.querySelector('[data-char-locked-apps="alice"] [data-la-app="notes"]');
        la.checked = true;
        await la.dispatch('change');
        assert.ok(IDX.api.getDeviceState('alice').lockedApps.includes('notes'));

        // Omitted data-char-* inside .phx-oi-char is a clean no-op
        const orphan = makeNode('div', { class: 'phx-oi-char' });
        orphan.innerHTML = '<button type="button" data-oi-fill="wallet">Fill</button><select data-oi-val="wallet"><option value="on" selected>On</option></select>';
        root.appendChild(orphan);
        await orphan.querySelector('[data-oi-fill="wallet"]').click();
        await orphan.querySelector('[data-oi-val="wallet"]').dispatch('change');
        assert.equal(fillCalls.length, 1);
        assert.equal(IDX.api.resolveOptInApps('alice').wallet, false);
    }, 'alice');
});

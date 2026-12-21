import test from 'node:test';
import assert from 'node:assert/strict';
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
const PM = await import('../src/phone-mechanics.js');
const PC = await import('../src/photo-callbacks.js');
const SC = await import('../src/series-carry.js');
const UIIMM = await import('../src/ui-immersion.js');
const UISR = await import('../src/ui-series.js');
const IDX = await import('../index.js');

const origCreateElement = docObj.createElement;
const origGetById = docObj.getElementById;

test.afterEach(() => {
    docObj.createElement = origCreateElement;
    docObj.getElementById = origGetById;
    docObj.activeElement = null;
    const missingEsc = toasts.filter(t => !(t.opts && t.opts.escapeHtml === true));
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
        remove() {
            if (!el.parentNode) return;
            const i = el.parentNode.children.indexOf(el);
            if (i >= 0) el.parentNode.children.splice(i, 1);
            el.parentNode = null;
        },
        contains(n) { let c = n; while (c) { if (c === el) return true; c = c.parentNode; } return false; },
        focus() { el.focused = true; if (ownerDoc) ownerDoc.activeElement = el; },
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
            if (String(sel).trim() === ':scope > summary') return el.children.filter(ch => ch.tagName === 'SUMMARY');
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
            if (end >= 0) {
                // Mirror browser HTML parser: normalize CRLF to LF and strip a single leading LF.
                const raw = decodeEnt(html.slice(re.lastIndex, end)).replace(/\r\n?/g, '\n').replace(/^\n/, '');
                node.textContent = raw;
                re.lastIndex = end + 11;
            }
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
            assert.ok(!/^on[a-z]+$/i.test(a), `${name}: inline handler "${a}"`);
            assert.notEqual(a, 'data-reset', `${name}: forbidden data-reset`);
        }
    }
    assert.equal(node.querySelectorAll('label button').length, 0, `${name}: <button> inside <label>`);
    assert.equal(node.querySelectorAll('label [data-tip-wrap]').length, 0, `${name}: tip() inside <label>`);
    assert.equal(node.querySelectorAll('label [data-sreset]').length, 0, `${name}: resetBtn() inside <label>`);
    assert.equal(node.querySelectorAll('script').length, 0, `${name}: unexpected <script>`);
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
}

function assertCleanHtml(html, name) {
    const node = makeNode('div');
    node.innerHTML = html;
    assertCleanTree(node, name);
    return node;
}

const wrapApi = (overrides = {}) => Object.assign(Object.create(IDX.api), overrides);
const findByText = (root, sel, needle) => root.querySelectorAll(sel).find(el => el.textContent.includes(needle)) || null;
const optValByLabel = (selEl, needle) => {
    const o = selEl.querySelectorAll('option').find(x => x.textContent.includes(needle));
    assert.ok(o, `option containing "${needle}" not found in "${selEl.textContent}"`);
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
    stCtx.extensionSettings = { connectionManager: { profiles: [{ id: 'prof-1', name: 'Fast' }] } };
    stCtx.chatMetadata = {};
    stCtx.chat = [{ name: 'Alice', mes: 'Meet me at Pier 4.' }];
    stCtx.characters = [{ name: 'Story', avatar: 'story.png', description: 'Rainy harbor town.' }];
    stCtx.characterId = 0;
    stCtx.groupId = '';
    stCtx.name1 = 'Alice';
    stCtx.name2 = 'Story';
    stCtx._chatId = 'chat-p6c2b1';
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
    IDX.state.memory.file = 'phonesim-chat-p6c2b1.json';
    IDX.state.memory.loadError = null;
    IDX.state.memory.save = () => {};
    IDX.state.memory.mem = null;
    IDX.state.pop = { pov: 'bob', screen: '', bypassLock: false };
    IDX.state.snoop = null;
    IDX.state.activeBurners = Object.create(null);
    IDX.state.cardTheme = null;
    IDX.state.cardThemeMeta = null;
    IDX.state.media.loadError = null;
    IDX.state.media.chatId = 'chat-p6c2b1';
    IDX.state.media.items = [];
    IDX.state.media.byKey = new Map();
    if (IDX.state.media.byId instanceof Map) IDX.state.media.byId.clear();
    IDX.api.propose.clearUndo();
    const s = IDX.S();
    s.ai.enabled = true;
    s.ai.pauseBackground = false;
    s.photos.autoScan = false;
    s.photos.callbacks = Object.assign({}, PC.DEFAULT_PHOTO_CALLBACKS);
    s.weather = Object.assign({}, IDX.api.DEFAULTS.weather, { enabled: true, askStart: false, autoWeatherAlerts: false });
    s.phoneTheme = null;
    s.phoneLook = Object.assign({}, PT.DEFAULT_PHONE_LOOK);
    s.cardOptInApps = {};
    return s;
}

function makeChat(chatId = 'chat-p6c2b1') {
    const m = MEM.emptyMemory(chatId);
    m.clock = { day: 3, date: '2026-10-14', time: '09:41' };
    m.turn = 8;
    m.cast.alice = {
        id: 'alice', name: 'Alice', handle: 'ali', hasPhone: true, kind: 'character',
        area: 'North Docks', rel: { bob: 'friend' },
        secret: { names: ['Aurelia Vance'], knownBy: ['bob'], revealed: false },
    };
    m.cast.bob = {
        id: 'bob', name: 'Bob', handle: 'bobby', hasPhone: true, kind: 'character',
        area: 'High Ridge', rel: { alice: 'friend' },
    };
    m.cast.ghost = {
        id: 'ghost', name: 'Nightcaller', handle: 'unk9', hasPhone: false, kind: 'mystery',
        mystery: {
            hideFromMe: true, revealed: false, linkedTo: 'bob',
            truth: 'obsidian_harbor_syndicate_boss',
        },
    };
    m.cast.shadow_9 = {
        id: 'shadow_9', name: 'Veiled Agent', handle: 'veil9', hasPhone: true, kind: 'mystery',
        mystery: {
            hideFromMe: true, revealed: false,
            truth: 'crimson_lantern_cipher_key',
        },
    };
    m.quests = [
        {
            id: 'arc_ferry', title: 'Missing Ferry Log', name: 'Missing Ferry Log',
            status: 'active', premise: 'TOP_SECRET_ARC_PREMISE_NEVER_SHOW', clues: [],
        },
        {
            id: 'arc_hidden', title: 'Secret Vault Arc', name: 'Secret Vault Arc',
            lockLabel: 'HIDDEN_VAULT_LOCK_LABEL', status: 'active', hideFromMe: true,
            premise: 'HIDDEN_VAULT_PREMISE_NEVER_SHOW', clues: [],
        },
        {
            id: 'arc_locked_active', title: 'LOCKED_ACTIVE_REAL_NAME', name: 'LOCKED_ACTIVE_REAL_NAME',
            status: 'active', locked: true, premise: 'LOCKED_ACTIVE_PREMISE', clues: [],
        },
        {
            id: 'arc_locked_done', title: 'LOCKED_DONE_REAL_NAME', name: 'LOCKED_DONE_REAL_NAME',
            status: 'resolved', locked: true, premise: 'LOCKED_DONE_PREMISE', clues: [],
        },
    ];
    IDX.state.memory.mem = m;
    IDX.state.media.chatId = chatId;
    IDX.runWeather(true, { silent: true });
    IDX.rebuildEngine();
    return m;
}

/* ------------------------------------------------------------------ T2: Opt-in apps & Phone & Look */

test('P6C.2B1 (T2): opt-in shared fill, real station persistence, isBusy, abort redraw, cardThemeInfo & Phone & Look masking', async () => {
    resetSt();
    const m = makeChat();
    assert.equal(UIIMM.renderOptInAppsPanel(null, IDX.api).isBusy(), false);

    IDX.api.setOptInApp('music', true, { scope: 'chat' });
    IDX.api.setOptInApp('maps', true, { scope: 'chat' });
    IDX.api.setOptInApp('wallet', true, { scope: 'chat' });

    // Real fillExtraApp: Fill shared persists m.extraShared.stations; personal Fill does not.
    const realHost = makeNode('div');
    const realCtrl = UIIMM.renderOptInAppsPanel(realHost, IDX.api, { idSuffix: '-r1' });
    assertCleanTree(realHost, 'optin:shared-real');
    assert.ok(realHost.querySelector('[data-oi-fill-shared="music"]'));
    assert.ok(realHost.querySelector('[data-oi-fill-shared="maps"]'));
    assert.equal(realHost.querySelector('[data-oi-fill-shared="wallet"]'), null);
    assert.equal(realHost.querySelector('[data-oi-fill-shared="voicememos"]'), null);
    assert.equal(realHost.querySelector('[data-oi-fill-shared="clock"]'), null);
    assert.equal(realHost.querySelector('[data-oi-fill="clock"]'), null);
    assert.ok(realHost.textContent.includes('Phone apps edit personal items only'));
    assert.ok(realHost.textContent.includes('does not write shared map images or map pins'));
    assert.ok(realHost.innerHTML.includes('refunded (not deleted)') && realHost.innerHTML.includes('leaves inventory untouched'));

    stCtx.generateRaw = async () => JSON.stringify({
        tracks: [{ title: 'Harbor Rain', artist: 'The Buoys', durationSec: 180 }],
        stations: [{ name: 'WHRB', freq: '99.1', desc: 'Night jazz' }],
    });
    await realHost.querySelector('[data-oi-fill-shared="music"]').click();
    assert.equal(m.extraShared.stations.length, 1, 'Fill shared persists shared radio station');
    assert.ok(realHost.querySelector('[data-oi-msg]').textContent.includes('shared Music'));

    stCtx.generateRaw = async () => JSON.stringify({
        tracks: [{ title: 'Solo Fog', artist: 'The Buoys', durationSec: 120 }],
        stations: [{ name: 'WNOPE', freq: '101.5', desc: 'Should stay dropped' }],
    });
    await realHost.querySelector('[data-oi-fill="music"]').click();
    assert.equal(m.extraShared.stations.length, 1, 'personal Fill does not add shared station');

    // Phone scope sets non-empty data-oi-owner="1"; card scope explains active chat phone fill
    await realHost.querySelector('[data-oi-tab="phone"]').click();
    assert.equal(realHost.querySelector('[data-oi-owner]').getAttribute('data-oi-owner'), '1');
    await realHost.querySelector('[data-oi-tab="card"]').click();
    assert.ok(realHost.textContent.includes('active chat’s phone'));
    realCtrl.destroy();

    // maps shared: true, wallet changed: true, isBusy() & same-chat res.aborted redraw
    const calls = [];
    const gate = deferred();
    let mode = 'maps';
    const mHost = makeNode('div');
    const mCtrl = UIIMM.renderOptInAppsPanel(mHost, wrapApi({
        fillExtraApp: (appId, opts) => {
            calls.push({ appId, opts });
            if (mode === 'maps') return Promise.resolve({ ok: true, added: 3 });
            if (mode === 'wallet') return Promise.resolve({ ok: true, added: 0, changed: true });
            return gate.promise;
        },
    }), { idSuffix: '-m1' });
    await mHost.querySelector('[data-oi-fill-shared="maps"]').click();
    assert.deepEqual(calls[0], { appId: 'maps', opts: { manual: true, shared: true } });

    mode = 'wallet';
    await mHost.querySelector('[data-oi-fill="wallet"]').click();
    assert.ok(mHost.querySelector('[data-oi-msg]').textContent.includes('Updated Wallet settings'));

    mode = 'abort';
    const p = mHost.querySelector('[data-oi-fill="wallet"]').click();
    await flush();
    assert.equal(mCtrl.isBusy(), true);
    assert.equal(mHost.querySelector('[data-oi-fill="wallet"]').disabled, true);
    assert.ok(mHost.querySelector('[data-oi-fill="wallet"]').textContent.includes('Filling'));
    gate.resolve({ ok: false, aborted: true, error: 'AI fill is unavailable while snooping.' });
    await p;
    assert.equal(mCtrl.isBusy(), false);
    assert.equal(mHost.querySelector('[data-oi-fill="wallet"]').disabled, false, 'same-chat abort unblocks Fill');
    assert.ok(mHost.querySelector('[data-oi-msg]').classList.contains('is-warn'));
    assert.ok(mHost.querySelector('[data-oi-msg]').textContent.includes('snooping'));
    mCtrl.destroy();

    // cardThemeInfo { available: false, key } falls through to ctx(), ignores invalid characterId, catches rawSettings throw
    const setCalls = [];
    const cApi = wrapApi({
        cardThemeInfo: () => ({ available: false, key: 'stale.png', label: 'Stale' }),
        rawSettings: () => { throw new Error('boom'); },
        setOptInApp: (id, val, opts) => { setCalls.push({ id, val, opts }); return { ok: true }; },
    });
    const cHost = makeNode('div');
    const cCtrl = UIIMM.renderOptInAppsPanel(cHost, cApi, { idSuffix: '-c1' });
    await cHost.querySelector('[data-oi-tab="card"]').click();
    const sel = cHost.querySelector('[data-oi-val="clock"]');
    assert.equal(sel.disabled, false);
    sel.value = 'on';
    await sel.dispatch('change');
    assert.equal(setCalls[0].opts.cardKey, 'story.png', 'falls through to active ctx character, not stale key');
    cCtrl.destroy();

    stCtx.characterId = '1.5';
    const ncHost = makeNode('div');
    const ncCtrl = UIIMM.renderOptInAppsPanel(ncHost, cApi, { idSuffix: '-c2' });
    await ncHost.querySelector('[data-oi-tab="card"]').click();
    assert.equal(ncHost.querySelector('[data-oi-val="clock"]').disabled, true, 'non-integer characterId rejected');
    ncCtrl.destroy();
    stCtx.characterId = 0;

    // phoneOptInSectionHtml & phoneLockedAppsSectionHtml masking (shadow_9, slugged shadow9, spoiler rawId)
    m.phoneOptInApps = { shadow9: { wallet: true, maps: true } };
    for (const id of ['shadow_9', 'shadow9', 'obsidian_harbor_syndicate_boss']) {
        const oiHtml = UIIMM.phoneOptInSectionHtml(id, IDX.api, { idSuffix: '-h1' });
        const oiNode = assertCleanHtml(oiHtml, `oi:${id}`);
        assert.equal(oiNode.querySelector('[data-char-optin]'), null);
        assert.equal(oiNode.querySelectorAll('[data-oi-val]').length, 0);
        assert.equal(oiNode.querySelectorAll('[data-oi-fill]').length, 0);
        assert.ok(!oiHtml.includes(id), `optin leaked ${id}`);
        assert.ok(!oiHtml.includes('/5 on'), 'optin leaked onCount');

        const laHtml = UIIMM.phoneLockedAppsSectionHtml(id, IDX.api, { idSuffix: '-h1' });
        const laNode = assertCleanHtml(laHtml, `la:${id}`);
        assert.equal(laNode.querySelector('[data-char-locked-apps]'), null);
        assert.equal(laNode.querySelectorAll('[data-la-app]').length, 0);
        assert.ok(!laHtml.includes(id), `locked-apps leaked ${id}`);
        assert.ok(laNode.querySelector('summary').textContent.includes('hidden'));
    }

    // Spoiler-ID locked app excluded from count; hideFromMe/bad APP_ID_RE dropped; emoji icon not split; fallback uses gallery
    const spAppId = 'x-obsidian_harbor_syndicate_boss';
    const laApi = wrapApi({
        appProfiles: () => [
            { id: 'notes', label: 'Notes', icon: '👨‍👩‍👧‍👦🎉🚀🌟🔥💎🎵🌈' },
            { id: spAppId, label: 'Secret', icon: '🔒' },
            { id: 'hidapp', label: 'Hidden', hideFromMe: true },
            { id: 'bad app!', label: 'Bad' },
        ],
        getDeviceState: () => ({ lockedApps: ['notes', spAppId], passcodeHint: '', passcode: '' }),
    });
    const laBob = assertCleanHtml(UIIMM.phoneLockedAppsSectionHtml('bob', laApi, { idSuffix: '-b1' }), 'la:bob');
    assert.ok(laBob.querySelector('summary').textContent.includes('1 locked'), 'spoiler-ID locked app excluded from count');
    assert.equal(laBob.querySelectorAll('[data-la-app]').length, 1);
    assert.ok(!laBob.innerHTML.includes(spAppId));
    assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(laBob.innerHTML), 'no lone surrogate');

    const fbNode = assertCleanHtml(UIIMM.phoneLockedAppsSectionHtml('bob', wrapApi({
        appProfiles: () => [],
        homeApps: () => [],
    }), { idSuffix: '-fb' }), 'la:fallback');
    assert.ok(fbNode.querySelector('[data-la-app="gallery"]'));
    assert.equal(fbNode.querySelector('[data-la-app="photos"]'), null);

    // Dual-mount data-dkey uniqueness via idSuffix + long rawId (>128-char dkey) in plain-object openMap
    const dual = makeNode('div');
    dual.innerHTML = UIIMM.phoneOptInSectionHtml('bob', IDX.api, { idSuffix: '-d1' })
        + UIIMM.phoneOptInSectionHtml('bob', IDX.api, { idSuffix: '-d2' })
        + UIIMM.phoneLockedAppsSectionHtml('bob', IDX.api, { idSuffix: '-d1' })
        + UIIMM.phoneLockedAppsSectionHtml('bob', IDX.api, { idSuffix: '-d2' });
    assertCleanTree(dual, 'char:dual-mount');
    assert.equal(dual.querySelectorAll('[data-oi-fill-shared]').length, 0, 'per-phone section keeps personal Fill only');

    const longId = 'a'.repeat(120);
    const longDkey = `char-locked-apps:${longId}-s1`;
    assert.ok(longDkey.length > 128);
    const longNode = assertCleanHtml(UIIMM.phoneLockedAppsSectionHtml(longId, IDX.api, {
        idSuffix: '-s1',
        openMap: { [longDkey]: true },
    }), 'la:long-dkey');
    assert.equal(longNode.querySelector('details').open, true);

    // handlePhoneOptInChange & handlePhoneOptInClick: hidden reject, throw catch, Inherit, Fill, destroyed, aborted
    const fakeSel = makeNode('select', { 'data-oi-val': 'wallet' });
    fakeSel.value = 'on';
    const fakeChk = makeNode('input', { type: 'checkbox', 'data-la-app': 'notes' });
    fakeChk.checked = true;
    const fakeInh = makeNode('button', { 'data-oi-inherit': 'wallet' });
    const fakeFill = makeNode('button', { 'data-oi-fill': 'wallet' });
    for (const hid of ['shadow_9', 'shadow9', 'obsidian_harbor_syndicate_boss']) {
        assert.equal(await UIIMM.handlePhoneOptInChange(fakeSel, hid, IDX.api), false);
        assert.equal(await UIIMM.handlePhoneOptInChange(fakeChk, hid, IDX.api), false);
        assert.equal(await UIIMM.handlePhoneOptInClick(fakeInh, hid, IDX.api), false);
        assert.equal(await UIIMM.handlePhoneOptInClick(fakeFill, hid, IDX.api), false);
    }

    const throwApi = wrapApi({
        setOptInApp: () => { throw new Error('optin boom ?api_key=secret12345'); },
        setAppLocked: () => { throw new Error('lock boom'); },
    });
    assert.equal(await UIIMM.handlePhoneOptInChange(fakeSel, 'bob', throwApi), true);
    assert.equal(await UIIMM.handlePhoneOptInChange(fakeChk, 'bob', throwApi), true);
    assert.equal(await UIIMM.handlePhoneOptInClick(fakeInh, 'bob', throwApi), true);
    assert.ok(toasts.some(t => t.level === 'error' && !String(t.msg).includes('secret12345')));

    IDX.api.setOptInApp('wallet', false, { scope: 'phone', ownerId: 'bob' });
    assert.equal(await UIIMM.handlePhoneOptInClick(fakeInh, 'bob', IDX.api), true);
    assert.equal(IDX.api.resolveOptInApps('bob').wallet, true);

    // Fill success
    const okFillBtn = makeNode('button', { 'data-oi-fill': 'wallet' });
    assert.equal(await UIIMM.handlePhoneOptInClick(okFillBtn, 'bob', wrapApi({
        fillExtraApp: async () => ({ ok: true, added: 1 }),
    })), true);
    assert.equal(okFillBtn.disabled, false);

    // Destroyed mid-await: must NOT flip fill.disabled back to false
    const dGate = deferred();
    let isLive = true;
    const dBtn = makeNode('button', { 'data-oi-fill': 'wallet' });
    const dp = UIIMM.handlePhoneOptInClick(dBtn, 'bob', wrapApi({
        fillExtraApp: () => dGate.promise,
    }), { alive: () => isLive });
    assert.equal(dBtn.disabled, true);
    isLive = false;
    dGate.resolve({ ok: true, added: 1 });
    assert.equal(await dp, false);
    assert.equal(dBtn.disabled, true, 'destroyed mount leaves button untouched');

    // Same-chat abort after app disabled mid-await: keeps button disabled and returns true to trigger redraw
    const aGate = deferred();
    const aBtn = makeNode('button', { 'data-oi-fill': 'wallet' });
    const ap = UIIMM.handlePhoneOptInClick(aBtn, 'bob', wrapApi({
        fillExtraApp: () => aGate.promise,
    }));
    IDX.api.setOptInApp('wallet', false, { scope: 'phone', ownerId: 'bob' });
    aGate.resolve({ ok: false, aborted: true, error: 'Wallet is not enabled for this phone.' });
    assert.equal(await ap, true);
    assert.equal(aBtn.disabled, true, 'disabled app stays disabled after same-chat abort');
});

/* ------------------------------------------------------------------ T3: Snooping */

test('P6C.2B1 (T3): Snooping trace_off, hidden viewer/speaker, arc premise, null returns, authorBypass, logTargetId & 60-cap', async () => {
    resetSt();
    const m = makeChat();
    m.deviceState = { bob: { passcode: 1234, passcodeHint: 'See TOP_SECRET_ARC_PREMISE_NEVER_SHOW', lockedApps: ['notes'] } };
    m.appState = {
        bob: { notes: { items: [{ id: 'n1', title: 'Note TOP_SECRET_ARC_PREMISE_NEVER_SHOW', locked: true }] } },
    };
    m.extraApps = {
        bob: {
            voicememos: {
                items: [
                    { id: 'vm_ok', title: 'Dock tape', speaker: 'alice', locked: true, pin: '1111' },
                    { id: 'vm_hid_id', title: 'HiddenIdTape', speaker: 'shadow9', locked: true, pin: '1111' },
                    { id: 'vm_hid_nm', title: 'HiddenNameTape', speaker: 'Veiled Agent', locked: true, pin: '1111' },
                    { id: 'vm_hid_hd', title: 'HiddenHandleTape', speaker: 'veil9', locked: true, pin: '1111' },
                    { id: 'vm_prem', title: 'Memo TOP_SECRET_ARC_PREMISE_NEVER_SHOW', speaker: 'bob', locked: true, pin: '1111' },
                    { id: 'constructor', title: 'BadKeyTape', speaker: 'alice', locked: true, pin: '1111' },
                ],
            },
        },
    };

    const logs = [
        { id: 'lg_old_caught', viewerId: 'alice', targetId: 'bob', kind: 'read', detail: 'Old caught', caught: true, caughtRisk: 'high' },
    ];
    for (let i = 0; i < 58; i++) {
        logs.push({ id: `lg_${i}`, viewerId: 'alice', targetId: 'bob', kind: 'view', detail: `Item ${i}`, caught: false, caughtRisk: 'none' });
    }
    logs.push(
        { id: 'lg_alice', viewerId: 'bob', targetId: 'alice', kind: 'trace_off', detail: 'Turned trace off', day: '', caught: false, caughtRisk: 'low' },
        { id: 'lg_hid_nm', viewerId: 'shadow9', targetId: 'bob', kind: 'obsidian_harbor_syndicate_boss', detail: 'Veiled Agent opened inbox', day: false, caught: false, caughtRisk: 'obsidian_harbor_syndicate_boss' },
        { id: 'lg_hid_hd', viewerId: 'shadow_9', targetId: 'bob', kind: 'read', detail: 'Session by @veil9', caught: false, caughtRisk: 'none' },
        { id: 'lg_prem', viewerId: 'alice', targetId: 'bob', kind: 'read', detail: 'Read TOP_SECRET_ARC_PREMISE_NEVER_SHOW', caught: false, caughtRisk: 'none' },
    );

    const host = makeNode('div');
    const ctrl = UIIMM.renderImmersionPanel(host, wrapApi({
        getDeviceState: undefined, // exercise raw m.deviceState numeric passcode fallback
        setDeviceState: () => null,
        setAppLocked: () => null,
        getSnoopLog: tid => tid ? logs.filter(r => r.targetId === tid) : logs,
    }), { idSuffix: '-sn1', immSub: 'snoop' });
    assertCleanTree(host, 'snoop:t3');

    // Numeric passcode detected; premise masked in hint & log; authorBypass tip covers notes & memos
    assert.ok(host.textContent.includes('Passcode: set'));
    assert.ok(host.innerHTML.includes('locked notes, locked voice memos'));
    assert.ok(!host.innerHTML.includes('TOP_SECRET_ARC_PREMISE_NEVER_SHOW'));
    assert.ok(!host.innerHTML.includes('obsidian_harbor_syndicate_boss'));
    assert.ok(!host.innerHTML.includes('Veiled Agent'));
    assert.ok(!host.innerHTML.includes('veil9'));
    assert.ok(!host.querySelector('[data-sn-log-list]').textContent.includes('Day 0'));
    assert.ok(host.querySelector('[data-sn-log-kind="trace_off"]'));
    assert.equal(host.querySelector('[data-sn-log-kind="trace_off"]').textContent.trim(), 'Trace off');
    assert.equal(host.querySelectorAll('[data-sn-log-row]').length, 60);
    const capNote = host.querySelector('[data-sn-log-cap]');
    assert.ok(capNote && capNote.textContent.includes('Showing latest 60 of 63') && capNote.textContent.includes('1 older caught entry'));

    // logTargetId filter
    const lf = host.querySelector('[data-sn-f="logTargetId"]');
    lf.value = optValByLabel(lf, 'Alice');
    await lf.dispatch('change');
    assert.equal(host.querySelectorAll('[data-sn-log-row]').length, 1);
    assert.equal(host.querySelector('[data-sn-log-cap]'), null);

    // REDACTED_TEXT in redacted passcodeHint shows error; setDeviceState null (save & clear) & setAppLocked null show error
    const hint = host.querySelector('[data-sn-f="passcodeHint"]');
    assert.equal(hint.dataset.snRedacted, '1');
    hint.value = UIIMM.REDACTED_TEXT;
    await hint.dispatch('change');
    assert.ok(host.querySelector('[data-sn-msg]').classList.contains('is-error'));
    assert.ok(host.querySelector('[data-sn-msg]').textContent.includes('Replace the hidden placeholder'));

    await host.querySelector('[data-sn-clr="passcodeHint"]').click();
    assert.ok(host.querySelector('[data-sn-msg]').textContent.includes('Could not clear passcode hint'));

    const hint2 = host.querySelector('[data-sn-f="passcodeHint"]');
    hint2.value = 'New hint';
    await hint2.dispatch('change');
    assert.ok(host.querySelector('[data-sn-msg]').textContent.includes('Could not save passcode hint'));

    const lockChk = host.querySelector('[data-sn-lock]');
    lockChk.checked = !lockChk.checked;
    await lockChk.dispatch('change');
    assert.ok(host.querySelector('[data-sn-msg]').textContent.includes('Could not update app lock'));

    // Switch lockOwner to Alice (no passcode) -> accurate copy
    const lo = host.querySelector('[data-sn-f="lockOwnerId"]');
    lo.value = optValByLabel(lo, 'Alice');
    await lo.dispatch('change');
    assert.ok(host.textContent.includes('locked apps still require author bypass'));

    // Start session without authorBypass -> hidden-speaker memos excluded, premise masked in note & memo titles
    await host.querySelector('[data-sn-act="start"]').click();
    const memoSel = host.querySelector('[data-sn-f="bypassMemo"]');
    assert.ok(memoSel.textContent.includes('Dock tape'));
    assert.ok(!memoSel.textContent.includes('HiddenIdTape'));
    assert.ok(!memoSel.textContent.includes('HiddenNameTape'));
    assert.ok(!memoSel.textContent.includes('HiddenHandleTape'));
    assert.ok(!memoSel.textContent.includes('BadKeyTape'));
    assert.ok(!host.innerHTML.includes('TOP_SECRET_ARC_PREMISE_NEVER_SHOW'));
    await host.querySelector('[data-sn-act="end"]').click();

    // Start session with authorBypass: true -> device, apps, notes, memos, hidden unlocked
    const ab = host.querySelector('[data-sn-f="authorBypass"]');
    ab.checked = true;
    await ab.dispatch('change');
    await host.querySelector('[data-sn-act="start"]').click();
    const sess = PM.publicSnoopState(m, IDX.state);
    assert.equal(sess.unlockedDevice, true);
    assert.equal(sess.unlockedHidden, true);
    assert.equal(sess.stillLockedApps.length, 0);
    assert.ok(sess.unlockedNotes.includes('n1'));
    assert.ok(sess.unlockedMemos.includes('vm_ok'));
    assert.ok(!sess.unlockedMemos.includes('vm_hid_nm'));
    await host.querySelector('[data-sn-act="end"]').click();
    ctrl.destroy();

    // start-open captures targetId (and ignores onChange while busy) + strict safeErrorText credential scrubbing
    const sGate = deferred();
    const opened = [];
    const eHost = makeNode('div');
    const eUi = { idSuffix: '-sn2', immSub: 'snoop' };
    let failMode = false;
    const eCtrl = UIIMM.renderImmersionPanel(eHost, wrapApi({
        openPopout: o => opened.push(o),
        startSnoopSession: () => failMode
            ? Promise.resolve({ ok: false, error: 'Failed https://example.com/api?api_key=topsecretkey999' })
            : sGate.promise,
    }), eUi);
    const sp = eHost.querySelector('[data-sn-act="start-open"]').click();
    await flush();
    // onChange is ignored while busy
    const ltBusy = eHost.querySelector('[data-sn-f="leaveTrace"]');
    ltBusy.checked = true;
    await ltBusy.dispatch('change');
    assert.equal(eUi.immState.snoop.leaveTrace, false, 'onChange ignored while busy');
    eUi.immState.snoop.targetId = 'alice'; // mutated mid-await
    sGate.resolve({ ok: true, snoop: { targetId: 'bob' } });
    await sp;
    assert.deepEqual(opened, [{ pov: 'bob' }]);

    eUi.immState.snoop.targetId = 'bob';
    eCtrl.refresh();
    failMode = true;
    toasts.length = 0;
    const startBtn = eHost.querySelector('[data-sn-act="start"]');
    assert.equal(startBtn.disabled, false);
    await startBtn.click();
    const errMsgEl = eHost.querySelector('[data-sn-msg]');
    assert.ok(errMsgEl.classList.contains('is-error'));
    assert.ok(errMsgEl.textContent.includes('[redacted]'), `expected scrubbed error, got: ${errMsgEl.textContent}`);
    assert.ok(!errMsgEl.textContent.includes('topsecretkey999'));
    assert.equal(toasts.length, 1);
    assert.ok(!String(toasts[0].msg).includes('topsecretkey999'));
    eCtrl.destroy();
});

/* ------------------------------------------------------------------ T4: Burners */

test('P6C.2B1 (T4): Burners channels:[], getSelectedBurnerId(..., m), mysteries picker, orphaned secretName, genericErrors & 60-cap', async () => {
    resetSt();
    const m = makeChat();
    m.cast.openmys = {
        id: 'openmys', name: 'Lantern Witness', handle: 'lantern', kind: 'mystery',
        mystery: { hideFromMe: false, revealed: false },
    };
    m.cast.notmys = {
        id: 'notmys', name: 'Regular Carl', handle: 'carl', kind: 'character', hasPhone: true,
        mystery: { hideFromMe: false, revealed: false },
    };
    m.burners = [
        { id: 'bn_empty', ownerId: 'alice', label: 'EmptyCh', handle: 'emptych', channels: [], active: true },
        { id: 'bn_badch', ownerId: 'alice', label: 'BadCh', handle: 'badch', channels: 'chats', active: true },
        { id: 'bn_nullch', ownerId: 'alice', label: 'NullCh', handle: 'nullch', channels: null, active: true },
        { id: 'bn_hmys', ownerId: 'bob', label: 'HidMys', handle: 'hidmys', channels: ['chats'], linkedMysteryId: 'ghost', active: true },
        { id: 'bn_orphan', ownerId: 'missing_owner', label: 'Orphan', handle: 'orph1', channels: ['chats'], secretName: 'OrphanSecretAlias', active: true },
    ];
    IDX.state.activeBurners.alice = 'bn_empty';
    IDX.state.activeBurners.bob = 'bn_hmys';

    const host = makeNode('div');
    const ctrl = UIIMM.renderImmersionPanel(host, IDX.api, { idSuffix: '-bn1', immSub: 'burners' });
    assertCleanTree(host, 'burners:t4');

    // Copy notes & listVisibleMysteries
    assert.ok(host.textContent.includes('12 per owner'));
    assert.ok(host.innerHTML.includes('leave blank if the owner defines none'));
    const mysText = host.querySelector('[data-bn-f="linkedMysteryId"]').textContent;
    assert.ok(mysText.includes('Lantern Witness'), 'unrevealed hideFromMe:false mystery included');
    assert.ok(!mysText.includes('Nightcaller'), 'hideFromMe:true mystery excluded');
    assert.ok(!mysText.includes('Regular Carl'), 'non-mystery with mystery:{} excluded');

    // Stale Selected badges cleared & Use line disabled for empty-channel / hidden-mystery burners
    const emptyRow = findByText(host, '[data-bn-row]', 'EmptyCh');
    assert.ok(!emptyRow.textContent.includes('Selected'));
    assert.equal(emptyRow.querySelector('[data-bn-use]').disabled, true);
    const hmysRow = findByText(host, '[data-bn-row]', 'HidMys');
    assert.ok(!hmysRow.textContent.includes('Selected'));
    assert.equal(hmysRow.querySelector('[data-bn-use]').disabled, true);
    const nullRow = findByText(host, '[data-bn-row]', 'NullCh');
    assert.equal(nullRow.querySelector('[data-bn-use]').disabled, false);

    // Snooping suppresses Selected and disables Use line
    IDX.state.activeBurners.alice = 'bn_nullch';
    IDX.state.pop.snooping = true;
    ctrl.refresh();
    const nullRowSnoop = findByText(host, '[data-bn-row]', 'NullCh');
    assert.ok(!nullRowSnoop.textContent.includes('Selected'));
    assert.equal(nullRowSnoop.querySelector('[data-bn-use]').disabled, true);
    IDX.state.pop.snooping = false;
    ctrl.refresh();
    assert.ok(findByText(host, '[data-bn-row]', 'NullCh').textContent.includes('Selected'));

    // Creating with channels: [] rejected
    host.querySelector('[data-bn-f="handle"]').value = 'freshline';
    for (const ch of host.querySelectorAll('[data-bn-ch]')) ch.checked = false;
    await host.querySelector('[data-bn-act="save"]').click();
    assert.ok(host.querySelector('[data-bn-msg]').textContent.includes('Select at least one valid channel.'));
    assert.equal(m.burners.length, 5);

    // REDACTED_TEXT sentinel rejected
    host.querySelector('[data-bn-f="label"]').value = UIIMM.REDACTED_TEXT;
    await host.querySelector('[data-bn-act="save"]').click();
    assert.ok(host.querySelector('[data-bn-msg]').textContent.includes('Replace the hidden placeholder'));

    // genericErrors: true makes visible and hidden collisions indistinguishable
    host.querySelector('[data-bn-f="label"]').value = 'Dup';
    host.querySelector('[data-bn-f="handle"]').value = 'nullch';
    host.querySelector('[data-bn-ch="chats"]').checked = true;
    await host.querySelector('[data-bn-act="save"]').click();
    const visErr = host.querySelector('[data-bn-msg]').textContent.trim();
    assert.equal(visErr, 'That burner identity is unavailable.');

    // Loading empty-channel & non-array-channel burners keeps 0 checked
    await findByText(host, '[data-bn-row]', 'EmptyCh').querySelector('[data-bn-sel]').click();
    assert.equal(host.querySelectorAll('[data-bn-ch]:checked').length, 0);
    await findByText(host, '[data-bn-row]', 'BadCh').querySelector('[data-bn-sel]').click();
    assert.equal(host.querySelectorAll('[data-bn-ch]:checked').length, 0);
    await findByText(host, '[data-bn-row]', 'NullCh').querySelector('[data-bn-sel]').click();
    assert.equal(host.querySelectorAll('[data-bn-ch]:checked').length, PM.BURNER_CHANNELS.length);

    // Orphaned owner secretName is masked and can be cleared via Clear
    await findByText(host, '[data-bn-row]', 'Orphan').querySelector('[data-bn-sel]').click();
    assert.ok(!host.innerHTML.includes('OrphanSecretAlias'));
    assert.equal(host.querySelector('[data-bn-f="secretName"]').dataset.bnRedacted, '1');
    await host.querySelector('[data-bn-clr="secretName"]').click();
    await host.querySelector('[data-bn-act="save"]').click();
    assert.equal(m.burners.find(b => b.id === 'bn_orphan').secretName, '');

    // 60-burner cap disables New & Create, keeps Save enabled for existing edit
    m.burners = Array.from({ length: 60 }, (_, i) => ({
        id: `bn_cap_${i}`, ownerId: 'alice', label: `Cap ${i}`, handle: `caph${i}`, channels: ['chats'], active: true,
    }));
    ctrl.refresh();
    assert.equal(host.querySelector('[data-bn-act="new"]').disabled, true);
    assert.equal(host.querySelector('[data-bn-act="save"]').disabled, true);
    await host.querySelector('[data-bn-sel]').click();
    assert.equal(host.querySelector('[data-bn-act="save"]').disabled, false);
    ctrl.destroy();

    // bnDel stays busy across async deleteBurner and preserves unsaved draft inputs via readActiveInputs()
    const delGate = deferred();
    let delCalls = 0;
    const dHost = makeNode('div');
    const dCtrl = UIIMM.renderImmersionPanel(dHost, wrapApi({
        deleteBurner: () => { delCalls++; return delGate.promise; },
    }), { idSuffix: '-bnd', immSub: 'burners' });
    dHost.querySelector('[data-bn-f="label"]').value = 'Unsaved Draft';
    stCtx.callGenericPopup = async () => true;
    const dp = dHost.querySelector('[data-bn-del]').click();
    await flush();
    assert.equal(delCalls, 1);
    assert.equal(dHost.querySelector('[data-bn-del]').disabled, true, 'stays busy while awaiting deleteBurner');
    await dHost.querySelector('[data-bn-del]').click();
    assert.equal(delCalls, 1);
    delGate.resolve(true);
    await dp;
    assert.equal(dHost.querySelector('[data-bn-f="label"]').value, 'Unsaved Draft');
    dCtrl.destroy();
});

/* ------------------------------------------------------------------ H1 + T5: Alerts */

test('P6C.2B1 (H1/T5): real syncWeatherAdvisoryAlerts, skipped/deactivated, dismissAlert, id-less/hidden oracle & busy guard', async () => {
    const s = resetSt();
    const m = makeChat();
    assert.equal(s.weather.autoWeatherAlerts, false);

    // Real severe weather advisory (hi >= 108 -> warning) while autoWeatherAlerts stays false
    m.weather.days['2026-10-14'] = Object.assign({}, m.weather.days['2026-10-14'], { cond: 'clear', hi: 112, lo: 80 });
    const host = makeNode('div');
    const ctrl = UIIMM.renderImmersionPanel(host, IDX.api, { idSuffix: '-al1', immSub: 'alerts' });
    await host.querySelector('[data-al-act="sync-wx"]').click();
    assert.ok(host.querySelector('[data-al-msg]').textContent.includes('Synced 1 new weather alert'));
    assert.equal(m.alerts.filter(a => a.source === 'weather' && a.active).length, 1);

    // End advisory -> deactivated reported
    m.weather.days['2026-10-14'] = Object.assign({}, m.weather.days['2026-10-14'], { cond: 'clear', hi: 70, lo: 55 });
    await host.querySelector('[data-al-act="sync-wx"]').click();
    assert.ok(host.querySelector('[data-al-msg]').textContent.includes('Deactivated 1 ended weather alert'));
    assert.equal(m.alerts.filter(a => a.source === 'weather' && a.active).length, 0);
    ctrl.destroy();

    // Mocked skipped ('disabled', 'invalid_area'), combined created+deactivated, dismissAlert alreadyDismissed/skipped,
    // id-less raw alert, sessionHiddenAlerts viewer oracle, badInput, heading, duplicate create guard, null api.S()
    let wxRes = { created: [], deactivated: [], skipped: 'disabled' };
    let disRes = { ok: true, dismissed: false, alreadyDismissed: true };
    const createGate = deferred();
    let createCalls = 0;
    let returnUnflaggedHidden = false;
    m.alerts = [
        { title: 'Idless Phantom', body: 'Must be skipped', active: true },
        { id: 'al_prem', title: 'Storm TOP_SECRET_ARC_PREMISE_NEVER_SHOW', body: 'Ok', source: 'obsidian_harbor_syndicate_boss', active: true },
    ];
    const mHost = makeNode('div');
    const mCtrl = UIIMM.renderImmersionPanel(mHost, wrapApi({
        S: () => null,
        syncWeatherAdvisoryAlerts: () => wxRes,
        dismissAlert: () => disRes,
        createAlert: payload => {
            createCalls++;
            if (returnUnflaggedHidden) {
                const row = { id: 'al_sess_hid', title: payload.title, active: true, hideFromMe: false, targets: ['alice'] };
                m.alerts.push(row);
                return row;
            }
            return createGate.promise;
        },
        activeAlertsFor: vid => vid === 'alice'
            ? m.alerts.filter(a => a.id && a.active)
            : [],
    }), { idSuffix: '-al2', immSub: 'alerts' });
    assertCleanTree(mHost, 'alerts:t5');

    // Id-less alert skipped; premise & spoofed source masked
    assert.equal(mHost.querySelectorAll('[data-al-row]').length, 1);
    assert.ok(!mHost.innerHTML.includes('Idless Phantom'));
    assert.ok(!mHost.innerHTML.includes('TOP_SECRET_ARC_PREMISE_NEVER_SHOW'));
    assert.ok(!mHost.innerHTML.includes('obsidian_harbor_syndicate_boss'));

    // Null api.S() does not throw on toggle or reset
    const autoChk = mHost.querySelector('[data-s="weather.autoWeatherAlerts"]');
    autoChk.checked = true;
    await autoChk.dispatch('change');
    await mHost.querySelector('[data-sreset="weather.autoWeatherAlerts"]').click();

    // Sync skipped & combined
    await mHost.querySelector('[data-al-act="sync-wx"]').click();
    assert.ok(mHost.querySelector('[data-al-msg]').classList.contains('is-warn'));
    assert.ok(mHost.querySelector('[data-al-msg]').textContent.includes('disabled'));

    wxRes = { created: [], deactivated: [], skipped: 'invalid_area' };
    await mHost.querySelector('[data-al-act="sync-wx"]').click();
    assert.ok(mHost.querySelector('[data-al-msg]').classList.contains('is-warn'));
    assert.ok(mHost.querySelector('[data-al-msg]').textContent.includes('invalid area'));

    wxRes = { created: [{ id: 'a' }], deactivated: ['b', 'c'] };
    await mHost.querySelector('[data-al-act="sync-wx"]').click();
    assert.ok(mHost.querySelector('[data-al-msg]').textContent.includes('Synced 1 new weather alert; deactivated 2 ended weather alerts.'));

    // expiresMin validity.badInput
    mHost.querySelector('[data-al-f="title"]').value = 'Test';
    mHost.querySelector('[data-al-f="expiresMin"]').validity.badInput = true;
    await mHost.querySelector('[data-al-act="create"]').click();
    assert.ok(mHost.querySelector('[data-al-msg]').textContent.includes('1–525600'));
    assert.equal(createCalls, 0);

    // Duplicate createAlert blocked while busy
    const cp = mHost.querySelector('[data-al-act="create"]').click();
    await flush();
    await mHost.querySelector('[data-al-act="create"]').click();
    assert.equal(createCalls, 1);
    createGate.resolve({ id: 'al_new', title: 'Test', active: true });
    await cp;

    // Heading changes when showing inactive
    assert.ok(mHost.textContent.includes('Active alerts ('));
    const inChk = mHost.querySelector('[data-al-filter="inactive"]');
    inChk.checked = true;
    await inChk.dispatch('change');
    assert.ok(!mHost.textContent.includes('Active alerts ('));
    assert.ok(mHost.textContent.includes('Alerts ('));

    // sessionHiddenAlerts dropped in viewerId mode; dismissAlert alreadyDismissed & skipped
    returnUnflaggedHidden = true;
    mHost.querySelector('[data-al-f="title"]').value = 'SessHidden';
    mHost.querySelector('[data-al-f="hideFromMe"]').checked = true;
    await mHost.querySelector('[data-al-act="create"]').click();
    const vSel = mHost.querySelector('[data-al-filter="viewer"]');
    vSel.value = optValByLabel(vSel, 'Alice');
    await vSel.dispatch('change');
    assert.equal(mHost.querySelectorAll('[data-al-row]').length, 1, 'unrevealed session-hidden alert excluded in viewer mode');
    await mHost.querySelector('[data-al-dismiss]').click();
    assert.ok(mHost.querySelector('[data-al-msg]').classList.contains('is-warn'));
    assert.ok(mHost.querySelector('[data-al-msg]').textContent.includes('already dismissed'));
    disRes = { ok: true, dismissed: false, skipped: true };
    await mHost.querySelector('[data-al-dismiss]').click();
    assert.ok(mHost.querySelector('[data-al-msg]').textContent.includes('skipped'));
    mCtrl.destroy();
});

/* ------------------------------------------------------------------ T5: Clues */

test('P6C.2B1 (T5): Clues safe arc labels, malformed stub, filter oracles, reveal/delete, empty POV owner, redacted title & thumbnail gating', async () => {
    resetSt();
    const m = makeChat('chat-p6c2b1');
    m.clues = [
        { id: 'bad_stub', hideFromMe: true }, // malformed stub -> must not render
        { id: 'cl_la', scope: 'pov', ownerId: 'alice', title: 'LockedArcClue', arcId: 'arc_locked_active', status: 'linked' },
        { id: 'cl_ld', scope: 'pov', ownerId: 'alice', title: 'DoneArcClue', arcId: 'arc_locked_done', status: 'linked' },
        { id: 'cl_lh', scope: 'pov', ownerId: 'alice', title: 'HiddenArcClue', arcId: 'arc_hidden', status: 'open' },
        { id: 'cl_hid', scope: 'pov', ownerId: 'bob', title: 'SecretBobClue TOP_SECRET_ARC_PREMISE_NEVER_SHOW', status: 'resolved', hideFromMe: true },
        { id: 'cl_img_lib', scope: 'pov', ownerId: 'alice', title: 'ImgLib', img: '  /user/images/PhoneSim_library/ok.png  ' },
        { id: 'cl_img_cur', scope: 'pov', ownerId: 'alice', title: 'ImgCur', img: '/user/images/PhoneSim_chat_chat-p6c2b1/ok.png' },
        { id: 'cl_img_oth', scope: 'author', title: 'ImgOther', img: '/user/images/PhoneSim_chat_other/no.png' },
        { id: 'cl_img_inb', scope: 'author', title: 'ImgInbox', img: '/user/images/PhoneSim_inbox/no.png' },
        { id: 'cl_img_hasset', scope: 'author', title: 'ImgHidAsset', img: '/user/images/PhoneSim_library/hid.png' },
        { id: 'cl_img_lasset', scope: 'author', title: 'ImgLockAsset', img: '/user/images/PhoneSim_library/locked.png' },
        { id: 'cl_img_pv', scope: 'pov', ownerId: 'alice', title: 'ImgPvBlocked', img: '/user/images/PhoneSim_library/pvno.png' },
    ];

    const api = wrapApi({
        resolveAsset: ref => {
            if (String(ref).includes('hid.png')) return { key: 'PhoneSim_library/hid.png', hideFromMe: true };
            if (String(ref).includes('locked.png')) return { key: 'PhoneSim_library/locked.png', revealState: 'locked' };
            return null;
        },
        pictureVisible: (ref, viewer) => {
            if (String(ref).includes('pvno.png')) return false;
            return IDX.api.pictureVisible(ref, viewer);
        },
    });

    const host = makeNode('div');
    const ctrl = UIIMM.renderImmersionPanel(host, api, { idSuffix: '-cl1', immSub: 'clues' });
    assertCleanTree(host, 'clues:t5');

    // Malformed stub dropped (11 valid clues)
    assert.equal(host.querySelectorAll('[data-cl-row]').length, 11);
    assert.equal(host.querySelector('[data-cl-f="snippet"]').getAttribute('maxlength'), '500');
    assert.equal(host.querySelector('[data-cl-f="img"]').getAttribute('maxlength'), '160');
    assert.equal(host.querySelector('[data-cl-editor]').dataset.clScope, 'pov');

    // Safe arc labels (no locked q.name, no hideFromMe lockLabel or Linked arc badge)
    assert.ok(!host.innerHTML.includes('LOCKED_ACTIVE_REAL_NAME'));
    assert.ok(!host.innerHTML.includes('LOCKED_DONE_REAL_NAME'));
    assert.ok(!host.innerHTML.includes('HIDDEN_VAULT_LOCK_LABEL'));
    assert.ok(findByText(host, '[data-cl-row]', 'LockedArcClue').textContent.includes('Active arc'));
    assert.ok(findByText(host, '[data-cl-row]', 'DoneArcClue').textContent.includes('Resolved arc'));
    const lhRow = findByText(host, '[data-cl-row]', 'HiddenArcClue');
    assert.ok(!lhRow.textContent.includes('Linked arc'));
    assert.equal(lhRow.querySelector('[data-cl-unlink]'), null);

    // Search must not match hidden arc lockLabel or locked arc name
    const q = host.querySelector('[data-cl-filter="q"]');
    q.value = 'HIDDEN_VAULT_LOCK_LABEL';
    await q.dispatch('input');
    assert.equal(host.querySelectorAll('[data-cl-row]').length, 0);
    const q2 = host.querySelector('[data-cl-filter="q"]');
    q2.value = '';
    await q2.dispatch('input');

    // Thumbnail gating: only ok.png (library & current chat) rendered, trimmed
    const srcs = host.querySelectorAll('img.phx-imm-thumb').map(i => i.getAttribute('src')).sort();
    assert.deepEqual(srcs, [
        '/user/images/PhoneSim_chat_chat-p6c2b1/ok.png',
        '/user/images/PhoneSim_library/ok.png',
    ]);

    // ownerId & status filter-oracle checks hide locked cl_hid
    const fOw = host.querySelector('[data-cl-filter="ownerId"]');
    fOw.value = optValByLabel(fOw, 'Bob');
    await fOw.dispatch('change');
    assert.equal(host.querySelectorAll('[data-cl-row]').length, 0);
    const fOw2 = host.querySelector('[data-cl-filter="ownerId"]');
    fOw2.value = '';
    await fOw2.dispatch('change');

    const fSt = host.querySelector('[data-cl-filter="status"]');
    fSt.value = 'resolved';
    await fSt.dispatch('change');
    assert.equal(host.querySelectorAll('[data-cl-row]').length, 0);
    const fSt2 = host.querySelector('[data-cl-filter="status"]');
    fSt2.value = 'all';
    await fSt2.dispatch('change');

    // scope: 'pov' with empty owner rejected & keeps (none) selected; scope: 'author' updates data-cl-scope
    host.querySelector('[data-cl-f="title"]').value = 'NoOwner';
    const owSel = host.querySelector('[data-cl-f="ownerId"]');
    owSel.value = '';
    await owSel.dispatch('change');
    await host.querySelector('[data-cl-act="save"]').click();
    assert.ok(host.querySelector('[data-cl-msg]').textContent.includes('Pick an owner for a POV clue'));
    assert.equal(host.querySelector('[data-cl-f="ownerId"]').value, '');
    const scSel = host.querySelector('[data-cl-f="scope"]');
    scSel.value = 'author';
    await scSel.dispatch('change');
    assert.equal(host.querySelector('[data-cl-editor]').dataset.clScope, 'author');

    // Editing HiddenArcClue preserves hidden arcId via HIDDEN_KEEP
    await findByText(host, '[data-cl-row]', 'HiddenArcClue').querySelector('[data-cl-sel]').click();
    host.querySelector('[data-cl-f="note"]').value = 'Kept link';
    await host.querySelector('[data-cl-act="save"]').click();
    assert.equal(m.clues.find(c => c.id === 'cl_lh').arcId, 'arc_hidden');

    // Reveal/Hide on locked clue + premise masking + REDACTED_TEXT excluded from search + clearing redacted title
    const lockedRow = host.querySelector('[data-cl-locked="1"]');
    await lockedRow.querySelector('[data-cl-sel]').click();
    stCtx.callGenericPopup = async () => false;
    await host.querySelector('[data-cl-locked-editor] [data-cl-reveal]').click();
    assert.ok(host.querySelector('[data-cl-locked-editor="1"]'));

    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-cl-locked-editor] [data-cl-reveal]').click();
    assert.ok(!host.innerHTML.includes('TOP_SECRET_ARC_PREMISE_NEVER_SHOW'));
    assert.equal(host.querySelector('[data-cl-f="title"]').dataset.clRedacted, '1');

    // Search for REDACTED_TEXT fragment does not match redacted title
    const qRed = host.querySelector('[data-cl-filter="q"]');
    qRed.value = 'spoiler-safe mystery';
    await qRed.dispatch('input');
    assert.equal(host.querySelectorAll('[data-cl-row]').length, 0);
    const qRed2 = host.querySelector('[data-cl-filter="q"]');
    qRed2.value = '';
    await qRed2.dispatch('input');

    // Clearing redacted title without replacement is rejected; with replacement succeeds
    await host.querySelector('[data-cl-clr="title"]').click();
    await host.querySelector('[data-cl-act="save"]').click();
    assert.ok(host.querySelector('[data-cl-msg]').textContent.includes('replacement title'));
    host.querySelector('[data-cl-f="title"]').value = 'Clean Replacement';
    await host.querySelector('[data-cl-act="save"]').click();
    assert.equal(m.clues.find(c => c.id === 'cl_hid').title, 'Clean Replacement');
    assert.ok(host.querySelector('[data-cl-locked="1"]'));

    // Reveal then Hide again, then delete locked clue without leaking title
    await host.querySelector('[data-cl-locked="1"] [data-cl-reveal]').click();
    assert.ok(host.querySelector('[data-cl-list]').textContent.includes('Clean Replacement'));
    await findByText(host, '[data-cl-row]', 'Clean Replacement').querySelector('[data-cl-reveal]').click();
    assert.ok(host.querySelector('[data-cl-locked="1"]'));
    let delPrompt = '';
    stCtx.callGenericPopup = async html => { delPrompt = String(html); return true; };
    await host.querySelector('[data-cl-locked="1"] [data-cl-del]').click();
    assert.ok(delPrompt.includes('hidden clue') && !delPrompt.includes('Clean Replacement'));
    assert.equal(m.clues.some(c => c.id === 'cl_hid'), false);
    ctrl.destroy();
});

/* ------------------------------------------------------------------ T6: Series Carry-Forward */

test('P6C.2B1 (T6): Series UTF-8 8MB, CRLF/file-badge/races, compact export, media Select all, options, epoch & cleanup', async () => {
    resetSt();
    // No-chat renderSeriesPanel
    const ncHost = makeNode('div');
    const ncCtrl = UISR.renderSeriesPanel(ncHost, IDX.api, { idSuffix: '-srnc' });
    assert.equal(ncHost.querySelector('[data-series-panel]').dataset.srActive, 'import');
    await ncHost.querySelector('[data-sr-tab="export"]').click();
    assert.equal(ncHost.querySelector('[data-sr-act="download"]').disabled, true);
    assert.equal(ncHost.querySelector('[data-sr-act="copy"]').disabled, true);
    ncCtrl.destroy();

    const m = makeChat();
    const origCreateUrl = URL.createObjectURL;
    const origRevokeUrl = URL.revokeObjectURL;
    const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const createdUrls = [];
    const revokedUrls = [];
    let clipImpl = async () => {};
    URL.createObjectURL = () => { const u = `blob:p6c-${createdUrls.length + 1}`; createdUrls.push(u); return u; };
    URL.revokeObjectURL = u => revokedUrls.push(u);
    Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: { writeText: txt => clipImpl(txt) } },
    });

    try {
        // Export: SECTION_META copy, >500 truncation, exp-media-all resets mediaTouched, isDirty,
        // pretty->compact fallback, compact >8MB rejection, non-plain snap, link.click throw, clipboard failure, expBusy
        const manyMedia = Array.from({ length: 502 }, (_, i) => ({
            key: `lib/img_${i}.png`, desc: `Img ${i}`,
            kind: i === 0 ? 'obsidian_harbor_syndicate_boss' : 'photo',
            share: i === 0 ? 'TOP_SECRET_ARC_PREMISE_NEVER_SHOW' : 'public',
        }));
        const expCalls = [];
        let snapOverride = null;
        let exportedCount = 0;
        const eHost = makeNode('div');
        const eCtrl = UISR.renderSeriesPanel(eHost, wrapApi({
            getLibraryMediaItems: () => manyMedia,
            exportSeriesSnapshot: opts => {
                expCalls.push(opts);
                return snapOverride !== null ? snapOverride : IDX.api.exportSeriesSnapshot(opts);
            },
        }), { idSuffix: '-sre' }, { initialTab: 'export', onExported: () => { exportedCount++; } });
        assertCleanTree(eHost, 'series:exp-t6');
        assert.ok(eHost.innerHTML.includes('groups, networks, and renamed/merged IDs'));
        assert.ok(eHost.innerHTML.includes('network ties (netRel)'));
        assert.ok(eHost.innerHTML.includes('excludes app ideas, blueprint drafts, and schedules'));
        assert.ok(eHost.querySelector('[data-sr-eopt="resetHotlineDialed"]').checked);
        assert.ok(eHost.querySelector('[data-sr-exp-media-trunc]'));
        assert.ok(!eHost.innerHTML.includes('obsidian_harbor_syndicate_boss'));
        assert.ok(!eHost.innerHTML.includes('TOP_SECRET_ARC_PREMISE_NEVER_SHOW'));
        assert.equal(eCtrl.isDirty(), false);

        // Uncheck one -> warning + isDirty; exp-media-all resets mediaTouched & preserves unsaved bookTitle
        const firstEm = eHost.querySelector('[data-sr-emedia]');
        firstEm.checked = false;
        await firstEm.dispatch('change');
        assert.ok(eHost.querySelector('[data-sr-exp-media-warn]'));
        assert.equal(eCtrl.isDirty(), true);
        eHost.querySelector('[data-sr-ef="bookTitle"]').value = 'Draft Book';
        await eHost.querySelector('[data-sr-act="exp-media-all"]').click();
        assert.equal(eHost.querySelector('[data-sr-exp-media-warn]'), null);
        assert.equal(eHost.querySelector('[data-sr-ef="bookTitle"]').value, 'Draft Book');
        assert.equal(eCtrl.isDirty(), true);

        let copied = '';
        clipImpl = async txt => { copied = txt; };
        await eHost.querySelector('[data-sr-act="copy"]').click();
        assert.equal(expCalls[0].selectedMediaKeys, undefined, 'exp-media-all omits selectedMediaKeys');
        assert.equal(exportedCount, 1);

        // Pretty > 8 MB, compact <= 8 MB -> succeeds with compact JSON
        snapOverride = { schema: SC.SERIES_SCHEMA, v: 1, pad: Array.from({ length: 600_000 }, () => 'abcdefghij') };
        await eHost.querySelector('[data-sr-act="copy"]').click();
        assert.ok(copied.length <= UISR.SERIES_MAX_BYTES && !copied.includes('\n'), 'fell back to compact JSON');

        // Compact > 8 MB -> rejected
        snapOverride = { schema: SC.SERIES_SCHEMA, v: 1, pad: 'x'.repeat(UISR.SERIES_MAX_BYTES + 10) };
        await eHost.querySelector('[data-sr-act="copy"]').click();
        assert.ok(eHost.querySelector('[data-sr-emsg]').textContent.includes('8 MB'));

        // Non-plain snapshot rejected
        snapOverride = 'not-an-object';
        await eHost.querySelector('[data-sr-act="copy"]').click();
        assert.ok(eHost.querySelector('[data-sr-emsg]').textContent.includes('invalid snapshot'));
        snapOverride = null;

        // link.click() throw & missing link.click immediately revoke URL and skip onExported
        const beforeExp = exportedCount;
        docObj.createElement = tag => {
            const n = makeNode(tag);
            if (String(tag).toLowerCase() === 'a') n.click = () => { throw new Error('click blocked'); };
            return n;
        };
        await eHost.querySelector('[data-sr-act="download"]').click();
        assert.equal(revokedUrls.length, createdUrls.length, 'URL revoked on link.click throw');
        assert.equal(exportedCount, beforeExp);

        docObj.createElement = tag => {
            const n = makeNode(tag);
            if (String(tag).toLowerCase() === 'a') n.click = null;
            return n;
        };
        await eHost.querySelector('[data-sr-act="download"]').click();
        assert.equal(revokedUrls.length, createdUrls.length, 'URL revoked on missing link.click');
        assert.equal(exportedCount, beforeExp);
        docObj.createElement = tag => makeNode(tag);

        // Clipboard failure & expBusy blocks tab switch
        const clipGate = deferred();
        clipImpl = () => clipGate.promise;
        const cp = eHost.querySelector('[data-sr-act="copy"]').click();
        await flush();
        assert.equal(eCtrl.isBusy(), true);
        await eHost.querySelector('[data-sr-tab="import"]').click();
        assert.equal(eHost.querySelector('[data-series-panel]').dataset.srActive, 'export', 'expBusy blocks tab switch');
        clipGate.reject(new Error('denied ?api_key=clipsecret999'));
        await cp;
        assert.equal(exportedCount, beforeExp);
        assert.ok(!eHost.querySelector('[data-sr-emsg]').textContent.includes('clipsecret999'));
        eCtrl.destroy();

        // Multi-byte UTF-8 > 8 MB (length <= 8 MB) + v: 2 / missing v
        let inspectCalls = 0;
        const iHost = makeNode('div');
        const iCtrl = UISR.renderSeriesPanel(iHost, wrapApi({
            inspectSeriesSnapshot: raw => { inspectCalls++; return IDX.api.inspectSeriesSnapshot(raw); },
        }), { idSuffix: '-sri' }, { initialTab: 'import' });
        const cjk = '漢'.repeat(2_900_000); // 2.9M chars, 8.7 MB UTF-8
        assert.ok(cjk.length < UISR.SERIES_MAX_BYTES);
        iHost.querySelector('[data-sr-json]').value = cjk;
        await iHost.querySelector('[data-sr-act="inspect"]').click();
        assert.equal(inspectCalls, 0);
        assert.ok(iHost.querySelector('[data-sr-imsg]').textContent.includes('8 MB'));

        for (const bad of [JSON.stringify({ schema: SC.SERIES_SCHEMA, v: 2, data: {} }), JSON.stringify({ schema: SC.SERIES_SCHEMA, data: {} })]) {
            iHost.querySelector('[data-sr-json]').value = bad;
            await iHost.querySelector('[data-sr-act="inspect"]').click();
            assert.ok(iHost.querySelector('[data-sr-imsg]').classList.contains('is-error'));
        }

        // Real replace import + CRLF/leading-LF file upload keeps raw spoilers out of textarea & innerHTML
        const realSnap = JSON.stringify(IDX.api.exportSeriesSnapshot({ bookTitle: 'B1' }), null, 1);
        const crlfSnap = '\r\n' + realSnap.replace(/\n/g, '\r\n');
        const fi = iHost.querySelector('[data-sr-file]');
        fi.files = [{ name: 'win.json', size: crlfSnap.length, text: async () => crlfSnap }];
        await fi.dispatch('change');
        assert.ok(iHost.querySelector('[data-sr-file-badge]'));
        assert.equal(iHost.querySelector('[data-sr-json]').value, '');
        assert.ok(!iHost.innerHTML.includes('obsidian_harbor_syndicate_boss'));
        const hcText = iHost.querySelector('[data-sr-hidden-counts]').textContent;
        assert.ok(!/,\s*\d+\s+total/.test(hcText), `total should be in header, got: ${hcText}`);
        assert.ok(hcText.includes('total, counts only'));

        let confirmHtml = '';
        stCtx.callGenericPopup = async html => { confirmHtml = String(html); return true; };
        const mSel = iHost.querySelector('[data-sr-if="mode"]');
        mSel.value = 'replace';
        await mSel.dispatch('change');
        assert.ok(iHost.querySelector('[data-sr-replace-warn]').textContent.includes('app ideas/drafts'));
        const ep0 = IDX.state.chatEpoch;
        await iHost.querySelector('[data-sr-act="import"]').click();
        assert.ok(confirmHtml.includes('not reverted by Undo') && confirmHtml.includes('app ideas/drafts'));
        assert.equal(IDX.state.chatEpoch, ep0 + 1);
        assert.ok(iHost.querySelector('[data-sr-result]'));
        iCtrl.destroy();

        // file.text() error, out-of-order race, and race during confirmDialog
        const impCalls = [];
        let impImpl = async () => ({ ok: true, mode: 'merge', applied: { world: true, themes: true, extras: true, media: 2 }, cardThemeSaved: true });
        const baseIns = {
            ok: true, schema: SC.SERIES_SCHEMA, hasExistingData: true,
            meta: { bookTitle: 'B1' },
            sections: { cast: true, media: true },
            counts: { cast: 1, media: 600 },
            hiddenCounts: { cast: 1, mysteries: 2, total: 3 },
            mediaItems: [
                null,
                'bad',
                { selectKey: 'idx:4', label: 'Good', kind: 'obsidian_harbor_syndicate_boss' },
                { selectKey: 'not-valid', label: 'NoKey', kind: 'photo' },
            ],
        };
        let curIns = baseIns;
        const rHost = makeNode('div');
        const rCtrl = UISR.renderSeriesPanel(rHost, wrapApi({
            inspectSeriesSnapshot: raw => Object.assign({}, curIns, { meta: { bookTitle: raw } }),
            importSeriesSnapshot: (raw, opts) => { impCalls.push({ raw, opts }); return impImpl(raw, opts); },
        }), { idSuffix: '-srr' }, { initialTab: 'import' });

        // file.text() error
        const fe = rHost.querySelector('[data-sr-file]');
        fe.files = [{ name: 'err.json', size: 5, text: async () => { throw new Error('disk fail'); } }];
        await fe.dispatch('change');
        assert.ok(rHost.querySelector('[data-sr-imsg]').textContent.includes('Could not read that file'));

        // Out-of-order file.text() race
        const slow = deferred();
        const fast = deferred();
        const f1 = rHost.querySelector('[data-sr-file]');
        f1.files = [{ name: 'slow.json', size: 5, text: () => slow.promise }];
        const pSlow = f1.dispatch('change');
        f1.files = [{ name: 'fast.json', size: 5, text: () => fast.promise }];
        const pFast = f1.dispatch('change');
        fast.resolve('{"fast":1}');
        await pFast;
        slow.resolve('{"slow":1}');
        await pSlow;
        assert.ok(rHost.querySelector('[data-sr-file-badge]').textContent.includes('fast.json'));

        // Invalid selectKey disabled; kind masked; hiddenCounts header; imp-media-previewed vs imp-media-all
        assert.equal(rHost.querySelectorAll('[data-sr-imedia]').length, 1);
        assert.ok(!rHost.innerHTML.includes('obsidian_harbor_syndicate_boss'));
        assert.ok(rHost.querySelector('[data-sr-hidden-counts]').textContent.includes('(3 total, counts only): 1 cast, 2 mysteries'));
        rHost.querySelector('[data-sr-if="startDate"]').value = '2026-09-01';
        await rHost.querySelector('[data-sr-act="imp-media-previewed"]').click();
        assert.ok(rHost.textContent.includes('previewed subset only'));
        assert.equal(rHost.querySelector('[data-sr-if="startDate"]').value, '2026-09-01');
        await rHost.querySelector('[data-sr-act="imp-media-all"]').click();
        assert.ok(!rHost.textContent.includes('previewed subset only'));

        // startDate 2026-02-31, startDay 1.5, 1000001, badInput, and valid 250000 (>100000)
        rHost.querySelector('[data-sr-if="startDate"]').value = '2026-02-31';
        await rHost.querySelector('[data-sr-act="import"]').click();
        assert.ok(rHost.querySelector('[data-sr-imsg]').textContent.includes('YYYY-MM-DD'));
        rHost.querySelector('[data-sr-if="startDate"]').value = '2026-09-01';
        for (const badDay of ['1.5', '1000001']) {
            rHost.querySelector('[data-sr-if="startDay"]').value = badDay;
            await rHost.querySelector('[data-sr-act="import"]').click();
            assert.ok(rHost.querySelector('[data-sr-imsg]').textContent.includes('1,000,000'));
        }
        const dayEl = rHost.querySelector('[data-sr-if="startDay"]');
        dayEl.value = '';
        dayEl.validity.badInput = true;
        await rHost.querySelector('[data-sr-act="import"]').click();
        assert.ok(rHost.querySelector('[data-sr-imsg]').textContent.includes('1,000,000'));
        rHost.querySelector('[data-sr-if="startDay"]').value = '250000';

        // trustPermissions + explicit includePasscodes toggle + forceCardTheme + resetHotlineDialed
        const tp = rHost.querySelector('[data-sr-iopt="trustPermissions"]');
        tp.checked = true;
        await tp.dispatch('change');
        const ip = rHost.querySelector('[data-sr-iopt="includePasscodes"]');
        ip.checked = false;
        await ip.dispatch('change');
        const tpOff = rHost.querySelector('[data-sr-iopt="trustPermissions"]');
        tpOff.checked = false;
        await tpOff.dispatch('change');
        const tpOn = rHost.querySelector('[data-sr-iopt="trustPermissions"]');
        tpOn.checked = true;
        await tpOn.dispatch('change');
        assert.equal(rHost.querySelector('[data-sr-iopt="includePasscodes"]').checked, false);
        assert.equal(rHost.querySelector('[data-sr-iopt="includeVoiceMemoPins"]').checked, true);

        const act = rHost.querySelector('[data-sr-iopt="applyCardTheme"]');
        act.checked = false;
        await act.dispatch('change');
        assert.equal(rHost.querySelector('[data-sr-iopt="forceCardTheme"]').disabled, true);
        const act2 = rHost.querySelector('[data-sr-iopt="applyCardTheme"]');
        act2.checked = true;
        await act2.dispatch('change');
        const fct = rHost.querySelector('[data-sr-iopt="forceCardTheme"]');
        fct.checked = true;
        await fct.dispatch('change');
        const rhd = rHost.querySelector('[data-sr-iopt="resetHotlineDialed"]');
        rhd.checked = true;
        await rhd.dispatch('change');

        // Race a slow file.text() against confirmDialog on replace
        const modeR = rHost.querySelector('[data-sr-if="mode"]');
        modeR.value = 'replace';
        await modeR.dispatch('change');
        const raceFile = deferred();
        const fRace = rHost.querySelector('[data-sr-file]');
        fRace.files = [{ name: 'race.json', size: 5, text: () => raceFile.promise }];
        const pRace = fRace.dispatch('change');
        const confGate = deferred();
        stCtx.callGenericPopup = () => confGate.promise;
        const pImp = rHost.querySelector('[data-sr-act="import"]').click();
        await flush();
        assert.equal(rHost.querySelector('[data-sr-file]').parentNode.getAttribute('aria-disabled'), 'true');
        raceFile.resolve('{"race":1}');
        await pRace;
        confGate.resolve(true);
        toasts.length = 0;
        await pImp;
        assert.equal(impCalls.length, 1);
        assert.equal(impCalls[0].raw, '{"fast":1}');
        assert.equal(impCalls[0].opts.selectedMediaKeys, undefined);
        assert.equal(impCalls[0].opts.trustPermissions, true);
        assert.equal(impCalls[0].opts.includePasscodes, false);
        assert.equal(impCalls[0].opts.includeVoiceMemoPins, true);
        assert.equal(impCalls[0].opts.forceCardTheme, true);
        assert.equal(impCalls[0].opts.resetHotlineDialed, true);
        assert.equal(impCalls[0].opts.startDay, 250000);
        const resTxt = rHost.querySelector('[data-sr-result]').textContent;
        assert.ok(resTxt.includes('not reverted by ↶ Undo'));
        assert.ok(resTxt.includes('World') && resTxt.includes('Themes') && resTxt.includes('Extras'));
        assert.ok(resTxt.includes('validated references'));
        assert.ok(toasts.some(t => t.level === 'success' && String(t.msg).includes('not reverted')));

        // Untouched <= 500 media also omits selectedMediaKeys
        curIns = Object.assign({}, baseIns, { counts: { cast: 1, media: 2 } });
        rHost.querySelector('[data-sr-json]').value = '{"small":1}';
        await rHost.querySelector('[data-sr-act="inspect"]').click();
        assert.equal(rHost.querySelector('[data-sr-file-badge]'), null, 'pasting replaces loaded file');
        await rHost.querySelector('[data-sr-act="import"]').click();
        assert.equal(impCalls[1].opts.selectedMediaKeys, undefined);

        // Post-commit throw after synchronous chatEpoch++ unfreezes panel and advances curEpoch
        await rHost.querySelector('[data-sr-act="inspect"]').click();
        impImpl = async () => {
            IDX.state.chatEpoch++;
            await Promise.resolve();
            throw new Error('rebuildEngine failed');
        };
        await rHost.querySelector('[data-sr-act="import"]').click();
        assert.equal(rHost.querySelector('[data-sr-act="import"]').disabled, false, 'not frozen after post-commit throw');
        assert.ok(rHost.querySelector('[data-sr-imsg]').textContent.includes('Undo is available'));

        // Same-chat res.aborted redraws & re-enables Import
        impImpl = async () => ({ ok: false, aborted: true, error: 'Cancelled cleanly' });
        await rHost.querySelector('[data-sr-act="import"]').click();
        assert.equal(rHost.querySelector('[data-sr-act="import"]').disabled, false);
        assert.ok(rHost.querySelector('[data-sr-imsg]').classList.contains('is-warn'));

        // Bounded res.chatEpoch (epoch0 + 1) accepted; unbounded (epoch0 + 5) rejected
        impImpl = async () => {
            IDX.state.chatEpoch++;
            return { ok: true, mode: 'merge', chatEpoch: IDX.state.chatEpoch, applied: { cast: 1 } };
        };
        await rHost.querySelector('[data-sr-act="import"]').click();
        assert.ok(rHost.querySelector('[data-sr-result]'));

        await rHost.querySelector('[data-sr-act="inspect"]').click();
        impImpl = async () => {
            await Promise.resolve();
            IDX.state.chatEpoch += 5;
            return { ok: true, mode: 'merge', chatEpoch: IDX.state.chatEpoch, applied: { cast: 9 } };
        };
        await rHost.querySelector('[data-sr-act="import"]').click();
        assert.equal(rHost.querySelector('[data-sr-result]'), null, 'unbounded res.chatEpoch rejected');
        rCtrl.destroy();

        // Stale hasExistingData: false triggers confirm when chat gains data before import
        const emptyM = MEM.emptyMemory('chat-empty');
        IDX.state.memory.mem = emptyM;
        IDX.state.chatEpoch++;
        let asked = 0;
        stCtx.callGenericPopup = async () => { asked++; return false; };
        const sHost = makeNode('div');
        const sCtrl = UISR.renderSeriesPanel(sHost, wrapApi({
            inspectSeriesSnapshot: () => ({ ok: true, hasExistingData: false, sections: { cast: true }, counts: { cast: 1 } }),
            importSeriesSnapshot: async () => ({ ok: true, mode: 'replace' }),
        }), { idSuffix: '-srs' }, { initialTab: 'import' });
        sHost.querySelector('[data-sr-json]').value = '{}';
        await sHost.querySelector('[data-sr-act="inspect"]').click();
        emptyM.cast.zoe = { id: 'zoe', name: 'Zoe', kind: 'character' };
        await sHost.querySelector('[data-sr-act="import"]').click();
        assert.equal(asked, 1, 'live hasExistingData check prompts before replace');
        sCtrl.destroy();

        // openSeriesCarry: missing POPUP_TYPE returns safely; throwing popup cleans up listeners; no duplicate toggle listener
        const savedType = stCtx.POPUP_TYPE;
        stCtx.POPUP_TYPE = null;
        assert.deepEqual(await UISR.openSeriesCarry(IDX.api), { imported: false, exported: false, result: null });
        stCtx.POPUP_TYPE = savedType;

        let seenBox = null;
        let boxToggleCount = -1;
        let slotToggleCount = -1;
        stCtx.callGenericPopup = async el => {
            seenBox = el;
            boxToggleCount = el._listenerEntries('toggle').length;
            slotToggleCount = el.querySelector('[data-sr-modal-host]')._listenerEntries('toggle').length;
            throw new Error('popup boom');
        };
        await assert.rejects(() => UISR.openSeriesCarry(IDX.api, { tab: 'import' }), /popup boom/);
        assert.equal(boxToggleCount, 0, 'no duplicate bindDetailsMemory toggle listener');
        assert.equal(slotToggleCount, 1);
        assert.equal(seenBox._totalListeners(), 0);
        assert.equal(seenBox.querySelector('[data-sr-modal-host]')._totalListeners(), 0);
    } finally {
        URL.createObjectURL = origCreateUrl;
        URL.revokeObjectURL = origRevokeUrl;
        if (origNav) Object.defineProperty(globalThis, 'navigator', origNav);
        docObj.createElement = tag => makeNode(tag);
    }
});

/* ------------------------------------------------------------------ M7/T6: Hostile non-scalars & BAD_KEYS */

test('P6C.2B1 (M7/T6): hostile non-scalars, Object.create(null), Symbol, numeric chatId & BAD_KEYS never crash', async () => {
    resetSt();
    const m = makeChat();
    const bad = { toString: 1, valueOf: 1 };
    const nullObj = Object.create(null);
    const sym = Symbol('x');

    m.chatId = 42; // numeric chatId must stay consistent between initChatId and canAct()
    m.cast.weird = { id: bad, name: bad, kind: bad, hasPhone: true };
    m.cast.constructor = { id: 'constructor', name: 'Ctor', hasPhone: true };
    m.cast.prototype = { id: 'prototype', name: 'Proto', hasPhone: true };
    m.cast.unslug = { id: '!!!', name: 'Unslug', hasPhone: true };
    m.quests.push({ id: bad, name: nullObj, premise: bad }, { id: 'constructor', name: 'Bad' });
    m.deviceState = { bob: { lockedApps: [bad, nullObj, sym, 'notes', '__proto__'], passcode: bad, passcodeHint: bad } };
    m.burners = [
        { id: bad, ownerId: bad, handle: bad, hideFromMe: true },
        { id: 'constructor', ownerId: 'alice', handle: 'ctor' },
        { id: 'bn_ok', ownerId: 'alice', label: bad, handle: 'okh', channels: bad, knowers: [bad, sym, 'bob'] },
    ];
    m.alerts = [
        { id: bad, title: bad, hideFromMe: true },
        { id: 'al_ok', title: bad, body: nullObj, source: sym, day: bad, date: bad, time: nullObj, createdAt: bad },
    ];
    m.clues = [
        { id: bad, hideFromMe: true },
        { id: 'cl_ok', scope: 'author', title: 'Ok', arcId: bad, tags: [bad, sym, 'tag'], img: bad, createdAt: bad },
    ];

    const hostileApi = wrapApi({
        appProfiles: () => [
            { id: bad, label: bad, icon: sym },
            { get id() { throw new Error('getter boom'); } },
            { id: 'notes', label: 'Notes', icon: '📝' },
        ],
        getDeviceState: undefined,
        getBurners: () => m.burners,
        getClues: () => m.clues,
        getSnoopLog: () => [
            null,
            { id: bad, viewerId: bad, targetId: bad, kind: sym, detail: nullObj, caughtRisk: bad },
            { id: 'lg_ok', viewerId: bad, targetId: 'bob', kind: bad, detail: bad, caughtRisk: bad, day: bad },
        ],
        getLibraryMediaItems: () => [
            null,
            { get key() { throw new Error('media boom'); } },
            { key: 'lib/bad.png', desc: bad, kind: nullObj, share: sym },
            { key: 'lib/good.png', desc: 'Good', kind: 'photo', share: 'public' },
        ],
        inspectSeriesSnapshot: () => ({
            ok: true,
            schema: bad,
            hasExistingData: false,
            meta: { bookTitle: bad, nextBookTitle: nullObj, exportedAt: bad, cardKey: sym, notes: bad },
            sections: { cast: true, media: true },
            counts: Object.assign(Object.create(null), { cast: bad, media: bad, constructor: 5 }),
            hiddenCounts: { cast: bad, total: bad },
            conflicts: { castIds: [bad, nullObj, 'alice'] },
            warnings: [bad, sym],
            mediaItems: [null, nullObj, { selectKey: bad, label: bad, kind: sym, owner: bad }],
        }),
        startSnoopSession: () => ({ ok: false, error: bad }),
    });

    // Immersion: all 4 tabs + non-scalar idSuffix
    const iHost = makeNode('div');
    const iCtrl = UIIMM.renderImmersionPanel(iHost, hostileApi, { idSuffix: bad, immSub: 'snoop' });
    for (const tab of ['snoop', 'burners', 'alerts', 'clues']) {
        iCtrl.setTab(tab);
        assertCleanTree(iHost, `hostile:imm:${tab}`);
    }
    iCtrl.destroy();

    // Per-item isolation in listLockableApps keeps 'notes' (and doesn't fall back to 6 defaults)
    const la = assertCleanHtml(UIIMM.phoneLockedAppsSectionHtml('bob', hostileApi, { idSuffix: bad }), 'hostile:la');
    assert.ok(la.querySelector('details'));

    // Opt-in panel with non-scalar idSuffix
    const oHost = makeNode('div');
    const oCtrl = UIIMM.renderOptInAppsPanel(oHost, hostileApi, { idSuffix: bad });
    assertCleanTree(oHost, 'hostile:optin');
    oCtrl.destroy();

    // Series panel with numeric chatId stays interactive (canAct() === true) & isolates bad media item
    const sHost = makeNode('div');
    const sCtrl = UISR.renderSeriesPanel(sHost, hostileApi, { idSuffix: bad }, { initialTab: 'export' });
    assertCleanTree(sHost, 'hostile:series:exp');
    assert.equal(sHost.querySelectorAll('[data-sr-emedia]').length, 2, 'bad media getter skipped without aborting list');
    await sHost.querySelector('[data-sr-tab="import"]').click();
    assert.equal(sHost.querySelector('[data-series-panel]').dataset.srActive, 'import', 'numeric chatId stays interactive');
    const fi = sHost.querySelector('[data-sr-file]');
    fi.files = [{ name: bad, size: 2, text: async () => '{}' }];
    await fi.dispatch('change');
    assertCleanTree(sHost, 'hostile:series:imp');
    assert.ok(sHost.querySelector('[data-sr-preview]'));
    sCtrl.destroy();

    // Verify listLockableApps per-item isolation on clean-premise memory (so 'bob' isn't fail-closed masked by bad quest premise)
    m.quests = [];
    const laClean = assertCleanHtml(UIIMM.phoneLockedAppsSectionHtml('bob', hostileApi, { idSuffix: '-iso' }), 'hostile:la-iso');
    assert.deepEqual(laClean.querySelectorAll('[data-la-app]').map(x => x.dataset.laApp), ['notes']);
    assert.equal(({}).polluted, undefined);
});

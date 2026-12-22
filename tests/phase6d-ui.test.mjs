import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
const PC = await import('../src/photo-callbacks.js');
const NH = await import('../src/narrative-handoff.js');
const PROF = await import('../src/profiles.js');
const AIP = await import('../src/ai-propose.js');
const UIH = await import('../src/ui-helpers.js');
const STUDIO = await import('../src/ui-studio.js');
const SETUI = await import('../src/ui-settings.js');
const UI = await import('../src/ui.js');
const UINR = await import('../src/ui-narrative.js');
const UIPROF = await import('../src/ui-profiles.js');
const UIPROP = await import('../src/ui-propose.js');
const UISETUP = await import('../src/ui-setup.js');
const UIBUD = await import('../src/ui-budget.js');
const UIASSIST = await import('../src/ui-assist.js');
const IDX = await import('../index.js');

const origCreateElement = docObj.createElement;
const origGetById = docObj.getElementById;
const STATIC_LEGACY_TOASTS = new Set([
    'Restored the default.',
    'Copied into your custom library.',
    'Copied into your custom library (1 hidden mystery secret block stripped).',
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
const readRepo = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const wrapApi = (overrides = {}) => Object.assign(Object.create(IDX.api), overrides);
function deferred() {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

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
            const bubbles = extra.bubbles !== undefined ? !!extra.bubbles : !['error', 'load', 'focus', 'blur', 'toggle'].includes(type);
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
            if (['TEXTAREA', 'PRE', 'OPTION', 'H3', 'H4', 'SUMMARY', 'SMALL', 'SPAN', 'BUTTON', 'B', 'I', 'CODE', 'LABEL', 'LI', 'P', 'DIV', 'TD', 'TH'].includes(top.tagName)) {
                const decoded = decodeEnt(m[5]);
                if (top.tagName === 'TEXTAREA' || top.tagName === 'PRE' || decoded.trim()) top._appendText(decoded);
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
    let cur = '', inQuote = '', inBracket = 0;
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

function assertCleanTree(node, name, forbiddenIds = null) {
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
        if (forbiddenIds) assert.ok(!forbiddenIds.has(el.id), `${name}: id "${el.id}" collides with forbidden set`);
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

function assertCleanHtml(html, name, forbiddenIds = null) {
    assert.ok(!/<[a-zA-Z](?:"[^"]*"|'[^']*'|[^>"'])*\son[a-z]+\s*=/i.test(html), `${name}: inline on*= handler found`);
    const node = makeNode('div');
    node.innerHTML = html;
    const meta = assertCleanTree(node, name, forbiddenIds);
    node._ids = meta.ids;
    return node;
}

function resetSt() {
    elements.clear();
    docObj.createElement = tag => makeNode(tag);
    stCtx.extensionSettings = {
        connectionManager: { profiles: [{ id: 'prof-1', name: 'Fast' }] },
    };
    stCtx.chatMetadata = {};
    stCtx.chat = [
        { name: 'Alice', mes: 'Bob and Alice meet at Pier 4.' },
        { name: 'Bob', mes: 'Morning Alice, the ferry is docked.' },
    ];
    stCtx.characters = [{ name: 'Story', avatar: 'story.png', description: 'Rainy harbor town.' }];
    stCtx.characterId = 0;
    stCtx.groupId = '';
    stCtx.name1 = 'Alice';
    stCtx.name2 = 'Story';
    stCtx._chatId = 'chat-p6d2';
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
    IDX.state.memory.file = 'phonesim-chat-p6d2.json';
    IDX.state.memory.loadError = null;
    IDX.state.memory.save = () => {};
    IDX.state.memory.mem = null;
    IDX.state.pop = { pov: 'bob', screen: '', bypassLock: false };
    IDX.state.snoop = null;
    IDX.state.activeBurners = Object.create(null);
    IDX.api.propose.clearUndo();
    const s = IDX.S();
    s.ai.pauseBackground = false;
    s.photos.autoScan = false;
    s.photos.callbacks = Object.assign({}, PC.DEFAULT_PHOTO_CALLBACKS);
    s.weather = Object.assign({}, IDX.api.DEFAULTS.weather, { askStart: false, autoWeatherAlerts: false });
    s.phoneLook = Object.assign({}, PT.DEFAULT_PHONE_LOOK);
    s.narrator.povHandoff = NH.defaultPovHandoff();
    return s;
}

function makeChat(chatId = 'chat-p6d2') {
    const m = MEM.emptyMemory(chatId);
    m.clock = { day: 3, date: '2026-10-14', time: '09:41' };
    m.turn = 8;
    m.cast.alice = {
        id: 'alice', name: 'Alice', handle: 'ali', hasPhone: true, kind: 'character',
        texting: 'lowercase, crisp, no periods',
        narrative: {
            enabled: true,
            voice: 'Clipped, dry, formal under pressure.',
            demeanor: 'Still posture, watches exits.',
            proseStyle: 'Brisk declarative sentences with dry asides.',
        },
        secret: { names: ['Aurelia Vance'], knownBy: ['alice'], revealed: false },
    };
    m.cast.bob = {
        id: 'bob', name: 'Bob', handle: 'bobby', hasPhone: true, kind: 'character',
        texting: 'lots of exclamation marks!!',
        persona: { outer: 'Easygoing dockhand grin.', inner: 'Terrified of letting the crew down.' },
    };
    m.cast.corp = {
        id: 'corp', name: 'Harbor Corp', handle: 'harbor', hasPhone: false, kind: 'entity',
        texting: 'Formal transit advisories.',
        entity: { type: 'org' },
        narrative: { enabled: true, voice: 'SHOULD_NOT_SHOW_ENTITY' },
    };
    m.cast.ghost = {
        id: 'ghost', name: 'Nightcaller', handle: 'unk9', hasPhone: false, kind: 'mystery',
        texting: 'GHOST_SECRET_TXT_VOICE',
        persona: { outer: 'GHOST_PERSONA_OUTER', inner: 'GHOST_PERSONA_INNER' },
        narrative: { enabled: true, voice: 'GHOST_SECRET_VOICE', internalWorld: 'GHOST_SECRET_INNER' },
        mystery: {
            hideFromMe: true, revealed: false, linkedTo: 'bob',
            truth: 'obsidian_harbor_syndicate_boss',
            motive: 'revenge_for_sunken_ferry',
        },
    };
    m.cast.hidden_char = {
        id: 'hidden_char', name: 'Veil', handle: 'veil', hasPhone: true, kind: 'character',
        hideFromMe: true,
        texting: 'HIDDEN_CHAR_TXT_VOICE',
        persona: { outer: 'HIDDEN_CHAR_OUTER', inner: 'HIDDEN_CHAR_INNER' },
        narrative: { enabled: true, voice: 'HIDDEN_CHAR_VOICE', quirks: 'HIDDEN_CHAR_QUIRKS' },
    };
    m.cast.unrev = {
        id: 'unrev', name: 'Cipher', handle: 'ciph', hasPhone: false, kind: 'mystery',
        texting: 'short coded bursts',
        narrative: { enabled: true, voice: 'UNREV_NARR_VOICE_LEAK' },
        mystery: { hideFromMe: false, revealed: false, voice: 'monotone riddles' },
    };
    m.cast.rev = {
        id: 'rev', name: 'Former Mask', handle: 'fmask', hasPhone: false, kind: 'mystery',
        texting: 'plain sentences now',
        narrative: { enabled: true, voice: 'Soft and candid.' },
        mystery: { hideFromMe: false, revealed: true, linkedTo: 'bob' },
    };
    m.cast.newbie = {
        id: 'newbie', name: 'Newcomer', handle: 'newb', hasPhone: true, kind: 'character',
        pending: true,
        narrative: { enabled: true, voice: 'Hesitant and polite.' },
    };
    m.quests = [{
        id: 'arc_ferry',
        title: 'Missing Ferry Log',
        name: 'Missing Ferry Log',
        status: 'active',
        premise: 'TOP_SECRET_ARC_PREMISE_NEVER_SHOW',
        clues: [],
    }];
    IDX.state.memory.mem = m;
    IDX.rebuildEngine();
    return m;
}

const ALL_POV_KEYS = [
    'narrator.povHandoff.enabled',
    'narrator.povHandoff.tier',
    'narrator.povHandoff.maxTokens',
    'narrator.povHandoff.phoneComms',
    'narrator.povHandoff.phoneCommsMaxTokens',
    'narrator.povHandoff.autoDetectHeader',
    'narrator.povHandoff.includePov',
    'narrator.povHandoff.includePresent',
    'narrator.povHandoff.maxPresent',
    'narrator.povHandoff.includeUserAsPresent',
    'narrator.povHandoff.usePersonaFallback',
    'narrator.povHandoff.phoneCommsInner',
    'narrator.povHandoff.phoneCommsMaxChars',
];

/* ------------------------------------------------------------------ 1. Static invariants */
test('P6D.2: manifest 4.50.0, hubs/tabs/exports, style.css, ui-narrative hygiene, and FOCUS_ATTRS', () => {
    const manifest = JSON.parse(readRepo('manifest.json'));
    const [maj, min, pat] = String(manifest.version).split('.').map(Number);
    assert.ok(
        maj > 4 || (maj === 4 && (min > 50 || (min === 50 && pat >= 0))),
        `expected manifest.version >= 4.50.0, got ${manifest.version}`,
    );
    assert.equal(STUDIO.STUDIO_HUBS.length, 6);
    assert.equal(UI.CHAR_TABS.length, 5);
    assert.equal(typeof UI.formatLockedLine, 'function');
    assert.equal(typeof UI.mergeLockedLines, 'function');

    const nrSrc = readRepo('src/ui-narrative.js');
    assert.ok(!nrSrc.includes('onClosingCheck'));
    assert.ok(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(nrSrc));
    assert.ok(!/\bdata-reset\b/.test(nrSrc));
    assert.ok(!/\btoastr\./.test(nrSrc), 'ui-narrative routes toasts through safeToast');

    const css = readRepo('style.css');
    assert.ok(!/\.phx-pov\b/.test(css), 'style.css must not contain .phx-pov');
    assert.ok(css.includes('.phx-st-pov'), 'style.css keeps .phx-st-pov');
    assert.ok(!/rgba\(\s*255\s*,\s*255\s*,\s*255/i.test(css), 'style.css must not contain rgba(255, 255, 255');
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, 'balanced CSS braces');
    assert.equal((css.match(/\(/g) || []).length, (css.match(/\)/g) || []).length, 'balanced CSS parens');
    for (const cls of ['.phx-nr', '.phx-nr-grid', '.phx-nr-pre', '.phx-nr-masked', '.phx-nr-settings', '.phx-nr-settings[hidden]', '[data-nr-offslot]:empty']) {
        assert.ok(css.includes(cls), `missing CSS class ${cls}`);
    }
    const overRule = css.match(/\.phx-nr-len\.is-over\{[^}]+\}/);
    assert.ok(overRule && overRule[0].includes('#d97706') && !overRule[0].includes('--SmartThemeEmColor'), 'is-over uses warning amber');

    const helperSrc = readRepo('src/ui-helpers.js');
    const nrAttrs = ['data-nr', 'data-nr-field', 'data-nr-enabled', 'data-nr-act', 'data-nr-fill', 'data-nr-ptab'];
    for (const a of nrAttrs) {
        assert.ok(helperSrc.includes(`'${a}'`), `FOCUS_ATTRS missing ${a}`);
    }
    // Verify captureUiState / restoreUiState uses data-nr-ptab when element has no id
    const root = makeNode('div');
    root.innerHTML = '<button type="button" data-nr-ptab="pov">A</button><button type="button" data-nr-ptab="phoneCall">B</button>';
    const btnB = root.querySelector('[data-nr-ptab="phoneCall"]');
    btnB.focus();
    const snap = UIH.captureUiState(root);
    assert.equal(snap.focus.loc.attr, 'data-nr-ptab');
    assert.equal(snap.focus.loc.value, 'phoneCall');
    root.innerHTML = '<button type="button" data-nr-ptab="phoneCall">B2</button>';
    docObj.activeElement = null;
    UIH.restoreUiState(root, snap);
    assert.equal(docObj.activeElement.dataset.nrPtab, 'phoneCall');
});

/* ------------------------------------------------------------------ 2. Rendering & masking */
test('P6D.2: identity tab narrative section rendering, masking, legacy texting, XSS, and idSuffix uniqueness', () => {
    const s = resetSt();
    const m = makeChat();
    const drawerNode = assertCleanHtml(SETUI.drawerHtml(s, IDX.api), 'drawer');
    const drawerIds = drawerNode._ids;

    // Normal character (alice: active POV via persona, 4/9 filled)
    const aliceHtml = UI.characterEditorHtml('alice', IDX.api, 'identity');
    const aliceNode = assertCleanHtml(aliceHtml, 'alice-identity', drawerIds);
    const sec = aliceNode.querySelector('[data-nr-section="alice"]');
    assert.ok(sec);
    assert.equal(sec.getAttribute('data-dkey'), 'prof-narr:alice');
    assert.equal(aliceNode.querySelectorAll('[data-f="texting"]').length, 1, 'single unified data-f="texting"');
    assert.ok(sec.querySelector('[data-f="texting"]'), 'data-f="texting" is inside narrative section');
    assert.equal(sec.querySelector('[data-nr-count]').textContent, '4/9 filled');
    const tokTxt = sec.querySelector('[data-nr-tok]').textContent;
    assert.match(tokTxt, /^~\d+ tok as POV · ~\d+ tok present · ~\d+ tok phone$/);
    assert.ok(sec.querySelector('[data-nr-badge="pov"]'), 'Active POV badge shown');
    assert.ok(sec.querySelector('[data-nr-group="phone"]'));
    assert.ok(sec.querySelector('[data-nr-group="external"]'));
    assert.ok(sec.querySelector('[data-nr-group="pov"]'));
    assert.equal(sec.querySelectorAll('[data-nr]').length, 8);
    assert.equal(sec.querySelector('[data-nr-prev-wrap]').open, false, 'preview starts collapsed');
    assert.equal(sec.querySelector('[data-nr-act="copy-psych"]'), null, 'hidden when persona empty');
    assert.equal(sec.querySelector('[data-f="texting"]').hasAttribute('maxlength'), false, 'maxlength omitted for surrogate-pair emoji safety');
    for (const ta of sec.querySelectorAll('[data-nr]')) {
        assert.equal(ta.hasAttribute('maxlength'), false, `${ta.dataset.nr} omits maxlength`);
        assert.ok(sec.querySelector(`[data-nr-over="${ta.dataset.nr}"]`), `${ta.dataset.nr} has overHint`);
        assert.equal(sec.querySelector(`[data-nr-over="${ta.dataset.nr}"]`).hidden, true);
    }
    assert.equal(sec.querySelectorAll('[data-nr-over]').length, 9, 'all 9 fields render overHint');

    // idSuffix uniqueness across concurrent renders
    const aliceHtml2 = UI.characterEditorHtml('alice', IDX.api, 'identity', { idSuffix: '_1' });
    const combinedForbidden = new Set([...drawerIds, ...aliceNode._ids]);
    assertCleanHtml(aliceHtml2, 'alice-identity-_1', combinedForbidden);

    // Bob: in scene, persona fallback hint when enabled, off-note badges
    s.narrator.povHandoff.usePersonaFallback = true;
    s.narrator.povHandoff.phoneComms = false;
    const bobNode = assertCleanHtml(UI.characterEditorHtml('bob', IDX.api, 'identity'), 'bob-identity', drawerIds);
    assert.ok(bobNode.querySelector('[data-nr-badge="scene"]'), 'In scene badge shown');
    assert.ok(bobNode.querySelector('[data-nr-act="copy-psych"]'), 'Copy from Psychology shown');
    assert.equal(bobNode.querySelector('[data-nr-fb="demeanor"]').hidden, false);
    assert.equal(bobNode.querySelector('[data-nr-fb="internalWorld"]').hidden, false);
    assert.ok(bobNode.querySelector('[data-nr-badge="off"]').textContent.includes('phone off'));
    assert.ok(bobNode.querySelector('[data-nr-offbanner]'));
    s.narrator.povHandoff.usePersonaFallback = false;
    s.narrator.povHandoff.phoneComms = true;

    // Entity: keeps "How they write" with data-nr-char, no narrative section; hidden entity is masked (M9)
    const corpHtml = UI.characterEditorHtml('corp', IDX.api, 'identity');
    const corpNode = assertCleanHtml(corpHtml, 'corp-identity', drawerIds);
    assert.ok(corpHtml.includes('How they write (voice, emoji/kaomoji habits)'));
    assert.equal(corpNode.querySelectorAll('[data-f="texting"]').length, 1);
    assert.equal(corpNode.querySelector('[data-f="texting"]').getAttribute('data-nr-char'), 'corp');
    assert.equal(corpNode.querySelector('[data-nr-section]'), null);
    assert.ok(!corpHtml.includes('SHOULD_NOT_SHOW_ENTITY'));
    m.cast.corp_hid = { id: 'corp_hid', name: 'Shell Co', kind: 'entity', hideFromMe: true, texting: 'CORP_HID_SECRET_TXT' };
    m.cast.corp_mhid = { id: 'corp_mhid', name: 'Front Co', kind: 'entity', mystery: { hideFromMe: true }, texting: 'CORP_MHID_SECRET_TXT' };
    for (const [eid, leak] of [['corp_hid', 'CORP_HID_SECRET_TXT'], ['corp_mhid', 'CORP_MHID_SECRET_TXT']]) {
        const eh = UI.characterEditorHtml(eid, IDX.api, 'identity');
        const en = assertCleanHtml(eh, `${eid}-identity`, drawerIds);
        assert.equal(en.querySelectorAll('[data-f="texting"]').length, 0);
        assert.ok(en.querySelector('[data-nr-entity-masked="1"][data-nr-masked="1"]'));
        assert.ok(!eh.includes(leak));
    }

    // Hidden mystery (mystery.hideFromMe) & hideFromMe character & revealed mystery with hideFromMe
    m.cast.rev_hid = {
        id: 'rev_hid', name: 'Still Hidden', kind: 'mystery',
        texting: 'REV_HID_TXT', narrative: { voice: 'REV_HID_VOICE' },
        mystery: { hideFromMe: true, revealed: true },
    };
    for (const [cid, leaks] of [
        ['ghost', ['GHOST_SECRET_TXT_VOICE', 'GHOST_SECRET_VOICE', 'GHOST_SECRET_INNER', 'GHOST_PERSONA_OUTER', 'GHOST_PERSONA_INNER']],
        ['hidden_char', ['HIDDEN_CHAR_TXT_VOICE', 'HIDDEN_CHAR_VOICE', 'HIDDEN_CHAR_QUIRKS', 'HIDDEN_CHAR_OUTER', 'HIDDEN_CHAR_INNER']],
        ['rev_hid', ['REV_HID_TXT', 'REV_HID_VOICE']],
    ]) {
        const html = UI.characterEditorHtml(cid, IDX.api, 'identity');
        const node = assertCleanHtml(html, `${cid}-identity`, drawerIds);
        const hSec = node.querySelector(`[data-nr-section="${cid}"]`);
        assert.ok(hSec, `${cid}: masked section present`);
        assert.equal(hSec.getAttribute('data-nr-masked'), '1');
        assert.equal(hSec.querySelectorAll('textarea, input, button').length, 0, `${cid}: zero controls in masked section`);
        assert.equal(hSec.querySelector('[data-nr-prev]'), null);
        assert.equal(hSec.querySelector('[data-nr-count]'), null);
        assert.equal(node.querySelectorAll('[data-f="texting"]').length, 0, `${cid}: no texting textarea`);
        assert.ok(!hSec.innerHTML.includes('✨'), `${cid}: no sparkle buttons`);
        for (const lk of leaks) assert.ok(!html.includes(lk), `${cid}: leaked ${lk}`);
    }

    // Unrevealed non-hidden mystery: keeps Txt Voice with data-no-assist="1", hides 8 narrative fields
    const unrevHtml = UI.characterEditorHtml('unrev', IDX.api, 'identity');
    const unrevNode = assertCleanHtml(unrevHtml, 'unrev-identity', drawerIds);
    const uSec = unrevNode.querySelector('[data-nr-section="unrev"]');
    assert.ok(uSec);
    assert.ok(uSec.textContent.includes('Mystery Voice'));
    const uTxt = uSec.querySelector('[data-f="texting"]');
    assert.ok(uTxt);
    assert.equal(uTxt.value, 'short coded bursts');
    assert.equal(uTxt.getAttribute('data-no-assist'), '1');
    assert.equal(uSec.querySelectorAll('[data-nr]').length, 0);
    assert.equal(uSec.querySelectorAll('[data-nr-fill]').length, 0);
    assert.equal(uSec.querySelector('[data-nr-prev]'), null);
    assert.ok(!unrevHtml.includes('UNREV_NARR_VOICE_LEAK'));

    // Revealed mystery & pending: Set as active POV disabled, revealed mystery As POV is empty (~0 tok) with single non-duplicated note (L3)
    const revNode = assertCleanHtml(UI.characterEditorHtml('rev', IDX.api, 'identity'), 'rev-identity', drawerIds);
    assert.equal(revNode.querySelectorAll('[data-nr]').length, 8);
    assert.equal(revNode.querySelector('[data-nr-act="set-pov"]').disabled, true);
    assert.equal(revNode.querySelectorAll('[data-nr-pnote="mystery"]').length, 1, 'single revealed-mystery note');
    assert.equal(revNode.querySelector('[data-nr-ppane="pov"] .phx-nr-pnote'), null, 'no stacked duplicate mystery note');
    assert.equal(revNode.querySelector('[data-nr-ppane="pov"] [data-nr-pre]'), null, 'revealed mystery pov is empty');
    assert.ok(revNode.querySelector('[data-nr-ptab="pov"]').textContent.includes('~0 tok'));
    assert.equal(revNode.querySelector('[data-nr-ppane="pov"]').getAttribute('role'), 'tabpanel');
    assert.ok(aliceHtml.includes('cast sheet'), 'pause toggle tooltip mentions Txt Voice stays in cast sheet');
    const pendNode = assertCleanHtml(UI.characterEditorHtml('newbie', IDX.api, 'identity'), 'newbie-identity', drawerIds);
    assert.ok(pendNode.querySelector('[data-nr-badge="pending"]'));
    assert.equal(pendNode.querySelector('[data-nr-act="set-pov"]').disabled, true);

    // Legacy c.texting > 400 chars (plus surrogate-pair emoji) not clipped on render
    const longTxt = '😀'.repeat(10) + 'a'.repeat(410); // 420 code points, 430 UTF-16 units
    assert.equal(UINR.codePointLen(longTxt), 420);
    m.cast.bob.texting = longTxt;
    const longNode = assertCleanHtml(UI.characterEditorHtml('bob', IDX.api, 'identity'), 'bob-long', drawerIds);
    const longTa = longNode.querySelector('[data-f="texting"]');
    assert.equal(longTa.value, longTxt, 'legacy texting > 400 not clipped');
    assert.equal(longTa.hasAttribute('maxlength'), false, 'maxlength omitted for legacy > 400');
    const lenEl = longNode.querySelector('[data-nr-len="texting"]');
    assert.equal(lenEl.textContent, '420/400');
    assert.ok(lenEl.classList.contains('is-over'));
    assert.equal(longNode.querySelector('[data-nr-over="texting"]').hidden, false);

    // XSS escaping
    const xssId = 'x"><img src=x onerror=alert(1)>';
    const xssPayload = '</textarea><script>alert(1)</script><img src=x onerror=alert(2)>';
    m.cast[xssId] = {
        id: xssId, name: '<b>Bad</b>', kind: 'character',
        texting: xssPayload,
        narrative: { enabled: true, voice: xssPayload },
    };
    const xssHtml = UINR.narrativeSectionHtml(m.cast[xssId], m, IDX.api);
    assert.ok(!xssHtml.includes('<img'), 'img tag must be escaped');
    assert.ok(!xssHtml.includes('<script'), 'script tag must be escaped');
    assert.ok(!xssHtml.includes('<b>Bad</b>'), 'name tag must be escaped');
    const xssNode = assertCleanHtml(xssHtml, 'xss-narrative', drawerIds);
    assert.equal(xssNode.querySelectorAll('img').length, 0);
    assert.equal(xssNode.querySelector('[data-nr-section]').getAttribute('data-nr-section'), xssId);
    assert.equal(xssNode.querySelector('[data-nr="voice"]').value, xssPayload);

    // BAD_KEYS fail closed
    for (const bk of ['__proto__', 'constructor', 'prototype']) {
        assert.equal(UINR.narrativeSectionHtml({ id: bk, kind: 'character' }, m, IDX.api), '');
    }

    // L4: sanitizeDomToken produces collision-free IDs for punctuation & non-ASCII IDs sharing an idSuffix
    const seenIds = new Set(drawerIds);
    for (const cid of ['a_b', 'a.b', 'a b', 'a-b', '花子', '太郎']) {
        m.cast[cid] = { id: cid, name: cid, kind: 'character' };
        const n = assertCleanHtml(UINR.narrativeSectionHtml(m.cast[cid], m, IDX.api), `domtok-${cid}`, seenIds);
        for (const idv of n._ids) seenIds.add(idv);
    }

    // N6: mismatched c.id does not override sel in characterEditorHtml
    m.cast.slot_key = { id: 'alice', name: 'Slot', kind: 'character' };
    const slotNode = assertCleanHtml(UI.characterEditorHtml('slot_key', IDX.api, 'identity'), 'slot-key');
    assert.ok(slotNode.querySelector('[data-nr-section="slot_key"]'));
    assert.equal(slotNode.querySelector('[data-nr-section="alice"]'), null);

    // L2: safeCountFilled rejects null/'' and coerces/escapes invalid total
    const basePrev = IDX.api.previewNarrativeHandoff('alice');
    const badCnt1 = assertCleanHtml(UINR.narrativeSectionHtml(m.cast.alice, m, wrapApi({
        previewNarrativeHandoff: () => Object.assign({}, basePrev, { counts: { filled: null, total: '<img src=x onerror=alert(1)>' } }),
    })), 'bad-cnt-null');
    assert.equal(badCnt1.querySelector('[data-nr-count]').textContent, '4/9 filled');
    const badCnt2 = assertCleanHtml(UINR.narrativeSectionHtml(m.cast.alice, m, wrapApi({
        previewNarrativeHandoff: () => Object.assign({}, basePrev, { counts: { filled: 2.9, total: '<script>x</script>' } }),
    })), 'bad-cnt-total');
    assert.equal(badCnt2.querySelector('[data-nr-count]').textContent, '2/9 filled');
    const badCnt3 = assertCleanHtml(UINR.narrativeSectionHtml(m.cast.alice, m, wrapApi({
        previewNarrativeHandoff: () => Object.assign({}, basePrev, { counts: { filled: '', total: 9 } }),
    })), 'bad-cnt-empty');
    assert.equal(badCnt3.querySelector('[data-nr-count]').textContent, '4/9 filled');

    // L3: includeUserAsPresent: false explains user persona in present preview; prev.povEligible/excluded honored; N3: '*' -> All fields
    s.narrator.povHandoff.includeUserAsPresent = false;
    const alPres = assertCleanHtml(UINR.narrativeSectionHtml(m.cast.alice, m, IDX.api, { previewTab: 'present' }), 'alice-no-user-present');
    assert.ok(alPres.querySelector('[data-nr-empty]').textContent.includes('Include user persona when present'));
    s.narrator.povHandoff.includeUserAsPresent = true;
    const ineligNode = assertCleanHtml(UINR.narrativeSectionHtml(m.cast.alice, m, wrapApi({
        previewNarrativeHandoff: () => Object.assign({}, basePrev, {
            povEligible: false,
            pov: { text: '', tier: 'now', tokens: 0, omitted: [{ id: 'alice', field: '*', reason: 'budget' }], redacted: 0, truncated: true },
        }),
    })), 'alice-inelig');
    assert.equal(ineligNode.querySelector('[data-nr-act="set-pov"]').disabled, true);
    assert.ok(ineligNode.querySelector('[data-nr-empty]').textContent.includes('not eligible'));
    assert.ok(ineligNode.querySelector('[data-nr-prev-notice]').textContent.includes('All fields (token budget)'));
    const exclNode = assertCleanHtml(UINR.narrativeSectionHtml(m.cast.alice, m, wrapApi({
        previewNarrativeHandoff: () => Object.assign({}, basePrev, {
            excluded: true,
            present: { text: '', tier: 'now', tokens: 0, omitted: [], redacted: 0, truncated: false },
        }),
    }), { previewTab: 'present' }), 'alice-prev-excl');
    assert.ok(exclNode.querySelector('[data-nr-empty]').textContent.includes('Excluded from the current scene'));

    // L1: fail closed when previewNarrativeHandoff, S(), or rawSettings() throws
    for (const [lbl, ov] of [
        ['prev-throw', { previewNarrativeHandoff: () => { throw new Error('boom'); } }],
        ['s-throw', { S: () => { throw new Error('boom'); } }],
        ['raw-throw', { rawSettings: () => { throw new Error('boom'); } }],
        ['fb-raw-throw', { previewNarrativeHandoff: undefined, rawSettings: () => { throw new Error('boom'); } }],
    ]) {
        const fn = assertCleanHtml(UINR.narrativeSectionHtml(m.cast.alice, m, wrapApi(ov)), `fail-${lbl}`);
        assert.ok(fn.querySelector('[data-nr-prev] [data-nr-empty]').textContent.includes('Preview unavailable'), lbl);
        assert.equal(fn.querySelector('[data-nr-pre]'), null, lbl);
    }
});

/* ------------------------------------------------------------------ 3. Interactions & Preview */
test('P6D.2: live input, change persistence, pause toggle, POV set/clear, Copy from Psychology, and 5-view preview', async () => {
    resetSt();
    const m = makeChat();
    let saves = 0;
    IDX.state.memory.save = () => { saves++; };

    let nextConfirm = true;
    let confirmCalls = 0;
    const popups = [];
    stCtx.callGenericPopup = async (content, type) => {
        if (typeof content === 'string') {
            confirmCalls++;
            return typeof nextConfirm === 'function' ? await nextConfirm(content) : nextConfirm;
        }
        popups.push({ content, type });
        const root = content;

        // Live input on bob's voice (does not mutate memory, preserves node/focus, updates N/9 & tokens & preview)
        const voiceTa = root.querySelector('[data-nr="voice"]');
        const prevWrap = root.querySelector('[data-nr-prev-wrap]');
        prevWrap.open = true;
        voiceTa.focus();
        const tokBefore = root.querySelector('[data-nr-tok]').textContent;
        voiceTa.value = '  Warm gravelly laugh 😀  ';
        await voiceTa.dispatch('input');
        assert.equal(m.cast.bob.narrative, undefined, 'input must not mutate memory');
        assert.equal(root.querySelector('[data-nr="voice"]'), voiceTa, 'no redraw on input');
        assert.equal(docObj.activeElement, voiceTa, 'focus preserved on input');
        assert.equal(root.querySelector('[data-nr-len="voice"]').textContent, '25/360');
        assert.equal(root.querySelector('[data-nr-count]').textContent, '2/9 filled');
        assert.notEqual(root.querySelector('[data-nr-tok]').textContent, tokBefore);
        assert.ok(root.querySelector('[data-nr-pre]').textContent.includes('Warm gravelly laugh'));

        // Change on data-nr persists via updateNarrativeProfile, normalizes, pins, updates in-place
        const savesBeforeNr = saves;
        await voiceTa.dispatch('change');
        assert.equal(m.cast.bob.narrative.voice, 'Warm gravelly laugh 😀');
        assert.equal(voiceTa.value, 'Warm gravelly laugh 😀');
        assert.equal(m.cast.bob.userSet['narrative:voice'], 1);
        assert.equal(m.cast.bob.locked, true);
        assert.equal(saves, savesBeforeNr + 1, 'single save on data-nr change');
        assert.equal(root.querySelector('[data-nr="voice"]'), voiceTa, 'no redraw on data-nr change');
        assert.equal(root.querySelector('[data-nr-len="voice"]').textContent, '21/360');

        // Change on data-f="texting" saves once, pins texting, updates N/9 without redraw
        const txtTa = root.querySelector('[data-f="texting"]');
        txtTa.focus();
        txtTa.value = '';
        const savesBeforeTxt = saves;
        await txtTa.dispatch('change');
        assert.equal(m.cast.bob.texting, '');
        assert.ok(m.cast.bob.userSet.texting, 'texting pinned via pinDiff');
        assert.equal(saves, savesBeforeTxt + 1, 'no double-save on data-f="texting"');
        assert.equal(root.querySelector('[data-nr-count]').textContent, '1/9 filled');
        assert.equal(root.querySelector('[data-f="texting"]'), txtTa, 'no redraw on texting change');
        txtTa.value = 'hey!!';
        await txtTa.dispatch('change');
        assert.equal(root.querySelector('[data-nr-count]').textContent, '2/9 filled');

        // Pause toggle
        const enChk = root.querySelector('[data-nr-enabled]');
        enChk.checked = false;
        await enChk.dispatch('change');
        assert.equal(m.cast.bob.narrative.enabled, false);
        assert.ok(root.querySelector('[data-nr-badge="paused"]'));
        assert.equal(root.querySelector('[data-nr-tok]').textContent, '~0 tok as POV · ~0 tok present · ~0 tok phone');
        assert.ok(root.querySelector('[data-nr-empty]').textContent.includes('Paused'));
        enChk.checked = true;
        await enChk.dispatch('change');
        assert.equal(m.cast.bob.narrative.enabled, true);
        assert.equal(root.querySelector('[data-nr-badge="paused"]'), null);

        // Set as active POV & Clear POV (clears lock so auto-detection resumes; N6 preserves focus via data-focus-key="nr-pov")
        const setPovBtn = root.querySelector('[data-nr-act="set-pov"]');
        setPovBtn.focus();
        await setPovBtn.dispatch('click');
        assert.equal(m.currentPov, 'bob');
        assert.ok(root.querySelector('[data-nr-badge="pov"]'));
        assert.equal(root.querySelector('[data-ui="activePov"]').value, 'bob');
        const clrPovBtn = root.querySelector('[data-nr-act="clear-pov"]');
        assert.ok(clrPovBtn);
        assert.equal(docObj.activeElement, clrPovBtn, 'focus survives set-pov -> clear-pov draw');
        m.povLocked = true;
        await clrPovBtn.dispatch('click');
        assert.equal(m.currentPov, '');
        assert.equal(m.povLocked, false, 'clear-pov passes lock: false');
        const setPovBtn2 = root.querySelector('[data-nr-act="set-pov"]');
        assert.ok(setPovBtn2);
        assert.equal(docObj.activeElement, setPovBtn2, 'focus survives clear-pov -> set-pov draw');

        // Copy from Psychology: fills blank demeanor, keeps existing internalWorld
        m.cast.bob.narrative.internalWorld = 'Existing inner guard.';
        await root.querySelector('[data-nr-act="copy-psych"]').dispatch('click');
        assert.equal(m.cast.bob.narrative.demeanor, 'Easygoing dockhand grin.');
        assert.equal(m.cast.bob.narrative.internalWorld, 'Existing inner guard.', 'no silent overwrite of filled sibling');
        assert.equal(confirmCalls, 0);

        // Both filled -> decline keeps existing
        nextConfirm = false;
        await root.querySelector('[data-nr-act="copy-psych"]').dispatch('click');
        assert.equal(confirmCalls, 1);
        assert.equal(m.cast.bob.narrative.internalWorld, 'Existing inner guard.');

        // Both filled -> confirm overwrites
        nextConfirm = true;
        await root.querySelector('[data-nr-act="copy-psych"]').dispatch('click');
        assert.equal(confirmCalls, 2);
        assert.equal(m.cast.bob.narrative.internalWorld, 'Terrified of letting the crew down.');

        // Live handoff preview: all 5 views + spoiler/premise omission notice (0 leaks, 0 AI calls)
        IDX.api.updateNarrativeProfile('bob', {
            proseStyle: 'Short choppy harbor rhythms.',
            blindSpots: 'Never suspects Aurelia Vance of anything.',
            quirks: 'Obsessed with TOP_SECRET_ARC_PREMISE_NEVER_SHOW details.',
        });
        UINR.refreshNarrativeSection(root, 'bob', IDX.api);
        const readTab = async k => {
            const tb = root.querySelector(`[data-nr-ptab="${k}"]`);
            tb.focus();
            await tb.dispatch('click');
            assert.equal(docObj.activeElement, root.querySelector(`[data-nr-ptab="${k}"]`), `focus retained on ptab ${k}`);
            const pane = root.querySelector(`[data-nr-ppane="${k}"]`);
            assert.ok(pane, `missing preview pane ${k}`);
            assert.equal(pane.getAttribute('role'), 'tabpanel');
            return {
                text: pane.querySelector('[data-nr-pre]')?.textContent || '',
                notice: pane.querySelector('[data-nr-prev-notice]')?.textContent || '',
                raw: pane.innerHTML,
            };
        };
        const vPov = await readTab('pov');
        assert.ok(vPov.text.includes('Short choppy harbor rhythms.'));
        assert.ok(!vPov.text.includes('hey!!'), 'Txt Voice excluded from narrator POV');
        assert.ok(vPov.notice.includes('Omitted:'), 'omitted notice displayed');
        assert.ok(vPov.notice.includes('secret/spoiler'));
        assert.ok(vPov.notice.includes('locked arc premise'));
        assert.ok(!vPov.raw.includes('Aurelia Vance'));
        assert.ok(!vPov.raw.includes('TOP_SECRET_ARC_PREMISE_NEVER_SHOW'));

        const vPres = await readTab('present');
        assert.ok(vPres.text.includes('Warm gravelly laugh'));
        assert.ok(!vPres.text.includes('Short choppy harbor rhythms.'), 'POV-only excluded from present');
        assert.ok(!vPres.text.includes('Terrified of letting'), 'internalWorld excluded from present');

        const vTxt = await readTab('phoneText');
        assert.ok(vTxt.text.includes('hey!!'));
        assert.ok(!vTxt.raw.includes('Aurelia Vance'));
        assert.ok(!vTxt.raw.includes('TOP_SECRET_ARC_PREMISE_NEVER_SHOW'));

        const vCall = await readTab('phoneCall');
        assert.ok(vCall.text.includes('Warm gravelly laugh'));
        assert.ok(!vCall.text.includes('hey!!'), 'Txt Voice omitted from audio call');

        const vPub = await readTab('phonePublic');
        assert.ok(vPub.text.includes('hey!!'));
        assert.ok(!vPub.text.includes('Terrified of letting'), 'inner excluded from public');
        assert.ok(!vPub.text.includes('Short choppy harbor rhythms.'));

        // Scene-excluded character explains 0 tok in "When present" preview
        m.scene = { pins: [], excludes: ['bob'] };
        await root.querySelector('[data-nr-ptab="present"]').dispatch('click');
        assert.ok(root.querySelector('[data-nr-empty]').textContent.includes('Excluded from the current scene'));
        m.scene = { pins: [], excludes: [] };

        // Switch to pending character and click keepone -> updates injection
        m.scene = { pins: ['newbie'], excludes: [] };
        IDX.updateInjection();
        assert.ok(!IDX.state.injectionText.includes('Hesitant and polite.'));
        await root.querySelector('[data-sel="newbie"]').dispatch('click');
        await root.querySelector('[data-act="keepone"]').dispatch('click');
        assert.ok(!m.cast.newbie.pending);
        assert.ok(IDX.state.injectionText.includes('Hesitant and polite.'), 'keepone refreshed narrator injection');

        return true;
    };
    await UI.openManager('bob', { hub: 'cast', sub: 'cast', charTab: 'identity' });
    assert.equal(popups.length, 1);

    // T3/M7: Hidden-tag-only persona hides button and does not show overwrite dialog even when target is filled
    m.cast.alice.persona = { outer: '<think>secret</think>', inner: '<!-- hidden -->' };
    m.cast.alice.narrative = { enabled: true, demeanor: 'Already filled.' };
    const alHiddenPsych = assertCleanHtml(UINR.narrativeSectionHtml(m.cast.alice, m, IDX.api), 'alice-hidden-psych');
    assert.equal(alHiddenPsych.querySelector('[data-nr-act="copy-psych"]'), null);
    confirmCalls = 0;
    let hiddenCopyCalls = 0;
    const fakeBtn = makeNode('button', { 'data-nr-act': 'copy-psych' });
    await UINR.handleNarrativeClick(fakeBtn, 'alice', wrapApi({ copyPersonaToNarrative: () => { hiddenCopyCalls++; return { ok: true, changed: false }; } }));
    assert.equal(confirmCalls, 0);
    assert.equal(hiddenCopyCalls, 0);

    // Synthetic set-pov on revealed mystery fails closed
    let setPovCalled = 0;
    const revBtn = makeNode('button', { 'data-nr-act': 'set-pov' });
    await UINR.handleNarrativeClick(revBtn, 'rev', wrapApi({ setActivePov: () => { setPovCalled++; return { ok: true }; } }));
    assert.equal(setPovCalled, 0);

    // Chat switch during copy-psych confirm prevents overwrite
    m.cast.bob.narrative.internalWorld = 'Keep me';
    stCtx.callGenericPopup = async () => { IDX.state.chatEpoch++; return true; };
    await UINR.handleNarrativeClick(makeNode('button', { 'data-nr-act': 'copy-psych' }), 'bob', IDX.api);
    assert.equal(m.cast.bob.narrative.internalWorld, 'Keep me');

    // copyPersonaToNarrative passes snapshot/chatEpoch/chatId, surfaces res.warnings & res.omitted, avoids false "kept existing" (T3/T4/M7)
    const copyOpts = [];
    const beforeCopyToasts = toasts.length;
    delete m.cast.bob.narrative.internalWorld; // blank sibling omitted
    await UINR.handleNarrativeClick(makeNode('button', { 'data-nr-act': 'copy-psych' }), 'bob', wrapApi({
        copyPersonaToNarrative: (_id, opts) => {
            copyOpts.push(opts);
            return { ok: true, changed: true, copied: ['demeanor'], warnings: ['Skipped inner (spoiler).'], omitted: [{ field: 'internalWorld', reason: 'secret-leak' }] };
        },
    }));
    assert.equal(copyOpts[0].snapshot, true);
    assert.equal(copyOpts[0].chatEpoch, IDX.state.chatEpoch);
    assert.equal(copyOpts[0].chatId, m.chatId);
    const copySlice = toasts.slice(beforeCopyToasts);
    assert.ok(copySlice.some(t => t.level === 'warning' && t.msg.includes('Skipped inner (spoiler).') && t.opts?.escapeHtml === true));
    const okToast = copySlice.find(t => t.level === 'success');
    assert.ok(okToast && !okToast.msg.includes('kept existing'), `unexpected kept existing: ${okToast?.msg}`);

    // res.omitted excludes filled target from overwrite confirm and toasts even without res.warnings
    m.cast.bob.narrative.demeanor = 'Filled demeanor.';
    delete m.cast.bob.narrative.internalWorld;
    confirmCalls = 0;
    const beforeOmit = toasts.length;
    stCtx.callGenericPopup = async () => { confirmCalls++; return true; };
    await UINR.handleNarrativeClick(makeNode('button', { 'data-nr-act': 'copy-psych' }), 'bob', wrapApi({
        copyPersonaToNarrative: () => ({ ok: true, changed: false, copied: [], warnings: [], omitted: [{ field: 'demeanor', reason: 'secret-leak' }] }),
    }));
    assert.equal(confirmCalls, 0, 'omitted filled target must not prompt overwrite');
    assert.ok(toasts.slice(beforeOmit).some(t => t.level === 'warning' && t.msg.includes('Overall demeanor')));

    // Overwrite call also forwards chatEpoch/chatId; post-await hideFromMe flip suppresses toast & confirm
    const owOpts = [];
    await UINR.handleNarrativeClick(makeNode('button', { 'data-nr-act': 'copy-psych' }), 'bob', wrapApi({
        copyPersonaToNarrative: (_id, opts) => {
            owOpts.push(opts);
            return opts.overwrite ? { ok: true, changed: true, copied: ['demeanor'] } : { ok: true, changed: false, copied: [] };
        },
    }));
    assert.equal(owOpts.length, 2);
    assert.equal(owOpts[1].chatEpoch, IDX.state.chatEpoch);
    assert.equal(owOpts[1].chatId, m.chatId);

    const beforeFlip1 = toasts.length;
    confirmCalls = 0;
    const flipRes1 = await UINR.handleNarrativeClick(makeNode('button', { 'data-nr-act': 'copy-psych' }), 'bob', wrapApi({
        copyPersonaToNarrative: async () => { m.cast.bob.hideFromMe = true; return { ok: true, changed: false, warnings: ['LEAK_WARN'] }; },
    }));
    assert.equal(flipRes1, 'redraw');
    assert.equal(confirmCalls, 0);
    assert.equal(toasts.length, beforeFlip1, 'no toast after post-await mask flip');
    delete m.cast.bob.hideFromMe;

    const beforeFlip2 = toasts.length;
    const flipRes2 = await UINR.handleNarrativeClick(makeNode('button', { 'data-nr-act': 'copy-psych' }), 'bob', wrapApi({
        copyPersonaToNarrative: async (_id, opts) => {
            if (opts.overwrite) { m.cast.bob.hideFromMe = true; return { ok: true, changed: true, copied: ['demeanor'], warnings: ['LEAK_WARN2'] }; }
            return { ok: true, changed: false, copied: [] };
        },
    }));
    assert.equal(flipRes2, 'redraw');
    assert.equal(toasts.length, beforeFlip2, 'no toast after overwrite post-await mask flip');
    delete m.cast.bob.hideFromMe;

    // N1: set-pov skips redundant onSync when syncToken already advanced
    let tok = 1, syncCalls = 0;
    const spRes = await UINR.handleNarrativeClick(makeNode('button', { 'data-nr-act': 'set-pov' }), 'bob', wrapApi({
        setActivePov: () => { tok++; return { ok: true }; },
    }), { syncToken: () => tok, onSync: () => { syncCalls++; } });
    assert.equal(spRes, 'redraw');
    assert.equal(syncCalls, 0);

    // T2/M6/N2: handleNarrativeChange guards & forwards chatEpoch/chatId, handles narrative: null, <think> clear, res.ok: false, data-nr="", mismatched nrEnabled
    const updCalls = [];
    const uApi = wrapApi({ updateNarrativeProfile: (id, patch, opts) => { updCalls.push({ id, patch, opts }); return { ok: true, narrative: null }; } });
    const clrTa = makeNode('textarea', { 'data-nr': 'voice', 'data-nr-char': 'bob' });
    clrTa.value = '   ';
    assert.equal(UINR.handleNarrativeChange(clrTa, 'bob', uApi, null, { chatEpoch: IDX.state.chatEpoch - 1 }), true);
    assert.equal(UINR.handleNarrativeChange(clrTa, 'bob', uApi, null, { chatId: 'other-chat' }), true);
    assert.equal(UINR.handleNarrativeChange(makeNode('textarea', { 'data-nr': '', 'data-nr-char': 'bob' }), 'bob', uApi, null), true);
    assert.equal(UINR.handleNarrativeChange(makeNode('input', { type: 'checkbox', 'data-nr-enabled': 'alice' }), 'bob', uApi, null), true);
    assert.equal(updCalls.length, 0, 'stale/invalid calls blocked');
    assert.equal(UINR.handleNarrativeChange(clrTa, 'bob', uApi, null, { chatEpoch: IDX.state.chatEpoch, chatId: m.chatId }), 'saved');
    assert.equal(updCalls.length, 1);
    assert.equal(updCalls[0].opts.snapshot, true);
    assert.equal(updCalls[0].opts.chatEpoch, IDX.state.chatEpoch);
    assert.equal(updCalls[0].opts.chatId, m.chatId);
    assert.equal(clrTa.value, '', 'narrative: null clears textarea instead of restoring stale c.narrative');
    assert.notEqual(updCalls[0].patch.voice, undefined);

    // <think>-only & comment-only clear triggers snapshot: true; memory.chatId fallback forwarded
    const savedChatId = m.chatId;
    m.chatId = '';
    IDX.state.memory.chatId = 'mem-fallback-chat';
    for (const payload of ['<think>hidden</think>', '<!-- hidden -->']) {
        clrTa.value = payload;
        assert.equal(UINR.handleNarrativeChange(clrTa, 'bob', uApi, null), 'saved');
        const last = updCalls[updCalls.length - 1];
        assert.equal(last.opts.snapshot, true, `snapshot on ${payload}`);
        assert.equal(last.opts.chatId, 'mem-fallback-chat');
    }
    m.chatId = savedChatId;
    delete IDX.state.memory.chatId;

    // res.ok === false reverts textarea, clears data-nr-dirty, and refreshes count/preview
    const failHost = makeNode('div');
    failHost.innerHTML = UINR.narrativeSectionHtml(m.cast.bob, m, IDX.api);
    failHost.querySelector('[data-nr-prev-wrap]').open = true;
    const failTa = failHost.querySelector('[data-nr="voice"]');
    const origVoice = failTa.value;
    const failApi = wrapApi({ updateNarrativeProfile: () => ({ ok: false, error: 'Rejected' }) });
    failTa.value = 'REJECTED_DRAFT_TEXT';
    UINR.handleNarrativeInput(failTa, 'bob', failApi, failHost);
    assert.equal(failHost.querySelector('[data-nr-section]').dataset.nrDirty, '1');
    assert.ok(failHost.querySelector('[data-nr-pre]').textContent.includes('REJECTED_DRAFT_TEXT'));
    assert.equal(UINR.handleNarrativeChange(failTa, 'bob', failApi, failHost), true);
    assert.equal(failTa.value, origVoice);
    assert.equal(failHost.querySelector('[data-nr-section]').dataset.nrDirty, undefined);
    assert.ok(!failHost.querySelector('[data-nr-pre]').textContent.includes('REJECTED_DRAFT_TEXT'));
});

test('P6D.2: castToLib strips narrative on hidden/entity/cleared (incl. stale merged) and normalizes; addlib normalizes', async () => {
    const s = resetSt();
    const m = makeChat();
    m.cast.alice.narrative = { enabled: true, voice: '  Trimmed voice  ', demeanor: '   ', extra: 'drop' };
    delete m.cast.bob.narrative; // cleared in chat
    m.cast.rev.narrative = { enabled: true, voice: '   ' }; // blank -> null
    m.cast.ghost.userSet = { 'narrative:voice': 1, bio: 1 };
    m.cast.hidden_char.userSet = { 'narrative:quirks': 1, role: 1 };
    m.cast.hidden_char.bio = 'Allied with obsidian_harbor_syndicate_boss.';
    m.cast.hidden_char.persona = { outer: 'Mentions Aurelia Vance' };
    m.cast.rev_hid = {
        id: 'rev_hid', name: 'Still Hidden', kind: 'mystery',
        texting: 'REV_HID_TXT',
        bio: 'Contains rev_hid_secret_truth inside.',
        persona: { outer: 'Safe public grin.' },
        narrative: { enabled: true, voice: 'REV_HID_VOICE' },
        mystery: { hideFromMe: true, revealed: true, truth: 'rev_hid_secret_truth' },
        userSet: { 'narrative:voice': 1, handle: 1 },
    };
    s.customLibrary = {
        id: 'custom',
        name: 'Custom',
        characters: [
            { id: 'ghost', name: 'Nightcaller', texting: 'STALE_GHOST_TXT', narrative: { enabled: true, voice: 'STALE_GHOST' }, userSet: { 'narrative:lens': 1 } },
            { id: 'hidden_char', name: 'Veil', texting: 'STALE_HIDDEN_TXT', narrative: { enabled: true, voice: 'STALE_HIDDEN' } },
            { id: 'rev_hid', name: 'Still Hidden', texting: 'STALE_REV_HID_TXT', mystery: { truth: 'STALE_MYST' }, narrative: { enabled: true, voice: 'STALE_REV_HID' } },
            { id: 'corp', name: 'Harbor Corp', narrative: { enabled: true, voice: 'STALE_CORP' } },
            { id: 'bob', name: 'Bob', narrative: { enabled: true, voice: 'STALE_BOB' } },
            { id: 'rev', name: 'Former Mask', narrative: { enabled: true, voice: 'STALE_REV' } },
            { id: 'libpal', name: 'Lib Pal', kind: 'character', narrative: { voice: '  Crisp harbor accent  ', bogus: 1 } },
            { id: 'libent', name: 'Lib Ent', kind: 'entity', narrative: { voice: 'DROP_ME' } },
            { id: 'libhid', name: 'Lib Hid', kind: 'character', hideFromMe: true, texting: 'DROP_HID_TXT', narrative: { voice: 'DROP_HID' } },
            { id: 'libmhid', name: 'Lib MHid', kind: 'mystery', mystery: { hideFromMe: true, revealed: true }, texting: 'DROP_MHID_TXT', narrative: { voice: 'DROP_MHID' } },
            { id: 'libmtruthy', name: 'Lib MTruthy', kind: 'mystery', mystery: { hideFromMe: 1, revealed: false }, narrative: { voice: 'DROP_MTRUTHY' } },
            { id: 'constructor', name: 'Bad', kind: 'character', narrative: { voice: 'BAD' } },
        ],
        groups: [],
    };
    s.library = 'custom';

    stCtx.callGenericPopup = async root => {
        await root.querySelector('[data-act="castToLib"]').dispatch('click');
        const byId = Object.fromEntries(IDX.S().customLibrary.characters.map(x => [x.id, x]));
        assert.deepEqual(byId.alice.narrative, { enabled: true, voice: 'Trimmed voice' });
        assert.equal(byId.alice.texting, 'lowercase, crisp, no periods');
        for (const hidId of ['ghost', 'hidden_char', 'rev_hid']) {
            assert.equal('narrative' in byId[hidId], false, `${hidId} narrative stripped`);
            assert.equal('texting' in byId[hidId], false, `${hidId} texting stripped`);
            assert.equal(Object.keys(byId[hidId].userSet || {}).some(k => k.startsWith('narrative:')), false, `${hidId} narrative:* pins stripped`);
        }
        assert.deepEqual(byId.ghost.userSet, { bio: 1 });
        assert.deepEqual(byId.hidden_char.userSet, { role: 1 });
        assert.deepEqual(byId.rev_hid.userSet, { handle: 1 });
        assert.equal('mystery' in byId.ghost, false);
        assert.equal('mystery' in byId.rev_hid, false, 'rev_hid mystery stripped');
        assert.equal('bio' in byId.hidden_char, false, 'hidden_char spoiler bio stripped');
        assert.equal('persona' in byId.hidden_char, false, 'hidden_char secret-name persona stripped');
        assert.equal('bio' in byId.rev_hid, false, 'rev_hid own-mystery spoiler bio stripped');
        assert.equal(byId.rev_hid.persona.outer, 'Safe public grin.');
        assert.equal('narrative' in byId.corp, false, 'entity stripped');
        assert.equal(byId.corp.texting, 'Formal transit advisories.', 'non-hidden entity keeps texting');
        assert.equal('narrative' in byId.bob, false, 'cleared (undefined) removes stale merged narrative');
        assert.equal('narrative' in byId.rev, false, 'blank (null) removes stale merged narrative');
        const libText = root.querySelector('[data-libjson]').value;
        for (const leak of ['GHOST_SECRET_TXT_VOICE', 'HIDDEN_CHAR_TXT_VOICE', 'REV_HID_TXT', 'STALE_GHOST_TXT', 'STALE_HIDDEN_TXT', 'STALE_REV_HID_TXT', 'rev_hid_secret_truth']) {
            assert.ok(!libText.includes(leak), `library JSON leaked ${leak}`);
        }

        // addlib normalizes narrative, refreshes injection, strips on entity/hidden, guards BAD_KEYS & existing hidden (L6/T5)
        m.scene = { pins: ['libpal'], excludes: [] };
        await root.querySelector('[data-hub="cast"]').dispatch('click');
        const addSel = root.querySelector('[data-addlib]');
        addSel.value = 'libpal';
        await addSel.dispatch('change');
        assert.deepEqual(m.cast.libpal.narrative, { enabled: true, voice: 'Crisp harbor accent' });
        assert.ok(IDX.state.injectionText.includes('Crisp harbor accent'), 'addlib refreshed narrator injection');
        for (const lid of ['libent', 'libhid', 'libmhid', 'libmtruthy']) {
            const selEl = root.querySelector('[data-addlib]');
            selEl.value = lid;
            await selEl.dispatch('change');
            assert.equal('narrative' in m.cast[lid], false, `${lid} narrative stripped on addlib`);
        }
        assert.ok(!m.cast.libhid.texting, 'libhid texting stripped');
        assert.ok(!m.cast.libmhid.texting, 'libmhid texting stripped');
        const synSel = makeNode('select', { 'data-addlib': '' });
        root.appendChild(synSel);
        synSel.value = 'constructor';
        await synSel.dispatch('change');
        assert.equal(Object.prototype.hasOwnProperty.call(m.cast, 'constructor'), false);
        // Synthetic addlib targeting already-hidden cast member is ignored
        IDX.S().customLibrary.characters.find(x => x.id === 'hidden_char').name = 'OVERWRITTEN';
        synSel.value = 'hidden_char';
        await synSel.dispatch('change');
        assert.equal(m.cast.hidden_char.name, 'Veil');

        // keepnew accepts pending characters and refreshes narrator injection (T5)
        m.scene = { pins: ['newbie'], excludes: [] };
        IDX.updateInjection();
        assert.ok(!IDX.state.injectionText.includes('Hesitant and polite.'));
        await root.querySelector('[data-act="keepnew"]').dispatch('click');
        assert.ok(!m.cast.newbie.pending);
        assert.ok(IDX.state.injectionText.includes('Hesitant and polite.'), 'keepnew refreshed narrator injection');
        return true;
    };
    await UI.openManager(null, { hub: 'settings', sub: 'library' });
});

/* ------------------------------------------------------------------ 4. AI fill, ui-profiles, ui-propose, ui-setup */
test('P6D.2: narrative AI fill buttons, narrativeMode, double-click & alive guards, ui-profiles, ui-propose, ui-setup', async () => {
    resetSt();
    const m = makeChat();
    const host = makeNode('div');
    host.innerHTML = UINR.narrativeSectionHtml(m.cast.alice, m, IDX.api);

    // 5 fill button modes: omits explicit sources so sourcesTouched stays false (M4), sets narrativeMode, returns 'redraw' only when applied/undone (N1)
    const fillCalls = [];
    const fakeFill = async (id, _api, opt) => { fillCalls.push({ id, opt }); return { ok: true, applied: true }; };
    for (const [mode, expected] of [
        ['all', ['texting', ...NH.NARRATIVE_FIELD_KEYS]],
        ['voices', ['texting', 'voice', 'demeanor']],
        ['pov', [...NH.NARRATIVE_POV_KEYS]],
        ['texting', ['texting']],
        ['voice', ['voice']],
    ]) {
        const btn = host.querySelector(`[data-nr-fill="${mode}"]`);
        assert.ok(btn, `missing data-nr-fill="${mode}"`);
        const r = await UINR.handleNarrativeClick(btn, 'alice', IDX.api, { root: host, openFill: fakeFill });
        assert.equal(r, 'redraw');
        const last = fillCalls[fillCalls.length - 1];
        assert.deepEqual(last.opt.fields, expected);
        assert.equal(last.opt.sources, undefined, 'auto-defaulted open omits explicit sources');
        assert.equal(last.opt.narrativeMode, true);
    }
    assert.equal(await UINR.handleNarrativeClick(host.querySelector('[data-nr-fill="voice"]'), 'alice', IDX.api, { root: host, openFill: async () => null }), true);
    assert.equal(await UINR.handleNarrativeClick(host.querySelector('[data-nr-fill="voice"]'), 'alice', IDX.api, { root: host, openFill: async () => ({ ok: true, applied: false, undone: false }) }), true);
    assert.equal(await UINR.handleNarrativeClick(host.querySelector('[data-nr-fill="voice"]'), 'alice', IDX.api, { root: host, openFill: async () => ({ ok: true, applied: false, undone: true }) }), 'redraw');

    // Double-click guard (same button & sibling button) + alive guard on chat switch
    const gate = deferred();
    let gateCalls = 0;
    const allBtn = host.querySelector('[data-nr-fill="all"]');
    const povBtn = host.querySelector('[data-nr-fill="pov"]');
    const p1 = UINR.handleNarrativeClick(allBtn, 'alice', IDX.api, {
        root: host,
        openFill: async () => { gateCalls++; await gate.promise; return { ok: true }; },
    });
    await UINR.handleNarrativeClick(allBtn, 'alice', IDX.api, { root: host, openFill: async () => { gateCalls++; } });
    await UINR.handleNarrativeClick(povBtn, 'alice', IDX.api, { root: host, openFill: async () => { gateCalls++; } });
    IDX.state.chatEpoch++; // simulate chat switch while popup open
    gate.resolve();
    const resAfterSwitch = await p1;
    assert.equal(gateCalls, 1, 'double-click and sibling click blocked while busy');
    assert.equal(allBtn.disabled, false, 'button re-enabled in finally');
    assert.equal(resAfterSwitch, true, 'must not request redraw after chat switch');

    // openFillPopup via openAiPropose: 36 ALL_FILL_FIELDS (FILL_FIELDS === 28), narrative unchecked by default
    const runCalls = [];
    const propApi = wrapApi({
        propose: Object.assign({}, IDX.api.propose, {
            run: async (kind, opts) => {
                runCalls.push({ kind, opts });
                const sel = new Set(opts.sources || ['card', 'persona', 'lore', 'world', 'messages']);
                return {
                    ok: true,
                    sources: AIP.PROPOSE_SOURCES.map(d => ({ id: d.id, label: d.label, available: true, count: 1, tokens: 10, selected: sel.has(d.id) })),
                    estimate: { inputTokens: 100, outputTokens: 200, totalTokens: 300, tier: 'standard' },
                    proposal: AIP.normalizeProposal({ kind, items: [] }),
                };
            },
        }),
    });
    assert.equal(PROF.FILL_FIELDS.length, 28);
    assert.equal(PROF.ALL_FILL_FIELDS.length, 36);
    stCtx.callGenericPopup = async box => {
        await flush();
        assertCleanTree(box, 'openFillPopup-alice');
        assert.equal(box.querySelectorAll('[data-prop-field]').length, 36);
        for (const k of NH.NARRATIVE_FIELD_KEYS) {
            assert.equal(box.querySelector(`[data-prop-field="${k}"]`).checked, false, `${k} unchecked on generic fill`);
        }
        assert.ok(box.querySelector('[data-prop-ff="narrative"]'));
        return false;
    };
    await UIPROF.openFillPopup('alice', propApi);
    assert.equal(runCalls[runCalls.length - 1].opts.narrativeMode, undefined, 'narrativeMode omitted on generic fill');

    // Per-field texting with narrativeMode: true forwards through openAiPropose -> propose.run
    runCalls.length = 0;
    stCtx.callGenericPopup = async box => {
        await flush();
        const checkedSrcs = box.querySelectorAll('[data-prop-src]:checked').map(x => x.dataset.propSrc).sort();
        assert.deepEqual(checkedSrcs, ['card', 'lore', 'tags', 'world']);
        assert.ok(box.querySelector('h3').textContent.includes('Custom Txt'));
        return false;
    };
    await UIPROF.openFillPopup('alice', propApi, {
        fields: ['texting'],
        sources: ['card', 'lore', 'world', 'tags'],
        narrativeMode: true,
        title: 'Custom Txt',
        subtitle: 'Custom subtitle',
    });
    assert.equal(runCalls[0].opts.narrativeMode, true);
    assert.deepEqual(runCalls[0].opts.fields, ['texting']);
    assert.deepEqual(runCalls[0].opts.sources, ['card', 'lore', 'world', 'tags']);

    // Entity excludes narrative fields (28 shown, All selects 28, no Narrative button, synthetic narrative preserves fields - N6)
    stCtx.callGenericPopup = async box => {
        await flush();
        assert.equal(box.querySelectorAll('[data-prop-field]').length, 28);
        assert.equal(box.querySelector('[data-prop-ff="narrative"]'), null);
        await box.querySelector('[data-prop-ff="all"]').dispatch('click');
        assert.equal(box.querySelectorAll('[data-prop-field]:checked').length, 28);
        const synBtn = makeNode('button', { 'data-prop-ff': 'narrative' });
        box.appendChild(synBtn);
        await synBtn.dispatch('click');
        assert.equal(box.querySelectorAll('[data-prop-field]:checked').length, 28, 'synthetic narrative ignored when !includeNarrative');
        return false;
    };
    await UIPROF.openFillPopup('corp', propApi);

    // Masked profiles reject narrative-only or narrativeMode: true with 0 AI calls
    runCalls.length = 0;
    assert.equal(await UIPROF.openFillPopup('corp', propApi, { fields: ['voice'] }), null);
    assert.equal(await UIPROF.openFillPopup('ghost', propApi, { fields: ['texting'], narrativeMode: true }), null);
    assert.equal(await UIPROF.openFillPopup('unrev', propApi, { fields: ['texting'], narrativeMode: true }), null);
    assert.equal(runCalls.length, 0);

    // Legacy branch honors opt.sources (subset and []), opt.title, opt.subtitle, and narrativeMode
    const legCalls = [];
    const legApi = wrapApi({
        fillProfile: async (id, opts) => { legCalls.push({ id, opts }); return null; },
    });
    stCtx.callGenericPopup = async box => {
        assertCleanTree(box, 'legacy-fill-alice');
        assert.equal(box.querySelectorAll('[data-fld]').length, 36);
        const checked = box.querySelectorAll('[data-src]:checked').map(x => x.dataset.src).sort();
        assert.deepEqual(checked, ['lore', 'tags']);
        assert.ok(box.querySelector('h3').textContent.includes('Legacy Voice'));
        return true;
    };
    await UIPROF.openFillPopup('alice', legApi, {
        fields: ['texting'],
        sources: ['lore', 'tags'],
        narrativeMode: true,
        title: 'Legacy Voice',
        subtitle: 'Sub',
    });
    assert.equal(legCalls[0].opts.narrativeMode, true);
    assert.equal(legCalls[0].opts.sources.lore, true);
    assert.equal(legCalls[0].opts.sources.card, false);

    // Legacy sources: [] unchecks all sources (T5)
    stCtx.callGenericPopup = async box => {
        assertCleanTree(box, 'legacy-fill-empty-src');
        assert.equal(box.querySelectorAll('[data-src]:checked').length, 0);
        return true;
    };
    await UIPROF.openFillPopup('alice', legApi, { fields: ['bio'], sources: [] });
    assert.ok(Object.values(legCalls[1].opts.sources).every(v => v === false));

    // Legacy entity shows only 28 fields
    stCtx.callGenericPopup = async box => {
        assert.equal(box.querySelectorAll('[data-fld]').length, 28);
        return false;
    };
    await UIPROF.openFillPopup('corp', legApi);

    // reviewFill reads c.narrative[k] (not c[k]) and renders proposal.warnings escaped
    m.cast.alice.voice = 'WRONG_TOP_LEVEL_VOICE';
    m.cast.alice.narrative = { enabled: true, voice: 'RIGHT_NESTED_VOICE' };
    let revHtml = '';
    stCtx.callGenericPopup = async box => { revHtml = box.innerHTML; return false; };
    await UIPROF.reviewFill('alice', {
        fields: { voice: 'New crisp voice.' },
        warnings: ['Omitted blindSpots <script>alert(1)</script><img src=x onerror=alert(2)>'],
    }, wrapApi({ applyProfile: async () => 1 }));
    const revNode = assertCleanHtml(revHtml, 'reviewFill-narrative');
    assert.ok(revHtml.includes('RIGHT_NESTED_VOICE'), 'reads c.narrative.voice');
    assert.ok(!revHtml.includes('WRONG_TOP_LEVEL_VOICE'), 'does not read c.voice');
    assert.ok(revHtml.includes('Spoken voice &amp; dialogue style'));
    assert.ok(revNode.querySelector('[data-prop-warnings]').textContent.includes('Omitted blindSpots'));
    assert.equal(revNode.querySelectorAll('img').length, 0);

    // batchProfiles: data-prop-ff="narrative" defaults sources, core/none restore baseSelectedSources without wiping on toggle (M3/T1)
    const waitEst = () => new Promise(r => setTimeout(r, 220));
    runCalls.length = 0;
    stCtx.callGenericPopup = async box => {
        await flush();
        await box.querySelector('[data-prop-ff="narrative"]').dispatch('click');
        const checkedFields = box.querySelectorAll('[data-prop-field]:checked').map(x => x.dataset.propField);
        assert.deepEqual(checkedFields, ['texting', ...NH.NARRATIVE_FIELD_KEYS]);
        const checkedSrcs = box.querySelectorAll('[data-prop-src]:checked').map(x => x.dataset.propSrc).sort();
        assert.deepEqual(checkedSrcs, ['card', 'lore', 'tags', 'world']);
        await waitEst();
        await flush();
        // Switch to none after narrative estimate resolved -> restores baseSelectedSources
        await box.querySelector('[data-prop-ff="none"]').dispatch('click');
        assert.deepEqual(box.querySelectorAll('[data-prop-src]:checked').map(x => x.dataset.propSrc).sort(), ['card', 'lore', 'messages', 'persona', 'world']);
        await box.querySelector('[data-prop-ff="all"]').dispatch('click');
        assert.equal(box.querySelectorAll('[data-prop-field]:checked').length, 36);
        await box.querySelector('[data-prop-ff="core"]').dispatch('click');
        // Immediately toggle tags (before 180ms) -> other base sources must NOT be wiped
        const tagChk = box.querySelector('[data-prop-src="tags"]');
        tagChk.checked = true;
        await tagChk.dispatch('change');
        await waitEst();
        await flush();
        const lastSrcs = runCalls[runCalls.length - 1].opts.sources.slice().sort();
        assert.deepEqual(lastSrcs, ['card', 'lore', 'messages', 'persona', 'tags', 'world']);
        await box.querySelector('[data-prop-ff="narrative"]').dispatch('click');
        assert.deepEqual(box.querySelectorAll('[data-prop-src]:checked').map(x => x.dataset.propSrc).sort(), ['card', 'lore', 'messages', 'persona', 'tags', 'world'], 'explicit source override kept');
        return false;
    };
    await UIPROP.openAiPropose(propApi, 'batchProfiles', { title: 'Batch' });

    // ui-setup: data-prop-ff="narrative", "all", untoggle/none, and manual source override (M3/T1)
    runCalls.length = 0;
    stCtx.callGenericPopup = async box => {
        await flush();
        await box.querySelector('[data-su-step="cast"]').dispatch('click');
        await box.querySelector('[data-su-csub="profiles"]').dispatch('click');
        await flush();
        await box.querySelector('[data-su-scope] [data-prop-ff="narrative"]').dispatch('click');
        const nf = box.querySelectorAll('[data-su-scope] [data-prop-field]:checked').map(x => x.dataset.propField);
        assert.deepEqual(nf, ['texting', ...NH.NARRATIVE_FIELD_KEYS]);
        const ns = box.querySelectorAll('[data-su-sources] [data-prop-src]:checked').map(x => x.dataset.propSrc).sort();
        assert.deepEqual(ns, ['card', 'lore', 'tags', 'world']);
        await waitEst();
        await flush();
        await box.querySelector('[data-su-scope] [data-prop-ff="none"]').dispatch('click');
        assert.deepEqual(box.querySelectorAll('[data-su-sources] [data-prop-src]:checked').map(x => x.dataset.propSrc).sort(), ['card', 'lore', 'messages', 'persona', 'world']);
        // Toggle a source while on none, then pick core -> preserves all other sources
        const pChk = box.querySelector('[data-su-sources] [data-prop-src="persona"]');
        pChk.checked = false;
        await pChk.dispatch('change');
        await box.querySelector('[data-su-scope] [data-prop-ff="core"]').dispatch('click');
        await waitEst();
        await flush();
        assert.deepEqual(runCalls[runCalls.length - 1].opts.sources.slice().sort(), ['card', 'lore', 'messages', 'world']);
        await box.querySelector('[data-su-scope] [data-prop-ff="all"]').dispatch('click');
        assert.equal(box.querySelectorAll('[data-su-scope] [data-prop-field]:checked').length, 36);
        assert.deepEqual(box.querySelectorAll('[data-su-sources] [data-prop-src]:checked').map(x => x.dataset.propSrc).sort(), ['card', 'lore', 'messages', 'world']);
        return false;
    };
    await UISETUP.openStorySetup(propApi);
});

/* ------------------------------------------------------------------ 5. Settings, Studio catalog & Cost Center */
test('P6D.2: ui-settings 13 povHandoff controls, clamping, reset, scopes, partial sync, and SETTINGS_CATALOG', async () => {
    const s = resetSt();
    const m = makeChat();
    const drawerIds = assertCleanHtml(SETUI.drawerHtml(s, IDX.api), 'drawer')._ids;

    for (const hasChat of [true, false]) {
        IDX.state.memory.mem = hasChat ? m : null;
        const html = SETUI.styleNarratorHtml(IDX.S(), IDX.api, { simple: false, openMap: new Map(), hasChat });
        const node = assertCleanHtml(html, `style(hasChat=${hasChat})`, drawerIds);
        const card = node.querySelector('[data-nr-settings]');
        assert.ok(card);
        assert.ok(card.textContent.includes('independently'));
        assert.ok(card.textContent.includes('0 extra AI calls'));
        assert.ok(card.textContent.includes('0 tokens when blank'));
        const adv = card.querySelector('[data-dkey="narrator-pov-adv"]');
        assert.ok(adv);
        assert.equal(adv.open, false, 'advanced group starts collapsed');
        assert.equal(adv.querySelectorAll('[data-s]').length, 7);
        assert.equal(card.querySelectorAll('[data-s]').length, 13);
        for (const p of ALL_POV_KEYS) {
            const ctrl = card.querySelector(`[data-s="${p}"]`);
            assert.ok(ctrl, `missing control ${p}`);
            const rst = card.querySelector(`[data-sreset="${p}"]`);
            assert.ok(rst, `missing data-sreset for ${p}`);
            const wrap = ctrl.closest('.phx-fld, .phx-chk');
            assert.ok(wrap && wrap.querySelector('[data-tip-wrap]'), `missing tip() for ${p}`);

            // SETTINGS_CATALOG reachability
            const entry = STUDIO.SETTINGS_CATALOG.find(x => x.path === p);
            assert.ok(entry, `SETTINGS_CATALOG missing ${p}`);
            assert.equal(entry.hub, 'settings');
            assert.equal(entry.sub, 'style');
            assert.equal(entry.globalSub, 'style');
            const hits = STUDIO.searchStudio(p, IDX.api, { hasChat });
            const hit = hits.find(h => h.path === p);
            assert.ok(hit, `searchStudio(hasChat=${hasChat}) missing ${p}`);
            assert.ok(node.querySelector(hit.selector), `selector ${hit.selector} did not match`);
        }
    }

    // Clamping, updateInjection, redrawBudget, reset, global & chat scope
    IDX.state.memory.mem = m;
    IDX.state.settingsScope = 'global';
    let injCalls = 0, budCalls = 0;
    const wApi = wrapApi({
        updateInjection: opts => { injCalls++; return IDX.api.updateInjection(opts); },
        redrawBudget: () => { budCalls++; },
    });
    const wrap = makeNode('div');
    wrap.innerHTML = SETUI.styleNarratorHtml(wApi.S(), wApi, { simple: false, openMap: new Map(), hasChat: true });
    SETUI.bindSettingsEvents(wrap, wApi, { onSync: () => SETUI.syncSettingsContainer(wrap, wApi) });

    const setNum = async (path, val) => {
        const el = wrap.querySelector(`[data-s="${path}"]`);
        el.value = String(val);
        await el.dispatch('change');
        return el;
    };
    // maxPresent = 0 (not falsy!), -3 -> 0, 99 -> 8
    const mp = await setNum('narrator.povHandoff.maxPresent', 0);
    assert.strictEqual(IDX.S().narrator.povHandoff.maxPresent, 0);
    assert.equal(mp.value, '0');
    assert.ok(injCalls >= 1 && budCalls >= 1);
    assert.equal(wrap.querySelector('[data-dkey="narrator-pov-adv"] [data-adv-changed]').dataset.advChanged, '1');
    await setNum('narrator.povHandoff.maxPresent', -3);
    assert.strictEqual(IDX.S().narrator.povHandoff.maxPresent, 0);
    assert.equal(mp.value, '0');
    await setNum('narrator.povHandoff.maxPresent', 99);
    assert.strictEqual(IDX.S().narrator.povHandoff.maxPresent, 8);
    // Blank restores saved value (never coerces to 0)
    await setNum('narrator.povHandoff.maxPresent', '');
    assert.strictEqual(IDX.S().narrator.povHandoff.maxPresent, 8);
    assert.equal(mp.value, '8');

    // maxTokens 80..1200, phoneCommsMaxTokens 60..900, phoneCommsMaxChars 1..10
    await setNum('narrator.povHandoff.maxTokens', 10);
    assert.strictEqual(IDX.S().narrator.povHandoff.maxTokens, 80);
    await setNum('narrator.povHandoff.maxTokens', 5000);
    assert.strictEqual(IDX.S().narrator.povHandoff.maxTokens, 1200);
    await setNum('narrator.povHandoff.phoneCommsMaxTokens', 5);
    assert.strictEqual(IDX.S().narrator.povHandoff.phoneCommsMaxTokens, 60);
    await setNum('narrator.povHandoff.phoneCommsMaxTokens', 2000);
    assert.strictEqual(IDX.S().narrator.povHandoff.phoneCommsMaxTokens, 900);
    await setNum('narrator.povHandoff.phoneCommsMaxChars', 0);
    assert.strictEqual(IDX.S().narrator.povHandoff.phoneCommsMaxChars, 1);
    await setNum('narrator.povHandoff.phoneCommsMaxChars', 42);
    assert.strictEqual(IDX.S().narrator.povHandoff.phoneCommsMaxChars, 10);

    // Invalid tier rejected & restored
    const tierEl = wrap.querySelector('[data-s="narrator.povHandoff.tier"]');
    tierEl.value = 'world';
    await tierEl.dispatch('change');
    assert.equal(IDX.S().narrator.povHandoff.tier, 'world');
    tierEl.value = 'bogus';
    await tierEl.dispatch('change');
    assert.equal(IDX.S().narrator.povHandoff.tier, 'world');
    assert.equal(tierEl.value, 'world');

    // data-sreset calls updateInjection & restores default
    const injBeforeReset = injCalls;
    await wrap.querySelector('[data-sreset="narrator.povHandoff.maxTokens"]').dispatch('click');
    assert.strictEqual(IDX.S().narrator.povHandoff.maxTokens, 320);
    assert.ok(injCalls > injBeforeReset);

    // Chat-scope override & reset clears override when global matches default
    IDX.state.settingsScope = 'chat';
    await setNum('narrator.povHandoff.maxTokens', 500);
    assert.strictEqual(m.settingsOverride.narrator.povHandoff.maxTokens, 500);
    assert.strictEqual(IDX.rawSettings().narrator.povHandoff.maxTokens, 320);
    await wrap.querySelector('[data-sreset="narrator.povHandoff.maxTokens"]').dispatch('click');
    assert.equal(IDX.isOverridden('narrator.povHandoff.maxTokens'), false);
    assert.strictEqual(IDX.S().narrator.povHandoff.maxTokens, 320);

    // Partial/missing s.narrator.povHandoff syncSettingsContainer
    IDX.state.settingsScope = 'global';
    const raw = IDX.rawSettings();
    delete raw.narrator.povHandoff;
    const ccBox = makeNode('div');
    ccBox.innerHTML = '<input type="checkbox" data-cc-set="narrator.povHandoff.enabled"><input type="number" data-cc-set="narrator.povHandoff.maxTokens">';
    SETUI.syncSettingsContainer(wrap, wApi);
    SETUI.syncSettingsContainer(ccBox, wApi);
    assert.equal(wrap.querySelector('[data-s="narrator.povHandoff.enabled"]').checked, true);
    assert.equal(wrap.querySelector('[data-s="narrator.povHandoff.phoneComms"]').checked, true);
    assert.equal(wrap.querySelector('[data-s="narrator.povHandoff.maxPresent"]').value, '4');
    assert.equal(wrap.querySelector('[data-s="narrator.povHandoff.tier"]').value, 'now');
    assert.equal(ccBox.querySelector('[data-cc-set="narrator.povHandoff.enabled"]').checked, true);
    assert.equal(ccBox.querySelector('[data-cc-set="narrator.povHandoff.maxTokens"]').value, '320');
    raw.narrator.povHandoff = { maxPresent: 0 };
    SETUI.syncSettingsContainer(wrap, wApi);
    assert.equal(wrap.querySelector('[data-s="narrator.povHandoff.maxPresent"]').value, '0');
    assert.equal(wrap.querySelector('[data-s="narrator.povHandoff.enabled"]').checked, true);
});

test('P6D.2: Cost Center narrative row toggle, maxTokens clamping, no-chat scope, and renderInspect', async () => {
    resetSt();
    const m = makeChat();
    m.currentPov = 'bob';
    m.cast.bob.narrative = {
        enabled: true,
        voice: 'Steady dockside baritone.',
        blindSpots: 'Mentions Aurelia Vance secretly.',
    };
    IDX.updateInjection();

    const host = makeNode('div');
    UIBUD.renderCostCenterTab(host, IDX.api, { costSub: 'inject' });
    const tog = host.querySelector('[data-cc-set="narrator.povHandoff.enabled"]');
    const cap = host.querySelector('[data-cc-set="narrator.povHandoff.maxTokens"]');
    assert.ok(tog && cap);
    assert.equal(tog.checked, true);

    // Clamp maxTokens 80..1200
    cap.value = '25';
    await cap.dispatch('change');
    assert.strictEqual(IDX.S().narrator.povHandoff.maxTokens, 80);
    const cap2 = host.querySelector('[data-cc-set="narrator.povHandoff.maxTokens"]');
    cap2.value = '9999';
    await cap2.dispatch('change');
    assert.strictEqual(IDX.S().narrator.povHandoff.maxTokens, 1200);

    // Toggle off -> removes narrative injection block; toggle on -> restores
    const tog2 = host.querySelector('[data-cc-set="narrator.povHandoff.enabled"]');
    tog2.checked = false;
    await tog2.dispatch('change');
    assert.equal(IDX.state.injectionBlocks.some(b => b.key === 'narrative'), false);
    const tog3 = host.querySelector('[data-cc-set="narrator.povHandoff.enabled"]');
    tog3.checked = true;
    await tog3.dispatch('change');
    assert.equal(IDX.state.injectionBlocks.some(b => b.key === 'narrative'), true);

    // renderInspect displays narrative block text (not redacted placeholder) and no leaked secret
    await host.querySelector('[data-cc-sub="inspect"]').dispatch('click');
    const det = host.querySelector('[data-dkey="cc-inj-narrative"]');
    assert.ok(det);
    assert.ok(det.querySelector('summary b').textContent === 'narrative');
    assert.ok(det.querySelector('summary').textContent.includes('Narrative voice & POV handoff'));
    const pre = det.querySelector('pre').textContent;
    assert.ok(pre.includes('Steady dockside baritone.'));
    assert.ok(!pre.includes('[redacted — contains a hidden mystery]'));
    assert.ok(!pre.includes('Aurelia Vance'));

    // Global / no-chat scope
    IDX.state.memory.mem = null;
    IDX.state.settingsScope = 'global';
    const ncHost = makeNode('div');
    UIBUD.renderCostCenterTab(ncHost, IDX.api, { costSub: 'inject' });
    const ncCap = ncHost.querySelector('[data-cc-set="narrator.povHandoff.maxTokens"]');
    ncCap.value = '50';
    await ncCap.dispatch('change');
    assert.strictEqual(IDX.S().narrator.povHandoff.maxTokens, 80);
});

/* ------------------------------------------------------------------ 6. ui-assist.js */
test('P6D.2: ui-assist forwards charId & field on all 4 calls, persists on change, and skips masked/hidden', async () => {
    resetSt();
    const m = makeChat();
    const calls = [];
    const aApi = wrapApi({
        assistField: async opts => {
            calls.push(opts);
            if (opts.estimateOnly) return { inputTokens: 40, outputTokens: 60, totalTokens: 100 };
            if (opts.mode === 'suggest') return ['Option A crisp.', 'Option B dry.'];
            if (opts.picks) return 'Combined crisp and dry.';
            return 'Generated measured cadence.';
        },
    });

    const host = makeNode('div');
    host.innerHTML = UINR.narrativeSectionHtml(m.cast.bob, m, aApi)
        + '<label>Bio <textarea class="text_pole" data-f="bio"></textarea></label>';
    host.addEventListener('input', e => UINR.handleNarrativeInput(e.target, 'bob', aApi, host));
    host.addEventListener('change', e => UINR.handleNarrativeChange(e.target, 'bob', aApi, host));
    UIASSIST.enhanceAssist(host, aApi);
    assertCleanTree(host, 'assisted-narrative');

    // 1. generate on data-nr="voice" persists via updateNarrativeProfile and updates N/9
    const voiceFld = host.querySelector('[data-nr="voice"]').closest('.phx-fld');
    await voiceFld.querySelector('[data-ai="generate"]').dispatch('click');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].charId, 'bob');
    assert.equal(calls[0].field, 'voice');
    assert.equal(m.cast.bob.narrative.voice, 'Generated measured cadence.');
    assert.equal(m.cast.bob.userSet['narrative:voice'], 1);
    assert.equal(host.querySelector('[data-nr-count]').textContent, '2/9 filled');

    // 2-4. suggest (estimateOnly + data-go + multi-pick combine) on data-f="texting"
    calls.length = 0;
    stCtx.callGenericPopup = async box => {
        await flush();
        await box.querySelector('[data-go]').dispatch('click');
        await flush();
        box.querySelector('[data-pick="1"]').checked = true; // 2 picks -> combine call
        return true;
    };
    const txtFld = host.querySelector('[data-f="texting"]').closest('.phx-fld');
    await txtFld.querySelector('[data-ai="suggest"]').dispatch('click');
    assert.equal(calls.length, 3);
    for (const c of calls) {
        assert.equal(c.charId, 'bob');
        assert.equal(c.field, 'texting');
    }
    assert.equal(calls[0].estimateOnly, true);
    assert.equal(calls[1].mode, 'suggest');
    assert.equal(calls[2].mode, 'generate');
    assert.equal(calls[2].picks.length, 2);

    // Unrelated field does not get charId/field
    calls.length = 0;
    const bioBar = host.children[host.children.length - 1];
    await bioBar.querySelector('[data-ai="generate"]').dispatch('click');
    assert.equal('charId' in calls[0], false);
    assert.equal('field' in calls[0], false);

    // Character flipped to hideFromMe after enhanceAssist -> click fails closed (0 AI calls)
    calls.length = 0;
    m.cast.bob.hideFromMe = true;
    await voiceFld.querySelector('[data-ai="generate"]').dispatch('click');
    assert.equal(calls.length, 0);

    // Skips masked, data-no-assist, hideFromMe, hidden mystery, unrevealed mystery, entity data-nr, BAD_KEYS, missing char
    const blockedHost = makeNode('div');
    blockedHost.innerHTML = [
        '<div data-nr-masked="1"><textarea class="text_pole" data-nr="voice" data-nr-char="alice"></textarea></div>',
        '<textarea class="text_pole" data-nr="voice" data-nr-char="alice" data-no-assist="1"></textarea>',
        '<textarea class="text_pole" data-nr="voice" data-nr-char="hidden_char"></textarea>',
        '<textarea class="text_pole" data-nr="voice" data-nr-char="ghost"></textarea>',
        '<textarea class="text_pole" data-f="texting" data-nr-char="ghost"></textarea>',
        '<textarea class="text_pole" data-f="texting" data-nr-char="unrev"></textarea>',
        '<textarea class="text_pole" data-nr="voice" data-nr-char="corp"></textarea>',
        '<textarea class="text_pole" data-nr="voice" data-nr-char="__proto__"></textarea>',
        '<textarea class="text_pole" data-nr="voice" data-nr-char="missing_id"></textarea>',
    ].join('');
    UIASSIST.enhanceAssist(blockedHost, aApi);
    assert.equal(blockedHost.querySelectorAll('.phx-aibar').length, 0, 'all masked/blocked textareas skipped');
    assert.equal(calls.length, 0);
});

/* ------------------------------------------------------------------ 7. H3 / M3 / M4 / T1 / T5 */
test('P6D.2: H3 masking in openFillPopup/reviewFill/openAiPropose & M4 BunnyMo default sources', async () => {
    const s = resetSt();
    const m = makeChat();
    m.cast.rev_hid = {
        id: 'rev_hid', name: 'Still Hidden', kind: 'mystery',
        texting: 'REV_HID_TXT', narrative: { enabled: true, voice: 'REV_HID_VOICE' },
        mystery: { hideFromMe: true, revealed: true },
    };
    const waitEst = () => new Promise(r => setTimeout(r, 220));

    // visibleCastList excludes ghost, hidden_char, and rev_hid, keeping normal/entity/unrev/rev
    const visIds = UIPROP.visibleCastList(IDX.api).map(([id]) => id);
    for (const hid of ['ghost', 'hidden_char', 'rev_hid']) assert.equal(visIds.includes(hid), false, `visibleCastList excluded ${hid}`);
    for (const okId of ['alice', 'bob', 'corp', 'unrev', 'rev']) assert.equal(visIds.includes(okId), true, `visibleCastList kept ${okId}`);

    const runCalls = [];
    let nextRunProposal = null;
    let onRun = null;
    const propApi = wrapApi({
        propose: Object.assign({}, IDX.api.propose, {
            run: async (kind, opts) => {
                runCalls.push({ kind, opts: Object.assign({}, opts) });
                if (!opts.estimateOnly && typeof onRun === 'function') await onRun(kind, opts);
                const sel = new Set(opts.sources || ['card', 'persona', 'lore', 'world', 'messages']);
                return {
                    ok: true,
                    sources: AIP.PROPOSE_SOURCES.map(d => ({ id: d.id, label: d.label, available: true, count: 1, tokens: 10, selected: sel.has(d.id) })),
                    estimate: { inputTokens: 80, outputTokens: 120, totalTokens: 200, tier: 'standard' },
                    proposal: nextRunProposal || AIP.normalizeProposal({ kind, items: [] }),
                };
            },
        }),
    });

    // Generic openFillPopup on hidden_char & rev_hid strips narrative AND texting (27 fields); unrev keeps texting (28)
    for (const hid of ['hidden_char', 'rev_hid', 'ghost']) {
        stCtx.callGenericPopup = async box => {
            await flush();
            assertCleanTree(box, `fill-${hid}`);
            assert.equal(box.querySelectorAll('[data-prop-field]').length, 27, `${hid}: 27 fields`);
            assert.equal(box.querySelector('[data-prop-field="texting"]'), null, `${hid}: no texting`);
            assert.equal(box.querySelector('[data-prop-ff="narrative"]'), null, `${hid}: no narrative btn`);
            await box.querySelector('[data-prop-ff="core"]').dispatch('click');
            assert.equal(box.querySelectorAll('[data-prop-field]:checked').some(x => x.dataset.propField === 'texting'), false);
            return false;
        };
        await UIPROF.openFillPopup(hid, propApi);
        assert.equal(await UIPROF.openFillPopup(hid, propApi, { fields: ['texting'] }), null);
        assert.equal(await UIPROF.openFillPopup(hid, propApi, { fields: ['texting'], narrativeMode: true }), null);
    }
    stCtx.callGenericPopup = async box => {
        await flush();
        assert.equal(box.querySelectorAll('[data-prop-field]').length, 28, 'unrev keeps texting');
        assert.ok(box.querySelector('[data-prop-field="texting"]'));
        return false;
    };
    await UIPROF.openFillPopup('unrev', propApi);

    // openAiPropose profileFill fails closed on missing / __proto__ / unknown tid and blocks direct narrativeMode on masked
    for (const badTid of [undefined, '__proto__', 'no_such_char']) {
        stCtx.callGenericPopup = async box => {
            await flush();
            assert.equal(box.querySelectorAll('[data-prop-field]').length, 27, `badTid=${badTid}`);
            assert.equal(box.querySelector('[data-prop-field="texting"]'), null);
            assert.equal(box.querySelector('[data-prop-ff="narrative"]'), null);
            return false;
        };
        await UIPROP.openAiPropose(propApi, 'profileFill', badTid === undefined ? {} : { id: badTid });
    }
    let popupOpened = false;
    stCtx.callGenericPopup = async () => { popupOpened = true; return false; };
    const blockedDirect = await UIPROP.openAiPropose(propApi, 'profileFill', { id: 'hidden_char', fields: ['texting'], narrativeMode: true });
    assert.equal(blockedDirect.aborted, true);
    assert.equal(popupOpened, false);

    // reviewFill with res.proposal filters NARRATIVE_KEY_SET & texting on hidden_char/rev_hid, merges res.warnings, and returns null when empty
    for (const [hid, leak] of [['hidden_char', 'HIDDEN_CHAR_TXT_VOICE'], ['rev_hid', 'REV_HID_TXT']]) {
        const prop = AIP.normalizeProposal({
            kind: 'profileFill',
            items: [
                { id: 'bio', key: 'bio', label: 'Bio', type: 'textarea', now: '', proposed: 'Safe bio.', checked: true, meta: { charId: hid } },
                { id: 'texting', key: 'texting', label: 'Txt Voice', type: 'textarea', now: leak, proposed: 'LEAK_PROP_TXT', checked: true, meta: { charId: hid } },
                { id: 'voice', key: 'voice', label: 'Voice', type: 'textarea', now: '', proposed: 'LEAK_PROP_VOICE', checked: true, meta: { charId: hid } },
            ],
        });
        let seenHtml = '';
        stCtx.callGenericPopup = async box => { seenHtml = box.innerHTML; return false; };
        await UIPROF.reviewFill(hid, { proposal: prop, warnings: ['Merged warn.'] }, propApi);
        assert.ok(seenHtml.includes('Safe bio.'));
        assert.ok(seenHtml.includes('Merged warn.'));
        assert.ok(!seenHtml.includes(leak));
        assert.ok(!seenHtml.includes('LEAK_PROP_TXT'));
        assert.ok(!seenHtml.includes('LEAK_PROP_VOICE'));

        // All items stripped -> returns null and toasts without opening popup
        popupOpened = false;
        const t0 = toasts.length;
        stCtx.callGenericPopup = async () => { popupOpened = true; return false; };
        const onlyMasked = AIP.normalizeProposal({
            kind: 'profileFill',
            items: [{ id: 'texting', key: 'texting', type: 'textarea', proposed: 'NOPE', meta: { charId: hid } }],
        });
        assert.equal(await UIPROF.reviewFill(hid, { proposal: onlyMasked }, propApi), null);
        assert.equal(popupOpened, false);
        assert.ok(toasts.slice(t0).some(t => t.msg.includes('nothing to add')));

        // Legacy res.fields also strips texting on hidden_char/rev_hid
        let legHtml = '';
        stCtx.callGenericPopup = async box => { legHtml = box.innerHTML; return false; };
        await UIPROF.reviewFill(hid, { fields: { bio: 'Public note', texting: 'NO_TXT', voice: 'NO_V' } }, wrapApi({ applyProfile: async () => 1 }));
        assert.ok(legHtml.includes('Public note'));
        assert.ok(!legHtml.includes(leak) && !legHtml.includes('NO_TXT') && !legHtml.includes('NO_V'));
    }

    // Warnings-only empty-keys (both res.fields and res.proposal)
    const tw0 = toasts.length;
    assert.equal(await UIPROF.reviewFill('alice', { fields: {}, warnings: ['Only warning A.'] }, propApi), null);
    assert.equal(await UIPROF.reviewFill('alice', { proposal: AIP.normalizeProposal({ kind: 'profileFill', items: [] }), warnings: ['Only warning B.'] }, propApi), null);
    assert.ok(toasts.slice(tw0).some(t => t.level === 'warning' && t.msg.includes('Only warning A.')));
    assert.ok(toasts.slice(tw0).some(t => t.level === 'warning' && t.msg.includes('Only warning B.')));

    // Legacy reviewFill apply: skips applyProfile when flipped hidden & all keys stripped; strips on mixed; forwards { narrativeMode: true }
    const applyCalls = [];
    const apApi = wrapApi({ applyProfile: async (...args) => { applyCalls.push(args); return Object.keys(args[1]).length; } });
    stCtx.callGenericPopup = async () => { m.cast.bob.hideFromMe = true; return true; };
    await UIPROF.reviewFill('bob', { fields: { voice: 'V', texting: 'T' } }, apApi);
    assert.equal(applyCalls.length, 0, 'applyProfile skipped when all keys stripped after flip');
    delete m.cast.bob.hideFromMe;

    stCtx.callGenericPopup = async () => { m.cast.bob.hideFromMe = true; return true; };
    await UIPROF.reviewFill('bob', { fields: { bio: 'Kept bio', voice: 'V', texting: 'T' } }, apApi);
    assert.equal(applyCalls.length, 1);
    assert.deepEqual(applyCalls[0][1], { bio: 'Kept bio' });
    assert.equal(applyCalls[0].length, 2, 'non-narrativeMode keeps 2-arg applyProfile');
    delete m.cast.bob.hideFromMe;

    // Legacy openFillPopup -> reviewFill passes { narrativeMode: true } to applyProfile, and guards mid-popup flip
    const legFillCalls = [];
    const legApApi = wrapApi({
        fillProfile: async (id, opts) => { legFillCalls.push({ id, opts }); return { fields: { texting: 'crisp' } }; },
        applyProfile: async (...args) => { applyCalls.push(args); return 1; },
    });
    stCtx.callGenericPopup = async () => true;
    await UIPROF.openFillPopup('bob', legApApi, { fields: ['texting'], narrativeMode: true });
    assert.deepEqual(applyCalls[applyCalls.length - 1], ['bob', { texting: 'crisp' }, { narrativeMode: true }]);
    legFillCalls.length = 0;
    stCtx.callGenericPopup = async () => { m.cast.bob.hideFromMe = true; return true; };
    assert.equal(await UIPROF.openFillPopup('bob', legApApi, { fields: ['texting'], narrativeMode: true }), null);
    assert.equal(legFillCalls.length, 0, 'legacy mid-popup flip blocks fillProfile');
    delete m.cast.bob.hideFromMe;

    // Mid-flight runNow hideFromMe flip filters res.proposal.items
    nextRunProposal = AIP.normalizeProposal({
        kind: 'profileFill',
        items: [
            { id: 'bio', key: 'bio', type: 'textarea', proposed: 'OK_BIO', meta: { charId: 'bob' } },
            { id: 'texting', key: 'texting', type: 'textarea', proposed: 'MID_LEAK_TXT', meta: { charId: 'bob' } },
            { id: 'voice', key: 'voice', type: 'textarea', proposed: 'MID_LEAK_VOICE', meta: { charId: 'bob' } },
        ],
    });
    onRun = async () => { m.cast.bob.hideFromMe = true; };
    stCtx.callGenericPopup = async box => {
        await flush();
        await box.querySelector('[data-prop-go]').dispatch('click');
        await flush();
        assert.ok(box.innerHTML.includes('OK_BIO'));
        assert.ok(!box.innerHTML.includes('MID_LEAK_TXT'));
        assert.ok(!box.innerHTML.includes('MID_LEAK_VOICE'));
        return false;
    };
    await UIPROP.openAiPropose(propApi, 'profileFill', { id: 'bob', fields: ['bio', 'texting', 'voice'] });
    delete m.cast.bob.hideFromMe;
    nextRunProposal = null;
    onRun = null;

    // M4: auto-defaulted open via data-nr-fill keeps sourcesTouched=false so Narrative -> Core reverts; ['texting'] without sources auto-defaults
    const nrHost = makeNode('div');
    nrHost.innerHTML = UINR.narrativeSectionHtml(m.cast.alice, m, propApi);
    runCalls.length = 0;
    stCtx.callGenericPopup = async box => {
        await flush();
        assert.deepEqual(box.querySelectorAll('[data-prop-src]:checked').map(x => x.dataset.propSrc).sort(), ['card', 'lore', 'tags', 'world']);
        await box.querySelector('[data-prop-ff="core"]').dispatch('click');
        await waitEst();
        await flush();
        assert.deepEqual(box.querySelectorAll('[data-prop-src]:checked').map(x => x.dataset.propSrc).sort(), ['card', 'lore', 'messages', 'persona', 'world']);
        assert.equal(runCalls[runCalls.length - 1].opts.sources, undefined);
        assert.equal(runCalls[runCalls.length - 1].opts.narrativeMode, undefined);
        return false;
    };
    await UINR.handleNarrativeClick(nrHost.querySelector('[data-nr-fill="texting"]'), 'alice', propApi, { root: nrHost });
    assert.equal(runCalls[0].opts.narrativeMode, true);
    assert.deepEqual(runCalls[0].opts.sources, ['card', 'lore', 'world', 'tags']);

    // Direct narrative open -> Core -> immediate source toggle while selectedSources === null keeps visibly checked sources (M3)
    runCalls.length = 0;
    stCtx.callGenericPopup = async box => {
        await flush();
        await box.querySelector('[data-prop-ff="core"]').dispatch('click');
        const msgChk = box.querySelector('[data-prop-src="messages"]');
        msgChk.checked = true;
        await msgChk.dispatch('change');
        await waitEst();
        await flush();
        assert.deepEqual(runCalls[runCalls.length - 1].opts.sources.slice().sort(), ['card', 'lore', 'messages', 'tags', 'world']);
        return false;
    };
    await UIPROF.openFillPopup('alice', propApi, { fields: ['voice'], narrativeMode: true });

    // M4: BunnyMo disabled (enabled: false and useInPrompts: false) omits 'tags' unless user explicitly ticks it
    for (const bmPatch of [{ enabled: false, useInPrompts: true }, { enabled: true, useInPrompts: false }]) {
        Object.assign(s.integrations.bunnymo, bmPatch);
        assert.deepEqual(UIPROP.defaultNarrativeFillSources(propApi), ['card', 'lore', 'world']);
        runCalls.length = 0;
        stCtx.callGenericPopup = async box => {
            await flush();
            assert.deepEqual(box.querySelectorAll('[data-prop-src]:checked').map(x => x.dataset.propSrc).sort(), ['card', 'lore', 'world']);
            // Explicit user tick on tags is honored
            const tChk = box.querySelector('[data-prop-src="tags"]');
            tChk.checked = true;
            await tChk.dispatch('change');
            await waitEst();
            await flush();
            assert.deepEqual(runCalls[runCalls.length - 1].opts.sources.slice().sort(), ['card', 'lore', 'tags', 'world']);
            return false;
        };
        await UIPROF.openFillPopup('alice', propApi, { fields: ['texting'], narrativeMode: true });
        assert.deepEqual(runCalls[0].opts.sources, ['card', 'lore', 'world']);

        // Legacy popup omits tags by default
        stCtx.callGenericPopup = async box => {
            assert.equal(box.querySelector('[data-src="tags"]').checked, false);
            return false;
        };
        await UIPROF.openFillPopup('alice', legApApi, { fields: ['voice'], narrativeMode: true });

        // ui-setup omits tags by default
        stCtx.callGenericPopup = async box => {
            await flush();
            await box.querySelector('[data-su-step="cast"]').dispatch('click');
            await box.querySelector('[data-su-csub="profiles"]').dispatch('click');
            await flush();
            await box.querySelector('[data-su-scope] [data-prop-ff="narrative"]').dispatch('click');
            assert.deepEqual(box.querySelectorAll('[data-su-sources] [data-prop-src]:checked').map(x => x.dataset.propSrc).sort(), ['card', 'lore', 'world']);
            return false;
        };
        await UISETUP.openStorySetup(propApi);
    }
    Object.assign(s.integrations.bunnymo, { enabled: true, useInPrompts: true });
});

/* ------------------------------------------------------------------ 8. M2 / M5 / M8 / L1 / L5 / L9 / T7 */
test('P6D.2: collapsed toggle refresh, syncNarrative dirty/mask flips, emoji overHint, draft scrubbing, undo & stale guards', async () => {
    const s = resetSt();
    const m = makeChat();
    let saves = 0;
    let budCalls = 0;
    IDX.state.memory.save = () => { saves++; };
    const origRedrawBudget = IDX.api.redrawBudget;
    IDX.api.redrawBudget = () => { budCalls++; };
    let capturedRoot = null;
    try {
        stCtx.callGenericPopup = async root => {
            capturedRoot = root;
            // M5: 300 emoji in texting (600 UTF-16 units) is 300/400 (not over); 370 emoji in voice shows overHint and trims on save
            const txtTa = root.querySelector('[data-f="texting"]');
            txtTa.value = '😀'.repeat(300);
            await txtTa.dispatch('input');
            assert.equal(root.querySelector('[data-nr-len="texting"]').textContent, '300/400');
            assert.equal(root.querySelector('[data-nr-over="texting"]').hidden, true);
            txtTa.value = m.cast.bob.texting;
            await txtTa.dispatch('input');

            const voiceTa = root.querySelector('[data-nr="voice"]');
            const prevWrap = root.querySelector('[data-nr-prev-wrap]');
            assert.equal(prevWrap.open, false);
            voiceTa.value = '😀'.repeat(370);
            await voiceTa.dispatch('input');
            assert.equal(root.querySelector('[data-nr-len="voice"]').textContent, '370/360');
            assert.equal(root.querySelector('[data-nr-over="voice"]').hidden, false);
            assert.ok(root.querySelector('[data-nr-over="voice"]').textContent.includes('trims to 360 chars on save'));

            // M8: collapsed draft does not update preview until non-bubbling toggle opens it
            voiceTa.value = 'COLLAPSED_DRAFT_VOICE';
            await voiceTa.dispatch('input');
            assert.equal(root.querySelector('[data-nr-section]').dataset.nrDirty, '1');
            assert.equal(root.querySelector('[data-nr-pre]'), null, 'preview skipped while collapsed');
            prevWrap.open = true;
            const tev = await prevWrap.dispatch('toggle');
            assert.equal(tev.bubbles, false, 'toggle must not bubble');
            assert.ok(root.querySelector('[data-nr-pre]').textContent.includes('COLLAPSED_DRAFT_VOICE'));

            // M2c: syncNarrative while dirty preserves draft & data-nr-dirty, and toggles data-nr-fb when usePersonaFallback flips
            assert.equal(root.querySelector('[data-nr-fb="demeanor"]').hidden, true);
            s.narrator.povHandoff.usePersonaFallback = true;
            UI.syncSettingsUi();
            assert.equal(root.querySelector('[data-nr-section]').dataset.nrDirty, '1');
            assert.equal(root.querySelector('[data-nr-count]').textContent, '2/9 filled');
            assert.ok(root.querySelector('[data-nr-pre]').textContent.includes('COLLAPSED_DRAFT_VOICE'));
            assert.equal(root.querySelector('[data-nr-fb="demeanor"]').hidden, false);
            assert.equal(root.querySelector('[data-nr-fb="internalWorld"]').hidden, false);
            s.narrator.povHandoff.usePersonaFallback = false;
            UI.syncSettingsUi();
            assert.equal(root.querySelector('[data-nr-fb="demeanor"]').hidden, true);

            // L9: saving & clearing enables [data-st-undo]; no-op change does NOT call redrawBudget
            const undoBtn = root.querySelector('[data-st-undo]');
            assert.equal(undoBtn.disabled, true);
            const bud0 = budCalls;
            await voiceTa.dispatch('change');
            assert.equal(budCalls, bud0 + 1);
            const badNr = makeNode('textarea', { 'data-nr': 'voice', 'data-nr-char': 'alice' });
            root.querySelector('[data-nr-section]').appendChild(badNr);
            await badNr.dispatch('change');
            assert.equal(budCalls, bud0 + 1, 'redrawBudget skipped on rejected/no-op change');
            voiceTa.value = '';
            await voiceTa.dispatch('change');
            assert.equal(undoBtn.disabled, false, 'clearing data-nr enables header Undo');
            assert.ok(undoBtn.textContent.includes('(1)'));
            assert.ok(undoBtn.title.includes('Undo:'));

            // M5: 370-emoji voice trims to 360 code points on save
            voiceTa.value = '😀'.repeat(370);
            await voiceTa.dispatch('change');
            assert.equal(UINR.codePointLen(m.cast.bob.narrative.voice), 360);
            assert.equal(root.querySelector('[data-nr-over="voice"]').hidden, true);

            // M2b: data-f="texting" rejects mismatched nrChar and hidden c
            const s0 = saves;
            const wrongTxt = makeNode('textarea', { 'data-f': 'texting', 'data-nr-field': 'texting', 'data-nr-char': 'alice' });
            wrongTxt.value = 'WRONG_CHAR';
            root.querySelector('[data-nr-section]').appendChild(wrongTxt);
            await wrongTxt.dispatch('change');
            assert.equal(saves, s0);
            m.cast.bob.hideFromMe = true;
            const curTxt = root.querySelector('[data-f="texting"]');
            curTxt.value = 'HIDDEN_WRITE';
            await curTxt.dispatch('change');
            assert.equal(saves, s0);
            assert.notEqual(m.cast.bob.texting, 'HIDDEN_WRITE');

            // M2a: syncNarrative redraws on mask / unrevealed / entity / entity-masked flips
            UI.syncSettingsUi();
            assert.equal(root.querySelector('[data-nr-section="bob"]').dataset.nrMasked, '1');
            assert.equal(root.querySelectorAll('[data-nr]').length, 0);
            delete m.cast.bob.hideFromMe;
            m.cast.bob.kind = 'mystery';
            m.cast.bob.mystery = { hideFromMe: false, revealed: false };
            UI.syncSettingsUi();
            assert.equal(root.querySelector('[data-nr-section="bob"]').dataset.nrUnrevealed, '1');
            assert.equal(root.querySelectorAll('[data-nr]').length, 0);
            assert.ok(root.querySelector('[data-f="texting"]'));
            m.cast.bob.kind = 'entity';
            delete m.cast.bob.mystery;
            UI.syncSettingsUi();
            assert.equal(root.querySelector('[data-nr-section="bob"]'), null);
            assert.ok(root.querySelector('[data-f="texting"]'));
            m.cast.bob.hideFromMe = true;
            UI.syncSettingsUi();
            assert.ok(root.querySelector('[data-nr-entity-masked="1"]'));
            assert.equal(root.querySelector('[data-f="texting"]'), null);
            delete m.cast.bob.hideFromMe;
            m.cast.bob.kind = 'character';
            UI.syncSettingsUi();
            assert.equal(root.querySelectorAll('[data-nr]').length, 8);

            // L5 & M2b: stale chatEpoch blocks nrClick and data-f="texting" before redraw
            const staleTxt = root.querySelector('[data-f="texting"]');
            const stalePov = root.querySelector('[data-nr-act="set-pov"]');
            IDX.state.chatEpoch++;
            staleTxt.value = 'STALE_EPOCH_TXT';
            await staleTxt.dispatch('change');
            assert.notEqual(m.cast.bob.texting, 'STALE_EPOCH_TXT');
            await stalePov.dispatch('click');
            assert.notEqual(m.currentPov, 'bob');
            return true;
        };
        await UI.openManager('bob', { hub: 'cast', sub: 'cast', charTab: 'identity' });
        assert.equal(capturedRoot._listenerEntries('toggle').length, 0, 'capture toggle listener removed on close');
    } finally {
        IDX.api.redrawBudget = origRedrawBudget;
    }

    // L1: live draft delegates to api.previewNarrativeHandoff(id, { draft }) & dual-scrubs S() + rawSettings()
    const draftCalls = [];
    const dHost = makeNode('div');
    const spyApi = wrapApi({
        previewNarrativeHandoff: (id, opts) => {
            draftCalls.push({ id, opts });
            return IDX.api.previewNarrativeHandoff(id, opts);
        },
    });
    dHost.innerHTML = UINR.narrativeSectionHtml(m.cast.alice, m, spyApi);
    dHost.querySelector('[data-nr-prev-wrap]').open = true;
    const rawKey = 'raw-secret-token-999999';
    const curKey = 'cur-secret-token-888888';
    IDX.rawSettings().ai.customKey = rawKey;
    IDX.S().vision.customKey = curKey;
    const dTa = dHost.querySelector('[data-nr="voice"]');
    dTa.value = `Calm voice ${rawKey} and ${curKey}`;
    UINR.handleNarrativeInput(dTa, 'alice', spyApi, dHost);
    const lastDraft = draftCalls[draftCalls.length - 1];
    assert.equal(lastDraft.id, 'alice');
    assert.equal(lastDraft.opts.draft.voice, dTa.value);
    const preTxt = dHost.querySelector('[data-nr-pre]').textContent;
    assert.ok(!preTxt.includes(rawKey) && !preTxt.includes(curKey), 'host preview dual-scrubbed draft');

    // Local fallback (previewNarrativeHandoff absent) also dual-scrubs S() + rawSettings() and uses personaIdNow()
    const fbSKey = 'fb-s-secret-777777';
    const fbRKey = 'fb-r-secret-666666';
    const fbApi = wrapApi({
        previewNarrativeHandoff: undefined,
        S: () => Object.assign({}, IDX.S(), { ai: { customKey: fbSKey }, narrator: { povHandoff: Object.assign(NH.defaultPovHandoff(), { includeUserAsPresent: false }) } }),
        rawSettings: () => ({ ai: { customKey: fbRKey } }),
        personaIdNow: () => 'alice',
    });
    dTa.value = `Fallback ${fbSKey} and ${fbRKey}`;
    UINR.handleNarrativeInput(dTa, 'alice', fbApi, dHost);
    const fbTxt = dHost.querySelector('[data-nr-pre]').textContent;
    assert.ok(!fbTxt.includes(fbSKey) && !fbTxt.includes(fbRKey), 'fallback preview dual-scrubbed draft');
    UINR.refreshNarrativeSection(dHost, 'alice', fbApi, { fromDom: true, previewTab: 'present' });
    assert.ok(dHost.querySelector('[data-nr-empty]').textContent.includes('Include user persona when present'));
});

/* ------------------------------------------------------------------ 9. L7 / L8 / N5 / T7 */
test('P6D.2: settings edge cases (-0/NaN/null badge/sreset/ovclear/activePov/tier labels) & Cost Center view.inj', async () => {
    resetSt();
    const m = makeChat();
    m.cast.rev_hid = { id: 'rev_hid', name: 'Still Hidden', kind: 'mystery', mystery: { hideFromMe: true, revealed: true } };
    m.cast.bob.narrative = { enabled: true, voice: 'Steady dockside baritone.' };
    m.currentPov = 'bob';
    IDX.updateInjection();

    const order = [];
    const povCalls = [];
    const wApi = wrapApi({
        updateInjection: opts => { order.push('inj'); return IDX.api.updateInjection(opts); },
        setActivePov: (id, opts) => { povCalls.push({ id, opts }); return IDX.api.setActivePov(id, opts); },
    });
    const wrap = makeNode('div');
    wrap.innerHTML = SETUI.styleNarratorHtml(wApi.S(), wApi, { simple: false, openMap: new Map(), hasChat: true });
    SETUI.bindSettingsEvents(wrap, wApi, {
        onSync: () => SETUI.syncSettingsContainer(wrap, wApi),
        onOverrideClear: k => order.push(`ov:${k}`),
    });
    SETUI.syncSettingsContainer(wrap, wApi);

    // L7: activePov picker excludes hideFromMe / mystery.hideFromMe and routes through api.setActivePov
    const povSel = wrap.querySelector('[data-ui="activePov"]');
    const povVals = povSel.querySelectorAll('option').map(o => o.value);
    assert.ok(povVals.includes('alice') && povVals.includes('bob'));
    assert.equal(povVals.includes('hidden_char'), false);
    assert.equal(povVals.includes('rev_hid'), false);
    povSel.value = 'alice';
    await povSel.dispatch('change');
    assert.equal(povCalls.length, 1);
    assert.equal(m.currentPov, 'alice');
    povSel.value = 'hidden_char';
    await povSel.dispatch('change');
    assert.equal(m.currentPov, 'alice', 'hidden_char rejected by setActivePov');
    assert.equal(povSel.value, 'alice');

    // T7: -0 -> +0, NaN/Infinity ignored & restored, fractional rounded
    const mp = wrap.querySelector('[data-s="narrator.povHandoff.maxPresent"]');
    mp.value = '-0';
    await mp.dispatch('change');
    assert.ok(Object.is(IDX.S().narrator.povHandoff.maxPresent, 0), 'maxPresent is +0, not -0');
    mp.value = '2.6';
    await mp.dispatch('change');
    assert.strictEqual(IDX.S().narrator.povHandoff.maxPresent, 3);
    for (const bad of ['NaN', 'Infinity', '-Infinity']) {
        mp.value = bad;
        await mp.dispatch('change');
        assert.strictEqual(IDX.S().narrator.povHandoff.maxPresent, 3);
        assert.equal(mp.value, '3');
    }

    // L7: povHandoff = null and unnormalized defaults show 0 changed badge
    const raw = IDX.rawSettings();
    for (const phVal of [null, { maxPresent: null }, { maxPresent: '4' }, { maxPresent: '' }, { maxPresent: NaN }]) {
        raw.narrator.povHandoff = phVal;
        SETUI.syncSettingsContainer(wrap, wApi);
        const badge = wrap.querySelector('[data-dkey="narrator-pov-adv"] [data-adv-changed]');
        assert.equal(badge ? badge.dataset.advChanged : '0', '0', `no phantom changed badge for ${JSON.stringify(phVal)}`);
    }

    // L7: chat-scope data-sreset clears override when global is null, writes override when global !== default
    raw.narrator.povHandoff = { maxPresent: null, maxTokens: 600 };
    IDX.state.settingsScope = 'chat';
    mp.value = '2';
    await mp.dispatch('change');
    assert.equal(IDX.isOverridden('narrator.povHandoff.maxPresent'), true);
    await wrap.querySelector('[data-sreset="narrator.povHandoff.maxPresent"]').dispatch('click');
    assert.equal(IDX.isOverridden('narrator.povHandoff.maxPresent'), false, 'null global matches normalized default');

    await wrap.querySelector('[data-sreset="narrator.povHandoff.maxTokens"]').dispatch('click');
    assert.equal(IDX.isOverridden('narrator.povHandoff.maxTokens'), true, 'global !== default writes chat override');
    assert.strictEqual(m.settingsOverride.narrator.povHandoff.maxTokens, 320);

    // L8: data-ovclear invokes onOverrideClear AFTER updateInjection
    order.length = 0;
    const ovBtn = makeNode('button', { 'data-ovclear': 'narrator.povHandoff.maxTokens' });
    wrap.appendChild(ovBtn);
    await ovBtn.dispatch('click');
    assert.equal(IDX.isOverridden('narrator.povHandoff.maxTokens'), false);
    assert.ok(order.indexOf('inj') >= 0 && order.indexOf('ov:narrator.povHandoff.maxTokens') > order.indexOf('inj'));

    // N5: narrator.*Depth updates tier <option> labels in-place
    IDX.state.settingsScope = 'global';
    for (const [p, v] of [['narrator.depth', '2'], ['narrator.worldDepth', '7'], ['narrator.staticDepth', '11']]) {
        const el = wrap.querySelector(`[data-s="${p}"]`);
        el.value = v;
        await el.dispatch('change');
    }
    const tierOpts = wrap.querySelectorAll('[data-s="narrator.povHandoff.tier"] option').map(o => o.textContent);
    assert.ok(tierOpts[0].includes('depth 2') && tierOpts[1].includes('depth 7') && tierOpts[2].includes('depth 11'));

    // L8: Cost Center inspect-inj -> view.inj invalidation (redrawCosts, narrator.tiered, preset) & restoreCcNum (incl. non-number input)
    m.currentPov = 'bob';
    raw.narrator.povHandoff = NH.defaultPovHandoff();
    IDX.updateInjection();
    const ccUi = { costSub: 'inspect' };
    const ccHost = makeNode('div');
    const ccApi = wrapApi({
        inspectInjection: async () => ({ blocks: [{ key: 'narrative', label: 'N', tier: 'now', depth: 1, tokens: 99, text: 'STALE_INSPECT_SNAPSHOT' }], totalTokens: 99 }),
    });
    UIBUD.renderCostCenterTab(ccHost, ccApi, ccUi);
    await ccHost.querySelector('[data-cc="inspect-inj"]').dispatch('click');
    assert.ok(ccHost.innerHTML.includes('STALE_INSPECT_SNAPSHOT'));
    ccUi.redrawCosts();
    assert.ok(!ccHost.innerHTML.includes('STALE_INSPECT_SNAPSHOT'), 'redrawCosts clears view.inj');

    await ccHost.querySelector('[data-cc="inspect-inj"]').dispatch('click');
    await ccHost.querySelector('[data-cc-sub="inject"]').dispatch('click');
    const tieredChk = ccHost.querySelector('[data-cc-set="narrator.tiered"]');
    tieredChk.checked = !tieredChk.checked;
    await tieredChk.dispatch('change');
    await ccHost.querySelector('[data-cc-sub="inspect"]').dispatch('click');
    assert.ok(!ccHost.innerHTML.includes('STALE_INSPECT_SNAPSHOT'), 'narrator.tiered clears view.inj');

    await ccHost.querySelector('[data-cc="inspect-inj"]').dispatch('click');
    await ccHost.querySelector('[data-cc-sub="inject"]').dispatch('click');
    const presetBtn = ccHost.querySelector('[data-cc-preset]');
    assert.ok(presetBtn);
    await presetBtn.dispatch('click');
    await ccHost.querySelector('[data-cc-sub="inspect"]').dispatch('click');
    assert.ok(!ccHost.innerHTML.includes('STALE_INSPECT_SNAPSHOT'), 'preset clears view.inj');

    // restoreCcNum on bad number and non-type="number" target
    await ccHost.querySelector('[data-cc-sub="inject"]').dispatch('click');
    const capEl = ccHost.querySelector('[data-cc-set="narrator.povHandoff.maxTokens"]');
    const savedCap = IDX.S().narrator.povHandoff.maxTokens;
    capEl.value = 'NaN';
    await capEl.dispatch('change');
    assert.equal(capEl.value, String(savedCap));
    const txtCap = makeNode('input', { type: 'text', 'data-cc-set': 'narrator.povHandoff.maxTokens' });
    txtCap.value = 'not-a-number';
    ccHost.appendChild(txtCap);
    await txtCap.dispatch('change');
    assert.equal(txtCap.value, String(savedCap));
    assert.strictEqual(IDX.S().narrator.povHandoff.maxTokens, savedCap);
});

/* ------------------------------------------------------------------ 10. H1 / M1 / M9 / N6 / T6 */
test('P6D.2: ui-assist formText isolation (H1), mid-flight/undo/re-enhance flips (M1), entity texting & BAD_KEYS c.id', async () => {
    resetSt();
    const m = makeChat();
    m.cast.bob.role = 'Dockhand';
    m.cast.bob.look = 'Yellow raincoat';
    m.cast.bob.texting = 'BOB_TXT_VOICE';
    m.cast.bob.narrative = {
        enabled: true,
        voice: 'BOB_EXT_VOICE',
        demeanor: 'BOB_EXT_DEMEANOR',
        proseStyle: 'BOB_POV_PROSE',
        internalWorld: 'BOB_POV_INNER',
        blindSpots: 'BOB_POV_BLIND_SECRET',
    };
    m.cast.rev_hid = { id: 'rev_hid', name: 'Still Hidden', kind: 'mystery', texting: 'RH_TXT', mystery: { hideFromMe: true, revealed: true } };
    m.cast.bad_cid = { id: 'constructor', name: 'BadCid', kind: 'character', texting: 'BC_TXT' };

    const calls = [];
    let handler = async opts => {
        if (opts.estimateOnly) return { inputTokens: 10, outputTokens: 20, totalTokens: 30 };
        if (opts.mode === 'suggest') return ['Opt 1', 'Opt 2'];
        return 'AI_OUT';
    };
    const aApi = wrapApi({
        assistField: async opts => { calls.push(opts); return handler(opts); },
    });

    // Helper to find the .phx-aibar placed right after a field (or its wrapping <label>)
    const barFor = el => {
        const anchor = el.closest('label') || el;
        const p = anchor.parentElement;
        const idx = p.children.indexOf(anchor);
        const next = p.children[idx + 1];
        return (next && next.classList && next.classList.contains('phx-aibar')) ? next : null;
    };

    const editBox = makeNode('div', { class: 'phx-cast-edit' });
    editBox.innerHTML = UI.characterEditorHtml('bob', aApi, 'identity');
    UIASSIST.enhanceAssist(editBox, aApi);
    assertCleanTree(editBox, 'cast-edit-assisted');

    // H1: publicBio & bio exclude ALL data-nr fields, keep role/look
    for (const f of ['publicBio', 'bio']) {
        calls.length = 0;
        await barFor(editBox.querySelector(`[data-f="${f}"]`)).querySelector('[data-ai="generate"]').dispatch('click');
        const form = calls[0].form;
        assert.ok(form.includes('Dockhand') && form.includes('Yellow raincoat'), `${f} keeps normal fields`);
        for (const leak of ['BOB_EXT_VOICE', 'BOB_EXT_DEMEANOR', 'BOB_POV_PROSE', 'BOB_POV_INNER', 'BOB_POV_BLIND_SECRET']) {
            assert.ok(!form.includes(leak), `${f} form leaked ${leak}`);
        }
    }

    // H1: voice & texting exclude POV-only data-nr, keep external sibling
    for (const sel of ['[data-nr="voice"]', '[data-f="texting"]']) {
        calls.length = 0;
        await barFor(editBox.querySelector(sel)).querySelector('[data-ai="generate"]').dispatch('click');
        const form = calls[0].form;
        assert.ok(form.includes('BOB_EXT_DEMEANOR'), `${sel} keeps external demeanor`);
        for (const leak of ['BOB_POV_PROSE', 'BOB_POV_INNER', 'BOB_POV_BLIND_SECRET']) {
            assert.ok(!form.includes(leak), `${sel} form leaked ${leak}`);
        }
    }

    // H1: POV-only proseStyle may see sibling POV-only blindSpots
    calls.length = 0;
    await barFor(editBox.querySelector('[data-nr="proseStyle"]')).querySelector('[data-ai="generate"]').dispatch('click');
    assert.ok(calls[0].form.includes('BOB_POV_BLIND_SECRET'));

    // H1: post-mount hideFromMe flip strips texting (and data-nr) from bio form
    editBox.querySelector('[data-f="texting"]').value = 'BOB_TXT_AFTER';
    m.cast.bob.hideFromMe = true;
    calls.length = 0;
    await barFor(editBox.querySelector('[data-f="bio"]')).querySelector('[data-ai="generate"]').dispatch('click');
    assert.ok(!calls[0].form.includes('BOB_TXT_AFTER'));
    assert.ok(!calls[0].form.includes('BOB_EXT_DEMEANOR'));

    // M1: undo after hideFromMe flip does not restore old text and clears/hides undo button
    const voiceEl = editBox.querySelector('[data-nr="voice"]');
    const voiceBar = barFor(voiceEl);
    const undoBtn = voiceBar.querySelector('[data-ai="undo"]');
    assert.equal(undoBtn.hidden, false);
    const curVal = voiceEl.value;
    await undoBtn.dispatch('click');
    assert.equal(voiceEl.value, curVal, 'undo blocked after hideFromMe flip');
    assert.equal(undoBtn.hidden, true);

    // M1: re-running enhanceAssist hides/removes .phx-aibar on blocked narrative fields (keeps bio)
    UIASSIST.enhanceAssist(editBox, aApi);
    assert.equal(barFor(voiceEl), null);
    assert.equal(voiceBar.hidden, true);
    assert.equal(barFor(editBox.querySelector('[data-f="texting"]')), null);
    assert.ok(barFor(editBox.querySelector('[data-f="bio"]')));
    delete m.cast.bob.hideFromMe;

    // H1: unrevealed mystery [data-nr-unrevealed="1"] [data-nr-field] excluded from bio form
    const unrevBox = makeNode('div', { class: 'phx-cast-edit' });
    unrevBox.innerHTML = UI.characterEditorHtml('unrev', aApi, 'identity');
    UIASSIST.enhanceAssist(unrevBox, aApi);
    calls.length = 0;
    await barFor(unrevBox.querySelector('[data-f="bio"]')).querySelector('[data-ai="generate"]').dispatch('click');
    assert.ok(!calls[0].form.includes('short coded bursts'));

    // M1: mid-flight hideFromMe flips on generate, refreshEst, data-go, and combine
    const midBox = makeNode('div', { class: 'phx-cast-edit' });
    midBox.innerHTML = UINR.narrativeSectionHtml(m.cast.bob, m, aApi);
    UIASSIST.enhanceAssist(midBox, aApi);
    const midTxt = midBox.querySelector('[data-f="texting"]');
    const midBar = barFor(midTxt);
    handler = async () => { m.cast.bob.hideFromMe = true; return 'LEAK_GEN'; };
    await midBar.querySelector('[data-ai="generate"]').dispatch('click');
    assert.equal(midTxt.value, 'BOB_TXT_VOICE');
    assert.equal(midBar.querySelector('[data-ai="undo"]').hidden, true);
    delete m.cast.bob.hideFromMe;

    // refreshEst & data-go mid-flight flips
    const estGate = deferred();
    handler = async opts => {
        if (opts.estimateOnly) { await estGate.promise; return { inputTokens: 777, outputTokens: 111, totalTokens: 888 }; }
        m.cast.bob.hideFromMe = true;
        return ['LEAK_OPT'];
    };
    stCtx.callGenericPopup = async box => {
        const goP = box.querySelector('[data-go]').dispatch('click');
        await goP;
        estGate.resolve();
        await flush();
        assert.ok(!box.querySelector('[data-ai-est]').innerHTML.includes('888'), 'estimate skipped after flip');
        assert.ok(!box.querySelector('[data-opts]').innerHTML.includes('LEAK_OPT'), 'options skipped after flip');
        return true;
    };
    await midBar.querySelector('[data-ai="suggest"]').dispatch('click');
    delete m.cast.bob.hideFromMe;

    // combine mid-flight flip
    handler = async opts => {
        if (opts.estimateOnly) return { inputTokens: 1, outputTokens: 1, totalTokens: 2 };
        if (opts.mode === 'suggest') return ['A', 'B'];
        m.cast.bob.hideFromMe = true;
        return 'LEAK_COMBINE';
    };
    stCtx.callGenericPopup = async box => {
        await flush();
        await box.querySelector('[data-go]').dispatch('click');
        await flush();
        box.querySelector('[data-pick="1"]').checked = true;
        return true;
    };
    await midBar.querySelector('[data-ai="suggest"]').dispatch('click');
    assert.equal(midTxt.value, 'BOB_TXT_VOICE');
    delete m.cast.bob.hideFromMe;

    // T6: ui.js texting change wiring inside openManager with enhanceAssist (normal persists; mid-flight flip does not)
    handler = async () => 'WIRED_TXT_VOICE';
    stCtx.callGenericPopup = async root => {
        UIASSIST.enhanceAssist(root, aApi);
        const tEl = root.querySelector('[data-f="texting"]');
        await barFor(tEl).querySelector('[data-ai="generate"]').dispatch('click');
        assert.equal(m.cast.bob.texting, 'WIRED_TXT_VOICE');
        handler = async () => { m.cast.bob.hideFromMe = true; return 'MUST_NOT_SAVE'; };
        await barFor(tEl).querySelector('[data-ai="generate"]').dispatch('click');
        assert.equal(m.cast.bob.texting, 'WIRED_TXT_VOICE');
        delete m.cast.bob.hideFromMe;
        return true;
    };
    await UI.openManager('bob', { hub: 'cast', sub: 'cast', charTab: 'identity' });

    // M9 & N6: normal entity texting forwards charId/field; hidden entity, rev_hid, and BAD_KEYS c.id are blocked
    handler = async () => 'ENTITY_TXT';
    const corpBox = makeNode('div', { class: 'phx-cast-edit' });
    corpBox.innerHTML = UI.characterEditorHtml('corp', aApi, 'identity');
    UIASSIST.enhanceAssist(corpBox, aApi);
    const corpBar = barFor(corpBox.querySelector('[data-f="texting"]'));
    assert.ok(corpBar, 'normal entity texting gets assist bar');
    calls.length = 0;
    await corpBar.querySelector('[data-ai="generate"]').dispatch('click');
    assert.equal(calls[0].charId, 'corp');
    assert.equal(calls[0].field, 'texting');
    m.cast.corp.hideFromMe = true;
    calls.length = 0;
    await corpBar.querySelector('[data-ai="generate"]').dispatch('click');
    assert.equal(calls.length, 0, 'entity texting fails closed after hideFromMe flip');

    const extraBlocked = makeNode('div');
    extraBlocked.innerHTML = [
        '<textarea class="text_pole" data-f="texting" data-nr-char="corp"></textarea>',
        '<textarea class="text_pole" data-f="texting" data-nr-char="rev_hid"></textarea>',
        '<textarea class="text_pole" data-nr="voice" data-nr-char="rev_hid"></textarea>',
        '<textarea class="text_pole" data-nr="voice" data-nr-char="bad_cid"></textarea>',
    ].join('');
    UIASSIST.enhanceAssist(extraBlocked, aApi);
    assert.equal(extraBlocked.querySelectorAll('.phx-aibar').length, 0);
});

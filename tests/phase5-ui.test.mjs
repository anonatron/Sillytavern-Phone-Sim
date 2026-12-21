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
const AIP = await import('../src/ai-propose.js');
const AIG = await import('../src/ai-generators.js');
const PROF = await import('../src/profiles.js');
const ARCS = await import('../src/arcs.js');
const STUDIO = await import('../src/ui-studio.js');
const SETUI = await import('../src/ui-settings.js');
const UI = await import('../src/ui.js');
const UIPF = await import('../src/ui-propose-fields.js');
const UIPROP = await import('../src/ui-propose.js');
const UISETUP = await import('../src/ui-setup.js');
const UIBUD = await import('../src/ui-budget.js');
const UIPROF = await import('../src/ui-profiles.js');
const UIWEB = await import('../src/ui-web.js');
const UINPC = await import('../src/ui-npcs.js');
const UIPEOPLE = await import('../src/ui-people.js');
const UIRULES = await import('../src/ui-rules.js');
const UIPLOT = await import('../src/ui-plot.js');
const UIARCS = await import('../src/ui-arcs.js');
const UIAPPS = await import('../src/ui-apps.js');
const UIIMG = await import('../src/ui-images.js');
const UIIMGMETA = await import('../src/ui-images-meta.js');
const UICANON = await import('../src/ui-canon.js');
const UILORE = await import('../src/ui-lore.js');
const UIINBOX = await import('../src/ui-inbox.js');
const UIASSIST = await import('../src/ui-assist.js');
const IDX = await import('../index.js');

const origCreateElement = docObj.createElement;
const origGetById = docObj.getElementById;

test.afterEach(() => {
    docObj.createElement = origCreateElement;
    docObj.getElementById = origGetById;
    AIP.registerThemeProposeProvider(null);
    AIP.registerOptInAppsProvider(null);
    AIG.registerStorySetupOpener(null);
    const missingEsc = toasts.filter(t => !(t.opts && t.opts.escapeHtml === true));
    toasts.length = 0;
    assert.equal(missingEsc.length, 0, `toasts missing escapeHtml:true: ${JSON.stringify(missingEsc)}`);
});

const VOID_TAGS = new Set(['INPUT', 'IMG', 'BR', 'HR', 'META', 'LINK', 'SOURCE', 'AREA', 'COL', 'WBR']);
const decodeEnt = s => String(s || '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const camelize = k => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const dasherize = k => k.replace(/([A-Z])/g, '-$1').toLowerCase();
const flush = async (n = 4) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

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
        replaceWith(other) {
            if (!el.parentNode) return;
            const p = el.parentNode;
            const i = p.children.indexOf(el);
            if (i >= 0) {
                if (other.parentNode) other.remove();
                other.parentNode = p;
                p.children.splice(i, 1, other);
            }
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
            try {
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
            } catch (err) {
                for (const p of pending) if (typeof p.catch === 'function') p.catch(() => {});
                throw err;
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
            if (['TEXTAREA', 'OPTION', 'H3', 'H4', 'SUMMARY', 'SMALL', 'SPAN', 'BUTTON', 'B', 'CODE', 'LABEL', 'INS', 'DEL'].includes(top.tagName)) {
                const decoded = decodeEnt(m[5]);
                if (!top.children.length) top.textContent = (top.textContent || '') + decoded;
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

function assertCleanHtml(html, name) {
    assert.ok(!/<[^>]*\son[a-z]+\s*=/i.test(html), `${name}: inline on*= handler found`);
    const node = makeNode('div');
    node.innerHTML = html;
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
    return node;
}

function resetSt() {
    elements.clear();
    docObj.createElement = tag => makeNode(tag);
    stCtx.extensionSettings = {
        connectionManager: {
            profiles: [
                null,
                { id: 'prof-free', name: 'Free Flash' },
                { id: 'prof-strong', name: 'Strong Pro' },
            ],
        },
    };
    stCtx.chatMetadata = {};
    stCtx.chat = [{ name: 'Alice', mes: 'Meet me at Pier 4 before the storm.' }];
    stCtx.characters = [{ name: 'Story', avatar: 'story.png', description: 'Rainy harbor town.' }];
    stCtx.characterId = 0;
    stCtx.groupId = '';
    stCtx.name1 = 'Alice';
    stCtx.name2 = 'Story';
    stCtx._chatId = 'chat-p52';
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
    IDX.state.memory.file = 'phonesim-chat-p52.json';
    IDX.state.memory.loadError = null;
    IDX.state.memory.save = () => {};
    IDX.state.memory.mem = null;
    IDX.state.setupPending = false;
    IDX.state.setupSessionDismissed = false;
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
    s.weather.askStart = true;
    return s;
}

function makeChat() {
    const m = MEM.emptyMemory('chat-p52');
    m.clock = { day: 2, date: '2026-10-12', time: '19:45' };
    m.turn = 4;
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
    m.networks = [{ id: 'guild', name: 'Harbor Guild', type: 'guild', color: '#0ea5e9', about: 'Dock workers' }];
    m.events = [{ id: 'ev1', name: 'Gala Night', enabled: false }];
    m.quests = [ARCS.newArc({
        id: 'q1', name: 'Missing Ledger', premise: 'The ledger is under pier 4.',
        stage: 1,
        stages: [ARCS.newStage({ name: 'Done beat', brief: 'Rumors' }), ARCS.newStage({ name: 'Current beat', brief: 'Clue' })],
        journal: [{ text: 'Saw a boat' }],
        clues: [{ text: 'Torn page' }],
    })];
    IDX.state.memory.mem = m;
    IDX.rebuildEngine();
    return m;
}

function deferred() {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

function stripTemplateExprs(src) {
    let out = '';
    for (let i = 0; i < src.length; i++) {
        if (src[i] === '$' && src[i + 1] === '{') {
            let depth = 1;
            i += 2;
            while (i < src.length && depth > 0) {
                const ch = src[i];
                if (ch === "'" || ch === '"' || ch === '`') {
                    const q = ch; i++;
                    while (i < src.length && src[i] !== q) { if (src[i] === '\\') i++; i++; }
                } else if (ch === '{') depth++;
                else if (ch === '}') depth--;
                i++;
            }
            i--;
            out += 'X';
        } else {
            out += src[i];
        }
    }
    return out;
}

function hasInlineOnHandler(src) {
    const tagRe = /<[a-zA-Z](?:[^>"']|"[^"]*"|'[^']*')*\son[a-z]+\s*=/i;
    return tagRe.test(src) || tagRe.test(stripTemplateExprs(src));
}

test('P5.2: manifest semver >= 4.46.0, static UI invariants, exports, and 41-type coverage', () => {
    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    const [maj, min, pat] = String(manifest.version || '').split('.').map(Number);
    assert.ok([maj, min, pat].every(Number.isInteger), `invalid semver: ${manifest.version}`);
    assert.ok(maj > 4 || (maj === 4 && (min > 46 || (min === 46 && pat >= 0))), `expected >= 4.46.0, got ${manifest.version}`);

    assert.equal(typeof UI.formatLockedLine, 'function');
    assert.equal(typeof UI.mergeLockedLines, 'function');
    assert.equal(typeof UISETUP.openStorySetup, 'function');
    assert.equal(AIP.PROPOSAL_ITEM_TYPES.length, 41);
    assert.deepEqual([...UIPF.SUPPORTED_FIELD_TYPES].sort(), [...AIP.PROPOSAL_ITEM_TYPES].sort());

    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
    assert.ok(!/\.phx-pov\b/.test(css), 'style.css must not define .phx-pov');
    assert.ok(!/rgba\(\s*255\s*,\s*255\s*,\s*255/.test(css), 'style.css must not use rgba(255,255,255)');
    for (const cls of ['.phx-prop-modal', '.phx-diff-text', '.phx-setup-modal', '.phx-undo-bar', '.phx-aibar.is-busy', '.phx-lore-wi']) {
        assert.ok(css.includes(cls), `style.css missing ${cls}`);
    }
    // UB-M12 & UB-N1 CSS invariants
    assert.ok(css.includes('[data-setup-btn][hidden]{display:none!important}'));
    assert.ok(css.includes('.phx-prop-modal .phx-row > .menu_button'));
    assert.ok(css.includes('.phx-setup-modal .phx-row > .menu_button'));
    assert.ok(/\.phx-prop-toolbar\{[^}]*rgb\(from[^}]*backdrop-filter:blur/.test(css));
    assert.ok(/\.phx-undo-menu\{[^}]*rgb\(from[^}]*backdrop-filter:blur[^}]*box-shadow:/.test(css));
    assert.ok(css.includes('.phx-undo-sum::-webkit-details-marker{display:none}'));
    assert.ok(css.indexOf('.phx-setup-step.is-done{') < css.indexOf('.phx-setup-step.is-on{'), '.is-on must follow .is-done');
    assert.ok(!/\.phx-aibar\.is-busy\{[^}]*pointer-events\s*:\s*none/.test(css), '.phx-aibar.is-busy must keep cursor:wait visible');
    assert.ok(css.includes('.phx-prop-est .phx-est{white-space:normal;overflow-wrap:anywhere}'));
    assert.ok(css.includes('.phx-undo-menu{min-width:0;max-width:100%}'));
    const aigSrc = readFileSync(new URL('../src/ai-generators.js', import.meta.url), 'utf8');
    assert.ok(!aigSrc.includes('temporary empty export kept for src/ui-propose-fields.js'), 'orphaned comment removed');
    assert.equal(hasInlineOnHandler('<img ${a > b ? "x" : "y"} onerror="alert(1)">'), true, 'scanner catches > inside ${...}');

    const files = [
        'ui-propose.js', 'ui-propose-fields.js', 'ui-setup.js', 'ui.js', 'ui-settings.js',
        'ui-budget.js', 'ui-studio.js', 'ui-profiles.js', 'ui-web.js', 'ui-people.js',
        'ui-npcs.js', 'ui-rules.js', 'ui-plot.js', 'ui-arcs.js', 'ui-apps.js',
        'ui-images.js', 'ui-images-meta.js', 'ui-canon.js', 'ui-lore.js', 'ui-inbox.js', 'ui-assist.js',
    ];
    for (const f of files) {
        const src = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
        assert.ok(!hasInlineOnHandler(src), `${f}: no inline on*= handler`);
        assert.ok(!/onClosingCheck/.test(src), `${f}: no onClosingCheck`);
        if (f === 'ui.js') {
            const resets = [...src.matchAll(/data-reset="([^"]*)"/g)].map(x => x[1]);
            assert.deepEqual(resets.sort(), ['all', 'apps', 'history'], 'ui.js data-reset restricted to character wipe');
        } else {
            assert.ok(!/data-reset/.test(src), `${f}: must not use data-reset`);
        }
    }
    const webSrc = readFileSync(new URL('../src/ui-web.js', import.meta.url), 'utf8');
    assert.ok(!/onerror=/.test(webSrc), 'ui-web.js must not contain onerror=');
});

test('P5.2: all 41 PROPOSAL_ITEM_TYPES render clean typed controls with zero raw JSON and edit round-trips', async () => {
    resetSt();
    makeChat();
    const firstCap = AB.listCapabilities().find(d => d && !d.placeholder);
    const capKey = firstCap ? firstCap.key : 'schedule';
    const samples = {
        text: 'Harbor Watch',
        textarea: 'A rainy evening along the docks.',
        number: 42,
        range: 65,
        boolean: true,
        select: 'coastal',
        multiselect: ['alice', 'bob'],
        color: '#0ea5e9',
        tags: ['noir', 'harbor'],
        list: ['first', 'second'],
        bubbles: { own: '#2563eb', theirs: '#334155', why: 'Matches rain' },
        aliases: ['Ali', 'Captain'],
        networks: [{ id: 'guild', name: 'Harbor Guild', type: 'guild', role: 'member' }],
        activity: { groups: 60, social: 40, reacts: 80 },
        outreach: { enabled: true, schedule: 'every', every: 5, chance: 20, channels: ['text'], target: 'networks', prompt: 'Check in' },
        beliefs: [{ text: 'The ferry is late', about: 'bob', wrong: true }],
        work: 'Harbor Dispatch',
        entity: { type: 'business', reach: 'citywide', style: 'brisk', topics: 'shipping' },
        secret: { names: ['Aurelia Vance'], knownBy: ['bob'], knowersMayUse: true, revealed: false },
        memories: { on: true, tokens: 600 },
        feeling: { a: 'alice', b: 'bob', trust: 70, warmth: 65, tension: 20, rel: 'friend' },
        knows: { a: 'alice', b: 'bob', text: 'Works nights', from: 'text', with: [] },
        thread: { a: 'alice', b: 'bob', parties: ['alice', 'bob'], text: 'Unpaid tab', knowers: null, locked: true, lockLabel: 'the diner tab' },
        network: { id: 'crew', name: 'Night Crew', type: 'team', about: 'Dock shift', color: '#14b8a6', members: [{ id: 'alice', role: 'lead' }], createGroup: true },
        group: { name: 'Pier 4', icon: '⚓', vibe: 'friends', desc: 'Shift chat', rules: 'No spam', members: ['alice', 'bob'], network: 'guild' },
        npc: { id: 'sam', name: 'Sam', handle: 'sammy', kind: 'entity', hasPhone: false, emoji: '☕', role: 'café', places: 'pier 4', area: 'Old Harbor', work: 'Diner', bio: 'Open late', aliases: ['Sammy'], networks: [], entity: { type: 'business', reach: 'local', style: 'warm', topics: 'coffee' } },
        mystery: { id: 'm1', name: 'Lantern', handle: 'lnt', emoji: '🎭', bio: 'Unknown', outreachPrompt: 'Hint', mystery: { linkedTo: '', decide: 'ai', hints: 'subtle', developEvery: 6, hideFromMe: false, voice: 'terse', brief: 'Short notes', truth: 'A clerk', motive: 'Justice', endgame: 'Reveal', knows: 'Dates', nextHint: 'Receipt' } },
        rule: { id: 'r1', name: 'Rain ping', enabled: false, scope: { kind: 'chat', id: '' }, when: { keywords: 'rain', chance: 80 }, then: { action: 'social', who: 'scene', prompt: 'Post about rain' }, often: { mode: 'everyN', n: 3 }, triggers: [{ type: 'every', n: 4 }], trigMatch: 'all' },
        event: { name: 'Foghorn', type: 'weather', enabled: false, mode: 'approve', prompt: 'Thick fog rolls in', outputs: ['news', 'alert'], timing: { kind: 'none' }, conditions: { weather: 'fog' }, triggers: [] },
        feed: { key: 'news', mode: 'off', suggestedMode: 'day', enabled: false, every: 8, tokens: 900, focus: 'harbor' },
        arc: { name: 'Lost Buoy', enabled: false, status: 'dormant', pace: 6, perDay: 1, locked: true, lockLabel: 'the missing buoy', premise: 'Drifted', seeds: ['news'], stages: [{ name: 'Beat 1', brief: 'Static', obviousness: 'faint', every: 8 }] },
        stage: { name: 'Beat 2', brief: 'Signal returns', obviousness: 'noticeable', every: 3, advance: 'Someone checks', advanceMode: 'ask', triggers: [] },
        appSkin: { id: 'chats', label: 'HarborLine', icon: '👩‍💻🚀', color: '#0284c7' },
        appIdea: { label: 'TideLog', icon: '🌊', color: '#0ea5e9', vibe: 'nautical', summary: 'Tide charts', request: 'Build a tide app', kit: '', ownerId: 'alice', capabilities: [capKey] },
        appBlueprint: { label: 'DockPass', icon: '🎫', color: '#6366f1', vibe: 'industrial', summary: 'Gate passes', screens: ['Home', 'Pass'], features: ['QR view'], stateShape: { passes: 'array', activeId: 'string' }, capabilities: [capKey], designNotes: 'Crisp', permissions: { [capKey]: 'ask' } },
        appActivity: { space: 'forum', who: 'ai', every: 6, tokens: 600, prompt: 'Late shift chatter', enabled: false, triggers: [] },
        triggers: [{ type: 'keywords', words: 'storm', mode: 'any' }, { type: 'rel', a: 'alice', b: 'bob', field: 'trust', op: 'above', value: 60 }],
        onViewed: { enabled: true, flag: 'saw_map', knows: 'Pier 4 lock', knowsAbout: 'bob', eventId: 'ev1', beat: 'Opened map', onceGlobal: true },
        lockedLine: { label: 'the missing ferry', premise: 'Sank on purpose', locked: true },
        kv: { bob: 'friend', alice: 'close' },
        record: { era: '1998', neon: false, count: 3, palette: { bg: '#111827' } },
    };
    const items = AIP.PROPOSAL_ITEM_TYPES.map(type => ({
        id: `it_${type}`,
        key: type,
        label: `Field ${type}`,
        type,
        now: type === 'text' ? 'Old Watch' : null,
        proposed: samples[type],
        guess: type === 'text',
        reason: `Reason for ${type}`,
        options: type === 'select' ? [['coastal', 'Coastal'], ['desert', 'Desert']]
            : type === 'multiselect' ? [['alice', 'Alice'], ['bob', 'Bob']]
                : (type === 'appIdea' || type === 'appBlueprint') ? [[capKey, firstCap ? firstCap.label : 'Cap', 'Run action']] : [],
        meta: type === 'kv' ? { valueType: 'rel' } : (type === 'appActivity' ? { kind: 'cadence' } : (type === 'textarea' ? { leakWarning: 'Mentions a restricted word' } : {})),
    }));
    // Also include alternate shapes
    items.push(
        { id: 'alt_appprof', key: 'alt_appprof', label: 'App profile', type: 'appActivity', proposed: { about: 'Board', context: 'Local', triggers: 'dock', conditions: '', feedsStory: 'minor' }, meta: { kind: 'appProfile' } },
        { id: 'alt_memarr', key: 'alt_memarr', label: 'Mem array', type: 'memories', proposed: ['Saw the storm'] },
        { id: 'alt_workobj', key: 'alt_workobj', label: 'Work obj', type: 'work', proposed: { portal: 'Net', company: 'Harbor' } },
        { id: 'alt_netmap', key: 'alt_netmap', label: 'Net map', type: 'networks', proposed: { guild: { role: 'scout' } } },
        { id: 'alt_kvbool', key: 'alt_kvbool', label: 'KV bool', type: 'kv', proposed: { bob: true }, meta: { valueType: 'boolean' } },
        { id: 'alt_kvopt', key: 'alt_kvopt', label: 'KV opt', type: 'kv', proposed: { expand: 'fast' }, options: [['fast', 'Fast'], ['strong', 'Strong']] },
        { id: 'alt_recschema', key: 'alt_recschema', label: 'Rec schema', type: 'record', proposed: { mood: 'grim', level: 2 }, fields: [{ key: 'mood', label: 'Mood', type: 'text' }, { key: 'level', label: 'Level', type: 'number', min: 1, max: 5 }] },
        { id: 'alt_llstr', key: 'alt_llstr', label: 'LL str', type: 'lockedLine', proposed: 'the old bell' },
    );

    const prop = AIP.normalizeProposal({ kind: 'testAll', title: 'All 41', why: 'Smoke check', items });
    const state = UIPROP.createReviewState(prop, IDX.api);
    const html = UIPROP.renderProposalReview(prop, IDX.api, { state });
    const node = assertCleanHtml(html, 'all-41-types');

    for (const type of AIP.PROPOSAL_ITEM_TYPES) {
        assert.ok(node.querySelector(`[data-pf-type="${type}"]`), `missing rendered editor for ${type}`);
    }
    assert.equal(node.querySelectorAll('textarea.phx-mono').length, 0, 'no phx-mono JSON textarea');
    for (const el of [...node.querySelectorAll('textarea'), ...node.querySelectorAll('input')]) {
        const v = String(el.value || '').trim();
        assert.ok(!/^\{\s*"/.test(v) && !/^\[\s*[\{"]/.test(v), `raw JSON found in ${el.tagName}: ${v}`);
    }
    // Grapheme-safe icon preview keeps first ZWJ emoji only
    const skinIc = node.querySelector('[data-pf-type="appSkin"] [data-pf-icon-prev]');
    assert.equal(skinIc.textContent, '👩‍💻');
    // Guess badge, leak warning, and inline diff present
    assert.ok(node.querySelector('[data-prop-guess]'));
    assert.ok(node.querySelector('[data-prop-leak]'));
    assert.ok(node.querySelector('.phx-diff-add'));
    assert.ok(node.querySelector('.phx-diff-del'));

    // Edit round-trip across every one of the 41 PROPOSAL_ITEM_TYPES
    const ctrl = UIPROP.bindProposalReview(node, IDX.api, state);
    for (let i = 0; i < AIP.PROPOSAL_ITEM_TYPES.length; i++) {
        const type = AIP.PROPOSAL_ITEM_TYPES[i];
        const card = node.querySelector(`[data-pi="${i}"] [data-pf-type="${type}"]`);
        const before = JSON.stringify(state.drafts[i].proposed);
        const candidates = card.querySelectorAll('[data-pf-kind]').filter(el => !el.disabled && !el.readOnly && el.dataset.pfKind !== 'trigadd' && el.dataset.pfKind !== 'kvkey');
        let mutated = false;
        for (const el of candidates) {
            const k = el.dataset.pfKind;
            if (k === 'str' || k === 'text') {
                el.value = 'EditedVal';
            } else if (k === 'num' || k === 'range') {
                const mn = Number(el.getAttribute('min'));
                const mx = Number(el.getAttribute('max'));
                const cur = Number(el.value) || 0;
                let nxt = cur + 1;
                if (Number.isFinite(mx) && el.getAttribute('max') !== null && nxt > mx) nxt = cur - 1;
                if (Number.isFinite(mn) && el.getAttribute('min') !== null && nxt < mn) nxt = mn;
                el.value = String(nxt);
            } else if (k === 'bool' || k === 'arrchk' || el.type === 'checkbox') {
                el.checked = !el.checked;
            } else if (k === 'colorhex' || k === 'color') {
                el.value = el.value.toLowerCase() === '#22c55e' ? '#ef4444' : '#22c55e';
            } else if (el.tagName === 'SELECT') {
                const opts = el.querySelectorAll('option');
                const other = opts.find(o => o.value !== el.value);
                if (!other) continue;
                el.value = other.value;
            } else {
                continue;
            }
            await el.dispatch('change');
            const after = JSON.stringify(state.drafts[i].proposed);
            if (after !== before) { mutated = true; break; }
        }
        assert.ok(mutated, `edit round-trip did not update draft for type "${type}"`);
        const prep = UIPF.prepareItemForApply(state.drafts[i], state.origItems[i]);
        assert.notEqual(JSON.stringify(prep.proposed), before, `prepareItemForApply lost edit for "${type}"`);
    }
    ctrl.destroy();
});

test('P5.2: field mutations (add/remove, BAD_KEYS, blank/badInput, nullable, grapheme, diff)', async () => {
    resetSt();
    const m = makeChat();
    const prop = AIP.normalizeProposal({
        kind: 'mut',
        items: [
            { id: 'al', key: 'aliases', label: 'Aliases', type: 'aliases', now: [], proposed: ['Ali'] },
            { id: 'kv', key: 'kv', label: 'KV', type: 'kv', now: {}, proposed: { a: '1' } },
            { id: 'n1', key: 'n1', label: 'Count', type: 'number', now: 5, proposed: 10, min: 1, max: 50 },
            { id: 'n2', key: 'n2', label: 'Max prompt', type: 'number', now: 1000, proposed: null },
            { id: 'sk', key: 'sk', label: 'Skin', type: 'appSkin', now: null, proposed: { id: 'chats', label: 'Line', icon: '💬', color: '#123456' } },
            { id: 'tr', key: 'tr', label: 'Triggers', type: 'triggers', now: [], proposed: [] },
        ],
    });
    const host = makeNode('div');
    const state = UIPROP.createReviewState(prop, IDX.api);
    host.innerHTML = UIPROP.renderProposalReview(prop, IDX.api, { state });
    const ctrl = UIPROP.bindProposalReview(host, IDX.api, state);

    // Add & remove alias row
    await host.querySelector('[data-pi="0"] [data-pf-act="add"]').dispatch('click');
    assert.equal(state.drafts[0].proposed.length, 2);
    await host.querySelector('[data-pi="0"] [data-pf-act="del"][data-pf-i="0"]').dispatch('click');
    assert.equal(state.drafts[0].proposed.length, 1);

    // BAD_KEYS guard on kvadd and kvkey
    const nk = host.querySelector('[data-pi="1"] [data-pf-newkey]');
    nk.value = '__proto__';
    await host.querySelector('[data-pi="1"] [data-pf-act="kvadd"]').dispatch('click');
    assert.equal(Object.prototype.hasOwnProperty.call(state.drafts[1].proposed, '__proto__'), false);
    nk.value = 'good';
    await host.querySelector('[data-pi="1"] [data-pf-act="kvadd"]').dispatch('click');
    assert.equal(Object.prototype.hasOwnProperty.call(state.drafts[1].proposed, 'good'), true);
    const kk = host.querySelector('[data-pi="1"] [data-pf-kind="kvkey"]');
    kk.value = 'constructor';
    await kk.dispatch('change');
    assert.equal(kk.value, 'a');
    assert.equal(Object.prototype.hasOwnProperty.call(state.drafts[1].proposed, 'constructor'), false);

    // Blank & badInput numeric guard (non-nullable)
    const n1 = host.querySelector('[data-pi="2"] input[type="number"]');
    n1.value = '';
    await n1.dispatch('change');
    assert.equal(state.drafts[2].proposed, 10);
    assert.equal(n1.value, '10');
    n1.value = '25';
    n1.validity = { badInput: true };
    await n1.dispatch('change');
    assert.equal(state.drafts[2].proposed, 10);
    n1.validity = { badInput: false };
    n1.value = '99';
    await n1.dispatch('change');
    assert.equal(state.drafts[2].proposed, 50);

    // Nullable number allows blank -> null, still rejects badInput
    const n2 = host.querySelector('[data-pi="3"] input[type="number"]');
    n2.value = '500';
    await n2.dispatch('change');
    assert.equal(state.drafts[3].proposed, 500);
    n2.value = '';
    n2.validity = { badInput: true };
    await n2.dispatch('change');
    assert.equal(state.drafts[3].proposed, 500);
    n2.validity = { badInput: false };
    n2.value = '';
    await n2.dispatch('change');
    assert.equal(state.drafts[3].proposed, null);

    // Grapheme-safe icon & label truncation
    const ic = host.querySelector('[data-pi="4"] [data-pf-kind="icon"]');
    ic.value = '👨‍👩‍👧‍👦🔥';
    await ic.dispatch('change');
    assert.equal(state.drafts[4].proposed.icon, '👨‍👩‍👧‍👦');
    assert.equal(host.querySelector('[data-pi="4"] [data-pf-icon-prev]').textContent, '👨‍👩‍👧‍👦');
    const lbl = host.querySelector('[data-pi="4"] [data-pf-path="label"]');
    lbl.value = 'A'.repeat(30);
    await lbl.dispatch('change');
    assert.equal(state.drafts[4].proposed.label.length, AIG.APP_LABEL_MAX);

    // Trigger add & remove
    const ta = host.querySelector('[data-pi="5"] [data-pf-kind="trigadd"]');
    ta.value = 'every';
    await ta.dispatch('change');
    assert.equal(state.drafts[5].proposed.length, 1);
    await host.querySelector('[data-pi="5"] [data-pf-act="del"]').dispatch('click');
    assert.equal(state.drafts[5].proposed.length, 0);
    ctrl.destroy();

    // renderTextDiffHtml escapes XSS and redacts spoilers across split ops
    const xssDiff = UIPROP.renderTextDiffHtml('<b>old</b>', '<img src=x onerror=alert(1)>');
    assert.ok(!xssDiff.includes('<img') && !xssDiff.includes('<b>'));
    assert.ok(xssDiff.includes('&lt;'));
    assert.ok(UIPROP.renderTextDiffHtml('old', '<img src=x onerror=alert(1)>').includes('&lt;img'));
    const spDiff = UIPROP.renderTextDiffHtml('Hello Aurelia', 'Hello Aurelia Vance', { m });
    assert.ok(!spDiff.includes('Aurelia'));
    assert.ok(spDiff.includes(UIPROP.REDACTED_TEXT));
});

test('P5.2: sealed hideFromMe mystery & spoiler-safe options/attributes/redacted inputs', async () => {
    resetSt();
    makeChat();
    const prop = AIP.normalizeProposal({
        kind: 'mystery',
        items: [
            {
                id: 'obsidian_harbor_syndicate_boss',
                key: 'mystery',
                label: 'Mystery Aurelia Vance',
                type: 'mystery',
                reason: 'Linked to obsidian_harbor_syndicate_boss',
                now: null,
                proposed: {
                    name: 'Lantern', handle: 'lnt', emoji: '🎭', bio: 'Quiet',
                    mystery: {
                        linkedTo: '', decide: 'ai', hints: 'subtle', hideFromMe: true,
                        truth: AIG.SEALED_PLACEHOLDER, motive: AIG.SEALED_PLACEHOLDER,
                        endgame: AIG.SEALED_PLACEHOLDER, knows: AIG.SEALED_PLACEHOLDER,
                        nextHint: AIG.SEALED_PLACEHOLDER,
                    },
                },
                checked: true,
                meta: {
                    hideFromMe: true, sealed: true, sealedToken: 'tok_secret_123',
                    sealedFields: ['truth', 'linkedTo', 'motive', 'endgame', 'knows', 'nextHint'],
                },
            },
            {
                id: 'subj', key: 'subjects', label: 'Subjects', type: 'multiselect',
                now: [], proposed: ['ghost'],
                options: [['alice', 'Alice'], ['ghost', 'Nightcaller'], ['Aurelia Vance', 'Aurelia Vance']],
                checked: true,
            },
            {
                id: 'note', key: 'note', label: 'Note', type: 'text',
                now: 'obsidian_harbor_syndicate_boss',
                proposed: 'revenge_for_sunken_ferry',
                checked: true,
            },
        ],
    });
    const host = makeNode('div');
    const state = UIPROP.createReviewState(prop, IDX.api);
    const html = UIPROP.renderProposalReview(prop, IDX.api, { state });
    assertCleanHtml(html, 'sealed-review');
    assert.ok(html.includes(AIG.SEALED_PLACEHOLDER));
    assert.ok(!html.includes('obsidian_harbor_syndicate_boss'));
    assert.ok(!html.includes('revenge_for_sunken_ferry'));
    assert.ok(!html.includes('Aurelia Vance'));
    assert.ok(!html.includes('value="ghost"'));
    assert.ok(!html.includes('ghost'), 'hidden mystery id must not appear anywhere in HTML');
    assert.ok(!html.includes('Nightcaller'), 'hidden mystery name must not appear in HTML');
    assert.ok(!html.includes('tok_secret_123'));

    host.innerHTML = html;
    const ctrl = UIPROP.bindProposalReview(host, IDX.api, state);

    // Untouched sealed fields preserve sealedToken and never send SEALED_PLACEHOLDER
    let sel = ctrl.getSelectedItems();
    assert.equal(sel[0].meta.sealedToken, 'tok_secret_123');
    assert.equal(sel[0].proposed.mystery.truth, undefined);
    assert.ok(!JSON.stringify(sel[0].proposed).includes(AIG.SEALED_PLACEHOLDER));

    // Explicit user replacement on a sealed field is kept
    const truthInp = host.querySelector('[data-pf-sfield="truth"]');
    truthInp.value = 'Custom author truth';
    await truthInp.dispatch('change');
    sel = ctrl.getSelectedItems();
    assert.equal(sel[0].proposed.mystery.truth, 'Custom author truth');
    assert.equal(sel[0].proposed.mystery.motive, undefined);
    assert.deepEqual(sel[0].meta.sealedReplaced, ['truth']);

    // Redacted input uses placeholder (not prefilled value) and is not overwritten on empty/placeholder change
    const noteInp = host.querySelector('[data-pi="2"] [data-pf-kind="str"]');
    assert.equal(noteInp.value, '');
    assert.equal(noteInp.placeholder, UIPROP.REDACTED_TEXT);
    await noteInp.dispatch('change');
    assert.equal(state.drafts[2].proposed, 'revenge_for_sunken_ferry');
    noteInp.value = UIPROP.REDACTED_TEXT;
    await noteInp.dispatch('change');
    assert.equal(state.drafts[2].proposed, 'revenge_for_sunken_ferry');
    ctrl.destroy();

    // Real propose.run('mystery') -> edit sealed truth -> real applyProposal keeps sealed motive & hideFromMe
    const mReal = IDX.state.memory.mem;
    stCtx.generateRaw = async () => JSON.stringify({
        name: 'Fogbell', handle: 'fogbell', emoji: '🔔', bio: 'Sends weather riddles.',
        mystery: {
            linkedTo: 'alice', decide: 'ai', hints: 'subtle', voice: 'short lines',
            brief: 'Speaks in tide metaphors.',
            truth: 'Original sealed truth', motive: 'Original sealed motive',
            endgame: 'Harbor reveal', knows: 'Shift logs', nextHint: 'Brass bell',
        },
    });
    const runMy = await IDX.api.propose.run('mystery', { hideFromMe: true });
    assert.equal(runMy.ok, true);
    const rHost = makeNode('div');
    const rState = UIPROP.createReviewState(runMy.proposal, IDX.api);
    rHost.innerHTML = UIPROP.renderProposalReview(runMy.proposal, IDX.api, { state: rState });
    assert.ok(!rHost.innerHTML.includes('Original sealed truth'));
    assert.ok(!rHost.innerHTML.includes('Original sealed motive'));
    const rCtrl = UIPROP.bindProposalReview(rHost, IDX.api, rState);
    const rTruth = rHost.querySelector('[data-pf-sfield="truth"]');
    rTruth.value = 'Custom author truth';
    await rTruth.dispatch('change');
    const apRes = await rCtrl.applyTicked();
    assert.equal(apRes.ok, true, apRes.error || 'applyProposal failed');
    const created = Object.values(mReal.cast).find(c => c && c.name === 'Fogbell');
    assert.ok(created && created.mystery);
    assert.equal(created.mystery.hideFromMe, true);
    assert.equal(created.mystery.truth, 'Custom author truth');
    assert.equal(created.mystery.motive, 'Original sealed motive');
    assert.ok(!JSON.stringify(created.mystery).includes(AIG.SEALED_PLACEHOLDER));
    rCtrl.destroy();
});

test('P5.2: openAiPropose Phase A (0 AI calls, estimate, batch guard), Phase B (bulk, apply, rerun, undo, alive, onClosing)', async () => {
    resetSt();
    makeChat();
    const calls = [];
    const applied = [];
    const undone = [];
    let undoList = [];
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        propose: Object.assign({}, IDX.api.propose, {
            run: async (kind, opts) => {
                calls.push({ kind, opts: Object.assign({}, opts) });
                if (opts.estimateOnly) {
                    return {
                        ok: true, estimateOnly: true,
                        sources: [
                            { id: 'card', label: 'Character card', available: true, count: 1, tokens: 120, selected: true },
                            { id: 'lore', label: 'Active lorebooks', available: false, count: 0, tokens: 0, selected: false },
                        ],
                        estimate: {
                            inputTokens: 300, outputTokens: 200, totalTokens: 500,
                            tier: 'fast', profile: 'Free Flash', isFree: true, cost: 0,
                            calls: kind === 'batchProfiles' ? (opts.ids || []).length : 1,
                            overContext: true, warning: 'Exceeds limit',
                        },
                    };
                }
                return {
                    ok: true,
                    proposal: AIP.normalizeProposal({
                        kind,
                        items: [
                            { id: 'a', key: 'a', label: 'Changed', type: 'text', now: 'old', proposed: 'new', checked: true },
                            { id: 'b', key: 'b', label: 'Same', type: 'text', now: 'same', proposed: 'same', checked: false },
                        ],
                    }),
                };
            },
        }),
        applyProposal: async (_p, items, opts) => {
            applied.push({ items, opts });
            undoList = [{ id: 'pu_1', label: 'Style update' }];
            return { ok: true, appliedCount: items.length, undoId: 'pu_1' };
        },
        undoProposal: async id => {
            undone.push(id);
            undoList = undoList.filter(x => x.id !== id);
            return { ok: true, id, label: 'Style update' };
        },
        proposalUndoList: () => undoList,
    });

    let closingCalled = false;
    stCtx.callGenericPopup = async (box, _type, _v, popOpts) => {
        await flush();
        assertCleanHtml(box.innerHTML, 'propose-modal-phase-a');
        // Phase A: 0 real AI calls
        assert.ok(calls.every(c => c.opts.estimateOnly === true));
        assert.ok(box.querySelector('[data-prop-src="card"]').checked);
        assert.equal(box.querySelector('[data-prop-src="lore"]').disabled, true);
        assert.ok(box.querySelector('[data-prop-est-cost]').textContent.includes('$0 free'));
        assert.ok(box.querySelector('[data-prop-est-calls]').textContent.includes('2 AI calls'));
        assert.ok(box.querySelector('[data-prop-overctx]'));

        // Unticking all characters disables Propose without calling run(ids: [])
        const before = calls.length;
        await box.querySelector('[data-prop-ids="none"]').dispatch('click');
        assert.equal(box.querySelector('[data-prop-go]').disabled, true);
        assert.equal(calls.length, before);
        await box.querySelector('[data-prop-ids="all"]').dispatch('click');
        assert.equal(box.querySelector('[data-prop-go]').disabled, false);

        // Run -> Phase B
        await box.querySelector('[data-prop-go]').dispatch('click');
        assertCleanHtml(box.innerHTML, 'propose-modal-phase-b');
        assert.ok(box.querySelector('[data-prop-review]'));
        assert.equal(calls.filter(c => !c.opts.estimateOnly).length, 1);

        // Bulk controls
        await box.querySelector('[data-prop-act="clear"]').dispatch('click');
        assert.equal(box.querySelector('[data-prop-act="apply"]').disabled, true);
        await box.querySelector('[data-prop-act="all"]').dispatch('click');
        assert.ok(box.querySelector('[data-prop-act="apply"]').textContent.includes('(2)'));
        await box.querySelector('[data-prop-act="changed"]').dispatch('click');
        assert.ok(box.querySelector('[data-prop-act="apply"]').textContent.includes('(1)'));

        // Apply & 1-click Undo
        await box.querySelector('[data-prop-act="apply"]').dispatch('click');
        assert.equal(applied.length, 1);
        assert.ok(box.querySelector('[data-prop-act="undo-last"]'));
        assert.ok(box.querySelector('[data-undo-bar]'));
        await box.querySelector('[data-prop-act="undo-last"]').dispatch('click');
        assert.deepEqual(undone, ['pu_1']);

        // Re-run
        await box.querySelector('[data-prop-act="rerun"]').dispatch('click');
        assert.equal(calls.filter(c => !c.opts.estimateOnly).length, 2);

        // onClosing cleanup
        assert.equal(typeof popOpts.onClosing, 'function');
        assert.equal(popOpts.onClosing(), true);
        closingCalled = true;
        assert.equal(box._listenerEntries('click').length, 0);
        return true;
    };

    const res = await UIPROP.openAiPropose(api, 'batchProfiles', { title: 'Batch' });
    assert.equal(closingCalled, true);
    assert.equal(res.undone, true);

    // Pre-supplied proposal skips Phase A with 0 run calls
    calls.length = 0;
    stCtx.callGenericPopup = async box => {
        assert.ok(box.querySelector('[data-prop-review]'));
        return true;
    };
    await UIPROP.openAiPropose(api, 'style', { proposal: AIP.normalizeProposal({ kind: 'style', items: [] }) });
    assert.equal(calls.length, 0);

    // alive() blocks apply after chatEpoch change
    applied.length = 0;
    stCtx.callGenericPopup = async box => {
        IDX.state.chatEpoch++;
        await box.querySelector('[data-prop-act="apply"]').dispatch('click');
        return true;
    };
    await UIPROP.openAiPropose(api, 'style', {
        proposal: AIP.normalizeProposal({ kind: 'style', items: [{ id: 'x', key: 'x', label: 'X', type: 'text', now: '', proposed: 'y', checked: true }] }),
    });
    assert.equal(applied.length, 0);

    // Corrupt card theme prompts confirmDialog and retries with force: true
    let cardAttempts = 0;
    const cardApi = Object.assign(Object.create(api), api, {
        cardThemeInfo: () => ({ available: true, kind: 'card', corrupt: true, error: 'Corrupt theme JSON' }),
        applyProposal: async (_p, _items, opts) => {
            cardAttempts++;
            if (!opts.force) return { ok: false, corrupt: true, error: 'Corrupt theme file' };
            return { ok: true, appliedCount: 1, undoId: 'pu_card' };
        },
    });
    let popDepth = 0;
    stCtx.callGenericPopup = async box => {
        popDepth++;
        if (popDepth === 1) {
            await box.querySelector('[data-prop-act="apply"]').dispatch('click');
            return true;
        }
        return true; // confirm overwrite
    };
    const cr = await UIPROP.openAiPropose(cardApi, 'appTheme', {
        target: 'card',
        proposal: AIP.normalizeProposal({ kind: 'appTheme', target: 'card', items: [{ id: 'chats', key: 'app:chats', label: 'Chats', type: 'appSkin', proposed: { id: 'chats', label: 'Ping', icon: '💬', color: '#0ea5e9' }, checked: true }] }),
    });
    assert.equal(cardAttempts, 2);
    assert.equal(cr.applied, true);
});

test('P5.2: openStorySetup 5 steps, API-mix presets, optInApps, starters OFF, banners, and SETTINGS_CATALOG', async () => {
    const s = resetSt();
    makeChat();
    AIP.registerThemeProposeProvider({
        label: 'Phase 6A Skin',
        fields: [{ key: 'includeWallpaper', label: 'Include wallpaper', type: 'boolean', default: true }],
    });
    const runCalls = [];
    const presetCalls = [];
    const setupCalls = [];
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        setupStatus: () => ({ hasChat: true, pending: true, stepsDone: { basics: true } }),
        cardThemeInfo: () => ({ available: true, kind: 'group', hasTheme: true, loaded: true, label: 'Crew', appSkinCount: 3 }),
        propose: Object.assign({}, IDX.api.propose, {
            optInApps: () => [{ id: 'weather', label: 'Weather', icon: '🌦', desc: 'Forecast', enabled: true, kind: 'setting' }],
            run: async (kind, opts) => {
                runCalls.push({ kind, opts: Object.assign({}, opts) });
                if (opts.estimateOnly) {
                    return { ok: true, estimateOnly: true, sources: [], estimate: { inputTokens: 100, outputTokens: 100, totalTokens: 200, calls: (kind === 'setup:cast' && opts.mode === 'profiles') ? opts.ids.length : 1, tier: 'standard' } };
                }
                if (kind === 'setup:apps') {
                    return {
                        ok: true,
                        proposal: AIP.normalizeProposal({
                            kind: 'setup:apps',
                            items: [
                                { id: 'rule:0', key: 'rule:0', label: 'Starter rule', type: 'rule', proposed: { name: 'Starter rule', enabled: true }, checked: true },
                                { id: 'feed:news', key: 'feed:news', label: 'News', type: 'feed', proposed: { key: 'news', mode: 'day', enabled: true }, checked: true },
                                { id: 'arc:0', key: 'arc:0', label: 'Starter arc', type: 'arc', proposed: { name: 'Starter arc', status: 'active', enabled: true }, checked: true },
                            ],
                        }),
                    };
                }
                return { ok: true, proposal: AIP.normalizeProposal({ kind, items: [] }) };
            },
        }),
        applyApiMixPreset: (key, opts) => { presetCalls.push({ key, opts }); return { ok: true, appliedCount: 4, undoId: 'pu_amx' }; },
        undoProposal: async id => { setupCalls.push(['undo', id]); return { ok: true, id, label: 'Preset' }; },
        applySetupStep: async (step, items, opts) => { setupCalls.push(['applyStep', step, items, opts]); return { ok: true, appliedCount: items.length }; },
        dismissStorySetup: async opts => { setupCalls.push(['dismiss', opts]); },
        completeStorySetup: async opts => { setupCalls.push(['complete', opts]); },
    });

    stCtx.callGenericPopup = async (box, _t, _v, popOpts) => {
        await flush();
        assertCleanHtml(box.innerHTML, 'wizard-step-basics');
        assert.equal(box.querySelectorAll('[data-su-step]').length, 5);
        assert.ok(box.querySelector('[data-su-step="basics"]').classList.contains('is-done'));
        assert.ok(runCalls.every(c => c.opts.estimateOnly === true), 'zero auto AI calls');

        // Step 1: API-mix preset preview & apply (keep current omitted, null profile skipped)
        const fastSel = box.querySelector('[data-amx-tier="fast"]');
        const fastOpts = fastSel.querySelectorAll('option');
        assert.equal(fastOpts.length, 4); // keep + inherit + 2 valid profiles
        assert.ok(!fastOpts[2].value.includes('prof-free'), 'profile option id must be tokenized');
        fastSel.value = fastOpts[2].value;
        await fastSel.dispatch('change');
        await box.querySelector('[data-amx-act="preview"]').dispatch('click');
        assert.ok(box.querySelector('[data-amx-preview] [data-prop-review]'));
        await box.querySelector('[data-amx-act="apply"]').dispatch('click');
        assert.equal(presetCalls.length, 1);
        assert.deepEqual(presetCalls[0].opts.tierProfiles, { fast: 'prof-free' });
        assert.ok(box.querySelector('[data-amx-act="undo"]'));
        await box.querySelector('[data-amx-act="undo"]').dispatch('click');
        assert.ok(setupCalls.some(c => c[0] === 'undo' && c[1] === 'pu_amx'));

        // Step 2: World
        await box.querySelector('[data-su-step="world"]').dispatch('click');
        await flush();
        assertCleanHtml(box.innerHTML, 'wizard-step-world');
        await box.querySelector('[data-su-act="propose"]').dispatch('click');
        assert.ok(runCalls.some(c => c.kind === 'setup:world' && !c.opts.estimateOnly));

        // Step 3: Cast -> Batch profiles multi-call estimate
        await box.querySelector('[data-su-step="cast"]').dispatch('click');
        await box.querySelector('[data-su-csub="profiles"]').dispatch('click');
        await flush();
        assertCleanHtml(box.innerHTML, 'wizard-step-cast');
        assert.ok(box.querySelector('[data-prop-est-calls]').textContent.includes('2 AI calls'));

        // Step 4: Social
        await box.querySelector('[data-su-step="social"]').dispatch('click');
        await flush();
        assertCleanHtml(box.innerHTML, 'wizard-step-social');
        await box.querySelector('[data-su-act="propose"]').dispatch('click');
        assert.ok(runCalls.some(c => c.kind === 'setup:social' && !c.opts.estimateOnly));

        // Step 5: Apps -> group target, theme provider, optInApps, starters forced OFF/unchecked
        await box.querySelector('[data-su-step="apps"]').dispatch('click');
        await flush();
        assertCleanHtml(box.innerHTML, 'wizard-step-apps');
        assert.ok(box.innerHTML.includes('This group'));
        assert.ok(box.querySelector('[data-card-theme-info="loaded"]'));
        assert.ok(box.querySelector('[data-prop-theme-provider]'));
        assert.ok(box.querySelector('[data-su-optapps]'));
        await box.querySelector('[data-su-act="save-optapps"]').dispatch('click');
        const applyCall = setupCalls.find(c => c[0] === 'applyStep');
        assert.ok(applyCall);
        assert.equal(applyCall[1], 'apps');
        assert.deepEqual(applyCall[3], { chatEpoch: IDX.state.chatEpoch, chatId: 'chat-p52' });

        await box.querySelector('[data-su-act="propose"]').dispatch('click');
        const chks = box.querySelectorAll('[data-su-review] [data-prop-chk]');
        assert.equal(chks.length, 3);
        assert.ok(chks.every(c => !c.checked), 'all starter items default unchecked');
        assert.equal(box.querySelector('[data-su-opt="enableTicked"]').checked, false);

        // Footer actions
        await box.querySelector('[data-su-act="later"]').dispatch('click');
        await box.querySelector('[data-su-act="never"]').dispatch('click');
        await box.querySelector('[data-su-act="finish"]').dispatch('click');
        assert.equal(popOpts.onClosing(), true);
        return true;
    };

    const out = await UISETUP.openStorySetup(api);
    assert.equal(out.completed, true);
    assert.ok(setupCalls.some(c => c[0] === 'dismiss' && c[1].permanent === false));
    assert.ok(setupCalls.some(c => c[0] === 'dismiss' && c[1].permanent === true));
    assert.ok(setupCalls.some(c => c[0] === 'complete'));

    // Banner, Drawer button, and registerStorySetupOpener
    assert.ok(UISETUP.setupBannerHtml(api).includes('data-setup-banner'));
    assert.equal(UISETUP.setupBannerHtml({ setupStatus: () => ({ pending: false }) }), '');
    const dh = SETUI.drawerHtml(s, api);
    const dNode = assertCleanHtml(dh, 'drawer-pending');
    assert.equal(dNode.querySelector('[data-setup-btn]').hidden, false);

    const extHost = makeNode('div', { id: 'extensions_settings2' });
    docObj.getElementById = id => (id === 'extensions_settings2' ? extHost : null);
    await UI.initSettingsUi(IDX.api);
    assert.equal(IDX.api.getStorySetupOpener(), UISETUP.openStorySetup);

    // SETTINGS_CATALOG entries reachable in chat & no-chat with valid selectors
    const suChat = STUDIO.searchStudio('Story Setup Wizard', IDX.api, { hasChat: true });
    const suNoChat = STUDIO.searchStudio('Story Setup Wizard', IDX.api, { hasChat: false });
    const amxNoChat = STUDIO.searchStudio('API-mix', IDX.api, { hasChat: false });
    assert.ok(suChat.some(h => h.selector === '[data-storysetup]'));
    assert.ok(suNoChat.some(h => h.hub === 'settings' && h.sub === 'weather' && h.selector === '[data-storysetup]'));
    assert.ok(amxNoChat.some(h => h.hub === 'settings' && h.sub === 'costs' && h.costSub === 'routing' && h.selector === '[data-apimix-panel]'));
    assert.ok(SETUI.weatherSettingsHtml(s, IDX.api, { hasChat: false }).includes('data-storysetup="1"'));
    const ovHtml = UIINBOX.overviewHtml(api);
    assertCleanHtml(ovHtml, 'overview-html');
    assert.ok(ovHtml.includes('data-storysetup="1"'));

    // Wizard no-chat mode: clean HTML, API-mix applies with scope: 'global', no auto AI calls
    const savedMem = IDX.state.memory.mem;
    IDX.state.memory.mem = null;
    IDX.state.settingsScope = 'chat';
    const ncPresets = [];
    const ncApi = Object.assign(Object.create(IDX.api), IDX.api, {
        setupStatus: () => ({ hasChat: false, pending: false, stepsDone: {} }),
        applyApiMixPreset: (key, opts) => { ncPresets.push([key, opts]); return { ok: true, appliedCount: 1, undoId: 'pu_nc' }; },
    });
    stCtx.callGenericPopup = async box => {
        await flush();
        assertCleanHtml(box.innerHTML, 'wizard-no-chat');
        const applyBtn = box.querySelector('[data-amx-act="apply"]');
        if (applyBtn) await applyBtn.dispatch('click');
        return true;
    };
    await UISETUP.openStorySetup(ncApi);
    assert.equal(ncPresets.length, 1);
    assert.equal(ncPresets[0][1].scope, 'global');
    IDX.state.memory.mem = savedMem;
});

test('P5.2: ui-canon diff, editable rewrite, undo + modified-since confirm, and redacted toasts', async () => {
    resetSt();
    const m = makeChat();
    m.conflicts = [
        { id: 'c1', src: 'lore', book: 'City', comment: 'Pier', factSrc: 'story', winner: 'story', fact: 'Pier 4 closed', excerpt: 'Pier 4 is open.', fix: 'Mark closed', rewrite: 'Pier 4 is closed.', status: 'open' },
        { id: 'c2', src: 'lore', book: 'City', comment: 'Secret', factSrc: 'story', winner: 'story', fact: 'Safe', excerpt: 'Old', fix: 'Fix', rewrite: 'Aurelia Vance runs it', status: 'open' },
        { id: 'c3', src: 'lore', book: 'City', comment: 'Dock', fact: 'Updated dock', status: 'edited', fixedIn: 'City' },
    ];
    const actions = [];
    let undoTry = 0;
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        canUndoConflict: x => x.id === 'c3',
        conflictAction: async (id, act, opts) => {
            actions.push([id, act, opts]);
            if (act === 'undo') {
                undoTry++;
                if (undoTry === 1) return { ok: false, reason: 'modified-since', error: 'Changed by Aurelia Vance' };
                return { ok: true, reason: 'restored' };
            }
            return { ok: true };
        },
    });
    const html = UICANON.canonPanel(IDX.state.memory, api, { open: true });
    const host = assertCleanHtml(html, 'canon-panel');
    assert.ok(host.querySelector('[data-cid="c1"] .phx-diff-add'));
    assert.ok(!html.includes('Aurelia Vance'));

    // Edited rewrite passed to conflictAction
    const ta1 = host.querySelector('[data-cid="c1"] [data-cf-rewrite]');
    ta1.value = 'Pier 4 is sealed.';
    await UICANON.canonClick(host.querySelector('[data-cid="c1"] [data-cact="edit"]'), IDX.state.memory, api);
    assert.deepEqual(actions[0], ['c1', 'edit', { rewrite: 'Pier 4 is sealed.' }]);

    // Redacted rewrite placeholder is NOT passed as literal rewrite
    await UICANON.canonClick(host.querySelector('[data-cid="c2"] [data-cact="edit"]'), IDX.state.memory, api);
    assert.deepEqual(actions[1], ['c2', 'edit', undefined]);

    // Undo with modified-since confirm -> force: true (and confirm message is redacted!)
    let confirmMsg = '';
    stCtx.callGenericPopup = async msg => { confirmMsg = String(msg); return true; };
    await UICANON.canonClick(host.querySelector('[data-cid="c3"] [data-cact="undo"]'), IDX.state.memory, api);
    assert.ok(!confirmMsg.includes('Aurelia Vance'));
    assert.deepEqual(actions[2], ['c3', 'undo', { quiet: true }]);
    assert.deepEqual(actions[3], ['c3', 'undo', { force: true, quiet: true }]);
    assert.ok(toasts.length > 0 && toasts.every(t => t.opts && t.opts.escapeHtml === true));
});

test('P5.2: ui-lore editable WI levers, badInput, BAD_KEYS, hideFromMe knowers, __none__ warning, and approveLore', async () => {
    resetSt();
    const m = makeChat();
    m.loreInbox = [{
        id: 'li1', book: 'City', knowers: ['alice', 'ghost'],
        entry: { comment: '[PhoneSim] Pier', content: 'Quiet at night', key: ['pier'], keysecondary: [], position: 0, depth: 4, order: 100, probability: 100 },
    }, {
        id: 'li2', book: 'City', knowers: ['alice'],
        entry: { comment: '[PhoneSim] Gate', content: 'Locked', key: ['gate'], keysecondary: [], position: 0, depth: 4, order: 100, probability: 100 },
    }];
    const approved = [];
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        approveLore: async (id, patch) => {
            approved.push([id, patch]);
            m.loreInbox = m.loreInbox.filter(x => x.id !== id);
            return { ok: true, book: 'City' };
        },
    });
    const host = makeNode('div');
    UILORE.renderLoreTab(host, api, {});
    assertCleanHtml(host.innerHTML, 'lore-tab');
    const adv = host.querySelector('details[data-dkey="lore-wi-li1"]');
    assert.ok(adv && !adv.open, 'advanced WI levers collapsed by default');
    for (const k of ['comment', 'keys', 'secondaryKeys', 'content', 'strategy', 'position', 'book', 'enabled', 'depth', 'role', 'order', 'logic', 'recursion', 'probability', 'sticky', 'cooldown', 'delay', 'scanDepth', 'wholeWords', 'caseSensitive']) {
        assert.ok(host.querySelector(`[data-li="li1"] [data-le="${k}"]`), `missing WI lever ${k}`);
    }
    // hideFromMe knower omitted from checkboxes yet preserved on update
    assert.equal(host.querySelector('[data-li="li1"] [data-le-kn="ghost"]'), null);
    assert.ok(host.querySelector('[data-li="li1"] [data-le-hidden-kn]'));
    const aliceKn1 = host.querySelector('[data-li="li1"] [data-le-kn="alice"]');
    aliceKn1.checked = false;
    await aliceKn1.dispatch('change');
    assert.deepEqual(m.loreInbox[0].knowers, ['ghost']);

    // Empty knowers falls back to ['__none__'] and shows warning
    const aliceKn2 = host.querySelector('[data-li="li2"] [data-le-kn="alice"]');
    aliceKn2.checked = false;
    await aliceKn2.dispatch('change');
    assert.deepEqual(m.loreInbox[1].knowers, ['__none__']);
    assert.ok(host.querySelector('[data-li="li2"] [data-lore-warn]').innerHTML.includes('__none__'));

    // Blank/badInput numeric guard & nullable scanDepth
    const depth = host.querySelector('[data-li="li1"] [data-le="depth"]');
    depth.value = '';
    depth.validity = { badInput: true };
    await depth.dispatch('change');
    assert.equal(depth.value, '4');
    const sd = host.querySelector('[data-li="li1"] [data-le="scanDepth"]');
    sd.value = '';
    await sd.dispatch('change');
    assert.equal(api.readLoreDraftLevers(m.loreInbox[0]).scanDepth, null);

    // BAD_KEYS rejected
    const fake = makeNode('input', { 'data-le': '__proto__', value: 'evil' });
    const badRes = UILORE.applyLoreDraftInput(host.querySelector('[data-li="li1"]'), fake, m.loreInbox[0], api);
    assert.equal(badRes.ok, false);

    // Approve passes patch and surfaces __none__ warning
    toasts.length = 0;
    await host.querySelector('[data-li="li2"] [data-lo="approve"]').dispatch('click');
    assert.equal(approved.length, 1);
    assert.equal(approved[0][0], 'li2');
    assert.ok(toasts.some(t => t.level === 'warning' && t.opts && t.opts.escapeHtml === true));
});

test('P5.2: ui-assist inputs, skip rules, outside-label placement, busy state, epoch/isConnected guard, estimate, and undo', async () => {
    resetSt();
    makeChat();
    const wrap = makeNode('div', { class: 'phx-cast-edit' });
    wrap.innerHTML = `
      <label>Role <input class="text_pole" data-f="role" value="clerk"></label>
      <input class="text_pole" data-assist="1" value="custom">
      <input class="text_pole" data-s="images.style" value="film">
      <input class="text_pole" data-ap="label" value="SkipLabel">
      <input class="text_pole" type="password" data-f="role" value="pw">
      <input class="text_pole" data-f="vibe" readonly value="ro">
      <input class="text_pole" data-f="title" disabled value="dis">
      <input class="text_pole" data-sec="names" data-f="role" value="sec">
      <input class="text_pole" data-search="1" data-assist="1" value="q">
      <input class="text_pole" data-no-assist="1" data-f="desc" value="no">
      <details class="phx-spoiler"><summary>Spoilers</summary><input class="text_pole" data-f="hook" value="hid"></details>
      <textarea class="text_pole" data-pm="narrativeNote">clue</textarea>
    `;
    const reqs = [];
    let pending = null;
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        assistField: async req => {
            reqs.push(req);
            if (req.estimateOnly) return { inputTokens: 80, outputTokens: 120, totalTokens: 200, tier: 'fast', isFree: true, calls: 1 };
            if (pending) return pending.promise;
            return req.mode === 'suggest' ? ['harbor clerk', 'night clerk'] : 'dockmaster';
        },
    });
    UIASSIST.enhanceAssist(wrap, api);
    assert.equal(wrap.querySelectorAll('label button').length, 0, '.phx-aibar must never sit inside <label>');
    assert.equal(wrap.querySelectorAll('.phx-aibar').length, 4); // role, data-assist=1, images.style, narrativeNote

    // Busy state + generate + 1-click undo
    const roleInp = wrap.querySelector('[data-f="role"]');
    const events = [];
    roleInp.addEventListener('input', () => events.push('input'));
    roleInp.addEventListener('change', () => events.push('change'));
    const bar = wrap.querySelectorAll('.phx-aibar')[0];
    const genBtn = bar.querySelector('[data-ai="generate"]');
    const undoBtn = bar.querySelector('[data-ai="undo"]');
    assert.equal(undoBtn.hidden, true);

    pending = deferred();
    const gp = genBtn.dispatch('click');
    assert.equal(genBtn.disabled, true);
    assert.equal(bar.classList.contains('is-busy'), true);
    assert.equal(bar.getAttribute('aria-busy'), 'true');
    pending.resolve('dockmaster');
    await gp;
    pending = null;
    assert.equal(genBtn.disabled, false);
    assert.equal(bar.classList.contains('is-busy'), false);
    assert.equal(roleInp.value, 'dockmaster');
    assert.equal(undoBtn.hidden, false);
    assert.deepEqual(events, ['input', 'change']);

    events.length = 0;
    await undoBtn.dispatch('click');
    assert.equal(roleInp.value, 'clerk');
    assert.equal(undoBtn.hidden, true);
    assert.deepEqual(events, ['input', 'change']);

    // Suggest popup shows pre-flight estimate (0 real calls until Get ideas)
    reqs.length = 0;
    stCtx.callGenericPopup = async (box, _t, _v, popOpts) => {
        await flush();
        assert.ok(reqs.length > 0 && reqs.every(r => r.estimateOnly === true), 'only estimateOnly calls before [data-go]');
        assert.ok(box.querySelector('[data-prop-est-tok]'));
        await box.querySelector('[data-go]').dispatch('click');
        assert.equal(popOpts.onClosing(), true);
        return true;
    };
    await bar.querySelector('[data-ai="suggest"]').dispatch('click');
    assert.equal(roleInp.value, 'harbor clerk');

    // isConnected === false and chatEpoch change guard writes and undo
    roleInp.isConnected = false;
    await genBtn.dispatch('click');
    assert.equal(roleInp.value, 'harbor clerk');
    roleInp.isConnected = true;
    IDX.state.chatEpoch++;
    await undoBtn.dispatch('click');
    assert.equal(roleInp.value, 'harbor clerk');
    assert.equal(undoBtn.hidden, true);
    assert.equal(undoBtn.hasAttribute('hidden'), true);
});

test('P5.2: wired AI-assist triggers across profiles, web, npcs, people, rules, plot, arcs, apps, images, settings, budget', async () => {
    const s = resetSt();
    const m = makeChat();
    const seenKinds = [];
    const seenCalls = [];
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        propose: Object.assign({}, IDX.api.propose, {
            run: async (kind, opts) => {
                seenKinds.push(kind);
                seenCalls.push({ kind, opts: Object.assign({}, opts) });
                if (opts.estimateOnly) return { ok: true, estimateOnly: true, sources: [], estimate: { inputTokens: 50, outputTokens: 50, totalTokens: 100, calls: 1 } };
                if (kind === 'rules') {
                    return { ok: true, proposal: AIP.normalizeProposal({ kind: 'rules', items: [{ id: 'r_new', key: 'r_new', label: 'New R', type: 'rule', proposed: { id: 'r_new', name: 'New R', enabled: false }, checked: true }] }) };
                }
                return { ok: true, proposal: AIP.normalizeProposal({ kind, items: [] }) };
            },
        }),
        applyProposal: async (prop, items) => {
            if (prop.kind === 'rules') {
                m.rules = m.rules || [];
                for (const it of items) m.rules.push(IDX.api.newRule({ id: 'r_added', name: it.proposed.name }));
                return { ok: true, appliedCount: items.length, undoId: 'pu_r' };
            }
            return { ok: true, appliedCount: items.length };
        },
        cardThemeInfo: () => ({ available: false, kind: '' }),
    });
    // ui-profiles: openFillPopup shows all 28 FILL_FIELDS including 8 new ones (entity/secret unchecked for character)
    let fillHtml = '';
    stCtx.callGenericPopup = async box => { await flush(); fillHtml = box.innerHTML; return true; };
    await UIPROF.openFillPopup('alice', api);
    assert.equal(PROF.FILL_FIELDS.length, 28);
    const fillNode = assertCleanHtml(fillHtml, 'fill-popup-alice');
    for (const k of ['role', 'places', 'area', 'work', 'entity', 'secret', 'memories', 'offLifeOff']) {
        assert.ok(fillHtml.includes(`data-prop-field="${k}"`), `missing fill field ${k}`);
    }
    assert.equal(fillNode.querySelector('[data-prop-field="entity"]').checked, false);
    assert.equal(fillNode.querySelector('[data-prop-field="secret"]').checked, false);
    const flushPopup = async () => { await flush(); return true; };
    stCtx.callGenericPopup = flushPopup;
    const netHost = makeNode('div');
    UIPROF.renderNetworksTab(netHost, api, {});
    assertCleanHtml(netHost.innerHTML, 'networks-tab');
    await netHost.querySelector('[data-na="suggest"]').dispatch('click');
    assert.ok(UIPROF.profileKindBar(m.cast.alice).includes('data-act="newmystery"'));

    // ui-web: data-rm-err capture listener (non-bubbling error) + cleanup + webSeed click
    const webHost = makeNode('div');
    let webCleanup = null;
    UIWEB.renderWebTab(webHost, api, { setCleanup: fn => { webCleanup = fn; } });
    assertCleanHtml(webHost.innerHTML, 'web-tab');
    await webHost.querySelector('[data-wseed]').dispatch('click');
    assert.ok(!webHost.innerHTML.includes('onerror='));
    const errEntries = webHost._listenerEntries('error');
    assert.equal(errEntries.length, 1);
    assert.equal(errEntries[0].cap, true, 'error listener must be registered in capture phase');
    let bubbledErr = false;
    const onBub = () => { bubbledErr = true; };
    webHost.addEventListener('error', onBub, false);
    const fakeImg = makeNode('image', { 'data-rm-err': '1' });
    webHost.appendChild(fakeImg);
    await fakeImg.dispatch('error');
    assert.equal(bubbledErr, false, 'error event must not bubble');
    assert.equal(fakeImg.parentNode, null, 'capture error listener removes failing SVG image');
    webHost.removeEventListener('error', onBub, false);
    webCleanup();
    assert.equal(webHost._listenerEntries('error').length, 0);

    // ui-npcs & ui-people
    const npcHtml = UINPC.npcPanel(IDX.state.memory, api, { open: true });
    const npcHost = assertCleanHtml(npcHtml, 'npc-panel');
    await UINPC.npcClick(npcHost.querySelector('[data-nact="suggest-social"]'), api);
    const pplHost = assertCleanHtml(UIPEOPLE.peopleSection(m.cast.alice, m, api), 'people-sec');
    await UIPEOPLE.peopleClick(pplHost.querySelector('[data-pa="suggest-nets"]'), m.cast.alice, IDX.state.memory, api);

    // ui-rules: suggestRulesFlow returns added rules + fillRule button click
    stCtx.callGenericPopup = async box => {
        await box.querySelector('[data-prop-go]').dispatch('click');
        await box.querySelector('[data-prop-act="apply"]').dispatch('click');
        return true;
    };
    const added = await UIRULES.suggestRulesFlow(api, 'rain');
    assert.equal(added.length, 1);
    assert.equal(added[0].id, 'r_added');
    stCtx.callGenericPopup = flushPopup;
    const rHost = makeNode('div');
    UIRULES.renderRulesTab(rHost, api, { openRule: 'r_added' });
    assertCleanHtml(rHost.innerHTML, 'rules-tab');
    await rHost.querySelector('[data-ra="fill"]').dispatch('click');

    // ui-plot: sharedFeeds (forceOff: true) & appActivity
    const pHost = makeNode('div');
    UIPLOT.renderEventsTab(pHost, api, { focusEvent: '__cadence' });
    assertCleanHtml(pHost.innerHTML, 'events-tab');
    const beforePlotFeeds = seenCalls.length;
    await pHost.querySelector('[data-ev="suggestfeeds"]').dispatch('click');
    const plotFeedCall = seenCalls.slice(beforePlotFeeds).find(c => c.kind === 'sharedFeeds');
    assert.ok(plotFeedCall && plotFeedCall.opts.forceOff === true, 'ui-plot sharedFeeds must pass forceOff: true');
    await pHost.querySelector('[data-ev="suggestact"]').dispatch('click');

    // ui-arcs: arcIdeas, single previewstages (no duplicate draft in prod), compilebrief, lockedPlot, new mystery
    const aHost = makeNode('div');
    UIARCS.renderQuestsTab(aHost, api, { questSel: 'q1', idSuffix: '_s2' });
    assertCleanHtml(aHost.innerHTML, 'arcs-tab');
    assert.ok(aHost.querySelector('#phx-arc-ll_s2-q1'), 'arc lockLabel id includes idSuffix');
    assert.equal(aHost.querySelector('[data-q="draft"]'), null, 'no duplicate draft button alongside previewstages');
    assert.ok(/current stage position, completed stages, journal, and clues/i.test(aHost.innerHTML));
    await aHost.querySelector('[data-q="ideas"]').dispatch('click');
    await aHost.querySelector('[data-q="previewstages"]').dispatch('click');
    await aHost.querySelector('[data-q="compilebrief"]').dispatch('click');
    // Legacy draftQuestStages override renders data-q="draft" instead of previewstages
    const legArcApi = Object.assign(Object.create(IDX.api), IDX.api, { draftQuestStages: async () => [] });
    const legArcHost = makeNode('div');
    UIARCS.renderQuestsTab(legArcHost, legArcApi, { questSel: 'q1' });
    assert.ok(legArcHost.querySelector('[data-q="draft"]'));
    assert.equal(legArcHost.querySelector('[data-q="previewstages"]'), null);
    const atHost = makeNode('div');
    UIARCS.renderQuestsTab(atHost, api, { arcSub: 'threads' });
    assertCleanHtml(atHost.innerHTML, 'arcs-threads');
    await atHost.querySelector('[data-lt="extract"]').dispatch('click');
    const amHost = makeNode('div');
    UIARCS.renderQuestsTab(amHost, api, { arcSub: 'mysteries' });
    assertCleanHtml(amHost.innerHTML, 'arcs-mysteries');
    await amHost.querySelector('[data-myact="new"]').dispatch('click');

    // ui-apps: home theme target + cardThemeInfo, appIdeas + chips, bp-propose, app-activity
    m.appIdeas = [{ label: 'TideLog', icon: '🌊', summary: 'Tides for Aurelia Vance', request: 'Build tide app', vibe: 'nautical', kit: '' }];
    const appHost = makeNode('div');
    const appCtrl = UIAPPS.renderAppsTab(appHost, api, { appSel: '__home' });
    assertCleanHtml(appHost.innerHTML, 'apps-home');
    assert.ok(appHost.querySelector('[data-htarget]'));
    assert.ok(appHost.querySelector('[data-card-theme-info="unavailable"]'));
    await appHost.querySelector('[data-aa="hometheme"]').dispatch('click');
    await appHost.querySelector('[data-aa="newform"]').dispatch('click');
    assertCleanHtml(appHost.innerHTML, 'apps-new');
    await appHost.querySelector('[data-aa="app-ideas"]').dispatch('click');
    await appHost.querySelector('[data-aa="bp-propose"]').dispatch('click');
    assert.ok(!appHost.innerHTML.includes('Aurelia Vance'));
    await appHost.querySelector('[data-aa="use-idea"][data-idea-i="0"]').dispatch('click');
    assert.equal(appHost.querySelector('[data-an="request"]').value, 'Build tide app');
    assert.equal(appHost.querySelector('[data-an="label"]').value, 'TideLog');
    const firstAppSel = appHost.querySelector('[data-asel]');
    if (firstAppSel) {
        await firstAppSel.dispatch('click');
        const actBtn = appHost.querySelector('[data-aa="app-activity"]');
        if (actBtn) await actBtn.dispatch('click');
    }
    appCtrl.destroy();

    // ui-images & ui-images-meta: imageStyle + photoTriggers (disabled when loadError or circuit === 'other')
    const imgHost = makeNode('div');
    UIIMG.renderImagesTab(imgHost, api, {});
    assertCleanHtml(imgHost.innerHTML, 'images-tab');
    await imgHost.querySelector('[data-mi="imgstyle"]').dispatch('click');
    const samplePhoto = { key: 'chat/p1.png', id: 'p1', file: 'p1.png', url: '/user/images/p1.png', owner: 'alice', kind: 'photo' };
    IDX.state.media.items = [samplePhoto];
    IDX.state.media.byKey.set(samplePhoto.key, samplePhoto);
    const pmUi = {};
    const pmOk = assertCleanHtml(UIIMGMETA.photoMetaEditorHtml(samplePhoto, api, pmUi), 'pmeta-ok');
    const pmBtn = pmOk.querySelector('[data-pma="suggest-triggers"]');
    assert.equal(pmBtn.disabled, false);
    await UIIMGMETA.handlePhotoMetaClick({ target: pmBtn, preventDefault() {} }, api, pmUi, { alive: () => true, draw: () => {} });
    const pmOther = assertCleanHtml(UIIMGMETA.photoMetaEditorHtml(Object.assign({}, samplePhoto, { circuit: 'other' }), api, {}), 'pmeta-other');
    assert.equal(pmOther.querySelector('[data-pma="suggest-triggers"]').disabled, true);
    IDX.state.media.loadError = { message: 'corrupt index', corrupt: true };
    const pmErr = assertCleanHtml(UIIMGMETA.photoMetaEditorHtml(samplePhoto, api, {}), 'pmeta-err');
    assert.equal(pmErr.querySelector('[data-pma="suggest-triggers"]').disabled, true);
    IDX.state.media.loadError = null;

    // ui-settings (with chat: click detectstyle/extractlocked/suggestfeeds/imgstyle; without chat: disabled)
    const setHost = makeNode('div');
    setHost.innerHTML = SETUI.styleNarratorHtml(s, api, { hasChat: true })
        + SETUI.automationsSettingsHtml(s, api, { hasChat: true })
        + SETUI.picturesSettingsHtml(s, api, { hasChat: true });
    SETUI.bindSettingsEvents(setHost, api, {});
    await setHost.querySelector('[data-ui="detectstyle"]').dispatch('click');
    await setHost.querySelector('[data-ui="extractlocked"]').dispatch('click');
    const beforeSetFeeds = seenCalls.length;
    await setHost.querySelector('[data-ui="suggestfeeds"]').dispatch('click');
    const setFeedCall = seenCalls.slice(beforeSetFeeds).find(c => c.kind === 'sharedFeeds');
    assert.ok(setFeedCall && setFeedCall.opts.forceOff === true, 'ui-settings sharedFeeds must pass forceOff: true');
    await setHost.querySelector('[data-ui="imgstyle"]').dispatch('click');

    for (const expected of [
        'profileFill', 'networksGroups', 'webSeed', 'setup:social', 'rules', 'fillRule',
        'sharedFeeds', 'appActivity', 'arcIdeas', 'arcStages', 'secretBrief', 'lockedPlot',
        'mystery', 'appTheme', 'appIdeas', 'appBlueprint', 'imageStyle', 'photoTriggers', 'style',
    ]) {
        assert.ok(seenKinds.includes(expected), `expected trigger to invoke kind "${expected}", saw: ${[...new Set(seenKinds)].join(', ')}`);
    }

    const stNc = assertCleanHtml(SETUI.styleNarratorHtml(s, api, { hasChat: false }), 'style-nc');
    assert.equal(stNc.querySelector('[data-ui="detectstyle"]').disabled, true);
    const picNc = assertCleanHtml(SETUI.picturesSettingsHtml(s, api, { hasChat: false }), 'pic-nc');
    assert.equal(picNc.querySelector('[data-ui="imgstyle"]').disabled, true);
    const autoNc = assertCleanHtml(SETUI.automationsSettingsHtml(s, api, { hasChat: false }), 'auto-nc');
    assert.equal(autoNc.querySelector('[data-ui="suggestfeeds"]').disabled, true);
    IDX.state.memory.mem = null;
    const ccHtml = UIBUD.costCenterHtml(IDX.api, { sub: 'routing' });
    assertCleanHtml(ccHtml, 'cost-center-routing');
    assert.ok(ccHtml.includes('data-apimix-panel'));
});

test('P5.2A: UA-H1 & UA-M3 — no linkedTo oracle in pickers, uniform tokenization/kv paths, non-char option collision', async () => {
    resetSt();
    const m = makeChat();
    m.networks.push({ id: 'bobnet', name: 'Bob Dockers', type: 'guild' });
    m.events.push({ id: 'evbob', name: 'Bob Gala', enabled: false });
    m.rules = [{ id: 'r1', name: 'Rain ping' }];
    m.appCadence = [{ id: 'c1', space: 'forum' }];

    // Catalog labels omit aboutIds (Bob is ghost.linkedTo and must NOT be redacted out of catalogs)
    const ctx = UIPF.createFieldContext(IDX.api, { aboutIds: ['ghost'] });
    assert.deepEqual(ctx.people.map(([, l]) => l), ['Alice', 'Bob']);
    assert.ok(ctx.networks.some(([, l]) => l === 'Bob Dockers'));
    assert.ok(ctx.events.some(([, l]) => l === 'Bob Gala'));
    // UA-N4: ctx.names includes rule: and cad:
    assert.ok(ctx.names['rule:r1'].includes('Rain ping'));
    assert.ok(ctx.names['cad:c1'].includes('forum'));

    const prop = AIP.normalizeProposal({
        kind: 'mystery',
        meta: { charId: 'ghost' },
        items: [
            {
                id: 'my', key: 'mystery', label: 'M', type: 'mystery',
                proposed: { name: 'Lantern', mystery: { hideFromMe: true, linkedTo: 'bob', truth: 'x' } },
                meta: { hideFromMe: true, sealed: true, sealedToken: 'tk1' },
            },
            {
                id: 'fl', key: 'feeling', label: 'F', type: 'feeling',
                proposed: { a: 'alice', b: 'alice', trust: 50, warmth: 50, tension: 0 },
            },
            {
                id: 'kv', key: 'idioms', label: 'KV', type: 'kv',
                proposed: { alice: 'one', bob: 'two', carol: 'three' },
            },
            {
                id: 'tex', key: 'design.shape.texture', label: 'Texture', type: 'select',
                proposed: 'ghost',
                options: [['none', 'None'], ['ghost', 'Ghost weave']],
            },
            {
                id: 'tags', key: 'modes', label: 'Modes', type: 'multiselect',
                proposed: ['ghost'],
                options: [['ghost', 'Ghost mode'], ['calm', 'Calm']],
            },
            {
                id: 'charpick', key: 'owner', label: 'Owner', type: 'select',
                proposed: 'ghost',
                options: [['alice', 'Alice'], ['ghost', 'Nightcaller']],
                meta: { isChar: true },
            },
        ],
    });
    const state = UIPROP.createReviewState(prop, IDX.api, { aboutIds: ['ghost'] });
    const html = UIPROP.renderProposalReview(prop, IDX.api, { state });
    const node = assertCleanHtml(html, 'ua-h1');

    // sealedField linkedTo options keep Alice & Bob and uniformly tokenize all values
    const sOpts = node.querySelectorAll('[data-pf-sfield="linkedTo"] option');
    assert.deepEqual(sOpts.map(o => o.textContent), ['Keep sealed', 'Alice', 'Bob']);
    assert.ok(sOpts.every(o => /^__pt_\d+$/.test(o.value)));

    // sel options keep Alice & Bob and uniformly tokenize
    const fOpts = node.querySelectorAll('[data-pi="1"] [data-pf-path="a"] option');
    assert.deepEqual(fOpts.map(o => o.textContent), ['(pick)', 'Alice', 'Bob']);
    assert.ok(fOpts.every(o => /^__pt_\d+$/.test(o.value)));

    // kv value paths are ALL uniformly encoded as @N
    const kvVals = node.querySelectorAll('[data-pi="2"] [data-pf-kind="str"]');
    assert.equal(kvVals.length, 3);
    assert.ok(kvVals.every(el => /^@\d+$/.test(el.dataset.pfPath)));

    // UA-M3: non-character select/multiselect keep "Ghost weave" / "Ghost mode"
    const texOpts = node.querySelectorAll('[data-pi="3"] option').map(o => o.textContent);
    assert.deepEqual(texOpts, ['None', 'Ghost weave']);
    assert.ok(node.querySelector('[data-pi="4"]').innerHTML.includes('Ghost mode'));
    assert.ok(!node.querySelector('[data-pi="4"]').innerHTML.includes(UIPF.HIDDEN_MYSTERY_LABEL));
    // Character select (meta.isChar: true) masks ghost
    const cpOpts = node.querySelectorAll('[data-pi="5"] option').map(o => o.textContent);
    assert.deepEqual(cpOpts, ['Alice', UIPF.HIDDEN_MYSTERY_LABEL]);

    // openAiPropose batchProfiles & webSeed uniformly tokenize cast IDs with aboutIds set
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        propose: Object.assign({}, IDX.api.propose, {
            run: async () => ({ ok: true, estimateOnly: true, sources: [], estimate: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } }),
        }),
    });
    stCtx.callGenericPopup = async box => {
        const cids = box.querySelectorAll('[data-prop-cid]').map(el => el.dataset.propCid);
        assert.equal(cids.length, 2);
        assert.ok(cids.every(v => /^__pt_\d+$/.test(v)));
        return true;
    };
    await UIPROP.openAiPropose(api, 'batchProfiles', { aboutIds: ['ghost'] });

    stCtx.callGenericPopup = async box => {
        const wOpts = box.querySelectorAll('[data-prop-wa] option').slice(1);
        assert.deepEqual(wOpts.map(o => o.textContent), ['Alice', 'Bob']);
        assert.ok(wOpts.every(o => /^__pt_\d+$/.test(o.value)));
        return true;
    };
    await UIPROP.openAiPropose(api, 'webSeed', { aboutIds: ['ghost'] });
});

test('P5.2A: UA-H2 & UA-M1 — sealed items, diff truncation, combined ops, public mystery fields, consumed sealedToken', async () => {
    resetSt();
    const m = makeChat();
    const longPad = 'x'.repeat(75) + ' ';
    const prop = AIP.normalizeProposal({
        kind: 'mystery',
        items: [
            {
                // hideFromMe without meta.sealed / sealedToken
                id: 'm_hfm', key: 'm_hfm', label: 'M1', type: 'mystery',
                redacted: true,
                now: { name: 'OldName', mystery: { truth: 'raw_old_truth_secret', linkedTo: 'bob' } },
                proposed: {
                    name: 'Lantern', handle: 'lnt', bio: 'Quiet watcher', outreachPrompt: 'Send clue',
                    mystery: {
                        hideFromMe: true, voice: 'terse', brief: 'Short notes',
                        truth: 'raw_unsealed_truth', linkedTo: 'bob', clues: AIG.SEALED_PLACEHOLDER,
                    },
                },
                checked: true,
                meta: { hideFromMe: true, sealedReplaced: ['motive'] },
            },
            {
                // sealedToken-only mystery
                id: 'm_tok', key: 'm_tok', label: 'M2', type: 'mystery',
                proposed: { name: 'Veil', mystery: { hideFromMe: false, truth: 'tok_only_truth', linkedTo: 'alice' } },
                checked: true,
                meta: { sealedToken: 'tok_only_1', sealedFields: ['truth'] },
            },
            {
                // sealed text with non-placeholder proposed & non-empty now
                id: 'stxt', key: 'stxt', label: 'Sealed note', type: 'text',
                now: 'raw_now_secret',
                proposed: 'raw_prop_secret',
                checked: true,
                meta: { sealed: true },
            },
            {
                // spoiler straddling summarizeValue's 80-char truncation
                id: 'ev_long', key: 'ev_long', label: 'Long event', type: 'event',
                proposed: { name: 'Storm', enabled: false, mode: 'approve', prompt: longPad + 'obsidian_harbor_syndicate_boss' },
            },
        ],
    });
    const host = makeNode('div');
    const state = UIPROP.createReviewState(prop, IDX.api, { canRerun: true });
    const html = UIPROP.renderProposalReview(prop, IDX.api, { state });
    assertCleanHtml(html, 'ua-h2-m1');
    assert.ok(!html.includes('raw_old_truth_secret'));
    assert.ok(!html.includes('raw_unsealed_truth'));
    assert.ok(!html.includes('tok_only_truth'));
    assert.ok(!html.includes('raw_now_secret'));
    assert.ok(!html.includes('raw_prop_secret'));
    assert.ok(!html.includes('obsidian_harbor'));

    host.innerHTML = html;
    // UA-M1: public fields of redacted mystery remain visible & editable; hideFromMe checkbox is disabled
    assert.equal(host.querySelector('[data-pi="0"] [data-pf-path="name"]').value, 'Lantern');
    assert.equal(host.querySelector('[data-pi="0"] [data-pf-path="handle"]').value, 'lnt');
    assert.equal(host.querySelector('[data-pi="0"] [data-pf-path="bio"]').value, 'Quiet watcher');
    assert.equal(host.querySelector('[data-pi="0"] [data-pf-path="mystery.voice"]').value, 'terse');
    assert.equal(host.querySelector('[data-pi="0"] [data-pf-path="mystery.brief"]').value, 'Short notes');
    assert.equal(host.querySelector('[data-pi="0"] [data-pf-path="outreachPrompt"]').value, 'Send clue');
    assert.equal(host.querySelector('[data-pi="0"] [data-pf-path="mystery.hideFromMe"]').disabled, true);
    // UA-H2: nowRaw masked on sealed items & sealedToken-only mystery summarized safely
    assert.ok(host.querySelector('[data-pi="0"] .phx-prop-now').innerHTML.includes(AIG.SEALED_PLACEHOLDER));
    assert.ok(host.querySelector('[data-pi="1"] .phx-prop-next').innerHTML.includes('identity sealed'));
    assert.ok(host.querySelector('[data-pi="2"] .phx-prop-now').innerHTML.includes(AIG.SEALED_PLACEHOLDER));
    assert.ok(host.querySelector('[data-pi="3"] .phx-prop-next').innerHTML.includes(UIPROP.REDACTED_TEXT));

    // Sealed text stays sealedField after editing -> clearing to '' -> redraw -> editing again
    let applyCalls = 0;
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        applyProposal: async (_p, items) => { applyCalls++; return { ok: true, appliedCount: items.length, undoId: 'pu_seal' }; },
        undoProposal: async id => ({ ok: true, id, label: 'Mystery' }),
        proposalUndoList: () => [],
    });
    let ctrl = UIPROP.bindProposalReview(host, api, state);
    const sInp = host.querySelector('[data-pi="2"] [data-pf-kind="sealed"]');
    assert.ok(sInp);
    sInp.value = 'first';
    await sInp.dispatch('change');
    sInp.value = '';
    await sInp.dispatch('change');
    host.innerHTML = UIPROP.renderProposalReview(prop, api, { state });
    ctrl = UIPROP.bindProposalReview(host, api, state);
    const sInp2 = host.querySelector('[data-pi="2"] [data-pf-kind="sealed"]');
    assert.ok(sInp2, 'sealedField must remain after clearing edit to empty');
    sInp2.value = 'second';
    await sInp2.dispatch('change');
    const sel = ctrl.getSelectedItems();
    assert.equal(sel[2].proposed, 'second');

    // UA-M1: stale meta.sealedReplaced cleared (empty array overrides stale orig.meta) & nested SEALED_PLACEHOLDER stripped
    assert.deepEqual(sel[0].meta.sealedReplaced, []);
    assert.equal(sel[0].proposed.mystery.clues, undefined);
    assert.equal(sel[0].proposed.mystery.truth, undefined);
    const standalone = UIPF.cloneDraftItem({
        id: 'ms', type: 'mystery', proposed: { name: 'X', mystery: { hideFromMe: true, motive: AIG.SEALED_PLACEHOLDER, extra: AIG.SEALED_PLACEHOLDER } },
        meta: { sealed: true, sealedFields: ['truth'], sealedReplaced: ['truth'] },
    });
    const prepStandalone = UIPF.prepareItemForApply(standalone);
    assert.equal(prepStandalone.meta.sealedReplaced, undefined);
    assert.ok(!JSON.stringify(prepStandalone.proposed).includes(AIG.SEALED_PLACEHOLDER));

    // Consumed sealedToken disables re-apply after undo and displays Re-run note
    await host.querySelector('[data-prop-act="apply"]').dispatch('click');
    assert.equal(applyCalls, 1);
    await host.querySelector('[data-prop-act="undo-last"]').dispatch('click');
    assert.equal(host.querySelector('[data-prop-act="apply"]').disabled, true);
    const note = host.querySelector('[data-prop-sealed-consumed]');
    assert.ok(note && note.textContent.includes('Re-run'));
    const blockedRes = await ctrl.applyTicked();
    assert.equal(blockedRes.ok, false);
    assert.equal(applyCalls, 1);
    ctrl.destroy();

    // renderTextDiffHtml: untruncated maxChars, rawBefore, & combined ops (joined and spaced)
    const truncDiff = UIPROP.renderTextDiffHtml('a'.repeat(60) + ' Aurelia Vance', 'a'.repeat(60) + ' ok', { m, maxChars: 64 });
    assert.ok(truncDiff.includes('data-diff-redacted="1"'));
    const rawDiff = UIPROP.renderTextDiffHtml({ ops: [{ type: 'eq', text: 'safe' }], added: 0, removed: 0, truncated: true }, { m, rawBefore: 'a'.repeat(60) + ' obsidian_harbor_syndicate_boss' });
    assert.ok(rawDiff.includes('data-diff-redacted="1"'));
    assert.equal(UIPF.hasTextSpoiler(m, 'obsidian_harbor_'), false);
    assert.equal(UIPF.hasTextSpoiler(m, 'syndicate_boss'), false);
    const combJoin = UIPROP.renderTextDiffHtml({ ops: [{ type: 'del', text: 'obsidian_harbor_' }, { type: 'add', text: 'syndicate_boss' }], added: 1, removed: 1 }, { m });
    assert.ok(combJoin.includes('data-diff-redacted="1"'));
    assert.equal(UIPF.hasTextSpoiler(m, 'Nightcaller is actually'), false);
    assert.equal(UIPF.hasTextSpoiler(m, 'Bob'), false);
    const combLink = UIPROP.renderTextDiffHtml({ ops: [{ type: 'del', text: 'Nightcaller is actually' }, { type: 'add', text: 'Bob' }], added: 1, removed: 1 }, { m });
    assert.ok(combLink.includes('data-diff-redacted="1"'));
    assert.equal(UIPF.hasTextSpoiler(m, 'Bob is'), false);
    assert.equal(UIPF.hasTextSpoiler(m, 'Nightcaller'), false);
    const combBare = UIPROP.renderTextDiffHtml({ ops: [{ type: 'del', text: 'Bob is' }, { type: 'add', text: 'Nightcaller' }], added: 1, removed: 1 }, { m });
    assert.ok(combBare.includes('data-diff-redacted="1"'));
    assert.equal(UIPROP.renderTextDiffHtml(null, { m }), '');
});

test('P5.2A: UA-M2, UB-L1 & UA-M4 — aboutIds propagation, hidden-ID masking, scoped secret edit, credential scrubbing', async () => {
    const s = resetSt();
    const m = makeChat();
    s.ai.customKey = 'my-super-secret-api-key-9999';
    m.cast.bob.secret = { names: ['Cassian Rook'], knownBy: [], revealed: false };
    m.quests[0].linkedMysteries = ['ghost'];

    // Scoped allowsSecretNameEdit: Alice sees Aurelia Vance, NOT Cassian Rook; missing/hidden charId redacts both
    const secProp = AIP.normalizeProposal({
        kind: 'profileFill',
        items: [
            { id: 's_al', key: 'secret', label: 'Alice secret', type: 'secret', proposed: { names: ['Aurelia Vance', 'Cassian Rook'], knownBy: ['ghost'] }, meta: { charId: 'alice' } },
            { id: 's_none', key: 'secret', label: 'No char', type: 'secret', proposed: { names: ['Aurelia Vance'], knownBy: [] } },
            { id: 's_hid', key: 'secret', label: 'Ghost secret', type: 'secret', proposed: { names: ['Aurelia Vance'], knownBy: [] }, meta: { charId: 'ghost' } },
            { id: 'kv_rel', key: 'rel', label: 'Rel', type: 'kv', proposed: { ghost: 'rival' }, meta: { valueType: 'rel' } },
            { id: 'ru_sc', key: 'ru', label: 'Rule', type: 'rule', proposed: { name: 'R', enabled: false, scope: { kind: 'profile', id: 'ghost' }, when: {}, then: { action: 'group', who: 'scope' }, often: { mode: 'everyN', n: 2 } } },
            { id: 'col_sp', key: 'c', label: 'Col', type: 'color', proposed: 'Aurelia Vance' },
            { id: 'bp_sp', key: 'bp', label: 'BP', type: 'appBlueprint', proposed: { label: 'App', permissions: { 'Aurelia Vance': 'ask' } } },
        ],
    });
    const host = makeNode('div');
    const st = UIPROP.createReviewState(secProp, IDX.api);
    const html = UIPROP.renderProposalReview(secProp, IDX.api, { state: st });
    host.innerHTML = html;
    const alInps = host.querySelectorAll('[data-pi="0"] [data-pf-kind="str"]');
    assert.equal(alInps[0].value, 'Aurelia Vance');
    assert.equal(alInps[1].value, '');
    assert.equal(alInps[1].placeholder, UIPROP.REDACTED_TEXT);
    assert.ok(!html.includes('Cassian Rook'));
    assert.equal(host.querySelector('[data-pi="1"] [data-pf-kind="str"]').value, '');
    assert.equal(host.querySelector('[data-pi="2"] [data-pf-kind="str"]').value, '');
    // Hidden char ID masked in kv, rule.scope.id, and diffs
    assert.ok(!html.includes('ghost'));
    assert.ok(host.querySelector('[data-pi="3"] .phx-prop-next').innerHTML.includes(UIPF.HIDDEN_MYSTERY_LABEL));
    assert.equal(host.querySelector('[data-pi="5"] [data-pf-kind="colorhex"]').value, '');
    assert.ok(!host.querySelector('[data-pi="6"] [data-pf-perms]').innerHTML.includes('Aurelia Vance'));

    // Switching rule scope.kind from profile clears scope.id so hidden ID never leaks into text input
    const ctrl = UIPROP.bindProposalReview(host, IDX.api, st);
    const skSel = host.querySelector('[data-pi="4"] [data-pf-path="scope.kind"]');
    const netOpt = skSel.querySelectorAll('option').find(o => o.textContent.includes('network'));
    skSel.value = netOpt.value;
    await skSel.dispatch('change');
    assert.equal(st.drafts[4].proposed.scope.id, '');
    assert.ok(!host.querySelector('[data-pi="4"]').innerHTML.includes('ghost'));
    ctrl.destroy();

    // proposal.meta.arcId -> arcHiddenMysteryIds redacts Bob in why, warnings, group, title, subtitle (UB-L1)
    const arcProp = AIP.normalizeProposal({
        kind: 'arcStages',
        meta: { arcId: 'q1' },
        why: 'Bob is involved',
        warnings: ['Check Bob carefully', 'Keep basic training note my-super-secret-api-key-9999'],
        items: [{ id: 'x', key: 'x', label: 'Stage', group: 'Bob group', type: 'text', proposed: 'safe' }],
    });
    const arcHtml = UIPROP.renderProposalReview(arcProp, IDX.api);
    assert.ok(!arcHtml.includes('Bob'));
    assert.ok(arcHtml.includes('basic training'), 'prose scrubber must not mangle "basic training"');
    assert.ok(!arcHtml.includes('my-super-secret-api-key-9999'));

    // UB-L1: title/subtitle redacted with aboutIds
    stCtx.callGenericPopup = async box => {
        const head = box.querySelector('.phx-prop-head').innerHTML;
        assert.ok(!head.includes('Bob'));
        return true;
    };
    await UIPROP.openAiPropose(IDX.api, 'secretBrief', {
        title: 'Brief for Bob',
        subtitle: 'Mentions Bob',
        aboutIds: ['ghost'],
        proposal: AIP.normalizeProposal({ kind: 'secretBrief', items: [] }),
    });

    // UA-M4: renderEstimateHtml & renderCardThemeInfoHtml scrub errors/profiles/warnings appropriately
    const estErr = UIPROP.renderEstimateHtml(null, { error: 'Failed Authorization: Basic dXNlcjpwYXNz my-super-secret-api-key-9999', m, settings: s });
    assert.ok(!estErr.includes('my-super-secret-api-key-9999') && !estErr.includes('dXNlcjpwYXNz'));
    const estOk = UIPROP.renderEstimateHtml({ inputTokens: 10, outputTokens: 10, totalTokens: 20, profile: 'basic training my-super-secret-api-key-9999', warning: 'basic training ok' }, { m, settings: s });
    assert.ok(estOk.includes('basic training'));
    assert.ok(!estOk.includes('my-super-secret-api-key-9999'));
    const ctErr = UIPROP.renderCardThemeInfoHtml({ available: true, kind: 'card', error: 'HTTP 500 my-super-secret-api-key-9999' }, { m, settings: s });
    assert.ok(!ctErr.includes('my-super-secret-api-key-9999'));
});

test('P5.2A: UA-H4, UA-H5, UA-M6, UA-M7, UA-M8, UA-M9, UA-M16, UA-M17, UA-L7, UA-L8, UA-N1..N4 — field controls & mutations', async () => {
    resetSt();
    makeChat();
    assert.equal('KNOWS_DEPTHS' in AIG, false, 'KNOWS_DEPTHS must be removed from ai-generators.js');

    const activeCaps = AB.listCapabilities().filter(d => d && !d.placeholder);
    const capKey = activeCaps[0].key;
    const prop = AIP.normalizeProposal({
        kind: 'setup:social',
        items: [
            { id: 'ru', key: 'ru', label: 'Rule', type: 'rule', proposed: { name: 'R', enabled: false, mode: 'approve', scope: { kind: 'chat', id: '' }, when: {}, then: { unset: 'false', sendTo: 'alice' }, often: {} } },
            { id: 'out', key: 'out', label: 'Out', type: 'outreach', proposed: { enabled: false, images: 'off', tokens: 0 } },
            { id: 'arc', key: 'arc', label: 'Arc', type: 'arc', proposed: { name: 'A', enabled: false, status: 'dormant', pace: 6, seeds: 'news, ad', stages: ['First'] } },
            { id: 'stg', key: 'stg', label: 'Stage', type: 'stage', proposed: { name: 'S' } },
            { id: 'tr', key: 'tr', label: 'Trigs', type: 'triggers', proposed: [
                { type: 'rel', a: 'alice', b: 'bob', field: 'trust', op: 'above', value: 60 },
                { type: 'phone', who: 'alice', to: 'bob', app: 'forum' },
                { type: 'temp', op: 'above', f: 77 },
                { type: 'quest', quest: 'q1', stage: 1 },
                'raw keyword',
            ] },
            { id: 'grp', key: 'grp', label: 'Grp', type: 'group', proposed: { name: 'G', vibe: '' } },
            { id: 'ev', key: 'ev', label: 'Ev', type: 'event', proposed: { name: 'E', enabled: false, mode: 'approve', reach: '' } },
            { id: 'ent', key: 'ent', label: 'Ent', type: 'entity', proposed: {} },
            { id: 'fd', key: 'fd', label: 'Feed', type: 'feed', proposed: { key: 'news', enabled: false, mode: 'off', suggestedMode: 'day', tokens: 0 } },
            { id: 'kn', key: 'kn', label: 'Knows', type: 'knows', proposed: { a: 'alice', b: '', text: 'Hi', depth: 'deep', source: 'rumour', with: [] } },
            { id: 'th', key: 'th', label: 'Thread', type: 'thread', proposed: { a: 'alice', b: 'bob', text: 'Debt', knowers: [] } },
            { id: 'll', key: 'll', label: 'Lock', type: 'lockedLine', proposed: { label: 'Old', premise: 'P', locked: true, line: 'Old :: P' }, meta: { origLine: 'Old :: P' } },
            { id: 'cad', key: 'cad', label: 'Cad', type: 'appActivity', proposed: { space: 'forum', enabled: false }, meta: { kind: 'cadence' } },
            { id: 'npc', key: 'npc', label: 'NPC', type: 'npc', proposed: { name: 'Shop', kind: 'entity', hasPhone: true, aliases: 'S1, S2', networks: ['guild'], outreach: { enabled: true } } },
            { id: 'bel', key: 'bel', label: 'Bel', type: 'beliefs', proposed: ['Sky is green'] },
            { id: 'net', key: 'net', label: 'Net', type: 'network', proposed: { name: 'N', members: ['alice'] } },
            { id: 'sk', key: 'sk', label: 'Skin', type: 'appSkin', proposed: { label: 'Hi', icon: '💬', color: '#112233' } },
            { id: 'bp', key: 'bp', label: 'BP', type: 'appBlueprint', proposed: { label: 'B', screens: 'Home, List', capabilities: [], permissions: {}, stateShape: { a: { b: { c: { d: { e: { leaf: 'v' } } } } } } }, options: [[capKey, activeCaps[0].label]] },
            { id: 'rng', key: 'rng', label: 'Rng', type: 'range', proposed: null, min: 10, max: 50 },
            { id: 'num', key: 'num', label: 'Num', type: 'number', now: null, proposed: 5, min: 1, max: 10 },
            { id: 'col', key: 'design.palette.border', label: 'Border', type: 'color', proposed: 'rgba(148, 163, 184, 0.22)' },
            { id: 'bub', key: 'bub', label: 'Bub', type: 'bubbles', proposed: { own: '', theirs: '' } },
            { id: 'rec', key: 'rec', label: 'Rec', type: 'record', proposed: { c: '#112233', tags: 'x, y' }, fields: [{ key: 'c', label: 'A & B', type: 'color' }, { key: 'tags', label: 'Tags', type: 'tags' }] },
            { id: 'mem', key: 'mem', label: 'Mem', type: 'memories', proposed: { on: true } },
            { id: 'fl', key: 'fl', label: 'Feel', type: 'feeling', proposed: { a: 'alice', b: 'bob' } },
            { id: 'ov', key: 'ov', label: 'OV', type: 'onViewed', proposed: { enabled: true, onceGlobal: true } },
        ],
    });
    const openMap = new Map();
    const host = makeNode('div');
    const state = UIPROP.createReviewState(prop, IDX.api);
    const html = UIPROP.renderProposalReview(prop, IDX.api, { state });
    assertCleanHtml(html, 'ua-fields');
    host.innerHTML = html;
    const ctrl = UIPROP.bindProposalReview(host, IDX.api, state, { openMap });
    const optVals = sel => sel.querySelectorAll('option').map(o => UIPF.untokValue(state.ctx, o.value));

    // UA-H4: sendTo chips, unset bool, outreach.images bool
    assert.deepEqual(state.drafts[0].proposed.then.sendTo, ['alice']);
    assert.equal(host.querySelector('[data-pi="0"] [data-pf-path="then.unset"]').type, 'checkbox');
    assert.equal(host.querySelector('[data-pi="0"] [data-pf-path="then.unset"]').checked, false);
    const sendChks = host.querySelectorAll('[data-pi="0"] [data-pf-path="then.sendTo"]');
    assert.equal(sendChks.length, 2);
    const bobSend = sendChks.find(c => UIPF.untokValue(state.ctx, c.value) === 'bob');
    bobSend.checked = true;
    await bobSend.dispatch('change');
    assert.deepEqual(state.drafts[0].proposed.then.sendTo, ['alice', 'bob']);
    assert.doesNotThrow(() => IDX.api.ruleSummary(Object.assign({}, state.drafts[0].proposed, { then: Object.assign({}, state.drafts[0].proposed.then, { action: 'photo', where: 'dm' }) })));
    const imgChk = host.querySelector('[data-pi="1"] [data-pf-path="images"]');
    assert.equal(imgChk.type, 'checkbox');
    assert.equal(imgChk.checked, false);
    imgChk.checked = true;
    await imgChk.dispatch('change');
    assert.equal(state.drafts[1].proposed.images, true);

    // UA-H5: arc & stage canonical enums/controls
    assert.deepEqual(optVals(host.querySelector('[data-pi="2"] [data-pf-path="status"]')), ['dormant', 'seeding', 'breadcrumbing', 'active']);
    const paceInp = host.querySelector('[data-pi="2"] [data-pf-path="pace"]');
    assert.equal(paceInp.type, 'number');
    assert.equal(paceInp.getAttribute('min'), '1');
    assert.equal(paceInp.getAttribute('max'), '100');
    assert.equal(host.querySelector('[data-pi="2"] [data-pf-path="perDay"]').getAttribute('max'), '10');
    assert.equal(host.querySelectorAll('[data-pi="2"] [data-pf-path="seeds"]').length, ARCS.SEED_KINDS.length);
    assert.deepEqual(optVals(host.querySelector('[data-pi="3"] [data-pf-path="obviousness"]')), ARCS.OBVIOUSNESS.map(x => x[0]));
    assert.deepEqual(optVals(host.querySelector('[data-pi="3"] [data-pf-path="advanceMode"]')), ARCS.ADVANCE_MODES.map(x => x[0]));
    assert.deepEqual(optVals(host.querySelector('[data-pi="3"] [data-pf-path="kind"]')), ARCS.BEAT_KINDS.map(x => x[0]));
    assert.deepEqual(optVals(host.querySelector('[data-pi="3"] [data-pf-path="phase"]')), ARCS.STAGE_PHASES.map(x => x[0]));
    assert.equal(host.querySelector('[data-pi="3"] [data-pf-path="every"]').value, '8');
    await host.querySelector('[data-pi="2"] [data-pf-tpl="stage"]').dispatch('click');
    assert.equal(state.drafts[2].proposed.stages[1].obviousness, 'faint');
    assert.equal(state.drafts[2].proposed.stages[1].advanceMode, 'ask');
    assert.equal(state.drafts[2].proposed.stages[1].every, 8);

    // UA-M6: trigger normalization
    assert.deepEqual(state.drafts[4].proposed[2], { type: 'temp', op: 'above', deg: 77, unit: 'F' });
    assert.equal(state.drafts[4].proposed[1].what, 'text');
    assert.ok(host.querySelector('[data-pi="4"] [data-pf-path="1.to"]'));
    assert.equal(host.querySelector('[data-pi="4"] [data-pf-path="3.stage"]').getAttribute('min'), '1');
    const relField = host.querySelector('[data-pi="4"] [data-pf-path="0.field"]');
    relField.value = relField.querySelectorAll('option').find(o => UIPF.untokValue(state.ctx, o.value) === 'type').value;
    await relField.dispatch('change');
    assert.equal(state.drafts[4].proposed[0].op, 'is');
    assert.equal(state.drafts[4].proposed[0].value, '');
    const phWhat = host.querySelector('[data-pi="4"] [data-pf-path="1.what"]');
    phWhat.value = phWhat.querySelectorAll('option').find(o => UIPF.untokValue(state.ctx, o.value) === 'search').value;
    await phWhat.dispatch('change');
    assert.equal(state.drafts[4].proposed[1].to, '');
    assert.equal(state.drafts[4].proposed[1].app, '');

    // UA-M7 & UA-N1 & UA-N4: enums, fallbacks, caps, focusout, feed sync, lockedLine, normOpts
    assert.ok(!optVals(host.querySelector('[data-pi="0"] [data-pf-path="mode"]')).includes('suggest'));
    assert.ok(!optVals(host.querySelector('[data-pi="1"] [data-pf-path="mode"]')).includes('suggest'));
    assert.equal(UIPF.untokValue(state.ctx, host.querySelector('[data-pi="0"] [data-pf-path="then.action"]').value), 'group');
    assert.ok(!host.querySelector('[data-pi="0"] [data-pf-path="then.action"]').innerHTML.includes('title="true"'));
    assert.deepEqual(optVals(host.querySelector('[data-pi="0"] [data-pf-path="then.who"]')), ['scope', 'scene', 'picked', 'owner']);
    assert.equal(host.querySelector('[data-pi="1"] [data-pf-path="tokens"]').getAttribute('min'), '0');
    assert.equal(host.querySelector('[data-pi="1"] [data-pf-path="tokens"]').getAttribute('max'), '6000');
    assert.equal(UIPF.untokValue(state.ctx, host.querySelector('[data-pi="5"] [data-pf-path="vibe"]').value), 'friends');
    assert.deepEqual(optVals(host.querySelector('[data-pi="6"] [data-pf-path="reach"]')), ['public', 'private', 'mixed']);
    assert.equal(UIPF.untokValue(state.ctx, host.querySelector('[data-pi="7"] [data-pf-path="type"]').value), 'other');
    assert.ok(host.querySelector('[data-pi="7"] [data-pf-path="type"] option').title.includes('Official notices'));
    const fdTok = host.querySelector('[data-pi="8"] [data-pf-path="tokens"]');
    assert.equal(fdTok.getAttribute('min'), '200');
    assert.equal(fdTok.getAttribute('max'), '16000');
    await fdTok.dispatch('focusout'); // unchanged 0 must NOT be clamped to 200
    assert.equal(state.drafts[8].proposed.tokens, 0);
    const fdEn = host.querySelector('[data-pi="8"] [data-pf-path="enabled"]');
    fdEn.checked = true;
    await fdEn.dispatch('change');
    assert.equal(state.drafts[8].proposed.mode, 'day');
    assert.equal(host.querySelector('[data-pi="8"] [data-prop-off]'), null);
    const fdMode = host.querySelector('[data-pi="8"] [data-pf-path="mode"]');
    fdMode.value = fdMode.querySelectorAll('option').find(o => UIPF.untokValue(state.ctx, o.value) === 'off').value;
    await fdMode.dispatch('change');
    assert.equal(state.drafts[8].proposed.enabled, false);
    assert.ok(host.querySelector('[data-pi="8"] [data-prop-off]'));

    // UA-M8: knows shape & 200-char cap
    assert.equal(host.querySelector('[data-pi="9"] [data-pf-path="depth"]'), null);
    assert.equal(state.drafts[9].proposed.depth, undefined);
    assert.equal(state.drafts[9].proposed.from, 'rumour');
    assert.equal(host.querySelector('[data-pi="9"] [data-pf-path="b"] option').textContent, '(pick)');
    const knTxt = host.querySelector('[data-pi="9"] [data-pf-path="text"]');
    knTxt.value = 'k'.repeat(250);
    await knTxt.dispatch('change');
    assert.equal(state.drafts[9].proposed.text.length, 200);

    // UA-M9: thread knowers & parties
    assert.deepEqual(state.drafts[10].proposed.knowers, ['__none__']);
    assert.deepEqual(state.drafts[10].proposed.parties, ['alice', 'bob']);
    const km = host.querySelector('[data-pi="10"] [data-pf-kind="knmode"]');
    km.value = 'picked';
    await km.dispatch('change');
    assert.deepEqual(state.drafts[10].proposed.knowers, ['__none__'], 'must not auto-add people[0]');
    const knChks = host.querySelectorAll('[data-pi="10"] [data-pf-path="knowers"][data-pf-kind="arrchk"]');
    assert.equal(knChks.length, 2);
    assert.ok(knChks.every(c => !c.checked));
    const pChk = host.querySelector('[data-pi="10"] [data-pf-path="parties"]');
    pChk.checked = false;
    await pChk.dispatch('change');
    assert.equal(state.drafts[10].proposed.a, undefined);
    assert.equal(state.drafts[10].proposed.b, undefined);

    // lockedLine preserves meta.origLine and does not overwrite line when editing label
    const llLbl = host.querySelector('[data-pi="11"] [data-pf-path="label"]');
    llLbl.value = 'Updated';
    await llLbl.dispatch('change');
    const llPrep = UIPF.prepareItemForApply(state.drafts[11], state.origItems[11]);
    assert.equal(llPrep.meta.origLine, 'Old :: P');
    assert.equal(llPrep.proposed.line, 'Old :: P');
    assert.equal(llPrep.proposed.label, 'Updated');

    // UA-M16: OFF badge on rule/event (mode: 'approve') & cadence appActivity; details openMap kept on rerender
    assert.ok(host.querySelector('[data-pi="0"] [data-prop-off]'));
    assert.ok(host.querySelector('[data-pi="6"] [data-prop-off]'));
    assert.ok(host.querySelector('[data-pi="12"] [data-prop-off]'));
    const ruDet = host.querySelector('[data-pi="0"] details[data-dkey]');
    openMap.set(ruDet.dataset.dkey, true);
    const ruSk = host.querySelector('[data-pi="0"] [data-pf-path="scope.kind"]');
    ruSk.value = ruSk.querySelectorAll('option').find(o => UIPF.untokValue(state.ctx, o.value) === 'app').value;
    await ruSk.dispatch('change');
    assert.equal(host.querySelector('[data-pi="0"] details[data-dkey]').open, true);

    // UA-L8: npc parity in setup:social
    assert.deepEqual(optVals(host.querySelector('[data-pi="13"] [data-pf-path="kind"]')), ['npc', 'entity']);
    assert.equal(host.querySelector('[data-pi="13"] [data-pf-path="hasPhone"]').disabled, true);
    assert.equal(host.querySelector('[data-pi="13"] [data-pf-path="hasPhone"]').checked, false);
    assert.equal(host.querySelector('[data-pi="13"] [data-pf-path="outreach.enabled"]').disabled, true);
    assert.equal(host.querySelector('[data-pi="13"] [data-pf-path="outreach.enabled"]').checked, false);

    // UA-M17: nested string lists & primitive rows normalized without data loss
    assert.deepEqual(state.drafts[4].proposed[4], { type: 'keywords', words: 'raw keyword' });
    assert.deepEqual(state.drafts[13].proposed.aliases, ['S1', 'S2']);
    assert.equal(state.drafts[13].proposed.networks[0].name, 'guild');
    assert.equal(state.drafts[14].proposed[0].text, 'Sky is green');
    assert.equal(state.drafts[15].proposed.members[0].id, 'alice');
    assert.deepEqual(state.drafts[17].proposed.screens, ['Home', 'List']);
    assert.deepEqual(state.drafts[22].proposed.tags, ['x', 'y']);

    // UA-L7: appSkin no maxlength + live grapheme counter, appBlueprint permissions recompute, rng null, _nullable
    const skLbl = host.querySelector('[data-pi="16"] [data-pf-path="label"]');
    assert.equal(skLbl.hasAttribute('maxlength'), false);
    skLbl.value = '👨‍👩‍👧‍👦'.repeat(4);
    await skLbl.dispatch('input');
    assert.equal(host.querySelector('[data-pi="16"] [data-pf-gcount]').textContent, `(4/${AIG.APP_LABEL_MAX})`);
    const bpCap = host.querySelector('[data-pi="17"] [data-pf-path="capabilities"]');
    bpCap.checked = true;
    await bpCap.dispatch('change');
    assert.ok(Object.prototype.hasOwnProperty.call(state.drafts[17].proposed.permissions, capKey));
    assert.equal(host.querySelector('[data-pi="18"] input[type="range"]').value, '10');
    assert.equal(state.drafts[19]._nullable, false);

    // UA-N2: rgba preserved & validated, fallback respected, partial 3-digit hex skipped on input, aria-label not double-escaped
    const colHex = host.querySelector('[data-pi="20"] [data-pf-kind="colorhex"]');
    assert.equal(colHex.value, 'rgba(148, 163, 184, 0.22)');
    colHex.value = 'rgba(10, 20, 30, 0.5)';
    await colHex.dispatch('change');
    assert.equal(state.drafts[20].proposed, 'rgba(10, 20, 30, 0.5)');
    const colHex2 = host.querySelector('[data-pi="20"] [data-pf-kind="colorhex"]');
    colHex2.value = 'notacolor';
    await colHex2.dispatch('change');
    assert.equal(state.drafts[20].proposed, 'rgba(10, 20, 30, 0.5)');
    assert.equal(colHex2.value, 'rgba(10, 20, 30, 0.5)');
    colHex2.value = '#123';
    await colHex2.dispatch('input');
    assert.equal(state.drafts[20].proposed, 'rgba(10, 20, 30, 0.5)');
    const bubOwn = host.querySelector('[data-pi="21"] [data-pf-kind="colorhex"][data-pf-path="own"]');
    bubOwn.value = 'not-a-hex';
    await bubOwn.dispatch('change');
    assert.equal(bubOwn.value, '#2563eb');
    assert.equal(host.querySelector('[data-pi="22"] [data-pf-kind="colorhex"]').getAttribute('aria-label'), 'A & B');

    // UA-N3: depth-4 stateShape rendered, deeper rendered without [object Object], null-proto cloneClean, trimmed SEALED_PLACEHOLDER
    assert.ok(!host.querySelector('[data-pi="17"]').innerHTML.includes('[object Object]'));
    assert.ok(host.querySelector('[data-pi="17"] [data-pf-deep="1"]'));
    let deep = Object.create(null);
    for (let i = 0; i < 18; i++) { const p = Object.create(null); p.n = deep; deep = p; }
    assert.doesNotThrow(() => UIPF.cloneClean(deep));
    const spRes = UIPF.applyFieldChange(state.drafts[16], { dataset: { pfKind: 'str', pfPath: 'label' }, value: `  ${AIG.SEALED_PLACEHOLDER}  ` }, state.ctx);
    assert.equal(spRes.changed, false);

    // UA-N4: defaults, who placeholder, onceGlobal, attr validation
    assert.equal(host.querySelector('[data-pi="12"] [data-pf-path="who"]').placeholder, 'ai, net:id, or grp:Name');
    assert.equal(host.querySelector('[data-pi="23"] [data-pf-path="tokens"]').value, '400');
    assert.equal(host.querySelector('[data-pi="24"] [data-pf-path="tension"]').value, '0');
    assert.equal(host.querySelector('[data-pi="25"] [data-pf-path="onceGlobal"]').checked, true);
    const badAttrHtml = UIPROP.renderThemeTargetHtml({ available: false }, 'chat', { attr: 'onchange="alert(1)"' });
    assert.ok(!badAttrHtml.includes('onchange=') && badAttrHtml.includes('data-prop-target'));
    ctrl.destroy();
});

test('P5.2A: UA-M5, UA-M10..M14, UA-L1..L5, UB-M7, UB-M9 — modal, card theme, undo bar, API-mix, and binder guards', async () => {
    resetSt();
    const m = makeChat();

    // UA-M5: providerOpts allowlist + reserved keys blocked + nested under opts.providerOpts + non-plain items skipped
    AIP.registerThemeProposeProvider({
        label: 'SkinExt',
        fields: [
            { key: 'includeWallpaper', label: 'Wallpaper', type: 'boolean', default: false },
            { key: 'target', label: 'Evil', type: 'text' },
            { key: 'includeSecrets', label: 'Evil2', type: 'boolean' },
        ],
    });
    const rawProp = { kind: 'x', items: [null, 'bad', 42, JSON.parse('{"id":"ok","type":"text","proposed":"v","__proto__":{"polluted":1}}')] };
    const rs = UIPROP.createReviewState(rawProp, IDX.api);
    assert.equal(rs.drafts.length, 1);
    assert.equal(Object.prototype.hasOwnProperty.call(rs.drafts[0], '__proto__'), false);
    assert.equal(({}).polluted, undefined);

    const seenOpts = [];
    let cardState = { available: true, kind: 'card', loaded: true, hasTheme: false };
    const tpApi = Object.assign(Object.create(IDX.api), IDX.api, {
        cardThemeInfo: () => cardState,
        propose: Object.assign({}, IDX.api.propose, {
            run: async (_k, o) => {
                seenOpts.push(o);
                if (o.estimateOnly) return { ok: true, estimateOnly: true, sources: [], estimate: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } };
                return { ok: true, proposal: AIP.normalizeProposal({ kind: 'appTheme', items: [] }) };
            },
        }),
    });
    stCtx.callGenericPopup = async box => {
        await flush();
        // UA-M10: loaded: true + hasTheme: false is empty, not loaded
        assert.ok(box.querySelector('[data-card-theme-info="empty"]'));
        assert.equal(box.querySelector('[data-prop-tp="target"]'), null);
        const wp = box.querySelector('[data-prop-tp="includeWallpaper"]');
        wp.checked = true;
        await wp.dispatch('change');
        // Refresh cardInfo when returning from review -> config
        await box.querySelector('[data-prop-go]').dispatch('click');
        cardState = { available: true, kind: 'card', hasTheme: true, label: 'Story', appSkinCount: 2 };
        await box.querySelector('[data-prop-act="config"]').dispatch('click');
        assert.ok(box.querySelector('[data-card-theme-info="loaded"]'));
        return true;
    };
    await UIPROP.openAiPropose(tpApi, 'appTheme', {
        providerOpts: { includeWallpaper: false, target: 'evil', force: true, unknownKey: 'x' },
    });
    const runCall = seenOpts.find(o => !o.estimateOnly);
    assert.deepEqual(runCall.providerOpts, { includeWallpaper: true });
    assert.equal(runCall.includeWallpaper, undefined);
    assert.equal(runCall.force, undefined);

    // UA-M10: unsupportedSchema badge, cancel exits quietly, needsForce: false (HTTP 500) does NOT prompt
    assert.ok(UIPROP.renderCardThemeInfoHtml({ available: true, kind: 'card', unsupportedSchema: true }).includes('data-card-theme-info="unsupported"'));
    let confirmCalls = 0;
    stCtx.callGenericPopup = async () => { confirmCalls++; return false; };
    toasts.length = 0;
    const h1 = makeNode('div');
    const c1 = UIPROP.bindProposalReview(h1, Object.assign(Object.create(IDX.api), IDX.api, {
        applyProposal: async () => ({ ok: false, unsupportedSchema: true, needsForce: true, error: 'Unsupported schema v2' }),
    }), AIP.normalizeProposal({ kind: 'appTheme', target: 'card', items: [{ id: 'a', type: 'text', proposed: 'x', checked: true }] }));
    const rCancel = await c1.applyTicked();
    assert.equal(confirmCalls, 1);
    assert.equal(rCancel.cancelled, true);
    assert.equal(toasts.filter(t => t.level === 'error').length, 0);
    c1.destroy();

    confirmCalls = 0;
    const h2 = makeNode('div');
    const c2 = UIPROP.bindProposalReview(h2, Object.assign(Object.create(IDX.api), IDX.api, {
        applyProposal: async () => ({ ok: false, corrupt: false, needsForce: false, error: 'HTTP 500 corrupt-looking server error' }),
    }), AIP.normalizeProposal({ kind: 'appTheme', target: 'card', items: [{ id: 'a', type: 'text', proposed: 'x', checked: true }] }));
    await c2.applyTicked();
    assert.equal(confirmCalls, 0, 'must not prompt force: true when needsForce === false');
    c2.destroy();

    // UA-M11, UA-M12, UA-M13: collectProposalSources { sources }, abort, stuck-disabled sources, stale estimate, !doc/!c, skipConfig alive
    let capturedSignal = null;
    let firstEst = deferred();
    let runMode = 'err';
    const mApi = Object.assign(Object.create(IDX.api), IDX.api, {
        collectProposalSources: async () => ({ sources: [{ id: 'card', label: 'Card', available: true, count: 1, tokens: 10, selected: true }] }),
        propose: Object.assign({}, IDX.api.propose, {
            run: async (_k, o) => {
                capturedSignal = o.signal;
                if (o.estimateOnly) return firstEst.promise;
                if (runMode === 'err') return { ok: false, error: 'Boom' };
                return { ok: false, aborted: true, cancelled: true, error: 'Request cancelled.' };
            },
        }),
    });
    stCtx.callGenericPopup = async (box, _t, _v, popOpts) => {
        // Block while estimate is in-flight -> stale resolve must be ignored
        await box.querySelector('[data-prop-ids="none"]').dispatch('click');
        firstEst.resolve({ ok: true, estimateOnly: true, estimate: { inputTokens: 999, outputTokens: 1, totalTokens: 1000 } });
        await flush();
        assert.equal(box.querySelector('[data-prop-est-tok]'), null);
        // Re-enable and run error -> sources must NOT stay stuck disabled
        firstEst = deferred();
        firstEst.resolve({ ok: true, estimateOnly: true, estimate: { inputTokens: 5, outputTokens: 5, totalTokens: 10 } });
        await box.querySelector('[data-prop-ids="all"]').dispatch('click');
        await new Promise(r => setTimeout(r, 210));
        await flush();
        assert.equal(box.querySelector('[data-prop-src="card"]').checked, true);
        await box.querySelector('[data-prop-go]').dispatch('click');
        assert.equal(box.querySelector('[data-prop-src="card"]').disabled, false);
        // Quiet abort/cancelled
        toasts.length = 0;
        runMode = 'cancel';
        await box.querySelector('[data-prop-go]').dispatch('click');
        assert.equal(toasts.filter(t => t.level === 'error').length, 0);
        assert.equal(capturedSignal.aborted, false);
        popOpts.onClosing();
        assert.equal(capturedSignal.aborted, true);
        return true;
    };
    await UIPROP.openAiPropose(mApi, 'batchProfiles');

    // !c guard & skipConfig alive guard
    const savedPopup = stCtx.callGenericPopup;
    stCtx.callGenericPopup = null;
    assert.equal((await UIPROP.openAiPropose(IDX.api, 'style')).aborted, true);
    assert.equal((await UISETUP.openStorySetup(IDX.api)).aborted, true);
    let popupOpened = false;
    stCtx.callGenericPopup = async () => { popupOpened = true; return true; };
    const skipRes = await UIPROP.openAiPropose(IDX.api, 'style', {
        skipConfig: true,
        run: async () => { IDX.state.chatEpoch++; return { ok: true, proposal: AIP.normalizeProposal({ kind: 'style', items: [] }) }; },
    });
    assert.equal(skipRes.aborted, true);
    assert.equal(popupOpened, false);
    stCtx.callGenericPopup = savedPopup;

    // UA-L1: decPath rejects malformed @ paths, token maps clear on full draw, fullRedraw refreshes ctx.people
    const ctx = UIPF.createFieldContext(IDX.api);
    ctx.paths.push(['label']);
    for (const bad of ['@', '@1.5', '@0x0', '@ 0', '@99']) {
        const r = UIPF.applyFieldChange({ type: 'appSkin', proposed: { label: 'A' } }, { dataset: { pfKind: 'str', pfPath: bad }, value: 'B' }, ctx);
        assert.equal(r.changed, false);
    }
    const h3 = makeNode('div');
    const p3 = AIP.normalizeProposal({ kind: 'x', items: [{ id: 'f', type: 'feeling', proposed: { a: 'alice', b: 'bob' }, checked: true }] });
    const s3 = UIPROP.createReviewState(p3, IDX.api, { showUndoBar: false });
    h3.innerHTML = UIPROP.renderProposalReview(p3, IDX.api, { state: s3 });
    const tokCount1 = s3.ctx.tokToVal.size;
    h3.innerHTML = UIPROP.renderProposalReview(p3, IDX.api, { state: s3 });
    assert.equal(s3.ctx.tokToVal.size, tokCount1);
    const c3a = UIPROP.bindProposalReview(h3, IDX.api, s3);
    const c3b = UIPROP.bindProposalReview(h3, Object.assign(Object.create(IDX.api), IDX.api, {
        applyProposal: async () => {
            m.cast.carol = { id: 'carol', name: 'Carol', kind: 'character' };
            return { ok: true }; // UA-N4: omitted appliedCount falls back to items.length (1)
        },
    }), s3);
    assert.equal(h3._listenerEntries('click').length, 1, 'double-bind guard must clean up prior binder');
    assert.equal((await c3a.applyTicked()).aborted, true, 'destroyed binder must refuse apply');
    await c3b.applyTicked();
    assert.ok(s3.ctx.people.some(([id]) => id === 'carol'));
    assert.ok(h3.querySelector('[data-prop-status]').textContent.includes('Applied 1 item'));
    // UA-M14: wasConnected detach guard
    h3.isConnected = false;
    assert.equal((await c3b.applyTicked()).aborted, true);
    c3b.destroy();

    // UA-L2 & UB-M7: tokenized undo IDs survive list shift, beforeUndo cancels when false
    let uList = [{ id: 'Aurelia Vance', label: 'First' }, { id: 'u2', label: 'Second' }];
    const uCalls = [];
    const uApi = Object.assign(Object.create(IDX.api), IDX.api, {
        proposalUndoList: () => uList,
        undoProposal: async id => { uCalls.push(id); return { ok: true, id, label: 'Done' }; },
    });
    const uh = makeNode('div');
    uh.innerHTML = UIPROP.renderUndoBarHtml(uApi);
    assert.ok(!uh.innerHTML.includes('Aurelia Vance'));
    assert.ok(!uh.innerHTML.includes('data-prop-undo-i'));
    let allowUndo = false;
    const unbindU = UIPROP.bindUndoBar(uh, uApi, { beforeUndo: async () => allowUndo });
    uList = [{ id: 'u_new', label: 'Newer' }, ...uList]; // shift list
    await uh.querySelector('[data-prop-undo]').dispatch('click');
    assert.deepEqual(uCalls, []);
    allowUndo = true;
    await uh.querySelector('[data-prop-undo]').dispatch('click');
    assert.deepEqual(uCalls, ['Aurelia Vance']);
    unbindU();

    // UA-L3: hasOverriddenApiMethod
    const base = { propose: { run() {} }, fillProfile() {} };
    const w1 = Object.create(base); w1.fillProfile = () => {};
    const w2 = Object.create(w1);
    const w3 = Object.assign(Object.create(base), base, { fillProfile() {}, propose: { run() {} } });
    assert.equal(UIPROP.hasOverriddenApiMethod(w2, 'fillProfile'), true);
    assert.equal(UIPROP.hasOverriddenApiMethod(w3, 'fillProfile'), false);
    assert.equal(UIPROP.hasOverriddenApiMethod(w1, '__proto__'), false);
    assert.equal(UIPROP.hasOverriddenApiMethod(w1, 'constructor'), false);
    assert.equal(UIPROP.hasOverriddenApiMethod(Object.assign(Object.create(base), { toString: () => 'x' }), 'toString'), false);

    // UA-L4 & UB-M9 & UA-L6 (cached rState) & UA-L8 (arcStages copy)
    const fwd = [];
    let uList2 = [{ id: 'other', label: 'Other' }];
    const rApi = Object.assign(Object.create(IDX.api), IDX.api, {
        proposalUndoList: () => uList2,
        applyProposal: async (_p, items, opts) => {
            uList2 = [{ id: 'mine', label: 'Mine' }, ...uList2];
            return { ok: true, appliedCount: items.length, undoId: 'mine', result: { rules: [{ id: 'r9' }] }, opts };
        },
        undoProposal: async id => ({ ok: true, id, label: id }),
    });
    stCtx.callGenericPopup = async box => {
        await flush();
        // Undo unrelated entry in config bar must NOT mark st.undone
        await box.querySelector('[data-prop-cfg-undo] [data-prop-undo]').dispatch('click');
        return true;
    };
    const otherUndo = await UIPROP.openAiPropose(rApi, 'appActivity', {
        mode: 'cadence', forceOff: true, defaultChecked: false, defaultEnabled: false,
        allowEditCompleted: true, maxMessages: 12, loreBooks: ['City'], maxTokens: 700,
        run: async o => { fwd.push(o); return { ok: true, estimateOnly: true, sources: [], estimate: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } }; },
    });
    assert.equal(otherUndo.undone, false);
    assert.equal(fwd[0].mode, 'cadence');
    assert.equal(fwd[0].forceOff, true);
    assert.equal(fwd[0].maxMessages, 12);
    assert.equal(fwd[0].maxTokens, 700);
    assert.deepEqual(fwd[0].loreBooks, ['City']);

    // UB-M9: apply then undo (via undo bar, verifying redraw) clears result to null
    stCtx.callGenericPopup = async box => {
        await box.querySelector('[data-prop-act="apply"]').dispatch('click');
        assert.ok(box.querySelector('[data-prop-act="undo-last"]'));
        await box.querySelector('[data-prop-undobar] [data-prop-undo]').dispatch('click');
        assert.equal(box.querySelector('[data-prop-act="undo-last"]'), null, 'matching undo-bar click must redraw review');
        return true;
    };
    const undoneRes = await UIPROP.openAiPropose(rApi, 'rules', {
        proposal: AIP.normalizeProposal({ kind: 'rules', items: [{ id: 'r', type: 'text', proposed: 'x', checked: true }] }),
    });
    assert.equal(undoneRes.applied, false);
    assert.equal(undoneRes.undone, true);
    assert.equal(undoneRes.result, null);

    // UA-L4: confirmOnOk re-applies after undo, st.ids filtered to visible cast, cached rState across Configure -> Back
    let confirmApplies = 0;
    const cApi = Object.assign(Object.create(rApi), rApi, {
        applyProposal: async (_p, items) => { confirmApplies++; return { ok: true, appliedCount: items.length, undoId: `cu_${confirmApplies}` }; },
    });
    stCtx.callGenericPopup = async box => {
        await box.querySelector('[data-prop-act="apply"]').dispatch('click');
        await box.querySelector('[data-prop-act="undo-last"]').dispatch('click');
        const inp = box.querySelector('[data-pf-kind="str"]');
        inp.value = 'kept-edit';
        await inp.dispatch('change');
        await box.querySelector('[data-prop-act="config"]').dispatch('click');
        await box.querySelector('[data-prop-back]').dispatch('click');
        assert.equal(box.querySelector('[data-pf-kind="str"]').value, 'kept-edit');
        return true;
    };
    const cRes = await UIPROP.openAiPropose(cApi, 'style', {
        confirmOnOk: true,
        run: async () => ({ ok: true, estimateOnly: true, sources: [] }),
        proposal: AIP.normalizeProposal({ kind: 'style', items: [{ id: 'r', type: 'text', proposed: 'x', checked: true }] }),
    });
    assert.equal(confirmApplies, 2);
    assert.equal(cRes.applied, true);

    let batchSeen = null;
    stCtx.callGenericPopup = async () => { await flush(); return true; };
    await UIPROP.openAiPropose(rApi, 'batchProfiles', {
        ids: ['alice', 'ghost', 'nonexistent'],
        run: async o => { batchSeen = o; return { ok: true, estimateOnly: true, sources: [] }; },
    });
    assert.deepEqual(batchSeen.ids, ['alice']);

    // UA-L1: webSeed rejects unknown __pt_999 token without clearing webA
    let webSeen = null;
    stCtx.callGenericPopup = async box => {
        const wa = box.querySelector('[data-prop-wa]');
        wa.value = '__pt_999';
        await wa.dispatch('change');
        await box.querySelector('[data-prop-go]').dispatch('click');
        return true;
    };
    await UIPROP.openAiPropose(rApi, 'webSeed', {
        a: 'alice',
        run: async o => { if (!o.estimateOnly) webSeen = o; return o.estimateOnly ? { ok: true, estimateOnly: true, sources: [] } : { ok: true, proposal: AIP.normalizeProposal({ kind: 'webSeed', items: [] }) }; },
    });
    assert.equal(webSeen.charId, 'alice');

    // secretBrief fields, empty kind blocked, sharedFeeds note, arcStages copy, webSeed empty block, allowNoMem
    let sbOpts = null;
    stCtx.callGenericPopup = async () => { await flush(); return true; };
    await UIPROP.openAiPropose(rApi, 'secretBrief', { fields: ['lockLabel'], run: async o => { sbOpts = o; return { ok: true, estimateOnly: true, sources: [] }; } });
    assert.deepEqual(sbOpts.fields, ['lockLabel']);
    stCtx.callGenericPopup = async box => { assert.equal(box.querySelector('[data-prop-go]').disabled, true); return true; };
    await UIPROP.openAiPropose(rApi, '');
    await UIPROP.openAiPropose(rApi, 'webSeed', { includeFeelings: false, includeKnows: false, includeThreads: false });
    stCtx.callGenericPopup = async box => { assert.ok(box.innerHTML.includes('current stage position')); return true; };
    await UIPROP.openAiPropose(rApi, 'arcStages', { run: async () => ({ ok: true, estimateOnly: true, sources: [] }) });
    stCtx.callGenericPopup = async box => { assert.ok(box.innerHTML.includes('suggested schedule mode')); return true; };
    await UIPROP.openAiPropose(rApi, 'sharedFeeds', { proposal: AIP.normalizeProposal({ kind: 'sharedFeeds', items: [] }) });

    // allowNoMem + UA-L5 bindApiMixPanel with !m (scope: 'global')
    IDX.state.memory.mem = null;
    IDX.state.settingsScope = 'chat';
    let seenApplyOpts = null;
    const nmApi = Object.assign(Object.create(IDX.api), IDX.api, {
        applyProposal: async (_p, items, ao) => { seenApplyOpts = ao; return { ok: true, appliedCount: items.length }; },
    });
    stCtx.callGenericPopup = async box => { await box.querySelector('[data-prop-act="apply"]').dispatch('click'); return true; };
    await UIPROP.openAiPropose(nmApi, 'style', {
        proposal: AIP.normalizeProposal({ kind: 'style', meta: { allowNoMem: true }, items: [{ id: 's', type: 'text', proposed: 'v', checked: true }] }),
    });
    assert.equal(seenApplyOpts.allowNoMem, true);

    const amxCalls = [];
    const amxUndos = [];
    const amxApi = {
        state: IDX.state, S: IDX.S,
        propose: {
            previewPreset: (k, o) => IDX.api.previewApiMixPreset(k, o),
            applyPreset: (k, o) => { amxCalls.push([k, o]); return { ok: false, aborted: true }; },
            undo: async id => { amxUndos.push(id); return { ok: true, id, label: 'preset' }; },
        },
    };
    const ah = makeNode('div');
    const amxSt = { selected: 'hybrid', tierProfiles: {}, lastUndoId: 'secret_uid_1' };
    ah.innerHTML = UIPROP.renderApiMixPanelHtml(amxApi, { lastUndoId: 'secret_uid_1' });
    assert.ok(!ah.innerHTML.includes('secret_uid_1'));
    assert.ok(!ah.innerHTML.includes('prof-free'));
    assert.ok(ah.innerHTML.includes('global settings'));
    const unbindAmx = UIPROP.bindApiMixPanel(ah, amxApi, { state: amxSt });
    await ah.querySelector('[data-amx-act="preview"]').dispatch('click');
    assert.ok(ah.querySelector('[data-amx-preview] [data-prop-review]'));
    const freeRadio = ah.querySelector('[data-amx-preset][value="free"]');
    freeRadio.checked = true;
    await freeRadio.dispatch('change');
    assert.equal(ah.querySelector('[data-amx-preview] [data-prop-review]'), null, 'preview cleared on change');
    toasts.length = 0;
    await ah.querySelector('[data-amx-act="apply"]').dispatch('click');
    assert.equal(amxCalls[0][1].scope, 'global');
    assert.equal(toasts.filter(t => t.level === 'error').length, 0, 'aborted preset apply must not toast');
    await ah.querySelector('[data-amx-act="undo"]').dispatch('click');
    assert.deepEqual(amxUndos, ['secret_uid_1']);
    unbindAmx();
});

test('P5.2A: UA-H3, UA-M14, UA-M15, UA-L2, UA-L6, UA-N4 — wizard alive guards, routing, twin sync, undo pruning, badges', async () => {
    resetSt();
    makeChat();
    const stepCalls = [];
    const actions = [];
    let weatherOn = true;
    let undoList = [];
    let finishDef = null;
    const api = {
        state: IDX.state,
        S: IDX.S,
        E: IDX.E,
        cardThemeInfo: () => ({ available: true, kind: 'card', hasTheme: false, loaded: true }),
        proposeSetupStep: async (stKey, ro) => {
            stepCalls.push([stKey, Object.assign({}, ro)]);
            if (ro.estimateOnly) return { ok: true, estimateOnly: true, sources: [], estimate: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } };
            if (stKey === 'apps') {
                return {
                    ok: true,
                    proposal: AIP.normalizeProposal({
                        kind: 'setup:apps',
                        items: [
                            { id: 'optApp:calendar', key: 'optApp:calendar', label: 'Cal', type: 'boolean', proposed: true, checked: true, meta: { appId: 'calendar', appKind: 'calendar-feed' } },
                            { id: 'cad:0', key: 'cad:0', label: 'Cad', type: 'appActivity', proposed: { space: 'forum', enabled: true }, checked: true, meta: { kind: 'cadence' } },
                            { id: 'feed:news', key: 'feed:news', label: 'News', type: 'feed', proposed: { key: 'news', mode: 'day', enabled: true }, checked: true },
                            { id: 'sk', key: 'app:chats', label: 'Chats', type: 'appSkin', proposed: { id: 'chats', label: 'Ping', icon: '💬', color: '#0ea5e9' }, checked: true },
                        ],
                    }),
                };
            }
            return { ok: true, proposal: AIP.normalizeProposal({ kind: `setup:${stKey}`, items: [] }) };
        },
        propose: {
            optInApps: () => [{ id: 'weather', label: 'Weather', enabled: weatherOn, kind: 'setting' }],
            setupStatus: () => ({ hasChat: true, pending: true, stepsDone: {} }),
            applySetupStep: async (stKey, items, opts) => {
                actions.push(['applyStep', stKey, opts]);
                weatherOn = false;
                undoList = [{ id: 'u_apps', label: 'Apps', kind: 'setup:apps' }];
                return { ok: true, appliedCount: 1, undoId: 'u_apps' };
            },
            undo: async id => {
                weatherOn = true;
                undoList = undoList.filter(x => x.id !== id);
                return { ok: true, id, kind: 'setup:apps', label: 'Apps' };
            },
            undoList: () => undoList,
            dismissSetup: async opts => { actions.push(['dismiss', opts]); },
            completeSetup: async opts => {
                actions.push(['complete', opts]);
                if (finishDef) await finishDef.promise;
            },
            applyPreset: () => ({ ok: true, appliedCount: 2, undoId: 'u_amx' }),
        },
    };

    let wizardSignal = null;
    stCtx.callGenericPopup = async (box, _t, _v, popOpts) => {
        await flush();
        // Preset apply refreshes estimate
        const estBefore = stepCalls.filter(c => c[0] === 'basics' && c[1].estimateOnly).length;
        await box.querySelector('[data-amx-act="apply"]').dispatch('click');
        await flush();
        assert.ok(stepCalls.filter(c => c[0] === 'basics' && c[1].estimateOnly).length > estBefore);

        // Step 3: includeWeb: false -> mode: 'detect'; profiles -> mode: 'profiles' + batchMode; web -> mode: 'web' + empty blocked
        await box.querySelector('[data-su-step="cast"]').dispatch('click');
        await flush();
        const iw = box.querySelector('[data-su-opt="includeWeb"]');
        iw.checked = false;
        await iw.dispatch('change');
        await box.querySelector('[data-su-act="propose"]').dispatch('click');
        const detCall = stepCalls.find(c => c[0] === 'cast' && !c[1].estimateOnly);
        assert.equal(detCall[1].includeWeb, false);
        assert.equal(detCall[1].mode, 'detect');
        wizardSignal = detCall[1].signal;

        await box.querySelector('[data-su-csub="profiles"]').dispatch('click');
        await flush();
        const profCall = stepCalls.find(c => c[0] === 'cast' && c[1].mode === 'profiles');
        assert.equal(profCall[1].batchMode, 'per-char');

        await box.querySelector('[data-su-csub="web"]').dispatch('click');
        await flush();
        assert.ok(stepCalls.some(c => c[0] === 'cast' && c[1].mode === 'web'));
        for (const k of ['webFeelings', 'webKnows', 'webThreads']) {
            const cb = box.querySelector(`[data-su-opt="${k}"]`);
            cb.checked = false;
            await cb.dispatch('change');
        }
        assert.equal(box.querySelector('[data-su-act="propose"]').disabled, true);

        // Step 5: calendar-feed & cadence unchecked, suggestedMode preserved, twin controls synced, cached rState, badge swap & undo prune
        await box.querySelector('[data-su-step="apps"]').dispatch('click');
        await flush();
        await box.querySelector('[data-su-act="propose"]').dispatch('click');
        const chks = box.querySelectorAll('[data-su-review] [data-prop-chk]');
        assert.deepEqual(chks.map(c => c.checked), [false, false, false, true]);
        assert.ok(box.querySelector('[data-su-review]').innerHTML.includes('suggested: day'));

        const topEn = box.querySelector('[data-su-opt="enableTicked"]');
        topEn.checked = true;
        await topEn.dispatch('change');
        assert.equal(box.querySelector('[data-su-review] [data-prop-enable]').checked, true);
        const revTgt = box.querySelector('[data-su-review] [data-prop-rev-target]');
        revTgt.value = 'card';
        await revTgt.dispatch('change');
        assert.equal(box.querySelector('[data-su-target]').value, 'card');

        // Edit draft, switch away & back -> cached rState preserves edit
        const skInp = box.querySelector('[data-su-review] [data-pi="3"] [data-pf-path="label"]');
        skInp.value = 'HarborPing';
        await skInp.dispatch('change');
        await box.querySelector('[data-su-step="world"]').dispatch('click');
        await box.querySelector('[data-su-step="apps"]').dispatch('click');
        assert.equal(box.querySelector('[data-su-review] [data-pi="3"] [data-pf-path="label"]').value, 'HarborPing');

        // Apply via api.propose.applySetupStep fallback -> ✓ badge swapped & opt-in checkbox refreshed
        await box.querySelector('[data-su-review] [data-prop-act="apply"]').dispatch('click');
        assert.ok(box.querySelector('[data-su-step="apps"]').innerHTML.includes('✓'));
        assert.ok(box.querySelector('[data-su-done]'));
        assert.equal(box.querySelector('[data-su-oa="weather"]').checked, false);

        // Undo prunes localDone/appliedSteps and refreshes opt-in checkbox
        await box.querySelector('[data-su-review] [data-prop-act="undo-last"]').dispatch('click');
        assert.equal(box.querySelector('[data-su-step="apps"]').classList.contains('is-done'), false);
        assert.equal(box.querySelector('[data-su-oa="weather"]').checked, true);

        // Shared footer busy guard + mid-await chatEpoch change prevents setting outcome.completed
        finishDef = deferred();
        const fp = box.querySelector('[data-su-act="finish"]').dispatch('click');
        assert.equal(box.querySelector('[data-su-act="later"]').disabled, true);
        await box.querySelector('[data-su-act="later"]').dispatch('click');
        assert.equal(actions.filter(a => a[0] === 'dismiss').length, 0);
        IDX.state.chatEpoch++;
        finishDef.resolve();
        await fp;

        // Pre-await alive() blocks save-optapps/later/never/finish after chatEpoch change
        const before = actions.length;
        await box.querySelector('[data-su-act="save-optapps"]').dispatch('click');
        box.querySelector('[data-su-act="never"]').disabled = false;
        await box.querySelector('[data-su-act="never"]').dispatch('click');
        assert.equal(actions.length, before);

        popOpts.onClosing();
        assert.equal(wizardSignal.aborted, true);
        return true;
    };
    const out = await UISETUP.openStorySetup(api);
    assert.equal(out.completed, false);
    assert.equal(out.dismissed, false);
    assert.deepEqual(out.appliedSteps, []);

    // Missing complete/dismiss methods must not set outcome.*
    stCtx.callGenericPopup = async box => {
        await box.querySelector('[data-su-act="finish"]').dispatch('click');
        await box.querySelector('[data-su-act="later"]').dispatch('click');
        return true;
    };
    const outMissing = await UISETUP.openStorySetup({ state: IDX.state, S: IDX.S });
    assert.equal(outMissing.completed, false);
    assert.equal(outMissing.dismissed, false);

    // UA-M4: wizard inline sl.error scrubs credentials; UA-L2: header undo prunes amxState.lastUndoId; UA-L6: save-optapps guards step === 'apps'
    const s2 = IDX.S();
    s2.ai.customKey = 'wizard-secret-key-123456';
    let u2 = [];
    let saveDef = null;
    const wApi = {
        state: IDX.state, S: IDX.S, E: IDX.E,
        proposeSetupStep: async (_k, ro) => ro.estimateOnly
            ? { ok: true, estimateOnly: true, sources: [], estimate: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } }
            : { ok: false, error: 'Upstream failed wizard-secret-key-123456' },
        propose: {
            optInApps: () => [{ id: 'weather', label: 'Weather', enabled: true, kind: 'setting' }],
            applyPreset: () => { u2 = [{ id: 'u_p', kind: 'apiMixPreset', label: 'Preset' }]; return { ok: true, appliedCount: 1, undoId: 'u_p' }; },
            applySetupStep: async () => { saveDef = deferred(); await saveDef.promise; return { ok: true, appliedCount: 1 }; },
            undo: async id => { u2 = u2.filter(x => x.id !== id); return { ok: true, id, kind: 'apiMixPreset', label: 'Preset' }; },
            undoList: () => u2,
        },
    };
    stCtx.callGenericPopup = async box => {
        await flush();
        await box.querySelector('[data-su-act="propose"]').dispatch('click');
        assert.ok(!box.innerHTML.includes('wizard-secret-key-123456'));
        assert.ok(box.innerHTML.includes('[redacted]'));
        await box.querySelector('[data-amx-act="apply"]').dispatch('click');
        assert.ok(box.querySelector('[data-amx-act="undo"]'));
        await box.querySelector('[data-su-undo] [data-prop-undo]').dispatch('click');
        assert.equal(box.querySelector('[data-amx-act="undo"]'), null);
        await box.querySelector('[data-su-step="apps"]').dispatch('click');
        const sp = box.querySelector('[data-su-act="save-optapps"]').dispatch('click');
        await box.querySelector('[data-su-step="world"]').dispatch('click');
        const worldPane = box.querySelector('[data-su-step-pane="world"]');
        saveDef.resolve();
        await sp;
        assert.equal(box.querySelector('[data-su-step-pane="world"]'), worldPane, 'save-optapps must not redraw a different step');
        return true;
    };
    await UISETUP.openStorySetup(wApi);
});

test('P5.2B: UB-H1, UB-M3, UB-L3, UB-L4, UB-L8 — ui-canon aboutIds, data-cbook tokens, allowlists, undo states, edit cancel', async () => {
    const s = resetSt();
    const m = makeChat();
    s.ai.customKey = 'canon-secret-key-7777';
    m.conflicts = [
        {
            id: 'cg1', a: 'ghost', b: 'alice', src: 'lore', book: 'Bob_Notes', comment: 'Bob entry',
            factSrc: 'story', winner: 'story', fact: 'Bob met someone', excerpt: 'Bob was at pier 2.',
            why: 'Bob moved', fix: 'Update Bob', rewrite: 'Bob was at pier 4.', status: 'open',
        },
        {
            id: 'cs1', src: 'lore', book: 'Aurelia_Vance_Book', comment: 'Log',
            factSrc: 'story', winner: 'story', fact: 'Safe fact', excerpt: 'Old line.',
            fix: 'New line', rewrite: 'New line.', status: 'open',
        },
        {
            id: 'cd1', a: 'ghost', src: 'lore', book: 'Bob_Notes', comment: 'Bob done',
            fact: 'Bob left', status: 'fixed', fixMode: 'edit', fixedIn: 'Bob_Notes', before: 'old text',
            // legacy: after is intentionally undefined
        },
    ];
    const dash = [];
    const calls = [];
    let nextAct = async () => ({ ok: true });
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        setDashboard: (k, v) => { dash.push([k, v]); },
        canUndoConflict: x => x.id === 'cd1',
        conflictAction: async (id, act, opts) => { calls.push([id, act, opts]); return nextAct(id, act, opts); },
    });

    // Real conflictDiff + aboutIds + idSuffix + tokenized data-cbook
    const html = UICANON.canonPanel(IDX.state.memory, api, { open: true, idSuffix: '_2' });
    const host = assertCleanHtml(html, 'canon-52b');
    assert.ok(!html.includes('Bob'), `canonPanel leaked linkedTo Bob: ${html}`);
    assert.ok(!html.includes('Aurelia'), 'canonPanel leaked secret-name book in HTML or data-cbook');
    assert.ok(host.querySelector('#phx-cf-rw_2-0-cg1'), 'idSuffix applied to rewrite textarea');
    const bookRows = host.querySelectorAll('[data-cbook]');
    assert.equal(bookRows.length, 2);
    assert.ok(bookRows.every(r => /^__cb_\d+$/.test(r.dataset.cbook)));

    // Non-ops conflictDiff falls back cleanly to excerpt/rewrite diff; truncated diff uses rawBefore/rawAfter
    const badDiffApi = Object.assign(Object.create(api), api, { conflictDiff: () => ({ notOps: true }) });
    const fbHtml = UICANON.conflictRewriteHtml(m.conflicts[1], badDiffApi);
    assert.ok(fbHtml.includes('phx-diff-add'));
    const truncApi = Object.assign(Object.create(api), api, {
        conflictDiff: () => ({ ops: [{ type: 'eq', text: 'safe' }], added: 0, removed: 0, truncated: true }),
    });
    const trHtml = UICANON.conflictRewriteHtml(m.conflicts[0], truncApi);
    assert.ok(trHtml.includes('data-diff-redacted="1"'), 'rawBefore/rawAfter + aboutIds must redact truncated diff');

    // Tokenized data-cbook resolves back to real book name on canonChange
    const modeSel = bookRows[0].querySelector('[data-cbset="mode"]');
    modeSel.value = 'edit';
    assert.equal(UICANON.canonChange(modeSel, api), true);
    assert.equal(dash[0][0], 'canon.books');
    assert.equal(dash[0][1].Bob_Notes.mode, 'edit');

    // canonChange allowlists, BAD_KEYS, unknown token, invalid mode, badInput, and focusout restore
    const prevDash = dash.length;
    assert.equal(UICANON.canonChange(makeNode('input', { type: 'checkbox', 'data-cset': '__proto__' }), api), false);
    assert.equal(UICANON.canonChange(makeNode('input', { type: 'checkbox', 'data-cset': 'ranking' }), api), false);
    const badCb = makeNode('input', { type: 'checkbox', 'data-cbset': 'constructor' });
    bookRows[0].appendChild(badCb);
    assert.equal(UICANON.canonChange(badCb, api), false);
    const badMode = makeNode('select', { 'data-cbset': 'mode' });
    badMode.value = 'delete';
    bookRows[0].appendChild(badMode);
    assert.equal(UICANON.canonChange(badMode, api), false);
    const badRow = makeNode('div', { 'data-cbook': '__cb_999' });
    const badRowSel = makeNode('input', { type: 'checkbox', 'data-cbset': 'auto' });
    badRow.appendChild(badRowSel);
    host.querySelector('.phx-canon').appendChild(badRow);
    assert.equal(UICANON.canonChange(badRowSel, api), false);
    const protoRow = makeNode('div', { 'data-cbook': '__proto__' });
    const protoSel = makeNode('input', { type: 'checkbox', 'data-cbset': 'auto' });
    protoRow.appendChild(protoSel);
    assert.equal(UICANON.canonChange(protoSel, api), false);
    const tokInp = host.querySelector('[data-cset="tokens"]');
    const origTok = tokInp.value;
    tokInp.value = '';
    tokInp.validity = { badInput: true };
    assert.equal(UICANON.canonChange(tokInp, api), false);
    assert.equal(tokInp.value, origTok);
    tokInp.value = 'abc';
    tokInp.validity = { badInput: true };
    assert.equal(UICANON.canonFocusOut(tokInp, api), true);
    assert.equal(tokInp.value, origTok);
    assert.equal(dash.length, prevDash, 'rejected canonChange calls must not write settings');

    // Disabled button returns false (UB-H3)
    const upDisabled = host.querySelector('[data-cact="up"]');
    assert.equal(upDisabled.disabled, true);
    assert.equal(await UICANON.canonClick(upDisabled, IDX.state.memory, api), false);

    // Edit cancel (false) and { ok: false, error } return false & redact aboutIds + credentials
    const editBtn = host.querySelector('[data-cid="cg1"] [data-cact="edit"]');
    nextAct = async () => false;
    assert.equal(await UICANON.canonClick(editBtn, IDX.state.memory, api), false);
    toasts.length = 0;
    nextAct = async () => ({ ok: false, error: 'Failed editing Bob' });
    assert.equal(await UICANON.canonClick(editBtn, IDX.state.memory, api), false);
    assert.equal(toasts.length, 1);
    assert.ok(!toasts[0].msg.includes('Bob'));
    toasts.length = 0;
    nextAct = async () => { throw new Error('Boom canon-secret-key-7777'); };
    assert.equal(await UICANON.canonClick(editBtn, IDX.state.memory, api), false);
    assert.ok(!toasts[0].msg.includes('canon-secret-key-7777'));

    // Undo: legacy modified-since (after === undefined) cancel, busy, no-snapshot, and aboutIds redaction
    const undoBtn = host.querySelector('[data-cid="cd1"] [data-cact="undo"]');
    let promptHtml = '';
    stCtx.callGenericPopup = async msg => { promptHtml = String(msg); return false; };
    calls.length = 0;
    nextAct = async () => ({ ok: false, reason: 'modified-since', error: '' });
    assert.equal(await UICANON.canonClick(undoBtn, IDX.state.memory, api), false);
    assert.ok(promptHtml.includes('No post-fix snapshot'));
    assert.ok(promptHtml.includes('Restore the saved earlier state'));
    assert.equal(calls.length, 1, 'cancelled modified-since must not retry with force');

    nextAct = async () => ({ ok: false, reason: 'modified-since', error: 'Bob changed it canon-secret-key-7777' });
    assert.equal(await UICANON.canonClick(undoBtn, IDX.state.memory, api), false);
    assert.ok(!promptHtml.includes('Bob') && !promptHtml.includes('canon-secret-key-7777'));

    toasts.length = 0;
    nextAct = async () => ({ ok: false, reason: 'busy' });
    assert.equal(await UICANON.canonClick(undoBtn, IDX.state.memory, api), false);
    assert.ok(toasts.some(t => t.level === 'info' && /already in progress/i.test(t.msg)));

    toasts.length = 0;
    nextAct = async () => ({ ok: false, reason: 'no-snapshot' });
    assert.equal(await UICANON.canonClick(undoBtn, IDX.state.memory, api), false);
    assert.ok(toasts.some(t => t.level === 'warning' && /snapshot/i.test(t.msg)));
});

test('P5.2B: UB-H2, UB-M8, UB-M11, UB-L3, UB-L4, UB-L8, UB-N3 — ui-lore & ui-inbox redaction, dirty patch, warnings, busy, races', async () => {
    const s = resetSt();
    const m = makeChat();
    s.ai.customKey = 'lore-secret-key-5555';
    m.loreInbox = [
        {
            id: 'lg1', charId: 'ghost', book: 'Bob_Ledger', knowers: ['bob'],
            entry: {
                comment: '[PhoneSim] Bob file', content: 'Bob was seen', key: ['Bob'], keysecondary: [],
                position: 0, depth: 4, role: 1, order: 100, probability: 100, scanDepth: 12,
            },
        },
        {
            id: 'lr1', book: 'City', // missing knowers -> lv.knowers === ['public']
            entry: {
                comment: '[PhoneSim] Regex', content: 'Clean', key: ['/a,b/i'], keysecondary: [],
                excludeRecursion: true, preventRecursion: true, useProbability: false,
                position: 0, depth: 4, role: 1, order: 10, probability: 50, scanDepth: 7,
            },
        },
        {
            id: 'ls1', book: 'Aurelia_Vance_Book', knowers: ['alice'],
            entry: { comment: '[PhoneSim] Safe title', content: 'Safe body', key: ['dock'], keysecondary: [] },
        },
        {
            id: 'ls2', book: 'City', knowers: ['alice'],
            entry: { comment: '[PhoneSim] Plain', content: 'Mentions Aurelia Vance', key: ['dock'], keysecondary: [] },
        },
    ];
    m.loreMap = {
        'Bob_Ledger::1': { charId: 'ghost', knowers: ['bob', 'ghost'] },
        'Empty::2': null,
    };
    m.conflicts = [{
        id: 'ic1', a: 'ghost', src: 'lore', book: 'Bob_Ledger', comment: 'Note',
        factSrc: 'story', winner: 'story', fact: 'Aurelia Vance & Bob', excerpt: 'Aurelia Vance here',
        fix: 'Fix', rewrite: 'Bob left', status: 'open',
    }];

    const updates = [];
    const approves = [];
    const writes = [];
    let approveImpl = async (id, patch) => {
        approves.push([id, patch]);
        return { ok: true, book: id === 'lg1' ? 'Bob_Ledger' : 'City', warnings: ['Check Bob note'] };
    };
    // Both writeLore and approveLore overridden -> must call approveLore, NOT writeLore (UB-M11)
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        updateLoreDraft: (id, patch) => { updates.push([id, patch]); return IDX.api.updateLoreDraft(id, patch); },
        writeLore: async it => { writes.push(it.id); },
        approveLore: (id, patch) => approveImpl(id, patch),
        conflictAction: async () => ({ ok: false, error: 'Bob failed lore-secret-key-5555' }),
    });

    const host = makeNode('div');
    UILORE.renderLoreTab(host, api, { idSuffix: '_3' });
    assertCleanHtml(host.innerHTML, 'lore-52b');
    assert.ok(host.querySelector('#phx-lw_3-0-lg1-comment'), 'idSuffix applied in ui-lore');
    // Header of lg1 and loreMap must not leak Bob (while knower picker checkbox for Bob still exists)
    const lg1Head = host.querySelector('[data-li="lg1"] .phx-row').innerHTML;
    assert.ok(!lg1Head.includes('Bob'), `lore header leaked Bob: ${lg1Head}`);
    const writtenHtml = host.querySelector('[data-dkey="lore-written"]').innerHTML;
    assert.ok(!writtenHtml.includes('Bob') && !writtenHtml.includes('bob') && writtenHtml.includes('Empty::2'));
    // Missing knowers renders public, not nobody (__none__)
    const lr1Head = host.querySelector('[data-li="lr1"] .phx-row').innerHTML;
    assert.ok(lr1Head.includes('public') && !lr1Head.includes('__none__'));
    // RECURSION includes 'both' and selects it
    assert.equal(host.querySelector('[data-li="lr1"] [data-le="recursion"]').value, 'both');

    // Untouched approve sends patch === undefined and skips updateLoreDraft & writeLore
    toasts.length = 0;
    await host.querySelector('[data-li="lr1"] [data-lo="approve"]').dispatch('click');
    assert.equal(updates.length, 0, 'approveLore path must not pre-call updateLoreDraft');
    assert.equal(writes.length, 0, 'overridden approveLore wins over overridden writeLore');
    assert.deepEqual(approves[0], ['lr1', undefined]);
    assert.deepEqual(m.loreInbox[1].entry.key, ['/a,b/i']);
    assert.equal(m.loreInbox[1].entry.useProbability, false);

    // Editing only depth in DOM (without change) sends only { depth: 0 } (0 accepted!)
    const lr1Depth = host.querySelector('[data-li="lr1"] [data-le="depth"]');
    lr1Depth.value = '0';
    await host.querySelector('[data-li="lr1"] [data-lo="approve"]').dispatch('click');
    assert.deepEqual(approves[1], ['lr1', { depth: 0 }]);

    // 0 vs '' on depth/scanDepth, badInput on focusout, blank role rejected
    const lr1Card = host.querySelector('[data-li="lr1"]');
    const sd = lr1Card.querySelector('[data-le="scanDepth"]');
    sd.value = '0';
    await sd.dispatch('change');
    assert.equal(api.readLoreDraftLevers(m.loreInbox[1]).scanDepth, 0);
    sd.value = '';
    sd.validity = { badInput: true };
    await sd.dispatch('change');
    assert.equal(sd.value, '0');
    assert.equal(api.readLoreDraftLevers(m.loreInbox[1]).scanDepth, 0);
    sd.value = '';
    sd.validity = { badInput: true };
    await sd.dispatch('focusout');
    assert.equal(sd.value, '0');
    sd.validity = { badInput: false };
    sd.value = '';
    await sd.dispatch('change');
    assert.equal(api.readLoreDraftLevers(m.loreInbox[1]).scanDepth, null);

    const roleSel = lr1Card.querySelector('[data-le="role"]');
    roleSel.value = '';
    await roleSel.dispatch('change');
    assert.equal(roleSel.value, '1', 'blank role must not coerce to 0');
    assert.equal(m.loreInbox[1].entry.role, 1);

    // Redacted field placeholder preserved on change & approve; warnings/Written-to/error toasts redact Bob
    const lg1Card = host.querySelector('[data-li="lg1"]');
    const lg1Content = lg1Card.querySelector('[data-le="content"]');
    assert.equal(lg1Content.value, UIPROP.REDACTED_TEXT);
    await lg1Content.dispatch('change');
    assert.equal(m.loreInbox[0].entry.content, 'Bob was seen');
    assert.deepEqual(UILORE.readLoreDraftPatchFromDom(lg1Card, m.loreInbox[0], api), {});
    const warnHtml = UILORE.loreDraftLeversHtml(m.loreInbox[0], api, { warnings: ['Warn about Bob'] });
    assert.ok(!warnHtml.includes('Warn about Bob'));

    toasts.length = 0;
    approveImpl = async () => ({ ok: false, reason: 'busy', error: 'Busy writing Bob' });
    lg1Card.querySelector('[data-le="order"]').value = '222';
    await lg1Card.querySelector('[data-lo="approve"]').dispatch('click');
    assert.equal(host.querySelector('[data-li="lg1"] [data-le="order"]').value, '222', 'busy must keep unsaved DOM edits');
    assert.ok(toasts.some(t => t.level === 'info') && toasts.every(t => !t.msg.includes('Bob')));

    toasts.length = 0;
    approveImpl = async () => ({ ok: false, error: 'Failed Bob', warnings: ['Bob warn'] });
    await lg1Card.querySelector('[data-lo="approve"]').dispatch('click');
    assert.ok(toasts.every(t => !t.msg.includes('Bob')));
    assert.ok(!lg1Card.querySelector('[data-lore-warn]').innerHTML.includes('Bob'));

    toasts.length = 0;
    approveImpl = async () => ({ ok: true, book: 'Bob_Ledger', warnings: ['Bob warn'] });
    await lg1Card.querySelector('[data-lo="approve"]').dispatch('click');
    assert.ok(toasts.some(t => t.level === 'warning'));
    assert.ok(toasts.some(t => t.level === 'success'));
    assert.ok(toasts.every(t => !t.msg.includes('Bob')));

    // Legacy writeLore without updateLoreDraft falls back to applyLoreDraftPatch
    let legacyWritten = null;
    const legItem = { id: 'leg1', book: 'City', knowers: ['alice'], entry: { comment: '[PhoneSim] L', content: 'old', depth: 4 } };
    const legCard = makeNode('div');
    legCard.innerHTML = UILORE.loreDraftLeversHtml(legItem, IDX.api);
    legCard.querySelector('[data-le="depth"]').value = '9';
    await UILORE.approveLoreDraftFromCard(legCard, legItem, {
        state: IDX.state, S: IDX.S,
        writeLore: async it => { legacyWritten = it.entry.depth; },
    });
    assert.equal(legacyWritten, 9);

    // Default alive in approveLoreDraftFromCard aborts on chatEpoch race
    const raceDef = deferred();
    const raceP = UILORE.approveLoreDraftFromCard(legCard, legItem, {
        state: IDX.state, S: IDX.S,
        approveLore: async () => raceDef.promise,
    });
    IDX.state.chatEpoch++;
    raceDef.resolve({ ok: true, book: 'City' });
    toasts.length = 0;
    assert.equal((await raceP).aborted, true);
    assert.equal(toasts.length, 0);

    // host.onchange ignores edits after chat switch (UB-M8)
    const updBefore = updates.length;
    const staleInp = host.querySelector('[data-li="lr1"] [data-le="order"]');
    staleInp.value = '777';
    await staleInp.dispatch('change');
    assert.equal(updates.length, updBefore);

    // hasOwn guard on char:constructor and src = 'constructor'
    const hProto = makeNode('div');
    UILORE.renderLoreTab(hProto, api, { loreSrc: 'char:constructor' });
    hProto.onchange({ target: makeNode('input', { 'data-lc': 'book', value: 'x' }) });
    assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'lore'), false);
    const hProto2 = makeNode('div');
    UILORE.renderLoreTab(hProto2, api, { loreSrc: 'constructor' });
    hProto2.onchange({ target: makeNode('input', { 'data-lc': 'book', value: 'x' }) });
    assert.equal(Object.prototype.hasOwnProperty.call(Function.prototype, 'book'), false);

    // ui-inbox: it.book & canonSec redaction, lore-all skips secret-name & book-redacted, cf-edit error toast, focusout, idSuffix, no Phase 5 toast
    const ixHost = makeNode('div');
    UIINBOX.renderOverviewTab(ixHost, api, { idSuffix: '_4' });
    assertCleanHtml(ixHost.innerHTML, 'inbox-52b');
    assert.ok(ixHost.querySelector('#phx-ix-cf_4-0-ic1'));
    assert.ok(ixHost.querySelector('#phx-ix-lw_4-0-lg1-comment'));
    assert.ok(!ixHost.innerHTML.includes('Aurelia_Vance_Book') && !ixHost.innerHTML.includes('Aurelia Vance'));
    assert.ok(!ixHost.querySelector('[data-ix-li="lg1"] .phx-row').innerHTML.includes('Bob'));
    assert.ok(!ixHost.querySelector('[data-ix-cid="ic1"]').innerHTML.includes('Bob'));
    const ixDepth = ixHost.querySelector('[data-ix-li="lr1"] [data-le="depth"]');
    ixDepth.value = '';
    ixDepth.validity = { badInput: true };
    await ixDepth.dispatch('focusout');
    assert.equal(ixDepth.value, '4');

    const ixRw = ixHost.querySelector('[data-ix-cid="ic1"] [data-cf-rewrite]');
    ixRw.value = 'Keep my draft';
    toasts.length = 0;
    await ixHost.querySelector('[data-ix="cf-edit"][data-id="ic1"]').dispatch('click');
    assert.equal(ixHost.querySelector('[data-ix-cid="ic1"] [data-cf-rewrite]').value, 'Keep my draft');
    assert.ok(toasts.length === 1 && !toasts[0].msg.includes('Bob') && !toasts[0].msg.includes('lore-secret-key-5555'));

    writes.length = 0;
    stCtx.callGenericPopup = async () => true;
    await ixHost.querySelector('[data-ix="lore-all"]').dispatch('click');
    assert.deepEqual(writes, ['lr1'], 'lore-all must skip aboutIds, secret-name, and book-redacted drafts');

    const ixSrc = readFileSync(new URL('../src/ui-inbox.js', import.meta.url), 'utf8');
    assert.ok(!ixSrc.includes('expands in Phase 5'));
    assert.ok(!ixSrc.includes("act === 'undo'"));
});

test('P5.2B: UB-H4, UB-M4, UB-M5, UB-L9, UB-N2 — ui-assist scoping, exclusions, grid2 wrap, pruneAssistUndo, empty undo, settings', async () => {
    const s = resetSt();
    const m = makeChat();
    s.ai.customKey = 'assist-secret-key-3333';
    const reqs = [];
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        assistField: async req => {
            reqs.push(req);
            if (req.estimateOnly) return { inputTokens: 20, outputTokens: 30, totalTokens: 50, tier: 'fast', profile: 'p assist-secret-key-3333' };
            return req.mode === 'suggest' ? ['idea1'] : 'generated-val';
        },
    });

    // World sheet scoping + hidden redactLog + SKIP (offlimits, data-my, data-psy="secrets", revealBrief, data-assist="0")
    const mbody = makeNode('div', { class: 'phx-mbody' });
    mbody.innerHTML = `
      <div class="phx-wsec"><textarea class="text_pole" data-wsec="tone" data-wf="text">rainy</textarea></div>
      <div class="phx-wsec is-hidden"><textarea class="text_pole" data-wsec="secrets" data-wf="text">LEAK_HIDDEN_WS</textarea></div>
      <div class="phx-wsec is-hidden"><textarea class="text_pole" data-wsec="offlimits" data-wf="text">LEAK_OFFLIMITS</textarea></div>
      <div data-settings-pane="images">
        <details class="phx-adv" open>
          <input class="text_pole" data-s="images.style" value="">
          <input class="text_pole" data-s="images.customModel" value="LEAK_MODEL">
          <input class="text_pole" data-s="imgBase" value="LEAK_IMGBASE">
          <input class="text_pole" data-s="paths.avatar" value="LEAK_PATHS">
          <input class="text_pole" data-path="bgDay" value="LEAK_DATAPATH">
          <select class="text_pole" data-profile-sel="1"><option value="LEAK_PROF" selected>P</option></select>
          <textarea class="text_pole" data-libjson>LEAK_LIB</textarea>
          <textarea class="text_pole" data-abp-state>LEAK_ABP</textarea>
          <textarea class="text_pole" data-st-notes>LEAK_NOTES</textarea>
          <input class="text_pole" data-r-redacted="1" value="LEAK_RR">
          <input class="text_pole" data-e-redacted="1" value="LEAK_ER">
          <input class="text_pole" data-cf-redacted="1" value="LEAK_CFR">
          <input class="text_pole" data-wd-redacted="1" value="LEAK_WDR">
          <input class="text_pole" data-s="images.negative" value="KEEP_NEG">
        </details>
      </div>
      <input class="text_pole" placeholder="photo desc" value="LEAK_PHOTO_DESC">
      <textarea class="text_pole" data-my="truth">skip</textarea>
      <textarea class="text_pole" data-psy="secrets">skip</textarea>
      <textarea class="text_pole" data-qf="revealBrief">skip</textarea>
      <textarea class="text_pole" data-assist="0">skip</textarea>
      <textarea class="text_pole" data-pm="narrativeNote">keep</textarea>
    `;
    UIASSIST.enhanceAssist(mbody, api);
    for (const sel of ['[data-wsec="offlimits"]', '[data-my="truth"]', '[data-psy="secrets"]', '[data-qf="revealBrief"]', '[data-assist="0"]']) {
        assert.equal(mbody.querySelector(sel).dataset.aienh, undefined, `must skip ${sel}`);
    }
    const barCount = mbody.querySelectorAll('.phx-aibar').length;
    assert.equal(barCount, 4); // tone, hidden secrets, images.style, narrativeNote
    // Re-calling enhanceAssist does not duplicate bars
    UIASSIST.enhanceAssist(mbody, api);
    assert.equal(mbody.querySelectorAll('.phx-aibar').length, barCount);

    const bars = mbody.querySelectorAll('.phx-aibar');
    await bars[0].querySelector('[data-ai="generate"]').dispatch('click'); // public tone
    assert.equal(reqs[0].redactLog, false);
    assert.ok(!/LEAK_/.test(reqs[0].form));
    await bars[1].querySelector('[data-ai="generate"]').dispatch('click'); // hidden world-sheet
    assert.equal(reqs[1].redactLog, true);
    await bars[2].querySelector('[data-ai="generate"]').dispatch('click'); // images.style (initially '')
    assert.equal(reqs[2].redactLog, false);
    assert.ok(reqs[2].form.includes('KEEP_NEG'));
    assert.ok(!/LEAK_/.test(reqs[2].form), `images.style leaked: ${reqs[2].form}`);
    // Restoring '' works
    const styleInp = mbody.querySelector('[data-s="images.style"]');
    assert.equal(styleInp.value, 'generated-val');
    await bars[2].querySelector('[data-ai="undo"]').dispatch('click');
    assert.equal(styleInp.value, '');
    await bars[3].querySelector('[data-ai="generate"]').dispatch('click'); // narrativeNote
    assert.equal(reqs[3].redactLog, true);

    // Suggest popup passes settings: readSettings(api) to scrub customKey in estimate
    stCtx.callGenericPopup = async box => {
        await flush();
        assert.ok(!box.querySelector('[data-ai-est]').innerHTML.includes('assist-secret-key-3333'));
        return false;
    };
    await bars[0].querySelector('[data-ai="suggest"]').dispatch('click');

    // mem() switch + enhanceAssist re-entry / pruneAssistUndo clears & hides active undoBtn
    assert.equal(bars[0].querySelector('[data-ai="undo"]').hidden, false);
    IDX.state.memory.mem = MEM.emptyMemory('chat-other');
    UIASSIST.enhanceAssist(mbody, api);
    assert.equal(bars[0].querySelector('[data-ai="undo"]').hidden, true);
    assert.equal(bars[0].querySelector('[data-ai="undo"]').hasAttribute('hidden'), true);
    // Switching back to original mem must NOT resurrect cleared undoSnap
    IDX.state.memory.mem = m;
    await bars[0].querySelector('[data-ai="undo"]').dispatch('click');
    assert.equal(mbody.querySelector('[data-wsec="tone"]').value, 'generated-val');

    // .phx-grid2 wrapping keeps cell count & moves phx-span2 onto .phx-fld wrapper
    const grid = makeNode('div', { class: 'phx-grid2' });
    grid.innerHTML = `
      <label>Name <input class="text_pole" data-f="name" value="A"></label>
      <label>Handle <input class="text_pole" data-f="handle" value="a"></label>
      <label class="phx-span2">About <input class="text_pole" data-nf="about" value="x"></label>
    `;
    UIASSIST.enhanceAssist(grid, api);
    assert.equal(grid.children.length, 3, 'grid2 child count must stay 3');
    assert.equal(grid.querySelectorAll('label button').length, 0);
    assert.ok(grid.children[1].classList.contains('phx-fld'));
    assert.ok(grid.children[2].classList.contains('phx-fld') && grid.children[2].classList.contains('phx-span2'));
    assert.equal(grid.children[2].querySelector('label').classList.contains('phx-span2'), false);

    // UB-L9: assisting data-nf="about" in renderNetworksTab keeps undo button alive
    const netHost = makeNode('div');
    UIPROF.renderNetworksTab(netHost, api, { openNet: 'guild' });
    UIASSIST.enhanceAssist(netHost, api);
    const aboutInp = netHost.querySelector('[data-nf="about"]');
    const aboutBar = aboutInp.closest('.phx-fld').querySelector('.phx-aibar');
    await aboutBar.querySelector('[data-ai="generate"]').dispatch('click');
    assert.equal(m.networks[0].about, 'generated-val');
    assert.equal(netHost.querySelector('[data-nf="about"]'), aboutInp, 'nf=about must not redraw away input');
    assert.equal(aboutBar.querySelector('[data-ai="undo"]').hidden, false);
    await aboutBar.querySelector('[data-ai="undo"]').dispatch('click');
    assert.equal(m.networks[0].about, 'Dock workers');
});

test('P5.2B: UB-M1, UB-M2, UB-M6..M9, UB-L1, UB-L2, UB-L6, UB-L7, UB-T5 — apps, safeColor, rules, profiles, web, images-meta, budget', async () => {
    const s = resetSt();
    const m = makeChat();
    s.ai.customKey = 'apps-secret-key-8888';

    // safeColor blocks CSS/URL injection across proposal fields & network dot
    const evilCol = 'red;background:url(javascript:alert(1))';
    const colProp = AIP.normalizeProposal({
        kind: 'col',
        items: [
            { id: 'c1', type: 'color', proposed: evilCol },
            { id: 'c2', type: 'appSkin', proposed: { id: 'chats', label: 'X', icon: '💬', color: evilCol } },
            { id: 'c3', type: 'bubbles', proposed: { own: evilCol, theirs: evilCol } },
            { id: 'c4', type: 'network', proposed: { name: 'N', color: evilCol } },
        ],
    });
    const colNode = assertCleanHtml(UIPROP.renderProposalReview(colProp, IDX.api), 'safe-color');
    for (const el of colNode.querySelectorAll('[style]')) {
        assert.ok(!/javascript:|url\(/i.test(el.getAttribute('style')), `unsafe style: ${el.getAttribute('style')}`);
    }
    m.networks[0].color = evilCol;
    const netDotHost = makeNode('div');
    UIPROF.renderNetworksTab(netDotHost, IDX.api, {});
    assert.ok(!/javascript:|url\(/i.test(netDotHost.querySelector('.phx-netdot').getAttribute('style')));

    // ui-apps: cardThemeInfo spoiler/secret scrubbing, appIdeas icon/ownerId, use-idea blank, bp-propose direction/undo/isPlain/spoiler, app-ideas newBusy
    m.appIdeas = [
        { ownerId: 'ghost', label: 'Bob Radar', icon: 'Aurelia Vance', summary: 'Track Bob', request: 'Find Bob', vibe: 'Bob noir', kit: '' },
        { ownerId: 'alice', label: 'Clean', icon: '👩‍💻🚀', summary: 'Ok', request: 'Ok req', vibe: 'calm', kit: '' },
    ];
    let bpRuns = [];
    let bpResult = null;
    let badgeRefreshes = 0;
    let undoList = [];
    const appApi = Object.assign(Object.create(IDX.api), IDX.api, {
        cardThemeInfo: () => ({ available: true, kind: 'card', error: 'Err apps-secret-key-8888 Aurelia Vance' }),
        proposalUndoList: () => undoList,
        undoProposal: async id => { undoList = undoList.filter(x => x.id !== id); return { ok: true, id, label: 'BP' }; },
        propose: Object.assign({}, IDX.api.propose, {
            run: async (kind, opts) => {
                if (kind === 'appBlueprint') bpRuns.push(Object.assign({}, opts));
                if (opts.estimateOnly) return { ok: true, estimateOnly: true, sources: [], estimate: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
                return { ok: true, proposal: AIP.normalizeProposal({ kind, items: [{ id: 'x', type: 'text', proposed: 'v', checked: true }] }) };
            },
        }),
        applyProposal: async () => {
            undoList = [{ id: 'u_bp', label: 'BP' }];
            return { ok: true, appliedCount: 1, undoId: 'u_bp', result: bpResult };
        },
    });
    const appHost = makeNode('div');
    const appCtrl = UIAPPS.renderAppsTab(appHost, appApi, { appSel: '__home', refreshBadges: () => { badgeRefreshes++; } });
    assert.ok(!appHost.innerHTML.includes('apps-secret-key-8888'));
    assert.ok(!appHost.innerHTML.includes('Aurelia Vance'));
    await appHost.querySelector('[data-aa="newform"]').dispatch('click');
    const chips = appHost.querySelectorAll('[data-aa="use-idea"]');
    assert.ok(!chips[0].textContent.includes('Bob') && !chips[0].textContent.includes('Aurelia') && !chips[0].textContent.startsWith('A '));
    assert.ok(chips[1].textContent.startsWith('👩‍💻 Clean'));
    toasts.length = 0;
    await chips[0].dispatch('click');
    assert.equal(appHost.querySelector('[data-an="request"]').value, '');
    assert.equal(appHost.querySelector('[data-an="label"]').value, '');
    assert.equal(appHost.querySelector('[data-an="vibe"]').value, '');
    assert.ok(toasts.some(t => t.level === 'warning'));

    // bp-propose omits request, honors edited direction, refreshes badges on undo-only, ignores non-plain bp, blanks spoiler bp
    appHost.querySelector('[data-an="request"]').value = 'initial req';
    stCtx.callGenericPopup = async box => {
        const dir = box.querySelector('[data-prop-dir]');
        dir.value = 'edited req';
        await dir.dispatch('input');
        await box.querySelector('[data-prop-go]').dispatch('click');
        await box.querySelector('[data-prop-act="apply"]').dispatch('click');
        await box.querySelector('[data-prop-act="undo-last"]').dispatch('click');
        return true;
    };
    badgeRefreshes = 0;
    await appHost.querySelector('[data-aa="bp-propose"]').dispatch('click');
    const realBpRun = bpRuns.find(o => !o.estimateOnly);
    assert.equal(realBpRun.request, undefined);
    assert.equal(realBpRun.direction, 'edited req');
    assert.equal(badgeRefreshes, 1, 'refreshBadges must run when res.undone && !res.applied');

    m.appBlueprintDraft = { blueprint: ['not-plain'] };
    bpResult = null;
    stCtx.callGenericPopup = async box => {
        await box.querySelector('[data-prop-go]').dispatch('click');
        await box.querySelector('[data-prop-act="apply"]').dispatch('click');
        return true;
    };
    await appHost.querySelector('[data-aa="bp-propose"]').dispatch('click');
    assert.equal(appHost.querySelector('[data-abp-card]'), null);

    bpResult = { blueprint: { ownerId: 'ghost', label: 'Bob Spy', vibe: 'Bob dark', icon: 'Aurelia Vance', summary: 'Bob notes' } };
    await appHost.querySelector('[data-aa="bp-propose"]').dispatch('click');
    assert.equal(appHost.querySelector('[data-an="label"]').value, '');
    assert.equal(appHost.querySelector('[data-an="vibe"]').value, '');
    assert.ok(!appHost.querySelector('[data-abp-card]').innerHTML.includes('Bob'));
    assert.ok(!appHost.querySelector('[data-abp-card]').innerHTML.includes('Aurelia'));
    // app-ideas error handled by safeToast
    stCtx.callGenericPopup = async () => { throw new Error('boom apps-secret-key-8888'); };
    toasts.length = 0;
    await appHost.querySelector('[data-aa="app-ideas"]').dispatch('click');
    assert.ok(toasts.some(t => t.level === 'error' && !t.msg.includes('apps-secret-key-8888')));
    appCtrl.destroy();

    // suggestRulesFlow apply->undo, unrelated rule added while open, earlier-rule undo redraw, double-click guard (UB-M6, UB-M9)
    m.rules = [IDX.api.newRule({ id: 'r_old', name: 'Old Rule' })];
    let rUndo = [{ id: 'u_old', label: 'Old Rule' }];
    const rApi = Object.assign(Object.create(IDX.api), IDX.api, {
        proposalUndoList: () => rUndo,
        propose: Object.assign({}, IDX.api.propose, {
            run: async (k, o) => o.estimateOnly
                ? { ok: true, estimateOnly: true, sources: [], estimate: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } }
                : { ok: true, proposal: AIP.normalizeProposal({ kind: k, items: [{ id: 'rn', type: 'rule', proposed: { name: 'Temp' }, checked: true }] }) },
        }),
        applyProposal: async () => {
            const nr = IDX.api.newRule({ id: 'r_tmp', name: 'Temp' });
            m.rules.push(nr);
            rUndo = [{ id: 'u_tmp', label: 'Temp' }, ...rUndo];
            return { ok: true, appliedCount: 1, undoId: 'u_tmp', result: { rules: [nr] } };
        },
        undoProposal: async id => {
            if (id === 'u_tmp') m.rules = m.rules.filter(x => x.id !== 'r_tmp');
            if (id === 'u_old') m.rules = m.rules.filter(x => x.id !== 'r_old');
            rUndo = rUndo.filter(x => x.id !== id);
            return { ok: true, id, label: id };
        },
    });
    stCtx.callGenericPopup = async box => {
        await box.querySelector('[data-prop-go]').dispatch('click');
        await box.querySelector('[data-prop-act="apply"]').dispatch('click');
        m.rules.push(IDX.api.newRule({ id: 'r_unrelated', name: 'Unrelated' }));
        await box.querySelector('[data-prop-act="undo-last"]').dispatch('click');
        return true;
    };
    const undoneAdded = await UIRULES.suggestRulesFlow(rApi, '');
    assert.deepEqual(undoneAdded, [], 'apply->undo must return [] and ignore unrelated rule');
    m.rules = [IDX.api.newRule({ id: 'r_old', name: 'Old Rule' })];
    let rBadges = 0;
    const rHost = makeNode('div');
    UIRULES.renderRulesTab(rHost, rApi, { refreshBadges: () => { rBadges++; } });
    assert.ok(rHost.innerHTML.includes('Old Rule'));
    const rGate = deferred();
    let rPops = 0;
    stCtx.callGenericPopup = async box => {
        rPops++;
        await rGate.promise;
        await box.querySelector('[data-prop-cfg-undo] [data-prop-undo]').dispatch('click');
        return true;
    };
    const sugBtn = rHost.querySelector('[data-ra="suggest"]');
    const sp1 = sugBtn.dispatch('click');
    assert.equal(sugBtn.disabled, true);
    await sugBtn.dispatch('click'); // double-click ignored
    rGate.resolve();
    await sp1;
    assert.equal(rPops, 1);
    assert.equal(rBadges, 1);
    assert.ok(!rHost.innerHTML.includes('Old Rule'), 'undoing earlier rule must redraw rules tab');

    // ui-plot: UB-M6/UB-M9 suggestrules double-click guard & apply->undo does not select deleted rule
    const plHost = makeNode('div');
    const plUi = { eventSel: '__cadence' };
    UIPLOT.renderEventsTab(plHost, rApi, plUi);
    const plGate = deferred();
    let plPops = 0;
    stCtx.callGenericPopup = async box => {
        plPops++;
        await plGate.promise;
        await box.querySelector('[data-prop-go]').dispatch('click');
        await box.querySelector('[data-prop-act="apply"]').dispatch('click');
        await box.querySelector('[data-prop-act="undo-last"]').dispatch('click');
        return true;
    };
    const plBtn = plHost.querySelector('[data-ev="suggestrules"]');
    const plP = plBtn.dispatch('click');
    assert.equal(plBtn.disabled, true);
    await plBtn.dispatch('click');
    plGate.resolve();
    await plP;
    assert.equal(plPops, 1);
    assert.equal(plUi.eventSel, '__cadence');

    // ui-npcs: UB-H3 disabled [data-nact] returns false synchronously (no redraw)
    const npcBox = makeNode('div', { class: 'phx-npcs' });
    npcBox.innerHTML = '<button data-nact="suggest-social" disabled></button><div data-nid="bob"><button data-nact="promote" disabled></button></div>';
    assert.equal(UINPC.npcClick(npcBox.querySelector('[data-nact="suggest-social"]'), rApi), false);
    assert.equal(UINPC.npcClick(npcBox.querySelector('[data-nact="promote"]'), rApi), false);

    // ui-profiles: UB-M6 double-click guard on newmystery, mybrief, aifill, mydevelop
    for (const act of ['newmystery', 'mybrief', 'aifill', 'mydevelop']) {
        const g = deferred();
        let calls = 0;
        const pBtn = makeNode('button', { 'data-act': act });
        const pApi = act === 'mydevelop'
            ? Object.assign(Object.create(rApi), rApi, { developMystery: async () => { calls++; await g.promise; } })
            : rApi;
        stCtx.callGenericPopup = async () => { calls++; await g.promise; return true; };
        const p1 = UIPROF.profileClick(act, makeNode('div'), 'ghost', IDX.state.memory, pApi, () => {}, pBtn);
        assert.equal(pBtn.disabled, true, `${act} must disable synchronously`);
        await UIPROF.profileClick(act, makeNode('div'), 'ghost', IDX.state.memory, pApi, () => {}, pBtn);
        g.resolve();
        await p1;
        assert.equal(calls, 1, `${act} must ignore double-click`);
        assert.equal(pBtn.disabled, false);
    }

    // ui-profiles: UB-L1, UB-L2, UB-M6
    assert.equal(await UIPROF.openFillPopup('__proto__', rApi), null);
    assert.equal(await UIPROF.openFillPopup('constructor', rApi), null);
    assert.equal(await UIPROF.reviewFill('constructor', { fields: { bio: 'x' } }, rApi), null);
    m.cast.corp = { id: 'corp', name: 'Harbor Co', kind: 'entity', hasPhone: false };
    stCtx.callGenericPopup = async box => {
        assert.equal(box.querySelector('[data-prop-field="entity"]').checked, true);
        assert.equal(box.querySelector('[data-prop-field="secret"]').checked, false);
        return true;
    };
    await UIPROF.openFillPopup('corp', rApi);
    // Legacy openFillPopup redacts title with safeText
    m.cast.sp = { id: 'sp', name: 'Aurelia Vance', kind: 'character' };
    let legTitle = '';
    stCtx.callGenericPopup = async box => { legTitle = box.querySelector('h3').textContent; return false; };
    await UIPROF.openFillPopup('sp', Object.assign(Object.create(IDX.api), IDX.api, { fillProfile: async () => null }));
    assert.ok(!legTitle.includes('Aurelia Vance'));
    // reviewFill with res.proposal sets noRerun: true; async applyProfile is awaited
    stCtx.callGenericPopup = async box => {
        assert.equal(box.querySelector('[data-prop-act="rerun"]'), null);
        return true;
    };
    await UIPROF.reviewFill('alice', { proposal: AIP.normalizeProposal({ kind: 'profileFill', items: [] }) }, rApi);
    let awaitedDone = false;
    stCtx.callGenericPopup = async () => true;
    const rfRes = await UIPROF.reviewFill('alice', { fields: { bio: 'new bio' } }, Object.assign(Object.create(IDX.api), IDX.api, {
        applyProfile: async () => { await new Promise(r => setTimeout(r, 10)); awaitedDone = true; return 1; },
    }));
    assert.equal(awaitedDone, true);
    assert.equal(rfRes.appliedCount, 1);
    // BAD_KEYS on actlvl, ent, nf
    assert.equal(UIPROF.profileChange(makeNode('input', { 'data-actlvl': '__proto__', value: '50' }), m.cast.alice, IDX.state.memory, rApi), false);
    assert.equal(UIPROF.profileChange(makeNode('input', { 'data-ent': 'constructor', value: 'x' }), m.cast.corp, IDX.state.memory, rApi), false);
    const badNf = makeNode('input', { 'data-nf': 'constructor', value: 'evil' });
    netDotHost.querySelector('[data-nid="guild"]').appendChild(badNf);
    await badNf.dispatch('change');
    assert.equal(Object.prototype.hasOwnProperty.call(m.networks[0], 'constructor'), false);

    // ui-web: UB-L1 (aboutIds + redacted pair title) & UB-M8 (render-time alive)
    m.cast.ghost.rel = { bob: 'rival' };
    const wHost = makeNode('div');
    const wUi = { web: { show: 'all', pick: { edge: 'bob|ghost' } } };
    UIWEB.renderWebTab(wHost, rApi, wUi);
    let webHead = '';
    stCtx.callGenericPopup = async box => { webHead = box.querySelector('.phx-prop-head').innerHTML; return true; };
    await wHost.querySelector('[data-wseed="bob|ghost"]').dispatch('click');
    assert.ok(!webHead.includes('Bob'), `webSeed pair title leaked Bob: ${webHead}`);
    wUi.isClosed = true;
    let wPopped = false;
    stCtx.callGenericPopup = async () => { wPopped = true; return true; };
    await wHost.querySelector('[data-wseed="bob|ghost"]').dispatch('click');
    assert.equal(wPopped, false, 'closed ui must block webSeed click');

    // ui-images-meta: UB-L6, UB-L7 (hasStorageSpoiler, safeToast credential scrub, finally respects loadError, circuit=other)
    const spPhoto = { key: 'chat/sp.png', id: 'sp1', file: 'Aurelia_Vance.png', desc: 'plain', url: '/u/sp.png', owner: 'alice', kind: 'photo' };
    IDX.state.media.items = [spPhoto];
    IDX.state.media.byKey.set(spPhoto.key, spPhoto);
    let seenRedact = null;
    const pmApi = Object.assign(Object.create(IDX.api), IDX.api, {
        propose: Object.assign({}, IDX.api.propose, {
            run: async (_k, o) => { seenRedact = o.redactLog; return { ok: true, estimateOnly: true, sources: [] }; },
        }),
    });
    const pmUi = {};
    const pmNode = makeNode('div');
    pmNode.innerHTML = UIIMGMETA.photoMetaEditorHtml(spPhoto, pmApi, pmUi);
    const pmBtn = pmNode.querySelector('[data-pma="suggest-triggers"]');
    stCtx.callGenericPopup = async () => {
        await flush();
        IDX.state.media.loadError = { message: 'late error' };
        throw new Error('fail apps-secret-key-8888');
    };
    toasts.length = 0;
    await UIIMGMETA.handlePhotoMetaClick({ target: pmBtn, preventDefault() {} }, pmApi, pmUi, { alive: () => true, draw: () => {} });
    assert.equal(seenRedact, true, 'hasStorageSpoiler on file must set redactLog: true');
    assert.equal(pmBtn.disabled, true, 'finally must keep disabled when media.loadError is set');
    assert.ok(toasts.some(t => t.level === 'error' && !t.msg.includes('apps-secret-key-8888')));
    IDX.state.media.loadError = null;

    // ui-budget: UB-M7 stale lastUndoId cleared when absent from proposalUndoList
    const bUi = { costSub: 'routing', amxState: { selected: 'hybrid', tierProfiles: {}, lastUndoId: 'gone_id' } };
    const bHost = makeNode('div');
    UIBUD.renderCostCenterTab(bHost, Object.assign(Object.create(IDX.api), IDX.api, { proposalUndoList: () => [] }), bUi);
    assert.equal(bHost.querySelector('[data-amx-act="undo"]'), null);
    assert.equal(bUi.amxState.lastUndoId, '');
});

test('P5.2B: UB-H3, UB-M5..M7, UB-L3, UB-L5, UB-L8, UB-L9, UB-T1 — UI.openManager integration', async () => {
    resetSt();
    const m = makeChat();
    m.conflicts = [{
        id: 'mc1', src: 'lore', book: 'City', comment: 'Pier', factSrc: 'story', winner: 'story',
        fact: 'Closed', excerpt: 'Open.', fix: 'Close', rewrite: 'Closed.', status: 'open',
    }];
    m.cast.alice.locked = false;
    const seen = [];
    const undone = [];
    let undoList = [{ id: 'u_chatA', label: 'ChatA_Unique_Undo' }];
    let setupThrows = false;
    let cfGate = null;
    const mgrApi = Object.assign(Object.create(IDX.api), IDX.api, {
        setupStatus: () => { if (setupThrows) throw new Error('boom'); return { hasChat: true, pending: true, stepsDone: {} }; },
        proposalUndoList: () => undoList,
        undoProposal: async id => { undone.push(id); undoList = undoList.filter(x => x.id !== id); return { ok: true, id, label: 'ChatA' }; },
        conflictAction: async () => { if (cfGate) await cfGate.promise; return false; },
        assistField: async () => 'ali_new',
        propose: Object.assign({}, IDX.api.propose, {
            run: async (kind, opts) => {
                seen.push(kind);
                if (opts.estimateOnly) return { ok: true, estimateOnly: true, sources: [], estimate: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
                return { ok: true, proposal: AIP.normalizeProposal({ kind, items: [{ id: 'x', type: 'text', proposed: 'v', checked: true }] }) };
            },
        }),
        applyProposal: async () => ({ ok: true, appliedCount: 1, undoId: 'u_net' }),
    });

    const drawer = makeNode('div', { id: 'phx-settings-root' });
    drawer.innerHTML = '<button data-setup-btn></button><span data-inbox-badge></span>';
    docObj.getElementById = () => null;
    await UI.initSettingsUi(mgrApi);
    docObj.getElementById = id => (id === 'phx-settings-root' ? drawer : null);

    let subPopupHandler = async () => { await flush(); return true; };
    let rootRef = null;
    let syncFileClicked = false;
    const baseCreate = docObj.createElement;
    docObj.createElement = tag => {
        const n = baseCreate(tag);
        if (String(tag).toLowerCase() === 'input') {
            n.click = () => { if (n.type === 'file') syncFileClicked = true; };
        }
        return n;
    };

    try {
        stCtx.callGenericPopup = async box => {
            if (!rootRef) {
                rootRef = box;
                // Banner & Undo AI rendered on cast tab
                assert.ok(box.querySelector('[data-setup-banner]'));
                assert.ok(box.querySelector('[data-st-aiundo]').innerHTML.includes('ChatA_Unique_Undo'));

                // Sync gating on castscan (disabled immediately, before microtask) + batchfill + secbrief
                const csGate = deferred();
                subPopupHandler = async () => { await csGate.promise; await flush(); return true; };
                const csBtn = box.querySelector('[data-act="castscan"]');
                const csP = csBtn.dispatch('click');
                assert.equal(csBtn.disabled, true, 'castscan must disable synchronously (UB-H3)');
                csGate.resolve();
                await csP;
                subPopupHandler = async () => { await flush(); return true; };
                await box.querySelector('[data-act="batchfill"]').dispatch('click');
                await box.querySelector('[data-act="secbrief"]').dispatch('click');

                // UB-L9: assist on data-f="handle" updates sidebar & keeps undo button alive
                UIASSIST.enhanceAssist(box, mgrApi);
                const hInp = box.querySelector('[data-f="handle"]');
                const hBar = hInp.closest('.phx-fld').querySelector('.phx-aibar');
                await hBar.querySelector('[data-ai="generate"]').dispatch('click');
                assert.equal(m.cast.alice.handle, 'ali_new');
                assert.equal(box.querySelector('[data-f="handle"]'), hInp, 'handle assist must not redraw away input');
                assert.equal(hBar.querySelector('[data-ai="undo"]').hidden, false);
                assert.ok(box.querySelector('.phx-cast-item[data-sel="alice"] small').textContent.includes('ali_new'));

                // People & Psychology: psybrief, psyfill (sync disable, UB-M6), suggest-nets (UB-L5: does not lock/pin pc0)
                await box.querySelector('[data-ctab="people"]').dispatch('click');
                for (const selAttr of ['[data-psybrief]', '[data-psyfill]']) {
                    const pg = deferred();
                    let pCalls = 0;
                    subPopupHandler = async () => { pCalls++; await pg.promise; await flush(); return true; };
                    const pBtn = box.querySelector(selAttr);
                    const pP = pBtn.dispatch('click');
                    assert.equal(pBtn.disabled, true, `${selAttr} must disable synchronously`);
                    await pBtn.dispatch('click');
                    pg.resolve();
                    await pP;
                    assert.equal(pCalls, 1, `${selAttr} must ignore double-click`);
                }
                subPopupHandler = async () => { await flush(); return true; };
                m.cast.alice.locked = false;
                subPopupHandler = async pb => {
                    await pb.querySelector('[data-prop-go]').dispatch('click');
                    await pb.querySelector('[data-prop-act="apply"]').dispatch('click');
                    return true;
                };
                await box.querySelector('[data-pa="suggest-nets"]').dispatch('click');
                assert.equal(m.cast.alice.locked, false, 'suggest-nets must not lock character (UB-L5)');
                subPopupHandler = async () => { await flush(); return true; };

                // Phone tab: [data-up="avatar"] triggers inp.click() synchronously (UB-H3)
                await box.querySelector('[data-ctab="phone"]').dispatch('click');
                const upP = box.querySelector('[data-up="avatar"]').dispatch('click');
                assert.equal(syncFileClicked, true, 'file input click must fire synchronously');
                await upP;

                // Canon tab: mid-flight second click on disabled edit does NOT wipe data-cf-rewrite; focusout restores tokens
                await box.querySelector('[data-hub="continuity"]').dispatch('click');
                await box.querySelector('[data-sub="canon"]').dispatch('click');
                const rwTa = box.querySelector('[data-cid="mc1"] [data-cf-rewrite]');
                rwTa.value = 'Unsaved rewrite';
                cfGate = deferred();
                const edBtn = box.querySelector('[data-cid="mc1"] [data-cact="edit"]');
                const edP = edBtn.dispatch('click');
                assert.equal(edBtn.disabled, true);
                await edBtn.dispatch('click');
                assert.equal(box.querySelector('[data-cid="mc1"] [data-cf-rewrite]'), rwTa, 'disabled click must not redraw');
                assert.equal(rwTa.value, 'Unsaved rewrite');
                cfGate.resolve();
                await edP;
                assert.equal(box.querySelector('[data-cid="mc1"] [data-cf-rewrite]').value, 'Unsaved rewrite');
                const cTok = box.querySelector('[data-cset="tokens"]');
                const origCTok = cTok.value;
                cTok.value = '';
                cTok.validity = { badInput: true };
                await cTok.dispatch('focusout');
                assert.equal(cTok.value, origCTok);

                // Groups tab: suggestnets + dirty group draft gates Undo AI via confirmLeave (UB-M7)
                await box.querySelector('[data-hub="cast"]').dispatch('click');
                await box.querySelector('[data-sub="groups"]').dispatch('click');
                await box.querySelector('[data-act="suggestnets"]').dispatch('click');
                await box.querySelector('[data-gnew]').dispatch('click');
                const gName = box.querySelector('[data-g="name"]');
                gName.value = 'Dirty Crew';
                await gName.dispatch('input');
                subPopupHandler = async () => false; // Stay
                await box.querySelector('[data-st-aiundo] [data-prop-undo]').dispatch('click');
                assert.deepEqual(undone, [], 'Undo AI must cancel when confirmLeave returns false');
                assert.equal(box.querySelector('[data-g="name"]').value, 'Dirty Crew');
                // setupStatus throwing does not crash refreshBadges (UB-L8)
                setupThrows = true;
                subPopupHandler = async () => true; // Discard
                await box.querySelector('[data-st-aiundo] [data-prop-undo]').dispatch('click');
                assert.deepEqual(undone, ['u_chatA']);
                setupThrows = false;

                // chatChanged: checkChat refreshes [data-st-aiundo] to drop Chat A's label
                undoList = [{ id: 'u_stale', label: 'Stale_ChatA_Label' }];
                await box.querySelector('[data-sub="cast"]').dispatch('click');
                assert.ok(box.querySelector('[data-st-aiundo]').innerHTML.includes('Stale_ChatA_Label'));
                undoList = [];
                IDX.state.chatEpoch++;
                UI.syncSettingsUi();
                assert.ok(!box.querySelector('[data-st-aiundo]').innerHTML.includes('Stale_ChatA_Label'));

                // Memory import clears proposalUndo (UB-L8)
                await box.querySelector('[data-hub="settings"]').dispatch('click');
                await box.querySelector('[data-sub="library"]').dispatch('click');
                IDX.state.proposalUndo.push({ id: 'pu_imp', label: 'Before import', undo: () => ({ ok: true }) });
                assert.ok(IDX.state.proposalUndo.list().length > 0);
                const imp = box.querySelector('[data-import]');
                imp.files = [{ text: async () => JSON.stringify(MEM.emptyMemory('chat-p52')) }];
                await imp.dispatch('change');
                assert.equal(IDX.state.proposalUndo.list().length, 0);
                return true;
            }
            return subPopupHandler(box);
        };
        await UI.openManager('alice', { hub: 'cast', sub: 'cast' });
        for (const k of ['castScan', 'batchProfiles', 'secretBrief', 'profileFill', 'networksGroups']) {
            assert.ok(seen.includes(k), `openManager missing kind ${k}`);
        }

        // wipeChatMemory fallback (without resetChatTransientState) clears proposalUndo (UB-L8)
        IDX.state.proposalUndo.push({ id: 'pu_wipe', label: 'Before wipe', undo: () => ({ ok: true }) });
        const wipeApi = Object.assign(Object.create(IDX.api), IDX.api, { resetChatTransientState: null });
        assert.equal(UI.wipeChatMemory(wipeApi), true);
        assert.equal(IDX.state.proposalUndo.list().length, 0);
    } finally {
        docObj.createElement = baseCreate;
        docObj.getElementById = () => null;
        await UI.initSettingsUi(IDX.api);
    }
});

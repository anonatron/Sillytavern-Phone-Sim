import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, docObj, elements, prompts, toasts, setFetch } = mock;
for (const level of ['info', 'success', 'warning', 'error']) {
    globalThis.toastr[level] = (msg, title, opts) => { toasts.push({ level, msg, title, opts }); return {}; };
}

globalThis.innerWidth = 1280;
globalThis.innerHeight = 900;

const MEM = await import('../src/memory.js');
const AM = await import('../src/asset-manifest.js');
const EV = await import('../src/events.js');
const MEDIA = await import('../src/media.js');
const STUDIO = await import('../src/ui-studio.js');
const SETUI = await import('../src/ui-settings.js');
const UI = await import('../src/ui.js');
const UIIMG = await import('../src/ui-images.js');
const UIIMGMETA = await import('../src/ui-images-meta.js');
const UIIMGST = await import('../src/ui-images-storage.js');
const UIINBOX = await import('../src/ui-inbox.js');
const UIARCS = await import('../src/ui-arcs.js');
const UIASSIST = await import('../src/ui-assist.js');
const IDX = await import('../index.js');

const origCreateElement = docObj.createElement;
const origGetById = docObj.getElementById;
const origQuerySel = docObj.querySelector;
const origBodyAppend = docObj.body.appendChild;
const origCreateObjectURL = globalThis.URL && globalThis.URL.createObjectURL;
const origRevokeObjectURL = globalThis.URL && globalThis.URL.revokeObjectURL;

test.afterEach(() => {
    docObj.createElement = origCreateElement;
    if (globalThis.URL) {
        globalThis.URL.createObjectURL = origCreateObjectURL;
        globalThis.URL.revokeObjectURL = origRevokeObjectURL;
    }
});

const VOID_TAGS = new Set(['INPUT', 'IMG', 'BR', 'HR', 'META', 'LINK', 'SOURCE', 'AREA', 'COL', 'WBR']);
const decodeEnt = s => String(s || '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const camelize = k => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const dasherize = k => k.replace(/([A-Z])/g, '-$1').toLowerCase();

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
        style: {},
        dataset,
        scrollTop: 0,
        scrollLeft: 0,
        isConnected: true,
        focused: false,
        validity: { badInput: false },
        onclick: null,
        onchange: null,
        oninput: null,
        _attrNames() { return [...attrMap.keys()]; },
        get id() { return attrMap.get('id') || ''; },
        set id(v) { el.setAttribute('id', v); },
        get name() { return attrMap.get('name') || ''; },
        set name(v) { el.setAttribute('name', v); },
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
            el.children = [];
            textVal = '';
            valueSet = false;
            parseInto(el, next, ownerDoc);
            rawHtml = next;
        },
        matches(sel) { return matchSelector(el, sel); },
        closest(sel) { let c = el; while (c) { if (matchSelector(c, sel)) return c; c = c.parentNode; } return null; },
        querySelectorAll(sel) {
            const out = [];
            const walk = n => { for (const ch of n.children) { if (matchSelector(ch, sel)) out.push(ch); walk(ch); } };
            walk(el);
            return out;
        },
        querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
        addEventListener(type, fn, opts) {
            const capture = typeof opts === 'boolean' ? opts : !!(opts && opts.capture);
            if (!ls.has(type)) ls.set(type, []);
            ls.get(type).push({ fn, capture });
        },
        removeEventListener(type, fn, opts) {
            const capture = typeof opts === 'boolean' ? opts : !!(opts && opts.capture);
            ls.set(type, (ls.get(type) || []).filter(x => !(x.fn === fn && x.capture === capture)));
        },
        _listeners(type, capture = null) {
            return (ls.get(type) || []).filter(x => capture === null || x.capture === capture).map(x => x.fn);
        },
        _listenerCount() {
            let n = 0;
            for (const arr of ls.values()) n += arr.length;
            return n;
        },
        dispatchSync(type, extra = {}) {
            let stopped = false;
            const bubbles = extra.bubbles !== false;
            const pending = [];
            const ev = Object.assign({
                type, target: el, defaultPrevented: false,
                get propagationStopped() { return stopped; },
                preventDefault() { ev.defaultPrevented = true; },
                stopPropagation() { stopped = true; },
            }, extra);
            const path = [];
            let c = el;
            while (c) { path.push(c); c = c.parentNode; }
            for (let i = path.length - 1; i >= 0 && !stopped; i--) {
                const cur = path[i];
                if (typeof cur._listeners === 'function') {
                    for (const fn of cur._listeners(type, true)) {
                        const r = fn.call(cur, ev);
                        if (r && typeof r.then === 'function') pending.push(r);
                    }
                }
            }
            const limit = bubbles ? path.length : 1;
            for (let i = 0; i < limit && !stopped; i++) {
                const cur = path[i];
                const prop = cur['on' + type];
                if (typeof prop === 'function') {
                    const r = prop.call(cur, ev);
                    if (r && typeof r.then === 'function') pending.push(r);
                }
                if (typeof cur._listeners === 'function') {
                    for (const fn of cur._listeners(type, false)) {
                        const r = fn.call(cur, ev);
                        if (r && typeof r.then === 'function') pending.push(r);
                    }
                }
            }
            ev._pending = Promise.all(pending);
            return ev;
        },
        dispatchEvent(evObj) {
            const type = evObj && evObj.type ? evObj.type : '';
            const res = el.dispatchSync(type, { bubbles: !!(evObj && evObj.bubbles) });
            return !res.defaultPrevented;
        },
        async dispatch(type, extra = {}) {
            let stopped = false;
            const bubbles = extra.bubbles !== false;
            const ev = Object.assign({
                type, target: el, defaultPrevented: false,
                preventDefault() { ev.defaultPrevented = true; },
                stopPropagation() { stopped = true; },
            }, extra);
            const path = [];
            let c = el;
            while (c) { path.push(c); c = c.parentNode; }
            // Capture phase (root -> target)
            for (let i = path.length - 1; i >= 0 && !stopped; i--) {
                const cur = path[i];
                if (typeof cur._listeners === 'function') {
                    for (const fn of cur._listeners(type, true)) await fn.call(cur, ev);
                }
            }
            // Bubble phase (target -> root)
            const limit = bubbles ? path.length : 1;
            for (let i = 0; i < limit && !stopped; i++) {
                const cur = path[i];
                const prop = cur['on' + type];
                if (typeof prop === 'function') await prop.call(cur, ev);
                if (typeof cur._listeners === 'function') {
                    for (const fn of cur._listeners(type, false)) await fn.call(cur, ev);
                }
            }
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
            if (['TEXTAREA', 'OPTION', 'H4', 'SUMMARY', 'SMALL', 'SPAN', 'BUTTON', 'B', 'CODE', 'LI', 'LABEL'].includes(top.tagName)) {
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
    s = s.replace(/\[([^\]=$^~|*]+)(?:(\$|)?=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_, k, op, v1, v2, v3) => {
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

function assertCleanHtml(html, label) {
    const node = makeNode('div');
    node.innerHTML = html;
    for (const el of node.querySelectorAll('*')) {
        for (const attr of el._attrNames()) {
            assert.ok(!/^on[a-z]+$/i.test(attr), `${label}: inline handler attr "${attr}" on <${el.tagName.toLowerCase()}>`);
        }
    }
    assert.equal(node.querySelectorAll('label button').length, 0, `${label}: <button> inside <label>`);
    assert.equal(node.querySelectorAll('label [data-tip-wrap]').length, 0, `${label}: tip() inside <label>`);
    assert.equal(node.querySelectorAll('label [data-sreset]').length, 0, `${label}: resetBtn() inside <label>`);
    assert.equal(node.querySelectorAll('[data-reset]').length, 0, `${label}: forbidden data-reset attribute`);
    const ids = new Map();
    for (const el of node.querySelectorAll('[id]')) {
        if (!el.id) continue;
        ids.set(el.id, (ids.get(el.id) || 0) + 1);
        assert.equal(ids.get(el.id), 1, `${label}: duplicate id ${el.id}`);
    }
    for (const lbl of node.querySelectorAll('label[for]')) {
        const target = lbl.getAttribute('for');
        assert.equal(ids.get(target), 1, `${label}: label[for="${target}"] missing unique target`);
    }
    return node;
}

function resetSt() {
    if (IDX.state.askStartTimer) { clearTimeout(IDX.state.askStartTimer); IDX.state.askStartTimer = null; }
    if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
    docObj.createElement = tag => makeNode(tag);
    docObj.getElementById = origGetById;
    docObj.querySelector = origQuerySel;
    docObj.body.appendChild = origBodyAppend;
    docObj.activeElement = null;
    elements.clear();
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [];
    stCtx.characters = [];
    stCtx.characterId = 0;
    stCtx.groupId = '';
    stCtx.name1 = 'Alice';
    stCtx.name2 = 'Story';
    stCtx._chatId = 'chat-p4c2';
    stCtx.callGenericPopup = async () => true;
    setFetch(async () => ({ ok: false, status: 404, text: async () => '', json: async () => ({}), blob: async () => new Blob() }));
    prompts.clear();
    toasts.length = 0;
    IDX.state.chatEpoch++;
    IDX.state.settingsScope = 'global';
    IDX.state.undo = [];
    IDX.state.memory.file = 'phonesim__chat-p4c2__memory.json';
    IDX.state.memory.loadError = null;
    IDX.state.memory.recoveredFromBackup = false;
    IDX.state.memory.recoveryInfo = null;
    IDX.state.memory.save = () => {};
    IDX.state.memory.mem = null;
    IDX.state.store.chatId = 'c4c2';
    const lib = IDX.state.media;
    lib.chatId = 'c4c2';
    lib.chatKey = 'chat-p4c2';
    lib.items = [];
    lib.raw = [];
    lib.byKey = new Map();
    lib.byId = new Map();
    lib.byAssetId = new Map();
    lib.byAlias = new Map();
    lib.store = { v: 2, items: {}, tidied: {}, files: {}, redirects: {}, aliases: {}, dismissed: {}, registry: {} };
    lib.storeLoaded = true;
    lib.loadedFor = 'c4c2';
    lib.loadError = null;
    lib.suggestions = [];
    lib.scannedAt = Date.now();
    lib.loading = null;
    const s = IDX.S();
    s.photos.autoScan = false;
    s.weather.askStart = false;
    return s;
}

function makeChat() {
    const m = MEM.emptyMemory('chat-p4c2');
    m.clock = { day: 5, date: '2026-04-10', time: '20:00' };
    m.turn = 12;
    m.currentPov = 'alice';
    m.cast.alice = {
        id: 'alice', uid: 'ch_alice00001', name: 'Alice', handle: 'ali', hasPhone: true, kind: 'character',
        secret: { names: ['Aurelia Vance', 'Aurelia'], knownBy: ['bob'], revealed: false },
    };
    m.cast.bob = { id: 'bob', uid: 'ch_bob0000002', name: 'Bob', handle: 'bobby', hasPhone: true, kind: 'character' };
    m.cast.ghost = {
        id: 'ghost', uid: 'ch_ghost00003', name: 'Nightcaller', handle: 'unk9', hasPhone: true, kind: 'mystery',
        mystery: {
            hideFromMe: true, revealed: false, linkedTo: 'bob',
            truth: 'obsidian harbor syndicate boss',
            motive: 'revenge for sunken ferry',
        },
    };
    m.events = [
        { id: 'ev_gala', name: 'Harbor Gala', enabled: true },
        { id: 'ev_sec', name: 'Aurelia Arrival', enabled: true },
    ];
    m.quests = [
        {
            id: 'arc_gala', name: 'The Gala Case', status: 'active', stage: 0,
            stages: [{ id: 'st0', name: 'Invitation' }, { id: 'st1', name: 'Torn Ticket' }],
        },
    ];
    IDX.state.memory.mem = m;
    IDX.rebuildEngine();
    return m;
}

function seedMedia(items, storeAliases = {}) {
    const lib = IDX.state.media;
    lib.items = items;
    lib.byKey = new Map(items.map(it => [it.key, it]));
    lib.byId = new Map();
    for (const it of items) {
        if (!it.id) continue;
        lib.byId.set(it.id, it);
        lib.byId.set(it.id.toLowerCase(), it);
    }
    lib.byAssetId = new Map();
    for (const it of items) {
        if (!it.assetId) continue;
        lib.byAssetId.set(it.assetId, it);
        lib.byAssetId.set(it.assetId.toLowerCase(), it);
    }
    lib.byAlias = new Map();
    lib.store.aliases = Object.assign({}, storeAliases);
    for (const it of items) {
        for (const a of it.aliases || []) {
            lib.byAlias.set(String(a), it);
            lib.byAlias.set(String(a).toLowerCase(), it);
        }
    }
    for (const [k, v] of Object.entries(storeAliases)) {
        if (typeof v !== 'string') continue;
        const hit = lib.byAssetId.get(v) || lib.byKey.get(v) || lib.byId.get(v) || lib.byId.get(v.toLowerCase());
        if (hit) { lib.byAlias.set(k, hit); lib.byAlias.set(k.toLowerCase(), hit); }
    }
    lib.scannedAt = Date.now();
}

function makeApi(overrides = {}) {
    return Object.assign({}, IDX.api, {
        photoUses: () => new Map(),
        neededPhotos: () => [],
        pictureAccess: () => ({ ok: true, roll: ['Alice'], ai: true }),
        pendingCast: () => [],
    }, overrides);
}

function makeTrackedDoc() {
    const d = makeNode('document', {}, null);
    d.activeElement = null;
    d.createElement = tag => makeNode(tag, {}, d);
    return d;
}

test('P4C.2: manifest >= 4.45.0, ui.js exports, style.css & zero inline on*= in Phase 4C-2 UI files', () => {
    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    const [maj, min, pat] = String(manifest.version || '').split('.').map(Number);
    assert.ok([maj, min, pat].every(Number.isInteger), `invalid semver: ${manifest.version}`);
    assert.ok(maj > 4 || (maj === 4 && (min > 45 || (min === 45 && pat >= 0))), `expected >= 4.45.0, got ${manifest.version}`);
    assert.equal(typeof UI.formatLockedLine, 'function');
    assert.equal(typeof UI.mergeLockedLines, 'function');

    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
    assert.ok(!/\.phx-pov\b/.test(css), 'no .phx-pov in style.css');
    assert.ok(!/rgba\(\s*255\s*,\s*255\s*,\s*255/.test(css), 'no rgba(255,255,255) in style.css');
    assert.ok(!/(^|[^a-zA-Z0-9_-])\.is-img-err\{/m.test(css.replace('.phx-manager img.is-img-err{', '')), '.is-img-err must be scoped to .phx-manager img');
    assert.match(css, /\.phx-manager img\.is-img-err\{opacity:\.2\}/);
    assert.match(css, /\.phx-vt-all\{flex:0 0 auto;/);
    assert.match(css, /@media \(max-width:1024px\)\{\.phx-piclayout \.phx-vtree-layout\{grid-template-columns:minmax\(0,1fr\)\}/);
    assert.match(css, /@media \(max-width:760px\)\{\.phx-vtree-layout\{grid-template-columns:minmax\(0,1fr\)\}/);
    for (const mi of ['meta', 'toggletree', 'storage']) {
        assert.ok(css.includes(`button[data-mi="${mi}"].is-on`), `missing .is-on style for data-mi="${mi}"`);
    }

    const uiFiles = [
        'ui-images.js', 'ui-images-meta.js', 'ui-images-storage.js',
        'ui.js', 'ui-studio.js', 'ui-settings.js', 'ui-inbox.js', 'ui-arcs.js', 'ui-assist.js',
    ];
    for (const file of uiFiles) {
        const src = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
        assert.ok(!/\bonerror\s*=/i.test(src), `${file}: must not contain onerror=`);
        assert.ok(!/\bon[a-z]+\s*=\s*["']/i.test(src), `${file}: no inline on*="..." attribute`);
        assert.ok(!/<[a-zA-Z][^>]*\son[a-z]+\s*=/i.test(src), `${file}: no inline on*= inside HTML tag`);
        assert.ok(!/data-tab="rules"/.test(src), `${file}: no dead data-tab="rules"`);
        assert.ok(!/onClosingCheck/.test(src), `${file}: no onClosingCheck`);
    }
});

test('P4C.2: virtual folder tree, spoiler-safe labels, status filters, focusPhoto reset, and capture-phase img error', async () => {
    resetSt();
    const m = makeChat();
    const h1 = 'a'.repeat(64);
    const h2 = 'b'.repeat(64);
    const h3 = 'c'.repeat(64);
    const h4 = 'd'.repeat(64);
    const items = [
        { key: '/user/images/PhoneSim_chat_c4c2/char__photo__cafe__aaaaaaaa.png', url: '/user/images/PhoneSim_chat_c4c2/char__photo__cafe__aaaaaaaa.png', folder: 'PhoneSim_chat_c4c2', file: 'char__photo__cafe__aaaaaaaa.png', id: 'cafe-1', assetId: 'img_aaaaaaaa', sha256: h1, owner: 'alice', ownerUid: 'ch_alice00001', kind: 'photo', bucket: 'char', circuit: 'chat', src: 'phonesim', desc: 'Cafe morning', revealState: 'released', named: true, virtualPath: 'characters/alice/roll', virtualPathCustom: false },
        { key: '/user/images/PhoneSim_chat_c4c2/evt__photo__ticket__bbbbbbbb.png', url: '/user/images/PhoneSim_chat_c4c2/evt__photo__ticket__bbbbbbbb.png', folder: 'PhoneSim_chat_c4c2', file: 'evt__photo__ticket__bbbbbbbb.png', id: 'ticket-1', assetId: 'img_bbbbbbbb', sha256: h2, owner: 'alice', ownerUid: 'ch_alice00001', kind: 'photo', bucket: 'evt', circuit: 'chat', src: 'phonesim', desc: 'Torn ticket', eventId: 'ev_gala', eventIds: ['ev_gala'], revealState: 'held', triggers: [{ id: 't1', type: 'storyDay', op: 'gte', n: 5 }], triggerAction: 'unlock', named: true, virtualPath: 'events/ev_gala', virtualPathCustom: false },
        { key: '/user/images/PhoneSim_library/shared__scene__vault__cccccccc.png', url: '/user/images/PhoneSim_library/shared__scene__vault__cccccccc.png', folder: 'PhoneSim_library', file: 'shared__scene__vault__cccccccc.png', id: 'vault-1', assetId: 'img_cccccccc', sha256: h3, owner: 'shared', kind: 'scene', bucket: 'world', circuit: 'library', src: 'phonesim', desc: 'Locked vault', revealState: 'locked', named: true, virtualPath: 'world/scenes', virtualPathCustom: false },
        { key: '/user/images/PhoneSim_chat_c4c2/char__photo__cafe2__aaaaaaaa.png', url: '/user/images/PhoneSim_chat_c4c2/char__photo__cafe2__aaaaaaaa.png', folder: 'PhoneSim_chat_c4c2', file: 'char__photo__cafe2__aaaaaaaa.png', id: 'cafe-dup', assetId: 'img_aaaaaaa2', sha256: h1, owner: 'bob', ownerUid: 'ch_bob0000002', kind: 'photo', bucket: 'char', circuit: 'chat', src: 'phonesim', desc: 'Cafe duplicate', dupOf: '/user/images/PhoneSim_chat_c4c2/char__photo__cafe__aaaaaaaa.png', revealState: 'released', named: true, virtualPath: 'characters/bob/roll', virtualPathCustom: false },
        { key: '/user/images/PhoneSim_chat_c4c2/char__photo__note__dddddddd.png', url: '/user/images/PhoneSim_chat_c4c2/char__photo__note__dddddddd.png', folder: 'PhoneSim_chat_c4c2', file: 'char__photo__note__dddddddd.png', id: 'note-ghost', assetId: 'img_dddddddd', sha256: h4, owner: 'ghost', ownerUid: 'ch_ghost00003', kind: 'photo', bucket: 'char', circuit: 'chat', src: 'phonesim', desc: 'Nightcaller note from Bob', revealState: 'released', named: true, virtualPath: 'characters/ghost/bob', virtualPathCustom: true },
    ];
    seedMedia(items);
    const uses = new Map([['cafe-1', [{ title: 'DM', members: ['alice', 'bob'] }]], ['ticket-1', []]]);
    const api = makeApi({ photoUses: () => uses });
    const ui = { picView: 'folders' };
    const host = makeNode('div');
    UIIMG.renderImagesTab(host, api, ui);
    assertCleanHtml(host.innerHTML, 'folders-initial');

    // Tree renders Chat and Library roots and all 7 categories
    assert.ok(host.querySelector('[data-vfolder="chat"]'));
    assert.ok(host.querySelector('[data-vfolder="library"]'));
    for (const cat of ['characters', 'events', 'apps', 'world', 'ui', 'shared', 'inbox']) {
        assert.ok(host.querySelector(`[data-vfolder="chat/${cat}"]`), `missing chat/${cat}`);
    }
    // Expand chat/characters and confirm hidden mystery is redacted & tokenized (no raw 'ghost'/'Nightcaller')
    await host.querySelector('[data-vftoggle="chat/characters"]').dispatch('click');
    const treeHtml = host.querySelector('.phx-vtree').innerHTML;
    assert.ok(treeHtml.includes('Alice'));
    assert.ok(treeHtml.includes('Hidden mystery'));
    assert.ok(!treeHtml.includes('Nightcaller'));
    assert.ok(!treeHtml.includes('characters/ghost'));
    assert.ok(host.querySelector('[data-vfolder="chat/characters/alice"]'));

    // H4: expand hidden characters/ghost and click its child (characters/ghost/bob) -> neither tree nor breadcrumb leaks bob/ghost
    const ghostBtn = host.querySelectorAll('.phx-vt-btn').find(b => b.textContent.includes('Hidden mystery'));
    assert.ok(ghostBtn && ghostBtn.dataset.vfolder.startsWith('__vf_'));
    await host.querySelector(`[data-vftoggle="${ghostBtn.dataset.vfolder}"]`).dispatch('click');
    const expandedTreeHtml = host.querySelector('.phx-vtree').innerHTML;
    assert.ok(!/\bbob\b/i.test(expandedTreeHtml), 'child folder bob under ghost must be redacted in tree');
    assert.ok(!/ghost/i.test(expandedTreeHtml));
    const childBtn = host.querySelectorAll('.phx-vt-btn').find(b => b.dataset.vfolder.startsWith('__vf_') && b.dataset.vfolder !== ghostBtn.dataset.vfolder);
    assert.ok(childBtn, 'tokenized child folder button rendered');
    await childBtn.dispatch('click');
    assert.equal(ui.pf.folder, 'chat/characters/ghost/bob');
    const crumb = host.querySelector('[data-active-folder]').textContent;
    assert.ok(!/\bbob\b/i.test(crumb), `breadcrumb leaked linkedTo: ${crumb}`);
    assert.ok(!/ghost|nightcaller/i.test(crumb), `breadcrumb leaked hidden id/name: ${crumb}`);
    assert.equal(UIIMGST.safeFolderLabel(m, 'chat/events/obsidian-harbor/syndicate-boss'), UIIMGMETA.REDACTED);

    // N1: collapsing an active folder's ancestor honors vfOpen=false
    await host.querySelector('[data-vftoggle="chat"]').dispatch('click');
    assert.equal(ui.vfOpen.get('chat'), false);
    assert.equal(host.querySelector('[data-vfolder="chat/events"]'), null, 'ancestor chat must collapse even while descendant is active');
    await host.querySelector('[data-vftoggle="chat"]').dispatch('click');
    assert.ok(host.querySelector('[data-vfolder="chat/events"]'));

    // Select folder -> filters grid & highlights active folder; All folders resets
    await host.querySelector('[data-vfolder="chat/events"]').dispatch('click');
    assert.equal(ui.pf.folder, 'chat/events');
    assert.ok(host.querySelector('[data-vfolder="chat/events"]').classList.contains('is-on'));
    assert.equal(host.querySelectorAll('.phx-mcard').length, 1);
    assert.equal(host.querySelector('.phx-mcard').dataset.key, items[1].key);
    await host.querySelector('.phx-vt-all').dispatch('click');
    assert.equal(ui.pf.folder, '');
    assert.equal(host.querySelectorAll('.phx-mcard').length, 4);

    // Status filter pills: locked, armed, released, unused (empty array in uses Map still counts as unused!), duplicates
    const keysOf = () => host.querySelectorAll('.phx-mcard').map(c => c.dataset.key);
    await host.querySelector('[data-pstatus="locked"]').dispatch('click');
    assert.deepEqual(keysOf(), [items[2].key]);
    await host.querySelector('[data-pstatus="armed"]').dispatch('click');
    assert.deepEqual(keysOf(), [items[1].key]);
    await host.querySelector('[data-pstatus="released"]').dispatch('click');
    assert.deepEqual(keysOf().sort(), [items[0].key, items[4].key].sort());
    await host.querySelector('[data-pstatus="unused"]').dispatch('click');
    assert.ok(!keysOf().includes(items[0].key));
    assert.ok(keysOf().includes(items[1].key), 'empty uses[] entry must still count as unused');
    await host.querySelector('[data-pstatus="duplicates"]').dispatch('click');
    assert.deepEqual(keysOf().sort(), [items[0].key, items[3].key].sort());

    // Toggle tree off and back on
    await host.querySelector('[data-mi="toggletree"]').dispatch('click');
    assert.equal(host.querySelector('.phx-vtree'), null);
    await host.querySelector('[data-mi="toggletree"]').dispatch('click');
    assert.ok(host.querySelector('.phx-vtree'));

    // Capture-phase error listener dims broken images without inline onerror
    const img = host.querySelector('.phx-mcard img');
    assert.equal(img.hasAttribute('onerror'), false);
    await img.dispatch('error', { bubbles: false });
    assert.equal(img.style.opacity, '0.2');
    assert.ok(img.classList.contains('is-img-err'));

    // Drop-in filename guide present with example and canonical schema
    assert.ok(host.innerHTML.includes('char-alice+bob__evt-gala__when-day5__photo__torn-ticket.png'));
    assert.ok(host.innerHTML.includes('&lt;bucket&gt;__&lt;kind&gt;__&lt;slug&gt;__&lt;hash8&gt;.&lt;ext&gt;'));

    // focusPhoto resets folder, status, scope, kind, ev, show and selects by assetId
    ui.pf = { q: 'nope', kind: 'scene', ev: 'ev_gala', show: 'hidden', status: 'locked', folder: 'library/world', scope: 'library' };
    ui.focusPhoto = 'img_aaaaaaaa';
    UIIMG.renderImagesTab(host, api, ui);
    assert.equal(ui.pf.folder, '');
    assert.equal(ui.pf.status, 'all');
    assert.equal(ui.pf.scope, 'all');
    assert.equal(ui.pf.kind, '');
    assert.equal(ui.pf.ev, '');
    assert.equal(ui.pf.show, 'all');
    assert.equal(ui.focusPhoto, null);
    assert.deepEqual(keysOf(), [items[0].key]);
    assert.equal(ui.metaKey, items[0].key);
});

test('P4C.2: nested ZIP export and photo-trigger quick toolbar (dry run + manual run)', async () => {
    resetSt();
    const m = makeChat();
    const it = {
        key: '/user/images/PhoneSim_chat_c4c2/evt__photo__ticket__11111111.png',
        url: '/user/images/PhoneSim_chat_c4c2/evt__photo__ticket__11111111.png',
        folder: 'PhoneSim_chat_c4c2', file: 'evt__photo__ticket__11111111.png',
        id: 'ticket', assetId: 'img_11111111', owner: 'alice', kind: 'photo', circuit: 'chat', src: 'phonesim',
        desc: 'Torn ticket', triggers: [{ id: 't1', type: 'storyDay', op: 'gte', n: 3 }], triggerAction: 'unlock', named: true,
    };
    seedMedia([it]);

    const zipCalls = [];
    const created = [];
    const revoked = [];
    const clickedLinks = [];
    globalThis.URL.createObjectURL = blob => { const u = 'blob:mock-' + (created.length + 1); created.push({ u, blob }); return u; };
    globalThis.URL.revokeObjectURL = u => { revoked.push(u); };
    docObj.createElement = tag => {
        const n = makeNode(tag);
        if (String(tag).toLowerCase() === 'a') n.click = () => clickedLinks.push({ href: n.href, download: n.download });
        return n;
    };

    const origSetTimeout = globalThis.setTimeout;
    const timers = [];
    globalThis.setTimeout = (fn, ms) => {
        if (ms === 2000) { timers.push(fn); return { unref() {} }; }
        return origSetTimeout(fn, ms);
    };

    try {
        const trigCalls = [];
        let rebuilds = 0;
        let badges = 0;
        let zipResp = {
            ok: true,
            blob: new Blob(['PK'], { type: 'application/zip' }),
            bytes: 2048,
            count: 3,
            skipped: [{ key: '/user/images/PhoneSim_chat_c4c2/Aurelia_bad.svg', reason: 'unsupported-format' }],
            filename: 'phonesim-media-c4c2-all.zip',
        };
        const api = makeApi({
            exportMediaZip: async opts => {
                zipCalls.push(opts);
                return zipResp;
            },
            evaluatePhotoTriggers: async opts => {
                trigCalls.push(opts);
                return IDX.api.evaluatePhotoTriggers(opts);
            },
            rebuildEngine: () => { rebuilds++; },
            updateBadge: () => { badges++; },
        });
        const host = makeNode('div');
        const ui = { picView: 'folders' };
        UIIMG.renderImagesTab(host, api, ui);

        const scopeSel = host.querySelector('[data-zip="scope"]');
        scopeSel.value = 'all';
        await scopeSel.dispatch('change');
        const mfChk = host.querySelector('[data-zip="manifest"]');
        assert.equal(mfChk.checked, true);
        mfChk.checked = false;
        await mfChk.dispatch('change');

        await host.querySelector('[data-mi="exportzip"]').dispatch('click');
        assert.deepEqual(zipCalls, [{ scope: 'all', includeManifest: false }]);
        assert.equal(created.length, 1);
        assert.equal(clickedLinks.length, 1);
        assert.equal(clickedLinks[0].download, 'phonesim-media-c4c2-all.zip');
        timers.forEach(fn => fn());
        assert.deepEqual(revoked, ['blob:mock-1']);
        assert.ok(toasts.some(t => t.level === 'success' && t.msg.includes('3 pictures') && t.msg.includes('2.0 KB') && t.msg.includes('1 skipped') && t.opts && t.opts.escapeHtml === true));
        // Skipped secret-name path is redacted in the UI
        assert.ok(host.querySelector('[data-dkey="pic-zip-skip"]'));
        assert.ok(!host.innerHTML.includes('Aurelia_bad.svg'));

        // L1 + L2: clean ZIP export clears stale pic-zip-skip and sanitizes leading dots / missing .zip
        zipResp = { ok: true, blob: new Blob(['PK']), bytes: 512, count: 1, skipped: [], filename: '.../bad-name' };
        await host.querySelector('[data-mi="exportzip"]').dispatch('click');
        assert.equal(host.querySelector('[data-dkey="pic-zip-skip"]'), null, 'clean ZIP must clear stale pic-zip-skip');
        assert.equal(clickedLinks.at(-1).download, 'bad-name.zip');
        zipResp = { ok: true, blob: new Blob(['PK']), bytes: 512, count: 1, skipped: [], filename: '.zip' };
        await host.querySelector('[data-mi="exportzip"]').dispatch('click');
        assert.equal(clickedLinks.at(-1).download, 'phonesim-media-all.zip');

        // L1: revokeObjectURL still scheduled if a.click() throws
        const prevCreate = docObj.createElement;
        docObj.createElement = tag => {
            const n = makeNode(tag);
            if (String(tag).toLowerCase() === 'a') n.click = () => { throw new Error('click boom Aurelia'); };
            return n;
        };
        const timersBefore = timers.length;
        await host.querySelector('[data-mi="exportzip"]').dispatch('click');
        docObj.createElement = prevCreate;
        assert.equal(timers.length, timersBefore + 1, 'revokeObjectURL scheduled in finally on click throw');
        assert.ok(toasts.some(t => t.level === 'error' && !t.msg.includes('Aurelia') && t.msg.includes(UIIMGMETA.REDACTED)));

        // T2: real evaluatePhotoTriggers dry run does not mutate m.photoState or call rebuildEngine
        const rbBefore = rebuilds;
        await host.querySelector('[data-mi="trig-dry"]').dispatch('click');
        assert.deepEqual(trigCalls[0], { dryRun: true });
        assert.equal(rebuilds, rbBefore);
        assert.ok(host.querySelector('[data-trig-result]').innerHTML.includes('1 photo trigger would fire'));
        assert.equal(AM.getPhotoState(m, it), null, 'real dry-run evaluator must not write photoState');

        // Manual run executes via real evaluator and refreshes engine + badges
        await host.querySelector('[data-mi="trig-run"]').dispatch('click');
        assert.deepEqual(trigCalls[1], { manual: true });
        assert.ok(rebuilds > rbBefore);
        assert.ok(badges > 0);
        assert.ok(host.querySelector('[data-trig-result]').innerHTML.includes('1 fired'));
        assert.equal(AM.getPhotoState(m, it).triggerFired, true, 'real evaluator persisted triggerFired');
    } finally {
        globalThis.setTimeout = origSetTimeout;
    }
});

test('P4C.2: photo metadata, trigger conditions, onViewed editor, spoiler redaction guard, and numeric guard', async () => {
    resetSt();
    const m = makeChat();
    const sha = '0123456789abcdef'.repeat(4);
    const it = {
        key: '/user/images/PhoneSim_library/evt__photo__clue__01234567.png',
        url: '/user/images/PhoneSim_library/evt__photo__clue__01234567.png',
        folder: 'PhoneSim_library', file: 'evt__photo__clue__01234567.png',
        id: 'clue-1', assetId: 'img_01234567', sha256: sha, bytes: 4096,
        owner: 'alice', ownerUid: 'ch_alice00001',
        subjects: ['ch_ghost00003'], // hidden mystery must be omitted from picker & preserved on toggle!
        kind: 'photo', bucket: 'evt', circuit: 'library', scope: 'library', src: 'phonesim',
        desc: 'Gala clue',
        narrativeNote: 'Proves obsidian harbor syndicate boss was there',
        share: 'private',
        eventIds: ['ev_gala'], eventId: 'ev_gala',
        arcId: 'arc_gala', stage: 1,
        tags: ['evidence', 'gala'],
        aliases: ['old-clue-id', 'Aurelia-legacy-key'],
        virtualPath: 'events/ev_gala', virtualPathCustom: false,
        defaultRevealState: 'locked',
        triggers: [{ id: 't1', type: 'storyDay', op: 'gte', n: 5 }],
        triggerMatch: 'all', triggerAction: 'fire-event', triggerEventId: 'ev_gala', triggerOnce: true,
        onViewed: { enabled: true, flag: 'saw_clue', knows: 'The ticket is torn', knowsAbout: 'alice', eventId: '', beat: 'Spotted the tear', once: true, onceGlobal: false },
        named: true,
    };
    const psKey = AM.photoStateKey(it);
    assert.equal(psKey, 'lib:img_01234567');
    m.photoState = {
        [psKey]: {
            revealState: 'held',
            triggerFired: true,
            triggerLastTurn: 10,
            triggerDelayedUntil: 15,
            triggerCount: 2,
            viewedBy: {
                ch_alice00001: { at: 1700000000000, day: 4, turn: 9 },
                ch_ghost00003: { at: 1700000001000, day: 5, turn: 10 },
                ch_bob0000002: { at: 1700000002000, day: 5, turn: 11 },
            },
        },
    };
    seedMedia([it]);
    setFetch(async url => (String(url).includes('/api/files/upload')
        ? { ok: true, status: 200, text: async () => '', json: async () => ({ path: 'ok' }) }
        : { ok: false, status: 404, text: async () => '', json: async () => ({}) }));

    const patches = [];
    const viewCalls = [];
    let badgeRefreshes = 0;
    const api = makeApi({
        saveAssetMeta: async (key, patch) => {
            patches.push({ key, patch: JSON.parse(JSON.stringify(patch)) });
            return IDX.api.saveAssetMeta(key, patch);
        },
        recordPhotoViewed: async (key, viewerId, opts) => {
            viewCalls.push({ key, viewerId, opts });
            return { ok: true, dryRun: true, viewer: viewerId, alreadyViewed: true, hookFired: false, hookWouldFire: true, effects: { flag: 'saw_clue', knows: true, knowsAbout: '', beat: 'Spotted the tear', eventId: '', eventStatus: '' } };
        },
        updateBadge: () => { badgeRefreshes++; },
    });

    const host = makeNode('div');
    const ui = { picView: 'folders', metaKey: it.key, simple: false, refreshBadges: () => { badgeRefreshes++; } };
    UIIMG.renderImagesTab(host, api, ui);
    assertCleanHtml(host.innerHTML, 'meta-editor');

    const pm = host.querySelector('[data-pm-key]');
    assert.ok(pm);
    // Read-only assetId, library per-chat note, defaultRevealState, sha256 prefix & bytes
    assert.ok(pm.querySelector('[data-pm-assetid]').textContent.includes('img_01234567'));
    assert.ok(pm.innerHTML.includes('per-chat'));
    assert.ok(pm.querySelector('[data-pm="defaultRevealState"]'));
    assert.ok(pm.innerHTML.includes('0123456789ab'));
    assert.ok(pm.innerHTML.includes('4.0 KB'));
    assert.ok(pm.innerHTML.includes('old-clue-id'));
    assert.ok(!pm.innerHTML.includes('Aurelia'), 'secret name in alias and event must be redacted');
    assert.ok(!pm.innerHTML.includes('obsidian harbor syndicate boss'), 'narrativeNote spoiler must be redacted');
    assert.ok(!pm.innerHTML.includes('Nightcaller'), 'hidden mystery must not appear in pickers or viewedBy');
    assert.ok(pm.innerHTML.includes('Hidden mystery'), 'viewedBy shows safe label for hidden mystery');
    // M1: viewedBy uses one uniform label for both ghost and linkedTo bob (not REDACTED vs Hidden mystery)
    assert.ok(pm.innerHTML.includes('Hidden mystery · Day 5, turn 10'));
    assert.ok(pm.innerHTML.includes('Hidden mystery · Day 5, turn 11'));
    assert.ok(!pm.innerHTML.includes(`${UIIMGMETA.REDACTED} · Day 5, turn 11`));
    // N2 / contract: arc stage displays 1-based while keeping 0-based option value
    const stageOpts = pm.querySelector('[data-pm="stage"]').querySelectorAll('option').map(o => [o.value, o.textContent]);
    assert.deepEqual(stageOpts, [['', '(any stage)'], ['0', 'Stage 1: Invitation'], ['1', 'Stage 2: Torn Ticket']]);
    // Contract: triggerDelayedUntil badge shown
    assert.ok(pm.querySelector('[data-pm-delayed]').textContent.includes('turn 15'));
    assert.equal(pm.querySelector('[data-pm-arr="subjects"][data-cid="ghost"]'), null);
    assert.equal(pm.querySelector('[data-pm-arr="holders"][data-cid="ghost"]'), null);
    assert.equal(pm.querySelector('[data-pm-arr="never"][data-cid="ghost"]'), null);
    // ID-scoped data-dkey on advGroups
    const dkeys = pm.querySelectorAll('details.phx-adv').map(d => d.dataset.dkey);
    assert.equal(dkeys.length, 3);
    assert.ok(dkeys.every(k => /^pm-(trig|ov|adv)-k[a-z0-9]+$/.test(k)));

    // Redacted narrativeNote guard: firing change with placeholder must NOT overwrite!
    const noteEl = pm.querySelector('[data-pm="narrativeNote"]');
    assert.equal(noteEl.dataset.pmRedacted, '1');
    assert.equal(noteEl.value, UIIMGMETA.REDACTED);
    await noteEl.dispatch('change');
    assert.equal(patches.length, 0, 'redacted placeholder must not trigger saveAssetMeta');
    // Replacing with deliberate new text saves and clears guard
    noteEl.value = 'Look closely at the timestamp.';
    await noteEl.dispatch('change');
    assert.equal(patches.length, 1);
    assert.deepEqual(patches[0].patch, { narrativeNote: 'Look closely at the timestamp.' });
    assert.equal(noteEl.dataset.pmRedacted, undefined);

    // Toggling subject preserves hidden mystery UID!
    const aliceSubj = host.querySelector('[data-pm-arr="subjects"][data-cid="alice"]');
    aliceSubj.checked = true;
    await aliceSubj.dispatch('change');
    assert.deepEqual(patches.at(-1).patch.subjects, ['ch_ghost00003', 'ch_alice00001']);

    // Owner change sends UID-backed patch
    const owSel = host.querySelector('[data-pm="owner"]');
    owSel.value = 'ch_bob0000002';
    await owSel.dispatch('change');
    assert.deepEqual(patches.at(-1).patch, { owner: 'bob', ownerUid: 'ch_bob0000002' });

    // Re-arm button clears triggerFired, triggerLastTurn, and triggerDelayedUntil via real saveAssetMeta
    assert.ok(host.querySelector('[data-pma="rearm"]'));
    await host.querySelector('[data-pma="rearm"]').dispatch('click');
    assert.deepEqual(patches.at(-1).patch, { triggerFired: false });
    assert.equal(host.querySelector('[data-pma="rearm"]'), null);
    assert.equal(host.querySelector('[data-pm-delayed]'), null);
    assert.equal(AM.getPhotoState(m, it).triggerLastTurn, undefined);
    assert.equal(AM.getPhotoState(m, it).triggerDelayedUntil, undefined);

    // Numeric guard on trigger storyDay n (blank and badInput rejected & reverted)
    const nBefore = patches.length;
    const dayInp = host.querySelector('[data-ptg-i="0"][data-ptg-f="n"]');
    dayInp.value = '';
    await dayInp.dispatch('change');
    assert.equal(patches.length, nBefore);
    assert.equal(dayInp.value, '5');
    dayInp.value = 'abc';
    dayInp.validity = { badInput: true };
    await dayInp.dispatch('change');
    assert.equal(patches.length, nBefore);
    assert.equal(dayInp.value, '5');
    dayInp.validity = { badInput: false };
    dayInp.value = '7';
    await dayInp.dispatch('change');
    assert.equal(patches.at(-1).patch.triggers[0].n, 7);

    // Add & remove trigger; verify all 20 TRIGGER_TYPES exist in dropdown (T5)
    const addSel = host.querySelector('[data-ptg-add]');
    const addVals = new Set(addSel.querySelectorAll('option').map(o => o.value));
    assert.equal(EV.TRIGGER_TYPES.length, 20);
    for (const [req] of EV.TRIGGER_TYPES) {
        assert.ok(addVals.has(req), `missing trigger type ${req}`);
    }
    addSel.value = 'flag';
    await addSel.dispatch('change');
    assert.equal(patches.at(-1).patch.triggers.length, 2);
    await host.querySelector('[data-ptg-del="1"]').dispatch('click');
    assert.equal(patches.at(-1).patch.triggers.length, 1);

    // Switch triggerAction to deliver-to-roll -> shows triggerTargets, hides triggerEventId
    assert.ok(host.querySelector('[data-pm="triggerEventId"]'));
    const actSel = host.querySelector('[data-pm="triggerAction"]');
    actSel.value = 'deliver-to-roll';
    await actSel.dispatch('change');
    assert.equal(host.querySelector('[data-pm="triggerEventId"]'), null);
    assert.ok(host.querySelector('[data-pm-arr="triggerTargets"][data-cid="alice"]'));

    // Reset virtualPath to auto (even with empty lib.raw)
    const vpInp = host.querySelector('[data-pm="virtualPath"]');
    vpInp.value = 'events/custom-sub';
    await vpInp.dispatch('change');
    assert.equal(UIIMGMETA.readAssetMeta(api, m, it).virtualPathCustom, true);
    await host.querySelector('[data-pma="reset-vp"]').dispatch('click');
    assert.deepEqual(patches.at(-1).patch, { virtualPath: '' });
    assert.equal(UIIMGMETA.readAssetMeta(api, m, it).virtualPathCustom, false);

    // onViewed toggle onceGlobal + dry-run preview (including M1 Bob oracle check)
    const og = host.querySelector('[data-pm-ov="onceGlobal"]');
    og.checked = true;
    await og.dispatch('change');
    assert.equal(patches.at(-1).patch.onViewed.onceGlobal, true);
    await host.querySelector('[data-pma="ov-preview"]').dispatch('click');
    assert.deepEqual(viewCalls, [{ key: it.key, viewerId: 'alice', opts: { dryRun: true } }]);
    assert.ok(host.querySelector('[data-pm-ov-result]').innerHTML.includes('hook would fire'));
    assert.ok(host.querySelector('[data-pm-ov-result]').innerHTML.includes('<b>Alice</b>'));
    const viewerSel = host.querySelector('[data-pm-viewer]');
    viewerSel.value = 'bob';
    await viewerSel.dispatch('change');
    await host.querySelector('[data-pma="ov-preview"]').dispatch('click');
    assert.ok(host.querySelector('[data-pm-ov-result]').innerHTML.includes('<b>Bob</b>'), 'M1: ov-preview must not mask picked viewer Bob');
    assert.ok(badgeRefreshes > 0);

    // Simple mode marks Advanced group with is-simple while keeping triggers/onViewed reachable
    ui.simple = true;
    it.defaultRevealState = '';
    UIIMG.renderImagesTab(host, api, ui);
    const advDet = host.querySelectorAll('details.phx-adv').find(d => d.dataset.dkey.startsWith('pm-adv-'));
    const trigDet = host.querySelectorAll('details.phx-adv').find(d => d.dataset.dkey.startsWith('pm-trig-'));
    assert.ok(advDet.classList.contains('is-simple'));
    assert.ok(!trigDet.classList.contains('is-simple'));
});

test('P4C.2: Storage Health, Safe Migrate (confirm/cancel/alive), rebuild index, backup controls, and recoveredFromBackup banner', async () => {
    resetSt();
    const m = makeChat();
    IDX.state.memory.recoveredFromBackup = true;
    IDX.state.memory.recoveryInfo = { from: 'phonesim__chat-p4c2__backup.json', at: 1700000000000, checksum: 'deadbeefcafebabe1234', reason: 'corrupt-primary' };

    const sampleAudit = {
        ok: false, checkedAt: 1700000000000, chatId: 'chat-p4c2', storeId: 'c4c2', sharedBranch: true,
        counts: { chatFiles: 4, libraryFiles: 2, inboxFiles: 1, manifestItems: 5, aliases: 2, duplicates: 1, orphans: 1, brokenRefs: 1, legacyFolders: 1, legacyFiles: 1, legacyNames: 1, drift: 1 },
        duplicates: [{ scope: 'chat', hash: 'f'.repeat(64), keep: '/user/images/PhoneSim_chat_c4c2/keep.png', remove: ['/user/images/PhoneSim_chat_c4c2/Aurelia_dup.png'], bytes: 1024 }],
        orphans: [{ key: '/user/images/PhoneSim_chat_c4c2/orphan.png', scope: 'chat', reason: 'unindexed-on-disk' }],
        brokenRefs: [{ ref: 'missing-obsidian-harbor-syndicate-boss.png', where: 'phones.alice', reason: 'missing-target' }],
        legacyFolders: [{ folder: 'PhoneSim_alice', files: 2, targetScope: 'library', owner: 'ghost' }],
        legacyFiles: [{ name: 'phonesim-chat-p4c2.json', kind: 'memory', replacement: 'phonesim__chat-p4c2__memory.json', hasReplacement: false }],
        legacyNames: [{ key: '/user/images/PhoneSim_chat_c4c2/old.png', scope: 'chat', suggested: 'char__photo__old__12345678.png' }],
        drift: [{ key: '/user/images/PhoneSim_chat_c4c2/old.png', kind: 'hash-mismatch', expected: '1'.repeat(64), actual: '2'.repeat(64) }],
        backupStatus: { exists: true, valid: true, at: 1700000000000, checksum: 'abcdef0123456789', file: 'phonesim__chat-p4c2__backup.json', error: '' },
    };
    const samplePlan = {
        id: 'mig_1', chatId: 'chat-p4c2', storeId: 'c4c2', sharedBranch: true,
        actions: [
            { id: 'act_1', kind: 'migrate-memory', from: 'phonesim-chat-p4c2.json', to: 'phonesim__chat-p4c2__memory.json', scope: 'chat', reason: 'Write canonical memory.', safe: true, warning: '' },
            { id: 'act_2', kind: 'rename-canonical', from: '/user/images/PhoneSim_chat_c4c2/Aurelia_old.png', to: '/user/images/PhoneSim_chat_c4c2/char__photo__item__12345678.png', scope: 'chat', reason: 'Rename legacy.', safe: false, warning: 'Shared branch; original kept.' },
        ],
        skipped: [{ from: 'PhoneSim_other', reason: 'belongs-to-other-chat' }],
        summary: { total: 2, safe: 1, skipped: 1, estimatedBytesSaved: 1024 },
    };

    const calls = { audit: 0, plan: [], apply: [], rebuild: [], bkWrite: 0, bkCheck: 0, bkRecover: [], redrawStudio: 0 };
    const api = makeApi({
        auditStorageHealth: async () => { calls.audit++; return sampleAudit; },
        planSafeMigration: async opts => { calls.plan.push(opts); return samplePlan; },
        applySafeMigration: async (plan, opts) => {
            calls.apply.push({ planId: plan.id, opts });
            return { ok: true, aborted: false, applied: [{ id: 'act_1' }], skipped: [], errors: [], aliasesAdded: 1 };
        },
        rebuildMediaIndexFromDisk: async opts => {
            calls.rebuild.push(opts);
            return { ok: true, dryRun: !!opts.dryRun, scope: opts.scope, added: 2, updated: 1, preserved: 3, total: 6 };
        },
        writeBackup: async () => { calls.bkWrite++; return { ok: true, file: 'phonesim__chat-p4c2__backup.json', checksum: '9988776655443322', at: 1700000100000 }; },
        inspectBackup: async () => { calls.bkCheck++; return sampleAudit.backupStatus; },
        recoverFromBackup: async opts => {
            calls.bkRecover.push(opts);
            const nextMem = MEM.emptyMemory('chat-p4c2');
            nextMem.cast.alice = m.cast.alice;
            IDX.state.memory.mem = nextMem;
            IDX.state.memory.recoveredFromBackup = true;
            const nextEpoch = ++IDX.state.chatEpoch;
            return { ok: true, saved: !!opts.save, chatEpoch: nextEpoch, at: 1700000000000, checksum: 'abcdef0123456789', file: 'phonesim__chat-p4c2__backup.json', mem: nextMem };
        },
    });

    const host = makeNode('div');
    const ui = { picView: 'storage', redrawStudio: () => { calls.redrawStudio++; } };
    UIIMG.renderImagesTab(host, api, ui);
    assert.ok(host.querySelector('[data-recovered-banner]'), 'Pictures shows recoveredFromBackup banner');

    // Also verify Library & Data and Overview show recoveredFromBackup banner + shortcut
    const libHtml = SETUI.libraryDataHtml(IDX.S(), api, { hasChat: true });
    assertCleanHtml(libHtml, 'libraryDataHtml');
    assert.ok(libHtml.includes('data-recovered-banner'));
    assert.ok(libHtml.includes('data-jump="apps:images:storage"'));
    assert.ok(libHtml.includes('data-act="bk-write"'));
    const ovHtml = UIINBOX.overviewHtml(api);
    assert.ok(ovHtml.includes('data-recovered-banner'));

    // Run health check
    await host.querySelector('[data-sh="audit"]').dispatch('click');
    assert.equal(calls.audit, 1);
    assertCleanHtml(host.innerHTML, 'storage-audited');
    assert.equal(host.querySelector('[data-sh-shared]').dataset.shShared, '1');
    assert.ok(!host.innerHTML.includes('Aurelia'), 'secret name in audit path must be redacted');
    assert.ok(!host.innerHTML.includes('obsidian-harbor-syndicate-boss'), 'hyphenated mystery truth must be redacted');
    assert.ok(!host.innerHTML.includes('Nightcaller'), 'hidden mystery owner in legacyFolders must be redacted');
    assert.ok(host.innerHTML.includes('abcdef012345'));

    // Preview migration with importInbox toggled on
    const ibChk = host.querySelector('[data-sh-opt="importInbox"]');
    ibChk.checked = true;
    await ibChk.dispatch('change');
    await host.querySelector('[data-sh="plan"]').dispatch('click');
    assert.deepEqual(calls.plan, [{ renameLegacy: true, dedup: true, migrateFiles: true, importInbox: true }]);
    assertCleanHtml(host.innerHTML, 'storage-planned');
    assert.equal(host.querySelector('[data-sh-act="act_1"]').checked, true, 'safe action selected by default');
    assert.equal(host.querySelector('[data-sh-act="act_2"]').checked, false, 'warning action unselected by default');
    assert.ok(!host.innerHTML.includes('Aurelia_old.png'));
    assert.ok(host.innerHTML.includes('library → chat'));
    assert.equal(host.querySelector('[data-sh-opt="deleteOld"]').checked, true);

    // Cancel apply -> button disabled during confirm, applySafeMigration NOT called
    let disabledDuringConfirm = false;
    stCtx.callGenericPopup = async () => {
        disabledDuringConfirm = host.querySelector('[data-sh="apply"]').disabled;
        return false;
    };
    await host.querySelector('[data-sh="apply"]').dispatch('click');
    assert.equal(disabledDuringConfirm, true);
    assert.equal(host.querySelector('[data-sh="apply"]').disabled, false);
    assert.equal(calls.apply.length, 0);

    // Confirm apply -> executes with selected actionIds & deleteOld, refreshes health
    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-sh="apply"]').dispatch('click');
    assert.deepEqual(calls.apply, [{ planId: 'mig_1', opts: { actionIds: ['act_1'], deleteOld: true } }]);
    assert.ok(host.querySelector('[data-sh-result]').innerHTML.includes('1 applied'));
    assert.equal(calls.audit, 2, 'health check refreshed after apply');

    // Rebuild index: dry run (no confirm) + real (confirm)
    let popupCount = 0;
    stCtx.callGenericPopup = async () => { popupCount++; return true; };
    const rbSel = host.querySelector('[data-sh-opt="rebuildScope"]');
    rbSel.value = 'all';
    await rbSel.dispatch('change');
    await host.querySelector('[data-sh="rebuild-dry"]').dispatch('click');
    assert.equal(popupCount, 0);
    await host.querySelector('[data-sh="rebuild"]').dispatch('click');
    assert.equal(popupCount, 1);
    assert.deepEqual(calls.rebuild, [{ scope: 'all', dryRun: true }, { scope: 'all', dryRun: false }]);
    assert.ok(host.querySelector('[data-sh-rebuild-result]').innerHTML.includes('2 added'));

    // Backup write, check, and recover (replaces M.mem with same chatEpoch -> still calls redrawStudio!)
    await host.querySelector('[data-sh="bk-write"]').dispatch('click');
    assert.equal(calls.bkWrite, 1);
    assert.ok(host.innerHTML.includes('998877665544'));
    await host.querySelector('[data-sh="bk-check"]').dispatch('click');
    assert.equal(calls.bkCheck, 1);
    await host.querySelector('[data-sh="bk-recover"]').dispatch('click');
    assert.deepEqual(calls.bkRecover, [{ save: false }]);
    assert.equal(calls.redrawStudio, 1);

    // alive() guard: chatEpoch change during confirmDialog prevents applySafeMigration
    const host2 = makeNode('div');
    const ui2 = { picView: 'storage' };
    UIIMG.renderImagesTab(host2, api, ui2);
    await host2.querySelector('[data-sh="plan"]').dispatch('click');
    stCtx.callGenericPopup = async () => { IDX.state.chatEpoch++; return true; };
    const applyBefore = calls.apply.length;
    await host2.querySelector('[data-sh="apply"]').dispatch('click');
    assert.equal(calls.apply.length, applyBefore, 'must abort apply when chatEpoch changes during confirm');
});

test('P4C.2: ui-inbox photoSuggestions actions, empty-state, dismiss-all, view jump, and spoiler redaction', async () => {
    resetSt();
    const m = makeChat();
    const ghostPhoto = { key: '/user/images/PhoneSim_chat_c4c2/g.png', id: 'g1', assetId: 'img_gggg0001', owner: 'ghost', kind: 'photo', desc: 'Secret clue' };
    seedMedia([ghostPhoto]);
    m.photoSuggestions = [
        { id: 'ps1', assetId: 'img_11110001', photoId: 'p1', name: 'Torn ticket', desc: 'Found near pier', reason: 'Day 5 reached' },
        { id: 'ps2', assetId: 'img_22220002', photoId: 'p2', name: 'Aurelia badge', desc: 'obsidian harbor syndicate boss', reason: 'flag Aurelia_seen' },
        { id: 'ps3', assetId: 'img_gggg0001', photoId: 'g1', name: 'Ghost photo', desc: 'From Bob', reason: 'Bob present' },
    ];
    const actions = [];
    const opened = [];
    let badgeCalls = 0;
    const api = makeApi({
        photoSuggestionAction: async (id, act) => {
            actions.push([id, act]);
            m.photoSuggestions = m.photoSuggestions.filter(x => x.id !== id);
            return true;
        },
        updateBadge: () => { badgeCalls++; },
    });

    // Empty-state check respects photoSuggestions even if NOTIF.pendingInboxCount were 0
    const noNotifHtml = UIINBOX.overviewHtml(Object.assign({}, api, { NOTIF: { pendingInboxCount: () => 0 } }));
    assert.ok(!noNotifHtml.includes('All review queues are clear.'));

    const host = makeNode('div');
    UIINBOX.renderOverviewTab(host, api, {
        openTab: (t, ex, more) => opened.push([t, ex, more]),
        refreshBadges: () => { badgeCalls++; },
    });
    assertCleanHtml(host.innerHTML, 'inbox-photosugs');
    assert.ok(host.innerHTML.includes('Torn ticket'));
    assert.ok(!host.innerHTML.includes('Aurelia'));
    assert.ok(!host.innerHTML.includes('obsidian harbor syndicate boss'));
    assert.ok(!host.innerHTML.includes('Ghost photo'));
    assert.ok(!host.innerHTML.includes('From Bob'));

    // View jump opens Pictures with focusPhoto
    await host.querySelector('[data-ix="open-photo"][data-id="ps1"]').dispatch('click');
    assert.deepEqual(opened, [['images', null, { photo: 'img_11110001' }]]);

    // Unlock action
    await host.querySelector('[data-ix="psg-unlock"][data-id="ps1"]').dispatch('click');
    assert.deepEqual(actions, [['ps1', 'unlock']]);

    // Dismiss all: cancel then confirm
    stCtx.callGenericPopup = async () => false;
    await host.querySelector('[data-ix="psg-dropall"]').dispatch('click');
    assert.equal(m.photoSuggestions.length, 2);
    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-ix="psg-dropall"]').dispatch('click');
    assert.equal(m.photoSuggestions.length, 0);
    assert.ok(host.innerHTML.includes('All review queues are clear.'));
    assert.ok(badgeCalls > 0);
});

test('P4C.2: ui-arcs timeline filters tl.unscheduled by active layer, redacts photo spoilers, and jumps to Pictures', async () => {
    resetSt();
    makeChat();
    const opened = [];
    const api = makeApi({
        storyTimeline: () => ({
            days: [],
            beyond: [],
            recurring: [],
            counts: { beat: 1, photo: 2 },
            unscheduled: [
                { layer: 'beat', icon: '🧩', title: 'Undated beat', arcId: 'arc_gala', stageId: 'st0' },
                { layer: 'photo', icon: '🖼', title: 'Torn ticket clue', sub: 'unlock · flag', status: 'held', assetId: 'img_bbbbbbbb', photoId: 'ticket-1' },
                { layer: 'photo', icon: '🖼', title: 'Aurelia secret', sub: 'obsidian harbor syndicate boss', status: 'locked', photoId: 'Aurelia-photo-id' },
            ],
        }),
    });
    const host = makeNode('div');
    const ui = {
        arcSub: 'timeline',
        tlState: { range: '6:14', showDisabled: false, hideEmpty: true, layers: ['photo'] },
        openTab: (t, ex, more) => opened.push([t, ex, more]),
    };
    UIARCS.renderQuestsTab(host, api, ui);
    assert.ok(host.innerHTML.includes('Torn ticket clue'), 'photo shown when photo layer active and beat inactive');
    assert.ok(!host.innerHTML.includes('Undated beat'), 'beat hidden when beat layer inactive');
    assert.ok(!host.innerHTML.includes('Aurelia'), 'secret name redacted from title AND data-tljump');
    assert.ok(!host.innerHTML.includes('obsidian harbor syndicate boss'));

    // Click clean photo jump and tokenized spoiler photo jump
    await host.querySelector('[data-tljump="photo:img_bbbbbbbb"]').dispatch('click');
    await host.querySelector('[data-tljump="photo:__p0"]').dispatch('click');
    assert.deepEqual(opened, [
        ['images', null, { photo: 'img_bbbbbbbb' }],
        ['images', null, { photo: 'Aurelia-photo-id' }],
    ]);

    // Toggle photo off and beat on -> only beat shows
    await host.querySelector('[data-tllayer="photo"]').dispatch('click');
    await host.querySelector('[data-tllayer="beat"]').dispatch('click');
    assert.ok(host.innerHTML.includes('Undated beat'));
    assert.ok(!host.innerHTML.includes('Torn ticket clue'));
});

test('P4C.2: searchStudio, ui-assist SKIP/PRIVATE_FIELD, and XSS escaping across new UI', () => {
    resetSt();
    const m = makeChat();
    const xss = '<img src=x onerror=alert(1)>" onmouseover="alert(2)';
    const items = [
        {
            key: '/user/images/PhoneSim_chat_c4c2/char__photo__xss__99999999.png',
            url: '/user/images/PhoneSim_chat_c4c2/char__photo__xss__99999999.png',
            folder: 'PhoneSim_chat_c4c2', file: 'char__photo__xss__99999999.png',
            id: 'xss-pic', assetId: 'img_99999999', owner: 'alice', kind: 'photo', circuit: 'chat', src: 'phonesim',
            desc: xss, narrativeNote: 'unique_clue_xyz_never_index',
            aliases: ['legacy-ticket-42', 'Aurelia-old-alias', xss],
            tags: [xss], virtualPath: 'events/gala', named: true,
        },
        {
            key: '/user/images/PhoneSim_chat_c4c2/char__photo__subj__88888888.png',
            url: '/user/images/PhoneSim_chat_c4c2/char__photo__subj__88888888.png',
            folder: 'PhoneSim_chat_c4c2', file: 'char__photo__subj__88888888.png',
            id: 'hidden-subj-pic', assetId: 'img_88888888', owner: 'alice', subjects: ['ch_ghost00003'],
            kind: 'photo', circuit: 'chat', src: 'phonesim', desc: 'Hidden subject photo', named: true,
        },
    ];
    seedMedia(items, { 'store-alias-77': 'img_99999999' });
    const api = makeApi();

    // searchStudio: both catalog hits, assetId, aliases, no narrativeNote/secret/hideFromMe leaks
    const shHits = STUDIO.searchStudio('storage health safe migrate', api);
    assert.ok(shHits.some(h => h.hub === 'apps' && h.sub === 'images' && h.picView === 'storage'));
    assert.equal(STUDIO.searchStudio('storage health safe migrate', api, { hasChat: false }).length, 0);
    const zipHits = STUDIO.searchStudio('export pictures nested zip', api);
    assert.ok(zipHits.some(h => h.hub === 'apps' && h.sub === 'images' && h.selector === '[data-mi="exportzip"]'));
    assert.equal(STUDIO.searchStudio('export pictures nested zip', api, { hasChat: false }).length, 0);
    // N5: resolveRoute maps { tab: 'images', sub: 'storage' } -> picView
    assert.equal(STUDIO.resolveRoute({ tab: 'images', sub: 'storage' }, { hasChat: true }).picView, 'storage');
    assert.equal(STUDIO.resolveRoute({ tab: 'images', sub: 'storage' }, { hasChat: false }).picView, undefined);
    assert.ok(STUDIO.searchStudio('img_99999999', api).some(h => h.kind === 'photo'));
    assert.ok(STUDIO.searchStudio('legacy-ticket-42', api).some(h => h.kind === 'photo'));
    assert.ok(STUDIO.searchStudio('store-alias-77', api).some(h => h.kind === 'photo'));
    assert.equal(STUDIO.searchStudio('unique_clue_xyz_never_index', api).length, 0);
    assert.equal(STUDIO.searchStudio('Aurelia-old-alias', api).length, 0);
    assert.equal(STUDIO.searchStudio('img_88888888', api).length, 0, 'photo with hideFromMe subject skipped');

    // ui-assist SKIP skips technical and redacted textareas
    const wrap = makeNode('div');
    wrap.innerHTML = [
        '<textarea class="text_pole" data-pm="virtualPath"></textarea>',
        '<textarea class="text_pole" data-pm="tags"></textarea>',
        '<textarea class="text_pole" data-pm-ov="flag"></textarea>',
        '<textarea class="text_pole" data-ptg-f="words"></textarea>',
        '<textarea class="text_pole" data-ptg-f="flag"></textarea>',
        '<textarea class="text_pole" data-pm="narrativeNote" data-pm-redacted="1"></textarea>',
        '<textarea class="text_pole" data-pm="narrativeNote"></textarea>',
    ].join('');
    UIASSIST.enhanceAssist(wrap, api);
    assert.equal(wrap.querySelectorAll('.phx-aibar').length, 1, 'only non-redacted narrativeNote receives assist bar');

    // XSS escaping in Pictures + meta editor + storage health + inbox
    m.photoSuggestions = [{ id: 'psx', name: xss, desc: xss, reason: xss, assetId: 'img_99999999' }];
    const host = makeNode('div');
    UIIMG.renderImagesTab(host, api, { picView: 'folders', metaKey: items[0].key });
    assertCleanHtml(host.innerHTML, 'xss-pictures');
    assert.ok(!host.innerHTML.includes('<img src=x'));
    assert.ok(!host.innerHTML.includes('onmouseover="alert(2)"'));

    const stUi = {};
    const sh = UIIMGST.ensureStorageState(stUi, m, IDX.state.chatEpoch);
    sh.plan = { id: 'p', actions: [{ id: 'a1', kind: xss, scope: 'chat', from: xss, to: xss, reason: xss, safe: false, warning: xss }], skipped: [{ from: xss, reason: xss }], summary: { total: 1 } };
    const stHtml = UIIMGST.storageHealthHtml(api, stUi);
    assertCleanHtml(stHtml, 'xss-storage');
    assert.ok(!stHtml.includes('<img src=x'));

    const ixHtml = UIINBOX.overviewHtml(api);
    assertCleanHtml(ixHtml, 'xss-inbox');
    assert.ok(!ixHtml.includes('<img src=x'));
});

test('P4C.2: inbox offer/deliver/dismiss + alive(), people tree toggle, generated view, and Library & Data backup actions', async () => {
    resetSt();
    const m = makeChat();
    m.images = { g1: { url: '/user/images/PhoneSim_chat_c4c2/g1.png', desc: 'Gen shot', use: 'chat', owner: 'alice', day: 5, prompt: 'Aurelia in rain', at: 100 } };
    m.photoSuggestions = [
        { id: 'a1', assetId: 'img_a1', name: 'One', desc: 'd1', reason: 'r1' },
        { id: 'a2', assetId: 'img_a2', name: 'Two', desc: 'd2', reason: 'r2' },
        { id: 'a3', assetId: 'img_a3', name: 'Three', desc: 'd3', reason: 'r3' },
    ];
    const seen = [];
    let disabledDuring = false;
    const ixHost = makeNode('div');
    const ixApi = makeApi({
        photoSuggestionAction: async (id, act) => {
            disabledDuring = ixHost.querySelector(`[data-ix="psg-${act}"][data-id="${id}"]`).disabled;
            seen.push([id, act]);
            if (id === 'a3') {
                m.photoSuggestions = m.photoSuggestions.filter(x => x.id !== id);
                IDX.state.chatEpoch++;
                return true;
            }
            m.photoSuggestions = m.photoSuggestions.filter(x => x.id !== id);
            return true;
        },
    });
    UIINBOX.renderOverviewTab(ixHost, ixApi, {});
    await ixHost.querySelector('[data-ix="psg-offer"][data-id="a1"]').dispatch('click');
    assert.equal(disabledDuring, true);
    await ixHost.querySelector('[data-ix="psg-deliver"][data-id="a2"]').dispatch('click');
    const htmlBeforeAbort = ixHost.innerHTML;
    await ixHost.querySelector('[data-ix="psg-dismiss"][data-id="a3"]').dispatch('click');
    assert.deepEqual(seen, [['a1', 'offer'], ['a2', 'deliver'], ['a3', 'dismiss']]);
    assert.equal(ixHost.innerHTML, htmlBeforeAbort, 'inbox must not redraw after chatEpoch changed');

    // People view tree toggle & generated view zero onerror + prompt redaction
    const pHost = makeNode('div');
    const pUi = { picView: 'people' };
    const pApi = makeApi();
    seedMedia([{
        key: '/user/images/PhoneSim_chat_c4c2/char__photo__p__12121212.png',
        url: '/user/images/PhoneSim_chat_c4c2/char__photo__p__12121212.png',
        folder: 'PhoneSim_chat_c4c2', file: 'char__photo__p__12121212.png',
        id: 'p-1', assetId: 'img_12121212', owner: 'alice', kind: 'photo', circuit: 'chat', src: 'phonesim', desc: 'Park', named: true,
    }]);
    UIIMG.renderImagesTab(pHost, pApi, pUi);
    assert.equal(pHost.querySelector('.phx-vtree'), null);
    assert.equal(pHost.querySelector('[data-mw="ghost"]'), null, 'hidden mystery excluded from People sidebar');
    await pHost.querySelector('[data-mi="toggletree"]').dispatch('click');
    assert.ok(pHost.querySelector('.phx-vtree'));
    assertCleanHtml(pHost.innerHTML, 'people-with-tree');

    await pHost.querySelector('[data-pv="generated"]').dispatch('click');
    assertCleanHtml(pHost.innerHTML, 'generated-view');
    assert.ok(!pHost.innerHTML.includes('Aurelia'), 'generated prompt secret name redacted');
    assert.ok(pHost.querySelector('.phx-imgcard img[data-dim-err="1"]'));

    // openManager Library & Data backup controls (bk-write, bk-check, bk-recover)
    const origWrite = IDX.api.writeBackup;
    const origInspect = IDX.api.inspectBackup;
    const origRecover = IDX.api.recoverFromBackup;
    let wN = 0, cN = 0, rN = 0;
    IDX.api.writeBackup = async () => { wN++; return { ok: true, checksum: '1122334455667788', at: 1700000000000, file: 'bk.json' }; };
    IDX.api.inspectBackup = async () => { cN++; return { exists: true, valid: true, checksum: '1122334455667788', at: 1700000000000, file: 'bk.json' }; };
    IDX.api.recoverFromBackup = async opts => {
        rN++;
        assert.deepEqual(opts, { save: false });
        const nm = MEM.emptyMemory('chat-p4c2');
        IDX.state.memory.mem = nm;
        IDX.state.memory.recoveredFromBackup = true;
        const nextEpoch = ++IDX.state.chatEpoch;
        return { ok: true, saved: false, chatEpoch: nextEpoch, mem: nm, checksum: '1122334455667788', at: 1700000000000, file: 'bk.json' };
    };
    try {
        let studioRoot = null;
        let closeStudio = null;
        stCtx.callGenericPopup = async (box) => {
            if (box && typeof box === 'object' && box.querySelector && !studioRoot) {
                studioRoot = box;
                return new Promise(res => { closeStudio = res; });
            }
            return true;
        };
        if (typeof window !== 'undefined') window.PhoneSim = IDX.api;
        const mgrP = UI.openManager(null, { hub: 'settings', sub: 'library' });
        assert.ok(studioRoot);
        await studioRoot.querySelector('[data-act="bk-write"]').dispatch('click');
        assert.equal(wN, 1);
        assert.ok(studioRoot.querySelector('[data-bk-status]').textContent.includes('112233445566'));
        await studioRoot.querySelector('[data-act="bk-check"]').dispatch('click');
        assert.equal(cN, 1);
        assert.ok(studioRoot.querySelector('[data-bk-status]').textContent.includes('Valid backup'));
        await studioRoot.querySelector('[data-act="bk-recover"]').dispatch('click');
        assert.equal(rN, 1);
        assert.ok(studioRoot.querySelector('[data-recovered-banner]'));
        closeStudio(true);
        await mgrP;
    } finally {
        IDX.api.writeBackup = origWrite;
        IDX.api.inspectBackup = origInspect;
        IDX.api.recoverFromBackup = origRecover;
    }
});

test('P4C.2 (H1/M4/M8/L3/T1/T6): recoverFromBackup epoch bump, stale epoch, restoredInMemory, lib draft, closed Studio leak check, corrupt at, and chatChanged reset', async () => {
    resetSt();
    const m = makeChat();
    const tdoc = makeTrackedDoc();
    docObj.createElement = tag => makeNode(tag, {}, tdoc);

    // M4: hyphenated & URL-encoded truth in M.file, cf.*, recoveryInfo.from/reason
    IDX.state.memory.file = 'phonesim__obsidian-harbor-syndicate-boss__memory.json';
    IDX.state.memory.recoveredFromBackup = true;
    IDX.state.memory.recoveryInfo = {
        from: 'phonesim__obsidian%20harbor_syndicate.boss__backup.json',
        at: 1e30, // corrupt timestamp must not throw
        reason: 'bad-obsidian-harbor-syndicate-boss',
    };
    const m4Api = makeApi({
        chatFiles: () => ({
            memory: 'phonesim__obsidian-harbor-syndicate-boss__memory.json',
            apps: 'phonesim__Aurelia_apps.json',
            media: 'phonesim__chat__media.json',
            backup: 'phonesim__obsidian%2Dharbor-syndicate-boss__backup.json',
        }),
    });
    const libHtml = SETUI.libraryDataHtml(IDX.S(), m4Api, { hasChat: true });
    assert.ok(!/obsidian|Aurelia/i.test(libHtml), 'M4: hyphenated/encoded truth and secret name must be redacted in libraryDataHtml');
    assert.ok(libHtml.includes(UIIMGMETA.REDACTED));

    // Standalone onRecovered: clears stale fields when connected, skips remount when disconnected, handles restoredInMemory & stale epoch
    let recMode = 'stale';
    const stApi = makeApi({
        writeBackup: async () => ({ ok: false, skipped: 'err-obsidian-harbor-syndicate-boss' }),
        inspectBackup: async () => ({ exists: true, valid: false, at: 1e30, error: 'corrupt-obsidian-harbor-syndicate-boss' }),
        recoverFromBackup: async opts => {
            if (recMode === 'stale') {
                const nm = MEM.emptyMemory('chat-p4c2');
                const bumped = ++IDX.state.chatEpoch;
                IDX.state.chatEpoch++; // another chat switch raced ahead (epoch > r.chatEpoch)
                return { ok: true, saved: false, chatEpoch: bumped, mem: nm };
            }
            if (recMode === 'partial') {
                const nm = MEM.emptyMemory('chat-p4c2');
                nm.cast.alice = m.cast.alice;
                nm.cast.ghost = m.cast.ghost;
                IDX.state.memory.mem = nm;
                const bumped = ++IDX.state.chatEpoch;
                return { ok: false, saved: false, restoredInMemory: true, error: 'upload failed obsidian-harbor-syndicate-boss', chatEpoch: bumped, mem: nm };
            }
            if (recMode === 'cross') {
                return { ok: false, error: 'Cannot recover obsidian-harbor-syndicate-boss', chatId: 'other-chat' };
            }
            if (recMode === 'fail-dead') {
                IDX.state.chatEpoch++;
                return { ok: false, error: 'should not toast' };
            }
            const nm = MEM.emptyMemory('chat-p4c2');
            IDX.state.memory.mem = nm;
            return { ok: true, saved: !!opts.save, chatEpoch: ++IDX.state.chatEpoch, mem: nm };
        },
    });
    const host1 = makeNode('div', {}, tdoc);
    const ui1 = {
        picView: 'storage',
        zipLast: { skipped: [{ key: 'a.png', reason: 'x' }] },
        storage: { report: { chat: { files: 1, size: 1 }, library: { files: 0, size: 0 }, largest: [], duplicates: 0, legacyFiles: 0, others: [], fmt: String } },
        picked: new Set(['k1']),
        pf: { q: 'old', folder: 'chat/events' },
        picWho: 'bob',
        ovViewer: 'bob',
    };
    const ctrl1 = UIIMG.renderImagesTab(host1, stApi, ui1);
    await host1.querySelector('[data-sh="bk-write"]').dispatch('click');
    assert.ok(toasts.at(-1).msg.includes(UIIMGMETA.REDACTED) && !/obsidian/i.test(toasts.at(-1).msg));
    await host1.querySelector('[data-sh="bk-check"]').dispatch('click');
    assert.ok(toasts.at(-1).msg.includes(UIIMGMETA.REDACTED) && !/obsidian/i.test(toasts.at(-1).msg));
    recMode = 'cross';
    await host1.querySelector('[data-sh="bk-recover"]').dispatch('click');
    assert.equal(toasts.at(-1).level, 'error');
    assert.ok(!/obsidian/i.test(toasts.at(-1).msg));
    assert.ok(host1.querySelector('[data-sh-recover-status]'));

    // restoredInMemory: true with save: true -> refreshes standalone host, clears stale fields, warns & shows status
    recMode = 'partial';
    const saveChk = host1.querySelector('[data-sh-opt="recoverSave"]');
    saveChk.checked = true;
    await saveChk.dispatch('change');
    toasts.length = 0;
    await host1.querySelector('[data-sh="bk-recover"]').dispatch('click');
    assert.equal(ui1.zipLast, null);
    assert.equal(ui1.storage, null);
    assert.equal(ui1.picked, null);
    assert.equal(ui1.pf.q, '');
    assert.equal(ui1.picWho, null);
    assert.equal(ui1.ovViewer, null);
    assert.ok(toasts.some(t => t.level === 'warning' && t.msg.includes('restored in memory') && t.msg.includes('saving to disk failed') && !/obsidian/i.test(t.msg)));
    assert.ok(host1.querySelector('[data-sh-recover-status]').textContent.includes('restored in memory'));

    // Stale epoch (api.state.chatEpoch > r.chatEpoch) -> ignored
    recMode = 'stale';
    toasts.length = 0;
    await host1.querySelector('[data-sh="bk-recover"]').dispatch('click');
    assert.equal(toasts.length, 0, 'stale epoch recovery must not toast');

    // Disconnected host during recover -> does not remount or leak listeners
    const host2 = makeNode('div', {}, tdoc);
    const ui2 = { picView: 'storage' };
    let resolveRec2;
    const ctrl2 = UIIMG.renderImagesTab(host2, makeApi({
        recoverFromBackup: () => new Promise(res => { resolveRec2 = res; }),
    }), ui2);
    const recEv2 = host2.querySelector('[data-sh="bk-recover"]').dispatchSync('click');
    await new Promise(r => setTimeout(r, 0));
    assert.equal(typeof resolveRec2, 'function');
    host2.isConnected = false;
    ctrl2.destroy();
    const docCountAfterDestroy = tdoc._listenerCount();
    const nm2 = MEM.emptyMemory('chat-p4c2');
    IDX.state.memory.mem = nm2;
    resolveRec2({ ok: true, saved: false, chatEpoch: ++IDX.state.chatEpoch, mem: nm2 });
    await recEv2._pending;
    assert.equal(host2._listenerCount(), 0, 'destroyed host must have 0 listeners (incl. capture)');
    assert.equal(tdoc._listenerCount(), docCountAfterDestroy, 'no tooltip listener leak on disconnected host');
    ctrl1.destroy();
    // Clean up the remounted host1 instance
    IDX.state.memory.mem = null;
    UIIMG.renderImagesTab(host1, stApi, {});
    assert.equal(host1._listenerCount(), 0);
    assert.equal(tdoc._listenerCount(), 0, 'all tracked doc listeners removed');

    // openManager: corrupt bk.at, redacted errors, [data-libjson] draft preserved on bk-recover & restoredInMemory,
    // closed Studio during bk-recover (no listener leak), and M8 chatChanged reset + apps:images:storage jump
    const mOpen = makeChat();
    const origWrite = IDX.api.writeBackup;
    const origInspect = IDX.api.inspectBackup;
    const origRecover = IDX.api.recoverFromBackup;
    const origStorageReport = IDX.api.storageReport;
    let resolveClosedRec = null;
    let mgrMode = 'partial';
    IDX.api.writeBackup = async () => ({ ok: false, error: 'disk-obsidian-harbor-syndicate-boss' });
    IDX.api.inspectBackup = async () => ({ exists: true, valid: true, at: 1e30, checksum: 'aabbccddeeff0011', file: 'bk.json' });
    IDX.api.storageReport = async () => ({
        chatFolder: 'PhoneSim_chat_c4c2',
        chat: { files: 2, size: 100 }, library: { files: 0, size: 0 },
        largest: [], duplicates: 0, dupBytes: 0, legacyFiles: 0, legacy: [], others: [],
        fmt: n => `${n} B`,
    });
    IDX.api.recoverFromBackup = async () => {
        if (mgrMode === 'partial') {
            const nm = MEM.emptyMemory('chat-p4c2');
            nm.cast.alice = mOpen.cast.alice;
            nm.cast.ghost = mOpen.cast.ghost;
            IDX.state.memory.mem = nm;
            return { ok: false, saved: false, restoredInMemory: true, error: 'save-obsidian-harbor-syndicate-boss', chatEpoch: ++IDX.state.chatEpoch, mem: nm };
        }
        if (mgrMode === 'err') {
            return { ok: false, error: 'bad-obsidian-harbor-syndicate-boss' };
        }
        if (mgrMode === 'stale') {
            const bumped = ++IDX.state.chatEpoch;
            IDX.state.chatEpoch++;
            return { ok: true, saved: false, chatEpoch: bumped, mem: MEM.emptyMemory('chat-p4c2') };
        }
        return new Promise(res => { resolveClosedRec = res; });
    };
    try {
        if (typeof window !== 'undefined') window.PhoneSim = IDX.api;
        let studioRoot = null;
        let closeStudio = null;
        stCtx.callGenericPopup = async box => {
            if (box && typeof box === 'object' && box.querySelector && !studioRoot) {
                studioRoot = box;
                return new Promise(res => { closeStudio = res; });
            }
            return true;
        };
        const mgrP = UI.openManager(null, { hub: 'settings', sub: 'library' });
        await studioRoot.querySelector('[data-act="bk-write"]').dispatch('click');
        assert.ok(!/obsidian/i.test(studioRoot.querySelector('[data-bk-status]').textContent));
        // L3: corrupt bk.at = 1e30 does not throw RangeError
        await studioRoot.querySelector('[data-act="bk-check"]').dispatch('click');
        assert.ok(studioRoot.querySelector('[data-bk-status]').textContent.includes('Valid backup'));
        // Invalid backup error redacted
        IDX.api.inspectBackup = async () => ({ exists: true, valid: false, at: Infinity, error: 'hash-obsidian-harbor-syndicate-boss' });
        await studioRoot.querySelector('[data-act="bk-check"]').dispatch('click');
        assert.ok(!/obsidian/i.test(studioRoot.querySelector('[data-bk-status]').textContent));

        // Unsaved [data-libjson] draft preserved across restoredInMemory recovery
        const libTa = studioRoot.querySelector('[data-libjson]');
        libTa.value = '{"name":"unsaved-draft-42"}';
        await libTa.dispatch('input');
        await studioRoot.querySelector('[data-act="bk-recover"]').dispatch('click');
        assert.equal(studioRoot.querySelector('[data-libjson]').value, '{"name":"unsaved-draft-42"}');
        assert.ok(studioRoot.querySelector('[data-bk-status]').textContent.includes('restored in memory'));
        assert.ok(!/obsidian/i.test(studioRoot.querySelector('[data-bk-status]').textContent));

        // Redacted recovery error
        mgrMode = 'err';
        await studioRoot.querySelector('[data-act="bk-recover"]').dispatch('click');
        assert.equal(studioRoot.querySelector('[data-bk-status]').textContent, UIIMGMETA.REDACTED);

        // Jump to apps:images:storage (T6) and test M8 chatChanged reset of plotUi.storage + closed Studio during bk-recover
        await studioRoot.querySelector('[data-jump="apps:images:storage"]').dispatch('click');
        assert.ok(studioRoot.querySelector('[data-sh-panel]'), 'apps:images:storage opens Storage & Health');
        await studioRoot.querySelector('[data-mi="measure-storage"]').dispatch('click');
        assert.ok(studioRoot.querySelector('.phx-storage'), 'disk usage panel rendered');

        // Recover while on storage (triggers redrawStudio + chatChanged -> clears plotUi.storage!)
        mgrMode = 'partial';
        await studioRoot.querySelector('[data-sh="bk-recover"]').dispatch('click');
        assert.equal(studioRoot.querySelector('.phx-storage'), null, 'M8: chatChanged must clear stale plotUi.storage');
        assert.ok(studioRoot.querySelector('[data-sh-recover-status]').textContent.includes('restored in memory'));

        // Close Studio while Storage bk-recover is in flight -> zero redraw / zero leaked doc listeners
        mgrMode = 'pending';
        const pendingEv = studioRoot.querySelector('[data-sh="bk-recover"]').dispatchSync('click');
        await new Promise(r => setTimeout(r, 0));
        assert.equal(typeof resolveClosedRec, 'function');
        closeStudio(true);
        await mgrP;
        assert.equal(tdoc._listenerCount(), 0, 'doc listeners cleaned up on Studio close');
        const nm3 = MEM.emptyMemory('chat-p4c2');
        IDX.state.memory.mem = nm3;
        toasts.length = 0;
        resolveClosedRec({ ok: true, saved: false, chatEpoch: ++IDX.state.chatEpoch, mem: nm3 });
        await pendingEv._pending;
        assert.equal(tdoc._listenerCount(), 0, 'H1: closed Studio must not re-bind tooltips after recoverFromBackup');
        assert.equal(toasts.length, 0);
    } finally {
        IDX.api.writeBackup = origWrite;
        IDX.api.inspectBackup = origInspect;
        IDX.api.recoverFromBackup = origRecover;
        IDX.api.storageReport = origStorageReport;
    }
});

test('P4C.2 (H2/M10/M5/T3): real MediaLibrary /thumbnail?type= cards, secondary eventIds preservation, sync dispatch, and capture listener cleanup', async () => {
    resetSt();
    const m = makeChat();
    m.events.push({ id: 'ev_third', name: 'Afterparty', enabled: true });
    setFetch(async url => (String(url).includes('/api/files/upload')
        ? { ok: true, status: 200, text: async () => '', json: async () => ({ path: 'ok' }) }
        : { ok: false, status: 404, text: async () => '', json: async () => ({}) }));

    const aliceCard = {
        key: '/thumbnail?type=avatar&file=alice.png', url: '/thumbnail?type=avatar&file=alice.png',
        id: 'card-alice', file: 'alice.png', owner: 'alice', ownerUid: 'ch_alice00001',
        kind: 'profile', src: 'card', circuit: 'outside', scope: 'story', desc: 'Alice card', named: true,
    };
    const bobCard = {
        key: '/thumbnail?type=avatar&file=bob.png', url: '/thumbnail?type=avatar&file=bob.png',
        id: 'card-bob', file: 'bob.png', owner: 'bob', ownerUid: 'ch_bob0000002',
        kind: 'profile', src: 'card', circuit: 'outside', scope: 'story', desc: 'Bob card', named: true,
    };
    const multiEv = {
        key: '/user/images/PhoneSim_chat_c4c2/evt__photo__multi__55555555.png',
        url: '/user/images/PhoneSim_chat_c4c2/evt__photo__multi__55555555.png',
        folder: 'PhoneSim_chat_c4c2', file: 'evt__photo__multi__55555555.png',
        id: 'multi-1', assetId: 'img_55555555', owner: 'alice', ownerUid: 'ch_alice00001',
        kind: 'photo', circuit: 'chat', src: 'phonesim', desc: 'Multi event',
        eventId: 'ev_gala', eventIds: ['ev_gala', 'ev_sec'], named: true,
    };
    seedMedia([aliceCard, bobCard, multiEv]);
    assert.ok(IDX.state.media instanceof MEDIA.MediaLibrary);
    assert.equal(IDX.state.media.resolve(bobCard.key).key, bobCard.key);

    const tdoc = makeTrackedDoc();
    const parent = makeNode('div', {}, tdoc);
    const host = makeNode('div', {}, tdoc);
    parent.appendChild(host);
    let bubbled = 0;
    parent.addEventListener('click', () => { bubbled++; });

    IDX.state.memory.recoveredFromBackup = true;
    const api = makeApi();
    const ui = { picView: 'folders', metaKey: bobCard.key };
    const ctrl = UIIMG.renderImagesTab(host, api, ui);

    // M12: outside card with scope:'story' is NOT marked library and has no defaultRevealState
    const pm = host.querySelector('[data-pm-key]');
    assert.ok(pm.innerHTML.includes('Bob card'));
    assert.equal(pm.querySelector('[data-pm="defaultRevealState"]'), null, 'M12: outside item must not show defaultRevealState');

    // H2: edit Bob's card via data-mf using real MediaLibrary + real saveAssetMeta -> Alice untouched
    const bobCardEl = host.querySelectorAll('.phx-mcard').find(c => c.dataset.key === bobCard.key);
    const bobDesc = bobCardEl.querySelector('[data-mf="desc"]');
    bobDesc.value = 'Bob updated portrait';
    await bobDesc.dispatch('change');
    assert.equal(IDX.state.media.store.items[bobCard.key].desc, 'Bob updated portrait');
    assert.equal(IDX.state.media.store.items[aliceCard.key], undefined, 'H2: Alice card must not be overwritten');

    // H2: UI-side defense when a legacy resolver strips ? and always returns Alice
    const badApi = makeApi({
        resolveAsset: ref => (String(ref).startsWith('/thumbnail') ? aliceCard : IDX.state.media.resolve(ref, { includeHidden: true })),
        getAssetMeta: ref => (String(ref).startsWith('/thumbnail') ? AM.buildAssetMetaView(aliceCard, m) : IDX.api.getAssetMeta(ref)),
    });
    assert.equal(UIIMGMETA.findMediaItem(badApi, bobCard.key).key, bobCard.key);
    assert.equal(UIIMGMETA.readAssetMeta(badApi, m, bobCard).key, bobCard.key);
    assert.equal(UIIMGMETA.saveRefFor(badApi, bobCard, bobCard.key), 'card-bob');
    const alwaysAliceApi = makeApi({ resolveAsset: () => aliceCard });
    assert.equal(UIIMGMETA.saveRefFor(alwaysAliceApi, bobCard, bobCard.key), '');

    // M10: data-mf="eventId" preserves secondary eventIds via real saveAssetMeta
    const multiEl = host.querySelectorAll('.phx-mcard').find(c => c.dataset.key === multiEv.key);
    const evSel = multiEl.querySelector('[data-mf="eventId"]');
    evSel.value = 'ev_third';
    await evSel.dispatch('change');
    assert.deepEqual(IDX.state.media.store.items[multiEv.key].eventIds, ['ev_third', 'ev_sec']);
    assert.equal(IDX.state.media.store.items[multiEv.key].eventId, 'ev_third');
    const multiEl2 = host.querySelectorAll('.phx-mcard').find(c => c.dataset.key === multiEv.key);
    const evSel2 = multiEl2.querySelector('[data-mf="eventId"]');
    evSel2.value = '';
    await evSel2.dispatch('change');
    assert.deepEqual(IDX.state.media.store.items[multiEv.key].eventIds, ['ev_sec']);

    // M5: synchronous dispatch calls preventDefault & stopPropagation immediately on [data-jump] and [data-sh] and [data-im]
    const jumpEv = host.querySelector('[data-jump="apps:images:storage"]').dispatchSync('click');
    assert.equal(jumpEv.defaultPrevented, true, 'M5: [data-jump] must preventDefault synchronously');
    assert.equal(jumpEv.propagationStopped, true, 'M5: [data-jump] must stopPropagation synchronously');
    assert.equal(bubbled, 0, 'M5: [data-jump] must not bubble to parent');
    await jumpEv._pending;
    assert.equal(ui.picView, 'storage');

    const shEv = host.querySelector('[data-sh="sel-none"]')
        ? host.querySelector('[data-sh="sel-none"]').dispatchSync('click')
        : host.querySelector('[data-sh="bk-check"]').dispatchSync('click');
    assert.equal(shEv.defaultPrevented, true, 'M5: button[data-sh] must preventDefault synchronously');
    await shEv._pending;

    m.imageSlots = [{ id: 's1', desc: 'Waiting', use: 'chat', owner: 'alice', reason: 'manual' }];
    await host.querySelector('[data-pv="generated"]').dispatch('click');
    const imEv = host.querySelector('[data-im="drop"]').dispatchSync('click');
    assert.equal(imEv.defaultPrevented, true, 'M5: [data-im] must preventDefault synchronously');
    await imEv._pending;

    // T3: capture-aware removeEventListener leaves zero listeners on host & doc
    ctrl.destroy();
    assert.equal(host._listenerCount(), 0);
    assert.equal(tdoc._listenerCount(), 0);
});

test('P4C.2 (H3/H5/M1/M2/M3/L6/T4): spoiler redaction, 5-word schemaName, tokenization, triggerResultHtml, and H5 storage paths', async () => {
    resetSt();
    const m = makeChat();
    // 5-word truth so schemaName's 4-word slice would otherwise slip past full-phrase matching (H3)
    m.cast.ghost.mystery.truth = 'crimson lantern velvet dock conspiracy';
    m.events.push({ id: 'ev_Aurelia_secret', name: 'Secret Gala', enabled: true });
    m.networks = [{ id: 'net_Aurelia', name: 'Aurelia Ring' }];
    m.quests.push({ id: 'arc_Aurelia', name: 'Aurelia Arc', status: 'active', stage: 0, stages: [] });

    const secKey = '/user/images/PhoneSim_chat_c4c2/Aurelia_secret.png';
    const ghostKey = '/user/images/PhoneSim_chat_c4c2/bob_mask.png';
    const secItem = {
        key: secKey, url: '/user/images/PhoneSim_chat_c4c2/safe.png',
        folder: 'PhoneSim_chat_c4c2', file: 'Aurelia_secret.png',
        id: 'sec-1', assetId: 'img_sec00001', owner: 'alice', ownerUid: 'ch_alice00001',
        kind: 'photo', circuit: 'chat', src: 'phonesim',
        desc: 'crimson lantern velvet dock conspiracy',
        schemaName: MEDIA.schemaName({ kind: 'photo', owner: 'alice', desc: 'crimson lantern velvet dock conspiracy' }),
        eventIds: ['ev_Aurelia_secret', 'extra_Aurelia_ev'], eventId: 'ev_Aurelia_secret',
        named: false,
    };
    const staleGhostItem = {
        key: ghostKey, url: '/user/images/PhoneSim_chat_c4c2/safe2.png',
        folder: 'PhoneSim_chat_c4c2', file: 'bob_mask.png',
        id: 'sg-1', assetId: 'img_sg000001',
        owner: 'ghost', ownerUid: 'ch_stale99999', // M2: stale UID must still fail closed on owner:'ghost'
        kind: 'photo', circuit: 'chat', src: 'phonesim',
        desc: 'Harmless note', aliases: ['secret-ghost-alias', 'Nightcaller-old'],
        onViewed: { enabled: true, flag: 'hidden_flag', knows: 'hidden_fact', beat: 'hidden_beat' },
        named: true,
    };
    const subjGhostItem = {
        key: '/user/images/PhoneSim_chat_c4c2/subj.png', url: '/user/images/PhoneSim_chat_c4c2/subj.png',
        folder: 'PhoneSim_chat_c4c2', file: 'subj.png',
        id: 'sub-1', assetId: 'img_sub00001', owner: 'alice', subjects: ['ch_ghost00003'],
        kind: 'photo', circuit: 'chat', src: 'phonesim', desc: 'Plain subject photo', named: true,
    };
    const psHolderItem = {
        key: '/user/images/PhoneSim_library/psh.png', url: '/user/images/PhoneSim_library/psh.png',
        folder: 'PhoneSim_library', file: 'psh.png',
        id: 'psh-1', assetId: 'img_psh00001', owner: 'alice',
        kind: 'photo', circuit: 'library', src: 'phonesim', desc: 'Photo with Bob', named: true,
    };
    m.photoState = { [AM.photoStateKey(psHolderItem)]: { holders: [{ id: 'ghost', uid: 'ch_ghost00003' }] } };
    seedMedia([secItem, staleGhostItem, subjGhostItem, psHolderItem]);

    // M2: photoAboutIds reads getPhotoState holders/never
    assert.ok(UIIMGMETA.photoAboutIds(m, psHolderItem).includes('ghost'));
    // L6: safeDomKey collision suffix
    const used = new Map();
    const k1 = UIIMGMETA.safeDomKey('alpha', used);
    used.set(UIIMGMETA.safeDomKey('beta'), 'other-raw');
    assert.equal(UIIMGMETA.safeDomKey('beta', used), UIIMGMETA.safeDomKey('beta') + '_1');
    assert.equal(UIIMGMETA.safeDomKey('alpha', used), k1);

    // M1/M2: triggerResultHtml handles hidden owner, hidden subject, throwing resolveAsset, and uniform Hidden mystery label
    const trHtml = UIIMGST.triggerResultHtml({
        dryRun: true,
        matched: [
            { key: ghostKey, action: 'deliver-to-roll', triggerTargets: ['ghost', 'bob', 'alice'] },
            { assetId: 'img_sub00001', action: 'fire-event', triggerEventId: 'ev_bob' },
            { assetId: 'img_missing', action: 'unlock' },
        ],
        skipped: [{ key: ghostKey, why: 'delayed', delayedUntil: 19 }],
        errors: ['failed on PhoneSim_ghost/x.png'],
    }, makeApi({ resolveAsset: () => { throw new Error('boom'); } }), m);
    assert.ok(!/Harmless note|Plain subject photo|PhoneSim_ghost|ev_bob|\bBob\b/.test(trHtml));
    assert.ok(trHtml.includes('Hidden mystery, Hidden mystery, Alice'));
    assert.ok(trHtml.includes('delayed until turn 19'));

    // M3 + H3: secret data-key, data-pm-key, extraEvIds, datalist app.id, 5-word schemaName, accessHtml uniform label
    const api = makeApi({
        appProfiles: () => [{ id: 'x-safe', label: 'Safe App' }, { id: 'x-Aurelia', label: 'Secret App' }],
        pictureAccess: () => ({ ok: true, roll: ['Alice', 'Nightcaller', 'Bob'], ai: true }),
        pendingCast: () => [{ id: 'ghost', name: 'Nightcaller' }],
        photoUses: () => new Map([['img_sg000001', [{ members: ['ghost', 'bob', 'alice'] }]]]),
        aiNameMedia: async () => [
            { key: secKey, url: secItem.url, folder: 'PhoneSim_chat_c4c2', file: 'Aurelia_secret.png', owner: 'alice', kind: 'photo', role: 'saved', desc: 'crimson lantern velvet dock conspiracy', situation: ['night'], newName: secItem.schemaName },
            { key: ghostKey, url: staleGhostItem.url, folder: 'PhoneSim_ghost', file: 'bob_mask.png', owner: 'ch_ghost00003', kind: 'photo', role: 'saved', desc: 'Bob at pier', situation: ['dock'], newName: 'SOCIAL__ghost-bob_at_pier' },
        ],
        applyNameProposals: async () => { throw new Error('apply fail Aurelia'); },
    });
    IDX.state.media.suggestions = [{ name: 'Aurelia Clone', src: 'card', url: '/safe.png' }];
    const host = makeNode('div');
    const ui = { picView: 'folders', metaKey: secKey };
    UIIMG.renderImagesTab(host, api, ui);
    assertCleanHtml(host.innerHTML, 'm3-h3-folders');
    assert.ok(!/Aurelia/i.test(host.innerHTML), 'M3: no raw Aurelia in HTML, data-*, value, or datalist');
    assert.ok(!/crimson_lantern_velvet_dock/i.test(host.innerHTML), 'H3: 4-word truncated schemaName must be redacted');
    assert.ok(!/Nightcaller/i.test(host.innerHTML), 'M2: hidden display name redacted in accessHtml');
    assert.ok(host.innerHTML.includes('x-safe'), 'safe app kept in datalist');
    assert.ok(host.innerHTML.includes('used 1× · Hidden mystery &amp; Hidden mystery &amp; Alice'), 'L7+M1: usesText via assetId & uniform label');
    assert.ok(host.innerHTML.includes('In the Photos app of Alice, Hidden mystery, Hidden mystery'), 'M1+M2: accessHtml uniform label');

    // M2: filtered omits hidden-owner aliases and hidden-owner onViewed is redacted
    ui.pf.q = 'secret-ghost-alias';
    ui.metaKey = ghostKey;
    UIIMG.renderImagesTab(host, api, ui);
    assert.equal(host.querySelectorAll('.phx-mcard').length, 0, 'M2: hidden-owner alias must not be searchable');
    const gpm = host.querySelector('[data-pm-key]');
    assert.equal(gpm.querySelector('[data-pm-ov="flag"]').value, UIIMGMETA.REDACTED);
    assert.equal(gpm.querySelector('[data-pm-ov="knows"]').value, UIIMGMETA.REDACTED);
    assert.equal(gpm.querySelector('[data-pm-ov="beat"]').value, UIIMGMETA.REDACTED);
    assert.ok(!/bob_mask|Nightcaller-old/i.test(gpm.innerHTML));

    // L6: unknown vfToken rejected and cleared off-view
    ui.pf.q = '';
    ui.pf.folder = 'chat/events';
    UIIMG.renderImagesTab(host, api, ui);
    const fakeVf = makeNode('button', { 'data-vfolder': '__vf_unknown' });
    host.appendChild(fakeVf);
    await fakeVf.dispatch('click');
    assert.equal(ui.pf.folder, 'chat/events', 'L6: unknown vfToken must be rejected');

    // H3 + L9: reviewNames popup masks 5-word truth & UID hidden owner on initial render AND on kind/role change, and catches applyNameProposals error
    ui.pf.folder = '';
    UIIMG.renderImagesTab(host, api, ui);
    let revBox = null;
    let revErr = null;
    stCtx.callGenericPopup = async box => {
        if (box && box.className === 'phx-namerev') {
            revBox = box;
            try {
                const rows = box.querySelectorAll('[data-n]');
                assert.equal(rows[0].querySelector('[data-nn]').textContent, UIIMGMETA.REDACTED);
                assert.equal(rows[1].querySelector('[data-nn]').textContent, UIIMGMETA.REDACTED);
                assert.equal(rows[1].querySelector('[data-nf="desc"]').dataset.nfRedacted, '1');
                // Change kind on both rows -> must stay REDACTED
                const k0 = rows[0].querySelector('[data-nf="kind"]');
                k0.value = 'selfie';
                await k0.dispatch('change');
                assert.equal(rows[0].querySelector('[data-nn]').textContent, UIIMGMETA.REDACTED);
                const k1Sel = rows[1].querySelector('[data-nf="kind"]');
                k1Sel.value = 'post';
                await k1Sel.dispatch('change');
                assert.equal(rows[1].querySelector('[data-nn]').textContent, UIIMGMETA.REDACTED);
                assert.ok(!/crimson|ghost|bob_at_pier|Aurelia/i.test(box.innerHTML));
            } catch (e) {
                revErr = e;
                return false;
            }
            return true;
        }
        return true;
    };
    toasts.length = 0;
    await host.querySelector('[data-mi="ainame"]').dispatch('click');
    assert.ok(revBox);
    if (revErr) throw revErr;
    assert.ok(toasts.some(t => t.level === 'error' && t.msg === UIIMGMETA.REDACTED));

    // H5: storageHealthHtml redacts PhoneSim_ghost, cast.ghost.avatar + bob_mask.png, and move-legacy a.meta.owner / lib.byKey
    const shUi = {};
    const sh = UIIMGST.ensureStorageState(shUi, m, IDX.state.chatEpoch);
    sh.audit = {
        ok: false, diskOk: false, failedFolders: ['PhoneSim_ghost'],
        errors: ['list failed for PhoneSim_ghost'],
        storeError: { message: 'bad json Aurelia', status: 500, corrupt: true, file: 'phonesim__crimson-lantern-velvet-dock-conspiracy__media.json' },
        storeLoaded: false, hashesSkipped: true, sharedBranch: false,
        counts: { brokenRefs: 1, legacyFolders: 1, legacyNames: 1 },
        brokenRefs: [{ ref: 'bob_mask.png', where: 'cast.ghost.avatar', reason: 'missing-target' }],
        legacyFolders: [{ folder: 'PhoneSim_ghost', files: 3, targetScope: 'chat', owner: 'ghost' }],
        legacyNames: [{ key: '/user/images/PhoneSim_chat_c4c2/plain.png', scope: 'chat', suggested: '', needsHash: true }],
    };
    sh.plan = {
        id: 'p_h5', storeId: 'c4c2', diskOk: false, errors: ['warn PhoneSim_ghost'],
        actions: [
            null,
            { id: 0, kind: 'move-legacy', scope: 'chat', from: '/user/images/old/bob_coat.png', to: '/user/images/PhoneSim_chat_c4c2/char__photo__item__11111111.png', meta: { owner: 'ghost' }, safe: true },
            { id: 'act_bykey', kind: 'rename-canonical', scope: 'chat', from: ghostKey, to: '/user/images/PhoneSim_chat_c4c2/char__photo__item__22222222.png', safe: false, warning: 'Case-only rename on bob_mask.png' },
        ],
        skipped: [],
    };
    IDX.state.media.loadError = { status: 0, corrupt: true, file: 'phonesim__Aurelia__media.json', message: 'Unexpected token' };
    const shHtml = UIIMGST.storageHealthHtml(api, shUi);
    assertCleanHtml(shHtml, 'h5-storage');
    assert.ok(!/PhoneSim_ghost|cast\.ghost|bob_mask|bob_coat|Aurelia|crimson/i.test(shHtml), 'H5: storage leaks detected');
    assert.ok(shHtml.includes('data-media-load-error') && shHtml.includes('writes are paused'));
    assert.ok(shHtml.includes('data-sh-store-error'));
    assert.ok(shHtml.includes('data-sh-disk-warn'));
    assert.ok(shHtml.includes('data-sh-audit-errors'));
    assert.ok(shHtml.includes('data-sh-hashes-skipped'));
    assert.ok(shHtml.includes('hash computed on plan'));
    assert.ok(shHtml.includes('data-sh-plan-errors'));
    assert.ok(shHtml.includes('data-sh-act="0"'), 'N4: numeric id 0 preserved');
    // Pictures tab (non-storage) also shows lib.loadError banner
    UIIMG.renderImagesTab(host, api, { picView: 'people' });
    assert.ok(host.querySelector('[data-media-load-error]'));
    assert.ok(!/Aurelia/i.test(host.innerHTML));

    // M2 + L6: ui-inbox & ui-arcs hide hidden-subject photos, and ui-arcs handles __p0 collision + off-view clear
    m.photoSuggestions = [{ id: 'ps_sub', assetId: 'img_sub00001', name: 'Plain subject photo', desc: 'Safe text', reason: 'Day 5' }];
    const ixHtml = UIINBOX.overviewHtml(api);
    assert.ok(!ixHtml.includes('Plain subject photo') && !ixHtml.includes('Safe text'));

    const opened = [];
    const arcHost = makeNode('div');
    UIARCS.renderQuestsTab(arcHost, makeApi({
        storyTimeline: () => ({
            days: [], beyond: [], recurring: [], counts: { photo: 2 },
            unscheduled: [
                { layer: 'photo', title: 'Plain subject photo', sub: 'Safe sub', assetId: 'img_sub00001' },
                { layer: 'photo', title: 'Literal p0', sub: 'ok', photoId: '__p0' },
            ],
        }),
    }), { arcSub: 'timeline', tlState: { range: '6:14', layers: ['photo'] }, openTab: (t, ex, more) => opened.push([t, ex, more]) });
    assert.ok(!arcHost.innerHTML.includes('Plain subject photo'));
    const jumps = arcHost.querySelectorAll('[data-tljump]');
    assert.equal(jumps.length, 2);
    assert.notEqual(jumps[0].dataset.tljump, jumps[1].dataset.tljump);
    await jumps[0].dispatch('click');
    await jumps[1].dispatch('click');
    assert.deepEqual(opened, [['images', null, { photo: 'img_sub00001' }], ['images', null, { photo: '__p0' }]]);
    // Switch off timeline -> stale token rejected
    await arcHost.querySelector('[data-arcsub="arcs"]').dispatch('click');
    const staleBtn = makeNode('div', { 'data-tljump': jumps[0].dataset.tljump });
    arcHost.appendChild(staleBtn);
    await staleBtn.dispatch('click');
    assert.equal(opened.length, 2, 'L6: photoJumpRefs cleared off-view and unknown token rejected');
});

test('P4C.2 (M12/M13/L5/L8/N2/N3/T5): all 20 triggers + cap, rel/phone/temp/0/flag edits, hidden-ref preservation, refMatchesChar M10, serialization, and PRIVATE_FIELD', async () => {
    resetSt();
    const m = makeChat();
    // Add a hidden mystery named 'rain' to verify tAbout ignores non-phone t.to (L8)
    m.cast.rain = { id: 'rain', uid: 'ch_rain000004', name: 'Mist', kind: 'mystery', mystery: { hideFromMe: true, revealed: false, linkedTo: 'alice' } };

    // L8 + M10: refMatchesChar
    assert.equal(UIIMGMETA.refMatchesChar(m, { uid: 'ch_deleted001', id: 'alice' }, 'alice', 'ch_alice00001', { isLibrary: false }), false);
    assert.equal(UIIMGMETA.refMatchesChar(m, { uid: 'ch_deleted001', id: 'alice' }, 'alice', 'ch_alice00001', { isLibrary: true }), true);
    assert.equal(UIIMGMETA.refMatchesChar(m, { id: 'alice' }, 'alice', 'ch_alice00001', { isLibrary: false }), true);
    assert.equal(UIIMGMETA.refMatchesChar({ cast: {} }, { uid: 'ch_deleted001', id: 'alice' }, 'alice', '', { isLibrary: false }), true);

    // M12: inbox item shows badge 'inbox' and DOES expose defaultRevealState (shared LIB_INDEX)
    const inboxIt = { key: '/user/images/PhoneSim_inbox/in.png', folder: 'PhoneSim_inbox', file: 'in.png', id: 'in-1', assetId: 'img_in000001', circuit: 'inbox', kind: 'photo', src: 'phonesim', desc: 'Inbox pic' };
    const inHtml = UIIMGMETA.photoMetaEditorHtml(inboxIt, makeApi(), {});
    assert.ok(inHtml.includes('data-pm="defaultRevealState"'));
    assert.ok(inHtml.includes('Inbox item (shared index)'));

    // L8: duplicate files sharing assetId get distinct data-dkey
    const d1 = UIIMGMETA.photoMetaEditorHtml({ key: 'k/one.png', assetId: 'img_same0001', kind: 'photo', desc: '1' }, makeApi(), {});
    const d2 = UIIMGMETA.photoMetaEditorHtml({ key: 'k/two.png', assetId: 'img_same0001', kind: 'photo', desc: '2' }, makeApi(), {});
    const dk1 = /data-dkey="(pm-trig-[^"]+)"/.exec(d1)[1];
    const dk2 = /data-dkey="(pm-trig-[^"]+)"/.exec(d2)[1];
    assert.notEqual(dk1, dk2);

    // All 20 TRIGGER_TYPES rendered + N3 cap disables data-ptg-add and rejects 21st
    const all20 = EV.TRIGGER_TYPES.map(([type]) => EV.newTrigger(type));
    const capIt = {
        key: '/user/images/PhoneSim_chat_c4c2/cap.png', url: '/cap.png', folder: 'PhoneSim_chat_c4c2', file: 'cap.png',
        id: 'cap-1', assetId: 'img_cap00001', owner: 'alice', kind: 'photo', circuit: 'chat', src: 'phonesim',
        desc: 'All triggers', triggers: all20, triggerAction: 'deliver-to-roll',
        holders: [{ id: 'ghost', uid: 'ch_ghost00003' }], never: ['ghost'], triggerTargets: ['ghost'],
        named: true,
    };
    seedMedia([capIt]);
    const capPatches = [];
    const capHost = makeNode('div');
    UIIMG.renderImagesTab(capHost, makeApi({
        saveAssetMeta: async (_k, p) => { capPatches.push(p); Object.assign(capIt, p); return AM.buildAssetMetaView(capIt, m); },
    }), { picView: 'folders', metaKey: capIt.key });
    assertCleanHtml(capHost.innerHTML, 'all-20-triggers');
    assert.ok(capHost.innerHTML.includes('reaches stage (1-based)'), 'N2: quest trigger labeled 1-based');
    const addAtCap = capHost.querySelector('[data-ptg-add]');
    assert.equal(addAtCap.disabled, true, 'N3: disabled at 20 triggers');
    addAtCap.value = 'flag';
    await addAtCap.dispatch('change');
    assert.equal(capPatches.length, 0, 'N3: 21st trigger rejected');
    assert.equal(addAtCap.disabled, true);
    // L8: hidden-only holders/never do NOT bump advChanged
    const advDet = capHost.querySelectorAll('details.phx-adv').find(d => d.dataset.dkey.startsWith('pm-adv-'));
    assert.equal(advDet.querySelector('[data-adv-changed]'), null, 'L8: hidden-only holders/never must not count as changed');

    // T5: edits on rel, phone, temp (legacy f + 0), flag trim, present hidden id, holders/never/triggerTargets hidden preservation,
    // BAD_KEYS cid guard, onViewed text redraw, delayed-only Re-arm, and rapid serialized toggles
    const editIt = {
        key: '/user/images/PhoneSim_chat_c4c2/ed.png', url: '/ed.png', folder: 'PhoneSim_chat_c4c2', file: 'ed.png',
        id: 'ed-1', assetId: 'img_ed000001', owner: 'alice', kind: 'photo', circuit: 'chat', src: 'phonesim',
        desc: 'Edit me',
        triggers: [
            { id: 'r1', type: 'rel', a: 'alice', b: 'bob', field: 'trust', op: 'above', value: 60 },
            { id: 'p1', type: 'phone', who: 'alice', what: 'text', to: 'bob', app: '' },
            { id: 't1', type: 'temp', op: 'above', f: 77 },
            { id: 'f1', type: 'flag', flag: 'old', not: false },
            { id: 'pr1', type: 'present', mode: 'any', ids: ['ghost'] },
        ],
        triggerAction: 'deliver-to-roll',
        holders: [{ id: 'ghost', uid: 'ch_ghost00003' }],
        never: ['ghost'],
        triggerTargets: ['ghost'],
        onViewed: { enabled: true, flag: '', knows: '', knowsAbout: '', eventId: '', beat: '', once: true, onceGlobal: false },
        named: true,
    };
    m.photoState = { img_ed000001: { triggerDelayedUntil: 20 } };
    seedMedia([editIt]);
    let delayFirst = null;
    const edPatches = [];
    const edApi = makeApi({
        // Return raw editIt.triggers so legacy temp { f: 77 } (without deg) is exercised cleanly
        getAssetMeta: () => Object.assign(AM.buildAssetMetaView(editIt, m), { triggers: JSON.parse(JSON.stringify(editIt.triggers)) }),
        saveAssetMeta: async (_k, p) => {
            if (delayFirst) { const gate = delayFirst; delayFirst = null; await gate; }
            edPatches.push(JSON.parse(JSON.stringify(p)));
            if ('triggerFired' in p && !p.triggerFired) delete m.photoState.img_ed000001.triggerDelayedUntil;
            else Object.assign(editIt, JSON.parse(JSON.stringify(p)));
            return AM.buildAssetMetaView(editIt, m);
        },
    });
    const edHost = makeNode('div');
    UIIMG.renderImagesTab(edHost, edApi, { picView: 'folders', metaKey: editIt.key });

    // Delayed-only (not fired) still shows badge & Re-arm
    assert.ok(edHost.querySelector('[data-pm-delayed]'));
    await edHost.querySelector('[data-pma="rearm"]').dispatch('click');
    assert.equal(edHost.querySelector('[data-pm-delayed]'), null);

    // M13: rel trust -> type -> trust
    let rf = edHost.querySelector('[data-ptg-i="0"][data-ptg-f="field"]');
    rf.value = 'type'; await rf.dispatch('change');
    assert.equal(editIt.triggers[0].op, 'is');
    assert.equal(editIt.triggers[0].value, '');
    rf = edHost.querySelector('[data-ptg-i="0"][data-ptg-f="field"]');
    rf.value = 'warmth'; await rf.dispatch('change');
    assert.equal(editIt.triggers[0].op, 'above');
    assert.equal(editIt.triggers[0].value, 0);

    // M13: phone text -> post clears to; post -> search clears app
    let pw = edHost.querySelector('[data-ptg-i="1"][data-ptg-f="what"]');
    pw.value = 'post'; await pw.dispatch('change');
    assert.equal(editIt.triggers[1].to, '');
    editIt.triggers[1].app = 'x-feed';
    pw = edHost.querySelector('[data-ptg-i="1"][data-ptg-f="what"]');
    pw.value = 'search'; await pw.dispatch('change');
    assert.equal(editIt.triggers[1].app, '');

    // L8: temp legacy t.f revert on badInput (change & focusout), edit to 0 preserves F & deletes f
    let td = edHost.querySelector('[data-ptg-i="2"][data-ptg-f="deg"]');
    assert.equal(td.value, '77');
    td.value = ''; await td.dispatch('focusout');
    assert.equal(td.value, '77');
    td.value = ''; await td.dispatch('change');
    assert.equal(td.value, '77');
    td.value = '0'; await td.dispatch('change');
    assert.equal(editIt.triggers[2].deg, 0);
    assert.equal(editIt.triggers[2].unit, 'F');
    assert.equal(editIt.triggers[2].f, undefined);
    // Also unit switch on legacy t.f copies f -> deg
    editIt.triggers[2] = { id: 't1', type: 'temp', op: 'above', f: 68 };
    UIIMG.renderImagesTab(edHost, edApi, { picView: 'folders', metaKey: editIt.key });
    const tu = edHost.querySelector('[data-ptg-i="2"][data-ptg-f="unit"]');
    tu.value = 'C'; await tu.dispatch('change');
    assert.equal(editIt.triggers[2].deg, 68);
    assert.equal(editIt.triggers[2].unit, 'C');
    assert.equal(editIt.triggers[2].f, undefined);

    // L8: flag trimmed
    const fi = edHost.querySelector('[data-ptg-i="3"][data-ptg-f="flag"]');
    fi.value = '  saw_key  '; await fi.dispatch('change');
    assert.equal(editIt.triggers[3].flag, 'saw_key');

    // Hidden present / holders / never / triggerTargets preserved on toggle + BAD_KEYS cid ignored
    const prAlice = edHost.querySelector('[data-ptg-i="4"][data-ptg-arr="ids"][value="alice"]');
    prAlice.checked = true; await prAlice.dispatch('change');
    assert.deepEqual(editIt.triggers[4].ids, ['ghost', 'alice']);
    const hAlice = edHost.querySelector('[data-pm-arr="holders"][data-cid="alice"]');
    hAlice.checked = true; await hAlice.dispatch('change');
    assert.deepEqual(editIt.holders.map(h => h.id), ['ghost', 'alice']);
    const nAlice = edHost.querySelector('[data-pm-arr="never"][data-cid="alice"]');
    nAlice.checked = true; await nAlice.dispatch('change');
    assert.deepEqual(editIt.never, ['ghost', 'alice']);
    const badChk = edHost.querySelector('[data-pm-arr="never"][data-cid="bob"]');
    badChk.dataset.cid = '__proto__';
    badChk.checked = true;
    const beforeBad = edPatches.length;
    await badChk.dispatch('change');
    assert.equal(edPatches.length, beforeBad, 'L8: BAD_KEYS cid must be rejected');

    // Rapid serialized toggles on triggerTargets (alice then bob before alice finishes)
    let releaseFirst;
    delayFirst = new Promise(res => { releaseFirst = res; });
    const ttAlice = edHost.querySelector('[data-pm-arr="triggerTargets"][data-cid="alice"]');
    const ttBob = edHost.querySelector('[data-pm-arr="triggerTargets"][data-cid="bob"]');
    ttAlice.checked = true;
    const pA = ttAlice.dispatch('change');
    assert.equal(ttBob.disabled, true, 'sibling disabled while saving');
    ttBob.checked = true;
    const pB = ttBob.dispatch('change');
    releaseFirst();
    await Promise.all([pA, pB]);
    assert.deepEqual(editIt.triggerTargets, ['ghost', 'alice', 'bob'], 'L8: serialized toggles must not drop alice');

    // L8: onViewed text edit redraws so hint flips to 'active'
    const ovFlag = edHost.querySelector('[data-pm-ov="flag"]');
    ovFlag.value = 'opened_it';
    await ovFlag.dispatch('change');
    const ovDet = edHost.querySelectorAll('details.phx-adv').find(d => d.dataset.dkey.startsWith('pm-ov-'));
    assert.ok(ovDet.querySelector('[data-adv-changed]'), 'L8: onViewed text edit must redraw active badge');

    // L5: ui-assist SKIP & PRIVATE_FIELD
    const assistSrc = readFileSync(new URL('../src/ui-assist.js', import.meta.url), 'utf8');
    assert.ok(!assistSrc.includes('[data-ptg-f="keywords"]'), 'L5: dead keywords selector removed');
    const assistCalls = [];
    const aWrap = makeNode('div', { class: 'phx-sec' });
    aWrap.innerHTML = [
        '<input class="text_pole" placeholder="pub" value="PUBLIC_OK">',
        '<input class="text_pole" data-nf-redacted="1" value="LEAK_NF">',
        '<input class="text_pole" data-pm-ov="flag" value="LEAK_OVFLAG">',
        '<input class="text_pole" data-ptg-f="words" value="LEAK_WORDS">',
        '<input class="text_pole" data-ptg-f="flag" value="LEAK_PTGFLAG">',
        '<textarea class="text_pole" data-nf-redacted="1">SKIP_ME</textarea>',
        '<textarea class="text_pole" data-pm="narrativeNote">draft</textarea>',
    ].join('');
    UIASSIST.enhanceAssist(aWrap, makeApi({ assistField: async req => { assistCalls.push(req); return ''; } }));
    assert.equal(aWrap.querySelectorAll('.phx-aibar').length, 1);
    await aWrap.querySelector('[data-ai="generate"]').dispatch('click');
    assert.equal(assistCalls.length, 1);
    assert.equal(assistCalls[0].redactLog, true);
    assert.ok(assistCalls[0].form.includes('PUBLIC_OK'));
    assert.ok(!/LEAK_/.test(assistCalls[0].form), `PRIVATE_FIELD leaked: ${assistCalls[0].form}`);
});

test('P4C.2 (M6/M7/M9/M11/L1/L7/L9/N4/T6): storage controls & contracts, uploadDetails, data-mf, storagePanel, Inbox/Needed/Events, focusPhoto, inbox siblings, and searchStudio L9', async () => {
    resetSt();
    const m = makeChat();

    // L1: imgSrc allowlist
    assert.equal(UIIMGMETA.imgSrc('  data:image/svg+xml,<svg/>'), '');
    assert.equal(UIIMGMETA.imgSrc('data:text/html,hi'), '');
    assert.equal(UIIMGMETA.imgSrc('//evil.example/a.png'), '');
    assert.equal(UIIMGMETA.imgSrc('javascript:alert(1)'), '');
    assert.equal(UIIMGMETA.imgSrc('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
    assert.equal(UIIMGMETA.imgSrc('  user/images/a.png '), '/user/images/a.png');
    assert.equal(UIIMGMETA.imgSrc('/thumbnail?type=avatar&file=a.png'), '/thumbnail?type=avatar&file=a.png');

    // M6 + T6: sel-all/sel-safe/sel-none, deleteOld:false, sh.busy, sh.plan!==plan abort, sh.busy cleared on !alive(),
    // delete-failed partial apply, rebuild !res.ok + errors, corrupt-store rejections
    const planObj = {
        id: 'p1', storeId: 'c4c2',
        actions: [
            { id: 'a1', kind: 'rename-canonical', scope: 'chat', from: 'old1.png', to: 'new1.png', hash: 'a'.repeat(64), safe: true },
            { id: 'a2', kind: 'rename-canonical', scope: 'chat', from: 'Old2.png', to: 'old2.png', hash: 'b'.repeat(64), safe: false, warning: 'Case-only rename' },
        ],
        skipped: [],
    };
    const appliedCalls = [];
    let auditGate = null;
    let auditCount = 0;
    let planShouldThrow = false;
    const shApi = makeApi({
        auditStorageHealth: async () => { auditCount++; if (auditGate) await auditGate; return { ok: true, counts: {} }; },
        planSafeMigration: async () => { if (planShouldThrow) throw new Error('corrupt index Aurelia'); return planObj; },
        applySafeMigration: async (plan, opts) => {
            appliedCalls.push({ plan, opts });
            return {
                ok: false, aborted: false, aliasesAdded: 1,
                applied: [{ id: 'a1', kind: 'rename-canonical', from: 'old1.png', to: 'new1.png', deleted: false, deleteSkippedReason: 'delete-failed', deleteError: 'EPERM Aurelia' }],
                skipped: [{ id: 'a2', from: 'Old2.png', reason: 'requires-explicit-selection' }],
                errors: ['a1 (old1.png): EPERM Aurelia'],
            };
        },
        rebuildMediaIndexFromDisk: async ({ scope, dryRun }) => ({
            ok: false, dryRun, scope, added: 1, updated: 0, preserved: 0, total: 1, errors: ['unreadable Aurelia.png'],
        }),
    });
    const shHost = makeNode('div');
    const shUi = { picView: 'storage' };
    const shCtrl = UIIMG.renderImagesTab(shHost, shApi, shUi);
    planShouldThrow = true;
    toasts.length = 0;
    await shHost.querySelector('[data-sh="plan"]').dispatch('click');
    assert.ok(toasts.some(t => t.level === 'error' && t.msg === UIIMGMETA.REDACTED));
    planShouldThrow = false;
    await shHost.querySelector('[data-sh="plan"]').dispatch('click');
    await shHost.querySelector('[data-sh="sel-all"]').dispatch('click');
    assert.deepEqual([...shUi.sh.selected].sort(), ['a1', 'a2']);
    await shHost.querySelector('[data-sh="sel-none"]').dispatch('click');
    assert.equal(shUi.sh.selected.size, 0);
    await shHost.querySelector('[data-sh="sel-safe"]').dispatch('click');
    assert.deepEqual([...shUi.sh.selected], ['a1']);

    // sh.busy disables siblings, blocks [data-sh-act] from re-enabling Apply, and clears on !alive() tab switch
    let relAudit;
    auditGate = new Promise(res => { relAudit = res; });
    const audEv = shHost.querySelector('[data-sh="audit"]').dispatchSync('click');
    assert.equal(shHost.querySelector('[data-sh="apply"]').disabled, true);
    assert.equal(shHost.querySelector('[data-sh="plan"]').disabled, true);
    await shHost.querySelector('[data-sh-act="a2"]').dispatch('change');
    assert.equal(shHost.querySelector('[data-sh="apply"]').disabled, true, 'M6: sh-act must not redraw enabled Apply while busy');
    await shHost.querySelector('[data-sh="audit"]').dispatch('click');
    assert.equal(auditCount, 1, 'M6: concurrent audit ignored while busy');
    shCtrl.destroy();
    relAudit();
    await audEv._pending;
    auditGate = null;
    assert.equal(shUi.sh.busy, '', 'M6: sh.busy cleared in finally on early !alive()');

    // Remount: sh.plan !== plan post-confirm aborts; then deleteOld:false applies & renders delete-failed + clears sh.selected
    UIIMG.renderImagesTab(shHost, shApi, shUi);
    stCtx.callGenericPopup = async () => { shUi.sh.plan = Object.assign({}, planObj, { id: 'p2' }); return true; };
    await shHost.querySelector('[data-sh="apply"]').dispatch('click');
    assert.equal(appliedCalls.length, 0, 'M6: swapped sh.plan must abort apply');
    stCtx.callGenericPopup = async () => true;
    const delChk = shHost.querySelector('[data-sh-opt="deleteOld"]');
    delChk.checked = false;
    await delChk.dispatch('change');
    toasts.length = 0;
    await shHost.querySelector('[data-sh="apply"]').dispatch('click');
    assert.equal(appliedCalls[0].opts.deleteOld, false);
    assert.equal(appliedCalls[0].plan.storeId, 'c4c2');
    assert.equal(shUi.sh.plan, null);
    assert.equal(shUi.sh.selected.size, 0, 'L9: sh.selected cleared when plan cleared');
    const resHtml = shHost.querySelector('[data-sh-result]').innerHTML;
    assert.ok(resHtml.includes('partially complete') && resHtml.includes('1 applied') && resHtml.includes('data-sh-delete-failed'));
    assert.ok(resHtml.includes('requires-explicit-selection') && !/Aurelia/.test(resHtml));
    assert.ok(toasts.some(t => t.level === 'warning' && t.msg.includes('1 applied') && t.msg.includes('delete failed')));

    // rebuild !res.ok displays errors & toasts warning
    toasts.length = 0;
    await shHost.querySelector('[data-sh="rebuild-dry"]').dispatch('click');
    assert.ok(shHost.querySelector('[data-sh-rebuild-errors]'));
    assert.ok(!/Aurelia/.test(shHost.querySelector('[data-sh-rebuild-result]').innerHTML));
    assert.ok(toasts.some(t => t.level === 'warning' && !/Aurelia/.test(t.msg)));

    // M9 + L1 + L9: uploadDetails drop-in pre-fill, cancelled data-up clears t.value, revokeObjectURL on throw
    const revoked = [];
    let uSeq = 0;
    globalThis.URL.createObjectURL = () => `blob:up-${++uSeq}`;
    globalThis.URL.revokeObjectURL = u => revoked.push(u);
    const uploaded = [];
    const upHost = makeNode('div');
    const upApi = makeApi({ uploadPicture: async (file, opts) => { uploaded.push({ file, opts }); return '/ok.png'; } });
    UIIMG.renderImagesTab(upHost, upApi, { picView: 'folders' });
    const dropFile = { name: 'char-alice__evt-ev_gala__news__torn-ticket.png', type: 'image/png' };
    const spoilFile = { name: 'char-ghost__photo__bob-note.png', type: 'image/png' };
    const upInp = upHost.querySelector('[data-up]');
    upInp.value = 'C:\\fakepath\\x.png';
    upInp.files = [dropFile, spoilFile];
    let upSeen = false;
    let upErr = null;
    stCtx.callGenericPopup = async box => {
        upSeen = true;
        try {
            const rows = box.querySelectorAll('[data-n]');
            assert.equal(rows[0].querySelector('[data-nf="desc"]').value, 'torn ticket');
            assert.equal(rows[0].querySelector('[data-nf="kind"]').value, 'news');
            assert.equal(rows[0].querySelector('[data-nf="role"]').value, 'event');
            assert.equal(rows[0].querySelector('[data-nf="eventId"]').value, 'ev_gala');
            assert.equal(rows[1].querySelector('[data-nf="desc"]').value, '');
        } catch (e) {
            upErr = e;
        }
        return false; // cancel
    };
    await upInp.dispatch('change');
    assert.ok(upSeen, 'uploadDetails popup should open');
    if (upErr) throw upErr;
    assert.equal(upInp.value, '', 'L9: cancelled data-up must clear t.value');
    assert.deepEqual(revoked, ['blob:up-1', 'blob:up-2']);
    // Throw inside popup still revokes
    revoked.length = 0;
    upInp.files = [dropFile];
    stCtx.callGenericPopup = async () => { throw new Error('popup fail'); };
    await upInp.dispatch('change');
    assert.deepEqual(revoked, ['blob:up-3'], 'L1: revokeObjectURL called in finally on throw');
    stCtx.callGenericPopup = async () => true;

    // L7 + L9 + N4 + M7: Inbox filtered pickall, pf.folder isolation/clear, hidden-only tree count, allOf excludes other,
    // icon/map in PROFILE_KINDS & kind select, Needed/Events/Generated, data-mf !savedOk & L5 spoiler redraw, storagePanel
    m.events.push({ id: 'ev_Aurelia_id', name: 'Secret Ev', enabled: true });
    m.images = { img_Aurelia: { url: '/safe.png', desc: 'Day zero', use: 'chat', owner: 'alice', day: 0, prompt: 'ok', at: 1 } };
    const items = [
        { key: 'in1', url: '/1.png', id: 'in1', status: 'inbox', circuit: 'inbox', kind: 'photo', src: 'phonesim', desc: 'Alpha inbox', named: true },
        { key: 'in2', url: '/2.png', id: 'in2', status: 'inbox', circuit: 'inbox', kind: 'meme', src: 'phonesim', desc: 'Beta inbox', named: true },
        { key: 'oth1', url: '/3.png', id: 'oth1', owner: 'alice', circuit: 'other', kind: 'photo', src: 'phonesim', desc: 'Other chat', named: true },
        { key: 'ico1', url: '/4.png', id: 'ico1', owner: 'alice', circuit: 'chat', kind: 'icon', src: 'phonesim', desc: 'Badge icon', named: true },
        { key: 'hid1', url: '/5.png', id: 'hid1', owner: 'alice', circuit: 'chat', kind: 'photo', src: 'phonesim', desc: 'Hidden pic', hidden: true, named: true },
        { key: 'ev1', url: '/6.png', id: 'ev1', owner: 'alice', circuit: 'chat', kind: 'photo', role: 'event', eventId: 'ev_Aurelia_id', src: 'phonesim', desc: 'Aurelia: Gala shot', named: true },
    ];
    seedMedia(items);
    const jumps = [];
    const genNeeded = [];
    let saveMode = 'null';
    let reportGate = null;
    let reportCalls = 0;
    let rescanGate = null;
    const vApi = makeApi({
        neededPhotos: () => [{ id: 'need_Aurelia', owner: 'ghost', desc: 'Secret need', where: ['DM'] }],
        generateNeeded: async ids => { genNeeded.push(ids); return ids; },
        saveAssetMeta: async (k, p) => {
            if (saveMode === 'null') return null;
            if (saveMode === 'throw') throw new Error('save boom Aurelia');
            const hit = items.find(x => x.key === k);
            Object.assign(hit, p);
            return AM.buildAssetMetaView(hit, m);
        },
        scanMedia: async () => { if (rescanGate) await rescanGate; },
        storageReport: async () => {
            reportCalls++;
            if (reportGate) await reportGate;
            return {
                chatFolder: 'PhoneSim_chat_c4c2',
                chat: { files: 1, size: 10 }, library: { files: 0, size: 0 },
                largest: [{ file: 'PhoneSim_ghost/a.png', size: 10 }],
                duplicates: 1, dupBytes: 10, legacyFiles: 0, legacy: [],
                others: [{ folder: 'PhoneSim_chat_Aurelia', files: 2, name: 'Old Aurelia', exists: false }],
                fmt: n => `${n} B`,
            };
        },
        deleteChatFolder: async () => { throw new Error('rm fail Aurelia'); },
        mergeDuplicates: async () => { IDX.state.chatEpoch++; return { merged: 1, freed: 10 }; },
    });
    const vHost = makeNode('div');
    const vUi = { picView: 'inbox', pf: { folder: 'chat/events', kind: 'meme' }, jump: sp => jumps.push(sp) };
    const vCtrl = UIIMG.renderImagesTab(vHost, vApi, vUi);
    assertCleanHtml(vHost.innerHTML, 'inbox-view');
    assert.equal(vHost.querySelectorAll('.phx-mcard').length, 1, 'L7: pf.folder must not leak into Inbox');
    await vHost.querySelector('[data-mi="pickall"]').dispatch('click');
    assert.deepEqual([...vUi.picked], ['in2'], 'L7: pickall picks only filtered Inbox items');

    // Switch to people -> clears pf.folder; allOf excludes circuit:'other'; icon in profile tab & kind select has icon/map
    vUi.pf.kind = '';
    await vHost.querySelector('[data-pv="people"]').dispatch('click');
    assert.equal(vUi.pf.folder, '');
    assert.ok(!vHost.innerHTML.includes('Other chat'), 'L7: allOf excludes circuit=other');
    await vHost.querySelector('[data-ptab="profile"]').dispatch('click');
    assert.ok(vHost.innerHTML.includes('Badge icon'), 'L9: icon in PROFILE_KINDS');
    const kindVals = vHost.querySelector('[data-mf="kind"]').querySelectorAll('option').map(o => o.value);
    assert.ok(kindVals.includes('icon') && kindVals.includes('map'));

    // data-mf: !savedOk warning toast, throw redacted, L5 spoiler desc redraws with data-mf-redacted="1"
    toasts.length = 0;
    let dInp = vHost.querySelector('[data-mf="desc"]');
    dInp.value = 'New'; await dInp.dispatch('change');
    assert.ok(toasts.some(t => t.level === 'warning' && t.msg.includes('Could not save')));
    saveMode = 'throw';
    dInp = vHost.querySelector('[data-mf="desc"]');
    dInp.value = 'New'; await dInp.dispatch('change');
    assert.ok(toasts.some(t => t.level === 'error' && t.msg === UIIMGMETA.REDACTED));
    saveMode = 'ok';
    dInp = vHost.querySelector('[data-mf="desc"]');
    dInp.value = 'Aurelia badge'; await dInp.dispatch('change');
    const dAfter = vHost.querySelector('[data-mf="desc"]');
    assert.equal(dAfter.dataset.mfRedacted, '1', 'L5: spoiler desc must redraw redacted');
    assert.equal(dAfter.value, UIIMGMETA.REDACTED);

    // L7: hidden-only tree count in Folders view
    await vHost.querySelector('[data-pv="folders"]').dispatch('click');
    const showSel = vHost.querySelector('[data-pf="show"]');
    showSel.value = 'hidden'; await showSel.dispatch('change');
    assert.equal(vHost.querySelector('.phx-vt-all .phx-vt-cnt').textContent, '1', 'L7: tree counts only hidden items when show=hidden');
    showSel.value = 'all'; await showSel.dispatch('change');

    // Needed view: tokenized id/owner, clicking Generate passes real id
    await vHost.querySelector('[data-pv="needed"]').dispatch('click');
    assertCleanHtml(vHost.innerHTML, 'needed-view');
    assert.ok(!/need_Aurelia|ghost|Secret need/i.test(vHost.innerHTML));
    await vHost.querySelector('[data-ng]').dispatch('click');
    assert.deepEqual(genNeeded, [['need_Aurelia']]);

    // Events view: tokenized evid/evup, photorule checks full desc before stripping prefix, saves 'photo' not REDACTED, jumps to plot:events:rule:<id>
    await vHost.querySelector('[data-pv="events"]').dispatch('click');
    assertCleanHtml(vHost.innerHTML, 'events-view');
    assert.ok(!/ev_Aurelia_id|Aurelia/i.test(vHost.innerHTML));
    await vHost.querySelector('[data-mi="photorule"]').dispatch('click');
    assert.equal(m.rules[0].name, 'Share: photo');
    assert.equal(m.rules[0].then.photoLabel, 'photo');
    assert.equal(jumps.at(-1), `plot:events:rule:${m.rules[0].id}`);

    // Generated view: day 0 preserved, data-dkey present, id tokenized
    await vHost.querySelector('[data-pv="generated"]').dispatch('click');
    assert.ok(vHost.innerHTML.includes('day 0'), 'N4: v.day ?? "?" preserves 0');
    assert.ok(vHost.querySelectorAll('details[data-dkey]').some(d => d.dataset.dkey.startsWith('pic-gen-prompt-')));
    assert.ok(!/img_Aurelia/.test(vHost.innerHTML));

    // M7: busy disables cloned rescan button
    let relScan;
    rescanGate = new Promise(res => { relScan = res; });
    const origRefresh = IDX.state.store.refresh;
    IDX.state.store.refresh = async () => {};
    try {
        const rEv = vHost.querySelector('[data-mi="rescan"]').dispatchSync('click');
        assert.equal(vHost.querySelector('[data-mi="rescan"]').disabled, true, 'M7: cloned rescan button disabled while busy');
        relScan();
        await rEv._pending;
        assert.equal(vHost.querySelector('[data-mi="rescan"]').disabled, false);
    } finally {
        IDX.state.store.refresh = origRefresh;
    }

    // storagePanel: measure-storage clears loading on !alive(), redacts/tokenizes, data-dkey on errors, delchatfolder caught, dedupe checks alive()
    await vHost.querySelector('[data-pv="storage"]').dispatch('click');
    let relRep;
    reportGate = new Promise(res => { relRep = res; });
    const mEv = vHost.querySelector('[data-mi="measure-storage"]').dispatchSync('click');
    assert.equal(vUi.storage.loading, true);
    vCtrl.destroy();
    relRep();
    await mEv._pending;
    reportGate = null;
    assert.equal(vUi.storage, null, 'M7: measure-storage must not stick loading on !alive()');

    UIIMG.renderImagesTab(vHost, vApi, vUi);
    await vHost.querySelector('[data-mi="measure-storage"]').dispatch('click');
    vUi.storage.last = { errors: ['err PhoneSim_ghost'] };
    UIIMG.renderImagesTab(vHost, vApi, vUi);
    const spHtml = vHost.querySelector('.phx-storage').innerHTML;
    assert.ok(!/PhoneSim_ghost|Aurelia/.test(spHtml));
    assert.ok(spHtml.includes('data-dkey="pic-reorg-errors"'));
    toasts.length = 0;
    await vHost.querySelector('[data-mi="delchatfolder"]').dispatch('click');
    assert.ok(toasts.some(t => t.level === 'error' && t.msg === UIIMGMETA.REDACTED));
    const rcBefore = reportCalls;
    await vHost.querySelector('[data-mi="dedupe"]').dispatch('click');
    assert.equal(reportCalls, rcBefore, 'M7: dedupe must not call storageReport after !alive()');

    // M11: focusPhoto retained until scanMedia() resolves, and non-cast owner opens folders view
    const lib = IDX.state.media;
    lib.items = []; lib.byKey = new Map(); lib.scannedAt = 0;
    let relFocusScan;
    const fUi = { focusPhoto: 'img_ext00001' };
    const fHost = makeNode('div');
    UIIMG.renderImagesTab(fHost, makeApi({
        scanMedia: () => new Promise(res => {
            relFocusScan = () => {
                seedMedia([{ key: 'ext1', url: '/e.png', id: 'ext1', assetId: 'img_ext00001', owner: 'stranger', circuit: 'chat', kind: 'photo', src: 'phonesim', desc: 'Stranger pic', named: true }]);
                res();
            };
        }),
    }), fUi);
    assert.equal(fUi.focusPhoto, 'img_ext00001', 'M11: focusPhoto retained while scanMedia pending');
    await Promise.resolve();
    relFocusScan();
    await new Promise(res => setTimeout(res, 0));
    assert.equal(fUi.focusPhoto, null);
    assert.equal(fUi.picView, 'folders', 'M11: non-cast owner routed to folders');
    assert.equal(fUi.metaKey, 'ext1');

    // ui-inbox: sibling buttons disabled during photoSuggestionAction + clear warning toast on false (no success toast)
    m.photoSuggestions = [{ id: 'ps_f', assetId: 'img_ext00001', name: 'Fail pic', desc: 'd', reason: 'r' }];
    let sibDisabled = false;
    const ixHost = makeNode('div');
    UIINBOX.renderOverviewTab(ixHost, makeApi({
        photoSuggestionAction: async () => {
            sibDisabled = ixHost.querySelector('[data-ix="psg-unlock"][data-id="ps_f"]').disabled
                && ixHost.querySelector('[data-ix="psg-dismiss"][data-id="ps_f"]').disabled;
            return false;
        },
    }), {});
    toasts.length = 0;
    await ixHost.querySelector('[data-ix="psg-deliver"][data-id="ps_f"]').dispatch('click');
    assert.equal(sibDisabled, true, 'L8: inbox sibling psg-* buttons disabled while action in flight');
    assert.ok(toasts.some(t => t.level === 'warning' && t.msg.includes('Could not deliver')));
    assert.ok(!toasts.some(t => t.level === 'success'));

    // L9: searchStudio ignores non-string storeAliases, matches it.id alias, and expands about (holders/never/triggerTargets/knowsAbout)
    seedMedia([
        { key: 's1', id: 'My-Pic-Id', assetId: 'img_s1', owner: 'alice', kind: 'photo', circuit: 'chat', src: 'phonesim', desc: 'Sunny beach' },
        { key: 's2', id: 's2', assetId: 'img_s2', owner: 'alice', kind: 'photo', circuit: 'chat', src: 'phonesim', desc: 'Bob walking', triggerTargets: ['ghost'] },
        { key: 's3', id: 's3', assetId: 'img_s3', owner: 'alice', kind: 'photo', circuit: 'chat', src: 'phonesim', desc: 'Bob smiling', onViewed: { knowsAbout: 'ghost' } },
        { key: 's4', id: 's4', assetId: 'img_s4', owner: 'alice', kind: 'photo', circuit: 'chat', src: 'phonesim', desc: 'Bob waving', never: ['ghost'] },
    ], { 'alias-by-id': 'My-Pic-Id', 'bad-obj': { nested: true }, 'bad-num': 123 });
    assert.ok(STUDIO.searchStudio('alias-by-id', makeApi()).some(h => h.kind === 'photo'));
    assert.equal(STUDIO.searchStudio('img_s2', makeApi()).length, 0);
    assert.equal(STUDIO.searchStudio('img_s3', makeApi()).length, 0);
    assert.equal(STUDIO.searchStudio('img_s4', makeApi()).length, 0);
});
